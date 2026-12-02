/** Effective Kramerius permissions; Keycloak role names never grant actions. */
const Permissions = (() => {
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
window.Permissions = Permissions;
