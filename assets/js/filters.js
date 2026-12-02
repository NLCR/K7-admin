/**
 * assets/js/filters.js
 * Sestavení filtrů pro Solr dotaz z UI hodnot
 */

const Filters = (() => {
  // Vrátí fq pole a q string pro aktuální stav UI
  function buildQuery() {
    const viewMode = State.get('viewMode');
    const fq = [];
    let q = '*:*';

    // ── Výchozí výluky dle viewMode ──────────────────────────────────────
    const VM_FQ = {
      main: [
        '-model:"page"',
        '-model:"periodicalitem"',
        '-model:"supplement"',
        '-model:"internalpart"',
        '-model:"periodicalvolume"',
      ],
      volumes: [ 'model:"periodicalvolume"' ],
      issues:  [ 'model:"periodicalitem"' ],
      pages:   [ 'model:"page"' ],
      all:     [],
    };

    // Při vyhledávání dle názvu v režimu ročníky/čísla — publishers.facet a title.search
    // jsou na nadřazeném záznamu (periodical), ne na ročnících/číslech.
    // Použijeme proto stejný fq jako funkční URL — vyloučíme nežádoucí, ale NEVYNUTÍME model.
    const titleVal = _v('filterTitle').trim().toLowerCase();
    const VM_FQ_SEARCH = {
      volumes: ['-model:"page"', '-model:"periodicalitem"', '-model:"supplement"', '-model:"internalpart"'],
      issues:  ['-model:"page"', '-model:"periodicalvolume"', '-model:"supplement"', '-model:"internalpart"'],
    };

    const activeFq = titleVal && VM_FQ_SEARCH[viewMode]
      ? VM_FQ_SEARCH[viewMode]
      : (VM_FQ[viewMode] || VM_FQ.main);

    activeFq.forEach(f => fq.push(f));
    // Vyloučit záznamy bez root.model (technické/systémové záznamy)
    fq.push('root.model:[* TO *]');

    // ── Typ ──────────────────────────────────────────────────────────────
    const type = _v('filterType');
    if (type && viewMode === 'main') fq.push(`model:"${type}"`);

    // ── Licence ──────────────────────────────────────────────────────────
    const lic = _v('filterLicense');
    if (lic === '__none__') fq.push('-licenses:[* TO *]');
    else if (lic) fq.push(`licenses:"${lic}"`);

    // Rok úmrtí autora — hledá vzor "-YYYY" v poli authors (formát "Příjmení, Jméno, 1850-1920")
    const deathYear = _v('filterDeathYear').trim();
    if (deathYear && /^\d{4}$/.test(deathYear)) {
      fq.push(`authors:*-${deathYear}`);
    }

    // Kurátorský seznam — filtr dle PID z lokální DB
    const curatedId = _v('filterCurated');
    if (curatedId) {
      const pids = State.get('curatedPids_' + curatedId) || [];
      if (pids.length) {
        // Solr IN dotaz
        const pidQ = pids.map(p => `"${p}"`).join(' OR ');
        fq.push(`pid:(${pidQ})`);
      } else {
        // Prázdný seznam → žádné výsledky
        fq.push('pid:"__no_results__"');
      }
    }

    // ── Rok ──────────────────────────────────────────────────────────────
    const yf = _v('filterYearFrom');
    const yt = _v('filterYearTo');
    if (yf || yt) fq.push(`date.str:[${yf || '*'} TO ${yt || '*'}]`);

    // ── Fulltextový dotaz ─────────────────────────────────────────────────
    const titleRaw = _v('filterTitle').trim();
    const title    = titleRaw.toLowerCase();
    const titleCap = titleRaw.charAt(0).toUpperCase() + titleRaw.slice(1);
    const author = _v('filterAuthor').trim();
    const uuid   = _v('filterUuid').trim().replace(/^uuid:/i, '');
    const parts  = [];
    if (titleRaw) {
      const tQ = [
        `title.search:*${title}*`,
        `titles.search:*${title}*`,
        `root.title:*${title}*`,
        `root.title:*${titleRaw}*`,
        titleCap !== title ? `root.title:*${titleCap}*` : null,
        `publishers.facet:*${title}*`,
        `publishers.facet:*${titleRaw}*`,
        titleCap !== title ? `publishers.facet:*${titleCap}*` : null,
      ].filter((v,i,a) => v && a.indexOf(v)===i).join(' OR ');
      parts.push(`(${tQ})`);
    }
    if (author) parts.push(`authors:*${author}*`);
    if (uuid)   parts.push(`pid:*${uuid}*`);
    if (parts.length) q = parts.join(' AND ');

    return { q, fq };
  }

  function _v(id) {
    return document.getElementById(id)?.value || '';
  }

  function getSort() {
    const raw = State.get('sortField') || 'created DESC';
    // Rozbal alias title_sort na obě pole
    if (raw.startsWith('title_sort')) {
      const dir = raw.endsWith('ASC') ? 'ASC' : 'DESC';
      return `root.title.sort ${dir},title.sort ${dir}`;
    }
    return raw;
  }
  function getPageSize() { return parseInt(_v('pageSize')) || 100; }
  function getStart()    { return State.get('page') * getPageSize(); }

  // Smaže všechny filtry
  function clearAll() {
    ['filterTitle','filterAuthor','filterUuid','filterYearFrom','filterYearTo'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const type    = document.getElementById('filterType');
    const lic     = document.getElementById('filterLicense');
    const curated = document.getElementById('filterCurated');
    const death   = document.getElementById('filterDeathYear');
    if (type)    type.value    = '';
    if (lic)     lic.value     = '';
    if (curated) curated.value = '';
    if (death)   death.value   = '';
    State.set('page', 0);
  }

  return { buildQuery, getSort, getPageSize, getStart, clearAll };
})();
window.Filters = Filters;
