<?php
/** Instance-scoped read-only feed for Apache/nginx consumers; no browser token needed. */
require_once __DIR__ . '/ip-ban-store.php';
header('Cache-Control: no-store');
try {
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') k7_fail(405, 'Pouze GET.');
    $authorization = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if (!preg_match('/^Bearer ([A-Za-z0-9_-]{43})$/', $authorization, $match)) k7_fail(401, 'Chybí přístupový klíč exportu.');
    $instance = ipban_instance($_GET['instance'] ?? '');
    $db = ipban_db();
    $lookup = $db->prepare('SELECT token_hash FROM ip_ban_feed_keys WHERE instance=?');
    $lookup->execute([$instance['key']]);
    $key = $lookup->fetch();
    if (!$key || !hash_equals($key['token_hash'], hash('sha256', $match[1]))) k7_fail(403, 'Neplatný klíč pro tuto knihovnu.');
    $rows = ipban_rows($db, $instance['key'], true);
    $ips = array_values(array_unique(array_map(static function ($row) { return ipban_ip($row['ip']); }, $rows)));
    sort($ips, SORT_STRING);
    $format = $_GET['format'] ?? 'json';
    header('X-Content-Type-Options: nosniff');
    if ($format === 'json') {
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['version' => 1, 'instance' => $instance['key'], 'generated_at' => ipban_now(), 'ips' => $ips]);
    } elseif ($format === 'text') {
        header('Content-Type: text/plain; charset=utf-8');
        echo $ips ? implode("\n", $ips) . "\n" : '';
    } elseif ($format === 'apache') {
        header('Content-Type: text/plain; charset=utf-8');
        echo ipban_apache($ips);
    } elseif ($format === 'nginx') {
        header('Content-Type: text/plain; charset=utf-8');
        echo ipban_nginx($ips);
    } else k7_fail(400, 'Neplatný formát exportu.');
} catch (Throwable $error) {
    error_log('K7 IP ban feed: ' . $error->getMessage());
    k7_fail(503, 'Export zákazů není dostupný. Zachovejte poslední platný seznam.');
}
