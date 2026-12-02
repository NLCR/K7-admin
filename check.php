<?php
/**
 * check.php — diagnostika K7 API dostupnosti
 * Otevřít: http://<adresa-serveru>/k7_v2/check.php
 */
require_once __DIR__ . '/config.php';
header('Content-Type: text/plain; charset=utf-8');

function tc(string $url, string $label = ''): void {
    $label = $label ?: $url;
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 8,
        CURLOPT_CONNECTTIMEOUT => 4,
        CURLOPT_SSL_VERIFYPEER => false,
        CURLOPT_SSL_VERIFYHOST => false,
        CURLOPT_HTTPHEADER     => ['Accept: application/json'],
    ]);
    $resp = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err  = curl_error($ch);
    $ms   = round(curl_getinfo($ch, CURLINFO_TOTAL_TIME)*1000);
    curl_close($ch);

    if ($err) { echo "❌ $label\n   ERROR: $err\n"; return; }
    $isHtml = $resp && stripos($resp,'<html') !== false;
    $icon = $code >= 200 && $code < 400 ? '✅' : ($code < 500 ? '⚠️' : '❌');
    echo "$icon [$code ${ms}ms] $label";
    if ($isHtml) echo " ← HTML (backend down!)";
    elseif ($resp) echo "\n   ".substr(preg_replace('/\s+/',' ',strip_tags($resp)),0,100);
    echo "\n";
}

echo "=== K7 Diagnostika ".date('H:i:s')." ===\n\n";
echo "Server: ".($_SERVER['SERVER_ADDR']??'?')."\n";
echo "PHP: ".PHP_VERSION."  cURL: ".curl_version()['version']."\n\n";

// DNS
foreach (['admin-api.prod-k7.nkp.cz','api.kramerius7.nkp.cz','eduid.kramerius7.nkp.cz'] as $h) {
    $ip = gethostbyname($h);
    echo ($ip!==$h ? "✅ DNS $h → $ip" : "❌ DNS $h → SELHAL")."\n";
}
echo "\n";

// Testy search API
$searchBase = 'https://api.kramerius7.nkp.cz';
echo "--- Search API ($searchBase)\n";
tc("$searchBase/search/api/client/v7.0/search/?q=*:*&rows=0&wt=json","search/client");
tc("$searchBase/search/api/admin/v7.0/rights/licenses",              "admin/licenses");
echo "\n";

// Testy admin API
$adminBase = K7_API_BASE; // admin-api.prod-k7.nkp.cz
echo "--- Admin API ($adminBase)\n";
tc("$adminBase/search/api/client/v7.0/search/?q=*:*&rows=0&wt=json","search/client");
tc("$adminBase/search/api/admin/v7.0/collections",                   "admin/collections ← SBÍRKY");
tc("$adminBase/search/api/admin/v7.0/rights/licenses",               "admin/licenses");
tc("$adminBase/admin/api/v7.0/processes",                             "processes");
echo "\n";

// Direct IP test (admin-api.prod-k7.nkp.cz → IP z DNS)
$ip = gethostbyname('admin-api.prod-k7.nkp.cz');
if ($ip !== 'admin-api.prod-k7.nkp.cz' && $ip !== '127.0.0.1') {
    echo "--- Direct IP test ($ip)\n";
    tc("https://$ip/search/api/admin/v7.0/collections", "direct IP /collections");
    echo "\n";
}
