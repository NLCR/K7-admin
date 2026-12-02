<?php
/**
 * api-proxy.php — K7 Admin API proxy
 *
 * Každý požadavek používá výhradně Bearer token volajícího uživatele.
 * Společná politika v permissions.php ověřuje efektivní práva v Krameriu.
 */
require_once __DIR__ . '/config.php';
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

// 1. Pošli Bearer token z Keycloak (zkus — některé K7 instance to akceptují)
if ($token && $token !== 'dev-token') {
    $hdrs[] = 'Authorization: Bearer ' . $token;
}

$ch = curl_init($url);
curl_setopt_array($ch, [
    CURLOPT_CUSTOMREQUEST  => $method,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT        => 30,
    CURLOPT_CONNECTTIMEOUT => 8,
    CURLOPT_HTTPHEADER     => $hdrs,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_SSL_VERIFYPEER => false,
    CURLOPT_SSL_VERIFYHOST => false,
]);

if ($body !== null && in_array($method, ['POST','PUT','PATCH'])) {
    curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
}

$resp = curl_exec($ch);
$code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
$err  = curl_error($ch);
curl_close($ch);

if ($err) {
    http_response_code(502);
    echo json_encode(['error'=>'cURL: '.$err, 'url'=>$url]);
    exit;
}

// Zachyť HTML error stránky
if ($resp && stripos($resp,'<html') !== false) {
    $title = '';
    if (preg_match('/<title[^>]*>(.*?)<\/title>/si', $resp, $m)) $title = trim(strip_tags($m[1]));
    http_response_code($code ?: 502);
    echo json_encode(['error'=>'API vrátilo HTML: '.$title, 'http'=>$code, 'url'=>$url]);
    exit;
}

http_response_code($code ?: 200);
echo ($resp !== false && $resp !== '') ? $resp : json_encode(['ok'=>true]);
