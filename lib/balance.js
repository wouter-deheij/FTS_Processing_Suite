// Balance — massa- en energiebalans + Sankey-indeling voor The Processing Suite
//
// Model:
//  knooppunten { id, name, type: 'bron' | 'proces' | 'product' | 'verlies' }
//  massastromen { id, name, from, to, m [kg/h], ds [%], fat [%], T [°C], phase: 'vl' | 'damp' }
//  energiestromen { id, name, from, to, kW, kind }
//  Lege waarde (null) = onbekend → wordt waar mogelijk uit de balans van een processtap opgelost.
//  Vet hoort bij de droge stof (ds ≥ vet); water = m·(1 − ds).
(function () {
  'use strict';

  const CP_W = 4.18, CP_SNF = 1.6, CP_FAT = 2.0;     // kJ/(kg·K), referentie 0 °C vloeibaar water
  const isNum = v => typeof v === 'number' && isFinite(v);

  // specifieke enthalpie (kJ/kg) t.o.v. vloeibaar water/droge stof bij 0 °C
  function hStream(s) {
    const ds = (s.ds || 0) / 100, fat = Math.min((s.fat || 0) / 100, ds), w = 1 - ds;
    const cpS = (ds - fat) * CP_SNF + fat * CP_FAT;
    if (s.phase === 'damp') return w * (2501 + 1.86 * s.T) + cpS * s.T;
    return (w * CP_W + cpS) * s.T;
  }

  // Los onbekende stromen op. Geeft { streams, energy, solved: Set van "id.veld", conflicts: [] }
  function solve(model, opts = {}) {
    const sensible = opts.sensible !== false;
    const S = model.streams.map(s => ({ ...s }));
    const E = model.energy.map(e => ({ ...e }));
    const solved = new Set(), conflicts = [];
    const procs = model.nodes.filter(n => n.type === 'proces');
    const frac = (s, c) => c === 'm' ? 100 : s[c];
    const setv = (o, key, v, tag) => { o[key] = v; solved.add(tag); };

    for (let it = 0; it < 60; it++) {
      let progress = false;
      for (const n of procs) {
        const conn = S.filter(s => s.from === n.id || s.to === n.id).map(s => ({ s, sg: s.to === n.id ? 1 : -1 }));
        // massa, droge stof, vet
        for (const c of ['m', 'ds', 'fat']) {
          let known = 0, unk = [], blocked = false;
          for (const { s, sg } of conn) {
            const m = s.m, f = frac(s, c);
            if (isNum(m) && isNum(f)) known += sg * m * f / 100;
            else if (!isNum(m) && isNum(f)) { if (f === 0) continue; unk.push({ s, sg, what: 'm', f }); }
            else if (isNum(m) && !isNum(f)) unk.push({ s, sg, what: c, m });
            else blocked = true;
          }
          if (blocked || unk.length !== 1) continue;
          const u = unk[0];
          const amount = -known / u.sg;                    // kg/h van component in de onbekende stroom
          if (u.what === 'm') setv(u.s, 'm', amount / (u.f / 100), u.s.id + '.m');
          else setv(u.s, c, u.m > 0 ? amount / u.m * 100 : 0, u.s.id + '.' + c);
          if ((u.what === 'm' ? u.s.m : u.s[c]) < -1e-9) conflicts.push(`${n.name}: ${u.s.name || 'stroom'} wordt negatief (${c === 'm' ? 'massa' : c === 'ds' ? 'droge stof' : 'vet'}).`);
          progress = true;
        }
        // energie (alleen als de stap energiestromen heeft)
        const econn = E.filter(e => e.from === n.id || e.to === n.id).map(e => ({ e, sg: e.to === n.id ? 1 : -1 }));
        if (econn.length) {
          let known = 0, unk = [], blocked = false;
          for (const { e, sg } of econn) { if (isNum(e.kW)) known += sg * e.kW; else unk.push({ e, sg }); }
          if (sensible) for (const { s, sg } of conn) {
            if (isNum(s.m) && isNum(s.T)) known += sg * s.m / 3600 * hStream(s);
            else blocked = true;
          }
          if (!blocked && unk.length === 1) {
            setv(unk[0].e, 'kW', -known / unk[0].sg, unk[0].e.id + '.kW');
            if (unk[0].e.kW < -1e-6) conflicts.push(`${n.name}: ${unk[0].e.name || 'energiestroom'} wordt negatief: draai de richting om.`);
            progress = true;
          }
        }
      }
      if (!progress) break;
    }
    const open = [];
    const usesDs = model.streams.some(s => isNum(s.ds));   // zuivere stroomdata zonder samenstelling: geen ds-melding
    S.forEach(s => { if (!isNum(s.m)) open.push(`${s.name || 'stroom'}: massa`); else if (usesDs && !isNum(s.ds)) open.push(`${s.name}: droge stof`); });
    E.forEach(e => { if (!isNum(e.kW)) open.push(`${e.name || 'energiestroom'}: vermogen`); });
    return { streams: S, energy: E, solved, conflicts, open };
  }

  // Waarde van een massastroom voor een weergave
  function streamValue(s, view) {
    if (!isNum(s.m)) return NaN;
    if (view === 'm') return s.m;
    if (view === 'ds') return isNum(s.ds) ? s.m * s.ds / 100 : NaN;
    if (view === 'water') return isNum(s.ds) ? s.m * (1 - s.ds / 100) : NaN;
    if (view === 'fat') return isNum(s.fat) ? s.m * s.fat / 100 : (isNum(s.ds) && s.ds === 0 ? 0 : NaN);
    return NaN;
  }

  // Balans per processtap
  function nodeBalances(model, res, sensible) {
    return model.nodes.filter(n => n.type === 'proces').map(n => {
      const row = { node: n, comps: {} };
      for (const c of ['m', 'ds', 'fat']) {
        let i = 0, o = 0, ok = true;
        res.streams.forEach(s => {
          const v = streamValue(s, c);
          if (s.to === n.id) { if (isNum(v)) i += v; else ok = false; }
          if (s.from === n.id) { if (isNum(v)) o += v; else ok = false; }
        });
        row.comps[c] = { in: i, out: o, ok };
      }
      const ec = res.energy.filter(e => e.from === n.id || e.to === n.id);
      if (ec.length) {
        let i = 0, o = 0, ok = true;
        ec.forEach(e => { if (!isNum(e.kW)) ok = false; else if (e.to === n.id) i += e.kW; else o += e.kW; });
        if (sensible) res.streams.forEach(s => {
          if (s.to !== n.id && s.from !== n.id) return;
          if (!isNum(s.m) || !isNum(s.T)) { ok = false; return; }
          const q = s.m / 3600 * hStream(s);
          if (s.to === n.id) i += q; else o += q;
        });
        row.comps.E = { in: i, out: o, ok };
      }
      return row;
    });
  }

  // ---------- Sankey-indeling (eigen implementatie, kan terugkoppelingen aan) ----------
  // nodes: [{id, name, type}], links: [{source, target, value, ...}]
  function layout(nodes, links, W, H, o = {}) {
    const nodeW = o.nodeW || 14, pad = o.pad || 16, mL = o.mL || 10, mR = o.mR || 10, mT = o.mT || 10, mB = o.mB || 10;
    const N = new Map(nodes.map(n => [n.id, { ...n, in: [], out: [], col: 0 }]));
    const L = links.filter(l => l.value > 0 && N.has(l.source) && N.has(l.target) && l.source !== l.target)
                   .map((l, i) => ({ ...l, i }));
    L.forEach(l => { N.get(l.source).out.push(l); N.get(l.target).in.push(l); });
    const used = [...N.values()].filter(n => n.in.length || n.out.length);
    // terugkoppelingen bepalen (DFS)
    const state = new Map();
    const order = used.slice().sort((a, b) => (a.in.length ? 1 : 0) - (b.in.length ? 1 : 0));
    const dfs = n => {
      state.set(n.id, 1);
      for (const l of n.out) {
        const t = N.get(l.target), st = state.get(t.id);
        if (st === 1) l.back = true; else if (!st) dfs(t);
      }
      state.set(n.id, 2);
    };
    order.forEach(n => { if (!state.get(n.id)) dfs(n); });
    // kolom = langste pad over voorwaartse stromen
    const fwdIn = n => n.in.filter(l => !l.back);
    let changed = true, guard = 0;
    while (changed && guard++ < 200) {
      changed = false;
      for (const n of used) {
        const c = fwdIn(n).reduce((mx, l) => Math.max(mx, N.get(l.source).col + 1), 0);
        if (c !== n.col) { n.col = c; changed = true; }
      }
    }
    const maxCol = Math.max(0, ...used.map(n => n.col));
    // eindpunten (geen uitgaande stromen) naar de laatste kolom als optie
    if (o.justify) used.forEach(n => { if (!n.out.length) n.col = maxCol; });
    const cols = [];
    used.forEach(n => {
      n.value = Math.max(n.in.reduce((s, l) => s + l.value, 0), n.out.reduce((s, l) => s + l.value, 0));
      (cols[n.col] = cols[n.col] || []).push(n);
    });
    const nBack = L.filter(l => l.back).length;
    const backSpace = nBack ? Math.min(0.25 * H, 30 + 14 * nBack) : 0;
    const innerH = H - mT - mB - backSpace;
    const ky = Math.min(...cols.filter(Boolean).map(c => (innerH - (c.length - 1) * pad) / c.reduce((s, n) => s + n.value, 0)));
    const colX = c => mL + (maxCol ? c * (W - mL - mR - nodeW) / maxCol : (W - nodeW) / 2);
    const place = () => cols.forEach(c => {
      if (!c) return;
      const tot = c.reduce((s, n) => s + n.value * ky, 0) + (c.length - 1) * pad;
      let y = mT + Math.max(0, (innerH - tot) / 2);
      c.forEach(n => { n.x0 = colX(n.col); n.x1 = n.x0 + nodeW; n.y0 = y; n.y1 = y + Math.max(n.value * ky, 1); y = n.y1 + pad; });
    });
    place();
    const ctr = n => (n.y0 + n.y1) / 2;
    for (let pass = 0; pass < 8; pass++) {
      const sweep = pass % 2 === 0 ? cols.map((c, i) => i) : cols.map((c, i) => i).reverse();
      for (const ci of sweep) {
        const c = cols[ci]; if (!c) continue;
        c.forEach(n => {
          const nb = (pass % 2 === 0 ? n.in.filter(l => !l.back).map(l => [N.get(l.source), l.value]) : n.out.filter(l => !l.back).map(l => [N.get(l.target), l.value]));
          const wsum = nb.reduce((s, [, v]) => s + v, 0);
          n.bc = wsum ? nb.reduce((s, [m, v]) => s + ctr(m) * v, 0) / wsum : ctr(n);
        });
        c.sort((a, b) => a.bc - b.bc);
      }
      place();
    }
    // stroombreedte en aansluitpunten
    L.forEach(l => { l.w = Math.max(l.value * ky, 0.8); l.s = N.get(l.source); l.t = N.get(l.target); });
    used.forEach(n => {
      let y = n.y0;
      n.out.slice().sort((a, b) => (a.back - b.back) || (ctr(a.t) - ctr(b.t))).forEach(l => { l.y0 = y + l.w / 2; y += l.w; });
      y = n.y0;
      n.in.slice().sort((a, b) => (a.back - b.back) || (ctr(a.s) - ctr(b.s))).forEach(l => { l.y1 = y + l.w / 2; y += l.w; });
    });
    // paden
    let backY = H - mB - backSpace + 18;
    L.forEach(l => {
      const x0 = l.s.x1, x1 = l.t.x0;
      if (!l.back) {
        const xm = (x0 + x1) / 2;
        l.path = `M${x0},${l.y0}C${xm},${l.y0} ${xm},${l.y1} ${x1},${l.y1}`;
      } else {
        const r = 12 + l.w / 2, yb = backY + l.w / 2; backY += l.w + 6;
        l.path = `M${x0},${l.y0}C${x0 + r * 1.5},${l.y0} ${x0 + r * 1.5},${yb} ${x0},${yb}` +
                 `L${x1},${yb}C${x1 - r * 1.5},${yb} ${x1 - r * 1.5},${l.y1} ${x1},${l.y1}`;
      }
    });
    return { nodes: used, links: L, maxCol, ky };
  }

  window.Balance = { solve, hStream, streamValue, nodeBalances, layout, CP_W, CP_SNF, CP_FAT };
})();
