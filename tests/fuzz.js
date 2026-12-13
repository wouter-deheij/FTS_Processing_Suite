// Randgevallen: willekeurige en extreme invoer. Fout = stille NaN/Infinity of fysisch onmogelijke uitkomst.
// Een gegooide foutmelding telt als correct (de pagina toont die).
const fs = require('fs'), vm = require('vm');
const B = require('path').join(__dirname, '..', 'lib') + '/';
global.window = globalThis;
['neutriumJS.thermo.IAPWS97.min.js', 'steam.js', 'psychro.js', 'spraydry.js', 'balance.js', 'pinch.js', 'refrig.js', 'rheo.js', 'membrane.js', 'cip.js']
  .forEach(f => vm.runInThisContext(fs.readFileSync(B + f, 'utf8'), { filename: f }));
let seed = 12345; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const U = (a, b) => a + (b - a) * rnd(), LU = (a, b) => Math.exp(U(Math.log(a), Math.log(b)));
const issues = {}; let runs = 0, thrown = 0;
function note(k, msg) { (issues[k] = issues[k] || []).length < 4 && issues[k].push(msg); issues[k].n = (issues[k].n || 0) + 1; }
const bad = v => typeof v === 'number' && !isFinite(v);
function run(k, inp, fn, checks) {
  runs++;
  let r; try { r = fn(); } catch (e) { thrown++; if (!/[a-zA-Z]/.test(e.message) || e instanceof TypeError || e instanceof RangeError) note(k + ' (crash)', e.message + ' ' + JSON.stringify(inp)); return; }
  for (const [name, val, ok] of checks(r)) if (bad(val) || ok === false) note(k + ': ' + name, `${val} bij ${JSON.stringify(inp)}`);
}
const N = 400;
// ---- Steam
for (let i = 0; i < N; i++) { const p = LU(0.001, 16), h = U(50, 3500), s = U(0.3, 8.5), T = U(275, 1000);
  run('Steam.pH', { p, h }, () => Steam.pH(p, h), r => [['T', r.T], ['h', r.h, Math.abs(r.h - h) < 0.5], ['x', r.x ?? 0, r.x === null || (r.x >= 0 && r.x <= 1)]]);
  run('Steam.pS', { p, s }, () => Steam.pS(p, s), r => [['T', r.T], ['s', r.s, Math.abs(r.s - s) < 2e-3]]);
  run('Steam.pT', { p, T }, () => Steam.pT(p, T), r => [['h', r.h], ['rho>0', r.rho, r.rho > 0]]); }
// ---- Psychro
for (let i = 0; i < N; i++) { const T = U(-40, 150), RH = U(0, 100), Twb = T - U(0, 40), h = U(-30, 400), x = U(0, 200), z = U(-400, 4000);
  const Pz = Psychro.pressureAtAltitude(z);
  run('Psychro T/RH', { T, RH, z }, () => Psychro.state({ T, RH }, Pz), r => [['W>=0', r.W, r.W >= 0], ['Twb<=T', r.Twb, r.Twb <= T + 1e-6], ['Tdp<=T', r.Tdp, r.Tdp <= T + 1e-6], ['h', r.h], ['RH terug', r.RH, Math.abs(r.RH - RH) < 1e-6]]);
  run('Psychro T/Twb', { T, Twb }, () => Psychro.state({ T, Twb }), r => [['W', r.W], ['RH<=100', r.RH, r.RH <= 100 + 1e-6], ['Twb terug', r.Twb, Math.abs(r.Twb - Twb) < 0.02 || r.fog]]);
  run('Psychro h/x', { h, x }, () => Psychro.state({ h, x }), r => [['T', r.T], ['h terug', r.h, Math.abs(r.h - h) < 1e-6]]);
  const s1 = Psychro.state({ T: U(15, 40), RH: U(30, 90) });
  run('Psychro coil', { ADP: 5 }, () => Psychro.coil(s1, U(-5, 15), U(0, 0.3)), r => [['W uit <= in', r.out.W, r.out.W <= s1.W + 1e-12], ['T uit <= in', r.out.T, r.out.T <= s1.T + 1e-9]]); }
// ---- Refrig
const FL = Object.keys(Refrig.FLUIDS);
for (let i = 0; i < N; i++) { const f = FL[i % FL.length], Tc = Refrig.FLUIDS[f].Tc - 273.15; const Te = U(-50, Math.min(10, Tc - 15)), Tcond = U(Te + 10, Tc - 2);
  const o = { fluid: f, Te, Tc: Tcond, SHu: U(0, 10), SHs: U(0, 10), SC: U(0, 5), etaIs: U(0.5, 1), Q0: U(1, 1000) };
  run('Refrig.cycle1 ' + f, o, () => Refrig.cycle1(o), r => [['COP>0', r.COP, r.COP > 0], ['COP<Carnot', r.COP, r.COP < r.COPc * 1.0001], ['T2>Tc', r.T2, r.T2 > Tcond - 1e-6], ['x4 in [0,1]', r.x4, r.x4 >= 0 && r.x4 <= 1], ['balans', r.qc, Math.abs(r.qc - r.q0 - r.w - (r.pts.s1c.h - r.pts.s1.h)) < 1e-6]]);
  if (f !== 'R744') run('Refrig.cycle2 ' + f, o, () => Refrig.cycle2(o), r => [['COP>0', r.COP, r.COP > 0], ['COP<Carnot', r.COP, r.COP < r.COPc], ['balans', r.Qc, Math.abs(r.Qc - o.Q0 - r.P) < 1e-6 * r.Qc]]); }
for (let i = 0; i < 150; i++) { const o = { fluid: 'R744', Te: U(-40, 5), pHigh: U(75, 130), Tgc: U(25, 45), SHu: U(0, 8), SHs: 0, SC: 0, etaIs: U(0.6, 1), Q0: 50 };
  run('Refrig.cycle1 CO2 trans', o, () => Refrig.cycle1(o), r => [['COP>0', r.COP, r.COP > 0], ['balans', r.qc, Math.abs(r.qc - r.q0 - r.w - (r.pts.s1c.h - r.pts.s1.h)) < 1e-6], ['x4', r.x4, r.x4 >= 0 && r.x4 <= 1]]); }
// ---- SprayDry
for (let i = 0; i < 60; i++) { const pk = Object.keys(SprayDry.PRODUCTS)[i % 6], pr = SprayDry.PRODUCTS[pk];
  const inp = { d0: LU(10e-6, 300e-6), s0: U(0.1, 0.6), Ta: U(60, 250), RH: U(0, 30), u: U(0, 5), Td0: U(10, 70), wEnd: U(0.02, 0.08), xsCrust: U(0.6, 0.9), tmax: 30, prod: pr };
  run('SprayDry.droplet ' + pk, { ...inp, prod: pk }, () => SprayDry.droplet(inp), r => [['Td<=Ta', r.TdFinal, r.TdFinal <= inp.Ta + 0.1], ['w in [0,1]', r.wFinal, r.wFinal >= 0 && r.wFinal <= 1], ['d>0', r.dFinal, r.dFinal > 0], ['monotone w', 0, r.w.every((w, j) => j === 0 || w <= r.w[j - 1] + 1e-9)]]); }
for (let i = 0; i < N; i++) { const p = { Xm: U(0.02, 0.15), C: U(1, 30), K: U(0.6, 1.0) }, aw = U(0, 0.99);
  run('GAB', { p, aw }, () => SprayDry.gabAw(SprayDry.gabX(aw, p), p), r => [['inverse', r, aw * p.K >= 0.999 || Math.abs(r - aw) < 1e-6]]); }
// ---- Pinch
for (let i = 0; i < 200; i++) { const n = 2 + Math.floor(rnd() * 8), S = [];
  for (let j = 0; j < n; j++) { const hot = rnd() < 0.5, a = U(10, 250), b = U(10, 250); S.push({ name: 'S' + j, type: hot ? 'hot' : 'cold', Ts: hot ? Math.max(a, b) : Math.min(a, b), Tt: hot ? Math.min(a, b) : Math.max(a, b), CP: LU(0.1, 50) }); }
  if (!S.some(s => s.type === 'hot') || !S.some(s => s.type === 'cold')) continue;
  const dT = U(1, 40);
  const qh = S.filter(s => s.type === 'hot').reduce((a, s) => a + s.CP * (s.Ts - s.Tt), 0), qc = S.filter(s => s.type === 'cold').reduce((a, s) => a + s.CP * (s.Tt - s.Ts), 0);
  run('Pinch.analyse', { n, dT }, () => Pinch.analyse(S, { dTmin: dT, hot: [], cold: [] }), r => [['QH>=0', r.pt.QH, r.pt.QH >= -1e-9], ['QC>=0', r.pt.QC, r.pt.QC >= -1e-9], ['balans', r.pt.QH - r.pt.QC, Math.abs(r.pt.QH - r.pt.QC - (qc - qh)) < 1e-6 * (qh + qc)],
    ['cascade>=0', 0, r.pt.cascade.every(c => c.R >= -1e-6 * (qh + qc))], ['QH <= Σkoud', r.pt.QH, r.pt.QH <= qc + 1e-6]]);
  run('Pinch.sweep', { n }, () => Pinch.sweep(S, { dTmin: dT, hot: [], cold: [] }, 1, 40, 3), r => [['QH monotoon', 0, r.rows.every((x, j) => j === 0 || x.QH >= r.rows[j - 1].QH - 1e-6 * (qh + qc))]]); }
// ---- Rheo
const MOD = ['newton', 'pl', 'bingham', 'hb', 'casson'];
for (let i = 0; i < N; i++) { const m = MOD[i % 5], p = { mu: LU(1e-3, 50), K: LU(0.01, 50), n: U(0.15, 1.3), t0: U(0, 100) };
  const o = { model: m, p, rho: U(900, 1400), D: LU(0.01, 0.15), L: U(1, 200), Q: LU(1e-5, 0.05), K: U(0, 30), dz: U(-10, 20), eta: U(0.3, 0.9) };
  run('Rheo.pipe ' + m, o, () => Rheo.pipe(o), r => [['dP fric > 0', r.dPpipe, r.dPpipe > 0], ['f>0', r.f], ['Re>0', r.Re, r.Re > 0], ['P', r.P], ['rPlug<=R', r.rPlug, !(r.rPlug > o.D / 2 + 1e-12)]]);
  const G = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500], T = G.map(g => Rheo.tau(m, p, g) * (1 + 0.04 * (rnd() - 0.5)));
  run('Rheo.fitAll ' + m, { m }, () => Rheo.fitAll(G, T), r => [['5 modellen', r.length, r.length === 5], ['R² <= 1', 0, r.every(f => f.r2 <= 1 + 1e-9)], ['params finite', 0, r.every(f => Object.values(f.p).every(isFinite))], ['t0>=0', 0, r.every(f => !(f.p.t0 < 0))]]); }
// ---- Membrane
for (let i = 0; i < N; i++) { const o = { Lp: LU(0.5, 1000), TMP: LU(0.2, 70), R: U(0, 1), a: rnd() < 0.5 ? 0 : LU(1e-4, 0.3), b: rnd() < 0.7 ? 0 : LU(1e-5, 1e-3), Cg: rnd() < 0.5 ? Infinity : U(50, 400), keep: U(0.05, 1), k: LU(1e-7, 1e-4) }, C = LU(0.1, 300);
  run('Membrane.flux', { o, C }, () => Membrane.flux(o, C), r => [['J>=0', r.J, r.J >= 0], ['J<=Jw', r.J, r.J <= o.Lp * o.keep * o.TMP + 1e-9], ['Cw>=Cb', r.Cw, r.Cw >= C * (1 - 1e-9) || o.R === 0], ['Cg', r.Cw, !(isFinite(o.Cg) && o.Cg > C && r.Cw > o.Cg * 1.0001)]]);
  const V = U(1, 50), A = U(10, 500), vcr = U(1.1, 10);
  run('Membrane.batch', { o, C, vcr }, () => Membrane.batch(o, C, V, vcr, A), r => [['t>0', r.ok ? r.t : 1, r.ok ? r.t > 0 : true], ['yield<=1', r.ok ? r.yieldR : 0, !r.ok || r.yieldR <= 1 + 1e-9]]);
  run('Membrane.continuous', { o, C, vcr }, () => Membrane.continuous(o, C, U(1, 50), vcr, 1 + Math.floor(rnd() * 5)), r => [['yield<=1', isFinite(r.Atot) ? r.yieldR : 0, !isFinite(r.Atot) || r.yieldR <= 1 + 1e-9], ['A>0', 0, !(r.Atot <= 0)]]);
  const sig = U(0, 0.95), R = U(0.8, 1), tg = U(0.01, 0.9);
  run('Membrane.DF', { sig, R, tg }, () => Membrane.diafiltration(rnd() < 0.5 ? 'cont' : 'disc', sig, R, tg, U(0.25, 3)), r => [['N>0', r.N, r.N > 0], ['loss in [0,1]', r.loss, r.loss >= 0 && r.loss <= 1]]); }
// ---- CIP
const DNs = Object.keys(CIP.DN).map(Number);
for (let i = 0; i < N; i++) { const segs = Array.from({ length: 1 + Math.floor(rnd() * 4) }, (_, j) => ({ name: 's' + j, dn: DNs[Math.floor(rnd() * DNs.length)], L: U(1, 200), K: U(0, 30) }));
  const c = { segs, tank: { on: rnd() < 0.5, V: U(1, 300), D: U(1, 6), device: ['static', 'rotating', 'jet'][i % 3] }, vmin: U(1, 2.5), T: U(5, 90), dz: U(-5, 30), dpExtra: U(0, 3), eta: U(0.3, 0.9) };
  run('CIP.hydraulics', { n: segs.length }, () => CIP.hydraulics(c), h => [['Q>0', h.Q, h.Q > 0], ['dp', h.dp], ['P', h.P], ['v>=vmin', 0, h.segs.some(s => s.v >= c.vmin - 1e-9)]]);
  let h; try { h = CIP.hydraulics(c); } catch (e) { continue; }
  const steps = Array.from({ length: 1 + Math.floor(rnd() * 6) }, () => ({ name: 'x', medium: ['water', 'hot', 'lye', 'acid'][Math.floor(rnd() * 4)], mode: rnd() < 0.5 ? 'drain' : 'circ', rec: rnd() < 0.5, t: U(1, 30), T: U(5, 90), c: U(0, 3) }));
  const o = { Vsump: U(0, 1), Vbuf: U(0, 3), mix: U(0, 1), film: U(0, 0.3), Tw: U(5, 20), Tamb: U(5, 30), T0: U(2, 40), Upipe: U(0, 15), Utank: U(0, 5), heater: rnd() < 0.3 ? 0 : U(20, 500) };
  run('CIP.program', { steps: steps.length }, () => CIP.program(h, steps, o), r => [['time>0', r.time, r.time > 0], ['E>=0', r.E, r.E >= 0], ['water>=0', r.water, r.water >= 0], ['chem>=0', r.lye + r.acid, r.lye + r.acid >= 0]]); }

console.log(`${runs} runs, ${thrown} nette foutmeldingen\n`);
const keys = Object.keys(issues);
if (!keys.length) console.log('Geen problemen gevonden.');
keys.forEach(k => { console.log(`- ${k}  (${issues[k].n}×)`); issues[k].forEach(m => console.log('    ' + m.slice(0, 260))); });
