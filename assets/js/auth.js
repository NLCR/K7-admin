/**
 * assets/js/auth.js
 * Keycloak autentizace s PHP proxy pro CORS bypass
 *
 * Flow:
 *  1. Zobraz výběr knihovny (pokud není v sessionStorage)
 *  2. Uživatel vybere → ulož do sessionStorage → redirect na KC login
 *  3. KC vrátí ?code=... v URL fragmentu
 *  4. Vyměň code za token přes PHP proxy (server→server, bez CORS)
 *  5. Uchovej token v paměti, obnovuj přes proxy
 */

const Auth = (() => {
  const SESSION_KEY  = 'k7admin_instance';
  const PROXY_URL    = 'auth-proxy.php';

  let _token        = null;
  let _refreshToken = null;
  let _parsed       = null;
  let _refreshTimer = null;
  let _codeVerifier = null; // PKCE

  // ── INIT ──────────────────────────────────────────────────────────────────
  async function init() {
    // 1. Načti instance ze serveru (vždy, i po KC redirectu)
    await Instances.init();

    // 2. Zpracuj KC callback (code v URL hash nebo query)
    const code = _extractCode();
    if (code) {
      await _handleCallback(code);
      return true;
    }

    // 3. Je uložena instance ze session?
    const saved = _loadSession();
    if (!saved) {
      _showPicker();
      return false;
    }

    // 4. Zkus načíst uložený token ze sessionStorage
    const storedToken = _loadToken();
    if (storedToken && !_isExpired(storedToken.parsed)) {
      _token        = storedToken.access;
      _refreshToken = storedToken.refresh;
      _parsed       = storedToken.parsed;
      Instances.applyByLogin(saved);
      _updateUI(_parsed);
      await Permissions.load();
      _hideOverlay();
      _scheduleRefresh(storedToken.expiresIn || 300);
      return true;
    }

    // 5. Token není nebo expiroval → redirect na KC login
    Instances.applyByLogin(saved);
    const cfg = window.K7Config.keycloak;
    if (!cfg.url || cfg.url === 'null') {
      _devMode();
      return false;
    }
    _loginRedirect(cfg);
    return false;
  }

  // ── KC LOGIN REDIRECT ─────────────────────────────────────────────────────
  function _loginRedirect(cfg) {
    const redirectUri = _redirectUri();
    const params = new URLSearchParams({
      client_id:    cfg.client,
      redirect_uri: redirectUri,
      response_type:'code',
      scope:        'openid profile email',
      state:        _randomStr(16),
      nonce:        _randomStr(16),
    });
    const loginUrl = `${cfg.url}/realms/${cfg.realm}/protocol/openid-connect/auth?${params}`;
    console.log('[Auth] Redirect →', loginUrl);
    window.location.href = loginUrl;
  }

  // ── KC CALLBACK ───────────────────────────────────────────────────────────
  async function _handleCallback(code) {
    // Vyčisti code z URL (aby se reload neopakoval)
    history.replaceState(null, '', window.location.pathname);

    const saved = _loadSession();
    if (!saved) { _showPicker('Chyba: instance nenalezena v session'); return; }
    Instances.applyByLogin(saved);

    const cfg      = window.K7Config.keycloak;
    const verifier = (() => { try { return sessionStorage.getItem('k7_cv') || ''; } catch { return ''; } })();

    _showLoading('Přihlašuji…');

    try {
      const resp = await fetch(PROXY_URL, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action:        'token',
          kc_url:        cfg.url,
          realm:         cfg.realm,
          client_id:     cfg.client,
          code:          code,
          redirect_uri:  _redirectUri(),
        }),
      });

      const data = await resp.json();

      if (!resp.ok || data.error) {
        throw new Error(data.error_description || data.error || `HTTP ${resp.status}`);
      }

      _storeTokens(data);
      _updateUI(_parsed);
      await Permissions.load();
      _hideOverlay();
      _scheduleRefresh(data.expires_in || 300);
      console.log('[Auth] ✓ Přihlášen:', _parsed?.preferred_username);

    } catch (e) {
      console.error('[Auth] Token exchange error:', e);
      _clearSession();
      _showPicker('Chyba přihlášení: ' + e.message);
    }
  }

  // ── TOKEN REFRESH (přes proxy) ────────────────────────────────────────────
  function _scheduleRefresh(expiresIn) {
    if (_refreshTimer) clearTimeout(_refreshTimer);
    // Obnov 60s před expirací
    const delay = Math.max((expiresIn - 60) * 1000, 10_000);
    _refreshTimer = setTimeout(_doRefresh, delay);
  }

  async function _doRefresh() {
    if (!_refreshToken) return;
    const saved = _loadSession();
    if (!saved) return;
    const cfg = window.K7Config.keycloak;

    try {
      const resp = await fetch(PROXY_URL, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action:        'refresh',
          kc_url:        cfg.url,
          realm:         cfg.realm,
          client_id:     cfg.client,
          refresh_token: _refreshToken,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || data.error) throw new Error(data.error || `HTTP ${resp.status}`);
      _storeTokens(data);
      _updateUI(_parsed);
      await Permissions.load();
      _scheduleRefresh(data.expires_in || 300);
      console.log('[Auth] Token obnoven');
    } catch (e) {
      console.warn('[Auth] Refresh selhal:', e.message, '→ přihlášení');
      _clearSession();
      _loginRedirect(window.K7Config.keycloak);
    }
  }

  // ── TOKEN HELPERS ─────────────────────────────────────────────────────────
  function _storeTokens(data) {
    _token        = data.access_token;
    _refreshToken = data.refresh_token;
    _parsed       = _parseJwt(_token);
    try {
      sessionStorage.setItem('k7_token', JSON.stringify({
        access:    _token,
        refresh:   _refreshToken,
        parsed:    _parsed,
        expiresIn: data.expires_in,
      }));
    } catch {}
  }
  function _loadToken() {
    try { const v = sessionStorage.getItem('k7_token'); return v ? JSON.parse(v) : null; } catch { return null; }
  }
  function _isExpired(parsed) {
    if (!parsed?.exp) return true;
    return parsed.exp * 1000 < Date.now() + 30_000;
  }
  function _parseJwt(token) {
    try {
      const b64 = token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
      return JSON.parse(atob(b64));
    } catch { return {}; }
  }

  // ── PKCE ──────────────────────────────────────────────────────────────────
  // crypto.subtle je dostupné POUZE na HTTPS nebo localhost.
  // Na http:// (např. interní IP) používáme SHA-256 bez Web Crypto API.

  function _generateCodeVerifier() {
    // crypto.getRandomValues funguje i na HTTP (není součástí "secure context")
    const arr = new Uint8Array(32);
    crypto.getRandomValues(arr);
    return btoa(String.fromCharCode(...arr)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
  }

  async function _pkceChallenge(verifier) {
    // Pokus o crypto.subtle (HTTPS/localhost)
    if (window.isSecureContext && crypto.subtle) {
      try {
        const data   = new TextEncoder().encode(verifier);
        const digest = await crypto.subtle.digest('SHA-256', data);
        return btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
      } catch {}
    }
    // Fallback pro HTTP: SHA-256 čistým JS (bez externích knihoven)
    return _sha256Base64url(verifier);
  }

  // SHA-256 implementace v čistém JS — funguje na HTTP i HTTPS
  function _sha256Base64url(str) {
    // Konvertuj string na bajty
    const bytes = [];
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) { bytes.push(0xc0|(c>>6)); bytes.push(0x80|(c&0x3f)); }
      else { bytes.push(0xe0|(c>>12)); bytes.push(0x80|((c>>6)&0x3f)); bytes.push(0x80|(c&0x3f)); }
    }
    // SHA-256 konstanty
    const K = [
      0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
    ];
    let h0=0x6a09e667,h1=0xbb67ae85,h2=0x3c6ef372,h3=0xa54ff53a;
    let h4=0x510e527f,h5=0x9b05688c,h6=0x1f83d9ab,h7=0x5be0cd19;
    const msg = [...bytes, 0x80];
    while (msg.length % 64 !== 56) msg.push(0);
    const bitLen = bytes.length * 8;
    for (let i = 7; i >= 0; i--) msg.push((bitLen / Math.pow(2, i * 8)) & 0xff);
    for (let i = 0; i < msg.length; i += 64) {
      const w = [];
      for (let j = 0; j < 16; j++) w.push((msg[i+j*4]<<24)|(msg[i+j*4+1]<<16)|(msg[i+j*4+2]<<8)|msg[i+j*4+3]);
      for (let j = 16; j < 64; j++) {
        const s0 = _rotr(w[j-15],7)^_rotr(w[j-15],18)^(w[j-15]>>>3);
        const s1 = _rotr(w[j-2],17)^_rotr(w[j-2],19)^(w[j-2]>>>10);
        w.push((w[j-16]+s0+w[j-7]+s1)|0);
      }
      let [a,b,c,d,e,f,g,h] = [h0,h1,h2,h3,h4,h5,h6,h7];
      for (let j = 0; j < 64; j++) {
        const S1  = _rotr(e,6)^_rotr(e,11)^_rotr(e,25);
        const ch  = (e&f)^(~e&g);
        const t1  = (h+S1+ch+K[j]+w[j])|0;
        const S0  = _rotr(a,2)^_rotr(a,13)^_rotr(a,22);
        const maj = (a&b)^(a&c)^(b&c);
        const t2  = (S0+maj)|0;
        [h,g,f,e,d,c,b,a] = [g,f,e,(d+t1)|0,c,b,a,(t1+t2)|0];
      }
      h0=(h0+a)|0; h1=(h1+b)|0; h2=(h2+c)|0; h3=(h3+d)|0;
      h4=(h4+e)|0; h5=(h5+f)|0; h6=(h6+g)|0; h7=(h7+h)|0;
    }
    const hash = [h0,h1,h2,h3,h4,h5,h6,h7]
      .map(n => ('00000000'+(n>>>0).toString(16)).slice(-8)).join('');
    // Hex → binary → base64url
    const bin = hash.match(/.{2}/g).map(h => String.fromCharCode(parseInt(h,16))).join('');
    return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
  }

  function _rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

  function _redirectUri() {
    // 1. Per-instance redirect URI z dbkram.json (inst.redirectUri)
    const instUri = window.K7Config.keycloak.redirectUri;
    if (instUri) return instUri;
    // 2. Globální override z config.php (KC_REDIRECT_URI)
    const override = document.getElementById('kcRedirectUri')?.value;
    if (override) return override;
    // 3. Automatické zjištění z aktuální URL
    return window.location.origin + window.location.pathname;
  }

  function _randomStr(n) {
    const arr = new Uint8Array(n);
    crypto.getRandomValues(arr);
    return [...arr].map(b => b.toString(16).padStart(2,'0')).join('');
  }

  // ── URL CODE EXTRACT ──────────────────────────────────────────────────────
  function _extractCode() {
    // KC vrací code v URL hash fragmentu (response_mode=fragment)
    // např. #state=...&code=...&session_state=...
    const hash   = window.location.hash.slice(1);
    const search = window.location.search.slice(1);
    for (const part of [hash, search]) {
      const p = new URLSearchParams(part);
      const c = p.get('code');
      if (c) return c;
    }
    return null;
  }

  // ── INSTANCE PICKER ────────────────────────────────────────────────────────
  function _showPicker(errorMsg) {
    const overlay = document.getElementById('loginOverlay');
    if (!overlay) return;
    overlay.classList.remove('hidden');
    overlay.style.cssText = `
      position:fixed;inset:0;z-index:9999;
      background:radial-gradient(ellipse at 30% 60%,rgba(34,211,200,.08) 0%,transparent 55%),
                 radial-gradient(ellipse at 75% 20%,rgba(167,139,250,.08) 0%,transparent 55%),
                 var(--ink);
      display:flex;align-items:flex-start;justify-content:center;
      overflow-y:auto;padding:24px 16px;
    `;

    const instances = Instances.getList();
    const hasKC     = instances.filter(i => i.login);
    const noKC      = instances.filter(i => !i.login);

    overlay.innerHTML = `
      <div style="width:480px;max-width:96vw;margin:auto;
        background:var(--ink-2);border:1px solid var(--border-strong);
        border-radius:var(--r-xl);padding:40px 44px;box-shadow:var(--shadow-lg);
        animation:fadeIn .3s ease">
        <div style="font-size:2.8rem;text-align:center;margin-bottom:16px">📚</div>
        <div style="font-size:1.7rem;font-weight:700;color:var(--white);text-align:center;
          letter-spacing:-.02em;margin-bottom:8px">Kramerius 7</div>
        <div id="pickerSub" style="color:var(--mist);font-size:.92rem;text-align:center;
          margin-bottom:28px;line-height:1.6">
          ${errorMsg
            ? `<span style="color:var(--rose)">⚠ ${UI.esc(errorMsg)}</span>`
            : 'Vyberte knihovnu pro přihlášení'}
        </div>
        <button type="button" onclick="KcHelp.open()" class="kch-link">
          ❓ Přihlášení nefunguje? Návod, jak tuto administraci povolit v Keycloaku knihovny
        </button>

        ${hasKC.length ? `
          <div style="font-size:.72rem;font-weight:700;color:var(--mist);text-transform:uppercase;
            letter-spacing:.08em;margin-bottom:9px">Přihlášení přes Keycloak</div>
          <div style="display:flex;flex-direction:column;gap:7px;margin-bottom:${noKC.length?'20px':'0'}">
            ${hasKC.map(inst => `
              <button data-a="select-inst" data-t="${Instances.indexOf(inst)}"
                style="display:flex;align-items:center;gap:12px;padding:12px 15px;
                  background:var(--ink-3);border:1px solid var(--border-mid);
                  border-radius:var(--r);cursor:pointer;text-align:left;width:100%;
                  transition:border-color .17s,background .17s;color:inherit;font-family:var(--font)"
                onmouseover="this.style.borderColor='var(--teal)';this.style.background='var(--ink-4)'"
                onmouseout="this.style.borderColor='var(--border-mid)';this.style.background='var(--ink-3)'">
                <span style="font-size:1.35rem;flex-shrink:0">🏛️</span>
                <div style="flex:1;min-width:0">
                  <div style="font-weight:700;color:var(--white);font-size:.92rem">${UI.esc(inst.name)}</div>
                  <div style="font-size:.72rem;color:var(--mist);font-family:var(--mono);
                    overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${UI.esc(inst.login || inst.api)}</div>
                </div>
                <span style="color:var(--teal);flex-shrink:0">→</span>
              </button>`).join('')}
          </div>` : ''}

        ${noKC.length ? `
          <div style="font-size:.72rem;font-weight:700;color:var(--mist);text-transform:uppercase;
            letter-spacing:.08em;margin-bottom:9px">Bez přihlášení</div>
          <div style="display:flex;flex-direction:column;gap:7px">
            ${noKC.map(inst => `
              <button data-a="select-inst" data-t="${Instances.indexOf(inst)}"
                style="display:flex;align-items:center;gap:12px;padding:12px 15px;
                  background:var(--ink-3);border:1px solid var(--border);
                  border-radius:var(--r);cursor:pointer;text-align:left;width:100%;
                  transition:border-color .17s,background .17s;color:inherit;font-family:var(--font)"
                onmouseover="this.style.borderColor='var(--mist)';this.style.background='var(--ink-4)'"
                onmouseout="this.style.borderColor='var(--border)';this.style.background='var(--ink-3)'">
                <span style="font-size:1.35rem;flex-shrink:0">🔓</span>
                <div style="flex:1;min-width:0">
                  <div style="font-weight:600;color:var(--cloud);font-size:.9rem">${UI.esc(inst.name)}</div>
                  <div style="font-size:.72rem;color:var(--mist);font-family:var(--mono);
                    overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${UI.esc(inst.api)}</div>
                </div>
                <span style="color:var(--mist);flex-shrink:0">→</span>
              </button>`).join('')}
          </div>` : ''}

        ${!instances.length ? `<div class="inline-loader"><div class="loader"></div> Načítám seznam…</div>` : ''}

        <div style="height:1px;background:var(--border-mid);margin:24px 0"></div>
        <div style="color:var(--mist);font-size:.72rem;text-align:center;font-family:var(--mono)">
          Kramerius 7 Admin v${window.APP_VERSION || '2.1'}
        </div>
      </div>`;
  }

  function _showLoading(msg) {
    const sub = document.getElementById('pickerSub');
    if (sub) sub.innerHTML = `<span style="color:var(--teal)">🔑 ${UI.esc(msg)}</span>`;
  }

  // ── SELECT INSTANCE (klik v pickeru) ──────────────────────────────────────
  async function selectInstance(idx) {
    const inst = Instances.getList()[idx];
    if (!inst) return;

    _saveSession(inst);
    Instances.applyByLogin(inst);

    if (!inst.login) {
      // Instance bez KC — dev mode
      _devMode();
      Instances.selectByIndex(idx);
      return;
    }

    // Redirect na KC login
    const cfg = window.K7Config.keycloak;
    if (!cfg.url) { _showPicker('Tato instance nemá Keycloak URL'); return; }

    _showLoading('Přesměrovávám na přihlášení…');

    // Malé zpoždění aby uživatel viděl zprávu
    setTimeout(() => _loginRedirect(cfg), 300);
  }

  // ── LOGOUT ────────────────────────────────────────────────────────────────
  async function logout() {
    const refresh = _refreshToken;
    _clearSession();
    _token = null; _refreshToken = null; _parsed = null;
    window._k7token = '';
    Permissions.reset();
    Permissions.apply();
    if (_refreshTimer) { clearTimeout(_refreshTimer); _refreshTimer = null; }

    // Odhlášení na KC přes proxy (invaliduje refresh token)
    const saved = _loadSession(); // už smazáno, ale zkus
    const cfg   = window.K7Config.keycloak;
    if (refresh && cfg.url) {
      fetch(PROXY_URL, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action:'logout', kc_url:cfg.url, realm:cfg.realm, client_id:cfg.client, refresh_token:refresh }),
      }).catch(() => {});
    }

    _showPicker();
  }

  // ── DEV MODE ──────────────────────────────────────────────────────────────
  function _devMode(msg) {
    _token = null;
    _refreshToken = null;
    _parsed = { preferred_username: 'Nepřihlášený uživatel' };
    Permissions.reset();
    _updateUI(_parsed);
    _hideOverlay();
    if (msg) console.warn('[Auth devMode]', msg);
  }

  // ── SESSION ───────────────────────────────────────────────────────────────
  function _saveSession(inst) { try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(inst)); } catch {} }
  function _loadSession()     { try { const v = sessionStorage.getItem(SESSION_KEY); return v ? JSON.parse(v) : null; } catch { return null; } }
  function _clearSession()    { try { sessionStorage.removeItem(SESSION_KEY); sessionStorage.removeItem('k7_token'); sessionStorage.removeItem('k7_cv'); } catch {} }

  // ── UI ────────────────────────────────────────────────────────────────────
  function _updateUI(parsed) {
    // Ulož token pro api-proxy.php
    window._k7token = _token || '';
    const name     = parsed?.preferred_username || parsed?.name || '?';
    const initials = name.slice(0, 2).toUpperCase();
    const roles    = (parsed?.realm_access?.roles || [])
      .filter(r => !r.startsWith('default') && !r.startsWith('offline') && !r.startsWith('uma'))
      .join(', ') || 'přihlášen';
    const inst     = Instances.getCurrent();

    const hdrUser = document.getElementById('hdrUser');
    if (hdrUser) hdrUser.innerHTML = `
      <span class="hdr-av">${initials}</span>
      <span>${UI.esc(name)}</span>
      ${inst ? `<span style="opacity:.5;font-size:.75rem">· ${UI.esc(inst.name)}</span>` : ''}`;
  }

  function _hideOverlay() {
    const el = document.getElementById('loginOverlay');
    if (el) el.classList.add('hidden');
  }

  // ── PUBLIC ────────────────────────────────────────────────────────────────
  function getToken()        { return _token; }
  function isAuthenticated() { return !!_token && _token !== 'dev-token' && !_isExpired(_parsed); }
  function getName()         { return _parsed?.preferred_username || 'Uživatel'; }

  return { init, selectInstance, getToken, isAuthenticated, getName, logout };
})();
window.Auth = Auth;
