<?php
 header('Content-Type: application/json; charset=utf-8');
 header('Access-Control-Allow-Origin: *');
 $lib=array();

 
function getKeycloakBaseUrl(string $url): ?string {
    $ch = curl_init($url);

    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HEADER         => true,   // chceme hlavičky v odpovědi
        CURLOPT_NOBODY         => true,   // pouze HEAD, žádné tělo
        CURLOPT_FOLLOWLOCATION => false,  // NEsledujeme přesměrování – chceme jen první
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_TIMEOUT        => 10,
    ]);

    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    // Přesměrování jsou 3xx
    if ($httpCode >= 300 && $httpCode < 400) {
        if (preg_match('/^Location:\s*(.+)$/im', $response, $matches)) {
            $location = trim($matches[1]);

            // Odřízneme vše za doménou (scheme + host + případný port)
            $parts = parse_url($location);
            $base  = $parts['scheme'] . '://' . $parts['host'];
            if (!empty($parts['port'])) {
                $base .= ':' . $parts['port'];
            }

            return $base;
        }
    }

    return null; // žádné přesměrování
}
 
 function getDataFromRegistr($sort="documents_all") {
	$url = 'https://api.registr.digitalniknihovna.cz/api/libraries/';
	$jsonData = file_get_contents($url);

	if ($jsonData === false) {
		die('Chyba při načítání JSON dat.');
	}
	$dataArray = json_decode($jsonData, true);
	 
	if(!empty($sort)) {
	 	usort($dataArray, function($a, $b) use ($sort) {
		    $a_value = (int)$a[$sort]; // Převod na celé číslo
		    $b_value = (int)$b[$sort]; // Převod na celé číslo
		    return $b_value <=> $a_value; // Seřadí sestupně podle číselné hodnoty
		});
	}

	 $i=count($GLOBALS['lib']);
	 $lib=array();
	 foreach($dataArray as &$r) {
		if(preg_match('/^7\./', $r['version'])) {
			$lib[$i]['name']=$r['name'];
			$lib[$i]['url']=$r['new_client_url'];
			if(empty($lib[$i]['url'])) { $lib[$i]['url']=$r['url']; }
			$lib[$i]['api']=$r['url'];
			$lib[$i]['code']=$r['code'];
			$rootUrl=explode("/", $lib[$i]['url']);
			$lib[$i]['login']=getKeycloakBaseUrl($r['url']."/search/api/client/v7.0/user/auth/login?redirect_uri=");
			$i++;
		}
	 }
	 $GLOBALS['lib']=array_merge($GLOBALS['lib'], $lib);
 }
 
 function addLibrary($name, $url, $api, $code, $login=false, $pdfServer=false) {
 	$lib=array("name"=>$name, "url"=>$url, "api"=>$api, "code"=>$code, "login"=>$login, "pdfServer"=>$pdfServer);
 	array_push($GLOBALS['lib'], $lib);
 }
 
function removeFromLib($url) {
    $pattern = '/' . preg_quote($url, '/') . '/';
    $filteredData=array();
    foreach($GLOBALS['lib'] as &$r) {
    	if(!preg_match($pattern, $r['url'])) {
    		$filteredData[]=$r;
    	}
    }
    $GLOBALS['lib'] = $filteredData;
}

function saveToFile($file="dbkram.json") {
	$jsonData = json_encode($GLOBALS['lib'], JSON_PRETTY_PRINT); 
	if (file_put_contents($file, $jsonData)) {
	    return "Data byla úspěšně uložena do souboru.";
	} else {
	    return "Chyba při ukládání souboru.";
	}
}
   
 // KONFIGURACE
 addLibrary("NDK K7", 'https://kramerius7.nkp.cz', 'https://api.kramerius7.nkp.cz', "nkp", "https://eduid.kramerius7.nkp.cz", "https://kramerius5.nkp.cz/pdf/");
  addLibrary("NDK K7 (old)", 'http://kramerius.prod-k7.nkp.cz', 'http://api.prod-k7.nkp.cz', "nkp", "https://eduid.prod-k7.nkp.cz", "https://kramerius5.nkp.cz/pdf/");
 addLibrary("NDK K7 testovací", 'http://dev-kramerius.kube-k7.nkp.cz', 'http://dev-api.kube-k7.nkp.cz', "nkp", "http://dev-login.kube-k7.nkp.cz");

$file="dbkram.json";
if (!file_exists($file) || (time() - filemtime($file)) > 86400) {
	getDataFromRegistr();
	removeFromLib("ceskadigitalniknihovna.cz");
	removeFromLib("dikda.snk.sk");
	echo json_encode($lib);
	saveToFile($file);

} else {
	$content = file_get_contents($file);
	echo $content . PHP_EOL;
}
?>
