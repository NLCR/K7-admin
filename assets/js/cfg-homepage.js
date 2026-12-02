/**
 * assets/js/cfg-homepage.js
 * Úvodní stránka klienta (ui-config/curator-lists = config-homepage.json):
 *   - nadpis, podnadpis, sekce (pořadí, viditelnost, obsah)
 *   - „Úvodní seznamy“ = sekce s vybranými díly (featured-documents)
 *   - HomeList: přidání označených dokumentů z tabulky (spodní lišta)
 */

var CfgHomepage = (() => {
  const F = CfgForm;
  const S = 'curator-lists';
  const esc = CfgUtil.esc;

  // auto: the client fills the section from Kramerius by itself; only its
  // order and visibility come from the config (the title is ignored).
  // ready: false = the client renders nothing usable for this type yet.
  // Not offered at all while the client has no implementation (empty TODO
  // templates; "images" is a static mock): authors, images, map, institutions.
  const TYPES = {
    'featured-documents': { icon: '⭐', name: 'Úvodní seznam (vybraná díla)', desc: 'Karty vybraných dokumentů, autorů nebo témat.' },
    'suggested-tags':     { icon: '🏷', name: 'Návrhy hledání', desc: 'Klikací štítky pod vyhledávacím polem.' },
    'link-tiles':         { icon: '🔗', name: 'Dlaždice s odkazy', desc: 'Dlaždice vedoucí na vyhledávání (např. typy dokumentů).' },
    'periodicals':        { icon: '📰', name: 'Nejnovější periodika', auto: true,
      desc: 'Pás obálek 100 naposledy přidaných veřejných periodik (nadpis „Periodika“). Tlačítko „Více“ otevře všechna periodika ve vyhledávání.',
      link: '/search?customSearch=custom-root-model:periodical', linkText: 'všechna periodika' },
    'books':              { icon: '📚', name: 'Nejnovější knihy', auto: true,
      desc: 'Pás obálek 100 naposledy přidaných veřejných knih (nadpis „Knihy“). Tlačítko „Více“ otevře všechny knihy ve vyhledávání.',
      link: '/search?customSearch=custom-root-model:monograph', linkText: 'všechny knihy' },
    'genres':             { icon: '🎭', name: 'Žánry z katalogu', auto: true,
      desc: 'Dlaždice všech žánrů z katalogizačních záznamů s počtem dokumentů (nadpis „Žánry“). Kliknutí na dlaždici vyhledá dokumenty daného žánru.',
      link: '/search', linkText: 'vyhledávání (filtr Žánr)' },
    'document-types':     { icon: '🗂', name: 'Typy dokumentů z katalogu', auto: true,
      desc: 'Dlaždice typů dokumentů (knihy, periodika, mapy…) s počty (nadpis „Typy dokumentů“). Kliknutí vyhledá daný typ. Pro vlastní výběr a pořadí typů použijte raději „Dlaždice s odkazy“.',
      link: '/search', linkText: 'vyhledávání (filtr Typ dokumentu)' },
    // 'authors':            { icon: '✍', name: 'Autoři', auto: true, ready: false, desc: 'V klientu není naprogramovaná (je jen prázdná šablona), na webu se nic neukáže. Autory přidejte jako „Úvodní seznam“ se vzhledem karet Portréty.' },
    // 'images':             { icon: '🖼', name: 'Obrázky', auto: true, ready: false, desc: 'V klientu je jen nedokončený návrh „hledání podle obrázku“ s pevnými ukázkovými štítky (kůň, hřebec…) a obrázky; tlačítko nic nedělá. Nepoužívejte.' },
    // 'map':                { icon: '🗺', name: 'Mapa', auto: true, ready: false, desc: 'V klientu není naprogramovaná (je jen prázdná šablona), na webu se nic neukáže. Vyhledávání na mapě je dostupné v klientu samostatně.' },
    // 'institutions':       { icon: '🏛', name: 'Instituce', auto: true, ready: false, desc: 'V klientu není naprogramovaná (je jen prázdná šablona), na webu se nic neukáže.' },
  };

  let _open = new Set();   // indexes of expanded sections

  function _d() {
    const d = CfgState.draft(S);
    return d;
  }

  function sectionTitle(s, i) {
    if (TYPES[s.type]?.auto) return TYPES[s.type].name;
    const t = CfgUtil.label(s.title, '');
    return t && t !== s.type ? t : `${(TYPES[s.type] || { name: s.type }).name}${i !== undefined ? ' #' + (i + 1) : ''}`;
  }

  /** The homepage lists curators fill with documents. */
  function homeLists() {
    const d = CfgState.draft(S);
    return (d?.sections || []).map((s, i) => ({ s, i })).filter(x => x.s.type === 'featured-documents');
  }

  function render(root) {
    const d = _d();
    const cards = (d.sections || []).map((s, i) => _sectionCard(s, i, (d.sections || []).length)).join('');
    root.innerHTML = `
      <div class="cf-main cf-main-narrow">
        ${F.group('Úvodní text', F.grid(
          F.langtext(S, 'title', 'Nadpis', { help: 'Velký nadpis nad vyhledávacím polem.' }),
          F.langtext(S, 'subtitle', 'Podnadpis', { multiline: true, rows: 3 }),
        ), { icon: '🏠' })}
        ${F.group('Sekce úvodní stránky', `
          <div class="cf-callout">💡 Dokumenty do <b>úvodních seznamů</b> přidáte nejpohodlněji na záložce <b>Dokumenty</b>: označte je v tabulce
            a ve spodní liště klikněte na <b>⭐ Úvodní stránka</b>.</div>
          <div class="cf-sections">${cards || '<div class="cf-help">Zatím žádné sekce.</div>'}</div>
          <div class="cf-add-section">
            <select class="input" id="cfgHpNewType">
              <optgroup label="Sekce, které plníte vy">${Object.entries(TYPES).filter(([, t]) => !t.auto).map(([k, t]) => `<option value="${k}">${t.icon} ${esc(t.name)}</option>`).join('')}</optgroup>
              <optgroup label="Automaticky z Krameria">${Object.entries(TYPES).filter(([, t]) => t.auto && t.ready !== false).map(([k, t]) => `<option value="${k}">${t.icon} ${esc(t.name)}</option>`).join('')}</optgroup>
            </select>
            <button class="btn btn-primary btn-sm" data-hp-add>＋ Přidat sekci</button>
          </div>`, { icon: '🧱', desc: `${(d.sections || []).length} sekcí · v pořadí, v jakém se zobrazí na webu` })}
        ${F.group('Pokročilé: celý JSON', F.json(S, '', 'config-homepage.json', { rows: 22 }), { icon: '{ }', open: false })}
      </div>`;
  }

  function _sectionCard(s, i, len) {
    const t = TYPES[s.type] || { icon: '❔', name: s.type, desc: '', auto: true, ready: false };
    const open = _open.has(i);
    const hidden = s.visible === false;
    const count = s.type === 'featured-documents' ? (s.items || []).length
      : s.type === 'suggested-tags' ? (s.tags || []).length
      : s.type === 'link-tiles' ? (s.categories || []).length : null;
    return `<div class="cf-section ${hidden ? 'cf-section-hidden' : ''} ${open ? 'open' : ''}">
      <div class="cf-section-hdr" data-hp-toggle="${i}">
        <span class="cf-section-ico">${t.icon}</span>
        <span class="cf-section-ttl"><b>${esc(sectionTitle(s))}</b>
          <span class="cf-help">${t.auto ? 'Automaticky z Krameria' : esc(t.name)}${count !== null ? ` · ${count} položek` : ''}${hidden ? ' · skrytá' : ''}</span></span>
        ${t.ready === false ? '<span class="badge b-none" title="Klient tuto sekci zatím nezobrazí">⚠ v klientu nefunguje</span>' : ''}
        <span style="flex:1"></span>
        <button class="btn btn-ghost btn-sm btn-icon" data-hp-vis="${i}" title="${hidden ? 'Zobrazit' : 'Skrýt'} na webu">${hidden ? '🙈' : '👁'}</button>
        <button class="btn btn-ghost btn-sm btn-icon" data-hp-move="${i}|-1" ${i === 0 ? 'disabled' : ''} title="Výš">↑</button>
        <button class="btn btn-ghost btn-sm btn-icon" data-hp-move="${i}|1" ${i === len - 1 ? 'disabled' : ''} title="Níž">↓</button>
        <button class="btn btn-danger btn-sm btn-icon" data-hp-del="${i}" title="Smazat sekci">🗑</button>
        <span class="cf-chev">${open ? '▾' : '▸'}</span>
      </div>
      ${open ? `<div class="cf-section-body">${_sectionBody(s, i)}</div>` : ''}
    </div>`;
  }

  function _sectionBody(s, i) {
    const p = `sections.${i}`;
    const common = F.grid(
      F.langtext(S, `${p}.title`, 'Nadpis sekce'),
      F.text(S, `${p}.comment`, 'Poznámka pro správce', { help: 'Návštěvníci ji neuvidí.' }),
    );
    if (s.type === 'featured-documents') return common + F.grid(
        F.langtext(S, `${p}.buttonText`, 'Text tlačítka „Více“'),
        F.text(S, `${p}.sectionUrl`, 'Odkaz tlačítka „Více“', { mono: true, placeholder: '/search?…', help: 'Adresu vyhledávání zkopírujte z klienta.' }),
        F.select(S, `${p}.cardVariant`, 'Vzhled karet', [['default', 'Obálky dokumentů'], ['portrait', 'Portréty (autoři, témata)']], { emptyLabel: 'Obálky dokumentů (výchozí)' }),
      ) + `<div class="cf-switches">${F.bool(S, `${p}.hideIfEmpty`, 'Skrýt, když je seznam prázdný', { dflt: false })}</div>` + _items(s, i);
    if (s.type === 'suggested-tags') return common + _tags(s, i);
    if (s.type === 'link-tiles') return common + `<div class="cf-switches">${F.bool(S, `${p}.showCount`, 'Zobrazit počty dokumentů', { dflt: false })}</div>` + _tiles(s, i);
    const t = TYPES[s.type] || { desc: 'Tento typ sekce klient nezobrazí (není v něm naprogramovaný) — sekci skryjte nebo smažte.', ready: false };
    const base = (window.K7Config.publicBase || '').replace(/\/$/, '');
    return `<div class="${t.ready === false ? 'cf-warn-box' : 'cf-callout'}">
        <b>${t.ready === false ? '⚠ ' : ''}Co sekce ukáže na webu:</b> ${esc(t.desc)}
        ${t.link ? `<div style="margin-top:6px"><a href="${esc(base + t.link)}" target="_blank" rel="noopener">↗ Otevřít ${esc(t.linkText)} v klientu</a></div>` : ''}
      </div>
      <div class="cf-help">Obsah i nadpis určuje klient sám; tady nastavujete jen pořadí (šipkami) a zda se sekce zobrazí (👁).</div>
      ${F.grid(F.text(S, `sections.${i}.comment`, 'Poznámka pro správce', { help: 'Návštěvníci ji neuvidí.' }))}`;
  }

  function _items(s, i) {
    const items = s.items || [];
    const rows = items.map((it, j) => {
      const p = `sections.${i}.items.${j}`;
      const isDoc = /^uuid:/.test(it.id || '');
      const img = it.imageUrl ? F.previewUrl(it.imageUrl) : (isDoc ? CfgApi.thumbUrl(it.id) : '');
      return `<div class="cf-item">
        <div class="cf-item-thumb">${img ? `<img src="${esc(img)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : '<span>—</span>'}</div>
        <div class="cf-item-body">
          <div class="cf-item-top">
            <b data-hp-title="${i}|${j}">${esc(CfgUtil.label(it.title, isDoc ? '(název z Krameria)' : '(bez názvu)'))}</b>
            ${isDoc ? `<a class="cf-mono cf-help" href="${esc((window.K7Config.publicBase || '') + '/uuid/' + it.id)}" target="_blank" rel="noopener">${esc(it.id)} ↗</a>` : ''}
            <span style="flex:1"></span>
            <button class="btn btn-ghost btn-sm btn-icon" data-hp-imove="${i}|${j}|-1" ${j === 0 ? 'disabled' : ''}>↑</button>
            <button class="btn btn-ghost btn-sm btn-icon" data-hp-imove="${i}|${j}|1" ${j === items.length - 1 ? 'disabled' : ''}>↓</button>
            <button class="btn btn-ghost btn-sm btn-icon" data-hp-iedit="${i}|${j}" title="Upravit">✏️</button>
            <button class="btn btn-danger btn-sm btn-icon" data-hp-idel="${i}|${j}" title="Odebrat ze seznamu">✕</button>
          </div>
          ${_open.has(`${i}.${j}`) ? `<div class="cf-item-edit">${F.grid(
            F.text(S, `${p}.id`, 'UUID dokumentu', { mono: true, help: 'Prázdné = vlastní karta (např. autor nebo téma).' }),
            F.langtext(S, `${p}.title`, 'Vlastní název', { help: 'Nepovinné — jinak název z Krameria.' }),
            F.text(S, `${p}.date`, 'Datum / období', { placeholder: '1890–1938' }),
            F.text(S, `${p}.externalUrl`, 'Odkaz místo dokumentu', { mono: true, placeholder: '/search?…', help: 'Kam karta vede (jinak na dokument).' }),
            F.image(S, `${p}.imageUrl`, 'Vlastní obrázek', { folder: 'img/homepage' }),
          )}</div>` : ''}
        </div>
      </div>`;
    }).join('');
    return `<div class="cf-subttl">Položky (${items.length})</div>
      <div class="cf-items">${rows || '<div class="cf-help">Seznam je prázdný.</div>'}</div>
      <div class="cf-row" style="margin-top:8px">
        <input class="input" data-hp-search="${i}" placeholder="Přidat dokument: název, autor nebo UUID…" style="flex:1">
        <button class="btn btn-primary btn-sm" data-hp-search-go="${i}">Hledat</button>
        <button class="btn btn-ghost btn-sm" data-hp-custom="${i}" title="Karta bez dokumentu (autor, téma…)">＋ Vlastní karta</button>
      </div>
      <div class="cf-pick-list" data-hp-results="${i}"></div>`;
  }

  function _tags(s, i) {
    const tags = s.tags || [];
    return `<div class="cf-subttl">Štítky (${tags.length})</div>` + tags.map((t, j) => `
      <div class="cf-card cf-card-sm"><div class="cf-card-hdr"><b>${esc(CfgUtil.label(t.text, '(bez textu)'))}</b><span style="flex:1"></span>
        <button class="btn btn-ghost btn-sm btn-icon" data-hp-lmove="tags|${i}|${j}|-1" ${j === 0 ? 'disabled' : ''}>↑</button>
        <button class="btn btn-ghost btn-sm btn-icon" data-hp-lmove="tags|${i}|${j}|1" ${j === tags.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="btn btn-danger btn-sm btn-icon" data-hp-ldel="tags|${i}|${j}">✕</button></div>
        ${F.grid(F.langtext(S, `sections.${i}.tags.${j}.text`, 'Text štítku'),
                 F.text(S, `sections.${i}.tags.${j}.filter`, 'Vyhledávání', { mono: true, placeholder: '?query=…', help: 'Část adresy vyhledávání od otazníku (zkopírujte z klienta).' }))}
      </div>`).join('') + `<button class="btn btn-ghost btn-sm" data-hp-ladd="tags|${i}">＋ Přidat štítek</button>`;
  }

  function _tiles(s, i) {
    const cats = s.categories || [];
    return `<div class="cf-subttl">Dlaždice (${cats.length})</div>` + cats.map((c, j) => `
      <div class="cf-card cf-card-sm"><div class="cf-card-hdr"><b>${esc(CfgUtil.label(c.label, '(bez názvu)'))}</b><span style="flex:1"></span>
        <button class="btn btn-ghost btn-sm btn-icon" data-hp-lmove="categories|${i}|${j}|-1" ${j === 0 ? 'disabled' : ''}>↑</button>
        <button class="btn btn-ghost btn-sm btn-icon" data-hp-lmove="categories|${i}|${j}|1" ${j === cats.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="btn btn-danger btn-sm btn-icon" data-hp-ldel="categories|${i}|${j}">✕</button></div>
        ${F.grid(F.langtext(S, `sections.${i}.categories.${j}.label`, 'Název'),
                 F.text(S, `sections.${i}.categories.${j}.url`, 'Odkaz', { mono: true, placeholder: '/search?…' }),
                 F.text(S, `sections.${i}.categories.${j}.type`, 'Typ (ikona)', { mono: true, placeholder: 'periodical, monograph, map…' }))}
      </div>`).join('') + `<button class="btn btn-ghost btn-sm" data-hp-ladd="categories|${i}">＋ Přidat dlaždici</button>`;
  }

  function attachExtra(root) {
    root.addEventListener('click', async e => {
      const d = _d();
      const t = e.target;
      const rerender = () => { CfgState.changed(); render(root); };
      const tog = t.closest('[data-hp-toggle]');
      if (tog && !t.closest('button')) {
        const i = +tog.dataset.hpToggle;
        _open.has(i) ? _open.delete(i) : _open.add(i);
        return render(root);
      }
      const vis = t.closest('[data-hp-vis]');
      if (vis) {
        const s = (d.sections || [])[+vis.dataset.hpVis];
        if (s.visible === false) delete s.visible; else s.visible = false;
        return rerender();
      }
      const mv = t.closest('[data-hp-move]');
      if (mv) {
        const [a, dir] = mv.dataset.hpMove.split('|').map(Number);
        const b = a + dir;
        [(d.sections || [])[a], (d.sections || [])[b]] = [(d.sections || [])[b], (d.sections || [])[a]];
        _swapOpen(a, b);
        return rerender();
      }
      const del = t.closest('[data-hp-del]');
      if (del) {
        const i = +del.dataset.hpDel;
        return UI.confirm('Smazat sekci?', `„${sectionTitle(d.sections[i])}“ zmizí z úvodní stránky (po uložení).`, () => {
          (d.sections || []).splice(i, 1); _open = new Set(); rerender();
        }, '🗑 Smazat');
      }
      if (t.closest('[data-hp-add]')) {
        const type = document.getElementById('cfgHpNewType').value;
        const s = TYPES[type].auto ? { type } : { type, title: { cs: type === 'featured-documents' ? 'Nový úvodní seznam' : TYPES[type].name } };
        if (type === 'featured-documents') s.items = [];
        if (type === 'suggested-tags') s.tags = [];
        if (type === 'link-tiles') s.categories = [];
        (d.sections ||= []).push(s);
        _open.add(d.sections.length - 1);
        return rerender();
      }
      const imv = t.closest('[data-hp-imove]');
      if (imv) {
        const [i, j, dir] = imv.dataset.hpImove.split('|').map(Number);
        const arr = (d.sections || [])[i].items;
        [arr[j], arr[j + dir]] = [arr[j + dir], arr[j]];
        return rerender();
      }
      const ied = t.closest('[data-hp-iedit]');
      if (ied) {
        const k = ied.dataset.hpIedit.replace('|', '.');
        _open.has(k) ? _open.delete(k) : _open.add(k);
        return render(root);
      }
      const idel = t.closest('[data-hp-idel]');
      if (idel) {
        const [i, j] = idel.dataset.hpIdel.split('|').map(Number);
        (d.sections || [])[i].items.splice(j, 1);
        return rerender();
      }
      const cust = t.closest('[data-hp-custom]');
      if (cust) {
        const i = +cust.dataset.hpCustom;
        const s = (d.sections || [])[i];
        s.items = s.items || [];
        s.items.push({ id: `karta-${Date.now().toString(36)}`, title: { cs: 'Nová karta' } });
        _open.add(`${i}.${s.items.length - 1}`);
        return rerender();
      }
      const go = t.closest('[data-hp-search-go]');
      if (go) return _search(root, +go.dataset.hpSearchGo);
      const pick = t.closest('[data-hp-pick]');
      if (pick) {
        const [i, pid] = pick.dataset.hpPick.split('|');
        const added = addItems(+i, [pid]);
        pick.disabled = true; pick.classList.add('cf-picked');
        UI.toast(added ? 'Přidáno do seznamu' : 'Dokument už v seznamu je', added ? 'success' : 'warn');
        CfgState.changed();
        const body = pick.closest('.cf-section-body');
        const list = body?.querySelector('.cf-items');
        if (list) { const tmp = document.createElement('div'); tmp.innerHTML = _items(d.sections[+i], +i); list.replaceWith(tmp.querySelector('.cf-items')); }
        return;
      }
      const ladd = t.closest('[data-hp-ladd]');
      if (ladd) {
        const [key, i] = ladd.dataset.hpLadd.split('|');
        const s = (d.sections || [])[+i];
        s[key] = s[key] || [];
        s[key].push(key === 'tags' ? { text: { cs: '' }, filter: '?query=' } : { label: { cs: '' }, url: '/search?' });
        return rerender();
      }
      const lmv = t.closest('[data-hp-lmove]');
      if (lmv) {
        const [key, i, j, dir] = lmv.dataset.hpLmove.split('|');
        const arr = (d.sections || [])[+i][key];
        const a = +j, b = a + +dir;
        [arr[a], arr[b]] = [arr[b], arr[a]];
        return rerender();
      }
      const ldel = t.closest('[data-hp-ldel]');
      if (ldel) {
        const [key, i, j] = ldel.dataset.hpLdel.split('|');
        (d.sections || [])[+i][key].splice(+j, 1);
        return rerender();
      }
    });
    root.addEventListener('keydown', e => {
      const inp = e.target.closest('[data-hp-search]');
      if (inp && e.key === 'Enter') { e.preventDefault(); _search(root, +inp.dataset.hpSearch); }
    });
  }

  function _swapOpen(a, b) {
    const hasA = _open.has(a), hasB = _open.has(b);
    _open.delete(a); _open.delete(b);
    if (hasA) _open.add(b);
    if (hasB) _open.add(a);
  }

  async function _search(root, i) {
    const q = root.querySelector(`[data-hp-search="${i}"]`).value.trim();
    const box = root.querySelector(`[data-hp-results="${i}"]`);
    if (!q) return;
    box.innerHTML = '<div class="inline-loader"><div class="loader"></div> Hledám…</div>';
    try {
      const docs = await CfgEditor.searchDocuments(q, 20);
      const inList = new Set((_d().sections[i].items || []).map(it => it.id));
      box.innerHTML = docs.length ? docs.map(doc => `
        <button class="cf-pick ${inList.has(doc.pid) ? 'cf-picked' : ''}" data-hp-pick="${i}|${esc(doc.pid)}" ${inList.has(doc.pid) ? 'disabled' : ''}>
          <img src="${esc(CfgApi.thumbUrl(doc.pid))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
          <span><b>${esc(doc.title)}</b><span class="cf-help">${esc([doc.model, doc.authors, doc.date].filter(Boolean).join(' · '))}</span></span>
          <span class="cf-pick-add">${inList.has(doc.pid) ? '✓ v seznamu' : '＋ Přidat'}</span>
        </button>`).join('') : '<div class="cf-help">Nic nenalezeno.</div>';
    } catch (err) {
      box.innerHTML = `<div class="cf-warn">Chyba: ${esc(err.message)}</div>`;
    }
  }

  /** Appends documents to a homepage list; returns how many were new. */
  function addItems(sectionIndex, pids) {
    const s = (_d().sections || [])[sectionIndex];
    s.items = s.items || [];
    const have = new Set(s.items.map(it => it.id));
    let added = 0;
    pids.map(CfgUtil.cleanPid).filter(Boolean).forEach(pid => {
      if (have.has(pid)) return;
      s.items.push({ id: pid });
      have.add(pid); added++;
    });
    return added;
  }

  function validate() {
    const d = CfgState.draft(S) || {};
    const w = [];
    (d.sections || []).forEach((s, i) => {
      if (!s.type) w.push(`Sekce č. ${i + 1} nemá typ.`);
      if (s.type && (!TYPES[s.type] || TYPES[s.type].ready === false) && s.visible !== false) w.push(`Sekce „${sectionTitle(s)}“ se v klientu zatím nezobrazí (je prázdná) — skryjte ji nebo smažte.`);
      if (s.type === 'suggested-tags') (s.tags || []).forEach((t, j) => { if (!t.filter || !t.filter.startsWith('?')) w.push(`Návrhy hledání: štítek č. ${j + 1} musí mít vyhledávání začínající „?“.`); });
    });
    return w;
  }

  return { render, attachExtra, validate, homeLists, sectionTitle, addItems };
})();
window.CfgHomepage = CfgHomepage;


/**
 * „Úvodní seznam“ ve spodní liště: označené dokumenty z tabulky přidá do
 * vybraného úvodního seznamu a rovnou uloží konfiguraci úvodní stránky.
 */
var HomeList = (() => {
  const esc = CfgUtil.esc;

  async function _ensureLoaded() {
    if (CfgState.isLoaded('curator-lists')) return;
    const data = await CfgApi.getConfig('curator-lists');
    CfgState.setLoaded('curator-lists', data || {});
  }

  async function refreshSelect() {
    const sel = document.getElementById('abHomeSelect');
    if (!sel) return;
    try { await _ensureLoaded(); } catch (e) {
      sel.innerHTML = '<option value="">⚠ nelze načíst</option>';
      sel.title = e.message;
      return;
    }
    const cur = sel.value;
    sel.innerHTML = '<option value="">— Vybrat seznam —</option>' +
      CfgHomepage.homeLists().map(({ s, i }) =>
        `<option value="${i}">${esc(CfgHomepage.sectionTitle(s))} (${(s.items || []).length})</option>`).join('') +
      '<option value="new">＋ Nový úvodní seznam…</option>';
    if (cur && sel.querySelector(`option[value="${cur}"]`)) sel.value = cur;
  }

  async function addSelected() {
    const sel = document.getElementById('abHomeSelect');
    const pids = State.getSelected();
    if (!pids.length) return UI.toast('Označte dokumenty v tabulce', 'warn');
    try { await _ensureLoaded(); } catch (e) { return UI.toast('Úvodní stránku nelze načíst: ' + e.message, 'error'); }
    if (CfgState.isDirty('curator-lists')) {
      return UI.toast('Úvodní stránka má v Konfiguraci neuložené změny — nejdřív je uložte nebo zahoďte.', 'warn');
    }
    let index = sel.value;
    const d = CfgState.draft('curator-lists');
    d.sections = d.sections || [];
    if (index === 'new') {
      const name = prompt('Název nového úvodního seznamu:', 'Doporučujeme');
      if (!name) return;
      (d.sections ||= []).push({ type: 'featured-documents', title: { cs: name }, items: [] });
      index = String(d.sections.length - 1);
    }
    if (index === '') return UI.toast('Vyberte úvodní seznam', 'warn');
    const added = CfgHomepage.addItems(+index, pids);
    if (!added) { CfgState.revert('curator-lists'); return UI.toast('Všechny označené dokumenty už v seznamu jsou', 'warn'); }
    try {
      await CfgApi.saveConfig('curator-lists', d);
      CfgState.markSaved('curator-lists');
      UI.toast(`Přidáno ${added} dokumentů do „${CfgHomepage.sectionTitle(d.sections[+index])}“ — na webu je uvidíte hned.`, 'success');
      await refreshSelect();
      sel.value = index;
    } catch (e) {
      CfgState.revert('curator-lists');
      UI.toast('Uložení se nezdařilo: ' + e.message, 'error');
    }
  }

  function manage() {
    switchTab('config');
    Config.load('homepage');
  }

  return { refreshSelect, addSelected, manage };
})();
window.HomeList = HomeList;
