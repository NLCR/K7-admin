/**
 * assets/js/actions.js
 * Admin akce: reindex, smazání, licence, hromadné operace
 */

const Actions = (() => {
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
window.Actions = Actions;
