/* ============================================================
   USDA Explorer — Temperatuur-sweep (Choi & Okos 1986, met bevriezing)
   Stofeigenschappen van -40 tot 150 °C, ook in het bevroren gebied:
   ijsfractie volgens Schwartzberg, schijnbare cp met latente warmte, enthalpie,
   k via volumefracties (parallel model, Choi & Okos), dichtheid en α.
   Gebaseerd op Processing_tools/Choi_Okos (v2), uitgebreid met gedeeltelijke bevriezing.
   ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const L0 = 333.6e3; // J/kg
  const charts = {};
  let last = null;

  // Choi & Okos (1986), T in °C
  const COMP = {
    w: { cp: T => 4176.2 - 0.0909 * T + 5.4731e-3 * T * T, k: T => 0.57109 + 1.7625e-3 * T - 6.7036e-6 * T * T, rho: T => 997.18 + 3.1439e-3 * T - 3.7574e-3 * T * T },
    ice: { cp: T => 2062.3 + 6.0769 * T, k: T => 2.2196 - 6.2489e-3 * T + 1.0154e-4 * T * T, rho: T => 916.89 - 0.13071 * T },
    p: { cp: T => 2008.2 + 1.2089 * T - 1.3129e-3 * T * T, k: T => 0.17881 + 1.1958e-3 * T - 2.7178e-6 * T * T, rho: T => 1329.9 - 0.5184 * T },
    f: { cp: T => 1984.2 + 1.4733 * T - 4.8008e-3 * T * T, k: T => 0.18071 - 2.7604e-4 * T - 1.7749e-7 * T * T, rho: T => 925.59 - 0.41757 * T },
    c: { cp: T => 1548.8 + 1.9625 * T - 5.9399e-3 * T * T, k: T => 0.20141 + 1.3874e-3 * T - 4.3312e-6 * T * T, rho: T => 1599.1 - 0.31046 * T },
    fi: { cp: T => 1845.9 + 1.8306 * T - 4.6509e-3 * T * T, k: T => 0.18331 + 1.2497e-3 * T - 3.1683e-6 * T * T, rho: T => 1311.5 - 0.36589 * T },
    a: { cp: T => 1092.6 + 1.8896 * T - 3.6817e-3 * T * T, k: T => 0.32962 + 1.4011e-3 * T - 2.9069e-6 * T * T, rho: T => 2423.8 - 0.28063 * T }
  };
  const NAMES = { w: 'water', ice: 'ijs', p: 'eiwit', f: 'vet', c: 'koolhydraten', fi: 'vezel', a: 'as' };

  // Vriespuntsdaling zoals in het tabblad Vriespunt (molaliteit met effectieve molmassa)
  function tfEstimate(x) {
    const diss = (x.p + x.c + x.a) * 100;
    if (diss <= 0 || x.w <= 0) return 0;
    const M = diss / ((x.p * 100) / 250 + ((x.c) * 100) / 180 + (x.a * 100) / 60);
    return -1.86 * (diss / M) / (x.w * 100 / 1000);
  }

  // eigenschappen bij temperatuur T
  function props(x, T, Tf, xb) {
    const xfz = Math.max(0, x.w - xb);
    const xi = T < Tf ? Math.min(xfz, xfz * (1 - Tf / T)) : 0;   // Schwartzberg (T, Tf in °C, Tf < 0)
    const m = { ...x, w: x.w - xi, ice: xi };
    let cp = 0, vsum = 0;
    for (const c in m) if (m[c] > 0) { cp += m[c] * COMP[c].cp(T); vsum += m[c] / COMP[c].rho(T); }
    const rho = 1 / vsum;
    let k = 0;
    for (const c in m) if (m[c] > 0) k += (m[c] / COMP[c].rho(T)) / vsum * COMP[c].k(T);
    const dxi = T < Tf ? -xfz * Tf / (T * T) : 0;                 // −d(x_ijs)/dT: ijs smelt bij opwarmen (> 0)
    const cpApp = cp + L0 * dxi;
    return { T, xi, iceFrac: xfz > 0 ? xi / x.w : 0, cp, cpApp, k, rho, alpha: k / (rho * cpApp), alphaS: k / (rho * cp) };
  }

  function read() {
    const g = id => { const v = parseFloat($(id).value); if (!isFinite(v)) throw new Error('Ongeldige invoer in ' + id.replace('sw_', '')); return v; };
    const raw = { w: g('sw_w'), p: g('sw_p'), f: g('sw_f'), c: g('sw_c'), fi: g('sw_fi'), a: g('sw_a') };
    if (Object.values(raw).some(v => v < 0)) throw new Error('Gehaltes kunnen niet negatief zijn.');
    const sum = Object.values(raw).reduce((s, v) => s + v, 0);
    if (sum <= 0) throw new Error('Vul de samenstelling in.');
    const x = {}; for (const k in raw) x[k] = raw[k] / sum;      // normaliseren op 100 %
    const T1 = g('sw_T1'), T2 = g('sw_T2'), Tr = g('sw_Tref');
    if (T2 <= T1) throw new Error('De eindtemperatuur moet hoger zijn dan de begintemperatuur.');
    if (T1 < -60 || T2 > 200) throw new Error('Choi & Okos geldt van ca. −40 tot 150 °C; kies −60…200 °C als uiterste.');
    const auto = $('sw_TfAuto').checked;
    const Tf = auto ? tfEstimate(x) : g('sw_Tf');
    if (auto) $('sw_Tf').value = Tf.toFixed(2);
    if (Tf >= 0) throw new Error('Het beginvriespunt moet onder 0 °C liggen.');
    const xb = auto ? Math.min(x.w, 0.4 * x.p) : Math.min(x.w, g('sw_xb') / 100);
    if (auto) $('sw_xb').value = (xb * 100).toFixed(1);
    return { raw, sum, x, T1, T2, Tr, Tf, xb };
  }

  window.swRun = function () {
    let o;
    try { o = read(); } catch (e) { $('sw_msg').innerHTML = `<div class="status-bar" style="background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.3)">${e.message}</div>`; return; }
    const msgs = [];
    if (Math.abs(o.sum - 100) > 0.5) msgs.push(`Samenstelling telt op tot ${o.sum.toFixed(1)} %; voor de berekening is genormaliseerd naar 100 %.`);
    if (o.T1 < -40 || o.T2 > 150) msgs.push('Buiten −40…150 °C extrapoleren de Choi & Okos-polynomen.');
    if (o.T2 > 100) msgs.push('Boven 100 °C gelden de waarden alleen zonder verdamping (onder druk, bijvoorbeeld in autoclaaf of UHT).');
    $('sw_msg').innerHTML = msgs.map(m => `<div class="status-bar" style="background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.3)">${m}</div>`).join('');

    // fijn rooster rond het vriespunt voor de piek in de schijnbare cp
    const Ts = new Set();
    const n = 400;
    for (let i = 0; i <= n; i++) Ts.add(+(o.T1 + (o.T2 - o.T1) * i / n).toFixed(3));
    for (let d = 0; d <= 3; d += 0.05) { const T = +(o.Tf - d).toFixed(3); if (T >= o.T1 && T <= o.T2) Ts.add(T); }
    if (o.Tf >= o.T1 && o.Tf <= o.T2) Ts.add(+(o.Tf + 1e-4).toFixed(4));
    const grid = [...Ts].sort((a, b) => a - b);
    const rows = grid.map(T => props(o.x, T, o.Tf, o.xb));
    // enthalpie: integraal van de schijnbare cp, 0 bij de referentietemperatuur
    // (exacte sprong in de ijsfractie bij het vriespunt wordt met de trapeziumregel benaderd → gebruik L0·Δx_ijs)
    rows[0].H = 0;
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i];
      b.H = a.H + 0.5 * (a.cp + b.cp) * (b.T - a.T) - L0 * (b.xi - a.xi);
    }
    const Href = interp(rows, o.Tr, 'H');
    rows.forEach(r => r.H -= Href);
    last = { o, rows };

    const at = T => props(o.x, T, o.Tf, o.xb);
    const fr = at(Math.max(o.T1, Math.min(o.Tf - 1, -18))), un = at(Math.min(o.T2, Math.max(o.T1, 20)));
    const box = (l, v, u) => `<div class="result-box"><div class="label">${l}</div><div class="value">${v}</div><div class="unit">${u}</div></div>`;
    const Hspan = interp(rows, Math.min(o.T2, 20), 'H') - interp(rows, Math.max(o.T1, -18), 'H');
    $('sw_grid').innerHTML =
      box('Beginvriespunt', o.Tf.toFixed(2), '°C') +
      box('Gebonden water', (o.xb * 100).toFixed(1), '% (m/m)') +
      box('Ijsfractie bij ' + fr.T.toFixed(0) + ' °C', (fr.iceFrac * 100).toFixed(0), '% van het water') +
      box('k bevroren / ontdooid', fr.k.toFixed(2) + ' / ' + un.k.toFixed(2), 'W/m·K') +
      box('cp bevroren / ontdooid', (fr.cpApp / 1000).toFixed(2) + ' / ' + (un.cp / 1000).toFixed(2), 'kJ/kg·K') +
      box('ΔH −18 → 20 °C', isFinite(Hspan) ? (Hspan / 1000).toFixed(0) : '–', 'kJ/kg');

    const tblT = [];
    for (const T of [-40, -30, -20, -18, -10, -5, Math.round(o.Tf * 10) / 10 - 0.5, 0, 4, 10, 20, 40, 60, 72, 80, 100, 121, 140]) if (T >= o.T1 && T <= o.T2 && !tblT.includes(T)) tblT.push(T);
    tblT.sort((a, b) => a - b);
    $('sw_body').innerHTML = tblT.map(T => { const r = at(T); return `<tr><td>${T.toFixed(1)}</td><td>${(r.iceFrac * 100).toFixed(1)}</td><td>${(r.cpApp / 1000).toFixed(3)}</td><td>${r.k.toFixed(3)}</td><td>${r.rho.toFixed(1)}</td><td>${(r.alpha * 1e7).toFixed(3)}</td><td>${(interp(rows, T, 'H') / 1000).toFixed(1)}</td></tr>`; }).join('');
    draw();
  };

  function interp(rows, T, key) {
    if (T <= rows[0].T) return rows[0][key];
    for (let i = 1; i < rows.length; i++) if (rows[i].T >= T) { const a = rows[i - 1], b = rows[i]; return a[key] + (b[key] - a[key]) * (T - a.T) / (b.T - a.T); }
    return rows[rows.length - 1][key];
  }

  function draw() {
    if (!last) return;
    const { o, rows } = last;
    const cc = ThemeManager.getChartColors();
    const ax = t => ({ title: { display: true, text: t, color: cc.text }, ticks: { color: cc.text }, grid: { color: cc.grid } });
    const base = (y, y2) => ({ responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
      interaction: { mode: 'nearest', axis: 'x', intersect: false },
      plugins: { legend: { labels: { color: cc.text } }, tooltip: { callbacks: { title: it => it[0].parsed.x.toFixed(1) + ' °C' } } },
      scales: Object.assign({ x: { type: 'linear', min: o.T1, max: o.T2, ...ax('Temperatuur (°C)') }, y: ax(y) }, y2 ? { y2: { position: 'right', ...ax(y2), grid: { drawOnChartArea: false } } } : {}) });
    const ds = (label, key, color, f, extra) => ({ label, data: rows.map(r => ({ x: r.T, y: f(r[key]) })), borderColor: color, borderWidth: 2, pointRadius: 0, ...extra });
    const mk = (id, cfg) => { if (charts[id]) charts[id].destroy(); charts[id] = new Chart($(id), cfg); };

    const cpMax = Math.max(...rows.filter(r => r.T > o.Tf + 0.01 || r.T < o.Tf - 0.5).map(r => r.cpApp / 1000));
    mk('sw_ch1', { type: 'line', data: { datasets: [
      ds('Schijnbare cp (kJ/kg·K)', 'cpApp', '#f59e0b', v => v / 1000),
      ds('Voelbare cp (kJ/kg·K)', 'cp', '#94a3b8', v => v / 1000, { borderDash: [5, 4], borderWidth: 1.5 }),
      ds('Ijsfractie (% van water)', 'iceFrac', '#38bdf8', v => v * 100, { yAxisID: 'y2' })
    ] }, options: (() => { const b = base('cp (kJ/kg·K)', 'Ijs (%)'); b.scales.y.min = 0; b.scales.y.max = Math.ceil(Math.min(cpMax * 1.3, 60)); b.scales.y2.min = 0; b.scales.y2.max = 100; return b; })() });

    mk('sw_ch2', { type: 'line', data: { datasets: [
      ds('k (W/m·K)', 'k', '#10b981', v => v),
      ds('α (×10⁻⁷ m²/s, schijnbaar)', 'alpha', '#a78bfa', v => v * 1e7, { yAxisID: 'y2' }),
      ds('α (×10⁻⁷ m²/s, zonder latente warmte)', 'alphaS', '#a78bfa', v => v * 1e7, { yAxisID: 'y2', borderDash: [5, 4], borderWidth: 1.5 })
    ] }, options: (() => { const b = base('k (W/m·K)', 'α (×10⁻⁷ m²/s)'); b.scales.y.min = 0; b.scales.y2.min = 0; return b; })() });

    mk('sw_ch3', { type: 'line', data: { datasets: [
      ds('Enthalpie (kJ/kg, 0 bij ' + o.Tr + ' °C)', 'H', '#ef4444', v => v / 1000),
      ds('Dichtheid (kg/m³)', 'rho', '#0ea5e9', v => v, { yAxisID: 'y2' })
    ] }, options: base('H (kJ/kg)', 'ρ (kg/m³)') });
  }

  window.swFromProduct = function () {
    const idx = parseInt($('sw_product').value);
    if (isNaN(idx) || typeof DB === 'undefined' || !DB[idx]) return;
    const p = DB[idx].p || {};
    const fib = p.fiber || 0, carbs = Math.max(0, (p.carbs || 0) - fib);
    $('sw_w').value = (p.water || 0).toFixed(1); $('sw_p').value = (p.protein || 0).toFixed(1); $('sw_f').value = (p.fat || 0).toFixed(1);
    $('sw_c').value = carbs.toFixed(1); $('sw_fi').value = fib.toFixed(1); $('sw_a').value = (p.ash || 0).toFixed(1);
    $('sw_TfAuto').checked = true; swAutoUI();
    window.swRun();
  };
  window.swAutoUI = function () { const a = $('sw_TfAuto').checked; $('sw_Tf').disabled = a; $('sw_xb').disabled = a; };

  window.swExport = function () {
    if (!last) return;
    const lines = ['T (°C);ijsfractie (% van water);cp schijnbaar (J/kg·K);cp voelbaar (J/kg·K);k (W/m·K);rho (kg/m³);alpha (m²/s);H (kJ/kg)'];
    last.rows.forEach(r => lines.push([r.T.toFixed(2), (r.iceFrac * 100).toFixed(2), r.cpApp.toFixed(1), r.cp.toFixed(1), r.k.toFixed(4), r.rho.toFixed(2), r.alpha.toExponential(4), (r.H / 1000).toFixed(2)].join(';')));
    const name = ($('sw_product').selectedOptions[0]?.textContent || 'samenstelling').replace(/[^\w\-]+/g, '_').slice(0, 40);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv' }));
    a.download = 'choi_okos_sweep_' + name + '.csv'; a.click(); URL.revokeObjectURL(a.href);
  };

  document.addEventListener('DOMContentLoaded', () => {
    if (!$('sw_w')) return;
    swAutoUI();
    window.swRun();
    new MutationObserver(() => draw()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  });
  window.ChoiOkosSweep = { props, tfEstimate };
})();
