<?php
require_once __DIR__ . "/config.php";

// ── Inline API proxy ───────────────────────────────────────────────────────
// Dostupné přes index.php?proxy=1 (obchází rewrite rules)
if (isset($_GET['proxy'])) {
    require_once __DIR__ . '/permissions.php';
    header('Cache-Control: no-store');
    header('Content-Type: application/json; charset=utf-8');
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, Authorization');
    if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }

    $input = json_decode(file_get_contents('php://input'), true);
    if (!$input) { http_response_code(400); echo json_encode(['error'=>'Invalid JSON']); exit; }

    $method  = strtoupper($input['method']  ?? 'GET');
    $path    = $input['path']   ?? '';
    $body    = $input['body']   ?? null;
    $token   = k7_token($input['token'] ?? '');
    $apiBase = rtrim($input['apiBase'] ?? K7_API_BASE, '/');

    if (!$path || !preg_match('#^/(search|admin)/#', $path)) {
        http_response_code(400); echo json_encode(['error'=>'Invalid path: '.$path]); exit;
    }

    $url  = $apiBase . $path;
    k7_authorize_proxy($apiBase, $token, $method, $path, $body);
    $hdrs = ['Content-Type: application/json', 'Accept: application/json'];
    if ($token && $token !== 'dev-token') $hdrs[] = 'Authorization: Bearer ' . $token;

    $ch = curl_init($url);
    $curlOpts = [
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 30,
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_HTTPHEADER     => $hdrs,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_SSL_VERIFYPEER => false,
        CURLOPT_SSL_VERIFYHOST => false,
    ];
    if ($body !== null) $curlOpts[CURLOPT_POSTFIELDS] = json_encode($body);
    curl_setopt_array($ch, $curlOpts);
    $res      = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err      = curl_error($ch);
    curl_close($ch);

    if ($err) { http_response_code(502); echo json_encode(['error' => $err]); exit; }
    header('X-Proxy-Url: ' . $url);
    header('X-Proxy-Method: ' . $method);
    http_response_code($httpCode ?: 502);
    echo $res ?: json_encode(['error' => 'Empty response']);
    exit;
}
?>
<!DOCTYPE html>
<html lang="cs">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>K7 admin</title>
<link rel="stylesheet" href="assets/css/main.css?v=<?= filemtime(__DIR__.'/assets/css/main.css') ?>">
<link rel="stylesheet" href="assets/css/cfg.css?v=<?= filemtime(__DIR__.'/assets/css/cfg.css') ?>">
<!-- Keycloak JS adapter -->
<!-- keycloak.js se již nepoužívá — používáme vlastní PKCE flow přes auth-proxy.php --></script>
<!-- Chart.js -->
<script src="https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js"></script>
<style>.ip-installer { display: flex; flex-direction: column; gap: 8px; padding: 14px; border: 1px solid var(--teal); border-radius: var(--r); background: rgba(34,211,200,.06); }</style>
</head>
<body class="permissions-pending">

<!-- ═══ LOGIN OVERLAY — naplňuje Auth._showInstancePicker() ══════════════ -->
<div id="loginOverlay" style="
  position:fixed;inset:0;z-index:9999;
  background:radial-gradient(ellipse at 30% 60%,rgba(34,211,200,.08) 0%,transparent 55%),
             radial-gradient(ellipse at 75% 20%,rgba(167,139,250,.08) 0%,transparent 55%),
             var(--ink);
  display:flex;align-items:center;justify-content:center;">
  <!-- obsah vkládá auth.js dynamicky -->
  <div class="login-card">
    <div class="login-logo">📚</div>
    <div class="login-title">Kramerius 7</div>
    <div class="login-sub">Načítám seznam knihoven…</div>
    <div style="margin-top:20px;display:flex;justify-content:center"><div class="loader"></div></div>
    <div class="login-sep"></div>
    <div style="display:flex;justify-content:space-between;align-items:center">
      <div class="login-ver">v<?= APP_VERSION ?></div>
      <button onclick="KcHelp.open()"
        style="background:none;border:none;color:var(--mist);font-size:.8rem;cursor:pointer;
          padding:4px 8px;border-radius:4px;border:1px solid var(--border)">
        ❓ Nápověda KC
      </button>
    </div>
  </div>
</div>

<!-- KC Help Modal -->
<div id="kcHelpModal" style="display:none;position:fixed;inset:0;z-index:10000;
  background:rgba(0,0,0,.7);align-items:center;justify-content:center"
  onclick="if(event.target===this)this.style.display='none'">
  <div style="background:var(--ink-2);border:1px solid var(--border-mid);border-radius:12px;
    padding:24px 28px;max-width:700px;width:92%;max-height:88vh;overflow-y:auto">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px">
      <div style="font-weight:700;font-size:1.1rem;color:var(--white)">🔑 Konfigurace Keycloak</div>
      <button onclick="document.getElementById('kcHelpModal').style.display='none'"
        style="background:none;border:none;color:var(--mist);font-size:1.2rem;cursor:pointer">✕</button>
    </div>
    <p style="color:var(--mist);font-size:.88rem;line-height:1.7;margin-bottom:16px">
      Pro správné fungování přihlášení musí být v Keycloak klientu <strong style="color:var(--white)">krameriusClient</strong>
      správně nakonfigurované redirect URI a Web Origins.
    </p>
    <div style="background:var(--ink-3);border-radius:8px;padding:16px;margin-bottom:14px">
      <div style="font-weight:700;color:var(--teal);margin-bottom:8px;font-size:.88rem">📍 Valid Redirect URIs</div>
      <p style="color:var(--mist);font-size:.82rem;margin-bottom:8px">
        Přidejte URL vaší administrace (přesná adresa nebo wildcard):
      </p>
      <code style="display:block;background:var(--ink-4);padding:8px 12px;border-radius:6px;
        font-size:.8rem;color:var(--teal);word-break:break-all">
        http://<?= htmlspecialchars($_SERVER['HTTP_HOST'] ?? '') ?>/*
      </code>
    </div>
    <div style="background:var(--ink-3);border-radius:8px;padding:16px;margin-bottom:14px">
      <div style="font-weight:700;color:var(--teal);margin-bottom:8px;font-size:.88rem">🌐 Web Origins</div>
      <p style="color:var(--mist);font-size:.82rem;margin-bottom:8px">
        Přidejte origin (protokol + doménu bez lomítka na konci):
      </p>
      <code style="display:block;background:var(--ink-4);padding:8px 12px;border-radius:6px;
        font-size:.8rem;color:var(--teal)">
        http://<?= htmlspecialchars($_SERVER['HTTP_HOST'] ?? '') ?>
      </code>
    </div>
    <div style="background:var(--ink-3);border-radius:8px;padding:16px;margin-bottom:18px">
      <div style="font-weight:700;color:var(--gold);margin-bottom:8px;font-size:.88rem">⚠ Require SSL</div>
      <p style="color:var(--mist);font-size:.82rem">
        Pokud administrace běží na <strong>HTTP</strong> (ne HTTPS), musí být v
        <strong style="color:var(--white)">Realm Settings → General → Require SSL</strong>
        nastaveno na <strong style="color:var(--white)">none</strong>.
      </p>
    </div>
    <div style="background:var(--ink-3);border-radius:8px;padding:16px">
      <div style="font-weight:700;color:var(--mist);margin-bottom:8px;font-size:.88rem">📂 Kde to nastavit</div>
      <p style="color:var(--mist);font-size:.82rem;line-height:1.6">
        <strong style="color:var(--white)">KC Admin</strong> → Realm <code>kramerius</code>
        → Clients → <code>krameriusClient</code> → záložka <strong>Access settings</strong>
      </p>
    </div>
    <button onclick="document.getElementById('kcHelpModal').style.display='none'"
      style="margin-top:18px;width:100%;padding:10px;background:var(--teal);color:#000;
        border:none;border-radius:8px;font-weight:700;cursor:pointer;font-size:.9rem">
      Rozumím ✓
    </button>
  </div>
</div>

<!-- ═══ APP ═══════════════════════════════════════════════════════════════ -->
<div class="app">

  <!-- HEADER -->
  <header>
    <a class="logo" href="#">
      <div class="logo-icon">📚</div>
      K7 admin
    </a>
    <div class="hdr-sep"></div>
    <div class="inst-wrap">
      <label>Instance:</label>
      <select id="instanceSelect" class="input" style="min-width:220px;padding:6px 28px 6px 10px;font-size:.85rem"
              onchange="Instances.onChange(this.value)">
        <option>Načítám…</option>
      </select>
      <span id="instBadge" style="background:var(--ink-4);color:var(--mist);font-size:.72rem;padding:3px 8px;border-radius:4px;font-family:var(--mono)" title=""></span>
    </div>
    <div class="hdr-sep"></div>
    <div style="display:flex;align-items:center;gap:6px">
      <label style="color:var(--mist);font-size:.75rem;white-space:nowrap">Admin API:</label>
      <input type="text" id="adminApiInput"
        value="<?= htmlspecialchars(K7_API_BASE) ?>"
        placeholder="https://admin-api..."
        onchange="window.K7Config.adminApiBase=this.value.replace(/\/$/,'')"
        style="background:var(--ink-4);border:1px solid var(--border-mid);color:var(--cloud);
               padding:5px 10px;border-radius:6px;font-family:var(--mono);font-size:.72rem;width:280px">
    </div>
    <!-- Hidden inputs — runtime konfig pro JS (přepisuje instances.js) -->
    <input type="hidden" id="authorApiInput" value="<?= htmlspecialchars(K7_AUTHOR_API, ENT_QUOTES, 'UTF-8') ?>">
    <input type="hidden" id="apiBaseInput"   value="<?= htmlspecialchars(K7_API_BASE) ?>">
    <input type="hidden" id="publicBaseInput" value="<?= htmlspecialchars(K7_PUBLIC_BASE) ?>">
    <input type="hidden" id="appBaseInput" value="<?= rtrim(dirname($_SERVER['SCRIPT_NAME']), '/') ?>/">
    <input type="hidden" id="kcUrlInput"     value="<?= htmlspecialchars(KEYCLOAK_URL) ?>">
    <input type="hidden" id="kcRedirectUri" value="<?= htmlspecialchars(KC_REDIRECT_URI) ?>">
    <input type="hidden" id="kcRealmInput"   value="<?= htmlspecialchars(KEYCLOAK_REALM) ?>">
    <input type="hidden" id="kcClientInput"  value="<?= htmlspecialchars(KEYCLOAK_CLIENT) ?>">
    <div class="hdr-right">
      <span class="readonly-badge" id="readonlyBadge" title="">👁 Pouze čtení</span>
      <button id="themeToggle" onclick="UI.toggleTheme()"
        title="Přepnout světlý/tmavý režim"
        style="background:none;border:1px solid var(--border-mid);color:var(--mist);
          padding:5px 10px;border-radius:6px;cursor:pointer;font-size:.88rem;
          transition:border-color .15s,color .15s"
        onmouseover="this.style.color='var(--white)';this.style.borderColor='var(--border-strong)'"
        onmouseout="this.style.color='var(--mist)';this.style.borderColor='var(--border-mid)'">
        🌙
      </button>
      <div class="hdr-user" id="hdrUser">
        <span class="hdr-av">?</span>
        <span>Nepřihlášen</span>
      </div>
      <button class="btn btn-gold btn-sm" onclick="Docs.load()">↺ Obnovit</button>
      <button class="btn btn-ghost btn-sm" onclick="Auth.logout()">⏏ Odhlásit</button>
    </div>
  </header>

  <!-- TABS -->
  <div class="tabs-bar">
    <div class="tab active" data-tab="documents" onclick="switchTab('documents')">
      📋 Dokumenty <span class="tab-n" id="tabCountDocs">–</span>
    </div>
    <div class="tab" data-tab="analyzer" onclick="switchTab('analyzer')">
      🔍 UUID Analyzátor
    </div>
    <div class="tab" data-tab="operations" onclick="switchTab('operations')">
      ⚙ Operace
    </div>
    <div class="tab" data-tab="collections" onclick="switchTab('collections')">
      🗂️ Sbírky
    </div>
    <div class="tab" data-tab="curated" onclick="switchTab('curated')">
      📝 Kurátorské seznamy
    </div>
    <div class="tab" data-tab="processes" onclick="switchTab('processes')">
      📜 Procesy
    </div>
    <div class="tab" data-tab="activity" onclick="switchTab('activity')">
      👥 Aktivita uživatelů
    </div>
    <div class="tab" data-tab="config" onclick="switchTab('config')">
      ⚙️ Konfigurace
    </div>
    <div class="tab" data-tab="ips" data-requires="a_statistics" onclick="switchTab('ips')">
      🌐 IP adresy
    </div>
    <div class="tab" data-tab="stats" onclick="switchTab('stats')">
      📊 Statistiky
    </div>
  </div>

  <!-- MAIN -->
  <div class="main">

    <!-- ════ DOCUMENTS PANEL ═══════════════════════════════════════════════ -->
    <div class="panel active" id="panel-documents">


      <!-- View mode -->
      <div style="margin-bottom:14px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span style="color:var(--mist);font-size:.8rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em">Režim zobrazení:</span>
        <button class="btn btn-primary btn-sm vm-btn" data-vm="main"    onclick="setViewMode('main')">Hlavní díla</button>
        <button class="btn btn-ghost  btn-sm vm-btn" data-vm="volumes"  onclick="setViewMode('volumes')">Ročníky</button>
        <button class="btn btn-ghost  btn-sm vm-btn" data-vm="issues"   onclick="setViewMode('issues')">Čísla</button>
        <button class="btn btn-ghost  btn-sm vm-btn" data-vm="pages"    onclick="setViewMode('pages')">Strany</button>
        <button class="btn btn-ghost  btn-sm vm-btn" data-vm="all"      onclick="setViewMode('all')">Vše</button>
      </div>

      <!-- Search bar -->
      <div class="search-bar">
        <div class="srow">
          <div class="fg">
            <label>Název</label>
            <input type="text" class="input i-xl" id="filterTitle" placeholder="Vyhledat dle názvu…" oninput="Docs.debounce()">
          </div>
          <div class="fg">
            <label>Autor</label>
            <input type="text" class="input i-lg" id="filterAuthor" placeholder="Vyhledat dle autora…" oninput="Docs.debounce()">
          </div>
          <div class="fg">
            <label>UUID / PID</label>
            <input type="text" class="input i-md" id="filterUuid" placeholder="uuid:…" oninput="Docs.debounce()">
          </div>
          <div class="fg">
            <label>Rok od</label>
            <input type="number" class="input i-sm" id="filterYearFrom" placeholder="1800" oninput="Docs.debounce()">
          </div>
          <div class="fg">
            <label>Rok do</label>
            <input type="number" class="input i-sm" id="filterYearTo" placeholder="2025" oninput="Docs.debounce()">
          </div>
          <div class="fg" id="typeFilterGroup">
            <label>Typ</label>
            <select class="input" id="filterType" onchange="State.set('page',0);Docs.load()">
              <option value="">Všechny typy</option>
              <option value="monograph">Monografie</option>
              <option value="periodical">Periodikum</option>
              <option value="map">Mapa</option>
              <option value="graphic">Grafika</option>
              <option value="sheetmusic">Noty</option>
              <option value="archive">Archiv</option>
              <option value="manuscript">Rukopis</option>
              <option value="soundrecording">Zvukové záznamy</option>
              <option value="collection">Sbírka</option>
            </select>
          </div>
          <div class="fg">
            <label>Licence</label>
            <select class="input" id="filterLicense" onchange="State.set('page',0);Docs.load()">
              <option value="">Všechny</option>
            </select>
          </div>
          <div class="fg">
            <label>Rok úmrtí autora</label>
            <input type="number" class="input i-sm" id="filterDeathYear"
              placeholder="1925" min="1" max="2100"
              title="Hledá autory ve formátu 'Příjmení, Jméno, RRRR-RRRR'. Dotaz je pomalejší — kombinujte s dalšími filtry."
              oninput="State.set('page',0);Docs.load()">
          </div>
          <div class="fg">
            <label>Kurátorský seznam</label>
            <select class="input" id="filterCurated" onchange="State.set('page',0);Docs.load()">
              <option value="">— vše —</option>
            </select>
          </div>
          <div class="fg">
            <label>Na stránce</label>
            <select class="input" id="pageSize" onchange="State.set('page',0);Docs.load()">
              <option value="10">10</option>
              <option value="15">15</option>
              <option value="25">25</option>
              <option value="50">50</option>
              <option value="100" selected>100</option>
              <option value="200">200</option>
              <option value="500">500</option>
              <option value="1000">1000</option>
            </select>
          </div>
          <div style="display:flex;gap:8px;align-items:flex-end">
            <button class="btn btn-primary" onclick="State.set('page',0);Docs.load()">🔍 Hledat</button>
            <button class="btn btn-ghost"   onclick="Docs.clearFilters()">✕ Vymazat</button>
          </div>
        </div>
      </div>

      <!-- Table -->
      <div class="table-wrap">
        <div class="loader-ov" id="tableLoader"><div class="loader"></div></div>
        <div class="pager" id="pagerTop" style="margin-bottom:8px"></div>
        <div class="table-top" id="tableTop">
          <div class="table-top-l">
            <div class="table-ttl">Záznamy</div>
            <div class="table-meta" id="tableMetaText">Načítám…</div>
          </div>
          <div class="table-top-r">
            <button class="btn btn-ghost btn-sm" onclick="document.getElementById('chkAll').checked=true;Table.toggleAll(document.getElementById('chkAll'))">☑ Vše</button>
            <button class="btn btn-ghost btn-sm" onclick="document.getElementById('chkAll').checked=false;Table.toggleAll(document.getElementById('chkAll'))">☐ Zrušit</button>
          </div>
        </div>
        <div style="overflow-x:auto">
          <table class="dt" id="docsTable">
            <thead>
              <tr>
                <th class="c-chk"><input type="checkbox" class="chk" id="chkAll" onchange="Table.toggleAll(this)"></th>
                <th class="c-title" onclick="Table.setSort('title_sort')" style="cursor:pointer">Název <span class="si">↕</span></th>
                <th onclick="Table.setSort('authors.facet')">Autor <span class="si">↕</span></th>
                <th>UUID / PID</th>
                <th onclick="Table.setSort('date.str')">Rok <span class="si">↕</span></th>
                <th>Typ</th>
                <th>Licence</th>
                <th onclick="Table.setSort('created')" class="sorted">Vytvořeno <span class="si">↕</span></th>
                <th>SDNNT</th>
                <th>Stran</th>
                <th>Akce</th>
              </tr>
            </thead>
            <tbody id="docsBody">
              <tr><td colspan="11" style="text-align:center;padding:44px;color:var(--mist)">Klikněte na Hledat…</td></tr>
            </tbody>
          </table>
        </div>
        <div class="pager" id="pager"></div>
      </div>

    </div><!-- /panel-documents -->

    <!-- ════ ANALYZER PANEL ════════════════════════════════════════════════ -->
    <div class="panel" id="panel-analyzer">
      <div class="an-grid">
        <div class="an-panel">
          <h3>🔍 UUID Analyzátor</h3>
          <p class="an-hint">Zadejte UUID (každé na řádek nebo oddělené čárkou). Systém zjistí stav, licenci a dostupnost každého záznamu.</p>
          <textarea class="uuid-ta" id="uuidInput"
            placeholder="uuid:f236d820-ffec-11ef-9b34-5ef3fc9bb22f&#10;uuid:937ef670-745c-11f0-bb9b-005056827e51&#10;…"></textarea>
          <button class="btn btn-primary w-full mt-10" style="justify-content:center;padding:10px" onclick="Analyzer.run()">
            🔍 Analyzovat
          </button>
          <div id="anActionBar" style="margin-top:14px;padding:12px;background:var(--ink-3);border-radius:var(--r);display:none">
            <!-- Výběr -->
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;padding-bottom:10px;border-bottom:1px solid var(--border)">
              <label style="display:flex;align-items:center;gap:6px;font-size:.82rem;color:var(--mist);cursor:pointer">
                <input type="checkbox" id="anChkAll" checked onchange="Analyzer.toggleAll(this.checked)">
                <span id="anSelCount">0 vybráno</span>
              </label>
            </div>
            <!-- Indexace -->
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
              <span style="font-size:.75rem;color:var(--mist);font-weight:700;text-transform:uppercase;letter-spacing:.05em;min-width:100px">Indexace</span>
              <button data-requires="a_index|a_process_edit" data-permission-selection="analyzer" class="btn btn-primary btn-sm admin-action" onclick="Analyzer.bulkReindex()">↺ Reindexovat</button>
              <button data-requires="a_delete" data-permission-selection="analyzer" class="btn btn-danger btn-sm admin-action"  onclick="Analyzer.bulkDelete()">🗑 Smazat</button>
            </div>
            <!-- Licence -->
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
              <span style="font-size:.75rem;color:var(--mist);font-weight:700;text-transform:uppercase;letter-spacing:.05em;min-width:100px">Licence</span>
              <select class="input admin-action" data-requires="a_set_accessibility|a_process_edit" data-permission-selection="analyzer" id="anLicSelect" style="height:30px;padding:3px 8px;font-size:.8rem;min-width:160px">
                <option value="">— vybrat —</option>
              </select>
              <button data-requires="a_set_accessibility|a_process_edit" data-permission-selection="analyzer" class="btn btn-primary btn-sm admin-action" onclick="Analyzer.bulkSetLicense()">✓ Nastavit</button>
              <button data-requires="a_set_accessibility|a_process_edit" data-permission-selection="analyzer" class="btn btn-danger btn-sm admin-action"  onclick="Analyzer.bulkRemoveLicense()">✕ Odebrat</button>
            </div>
            <!-- Sbírky -->
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
              <span style="font-size:.75rem;color:var(--mist);font-weight:700;text-transform:uppercase;letter-spacing:.05em;min-width:100px">Sbírka</span>
              <select class="input admin-action" data-requires="a_collections_read" id="anColSelect" style="height:30px;padding:3px 8px;font-size:.8rem;min-width:200px">
                <option value="">— vybrat sbírku —</option>
              </select>
              <button data-requires="a_collections_edit" data-permission-target="anColSelect" class="btn btn-primary btn-sm admin-action" onclick="Analyzer.bulkAddToCollection()">➕ Přidat</button>
            </div>
            <!-- Kurátorský seznam -->
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span style="font-size:.75rem;color:var(--mist);font-weight:700;text-transform:uppercase;letter-spacing:.05em;min-width:100px">Kurátorský</span>
              <select class="input" data-requires="a_collections_edit" id="anCuratedSelect" style="height:30px;padding:3px 8px;font-size:.8rem;min-width:200px">
                <option value="">— vybrat seznam —</option>
              </select>
              <button data-requires="a_collections_edit" class="btn btn-primary btn-sm" onclick="Analyzer.bulkAddToCurated()">➕ Přidat</button>
            </div>
          </div>
        </div><!-- /an-panel -->
        <div class="an-results" id="anResults">
          <div class="empty-box"><div class="empty-ico">🔍</div><div class="empty-txt">Zadejte UUID pro analýzu</div></div>
        </div>
      </div><!-- /an-grid -->
    </div>

    <!-- ════ COLLECTIONS PANEL ═════════════════════════════════════════════ -->
    <div class="panel" id="panel-collections">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;flex-wrap:wrap;gap:10px">
        <div>
          <div style="font-weight:700;font-size:1.1rem;color:var(--white)">🗂️ Správa sbírek</div>
          <div style="color:var(--mist);font-size:.85rem;margin-top:3px">Vytvářejte, editujte a spravujte sbírky dokumentů</div>
        </div>
        <button data-requires="a_collections_edit" class="btn btn-primary" onclick="Collections.openCreate()">➕ Nová sbírka</button>
      </div>
      <div class="table-wrap" style="position:relative">
        <div id="colListWrap">
          <div class="inline-loader"><div class="loader"></div> Klikněte na záložku Sbírky pro načtení…</div>
        </div>
      </div>
    </div>

    <!-- ════ OPERATIONS PANEL ══════════════════════════════════════════════ -->
    <div class="panel" id="panel-operations">
      <div class="ops-grid">

        <div class="ops-card">
          <h3>↺ Reindexace</h3>
          <p class="ops-desc">Reindexovat jeden či více dokumentů nebo celý index.</p>
          <div class="fstack">
            <div class="fg"><label>UUID dokumentů <span class="uuid-count" data-uuid-count="opReindexUuid"></span></label><div class="uuid-list" id="opReindexUuid" data-uuid-list></div><div class="cf-help uuid-help">Jedno UUID na box. Vložený seznam (po řádcích, mezerách, čárkách nebo dle „uuid:“) se rozdělí automaticky.</div></div>
            <button data-requires="a_index|a_process_edit" class="btn btn-primary"  onclick="Actions.reindexSingle()">↺ Reindexovat dokumenty</button>
            <button data-requires="a_index|a_process_edit" class="btn btn-ghost" style="color:var(--gold)" onclick="Actions.reindexAllIndex()">⚠ Reindexovat celý index</button>
          </div>
        </div>

        <div class="ops-card">
          <h3>🗑 Odstranění</h3>
          <p class="ops-desc">Trvalé odstranění jednoho či více dokumentů. Tato akce je nevratná!</p>
          <div class="fstack">
            <div class="fg"><label>UUID dokumentů <span class="uuid-count" data-uuid-count="opDeleteUuid"></span></label><div class="uuid-list" id="opDeleteUuid" data-uuid-list></div><div class="cf-help uuid-help">Jedno UUID na box. Vložený seznam (po řádcích, mezerách, čárkách nebo dle „uuid:“) se rozdělí automaticky.</div></div>
            <button data-requires="a_delete" class="btn btn-danger" onclick="Actions.deleteSingle()">🗑 Odstranit dokumenty</button>
          </div>
        </div>

        <div class="ops-card">
          <h3>🏷 Správa licencí</h3>
          <p class="ops-desc">Nastavit nebo odebrat licenci jednomu či více dokumentům.</p>
          <div class="fstack">
            <div class="fg"><label>UUID dokumentů <span class="uuid-count" data-uuid-count="opLicUuid"></span></label><div class="uuid-list" id="opLicUuid" data-uuid-list></div><div class="cf-help uuid-help">Jedno UUID na box. Vložený seznam (po řádcích, mezerách, čárkách nebo dle „uuid:“) se rozdělí automaticky.</div></div>
            <div class="fg"><label>Licence</label><select class="input i-full" id="opLicValue"></select></div>
            <div class="row-btns">
              <button data-requires="a_set_accessibility|a_process_edit" class="btn btn-primary" style="flex:1" onclick="Actions.setLicenseSingle()">✓ Nastavit</button>
              <button data-requires="a_set_accessibility|a_process_edit" class="btn btn-danger"  style="flex:1" onclick="Actions.removeLicenseSingle()">✕ Odebrat</button>
            </div>
          </div>
        </div>

        <div class="ops-card">
          <h3>📊 Stav indexu</h3>
          <p class="ops-desc">Rychlý přehled aktuálního stavu Solr indexu.</p>
          <button class="btn btn-primary" onclick="_checkIndex()">📊 Načíst stav</button>
          <div id="indexStatus" style="margin-top:14px"></div>
        </div>

      </div>
    </div>

    <!-- ════ STATISTICS PANEL ══════════════════════════════════════════════ -->
    <!-- ════ IP ADRESY PANEL ═════════════════════════════════════════════ -->
    <div class="panel" id="panel-ips">
      <div class="stats-page">
        <section class="chart-card" id="ipActivitySection" data-requires="a_statistics">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px">
            <h3 style="margin:0">🌐 Aktivita podle IP adres</h3>
            <span class="cf-help">Denní limit · Europe/Prague</span>
          </div>
          <p class="cf-help">Přístupy zaznamenané statistikami Krameria. Každý den se vyhodnocuje samostatně; zákaz ukládáte až po potvrzení.</p>
          <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:end;margin:14px 0">
            <label class="cf-field">Od<input type="date" class="input" id="ipFrom"></label>
            <label class="cf-field">Do<input type="date" class="input" id="ipTo"></label>
            <label class="cf-field">Alespoň přístupů za den<input type="number" class="input" id="ipThreshold" value="35000" min="1" max="1000000000" step="1"></label>
            <button class="btn btn-primary" id="ipReportRun" onclick="IPActivity.report()">Načíst IP přehled</button>
          </div>
          <div class="cf-help" id="ipReportStatus" role="status" aria-live="polite"></div>
          <div class="cf-warn" id="ipReportWarnings" style="white-space:pre-line;margin:10px 0" hidden></div>
          <div id="ipReportRows" style="margin:12px 0"></div>
          <div data-requires="a_rights_edit" style="display:flex;gap:12px;align-items:end;flex-wrap:wrap;margin:14px 0">
            <button class="btn btn-ghost" onclick="IPActivity.manualBan()">Přidat ruční zákaz</button>
          </div>
          <details open style="margin-top:18px">
            <summary style="cursor:pointer;font-weight:700">Zabanované IP adresy · <span id="ipBanCount">0 aktivních</span></summary>
            <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:12px 0">
              <label><input type="checkbox" id="ipBanHistory" onchange="IPActivity.renderBans()"> Zobrazit i vypršené a odvolané</label>
              <button class="btn btn-ghost btn-sm" onclick="IPActivity.loadBans()">↻ Obnovit</button>
              <button class="btn btn-ghost btn-sm" onclick="IPActivity.downloadRules('apache')">Stáhnout pravidla Apache</button>
              <button class="btn btn-ghost btn-sm" onclick="IPActivity.downloadRules('nginx')">Stáhnout pravidla nginx</button>
            </div>
            <div id="ipBanRows"></div>
          </details>
          <details data-requires="a_rights_edit" style="margin-top:16px">
            <summary style="cursor:pointer;font-weight:700">Napojení webového serveru (Apache / nginx)</summary>
            <p class="cf-help">Webový server si přebírá pouze aktivní zákazy této knihovny. Připojení nastavte podle README a skriptu <code>scripts/sync-ip-bans.py</code> (volba <code>--server apache</code> nebo <code>--server nginx</code>).</p>
            <label class="cf-field">URL exportu<input class="input cf-mono" id="ipFeedUrl" readonly></label>
            <div class="cf-help" id="ipFeedStatus"></div>
            <button class="btn btn-ghost btn-sm" style="margin:10px 0" onclick="IPActivity.createFeedKey()">Vytvořit / obnovit klíč pro synchronizaci</button>
            <div id="ipFeedSecret" hidden>
              <label class="cf-field">Nový klíč — zkopírujte jej, znovu se nezobrazí<input class="input cf-mono" type="password" id="ipFeedToken" readonly autocomplete="off"></label>
              <button class="btn btn-ghost btn-sm" onclick="UI.copyText(document.getElementById('ipFeedToken').value)">Zkopírovat klíč</button>
            </div>
            <div style="margin-top:14px;display:flex;flex-direction:column;gap:8px">
              <label class="cf-field" style="max-width:260px">Webový server<select class="input" id="ipFeedServer" onchange="IPActivity.renderSetup()">
                <option value="apache">Apache 2.4</option><option value="nginx">nginx</option>
              </select></label>
              <div class="ip-installer">
                <b>Doporučeno: instalace jedním příkazem</b>
                <div class="cf-help">Skript se vygeneruje pro tuto knihovnu a zvolený server. Na webovém serveru spusťte <code>sudo bash install-ip-bans.sh</code> – nainstaluje synchronizaci, zapojí pravidla pro všechny weby na serveru (před zapnutím otestuje konfiguraci, při chybě vše vrátí), provede první synchronizaci a nastaví opakování každých 5 minut. Volby: <code>--dry-run</code> (jen ukáže, co by udělal), <code>--uninstall</code> (vše odebere).</div>
                <div class="cf-help" id="ipInstallerTokenNote"></div>
                <div><button class="btn btn-primary btn-sm" onclick="IPActivity.downloadInstaller()">⬇ Stáhnout instalační skript (install-ip-bans.sh)</button></div>
              </div>
              <details><summary class="cf-help" style="cursor:pointer;font-weight:600">Ruční postup (krok za krokem)</summary>
              <div style="display:flex;flex-direction:column;gap:8px;margin-top:8px">
              <div class="cf-help">Postup na webovém serveru (jednorázově), pak už jen pravidelná synchronizace:</div>
              <label class="cf-field">1. Uložte klíč (vytvořený výše) do souboru čitelného jen pro root<textarea class="input cf-mono" id="ipFeedStepKey" rows="2" readonly style="font-size:.78rem"></textarea></label>
              <label class="cf-field">2. Vytvořte výchozí soubor pravidel – zatím nikoho neblokuje; synchronizace ho pak přepisuje<textarea class="input cf-mono" id="ipFeedStepInit" rows="2" readonly style="font-size:.78rem"></textarea></label>
              <label class="cf-field"><span id="ipFeedStepConfLbl">3. Vložte soubor do konfigurace webu</span><textarea class="input cf-mono" id="ipFeedConf" rows="5" readonly style="font-size:.78rem"></textarea></label>
              <label class="cf-field">4. Stáhněte skript (tlačítko níže) a vyzkoušejte synchronizaci – <code>--dry-run</code> jen vypíše výsledek, nic nemění. Pak spouštějte bez <code>--dry-run</code> např. každých 5 minut (cron / systemd timer).<textarea class="input cf-mono" id="ipFeedCmd" rows="6" readonly style="font-size:.78rem"></textarea></label>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button class="btn btn-ghost btn-sm" onclick="UI.copyText(document.getElementById('ipFeedCmd').value)">Zkopírovat příkaz</button>
                <a class="btn btn-ghost btn-sm" href="scripts/sync-ip-bans.py?v=<?= filemtime(__DIR__.'/scripts/sync-ip-bans.py') ?>" download="sync-ip-bans.py">⬇ Stáhnout sync-ip-bans.py</a>
              </div>
              <div class="cf-help">Skript uložte na webový server do <code>/usr/local/sbin/sync-ip-bans.py</code> (mimo web) a spouštějte jako root. Vyžaduje pouze Python 3.</div>
              </div></details>
            </div>
          </details>
        </section>
      </div>
    </div>

    <div class="panel" id="panel-stats">
      <div class="stats-page">

        <!-- GA-like analytics header -->
        <div class="chart-card" style="margin-bottom:20px">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:14px">
            <div style="font-weight:700;color:var(--white);font-size:1rem">📈 Přehledy a analytika</div>
          </div>

          <!-- Filtry řádek 1: období + rychlé zkratky -->
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
            <div style="display:flex;gap:4px">
              <?php foreach([['1d','Dnes'],['7d','7 dní'],['30d','30 dní'],['90d','3 měs.'],['365d','rok']] as [$v,$l]): ?>
              <button class="btn btn-ghost btn-sm" onclick="Stats.gaQuick('<?= $v ?>')" id="gaQuick_<?= $v ?>"><?= $l ?></button>
              <?php endforeach; ?>
            </div>
            <div style="display:flex;gap:6px;align-items:center">
              <input type="date" class="input" id="gaFrom" value="<?= date('Y-m-d', strtotime('-30 days')) ?>" style="height:32px" onchange="Stats.loadGA()">
              <span style="color:var(--mist)">–</span>
              <input type="date" class="input" id="gaTo" value="<?= date('Y-m-d') ?>" style="height:32px" onchange="Stats.loadGA()">
            </div>
          </div>

          <!-- Filtry řádek 2: granularita + licence + model + tlačítko -->
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:16px">
            <div class="fg" style="margin:0">
              <select class="input" id="gaGranularity" style="height:32px" onchange="Stats.loadGA()">
                <option value="+1HOUR">Hodiny</option>
                <option value="+1DAY" selected>Dny</option>
                <option value="+7DAYS">Týdny</option>
                <option value="+1MONTH">Měsíce</option>
              </select>
            </div>
            <div class="fg" style="margin:0">
              <select class="input" id="gaLicense" style="height:32px" onchange="Stats.loadGA()">
                <option value="">Všechny licence</option>
              </select>
            </div>
            <div class="fg" style="margin:0">
              <select class="input" id="gaModelFilter" style="height:32px" onchange="Stats.loadGA()">
                <option value="">Všechny modely</option>
                <option value="monograph">Monografie</option>
                <option value="periodical">Periodika</option>
                <option value="map">Mapy</option>
                <option value="graphic">Grafika</option>
                <option value="sheetmusic">Hudebniny</option>
              </select>
            </div>
            <button class="btn btn-primary btn-sm" onclick="Stats.loadGA()">🔍 Načíst</button>
            <span id="gaLoadingSpinner" style="display:none"><div class="loader" style="width:18px;height:18px;border-width:2px"></div></span>
          </div>

          <!-- KPI karty -->
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin-bottom:16px">
            <div class="stat-card">
              <div class="stat-lbl">Celkem požadavků</div>
              <div class="stat-val c-teal" id="gaTotal">–</div>
              <div style="font-size:.72rem;color:var(--mist)" id="gaTotalTrend"></div>
            </div>
            <div class="stat-card">
              <div class="stat-lbl">Unikátní uživatelé</div>
              <div class="stat-val c-blue" id="gaUsers">–</div>
            </div>
            <div class="stat-card">
              <div class="stat-lbl">Průměr / periodu</div>
              <div class="stat-val c-purple" id="gaAvg">–</div>
            </div>
            <div class="stat-card">
              <div class="stat-lbl">Nejaktivnější</div>
              <div class="stat-val c-gold" style="font-size:1rem" id="gaTopDay">–</div>
            </div>
            <div class="stat-card">
              <div class="stat-lbl">Celkem dokumentů</div>
              <div class="stat-val c-teal" id="statsTotalCount">–</div>
            </div>
          </div>

          <!-- Chart label -->
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
            <span style="font-size:.75rem;color:var(--mist);font-weight:600;text-transform:uppercase;letter-spacing:.06em" id="gaChartLabel">Graf přístupů</span>
            <span style="font-size:.72rem;color:var(--mist)" id="gaChartRange"></span>
          </div>
          <!-- Bar chart -->
          <div id="gaTimelineWrap" style="height:200px;display:flex;align-items:flex-end;gap:2px;
            border-top:1px solid var(--border);padding-top:14px;position:relative">
            <p style="color:var(--mist);font-size:.85rem;align-self:center;width:100%;text-align:center">Klikněte na 🔍 pro zobrazení grafu</p>
          </div>
          <!-- X-axis labels -->
          <div id="gaXLabels" style="display:flex;justify-content:space-between;margin-top:4px">
          </div>
        </div>

        <!-- Top summary cards -->
        <div>
          <div class="stat-card" style="display:inline-flex;flex-direction:column;gap:4px;margin-bottom:16px;min-width:200px">
            <div class="stat-lbl">Celkem dokumentů</div>
            <div class="stat-val c-teal" id="statsTotalCount">–</div>
          </div>
        </div>

        <!-- 2-col: modely + licence -->
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:20px">
          <div class="chart-card">
            <h3>📘 Modely</h3>
            <p class="sub">Počet dokumentů dle typu</p>
            <div class="stats-top" id="statsSummary">
              <div class="inline-loader"><div class="loader"></div></div>
            </div>
            <div class="sg-title mt-16">Podrobný přehled</div>
            <div class="sl" id="statsModelList"></div>
          </div>
          <div class="chart-card">
            <h3>🏷 Licence</h3>
            <p class="sub">Dostupnost dokumentů</p>
            <div class="sl" id="statsLicList"></div>
          </div>
        </div>

        <!-- Statistiky zobrazení -->
        <div class="chart-card" id="statsViewsCard">
          <h3>👁 Zobrazení dokumentů</h3>
          <p class="sub">Nejčastěji zobrazované dokumenty dle statistik API</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:14px">
            <div class="fg">
              <label>Od</label>
              <input type="date" class="input" id="statsViewsFrom"
                value="<?= date('Y-m-d', strtotime('-30 days')) ?>">
            </div>
            <div class="fg">
              <label>Do</label>
              <input type="date" class="input" id="statsViewsTo"
                value="<?= date('Y-m-d') ?>">
            </div>
            <button class="btn btn-primary btn-sm" onclick="Stats.loadViews()">🔍 Načíst</button>
          </div>
          <div id="statsViewsContent">
            <p style="color:var(--mist);font-size:.85rem">Klikněte na Načíst pro zobrazení statistik zobrazení.</p>
          </div>
        </div>

        <!-- Timeline chart -->
        <div class="chart-card">
          <h3>📈 Přírůstky</h3>
          <p class="sub">Dokumenty přidané do indexu v čase</p>
          <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:14px;align-items:center">
            <div class="chart-ctrls" id="timelinePeriodBtns" style="margin-bottom:0">
              <span style="color:var(--mist);font-size:.78rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em">Období:</span>
              <button class="btn btn-primary btn-sm" data-period="day"   onclick="Stats.setPeriod('day')">Denní</button>
              <button class="btn btn-ghost  btn-sm" data-period="month"  onclick="Stats.setPeriod('month')">Měsíční</button>
              <button class="btn btn-ghost  btn-sm" data-period="year"   onclick="Stats.setPeriod('year')">Roční</button>
            </div>
            <div class="chart-ctrls" id="timelineModelBtns" style="margin-bottom:0">
              <span style="color:var(--mist);font-size:.78rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em">Zobrazit:</span>
              <button class="btn btn-primary btn-sm" data-model=""              onclick="Stats.setModel('')">Vše</button>
              <button class="btn btn-ghost  btn-sm" data-model="periodicalitem" onclick="Stats.setModel('periodicalitem')">📋 Čísla</button>
              <button class="btn btn-ghost  btn-sm" data-model="page"           onclick="Stats.setModel('page')">📄 Stránky</button>
              <button class="btn btn-ghost  btn-sm" data-model="monograph"      onclick="Stats.setModel('monograph')">📘 Monografie</button>
            </div>
          </div>
          <div class="chart-wrap" id="timelineWrap" style="height:300px">
            <div class="inline-loader"><div class="loader"></div></div>
          </div>
        </div>

      </div>
    </div>

    <!-- ════ PROCESSES PANEL ═════════════════════════════════════════════════ -->
    <div class="panel" id="panel-processes">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;flex-wrap:wrap;gap:10px">
        <div>
          <div style="font-weight:700;font-size:1.1rem;color:var(--white)">⚙ Procesy</div>
          <div style="color:var(--mist);font-size:.85rem;margin-top:3px">Spuštěné a proběhlé procesy indexace</div>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-primary" onclick="Processes.load()">↺ Obnovit</button>
          <button class="btn btn-ghost" id="btnAutoRefresh" onclick="Processes.toggleAutoRefresh()">▶ Auto-refresh (10s)</button>
        </div>
      </div>
      <div class="table-wrap" id="procWrap">
        <div class="inline-loader"><div class="loader"></div> Klikněte na záložku Procesy…</div>
      </div>
    </div>

    <!-- ════ CURATED LISTS PANEL ════════════════════════════════════════════ -->
    <div class="panel" id="panel-curated">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;flex-wrap:wrap;gap:10px">
        <div>
          <div style="font-weight:700;font-size:1.1rem;color:var(--white)">📝 Kurátorské seznamy</div>
          <div style="color:var(--mist);font-size:.85rem;margin-top:3px">Lokální seznamy dokumentů uložené v databázi · platné pro: <span id="curatedInstName" style="color:var(--teal)">–</span></div>
        </div>
        <button data-requires="a_collections_edit" class="btn btn-primary" onclick="Curated.openCreate()">➕ Nový seznam</button>
      </div>
      <div id="curatedWrap" class="table-wrap">
        <div class="inline-loader"><div class="loader"></div> Klikněte na záložku pro načtení…</div>
      </div>
    </div>

    <!-- ════ ACTIVITY PANEL ══════════════════════════════════════════════════ -->
    <div class="panel" id="panel-activity">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;flex-wrap:wrap;gap:10px">
        <div>
          <div style="font-weight:700;font-size:1.1rem;color:var(--white)">👥 Aktivita uživatelů</div>
          <div style="color:var(--mist);font-size:.85rem;margin-top:3px">Přístupy uživatelů dle statistického API</div>
        </div>
        <button class="btn btn-primary" onclick="Activity.load()">↺ Obnovit</button>
      </div>
      <!-- Filtry -->
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-bottom:16px;padding:14px;background:var(--ink-3);border-radius:var(--r)">
        <div class="fg">
          <label>Od</label>
          <input type="date" class="input" id="actFrom" value="<?= date('Y-m-d', strtotime('-30 days')) ?>">
        </div>
        <div class="fg">
          <label>Do</label>
          <input type="date" class="input" id="actTo" value="<?= date('Y-m-d') ?>">
        </div>
        <div class="fg">
          <label>Licence</label>
          <select class="input" id="actLicense">
            <option value="">— všechny —</option>
          </select>
        </div>
        <button class="btn btn-primary btn-sm" onclick="Activity.load()">🔍 Načíst</button>
      </div>
      <div id="actWrap">
        <p style="color:var(--mist);font-size:.85rem;padding:20px">Klikněte na záložku Aktivita uživatelů pro načtení.</p>
      </div>
    </div>

    <!-- ════ CONFIG PANEL ══════════════════════════════════════════════════════ -->
    <div class="panel" id="panel-config">
      <div style="font-weight:700;font-size:1.1rem;color:var(--white);margin-bottom:4px">⚙️ Konfigurace</div>
      <div style="color:var(--mist);font-size:.85rem;margin-bottom:16px">Web pro čtenáře, licence a oprávnění — vše se ukládá přímo do Krameria</div>
      <div id="configWrap">
        <p style="color:var(--mist);font-size:.85rem;padding:20px">Klikněte na záložku Konfigurace pro načtení.</p>
      </div>
    </div>

    </div><!-- /main -->

  <!-- ════ FIXED ACTION BAR ═══════════════════════════════════════════════ -->
  <div class="action-bar">
    <span class="ab-sel" id="abSelInfo">Nic nevybráno</span>
    <div class="ab-sep"></div>
    <div class="ab-grp">
      <span class="ab-lbl">Kopírovat</span>
      <button class="btn btn-ghost btn-sm" onclick="Actions.copyUUIDs()">📋 UUID</button>
      <button class="btn btn-ghost btn-sm" onclick="Actions.copyData()">📊 Data</button>
      <button class="btn btn-ghost btn-sm" onclick="Actions.exportCsv()">⬇ CSV</button>
    </div>
    <div class="ab-sep"></div>
    <div class="ab-grp">
      <span class="ab-lbl">Zařadit</span>
      <button data-requires="a_set_accessibility|a_process_edit" data-permission-selection="documents" class="btn btn-ghost btn-sm ab-assign-btn admin-action" data-assign="license" onclick="AssignPanel.toggle('license', this)"
              aria-expanded="false" aria-controls="abAssign" title="Nastavit licenci" aria-label="Nastavit licenci">⚖ Licence</button>
      <button data-requires="a_collections_read" class="btn btn-ghost btn-sm ab-assign-btn admin-action" data-assign="collection" onclick="AssignPanel.toggle('collection', this)"
              aria-expanded="false" aria-controls="abAssign" title="Přidat do sbírky" aria-label="Přidat do sbírky">🗂 Sbírka</button>
      <button data-requires="a_admin_read" class="btn btn-ghost btn-sm ab-assign-btn admin-action" data-assign="home" onclick="AssignPanel.toggle('home', this)"
              aria-expanded="false" aria-controls="abAssign" title="Přidat na úvodní stránku" aria-label="Přidat na úvodní stránku">⭐ Úvodní stránka</button>
      <button data-requires="a_collections_edit" class="btn btn-ghost btn-sm ab-assign-btn" data-assign="curated" onclick="AssignPanel.toggle('curated', this)"
              aria-expanded="false" aria-controls="abAssign" title="Přidat do kurátorského seznamu" aria-label="Přidat do kurátorského seznamu">📋 Kurátorský seznam</button>
    </div>
    <div class="ab-sep"></div>
    <div class="ab-grp">
      <span class="ab-lbl">Indexace</span>
      <button data-requires="a_index|a_process_edit" data-permission-selection="documents" class="btn btn-primary btn-sm admin-action" onclick="Actions.reindexSelected()">↺ Reindexovat</button>
      <button data-requires="a_delete" data-permission-selection="documents" class="btn btn-danger  btn-sm admin-action" onclick="Actions.deleteSelected()">🗑 Smazat</button>
    </div>

  </div>

  <!-- ════ ZAŘADIT: panel nad spodní lištou ═════════════════════════════ -->
  <div class="ab-assign" id="abAssign" role="dialog" aria-labelledby="abAssignTitle" hidden>
    <div class="ab-assign-hdr">
      <div><b id="abAssignTitle">Zařadit</b> <span class="ab-assign-count" id="abAssignCount"></span></div>
      <button class="modal-x" onclick="AssignPanel.close()" aria-label="Zavřít">✕</button>
    </div>
    <div class="ab-assign-empty" id="abAssignEmpty">Nejdřív označte dokumenty v tabulce (zaškrtnutím řádků).</div>
    <div class="ab-assign-grid">
      <section data-requires="a_set_accessibility|a_process_edit" data-permission-selection="documents" class="ab-card admin-action" data-card="license" data-title="Nastavit licenci">
        <div class="ab-card-hdr"><span class="ab-card-ico">⚖</span><div><b>Licence</b><div class="ab-card-desc">Nastaví nebo odebere licenci v Krameriu (spustí proces pro každý dokument).</div></div></div>
        <select class="input" id="abLicenseSelect"></select>
        <div class="ab-card-act">
          <button data-requires="a_set_accessibility|a_process_edit" data-permission-selection="documents" class="btn btn-primary btn-sm" onclick="Actions.setLicenseSelected()">✓ Nastavit</button>
          <button data-requires="a_set_accessibility|a_process_edit" data-permission-selection="documents" class="btn btn-danger btn-sm" onclick="Actions.removeLicenseSelected()">✕ Odebrat</button>
          <span class="ab-flex"></span>
          <button data-requires="a_admin_read" class="btn btn-ghost btn-sm" onclick="AssignPanel.go('config', 'licenses')" title="Názvy, akce a stránky licencí pro čtenáře">⚙ Nastavení licencí</button>
        </div>
      </section>
      <section data-requires="a_collections_read" class="ab-card admin-action" data-card="collection" data-title="Přidat do sbírky">
        <div class="ab-card-hdr"><span class="ab-card-ico">🗂</span><div><b>Sbírka</b><div class="ab-card-desc">Přidá dokumenty do sbírky v Krameriu (vidí ji čtenáři).</div></div></div>
        <select class="input" id="abColSelect"><option value="">— Vybrat sbírku —</option></select>
        <div class="ab-card-act">
          <button data-requires="a_collections_edit" data-permission-target="abColSelect" class="btn btn-primary btn-sm" onclick="Collections.addSelectedToCollection()">➕ Přidat</button>
          <span class="ab-flex"></span>
          <button class="btn btn-ghost btn-sm" onclick="AssignPanel.go('collections')">⚙ Spravovat sbírky</button>
        </div>
      </section>
      <section data-requires="a_admin_read" class="ab-card admin-action" data-card="home" data-title="Přidat na úvodní stránku">
        <div class="ab-card-hdr"><span class="ab-card-ico">⭐</span><div><b>Úvodní seznam</b><div class="ab-card-desc">Vybraná díla na úvodní stránce webu — objeví se tam hned.</div></div></div>
        <select class="input" id="abHomeSelect"><option value="">— Vybrat seznam —</option></select>
        <div class="ab-card-act">
          <button data-requires="a_admin_read" class="btn btn-primary btn-sm" onclick="HomeList.addSelected()">➕ Přidat</button>
          <span class="ab-flex"></span>
          <button class="btn btn-ghost btn-sm" onclick="AssignPanel.go('config', 'homepage')">⚙ Upravit úvodní stránku</button>
        </div>
      </section>
      <section data-requires="a_collections_edit" class="ab-card" data-card="curated" data-title="Přidat do kurátorského seznamu">
        <div class="ab-card-hdr"><span class="ab-card-ico">📋</span><div><b>Kurátorský seznam</b><div class="ab-card-desc">Interní pracovní seznam v administraci (čtenáři ho nevidí).</div></div></div>
        <select class="input" id="abCuratedSelect"><option value="">— Vybrat seznam —</option></select>
        <div class="ab-card-act">
          <button data-requires="a_collections_edit" class="btn btn-primary btn-sm" onclick="Curated.addSelected()">➕ Přidat</button>
          <span class="ab-flex"></span>
          <button class="btn btn-ghost btn-sm" onclick="AssignPanel.go('curated')">⚙ Spravovat seznamy</button>
        </div>
      </section>
    </div>
  </div>

</div><!-- /app -->

<!-- ════ COLLECTION DETAIL MODAL ═════════════════════════════════════════ -->
<div class="modal-bg" id="colDetailBg">
  <div class="modal" style="max-width:900px">
    <div class="modal-hdr">
      <div class="modal-hdr-tx">
        <div class="modal-ttl" id="colModalTtl">Sbírka</div>
        <div class="modal-sub" id="colModalSub"></div>
      </div>
      <button class="modal-x" onclick="UI.closeModal('colDetailBg')">✕</button>
    </div>
    <div class="modal-body" id="colModalBody"></div>
  </div>
</div>

<!-- ════ COLLECTION EDIT MODAL ═══════════════════════════════════════════ -->
<div class="modal-bg" id="colEditBg">
  <div class="modal" style="max-width:640px">
    <div class="modal-hdr">
      <div class="modal-hdr-tx">
        <div class="modal-ttl" id="colEditTtl">Sbírka</div>
      </div>
      <button class="modal-x" onclick="UI.closeModal('colEditBg')">✕</button>
    </div>
    <div class="modal-body">
      <input type="hidden" id="colEditPid">
        <div class="fstack">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div class="fg"><label>Název (CZE) *</label><input type="text" class="input i-full" id="colEditNameCze" placeholder="Český název…"></div>
            <div class="fg"><label>Název (ENG)</label><input type="text" class="input i-full" id="colEditNameEng" placeholder="English name…"></div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div class="fg"><label>Popis (CZE)</label><textarea class="input i-full" id="colEditDescCze" rows="3" style="resize:vertical" placeholder="Český popis…"></textarea></div>
            <div class="fg"><label>Popis (ENG)</label><textarea class="input i-full" id="colEditDescEng" rows="3" style="resize:vertical" placeholder="English description…"></textarea></div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div class="fg">
              <label>Náhled sbírky</label>
              <input type="hidden" id="colEditThumb" value="none">
              <div class="col-thumb">
                <div class="col-thumb-img"><img id="colEditThumbImg" alt="" hidden><span id="colEditThumbNone">bez náhledu</span></div>
                <div class="col-thumb-act">
                  <button data-requires="a_collections_edit" data-permission-target="colEditPid" type="button" class="btn btn-ghost btn-sm" onclick="Collections.pickThumb()">📚 Vybrat ze zařazených dokumentů</button>
                  <button data-requires="a_collections_edit" data-permission-target="colEditPid" type="button" class="btn btn-ghost btn-sm" onclick="Collections.uploadThumb()">⬆ Nahrát obrázek</button>
                </div>
              </div>
              <div class="cf-help" id="colEditThumbHint"></div>
            </div>
            <div class="fg">
              <label>Standalone</label>
              <select class="input i-full" id="colEditStandalone">
                <option value="false">Ne (interní)</option>
                <option value="true">Ano (veřejná sbírka)</option>
              </select>
            </div>
          </div>
          <div id="colThumbPicker" class="col-thumb-picker" hidden></div>
        </div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="UI.closeModal('colEditBg')">Zrušit</button>
      <button data-requires="a_collections_edit" data-permission-target="colEditPid" class="btn btn-primary" onclick="Collections.saveEdit()">✓ Uložit</button>
    </div>
  </div>
</div>

<!-- ════ DETAIL MODAL ════════════════════════════════════════════════════ -->
<div class="modal-bg" id="detailModalBg">
  <div class="modal">
    <div class="modal-hdr">
      <div class="modal-hdr-tx">
        <div class="modal-ttl" id="modalTtl">Detail</div>
        <div class="modal-sub" id="modalSub"></div>
      </div>
      <button class="modal-x" onclick="UI.closeModal('detailModalBg')">✕</button>
    </div>
    <div class="modal-body" id="modalBody"></div>
  </div>
</div>

<!-- ════ AUTHOR MODAL ════════════════════════════════════════════════════ -->
<div class="modal-bg" id="authorModalBg">
  <div class="modal" style="max-width:620px">
    <div class="modal-hdr">
      <div class="modal-hdr-tx">
        <div class="modal-ttl" id="authorTtl">Autor</div>
        <div class="modal-sub" id="authorSub"></div>
      </div>
      <button class="modal-x" onclick="UI.closeModal('authorModalBg')">✕</button>
    </div>
    <div class="modal-body" id="authorBody"></div>
  </div>
</div>

<!-- ════ CURATED DETAIL MODAL ═══════════════════════════════════════════ -->
<div class="modal-bg" id="curDetailBg">
  <div class="modal" style="max-width:900px">
    <div class="modal-hdr">
      <div class="modal-hdr-tx">
        <div class="modal-ttl" id="curDetailTtl">Kurátorský seznam</div>
        <div class="modal-sub" id="curDetailSub"></div>
      </div>
      <button class="modal-x" onclick="UI.closeModal('curDetailBg')">✕</button>
    </div>
    <div class="modal-body" id="curDetailBody" style="padding:20px"></div>
  </div>
</div>

<!-- ════ CURATED EDIT MODAL ══════════════════════════════════════════════ -->
<div class="modal-bg" id="curEditBg">
  <div class="modal" style="max-width:500px">
    <div class="modal-hdr">
      <div class="modal-hdr-tx">
        <div class="modal-ttl" id="curEditTtl">Kurátorský seznam</div>
      </div>
      <button class="modal-x" onclick="UI.closeModal('curEditBg')">✕</button>
    </div>
    <div class="modal-body">
      <input type="hidden" id="curEditId">
      <div class="fstack">
        <div class="fg"><label>Název *</label><input type="text" class="input i-full" id="curEditName" placeholder="Název seznamu…"></div>
        <div class="fg"><label>Popis</label><textarea class="input i-full" id="curEditDesc" rows="3" style="resize:vertical" placeholder="Volitelný popis…"></textarea></div>
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn btn-ghost" onclick="UI.closeModal('curEditBg')">Zrušit</button>
      <button data-requires="a_collections_edit" class="btn btn-primary" onclick="Curated.saveEdit()">✓ Uložit</button>
    </div>
  </div>
</div>

<!-- ════ PROCESS LOG MODAL ══════════════════════════════════════════════ -->
<div class="modal-bg" id="procLogBg">
  <div class="modal" style="max-width:900px">
    <div class="modal-hdr">
      <div class="modal-hdr-tx">
        <div class="modal-ttl" id="procLogTtl">Log procesu</div>
        <div class="modal-sub" id="procLogSub"></div>
      </div>
      <button class="modal-x" onclick="UI.closeModal('procLogBg')">✕</button>
    </div>
    <div class="modal-body" id="procLogBody" style="padding:16px"></div>
  </div>
</div>

<!-- ════ CONFIRM DIALOG ══════════════════════════════════════════════════ -->
<div class="confirm-bg" id="confirmBg">
  <div class="confirm-box">
    <div class="confirm-ttl" id="confirmTtl">Potvrdit</div>
    <div class="confirm-txt" id="confirmTxt"></div>
    <div class="confirm-btns">
      <button class="btn btn-ghost" id="confirmCancel">Zrušit</button>
      <button class="btn btn-danger" id="confirmOk">Potvrdit</button>
    </div>
  </div>
</div>

<!-- ════ ACTIVITY DETAIL MODAL ═════════════════════════════════════════ -->
<div class="modal-bg" id="actDetailBg" style="z-index:600" onclick="if(event.target===this)UI.closeModal('actDetailBg')">
  <div class="modal" style="max-width:720px;width:100%;max-height:85vh;display:flex;flex-direction:column;padding:0;overflow:hidden">
    <div style="display:flex;justify-content:space-between;align-items:center;
      padding:18px 22px;border-bottom:1px solid var(--border-mid);flex-shrink:0">
      <div class="modal-ttl" id="actDetailTtl" style="margin:0">Detail uživatele</div>
      <button class="btn btn-ghost btn-sm" onclick="UI.closeModal('actDetailBg')">✕</button>
    </div>
    <div id="actDetailBody" style="overflow-y:auto;flex:1;display:flex;flex-direction:column"></div>
  </div>
</div>

<!-- ════ TOAST CONTAINER ════════════════════════════════════════════════ -->
<div class="toast-wrap" id="toastWrap"></div>

<!-- ════ JS MODULES (pořadí záleží) ════════════════════════════════════ -->
<script>window.APP_VERSION = '<?= APP_VERSION ?>';</script>
<script src="assets/js/bundle.js?v=<?= filemtime(__DIR__.'/assets/js/bundle.js') ?>"></script>
<?php foreach (['kc-help', 'cfg-core', 'cfg-editor', 'cfg-rights', 'cfg-general', 'cfg-licenses', 'cfg-homepage', 'cfg-import', 'config-panel', 'assign-panel'] as $js): ?>
<script src="assets/js/<?= $js ?>.js?v=<?= filemtime(__DIR__."/assets/js/$js.js") ?>"></script>
<?php endforeach; ?>
<script src="assets/js/activity.js?v=<?= filemtime(__DIR__.'/assets/js/activity.js') ?>"></script>
<script src="assets/js/curated.js?v=<?= filemtime(__DIR__.'/assets/js/curated.js') ?>"></script>

<script>
// Pomocné funkce volané přímo z HTML
async function _checkIndex() {
  const el = document.getElementById('indexStatus');
  el.innerHTML = '<div class="inline-loader"><div class="loader"></div></div>';
  try {
    const data = await API.search({ q: '*:*', rows: 0 });
    el.innerHTML = `<div class="srow2" style="margin-top:8px">
      <div class="srow2-lbl">Celkem dokumentů v indexu</div>
      <div class="srow2-val" style="color:var(--teal)">${UI.fmtNum(data.response?.numFound || 0)}</div>
    </div>`;
  } catch (e) {
    el.innerHTML = `<p style="color:var(--rose);font-size:.88rem">⚠ ${UI.esc(e.message)}</p>`;
  }
}


</script>

</body>
</html>
