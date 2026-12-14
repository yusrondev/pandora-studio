/* =========================================================
   FOREST STUDIO UI — panel Inspector untuk semua bagian hutan.
   Skema di bawah: tiap kontrol menunjuk satu parameter mesin (path).
   rb = true  → mengubah bentuk/penempatan → dunia dibangun ulang (otomatis, sesudah slider dilepas sejenak)
   rb = false → langsung terlihat (uniform shader).
   ========================================================= */
(function () {
'use strict';
const $ = id => document.getElementById(id);
const API = 'api/forest.php';
const STORE = 'pandora.forest.params';
const STORE_UI = 'pandora.forest.ui';

const S = (k,l,min,max,step,o={}) => Object.assign({k,l,t:'range',min,max,step},o);
const C = (k,l,o={}) => Object.assign({k,l,t:'check'},o);
const K = (k,l,o={}) => Object.assign({k,l,t:'color'},o);
const G = l => ({t:'group',l});

const MOODS = {
  'Siang hangat': {},
  'Siang cerah': { sunEl: 0.95, sunInt: 3.8, fog: 0.008, saturation: 1.15, skyZen: '#9cc4f0', skyHor: '#cfd8c0', warmth: 0.6 },
  'Pagi berkabut': { sunEl: 0.25, sunAz: -0.9, fog: 0.032, fogCol: '#a7b2a0', exposure: 1.1, saturation: 0.9, warmth: 0.4, skyHor: '#d7dccf', skyZen: '#b8c8d8', ambient: 0.65 },
  'Senja keemasan': { sunEl: 0.16, sunAz: 0.9, sunCol: '#ffb36b', sunInt: 3.6, skyHor: '#e8b67a', skyZen: '#7d93c4', fogCol: '#9c7d55', fog: 0.016, warmth: 1.6, exposure: 1.05, hemiSky: '#d8b48e' },
  'Mendung': { sunInt: 0.9, ambient: 0.95, sunCol: '#e6eaf0', skyHor: '#a9b0ad', skyZen: '#9aa6b4', fogCol: '#7f877d', fog: 0.02, warmth: -0.3, saturation: 0.85, vignette: 0.6 }
};

const SECTIONS = [
  { id:'preset', t:'Preset & Seed', custom:'preset' },
  { id:'tone', t:'Tone & Cahaya', path:'tone', hint:'Matahari, langit, kabut, dan color grading. Semua langsung terlihat.', c:[
    { t:'moods' },
    G('Matahari'),
    S('tone.sunAz','Arah matahari',-3.14,3.14,0.01,{tip:'Putar matahari mengelilingi hutan'}),
    S('tone.sunEl','Tinggi matahari',0.05,1.4,0.01,{tip:'Rendah = sore/pagi, bayangan panjang'}),
    S('tone.sunInt','Kekuatan matahari',0,8,0.05),
    K('tone.sunCol','Warna matahari'),
    G('Langit & cahaya sekitar'),
    K('tone.skyZen','Langit atas'), K('tone.skyHor','Langit horizon'),
    S('tone.ambient','Cahaya sekitar',0,2,0.01,{tip:'Cahaya dari langit di area teduh'}),
    K('tone.hemiSky','Ambient dari langit'), K('tone.hemiGround','Pantulan tanah'),
    G('Kabut'),
    K('tone.fogCol','Warna kabut'), S('tone.fog','Kepekatan kabut',0,0.06,0.001),
    G('Color grading'),
    S('tone.exposure','Exposure',0.3,2.5,0.01),
    C('tone.grade','Color grading aktif'),
    S('tone.warmth','Kehangatan',-1,2,0.01,{tip:'Negatif = dingin/biru, positif = hangat/keemasan'}),
    S('tone.saturation','Saturasi',0,2,0.01), S('tone.contrast','Kontras (kurva S)',0,1,0.01),
    S('tone.vignette','Vignette',0,2,0.01), S('tone.grain','Grain film',0,4,0.05)
  ]},
  { id:'fx', t:'Efek Layar', path:'fx', c:[
    C('fx.ao','SSAO (bayangan celah)'), S('fx.aoRadius','Radius SSAO',0.2,3,0.05), S('fx.aoInt','Kekuatan SSAO',0,4,0.05),
    C('fx.god','God rays'), S('fx.godStr','Kekuatan god rays',0,2,0.01),
    C('fx.bloom','Bloom'), S('fx.bloomStr','Kekuatan bloom',0,2,0.01), S('fx.bloomRadius','Radius bloom',0,1,0.01), S('fx.bloomThr','Ambang bloom',0,3,0.01),
    S('fx.transl','Daun tembus cahaya',0,3,0.01),
    G('Tone dedaunan (daun, semak, jarum, pakis, rumput)'), S('fx.folBright','Kecerahan dedaunan',0.2,1.8,0.01), S('fx.folSat','Saturasi dedaunan',0,2,0.01), S('fx.folCon','Kontras dedaunan',0,1.5,0.01),
    G('Angin'), C('fx.wind','Angin aktif'), S('fx.windStr','Kekuatan angin',0,4,0.01), S('fx.windSpd','Kecepatan angin',0,4,0.01),
    { t:'compare' }
  ]},
  { id:'terrain', t:'Landscape', path:'terrain', hint:'Bentuk medan (bangun ulang) dan tampilan tanah (langsung).', c:[
    G('Bentuk medan'),
    S('terrain.hill','Tinggi bukit',0,30,0.5,{rb:true}), S('terrain.relief','Gelombang tanah',0,25,0.1,{rb:true}), S('terrain.detail','Gundukan kecil',0,5,0.05,{rb:true}),
    C('terrain.path','Jalan setapak',{rb:true}), S('terrain.pathW','Lebar jalan',1,8,0.1,{rb:true}), S('terrain.pathDepth','Kedalaman jalan',0,2,0.05,{rb:true}),
    G('Tekstur tanah'),
    S('terrain.scale','Skala tekstur',0.05,2,0.01,{tip:'Kecil = tekstur tampak lebih besar'}), S('terrain.nrm','Kekasaran (normal)',0,3,0.01),
    K('terrain.tint','Warna tanah'), S('terrain.moss','Lumut di tanah',-1.5,1,0.01),
    S('terrain.contact','Gelap di pangkal objek',0,1,0.01,{tip:'Bayangan kontak & lumut di sekitar batu dan pohon'}),
    G('Lumut (semua objek)'),
    C('moss.on','Lumut aktif'), S('moss.scale','Skala tekstur lumut',0.1,3,0.01), K('moss.tint','Warna lumut')
  ]},
  { id:'trees', t:'Pohon', path:'trees', c:[
    G('Jumlah & ukuran'),
    S('trees.count','Jumlah pohon',0,250,1,{rb:true}), C('trees.hero','Pohon utama dekat kamera',{rb:true}),
    S('trees.hMin','Tinggi minimum',5,40,0.5,{rb:true}), S('trees.hMax','Tinggi maksimum',5,45,0.5,{rb:true}),
    S('trees.rMin','Batang minimum',0.1,1.5,0.01,{rb:true}), S('trees.rMax','Batang maksimum',0.1,1.8,0.01,{rb:true}),
    G('Cabang'),
    S('trees.branches','Jumlah cabang',1,12,0.5,{rb:true}), S('trees.branchLen','Panjang cabang',0.3,2,0.01,{rb:true}),
    S('trees.crown','Awal tajuk',0.15,0.85,0.01,{rb:true,tip:'Bagian batang yang mulai bercabang (0 = bawah, 1 = puncak)'}), S('trees.lean','Kemiringan',0,2,0.01,{rb:true}),
    G('Daun'),
    S('trees.leafDensity','Kerapatan daun',0,3,0.05,{rb:true}), S('trees.leafSize','Ukuran daun',0.3,2.5,0.01,{rb:true}),
    S('trees.leafVar','Variasi warna',0,0.8,0.01,{rb:true}), K('trees.leafTint','Warna daun'),
    G('Kulit kayu'),
    S('trees.barkScale','Skala tekstur kayu',0.2,3,0.01), S('trees.barkNrm','Kekasaran kayu',0,3,0.01),
    S('trees.barkMoss','Lumut di batang',-1.5,1,0.01), K('trees.barkTint','Warna kayu'),
    S('trees.baseBlend','Pangkal menyatu tanah',0,1.5,0.01,{tip:'Tinggi warna tanah/lumut yang merambat naik di pangkal'})
  ]},
  { id:'pines', t:'Pinus', path:'pines', hint:'Pinus lengkap: batang berlempeng kemerahan, dahan berlingkar yang menurun, ranting, dan semprotan daun jarum.', c:[
    C('pines.on','Tampilkan pinus',{rb:true}), S('pines.count','Jumlah pinus',0,150,1,{rb:true}),
    S('pines.hMin','Tinggi minimum',4,40,0.5,{rb:true}), S('pines.hMax','Tinggi maksimum',4,45,0.5,{rb:true}),
    S('pines.rMin','Batang minimum',0.08,1.2,0.01,{rb:true}), S('pines.rMax','Batang maksimum',0.08,1.4,0.01,{rb:true}),
    G('Dahan'), S('pines.crown','Awal tajuk',0.05,0.8,0.01,{rb:true}), S('pines.whorls','Kerapatan lingkar dahan',0.4,2,0.01,{rb:true}),
    S('pines.branchLen','Panjang dahan',0.3,2,0.01,{rb:true}), S('pines.droop','Dahan menurun',0,2,0.01,{rb:true}), S('pines.deadBranches','Dahan mati di bawah',0,3,0.05,{rb:true}),
    G('Daun jarum'), S('pines.needleDensity','Kerapatan jarum',0.2,3,0.05,{rb:true}), S('pines.needleSize','Ukuran semprotan jarum',0.3,2.5,0.01,{rb:true}),
    S('pines.needleVar','Variasi warna',0,0.8,0.01,{rb:true}), K('pines.needleTint','Warna jarum'),
    G('Kulit pinus'), S('pines.barkScale','Skala tekstur',0.2,3,0.01), S('pines.barkNrm','Kekasaran',0,3,0.01), S('pines.barkMoss','Lumut di batang',-1.5,1,0.01), K('pines.barkTint','Warna kulit')
  ]},
  { id:'shrubs', t:'Semak', path:'shrubs', hint:'Semak punya batang & ranting kayu; daun menempel di ranting dan bergoyang bersama.', c:[
    C('shrubs.on','Tampilkan semak',{rb:true}), S('shrubs.count','Jumlah semak',0,800,1,{rb:true}),
    S('shrubs.height','Tinggi',0.4,4,0.05,{rb:true}), S('shrubs.spread','Lebar sebaran',0.2,2.5,0.01,{rb:true}),
    S('shrubs.stems','Jumlah batang',1,8,1,{rb:true}),
    S('shrubs.leafDensity','Kerapatan daun',0.2,3,0.05,{rb:true}), S('shrubs.leafSize','Ukuran daun',0.3,2.5,0.01,{rb:true}),
    K('shrubs.tint','Warna daun')
  ]},
  { id:'ferns', t:'Pakis', path:'ferns', c:[
    C('ferns.on','Tampilkan pakis',{rb:true}), S('ferns.count','Jumlah pakis',0,1500,5,{rb:true}),
    S('ferns.size','Ukuran',0.3,2.5,0.01,{rb:true}), S('ferns.fronds','Jumlah daun per rumpun',2,12,0.5,{rb:true}),
    K('ferns.tint','Warna')
  ]},
  { id:'rocks', t:'Batu', path:'rocks', c:[
    G('Penempatan'),
    C('rocks.hero','Tiga batu besar utama',{rb:true}),
    S('rocks.big','Batu besar',0,40,1,{rb:true}), S('rocks.bigMin','Ukuran besar min',1,15,0.1,{rb:true}), S('rocks.bigMax','Ukuran besar maks',1,20,0.1,{rb:true}),
    S('rocks.medium','Batu sedang',0,150,1,{rb:true}), S('rocks.medMin','Ukuran sedang min',0.2,4,0.05,{rb:true}), S('rocks.medMax','Ukuran sedang maks',0.2,6,0.05,{rb:true}),
    S('rocks.shore','Batu tepi kolam',0,40,1,{rb:true}), S('rocks.pebbles','Kerikil (per jenis)',0,200,1,{rb:true}),
    S('rocks.embed','Terbenam ke tanah',0,0.7,0.01,{rb:true}),
    G('Tampilan'),
    S('rocks.moss','Lumut di batu',-1,1,0.01), S('rocks.baseBlend','Pangkal menyatu tanah',0,1.5,0.01), K('rocks.tint','Warna batu')
  ]},
  { id:'grass', t:'Rumput', path:'grass', c:[
    C('grass.on','Tampilkan rumput',{rb:true}),
    S('grass.density','Kepadatan',0.1,2,0.01,{rb:true}), S('grass.radius','Luas area (m)',5,80,1,{rb:true,tip:'Rumput disebar di sekitar kolam & titik awal kamera'}),
    S('grass.height','Tinggi',0.3,3,0.01,{rb:true}), S('grass.width','Lebar rumpun',0.3,3,0.01,{rb:true}),
    S('grass.shore','Lebat di tepi air',0,2,0.01,{rb:true}), S('grass.dry','Rumput kering',0,1,0.01,{rb:true}),
    K('grass.tint','Warna rumput')
  ]},
  { id:'water', t:'Air', path:'water', c:[
    G('Kolam'),
    C('water.on','Tampilkan kolam',{rb:true}),
    S('water.x','Posisi X',-40,30,0.1,{rb:true}), S('water.z','Posisi Z',-40,20,0.1,{rb:true}), S('water.r','Ukuran',2,14,0.1,{rb:true}),
    S('water.level','Tinggi muka air',-1,0.4,0.01,{rb:true,tip:'Relatif terhadap tepi kolam terendah'}),
    G('Tampilan air'),
    K('water.deep','Warna dalam'), K('water.murk','Warna keruh'),
    S('water.clarity','Kejernihan',0.1,4,0.01), S('water.turbidity','Kekeruhan',0,1,0.01),
    S('water.ripple','Riak',0,0.6,0.005), S('water.rippleSpd','Kecepatan riak',0,4,0.01),
    S('water.refract','Distorsi dasar',0,0.12,0.001),
    C('water.reflect','Pantulan cermin'), S('water.reflStr','Kekuatan pantulan',0,2,0.01), S('water.glint','Kilau matahari',0,3,0.01)
  ]},
  { id:'objects', t:'Objek Lain', c:[ C('log.on','Batang kayu tumbang',{rb:true}) ]},
  { id:'textures', t:'Tekstur', custom:'textures', hint:'Ganti tekstur dengan gambar sendiri (JPG/PNG/WebP). Daun, pakis, dan rumput butuh PNG transparan, pangkal di bawah. Tekstur disimpan di server bersama preset.' },
  { id:'camera', t:'Kamera & Performa', c:[
    S('camera.fov','Sudut pandang (FOV)',25,100,1), S('camera.speed','Kecepatan jalan',1,30,0.5),
    { t:'buttons', items:[['Reset kamera',()=>eng.resetCamera()]] },
    G('Performa'),
    { k:'render.shadowRes', l:'Resolusi bayangan', t:'select', opts:[[1024,'1024 (cepat)'],[2048,'2048'],[4096,'4096 (tajam)']], num:true },
    S('render.pixelRatio','Resolusi render',0.5,2,0.05,{tip:'Turunkan bila FPS rendah'}),
    S('seed','Seed dunia',1,99999,1,{rb:true})
  ]}
];
const TEX_SLOTS = [
  ['ground','Tanah','assets/textures/forest/ground_col.jpg'], ['bark','Kulit kayu','assets/textures/forest/bark_col.jpg'],
  ['moss','Lumut','assets/textures/forest/moss_col.jpg'], ['leaf','Daun (PNG)','assets/textures/forest/leafset_col.jpg'],
  ['fern','Pakis (PNG)','assets/textures/forest/fern_col.jpg'], ['grass','Rumput (PNG)','assets/textures/forest/grass1_col.jpg'],
  ['pine','Kulit pinus',''], ['needle','Jarum pinus (PNG)','']
];

let eng = null;
const rows = [];   // {def, row, sync()}
const get = (o,path) => path.split('.').reduce((a,k)=>a==null?a:a[k], o);
const fmt = (v,step) => { const d = step>=1?0:step>=0.1?1:step>=0.01?2:3; return (+v).toFixed(d); };

function toast(msg, err){
  const t=$('fs-toast'); t.textContent=msg; t.className=err?'err':''; t.hidden=false;
  clearTimeout(toast._t); toast._t=setTimeout(()=>{ t.hidden=true; }, err?5000:2200);
}
function save(){ try{ localStorage.setItem(STORE, JSON.stringify(eng.params)); }catch(e){} }
function markChanged(){
  for(const r of rows){ if(!r.def.k) continue; const d=get(eng.defaults,r.def.k), v=get(eng.params,r.def.k); r.row.classList.toggle('fs-changed', String(d)!==String(v)); }
}
function setParam(def, v){
  eng.set(def.k, v, !!def.rb); save(); markChanged();
}
function syncAll(){ rows.forEach(r=>r.sync && r.sync()); markChanged(); }

/* ---------- builder kontrol ---------- */
function ctl(def, body){
  if(def.t==='group'){ const g=document.createElement('div'); g.className='fs-group'; g.textContent=def.l; body.appendChild(g); rows.push({def,row:g}); return; }
  if(def.t==='moods'){
    const w=document.createElement('div'); w.className='fs-btns';
    for(const name in MOODS){ const b=btn(name,()=>{ const base=eng.defaults.tone; for(const k in base) eng.set('tone.'+k, k in MOODS[name]?MOODS[name][k]:base[k]); save(); syncAll(); toast('Suasana: '+name); }); w.appendChild(b); }
    body.appendChild(w); rows.push({def,row:w}); return;
  }
  if(def.t==='compare'){
    const w=document.createElement('div'); w.className='fs-btns';
    const b=btn('Bandingkan: matikan semua efek',()=>{ eng.compare(!eng.comparing); b.classList.toggle('fs-on',eng.comparing); b.textContent=eng.comparing?'Nyalakan kembali efek':'Bandingkan: matikan semua efek'; });
    b.id='fs-compare-btn'; w.appendChild(b); body.appendChild(w); rows.push({def,row:w}); return;
  }
  if(def.t==='buttons'){ const w=document.createElement('div'); w.className='fs-btns'; def.items.forEach(([l,f])=>w.appendChild(btn(l,f))); body.appendChild(w); rows.push({def,row:w}); return; }

  const row=document.createElement('div'); row.className='fs-row';
  const lab=document.createElement('label'); lab.textContent=def.l; if(def.tip) lab.title=def.tip; else lab.title=def.l;
  row.appendChild(lab);
  let sync;
  if(def.t==='range'){
    const r=document.createElement('input'); r.type='range'; r.min=def.min; r.max=def.max; r.step=def.step;
    const n=document.createElement('input'); n.className='fs-num'; n.type='text'; n.inputMode='decimal';
    sync=()=>{ const v=get(eng.params,def.k); r.value=v; n.value=fmt(v,def.step); };
    r.addEventListener('input',()=>{ n.value=fmt(r.value,def.step); setParam(def,+r.value); });
    n.addEventListener('change',()=>{ let v=parseFloat(n.value.replace(',','.')); if(isNaN(v)) { sync(); return; } setParam(def,v); sync(); });
    n.addEventListener('keydown',e=>{ if(e.key==='Enter') n.blur(); });
    row.append(r,n);
    lab.addEventListener('dblclick',()=>{ setParam(def,get(eng.defaults,def.k)); sync(); });
    lab.title=(def.tip?def.tip+' · ':'')+'Klik dua kali untuk nilai awal';
  } else if(def.t==='check'){
    row.classList.add('fs-check');
    const c=document.createElement('input'); c.type='checkbox';
    sync=()=>{ c.checked=!!get(eng.params,def.k); };
    c.addEventListener('change',()=>setParam(def,c.checked));
    lab.addEventListener('click',()=>{ c.checked=!c.checked; setParam(def,c.checked); });
    const w=document.createElement('div'); w.appendChild(c); row.appendChild(w);
  } else if(def.t==='color'){
    row.classList.add('fs-color');
    const c=document.createElement('input'); c.type='color'; const hx=document.createElement('span'); hx.className='fs-hex';
    sync=()=>{ const v=get(eng.params,def.k); c.value=v; hx.textContent=v.toUpperCase(); };
    c.addEventListener('input',()=>{ hx.textContent=c.value.toUpperCase(); setParam(def,c.value); });
    lab.addEventListener('dblclick',()=>{ setParam(def,get(eng.defaults,def.k)); sync(); });
    row.append(c,hx);
  } else if(def.t==='select'){
    row.classList.add('fs-check');
    const s=document.createElement('select'); def.opts.forEach(([v,l])=>{ const o=document.createElement('option'); o.value=v; o.textContent=l; s.appendChild(o); });
    sync=()=>{ s.value=get(eng.params,def.k); };
    s.addEventListener('change',()=>setParam(def,def.num?+s.value:s.value));
    row.appendChild(s);
  }
  body.appendChild(row); rows.push({def,row,sync}); sync();
}
function btn(label, fn, cls){ const b=document.createElement('button'); b.type='button'; b.className='fs-btn'+(cls?' '+cls:''); b.textContent=label; b.addEventListener('click',fn); return b; }

/* ---------- preset ---------- */
let presets = {};
async function api(method, body){
  const r=await fetch(API, method==='GET'?{cache:'no-store'}:{method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)});
  const j=await r.json().catch(()=>({success:false,error:'Respons server tidak valid'}));
  if(!r.ok||!j.success) throw new Error(j.error||('HTTP '+r.status));
  return j;
}
function presetUI(body){
  const sel=document.createElement('select'); sel.className='fs-text'; sel.id='fs-preset-sel';
  const name=document.createElement('input'); name.className='fs-text'; name.placeholder='Nama preset baru'; name.id='fs-preset-name';
  const fill=()=>{ sel.innerHTML='<option value="">— pilih preset tersimpan —</option>'+Object.keys(presets).sort().map(n=>`<option>${n.replace(/</g,'&lt;')}</option>`).join(''); };
  const r1=document.createElement('div'); r1.className='fs-btns'; r1.append(sel, btn('Muat',()=>{ if(!sel.value) return; applyAll(presets[sel.value]); name.value=sel.value; toast('Preset dimuat: '+sel.value); }));
  const r2=document.createElement('div'); r2.className='fs-btns'; r2.append(name, btn('Simpan',()=>savePreset(name.value||sel.value),'fs-primary'));
  const r3=document.createElement('div'); r3.className='fs-btns';
  r3.append(btn('Hapus preset',async()=>{ if(!sel.value) return; if(!confirm('Hapus preset "'+sel.value+'"?')) return; try{ const j=await api('POST',{action:'delete',name:sel.value}); presets=j.presets||{}; fill(); toast('Preset dihapus'); }catch(e){ toast(e.message,true); } }),
    btn('Ekspor JSON',exportJSON), btn('Impor JSON',()=>$('fs-import-file').click()),
    btn('Reset semua',()=>{ if(confirm('Kembalikan semua pengaturan ke nilai awal?')){ applyAll({}); toast('Semua pengaturan di-reset'); } }));
  const r4=document.createElement('div'); r4.className='fs-btns';
  r4.append(btn('Seed acak',()=>{ eng.set('seed', 1+Math.floor(Math.random()*99998), true); save(); syncAll(); }));
  body.append(r1,r2,r3,r4);
  presetUI.fill=fill; fill();
  api('GET').then(j=>{ presets=j.presets||{}; fill(); }).catch(()=>{});
}
async function savePreset(n){
  n=(n||'').trim(); if(!n){ toast('Isi nama preset dulu',true); $('fs-preset-name').focus(); return; }
  try{ const j=await api('POST',{action:'save',name:n,params:eng.params}); presets=j.presets||{}; presetUI.fill(); $('fs-preset-sel').value=n; toast('Preset disimpan: '+n); }
  catch(e){ toast('Gagal menyimpan: '+e.message,true); }
}
function applyAll(p){ eng.setAll(p); save(); syncAll(); refreshTex(); }
function exportJSON(){
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([JSON.stringify(eng.params,null,2)],{type:'application/json'}));
  a.download='forest-preset.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
$('fs-import-file').addEventListener('change',async e=>{
  const f=e.target.files[0]; e.target.value=''; if(!f) return;
  try{ applyAll(JSON.parse(await f.text())); toast('Preset diimpor'); }catch(err){ toast('File JSON tidak valid',true); }
});

/* ---------- tekstur ---------- */
const texRows={};
let texSlot=null;
function texUI(body){
  for(const [slot,label,def] of TEX_SLOTS){
    const w=document.createElement('div'); w.className='fs-tex';
    const img=document.createElement('img'); img.alt=label;
    const info=document.createElement('div'); info.innerHTML=`<div class="fs-tex-n">${label}</div><div class="fs-tex-s"></div>`;
    const b=document.createElement('div'); b.className='fs-btns';
    b.append(btn('Ganti',()=>{ texSlot=slot; $('fs-tex-file').click(); }), btn('Asli',async()=>{ await eng.setTexture(slot,''); save(); refreshTex(); toast(label+': tekstur asli'); },'fs-small'));
    w.append(img,info,b); body.appendChild(w);
    texRows[slot]={img, s:info.querySelector('.fs-tex-s'), def};
  }
  refreshTex();
}
function texPreview(slot){ const t=window.ForestCore && eng && eng.texDefault && eng.texDefault(slot); try{ if(t&&t.image){ const im=t.image; if(im.toDataURL) return im.toDataURL(); const c=document.createElement('canvas'); c.width=im.width; c.height=im.height; const x=c.getContext('2d'); const d=x.createImageData(im.width,im.height); d.data.set(im.data); x.putImageData(d,0,0); return c.toDataURL(); } }catch(e){} return ''; }
function refreshTex(){
  for(const slot in texRows){ const u=eng.params.textures[slot]; texRows[slot].img.src=u||texRows[slot].def||texPreview(slot); texRows[slot].s.textContent=u?u.split('/').pop():(texRows[slot].def?'Bawaan (scan CC0)':'Bawaan (prosedural)'); }
}
$('fs-tex-file').addEventListener('change',async e=>{
  const f=e.target.files[0]; e.target.value=''; if(!f||!texSlot) return;
  const fd=new FormData(); fd.append('action','upload'); fd.append('slot',texSlot); fd.append('file',f);
  try{
    toast('Mengunggah tekstur…');
    const r=await fetch(API,{method:'POST',body:fd}); const j=await r.json();
    if(!j.success) throw new Error(j.error||'Gagal');
    await eng.setTexture(texSlot,j.url); save(); refreshTex(); toast('Tekstur diganti');
  }catch(err){ toast('Gagal mengunggah: '+err.message,true); }
});

/* ---------- panel ---------- */
function buildPanel(){
  const root=$('fs-sections'); root.innerHTML='';
  let uiState={}; try{ uiState=JSON.parse(localStorage.getItem(STORE_UI)||'{}'); }catch(e){}
  const chev='<svg class="fs-chev" viewBox="0 0 10 10"><path d="M1 3l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  for(const sec of SECTIONS){
    const el=document.createElement('section'); el.className='fs-sec'; el.dataset.id=sec.id;
    const closed=uiState[sec.id]!==undefined ? uiState[sec.id] : !['preset','tone'].includes(sec.id);
    if(closed) el.classList.add('fs-closed');
    const h=document.createElement('div'); h.className='fs-sec-h'; h.innerHTML=chev+`<span class="fs-sec-t">${sec.t}</span>`;
    const body=document.createElement('div'); body.className='fs-sec-b';
    if(sec.c){
      const rs=btn('Reset',()=>{
        for(const d of sec.c) if(d.k) eng.set(d.k, JSON.parse(JSON.stringify(get(eng.defaults,d.k))), false);
        if(sec.c.some(d=>d.rb)) eng.rebuild();
        save(); syncAll(); toast(sec.t+': nilai awal');
      },'fs-small fs-sec-reset'); rs.title='Kembalikan bagian ini ke nilai awal';
      h.appendChild(rs);
    }
    h.addEventListener('click',e=>{ if(e.target.closest('button')) return; el.classList.toggle('fs-closed'); uiState[sec.id]=el.classList.contains('fs-closed'); localStorage.setItem(STORE_UI,JSON.stringify(uiState)); });
    if(sec.hint){ const p=document.createElement('div'); p.className='fs-hint'; p.textContent=sec.hint; body.appendChild(p); }
    if(sec.custom==='preset') presetUI(body);
    else if(sec.custom==='textures') texUI(body);
    else sec.c.forEach(d=>ctl(d,body));
    el.append(h,body); root.appendChild(el);
  }
  // cari
  $('fs-search').addEventListener('input',e=>{
    const q=e.target.value.trim().toLowerCase();
    root.querySelectorAll('.fs-sec').forEach(sec=>{
      let any=false;
      sec.querySelectorAll('.fs-row').forEach(r=>{ const hit=!q||r.textContent.toLowerCase().includes(q); r.classList.toggle('fs-hidden',!hit); any=any||hit; });
      const titleHit=!q||sec.querySelector('.fs-sec-t').textContent.toLowerCase().includes(q);
      sec.style.display=(any||titleHit)?'':'none';
      if(q && any) sec.classList.remove('fs-closed');
    });
  });
  markChanged();
}

/* ---------- perintah menu ---------- */
function bindCommands(){
  $('fs-cmd-save').onclick=()=>{ const s=document.querySelector('.fs-sec[data-id=preset]'); s.classList.remove('fs-closed'); savePreset($('fs-preset-name').value||$('fs-preset-sel').value); };
  $('fs-cmd-export').onclick=exportJSON;
  $('fs-cmd-import').onclick=()=>$('fs-import-file').click();
  $('fs-cmd-reset').onclick=()=>{ if(confirm('Kembalikan semua pengaturan ke nilai awal?')) applyAll({}); };
  $('fs-cmd-inspector').onclick=()=>{ document.body.classList.toggle('fs-noinspector'); $('fs-cmd-inspector').classList.toggle('active',!document.body.classList.contains('fs-noinspector')); };
  $('fs-cmd-inspector').classList.add('active');
  $('fs-cmd-camera').onclick=()=>eng.resetCamera();
  $('fs-cmd-compare').onclick=()=>{ const b=$('fs-compare-btn'); if(b) b.click(); $('fs-cmd-compare').classList.toggle('active',eng.comparing); };
  $('fs-cmd-ref').onclick=()=>{ const r=$('fs-ref'); r.hidden=!r.hidden; $('fs-cmd-ref').classList.toggle('active',!r.hidden); };
  $('fs-ref').onclick=e=>e.target.classList.toggle('big');
  $('fs-cmd-full').onclick=()=>{ if(document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(()=>{}); };
  addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){ e.preventDefault(); $('fs-cmd-save').click(); }
    const a=document.activeElement; if(a&&(a.tagName==='INPUT'||a.tagName==='SELECT'||a.tagName==='TEXTAREA')) return;
    if(e.key==='i'||e.key==='I') $('fs-cmd-inspector').click();
    if(e.key==='r'||e.key==='R') $('fs-cmd-ref').click();
    if(e.key==='c'||e.key==='C') $('fs-cmd-compare').click();
  });
  // ubah lebar inspector
  const rz=$('fs-resizer'); let drag=false;
  rz.addEventListener('mousedown',e=>{ drag=true; e.preventDefault(); });
  addEventListener('mousemove',e=>{ if(!drag) return; const w=Math.max(260,Math.min(620,e.clientX)); document.body.style.setProperty('--fs-w',w+'px'); });
  addEventListener('mouseup',()=>{ if(drag){ drag=false; try{ localStorage.setItem('pandora.forest.w',document.body.style.getPropertyValue('--fs-w')); }catch(e){} } });
  const w=localStorage.getItem('pandora.forest.w'); if(w) document.body.style.setProperty('--fs-w',w);
}

/* ---------- start ---------- */
async function start(){
  let params={}; try{ params=JSON.parse(localStorage.getItem(STORE)||'{}'); }catch(e){}
  try{
    eng=await ForestEngine.create({
      container:$('fs-viewport'), params,
      onStatus:t=>{ $('fs-loading-text').textContent=t; },
      onBuilding:(on,st)=>{ $('fs-building').hidden=!on; if(!on&&st) toast('Dibangun ulang dalam '+st.buildMs+' ms'); }
    });
  }catch(err){
    console.error(err); $('fs-loading').querySelector('.fs-spin').remove(); $('fs-loading-text').textContent='Gagal memuat Forest Studio:\n'+err.message; return;
  }
  window.forestStudio=eng;
  buildPanel(); bindCommands();
  $('fs-loading').remove();
  setInterval(()=>{ const s=eng.stats; $('fs-stats').textContent=`${s.fps} fps · ${s.calls} draw · ${s.trees} pohon · ${s.grass} rumput · ${s.shrubLeaves} daun semak`; },500);
}
start();
})();
