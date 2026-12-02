#!/usr/bin/env python3
"""Fetch a scoped K7 IP-ban feed, validate Apache or nginx config, then reload safely."""
import argparse
import ipaddress
import json
import os
from pathlib import Path
import stat
import subprocess
import tempfile
import urllib.parse
import urllib.request


def render(ips, server='apache'):
    if not isinstance(ips, list) or len(ips) > 100000:
        raise ValueError('Invalid IP list')
    normalized = []
    for value in ips:
        if not isinstance(value, str) or value.strip() != value:
            raise ValueError('Invalid IP address')
        ip = ipaddress.ip_address(value)
        if getattr(ip, 'ipv4_mapped', None): ip = ip.ipv4_mapped
        normalized.append(str(ip))
    unique = sorted(set(normalized))
    if server == 'nginx':
        lines = ['# K7: aktivni zakazy IP; upravujte v administraci.']
        lines += ['deny ' + ip + ';' for ip in unique]
        return '\n'.join(lines + ['']).encode()
    lines = ['# K7: aktivni zakazy IP; upravujte v administraci.', '<RequireAll>', '    Require all granted']
    lines += ['    Require not ip ' + ip for ip in unique]
    return '\n'.join(lines + ['</RequireAll>', '']).encode()


def atomic_write(target, content):
    target = Path(target)
    with tempfile.NamedTemporaryFile(dir=target.parent, prefix='.'+target.name+'.', delete=False) as temporary:
        staging = Path(temporary.name)
        try:
            temporary.write(content); temporary.flush(); os.fsync(temporary.fileno())
            os.fchmod(temporary.fileno(), 0o644)
            os.replace(staging, target)
        finally:
            if staging.exists(): staging.unlink()


def install(target, content, test_cmd, reload_cmd):
    """The output include must already exist and be included by the web server."""
    target = Path(target)
    if not target.is_file() or target.is_symlink():
        raise ValueError('Create and include an initial empty ban file before the first sync')
    before = target.read_bytes()
    if before == content: return False
    subprocess.run(test_cmd, check=True)
    atomic_write(target, content)
    try:
        subprocess.run(test_cmd, check=True)
        subprocess.run(reload_cmd, check=True)
    except BaseException:
        atomic_write(target, before)
        # A failed reload may have partially applied configuration. Restore the
        # previous include and make a best-effort reload of the previous config.
        if subprocess.run(test_cmd, check=False).returncode == 0:
            subprocess.run(reload_cmd, check=False)
        raise
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', required=True, help='JSON feed URL with its instance parameter')
    parser.add_argument('--token-file', required=True)
    parser.add_argument('--output', required=True, help='Existing Apache/nginx include file')
    parser.add_argument('--server', choices=('apache', 'nginx'), default='apache', help='Target web server (default: apache)')
    parser.add_argument('--apachectl', default='/usr/sbin/apachectl')
    parser.add_argument('--nginx', default='/usr/sbin/nginx', help='Path to the nginx binary')
    parser.add_argument('--allow-http', action='store_true', help='Allow an HTTP feed on a trusted internal network')
    parser.add_argument('--dry-run', action='store_true', help='Validate the feed and print the generated include without changing Apache')
    options = parser.parse_args()
    parsed = urllib.parse.urlsplit(options.url)
    if parsed.scheme not in ('https', 'http') or parsed.username or parsed.password:
        parser.error('Feed URL must use HTTP(S), without embedded credentials')
    if parsed.scheme == 'http' and not options.allow_http: parser.error('Use HTTPS, or explicitly set --allow-http for the internal network')
    query = urllib.parse.parse_qs(parsed.query)
    instances = query.get('instance', [])
    if len(instances) != 1 or query.get('format', ['json']) != ['json']:
        parser.error('Feed URL must name exactly one instance and use JSON format')
    secret_path = Path(options.token_file)
    if secret_path.is_symlink() or not secret_path.is_file() or stat.S_IMODE(secret_path.stat().st_mode) & 0o077:
        parser.error('Token file must be a regular file readable only by its owner (0600)')
    secret = secret_path.read_text().strip()
    if len(secret) != 43 or any(character not in 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-' for character in secret):
        parser.error('Invalid feed token')
    request = urllib.request.Request(options.url, headers={'Authorization':'Bearer '+secret, 'Accept':'application/json'})
    # Never forward the feed credential to a redirect target.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs): return None
    def download():
        with urllib.request.build_opener(NoRedirect).open(request, timeout=30) as response:
            data = json.loads(response.read(8 * 1024 * 1024 + 1))
        if not isinstance(data, dict) or data.get('version') != 1 or data.get('instance', '').rstrip('/') != instances[0].rstrip('/'):
            raise ValueError('Unexpected feed version or instance')
        return render(data.get('ips'), options.server)
    if options.dry_run:
        print(download().decode(), end='')
        return
    # One writer per include file, including runs started by different timers.
    import fcntl
    with open(options.output+'.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if options.server == 'nginx':
            test_cmd, reload_cmd = [options.nginx, '-t'], [options.nginx, '-s', 'reload']
        else:
            test_cmd, reload_cmd = [options.apachectl, 'configtest'], [options.apachectl, '-k', 'graceful']
        changed = install(options.output, download(), test_cmd, reload_cmd)
    print(f'IP bans updated; {options.server} reloaded' if changed else 'IP bans unchanged')


if __name__ == '__main__':
    main()
