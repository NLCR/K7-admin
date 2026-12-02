<?php
/** IP ban persistence, shared by the administration and the Apache feed. */
require_once __DIR__ . '/permissions.php';

function ipban_db(): PDO {
    $path = K7_IP_BAN_DB;
    $directory = dirname($path);
    if (is_link($directory) || is_link($path)) throw new RuntimeException('Adresář databáze nesmí být symbolický odkaz.');
    if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) {
        throw new RuntimeException('Nelze vytvořit soukromý adresář databáze zákazů.');
    }
    $appRoot = realpath(__DIR__);
    $realDirectory = realpath($directory);
    if ($realDirectory === $appRoot || strpos($realDirectory . '/', $appRoot . '/') === 0) {
        throw new RuntimeException('Databáze zákazů musí být uložena mimo veřejnou složku aplikace.');
    }
    $oldMask = umask(0077);
    try {
        $db = new PDO('sqlite:' . $path, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    } finally { umask($oldMask); }
    $db->exec('PRAGMA busy_timeout=5000');
    if ($db->query('PRAGMA journal_mode=WAL')->fetchColumn() !== 'wal') {
        throw new RuntimeException('Databáze zákazů nepodporuje režim WAL.');
    }
    $db->exec('PRAGMA synchronous=FULL');
    $db->exec('PRAGMA foreign_keys=ON');
    $db->exec('CREATE TABLE IF NOT EXISTS ip_bans (
        id INTEGER PRIMARY KEY AUTOINCREMENT, instance TEXT NOT NULL, ip TEXT NOT NULL,
        reason TEXT NOT NULL, evidence_day TEXT, evidence_count INTEGER, threshold INTEGER,
        created_at TEXT NOT NULL, created_by TEXT NOT NULL, expires_at TEXT,
        revoked_at TEXT, revoked_by TEXT, UNIQUE(instance, ip))');
    $db->exec('CREATE TABLE IF NOT EXISTS ip_ban_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, instance TEXT NOT NULL, ip TEXT,
        action TEXT NOT NULL, actor TEXT NOT NULL, created_at TEXT NOT NULL, detail TEXT NOT NULL)');
    $db->exec('CREATE TABLE IF NOT EXISTS ip_ban_feed_keys (
        instance TEXT PRIMARY KEY, token_hash TEXT NOT NULL, created_at TEXT NOT NULL, created_by TEXT NOT NULL)');
    return $db;
}

function ipban_ip($value): string {
    if (!is_string($value) || !filter_var($value, FILTER_VALIDATE_IP)) throw new InvalidArgumentException('Zadejte jednu platnou IPv4 nebo IPv6 adresu.');
    $packed = inet_pton($value);
    if (strlen($packed) === 16 && substr($packed, 0, 12) === str_repeat("\0", 10) . "\xff\xff") $packed = substr($packed, 12);
    return inet_ntop($packed);
}

function ipban_instance(string $base): array {
    $instance = k7_instance($base);
    $instance['key'] = rtrim($instance['api'], '/');
    $instance['admin'] = rtrim($instance['adminApi'] ?? $instance['api'], '/');
    return $instance;
}

function ipban_now(): string { return gmdate('Y-m-d\TH:i:s\Z'); }

function ipban_active(array $row, string $now): bool {
    return $row['revoked_at'] === null && ($row['expires_at'] === null || $row['expires_at'] > $now);
}

function ipban_rows(PDO $db, string $instance, bool $activeOnly = false): array {
    $sql = 'SELECT * FROM ip_bans WHERE instance=?';
    $params = [$instance];
    $now = ipban_now();
    if ($activeOnly) { $sql .= ' AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>?)'; $params[] = $now; }
    $statement = $db->prepare($sql . ' ORDER BY created_at DESC, id DESC');
    $statement->execute($params);
    $rows = $statement->fetchAll();
    foreach ($rows as &$row) {
        $row['id'] = (int)$row['id'];
        $row['active'] = ipban_active($row, $now);
        $row['status'] = $row['revoked_at'] !== null ? 'revoked' : ($row['active'] ? 'active' : 'expired');
        if ($row['evidence_count'] !== null) $row['evidence_count'] = (int)$row['evidence_count'];
    }
    return $rows;
}

function ipban_event(PDO $db, string $instance, string $action, string $actor, $ip, array $detail): void {
    $statement = $db->prepare('INSERT INTO ip_ban_events(instance,ip,action,actor,created_at,detail) VALUES (?,?,?,?,?,?)');
    $statement->execute([$instance, $ip, $action, $actor, ipban_now(), json_encode($detail, JSON_UNESCAPED_UNICODE)]);
}

function ipban_apache(array $ips): string {
    $output = "# K7: aktivni zakazy IP; upravujte v administraci.\n<RequireAll>\n    Require all granted\n";
    foreach (array_unique($ips) as $ip) $output .= '    Require not ip ' . ipban_ip($ip) . "\n";
    return $output . "</RequireAll>\n";
}

/** nginx include (server/location kontext): jedna direktiva deny na IP, ostatní provoz projde. */
function ipban_nginx(array $ips): string {
    $output = "# K7: aktivni zakazy IP; upravujte v administraci.\n";
    foreach (array_unique($ips) as $ip) $output .= 'deny ' . ipban_ip($ip) . ";\n";
    return $output;
}

/** Calendar boundaries are exclusive at the end and respect Prague DST. */
function ipban_day(string $date): array {
    $zone = new DateTimeZone('Europe/Prague');
    $start = DateTimeImmutable::createFromFormat('!Y-m-d', $date, $zone);
    if (!$start || $start->format('Y-m-d') !== $date) throw new InvalidArgumentException('Neplatné datum.');
    $utc = new DateTimeZone('UTC');
    return [$start->setTimezone($utc)->format('Y-m-d\TH:i:s\Z'), $start->modify('+1 day')->setTimezone($utc)->format('Y-m-d\TH:i:s\Z')];
}

function ipban_threshold($value): int {
    if ((!is_int($value) && (!is_string($value) || !preg_match('/^[0-9]+$/', $value))) || filter_var($value, FILTER_VALIDATE_INT) === false || $value < 1 || $value > 1000000000) throw new InvalidArgumentException('Limit musí být celé číslo od 1 do 1 000 000 000.');
    return (int)$value;
}

function ipban_statistics(array $instance, string $token, string $date, int $threshold, $ip = null): array {
    [$start, $end] = ipban_day($date);
    $query = ['q' => '*:*', 'wt' => 'json', 'rows' => 0, 'fq' => 'date:[' . $start . ' TO ' . $end . '}'];
    if ($ip === null) {
        $query += ['facet' => 'true', 'facet.field' => 'ip_address', 'facet.sort' => 'count', 'facet.mincount' => $threshold, 'facet.limit' => 1001];
    } else {
        ipban_ip($ip);
        $query['q'] = 'ip_address:"' . $ip . '"';
    }
    $data = k7_user_json($instance['admin'], '/search/api/admin/v7.0/statistics/search?' . http_build_query($query, '', '&', PHP_QUERY_RFC3986), $token);
    $header = $data['responseHeader'] ?? [];
    if (!empty($header['partialResults']) && $header['partialResults'] !== 'false') k7_fail(502, 'Kramerius vrátil neúplné statistiky; nelze podle nich vytvořit zákaz.');
    if (!empty($header['status']) || !isset($data['response']['numFound']) || !is_numeric($data['response']['numFound'])) k7_fail(502, 'Neplatná odpověď statistického API.');
    if (isset($data['response']['numFoundExact']) && $data['response']['numFoundExact'] === false) k7_fail(502, 'Kramerius nevrátil přesný počet přístupů.');
    return $data;
}
