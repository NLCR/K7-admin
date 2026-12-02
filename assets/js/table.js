/**
 * assets/js/table.js
 * Renderování tabulky dokumentů, stránkování, výběr (shift-click)
 */

const Table = (() => {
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
window.Table = Table;
