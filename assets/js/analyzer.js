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
