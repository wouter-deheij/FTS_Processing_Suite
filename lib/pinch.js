/* ============================================================
   lib/pinch.js — Pinch-analyse (warmteterugwinning) voor The Processing Suite
   - Problem Table Algorithm (Linnhoff & Flower): minimale hete/koude utility, pinchtemperatuur
   - Samengestelde curves (composite curves) en grand composite curve (GCC)
   - Verdeling over utilityniveaus via de GCC (bijv. stoom + warm water, koelwater + ijswater)
   - Oppervlaktarget (Bath-formule, verticale warmteoverdracht) op gebalanceerde curves
   - Minimum aantal warmtewisselaars per kant van de pinch, kosten en ΔTmin-optimalisatie
   Eenheden: T in °C, CP in kW/K, Q in kW, h in kW/m²K, A in m².
   ============================================================ */
(function (root) {
  'use strict';
  const EPS = 1e-9;

  /** Normaliseer stromen: type hot/cold, ΔT-bijdrage, verschoven temperaturen. */
  function prepare(streams, dTmin) {
    const out = [];
    streams.forEach((s, i) => {
      if (!(isFinite(s.Ts) && isFinite(s.Tt) && isFinite(s.CP)) || s.CP <= 0 || Math.abs(s.Ts - s.Tt) < EPS) return;
      const hot = s.Ts > s.Tt;
      const dtc = isFinite(s.dtc) && s.dtc >= 0 ? s.dtc : dTmin / 2;
      const shift = hot ? -dtc : dtc;
      out.push({ ...s, idx: i, hot, dtc, Q: s.CP * Math.abs(s.Ts - s.Tt),
        Tlo: Math.min(s.Ts, s.Tt), Thi: Math.max(s.Ts, s.Tt),
        Slo: Math.min(s.Ts, s.Tt) + shift, Shi: Math.max(s.Ts, s.Tt) + shift });
    });
    return out;
  }

  /** Problem Table Algorithm op verschoven temperaturen. */
  function problemTable(ps) {
    const temps = [...new Set(ps.flatMap(s => [s.Slo, s.Shi]).map(t => +t.toFixed(9)))].sort((a, b) => b - a);
    const rows = [];
    let cum = 0, minCum = 0;
    for (let i = 0; i < temps.length - 1; i++) {
      const Th = temps[i], Tl = temps[i + 1], mid = (Th + Tl) / 2;
      let cpH = 0, cpC = 0;
      ps.forEach(s => { if (s.Slo < mid && s.Shi > mid) { if (s.hot) cpH += s.CP; else cpC += s.CP; } });
      const surplus = (cpH - cpC) * (Th - Tl);           // > 0: warmteoverschot in dit interval
      cum += surplus;
      minCum = Math.min(minCum, cum);
      rows.push({ Th, Tl, cpH, cpC, surplus, cumIn: cum - surplus, cumOut: cum });
    }
    const QH = -minCum;
    const cascade = [{ T: temps[0], R: QH }];
    rows.forEach(r => cascade.push({ T: r.Tl, R: QH + r.cumOut }));
    const QC = cascade.length ? cascade[cascade.length - 1].R : 0;
    // pinch(es): cascade = 0 (binnen een kleine tolerantie)
    const tol = Math.max(1e-6, 1e-7 * (ps.reduce((a, s) => a + s.Q, 0)));
    const pinches = cascade.filter(c => Math.abs(c.R) < tol).map(c => c.T);
    let pinch = null, threshold = null;
    if (QH > tol && QC > tol) pinch = pinches.length ? pinches[0] : null;
    else threshold = (QH <= tol && QC <= tol) ? 'none' : QH <= tol ? 'onlyCooling' : 'onlyHeating'; // thresholdprobleem
    if (threshold && pinches.length) pinch = null;
    return { temps, rows, cascade, QH: Math.max(0, QH), QC: Math.max(0, QC), pinch, pinches, threshold, tol };
  }

  /** Samengestelde curve van een set stromen (werkelijke temperaturen); oplopend in T en H. */
  function composite(list, H0 = 0) {
    if (!list.length) return [];
    const temps = [...new Set(list.flatMap(s => [s.Tlo, s.Thi]).map(t => +t.toFixed(9)))].sort((a, b) => a - b);
    const pts = [{ T: temps[0], H: H0 }];
    let H = H0;
    for (let i = 0; i < temps.length - 1; i++) {
      const mid = (temps[i] + temps[i + 1]) / 2;
      const cp = list.reduce((a, s) => a + (s.Tlo < mid && s.Thi > mid ? s.CP : 0), 0);
      H += cp * (temps[i + 1] - temps[i]);
      pts.push({ T: temps[i + 1], H });
    }
    return pts;
  }

  /** T op een curve bij enthalpie H (side: +1 rechterlimiet, −1 linkerlimiet bij verticale sprongen). */
  function tAt(curve, H, side = 1) {
    const n = curve.length;
    if (!n) return NaN;
    const tol = 1e-7 * Math.max(1, Math.abs(curve[n - 1].H - curve[0].H));
    if (H <= curve[0].H + tol && side < 0) return curve[0].T;
    if (H >= curve[n - 1].H - tol && side > 0) return curve[n - 1].T;
    if (H >= curve[n - 1].H + tol) return curve[n - 1].T;
    if (H <= curve[0].H - tol) return curve[0].T;
    const E = tol;
    if (side > 0) {
      for (let i = 0; i < n - 1; i++) {
        const a = curve[i], b = curve[i + 1];
        if (H >= a.H - E && H < b.H - E) return b.H - a.H < E ? b.T : a.T + (b.T - a.T) * (H - a.H) / (b.H - a.H);
      }
      return curve[n - 1].T;
    }
    for (let i = n - 1; i > 0; i--) {
      const a = curve[i - 1], b = curve[i];
      if (H <= b.H + E && H > a.H + E) return b.H - a.H < E ? a.T : a.T + (b.T - a.T) * (H - a.H) / (b.H - a.H);
    }
    return curve[0].T;
  }

  /**
   * Verdeel de utilities over niveaus met behulp van de cascade.
   * hotLevels / coldLevels: [{name, T, price, h}] — T = (constante) utilitytemperatuur.
   * Goedkoopste hete utility is de laagste temperatuur; goedkoopste koude utility de hoogste temperatuur.
   */
  function allocate(pt, ps, dTmin, hotLevels, coldLevels) {
    const casc = pt.cascade;
    const Rat = S => {                                      // cascadewaarde bij verschoven temperatuur S
      if (!casc.length) return 0;
      if (S >= casc[0].T) return casc[0].R;
      if (S <= casc[casc.length - 1].T) return casc[casc.length - 1].R;
      for (let i = 0; i < casc.length - 1; i++) {
        const a = casc[i], b = casc[i + 1];
        if (S <= a.T && S >= b.T) return a.T - b.T < EPS ? Math.min(a.R, b.R) : b.R + (a.R - b.R) * (S - b.T) / (a.T - b.T);
      }
      return 0;
    };
    const minAbove = S => Math.min(Rat(S), ...casc.filter(c => c.T >= S).map(c => c.R));
    const minBelow = S => Math.min(Rat(S), ...casc.filter(c => c.T <= S).map(c => c.R));
    const out = { hot: [], cold: [], ok: true, msgs: [] };
    const dtu = dTmin / 2;
    // hete utilities: van laag (goedkoop) naar hoog
    let remaining = pt.QH, used = 0;
    const hs = hotLevels.filter(u => isFinite(u.T)).slice().sort((a, b) => a.T - b.T);
    hs.forEach((u, i) => {
      const S = u.T - dtu;
      const isTop = i === hs.length - 1;
      let q = isTop ? remaining : Math.max(0, Math.min(remaining, minAbove(S) - used));
      // check: kan dit niveau überhaupt warmte leveren (boven pinch / boven de koude stromen)?
      if (isTop && remaining > pt.tol) {
        const needAbove = Math.max(0, ...pt.cascade.filter(c => c.T > S + EPS).map(c => pt.QH - c.R)); // tekort boven S
        const maxDeficitAbove = pt.cascade.length ? Math.max(0, pt.QH - minAbove(S)) : 0;
        if (maxDeficitAbove > pt.tol * 10 || needAbove > pt.tol * 10) { out.ok = false; out.msgs.push(`${u.name} (${u.T} °C) is te koud om de warmste koude stroom op temperatuur te brengen: ${Math.round(maxDeficitAbove)} kW moet heter worden geleverd.`); }
      }
      used += q; remaining -= q;
      out.hot.push({ ...u, Q: q });
    });
    // koude utilities: van hoog (goedkoop, bijv. koelwater) naar laag (ijswater, koelmachine)
    remaining = pt.QC; used = 0;
    const cs = coldLevels.filter(u => isFinite(u.T)).slice().sort((a, b) => b.T - a.T);
    cs.forEach((u, i) => {
      const S = u.T + dtu;
      const isBottom = i === cs.length - 1;
      let q = isBottom ? remaining : Math.max(0, Math.min(remaining, minBelow(S) - used));
      if (isBottom && remaining > pt.tol) {
        const maxDeficitBelow = Math.max(0, pt.QC - minBelow(S));
        if (maxDeficitBelow > pt.tol * 10) { out.ok = false; out.msgs.push(`${u.name} (${u.T} °C) is te warm om de koudste hete stroom te koelen: ${Math.round(maxDeficitBelow)} kW moet kouder worden afgevoerd.`); }
      }
      used += q; remaining -= q;
      out.cold.push({ ...u, Q: q });
    });
    return out;
  }

  /** Bath-formule op gebalanceerde samengestelde curves (processtromen + utilities als isotherme stromen). */
  function areaTarget(ps, alloc) {
    const DT = 0.01;
    const hotU = alloc.hot.filter(u => u.Q > 1e-6).map(u => ({ hot: true, Tlo: u.T - DT, Thi: u.T, CP: u.Q / DT, h: u.h || 5, util: true }));
    const coldU = alloc.cold.filter(u => u.Q > 1e-6).map(u => ({ hot: false, Tlo: u.T, Thi: u.T + DT, CP: u.Q / DT, h: u.h || 3, util: true }));
    const H = ps.filter(s => s.hot).concat(hotU), C = ps.filter(s => !s.hot).concat(coldU);
    const hc = composite(H), cc = composite(C);
    if (!hc.length || !cc.length) return { A: 0, hc, cc, intervals: [] };
    const Hs = [...new Set(hc.map(p => p.H).concat(cc.map(p => p.H)).map(x => +x.toFixed(6)))].sort((a, b) => a - b);
    let A = 0, feasible = true, minDT = Infinity;
    const intervals = [];
    for (let i = 0; i < Hs.length - 1; i++) {
      const H1 = Hs[i], H2 = Hs[i + 1], dH = H2 - H1;
      if (dH < 1e-6) continue;
      const th1 = tAt(hc, H1, 1), th2 = tAt(hc, H2, -1), tc1 = tAt(cc, H1, 1), tc2 = tAt(cc, H2, -1);
      const d1 = th1 - tc1, d2 = th2 - tc2;
      minDT = Math.min(minDT, d1, d2);
      if (d1 <= 1e-6 || d2 <= 1e-6) { feasible = false; continue; }
      const lm = Math.abs(d1 - d2) < 1e-6 ? d1 : (d1 - d2) / Math.log(d1 / d2);
      const Hm = (H1 + H2) / 2, thm = tAt(hc, Hm, 1), tcm = tAt(cc, Hm, 1);
      const pres = (list, T) => list.filter(s => s.Tlo < T - 1e-9 && s.Thi > T + 1e-9);
      const sumR = (list) => { const cp = list.reduce((a, s) => a + s.CP, 0); return cp > 0 ? list.reduce((a, s) => a + s.CP / (s.h || 1), 0) / cp : 0; };
      const rH = sumR(pres(H, thm)), rC = sumR(pres(C, tcm));
      const dA = dH * (rH + rC) / lm;
      A += dA;
      intervals.push({ H1, H2, th1, th2, tc1, tc2, lm, dA });
    }
    return { A: feasible ? A : Infinity, feasible, minDT, hc, cc, intervals };
  }

  /** Minimum aantal units per kant van de pinch (N_stromen + N_utilities − 1). */
  function unitsTarget(ps, pt, alloc) {
    const P = pt.pinch;
    const hotU = alloc.hot.filter(u => u.Q > 1e-6).length, coldU = alloc.cold.filter(u => u.Q > 1e-6).length;
    if (P === null) {
      const n = ps.length + hotU + coldU;
      return { above: 0, below: 0, total: Math.max(0, n - 1) };
    }
    const above = ps.filter(s => s.Shi > P + 1e-9).length + hotU;
    const below = ps.filter(s => s.Slo < P - 1e-9).length + coldU;
    return { above: Math.max(0, above - 1), below: Math.max(0, below - 1), total: Math.max(0, above - 1) + Math.max(0, below - 1) };
  }

  /** Volledige analyse bij één ΔTmin. */
  function analyse(streams, opt) {
    const dTmin = opt.dTmin;
    const ps = prepare(streams, dTmin);
    const pt = problemTable(ps);
    const alloc = allocate(pt, ps, dTmin, opt.hot || [], opt.cold || []);
    const area = areaTarget(ps, alloc);
    const units = unitsTarget(ps, pt, alloc);
    const sumHot = ps.filter(s => s.hot).reduce((a, s) => a + s.Q, 0);
    const sumCold = ps.filter(s => !s.hot).reduce((a, s) => a + s.Q, 0);
    const recovery = sumCold - pt.QH;
    const hc = composite(ps.filter(s => s.hot), 0);
    const cc = composite(ps.filter(s => !s.hot), pt.QC);
    const gcc = pt.cascade.map(c => ({ T: c.T, H: c.R }));
    // kosten
    const c = opt.cost || {};
    const hours = c.hours ?? 6000;
    const eCost = alloc.hot.concat(alloc.cold).reduce((a, u) => a + u.Q * (u.price || 0) / 1000 * hours, 0); // €/jaar (prijs in €/MWh)
    const unitCost = (n, Aside) => n > 0 && isFinite(Aside) ? n * ((c.a ?? 15000) + (c.b ?? 600) * Math.pow(Aside / n, c.c ?? 0.8)) : (n > 0 ? Infinity : 0);
    const capital = unitCost(units.total, area.A);
    const r = (c.rate ?? 8) / 100, N = c.years ?? 10;
    const af = r > 0 ? r / (1 - Math.pow(1 + r, -N)) : 1 / N;
    const total = eCost + capital * af;
    return { dTmin, ps, pt, alloc, area, units, sumHot, sumCold, recovery, hc, cc, gcc, eCost, capital, af, total };
  }

  /** ΔTmin-sweep (supertargeting). */
  function sweep(streams, opt, from = 1, to = 40, step = 1) {
    const rows = [];
    for (let d = from; d <= to + 1e-9; d += step) {
      try { const a = analyse(streams, { ...opt, dTmin: d }); rows.push({ dTmin: d, QH: a.pt.QH, QC: a.pt.QC, A: a.area.A, units: a.units.total, eCost: a.eCost, capAnn: a.capital * a.af, total: a.total, ok: a.alloc.ok }); }
      catch (e) { /* overslaan */ }
    }
    const valid = rows.filter(r => isFinite(r.total) && r.ok);
    const best = valid.length ? valid.reduce((a, b) => b.total < a.total ? b : a) : null;
    return { rows, best };
  }

  /** Netwerkrooster: warmte van elke stroom boven en onder de pinch. */
  function gridSplit(ps, pinch) {
    return ps.map(s => {
      if (pinch === null) return { ...s, Qabove: s.Q, Qbelow: 0 };
      const S = pinch;
      const above = Math.max(0, s.Shi - Math.max(S, s.Slo)) * s.CP;
      return { ...s, Qabove: Math.min(s.Q, above), Qbelow: s.Q - Math.min(s.Q, above) };
    });
  }

  root.Pinch = { prepare, problemTable, composite, tAt, allocate, areaTarget, unitsTarget, analyse, sweep, gridSplit };
})(typeof window !== 'undefined' ? window : globalThis);
