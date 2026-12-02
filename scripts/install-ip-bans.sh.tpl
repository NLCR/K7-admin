#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
#  K7 admin – instalace synchronizace zakázaných IP adres (Apache / nginx)
#  Vygenerováno: __GENERATED__  ·  knihovna: __INSTANCE__
#
#  Použití (jako root na webovém serveru knihovny):
#     sudo bash install-ip-bans.sh              # instalace / aktualizace
#     sudo bash install-ip-bans.sh --dry-run    # jen ukáže, co by se stalo
#     sudo bash install-ip-bans.sh --uninstall  # odebere synchronizaci i pravidla
#
#  Co skript udělá:
#   1. nainstaluje /usr/local/sbin/sync-ip-bans.py (je přiložen v tomto souboru),
#   2. uloží klíč exportu do souboru s právy 0600,
#   3. vytvoří soubor pravidel a zapojí ho do konfigurace serveru (platí pro všechny weby
#      na tomto serveru; před zapnutím otestuje konfiguraci, při chybě vše vrátí),
#   4. provede první synchronizaci a nastaví opakování každých 5 minut
#      (systemd timer, případně cron).
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

SERVER='__SERVER__'                 # apache | nginx
FEED_URL='__FEED_URL__'
FEED_TOKEN='__TOKEN__'              # prázdné = skript se zeptá
INTERVAL_MIN=5

SYNC=/usr/local/sbin/sync-ip-bans.py
UNIT=k7-ip-bans

info() { printf '\033[1;36m▸\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m✓\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

MODE=install
for arg in "$@"; do
  case "$arg" in
    --dry-run)   MODE=dry ;;
    --uninstall) MODE=uninstall ;;
    -h|--help)   sed -n '2,20p' "$0"; exit 0 ;;
    *) die "Neznámý parametr: $arg" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || die "Spusťte jako root: sudo bash $0"
command -v python3 >/dev/null || die "Chybí python3."

# ── Detekce serveru a cest ───────────────────────────────────────────────────
if [ "$SERVER" = nginx ]; then
  NGINX=$(command -v nginx || echo /usr/sbin/nginx)
  [ -x "$NGINX" ] || die "nginx nebyl nalezen."
  CONF_DIR=/etc/nginx
  [ -d "$CONF_DIR/conf.d" ] || die "Adresář $CONF_DIR/conf.d neexistuje – zapojte pravidla ručně (viz README)."
  RULES="$CONF_DIR/conf.d/k7-ip-bans.conf"        # conf.d/*.conf se načítá v bloku http → platí pro všechny servery
  ENABLE=""
  TEST=("$NGINX" -t)
  RELOAD=("$NGINX" -s reload)
  SYNC_ARGS=(--server nginx --nginx "$NGINX")
  INITIAL='# K7: zatim zadne zakazy'
else
  APACHECTL=$(command -v apachectl || command -v apache2ctl || echo /usr/sbin/apachectl)
  [ -x "$APACHECTL" ] || die "apachectl nebyl nalezen."
  if [ -d /etc/httpd/conf.d ]; then                 # RHEL / Rocky / Alma
    CONF_DIR=/etc/httpd; ENABLE=/etc/httpd/conf.d/k7-ip-bans-enable.conf
  elif [ -d /etc/apache2/conf-available ]; then     # Debian / Ubuntu
    CONF_DIR=/etc/apache2; ENABLE=/etc/apache2/conf-available/k7-ip-bans-enable.conf
  else
    die "Nenalezen /etc/httpd/conf.d ani /etc/apache2/conf-available – zapojte pravidla ručně (viz README)."
  fi
  RULES="$CONF_DIR/k7-ip-bans.conf"
  TEST=("$APACHECTL" configtest)
  RELOAD=("$APACHECTL" -k graceful)
  SYNC_ARGS=(--server apache --apachectl "$APACHECTL")
  INITIAL=$'<RequireAll>\n    Require all granted\n</RequireAll>'
fi
TOKEN_FILE="$CONF_DIR/k7-ban-feed.token"
case "$FEED_URL" in http://*) SYNC_ARGS+=(--allow-http) ;; esac

reload_server() { "${TEST[@]}" >/dev/null 2>&1 || { "${TEST[@]}"; return 1; }; "${RELOAD[@]}"; }

# ── Odinstalace ──────────────────────────────────────────────────────────────
if [ "$MODE" = uninstall ]; then
  info "Odebírám synchronizaci a pravidla ($SERVER)…"
  if command -v systemctl >/dev/null && [ -f "/etc/systemd/system/$UNIT.timer" ]; then
    systemctl disable --now "$UNIT.timer" >/dev/null 2>&1 || true
    rm -f "/etc/systemd/system/$UNIT.timer" "/etc/systemd/system/$UNIT.service"; systemctl daemon-reload
  fi
  rm -f "/etc/cron.d/$UNIT"
  if [ "$SERVER" = apache ] && [ -d /etc/apache2/conf-available ]; then a2disconf -q k7-ip-bans-enable >/dev/null 2>&1 || true; fi
  rm -f "$ENABLE" "$RULES" "$RULES.lock"
  reload_server && ok "Konfigurace serveru přenačtena."
  warn "Ponechány: $SYNC a $TOKEN_FILE (smažte ručně, pokud je nepotřebujete)."
  ok "Hotovo – žádná IP už není blokována tímto nástrojem."
  exit 0
fi

# ── Klíč ─────────────────────────────────────────────────────────────────────
if [ -z "$FEED_TOKEN" ] && [ -s "$TOKEN_FILE" ]; then
  FEED_TOKEN=$(tr -d '[:space:]' < "$TOKEN_FILE"); info "Použiji existující klíč z $TOKEN_FILE."
fi
if [ -z "$FEED_TOKEN" ]; then
  [ -r /dev/tty ] || die "Chybí klíč. Vytvořte ho v K7 admin (IP adresy → Napojení) a spusťte skript znovu."
  printf 'Vložte klíč pro synchronizaci z K7 admin (nezobrazuje se): ' > /dev/tty
  IFS= read -rs FEED_TOKEN < /dev/tty; echo > /dev/tty
fi
[[ "$FEED_TOKEN" =~ ^[A-Za-z0-9_-]{43}$ ]] || die "Neplatný klíč (očekáváno 43 znaků A–Z, a–z, 0–9, _ nebo -)."

# ── Ověření exportu ještě před jakoukoli změnou ──────────────────────────────
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
cat > "$TMP/sync-ip-bans.py" <<'K7_SYNC_PY_EOF'
__SYNC_PY__
K7_SYNC_PY_EOF
( umask 077; printf '%s\n' "$FEED_TOKEN" > "$TMP/token" )
info "Ověřuji spojení s K7 admin a klíč…"
PREVIEW=$(python3 -I "$TMP/sync-ip-bans.py" --url "$FEED_URL" --token-file "$TMP/token" --output "$TMP/none" "${SYNC_ARGS[@]}" --dry-run) \
  || die "Export zákazů nelze načíst – zkontrolujte klíč a dostupnost $FEED_URL."
COUNT=$(printf '%s\n' "$PREVIEW" | grep -cE '^(deny |    Require not ip )' || true)
ok "Export funguje – aktuálně ${COUNT} zakázaných IP."

if [ "$MODE" = dry ]; then
  info "Režim --dry-run: nic neměním. Provedlo by se:"
  echo "   • $SYNC (sync skript), $TOKEN_FILE (klíč, 0600)"
  echo "   • $RULES (pravidla)${ENABLE:+ a $ENABLE (zapojení <Location \"/\">)}"
  echo "   • test a reload: ${TEST[*]} / ${RELOAD[*]}"
  echo "   • opakování každých $INTERVAL_MIN min: $(command -v systemctl >/dev/null && echo "systemd timer $UNIT.timer" || echo "/etc/cron.d/$UNIT")"
  echo "--- náhled pravidel ---"; printf '%s\n' "$PREVIEW" | head -n 20
  exit 0
fi

# ── Instalace ────────────────────────────────────────────────────────────────
"${TEST[@]}" >/dev/null 2>&1 || die "Současná konfigurace serveru neprochází testem (${TEST[*]}) – nejdřív ji opravte."

install -m 0755 "$TMP/sync-ip-bans.py" "$SYNC";                 ok "Nainstalován $SYNC"
install -m 0600 "$TMP/token" "$TOKEN_FILE";                     ok "Klíč uložen do $TOKEN_FILE (0600)"

CREATED=()
if [ ! -f "$RULES" ]; then printf '%s\n' "$INITIAL" > "$RULES"; chmod 644 "$RULES"; CREATED+=("$RULES"); ok "Vytvořen $RULES"; fi
if [ -n "$ENABLE" ] && [ ! -f "$ENABLE" ]; then
  cat > "$ENABLE" <<EOF
# K7 admin: zakázané IP pro všechny weby na tomto serveru (spravuje $SYNC)
<Location "/">
    AuthMerging And
    Include $RULES
</Location>
EOF
  CREATED+=("$ENABLE")
  [ -d /etc/apache2/conf-available ] && a2enconf -q k7-ip-bans-enable >/dev/null
  ok "Vytvořeno zapojení $ENABLE"
fi
if ! "${TEST[@]}" >/dev/null 2>&1; then
  "${TEST[@]}" || true
  [ -d /etc/apache2/conf-available ] && a2disconf -q k7-ip-bans-enable >/dev/null 2>&1 || true
  rm -f ${CREATED[@]+"${CREATED[@]}"}
  die "Konfigurace s pravidly neprošla testem – změny vráceny."
fi
"${RELOAD[@]}"; ok "Server přenačten s pravidly."

info "První synchronizace…"
python3 -I "$SYNC" --url "$FEED_URL" --token-file "$TOKEN_FILE" --output "$RULES" "${SYNC_ARGS[@]}"

# ── Pravidelné spouštění ─────────────────────────────────────────────────────
CMD="/usr/bin/python3 -I $SYNC --url '$FEED_URL' --token-file $TOKEN_FILE --output $RULES ${SYNC_ARGS[*]}"
if command -v systemctl >/dev/null && [ -d /run/systemd/system ]; then
  cat > "/etc/systemd/system/$UNIT.service" <<EOF
[Unit]
Description=K7 admin – synchronizace zakázaných IP ($SERVER)
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=${CMD//%/%%}
EOF
  cat > "/etc/systemd/system/$UNIT.timer" <<EOF
[Unit]
Description=K7 admin – synchronizace zakázaných IP každých $INTERVAL_MIN min

[Timer]
OnBootSec=2min
OnUnitActiveSec=${INTERVAL_MIN}min
RandomizedDelaySec=30

[Install]
WantedBy=timers.target
EOF
  systemctl daemon-reload
  systemctl enable --now "$UNIT.timer" >/dev/null
  ok "Nastaven systemd timer $UNIT.timer (stav: systemctl list-timers $UNIT.timer, log: journalctl -u $UNIT)"
else
  echo "*/$INTERVAL_MIN * * * * root ${CMD//%/\\%} >/dev/null 2>&1" > "/etc/cron.d/$UNIT"   # % je v cronu speciální znak
  chmod 644 "/etc/cron.d/$UNIT"
  ok "Nastaven cron /etc/cron.d/$UNIT"
fi

echo
ok "Hotovo. Zákazy z K7 admin se na tomto serveru ($SERVER) projeví do $INTERVAL_MIN minut."
if [ "$SERVER" = nginx ]; then
  warn "Pozn.: server/location s vlastními allow/deny pravidla z http bloku nedědí – tam přidejte: include $RULES;"
else
  warn "Pozn.: VirtualHost s vlastním <Location \"/\"> a Require bez 'AuthMerging And' pravidla přebije – doplňte tam Include $RULES."
fi
warn "Za reverzní proxy nastavte skutečnou IP klienta (Apache: mod_remoteip, nginx: real_ip)."
