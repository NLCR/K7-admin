/**
 * curated.js — Kurátorské seznamy
 *
 * Ukládají se lokálně v MySQL přes curated-api.php.
 * Každý seznam patří konkrétní instanci (api URL knihovny).
 */

var Curated = (() => {
  let _lists = [];

  function _instKey() {
    return window.K7Config?.apiBase || 'default';
  }

  // ── LOAD ──────────────────────────────────────────────────────────────────
  async function load() {
    const wrap = document.getElementById('curatedWrap');
    if (!wrap) return;
    if (!Permissions.canTab('curated')) {
      _lists = [];
      _fillSelect();
      wrap.innerHTML = '<div class="empty-box">K seznamům nemáte oprávnění.</div>';
      return;
    }

    // Zobraz název instance
    const nameEl = document.getElementById('curatedInstName');
    if (nameEl) nameEl.textContent = Instances.getCurrent()?.name || _instKey();

    wrap.innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám seznamy…</div>';
    try {
      const r = await _api('GET', `?inst=${encodeURIComponent(_instKey())}`);
      _lists = (r.lists || []).map(l => ({ ...l, id: +l.id }));
      _renderLists(wrap);
      _fillSelect();
    } catch (e) {
      wrap.innerHTML = `<div style="padding:20px;color:var(--rose)">⚠ ${UI.esc(e.message)}</div>`;
    }
  }

  function _renderLists(wrap) {
    if (!_lists.length) {
      wrap.innerHTML = '<div class="empty-box"><div class="empty-ico">📝</div><div class="empty-txt">Žádné kurátorské seznamy</div></div>';
      return;
    }
    const rows = _lists.map(l => `
      <tr>
        <td style="font-weight:600;color:var(--white);cursor:pointer" onclick="Curated.openDetail(${l.id})">${UI.esc(l.name)}</td>
        <td style="color:var(--mist);font-size:.85rem">${UI.esc(l.description || '–')}</td>
        <td style="font-family:var(--mono);font-size:.78rem;color:var(--teal);text-align:center">${l.item_count || 0}</td>
        <td style="font-family:var(--mono);font-size:.78rem;color:var(--mist)">${UI.fmtDate(l.created_at)}</td>
        <td style="text-align:center;white-space:nowrap">
          <button class="btn btn-ghost btn-sm btn-icon" onclick="Curated.openDetail(${l.id})" title="Detail">🔍</button>
          <button data-requires="a_collections_edit" class="btn btn-ghost btn-sm btn-icon" onclick="Curated.openEdit(${l.id})" title="Editovat">✏️</button>
          <button data-requires="a_collections_edit" class="btn btn-danger btn-sm btn-icon" onclick="Curated.deleteList(${l.id})" title="Smazat">🗑</button>
          <button class="btn btn-ghost btn-sm btn-icon" onclick="Curated.exportCsv(${l.id})" title="Export CSV">⬇</button>
        </td>
      </tr>`).join('');

    wrap.innerHTML = `
      <div style="overflow-x:auto">
        <table class="dt">
          <thead><tr>
            <th>Název seznamu</th>
            <th>Popis</th>
            <th style="text-align:center;width:80px">Položek</th>
            <th style="width:110px">Vytvořeno</th>
            <th style="width:130px">Akce</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  function _fillSelect() {
    // Action bar select
    const sel = document.getElementById('abCuratedSelect');
    if (sel) {
      sel.innerHTML = '<option value="">— Vybrat seznam —</option>';
      _lists.forEach(l => {
        const opt = document.createElement('option');
        opt.value = l.id;
        opt.textContent = l.name;
        sel.appendChild(opt);
      });
    }
    // Filter select in search bar
    const fsel = document.getElementById('filterCurated');
    if (fsel) {
      const prev = fsel.value;
      fsel.innerHTML = '<option value="">— vše —</option>';
      _lists.forEach(l => {
        const opt = document.createElement('option');
        opt.value = l.id;
        opt.textContent = `${l.name} (${l.item_count || 0})`;
        fsel.appendChild(opt);
      });
      if (prev) fsel.value = prev;
    }
    // Obnov PIDs cache pro všechny listy (pro filtr v hlavní tabulce)
    _lists.forEach(l => _refreshPidsCache(l.id));
  }

  // ── DETAIL ────────────────────────────────────────────────────────────────
  async function openDetail(id) {
    const list = _lists.find(l => +l.id === +id);
    document.getElementById('curDetailTtl').textContent = list?.name || 'Seznam';
    document.getElementById('curDetailSub').textContent = `ID: ${id} · ${_instKey()}`;
    document.getElementById('curDetailBody').innerHTML = '<div class="inline-loader"><div class="loader"></div></div>';
    UI.openModal('curDetailBg');

    try {
      const r = await _api('GET', `items?list_id=${id}`);
      const items = r.items || [];

      if (!items.length) {
        document.getElementById('curDetailBody').innerHTML =
          '<p style="color:var(--mist)">Seznam je prázdný</p>';
        return;
      }

      // Načti metadata z K7 API
      const docs = await API.searchByPids(items.map(i => i.pid));
      const docMap = {};
      docs.forEach(d => docMap[d.pid] = d);

      const rows = items.map(item => {
        const d = docMap[item.pid] || {};
        const title = _str(d['root.title'] || d['dc.title'] || d['title.search'] || item.pid);
        return `<tr>
          <td style="cursor:pointer;color:var(--teal)" data-a="detail" data-p="${UI.esc(item.pid)}">${UI.esc(UI.truncate(title, 55))}</td>
          <td>${UI.modelIcon(d.model)}</td>
          <td style="font-family:var(--mono);font-size:.78rem;color:var(--mist)">${d['date.str'] || '–'}</td>
          <td><span class="cu" data-a="copy" data-t="${UI.esc(item.pid)}">${item.pid}</span></td>
          <td style="font-family:var(--mono);font-size:.72rem;color:var(--mist)">${UI.fmtDate(item.added_at)}</td>
          <td>
            <button data-requires="a_collections_edit" class="btn btn-danger btn-sm btn-icon"
              onclick="Curated.removeItem(${id}, '${UI.esc(item.pid)}')" title="Odebrat">✕</button>
          </td>
        </tr>`;
      }).join('');

      document.getElementById('curDetailBody').innerHTML = `
        <div style="margin-bottom:14px;display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-ghost btn-sm" onclick="Curated.exportCsv(${id})">⬇ Export CSV</button>
          <button class="btn btn-ghost btn-sm" onclick="Curated.copyUuids(${id})">📋 Kopírovat UUID</button>
        </div>
        <div style="overflow-x:auto">
          <table class="ch-tbl">
            <thead><tr><th>Název</th><th>Typ</th><th>Rok</th><th>UUID</th><th>Přidáno</th><th>Akce</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>`;
    } catch (e) {
      document.getElementById('curDetailBody').innerHTML = `<p style="color:var(--rose)">⚠ ${UI.esc(e.message)}</p>`;
    }
  }

  // ── CREATE / EDIT ─────────────────────────────────────────────────────────
  function openCreate() {
    document.getElementById('curEditTtl').textContent = '➕ Nový kurátorský seznam';
    document.getElementById('curEditId').value   = '';
    document.getElementById('curEditName').value  = '';
    document.getElementById('curEditDesc').value  = '';
    UI.openModal('curEditBg');
  }

  function openEdit(id) {
    const l = _lists.find(x => +x.id === +id);
    document.getElementById('curEditTtl').textContent = '✏️ Upravit seznam';
    document.getElementById('curEditId').value   = id;
    document.getElementById('curEditName').value  = l?.name        || '';
    document.getElementById('curEditDesc').value  = l?.description || '';
    UI.openModal('curEditBg');
  }

  async function saveEdit() {
    const id   = document.getElementById('curEditId').value;
    const name = document.getElementById('curEditName').value.trim();
    const desc = document.getElementById('curEditDesc').value.trim();
    if (!name) return UI.toast('Zadejte název seznamu', 'warn');

    try {
      if (id) {
        await _api('PUT', `?id=${id}`, { name, description: desc });
        UI.toast('Seznam aktualizován', 'success');
      } else {
        await _api('POST', '', { name, description: desc, inst: _instKey() });
        UI.toast('Seznam vytvořen', 'success');
      }
      UI.closeModal('curEditBg');
      load();
    } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
  }

  async function deleteList(id) {
    const l = _lists.find(x => +x.id === +id);
    UI.confirm('Smazat seznam?', `Smazat kurátorský seznam "${l?.name}"?`, async () => {
      try {
        await _api('DELETE', `?id=${id}`);
        UI.toast('Seznam smazán', 'success');
        load();
      } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
    }, '🗑 Smazat');
  }

  // ── ITEMS ─────────────────────────────────────────────────────────────────

  /** Obnoví cache PID pro filtr po každé změně obsahu seznamu */
  async function _refreshPidsCache(listId) {
    try {
      const r    = await _api('GET', `items?list_id=${listId}`);
      const pids = (r.items || []).map(i => i.pid);
      State.set('curatedPids_' + listId, pids);
    } catch {}
  }

  async function addSelected() {
    const listId = document.getElementById('abCuratedSelect')?.value;
    if (!listId) return UI.toast('Vyberte kurátorský seznam', 'warn');
    const pids = State.getSelected();
    if (!pids.length) return UI.toast('Vyberte záznamy v tabulce', 'warn');
    try {
      await _api('POST', 'items', { list_id: parseInt(listId), pids });
      UI.toast(`Přidáno ${pids.length} položek do seznamu`, 'success');
      await _refreshPidsCache(listId);
    } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
  }

  async function removeItem(listId, pid) {
    try {
      await _api('DELETE', `items?list_id=${listId}&pid=${encodeURIComponent(pid)}`);
      UI.toast('Položka odebrána', 'success');
      await _refreshPidsCache(listId);
      openDetail(listId);
    } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
  }

  // ── EXPORT ────────────────────────────────────────────────────────────────
  async function exportCsv(id) {
    const l = _lists.find(x => +x.id === +id);
    try {
      const r = await _api('GET', `items?list_id=${id}`);
      const items = r.items || [];
      const csv = 'pid,added_at\n' + items.map(i => `"${i.pid}","${i.added_at}"`).join('\n');
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
      const a = Object.assign(document.createElement('a'), {
        href: URL.createObjectURL(blob),
        download: `kurator-${(l?.name || id).replace(/\s+/g,'-')}.csv`,
      });
      a.click();
      UI.toast('CSV exportováno', 'success');
    } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
  }

  async function copyUuids(id) {
    try {
      const r = await _api('GET', `items?list_id=${id}`);
      const text = (r.items || []).map(i => i.pid).join('\n');
      UI.copyText(text, `${(r.items||[]).length} UUID zkopírováno`);
    } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
  }

  // ── API HELPER ────────────────────────────────────────────────────────────
  async function _api(method, path, body) {
    // Vše přes query parametry — žádné PATH_INFO, žádné .htaccess
    // Konvence: path je buď '' | '?key=val' | 'items' | 'items?key=val'
    let url = 'curated-api.php';
    if (path.startsWith('items')) {
      // items endpoint — přidáme action=items
      const qs = path.slice('items'.length); // '' nebo '?list_id=...'
      url += '?action=items' + (qs ? '&' + qs.slice(1) : '');
    } else if (path) {
      // list endpoint s query stringem — ?id=N nebo ?inst=...
      url += path; // začíná '?'
    }
    const opts = { method, headers: requestHeaders() };
    if (body) opts.body = JSON.stringify(body);
    const r = await fetch(url, opts);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
    return data;
  }

  function requestHeaders() {
    return { 'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + (Auth.getToken() || ''),
      'X-K7-Instance': window.K7Config.apiBase || '' };
  }

  function _str(v) { return Array.isArray(v) ? v[0] || '' : v || ''; }

  return { requestHeaders, load, openDetail, openCreate, openEdit, saveEdit, deleteList,
           addSelected, removeItem, exportCsv, copyUuids };
})();
