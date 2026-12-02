/** Daily Kramerius IP activity and instance-scoped ban management. */
var IPActivity = (() => {
  let _rows = [], _bans = [], _generation = 0, _context = '', _feedConfigured = false, _reported = false;
  const el = id => document.getElementById(id);
  const scope = () => `${window.K7Config.adminApiBase || window.K7Config.apiBase}|${Auth.getToken() || ''}`;
  const esc = value => UI.esc(String(value ?? ''));

  function headers() {
    return { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + (Auth.getToken() || ''),
      'X-K7-Instance': window.K7Config.adminApiBase || window.K7Config.apiBase || '' };
  }
  async function api(action, method = 'GET', body, query = {}) {
    const response = await fetch('ip-activity-api.php?' + new URLSearchParams({ action, ...query }), {
      method, cache: 'no-store', headers: headers(), ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return data;
  }
  function current(context) { return context === scope() && Permissions.has('a_statistics'); }
  function init() {
    if (!el('ipActivitySection') || !Permissions.has('a_statistics')) return;
    if (_context !== scope()) {
      _context = scope(); ++_generation;
      _rows = []; _bans = []; _feedConfigured = false; _reported = false;
      el('ipFeedToken').value = ''; el('ipFeedSecret').hidden = true;
      el('ipReportStatus').textContent = '';
      el('ipReportWarnings').textContent = ''; el('ipReportWarnings').hidden = true;
      el('ipReportRun').disabled = false;
      renderReport(); renderBans();
    }
    if (!el('ipFrom').value) {
      const parts = Object.fromEntries(new Intl.DateTimeFormat('en', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Prague' }).formatToParts(new Date()).map(part => [part.type, part.value]));
      const today = `${parts.year}-${parts.month}-${parts.day}`;
      const date = new Date(today + 'T12:00:00Z');
      date.setUTCDate(date.getUTCDate() - 1);
      el('ipTo').value = date.toISOString().slice(0, 10);
      date.setUTCDate(date.getUTCDate() - 6);
      el('ipFrom').value = date.toISOString().slice(0, 10);
    }
    const feed = new URL('ip-ban-feed.php', window.location.href);
    feed.searchParams.set('instance', Instances.getCurrent()?.api || window.K7Config.apiBase);
    el('ipFeedUrl').value = feed.href;
    renderSetup();
    loadBans();
  }
  function days(from, to) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new Error('Vyplňte datum od a do.');
    const start = new Date(from + 'T12:00:00Z'), end = new Date(to + 'T12:00:00Z');
    if (!Number.isFinite(+start) || !Number.isFinite(+end) || start.toISOString().slice(0, 10) !== from || end.toISOString().slice(0, 10) !== to || start > end) throw new Error('Neplatné období.');
    const dates = [];
    for (const date = new Date(start); date <= end; date.setUTCDate(date.getUTCDate() + 1)) {
      dates.push(date.toISOString().slice(0, 10));
      if (dates.length > 31) throw new Error('Vyberte nejvýše 31 dní najednou.');
    }
    return dates;
  }
  async function report() {
    if (!Permissions.has('a_statistics')) return Permissions.deny();
    let dates;
    const threshold = Number(el('ipThreshold').value);
    try {
      dates = days(el('ipFrom').value, el('ipTo').value);
      if (!Number.isInteger(threshold) || threshold < 1 || threshold > 1000000000) throw new Error('Zadejte platný denní limit.');
    } catch (error) { return UI.toast(error.message, 'warn'); }
    const generation = ++_generation, context = scope();
    _rows = []; _reported = false; renderReport();
    el('ipReportWarnings').hidden = true;
    const status = el('ipReportStatus');
    let next = 0, done = 0, errors = [], invalid = 0, truncated = false;
    el('ipReportRun').disabled = true;
    const worker = async () => {
      while (next < dates.length && generation === _generation && current(context)) {
        const date = dates[next++];
        try {
          const result = await api('report', 'GET', undefined, { date, threshold });
          if (generation !== _generation || !current(context)) return;
          _rows.push(...result.rows.map(row => ({ ...row, threshold })));
          invalid += result.invalid_ip_values || 0;
          truncated ||= result.truncated;
        } catch (error) { errors.push(`${date}: ${error.message}`); }
        if (generation !== _generation || !current(context)) return;
        status.textContent = `Načteno ${++done} / ${dates.length} dní…`;
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(3, dates.length) }, worker));
      if (generation !== _generation || !current(context)) return;
      _rows.sort((a, b) => b.count - a.count || b.date.localeCompare(a.date) || a.ip.localeCompare(b.ip));
      _reported = true;
      renderReport();
      status.textContent = `Nalezeno ${_rows.length} záznamů IP / den s alespoň ${UI.fmtNum(threshold)} přístupy. Načteno ${done - errors.length} z ${dates.length} dní.`;
      const notes = [...errors, ...(invalid ? [`${invalid} hodnot nebylo platnou IP adresou; byly vynechány.`] : []), ...(truncated ? ['Některý den obsahuje více než 1 000 výsledků. Zobrazeno je prvních 1 000; zvyšte limit.'] : [])];
      el('ipReportWarnings').textContent = notes.join('\n');
      el('ipReportWarnings').hidden = !notes.length;
    } finally { if (generation === _generation) el('ipReportRun').disabled = false; }
  }
  function renderReport() {
    const wrap = el('ipReportRows');
    if (!wrap) return;
    if (!_rows.length) { wrap.innerHTML = `<p class="cf-help">${_reported ? 'V úspěšně načtených dnech žádná IP adresa nedosáhla zadaného limitu.' : 'Pro zvolené období načtěte přehled IP adres.'}</p>`; return; }
    const active = new Set(_bans.filter(ban => ban.active).map(ban => ban.ip));
    wrap.innerHTML = `<div style="overflow-x:auto"><table class="dt"><thead><tr><th>IP adresa</th><th>Den</th><th>Přístupy za den</th><th>Akce</th></tr></thead><tbody>${_rows.map((row, index) => `<tr>
      <td class="cf-mono" style="white-space:nowrap">${esc(row.ip)} <button class="btn btn-ghost btn-sm" title="Zjistit lokaci IP adresy" aria-label="Zjistit lokaci IP adresy" data-ip-geo="${esc(row.ip)}" style="padding:2px 6px">🔍</button></td><td>${esc(row.date)}</td><td>${UI.fmtNum(row.count)}</td>
      <td>${active.has(row.ip) ? '<span class="cf-help">Zabanována</span>' : `<button class="btn btn-danger btn-sm" data-requires="a_rights_edit" data-ip-ban="${index}">Zablokovat IP</button>`}</td></tr>`).join('')}</tbody></table></div>`;
  }
  async function loadBans() {
    const context = scope();
    try {
      const data = await api('bans');
      if (!current(context)) return;
      _bans = data.bans; _feedConfigured = data.feed_configured;
      renderBans(); renderReport();
      el('ipFeedStatus').textContent = _feedConfigured ? 'Klíč pro tuto knihovnu je vytvořený.' : 'Pro tuto knihovnu zatím není vytvořen klíč.';
    } catch (error) { if (current(context)) el('ipBanRows').textContent = error.message; }
  }
  function formatDate(value) { return value ? new Date(value).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague' }) : 'Trvale'; }
  function renderBans() {
    if (!el('ipBanRows')) return;
    const rows = el('ipBanHistory').checked ? _bans : _bans.filter(ban => ban.active);
    el('ipBanCount').textContent = `${_bans.filter(ban => ban.active).length} aktivních`;
    el('ipBanRows').innerHTML = !rows.length ? '<p class="cf-help">Žádné zabanované IP adresy pro vybraný filtr.</p>' :
      `<div style="overflow-x:auto"><table class="dt"><thead><tr><th>IP adresa</th><th>Důvod</th><th>Platí do</th><th>Uložil</th><th>Stav</th><th></th></tr></thead><tbody>${rows.map(ban => `<tr>
      <td class="cf-mono" style="white-space:nowrap">${esc(ban.ip)} <button class="btn btn-ghost btn-sm" title="Zjistit lokaci IP adresy" aria-label="Zjistit lokaci IP adresy" data-ip-geo="${esc(ban.ip)}" style="padding:2px 6px">🔍</button></td><td>${esc(ban.reason)}${ban.evidence_day ? `<div class="cf-help">${esc(ban.evidence_day)} · ${UI.fmtNum(ban.evidence_count)} přístupů</div>` : ''}</td>
      <td>${esc(formatDate(ban.expires_at))}</td><td>${esc(ban.created_by)}</td>
      <td>${{ active: 'Aktivní', expired: 'Vypršel', revoked: 'Odvolaný' }[ban.status]}</td>
      <td>${ban.active ? `<button class="btn btn-ghost btn-sm" data-requires="a_rights_edit" data-ip-revoke="${ban.id}">Zrušit zákaz</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  }
  // ── Dialog pro zabanování (IP, důvod, platnost) ──
  let _banSubmit = null;
  function banModal() {
    let bg = el('ipBanBg');
    if (bg) return bg;
    bg = document.createElement('div');
    bg.className = 'modal-bg'; bg.id = 'ipBanBg'; bg.style.zIndex = '600';
    bg.innerHTML = `<div class="modal" style="max-width:520px">
      <div class="modal-hdr"><div class="modal-hdr-tx"><div class="modal-ttl" id="ipBanTtl">Zabanovat IP adresu</div><div class="modal-sub" id="ipBanSub"></div></div>
      <button class="modal-x" onclick="UI.closeModal('ipBanBg')">✕</button></div>
      <form class="modal-body" id="ipBanForm" style="padding:16px;display:flex;flex-direction:column;gap:12px">
        <label class="cf-field">IP adresa (IPv4 nebo IPv6)<input class="input cf-mono" id="ipBanIp" required maxlength="100" autocomplete="off"></label>
        <label class="cf-field">Důvod<input class="input" id="ipBanReason" required maxlength="1000"></label>
        <label class="cf-field">Platnost zákazu<select class="input" id="ipBanDuration">
          <option value="24">24 hodin</option><option value="168">7 dní</option><option value="720">30 dní</option><option value="0">Trvale</option>
        </select></label>
        <p class="cf-help" style="margin:0">Zákaz převezme webový server (Apache / nginx) při další synchronizaci.</p>
        <div style="display:flex;gap:8px;justify-content:flex-end">
          <button type="button" class="btn btn-ghost" onclick="UI.closeModal('ipBanBg')">Zrušit</button>
          <button type="submit" class="btn btn-danger" id="ipBanOk">Zablokovat IP</button>
        </div>
      </form></div>`;
    bg.addEventListener('click', event => { if (event.target === bg) UI.closeModal('ipBanBg'); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') UI.closeModal('ipBanBg'); });
    bg.querySelector('#ipBanForm').addEventListener('submit', async event => {
      event.preventDefault();
      if (!_banSubmit) return;
      const ip = el('ipBanIp').value.trim(), reason = el('ipBanReason').value.trim(), hours = Number(el('ipBanDuration').value);
      if (!ip || !reason) return;
      el('ipBanOk').disabled = true;
      try { if (await _banSubmit({ ip, reason, hours }) !== false) UI.closeModal('ipBanBg'); }
      finally { el('ipBanOk').disabled = false; }
    });
    document.body.appendChild(bg);
    return bg;
  }
  function openBanDialog({ title, sub = '', ip = '', ipLocked = false, reason = '', submit }) {
    banModal();
    el('ipBanTtl').textContent = title;
    el('ipBanSub').textContent = sub; el('ipBanSub').hidden = !sub;
    el('ipBanIp').value = ip; el('ipBanIp').readOnly = ipLocked;
    el('ipBanReason').value = reason;
    el('ipBanDuration').value = '720';
    el('ipBanOk').disabled = false;
    _banSubmit = submit;
    UI.openModal('ipBanBg');
    (ipLocked ? el('ipBanReason') : el('ipBanIp')).focus();
  }
  function ban(index) {
    if (!Permissions.has('a_rights_edit')) return Permissions.deny();
    const row = _rows[index];
    if (!row) return;
    const context = scope();
    openBanDialog({
      title: 'Zabanovat IP adresu', sub: `${row.date}: ${UI.fmtNum(row.count)} přístupů`,
      ip: row.ip, ipLocked: true, reason: 'Dosažen denní limit přístupů',
      submit: async ({ reason, hours }) => {
        if (!current(context)) return;
        try {
          await api('bans', 'POST', { ip: row.ip, source_ip: row.source_ip, date: row.date, threshold: row.threshold, duration_hours: hours, reason });
          if (current(context)) { UI.toast(`Zákaz ${row.ip} uložen`, 'success'); await loadBans(); }
        } catch (error) { if (current(context)) UI.toast(error.message, 'error', 8000); return false; }
      },
    });
  }
  function manualBan() {
    if (!Permissions.has('a_rights_edit')) return Permissions.deny();
    const context = scope();
    openBanDialog({
      title: 'Ruční zákaz IP adresy',
      submit: async ({ ip, reason, hours }) => {
        if (!current(context)) return;
        try {
          await api('bans', 'POST', { ip, reason, duration_hours: hours });
          if (current(context)) { UI.toast(`Zákaz ${ip} uložen`, 'success'); await loadBans(); }
        } catch (error) { if (current(context)) UI.toast(error.message, 'error'); return false; }
      },
    });
  }
  function revoke(id) {
    if (!Permissions.has('a_rights_edit')) return Permissions.deny();
    const ban = _bans.find(item => item.id === id), context = scope();
    if (!ban) return;
    UI.confirm('Zrušit zákaz?', ban.ip, async () => {
      if (!current(context)) return;
      try {
        await api('bans', 'DELETE', undefined, { id });
        if (current(context)) { UI.toast('Zákaz odvolán', 'success'); await loadBans(); }
      } catch (error) { if (current(context)) UI.toast(error.message, 'error'); }
    }, 'Zrušit zákaz');
  }
  function createFeedKey() {
    if (!Permissions.has('a_rights_edit')) return Permissions.deny();
    const context = scope();
    const create = async () => {
      if (!current(context)) return;
      try {
        const result = await api('feed-token', 'POST', {});
        if (!current(context)) return;
        el('ipFeedToken').value = result.token; el('ipFeedSecret').hidden = false; _installerNote();
        await loadBans();
      } catch (error) { if (current(context)) UI.toast(error.message, 'error'); }
    };
    if (_feedConfigured) UI.confirm('Obnovit klíč pro synchronizaci?', 'Původní klíč přestane okamžitě platit. Na webovém serveru (Apache / nginx) bude potřeba nastavit nový.', create, 'Obnovit klíč');
    else create();
  }
  async function downloadRules(server = 'apache') {
    const context = scope();
    try {
      const data = await api('export');
      if (!current(context)) return;
      const text = server === 'nginx' ? data.nginx : data.apache;
      if (typeof text !== 'string') throw new Error('Server nevrátil pravidla pro ' + server + '.');
      const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
      Object.assign(document.createElement('a'), { href: url, download: server === 'nginx' ? 'k7-ip-bans.nginx.conf' : 'k7-ip-bans.conf' }).click();
      URL.revokeObjectURL(url);
    } catch (error) { if (current(context)) UI.toast(error.message, 'error'); }
  }
  function downloadApache() { return downloadRules('apache'); }
  /** Vygeneruje install-ip-bans.sh pro tuto knihovnu a zvolený server (šablona + přiložený sync skript). */
  async function downloadInstaller() {
    const server = el('ipFeedServer')?.value === 'nginx' ? 'nginx' : 'apache';
    const feedUrl = el('ipFeedUrl')?.value || '';
    if (!feedUrl) return UI.toast('Chybí URL exportu.', 'warn');
    const tokenShown = !el('ipFeedSecret')?.hidden && /^[A-Za-z0-9_-]{43}$/.test(el('ipFeedToken')?.value || '');
    const token = tokenShown ? el('ipFeedToken').value : '';
    try {
      const [tpl, py] = await Promise.all(['scripts/install-ip-bans.sh.tpl', 'scripts/sync-ip-bans.py'].map(async path => {
        const response = await fetch(path + '?t=' + Date.now(), { cache: 'no-store' });
        if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
        return response.text();
      }));
      if (py.includes('K7_SYNC_PY_EOF')) throw new Error('Neplatný obsah sync skriptu.');
      const instance = new URL(feedUrl).searchParams.get('instance') || '';
      const values = {
        __SERVER__: server, __FEED_URL__: feedUrl.replace(/'/g, '%27'), __TOKEN__: token,
        __INSTANCE__: instance.replace(/[\r\n]/g, ''), __GENERATED__: new Date().toLocaleString('cs-CZ'),
        __SYNC_PY__: py.replace(/\n+$/, ''),
      };
      const script = tpl.replace(/__(SERVER|FEED_URL|TOKEN|INSTANCE|GENERATED|SYNC_PY)__/g, key => values[key]);
      const url = URL.createObjectURL(new Blob([script], { type: 'text/x-shellscript;charset=utf-8' }));
      Object.assign(document.createElement('a'), { href: url, download: 'install-ip-bans.sh' }).click();
      URL.revokeObjectURL(url);
      UI.toast(token ? 'Skript obsahuje klíč – zacházejte s ním jako s heslem a po instalaci ho smažte.' : 'Skript se při spuštění zeptá na klíč.', token ? 'warn' : 'success', 8000);
    } catch (error) { UI.toast('Skript nelze vygenerovat: ' + error.message, 'error'); }
  }
  function _installerNote() {
    const note = el('ipInstallerTokenNote'); if (!note) return;
    const shown = !el('ipFeedSecret')?.hidden && el('ipFeedToken')?.value;
    note.textContent = shown
      ? '🔑 Právě vytvořený klíč bude do skriptu vložen – soubor chraňte jako heslo a po instalaci ho smažte.'
      : 'Klíč se do skriptu nevkládá (aplikace ukládá jen jeho otisk). Skript se na něj při spuštění zeptá – nebo nejdřív klikněte na „Vytvořit / obnovit klíč“ a stáhněte skript s vloženým klíčem. Při aktualizaci použije klíč již uložený na serveru.';
  }
  /** Návod: zapojení include a příkaz synchronizace pro zvolený server (URL exportu doplněna). */
  function renderSetup() {
    _installerNote();
    if (!el('ipFeedServer') || !el('ipFeedCmd')) return;
    const nginx = el('ipFeedServer').value === 'nginx';
    const dir = nginx ? '/etc/nginx' : '/etc/httpd';
    const url = el('ipFeedUrl')?.value || 'https://ADMIN/k7_v2/ip-ban-feed.php?instance=…';
    el('ipFeedStepKey').value = `install -m 600 /dev/null ${dir}/k7-ban-feed.token\nnano ${dir}/k7-ban-feed.token   # vložte klíč a uložte`;
    el('ipFeedStepInit').value = nginx
      ? `echo '# K7: zatim zadne zakazy' > ${dir}/k7-ip-bans.conf`
      : `printf '<RequireAll>\\n    Require all granted\\n</RequireAll>\\n' > ${dir}/k7-ip-bans.conf`;
    el('ipFeedStepConfLbl').textContent = nginx
      ? '3. Vložte soubor do bloku server { … } příslušného webu a otestujte: nginx -t && nginx -s reload'
      : '3. Vložte soubor do VirtualHostu příslušného webu a otestujte: apachectl configtest && apachectl -k graceful';
    el('ipFeedConf').value = nginx
      ? `server {\n    # …\n    include ${dir}/k7-ip-bans.conf;\n}\n# location s vlastními allow/deny pravidla ze server bloku nedědí – tam include vložte také`
      : `<Location "/">\n    AuthMerging And\n    Include ${dir}/k7-ip-bans.conf\n</Location>`;
    el('ipFeedCmd').value = `python3 /usr/local/sbin/sync-ip-bans.py \\\n  --server ${nginx ? 'nginx' : 'apache'} \\\n  --url '${url.replace(/'/g, "%27")}' \\\n  --token-file ${dir}/k7-ban-feed.token \\\n  --output ${dir}/k7-ip-bans.conf \\\n  --dry-run`;
  }
  // ── Geolokace IP (veřejné API ipwho.is, HTTPS + CORS, bez klíče) ──
  const _geoCache = new Map();
  function geoModal() {
    let bg = el('ipGeoBg');
    if (bg) return bg;
    bg = document.createElement('div');
    bg.className = 'modal-bg'; bg.id = 'ipGeoBg'; bg.style.zIndex = '600';
    bg.innerHTML = `<div class="modal" style="max-width:520px">
      <div class="modal-hdr"><div class="modal-hdr-tx"><div class="modal-ttl">Lokace IP adresy</div><div class="modal-sub cf-mono" id="ipGeoSub"></div></div>
      <button class="modal-x" onclick="UI.closeModal('ipGeoBg')">✕</button></div>
      <div class="modal-body" id="ipGeoBody" style="padding:16px"></div></div>`;
    bg.addEventListener('click', event => { if (event.target === bg) UI.closeModal('ipGeoBg'); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') UI.closeModal('ipGeoBg'); });
    document.body.appendChild(bg);
    return bg;
  }
  function renderGeo(ip, data) {
    const conn = data.connection || {};
    const items = [
      ['Země', [data.flag?.emoji, data.country, data.country_code && `(${data.country_code})`].filter(Boolean).join(' ')],
      ['Region', data.region], ['Město', [data.postal, data.city].filter(Boolean).join(' ')],
      ['Poskytovatel (ISP)', conn.isp], ['Organizace', conn.org], ['AS', conn.asn && `AS${conn.asn}`],
      ['Doména', conn.domain], ['Časové pásmo', data.timezone?.id],
      ['Souřadnice', Number.isFinite(data.latitude) ? `${data.latitude}, ${data.longitude}` : ''],
    ].filter(([, value]) => value);
    const map = Number.isFinite(data.latitude)
      ? `<p style="margin-top:12px"><a href="https://www.openstreetmap.org/?mlat=${data.latitude}&mlon=${data.longitude}#map=10/${data.latitude}/${data.longitude}" target="_blank" rel="noopener noreferrer">Zobrazit na mapě ↗</a></p>` : '';
    el('ipGeoBody').innerHTML = `<table class="dt"><tbody>${items.map(([key, value]) => `<tr><th style="text-align:left;width:40%">${esc(key)}</th><td>${esc(value)}</td></tr>`).join('')}</tbody></table>${map}
      <p class="cf-help" style="margin-top:12px">Zdroj: ipwho.is · Geolokace je orientační (obvykle přesná na úroveň města/poskytovatele).</p>`;
  }
  async function showGeo(ip) {
    geoModal();
    el('ipGeoSub').textContent = ip;
    el('ipGeoBody').innerHTML = '<p class="cf-help">Načítám lokaci…</p>';
    UI.openModal('ipGeoBg');
    try {
      let data = _geoCache.get(ip);
      if (!data) {
        const response = await fetch('https://ipwho.is/' + encodeURIComponent(ip) + '?lang=cs', { cache: 'no-store', referrerPolicy: 'no-referrer' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        data = await response.json();
        if (data.success === false) throw new Error(data.message || 'Služba lokaci nevrátila.');
        _geoCache.set(ip, data);
      }
      if (el('ipGeoSub').textContent === ip) renderGeo(ip, data);
    } catch (error) {
      if (el('ipGeoSub').textContent === ip) el('ipGeoBody').innerHTML = `<p class="cf-help">Lokaci se nepodařilo zjistit: ${esc(error.message)}</p>`;
    }
  }
  document.addEventListener('click', event => {
    const geo = event.target.closest('[data-ip-geo]'); if (geo) return showGeo(geo.dataset.ipGeo);
    const add = event.target.closest('[data-ip-ban]'); if (add) ban(Number(add.dataset.ipBan));
    const remove = event.target.closest('[data-ip-revoke]'); if (remove) revoke(Number(remove.dataset.ipRevoke));
  });
  window.addEventListener('k7-permissions', () => {
    if (!Permissions.has('a_rights_edit') && el('ipFeedToken')) { el('ipFeedToken').value = ''; el('ipFeedSecret').hidden = true; }
    if (_context && _context !== scope()) {
      ++_generation; _context = ''; _rows = []; _bans = [];
      if (el('ipFeedToken')) { el('ipFeedToken').value = ''; el('ipFeedSecret').hidden = true; }
      if (el('ipReportRun')) el('ipReportRun').disabled = false;
      renderReport(); renderBans();
    }
  });
  return { init, report, showGeo, loadBans, renderBans, manualBan, createFeedKey, downloadApache, downloadRules, downloadInstaller, renderSetup, days };
})();
window.IPActivity = IPActivity;
