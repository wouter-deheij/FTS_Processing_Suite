/* ============================================================
   lib/membrane.js — Membraanfiltratie (MF/UF/NF/RO) voor The Processing Suite
   - Stofoverdracht in het kanaal: Lévêque (laminair), Deissler/Linton–Sherwood (turbulent buis),
     Schock & Miquel (spiraalgewonden met spacer)
   - Flux: filmmodel met concentratiepolarisatie, osmotische druk aan de wand (π = a·C + b·C²),
     intrinsieke retentie, gellimiet (C_w ≤ C_g) en fluxbehoud door vervuiling
   - Indikken: batch (integratie over VCR) en continu feed-and-bleed in n trappen
   - Diafiltratie: continu en discontinu
   Eenheden: J in L/m²·h (LMH), Lp in LMH/bar, druk in bar, C in g/L, D in m²/s, μ in Pa·s.
   ============================================================ */
(function (root) {
  'use strict';
  const LMH = 3.6e6;                     // m/s → L/m²h

  /** Stofoverdrachtscoëfficiënt k (m/s), Re, Sc, Sh en kanaaldrukval (bar). */
  function transfer(o) {
    const { type, dh, Lc, v, rho, mu, D } = o;
    const Re = rho * v * dh / mu, Sc = mu / (rho * D);
    let Sh, f, corr;
    if (type === 'spiral') { Sh = 0.065 * Math.pow(Re, 0.875) * Math.pow(Sc, 0.25); f = 6.23 * Math.pow(Re, -0.3); corr = 'Schock & Miquel (spacer)'; }
    else if (Re < 2100) { Sh = 1.62 * Math.cbrt(Re * Sc * dh / Lc); f = 64 / Re; corr = 'Lévêque (laminair)'; }
    else { Sh = 0.023 * Math.pow(Re, 0.83) * Math.pow(Sc, 1 / 3); f = 0.316 * Math.pow(Re, -0.25); corr = 'Deissler (turbulent)'; }
    const k = Sh * D / dh;
    const dP = f * Lc / dh * rho * v * v / 2 / 1e5;
    return { k, Re, Sc, Sh, f, dP, corr };
  }

  const piOf = (C, a, b) => a * C + b * C * C;
  // wandconcentratie bij flux J (filmmodel met intrinsieke retentie R)
  // = Cb·e/(R + (1−R)·e) met e = exp(J/k), herschreven zodat grote J/k niet overloopt (limiet Cb/(1−R))
  const wall = (Cb, J, k, R) => Cb / (R * Math.exp(-J / (k * LMH)) + (1 - R));

  /** Flux bij bulkconcentratie Cb. o: { Lp, TMP, R, a, b, Cg, keep (0–1), k } */
  function flux(o, Cb) {
    const Lp = o.Lp * (o.keep ?? 1), k = o.k, R = o.R;
    const f = J => { const Cw = wall(Cb, J, k, R), Cp = (1 - R) * Cw; return J - Lp * (o.TMP - (piOf(Cw, o.a, o.b) - piOf(Cp, o.a, o.b))); };
    let Jo;
    if (f(0) >= 0) Jo = 0;                                           // osmotische druk ≥ TMP: geen flux
    else { let lo = 0, hi = Lp * o.TMP; for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; } Jo = (lo + hi) / 2; }
    // gellimiet: Cw(J) = Cg
    let Jg = Infinity;
    if (isFinite(o.Cg) && o.Cg > Cb) {
      let lo = 0, hi = 1e4; for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (wall(Cb, m, k, R) < o.Cg) lo = m; else hi = m; } Jg = (lo + hi) / 2;
    } else if (isFinite(o.Cg) && o.Cg <= Cb) Jg = 0;
    const J = Math.min(Jo, Jg);
    const Cw = wall(Cb, J, k, R);
    return { J, Jo, Jg, Cw, Cp: (1 - R) * Cw, CP: Cw / Cb, limit: Jg < Jo ? 'gel' : 'druk', Jw: Lp * o.TMP, piW: piOf(Cw, o.a, o.b) };
  }

  /** Batch-indikken: integreer van VCR 1 tot VCRend. Geeft tijd per m² (h·m²) en profiel. */
  function batch(o, C0, V0, VCRend, A) {
    const N = 300, pts = [];
    let t = 0, Vp = 0, mPerm = 0;                                     // V in m³, mPerm = massa opgeloste stof in permeaat (kg)
    let V = V0, M = C0 * V0;                                          // M in g/L·m³ = kg
    const Vend = V0 / VCRend, dV = (V0 - Vend) / N;
    for (let i = 0; i <= N; i++) {
      const Cb = M / V, r = flux(o, Cb);
      pts.push({ VCR: V0 / V, Cb, J: r.J, Cp: r.Cp, limit: r.limit, t });
      if (i === N) break;
      if (r.J <= 1e-6) return { ok: false, pts, t: Infinity, msg: `De flux valt weg bij VCR ${(V0 / V).toFixed(2)} (C = ${Cb.toFixed(0)} g/L): osmotische druk of gellaag bereikt.` };
      // stap: dV permeaat met concentratie Cp
      const r2 = flux(o, M / (V - dV / 2));                           // flux op het middelpunt van de stap (tijd)
      t += dV * 1000 / (r2.J * A);                                    // h
      const Cp = r.Cp;                                                // permeaatconcentratie aan het begin van de stap (exact bij R = 0)
      M -= Cp * dV; V -= dV; Vp += dV; mPerm += Cp * dV;
    }
    const Cend = M / V;
    return { ok: true, pts, t, Vp, Cend, yieldR: M / (C0 * V0), Jmean: Vp * 1000 / (t * A), mPerm };
  }

  /** Continu feed-and-bleed met n trappen (gelijke VCR-verhouding per trap). F in m³/h. */
  function continuous(o, C0, F, VCRend, n) {
    const stages = [];
    let Fin = F, Cin = C0, Atot = 0;
    for (let i = 1; i <= n; i++) {
      const Fout = F / Math.pow(VCRend, i / n);
      const P = Fin - Fout;                                           // permeaat m³/h
      // retentaatconcentratie Cr met permeaatverlies: Fin·Cin = P·Cp + Fout·Cr, Cp = (1−R_obs)·Cr waarbij R_obs volgt uit flux bij Cr
      let Cr = Cin * Fin / Fout, r;
      for (let it = 0; it < 50; it++) { r = flux(o, Cr); const Robs = 1 - r.Cp / Cr; const Cn = Fin * Cin / (Fout + P * (1 - Robs)); if (Math.abs(Cn - Cr) < 1e-9 * Cr) { Cr = Cn; break; } Cr = Cn; }
      r = flux(o, Cr);
      const A = r.J > 1e-6 ? P * 1000 / r.J : Infinity;
      Atot += A;
      stages.push({ i, Fin, Fout, P, Cin, Cr, J: r.J, Cp: r.Cp, A, limit: r.limit, CP: r.CP });
      Fin = Fout; Cin = Cr;
    }
    const last = stages[stages.length - 1];
    return { stages, Atot, Cend: last.Cr, Pt: F - last.Fout, yieldR: last.Fout * last.Cr / (F * C0), Jmean: (F - last.Fout) * 1000 / Atot };
  }

  /** Diafiltratie. sig = retentie van de uit te wassen component, R = retentie van het product. */
  function diafiltration(mode, sig, R, target, dilution) {
    // target = gewenste restfractie (bijv. 0,1 = 90 % verwijderd)
    if (mode === 'cont') {
      const N = -Math.log(target) / Math.max(1e-9, 1 - sig);
      return { N, water: N, loss: 1 - Math.exp(-N * (1 - R)) };
    }
    // discontinu: per stap verdunnen met factor d en weer indikken tot het oorspronkelijke volume
    const d = dilution;                                              // toegevoegd water per stap / retentaatvolume
    const per = Math.pow(1 / (1 + d), 1 - sig);                       // restfractie per stap (benadering Cheryan, constant σ)
    const steps = Math.ceil(Math.log(target) / Math.log(per));
    return { steps, N: steps * d, water: steps * d, loss: 1 - Math.pow(1 / (1 + d), steps * (1 - R)), per };
  }

  root.Membrane = { transfer, flux, batch, continuous, diafiltration, wall, LMH };
})(typeof window !== 'undefined' ? window : globalThis);
