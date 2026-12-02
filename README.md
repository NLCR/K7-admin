# Kramerius 7 — Moderní Administrace v2.0

## Struktura souborů

```
kramerius-admin/
├── index.php              # Hlavní vstupní bod
├── config.php             # Serverová konfigurace (Keycloak, API URL, …)
├── README.md
├── assets/
│   ├── css/
│   │   └── main.css       # Veškeré styly
│   └── js/
│       ├── config.js      # Runtime JS konfigurace
│       ├── auth.js        # Keycloak autentizace
│       ├── api.js         # Komunikace s Kramerius REST API
│       ├── state.js       # Globální stav aplikace
│       ├── ui.js          # UI helpers (toast, confirm, badges, …)
│       ├── filters.js     # Sestavení Solr filtrů z UI
│       ├── table.js       # Renderování tabulky, stránkování, výběr
│       ├── modal.js       # Detail dokumentu + Author modal
│       ├── actions.js     # Admin akce (reindex, smazání, licence)
│       ├── docs.js        # Orchestrace načítání dokumentů
│       ├── analyzer.js    # UUID Analyzátor
│       ├── stats.js       # Statistiky s grafy (Chart.js)
│       └── app.js         # Inicializace, klávesové zkratky
└── pages/                 # (rezervováno pro budoucí PHP snippety)
```

## Konfigurace

Upravte `config.php`:
- `K7_API_BASE`    — URL vašeho Kramerius 7 API
- `K7_PUBLIC_BASE` — Veřejná URL Krameria (pro odkazy ↗)
- `K7_AUTHOR_API`  — Autorita API
- `KEYCLOAK_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_CLIENT` — Keycloak

## Nasazení

1. Nahrajte celou složku na PHP server (PHP 7.4+)
2. Upravte `config.php`
3. Ujistěte se, že Keycloak CORS povoluje vaši doménu
4. Přejděte na `index.php`

## Oprávnění uživatelů

Rozhraní používá efektivní oprávnění z klientského API `GET /search/api/client/v7.0/user/actions`.
Přihlášení ověřuje přes `/user`; názvy rolí z JWT ani shoda instance sama o sobě neudělují práva.
Po přihlášení, obnově tokenu a změně knihovny se oprávnění načtou znovu. Při práci se stránkou se obnovují také každou minutu.
Akce u dokumentů respektují práva pro konkrétní PID; hromadné operace ověřují každý požadavek na serveru.

| Funkce | Oprávnění K7 |
| --- | --- |
| Konfigurace klienta, úvodní stránky a souborů | `a_admin_read` (stejně jako K7 UI config API) |
| Indexace | `a_index` nebo správce procesů `a_process_edit` |
| Mazání dokumentů a sbírek | `a_delete` |
| Nastavení licence dokumentu | `a_set_accessibility` nebo `a_process_edit` |
| Čtení a úpravy sbírek | `a_collections_read`, `a_collections_edit` |
| Lokální kurátorské seznamy | čtení `a_collections_read`, zápis `a_collections_edit` |
| Licence K7 a pravidla přístupu | `a_rights_edit` |
| Role | čtení `a_roles_read` / `a_roles_edit` / `a_rights_edit`, zápis `a_roles_edit` / `a_rights_edit` |
| Kritéria | `a_criteria_read` nebo `a_rights_edit` |
| Procesy | `a_process_read` nebo `a_process_edit`; vlastní procesy také podle `a_owner_process_edit` |
| Statistiky a aktivita | `a_statistics` |

Každá proxy používá společnou kontrolu v `permissions.php` a předává pouze token uživatele.
Povoleny jsou jen instance z `dbkram.json` nebo výchozí `K7_API_BASE`. Zamítnuté ověření ani chyba API nepovolí operaci.
Lokální seznamy ověřují oprávnění proti instanci uložené u seznamu; jiné knihovně nelze upravit seznam změnou ID.
Instance bez přihlášení umožňuje veřejné vyhledávání. Administrátorské akce zůstávají skryté a server je odmítá.

Po úpravě zdrojového JavaScriptu spusťte `bash build.sh`.

## Aktivita IP a seznam zákazů

Ve **Statistikách → Aktivita podle IP adres** vyberte období (nejvýše 31 dní) a denní limit; výchozí je **35 000 včetně**.
Modul dotazuje `GET /search/api/admin/v7.0/statistics/search` pro každý den samostatně, agreguje `ip_address` a filtruje `date`.
Počítá záznamy přístupů ve statistikách Krameria; jejich množství závisí na logování, retenci a `statistics.ip.filter`.
Nejde o úplný Apache access log. Pokud původní limit pocházel z Apache, porovnejte počty před použitím stejné hranice.
Kramerius musí v poli `ip_address` zaznamenávat skutečné adresy návštěvníků; anonymizované hodnoty a řetězce proxy adres modul nepřebírá jako IP.
Dny se vyhodnocují podle **Europe/Prague**, včetně změn letního času, s vyloučenou koncovou půlnocí.
API vrací nejvýše 1 000 IP za den; při překročení limitu zobrazí upozornění. Neúplné nebo přibližné výsledky nelze použít jako podklad zákazu.

Zákazy se ukládají po ručním potvrzení; limit sám žádnou IP automaticky nezablokuje.
Výběr platnosti: 24 hodin, 7 dní (výchozí), 30 dní nebo bez omezení. Zákaz lze odvolat, změny mají auditní záznam.
Při zákazu podle přehledu server znovu ověří skutečný počet přístupů. K dispozici je také ruční zákaz s povinným důvodem.
Čtení přehledu vyžaduje `a_statistics`, změny zákazů a správa exportního klíče `a_rights_edit`.
Každá knihovna má vlastní zákazy a exportní klíč. Odvolané a vypršené zákazy se do exportu nedostávají.

SQLite databáze je mimo veřejný web: výchozí cesta `/var/lib/nginx/k7-admin/ip-bans.sqlite`.
PHP uživatel musí mít možnost vytvořit soukromý adresář a zapisovat do něj; jinou cestu nastavíte v `config.php`:

```php
define('K7_IP_BAN_DB', '/var/lib/k7-admin/ip-bans.sqlite');
```

Zálohujte celý soubor databáze standardním SQLite backup postupem. Hesla ani uživatelské Keycloak tokeny se do ní neukládají.
Klíč pro synchronizaci (Apache / nginx) je uložen pouze jako SHA-256 otisk; novou hodnotu rozhraní zobrazí jednou, po vytvoření nebo obnově.

### Napojení Apache 2.4

Samotné uložení v administraci přidá IP do databáze. Apache začne adresy odmítat až po nastavení a spuštění synchronizace na serveru příslušné knihovny.
V části **Napojení webového serveru (Apache / nginx)** vytvořte klíč a zkopírujte URL JSON exportu; rozhraní zobrazí i hotový příkaz pro zvolený server.
Export je pouze ke čtení, vyžaduje `Authorization: Bearer <klíč>` a je omezen na jednu knihovnu.
Podporuje formáty `json` (výchozí), `text`, `apache` a `nginx`; klíč neposílejte v URL.

Na serveru Apache uložte klíč do `/etc/httpd/k7-ban-feed.token` s právy `0600` a nainstalujte `scripts/sync-ip-bans.py` mimo web do `/usr/local/sbin/`.
Připravte počáteční `/etc/httpd/k7-ip-bans.conf`:

```apache
<RequireAll>
    Require all granted
</RequireAll>
```

Příklad zapojení do příslušného VirtualHostu (vyžaduje `mod_authz_core` a `mod_authz_host`):

```apache
<Location "/">
    AuthMerging And
    Include /etc/httpd/k7-ip-bans.conf
</Location>
```

Existující omezení přístupu musí zůstat zachovaná; `AuthMerging And` spojuje pravidla s předchozími autorizacemi.
Pokud Apache stojí za další proxy, nastavte skutečnou klientskou IP pomocí `mod_remoteip` pouze pro důvěryhodné proxy.
Před prvním spuštěním zkontrolujte konfiguraci a načtěte tento Include do Apache.

```bash
python3 /usr/local/sbin/sync-ip-bans.py \
  --url 'https://ADMIN/k7_v2/ip-ban-feed.php?instance=https%3A%2F%2FAPI-KNIHOVNY' \
  --token-file /etc/httpd/k7-ban-feed.token \
  --output /etc/httpd/k7-ip-bans.conf \
  --dry-run
```

Po ověření spusťte stejný příkaz bez `--dry-run` jako root, například každých 5 minut přes systemd timer nebo cron.
Pro interní HTTP endpoint je potřeba explicitní `--allow-http`; podporuje se také volba `--apachectl` pro jinou cestu k Apache.
Skript validuje každou IP i instanci, sleduje jedinou aktualizaci pomocí zámku, zapisuje atomicky a před reloadem spouští `apachectl configtest`.
Při chybě exportu zachová poslední seznam. Při chybě konfigurace nebo reloadu obnoví předchozí soubor.
Vypršení a odvolání zákazu se v Apache projeví při další úspěšné synchronizaci; při výpadku zůstává v platnosti poslední načtený seznam.

### Napojení nginx

Postup je stejný jako u Apache, jen se skriptu předá `--server nginx`. Před zápisem i po něm se spouští `nginx -t`, reload proběhne přes `nginx -s reload` (jiná cesta k binárce: `--nginx`).
Klíč uložte do `/etc/nginx/k7-ban-feed.token` s právy `0600` a připravte počáteční soubor pravidel:

```bash
echo '# K7' > /etc/nginx/k7-ip-bans.conf
```

Soubor obsahuje jen direktivy `deny <IP>;` – vložte ho do bloku `server { … }` příslušného webu (případně do konkrétní `location`):

```nginx
server {
    # …
    include /etc/nginx/k7-ip-bans.conf;
}
```

Pozor na dědičnost: `location`, která má vlastní `allow`/`deny`, pravidla ze `server` bloku nepřebírá – tam include vložte také.
Pokud nginx stojí za další proxy, nastavte skutečnou klientskou IP pomocí `set_real_ip_from` a `real_ip_header` pouze pro důvěryhodné proxy.

```bash
python3 /usr/local/sbin/sync-ip-bans.py \
  --server nginx \
  --url 'https://ADMIN/k7_v2/ip-ban-feed.php?instance=https%3A%2F%2FAPI-KNIHOVNY' \
  --token-file /etc/nginx/k7-ban-feed.token \
  --output /etc/nginx/k7-ip-bans.conf \
  --dry-run
```

Po ověření spusťte bez `--dry-run` jako root (cron / systemd timer). Zakázaní klienti dostanou HTTP 403.

### Příklad denního dotazu do K7

```text
GET /search/api/admin/v7.0/statistics/search
  ?q=*:*&rows=0&wt=json&facet=true
  &facet.field=ip_address&facet.mincount=35000&facet.limit=1001
  &fq=date:[2026-11-10T23:00:00Z TO 2026-11-11T23:00:00Z}
```

Tento příklad vyhodnocuje celý 11. listopad 2026 v Praze. Parametry je potřeba URL zakódovat a připojit Bearer token uživatele.

## Další funkce

- ✅ Keycloak autentizace (keycloak-js adapter)
- ✅ Zobrazení dokumentů s filtrováním (název, autor, UUID, rok, typ, licence)
- ✅ 5 režimů zobrazení: Hlavní díla / Ročníky / Čísla / Strany / Vše
- ✅ Klik na UUID → nová záložka v Krameriovi
- ✅ Klik na autora → popup s informacemi z autority API
- ✅ Fixovaná akční lišta (spodek stránky)
- ✅ Hromadné operace: reindexace, smazání, nastavení/odebrání licence
- ✅ Licence načítány z API
- ✅ UUID Analyzátor
- ✅ Statistiky s grafy (denní/měsíční/roční přírůstky, modely, licence)
- ✅ Export CSV

## Autority z Alephu

Dialog autora vyhledává v lokální SQLite databázi, kterou udržuje sklízeč sady AUT. Během první plné sklizně se chybějící jména dohledávají v původním API. Po dokončení první plné sklizně se všechny dotazy vyřizují lokálně.

Výchozí cesta `/var/lib/nginx/k7-admin/authors.sqlite` se dá změnit proměnnou `K7_AUTHORS_DB`. Pro zákazy IP lze stejným způsobem nastavit `K7_IP_BAN_DB`. Sklízeč i PHP-FPM na tomto serveru používají uživatele `nginx`.

- `authors-api.php?status=1` vrací počet uložených autorit a průběh sklizně.
- `sudo -u nginx php scripts/harvest-aut.php --status` vypíše stav v terminálu.
- `sudo -u nginx php scripts/harvest-aut.php --incremental-only` provede změny od poslední úspěšné sklizně. Cron `/etc/cron.d/k7-authorities` jej spouští v neděli ve 03:15 v časové zóně Europe/Prague.
- `K7_AUTHOR_API` nastavuje URL dialogu. `K7_AUTHOR_FALLBACK_API` stanoví URL zálohy pro období první sklizně. `K7_AUTHOR_OAI` nastavuje zdroj OAI-PMH.

Provozní log sklízeče na tomto serveru je `/var/lib/nginx/k7-admin/harvest-aut.log`. Pokud se první plná sklizeň přeruší restartem serveru, naváže příkaz `sudo -u nginx php scripts/harvest-aut.php --full`. V Kubernetes sklízeč běží ve svém kontejneru vedle webu.
