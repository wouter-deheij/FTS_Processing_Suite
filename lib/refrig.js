/* ============================================================
   lib/refrig.js — Koudemiddeleigenschappen en koelkringlopen voor The Processing Suite
   Peng–Robinson-toestandsvergelijking met ideaal-gas-cp (Poling e.a.), referentie IIR:
   h = 200 kJ/kg en s = 1,00 kJ/kg·K voor verzadigde vloeistof bij 0 °C.
   Nauwkeurigheid (indicatief): p_sat ±3 %, verdampingswarmte ±3–5 %, COP ±5 %.
   Nabij het kritisch punt (CO₂ transkritisch) ruimer; vloeistofdichtheid ±10 %.
   Eenheden extern: T in °C, p in bar, h in kJ/kg, s in kJ/kg·K, v in m³/kg.
   ============================================================ */
(function (root) {
  'use strict';
  const R = 8.314462618, SQ2 = Math.SQRT2;

  // cp0/R = a0 + a1 T + a2 T² + a3 T³ + a4 T⁴ (T in K)
  const FLUIDS = {
    R717: { name: 'R717 (ammoniak)', Tc: 405.40, Pc: 113.33e5, w: 0.256, M: 17.031, cp: [4.238, -4.215e-3, 2.041e-5, -2.126e-8, 0.761e-11], gwp: 0, note: 'B2L, giftig; industriële koeling' },
    R744: { name: 'R744 (CO₂)', Tc: 304.13, Pc: 73.773e5, w: 0.2239, M: 44.01, cp: [3.259, 1.356e-3, 1.502e-5, -2.374e-8, 1.056e-11], gwp: 1, note: 'A1; hoge druk, transkritisch boven 31 °C' },
    R290: { name: 'R290 (propaan)', Tc: 369.83, Pc: 42.48e5, w: 0.152, M: 44.096, cp: [3.847, 5.131e-3, 6.011e-5, -7.893e-8, 3.079e-11], gwp: 3, note: 'A3, brandbaar; kleine vulling' },
    R134a: { name: 'R134a', Tc: 374.21, Pc: 40.593e5, w: 0.3268, M: 102.03, cp: [2.333, 3.103e-2, -1.564e-5, 0, 0], gwp: 1430, note: 'A1; F-gassenverordening: uitfasering' },
    R404A: { name: 'R404A (als zuivere stof)', Tc: 345.27, Pc: 37.29e5, w: 0.293, M: 97.6, cp: [2.10, 3.30e-2, -1.70e-5, 0, 0], gwp: 3922, note: 'A1; glide ca. 0,7 K verwaarloosd; verboden in nieuwe installaties' }
  };

  function F(id) { const f = FLUIDS[id]; if (!f) throw new Error('Onbekend koudemiddel ' + id); if (!f._ac) init(f); return f; }
  function init(f) {
    f._ac = 0.45724 * R * R * f.Tc * f.Tc / f.Pc;
    f._b = 0.07780 * R * f.Tc / f.Pc;
    f._k = 0.37464 + 1.54226 * f.w - 0.26992 * f.w * f.w;
    f._ref = { h: 0, s: 0 };
    const T0 = 273.15;
    if (T0 < f.Tc) {
      const L = satRaw(f, T0);
      f._ref = { h: 200 - L.hL, s: 1.0 - L.sL };
    }
  }
  const aT = (f, T) => { const s = 1 + f._k * (1 - Math.sqrt(T / f.Tc)); return f._ac * s * s; };
  const daT = (f, T) => { const s = 1 + f._k * (1 - Math.sqrt(T / f.Tc)); return -f._ac * f._k * s / Math.sqrt(T * f.Tc); };
  // ideaal gas: h en s (J/mol) t.o.v. 273.15 K, 1 bar
  function hig(f, T) { const c = f.cp, T0 = 273.15; let h = 0; for (let i = 0; i < 5; i++) h += c[i] * (Math.pow(T, i + 1) - Math.pow(T0, i + 1)) / (i + 1); return R * h; }
  function sig(f, T, P) { const c = f.cp, T0 = 273.15; let s = c[0] * Math.log(T / T0); for (let i = 1; i < 5; i++) s += c[i] * (Math.pow(T, i) - Math.pow(T0, i)) / i; return R * (s - Math.log(P / 1e5)); }

  function roots(f, T, P) {
    const A = aT(f, T) * P / (R * R * T * T), B = f._b * P / (R * T);
    const c2 = -(1 - B), c1 = A - 3 * B * B - 2 * B, c0 = -(A * B - B * B - B * B * B);
    // Cardano
    const p = c1 - c2 * c2 / 3, q = 2 * c2 * c2 * c2 / 27 - c2 * c1 / 3 + c0;
    const D = q * q / 4 + p * p * p / 27;
    let Z;
    if (D > 0) { const u = Math.cbrt(-q / 2 + Math.sqrt(D)), v = Math.cbrt(-q / 2 - Math.sqrt(D)); Z = [u + v - c2 / 3]; }
    else { const r = Math.sqrt(-p * p * p / 27), phi = Math.acos(Math.max(-1, Math.min(1, -q / (2 * r)))), m = 2 * Math.cbrt(r);
      Z = [0, 1, 2].map(k => m * Math.cos((phi + 2 * Math.PI * k) / 3) - c2 / 3); }
    Z = Z.filter(z => z > B).sort((a, b) => a - b);
    return { Z, A, B };
  }
  function phase(f, T, P, Z, A, B) {
    const lnr = Math.log((Z + (1 + SQ2) * B) / (Z + (1 - SQ2) * B));
    const lnphi = Z - 1 - Math.log(Z - B) - A / (2 * SQ2 * B) * lnr;
    const a = aT(f, T), da = daT(f, T), b = f._b;
    const hres = R * T * (Z - 1) + (T * da - a) / (2 * SQ2 * b) * lnr;
    const sres = R * Math.log(Z - B) + da / (2 * SQ2 * b) * lnr;
    return { Z, lnphi, h: hig(f, T) + hres, s: sig(f, T, P) + sres, v: Z * R * T / P };
  }
  function satRaw(f, T) {
    let P = f.Pc * Math.exp(5.373 * (1 + f.w) * (1 - f.Tc / T));
    let L, V;
    for (let it = 0; it < 200; it++) {
      const r = roots(f, T, P);
      if (r.Z.length < 2) { P *= r.Z[0] > 0.3 ? 1.05 : 0.95; continue; }
      L = phase(f, T, P, r.Z[0], r.A, r.B); V = phase(f, T, P, r.Z[r.Z.length - 1], r.A, r.B);
      const ratio = Math.exp(L.lnphi - V.lnphi);
      P *= ratio;
      if (Math.abs(ratio - 1) < 1e-10) break;
    }
    return { P, hL: L.h / f.M, hV: V.h / f.M, sL: L.s / f.M, sV: V.s / f.M, vL: L.v / f.M * 1000, vV: V.v / f.M * 1000 };
  }
  /** Verzadiging bij T (°C). */
  function sat(id, Tc) {
    const f = F(id), T = Tc + 273.15;
    if (T >= f.Tc - 0.05) throw new Error(`${f.name}: ${Tc} °C ligt boven de kritische temperatuur (${(f.Tc - 273.15).toFixed(1)} °C).`);
    const r = satRaw(f, T), o = f._ref;
    return { T: Tc, p: r.P / 1e5, hL: r.hL + o.h, hV: r.hV + o.h, sL: r.sL + o.s, sV: r.sV + o.s, vL: r.vL, vV: r.vV, r: r.hV - r.hL };
  }
  /** Verzadigingstemperatuur bij p (bar). */
  function Tsat(id, pbar) {
    const f = F(id);
    if (pbar * 1e5 >= f.Pc) return NaN;
    let lo = 150, hi = f.Tc - 0.06;
    for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (satRaw(f, m).P > pbar * 1e5) hi = m; else lo = m; }
    return (lo + hi) / 2 - 273.15;
  }
  /** Eenfasige toestand bij T (°C), p (bar); kiest de fase met laagste Gibbs-energie of de opgegeven. */
  function tp(id, Tc, pbar, want) {
    const f = F(id), T = Tc + 273.15, P = pbar * 1e5, r = roots(f, T, P), o = f._ref;
    let Z;
    if (r.Z.length === 1) Z = r.Z[0];
    else if (want === 'L') Z = r.Z[0];
    else if (want === 'V') Z = r.Z[r.Z.length - 1];
    else { const L = phase(f, T, P, r.Z[0], r.A, r.B), V = phase(f, T, P, r.Z[r.Z.length - 1], r.A, r.B); Z = L.lnphi < V.lnphi ? r.Z[0] : r.Z[r.Z.length - 1]; }
    const ph = phase(f, T, P, Z, r.A, r.B);
    return { T: Tc, p: pbar, h: ph.h / f.M + o.h, s: ph.s / f.M + o.s, v: ph.v / f.M * 1000, x: NaN };
  }
  // T zoeken bij gegeven p en h of s (eenfasig of tweefasig)
  function solveT(id, pbar, key, val) {
    const f = F(id);
    const sub = pbar * 1e5 < f.Pc;
    let Ts = NaN, S = null;
    if (sub) { Ts = Tsat(id, pbar); S = sat(id, Ts); const kL = key === 'h' ? S.hL : S.sL, kV = key === 'h' ? S.hV : S.sV;
      if (val >= kL && val <= kV) { const x = (val - kL) / (kV - kL);
        return { T: Ts, p: pbar, x, h: S.hL + x * (S.hV - S.hL), s: S.sL + x * (S.sV - S.sL), v: S.vL + x * (S.vV - S.vL) }; }
      const vap = val > kV;
      let lo = vap ? Ts + 1e-6 : -120, hi = vap ? 400 : Ts - 1e-6;
      for (let i = 0; i < 90; i++) { const m = (lo + hi) / 2, st = tp(id, m, pbar, vap ? 'V' : 'L'); if (st[key] > val) hi = m; else lo = m; }
      const st = tp(id, (lo + hi) / 2, pbar, vap ? 'V' : 'L'); st.x = vap ? 1.0001 : -0.0001; return st;
    }
    let lo = -100, hi = 400;
    for (let i = 0; i < 90; i++) { const m = (lo + hi) / 2, st = tp(id, m, pbar); if (st[key] > val) hi = m; else lo = m; }
    const st = tp(id, (lo + hi) / 2, pbar); st.x = NaN; st.super = true; return st;
  }
  const ph = (id, p, h) => solveT(id, p, 'h', h);
  const ps = (id, p, s) => solveT(id, p, 's', s);

  /** Optimale hoge druk CO₂ transkritisch (Liao e.a. 2000), bar. Te en Tgc in °C. */
  const co2Popt = (Te, Tgc) => (2.778 - 0.0157 * Te) * Tgc + (0.381 * Te - 9.34);

  /**
   * Eentraps compressiekringloop.
   * o: { fluid, Te, Tc (condensatie) of Tgc+pHigh (transkritisch), SHu (nuttige oververhitting), SHs (zuigleiding),
   *      SC (onderkoeling), etaIs, Q0 (kW), lambda (volumetrisch rendement) }
   */
  function cycle1(o) {
    const id = o.fluid, f = F(id);
    const e = sat(id, o.Te), pe = e.p;
    let pc, transcrit = false, c = null;
    if (o.pHigh && o.pHigh * 1e5 >= f.Pc) { pc = o.pHigh; transcrit = true; }
    else { c = sat(id, o.Tc); pc = c.p; }
    // 1: uitgang verdamper (nuttige oververhitting), 1': zuigaansluiting compressor
    const s1 = o.SHu > 0 ? tp(id, o.Te + o.SHu, pe, 'V') : { T: o.Te, p: pe, h: e.hV, s: e.sV, v: e.vV, x: 1 };
    const s1c = o.SHs > 0 ? tp(id, o.Te + o.SHu + o.SHs, pe, 'V') : s1;
    const s2s = ps(id, pc, s1c.s);
    const h2 = s1c.h + (s2s.h - s1c.h) / o.etaIs;
    const s2 = ph(id, pc, h2);
    // 3: uitgang condensor / gaskoeler
    let s3;
    if (transcrit) s3 = tp(id, o.Tgc, pc);
    else s3 = o.SC > 0 ? tp(id, o.Tc - o.SC, pc, 'L') : { T: o.Tc, p: pc, h: c.hL, s: c.sL, v: c.vL, x: 0 };
    const s4 = ph(id, pe, s3.h);
    const q0 = s1.h - s4.h, w = h2 - s1c.h, qc = h2 - s3.h;
    const m = o.Q0 / q0;
    const Tcold = o.Te + 273.15, Thot = (transcrit ? o.Tgc : o.Tc) + 273.15;
    const res = {
      fluid: id, pe, pc, ratio: pc / pe, transcrit,
      pts: { s1, s1c, s2s, s2, s3, s4 },
      q0, w, qc, m, P: m * w, Qc: m * qc, COP: q0 / w, COPh: qc / w, COPc: Tcold / (Thot - Tcold),
      Vsuc: m * s1c.v * 3600, Vsw: m * s1c.v * 3600 / (o.lambda || 0.85), T2: s2.T, x4: s4.x,
      qvol: q0 / s1c.v
    };
    res.eta2 = res.COP / res.COPc;
    return res;
  }

  /** Tweetraps met open tussenkoeler (vloeistof onderkoeld tot tussentemperatuur, tussenkoeling tot verzadigd damp). */
  function cycle2(o) {
    const id = o.fluid;
    const e = sat(id, o.Te), c = sat(id, o.Tc);
    const pi = o.pInt || Math.sqrt(e.p * c.p);
    const Ti = Tsat(id, pi), im = sat(id, Ti);
    const s1 = o.SHu > 0 ? tp(id, o.Te + o.SHu, e.p, 'V') : { T: o.Te, p: e.p, h: e.hV, s: e.sV, v: e.vV, x: 1 };
    const s2s = ps(id, pi, s1.s), h2 = s1.h + (s2s.h - s1.h) / o.etaIs, s2 = ph(id, pi, h2);
    const s3 = { T: Ti, p: pi, h: im.hV, s: im.sV, v: im.vV, x: 1 };            // verzadigde damp uit tussenvat
    const s4s = ps(id, c.p, s3.s), h4 = s3.h + (s4s.h - s3.h) / o.etaIs, s4 = ph(id, c.p, h4);
    const s5 = o.SC > 0 ? tp(id, o.Tc - o.SC, c.p, 'L') : { T: o.Tc, p: c.p, h: c.hL, s: c.sL, v: c.vL, x: 0 };
    const s6 = ph(id, pi, s5.h);                                              // in tussenvat
    const s7 = { T: Ti, p: pi, h: im.hL, s: im.sL, v: im.vL, x: 0 };           // vloeistof uit tussenvat
    const s8 = ph(id, e.p, s7.h);
    const mL = o.Q0 / (s1.h - s8.h);
    // tussenvat: mH·h5 + mL·h2 = mH·h3 + mL·h7  →  mH = mL(h2 − h7)/(h3 − h5)
    const mH = mL * (h2 - s7.h) / (s3.h - s5.h);
    const PL = mL * (h2 - s1.h), PH = mH * (h4 - s3.h);
    const Thot = o.Tc + 273.15, Tcold = o.Te + 273.15;
    return { fluid: id, pe: e.p, pi, pc: c.p, Ti, pts: { s1, s2, s3, s4, s5, s6, s7, s8 }, mL, mH, PL, PH, P: PL + PH,
      Qc: mH * (h4 - s5.h), COP: o.Q0 / (PL + PH), COPc: Tcold / (Thot - Tcold), T2: s2.T, T4: s4.T,
      VsucL: mL * s1.v * 3600, VsucH: mH * s3.v * 3600 };
  }

  /** Lijnen voor een log p-h-diagram. */
  function diagram(id, opt = {}) {
    const f = F(id), Tcrit = f.Tc - 273.15;
    const Tlo = opt.Tmin ?? Math.max(-60, Tcrit - 170);
    const dome = { L: [], V: [] };
    for (let i = 0; i <= 80; i++) {
      const T = Tlo + (Tcrit - 0.3 - Tlo) * Math.pow(i / 80, 0.7);
      try { const s = sat(id, T); dome.L.push({ h: s.hL, p: s.p }); dome.V.push({ h: s.hV, p: s.p }); } catch (e) { }
    }
    const crit = dome.L.length ? { h: (dome.L[dome.L.length - 1].h + dome.V[dome.V.length - 1].h) / 2, p: f.Pc / 1e5 } : null;
    const pmin = dome.L[0].p, pmax = opt.pmax || f.Pc / 1e5 * 1.6;
    const pList = []; for (let k = 0; k <= 40; k++) pList.push(pmin * Math.pow(pmax / pmin, k / 40));
    // isothermen
    const iso = [];
    const step = opt.Tstep || 20;
    for (let T = Math.ceil(Tlo / step) * step; T <= (opt.Tmax ?? Tcrit + 100); T += step) {
      const pts = [];
      pList.forEach(p => { try { const s = tp(id, T, p); pts.push({ h: s.h, p }); } catch (e) { } });
      // twee-fasedeel: horizontale lijn
      if (T < Tcrit - 0.3) { const s = sat(id, T); const liq = pts.filter(q => q.p > s.p), vap = pts.filter(q => q.p < s.p);
        iso.push({ T, pts: vap.sort((a, b) => a.p - b.p).concat([{ h: s.hV, p: s.p }, { h: s.hL, p: s.p }], liq.sort((a, b) => a.p - b.p)) }); }
      else iso.push({ T, pts: pts.sort((a, b) => a.p - b.p) });
    }
    return { dome, crit, iso, pmin, pmax };
  }

  root.Refrig = { FLUIDS, sat, Tsat, tp, ph, ps, cycle1, cycle2, diagram, co2Popt };
})(typeof window !== 'undefined' ? window : globalThis);
