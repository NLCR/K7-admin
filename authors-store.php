<?php

require_once __DIR__ . '/config.php';

function authors_path(bool $createDirectory): string
{
    $path = K7_AUTHORS_DB;
    if ($path[0] !== '/' || is_link($path)) {
        throw new RuntimeException('K7_AUTHORS_DB musí být absolutní cesta k souboru bez symbolického odkazu.');
    }
    $directory = dirname($path);
    $webRoot = realpath(__DIR__);
    if (strpos($directory . '/', $webRoot . '/') === 0) {
        throw new RuntimeException('Databáze autorit musí být mimo webový kořen.');
    }
    if ($createDirectory && !is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) {
        throw new RuntimeException('Nelze vytvořit adresář databáze autorit.');
    }
    $realDirectory = realpath($directory);
    if ($realDirectory !== false && strpos($realDirectory . '/', $webRoot . '/') === 0) {
        throw new RuntimeException('Databáze autorit musí být mimo webový kořen.');
    }
    return $path;
}

function authors_db(bool $write = false): ?PDO
{
    $path = authors_path($write);
    if (!$write && !is_file($path)) {
        return null;
    }

    $oldMask = umask(0077);
    try {
        $db = new PDO('sqlite:' . $path, null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_TIMEOUT => 5,
            PDO::SQLITE_ATTR_OPEN_FLAGS => $write
                ? PDO::SQLITE_OPEN_READWRITE | PDO::SQLITE_OPEN_CREATE
                : PDO::SQLITE_OPEN_READONLY,
        ]);
        if ($write) {
            if ($db->query('PRAGMA journal_mode=WAL')->fetchColumn() !== 'wal') {
                throw new RuntimeException('Databáze autorit nepodporuje režim WAL.');
            }
            $db->exec('PRAGMA synchronous=NORMAL');
            authors_schema($db);
        }
        return $db;
    } finally {
        umask($oldMask);
    }
}

function authors_schema(PDO $db): void
{
    $version = (int) $db->query('PRAGMA user_version')->fetchColumn();
    if ($version === 2) {
        return;
    }
    if ($version === 1) {
        $db->beginTransaction();
        $db->exec('ALTER TABLE authors ADD COLUMN introduced_run INTEGER NOT NULL DEFAULT 0');
        $db->exec('PRAGMA user_version=2');
        $db->commit();
        return;
    }
    if ($version !== 0) {
        throw new RuntimeException('Nepodporovaná verze schématu databáze autorit.');
    }
    $db->beginTransaction();
    $schema = <<<'SQL'
CREATE TABLE IF NOT EXISTS authors (
    id TEXT PRIMARY KEY NOT NULL,
    autid TEXT,
    name TEXT NOT NULL,
    name_norm TEXT NOT NULL,
    dates TEXT,
    birth_year INTEGER,
    death_year INTEGER,
    birth_date TEXT,
    death_date TEXT,
    birth_place TEXT,
    death_place TEXT,
    country TEXT,
    gender TEXT,
    bio TEXT,
    variants TEXT,
    wikidata TEXT,
    isni TEXT,
    datestamp TEXT NOT NULL,
    seen_run INTEGER,
    introduced_run INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS authors_birth ON authors(birth_year);
CREATE INDEX IF NOT EXISTS authors_autid ON authors(autid);
CREATE INDEX IF NOT EXISTS authors_seen_run ON authors(seen_run);
CREATE TABLE IF NOT EXISTS harvest_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS authors_fts USING fts5(
    name, variants, content='authors', content_rowid='rowid',
    tokenize='unicode61 remove_diacritics %DIACRITICS%'
);
INSERT OR IGNORE INTO harvest_state VALUES ('total', '0');
CREATE TRIGGER IF NOT EXISTS authors_ai AFTER INSERT ON authors BEGIN
    INSERT INTO authors_fts(rowid, name, variants) VALUES (new.rowid, new.name, new.variants);
    UPDATE harvest_state SET value = value + 1 WHERE key = 'total';
END;
CREATE TRIGGER IF NOT EXISTS authors_ad AFTER DELETE ON authors BEGIN
    INSERT INTO authors_fts(authors_fts, rowid, name, variants) VALUES ('delete', old.rowid, old.name, old.variants);
    UPDATE harvest_state SET value = value - 1 WHERE key = 'total';
END;
CREATE TRIGGER IF NOT EXISTS authors_au AFTER UPDATE OF name, variants ON authors
WHEN old.name IS NOT new.name OR old.variants IS NOT new.variants BEGIN
    INSERT INTO authors_fts(authors_fts, rowid, name, variants) VALUES ('delete', old.rowid, old.name, old.variants);
    INSERT INTO authors_fts(rowid, name, variants) VALUES (new.rowid, new.name, new.variants);
END;
PRAGMA user_version=2;
SQL;
    $version = $db->query('SELECT sqlite_version()')->fetchColumn();
    $diacritics = version_compare($version, '3.27.0', '>=') ? '2' : '1';
    $db->exec(str_replace('%DIACRITICS%', $diacritics, $schema));
    $db->commit();
}

function authors_state(PDO $db): array
{
    return $db->query('SELECT key, value FROM harvest_state')->fetchAll(PDO::FETCH_KEY_PAIR);
}

function authors_save_state(PDO $db, array $values): void
{
    $put = $db->prepare('INSERT INTO harvest_state VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    $remove = $db->prepare('DELETE FROM harvest_state WHERE key=?');
    foreach ($values as $key => $value) {
        if ($value === null) {
            $remove->execute([$key]);
        } else {
            $put->execute([$key, $value]);
        }
    }
}

function authors_status(array $state): array
{
    $total = (int) ($state['total'] ?? 0);
    return [
        'ready' => $total > 0,
        'total' => $total,
        'mode' => $state['mode'] ?? null,
        'run_started' => $state['run_started'] ?? null,
        'pages' => (int) ($state['pages'] ?? 0),
        'records' => (int) ($state['records'] ?? 0),
        'skipped' => (int) ($state['skipped'] ?? 0),
        'last_success_at' => $state['last_success_at'] ?? null,
        'last_success_from' => $state['last_success_from'] ?? null,
        'last_full_at' => $state['last_full_at'] ?? null,
        'last_full_cleanup' => $state['last_full_cleanup'] ?? null,
        'last_page_at' => $state['last_page_at'] ?? null,
        'last_error_at' => $state['last_error_at'] ?? null,
    ];
}

function authors_tokens(string $name): array
{
    preg_match_all('/[\p{L}\p{N}\p{M}]+/u', mb_strtolower($name, 'UTF-8'), $matches);
    return array_values(array_filter($matches[0] ?? [], static function (string $token): bool {
        return (bool) preg_match('/[\p{L}\p{N}]/u', $token);
    }));
}

function authors_normalize(string $name): string
{
    if (class_exists(Normalizer::class)) {
        $name = Normalizer::normalize($name, Normalizer::FORM_D);
    } else {
        // PHP without intl still ranks exact Czech and Slovak names first.
        $name = strtr(mb_strtolower($name, 'UTF-8'), [
            'á' => 'a', 'ä' => 'a', 'č' => 'c', 'ď' => 'd', 'é' => 'e', 'ě' => 'e',
            'í' => 'i', 'ĺ' => 'l', 'ľ' => 'l', 'ň' => 'n', 'ó' => 'o', 'ô' => 'o',
            'ŕ' => 'r', 'ř' => 'r', 'š' => 's', 'ť' => 't', 'ú' => 'u', 'ů' => 'u',
            'ý' => 'y', 'ž' => 'z',
        ]);
    }
    return implode(' ', authors_tokens(preg_replace('/\p{M}+/u', '', $name)));
}
