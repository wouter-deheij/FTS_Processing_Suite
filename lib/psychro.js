// Psychro — vochtige lucht (psychrometrie) voor The Processing Suite
// Gebaseerd op ASHRAE Handbook Fundamentals (2017), hoofdstuk 1:
//  - verzadigingsdampdruk: Hyland & Wexler (boven ijs < 0 °C, boven water ≥ 0 °C)
//  - absolute vochtigheid, enthalpie, natteboltemperatuur, specifiek volume
// Eenheden: T in °C, P in Pa, W (= x) in kg water / kg droge lucht, h in kJ/kg droge lucht.
(function () {
  'use strict';

  const RDA = 287.042;     // J/(kg·K) droge lucht
  const MW_RATIO = 0.621945;
  const P_STD = 101325;    // Pa

  // Verzadigingsdampdruk [Pa], -100 ... 200 °C
  function pws(TC) {
    const T = TC + 273.15;
    if (TC < 0) {
      return Math.exp(-5.6745359e3 / T + 6.3925247 - 9.677843e-3 * T + 6.2215701e-7 * T * T
        + 2.0747825e-9 * T ** 3 - 9.484024e-13 * T ** 4 + 4.1635019 * Math.log(T));
    }
    return Math.exp(-5.8002206e3 / T + 1.3914993 - 4.8640239e-2 * T + 4.1764768e-5 * T * T
      - 1.4452093e-8 * T ** 3 + 6.5459673 * Math.log(T));
  }

  function W_from_pw(pw, P) { return MW_RATIO * pw / (P - pw); }
  function pw_from_W(W, P) { return W * P / (MW_RATIO + W); }
  function Wsat(TC, P) {
    const p = pws(TC);
    return p >= P ? Infinity : W_from_pw(p, P);
  }
  function enthalpy(TC, W) { return 1.006 * TC + W * (2501 + 1.86 * TC); }
  function T_from_hW(h, W) { return (h - 2501 * W) / (1.006 + 1.86 * W); }

  function bisect(f, lo, hi, n = 80) {
    let flo = f(lo);
    for (let i = 0; i < n; i++) {
      const mid = (lo + hi) / 2, fm = f(mid);
      if ((fm > 0) === (flo > 0)) { lo = mid; flo = fm; } else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // Dauwpunt (onder 0 °C: rijppunt) [°C]
  function dewPoint(pw) {
    if (!(pw > 0)) return -Infinity;
    return bisect(t => pws(t) - pw, -100, 200);
  }

  // W bij gegeven T en natteboltemperatuur (ASHRAE vgl. 33/35)
  function W_from_Twb(TC, Twb, P) {
    const Ws = Wsat(Twb, P);
    if (Twb >= 0) return ((2501 - 2.326 * Twb) * Ws - 1.006 * (TC - Twb)) / (2501 + 1.86 * TC - 4.186 * Twb);
    return ((2830 - 0.24 * Twb) * Ws - 1.006 * (TC - Twb)) / (2830 + 1.86 * TC - 2.1 * Twb);
  }
  function wetBulb(TC, W, P) {
    const hiT = Math.min(TC, 100);
    return bisect(t => W_from_Twb(TC, t, P) - W, -100, hiT);
  }

  // Volledige toestand uit T [°C] en W [kg/kg]
  function fromTW(TC, W, P) {
    P = P || P_STD;
    const pw = pw_from_W(W, P);
    const ps = pws(TC);
    const Ws = Wsat(TC, P);
    const sat = W > Ws * (1 + 1e-9);
    const T = TC + 273.15;
    const v = RDA * T * (1 + 1.607858 * W) / P;          // m³/kg droge lucht
    return {
      T: TC, W, x: W * 1000, P,
      RH: Math.min(pw / ps, sat ? Infinity : 1) * 100,
      RHraw: pw / ps * 100,
      pw, pws: ps, Ws,
      h: enthalpy(TC, W),
      Tdp: dewPoint(pw),
      Twb: sat ? TC : wetBulb(TC, W, P),
      v,                                                  // m³/kg droge lucht
      rho: (1 + W) / v,                                   // kg vochtige lucht / m³
      fog: sat                                            // oververzadigd (nevel)
    };
  }

  // Toestand uit twee grootheden. spec: { T, RH, x (g/kg), W, Twb, Tdp, h }
  function state(spec, P) {
    P = P || P_STD;
    const has = k => spec[k] !== undefined && spec[k] !== null && isFinite(spec[k]);
    let W;
    if (has('x')) W = spec.x / 1000;
    if (has('W')) W = spec.W;
    if (has('T')) {
      const T = spec.T;
      if (W === undefined) {
        if (has('RH')) {
          if (spec.RH < 0 || spec.RH > 100) throw new Error('Relatieve vochtigheid moet tussen 0 en 100 % liggen.');
          const pw = spec.RH / 100 * pws(T);
          if (pw >= P) throw new Error('Dampdruk ≥ luchtdruk: deze toestand bestaat niet bij deze druk.');
          W = W_from_pw(pw, P);
        } else if (has('Twb')) {
          if (spec.Twb > T) throw new Error('Natteboltemperatuur kan niet hoger zijn dan de droge-boltemperatuur.');
          if (pws(spec.Twb) >= P) throw new Error('Natteboltemperatuur kan bij deze druk niet boven het kookpunt van water liggen.');
          W = W_from_Twb(T, spec.Twb, P);
        } else if (has('Tdp')) {
          if (spec.Tdp > T) throw new Error('Dauwpunt kan niet hoger zijn dan de luchttemperatuur.');
          if (pws(spec.Tdp) >= P) throw new Error('Dauwpunt kan bij deze druk niet boven het kookpunt van water liggen.');
          W = W_from_pw(pws(spec.Tdp), P);
        } else if (has('h')) {
          W = (spec.h - 1.006 * T) / (2501 + 1.86 * T);
        } else throw new Error('Geef naast T nog een tweede grootheid op.');
      }
      if (!(W >= 0)) throw new Error('Deze combinatie geeft een negatieve vochtigheid.');
      return fromTW(T, W, P);
    }
    if (W !== undefined && has('h')) {
      if (W < 0) throw new Error('Absolute vochtigheid moet ≥ 0 zijn.');
      return fromTW(T_from_hW(spec.h, W), W, P);
    }
    if (W !== undefined && has('RH')) {
      if (!(spec.RH > 0 && spec.RH <= 100)) throw new Error('Relatieve vochtigheid moet tussen 0 en 100 % liggen.');
      const pw = pw_from_W(W, P);
      const T = bisect(t => pws(t) * spec.RH / 100 - pw, -100, 200);
      return fromTW(T, W, P);
    }
    throw new Error('Deze combinatie van grootheden wordt niet ondersteund.');
  }

  // Luchtdruk op hoogte z [m] (ASHRAE standaardatmosfeer) [Pa]
  function pressureAtAltitude(z) { return 101325 * Math.pow(1 - 2.25577e-5 * z, 5.2559); }

  // Massastroom droge lucht [kg/s] uit volumestroom [m³/h] bij toestand s
  function mDryAir(Vm3h, s) { return Vm3h / 3600 / s.v; }

  // Menging van stromen (massastromen droge lucht in willekeurige maar gelijke eenheid)
  function mix(s1, m1, s2, m2, P) {
    const m = m1 + m2;
    const W = (m1 * s1.W + m2 * s2.W) / m;
    const h = (m1 * s1.h + m2 * s2.h) / m;
    return fromTW(T_from_hW(h, W), W, P || s1.P);
  }

  // Koelbatterij met batterij-dauwpunt (ADP) en bypassfactor BF
  // Uitgang = BF·inlaat + (1−BF)·verzadigde lucht op ADP (lineair in h en W).
  function coil(s1, ADP, BF, P) {
    P = P || s1.P;
    const Wadp = Wsat(ADP, P);
    if (Wadp >= s1.W) {
      // droge koeling: geen condensatie, W constant
      const T = BF * s1.T + (1 - BF) * ADP;
      return { out: fromTW(T, s1.W, P), condensing: false };
    }
    const sAdp = fromTW(ADP, Wadp, P);
    const W = BF * s1.W + (1 - BF) * Wadp;
    const h = BF * s1.h + (1 - BF) * sAdp.h;
    return { out: fromTW(T_from_hW(h, W), W, P), condensing: true, adp: sAdp };
  }

  // Benodigde ADP om met bypassfactor BF op uitgangs-W uit te komen
  function adpForW(s1, Wout, BF, P) {
    const WsAdp = (Wout - BF * s1.W) / (1 - BF);
    if (!(WsAdp > 0)) throw new Error('Doel-vochtigheid niet haalbaar met deze bypassfactor.');
    return dewPoint(pw_from_W(WsAdp, P || s1.P));
  }

  window.Psychro = {
    pws, Wsat, enthalpy, T_from_hW, dewPoint, wetBulb, W_from_Twb, W_from_pw, pw_from_W,
    fromTW, state, pressureAtAltitude, mDryAir, mix, coil, adpForW, P_STD,
    CP_W: 4.186,          // kJ/kg·K water
    H_STEAM: 2676         // kJ/kg, verzadigde stoom 1 atm (bevochtiging)
  };
})();
