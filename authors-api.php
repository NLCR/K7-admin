<?php

require_once __DIR__ . '/authors-store.php';

function authors_response(array $payload, int $status = 200, bool $cache = false): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: ' . ($cache ? 'public, max-age=3600' : 'no-store'));
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
}

function authors_parameter(string $key, int $maxLength): ?string
{
    if (!isset($_GET[$key])) {
        return null;
    }
    $value = $_GET[$key];
    if (!is_string($value) || strlen($value) > $maxLength || !mb_check_encoding($value, 'UTF-8')) {
        throw new InvalidArgumentException('Neplatný parametr ' . $key . '.');
    }
    return trim($value);
}

function authors_results(PDO $db, string $search, ?string $birth, int $limit, ?string $id, ?string $autid): array
{
    $fields = 'a.id, a.autid, a.name, a.birth_date, a.death_date, a.birth_place, a.death_place,
        a.country, a.gender, a.bio, a.variants, a.wikidata, a.isni, a.datestamp';
    if ($id !== null || $autid !== null) {
        $statement = $db->prepare("SELECT $fields FROM authors a WHERE " . ($id !== null ? 'a.id' : 'a.autid') . ' = ? LIMIT 1');
        $statement->execute([$id ?? $autid]);
        return $statement->fetchAll();
    }

    $name = class_exists(Normalizer::class) ? Normalizer::normalize($search, Normalizer::FORM_C) : $search;
    $name = preg_replace('/(?<![\p{L}\p{N}])\d{4}(?![\p{L}\p{N}])/u', ' ', $name);
    $tokens = authors_tokens($name);
    if (!$tokens) {
        return [];
    }
    if (count($tokens) > 24) {
        throw new InvalidArgumentException('Jméno obsahuje příliš mnoho slov.');
    }

    $match = implode(' AND ', array_map(static function (string $token): string {
        return '"' . $token . '"*';
    }, $tokens));
    $filter = $birth !== null ? ' AND a.birth_year = :birth' : '';
    $statement = $db->prepare(
        "SELECT $fields FROM authors_fts JOIN authors a ON a.rowid = authors_fts.rowid
         WHERE authors_fts MATCH :match $filter
         ORDER BY (a.name_norm = :name) DESC, bm25(authors_fts), a.birth_year, a.id LIMIT :limit"
    );
    $statement->bindValue(':match', $match);
    $statement->bindValue(':name', authors_normalize($name));
    $statement->bindValue(':limit', $limit, PDO::PARAM_INT);
    if ($birth !== null) {
        $statement->bindValue(':birth', (int) $birth, PDO::PARAM_INT);
    }
    $statement->execute();
    return $statement->fetchAll();
}

function authors_fallback(string $search, ?string $birth, int $limit): bool
{
    if (!defined('K7_AUTHOR_FALLBACK_API') || K7_AUTHOR_FALLBACK_API === '') {
        return false;
    }
    $base = K7_AUTHOR_FALLBACK_API;
    $query = array_filter(['aut' => $search, 'birth' => $birth, 'limit' => $limit], static function ($value): bool {
        return $value !== null;
    });
    header('Cache-Control: no-store');
    header('Location: ' . $base . (strpos($base, '?') === false ? '?' : '&')
        . http_build_query($query, '', '&', PHP_QUERY_RFC3986), true, 307);
    return true;
}

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    header('Allow: GET');
    authors_response(['error' => 'Nepodporovaná metoda.'], 405);
    return;
}

$source = ['source' => 'k7-local'];
try {
    if (authors_parameter('live', 1) === '1') {
        authors_response($source + ['live' => true]);
        return;
    }
    if (authors_parameter('status', 1) === '1') {
        $db = authors_db();
        $status = authors_status($db ? authors_state($db) : []);
        authors_response($source + $status, $status['ready'] ? 200 : 503);
        return;
    }

    $search = authors_parameter('aut', 400) ?? '';
    $id = authors_parameter('id', 240);
    $autid = authors_parameter('autid', 80);
    $birth = authors_parameter('birth', 4);
    $limit = authors_parameter('limit', 9);
    if (($search === '' && ($id ?? '') === '' && ($autid ?? '') === '') || $id === '' || $autid === ''
        || ($id !== null && $autid !== null)) {
        throw new InvalidArgumentException('Zadejte jméno (aut) nebo identifikátor (id či autid).');
    }
    if ($birth !== null && (!preg_match('/^\d{4}$/D', $birth) || (int) $birth === 0)) {
        throw new InvalidArgumentException('Rok narození musí mít čtyři číslice.');
    }
    if ($limit !== null && (!ctype_digit($limit) || (int) $limit === 0)) {
        throw new InvalidArgumentException('Limit musí být kladné celé číslo.');
    }

    $db = authors_db();
    $state = $db ? authors_state($db) : [];
    $limit = min(50, (int) ($limit ?? 50));
    $canFallback = $id === null && $autid === null && !isset($state['last_success_from']);
    if ((int) ($state['total'] ?? 0) === 0) {
        if ($canFallback && authors_fallback($search, $birth, $limit)) {
            return;
        }
        authors_response($source + ['error' => 'Databáze autorit zatím nemá žádné záznamy.'], 503);
        return;
    }
    $results = authors_results($db, $search, $birth, $limit, $id, $autid);
    if (!$results && $canFallback && authors_fallback($search, $birth, $limit)) {
        return;
    }
    foreach ($results as &$record) {
        $record['links'] = $record['wikidata'] ? ['https://www.wikidata.org/wiki/' . $record['wikidata']] : [];
        $record['raw_xml'] = null;
    }
    unset($record);

    authors_response($source + [
        'search' => $id ?? $autid ?? $search,
        'count' => count($results),
        'results' => $results,
        'harvested_at' => $state['last_page_at'] ?? $state['last_success_at'] ?? null,
    ], 200, true);
} catch (InvalidArgumentException $error) {
    authors_response($source + ['error' => $error->getMessage()], 400);
} catch (Throwable $error) {
    error_log('K7 authors-api: ' . $error->getMessage());
    authors_response($source + ['error' => 'Databáze autorit je dočasně nedostupná.'], 503);
}
