<?php
/**
 * curated-api.php — REST API pro kurátorské seznamy
 * Vše přes query parametry — nevyžaduje .htaccess ani PATH_INFO.
 *
 * Endpointy:
 *   GET    curated-api.php?inst=...               → seznam listů pro instanci
 *   POST   curated-api.php                        → vytvořit list {name, description, inst}
 *   PUT    curated-api.php?id=N                   → upravit list {name, description}
 *   DELETE curated-api.php?id=N                   → smazat list
 *   GET    curated-api.php?action=items&list_id=N → položky listu
 *   POST   curated-api.php?action=items           → přidat položky {list_id, pids:[]}
 *   DELETE curated-api.php?action=items&list_id=N&pid=... → odebrat položku
 *
 * Databáze: SQLite (výchozí, automaticky se vytvoří)
 * Pro MySQL přidejte do config.php:
 *   define('CURATED_DB_DSN',  'mysql:host=localhost;dbname=k7admin;charset=utf8mb4');
 *   define('CURATED_DB_USER', 'user');
 *   define('CURATED_DB_PASS', 'pass');
 */

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/permissions.php';
header('Cache-Control: no-store');

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-K7-Instance');
if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }

$method = $_SERVER['REQUEST_METHOD'];
$action = $_GET['action'] ?? '';  // '' = lists endpoint, 'items' = items endpoint
$input  = json_decode(file_get_contents('php://input'), true) ?? [];
$authorization = $_SERVER['HTTP_AUTHORIZATION'] ?? '';
if (!preg_match('/^Bearer (\S+)$/', $authorization, $match)) k7_fail(401, 'Pro seznamy je nutné přihlášení.');
$accessToken = k7_token($match[1]);
if (!$accessToken) k7_fail(401, 'Pro seznamy je nutné přihlášení.');
if (!in_array($method, ['GET', 'POST', 'PUT', 'DELETE'], true)) k7_fail(405, 'Nepodporovaná metoda.');
if (!in_array($action, ['', 'items'], true)) k7_fail(400, 'Neplatná akce.');

function getDb(): PDO {
    $dsn  = defined('CURATED_DB_DSN')  ? CURATED_DB_DSN  : ('sqlite:' . __DIR__ . '/curated.db');
    $user = defined('CURATED_DB_USER') ? CURATED_DB_USER : null;
    $pass = defined('CURATED_DB_PASS') ? CURATED_DB_PASS : null;
    $pdo  = new PDO($dsn, $user, $pass, [
        PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec("CREATE TABLE IF NOT EXISTS curated_lists (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        inst        TEXT    NOT NULL,
        name        TEXT    NOT NULL,
        description TEXT,
        created_at  TEXT    DEFAULT (datetime('now')),
        updated_at  TEXT    DEFAULT (datetime('now'))
    )");
    $pdo->exec("CREATE TABLE IF NOT EXISTS curated_items (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        list_id    INTEGER NOT NULL REFERENCES curated_lists(id) ON DELETE CASCADE,
        pid        TEXT    NOT NULL,
        added_at   TEXT    DEFAULT (datetime('now')),
        UNIQUE(list_id, pid)
    )");
    return $pdo;
}

try {
    $db = getDb();

    // Resolve the owner instance from the stored list, never from a supplied
    // list ID plus the caller's currently selected instance.
    if ($action === 'items' || in_array($method, ['PUT', 'DELETE'], true)) {
        $listIdForAuth = $action === 'items'
            ? (int)($method === 'POST' ? ($input['list_id'] ?? 0) : ($_GET['list_id'] ?? 0))
            : (int)($_GET['id'] ?? 0);
        $lookup = $db->prepare('SELECT inst FROM curated_lists WHERE id=?');
        $lookup->execute([$listIdForAuth]);
        $owner = $lookup->fetch();
        if (!$owner) k7_fail(404, 'Seznam nebyl nalezen.');
        $authorizationBase = $owner['inst'];
    } else {
        $authorizationBase = $method === 'GET' ? ($_GET['inst'] ?? '') : ($input['inst'] ?? '');
    }
    $ownerInstance = k7_instance($authorizationBase);
    $selectedBase = rtrim($_SERVER['HTTP_X_K7_INSTANCE'] ?? '', '/');
    $ownerBases = array_map(static function ($value) { return rtrim($value, '/'); },
        array_intersect_key($ownerInstance, array_flip(['api', 'adminApi', 'searchApi'])));
    if (!$selectedBase || !in_array($selectedBase, $ownerBases, true)) k7_fail(403, 'Seznam patří jiné instanci.');
    k7_require_any($authorizationBase, $accessToken,
        [$method === 'GET' ? 'a_collections_read' : 'a_collections_edit']);

    // ── ITEMS ──────────────────────────────────────────────────────────────
    if ($action === 'items') {
        switch ($method) {
            case 'GET':
                $listId = (int)($_GET['list_id'] ?? 0);
                $stmt   = $db->prepare('SELECT * FROM curated_items WHERE list_id=? ORDER BY added_at DESC');
                $stmt->execute([$listId]);
                echo json_encode(['items' => $stmt->fetchAll()]);
                break;

            case 'POST':
                $listId = (int)($input['list_id'] ?? 0);
                $pids   = $input['pids'] ?? [];
                if (!$listId || !$pids) { http_response_code(400); echo json_encode(['error'=>'list_id and pids required']); exit; }
                $stmt  = $db->prepare('INSERT OR IGNORE INTO curated_items (list_id, pid) VALUES (?,?)');
                $added = 0;
                foreach ((array)$pids as $pid) { $stmt->execute([$listId, $pid]); $added += $stmt->rowCount(); }
                echo json_encode(['added' => $added]);
                break;

            case 'DELETE':
                $listId = (int)($_GET['list_id'] ?? 0);
                $pid    = $_GET['pid'] ?? '';
                $stmt   = $db->prepare('DELETE FROM curated_items WHERE list_id=? AND pid=?');
                $stmt->execute([$listId, $pid]);
                echo json_encode(['deleted' => $stmt->rowCount()]);
                break;

            default: http_response_code(405); echo json_encode(['error'=>'Method not allowed']);
        }
        exit;
    }

    // ── LISTS ──────────────────────────────────────────────────────────────
    switch ($method) {
        case 'GET':
            $inst = $_GET['inst'] ?? '';
            $stmt = $db->prepare('
                SELECT l.*, COUNT(i.id) as item_count
                FROM curated_lists l
                LEFT JOIN curated_items i ON i.list_id = l.id
                WHERE l.inst = ?
                GROUP BY l.id
                ORDER BY l.created_at DESC
            ');
            $stmt->execute([$inst]);
            echo json_encode(['lists' => $stmt->fetchAll()]);
            break;

        case 'POST':
            $name = trim($input['name'] ?? '');
            $inst = trim($input['inst'] ?? '');
            if (!$name) { http_response_code(400); echo json_encode(['error'=>'name required']); exit; }
            $stmt = $db->prepare('INSERT INTO curated_lists (inst, name, description) VALUES (?,?,?)');
            $stmt->execute([$inst, $name, $input['description'] ?? null]);
            echo json_encode(['id' => $db->lastInsertId(), 'name' => $name]);
            break;

        case 'PUT':
            $id   = (int)($_GET['id'] ?? 0);
            $name = trim($input['name'] ?? '');
            if (!$id || !$name) { http_response_code(400); echo json_encode(['error'=>'id and name required']); exit; }
            $stmt = $db->prepare("UPDATE curated_lists SET name=?, description=?, updated_at=datetime('now') WHERE id=?");
            $stmt->execute([$name, $input['description'] ?? null, $id]);
            echo json_encode(['updated' => $stmt->rowCount()]);
            break;

        case 'DELETE':
            $id   = (int)($_GET['id'] ?? 0);
            $stmt = $db->prepare('DELETE FROM curated_lists WHERE id=?');
            $stmt->execute([$id]);
            echo json_encode(['deleted' => $stmt->rowCount()]);
            break;

        default: http_response_code(405); echo json_encode(['error'=>'Method not allowed']);
    }

} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
}
