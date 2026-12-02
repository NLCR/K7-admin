/**
 * assets/js/cfg-rights.js
 * Licence a přístupová práva v Krameriu (admin API, jako kramerius-admin-client):
 *   - licence: vytvoření, úprava, smazání (jen lokální), priorita, výpůjčka, runtime
 *   - pravidla přístupu (rights): akce + role + kritérium (+ licence, + sada parametrů)
 *   - sady parametrů (IP adresy, země, domény, typy dokumentů…) a role
 *
 * Pravidlo = „role smí akci, pokud platí kritérium“. Více pravidel pro stejnou
 * akci se sčítá (stačí splnit jedno); části jednoho pravidla platí současně.
 */

var KRights = (() => {
  const esc = CfgUtil.esc;
  const A = '/search/api/admin/v7.0';
  const REPO = 'uuid:1';
  const CRIT_PREFIX = 'cz.incad.kramerius.security.impl.criteria.';

  const ACTIONS = {
    a_read: ['Čtení', 'Základní právo pro přístup k dokumentu'],
    a_pdf_read: ['PDF a tisk', 'Přístup pro generování PDF a tisk'],
    a_delete: ['Mazání', 'Spuštění procesu pro mazání objektu'],
    a_process_edit: ['Správa procesů', 'Správa procesů'],
    a_process_read: ['Čtení procesů', 'Čtení seznamu procesů'],
    a_owner_process_edit: ['Správa vlastních procesů', 'Správa vlastních procesů'],
    a_index: ['Indexace', 'Spuštění procesu indexace'],
    a_rebuild_processing_index: ['Rebuild indexu procesů', 'Rebuild indexu procesů'],
    a_import: ['Import', 'Spuštění procesu importu'],
    a_set_accessibility: ['Přístupnost', 'Nastavení příznaku viditelnosti nebo licence'],
    a_export_cdk: ['Export ČDK', 'Exportování do ČDK'],
    a_statistics: ['Statistiky', 'Zobrazení statistik'],
    a_statistics_edit: ['Editace statistik', 'Editace statistik'],
    a_export_statistics: ['Export statistik', 'Export statistik'],
    a_export_replications: ['Export replikace', 'Replikace dokumentů'],
    a_import_replications: ['Import replikace', 'Spuštění replikace'],
    a_criteria_read: ['Kritéria', 'Čtení kritérií'],
    a_rights_edit: ['Editace práv', 'Editace práv'],
    a_collections_read: ['Čtení sbírek', 'Čtení sbírek'],
    a_collections_edit: ['Editace sbírek', 'Editace sbírek'],
    a_generate_nkplogs: ['Generování NKP logů', 'Spouštění procesu generování NKP logů'],
    a_roles_edit: ['Editace rolí', 'Editace rolí'],
    a_roles_read: ['Čtení rolí', 'Čtení rolí'],
    a_admin_read: ['Admin čtení', 'Přístup do administračního rozhraní'],
    a_akubra_read: ['Akubra čtení (API)', 'Čtení z repozitáře Akubra přes API'],
    a_akubra_edit: ['Akubra zápis (API)', 'Zápis do repozitáře Akubra přes API'],
    a_able_tobe_part_of_collections: ['Možnost být ve sbírce', 'Objekt může být zařazen do sbírky'],
    a_sdnnt_sync: ['Synchronizace se SDNNT', 'Synchronizace licencí se Seznamem děl nedostupných na trhu'],
    a_object_edit: ['Editace objektu', 'Editace objektu'],
    a_admin_api_specification_read: ['Specifikace admin API', 'Čtení specifikace administračního API'],
    a_content_generate: ['Offline generování PDF a e-knih', 'Spuštění procesu generování PDF a e-knih'],
  };

  const ROLES = {
    common_users: 'Všichni návštěvníci',
    authenticated_users: 'Všichni přihlášení',
    public_users: 'Registrovaní uživatelé',
    kramerius_admin: 'Administrátoři Krameria',
  };

  // Short criterion name → how to present it. `param`: what its parameter set holds.
  const CRIT = {
    Licenses: { name: 'Licence', desc: 'Přístup k dokumentům s danou licencí, odkudkoli.' },
    LicensesIPFiltered: { name: 'Licence + IP adresy', desc: 'Přístup k dokumentům s licencí jen z počítačů se zadanou IP adresou (např. studovna).', param: 'ip' },
    LicensesGEOIPFiltered: { name: 'Licence + země', desc: 'Přístup k dokumentům s licencí jen z IP adres v zadaných zemích.', param: 'country' },
    PDFProtectedByLicense: { name: 'PDF a tisk podle licence', desc: 'PDF a tisk jen u dokumentů s licencí, ke kterým má uživatel zároveň právo čtení.' },
    DefaultIPAddressFilter: { name: 'IP adresy (povolit)', desc: 'Povolí z daných IP adres; z ostatních rozhodnou další pravidla.', param: 'ip' },
    StrictIPAddresFilter: { name: 'IP adresy (jinde zakázat)', desc: 'Povolí z daných IP adres, z ostatních výslovně zakáže.', param: 'ip' },
    DefaultDomainFilter: { name: 'Domény (povolit)', desc: 'Povolí počítačům z daných domén; jinde rozhodnou další pravidla.', param: 'domain' },
    StrictDomainFilter: { name: 'Domény (jinde zakázat)', desc: 'Povolí z daných domén, odjinud výslovně zakáže.', param: 'domain' },
    BenevolentModelFilter: { name: 'Typy dokumentů', desc: 'Povolí jen dokumenty zadaných typů (modelů).', param: 'model' },
    NegativeBenevolentModelFilter: { name: 'Kromě typů dokumentů', desc: 'Povolí všechny dokumenty kromě zadaných typů (modelů).', param: 'model' },
    CoverAndContentFilter: { name: 'Obálky a obsahy', desc: 'Volně jen obálky, titulní listy a obsahy (ne zbytek dokumentu).' },
    SecuredStreams: { name: 'Chráněné datové proudy', desc: 'Omezí přístup k vybraným datovým proudům objektu.', param: 'values' },
    Abonents: { name: 'Předplatitelé', desc: 'Starší kritérium pro předplatitele.', param: 'values' },
  };
  const PARAM_HELP = {
    ip: 'Jedna IP adresa nebo rozsah na řádek, např. 195.113.132.10 nebo 10.0.* (hvězdička = cokoli).',
    country: 'Kódy zemí ISO na řádek, např. CZ, SK.',
    domain: 'Doménová jména na řádek, např. nkp.cz.',
    model: 'Modely dokumentů na řádek, např. monograph, periodical, map.',
    values: 'Hodnoty na řádek.',
  };

  let _cache = {};

  // ── API ───────────────────────────────────────────────────────────────────
  const api = {
    criteria: () => CfgApi.json('GET', `${A}/rights/criteria`),
    rights: pid => CfgApi.json('GET', `${A}/rights?pids=${encodeURIComponent(pid)}`),
    createRight: r => CfgApi.json('POST', `${A}/rights`, r),
    updateRight: r => CfgApi.json('PUT', `${A}/rights/${r.id}`, r),
    deleteRight: id => CfgApi.json('DELETE', `${A}/rights/${id}`),
    actions: pid => CfgApi.json('GET', `${A}/rights/actions?pid=${encodeURIComponent(pid)}`),
    params: () => CfgApi.json('GET', `${A}/rights/params`),
    createParam: p => CfgApi.json('POST', `${A}/rights/params`, p),
    updateParam: p => CfgApi.json('PUT', `${A}/rights/params/${p.id}`, p),
    deleteParam: id => CfgApi.json('DELETE', `${A}/rights/params/${id}`),
    roles: () => CfgApi.json('GET', `${A}/roles`),
    createRole: name => CfgApi.json('POST', `${A}/roles`, { name }),
    updateRole: r => CfgApi.json('PUT', `${A}/roles/${r.id}`, r),
    deleteRole: id => CfgApi.json('DELETE', `${A}/roles/${id}`),
    licenses: () => CfgApi.json('GET', `${A}/licenses?runtime=true`),
    createLicense: l => CfgApi.json('POST', `${A}/licenses/local`, l),
    updateLicense: l => CfgApi.json('PUT', `${A}/licenses/local/${l.id}`, l),
    deleteLicense: id => CfgApi.json('DELETE', `${A}/licenses/local/${id}`),
    moveLicense: (l, dir) => CfgApi.json('PUT', `${A}/licenses/${dir < 0 ? 'moveup' : 'movedown'}/${l.id}`, l),
    info: () => CfgApi.json('GET', '/search/api/client/v7.0/info'),
  };

  async function _load(what, force = false) {
    const inst = window.K7Config.adminApiBase;
    if (_cache._inst !== inst) _cache = { _inst: inst };
    if (force || !_cache[what]) _cache[what] = api[what]();
    try { return await _cache[what]; }
    catch (e) { delete _cache[what]; throw e; }
  }
  function invalidate(...what) { what.forEach(w => delete _cache[w]); }

  // ── Presentation helpers ──────────────────────────────────────────────────
  const shortCrit = q => String(q || '').replace(CRIT_PREFIX, '');
  const critInfo = q => CRIT[shortCrit(q)] || { name: shortCrit(q), desc: '', param: 'values' };
  const roleLabel = name => ROLES[name] ? `${ROLES[name]}` : name;
  const actionLabel = code => (ACTIONS[code] || [code])[0];
  const rightLicense = r => r.criterium?.license || r.criterium?.label || null;

  /** Kramerius stores IP filters as regular expressions; show them as IP masks. */
  function prettyIp(v) {
    const s = String(v);
    if (/[\[\]()|^$+?{}]/.test(s.replace(/\\\./g, ''))) return s;
    return s.replace(/\.\*/g, '*').replace(/\\\./g, '.');
  }
  function ipToRegex(v) {
    const s = v.trim();
    if (/[\[\]()|^$+?{}\\]/.test(s)) return s;   // already a regular expression
    return s.replace(/\./g, '\\.').replace(/\*/g, '.*');
  }

  function paramValuesText(p, kind) {
    const vals = (p?.objects || []).map(v => (kind === 'ip' ? prettyIp(v) : String(v)));
    return vals.length > 4 ? `${vals.slice(0, 4).join(', ')} … (+${vals.length - 4})` : vals.join(', ');
  }

  // ── Values editor: one row per IP address / country / domain / model ─────
  const KIND_WORD = { ip: 'IP adresu', country: 'zemi', domain: 'doménu', model: 'typ dokumentu', values: 'hodnotu' };
  const ROW_PH = { ip: 'např. 195.113.132.10 nebo 10.0.*', country: 'např. CZ', domain: 'např. knihovna.cz', model: 'např. monograph', values: '' };

  const _fromObjects = (objects, kind) => {
    const vals = (objects || []).map(v => (kind === 'ip' ? prettyIp(v) : String(v)));
    return vals.length ? vals : [''];
  };
  const _toObjects = (values, kind) => values.map(v => v.trim()).filter(Boolean)
    .map(v => (kind === 'ip' ? ipToRegex(v) : kind === 'country' ? v.toUpperCase() : v));

  function _rowsHtml(values, kind) {
    return `<div class="kr-vals">${values.map((v, i) => `<div class="kr-val">
        <span class="kr-val-n">${i + 1}.</span>
        <input class="input cf-input cf-mono" data-row="${i}" value="${esc(v)}" placeholder="${esc(ROW_PH[kind] || '')}">
        <button type="button" class="btn btn-ghost btn-sm btn-icon" data-act="rowDel" data-i="${i}" title="Odebrat">✕</button></div>`).join('')}
      <button type="button" class="btn btn-ghost btn-sm" data-act="rowAdd">＋ Přidat ${KIND_WORD[kind] || 'hodnotu'}</button>
      <div class="cf-help">Víc hodnot najednou můžete vložit do jednoho pole (oddělené řádky, čárkami nebo mezerami) — rozdělí se do řádků.</div></div>`;
  }

  /** Row events shared by the rule editor and the parameter-set editor. Returns true when handled. */
  function _rowsEvent(e, holder, redraw, onChange) {
    const t = e.target;
    if (e.type === 'input' && t.dataset.row !== undefined) { holder.values[+t.dataset.row] = t.value; onChange?.(); return true; }
    if (e.type === 'paste' && t.dataset.row !== undefined) {
      const parts = (e.clipboardData?.getData('text') || '').split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
      if (parts.length < 2) return false;
      e.preventDefault();
      const i = +t.dataset.row;
      holder.values.splice(i, holder.values[i].trim() ? 1 : 1, ...(holder.values[i].trim() ? [holder.values[i], ...parts] : parts));
      onChange?.(); redraw(); return true;
    }
    if (e.type === 'click') {
      const b = t.closest('[data-act]');
      if (b?.dataset.act === 'rowAdd') {
        holder.values.push(''); onChange?.(); redraw();
        const inputs = document.querySelectorAll('#krModalBody [data-row]');
        inputs[inputs.length - 1]?.focus();
        return true;
      }
      if (b?.dataset.act === 'rowDel') {
        holder.values.splice(+b.dataset.i, 1);
        if (!holder.values.length) holder.values.push('');
        onChange?.(); redraw(); return true;
      }
    }
    return false;
  }

  function ruleSummary(r) {
    const c = r.criterium;
    const info = c ? critInfo(c.qname) : null;
    const lic = rightLicense(r);
    const p = c?.params && (c.params.objects || []).length ? c.params : null;
    return `<span class="kr-who">👤 ${esc(roleLabel(r.role?.name))}</span>
      <span class="kr-what">${c ? esc(info.name) : 'bez podmínky'}</span>
      ${lic ? `<span class="badge b-dnnto">${esc(lic)}</span>` : ''}
      ${p ? `<span class="kr-param" title="${esc((p.objects || []).join('\n'))}">${esc(p.description || 'parametry')}: ${esc(paramValuesText(p, info?.param))}</span>` : ''}
      ${r.fixedPriority ? `<span class="cf-help">priorita ${esc(r.fixedPriority)}</span>` : ''}`;
  }

  // ── Modal shell ───────────────────────────────────────────────────────────
  function _modal(title, sub, body, foot) {
    let bg = document.getElementById('krModalBg');
    if (!bg) {
      document.body.insertAdjacentHTML('beforeend', `<div class="modal-bg" id="krModalBg"><div class="modal" style="max-width:720px">
        <div class="modal-hdr"><div class="modal-hdr-tx"><div class="modal-ttl" id="krModalTtl"></div><div class="modal-sub" id="krModalSub"></div></div>
        <button class="modal-x" onclick="UI.closeModal('krModalBg')">✕</button></div>
        <div class="modal-body" id="krModalBody"></div><div class="modal-foot cf-row" id="krModalFoot"></div></div></div>`);
      bg = document.getElementById('krModalBg');
    }
    document.getElementById('krModalTtl').textContent = title;
    document.getElementById('krModalSub').textContent = sub || '';
    document.getElementById('krModalBody').innerHTML = body;
    document.getElementById('krModalFoot').innerHTML = foot;
    UI.openModal('krModalBg');
    return document.getElementById('krModalBody');
  }
  const closeModal = () => UI.closeModal('krModalBg');

  // ── Rule editor ───────────────────────────────────────────────────────────
  /**
   * opts: { right?, pid, action?, license?, onSaved }
   * With `license` the rule is tied to that licence (licence-aware criteria only).
   */
  async function openRuleEditor(opts) {
    if (!Permissions.has('a_rights_edit')) return Permissions.deny();
    const right = opts.right ? CfgUtil.clone(opts.right) : null;
    const pid = right?.pid || opts.pid || REPO;
    const license = right ? rightLicense(right) : opts.license;
    const forLicense = !!opts.license || !!license;
    let criteria, roles, params, licenses;
    try {
      [criteria, roles, params, licenses] = await Promise.all([_load('criteria'), _load('roles'), _load('params'), _load('licenses')]);
    } catch (e) { return UI.toast('Nelze načíst údaje pro pravidla: ' + e.message, 'error'); }

    const critList = Object.entries(criteria || {}).map(([q, c]) => ({ q, ...c, info: critInfo(q) }));
    const actionsWithCrit = [...new Set(critList.filter(c => !forLicense || c.isLicenseAssignable).flatMap(c => c.applicableActions || []))];
    const allActions = forLicense ? actionsWithCrit : Object.keys(ACTIONS);
    let action = right?.action || opts.action || (allActions.includes('a_read') ? 'a_read' : allActions[0]);

    const body = _modal(right ? 'Upravit pravidlo přístupu' : 'Nové pravidlo přístupu',
      forLicense ? `Licence ${license}` : (pid === REPO ? 'Celý repozitář' : pid), '<div id="krRule"></div>',
      `<span class="cf-help" style="flex:1">Pravidla pro stejnou akci se sčítají — čtenáři stačí splnit jedno z nich.</span>
       <button class="btn btn-ghost btn-sm" onclick="UI.closeModal('krModalBg')">Zrušit</button>
       <button data-requires="a_rights_edit" class="btn btn-primary btn-sm" id="krRuleSave">💾 Uložit pravidlo</button>`);
    const state = {
      action,
      role: right?.role?.name || opts.role || 'common_users',
      crit: right?.criterium?.qname || (forLicense ? (critList.find(c => shortCrit(c.q) === 'Licenses')?.q || '') : ''),
      license: license || '',
      paramMode: right?.criterium?.params?.id ? 'existing' : 'new',
      paramId: right?.criterium?.params?.id || '',
      desc: '', values: [''], valuesDirty: false,
      fixedPriority: right?.fixedPriority || '',
    };

    const kindNow = () => critInfo(state.crit).param || 'values';
    const loadParam = () => {
      const p = (params || []).find(x => String(x.id) === String(state.paramId));
      state.desc = p?.description || '';
      state.values = _fromObjects(p?.objects, kindNow());
      state.valuesDirty = false;
    };
    if (state.paramMode === 'existing') loadParam();

    const draw = () => {
      const crits = critList.filter(c => (c.applicableActions || []).includes(state.action) && (!forLicense || c.isLicenseAssignable));
      if (state.crit && !crits.some(c => c.q === state.crit)) state.crit = forLicense ? (crits[0]?.q || '') : '';
      const cur = crits.find(c => c.q === state.crit);
      const kind = cur?.info.param || 'values';
      const needsParams = !!cur?.paramsNecessary;
      const licAssign = !!cur?.isLicenseAssignable;
      const roleOpts = [...(roles || [])].sort((a, b) => (ROLES[b.name] ? 1 : 0) - (ROLES[a.name] ? 1 : 0) || a.name.localeCompare(b.name));
      body.querySelector('#krRule').innerHTML = `
        <div class="kr-step"><div class="kr-step-n">1</div><div class="kr-step-b">
          <label class="cf-label">Co smí</label>
          <select class="input cf-input" data-k="action">${allActions.map(a => `<option value="${a}" ${a === state.action ? 'selected' : ''}>${esc(actionLabel(a))} — ${esc((ACTIONS[a] || ['', a])[1])}</option>`).join('')}</select>
        </div></div>
        <div class="kr-step"><div class="kr-step-n">2</div><div class="kr-step-b">
          <label class="cf-label">Kdo</label>
          <div class="cf-row"><select class="input cf-input" data-k="role" style="flex:1">${roleOpts.map(r => `<option value="${esc(r.name)}" ${r.name === state.role ? 'selected' : ''}>${esc(ROLES[r.name] ? `${ROLES[r.name]} (${r.name})` : r.name)}</option>`).join('')}</select>
          <button class="btn btn-ghost btn-sm" data-act="newRole">＋ Nová role</button></div>
          <div class="cf-help">„Všichni návštěvníci“ zahrnuje i nepřihlášené; další role přiděluje přihlašovací systém (Keycloak).</div>
        </div></div>
        <div class="kr-step"><div class="kr-step-n">3</div><div class="kr-step-b">
          <label class="cf-label">Za jaké podmínky</label>
          <div class="kr-crits">
            ${forLicense ? '' : `<label class="kr-crit ${!state.crit ? 'on' : ''}"><input type="radio" name="krCrit" value="" ${!state.crit ? 'checked' : ''}>
              <b>Bez podmínky</b><span class="cf-help">Role má tuto akci vždy (u celého objektu).</span></label>`}
            ${crits.map(c => `<label class="kr-crit ${c.q === state.crit ? 'on' : ''}"><input type="radio" name="krCrit" value="${esc(c.q)}" ${c.q === state.crit ? 'checked' : ''}>
              <b>${esc(c.info.name)}</b><span class="cf-help">${esc(c.info.desc || c.q)}</span></label>`).join('')}
          </div>
        </div></div>
        ${licAssign ? `<div class="kr-step"><div class="kr-step-n">4</div><div class="kr-step-b">
          <label class="cf-label">Licence</label>
          <select class="input cf-input" data-k="license" ${opts.license ? 'disabled' : ''}>
            <option value="">— vyberte licenci —</option>${(licenses || []).map(l => `<option value="${esc(l.name)}" ${l.name === state.license ? 'selected' : ''}>${esc(l.name)}${l.description ? ' — ' + esc(l.description) : ''}</option>`).join('')}
          </select></div></div>` : ''}
        ${cur && (needsParams || cur.info.param) ? `<div class="kr-step"><div class="kr-step-n">${licAssign ? 5 : 4}</div><div class="kr-step-b">
          <label class="cf-label">${{ ip: 'IP adresy', country: 'Země', domain: 'Domény', model: 'Typy dokumentů' }[kind] || 'Parametry'}${needsParams ? ' <span class="cf-req">*</span>' : ''}</label>
          <div class="cf-row" style="margin-bottom:6px">
            <label class="cf-chip ${state.paramMode === 'existing' ? 'on' : ''}"><input type="radio" name="krPm" value="existing" ${state.paramMode === 'existing' ? 'checked' : ''}>Použít uloženou sadu</label>
            <label class="cf-chip ${state.paramMode === 'new' ? 'on' : ''}"><input type="radio" name="krPm" value="new" ${state.paramMode === 'new' ? 'checked' : ''}>Nová sada</label>
          </div>
          ${state.paramMode === 'existing' ? `<select class="input cf-input" data-k="paramId" style="margin-bottom:6px"><option value="">— vyberte sadu —</option>
              ${(params || []).map(p => `<option value="${p.id}" ${String(p.id) === String(state.paramId) ? 'selected' : ''}>${esc(p.description || '(bez názvu)')} — ${esc(paramValuesText(p, kind))}</option>`).join('')}</select>` : ''}
          ${state.paramMode === 'new' || state.paramId ? `
            <input class="input cf-input" data-k="desc" placeholder="Název sady, např. Studovna NK" value="${esc(state.desc)}" style="margin-bottom:6px">
            ${_rowsHtml(state.values, kind)}
            ${state.paramMode === 'existing' ? `<div class="cf-help ${state.valuesDirty ? 'cf-warn' : ''}">${state.valuesDirty ? '✎ Sada je upravená — ' : ''}Změna uložené sady se projeví ve všech pravidlech, která ji používají.</div>` : ''}` : ''}
          <div class="cf-help">${esc(PARAM_HELP[kind])}</div>
        </div></div>` : ''}
        <details class="kr-adv"><summary class="cf-help">Pokročilé</summary>
          <div class="cf-field" style="max-width:260px"><label class="cf-label">Pevná priorita pravidla</label>
          <input type="number" class="input cf-input" data-k="fixedPriority" value="${esc(state.fixedPriority)}" placeholder="(automaticky)"></div>
        </details>`;
    };
    draw();

    const markDirty = () => { state.valuesDirty = true; };
    body.onpaste = e => { _rowsEvent(e, state, draw, markDirty); };
    body.onchange = body.oninput = e => {
      const t = e.target;
      if (e.type === 'input' && _rowsEvent(e, state, draw, markDirty)) return;
      if (t.name === 'krCrit') { state.crit = t.value; state.paramMode = 'new'; state.paramId = ''; state.desc = ''; state.values = ['']; return draw(); }
      if (t.name === 'krPm') {
        state.paramMode = t.value;
        if (t.value === 'new') { state.desc = ''; state.values = ['']; state.valuesDirty = false; } else loadParam();
        return draw();
      }
      const k = t.dataset.k;
      if (!k) return;
      state[k] = t.value;
      if (k === 'desc') state.valuesDirty = true;
      if (k === 'paramId' && e.type === 'change') { loadParam(); draw(); }
      if (k === 'action' && e.type === 'change') draw();
    };
    body.onclick = async e => {
      if (_rowsEvent(e, state, draw, markDirty)) return;
      if (!e.target.closest('[data-act="newRole"]')) return;
      const name = prompt('Název nové role (jak ji posílá přihlašovací systém):');
      if (!name) return;
      try {
        const r = await api.createRole(name.trim());
        invalidate('roles'); roles = await _load('roles');
        state.role = r?.name || name.trim();
        draw();
        UI.toast('Role vytvořena', 'success');
      } catch (err) { UI.toast('Roli nelze vytvořit: ' + err.message, 'error'); }
    };

    document.getElementById('krRuleSave').onclick = async () => {
      const cur = critList.find(c => c.q === state.crit);
      const role = (roles || []).find(r => r.name === state.role);
      if (!role) return UI.toast('Vyberte roli', 'warn');
      if (forLicense && !cur) return UI.toast('Vyberte podmínku', 'warn');
      if (cur?.isLicenseAssignable && !state.license) return UI.toast('Vyberte licenci', 'warn');
      const json = { action: state.action, pid, role: { id: role.id, name: role.name } };
      if (right?.id) json.id = right.id;
      if (state.fixedPriority !== '' && state.fixedPriority != null) json.fixedPriority = Number(state.fixedPriority);
      try {
        if (cur) {
          json.criterium = { qname: cur.q };
          if (cur.isLicenseAssignable) json.criterium.license = state.license;
          const kind = cur.info.param;
          if (cur.paramsNecessary || kind) {
            let p = null;
            const objects = _toObjects(state.values, kind);
            if (state.paramMode === 'existing') {
              p = (params || []).find(x => String(x.id) === String(state.paramId));
              if (p && state.valuesDirty) {
                if (!objects.length) return UI.toast('Sada musí mít aspoň jednu hodnotu', 'warn');
                p = await api.updateParam({ id: p.id, description: state.desc.trim(), objects }) || { ...p, description: state.desc.trim(), objects };
                invalidate('params');
              }
            } else if (objects.length) {
              p = await api.createParam({ description: state.desc.trim() || `${critInfo(cur.q).name} ${new Date().toLocaleDateString('cs-CZ')}`, objects });
              invalidate('params');
            }
            if (!p && cur.paramsNecessary) return UI.toast('Toto kritérium potřebuje parametry', 'warn');
            if (p) json.criterium.params = { id: p.id, description: p.description || '', objects: p.objects || [] };
          }
        }
        if (right?.id) await api.updateRight(json); else await api.createRight(json);
        invalidate('rights:' + pid);
        closeModal();
        UI.toast('Pravidlo uloženo ✓ Platí okamžitě.', 'success');
        opts.onSaved?.();
      } catch (err) { UI.toast('Uložení se nezdařilo: ' + err.message, 'error', 9000); }
    };
  }

  async function deleteRule(r, onDone) {
    UI.confirm('Smazat pravidlo?', `${roleLabel(r.role?.name)} · ${actionLabel(r.action)}${rightLicense(r) ? ' · licence ' + rightLicense(r) : ''}\nZměna platí okamžitě.`, async () => {
      try { await api.deleteRight(r.id); invalidate('rights:' + r.pid); UI.toast('Pravidlo smazáno', 'success'); onDone?.(); }
      catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
    }, '🗑 Smazat');
  }

  // ── Licence editor ────────────────────────────────────────────────────────
  /** Licence name prefix: always the library selected in the header (dbkram.json code). */
  async function _prefix() {
    const code = window.Instances?.getCurrent?.()?.code;
    if (code) return String(code).toLowerCase();
    try { const i = await _load('info'); if (i?.instance?.acronym) return i.instance.acronym.toLowerCase(); } catch { /* fall back */ }
    return CfgUtil.libCode().toLowerCase();
  }

  /** opts: { license?, onSaved(license) } — create or edit a local licence in Kramerius. */
  async function openLicenseEditor(opts = {}) {
    if (!Permissions.has('a_rights_edit')) return Permissions.deny();
    const l = opts.license ? CfgUtil.clone(opts.license) : null;
    const prefix = await _prefix();
    const body = _modal(l ? 'Upravit licenci v Krameriu' : 'Nová licence v Krameriu', l ? l.name : `Název musí začínat „${prefix}_“`, `
      <div class="cf-grid">
        <div class="cf-field"><label class="cf-label">Identifikátor <span class="cf-req">*</span></label>
          ${l ? `<input class="input cf-input cf-mono" id="krLicName" value="${esc(l.name)}" readonly>`
              : `<div class="kr-prefixed"><span class="cf-mono">${esc(prefix)}_</span><input class="input cf-input cf-mono" id="krLicName"
                   value="${esc(String(opts.presetName || '').replace(new RegExp('^' + prefix + '_'), '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-'))}" placeholder="např. smlouva"></div>`}
          <div class="cf-help">${l ? 'Identifikátor nelze změnit.' : `Prefix „${esc(prefix)}_“ je daný knihovnou zvolenou v záhlaví. Dál malá písmena, číslice, - a _.`} Dokumentům se licence přiřazuje procesem.</div></div>
        <div class="cf-field"><label class="cf-label">Popis <span class="cf-req">*</span></label>
          <input class="input cf-input" id="krLicDesc" value="${esc(l?.description || '')}" placeholder="např. Díla zpřístupněná na základě smlouvy"></div>
      </div>
      <label class="cf-switch-row"><span class="cf-switch-text"><span class="cf-switch-label">Výpůjčka (zámek)</span>
        <span class="cf-help">Dokument může najednou číst jen omezený počet čtenářů; ostatní čekají.</span></span>
        <input type="checkbox" class="cf-switch" id="krLicEx" ${l?.exclusive ? 'checked' : ''}></label>
      <div class="cf-grid" id="krLicExBox" ${l?.exclusive ? '' : 'hidden'}>
        <div class="cf-field"><label class="cf-label">Souběžných čtenářů</label><input type="number" min="1" class="input cf-input" id="krLicReaders" value="${esc(l?.maxreaders > 0 ? l.maxreaders : 1)}"></div>
        <div class="cf-field"><label class="cf-label">Max. doba čtení (s)</label><input type="number" min="60" class="input cf-input" id="krLicMax" value="${esc(l?.maxinterval > 0 ? l.maxinterval : 3600)}"><div class="cf-help" id="krLicMaxH"></div></div>
        <div class="cf-field"><label class="cf-label">Obnovení zámku (s)</label><input type="number" min="5" class="input cf-input" id="krLicRefresh" value="${esc(l?.refreshinterval > 0 ? l.refreshinterval : 60)}"></div>
        <div class="cf-field"><label class="cf-label">Počítat výpůjčky</label><select class="input cf-input" id="krLicType">
          <option value="INSTANCE" ${(l?.type || 'INSTANCE').toUpperCase() === 'INSTANCE' ? 'selected' : ''}>Instance — za celý Kramerius</option>
          <option value="RULE" ${(l?.type || '').toUpperCase() === 'RULE' ? 'selected' : ''}>Pravidlo — zvlášť pro každé pravidlo přístupu</option></select></div>
      </div>
      <label class="cf-switch-row"><span class="cf-switch-text"><span class="cf-switch-label">Runtime licence</span>
        <span class="cf-help">Kramerius ji dokumentům přiřazuje sám za běhu, bez procesu přiřazení licence.</span></span>
        <input type="checkbox" class="cf-switch" id="krLicRt" ${l?.runtime ? 'checked' : ''}></label>
      <div class="cf-field" id="krLicRtBox" ${l?.runtime ? '' : 'hidden'} style="max-width:420px"><label class="cf-label">Na které dokumenty</label>
        <select class="input cf-input" id="krLicRtType">
          <option value="ALL_DOCUMENTS" ${l?.runtime_type === 'ALL_DOCUMENTS' ? 'selected' : ''}>Všechny dokumenty</option>
          <option value="COVER_AND_CONTENT_MONOGRAPH_PAGE" ${l?.runtime_type === 'COVER_AND_CONTENT_MONOGRAPH_PAGE' ? 'selected' : ''}>Pouze obálky a obsahy monografií</option></select></div>
      <div class="cf-callout" style="margin-top:12px">Samotná licence přístup nedává — po uložení přidejte pravidla, <b>kdo</b> k dokumentům s licencí smí.</div>`,
      `<span style="flex:1"></span><button class="btn btn-ghost btn-sm" onclick="UI.closeModal('krModalBg')">Zrušit</button>
       <button data-requires="a_rights_edit" class="btn btn-primary btn-sm" id="krLicSave">💾 ${l ? 'Uložit' : 'Vytvořit licenci'}</button>`);
    const $ = id => body.querySelector('#' + id);
    const fmt = s => { s = +s || 0; const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return s ? `= ${h ? h + ' h ' : ''}${m} min` : ''; };
    $('krLicMaxH').textContent = fmt($('krLicMax').value);
    body.oninput = e => { if (e.target.id === 'krLicMax') $('krLicMaxH').textContent = fmt(e.target.value); };
    $('krLicEx').onchange = e => { $('krLicExBox').hidden = !e.target.checked; };
    $('krLicRt').onchange = e => { $('krLicRtBox').hidden = !e.target.checked; };
    document.getElementById('krLicSave').onclick = async () => {
      const name = l ? l.name : `${prefix}_${$('krLicName').value.trim().replace(new RegExp('^' + prefix + '_'), '')}`;
      const description = $('krLicDesc').value.trim();
      if (!l) {
        if (!new RegExp(`^${prefix}_[a-z0-9][a-z0-9_-]*$`).test(name)) return UI.toast(`Identifikátor musí začínat „${prefix}_“ a obsahovat jen malá písmena, číslice, - a _`, 'warn');
        const all = await _load('licenses').catch(() => []);
        if ((all || []).some(x => x.name === name)) return UI.toast('Licence s tímto identifikátorem už existuje', 'warn');
      }
      if (!description) return UI.toast('Vyplňte popis', 'warn');
      const json = { id: l?.id || 0, priority: l?.priority || 0, name, description };
      if ($('krLicEx').checked) Object.assign(json, {
        exclusive: true, maxreaders: +$('krLicReaders').value, maxinterval: +$('krLicMax').value,
        refreshinterval: +$('krLicRefresh').value, type: $('krLicType').value,
      });
      if ($('krLicRt').checked) Object.assign(json, { runtime: true, runtime_type: $('krLicRtType').value });
      try {
        const saved = l ? await api.updateLicense(json) : await api.createLicense(json);
        invalidate('licenses');
        await window._loadLicenses?.();
        closeModal();
        UI.toast(l ? 'Licence upravena ✓' : `Licence ${name} vytvořena ✓ Nyní nastavte, kdo k ní má přístup.`, 'success', 7000);
        opts.onSaved?.(saved && saved.name ? saved : json);
      } catch (e) { UI.toast('Uložení se nezdařilo: ' + e.message, 'error', 9000); }
    };
  }

  // ── Licence detail: Kramerius data + access rules ─────────────────────────
  /** Fills [data-kr-license] / [data-kr-access] placeholders inside `root`. */
  async function fillLicense(root, name, rerender) {
    const boxL = root.querySelector('[data-kr-license]');
    const boxA = root.querySelector('[data-kr-access]');
    if (!boxL && !boxA) return;
    let lics, rights;
    try {
      lics = await _load('licenses');
    } catch (e) {
      if (boxL) boxL.innerHTML = `<div class="cf-warn">Licence z Krameria nelze načíst: ${esc(e.message)}</div>`;
    }
    const lic = (lics || []).find(x => x.name === name);
    if (boxL && lics) {
      const local = lic?.group === 'local';
      boxL.innerHTML = !lic
        ? `<div class="cf-warn">Licence „${esc(name)}“ v Krameriu není. ${/__/.test(name) ? 'Je to varianta pro jednu knihovnu — v Krameriu ji nezakládejte.' : ''}</div>
           ${/__/.test(name) ? '' : `<button data-requires="a_rights_edit" class="btn btn-primary btn-sm admin-action" data-kr-create="${esc(name)}" style="margin-top:8px">＋ Vytvořit v Krameriu</button>`}`
        : `<div class="kr-lic-row">
            <div><b>${esc(lic.description || lic.name)}</b>
              <div class="cf-help">${local ? 'Vlastní licence knihovny' : 'Vestavěná licence Krameria (nelze upravit ani smazat)'} · priorita ${esc(lic.priority)}
                ${lic.exclusive ? ` · 🔒 výpůjčka: ${esc(lic.maxreaders)} čtenář(ů), max. ${Math.round((lic.maxinterval || 0) / 60)} min` : ''}
                ${lic.runtime ? ` · ⚡ runtime (${lic.runtime_type === 'ALL_DOCUMENTS' ? 'všechny dokumenty' : 'obálky a obsahy'})` : ''}</div></div>
            <span style="flex:1"></span>
            <button data-requires="a_rights_edit" class="btn btn-ghost btn-sm btn-icon admin-action" data-kr-move="-1" title="Vyšší priorita v Krameriu">⬆</button>
            <button data-requires="a_rights_edit" class="btn btn-ghost btn-sm btn-icon admin-action" data-kr-move="1" title="Nižší priorita v Krameriu">⬇</button>
            ${local ? `<button data-requires="a_rights_edit" class="btn btn-ghost btn-sm admin-action" data-kr-edit>✏️ Upravit</button>
              <button data-requires="a_rights_edit" class="btn btn-danger btn-sm admin-action" data-kr-del>🗑 Smazat v Krameriu</button>` : ''}
          </div><div class="cf-help">Priorita určuje, která licence rozhoduje, když má dokument licencí víc.</div>`;
      boxL.onclick = async e => {
        if (e.target.closest('[data-kr-create]')) return openLicenseEditor({ presetName: name, onSaved: created => {
          // The library prefix may rename it: keep the reader-facing settings attached.
          if (created?.name && created.name !== name) {
            (CfgState.draft('licenses')?.licenses || []).forEach(x => {
              if (x.id === name) x.id = created.name;
              if (x.bar?.licenses) x.bar.licenses = x.bar.licenses.map(v => (v === name ? created.name : v));
            });
            CfgState.changed();
          }
          rerender();
        } });
        if (e.target.closest('[data-kr-edit]')) return openLicenseEditor({ license: lic, onSaved: () => rerender() });
        const mv = e.target.closest('[data-kr-move]');
        if (mv) {
          try { await api.moveLicense(lic, +mv.dataset.krMove); invalidate('licenses'); rerender(); }
          catch (err) { UI.toast('Chyba: ' + err.message, 'error'); }
          return;
        }
        if (e.target.closest('[data-kr-del]')) {
          UI.confirm('Smazat licenci v Krameriu?', `${lic.name}\nLicence zmizí z Krameria včetně vazeb; dokumenty, které ji mají, ji ztratí. Nelze vrátit.`, async () => {
            try { await api.deleteLicense(lic.id); invalidate('licenses'); await window._loadLicenses?.(); UI.toast('Licence smazána', 'success'); rerender(); }
            catch (err) { UI.toast('Smazání se nezdařilo: ' + err.message, 'error', 9000); }
          }, '🗑 Smazat');
        }
      };
    }
    if (!boxA) return;
    if (!Permissions.has('a_rights_edit')) {
      boxA.innerHTML = '<div class="cf-help">Pravidla přístupu vyžadují oprávnění „Editace práv“.</div>';
      return;
    }
    if (lics && !lic) {
      boxA.innerHTML = `<div class="cf-help">Pravidla přístupu lze nastavit, až licence v Krameriu bude existovat.</div>`;
      return;
    }
    try {
      _cache['rights:' + REPO] = _cache['rights:' + REPO] || api.rights(REPO);
      rights = await _cache['rights:' + REPO];
    } catch (e) {
      invalidate('rights:' + REPO);
      boxA.innerHTML = `<div class="cf-warn">Pravidla nelze načíst: ${esc(e.message)}</div><div class="cf-help">K úpravě práv je potřeba oprávnění „Editace práv“ v Krameriu.</div>`;
      return;
    }
    const mine = (rights || []).filter(r => rightLicense(r) === name).sort((a, b) => a.action.localeCompare(b.action));
    boxA.innerHTML = `
      ${mine.length ? `<div class="kr-rules">${mine.map(r => `<div class="kr-rule">
          <span class="badge b-model">${esc(actionLabel(r.action))}</span>${ruleSummary(r)}<span style="flex:1"></span>
          <button data-requires="a_rights_edit" class="btn btn-ghost btn-sm btn-icon admin-action" data-kr-redit="${r.id}" title="Upravit">✏️</button>
          <button data-requires="a_rights_edit" class="btn btn-danger btn-sm btn-icon admin-action" data-kr-rdel="${r.id}" title="Smazat">🗑</button></div>`).join('')}</div>`
        : `<div class="cf-warn-box">K dokumentům s touto licencí zatím nemá přístup nikdo — přidejte pravidlo.</div>`}
      <div class="cf-row" style="margin-top:8px;flex-wrap:wrap">
        <button data-requires="a_rights_edit" class="btn btn-primary btn-sm admin-action" data-kr-quick="common_users|Licenses">🌍 Všichni</button>
        <button data-requires="a_rights_edit" class="btn btn-primary btn-sm admin-action" data-kr-quick="authenticated_users|Licenses">🔑 Přihlášení</button>
        <button data-requires="a_rights_edit" class="btn btn-primary btn-sm admin-action" data-kr-quick="common_users|LicensesIPFiltered">🏛 Z IP adres (studovna)</button>
        <button data-requires="a_rights_edit" class="btn btn-ghost btn-sm admin-action" data-kr-add>＋ Vlastní pravidlo…</button>
      </div>
      <div class="cf-help" style="margin-top:6px">Pravidla se sčítají: čtenáři stačí splnit kterékoli z nich. Uvnitř jednoho pravidla musí platit vše (např. přihlášený <i>a zároveň</i> z IP studovny).</div>`;
    const reload = () => { invalidate('rights:' + REPO); fillLicense(root, name, rerender); };
    boxA.onclick = e => {
      const q = e.target.closest('[data-kr-quick]');
      if (q) {
        const [role, crit] = q.dataset.krQuick.split('|');
        return openRuleEditor({ pid: REPO, license: name, action: 'a_read', onSaved: reload, preset: { role, crit } })
          .then(() => _applyPreset(role, crit));
      }
      if (e.target.closest('[data-kr-add]')) return openRuleEditor({ pid: REPO, license: name, onSaved: reload });
      const ed = e.target.closest('[data-kr-redit]');
      if (ed) return openRuleEditor({ right: mine.find(r => String(r.id) === ed.dataset.krRedit), license: name, onSaved: reload });
      const del = e.target.closest('[data-kr-rdel]');
      if (del) return deleteRule(mine.find(r => String(r.id) === del.dataset.krRdel), reload);
    };
  }

  /** Quick buttons: preselect role and criterion in the just-opened rule editor. */
  function _applyPreset(role, crit) {
    const box = document.getElementById('krRule');
    if (!box) return;
    const sel = box.querySelector('[data-k="role"]');
    if (sel && [...sel.options].some(o => o.value === role)) { sel.value = role; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    const radio = [...box.querySelectorAll('input[name="krCrit"]')].find(r => shortCrit(r.value) === crit);
    if (radio) { radio.checked = true; radio.dispatchEvent(new Event('change', { bubbles: true })); }
  }

  // ── Rights tab ────────────────────────────────────────────────────────────
  let _pid = REPO;
  let _view = 'roles';
  const _openRoles = new Set(['common_users', 'authenticated_users']);

  const CATS = [
    ['📖 Čtení a stahování dokumentů', ['a_read', 'a_pdf_read', 'a_content_generate']],
    ['🗂 Správa obsahu', ['a_index', 'a_import', 'a_delete', 'a_object_edit', 'a_set_accessibility', 'a_collections_read', 'a_collections_edit', 'a_able_tobe_part_of_collections', 'a_rebuild_processing_index']],
    ['⚙ Procesy', ['a_process_read', 'a_process_edit', 'a_owner_process_edit']],
    ['🔐 Administrace a oprávnění', ['a_admin_read', 'a_rights_edit', 'a_roles_read', 'a_roles_edit', 'a_criteria_read', 'a_admin_api_specification_read']],
    ['📊 Statistiky', ['a_statistics', 'a_statistics_edit', 'a_export_statistics', 'a_generate_nkplogs']],
    ['🔁 Replikace, ČDK a SDNNT', ['a_export_replications', 'a_import_replications', 'a_export_cdk', 'a_sdnnt_sync']],
    ['🗄 Úložiště (Akubra)', ['a_akubra_read', 'a_akubra_edit']],
  ];
  const PUBLIC_ROLES = ['common_users', 'authenticated_users', 'public_users'];
  const READER_ACTIONS = ['a_read', 'a_pdf_read', 'a_able_tobe_part_of_collections', 'a_collections_read'];

  /** Role-centred view: each role with its actions as switches, conditional rules listed per action. */
  function _rolesView(rights, actions, roles) {
    const order = Object.keys(ROLES);
    const sorted = [...(roles || [])].sort((a, b) => {
      const ia = order.indexOf(a.name), ib = order.indexOf(b.name);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.name.localeCompare(b.name);
    });
    const known = new Set(CATS.flatMap(c => c[1]));
    const cats = [...CATS, ['… Ostatní', actions.filter(a => !known.has(a))]]
      .map(([t, list]) => [t, list.filter(a => actions.includes(a))]).filter(([, list]) => list.length);
    return sorted.map(role => {
      const mine = (rights || []).filter(r => r.role?.name === role.name);
      const plain = new Set(mine.filter(r => !r.criterium).map(r => r.action));
      const cond = mine.filter(r => r.criterium);
      const summary = [plain.size ? `smí ${plain.size} ${plain.size === 1 ? 'akci' : plain.size < 5 ? 'akce' : 'akcí'}` : '',
        cond.length ? `${cond.length} podmíněn${cond.length === 1 ? 'é pravidlo' : cond.length < 5 ? 'á pravidla' : 'ých pravidel'}` : '']
        .filter(Boolean).join(' · ') || 'žádná oprávnění';
      return `<details class="cf-group kr-role" data-role="${esc(role.name)}" ${_openRoles.has(role.name) ? 'open' : ''}>
        <summary class="cf-group-sum"><span>👤 ${esc(ROLES[role.name] || role.name)}</span>
          <span class="cf-group-desc">${ROLES[role.name] ? `<span class="cf-mono">${esc(role.name)}</span> · ` : ''}${esc(summary)}</span></summary>
        <div class="cf-group-body">
          ${cats.map(([title, list]) => `<div class="cf-subttl">${title}</div><div class="kr-acts">${list.map(a => {
            const c = cond.filter(r => r.action === a);
            return `<div class="kr-act ${plain.has(a) ? 'on' : ''}">
              <label class="kr-act-main"><input data-requires="a_rights_edit" type="checkbox" class="cf-switch admin-action" data-kr-toggle="${esc(role.name)}|${a}" ${plain.has(a) ? 'checked' : ''}>
                <span><b>${esc(actionLabel(a))}</b><span class="cf-help">${esc((ACTIONS[a] || ['', a])[1])}</span></span></label>
              ${c.map(r => `<div class="kr-cond">⤷ ${esc(critInfo(r.criterium.qname).name)}${rightLicense(r) ? ` · <b>${esc(rightLicense(r))}</b>` : ''}${r.criterium.params?.objects?.length ? ` · ${esc(r.criterium.params.description || paramValuesText(r.criterium.params, critInfo(r.criterium.qname).param))}` : ''}
                <button data-requires="a_rights_edit" class="btn btn-ghost btn-sm btn-icon admin-action" data-kr-redit="${r.id}" title="Upravit">✏️</button>
                <button data-requires="a_rights_edit" class="btn btn-danger btn-sm btn-icon admin-action" data-kr-rdel="${r.id}" title="Smazat">🗑</button></div>`).join('')}
            </div>`;
          }).join('')}</div>`).join('')}
          <button data-requires="a_rights_edit" class="btn btn-ghost btn-sm admin-action" data-kr-add-role="${esc(role.name)}" style="margin-top:10px">＋ Podmíněné pravidlo pro tuto roli…</button>
        </div></details>`;
    }).join('');
  }

  async function renderRightsTab(root) {
    if (!Permissions.has('a_rights_edit')) return renderRolesAndCriteria(root);
    root.innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám práva z Krameria…</div>';
    let rights, actions, params, roles;
    try {
      [rights, actions, params, roles] = await Promise.all([
        api.rights(_pid), api.actions(_pid).then(a => a?.actions || []), _load('params', true), _load('roles', true)]);
    } catch (e) {
      root.innerHTML = `<div class="cf-warn" style="padding:12px">Práva nelze načíst: ${esc(e.message)}</div>
        <div class="cf-help" style="padding:0 12px">Je potřeba přihlášení s oprávněním „Editace práv“ (a_rights_edit) v Krameriu.</div>`;
      return;
    }
    const byAction = {};
    (rights || []).forEach(r => (byAction[r.action] = byAction[r.action] || []).push(r));
    const used = actions.filter(a => byAction[a]?.length);
    const unused = actions.filter(a => !byAction[a]?.length);
    const actionBlock = a => `<div class="cf-card kr-action">
        <div class="cf-card-hdr"><b>${esc(actionLabel(a))}</b><span class="cf-mono cf-help">${esc(a)}</span>
          <span class="cf-help">${esc((ACTIONS[a] || ['', ''])[1])}</span><span style="flex:1"></span>
          <button data-requires="a_rights_edit" class="btn btn-ghost btn-sm admin-action" data-kr-add-action="${esc(a)}">＋ Pravidlo</button></div>
        ${(byAction[a] || []).map(r => `<div class="kr-rule">${ruleSummary(r)}<span style="flex:1"></span>
          <button data-requires="a_rights_edit" class="btn btn-ghost btn-sm btn-icon admin-action" data-kr-redit="${r.id}">✏️</button>
          <button data-requires="a_rights_edit" class="btn btn-danger btn-sm btn-icon admin-action" data-kr-rdel="${r.id}">🗑</button></div>`).join('') || '<div class="cf-help">Žádná pravidla.</div>'}
      </div>`;
    root.innerHTML = `
      <div class="cf-main cf-main-narrow">
        <div class="cf-callout">Pravidla říkají, <b>kdo</b> smí <b>jakou akci</b> a <b>za jaké podmínky</b>. Pravidla pro stejnou akci se sčítají;
          části jednoho pravidla (role, licence, IP adresy…) musí platit současně. Změny platí v Krameriu okamžitě.
          Přístup ke konkrétní licenci nastavíte nejpohodlněji na záložce <b>Licence</b>.</div>
        <div class="cf-row" style="margin-bottom:14px;flex-wrap:wrap">
          <span class="kr-views">
            <button data-requires="a_rights_edit" class="cf-tab ${_view === 'roles' ? 'on' : ''}" data-kr-view="roles">👥 Podle rolí</button>
            <button data-requires="a_rights_edit" class="cf-tab ${_view === 'actions' ? 'on' : ''}" data-kr-view="actions">📋 Podle akcí</button>
          </span>
          <span style="flex:1"></span>
          <label class="cf-label" style="white-space:nowrap">Oprávnění pro objekt</label>
          <input class="input cf-mono" id="krPid" value="${esc(_pid)}" style="flex:1;max-width:420px">
          <button class="btn btn-ghost btn-sm" id="krPidGo">Zobrazit</button>
          ${_pid !== REPO ? `<button class="btn btn-ghost btn-sm" id="krPidRepo">Celý repozitář</button>` : '<span class="cf-help">uuid:1 = celý repozitář (všechny dokumenty)</span>'}
        </div>
        ${_view === 'roles' ? `<div class="cf-help" style="margin-bottom:10px">Zapnutím přepínače roli akci povolíte bez dalších podmínek. Podmíněná pravidla (licence, IP adresy…)
            jsou uvedená pod akcí. Role, které čtenářům přiděluje přihlašovací systém, přidáte dole v části Role.</div>${_rolesView(rights, actions, roles)}` : `
        ${CfgForm.group(`Akce s pravidly (${used.length})`, used.map(actionBlock).join('') || '<div class="cf-help">Pro tento objekt nejsou žádná pravidla.</div>', { icon: '🔐' })}
        ${unused.length ? CfgForm.group(`Další akce bez pravidel (${unused.length})`, unused.map(actionBlock).join(''), { icon: '➕', open: false }) : ''}`}
        ${CfgForm.group(`Sady parametrů (${(params || []).length})`, `
          <div class="cf-help" style="margin-bottom:8px">Pojmenované seznamy IP adres, zemí, domén nebo typů dokumentů, které pravidla používají.</div>
          ${(params || []).map(p => `<div class="kr-rule"><b>${esc(p.description || '(bez názvu)')}</b>
            <span class="cf-mono cf-help" title="${esc((p.objects || []).join('\n'))}">${esc((p.objects || []).map(prettyIp).join(', ').slice(0, 160))}</span><span style="flex:1"></span>
            <button data-requires="a_rights_edit" class="btn btn-ghost btn-sm btn-icon admin-action" data-kr-pedit="${p.id}">✏️</button>
            <button data-requires="a_rights_edit" class="btn btn-danger btn-sm btn-icon admin-action" data-kr-pdel="${p.id}">🗑</button></div>`).join('')}
          <button data-requires="a_rights_edit" class="btn btn-ghost btn-sm admin-action" data-kr-padd style="margin-top:6px">＋ Nová sada</button>`, { icon: '🧾', open: false })}
        ${CfgForm.group(`Role (${(roles || []).length})`, `
          <div class="cf-help" style="margin-bottom:8px">Role přiděluje čtenářům přihlašovací systém; zde je jen evidujete pro pravidla.</div>
          ${(roles || []).map(r => `<div class="kr-rule"><b>${esc(ROLES[r.name] || r.name)}</b><span class="cf-mono cf-help">${esc(r.name)}</span><span style="flex:1"></span>
            ${ROLES[r.name] ? '' : `<button data-requires="a_roles_edit|a_rights_edit" class="btn btn-danger btn-sm btn-icon admin-action" data-kr-roledel="${r.id}">🗑</button>`}</div>`).join('')}
          <button data-requires="a_roles_edit|a_rights_edit" class="btn btn-ghost btn-sm admin-action" data-kr-roleadd style="margin-top:6px">＋ Nová role</button>`, { icon: '👥', open: false })}
      </div>`;

    const again = () => renderRightsTab(root);
    root.querySelector('#krPidGo').onclick = () => { _pid = CfgUtil.cleanPid(root.querySelector('#krPid').value) || REPO; if (/^uuid:1$/i.test(_pid)) _pid = REPO; again(); };
    root.querySelector('#krPidRepo') && (root.querySelector('#krPidRepo').onclick = () => { _pid = REPO; again(); });
    root.querySelectorAll('details.kr-role').forEach(d => d.addEventListener('toggle', () => {
      d.open ? _openRoles.add(d.dataset.role) : _openRoles.delete(d.dataset.role);
    }));
    root.onchange = async e => {
      const t = e.target.closest('[data-kr-toggle]');
      if (!t) return;
      const [roleName, action] = t.dataset.krToggle.split('|');
      const role = roles.find(r => r.name === roleName);
      const want = t.checked;
      const apply = async () => {
        try {
          if (want) await api.createRight({ action, pid: _pid, role: { id: role.id, name: role.name } });
          else for (const r of rights.filter(x => x.role?.name === roleName && x.action === action && !x.criterium)) await api.deleteRight(r.id);
          UI.toast(`${ROLES[roleName] || roleName}: ${actionLabel(action)} ${want ? 'povoleno' : 'odebráno'} ✓`, 'success');
        } catch (err) { UI.toast('Změna se nepovedla: ' + err.message, 'error', 9000); }
        again();
      };
      // Guard the two easy mistakes: opening admin actions to the public, locking admins out.
      if (want && PUBLIC_ROLES.includes(roleName) && !READER_ACTIONS.includes(action)) {
        UI.confirm('Povolit všem?', `${ROLES[roleName]} by smělo „${actionLabel(action)}“. To je obvykle jen pro správce.`, apply, 'Přesto povolit');
        t.checked = false; return;
      }
      if (!want && roleName === 'kramerius_admin' && ['a_admin_read', 'a_rights_edit'].includes(action)) {
        UI.confirm('Odebrat správcům?', `Administrátoři by ztratili „${actionLabel(action)}“ — můžete si tím zavřít přístup do administrace.`, apply, 'Přesto odebrat');
        t.checked = true; return;
      }
      apply();
    };
    root.onclick = async e => {
      const v = e.target.closest('[data-kr-view]');
      if (v) { _view = v.dataset.krView; return again(); }
      const ar = e.target.closest('[data-kr-add-role]');
      if (ar) return openRuleEditor({ pid: _pid, role: ar.dataset.krAddRole, onSaved: again });
      const add = e.target.closest('[data-kr-add-action]');
      if (add) return openRuleEditor({ pid: _pid, action: add.dataset.krAddAction, onSaved: again });
      const ed = e.target.closest('[data-kr-redit]');
      if (ed) return openRuleEditor({ right: rights.find(r => String(r.id) === ed.dataset.krRedit), onSaved: again });
      const del = e.target.closest('[data-kr-rdel]');
      if (del) return deleteRule(rights.find(r => String(r.id) === del.dataset.krRdel), again);
      const pe = e.target.closest('[data-kr-pedit]');
      if (pe || e.target.closest('[data-kr-padd]')) return _paramEditor(pe ? params.find(p => String(p.id) === pe.dataset.krPedit) : null, again);
      const pd = e.target.closest('[data-kr-pdel]');
      if (pd) {
        const p = params.find(x => String(x.id) === pd.dataset.krPdel);
        return UI.confirm('Smazat sadu parametrů?', `${p.description || p.id}\nSadu nelze smazat, dokud ji používá nějaké pravidlo.`, async () => {
          try { await api.deleteParam(p.id); invalidate('params'); UI.toast('Sada smazána', 'success'); again(); }
          catch (err) { UI.toast('Nelze smazat: ' + err.message, 'error', 9000); }
        }, '🗑 Smazat');
      }
      if (e.target.closest('[data-kr-roleadd]')) {
        const name = prompt('Název nové role:');
        if (!name) return;
        try { await api.createRole(name.trim()); invalidate('roles'); UI.toast('Role vytvořena', 'success'); again(); }
        catch (err) { UI.toast('Chyba: ' + err.message, 'error'); }
        return;
      }
      const rd = e.target.closest('[data-kr-roledel]');
      if (rd) {
        const r = roles.find(x => String(x.id) === rd.dataset.krRoledel);
        return UI.confirm('Smazat roli?', `${r.name}\nRoli nelze smazat, dokud ji používá nějaké pravidlo.`, async () => {
          try { await api.deleteRole(r.id); invalidate('roles'); UI.toast('Role smazána', 'success'); again(); }
          catch (err) { UI.toast('Nelze smazat: ' + err.message, 'error', 9000); }
        }, '🗑 Smazat');
      }
    };
  }

  /** Independent roles / criteria access does not require editing rights. */
  async function renderRolesAndCriteria(root) {
    root.innerHTML = '<div class="inline-loader">Načítám oprávnění…</div>';
    const canRoles = Permissions.has('a_roles_read|a_roles_edit');
    const canCriteria = Permissions.has('a_criteria_read');
    try {
      const [roles, criteria] = await Promise.all([
        canRoles ? _load('roles', true) : [],
        canCriteria ? _load('criteria', true) : [],
      ]);
      const listing = criteria?.criteria || criteria || {};
      const list = Array.isArray(listing) ? listing : Object.entries(listing).map(([qname, criterion]) => ({ qname, ...criterion }));
      root.innerHTML = `<div class="cf-main cf-main-narrow">
        ${canRoles ? CfgForm.group('Role', (roles || []).map(role => `<div class="kr-rule">
          <b>${esc(role.name)}</b><span style="flex:1"></span>
          <button class="btn btn-danger btn-sm" data-requires="a_roles_edit" data-role-delete="${role.id}">🗑 Smazat</button></div>`).join('') +
          '<button class="btn btn-primary btn-sm" data-requires="a_roles_edit" data-role-create>＋ Nová role</button>') : ''}
        ${canCriteria ? CfgForm.group('Kritéria', list.map(c => `<div class="kr-rule">${esc(typeof c === 'string' ? c : (c.qname || c.name || c.label || ''))}</div>`).join('')) : ''}
      </div>`;
      root.onclick = async event => {
        if (!Permissions.has('a_roles_edit')) return;
        if (event.target.closest('[data-role-create]')) {
          const name = prompt('Název nové role:');
          if (!name?.trim()) return;
          try { await api.createRole(name.trim()); invalidate('roles'); renderRolesAndCriteria(root); }
          catch (error) { UI.toast(error.message, 'error'); }
        }
        const button = event.target.closest('[data-role-delete]');
        if (button) UI.confirm('Smazat roli?', 'Roli lze smazat, pouze pokud ji nepoužívá žádné pravidlo.', async () => {
          try { await api.deleteRole(button.dataset.roleDelete); invalidate('roles'); renderRolesAndCriteria(root); }
          catch (error) { UI.toast(error.message, 'error'); }
        }, 'Smazat');
      };
    } catch (error) { root.innerHTML = `<div class="cf-warn">${esc(error.message)}</div>`; }
  }

  function _paramEditor(p, onSaved) {
    const looksIp = !p || (p.objects || []).some(v => /^[\d\\.*]+$/.test(String(v)));
    const holder = { kind: looksIp ? 'ip' : 'values', desc: p?.description || '' };
    holder.values = _fromObjects(p?.objects, holder.kind);
    const body = _modal(p ? 'Upravit sadu parametrů' : 'Nová sada parametrů', p ? 'Změna se projeví ve všech pravidlech, která sadu používají.' : '', '<div id="krPBox"></div>',
      `<span style="flex:1"></span><button class="btn btn-ghost btn-sm" onclick="UI.closeModal('krModalBg')">Zrušit</button>
       <button data-requires="a_rights_edit" class="btn btn-primary btn-sm" id="krPSave">💾 Uložit</button>`);
    const draw = () => {
      body.querySelector('#krPBox').innerHTML = `
        <div class="cf-field"><label class="cf-label">Název</label><input class="input cf-input" id="krPDesc" value="${esc(holder.desc)}" placeholder="např. Studovna NK"></div>
        <label class="cf-row" style="margin:10px 0 6px"><input type="checkbox" id="krPIp" ${holder.kind === 'ip' ? 'checked' : ''}>
          <span class="cf-help">IP adresy — zápis s hvězdičkou (10.0.*) se převede na regulární výraz, jak ho Kramerius očekává</span></label>
        <label class="cf-label">${holder.kind === 'ip' ? 'IP adresy' : 'Hodnoty'}</label>
        ${_rowsHtml(holder.values, holder.kind)}`;
    };
    draw();
    body.onpaste = e => { _rowsEvent(e, holder, draw); };
    body.oninput = e => {
      if (_rowsEvent(e, holder, draw)) return;
      if (e.target.id === 'krPDesc') holder.desc = e.target.value;
    };
    body.onchange = e => { if (e.target.id === 'krPIp') { holder.kind = e.target.checked ? 'ip' : 'values'; draw(); } };
    body.onclick = e => { _rowsEvent(e, holder, draw); };
    document.getElementById('krPSave').onclick = async () => {
      const objects = _toObjects(holder.values, holder.kind);
      if (!objects.length) return UI.toast('Zadejte aspoň jednu hodnotu', 'warn');
      const json = { description: holder.desc.trim(), objects };
      try {
        if (p) await api.updateParam({ ...json, id: p.id }); else await api.createParam(json);
        invalidate('params'); closeModal(); UI.toast('Sada uložena ✓', 'success'); onSaved?.();
      } catch (e) { UI.toast('Chyba: ' + e.message, 'error'); }
    };
  }

  return { openRuleEditor, openLicenseEditor, fillLicense, renderRightsTab, invalidate, prettyIp, ipToRegex };
})();
window.KRights = KRights;
