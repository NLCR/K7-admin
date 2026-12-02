<?php
// Lokální (necommitované) hodnoty, např. interní adresy — viz config.local.php.example
if (is_file(__DIR__ . '/config.local.php')) require_once __DIR__ . '/config.local.php';

/**
 * Kramerius 7 Admin — konfigurace
 *
 * Keycloak URL se přepisuje dynamicky dle zvolené instance (instances.js → dbkram.json login pole).
 * Zde jsou výchozí hodnoty pro NDK K7.
 */
define('K7_API_BASE',    'https://admin-api.prod-k7.nkp.cz');
define('K7_PUBLIC_BASE', 'https://kramerius7.nkp.cz');
if (!defined('K7_AUTHOR_API')) define('K7_AUTHOR_API', '/api/aut/');

// Keycloak — výchozí pro NDK K7
// KEYCLOAK_URL = base adresa serveru BEZ lomítka na konci a BEZ /realms/...
define('KEYCLOAK_URL',   'https://eduid.kramerius7.nkp.cz');
define('KEYCLOAK_REALM', 'kramerius');
// client_id musí být registrovaný v Keycloak s povoleným redirect_uri na tuto doménu
define('KEYCLOAK_CLIENT','krameriusClient');

define('APP_VERSION',    '2.1.0');

// ── Přihlašovací údaje pro K7 Admin API (Shibboleth) ──────────────────────
// K7 admin API nepoužívá Bearer token, ale Shibboleth session.
// Způsoby autentizace (použijte jeden):
//
// Způsob A — přímý Shibboleth session cookie (zkopírujte z prohlížeče po přihlášení):
//   define('K7_ADMIN_COOKIE', '_shibsession_xxx=yyy; JSESSIONID=zzz');
//
// Způsob B — Basic auth (pokud admin API to podporuje):
//   define('K7_ADMIN_USER', 'admin_login');
//   define('K7_ADMIN_PASS', 'heslo');
//
// Způsob C — nechat prázdné (prohlížeč pošle Bearer token z KC přímo bez proxy):
define('K7_ADMIN_COOKIE', '');
define('K7_ADMIN_USER',   '');
define('K7_ADMIN_PASS',   '');

// ── Volitelné přepsání redirect URI pro Keycloak ──────────────────────────
// Pokud KC odmítá HTTP redirect_uri (http://<interní-adresa>/...), nastavte sem
// HTTPS adresu která je v KC zaregistrována jako Valid Redirect URI.
// Nechte prázdné pro automatické zjištění z window.location (výchozí).
// Příklad: define('KC_REDIRECT_URI', 'https://muj-server.nkp.cz/k7_v2/');
define('KC_REDIRECT_URI', '');
