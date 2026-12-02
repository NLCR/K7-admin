/**
 * assets/js/cfg-general.js
 * Obecná konfigurace klienta (ui-config/general = config-main.json).
 */

var CfgGeneral = (() => {
  const F = CfgForm;
  const S = 'general';
  const esc = CfgUtil.esc;

  const DOCTYPES = [
    ['monograph', 'Monografie'], ['periodical', 'Periodika'], ['map', 'Mapy'], ['graphic', 'Grafiky'],
    ['sheetmusic', 'Hudebniny'], ['soundrecording', 'Zvukové nahrávky'], ['manuscript', 'Rukopisy'],
    ['archive', 'Archiválie'], ['article', 'Články'], ['collection', 'Sbírky'], ['convolute', 'Konvoluty'],
    ['picture', 'Obrázky'], ['page', 'Strany'], ['internalpart', 'Vnitřní části'], ['supplement', 'Přílohy'],
    ['monographunit', 'Svazky monografií'], ['periodicalvolume', 'Ročníky'], ['periodicalitem', 'Čísla'],
    ['track', 'Skladby'], ['soundunit', 'Zvukové jednotky'], ['oldprint', 'Staré tisky'],
  ];

  const GROUPS = [
    { id: 'g-app', icon: '🏛', title: 'Knihovna', desc: 'Název, logo a kontakt', render: () => F.grid(
      F.langtext(S, 'app.name', 'Název knihovny', { required: true, help: 'Zobrazuje se v hlavičce a v titulku záložky prohlížeče.' }),
      F.text(S, 'app.code', 'Kód knihovny', { required: true, mono: true, placeholder: 'nkp', help: 'Zkratka instance (sigla), např. nkp. Používá se i pro názvy nahraných souborů.' }),
      F.text(S, 'app.contactEmail', 'Kontaktní e-mail', { type: 'email', placeholder: 'info@knihovna.cz', help: 'Zobrazuje se návštěvníkům u chybových hlášek a v nápovědě.' }),
      F.image(S, 'app.logo', 'Logo', { help: 'Logo v hlavičce; používá se i jako ikona záložky.' }),
      F.image(S, 'app.logoDark', 'Logo pro tmavý režim', { help: 'Nepovinné — bez něj se použije běžné logo.' }),
      F.text(S, 'app.adminClientUrl', 'Adresa administrace', { type: 'url', placeholder: 'https://admin.kramerius…', help: 'Odkaz „Administrace“ v menu přihlášeného správce.' }),
    ) },
    { id: 'g-notice', icon: '📢', title: 'Oznámení', desc: 'Proužek nahoře na webu', render: () => `
      <div class="cf-callout">Oznámení se zobrazí <b>všem návštěvníkům</b> úplně nahoře na webu, jakmile konfiguraci uložíte. Pro skrytí text smažte.</div>
      ${F.grid(
        F.langtext(S, 'notice.text', 'Text oznámení', { help: 'Prostý text, bez HTML. Prázdné = žádné oznámení.' }),
        F.select(S, 'notice.level', 'Vzhled', [['info', 'Informace (barva aplikace)'], ['warning', 'Upozornění (oranžová)']], { emptyLabel: 'Informace (výchozí)' }),
      )}<div class="cf-switches">${F.bool(S, 'notice.dismissible', 'Návštěvník může oznámení zavřít', { dflt: true })}</div>` },
    { id: 'g-api', icon: '🔌', title: 'Připojení ke službám', desc: 'Kramerius API, citace, PDF, georeference', render: () => F.grid(
      F.text(S, 'api.baseUrl', 'Kramerius API', { type: 'url', required: true, mono: true, placeholder: 'https://api.knihovna.cz/search/api/client', help: 'Adresa klientského API Krameria (bez /v7.0).' }),
      F.text(S, 'api.citationUrl', 'Služba citací', { type: 'url', mono: true, placeholder: 'https://citace.…/api/v1' }),
      F.text(S, 'api.pdfServer', 'PDF server', { type: 'url', mono: true, placeholder: 'https://…/pdf', help: 'Předgenerovaná PDF celých dokumentů (nepovinné).' }),
      F.text(S, 'api.georefUrl', 'Georeference (Allmaps)', { type: 'url', mono: true }),
      F.text(S, 'api.aiProxyUrl', 'AI proxy (starší)', { type: 'url', mono: true, help: 'Jen pro starší nasazení; běžně nechte prázdné.' }),
    ) },
    { id: 'g-i18n', icon: '🌐', title: 'Jazyky', desc: 'Jazyky rozhraní', render: () => {
      const langs = CfgUtil.langs();
      return F.grid(
        F.multi(S, 'i18n.supportedLanguages', 'Nabízené jazyky', langs, { help: 'Podle nich se v celé administraci nabízí překlady textů.' }),
        F.select(S, 'i18n.defaultLanguage', 'Výchozí jazyk', langs, { allowEmpty: false }),
        F.select(S, 'i18n.fallbackLanguage', 'Náhradní jazyk', langs, { allowEmpty: false, help: 'Použije se, když text v jazyce návštěvníka chybí.' }),
      );
    } },
    { id: 'g-features', icon: '🧩', title: 'Funkce', desc: 'Co klient nabízí', render: () => `<div class="cf-switches">
      ${F.bool(S, 'features.keycloak', 'Přihlašování', { dflt: true, help: 'Přihlášení čtenářů (Keycloak / eduID).' })}
      ${F.bool(S, 'features.folders', 'Moje seznamy', { dflt: true, help: 'Čtenáři si ukládají dokumenty do vlastních seznamů.' })}
      ${F.bool(S, 'features.ai', 'AI funkce', { dflt: true, help: 'Překlad, shrnutí, předčítání a oprava textu.' })}
      ${F.bool(S, 'features.mapSearch', 'Vyhledávání na mapě', { dflt: true })}
      ${F.bool(S, 'features.georef', 'Georeferencované mapy', { dflt: true })}
      ${F.bool(S, 'features.showExportHistory', 'Historie stahování', { dflt: false, help: 'Položka „Historie stahování“ v menu uživatele.' })}
      ${F.bool(S, 'features.librarySwitch', 'Přepínání knihoven (jen testování)', { dflt: false })}
      </div>${F.grid(F.select(S, 'features.mapProvider', 'Mapový podklad', [['allmaps', 'Allmaps'], ['google', 'Google Maps']]))}` },
    { id: 'g-export', icon: '⬇', title: 'Export dokumentů', desc: 'Formáty v panelu Export', render: () => `<div class="cf-switches">
      ${F.bool(S, 'export.print', 'Tisk', { dflt: true })}
      ${F.bool(S, 'export.pdf', 'PDF', { dflt: true })}
      ${F.bool(S, 'export.jpeg', 'Obrázky JPEG', { dflt: true })}
      ${F.bool(S, 'export.epub', 'EPUB', { dflt: true })}
      ${F.bool(S, 'export.txt', 'Text (TXT)', { dflt: true })}
      ${F.bool(S, 'export.enrichWithAI', 'Obohacení textu pomocí AI při exportu', { dflt: false })}
      </div><div class="cf-help">Co z toho smí čtenář u konkrétního dokumentu, určují i licence (záložka Licence).</div>` },
    { id: 'g-viewer', icon: '🖼', title: 'Prohlížeč', desc: 'Režimy a tlačítka prohlížeče', render: () => F.grid(
      F.select(S, 'viewer.defaultMode', 'Výchozí režim', [['single', 'Jedna strana'], ['book', 'Kniha (dvojstrana)']], { allowEmpty: false }),
      F.multi(S, 'viewer.availableModes', 'Dostupné režimy', [['single', 'Jedna strana'], ['book', 'Kniha (dvojstrana)']]),
    ) + `<div class="cf-switches">${F.bool(S, 'viewer.rememberLastMode', 'Pamatovat si poslední režim čtenáře', { dflt: true })}</div>
      <div class="cf-subttl">Tlačítka na liště prohlížeče</div><div class="cf-switches">
      ${[['zoomIn', 'Přiblížit'], ['zoomOut', 'Oddálit'], ['fitToScreen', 'Přizpůsobit obrazovce'], ['fitToWidth', 'Přizpůsobit šířce'],
         ['fullscreen', 'Celá obrazovka'], ['scrollMode', 'Plynulé posouvání'], ['bookMode', 'Režim knihy'], ['rotate', 'Otočit'], ['selectArea', 'Výběr oblasti']]
        .map(([k, l]) => F.bool(S, `viewer.controls.${k}`, l, { dflt: true })).join('')}</div>
      <div class="cf-subttl">Co lze dělat s vybranou oblastí strany</div><div class="cf-switches">
      ${[['text', 'Zobrazit text'], ['export', 'Exportovat výřez'], ['share', 'Sdílet výřez'], ['ai', 'AI (předčítání, překlad, shrnutí)']]
        .map(([k, l]) => F.bool(S, `viewer.selectionControls.${k}`, l, { dflt: true })).join('')}</div>` },
    { id: 'g-search', icon: '🔎', title: 'Vyhledávání', desc: 'Typy dokumentů a filtry', render: () => F.grid(
      F.multi(S, 'search.doctypes', 'Typy dokumentů ve vyhledávání', DOCTYPES, { allowCustom: true, help: 'Pořadí odpovídá pořadí v nabídce filtru.' }),
      F.lines(S, 'search.filters', 'Filtry v postranním panelu', { placeholder: 'jeden filtr na řádek (nechte prázdné pro výchozí)', help: 'Nepovinné; prázdné = výchozí sada filtrů klienta.' }),
      F.number(S, 'search.facetThreads', 'Paralelní výpočet filtrů (facet.threads)', { help: '-1 = vlákno pro každý filtr; prázdné = nepoužívat.' }),
    ) },
    { id: 'g-pages', icon: '📄', title: 'Stránky pro návštěvníky', desc: 'O projektu, podmínky užití…', render: _renderPages },
    { id: 'g-footer', icon: '🦶', title: 'Patička', desc: 'HTML patička webu', render: () =>
      F.htmlPage(S, 'footer', 'Obsah patičky', { keyBase: 'footer/footer', help: 'Bez patičky se žádná nezobrazí.' }) },
    { id: 'g-integrations', icon: '📈', title: 'Analytika a mapy', desc: 'Google Analytics, Matomo, Google Maps', render: () => `<div class="cf-switches">
      ${F.bool(S, 'integrations.analytics.enabled', 'Měření návštěvnosti', { dflt: false })}
      ${F.bool(S, 'integrations.googleMaps.enabled', 'Google Maps', { dflt: false })}</div>` + F.grid(
      F.select(S, 'integrations.analytics.provider', 'Nástroj', [['ga4', 'Google Analytics 4'], ['matomo', 'Matomo']]),
      F.text(S, 'integrations.analytics.measurementId', 'GA4 Measurement ID', { mono: true, placeholder: 'G-XXXXXXXXXX' }),
      F.text(S, 'integrations.analytics.matomoUrl', 'Matomo URL', { type: 'url', mono: true }),
      F.text(S, 'integrations.analytics.matomoSiteId', 'Matomo Site ID', { mono: true }),
      F.text(S, 'integrations.googleMaps.apiKey', 'Google Maps API klíč', { mono: true }),
      F.text(S, 'integrations.clientId', 'Identifikátor klienta', { mono: true, help: 'Anonymní identifikátor instance pro statistiky a služby.' }),
    ) },
    { id: 'g-ai', icon: '🤖', title: 'AI služby', desc: 'Jazykový model a předčítání', render: () =>
      `<div class="cf-subttl">Jazykový model (překlad, shrnutí, oprava textu)</div>` + F.grid(
        F.select(S, 'ai.llm.provider', 'Poskytovatel', [['qwen', 'Vlastní server (OpenAI kompatibilní, Qwen)'], ['trinera', 'Trinera']]),
        F.text(S, 'ai.llm.baseUrl', 'Adresa API', { type: 'url', mono: true, placeholder: 'https://…/ai/v1' }),
        F.text(S, 'ai.llm.model', 'Model', { mono: true, placeholder: 'Qwen/Qwen3.5-9B' }),
        F.select(S, 'ai.llm.auth', 'Ověření', [['none', 'Žádné (chráněno sítí / proxy)'], ['kramerius', 'Token přihlášeného čtenáře']]),
      ) + `<div class="cf-subttl">Předčítání (Piper)</div>` + F.grid(
        F.text(S, 'ai.tts.baseUrl', 'Adresa API', { type: 'url', mono: true }),
        F.text(S, 'ai.tts.voice', 'Hlas', { mono: true, placeholder: 'auto', help: '„auto“ zvolí hlas podle jazyka textu.' }),
        F.select(S, 'ai.tts.auth', 'Ověření', [['none', 'Žádné'], ['kramerius', 'Token přihlášeného čtenáře']]),
        F.text(S, 'ai.apiBaseUrl', 'Starší AI proxy', { type: 'url', mono: true, help: 'Jen pro starší konfigurace.' }),
      ) },
    { id: 'g-other', icon: '⚙', title: 'Ostatní', desc: 'Cookie lišta, zámky', render: () =>
      `<div class="cf-switches">${F.bool(S, 'ui.cookiebar', 'Cookie lišta při první návštěvě', { dflt: true })}</div>
      <div class="cf-subttl">Zámkové licence (výpůjčka jednomu čtenáři)</div>` + F.grid(
        F.number(S, 'locks.idleTimeoutSec', 'Uvolnit po nečinnosti (s)', { min: 30, placeholder: '600', help: 'Po této době bez aktivity se dokument uvolní dalšímu čtenáři.' }),
        F.number(S, 'locks.warningSec', 'Varovat předem (s)', { min: 5, placeholder: '60' }),
      ) },
    { id: 'g-json', icon: '{ }', title: 'Pokročilé: celý JSON', desc: 'Pro klíče, které formulář nepokrývá', open: false, render: () =>
      F.json(S, '', 'config-main.json', { rows: 24, help: 'Změny se projeví po opuštění pole. Neplatný JSON se neuloží.' }) },
  ];

  function _renderPages() {
    const pages = CfgState.draft(S).pages || [];
    const cards = pages.map((p, i) => `
      <div class="cf-card">
        <div class="cf-card-hdr">
          <b>${esc(CfgUtil.label(p.label, p.id || '(bez názvu)'))}</b>
          <span class="cf-mono cf-help">/pages/${esc(p.id || '')}</span>
          <span style="flex:1"></span>
          ${_moveBtns('pages', i, pages.length)}
          <button class="btn btn-danger btn-sm btn-icon" data-gen-del="${i}" title="Odebrat stránku z konfigurace">🗑</button>
        </div>
        ${F.grid(
          F.text(S, `pages.${i}.id`, 'Adresa stránky', { required: true, mono: true, help: `Stránka bude na adrese /pages/<id>.` }),
          F.langtext(S, `pages.${i}.label`, 'Název (v menu)'),
        )}
        <div class="cf-switches">${F.bool(S, `pages.${i}.showInHeader`, 'Zobrazit v hlavičce', { dflt: false })}</div>
        ${F.htmlPage(S, `pages.${i}.content`, 'Obsah', { keyBase: `pages/${p.id || 'stranka'}`, multi: true, help: 'Stránka může mít v jednom jazyce víc částí (zobrazí se pod sebou).' })}
      </div>`).join('');
    return `${cards || '<div class="cf-help">Zatím žádné stránky.</div>'}
      <button class="btn btn-ghost btn-sm" data-gen-add-page>＋ Přidat stránku</button>`;
  }

  function _moveBtns(listPath, i, len) {
    return `<button class="btn btn-ghost btn-sm btn-icon" data-gen-move="${listPath}|${i}|-1" ${i === 0 ? 'disabled' : ''} title="Posunout výš">↑</button>
      <button class="btn btn-ghost btn-sm btn-icon" data-gen-move="${listPath}|${i}|1" ${i === len - 1 ? 'disabled' : ''} title="Posunout níž">↓</button>`;
  }

  function render(root) {
    const draft = CfgState.draft(S);
    const nav = GROUPS.map(g => `<a href="#${g.id}" class="cf-nav-item" data-goto="${g.id}">${g.icon} ${g.title}</a>`).join('');
    root.innerHTML = `
      <div class="cf-split">
        <nav class="cf-nav">${nav}</nav>
        <div class="cf-main">
          ${!Object.keys(draft).length ? `<div class="cf-callout">V Krameriu zatím obecná konfigurace není. Vyplňte ji zde, nebo ji naimportujte z lokální konfigurace (záložka <b>Import</b>).</div>` : ''}
          ${GROUPS.map(g => F.group(g.title, g.render(), { icon: g.icon, desc: g.desc, id: g.id, open: g.open !== false })).join('')}
        </div>
      </div>`;
    root.onclick = e => {
      const go = e.target.closest('[data-goto]');
      if (go) { e.preventDefault(); const el = document.getElementById(go.dataset.goto); el.open = true; el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      if (e.target.closest('[data-gen-add-page]')) {
        const d = CfgState.draft(S);
        d.pages = d.pages || [];
        d.pages.push({ id: 'nova-stranka', label: { cs: 'Nová stránka' }, content: {}, showInHeader: false });
        CfgState.changed(); Config.rerender(); return;
      }
      const del = e.target.closest('[data-gen-del]');
      if (del) {
        const i = +del.dataset.genDel;
        UI.confirm('Odebrat stránku?', 'Stránka zmizí z webu i z menu. Soubory s obsahem zůstanou v záložce Stránky a soubory.', () => {
          CfgState.draft(S).pages.splice(i, 1); CfgState.changed(); Config.rerender();
        }, 'Odebrat');
        return;
      }
      const mv = e.target.closest('[data-gen-move]');
      if (mv) {
        const [list, i, d] = mv.dataset.genMove.split('|');
        const arr = CfgUtil.get(CfgState.draft(S), list);
        const a = +i, b = a + +d;
        [arr[a], arr[b]] = [arr[b], arr[a]];
        CfgState.changed(); Config.rerender();
      }
    };
  }

  /** Warnings shown before saving (not blocking). */
  function validate() {
    const d = CfgState.draft(S) || {};
    const w = [];
    if (!d.app?.code) w.push('Chybí kód knihovny (Knihovna → Kód).');
    if (!d.app?.name || !CfgUtil.label(d.app.name)) w.push('Chybí název knihovny.');
    if (!d.api?.baseUrl) w.push('Chybí adresa Kramerius API (Připojení).');
    const langs = d.i18n?.supportedLanguages || [];
    if (d.i18n?.defaultLanguage && langs.length && !langs.includes(d.i18n.defaultLanguage)) w.push('Výchozí jazyk není mezi nabízenými jazyky.');
    (d.pages || []).forEach((p, i) => { if (!p.id) w.push(`Stránka č. ${i + 1} nemá adresu (id).`); });
    if (d.notice && !d.notice.text) delete d.notice;
    return w;
  }

  return { render, validate };
})();
window.CfgGeneral = CfgGeneral;
