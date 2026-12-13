/* ============================================================
   Hittepenetratie — tabblad RF / ohmisch / microgolf verwarmen
   Interne warmteontwikkeling q(x,T) + warmtegeleiding (expliciete FD)
   Gebaseerd op Processing_tools/Heat_Penetration_RF, uitgebreid met:
   - temperatuurafhankelijke σ(T) en ε''(T) (runaway / hot spots)
   - exacte vermogensindringdiepte en exponentiële afname (microgolf)
   - generatorvermogen en energie per kg
   ============================================================ */
(function () {
  'use strict';
  const EPS0 = 8.854e-12, C0 = 299792458;
  const $ = id => document.getElementById(id);
  let chT = null, chP = null, lastEM = null;

  const PRESETS = {
    ohmic: { mode: 'ohmic', geom: 'slab', L: 0.05, V: 125, gap: 0.05, sigma: 0.9, mSig: 2.0, rho: 1040, cp: 3.9, k: 0.55, h: 5, Tinf: 20, T0: 10, Tt: 90, tmax: 600, mass: 10, eff: 90, dist: 'uniform' },
    rf:    { mode: 'rf', geom: 'slab', L: 0.05, f: 27.12, E: 3000, e1: 70, e2: 300, mEps: 1.5, rho: 1050, cp: 3.6, k: 0.45, h: 10, Tinf: 20, T0: 4, Tt: 72, tmax: 600, mass: 25, eff: 65, dist: 'uniform' },
    mw:    { mode: 'mw', geom: 'slab', L: 0.04, f: 2450, E: 900, e1: 56, e2: 17, mEps: 0.5, rho: 1050, cp: 3.6, k: 0.5, h: 10, Tinf: 25, T0: 4, Tt: 72, tmax: 600, mass: 0.5, eff: 60, dist: 'exp' },
    mwcyl: { mode: 'mw', geom: 'cyl', L: 0.03, f: 915, E: 950, e1: 60, e2: 25, mEps: 0.8, rho: 1030, cp: 3.8, k: 0.55, h: 15, Tinf: 25, T0: 20, Tt: 90, tmax: 600, mass: 5, eff: 70, dist: 'exp' }
  };

  function v(id) { const x = parseFloat($(id).value); if (!isFinite(x)) throw new Error('Ongeldige invoer: ' + ($(id).closest('.form-group')?.querySelector('label')?.textContent || id)); return x; }
  function f(x, d = 2) { return isFinite(x) ? x.toFixed(d) : '–'; }

  window.emPreset = function (k) {
    const p = PRESETS[k];
    Object.entries({ em_mode: p.mode, em_geom: p.geom, em_L: p.L, em_V: p.V, em_gap: p.gap, em_sigma: p.sigma, em_mSig: p.mSig, em_f: p.f, em_E: p.E,
      em_e1: p.e1, em_e2: p.e2, em_mEps: p.mEps, em_rho: p.rho, em_cp: p.cp, em_k: p.k, em_h: p.h, em_Tinf: p.Tinf, em_T0: p.T0, em_Tt: p.Tt,
      em_tmax: p.tmax, em_Tb: p.Tb || 100, em_stop: 'stop', em_mass: p.mass, em_eff: p.eff, em_dist: p.dist }).forEach(([id, val]) => { if (val !== undefined && $(id)) $(id).value = val; });
    window.emModeUI();
    window.emRun();
  };

  window.emModeUI = function () {
    const m = $('em_mode').value;
    document.querySelectorAll('.em-ohmic').forEach(e => e.style.display = m === 'ohmic' ? '' : 'none');
    document.querySelectorAll('.em-diel').forEach(e => e.style.display = m === 'ohmic' ? 'none' : '');
    $('em_Llbl').textContent = $('em_geom').value === 'slab' ? 'Dikte L (m)' : 'Radius R (m)';
    if (m === 'ohmic') $('em_dist').value = 'uniform';
    $('em_dist').disabled = m === 'ohmic';
  };

  // vermogensindringdiepte (1/e van het vermogen)
  function penDepth(fHz, e1, e2) {
    const tan = e2 / e1;
    return C0 / fHz / (2 * Math.PI * Math.sqrt(2 * e1)) / Math.sqrt(Math.sqrt(1 + tan * tan) - 1);
  }

  function inputs() {
    const o = { mode: $('em_mode').value, geom: $('em_geom').value, dist: $('em_dist').value,
      L: v('em_L'), rho: v('em_rho'), cp: v('em_cp') * 1000, k: v('em_k'), h: v('em_h'), Tinf: v('em_Tinf'), T0: v('em_T0'), Tt: v('em_Tt'),
      tmax: v('em_tmax'), mass: v('em_mass'), eff: v('em_eff') / 100, Tb: v('em_Tb'), stop: $('em_stop').value === 'stop' };
    if (o.mode === 'ohmic') { o.V = v('em_V'); o.gap = v('em_gap'); o.sigma = v('em_sigma'); o.mSig = v('em_mSig') / 100; o.E = o.V / o.gap; }
    else { o.fHz = v('em_f') * 1e6; o.E = v('em_E'); o.e1 = v('em_e1'); o.e2 = v('em_e2'); o.mEps = v('em_mEps') / 100; }
    if (o.L <= 0 || o.rho <= 0 || o.cp <= 0 || o.k <= 0 || o.tmax <= 0) throw new Error('Afmeting, dichtheid, cp, k en tijd moeten groter dan 0 zijn.');
    if (o.E <= 0) throw new Error('De veldsterkte moet groter dan 0 zijn.');
    if (o.mode === 'ohmic' && (o.sigma <= 0 || o.gap <= 0)) throw new Error('Geleidbaarheid en elektrodeafstand moeten groter dan 0 zijn.');
    if (o.mode !== 'ohmic' && (o.e1 <= 1 || o.e2 <= 0 || o.fHz <= 0)) throw new Error("Controleer frequentie, ε' (> 1) en ε'' (> 0).");
    if (!(o.eff > 0 && o.eff <= 1)) throw new Error('Rendement tussen 0 en 100 %.');
    if (o.Tt <= o.T0) throw new Error('De doeltemperatuur moet hoger zijn dan de begintemperatuur.');
    return o;
  }

  function simulate(o) {
    const n = 41, Ld = o.geom === 'slab' ? o.L : o.L;   // slab: 0..L (beide zijden open), cilinder: r 0..R
    const dx = Ld / (n - 1), alpha = o.k / (o.rho * o.cp);
    const x = Array.from({ length: n }, (_, i) => i * dx);
    const Dp = o.mode === 'ohmic' ? Infinity : penDepth(o.fHz, o.e1, o.e2);
    // ruimtelijke vorm van het vermogen (velddistributie)
    const shape = x.map(xi => {
      if (o.dist !== 'exp' || !isFinite(Dp)) return 1;
      if (o.geom === 'slab') return Math.exp(-xi / Dp) + Math.exp(-(o.L - xi) / Dp);
      return Math.exp(-(o.L - xi) / Dp);
    });
    const qOf = (T, i) => {
      if (o.mode === 'ohmic') return Math.max(0, o.sigma * (1 + o.mSig * (T - 25))) * o.E * o.E;
      const e2 = Math.max(0, o.e2 * (1 + o.mEps * (T - 25)));
      return 2 * Math.PI * o.fHz * EPS0 * e2 * o.E * o.E * shape[i];
    };
    let T = new Array(n).fill(o.T0);
    const q0max = Math.max(...T.map((t, i) => qOf(Math.max(o.T0, o.Tt), i)));
    let dt = Math.min(0.4 * dx * dx / alpha, 0.25 * o.rho * o.cp / Math.max(q0max, 1), o.tmax / 400);
    if (o.geom === 'cyl') dt = Math.min(dt, 0.2 * dx * dx / alpha);
    const nSteps = Math.ceil(o.tmax / dt); dt = o.tmax / nSteps;
    const every = Math.max(1, Math.floor(nSteps / 300));
    const out = { t: [], Tmin: [], Tmax: [], Tavg: [], Tc: [], Ts: [], x, dx, Dp, profiles: [] };
    const wts = x.map((xi, i) => o.geom === 'slab' ? (i === 0 || i === n - 1 ? 0.5 : 1) : (i === 0 ? dx / 8 : xi) * (i === n - 1 ? 0.5 : 1));
    const wsum = wts.reduce((a, b) => a + b, 0);
    const cIdx = o.geom === 'slab' ? (n - 1) / 2 : 0;
    let tReachMin = null, tReachAvg = null, dTatReach = null, hotAt = null, Eabs = 0, evap = 0, on = true;
    const rec = (t) => {
      const avg = T.reduce((s, ti, i) => s + ti * wts[i], 0) / wsum;
      const mn = Math.min(...T), mx = Math.max(...T);
      out.t.push(t); out.Tmin.push(mn); out.Tmax.push(mx); out.Tavg.push(avg); out.Tc.push(T[cIdx]); out.Ts.push(T[n - 1]);
      return { avg, mn, mx };
    };
    rec(0);
    for (let s = 1; s <= nSteps; s++) {
      const q = T.map((ti, i) => on ? qOf(ti, i) : 0);
      const Tn = T.slice();
      for (let i = 0; i < n; i++) {
        let lap;
        if (o.geom === 'slab') {
          const Tl = i === 0 ? T[1] - 2 * dx * o.h / o.k * (T[0] - o.Tinf) : T[i - 1];
          const Tr = i === n - 1 ? T[n - 2] - 2 * dx * o.h / o.k * (T[n - 1] - o.Tinf) : T[i + 1];
          lap = (Tl - 2 * T[i] + Tr) / (dx * dx);
        } else {
          if (i === 0) lap = 4 * (T[1] - T[0]) / (dx * dx);
          else {
            const Tr = i === n - 1 ? T[n - 2] - 2 * dx * o.h / o.k * (T[n - 1] - o.Tinf) : T[i + 1];
            lap = (T[i - 1] - 2 * T[i] + Tr) / (dx * dx) + (Tr - T[i - 1]) / (2 * dx * x[i]);
          }
        }
        Tn[i] = T[i] + dt * (alpha * lap + q[i] / (o.rho * o.cp));
        if (Tn[i] > o.Tb) { evap += (Tn[i] - o.Tb) * o.cp / 2.257e6 * wts[i] / wsum; Tn[i] = o.Tb; }   // kg water / kg product
      }
      Eabs += dt * q.reduce((a, qi, i) => a + qi * wts[i], 0) / wsum;   // J/m³
      T = Tn;
      if (s % every === 0 || s === nSteps) {
        const st = rec(s * dt);
        if (tReachMin === null && st.mn >= o.Tt) { tReachMin = s * dt; dTatReach = st.mx - st.mn; hotAt = T.indexOf(st.mx); out.reachProfile = T.slice(); out.evapAtReach = evap; if (o.stop) on = false; }
        if (tReachAvg === null && st.avg >= o.Tt) tReachAvg = s * dt;
      }
      if (!isFinite(T[0]) || Math.max(...T) > 400) { out.unstable = true; break; }
    }
    out.final = T.slice();
    out.qProfile0 = x.map((_, i) => qOf(o.T0, i));
    out.qProfileEnd = T.map((ti, i) => qOf(ti, i));
    Object.assign(out, { tReachMin, tReachAvg, dTatReach, hotAt, Eabs, cIdx, dt, evap });
    return out;
  }

  window.emRun = function () {
    let o, r;
    const msg = $('em_msg');
    try { o = inputs(); r = simulate(o); }
    catch (e) { msg.innerHTML = `<div class="status-warn">${e.message}</div>`; return; }
    lastEM = { o, r };
    const n = r.x.length;
    const qAvg0 = r.qProfile0.reduce((a, b) => a + b, 0) / n;
    const rate0 = qAvg0 / (o.rho * o.cp);
    const Pprod = qAvg0 * o.mass / o.rho;                       // W bij starttemperatuur
    const ePerKg = r.Eabs / o.rho / 1000;                      // kJ/kg tot einde simulatie
    const eNeed = o.cp * (o.Tt - o.T0) / 1000;                 // kJ/kg ideaal
    const tIdeal = eNeed * 1000 / (qAvg0 / o.rho);
    const m = [];
    if (r.unstable) m.push(['warn', 'Simulatie afgebroken: temperatuur boven 400 °C (thermische runaway). Verlaag de veldsterkte of de temperatuurcoëfficiënt.']);
    if (r.tReachMin === null) m.push(['warn', `Het koudste punt bereikt ${f(o.Tt, 0)} °C niet binnen ${f(o.tmax, 0)} s (laagste eindtemperatuur ${f(Math.min(...r.final), 1)} °C).`]);
    else if (r.dTatReach > 5) m.push(['warn', `Ongelijkmatig: als het koudste punt ${f(o.Tt, 0)} °C haalt, is het warmste punt ${f(r.dTatReach, 1)} °C warmer (${r.hotAt === r.cIdx ? 'in de kern' : r.hotAt === n - 1 || r.hotAt === 0 ? 'aan het oppervlak' : 'binnenin'}).`]);
    else m.push(['success', `Gelijkmatige verwarming: temperatuurverschil ${f(r.dTatReach, 1)} °C als het koudste punt de doeltemperatuur haalt.`]);
    if (o.mode !== 'ohmic' && o.dist === 'uniform' && r.Dp < o.L) m.push(['info', `De vermogensindringdiepte (${f(r.Dp * 1000, 1)} mm) is kleiner dan de productafmeting: kies "exponentieel vanaf het oppervlak" voor een realistischer beeld.`]);
    if (r.evap > 0.001) m.push(['warn', `Het oppervlak of de hete plek bereikt het kookpunt (${f(o.Tb, 0)} °C): ${f(r.evap * 100, 2)} % van de massa verdampt${r.evapAtReach !== undefined ? ` (${f(r.evapAtReach * 100, 2)} % tot het doel)` : ''}. Verlaag het vermogen of verwarm met pulsen.`]);
    if (o.mode === 'ohmic' && o.E > 5000) m.push(['info', `Veldsterkte ${f(o.E / 100, 0)} V/cm: boven ca. 50 V/cm ontstaat kans op vonkoverslag en elektrodecorrosie.`]);
    msg.innerHTML = m.map(([c, t]) => `<div class="status-${c}">${t}</div>`).join('');

    const card = (val, label, unit) => `<div class="result-box"><div class="value">${val}</div><div class="label">${label}</div><div class="unit">${unit}</div></div>`;
    $('em_grid').innerHTML =
      card(f(qAvg0 / 1e6, 2), 'Vermogensdichtheid (start)', 'MW/m³') +
      card(f(rate0 * 60, 1), 'Opwarmsnelheid (start, adiabatisch)', '°C/min') +
      card(r.tReachMin === null ? '> ' + f(o.tmax, 0) : f(r.tReachMin, 0), 'Tijd koudste punt → doel', 's') +
      card(r.tReachAvg === null ? '–' : f(r.tReachAvg, 0), 'Tijd gemiddelde → doel', 's') +
      card(r.dTatReach === null ? '–' : f(r.dTatReach, 1), 'ΔT max−min bij doel', '°C') +
      card(f(Pprod / o.eff / 1000, 2), 'Generatorvermogen (start)', 'kW');
    const rows = [
      ['Veldsterkte E', f(o.E, 0) + ' (' + f(o.E / 100, 1) + ' V/cm)', 'V/m'],
      o.mode === 'ohmic' ? ['Geleidbaarheid σ bij 25 °C / temperatuurcoëfficiënt', f(o.sigma, 3) + ' / ' + f(o.mSig * 100, 1), 'S/m / %/K'] : ['Frequentie', f(o.fHz / 1e6, 2), 'MHz'],
      o.mode === 'ohmic' ? ['Stroomdichtheid (start)', f(o.sigma * (1 + o.mSig * (o.T0 - 25)) * o.E, 0), 'A/m²'] : ['Verliesfactor tan δ = ε″/ε′', f(o.e2 / o.e1, 3), '–'],
      o.mode === 'ohmic' ? ['Indringdiepte', 'n.v.t. (volumetrisch)', ''] : ['Vermogensindringdiepte D_p', f(r.Dp * 1000, 1), 'mm'],
      ['Vermogensdichtheid start (gem.)', f(qAvg0 / 1e3, 0), 'kW/m³'],
      ['Specifiek vermogen start', f(qAvg0 / o.rho, 0), 'W/kg'],
      ['Ideale opwarmtijd (gem., zonder verlies, zonder T-effect)', f(tIdeal, 0), 's'],
      ['Benodigde energie ' + f(o.T0, 0) + ' → ' + f(o.Tt, 0) + ' °C', f(eNeed, 1), 'kJ/kg'],
      ['Geabsorbeerde energie tot einde simulatie', f(ePerKg, 1), 'kJ/kg'],
      ['Product / generatorvermogen (start)', f(Pprod / 1000, 2) + ' / ' + f(Pprod / o.eff / 1000, 2), 'kW'],
      ['Verdampt water (kookpunt ' + f(o.Tb, 0) + ' °C)', f(r.evap * 100, 2), '% van massa'],
      ['Thermische diffusiviteit α', (o.k / (o.rho * o.cp)).toExponential(3), 'm²/s'],
      ['Tijdstap', f(r.dt * 1000, 2), 'ms']
    ];
    $('em_body').innerHTML = rows.map(([a, b, c]) => `<tr><td>${a}</td><td>${b}</td><td>${c}</td></tr>`).join('');
    draw(o, r);
  };

  function draw(o, r) {
    const cc = window.ThemeManager ? ThemeManager.getChartColors() : { grid: 'rgba(148,163,184,0.15)', text: '#94a3b8' };
    const ax = (t) => ({ title: { display: true, text: t, color: cc.text }, ticks: { color: cc.text }, grid: { color: cc.grid } });
    const pts = arr => r.t.map((t, i) => ({ x: t, y: arr[i] }));
    if (chT) chT.destroy();
    chT = new Chart($('em_chT'), {
      type: 'line',
      data: { datasets: [
        { label: 'Warmste punt', data: pts(r.Tmax), borderColor: '#e74c3c', borderWidth: 2, pointRadius: 0 },
        { label: 'Gemiddeld', data: pts(r.Tavg), borderColor: '#e67e22', borderWidth: 2, pointRadius: 0 },
        { label: 'Koudste punt', data: pts(r.Tmin), borderColor: '#3498db', borderWidth: 2, pointRadius: 0 },
        { label: 'Doel', data: [{ x: 0, y: o.Tt }, { x: r.t[r.t.length - 1], y: o.Tt }], borderColor: '#2ecc71', borderDash: [6, 5], borderWidth: 1.5, pointRadius: 0 }
      ] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
        interaction: { mode: 'nearest', axis: 'x', intersect: false },
        plugins: { legend: { labels: { color: cc.text } }, tooltip: { callbacks: { title: c => f(c[0].parsed.x, 0) + ' s', label: c => `${c.dataset.label}: ${f(c.parsed.y, 1)} °C` } } },
        scales: { x: { type: 'linear', ...ax('Tijd (s)') }, y: ax('Temperatuur (°C)') } }
    });
    const xl = o.geom === 'slab' ? 'Positie x (mm)' : 'Straal r (mm)';
    const prof = r.reachProfile || r.final;
    if (chP) chP.destroy();
    chP = new Chart($('em_chP'), {
      type: 'line',
      data: { datasets: [
        { label: r.reachProfile ? 'Temperatuur als koudste punt doel haalt' : 'Temperatuur aan het einde', data: r.x.map((x, i) => ({ x: x * 1000, y: prof[i] })), borderColor: '#e67e22', borderWidth: 2, pointRadius: 0 },
        { label: 'Vermogen bij start (kW/m³)', data: r.x.map((x, i) => ({ x: x * 1000, y: r.qProfile0[i] / 1000 })), borderColor: '#9b59b6', borderWidth: 2, borderDash: [5, 4], pointRadius: 0, yAxisID: 'y2' }
      ] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
        plugins: { legend: { labels: { color: cc.text } } },
        scales: { x: { type: 'linear', ...ax(xl) }, y: ax('Temperatuur (°C)'), y2: { position: 'right', min: 0, ...ax('kW/m³'), grid: { drawOnChartArea: false } } } }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (!$('em_mode')) return;
    window.emPreset('ohmic');
    new MutationObserver(() => { if (lastEM && $('tab-em').classList.contains('active')) draw(lastEM.o, lastEM.r); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  });
})();
