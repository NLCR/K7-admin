/**
 * assets/js/assign-panel.js
 * Ikony „Zařadit“ ve spodní liště (licence, sbírka, úvodní stránka,
 * kurátorský seznam): každá otevře nad sebou box s výběrem a nastavením
 * pro označené dokumenty.
 */

var AssignPanel = (() => {
  let _kind = null;
  let _btn = null;
  const panel = () => document.getElementById('abAssign');

  function _sync() {
    const n = State.selCount();
    document.getElementById('abAssignCount').textContent = n ? `(${n})` : '';
    document.getElementById('abAssignEmpty').hidden = n > 0;
    panel().classList.toggle('ab-assign-none', n === 0);
  }

  function _place() {
    // Above the icon, kept inside the window.
    const r = _btn.getBoundingClientRect();
    const p = panel();
    const w = p.offsetWidth;
    p.style.left = `${Math.max(12, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 12))}px`;
  }

  function open(kind, btn) {
    const p = panel();
    _kind = kind;
    _btn = btn || document.querySelector(`[data-assign="${kind}"]`);
    p.querySelectorAll('[data-card]').forEach(c => { c.hidden = c.dataset.card !== kind; });
    const card = p.querySelector(`[data-card="${kind}"]`);
    document.getElementById('abAssignTitle').textContent = `${card.querySelector('.ab-card-ico').textContent} ${card.dataset.title}`;
    document.querySelectorAll('[data-assign]').forEach(b => b.setAttribute('aria-expanded', String(b === _btn)));
    p.hidden = false;
    _sync();
    _place();
    if (kind === 'home') window.HomeList?.refreshSelect();
    card.querySelector('select')?.focus();
  }

  function close() {
    panel().hidden = true;
    document.querySelectorAll('[data-assign]').forEach(b => b.setAttribute('aria-expanded', 'false'));
    _kind = null;
  }

  function toggle(kind, btn) { (!panel().hidden && _kind === kind) ? close() : open(kind, btn); }

  /** Jump to the page that manages the chosen kind of list. */
  function go(tab, configTab) {
    close();
    switchTab(tab);
    if (configTab) Config.load(configTab);
  }

  document.addEventListener('mousedown', e => {
    const p = panel();
    if (!p || p.hidden) return;
    // Its own icons toggle it; dialogs opened from it (confirm, prompt) must not close it.
    if (p.contains(e.target) || e.target.closest('[data-assign], .confirm-bg, .modal-bg')) return;
    close();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !panel()?.hidden && !document.querySelector('.confirm-bg.open, .modal-bg.open')) {
      const b = _btn; close(); b?.focus();
    }
  });
  window.addEventListener('resize', () => { if (!panel()?.hidden) _place(); });
  State.on('selection', () => { if (!panel()?.hidden) _sync(); });

  return { open, close, toggle, go };
})();
window.AssignPanel = AssignPanel;
