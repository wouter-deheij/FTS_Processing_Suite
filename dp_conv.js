/* ============================================================
   Droogproces — tabblad Convectief drogen (luchtzijde → droogtijd)
   Constante-snelheidsperiode: warmteoverdracht-gelimiteerd bij de natteboltemperatuur
   Afnemende periode: Fick-diffusie (meertermsreeks) vanaf het kritisch vochtgehalte
   Gebaseerd op Processing_tools/Convective_Drying, met psychrometrie uit lib/psychro.js
   ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const charts = {};
  let last = null;
  const BESSEL0 = [2.40483, 5.52008, 8.65373, 11.79153, 14.93092, 18.07106, 21.21164, 24.35247, 27.49348, 30.63461];

  const PRESETS = {
    apple:  { geom: 'slab2', L: 0.005, rhoDs: 160, w0: 85, wc: 70, weq: 4, wf: 12, D: 6e-10, Ta: 65, RH: 15, u: 2.5, Lc: 0.06, area: 40 },
    pasta:  { geom: 'cyl', L: 0.0018, rhoDs: 1300, w0: 31, wc: 30, weq: 6, wf: 12.5, D: 2e-11, Ta: 80, RH: 65, u: 2.0, Lc: 0.5, area: 100 },
    veg:    { geom: 'slab2', L: 0.008, rhoDs: 110, w0: 90, wc: 80, weq: 5, wf: 8, D: 1.5e-9, Ta: 70, RH: 10, u: 1.5, Lc: 0.01, area: 60 },
    herbs:  { geom: 'slab2', L: 0.0008, rhoDs: 150, w0: 80, wc: 65, weq: 6, wf: 10, D: 3e-11, Ta: 40, RH: 25, u: 1.0, Lc: 0.03, area: 80 }
  };

  function v(id) { const x = parseFloat($(id).value); if (!isFinite(x)) throw new Error('Ongeldige invoer: ' + ($(id).closest('.form-group')?.querySelector('label')?.textContent || id)); return x; }
  const f = (x, d = 2) => isFinite(x) ? x.toFixed(d) : '–';
  const db = w => w / (100 - w);                       // %nat → kg/kg ds

  window.cvPreset = function (k) {
    const p = PRESETS[k];
    Object.entries({ Ea: 30, ...p }).forEach(([key, val]) => { const el = $('cv_' + key); if (el) el.value = val; });
    window.cvRun();
  };

  function air(TC) {
    const T = TC + 273.15;
    const mu = 1.716e-5 * Math.pow(T / 273.15, 1.5) * (273.15 + 110.4) / (T + 110.4);
    const k = 0.0241 * Math.pow(T / 273.15, 0.9);
    const rho = 101325 / (287.05 * T);
    const cp = 1007;
    return { mu, k, rho, cp, Pr: mu * cp / k };
  }
  function hFlatPlate(TC, u, Lc) {
    const a = air(TC), Re = a.rho * u * Lc / a.mu;
    const Nu = Re < 5e5 ? 0.664 * Math.sqrt(Re) * Math.cbrt(a.Pr) : (0.037 * Math.pow(Re, 0.8) - 871) * Math.cbrt(a.Pr);
    return { h: Nu * a.k / Lc, Re, Nu, a, corr: 'vlakke plaat' };
  }
  // dwarsstroming langs een cilinder (Churchill–Bernstein), karakteristieke lengte = diameter
  function hCylinder(TC, u, D) {
    const a = air(TC), Re = a.rho * u * D / a.mu, Pr = a.Pr;
    const Nu = 0.3 + 0.62 * Math.sqrt(Re) * Math.cbrt(Pr) / Math.pow(1 + Math.pow(0.4 / Pr, 2 / 3), 0.25) * Math.pow(1 + Math.pow(Re / 282000, 5 / 8), 0.8);
    return { h: Nu * a.k / D, Re, Nu, a, corr: 'cilinder (Churchill–Bernstein)' };
  }
  // vochtverhouding MR(t) in de afnemende periode (Crank, meertermsreeks)
  function MR(geom, D, l, t) {
    let s = 0;
    if (geom === 'cyl') for (const b of BESSEL0) s += 4 / (b * b) * Math.exp(-b * b * D * t / (l * l));
    else for (let n = 0; n < 30; n++) { const k = (2 * n + 1) * Math.PI / 2; s += 2 / (k * k) * Math.exp(-k * k * D * t / (l * l)); }
    return Math.min(1, s);
  }
  function tForMR(geom, D, l, target) {
    if (target >= 1) return 0;
    let lo = 0, hi = 1;
    while (MR(geom, D, l, hi) > target && hi < 1e9) hi *= 2;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (MR(geom, D, l, m) > target) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }

  function model(o) {
    // D_eff volgt Arrhenius rond de ingevoerde luchttemperatuur (product ≈ lucht in de afnemende periode)
    const Tref = o.Tref ?? o.Ta;
    o = { ...o, D: o.D * Math.exp(-o.Ea * 1000 / 8.314 * (1 / (o.Ta + 273.15) - 1 / (Tref + 273.15))) };
    const st = Psychro.state({ T: o.Ta, RH: o.RH });
    const Twb = st.Twb;
    const ht = o.geom === 'cyl' ? hCylinder((o.Ta + Twb) / 2, o.u, o.L) : hFlatPlate((o.Ta + Twb) / 2, o.u, o.Lc);
    const lam = (2501 - 2.361 * Twb) * 1000;
    const Nc = ht.h * (o.Ta - Twb) / lam;                       // kg/(m²·s) per blootgesteld oppervlak
    // droge stof per blootgesteld oppervlak en diffusielengte
    let msA, l;
    if (o.geom === 'slab1') { msA = o.rhoDs * o.L; l = o.L; }             // één zijde open (tray)
    else if (o.geom === 'slab2') { msA = o.rhoDs * o.L / 2; l = o.L / 2; } // beide zijden open (band, rooster)
    else { msA = o.rhoDs * o.L / 4; l = o.L / 2; }                          // cilinder met diameter L: V/A = R/2 = L/4, diffusiestraal L/2
    const X0 = db(o.w0), Xc = db(o.wc), Xe = db(o.weq), Xf = db(o.wf);
    const tc = Math.max(0, msA * (X0 - Xc) / Nc);
    const mrF = (Xf - Xe) / (Xc - Xe);
    const tf = tForMR(o.geom === 'cyl' ? 'cyl' : 'slab', o.D, l, mrF);
    // curves
    const ttot = tc + tf, tEnd = Math.max(ttot * 1.25, tc * 1.5, 60);
    const pts = [];
    const N = 300;
    for (let i = 0; i <= N; i++) {
      const t = tEnd * i / N;
      let X, rate;
      if (t <= tc) { X = X0 - Nc * t / msA; rate = Nc; }
      else {
        const tt = t - tc;
        X = Xe + (Xc - Xe) * MR(o.geom === 'cyl' ? 'cyl' : 'slab', o.D, l, tt);
        const dtt = Math.max(tt * 1e-3, 1e-3);
        const X2 = Xe + (Xc - Xe) * MR(o.geom === 'cyl' ? 'cyl' : 'slab', o.D, l, tt + dtt);
        rate = Math.min(Nc, Math.max(0, (X - X2) / dtt * msA));
      }
      const Tp = o.Ta - (o.Ta - Twb) * rate / Nc;                // quasi-stationaire energiebalans
      pts.push({ t, X, w: X / (1 + X) * 100, rate, Tp });
    }
    return { st, Twb, ht, lam, Nc, msA, l, X0, Xc, Xe, Xf, tc, tf, ttot, pts };
  }

  function inputs() {
    const o = { geom: $('cv_geom').value };
    ['L', 'rhoDs', 'w0', 'wc', 'weq', 'wf', 'D', 'Ea', 'Ta', 'RH', 'u', 'Lc', 'area'].forEach(k => o[k] = v('cv_' + k));
    if (o.Ea < 0) throw new Error('De activeringsenergie kan niet negatief zijn.');
    if (o.L <= 0 || o.rhoDs <= 0 || o.D <= 0 || o.u <= 0 || o.Lc <= 0) throw new Error('Afmeting, dichtheid, diffusiecoëfficiënt, luchtsnelheid en lengte moeten groter dan 0 zijn.');
    if (!(o.w0 > o.wf && o.wf > o.weq && o.weq >= 0 && o.w0 < 100)) throw new Error('Vereist: begin > eind > evenwicht ≥ 0 % (nat).');
    if (!(o.wc <= o.w0 && o.wc > o.wf)) throw new Error('Het kritisch vochtgehalte moet tussen eind- en beginvocht liggen.');
    if (o.RH < 0 || o.RH >= 100) throw new Error('RV tussen 0 en 100 %.');
    return o;
  }
  const hm = s => s >= 3600 ? f(s / 3600, 2) + ' h' : f(s / 60, 1) + ' min';

  window.cvRun = function () {
    let o, r;
    try { o = inputs(); r = model(o); }
    catch (e) { $('cv_msg').innerHTML = `<div class="status-warn">${e.message}</div>`; return; }
    last = { o, r };
    const m = [];
    const evAvg = r.msA * (r.X0 - r.Xf) / r.ttot * 3600;                // kg/(m²·h)
    const prodDry = o.geom === 'cyl' ? NaN : o.area * o.rhoDs * o.L;   // kg ds per batch: laag met dikte L op het beladen oppervlak
    const Bi_m = r.Nc * r.l / (o.D * o.rhoDs * (r.X0 - r.Xe));          // indicatie: extern / intern
    if (r.tf > 4 * r.tc) m.push(['info', `De afnemende periode bepaalt de droogtijd (${f(r.tf / r.ttot * 100, 0)} %): luchtsnelheid of -temperatuur helpt weinig; dunner snijden wel (tijd ∝ dikte²).`]);
    else if (r.tc > r.tf) m.push(['info', `De constante-snelheidsperiode overheerst (${f(r.tc / r.ttot * 100, 0)} %): hogere luchtsnelheid, temperatuur of drogere lucht verkort de droogtijd direct.`]);
    if (o.u > 5) m.push(['warn', 'Luchtsnelheid boven 5 m/s: kans op meesleuren van licht product en hoge ventilatorenergie.']);
    if (r.ht.Re > 5e5) m.push(['info', `Turbulente grenslaag (Re = ${f(r.ht.Re, 0)}).`]);
    const eq = Psychro.state({ T: o.Ta, RH: o.RH });
    $('cv_msg').innerHTML = m.map(([c, t]) => `<div class="status-${c === 'warn' ? 'warn' : 'info'}">${t}</div>`).join('');
    const card = (val, label, unit) => `<div class="result-box"><div class="value">${val}</div><div class="label">${label}</div><div class="unit">${unit}</div></div>`;
    $('cv_grid').innerHTML =
      card(hm(r.ttot), 'Totale droogtijd', '') +
      card(hm(r.tc), 'Constante snelheid', '') +
      card(hm(r.tf), 'Afnemende snelheid', '') +
      card(f(r.Nc * 3600, 2), 'Droogsnelheid (constant)', 'kg/(m²·h)') +
      card(f(r.Twb, 1), 'Natteboltemperatuur', '°C') +
      card(f(r.ht.h, 1), 'Warmteoverdrachtscoëff. h', 'W/(m²·K)');
    const rows = [
      ['Lucht: x / dauwpunt', f(eq.x, 2) + ' g/kg / ' + f(eq.Tdp, 1) + ' °C', ''],
      ['Reynolds / Nusselt (' + r.ht.corr + ')', f(r.ht.Re, 0) + ' / ' + f(r.ht.Nu, 1), '–'],
      ['Verdampingswarmte bij natte bol', f(r.lam / 1000, 0), 'kJ/kg'],
      ['Droge stof per blootgesteld oppervlak', f(r.msA, 3), 'kg ds/m²'],
      ['Diffusielengte', f(r.l * 1000, 2), 'mm'],
      ['X begin / kritisch / eind / evenwicht', [r.X0, r.Xc, r.Xf, r.Xe].map(x => f(x, 3)).join(' / '), 'kg/kg ds'],
      ['Gemiddelde verdamping over de droogtijd', f(evAvg, 2), 'kg/(m²·h)'],
      ['Massa-Biot (extern/intern, indicatief)', f(Bi_m, 2), '–'],
      ['Producttemperatuur einde', f(r.pts.find(p => p.t >= r.ttot)?.Tp ?? o.Ta, 1), '°C'],
      ['Droog product per batch (' + f(o.area, 0) + ' m²)', f(prodDry * (1 + r.Xf), 1), 'kg'],
      ['Water verdampt per batch', f(prodDry * (r.X0 - r.Xf), 1), 'kg']
    ];
    $('cv_body').innerHTML = rows.map(([a, b, c]) => `<tr><td>${a}</td><td>${b}</td><td>${c}</td></tr>`).join('');
    draw(o, r);
  };

  function draw(o, r) {
    const cc = window.ThemeManager ? ThemeManager.getChartColors() : { grid: 'rgba(148,163,184,0.15)', text: '#94a3b8' };
    const ax = t => ({ title: { display: true, text: t, color: cc.text }, ticks: { color: cc.text }, grid: { color: cc.grid } });
    const useH = r.ttot > 3 * 3600, tk = useH ? 3600 : 60, tl = useH ? 'Tijd (h)' : 'Tijd (min)';
    const mk = (id, cfg) => { if (charts[id]) charts[id].destroy(); charts[id] = new Chart($(id), cfg); };
    const base = { responsive: true, maintainAspectRatio: false, animation: false, parsing: false, interaction: { mode: 'nearest', axis: 'x', intersect: false }, plugins: { legend: { labels: { color: cc.text } } } };
    mk('cv_ch1', { type: 'line', data: { datasets: [
        { label: 'Vochtgehalte (% nat)', data: r.pts.map(p => ({ x: p.t / tk, y: p.w })), borderColor: '#3498db', borderWidth: 2, pointRadius: 0 },
        { label: 'Eindvocht', data: [{ x: 0, y: o.wf }, { x: r.pts[r.pts.length - 1].t / tk, y: o.wf }], borderColor: '#2ecc71', borderDash: [6, 5], borderWidth: 1.5, pointRadius: 0 },
        { label: 'Producttemperatuur (°C)', data: r.pts.map(p => ({ x: p.t / tk, y: p.Tp })), borderColor: '#e67e22', borderWidth: 2, pointRadius: 0, yAxisID: 'y2' }
      ] }, options: { ...base, scales: { x: { type: 'linear', ...ax(tl) }, y: { min: 0, ...ax('Vocht (% nat)') }, y2: { position: 'right', ...ax('°C'), grid: { drawOnChartArea: false } } } } });
    mk('cv_ch2', { type: 'line', data: { datasets: [
        { label: 'Droogsnelheid (kg/(m²·h))', data: r.pts.map(p => ({ x: p.X, y: p.rate * 3600 })), borderColor: '#9b59b6', borderWidth: 2, pointRadius: 0 }
      ] }, options: { ...base, interaction: { mode: 'nearest', intersect: false }, scales: { x: { type: 'linear', reverse: false, ...ax('Vochtgehalte X (kg/kg ds)') }, y: { min: 0, ...ax('kg/(m²·h)') } } } });
    // gevoeligheid: droogtijd vs luchttemperatuur bij 3 snelheden
    const temps = []; for (let T = Math.max(30, Math.round(o.Ta - 40)); T <= o.Ta + 40; T += 5) temps.push(T);
    const W = r.st.W;   // zelfde buitenlucht, alleen anders verwarmd
    const ds = [0.5, 1, 2].map((fu, i) => ({
      label: `u = ${f(o.u * fu, 1)} m/s`, borderColor: ['#3498db', '#e67e22', '#2ecc71'][i], borderWidth: 2, pointRadius: 2,
      data: temps.map(T => { try { const q = model({ ...o, Tref: o.Ta, Ta: T, RH: Psychro.fromTW(T, W).RH, u: o.u * fu }); return { x: T, y: q.ttot / tk }; } catch (e) { return null; } }).filter(Boolean)
    }));
    mk('cv_ch3', { type: 'line', data: { datasets: ds }, options: { ...base, scales: { x: { type: 'linear', ...ax('Luchttemperatuur (°C), zelfde absolute vochtigheid') }, y: { min: 0, ...ax('Droogtijd ' + (useH ? '(h)' : '(min)')) } } } });
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (!$('cv_geom') || !window.Psychro) return;
    window.cvPreset('apple');
    new MutationObserver(() => { if (last && $('tab7').classList.contains('active')) draw(last.o, last.r); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  });
})();
