/**
 * assets/js/config-panel.js
 * Záložka Konfigurace — konfigurace klienta Krameria uložená v Krameriu
 * (UI config API): obecná nastavení, úvodní stránka, licence, stránky
 * a soubory, import / záloha. Formuláře: cfg-*.js.
 */

var Config = (() => {
  const esc = CfgUtil.esc;
  const TABS = [
    { id: 'general',   icon: '🎛', name: 'Obecné',              section: 'general',       mod: () => CfgGeneral },
    { id: 'homepage',  icon: '🏠', name: 'Úvodní stránka',      section: 'curator-lists', mod: () => CfgHomepage },
    { id: 'licenses',  icon: '⚖', name: 'Licence',             section: 'licenses',      mod: () => CfgLicenses },
    { id: 'resources', icon: '📄', name: 'Stránky a soubory' },
    { id: 'import',    icon: '📥', name: 'Import a záloha' },
    { id: 'rights',    icon: '🔐', name: 'Oprávnění' },
  ];
  const NAMES = { general: 'Obecné', 'curator-lists': 'Úvodní stránka', licenses: 'Licence' };

  let _tab = 'general';
  let _instance = null;
  let _generation = 0;

  function allowedTabs() {
    return TABS.filter(t => t.id === 'rights'
      ? Permissions.has('a_rights_edit|a_roles_read|a_roles_edit|a_criteria_read')
      : Permissions.has('a_admin_read'));
  }

  function _root() { return document.getElementById('configWrap'); }

  async function load(tab) {
    if (tab) _tab = tab;
    const root = _root();
    if (!root) return;
    const tabs = allowedTabs();
    if (!tabs.length) { root.innerHTML = '<div class="empty-box">Ke konfiguraci nemáte oprávnění.</div>'; return; }
    if (!tabs.some(t => t.id === _tab)) _tab = tabs[0].id;
    const inst = window.K7Config.adminApiBase;
    const generation = ++_generation;
    if (_instance && _instance !== inst && CfgState.dirtySections().length) {
      UI.toast('Konfigurace jiné instance má neuložené změny — byly zahozeny.', 'warn');
    }
    if (_tab !== 'rights' && Permissions.has('a_admin_read') && (_instance !== inst || !CfgState.SECTIONS.every(CfgState.isLoaded))) {
      _instance = inst;
      root.innerHTML = '<div class="inline-loader" style="padding:30px"><div class="loader"></div> Načítám konfiguraci z Krameria…</div>';
      const loading = Promise.all(CfgState.SECTIONS.map(async s => {
        try {
          const data = await CfgApi.getConfig(s);
          if (generation !== _generation || inst !== window.K7Config.adminApiBase) return null;
          CfgState.setLoaded(s, data || {}); return null;
        }
        catch (e) { return `${NAMES[s]}: ${e.message}`; }
      }));
      const errors = (await loading).filter(Boolean);
      if (generation !== _generation || inst !== window.K7Config.adminApiBase) return;
    if (errors.length) {
        _renderShell(false);
        document.getElementById('cfgBody').innerHTML = `<div class="cf-warn" style="padding:16px">⚠ Konfiguraci nelze načíst z ${esc(inst)}:<br>${errors.map(esc).join('<br>')}
          <div class="cf-help" style="margin-top:8px">UI konfiguraci podporuje Kramerius 7.2.0 a novější; ukládat smí jen administrátor.</div>
          <button class="btn btn-ghost btn-sm" style="margin-top:10px" onclick="Config.reload()">↻ Zkusit znovu</button></div>`;
        _instance = null;
        return;
      }
    }
    _renderShell();
  }

  function reload() {
    _instance = null;
    load();
  }

  function _renderShell(render = true) {
    const root = _root();
    root.innerHTML = `
      <div class="cf-savebar" id="cfgSaveBar"></div>
      <div class="cf-tabs cf-tabs-main">${allowedTabs().map(t =>
        `<button class="cf-tab ${t.id === _tab ? 'on' : ''}" data-cfg-tab="${t.id}">${t.icon} ${t.name}<span class="cf-dot" data-dot="${t.section || ''}"></span></button>`).join('')}
        <span style="flex:1"></span>
        <span class="cf-help cf-inst">Instance: <span class="cf-mono">${esc(window.K7Config.adminApiBase || '')}</span></span>
      </div>
      <div class="cf-body" id="cfgBody"></div>`;
    root.querySelector('.cf-tabs-main').onclick = e => {
      const b = e.target.closest('[data-cfg-tab]');
      if (!b) return;
      load(b.dataset.cfgTab);
    };
    if (render) rerender();
    _updateSaveBar();
  }

  function rerender() {
    const body = document.getElementById('cfgBody');
    if (!body) return;
    const scroll = window.scrollY;
    const t = allowedTabs().find(x => x.id === _tab);
    if (!t) return;
    // A fresh element per render: every module installs its own listeners.
    const fresh = Object.assign(document.createElement('div'), { id: 'cfgBody', className: 'cf-body' });
    body.replaceWith(fresh);
    CfgForm.attach(fresh);
    if (t.mod) {
      t.mod().render(fresh);
      t.mod().attachExtra?.(fresh);
    } else if (t.id === 'rights') KRights.renderRightsTab(fresh);
    else if (t.id === 'resources') CfgEditor.renderResources(fresh);
    else if (t.id === 'import') CfgImport.render(fresh);
    window.scrollTo(0, scroll);
  }

  function _updateSaveBar() {
    const bar = document.getElementById('cfgSaveBar');
    if (!bar) return;
    const dirty = CfgState.dirtySections();
    document.querySelectorAll('[data-dot]').forEach(d => d.classList.toggle('on', !!d.dataset.dot && dirty.includes(d.dataset.dot)));
    bar.classList.toggle('on', dirty.length > 0 && Permissions.has('a_admin_read'));
    bar.innerHTML = dirty.length ? `
      <span>✎ Neuložené změny: <b>${dirty.map(s => NAMES[s]).join(', ')}</b></span>
      <span style="flex:1"></span>
      <button class="btn btn-ghost btn-sm" onclick="Config.discard()">↺ Zahodit</button>
      <button data-requires="a_admin_read" class="btn btn-primary btn-sm admin-action" onclick="Config.save()">💾 Uložit do Krameria</button>` : '';
  }

  async function save() {
    if (!Permissions.has('a_admin_read')) return Permissions.deny();
    const dirty = CfgState.dirtySections();
    if (!dirty.length) return;
    const mods = { general: CfgGeneral, licenses: CfgLicenses, 'curator-lists': CfgHomepage };
    const warnings = dirty.flatMap(s => mods[s].validate().map(w => `${NAMES[s]}: ${w}`));
    const doSave = async () => {
      const done = [];
      for (const s of dirty) {
        try {
          await CfgApi.saveConfig(s, CfgState.draft(s));
          CfgState.markSaved(s);
          done.push(NAMES[s]);
        } catch (e) {
          UI.toast(`${NAMES[s]}: uložení se nezdařilo — ${e.message}`, 'error', 9000);
        }
      }
      if (done.length) UI.toast(`Uloženo: ${done.join(', ')} ✓ Klient změny načte při příštím otevření stránky.`, 'success');
      if (dirty.includes('curator-lists')) HomeList.refreshSelect();
    };
    if (warnings.length) UI.confirm('Uložit i přes upozornění?', warnings.join('\n'), doSave, '💾 Přesto uložit');
    else return doSave();
  }

  function discard() {
    const dirty = CfgState.dirtySections();
    UI.confirm('Zahodit neuložené změny?', dirty.map(s => NAMES[s]).join(', '), () => {
      dirty.forEach(CfgState.revert);
      rerender();
    }, 'Zahodit');
  }

  CfgState.onChange(_updateSaveBar);
  window.addEventListener('beforeunload', e => {
    if (CfgState.dirtySections().length) { e.preventDefault(); e.returnValue = ''; }
  });

  return { load, reload, rerender, save, discard };
})();
window.Config = Config;
