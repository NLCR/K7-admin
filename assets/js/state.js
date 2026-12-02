/**
 * assets/js/state.js
 * Globální stav aplikace
 */

const State = (() => {
  let _s = {
    docs: [],
    selected: new Set(),
    total: 0,
    page: 0,
    loading: false,
    licenses: [],       // dostupné licence z API
    modalPid: null,
    analyzedPids: [],
    // filtry
    sort: 'created DESC',
    pageSize: 100,
    viewMode: 'main',   // main | volumes | issues | pages
  };

  const _listeners = {};

  function get(key) { return key ? _s[key] : { ..._s, selected: new Set(_s.selected) }; }

  function set(key, val) {
    if (typeof key === 'object') { Object.assign(_s, key); _emit('change', _s); }
    else { _s[key] = val; _emit(key, val); _emit('change', _s); }
  }

  function on(event, fn) {
    (_listeners[event] = _listeners[event] || []).push(fn);
  }
  function _emit(event, data) {
    (_listeners[event] || []).forEach(fn => fn(data));
  }

  // Selection helpers
  function toggleSelect(pid) {
    _s.selected.has(pid) ? _s.selected.delete(pid) : _s.selected.add(pid);
    _emit('selection', _s.selected);
  }
  function selectAll(pids)  { pids.forEach(p => _s.selected.add(p));    _emit('selection', _s.selected); }
  function selectNone()     { _s.selected.clear();                       _emit('selection', _s.selected); }
  function isSelected(pid)  { return _s.selected.has(pid); }
  function getSelected()    { return [..._s.selected]; }
  function selCount()       { return _s.selected.size; }

  return { get, set, on, toggleSelect, selectAll, selectNone, isSelected, getSelected, selCount };
})();
window.State = State;
