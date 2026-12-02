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
window.Processes = Processes;
