<?php
/**
 * auth-proxy.php
 * Server-side proxy pro Keycloak token endpoint.
 *
 * Proč: Keycloak může mít CSP/CORS nastaveno jen pro vlastní doménu.
 * Tento script volá KC token endpoint ze serveru (bez CORS omezení)
 * a vrací token zpět JS klientovi.
 *
 * Keycloak-js adapter tuto proxy NEPODPORUJE nativně — používáme ji
 * jen pro Authorization Code exchange (code → token).
 *
 * Volání z JS (auth.js):
 *   POST /auth-proxy.php
 *   { action: "token", code, redirect_uri, kc_url, realm, client_id }
 *
 *   POST /auth-proxy.php
 *   { action: "refresh", refresh_token, kc_url, realm, client_id }
 *
 *   POST /auth-proxy.php
 *   { action: "logout", refresh_token, kc_url, realm, client_id }
 */

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
require_once __DIR__ . '/permissions.php';
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }
if ($_SERVER['REQUEST_METHOD'] !== 'POST')    { http_response_code(405); echo json_encode(['error'=>'Method Not Allowed']); exit; }

$body = json_decode(file_get_contents('php://input'), true);
if (!$body) { http_response_code(400); echo json_encode(['error'=>'Invalid JSON']); exit; }

$action    = $body['action']        ?? '';
$kcUrl     = rtrim($body['kc_url']  ?? '', '/');
$realm     = $body['realm']         ?? 'kramerius';
$clientId  = $body['client_id']     ?? 'krameriusClient';

if (!$kcUrl && !in_array($action, ['api_proxy', 'api_raw', 'permissions'], true)) { http_response_code(400); echo json_encode(['error'=>'kc_url required']); exit; }

// Základní URL KC token endpointu
$tokenUrl  = "{$kcUrl}/realms/{$realm}/protocol/openid-connect/token";
$logoutUrl = "{$kcUrl}/realms/{$realm}/protocol/openid-connect/logout";

switch ($action) {

  case 'permissions':
    $base = rtrim($body['apiBase'] ?? '', '/');
    $pid = $body['pid'] ?? 'uuid:1';
    if (!is_string($pid) || !$pid || strlen($pid) > 512) k7_fail(400, 'Neplatný identifikátor objektu.');
    echo json_encode(k7_permissions($base, $body['token'] ?? '', $pid), JSON_UNESCAPED_UNICODE);
    break;

  case 'token':
    // Authorization Code → Access Token
    $code        = $body['code']         ?? '';
    $redirectUri = $body['redirect_uri'] ?? '';
    $codeVerifier= $body['code_verifier']?? ''; // PKCE
    if (!$code) { http_response_code(400); echo json_encode(['error'=>'code required']); exit; }

    $params = [
      'grant_type'   => 'authorization_code',
      'client_id'    => $clientId,
      'code'         => $code,
      'redirect_uri' => $redirectUri,
    ];
    if ($codeVerifier) $params['code_verifier'] = $codeVerifier;

    echo _post($tokenUrl, $params);
    break;

  case 'refresh':
    $refreshToken = $body['refresh_token'] ?? '';
    if (!$refreshToken) { http_response_code(400); echo json_encode(['error'=>'refresh_token required']); exit; }

    echo _post($tokenUrl, [
      'grant_type'    => 'refresh_token',
      'client_id'     => $clientId,
      'refresh_token' => $refreshToken,
    ]);
    break;

  case 'logout':
    $refreshToken = $body['refresh_token'] ?? '';
    echo _post($logoutUrl, [
      'client_id'     => $clientId,
      'refresh_token' => $refreshToken,
    ]);
    break;

  case 'api_proxy':
    require_once __DIR__ . '/config.php';
    $method  = strtoupper($body['method']  ?? 'GET');
    $path    = $body['path']    ?? '';
    $apiBody = $body['body']    ?? null;
    $token   = k7_token($body['token'] ?? '');
    $apiBase = rtrim($body['apiBase'] ?? (defined('K7_API_BASE') ? K7_API_BASE : ''), '/');

    if (!$path || !preg_match('#^/(search|admin)/#', $path)) {
        http_response_code(400); echo json_encode(['error' => 'Invalid path: '.$path]); break;
    }
    $url  = $apiBase . $path;
    k7_authorize_proxy($apiBase, $token, $method, $path, $apiBody);

    // DEBUG pro sbírky — loguj požadavek
    $isCollectionOp = strpos($path, '/collections') !== false;
    if ($isCollectionOp) {
        $logLine = date('Y-m-d H:i:s') . " [$method] $url"
            . ($apiBody !== null ? ' BODY: ' . json_encode($apiBody) : '') . "\n";
        @file_put_contents(__DIR__ . '/collections_debug.log', $logLine, FILE_APPEND);
    }

    $hdrs = ['Accept: application/json'];
    if ($token && $token !== 'dev-token') $hdrs[] = 'Authorization: Bearer ' . $token;

    $postFields = null;
    if ($apiBody !== null) {
    // PHP deserializuje prázdné {} jako [] — K7 potřebuje objekty
    foreach (['descriptions', 'contents', 'keywords'] as $f) {
        if (isset($apiBody[$f]) && $apiBody[$f] === []) {
            $apiBody[$f] = new stdClass();
        }
    }

    $postFields = json_encode($apiBody, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $hdrs[] = 'Content-Type: application/json';
    }

    $ch = curl_init($url);
    $opts = [
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 60,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_HTTPHEADER     => $hdrs,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_SSL_VERIFYPEER => false,
        CURLOPT_SSL_VERIFYHOST => false,
        CURLOPT_ENCODING       => '',
    ];
    if ($postFields !== null) $opts[CURLOPT_POSTFIELDS] = $postFields;
    curl_setopt_array($ch, $opts);
    $res      = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err      = curl_error($ch);
    curl_close($ch);

    if ($err) { http_response_code(502); echo json_encode(['error' => 'cURL: ' . $err, 'url' => $url]); break; }
    // DEBUG — loguj odpověď pro sbírky
    if ($isCollectionOp) {
        $logLine = date('Y-m-d H:i:s') . " RESPONSE $httpCode: " . substr($res ?? '', 0, 500) . "
";
        @file_put_contents(__DIR__ . '/collections_debug.log', $logLine, FILE_APPEND);
    }
    header('X-Proxy-Url: ' . substr($url, 0, 300)); // dlouhá URL (pid:(… OR …)) přetekla buffer hlaviček nginx → 502
    header('X-Proxy-Method: ' . $method);
    header('X-Proxy-Status: ' . $httpCode);
    header('Content-Type: application/json; charset=utf-8');
    http_response_code($httpCode ?: 502);

    $trimmed = ltrim($res ?? '');
    $isHtml  = stripos($trimmed, '<!doctype') === 0
            || stripos($trimmed, '<html') === 0;

    if (!$res && in_array($httpCode, [200, 201, 204])) {
        echo json_encode(['ok' => true, 'status' => $httpCode]);
    } elseif ($isHtml) {
        preg_match('/<title[^>]*>(.*?)<\/title>/si', $res, $m);
        $title = html_entity_decode(strip_tags($m[1] ?? "Server Error $httpCode"), ENT_QUOTES, 'UTF-8');
        $title = trim(preg_replace('/\s+/', ' ', $title));
        // Zkus extrahovat zprávu z Tomcat/Spring error page
        preg_match('/<b>Message<\/b>\s*<[^>]+>(.*?)<\/[^>]+>/si', $res, $msg);
        $detail = '';
        if (!empty($msg[1])) $detail = html_entity_decode(strip_tags($msg[1]), ENT_QUOTES, 'UTF-8');
        echo json_encode(['error' => $title . ($detail ? ': ' . trim($detail) : ''), 'status' => $httpCode, 'url' => $url]);
    } elseif (!$res) {
        echo json_encode(['error' => "HTTP $httpCode: Prázdná odpověď", 'url' => $url]);
    } elseif ($httpCode >= 400) {
        // Chyba — vrať odpověď API (může obsahovat detail chyby) + přidej status
        $decoded = json_decode($res, true);
        if ($decoded !== null) {
            $decoded['_status'] = $httpCode;
            $decoded['_url'] = $url;
            echo json_encode($decoded);
        } else {
            echo json_encode(['error' => "HTTP $httpCode", 'detail' => substr($res, 0, 500), 'url' => $url]);
        }
    } else {
        echo $res;
    }
    break;

  case 'api_raw':
    // Byte-exact proxy for the UI configuration API (/ui-config/*) and for
    // licences, rights and roles: JSON is passed through as a string (api_proxy
    // decodes it into PHP arrays and would turn empty objects {} into []), HTML
    // pages as text and images as base64. Only these paths, and only on the
    // configured Kramerius instances.
    require_once __DIR__ . '/config.php';
    $method  = strtoupper($body['method'] ?? 'GET');
    $path    = $body['path'] ?? '';
    $token   = k7_token($body['token'] ?? '');
    $apiBase = rtrim($body['apiBase'] ?? '', '/');

    if (!in_array($method, ['GET', 'POST', 'PUT', 'DELETE'], true)
        || !(preg_match('#^/search/api/(admin|client)/v7\.0/ui-config(/[A-Za-z0-9._/-]*)?$#', $path)
             || preg_match('#^/search/api/admin/v7\.0/(licenses|rights|roles|collections)(/[A-Za-z0-9._:/-]*)?(\?[A-Za-z0-9._:,&=%-]*)?$#', $path)
             || $path === '/search/api/client/v7.0/info')
        || strpos($path, '..') !== false) {
        http_response_code(400); echo json_encode(['error' => 'Invalid request path']); break;
    }
    if (!in_array($apiBase, _known_api_bases(), true)) {
        http_response_code(400); echo json_encode(['error' => 'Unknown API base: ' . $apiBase]); break;
    }
    $policyBody = isset($body['body']) ? json_decode($body['body'], true) : null;
    k7_authorize_proxy($apiBase, $token, $method, $path, $policyBody);

    $hdrs = ['Accept: */*'];
    if ($token && $token !== 'dev-token') $hdrs[] = 'Authorization: Bearer ' . $token;

    $payload = null;
    if (isset($body['bodyB64'])) {
        $payload = base64_decode($body['bodyB64'], true);
        if ($payload === false) { http_response_code(400); echo json_encode(['error' => 'Invalid base64 body']); break; }
    } elseif (isset($body['body'])) {
        $payload = (string)$body['body'];
    }
    if ($payload !== null) {
        $hdrs[] = 'Content-Type: ' . preg_replace('/[\r\n]/', '', $body['contentType'] ?? 'application/json');
    }

    $ch = curl_init($apiBase . $path);
    $opts = [
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 60,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_HTTPHEADER     => $hdrs,
        CURLOPT_SSL_VERIFYPEER => false,
        CURLOPT_SSL_VERIFYHOST => false,
        CURLOPT_ENCODING       => '',
    ];
    if ($payload !== null) $opts[CURLOPT_POSTFIELDS] = $payload;
    curl_setopt_array($ch, $opts);
    $res      = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $ctype    = curl_getinfo($ch, CURLINFO_CONTENT_TYPE) ?: 'application/octet-stream';
    $err      = curl_error($ch);
    curl_close($ch);

    if ($err) { http_response_code(502); echo json_encode(['error' => 'cURL: ' . $err]); break; }
    header('X-Proxy-Status: ' . $httpCode);
    header('Content-Type: ' . $ctype);
    http_response_code($httpCode ?: 502);
    echo $res;
    break;

  default:
    http_response_code(400);
    echo json_encode(['error' => 'Unknown action: ' . $action]);
}

// API base URLs the raw proxy may talk to: the instances in dbkram.json plus config.php.
function _known_api_bases(): array {
  $bases = [];
  if (defined('K7_API_BASE')) $bases[] = rtrim(K7_API_BASE, '/');
  $list = json_decode(@file_get_contents(__DIR__ . '/dbkram.json') ?: '[]', true);
  foreach (is_array($list) ? $list : [] as $inst) {
    foreach (['api', 'adminApi', 'searchApi'] as $k) {
      if (!empty($inst[$k])) $bases[] = rtrim($inst[$k], '/');
    }
  }
  return array_values(array_unique($bases));
}

// ── cURL helper ────────────────────────────────────────────────────────────
function _post(string $url, array $params): string {
  $ch = curl_init($url);
  curl_setopt_array($ch, [
    CURLOPT_POST           => true,
    CURLOPT_POSTFIELDS     => http_build_query($params),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT        => 15,
    CURLOPT_HTTPHEADER     => ['Content-Type: application/x-www-form-urlencoded'],
    // Pokud KC má self-signed cert na interní síti, odkomentujte:
    // CURLOPT_SSL_VERIFYPEER => false,
    // CURLOPT_SSL_VERIFYHOST => false,
  ]);
  $resp     = curl_exec($ch);
  $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
  $err      = curl_error($ch);
  curl_close($ch);

  if ($err) return json_encode(['error' => 'cURL: ' . $err]);

  // Předáme HTTP status kód z KC
  http_response_code($httpCode);
  return $resp ?: json_encode(['error' => 'Empty response from KC']);
}
