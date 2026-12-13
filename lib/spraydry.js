// SprayDry — rekenkern sproeidrogen voor The Processing Suite
// Vereist lib/psychro.js (Psychro.pws).
//
// Modellen:
//  - Gordon–Taylor glasovergang (Tg) van vaste stof + water
//  - GAB sorptie-isotherm (evenwichtsvocht vs. wateractiviteit)
//  - Plakpunt ≈ Tg + ΔT_plak (Roos & Karel; typisch 10–20 °C)
//  - Enkele druppel: Ranz–Marshall warmte/stofoverdracht, oppervlakte-aw uit GAB
//    (geeft vanzelf een afnemende droogsnelheid en opwarming), ideale krimp tot korstvorming
//  - Masters: analytische droogtijden (constante + afnemende snelheid) en rotatieverstuiver D32
//  - Cycloon: Lapple d50 en fractierendement, Shepherd–Lapple drukval, lognormale PSD
(function () {
  'use strict';

  const TG_WATER = -135;    // °C
  const RV = 461.5;         // J/(kg·K)

  // Productpresets — INDICATIEVE literatuurwaarden (Roos & Karel 1991; Roos 1993; Jouppila & Roos 1994).
  // GAB-constanten gelden rond 20–30 °C; vervang door eigen meetdata waar mogelijk.
  const PRODUCTS = {
    smp:    { name: 'Magere melk (SMP)',          Tgs: 92,  k: 6.7, Xm: 0.055, C: 10, K: 0.95, rhoS: 1450, cpS: 1.6, s0: 48, wP: 3.8 },
    whey:   { name: 'Wei (lactoserijk)',          Tgs: 101, k: 6.7, Xm: 0.050, C: 10, K: 0.95, rhoS: 1500, cpS: 1.5, s0: 45, wP: 3.5 },
    md10:   { name: 'Maltodextrine DE10',         Tgs: 160, k: 6.0, Xm: 0.070, C: 8,  K: 0.85, rhoS: 1500, cpS: 1.5, s0: 40, wP: 4.0 },
    coffee: { name: 'Oploskoffie-extract',        Tgs: 70,  k: 4.5, Xm: 0.065, C: 6,  K: 0.92, rhoS: 1400, cpS: 1.6, s0: 45, wP: 3.0 },
    juice:  { name: 'Vruchtensap (suikerrijk, zonder drager)', Tgs: 30, k: 4.5, Xm: 0.12, C: 2, K: 0.95, rhoS: 1550, cpS: 1.4, s0: 30, wP: 3.0 },
    custom: { name: 'Eigen product',              Tgs: 100, k: 5.0, Xm: 0.06, C: 8,  K: 0.9,  rhoS: 1450, cpS: 1.5, s0: 40, wP: 4.0 }
  };

  // ---------- Glasovergang ----------
  // w = watermassafractie (natte basis, 0..1)
  function Tg(w, Tgs, k) {
    w = Math.min(Math.max(w, 0), 0.999);
    return ((1 - w) * Tgs + k * w * TG_WATER) / ((1 - w) + k * w);
  }
  // watergehalte (natte basis) waarbij Tg = T
  function wAtTg(T, Tgs, k) {
    if (T >= Tgs) return 0;
    // (1-w)Tgs + k w Tw = T((1-w) + k w)  ->  w = (Tgs - T) / (Tgs - T + k(T - Tw))
    return (Tgs - T) / (Tgs - T + k * (T - TG_WATER));
  }

  // ---------- GAB ----------
  // X = droge basis (kg water / kg droge stof)
  function gabX(aw, p) {
    const Ka = p.K * aw;
    return p.Xm * p.C * Ka / ((1 - Ka) * (1 - Ka + p.C * Ka));
  }
  function gabAw(X, p) {
    if (X <= 0) return 0;
    const hi0 = Math.min(1, 1 / p.K) - 1e-9;
    if (X >= gabX(hi0, p)) return Math.min(1, hi0);
    let lo = 0, hi = hi0;
    for (let i = 0; i < 70; i++) { const m = (lo + hi) / 2; if (gabX(m, p) > X) hi = m; else lo = m; }
    return (lo + hi) / 2;
  }
  const wb2db = w => w / (1 - w);
  const db2wb = X => X / (1 + X);

  // ---------- Luchteigenschappen ----------
  function air(TC, P) {
    const T = TC + 273.15;
    const mu = 1.716e-5 * Math.pow(T / 273.15, 1.5) * (273.15 + 110.4) / (T + 110.4); // Sutherland
    const k = 0.0241 * Math.pow(T / 273.15, 0.9);                                     // W/m·K
    const D = 2.11e-5 * Math.pow(T / 273.15, 1.94) * (101325 / (P || 101325));       // m²/s waterdamp in lucht
    const rho = (P || 101325) / (287.05 * T);
    const cp = 1007 + 0.04 * (TC - 25);
    return { mu, k, D, rho, cp, Pr: mu * cp / k, Sc: mu / (rho * D) };
  }
  const lambdaW = TC => (2501 - 2.361 * TC) * 1000; // J/kg

  // ---------- Enkele druppel ----------
  // inp: { d0 [m], s0 [massafractie droge stof], Ta [°C], RH [%], P [Pa], u [m/s relatief],
  //        Td0 [°C], wEnd [eindvocht wb], xsCrust [droge-stoffractie bij korstvorming], tmax [s], prod }
  // Lucht wordt constant verondersteld (T, RV); de werkelijke lucht koelt af langs de toren.
  function droplet(inp) {
    const pr = inp.prod;
    const P = inp.P || 101325;
    const rhoW = 1000, cpW = 4180, cpS = pr.cpS * 1000;
    const V0 = Math.PI / 6 * Math.pow(inp.d0, 3);
    const rho0 = 1 / (inp.s0 / pr.rhoS + (1 - inp.s0) / rhoW);
    const m0 = rho0 * V0;
    const mS = inp.s0 * m0;
    let mW = (1 - inp.s0) * m0;
    let Td = inp.Td0;
    let d = inp.d0;
    let crust = false, tCrust = null, dCrust = null, tDry = null;
    const pv = inp.RH / 100 * Psychro.pws(inp.Ta);
    const rhoVinf = pv / (RV * (inp.Ta + 273.15));
    const XEnd = wb2db(inp.wEnd);
    const out = { t: [], Td: [], w: [], d: [], Tg: [], aw: [], rate: [] };
    let t = 0, step = 0;
    const save = (rate, aw) => {
      out.t.push(t); out.Td.push(Td); out.w.push(mW / (mW + mS)); out.d.push(d * 1e6);
      out.Tg.push(Tg(mW / (mW + mS), pr.Tgs, pr.k)); out.aw.push(aw); out.rate.push(rate);
    };
    while (t < inp.tmax && step < 400000) {
      const X = mW / mS;
      const w = mW / (mW + mS);
      if (!crust && (1 - w) >= inp.xsCrust) { crust = true; tCrust = t; dCrust = d; }
      if (!crust) d = Math.cbrt(6 / Math.PI * (mW / rhoW + mS / pr.rhoS));
      const Tf = (Td + inp.Ta) / 2;
      const a = air(Tf, P);
      const Re = a.rho * inp.u * d / a.mu;
      const Nu = 2 + 0.6 * Math.sqrt(Re) * Math.cbrt(a.Pr);
      const Sh = 2 + 0.6 * Math.sqrt(Re) * Math.cbrt(a.Sc);
      const h = Nu * a.k / d, km = Sh * a.D / d;
      const A = Math.PI * d * d;
      const aw = gabAw(X, pr);
      const rhoVs = aw * Psychro.pws(Td) / (RV * (Td + 273.15));
      let mdot = Math.max(0, km * A * (rhoVs - rhoVinf));      // kg/s
      const m = mW + mS, cp = (mW * cpW + mS * cpS) / m;
      const Qc = h * A * (inp.Ta - Td);
      // tijdstap: klein t.o.v. thermische tijdconstante en verdampingstijd
      const tauT = m * cp / (h * A);
      const tauM = mdot > 0 ? mW / mdot : Infinity;
      let dt = Math.min(0.02 * tauT, 0.004 * tauM, inp.tmax / 2000);
      dt = Math.max(dt, 1e-6);
      save(mdot, aw);
      const lam = lambdaW(Td);
      Td += (Qc - mdot * lam) / (m * cp) * dt;
      mW = Math.max(mW - mdot * dt, 0);
      t += dt; step++;
      if (mW / mS <= XEnd) { tDry = t; break; }
      if (Math.abs(inp.Ta - Td) < 0.05 && mdot < 1e-20) break; // thermisch en hygroscopisch evenwicht
    }
    save(0, gabAw(mW / mS, pr));
    // uitdunnen voor grafieken (max. ~1500 punten)
    if (out.t.length > 1500) {
      const keep = Math.ceil(out.t.length / 1500);
      Object.keys(out).forEach(k => { out[k] = out[k].filter((_, i) => i % keep === 0 || i === out[k].length - 1); });
    }
    return { ...out, tCrust, dCrust: dCrust === null ? null : dCrust * 1e6, tDry,
             wFinal: mW / (mW + mS), dFinal: d * 1e6, TdFinal: Td, m0, mS,
             wEq: db2wb(gabX(Math.min(inp.RH / 100, 0.98 / pr.K), pr)) };
  }

  // Masters: analytische droogtijden
  // constant: t1 = λ ρw (d0² − dc²) / (8 k ΔT) ; afnemend: t2 = λ ρp dc² (Xc − Xe) / (12 k ΔT)
  function mastersTimes(o) {
    const k = air((o.Ta + o.Twb) / 2, o.P).k;
    const lam = lambdaW(o.Twb);
    const dT1 = o.Ta - o.Twb;
    const t1 = lam * 1000 * (o.d0 * o.d0 - o.dc * o.dc) / (8 * k * dT1);
    const dT2 = o.dTfalling;
    const t2 = lam * o.rhoP * o.dc * o.dc * (o.Xc - o.Xe) / (12 * k * dT2);
    return { t1, t2, k, lam };
  }

  // Rotatieverstuiver (gevleugeld wiel), Masters (1991): D32 [µm]
  // M = voeding [kg/h], N [rpm], dw = wieldiameter [m], n = aantal schoepen, hv = schoephoogte [m]
  function rotaryD32(M, N, dw, n, hv) {
    return 1.4e4 * Math.pow(M, 0.24) / (Math.pow(N * dw, 0.83) * Math.pow(n * hv, 0.12));
  }

  // ---------- Cycloon (Lapple) ----------
  function cyclone(o) {
    // o: { mu, rhoP, rhoG, Vi, Ne, a, b, De, dg [µm], sg, K }
    const d50 = Math.sqrt(9 * o.mu * o.b / (2 * Math.PI * o.Ne * o.Vi * (o.rhoP - o.rhoG))) * 1e6;
    const eta = dp => 1 / (1 + Math.pow(d50 / dp, 2));
    // lognormale massaverdeling: integratie in ln(d)
    const lnsg = Math.log(Math.max(o.sg, 1.0001)), mu = Math.log(o.dg);
    let num = 0, den = 0;
    const N = 800, a = Math.log(o.dg) - 5 * lnsg, b = Math.log(o.dg) + 5 * lnsg;
    for (let i = 0; i <= N; i++) {
      const x = a + (b - a) * i / N;
      const f = Math.exp(-0.5 * Math.pow((x - mu) / lnsg, 2));
      const wgt = (i === 0 || i === N) ? 0.5 : 1;
      num += wgt * f * eta(Math.exp(x)); den += wgt * f;
    }
    const dP = o.K * (o.a * o.b / (o.De * o.De)) * 0.5 * o.rhoG * o.Vi * o.Vi; // Pa
    return { d50, eta, etaOverall: num / den, dP };
  }

  window.SprayDry = { PRODUCTS, Tg, wAtTg, gabX, gabAw, wb2db, db2wb, air, lambdaW, droplet, mastersTimes, rotaryD32, cyclone, TG_WATER };
})();
