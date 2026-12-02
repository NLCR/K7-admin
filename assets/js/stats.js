/**
 * assets/js/stats.js
 * Statistiky — grafy + souhrny, s přepínačem stránky vs čísla
 */

const Stats = (() => {
  let _chart = null;
  let _currentPeriod = 'day';
  let _currentModel  = null; // null=vše, 'page'=stránky, 'periodicalitem'=čísla

  async function load() {
    _loadSummary();
    _loadTimeline(_currentPeriod, _currentModel);
  }

  // ── Souhrn ────────────────────────────────────────────────────────────────
  async function _loadSummary() {
    const container = document.getElementById('statsSummary');
    if (container) container.innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám…</div>';

    try {
      const data    = await API.getStatsFacets();
      const facets  = data.facet_counts?.facet_fields || {};
      const models  = _parseFacet(facets['model'] || []);
      const licenses= _parseFacet(facets['licenses'] || []);
      const total   = data.response?.numFound || 0;

      const MODEL_MAP = {
        monograph:'Monografie', periodical:'Periodika', map:'Mapy',
        sheetmusic:'Hudebniny', graphic:'Grafika', archive:'Archiv',
        manuscript:'Rukopisy', soundrecording:'Zvukové záznamy',
        monographunit:'Monografie (díl)', collection:'Sbírky',
      };
      const LIC_MAP = {
        public:'Veřejné', dnnto:'DNNT Online', dnnt:'DNNT',
        onsite:'DNNT Terminál', 'dnnto,onsite':'DNNT Online+Terminál',
      };

      document.getElementById('statsTotalCount').textContent = UI.fmtNum(total);

      // Stat cards — hlavní modely
      if (container) {
        const mainM = ['monograph','periodical','map','sheetmusic'];
        container.innerHTML = mainM.map(m => `
          <div class="stat-card">
            <div class="stat-lbl">${UI.modelIcon(m)} ${MODEL_MAP[m] || m}</div>
            <div class="stat-val c-blue">${UI.fmtNum(models[m] || 0)}</div>
          </div>`).join('');
      }

      _renderBarList('statsModelList', models, MODEL_MAP, 'var(--blue)');
      _renderBarList('statsLicList',   licenses, LIC_MAP,  'var(--teal)');

    } catch (e) {
      if (container) container.innerHTML = `<p style="color:var(--rose)">⚠ ${UI.esc(e.message)}</p>`;
    }
  }

  function _renderBarList(id, data, labelMap, color) {
    const el = document.getElementById(id);
    if (!el) return;
    const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
    const max = entries[0]?.[1] || 1;
    el.innerHTML = entries.map(([key, val]) => {
      const lbl = labelMap[key] || key;
      const pct = Math.round((val / max) * 100);
      return `<div class="srow2">
        <div class="srow2-lbl">${UI.esc(lbl)}</div>
        <div class="srow2-bw"><div class="srow2-b" style="width:${pct}%;background:${color}"></div></div>
        <div class="srow2-val">${UI.fmtNum(val)}</div>
      </div>`;
    }).join('') || '<p style="color:var(--mist);font-size:.85rem;padding:8px">Žádná data</p>';
  }

  // ── Timeline ──────────────────────────────────────────────────────────────
  async function _loadTimeline(period, model) {
    const wrap = document.getElementById('timelineWrap');
    if (!wrap) return;
    wrap.innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám časovou osu…</div>';

    const GAP_MAP  = { day: '+1DAY', month: '+1MONTH', year: '+1YEAR' };
    const DAYS_MAP = { day: 30, month: 365, year: 1825 };
    const gap  = GAP_MAP[period]  || '+1DAY';
    const days = DAYS_MAP[period] || 30;

    try {
      const data   = await API.getTimeline(gap, days, model);
      const ranges = data.facet_counts?.facet_ranges?.created || {};
      const counts = ranges.counts || [];

      const labels = [], vals = [];
      for (let i = 0; i < counts.length; i += 2) {
        labels.push(_fmtLabel(counts[i], period));
        vals.push(Number(counts[i + 1]) || 0);
      }
      _drawChart(wrap, labels, vals);
    } catch (e) {
      wrap.innerHTML = `<p style="color:var(--rose)">⚠ ${UI.esc(e.message)}</p>`;
    }
  }

  function _drawChart(wrap, labels, vals) {
    wrap.innerHTML = '<canvas id="timelineCanvas" style="max-height:290px"></canvas>';
    const ctx = document.getElementById('timelineCanvas').getContext('2d');
    if (_chart) { _chart.destroy(); _chart = null; }

    const grad = ctx.createLinearGradient(0, 0, 0, 280);
    grad.addColorStop(0, 'rgba(34,211,200,0.38)');
    grad.addColorStop(1, 'rgba(34,211,200,0.02)');

    _chart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels,
        datasets: [{ label: 'Přidáno', data: vals, backgroundColor: grad, borderColor: 'rgba(34,211,200,0.85)', borderWidth: 1, borderRadius: 4 }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(25,32,53,0.98)',
            borderColor: 'rgba(255,255,255,0.15)', borderWidth: 1,
            titleColor: '#f2f5ff', bodyColor: '#c0ccdf',
            callbacks: { label: ctx => `${UI.fmtNum(ctx.parsed.y)} dokumentů` },
          },
        },
        scales: {
          x: { ticks: { color: '#7888a8', font: { size: 11 }, maxRotation: 45 }, grid: { color: 'rgba(255,255,255,0.04)' } },
          y: { ticks: { color: '#7888a8', font: { size: 11 }, callback: v => UI.fmtNum(v) }, grid: { color: 'rgba(255,255,255,0.04)' } },
        },
      },
    });
  }

  function _fmtLabel(iso, period) {
    if (!iso) return '?';
    const d = new Date(iso);
    if (period === 'year')  return d.getFullYear();
    if (period === 'month') return `${d.getMonth()+1}/${d.getFullYear()}`;
    return `${d.getDate()}.${d.getMonth()+1}.`;
  }

  // ── Statistiky zobrazení ──────────────────────────────────────────────────
  async function loadViews() {
    const container = document.getElementById('statsViewsContent');
    if (!container) return;

    const fromDate = document.getElementById('statsViewsFrom')?.value;
    const toDate   = document.getElementById('statsViewsTo')?.value;
    const fromISO  = fromDate ? fromDate + 'T00:00:00.000Z' : null;
    const toISO    = toDate   ? toDate   + 'T23:59:59.999Z' : null;

    container.innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám statistiky zobrazení…</div>';

    try {
      const data   = await API.getViewStats(fromISO, toISO);
      const total  = data.response?.numFound || 0;
      const facets = data.facet_counts?.facet_fields || {};

      const MODEL_LABELS = {
        pids_monograph:  '📘 Monografie',
        pids_periodical: '📰 Periodika',
        pids_sheetmusic: '🎼 Hudebniny',
        pids_graphic:    '🖼 Grafika',
        pids_map:        '🗺 Mapy',
        pids_collection: '📁 Sbírky',
      };

      // Celkový počet zobrazení
      let totalViews = 0;
      Object.values(facets).forEach(arr => {
        for (let i = 1; i < arr.length; i += 2) totalViews += arr[i];
      });

      const sections = Object.entries(MODEL_LABELS).map(([field, label]) => {
        const pairs = facets[field] || [];
        if (!pairs.length) return '';
        const items = [];
        for (let i = 0; i < pairs.length; i += 2) {
          items.push({ pid: pairs[i], count: pairs[i+1] });
        }
        const maxCount = items[0]?.count || 1;
        const rows = items.slice(0, 20).map(item => {
          const pct  = Math.round((item.count / maxCount) * 100);
          const pubBase = window.K7Config.publicBase;
          return `<div style="display:flex;align-items:center;gap:10px;padding:5px 0;border-bottom:1px solid var(--border)">
            <div style="flex:1;min-width:0">
              <div style="font-family:var(--mono);font-size:.72rem;color:var(--mist);
                overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer"
                data-a="detail" data-p="${UI.esc(item.pid)}">${item.pid}</div>
              <div style="height:4px;background:var(--ink-4);border-radius:2px;margin-top:3px">
                <div style="height:4px;background:var(--teal);border-radius:2px;width:${pct}%"></div>
              </div>
            </div>
            <div style="font-weight:700;color:var(--white);font-size:.88rem;min-width:40px;text-align:right">${item.count}</div>
            <a href="${pubBase}/uuid/${item.pid}" target="_blank"
              style="color:var(--teal);font-size:.72rem;flex-shrink:0" title="Otevřít v Krameriovi">↗</a>
          </div>`;
        }).join('');

        return `<div style="margin-bottom:20px">
          <div style="font-weight:700;font-size:.9rem;color:var(--white);margin-bottom:8px">
            ${label} <span style="color:var(--mist);font-weight:400;font-size:.8rem">(${items.length} dokumentů)</span>
          </div>
          ${rows}
          ${items.length > 20 ? `<div style="color:var(--mist);font-size:.78rem;padding:6px 0">…a dalších ${items.length - 20}</div>` : ''}
        </div>`;
      }).filter(Boolean).join('');

      container.innerHTML = `
        <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:18px">
          <div class="stat-card" style="min-width:160px">
            <div class="stat-lbl">Celkem dotazů</div>
            <div class="stat-val c-teal">${UI.fmtNum(total)}</div>
          </div>
          <div class="stat-card" style="min-width:160px">
            <div class="stat-lbl">Celkem zobrazení</div>
            <div class="stat-val c-blue">${UI.fmtNum(totalViews)}</div>
          </div>
        </div>
        ${sections || '<p style="color:var(--mist)">Žádná data pro zvolené období</p>'}
        ${_renderAuthorsView(facets['authors'] || [])}`;

    } catch (e) {
      container.innerHTML = `<p style="color:var(--rose)">⚠ ${UI.esc(e.message)}</p>`;
    }
  }

  function _renderAuthorsView(arr) {
    if (!arr.length) return '';
    const items = [];
    for (let i = 0; i < arr.length; i += 2) items.push({ name: arr[i], count: arr[i+1] });
    const maxCount = items[0]?.count || 1;
    const rows = items.slice(0, 30).map(item => {
      const pct = Math.round((item.count / maxCount) * 100);
      return `<div style="display:flex;align-items:center;gap:10px;padding:5px 0;border-bottom:1px solid var(--border)">
        <div style="flex:1;min-width:0">
          <div style="font-size:.85rem;color:var(--white);cursor:pointer"
            data-a="author" data-n="${UI.esc(item.name)}">${UI.esc(item.name)}</div>
          <div style="height:4px;background:var(--ink-4);border-radius:2px;margin-top:3px">
            <div style="height:4px;background:var(--purple);border-radius:2px;width:${pct}%"></div>
          </div>
        </div>
        <div style="font-weight:700;color:var(--white);font-size:.88rem;min-width:40px;text-align:right">${item.count}</div>
      </div>`;
    }).join('');
    return `<div style="margin-top:20px">
      <div style="font-weight:700;font-size:.9rem;color:var(--white);margin-bottom:8px">
        👤 Nejčastěji zobrazovaní autoři
        <span style="color:var(--mist);font-weight:400;font-size:.8rem">(${items.length} autorů)</span>
      </div>
      ${rows}
      ${items.length > 30 ? `<div style="color:var(--mist);font-size:.78rem;padding:6px 0">…a dalších ${items.length - 30}</div>` : ''}
    </div>`;
  }

  function _parseFacet(arr) {
    const out = {};
    for (let i = 0; i < arr.length; i += 2) out[arr[i]] = arr[i + 1];
    return out;
  }

  // ── PUBLIC API ────────────────────────────────────────────────────────────
  function setPeriod(period) {
    _currentPeriod = period;
    document.querySelectorAll('#timelinePeriodBtns .btn').forEach(b => {
      b.className = b.dataset.period === period ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm';
    });
    _loadTimeline(_currentPeriod, _currentModel);
  }

  function setModel(model) {
    _currentModel = model || null;
    document.querySelectorAll('#timelineModelBtns .btn').forEach(b => {
      const val = b.dataset.model || null;
      b.className = val === _currentModel ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm';
    });
    _loadTimeline(_currentPeriod, _currentModel);
  }

  async function loadGA() {
    const from      = document.getElementById('gaFrom')?.value;
    const to        = document.getElementById('gaTo')?.value;
    const license   = document.getElementById('gaLicense')?.value;
    const gap       = document.getElementById('gaGranularity')?.value || '+1DAY';
    const fromISO   = from ? from + 'T00:00:00Z' : null;
    const toISO     = to   ? to   + 'T23:59:59Z' : null;
    const days      = _daysDiff(from, to) || 30;

    // Naplň licence select
    const gaLicSel = document.getElementById('gaLicense');
    const srcSel = document.getElementById('abLicenseSelect');
    if (gaLicSel && srcSel && gaLicSel.options.length <= 1) {
      [...srcSel.options].forEach(o => { if (o.value) gaLicSel.add(new Option(o.text, o.value)); });
    }

    // Highlight aktivní zkratku
    ['1d','7d','30d','90d','365d'].forEach(v => {
      const btn = document.getElementById('gaQuick_' + v);
      if (btn) btn.classList.remove('btn-primary');
      if (btn) btn.classList.add('btn-ghost');
    });

    const spinner = document.getElementById('gaLoadingSpinner');
    if (spinner) spinner.style.display = 'block';

    try {
      const [userData, indexTimeline, viewData] = await Promise.all([
        API.getUserActivity(fromISO, toISO, license).catch(() => null),
        API.getTimeline(gap, days, null),
        API.getViewStats(fromISO, toISO).catch(() => null),
      ]);

      // KPI — uživatelé
      const facetArr  = userData?.facet_counts?.facet_fields?.user || [];
      const userCount = facetArr.length / 2;
      const totalReq  = userData?.response?.numFound || 0;
      document.getElementById('gaTotal').textContent = UI.fmtNum(totalReq);
      document.getElementById('gaUsers').textContent = UI.fmtNum(userCount);

      // Timeline z indexu (přídavky dokumentů)
      const rangeCounts = indexTimeline.facet_counts?.facet_ranges?.created?.counts || [];
      const entries = [];
      for (let i = 0; i < rangeCounts.length; i += 2) {
        const label = _formatDateLabel(rangeCounts[i], gap);
        entries.push({ date: rangeCounts[i], label, val: rangeCounts[i+1] });
      }
      const maxVal = Math.max(...entries.map(e => e.val), 1);
      const sumVal = entries.reduce((s, e) => s + e.val, 0);
      const avgVal = entries.length ? Math.round(sumVal / entries.length) : 0;

      // Top perioda
      const top = entries.reduce((a, b) => b.val > a.val ? b : a, { label: '–', val: 0 });
      document.getElementById('gaTopDay').textContent = top.label !== '–' ? `${top.label} (${UI.fmtNum(top.val)})` : '–';
      document.getElementById('gaAvg').textContent = UI.fmtNum(avgVal);

      // Chart label
      const gapLabels = { '+1HOUR': 'Hodiny', '+1DAY': 'Dny', '+7DAYS': 'Týdny', '+1MONTH': 'Měsíce' };
      document.getElementById('gaChartLabel').textContent = `Nově přidané dokumenty — ${gapLabels[gap] || gap}`;
      document.getElementById('gaChartRange').textContent = `${from} → ${to}`;

      // Render bar chart
      const wrap = document.getElementById('gaTimelineWrap');
      if (wrap) {
        if (!entries.length) {
          wrap.innerHTML = '<p style="color:var(--mist);font-size:.85rem;text-align:center;width:100%;align-self:center">Žádná data</p>';
        } else {
          wrap.innerHTML = entries.map(e => {
            const pct  = Math.round((e.val / maxVal) * 100);
            const clr  = e.val === top.val ? 'var(--gold)' : 'var(--teal)';
            return `<div style="flex:1;min-width:2px;background:${clr};opacity:.75;
              border-radius:3px 3px 0 0;height:${Math.max(pct,1)}%;cursor:default;
              transition:height .3s,opacity .15s;position:relative"
              title="${e.label}: ${UI.fmtNum(e.val)}"
              onmouseover="this.style.opacity=1;this.setAttribute('data-tip',1)"
              onmouseout="this.style.opacity=.75"></div>`;
          }).join('');
        }
      }

      // X-axis labels (zobraz jen prvních, prostředních a poslední)
      const xlWrap = document.getElementById('gaXLabels');
      if (xlWrap && entries.length) {
        const show = new Set([0, Math.floor(entries.length/2), entries.length-1]);
        xlWrap.innerHTML = entries.map((e,i) =>
          `<span style="flex:1;text-align:center;font-size:.62rem;color:var(--mist);
            white-space:nowrap;overflow:hidden;opacity:${show.has(i)?1:0}">${e.label}</span>`
        ).join('');
      }

    } catch (e) {
      UI.toast('Chyba GA: ' + e.message, 'error');
    } finally {
      if (spinner) spinner.style.display = 'none';
    }
  }

  function gaQuick(range) {
    const map = { '1d': 1, '7d': 7, '30d': 30, '90d': 90, '365d': 365 };
    const days = map[range] || 30;
    const to   = new Date();
    const from = new Date(to - days * 86400000);
    const fmt  = d => d.toISOString().slice(0, 10);
    const el = document.getElementById;
    const f = document.getElementById('gaFrom');
    const t = document.getElementById('gaTo');
    if (f) f.value = fmt(from);
    if (t) t.value = fmt(to);

    // Vhodná granularita
    const gapSel = document.getElementById('gaGranularity');
    if (gapSel) {
      if (days <= 1)   gapSel.value = '+1HOUR';
      else if (days <= 2)   gapSel.value = '+1HOUR';
      else if (days <= 90)  gapSel.value = '+1DAY';
      else if (days <= 365) gapSel.value = '+7DAYS';
      else             gapSel.value = '+1MONTH';
    }

    // Highlight tlačítko
    ['1d','7d','30d','90d','365d'].forEach(v => {
      const btn = document.getElementById('gaQuick_' + v);
      if (btn) { btn.className = v === range ? 'btn btn-primary btn-sm' : 'btn btn-ghost btn-sm'; }
    });

    loadGA();
  }

  function _formatDateLabel(iso, gap) {
    if (!iso) return '';
    const d = new Date(iso);
    if (gap === '+1HOUR')  return d.toLocaleString('cs', { month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit' });
    if (gap === '+1MONTH') return d.toLocaleString('cs', { year:'numeric', month:'short' });
    if (gap === '+7DAYS')  return d.toLocaleDateString('cs', { month:'numeric', day:'numeric' });
    return d.toLocaleDateString('cs', { month:'numeric', day:'numeric' });
  }

  function _daysDiff(from, to) {
    if (!from || !to) return 30;
    return Math.max(1, Math.round((new Date(to) - new Date(from)) / 86400000));
  }

  return { load, setPeriod, setModel, loadViews, loadGA, gaQuick };
})();
window.Stats = Stats;
