/* ============================================================
   lib/project.js — Projectlaag voor The Processing Suite
   - Eén project per browser (localStorage), met de invoer van elke module
   - Per module: automatisch bewaren en terugzetten, exporteren/importeren als JSON
   - Rapport: printbare weergave (of PDF via de printdialoog) met projectkop
   - Dashboard: projectgegevens, overzicht van modules, project exporteren/importeren
   Wordt automatisch geladen door theme.js. Pagina's met dynamische tabellen kunnen
   window.PS_STATE = { get(): object, set(object), storageKey? } definiëren.
   Koppeling tussen modules: een module publiceert haar laatste uitkomst met
     Project.publish(key, { label, streams: [...], utilities: [...] }, resultElementId)
   - stroom:  { name, Ts, Tt (°C), CP (kW/K) óf Qyear (kWh/jaar, Pinch rekent CP met de bedrijfsuren), h (W/m²K)? }
   - utility: { cat: 'heat'|'cool'|'elec'|'water', label, kW (tijdens bedrijf) en/of year (kWh of m³ per jaar),
                T (°C, temperatuurniveau)?, covered (koeling waarvan de elektriciteit al elders is meegeteld)? }
   Met resultElementId telt een berekening alleen als dat element zichtbaar is (actief tabblad); de laatst
   doorgegeven uitkomst blijft staan tot de gebruiker in dat tabblad opnieuw rekent.
   Project.collect() geeft { page, title, outputs } van alle modules in het project.
   Stofeigenschappen: data.props = { name, T, table: [{ T, rho, cp (J/kgK), k (W/mK) }] }; ontvangers gebruiken
   Project.pickProps(knop, { T, onPick(p, T) }) met p = { name, rho, cp, k } geïnterpoleerd op T.
   Vloeigedrag: data.rheo = { name, model, p, rho } (uit Reologie); ontvangers gebruiken
   Project.pickVisc(knop, { v: () => m/s, D: () => m, onPick(mu, info) }) → Metzner–Reed-viscositeit τw/(8v/D).
   ============================================================ */
(function () {
  'use strict';
  if (window.Project) return;
  const KEY = 'ps-project-v1', VERSION = 1;
  const PAGE = decodeURIComponent(location.pathname.split('/').pop() || 'index.html');
  const IS_DASH = PAGE === 'index.html' || PAGE === '';
  const SKIP_TYPES = new Set(['file', 'button', 'submit', 'reset', 'image', 'hidden', 'password']);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => new Date().toISOString();
  const fmtTime = iso => { try { return new Date(iso).toLocaleString('nl-NL', { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return iso; } };
  const pageTitle = () => (document.title || PAGE).split(/\s+[—–-]\s+/)[0].trim();

  // ---------------- opslag ----------------
  function blank() { return { name: 'Naamloos project', client: '', author: '', notes: '', created: now(), modified: now(), pages: {} }; }
  function load() {
    try { const p = JSON.parse(localStorage.getItem(KEY)); if (p && typeof p === 'object' && p.pages) return p; } catch (e) { }
    return blank();
  }
  function store(p) {
    p.modified = now();
    try { localStorage.setItem(KEY, JSON.stringify(p)); return true; }
    catch (e) { toast('Opslaan in de browser is mislukt (opslag vol of privévenster). Exporteer het project als bestand.', true); return false; }
  }

  // ---------------- toestand van de pagina ----------------
  const isField = el => el.id && !el.closest('#ps-ui, #ps-dash, [data-ps-skip]') && !SKIP_TYPES.has((el.type || '').toLowerCase())
    && el.id !== 'searchInput' && !(el.type === 'search');
  const fieldList = () => [...document.querySelectorAll('input[id], select[id], textarea[id]')].filter(isField);
  const isModeBtn = el => el.classList.contains('active') && el.getAttribute('onclick') && !/toggle|preset|reset|export|import|delete|remove|wis|clear/i.test(el.getAttribute('onclick'))
    && !el.closest('#ps-ui, #ps-dash, .modal, [data-ps-skip]') && (el.tagName === 'BUTTON' || el.tagName === 'DIV' || el.tagName === 'SPAN' || el.tagName === 'A' || el.tagName === 'LI');
  function snapshot() {
    const fields = {};
    fieldList().forEach(el => { fields[el.id] = (el.type === 'checkbox' || el.type === 'radio') ? !!el.checked : el.value; });
    const all = [...document.querySelectorAll('[onclick]')];
    const modes = all.map((el, i) => isModeBtn(el) ? { i, t: (el.textContent || '').trim().slice(0, 60) } : null).filter(Boolean);
    let custom;
    try { if (window.PS_STATE && typeof window.PS_STATE.get === 'function') custom = JSON.parse(JSON.stringify(window.PS_STATE.get())); } catch (e) { custom = undefined; }
    return { v: VERSION, page: PAGE, title: pageTitle(), savedAt: now(), fields, modes, custom, outputs: liveOutputs() };
  }

  // ---------------- koppeling: publiceren en verzamelen ----------------
  const published = {};
  const finite = v => typeof v === 'number' && isFinite(v);
  function cleanStream(s) {
    if (!s || !finite(+s.Ts) || !finite(+s.Tt) || Math.abs(s.Ts - s.Tt) < 1e-6) return null;
    const o = { name: String(s.name || 'Stroom'), Ts: +(+s.Ts).toFixed(2), Tt: +(+s.Tt).toFixed(2) };
    if (finite(s.CP) && s.CP > 0) o.CP = +s.CP.toPrecision(4);
    else if (finite(s.Qyear) && s.Qyear > 0) o.Qyear = +s.Qyear.toPrecision(4);
    else return null;
    if (finite(s.h) && s.h > 0) o.h = Math.round(s.h);
    return o;
  }
  function cleanUtil(u) {
    if (!u || !['heat', 'cool', 'elec', 'water'].includes(u.cat)) return null;
    const o = { cat: u.cat, label: String(u.label || '') };
    if (finite(u.kW) && u.kW > 0) o.kW = +u.kW.toPrecision(4);
    if (finite(u.year) && u.year > 0) o.year = +u.year.toPrecision(4);
    if (!('kW' in o) && !('year' in o)) return null;
    if (finite(u.T)) o.T = +u.T.toFixed(1);
    if (u.covered) o.covered = true;
    return o;
  }
  function cleanProps(p) {
    if (!p || !Array.isArray(p.table)) return null;
    const table = p.table.filter(r => [r.T, r.rho, r.cp, r.k].every(finite)).map(r => ({ T: +r.T, rho: +r.rho.toPrecision(5), cp: +r.cp.toPrecision(5), k: +r.k.toPrecision(4) }))
      .sort((a, b) => a.T - b.T);
    return table.length ? { name: String(p.name || 'Product'), T: finite(p.T) ? p.T : table[0].T, comp: p.comp || null, table } : null;
  }
  function propsAt(table, T) {
    if (!table || !table.length) return null;
    if (T <= table[0].T) return { ...table[0], T };
    if (T >= table[table.length - 1].T) return { ...table[table.length - 1], T };
    const i = table.findIndex(r => r.T >= T), a = table[i - 1], b = table[i], f = (T - a.T) / (b.T - a.T);
    return { T, rho: a.rho + f * (b.rho - a.rho), cp: a.cp + f * (b.cp - a.cp), k: a.k + f * (b.k - a.k) };
  }
  function listProps() {
    const out = [];
    collect().forEach(m => Object.entries(m.outputs).forEach(([key, o]) => { if (o.props) out.push({ src: `${m.page}|${key}`, page: m.page, title: m.title, ...o.props }); }));
    return out;
  }
  // Kiezer naast een knop: product en temperatuur kiezen, eigenschappen overnemen
  function pickProps(btn, opt) {
    const old = document.getElementById('ps-props'); if (old) { const same = old._btn === btn; old.remove(); if (same) return; }
    const list = listProps(), box = document.createElement('div');
    box.id = 'ps-props'; box._btn = btn; box.setAttribute('data-ps-skip', '');
    const T0 = typeof opt.T === 'function' ? opt.T() : opt.T;
    if (!list.length) {
      box.innerHTML = `<div class="ps-pp-h">Stofeigenschappen uit het project</div><p>Nog geen producten in het project. Bereken een product in <a href="Food_Properties.html">Food Properties</a> (tabblad Thermische predictie): de eigenschappen komen dan hier beschikbaar.</p><div class="ps-pp-b"><button type="button" data-x>Sluiten</button></div>`;
    } else {
      box.innerHTML = `<div class="ps-pp-h">Stofeigenschappen uit het project</div>
        <label>Product</label><select data-p>${list.map((p, i) => `<option value="${i}" title="${esc(p.title)}">${esc(p.name)}${p.comp ? ` (${+p.comp.water}% water)` : ''}</option>`).join('')}</select>
        <label>Bij temperatuur (°C)</label><input type="number" step="any" data-t value="${finite(T0) ? +T0.toFixed(1) : 20}">
        <div class="ps-pp-v" data-v></div>
        <div class="ps-pp-n">${esc(opt.note || 'Viscositeit komt niet uit Food Properties en blijft staan.')}</div>
        <div class="ps-pp-b"><button type="button" class="pri" data-ok>Overnemen</button><button type="button" data-x>Sluiten</button></div>`;
      const sel = box.querySelector('[data-p]'), tin = box.querySelector('[data-t]'), v = box.querySelector('[data-v]');
      const cur = () => { const e = list[+sel.value], T = parseFloat(tin.value); const p = finite(T) ? propsAt(e.table, T) : null; return p ? { ...p, name: e.name, src: e.src, table: e.table } : null; };
      const show = () => { const p = cur(); v.innerHTML = p ? `ρ <b>${p.rho.toFixed(1)}</b> kg/m³ · c<sub>p</sub> <b>${p.cp.toFixed(0)}</b> J/kg·K · λ <b>${p.k.toFixed(3)}</b> W/m·K${p.T < list[+sel.value].table[0].T || p.T > list[+sel.value].table.at(-1).T ? ' <span style="color:#f59e0b">(buiten tabel: randwaarde)</span>' : ''}` : 'Ongeldige temperatuur'; };
      sel.onchange = show; tin.oninput = show; show();
      box.querySelector('[data-ok]').onclick = () => { const p = cur(); if (!p) return; box.remove(); opt.onPick(p, p.T); touched = true; schedule(); toast(`Eigenschappen van ${p.name} bij ${p.T} °C overgenomen.`); };
    }
    box.querySelector('[data-x]').onclick = () => box.remove();
    (btn.closest('.form-grid, .form-row') || btn).insertAdjacentElement('afterend', box);
  }

  function cleanRheo(r) {
    if (!r || typeof r.model !== 'string' || !r.p || typeof r.p !== 'object') return null;
    const p = {}; Object.entries(r.p).forEach(([k, v]) => { if (finite(v)) p[k] = +v.toPrecision(5); });
    return { name: String(r.name || 'Product'), model: r.model, p, rho: finite(r.rho) ? +r.rho.toPrecision(5) : null, T: finite(r.T) ? r.T : null };
  }
  function listRheo() {
    const out = [];
    collect().forEach(m => Object.entries(m.outputs).forEach(([key, o]) => { if (o.rheo) out.push({ src: `${m.page}|${key}`, title: m.title, ...o.rheo }); }));
    return out;
  }
  function withRheo(cb) {
    if (window.Rheo) return cb();
    const me = [...document.scripts].find(s => /lib\/project\.js/.test(s.src));
    const s = document.createElement('script'); s.src = me ? me.src.replace(/project\.js(\?.*)?$/, 'rheo.js') : 'lib/rheo.js';
    s.onload = cb; s.onerror = () => toast('De reologiebibliotheek (lib/rheo.js) kon niet worden geladen.', true);
    document.head.appendChild(s);
  }
  const MODEL_NAMES = { newton: 'Newton', pl: 'Power-law', bingham: 'Bingham', hb: 'Herschel–Bulkley', casson: 'Casson' };
  function rheoStr(r) {
    const p = r.p, f = v => +(+v).toPrecision(3);
    const parts = [];
    if (p.t0) parts.push(`τ₀ ${f(p.t0)} Pa`); if (p.K != null) parts.push(`K ${f(p.K)} Pa·sⁿ`); if (p.n != null) parts.push(`n ${f(p.n)}`); if (p.mu != null) parts.push(`μ ${f(p.mu)} Pa·s`);
    return `${MODEL_NAMES[r.model] || r.model}: ${parts.join(', ')}`;
  }
  // Viscositeitskiezer: schijnbare (Metzner–Reed) viscositeit bij de stroming van de ontvangende module
  function pickVisc(btn, opt) {
    const old = document.getElementById('ps-props'); if (old) { const same = old._btn === btn; old.remove(); if (same) return; }
    const list = listRheo(), box = document.createElement('div');
    box.id = 'ps-props'; box._btn = btn; box.setAttribute('data-ps-skip', '');
    const v0 = typeof opt.v === 'function' ? opt.v() : opt.v, D0 = typeof opt.D === 'function' ? opt.D() : opt.D;
    if (!list.length) {
      box.innerHTML = `<div class="ps-pp-h">Viscositeit uit het project</div><p>Nog geen vloeimodel in het project. Fit een model in <a href="Reologie.html">Reologie</a> en zet het in de leidingberekening ("Gebruik gekozen model…"): het model komt dan hier beschikbaar.</p><div class="ps-pp-b"><button type="button" data-x>Sluiten</button></div>`;
    } else {
      box.innerHTML = `<div class="ps-pp-h">Viscositeit uit het project (Reologie)</div>
        <label>Product</label><select data-p>${list.map((r, i) => `<option value="${i}" title="${esc(rheoStr(r))}">${esc(r.name)}</option>`).join('')}</select>
        <div class="ps-pp-n" data-m></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:.5rem"><div><label>Snelheid (m/s)</label><input type="number" step="any" data-v value="${finite(v0) ? +v0.toPrecision(4) : 1}"></div>
        <div><label>Hydraulische diameter (mm)</label><input type="number" step="any" data-d value="${finite(D0) ? +(D0 * 1000).toPrecision(4) : 50}"></div></div>
        <div class="ps-pp-v" data-r></div>
        <div class="ps-pp-n">${esc(opt.note || 'Metzner–Reed: μ = τw/(8v/D) maakt een Newtonse laminaire berekening exact voor dit product; turbulent en in spleten is het een benadering.')}</div>
        <div class="ps-pp-b"><button type="button" class="pri" data-ok>Overnemen</button><button type="button" data-x>Sluiten</button></div>`;
      const sel = box.querySelector('[data-p]'), vin = box.querySelector('[data-v]'), din = box.querySelector('[data-d]'), out = box.querySelector('[data-r]'), mi = box.querySelector('[data-m]');
      let cur = null;
      const calc = () => withRheo(() => {
        const r = list[+sel.value], v = parseFloat(vin.value), D = parseFloat(din.value) / 1000;
        mi.textContent = rheoStr(r) + (r.T != null ? ` · gemeten bij ${r.T} °C` : '');
        cur = null;
        if (!(v > 0) || !(D > 0)) { out.textContent = 'Vul een snelheid en diameter groter dan 0 in.'; return; }
        try {
          const R = D / 2, Q = v * Math.PI * R * R, g8 = 8 * v / D;
          const tw = window.Rheo.twLaminar(r.model, r.p, Q, R), mu = tw / g8;
          const tw1 = window.Rheo.twLaminar(r.model, r.p, Q * 0.98, R), tw2 = window.Rheo.twLaminar(r.model, r.p, Q * 1.02, R);
          const nP = Math.log(tw2 / tw1) / Math.log(1.02 / 0.98);
          const Re = r.rho ? r.rho * v * D / mu : NaN;
          cur = { mu, tw, g8, nP, Re, name: r.name, rho: r.rho, model: r.model, p: r.p };
          out.innerHTML = `μ<sub>eff</sub> <b>${mu < 0.01 ? mu.toExponential(3) : mu.toPrecision(4)}</b> Pa·s · 8v/D ${g8.toPrecision(3)} 1/s · n′ ${nP.toFixed(2)}${isFinite(Re) ? ` · Re<sub>MR</sub> ${Re.toPrecision(3)}` : ''}${isFinite(Re) && Re > 2100 ? ' <span style="color:#f59e0b">(turbulent: benadering)</span>' : ''}`;
        } catch (e) { out.textContent = 'Niet te berekenen: ' + e.message; }
      });
      sel.onchange = calc; vin.oninput = calc; din.oninput = calc; calc();
      box.querySelector('[data-ok]').onclick = () => { if (!cur) return; box.remove(); opt.onPick(cur.mu, cur); touched = true; schedule(); toast(`Viscositeit van ${cur.name} overgenomen: ${cur.mu.toPrecision(3)} Pa·s.`); };
    }
    box.querySelector('[data-x]').onclick = () => box.remove();
    (btn.closest('.form-grid, .form-row') || btn).insertAdjacentElement('afterend', box);
  }

  function publish(key, data, elId) {
    if (!data) { delete published[key]; if (ready && !restoring && touched) schedule(true); return; }
    if (elId) { const e = document.getElementById(elId); if (!e || !visible(e)) return; }
    published[key] = { label: String(data.label || ''),
      streams: (data.streams || []).map(cleanStream).filter(Boolean), utilities: (data.utilities || []).map(cleanUtil).filter(Boolean) };
    const pr = cleanProps(data.props); if (pr) published[key].props = pr;
    const rh = cleanRheo(data.rheo); if (rh) published[key].rheo = rh;
    if (ready && !restoring && touched) schedule(true);
  }
  function liveOutputs() {
    const o = {};
    Object.entries(published).forEach(([k, v]) => {
      if ((v.streams || []).length || (v.utilities || []).length || v.props || v.rheo) o[k] = { label: v.label, streams: v.streams || [], utilities: v.utilities || [], ...(v.props ? { props: v.props } : {}), ...(v.rheo ? { rheo: v.rheo } : {}) };
    });
    return o;
  }
  function collect() {
    const p = load();
    return Object.values(p.pages || {}).map(s => ({ page: s.page, title: s.title || s.page, savedAt: s.savedAt,
      outputs: s.page === PAGE && touched ? liveOutputs() : (s.outputs || {}) })).filter(x => Object.keys(x.outputs).length);
  }
  function setFields(fields, only) {
    Object.entries(fields || {}).forEach(([id, val]) => {
      const el = document.getElementById(id); if (!el || !isField(el)) return;
      if (only && !only(el)) return;
      if (el.type === 'checkbox' || el.type === 'radio') el.checked = !!val;
      else if (el.tagName === 'SELECT') { if ([...el.options].some(o => o.value === String(val))) el.value = val; }
      else el.value = val;
    });
  }
  const visible = el => !!(el.offsetParent || el.getClientRects().length);
  const CALC_RE = /\b(bereken|calculate|fit\b|simuleer|analyseer)/i, CALC_NOT = /monte|\bstart\b|export|csv|scenario|opslaan|\bwis(sen)?\b|\breset\b|toevoeg|verwijder|^\s*\+|kopieer|import|\blaad|print|\bgebruik|\bneem\b|→/i;
  function recalc() {
    const btns = [...document.querySelectorAll('button, .btn, [role=button]')]
      .filter(b => !b.closest('#ps-ui, #ps-dash') && visible(b) && CALC_RE.test(b.textContent || '') && !CALC_NOT.test(b.textContent || '') && !/toggle/i.test(b.getAttribute('onclick') || ''));
    if (btns.length) { btns.forEach(b => { try { b.click(); } catch (e) { } }); return; }
    const first = fieldList().find(el => visible(el) && el.tagName !== 'SELECT');
    if (first) { first.dispatchEvent(new Event('input', { bubbles: true })); first.dispatchEvent(new Event('change', { bubbles: true })); }
  }
  let restoring = false;
  function restore(s) {
    if (!s || s.page !== PAGE) return false;
    restoring = true;
    try {
      if (s.custom !== undefined && window.PS_STATE && typeof window.PS_STATE.set === 'function') { try { window.PS_STATE.set(JSON.parse(JSON.stringify(s.custom))); } catch (e) { console.warn('Project: eigen toestand niet hersteld', e); } }
      const all = [...document.querySelectorAll('[onclick]')];
      (s.modes || []).forEach(m => { const el = all[m.i]; if (el && (el.textContent || '').trim().slice(0, 60) === m.t && !el.classList.contains('active')) { try { el.click(); } catch (e) { } } });
      setFields(s.fields);
      fieldList().filter(el => el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'radio')
        .forEach(el => { if (s.fields && el.id in s.fields) el.dispatchEvent(new Event('change', { bubbles: true })); });
      setFields(s.fields, el => el.tagName !== 'SELECT' && el.type !== 'checkbox' && el.type !== 'radio');
      recalc();
      // een rekenknop kan invoer aanpassen (bijv. een fit die modelparameters invult): bewaarde invoer heeft voorrang
      setFields(s.fields);
    } finally { setTimeout(() => { restoring = false; }, 50); }
    return true;
  }

  // ---------------- automatisch bewaren ----------------
  // Een module komt pas in het project als de gebruiker er iets mee doet (of als ze er al in stond).
  let ready = false, timer = null, lastSaved = null, touched = false;
  const sig = s => JSON.stringify([s.fields, s.modes, s.custom]);
  function saveNow() {
    if (!ready || restoring || IS_DASH || !touched) return;
    const p = load(), prev = p.pages[PAGE], s = snapshot();
    if (prev && sig(prev) === sig(s)) s.savedAt = prev.savedAt;   // alleen uitkomsten ververst: tijdstip blijft
    p.pages[PAGE] = s;
    if (store(p)) { lastSaved = s.savedAt; updateStatus(); }
  }
  const schedule = (quiet) => { if (!ready || restoring) return; if (!quiet) touched = true; clearTimeout(timer); timer = setTimeout(saveNow, 800); };

  // ---------------- bestanden ----------------
  function download(name, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const safe = s => String(s || 'project').replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'project';
  function pickFile(cb) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = () => { const f = inp.files[0]; if (!f) return; const r = new FileReader();
      r.onload = () => { let o; try { o = JSON.parse(r.result); } catch (e) { toast('Dit bestand is geen geldige JSON.', true); return; } cb(o, f.name); };
      r.readAsText(f); };
    inp.click();
  }
  function exportModule() {
    touched = true; saveNow();
    const p = load();
    download(`${safe(p.name)}_${safe(pageTitle())}.json`, { format: 'processing-suite-module', version: VERSION, project: { name: p.name, client: p.client, author: p.author }, state: snapshot() });
  }
  function importModule() {
    pickFile(o => {
      const s = o && o.format === 'processing-suite-module' ? o.state : o && o.format === 'processing-suite-project' ? (o.project.pages || {})[PAGE] : null;
      if (!s) { toast(o && o.format === 'processing-suite-project' ? 'Dit projectbestand bevat geen gegevens voor deze module.' : 'Dit is geen modulebestand van The Processing Suite.', true); return; }
      if (s.page !== PAGE) { toast(`Dit bestand hoort bij de module "${s.title || s.page}". Open die module om het te laden.`, true); return; }
      touched = true; restore(s); setTimeout(() => { saveNow(); toast('Module geladen.'); }, 300);
    });
  }
  function resetModule() {
    if (!confirm('De invoer van deze module terugzetten naar de standaardwaarden? De bewaarde invoer in het project gaat verloren.')) return;
    const p = load(); delete p.pages[PAGE]; store(p); ready = false;
    try { if (window.PS_STATE && window.PS_STATE.storageKey) localStorage.removeItem(window.PS_STATE.storageKey); } catch (e) { }
    location.reload();
  }

  // ---------------- rapport ----------------
  function report() {
    touched = true; saveNow();
    const p = load();
    let head = document.getElementById('ps-report-head');
    if (!head) { head = document.createElement('div'); head.id = 'ps-report-head'; document.body.insertBefore(head, document.body.firstChild); }
    const tabs = [...document.querySelectorAll('[onclick].active')].filter(isModeBtn).map(e => e.textContent.trim()).filter(Boolean);
    head.innerHTML = `<div class="ps-rh-top"><div><div class="ps-rh-mod">${esc(pageTitle())}</div>${tabs.length ? `<div class="ps-rh-tab">${esc(tabs.join(' · '))}</div>` : ''}</div><div class="ps-rh-suite">The Processing Suite</div></div>
      <table class="ps-rh-meta"><tr><td>Project</td><td>${esc(p.name)}</td><td>Datum</td><td>${esc(fmtTime(now()))}</td></tr>
      <tr><td>Opdrachtgever</td><td>${esc(p.client || '–')}</td><td>Opgesteld door</td><td>${esc(p.author || '–')}</td></tr></table>
      ${p.notes ? `<div class="ps-rh-notes">${esc(p.notes).replace(/\n/g, '<br>')}</div>` : ''}`;
    let foot = document.getElementById('ps-report-foot');
    if (!foot) { foot = document.createElement('div'); foot.id = 'ps-report-foot'; document.body.appendChild(foot); }
    document.body.classList.add('ps-has-head');
    foot.textContent = `${p.name} · ${pageTitle()} · berekend met The Processing Suite op ${fmtTime(now())}. Indicatieve engineeringberekening; controleer kritische waarden.`;
    closeMenu();
    setTimeout(() => window.print(), 150);
  }

  // ---------------- UI ----------------
  const CSS = `
#ps-ui{position:relative;display:inline-flex;align-items:center;margin-right:.5rem;font-family:inherit}
#ps-ui .ps-btn{background:var(--btn-secondary-bg);color:var(--text-secondary);border:none;padding:.5rem .8rem;border-radius:.5rem;cursor:pointer;font-size:.8rem;max-width:230px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#ps-ui .ps-btn:hover{color:var(--text-primary)}
#ps-menu{display:none;position:absolute;right:0;top:calc(100% + 6px);z-index:9999;width:300px;background:var(--bg-card);border:1px solid var(--border);border-radius:.6rem;box-shadow:0 10px 30px rgba(0,0,0,.35);padding:.8rem;text-align:left}
#ps-menu.open{display:block}
#ps-menu label{display:block;font-size:.68rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:.04em;margin-bottom:.2rem}
#ps-menu input{width:100%;background:var(--input-bg);border:1px solid var(--border);color:var(--text-primary);padding:.4rem .55rem;border-radius:.35rem;font-size:.85rem;margin-bottom:.4rem}
#ps-menu .ps-st{font-size:.72rem;color:var(--text-muted);margin:.1rem 0 .6rem}
#ps-menu .ps-item{display:flex;gap:.55rem;align-items:center;width:100%;background:none;border:none;color:var(--text-primary);padding:.45rem .4rem;border-radius:.35rem;cursor:pointer;font-size:.84rem;text-align:left;text-decoration:none}
#ps-menu .ps-item:hover{background:var(--hover-bg, rgba(230,126,34,.08));color:var(--accent,#e67e22)}
#ps-menu hr{border:none;border-top:1px solid var(--border);margin:.4rem 0}
#ps-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:var(--bg-card);color:var(--text-primary);border:1px solid var(--border);border-left:4px solid #22c55e;padding:.65rem 1rem;border-radius:.5rem;box-shadow:0 8px 24px rgba(0,0,0,.3);z-index:10000;font-size:.85rem;max-width:90vw;opacity:0;transition:opacity .25s;pointer-events:none}
#ps-toast.err{border-left-color:#ef4444}#ps-toast.show{opacity:1}
#ps-props{display:block;max-width:420px;margin:.6rem 0;background:var(--bg-card);border:1px solid var(--border);border-left:3px solid var(--accent,#e67e22);border-radius:.5rem;padding:.75rem .9rem;font-size:.82rem;color:var(--text-secondary);text-align:left}
#ps-props .ps-pp-h{font-weight:700;color:var(--text-primary);margin-bottom:.4rem}
#ps-props label{display:block;font-size:.68rem;text-transform:uppercase;letter-spacing:.04em;color:var(--text-muted);margin:.35rem 0 .15rem}
#ps-props select,#ps-props input{width:100%;background:var(--input-bg);border:1px solid var(--border);color:var(--text-primary);padding:.35rem .5rem;border-radius:.35rem;font-size:.84rem}
#ps-props .ps-pp-v{margin:.55rem 0 .3rem;color:var(--text-primary)} #ps-props .ps-pp-n{font-size:.72rem;color:var(--text-muted)}
#ps-props .ps-pp-b{display:flex;gap:.4rem;margin-top:.6rem}
#ps-props button{background:var(--btn-secondary-bg);color:var(--text-secondary);border:none;padding:.4rem .8rem;border-radius:.35rem;cursor:pointer;font-size:.78rem}
#ps-props button.pri{background:var(--accent,#e67e22);color:#fff} #ps-props a{color:var(--accent,#e67e22)}
.ps-from-proj{background:var(--btn-secondary-bg);color:var(--text-secondary);border:1px dashed var(--accent,#e67e22);padding:.35rem .7rem;border-radius:.375rem;cursor:pointer;font-size:.76rem;margin:.25rem 0}
.ps-from-proj:hover{color:var(--accent,#e67e22)}
@media print{#ps-props,.ps-from-proj{display:none!important}}
#ps-report-head,#ps-report-foot{display:none}
@media print{
 #ps-ui,#ps-toast,#ps-dash .ps-actions{display:none!important}
 #ps-report-head{display:block!important;margin:0 0 14px;padding-bottom:8px;border-bottom:2px solid #e67e22;color:#111;font-family:inherit}
 #ps-report-head .ps-rh-top{display:flex;justify-content:space-between;align-items:flex-end}
 #ps-report-head .ps-rh-mod{font-size:18pt;font-weight:700;color:#e67e22}
 #ps-report-head .ps-rh-tab{font-size:10pt;color:#444}
 #ps-report-head .ps-rh-suite{font-size:9pt;color:#666}
 #ps-report-head .ps-rh-meta{width:100%;border-collapse:collapse;margin-top:8px;font-size:9pt}
 #ps-report-head .ps-rh-meta td{padding:2px 6px;border:1px solid #ddd;color:#111;white-space:normal}
 #ps-report-head .ps-rh-meta td:nth-child(odd){background:#f4f4f4;font-weight:600;width:16%}
 #ps-report-head .ps-rh-notes{margin-top:6px;font-size:9pt;color:#333}
 #ps-report-foot{display:block!important;margin-top:16px;padding-top:6px;border-top:1px solid #ccc;font-size:8pt;color:#555}
 .tabs,.presetbar,.presets,.tab-nav,.nav-tabs{display:none!important}
 body.ps-has-head>header,body.ps-has-head .header{display:none!important}
 input,select,textarea{border:1px solid #bbb!important;background:#fff!important;color:#111!important}
 .grid-2,.charts-2{display:block!important}
 .chart-container{height:280px!important}
 @page{size:A4;margin:14mm}
}`;
  function injectCSS() { if (document.getElementById('ps-proj-css')) return; const s = document.createElement('style'); s.id = 'ps-proj-css'; s.textContent = CSS; document.head.appendChild(s); }
  let toastT;
  function toast(msg, err) {
    let t = document.getElementById('ps-toast'); if (!t) { t = document.createElement('div'); t.id = 'ps-toast'; document.body.appendChild(t); }
    t.textContent = msg; t.className = (err ? 'err ' : '') + 'show'; clearTimeout(toastT); toastT = setTimeout(() => t.className = err ? 'err' : '', err ? 5000 : 2500);
  }
  function closeMenu() { const m = document.getElementById('ps-menu'); if (m) m.classList.remove('open'); }
  function updateStatus() {
    const p = load(), b = document.getElementById('ps-btn'), st = document.getElementById('ps-st');
    if (b) b.textContent = '📁 ' + p.name;
    if (st) st.textContent = lastSaved ? 'Automatisch bewaard: ' + fmtTime(lastSaved) : 'Nog niets bewaard voor deze module';
  }
  function buildToolbar() {
    const anchor = document.getElementById('themeToggle'); if (!anchor || document.getElementById('ps-ui')) return;
    const p = load();
    const ui = document.createElement('div'); ui.id = 'ps-ui';
    ui.innerHTML = `<button class="ps-btn" id="ps-btn" type="button" title="Project, opslaan en rapport">📁 ${esc(p.name)}</button>
      <div id="ps-menu" role="menu">
        <label for="ps-name">Project</label><input id="ps-name" value="${esc(p.name)}" data-ps-skip>
        <div class="ps-st" id="ps-st"></div>
        <button class="ps-item" type="button" data-a="report">🖨️ Rapport afdrukken / PDF</button>
        <button class="ps-item" type="button" data-a="export">💾 Module exporteren (.json)</button>
        <button class="ps-item" type="button" data-a="import">📂 Module importeren</button>
        <button class="ps-item" type="button" data-a="reset">↺ Module terugzetten naar standaard</button>
        <hr><a class="ps-item" href="index.html#project">🗂️ Projectoverzicht op het dashboard</a>
      </div>`;
    anchor.parentNode.insertBefore(ui, anchor);
    ui.querySelector('#ps-btn').addEventListener('click', e => { e.stopPropagation(); document.getElementById('ps-menu').classList.toggle('open'); updateStatus(); });
    ui.querySelector('#ps-menu').addEventListener('click', e => {
      e.stopPropagation();
      const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
      ({ report, export: exportModule, import: importModule, reset: resetModule })[a]();
      if (a !== 'report') closeMenu();
    });
    const nm = ui.querySelector('#ps-name');
    nm.addEventListener('change', () => { const q = load(); q.name = nm.value.trim() || 'Naamloos project'; store(q); updateStatus(); });
    document.addEventListener('click', closeMenu);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
  }

  // ---------------- dashboard ----------------
  function buildDashboard() {
    const host = document.querySelector('main') || document.body;
    if (document.getElementById('ps-dash')) return;
    const sec = document.createElement('section'); sec.id = 'ps-dash'; sec.className = 'category';
    host.insertBefore(sec, host.firstChild);
    const st = document.createElement('style'); st.textContent = `
#ps-dash{margin-bottom:2rem}
#ps-dash .ps-box{background:var(--bg-card);border:1px solid var(--border);border-radius:.75rem;padding:1.2rem 1.4rem}
#ps-dash h2{font-size:1.15rem;margin:0 0 .25rem;color:var(--text-primary)} #ps-dash .ps-sub{font-size:.8rem;color:var(--text-muted);margin-bottom:1rem}
#ps-dash .ps-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:.75rem;margin-bottom:.9rem}
#ps-dash label{display:block;font-size:.68rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:.04em;margin-bottom:.2rem}
#ps-dash input,#ps-dash textarea{width:100%;background:var(--input-bg);border:1px solid var(--border);color:var(--text-primary);padding:.45rem .6rem;border-radius:.375rem;font-size:.85rem;font-family:inherit}
#ps-dash textarea{min-height:54px;resize:vertical}
#ps-dash .ps-chips{display:flex;flex-wrap:wrap;gap:.4rem;margin:.3rem 0 1rem}
#ps-dash .ps-chip{display:inline-flex;align-items:center;gap:.3rem;background:var(--accent-light,rgba(230,126,34,.12));border:1px solid var(--border);border-radius:999px;padding:.2rem .3rem .2rem .7rem;font-size:.8rem}
#ps-dash .ps-chip a{color:var(--accent,#e67e22);text-decoration:none;font-weight:600}
#ps-dash .ps-chip a:hover{text-decoration:underline}
#ps-dash .ps-actions{display:flex;flex-wrap:wrap;gap:.5rem}
#ps-dash .ps-actions button,#ps-dash .ps-x{background:var(--btn-secondary-bg);color:var(--text-secondary);border:none;padding:.5rem .9rem;border-radius:.45rem;cursor:pointer;font-size:.8rem}
#ps-dash .ps-actions button.pri{background:var(--accent,#e67e22);color:#fff}
#ps-dash .ps-x{padding:.1rem .4rem;border-radius:999px;background:transparent;font-size:.75rem}
#ps-dash .ps-x:hover{color:#ef4444}
#ps-dash .ps-links{font-size:.82rem;color:var(--text-muted);margin:-.4rem 0 1rem;display:flex;flex-wrap:wrap;gap:.4rem 1.1rem;align-items:center}
#ps-dash .ps-links a{color:var(--accent,#e67e22);text-decoration:none;font-weight:600}
#ps-dash .ps-links a:hover{text-decoration:underline}
#ps-dash .ps-empty{color:var(--text-muted);font-size:.84rem;margin:.4rem 0 .9rem}`;
    document.head.appendChild(st);
    renderDash();
    if (location.hash === '#project') setTimeout(() => sec.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
  }
  function renderDash() {
    const sec = document.getElementById('ps-dash'); if (!sec) return;
    const p = load();
    const rows = Object.values(p.pages || {}).sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
    sec.innerHTML = `<div class="ps-box">
      <h2>🗂️ Project</h2><div class="ps-sub">De invoer van elke module wordt automatisch in dit project bewaard (in deze browser). Exporteer het project als bestand om het te delen of te archiveren.</div>
      <div class="ps-grid">
        <div><label>Projectnaam</label><input data-k="name" value="${esc(p.name)}"></div>
        <div><label>Opdrachtgever</label><input data-k="client" value="${esc(p.client)}"></div>
        <div><label>Opgesteld door</label><input data-k="author" value="${esc(p.author)}"></div>
        <div style="grid-column:1/-1"><label>Notities (komen op elk rapport)</label><textarea data-k="notes">${esc(p.notes)}</textarea></div>
      </div>
      ${rows.length ? `<label>Modules in dit project (${rows.length})</label><div class="ps-chips">${rows.map(r =>
        `<span class="ps-chip" title="Laatst bewaard: ${esc(fmtTime(r.savedAt))}"><a href="${esc(r.page)}">${esc(r.title || r.page)}</a><button class="ps-x" data-del="${esc(r.page)}" title="Invoer van deze module uit het project verwijderen" aria-label="Verwijder ${esc(r.title || r.page)}">✕</button></span>`).join('')}</div>`
        : '<div class="ps-empty">Nog geen modules in dit project. Open een module en vul de invoer in: die wordt automatisch bewaard.</div>'}
      ${rows.some(r => r.outputs && Object.keys(r.outputs).length) ? `<div class="ps-links">Gekoppeld: <a href="Stoom_Utilities.html#totalen">⚡ Energie- en utilitytotalen</a><a href="Pinch_Analyse.html">🔥 Pinch-analyse (⇩ Uit project)</a></div>` : ''}
      <div class="ps-actions">
        <button class="pri" data-a="exp">💾 Project exporteren (.json)</button>
        <button data-a="imp">📂 Project importeren</button>
        <button data-a="new">＋ Nieuw project</button>
      </div></div>`;
    sec.querySelectorAll('[data-k]').forEach(el => el.addEventListener('change', () => { const q = load(); q[el.dataset.k] = el.value.trim() || (el.dataset.k === 'name' ? 'Naamloos project' : ''); store(q); }));
    sec.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
      if (!confirm('De bewaarde invoer van deze module uit het project verwijderen?')) return;
      const q = load(); delete q.pages[b.dataset.del]; store(q); renderDash();
    }));
    sec.querySelector('[data-a=exp]').addEventListener('click', () => { const q = load(); download(`${safe(q.name)}.processing-suite.json`, { format: 'processing-suite-project', version: VERSION, exported: now(), project: q }); });
    sec.querySelector('[data-a=imp]').addEventListener('click', () => pickFile(o => {
      if (!o || o.format !== 'processing-suite-project' || !o.project || typeof o.project.pages !== 'object') { toast('Dit is geen projectbestand van The Processing Suite.', true); return; }
      const cur = load();
      if (Object.keys(cur.pages).length && !confirm(`Het huidige project "${cur.name}" vervangen door "${o.project.name}"? Exporteer het huidige project eerst als u het wilt bewaren.`)) return;
      store({ ...blank(), ...o.project }); renderDash(); toast(`Project "${o.project.name}" geladen.`);
    }));
    sec.querySelector('[data-a=new]').addEventListener('click', () => {
      const cur = load();
      if (Object.keys(cur.pages).length && !confirm(`Een nieuw, leeg project beginnen? De invoer van "${cur.name}" gaat verloren tenzij u die eerst exporteert.`)) return;
      store(blank()); renderDash();
    });
  }

  // ---------------- start ----------------
  function init() {
    injectCSS();
    if (IS_DASH) { buildDashboard(); return; }
    buildToolbar();
    const s = load().pages[PAGE];
    const go = () => {
      if (s) { touched = true; Object.entries(s.outputs || {}).forEach(([k, v]) => { if (!published[k]) published[k] = v; }); restore(s); lastSaved = s.savedAt; }
      setTimeout(() => { ready = true; updateStatus(); if (s) saveNow(); }, 400);
    };
    // pas na de eigen initialisatie van de pagina (grafieken, presets) terugzetten
    if (document.readyState === 'complete') setTimeout(go, 200); else window.addEventListener('load', () => setTimeout(go, 200));
    ['change', 'input'].forEach(ev => document.addEventListener(ev, e => { if (e.isTrusted && (!e.target.closest || !e.target.closest('#ps-ui, [data-ps-skip]'))) schedule(); }, true));
    document.addEventListener('click', e => { if (e.isTrusted && e.target.closest && !e.target.closest('#ps-ui, [data-ps-skip]') && e.target.closest('button, [onclick]')) schedule(); }, true);
    window.addEventListener('pagehide', () => { clearTimeout(timer); saveNow(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.Project = { load, store, snapshot, restore, saveNow, report, exportModule, importModule, publish, collect, propsAt, listProps, pickProps, listRheo, pickVisc, touch: () => { touched = true; schedule(true); }, PAGE };
})();
