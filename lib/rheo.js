/* ============================================================
   lib/rheo.js — Reologie en niet-Newtonse leidingstroming (The Processing Suite)
   Modellen: Newton, power-law (Ostwald), Bingham, Herschel–Bulkley, Casson.
   Fitten met kleinste kwadraten; leidingstroming via Rabinowitsch–Mooney (laminair, elk model),
   gegeneraliseerd Reynoldsgetal (Metzner–Reed met n', K'), turbulent Dodge–Metzner,
   kritisch Re volgens Mishra & Tripathi (power-law) en Hanks (Bingham/HB, via Hedström).
   SI-eenheden: τ in Pa, γ̇ in 1/s, K in Pa·sⁿ, D in m, v in m/s.
   ============================================================ */
(function (root) {
  'use strict';
  const MODELS = {
    newton: { name: 'Newton', params: ['mu'] },
    pl: { name: 'Power-law', params: ['K', 'n'] },
    bingham: { name: 'Bingham', params: ['t0', 'mu'] },
    hb: { name: 'Herschel–Bulkley', params: ['t0', 'K', 'n'] },
    casson: { name: 'Casson', params: ['t0', 'mu'] }
  };
  // schuifspanning bij afschuifsnelheid
  function tau(m, p, g) {
    switch (m) {
      case 'newton': return p.mu * g;
      case 'pl': return p.K * Math.pow(g, p.n);
      case 'bingham': return p.t0 + p.mu * g;
      case 'hb': return p.t0 + p.K * Math.pow(g, p.n);
      case 'casson': { const s = Math.sqrt(p.t0) + Math.sqrt(p.mu * g); return s * s; }
    }
  }
  // afschuifsnelheid bij schuifspanning (0 onder de vloeigrens)
  function gdot(m, p, t) {
    switch (m) {
      case 'newton': return t / p.mu;
      case 'pl': return Math.pow(t / p.K, 1 / p.n);
      case 'bingham': return t <= p.t0 ? 0 : (t - p.t0) / p.mu;
      case 'hb': return t <= p.t0 ? 0 : Math.pow((t - p.t0) / p.K, 1 / p.n);
      case 'casson': { if (t <= p.t0) return 0; const s = Math.sqrt(t) - Math.sqrt(p.t0); return s * s / p.mu; }
    }
  }
  const t0 = p => p.t0 || 0;

  function linreg(x, y) {
    const n = x.length, mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
    let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; }
    const b = sxx > 0 ? sxy / sxx : 0; return { a: my - b * mx, b };
  }
  function stats(m, p, G, T) {
    const my = T.reduce((a, b) => a + b, 0) / T.length;
    let sse = 0, sst = 0, sre = 0;
    G.forEach((g, i) => { const f = tau(m, p, g); sse += (T[i] - f) ** 2; sst += (T[i] - my) ** 2; sre += ((T[i] - f) / T[i]) ** 2; });
    return { sse, r2: sst > 0 ? 1 - sse / sst : 1, rmsRel: Math.sqrt(sre / T.length) };
  }
  // golden-section op één variabele
  function golden(f, a, b, it = 80) {
    const r = (Math.sqrt(5) - 1) / 2; let c = b - r * (b - a), d = a + r * (b - a), fc = f(c), fd = f(d);
    for (let i = 0; i < it; i++) { if (fc < fd) { b = d; d = c; fd = fc; c = b - r * (b - a); fc = f(c); } else { a = c; c = d; fc = fd; d = a + r * (b - a); fd = f(d); } }
    return (a + b) / 2;
  }
  // kleinste kwadraten in τ (relatief gewogen: geschikt over meerdere decaden)
  function fit(m, G, T) {
    const w = T.map(t => 1 / (t * t));
    const wls = (x, y) => { // gewogen lineair y = a + b x
      let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      x.forEach((xi, i) => { sw += w[i]; sx += w[i] * xi; sy += w[i] * y[i]; sxx += w[i] * xi * xi; sxy += w[i] * xi * y[i]; });
      const b = (sw * sxy - sx * sy) / (sw * sxx - sx * sx); return { a: (sy - b * sx) / sw, b };
    };
    const tmin = Math.min(...T);
    let p;
    if (m === 'newton') { let num = 0, den = 0; G.forEach((g, i) => { num += w[i] * g * T[i]; den += w[i] * g * g; }); p = { mu: num / den }; }
    else if (m === 'pl') { const r = linreg(G.map(Math.log), T.map(Math.log)); p = { K: Math.exp(r.a), n: r.b }; }
    else if (m === 'bingham') { const r = wls(G, T); p = { t0: Math.max(0, r.a), mu: r.b }; if (r.a < 0) { let num = 0, den = 0; G.forEach((g, i) => { num += w[i] * g * T[i]; den += w[i] * g * g; }); p = { t0: 0, mu: num / den }; } }
    else if (m === 'casson') { const r = wls(G.map(Math.sqrt), T.map(Math.sqrt)); p = { t0: Math.max(0, r.a) ** 2, mu: r.b * r.b }; }
    else if (m === 'hb') {
      const sub = t0v => { const ok = T.map((t, i) => [G[i], t - t0v]).filter(q => q[1] > 0); const r = linreg(ok.map(q => Math.log(q[0])), ok.map(q => Math.log(q[1]))); return { t0: t0v, K: Math.exp(r.a), n: r.b }; };
      const obj = t0v => { const q = sub(t0v); return isFinite(q.K) && isFinite(q.n) && q.n > 0 ? stats('hb', q, G, T).rmsRel : 1e9; };
      const best = golden(obj, 0, 0.98 * tmin);
      p = obj(best) <= obj(0) ? sub(best) : sub(0);
    }
    return { model: m, p, ...stats(m, p, G, T) };
  }
  function fitAll(G, T) { return Object.keys(MODELS).map(m => { try { return fit(m, G, T); } catch (e) { return null; } }).filter(r => r && isFinite(r.sse)); }

  /** Laminaire stroming in een buis: debiet per wandschuifspanning (Rabinowitsch–Mooney). */
  function qOfTw(m, p, tw, R) {
    // Q = π R³ / τw³ ∫_0^τw τ² γ̇(τ) dτ  (Simpson, fijn rooster nabij τ0)
    const a = Math.min(t0(p), tw); if (tw <= a) return 0;
    const n = 400, h = (tw - a) / n; let s = 0;
    for (let i = 0; i <= n; i++) { const t = a + i * h, f = t * t * gdot(m, p, t); s += (i === 0 || i === n ? 1 : i % 2 ? 4 : 2) * f; }
    return Math.PI * R ** 3 / tw ** 3 * s * h / 3;
  }
  function twLaminar(m, p, Q, R) {
    let lo = t0(p) * (1 + 1e-9) + 1e-12, hi = Math.max(10 * lo, 1);
    while (qOfTw(m, p, hi, R) < Q) { hi *= 2; if (hi > 1e9) break; }
    for (let i = 0; i < 100; i++) { const mid = Math.sqrt(lo * hi); if (qOfTw(m, p, mid, R) < Q) lo = mid; else hi = mid; }
    return Math.sqrt(lo * hi);
  }
  /** Volledige drukvalberekening. o: {model, p, rho, D, L, Q (m³/s), K (fittingen), dz, eta} */
  function pipe(o) {
    const { model: m, p, rho, D } = o, R = D / 2, A = Math.PI * R * R, v = o.Q / A;
    const twL = twLaminar(m, p, o.Q, R);
    // n' = d ln τw / d ln(8v/D)
    const g8 = 8 * v / D, eps = 0.02;
    const tw1 = twLaminar(m, p, o.Q * (1 - eps), R), tw2 = twLaminar(m, p, o.Q * (1 + eps), R);
    const nP = Math.log(tw2 / tw1) / Math.log((1 + eps) / (1 - eps));
    const KP = twL / Math.pow(g8, nP);
    const Re = rho * Math.pow(v, 2 - nP) * Math.pow(D, nP) / (KP * Math.pow(8, nP - 1));
    // kritisch Re
    let ReC = 6464 * nP * Math.pow(2 + nP, (2 + nP) / (1 + nP)) / Math.pow(1 + 3 * nP, 2);   // Mishra & Tripathi
    let He = NaN;
    if (t0(p) > 0) {
      const muP = m === 'hb' ? p.K * Math.pow(g8, p.n - 1) * p.n : (p.mu || KP);       // plastische viscositeit (benadering)
      He = rho * D * D * t0(p) / (muP * muP);
      // Hanks: cc/(1−cc)³ = He/16800, ReC = He/(8·cc)·(1 − 4/3·cc + cc⁴/3)
      let lo = 0, hi = 0.999; for (let i = 0; i < 80; i++) { const c = (lo + hi) / 2; if (c / (1 - c) ** 3 < He / 16800) lo = c; else hi = c; }
      const c = (lo + hi) / 2; const ReCB = He / (8 * c) * (1 - 4 / 3 * c + c ** 4 / 3);
      ReC = Math.max(ReC, isFinite(ReCB) ? ReCB : 0);
    }
    const laminar = Re < ReC;
    let f;   // Fanning
    if (laminar) f = 16 / Re;
    else { // Dodge–Metzner, iteratief
      f = 0.005; for (let i = 0; i < 100; i++) { const rhs = 4 / Math.pow(nP, 0.75) * Math.log10(Re * Math.pow(f, 1 - nP / 2)) - 0.4 / Math.pow(nP, 1.2); const fn = 1 / (rhs * rhs); if (Math.abs(fn - f) < 1e-10) { f = fn; break; } f = 0.5 * f + 0.5 * fn; }
    }
    const tw = laminar ? twL : f * rho * v * v / 2;
    const dPpipe = 4 * tw * o.L / D;
    // fittingen: turbulent K; laminair K·(1 + 1000/Re) — gangbare correctie voor kruipstroming (Hooper-vorm), indicatief
    const Keff = laminar ? o.K * (1 + 1000 / Math.max(Re, 1)) : o.K;
    const dPfit = Keff * rho * v * v / 2;
    const dPz = rho * 9.81 * (o.dz || 0);
    const dP = dPpipe + dPfit + dPz;
    const P = dP * o.Q / (o.eta || 0.6);
    const muApp = tw / g8;                      // schijnbare viscositeit bij de wand (via 8v/D)
    const dPstart = 4 * t0(p) * o.L / D;        // nodig om een stilstaande leiding met vloeigrens in beweging te krijgen
    const rPlug = t0(p) > 0 ? Math.min(1, t0(p) / tw) * R : 0;
    return { v, Re, ReC, laminar, nP, KP, f, tw, twL, dPpipe, dPfit, dPz, dP, P, muApp, dPstart, rPlug, He, gWall: gdot(m, p, tw) };
  }
  /** Laminair snelheidsprofiel u(r). */
  function profile(m, p, tw, R, N = 60) {
    const pts = []; let u = 0;
    const rs = []; for (let i = 0; i <= N; i++) rs.push(R * (1 - i / N));   // van wand naar as
    pts.push({ r: R, u: 0 });
    for (let i = 1; i <= N; i++) { const r1 = rs[i - 1], r2 = rs[i], rm = (r1 + r2) / 2; u += gdot(m, p, tw * rm / R) * (r1 - r2); pts.push({ r: r2, u }); }
    return pts.reverse();
  }
  root.Rheo = { MODELS, tau, gdot, fit, fitAll, pipe, profile, qOfTw, twLaminar };
})(typeof window !== 'undefined' ? window : globalThis);
