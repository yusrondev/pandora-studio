/* =========================================================
   PANDORA FOREST KIT — semua komponen Forest Studio di Map Editor & game.
   Kuas: pohon realistis, semak (batang kayu + daun), pakis, batu scan (5 model),
   kerikil, rumput foto, batang tumbang, kolam (gali tanah + air), cat tanah hutan,
   dan "hutan otomatis". Gaya (semua parameter Forest Studio: tone, angin, tanah,
   kulit kayu, daun, batu, rumput, air, tekstur) disimpan per map di mapData.forestKit.
   Objek disusun per petak 24 m (sekali gambar per jenis per petak) dan ikut
   lekuk tanah saat medan diubah. Butuh: three r128, GLTFLoader, forest-core.js.
   ========================================================= */
(function () {
'use strict';
const FC = window.ForestCore;
if (!FC || typeof scene === 'undefined' || typeof renderer === 'undefined') return;
const { U, R } = FC;
const CH = 24, TILE = 16, API = 'api/forest.php';
const IS_EDITOR = !window.PANDORA_RUNTIME && !!document.getElementById('fk-panel');

/* ---------------- state ---------------- */
let style = FC.withDefaults({}), mapTone = false;
const chunks = new Map();            // key -> {items:[], grass:[] (x,z,…), group, dirty}
let grassHash = new Set();
let TEX = null, KIT = null, MAT = null, ready = false, loadP = null;
let genCache = new WeakMap();
const root = new THREE.Group(); root.name = 'ForestKit'; scene.add(root);
const waterGroup = new THREE.Group(); waterGroup.name = 'ForestKitWater'; scene.add(waterGroup);
const paintGroup = new THREE.Group(); paintGroup.name = 'ForestKitGround'; scene.add(paintGroup);
const paintTiles = new Map();
let MN = 0, maskData = null, paint = null, paintUsed = false;
let hmN = 0, hmVersion = -1, hmAttr = null, hmSize = 0, terrainDirtyAt = 0;
let pendingLoad = null;
const lin = h => new THREE.Color(h).convertSRGBToLinear();
const keyOf = (x, z) => Math.floor(x / CH) + ',' + Math.floor(z / CH);
const gs = () => (typeof groundSize !== 'undefined' ? groundSize : 80);
const hAt = (x, z) => (typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(x, z) : 0);
const inMap = (x, z) => Math.abs(x) < gs() / 2 - 0.3 && Math.abs(z) < gs() / 2 - 0.3;
const chunk = k => { let c = chunks.get(k); if (!c) { c = { items: [], grass: [], group: null, dirty: true }; chunks.set(k, c); } return c; };

/* ---------------- heightmap & mask (seluas map) ---------------- */
function syncHeightmap(force) {
  const pos = typeof groundGeo !== 'undefined' ? groundGeo.attributes.position : null;
  if (!pos) return false;
  const seg = typeof groundSegments !== 'undefined' ? groundSegments : 128;
  const n = Math.min(seg + 1, 513), size = gs();
  if (!force && pos === hmAttr && pos.version === hmVersion && n === hmN && size === hmSize) return false;
  const data = new Float32Array(n * n * 4), o = -size / 2;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) data[(j * n + i) * 4] = hAt(o + i * size / (n - 1), o + j * size / (n - 1));
  FC.setHeightmap(data, n, size, o);
  hmN = n; hmAttr = pos; hmVersion = pos.version; hmSize = size;
  ensureMask();
  return true;
}
function ensureMask() {
  const want = Math.min(2048, Math.max(256, 1 << Math.ceil(Math.log2(gs() * 4))));
  if (want === MN && maskData) return;
  const old = paint, oldN = MN;
  MN = want; maskData = new Uint8Array(MN * MN * 4); paint = new Uint8Array(MN * MN);
  if (old && oldN) for (let j = 0; j < MN; j++) for (let i = 0; i < MN; i++) paint[j * MN + i] = old[Math.floor(j * oldN / MN) * oldN + Math.floor(i * oldN / MN)];
  const t = new THREE.DataTexture(maskData, MN, MN, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  if (U.mask.value) U.mask.value.dispose();
  U.mask.value = t;
}
const px = v => (v + gs() / 2) / gs() * MN;
function stamp(cx, cz, r0, r1, ch, amt) {
  const i0 = Math.max(0, Math.floor(px(cx - r1))), i1 = Math.min(MN - 1, Math.ceil(px(cx + r1)));
  const j0 = Math.max(0, Math.floor(px(cz - r1))), j1 = Math.min(MN - 1, Math.ceil(px(cz + r1)));
  const o = -gs() / 2, cs = gs() / MN;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = o + (i + 0.5) * cs, z = o + (j + 0.5) * cs, a = Math.atan2(z - cz, x - cx);
    const wob = 1 + (FC.vn3(Math.cos(a) * 2 + cx, 0.5, Math.sin(a) * 2 + cz) - 0.5) * 0.5;
    const v = (1 - FC.smoothstep(r0, r1 * wob, Math.hypot(x - cx, z - cz))) * amt * 255, k = (j * MN + i) * 4 + ch;
    if (v > maskData[k]) maskData[k] = v;
  }
}
function rebuildMask() {
  if (!maskData) return;
  for (let k = 0, n = MN * MN; k < n; k++) { maskData[k * 4] = 0; maskData[k * 4 + 1] = 0; maskData[k * 4 + 2] = paint[k]; }
  for (const c of chunks.values()) {
    for (const it of c.items) {
      if (it.t === 'tree' || it.t === 'pine') stamp(it.x, it.z, 0.5 * it.s, 2.6 * it.s, 0, 0.85);
      else if (it.t === 'shrub') stamp(it.x, it.z, 0.1, 0.9 * it.s, 0, 0.6);
      else if (it.t === 'rock') stamp(it.x, it.z, it.s * 0.22, it.s * 0.65, 0, 0.9);
      else if (it.t === 'log') stamp(it.x, it.z, 0.6 * it.s, 1.6 * it.s, 0, 0.6);
    }
    const g = c.grass;
    for (let i = 0; i < g.length; i += 2) stamp(g[i], g[i + 1], 0.05, 0.45, 1, 0.8);
  }
  U.mask.value.needsUpdate = true;
}

/* ---------------- generator per objek (cache lokal) ---------------- */
function gen(it) {
  let g = genCache.get(it); if (g) return g;
  FC.seedRng(it.k);
  if (it.t === 'tree') {
    const T = style.trees, h = R(T.hMin, Math.max(T.hMin, T.hMax)) * it.s, r0 = R(T.rMin, Math.max(T.rMin, T.rMax)) * it.s;
    g = FC.makeTree(T, r0, h); g.r0 = r0; g.h = h;
  } else if (it.t === 'pine') {
    const T = style.pines, h = R(T.hMin, Math.max(T.hMin, T.hMax)) * it.s, r0 = R(T.rMin, Math.max(T.rMin, T.rMax)) * it.s;
    g = FC.makePine(T, r0, h);
  } else if (it.t === 'shrub') g = FC.makeShrub(style.shrubs, it.s);
  else if (it.t === 'fern') { const cards = []; FC.fernCards(style.ferns, new THREE.Vector3(), cards, it.s); g = { cards }; }
  genCache.set(it, g); return g;
}
function rockPart(it) {
  const parts = TEX.models[it.m] || TEX.models.rock_moss_set_01;
  return parts[(it.p | 0) % parts.length];
}
let logGeo = null;
const _M = new THREE.Matrix4(), _Q = new THREE.Quaternion(), _P = new THREE.Vector3(), _S = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0);

function disposeGroup(g) {
  if (!g) return;
  g.traverse(o => { if (o.geometry && !o.geometry.userData.keep && o.geometry !== logGeo) o.geometry.dispose(); if (o.isInstancedMesh && o.dispose) o.dispose(); });
  root.remove(g);
}
function buildChunk(key) {
  const c = chunks.get(key); if (!c) return;
  disposeGroup(c.group); c.group = null; c.dirty = false;
  if (!c.items.length && !c.grass.length) { chunks.delete(key); return; }
  const grp = new THREE.Group(); grp.name = 'fk-' + key;
  const [cx, cz] = key.split(',').map(v => (+v + 0.5) * CH);
  const sphere = new THREE.Sphere(new THREE.Vector3(cx, hAt(cx, cz), cz), CH * 0.75 + 40);
  const trunks = [], pines = [], needles = [], leaves = [], shrubs = [], shrubLeaves = [], ferns = [], grass = [], rocks = new Map();
  const place = (list, cards, M) => { for (const cd of cards) list.push({ m: cd.m.clone().premultiply(M), o: cd.o, c: cd.c, a: cd.a }); };
  for (const it of c.items) {
    const y = hAt(it.x, it.z);
    _Q.setFromAxisAngle(_Y, it.r || 0);
    if (it.t === 'tree' || it.t === 'shrub' || it.t === 'pine') {
      const g = gen(it); _M.compose(_P.set(it.x, y - 0.05, it.z), _Q, _S.set(1, 1, 1));
      const geo = g.geo.clone(); geo.applyMatrix4(_M); (it.t === 'tree' ? trunks : it.t === 'pine' ? pines : shrubs).push(geo);
      place(it.t === 'tree' ? leaves : it.t === 'pine' ? needles : shrubLeaves, g.cards, _M);
    } else if (it.t === 'fern') {
      _M.compose(_P.set(it.x, y - 0.05, it.z), _Q, _S.set(1, 1, 1)); place(ferns, gen(it).cards, _M);
    } else if (it.t === 'rock') {
      const part = rockPart(it), sc = it.s / Math.max(part.size.x, part.size.z);
      _M.compose(_P.set(it.x, y - part.size.y * sc * (style.rocks.embed + (it.e || 0)), it.z), _Q, _S.setScalar(sc));
      const k = it.m + ':' + (it.p | 0); if (!rocks.has(k)) rocks.set(k, { part, list: [] }); rocks.get(k).list.push(_M.clone());
    } else if (it.t === 'log') {
      if (!logGeo) { logGeo = FC.logGeo(); logGeo.userData.keep = true; }
      const m = new THREE.Mesh(logGeo, MAT.log);
      m.position.set(it.x, y + 0.3 * it.s, it.z); m.rotation.set(0, it.r || 0, Math.PI / 2, 'YXZ'); m.scale.setScalar(it.s);
      m.castShadow = m.receiveShadow = true; grp.add(m);
    }
  }
  const nrm = new THREE.Vector3(), G = style.grass;
  for (let i = 0; i < c.grass.length; i += 2) {
    const x = c.grass[i], z = c.grass[i + 1], y = hAt(x, z), e = 0.3;
    FC.seedRng(((x * 73.13) | 0) ^ ((z * 91.7) | 0) * 7919);
    nrm.set(hAt(x - e, z) - hAt(x + e, z), 2 * e, hAt(x, z - e) - hAt(x, z + e)).normalize();
    FC.grassCard(grass, _P.set(x, y, z), nrm, G, nearPond(x, z) ? 0.8 * G.shore : 0);
  }
  const mesh = (geos, mat) => {
    if (!geos.length) return;
    const m = new THREE.Mesh(FC.mergeGeos(geos), mat); geos.forEach(g => g.dispose());
    m.castShadow = m.receiveShadow = true; m.customDepthMaterial = mat.userData.depth; grp.add(m);
  };
  mesh(trunks, MAT.trunk); mesh(pines, MAT.pine); mesh(shrubs, MAT.shrub);
  const inst = (list, geo, mat, shadow = true) => {
    const im = FC.makeInst(list, geo, mat); if (!im) { geo.dispose(); return; }
    geo.boundingSphere = sphere.clone(); im.frustumCulled = true; im.castShadow = shadow; grp.add(im);
  };
  inst(leaves, new THREE.PlaneGeometry(1, 1), MAT.leaf);
  inst(shrubLeaves, new THREE.PlaneGeometry(1, 1), MAT.shrubLeaf);
  inst(needles, FC.needleGeo(), MAT.needle);
  inst(ferns, FC.fernGeo(), MAT.fern);
  inst(grass, FC.grassGeo(), MAT.grass, false);
  for (const { part, list } of rocks.values()) {
    const im = new THREE.InstancedMesh(part.g, part.mat, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; grp.add(im);
  }
  root.add(grp); c.group = grp;
}
let buildTimer = 0;
function flush(full) {
  if (!ready) return;
  clearTimeout(buildTimer); buildTimer = 0;
  const t0 = performance.now();
  for (const [k, c] of [...chunks]) if (full || c.dirty) buildChunk(k);
  rebuildMask();
  if (renderer.shadowMap) renderer.shadowMap.needsUpdate = true;
  refreshStats();
  return performance.now() - t0;
}
function scheduleFlush(ms = 120) { if (!buildTimer) buildTimer = setTimeout(() => { buildTimer = 0; flush(false); }, ms); }
function rebuildAll(clearGen) { if (clearGen) genCache = new WeakMap(); for (const c of chunks.values()) c.dirty = true; flush(true); rebuildPaintTiles(); rebuildPonds(); }

/* ---------------- cat tanah hutan (lapisan transparan di atas medan) ---------------- */
function tileHasPaint(tx, tz) {
  const o = -gs() / 2, i0 = Math.max(0, Math.floor(px(tx * TILE))), i1 = Math.min(MN - 1, Math.ceil(px((tx + 1) * TILE)));
  const j0 = Math.max(0, Math.floor(px(tz * TILE))), j1 = Math.min(MN - 1, Math.ceil(px((tz + 1) * TILE)));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (paint[j * MN + i] > 6) return true;
  return false;
}
function buildPaintTile(tx, tz) {
  const k = tx + ',' + tz, old = paintTiles.get(k);
  if (old) { old.geometry.dispose(); paintGroup.remove(old); paintTiles.delete(k); }
  if (!ready || !tileHasPaint(tx, tz)) return;
  const half = gs() / 2, x0 = Math.max(-half, tx * TILE), z0 = Math.max(-half, tz * TILE), x1 = Math.min(half, (tx + 1) * TILE), z1 = Math.min(half, (tz + 1) * TILE);
  if (x1 <= x0 || z1 <= z0) return;
  const cell = Math.max(0.35, gs() / (typeof groundSegments !== 'undefined' ? groundSegments : 128));
  const nx = Math.max(1, Math.round((x1 - x0) / cell)), nz = Math.max(1, Math.round((z1 - z0) / cell));
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz); g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, hAt(p.getX(i), p.getZ(i)) + 0.025);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, MAT.groundPaint); m.receiveShadow = true; m.renderOrder = 1; m.name = 'fk-ground-' + k;
  paintGroup.add(m); paintTiles.set(k, m);
}
function rebuildPaintTiles(region) {
  const half = gs() / 2, a = Math.floor(-half / TILE), b = Math.floor((half - 0.001) / TILE);
  for (let tz = a; tz <= b; tz++) for (let tx = a; tx <= b; tx++) {
    if (region && (tx < region[0] || tx > region[1] || tz < region[2] || tz > region[3])) continue;
    buildPaintTile(tx, tz);
  }
  if (!region) for (const k of [...paintTiles.keys()]) { const [tx, tz] = k.split(',').map(Number); if (tx < a || tx > b || tz < a || tz > b) buildPaintTile(tx, tz); }
}

/* ---------------- kolam ---------------- */
const ponds = [];   // {x,z,r,d,L,k, mesh}
const nearPond = (x, z) => ponds.some(p => Math.hypot(x - p.x, z - p.z) < p.r * 1.6);
const inPond = (x, z, m = 1.15) => ponds.some(p => Math.hypot(x - p.x, z - p.z) / (p.r * FC.pondShape(Math.atan2(z - p.z, x - p.x), p.k % 97)) < m);
function makeWaterMat() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      tN1: { value: null }, tN2: { value: null }, tRefl: { value: null }, uReflOn: { value: 0 }, uTexMat: { value: new THREE.Matrix4() },
      uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uSky: { value: new THREE.Color(0.6, 0.7, 0.8) },
      uDeep: { value: new THREE.Color() }, uMurk: { value: new THREE.Color() }, uClarity: { value: 1 }, uTurb: { value: 0.5 },
      uRipple: { value: 0.18 }, uRSpd: { value: 1 }, uReflStr: { value: 1 }, uGlint: { value: 0.8 }, uLevel: { value: 0 }, uRefr: { value: 0.035 }
    }]),
    vertexShader: `varying vec3 vWP; varying vec4 vRP; uniform mat4 uTexMat;
      #include <fog_pars_vertex>
      void main(){ vec4 w=modelMatrix*vec4(position,1.); vWP=w.xyz; vRP=uTexMat*w; vec4 mvPosition=viewMatrix*w; gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: `uniform sampler2D tN1,tN2,tRefl,uHM; uniform vec3 uHMP; uniform mat4 uTexMat;
      uniform vec3 uSun,uSunCol,uSky,uDeep,uMurk; uniform float uReflOn,uClarity,uTurb,uRipple,uRSpd,uReflStr,uGlint,uLevel,uTime,uRefr;
      varying vec3 vWP; varying vec4 vRP;
      #include <fog_pars_fragment>
      float hmT(vec2 ij){ return texture2D(uHM,(ij+0.5)/uHMP.x).r; }
      float terrH(vec2 xz){ vec2 g=clamp((xz-uHMP.z)/uHMP.y*(uHMP.x-1.0),0.0,uHMP.x-1.001), i=floor(g), f=g-i;
        return mix(mix(hmT(i),hmT(i+vec2(1,0)),f.x), mix(hmT(i+vec2(0,1)),hmT(i+vec2(1,1)),f.x), f.y); }
      void main(){
        float t=uTime*uRSpd;
        vec3 n1=texture2D(tN1,vWP.xz*0.11+vec2(t*0.018,t*0.011)).xyz*2.-1., n2=texture2D(tN2,vWP.xz*0.07-vec2(t*0.012,-t*0.016)).xyz*2.-1.;
        vec3 N=normalize(vec3((n1.x+n2.x)*uRipple, 1.0, (n1.y+n2.y)*uRipple));
        vec3 V=normalize(cameraPosition-vWP);
        float depth=max(uLevel-terrH(vWP.xz),0.0);
        float fres=0.02+0.98*pow(1.0-max(dot(N,V),0.0),5.0);
        vec3 refl=uSky;
        if(uReflOn>0.5){ vec4 rp=vRP; rp.xy+=N.xz*uRefr*rp.w*3.0; refl=texture2DProj(tRefl,rp).rgb*0.92; }
        float absorb=1.0-exp(-depth*uClarity*1.1);
        vec3 col=mix(uMurk,uDeep,absorb);
        float a=clamp(absorb*0.92+uTurb*0.25,0.12,0.97)*smoothstep(0.0,0.06,depth);
        col=mix(col,refl*uReflStr,fres); a=max(a,clamp(fres*uReflStr,0.0,1.0)*smoothstep(0.0,0.03,depth));
        vec3 H=normalize(uSun+V); col+=uSunCol*pow(max(dot(N,H),0.0),280.0)*uGlint*4.0; a=min(1.0,a+pow(max(dot(N,H),0.0),280.0)*uGlint);
        gl_FragColor=vec4(col,a);
        #include <tonemapping_fragment>
        #include <encodings_fragment>
        #include <fog_fragment>
      }`
  });
}
let waterMat = null;
function pondGeo(p) {
  const wg = new THREE.CircleGeometry(1, 96); wg.rotateX(-Math.PI / 2);
  const q = wg.attributes.position;
  for (let i = 0; i < q.count; i++) { const x = q.getX(i), z = q.getZ(i), l = Math.hypot(x, z); if (l < 1e-4) continue; const rr = p.r * FC.pondShape(Math.atan2(z, x), p.k % 97) * 1.4; q.setXYZ(i, x * rr, 0, z * rr); }
  return wg;
}
function rebuildPonds() {
  for (const p of ponds) { if (p.mesh) { p.mesh.geometry.dispose(); waterGroup.remove(p.mesh); p.mesh = null; } }
  if (!ready || !style.water.on) return;
  if (!waterMat) { waterMat = makeWaterMat(); waterMat.uniforms.tN1.value = TEX.water_nrm1; waterMat.uniforms.tN2.value = TEX.water_nrm2; applyWaterStyle(); }
  for (const p of ponds) {
    const m = new THREE.Mesh(pondGeo(p), waterMat.clone()); const u = m.material.uniforms;
    for (const k in waterMat.uniforms) if (k !== 'uLevel' && k !== 'uTexMat' && k !== 'uReflOn') u[k] = waterMat.uniforms[k];
    u.uLevel.value = p.L; u.uHM = U.hm; u.uHMP = U.hmP; u.uTime = U.time;
    m.position.set(p.x, p.L, p.z); m.renderOrder = 3; m.name = 'fk-pond'; m.frustumCulled = true;
    waterGroup.add(m); p.mesh = m;
  }
}
// Gali cekungan kolam di mesh tanah Pandora (tersimpan bersama tinggi tanah map)
function carvePond(p) {
  const pos = groundGeo.attributes.position, Hc = hAt(p.x, p.z);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), dx = x - p.x, dz = z - p.z;
    if (Math.abs(dx) > p.r * 2.2 || Math.abs(dz) > p.r * 2.2) continue;
    const d = Math.hypot(dx, dz) / (p.r * FC.pondShape(Math.atan2(dz, dx), p.k % 97));
    if (d >= 2) continue;
    let h = pos.getY(i); const w = 1 - FC.smoothstep(0.9, 2.0, d);
    h = FC.mix(h, Hc + (FC.vn3(x * 0.4, 1.7, z * 0.4) - 0.5) * 0.25, w);
    h -= ((1 - FC.smoothstep(0.5, 1.1, d)) * 1.4 + (1 - FC.smoothstep(0, 0.7, d)) * 0.35) * p.d / 1.75;
    pos.setY(i, h);
  }
  pos.needsUpdate = true; groundGeo.computeVertexNormals();
  if (typeof updateTreesAndGrassPositions === 'function') updateTreesAndGrassPositions();
  if (typeof syncWaterGeometryWithTerrain === 'function') syncWaterGeometryWithTerrain();
  if (window.PandoraRoads && PandoraRoads.refresh) PandoraRoads.refresh();
  let mn = 1e9;
  for (let i = 0; i < 96; i++) { const a = i / 96 * 6.2832; for (const k of [1.12, 1.25, 1.4]) { const rr = p.r * FC.pondShape(a, p.k % 97) * k; mn = Math.min(mn, hAt(p.x + Math.cos(a) * rr, p.z + Math.sin(a) * rr)); } }
  p.L = mn + style.water.level;
  syncHeightmap(true);
}
// Pantulan planar untuk kolam terdekat yang terlihat (½ resolusi, tiap 2 frame)
const mirrorCam = new THREE.PerspectiveCamera(), clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _rp = new THREE.Vector3(), _cp = new THREE.Vector3(), _rot = new THREE.Matrix4(), _look = new THREE.Vector3(), _view = new THREE.Vector3(), _tgt = new THREE.Vector3(), _N = new THREE.Vector3(0, 1, 0);
const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sph = new THREE.Sphere();
let reflRT = null, reflFrame = 0;
function renderReflection(p) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2()), w = Math.max(64, size.x >> 1), h = Math.max(64, size.y >> 1);
  if (!reflRT) reflRT = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  else if (reflRT.width !== w || reflRT.height !== h) reflRT.setSize(w, h);
  _rp.set(p.x, p.L, p.z); _cp.setFromMatrixPosition(camera.matrixWorld);
  _view.subVectors(_rp, _cp); if (_view.dot(_N) > 0) return false;
  _view.reflect(_N).negate().add(_rp);
  _rot.extractRotation(camera.matrixWorld);
  _look.set(0, 0, -1).applyMatrix4(_rot).add(_cp);
  _tgt.subVectors(_rp, _look).reflect(_N).negate().add(_rp);
  mirrorCam.position.copy(_view); mirrorCam.up.set(0, 1, 0).applyMatrix4(_rot).reflect(_N); mirrorCam.lookAt(_tgt);
  mirrorCam.near = camera.near; mirrorCam.far = camera.far; mirrorCam.updateMatrixWorld(); mirrorCam.projectionMatrix.copy(camera.projectionMatrix);
  p.mesh.material.uniforms.uTexMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse);
  clipPlane.constant = -(p.L - 0.02);
  const prevRT = renderer.getRenderTarget(), prevClip = renderer.clippingPlanes, prevAuto = renderer.shadowMap.autoUpdate, prevNeeds = renderer.shadowMap.needsUpdate;
  waterGroup.visible = false; reticle.visible = false;
  renderer.clippingPlanes = [clipPlane]; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = false;
  renderer.setRenderTarget(reflRT); renderer.clear(); renderer.render(scene, mirrorCam);
  renderer.setRenderTarget(prevRT); renderer.clippingPlanes = prevClip; renderer.shadowMap.autoUpdate = prevAuto; renderer.shadowMap.needsUpdate = prevNeeds;
  waterGroup.visible = true;
  return true;
}

/* ---------------- tone & cahaya hutan di map ---------------- */
const mapFog = new THREE.FogExp2(0x818e6c, 0.01);
function toneGradePreset() {
  const T = style.tone, w = T.warmth;
  return { label: 'Forest Kit · Tone Hutan', exposure: T.exposure, wb: [1 + 0.05 * w, 1, 1 - 0.07 * w], sat: T.saturation, contrast: 1 + T.contrast * 0.55, pivot: 0.45, black: 0.012,
    shadow: [-0.006, 0.004, 0.012], highlight: [0.02 * w, 0.012 * w, -0.012 * w], olive: 0, vignette: T.vignette * 0.42, grain: T.grain * 0.028 };
}
function syncTonePreset() {
  if (typeof TONE_PRESETS === 'undefined') return;
  TONE_PRESETS.forest_kit = toneGradePreset();
  const sel = document.getElementById('select-tone-preset');
  if (sel && !sel.querySelector('option[value=forest_kit]')) { const o = document.createElement('option'); o.value = 'forest_kit'; o.textContent = TONE_PRESETS.forest_kit.label; sel.appendChild(o); }
  if (window.PandoraTone && PandoraTone.preset === 'forest_kit') PandoraTone.set('forest_kit');
}
syncTonePreset();
function applySunDir() {
  const T = style.tone, az = document.getElementById('slider-azimuth'), el = document.getElementById('slider-elevation');
  if (!az || !el) return;
  let a = 180 - T.sunAz * 180 / Math.PI; a = ((a % 360) + 360) % 360;
  az.value = Math.round(a); el.value = Math.round(T.sunEl * 180 / Math.PI);
  if (typeof updateSunPosition === 'function') updateSunPosition();
}
let prevExposure = null;
function setMapTone(on) {
  if (!!on === mapTone) return;
  mapTone = !!on;
  if (mapTone) prevExposure = renderer.toneMappingExposure; else if (prevExposure != null) { renderer.toneMappingExposure = prevExposure; prevExposure = null; }
  if (mapTone) { applySunDir(); syncTonePreset(); if (window.PandoraTone && style.tone.grade) PandoraTone.set('forest_kit', 1); }
  else {
    if (window.PandoraTone && PandoraTone.preset === 'forest_kit') PandoraTone.set('off');
    const sel = document.getElementById('select-sky-preset');
    if (typeof applySkyPreset === 'function' && sel) applySkyPreset(sel.value);
    if (window.PandoraMapFog) PandoraMapFog.apply();
  }
}
function tickTone() {
  if (!mapTone) return;
  const T = style.tone;
  if (typeof sunLight !== 'undefined') { sunLight.color.set(T.sunCol); sunLight.intensity = T.sunInt * 0.62; }
  if (typeof hemiLight !== 'undefined') { hemiLight.color.set(T.hemiSky); hemiLight.groundColor.set(T.hemiGround); hemiLight.intensity = T.ambient * 1.45; }
  if (typeof ambientLight !== 'undefined') ambientLight.intensity = T.ambient * 0.2;
  if (typeof skyMat !== 'undefined' && skyMat.uniforms) {
    const su = skyMat.uniforms;
    if (su.uTopColor) su.uTopColor.value.set(T.skyZen);
    if (su.uMidColor) su.uMidColor.value.set(T.skyHor);
    if (su.uBottomColor) su.uBottomColor.value.set(T.skyHor);
    if (su.uSunColor) su.uSunColor.value.set(T.sunCol);
  }
  if (scene.background && scene.background.isColor) scene.background.set(T.skyHor);
  mapFog.color.set(T.fogCol); mapFog.density = T.fog * 0.75;
  if (T.fog > 0.0005) { if (scene.fog !== mapFog) scene.fog = mapFog; } else if (scene.fog === mapFog) scene.fog = null;
  renderer.toneMappingExposure = T.grade ? 1 : T.exposure;
}

/* ---------------- aset & gaya ---------------- */
function ensureAssets() {
  if (ready) return Promise.resolve();
  if (loadP) return loadP;
  setStatus('Memuat aset Forest (tekstur scan & batu)…');
  loadP = FC.loadAssets(t => setStatus(t)).then(async tex => {
    TEX = tex; KIT = FC.createMaterials(TEX); MAT = KIT.MAT;
    syncHeightmap(true);
    KIT.applyStyle(style); applyWaterStyle();
    await KIT.applyTextures(style.textures);
    ready = true; setStatus(''); try { refreshTex(); } catch (e) { /* panel belum ada */ }
    if (pendingLoad) { const d = pendingLoad; pendingLoad = null; restoreData(d); }
    else rebuildAll(false);
  }).catch(err => { console.error('[ForestKit]', err); setStatus('Gagal memuat aset Forest: ' + err.message, true); loadP = null; throw err; });
  return loadP;
}
function applyWaterStyle() {
  if (!waterMat) return;
  const W = style.water, u = waterMat.uniforms;
  u.uDeep.value.copy(lin(W.deep)); u.uMurk.value.copy(lin(W.murk)); u.uClarity.value = W.clarity; u.uTurb.value = W.turbidity;
  u.uRipple.value = W.ripple; u.uRSpd.value = W.rippleSpd; u.uReflStr.value = W.reflStr; u.uGlint.value = W.glint; u.uRefr.value = W.refract;
}
// Parameter yang mengubah bentuk objek (bangun ulang); selebihnya cukup uniform
const SHAPE_PATHS = /^(trees\.(hMin|hMax|rMin|rMax|branches|branchLen|crown|lean|leafDensity|leafSize|leafVar)|pines\.(hMin|hMax|rMin|rMax|whorls|branchLen|droop|crown|needleDensity|needleSize|needleVar|deadBranches)|shrubs\.(height|spread|stems|leafDensity|leafSize)|ferns\.(size|fronds)|grass\.(height|width|dry|shore)|rocks\.embed)$/;
let rbTimer = 0;
function setStyle(path, value) {
  const ks = path.split('.'); let o = style; for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]]; o[ks[ks.length - 1]] = value;
  if (KIT) KIT.applyStyle(style);
  applyWaterStyle();
  if (path.startsWith('tone.')) { syncTonePreset(); if (mapTone && (path === 'tone.sunAz' || path === 'tone.sunEl')) applySunDir(); if (mapTone && path === 'tone.grade' && window.PandoraTone) PandoraTone.set(value ? 'forest_kit' : 'off', 1); }
  if (path === 'water.on') rebuildPonds();
  if (SHAPE_PATHS.test(path)) { clearTimeout(rbTimer); rbTimer = setTimeout(() => rebuildAll(/^(trees|pines|shrubs|ferns)\./.test(path)), 380); }
}
function setStyleAll(p) {
  style = FC.withDefaults(p);
  if (KIT) { KIT.applyStyle(style); KIT.applyTextures(style.textures); }
  applyWaterStyle(); syncTonePreset(); if (mapTone) applySunDir();
  if (ready) rebuildAll(true);
}

/* ---------------- data (simpan / muat / undo) ---------------- */
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
function allItems() { const out = []; for (const c of chunks.values()) for (const it of c.items) out.push(it); return out; }
function allGrass() { let n = 0; for (const c of chunks.values()) n += c.grass.length; const f = new Float32Array(n); let o = 0; for (const c of chunks.values()) { f.set(c.grass, o); o += c.grass.length; } return f; }
const cleanItem = it => { const o = { t: it.t, x: +it.x.toFixed(2), z: +it.z.toFixed(2), s: +it.s.toFixed(3), r: +(it.r || 0).toFixed(3), k: it.k }; if (it.m) { o.m = it.m; o.p = it.p | 0; } if (it.e) o.e = it.e; return o; };
function hasContent() { return ponds.length > 0 || paintUsed || [...chunks.values()].some(c => c.items.length || c.grass.length); }
function serialize() {
  if (!hasContent() && !mapTone && JSON.stringify(style) === JSON.stringify(FC.DEFAULTS)) return null;
  const g = allGrass(), q = new Int16Array(g.length); for (let i = 0; i < g.length; i++) q[i] = Math.round(g[i] * 20);
  let paintPng = null;
  if (paintUsed && paint) {
    const c = document.createElement('canvas'); c.width = c.height = MN; const x = c.getContext('2d'), id = x.createImageData(MN, MN);
    for (let i = 0; i < MN * MN; i++) { id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = paint[i]; id.data[i * 4 + 3] = 255; }
    x.putImageData(id, 0, 0); paintPng = c.toDataURL('image/png');
  }
  return { v: 1, style: FC.clone(style), mapTone, items: allItems().map(cleanItem), grass: q.length ? b64(new Uint8Array(q.buffer)) : '',
    ponds: ponds.map(p => ({ x: +p.x.toFixed(2), z: +p.z.toFixed(2), r: +p.r.toFixed(2), d: +p.d.toFixed(2), L: +p.L.toFixed(3), k: p.k })),
    paint: paintPng ? { n: MN, size: gs(), png: paintPng } : null };
}
function clearAll() {
  for (const c of chunks.values()) disposeGroup(c.group);
  chunks.clear(); grassHash = new Set(); genCache = new WeakMap();
  for (const p of ponds) if (p.mesh) { p.mesh.geometry.dispose(); waterGroup.remove(p.mesh); }
  ponds.length = 0;
  if (paint) paint.fill(0); paintUsed = false;
  for (const m of paintTiles.values()) { m.geometry.dispose(); paintGroup.remove(m); } paintTiles.clear();
}
function addItem(it) { chunk(keyOf(it.x, it.z)).items.push(it); chunk(keyOf(it.x, it.z)).dirty = true; }
const gKey = (x, z) => Math.round(x * 4) * 100003 + Math.round(z * 4);
function addGrass(x, z) { const c = chunk(keyOf(x, z)); c.grass.push(x, z); c.dirty = true; grassHash.add(gKey(x, z)); }
function restoreData(d) {
  clearAll();
  style = FC.withDefaults(d && d.style);
  if (KIT) { KIT.applyStyle(style); KIT.applyTextures(style.textures); }
  applyWaterStyle(); syncTonePreset();
  if (d) {
    (d.items || []).forEach(it => addItem(Object.assign({}, it)));
    if (d.grass) {
      const g = d.grass instanceof Float32Array ? d.grass : (() => { const u = unb64(d.grass), q = new Int16Array(u.buffer, 0, u.length >> 1), f = new Float32Array(q.length); for (let i = 0; i < q.length; i++) f[i] = q[i] / 20; return f; })();
      for (let i = 0; i < g.length; i += 2) addGrass(g[i], g[i + 1]);
    }
    (d.ponds || []).forEach(p => ponds.push(Object.assign({}, p, { mesh: null })));
  }
  ensureMask();
  const done = () => { if (ready) { rebuildMask(); rebuildPaintTiles(); } };
  if (d && d.paintRaw) { paint.set(d.paintRaw.length === paint.length ? d.paintRaw : new Uint8Array(paint.length)); paintUsed = true; }
  else if (d && d.paint && d.paint.png) {
    const img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = MN; const x = c.getContext('2d'); x.drawImage(img, 0, 0, MN, MN); const id = x.getImageData(0, 0, MN, MN).data; for (let i = 0; i < MN * MN; i++) paint[i] = id[i * 4]; paintUsed = true; done(); };
    img.src = d.paint.png;
  }
  if (ready) rebuildAll(false);
  if (d && d.mapTone !== undefined && d.mapTone !== mapTone) setMapTone(d.mapTone);
  syncUI();
}
function load(d) {
  if (!d || !(d.items && d.items.length || d.grass || (d.ponds && d.ponds.length) || d.paint || d.mapTone)) {
    pendingLoad = null; restoreData(d || null); if (mapTone && !(d && d.mapTone)) setMapTone(false); return;
  }
  if (ready) restoreData(d);
  else { pendingLoad = d; restoreData(Object.assign({}, d, { items: [], grass: '', ponds: [], paint: null })); pendingLoad = d; ensureAssets().catch(() => {}); }
}
function capture() {
  return { style: FC.clone(style), mapTone, items: allItems().map(cleanItem), grass: allGrass(), ponds: ponds.map(p => ({ x: p.x, z: p.z, r: p.r, d: p.d, L: p.L, k: p.k })),
    paintRaw: paintUsed && paint ? paint.slice() : null };
}
function restore(s) { if (s === undefined) return; if (!s) { load(null); return; } if (ready) restoreData(s); else load(s); }

/* ---------------- kuas ---------------- */
const TOOLS = [
  ['off', 'Off', '⦸'], ['tree', 'Pohon', '🌳'], ['pine', 'Pinus', '🌲'], ['shrub', 'Semak', '🌿'], ['fern', 'Pakis', '🌱'], ['rock', 'Batu scan', '🪨'], ['pebble', 'Kerikil', '◦'],
  ['grass', 'Rumput foto', '🌾'], ['log', 'Kayu tumbang', '🪵'], ['pond', 'Kolam', '💧'], ['ground', 'Tanah hutan', '🟫'], ['forest', 'Hutan otomatis', '🏞️'], ['erase', 'Hapus', '✖']
];
const TOOL_DEF = {
  tree:   { radius: 6, density: 0.5, scale: 0.6 }, pine: { radius: 6, density: 0.5, scale: 0.7 }, shrub: { radius: 4, density: 0.5, scale: 1 }, fern: { radius: 3, density: 0.6, scale: 1 },
  rock:   { radius: 3, density: 0.3, scale: 1.6, model: 'random' }, pebble: { radius: 2, density: 0.5, scale: 1 }, grass: { radius: 3, density: 0.8, scale: 1 },
  log:    { radius: 2, density: 1, scale: 1 }, pond: { radius: 5, density: 1, scale: 1, depth: 1.75 }, ground: { radius: 4, density: 0.6, scale: 1 },
  forest: { radius: 12, density: 0.5, scale: 0.6, pineMix: 0.3 }, erase: { radius: 3, density: 1, scale: 1 }
};
const SPACING = { tree: 4.2, pine: 3.6, shrub: 1.5, fern: 0.8, rock: 1.6, pebble: 0.35 };
let tool = 'off', autoGround = true;
const toolState = FC.clone(TOOL_DEF);
try { const s = JSON.parse(localStorage.getItem('pandora.forestkit.tools') || 'null'); if (s) for (const k in s) Object.assign(toolState[k] || {}, s[k]); const a = localStorage.getItem('pandora.forestkit.autoground'); if (a !== null) autoGround = a === '1'; } catch (e) { /* abaikan */ }
const saveTools = () => { try { localStorage.setItem('pandora.forestkit.tools', JSON.stringify(toolState)); localStorage.setItem('pandora.forestkit.autoground', autoGround ? '1' : '0'); } catch (e) { /* abaikan */ } };
const playing = () => typeof isPlayMode !== 'undefined' && isPlayMode;
const isActive = () => tool !== 'off' && !playing();
function setTool(t) {
  if (!TOOL_DEF[t] && t !== 'off') t = 'off';
  if (t === tool) { syncToolUI(); return; }
  tool = t;
  if (t !== 'off') {
    if (typeof unsetOtherTools === 'function') unsetOtherTools('forest');
    ensureAssets().catch(() => {});
  } else reticle.visible = false;
  if (typeof updateToolControlsState === 'function') updateToolControlsState();
  if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
  syncToolUI();
}
function nearestDist(x, z, t) {
  let best = 1e9; const cx = Math.floor(x / CH), cz = Math.floor(z / CH);
  for (let j = cz - 1; j <= cz + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
    const c = chunks.get(i + ',' + j); if (!c) continue;
    for (const it of c.items) if (it.t === t || (t === 'any' && it.t !== 'fern')) { const d = Math.hypot(it.x - x, it.z - z) - (t === 'any' ? it.s * (it.t === 'tree' || it.t === 'pine' ? 0.7 : it.t === 'rock' ? 0.45 : 0.4) : 0); if (d < best) best = d; }
  }
  return best;
}
function tryPlace(t, x, z, scale) {
  if (!inMap(x, z) || inPond(x, z, t === 'pebble' ? 0.95 : 1.15)) return false;
  const sp = SPACING[t] * (t === 'rock' ? scale : Math.sqrt(scale));
  if (nearestDist(x, z, t) < sp) return false;
  if ((t === 'tree' || t === 'pine' || t === 'rock') && nearestDist(x, z, 'any') < (t === 'rock' ? 0.4 : 1.2) * scale) return false;
  const it = { t, x, z, s: scale * R(0.78, 1.25), r: R(0, 6.283), k: (Math.random() * 2147483647) | 0 };
  if (t === 'rock' || t === 'pebble') {
    const M = toolState.rock.model;
    const pool = t === 'pebble' ? ['rock_moss_set_01', 'rock_moss_set_02'] : (M && M !== 'random' ? [M] : FC.ROCK_MODELS);
    it.m = pool[(Math.random() * pool.length) | 0];
    const parts = TEX.models[it.m]; it.p = (Math.random() * parts.length) | 0;
    if (t === 'pebble') { it.t = 'rock'; it.s = R(0.12, 0.45) * scale; it.e = 0.08; }
  }
  addItem(it);
  if (autoGround && t !== 'pebble') paintDab(x, z, (t === 'tree' || t === 'pine' ? 3.2 : t === 'rock' ? it.s * 0.9 : 1.4) * Math.sqrt(scale), 0.55, false, true);
  return true;
}
function scatter(t, cx, cz, rad, dens, scale) {
  const area = Math.PI * rad * rad, sp = SPACING[t] * (t === 'rock' ? scale : Math.sqrt(scale));
  const n = Math.max(1, Math.round(area / (sp * sp) * dens * 0.35));
  let placed = 0;
  for (let i = 0; i < n * 3 && placed < n; i++) {
    const a = R(0, 6.283), r = Math.sqrt(Math.random()) * rad;
    if (tryPlace(t, cx + Math.cos(a) * r, cz + Math.sin(a) * r, scale)) placed++;
  }
  return placed;
}
function grassDab(cx, cz, rad, dens) {
  const step = 0.34 / Math.sqrt(Math.max(0.15, Math.min(dens * style.grass.density, 2)));
  let n = 0;
  for (let gx = cx - rad; gx < cx + rad; gx += step) for (let gz = cz - rad; gz < cz + rad; gz += step) {
    const x = gx + R(-step / 2, step / 2), z = gz + R(-step / 2, step / 2), d = Math.hypot(x - cx, z - cz) / rad;
    if (d > 1 || Math.random() > (1 - d * d) * 1.15 || !inMap(x, z) || inPond(x, z, 0.97)) continue;
    if (grassHash.has(gKey(x, z))) continue;
    if (nearestDist(x, z, 'any') < 0.25) continue;
    addGrass(x, z); n++;
  }
  if (n && autoGround) paintDab(cx, cz, rad * 0.9, 0.35, false, true);
  return n;
}
function paintDab(cx, cz, rad, amt, erase, soft) {
  if (!paint) ensureMask();
  const i0 = Math.max(0, Math.floor(px(cx - rad))), i1 = Math.min(MN - 1, Math.ceil(px(cx + rad)));
  const j0 = Math.max(0, Math.floor(px(cz - rad))), j1 = Math.min(MN - 1, Math.ceil(px(cz + rad)));
  const o = -gs() / 2, cs = gs() / MN;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = o + (i + 0.5) * cs, z = o + (j + 0.5) * cs, d = Math.hypot(x - cx, z - cz) / rad;
    if (d >= 1) continue;
    const f = (1 - FC.smoothstep(soft ? 0.2 : 0.55, 1, d)) * amt * 255, k = j * MN + i;
    paint[k] = erase ? Math.max(0, paint[k] - f) : Math.max(paint[k], Math.min(255, paint[k] + f * 0.5));
    maskData[k * 4 + 2] = paint[k];
  }
  if (!erase) paintUsed = true;
  U.mask.value.needsUpdate = true;
  const t0 = Math.floor((cx - rad) / TILE), t1 = Math.floor((cx + rad) / TILE), s0 = Math.floor((cz - rad) / TILE), s1 = Math.floor((cz + rad) / TILE);
  for (let tz = s0; tz <= s1; tz++) for (let tx = t0; tx <= t1; tx++) pendingTiles.add(tx + ',' + tz);
}
const pendingTiles = new Set();
function flushTiles() { for (const k of pendingTiles) { const [tx, tz] = k.split(',').map(Number); buildPaintTile(tx, tz); } pendingTiles.clear(); }
function eraseAt(cx, cz, rad, only) {
  let n = 0; const i0 = Math.floor((cx - rad) / CH), i1 = Math.floor((cx + rad) / CH), j0 = Math.floor((cz - rad) / CH), j1 = Math.floor((cz + rad) / CH);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const c = chunks.get(i + ',' + j); if (!c) continue;
    const keep = c.items.filter(it => { const hit = Math.hypot(it.x - cx, it.z - cz) < rad && (!only || only === it.t || (only === 'pebble' && it.t === 'rock' && it.s < 0.5)); if (hit) n++; return !hit; });
    if (keep.length !== c.items.length) { c.items = keep; c.dirty = true; }
    if (!only || only === 'grass') {
      const g = []; for (let k = 0; k < c.grass.length; k += 2) { if (Math.hypot(c.grass[k] - cx, c.grass[k + 1] - cz) < rad) { grassHash.delete(gKey(c.grass[k], c.grass[k + 1])); n++; } else g.push(c.grass[k], c.grass[k + 1]); }
      if (g.length !== c.grass.length) { c.grass = g; c.dirty = true; }
    }
  }
  if (!only || only === 'pond') for (let i = ponds.length - 1; i >= 0; i--) if (Math.hypot(ponds[i].x - cx, ponds[i].z - cz) < Math.max(rad, ponds[i].r * 0.5)) { const p = ponds.splice(i, 1)[0]; if (p.mesh) { p.mesh.geometry.dispose(); waterGroup.remove(p.mesh); } n++; }
  if (!only || only === 'ground') paintDab(cx, cz, rad, 1, true, false);
  return n;
}
function dab(x, z, right) {
  const st = toolState[tool], rad = st.radius;
  if (tool === 'erase' || right) {
    const only = tool === 'erase' ? null : tool === 'forest' ? null : tool;
    eraseAt(x, z, rad, only); scheduleFlush(); return;
  }
  switch (tool) {
    case 'tree': case 'pine': case 'shrub': case 'fern': case 'rock': case 'pebble': scatter(tool, x, z, rad, st.density, st.scale); break;
    case 'grass': grassDab(x, z, rad, st.density); break;
    case 'ground': paintDab(x, z, rad, st.density, false, false); break;
    case 'forest': {
      const s = st.scale, d = st.density;
      const pm = st.pineMix == null ? 0.3 : st.pineMix;
      if (pm < 1) scatter('tree', x, z, rad, d * 0.8 * (1 - pm), s);
      if (pm > 0) scatter('pine', x, z, rad, d * 0.8 * Math.max(pm, 0.15), s * 1.15);
      scatter('shrub', x, z, rad, d * 0.45, 1);
      scatter('fern', x, z, rad, d * 0.35, 1);
      if (Math.random() < d) scatter('rock', x, z, rad, d * 0.06, R(0.9, 2.4));
      for (let i = 0; i < 3; i++) { const a = R(0, 6.28), r = R(0, rad * 0.8); if (FC.fbm2((x + Math.cos(a) * r) * 0.07 + 3, (z + Math.sin(a) * r) * 0.07, 3) > 0.45) grassDab(x + Math.cos(a) * r, z + Math.sin(a) * r, rad * 0.3, d); }
      paintDab(x, z, rad * 0.95, 0.5, false, true);
      break;
    }
    case 'log': { const it = { t: 'log', x, z, s: st.scale * R(0.85, 1.15), r: R(0, 6.283), k: (Math.random() * 2147483647) | 0 }; addItem(it); if (autoGround) paintDab(x, z, 4 * it.s, 0.5, false, true); break; }
    case 'pond': {
      const p = { x, z, r: rad, d: st.depth || 1.75, L: 0, k: (Math.random() * 99999) | 0, mesh: null };
      carvePond(p); ponds.push(p);
      for (const c of chunks.values()) c.dirty = true;
      if (autoGround) paintDab(x, z, rad * 1.9, 0.6, false, true);
      rebuildPonds();
      break;
    }
  }
  scheduleFlush(tool === 'tree' || tool === 'pine' || tool === 'forest' ? 200 : 90);
}

/* ---------------- input (fase capture, mendahului kuas lama & OrbitControls) ---------------- */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let hit = null, painting = false, rightBtn = false, last = null, stroke = false;
const reticle = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(65 * 3), 3)),
  new THREE.LineBasicMaterial({ color: 0x9be37a, depthTest: false, transparent: true, opacity: 0.9 }));
reticle.renderOrder = 1005; reticle.frustumCulled = false; reticle.visible = false; scene.add(reticle);
function updateHit(e) {
  if (typeof updateMouseCoords === 'function') updateMouseCoords(e, ndc);
  ray.setFromCamera(ndc, camera);
  const t = typeof raycastTerrainHeightfield === 'function' ? raycastTerrainHeightfield(ray.ray.origin, ray.ray.direction, 0, 5000) : null;
  hit = t == null ? null : ray.ray.origin.clone().addScaledVector(ray.ray.direction, t);
  drawReticle();
}
function drawReticle() {
  if (!hit || !isActive()) { reticle.visible = false; return; }
  const rad = toolState[tool].radius, p = reticle.geometry.attributes.position;
  for (let i = 0; i <= 64; i++) { const a = i / 64 * 6.2832, x = hit.x + Math.cos(a) * rad, z = hit.z + Math.sin(a) * rad; p.setXYZ(i, x, hAt(x, z) + 0.12, z); }
  p.needsUpdate = true; reticle.geometry.computeBoundingSphere();
  reticle.material.color.set(tool === 'erase' || rightBtn ? 0xff6b6b : tool === 'ground' ? 0xd7a15c : 0x9be37a);
  reticle.visible = true;
}
function onDown(e) {
  if (!isActive() || e.target !== renderer.domElement || e.altKey) return;
  if (e.button !== 0 && e.button !== 2) return;
  e.stopPropagation(); e.preventDefault();
  if (!ready) { ensureAssets().catch(() => {}); return; }
  updateHit(e); if (!hit) return;
  if (typeof saveState === 'function') saveState();
  rightBtn = e.button === 2; painting = !(tool === 'log' || tool === 'pond') || rightBtn; stroke = true;
  dab(hit.x, hit.z, rightBtn); last = hit.clone();
  if (renderer.domElement.setPointerCapture && e.pointerId !== undefined) { try { renderer.domElement.setPointerCapture(e.pointerId); } catch (err) { /* abaikan */ } }
}
function onMove(e) {
  if (!isActive()) return;
  if (e.target !== renderer.domElement && !painting) return;
  updateHit(e);
  if (painting && hit && last) {
    const st = toolState[tool], step = tool === 'ground' || tool === 'erase' || rightBtn ? st.radius * 0.25 : tool === 'grass' ? st.radius * 0.5 : st.radius * 0.6;
    if (hit.distanceTo(last) >= step) { dab(hit.x, hit.z, rightBtn); last.copy(hit); }
  }
}
function onUp() { if (!stroke) return; stroke = false; painting = false; rightBtn = false; flushTiles(); flush(false); drawReticle(); }
function onMouseDown(e) { if (isActive() && e.target === renderer.domElement && !e.altKey && (e.button === 0 || e.button === 2)) e.stopPropagation(); }
if (IS_EDITOR) {
  window.addEventListener('pointerdown', onDown, true);
  window.addEventListener('mousedown', onMouseDown, true);
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onUp, true);
  renderer.domElement.addEventListener('contextmenu', e => { if (isActive()) e.preventDefault(); });
  renderer.domElement.addEventListener('pointerleave', () => { if (!painting) { hit = null; reticle.visible = false; } });
  window.addEventListener('keydown', e => {
    if (!isActive()) return;
    const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (e.key === '[' || e.key === ']') { const st = toolState[tool]; st.radius = Math.max(0.5, Math.min(40, st.radius * (e.key === ']' ? 1.15 : 1 / 1.15))); saveTools(); syncToolUI(); drawReticle(); }
    if (e.key === 'Escape') setTool('off');
  });
}

/* ---------------- tabrakan karakter ---------------- */
function collideCircle(x, z, y, r) {
  if (!ready) return null;
  let dx = 0, dz = 0; const cx = Math.floor(x / CH), cz = Math.floor(z / CH);
  for (let j = cz - 1; j <= cz + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
    const c = chunks.get(i + ',' + j); if (!c) continue;
    for (const it of c.items) {
      let rr = 0;
      if (it.t === 'tree' || it.t === 'pine') { const g = genCache.get(it); rr = (g ? g.r0 : 0.35 * it.s) * 1.15; }
      else if (it.t === 'rock') { if (it.s < 0.7) continue; const part = rockPart(it), sc = it.s / Math.max(part.size.x, part.size.z), top = hAt(it.x, it.z) + part.size.y * sc * (1 - style.rocks.embed); if (top < y + 0.45) continue; rr = it.s * 0.42; }
      else if (it.t === 'log') {
        const ax = Math.cos(it.r || 0), az = -Math.sin(it.r || 0), L = 3.75 * it.s, qx = x - it.x, qz = z - it.z, t = Math.max(-L, Math.min(L, qx * ax + qz * az));
        const ex = x + dx - (it.x + ax * t), ez = z + dz - (it.z + az * t), d = Math.hypot(ex, ez), m = 0.5 * it.s + r;
        if (d < m && d > 1e-4 && hAt(x, z) + 0.9 * it.s > y) { dx += ex / d * (m - d); dz += ez / d * (m - d); }
        continue;
      } else continue;
      const ex = x + dx - it.x, ez = z + dz - it.z, d = Math.hypot(ex, ez), m = rr + r;
      if (d < m && d > 1e-4) { dx += ex / d * (m - d); dz += ez / d * (m - d); }
    }
  }
  return dx || dz ? { dx, dz } : null;
}

/* ---------------- loop ---------------- */
let lastStats = '';
function tick(now, dt) {
  try { tickInner(now, dt); } catch (err) { if (!tick._warned) { tick._warned = true; console.warn('[ForestKit] tick', err); } }
}
function tickInner(now, dt) {
  installPost();
  tickTone();
  if (!ready) return;
  U.time.value += Math.min(dt || 0.016, 0.1);
  // Cahaya map Pandora jauh lebih rata & terang (ambient + hemisphere besar) dibanding Forest Studio:
  // dedaunan disesuaikan ke energi cahaya sekitar agar tidak pucat & kontras berlebih
  if (typeof sunLight !== 'undefined' && typeof hemiLight !== 'undefined') {
    const E = sunLight.intensity * 0.35 + hemiLight.intensity * 0.6 + (typeof ambientLight !== 'undefined' ? ambientLight.intensity * 0.8 : 0);
    const k = Math.min(1, Math.max(0.5, 1.2 / Math.max(0.3, E)));
    U.folEnv.value += (k - U.folEnv.value) * 0.2; U.translEnv.value = U.folEnv.value; U.folSatEnv.value = 1 + (1 - U.folEnv.value) * 0.9;
  }
  if (typeof sunLight !== 'undefined') {
    const sd = _view.copy(sunLight.position).sub(sunLight.target.position).normalize();
    U.sunView.value.copy(sd).transformDirection(camera.matrixWorldInverse);
    if (waterMat) { waterMat.uniforms.uSun.value.copy(sd); waterMat.uniforms.uSunCol.value.copy(sunLight.color).multiplyScalar(sunLight.intensity * 0.6); }
  }
  if (waterMat && typeof skyMat !== 'undefined' && skyMat.uniforms && skyMat.uniforms.uMidColor) waterMat.uniforms.uSky.value.copy(skyMat.uniforms.uMidColor.value);
  // medan berubah (sculpt, undo, ukuran map): heightmap, objek & lapisan tanah ikut
  const pos = typeof groundGeo !== 'undefined' ? groundGeo.attributes.position : null;
  if (pos && (pos !== hmAttr || pos.version !== hmVersion || gs() !== hmSize)) { if (!terrainDirtyAt) terrainDirtyAt = now; }
  if (terrainDirtyAt && now - terrainDirtyAt > 350 && !(typeof isMouseDown !== 'undefined' && isMouseDown)) {
    terrainDirtyAt = 0;
    const sized = gs() !== hmSize;
    if (syncHeightmap(false)) { for (const p of ponds) if (p.mesh) p.mesh.position.y = p.L; rebuildAll(false); if (sized) rebuildMask(); }
  }
  // kolam: efek basah tepi untuk kolam terdekat, pantulan untuk yang terlihat
  let best = null, bd = 1e9; _cp.setFromMatrixPosition(camera.matrixWorld);
  if (ponds.length && waterGroup.visible) {
    _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _fr.setFromProjectionMatrix(_pm);
    for (const p of ponds) { if (!p.mesh || !p.mesh.material.uniforms) continue; p.mesh.material.uniforms.uReflOn.value = 0; _sph.center.set(p.x, p.L, p.z); _sph.radius = p.r * 1.9; if (!_fr.intersectsSphere(_sph)) continue; const d = _cp.distanceTo(_sph.center); if (d < bd) { bd = d; best = p; } }
    if (best) U.pond.value.set(best.x, best.z, best.r * 1.25, best.L);
    if (best && style.water.reflect && bd < 160) {
      if ((reflFrame++ & 1) === 0) best._reflOk = renderReflection(best);
      if (best._reflOk) { best.mesh.material.uniforms.uReflOn.value = 1; best.mesh.material.uniforms.tRefl.value = reflRT.texture; }
    }
  } else U.pond.value.set(0, 0, 0, -999);
}

/* ---------------- efek layar hutan di map: AO, sinar matahari, bloom ----------------
   Semua jalur render Pandora (layar biasa, tone grading, efek layar game) memanggil renderSceneTo(target).
   Saat aktif, scene dirender dulu ke target sendiri (warna + depth), lalu AO, god rays, dan bloom
   digabung dan hasilnya diteruskan ke target asli, jadi grading & efek Pandora tetap berlaku di atasnya. */
const POSTFX = { rt: null, aoRT: null, bA: null, bB: null, quad: null, orig: null, installed: false, failed: false };
const FSV = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const LIN_GLSL = 'uniform float uNear, uFar; float lin(float d){ return uNear*uFar/(uFar-d*(uFar-uNear)); }';
function postMat(fs, uniforms) { return new THREE.ShaderMaterial({ vertexShader: FSV, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, toneMapped: false, extensions: { derivatives: true } }); }
function postSetup() {
  const q = new THREE.BufferGeometry();
  q.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
  q.setAttribute('uv', new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
  const mesh = new THREE.Mesh(q, null); mesh.frustumCulled = false;
  const qs = new THREE.Scene(); qs.add(mesh);
  const ao = postMat(`uniform sampler2D tDepth; uniform mat4 uProj, uProjInv; uniform vec2 uRes; uniform float uRadius, uInt; varying vec2 vUv;
    vec3 vpos(vec2 uv){ float d=texture2D(tDepth,uv).x; vec4 p=uProjInv*vec4(uv*2.-1.,d*2.-1.,1.); return p.xyz/p.w; }
    void main(){
      vec3 P=vpos(vUv); if(-P.z>220.){ gl_FragColor=vec4(1.); return; }
      vec3 N=normalize(cross(dFdx(P),dFdy(P)));
      float rnd=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
      float rs=uRadius*uProj[1][1]/(-P.z)*0.5, aspect=uRes.x/uRes.y, occ=0.;
      for(int i=0;i<12;i++){
        float fi=float(i), a=(fi+rnd)*2.39996, r=rs*(fi+0.5+rnd)/12.;
        vec3 S=vpos(vUv+vec2(cos(a)/aspect,sin(a))*r); vec3 v=S-P; float vv=dot(v,v);
        float f=max(0.,1.-vv/(uRadius*uRadius));
        occ+=max(0.,dot(v,N)-0.002*(-P.z))/(vv+0.05)*f;
      }
      gl_FragColor=vec4(vec3(clamp(1.-uInt*uRadius*0.5*occ/12.,0.,1.)),1.);
    }`, { tDepth: { value: null }, uProj: { value: null }, uProjInv: { value: null }, uRes: { value: new THREE.Vector2() }, uRadius: { value: 1 }, uInt: { value: 1.6 } });
  const bright = postMat(`uniform sampler2D tColor; uniform float uThr; varying vec2 vUv;
    void main(){ vec3 c=texture2D(tColor,vUv).rgb; float l=dot(c,vec3(0.2126,0.7152,0.0722)); gl_FragColor=vec4(c*smoothstep(uThr,uThr+0.18,l),1.); }`,
    { tColor: { value: null }, uThr: { value: 0.8 } });
  const blur = postMat(`uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
    void main(){ vec4 s=texture2D(tSrc,vUv)*0.227;
      s+=(texture2D(tSrc,vUv+uDir*1.385)+texture2D(tSrc,vUv-uDir*1.385))*0.316;
      s+=(texture2D(tSrc,vUv+uDir*3.231)+texture2D(tSrc,vUv-uDir*3.231))*0.070; gl_FragColor=s; }`,
    { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });
  const comp = postMat(`uniform sampler2D tColor, tDepth, tAO, tBloom; uniform vec2 uAORes, uSunUV; uniform vec3 uSunCol;
    uniform float uAOOn, uAOAmt, uGodOn, uGodStr, uSunVis, uBloomOn, uBloomStr; varying vec2 vUv; ${LIN_GLSL}
    void main(){
      vec4 base=texture2D(tColor,vUv); vec3 c=base.rgb;
      if(uAOOn>.5){
        float ao=0., ws=0., cz=lin(texture2D(tDepth,vUv).x); vec2 t=1./uAORes;
        for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++){
          vec2 o=vUv+vec2(x,y)*t; float sz=lin(texture2D(tDepth,o).x);
          float w=exp(-abs(sz-cz)/(cz*0.015+0.02)); ao+=texture2D(tAO,o).r*w; ws+=w; }
        c*=mix(1.0, ao/max(ws,1e-4), uAOAmt);
      }
      if(uGodOn>.5 && uSunVis>0.){
        vec2 d=(vUv-uSunUV)*(0.9/40.); vec2 st=vUv; float w=1., acc=0.;
        st-=d*fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
        for(int i=0;i<40;i++){ st-=d; float m=texture2D(tDepth,clamp(st,0.,1.)).x>0.99995?1.:0.; acc+=m*w; w*=0.965; }
        c+=uSunCol*(acc/40.)*uSunVis*uGodStr;
      }
      if(uBloomOn>.5) c=1.0-(1.0-c)*(1.0-clamp(texture2D(tBloom,vUv).rgb*uBloomStr,0.,1.));
      gl_FragColor=vec4(c,base.a);
    }`, { tColor: { value: null }, tDepth: { value: null }, tAO: { value: null }, tBloom: { value: null }, uAORes: { value: new THREE.Vector2() }, uSunUV: { value: new THREE.Vector2() },
    uSunCol: { value: new THREE.Color() }, uAOOn: { value: 1 }, uAOAmt: { value: 0.85 }, uGodOn: { value: 1 }, uGodStr: { value: 0.4 }, uSunVis: { value: 0 }, uBloomOn: { value: 1 }, uBloomStr: { value: 0.4 },
    uNear: { value: 0.1 }, uFar: { value: 1000 } });
  POSTFX.quad = { qs, mesh, cam: new THREE.Camera(), ao, bright, blur, comp };
}
function postTargets(w, h) {
  const P = POSTFX;
  if (P.rt && P.rt.width === w && P.rt.height === h) return;
  [P.rt, P.aoRT, P.bA, P.bB].forEach(t => t && t.dispose());
  P.rt = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, encoding: renderer.outputEncoding });
  P.rt.depthTexture = new THREE.DepthTexture(w, h); P.rt.depthTexture.type = THREE.UnsignedIntType;
  P.aoRT = new THREE.WebGLRenderTarget(Math.max(1, w >> 1), Math.max(1, h >> 1));
  P.bA = new THREE.WebGLRenderTarget(Math.max(1, w >> 2), Math.max(1, h >> 2));
  P.bB = new THREE.WebGLRenderTarget(Math.max(1, w >> 2), Math.max(1, h >> 2));
}
// Efek game Pandora (play mode, preset PC) sudah punya berkas cahaya & bloom sendiri: di sana cukup AO
const pandoraFxOn = () => !!(window.PandoraPostFX && PandoraPostFX.enabled && (() => { try { return PandoraPostFX.enabled(); } catch (e) { return false; } })());
function postActive() {
  const F = style.fx;
  return !POSTFX.failed && ready && F.mapPost && (F.ao || F.god || F.bloom) && (chunks.size > 0 || ponds.length > 0) && typeof camera !== 'undefined';
}
const _sunP = new THREE.Vector3(), _camD = new THREE.Vector3();
function postRender(target) {
  const P = POSTFX, F = style.fx, size = renderer.getDrawingBufferSize(new THREE.Vector2()), w = Math.max(1, size.x), h = Math.max(1, size.y);
  postTargets(w, h); if (!P.quad) postSetup();
  const Q = P.quad, prevAuto = renderer.autoClear;
  P.orig(P.rt);
  renderer.autoClear = true;
  const pass = (mat, rt) => { Q.mesh.material = mat; renderer.setRenderTarget(rt); renderer.render(Q.qs, Q.cam); };
  const gameFx = pandoraFxOn(), C = Q.comp.uniforms;
  C.tColor.value = P.rt.texture; C.tDepth.value = P.rt.depthTexture; C.uNear.value = camera.near; C.uFar.value = camera.far;
  C.uAOOn.value = F.ao ? 1 : 0;
  if (F.ao) {
    const A = Q.ao.uniforms; A.tDepth.value = P.rt.depthTexture; A.uProj.value = camera.projectionMatrix; A.uProjInv.value = camera.projectionMatrixInverse;
    A.uRes.value.set(P.aoRT.width, P.aoRT.height); A.uRadius.value = F.aoRadius; A.uInt.value = F.aoInt;
    pass(Q.ao, P.aoRT); C.tAO.value = P.aoRT.texture; C.uAORes.value.set(P.aoRT.width, P.aoRT.height);
  }
  C.uBloomOn.value = F.bloom && !gameFx ? 1 : 0;
  if (C.uBloomOn.value) {
    Q.bright.uniforms.tColor.value = P.rt.texture; Q.bright.uniforms.uThr.value = Math.min(0.97, Math.max(0.5, 0.8 + 0.08 * F.bloomThr)); pass(Q.bright, P.bA);
    const B = Q.blur.uniforms, sp = 0.6 + F.bloomRadius * 1.6;
    for (let i = 0; i < 2; i++) {
      B.tSrc.value = P.bA.texture; B.uDir.value.set(sp * (i + 1) / P.bA.width, 0); pass(Q.blur, P.bB);
      B.tSrc.value = P.bB.texture; B.uDir.value.set(0, sp * (i + 1) / P.bA.height); pass(Q.blur, P.bA);
    }
    C.tBloom.value = P.bA.texture; C.uBloomStr.value = F.bloomStr * 0.35;
  }
  C.uGodOn.value = 0;
  if (F.god && !gameFx && typeof sunLight !== 'undefined') {
    _sunP.copy(sunLight.position).sub(sunLight.target.position).normalize();
    camera.getWorldDirection(_camD);
    const facing = FC.smoothstep(0.05, 0.45, _sunP.dot(_camD));
    _sunP.multiplyScalar(camera.far * 0.8).add(camera.position).project(camera);
    const edge = 1 - FC.smoothstep(0.9, 1.6, Math.max(Math.abs(_sunP.x), Math.abs(_sunP.y)));
    if (facing * edge > 0.001) {
      C.uGodOn.value = 1; C.uSunVis.value = facing * edge; C.uGodStr.value = F.godStr * 0.55 * Math.min(1.4, sunLight.intensity / 2);
      C.uSunUV.value.set(_sunP.x * 0.5 + 0.5, _sunP.y * 0.5 + 0.5); C.uSunCol.value.copy(sunLight.color).lerp(new THREE.Color(1, 0.86, 0.6), 0.5);
    }
  }
  pass(Q.comp, target);
  renderer.autoClear = prevAuto;
}
function installPost() {
  if (POSTFX.installed || typeof window.renderSceneTo !== 'function') return;
  POSTFX.installed = true; POSTFX.orig = window.renderSceneTo;
  window.renderSceneTo = function (target) {
    if (!postActive()) return POSTFX.orig(target);
    try { postRender(target); }
    catch (err) { POSTFX.failed = true; console.warn('[ForestKit] efek layar dimatikan:', err); renderer.setRenderTarget(null); POSTFX.orig(target); }
  };
}

/* ---------------- panel Inspector (Map Editor) ---------------- */
const $ = id => document.getElementById(id);
let statusEl = null, statsEl = null;
function setStatus(t, err) { if (statusEl) { statusEl.textContent = t || ''; statusEl.hidden = !t; statusEl.classList.toggle('fk-err', !!err); } }
function refreshStats() {
  if (!statsEl) return;
  const n = { tree: 0, pine: 0, shrub: 0, fern: 0, rock: 0, log: 0 }; let g = 0;
  for (const c of chunks.values()) { for (const it of c.items) n[it.t]++; g += c.grass.length / 2; }
  const s = `${n.tree} pohon · ${n.pine} pinus · ${n.shrub} semak · ${n.fern} pakis · ${n.rock} batu · ${n.log} kayu · ${Math.round(g)} rumput · ${ponds.length} kolam`;
  if (s !== lastStats) { statsEl.textContent = s; lastStats = s; }
}
const S = (k, l, min, max, step, o = {}) => Object.assign({ k, l, t: 'range', min, max, step }, o);
const C = (k, l, o = {}) => Object.assign({ k, l, t: 'check' }, o);
const K = (k, l, o = {}) => Object.assign({ k, l, t: 'color' }, o);
const G = l => ({ t: 'group', l });
const MOODS = {
  'Siang hangat': {},
  'Siang cerah': { sunEl: 0.95, sunInt: 3.8, fog: 0.008, saturation: 1.15, skyZen: '#9cc4f0', skyHor: '#cfd8c0', warmth: 0.6 },
  'Pagi berkabut': { sunEl: 0.25, sunAz: -0.9, fog: 0.032, fogCol: '#a7b2a0', exposure: 1.1, saturation: 0.9, warmth: 0.4, skyHor: '#d7dccf', skyZen: '#b8c8d8', ambient: 0.65 },
  'Senja keemasan': { sunEl: 0.16, sunAz: 0.9, sunCol: '#ffb36b', sunInt: 3.6, skyHor: '#e8b67a', skyZen: '#7d93c4', fogCol: '#9c7d55', fog: 0.016, warmth: 1.6, exposure: 1.05, hemiSky: '#d8b48e' },
  'Mendung': { sunInt: 0.9, ambient: 0.95, sunCol: '#e6eaf0', skyHor: '#a9b0ad', skyZen: '#9aa6b4', fogCol: '#7f877d', fog: 0.02, warmth: -0.3, saturation: 0.85, vignette: 0.6 }
};
const STYLE_SECTIONS = [
  { id: 'tone', t: 'Tone & Cahaya Hutan', hint: 'Aktifkan "Pakai di map" agar matahari, langit, kabut, dan color grading map mengikuti gaya hutan (tersimpan per map).', c: [
    { t: 'maptone' }, { t: 'moods' },
    G('Matahari'), S('tone.sunAz', 'Arah matahari', -3.14, 3.14, 0.01), S('tone.sunEl', 'Tinggi matahari', 0.05, 1.4, 0.01), S('tone.sunInt', 'Kekuatan matahari', 0, 8, 0.05), K('tone.sunCol', 'Warna matahari'),
    G('Langit & cahaya sekitar'), K('tone.skyZen', 'Langit atas'), K('tone.skyHor', 'Langit horizon'), S('tone.ambient', 'Cahaya sekitar', 0, 2, 0.01), K('tone.hemiSky', 'Ambient dari langit'), K('tone.hemiGround', 'Pantulan tanah'),
    G('Kabut'), K('tone.fogCol', 'Warna kabut'), S('tone.fog', 'Kepekatan kabut', 0, 0.06, 0.001),
    G('Color grading'), C('tone.grade', 'Color grading aktif'), S('tone.exposure', 'Exposure', 0.3, 2.5, 0.01), S('tone.warmth', 'Kehangatan', -1, 2, 0.01), S('tone.saturation', 'Saturasi', 0, 2, 0.01),
    S('tone.contrast', 'Kontras', 0, 1, 0.01), S('tone.vignette', 'Vignette', 0, 2, 0.01), S('tone.grain', 'Grain film', 0, 4, 0.05)
  ] },
  { id: 'fx', t: 'Angin & Daun', c: [C('fx.wind', 'Angin aktif'), S('fx.windStr', 'Kekuatan angin', 0, 4, 0.01), S('fx.windSpd', 'Kecepatan angin', 0, 4, 0.01), S('fx.transl', 'Daun tembus cahaya', 0, 3, 0.01),
    G('Tone dedaunan (daun, semak, jarum pinus, pakis, rumput)'), S('fx.folBright', 'Kecerahan dedaunan', 0.2, 1.8, 0.01), S('fx.folSat', 'Saturasi dedaunan', 0, 2, 0.01), S('fx.folCon', 'Kontras dedaunan', 0, 1.5, 0.01)] },
  { id: 'post', t: 'Efek Layar (bloom, sinar, AO)', hint: 'Efek layar Forest Studio di Map Editor & game: bayangan sela (AO), berkas sinar matahari, dan bloom. Aktif bila map punya komponen Forest Kit. Di mode Play dengan efek layar PC, sinar & bloom memakai versi Pandora.', c: [
    C('fx.mapPost', 'Aktifkan efek layar hutan'),
    G('Ambient occlusion'), C('fx.ao', 'AO aktif'), S('fx.aoRadius', 'Radius AO', 0.2, 3, 0.01), S('fx.aoInt', 'Kekuatan AO', 0, 4, 0.01),
    G('Sinar matahari (god rays)'), C('fx.god', 'God rays aktif'), S('fx.godStr', 'Kekuatan sinar', 0, 2, 0.01),
    G('Bloom'), C('fx.bloom', 'Bloom aktif'), S('fx.bloomStr', 'Kekuatan bloom', 0, 2, 0.01), S('fx.bloomRadius', 'Radius bloom', 0, 1.5, 0.01), S('fx.bloomThr', 'Ambang bloom', 0, 2, 0.01)] },
  { id: 'terrain', t: 'Tanah Hutan & Lumut', c: [
    S('terrain.scale', 'Skala tekstur tanah', 0.05, 2, 0.01), S('terrain.nrm', 'Kekasaran tanah', 0, 3, 0.01), K('terrain.tint', 'Warna tanah'), S('terrain.moss', 'Lumut di tanah', -1.5, 1, 0.01),
    S('terrain.contact', 'Gelap di pangkal objek', 0, 1, 0.01), G('Lumut (semua objek)'), C('moss.on', 'Lumut aktif'), S('moss.scale', 'Skala lumut', 0.1, 3, 0.01), K('moss.tint', 'Warna lumut')] },
  { id: 'trees', t: 'Pohon', c: [
    G('Ukuran'), S('trees.hMin', 'Tinggi minimum', 3, 40, 0.5), S('trees.hMax', 'Tinggi maksimum', 3, 45, 0.5), S('trees.rMin', 'Batang minimum', 0.05, 1.5, 0.01), S('trees.rMax', 'Batang maksimum', 0.05, 1.8, 0.01),
    G('Cabang'), S('trees.branches', 'Jumlah cabang', 1, 12, 0.5), S('trees.branchLen', 'Panjang cabang', 0.3, 2, 0.01), S('trees.crown', 'Awal tajuk', 0.15, 0.85, 0.01), S('trees.lean', 'Kemiringan', 0, 2, 0.01),
    G('Daun'), S('trees.leafDensity', 'Kerapatan daun', 0, 3, 0.05), S('trees.leafSize', 'Ukuran daun', 0.3, 2.5, 0.01), S('trees.leafVar', 'Variasi warna', 0, 0.8, 0.01), K('trees.leafTint', 'Warna daun'),
    G('Kulit kayu'), S('trees.barkScale', 'Skala tekstur kayu', 0.2, 3, 0.01), S('trees.barkNrm', 'Kekasaran kayu', 0, 3, 0.01), S('trees.barkMoss', 'Lumut di batang', -1.5, 1, 0.01), K('trees.barkTint', 'Warna kayu'),
    S('trees.baseBlend', 'Pangkal menyatu tanah', 0, 1.5, 0.01)] },
  { id: 'pines', t: 'Pinus', c: [
    G('Ukuran'), S('pines.hMin', 'Tinggi minimum', 4, 40, 0.5), S('pines.hMax', 'Tinggi maksimum', 4, 45, 0.5), S('pines.rMin', 'Batang minimum', 0.08, 1.2, 0.01), S('pines.rMax', 'Batang maksimum', 0.08, 1.4, 0.01),
    G('Dahan'), S('pines.crown', 'Awal tajuk', 0.05, 0.8, 0.01), S('pines.whorls', 'Kerapatan lingkar dahan', 0.4, 2, 0.01), S('pines.branchLen', 'Panjang dahan', 0.3, 2, 0.01), S('pines.droop', 'Dahan menurun', 0, 2, 0.01), S('pines.deadBranches', 'Dahan mati di bawah', 0, 3, 0.05),
    G('Daun jarum'), S('pines.needleDensity', 'Kerapatan jarum', 0.2, 3, 0.05), S('pines.needleSize', 'Ukuran semprotan jarum', 0.3, 2.5, 0.01), S('pines.needleVar', 'Variasi warna', 0, 0.8, 0.01), K('pines.needleTint', 'Warna jarum'),
    G('Kulit pinus'), S('pines.barkScale', 'Skala tekstur', 0.2, 3, 0.01), S('pines.barkNrm', 'Kekasaran', 0, 3, 0.01), S('pines.barkMoss', 'Lumut di batang', -1.5, 1, 0.01), K('pines.barkTint', 'Warna kulit')] },
  { id: 'shrubs', t: 'Semak', c: [S('shrubs.height', 'Tinggi', 0.4, 4, 0.05), S('shrubs.spread', 'Lebar sebaran', 0.2, 2.5, 0.01), S('shrubs.stems', 'Jumlah batang', 1, 8, 1),
    S('shrubs.leafDensity', 'Kerapatan daun', 0.2, 3, 0.05), S('shrubs.leafSize', 'Ukuran daun', 0.3, 2.5, 0.01), K('shrubs.tint', 'Warna daun')] },
  { id: 'ferns', t: 'Pakis', c: [S('ferns.size', 'Ukuran', 0.3, 2.5, 0.01), S('ferns.fronds', 'Daun per rumpun', 2, 12, 0.5), K('ferns.tint', 'Warna')] },
  { id: 'rocks', t: 'Batu', c: [S('rocks.embed', 'Terbenam ke tanah', 0, 0.7, 0.01), S('rocks.moss', 'Lumut di batu', -1, 1, 0.01), S('rocks.baseBlend', 'Pangkal menyatu tanah', 0, 1.5, 0.01), K('rocks.tint', 'Warna batu')] },
  { id: 'grass', t: 'Rumput', c: [S('grass.density', 'Kepadatan kuas', 0.1, 2, 0.01), S('grass.height', 'Tinggi', 0.3, 3, 0.01), S('grass.width', 'Lebar rumpun', 0.3, 3, 0.01),
    S('grass.shore', 'Lebat di tepi air', 0, 2, 0.01), S('grass.dry', 'Rumput kering', 0, 1, 0.01), K('grass.tint', 'Warna rumput')] },
  { id: 'water', t: 'Air Kolam', c: [C('water.on', 'Tampilkan air'), S('water.level', 'Tinggi muka air (kolam baru)', -1, 0.4, 0.01), K('water.deep', 'Warna dalam'), K('water.murk', 'Warna keruh'),
    S('water.clarity', 'Kejernihan', 0.1, 4, 0.01), S('water.turbidity', 'Kekeruhan', 0, 1, 0.01), S('water.ripple', 'Riak', 0, 0.6, 0.005), S('water.rippleSpd', 'Kecepatan riak', 0, 4, 0.01),
    S('water.refract', 'Distorsi pantulan', 0, 0.12, 0.001), C('water.reflect', 'Pantulan cermin'), S('water.reflStr', 'Kekuatan pantulan', 0, 2, 0.01), S('water.glint', 'Kilau matahari', 0, 3, 0.01)] },
  { id: 'textures', t: 'Tekstur', custom: 'textures', hint: 'Ganti dengan gambar sendiri (JPG/PNG/WebP). Daun, pakis, dan rumput butuh PNG transparan, pangkal di bawah.' }
];
const TEX_SLOTS = [['ground', 'Tanah', 'ground_col.jpg'], ['bark', 'Kulit kayu', 'bark_col.jpg'], ['moss', 'Lumut', 'moss_col.jpg'], ['leaf', 'Daun (PNG)', 'leafset_col.jpg'], ['fern', 'Pakis (PNG)', 'fern_col.jpg'], ['grass', 'Rumput (PNG)', 'grass1_col.jpg'], ['pine', 'Kulit pinus', ''], ['needle', 'Jarum pinus (PNG)', '']];
const rows = [];
const get = (o, p) => p.split('.').reduce((a, k) => a == null ? a : a[k], o);
const fmt = (v, s) => (+v).toFixed(s >= 1 ? 0 : s >= 0.1 ? 1 : s >= 0.01 ? 2 : 3);
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const btn = (label, fn, cls) => { const b = el('button', 'btn-compact fk-btn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.addEventListener('click', fn); return b; };
function changed() { if (typeof window.markMapDirty === 'function') window.markMapDirty(); }
function ctl(def, body) {
  if (def.t === 'group') { body.appendChild(el('div', 'fk-group', def.l)); return; }
  if (def.t === 'maptone') {
    const r = el('label', 'fk-row fk-check fk-strong'); const c = el('input'); c.type = 'checkbox'; r.append(el('span', null, 'Pakai tone & cahaya hutan di map ini'), c);
    c.addEventListener('change', () => { if (typeof saveState === 'function') saveState(); setMapTone(c.checked); changed(); });
    rows.push({ sync: () => { c.checked = mapTone; } }); body.appendChild(r); return;
  }
  if (def.t === 'moods') {
    const w = el('div', 'fk-btns');
    for (const name in MOODS) w.appendChild(btn(name, () => { const base = FC.DEFAULTS.tone; for (const k in base) setStyle('tone.' + k, k in MOODS[name] ? MOODS[name][k] : base[k]); syncUI(); changed(); }));
    body.appendChild(w); return;
  }
  const row = el('div', 'fk-row'), lab = el('label', null, def.l); lab.title = 'Klik dua kali untuk nilai awal'; row.appendChild(lab);
  let sync;
  const set = v => { setStyle(def.k, v); changed(); };
  if (def.t === 'range') {
    const r = el('input'); r.type = 'range'; r.min = def.min; r.max = def.max; r.step = def.step;
    const n = el('input', 'fk-num'); n.type = 'text';
    sync = () => { const v = get(style, def.k); r.value = v; n.value = fmt(v, def.step); };
    r.addEventListener('input', () => { n.value = fmt(r.value, def.step); set(+r.value); });
    n.addEventListener('change', () => { const v = parseFloat(n.value.replace(',', '.')); if (!isNaN(v)) set(v); sync(); });
    row.append(r, n);
  } else if (def.t === 'check') {
    row.classList.add('fk-check'); const c = el('input'); c.type = 'checkbox';
    sync = () => { c.checked = !!get(style, def.k); }; c.addEventListener('change', () => set(c.checked)); row.appendChild(c);
  } else if (def.t === 'color') {
    row.classList.add('fk-check'); const c = el('input'); c.type = 'color';
    sync = () => { c.value = get(style, def.k); }; c.addEventListener('input', () => set(c.value)); row.appendChild(c);
  }
  lab.addEventListener('dblclick', () => { set(FC.clone(get(FC.DEFAULTS, def.k))); sync(); });
  rows.push({ sync }); sync(); body.appendChild(row);
}
let presets = {};
async function api(body) {
  const r = await fetch(API, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  const j = await r.json().catch(() => ({ success: false, error: 'Respons server tidak valid' }));
  if (!r.ok || !j.success) throw new Error(j.error || ('HTTP ' + r.status)); return j;
}
const texRows = {}; let texSlot = null, texInput = null;
const procPrev = {};
function texPreview(slot) {
  if (procPrev[slot]) return procPrev[slot];
  const t = TEX && TEX.def && TEX.def[slot], im = t && t.image; if (!im) return '';
  try { const c = document.createElement('canvas'); c.width = c.height = 96; c.getContext('2d').drawImage(im, 0, 0, 96, 96); return (procPrev[slot] = c.toDataURL()); } catch (e) { return ''; }
}
function refreshTex() { for (const s in texRows) { const u = style.textures[s], d = texRows[s].def; texRows[s].img.src = u || (d ? 'assets/textures/forest/' + d : texPreview(s)); texRows[s].s.textContent = u ? u.split('/').pop() : d ? 'Bawaan (scan CC0)' : 'Bawaan (prosedural)'; } }
const toolCards = {}; let toolBody = null;
function syncToolUI() {
  for (const t in toolCards) toolCards[t].classList.toggle('active', t === tool);
  if (!toolBody) return;
  toolBody.innerHTML = '';
  if (tool === 'off') { toolBody.appendChild(el('div', 'fk-hint', 'Pilih komponen di atas, lalu klik/seret di tanah. Klik kanan = hapus jenis yang sama. [ ] = ubah ukuran kuas, Esc = selesai.')); return; }
  const st = toolState[tool];
  const rng = (k, l, min, max, step) => {
    const row = el('div', 'fk-row'), r = el('input'), n = el('input', 'fk-num'); row.appendChild(el('label', null, l));
    r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = st[k]; n.type = 'text'; n.value = fmt(st[k], step);
    r.addEventListener('input', () => { st[k] = +r.value; n.value = fmt(r.value, step); saveTools(); drawReticle(); });
    n.addEventListener('change', () => { const v = parseFloat(n.value.replace(',', '.')); if (!isNaN(v)) { st[k] = v; r.value = v; } n.value = fmt(st[k], step); saveTools(); });
    row.append(r, n); toolBody.appendChild(row);
  };
  rng('radius', tool === 'pond' ? 'Jari-jari kolam (m)' : 'Ukuran kuas (m)', 0.5, 40, 0.1);
  if (!['log', 'pond', 'erase'].includes(tool)) rng('density', tool === 'ground' ? 'Kekuatan cat' : 'Kerapatan', 0.05, 1, 0.01);
  if (['tree', 'pine', 'shrub', 'fern', 'pebble', 'log', 'forest'].includes(tool)) rng('scale', 'Skala objek', 0.2, 3, 0.01);
  if (tool === 'forest') rng('pineMix', 'Porsi pinus (0 = daun lebar, 1 = semua pinus)', 0, 1, 0.01);
  if (tool === 'rock') {
    rng('scale', 'Ukuran batu (m)', 0.3, 12, 0.1);
    const row = el('div', 'fk-row fk-check'), s = el('select'); row.append(el('label', null, 'Model batu'), s);
    s.innerHTML = '<option value="random">Acak (semua model)</option>' + FC.ROCK_MODELS.map(m => `<option value="${m}">${FC.ROCK_LABELS[m]}</option>`).join('');
    s.value = st.model; s.addEventListener('change', () => { st.model = s.value; saveTools(); }); toolBody.appendChild(row);
  }
  if (tool === 'pond') rng('depth', 'Kedalaman (m)', 0.3, 4, 0.05);
  if (!['erase', 'ground', 'pond'].includes(tool)) {
    const row = el('label', 'fk-row fk-check'), c = el('input'); c.type = 'checkbox'; c.checked = autoGround;
    row.append(el('span', null, 'Cat tanah hutan di sekitar objek'), c); c.addEventListener('change', () => { autoGround = c.checked; saveTools(); }); toolBody.appendChild(row);
  }
  const hints = { tree: 'Seret untuk menanam pohon realistis (jarak antar pohon dijaga otomatis).', pine: 'Seret untuk menanam pinus: batang berlempeng kemerahan, dahan berlingkar menurun, ranting & daun jarum.', grass: 'Seret untuk melukis rumput foto. Klik kanan menghapus rumput.', ground: 'Lukis tekstur tanah hutan (scan) di atas medan. Klik kanan menghapus.',
    pond: 'Klik sekali: tanah digali jadi cekungan dan diisi air (pantulan & kedalaman). Klik kanan di kolam untuk menghapus airnya.', forest: 'Satu sapuan mengisi pohon, pinus, semak, pakis, batu, rumput, dan tanah hutan sekaligus.',
    erase: 'Menghapus semua komponen Forest Kit di dalam lingkaran.', log: 'Klik untuk menaruh batang kayu tumbang.' };
  if (hints[tool]) toolBody.appendChild(el('div', 'fk-hint', hints[tool]));
}
function syncUI() { rows.forEach(r => r.sync && r.sync()); refreshTex(); refreshStats(); }
function buildPanel() {
  const host = $('fk-panel'); if (!host) return;
  host.innerHTML = '';
  statusEl = el('div', 'fk-status'); statusEl.hidden = true; host.appendChild(statusEl);
  const grid = el('div', 'fk-tools');
  for (const [id, label, ico] of TOOLS) {
    const b = el('button', 'fk-tool'); b.type = 'button'; b.title = label; b.innerHTML = `<span class="fk-ico">${ico}</span><span>${label}</span>`;
    b.addEventListener('click', () => setTool(tool === id ? 'off' : id)); toolCards[id] = b; grid.appendChild(b);
  }
  host.appendChild(grid);
  toolBody = el('div', 'fk-toolbody'); host.appendChild(toolBody);
  statsEl = el('div', 'fk-stats'); host.appendChild(statsEl);
  // gaya dari Forest Studio
  const pr = el('div', 'fk-box'); pr.appendChild(el('div', 'fk-group', 'Gaya dari Forest Studio'));
  const sel = el('select', 'fk-sel'); const fill = () => { sel.innerHTML = '<option value="">— preset Forest Studio —</option>' + Object.keys(presets).sort().map(n => `<option>${n.replace(/</g, '&lt;')}</option>`).join(''); };
  fill(); api().then(j => { presets = j.presets || {}; fill(); }).catch(() => {});
  const r1 = el('div', 'fk-btns'); r1.append(sel, btn('Pakai', () => { if (!sel.value) return; if (typeof saveState === 'function') saveState(); setStyleAll(presets[sel.value]); syncUI(); changed(); }));
  const name = el('input', 'fk-sel'); name.placeholder = 'Nama preset baru';
  const r2 = el('div', 'fk-btns'); r2.append(name, btn('Simpan', async () => { const n = (name.value || sel.value).trim(); if (!n) { name.focus(); return; } try { const j = await api({ action: 'save', name: n, params: style }); presets = j.presets || {}; fill(); sel.value = n; setStatus('Preset disimpan: ' + n); setTimeout(() => setStatus(''), 1800); } catch (e) { setStatus('Gagal menyimpan: ' + e.message, true); } }));
  const r3 = el('div', 'fk-btns'); r3.append(btn('Buka Forest Studio', () => window.open('forest.html', '_blank')), btn('Reset gaya', () => { if (!confirm('Kembalikan semua gaya hutan ke nilai awal?')) return; if (typeof saveState === 'function') saveState(); setStyleAll({}); syncUI(); changed(); }));
  pr.append(r1, r2, r3); host.appendChild(pr);
  // bagian gaya
  for (const sec of STYLE_SECTIONS) {
    const box = el('div', 'fk-sec fk-closed'), h = el('div', 'fk-sec-h', sec.t), body = el('div', 'fk-sec-b');
    h.addEventListener('click', () => box.classList.toggle('fk-closed'));
    if (sec.hint) body.appendChild(el('div', 'fk-hint', sec.hint));
    if (sec.custom === 'textures') {
      for (const [slot, label, def] of TEX_SLOTS) {
        const w = el('div', 'fk-tex'), img = el('img'); img.alt = label; const info = el('div'); info.append(el('div', 'fk-tex-n', label)); const s = el('div', 'fk-tex-s'); info.appendChild(s);
        const b = el('div', 'fk-btns'); b.append(btn('Ganti', () => { texSlot = slot; texInput.click(); }), btn('Asli', async () => { if (KIT) await KIT.setTexture(slot, ''); KIT && (KIT.applyTextures.cur[slot] = ''); style.textures[slot] = ''; refreshTex(); changed(); }));
        w.append(img, info, b); body.appendChild(w); texRows[slot] = { img, s, def };
      }
    } else sec.c.forEach(d => ctl(d, body));
    box.append(h, body); host.appendChild(box);
  }
  texInput = el('input'); texInput.type = 'file'; texInput.accept = 'image/png,image/jpeg,image/webp'; texInput.hidden = true; host.appendChild(texInput);
  texInput.addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f || !texSlot) return;
    const fd = new FormData(); fd.append('action', 'upload'); fd.append('slot', texSlot); fd.append('file', f);
    try { setStatus('Mengunggah tekstur…'); const j = await (await fetch(API, { method: 'POST', body: fd })).json(); if (!j.success) throw new Error(j.error || 'Gagal');
      await ensureAssets(); await KIT.setTexture(texSlot, j.url); KIT.applyTextures.cur[texSlot] = j.url; style.textures[texSlot] = j.url; refreshTex(); setStatus(''); changed(); }
    catch (err) { setStatus('Gagal mengunggah: ' + err.message, true); }
  });
  const danger = el('div', 'fk-btns fk-danger'); danger.append(btn('Bangun ulang', () => ensureAssets().then(() => rebuildAll(true))), btn('Hapus semua Forest Kit', () => {
    if (!confirm('Hapus semua pohon, semak, pakis, batu, rumput, kolam, dan cat tanah Forest Kit di map ini?')) return;
    if (typeof saveState === 'function') saveState(); clearAll(); rebuildMask(); refreshStats(); changed();
  }));
  host.appendChild(danger);
  syncToolUI(); syncUI();
  // muat aset saat panel dibuka pertama kali
  const acc = host.closest('.accordion');
  if (acc) acc.querySelector('.accordion-title').addEventListener('click', () => { if (!acc.classList.contains('collapsed')) return; ensureAssets().catch(() => {}); });
}
if (IS_EDITOR) buildPanel();

window.ForestKit = {
  get ready() { return ready; }, get style() { return style; }, get tool() { return tool; },
  isActive, setTool, modeLabel: () => isActive() ? 'Forest Kit: ' + TOOLS.find(t => t[0] === tool)[1] : '',
  tick, collideCircle, serialize, load, capture, restore, ensureAssets, setStyle, setStyleAll, setMapTone, rebuildAll, clearAll,
  stats: () => { const n = {}; for (const c of chunks.values()) { for (const it of c.items) n[it.t] = (n[it.t] || 0) + 1; n.grass = (n.grass || 0) + c.grass.length / 2; } n.ponds = ponds.length; n.chunks = chunks.size; return n; },
  _dab: (t, x, z, right) => { const prev = tool; tool = t; dab(x, z, right); tool = prev; flushTiles(); return flush(false); }
};
})();
