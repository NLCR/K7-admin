/**
 * assets/js/kc-help.js
 * Návod pro správce Keycloaku knihovny: jak povolit přihlášení do této
 * administrace. Adresy se počítají z aktuální URL administrace (může se
 * stěhovat) a z Keycloaku vybrané knihovny (dbkram.json → login).
 */

var KcHelp = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function _copy(text, btn) {
    const done = () => { const t = btn.textContent; btn.textContent = '✓ Zkopírováno'; setTimeout(() => { btn.textContent = t; }, 1500); };
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(done);
    // Plain HTTP has no clipboard API: copy through a temporary textarea.
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } finally { ta.remove(); }
  }

  function _instances() {
    const list = (window.Instances?.getList?.() || []).filter(i => i.login);
    return list;
  }

  function _render(idx) {
    const list = _instances();
    const inst = list[idx] || list[0] || {};
    const realm = window.K7Config?.keycloak?.realm || 'kramerius';
    const client = window.K7Config?.keycloak?.client || 'krameriusClient';
    const kc = String(inst.login || window.K7Config?.keycloak?.url || '').replace(/\/$/, '');
    const origin = window.location.origin;
    const dir = window.location.pathname.replace(/[^/]*$/, '');
    const override = inst.redirectUri || document.getElementById('kcRedirectUri')?.value || '';
    const redirect = override || `${origin}${dir}*`;
    const postLogout = override || `${origin}${dir}*`;
    const httpOnly = window.location.protocol === 'http:';
    const consoleUrl = kc ? `${kc}/admin/master/console/#/${encodeURIComponent(realm)}/clients` : '';
    const val = (label, v) => `<div class="kch-val"><span class="kch-val-l">${label}</span><code>${esc(v)}</code>
      <button type="button" class="kch-copy" data-copy="${esc(v)}">Kopírovat</button></div>`;

    return `
      <div class="kch-hdr"><div><div class="kch-ttl">🔑 Povolení přihlášení do této administrace</div>
        <div class="kch-sub">Návod pro správce Keycloaku knihovny. Adresy odpovídají tomu, kde je administrace právě otevřená.</div></div>
        <button type="button" class="kch-x" data-close>✕</button></div>

      <label class="kch-lbl">Knihovna</label>
      <select class="input" id="kchInst" style="width:100%">${list.map((i, n) =>
        `<option value="${n}" ${n === idx ? 'selected' : ''}>${esc(i.name)} — ${esc(i.login)}</option>`).join('')}</select>

      <div class="kch-box kch-now">Administrace teď běží na <code>${esc(origin + dir)}</code>.
        Když se přestěhuje, otevřete tento návod na nové adrese a hodnoty v Keycloaku doplňte znovu.</div>

      <ol class="kch-steps">
        <li>Otevřete administraci Keycloaku knihovny${consoleUrl ? `: <a href="${esc(consoleUrl)}" target="_blank" rel="noopener">${esc(kc)}/admin ↗</a>` : ''}
          a přihlaste se jako správce realmu.</li>
        <li>Vlevo nahoře vyberte realm <b>${esc(realm)}</b>.</li>
        <li>V menu <b>Clients</b> otevřete klienta <b>${esc(client)}</b>, záložka <b>Settings</b>, část <b>Access settings</b>.</li>
        <li>Do <b>Valid redirect URIs</b> přidejte řádek:${val('', redirect)}</li>
        <li>Do <b>Valid post logout redirect URIs</b> přidejte:${val('', postLogout)}</li>
        <li>Do <b>Web origins</b> přidejte:${val('', origin)}</li>
        <li>Klikněte na <b>Save</b>. Změna platí okamžitě, Kramerius není potřeba restartovat.</li>
        ${httpOnly ? `<li>Administrace běží přes <b>HTTP</b>: v <b>Realm settings → General</b> musí být <b>Require SSL</b>
          nastaveno na <b>none</b> nebo <b>external requests</b> (pro adresy z vnitřní sítě). Bezpečnější je přesunout administraci na HTTPS.</li>` : ''}
      </ol>

      <div class="kch-box">
        <b>Kdo se může přihlásit:</b> uživatel z Keycloaku knihovny, který má v Krameriu roli s právem
        <i>Admin čtení</i> (a_admin_read). Úpravy dokumentů, licencí a oprávnění vyžadují další práva
        (např. <i>Editace práv</i>) — nastavíte je v Konfigurace → Oprávnění.
      </div>
      ${override ? `<div class="kch-box kch-warn">Pro tuto knihovnu je v <code>dbkram.json</code> nebo <code>config.php</code> pevně nastavená
        návratová adresa <code>${esc(override)}</code> — musí být v Keycloaku povolená přesně tato.</div>` : ''}
      <button type="button" class="kch-ok" data-close>Rozumím ✓</button>`;
  }

  function open(instIndex) {
    const modal = document.getElementById('kcHelpModal');
    if (!modal) return;
    let idx = 0;
    const list = _instances();
    const cur = window.Instances?.getCurrent?.();
    if (typeof instIndex === 'number') idx = instIndex;
    else if (cur) idx = Math.max(0, list.indexOf(cur));
    const card = modal.firstElementChild;
    const draw = () => {
      card.innerHTML = _render(idx);
      card.querySelector('#kchInst')?.addEventListener('change', e => { idx = +e.target.value; draw(); });
    };
    draw();
    card.onclick = e => {
      const c = e.target.closest('[data-copy]');
      if (c) return _copy(c.dataset.copy, c);
      if (e.target.closest('[data-close]')) modal.style.display = 'none';
    };
    modal.style.display = 'flex';
  }

  return { open };
})();
window.KcHelp = KcHelp;
