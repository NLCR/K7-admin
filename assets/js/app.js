/**
 * assets/js/app.js
 * Hlavní inicializace aplikace
 */

document.addEventListener('DOMContentLoaded', async () => {
  // 1. Init UI helpers
  UI.init();

  // 2. Load Kramerius instances into select
  await Instances.init();
  _updateReadonlyMode();

  // 3. Keycloak auth
  await Auth.init();
  _updateReadonlyMode();

  // 4. Načti dostupné licence z API
  _loadLicenses();

  // 5. Aktivuj záložku podle URL (nebo výchozí 'main'/'documents')
  setViewMode('main');
  const requestedTab = _tabFromUrl();
  const initialTab = Permissions.canTab(requestedTab) ? requestedTab : 'documents';
  UI.switchTab(initialTab);
  _updateUrl(initialTab, false);

  // 6. Načti data pro aktivní záložku
  if (initialTab === 'documents') {
    Docs.load();
  } else {
    _loadTabData(initialTab);
  }

  // 7. Načti sbírky a kurátorské seznamy hned při startu (naplní selecty v action baru)
  if (Permissions.canTab('collections')) Collections.load();
  if (Permissions.canTab('curated')) Curated.load();
  if (Permissions.has('a_admin_read')) window.HomeList?.refreshSelect();

  // 8. State → Action bar sync
  State.on('selection', () => Table.syncSelectionUI());
});

// ── LICENCE ────────────────────────────────────────────────────────────────
// Exportováno jako window._loadLicenses aby ji mohly volat i instances.js
async function _loadLicenses() {
  try {
    const data = await API.getLicenses();
    const lics = Array.isArray(data) ? data : (data.licenses || data.items || []);
    State.set('licenses', lics);
    // Naplnit všechny select boxy
    ['filterLicense', 'abLicenseSelect', 'opLicValue'].forEach(id => {
      UI.populateLicenseSelect(id, lics, id === 'filterLicense');
    });
  } catch (e) {
    // Fallback na pevná data
    const fallback = ['public','dnnto','onsite','dnnto,onsite'].map(v => ({ name: v }));
    ['filterLicense', 'abLicenseSelect', 'opLicValue'].forEach(id => {
      UI.populateLicenseSelect(id, fallback, id === 'filterLicense');
    });
  }
}

// ── VIEW MODE ────────────────────────────────────────────────────────────
function setViewMode(mode) {
  State.set('viewMode', mode);
  document.querySelectorAll('.vm-btn').forEach(b =>
    b.classList.toggle('btn-primary', b.dataset.vm === mode)
  );
  document.querySelectorAll('.vm-btn').forEach(b =>
    b.classList.toggle('btn-ghost', b.dataset.vm !== mode)
  );
  // Skrýt/zobrazit filtr Typ (smysluplný jen pro 'main')
  const typeGroup = document.getElementById('typeFilterGroup');
  if (typeGroup) typeGroup.style.display = mode === 'main' ? '' : 'none';
  State.set('page', 0);
  Docs.load();
}

// ── READ-ONLY MODE ───────────────────────────────────────────────────────
function _updateReadonlyMode() {
  const allowed = Permissions.has('a_index|a_process_edit|a_delete|a_set_accessibility|a_collections_edit|a_admin_read|a_rights_edit|a_roles_edit');
  document.body.classList.toggle('readonly', !allowed);

  // Badge v headeru
  const badge = document.getElementById('readonlyBadge');
  if (badge) {
    badge.style.display = allowed ? 'none' : 'inline-flex';
    if (!allowed) {
      const cur = Instances.getCurrent();
      badge.title = cur ? `Dostupné funkce ${cur.name} se řídí vašimi oprávněními v Krameriu.` : '';
    }
  }

  // Přerenderuj tabulku aby se zobrazily/schoval reindex button v řádcích
  const docs = State.get('docs');
  if (docs && docs.length) Table.render(docs);
}

// ── URL ROUTING ───────────────────────────────────────────────────────────
const TAB_SLUGS = {
  documents:   'dokumenty',
  analyzer:    'analyzator',
  operations:  'operace',
  collections: 'sbirky',
  curated:     'seznamy',
  processes:   'procesy',
  activity:    'aktivita',
  stats:       'statistiky',
  ips:         'ip-adresy',
  config:      'konfigurace',
};
const SLUG_TO_TAB = Object.fromEntries(Object.entries(TAB_SLUGS).map(([k, v]) => [v, k]));

function _appBasePath() {
  // Cesta k aplikaci bez posledního segmentu (index.php nebo slugu)
  const path = window.location.pathname;
  // Najdi /k7_v2/ nebo podobnou base — odstraň poslední segment pokud je to slug nebo index.php
  const lastSlug = path.split('/').filter(Boolean).pop();
  if (lastSlug && (SLUG_TO_TAB[lastSlug] || lastSlug === 'index.php')) {
    return path.slice(0, path.lastIndexOf('/' + lastSlug)) + '/';
  }
  return path.endsWith('/') ? path : path + '/';
}

function _tabFromUrl() {
  const path = window.location.pathname;
  const slug = path.split('/').filter(Boolean).pop();
  return SLUG_TO_TAB[slug] || 'documents';
}

function _updateUrl(name, push = true) {
  const slug = TAB_SLUGS[name];
  if (!slug) return;
  const newPath = _appBasePath() + slug;
  if (window.location.pathname === newPath) return;
  if (push) history.pushState({ tab: name }, '', newPath);
  else history.replaceState({ tab: name }, '', newPath);
}

window.addEventListener('popstate', e => {
  const tab = e.state?.tab || _tabFromUrl();
  UI.switchTab(tab);
  _loadTabData(tab);
});

function _loadTabData(name) {
  if (!Permissions.canTab(name)) return;
  if (name === 'processes') Processes.load();
  if (name === 'stats')       Stats.load();
  if (name === 'ips')         IPActivity.init();
  if (name === 'collections') Collections.load();
  if (name === 'curated')     Curated.load();
  if (name === 'activity')    Activity.load();
  if (name === 'config')      Config.load();
}

// ── TAB SWITCH ────────────────────────────────────────────────────────────
function switchTab(name) {
  if (!Permissions.canTab(name)) return Permissions.deny();
  UI.switchTab(name);
  _updateUrl(name);
  _loadTabData(name);
}

// ── RYCHLÉ ZKRATKY ────────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  // Ctrl+F → focus search (jen na záložce Dokumenty)
  if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
    const docsPanel = document.getElementById('panel-documents');
    const isDocsActive = docsPanel?.classList.contains('active');
    if (isDocsActive) {
      const el = document.getElementById('filterTitle');
      if (el) { e.preventDefault(); el.focus(); el.select(); }
    }
    // Na ostatních záložkách nechej prohlížeč otevřít nativní CTRL+F
  }
  // Ctrl+A → select all (jen na záložce Dokumenty)
  if ((e.ctrlKey || e.metaKey) && e.key === 'a' && document.activeElement.tagName !== 'INPUT') {
    const docsPanel = document.getElementById('panel-documents');
    if (docsPanel?.classList.contains('active')) {
      e.preventDefault();
      document.getElementById('chkAll').checked = true;
      Table.toggleAll(document.getElementById('chkAll'));
    }
  }
});
