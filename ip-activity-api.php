<?php
require_once __DIR__ . '/ip-ban-store.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

try {
    $method = $_SERVER['REQUEST_METHOD'];
    if (!in_array($method, ['GET', 'POST', 'DELETE'], true)) k7_fail(405, 'Nepodporovaná metoda.');
    $input = json_decode(file_get_contents('php://input'), true) ?? [];
    if (!is_array($input)) k7_fail(400, 'Neplatný požadavek.');
    $base = $_SERVER['HTTP_X_K7_INSTANCE'] ?? '';
    $instance = ipban_instance($base);
    $authorization = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
    if (!preg_match('/^Bearer (\S+)$/', $authorization, $match)) k7_fail(401, 'Je nutné přihlášení.');
    $token = k7_token($match[1]);
    $permissions = k7_permissions($base, $token);
    $required = $method === 'GET' ? ['a_statistics', 'a_rights_edit'] : ['a_rights_edit'];
    if (!array_intersect($required, $permissions['actions'])) k7_fail(403, 'Pro správu zákazů je potřeba oprávnění „Editace práv“.');
    $action = $_GET['action'] ?? 'bans';
    if (!is_string($action)) throw new InvalidArgumentException('Neplatná akce.');
    $actor = substr((string)($permissions['user']['uid'] ?? $permissions['user']['name'] ?? 'user'), 0, 200);

    if ($method === 'GET' && $action === 'report') {
        if (!in_array('a_statistics', $permissions['actions'], true)) k7_fail(403, 'Pro IP přehled je potřeba oprávnění „Statistiky“.');
        $date = $_GET['date'] ?? '';
        if (!is_string($date)) throw new InvalidArgumentException('Neplatné datum.');
        $threshold = ipban_threshold($_GET['threshold'] ?? 35000);
        $data = ipban_statistics($instance, $token, $date, $threshold);
        $facets = $data['facet_counts']['facet_fields']['ip_address'] ?? null;
        if (!is_array($facets) || count($facets) % 2 !== 0) k7_fail(502, 'Statistiky neobsahují očekávané IP adresy.');
        $rows = [];
        $invalid = 0;
        for ($i = 0; $i < count($facets); $i += 2) {
            if (!is_numeric($facets[$i + 1]) || $facets[$i + 1] < $threshold) continue;
            try { $ip = ipban_ip($facets[$i]); }
            catch (InvalidArgumentException $error) { ++$invalid; continue; }
            if ($ip === '::1' || strpos($ip, '127.') === 0) continue; // lokální (loopback) přístupy nezobrazovat
            $rows[] = ['ip' => $ip, 'source_ip' => $facets[$i], 'date' => $date, 'count' => (int)$facets[$i + 1]];
        }
        echo json_encode(['rows' => array_slice($rows, 0, 1000), 'truncated' => count($facets) > 2000,
            'invalid_ip_values' => $invalid, 'total' => (int)$data['response']['numFound'],
            'date' => $date, 'threshold' => $threshold, 'timezone' => 'Europe/Prague']);
        exit;
    }

    $db = ipban_db();
    if ($method === 'GET' && $action === 'export') {
        $ips = array_column(ipban_rows($db, $instance['key'], true), 'ip');
        echo json_encode(['instance' => $instance['key'], 'ips' => $ips, 'apache' => ipban_apache($ips), 'nginx' => ipban_nginx($ips)]);
        exit;
    }
    if ($method === 'GET' && $action === 'bans') {
        $lookup = $db->prepare('SELECT created_at FROM ip_ban_feed_keys WHERE instance=?');
        $lookup->execute([$instance['key']]);
        $key = $lookup->fetch();
        echo json_encode(['bans' => ipban_rows($db, $instance['key']), 'instance' => $instance['key'],
            'feed_configured' => (bool)$key, 'feed_key_created_at' => $key['created_at'] ?? null]);
        exit;
    }

    if ($method === 'POST' && $action === 'feed-token') {
        $secret = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $db->beginTransaction();
        $statement = $db->prepare('INSERT INTO ip_ban_feed_keys(instance,token_hash,created_at,created_by) VALUES (?,?,?,?)
            ON CONFLICT(instance) DO UPDATE SET token_hash=excluded.token_hash,created_at=excluded.created_at,created_by=excluded.created_by');
        $statement->execute([$instance['key'], hash('sha256', $secret), ipban_now(), $actor]);
        ipban_event($db, $instance['key'], 'rotate_feed_key', $actor, null, []);
        $db->commit();
        echo json_encode(['token' => $secret, 'instance' => $instance['key']]);
        exit;
    }

    if ($method === 'POST' && $action === 'bans') {
        $ip = ipban_ip($input['ip'] ?? '');
        if (isset($input['reason']) && !is_string($input['reason'])) throw new InvalidArgumentException('Neplatný důvod zákazu.');
        $reason = trim($input['reason'] ?? '');
        if (!$reason || strlen($reason) > 1000) throw new InvalidArgumentException('Vyplňte důvod zákazu (nejvýše 1 000 znaků).');
        $hours = $input['duration_hours'] ?? 720;
        if (!in_array($hours, [0, 24, 168, 720], true)) throw new InvalidArgumentException('Neplatná doba zákazu.');
        $day = $input['date'] ?? null;
        $count = null; $threshold = null;
        if ($day !== null) {
            if (!is_string($day)) throw new InvalidArgumentException('Neplatné datum.');
            $threshold = ipban_threshold($input['threshold'] ?? 35000);
            $sourceIp = $input['source_ip'] ?? $ip;
            if (ipban_ip($sourceIp) !== $ip) throw new InvalidArgumentException('IP adresa neodpovídá vybranému statistickému záznamu.');
            $evidence = ipban_statistics($instance, $token, $day, $threshold, $sourceIp);
            $count = (int)$evidence['response']['numFound'];
            if ($count < $threshold) k7_fail(409, 'IP adresa v daný den nedosáhla zadaného limitu. Zákaz nebyl uložen.');
        }
        $now = ipban_now();
        $expires = $hours === 0 ? null : gmdate('Y-m-d\TH:i:s\Z', time() + $hours * 3600);
        $db->beginTransaction();
        $lookup = $db->prepare('SELECT * FROM ip_bans WHERE instance=? AND ip=?');
        $lookup->execute([$instance['key'], $ip]);
        $existing = $lookup->fetch();
        if ($existing && ipban_active($existing, $now)) { $db->rollBack(); k7_fail(409, 'Pro tuto IP adresu již existuje aktivní zákaz.'); }
        $statement = $db->prepare('INSERT INTO ip_bans(instance,ip,reason,evidence_day,evidence_count,threshold,created_at,created_by,expires_at)
            VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(instance,ip) DO UPDATE SET
            reason=excluded.reason,evidence_day=excluded.evidence_day,evidence_count=excluded.evidence_count,threshold=excluded.threshold,
            created_at=excluded.created_at,created_by=excluded.created_by,expires_at=excluded.expires_at,revoked_at=NULL,revoked_by=NULL');
        $statement->execute([$instance['key'], $ip, $reason, $day, $count, $threshold, $now, $actor, $expires]);
        ipban_event($db, $instance['key'], 'ban', $actor, $ip, ['reason' => $reason, 'date' => $day, 'count' => $count, 'threshold' => $threshold, 'expires_at' => $expires]);
        $db->commit();
        http_response_code(201);
        echo json_encode(['ok' => true, 'ip' => $ip, 'expires_at' => $expires, 'count' => $count]);
        exit;
    }

    if ($method === 'DELETE' && $action === 'bans') {
        $id = filter_var($_GET['id'] ?? '', FILTER_VALIDATE_INT);
        if (!$id || $id < 1) throw new InvalidArgumentException('Neplatný identifikátor zákazu.');
        $db->beginTransaction();
        $lookup = $db->prepare('SELECT * FROM ip_bans WHERE id=? AND instance=?');
        $lookup->execute([$id, $instance['key']]);
        $row = $lookup->fetch();
        if (!$row) { $db->rollBack(); k7_fail(404, 'Zákaz nebyl nalezen v této knihovně.'); }
        $statement = $db->prepare('UPDATE ip_bans SET revoked_at=?,revoked_by=? WHERE id=? AND instance=? AND revoked_at IS NULL');
        $statement->execute([ipban_now(), $actor, $id, $instance['key']]);
        if ($statement->rowCount()) ipban_event($db, $instance['key'], 'revoke', $actor, $row['ip'], []);
        $db->commit();
        echo json_encode(['ok' => true]);
        exit;
    }
    k7_fail(400, 'Neplatná akce.');
} catch (InvalidArgumentException $error) {
    k7_fail(400, $error->getMessage());
} catch (Throwable $error) {
    error_log('K7 IP activity: ' . $error->getMessage());
    k7_fail(500, 'Operaci nelze dokončit. Ověřte dostupnost soukromé databáze zákazů.');
}
