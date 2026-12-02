/**
 * assets/js/cfg-core.js
 * Konfigurace klienta Kramerius — jádro:
 *   CfgApi  — UI config API Krameria (/ui-config: general, licenses, curator-lists, resources)
 *   CfgUtil — cesty v JSONu, jazyky, escapování
 *   CfgForm — vykreslení formulářových polí navázaných na koncept (draft) konfigurace
 *
 * Konfigurace se ukládají přesně v tvaru, který čte klient (config-main.json,
 * config-licenses.json, config-homepage.json). HTML stránky a obrázky jsou
 * „resources“ v Krameriu; v konfiguraci je na ně absolutní URL veřejného API.
 */

var CfgApi = (() => {
  const ADMIN = '/search/api/admin/v7.0/ui-config';
  const CLIENT_RES = '/search/api/client/v7.0/ui-config/resources/';

  function _adminBase()  { return (window.K7Config.adminApiBase || window.K7Config.apiBase || '').replace(/\/$/, ''); }
  function _searchBase() { return (window.K7Config.searchApiBase || window.K7Config.apiBase || '').replace(/\/$/, ''); }

  /** Byte-exact call through auth-proxy.php (action api_raw). */
  async function _raw(method, path, { body, bodyB64, contentType } = {}) {
    const proxyUrl = window.location.pathname.replace(/[^/]*$/, '') + 'auth-proxy.php';
    const payload = { action: 'api_raw', method, path, apiBase: _adminBase(), token: Instances.isLoginInstance() ? (Auth.getToken() || '') : '' };
    if (bodyB64 !== undefined) { payload.bodyB64 = bodyB64; payload.contentType = contentType; }
    else if (body !== undefined) { payload.body = body; payload.contentType = contentType || 'application/json'; }
    const res = await fetch(proxyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return res;
  }

  async function _error(res) {
    let detail = '';
    try { detail = (await res.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240); } catch { /* ignore */ }
    if (res.status === 401 || res.status === 403) return new Error(`Nemáte oprávnění (HTTP ${res.status}). Přihlaste se jako administrátor.`);
    // Kramerius answers errors as {"message": "..."}.
    try { const m = JSON.parse(detail).message; if (m) return new Error(m); } catch { /* not JSON */ }
    return new Error(`HTTP ${res.status}${detail ? ': ' + detail : ''}`);
  }

  /** One of 'general' | 'licenses' | 'curator-lists'. Returns null when the config is not set yet. */
  async function getConfig(section) {
    const res = await _raw('GET', `${ADMIN}/${section}`);
    if (res.status === 404) return null;
    if (!res.ok) throw await _error(res);
    const text = await res.text();
    if (!text.trim()) return null;
    return JSON.parse(text);
  }

  async function saveConfig(section, data) {
    const res = await _raw('POST', `${ADMIN}/${section}`, { body: JSON.stringify(data, null, 2) });
    if (!res.ok) throw await _error(res);
  }

  async function listResources() {
    const res = await _raw('GET', `${ADMIN}/resources`);
    if (res.status === 404) return [];
    if (!res.ok) throw await _error(res);
    const data = JSON.parse((await res.text()) || '[]');
    return Array.isArray(data) ? data : [];
  }

  async function getResourceText(key) {
    const res = await _raw('GET', `${ADMIN}/resources/${encodeKey(key)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw await _error(res);
    const buf = await res.arrayBuffer();
    return new TextDecoder('utf-8').decode(buf);
  }

  async function putResourceText(key, text, contentType) {
    const bytes = new TextEncoder().encode(text);
    return putResourceBytes(key, bytes, contentType);
  }

  async function putResourceBytes(key, bytes, contentType) {
    const res = await _raw('PUT', `${ADMIN}/resources/${encodeKey(key)}`, {
      bodyB64: _toBase64(bytes),
      contentType: contentType || CfgUtil.contentTypeFor(key),
    });
    if (!res.ok) throw await _error(res);
  }

  async function deleteResource(key) {
    const res = await _raw('DELETE', `${ADMIN}/resources/${encodeKey(key)}`);
    if (!res.ok && res.status !== 404) throw await _error(res);
  }

  function encodeKey(key) { return String(key).split('/').map(encodeURIComponent).join('/'); }

  /** Public URL of a resource, as the client fetches it. */
  function resourceUrl(key) { return `${_searchBase()}${CLIENT_RES}${encodeKey(key)}`; }

  /** Resource key of a resource URL (any instance host), or null. */
  function keyFromUrl(url) {
    if (!url || typeof url !== 'string') return null;
    const m = url.match(/\/api\/client\/v7\.0\/ui-config\/resources\/([^?#]+)/);
    if (m) return decodeURIComponent(m[1]);
    // Relative keys as Kramerius stores them for its own reference patterns.
    if (!/^[a-z]+:|^\/|^local-config\//i.test(url) && /\.(html?|png|jpe?g|svg|gif|webp|ico)$/i.test(url)) return url;
    return null;
  }

  /** JSON call to the admin API (licences, rights, roles) through the byte-exact proxy. */
  async function json(method, path, body) {
    const res = await _raw(method, path, body === undefined ? {} : { body: JSON.stringify(body) });
    if (!res.ok) throw await _error(res);
    const text = await res.text();
    if (!text.trim()) return null;
    try { return JSON.parse(text); } catch { return text; }
  }

  /** Binary/multipart upload to the admin API (e.g. a collection thumbnail). */
  async function upload(path, bytes, contentType) {
    const res = await _raw('POST', path, { bodyB64: _toBase64(bytes), contentType });
    if (!res.ok) throw await _error(res);
    const text = await res.text();
    try { return text ? JSON.parse(text) : null; } catch { return text; }
  }

  /** Public (client) API thumbnail of a document. */
  function thumbUrl(pid) {
    return `${_searchBase()}/search/api/client/v7.0/items/${encodeURIComponent(pid)}/image/thumb`;
  }

  function _toBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    return btoa(bin);
  }

  return { getConfig, saveConfig, listResources, getResourceText, putResourceText, putResourceBytes,
           deleteResource, resourceUrl, keyFromUrl, thumbUrl, json, upload };
})();
window.CfgApi = CfgApi;


var CfgUtil = (() => {
  const LANGS = [
    ['cs', 'Čeština'], ['en', 'English'], ['sk', 'Slovenčina'], ['de', 'Deutsch'], ['pl', 'Polski'],
    ['hu', 'Magyar'], ['et', 'Eesti'], ['lt', 'Lietuvių'], ['pt', 'Português'], ['sl', 'Slovenščina'],
    ['sv', 'Svenska'], ['zh-CN', '中文 (简体)'], ['zh-TW', '中文 (繁體)'],
  ];

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function clone(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }

  /** 'a.b.0.c' → ['a','b',0,'c'] */
  function parsePath(path) {
    return String(path).split('.').filter(s => s !== '').map(s => (/^\d+$/.test(s) ? +s : s));
  }

  function get(obj, path) {
    let cur = obj;
    for (const k of parsePath(path)) {
      if (cur == null) return undefined;
      cur = cur[k];
    }
    return cur;
  }

  /** Sets a value, creating objects on the way. `undefined` deletes the key and prunes empty parents. */
  function set(obj, path, value) {
    const keys = parsePath(path);
    const chain = [obj];
    let cur = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      const k = keys[i];
      if (cur[k] == null || typeof cur[k] !== 'object') {
        if (value === undefined) return;
        cur[k] = typeof keys[i + 1] === 'number' ? [] : {};
      }
      cur = cur[k];
      chain.push(cur);
    }
    const last = keys[keys.length - 1];
    if (value === undefined) {
      if (Array.isArray(cur)) cur.splice(last, 1); else delete cur[last];
      // Prune objects left empty by the delete (never arrays: their length is meaningful).
      for (let i = chain.length - 1; i > 0; i--) {
        const node = chain[i];
        if (!Array.isArray(node) && Object.keys(node).length === 0) {
          const parent = chain[i - 1];
          if (Array.isArray(parent)) break;
          delete parent[keys[i - 1]];
        } else break;
      }
    } else {
      cur[last] = value;
    }
  }

  function langs() { return LANGS; }
  function langName(code) { return (LANGS.find(l => l[0] === code) || [code, code])[1]; }

  // The client's main languages, offered while the config does not list its own.
  const DEFAULT_LANGS = ['cs', 'en', 'sk', 'de', 'pl'];

  /** Languages the editors offer: the client's supported languages (or its main ones). */
  function editLangs() {
    const supported = CfgState.draft('general')?.i18n?.supportedLanguages;
    return Array.isArray(supported) && supported.length ? supported.slice() : DEFAULT_LANGS.slice();
  }

  /** Localized value → text in the preferred language (for labels in lists). */
  function label(value, fallback = '') {
    if (!value) return fallback;
    if (typeof value === 'string') return value;
    return value.cs || value.en || Object.values(value).find(Boolean) || fallback;
  }

  function contentTypeFor(name) {
    const ext = String(name).split('.').pop().toLowerCase();
    return ({
      html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8',
      png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
      svg: 'image/svg+xml', ico: 'image/x-icon', pdf: 'application/pdf', json: 'application/json',
      txt: 'text/plain; charset=utf-8',
    })[ext] || 'application/octet-stream';
  }

  /** Safe resource key: letters, digits, - _ . / only. */
  function slugKey(s) {
    return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9._/-]+/g, '-').replace(/-+/g, '-').replace(/^[-/]+|[-/]+$/g, '').toLowerCase();
  }

  function libCode() {
    return CfgState.draft('general')?.app?.code || window.Instances?.getCurrent?.()?.code || 'kramerius';
  }

  function cleanPid(pid) {
    const s = String(pid || '').trim();
    if (!s) return '';
    return s.startsWith('uuid:') ? s : 'uuid:' + s.replace(/^uuid:/i, '');
  }

  return { esc, clone, get, set, parsePath, langs, langName, editLangs, label, contentTypeFor, slugKey, libCode, cleanPid };
})();
window.CfgUtil = CfgUtil;


/**
 * Drafts of the three configs, their saved snapshots and the dirty state.
 */
var CfgState = (() => {
  const SECTIONS = ['general', 'licenses', 'curator-lists'];
  const _saved = {};
  const _draft = {};
  const _listeners = [];
  const _instance = {};   // admin API base each draft was loaded from

  function setLoaded(section, data) {
    _instance[section] = window.K7Config.adminApiBase;
    _saved[section] = JSON.stringify(data ?? {});
    _draft[section] = CfgUtil.clone(data ?? {});
    _emit();
  }
  function draft(section) { return _draft[section]; }
  function replaceDraft(section, data) { _draft[section] = data; changed(); }
  /** Loaded, and from the instance currently selected in the header. */
  function isLoaded(section) { return section in _draft && _instance[section] === window.K7Config.adminApiBase; }
  function isDirty(section) { return isLoaded(section) && JSON.stringify(_draft[section]) !== _saved[section]; }
  function dirtySections() { return SECTIONS.filter(isDirty); }
  function revert(section) { _draft[section] = JSON.parse(_saved[section] || '{}'); _emit(); }
  function markSaved(section) { _saved[section] = JSON.stringify(_draft[section]); _emit(); }
  function changed() { _emit(); }
  function onChange(fn) { _listeners.push(fn); }
  function _emit() { _listeners.forEach(fn => { try { fn(); } catch (e) { console.error(e); } }); }

  return { SECTIONS, setLoaded, draft, replaceDraft, isLoaded, isDirty, dirtySections, revert, markSaved, changed, onChange };
})();
window.CfgState = CfgState;


/**
 * Form fields bound to a draft: every input carries data-cfg="<section>|<path>"
 * and data-kind; one delegated listener writes the value back into the draft.
 */
var CfgForm = (() => {
  const esc = CfgUtil.esc;
  let _uid = 0;
  const uid = () => 'cf' + (++_uid);

  function _bind(section, path) { return `data-cfg="${esc(section + '|' + path)}"`; }

  function _wrap(label, help, inner, { wide = false, extraClass = '' } = {}) {
    return `<div class="cf-field ${wide ? 'cf-wide' : ''} ${extraClass}">
      ${label ? `<label class="cf-label">${label}</label>` : ''}
      ${inner}
      ${help ? `<div class="cf-help">${help}</div>` : ''}
    </div>`;
  }

  /** Plain text / URL / e-mail. Empty value removes the key unless `required`. */
  function text(section, path, label, { help = '', placeholder = '', type = 'text', required = false, mono = false, wide = false } = {}) {
    const v = CfgUtil.get(CfgState.draft(section), path);
    return _wrap(label + (required ? ' <span class="cf-req">*</span>' : ''), help,
      `<input type="${type}" class="input cf-input ${mono ? 'cf-mono' : ''}" ${_bind(section, path)}
        data-kind="text" ${required ? 'data-required="1"' : ''} value="${esc(v ?? '')}" placeholder="${esc(placeholder)}">`,
      { wide });
  }

  function number(section, path, label, { help = '', placeholder = '', min, max, step } = {}) {
    const v = CfgUtil.get(CfgState.draft(section), path);
    return _wrap(label, help,
      `<input type="number" class="input cf-input cf-num" ${_bind(section, path)} data-kind="number"
        value="${v ?? ''}" placeholder="${esc(placeholder)}"
        ${min !== undefined ? `min="${min}"` : ''} ${max !== undefined ? `max="${max}"` : ''} ${step !== undefined ? `step="${step}"` : ''}>`);
  }

  /** On/off switch. `dflt` is what the client assumes when the key is missing. */
  function bool(section, path, label, { help = '', dflt = false } = {}) {
    const v = CfgUtil.get(CfgState.draft(section), path);
    const on = v === undefined ? dflt : !!v;
    return `<label class="cf-switch-row" title="${esc(help)}">
      <span class="cf-switch-text"><span class="cf-switch-label">${label}</span>${help ? `<span class="cf-help">${help}</span>` : ''}</span>
      <input type="checkbox" class="cf-switch" ${_bind(section, path)} data-kind="bool" ${on ? 'checked' : ''}>
    </label>`;
  }

  /** Three states for overrides: inherit (key missing) / yes / no. */
  function tri(section, path, label, { inheritLabel = 'Výchozí' } = {}) {
    const v = CfgUtil.get(CfgState.draft(section), path);
    const cur = v === undefined ? '' : (v ? 'true' : 'false');
    const opt = (val, txt) => `<button type="button" class="cf-tri-btn ${cur === val ? 'on' : ''}" data-val="${val}">${txt}</button>`;
    return `<div class="cf-tri" ${_bind(section, path)} data-kind="tri">
      <span class="cf-tri-label">${label}</span>
      <span class="cf-tri-grp">${opt('', inheritLabel)}${opt('true', 'Ano')}${opt('false', 'Ne')}</span>
    </div>`;
  }

  function select(section, path, label, options, { help = '', allowEmpty = true, emptyLabel = '— nenastaveno —', rerender = false } = {}) {
    const v = CfgUtil.get(CfgState.draft(section), path);
    const opts = options.map(([val, txt]) => `<option value="${esc(val)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(txt)}</option>`).join('');
    return _wrap(label, help,
      `<select class="input cf-input" ${_bind(section, path)} data-kind="select" ${rerender ? 'data-rerender="1"' : ''}>
        ${allowEmpty ? `<option value="">${esc(emptyLabel)}</option>` : ''}${opts}
      </select>`);
  }

  /** Several values from a fixed list (array of strings), order follows the list. */
  function multi(section, path, label, options, { help = '', allowCustom = false } = {}) {
    const v = CfgUtil.get(CfgState.draft(section), path);
    const cur = Array.isArray(v) ? v : [];
    const known = options.map(o => o[0]);
    const extra = cur.filter(x => !known.includes(x)).map(x => [x, x]);
    const chips = [...options, ...extra].map(([val, txt]) =>
      `<label class="cf-chip ${cur.includes(val) ? 'on' : ''}"><input type="checkbox" value="${esc(val)}" ${cur.includes(val) ? 'checked' : ''}>${esc(txt)}</label>`).join('');
    return _wrap(label, help,
      `<div class="cf-chips" ${_bind(section, path)} data-kind="multi">${chips}
        ${allowCustom ? `<input type="text" class="input cf-chip-add" placeholder="+ vlastní hodnota, Enter">` : ''}
      </div>`, { wide: true });
  }

  /** Array of strings edited one per line. */
  function lines(section, path, label, { help = '', placeholder = '', rows = 4 } = {}) {
    const v = CfgUtil.get(CfgState.draft(section), path);
    return _wrap(label, help,
      `<textarea class="input cf-input cf-mono" rows="${rows}" ${_bind(section, path)} data-kind="lines"
        placeholder="${esc(placeholder)}">${esc((Array.isArray(v) ? v : []).join('\n'))}</textarea>`, { wide: true });
  }

  /** Localized text: one input per language, switched by language tabs. */
  function langtext(section, path, label, { help = '', multiline = false, required = false, rows = 3, wide = true } = {}) {
    const v = CfgUtil.get(CfgState.draft(section), path);
    const obj = typeof v === 'string' ? { cs: v } : (v || {});
    const langs = CfgUtil.editLangs();
    Object.keys(obj).forEach(l => { if (!langs.includes(l)) langs.push(l); });
    const id = uid();
    const tabs = langs.map((l, i) =>
      `<button type="button" class="cf-lang ${i === 0 ? 'on' : ''} ${obj[l] ? 'filled' : ''}" data-lang-tab="${l}" title="${esc(CfgUtil.langName(l))}">${l}</button>`).join('');
    const inputs = langs.map((l, i) => {
      const attrs = `class="input cf-input" ${_bind(section, path + '.' + l)} data-kind="text" data-lang="${l}"
        placeholder="${esc(CfgUtil.langName(l))}" ${i === 0 ? '' : 'hidden'}`;
      return multiline
        ? `<textarea rows="${rows}" ${attrs}>${esc(obj[l] ?? '')}</textarea>`
        : `<input type="text" ${attrs} value="${esc(obj[l] ?? '')}">`;
    }).join('');
    return _wrap(label + (required ? ' <span class="cf-req">*</span>' : ''), help,
      `<div class="cf-langtext" id="${id}"><div class="cf-langs">${tabs}</div>${inputs}</div>`, { wide });
  }

  /** Image URL with upload and preview. */
  function image(section, path, label, { help = '', folder = 'img' } = {}) {
    const v = CfgUtil.get(CfgState.draft(section), path) || '';
    return _wrap(label, help,
      `<div class="cf-image">
        <img class="cf-image-prev" src="${esc(_previewUrl(v))}" alt="" ${v ? '' : 'hidden'}>
        <input type="text" class="input cf-input cf-mono" ${_bind(section, path)} data-kind="text" value="${esc(v)}" placeholder="URL obrázku">
        <button type="button" class="btn btn-ghost btn-sm" data-upload-image="${esc(section + '|' + path)}" data-folder="${esc(folder)}">⬆ Nahrát</button>
      </div>`, { wide: true });
  }

  /** Localized HTML page(s) stored as Kramerius resources; edited in the WYSIWYG editor. */
  function htmlPage(section, path, label, { help = '', keyBase = 'pages/page', multi = false } = {}) {
    const v = CfgUtil.get(CfgState.draft(section), path);
    const obj = v && typeof v === 'object' ? v : {};
    const langs = CfgUtil.editLangs();
    Object.keys(obj).forEach(l => { if (!langs.includes(l)) langs.push(l); });
    const rows = langs.map(l => {
      const val = obj[l];
      const urls = Array.isArray(val) ? val : (val ? [val] : []);
      const parts = urls.map((u, i) => {
        const p = Array.isArray(val) ? `${path}.${l}.${i}` : `${path}.${l}`;
        return `<div class="cf-page-part">${_pageRef(section, p, u, keyBase, l)}</div>`;
      }).join('');
      const addPath = urls.length && multi ? `${path}.${l}` : `${path}.${l}`;
      const addBtn = (!urls.length || multi)
        ? `<button type="button" class="btn btn-ghost btn-sm" data-page-new="${esc(section + '|' + addPath)}" data-key-base="${esc(keyBase)}" data-lang="${l}" data-append="${urls.length && multi ? '1' : ''}">
             ＋ ${urls.length ? 'Další část' : 'Vytvořit stránku'}</button>`
        : '';
      return `<div class="cf-page-row"><span class="cf-page-lang" title="${esc(CfgUtil.langName(l))}">${l}</span>
        <div class="cf-page-parts">${parts}${addBtn}</div></div>`;
    }).join('');
    // Any other language of the client can get its own page too.
    const more = CfgUtil.langs().filter(([l]) => !langs.includes(l));
    const add = more.length ? `<select class="input cf-page-more" data-page-lang-add="${esc(section + '|' + path)}" data-key-base="${esc(keyBase)}">
        <option value="">＋ Další jazyk…</option>${more.map(([l, n]) => `<option value="${l}">${esc(n)} (${l})</option>`).join('')}
      </select>` : '';
    return _wrap(label, help, `<div class="cf-pages">${rows}${add}</div>`, { wide: true });
  }

  function _pageRef(section, path, url, keyBase, lang) {
    const key = CfgApi.keyFromUrl(url);
    const local = /^\/?local-config\//.test(url || '');
    const name = key || url;
    return `<span class="cf-page-name ${local ? 'cf-warn' : ''}" title="${esc(url)}">${local ? '⚠ ' : '📄 '}${esc(name)}</span>
      ${key ? `<button type="button" class="btn btn-primary btn-sm" data-page-edit="${esc(section + '|' + path)}">✏️ Upravit</button>` : ''}
      ${local ? `<span class="cf-help">Soubor je jen v lokální konfiguraci klienta — naimportujte ho (záložka Import).</span>` : ''}
      <a class="btn btn-ghost btn-sm" href="${esc(_previewUrl(url))}" target="_blank" rel="noopener" title="Zobrazit">👁</a>
      <button type="button" class="btn btn-ghost btn-sm" data-page-unlink="${esc(section + '|' + path)}" title="Odebrat z konfigurace (soubor zůstane)">✕</button>`;
  }

  function _previewUrl(url) {
    if (!url) return '';
    if (/^[a-z]+:/i.test(url)) return url;
    const key = CfgApi.keyFromUrl(url);
    if (key) return CfgApi.resourceUrl(key);
    const base = (window.K7Config.publicBase || '').replace(/\/$/, '');
    return base + (url.startsWith('/') ? url : '/' + url);
  }

  /** Raw JSON of any sub-tree, for keys the forms do not cover. */
  function json(section, path, label, { help = '', rows = 8 } = {}) {
    const v = path ? CfgUtil.get(CfgState.draft(section), path) : CfgState.draft(section);
    return _wrap(label, help,
      `<textarea class="input cf-input cf-mono cf-json" rows="${rows}" ${_bind(section, path)} data-kind="json">${esc(v === undefined ? '' : JSON.stringify(v, null, 2))}</textarea>
       <div class="cf-json-err" hidden></div>`, { wide: true });
  }

  function group(title, inner, { icon = '', desc = '', open = true, id = '' } = {}) {
    return `<details class="cf-group" ${open ? 'open' : ''} ${id ? `id="${id}"` : ''}>
      <summary class="cf-group-sum"><span>${icon} ${title}</span>${desc ? `<span class="cf-group-desc">${desc}</span>` : ''}</summary>
      <div class="cf-group-body">${inner}</div>
    </details>`;
  }

  function grid(...fields) { return `<div class="cf-grid">${fields.join('')}</div>`; }

  // ── Binding ──────────────────────────────────────────────────────────────
  function _readValue(el) {
    const kind = el.dataset.kind;
    if (kind === 'bool') return el.checked;
    if (kind === 'number') return el.value === '' ? undefined : Number(el.value);
    if (kind === 'lines') { const arr = el.value.split('\n').map(s => s.trim()).filter(Boolean); return arr.length ? arr : undefined; }
    if (kind === 'select') return el.value === '' ? undefined : el.value;
    if (kind === 'text') {
      const val = el.value;
      if (val.trim() === '') return el.dataset.required ? '' : undefined;
      return val;
    }
    return el.value;
  }

  function _apply(el) {
    const [section, path] = el.dataset.cfg.split('|');
    const draft = CfgState.draft(section);
    if (!draft) return;
    if (el.dataset.kind === 'json') {
      const err = el.parentElement.querySelector('.cf-json-err');
      const txt = el.value.trim();
      try {
        const val = txt === '' ? undefined : JSON.parse(txt);
        if (!path) {
          if (val === undefined || typeof val !== 'object') throw new Error('Konfigurace musí být JSON objekt');
          CfgState.replaceDraft(section, val);
        } else {
          CfgUtil.set(draft, path, val);
          CfgState.changed();
        }
        err.hidden = true; el.classList.remove('cf-invalid');
      } catch (e) {
        err.textContent = 'Neplatný JSON: ' + e.message; err.hidden = false; el.classList.add('cf-invalid');
      }
      return;
    }
    CfgUtil.set(draft, path, _readValue(el));
    if (el.dataset.lang) {
      const tab = el.closest('.cf-langtext')?.querySelector(`[data-lang-tab="${el.dataset.lang}"]`);
      tab?.classList.toggle('filled', !!el.value.trim());
    }
    if (el.closest('.cf-image')) {
      const img = el.closest('.cf-image').querySelector('.cf-image-prev');
      img.src = _previewUrl(el.value.trim()); img.hidden = !el.value.trim();
    }
    CfgState.changed();
  }

  /** Attach the delegated listeners to a container (once). */
  function attach(root) {
    if (root.dataset.cfBound) return;
    root.dataset.cfBound = '1';

    root.addEventListener('input', e => {
      const el = e.target.closest('[data-cfg]');
      if (!el || ['multi', 'tri'].includes(el.dataset.kind)) return;
      if (el.dataset.kind === 'json') return; // applied on change (blur)
      _apply(el);
    });
    root.addEventListener('change', e => {
      const el = e.target.closest('[data-cfg]');
      if (!el) {
        const more = e.target.closest('[data-page-lang-add]');
        if (more && more.value) {
          const [section, path] = more.dataset.pageLangAdd.split('|');
          CfgEditor.createPageInto({ dataset: { pageNew: `${section}|${path}.${more.value}`, keyBase: more.dataset.keyBase, lang: more.value } });
        }
        return;
      }
      if (el.dataset.kind === 'multi') return _applyMulti(el);
      if (el.dataset.kind === 'json' || el.dataset.kind === 'bool' || el.dataset.kind === 'select') _apply(el);
      if (el.dataset.rerender) Config.rerender();
    });
    root.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.classList.contains('cf-chip-add')) {
        e.preventDefault();
        const val = e.target.value.trim();
        if (!val) return;
        const wrap = e.target.closest('[data-kind="multi"]');
        const chip = document.createElement('label');
        chip.className = 'cf-chip on';
        chip.innerHTML = `<input type="checkbox" value="${esc(val)}" checked>${esc(val)}`;
        wrap.insertBefore(chip, e.target);
        e.target.value = '';
        _applyMulti(wrap);
      }
    });
    root.addEventListener('click', e => {
      const tab = e.target.closest('[data-lang-tab]');
      if (tab) {
        const box = tab.closest('.cf-langtext');
        box.querySelectorAll('[data-lang-tab]').forEach(t => t.classList.toggle('on', t === tab));
        box.querySelectorAll('[data-lang]').forEach(i => { i.hidden = i.dataset.lang !== tab.dataset.langTab; });
        box.querySelector(`[data-lang="${tab.dataset.langTab}"]`)?.focus();
        return;
      }
      const tri = e.target.closest('.cf-tri-btn');
      if (tri) {
        const wrap = tri.closest('[data-kind="tri"]');
        wrap.querySelectorAll('.cf-tri-btn').forEach(b => b.classList.toggle('on', b === tri));
        const [section, path] = wrap.dataset.cfg.split('|');
        const val = tri.dataset.val === '' ? undefined : tri.dataset.val === 'true';
        CfgUtil.set(CfgState.draft(section), path, val);
        CfgState.changed();
        return;
      }
      const up = e.target.closest('[data-upload-image]');
      if (up) return CfgEditor.uploadImageInto(up);
      const edit = e.target.closest('[data-page-edit]');
      if (edit) {
        const [section, path] = edit.dataset.pageEdit.split('|');
        return CfgEditor.openPage(CfgUtil.get(CfgState.draft(section), path));
      }
      const create = e.target.closest('[data-page-new]');
      if (create) return CfgEditor.createPageInto(create);
      const unlink = e.target.closest('[data-page-unlink]');
      if (unlink) {
        const [section, path] = unlink.dataset.pageUnlink.split('|');
        CfgUtil.set(CfgState.draft(section), path, undefined);
        CfgState.changed();
        Config.rerender();
      }
    });
  }

  function _applyMulti(wrap) {
    wrap.querySelectorAll('.cf-chip').forEach(c => c.classList.toggle('on', c.querySelector('input').checked));
    const vals = [...wrap.querySelectorAll('.cf-chip input:checked')].map(i => i.value);
    const [section, path] = wrap.dataset.cfg.split('|');
    CfgUtil.set(CfgState.draft(section), path, vals);
    CfgState.changed();
    // The language tabs of every localized field follow the offered languages.
    if (section === 'general' && path === 'i18n.supportedLanguages') Config.rerender();
  }

  return { text, number, bool, tri, select, multi, lines, langtext, image, htmlPage, json, group, grid, attach, previewUrl: _previewUrl };
})();
window.CfgForm = CfgForm;
