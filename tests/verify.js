// Verificatie van de rekenkernen tegen referentiewaarden (IAPWS-IF97, ASHRAE, NIST REFPROP-tabellen, handboeken)
const fs = require('fs'), vm = require('vm');
const B = require('path').join(__dirname, '..', 'lib') + '/';
global.window = globalThis;
['neutriumJS.thermo.IAPWS97.min.js', 'steam.js', 'psychro.js', 'spraydry.js', 'balance.js', 'pinch.js', 'refrig.js', 'rheo.js', 'membrane.js', 'cip.js']
  .forEach(f => vm.runInThisContext(fs.readFileSync(B + f, 'utf8'), { filename: f }));
let pass = 0, fail = 0; const fails = [];
function chk(name, got, ref, tolRel, tolAbs = 0) {
  const ok = isFinite(got) && Math.abs(got - ref) <= Math.max(tolRel * Math.abs(ref), tolAbs);
  if (ok) pass++; else { fail++; fails.push(name); }
  console.log(`${ok ? 'OK  ' : 'FOUT'} ${name}: ${typeof got === 'number' ? +got.toPrecision(6) : got} (ref ${ref}${tolRel ? ', ±' + (tolRel * 100) + '%' : ''}${tolAbs ? ' / ±' + tolAbs : ''})`);
}
const sec = t => console.log('\n== ' + t);

sec('Stoom (IAPWS-IF97 verificatietabellen)');
const S = Steam;
let r = S.pT(3, 300); chk('R1 h(3 MPa,300 K)', r.h, 115.331273, 1e-6); chk('R1 s', r.s, 0.392294792, 1e-6); chk('R1 v', r.v, 0.00100215168, 1e-6);
r = S.pT(3, 500); chk('R1 h(3 MPa,500 K)', r.h, 975.542239, 1e-6); r = S.pT(80, 300); chk('R1 h(80 MPa,300 K)', r.h, 184.142828, 1e-6);
r = S.pT(0.0035, 300); chk('R2 h(0.0035 MPa,300 K)', r.h, 2549.91145, 1e-6); chk('R2 v', r.v, 39.4913866, 1e-6);
r = S.pT(0.0035, 700); chk('R2 h(0.0035 MPa,700 K)', r.h, 3335.68375, 1e-6);
chk('Tsat(0.1 MPa) °C', S.Tsat(0.1) - 273.15, 99.6059, 0, 0.001);
chk('Tsat(1 MPa) °C', S.Tsat(1) - 273.15, 179.886, 0, 0.002);
chk('Psat(300 K) MPa', S.Psat(300), 0.00353658941, 1e-6);
let sat = S.satP(1); chk('hf(1 MPa)', sat.hf, 762.68, 2e-4); chk('hg(1 MPa)', sat.hg, 2777.12, 2e-4);
r = S.pH(1, 2000); chk('x bij p=1 MPa, h=2000', r.x, (2000 - 762.683) / (2777.12 - 762.683), 1e-3);
r = S.pS(1, 6); chk('x bij p=1 MPa, s=6', r.x, (6 - 2.13843) / (6.58498 - 2.13843), 1e-3);
r = S.pH(1, 3000); chk('T oververhit (1 MPa, h=3000) °C (stoomtabel 250/300 °C interp.)', r.T - 273.15, 276.2, 0, 0.5);

sec('Vochtige lucht (ASHRAE Fundamentals 2017 h.1)');
const P = Psychro;
chk('pws(20 °C) Pa', P.pws(20), 2339.3, 1e-3);
chk('pws(60 °C) Pa', P.pws(60), 19946, 1e-3);
chk('pws(-10 °C, ijs) Pa', P.pws(-10), 259.9, 2e-3);
chk('pws(100 °C) Pa', P.pws(100), 101418, 1e-3);
let st = P.state({ T: 30, Twb: 25 });
chk('W bij 30/25 °C nat (ASHRAE vb.)', st.W, 0.01803, 5e-3); chk('h', st.h, 76.3, 3e-3); chk('Tdauw consistent met W', P.pws(st.Tdp), P.pw_from_W(st.W, 101325), 1e-6); chk('RV %', st.RH, 67.3, 0, 0.5);
chk('Ws(20 °C) ASHRAE tabel 2 (tabel incl. versterkingsfactor ≈ 0,4 %)', P.Wsat(20, 101325), 0.014758, 6e-3); chk('Ws(30 °C)', P.Wsat(30, 101325), 0.027329, 6e-3);
chk('v droge lucht 20 °C', P.fromTW(20, 0).v, 0.8301, 1e-3); chk('v verzadigd 20 °C', P.fromTW(20, P.Wsat(20, 101325)).v, 0.8497, 1e-3);
chk('h verzadigd 20 °C', P.fromTW(20, P.Wsat(20, 101325)).h, 57.55, 3e-3); chk('h verzadigd 30 °C', P.fromTW(30, P.Wsat(30, 101325)).h, 100.0, 3e-3);
st = P.state({ T: 20, RH: 50 }); chk('Tnat 20 °C/50 %', st.Twb, 13.8, 0, 0.15);
st = P.state({ T: 25, RH: 60 }); const st2 = P.state({ T: st.T, Twb: st.Twb }); chk('terugrekening Twb → RV', st2.RH, 60, 0, 0.05);
const mx = P.mix(P.state({ T: 0, RH: 80 }), 1, P.state({ T: 30, RH: 50 }), 1);
chk('menging: W = gemiddelde', mx.W, (P.state({ T: 0, RH: 80 }).W + P.state({ T: 30, RH: 50 }).W) / 2, 1e-9);
chk('hoogte 1000 m Pa', P.pressureAtAltitude(1000), 89875, 1e-3);

sec('Koudemiddelen (NIST, IIR-referentie) — PR-EOS: tolerantie p 3 %, h 3 %');
const R = Refrig;
let q = R.sat('R134a', 0); chk('R134a p(0 °C) bar', q.p, 2.928, 0.03); chk('R134a hV(0 °C)', q.hV, 398.6, 0.01); chk('R134a sV(0 °C)', q.sV, 1.7271, 0.01);
q = R.sat('R134a', 40); chk('R134a p(40 °C) bar', q.p, 10.166, 0.03); chk('R134a hL(40)', q.hL, 256.41, 0.02); chk('R134a hV(40) (PR-EOS ±2 %)', q.hV, 419.43, 0.02);
q = R.sat('R134a', -10); chk('R134a p(-10)', q.p, 2.006, 0.03); chk('R134a hV(-10)', q.hV, 392.66, 0.01);
q = R.sat('R717', -10); chk('NH3 p(-10) bar', q.p, 2.908, 0.03); chk('NH3 r(-10) kJ/kg', q.r, 1296.4, 0.04);
q = R.sat('R717', 30); chk('NH3 p(30) bar', q.p, 11.672, 0.03); chk('NH3 r(30)', q.r, 1144.9, 0.04);
q = R.sat('R744', 0); chk('CO2 p(0) bar', q.p, 34.85, 0.03); chk('CO2 r(0)', q.r, 230.9, 0.05);
q = R.sat('R744', -30); chk('CO2 p(-30) bar', q.p, 14.28, 0.03);
q = R.sat('R290', 0); chk('R290 p(0) bar', q.p, 4.745, 0.03); chk('R290 r(0)', q.r, 374.9, 0.04);
q = R.sat('R290', 40); chk('R290 p(40) bar', q.p, 13.69, 0.03);
q = R.sat('R404A', 0); chk('R404A p(0) bar (dauw/bel ≈ 6,0/6,1)', q.p, 6.09, 0.04);
chk('R134a Tsat(p(25 °C)) terug', R.Tsat('R134a', R.sat('R134a', 25).p), 25, 0, 0.01);
let cy = R.cycle1({ fluid: 'R134a', Te: -10, Tc: 40, SHu: 0, SHs: 0, SC: 0, etaIs: 1, Q0: 100 });
chk('R134a −10/40 ideaal COP (tabel ≈ 4,07)', cy.COP, 4.07, 0.04); chk('R134a T pers °C (≈ 45,5)', cy.T2, 45.5, 0, 3);
chk('kringloop energiebalans qc = q0 + w', cy.qc, cy.q0 + cy.w, 1e-9);
cy = R.cycle1({ fluid: 'R717', Te: -15, Tc: 30, SHu: 0, SHs: 0, SC: 0, etaIs: 1, Q0: 100 });
chk('NH3 −15/30 COP (ASHRAE 4,76)', cy.COP, 4.76, 0.04);
const c2 = R.cycle2({ fluid: 'R717', Te: -35, Tc: 35, SHu: 0, SC: 0, etaIs: 1, Q0: 100 });
chk('tweetraps energiebalans Qc = Q0 + P', c2.Qc, 100 + c2.P, 1e-6);
const c1b = R.cycle1({ fluid: 'R717', Te: -35, Tc: 35, SHu: 0, SHs: 0, SC: 0, etaIs: 1, Q0: 100 });
chk('tweetraps beter dan eentraps (COP-winst > 0)', c2.COP > c1b.COP ? 1 : 0, 1, 0);
const tr = R.cycle1({ fluid: 'R744', Te: -5, pHigh: 95, Tgc: 35, SHu: 0, SHs: 0, SC: 0, etaIs: 1, Q0: 100 });
chk('CO2 transkritisch −5/35 °C, 95 bar COP (lit. ≈ 2,9–3,1)', tr.COP, 3.0, 0.1);
chk('CO2 energiebalans', tr.qc, tr.q0 + tr.w, 1e-9);

sec('Sproeidrogen');
const SD = SprayDry, pr = SD.PRODUCTS.smp;
chk('Gordon–Taylor Tg(w=0) = Tgs', SD.Tg(0, 92, 6.7), 92, 1e-12);
chk('Tg(wAtTg(50)) = 50', SD.Tg(SD.wAtTg(50, 92, 6.7), 92, 6.7), 50, 1e-9);
chk('Gordon–Taylor hand (w 0,04)', SD.Tg(0.04, 92, 6.7), (0.96 * 92 + 6.7 * 0.04 * -135) / (0.96 + 6.7 * 0.04), 1e-12);
chk('GAB X(aw=0,3)', SD.gabX(0.3, pr), 0.055 * 10 * 0.285 / ((1 - 0.285) * (1 - 0.285 + 10 * 0.285)), 1e-9);
chk('GAB inverse', SD.gabAw(SD.gabX(0.4, pr), pr), 0.4, 1e-6);
let cyc = SD.cyclone({ mu: 2.0e-5, rhoP: 1200, rhoG: 1.0, Vi: 18, Ne: 6, a: 0.5, b: 0.25, De: 0.5, dg: 50, sg: 2, K: 16 });
chk('Lapple d50 µm (hand: 4,72)', cyc.d50, Math.sqrt(9 * 2e-5 * 0.25 / (2 * Math.PI * 6 * 18 * 1199)) * 1e6, 1e-9);
chk('Shepherd–Lapple Δp Pa (16·ab/De²·½ρv² = 1296)', cyc.dP, 1296, 1e-6);
chk('Masters D32 rotatie (1000 kg/h, 10000 rpm, 0,2 m, 24×0,02)', SD.rotaryD32(1000, 10000, 0.2, 24, 0.02), 1.4e4 * 1000 ** 0.24 / ((2000) ** 0.83 * (0.48) ** 0.12), 1e-9);
const a20 = SD.air(20); chk('lucht μ(20 °C)', a20.mu, 1.813e-5, 0.01); chk('lucht k(20 °C)', a20.k, 0.0257, 0.02); chk('D waterdamp(20 °C)', a20.D, 2.42e-5, 0.06);
const a200 = SD.air(200); chk('lucht k(200 °C)', a200.k, 0.0386, 0.03); chk('lucht μ(200 °C)', a200.mu, 2.58e-5, 0.02);
const dr = SD.droplet({ d0: 60e-6, s0: 0.48, Ta: 90, RH: 5, P: 101325, u: 0.5, Td0: 45, wEnd: 0.04, xsCrust: 0.7, tmax: 10, prod: pr });
chk('druppel: droogt binnen 10 s', dr.tDry !== null ? 1 : 0, 1, 0);
chk('druppel: eindtemp. < luchttemp.', dr.TdFinal < 90 ? 1 : 0, 1, 0);
// massabehoud van de droge stof
chk('druppel: droge stof behouden', dr.mS, 0.48 * dr.m0, 1e-12);

sec('Massa- en energiebalans');
const BL = Balance;
const mdl = { nodes: [{ id: 'a', type: 'bron' }, { id: 'v', type: 'proces', name: 'Verdamper' }, { id: 'p', type: 'product' }, { id: 'd', type: 'verlies' }, { id: 's', type: 'bron' }],
  streams: [{ id: 'f', name: 'voeding', from: 'a', to: 'v', m: 10000, ds: 10, fat: 0, T: 70, phase: 'vl' }, { id: 'c', name: 'concentraat', from: 'v', to: 'p', m: null, ds: 40, fat: null, T: 70, phase: 'vl' },
    { id: 'w', name: 'damp', from: 'v', to: 'd', m: null, ds: 0, fat: 0, T: 70, phase: 'damp' }],
  energy: [{ id: 'e', name: 'stoom', from: 's', to: 'v', kW: null }] };
const sol = BL.solve(mdl);
const gs = id => sol.streams.find(s => s.id === id);
chk('concentraat kg/h (10000·10/40 = 2500)', gs('c').m, 2500, 1e-9); chk('damp kg/h', gs('w').m, 7500, 1e-9);
chk('stoomvermogen kW (7500/3600·(2501+1,86·70) − ...)', sol.energy[0].kW, 7500 / 3600 * (2501 + 1.86 * 70 - 4.18 * 70), 1e-6);
const nb = BL.nodeBalances(mdl, sol, true)[0];
chk('knoopbalans energie sluit', nb.comps.E.in, nb.comps.E.out, 1e-9);

sec('Pinch (Linnhoff-leerboekvoorbeeld, ΔTmin 10 K)');
const PI = Pinch;
const strm = [{ name: 'H1', type: 'hot', Ts: 170, Tt: 60, CP: 3 }, { name: 'H2', type: 'hot', Ts: 150, Tt: 30, CP: 1.5 },
  { name: 'C1', type: 'cold', Ts: 20, Tt: 135, CP: 2 }, { name: 'C2', type: 'cold', Ts: 80, Tt: 140, CP: 4 }];
const an = PI.analyse(strm, { dTmin: 10, hot: [], cold: [] });
chk('QHmin kW', an.pt.QH, 20, 1e-9); chk('QCmin kW', an.pt.QC, 60, 1e-9); chk('pinch verschoven T', an.pt.pinch, 85, 1e-9);
const qh = strm.filter(s => s.type === 'hot').reduce((a, s) => a + s.CP * (s.Ts - s.Tt), 0), qc = strm.filter(s => s.type === 'cold').reduce((a, s) => a + s.CP * (s.Tt - s.Ts), 0);
chk('balans QH − QC = Σkoud − Σwarm', an.pt.QH - an.pt.QC, qc - qh, 1e-9);

sec('Reologie');
const RH = Rheo;
// Buckingham–Reiner: Bingham laminair
{ const t0 = 10, mu = 0.5, R0 = 0.025, tw = 40; const x = t0 / tw;
  const Qref = Math.PI * R0 ** 3 * tw / (4 * mu) * (1 - 4 / 3 * x + x ** 4 / 3);
  chk('Bingham Q(τw) (Buckingham–Reiner)', RH.qOfTw('bingham', { t0, mu }, tw, R0), Qref, 1e-4); }
{ const K = 5, n = 0.5, R0 = 0.02, tw = 30; const Qref = Math.PI * R0 ** 3 * n / (3 * n + 1) * Math.pow(tw / K, 1 / n);
  chk('power-law Q(τw) analytisch', RH.qOfTw('pl', { K, n }, tw, R0), Qref, 1e-4); }
{ const p = RH.pipe({ model: 'newton', p: { mu: 0.001 }, rho: 998, D: 0.05, L: 100, Q: 0.003, K: 0, dz: 0, eta: 1 });
  const v = 0.003 / (Math.PI * 0.025 ** 2), Re = 998 * v * 0.05 / 0.001, fB = 0.079 / Re ** 0.25;
  chk('water turbulent Fanning f vs Blasius', p.f, fB, 0.04); chk('Re', p.Re, Re, 1e-3); }

sec('Membraan & CIP (aanvullend)');
const M = Membrane;
const fx = M.flux({ Lp: 3, TMP: 30, R: 1, a: 0.12, b: 0, Cg: Infinity, k: 20 / 3.6e6 }, 60);
// filmmodel R=1: J = Lp(TMP − a·Cb·e^(J/k)) → controleer impliciete vergelijking
chk('RO filmmodel impliciet', fx.J, 3 * (30 - 0.12 * 60 * Math.exp(fx.J / 20)), 1e-6);
const C = CIP;
chk('CIP water ρ(60 °C)', C.water(60).rho, 983.2, 1e-3); chk('CIP water μ(60 °C) mPa·s', C.water(60).mu * 1000, 0.4665, 0.02);
chk('CIP Darcy laminair', C.darcy(1000, 0.05, 1.5e-6), 0.064, 1e-12);
chk('CIP Darcy turbulent (Colebrook glad Re 1e5 = 0,0180)', C.darcy(1e5, 0.05, 1.5e-6), 0.0180, 0.02);

sec('Herstelde punten');
chk('membraan: geen overloop bij k zeer klein', Membrane.flux({ Lp: 738, TMP: 43, R: 0.125, a: 0, b: 0, Cg: 395, keep: 0.76, k: 3.6e-7 }, 12).Cw, 12 / (1 - 0.125), 1e-6);
let thr = 0; try { Psychro.state({ T: 140, Twb: 105 }); } catch (e) { thr = 1; } chk('psychro: Twb > kookpunt geeft foutmelding', thr, 1, 0);
console.log(`\n${pass} OK, ${fail} FOUT${fails.length ? ': ' + fails.join(' | ') : ''}`);
