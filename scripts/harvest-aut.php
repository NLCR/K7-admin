<?php

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once dirname(__DIR__) . '/authors-store.php';

const OAI_NS = 'http://www.openarchives.org/OAI/2.0/';
const MARC_NS = 'http://www.loc.gov/MARC21/slim';

function harvest_log(string $message, bool $error = false): void
{
    fwrite($error ? STDERR : STDOUT, '[' . gmdate('c') . '] ' . $message . PHP_EOL);
}

function harvest_now(): string
{
    return gmdate('Y-m-d\TH:i:s\Z');
}

function harvest_page(array $query, callable $stopping): ?array
{
    $url = K7_AUTHOR_OAI . (strpos(K7_AUTHOR_OAI, '?') === false ? '?' : '&')
        . http_build_query(['verb' => 'ListRecords'] + $query, '', '&', PHP_QUERY_RFC3986);

    for ($attempt = 0; $attempt < 5; $attempt++) {
        if ($stopping()) {
            return null;
        }
        try {
            $curl = curl_init($url);
            curl_setopt_array($curl, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_CONNECTTIMEOUT => 10,
                CURLOPT_TIMEOUT => 35,
                CURLOPT_FOLLOWLOCATION => true,
                CURLOPT_MAXREDIRS => 3,
                CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
                CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
                CURLOPT_ENCODING => '',
                CURLOPT_USERAGENT => 'K7-admin OAI-PMH harvester',
            ]);
            $body = curl_exec($curl);
            $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
            $error = curl_error($curl);
            curl_close($curl);
            if ($body === false || $status !== 200) {
                throw new RuntimeException($error !== '' ? $error : 'Aleph vrátil HTTP ' . $status);
            }
            return harvest_parse($body);
        } catch (RuntimeException $error) {
            if ($attempt === 4) {
                throw $error;
            }
            $seconds = 2 ** $attempt;
            harvest_log($error->getMessage() . ' · další pokus za ' . $seconds . ' s', true);
            sleep($seconds);
        }
    }
    return null;
}

function harvest_parse(string $body): array
{
    $xml = new DOMDocument();
    if (!$xml->loadXML($body, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING) || $xml->doctype
        || $xml->documentElement->localName !== 'OAI-PMH' || $xml->documentElement->namespaceURI !== OAI_NS) {
        throw new RuntimeException('Aleph vrátil neplatnou odpověď OAI-PMH.');
    }
    $xpath = new DOMXPath($xml);
    $xpath->registerNamespace('oai', OAI_NS);
    $xpath->registerNamespace('marc', MARC_NS);
    $error = $xpath->query('/oai:OAI-PMH/oai:error')->item(0);
    if ($error !== null) {
        return ['error' => $error->getAttribute('code'), 'message' => trim($error->textContent)];
    }
    $list = $xpath->query('/oai:OAI-PMH/oai:ListRecords')->item(0);
    if ($list === null) {
        throw new RuntimeException('V odpovědi Alephu chybí ListRecords.');
    }

    $records = [];
    foreach ($xpath->query('./oai:record', $list) as $record) {
        $id = $xpath->evaluate('normalize-space(oai:header/oai:identifier)', $record);
        $datestamp = $xpath->evaluate('normalize-space(oai:header/oai:datestamp)', $record);
        if ($id === '' || !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/D', $datestamp)) {
            throw new RuntimeException('Záznam OAI nemá identifikátor nebo datestamp ve formátu UTC.');
        }
        if ($xpath->evaluate('string(oai:header/@status)', $record) === 'deleted') {
            $records[] = ['id' => $id, 'deleted' => true];
            continue;
        }
        $marc = $xpath->query('./oai:metadata/marc:record', $record)->item(0);
        if ($marc === null) {
            throw new RuntimeException('Záznam ' . $id . ' nemá metadata MARC21.');
        }
        $records[] = harvest_author($xpath, $marc, $id, $datestamp);
    }
    return [
        'records' => $records,
        'token' => $xpath->evaluate('normalize-space(oai:resumptionToken)', $list),
    ];
}

function harvest_author(DOMXPath $xpath, DOMElement $marc, string $id, string $datestamp): array
{
    $first = static function (string $tag, string $code) use ($xpath, $marc): ?string {
        foreach ($xpath->query("marc:datafield[@tag='$tag']/marc:subfield[@code='$code']", $marc) as $field) {
            $value = trim($field->textContent);
            if ($value !== '') {
                return $value;
            }
        }
        return null;
    };
    $name = rtrim($first('100', 'a') ?? '', " ,\t\r\n");
    if ($name === '') {
        return ['id' => $id, 'skipped' => true];
    }

    $dates = $first('100', 'd');
    [$birthFallback, $deathFallback] = harvest_heading_years($dates ?? '');
    [$birthDate, $birthYear] = harvest_date($first('046', 'f'), $birthFallback);
    [$deathDate, $deathYear] = harvest_date($first('046', 'g'), $deathFallback);
    $variants = [];
    foreach ($xpath->query("marc:datafield[@tag='400']/marc:subfield[@code='a']", $marc) as $field) {
        $variant = rtrim(trim($field->textContent), ' ,');
        if ($variant !== '') {
            $variants[] = $variant;
        }
    }
    $wikidata = $isni = null;
    foreach ($xpath->query("marc:datafield[@tag='024']", $marc) as $field) {
        $type = strtolower($xpath->evaluate("normalize-space(marc:subfield[@code='2'])", $field));
        $value = $xpath->evaluate("normalize-space(marc:subfield[@code='a'])", $field);
        if ($wikidata === null && $type === 'wikidata' && preg_match('/^Q[1-9][0-9]*$/D', $value)) {
            $wikidata = $value;
        }
        if ($isni === null && $type === 'isni' && $value !== '') {
            $isni = $value;
        }
    }

    return [
        'id' => $id,
        'autid' => $xpath->evaluate("normalize-space(marc:controlfield[@tag='001'])", $marc) ?: $first('100', '7'),
        'name' => $name,
        'name_norm' => authors_normalize($name),
        'dates' => $dates,
        'birth_year' => $birthYear,
        'death_year' => $deathYear,
        'birth_date' => $birthDate,
        'death_date' => $deathDate,
        'birth_place' => $first('370', 'a'),
        'death_place' => $first('370', 'b'),
        'country' => $first('370', 'c'),
        'gender' => $first('375', 'a'),
        'bio' => $first('678', 'a'),
        'variants' => $variants ? implode("\n", array_unique($variants)) : null,
        'wikidata' => $wikidata,
        'isni' => $isni,
        'datestamp' => $datestamp,
    ];
}

function harvest_heading_years(string $dates): array
{
    $dates = preg_replace('/\b(?:asi|ca|cca|přibližně|approximately)\b\.?\s*/iu', '', trim($dates));
    $dates = trim($dates, " .?[]()");
    if (preg_match('/^(\d{4})?\s*[-–—]\s*(\d{4})?$/uD', $dates, $groups)) {
        return [$groups[1] ?? '', $groups[2] ?? ''];
    }
    if (preg_match('/^(?:zemř\.|zemřel[ao]?|d\.|†)\s*(\d{4})$/iuD', $dates, $groups)) {
        return ['', $groups[1]];
    }
    return [preg_match('/^\d{4}$/D', $dates) ? $dates : '', ''];
}

function harvest_date(?string $date, string $fallback): array
{
    if ($date !== null && preg_match('/^(\d{4})(?:-?(\d{2})-?(\d{2}))?$/D', $date, $parts)) {
        $year = (int) $parts[1];
        if ($year > 0) {
            if (isset($parts[3]) && checkdate((int) $parts[2], (int) $parts[3], $year)) {
                return [$parts[1] . '-' . $parts[2] . '-' . $parts[3], $year];
            }
            return [$parts[1], $year];
        }
    }
    return (int) $fallback > 0 ? [$fallback, (int) $fallback] : [null, null];
}

function harvest_start(PDO $db, array $state, string $mode, bool $restart = false): array
{
    $values = [
        'mode' => $mode,
        'run_id' => (int) ($state['run_id'] ?? 0) + 1,
        'run_started' => $restart ? $state['run_started'] : harvest_now(),
        'baseline' => $restart ? $state['baseline'] : $state['total'],
        'baseline_run' => $restart ? ($state['baseline_run'] ?? $state['run_id']) : (int) ($state['run_id'] ?? 0) + 1,
        'resume_token' => null,
        'token_restarts' => $restart ? (int) ($state['token_restarts'] ?? 0) + 1 : 0,
        'pages' => 0,
        'records' => 0,
        'skipped' => 0,
    ];
    $db->beginTransaction();
    authors_save_state($db, $values);
    $db->commit();
    return authors_state($db);
}

function harvest_query(array $state): array
{
    if (isset($state['resume_token'])) {
        return ['resumptionToken' => $state['resume_token']];
    }

    $query = ['metadataPrefix' => 'marc21', 'set' => 'AUT', 'until' => $state['run_started']];
    if ($state['mode'] === 'incremental') {
        $query['from'] = (new DateTimeImmutable($state['last_success_from']))->modify('-1 day')->format('Y-m-d\TH:i:s\Z');
    }
    return $query;
}

function harvest_commit_page(PDO $db, array $state, array $page): void
{
    $token = $page['token'];
    if ($token !== '' && $token === ($state['resume_token'] ?? null)) {
        throw new RuntimeException('Aleph vrátil stejný resumption token pro dvě po sobě jdoucí stránky.');
    }
    $db->beginTransaction();
    try {
        $delete = $db->prepare('DELETE FROM authors WHERE id=?');
        $upsert = $db->prepare(<<<'SQL'
INSERT INTO authors (id, autid, name, name_norm, dates, birth_year, death_year, birth_date, death_date,
    birth_place, death_place, country, gender, bio, variants, wikidata, isni, datestamp, seen_run, introduced_run)
VALUES (:id, :autid, :name, :name_norm, :dates, :birth_year, :death_year, :birth_date, :death_date,
    :birth_place, :death_place, :country, :gender, :bio, :variants, :wikidata, :isni, :datestamp, :seen_run, :introduced_run)
ON CONFLICT(id) DO UPDATE SET autid=excluded.autid, name=excluded.name, name_norm=excluded.name_norm,
    dates=excluded.dates, birth_year=excluded.birth_year, death_year=excluded.death_year,
    birth_date=excluded.birth_date, death_date=excluded.death_date, birth_place=excluded.birth_place,
    death_place=excluded.death_place, country=excluded.country, gender=excluded.gender, bio=excluded.bio,
    variants=excluded.variants, wikidata=excluded.wikidata, isni=excluded.isni, datestamp=excluded.datestamp,
    seen_run=coalesce(excluded.seen_run, authors.seen_run)
SQL
        );
        $skipped = (int) $state['skipped'];
        foreach ($page['records'] as $record) {
            if (isset($record['skipped'])) {
                $skipped++;
                if ($state['mode'] === 'incremental') {
                    $delete->execute([$record['id']]);
                }
            } elseif (isset($record['deleted'])) {
                $delete->execute([$record['id']]);
            } else {
                $record['seen_run'] = $state['mode'] === 'full' ? $state['run_id'] : null;
                $record['introduced_run'] = $state['baseline_run'] ?? $state['run_id'];
                $upsert->execute($record);
            }
        }

        $changes = [
            'resume_token' => $token !== '' ? $token : null,
            'pages' => (int) $state['pages'] + 1,
            'records' => (int) $state['records'] + count($page['records']),
            'skipped' => $skipped,
            'last_page_at' => harvest_now(),
            'last_error_at' => null,
        ];
        $warning = null;
        if ($token === '') {
            $changes += [
                'mode' => null,
                'last_success_at' => harvest_now(),
                'last_success_from' => $state['run_started'],
            ];
            if ($state['mode'] === 'full') {
                $seen = $db->prepare('SELECT count(*) FROM authors WHERE seen_run = ?');
                $seen->execute([$state['run_id']]);
                $count = (int) $seen->fetchColumn();
                $previous = $db->prepare('SELECT count(*) FROM authors WHERE seen_run = ? AND introduced_run < ?');
                $previous->execute([$state['run_id'], $state['baseline_run'] ?? $state['run_id']]);
                $seenPrevious = (int) $previous->fetchColumn();
                $changes['last_full_at'] = $changes['last_success_at'];
                if ($count > 0 && $seenPrevious * 10 >= (int) $state['baseline'] * 9) {
                    $prune = $db->prepare('DELETE FROM authors WHERE seen_run IS NULL OR seen_run < ?');
                    $prune->execute([$state['run_id']]);
                    $changes['last_full_cleanup'] = 'deleted:' . $prune->rowCount();
                } else {
                    $changes['last_full_cleanup'] = 'skipped';
                    // Neither a partial nor an empty full run is a safe incremental checkpoint.
                    unset($changes['last_success_at'], $changes['last_success_from']);
                    $warning = 'Pojistka přeskočila mazání po plné sklizni (' . $seenPrevious . ' nalezených autorit z '
                        . $state['baseline'] . ' původních).';
                }
            }
        }
        authors_save_state($db, $changes);
        $db->commit();
        if ($warning !== null) {
            harvest_log($warning, true);
        }
    } catch (Throwable $error) {
        $db->rollBack();
        throw $error;
    }
}

function harvest_run(
    bool $full, int $maxPages, int $delay, bool $daemon, bool $incrementalOnly, callable $stopping
): void
{
    $path = authors_path(true);
    if (is_link($path . '.lock')) {
        throw new RuntimeException('Zámek sklizně musí být běžný soubor.');
    }
    $lock = fopen($path . '.lock', 'c');
    if ($lock === false) {
        throw new RuntimeException('Nelze otevřít zámek sklizně.');
    }
    try {
        if (!flock($lock, LOCK_EX | LOCK_NB)) {
            if ($incrementalOnly) {
                harvest_log('Sklizeň už běží, inkrement se přeskočil.');
                return;
            }
            throw new RuntimeException('Sklizeň už běží.');
        }
        $db = authors_db(true);
        $state = authors_state($db);
        if ($incrementalOnly && (!isset($state['last_success_from']) || ($state['mode'] ?? null) === 'full')) {
            harvest_log('Plná sklizeň čeká na dokončení, inkrement se přeskočil.');
            return;
        }
        if ($daemon && !isset($state['mode'])) {
            $lastFull = strtotime($state['last_full_at'] ?? '') ?: 0;
            $lastSuccess = strtotime($state['last_success_at'] ?? '') ?: 0;
            $full = $lastFull <= time() - 30 * 86400;
            if (!$full && $lastSuccess > time() - 86400) {
                return;
            }
        }
        if (!isset($state['mode'])) {
            $state = harvest_start($db, $state, $full || !isset($state['last_success_from']) ? 'full' : 'incremental');
            harvest_log('Spuštěna sklizeň ' . $state['mode'] . ' do ' . $state['run_started']);
        } elseif ($full && $state['mode'] !== 'full') {
            throw new RuntimeException('Probíhá inkrementální sklizeň. Dokončete ji spuštěním bez --full.');
        } else {
            harvest_log('Pokračuje sklizeň ' . $state['mode'] . ' od stránky ' . ((int) $state['pages'] + 1));
        }

        try {
            $pages = 0;
            while (!$stopping() && ($maxPages === 0 || $pages < $maxPages)) {
                $page = harvest_page(harvest_query($state), $stopping);
                if ($page === null) {
                    break;
                }
                if (($page['error'] ?? '') === 'badResumptionToken' && isset($state['resume_token'])
                    && (int) $state['token_restarts'] < 2) {
                    harvest_log('Platnost tokenu vypršela. Opakuji stejný časový rozsah sklizně.', true);
                    $state = harvest_start($db, $state, $state['mode'], true);
                    continue;
                }
                if (($page['error'] ?? '') === 'noRecordsMatch' && !isset($state['resume_token'])) {
                    $page = ['records' => [], 'token' => ''];
                }
                if (isset($page['error'])) {
                    throw new RuntimeException('Chyba OAI-PMH ' . $page['error'] . ' · ' . $page['message']);
                }
                harvest_commit_page($db, $state, $page);
                $state = authors_state($db);
                $pages++;
                if (!isset($state['mode']) || $pages === 1 || (int) $state['pages'] % 10 === 0) {
                    harvest_log('Stránky: ' . $state['pages'] . ' · autority v databázi: ' . $state['total']);
                }
                if (!isset($state['mode'])) {
                    if (($state['last_full_cleanup'] ?? '') === 'skipped' && !isset($state['last_success_from'])) {
                        throw new RuntimeException('Plná sklizeň nedosáhla bezpečného bodu pro inkrementální sklizeň.');
                    }
                    break;
                }
                if ($delay > 0 && !$stopping() && ($maxPages === 0 || $pages < $maxPages)) {
                    usleep($delay * 1000);
                }
            }
        } catch (Throwable $error) {
            // Let the next invocation try a fresh token again if this one remains invalid.
            authors_save_state($db, ['last_error_at' => harvest_now(), 'token_restarts' => 0]);
            throw $error;
        }
    } finally {
        fclose($lock);
    }
}

function harvest_main(array $args): int
{
    $full = $daemon = $status = $incrementalOnly = false;
    $maxPages = 0;
    $delay = 1000;
    foreach ($args as $arg) {
        if ($arg === '--help') {
            echo "Použití: php scripts/harvest-aut.php [--full | --incremental-only] [--max-pages=N] [--sleep=ms]\n"
                . "        php scripts/harvest-aut.php --daemon\n"
                . "        php scripts/harvest-aut.php --status\n";
            return 0;
        }
        if ($arg === '--full') {
            $full = true;
        } elseif ($arg === '--incremental-only') {
            $incrementalOnly = true;
        } elseif ($arg === '--daemon') {
            $daemon = true;
        } elseif ($arg === '--status') {
            $status = true;
        } elseif (preg_match('/^--max-pages=([1-9][0-9]{0,8})$/D', $arg, $match)) {
            $maxPages = (int) $match[1];
        } elseif (preg_match('/^--sleep=([0-9]{1,5})$/D', $arg, $match) && (int) $match[1] <= 60000) {
            $delay = (int) $match[1];
        } else {
            throw new InvalidArgumentException('Neplatný parametr. Použijte --help.');
        }
    }
    if (($status && count($args) !== 1) || ($daemon && ($full || $incrementalOnly || $maxPages > 0))
        || ($full && $incrementalOnly)) {
        throw new InvalidArgumentException('Neplatná kombinace parametrů. Použijte --help.');
    }
    if ($status) {
        $db = authors_db();
        echo json_encode(authors_status($db ? authors_state($db) : []), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE) . PHP_EOL;
        return 0;
    }

    if (!class_exists(DOMDocument::class) || !extension_loaded('curl')
        || !extension_loaded('mbstring') || !extension_loaded('pdo_sqlite')) {
        throw new RuntimeException('Sklízeč potřebuje PHP rozšíření dom, curl, mbstring a pdo_sqlite.');
    }
    umask(0077);
    $stop = false;
    if (function_exists('pcntl_async_signals')) {
        pcntl_async_signals(true);
        $handler = static function () use (&$stop): void {
            $stop = true;
        };
        pcntl_signal(SIGTERM, $handler);
        pcntl_signal(SIGINT, $handler);
    }
    $stopping = static function () use (&$stop): bool {
        return $stop;
    };

    do {
        $pause = 60;
        try {
            harvest_run($full, $maxPages, $delay, $daemon, $incrementalOnly, $stopping);
        } catch (Throwable $error) {
            harvest_log($error->getMessage(), true);
            if (!$daemon) {
                return 1;
            }
            $pause = 900;
        }
        while ($daemon && !$stop && $pause > 0) {
            $interval = min($pause, 60);
            sleep($interval);
            $pause -= $interval;
        }
    } while ($daemon && !$stop);

    return 0;
}

try {
    exit(harvest_main(array_slice($argv, 1)));
} catch (Throwable $error) {
    harvest_log($error->getMessage(), true);
    exit(1);
}
