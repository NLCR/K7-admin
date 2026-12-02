/**
 * assets/js/ui.js
 * UI helpers: toast, confirm, modals, tabs, badges, icons
 */

const UI = (() => {
  // ── TOAST ─────────────────────────────────────────────────────────────────
  function toast(msg, type = 'info', dur = 4500) {
    const icons = { success: '✓', error: '⚠', info: 'ℹ', warn: '⚡' };
    const el = document.createElement('div');
    el.className = `toast t-${type}`;
    el.innerHTML = `<span class="t-ico">${icons[type] || 'ℹ'}</span><span>${esc(msg)}</span>`;
    document.getElementById('toastWrap').appendChild(el);
    setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateX(40px)'; setTimeout(() => el.remove(), 300); }, dur);
  }

  // ── CONFIRM ───────────────────────────────────────────────────────────────
  let _confirmCb = null;
  function confirm(title, text, cb, dangerLabel = 'Potvrdit') {
    document.getElementById('confirmTtl').textContent  = title;
    document.getElementById('confirmTxt').textContent  = text;
    document.getElementById('confirmOk').textContent   = dangerLabel;
    _confirmCb = cb;
    document.getElementById('confirmBg').classList.add('open');
  }
  function _confirmOk() {
    document.getElementById('confirmBg').classList.remove('open');
    if (_confirmCb) { _confirmCb(); _confirmCb = null; }
  }
  function _confirmCancel() {
    document.getElementById('confirmBg').classList.remove('open');
    _confirmCb = null;
  }

  // ── TABS ──────────────────────────────────────────────────────────────────
  function switchTab(name) {
    if (window.Permissions && !Permissions.canTab(name)) return Permissions.deny();
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === `panel-${name}`));
  }

  // ── MODAL ─────────────────────────────────────────────────────────────────
  function openModal(id)  { document.getElementById(id)?.classList.add('open'); }
  function closeModal(id) { document.getElementById(id)?.classList.remove('open'); }

  // ── LICENCE BADGES ────────────────────────────────────────────────────────
  function licenseBadges(licenses) {
    // Rozděl případné hodnoty s čárkou (např. "dnnto,onsite") na samostatné badge
    const raw = [].concat(licenses).filter(Boolean);
    const arr = [];
    raw.forEach(l => l.split(',').forEach(x => { const t = x.trim(); if (t) arr.push(t); }));
    if (!arr.length) return '<span class="badge b-none">–</span>';
    return arr.map(l => {
      const ll = l.toLowerCase();
      let cls = 'b-none';
      if (ll === 'public')  cls = 'b-pub';
      else if (ll === 'dnnto' || ll === 'dnnt') cls = 'b-dnnto';
      else if (ll === 'onsite')                 cls = 'b-onsite';
      return `<span class="badge ${cls}">${esc(l)}</span>`;
    }).join(' ');
  }

  // ── MODEL ICON ────────────────────────────────────────────────────────────
  const MODEL_ICONS = {
    monograph:      { ico: '📘', color: '#60a5fa', label: 'Monografie' },
    periodical:     { ico: '📰', color: '#f4be30', label: 'Periodikum' },
    map:            { ico: '🗺️', color: '#4cd98a', label: 'Mapa' },
    graphic:        { ico: '🖼️', color: '#a78bfa', label: 'Grafika' },
    sheetmusic:     { ico: '🎵', color: '#fb923c', label: 'Noty' },
    archive:        { ico: '📦', color: '#7888a8', label: 'Archiv' },
    manuscript:     { ico: '📜', color: '#f4be30', label: 'Rukopis' },
    collection:     { ico: '🗂️', color: '#22d3c8', label: 'Sbírka' },
    soundrecording: { ico: '🎧', color: '#f06080', label: 'Zvukový záznam' },
    monographunit:  { ico: '📗', color: '#60a5fa', label: 'Monografie (díl)' },
    periodicalvolume:{ ico:'📅', color: '#f4be30', label: 'Ročník' },
    periodicalitem: { ico: '📋', color: '#fb923c', label: 'Číslo' },
    page:           { ico: '📄', color: '#7888a8', label: 'Strana' },
    supplement:     { ico: '📎', color: '#7888a8', label: 'Příloha' },
  };

  function modelIcon(model) {
    const m = MODEL_ICONS[model] || { ico: '📄', color: '#7888a8', label: model || '?' };
    return `<span class="model-ico" title="${esc(m.label)}" style="font-size:1.15rem">${m.ico}</span>`;
  }

  function modelLabel(model) {
    return MODEL_ICONS[model]?.label || model || '–';
  }

  // ── LOADER ────────────────────────────────────────────────────────────────
  function showLoader(id) { document.getElementById(id)?.classList.add('show'); }
  function hideLoader(id) { document.getElementById(id)?.classList.remove('show'); }

  // ── UTILS ─────────────────────────────────────────────────────────────────
  function esc(s) {
    return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function truncate(s, n) {
    s = String(s ?? '');
    return s.length > n ? s.slice(0, n) + '…' : s;
  }

  function fmtDate(iso) { return iso ? String(iso).slice(0, 10) : '–'; }

  function fmtNum(n) {
    const num = Number(n);
    return isNaN(num) ? '–' : num.toLocaleString('cs');
  }

  // ── CLIPBOARD (s fallbackem) ───────────────────────────────────────────────
  async function copyText(text, label) {
    const msg = label || `Zkopírováno`;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        // Fallback pro http nebo starší browsery
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0';
        document.body.appendChild(ta);
        ta.focus(); ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      toast(msg, 'success');
    } catch (e) {
      toast('Kopírování selhalo: ' + e.message, 'error');
    }
  }

  // ── LICENCE SELECT ────────────────────────────────────────────────────────
  const FALLBACK_LICENSES = ['public','dnnto','dnnt','onsite'];

  function populateLicenseSelect(selectId, licenses, addEmpty = false) {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    sel.innerHTML = '';
    if (addEmpty) {
      sel.add(new Option('(vše)', ''));
      sel.add(new Option('Bez licence', '__none__'));
    }

    // Normalizuj na pole stringů
    let items = [];
    if (Array.isArray(licenses) && licenses.length) {
      items = licenses.map(l => (typeof l === 'string' ? l : (l.name || l.id || l.label || String(l))));
    } else {
      items = FALLBACK_LICENSES;
    }

    // Přidej chybějící klíčové hodnoty
    FALLBACK_LICENSES.forEach(v => { if (!items.includes(v)) items.push(v); });

    items.filter(Boolean).forEach(v => sel.add(new Option(v, v)));
  }

  // ── INIT ──────────────────────────────────────────────────────────────────
  function init() {
    _applyTheme();
    document.getElementById('confirmOk')?.addEventListener('click', _confirmOk);
    document.getElementById('confirmCancel')?.addEventListener('click', _confirmCancel);
    document.querySelectorAll('.confirm-bg').forEach(el =>
      el.addEventListener('click', e => { if (e.target === el) _confirmCancel(); })
    );
    document.querySelectorAll('.modal-bg').forEach(el =>
      el.addEventListener('click', e => { if (e.target === el) closeModal(el.id); })
    );
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-bg.open').forEach(el => el.classList.remove('open'));
        _confirmCancel();
      }
    });
  }

  function toggleTheme() {
    const isLight = document.documentElement.classList.toggle('light');
    try { localStorage.setItem('k7theme', isLight ? 'light' : 'dark'); } catch {}
    const btn = document.getElementById('themeToggle');
    if (btn) btn.textContent = isLight ? '☀️' : '🌙';
  }

  function _applyTheme() {
    try {
      const t = localStorage.getItem('k7theme');
      if (t === 'light') {
        document.documentElement.classList.add('light');
        const btn = document.getElementById('themeToggle');
        if (btn) btn.textContent = '☀️';
      }
    } catch {}
  }

  return {      toast, confirm, switchTab, openModal, closeModal,
    licenseBadges, modelIcon, modelLabel,
    showLoader, hideLoader, esc, truncate, fmtDate, fmtNum,
    copyText, populateLicenseSelect, init, toggleTheme,
    FALLBACK_LICENSES,
  };
})();
window.UI = UI;
