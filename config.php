<?php
/**
 * Kramerius 7 Admin — konfigurace
 *
 * Keycloak URL se přepisuje dynamicky dle zvolené instance (instances.js → dbkram.json login pole).
 * Zde jsou výchozí hodnoty pro NDK K7.
 */
define('K7_API_BASE',    'https://admin-api.prod-k7.nkp.cz');
define('K7_PUBLIC_BASE', 'https://kramerius7.nkp.cz');
define('K7_AUTHOR_API', getenv('K7_AUTHOR_API') ?: 'authors-api.php');
define('K7_AUTHOR_FALLBACK_API', getenv('K7_AUTHOR_FALLBACK_API') ?: '/api/aut/');
define('K7_AUTHOR_OAI', getenv('K7_AUTHOR_OAI') ?: 'https://aleph.nkp.cz/OAI');
define('K7_AUTHORS_DB', getenv('K7_AUTHORS_DB') ?: '/var/lib/nginx/k7-admin/authors.sqlite');
define('K7_IP_BAN_DB', getenv('K7_IP_BAN_DB') ?: '/var/lib/nginx/k7-admin/ip-bans.sqlite');

// Keycloak — výchozí pro NDK K7 (URL bez lomítka na konci a bez /realms/...)
define('KEYCLOAK_URL',   'https://eduid.kramerius7.nkp.cz');
define('KEYCLOAK_REALM', 'kramerius');
define('KEYCLOAK_CLIENT','krameriusClient');

define('APP_VERSION',    '2.1.0');

// Volitelná HTTPS redirect URI pro Keycloak; prázdné = podle window.location
define('KC_REDIRECT_URI', '');
