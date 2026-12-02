/**
 * assets/js/cfg-import.js
 * Import lokální konfigurace klienta (složka public/local-config/<knihovna>)
 * do Krameria + záloha a obnova všech tří konfigurací.
 *
 * Import nahraje HTML stránky a obrázky, na které konfigurace odkazuje, jako
 * resources a odkazy v JSONu i v HTML přepíše na jejich adresy v API.
 */

var CfgImport = (() => {
  const esc = CfgUtil.esc;
  const FILES = { general: 'config-main.json', licenses: 'config-licenses.json', 'curator-lists': 'config-homepage.json' };
  const NAMES = { general: 'Obecná konfigurace', licenses: 'Licence', 'curator-lists': 'Úvodní stránka' };

  let _plan = null;

  function render(root) {
    root.innerHTML = `
      <div class="cf-main cf-main-narrow">
        <div class="cf-card">
          <div class="cf-card-hdr"><b>📥 Import z lokální konfigurace klienta</b></div>
          <div class="cf-help" style="margin-bottom:10px">Vyberte složku s konfigurací knihovny, např. <code>public/local-config/nkp</code>
            (obsahuje <code>config-main.json</code>, <code>config-licenses.json</code>, <code>config-homepage.json</code> a složky <code>html</code>, <code>img</code>).
            Nic se neuloží, dokud import nepotvrdíte.</div>
          <label class="btn btn-primary btn-sm cf-file-btn">📁 Vybrat složku…
            <input type="file" id="cfgImpDir" webkitdirectory directory multiple hidden></label>
          <label class="btn btn-ghost btn-sm cf-file-btn">📄 Vybrat jednotlivé soubory…
            <input type="file" id="cfgImpFiles" multiple hidden></label>
          <div id="cfgImpPlan" style="margin-top:14px"></div>
        </div>
        <div class="cf-card">
          <div class="cf-card-hdr"><b>💾 Záloha a obnova</b></div>
          <div class="cf-help" style="margin-bottom:10px">Záloha obsahuje všechny tři konfigurace (obecná, licence, úvodní stránka) v jednom souboru JSON. HTML stránky a obrázky zůstávají v Krameriu.</div>
          <button class="btn btn-ghost btn-sm" id="cfgBackupBtn">⬇ Stáhnout zálohu</button>
          <label class="btn btn-ghost btn-sm cf-file-btn admin-action">⬆ Obnovit ze zálohy…<input type="file" id="cfgRestore" accept=".json,application/json" hidden></label>
        </div>
      </div>`;
    document.getElementById('cfgImpDir').onchange = e => _analyze([...e.target.files]);
    document.getElementById('cfgImpFiles').onchange = e => _analyze([...e.target.files]);
    document.getElementById('cfgBackupBtn').onclick = () => downloadBackup();
    document.getElementById('cfgRestore').onchange = e => _restore(e.target.files[0]);
    if (_plan) _renderPlan();
  }

  // ── Analysis ──────────────────────────────────────────────────────────────
  async function _analyze(files) {
    if (!files.length) return;
    const box = document.getElementById('cfgImpPlan');
    box.innerHTML = '<div class="inline-loader"><div class="loader"></div> Procházím soubory…</div>';
    // Path inside the selected folder (drop the folder name itself).
    const byRel = new Map();
    let folder = '';
    files.forEach(f => {
      const full = f.webkitRelativePath || f.name;
      const parts = full.split('/');
      if (parts.length > 1) { folder = folder || parts[0]; parts.shift(); }
      byRel.set(parts.join('/'), f);
    });

    const configs = {};
    for (const [section, name] of Object.entries(FILES)) {
      const f = byRel.get(name);
      if (!f) continue;
      try { configs[section] = JSON.parse(await f.text()); }
      catch (e) { box.innerHTML = `<div class="cf-warn">${name}: neplatný JSON (${esc(e.message)})</div>`; return; }
    }
    if (!Object.keys(configs).length) {
      box.innerHTML = '<div class="cf-warn">Ve výběru není config-main.json, config-licenses.json ani config-homepage.json.</div>';
      return;
    }
    const code = CfgUtil.slugKey(configs.general?.app?.code || folder || CfgUtil.libCode());

    // References "local-config/<folder>/x" (with or without leading slash) → file x.
    const resolve = ref => {
      if (typeof ref !== 'string') return null;
      const m = ref.match(/^\/?local-config\/(.+)$/);
      if (!m) return null;
      let rel = m[1];
      if (byRel.has(rel)) return rel;
      const i = rel.indexOf('/');
      if (i > 0 && byRel.has(rel.slice(i + 1))) return rel.slice(i + 1);
      return null;
    };
    const uploads = new Map();   // rel → key
    const unresolved = new Set();
    const walk = node => {
      if (typeof node === 'string') {
        if (/^\/?local-config\//.test(node)) {
          const rel = resolve(node);
          if (rel) uploads.set(rel, `${code}/${CfgUtil.slugKey(rel)}`); else unresolved.add(node);
        }
      } else if (Array.isArray(node)) node.forEach(walk);
      else if (node && typeof node === 'object') Object.values(node).forEach(walk);
    };
    Object.values(configs).forEach(walk);

    // HTML pages may reference further local images.
    for (const rel of [...uploads.keys()].filter(r => /\.html?$/i.test(r))) {
      const html = await byRel.get(rel).text();
      (html.match(/\/?local-config\/[^\s"'()<>]+/g) || []).forEach(ref => {
        const r = resolve(ref);
        if (r) uploads.set(r, `${code}/${CfgUtil.slugKey(r)}`); else unresolved.add(ref);
      });
    }

    const footerFiles = [...byRel.keys()].filter(r => /^html\/footer\/footer\.[a-zA-Z-]+\.html$/.test(r));
    const unused = [...byRel.keys()].filter(r => !uploads.has(r) && !Object.values(FILES).includes(r) && !/(^|\/)\.|README|sample/i.test(r));

    let existing = {};
    try {
      for (const s of Object.keys(configs)) existing[s] = await CfgApi.getConfig(s);
    } catch (e) { existing = { _error: e.message }; }

    _plan = { folder, code, byRel, configs, uploads, unresolved: [...unresolved], footerFiles, unused, existing };
    _renderPlan();
  }

  function _renderPlan() {
    const p = _plan;
    const box = document.getElementById('cfgImpPlan');
    if (!box) return;
    const size = [...p.uploads.keys()].reduce((n, r) => n + (p.byRel.get(r)?.size || 0), 0);
    const cfgRows = Object.keys(FILES).map(s => {
      const has = !!p.configs[s];
      const ex = p.existing[s];
      const exInfo = p.existing._error ? '<span class="cf-warn">stav v Krameriu neznámý</span>'
        : (ex && Object.keys(ex).length ? '<span class="badge b-dnnto">přepíše stávající</span>' : '<span class="badge b-pub">nová</span>');
      return `<label class="cf-imp-row ${has ? '' : 'cf-dim'}">
        <input type="checkbox" data-imp-cfg="${s}" ${has ? 'checked' : 'disabled'}>
        <b>${NAMES[s]}</b> <span class="cf-mono cf-help">${FILES[s]}</span> ${has ? exInfo : '<span class="cf-help">ve výběru není</span>'}
      </label>`;
    }).join('');
    box.innerHTML = `
      <div class="cf-subttl">Co se naimportuje — knihovna <b>${esc(p.code)}</b></div>
      ${cfgRows}
      <div class="cf-imp-row">📄 <b>${p.uploads.size}</b> souborů (HTML stránky, obrázky) — ${(size / 1024 / 1024).toFixed(1)} MB,
        uloží se do Krameria jako <span class="cf-mono">${esc(p.code)}/…</span></div>
      ${p.unresolved.length ? `<div class="cf-warn">⚠ ${p.unresolved.length} odkazů na soubory, které ve výběru nejsou (zůstanou beze změny):
        <div class="cf-mono cf-help">${p.unresolved.slice(0, 8).map(esc).join('<br>')}${p.unresolved.length > 8 ? '<br>…' : ''}</div></div>` : ''}
      ${p.footerFiles.length && !p.configs.general?.footer ? `<label class="cf-imp-row"><input type="checkbox" id="cfgImpFooter">
        Použít patičku ze složky <span class="cf-mono">html/footer</span> (konfigurace ji teď nepoužívá — zkontrolujte její text)</label>` : ''}
      ${p.unused.length ? `<label class="cf-imp-row"><input type="checkbox" id="cfgImpUnused">
        Nahrát i ${p.unused.length} souborů, na které konfigurace neodkazuje (budou k dispozici v záložce Stránky a soubory)</label>` : ''}
      <div class="cf-callout">Před importem se do počítače automaticky stáhne záloha současné konfigurace z Krameria.</div>
      <div class="cf-progress" id="cfgImpProg" hidden><div class="cf-progress-bar"></div><span></span></div>
      <button class="btn btn-primary admin-action" id="cfgImpRun">📥 Importovat do Krameria</button>`;
    document.getElementById('cfgImpRun').onclick = () => {
      const chosen = [...box.querySelectorAll('[data-imp-cfg]:checked')].map(i => i.dataset.impCfg);
      if (!chosen.length) return UI.toast('Vyberte aspoň jednu konfiguraci', 'warn');
      UI.confirm('Importovat konfiguraci?',
        `Do Krameria se uloží: ${chosen.map(s => NAMES[s]).join(', ')} a ${p.uploads.size} souborů. Změny se na webu projeví hned (pokud klient čte konfiguraci z API).`,
        () => _run(chosen), '📥 Importovat');
    };
  }

  // ── Import ────────────────────────────────────────────────────────────────
  async function _run(sections) {
    const p = _plan;
    const prog = document.getElementById('cfgImpProg');
    const bar = prog.querySelector('.cf-progress-bar');
    const label = prog.querySelector('span');
    const btn = document.getElementById('cfgImpRun');
    btn.disabled = true; prog.hidden = false;

    try { await downloadBackup(); } catch (e) {
      btn.disabled = false;
      return UI.toast('Zálohu se nepodařilo vytvořit, import přerušen: ' + e.message, 'error');
    }

    const useFooter = document.getElementById('cfgImpFooter')?.checked;
    const withUnused = document.getElementById('cfgImpUnused')?.checked;
    if (useFooter) p.footerFiles.forEach(r => p.uploads.set(r, `${p.code}/${CfgUtil.slugKey(r)}`));
    if (withUnused) p.unused.forEach(r => p.uploads.set(r, `${p.code}/${CfgUtil.slugKey(r)}`));

    // local path → resource URL, for rewriting JSON values and HTML contents.
    const urlOf = new Map([...p.uploads].map(([rel, key]) => [rel, CfgApi.resourceUrl(key)]));
    const rewrite = s => s.replace(/\/?local-config\/[^\s"'()<>]+/g, ref => {
      const m = ref.match(/^\/?local-config\/(.+)$/);
      let rel = m[1];
      if (!urlOf.has(rel)) { const i = rel.indexOf('/'); rel = i > 0 ? rel.slice(i + 1) : rel; }
      return urlOf.get(rel) || ref;
    });

    const total = p.uploads.size + sections.length;
    let done = 0;
    const errors = [];
    const step = txt => { done++; bar.style.width = `${Math.round(done / total * 100)}%`; label.textContent = `${done}/${total} · ${txt}`; };

    for (const [rel, key] of p.uploads) {
      const file = p.byRel.get(rel);
      try {
        if (/\.html?$/i.test(rel)) await CfgApi.putResourceText(key, rewrite(await file.text()), 'text/html; charset=utf-8');
        else await CfgApi.putResourceBytes(key, new Uint8Array(await file.arrayBuffer()), file.type || CfgUtil.contentTypeFor(rel));
      } catch (e) { errors.push(`${rel}: ${e.message}`); }
      step(rel);
    }

    for (const s of sections) {
      const data = JSON.parse(rewrite(JSON.stringify(p.configs[s])));
      if (s === 'general' && useFooter) {
        data.footer = {};
        p.footerFiles.forEach(r => { const lang = r.match(/footer\.([a-zA-Z-]+)\.html$/)[1]; data.footer[lang] = urlOf.get(r); });
      }
      try {
        await CfgApi.saveConfig(s, data);
        CfgState.setLoaded(s, data);
      } catch (e) { errors.push(`${FILES[s]}: ${e.message}`); }
      step(FILES[s]);
    }

    btn.disabled = false;
    if (errors.length) {
      document.getElementById('cfgImpPlan').insertAdjacentHTML('beforeend',
        `<div class="cf-warn" style="margin-top:10px">Import dokončen s chybami (${errors.length}):<div class="cf-mono cf-help">${errors.slice(0, 20).map(esc).join('<br>')}</div></div>`);
      UI.toast(`Import dokončen s ${errors.length} chybami`, 'warn');
    } else {
      UI.toast('Import dokončen ✓ Konfigurace je v Krameriu.', 'success');
      _plan = null;
      Config.load('general');
    }
  }

  // ── Backup / restore ──────────────────────────────────────────────────────
  async function downloadBackup() {
    const out = { _kind: 'kramerius-ui-config-backup', _created: new Date().toISOString(), _instance: window.K7Config.adminApiBase };
    for (const s of CfgState.SECTIONS) out[s] = await CfgApi.getConfig(s);
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob),
      download: `kramerius-konfigurace-${CfgUtil.libCode()}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`,
    });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  async function _restore(file) {
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch (e) { return UI.toast('Soubor není platný JSON', 'error'); }
    if (data._kind !== 'kramerius-ui-config-backup') return UI.toast('Tohle není záloha konfigurace z této administrace', 'error');
    const present = CfgState.SECTIONS.filter(s => data[s]);
    UI.confirm('Obnovit konfiguraci ze zálohy?',
      `Záloha z ${new Date(data._created).toLocaleString('cs-CZ')} (${data._instance || '?'}). Přepíše se: ${present.map(s => NAMES[s]).join(', ')}.`,
      async () => {
        try {
          for (const s of present) { await CfgApi.saveConfig(s, data[s]); CfgState.setLoaded(s, data[s]); }
          UI.toast('Konfigurace obnovena ✓', 'success');
          Config.load('general');
        } catch (e) { UI.toast('Obnova se nezdařila: ' + e.message, 'error'); }
      }, '⬆ Obnovit');
  }

  return { render, downloadBackup };
})();
window.CfgImport = CfgImport;
