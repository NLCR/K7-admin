/**
 * assets/js/config.js
 * Runtime konfigurace — přepisuje PHP define z index.php
 *
 * Hodnoty jsou vloženy PHP do atributů na stránce, JS je jen čte.
 * Keycloak URL se mění dynamicky při přepnutí instance (instances.js).
 */
window.K7Config = {
  apiBase:      document.getElementById('apiBaseInput')?.value    || 'https://admin-api.prod-k7.nkp.cz',
  adminApiBase: document.getElementById('apiBaseInput')?.value    || 'https://admin-api.prod-k7.nkp.cz',
  publicBase:   document.getElementById('publicBaseInput')?.value || 'https://kramerius7.nkp.cz',
  authorApi:    document.getElementById('authorApiInput')?.value || 'authors-api.php',
  keycloak: {
    url:    document.getElementById('kcUrlInput')?.value    || 'https://eduid.kramerius7.nkp.cz',
    realm:  document.getElementById('kcRealmInput')?.value  || 'kramerius',
    client: document.getElementById('kcClientInput')?.value || 'krameriusClient',
  },
};
