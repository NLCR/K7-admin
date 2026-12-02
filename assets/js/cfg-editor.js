/**
 * assets/js/cfg-editor.js
 * HTML stránky pro návštěvníky (resources v Krameriu):
 *   - WYSIWYG editor (TinyMCE) s tlačítkem „Odkaz do knihovny“
 *   - výběr odkazu na dokument / vyhledávání / stránku / sbírku aktuální instance
 *   - nahrávání obrázků
 *   - přehled všech souborů (záložka Stránky a soubory)
 */

var CfgEditor = (() => {
  const esc = CfgUtil.esc;
  const TINYMCE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/tinymce/6.8.3/tinymce.min.js';
  const TINYMCE_LANG = 'https://cdn.jsdelivr.net/npm/tinymce-i18n@24.7.29/langs6/cs.js';

  let _tinyPromise = null;
  let _editor = null;         // TinyMCE instance in the page modal
  let _page = null;           // { key, prefix, suffix, original }
  let _resources = null;      // cached resource list

  // ── Modal shell (created once) ────────────────────────────────────────────
  function _ensureModals() {
    if (document.getElementById('cfgPageBg')) return;
    document.body.insertAdjacentHTML('beforeend', `
      <div class="modal-bg" id="cfgPageBg">
        <div class="modal cf-page-modal">
          <div class="modal-hdr">
            <div class="modal-hdr-tx">
              <div class="modal-ttl">✏️ Úprava stránky pro návštěvníky</div>
              <div class="modal-sub" id="cfgPageSub"></div>
            </div>
            <button class="modal-x" onclick="CfgEditor.closePage()">✕</button>
          </div>
          <div class="modal-body cf-page-body"><textarea id="cfgPageArea"></textarea></div>
          <div class="modal-foot cf-page-foot">
            <span class="cf-help">Tip: tlačítkem <b>📚 Odkaz do knihovny</b> vložíte odkaz na dokument, vyhledávání nebo stránku této knihovny.</span>
            <span style="flex:1"></span>
            <a class="btn btn-ghost btn-sm" id="cfgPageView" target="_blank" rel="noopener">👁 Zobrazit uloženou</a>
            <button class="btn btn-ghost btn-sm" onclick="CfgEditor.closePage()">Zavřít</button>
            <button data-requires="a_admin_read" class="btn btn-primary btn-sm admin-action" onclick="CfgEditor.savePage()">💾 Uložit stránku</button>
          </div>
        </div>
      </div>
      <div class="modal-bg" id="cfgLinkBg">
        <div class="modal" style="max-width:720px">
          <div class="modal-hdr">
            <div class="modal-hdr-tx"><div class="modal-ttl">📚 Odkaz do knihovny</div>
              <div class="modal-sub">Odkaz povede do klienta této knihovny (relativní adresa, funguje na každé doméně instance).</div></div>
            <button class="modal-x" onclick="UI.closeModal('cfgLinkBg')">✕</button>
          </div>
          <div class="modal-body" id="cfgLinkBody"></div>
        </div>
      </div>`);
  }

  function _loadTiny() {
    if (window.tinymce) return Promise.resolve();
    if (_tinyPromise) return _tinyPromise;
    _tinyPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = TINYMCE_URL;
      s.referrerPolicy = 'origin';
      s.onload = () => resolve();
      s.onerror = () => { _tinyPromise = null; reject(new Error('Editor se nepodařilo načíst (cdnjs).')); };
      document.head.appendChild(s);
    });
    return _tinyPromise;
  }

  /** Full HTML documents keep their <head> (styles) untouched; only the body is edited. */
  function _split(html) {
    const m = html.match(/^([\s\S]*?<body[^>]*>)([\s\S]*?)(<\/body>[\s\S]*)$/i);
    return m ? { prefix: m[1], body: m[2], suffix: m[3] } : { prefix: '', body: html, suffix: '' };
  }

  // ── Page editor ───────────────────────────────────────────────────────────
  async function openPage(url, { initialHtml = null } = {}) {
    const key = CfgApi.keyFromUrl(url);
    if (!key) return UI.toast('Tuto stránku nelze upravit: není uložená v Krameriu. Naimportujte ji na záložce Import.', 'warn');
    _ensureModals();
    UI.openModal('cfgPageBg');
    document.getElementById('cfgPageSub').textContent = key;
    document.getElementById('cfgPageView').href = CfgApi.resourceUrl(key);
    const area = document.getElementById('cfgPageArea');
    area.value = '';
    try {
      const [html] = await Promise.all([
        initialHtml !== null ? Promise.resolve(initialHtml) : CfgApi.getResourceText(key),
        _loadTiny(),
      ]);
      const parts = _split(html ?? '');
      _page = { key, prefix: parts.prefix, suffix: parts.suffix, original: parts.body, isNew: html === null || initialHtml !== null };
      if (_editor) { _editor.remove(); _editor = null; }
      area.value = parts.body;
      const editors = await tinymce.init({
        target: area,
        height: '100%',
        language: 'cs',
        language_url: TINYMCE_LANG,
        skin: 'oxide-dark',
        promotion: false,
        branding: false,
        menubar: 'edit view insert format table tools',
        plugins: 'link lists advlist table image code autolink searchreplace visualblocks wordcount fullscreen charmap anchor media',
        toolbar: 'undo redo | blocks | bold italic underline | bullist numlist | alignleft aligncenter alignright | k7link link unlink | image table | removeformat code fullscreen',
        block_formats: 'Odstavec=p; Nadpis 2=h2; Nadpis 3=h3; Nadpis 4=h4; Citace=blockquote; Předformátovaný=pre',
        // Keep the author's HTML as it is (classes, data attributes, inline <style>).
        valid_elements: '*[*]',
        extended_valid_elements: '*[*],style,script[src|type]',
        valid_children: '+body[style],+div[style],+section[style]',
        verify_html: false,
        convert_urls: false,
        relative_urls: false,
        remove_script_host: false,
        link_default_target: '',
        link_title: false,
        image_title: true,
        automatic_uploads: true,
        file_picker_types: 'image',
        images_upload_handler: (blobInfo) => _uploadBlob(blobInfo.blob(), blobInfo.filename()),
        content_style: 'body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:16px;line-height:1.6;max-width:880px;margin:16px auto;padding:0 16px;color:#1d2433} a{color:#0b6e75} img{max-width:100%;height:auto}',
        setup: ed => {
          ed.ui.registry.addButton('k7link', {
            text: '📚 Odkaz do knihovny',
            tooltip: 'Vložit odkaz na dokument, vyhledávání nebo stránku této knihovny',
            onAction: () => openLinkPicker(href => _insertLink(ed, href.href, href.text)),
          });
          ed.ui.registry.addMenuItem('k7link', {
            text: 'Odkaz do knihovny…',
            onAction: () => openLinkPicker(href => _insertLink(ed, href.href, href.text)),
          });
        },
      });
      _editor = editors[0];
    } catch (e) {
      UI.toast('Chyba: ' + e.message, 'error');
    }
  }

  function _insertLink(ed, href, text) {
    const selected = ed.selection.getContent({ format: 'text' });
    if (selected) ed.execCommand('mceInsertLink', false, { href });
    else ed.insertContent(`<a href="${esc(href)}">${esc(text || href)}</a>`);
  }

  async function savePage() {
    if (!_editor || !_page) return;
    const body = _editor.getContent();
    const html = _page.prefix ? _page.prefix + '\n' + body + '\n' + _page.suffix : body;
    try {
      await CfgApi.putResourceText(_page.key, html, 'text/html; charset=utf-8');
      _page.original = body;
      _editor.setDirty(false);
      _resources = null;
      UI.toast('Stránka uložena ✓ Návštěvníci ji uvidí hned.', 'success');
    } catch (e) {
      UI.toast('Uložení se nezdařilo: ' + e.message, 'error');
    }
  }

  function closePage() {
    const dirty = _editor && _editor.isDirty();
    const close = () => {
      UI.closeModal('cfgPageBg');
      if (_editor) { _editor.remove(); _editor = null; }
      _page = null;
    };
    if (dirty) UI.confirm('Zavřít editor?', 'Stránka má neuložené změny, které se ztratí.', close, 'Zavřít bez uložení');
    else close();
  }

  /**
   * "Vytvořit stránku" next to a config field: names a new resource, writes a
   * starter HTML, links it into the config and opens the editor.
   */
  async function createPageInto(btn) {
    const [section, path] = btn.dataset.pageNew.split('|');
    const lang = btn.dataset.lang;
    const base = CfgUtil.slugKey(`${CfgUtil.libCode()}/html/${btn.dataset.keyBase}`);
    let key = `${base}.${lang}.html`;
    const existing = new Set((await _resourceList().catch(() => [])).map(r => r.resourceKey));
    for (let i = 2; existing.has(key); i++) key = `${base}-${i}.${lang}.html`;
    const url = CfgApi.resourceUrl(key);
    const draft = CfgState.draft(section);
    const cur = CfgUtil.get(draft, path);
    if (btn.dataset.append) CfgUtil.set(draft, path, [].concat(cur || [], url));
    else CfgUtil.set(draft, path, url);
    CfgState.changed();
    Config.rerender();
    const starter = `<h2>Nadpis stránky</h2>\n<p>Text stránky…</p>\n`;
    try {
      await CfgApi.putResourceText(key, starter, 'text/html; charset=utf-8');
      _resources = null;
      UI.toast(`Vytvořena stránka ${key}. Nezapomeňte uložit i konfiguraci.`, 'success');
      openPage(url);
    } catch (e) {
      UI.toast('Stránku se nepodařilo vytvořit: ' + e.message, 'error');
    }
  }

  // ── Images ────────────────────────────────────────────────────────────────
  async function _uploadBlob(blob, filename, folder = 'img') {
    const name = CfgUtil.slugKey(filename || 'obrazek.png');
    const key = `${CfgUtil.slugKey(CfgUtil.libCode())}/${folder}/${Date.now().toString(36)}-${name}`;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    await CfgApi.putResourceBytes(key, bytes, blob.type || CfgUtil.contentTypeFor(name));
    _resources = null;
    return CfgApi.resourceUrl(key);
  }

  function uploadImageInto(btn) {
    const [section, path] = btn.dataset.uploadImage.split('|');
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        btn.disabled = true; btn.textContent = '⏳';
        const url = await _uploadBlob(file, file.name, btn.dataset.folder || 'img');
        CfgUtil.set(CfgState.draft(section), path, url);
        CfgState.changed();
        const field = btn.closest('.cf-image');
        field.querySelector('input').value = url;
        const img = field.querySelector('.cf-image-prev');
        img.src = url; img.hidden = false;
        UI.toast('Obrázek nahrán ✓', 'success');
      } catch (e) {
        UI.toast('Nahrání se nezdařilo: ' + e.message, 'error');
      } finally {
        btn.disabled = false; btn.textContent = '⬆ Nahrát';
      }
    };
    input.click();
  }

  // ── Link picker ───────────────────────────────────────────────────────────
  let _linkCb = null;

  function openLinkPicker(cb) {
    _ensureModals();
    _linkCb = cb;
    const pages = (CfgState.draft('general')?.pages || []).map(p => [`/pages/${p.id}`, CfgUtil.label(p.label, p.id)]);
    const fixed = [['/', 'Úvodní stránka'], ['/search', 'Vyhledávání (všechny dokumenty)'], ['/folders', 'Moje seznamy'], ['/mapseries', 'Mapové série']];
    document.getElementById('cfgLinkBody').innerHTML = `
      <div class="cf-tabs" id="cfgLinkTabs">
        <button class="cf-tab on" data-ltab="doc">📖 Dokument</button>
        <button class="cf-tab" data-ltab="search">🔎 Vyhledávání</button>
        <button class="cf-tab" data-ltab="page">📄 Stránka webu</button>
        <button class="cf-tab" data-ltab="col">🗂 Sbírka</button>
      </div>
      <div data-lpane="doc">
        <div class="cf-row"><input class="input" id="cfgLinkQ" placeholder="Název, autor nebo UUID dokumentu…" style="flex:1">
          <button class="btn btn-primary btn-sm" id="cfgLinkGo">Hledat</button></div>
        <div id="cfgLinkRes" class="cf-pick-list"><div class="cf-help">Zadejte hledaný výraz.</div></div>
      </div>
      <div data-lpane="search" hidden>
        <div class="cf-field"><label class="cf-label">Hledaný výraz</label><input class="input cf-input" id="cfgLinkSq" placeholder="např. Karel Čapek"></div>
        <div class="cf-field"><label class="cf-label">Text odkazu</label><input class="input cf-input" id="cfgLinkSt" placeholder="(stejný jako výraz)"></div>
        <div class="cf-help">Nebo vložte adresu vyhledávání zkopírovanou z klienta (vše od <code>/search?</code>).</div>
        <div class="cf-field"><input class="input cf-input cf-mono" id="cfgLinkSu" placeholder="/search?query=…"></div>
        <button class="btn btn-primary btn-sm" id="cfgLinkSearchIns">Vložit odkaz</button>
      </div>
      <div data-lpane="page" hidden><div class="cf-pick-list">
        ${[...fixed, ...pages].map(([href, t]) => `<button class="cf-pick" data-href="${esc(href)}" data-text="${esc(t)}"><b>${esc(t)}</b><span class="cf-mono">${esc(href)}</span></button>`).join('')}
      </div></div>
      <div data-lpane="col" hidden><div id="cfgLinkCols" class="cf-pick-list"><div class="inline-loader"><div class="loader"></div> Načítám sbírky…</div></div></div>`;
    UI.openModal('cfgLinkBg');
    const body = document.getElementById('cfgLinkBody');
    body.onclick = e => {
      const t = e.target.closest('[data-ltab]');
      if (t) {
        body.querySelectorAll('[data-ltab]').forEach(b => b.classList.toggle('on', b === t));
        body.querySelectorAll('[data-lpane]').forEach(p => { p.hidden = p.dataset.lpane !== t.dataset.ltab; });
        if (t.dataset.ltab === 'col') _loadCollections();
        return;
      }
      const pick = e.target.closest('.cf-pick');
      if (pick) return _choose(pick.dataset.href, pick.dataset.text);
    };
    const q = document.getElementById('cfgLinkQ');
    const go = () => _searchDocs(q.value.trim());
    document.getElementById('cfgLinkGo').onclick = go;
    q.onkeydown = e => { if (e.key === 'Enter') go(); };
    document.getElementById('cfgLinkSearchIns').onclick = () => {
      const raw = document.getElementById('cfgLinkSu').value.trim();
      const term = document.getElementById('cfgLinkSq').value.trim();
      const text = document.getElementById('cfgLinkSt').value.trim() || term || 'Vyhledávání';
      let href = '';
      if (raw) { const i = raw.indexOf('/search'); href = i >= 0 ? raw.slice(i) : raw; }
      else if (term) href = `/search?query=${encodeURIComponent(term)}`;
      if (!href) return UI.toast('Zadejte výraz nebo adresu vyhledávání', 'warn');
      _choose(href, text);
    };
    setTimeout(() => q.focus(), 50);
  }

  function _choose(href, text) {
    UI.closeModal('cfgLinkBg');
    if (_linkCb) _linkCb({ href, text });
    _linkCb = null;
  }

  async function _searchDocs(term) {
    const box = document.getElementById('cfgLinkRes');
    if (!term) return;
    box.innerHTML = '<div class="inline-loader"><div class="loader"></div> Hledám…</div>';
    try {
      const docs = await searchDocuments(term);
      box.innerHTML = docs.length ? docs.map(d => `
        <button class="cf-pick" data-href="/uuid/${esc(d.pid)}" data-text="${esc(d.title)}">
          <img src="${esc(CfgApi.thumbUrl(d.pid))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
          <span><b>${esc(d.title)}</b><span class="cf-help">${esc([d.model, d.authors, d.date].filter(Boolean).join(' · '))}</span>
          <span class="cf-mono cf-help">${esc(d.pid)}</span></span>
        </button>`).join('') : '<div class="cf-help">Nic nenalezeno.</div>';
    } catch (e) {
      box.innerHTML = `<div class="cf-warn">Chyba: ${esc(e.message)}</div>`;
    }
  }

  /** Top-level documents by title / author / UUID (public search API). */
  async function searchDocuments(term, rows = 30) {
    const t = term.trim();
    let q;
    if (/^(uuid:)?[0-9a-f-]{36}$/i.test(t)) q = `pid:"${CfgUtil.cleanPid(t)}"`;
    else {
      const safe = t.replace(/[\\+\-!():^[\]"{}~*?|&/]/g, ' ').trim().toLowerCase().split(/\s+/).filter(Boolean);
      q = safe.map(w => `(title.search:${w}* OR authors.search:${w}*)`).join(' AND ') || '*:*';
    }
    const data = await API.search({
      q, rows, sort: 'score desc',
      fl: 'pid,model,root.title,title.search,authors,date.str',
      fq: t.includes('uuid:') || /^[0-9a-f-]{36}$/i.test(t) ? [] : ['model:(monograph OR periodical OR map OR graphic OR sheetmusic OR soundrecording OR collection OR archive OR manuscript OR convolute OR monographunit OR periodicalvolume OR periodicalitem)'],
    });
    return (data.response?.docs || []).map(d => ({
      pid: d.pid,
      model: d.model,
      title: d['title.search'] || d['root.title'] || d.pid,
      authors: [].concat(d.authors || []).slice(0, 2).join(', '),
      date: d['date.str'] || '',
    }));
  }

  async function _loadCollections() {
    const box = document.getElementById('cfgLinkCols');
    if (!box || box.dataset.loaded) return;
    try {
      const data = await API.getCollections();
      const docs = data.response?.docs || [];
      box.dataset.loaded = '1';
      box.innerHTML = docs.length ? docs.map(d => {
        const title = d['title.search'] || d['root.title'] || d.pid;
        return `<button class="cf-pick" data-href="/collection/${esc(d.pid)}" data-text="${esc(title)}"><b>${esc(title)}</b><span class="cf-mono">${esc(d.pid)}</span></button>`;
      }).join('') : '<div class="cf-help">Žádné sbírky.</div>';
    } catch (e) {
      box.innerHTML = `<div class="cf-warn">Chyba: ${esc(e.message)}</div>`;
    }
  }

  // ── Resources tab ─────────────────────────────────────────────────────────
  async function _resourceList(force = false) {
    if (!_resources || force) _resources = await CfgApi.listResources();
    return _resources;
  }

  /** Where in the three configs a resource is referenced (for the list and delete warnings). */
  function _usage() {
    const map = new Map();
    const walk = (node, section, path) => {
      if (typeof node === 'string') {
        const key = CfgApi.keyFromUrl(node);
        if (key && /ui-config\/resources\//.test(node)) {
          if (!map.has(key)) map.set(key, []);
          map.get(key).push(`${section}: ${path}`);
        }
      } else if (Array.isArray(node)) node.forEach((v, i) => walk(v, section, `${path}[${i}]`));
      else if (node && typeof node === 'object') Object.entries(node).forEach(([k, v]) => walk(v, section, path ? `${path}.${k}` : k));
    };
    CfgState.SECTIONS.forEach(s => walk(CfgState.draft(s), s, ''));
    return map;
  }

  async function renderResources(root) {
    root.innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám soubory…</div>';
    let list;
    try { list = await _resourceList(true); }
    catch (e) { root.innerHTML = `<div class="cf-warn">Soubory nelze načíst: ${esc(e.message)}</div>`; return; }
    const usage = _usage();
    const filter = (root.dataset.filter || '').toLowerCase();
    const rows = list
      .filter(r => !filter || r.resourceKey.toLowerCase().includes(filter))
      .sort((a, b) => a.resourceKey.localeCompare(b.resourceKey))
      .map(r => {
        const isHtml = /html/.test(r.contentType || '') || /\.html?$/i.test(r.resourceKey);
        const isImg = /^image\//.test(r.contentType || '');
        const used = usage.get(r.resourceKey) || [];
        const url = CfgApi.resourceUrl(r.resourceKey);
        return `<tr>
          <td class="cf-res-ico">${isImg ? `<img src="${esc(url)}" alt="" loading="lazy">` : (isHtml ? '📄' : '📦')}</td>
          <td><div class="cf-mono">${esc(r.resourceKey)}</div><div class="cf-help">${esc(r.contentType || '')}</div></td>
          <td>${used.length ? `<span class="badge b-pub" title="${esc(used.join('\n'))}">použito ${used.length}×</span>` : '<span class="cf-help">nepoužito</span>'}</td>
          <td class="cf-res-act">
            ${isHtml ? `<button class="btn btn-primary btn-sm" data-res-edit="${esc(r.resourceKey)}">✏️ Upravit</button>` : ''}
            <button class="btn btn-ghost btn-sm" data-res-copy="${esc(url)}" title="Kopírovat adresu">🔗</button>
            <a class="btn btn-ghost btn-sm" href="${esc(url)}" target="_blank" rel="noopener" title="Zobrazit">👁</a>
            <button class="btn btn-danger btn-sm admin-action" data-res-del="${esc(r.resourceKey)}" title="Smazat">🗑</button>
          </td></tr>`;
      }).join('');
    root.innerHTML = `
      <div class="cf-toolbar">
        <input class="input" id="cfgResFilter" placeholder="Filtrovat podle názvu…" value="${esc(root.dataset.filter || '')}" style="min-width:260px">
        <span style="flex:1"></span>
        <button class="btn btn-ghost btn-sm admin-action" id="cfgResNewPage">＋ Nová stránka</button>
        <button class="btn btn-ghost btn-sm admin-action" id="cfgResUpload">⬆ Nahrát soubory</button>
      </div>
      <div class="cf-help" style="margin:6px 0 12px">HTML stránky a obrázky uložené v Krameriu (${list.length}). Odkazy na ně vkládejte do konfigurace pomocí tlačítek u jednotlivých polí.</div>
      <div class="table-wrap"><table class="cf-res-table"><tbody>${rows || '<tr><td colspan="4" class="cf-help" style="padding:16px">Zatím tu nic není.</td></tr>'}</tbody></table></div>`;

    const f = document.getElementById('cfgResFilter');
    f.oninput = () => { root.dataset.filter = f.value; clearTimeout(f._t); f._t = setTimeout(() => renderResources(root), 250); };
    document.getElementById('cfgResUpload').onclick = () => _uploadFiles(root);
    document.getElementById('cfgResNewPage').onclick = () => _newStandalonePage(root);
    root.onclick = e => {
      const ed = e.target.closest('[data-res-edit]');
      if (ed) return openPage(CfgApi.resourceUrl(ed.dataset.resEdit));
      const cp = e.target.closest('[data-res-copy]');
      if (cp) { navigator.clipboard?.writeText(cp.dataset.resCopy); return UI.toast('Adresa zkopírována', 'success'); }
      const del = e.target.closest('[data-res-del]');
      if (del) {
        const key = del.dataset.resDel;
        const used = usage.get(key) || [];
        UI.confirm('Smazat soubor?',
          `${key}${used.length ? `\n\nPOZOR: soubor je použitý v konfiguraci (${used.join(', ')}). Po smazání se tam zobrazí prázdná stránka.` : ''}`,
          async () => {
            try { await CfgApi.deleteResource(key); UI.toast('Smazáno', 'success'); renderResources(root); }
            catch (err) { UI.toast('Chyba: ' + err.message, 'error'); }
          }, '🗑 Smazat');
      }
    };
  }

  function _uploadFiles(root) {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
    input.onchange = async () => {
      const files = [...input.files];
      let ok = 0;
      for (const file of files) {
        const folder = /^image\//.test(file.type) ? 'img' : (/\.html?$/i.test(file.name) ? 'html' : 'files');
        const key = `${CfgUtil.slugKey(CfgUtil.libCode())}/${folder}/${CfgUtil.slugKey(file.name)}`;
        try { await CfgApi.putResourceBytes(key, new Uint8Array(await file.arrayBuffer()), file.type || CfgUtil.contentTypeFor(file.name)); ok++; }
        catch (e) { UI.toast(`${file.name}: ${e.message}`, 'error'); }
      }
      if (ok) UI.toast(`Nahráno ${ok} souborů ✓`, 'success');
      renderResources(root);
    };
    input.click();
  }

  function _newStandalonePage(root) {
    const name = prompt('Název nové stránky (např. "navstevni-rad.cs"):', 'nova-stranka.cs');
    if (!name) return;
    const key = `${CfgUtil.slugKey(CfgUtil.libCode())}/html/${CfgUtil.slugKey(name.replace(/\.html?$/i, ''))}.html`;
    CfgApi.putResourceText(key, '<h2>Nadpis stránky</h2>\n<p>Text stránky…</p>\n', 'text/html; charset=utf-8')
      .then(() => { _resources = null; renderResources(root); openPage(CfgApi.resourceUrl(key)); })
      .catch(e => UI.toast('Chyba: ' + e.message, 'error'));
  }

  return { openPage, savePage, closePage, createPageInto, uploadImageInto, openLinkPicker, searchDocuments, renderResources };
})();
window.CfgEditor = CfgEditor;
