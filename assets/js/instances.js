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

const Instances = (() => {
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
window.Instances = Instances;
