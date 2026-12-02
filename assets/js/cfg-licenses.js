/**
 * assets/js/cfg-licenses.js
 * Nastavení licencí pro klienta (ui-config/licenses = config-licenses.json):
 * licence z Krameria + jejich názvy, povolené akce, informační lišta, vodoznak
 * a HTML stránky pro návštěvníky (přístup zamítnut, návod, informace).
 */

var CfgLicenses = (() => {
  const F = CfgForm;
  const S = 'licenses';
  const esc = CfgUtil.esc;

  const ACTIONS = [
    ['pdf', 'Stáhnout PDF'], ['print', 'Tisk'], ['jpeg', 'Obrázek v plném rozlišení'], ['text', 'Text (OCR) a AI funkce'],
    ['textMode', 'Textový režim prohlížeče'], ['citation', 'Citace'], ['metadata', 'Metadata (MODS)'], ['share', 'Sdílení'],
    ['selection', 'Výběr oblasti na stránce'], ['crop', 'Výřez (IIIF URL)'],
  ];
  const ACCESS = [['open', 'Volně (kdokoli)'], ['login', 'Po přihlášení'], ['terminal', 'Jen ve studovně (terminál)']];
  const PAGES = [
    ['unauthenticated', 'Nepřihlášený čtenář', 'Zobrazí se, když čtenář není přihlášen a k dokumentu nemá přístup.'],
    ['unauthorized', 'Přihlášený bez oprávnění', 'Čtenář je přihlášen, ale licenci nesplňuje (např. neověřený účet).'],
    ['available', 'Dokument je dostupný', 'Informace o licenci pro čtenáře, který přístup má.'],
  ];

  let _selected = null;   // index in licenses[]

  function _d() {
    const d = CfgState.draft(S);
    return d;
  }

  function _apiLicenses() {
    return (State.get('licenses') || []).map(l => ({ id: l.name || l.id, desc: l.description || '' })).filter(l => l.id);
  }

  function render(root) {
    const d = _d();
    const api = _apiLicenses();
    const apiIds = new Set(api.map(l => l.id));
    const confIds = new Set((d.licenses || []).map(l => l.id));
    if (_selected !== null && !(d.licenses || [])[_selected]) _selected = null;

    const list = (d.licenses || []).map((l, i) => {
      const variant = !!l.base;
      const inApi = apiIds.has(l.id) || variant;
      return `<button class="cf-lic ${i === _selected ? 'on' : ''}" data-lic-sel="${i}">
        <span class="cf-lic-main"><b>${esc(CfgUtil.label(l.label, l.id))}</b>
          <span class="cf-mono cf-help">${esc(l.id)}${variant ? ` · varianta ${esc(l.base)}` : ''}</span></span>
        <span class="cf-lic-badges">
          <span class="badge ${l.accessType === 'open' ? 'b-pub' : (l.accessType === 'terminal' ? 'b-onsite' : 'b-dnnto')}">${esc((ACCESS.find(a => a[0] === l.accessType) || ['', l.accessType || '?'])[1])}</span>
          ${inApi ? '' : '<span class="badge b-none" title="Licence s tímto id v Krameriu není — zkontrolujte překlep.">není v Krameriu</span>'}
        </span>
      </button>`;
    }).join('');
    const missing = api.filter(l => !confIds.has(l.id));

    root.innerHTML = `
      <div class="cf-split cf-split-lic">
        <div class="cf-lic-col">
          <div class="cf-subttl">Licence v klientovi <span class="cf-help">(pořadí = pořadí ve filtrech)</span></div>
          <div class="cf-lic-list">${list || '<div class="cf-help">Zatím žádné.</div>'}</div>
          ${missing.length ? `<div class="cf-subttl" style="margin-top:16px">V Krameriu bez nastavení</div>
            <div class="cf-help" style="margin-bottom:6px">Klient je zobrazí jen s technickým názvem. Klikněte pro nastavení.</div>
            ${missing.map(l => `<button class="cf-lic cf-lic-missing" data-lic-add="${esc(l.id)}" data-desc="${esc(l.desc)}">
              <span class="cf-lic-main"><b>＋ ${esc(l.id)}</b><span class="cf-help">${esc(l.desc)}</span></span></button>`).join('')}` : ''}
          <div class="cf-row" style="margin-top:10px;flex-wrap:wrap">
            <button data-requires="a_rights_edit" class="btn btn-primary btn-sm admin-action" data-lic-new-kr title="Založí novou licenci v Krameriu">＋ Nová licence v Krameriu</button>
            <button class="btn btn-ghost btn-sm" data-lic-add-custom title="Nastavení pro licenci, která v Krameriu už je, nebo varianta pro knihovnu (CDK)">＋ Jiná / varianta…</button>
          </div>
          ${F.group('Výchozí akce pro všechny licence', _defaultsForm(), { icon: '⚖', open: false, desc: 'Základ, který jednotlivé licence přepisují' })}
        </div>
        <div class="cf-lic-detail">${_selected === null ? _placeholder() : _detail(_selected, apiIds)}</div>
      </div>`;

    root.onclick = e => {
      const sel = e.target.closest('[data-lic-sel]');
      if (sel) { _selected = +sel.dataset.licSel; return render(root); }
      const add = e.target.closest('[data-lic-add]');
      if (add) {
        (d.licenses ||= []).push({ id: add.dataset.licAdd, accessType: 'login', label: { cs: add.dataset.desc || add.dataset.licAdd }, actions: {} });
        _selected = (d.licenses || []).length - 1;
        CfgState.changed(); return render(root);
      }
      if (e.target.closest('[data-lic-add-custom]')) {
        const id = prompt('Id licence (přesně jako v Krameriu), nebo varianta ve tvaru <licence>__<knihovna>:');
        if (!id) return;
        const entry = { id: id.trim(), accessType: 'login', label: { cs: id.trim() }, actions: {} };
        const m = entry.id.match(/^(.+)__([^_].*)$/);
        if (m) { entry.base = m[1]; delete entry.accessType; }
        (d.licenses ||= []).push(entry);
        _selected = (d.licenses || []).length - 1;
        CfgState.changed(); return render(root);
      }
      const mv = e.target.closest('[data-lic-move]');
      if (mv) {
        const a = _selected, b = a + +mv.dataset.licMove;
        if (b < 0 || b >= (d.licenses || []).length) return;
        [(d.licenses || [])[a], (d.licenses || [])[b]] = [(d.licenses || [])[b], (d.licenses || [])[a]];
        _selected = b; CfgState.changed(); return render(root);
      }
      if (e.target.closest('[data-lic-del]')) {
        const l = (d.licenses || [])[_selected];
        UI.confirm('Odebrat nastavení licence?', `${l.id}: klient pak licenci zobrazí jen s technickým názvem a s výchozími akcemi. Licence v Krameriu zůstává.`, () => {
          (d.licenses || []).splice(_selected, 1); _selected = null; CfgState.changed(); render(root);
        }, 'Odebrat');
        return;
      }
      const opt = e.target.closest('[data-lic-toggle]');
      if (opt) {
        const [key, on] = opt.dataset.licToggle.split('|');
        const l = (d.licenses || [])[_selected];
        if (on === '1') l[key] = _blank(key, l); else delete l[key];
        CfgState.changed(); return render(root);
      }
      if (e.target.closest('[data-lic-new-kr]')) {
        return KRights.openLicenseEditor({ onSaved: lic => {
          // A new Kramerius licence gets its reader-facing settings here right away.
          const list = (d.licenses ||= []);
          let i = list.findIndex(x => x.id === lic.name);
          if (i === -1) { list.push({ id: lic.name, accessType: 'login', label: { cs: lic.description || lic.name }, actions: {} }); i = list.length - 1; CfgState.changed(); }
          _selected = i;
          render(root);
        } });
      }
    };

    // Kramerius side of the selected licence (definition, access rules), loaded async.
    const sel = _selected !== null ? (d.licenses || [])[_selected] : null;
    if (sel && !sel.base) KRights.fillLicense(root, sel.id, () => render(root));
  }

  function _blank(key, l) {
    if (key === 'bar') return { licenses: [l.id], text: { cs: '' } };
    if (key === 'watermark') return { type: 'text', staticText: { cs: CfgUtil.label(l.label, l.id) }, opacity: 0.15, rowCount: 3, colCount: 3, scale: 0.6, rotation: 30 };
    if (key === 'providedBy') return { display: true };
    return {};
  }

  function _placeholder() {
    return `<div class="cf-empty">
      <div style="font-size:2rem">⚖</div>
      <div>Vyberte licenci vlevo.</div>
      <div class="cf-help">U každé licence nastavíte název pro čtenáře, co s dokumentem smí dělat,
        informační lištu nad prohlížečem, vodoznak a stránky s informacemi pro návštěvníky.</div>
    </div>`;
  }

  function _defaultsForm() {
    return `<div class="cf-switches">${ACTIONS.map(([k, l]) => F.bool(S, `_defaults.actions.${k}`, l, { dflt: false })).join('')}</div>
      <div class="cf-help">Doporučení: ve výchozím stavu nic nepovolovat a akce otevírat u jednotlivých licencí.</div>`;
  }

  function _detail(i, apiIds) {
    const d = _d();
    const l = (d.licenses || [])[i];
    const p = `licenses.${i}`;
    const variant = !!l.base;
    const allIds = [...new Set([...(d.licenses || []).map(x => x.id), ...apiIds])].filter(Boolean).map(id => [id, id]);
    const section = (key, title, inner, help) => `
      <div class="cf-card">
        <div class="cf-card-hdr"><b>${title}</b><span style="flex:1"></span>
          <label class="cf-switch-row cf-inline"><span class="cf-help">${l[key] ? 'zapnuto' : 'vypnuto'}</span>
            <input type="checkbox" class="cf-switch" data-lic-toggle="${key}|${l[key] ? '0' : '1'}" ${l[key] ? 'checked' : ''}></label>
        </div>
        ${help ? `<div class="cf-help">${help}</div>` : ''}
        ${l[key] ? inner() : ''}
      </div>`;

    return `
      <div class="cf-lic-hdr">
        <div><div class="cf-lic-title">${esc(CfgUtil.label(l.label, l.id))}</div><div class="cf-mono cf-help">${esc(l.id)}</div></div>
        <span style="flex:1"></span>
        <button class="btn btn-ghost btn-sm btn-icon" data-lic-move="-1" title="Posunout výš" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="btn btn-ghost btn-sm btn-icon" data-lic-move="1" title="Posunout níž" ${i === (d.licenses || []).length - 1 ? 'disabled' : ''}>↓</button>
        <button class="btn btn-danger btn-sm" data-lic-del>🗑 Odebrat</button>
      </div>
      ${variant ? `<div class="cf-callout">Varianta licence <b>${esc(l.base)}</b> pro jednu knihovnu (agregátor CDK): přepisuje texty, lištu a vodoznak; akce se slučují po jednotlivých položkách.</div>` : `
      <div class="cf-card"><div class="cf-card-hdr"><b>🏛 Licence v Krameriu</b></div>
        <div data-kr-license><div class="inline-loader"><div class="loader"></div> Načítám…</div></div></div>
      <div class="cf-card"><div class="cf-card-hdr"><b>🔐 Kdo má k dokumentům přístup</b><span class="cf-help">pravidla v Krameriu · platí okamžitě, bez ukládání konfigurace</span></div>
        <div data-kr-access><div class="inline-loader"><div class="loader"></div> Načítám pravidla…</div></div></div>`}
      <div class="cf-card">
        ${F.grid(
          F.langtext(S, `${p}.label`, 'Název pro čtenáře', { required: true, help: 'V informacích o dokumentu, ve filtrech a v seznamu licencí.' }),
          variant ? F.text(S, `${p}.base`, 'Základní licence', { mono: true, required: true })
                  : F.select(S, `${p}.accessType`, 'Přístup', ACCESS, { allowEmpty: false }),
        )}
      </div>
      <div class="cf-card">
        <div class="cf-card-hdr"><b>Co smí čtenář s dokumentem dělat</b></div>
        <div class="cf-help">„Výchozí“ = podle výchozích akcí (${ACTIONS.filter(([k]) => d._defaults?.actions?.[k]).map(a => a[1]).join(', ') || 'nic povoleno'}).
          Má-li dokument víc licencí, platí ta nejpřísnější.</div>
        <div class="cf-tris">${ACTIONS.map(([k, lab]) => F.tri(S, `${p}.actions.${k}`, lab)).join('')}</div>
      </div>
      <div class="cf-card">
        <div class="cf-card-hdr"><b>Stránky pro návštěvníky</b></div>
        <div class="cf-help">Texty, které čtenář uvidí u dokumentu s touto licencí. Upravují se ve vizuálním editoru.</div>
        ${PAGES.map(([key, title, help]) => {
          const idx = (l.messagePages || []).findIndex(m => m.key === key);
          if (idx === -1) return `<div class="cf-msgpage"><div><b>${title}</b><div class="cf-help">${help}</div></div>
            <button class="btn btn-ghost btn-sm" data-lic-msg-add="${key}">＋ Přidat stránku</button></div>`;
          return `<div class="cf-msgpage cf-msgpage-on"><div><b>${title}</b><div class="cf-help">${help}</div>
              <button class="btn btn-ghost btn-sm" data-lic-msg-del="${idx}" style="margin-top:6px">Odebrat</button></div>
            ${F.htmlPage(S, `${p}.messagePages.${idx}.page`, '', { keyBase: `licenses/${l.id}-${key}` })}</div>`;
        }).join('')}
        <div class="cf-msgpage ${l.instructionPage ? 'cf-msgpage-on' : ''}"><div><b>Návod k získání přístupu</b>
          <div class="cf-help">Tlačítko „Návod“ u dokumentu — jak se k dokumentu dostat (registrace, studovna…).</div></div>
          ${F.htmlPage(S, `${p}.instructionPage`, '', { keyBase: `licenses/${l.id}-navod` })}</div>
      </div>
      ${section('bar', 'Informační lišta nad prohlížečem', () => F.grid(
        F.langtext(S, `${p}.bar.text`, 'Text lišty', { required: true }),
        F.multi(S, `${p}.bar.licenses`, 'Zobrazit u licencí', allIds, { help: 'Obvykle jen tato licence; jednou lištou lze pokrýt i víc licencí.' }),
        F.text(S, `${p}.bar.link`, 'Odkaz po kliknutí', { type: 'url', mono: true, placeholder: 'https://… nebo /pages/…' }),
        F.image(S, `${p}.bar.logo`, 'Logo na liště'),
      ), 'Pruh s textem (a logem) nad dokumentem, např. „Dílo nedostupné na trhu“.')}
      ${section('providedBy', 'Sekce „Poskytováno pod licencí“', () => `<div class="cf-switches">${F.bool(S, `${p}.providedBy.display`, 'Zobrazit v metadatech dokumentu', { dflt: true })}</div>` + F.grid(
        F.image(S, `${p}.providedBy.imageUrl`, 'Logo'),
        F.text(S, `${p}.providedBy.url`, 'Odkaz', { type: 'url', mono: true }),
      ), 'Licence se zobrazí v informacích o dokumentu (např. s logem poskytovatele).')}
      ${section('watermark', 'Vodoznak', () => F.grid(
        F.select(S, `${p}.watermark.type`, 'Druh', [['text', 'Text'], ['image', 'Obrázek']], { allowEmpty: false, rerender: true }),
        l.watermark?.type === 'image'
          ? F.image(S, `${p}.watermark.logo`, 'Obrázek vodoznaku')
          : F.langtext(S, `${p}.watermark.staticText`, 'Text vodoznaku'),
        F.number(S, `${p}.watermark.opacity`, 'Průhlednost (0–1)', { min: 0, max: 1, step: 0.05, placeholder: '0.15' }),
        F.number(S, `${p}.watermark.scale`, 'Velikost (podíl šířky buňky)', { min: 0.05, max: 1, step: 0.05, placeholder: '1' }),
        F.number(S, `${p}.watermark.rowCount`, 'Řádků', { min: 1, max: 10, placeholder: '3' }),
        F.number(S, `${p}.watermark.colCount`, 'Sloupců', { min: 1, max: 10, placeholder: '3' }),
        F.number(S, `${p}.watermark.rotation`, 'Otočení (°)', { min: -180, max: 180, placeholder: '0' }),
        F.number(S, `${p}.watermark.probability`, 'Pravděpodobnost (%)', { min: 0, max: 100, placeholder: '100' }),
        l.watermark?.type === 'image' ? '' : F.text(S, `${p}.watermark.color`, 'Barva textu', { mono: true, placeholder: 'rgba(0,0,0,0.5)' }),
      ), 'Vodoznak přes obraz stránky v prohlížeči (stránka se rozdělí na řádky × sloupce, v každé buňce jeden).')}
      ${F.group('Pokročilé: JSON této licence', F.json(S, p, '', { rows: 14 }), { icon: '{ }', open: false })}`;
  }

  /** Clicks inside the detail that need the list index (message pages). */
  function attachExtra(root) {
    root.addEventListener('click', e => {
      const add = e.target.closest('[data-lic-msg-add]');
      const del = e.target.closest('[data-lic-msg-del]');
      if (!add && !del) return;
      const l = (_d().licenses || [])[_selected];
      if (add) { l.messagePages = l.messagePages || []; l.messagePages.push({ key: add.dataset.licMsgAdd, page: {} }); }
      if (del) { l.messagePages.splice(+del.dataset.licMsgDel, 1); if (!l.messagePages.length) delete l.messagePages; }
      CfgState.changed(); render(root);
    });
  }

  function validate() {
    const d = CfgState.draft(S) || {};
    const w = [];
    const seen = new Set();
    (d.licenses || []).forEach((l, i) => {
      if (!l.id) w.push(`Licence č. ${i + 1} nemá id.`);
      else if (seen.has(l.id)) w.push(`Licence ${l.id} je v seznamu dvakrát.`);
      seen.add(l.id);
      if (!l.base && !l.accessType) w.push(`Licence ${l.id}: chybí druh přístupu.`);
      if (l.bar && !CfgUtil.label(l.bar.text)) w.push(`Licence ${l.id}: informační lišta nemá text.`);
      (l.messagePages || []).forEach(m => { if (!m.page || !Object.keys(m.page).length) w.push(`Licence ${l.id}: stránka „${m.key}“ nemá obsah.`); });
    });
    return w;
  }

  return { render, attachExtra, validate };
})();
window.CfgLicenses = CfgLicenses;
