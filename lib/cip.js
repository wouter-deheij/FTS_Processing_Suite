/* ============================================================
   lib/cip.js — CIP-reiniging (cleaning-in-place) voor The Processing Suite
   - Hydrauliek van het reinigingscircuit: benodigd debiet (min. snelheid in de leidingen,
     sproeibelasting in tanks), drukval (Darcy–Weisbach, Swamee–Jain), wandschuifspanning, pompvermogen
   - Programma: per stap water, chemicaliën, afvalwater, energie (medium, staal, warmteverlies) en tijd,
     met of zonder terugwinning (verloren CIP)
   - Jaarkosten inclusief warmhouden van voorraadtanks
   Eenheden: m, m³, m³/h, bar, °C, kWh, min.
   ============================================================ */
(function (root) {
  'use strict';
  // DIN 11850 reeks 2 (zuivelbuis): DN → binnendiameter (mm), wanddikte (mm)
  const DN = { 25: [26, 1.5], 32: [32, 1.5], 40: [38, 1.5], 50: [50, 1.5], 65: [66, 2], 80: [81, 2], 100: [100, 2], 125: [125, 2], 150: [150, 2] };
  // sproeiers: L/min per m tankomtrek (vuistregel) en benodigde druk (bar)
  const DEVICES = {
    static: { name: 'Statische sproeibal', lpm: 30, p: 1.5 },
    rotating: { name: 'Roterende sproeikop', lpm: 20, p: 2.5 },
    jet: { name: 'Roterende straalkop (jet)', lpm: 8, p: 5 }
  };
  const RHO_STEEL = 7900, CP_STEEL = 0.5;          // kg/m³, kJ/kgK
  function water(T) {
    const rho = 1000 * (1 - (T + 288.94) / (508929.2 * (T + 68.13)) * (T - 3.98) ** 2);
    const mu = 2.414e-5 * Math.pow(10, 247.8 / (T + 133.15));
    return { rho, mu, cp: 4.18 };
  }
  function darcy(Re, D, eps) {
    if (Re < 2300) return 64 / Re;
    const ft = 0.25 / Math.log10(eps / (3.7 * D) + 5.74 / Math.pow(Re, 0.9)) ** 2;
    if (Re > 4000) return ft;
    const w = (Re - 2300) / 1700; return (1 - w) * 64 / 2300 + w * ft;   // overgangsgebied lineair
  }

  /** c = { segs:[{name,dn,L,K}], tank:{on,V,D,device}, vmin, T, dz, dpExtra, eta, eps } */
  function hydraulics(c) {
    const pr = water(c.T), eps = c.eps ?? 1.5e-6;
    let Vp = 0, mPipe = 0, Aout = 0, Awet = 0, Amax = 0;
    c.segs.forEach(s => { const [di, t] = DN[s.dn]; const D = di / 1000; Amax = Math.max(Amax, Math.PI * D * D / 4); });
    const Qpipe = c.vmin * Amax * 3600;
    let tank = null, Qspray = 0, devP = 0;
    if (c.tank && c.tank.on) {
      const { V, D } = c.tank, H = V / (Math.PI * D * D / 4), dev = DEVICES[c.tank.device];
      const area = Math.PI * D * H + 2 * Math.PI * D * D / 4;
      Qspray = dev.lpm * Math.PI * D * 60 / 1000; devP = dev.p;
      tank = { H, area, mass: area * 0.003 * RHO_STEEL, circ: Math.PI * D, dev };
    }
    const Q = Math.max(Qpipe, Qspray, c.Qmin || 0);
    const qs = Q / 3600;
    let dp = 0;
    const segs = c.segs.map(s => {
      const [di, t] = DN[s.dn]; const D = di / 1000, A = Math.PI * D * D / 4, v = qs / A;
      const Re = pr.rho * v * D / pr.mu, f = darcy(Re, D, eps);
      const dpi = (f * s.L / D + s.K) * pr.rho * v * v / 2;
      const tw = f / 4 * pr.rho * v * v / 2;
      const vol = A * s.L, m = Math.PI * (D + t / 1000) * (t / 1000) * s.L * RHO_STEEL, ao = Math.PI * (D + 2 * t / 1000) * s.L;
      Vp += vol; mPipe += m; Aout += ao; Awet += Math.PI * D * s.L; dp += dpi;
      return { ...s, Di: di, v, Re, f, tw, dp: dpi / 1e5, vol, m, Aout: ao };
    });
    const dpTot = dp / 1e5 + devP + (c.dpExtra || 0) + pr.rho * 9.81 * (c.dz || 0) / 1e5;
    const P = qs * dpTot * 1e5 / (c.eta || 0.6);
    return { Q, Qpipe, Qspray, gov: Qspray > Qpipe && Qspray >= (c.Qmin || 0) ? 'tank' : (c.Qmin > Qpipe ? 'min' : 'pipe'),
      segs, dpPipe: dp / 1e5, devP, dp: dpTot, P, Vpipes: Vp, mPipe, Aout, Awet: Awet + (tank ? tank.area : 0), tank, mSteel: mPipe + (tank ? tank.mass : 0), pr };
  }

  /** Programma doorrekenen.
   *  steps: [{name, medium:'water'|'lye'|'acid'|'hot', mode:'drain'|'circ', rec:bool, t (min), T, c (% w/w)}]
   *  o: { Vsump, Vbuf (m³), mix (fractie leidinginhoud), film (L/m²), Tw, Tamb, T0, Upipe, Utank (W/m²K), heater (kW) } */
  function program(h, steps, o) {
    const Q = h.Q, Vcirc = h.Vpipes + o.Vsump + o.Vbuf;
    const Vloss = o.mix * h.Vpipes + o.film * h.Awet / 1000;          // m³ dat per gerecupereerde stap verloren gaat
    const UA = o.Upipe * h.Aout + (h.tank ? o.Utank * h.tank.area : 0);  // W/K
    let Ts = o.T0, clock = 0;
    const out = steps.map(s => {
      const p = water(s.T), rhoS = p.rho * (1 + 0.01 * (s.c || 0));
      let Vw = 0, Vchem = 0, Vdrain = 0;
      if (s.mode === 'drain') { Vw = Q * s.t / 60; Vdrain = Vw; }
      else if (s.rec) { Vchem = Vloss; Vw = Vloss; Vdrain = Vloss; }
      else { Vchem = Vcirc; Vw = Vcirc; Vdrain = Vcirc; }
      const chemKg = s.medium === 'water' || s.medium === 'hot' ? 0 : Vchem * rhoS * (s.c || 0) / 100;
      const Vheated = s.mode === 'drain' ? Vw : Vw;            // vers water dat opgewarmd wordt
      const Eliq = Vheated * p.rho * p.cp * Math.max(0, s.T - o.Tw) / 3600;            // kWh
      const Esteel = h.mSteel * CP_STEEL * Math.max(0, s.T - Ts) / 3600;
      const Eloss = UA * Math.max(0, s.T - o.Tamb) * s.t / 60 / 1000;
      // opwarmtijd: alleen bij circulatie zonder voorraad op temperatuur, of het staal moet opwarmen
      const Eheat = Esteel + (s.mode === 'circ' && !s.rec ? Eliq : 0);
      const tHeat = o.heater > 0 && s.T > o.Tw + 5 ? 60 * Eheat / o.heater : 0;
      const tPush = 60 * h.Vpipes / Q;
      const tTot = s.t + tHeat + tPush;
      const r = { ...s, Vw, Vdrain, chemKg, Eliq, Esteel, Eloss, E: Eliq + Esteel + Eloss, tHeat, tPush, tTot, start: clock, Tsteel0: Ts };
      clock += tTot; Ts = s.T;
      return r;
    });
    const sum = k => out.reduce((a, b) => a + b[k], 0);
    return { steps: out, Vcirc, Vloss, UA, time: clock, water: sum('Vw'), drain: sum('Vdrain'),
      lye: out.filter(s => s.medium === 'lye').reduce((a, b) => a + b.chemKg, 0), acid: out.filter(s => s.medium === 'acid').reduce((a, b) => a + b.chemKg, 0),
      E: sum('E'), Esteel: sum('Esteel'), Eloss: sum('Eloss'), Eliq: sum('Eliq'), Epump: h.P / 1000 * clock / 60 };
  }

  /** Jaarkosten. pr: { water, drain (€/m³), lye, acid (€/kg actief), heat, elec (€/MWh), co2 (kg/kWh warmte) }, n cycli/jaar,
   *  standby: { UA (W/K) totaal voorraadtanks, Tamb, hours } – alleen als er teruggewonnen wordt */
  function annual(r, pr, n, standby) {
    // voorraadtanks worden op de temperatuur van de warmste teruggewonnen stap gehouden
    const recT = r.steps.filter(s => s.mode === 'circ' && s.rec).map(s => s.T);
    const Ttank = recT.length ? Math.max(...recT) : standby.Tamb;
    const Estand = Ttank > standby.Tamb ? standby.UA * (Ttank - standby.Tamb) * standby.hours / 1000 : 0;  // kWh/jaar
    const c = {
      water: r.water * n * pr.water, drain: r.drain * n * pr.drain, lye: r.lye * n * pr.lye, acid: r.acid * n * pr.acid,
      heat: (r.E * n + Estand) * pr.heat / 1000, elec: r.Epump * n * pr.elec / 1000
    };
    c.total = c.water + c.drain + c.lye + c.acid + c.heat + c.elec;
    return { c, Estand, Ttank, heatMWh: (r.E * n + Estand) / 1000, co2: (r.E * n + Estand) * pr.co2 / 1000, waterM3: r.water * n, drainM3: r.drain * n };
  }

  root.CIP = { DN, DEVICES, water, darcy, hydraulics, program, annual };
})(typeof window !== 'undefined' ? window : globalThis);
