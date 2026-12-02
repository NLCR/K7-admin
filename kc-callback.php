<?php
/**
 * kc-callback.php — KC relay script
 *
 * Nasadí se na HTTPS server a zaregistruje v KC jako Valid Redirect URI
 * (v config.php pak KC_REDIRECT_URI). Přesměruje na adresu aplikace.
 */

define('APP_URL', '/k7_v2/');

$params = http_build_query($_GET);
$target = APP_URL . ($params ? '?' . $params : '');

header('Location: ' . $target, true, 302);
exit;
