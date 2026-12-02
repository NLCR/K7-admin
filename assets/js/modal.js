/**
 * assets/js/modal.js
 * Detail dokumentu + Author modal
 */

// ── DOC DETAIL MODAL ──────────────────────────────────────────────────────
const DocModal = (() => {

  async function open(pid) {
    State.set('modalPid', pid);

    // Okamžitě zobraz z cache
    const cached = (State.get('docs') || []).find(d => d.pid === pid);
    const cachedTitle = _titleFromDoc(cached);
    document.getElementById('modalTtl').textContent = cachedTitle || 'Načítám…';
    document.getElementById('modalSub').textContent = pid;
    document.getElementById('modalBody').innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám detail…</div>';
    UI.openModal('detailModalBg');

    try {
      // Použij search API — vrací kompletní Solr dokument se všemi poli
      const [doc, kids] = await Promise.all([
        API.getItemBySearch(pid),
        API.getChildren(pid),
      ]);

      const title = _titleFromDoc(doc) || cachedTitle || pid;
      document.getElementById('modalTtl').textContent = title;
      document.getElementById('modalSub').textContent = pid;

      if (!doc) {
        document.getElementById('modalBody').innerHTML = `<p style="color:var(--rose)">⚠ Dokument nenalezen v indexu</p>`;
        return;
      }

      const licenses = [].concat(doc.licenses || []);
      const authors  = [].concat(doc.authors  || []);
      const pubBase  = window.K7Config.publicBase;

      document.getElementById('modalBody').innerHTML = `

        <!-- Akce -->
        <div style="display:flex;gap:8px;margin-bottom:20px;flex-wrap:wrap">
          <a href="${pubBase}/uuid/${pid}" target="_blank" class="btn btn-ghost btn-sm">↗ Otevřít v Krameriovi</a>
          <span id="modalPdfBtn"></span>
          <button data-requires="a_index|a_process_edit" data-permission-pid="${pid}" class="btn btn-primary btn-sm" data-a="reindex" data-p="${pid}">↺ Reindexovat</button>
          <button data-requires="a_delete" data-permission-context="modal" class="btn btn-danger btn-sm" data-a="delete-modal">🗑 Smazat</button>
          <button class="btn btn-ghost btn-sm" data-a="copy" data-t="${pid}">📋 UUID</button>
        </div>

        <!-- Metadata -->
        <div class="d-grid">
          <div class="df" style="grid-column:1/-1"><label>Titul</label>
            <div class="dfv" style="font-weight:700;color:var(--white)">${UI.esc(title)}</div>
          </div>
          <div class="df" style="grid-column:1/-1"><label>UUID / PID</label>
            <div class="dfv mono" style="display:flex;align-items:center;gap:10px;word-break:normal">
              <span style="cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0" data-a="copy" data-t="${pid}" title="Kliknutím zkopírujete">${pid}</span>
              <a href="${pubBase}/uuid/${pid}" target="_blank" style="color:var(--teal);font-size:.82rem;white-space:nowrap;flex-shrink:0" title="Otevřít v Krameriovi">↗ Kramerius</a>
            </div>
          </div>
          <div class="df"><label>Autor</label>
            <div class="dfv">${authors.length
              ? authors.map(a => `<button class="ca" data-a="author" data-n="${UI.esc(a)}" style="display:inline">${UI.esc(a)}</button>`).join('<br>')
              : '–'}</div>
          </div>
          <div class="df"><label>Model / žánr</label>
            <div class="dfv">${UI.modelIcon(doc.model)} ${UI.modelLabel(doc.model)}</div>
          </div>
          <div class="df"><label>Rok vydání</label>
            <div class="dfv">${doc['date.str'] || '–'}</div>
          </div>
          <div class="df"><label>Licence</label>
            <div class="dfv">${UI.licenseBadges(licenses)}</div>
          </div>
          <div class="df"><label>DNNT</label>
            <div class="dfv">${doc.dnnt ? `<span class="badge b-dnnto">${doc.dnnt}</span>` : '–'}</div>
          </div>
          <div class="df"><label>Dostupnost</label>
            <div class="dfv">${doc.accessibility || '–'}</div>
          </div>
          <div class="df"><label>Vytvořeno v indexu</label>
            <div class="dfv mono">${UI.fmtDate(doc.created)}</div>
          </div>
          ${(() => {
            const kw = [].concat(doc['keywords.facet'] || []).filter(Boolean);
            return kw.length ? `
          <div class="df"><label>Klíčová slova</label>
            <div class="dfv" style="display:flex;flex-wrap:wrap;gap:4px">
              ${kw.map(k => `<span class="badge b-none">${UI.esc(k)}</span>`).join('')}
            </div>
          </div>` : '';
          })()}
          ${doc['collection.desc'] ? `
          <div class="df"><label>Sbírka</label>
            <div class="dfv">${UI.esc(_firstStr(doc['collection.desc']))}</div>
          </div>` : ''}
        </div>

        ${kids.length ? _kidsTable(kids) : '<p style="color:var(--mist);font-size:.88rem">Žádné podřízené záznamy</p>'}
      `;

      // Async PDF check — zobraz tlačítko jen pokud PDF existuje
      API.checkPdf(pid).then(pdfInfo => {
        const btn = document.getElementById('modalPdfBtn');
        if (!btn || !pdfInfo) return;
        const size = pdfInfo.size ? ` (${pdfInfo.size} MB)` : '';
        const base = (pdfInfo.pdfBase || '').replace(/\/$/, '');
        btn.innerHTML = `<a href="${base}?pdf=true&uuid=${encodeURIComponent(pid)}" target="_blank" class="btn btn-ghost btn-sm">📄 PDF${size}</a>`;
      });
    } catch (e) {
      document.getElementById('modalBody').innerHTML = `<p style="color:var(--rose)">⚠ ${UI.esc(e.message)}</p>`;
    }
  }

  function _kidsTable(kids) {
    const models = [...new Set(kids.map(k => k.model).filter(Boolean))];
    const sectionLabel = models.length === 1
      ? { periodicalvolume: 'Ročníky', periodicalitem: 'Čísla', page: 'Strany',
          monographunit: 'Části', supplement: 'Přílohy' }[models[0]] || 'Podřízené záznamy'
      : 'Podřízené záznamy';

    const tableId = 'kidsTable_' + Date.now();
    const allPids = kids.slice(0, 200).map(k => k.pid).filter(Boolean);

    const rows = kids.slice(0, 200).map(k => {
      const rootT = _firstStr(k['root.title'] || '');
      const ownT  = _firstStr(k['dc.title'] || k['title.search'] || '');
      const t = (ownT && ownT !== rootT) ? ownT : (rootT || ownT || '–');
      const ls = [].concat(k.licenses || []);
      const pubBase = window.K7Config.publicBase;
      return `<tr>
        <td style="width:28px;padding:6px 4px">
          <input type="checkbox" class="kids-chk" data-pid="${UI.esc(k.pid)}" checked
            style="cursor:pointer" onchange="_kidsChkChange('${tableId}')">
        </td>
        <td style="cursor:pointer;color:var(--teal)" data-a="detail" data-p="${UI.esc(k.pid)}">${UI.esc(UI.truncate(t, 55))}</td>
        <td>${UI.modelIcon(k.model)}</td>
        <td class="mono" style="font-size:.78rem;color:var(--mist)">${k['date.str'] || '–'}</td>
        <td>${UI.licenseBadges(ls)}</td>
        <td><span class="cu" data-a="copy" data-t="${UI.esc(k.pid)}">${k.pid || '–'}</span></td>
        <td><a href="${pubBase}/uuid/${k.pid}" target="_blank" style="color:var(--teal);font-size:.82rem" title="Otevřít v Krameriovi">↗</a></td>
      </tr>`;
    }).join('');

    const more = kids.length > 200
      ? `<tr><td colspan="7" style="text-align:center;color:var(--mist);padding:8px">…a dalších ${kids.length - 200}</td></tr>` : '';

    return `<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap">
        <div class="sec-ttl" style="margin-bottom:0">${sectionLabel} <span class="sec-n">${kids.length}</span></div>
        <label style="display:flex;align-items:center;gap:5px;font-size:.8rem;color:var(--mist);cursor:pointer">
          <input type="checkbox" id="${tableId}_all" checked
            onchange="_kidsToggleAll('${tableId}', this.checked)">
          Vybrat vše
        </label>
        <button class="btn btn-ghost btn-sm" onclick="_kidsCopySelected('${tableId}')" style="margin-left:auto">
          📋 Kopírovat UUID vybraných
        </button>
      </div>
      <div style="overflow-x:auto">
        <table class="ch-tbl" id="${tableId}">
          <thead><tr><th style="width:28px"></th><th>Název / Označení</th><th>Typ</th><th>Rok</th><th>Licence</th><th>UUID</th><th style="width:30px"></th></tr></thead>
          <tbody>${rows}${more}</tbody>
        </table>
      </div>`;
  }

  // ── Kids table helpers (global aby fungovaly inline handlery) ─────────────
  window._kidsToggleAll = function(tableId, checked) {
    document.querySelectorAll(`#${tableId} .kids-chk`).forEach(cb => cb.checked = checked);
  };
  window._kidsChkChange = function(tableId) {
    const all  = document.querySelectorAll(`#${tableId} .kids-chk`);
    const chkd = document.querySelectorAll(`#${tableId} .kids-chk:checked`);
    const master = document.getElementById(tableId + '_all');
    if (master) {
      master.checked       = chkd.length === all.length;
      master.indeterminate = chkd.length > 0 && chkd.length < all.length;
    }
  };
  window._kidsCopySelected = function(tableId) {
    const pids = [...document.querySelectorAll(`#${tableId} .kids-chk:checked`)]
      .map(cb => cb.dataset.pid).filter(Boolean);
    if (!pids.length) { UI.toast('Nic nevybráno', 'warn'); return; }
    UI.copyText(pids.join('\n'));
    UI.toast(`Zkopírováno ${pids.length} UUID`, 'success');
  };

  function _titleFromDoc(doc) {
    if (!doc) return '';
    const candidates = [
      doc['root.title'], doc['dc.title'], doc['title.search'],
      doc['titles.search'], doc['title'], doc?.label,
    ];
    for (const c of candidates) {
      const s = _firstStr(c);
      if (s) return s;
    }
    return '';
  }
  function _firstStr(v) { return Array.isArray(v) ? (v[0] || '') : (v || ''); }
  function _arr(v)      { return Array.isArray(v) ? v.filter(Boolean) : (v ? [v] : []); }

  return { open };
})();

// ── AUTHOR MODAL ──────────────────────────────────────────────────────────
const AuthorModal = (() => {
  async function open(rawName) {
    const name = (rawName || '').trim();
    document.getElementById('authorTtl').textContent = name;
    document.getElementById('authorSub').textContent = 'Načítám…';
    document.getElementById('authorBody').innerHTML  = '<div class="inline-loader"><div class="loader"></div> Načítám data autora…</div>';
    UI.openModal('authorModalBg');

    // Extrahuj čisté jméno bez dat ("Šálek, Jan, 1934-" → "Šálek, Jan")
    const dates = name.match(/[,\s]+(?:(\d{4})(?:\s*[-–—]\s*\d{0,4})?|[-–—]\s*\d{4})\s*$/);
    const birth = dates?.[1] || null;
    const cleanName = dates ? name.slice(0, dates.index).replace(/[,\s]+$/, '') : name;

    try {
      const data = await API.getAuthorInfo(cleanName, birth);
      _render(data, name);
    } catch (e) {
      document.getElementById('authorSub').textContent = '';
      document.getElementById('authorBody').innerHTML = `
        <div style="font-size:1.1rem;font-weight:700;color:var(--white);margin-bottom:10px">${UI.esc(name)}</div>
        <p style="color:var(--mist);font-size:.9rem">Informace nejsou dostupné: ${UI.esc(e.message)}</p>
        ${_extLinks(name)}`;
    }
  }

  function _render(data, originalName) {
    // API vrací: { search, count, results: [...] }
    const results = data?.results || (Array.isArray(data) ? data : [data]);
    const info    = results[0] || {};

    if (!results.length) {
      document.getElementById('authorSub').textContent = '';
      document.getElementById('authorBody').innerHTML = '<p>Autorita nebyla nalezena.</p>' + _extLinks(originalName);
      return;
    }

    document.getElementById('authorSub').textContent = info.autid || info.id || '';

    const datesStr = [info.birth_date, info.death_date].filter(Boolean).join('–');
    const bio      = info.bio || info.description || '';
    const links    = (info.links || []).filter(Boolean);

    // Zobraz výsledky (může být více autorů se stejným jménem)
    let html = `
      <div style="font-size:1.1rem;font-weight:700;color:var(--white);margin-bottom:4px">${UI.esc(info.name || originalName)}</div>
      ${datesStr ? `<div style="color:var(--mist);font-size:.9rem;margin-bottom:12px">${UI.esc(datesStr)}${info.birth_place ? ' · ' + UI.esc(info.birth_place) : ''} ${info.gender ? '· ' + UI.esc(info.gender) : ''}</div>` : ''}
      ${bio ? `<p style="font-size:.9rem;line-height:1.65;background:var(--ink-3);padding:12px;border-radius:var(--r);margin-bottom:14px">${UI.esc(bio)}</p>` : ''}
      ${links.length ? `<div style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:14px">${links.map(u => `<a href="${UI.esc(u)}" target="_blank" class="btn btn-ghost btn-sm">🔗 ${UI.esc(new URL(u).hostname)}</a>`).join('')}</div>` : ''}
    `;

    // Více nalezených autorů
    if (results.length > 1) {
      html += `<div style="font-size:.74rem;font-weight:700;color:var(--mist);text-transform:uppercase;letter-spacing:.07em;margin-bottom:8px">Další shody (${results.length - 1})</div>`;
      html += results.slice(1, 6).map(r => `
        <div style="background:var(--ink-3);border-radius:var(--r);padding:9px 13px;font-size:.85rem;margin-bottom:6px">
          <span style="color:var(--white);font-weight:600">${UI.esc(r.name || '')}</span>
          ${r.birth_date ? `<span style="color:var(--mist);margin-left:8px">${UI.esc(r.birth_date)}–${UI.esc(r.death_date || '')}</span>` : ''}
          ${r.bio ? `<div style="color:var(--mist);font-size:.8rem;margin-top:4px">${UI.esc(UI.truncate(r.bio, 120))}</div>` : ''}
        </div>`).join('');
    }

    html += _extLinks(originalName);

    document.getElementById('authorBody').innerHTML = html;
  }

  function _extLinks(name) {
    return `<div style="margin-top:14px;display:flex;gap:7px;flex-wrap:wrap">
      <a href="https://www.worldcat.org/search?q=${encodeURIComponent(name)}" target="_blank" class="btn btn-ghost btn-sm">🔍 WorldCat</a>
      <a href="https://aleph.nkp.cz/F/?func=find-b&find_code=WRD&x=0&y=0&request=${encodeURIComponent(name)}&filter_code_1=WTP&filter_request_1=&filter_code_2=WLN&adjacent=N" target="_blank" class="btn btn-ghost btn-sm">📚 NKP Aleph</a>
    </div>`;
  }

  return { open };
})();
window.DocModal = DocModal;
window.AuthorModal = AuthorModal;
