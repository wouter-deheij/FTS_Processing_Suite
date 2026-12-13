/* ============================================================
   Warmtewisselaar Rekentool — onderdeel Wervelbed (fluid bed)
   Fluïdisatie (Wen & Yu, Haider–Levenspiel, Geldart), gas–deeltje-warmteoverdracht (Gunn 1978),
   bed–wand / ingebouwde buizen (Zabrodsky h_max), drukval (Ergun / bedgewicht) en ventilatorvermogen.
   Gebaseerd op Processing_tools/Heat_Transfer_Coefficient (fluid-bed snelle schatting), uitgewerkt.
   ============================================================ */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const G = 9.81;
  let chart = null, last = null;

  const PRESETS = {
    sugar:  { dp: 500, rhoP: 1590, cpP: 1.25, phi: 0.85, emf: 0.45, Tg: 90, U: 0.8, Hmf: 0.25, Abed: 3, Atube: 8, hi: 6000, Tm: 140, Tbed: 60 },
    powder: { dp: 180, rhoP: 1150, cpP: 1.6, phi: 0.8, emf: 0.50, Tg: 75, U: 0.45, Hmf: 0.15, Abed: 4, Atube: 0, hi: 3000, Tm: 90, Tbed: 50 },
    peas:   { dp: 7000, rhoP: 1050, cpP: 3.3, phi: 0.95, emf: 0.40, Tg: -32, U: 4.5, Hmf: 0.10, Abed: 6, Atube: 0, hi: 3000, Tm: -35, Tbed: -18 },
    starch: { dp: 15, rhoP: 1500, cpP: 1.3, phi: 0.8, emf: 0.55, Tg: 60, U: 0.05, Hmf: 0.3, Abed: 2, Atube: 0, hi: 3000, Tm: 90, Tbed: 50 }
  };
  const f = (x, d = 2) => !isFinite(x) ? '–' : (x !== 0 && Math.abs(x) < Math.pow(10, -d) * 5 ? x.toExponential(2) : x.toFixed(d));
  function v(id) { const x = parseFloat($(id).value); if (!isFinite(x)) throw new Error('Ongeldige invoer: ' + ($(id).closest('.field')?.querySelector('label')?.textContent || id)); return x; }

  function gas(TC) {
    const T = TC + 273.15;
    return { mu: 1.716e-5 * Math.pow(T / 273.15, 1.5) * (273.15 + 110.4) / (T + 110.4), k: 0.0241 * Math.pow(T / 273.15, 0.9), rho: 101325 / (287.05 * T), cp: 1006 };
  }

  function calc(o) {
    const g = gas(o.Tg), dp = o.dp * 1e-6, d = o.rhoP - g.rho, Pr = g.mu * g.cp / g.k;
    const Ar = g.rho * d * G * dp ** 3 / g.mu ** 2;
    const Remf = Math.sqrt(33.7 ** 2 + 0.0408 * Ar) - 33.7;           // Wen & Yu
    const Umf = Remf * g.mu / (g.rho * dp);
    const ds = Math.cbrt(Ar);                                           // Haider & Levenspiel
    const us = 1 / (18 / ds ** 2 + (2.335 - 1.744 * o.phi) / Math.sqrt(ds));
    const Ut = us * Math.cbrt(g.mu * d * G / g.rho ** 2);
    const Ret = g.rho * Ut * dp / g.mu;
    const n = (4.7 + 0.41 * Ret ** 0.75) / (1 + 0.175 * Ret ** 0.75);   // Rowe (Richardson–Zaki)
    const eps = U => U <= Umf ? o.emf : Math.min(0.99, Math.max(o.emf, Math.pow(U / Ut, 1 / n)));
    const dPbed = (1 - o.emf) * d * G * o.Hmf;                          // bedgewicht per oppervlak
    const ergun = U => (150 * g.mu * U * (1 - o.emf) ** 2 / (o.emf ** 3 * (o.phi * dp) ** 2) + 1.75 * g.rho * U * U * (1 - o.emf) / (o.emf ** 3 * o.phi * dp)) * o.Hmf;
    const dP = U => Math.min(ergun(U), dPbed);
    const gunn = U => {                                                 // Gunn (1978)
      const e = eps(U), Re = g.rho * U * dp / g.mu;
      const Nu = (7 - 10 * e + 5 * e * e) * (1 + 0.7 * Re ** 0.2 * Math.cbrt(Pr)) + (1.33 - 2.4 * e + 1.2 * e * e) * Re ** 0.7 * Math.cbrt(Pr);
      return { Nu, Re, h: Nu * g.k / dp, e };
    };
    const gp = gunn(o.U);
    const a = 6 * (1 - gp.e) / (o.phi * dp);                            // m²/m³
    const z95 = 3 * g.rho * g.cp * o.U / (gp.h * a);                    // gas binnen 5 % van bed-T
    const tau = o.rhoP * o.cpP * 1000 * dp / (6 * gp.h);
    const hmax = 35.8 * o.rhoP ** 0.2 * g.k ** 0.6 * dp ** -0.36;       // Zabrodsky
    const r = o.U / Umf;
    const hbw = r < 1 ? NaN : hmax * (r < 1.5 ? 0.5 + 0.6 * (r - 1) : r <= 8 ? 0.8 : Math.max(0.65, 0.8 - 0.0375 * (r - 8)));   // continu: 0,5 bij U_mf → 0,8 → 0,65
    const Uo = o.Atube > 0 && isFinite(hbw) ? 1 / (1 / hbw + 1 / o.hi) : NaN;
    const Q = Uo * o.Atube * (o.Tm - o.Tbed);
    const Vg = o.U * o.Abed * 3600;
    const dPdist = Math.max(0.3 * dPbed, 1000);
    const Pfan = (dP(o.U) + dPdist) * Vg / 3600 / 0.65;
    const Hexp = o.Hmf * (1 - o.emf) / (1 - gp.e);
    // Geldart (indicatief, Δρ in g/cm³, dp in µm)
    const dr = d / 1000, du = o.dp;
    const geldart = du < 30 ? 'C (cohesief)' : dr * du < 225 ? 'A (beluchtbaar)' : dr * du * du > 1e6 ? 'D (spoutend, grof)' : 'B (bellend)';
    return { g, Pr, Ar, Umf, Ut, Ret, n, eps, dPbed, dP, gunn, gp, a, z95, tau, hmax, hbw, Uo, Q, Vg, dPdist, Pfan, Hexp, geldart, r };
  }

  window.fbPreset = function (k) {
    Object.entries(PRESETS[k]).forEach(([key, val]) => { const el = $('fb_' + key); if (el) el.value = val; });
    window.fbRun();
  };

  window.fbRun = function () {
    let o, r;
    try {
      o = {};
      ['dp', 'rhoP', 'cpP', 'phi', 'emf', 'Tg', 'U', 'Hmf', 'Abed', 'Atube', 'hi', 'Tm', 'Tbed'].forEach(k => o[k] = v('fb_' + k));
      if (o.dp <= 0 || o.rhoP <= 0 || o.U <= 0 || o.Hmf <= 0 || o.Abed <= 0) throw new Error('Deeltjesgrootte, dichtheid, gassnelheid, bedhoogte en bedoppervlak moeten groter dan 0 zijn.');
      if (!(o.phi > 0.3 && o.phi <= 1)) throw new Error('Sfericiteit tussen 0,3 en 1.');
      if (!(o.emf > 0.3 && o.emf < 0.7)) throw new Error('ε_mf ligt normaal tussen 0,35 en 0,6.');
      r = calc(o);
    } catch (e) { $('fb_msg').innerHTML = `<div class="warn-box">⚠️ ${e.message}</div>`; return; }
    last = { o, r };
    const m = [];
    if (r.r < 1) m.push(`Gassnelheid onder het minimum fluïdisatiepunt (U/U<sub>mf</sub> = ${f(r.r, 2)}): het bed ligt stil (vast bed). Verhoog de snelheid tot ca. ${f(2 * r.Umf, 2)}–${f(4 * r.Umf, 2)} m/s.`);
    if (o.U > r.Ut) m.push(`Gassnelheid boven de valsnelheid (U<sub>t</sub> = ${f(r.Ut, 2)} m/s): deeltjes worden meegesleurd (pneumatisch transport). Fijne fractie verlaat het bed; cycloon nodig.`);
    else if (o.U > 0.5 * r.Ut) m.push(`Gassnelheid boven de helft van de valsnelheid: verhoogd stofverlies van de fijne fractie.`);
    if (r.geldart.startsWith('C')) m.push('Geldart C: cohesief poeder fluïdiseert slecht (kanaalvorming). Gebruik vibratie, roerwerk of een ander droogprincipe.');
    if (r.geldart.startsWith('D')) m.push('Geldart D: grof product; spouted bed of hoge snelheid (zoals IQF-vriezen) is gebruikelijk. Bedhomogeniteit is lager.');
    $('fb_msg').innerHTML = m.map(t => `<div class="warn-box">⚠️ ${t}</div>`).join('') || '<div class="info-box">Bed gefluïdiseerd binnen een normaal werkgebied.</div>';
    const box = (lab, val, unit, warn) => `<div class="result-box${warn ? ' warn' : ''}"><div class="label">${lab}</div><div class="value">${val}</div><div class="unit-label">${unit}</div></div>`;
    $('fb_grid').innerHTML =
      box('U<sub>mf</sub>', f(r.Umf, 3), 'm/s') + box('U / U<sub>mf</sub>', f(r.r, 1), '–', r.r < 1.2) +
      box('Valsnelheid U<sub>t</sub>', f(r.Ut, 2), 'm/s', o.U > r.Ut) + box('Geldart', r.geldart.split(' ')[0], r.geldart.split(' ').slice(1).join(' ')) +
      box('h gas–deeltje', f(r.gp.h, 0), 'W/m²K') + box('h bed–wand', f(r.hbw, 0), 'W/m²K') +
      box('Drukval bed', f(r.dP(o.U) / 1000, 2), 'kPa') + box('Ventilator', f(r.Pfan / 1000, 1), 'kW');
    const rows = [
      ['Gas: ρ / μ / k (bij ' + f(o.Tg, 0) + ' °C)', f(r.g.rho, 3) + ' / ' + f(r.g.mu * 1e6, 2) + ' / ' + f(r.g.k, 4), 'kg/m³ / µPa·s / W/mK'],
      ['Archimedesgetal Ar', r.Ar.toExponential(3), '–'],
      ['Re<sub>mf</sub> (Wen & Yu)'.replace(/<[^>]+>/g, ''), f(r.Umf * r.g.rho * o.dp * 1e-6 / r.g.mu, 2), '–'],
      ['Minimale fluïdisatiesnelheid U_mf', f(r.Umf, 4), 'm/s'],
      ['Valsnelheid U_t (Haider & Levenspiel) / Re_t', f(r.Ut, 3) + ' / ' + f(r.Ret, 1), 'm/s / –'],
      ['Porositeit bij bedrijf / bedhoogte geëxpandeerd', f(r.gp.e, 3) + ' / ' + f(r.Hexp, 3), '– / m'],
      ['Bedgewicht-drukval / verdeelplaat (aanname)', f(r.dPbed, 0) + ' / ' + f(r.dPdist, 0), 'Pa'],
      ['Gasdebiet', f(r.Vg, 0), 'm³/h'],
      ['Ventilatorvermogen (η = 65 %)', f(r.Pfan / 1000, 2), 'kW'],
      ['Re deeltje / Nu (Gunn)', f(r.gp.Re, 1) + ' / ' + f(r.gp.Nu, 2), '–'],
      ['h gas–deeltje', f(r.gp.h, 1), 'W/m²K'],
      ['Specifiek oppervlak a / volumetrisch h·a', f(r.a, 0) + ' / ' + f(r.gp.h * r.a / 1000, 1), 'm²/m³ / kW/m³K'],
      ['Gas op bedtemperatuur na (95 %)', f(r.z95 * 1000, 1), 'mm boven verdeelplaat'],
      ['Thermische tijdconstante deeltje', f(r.tau, 2), 's'],
      ['h_max bed–wand (Zabrodsky) / ontwerpwaarde', f(r.hmax, 0) + ' / ' + f(r.hbw, 0), 'W/m²K']
    ];
    if (o.Atube > 0) rows.push(['U ingebouwde warmtewisselaar (bed + binnenzijde)', f(r.Uo, 0), 'W/m²K'], ['Vermogen ingebouwde warmtewisselaar', f(r.Q / 1000, 1), 'kW']);
    $('fb_body').innerHTML = rows.map(([a, b, c]) => `<tr><td>${a}</td><td>${b}</td><td>${c}</td></tr>`).join('');
    draw(o, r);
  };

  function draw(o, r) {
    const cc = window.ThemeManager ? ThemeManager.getChartColors() : { grid: 'rgba(148,163,184,0.15)', text: '#94a3b8' };
    const ax = t => ({ title: { display: true, text: t, color: cc.text }, ticks: { color: cc.text }, grid: { color: cc.grid } });
    const Umax = Math.max(o.U * 1.5, r.Umf * 6, 1e-3), U0 = Math.min(r.Umf / 5, o.U / 5);
    const pts = [];
    for (let i = 0; i <= 120; i++) { const U = U0 * Math.pow(Umax / U0, i / 120); pts.push({ U, dP: r.dP(U) / 1000, h: r.gunn(U).h }); }
    if (chart) chart.destroy();
    chart = new Chart($('fb_chart'), {
      type: 'line',
      data: { datasets: [
        { label: 'Drukval bed (kPa)', data: pts.map(p => ({ x: p.U, y: p.dP })), borderColor: '#e67e22', borderWidth: 2, pointRadius: 0 },
        { label: 'h gas–deeltje (W/m²K)', data: pts.map(p => ({ x: p.U, y: p.h })), borderColor: '#3498db', borderWidth: 2, pointRadius: 0, yAxisID: 'y2' },
        { label: 'U_mf', data: [{ x: r.Umf, y: 0 }, { x: r.Umf, y: r.dPbed / 1000 * 1.1 }], borderColor: '#2ecc71', borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0 },
        { label: 'Bedrijfspunt', data: [{ x: o.U, y: r.dP(o.U) / 1000 }], backgroundColor: '#e74c3c', borderColor: '#fff', pointRadius: 6, showLine: false }
      ] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
        interaction: { mode: 'nearest', axis: 'x', intersect: false },
        plugins: { legend: { labels: { color: cc.text } } },
        scales: { x: { type: 'logarithmic', ...ax('Superficiële gassnelheid U (m/s)') }, y: { min: 0, ...ax('kPa') }, y2: { position: 'right', min: 0, ...ax('W/m²K'), grid: { drawOnChartArea: false } } } }
    });
  }

  // wisselen tussen warmtewisselaar en wervelbed
  window.setHexView = function (view) {
    const cont = document.querySelector('.container');
    [...cont.children].forEach(el => {
      if (el.id === 'hexViewBar') return;
      if (el.id === 'fbPanel') el.style.display = view === 'fb' ? '' : 'none';
      else el.classList.toggle('fb-hide', view === 'fb');
    });
    document.querySelectorAll('#hexViewBar button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    if (view === 'fb') { if (!last) window.fbPreset('sugar'); else draw(last.o, last.r); }
  };

  document.addEventListener('DOMContentLoaded', () => {
    if (!$('fbPanel')) return;
    new MutationObserver(() => { if (last && $('fbPanel').style.display !== 'none') draw(last.o, last.r); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  });
})();
