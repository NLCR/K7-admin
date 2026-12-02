/**
 * assets/js/collections.js
 * Správa sbírek (collections) — zobrazení, tvorba, editace, přidání dokumentů
 */

const Collections = (() => {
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
window.Collections = Collections;
