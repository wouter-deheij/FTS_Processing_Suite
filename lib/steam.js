// Steam — betrouwbare laag rond NeutriumJS.thermo.IAPWS97 (IAPWS-IF97)
// The Processing Suite
//
// Waarom deze laag?
//  - De bibliotheek berekent eenfasige toestanden correct, maar PH/PS-oplossingen in het
//    tweefasengebied (natte stoom) geven onzinwaarden. Hier wordt dat zelf afgehandeld.
//  - De verzadigingsfuncties in de bibliotheek hebben omgedraaide namen:
//      PT.r4_P_Tsat(p [MPa]) -> T_sat [K]
//      PT.r4_T_Psat(T [K])   -> p_sat [MPa]
//  - Verzadigde vloeistof/damp: region 1 resp. region 2 direct op (p_sat, T_sat).
//
// Eenheden intern: p in MPa (absoluut), T in K, h/u in kJ/kg, s in kJ/(kg·K), v in m³/kg.
// Geldigheid verzadiging: 0.01 °C ... 350 °C (p ≤ 16.53 MPa). Daarboven region 3: niet ondersteund.
(function () {
  'use strict';

  const T_TRIPLE = 273.16;          // K
  const P_TRIPLE = 0.000611657;     // MPa
  const T_SAT_MAX = 623.15;         // K — grens region 1/2 met region 3
  const P_SAT_MAX = 16.5291642526;  // MPa — p_sat(623.15 K)
  const P_CRIT = 22.064;            // MPa
  const T_CRIT = 647.096;           // K

  function lib() {
    const L = window.NeutriumJS && NeutriumJS.thermo && NeutriumJS.thermo.IAPWS97;
    if (!L) throw new Error('Stoombibliotheek (lib/neutriumJS.thermo.IAPWS97.min.js) niet geladen.');
    return L;
  }

  function pack(r, phase, x) {
    return {
      p: r.p, T: r.t, h: r.h, s: r.s, u: r.u, v: r.v, rho: r.rho,
      cp: r.cp, cv: r.cv, w: r.w, mu: r.mu, k: r.k,
      x: (x === undefined ? null : x), phase
    };
  }

  function checkSatP(p) {
    if (!(p >= P_TRIPLE)) throw new Error('Druk lager dan het tripelpunt (0.00611657 bar).');
    if (p > P_SAT_MAX) throw new Error('Verzadiging boven 165 bar (350 °C) wordt niet ondersteund.');
  }
  function checkSatT(T) {
    if (!(T >= T_TRIPLE - 1e-9)) throw new Error('Temperatuur onder het tripelpunt (0.01 °C).');
    if (T > T_SAT_MAX) throw new Error('Verzadiging boven 350 °C wordt niet ondersteund.');
  }

  function satFrom(p, T) {
    const L = lib();
    const l = L.PT.r1(p, T);
    const g = L.PT.r2(p, T);
    const liq = pack(l, 'verzadigde vloeistof', 0);
    const vap = pack(g, 'verzadigde damp', 1);
    return {
      p, T, liq, vap,
      hf: liq.h, hg: vap.h, hfg: vap.h - liq.h,
      sf: liq.s, sg: vap.s, sfg: vap.s - liq.s,
      vf: liq.v, vg: vap.v, uf: liq.u, ug: vap.u
    };
  }

  // Verzadiging bij druk p [MPa]
  function satP(p) {
    checkSatP(p);
    const T = lib().PT.r4_P_Tsat(p);
    return satFrom(p, T);
  }

  // Verzadiging bij temperatuur T [K]
  function satT(T) {
    checkSatT(T);
    const p = lib().PT.r4_T_Psat(T);
    return satFrom(p, T);
  }

  function Tsat(p) { checkSatP(p); return lib().PT.r4_P_Tsat(p); }
  function Psat(T) { checkSatT(T); return lib().PT.r4_T_Psat(T); }

  // Natte stoom met dampkwaliteit x (0..1)
  function mix(sat, x) {
    if (!(x >= 0 && x <= 1)) throw new Error('Dampkwaliteit x moet tussen 0 en 1 liggen.');
    const lin = (a, b) => a + x * (b - a);
    const v = lin(sat.vf, sat.vg);
    return {
      p: sat.p, T: sat.T, h: lin(sat.hf, sat.hg), s: lin(sat.sf, sat.sg), u: lin(sat.uf, sat.ug),
      v, rho: 1 / v, cp: NaN, cv: NaN, w: NaN, mu: NaN, k: NaN,
      x, phase: x === 0 ? 'verzadigde vloeistof' : x === 1 ? 'verzadigde damp' : 'natte stoom'
    };
  }

  function singlePhaseLabel(p, T) {
    if (p >= P_CRIT && T >= T_CRIT) return 'superkritisch';
    if (p >= P_CRIT) return 'vloeistof (boven kritische druk)';
    if (T >= T_CRIT) return 'gas';
    if (p > P_SAT_MAX) return T < lib().PT.r4_P_Tsat(Math.min(p, P_CRIT)) ? 'vloeistof' : 'oververhitte damp';
    return T < lib().PT.r4_P_Tsat(p) ? 'onderkoelde vloeistof' : 'oververhitte damp';
  }

  // Toestand uit druk [MPa] en temperatuur [K]
  function pT(p, T) {
    if (p <= P_SAT_MAX && p >= P_TRIPLE) {
      const Ts = lib().PT.r4_P_Tsat(p);
      if (Math.abs(T - Ts) < 1e-6) {
        throw new Error('T is precies de verzadigingstemperatuur: de toestand is dan niet eenduidig. Gebruik p + x.');
      }
    }
    const r = lib().PT.solve(p, T);
    if (!isFinite(r.h)) throw new Error('Buiten het geldigheidsgebied van IF97.');
    return pack(r, singlePhaseLabel(p, T));
  }

  // Toestand uit druk [MPa] en enthalpie [kJ/kg]
  function pH(p, h) {
    if (p <= P_SAT_MAX) {
      const sat = satP(p);
      if (h > sat.hf && h < sat.hg) return mix(sat, (h - sat.hf) / sat.hfg);
      if (h === sat.hf) return mix(sat, 0);
      if (h === sat.hg) return mix(sat, 1);
    }
    const r = lib().PH.solve(p, h);
    if (!isFinite(r.t) || r.t > 2273.15 || r.t < 273.0) throw new Error('Buiten het geldigheidsgebied van IF97.');
    return pack(r, singlePhaseLabel(p, r.t));
  }

  // Toestand uit druk [MPa] en entropie [kJ/kg·K]
  function pS(p, s) {
    if (p <= P_SAT_MAX) {
      const sat = satP(p);
      if (s > sat.sf && s < sat.sg) return mix(sat, (s - sat.sf) / sat.sfg);
    }
    const r = lib().PS.solve(p, s);
    if (!isFinite(r.t) || r.t > 2273.15 || r.t < 273.0) throw new Error('Buiten het geldigheidsgebied van IF97.');
    return pack(r, singlePhaseLabel(p, r.t));
  }

  function px(p, x) { return mix(satP(p), x); }
  function Tx(T, x) { return mix(satT(T), x); }

  // Vloeibaar water bij druk p en temperatuur T (onder T_sat); handig voor condensaat
  function liquid(p, T) {
    const Ts = lib().PT.r4_P_Tsat(Math.min(p, P_SAT_MAX));
    if (T >= Ts) return satFrom(p, Ts).liq;
    return pT(p, T);
  }

  // Eenheden
  const BAR_ATM = 1.01325;
  const C2K = c => c + 273.15;
  const K2C = k => k - 273.15;
  const bar2MPa = b => b / 10;
  const MPa2bar = m => m * 10;

  window.Steam = {
    satP, satT, Tsat, Psat, pT, pH, pS, px, Tx, liquid, mix,
    C2K, K2C, bar2MPa, MPa2bar, BAR_ATM,
    limits: { T_TRIPLE, P_TRIPLE, T_SAT_MAX, P_SAT_MAX, P_CRIT, T_CRIT }
  };
})();
