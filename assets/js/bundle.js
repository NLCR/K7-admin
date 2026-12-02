/* K7 Admin bundle.js — GENERATED, do not edit */
"use strict";


/* ── config.js */
/**
 * assets/js/config.js
 * Runtime konfigurace — přepisuje PHP define z index.php
 *
 * Hodnoty jsou vloženy PHP do atributů na stránce, JS je jen čte.
 * Keycloak URL se mění dynamicky při přepnutí instance (instances.js).
 */
window.K7Config = {
  apiBase:      document.getElementById('apiBaseInput')?.value    || 'https://admin-api.prod-k7.nkp.cz',
  adminApiBase: document.getElementById('apiBaseInput')?.value    || 'https://admin-api.prod-k7.nkp.cz',
  publicBase:   document.getElementById('publicBaseInput')?.value || 'https://kramerius7.nkp.cz',
  authorApi:    document.getElementById('authorApiInput')?.value || 'authors-api.php',
  keycloak: {
    url:    document.getElementById('kcUrlInput')?.value    || 'https://eduid.kramerius7.nkp.cz',
    realm:  document.getElementById('kcRealmInput')?.value  || 'kramerius',
    client: document.getElementById('kcClientInput')?.value || 'krameriusClient',
  },
};


/* ── state.js */
/**
 * assets/js/state.js
 * Globální stav aplikace
 */

var State = (() => {
  let _s = {
    docs: [],
    selected: new Set(),
    total: 0,
    page: 0,
    loading: false,
    licenses: [],       // dostupné licence z API
    modalPid: null,
    analyzedPids: [],
    // filtry
    sort: 'created DESC',
    pageSize: 100,
    viewMode: 'main',   // main | volumes | issues | pages
  };

  const _listeners = {};

  function get(key) { return key ? _s[key] : { ..._s, selected: new Set(_s.selected) }; }

  function set(key, val) {
    if (typeof key === 'object') { Object.assign(_s, key); _emit('change', _s); }
    else { _s[key] = val; _emit(key, val); _emit('change', _s); }
  }

  function on(event, fn) {
    (_listeners[event] = _listeners[event] || []).push(fn);
  }
  function _emit(event, data) {
    (_listeners[event] || []).forEach(fn => fn(data));
  }

  // Selection helpers
  function toggleSelect(pid) {
    _s.selected.has(pid) ? _s.selected.delete(pid) : _s.selected.add(pid);
    _emit('selection', _s.selected);
  }
  function selectAll(pids)  { pids.forEach(p => _s.selected.add(p));    _emit('selection', _s.selected); }
  function selectNone()     { _s.selected.clear();                       _emit('selection', _s.selected); }
  function isSelected(pid)  { return _s.selected.has(pid); }
  function getSelected()    { return [..._s.selected]; }
  function selCount()       { return _s.selected.size; }

  return { get, set, on, toggleSelect, selectAll, selectNone, isSelected, getSelected, selCount };
})();


/* ── permissions.js */
/** Effective Kramerius permissions; Keycloak role names never grant actions. */
var Permissions = (() => {
  const REPO = 'uuid:1';
  const OBJECT_TTL = 120000; // práva k objektu: 2 min (server je ověřuje vždy znovu)
  let _actions = new Set();
  let _user = {};
  let _objects = new Map();
  let _base = '';
  let _token = '';
  let _ready = false;
  let _loading = false;
  let _generation = 0;
  let _active = 0;
  let _queue = [];
  let _scheduled = false;
  let _timer;

  function base() { return (window.K7Config.adminApiBase || window.K7Config.apiBase || '').replace(/\/$/, ''); }
  function token() { return window.Auth?.getToken() || ''; }
  function sameInstance() {
    try {
      const saved = JSON.parse(sessionStorage.getItem('k7admin_instance') || 'null');
      return !!saved && saved.api === window.Instances?.getCurrent()?.api;
    } catch { return false; }
  }
  function valid() { return _ready && _base === base() && _token === token() && window.Auth?.isAuthenticated() && sameInstance(); }
  function reset() {
    ++_generation;
    _ready = false;
    _loading = false;
    _actions = new Set();
    _user = {};
    _objects = new Map();
    _queue.splice(0).forEach(job => job.resolve(new Set()));
    schedule();
  }

  async function request(pid, apiBase, accessToken) {
    const response = await fetch('auth-proxy.php', {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'permissions', apiBase, token: accessToken, pid }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.user?.authenticated !== true || !Array.isArray(data.actions)) {
      throw new Error(data.error || `Oprávnění nelze ověřit (HTTP ${response.status}).`);
    }
    return data;
  }

  async function load() {
    // Periodické obnovení (stejná instance i token) nesmí mazat cache práv k objektům –
    // jinak se každou minutu znovu ptáme na každou sbírku / dokument.
    if (_ready && !_loading && _base === base() && _token === token() && valid()) {
      // Tichá obnova: stejná instance i token → jen přenačti práva k repozitáři, nic neresetuj.
      const generation = _generation, apiBase = _base, accessToken = _token;
      try {
        const data = await request(REPO, apiBase, accessToken);
        if (generation !== _generation || apiBase !== base() || accessToken !== token()) return false;
        _actions = new Set(data.actions); _user = data.user;
        _objects.set(REPO, { actions: _actions, expires: Date.now() + 60000 });
        window.dispatchEvent(new CustomEvent('k7-permissions', { detail: data }));
        return true;
      } catch { return false; } // dočasná chyba: ponech poslední známá práva
      finally { if (generation === _generation) { apply(); window._updateReadonlyMode?.(); } }
    }
    reset();
    _loading = true;
    const generation = _generation;
    const apiBase = base(), accessToken = token();
    if (!window.Auth?.isAuthenticated() || !sameInstance()) { _loading = false; apply(); return false; }
    try {
      const data = await request(REPO, apiBase, accessToken);
      if (generation !== _generation || apiBase !== base() || accessToken !== token()) return false;
      _base = apiBase; _token = accessToken;
      _actions = new Set(data.actions);
      _user = data.user;
      _objects.set(REPO, { actions: _actions, expires: Date.now() + 60000 });
      _ready = true;
      window.dispatchEvent(new CustomEvent('k7-permissions', { detail: data }));
      return true;
    } catch (error) {
      if (generation === _generation) window.UI?.toast(error.message, 'error', 8000);
      return false;
    } finally {
      if (generation === _generation) { _loading = false; apply(); window._updateReadonlyMode?.(); }
    }
  }

  function _pump() {
    while (_active < 5 && _queue.length) {
      const job = _queue.shift();
      if (job.generation !== _generation) { job.resolve(new Set()); continue; }
      ++_active;
      request(job.pid, job.base, job.token).then(data => {
        const actions = new Set(data.actions);
        if (job.generation === _generation) _objects.set(job.pid, { actions, expires: Date.now() + OBJECT_TTL });
        job.resolve(actions);
      }).catch(() => {
        if (job.generation === _generation) _objects.set(job.pid, { actions: new Set(), expires: Date.now() + 10000 });
        job.resolve(new Set());
      }).finally(() => { --_active; _pump(); schedule(); });
    }
  }

  function objectActions(pid) {
    if (!valid()) return Promise.resolve(new Set());
    const cached = _objects.get(pid);
    if (cached?.promise) return cached.promise;
    if (cached?.expires > Date.now()) return Promise.resolve(cached.actions);
    const promise = new Promise(resolve => _queue.push({ pid, resolve, generation: _generation, base: _base, token: _token }));
    _objects.set(pid, { actions: cached?.actions, promise }); // stará hodnota platí, než přijde nová
    _pump();
    return promise;
  }

  function has(required, pid = REPO) {
    if (!valid()) return false;
    let actions = _actions;
    if (pid !== REPO) {
      const cached = _objects.get(pid);
      if (!cached || !(cached.expires > Date.now())) objectActions(pid); // obnova na pozadí
      if (!cached?.actions) return false;
      actions = cached.actions; // i prošlou hodnotu použijeme do příchodu nové (bez blikání)
    }
    return String(required).split('|').some(action => actions.has(action));
  }

  async function requireAction(required, pid = REPO) {
    if (pid !== REPO) await objectActions(pid);
    if (!has(required, pid)) throw new Error('Nemáte oprávnění k této akci.');
  }

  const TABS = {
    operations: 'a_index|a_process_edit|a_delete|a_set_accessibility',
    collections: 'a_collections_read', curated: 'a_collections_read',
    processes: 'a_process_read|a_process_edit', activity: 'a_statistics', stats: 'a_statistics', ips: 'a_statistics',
    config: 'a_admin_read|a_rights_edit|a_roles_read|a_roles_edit|a_criteria_read',
  };
  function canTab(name) { return !TABS[name] || has(TABS[name]); }
  function deny() { window.UI?.toast('Nemáte oprávnění k této akci.', 'warn'); return false; }

  function elementAllowed(element) {
    if (element.dataset.a === 'proc-kill' && !has('a_process_edit')) {
      if (!has('a_owner_process_edit')) return false;
      const owner = element.dataset.processOwner;
      if (!owner || ![_user.uid, _user.name, _user.id, window.Auth?.getName()].some(name => name != null && String(name) === owner)) return false;
    }
    if (element.dataset.permissionSelection) {
      const pids = element.dataset.permissionSelection === 'analyzer'
        ? Array.from(document.querySelectorAll('.an-chk:checked'), input => input.dataset.pid)
        : State.getSelected();
      if (pids.length) return pids.every(pid => has(element.dataset.requires, pid));
    }
    if (element.dataset.permissionContext === 'modal') return has(element.dataset.requires, State.get('modalPid') || REPO);
    if (element.dataset.permissionTarget) {
      const pid = document.getElementById(element.dataset.permissionTarget)?.value;
      return has(element.dataset.requires, pid || REPO);
    }
    const pid = element.dataset.permissionPid || REPO;
    return has(element.dataset.requires, pid);
  }

  function apply() {
    document.querySelectorAll('[data-tab]').forEach(element => {
      element.classList.toggle('permission-denied', !canTab(element.dataset.tab));
    });
    document.querySelectorAll('[data-requires]').forEach(element => {
      // Prvky s právy k objektu na skryté záložce / v zavřeném dialogu nevyhodnocovat –
      // zbytečně by stahovaly oprávnění. Při zobrazení se obsah překreslí a vyhodnotí znovu.
      if ((element.dataset.permissionPid || element.dataset.permissionSelection) && element.closest('.panel:not(.active), .modal-bg:not(.open)')) return;
      const allowed = elementAllowed(element);
      element.classList.toggle('permission-denied', !allowed);
      element.setAttribute('aria-disabled', String(!allowed));
    });
    document.body?.classList.remove('permissions-pending');
    const active = document.querySelector('.tab.active[data-tab]');
    if (active && !_loading && !canTab(active.dataset.tab)) {
      window.UI?.switchTab('documents');
      window._updateUrl?.('documents', false);
    }
  }
  function schedule() {
    if (_scheduled) return;
    _scheduled = true;
    queueMicrotask(() => { _scheduled = false; apply(); });
  }

  document.addEventListener('DOMContentLoaded', () => {
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    for (const type of ['click', 'change', 'input', 'submit']) document.addEventListener(type, event => {
      if (type === 'change' || type === 'input') schedule();
      const element = event.target.closest?.('[data-requires], [data-tab]');
      if (!element) return;
      const allowed = element.hasAttribute('data-requires') ? elementAllowed(element) : canTab(element.dataset.tab);
      if (!allowed) { event.preventDefault(); event.stopImmediatePropagation(); deny(); }
    }, true);
    State.on('selection', schedule);
    State.on('modalPid', schedule);
    _timer = setInterval(() => { if (window.Auth?.isAuthenticated()) load(); }, 60000);
    apply();
  });
  return { load, reset, has, requireAction, canTab, deny, apply, objectActions };
})();


/* ── ui.js */
/**
 * assets/js/ui.js
 * UI helpers: toast, confirm, modals, tabs, badges, icons
 */

var UI = (() => {
  // ── TOAST ─────────────────────────────────────────────────────────────────
  function toast(msg, type = 'info', dur = 4500) {
    const icons = { success: '✓', error: '⚠', info: 'ℹ', warn: '⚡' };
    const el = document.createElement('div');
    el.className = `toast t-${type}`;
    el.innerHTML = `<span class="t-ico">${icons[type] || 'ℹ'}</span><span>${esc(msg)}</span>`;
    document.getElementById('toastWrap').appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateX(40px)'; setTimeout(() => el.remove(), 300); }, dur);
  }

  // ── CONFIRM ───────────────────────────────────────────────────────────────
  let _confirmCb = null;
  function confirm(title, text, cb, dangerLabel = 'Potvrdit') {
    document.getElementById('confirmTtl').textContent  = title;
    document.getElementById('confirmTxt').textContent  = text;
    document.getElementById('confirmOk').textContent   = dangerLabel;
    _confirmCb = cb;
    document.getElementById('confirmBg').classList.add('open');
  }
  function _confirmOk() {
    document.getElementById('confirmBg').classList.remove('open');
    if (_confirmCb) { _confirmCb(); _confirmCb = null; }
  }
  function _confirmCancel() {
    document.getElementById('confirmBg').classList.remove('open');
    _confirmCb = null;
  }

  // ── TABS ──────────────────────────────────────────────────────────────────
  function switchTab(name) {
    if (window.Permissions && !Permissions.canTab(name)) return Permissions.deny();
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === `panel-${name}`));
  }

  // ── MODAL ─────────────────────────────────────────────────────────────────
  function openModal(id)  { document.getElementById(id)?.classList.add('open'); }
  function closeModal(id) { document.getElementById(id)?.classList.remove('open'); }

  // ── LICENCE BADGES ────────────────────────────────────────────────────────
  function licenseBadges(licenses) {
    // Rozděl případné hodnoty s čárkou (např. "dnnto,onsite") na samostatné badge
    const raw = [].concat(licenses).filter(Boolean);
    const arr = [];
    raw.forEach(l => l.split(',').forEach(x => { const t = x.trim(); if (t) arr.push(t); }));
    if (!arr.length) return '<span class="badge b-none">–</span>';
    return arr.map(l => {
      const ll = l.toLowerCase();
      let cls = 'b-none';
      if (ll === 'public')  cls = 'b-pub';
      else if (ll === 'dnnto' || ll === 'dnnt') cls = 'b-dnnto';
      else if (ll === 'onsite')                 cls = 'b-onsite';
      return `<span class="badge ${cls}">${esc(l)}</span>`;
    }).join(' ');
  }

  // ── MODEL ICON ────────────────────────────────────────────────────────────
  const MODEL_ICONS = {
    monograph:      { ico: '📘', color: '#60a5fa', label: 'Monografie' },
    periodical:     { ico: '📰', color: '#f4be30', label: 'Periodikum' },
    map:            { ico: '🗺️', color: '#4cd98a', label: 'Mapa' },
    graphic:        { ico: '🖼️', color: '#a78bfa', label: 'Grafika' },
    sheetmusic:     { ico: '🎵', color: '#fb923c', label: 'Noty' },
    archive:        { ico: '📦', color: '#7888a8', label: 'Archiv' },
    manuscript:     { ico: '📜', color: '#f4be30', label: 'Rukopis' },
    collection:     { ico: '🗂️', color: '#22d3c8', label: 'Sbírka' },
    soundrecording: { ico: '🎧', color: '#f06080', label: 'Zvukový záznam' },
    monographunit:  { ico: '📗', color: '#60a5fa', label: 'Monografie (díl)' },
    periodicalvolume:{ ico:'📅', color: '#f4be30', label: 'Ročník' },
    periodicalitem: { ico: '📋', color: '#fb923c', label: 'Číslo' },
    page:           { ico: '📄', color: '#7888a8', label: 'Strana' },
    supplement:     { ico: '📎', color: '#7888a8', label: 'Příloha' },
  };

  function modelIcon(model) {
    const m = MODEL_ICONS[model] || { ico: '📄', color: '#7888a8', label: model || '?' };
    return `<span class="model-ico" title="${esc(m.label)}" style="font-size:1.15rem">${m.ico}</span>`;
  }

  function modelLabel(model) {
    return MODEL_ICONS[model]?.label || model || '–';
  }

  // ── LOADER ────────────────────────────────────────────────────────────────
  function showLoader(id) { document.getElementById(id)?.classList.add('show'); }
  function hideLoader(id) { document.getElementById(id)?.classList.remove('show'); }

  // ── UTILS ─────────────────────────────────────────────────────────────────
  function esc(s) {
    return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function truncate(s, n) {
    s = String(s ?? '');
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  function fmtDate(iso) { return iso ? String(iso).slice(0, 10) : '–'; }

  function fmtNum(n) {
    const num = Number(n);
    return isNaN(num) ? '–' : num.toLocaleString('cs');
  }

  // ── CLIPBOARD (s fallbackem) ───────────────────────────────────────────────
  async function copyText(text, label) {
    const msg = label || `Zkopírováno`;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        // Fallback pro http nebo starší browsery
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0';
        document.body.appendChild(ta);
        ta.focus(); ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      toast(msg, 'success');
    } catch (e) {
      toast('Kopírování selhalo: ' + e.message, 'error');
    }
  }

  // ── LICENCE SELECT ────────────────────────────────────────────────────────
  const FALLBACK_LICENSES = ['public','dnnto','dnnt','onsite'];

  function populateLicenseSelect(selectId, licenses, addEmpty = false) {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    sel.innerHTML = '';
    if (addEmpty) {
      sel.add(new Option('(vše)', ''));
      sel.add(new Option('Bez licence', '__none__'));
    }

    // Normalizuj na pole stringů
    let items = [];
    if (Array.isArray(licenses) && licenses.length) {
      items = licenses.map(l => (typeof l === 'string' ? l : (l.name || l.id || l.label || String(l))));
    } else {
      items = FALLBACK_LICENSES;
    }

    // Přidej chybějící klíčové hodnoty
    FALLBACK_LICENSES.forEach(v => { if (!items.includes(v)) items.push(v); });

    items.filter(Boolean).forEach(v => sel.add(new Option(v, v)));
  }

  // ── INIT ──────────────────────────────────────────────────────────────────
  function init() {
    _applyTheme();
    document.getElementById('confirmOk')?.addEventListener('click', _confirmOk);
    document.getElementById('confirmCancel')?.addEventListener('click', _confirmCancel);
    document.querySelectorAll('.confirm-bg').forEach(el =>
      el.addEventListener('click', e => { if (e.target === el) _confirmCancel(); })
    );
    document.querySelectorAll('.modal-bg').forEach(el =>
      el.addEventListener('click', e => { if (e.target === el) closeModal(el.id); })
    );
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-bg.open').forEach(el => el.classList.remove('open'));
        _confirmCancel();
      }
    });
  }

  function toggleTheme() {
    const isLight = document.documentElement.classList.toggle('light');
    try { localStorage.setItem('k7theme', isLight ? 'light' : 'dark'); } catch {}
    const btn = document.getElementById('themeToggle');
    if (btn) btn.textContent = isLight ? '☀️' : '🌙';
  }

  function _applyTheme() {
    try {
      const t = localStorage.getItem('k7theme');
      if (t === 'light') {
        document.documentElement.classList.add('light');
        const btn = document.getElementById('themeToggle');
        if (btn) btn.textContent = '☀️';
      }
    } catch {}
  }

  return {      toast, confirm, switchTab, openModal, closeModal,
    licenseBadges, modelIcon, modelLabel,
    showLoader, hideLoader, esc, truncate, fmtDate, fmtNum,
    copyText, populateLicenseSelect, init, toggleTheme,
    FALLBACK_LICENSES,
  };
})();


/* ── auth.js */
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

var Auth = (() => {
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
  // Na http:// používáme SHA-256 bez Web Crypto API.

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


/* ── api.js */
/**
 * assets/js/api.js
 * Veškerá komunikace s Kramerius 7 REST API
 */

var API = (() => {
  function _base() {
    return (document.getElementById('apiBaseInput')?.value || window.K7Config.apiBase || '').replace(/\/$/, '');
  }

  // Public search API — inst.searchApi z dbkram.json (oddělené od admin API)
  function _searchBase() {
    return (window.K7Config.searchApiBase || window.K7Config.apiBase || '').replace(/\/$/, '') || _base();
  }

  // Admin API může být na jiné adrese než search API
  function _adminBase() {
    return (window.K7Config.adminApiBase || _base()).replace(/\/$/, '');
  }

  function _headers() {
    const h = {};
    const token = Auth.getToken();
    if (token && token !== 'dev-token') h['Authorization'] = 'Bearer ' + token;
    return h;
  }
  function _jsonHeaders() {
    return { 'Content-Type': 'application/json', ..._headers() };
  }

  async function _fetch(url, opts = {}) {
    const method     = (opts.method || 'GET').toUpperCase();
    const adminBase  = _adminBase();
    const searchBase = _searchBase();

    // Zjisti správný apiBase pro tento request
    let apiBase = null;
    if (adminBase && url.startsWith(adminBase)) apiBase = adminBase;
    else if (searchBase && url.startsWith(searchBase)) apiBase = searchBase;

    // Vše přes PHP proxy — obchází CORS (search i admin API)
    if (apiBase) {
      const path = url.slice(apiBase.length);
      const proxyPayload = {
        action:  'api_proxy',
        method,
        path,
        apiBase,
        token:   Instances.isLoginInstance() ? (Auth.getToken() || '') : '',
        ...(opts.body ? { body: JSON.parse(opts.body) } : {}),
      };
      const proxyUrl = window.location.pathname.replace(/[^/]*$/, '') + 'auth-proxy.php';
      const res = await fetch(proxyUrl, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(proxyPayload),
      });
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}${txt ? ': ' + txt.slice(0, 300) : ''}`);
      }
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('json')) return res.json();
      const text = await res.text();
      try { return JSON.parse(text); } catch { return text; }
    }

    // Fallback — přímý fetch pokud URL nezačíná žádným known base
    opts.headers = { ...opts.headers };
    const res = await fetch(url, opts);
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}${body ? ': ' + body.slice(0, 300) : ''}`);
    }
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('json')) return res.json();
    const text = await res.text();
    try { return JSON.parse(text); } catch { return text; }
  }

  // ── SEARCH ────────────────────────────────────────────────────────────────
  // Pole která K7 Solr index skutečně obsahuje
  // (publisher, geographic, language, keywords, barcode, sigla, cnb způsobují 500)
  const DEFAULT_FL = [
    'pid', 'model', 'root.title', 'root.titles', 'dc.title', 'title.search', 'titles.search',
    'authors', 'date.str', 'licenses', 'contains_licenses', 'created', 'dnnt',
    'accessibility', 'collection.desc', 'details', 'part.name', 'part.number',
    'keywords.facet', 'publishers.facet', 'parent_pid', 'root_pid', 'root.pid',
  ].join(',');

  async function search(opts = {}) {
    const url = new URL(`${_searchBase()}/search/api/client/v7.0/search/`);
    const p = url.searchParams;
    p.set('wt', 'json');
    p.set('q',    opts.q    || '*:*');
    p.set('fl',   opts.fl   || DEFAULT_FL);
    p.set('sort', opts.sort || 'created DESC');
    p.set('rows', opts.rows  ?? 100);
    p.set('start',opts.start ?? 0);
    if (opts.fq?.length) opts.fq.forEach(f => p.append('fq', f));
    if (opts.facet) {
      p.set('facet','true');
      p.set('facet.mincount','1');
      if (opts['facet.field']) [].concat(opts['facet.field']).forEach(f => p.append('facet.field', f));
      if (opts['facet.range'])           p.set('facet.range',       opts['facet.range']);
      if (opts['facet.range.start'])     p.set('facet.range.start', opts['facet.range.start']);
      if (opts['facet.range.end'])       p.set('facet.range.end',   opts['facet.range.end']);
      if (opts['facet.range.gap'])       p.set('facet.range.gap',   opts['facet.range.gap']);
    }
    return _fetch(url.toString());
  }

  /** Detailní info o záznamu přes search API (vrací plný Solr doc) */
  async function getItemBySearch(pid) {
    // Používáme jen pole která K7 Solr index skutečně obsahuje
    const fl = 'pid,model,root.title,dc.title,title.search,authors,date.str,licenses,created,dnnt,accessibility';
    const data = await search({
      q:    `pid:"${pid}"`,
      fl:   fl,
      rows: 1,
      fq:   [],
    });
    return data.response?.docs?.[0] || null;
  }

  /** Podřízené záznamy — používá /info/structure endpoint */
  async function getStructure(pid) {
    const full = _fullPid(pid);
    return _fetch(`${_searchBase()}/search/api/client/v7.0/items/${full}/info/structure`);
  }

  async function getChildren(pid) {
    const full = _fullPid(pid);
    try {
      const url = `${_base()}/search/api/client/v7.0/items/${full}/info/structure`;
      const r   = await _fetch(url);
      const own = r?.children?.own || [];
      // Ignoruj hasPage — stránky nás v detailu nezajímají
      const relevant = own.filter(c => c.relation !== 'hasPage');
      if (!relevant.length) return [];
      // Načti metadata pro každé pid
      const docs = await searchByPids(relevant.map(c => c.pid), { fl: DEFAULT_FL });
      // Vrať ve stejném pořadí jako structure
      const docMap = {};
      docs.forEach(d => docMap[d.pid] = d);
      return relevant.map(c => docMap[_fullPid(c.pid)]).filter(Boolean);
    } catch (e) {
      console.warn('[API] getChildren structure selhal:', e.message);
      return [];
    }
  }

  /** Dostupné licence z admin API */
  async function getLicenses() {
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/licenses`);
  }

  // ── ADMIN AKCE ────────────────────────────────────────────────────────────
  // Pomocná funkce — vždy vrátí čisté UUID bez prefixu pro URL
  function _cleanPid(pid) { return String(pid).trim().replace(/^uuid:/i, ''); }
  // Vždy vrátí UUID s prefixem uuid:
  function _fullPid(pid)  { return 'uuid:' + _cleanPid(pid); }

  async function reindex(pid, title) {
    // Reindexace přes process API — správný endpoint dle dokumentace
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/processes`, {
      method: 'POST',
      body: JSON.stringify({
        defid: 'new_indexer_index_object',
        params: {
          type:  'OBJECT',
          pid:   _fullPid(pid),
          title: title || '',
          ignoreInconsistentObjects: true,
        },
      }),
    });
  }

  async function deleteItem(pid) {
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/items/${_fullPid(pid)}`, { method: 'DELETE' });
  }

  function _uuid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  async function setLicense(pid, license) {
    const full = _fullPid(pid);
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/processes`, {
      method: 'POST',
      body: JSON.stringify({
        name:    `Přidání licence '${license}' pro pid:${full}`,
        id:      'add_license',
        state:   'PLANNED',
        planned: new Date().toISOString(),
        uuid:    _uuid(),
        params:  { pid: full, license },
      }),
    });
  }

  async function removeLicense(pid, license) {
    const full = _fullPid(pid);
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/processes`, {
      method: 'POST',
      body: JSON.stringify({
        name:    `Odebrání licence '${license || ''}' pro pid:${full}`,
        id:      'remove_license',
        state:   'PLANNED',
        planned: new Date().toISOString(),
        uuid:    _uuid(),
        params:  { pid: full, license },
      }),
    });
  }

  async function reindexAll() {
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/processes`, {
      method: 'POST',
      body: JSON.stringify({
        defid: 'new_indexer_index_all',
        params: { type: 'ALL', ignoreInconsistentObjects: true },
      }),
    });
  }

  // ── STATISTIKY ────────────────────────────────────────────────────────────
  async function getStatsFacets() {
    const url = new URL(`${_base()}/search/api/client/v7.0/search`);
    const p = url.searchParams;
    p.set('q','*:*');
    // Bez fq filtru — počítáme všechny záznamy stejně jako hlavní stránka
    p.set('fl','pid'); p.set('rows','0'); p.set('wt','json');
    p.set('facet','true'); p.set('facet.mincount','1');
    ['licenses','contains_licenses','model'].forEach(f => p.append('facet.field', f));
    return _fetch(url.toString());
  }

  /**
   * Časová osa přidaných dokumentů
   * @param gap  +1DAY / +1MONTH / +1YEAR
   * @param days  počet dní zpět
   * @param model null=vše | 'page' | 'periodicalitem'
   */
  async function getTimeline(gap = '+1DAY', days = 30, model = null) {
    const url = new URL(`${_base()}/search/api/client/v7.0/search`);
    const p = url.searchParams;
    p.set('q', `created:[NOW-${days}DAY/DAY TO NOW]`);
    if (model) p.set('fq', `model:"${model}"`);
    p.set('rows','0'); p.set('wt','json');
    p.set('facet','true');
    p.set('facet.range','created');
    p.set('facet.range.start', `NOW-${days}DAY/DAY`);
    p.set('facet.range.end',   'NOW/DAY');
    p.set('facet.range.gap',   gap);
    return _fetch(url.toString());
  }

  // ── AUTOR ─────────────────────────────────────────────────────────────────
  /** Ověří zda je pro dokument dostupné PDF — jen pokud má instance pdfServer */
  async function checkPdf(pid) {
    const pdfBase = (window.K7Config.pdfServer || '').replace(/\/$/, '');
    if (!pdfBase) return null;
    try {
      const full = _fullPid(pid);
      const r    = await fetch(`${pdfBase}?uuid=${encodeURIComponent(full)}`);
      if (!r.ok) return null;
      const data = await r.json();
      return (data.pdf === 'true' || data.pdf === true) ? { ...data, pdfBase } : null;
    } catch { return null; }
  }

  async function getViewStats(dateFrom, dateTo) {
    const url = new URL(`${_adminBase()}/search/api/admin/v7.0/statistics/search`);
    url.searchParams.set('q', '*');
    url.searchParams.set('rows', '0');
    url.searchParams.set('facet', 'true');
    url.searchParams.set('facet.mincount', '1');
    ['pids_monograph','pids_periodical','pids_sheetmusic','pids_graphic','pids_map','pids_collection','authors']
      .forEach(f => url.searchParams.append('facet.field', f));
    if (dateFrom && dateTo) {
      url.searchParams.set('fq', `date:[${dateFrom} TO ${dateTo}]`);
    }
    return _fetch(url.toString());
  }

  async function getUiConfig(section) {
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/ui-config/${section}`);
  }
  async function setUiConfig(section, data) {
    const url = `${_adminBase()}/search/api/admin/v7.0/ui-config/${section}`;
    // Zkus PUT → POST → PATCH
    for (const method of ['PUT', 'POST', 'PATCH']) {
      try {
        return await _fetch(url, { method, body: JSON.stringify(data) });
      } catch (e) {
        if (!e.message.includes('404') && !e.message.includes('405')) throw e;
      }
    }
    throw new Error('Endpoint pro zápis konfigurace není dostupný na této verzi K7 API');
  }

  async function getUserActivity(dateFrom, dateTo, license) {
    const url = new URL(`${_adminBase()}/search/api/admin/v7.0/statistics/search`);
    const p = url.searchParams;
    if (license) { p.set('q', `licenses:"${license}"`); p.set('q.op', 'OR'); }
    else p.set('q', '*:*');
    if (dateFrom && dateTo) p.set('fq', `date:[${dateFrom} TO ${dateTo}]`);
    p.set('rows', '0');
    p.set('facet', 'true');
    p.set('facet.field', 'user');
    p.set('facet.limit', '-1');
    p.set('facet.sort', 'count');
    p.set('facet.mincount', '1');
    return _fetch(url.toString());
  }

  async function getUserActivityDetail(user, dateFrom, dateTo, license) {
    const url = new URL(`${_adminBase()}/search/api/admin/v7.0/statistics/search`);
    const p = url.searchParams;
    const qParts = [];
    if (license) qParts.push(`licenses:"${license}"`);
    if (user && user !== 'null') qParts.push(`user:"${user}"`);
    else qParts.push('(*:* NOT user:[* TO *])');
    p.set('q', qParts.join(' AND ') || '*:*');
    if (dateFrom && dateTo) p.set('fq', `date:[${dateFrom} TO ${dateTo}]`);
    p.set('rows', '0');
    p.set('facet', 'true');
    p.set('facet.limit', '-1');
    p.set('facet.sort', 'count');
    p.set('facet.mincount', '1');
    ['pids_monograph','pids_periodical','pids_sheetmusic','pids_graphic','pids_map','pids_collection']
      .forEach(f => p.append('facet.field', f));
    return _fetch(url.toString());
  }

  async function getAuthorInfo(name, birth, dead) {
    const base = window.K7Config.authorApi;
    const url = new URL(base, window.location.href);
    url.searchParams.set('aut', name);
    if (birth) url.searchParams.set('birth', birth);
    if (dead !== undefined) url.searchParams.set('dead', dead ? 'true' : 'false');
    return _fetch(url.toString());
  }

  // ── SBÍRKY ────────────────────────────────────────────────────────────────
  /** Detail sbírky z admin API — obsahuje pole items[] s UUID */
  async function getCollection(pid) {
    const full = _fullPid(pid);
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/collections/${full}`);
  }

  /**
   * Vyhledá dokumenty podle seznamu PID po dávkách (dlouhý dotaz pid:(… OR …)
   * jinak překročí limit délky URL → HTTP 414). Vrací pole docs (pořadí neřeší).
   */
  async function searchByPids(pids, opts = {}) {
    const unique = [...new Set(pids.map(_fullPid))];
    const BATCH = 40, batches = [];
    for (let i = 0; i < unique.length; i += BATCH) batches.push(unique.slice(i, i + BATCH));
    const results = [];
    for (let i = 0; i < batches.length; i += 4) { // max. 4 dotazy souběžně
      const chunk = await Promise.all(batches.slice(i, i + 4).map(batch => search({
        ...opts, q: `pid:(${batch.map(p => `"${p}"`).join(' OR ')})`, rows: batch.length,
      })));
      chunk.forEach(data => results.push(...(data.response?.docs || [])));
    }
    return results;
  }

  /** Položky sbírky — načte detaily UUID z items[] pole sbírky */
  async function getCollectionItems(colData) {
    const items = colData?.items || [];
    if (!items.length) return [];
    const BATCH = 50;
    const allDocs = [];
    for (let i = 0; i < items.length; i += BATCH) {
      const batch = items.slice(i, i + BATCH);
      const pids  = batch.map(p => `"${_fullPid(p)}"`).join(' OR ');
      const data  = await search({
        q:    `pid:(${pids})`,
        fl:   DEFAULT_FL,
        rows: batch.length,
      });
      allDocs.push(...(data.response?.docs || []));
    }
    return allDocs;
  }

  async function getCollections() {
    return search({ q: 'model:collection', fl: DEFAULT_FL, rows: 200, sort: 'created DESC' }); // uses search API
  }

  async function createCollection(data) {
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/collections`, {
      method: 'POST', body: JSON.stringify(data),
    });
  }

  async function updateCollection(pid, data) {
    const full = _fullPid(pid);
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/collections/${full}`, {
      method: 'PUT', body: JSON.stringify(data),
    });
  }

  async function deleteCollection(pid) {
    const full = _fullPid(pid);
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/collections/${full}`, { method: 'DELETE' });
  }

  /** Přidání dokumentů do sbírky — API vyžaduje uuid: prefix všude */
  async function addToCollection(collectionPid, itemPids) {
    const full = _fullPid(collectionPid);
    const pids = [].concat(itemPids).map(p => _fullPid(p));
    const BATCH = 100;
    // API akceptuje max 100 UUID najednou — posíláme v dávkách
    const results = [];
    for (let i = 0; i < pids.length; i += BATCH) {
      const batch = pids.slice(i, i + BATCH);
      const r = await _fetch(`${_adminBase()}/search/api/admin/v7.0/collections/${full}/items`, {
        method: 'POST', body: JSON.stringify(batch),
      });
      results.push(r);
    }
    return results[results.length - 1];
  }

  async function removeFromCollection(collectionPid, itemPid) {
    const full     = _fullPid(collectionPid);
    const fullItem = _fullPid(itemPid);
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/collections/${full}/items/${fullItem}`, { method: 'DELETE' });
  }

  // ── PROCESY ───────────────────────────────────────────────────────────────
  /** Dávky procesů. getProcesses({ offset, limit, state, owner, from, until }) — nebo starý tvar (state, offset, limit). */
  async function getProcesses(stateOrOpts = null, offset = 0, limit = 50) {
    const o = stateOrOpts && typeof stateOrOpts === 'object' ? stateOrOpts : { state: stateOrOpts, offset, limit };
    const url = new URL(`${_adminBase()}/search/api/admin/v7.0/processes/batches`);
    url.searchParams.set('offset', String(o.offset ?? 0));
    url.searchParams.set('limit',  String(o.limit ?? 50));
    for (const key of ['state', 'owner', 'from', 'until']) if (o[key]) url.searchParams.set(key, o[key]);
    return _fetch(url.toString());
  }

  /** Seznam uživatelů, kteří spouštěli procesy: { owners: [{ id, name }] } */
  async function getProcessOwners() {
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/processes/owners`);
  }

  async function getProcess(id) {
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/processes/batches/${id}`);
  }

  async function killProcess(id) {
    return _fetch(`${_adminBase()}/search/api/admin/v7.0/processes/batches/${id}`, { method: 'DELETE' });
  }

  /**
   * Log procesu přes JSON endpoint …/logs/{out|err}/lines (endpoint …/logs/out vrací
   * application/octet-stream → s Accept: application/json končí HTTP 406).
   * offset/limit jsou v BAJTECH; odpověď { lines: [...], total_size: <velikost souboru> }.
   */
  async function getProcessLogLines(processUuid, err = false, offset = 0, limit = 1) {
    const url = new URL(`${_adminBase()}/search/api/admin/v7.0/processes/by_process_uuid/${encodeURIComponent(processUuid)}/logs/${err ? 'err' : 'out'}/lines`);
    url.searchParams.set('offset', String(offset));
    url.searchParams.set('limit', String(limit));
    return _fetch(url.toString());
  }
  /** Konec logu (posledních maxBytes bajtů): { text, total, truncated } */
  async function getProcessLog(processUuid, err = false, maxBytes = 262144) {
    const head  = await getProcessLogLines(processUuid, err, 0, 1);
    const total = Number(head?.total_size ?? head?.totalSize ?? 0);
    if (!total) return { text: '', total: 0, truncated: false };
    const offset = Math.max(0, total - maxBytes);
    const data = await getProcessLogLines(processUuid, err, offset, Math.min(total, maxBytes));
    let lines = Array.isArray(data?.lines) ? data.lines : [];
    if (offset > 0 && lines.length > 1) lines = lines.slice(1); // první řádek je useknutý
    return { text: lines.join('\n'), total, truncated: offset > 0 };
  }

  return {
    search, getItemBySearch, getStructure, getChildren, getLicenses,
    reindex, deleteItem, setLicense, removeLicense, reindexAll,
    getStatsFacets, getTimeline, checkPdf, getViewStats, getUiConfig, setUiConfig, getUserActivity, getUserActivityDetail, getAuthorInfo,
    getCollection, searchByPids, getCollectionItems, getCollections, createCollection, updateCollection, deleteCollection,
    addToCollection, removeFromCollection,
    getProcesses, getProcessOwners, getProcess, killProcess, getProcessLog,
  };
})();


/* ── filters.js */
/**
 * assets/js/filters.js
 * Sestavení filtrů pro Solr dotaz z UI hodnot
 */

var Filters = (() => {
  // Vrátí fq pole a q string pro aktuální stav UI
  function buildQuery() {
    const viewMode = State.get('viewMode');
    const fq = [];
    let q = '*:*';

    // ── Výchozí výluky dle viewMode ──────────────────────────────────────
    const VM_FQ = {
      main: [
        '-model:"page"',
        '-model:"periodicalitem"',
        '-model:"supplement"',
        '-model:"internalpart"',
        '-model:"periodicalvolume"',
      ],
      volumes: [ 'model:"periodicalvolume"' ],
      issues:  [ 'model:"periodicalitem"' ],
      pages:   [ 'model:"page"' ],
      all:     [],
    };

    // Při vyhledávání dle názvu v režimu ročníky/čísla — publishers.facet a title.search
    // jsou na nadřazeném záznamu (periodical), ne na ročnících/číslech.
    // Použijeme proto stejný fq jako funkční URL — vyloučíme nežádoucí, ale NEVYNUTÍME model.
    const titleVal = _v('filterTitle').trim().toLowerCase();
    const VM_FQ_SEARCH = {
      volumes: ['-model:"page"', '-model:"periodicalitem"', '-model:"supplement"', '-model:"internalpart"'],
      issues:  ['-model:"page"', '-model:"periodicalvolume"', '-model:"supplement"', '-model:"internalpart"'],
    };

    const activeFq = titleVal && VM_FQ_SEARCH[viewMode]
      ? VM_FQ_SEARCH[viewMode]
      : (VM_FQ[viewMode] || VM_FQ.main);

    activeFq.forEach(f => fq.push(f));
    // Vyloučit záznamy bez root.model (technické/systémové záznamy)
    fq.push('root.model:[* TO *]');

    // ── Typ ──────────────────────────────────────────────────────────────
    const type = _v('filterType');
    if (type && viewMode === 'main') fq.push(`model:"${type}"`);

    // ── Licence ──────────────────────────────────────────────────────────
    const lic = _v('filterLicense');
    if (lic === '__none__') fq.push('-licenses:[* TO *]');
    else if (lic) fq.push(`licenses:"${lic}"`);

    // Rok úmrtí autora — hledá vzor "-YYYY" v poli authors (formát "Příjmení, Jméno, 1850-1920")
    const deathYear = _v('filterDeathYear').trim();
    if (deathYear && /^\d{4}$/.test(deathYear)) {
      fq.push(`authors:*-${deathYear}`);
    }

    // Kurátorský seznam — filtr dle PID z lokální DB
    const curatedId = _v('filterCurated');
    if (curatedId) {
      const pids = State.get('curatedPids_' + curatedId) || [];
      if (pids.length) {
        // Solr IN dotaz
        const pidQ = pids.map(p => `"${p}"`).join(' OR ');
        fq.push(`pid:(${pidQ})`);
      } else {
        // Prázdný seznam → žádné výsledky
        fq.push('pid:"__no_results__"');
      }
    }

    // ── Rok ──────────────────────────────────────────────────────────────
    const yf = _v('filterYearFrom');
    const yt = _v('filterYearTo');
    if (yf || yt) fq.push(`date.str:[${yf || '*'} TO ${yt || '*'}]`);

    // ── Fulltextový dotaz ─────────────────────────────────────────────────
    const titleRaw = _v('filterTitle').trim();
    const title    = titleRaw.toLowerCase();
    const titleCap = titleRaw.charAt(0).toUpperCase() + titleRaw.slice(1);
    const author = _v('filterAuthor').trim();
    const uuid   = _v('filterUuid').trim().replace(/^uuid:/i, '');
    const parts  = [];
    if (titleRaw) {
      const tQ = [
        `title.search:*${title}*`,
        `titles.search:*${title}*`,
        `root.title:*${title}*`,
        `root.title:*${titleRaw}*`,
        titleCap !== title ? `root.title:*${titleCap}*` : null,
        `publishers.facet:*${title}*`,
        `publishers.facet:*${titleRaw}*`,
        titleCap !== title ? `publishers.facet:*${titleCap}*` : null,
      ].filter((v,i,a) => v && a.indexOf(v)===i).join(' OR ');
      parts.push(`(${tQ})`);
    }
    if (author) parts.push(`authors:*${author}*`);
    if (uuid)   parts.push(`pid:*${uuid}*`);
    if (parts.length) q = parts.join(' AND ');

    return { q, fq };
  }

  function _v(id) {
    return document.getElementById(id)?.value || '';
  }

  function getSort() {
    const raw = State.get('sortField') || 'created DESC';
    // Rozbal alias title_sort na obě pole
    if (raw.startsWith('title_sort')) {
      const dir = raw.endsWith('ASC') ? 'ASC' : 'DESC';
      return `root.title.sort ${dir},title.sort ${dir}`;
    }
    return raw;
  }
  function getPageSize() { return parseInt(_v('pageSize')) || 100; }
  function getStart()    { return State.get('page') * getPageSize(); }

  // Smaže všechny filtry
  function clearAll() {
    ['filterTitle','filterAuthor','filterUuid','filterYearFrom','filterYearTo'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const type    = document.getElementById('filterType');
    const lic     = document.getElementById('filterLicense');
    const curated = document.getElementById('filterCurated');
    const death   = document.getElementById('filterDeathYear');
    if (type)    type.value    = '';
    if (lic)     lic.value     = '';
    if (curated) curated.value = '';
    if (death)   death.value   = '';
    State.set('page', 0);
  }

  return { buildQuery, getSort, getPageSize, getStart, clearAll };
})();


/* ── instances.js */
/**
 * assets/js/instances.js
 * Správa seznamu Kramerius instancí z dbkram.json
 *
 * dbkram.json struktura:
 * [{ name, url, api, code, login }, ...]
 *   login = base URL Keycloak (nebo null pokud KC není)
 *   url   = veřejná URL Krameria
 *   api   = admin API URL
 */

var Instances = (() => {
  const DB_URL     = './dbkram.php';
  let _list        = [];
  let _current     = null;
  let _initialized = false;

  // ── INIT ──────────────────────────────────────────────────────────────────
  async function init() {
    const sel = document.getElementById('instanceSelect');

    try {
      const res  = await fetch(DB_URL, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      _list = (await res.json()).filter(i => i && i.api);
    } catch (e) {
      console.warn('[Instances] Nelze načíst DB:', e.message);
      // Fallback — pevná NDK K7 instance
      _list = [{
        name:  'NDK K7',
        url:   'https://kramerius7.nkp.cz',
        api:   'https://admin-api.prod-k7.nkp.cz',
        code:  'nkp',
        login: 'https://eduid.kramerius7.nkp.cz',
      }];
    }

    // Naplň select v headeru
    if (sel) {
      sel.innerHTML = '';
      _list.forEach((inst, i) => {
        const opt = document.createElement('option');
        opt.value = i;
        opt.textContent = inst.name || inst.api;
        sel.appendChild(opt);
      });
      sel.disabled = false;
    }

    _initialized = true;

    // Obnov aktuální instanci dle session
    const saved = _getSession();
    if (saved) {
      const idx = _list.findIndex(i => i.api === saved.api);
      if (idx >= 0) {
        if (sel) sel.value = idx;
        _apply(_list[idx]);
        return;
      }
    }

    // Výchozí — první v seznamu
    if (_list.length) {
      if (sel) sel.value = 0;
      _apply(_list[0]);
    }
  }

  // ── APPLY ─────────────────────────────────────────────────────────────────
  function _apply(inst) {
    if (!inst) return;
    _current = inst;

    // Search API: preferuj inst.searchApi (public), fallback na inst.api
    window.K7Config.apiBase       = inst.searchApi || inst.api;
    window.K7Config.searchApiBase = inst.searchApi || inst.api;
    window.K7Config.publicBase    = inst.url || inst.searchApi || inst.api;

    // Admin API může být na jiné adrese (pole adminApi nebo api)
    // Pokud inst.api = "https://api.xxx" a admin je jinde, nastavíme adminApi zvlášť
    // Fallback: stejná adresa jako search (funguje pro NDK K7 kde admin-api = search api)
    window.K7Config.adminApiBase = inst.adminApi || inst.api;
    window.K7Config.pdfServer     = inst.pdfServer || null;

    // Keycloak URL z pole "login" + volitelná redirectUri pro tuto instanci
    _setKcUrl(inst.login, inst.api);
    window.K7Config.keycloak.redirectUri = inst.redirectUri || null;

    // Udržuj hidden input pro api.js
    const hidden = document.getElementById('apiBaseInput');
    if (hidden) hidden.value = inst.api;

    // Aktualizuj Admin API input v headeru
    const adminInput = document.getElementById('adminApiInput');
    if (adminInput) {
      adminInput.value = inst.adminApi || inst.api;
      window.K7Config.adminApiBase = inst.adminApi || inst.api;
    window.K7Config.pdfServer     = inst.pdfServer || null;
    }

    // Badge v headeru
    const badge = document.getElementById('instBadge');
    if (badge) {
      const adminApi = inst.adminApi || inst.api;
      badge.textContent = inst.name || inst.code || '?';
      badge.title = `Search API: ${inst.api}\nAdmin API: ${adminApi}\nKC: ${window.K7Config.keycloak.url || '—'}`;
    }

    // Select
    const sel = document.getElementById('instanceSelect');
    if (sel) {
      const idx = _list.findIndex(i => i.api === inst.api);
      if (idx >= 0) sel.value = idx;
    }
  }

  function _setKcUrl(loginUrl, apiUrl) {
    // Pokud není login URL, zkus odvodit z api URL (stejná doména, jiný port/path)
    const url = loginUrl && loginUrl !== 'null' ? loginUrl : null;
    if (!url) {
      // Nezměníme na null — ponecháme aktuální hodnotu nebo vezmeme z api
      if (apiUrl) {
        try {
          const u = new URL(apiUrl);
          // Pokus o odvození KC z api domény není spolehlivý — raději necháme null
        } catch {}
      }
      window.K7Config.keycloak.url = null;
      return;
    }
    try {
      const u = new URL(url);
      window.K7Config.keycloak.url = u.origin;
    } catch {
      window.K7Config.keycloak.url = url;
    }
  }

  // ── PUBLIC API ────────────────────────────────────────────────────────────

  /** Voláno po výběru v headeru selectu */
  async function onChange(idx) {
    const inst = _list[parseInt(idx)];
    if (!inst) return;
    Permissions.reset();
    _apply(inst);
    await Permissions.load();
    // NEPŘEPISUJI session přihlášení — ta se ukládá jen při KC loginu (auth.js)
    State.set({ page: 0, docs: [], total: 0 });
    State.selectNone();
    window._loadLicenses?.();
    window._updateReadonlyMode?.();
    if (Permissions.canTab('collections')) Collections.load();
    Curated.load();
    if (Permissions.has('a_admin_read')) window.HomeList?.refreshSelect();
    const activeTab = document.querySelector('.tab.active[data-tab]')?.dataset.tab;
    if (activeTab) window._loadTabData?.(activeTab);
    // Reload procesů pokud je záložka aktivní
    if (document.getElementById('panel-processes')?.classList.contains('active')) {
      Processes.load();
    }
    Docs.load();
  }

  /** Aplikuje instanci podle objektu (po návratu z KC) */
  function applyByLogin(inst) {
    _apply(inst);
  }

  function selectByIndex(idx) {
    const inst = _list[parseInt(idx)];
    if (inst) { _apply(inst); _saveSession(inst); }
  }

  function getList()    { return _list; }
  function getCurrent() { return _current; }
  function indexOf(inst){ return _list.findIndex(i => i.api === inst.api); }

  /** True pokud je přihlášen do KC té samé instance co je aktuálně vybraná */
  function isAdminAllowed() {
    return window.Permissions?.has('a_index|a_process_edit|a_delete|a_set_accessibility|a_collections_edit|a_admin_read|a_rights_edit|a_roles_edit') || false;
  }

  function isLoginInstance() {
    const session = (() => {
      try { const v = sessionStorage.getItem('k7admin_instance'); return v ? JSON.parse(v) : null; }
      catch { return null; }
    })();
    if (!session) return false;
    if (!_current) return false;
    // Porovnej api URL přihlášené a aktuální instance
    return session.api === _current.api;
  }

  // ── SESSION ───────────────────────────────────────────────────────────────
  const SK = 'k7admin_instance';
  function _saveSession(inst) {
    try { sessionStorage.setItem(SK, JSON.stringify(inst)); } catch {}
  }
  function _getSession() {
    try { const v = sessionStorage.getItem(SK); return v ? JSON.parse(v) : null; } catch { return null; }
  }

  return { init, onChange, applyByLogin, selectByIndex, getList, getCurrent, indexOf, isAdminAllowed, isLoginInstance };
})();


/* ── table.js */
/**
 * assets/js/table.js
 * Renderování tabulky dokumentů, stránkování, výběr (shift-click)
 */

var Table = (() => {
  let _lastCheckedIdx = -1; // pro shift-click

  // ── RENDER ────────────────────────────────────────────────────────────────
  function render(docs) {
    _lastCheckedIdx = -1;
    const tbody = document.getElementById('docsBody');
    if (!docs.length) {
      tbody.innerHTML = `<tr><td colspan="11" style="text-align:center;padding:44px;color:var(--mist)">Žádné záznamy nebyly nalezeny</td></tr>`;
      return;
    }
    tbody.innerHTML = docs.map((doc, idx) => _row(doc, idx)).join('');
    document.getElementById('chkAll').checked = false;
  }

  // ── EVENT DELEGATION — jeden listener pro celou tabulku ───────────────────
  function initDelegation() {
    const table = document.getElementById('docsTable');
    if (!table || table._delegated) return;
    table._delegated = true;
    table.addEventListener('click', e => {
      const el  = e.target.closest('[data-action]');
      if (!el) return;
      const action = el.dataset.action;
      const pid    = el.dataset.pid;
      const text   = el.dataset.text;
      const name   = el.dataset.name;
      switch (action) {
        case 'detail':  DocModal.open(pid);       break;
        case 'author':  AuthorModal.open(name);   break;
        case 'copy':    UI.copyText(text);         break;
        case 'reindex': Actions.reindexOne(pid);  break;
      }
    });
  }

  function _row(doc, idx) {
    const pid      = doc.pid || '';
    const viewMode = State.get('viewMode');

    // Název nadřazeného díla — pro ročníky/čísla může být v publishers.facet
    const pubFacet   = _firstStr(doc['publishers.facet'] || '');
    const rootTitle  = _firstStr(doc['root.title'] || doc['root.titles'] || '') || pubFacet;
    const ownTitle   = _firstStr(doc['dc.title'] || doc['title.search'] || doc['titles.search'] || '');
    // Označení (ročník, číslo, strana)
    const partNum    = _firstStr(doc['part.number'] || '');
    const partName   = _firstStr(doc['part.name']   || '');
    const details    = _firstStr(doc['details']     || '');
    // numValue = vlastní označení záznamu, pouze pokud se liší od rootTitle
    const numValue   = partNum || partName || details
                       || (ownTitle && ownTitle !== rootTitle ? ownTitle : '')
                       || '';

    let titleHtml = '';

    if (viewMode === 'volumes' || viewMode === 'issues' || viewMode === 'pages') {
      const badgeColor = viewMode === 'pages'   ? 'var(--mist)'
                       : viewMode === 'issues'  ? 'var(--orange)'
                       :                          'var(--purple)';

      // Název nadřazeného díla — _parentTitle je načten z parent záznamu v docs.js
      const parentTitle = doc._parentTitle || rootTitle || ownTitle || pid;

      // Označení záznamu (ročník/číslo) — nikdy nesmí být totéž co parentTitle
      const label = numValue && numValue !== parentTitle ? numValue : '';

      let badgeHtml = '';
      if (label) {
        badgeHtml = `<span style="
          display:inline-block;flex-shrink:0;
          font-family:var(--mono);font-size:.78rem;font-weight:700;
          color:var(--ink);background:${badgeColor};
          padding:1px 6px;border-radius:4px;margin-right:6px;
          vertical-align:middle;white-space:nowrap">${UI.esc(UI.truncate(label, 20))}</span>`;
      }

      titleHtml = `<span class="ct" data-a="detail" data-p="${UI.esc(pid)}" style="cursor:pointer"
          title="${UI.esc(parentTitle + (label ? ' — ' + label : ''))}">
        ${badgeHtml}<span style="vertical-align:middle">${UI.esc(UI.truncate(parentTitle, 40))}</span>
      </span>`;

    } else {
      // Hlavní díla — jen titulek
      const displayTitle = rootTitle || ownTitle || '';
      titleHtml = displayTitle
        ? `<span class="ct" data-a="detail" data-p="${UI.esc(pid)}" style="cursor:pointer" title="${UI.esc(displayTitle)}">${UI.esc(UI.truncate(displayTitle, 52))}</span>`
        : `<span class="ct" data-a="detail" data-p="${UI.esc(pid)}" style="cursor:pointer"><em style="color:var(--mist);font-style:normal">–</em></span>`;
    }

    const authors  = [].concat(doc.authors || []).join('; ');
    const date     = doc['date.str'] || '';
    const model    = doc.model || '';
    const licenses = [].concat(doc.licenses || []);
    const created  = (doc.created || '').slice(0, 10);
    const dnnt     = doc.dnnt || '';
    const sel      = State.isSelected(pid);
    const sid      = _sid(pid);
    const pubBase  = window.K7Config.publicBase;

    return `<tr class="${sel ? 'sel' : ''}" id="row-${sid}" data-idx="${idx}" data-pid="${UI.esc(pid)}">
      <td class="c-chk">
        <input type="checkbox" class="chk" data-idx="${idx}" ${sel ? 'checked' : ''}
          onclick="Table.handleCheck(event, '${UI.esc(pid)}', ${idx}, this)">
      </td>
      <td class="c-title">${titleHtml}</td>
      <td class="c-auth">
        ${authors
          ? authors.split(';').map(a => a.trim()).filter(Boolean).map(a =>
              `<button class="ca" data-a="author" data-n="${UI.esc(a)}" title="${UI.esc(a)}">${UI.esc(UI.truncate(a, 26))}</button>`
            ).join('')
          : '<span style="color:var(--mist)">–</span>'}
      </td>
      <td class="c-uuid">
        <span class="cu" data-a="copy" data-t="${UI.esc(pid)}" title="Kliknutím zkopírujete">${pid}</span>
        <a href="${pubBase}/uuid/${pid}" target="_blank" title="Otevřít v Krameriovi" style="color:var(--teal);font-size:.68rem;margin-left:3px">↗</a>
      </td>
      <td class="c-date"><span class="cd">${date}</span></td>
      <td class="c-type">${UI.modelIcon(model)}</td>
      <td class="c-lic">${UI.licenseBadges(licenses)}</td>
      <td class="c-cre" style="font-family:var(--mono);font-size:.78rem;color:var(--mist)">${created}</td>
      <td class="c-sdnnt">${dnnt ? `<span class="badge b-dnnto" style="font-size:.65rem">${dnnt}</span>` : ''}</td>
      <td class="c-pages" id="pages-${sid}"><span class="cp">–</span></td>
      <td class="c-act">
        <button class="btn btn-ghost btn-icon btn-sm" data-a="detail" data-p="${UI.esc(pid)}" title="Detail">🔍</button>
        <button data-requires="a_index|a_process_edit" data-permission-pid="${UI.esc(pid)}" class="btn btn-ghost btn-icon btn-sm" data-a="reindex" data-p="${UI.esc(pid)}" title="Reindexovat">↺</button>
      </td>
    </tr>`;
  }

  // ── SHIFT-CLICK CHECK ─────────────────────────────────────────────────────
  function handleCheck(event, pid, idx, cb) {
    if (event.shiftKey && _lastCheckedIdx >= 0) {
      // Vyber rozsah
      const docs  = State.get('docs');
      const from  = Math.min(_lastCheckedIdx, idx);
      const to    = Math.max(_lastCheckedIdx, idx);
      const check = cb.checked; // stejný stav jako kliknutý
      for (let i = from; i <= to; i++) {
        const d = docs[i];
        if (!d) continue;
        const p  = d.pid;
        check ? State.get('selected').add(p) : State.get('selected').delete(p);
        const rowCb = document.querySelector(`#docsBody .chk[data-idx="${i}"]`);
        if (rowCb) rowCb.checked = check;
        const row = document.getElementById(`row-${_sid(p)}`);
        if (row) row.classList.toggle('sel', check);
      }
      // Ručně emit selection
      State.set('selected', State.get('selected')); // trigger listeners
    } else {
      State.toggleSelect(pid);
      const row = document.getElementById(`row-${_sid(pid)}`);
      if (row) row.classList.toggle('sel', cb.checked);
    }
    _lastCheckedIdx = idx;
    syncSelectionUI();
  }

  function toggleAll(masterCb) {
    const pids = State.get('docs').map(d => d.pid);
    masterCb.checked ? State.selectAll(pids) : State.selectNone();
    document.querySelectorAll('#docsBody .chk').forEach(cb => cb.checked = masterCb.checked);
    document.querySelectorAll('#docsBody tr').forEach(tr => tr.classList.toggle('sel', masterCb.checked));
    syncSelectionUI();
  }

  function syncSelectionUI() {
    const n = State.selCount();
    document.getElementById('abSelInfo').textContent = n ? `Vybráno: ${n}` : 'Nic nevybráno';
    (document.getElementById('statSel') || {}).textContent = n;
  }

  // ── PAGINATION ────────────────────────────────────────────────────────────
  function renderPager(total) {
    const rows  = Filters.getPageSize();
    const pages = Math.max(1, Math.ceil(total / rows));
    const cur   = State.get('page');
    let html = '';

    html += `<span class="pg ${cur===0?'off':''}" onclick="Table.goPage(${cur-1})">‹</span>`;
    _pageRange(cur, pages).forEach(p => {
      if (p === '…') html += `<span class="pg-inf">…</span>`;
      else html += `<span class="pg ${p===cur?'on':''}" onclick="Table.goPage(${p})">${p+1}</span>`;
    });
    html += `<span class="pg ${cur>=pages-1?'off':''}" onclick="Table.goPage(${cur+1})">›</span>`;
    html += `<span class="pg-inf">${pages} stran · ${UI.fmtNum(total)} záznamů</span>`;

    document.getElementById('pager').innerHTML    = html;
    const top = document.getElementById('pagerTop');
    if (top) top.innerHTML = html;
    (document.getElementById('statPage') || {}).textContent = cur + 1;
  }

  function _pageRange(cur, pages) {
    const r = [];
    for (let i = 0; i < pages; i++) {
      if (i === 0 || i === pages - 1 || Math.abs(i - cur) <= 2) r.push(i);
      else if (r[r.length - 1] !== '…') r.push('…');
    }
    return r;
  }

  function goPage(p) {
    const rows  = Filters.getPageSize();
    const pages = Math.ceil(State.get('total') / rows);
    if (p < 0 || p >= pages) return;
    State.set('page', p);
    Docs.load().then(() => {
      const el = document.getElementById('tableTop');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  // ── SORT ──────────────────────────────────────────────────────────────────
  // Mapování aliasů pro sort pole
  const SORT_MAP = {
    'title_sort': 'root.title.sort,title.sort',
  };

  function setSort(field) {
    const ALLOWED = ['authors.facet', 'date.str', 'created', 'title_sort'];
    if (!ALLOWED.includes(field)) return;
    const cur = State.get('sortField') || 'created DESC';
    const dir = cur.startsWith(field)
      ? (cur.endsWith('ASC') ? 'DESC' : 'ASC')
      : 'DESC';
    State.set('sortField', `${field} ${dir}`);
    // Aktualizuj šipku v záhlaví
    document.querySelectorAll('th.sorted .si').forEach(el => el.textContent = '↕');
    const th = document.querySelector(`th[onclick*="${field}"]`);
    if (th) th.querySelector('.si').textContent = dir === 'ASC' ? '↑' : '↓';
    State.set('page', 0);
    Docs.load();
  }

  // ── META ──────────────────────────────────────────────────────────────────
  function updateMeta(docs, total) {
    document.getElementById('tableMetaText').textContent = `${docs.length} z ${UI.fmtNum(total)} záznamů`;
    document.getElementById('tabCountDocs').textContent  = UI.fmtNum(total);
    (document.getElementById('statTotal') || {}).textContent     = UI.fmtNum(total);
    let pub = 0, dnnto = 0;
    docs.forEach(d => {
      const l = [].concat(d.licenses || []).map(x => x.toLowerCase());
      if (l.includes('public')) pub++;
      if (l.some(x => x.includes('dnnto') || x === 'dnnt')) dnnto++;
    });
    (document.getElementById('statPublic') || {}).textContent = pub;
    (document.getElementById('statDnnto') || {}).textContent  = dnnto;
  }

  // ── HELPERS ───────────────────────────────────────────────────────────────
  function _firstStr(v) { return Array.isArray(v) ? (v[0] || '') : (v || ''); }
  function _sid(pid)    { return (pid || '').replace(/[^a-z0-9]/gi, '-'); }

  return { render, initDelegation, handleCheck, toggleAll, syncSelectionUI, renderPager, goPage, setSort, updateMeta };
})();


/* ── modal.js */
/**
 * assets/js/modal.js
 * Detail dokumentu + Author modal
 */

// ── DOC DETAIL MODAL ──────────────────────────────────────────────────────
var DocModal = (() => {

  async function open(pid) {
    State.set('modalPid', pid);

    // Okamžitě zobraz z cache
    const cached = (State.get('docs') || []).find(d => d.pid === pid);
    const cachedTitle = _titleFromDoc(cached);
    document.getElementById('modalTtl').textContent = cachedTitle || 'Načítám…';
    document.getElementById('modalSub').textContent = pid;
    document.getElementById('modalBody').innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám detail…</div>';
    UI.openModal('detailModalBg');

    try {
      // Použij search API — vrací kompletní Solr dokument se všemi poli
      const [doc, kids] = await Promise.all([
        API.getItemBySearch(pid),
        API.getChildren(pid),
      ]);

      const title = _titleFromDoc(doc) || cachedTitle || pid;
      document.getElementById('modalTtl').textContent = title;
      document.getElementById('modalSub').textContent = pid;

      if (!doc) {
        document.getElementById('modalBody').innerHTML = `<p style="color:var(--rose)">⚠ Dokument nenalezen v indexu</p>`;
        return;
      }

      const licenses = [].concat(doc.licenses || []);
      const authors  = [].concat(doc.authors  || []);
      const pubBase  = window.K7Config.publicBase;

      document.getElementById('modalBody').innerHTML = `

        <!-- Akce -->
        <div style="display:flex;gap:8px;margin-bottom:20px;flex-wrap:wrap">
          <a href="${pubBase}/uuid/${pid}" target="_blank" class="btn btn-ghost btn-sm">↗ Otevřít v Krameriovi</a>
          <span id="modalPdfBtn"></span>
          <button data-requires="a_index|a_process_edit" data-permission-pid="${pid}" class="btn btn-primary btn-sm" data-a="reindex" data-p="${pid}">↺ Reindexovat</button>
          <button data-requires="a_delete" data-permission-context="modal" class="btn btn-danger btn-sm" data-a="delete-modal">🗑 Smazat</button>
          <button class="btn btn-ghost btn-sm" data-a="copy" data-t="${pid}">📋 UUID</button>
        </div>

        <!-- Metadata -->
        <div class="d-grid">
          <div class="df" style="grid-column:1/-1"><label>Titul</label>
            <div class="dfv" style="font-weight:700;color:var(--white)">${UI.esc(title)}</div>
          </div>
          <div class="df" style="grid-column:1/-1"><label>UUID / PID</label>
            <div class="dfv mono" style="display:flex;align-items:center;gap:10px;word-break:normal">
              <span style="cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0" data-a="copy" data-t="${pid}" title="Kliknutím zkopírujete">${pid}</span>
              <a href="${pubBase}/uuid/${pid}" target="_blank" style="color:var(--teal);font-size:.82rem;white-space:nowrap;flex-shrink:0" title="Otevřít v Krameriovi">↗ Kramerius</a>
            </div>
          </div>
          <div class="df"><label>Autor</label>
            <div class="dfv">${authors.length
              ? authors.map(a => `<button class="ca" data-a="author" data-n="${UI.esc(a)}" style="display:inline">${UI.esc(a)}</button>`).join('<br>')
              : '–'}</div>
          </div>
          <div class="df"><label>Model / žánr</label>
            <div class="dfv">${UI.modelIcon(doc.model)} ${UI.modelLabel(doc.model)}</div>
          </div>
          <div class="df"><label>Rok vydání</label>
            <div class="dfv">${doc['date.str'] || '–'}</div>
          </div>
          <div class="df"><label>Licence</label>
            <div class="dfv">${UI.licenseBadges(licenses)}</div>
          </div>
          <div class="df"><label>DNNT</label>
            <div class="dfv">${doc.dnnt ? `<span class="badge b-dnnto">${doc.dnnt}</span>` : '–'}</div>
          </div>
          <div class="df"><label>Dostupnost</label>
            <div class="dfv">${doc.accessibility || '–'}</div>
          </div>
          <div class="df"><label>Vytvořeno v indexu</label>
            <div class="dfv mono">${UI.fmtDate(doc.created)}</div>
          </div>
          ${(() => {
            const kw = [].concat(doc['keywords.facet'] || []).filter(Boolean);
            return kw.length ? `
          <div class="df"><label>Klíčová slova</label>
            <div class="dfv" style="display:flex;flex-wrap:wrap;gap:4px">
              ${kw.map(k => `<span class="badge b-none">${UI.esc(k)}</span>`).join('')}
            </div>
          </div>` : '';
          })()}
          ${doc['collection.desc'] ? `
          <div class="df"><label>Sbírka</label>
            <div class="dfv">${UI.esc(_firstStr(doc['collection.desc']))}</div>
          </div>` : ''}
        </div>

        ${kids.length ? _kidsTable(kids) : '<p style="color:var(--mist);font-size:.88rem">Žádné podřízené záznamy</p>'}
      `;

      // Async PDF check — zobraz tlačítko jen pokud PDF existuje
      API.checkPdf(pid).then(pdfInfo => {
        const btn = document.getElementById('modalPdfBtn');
        if (!btn || !pdfInfo) return;
        const size = pdfInfo.size ? ` (${pdfInfo.size} MB)` : '';
        const base = (pdfInfo.pdfBase || '').replace(/\/$/, '');
        btn.innerHTML = `<a href="${base}?pdf=true&uuid=${encodeURIComponent(pid)}" target="_blank" class="btn btn-ghost btn-sm">📄 PDF${size}</a>`;
      });
    } catch (e) {
      document.getElementById('modalBody').innerHTML = `<p style="color:var(--rose)">⚠ ${UI.esc(e.message)}</p>`;
    }
  }

  function _kidsTable(kids) {
    const models = [...new Set(kids.map(k => k.model).filter(Boolean))];
    const sectionLabel = models.length === 1
      ? { periodicalvolume: 'Ročníky', periodicalitem: 'Čísla', page: 'Strany',
          monographunit: 'Části', supplement: 'Přílohy' }[models[0]] || 'Podřízené záznamy'
      : 'Podřízené záznamy';

    const tableId = 'kidsTable_' + Date.now();
    const allPids = kids.slice(0, 200).map(k => k.pid).filter(Boolean);

    const rows = kids.slice(0, 200).map(k => {
      const rootT = _firstStr(k['root.title'] || '');
      const ownT  = _firstStr(k['dc.title'] || k['title.search'] || '');
      const t = (ownT && ownT !== rootT) ? ownT : (rootT || ownT || '–');
      const ls = [].concat(k.licenses || []);
      const pubBase = window.K7Config.publicBase;
      return `<tr>
        <td style="width:28px;padding:6px 4px">
          <input type="checkbox" class="kids-chk" data-pid="${UI.esc(k.pid)}" checked
            style="cursor:pointer" onchange="_kidsChkChange('${tableId}')">
        </td>
        <td style="cursor:pointer;color:var(--teal)" data-a="detail" data-p="${UI.esc(k.pid)}">${UI.esc(UI.truncate(t, 55))}</td>
        <td>${UI.modelIcon(k.model)}</td>
        <td class="mono" style="font-size:.78rem;color:var(--mist)">${k['date.str'] || '–'}</td>
        <td>${UI.licenseBadges(ls)}</td>
        <td><span class="cu" data-a="copy" data-t="${UI.esc(k.pid)}">${k.pid || '–'}</span></td>
        <td><a href="${pubBase}/uuid/${k.pid}" target="_blank" style="color:var(--teal);font-size:.82rem" title="Otevřít v Krameriovi">↗</a></td>
      </tr>`;
    }).join('');

    const more = kids.length > 200
      ? `<tr><td colspan="7" style="text-align:center;color:var(--mist);padding:8px">…a dalších ${kids.length - 200}</td></tr>` : '';

    return `<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap">
        <div class="sec-ttl" style="margin-bottom:0">${sectionLabel} <span class="sec-n">${kids.length}</span></div>
        <label style="display:flex;align-items:center;gap:5px;font-size:.8rem;color:var(--mist);cursor:pointer">
          <input type="checkbox" id="${tableId}_all" checked
            onchange="_kidsToggleAll('${tableId}', this.checked)">
          Vybrat vše
        </label>
        <button class="btn btn-ghost btn-sm" onclick="_kidsCopySelected('${tableId}')" style="margin-left:auto">
          📋 Kopírovat UUID vybraných
        </button>
      </div>
      <div style="overflow-x:auto">
        <table class="ch-tbl" id="${tableId}">
          <thead><tr><th style="width:28px"></th><th>Název / Označení</th><th>Typ</th><th>Rok</th><th>Licence</th><th>UUID</th><th style="width:30px"></th></tr></thead>
          <tbody>${rows}${more}</tbody>
        </table>
      </div>`;
  }

  // ── Kids table helpers (global aby fungovaly inline handlery) ─────────────
  window._kidsToggleAll = function(tableId, checked) {
    document.querySelectorAll(`#${tableId} .kids-chk`).forEach(cb => cb.checked = checked);
  };
  window._kidsChkChange = function(tableId) {
    const all  = document.querySelectorAll(`#${tableId} .kids-chk`);
    const chkd = document.querySelectorAll(`#${tableId} .kids-chk:checked`);
    const master = document.getElementById(tableId + '_all');
    if (master) {
      master.checked       = chkd.length === all.length;
      master.indeterminate = chkd.length > 0 && chkd.length < all.length;
    }
  };
  window._kidsCopySelected = function(tableId) {
    const pids = [...document.querySelectorAll(`#${tableId} .kids-chk:checked`)]
      .map(cb => cb.dataset.pid).filter(Boolean);
    if (!pids.length) { UI.toast('Nic nevybráno', 'warn'); return; }
    UI.copyText(pids.join('\n'));
    UI.toast(`Zkopírováno ${pids.length} UUID`, 'success');
  };

  function _titleFromDoc(doc) {
    if (!doc) return '';
    const candidates = [
      doc['root.title'], doc['dc.title'], doc['title.search'],
      doc['titles.search'], doc['title'], doc?.label,
    ];
    for (const c of candidates) {
      const s = _firstStr(c);
      if (s) return s;
    }
    return '';
  }
  function _firstStr(v) { return Array.isArray(v) ? (v[0] || '') : (v || ''); }
  function _arr(v)      { return Array.isArray(v) ? v.filter(Boolean) : (v ? [v] : []); }

  return { open };
})();

// ── AUTHOR MODAL ──────────────────────────────────────────────────────────
var AuthorModal = (() => {
  async function open(rawName) {
    const name = (rawName || '').trim();
    document.getElementById('authorTtl').textContent = name;
    document.getElementById('authorSub').textContent = 'Načítám…';
    document.getElementById('authorBody').innerHTML  = '<div class="inline-loader"><div class="loader"></div> Načítám data autora…</div>';
    UI.openModal('authorModalBg');

    // Extrahuj čisté jméno bez dat ("Šálek, Jan, 1934-" → "Šálek, Jan")
    const dates = name.match(/[,\s]+(?:(\d{4})(?:\s*[-–—]\s*\d{0,4})?|[-–—]\s*\d{4})\s*$/);
    const birth = dates?.[1] || null;
    const cleanName = dates ? name.slice(0, dates.index).replace(/[,\s]+$/, '') : name;

    try {
      const data = await API.getAuthorInfo(cleanName, birth);
      _render(data, name);
    } catch (e) {
      document.getElementById('authorSub').textContent = '';
      document.getElementById('authorBody').innerHTML = `
        <div style="font-size:1.1rem;font-weight:700;color:var(--white);margin-bottom:10px">${UI.esc(name)}</div>
        <p style="color:var(--mist);font-size:.9rem">Informace nejsou dostupné: ${UI.esc(e.message)}</p>
        ${_extLinks(name)}`;
    }
  }

  function _render(data, originalName) {
    // API vrací: { search, count, results: [...] }
    const results = data?.results || (Array.isArray(data) ? data : [data]);
    const info    = results[0] || {};

    if (!results.length) {
      document.getElementById('authorSub').textContent = '';
      document.getElementById('authorBody').innerHTML = '<p>Autorita nebyla nalezena.</p>' + _extLinks(originalName);
      return;
    }

    document.getElementById('authorSub').textContent = info.autid || info.id || '';

    const datesStr = [info.birth_date, info.death_date].filter(Boolean).join('–');
    const bio      = info.bio || info.description || '';
    const links    = (info.links || []).filter(Boolean);

    // Zobraz výsledky (může být více autorů se stejným jménem)
    let html = `
      <div style="font-size:1.1rem;font-weight:700;color:var(--white);margin-bottom:4px">${UI.esc(info.name || originalName)}</div>
      ${datesStr ? `<div style="color:var(--mist);font-size:.9rem;margin-bottom:12px">${UI.esc(datesStr)}${info.birth_place ? ' · ' + UI.esc(info.birth_place) : ''} ${info.gender ? '· ' + UI.esc(info.gender) : ''}</div>` : ''}
      ${bio ? `<p style="font-size:.9rem;line-height:1.65;background:var(--ink-3);padding:12px;border-radius:var(--r);margin-bottom:14px">${UI.esc(bio)}</p>` : ''}
      ${links.length ? `<div style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:14px">${links.map(u => `<a href="${UI.esc(u)}" target="_blank" class="btn btn-ghost btn-sm">🔗 ${UI.esc(new URL(u).hostname)}</a>`).join('')}</div>` : ''}
    `;

    // Více nalezených autorů
    if (results.length > 1) {
      html += `<div style="font-size:.74rem;font-weight:700;color:var(--mist);text-transform:uppercase;letter-spacing:.07em;margin-bottom:8px">Další shody (${results.length - 1})</div>`;
      html += results.slice(1, 6).map(r => `
        <div style="background:var(--ink-3);border-radius:var(--r);padding:9px 13px;font-size:.85rem;margin-bottom:6px">
          <span style="color:var(--white);font-weight:600">${UI.esc(r.name || '')}</span>
          ${r.birth_date ? `<span style="color:var(--mist);margin-left:8px">${UI.esc(r.birth_date)}–${UI.esc(r.death_date || '')}</span>` : ''}
          ${r.bio ? `<div style="color:var(--mist);font-size:.8rem;margin-top:4px">${UI.esc(UI.truncate(r.bio, 120))}</div>` : ''}
        </div>`).join('');
    }

    html += _extLinks(originalName);

    document.getElementById('authorBody').innerHTML = html;
  }

  function _extLinks(name) {
    return `<div style="margin-top:14px;display:flex;gap:7px;flex-wrap:wrap">
      <a href="https://www.worldcat.org/search?q=${encodeURIComponent(name)}" target="_blank" class="btn btn-ghost btn-sm">🔍 WorldCat</a>
      <a href="https://aleph.nkp.cz/F/?func=find-b&find_code=WRD&x=0&y=0&request=${encodeURIComponent(name)}&filter_code_1=WTP&filter_request_1=&filter_code_2=WLN&adjacent=N" target="_blank" class="btn btn-ghost btn-sm">📚 NKP Aleph</a>
    </div>`;
  }

  return { open };
})();


/* ── actions.js */
/**
 * assets/js/actions.js
 * Admin akce: reindex, smazání, licence, hromadné operace
 */

var Actions = (() => {
  // ── JEDNOTLIVÉ AKCE ───────────────────────────────────────────────────────

  async function reindexOne(pid) {
    // Najdi titulek z cache pro předání do procesu
    const cached = (State.get('docs') || []).find(d => d.pid === pid);
    const title  = [cached?.['root.title'], cached?.['dc.title'], cached?.['title.search']]
      .map(v => Array.isArray(v) ? v[0] : v).find(Boolean) || '';
    try {
      await API.reindex(pid, title);
      UI.toast(`Reindexace spuštěna: ${pid.slice(-12)}`, 'success');
    } catch (e) { UI.toast('Chyba reindexace: ' + e.message, 'error'); }
  }

  async function deleteOne(pid) {
    UI.confirm(
      'Smazat dokument?',
      `Trvale odstranit ${pid}? Tato akce je nevratná.`,
      async () => {
        try {
          await API.deleteItem(pid);
          UI.toast(`Smazáno: ${pid.slice(-12)}`, 'success');
          Docs.reload();
        } catch (e) { UI.toast('Chyba mazání: ' + e.message, 'error'); }
      },
      '🗑 Smazat'
    );
  }

  // ── HROMADNÉ AKCE ─────────────────────────────────────────────────────────

  async function reindexSelected() {
    const pids = State.getSelected();
    if (!pids.length) return UI.toast('Vyberte záznamy', 'warn');
    UI.confirm(
      'Reindexovat vybrané?',
      `Reindexovat ${pids.length} vybraných dokumentů?`,
      async () => {
        const { ok, fail } = await _batchOp(pids, pid => API.reindex(pid));
        UI.toast(`Reindexace: ${ok} OK, ${fail} chyb`, ok > 0 ? 'success' : 'error');
      }
    );
  }

  async function deleteSelected() {
    const pids = State.getSelected();
    if (!pids.length) return UI.toast('Vyberte záznamy', 'warn');
    UI.confirm(
      'Smazat vybrané?',
      `Trvale odstranit ${pids.length} dokumentů? Tato akce je nevratná!`,
      async () => {
        const { ok, fail } = await _batchOp(pids, pid => API.deleteItem(pid));
        UI.toast(`Smazáno: ${ok} OK, ${fail} chyb`, ok > 0 ? 'success' : 'error');
        Docs.reload();
      },
      '🗑 Smazat'
    );
  }

  async function setLicenseSelected() {
    const pids = State.getSelected();
    if (!pids.length) return UI.toast('Vyberte záznamy', 'warn');
    const lic = document.getElementById('abLicenseSelect').value;
    if (!lic) return UI.toast('Vyberte licenci', 'warn');
    UI.confirm(
      'Nastavit licenci?',
      `Nastavit licenci "${lic}" pro ${pids.length} dokumentů?`,
      async () => {
        const { ok, fail } = await _batchOp(pids, pid => API.setLicense(pid, lic));
        UI.toast(`Licence nastavena: ${ok} OK, ${fail} chyb`, ok > 0 ? 'success' : 'error');
        Docs.reload();
      }
    );
  }

  async function removeLicenseSelected() {
    const pids = State.getSelected();
    if (!pids.length) return UI.toast('Vyberte záznamy', 'warn');
    UI.confirm(
      'Odebrat licence?',
      `Odebrat licenci z ${pids.length} dokumentů?`,
      async () => {
        const lic = document.getElementById('abLicenseSelect')?.value || '';
        const { ok, fail } = await _batchOp(pids, pid => API.removeLicense(pid, lic));
        UI.toast(`Licence odebrána: ${ok} OK, ${fail} chyb`, ok > 0 ? 'success' : 'error');
        Docs.reload();
      },
      '✕ Odebrat'
    );
  }

  // ── SEZNAM UUID (pole po jednom UUID, automatické rozdělení vloženého seznamu) ──
  const UUID_RE = /^(?:uuid:)?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
  function _normUuid(value) {
    const v = String(value || '').trim();
    const m = v.match(UUID_RE);
    return m ? 'uuid:' + m[1].toLowerCase() : v;
  }
  /** Rozdělí text na jednotlivá UUID: řádky, mezery, čárky, středníky i slepené „uuid:…uuid:…“. */
  function _splitUuids(text) {
    return String(text || '').split(/[\s,;]+|(?=uuid:)/i).map(t => t.trim()).filter(Boolean).map(_normUuid);
  }
  function _uuidRow(list, value = '') {
    const row = document.createElement('div');
    row.className = 'uuid-row';
    row.innerHTML = '<input type="text" class="input" placeholder="uuid:…" spellcheck="false" autocomplete="off"><button type="button" class="btn btn-ghost btn-sm uuid-x" title="Odebrat">✕</button>';
    row.querySelector('input').value = value;
    return row;
  }
  function _uuidRefresh(list) {
    const rows = [...list.querySelectorAll('.uuid-row')];
    // vždy právě jeden prázdný box na konci
    const empties = rows.filter(r => !r.querySelector('input').value.trim());
    empties.slice(0, -1).forEach(r => { if (r !== document.activeElement?.closest('.uuid-row')) r.remove(); });
    const last = list.querySelector('.uuid-row:last-child input');
    if (!last || last.value.trim()) list.appendChild(_uuidRow(list));
    const filled = [...list.querySelectorAll('.uuid-row input')].filter(i => i.value.trim());
    list.querySelectorAll('.uuid-row').forEach(r => {
      const input = r.querySelector('input'), v = input.value.trim();
      r.querySelector('.uuid-x').style.visibility = v ? 'visible' : 'hidden';
      input.classList.toggle('uuid-bad', !!v && !UUID_RE.test(v));
    });
    const counter = document.querySelector(`[data-uuid-count="${list.id}"]`);
    if (counter) counter.innerHTML = filled.length > 1 ? `(${filled.length}) <button type="button" data-uuid-clear="${list.id}">vymazat vše</button>` : '';
  }
  /** Vloží hodnoty místo daného inputu (první do něj, další za něj), bez duplicit. */
  function _uuidInsert(list, input, values) {
    const existing = new Set([...list.querySelectorAll('.uuid-row input')].filter(i => i !== input).map(i => _normUuid(i.value)));
    const fresh = [];
    for (const v of values) if (!existing.has(v)) { existing.add(v); fresh.push(v); }
    const skipped = values.length - fresh.length;
    input.value = fresh.shift() || '';
    let after = input.closest('.uuid-row');
    for (const v of fresh) { const row = _uuidRow(list, v); after.after(row); after = row; }
    _uuidRefresh(list);
    if (values.length > 1) UI.toast(`Vloženo ${values.length - skipped} UUID${skipped ? `, ${skipped} duplicit vynecháno` : ''}`, 'info');
    (list.querySelector('.uuid-row:last-child input') || input).focus();
  }
  function initUuidLists() {
    document.querySelectorAll('[data-uuid-list]').forEach(list => {
      if (list.dataset.ready) return;
      list.dataset.ready = '1';
      list.appendChild(_uuidRow(list));
      _uuidRefresh(list);
      list.addEventListener('paste', e => {
        const input = e.target.closest('.uuid-row input'); if (!input) return;
        const text = e.clipboardData?.getData('text') || '';
        const parts = _splitUuids(text);
        if (parts.length < 2 && !input.value.trim()) { if (parts.length === 1) { e.preventDefault(); _uuidInsert(list, input, parts); } return; }
        if (parts.length < 2) return; // běžné vložení do rozepsaného pole
        e.preventDefault();
        const before = input.value.trim();
        _uuidInsert(list, input, before ? [..._splitUuids(before), ...parts] : parts);
      });
      list.addEventListener('input', e => {
        const input = e.target.closest('.uuid-row input'); if (!input) return;
        const parts = _splitUuids(input.value);
        if (parts.length > 1) return _uuidInsert(list, input, parts);
        _uuidRefresh(list);
      });
      list.addEventListener('focusout', e => {
        const input = e.target.closest('.uuid-row input'); if (!input) return;
        const v = _normUuid(input.value); if (v !== input.value) input.value = v;
        setTimeout(() => _uuidRefresh(list));
      });
      list.addEventListener('keydown', e => {
        const input = e.target.closest('.uuid-row input'); if (!input || e.key !== 'Enter') return;
        e.preventDefault();
        input.value = _normUuid(input.value); _uuidRefresh(list);
        input.closest('.uuid-row').nextElementSibling?.querySelector('input')?.focus();
      });
      list.addEventListener('click', e => {
        const x = e.target.closest('.uuid-x'); if (!x) return;
        x.closest('.uuid-row').remove(); _uuidRefresh(list);
      });
    });
  }
  document.addEventListener('click', e => {
    const clear = e.target.closest('[data-uuid-clear]'); if (!clear) return;
    const list = document.getElementById(clear.dataset.uuidClear);
    list.querySelectorAll('.uuid-row').forEach(r => r.remove()); _uuidRefresh(list);
  });
  document.addEventListener('DOMContentLoaded', initUuidLists);

  /** Vrátí platná UUID ze seznamu; při neplatných hodnotách upozorní a vrátí null. */
  function _getUuids(id) {
    const list = document.getElementById(id);
    const values = [...list.querySelectorAll('.uuid-row input')].map(i => _normUuid(i.value)).filter(Boolean);
    const bad = values.filter(v => !UUID_RE.test(v));
    if (bad.length) { _uuidRefresh(list); UI.toast(`Neplatné UUID (${bad.length}): ${bad.slice(0, 3).join(', ')}${bad.length > 3 ? '…' : ''}`, 'warn', 6000); return null; }
    const pids = [...new Set(values)];
    if (!pids.length) { UI.toast('Zadejte UUID', 'warn'); return null; }
    return pids;
  }
  function _pidPreview(pids) {
    return pids.slice(0, 5).join('\n') + (pids.length > 5 ? `\n… a dalších ${pids.length - 5}` : '');
  }
  async function _runBatch(pids, fn, label, reload) {
    UI.toast(`${label}: zpracovávám ${pids.length} dokumentů…`, 'info');
    const { ok, fail } = await _batchOp(pids, fn);
    UI.toast(`${label}: ${ok} OK, ${fail} chyb`, fail ? (ok ? 'warn' : 'error') : 'success', 8000);
    if (reload) Docs.reload();
  }

  // ── OPERATIONS PANEL ──────────────────────────────────────────────────────

  async function reindexSingle() {
    const pids = _getUuids('opReindexUuid'); if (!pids) return;
    if (pids.length === 1) return reindexOne(pids[0]);
    UI.confirm('Reindexovat dokumenty?', `Reindexovat ${pids.length} dokumentů?\n${_pidPreview(pids)}`,
      () => _runBatch(pids, pid => API.reindex(pid), 'Reindexace'));
  }

  async function reindexAllIndex() {
    UI.confirm(
      'Reindexovat celý index?',
      'Tato operace může trvat velmi dlouho. Opravdu pokračovat?',
      async () => {
        try {
          await API.reindexAll();
          UI.toast('Reindexace celého indexu spuštěna', 'info');
        } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
      },
      '⚠ Spustit'
    );
  }

  async function deleteSingle() {
    const pids = _getUuids('opDeleteUuid'); if (!pids) return;
    if (pids.length === 1) return deleteOne(pids[0]);
    UI.confirm('Smazat dokumenty?', `Trvale odstranit ${pids.length} dokumentů? Tato akce je nevratná!\n${_pidPreview(pids)}`,
      () => _runBatch(pids, pid => API.deleteItem(pid), 'Smazání', true), '🗑 Smazat');
  }

  async function setLicenseSingle() {
    const pids = _getUuids('opLicUuid'); if (!pids) return;
    const lic = document.getElementById('opLicValue').value;
    if (pids.length === 1) {
      try {
        await API.setLicense(pids[0], lic);
        UI.toast(`Licence "${lic}" nastavena`, 'success');
      } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
      return;
    }
    UI.confirm('Nastavit licenci?', `Nastavit licenci "${lic}" pro ${pids.length} dokumentů?\n${_pidPreview(pids)}`,
      () => _runBatch(pids, pid => API.setLicense(pid, lic), `Licence „${lic}“ nastavena`));
  }

  async function removeLicenseSingle() {
    const pids = _getUuids('opLicUuid'); if (!pids) return;
    const lic = document.getElementById('opLicValue')?.value || '';
    if (pids.length === 1) {
      try {
        await API.removeLicense(pids[0], lic);
        UI.toast('Licence odebrána', 'success');
      } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
      return;
    }
    UI.confirm('Odebrat licenci?', `Odebrat licenci "${lic}" z ${pids.length} dokumentů?\n${_pidPreview(pids)}`,
      () => _runBatch(pids, pid => API.removeLicense(pid, lic), 'Licence odebrána'), '✕ Odebrat');
  }

  // ── EXPORT ────────────────────────────────────────────────────────────────

  function exportCsv() {
    const docs = State.selCount()
      ? State.get('docs').filter(d => State.isSelected(d.pid))
      : State.get('docs');
    if (!docs.length) return UI.toast('Žádná data k exportu', 'warn');

    const header = 'pid,title,authors,date,model,licenses,created,dnnt\n';
    const rows = docs.map(d => {
      const title   = _str(d['title.search'] || d['dc.title'] || '');
      const authors = [].concat(d.authors || []).join('; ');
      const licenses= [].concat(d.licenses || []).join('; ');
      return [d.pid, title, authors, d['date.str']||'', d.model||'', licenses, d.created||'', d.dnnt||'']
        .map(v => `"${String(v).replace(/"/g,'""')}"`)
        .join(',');
    });

    const blob = new Blob(['\uFEFF' + header + rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const a    = Object.assign(document.createElement('a'), { href: url, download: `k7-export-${Date.now()}.csv` });
    a.click(); URL.revokeObjectURL(url);
    UI.toast(`Exportováno ${docs.length} záznamů`, 'success');
  }

  function copyUUIDs() {
    const pids = State.getSelected();
    if (!pids.length) return UI.toast('Vyberte záznamy', 'warn');
    UI.copyText(pids.join('\n'), `${pids.length} UUID zkopírováno`);
  }

  function copyData() {
    const pids = State.getSelected();
    if (!pids.length) return UI.toast('Vyberte záznamy', 'warn');
    const docs = State.get('docs').filter(d => pids.includes(d.pid));
    UI.copyText(JSON.stringify(docs, null, 2), `Data ${pids.length} záznamů zkopírována`);
  }

  // ── BATCH HELPER ──────────────────────────────────────────────────────────
  async function _batchOp(pids, fn) {
    let ok = 0, fail = 0;
    for (const pid of pids) {
      try { await fn(pid); ok++; }
      catch { fail++; }
    }
    return { ok, fail };
  }

  function _str(v) { return Array.isArray(v) ? v[0] || '' : v || ''; }

  return {
    reindexOne, deleteOne,
    reindexSelected, deleteSelected, setLicenseSelected, removeLicenseSelected,
    reindexSingle, reindexAllIndex, deleteSingle, setLicenseSingle, removeLicenseSingle,
    exportCsv, copyUUIDs, copyData, initUuidLists, getUuids: _getUuids, clearUuids: id => { const list = document.getElementById(id); if (!list) return; list.querySelectorAll('.uuid-row').forEach(r => r.remove()); _uuidRefresh(list); },
  };
})();


/* ── docs.js */
/**
 * assets/js/docs.js
 * Načítání a zobrazení dokumentů (koordinuje API + Table)
 */

var Docs = (() => {
  let _debounce;

  async function load() {
    if (State.get('loading')) return;
    State.set('loading', true);
    UI.showLoader('tableLoader');
    document.getElementById('tableMetaText').textContent = 'Načítám…';

    try {
      const { q, fq }   = Filters.buildQuery();
      const sort = Filters.getSort();
      const rows = Filters.getPageSize();
      const start= Filters.getStart();

      const data = await API.search({ q, fq, sort, rows, start });
      let docs    = data.response?.docs || [];
      const total = data.response?.numFound || 0;

      // Pro ročníky a čísla — název díla není v záznamu, načteme ho přes parent_pid/root_pid
      const viewMode = State.get('viewMode');
      if ((viewMode === 'volumes' || viewMode === 'issues') && docs.length) {
        docs = await _enrichWithParentTitles(docs);
      }

      State.set({ docs, total });
      State.selectNone();

      Table.render(docs);
      Table.renderPager(total);
      Table.updateMeta(docs, total);
      Table.syncSelectionUI();

    } catch (e) {
      UI.toast('Chyba při načítání: ' + e.message, 'error');
      document.getElementById('docsBody').innerHTML =
        `<tr><td colspan="11" style="text-align:center;padding:40px;color:var(--rose)">⚠ Nepodařilo se načíst data.<br><small style="color:var(--mist)">${UI.esc(e.message)}</small></td></tr>`;
      document.getElementById('tableMetaText').textContent = 'Chyba';
    } finally {
      State.set('loading', false);
      UI.hideLoader('tableLoader');
    }
  }

  /** Načte názvy nadřazených děl přes root_pid — místo dotazování každého ročníku */
  async function _enrichWithParentTitles(docs) {
    if (!docs.length) return docs;

    // Vezmi unikátní root_pid — jeden periodical = jeden dotaz, ne 200
    const rootPidMap = {};
    docs.forEach(d => {
      const rp = d['root_pid'] || d['root.pid'];
      if (rp) rootPidMap[rp] = true;
    });
    const rootPids = Object.keys(rootPidMap);

    if (!rootPids.length) return docs;

    try {
      const r = { response: { docs: await API.searchByPids(rootPids, {
        fl: 'pid,root.title,root.titles,dc.title,title.search,publishers.facet',
      }) } };

      // Mapa root_pid → název
      const titleMap = {};
      (r.response?.docs || []).forEach(d => {
        const arr = v => Array.isArray(v) ? v[0] || '' : v || '';
        const t = arr(d['root.title']) || arr(d['root.titles'])
               || arr(d['publishers.facet']) || arr(d['dc.title'])
               || arr(d['title.search']) || '';
        if (t && t.length > 3) titleMap[d.pid] = t;
      });

      return docs.map(d => {
        const rp = d['root_pid'] || d['root.pid'];
        const t  = rp ? titleMap[rp] : null;
        return t ? { ...d, _parentTitle: t } : d;
      });
    } catch { return docs; }
  }

  function debounce() {
    clearTimeout(_debounce);
    _debounce = setTimeout(() => { State.set('page', 0); load(); }, 460);
  }

  function clearFilters() {
    Filters.clearAll();
    load();
  }

  /** Znovu načte aktuální stranu se zachováním filtrů a čísla stránky */
  function reload() {
    // Zachováme State.page a všechny filtry — jen zavoláme load() bez resetování
    load();
  }

  return { load, reload, debounce, clearFilters };
})();


/* ── analyzer.js */
/**
 * assets/js/analyzer.js
 * UUID Analyzátor — s checkboxy a hromadnými akcemi
 */

var Analyzer = (() => {
  let _results = [];   // [{ pid, doc, ok }]
  let _selected = new Set();

  // ── RUN ───────────────────────────────────────────────────────────────────
  async function run() {
    const raw = document.getElementById('uuidInput').value;
    // Vynech spojky a interpunkci, nahraď mezery/čárky za odřádkování
    const cleaned = raw
      .replace(/\b(a|i|nebo|ve|na|v|z|do|od|pro|při|po|za|ke|se|je|ten|ta|to|ty|the|and|or)\b/gi, ' ')
      .replace(/[,;|\t]+/g, '\n')
      .replace(/[ \t]+/g, '\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
    const uuids = cleaned.split(/\n+/).map(s => s.trim()).filter(Boolean);
    if (!uuids.length) return UI.toast('Zadejte alespoň jedno UUID', 'warn');

    const container = document.getElementById('anResults');
    container.innerHTML = `<div class="inline-loader"><div class="loader"></div> Analyzuji ${uuids.length} UUID…</div>`;
    document.getElementById('anActionBar').style.display = 'none';
    _results  = [];
    _selected = new Set();

    for (const raw_uid of uuids) {
      const pid = raw_uid.startsWith('uuid:') ? raw_uid : `uuid:${raw_uid}`;
      try {
        const data = await API.search({
          q:    `pid:"${pid}"`,
          fl:   'root.title,dc.title,title.search,authors,pid,date.str,model,licenses,created,dnnt,accessibility',
          rows: 1,
        });
        const doc = data.response?.docs?.[0];
        _results.push({ pid, doc, ok: !!doc });
      } catch (e) {
        _results.push({ pid, doc: null, ok: false, error: e.message });
      }
    }

    // Defaultně všechny nalezené vybrané
    _results.filter(r => r.ok).forEach(r => _selected.add(r.pid));
    _syncState();
    _render(container);
    _updateActionBar();
  }

  // ── RENDER ────────────────────────────────────────────────────────────────
  function _render(container) {
    if (!_results.length) {
      container.innerHTML = '<div class="empty-box"><div class="empty-ico">🔍</div><div class="empty-txt">Žádné výsledky</div></div>';
      return;
    }

    container.innerHTML = _results.map((r, idx) => {
      if (!r.ok) return `
        <div class="ri">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:5px">
            <input type="checkbox" disabled style="flex-shrink:0">
            <div class="ri-pid" style="margin-bottom:0">${r.pid}</div>
          </div>
          <div style="color:var(--rose);font-size:.88rem;padding-left:20px">⚠ ${UI.esc(r.error || 'Dokument nenalezen')}</div>
        </div>`;

      const d = r.doc;
      const rootTitle = _str(d['root.title'] || '');
      const ownTitle  = _str(d['dc.title'] || d['title.search'] || '');
      const displayTitle = (rootTitle && ownTitle && rootTitle !== ownTitle)
        ? `${rootTitle} — ${ownTitle}` : (rootTitle || ownTitle || '(bez názvu)');

      const authors  = [].concat(d.authors || []);
      const licenses = [].concat(d.licenses || []);
      const pubBase  = window.K7Config.publicBase;
      const checked  = _selected.has(r.pid);

      return `<div class="ri" id="anri-${idx}">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:5px">
            <input type="checkbox" class="an-chk" data-pid="${UI.esc(r.pid)}" ${checked ? 'checked' : ''}
              style="flex-shrink:0;cursor:pointer" onchange="Analyzer.toggleOne(this)">
            <div class="ri-pid" style="margin-bottom:0">${r.pid}</div>
          </div>
          <div class="ri-title">${UI.esc(UI.truncate(displayTitle, 100))}</div>
          <div class="ri-meta">
            ${UI.licenseBadges(licenses)}
            <span class="badge b-model">${UI.esc(d.model || '?')}</span>
            ${d['date.str'] ? `<span class="badge b-none">${d['date.str']}</span>` : ''}
            ${d.dnnt ? `<span class="badge b-dnnto">${d.dnnt}</span>` : ''}
          </div>
          <div class="ri-det">
            ${authors.length ? `Autor: ${UI.esc(authors.join(', '))} · ` : ''}
            Vytvořeno: ${UI.fmtDate(d.created)}
            · Dostupnost: ${d.accessibility || '–'}
          </div>
          <div class="ri-act">
            <button class="btn btn-ghost btn-sm" data-a="detail" data-p="${r.pid}">🔍 Detail</button>
            <button data-requires="a_index|a_process_edit" data-permission-pid="${r.pid}" class="btn btn-primary btn-sm admin-action" data-a="reindex" data-p="${r.pid}">↺ Reindexovat</button>
            <button data-requires="a_delete" data-permission-pid="${r.pid}" class="btn btn-danger btn-sm admin-action" data-a="delete" data-p="${r.pid}">🗑 Smazat</button>
            <a href="${pubBase}/uuid/${r.pid}" target="_blank" class="btn btn-ghost btn-sm">↗ Kramerius</a>
            <button class="btn btn-ghost btn-sm" data-a="copy" data-t="${r.pid}">📋 UUID</button>
          </div>
        </div>`;
    }).join('');
  }

  // ── SELECTION ─────────────────────────────────────────────────────────────
  function toggleOne(cb) {
    const pid = cb.dataset.pid;
    if (cb.checked) _selected.add(pid);
    else            _selected.delete(pid);
    _syncState();
    _updateActionBar();
  }

  function toggleAll(checked) {
    _results.filter(r => r.ok).forEach(r => {
      if (checked) _selected.add(r.pid);
      else         _selected.delete(r.pid);
    });
    document.querySelectorAll('.an-chk').forEach(cb => cb.checked = checked);
    _syncState();
    _updateActionBar();
  }

  function _syncState() {
    // Synchronizuj výběr analyzátoru do State — spodní lišta pak ukazuje správný počet
    State.selectNone();
    _selected.forEach(pid => State.toggleSelect(pid));
    Table.syncSelectionUI();
  }

  function _updateActionBar() {
    const bar = document.getElementById('anActionBar');
    if (!bar) return;
    const total = _results.filter(r => r.ok).length;
    if (!total) { bar.style.display = 'none'; return; }
    bar.style.display = 'block';

    const cnt = document.getElementById('anSelCount');
    if (cnt) cnt.textContent = `${_selected.size} / ${total} vybráno`;

    const chkAll = document.getElementById('anChkAll');
    if (chkAll) {
      chkAll.checked       = _selected.size === total;
      chkAll.indeterminate = _selected.size > 0 && _selected.size < total;
    }

    // Naplň selecty (licence, sbírky, kurátorské)
    _fillSelectFrom('anLicSelect',     document.getElementById('abLicenseSelect'));
    _fillSelectFrom('anColSelect',     document.getElementById('abColSelect'));
    _fillSelectFrom('anCuratedSelect', document.getElementById('abCuratedSelect'));
  }

  function _fillSelectFrom(targetId, sourceEl) {
    const target = document.getElementById(targetId);
    if (!target || !sourceEl) return;
    const prev = target.value;
    target.innerHTML = sourceEl.innerHTML;
    if (prev) target.value = prev;
  }

  function _pids() { return [..._selected]; }

  // ── BULK ACTIONS ──────────────────────────────────────────────────────────
  async function bulkReindex() {
    const pids = _pids();
    if (!pids.length) return UI.toast('Vyberte alespoň jeden dokument', 'warn');
    let ok = 0, fail = 0;
    for (const pid of pids) {
      try { await API.reindex(pid); ok++; } catch { fail++; }
    }
    UI.toast(`Reindexace: ${ok} OK${fail ? ', ' + fail + ' chyb' : ''}`, ok > 0 ? 'success' : 'error');
  }

  async function bulkDelete() {
    const pids = _pids();
    if (!pids.length) return UI.toast('Vyberte alespoň jeden dokument', 'warn');
    UI.confirm('Smazat vybrané?', `Trvale smazat ${pids.length} dokumentů?`, async () => {
      let ok = 0, fail = 0;
      for (const pid of pids) {
        try { await API.deleteItem(pid); ok++; } catch { fail++; }
      }
      UI.toast(`Smazáno: ${ok} OK${fail ? ', ' + fail + ' chyb' : ''}`, ok > 0 ? 'success' : 'error');
    }, '🗑 Smazat');
  }

  async function bulkSetLicense() {
    const pids = _pids();
    const lic  = document.getElementById('anLicSelect')?.value;
    if (!pids.length) return UI.toast('Vyberte alespoň jeden dokument', 'warn');
    if (!lic)         return UI.toast('Vyberte licenci', 'warn');
    let ok = 0, fail = 0;
    for (const pid of pids) {
      try { await API.setLicense(pid, lic); ok++; } catch { fail++; }
    }
    UI.toast(`Licence nastavena: ${ok} OK${fail ? ', ' + fail + ' chyb' : ''}`, ok > 0 ? 'success' : 'error');
  }

  async function bulkRemoveLicense() {
    const pids = _pids();
    const lic  = document.getElementById('anLicSelect')?.value || '';
    if (!pids.length) return UI.toast('Vyberte alespoň jeden dokument', 'warn');
    let ok = 0, fail = 0;
    for (const pid of pids) {
      try { await API.removeLicense(pid, lic); ok++; } catch { fail++; }
    }
    UI.toast(`Licence odebrána: ${ok} OK${fail ? ', ' + fail + ' chyb' : ''}`, ok > 0 ? 'success' : 'error');
  }

  async function bulkAddToCollection() {
    const pids  = _pids();
    const colId = document.getElementById('anColSelect')?.value;
    if (!pids.length) return UI.toast('Vyberte alespoň jeden dokument', 'warn');
    if (!colId)       return UI.toast('Vyberte sbírku', 'warn');
    try {
      await API.addToCollection(colId, pids);
      UI.toast(`Přidáno ${pids.length} do sbírky`, 'success');
    } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
  }

  async function bulkAddToCurated() {
    const pids    = _pids();
    const listId  = document.getElementById('anCuratedSelect')?.value;
    if (!pids.length) return UI.toast('Vyberte alespoň jeden dokument', 'warn');
    if (!listId)      return UI.toast('Vyberte kurátorský seznam', 'warn');
    try {
      // Použij Curated._api — ale to je privátní, zavolej přímo fetch
      const r = await fetch(`curated-api.php?action=items`, {
        method:  'POST',
        headers: Curated.requestHeaders(),
        body:    JSON.stringify({ list_id: parseInt(listId), pids }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      UI.toast(`Přidáno ${data.added || pids.length} do kurátorského seznamu`, 'success');
      // Obnov cache PID pro filtr
      const r2 = await fetch(`curated-api.php?action=items&list_id=${listId}`, { headers: Curated.requestHeaders() });
      const d2 = await r2.json().catch(() => ({}));
      State.set('curatedPids_' + listId, (d2.items || []).map(i => i.pid));
    } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
  }

  // Zpětná kompatibilita
  async function reindexAll() { await bulkReindex(); }
  async function deleteAll()  { await bulkDelete();  }

  function _str(v) { return Array.isArray(v) ? v[0] || '' : v || ''; }

  return { run, toggleOne, toggleAll,
           bulkReindex, bulkDelete, bulkSetLicense, bulkRemoveLicense,
           bulkAddToCollection, bulkAddToCurated,
           reindexAll, deleteAll };
})();


/* ── collections.js */
/**
 * assets/js/collections.js
 * Správa sbírek (collections) — zobrazení, tvorba, editace, přidání dokumentů
 */

var Collections = (() => {
  let _cols = [];          // cache načtených sbírek
  let _colItemsCache = {}; // { pid: kids[] } pro řazení
  let _colSortField  = {}; // { pid: field }
  let _colSortDir    = {}; // { pid: 'asc'|'desc' }
  let _listSortField = localStorage.getItem('col_sort_field') || null;
  let _listSortDir   = localStorage.getItem('col_sort_dir')   || 'asc';

  // ── LOAD & RENDER LIST ────────────────────────────────────────────────────
  async function load() {
    const wrap = document.getElementById('colListWrap');
    wrap.innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám sbírky…</div>';

    try {
      const data = await API.getCollections();
      _cols = data.response?.docs || [];
      _renderList(_cols);
      // Naplnit select pro "přidat do sbírky" v akční liště
      _fillSelects();
    } catch (e) {
      wrap.innerHTML = `<p style="color:var(--rose)">⚠ Chyba: ${UI.esc(e.message)}</p>`;
    }
  }

  function _renderList(cols) {
    const wrap = document.getElementById('colListWrap');
    if (!cols.length) {
      wrap.innerHTML = '<div class="empty-box"><div class="empty-ico">🗂️</div><div class="empty-txt">Žádné sbírky nenalezeny</div></div>';
      return;
    }

    // Aplikuj uložené řazení
    if (_listSortField) {
      cols.sort((a, b) => {
        let av = '', bv = '';
        if (_listSortField === 'title')   { av = _str(a['root.title'] || a['dc.title'] || ''); bv = _str(b['root.title'] || b['dc.title'] || ''); }
        if (_listSortField === 'created') { av = a.created || ''; bv = b.created || ''; }
        if (_listSortField === 'pid')     { av = a.pid || '';     bv = b.pid || ''; }
        return _listSortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }

    function _doSort(field) {
      _listSortDir   = _listSortField === field && _listSortDir === 'asc' ? 'desc' : 'asc';
      _listSortField = field;
      localStorage.setItem('col_sort_field', _listSortField);
      localStorage.setItem('col_sort_dir',   _listSortDir);
      _cols.sort((a, b) => {
        let av = '', bv = '';
        if (field === 'title') {
          av = _str(a['root.title'] || a['dc.title'] || '');
          bv = _str(b['root.title'] || b['dc.title'] || '');
        } else if (field === 'created') {
          av = a.created || ''; bv = b.created || '';
        } else if (field === 'pid') {
          av = a.pid || ''; bv = b.pid || '';
        }
        return _listSortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      });
      _renderList(_cols);
    }

    wrap.innerHTML = `
      <div style="overflow-x:auto">
        <table class="dt">
          <thead>
            <tr>
              <th id="colSortTitle" style="cursor:pointer;user-select:none">Název sbírky <span id="colSortTitleIco"></span></th>
              <th id="colSortPid" style="cursor:pointer;user-select:none">PID / UUID <span id="colSortPidIco"></span></th>
              <th id="colSortCreated" style="cursor:pointer;user-select:none">Vytvořeno <span id="colSortCreatedIco"></span></th>
              <th>Licence</th>
              <th style="text-align:center">Akce</th>
            </tr>
          </thead>
          <tbody>
            ${cols.map(c => {
              const title = _str(c['root.title'] || c['dc.title'] || c['title.search'] || '(bez názvu)');
              const pid   = c.pid || '';
              const lics  = [].concat(c.licenses || []);
              const cre   = (c.created || '').slice(0, 10);
              return `<tr>
                <td><span class="ct" data-a="col-detail" data-p="${pid}" title="${UI.esc(title)}">${UI.esc(UI.truncate(title, 55))}</span></td>
                <td><span class="cu" data-a="copy" data-t="${pid}">${pid}</span></td>
                <td style="font-family:var(--mono);font-size:.78rem;color:var(--mist)">${cre}</td>
                <td>${UI.licenseBadges(lics)}</td>
                <td style="text-align:center;white-space:nowrap">
                  <button data-requires="a_collections_read|a_collections_edit" data-permission-pid="${pid}" class="btn btn-ghost btn-sm btn-icon" data-a="col-detail" data-p="${pid}" title="Detail">🔍</button>
                  <button data-requires="a_collections_edit" data-permission-pid="${pid}" class="btn btn-ghost btn-sm btn-icon" data-a="col-edit" data-p="${pid}" title="Editovat">✏️</button>
                  <button data-requires="a_delete" data-permission-pid="${pid}" class="btn btn-danger btn-sm btn-icon" data-a="col-delete" data-p="${pid}" title="Smazat">🗑</button>
                </td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;

    // Připoj click listenery na th elementy
    const icons = { title: 'colSortTitleIco', pid: 'colSortPidIco', created: 'colSortCreatedIco' };
    document.getElementById('colSortTitle')  ?.addEventListener('click', () => { _doSort('title');   _updateSortIcons(); });
    document.getElementById('colSortPid')    ?.addEventListener('click', () => { _doSort('pid');     _updateSortIcons(); });
    document.getElementById('colSortCreated')?.addEventListener('click', () => { _doSort('created'); _updateSortIcons(); });

    // Zobraz aktuální ikony hned po renderu
    _updateSortIcons();

    function _updateSortIcons() {
      Object.entries(icons).forEach(([f, id]) => {
        const el = document.getElementById(id);
        if (el) el.textContent = f === _listSortField ? (_listSortDir === 'asc' ? ' ↑' : ' ↓') : '';
      });
    }
  }

  function _fillSelects() {
    // Naplnit select „Přidat vybrané do sbírky" v action baru
    const sel = document.getElementById('abColSelect');
    if (!sel) return;
    sel.innerHTML = '<option value="">— Vybrat sbírku —</option>';
    _cols.forEach(c => {
      const t = _str(c['root.title'] || c['dc.title'] || c['title.search'] || c.pid);
      const opt = document.createElement('option');
      opt.value = c.pid; opt.textContent = UI.truncate(t, 50);
      sel.appendChild(opt);
    });
  }

  // ── DETAIL MODAL ──────────────────────────────────────────────────────────
  async function openDetail(pid) {
    document.getElementById('colModalTtl').textContent = 'Načítám sbírku…';
    document.getElementById('colModalSub').textContent = pid;
    document.getElementById('colModalBody').innerHTML  = '<div class="inline-loader"><div class="loader"></div></div>';
    UI.openModal('colDetailBg');

    try {
      // Načti detail sbírky — obsahuje items[] s UUID
      const doc  = await API.getCollection(pid);
      // Načti metadata k UUID z items[]
      const kids = await API.getCollectionItems(doc);
      _colItemsCache[pid] = kids; // cache pro řazení
      // Reset sort state
      delete _colSortField[pid];
      delete _colSortDir[pid];

      const title = _str(doc?.names?.cze || doc?.names?.eng || doc?.['root.title'] || doc?.['dc.title'] || '(bez názvu)');
      document.getElementById('colModalTtl').textContent = title;

      document.getElementById('colModalBody').innerHTML = `
        <div class="d-grid">
          <div class="df"><label>PID</label><div class="dfv mono" data-a="copy" data-t="${pid}" style="cursor:pointer">${pid}</div></div>
          <div class="df"><label>Licence</label><div class="dfv">${UI.licenseBadges([].concat(doc?.licenses||[]))}</div></div>
          <div class="df"><label>Vytvořeno</label><div class="dfv mono">${UI.fmtDate(doc?.created)}</div></div>
          <div class="df"><label>Počet položek</label><div class="dfv c-teal" style="color:var(--teal);font-weight:700">${kids.length}</div></div>
        </div>

        <!-- Přidat dokument do sbírky -->
        <div style="background:var(--ink-3);border-radius:var(--r);padding:14px;margin-bottom:18px">
          <div style="font-weight:700;font-size:.85rem;margin-bottom:10px;color:var(--white)">➕ Přidat dokument do sbírky</div>
          <div class="fg">
            <label>UUID dokumentů <span class="uuid-count" data-uuid-count="colAddUuids"></span></label>
            <div class="uuid-list" id="colAddUuids" data-uuid-list></div>
            <div class="cf-help uuid-help">Jedno UUID na box. Vložený seznam (po řádcích, mezerách, čárkách nebo dle „uuid:“) se rozdělí automaticky.</div>
          </div>
          <button data-requires="a_collections_edit" data-permission-pid="${pid}" class="btn btn-primary" style="margin-top:10px"
            onclick="Collections.addUuids('${UI.esc(pid)}')">➕ Přidat do sbírky</button>
          <!-- Přidat vybrané z tabulky -->
          ${State.selCount() ? `
            <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--border)">
              <button data-requires="a_collections_edit" data-permission-pid="${pid}" class="btn btn-ghost btn-sm" data-a="col-addsel" data-p="${pid}">
                ☑ Přidat ${State.selCount()} vybraných z tabulky
              </button>
            </div>` : ''}
        </div>

        ${kids.length ? `
          <div class="sec-ttl">Dokumenty ve sbírce <span class="sec-n">${kids.length}</span></div>
          <div style="overflow-x:auto">
            <table class="ch-tbl" id="colItemsTable_${pid}">
              <thead><tr>
                <th id="colThTitle_${pid}" class="sortable" style="cursor:pointer;user-select:none">
                  Název <span id="colSort_title_${pid}"></span>
                </th>
                <th>Typ</th>
                <th id="colThYear_${pid}" class="sortable" style="cursor:pointer;user-select:none">
                  Rok <span id="colSort_year_${pid}"></span>
                </th>
                <th id="colThPid_${pid}" class="sortable" style="cursor:pointer;user-select:none">
                  UUID <span id="colSort_pid_${pid}"></span>
                </th>
                <th>Akce</th>
              </tr></thead>
              <tbody id="colItemsTbody_${pid}">
                ${_renderColItems(kids, pid)}
              </tbody>
            </table>
          </div>` : '<p style="color:var(--mist);font-size:.88rem">Sbírka je prázdná</p>'}
      `;

      window.Actions?.initUuidLists(); // boxy pro UUID (stejné jako v Operacích)

      // Připoj onclick přímo na th elementy přes ID (closure zachytí pid)
      const _spid = pid;
      const thTitle = document.getElementById('colThTitle_' + _spid);
      const thYear  = document.getElementById('colThYear_'  + _spid);
      const thPid   = document.getElementById('colThPid_'   + _spid);
      if (thTitle) thTitle.onclick = () => sortItems(_spid, 'title');
      if (thYear)  thYear.onclick  = () => sortItems(_spid, 'year');
      if (thPid)   thPid.onclick   = () => sortItems(_spid, 'pid');
    } catch (e) {
      document.getElementById('colModalBody').innerHTML = `<p style="color:var(--rose)">⚠ ${UI.esc(e.message)}</p>`;
    }
  }

  // ── EDIT / CREATE MODAL ───────────────────────────────────────────────────
  function openCreate() {
    document.getElementById('colEditTtl').textContent = '➕ Nová sbírka';
    document.getElementById('colEditPid').value        = '';
    document.getElementById('colEditNameCze').value    = '';
    document.getElementById('colEditNameEng').value    = '';
    document.getElementById('colEditDescCze').value    = '';
    document.getElementById('colEditDescEng').value    = '';
    document.getElementById('colEditThumb').value      = 'none';
    document.getElementById('colEditStandalone').value = 'true';
    _showThumb(null);
    UI.openModal('colEditBg');
  }

  async function openEdit(pid) {
    document.getElementById('colEditTtl').textContent = '✏️ Editovat sbírku';
    document.getElementById('colEditPid').value        = pid;
    document.getElementById('colEditNameCze').value    = '';
    document.getElementById('colEditNameEng').value    = '';
    document.getElementById('colEditDescCze').value    = '';
    document.getElementById('colEditDescEng').value    = '';
    document.getElementById('colEditThumb').value      = 'none';
    document.getElementById('colEditStandalone').value = 'false';
    _showThumb(pid);
    UI.openModal('colEditBg');

    // Načti čerstvá data z admin API (ne ze Solr cache kde names.eng může chybět)
    try {
      const col = await API.getCollection(pid);
      document.getElementById('colEditNameCze').value    = _str(col?.names?.cze || '');
      document.getElementById('colEditNameEng').value    = _str(col?.names?.eng || '');
      document.getElementById('colEditDescCze').value    = _str(col?.descriptions?.cze || col?.descs?.cze || '');
      document.getElementById('colEditDescEng').value    = _str(col?.descriptions?.eng || col?.descs?.eng || '');
      document.getElementById('colEditThumb').value      = col?.thumbnail || 'none';
      document.getElementById('colEditStandalone').value = col?.standalone ? 'true' : 'false';
    } catch (e) {
      UI.toast('Nepodařilo se načíst data sbírky: ' + e.message, 'warn');
    }
  }

  async function saveEdit() {
    const pid      = document.getElementById('colEditPid').value.trim();
    const nameCze  = document.getElementById('colEditNameCze').value.trim();
    const nameEng  = document.getElementById('colEditNameEng').value.trim();
    const descCze  = document.getElementById('colEditDescCze').value.trim();
    const descEng  = document.getElementById('colEditDescEng').value.trim();
    const thumbVal = document.getElementById('colEditThumb').value.trim();
    const thumb    = (thumbVal && thumbVal !== 'none') ? thumbVal : null;
    const standalone = document.getElementById('colEditStandalone').value === 'true';
    if (!nameCze) return UI.toast('Zadejte alespoň český název', 'warn');

    const names = { cze: nameCze };
    if (nameEng) names.eng = nameEng;
    const descriptions = {};
    if (descCze) descriptions.cze = descCze;
    if (descEng) descriptions.eng = descEng;

    try {
      // contents: {} se neposílá při update — K7 API to odmítá (vymazalo by položky)
      const payload = { names, descriptions, contents: {}, keywords: {}, standalone, author: '' };
      if (thumb) payload.thumbnail = thumb;
      if (pid) {
        await API.updateCollection(pid, payload);
        UI.toast('Sbírka aktualizována ✓ (může chvíli trvat, než se projeví v indexu)', 'success');
      } else {
        await API.createCollection(payload);
        UI.toast('Sbírka vytvořena', 'success');
      }
      UI.closeModal('colEditBg');

      // Seznam sbírek jede přes Solr index, který se po PUT/POST reindexuje
      // s prodlením — proto lokálně aktualizujeme zobrazená data hned (optimistic update)
      if (pid) {
        const fullPid = _fullPid(pid);
        const idx = _cols.findIndex(c => c.pid === pid || c.pid === fullPid);
        if (idx >= 0) {
          _cols[idx] = {
            ..._cols[idx],
            'root.title':   nameCze,
            'dc.title':     nameCze,
            'title.search': nameCze,
          };
          _renderList(_cols);
        }
      }
      // I tak zkus po chvíli obnovit ze serveru (Solr možná stihne reindexovat)
      setTimeout(load, 3000);
    } catch (e) {
      UI.toast('Chyba: ' + e.message, 'error');
    }
  }

  // ── DELETE ────────────────────────────────────────────────────────────────
  async function deleteCol(pid) {
    UI.confirm('Smazat sbírku?', `Trvale odstranit sbírku ${pid}?`, async () => {
      try {
        await API.deleteCollection(pid);
        UI.toast('Sbírka smazána', 'success');
        load();
      } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
    }, '🗑 Smazat');
  }

  // ── ADD / REMOVE ITEMS ────────────────────────────────────────────────────
  async function addItem(colPid, itemPid) {
    const p = (itemPid || '').trim();
    if (!p) return UI.toast('Zadejte UUID dokumentu', 'warn');
    try {
      await API.addToCollection(colPid, [p]);
      UI.toast('Dokument přidán do sbírky', 'success');
      openDetail(colPid);
    } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
  }

  /** Přidá UUID z boxů (stejný prvek jako v Operacích); již obsažené dokumenty přeskočí. */
  async function addUuids(colPid) {
    const pids = Actions.getUuids('colAddUuids'); if (!pids) return;
    const present = new Set((_colItemsCache[colPid] || []).map(d => d.pid));
    const fresh = pids.filter(p => !present.has(p));
    const skipped = pids.length - fresh.length;
    if (!fresh.length) return UI.toast(skipped === 1 ? 'Dokument už ve sbírce je' : `Všech ${skipped} dokumentů už ve sbírce je`, 'warn');
    try {
      await API.addToCollection(colPid, fresh);
      Actions.clearUuids('colAddUuids');
      UI.toast(`Přidáno ${fresh.length} ${fresh.length === 1 ? 'dokument' : fresh.length < 5 ? 'dokumenty' : 'dokumentů'} do sbírky${skipped ? ` (${skipped} už tam bylo)` : ''}`, 'success');
      openDetail(colPid);
    } catch (e) { UI.toast('Chyba: ' + e.message, 'error', 8000); }
  }

  async function addSelectedItems(colPid) {
    const pids = State.getSelected();
    if (!pids.length) return UI.toast('Nejsou vybrané záznamy', 'warn');
    try {
      await API.addToCollection(colPid, pids);
      UI.toast(`Přidáno ${pids.length} dokumentů do sbírky`, 'success');
      openDetail(colPid);
    } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
  }

  async function removeItem(colPid, itemPid) {
    try {
      await API.removeFromCollection(colPid, itemPid);
      UI.toast('Odebráno ze sbírky', 'success');
      openDetail(colPid);
    } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
  }

  // ── ADD SELECTED FROM ACTION BAR ──────────────────────────────────────────
  async function addSelectedToCollection() {
    const colPid = document.getElementById('abColSelect')?.value;
    if (!colPid) return UI.toast('Vyberte sbírku', 'warn');
    const pids = State.getSelected();
    if (!pids.length) return UI.toast('Vyberte záznamy v tabulce', 'warn');
    await addSelectedItems(colPid);
  }

  function _str(v) { return Array.isArray(v) ? v[0] || '' : v || ''; }
  function _fullPid(pid) { return 'uuid:' + String(pid).trim().replace(/^uuid:/i, ''); }

  // ── SORT ITEMS IN COLLECTION DETAIL ──────────────────────────────────────

  function _renderColItems(kids, pid) {
    return kids.map(k => {
      const kt = _str(k['root.title'] || k['dc.title'] || k['title.search'] || '–');
      return `<tr>
        <td data-a="detail" data-p="${k.pid}" style="cursor:pointer;color:var(--teal)">${UI.esc(UI.truncate(kt, 50))}</td>
        <td>${UI.modelIcon(k.model)}</td>
        <td class="mono" style="font-size:.78rem;color:var(--mist)">${k['date.str']||'–'}</td>
        <td><span class="cu" data-a="copy" data-t="${k.pid}">${k.pid}</span></td>
        <td><button data-requires="a_collections_edit" data-permission-pid="${pid}" class="btn btn-danger btn-sm btn-icon" data-a="col-remove" data-p="${pid}" data-p2="${k.pid}" title="Odebrat ze sbírky">✕</button></td>
      </tr>`;
    }).join('');
  }

  function sortItems(pid, field) {
    const kids = _colItemsCache[pid];
    console.log('[Sort] pid:', pid, 'field:', field, 'kids:', kids?.length, 'cache keys:', Object.keys(_colItemsCache));
    if (!kids || !kids.length) { UI.toast('Chyba řazení: cache prázdná', 'warn'); return; }

    const prevField = _colSortField[pid];
    const prevDir   = _colSortDir[pid] || 'asc';
    const dir = prevField === field && prevDir === 'asc' ? 'desc' : 'asc';
    _colSortField[pid] = field;
    _colSortDir[pid]   = dir;

    kids.sort((a, b) => {
      let av = '', bv = '';
      if (field === 'title') { av = _str(a['root.title'] || a['dc.title'] || ''); bv = _str(b['root.title'] || b['dc.title'] || ''); }
      else if (field === 'year')  { av = _str(a['date.str'] || ''); bv = _str(b['date.str'] || ''); }
      else if (field === 'pid')   { av = a.pid || ''; bv = b.pid || ''; }
      return dir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });

    const tbody = document.getElementById('colItemsTbody_' + pid);
    if (tbody) tbody.innerHTML = _renderColItems(kids, pid);

    ['title','year','pid'].forEach(f => {
      const el = document.getElementById('colSort_' + f + '_' + pid);
      if (el) el.textContent = f === field ? (dir === 'asc' ? ' ↑' : ' ↓') : '';
    });
  }

  async function addUuidList(colPid) {
    const ta = document.getElementById('colUuidList_' + colPid);
    if (!ta) return;
    const raw = ta.value.trim();
    if (!raw) return UI.toast('Zadejte alespoň jedno UUID', 'warn');
    const pids = raw
      .split(/[\s,;|\n]+/)
      .map(s => s.trim().replace(/^uuid:/i, ''))
      .filter(s => /^[0-9a-f-]{36}$/i.test(s))
      .map(s => 'uuid:' + s);
    if (!pids.length) return UI.toast('Nebyla nalezena žádná platná UUID', 'warn');
    try {
      await API.addToCollection(colPid, pids);
      ta.value = '';
      UI.toast(`Přidáno ${pids.length} dokumentů do sbírky`, 'success');
      openDetail(colPid);
    } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
  }

  // ── THUMBNAIL ─────────────────────────────────────────────────────────────
  // Kramerius keeps a collection's thumbnail as its IMG_THUMB image (uploaded,
  // scaled to 127 px height); the collection's "thumbnail" field is only a
  // state (thumb / content / none) the API derives from it.
  function _thumbUrl(pid) {
    const base = (window.K7Config.searchApiBase || window.K7Config.apiBase || '').replace(/\/$/, '');
    return `${base}/search/api/client/v7.0/items/${encodeURIComponent(_fullPid(pid))}/image/thumb`;
  }

  function _showThumb(pid, bust = false) {
    const img = document.getElementById('colEditThumbImg');
    const none = document.getElementById('colEditThumbNone');
    const hint = document.getElementById('colEditThumbHint');
    const picker = document.getElementById('colThumbPicker');
    picker.hidden = true; picker.innerHTML = '';
    img.hidden = true; none.hidden = false;
    hint.textContent = pid ? '' : 'Náhled půjde nastavit po vytvoření sbírky.';
    if (!pid) return;
    img.onload = () => { img.hidden = false; none.hidden = true; };
    img.onerror = () => { img.hidden = true; none.hidden = false; };
    img.src = _thumbUrl(pid) + (bust ? `?t=${Date.now()}` : '');
  }

  async function _uploadThumb(blob, name) {
    const pid = document.getElementById('colEditPid').value.trim();
    const fd = new FormData();
    fd.append('file', blob, name || 'thumb.png');
    const body = new Response(fd);
    const bytes = new Uint8Array(await body.arrayBuffer());
    await CfgApi.upload(`/search/api/admin/v7.0/collections/${_fullPid(pid)}/image/thumb`, bytes, body.headers.get('content-type'));
    document.getElementById('colEditThumb').value = 'thumb';
    _showThumb(pid, true);
    UI.toast('Náhled sbírky nastaven ✓', 'success');
  }

  /** Lists the collection's documents; clicking one uses its title image as the thumbnail. */
  async function pickThumb() {
    const pid = document.getElementById('colEditPid').value.trim();
    if (!pid) return UI.toast('Nejdřív sbírku uložte, pak jí nastavte náhled', 'warn');
    const box = document.getElementById('colThumbPicker');
    box.hidden = false;
    box.innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám zařazené dokumenty…</div>';
    try {
      const col = await API.getCollection(pid);
      const docs = await API.getCollectionItems(col);
      if (!docs.length) { box.innerHTML = '<div class="cf-help">Ve sbírce zatím nejsou žádné dokumenty.</div>'; return; }
      box.innerHTML = `<div class="col-thumb-picker-hdr"><b>Vyberte dokument</b> — jeho úvodní obrázek se nastaví jako náhled sbírky
          <button type="button" class="modal-x" style="margin-left:auto" onclick="this.closest('.col-thumb-picker').hidden=true">✕</button></div>
        <div class="col-thumb-grid">${docs.map(d => {
          const title = _str(d['title.search'] || d['root.title'] || d['dc.title'] || d.pid);
          return `<button type="button" class="col-thumb-item" data-pid="${UI.esc(d.pid)}" title="${UI.esc(title)}">
            <img src="${UI.esc(_thumbUrl(d.pid))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
            <span>${UI.esc(title)}</span></button>`;
        }).join('')}</div>`;
      box.onclick = async e => {
        const item = e.target.closest('.col-thumb-item');
        if (!item) return;
        box.querySelectorAll('.col-thumb-item').forEach(b => b.classList.toggle('on', b === item));
        try {
          const res = await fetch(_thumbUrl(item.dataset.pid));
          if (!res.ok) throw new Error(`obrázek dokumentu nelze načíst (HTTP ${res.status})`);
          await _uploadThumb(await res.blob(), 'thumb.jpg');
        } catch (err) { UI.toast('Náhled nelze nastavit: ' + err.message, 'error', 8000); }
      };
    } catch (e) {
      box.innerHTML = `<div class="cf-warn">Dokumenty nelze načíst: ${UI.esc(e.message)}</div>`;
    }
  }

  function uploadThumb() {
    if (!document.getElementById('colEditPid').value.trim()) return UI.toast('Nejdřív sbírku uložte, pak jí nastavte náhled', 'warn');
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return;
      try { await _uploadThumb(f, f.name); } catch (e) { UI.toast('Nahrání se nezdařilo: ' + e.message, 'error', 8000); }
    };
    input.click();
  }

  return { load, openDetail, openCreate, openEdit, saveEdit, deleteCol, addItem, addUuids, addSelectedItems, removeItem, addSelectedToCollection, addUuidList, sortItems, pickThumb, uploadThumb };
})();


/* ── processes.js */
/**
 * assets/js/processes.js
 * Správa procesů (dávek) — serverové filtry stav / spustil / období, skutečné stránkování
 * dle total_size z API, počty podle stavů, hledání v zobrazené stránce.
 *
 * API: GET /admin/v7.0/processes/batches?offset&limit&state&owner&from&until
 *   from  = naplánováno od (planned >=), until = dokončeno do (finished <=), formát 2026-01-01T00:00:00
 *   owners: GET /admin/v7.0/processes/owners → { owners: [{ id, name }] }
 */

var Processes = (() => {
  const STATES = [
    ['RUNNING',     'Běží',         '🔄', 'c-teal',  'b-mixed'],
    ['PLANNED',     'Naplánováno',  '⏳', 'c-gold',  'b-none'],
    ['FINISHED',    'Dokončeno',    '✅', 'c-green', 'b-pub'],
    ['WARNING',     'S varováním',  '⚠️', 'c-gold',  'b-onsite'],
    ['FAILED',      'Selhalo',      '❌', 'c-rose',  'b-dnnto'],
    ['KILLED',      'Zastaveno',    '🛑', 'c-rose',  'b-dnnto'],
    ['NOT_RUNNING', 'Nespuštěno',   '⏸', '',        'b-none'],
  ];
  const ST = Object.fromEntries(STATES.map(([code, label, icon, color, badge]) => [code, { label, icon, color, badge }]));
  const PRESETS = [['', 'Kdykoli'], ['today', 'Dnes'], ['yesterday', 'Včera'], ['7d', '7 dní'], ['30d', '30 dní'], ['custom', 'Vlastní…']];
  const LIMITS = [20, 50, 100, 200, 500];
  const STORE = 'k7_proc_filters';

  let _autoRefresh = null;
  let _batches = [];
  let _offset = 0, _total = 0, _req = 0;
  let _limit = (() => { try { return LIMITS.includes(+localStorage.getItem('k7_proc_limit')) ? +localStorage.getItem('k7_proc_limit') : 50; } catch { return 50; } })();
  let _f = (() => { try { return { state: '', owner: '', preset: '', from: '', to: '', q: '', ...JSON.parse(sessionStorage.getItem(STORE) || '{}') }; } catch { return { state: '', owner: '', preset: '', from: '', to: '', q: '' }; } })();
  let _owners = null, _ownersBase = '', _ownerStats = new Map(), _ownerSample = 0, _comboIdx = -1, _ownersError = '', _ownersLoading = null;
  const OWNER_SAMPLE = 300, OWNER_TTL = 10 * 60 * 1000;
  let _counts = {}, _countsKey = '', _countsAt = 0;

  const el = id => document.getElementById(id);
  const esc = v => UI.esc(String(v ?? ''));
  function _save() { try { sessionStorage.setItem(STORE, JSON.stringify(_f)); } catch {} }

  // ── Období → parametry API ───────────────────────────────────────────────
  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  function _range() {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const shift = n => { const d = new Date(today); d.setDate(d.getDate() + n); return ymd(d); };
    switch (_f.preset) {
      case 'today':     return { from: ymd(today), to: '' };
      case 'yesterday': return { from: shift(-1), to: shift(-1) };
      case '7d':        return { from: shift(-6), to: '' };
      case '30d':       return { from: shift(-29), to: '' };
      case 'custom':    return { from: _f.from || '', to: _f.to || '' };
      default:          return { from: '', to: '' };
    }
  }
  /** Lokální den → časový údaj serveru (Kramerius vrací/porovnává časy v UTC bez zóny). */
  function _serverTs(dateStr, endOfDay) {
    const d = new Date(dateStr + (endOfDay ? 'T23:59:59' : 'T00:00:00'));
    return Number.isFinite(+d) ? d.toISOString().slice(0, 19) : '';
  }
  function _params(extra = {}) {
    const { from, to } = _range();
    const p = { owner: _f.owner || '', state: _f.state || '' };
    if (from) p.from = _serverTs(from, false);
    // „until“ filtruje podle času DOKONČENÍ → pokud rozsah končí dnes (nebo není), neposílat,
    // jinak by zmizely běžící a naplánované dávky.
    if (to && to < ymd(new Date())) p.until = _serverTs(to, true);
    return { ...p, ...extra };
  }

  // ── Načítání ─────────────────────────────────────────────────────────────
  /**
   * Uživatelé pro filtr „Spustil“. /processes/owners vrací všechny (bez počtů), proto se
   * „nejčastější“ počítají z posledních OWNER_SAMPLE dávek. Výsledek se cachuje na 10 min.
   */
  function _loadOwners() {
    const base = window.K7Config.adminApiBase || window.K7Config.apiBase || '';
    if (_ownersBase === base && (_owners || _ownersLoading)) return _ownersLoading || Promise.resolve();
    _ownersBase = base; _owners = null; _ownersError = '';
    const cacheKey = 'k7_proc_owners|' + base;
    try {
      const cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
      if (cached && Date.now() - cached.at < OWNER_TTL && Array.isArray(cached.owners) && cached.owners.length) {
        _owners = cached.owners; _ownerStats = new Map(cached.stats); _ownerSample = cached.sample;
        _ownersRendered();
        return Promise.resolve();
      }
    } catch {}
    _ownersLoading = (async () => {
      const [ownersRes, sampleRes] = await Promise.allSettled([
        API.getProcessOwners(),
        API.getProcesses({ offset: 0, limit: OWNER_SAMPLE }),
      ]);
      if (base !== _ownersBase) return;
      const byId = new Map();
      const add = (id, name) => { id = String(id || '').trim(); if (id && !byId.has(id)) byId.set(id, { id, name: String(name || id) }); };
      if (ownersRes.status === 'fulfilled') (ownersRes.value?.owners || []).forEach(o => add(o?.id ?? o?.owner, o?.name ?? o?.owner));
      _ownerStats = new Map(); _ownerSample = 0;
      if (sampleRes.status === 'fulfilled') {
        const batches = sampleRes.value?.batches || [];
        _ownerSample = batches.length;
        batches.forEach(item => {
          const id = item.batch?.owner_id; if (!id) return;
          _ownerStats.set(String(id), (_ownerStats.get(String(id)) || 0) + 1);
          add(id, item.batch.owner_name);
        });
      }
      _owners = [...byId.values()].sort((x, y) => x.name.localeCompare(y.name, 'cs'));
      if (ownersRes.status === 'rejected' && !_owners.length) {
        _ownersError = ownersRes.reason?.message || 'neznámá chyba';
      } else {
        try { sessionStorage.setItem(cacheKey, JSON.stringify({ at: Date.now(), owners: _owners, stats: [..._ownerStats], sample: _ownerSample })); } catch {}
      }
    })().finally(() => { _ownersLoading = null; _ownersRendered(); });
    return _ownersLoading;
  }
  /** Po načtení uživatelů: aktualizuj pole a případně otevřený seznam. */
  function _ownersRendered() {
    _syncOwnerInput();
    const box = el('procOwnerList');
    if (box && !box.hidden) _openOwnerList(true);
  }

  async function _loadCounts(force) {
    const key = JSON.stringify(_params({ state: '' })) + (window.K7Config.adminApiBase || '');
    if (!force && key === _countsKey && Date.now() - _countsAt < 30000) return _renderChips();
    _countsKey = key; _countsAt = Date.now();
    const base = _params({ state: '' });
    const codes = ['', ...STATES.map(s => s[0])];
    const results = await Promise.all(codes.map(code =>
      API.getProcesses({ ...base, state: code, offset: 0, limit: 1 }).then(d => +(d?.total_size ?? 0)).catch(() => null)));
    if (key !== _countsKey) return;
    _counts = Object.fromEntries(codes.map((code, i) => [code || 'ALL', results[i]]));
    _renderChips();
  }

  /** Načte stránku (offset), filtry beze změny. */
  async function _fetchPage({ silent = false, forceCounts = false } = {}) {
    if (!Permissions.canTab('processes')) return;
    const wrap = el('procWrap'); if (!wrap) return;
    _ensureUI(wrap);
    const req = ++_req;
    if (!silent) el('procTableWrap').innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám procesy…</div>';
    _loadOwners();
    _loadCounts(forceCounts);
    try {
      const data = await API.getProcesses(_params({ offset: _offset, limit: _limit }));
      if (req !== _req) return;
      _batches = data.batches || [];
      _total = Number(data.total_size ?? data.totalSize ?? data.total ?? (_offset + _batches.length));
      if (!_batches.length && _offset > 0 && _total > 0) { _offset = Math.max(0, Math.floor((_total - 1) / _limit) * _limit); return _fetchPage({ silent }); }
      _renderTable();
      _renderPager();
    } catch (e) {
      if (req !== _req) return;
      el('procTableWrap').innerHTML = `<div style="padding:20px;color:var(--rose)">⚠ ${esc(e.message)}</div>`;
      ['procPagerTop', 'procPagerWrap'].forEach(id => { if (el(id)) el(id).innerHTML = ''; });
    }
  }
  /** Veřejné: load(offset) — bez argumentu zachová aktuální stránku. */
  function load(offset) {
    if (typeof offset === 'number') _offset = Math.max(0, offset);
    return _fetchPage({ forceCounts: true });
  }
  function refresh() { return _fetchPage({ silent: true }); }
  function goPage(page) {
    const pages = Math.max(1, Math.ceil(_total / _limit));
    const p = Math.min(Math.max(1, Math.round(+page) || 1), pages);
    _offset = (p - 1) * _limit;
    _fetchPage();
    el('procWrap')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function setLimit(n) {
    _limit = LIMITS.includes(+n) ? +n : 50;
    try { localStorage.setItem('k7_proc_limit', String(_limit)); } catch {}
    _offset = 0; _fetchPage();
  }

  // ── Filtry ───────────────────────────────────────────────────────────────
  function setFilter(key, value) {
    _f[key] = value ?? '';
    if (key === 'preset' && value === 'custom' && !_f.from) { const d = new Date(); d.setDate(d.getDate() - 6); _f.from = ymd(d); _f.to = ymd(new Date()); }
    if (key === 'from' || key === 'to') _f.preset = 'custom';
    if (_f.from && _f.to && _f.from > _f.to) { if (key === 'from') _f.to = _f.from; else _f.from = _f.to; }
    _save(); _offset = 0;
    _renderFilters();
    _fetchPage();
  }
  function search(value) { _f.q = value; _save(); _renderTable(); }
  function clearFilters() {
    _f = { state: '', owner: '', preset: '', from: '', to: '', q: '' }; _save(); _offset = 0;
    if (el('procFilterName')) el('procFilterName').value = '';
    _renderFilters(); _fetchPage();
  }
  function filter() { _offset = 0; _fetchPage(); } // zpětná kompatibilita
  function searchMore() { goPage(Math.floor(_offset / _limit) + 2); }

  // ── UI ───────────────────────────────────────────────────────────────────
  function _ensureUI(wrap) {
    if (el('procFilters')) return;
    wrap.innerHTML = `
      <div id="procChips" class="proc-chips" role="tablist" aria-label="Stav"></div>
      <div id="procFilters" class="proc-filters">
        <div class="fg"><label>Období</label><div id="procPresets" class="proc-seg"></div></div>
        <div class="fg" id="procCustom" hidden><label>Od – do</label>
          <div style="display:flex;gap:6px;align-items:center">
            <input type="date" class="input" id="procFrom" onchange="Processes.setFilter('from', this.value)">
            <span style="color:var(--mist)">–</span>
            <input type="date" class="input" id="procTo" onchange="Processes.setFilter('to', this.value)">
          </div></div>
        <div class="fg"><label>Spustil</label>
          <div class="combo" id="procOwnerCombo">
            <input type="text" class="input" id="procOwnerInput" placeholder="Všichni" autocomplete="off" spellcheck="false"
              role="combobox" aria-expanded="false" aria-controls="procOwnerList">
            <button type="button" class="combo-x" id="procOwnerClear" title="Zrušit výběr" hidden>✕</button>
            <div class="combo-list" id="procOwnerList" role="listbox" hidden></div>
          </div></div>
        <div class="fg" style="flex:1;min-width:200px"><label>Hledat na stránce</label>
          <input type="search" class="input i-full" id="procFilterName" placeholder="Název, typ, UUID, uživatel…" oninput="Processes.search(this.value)"></div>
        <button class="btn btn-ghost btn-sm" id="procClear" onclick="Processes.clearFilters()" hidden>✕ Zrušit filtry</button>
      </div>
      <div id="procPagerTop" class="pager proc-pager"></div>
      <div id="procTableWrap"></div>
      <div id="procPagerWrap" class="pager proc-pager"></div>`;
    el('procFilterName').value = _f.q || '';
    _bindOwnerCombo();
    _renderFilters(); _syncOwnerInput(); _renderChips();
  }
  function _active() { return !!(_f.state || _f.owner || _f.preset || _f.q); }
  function _renderFilters() {
    const presets = el('procPresets'); if (!presets) return;
    presets.innerHTML = PRESETS.map(([v, l]) => `<button type="button" class="${_f.preset === v ? 'on' : ''}" onclick="Processes.setFilter('preset','${v}')">${l}</button>`).join('');
    el('procCustom').hidden = _f.preset !== 'custom';
    el('procFrom').value = _f.from || ''; el('procTo').value = _f.to || '';
    el('procFrom').max = el('procTo').max = ymd(new Date());
    _syncOwnerInput();
    el('procClear').hidden = !_active();
    _renderChips();
  }
  // ── Našeptávač „Spustil“ ───────────────────────────────────────────────────
  const _norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const _ownerLabel = o => o.name && o.name !== o.id ? `${o.name} (${o.id})` : o.id;
  /** Přihlášený uživatel (login z tokenu) – nezávisle na načtení seznamu. */
  function _meId() {
    const me = window.Auth?.isAuthenticated?.() ? window.Auth.getName() : '';
    return me && me !== 'Uživatel' ? me : '';
  }
  function _syncOwnerInput() {
    const input = el('procOwnerInput'); if (!input) return;
    if (document.activeElement !== input) {
      const o = (_owners || []).find(x => x.id === _f.owner);
      input.value = !_f.owner ? '' : _f.owner === _meId() ? `Já (${_f.owner})` : o ? _ownerLabel(o) : _f.owner;
    }
    el('procOwnerClear').hidden = !_f.owner;
  }
  function _ownerItems(query) {
    const list = _owners || [];
    const q = _norm(query).trim();
    if (q) {
      const hits = list.filter(o => _norm(o.id + ' ' + o.name).includes(q))
        .sort((x, y) => (_ownerStats.get(y.id) || 0) - (_ownerStats.get(x.id) || 0) || x.name.localeCompare(y.name, 'cs'));
      return { groups: [['Nalezení uživatelé', hits.slice(0, 20)]], more: Math.max(0, hits.length - 20), total: hits.length };
    }
    const me = _meId();
    const top = [..._ownerStats.entries()].sort((x, y) => y[1] - x[1]).map(([id]) => list.find(o => o.id === id)).filter(o => o && o.id !== me).slice(0, 8);
    const groups = [];
    if (top.length) groups.push([`Nejčastější (posledních ${_ownerSample} dávek)`, top]);
    return { groups, more: Math.max(0, list.length - top.length - (list.some(o => o.id === me) ? 1 : 0)), total: list.length, hint: true };
  }
  function _openOwnerList(keepIdx) {
    const input = el('procOwnerInput'), box = el('procOwnerList'); if (!box) return;
    const typed = input.dataset.typed === '1' ? input.value : '';
    const { groups, more, total, hint } = _ownerItems(typed);
    const me = _meId();
    let idx = 0;
    const item = o => `<div class="combo-item ${o.id === _f.owner ? 'sel' : ''}" role="option" data-owner="${esc(o.id)}" data-i="${idx++}">
        <span>${esc(o.name)}${o.id === me ? ' <em>– já</em>' : ''}${o.name !== o.id ? ` <small>${esc(o.id)}</small>` : ''}</span>
        ${_ownerStats.get(o.id) ? `<span class="combo-n">${_ownerStats.get(o.id)}</span>` : ''}</div>`;
    let html = '';
    if (!typed.trim()) {
      html += `<div class="combo-item ${!_f.owner ? 'sel' : ''}" role="option" data-owner="" data-i="${idx++}"><span>Všichni</span></div>`;
      if (me) html += `<div class="combo-item ${_f.owner === me ? 'sel' : ''}" role="option" data-owner="${esc(me)}" data-i="${idx++}"><span>👤 Já <small>${esc(me)}</small></span>${_ownerStats.get(me) ? `<span class="combo-n">${_ownerStats.get(me)}</span>` : ''}</div>`;
    }
    groups.forEach(([title, items]) => { if (!items.length) return; if (title) html += `<div class="combo-group">${esc(title)}</div>`; html += items.map(item).join(''); });
    const typedId = typed.trim();
    if (typedId && !(_owners || []).some(o => o.id === typedId)) {
      html += `<div class="combo-item" role="option" data-owner="${esc(typedId)}" data-i="${idx++}"><span>Filtrovat podle loginu „${esc(typedId)}“</span></div>`;
    }
    if (_ownersError) html += `<div class="combo-empty">Seznam uživatelů se nepodařilo načíst (${esc(_ownersError)}). Login můžete napsat ručně a potvrdit Enterem.</div>`;
    else if (_owners === null) html += '<div class="combo-empty"><span class="loader" style="width:12px;height:12px;border-width:2px;display:inline-block;vertical-align:middle"></span> Načítám uživatele…</div>';
    else if (!total && typedId) html += '<div class="combo-empty">V seznamu nikdo neodpovídá.</div>';
    else if (more) html += `<div class="combo-empty">${hint ? `Pro dalších ${UI.fmtNum(more)} uživatelů začněte psát jméno nebo login…` : `…a dalších ${UI.fmtNum(more)}, upřesněte hledání.`}</div>`;
    box.innerHTML = html; box.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    if (!keepIdx) _comboIdx = -1;
    else box.querySelectorAll('.combo-item').forEach((it, i) => it.classList.toggle('act', i === _comboIdx));
  }
  function _closeOwnerList() {
    const box = el('procOwnerList'); if (box) box.hidden = true;
    const input = el('procOwnerInput'); if (input) { input.setAttribute('aria-expanded', 'false'); input.dataset.typed = ''; }
    _syncOwnerInput();
  }
  function _pickOwner(id) {
    el('procOwnerInput').dataset.typed = '';
    el('procOwnerInput').blur();
    _closeOwnerList();
    if (id !== _f.owner) setFilter('owner', id); else _syncOwnerInput();
  }
  function _bindOwnerCombo() {
    const input = el('procOwnerInput'), box = el('procOwnerList');
    if (!input || input.dataset.bound) return;
    input.dataset.bound = '1';
    input.addEventListener('focus', () => { input.select(); if (_ownersError) { _owners = null; _ownersBase = ''; } _loadOwners(); _openOwnerList(); });
    input.addEventListener('input', () => { input.dataset.typed = '1'; _openOwnerList(); });
    input.addEventListener('blur', () => setTimeout(_closeOwnerList, 150));
    input.addEventListener('keydown', e => {
      const items = [...box.querySelectorAll('.combo-item')];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); if (box.hidden) _openOwnerList();
        _comboIdx = Math.max(0, Math.min(items.length - 1, _comboIdx + (e.key === 'ArrowDown' ? 1 : -1)));
        items.forEach((it, i) => it.classList.toggle('act', i === _comboIdx));
        items[_comboIdx]?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const pick = items[_comboIdx] || (input.dataset.typed === '1' ? items.find(it => it.dataset.owner) : null);
        if (pick) _pickOwner(pick.dataset.owner);
      } else if (e.key === 'Escape') { input.blur(); }
    });
    box.addEventListener('mousedown', e => {
      const it = e.target.closest('.combo-item'); if (!it) return;
      e.preventDefault(); _pickOwner(it.dataset.owner);
    });
    el('procOwnerClear').addEventListener('click', () => _pickOwner(''));
  }
  function _renderChips() {
    const box = el('procChips'); if (!box) return;
    const n = code => { const v = _counts[code || 'ALL']; return v == null ? '' : `<span class="n">${UI.fmtNum(v)}</span>`; };
    box.innerHTML = `<button type="button" class="chip ${!_f.state ? 'on' : ''}" onclick="Processes.setFilter('state','')">Vše ${n('')}</button>` +
      STATES.filter(([code]) => code === _f.state || _counts[code] !== 0).map(([code, label, icon]) =>
        `<button type="button" class="chip ${_f.state === code ? 'on' : ''}" title="${code}" onclick="Processes.setFilter('state','${code}')">${icon} ${label} ${n(code)}</button>`).join('');
  }
  function _match(item, q) {
    const b = item.batch || {}, ps = item.processes || [];
    return [b.token, b.id, b.owner_name, b.owner_id, ...ps.flatMap(p => [p.name, p.defid, p.uuid])]
      .filter(Boolean).join(' ').toLowerCase().includes(q);
  }
  function _stateBadgeHtml(s, small) {
    const m = ST[s] || { label: s || '?', icon: '⚙', badge: 'b-none' };
    return `<span class="badge ${m.badge}" title="${esc(s)}"${small ? ' style="font-size:.65rem"' : ''}>${m.icon} ${esc(m.label)}</span>`;
  }
  function _renderTable() {
    const tw = el('procTableWrap'); if (!tw) return;
    const q = (_f.q || '').trim().toLowerCase();
    const rowsData = q ? _batches.filter(item => _match(item, q)) : _batches;
    if (!rowsData.length) {
      tw.innerHTML = `<div class="empty-box"><div class="empty-ico">⚙</div><div class="empty-txt">${
        q ? `Na této stránce nic neodpovídá „${esc(_f.q)}“.` : _active() ? 'Žádné procesy pro zvolené filtry.' : 'Žádné procesy'}</div>
        ${_active() ? '<button class="btn btn-ghost btn-sm" style="margin-top:10px" onclick="Processes.clearFilters()">✕ Zrušit filtry</button>' : ''}</div>`;
      return;
    }
    const rows = rowsData.map(item => {
      const b = item.batch || {}, ps = item.processes || [];
      const state = b.state || '?', mainP = ps[0] || {};
      const name = mainP.name || b.token || '?';
      const owner = b.owner_name || b.owner_id || '?';
      const uuid = mainP.uuid || '';
      const subRows = ps.length > 1 ? ps.map(p => `
        <tr style="background:var(--ink-3)">
          <td style="padding:6px 14px 6px 28px">${_stateBadgeHtml(p.state || '?', true)}</td>
          <td style="font-size:.82rem;color:var(--cloud);padding:6px 14px;cursor:${p.uuid ? 'pointer' : 'default'}"
              ${p.uuid ? `data-a="proc-log" data-t="${esc(p.uuid)}" data-n="${esc(p.name || '?')}"` : ''}>${esc(p.name || p.defid || '?')}</td>
          <td style="font-family:var(--mono);font-size:.72rem;color:var(--mist);padding:6px 14px">${_fmtTs(p.started)}</td>
          <td style="font-family:var(--mono);font-size:.72rem;color:var(--mist);padding:6px 14px">${_fmtTs(p.finished)}</td>
          <td></td>
          <td>${p.uuid ? `<button data-requires="a_process_read|a_process_edit" class="btn btn-ghost btn-sm btn-icon" data-a="proc-log" data-t="${esc(p.uuid)}" data-n="${esc(p.name || '?')}" title="Log">📋</button>` : ''}</td>
        </tr>`).join('') : '';
      const ownerCell = b.owner_id && b.owner_id !== _f.owner
        ? `<a href="#" class="proc-owner" title="Zobrazit jen procesy uživatele ${esc(owner)}" onclick="event.preventDefault();Processes.setFilter('owner', ${esc(JSON.stringify(String(b.owner_id)))})">${esc(owner)}</a>`
        : esc(owner);
      return `<tr>
        <td>${_stateBadgeHtml(state)}</td>
        <td>
          <div data-requires="a_process_read|a_process_edit" style="font-weight:600;color:var(--white);font-size:.88rem;cursor:${uuid ? 'pointer' : 'default'}"
               ${uuid ? `data-a="proc-log" data-t="${esc(uuid)}" data-n="${esc(name)}"` : ''}>${esc(name)}</div>
          ${ps.length > 1 ? `<div style="font-size:.72rem;color:var(--mist)">${ps.length} dílčích procesů</div>` : ''}
        </td>
        <td style="font-family:var(--mono);font-size:.78rem;color:var(--mist);white-space:nowrap" title="Naplánováno: ${esc(_fmtTs(b.planned))}">${_fmtTs(b.started || b.planned)}</td>
        <td style="font-family:var(--mono);font-size:.78rem;color:var(--mist);white-space:nowrap">${_fmtTs(b.finished)}</td>
        <td style="color:var(--mist);font-size:.82rem">${ownerCell}</td>
        <td style="white-space:nowrap">
          ${state === 'RUNNING' || state === 'PLANNED'
            ? `<button data-requires="a_process_edit|a_owner_process_edit" class="btn btn-danger btn-sm btn-icon" data-a="proc-kill" data-process-owner="${esc(String(owner))}" data-t="${esc(String(b.id))}" title="Zastavit">⏹</button>` : ''}
          ${uuid ? `<button data-requires="a_process_read|a_process_edit" class="btn btn-ghost btn-sm btn-icon" data-a="proc-log" data-t="${esc(uuid)}" data-n="${esc(name)}" title="Log">📋</button>` : ''}
        </td>
      </tr>${subRows}`;
    }).join('');
    tw.innerHTML = `
      ${q ? `<div class="cf-help proc-note">Na stránce odpovídá ${rowsData.length} z ${_batches.length} dávek. Hledání prochází jen zobrazenou stránku – pro víc zužte filtry nebo zvyšte počet na stránku.</div>` : ''}
      <div style="overflow-x:auto">
        <table class="dt">
          <thead><tr>
            <th style="width:140px">Stav</th>
            <th>Název procesu</th>
            <th style="width:130px">Spuštěn</th>
            <th style="width:130px">Dokončen</th>
            <th style="width:160px">Spustil</th>
            <th style="width:70px">Akce</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }
  function _renderPager() {
    const pages = Math.max(1, Math.ceil(_total / _limit));
    const cur = Math.floor(_offset / _limit) + 1;
    const from = _total ? _offset + 1 : 0, to = Math.min(_offset + _batches.length, _total);
    const btn = (p, label, title, dis) => `<span class="pg ${dis ? 'off' : ''}" title="${title}" onclick="Processes.goPage(${p})">${label}</span>`;
    let nums = '';
    if (pages > 1) {
      const set = new Set([1, pages, cur - 1, cur, cur + 1].filter(p => p >= 1 && p <= pages));
      if (cur <= 3) [2, 3, 4].forEach(p => p <= pages && set.add(p));
      if (cur >= pages - 2) [pages - 1, pages - 2, pages - 3].forEach(p => p >= 1 && set.add(p));
      let prev = 0;
      [...set].sort((a, b) => a - b).forEach(p => {
        if (p - prev > 1) nums += '<span class="pg-inf">…</span>';
        nums += `<span class="pg ${p === cur ? 'on' : ''}" onclick="Processes.goPage(${p})">${p}</span>`;
        prev = p;
      });
    }
    const html = `
      <span class="pg-inf">${_total ? `${UI.fmtNum(from)}–${UI.fmtNum(to)} z <b>${UI.fmtNum(_total)}</b> dávek` : 'Žádné dávky'}</span>
      ${pages > 1 ? `${btn(1, '«', 'První stránka', cur === 1)}${btn(cur - 1, '‹', 'Předchozí', cur === 1)}${nums}${btn(cur + 1, '›', 'Další', cur === pages)}${btn(pages, '»', 'Poslední stránka', cur === pages)}
        <span class="pg-inf">Strana <input type="number" class="input proc-page-input" min="1" max="${pages}" value="${cur}"
          onkeydown="if(event.key==='Enter')Processes.goPage(this.value)" onchange="Processes.goPage(this.value)"> z ${UI.fmtNum(pages)}</span>` : ''}
      <select class="input proc-limit" title="Počet na stránku" onchange="Processes.setLimit(+this.value)">
        ${LIMITS.map(n => `<option value="${n}" ${n === _limit ? 'selected' : ''}>${n} / stránku</option>`).join('')}
      </select>`;
    ['procPagerTop', 'procPagerWrap'].forEach(id => { if (el(id)) el(id).innerHTML = html; });
  }

  /** Stav procesu podle UUID z načtené stránky (dílčí proces, jinak stav dávky). */
  function _processState(uuid) {
    for (const item of _batches) {
      const p = (item.processes || []).find(x => x.uuid === uuid);
      if (p) return p.state || item.batch?.state || '';
    }
    return '';
  }
  let _logReq = 0;
  async function showLog(processUuid, processName, err = false) {
    const req = ++_logReq;
    const body = document.getElementById('procLogBody');
    document.getElementById('procLogTtl').textContent = processName || processUuid;
    document.getElementById('procLogSub').textContent = processUuid;
    const uuidJs = UI.esc(String(processUuid).replace(/'/g, "\\'"));
    const nameJs = UI.esc(String(processName || '').replace(/'/g, "\\'"));
    const tabs = `<div style="display:flex;gap:6px;margin-bottom:10px">
        <button class="btn btn-sm ${err ? 'btn-ghost' : 'btn-primary'}" onclick="Processes.showLog('${uuidJs}','${nameJs}',false)">Výstup (out)</button>
        <button class="btn btn-sm ${err ? 'btn-primary' : 'btn-ghost'}" onclick="Processes.showLog('${uuidJs}','${nameJs}',true)">Chyby (err)</button>
        <button class="btn btn-ghost btn-sm" style="margin-left:auto" onclick="Processes.showLog('${uuidJs}','${nameJs}',${err})">↻ Obnovit</button>
      </div>`;
    UI.openModal('procLogBg');
    // Naplánovaný / nespuštěný proces ještě nemá worker ani log → API by vrátilo HTTP 500 (I/O error).
    const state = _processState(processUuid);
    if (state === 'PLANNED' || state === 'NOT_RUNNING') {
      body.innerHTML = tabs + `<p style="color:var(--mist)">${ST[state].icon} Proces je ve stavu <b>${ST[state].label.toLowerCase()}</b> – zatím neběžel, takže log ještě neexistuje. Zobrazí se, jakmile proces začne běžet.</p>`;
      return;
    }
    body.innerHTML = tabs + '<div class="inline-loader"><div class="loader"></div> Načítám log…</div>';
    try {
      const log = await API.getProcessLog(processUuid, err);
      if (req !== _logReq) return;
      const info = log.truncated
        ? `<p class="cf-help" style="margin:0 0 8px">Log má ${UI.fmtNum(Math.round(log.total / 1024))} kB, zobrazen je jeho konec (posledních 256 kB).</p>` : '';
      body.innerHTML = tabs + (log.text.trim()
        ? `${info}<pre id="procLogPre" style="font-family:var(--mono);font-size:.75rem;line-height:1.6;color:var(--cloud);
              background:var(--ink-3);padding:16px;border-radius:var(--r);overflow-x:auto;
              white-space:pre-wrap;word-break:break-all;max-height:60vh;overflow-y:auto;
              border:1px solid var(--border)">${UI.esc(log.text)}</pre>`
        : `<p style="color:var(--mist)">${err ? 'Chybový výstup je prázdný.' : 'Log je prázdný.'}</p>`);
      const pre = document.getElementById('procLogPre');
      if (pre) pre.scrollTop = pre.scrollHeight; // konec logu je nejzajímavější
    } catch (e) {
      if (req !== _logReq) return;
      const missing = /HTTP 404/.test(e.message) || /I\/O error while calling/i.test(e.message);
      body.innerHTML = tabs + (missing
        ? `<p style="color:var(--mist)">Log není k dispozici – proces možná ještě neběžel, log byl smazán, nebo worker, na kterém proces běžel, není dostupný.</p>
           <details style="margin-top:8px"><summary class="cf-help" style="cursor:pointer">Technický detail</summary><pre class="cf-help" style="white-space:pre-wrap;word-break:break-all">${UI.esc(e.message)}</pre></details>`
        : `<p style="color:var(--rose)">⚠ ${UI.esc(e.message)}</p>`);
    }
  }

  async function kill(id) {
    UI.confirm('Zastavit proces?', `Zastavit batch #${id}?`, async () => {
      try {
        await API.killProcess(id);
        UI.toast('Proces zastavován…', 'info');
        setTimeout(() => _fetchPage({ silent: true, forceCounts: true }), 1500);
      } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
    }, '⏹ Zastavit');
  }

  function toggleAutoRefresh() {
    const btn = el('btnAutoRefresh');
    if (_autoRefresh) {
      clearInterval(_autoRefresh); _autoRefresh = null;
      if (btn) { btn.textContent = '▶ Auto-refresh (10s)'; btn.classList.remove('btn-primary'); btn.classList.add('btn-ghost'); }
      UI.toast('Auto-refresh pozastaven', 'info');
    } else {
      _autoRefresh = setInterval(() => { if (el('panel-processes')?.classList.contains('active') && !document.hidden) refresh(); }, 10000);
      if (btn) { btn.textContent = '⏸ Pozastavit (10s)'; btn.classList.remove('btn-ghost'); btn.classList.add('btn-primary'); }
      UI.toast('Auto-refresh spuštěn (10s) – zůstává na aktuální stránce', 'info');
    }
  }
  function startAutoRefresh() { if (!_autoRefresh) toggleAutoRefresh(); }
  function stopAutoRefresh()  { if (_autoRefresh)  toggleAutoRefresh(); }

  function _fmtTs(ts) {
    if (!ts) return '–';
    try { return new Date(ts).toLocaleString('cs', { dateStyle:'short', timeStyle:'short' }); }
    catch { return String(ts).slice(0, 16); }
  }

  return { load, refresh, filter, setFilter, search, clearFilters, goPage, kill, showLog, toggleAutoRefresh, startAutoRefresh, stopAutoRefresh, setLimit, searchMore };
})();


/* ── ip-activity.js */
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


/* ── stats.js */
/**
 * assets/js/stats.js
 * Statistiky — grafy + souhrny, s přepínačem stránky vs čísla
 */

var Stats = (() => {
  let _chart = null;
  let _currentPeriod = 'day';
  let _currentModel  = null; // null=vše, 'page'=stránky, 'periodicalitem'=čísla

  async function load() {
    _loadSummary();
    _loadTimeline(_currentPeriod, _currentModel);
  }

  // ── Souhrn ────────────────────────────────────────────────────────────────
  async function _loadSummary() {
    const container = document.getElementById('statsSummary');
    if (container) container.innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám…</div>';

    try {
      const data    = await API.getStatsFacets();
      const facets  = data.facet_counts?.facet_fields || {};
      const models  = _parseFacet(facets['model'] || []);
      const licenses= _parseFacet(facets['licenses'] || []);
      const total   = data.response?.numFound || 0;

      const MODEL_MAP = {
        monograph:'Monografie', periodical:'Periodika', map:'Mapy',
        sheetmusic:'Hudebniny', graphic:'Grafika', archive:'Archiv',
        manuscript:'Rukopisy', soundrecording:'Zvukové záznamy',
        monographunit:'Monografie (díl)', collection:'Sbírky',
      };
      const LIC_MAP = {
        public:'Veřejné', dnnto:'DNNT Online', dnnt:'DNNT',
        onsite:'DNNT Terminál', 'dnnto,onsite':'DNNT Online+Terminál',
      };

      document.getElementById('statsTotalCount').textContent = UI.fmtNum(total);

      // Stat cards — hlavní modely
      if (container) {
        const mainM = ['monograph','periodical','map','sheetmusic'];
        container.innerHTML = mainM.map(m => `
          <div class="stat-card">
            <div class="stat-lbl">${UI.modelIcon(m)} ${MODEL_MAP[m] || m}</div>
            <div class="stat-val c-blue">${UI.fmtNum(models[m] || 0)}</div>
          </div>`).join('');
      }

      _renderBarList('statsModelList', models, MODEL_MAP, 'var(--blue)');
      _renderBarList('statsLicList',   licenses, LIC_MAP,  'var(--teal)');

    } catch (e) {
      if (container) container.innerHTML = `<p style="color:var(--rose)">⚠ ${UI.esc(e.message)}</p>`;
    }
  }

  function _renderBarList(id, data, labelMap, color) {
    const el = document.getElementById(id);
    if (!el) return;
    const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
    const max = entries[0]?.[1] || 1;
    el.innerHTML = entries.map(([key, val]) => {
      const lbl = labelMap[key] || key;
      const pct = Math.round((val / max) * 100);
      return `<div class="srow2">
        <div class="srow2-lbl">${UI.esc(lbl)}</div>
        <div class="srow2-bw"><div class="srow2-b" style="width:${pct}%;background:${color}"></div></div>
        <div class="srow2-val">${UI.fmtNum(val)}</div>
      </div>`;
    }).join('') || '<p style="color:var(--mist);font-size:.85rem;padding:8px">Žádná data</p>';
  }

  // ── Timeline ──────────────────────────────────────────────────────────────
  async function _loadTimeline(period, model) {
    const wrap = document.getElementById('timelineWrap');
    if (!wrap) return;
    wrap.innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám časovou osu…</div>';

    const GAP_MAP  = { day: '+1DAY', month: '+1MONTH', year: '+1YEAR' };
    const DAYS_MAP = { day: 30, month: 365, year: 1825 };
    const gap  = GAP_MAP[period]  || '+1DAY';
    const days = DAYS_MAP[period] || 30;

    try {
      const data   = await API.getTimeline(gap, days, model);
      const ranges = data.facet_counts?.facet_ranges?.created || {};
      const counts = ranges.counts || [];

      const labels = [], vals = [];
      for (let i = 0; i < counts.length; i += 2) {
        labels.push(_fmtLabel(counts[i], period));
        vals.push(Number(counts[i + 1]) || 0);
      }
      _drawChart(wrap, labels, vals);
    } catch (e) {
      wrap.innerHTML = `<p style="color:var(--rose)">⚠ ${UI.esc(e.message)}</p>`;
    }
  }

  function _drawChart(wrap, labels, vals) {
    wrap.innerHTML = '<canvas id="timelineCanvas" style="max-height:290px"></canvas>';
    const ctx = document.getElementById('timelineCanvas').getContext('2d');
    if (_chart) { _chart.destroy(); _chart = null; }

    const grad = ctx.createLinearGradient(0, 0, 0, 280);
    grad.addColorStop(0, 'rgba(34,211,200,0.38)');
    grad.addColorStop(1, 'rgba(34,211,200,0.02)');

    _chart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [{ label: 'Přidáno', data: vals, backgroundColor: grad, borderColor: 'rgba(34,211,200,0.85)', borderWidth: 1, borderRadius: 4 }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(25,32,53,0.98)',
            borderColor: 'rgba(255,255,255,0.15)', borderWidth: 1,
            titleColor: '#f2f5ff', bodyColor: '#c0ccdf',
            callbacks: { label: ctx => `${UI.fmtNum(ctx.parsed.y)} dokumentů` },
          },
        },
        scales: {
          x: { ticks: { color: '#7888a8', font: { size: 11 }, maxRotation: 45 }, grid: { color: 'rgba(255,255,255,0.04)' } },
          y: { ticks: { color: '#7888a8', font: { size: 11 }, callback: v => UI.fmtNum(v) }, grid: { color: 'rgba(255,255,255,0.04)' } },
        },
      },
    });
  }

  function _fmtLabel(iso, period) {
    if (!iso) return '?';
    const d = new Date(iso);
    if (period === 'year')  return d.getFullYear();
    if (period === 'month') return `${d.getMonth()+1}/${d.getFullYear()}`;
    return `${d.getDate()}.${d.getMonth()+1}.`;
  }

  // ── Statistiky zobrazení ──────────────────────────────────────────────────
  async function loadViews() {
    const container = document.getElementById('statsViewsContent');
    if (!container) return;

    const fromDate = document.getElementById('statsViewsFrom')?.value;
    const toDate   = document.getElementById('statsViewsTo')?.value;
    const fromISO  = fromDate ? fromDate + 'T00:00:00.000Z' : null;
    const toISO    = toDate   ? toDate   + 'T23:59:59.999Z' : null;

    container.innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám statistiky zobrazení…</div>';

    try {
      const data   = await API.getViewStats(fromISO, toISO);
      const total  = data.response?.numFound || 0;
      const facets = data.facet_counts?.facet_fields || {};

      const MODEL_LABELS = {
        pids_monograph:  '📘 Monografie',
        pids_periodical: '📰 Periodika',
        pids_sheetmusic: '🎼 Hudebniny',
        pids_graphic:    '🖼 Grafika',
        pids_map:        '🗺 Mapy',
        pids_collection: '📁 Sbírky',
      };

      // Celkový počet zobrazení
      let totalViews = 0;
      Object.values(facets).forEach(arr => {
        for (let i = 1; i < arr.length; i += 2) totalViews += arr[i];
      });

      const sections = Object.entries(MODEL_LABELS).map(([field, label]) => {
        const pairs = facets[field] || [];
        if (!pairs.length) return '';
        const items = [];
        for (let i = 0; i < pairs.length; i += 2) {
          items.push({ pid: pairs[i], count: pairs[i+1] });
        }
        const maxCount = items[0]?.count || 1;
        const rows = items.slice(0, 20).map(item => {
          const pct  = Math.round((item.count / maxCount) * 100);
          const pubBase = window.K7Config.publicBase;
          return `<div style="display:flex;align-items:center;gap:10px;padding:5px 0;border-bottom:1px solid var(--border)">
            <div style="flex:1;min-width:0">
              <div style="font-family:var(--mono);font-size:.72rem;color:var(--mist);
                overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer"
                data-a="detail" data-p="${UI.esc(item.pid)}">${item.pid}</div>
              <div style="height:4px;background:var(--ink-4);border-radius:2px;margin-top:3px">
                <div style="height:4px;background:var(--teal);border-radius:2px;width:${pct}%"></div>
              </div>
            </div>
            <div style="font-weight:700;color:var(--white);font-size:.88rem;min-width:40px;text-align:right">${item.count}</div>
            <a href="${pubBase}/uuid/${item.pid}" target="_blank"
              style="color:var(--teal);font-size:.72rem;flex-shrink:0" title="Otevřít v Krameriovi">↗</a>
          </div>`;
        }).join('');

        return `<div style="margin-bottom:20px">
          <div style="font-weight:700;font-size:.9rem;color:var(--white);margin-bottom:8px">
            ${label} <span style="color:var(--mist);font-weight:400;font-size:.8rem">(${items.length} dokumentů)</span>
          </div>
          ${rows}
          ${items.length > 20 ? `<div style="color:var(--mist);font-size:.78rem;padding:6px 0">…a dalších ${items.length - 20}</div>` : ''}
        </div>`;
      }).filter(Boolean).join('');

      container.innerHTML = `
        <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:18px">
          <div class="stat-card" style="min-width:160px">
            <div class="stat-lbl">Celkem dotazů</div>
            <div class="stat-val c-teal">${UI.fmtNum(total)}</div>
          </div>
          <div class="stat-card" style="min-width:160px">
            <div class="stat-lbl">Celkem zobrazení</div>
            <div class="stat-val c-blue">${UI.fmtNum(totalViews)}</div>
          </div>
        </div>
        ${sections || '<p style="color:var(--mist)">Žádná data pro zvolené období</p>'}
        ${_renderAuthorsView(facets['authors'] || [])}`;

    } catch (e) {
      container.innerHTML = `<p style="color:var(--rose)">⚠ ${UI.esc(e.message)}</p>`;
    }
  }

  function _renderAuthorsView(arr) {
    if (!arr.length) return '';
    const items = [];
    for (let i = 0; i < arr.length; i += 2) items.push({ name: arr[i], count: arr[i+1] });
    const maxCount = items[0]?.count || 1;
    const rows = items.slice(0, 30).map(item => {
      const pct = Math.round((item.count / maxCount) * 100);
      return `<div style="display:flex;align-items:center;gap:10px;padding:5px 0;border-bottom:1px solid var(--border)">
        <div style="flex:1;min-width:0">
          <div style="font-size:.85rem;color:var(--white);cursor:pointer"
            data-a="author" data-n="${UI.esc(item.name)}">${UI.esc(item.name)}</div>
          <div style="height:4px;background:var(--ink-4);border-radius:2px;margin-top:3px">
            <div style="height:4px;background:var(--purple);border-radius:2px;width:${pct}%"></div>
          </div>
        </div>
        <div style="font-weight:700;color:var(--white);font-size:.88rem;min-width:40px;text-align:right">${item.count}</div>
      </div>`;
    }).join('');
    return `<div style="margin-top:20px">
      <div style="font-weight:700;font-size:.9rem;color:var(--white);margin-bottom:8px">
        👤 Nejčastěji zobrazovaní autoři
        <span style="color:var(--mist);font-weight:400;font-size:.8rem">(${items.length} autorů)</span>
      </div>
      ${rows}
      ${items.length > 30 ? `<div style="color:var(--mist);font-size:.78rem;padding:6px 0">…a dalších ${items.length - 30}</div>` : ''}
    </div>`;
  }

  function _parseFacet(arr) {
    const out = {};
    for (let i = 0; i < arr.length; i += 2) out[arr[i]] = arr[i + 1];
    return out;
  }

  // ── PUBLIC API ────────────────────────────────────────────────────────────
  function setPeriod(period) {
    _currentPeriod = period;
    document.querySelectorAll('#timelinePeriodBtns .btn').forEach(b => {
      b.className = b.dataset.period === period ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm';
    });
    _loadTimeline(_currentPeriod, _currentModel);
  }

  function setModel(model) {
    _currentModel = model || null;
    document.querySelectorAll('#timelineModelBtns .btn').forEach(b => {
      const val = b.dataset.model || null;
      b.className = val === _currentModel ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm';
    });
    _loadTimeline(_currentPeriod, _currentModel);
  }

  async function loadGA() {
    const from      = document.getElementById('gaFrom')?.value;
    const to        = document.getElementById('gaTo')?.value;
    const license   = document.getElementById('gaLicense')?.value;
    const gap       = document.getElementById('gaGranularity')?.value || '+1DAY';
    const fromISO   = from ? from + 'T00:00:00Z' : null;
    const toISO     = to   ? to   + 'T23:59:59Z' : null;
    const days      = _daysDiff(from, to) || 30;

    // Naplň licence select
    const gaLicSel = document.getElementById('gaLicense');
    const srcSel = document.getElementById('abLicenseSelect');
    if (gaLicSel && srcSel && gaLicSel.options.length <= 1) {
      [...srcSel.options].forEach(o => { if (o.value) gaLicSel.add(new Option(o.text, o.value)); });
    }

    // Highlight aktivní zkratku
    ['1d','7d','30d','90d','365d'].forEach(v => {
      const btn = document.getElementById('gaQuick_' + v);
      if (btn) btn.classList.remove('btn-primary');
      if (btn) btn.classList.add('btn-ghost');
    });

    const spinner = document.getElementById('gaLoadingSpinner');
    if (spinner) spinner.style.display = 'block';

    try {
      const [userData, indexTimeline, viewData] = await Promise.all([
        API.getUserActivity(fromISO, toISO, license).catch(() => null),
        API.getTimeline(gap, days, null),
        API.getViewStats(fromISO, toISO).catch(() => null),
      ]);

      // KPI — uživatelé
      const facetArr  = userData?.facet_counts?.facet_fields?.user || [];
      const userCount = facetArr.length / 2;
      const totalReq  = userData?.response?.numFound || 0;
      document.getElementById('gaTotal').textContent = UI.fmtNum(totalReq);
      document.getElementById('gaUsers').textContent = UI.fmtNum(userCount);

      // Timeline z indexu (přídavky dokumentů)
      const rangeCounts = indexTimeline.facet_counts?.facet_ranges?.created?.counts || [];
      const entries = [];
      for (let i = 0; i < rangeCounts.length; i += 2) {
        const label = _formatDateLabel(rangeCounts[i], gap);
        entries.push({ date: rangeCounts[i], label, val: rangeCounts[i+1] });
      }
      const maxVal = Math.max(...entries.map(e => e.val), 1);
      const sumVal = entries.reduce((s, e) => s + e.val, 0);
      const avgVal = entries.length ? Math.round(sumVal / entries.length) : 0;

      // Top perioda
      const top = entries.reduce((a, b) => b.val > a.val ? b : a, { label: '–', val: 0 });
      document.getElementById('gaTopDay').textContent = top.label !== '–' ? `${top.label} (${UI.fmtNum(top.val)})` : '–';
      document.getElementById('gaAvg').textContent = UI.fmtNum(avgVal);

      // Chart label
      const gapLabels = { '+1HOUR': 'Hodiny', '+1DAY': 'Dny', '+7DAYS': 'Týdny', '+1MONTH': 'Měsíce' };
      document.getElementById('gaChartLabel').textContent = `Nově přidané dokumenty — ${gapLabels[gap] || gap}`;
      document.getElementById('gaChartRange').textContent = `${from} → ${to}`;

      // Render bar chart
      const wrap = document.getElementById('gaTimelineWrap');
      if (wrap) {
        if (!entries.length) {
          wrap.innerHTML = '<p style="color:var(--mist);font-size:.85rem;text-align:center;width:100%;align-self:center">Žádná data</p>';
        } else {
          wrap.innerHTML = entries.map(e => {
            const pct  = Math.round((e.val / maxVal) * 100);
            const clr  = e.val === top.val ? 'var(--gold)' : 'var(--teal)';
            return `<div style="flex:1;min-width:2px;background:${clr};opacity:.75;
              border-radius:3px 3px 0 0;height:${Math.max(pct,1)}%;cursor:default;
              transition:height .3s,opacity .15s;position:relative"
              title="${e.label}: ${UI.fmtNum(e.val)}"
              onmouseover="this.style.opacity=1;this.setAttribute('data-tip',1)"
              onmouseout="this.style.opacity=.75"></div>`;
          }).join('');
        }
      }

      // X-axis labels (zobraz jen prvních, prostředních a poslední)
      const xlWrap = document.getElementById('gaXLabels');
      if (xlWrap && entries.length) {
        const show = new Set([0, Math.floor(entries.length/2), entries.length-1]);
        xlWrap.innerHTML = entries.map((e,i) =>
          `<span style="flex:1;text-align:center;font-size:.62rem;color:var(--mist);
            white-space:nowrap;overflow:hidden;opacity:${show.has(i)?1:0}">${e.label}</span>`
        ).join('');
      }

    } catch (e) {
      UI.toast('Chyba GA: ' + e.message, 'error');
    } finally {
      if (spinner) spinner.style.display = 'none';
    }
  }

  function gaQuick(range) {
    const map = { '1d': 1, '7d': 7, '30d': 30, '90d': 90, '365d': 365 };
    const days = map[range] || 30;
    const to   = new Date();
    const from = new Date(to - days * 86400000);
    const fmt  = d => d.toISOString().slice(0, 10);
    const el = document.getElementById;
    const f = document.getElementById('gaFrom');
    const t = document.getElementById('gaTo');
    if (f) f.value = fmt(from);
    if (t) t.value = fmt(to);

    // Vhodná granularita
    const gapSel = document.getElementById('gaGranularity');
    if (gapSel) {
      if (days <= 1)   gapSel.value = '+1HOUR';
      else if (days <= 2)   gapSel.value = '+1HOUR';
      else if (days <= 90)  gapSel.value = '+1DAY';
      else if (days <= 365) gapSel.value = '+7DAYS';
      else             gapSel.value = '+1MONTH';
    }

    // Highlight tlačítko
    ['1d','7d','30d','90d','365d'].forEach(v => {
      const btn = document.getElementById('gaQuick_' + v);
      if (btn) { btn.className = v === range ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'; }
    });

    loadGA();
  }

  function _formatDateLabel(iso, gap) {
    if (!iso) return '';
    const d = new Date(iso);
    if (gap === '+1HOUR')  return d.toLocaleString('cs', { month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit' });
    if (gap === '+1MONTH') return d.toLocaleString('cs', { year:'numeric', month:'short' });
    if (gap === '+7DAYS')  return d.toLocaleDateString('cs', { month:'numeric', day:'numeric' });
    return d.toLocaleDateString('cs', { month:'numeric', day:'numeric' });
  }

  function _daysDiff(from, to) {
    if (!from || !to) return 30;
    return Math.max(1, Math.round((new Date(to) - new Date(from)) / 86400000));
  }

  return { load, setPeriod, setModel, loadViews, loadGA, gaQuick };
})();


/* ── app.js */
/**
 * assets/js/app.js
 * Hlavní inicializace aplikace
 */

document.addEventListener('DOMContentLoaded', async () => {
  // 1. Init UI helpers
  UI.init();

  // 2. Load Kramerius instances into select
  await Instances.init();
  _updateReadonlyMode();

  // 3. Keycloak auth
  await Auth.init();
  _updateReadonlyMode();

  // 4. Načti dostupné licence z API
  _loadLicenses();

  // 5. Aktivuj záložku podle URL (nebo výchozí 'main'/'documents')
  setViewMode('main');
  const requestedTab = _tabFromUrl();
  const initialTab = Permissions.canTab(requestedTab) ? requestedTab : 'documents';
  UI.switchTab(initialTab);
  _updateUrl(initialTab, false);

  // 6. Načti data pro aktivní záložku
  if (initialTab === 'documents') {
    Docs.load();
  } else {
    _loadTabData(initialTab);
  }

  // 7. Načti sbírky a kurátorské seznamy hned při startu (naplní selecty v action baru)
  if (Permissions.canTab('collections')) Collections.load();
  if (Permissions.canTab('curated')) Curated.load();
  if (Permissions.has('a_admin_read')) window.HomeList?.refreshSelect();

  // 8. State → Action bar sync
  State.on('selection', () => Table.syncSelectionUI());
});

// ── LICENCE ────────────────────────────────────────────────────────────────
// Exportováno jako window._loadLicenses aby ji mohly volat i instances.js
async function _loadLicenses() {
  try {
    const data = await API.getLicenses();
    const lics = Array.isArray(data) ? data : (data.licenses || data.items || []);
    State.set('licenses', lics);
    // Naplnit všechny select boxy
    ['filterLicense', 'abLicenseSelect', 'opLicValue'].forEach(id => {
      UI.populateLicenseSelect(id, lics, id === 'filterLicense');
    });
  } catch (e) {
    // Fallback na pevná data
    const fallback = ['public','dnnto','onsite','dnnto,onsite'].map(v => ({ name: v }));
    ['filterLicense', 'abLicenseSelect', 'opLicValue'].forEach(id => {
      UI.populateLicenseSelect(id, fallback, id === 'filterLicense');
    });
  }
}

// ── VIEW MODE ────────────────────────────────────────────────────────────
function setViewMode(mode) {
  State.set('viewMode', mode);
  document.querySelectorAll('.vm-btn').forEach(b =>
    b.classList.toggle('btn-primary', b.dataset.vm === mode)
  );
  document.querySelectorAll('.vm-btn').forEach(b =>
    b.classList.toggle('btn-ghost', b.dataset.vm !== mode)
  );
  // Skrýt/zobrazit filtr Typ (smysluplný jen pro 'main')
  const typeGroup = document.getElementById('typeFilterGroup');
  if (typeGroup) typeGroup.style.display = mode === 'main' ? '' : 'none';
  State.set('page', 0);
  Docs.load();
}

// ── READ-ONLY MODE ───────────────────────────────────────────────────────
function _updateReadonlyMode() {
  const allowed = Permissions.has('a_index|a_process_edit|a_delete|a_set_accessibility|a_collections_edit|a_admin_read|a_rights_edit|a_roles_edit');
  document.body.classList.toggle('readonly', !allowed);

  // Badge v headeru
  const badge = document.getElementById('readonlyBadge');
  if (badge) {
    badge.style.display = allowed ? 'none' : 'inline-flex';
    if (!allowed) {
      const cur = Instances.getCurrent();
      badge.title = cur ? `Dostupné funkce ${cur.name} se řídí vašimi oprávněními v Krameriu.` : '';
    }
  }

  // Přerenderuj tabulku aby se zobrazily/schoval reindex button v řádcích
  const docs = State.get('docs');
  if (docs && docs.length) Table.render(docs);
}

// ── URL ROUTING ───────────────────────────────────────────────────────────
const TAB_SLUGS = {
  documents:   'dokumenty',
  analyzer:    'analyzator',
  operations:  'operace',
  collections: 'sbirky',
  curated:     'seznamy',
  processes:   'procesy',
  activity:    'aktivita',
  stats:       'statistiky',
  ips:         'ip-adresy',
  config:      'konfigurace',
};
const SLUG_TO_TAB = Object.fromEntries(Object.entries(TAB_SLUGS).map(([k, v]) => [v, k]));

function _appBasePath() {
  // Cesta k aplikaci bez posledního segmentu (index.php nebo slugu)
  const path = window.location.pathname;
  // Najdi /k7_v2/ nebo podobnou base — odstraň poslední segment pokud je to slug nebo index.php
  const lastSlug = path.split('/').filter(Boolean).pop();
  if (lastSlug && (SLUG_TO_TAB[lastSlug] || lastSlug === 'index.php')) {
    return path.slice(0, path.lastIndexOf('/' + lastSlug)) + '/';
  }
  return path.endsWith('/') ? path : path + '/';
}

function _tabFromUrl() {
  const path = window.location.pathname;
  const slug = path.split('/').filter(Boolean).pop();
  return SLUG_TO_TAB[slug] || 'documents';
}

function _updateUrl(name, push = true) {
  const slug = TAB_SLUGS[name];
  if (!slug) return;
  const newPath = _appBasePath() + slug;
  if (window.location.pathname === newPath) return;
  if (push) history.pushState({ tab: name }, '', newPath);
  else history.replaceState({ tab: name }, '', newPath);
}

window.addEventListener('popstate', e => {
  const tab = e.state?.tab || _tabFromUrl();
  UI.switchTab(tab);
  _loadTabData(tab);
});

function _loadTabData(name) {
  if (!Permissions.canTab(name)) return;
  if (name === 'processes') Processes.load();
  if (name === 'stats')       Stats.load();
  if (name === 'ips')         IPActivity.init();
  if (name === 'collections') Collections.load();
  if (name === 'curated')     Curated.load();
  if (name === 'activity')    Activity.load();
  if (name === 'config')      Config.load();
}

// ── TAB SWITCH ────────────────────────────────────────────────────────────
function switchTab(name) {
  if (!Permissions.canTab(name)) return Permissions.deny();
  UI.switchTab(name);
  _updateUrl(name);
  _loadTabData(name);
}

// ── RYCHLÉ ZKRATKY ────────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  // Ctrl+F → focus search (jen na záložce Dokumenty)
  if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
    const docsPanel = document.getElementById('panel-documents');
    const isDocsActive = docsPanel?.classList.contains('active');
    if (isDocsActive) {
      const el = document.getElementById('filterTitle');
      if (el) { e.preventDefault(); el.focus(); el.select(); }
    }
    // Na ostatních záložkách nechej prohlížeč otevřít nativní CTRL+F
  }
  // Ctrl+A → select all (jen na záložce Dokumenty)
  if ((e.ctrlKey || e.metaKey) && e.key === 'a' && document.activeElement.tagName !== 'INPUT') {
    const docsPanel = document.getElementById('panel-documents');
    if (docsPanel?.classList.contains('active')) {
      e.preventDefault();
      document.getElementById('chkAll').checked = true;
      Table.toggleAll(document.getElementById('chkAll'));
    }
  }
});


/* ── dispatch.js */
/**
 * dispatch.js — centrální click dispatcher
 * Jeden listener na document.body místo stovky inline onclick.
 * Všechny klikatelné prvky používají data-a="akce" data-p="pid" atd.
 *
 * Atributy:
 *   data-a="detail"     data-p="uuid:..."     → DocModal.open(pid)
 *   data-a="author"     data-n="Jméno, Rok"   → AuthorModal.open(name)
 *   data-a="copy"       data-t="text"          → UI.copyText(text)
 *   data-a="reindex"    data-p="uuid:..."      → window.Actions.reindexOne(pid)
 *   data-a="delete"     data-p="uuid:..."      → window.Actions.deleteOne(pid)
 *   data-a="col-detail" data-p="uuid:..."      → Collections.openDetail(pid)
 *   data-a="col-edit"   data-p="uuid:..."      → Collections.openEdit(pid)
 *   data-a="col-delete" data-p="uuid:..."      → Collections.deleteCol(pid)
 *   data-a="col-add"    data-p="uuid:..."      → Collections.addItem(colPid, inputVal)
 *   data-a="col-addsel" data-p="uuid:..."      → Collections.addSelectedItems(pid)
 *   data-a="col-remove" data-p="colPid" data-p2="itemPid" → Collections.removeItem
 *   data-a="close"      data-p="modalId"       → UI.closeModal(id)
 */

document.addEventListener('DOMContentLoaded', () => {
  document.body.addEventListener('click', e => {
    // Řazení sloupců v detailu sbírky
    const sortEl = e.target.closest('[data-col-sort]');
    if (sortEl) {
      Collections.sortItems(sortEl.dataset.colPid, sortEl.dataset.colSort);
      return;
    }

    const el = e.target.closest('[data-a]');
    if (!el) return;

    const a  = el.dataset.a;
    const p  = el.dataset.p  || '';
    const p2 = el.dataset.p2 || '';
    const n  = el.dataset.n  || '';
    const t  = el.dataset.t  || '';

    switch (a) {
      case 'detail':     window.DocModal.open(p);                      break;
      case 'author':     window.AuthorModal.open(n);                   break;
      case 'copy':       window.UI.copyText(t || p);                   break;
      case 'reindex':    window.Actions.reindexOne(p);                 break;
      case 'delete':     window.Actions.deleteOne(p);                  break;
      case 'col-detail': window.Collections.openDetail(p);             break;
      case 'col-edit':   window.Collections.openEdit(p);               break;
      case 'col-delete': window.Collections.deleteCol(p);              break;
      case 'col-addsel': window.Collections.addSelectedItems(p);       break;
      case 'col-remove': window.Collections.removeItem(p, p2);         break;
      case 'close':      window.UI.closeModal(p);                      break;
      case 'col-add': {
        const inp = document.getElementById('addToCopidInput');
        window.Collections.addItem(p, inp ? inp.value : '');
        break;
      }
      case 'chk': {
        // checkbox — zpracovává Table.handleCheck přes onclick
        break;
      }
      case 'page':       window.Table.goPage(parseInt(t));              break;
      case 'select-inst':   window.Auth.selectInstance(parseInt(t));          break;
      case 'proc-kill':    window.Processes.kill(t);                           break;
      case 'proc-log':     window.Processes.showLog(t, el.dataset.n || t);     break;
      case 'proc-kill':     window.Processes.kill(t);                          break;
      case 'reindex-modal': window.Actions.reindexOne(window.State.get('modalPid')); break;
      case 'delete-modal': {
        UI.closeModal('detailModalBg');
        window.Actions.deleteOne(window.State.get('modalPid'));
        break;
      }
      default:
        console.warn('[dispatch] Neznámá akce:', a, el);
    }
  });
});
