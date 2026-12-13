/* ===== GLOBALS ===== */
let lastSim = null;
let lastReach = null;
let heatmapSnapshots = [];
let chartTime = null, chartProfile = null, chartHeisler = null, chartMC = null, chartMCBand = null;
let animInterval = null;

/* ===== HELPERS ===== */
function clamp(x,a,b){ return Math.max(a, Math.min(b,x)); }
function fmt(x, nd=4){
  if (!isFinite(x)) return "—";
  const v = Math.abs(x) < 0.5*Math.pow(10,-nd) ? 0 : x;
  return v.toFixed(nd);
}
function parseList(str){
  return str.split(",").map(s=>s.trim()).filter(s=>s.length>0).map(s=>parseFloat(s)).filter(x=>isFinite(x));
}
function linspace(a,b,n){
  const arr = new Array(n);
  for(let i=0;i<n;i++) arr[i] = a + (b-a)*(i/(n-1));
  return arr;
}
function getCS(v){ return getComputedStyle(document.documentElement).getPropertyValue(v).trim(); }
function chartColors(n){
  const base = ['#e67e22','#3498db','#2ecc71','#e74c3c','#9b59b6','#1abc9c','#f39c12','#e84393','#00cec9','#6c5ce7'];
  const out = [];
  for(let i=0;i<n;i++) out.push(base[i % base.length]);
  return out;
}

/* ===== TAB SWITCHING ===== */
function showTab(id){
  document.querySelectorAll('.tab-content').forEach(el=>el.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(el=>el.classList.remove('active'));
  document.getElementById('tab-'+id).classList.add('active');
  event.target.classList.add('active');
}

/* ===== UI UPDATES ===== */
function updateGeomUI(){
  const g = document.getElementById('geom').value;
  document.getElementById('L_box').style.display = (g==='slab') ? '' : 'none';
  document.getElementById('R_box').style.display = (g!=='slab') ? '' : 'none';
  document.getElementById('H_box').style.display = (g==='cyl_fin') ? '' : 'none';
  document.getElementById('sliceBox').style.display = (g==='cyl_fin') ? '' : 'none';
  updateBCUI();
}
function updateBCUI(){
  const bc = document.getElementById('bcType').value;
  const g = document.getElementById('geom').value;
  document.getElementById('Ts_box').style.display = (bc==='dirichlet') ? '' : 'none';
  document.getElementById('Tinf_box').style.display = (bc==='conv') ? '' : 'none';
  document.getElementById('h_box').style.display = (bc==='conv') ? '' : 'none';
  document.getElementById('hMultiBox').style.display = (bc==='conv' && g==='cyl_fin') ? '' : 'none';
}

/* ===== PHYSICS ===== */
function alphaRef(){
  const a = parseFloat(document.getElementById('alpha').value);
  if (isFinite(a) && a>0) return a;
  const k = parseFloat(document.getElementById('k').value);
  const rho = parseFloat(document.getElementById('rho').value);
  const cp = parseFloat(document.getElementById('cp').value);
  return k/(rho*cp);
}
function alphaAtT(Tc){
  const mode = document.getElementById('alphaMode').value;
  const a0 = alphaRef();
  if (mode==='const') return a0;
  const Tref = parseFloat(document.getElementById('Tref').value);
  const beta = parseFloat(document.getElementById('beta').value);
  return Math.max(a0*(1 + beta*(Tc - Tref)), 1e-12);
}
function bcIsDirichlet(){ return document.getElementById('bcType').value === 'dirichlet'; }

function getBCForGeom(geom){
  const k = parseFloat(document.getElementById('k').value);
  if (bcIsDirichlet()){
    return {type:'dirichlet', Ts: parseFloat(document.getElementById('Ts').value), k};
  } else {
    const Tinf = parseFloat(document.getElementById('Tinf').value);
    const h_global = parseFloat(document.getElementById('h_global').value);
    if (geom==='cyl_fin'){
      return {type:'conv_multi', Tinf, k, h_global,
        h_side: parseFloat(document.getElementById('h_side').value),
        h_top: parseFloat(document.getElementById('h_top').value),
        h_bottom: parseFloat(document.getElementById('h_bottom').value)};
    }
    return {type:'conv', Tinf, k, h:h_global};
  }
}

// Spiegelknoop voor convectie, centraal (2e orde): −k·∂T/∂n = h·(T_s − T∞)  →  T_g = T_binnen − 2·Δx·(h/k)·(T_s − T∞).
// (Eerder T_g = T_s − Δx·(h/k)·(T_s − T∞): 1e orde, het randknooppunt reageerde te traag.)
// Celgetal van Biot voor de stabiliteitsgrens van het expliciete schema
function biCell(bc, d){
  if (!bc || bc.type==='dirichlet') return 0;
  const h = bc.type==='conv_multi' ? Math.max(bc.h_global||0, bc.h_side||0, bc.h_top||0, bc.h_bottom||0) : bc.h;
  return (isFinite(h) && h>0 && bc.k>0) ? h*d/bc.k : 0;
}
// α kan met de temperatuur stijgen (α(T)-model): marge 0,8 in alle tijdstapgrenzen
function ghostFromConv(Tsurf, Tinner, dx, h, k, Tinf){
  return Tinner - 2*(h*dx/k)*(Tsurf - Tinf);
}

function computeTimeToReach(tLog, series, Ttarget){
  const isHeating = parseFloat(document.getElementById('T0').value) < Ttarget;
  const reach = [];
  for(let sIdx=0; sIdx<series.length; sIdx++){
    const ys = series[sIdx].ys;
    let tHit = NaN;
    if (isHeating){
      for(let i=1; i<ys.length; i++){
        if (ys[i-1] < Ttarget && ys[i] >= Ttarget){
          const frac = (Ttarget - ys[i-1])/(ys[i] - ys[i-1]);
          tHit = tLog[i-1] + frac*(tLog[i] - tLog[i-1]);
          break;
        }
      }
    } else {
      for(let i=1; i<ys.length; i++){
        if (ys[i-1] > Ttarget && ys[i] <= Ttarget){
          const frac = (Ttarget - ys[i-1])/(ys[i] - ys[i-1]);
          tHit = tLog[i-1] + frac*(tLog[i] - tLog[i-1]);
          break;
        }
      }
    }
    reach.push(tHit);
  }
  return reach;
}

/* ===== SLAB SIMULATION ===== */
function simulateSlab(params){
  const p = params || {};
  const L = p.L || parseFloat(document.getElementById('L').value);
  const Nx = Math.max(11, Math.floor(p.Nx || parseFloat(document.getElementById('Nx').value)));
  const dx = L/(Nx-1);
  let dtIn = p.dt || parseFloat(document.getElementById('dt').value);
  const tEnd = p.tEnd || parseFloat(document.getElementById('tEnd').value);
  const plotEvery = Math.max(1, Math.floor(p.plotEvery || parseFloat(document.getElementById('plotEvery').value)));
  const bc = p.bc || getBCForGeom('slab');
  const T0 = p.T0 !== undefined ? p.T0 : parseFloat(document.getElementById('T0').value);
  const a0 = p.alpha_ref || alphaRef();
  const alphaFn = p.alphaFn || alphaAtT;

  let T = new Float64Array(Nx);
  let Tnew = new Float64Array(Nx);
  for(let i=0;i<Nx;i++) T[i]=T0;
  const xs = linspace(0,L,Nx);

  const tc = p.tc || parseList(document.getElementById('tcPos').value).map(x=>clamp(x,0,L));
  const tcIdx = tc.map(x=>Math.round(x/dx));

  const timesWanted = p.profileTimes || parseList(document.getElementById('profileTimes').value).filter(t=>t>=0).sort((a,b)=>a-b);
  const profiles = [];
  const tLog = [];
  const series = tc.map(x=>({name:'TC@x='+fmt(x,4)+' m', ys:[]}));

  const dtMax = 0.8*0.5*dx*dx/(a0*(1+biCell(bc,dx)));
  const dt = Math.min(dtIn, dtMax);
  let nSteps = Math.ceil(tEnd/dt);
  let t = 0;

  // For heatmap snapshots (every ~1% of time)
  const snapInterval = Math.max(1, Math.floor(nSteps/200));
  const fullSnapshots = [];

  for(let step=0; step<=nSteps; step++){
    if (step % plotEvery === 0 || step===nSteps){
      tLog.push(t);
      tcIdx.forEach((ii,j)=> series[j].ys.push(T[ii]));
    }
    for(const tw of timesWanted){
      if (Math.abs(t - tw) <= 0.5*dt){
        profiles.push({t:tw, x: xs.slice(), T: Array.from(T)});
      }
    }
    if (step % snapInterval === 0){
      fullSnapshots.push({t, T: Array.from(T)});
    }
    if (step===nSteps) break;

    if (bc.type==='dirichlet'){
      T[0] = bc.Ts; T[Nx-1] = bc.Ts;
    } else {
      const TgL = ghostFromConv(T[0], T[1], dx, bc.h, bc.k, bc.Tinf);
      const TgR = ghostFromConv(T[Nx-1], T[Nx-2], dx, bc.h, bc.k, bc.Tinf);
      Tnew[0] = T[0] + alphaFn(T[0])*dt*((T[1]-2*T[0]+TgL)/(dx*dx));
      Tnew[Nx-1] = T[Nx-1] + alphaFn(T[Nx-1])*dt*((TgR-2*T[Nx-1]+T[Nx-2])/(dx*dx));
    }
    for(let i=1;i<Nx-1;i++){
      Tnew[i] = T[i] + alphaFn(T[i])*dt*((T[i+1]-2*T[i]+T[i-1])/(dx*dx));
    }
    if (bc.type==='dirichlet'){
      for(let i=1;i<Nx-1;i++) T[i]=Tnew[i];
    } else {
      for(let i=0;i<Nx;i++) T[i]=Tnew[i];
    }
    t += dt;
  }
  return { geom:'slab', axisX:xs, tLog, series, profiles, dx, dt, alpha_ref:a0, dims:{L,Nx}, fullSnapshots,
    notes:'1D slab, explicit FD. dt_max='+fmt(dtMax,6)+' s, dt_used='+fmt(dt,6)+' s.' };
}

/* ===== CYLINDER INFINITE ===== */
function simulateCylInf(params){
  const p = params || {};
  const R = p.R || parseFloat(document.getElementById('R').value);
  const Nr = Math.max(11, Math.floor(p.Nx || parseFloat(document.getElementById('Nx').value)));
  const dr = R/(Nr-1);
  let dtIn = p.dt || parseFloat(document.getElementById('dt').value);
  const tEnd = p.tEnd || parseFloat(document.getElementById('tEnd').value);
  const plotEvery = Math.max(1, Math.floor(p.plotEvery || parseFloat(document.getElementById('plotEvery').value)));
  const bc = p.bc || getBCForGeom('cyl_inf');
  const T0 = p.T0 !== undefined ? p.T0 : parseFloat(document.getElementById('T0').value);
  const a0 = p.alpha_ref || alphaRef();
  const alphaFn = p.alphaFn || alphaAtT;

  let T = new Float64Array(Nr);
  let Tnew = new Float64Array(Nr);
  for(let i=0;i<Nr;i++) T[i]=T0;
  const rs = linspace(0,R,Nr);

  const tc = p.tc || parseList(document.getElementById('tcPos').value).map(r=>clamp(r,0,R));
  const tcIdx = tc.map(r=>Math.round(r/dr));

  const timesWanted = p.profileTimes || parseList(document.getElementById('profileTimes').value).filter(t=>t>=0).sort((a,b)=>a-b);
  const profiles = [];
  const tLog = [];
  const series = tc.map(r=>({name:'TC@r='+fmt(r,4)+' m', ys:[]}));

  const dtMax = 0.8*0.25*dr*dr/(a0*(1+biCell(bc,dr)));   // as: 4/Δr² → r ≤ 1/4
  const dt = Math.min(dtIn, dtMax);
  let nSteps = Math.ceil(tEnd/dt);
  let t = 0;
  const snapInterval = Math.max(1, Math.floor(nSteps/200));
  const fullSnapshots = [];

  for(let step=0; step<=nSteps; step++){
    if (step % plotEvery === 0 || step===nSteps){
      tLog.push(t);
      tcIdx.forEach((ii,j)=> series[j].ys.push(T[ii]));
    }
    for(const tw of timesWanted){
      if (Math.abs(t - tw) <= 0.5*dt){
        profiles.push({t:tw, x: rs.slice(), T: Array.from(T)});
      }
    }
    if (step % snapInterval === 0) fullSnapshots.push({t, T: Array.from(T)});
    if (step===nSteps) break;

    Tnew[0] = T[0] + alphaFn(T[0])*dt*(4*(T[1]-T[0])/(dr*dr));   // as: ∇²T = 2·∂²T/∂r²
    for(let i=1;i<Nr-1;i++){
      const a = alphaFn(T[i]);
      Tnew[i] = T[i] + a*dt*((T[i+1]-2*T[i]+T[i-1])/(dr*dr) + (1/rs[i])*(T[i+1]-T[i-1])/(2*dr));
    }
    if (bc.type==='dirichlet'){
      Tnew[Nr-1] = bc.Ts;
    } else {
      const Tg = ghostFromConv(T[Nr-1], T[Nr-2], dr, bc.h, bc.k, bc.Tinf);
      const aS = alphaFn(T[Nr-1]);
      Tnew[Nr-1] = T[Nr-1] + aS*dt*((Tg-2*T[Nr-1]+T[Nr-2])/(dr*dr) + (1/R)*(Tg-T[Nr-2])/(2*dr));
    }
    for(let i=0;i<Nr;i++) T[i]=Tnew[i];
    t += dt;
  }
  return { geom:'cyl_inf', axisX:rs, tLog, series, profiles, dx:dr, dt, alpha_ref:a0, dims:{R,Nr}, fullSnapshots,
    notes:'Radiale cilinder (inf), explicit FD. dt_max='+fmt(dtMax,6)+' s, dt_used='+fmt(dt,6)+' s.' };
}

/* ===== CYLINDER FINITE (2D r-z) — ASYNC CHUNKED ===== */
function simulateCylFinAsync(params, onProgress){
  return new Promise((resolve, reject) => {
    try {
      const p = params || {};
      const R = p.R || parseFloat(document.getElementById('R').value);
      const H = p.H || parseFloat(document.getElementById('H').value);
      const Nr = Math.max(11, Math.floor(p.Nx || parseFloat(document.getElementById('Nx').value)));
      const Nz = Math.max(11, Math.floor(p.Nz || parseFloat(document.getElementById('Nz').value)));
      const dr = R/(Nr-1); const dz = H/(Nz-1);
      let dtIn = p.dt || parseFloat(document.getElementById('dt').value);
      const tEnd = p.tEnd || parseFloat(document.getElementById('tEnd').value);
      const plotEvery = Math.max(1, Math.floor(p.plotEvery || parseFloat(document.getElementById('plotEvery').value)));
      const bc = p.bc || getBCForGeom('cyl_fin');
      const T0 = p.T0 !== undefined ? p.T0 : parseFloat(document.getElementById('T0').value);
      const a0 = p.alpha_ref || alphaRef();
      const alphaFn = p.alphaFn || alphaAtT;
      const sliceMode = p.sliceMode || document.getElementById('sliceMode').value;

      let T = new Float64Array(Nr*Nz);
      let Tnew = new Float64Array(Nr*Nz);
      for(let ii=0; ii<T.length; ii++) T[ii]=T0;

      const rs = linspace(0,R,Nr);
      const zs = linspace(0,H,Nz);
      const midJ = Math.round((Nz-1)/2);

      const tcRaw = p.tc || parseList(document.getElementById('tcPos').value);
      const tc = tcRaw.map(v => (sliceMode==='r_midZ') ? clamp(v,0,R) : clamp(v,0,H));
      const tcIdx = tc.map(v=>{
        if (sliceMode==='r_midZ') return Math.round(v/dr) + Nr*midJ;
        else return Nr*Math.round(v/dz);
      });

      const timesWanted = p.profileTimes || parseList(document.getElementById('profileTimes').value).filter(t=>t>=0).sort((a,b)=>a-b);
      const profiles = [];
      const tLog = [];
      const series = tc.map(v=>({
        name: sliceMode==='r_midZ' ? 'TC@r='+fmt(v,4)+' m (z=H/2)' : 'TC@z='+fmt(v,4)+' m (r=0)', ys:[]
      }));

      const dtMax = 0.8/(a0*(4/(dr*dr) + 2/(dz*dz))*(1+biCell(bc,Math.max(dr,dz))));   // as + 2D
      const dt = Math.min(dtIn, dtMax);
      function idx(i,j){ return i + Nr*j; }

      function hAtBoundary(i,j){
        if (bc.type!=='conv_multi') return bc.h_global || 300;
        let hs = [];
        if (i===Nr-1) hs.push(bc.h_side);
        if (j===Nz-1) hs.push(bc.h_top);
        if (j===0) hs.push(bc.h_bottom);
        if (hs.length===0) return bc.h_global || 300;
        return hs.reduce((a,b)=>a+b,0)/hs.length;
      }

      const nSteps = Math.ceil(tEnd/dt);
      let t = 0;
      let step = 0;
      const snapInterval = Math.max(1, Math.floor(nSteps/100));
      const fullSnapshots = [];
      const CHUNK_MS = 40; // yield to browser every ~40ms

      function doChunk(){
        const start = performance.now();
        while(step <= nSteps){
          // Log data
          if (step % plotEvery === 0 || step===nSteps){
            tLog.push(t);
            tcIdx.forEach((id,j)=> series[j].ys.push(T[id]));
          }
          for(const tw of timesWanted){
            if (Math.abs(t - tw) <= 0.5*dt){
              if (sliceMode==='r_midZ'){
                const Tarr = [];
                for(let i=0;i<Nr;i++) Tarr.push(T[idx(i,midJ)]);
                profiles.push({t:tw, x: rs.slice(), T: Tarr});
              } else {
                const Tarr = [];
                for(let j=0;j<Nz;j++) Tarr.push(T[idx(0,j)]);
                profiles.push({t:tw, x: zs.slice(), T: Tarr});
              }
            }
          }
          if (step % snapInterval === 0){
            fullSnapshots.push({t, T: Array.from(T), Nr, Nz});
          }
          if (step===nSteps){ step++; break; }

          // FD step
          for(let j=0;j<Nz;j++){
            for(let i=0;i<Nr;i++){
              const id = idx(i,j);
              const ri = rs[i];
              if (bc.type==='dirichlet'){
                if (i===Nr-1 || j===0 || j===Nz-1){ Tnew[id]=bc.Ts; continue; }
              }
              let Tim1, Tip1;
              if (i===0){ Tim1=T[idx(1,j)]; Tip1=T[idx(1,j)]; }
              else if (i===Nr-1){
                if (bc.type==='conv_multi'){
                  Tip1 = ghostFromConv(T[id], T[idx(i-1,j)], dr, hAtBoundary(i,j), bc.k, bc.Tinf);
                  Tim1 = T[idx(i-1,j)];
                } else { Tip1=T[id]; Tim1=T[idx(i-1,j)]; }
              } else { Tim1=T[idx(i-1,j)]; Tip1=T[idx(i+1,j)]; }

              let Tjm1, Tjp1;
              if (j===0){
                if (bc.type==='conv_multi'){
                  Tjm1 = ghostFromConv(T[id], T[idx(i,j+1)], dz, hAtBoundary(i,j), bc.k, bc.Tinf);
                  Tjp1 = T[idx(i,j+1)];
                } else { Tjm1=T[id]; Tjp1=T[idx(i,j+1)]; }
              } else if (j===Nz-1){
                if (bc.type==='conv_multi'){
                  Tjp1 = ghostFromConv(T[id], T[idx(i,j-1)], dz, hAtBoundary(i,j), bc.k, bc.Tinf);
                  Tjm1 = T[idx(i,j-1)];
                } else { Tjp1=T[id]; Tjm1=T[idx(i,j-1)]; }
              } else { Tjm1=T[idx(i,j-1)]; Tjp1=T[idx(i,j+1)]; }

              const Tij = T[id];
              const a = alphaFn(Tij);
              const d2r = (i===0 ? 2 : 1)*(Tip1-2*Tij+Tim1)/(dr*dr);   // as: ∂²T/∂r² + (1/r)∂T/∂r → 2·∂²T/∂r²
              const drTerm = (i!==0) ? (1/ri)*(Tip1-Tim1)/(2*dr) : 0;
              const d2z = (Tjp1-2*Tij+Tjm1)/(dz*dz);
              Tnew[id] = Tij + a*dt*(d2r + drTerm + d2z);
            }
          }
          const tmp = T; T = Tnew; Tnew = tmp;
          t += dt;
          step++;

          // Yield to browser for progress update
          if (performance.now() - start > CHUNK_MS){
            if (onProgress) onProgress(step / nSteps);
            setTimeout(doChunk, 0);
            return;
          }
        }
        // Done
        resolve({ geom:'cyl_fin', axisX: (sliceMode==='r_midZ') ? rs : zs,
          axisLabel: (sliceMode==='r_midZ') ? 'r (m)' : 'z (m)',
          tLog, series, profiles, dx:dr, dz, dt, alpha_ref:a0,
          dims:{R,H,Nr,Nz,sliceMode}, fullSnapshots,
          notes:'2D axisym pot, explicit FD. dt_max='+fmt(dtMax,6)+' s, dt_used='+fmt(dt,6)+' s. dr='+fmt(dr,6)+', dz='+fmt(dz,6)+' m.' });
      }
      doChunk();
    } catch(e){ reject(e); }
  });
}

/* Synchronous wrapper for MC and other callers that need sync */
function simulateCylFin(params){
  const p = params || {};
  const R = p.R || parseFloat(document.getElementById('R').value);
  const H = p.H || parseFloat(document.getElementById('H').value);
  const Nr = Math.max(11, Math.floor(p.Nx || parseFloat(document.getElementById('Nx').value)));
  const Nz = Math.max(11, Math.floor(p.Nz || parseFloat(document.getElementById('Nz').value)));
  const dr = R/(Nr-1); const dz = H/(Nz-1);
  let dtIn = p.dt || parseFloat(document.getElementById('dt').value);
  const tEnd = p.tEnd || parseFloat(document.getElementById('tEnd').value);
  const plotEvery = Math.max(1, Math.floor(p.plotEvery || parseFloat(document.getElementById('plotEvery').value)));
  const bc = p.bc || getBCForGeom('cyl_fin');
  const T0 = p.T0 !== undefined ? p.T0 : parseFloat(document.getElementById('T0').value);
  const a0 = p.alpha_ref || alphaRef();
  const alphaFn = p.alphaFn || alphaAtT;
  const sliceMode = p.sliceMode || document.getElementById('sliceMode').value;
  let T = new Float64Array(Nr*Nz);
  let Tnew = new Float64Array(Nr*Nz);
  for(let ii=0; ii<T.length; ii++) T[ii]=T0;
  const rs = linspace(0,R,Nr);
  const zs = linspace(0,H,Nz);
  const midJ = Math.round((Nz-1)/2);
  const tcRaw = p.tc || parseList(document.getElementById('tcPos').value);
  const tc = tcRaw.map(v => (sliceMode==='r_midZ') ? clamp(v,0,R) : clamp(v,0,H));
  const tcIdx = tc.map(v=>{
    if (sliceMode==='r_midZ') return Math.round(v/dr) + Nr*midJ;
    else return Nr*Math.round(v/dz);
  });
  const timesWanted = p.profileTimes || parseList(document.getElementById('profileTimes').value).filter(t=>t>=0).sort((a,b)=>a-b);
  const profiles = []; const tLog = [];
  const series = tc.map(v=>({
    name: sliceMode==='r_midZ' ? 'TC@r='+fmt(v,4)+' m (z=H/2)' : 'TC@z='+fmt(v,4)+' m (r=0)', ys:[]
  }));
  const dtMax = 0.8/(a0*(4/(dr*dr) + 2/(dz*dz))*(1+biCell(bc,Math.max(dr,dz))));   // as + 2D
  const dt = Math.min(dtIn, dtMax);
  function idx(i,j){ return i + Nr*j; }
  function hAtBoundary(i,j){
    if (bc.type!=='conv_multi') return bc.h_global || 300;
    let hs = [];
    if (i===Nr-1) hs.push(bc.h_side);
    if (j===Nz-1) hs.push(bc.h_top);
    if (j===0) hs.push(bc.h_bottom);
    if (hs.length===0) return bc.h_global || 300;
    return hs.reduce((a,b)=>a+b,0)/hs.length;
  }
  const nSteps = Math.ceil(tEnd/dt);
  let t = 0;
  const snapInterval = Math.max(1, Math.floor(nSteps/100));
  const fullSnapshots = [];
  for(let step=0; step<=nSteps; step++){
    if (step % plotEvery === 0 || step===nSteps){
      tLog.push(t); tcIdx.forEach((id,j)=> series[j].ys.push(T[id]));
    }
    for(const tw of timesWanted){
      if (Math.abs(t - tw) <= 0.5*dt){
        if (sliceMode==='r_midZ'){
          const Tarr = []; for(let i=0;i<Nr;i++) Tarr.push(T[idx(i,midJ)]);
          profiles.push({t:tw, x: rs.slice(), T: Tarr});
        } else {
          const Tarr = []; for(let j=0;j<Nz;j++) Tarr.push(T[idx(0,j)]);
          profiles.push({t:tw, x: zs.slice(), T: Tarr});
        }
      }
    }
    if (step % snapInterval === 0) fullSnapshots.push({t, T: Array.from(T), Nr, Nz});
    if (step===nSteps) break;
    for(let j=0;j<Nz;j++){
      for(let i=0;i<Nr;i++){
        const id = idx(i,j); const ri = rs[i];
        if (bc.type==='dirichlet'){
          if (i===Nr-1 || j===0 || j===Nz-1){ Tnew[id]=bc.Ts; continue; }
        }
        let Tim1, Tip1;
        if (i===0){ Tim1=T[idx(1,j)]; Tip1=T[idx(1,j)]; }
        else if (i===Nr-1){
          if (bc.type==='conv_multi'){ Tip1=ghostFromConv(T[id], T[idx(i-1,j)], dr,hAtBoundary(i,j),bc.k,bc.Tinf); Tim1=T[idx(i-1,j)]; }
          else { Tip1=T[id]; Tim1=T[idx(i-1,j)]; }
        } else { Tim1=T[idx(i-1,j)]; Tip1=T[idx(i+1,j)]; }
        let Tjm1, Tjp1;
        if (j===0){
          if (bc.type==='conv_multi'){ Tjm1 = ghostFromConv(T[id], T[idx(i,j+1)], dz,hAtBoundary(i,j),bc.k,bc.Tinf); Tjp1=T[idx(i,j+1)]; }
          else { Tjm1=T[id]; Tjp1=T[idx(i,j+1)]; }
        } else if (j===Nz-1){
          if (bc.type==='conv_multi'){ Tjp1 = ghostFromConv(T[id], T[idx(i,j-1)], dz,hAtBoundary(i,j),bc.k,bc.Tinf); Tjm1=T[idx(i,j-1)]; }
          else { Tjp1=T[id]; Tjm1=T[idx(i,j-1)]; }
        } else { Tjm1=T[idx(i,j-1)]; Tjp1=T[idx(i,j+1)]; }
        const Tij = T[id]; const a = alphaFn(Tij);
        const d2r = (i===0 ? 2 : 1)*(Tip1-2*Tij+Tim1)/(dr*dr);
        const drTerm = (i!==0) ? (1/ri)*(Tip1-Tim1)/(2*dr) : 0;
        const d2z = (Tjp1-2*Tij+Tjm1)/(dz*dz);
        Tnew[id] = Tij + a*dt*(d2r + drTerm + d2z);
      }
    }
    const tmp = T; T = Tnew; Tnew = tmp; t += dt;
  }
  return { geom:'cyl_fin', axisX: (sliceMode==='r_midZ') ? rs : zs,
    axisLabel: (sliceMode==='r_midZ') ? 'r (m)' : 'z (m)',
    tLog, series, profiles, dx:dr, dz, dt, alpha_ref:a0,
    dims:{R,H,Nr,Nz,sliceMode}, fullSnapshots,
    notes:'2D axisym pot, explicit FD. dt_max='+fmt(dtMax,6)+' s, dt_used='+fmt(dt,6)+' s. dr='+fmt(dr,6)+', dz='+fmt(dz,6)+' m.' };
}

/* ===== MAIN RUN ===== */
function runSimulation(){
  const g = document.getElementById('geom').value;
  const status = document.getElementById('statusMsg');
  const a0 = alphaRef();
  if (!(a0>0)){ status.textContent='Fout: α_ref moet > 0 zijn.'; status.style.color='#ff6b6b'; return; }

  status.textContent='Simuleren...'; status.style.color=getCS('--text-secondary');
  const pb = document.getElementById('progressBar');
  pb.style.display='block';
  document.getElementById('progressFill').style.width='5%';

  function finalize(sim){
    lastSim = sim;
    heatmapSnapshots = sim.fullSnapshots || [];
    const Ttarget = parseFloat(document.getElementById('Ttarget').value);
    lastReach = computeTimeToReach(sim.tLog, sim.series, Ttarget);
    renderTimeChart(sim, Ttarget, lastReach);
    renderProfileChart(sim);
    renderResults(sim, lastReach, Ttarget);
    setupAnimSlider(sim);
    setupHeatmapSlider();
    renderBiFoAnalysis(sim, Ttarget);
    document.getElementById('progressFill').style.width='100%';
    setTimeout(()=>{ pb.style.display='none'; }, 500);
    status.textContent='Klaar — '+sim.tLog.length+' datapunten gelogd.'; status.style.color='#4ade80';
  }

  if (g === 'cyl_fin'){
    // Use async chunked solver for finite cylinder
    simulateCylFinAsync(null, (frac)=>{
      document.getElementById('progressFill').style.width = Math.round(5 + frac*90)+'%';
      status.textContent = 'Simuleren... '+Math.round(frac*100)+'%';
    }).then(sim => {
      finalize(sim);
    }).catch(e => {
      status.textContent='Fout: '+e.message; status.style.color='#ff6b6b'; pb.style.display='none';
    });
  } else {
    setTimeout(()=>{
      let sim;
      try {
        if (g==='slab') sim = simulateSlab();
        else sim = simulateCylInf();
      } catch(e){
        status.textContent='Fout: '+e.message; status.style.color='#ff6b6b'; pb.style.display='none'; return;
      }
      document.getElementById('progressFill').style.width='70%';
      finalize(sim);
    }, 50);
  }
}

/* ===== CHART RENDERING ===== */
function renderTimeChart(sim, Ttarget, reach){
  const ctx = document.getElementById('chartTime').getContext('2d');
  if (chartTime) chartTime.destroy();

  const isLog = document.getElementById('logTimeAxis').checked;
  const colors = chartColors(sim.series.length);

  // Filter out t=0 for log scale
  let tData = sim.tLog;
  let seriesData = sim.series;
  if (isLog){
    const startIdx = tData.findIndex(t=>t>0);
    if (startIdx > 0){
      tData = tData.slice(startIdx);
      seriesData = sim.series.map(s=>({name:s.name, ys:s.ys.slice(startIdx)}));
    }
  }

  const datasets = seriesData.map((s,i)=>({
    label: s.name,
    data: tData.map((t,j)=>({x:t, y:s.ys[j]})),
    borderColor: colors[i],
    backgroundColor: colors[i]+'33',
    borderWidth: 2,
    pointRadius: 0,
    tension: 0.1,
    showLine: true
  }));

  // Target line
  if (isFinite(Ttarget)){
    datasets.push({
      label: 'T_target = '+fmt(Ttarget,1)+' °C',
      data: [{x:tData[0],y:Ttarget},{x:tData[tData.length-1],y:Ttarget}],
      borderColor: '#ffcc66',
      borderWidth: 2,
      borderDash: [8,4],
      pointRadius: 0,
      showLine: true
    });
  }

  // Reach markers
  const markerData = [];
  reach.forEach((tHit,i)=>{
    if (isFinite(tHit)) markerData.push({x:tHit, y:Ttarget});
  });
  if (markerData.length>0){
    datasets.push({
      label: 'Time-to-reach',
      data: markerData,
      backgroundColor: '#ff6b6b',
      borderColor: '#ff6b6b',
      pointRadius: 6,
      pointStyle: 'circle',
      showLine: false
    });
  }

  chartTime = new Chart(ctx, {
    type: 'scatter',
    data: { datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { labels: { color: getCS('--text-primary'), font:{size:11} } } },
      scales: {
        x: {
          type: isLog ? 'logarithmic' : 'linear',
          title: { display:true, text:'Tijd (s)', color:getCS('--text-secondary') },
          ticks: { color:getCS('--text-secondary') },
          grid: { color:getCS('--border') }
        },
        y: {
          title: { display:true, text:'Temperatuur (°C)', color:getCS('--text-secondary') },
          ticks: { color:getCS('--text-secondary') },
          grid: { color:getCS('--border') }
        }
      }
    }
  });
}

function replotTimeChart(){
  if (!lastSim) return;
  const Ttarget = parseFloat(document.getElementById('Ttarget').value);
  renderTimeChart(lastSim, Ttarget, lastReach);
}

function renderProfileChart(sim, specificIdx){
  const ctx = document.getElementById('chartProfile').getContext('2d');
  if (chartProfile) chartProfile.destroy();

  let profilesToPlot;
  if (specificIdx !== undefined && sim.fullSnapshots && sim.fullSnapshots.length > 0){
    const snap = sim.fullSnapshots[specificIdx];
    if (sim.geom === 'cyl_fin'){
      const Nr = sim.dims.Nr;
      const midJ = Math.round((sim.dims.Nz-1)/2);
      const sliceMode = sim.dims.sliceMode;
      const Tarr = [];
      if (sliceMode === 'r_midZ'){
        for(let i=0;i<Nr;i++) Tarr.push(snap.T[i + Nr*midJ]);
        profilesToPlot = [{t:snap.t, x:linspace(0,sim.dims.R,Nr), T:Tarr}];
      } else {
        for(let j=0;j<sim.dims.Nz;j++) Tarr.push(snap.T[Nr*j]);
        profilesToPlot = [{t:snap.t, x:linspace(0,sim.dims.H,sim.dims.Nz), T:Tarr}];
      }
    } else {
      profilesToPlot = [{t:snap.t, x:sim.axisX, T:snap.T}];
    }
  } else {
    profilesToPlot = sim.profiles;
  }

  if (!profilesToPlot || profilesToPlot.length === 0){
    chartProfile = new Chart(ctx, {
      type:'scatter', data:{datasets:[]},
      options:{responsive:true, maintainAspectRatio:false,
        plugins:{title:{display:true,text:'Geen profieldata beschikbaar',color:getCS('--text-secondary')}}}
    });
    return;
  }

  const colors = chartColors(profilesToPlot.length);
  const datasets = profilesToPlot.map((p,i)=>({
    label: 't = '+fmt(p.t,1)+' s',
    data: p.x.map((x,j)=>({x, y:p.T[j]})),
    borderColor: colors[i],
    backgroundColor: colors[i]+'33',
    borderWidth: 2,
    pointRadius: 0,
    showLine: true
  }));

  const g = sim.geom;
  const xLabel = (g==='cyl_fin') ? (sim.axisLabel || 'afstand (m)') : (g==='slab' ? 'x (m)' : 'r (m)');

  chartProfile = new Chart(ctx, {
    type: 'scatter',
    data: { datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { labels: { color: getCS('--text-primary'), font:{size:11} } } },
      scales: {
        x: { title:{display:true, text:xLabel, color:getCS('--text-secondary')}, ticks:{color:getCS('--text-secondary')}, grid:{color:getCS('--border')} },
        y: { title:{display:true, text:'Temperatuur (°C)', color:getCS('--text-secondary')}, ticks:{color:getCS('--text-secondary')}, grid:{color:getCS('--border')} }
      }
    }
  });
}

/* ===== ANIMATED PROFILE SLIDER ===== */
function setupAnimSlider(sim){
  const slider = document.getElementById('profileSlider');
  const container = document.getElementById('animSlider');
  if (!sim.fullSnapshots || sim.fullSnapshots.length < 2){
    container.style.display = 'none'; return;
  }
  container.style.display = 'flex';
  slider.max = sim.fullSnapshots.length - 1;
  slider.value = 0;
  animateProfile();
}

function animateProfile(){
  if (!lastSim || !lastSim.fullSnapshots) return;
  const idx = parseInt(document.getElementById('profileSlider').value);
  const snap = lastSim.fullSnapshots[idx];
  document.getElementById('sliderLabel').textContent = 't = '+fmt(snap.t,1)+' s ('+fmt(snap.t/60,1)+' min)';
  renderProfileChart(lastSim, idx);
}

function togglePlayAnimation(){
  const btn = document.getElementById('playBtn');
  if (animInterval){
    clearInterval(animInterval);
    animInterval = null;
    btn.innerHTML = '&#9654; Play';
    return;
  }
  btn.innerHTML = '&#9724; Stop';
  const slider = document.getElementById('profileSlider');
  const max = parseInt(slider.max);
  animInterval = setInterval(()=>{
    let v = parseInt(slider.value) + 1;
    if (v > max){ v = 0; }
    slider.value = v;
    animateProfile();
  }, 80);
}

/* ===== RESULTS TABLE ===== */
function renderResults(sim, reach, Ttarget){
  const grid = document.getElementById('resultsGrid');
  const tbody = document.getElementById('resBody');
  grid.innerHTML = '';
  tbody.innerHTML = '';

  function addCard(val, label, unit){
    grid.innerHTML += '<div class="result-box"><div class="value">'+val+'</div><div class="label">'+label+'</div><div class="unit">'+unit+'</div></div>';
  }
  function addRow(k,v,u){
    tbody.innerHTML += '<tr><td>'+k+'</td><td>'+v+'</td><td>'+u+'</td></tr>';
  }

  addCard(fmt(sim.alpha_ref,8), 'α_ref', 'm²/s');
  addCard(fmt(sim.dt,6), 'Δt (used)', 's');
  if (sim.geom==='cyl_fin'){
    addCard(fmt(sim.dx,6), 'Δr', 'm');
    addCard(fmt(sim.dz,6), 'Δz', 'm');
  } else {
    addCard(fmt(sim.dx,6), 'Δx/Δr', 'm');
  }

  // Time-to-reach cards
  for(let i=0;i<sim.series.length;i++){
    const tHit = reach[i];
    const val = isFinite(tHit) ? fmt(tHit,1)+' s ('+fmt(tHit/60,1)+' min)' : 'niet gehaald';
    addCard(val, sim.series[i].name, 'time-to-reach');
  }

  addRow('Geometrie', sim.geom, '—');
  addRow('α_ref', fmt(sim.alpha_ref,10), 'm²/s');
  addRow('α_mode', document.getElementById('alphaMode').value, '—');
  addRow('Δt (used)', fmt(sim.dt,8), 's');
  addRow('T_target', fmt(Ttarget,2), '°C');
  for(let i=0;i<sim.series.length;i++){
    const tHit = reach[i];
    addRow('t_reach ('+sim.series[i].name+')', isFinite(tHit)?fmt(tHit,2):'niet gehaald', 's');
  }
  addRow('Notities', sim.notes, '');
}

/* ===== 2D HEATMAP ===== */
function setupHeatmapSlider(){
  const slider = document.getElementById('hmSlider');
  if (!lastSim || lastSim.geom !== 'cyl_fin' || !heatmapSnapshots.length){
    slider.max = 0;
    document.getElementById('hmInfo').innerHTML = '<p>Heatmap is alleen beschikbaar voor de eindige cilinder (pot/bus) geometrie. Run eerst een simulatie met die geometrie.</p>';
    return;
  }
  slider.max = heatmapSnapshots.length - 1;
  slider.value = 0;
  drawHeatmap();
}

function drawHeatmap(){
  if (!lastSim || lastSim.geom !== 'cyl_fin' || !heatmapSnapshots.length) return;
  const idx = parseInt(document.getElementById('hmSlider').value);
  const snap = heatmapSnapshots[idx];
  const Nr = snap.Nr || lastSim.dims.Nr;
  const Nz = snap.Nz || lastSim.dims.Nz;

  document.getElementById('hmSliderLabel').textContent = 't = '+fmt(snap.t,1)+' s ('+fmt(snap.t/60,1)+' min)';

  const canvas = document.getElementById('heatmapCanvas');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0,0,W,H);

  // Margins for labels
  const mL=50, mR=10, mT=30, mB=40;
  const pW = W-mL-mR, pH = H-mT-mB;

  // Find Tmin, Tmax
  let Tmin = Infinity, Tmax = -Infinity;
  for(const v of snap.T){ Tmin=Math.min(Tmin,v); Tmax=Math.max(Tmax,v); }
  if (Tmax-Tmin < 0.01) Tmax = Tmin+1;

  // Draw pixels
  const cellW = pW/Nr;
  const cellH = pH/Nz;
  for(let j=0;j<Nz;j++){
    for(let i=0;i<Nr;i++){
      const T = snap.T[i + Nr*j];
      const frac = (T-Tmin)/(Tmax-Tmin);
      ctx.fillStyle = heatColor(frac);
      ctx.fillRect(mL + i*cellW, mT + (Nz-1-j)*cellH, Math.ceil(cellW), Math.ceil(cellH));
    }
  }

  // Axis labels
  ctx.fillStyle = getCS('--text-primary') || '#e2e8f0';
  ctx.font = '12px system-ui';
  ctx.fillText('r (m)', mL+pW/2-15, H-5);
  ctx.save();
  ctx.translate(12, mT+pH/2+20);
  ctx.rotate(-Math.PI/2);
  ctx.fillText('z (m)', 0, 0);
  ctx.restore();

  // Tick labels
  ctx.font = '10px monospace';
  ctx.fillStyle = getCS('--text-secondary') || '#94a3b8';
  for(let i=0;i<=4;i++){
    const r = lastSim.dims.R * i/4;
    ctx.fillText(fmt(r,3), mL + i/4*pW - 10, H-mB+15);
  }
  for(let j=0;j<=4;j++){
    const z = lastSim.dims.H * j/4;
    ctx.fillText(fmt(z,3), 2, mT + (1-j/4)*pH + 4);
  }

  // Title
  ctx.fillStyle = getCS('--text-primary') || '#e2e8f0';
  ctx.font = '13px system-ui';
  ctx.fillText('T(r,z) bij t = '+fmt(snap.t,1)+' s', mL, 18);

  // Legend
  drawHeatmapLegend(Tmin, Tmax);

  // Info
  document.getElementById('hmInfo').innerHTML =
    '<p><strong>Tmin:</strong> '+fmt(Tmin,2)+' °C</p>'+
    '<p><strong>Tmax:</strong> '+fmt(Tmax,2)+' °C</p>'+
    '<p><strong>Nr × Nz:</strong> '+Nr+' × '+Nz+'</p>'+
    '<p><strong>R:</strong> '+fmt(lastSim.dims.R,4)+' m</p>'+
    '<p><strong>H:</strong> '+fmt(lastSim.dims.H,4)+' m</p>';
}

function heatColor(frac){
  // Blue (cold) -> Yellow -> Red (hot)
  const f = clamp(frac,0,1);
  let r,g,b;
  if (f < 0.5){
    const t = f*2;
    r = Math.round(0 + t*255);
    g = Math.round(0 + t*220);
    b = Math.round(180*(1-t));
  } else {
    const t = (f-0.5)*2;
    r = Math.round(255);
    g = Math.round(220*(1-t));
    b = 0;
  }
  return 'rgb('+r+','+g+','+b+')';
}

function drawHeatmapLegend(Tmin, Tmax){
  const canvas = document.getElementById('heatmapLegend');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0,0,W,H);
  const barW = 20, mT = 30, mB = 40;
  const barH = H - mT - mB;
  for(let y=0;y<barH;y++){
    const frac = 1 - y/barH;
    ctx.fillStyle = heatColor(frac);
    ctx.fillRect(0, mT+y, barW, 1);
  }
  ctx.fillStyle = getCS('--text-secondary') || '#94a3b8';
  ctx.font = '10px monospace';
  for(let i=0;i<=4;i++){
    const T = Tmin + (Tmax-Tmin)*i/4;
    const y = mT + (1-i/4)*barH;
    ctx.fillText(fmt(T,1), barW+3, y+4);
  }
  ctx.fillText('°C', barW+3, mT-5);
}

/* ===== Bi/Fo ANALYSIS ===== */
function renderBiFoAnalysis(sim, Ttarget){
  const grid = document.getElementById('bifoResults');
  const regimeDiv = document.getElementById('bifoRegime');
  grid.innerHTML = '';

  const k = parseFloat(document.getElementById('k').value);
  const a0 = sim.alpha_ref;
  const tEnd = parseFloat(document.getElementById('tEnd').value);

  let Lc;
  if (sim.geom==='slab') Lc = sim.dims.L/2;
  else Lc = sim.dims.R || sim.dims.R;

  const Fo = a0 * tEnd / (Lc*Lc);

  let Bi = NaN;
  const bcType = document.getElementById('bcType').value;
  if (bcType === 'conv'){
    const g = sim.geom;
    if (g==='cyl_fin'){
      const hs = [parseFloat(document.getElementById('h_side').value),
                   parseFloat(document.getElementById('h_top').value),
                   parseFloat(document.getElementById('h_bottom').value)];
      Bi = hs.reduce((a,b)=>a+b,0)/3 * Lc / k;
    } else {
      Bi = parseFloat(document.getElementById('h_global').value) * Lc / k;
    }
  }

  function addCard(val, label, unit){
    grid.innerHTML += '<div class="result-box"><div class="value">'+val+'</div><div class="label">'+label+'</div><div class="unit">'+unit+'</div></div>';
  }

  addCard(fmt(Lc,6), 'Lc (karakteristiek)', 'm');
  addCard(fmt(Fo,4), 'Fo (bij t_end)', '—');
  addCard(isFinite(Bi)?fmt(Bi,4):'N/A (Dirichlet)', 'Bi', '—');
  addCard(fmt(a0,8), 'α_ref', 'm²/s');

  if (isFinite(Bi)){
    regimeDiv.style.display = 'block';
    if (Bi < 0.1){
      regimeDiv.className = 'status-success';
      regimeDiv.innerHTML = '<strong>Regime: Lumped Capacitance (Bi = '+fmt(Bi,4)+' &lt; 0.1)</strong><br>Interne weerstand verwaarloosbaar. Het object warmt/koelt nagenoeg uniform op. Een eenvoudig exponentieel model volstaat.';
    } else if (Bi <= 10){
      regimeDiv.className = 'status-info';
      regimeDiv.innerHTML = '<strong>Regime: Intermediair (0.1 ≤ Bi = '+fmt(Bi,4)+' ≤ 10)</strong><br>Zowel interne geleiding als externe convectie zijn significant. De Heisler-benadering of numerieke methode is nodig.';
    } else {
      regimeDiv.className = 'status-warn';
      regimeDiv.innerHTML = '<strong>Regime: Oppervlakteweerstand Dominant (Bi = '+fmt(Bi,4)+' &gt; 10)</strong><br>Het oppervlak bereikt snel T∞. Interne geleiding is de limiterende factor. Vergelijkbaar met Dirichlet BC.';
    }
  } else {
    regimeDiv.style.display = 'block';
    regimeDiv.className = 'status-info';
    regimeDiv.innerHTML = '<strong>Dirichlet randvoorwaarde</strong> — Bi is oneindig (vaste wandtemperatuur). Interne geleiding is de enige weerstand.';
  }

  // Heisler comparison (only for slab and cyl_inf with convective BC, Fo > 0.2)
  renderHeislerComparison(sim, Ttarget, Bi, Fo, Lc, a0);
}

function renderHeislerComparison(sim, Ttarget, Bi, Fo, Lc, a0){
  const ctx = document.getElementById('chartHeisler').getContext('2d');
  if (chartHeisler) chartHeisler.destroy();

  if (sim.geom === 'cyl_fin' || !isFinite(Bi)){
    chartHeisler = new Chart(ctx, {
      type:'scatter', data:{datasets:[]},
      options:{responsive:true, maintainAspectRatio:false,
        plugins:{title:{display:true, text:'Heisler-vergelijking: alleen voor plaat/cilinder∞ met convectie BC', color:getCS('--text-secondary')}}}
    });
    return;
  }

  // Find first eigenvalue zeta1 from Bi
  const zeta1 = findFirstEigenvalue(sim.geom, Bi);
  if (!isFinite(zeta1)){
    chartHeisler = new Chart(ctx, {
      type:'scatter', data:{datasets:[]},
      options:{responsive:true, maintainAspectRatio:false,
        plugins:{title:{display:true, text:'Kon eigenwaarde niet vinden', color:getCS('--text-secondary')}}}
    });
    return;
  }

  // C1 for slab: C1 = 4*sin(zeta1)/(2*zeta1 + sin(2*zeta1))
  // C1 for cylinder: C1 = 2/zeta1 * J1(zeta1) / (J0(zeta1)^2 + J1(zeta1)^2)
  // Simplified: use the center theta* = C1 * exp(-zeta1^2 * Fo)
  let C1;
  if (sim.geom === 'slab'){
    C1 = 4*Math.sin(zeta1) / (2*zeta1 + Math.sin(2*zeta1));
  } else {
    const j0 = besselJ0(zeta1);
    const j1 = besselJ1(zeta1);
    C1 = 2*j1/(zeta1*(j0*j0 + j1*j1));
  }

  const T0 = parseFloat(document.getElementById('T0').value);
  const Tinf = parseFloat(document.getElementById('Tinf').value);

  // Analytical Heisler at center
  const tAnalytical = [];
  const TAnalytical = [];
  const tEnd = parseFloat(document.getElementById('tEnd').value);
  for(let i=0;i<=200;i++){
    const t = tEnd * i/200;
    const fo = a0*t/(Lc*Lc);
    const thetaStar = C1 * Math.exp(-zeta1*zeta1*fo);
    const T = Tinf + thetaStar*(T0 - Tinf);
    tAnalytical.push(t);
    TAnalytical.push(T);
  }

  // FD center data (first TC or center)
  const fdT = sim.series[0].ys;
  const fdTime = sim.tLog;

  const datasets = [
    {
      label: 'FD Simulatie ('+sim.series[0].name+')',
      data: fdTime.map((t,i)=>({x:t, y:fdT[i]})),
      borderColor: '#e67e22',
      borderWidth: 2,
      pointRadius: 0,
      showLine: true
    },
    {
      label: 'Heisler 1e-term (ζ₁='+fmt(zeta1,4)+', C₁='+fmt(C1,4)+')',
      data: tAnalytical.map((t,i)=>({x:t, y:TAnalytical[i]})),
      borderColor: '#3498db',
      borderWidth: 2,
      borderDash: [6,3],
      pointRadius: 0,
      showLine: true
    }
  ];

  chartHeisler = new Chart(ctx, {
    type: 'scatter',
    data: { datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { labels: { color: getCS('--text-primary'), font:{size:11} } } },
      scales: {
        x: { title:{display:true, text:'Tijd (s)', color:getCS('--text-secondary')}, ticks:{color:getCS('--text-secondary')}, grid:{color:getCS('--border')} },
        y: { title:{display:true, text:'Temperatuur (°C)', color:getCS('--text-secondary')}, ticks:{color:getCS('--text-secondary')}, grid:{color:getCS('--border')} }
      }
    }
  });
}

/* ===== EIGENVALUE FINDER ===== */
function findFirstEigenvalue(geom, Bi){
  // For slab: zeta*tan(zeta) = Bi => find first root in (0, pi/2)
  // For cyl_inf: zeta*J1(zeta)/J0(zeta) = Bi => find first root in (0, ~2.4048)
  if (geom === 'slab'){
    // zeta*tan(zeta) = Bi, search in (0, pi/2 - eps)
    const f = z => z*Math.tan(z) - Bi;
    return bisect(f, 0.001, Math.PI/2 - 0.001, 1e-8);
  } else {
    // zeta*J1(zeta)/J0(zeta) = Bi
    const f = z => {
      const j0 = besselJ0(z);
      if (Math.abs(j0) < 1e-15) return 1e10;
      return z*besselJ1(z)/j0 - Bi;
    };
    return bisect(f, 0.001, 2.4, 1e-8);
  }
}

function bisect(f, a, b, tol){
  let fa = f(a), fb = f(b);
  if (fa*fb > 0) return NaN;
  for(let i=0;i<100;i++){
    const c = (a+b)/2;
    const fc = f(c);
    if (Math.abs(fc) < tol || (b-a)/2 < tol) return c;
    if (fa*fc < 0){ b=c; fb=fc; }
    else { a=c; fa=fc; }
  }
  return (a+b)/2;
}

function besselJ0(x){
  // Polynomial approximation for J0(x), |x| <= 3
  if (Math.abs(x) <= 3){
    const t = (x/3)*(x/3);
    return 1 - 2.2499997*t + 1.2656208*t*t - 0.3163866*t*t*t + 0.0444479*t*t*t*t - 0.0039444*t*t*t*t*t + 0.0002100*t*t*t*t*t*t;
  }
  const ax = Math.abs(x);
  const z = 3/ax;
  const t = z*z;
  const p = 0.79788456 - 0.00000077*t - 0.00552740*t*t - 0.00009512*t*t*t + 0.00137237*t*t*t*t - 0.00072805*t*t*t*t*t + 0.00014476*t*t*t*t*t*t;
  const q = -0.04166397 - 0.00003954*t + 0.00262573*t*t - 0.00054125*t*t*t - 0.00029333*t*t*t*t + 0.00013558*t*t*t*t*t;
  return Math.sqrt(2/(Math.PI*ax)) * (p*Math.cos(ax - Math.PI/4) - z*q*Math.sin(ax - Math.PI/4));
}

function besselJ1(x){
  if (Math.abs(x) <= 3){
    const t = (x/3)*(x/3);
    return x*(0.5 - 0.56249985*t + 0.21093573*t*t - 0.03954289*t*t*t + 0.00443319*t*t*t*t - 0.00031761*t*t*t*t*t + 0.00001109*t*t*t*t*t*t);
  }
  const ax = Math.abs(x);
  const z = 3/ax;
  const t = z*z;
  const p = 0.79788456 + 0.00000156*t + 0.01659667*t*t + 0.00017105*t*t*t - 0.00249511*t*t*t*t + 0.00113653*t*t*t*t*t - 0.00020033*t*t*t*t*t*t;
  const q = 0.12499612 + 0.00005650*t - 0.00637879*t*t + 0.00074348*t*t*t + 0.00079824*t*t*t*t - 0.00029166*t*t*t*t*t;
  const s = Math.sign(x);
  return s * Math.sqrt(2/(Math.PI*ax)) * (p*Math.cos(ax - 3*Math.PI/4) - z*q*Math.sin(ax - 3*Math.PI/4));
}

/* ===== MONTE CARLO (Optimized: analytical Heisler for slab/cyl_inf, reduced FD for cyl_fin) ===== */
function mcAnalyticalTimeToReach(geom, Lc, alphaVal, Bi, T0, Tinf, Ttarget){
  /* Use Heisler 1st-term: theta* = C1*exp(-zeta1^2*Fo)
     Solve for t when T = Ttarget => Fo = -ln(theta*_target/C1)/zeta1^2 => t = Fo*Lc^2/alpha */
  const thetaTarget = (Ttarget - Tinf)/(T0 - Tinf);
  if (thetaTarget <= 0 || thetaTarget >= 1) return NaN;

  let zeta1, C1;
  if (!isFinite(Bi) || Bi > 200){
    // Dirichlet-like: zeta1 = pi/2 (slab) or 2.4048 (cyl)
    if (geom==='slab'){ zeta1=Math.PI/2; C1=4/Math.PI; }
    else { zeta1=2.4048; C1=2*besselJ1(zeta1)/(zeta1*(besselJ0(zeta1)**2+besselJ1(zeta1)**2)); }
  } else {
    zeta1 = findFirstEigenvalue(geom, Bi);
    if (!isFinite(zeta1)) return NaN;
    if (geom==='slab'){
      C1 = 4*Math.sin(zeta1)/(2*zeta1+Math.sin(2*zeta1));
    } else {
      const j0=besselJ0(zeta1), j1=besselJ1(zeta1);
      C1 = 2*j1/(zeta1*(j0*j0+j1*j1));
    }
  }
  if (C1<=0 || !isFinite(C1)) return NaN;
  const ratio = thetaTarget/C1;
  if (ratio<=0 || ratio>=1) return NaN;
  const Fo = -Math.log(ratio)/(zeta1*zeta1);
  return Fo*Lc*Lc/alphaVal;
}

function mcAnalyticalCurve(geom, Lc, alphaVal, Bi, T0, Tinf, tEnd, nPts){
  let zeta1, C1;
  if (!isFinite(Bi) || Bi > 200){
    if (geom==='slab'){ zeta1=Math.PI/2; C1=4/Math.PI; }
    else { zeta1=2.4048; C1=2*besselJ1(zeta1)/(zeta1*(besselJ0(zeta1)**2+besselJ1(zeta1)**2)); }
  } else {
    zeta1 = findFirstEigenvalue(geom, Bi);
    if (!isFinite(zeta1)) return null;
    if (geom==='slab') C1 = 4*Math.sin(zeta1)/(2*zeta1+Math.sin(2*zeta1));
    else { const j0=besselJ0(zeta1),j1=besselJ1(zeta1); C1=2*j1/(zeta1*(j0*j0+j1*j1)); }
  }
  if (!isFinite(C1)) return null;
  const tLog=[], ys=[];
  for(let i=0;i<=nPts;i++){
    const t=tEnd*i/nPts;
    const Fo=alphaVal*t/(Lc*Lc);
    const T=Tinf+C1*Math.exp(-zeta1*zeta1*Fo)*(T0-Tinf);
    tLog.push(t); ys.push(T);
  }
  return {tLog, ys};
}

function runMonteCarlo(){
  if (!lastSim){ document.getElementById('mcStatus').textContent='Run eerst een simulatie.'; return; }

  const N = parseInt(document.getElementById('mc_N').value);
  const h_pct = parseFloat(document.getElementById('mc_h_pct').value)/100;
  const k_pct = parseFloat(document.getElementById('mc_k_pct').value)/100;
  const rhocp_pct = parseFloat(document.getElementById('mc_rhocp_pct').value)/100;
  const tcIdxMC = parseInt(document.getElementById('mc_tcIdx').value);
  const Ttarget = parseFloat(document.getElementById('Ttarget').value);

  const pb = document.getElementById('mcProgressBar');
  const pf = document.getElementById('mcProgressFill');
  pb.style.display = 'block';
  pf.style.width = '0%';
  document.getElementById('mcStatus').textContent = 'Monte Carlo bezig...';

  const baseK = parseFloat(document.getElementById('k').value);
  const baseRho = parseFloat(document.getElementById('rho').value);
  const baseCp = parseFloat(document.getElementById('cp').value);
  const baseH = parseFloat(document.getElementById('h_global').value);
  const geom = document.getElementById('geom').value;
  const T0 = parseFloat(document.getElementById('T0').value);
  const tEnd = parseFloat(document.getElementById('tEnd').value);
  const isDirichlet = bcIsDirichlet();
  const Tinf = isDirichlet ? parseFloat(document.getElementById('Ts').value) : parseFloat(document.getElementById('Tinf').value);

  let Lc;
  if (geom==='slab') Lc = parseFloat(document.getElementById('L').value)/2;
  else Lc = parseFloat(document.getElementById('R').value);

  // For slab/cyl_inf: use fast analytical Heisler
  // For cyl_fin: use reduced FD (very small grid, early termination)
  const useAnalytical = (geom==='slab' || geom==='cyl_inf');

  const reachTimes = [];
  const allCurves = [];
  let batchIdx = 0;
  const batchSize = useAnalytical ? 200 : 10;
  const curvePts = 150;

  // For FD fallback (cyl_fin)
  const baseParams = {
    L: parseFloat(document.getElementById('L').value),
    R: parseFloat(document.getElementById('R').value),
    H: parseFloat(document.getElementById('H').value||'0.1'),
    Nx: 21, Nz: 15,
    dt: parseFloat(document.getElementById('dt').value),
    tEnd: tEnd,
    plotEvery: 50,
    T0: T0,
    tc: parseList(document.getElementById('tcPos').value),
    profileTimes: [],
    sliceMode: document.getElementById('sliceMode').value||'r_midZ'
  };

  function runBatch(){
    const thisBatch = Math.min(batchSize, N - batchIdx);
    for(let b=0;b<thisBatch;b++){
      const kVar = baseK * (1 + (Math.random()*2-1)*k_pct);
      const rhoCpVar = (baseRho*baseCp) * (1 + (Math.random()*2-1)*rhocp_pct);
      const hVar = baseH * (1 + (Math.random()*2-1)*h_pct);
      const alphaVar = kVar / rhoCpVar;
      const BiVar = isDirichlet ? Infinity : (hVar * Lc / kVar);

      if (useAnalytical){
        const tReach = mcAnalyticalTimeToReach(geom, Lc, alphaVar, BiVar, T0, Tinf, Ttarget);
        if (isFinite(tReach) && tReach > 0 && tReach <= tEnd*2) reachTimes.push(tReach);
        const curve = mcAnalyticalCurve(geom, Lc, alphaVar, BiVar, T0, Tinf, tEnd, curvePts);
        if (curve) allCurves.push(curve);
      } else {
        // FD for cyl_fin at reduced resolution
        const bc = isDirichlet
          ? {type:'dirichlet', Ts:Tinf, k:kVar}
          : {type:'conv_multi', Tinf, k:kVar, h_global:hVar, h_side:hVar, h_top:hVar, h_bottom:hVar};
        const p = Object.assign({}, baseParams, {
          bc, alpha_ref: alphaVar, alphaFn: ()=>alphaVar
        });
        try {
          const sim = simulateCylFin(p);
          const reach = computeTimeToReach(sim.tLog, sim.series, Ttarget);
          const idx = Math.min(tcIdxMC, reach.length-1);
          if (isFinite(reach[idx])) reachTimes.push(reach[idx]);
          if (sim.series.length > idx) allCurves.push({tLog:sim.tLog, ys:sim.series[idx].ys});
        } catch(e){}
      }
    }
    batchIdx += thisBatch;
    pf.style.width = Math.round(batchIdx/N*100)+'%';

    if (batchIdx < N){
      setTimeout(runBatch, 2);
    } else {
      pb.style.display = 'none';
      renderMCResults(reachTimes, allCurves, Ttarget);
      document.getElementById('mcStatus').textContent = 'Klaar — '+N+' simulaties, '+reachTimes.length+' geldige resultaten.';
    }
  }
  setTimeout(runBatch, 10);
}

function renderMCResults(reachTimes, allCurves, Ttarget){
  const grid = document.getElementById('mcResults');
  grid.innerHTML = '';

  if (reachTimes.length === 0){
    grid.innerHTML = '<div class="status-warn">Geen geldige time-to-reach resultaten.</div>';
    return;
  }

  reachTimes.sort((a,b)=>a-b);
  const mean = reachTimes.reduce((a,b)=>a+b,0)/reachTimes.length;
  const std = Math.sqrt(reachTimes.reduce((a,b)=>a+(b-mean)*(b-mean),0)/reachTimes.length);
  const p5 = reachTimes[Math.floor(reachTimes.length*0.05)];
  const p50 = reachTimes[Math.floor(reachTimes.length*0.50)];
  const p95 = reachTimes[Math.floor(reachTimes.length*0.95)];

  function addCard(val,label,unit){
    grid.innerHTML += '<div class="result-box"><div class="value">'+val+'</div><div class="label">'+label+'</div><div class="unit">'+unit+'</div></div>';
  }
  addCard(fmt(mean,1), 'Gemiddelde', 's');
  addCard(fmt(std,1), 'Std. Dev.', 's');
  addCard(fmt(p5,1), 'P5', 's');
  addCard(fmt(p50,1), 'P50 (mediaan)', 's');
  addCard(fmt(p95,1), 'P95', 's');

  // Histogram
  renderMCHistogram(reachTimes, mean, p5, p95);
  // Bandwidth
  renderMCBandwidth(allCurves, Ttarget);
}

function renderMCHistogram(data, mean, p5, p95){
  const ctx = document.getElementById('chartMC').getContext('2d');
  if (chartMC) chartMC.destroy();

  const nBins = 30;
  const min = data[0], max = data[data.length-1];
  const binW = (max-min)/nBins;
  const bins = new Array(nBins).fill(0);
  const labels = [];
  for(let i=0;i<nBins;i++){
    const lo = min + i*binW;
    labels.push(fmt(lo,0));
    for(const v of data){
      if (v >= lo && v < lo+binW) bins[i]++;
    }
  }

  chartMC = new Chart(ctx, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label: 'Frequentie',
        data: bins,
        backgroundColor: '#e67e22aa',
        borderColor: '#e67e22',
        borderWidth: 1
      }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: getCS('--text-primary') } },
        title: { display:true, text:'Histogram Time-to-Reach (P5='+fmt(p5,0)+'s, P95='+fmt(p95,0)+'s)', color:getCS('--text-primary') }
      },
      scales: {
        x: { title:{display:true, text:'Time-to-reach (s)', color:getCS('--text-secondary')}, ticks:{color:getCS('--text-secondary'), maxTicksLimit:10}, grid:{color:getCS('--border')} },
        y: { title:{display:true, text:'Frequentie', color:getCS('--text-secondary')}, ticks:{color:getCS('--text-secondary')}, grid:{color:getCS('--border')} }
      }
    }
  });
}

function renderMCBandwidth(allCurves, Ttarget){
  const ctx = document.getElementById('chartMCBand').getContext('2d');
  if (chartMCBand) chartMCBand.destroy();

  if (!allCurves.length){
    chartMCBand = new Chart(ctx, {type:'scatter',data:{datasets:[]},options:{responsive:true,maintainAspectRatio:false}});
    return;
  }

  // Resample all curves to common time grid
  const ref = allCurves[0];
  const nPts = Math.min(ref.tLog.length, 200);
  const tGrid = [];
  const step = Math.max(1, Math.floor(ref.tLog.length / nPts));
  for(let i=0;i<ref.tLog.length;i+=step) tGrid.push(ref.tLog[i]);

  const p5 = [], p50 = [], p95 = [];
  for(let ti=0;ti<tGrid.length;ti++){
    const vals = [];
    for(const c of allCurves){
      const idx = Math.min(ti*step, c.ys.length-1);
      vals.push(c.ys[idx]);
    }
    vals.sort((a,b)=>a-b);
    p5.push(vals[Math.floor(vals.length*0.05)]);
    p50.push(vals[Math.floor(vals.length*0.50)]);
    p95.push(vals[Math.floor(vals.length*0.95)]);
  }

  chartMCBand = new Chart(ctx, {
    type: 'scatter',
    data: {
      datasets: [
        { label:'P95', data:tGrid.map((t,i)=>({x:t,y:p95[i]})), borderColor:'#e74c3c88', borderWidth:1, pointRadius:0, showLine:true, fill:false },
        { label:'P50 (mediaan)', data:tGrid.map((t,i)=>({x:t,y:p50[i]})), borderColor:'#e67e22', borderWidth:2, pointRadius:0, showLine:true, fill:false },
        { label:'P5', data:tGrid.map((t,i)=>({x:t,y:p5[i]})), borderColor:'#3498db88', borderWidth:1, pointRadius:0, showLine:true, fill:false },
        { label:'T_target', data:[{x:tGrid[0],y:Ttarget},{x:tGrid[tGrid.length-1],y:Ttarget}], borderColor:'#ffcc66', borderWidth:2, borderDash:[8,4], pointRadius:0, showLine:true }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { labels: { color: getCS('--text-primary'), font:{size:11} } } },
      scales: {
        x: { title:{display:true, text:'Tijd (s)', color:getCS('--text-secondary')}, ticks:{color:getCS('--text-secondary')}, grid:{color:getCS('--border')} },
        y: { title:{display:true, text:'Temperatuur (°C)', color:getCS('--text-secondary')}, ticks:{color:getCS('--text-secondary')}, grid:{color:getCS('--border')} }
      }
    }
  });
}

/* ===== PRESETS ===== */
function loadPreset(name){
  document.querySelectorAll('.preset-btn').forEach(b=>b.classList.remove('active'));
  event.target.classList.add('active');

  const presets = {
    retort: {
      geom:'cyl_fin', R:0.035, H:0.11, L:0.02, k:0.55, rho:1050, cp:3800,
      T0:20, Ttarget:70, bcType:'conv', Tinf:121, h_global:600,
      h_side:800, h_top:500, h_bottom:500,
      tcPos:'0, 0.005, 0.01, 0.02, 0.035', sliceMode:'r_midZ',
      profileTimes:'60, 180, 600, 1200, 1800, 2400',
      tEnd:3600, dt:1.0, Nx:31, Nz:31, plotEvery:2
    },
    pasteur_slab: {
      geom:'slab', L:0.015, k:0.45, rho:1020, cp:3900,
      T0:5, Ttarget:72, bcType:'conv', Tinf:85, h_global:500,
      tcPos:'0.001, 0.003, 0.005, 0.0075',
      profileTimes:'10, 30, 60, 120, 300',
      tEnd:600, dt:0.01, Nx:51, plotEvery:5
    },
    cooling_cyl: {
      geom:'cyl_inf', R:0.04, k:0.50, rho:1060, cp:3700,
      T0:90, Ttarget:10, bcType:'conv', Tinf:2, h_global:150,
      tcPos:'0, 0.01, 0.02, 0.03, 0.04',
      profileTimes:'60, 300, 600, 1800, 3600',
      tEnd:7200, dt:0.05, Nx:61, plotEvery:10
    },
    steril_blik: {
      geom:'cyl_fin', R:0.04, H:0.12, k:0.52, rho:1040, cp:3850,
      T0:25, Ttarget:115, bcType:'dirichlet', Ts:121,
      tcPos:'0, 0.005, 0.01, 0.02, 0.03, 0.04',
      profileTimes:'60, 300, 600, 1200, 1800, 3600',
      tEnd:7200, dt:1.0, Nx:31, Nz:31, plotEvery:2,
      sliceMode:'r_midZ'
    }
  };

  const p = presets[name];
  if (!p) return;

  document.getElementById('geom').value = p.geom;
  updateGeomUI();
  if (p.L) document.getElementById('L').value = p.L;
  if (p.R) document.getElementById('R').value = p.R;
  if (p.H) document.getElementById('H').value = p.H;
  document.getElementById('k').value = p.k;
  document.getElementById('rho').value = p.rho;
  document.getElementById('cp').value = p.cp;
  document.getElementById('alpha').value = '';
  document.getElementById('alphaMode').value = 'const';
  document.getElementById('Tref').value = 20;
  document.getElementById('beta').value = 0;
  document.getElementById('T0').value = p.T0;
  document.getElementById('Ttarget').value = p.Ttarget;
  document.getElementById('bcType').value = p.bcType;
  updateBCUI();
  if (p.Ts) document.getElementById('Ts').value = p.Ts;
  if (p.Tinf) document.getElementById('Tinf').value = p.Tinf;
  if (p.h_global) document.getElementById('h_global').value = p.h_global;
  if (p.h_side) document.getElementById('h_side').value = p.h_side;
  if (p.h_top) document.getElementById('h_top').value = p.h_top;
  if (p.h_bottom) document.getElementById('h_bottom').value = p.h_bottom;
  document.getElementById('tcPos').value = p.tcPos;
  document.getElementById('profileTimes').value = p.profileTimes;
  document.getElementById('tEnd').value = p.tEnd;
  document.getElementById('dt').value = p.dt;
  document.getElementById('Nx').value = p.Nx;
  if (p.Nz) document.getElementById('Nz').value = p.Nz;
  document.getElementById('plotEvery').value = p.plotEvery;
  if (p.sliceMode) document.getElementById('sliceMode').value = p.sliceMode;

  document.getElementById('statusMsg').textContent = 'Preset "'+name+'" geladen — klik Run.';
}

/* ===== SCENARIOS ===== */
function getScenarios(){ return JSON.parse(localStorage.getItem('hp_scenarios')||'[]'); }
function saveScenarios(s){ localStorage.setItem('hp_scenarios', JSON.stringify(s)); }

function saveScenario(){
  const title = document.getElementById('scenTitle').value.trim() || 'Naamloos';
  const fields = ['geom','L','R','H','k','rho','cp','alpha','alphaMode','Tref','beta','T0','Ttarget','bcType','Ts','Tinf','h_global','h_side','h_top','h_bottom','tcPos','profileTimes','tEnd','dt','Nx','Nz','plotEvery','sliceMode'];
  const data = {};
  fields.forEach(f=>{
    const el = document.getElementById(f);
    if (el) data[f] = el.value;
  });
  const scenarios = getScenarios();
  scenarios.push({title, date: new Date().toLocaleString('nl-NL'), geom:data.geom, data});
  saveScenarios(scenarios);
  renderScenarioTable();
}

function loadScenario(idx){
  const scenarios = getScenarios();
  const s = scenarios[idx];
  if (!s) return;
  Object.keys(s.data).forEach(f=>{
    const el = document.getElementById(f);
    if (el) el.value = s.data[f];
  });
  updateGeomUI();
  updateBCUI();
  document.getElementById('statusMsg').textContent = 'Scenario "'+s.title+'" geladen.';
}

function deleteScenario(idx){
  const scenarios = getScenarios();
  scenarios.splice(idx,1);
  saveScenarios(scenarios);
  renderScenarioTable();
}

function clearScenarios(){
  localStorage.removeItem('hp_scenarios');
  renderScenarioTable();
}

function renderScenarioTable(){
  const tbody = document.getElementById('scenBody');
  const scenarios = getScenarios();
  tbody.innerHTML = '';
  if (scenarios.length === 0){
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);">Geen opgeslagen scenario\'s</td></tr>';
    return;
  }
  scenarios.forEach((s,i)=>{
    tbody.innerHTML += '<tr><td>'+s.title+'</td><td>'+s.date+'</td><td>'+s.geom+'</td><td><button class="btn-sm" onclick="loadScenario('+i+')">Laden</button> <button class="btn-sm" onclick="deleteScenario('+i+')">Wis</button></td></tr>';
  });
}

/* ===== CSV EXPORT ===== */
function exportCSV(){
  if (!lastSim){ alert('Run eerst een simulatie.'); return; }
  const unit = document.getElementById('csvTimeUnit').value;
  const divisor = (unit === 'min') ? 60 : 1;
  const timeLabel = (unit === 'min') ? 't_min' : 't_s';

  let header = [timeLabel].concat(lastSim.series.map(s=>s.name.replace(/,/g,';')));
  let lines = [header.join(',')];
  for(let i=0;i<lastSim.tLog.length;i++){
    const row = [(lastSim.tLog[i]/divisor).toFixed(4)];
    for(const s of lastSim.series) row.push(s.ys[i].toFixed(4));
    lines.push(row.join(','));
  }
  const blob = new Blob([lines.join('\n')], {type:'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'hittepenetratie_'+lastSim.geom+'_'+timeLabel+'.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ===== PRINT RAPPORT ===== */
function printRapport(){
  if (!lastSim){ alert('Run eerst een simulatie.'); return; }
  const w = window.open('','_blank','width=900,height=700');
  if (!w) { alert('Pop-up geblokkeerd. Sta pop-ups toe.'); return; }
  let html = '<html><head><title>Hittepenetratie Rapport</title>';
  html += '<style>body{font-family:system-ui;padding:2rem;color:#222;}table{border-collapse:collapse;width:100%;margin:1rem 0;}th,td{border:1px solid #ccc;padding:6px 10px;text-align:left;font-size:13px;}th{background:#f0f0f0;}.section{margin:1.5rem 0;}</style>';
  html += '</head><body>';
  html += '<h1>Hittepenetratie Calculator — Rapport</h1>';
  html += '<p>Gegenereerd: '+new Date().toLocaleString('nl-NL')+'</p>';
  html += '<div class="section"><h2>Simulatie-instellingen</h2>';
  html += '<table><tr><th>Parameter</th><th>Waarde</th></tr>';
  html += '<tr><td>Geometrie</td><td>'+lastSim.geom+'</td></tr>';
  html += '<tr><td>α_ref</td><td>'+fmt(lastSim.alpha_ref,10)+' m²/s</td></tr>';
  html += '<tr><td>Δt (used)</td><td>'+fmt(lastSim.dt,8)+' s</td></tr>';
  html += '<tr><td>Notities</td><td>'+lastSim.notes+'</td></tr>';
  html += '</table></div>';

  html += '<div class="section"><h2>Time-to-Reach</h2><table><tr><th>Thermocouple</th><th>Tijd (s)</th><th>Tijd (min)</th></tr>';
  for(let i=0;i<lastSim.series.length;i++){
    const tHit = lastReach[i];
    html += '<tr><td>'+lastSim.series[i].name+'</td><td>'+(isFinite(tHit)?fmt(tHit,2):'—')+'</td><td>'+(isFinite(tHit)?fmt(tHit/60,2):'—')+'</td></tr>';
  }
  html += '</table></div>';
  html += '<script>window.print();<\/script></body></html>';
  w.document.write(html);
  w.document.close();
}

/* ===== INIT ===== */
updateGeomUI();
updateBCUI();
renderScenarioTable();

// Dashboard button visibility
(function(){
  const btn = document.getElementById('dashBtn');
  if (btn){
    try {
      const loc = window.location.pathname;
      if (loc.includes('processing-suite') || loc === '/' || document.referrer.includes('index.html')){
        btn.style.display = 'flex';
      }
    } catch(e){}
  }
})();
