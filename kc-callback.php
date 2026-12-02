<?php
/**
 * kc-callback.php — KC relay script
 *
 * Tento script se nasadí na HTTPS server (např. https://kramerius7.nkp.cz/k7_v2_cb.php)
 * a zaregistruje jako Valid Redirect URI v KC místo interní HTTP adresy aplikace
 *
 * Po přihlášení KC přesměruje sem s ?code=...&state=...
 * Tento script okamžitě přesměruje na skutečnou app adresu.
 *
 * Konfigurace:
 *   1. Nahrajte tento soubor na HTTPS server jako dostupný přes HTTPS URL
 *   2. V KC přidejte tuto HTTPS URL jako Valid Redirect URI
 *   3. V config.php nastavte: define('KC_REDIRECT_URI', 'https://vase-url/kc-callback.php');
 */

// Adresa vaší admin aplikace (kam přesměrovat po KC callbacku)
// Nastavte v config.local.php vedle tohoto souboru: define('APP_URL', 'http://<adresa>/k7_v2/');
if (is_file(__DIR__ . '/config.local.php')) require_once __DIR__ . '/config.local.php';
if (!defined('APP_URL')) { http_response_code(500); exit('APP_URL není nastaveno (config.local.php)'); }

// Předej všechny query parametry z KC (code, state, session_state)
$params = http_build_query($_GET);
$target = APP_URL . ($params ? '?' . $params : '');

header('Location: ' . $target, true, 302);
exit;
