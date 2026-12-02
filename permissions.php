<?php
/** Shared authorization for every proxy and for the local curated-list API. */
require_once __DIR__ . '/config.php';

function k7_fail(int $status, string $message): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode(['error' => $message], JSON_UNESCAPED_UNICODE);
    exit;
}

function k7_instance(string $base): array {
    $base = rtrim($base, '/');
    $instances = json_decode(@file_get_contents(__DIR__ . '/dbkram.json') ?: '[]', true);
    foreach (is_array($instances) ? $instances : [] as $instance) {
        foreach (['api', 'adminApi', 'searchApi'] as $key) {
            if (!empty($instance[$key]) && rtrim($instance[$key], '/') === $base) return $instance;
        }
    }
    if (defined('K7_API_BASE') && $base === rtrim(K7_API_BASE, '/')) return ['api' => $base];
    k7_fail(400, 'Neznámá instance API.');
}

function k7_token($token): string {
    if (!is_string($token) || preg_match('/[\x00-\x20\x7f]/', $token)) k7_fail(400, 'Neplatný token.');
    return $token === 'dev-token' ? '' : $token;
}

function k7_user_json(string $base, string $path, string $token): array {
    $ch = curl_init(rtrim($base, '/') . $path);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => ['Accept: application/json', 'Authorization: Bearer ' . $token],
        CURLOPT_CONNECTTIMEOUT => 8,
        CURLOPT_TIMEOUT => 20,
        CURLOPT_FOLLOWLOCATION => false,
    ]);
    $response = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $error = curl_error($ch);
    curl_close($ch);
    if ($status === 401 || $status === 403) k7_fail($status, 'Přihlášení nebo oprávnění uživatele není platné.');
    if ($error || $status !== 200) k7_fail(502, 'Nelze ověřit oprávnění v Krameriu.');
    $data = json_decode($response, true);
    if (!is_array($data)) k7_fail(502, 'Neplatná odpověď při ověřování oprávnění.');
    return $data;
}

function k7_permissions(string $base, string $token, string $pid = 'uuid:1'): array {
    static $cache = [];
    $instance = k7_instance($base);
    $token = k7_token($token);
    if (!$token) k7_fail(401, 'Pro tuto akci je nutné přihlášení.');
    $searchBase = $instance['searchApi'] ?? $instance['api'];
    $identityKey = $searchBase . ':' . hash('sha256', $token);
    if (!isset($cache[$identityKey])) {
        $user = k7_user_json($searchBase, '/search/api/client/v7.0/user', $token);
        if (($user['authenticated'] ?? false) !== true) k7_fail(401, 'Uživatel není přihlášen do této instance.');
        $cache[$identityKey] = $user;
    }
    $actionsKey = $identityKey . ':' . $pid;
    if (!isset($cache[$actionsKey])) {
        $data = k7_user_json($searchBase, '/search/api/client/v7.0/user/actions?pid=' . rawurlencode($pid), $token);
        if (!isset($data['actions']) || !is_array($data['actions'])) k7_fail(502, 'API nevrátilo seznam oprávnění.');
        $cache[$actionsKey] = array_values(array_filter($data['actions'], 'is_string'));
    }
    return ['user' => $cache[$identityKey], 'actions' => $cache[$actionsKey], 'pid' => $pid];
}

function k7_require_any(string $base, string $token, array $required, string $pid = 'uuid:1'): void {
    $permissions = k7_permissions($base, $token, $pid);
    if (!array_intersect($required, $permissions['actions'])) {
        k7_fail(403, 'Nemáte oprávnění k této akci (' . implode(' / ', $required) . ').');
    }
}

/** Return the permitted alternatives and the object whose rights apply. */
function k7_policy(string $method, string $path, $body = null): array {
    $parts = parse_url($path);
    $route = $parts['path'] ?? '';
    $query = [];
    parse_str($parts['query'] ?? '', $query);
    if (strpos($route, '/search/api/client/v7.0/') === 0 && $method === 'GET') return [[], 'uuid:1'];
    if (!preg_match('#^/search/api/admin/v7\.0/(.+)$#', $route, $m)) return [['__denied__'], 'uuid:1'];
    $resource = $m[1];
    $read = $method === 'GET';
    if (preg_match('#^ui-config(?:/|$)#', $resource)) return [['a_admin_read'], 'uuid:1'];
    if (preg_match('#^roles(?:/|$)#', $resource)) return [$read ? ['a_roles_read', 'a_roles_edit', 'a_rights_edit'] : ['a_roles_edit', 'a_rights_edit'], 'uuid:1'];
    if (preg_match('#^rights(?:/|$)#', $resource)) {
        $pid = $resource === 'rights/actions' ? ($query['pid'] ?? 'uuid:1') : ($query['pids'] ?? 'uuid:1');
        if (!is_string($pid) || strpos($pid, ',') !== false) $pid = 'uuid:1';
        return [$read && $resource === 'rights/criteria' ? ['a_criteria_read', 'a_rights_edit'] : ['a_rights_edit'], $pid];
    }
    if (preg_match('#^licenses(?:/|$)#', $resource)) return [$read ? [] : ['a_rights_edit'], 'uuid:1'];
    if (preg_match('#^collections(?:/([^/]+))?(.*)$#', $resource, $c)) {
        $pid = !empty($c[1]) ? rawurldecode($c[1]) : 'uuid:1';
        return [$read ? ['a_collections_read', 'a_collections_edit'] : [($method === 'DELETE' && empty($c[2]) ? 'a_delete' : 'a_collections_edit')], $pid]; // editace sbírky zahrnuje i čtení
    }
    if (preg_match('#^items/([^/]+)(?:/|$)#', $resource, $i)) return [[$method === 'DELETE' ? 'a_delete' : ($read ? 'a_read' : 'a_object_edit')], rawurldecode($i[1])];
    if (preg_match('#^statistics(?:/|$)#', $resource)) return [[$read ? 'a_statistics' : 'a_statistics_edit'], 'uuid:1'];
    if (preg_match('#^processes(?:/|$)#', $resource)) {
        if ($read) return [['a_process_read', 'a_process_edit'], 'uuid:1'];
        if ($method === 'DELETE') return [['a_process_edit', 'a_owner_process_edit'], 'uuid:1'];
        $definition = is_array($body) ? ($body['defid'] ?? $body['id'] ?? '') : '';
        $pid = is_array($body) ? ($body['params']['pid'] ?? 'uuid:1') : 'uuid:1';
        if (!is_string($pid) || !$pid) $pid = 'uuid:1';
        if (in_array($definition, ['new_indexer_index_object', 'new_indexer_index_all'], true)) return [['a_index', 'a_process_edit'], $pid];
        if (in_array($definition, ['add_license', 'remove_license'], true)) return [['a_set_accessibility', 'a_process_edit'], $pid];
        return [['a_process_edit'], $pid];
    }
    return [['__denied__'], 'uuid:1'];
}

function k7_authorize_proxy(string $base, string $token, string $method, string $path, $body = null): void {
    k7_instance($base);
    $token = k7_token($token);
    $decoded = rawurldecode(explode('?', $path, 2)[0]);
    if (!in_array($method, ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], true)
        || !preg_match('#^/search/api/(client|admin)/v7\.0/#', $path)
        || preg_match('/[\x00-\x20\x7f\\\\]/', $decoded)
        || preg_match('#(?:^|/)\.{1,2}(?:/|$)#', $decoded)
        || strpos($decoded, '%') !== false || strpos($path, '#') !== false) {
        k7_fail(400, 'Neplatná cesta nebo metoda API.');
    }
    [$required, $pid] = k7_policy($method, $path, $body);
    if ($required) k7_require_any($base, $token, $required, $pid);
    // Kramerius performs its own final checks, including process ownership,
    // collection membership, criteria and licenses, using this same user token.
}
