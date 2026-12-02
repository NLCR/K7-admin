/**
 * assets/js/docs.js
 * Načítání a zobrazení dokumentů (koordinuje API + Table)
 */

const Docs = (() => {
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
window.Docs = Docs;
