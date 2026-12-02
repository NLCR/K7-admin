<?php
/**
 * Kramerius 7 Admin — konfigurace
 *
 * Keycloak URL se přepisuje dynamicky dle zvolené instance (instances.js → dbkram.json login pole).
 * Zde jsou výchozí hodnoty pro NDK K7.
 */
define('K7_API_BASE',    'https://admin-api.prod-k7.nkp.cz');
define('K7_PUBLIC_BASE', 'https://kramerius7.nkp.cz');
define('K7_AUTHOR_API',  '/api/aut/');

// Keycloak — výchozí pro NDK K7 (URL bez lomítka na konci a bez /realms/...)
define('KEYCLOAK_URL',   'https://eduid.kramerius7.nkp.cz');
define('KEYCLOAK_REALM', 'kramerius');
define('KEYCLOAK_CLIENT','krameriusClient');

define('APP_VERSION',    '2.1.0');

// Volitelná HTTPS redirect URI pro Keycloak; prázdné = podle window.location
define('KC_REDIRECT_URI', '');
