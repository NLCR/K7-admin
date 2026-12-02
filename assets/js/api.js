/**
 * assets/js/api.js
 * Veškerá komunikace s Kramerius 7 REST API
 */

const API = (() => {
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
window.API = API;

