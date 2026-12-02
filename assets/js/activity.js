/**
 * assets/js/activity.js
 * Aktivita uživatelů — přístupy ke statistickému API
 */

var Activity = (() => {
  let _userData = [];  // [{ user, count }]

  // ── LOAD ──────────────────────────────────────────────────────────────────
  async function load() {
    const wrap = document.getElementById('actWrap');
    if (!wrap) return;
    wrap.innerHTML = '<div class="inline-loader"><div class="loader"></div> Načítám aktivitu…</div>';

    // Naplň licence select (první načtení)
    _fillLicenseSelect();

    const from    = document.getElementById('actFrom')?.value;
    const to      = document.getElementById('actTo')?.value;
    const license = document.getElementById('actLicense')?.value;

    const fromISO = from ? from + 'T00:00:00Z' : null;
    const toISO   = to   ? to   + 'T23:59:59Z' : null;

    try {
      const data = await API.getUserActivity(fromISO, toISO, license);
      const facetArr = data.facet_counts?.facet_fields?.user || [];
      _userData = [];
      for (let i = 0; i < facetArr.length; i += 2) {
        _userData.push({ user: facetArr[i], count: facetArr[i+1] });
      }
      _render(wrap, data.response?.numFound || 0);
    } catch (e) {
      wrap.innerHTML = `<p style="color:var(--rose);padding:20px">⚠ ${UI.esc(e.message)}</p>`;
    }
  }

  function _fillLicenseSelect() {
    const sel = document.getElementById('actLicense');
    if (!sel || sel.options.length > 1) return;
    const src = document.getElementById('abLicenseSelect');
    if (!src) return;
    // Zkopíruj možnosti z hlavního licence selectu
    [...src.options].forEach(o => {
      if (o.value) sel.add(new Option(o.text, o.value));
    });
  }

  // ── RENDER ────────────────────────────────────────────────────────────────
  function _render(wrap, totalRequests) {
    if (!_userData.length) {
      wrap.innerHTML = '<div class="empty-box"><div class="empty-ico">👥</div><div class="empty-txt">Žádná data pro vybrané období</div></div>';
      return;
    }

    const maxCount = _userData[0]?.count || 1;
    const rows = _userData.map((u, i) => {
      const pct = Math.round((u.count / maxCount) * 100);
      const isAnon = !u.user || u.user === 'null' || u.user === 'anonymous';
      const userLabel = isAnon ? '🌐 Anonymní přístup' : u.user;
      return `<tr style="cursor:pointer" onclick="Activity.openDetail('${UI.esc(u.user)}')">
        <td style="padding:8px 12px">
          <div style="display:flex;align-items:center;gap:8px">
            <span style="font-size:.85rem;color:${isAnon ? 'var(--mist)' : 'var(--teal)'}">${UI.esc(userLabel)}</span>
          </div>
          <div style="height:4px;background:var(--ink-4);border-radius:2px;margin-top:5px">
            <div style="height:4px;background:var(--teal);border-radius:2px;width:${pct}%"></div>
          </div>
        </td>
        <td style="text-align:right;font-weight:700;color:var(--white);padding:8px 12px;white-space:nowrap">
          ${UI.fmtNum(u.count)}
        </td>
        <td style="padding:8px 12px">
          <button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();Activity.openDetail('${UI.esc(u.user)}')">
            🔍 Detail
          </button>
        </td>
      </tr>`;
    }).join('');

    wrap.innerHTML = `
      <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:16px">
        <div class="stat-card" style="min-width:160px">
          <div class="stat-lbl">Unikátní uživatelé</div>
          <div class="stat-val c-teal">${UI.fmtNum(_userData.length)}</div>
        </div>
        <div class="stat-card" style="min-width:160px">
          <div class="stat-lbl">Celkem dotazů</div>
          <div class="stat-val c-blue">${UI.fmtNum(totalRequests)}</div>
        </div>
        <div class="stat-card" style="min-width:160px">
          <div class="stat-lbl">Celkem přístupů</div>
          <div class="stat-val c-purple">${UI.fmtNum(_userData.reduce((s, u) => s + u.count, 0))}</div>
        </div>
      </div>
      <div style="overflow-x:auto">
        <table class="dt">
          <thead><tr>
            <th>Uživatel</th>
            <th style="text-align:right;width:100px">Přístupů</th>
            <th style="width:80px"></th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  // ── USER DETAIL ───────────────────────────────────────────────────────────
  async function openDetail(user) {
    const from    = document.getElementById('actFrom')?.value;
    const to      = document.getElementById('actTo')?.value;
    const license = document.getElementById('actLicense')?.value;
    const fromISO = from ? from + 'T00:00:00Z' : null;
    const toISO   = to   ? to   + 'T23:59:59Z' : null;

    const isAnon   = !user || user === 'null' || user === 'anonymous';
    const userLabel = isAnon ? 'Anonymní přístup' : user;

    document.getElementById('actDetailTtl').textContent = `👤 ${userLabel}`;
    document.getElementById('actDetailBody').innerHTML  = '<div class="inline-loader"><div class="loader"></div> Načítám…</div>';
    UI.openModal('actDetailBg');

    try {
      const data = await API.getUserActivityDetail(user, fromISO, toISO, license);
      const facetFields = data.facet_counts?.facet_fields || {};
      const total = data.response?.numFound || 0;

      const sections = [
        { field: 'pids_monograph',  label: '📘 Monografie',  color: 'var(--blue)' },
        { field: 'pids_periodical', label: '📰 Periodika',   color: 'var(--teal)' },
        { field: 'pids_sheetmusic', label: '🎼 Hudebniny',   color: 'var(--purple)' },
        { field: 'pids_graphic',    label: '🖼 Grafika',      color: 'var(--orange)' },
        { field: 'pids_map',        label: '🗺 Mapy',         color: 'var(--green)' },
        { field: 'pids_collection', label: '📁 Sbírky',       color: 'var(--gold)' },
      ];

      const pubBase = window.K7Config.publicBase;
      let sectionsHtml = '';
      let totalDocs = 0;

      for (const { field, label, color } of sections) {
        const arr = facetFields[field] || [];
        if (!arr.length) continue;
        const items = [];
        for (let i = 0; i < arr.length; i += 2) items.push({ pid: arr[i], count: arr[i+1] });
        const maxC = items[0]?.count || 1;
        totalDocs += items.length;

        sectionsHtml += `
          <div style="margin-bottom:24px">
            <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;
              padding-bottom:8px;border-bottom:2px solid ${color}40">
              <span style="font-weight:700;font-size:.92rem;color:var(--white)">${label}</span>
              <span class="badge b-none" style="font-size:.72rem">${items.length} dokumentů</span>
            </div>
            ${items.slice(0, 30).map(it => {
              const pct = Math.round((it.count / maxC) * 100);
              return `<div style="display:flex;align-items:center;gap:10px;
                padding:7px 10px;margin-bottom:4px;
                background:var(--ink-3);border-radius:6px;
                border:1px solid var(--border)">
                <div style="flex:1;min-width:0">
                  <div style="font-family:var(--mono);font-size:.72rem;color:var(--teal);
                    overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
                    cursor:pointer;margin-bottom:4px"
                    data-a="detail" data-p="${UI.esc(it.pid)}">${it.pid}</div>
                  <div style="height:4px;background:var(--ink-4);border-radius:2px">
                    <div style="height:4px;background:${color};border-radius:2px;width:${pct}%;
                      transition:width .3s"></div>
                  </div>
                </div>
                <div style="font-weight:700;color:var(--white);font-size:.88rem;
                  min-width:44px;text-align:right;flex-shrink:0">${it.count}×</div>
                <a href="${pubBase}/uuid/${it.pid}" target="_blank"
                  style="color:var(--mist);font-size:.8rem;flex-shrink:0;
                    padding:3px 6px;border-radius:4px;border:1px solid var(--border);
                    text-decoration:none"
                  title="Otevřít v Krameriovi">↗</a>
              </div>`;
            }).join('')}
            ${items.length > 30 ? `
              <div style="text-align:center;padding:8px;color:var(--mist);font-size:.78rem;
                background:var(--ink-3);border-radius:6px;border:1px dashed var(--border)">
                …a dalších ${UI.fmtNum(items.length - 30)} dokumentů
              </div>` : ''}
          </div>`;
      }

      const html = `
        <div style="padding:20px 22px;border-bottom:1px solid var(--border-mid);
          background:var(--ink-3);flex-shrink:0">
          <div style="display:flex;gap:12px;flex-wrap:wrap">
            <div class="stat-card" style="min-width:130px;flex:1">
              <div class="stat-lbl">Celkem požadavků</div>
              <div class="stat-val c-teal" style="font-size:1.4rem">${UI.fmtNum(total)}</div>
            </div>
            <div class="stat-card" style="min-width:130px;flex:1">
              <div class="stat-lbl">Unikátních dokumentů</div>
              <div class="stat-val c-blue" style="font-size:1.4rem">${UI.fmtNum(totalDocs)}</div>
            </div>
          </div>
        </div>
        <div style="padding:20px 22px;overflow-y:auto;flex:1">
          ${sectionsHtml || '<p style="color:var(--mist);padding:20px 0">Žádná data o zobrazených dokumentech</p>'}
        </div>`;

      document.getElementById('actDetailBody').innerHTML = html;
      // Re-init dispatch pro nové data-a elementy v modalu
      document.getElementById('actDetailBody').querySelectorAll('[data-a]').forEach(el => {
        el.addEventListener('click', () => {
          const a = el.dataset.a, p = el.dataset.p;
          if (a === 'detail' && p) window.DocModal?.open(p);
        });
      });
    } catch (e) {
      document.getElementById('actDetailBody').innerHTML = `<p style="color:var(--rose)">⚠ ${UI.esc(e.message)}</p>`;
    }
  }

  return { load, openDetail };
})();
window.Activity = Activity;
