/* =========================================================
   PANDORA FOREST CORE — komponen hutan realistis yang dipakai bersama
   Forest Studio (forest.html) dan Map Editor / game (Forest Kit).
   Isi: parameter gaya (DEFAULTS), pemuat aset scan CC0, material
   (tanah/kayu triplanar + lumut, batu scan, daun/pakis/rumput foto),
   angin bersama kayu+daun, dan generator geometri pohon/semak/pakis/rumput.
   Heightmap tanah dibaca shader lewat U.hm + U.hmP (N titik, ukuran, origin),
   jadi bisa dipasang di medan mana pun.
   Butuh: three r128 + GLTFLoader.
   ========================================================= */
(function () {
'use strict';

const DIR = 'assets/textures/forest/';
const DEFAULTS = {
  seed: 1337,
  tone: { exposure: 1, sunAz: -0.45, sunEl: 0.55, sunInt: 3.3, sunCol: '#fff1d7', ambient: 0.45, hemiSky: '#c4d7ed', hemiGround: '#767345',
          skyHor: '#c4cbaa', skyZen: '#adcbed', fogCol: '#818e6c', fog: 0.014,
          grade: true, warmth: 1, saturation: 1.06, contrast: 0.25, vignette: 0.85, grain: 1 },
  fx: { mapPost: true, ao: true, aoRadius: 1, aoInt: 1.6, god: true, godStr: 0.55, bloom: true, bloomStr: 0.55, bloomRadius: 0.6, bloomThr: 1.0,
        transl: 0.7, wind: true, windStr: 1, windSpd: 1, folBright: 0.82, folSat: 0.9, folCon: 0.68 },
  terrain: { hill: 10, relief: 8, detail: 1.2, path: true, pathW: 3, pathDepth: 0.6, scale: 0.45, nrm: 1, moss: -0.55, tint: '#ffffff', contact: 0.5 },
  moss: { on: true, scale: 0.6, tint: '#ffffff' },
  trees: { count: 85, hero: true, hMin: 16, hMax: 27, rMin: 0.32, rMax: 0.65, branches: 5.5, branchLen: 1, crown: 0.5, lean: 0.6,
           leafDensity: 1, leafSize: 1, leafTint: '#ffffff', leafVar: 0.4, barkScale: 1, barkNrm: 1.2, barkMoss: -0.55, barkTint: '#ffffff', baseBlend: 0.55 },
  pines: { on: true, count: 22, hMin: 14, hMax: 24, rMin: 0.22, rMax: 0.42, whorls: 1, branchLen: 1, droop: 0.5, crown: 0.32,
           needleDensity: 1, needleSize: 1, needleTint: '#ffffff', needleVar: 0.3, barkScale: 1, barkNrm: 1.2, barkMoss: -0.7, barkTint: '#ffffff', deadBranches: 1 },
  shrubs: { on: true, count: 220, height: 1.6, spread: 1, stems: 3, leafDensity: 1, leafSize: 1, tint: '#ffffff' },
  ferns: { on: true, count: 380, size: 1, fronds: 6.5, tint: '#ffffff' },
  rocks: { hero: true, big: 9, bigMin: 3.5, bigMax: 8, medium: 34, medMin: 0.8, medMax: 2.6, shore: 11, pebbles: 26, embed: 0.22,
           moss: -0.05, baseBlend: 0.35, tint: '#ffffff' },
  grass: { on: true, density: 1, height: 1, width: 1, radius: 35, shore: 1, dry: 0.1, tint: '#ffffff', sway: 1 },
  water: { on: true, x: -5.5, z: 6, r: 5.2, level: -0.12, deep: '#192b24', murk: '#3f4b3c', clarity: 1, turbidity: 0.5,
           ripple: 0.18, rippleSpd: 1, refract: 0.035, reflect: true, reflStr: 1, glint: 0.8 },
  log: { on: true },
  camera: { fov: 55, speed: 5 },
  render: { shadowRes: 4096, pixelRatio: 1.5 },
  textures: {}
};
const ROCK_MODELS = ['boulder_01','rock_07','rock_09','rock_moss_set_01','rock_moss_set_02'];
const ROCK_LABELS = { boulder_01:'Boulder besar', rock_07:'Tebing batu', rock_09:'Batu pipih', rock_moss_set_01:'Batu berlumut A', rock_moss_set_02:'Batu berlumut B' };

/* ---------------- RNG & noise ---------------- */
function mulberry32(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;}}
let rng = mulberry32(1337);
const setRng = f => { rng = f; };
const seedRng = s => { rng = mulberry32(s|0); };
const rand = () => rng();
const R = (a,b) => a + (b-a)*rng();
const clamp01 = v => v<0?0:v>1?1:v;
const mix = (a,b,t) => a + (b-a)*t;
const sm = t => t*t*(3-2*t);
const smoothstep = (a,b,x) => sm(clamp01((x-a)/(b-a)));
function hash3i(x,y,z){ let h = Math.imul(x,374761393) ^ Math.imul(y,668265263) ^ Math.imul(z,1274126177); h = Math.imul(h^(h>>>13),1274126177); h ^= h>>>16; return (h>>>0)/4294967295; }
function vn3(x,y,z){
  const xi=Math.floor(x),yi=Math.floor(y),zi=Math.floor(z); const fx=sm(x-xi),fy=sm(y-yi),fz=sm(z-zi);
  const h=(i,j,k)=>hash3i(xi+i,yi+j,zi+k);
  return mix(mix(mix(h(0,0,0),h(1,0,0),fx),mix(h(0,1,0),h(1,1,0),fx),fy), mix(mix(h(0,0,1),h(1,0,1),fx),mix(h(0,1,1),h(1,1,1),fx),fy), fz);
}
function fbm3(x,y,z,oct=4){ let a=.5,s=0,n=0,f=1; for(let o=0;o<oct;o++){ s+=a*vn3(x*f+o*31.7,y*f,z*f); n+=a; a*=.5; f*=2; } return s/n; }
const fbm2 = (x,z,oct=4) => fbm3(x,0.5,z,oct);
const lin = hex => new THREE.Color(hex).convertSRGBToLinear();
const clone = o => JSON.parse(JSON.stringify(o));
const deepMerge = (a,b) => { for(const k in b){ if(b[k] && typeof b[k]==='object' && !Array.isArray(b[k])){ if(!a[k]||typeof a[k]!=='object') a[k]={}; deepMerge(a[k],b[k]); } else a[k]=b[k]; } return a; };
const withDefaults = p => deepMerge(clone(DEFAULTS), p||{});

// Gabung geometri (pengganti BufferGeometryUtils): position/normal/uv, berindeks atau tidak
function mergeGeos(list){
  let nv=0, ni=0; for(const g of list){ nv+=g.attributes.position.count; ni+=g.index?g.index.count:g.attributes.position.count; }
  const pos=new Float32Array(nv*3), nrm=new Float32Array(nv*3), uv=new Float32Array(nv*2), idx=nv>65535?new Uint32Array(ni):new Uint16Array(ni);
  let vo=0, io=0;
  for(const g of list){
    const p=g.attributes.position, n=g.attributes.normal, u=g.attributes.uv, c=p.count;
    pos.set(p.array.subarray(0,c*3), vo*3);
    if(n) nrm.set(n.array.subarray(0,c*3), vo*3);
    if(u) uv.set(u.array.subarray(0,c*2), vo*2);
    if(g.index){ const a=g.index.array; for(let i=0;i<a.length;i++) idx[io++]=a[i]+vo; }
    else for(let i=0;i<c;i++) idx[io++]=vo+i;
    vo+=c;
  }
  const out=new THREE.BufferGeometry();
  out.setAttribute('position',new THREE.BufferAttribute(pos,3)); out.setAttribute('normal',new THREE.BufferAttribute(nrm,3)); out.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  out.setIndex(new THREE.BufferAttribute(idx,1));
  return out;
}

/* ---------------- tekstur foliage ---------------- */
function rgbaCanvas(colImg, aImg){
  const w=colImg.width, h=colImg.height, c=document.createElement('canvas'); c.width=w; c.height=h;
  const x=c.getContext('2d'); x.drawImage(aImg,0,0,w,h); const a=x.getImageData(0,0,w,h).data;
  x.clearRect(0,0,w,h); x.drawImage(colImg,0,0); const id=x.getImageData(0,0,w,h);
  for(let i=0;i<a.length;i+=4) id.data[i+3]=a[i];
  x.putImageData(id,0,0); return c;
}
function imgCanvas(img){ const c=document.createElement('canvas'); c.width=img.width; c.height=img.height; c.getContext('2d').drawImage(img,0,0); return c; }
function leafClusterTex(atlas){
  const c=document.createElement('canvas'); c.width=c.height=1024; const x=c.getContext('2d'), r=mulberry32(3);
  const cs=atlas.width/3;
  x.strokeStyle='#4f3f2a'; x.lineWidth=7; x.lineCap='round';
  x.beginPath(); x.moveTo(512,1015); x.quadraticCurveTo(480,560,524,130); x.stroke();
  const leaf=(px,py,ang,s)=>{
    const cell=Math.floor(r()*9), sx=(cell%3)*cs, sy=Math.floor(cell/3)*cs;
    x.save(); x.translate(px,py); x.rotate(ang); if(r()<.5) x.scale(-1,1);
    x.drawImage(atlas,sx,sy,cs,cs,-s/2,-s*0.97,s,s); x.restore();
  };
  for(let i=0;i<9;i++){ const t=0.1+i*0.095, py=1015-t*885, side=i%2?1:-1; leaf(510+side*5, py, side*(0.75+r()*0.5), 300+r()*90); }
  leaf(524,150,(r()-.5)*.3,320);
  return c;
}
function fernTex(atlas){
  const c=document.createElement('canvas'); c.width=512; c.height=1024; const x=c.getContext('2d'), k=atlas.width/1024;
  const put=(sx,sy,sw,sh,ox)=>{ const s=1024/sh, w=sw*s; x.drawImage(atlas,sx*k,sy*k,sw*k,sh*k, ox+(256-w)/2,0,w,1024); };
  put(85,105,165,870,0); put(315,20,160,765,256);
  return c;
}
function grassTuftTex(a1,a2){
  const c=document.createElement('canvas'); c.width=2048; c.height=1024; const x=c.getContext('2d'), r=mulberry32(11);
  const B1=[[35,60,75,875],[145,55,50,880],[205,70,100,865],[340,90,55,840],[420,95,90,840],[545,110,45,825],[635,140,90,795],[740,105,70,830]];
  const B2=[[70,50,50,935],[205,5,50,440],[380,15,50,445],[530,15,45,460],[215,495,60,520],[385,515,50,490],[505,530,70,475]];
  const tuft=(ox,n,thinP)=>{
    for(let i=0;i<n;i++){
      const thin=r()<thinP, src=thin?a2:a1, L=thin?B2:B1, [sx,sy,sw,sh]=L[Math.floor(r()*L.length)], k=src.width/1024;
      const hgt=1000*(0.45+r()*0.53), w=sw*(hgt/sh)*(thin?1.1:0.75), bx=ox+512+(r()-.5)*220;
      x.save(); x.translate(bx,1022); x.rotate((r()-.5)*0.6+(bx-ox-512)/900); if(r()<.5) x.scale(-1,1);
      x.drawImage(src,sx*k,sy*k,sw*k,sh*k,-w/2,-hgt,w,hgt); x.restore();
    }
  };
  tuft(0,24,0.3); tuft(1024,30,0.8);
  return c;
}
// Tanpa "outline": piksel transparan diisi warna terdekat (dilasi BFS) sebelum mipmap
function canvasTex(c){
  const w=c.width, h=c.height, src=c.getContext('2d').getImageData(0,0,w,h).data, N=w*h;
  const col=new Uint8Array(N*3), known=new Uint8Array(N), q=new Int32Array(N); let qh=0, qt=0;
  for(let i=0;i<N;i++) if(src[i*4+3]>24){ known[i]=1; col[i*3]=src[i*4]; col[i*3+1]=src[i*4+1]; col[i*3+2]=src[i*4+2]; q[qt++]=i; }
  while(qh<qt){
    const i=q[qh++], x=i%w, y=(i-x)/w;
    const nb=[x>0?i-1:-1, x<w-1?i+1:-1, y>0?i-w:-1, y<h-1?i+w:-1];
    for(const j of nb) if(j>=0 && !known[j]){ known[j]=1; col[j*3]=col[i*3]; col[j*3+1]=col[i*3+1]; col[j*3+2]=col[i*3+2]; q[qt++]=j; }
  }
  const out=new Uint8Array(N*4);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){ const i=y*w+x, o=((h-1-y)*w+x)*4; out[o]=col[i*3]; out[o+1]=col[i*3+1]; out[o+2]=col[i*3+2]; out[o+3]=src[i*4+3]; }
  const t=new THREE.DataTexture(out,w,h,THREE.RGBAFormat);
  t.encoding=THREE.sRGBEncoding; t.anisotropy=8; t.generateMipmaps=true;
  t.minFilter=THREE.LinearMipmapLinearFilter; t.magFilter=THREE.LinearFilter; t.needsUpdate=true;
  return t;
}
const loadImg = url => new Promise((ok,no)=>{ const i=new Image(); i.crossOrigin='anonymous'; i.onload=()=>ok(i); i.onerror=()=>no(new Error('Gagal memuat '+url)); i.src=url; });

/* ---------------- uniform bersama ---------------- */
const U = {
  moss:{value:1}, mossScale:{value:0.6}, mossTint:{value:new THREE.Color(1,1,1)},
  time:{value:0}, wind:{value:1}, windStr:{value:1}, windSpd:{value:1}, transl:{value:1},
  sunView:{value:new THREE.Vector3(0,1,0)}, pond:{value:new THREE.Vector4(0,0,0,-999)},
  hm:{value:null}, hmP:{value:new THREE.Vector3(2,1,0)}, mask:{value:null}, gcol:{value:null}, contact:{value:0.5},
  folBright:{value:1}, folSat:{value:1}, folCon:{value:1}, folEnv:{value:1}, translEnv:{value:1}, folSatEnv:{value:1}
};
{ const t=new THREE.DataTexture(new Float32Array([-999,0,0,1, -999,0,0,1, -999,0,0,1, -999,0,0,1]),2,2,THREE.RGBAFormat,THREE.FloatType); t.needsUpdate=true; U.hm.value=t;
  const m=new THREE.DataTexture(new Uint8Array(4),1,1,THREE.RGBAFormat); m.needsUpdate=true; U.mask.value=m; }
const TS = {}; for(const s of ['ground','bark','moss','pine']){ TS[s]={}; for(const m of ['col','nrm','rough','height']) TS[s][m]={value:null}; }

// heightmap: data Float32 RGBA (nilai di kanal r), n×n titik, menutupi [o, o+size]
function setHeightmap(data, n, size, origin){
  const t=new THREE.DataTexture(data,n,n,THREE.RGBAFormat,THREE.FloatType); t.needsUpdate=true;
  if(U.hm.value) U.hm.value.dispose();
  U.hm.value=t; U.hmP.value.set(n,size,origin);
}

const HM_GLSL = `
uniform sampler2D uHM; uniform vec3 uHMP;
float hmT(vec2 ij){ return texture2D(uHM,(ij+0.5)/uHMP.x).r; }
float terrH(vec2 xz){ vec2 g=clamp((xz-uHMP.z)/uHMP.y*(uHMP.x-1.0),0.0,uHMP.x-1.001), i=floor(g), f=g-i;
  return mix(mix(hmT(i),hmT(i+vec2(1,0)),f.x), mix(hmT(i+vec2(0,1)),hmT(i+vec2(1,1)),f.x), f.y); }
`;
// Angin satu fungsi untuk kayu & daun: titik bergeser menurut posisi dunia dan tingginya dari tanah,
// jadi ujung ranting dan daun yang menempel di sana bergerak bersama.
const WIND_GLSL = `
uniform float uTime, uWind, uWindStr, uWindSpd, uWA;
vec3 windAt(vec3 wp){
  float hA = max(wp.y - terrH(wp.xz), 0.0);
  float t = uTime*uWindSpd, ph = wp.x*0.045 + wp.z*0.035;
  float sw = sin(t*1.1+ph)*0.6 + sin(t*2.3+ph*1.7)*0.3 + sin(t*0.37+ph*0.5)*0.35;
  float gust = 0.6 + 0.4*sin(t*0.21 + wp.x*0.013 + wp.z*0.009);
  float amp = (0.045*sqrt(hA) + 0.004*hA) * gust;
  return vec3(sw, 0.0, sw*0.55) * amp * uWind * uWindStr;
}
`;
const SWAY_PROJECT = `
vec4 swp = vec4(transformed, 1.0); float sy = 1.0; vec3 ipos = vec3(0.0);
#ifdef USE_INSTANCING
  swp = instanceMatrix*swp; sy = length(instanceMatrix[1].xyz); ipos = instanceMatrix[3].xyz;
#endif
swp = modelMatrix*swp;
#if SWAY_MODE == 1
  swp.xyz += windAt(swp.xyz);
  #ifdef SWAY_FLUTTER
    float flt = sin(uTime*uWindSpd*7.0 + dot(ipos,vec3(1.05,1.5,0.85)) + position.x*3.0);
    swp.xyz += vec3(0.0, flt*0.02, flt*0.03) * uWind * uWindStr;
  #endif
#elif SWAY_MODE == 2
  { float ph = ipos.x*0.21 + ipos.z*0.17, t = uTime*uWindSpd;
    float sw = sin(t*1.3+ph)*0.6 + sin(t*2.9+ph*1.7)*0.3, fl = sin(t*7.0+ph*5.0+position.x*3.0)*0.15;
    swp.xyz += vec3(sw*0.12, fl*0.05, sw*0.08+fl*0.12) * uv.y*uv.y*1.8 * sy * uWind * uWindStr * uWA; }
#endif
vec4 mvPosition = viewMatrix * swp;
gl_Position = projectionMatrix * mvPosition;
`;
function swayUniforms(sh, wa){
  Object.assign(sh.uniforms,{uHM:U.hm, uHMP:U.hmP, uTime:U.time, uWind:U.wind, uWindStr:U.windStr, uWindSpd:U.windSpd, uWA:{value:wa||1}});
}
function swayVertex(src, mode, flutter){
  return `#define SWAY_MODE ${mode}\n${flutter?'#define SWAY_FLUTTER\n':''}${HM_GLSL}${WIND_GLSL}` + src.replace('#include <project_vertex>', SWAY_PROJECT);
}
const ATLAS_UV = '#include <uv_vertex>\n#ifdef USE_UV\n vUv = vec2(vUv.x*uAtlasX + (uAtlasX<0.99 ? aAtlas : 0.0), vUv.y);\n#endif';
function swayDepthMat(map, alphaTest, mode, flutter, wa, atlas){
  const m=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking, map:map||null, alphaTest:alphaTest||0, side:THREE.DoubleSide});
  m.onBeforeCompile=sh=>{
    swayUniforms(sh,wa);
    let vs=sh.vertexShader;
    if(atlas){ sh.uniforms.uAtlasX=atlas; vs='attribute float aAtlas;\nuniform float uAtlasX;\n'+vs.replace('#include <uv_vertex>', ATLAS_UV); }
    sh.vertexShader=swayVertex(vs,mode,flutter);
  };
  m.customProgramCacheKey=()=>'fswaydepth'+mode+(flutter?'f':'')+(map?'m':'')+(atlas?'a':'');
  return m;
}

const SURF_HEAD = `
uniform sampler2D tBC, tBN, tBR, tBH, tMC, tMN, tMR, tMH;
uniform vec3 uScale, uTint, uMossTint; uniform float uMossScale, uMoss, uMossBias, uNrm, uSide, uLow, uContact; uniform vec4 uPond;
uniform sampler2D uMask, uGCol; uniform float uGB, uTerr;
varying vec3 vWP; varying vec3 vWN; varying float vLY;
${HM_GLSL}
vec4 maskAt(vec2 xz){ return texture2D(uMask,(xz-uHMP.z)/uHMP.y); }
float h3(vec3 p){ p=fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vnoise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
vec4 tri(sampler2D t, vec3 p, vec3 w){ return texture2D(t,p.zy)*w.x + texture2D(t,p.xz)*w.y + texture2D(t,p.xy)*w.z; }
vec3 triN(sampler2D t, vec3 p, vec3 n, vec3 w, float k){
  vec3 tx=texture2D(t,p.zy).xyz*2.-1., ty=texture2D(t,p.xz).xyz*2.-1., tz=texture2D(t,p.xy).xyz*2.-1.;
  tx.xy*=k; ty.xy*=k; tz.xy*=k;
  tx=vec3(tx.xy+n.zy, abs(tx.z)*n.x); ty=vec3(ty.xy+n.xz, abs(ty.z)*n.y); tz=vec3(tz.xy+n.xy, abs(tz.z)*n.z);
  return normalize(tx.zyx*w.x + ty.xzy*w.y + tz.xyz*w.z);
}
`;
const WET = `
vec2 pdv = vWP.xz - uPond.xy;
float wet = (1.0 - smoothstep(uPond.w-0.05, uPond.w+0.3, vWP.y)) * (1.0 - smoothstep(uPond.z*1.2, uPond.z*1.6, length(pdv)));
diffuseColor.rgb *= mix(1.0, 0.42, wet);
float wetGloss = wet * smoothstep(uPond.w-0.12, uPond.w, vWP.y);
`;
const GROUND_BLEND = `
float above = vWP.y - terrH(vWP.xz);
float gbOn = step(0.001, uGB);
float gbl = (1.0 - smoothstep(0.0, max(uGB,0.001), above + (nz-0.5)*uGB*0.9)) * gbOn;
vec3 gcol = pow(texture2D(uGCol, vWP.xz*0.45).rgb, vec3(2.2));
gcol = mix(gcol, pow(tri(tMC, mp, bw).rgb, vec3(2.2))*uMossTint, 0.35*uMoss);
diffuseColor.rgb = mix(diffuseColor.rgb, gcol, gbl);
diffuseColor.rgb *= mix(1.0, 0.55, (1.0-smoothstep(0.0, uGB*1.8+0.01, above))*gbOn);
`;
const SURF_MAP = `
vec3 wn = normalize(vWN);
vec3 bw = pow(abs(wn), vec3(4.0)); bw /= (bw.x+bw.y+bw.z);
vec3 sp = vWP*uScale, mp = vWP*uMossScale;
float bh = tri(tBH, sp, bw).r, mh = tri(tMH, mp, bw).r;
float nz = vnoise(vWP*0.45)*0.6 + vnoise(vWP*1.7)*0.4;
float mfr = wn.y*0.75 + (nz-0.5)*1.3 + uMossBias + (mh-0.5)*0.35 - (bh-0.5)*0.7
          + uSide*dot(wn, vec3(0.6,0.0,0.8)) + uLow*(1.0-smoothstep(0.2,2.8,vLY));
vec4 gm = uTerr>0.5 ? maskAt(vWP.xz) : vec4(0.0);
mfr += gm.r*0.55*uContact*2.0 + gm.g*0.5;
float mossF = smoothstep(0.25, 0.5, mfr) * uMoss;
vec3 bc = pow(tri(tBC, sp, bw).rgb, vec3(2.2)) * (0.85 + 0.3*vnoise(vWP*0.15)) * uTint;
vec3 mc = pow(tri(tMC, mp, bw).rgb, vec3(2.2)) * uMossTint;
diffuseColor.rgb *= mix(bc, mc, mossF);
diffuseColor.rgb *= mix(1.0, 0.5, gm.r*uContact*2.0) * mix(1.0, 0.72, gm.g);
${GROUND_BLEND}
${WET}
#ifdef SURF_PAINT
  diffuseColor.a *= smoothstep(0.25, 0.75, gm.b + (nz-0.5)*0.55);
  if(diffuseColor.a < 0.01) discard;
#endif
`;
const SURF_NRM = `
vec3 wnB = triN(tBN, sp, wn, bw, uNrm), wnM = triN(tMN, mp, wn, bw, 1.0);
normal = normalize((viewMatrix * vec4(normalize(mix(mix(wnB, wnM, mossF), vec3(0.0,1.0,0.0), gbl*0.5)), 0.0)).xyz);
`;
const VTX_WORLD = `
      vec4 wp4 = vec4(transformed,1.0); vec3 wn3 = objectNormal;
      #ifdef USE_INSTANCING
        wp4 = instanceMatrix*wp4; wn3 = mat3(instanceMatrix)*wn3;
      #endif
      wp4 = modelMatrix*wp4; vWP = wp4.xyz; vWN = normalize(mat3(modelMatrix)*wn3); vLY = transformed.y;`;

// Permukaan triplanar (tanah, kulit kayu, log). u = uniform bersama per jenis.
// o.terrain: baca mask kontak/rumput; o.sway: ikut angin; o.paint: lapisan cat di atas medan lain (alpha dari mask.b)
function makeSurface(set, u, o={}){
  const m=new THREE.MeshStandardMaterial({roughness:1, metalness:0});
  if(o.paint){ m.transparent=true; m.depthWrite=false; m.polygonOffset=true; m.polygonOffsetFactor=-2; m.polygonOffsetUnits=-4; }
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms,{
      tBC:TS[set].col, tBN:TS[set].nrm, tBR:TS[set].rough, tBH:TS[set].height,
      tMC:TS.moss.col, tMN:TS.moss.nrm, tMR:TS.moss.rough, tMH:TS.moss.height,
      uScale:u.scale, uTint:u.tint, uMossScale:U.mossScale, uMossTint:U.mossTint, uMoss:U.moss, uMossBias:u.moss,
      uNrm:u.nrm, uSide:{value:o.side||0}, uLow:{value:o.low||0}, uPond:U.pond, uContact:U.contact,
      uHM:U.hm, uHMP:U.hmP, uMask:U.mask, uGCol:U.gcol, uGB:u.gb||{value:0}, uTerr:{value:o.terrain?1:0}
    });
    let vs='varying vec3 vWP;\nvarying vec3 vWN;\nvarying float vLY;\n' + sh.vertexShader;
    if(o.sway){ swayUniforms(sh); vs=swayVertex(vs,1,false).replace(SWAY_PROJECT, SWAY_PROJECT+VTX_WORLD); }
    else vs=vs.replace('#include <project_vertex>', '#include <project_vertex>'+VTX_WORLD);
    sh.vertexShader=vs;
    sh.fragmentShader = (o.paint?'#define SURF_PAINT\n':'') + SURF_HEAD + sh.fragmentShader
      .replace('#include <map_fragment>', SURF_MAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(tri(tBR, sp, bw).r, tri(tMR, mp, bw).r, mossF), 0.18, wetGloss);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n'+SURF_NRM);
  };
  m.customProgramCacheKey=()=>'fsurf_'+set+(o.sway?'_s':'')+(o.terrain?'_t':'')+(o.paint?'_p':'')+(o.side||0)+(o.low||0);
  if(o.sway) m.userData.depth=swayDepthMat(null,0,1,false);
  return m;
}

// Batu scan: peta asli model + lumut triplanar + basah + pangkal menyatu ke tanah
const RU = { moss:{value:-0.05}, gb:{value:0.35}, tint:{value:new THREE.Color(1,1,1)} };
const SCAN_MAP = `#include <map_fragment>
diffuseColor.rgb *= uTint;
vec3 wn = normalize(vWN);
vec3 bw = pow(abs(wn), vec3(4.0)); bw /= (bw.x+bw.y+bw.z);
vec3 mp = vWP*uMossScale;
float mh = tri(tMH, mp, bw).r;
float nz = vnoise(vWP*0.45)*0.6 + vnoise(vWP*1.7)*0.4;
${WET}
float mossF = smoothstep(0.3, 0.55, wn.y*0.85 + (nz-0.5)*1.3 + uMossBias + (mh-0.5)*0.35) * uMoss * (1.0-wet*0.8);
diffuseColor.rgb = mix(diffuseColor.rgb, pow(tri(tMC, mp, bw).rgb, vec3(2.2))*uMossTint*mix(1.0,0.42,wet), mossF);
${GROUND_BLEND}
`;
const scanCache=new Map();
function makeScanRock(src){
  if(scanCache.has(src)) return scanCache.get(src);
  const m=new THREE.MeshStandardMaterial({map:src.map, normalMap:src.normalMap, normalScale:src.normalScale.clone(),
    roughnessMap:src.roughnessMap, aoMap:src.aoMap, aoMapIntensity:1, roughness:1, metalness:0});
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms,{ tMC:TS.moss.col, tMN:TS.moss.nrm, tMR:TS.moss.rough, tMH:TS.moss.height,
      uMossScale:U.mossScale, uMossTint:U.mossTint, uMoss:U.moss, uMossBias:RU.moss, uPond:U.pond, uTint:RU.tint,
      uHM:U.hm, uHMP:U.hmP, uMask:U.mask, uGCol:U.gcol, uGB:RU.gb, uTerr:{value:0}, uContact:U.contact });
    sh.vertexShader = 'varying vec3 vWP;\nvarying vec3 vWN;\nvarying float vLY;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>'+VTX_WORLD);
    sh.fragmentShader = SURF_HEAD + sh.fragmentShader
      .replace('#include <map_fragment>', SCAN_MAP)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(mix(roughnessFactor, tri(tMR, mp, bw).r, mossF), 0.18, wetGloss);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize(mix(normal, (viewMatrix*vec4(triN(tMN, mp, wn, bw, 1.0),0.0)).xyz, mossF));\n normal = normalize(mix(normal, (viewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz, gbl*0.5));');
  };
  m.customProgramCacheKey=()=>'fscanrock';
  scanCache.set(src,m); return m;
}
function rockParts(gltf){
  const out=[]; gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o=>{
    if(!o.isMesh) return;
    const g=o.geometry.clone(), m=o.matrixWorld.clone(); m.setPosition(0,0,0); g.applyMatrix4(m);
    g.computeBoundingBox(); const b=g.boundingBox, c=new THREE.Vector3(); b.getCenter(c);
    g.translate(-c.x,-b.min.y,-c.z); g.computeBoundingBox(); g.computeBoundingSphere();
    if(g.attributes.uv && !g.attributes.uv2) g.setAttribute('uv2',g.attributes.uv);
    g.userData.keep=true;
    out.push({g, mat:makeScanRock(o.material), size:g.boundingBox.getSize(new THREE.Vector3())});
  });
  return out;
}

// Daun / pakis / rumput. mode 1 = ikut angin pohon (daun & semak), 2 = pangkal diam (rumput, pakis)
function makeLeafMat(o){
  const grass=!!o.grass;
  const m=new THREE.MeshStandardMaterial({map:o.map, alphaTest:grass?0.32:0.4, side:THREE.DoubleSide, roughness:grass?0.92:0.86, metalness:0});
  const tint=o.tint||{value:new THREE.Color(1,1,1)}, atlas={value:o.atlasX||1};
  m.userData.atlas=atlas;
  m.onBeforeCompile = sh => {
    swayUniforms(sh, o.wa);
    Object.assign(sh.uniforms,{uTransl:U.transl, uSunView:U.sunView, uAtlasX:atlas, uAnchor:{value:grass?1:0}, uTint:tint,
      uFolBright:U.folBright, uFolSat:U.folSat, uFolCon:U.folCon, uFolEnv:U.folEnv, uTranslEnv:U.translEnv, uFolSatEnv:U.folSatEnv});
    sh.vertexShader = swayVertex('attribute vec3 aOut;\nattribute float aAtlas;\nuniform float uAtlasX, uAnchor;\n' + sh.vertexShader
      .replace('#include <uv_vertex>', ATLAS_UV)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(mix(normal, aOut, mix(0.8, 0.95, uAnchor)));'), o.mode, o.mode===1);
    sh.fragmentShader = 'uniform float uTransl, uAnchor, uFolBright, uFolSat, uFolCon, uFolEnv, uTranslEnv, uFolSatEnv;\nuniform vec3 uSunView, uTint;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        { vec2 dx=dFdx(vUv*1024.0), dy=dFdy(vUv*1024.0);
          float lod=max(0.0, 0.5*log2(max(dot(dx,dx),dot(dy,dy))));
          diffuseColor.a *= 1.0 + lod*0.28; }
        diffuseColor.rgb *= uTint;
        { float fl=dot(diffuseColor.rgb,vec3(0.2126,0.7152,0.0722)); diffuseColor.rgb=max(mix(vec3(fl),diffuseColor.rgb,uFolSat*uFolSatEnv),0.0)*uFolBright*uFolEnv; }
        if(uAnchor>0.5) diffuseColor.rgb *= mix(1.0, mix(0.22, 1.0, smoothstep(0.0, 0.45, vUv.y)), uFolCon);`)
      .replace('#include <normal_fragment_begin>', `
        float faceDirection = gl_FrontFacing ? 1.0 : -1.0;
        vec3 normal = normalize(vNormal);
        vec3 geometryNormal = normal;`)
      .replace('#include <tonemapping_fragment>', `
        float tsh = 1.0;
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
          tsh = getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]);
        #endif
        vec3 e2f = normalize(-vViewPosition);
        float bl = pow(max(dot(e2f, uSunView), 0.0), 2.5);
        gl_FragColor.rgb += diffuseColor.rgb * vec3(1.0,0.82,0.42) * (bl*1.3 + 0.05) * mix(0.05,1.0,tsh) * uTransl * uTranslEnv * mix(1.0, 0.45, uAnchor);
        { vec3 mid=vec3(dot(gl_FragColor.rgb,vec3(0.2126,0.7152,0.0722))); gl_FragColor.rgb = mix(mid*0.85+0.04, gl_FragColor.rgb, clamp(uFolCon,0.0,2.0)); }
        #include <tonemapping_fragment>`);
  };
  m.customProgramCacheKey = () => 'fleaf'+o.mode+'_'+(o.atlasX||1)+'_'+grass;
  m.userData.depth=swayDepthMat(o.map, 0.4, o.mode, o.mode===1, o.wa, atlas);
  return m;
}

/* ---------------- aset ---------------- */
let assetsPromise=null;
function loadAssets(onProgress){
  if(assetsPromise) return assetsPromise;
  const mgr=new THREE.LoadingManager(), ld=new THREE.TextureLoader(mgr), out={};
  for(const set of ['bark','ground','moss']){
    out[set]={};
    for(const m of ['col','nrm','rough','height']){
      const t=ld.load(`${DIR}${set}_${m}.jpg`); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.anisotropy=8; out[set][m]=t;
    }
  }
  const pine=pineBarkTex(); out.pine=pine;
  const raw={leafCol:ld.load(DIR+'leafset_col.jpg'), leafA:ld.load(DIR+'leafset_alpha.jpg'), fernCol:ld.load(DIR+'fern_col.jpg'), fernA:ld.load(DIR+'fern_alpha.jpg'),
    g1c:ld.load(DIR+'grass1_col.jpg'), g1a:ld.load(DIR+'grass1_alpha.jpg'), g2c:ld.load(DIR+'grass2_col.jpg'), g2a:ld.load(DIR+'grass2_alpha.jpg')};
  for(const k of ['water_nrm1','water_nrm2']){ const t=ld.load(DIR+k+'.jpg'); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.anisotropy=8; out[k]=t; }
  const gl=new THREE.GLTFLoader(), models={};
  const mp=ROCK_MODELS.map(n=>new Promise((ok,no)=>
    gl.load(`assets/models/forest/${n}/${n}.gltf`, g=>{ models[n]=rockParts(g); ok(); }, undefined, ()=>no(new Error('Gagal memuat model '+n)))));
  out.models=models;
  const tp=new Promise((res,rej)=>{
    mgr.onProgress=(u,i,n)=>onProgress&&onProgress(`Memuat tekstur hutan… ${i}/${n}`);
    mgr.onLoad=()=>{
      out.leaf=canvasTex(leafClusterTex(rgbaCanvas(raw.leafCol.image, raw.leafA.image)));
      out.fern=canvasTex(fernTex(rgbaCanvas(raw.fernCol.image, raw.fernA.image)));
      out.grass=canvasTex(grassTuftTex(rgbaCanvas(raw.g1c.image, raw.g1a.image), rgbaCanvas(raw.g2c.image, raw.g2a.image)));
      out.needle=canvasTex(needleTex());
      out.def={leaf:out.leaf, fern:out.fern, grass:out.grass, ground:out.ground.col, bark:out.bark.col, moss:out.moss.col, pine:out.pine.col, needle:out.needle};
      for(const s of ['ground','bark','moss','pine']) for(const m of ['col','nrm','rough','height']) TS[s][m].value=out[s][m];
      U.gcol.value=out.ground.col;
      res();
    };
    mgr.onError=u=>rej(new Error('Gagal memuat '+u));
  });
  assetsPromise=Promise.all([tp,...mp]).then(()=>out);
  assetsPromise.catch(()=>{ assetsPromise=null; });
  return assetsPromise;
}

/* ---------------- material set + gaya ---------------- */
// Satu set material untuk satu adegan. applyStyle(P) memperbarui semua uniform dari parameter gaya.
function createMaterials(TEX){
  const MU={
    ground:{scale:{value:new THREE.Vector3()}, tint:{value:new THREE.Color()}, moss:{value:0}, nrm:{value:1}},
    bark:{scale:{value:new THREE.Vector3()}, tint:{value:new THREE.Color()}, moss:{value:0}, nrm:{value:1}, gb:{value:0.55}},
    log:{scale:{value:new THREE.Vector3()}, gb:{value:0.3}},
    shrub:{scale:{value:new THREE.Vector3()}, gb:{value:0.15}},
    pine:{scale:{value:new THREE.Vector3()}, tint:{value:new THREE.Color()}, moss:{value:0}, nrm:{value:1}, gb:{value:0.5}},
    needleTint:{value:new THREE.Color()}, leafTint:{value:new THREE.Color()}, shrubTint:{value:new THREE.Color()}, fernTint:{value:new THREE.Color()}, grassTint:{value:new THREE.Color()}
  };
  for(const k of ['log','shrub']){ MU[k].tint=MU.bark.tint; MU[k].moss=MU.bark.moss; MU[k].nrm=MU.bark.nrm; }
  const MAT={
    ground: makeSurface('ground', MU.ground, {terrain:true}),
    groundPaint: makeSurface('ground', MU.ground, {terrain:true, paint:true}),
    trunk:  makeSurface('bark', MU.bark, {side:0.3, low:0.7, sway:true}),
    pine:   makeSurface('pine', MU.pine, {side:0.2, low:0.6, sway:true}),
    needle: makeLeafMat({map:TEX.needle, mode:1, tint:MU.needleTint}),
    shrub:  makeSurface('bark', MU.shrub, {sway:true}),
    log:    makeSurface('bark', MU.log, {}),
    leaf:   makeLeafMat({map:TEX.leaf, mode:1, tint:MU.leafTint}),
    shrubLeaf: makeLeafMat({map:TEX.leaf, mode:1, tint:MU.shrubTint}),
    fern:   makeLeafMat({map:TEX.fern, mode:2, wa:0.5, atlasX:0.5, tint:MU.fernTint}),
    grass:  makeLeafMat({map:TEX.grass, mode:2, wa:1, atlasX:0.5, grass:true, tint:MU.grassTint})
  };
  function applyStyle(P){
    U.moss.value=P.moss.on?1:0; U.mossScale.value=P.moss.scale; U.mossTint.value.copy(lin(P.moss.tint));
    const F=P.fx; U.wind.value=F.wind?1:0; U.windStr.value=F.windStr; U.windSpd.value=F.windSpd; U.transl.value=F.transl;
    U.contact.value=P.terrain.contact; U.folBright.value=F.folBright; U.folSat.value=F.folSat; U.folCon.value=F.folCon;
    const PN=P.pines; MU.pine.scale.value.set(.55,.3,.55).multiplyScalar(PN.barkScale); MU.pine.tint.value.copy(lin(PN.barkTint)); MU.pine.moss.value=PN.barkMoss; MU.pine.nrm.value=PN.barkNrm; MU.pine.gb.value=P.trees.baseBlend*0.9;
    MU.needleTint.value.copy(lin(PN.needleTint));
    const T=P.terrain; MU.ground.scale.value.setScalar(T.scale); MU.ground.tint.value.copy(lin(T.tint)); MU.ground.moss.value=T.moss; MU.ground.nrm.value=T.nrm;
    const B=P.trees; MU.bark.scale.value.set(.7,.45,.7).multiplyScalar(B.barkScale); MU.log.scale.value.set(.7,.7,.45).multiplyScalar(B.barkScale);
    MU.shrub.scale.value.set(2.2,1.4,2.2).multiplyScalar(B.barkScale);
    MU.bark.tint.value.copy(lin(B.barkTint)); MU.bark.moss.value=B.barkMoss; MU.bark.nrm.value=B.barkNrm; MU.bark.gb.value=B.baseBlend;
    MU.leafTint.value.copy(lin(B.leafTint)); MU.shrubTint.value.copy(lin(P.shrubs.tint)); MU.fernTint.value.copy(lin(P.ferns.tint)); MU.grassTint.value.copy(lin(P.grass.tint));
    RU.moss.value=P.rocks.moss; RU.gb.value=P.rocks.baseBlend; RU.tint.value.copy(lin(P.rocks.tint));
  }
  // tekstur unggahan (slot → url); kosong = tekstur bawaan
  const texSrc={};
  async function setTexture(slot, url){
    const def=TEX.def[slot]; let tex=def;
    if(url){
      const img=await loadImg(url);
      if(slot==='leaf'||slot==='fern'||slot==='grass'||slot==='needle') tex=canvasTex(imgCanvas(img));
      else { tex=new THREE.Texture(img); tex.wrapS=tex.wrapT=THREE.RepeatWrapping; tex.anisotropy=8; tex.needsUpdate=true; }
    }
    if(texSrc[slot] && texSrc[slot]!==def) texSrc[slot].dispose();
    texSrc[slot]=tex;
    if(slot==='ground'){ TS.ground.col.value=tex; U.gcol.value=tex; }
    else if(slot==='bark') TS.bark.col.value=tex;
    else if(slot==='moss') TS.moss.col.value=tex;
    else if(slot==='pine') TS.pine.col.value=tex;
    else {
      const mats=slot==='leaf'?[MAT.leaf,MAT.shrubLeaf]:slot==='fern'?[MAT.fern]:slot==='needle'?[MAT.needle]:[MAT.grass];
      const ax=(slot==='leaf'||slot==='needle'||url)?1:0.5;
      mats.forEach(m=>{ m.map=tex; m.userData.depth.map=tex; m.userData.atlas.value=ax; });
    }
  }
  async function applyTextures(textures){
    for(const slot of ['ground','bark','moss','pine','leaf','fern','grass','needle']){
      const want=(textures&&textures[slot])||'';
      if((applyTextures.cur[slot]||'')===want) continue;
      applyTextures.cur[slot]=want;
      try{ await setTexture(slot,want); }catch(e){ console.warn('[Forest] tekstur',slot,e); }
    }
  }
  applyTextures.cur={};
  return {MU, MAT, applyStyle, setTexture, applyTextures};
}

/* ---------------- generator geometri ---------------- */
const _q=new THREE.Quaternion(), _q2=new THREE.Quaternion(), _Z=new THREE.Vector3(0,0,1), UP=new THREE.Vector3(0,1,0);
function pushCard(list,pos,out,scale,col){
  const n=out.clone().lerp(new THREE.Vector3(R(-1,1),R(-1,1),R(-1,1)).normalize(),0.6).normalize();
  _q.setFromUnitVectors(_Z,n); _q2.setFromAxisAngle(n,R(0,6.28)); const q=_q2.clone().multiply(_q);
  const lo=out.clone().applyQuaternion(q.clone().invert());
  list.push({m:new THREE.Matrix4().compose(pos,q,new THREE.Vector3(scale,scale,scale)), o:lo, c:col});
}
function taperTube(points, r0, r1, radial){
  const curve=new THREE.CatmullRomCurve3(points), tub=Math.max(4,(points.length-1)*3);
  const g=new THREE.TubeGeometry(curve,tub,1,radial,false), p=g.attributes.position, Pt=new THREE.Vector3();
  for(let i=0;i<=tub;i++){
    curve.getPointAt(i/tub,Pt); const rr=mix(r0,r1,i/tub);
    for(let j=0;j<=radial;j++){ const k=i*(radial+1)+j; p.setXYZ(k, Pt.x+(p.getX(k)-Pt.x)*rr, Pt.y+(p.getY(k)-Pt.y)*rr, Pt.z+(p.getZ(k)-Pt.z)*rr); }
  }
  return {g,curve};
}
function grow(geos,twigs,start,dir,len,rad,depth,o){
  const pts=[start.clone()], d=dir.clone(), segs=o.segs[depth]; let p=start.clone();
  const droop=len>5?0.06:0, lift=depth===0?o.lift0:o.lift;
  for(let s=1;s<=segs;s++){ d.add(new THREE.Vector3(R(-o.jit,o.jit), lift-droop*s, R(-o.jit,o.jit))).normalize(); p=p.clone().addScaledVector(d,len/segs); pts.push(p); }
  const {g,curve}=taperTube(pts, rad, rad*0.4, o.radial[depth]); geos.push(g);
  twigs.push({p:p.clone(), w:depth, d:d.clone()});
  if(depth>=1) twigs.push({p:curve.getPointAt(0.55), w:depth+0.5, d:d.clone()});
  if(depth>=o.maxDepth || rad<o.minRad) return;
  const n=Math.floor(R(o.kids[0],o.kids[1]));
  for(let i=0;i<n;i++){
    const t=R(0.35,0.92), sp=curve.getPointAt(t), tan=curve.getTangentAt(t);
    const side=new THREE.Vector3(R(-1,1),R(-0.1,0.7),R(-1,1)).normalize();
    const cd=tan.clone().lerp(side,R(.45,.75)).normalize();
    grow(geos,twigs,sp,cd,len*R(.4,.62),mix(rad,rad*0.4,t)*R(.55,.75),depth+1,o);
  }
}
const TREE_O={maxDepth:2, minRad:0.03, radial:[8,6,4], segs:[5,4,4], lift0:0.07, lift:0.1, jit:0.22, kids:[2,3.6]};
const SHRUB_O={maxDepth:2, minRad:0.004, radial:[5,4,3], segs:[3,3,2], lift0:0.12, lift:0.08, jit:0.3, kids:[1.6,3]};

// Pohon di koordinat lokal (pangkal di 0,0,0). TR = P.trees. Hasil: {geo, cards}
function makeTree(TR, r0, h){
  const lean=new THREE.Vector2(R(-1,1),R(-1,1)).multiplyScalar(R(.2,1)*TR.lean/0.6);
  const off=y=>{ const t=y/h; return [lean.x*t*t*h*0.06, lean.y*t*t*h*0.06]; };
  const g=new THREE.CylinderGeometry(1,1,h,28,40,true); g.translate(0,h/2,0);
  const p=g.attributes.position, seed=R(0,100);
  for(let i=0;i<p.count;i++){
    const px=p.getX(i), py=p.getY(i), pz=p.getZ(i), th=Math.atan2(px,pz);
    let r=mix(r0,r0*0.45,py/h);
    r*=1+0.9*Math.exp(-py*1.4)*(0.55+0.45*Math.max(0,Math.sin(th*5+seed)));
    r*=1+(vn3(Math.cos(th)*1.2+seed,py*0.35,Math.sin(th)*1.2)-0.5)*0.12;
    const [ox,oz]=off(py);
    p.setXYZ(i,Math.sin(th)*r+ox, py<0.01?-0.6:py, Math.cos(th)*r+oz);
  }
  g.computeVertexNormals();
  const geos=[g], twigs=[];
  const nb=Math.max(1,Math.round(TR.branches+R(-1.5,1.5))), a0=R(0,6.28), crown=TR.crown+R(-.08,.08);
  for(let b=0;b<nb;b++){
    const y=h*mix(crown,0.93,b/nb+R(-.05,.05)), [ox,oz]=off(y), ang=a0+b*2.4+R(-.4,.4);
    const dir=new THREE.Vector3(Math.cos(ang),R(.25,.75),Math.sin(ang)).normalize();
    grow(geos,twigs,new THREE.Vector3(ox,y,oz),dir,R(4,7.5)*(1.1-y/h*0.4)*TR.branchLen,mix(r0,r0*.45,y/h)*R(.45,.6),0,TREE_O);
  }
  const [tx,tz]=off(h*0.97);
  grow(geos,twigs,new THREE.Vector3(tx,h*0.97,tz),new THREE.Vector3(R(-.2,.2),1,R(-.2,.2)).normalize(),R(3,5)*TR.branchLen,r0*0.42,1,TREE_O);
  const geo=mergeGeos(geos); geos.forEach(q=>q.dispose());
  const cards=[], v=TR.leafVar;
  for(const tw of twigs){
    if(tw.w%1) continue;
    const n=Math.round((tw.w===2?6:tw.w===1?7:5)*TR.leafDensity), rr=tw.w===2?1.0:1.3;
    for(let k=0;k<n;k++){
      const d=new THREE.Vector3(R(-1,1),R(-.5,.7),R(-1,1)).multiplyScalar(rr);
      const out=d.clone().add(new THREE.Vector3(0,rr*0.7,0)).normalize();
      const kk=R(1-v*1.1,1-v*0.1);
      pushCard(cards,tw.p.clone().add(d),out,R(1.1,1.8)*TR.leafSize,new THREE.Color(kk*R(.85,1.05),kk,kk*R(.7,.9)));
    }
  }
  return {geo, cards};
}
// Semak: batang & ranting kayu, daun menempel di ujung & tengah ranting. SH = P.shrubs
function makeShrub(SH, scale=1){
  const h=SH.height*R(.55,1.35)*scale, twigs=[], geos=[];
  const ns=Math.max(1,Math.round(SH.stems+R(-1,1)));
  for(let s=0;s<ns;s++){
    const a=R(0,6.28), sprd=R(.15,.55)*SH.spread;
    const dir=new THREE.Vector3(Math.cos(a)*sprd,1,Math.sin(a)*sprd).normalize();
    grow(geos,twigs,new THREE.Vector3(Math.cos(a)*R(0,.08),0,Math.sin(a)*R(0,.08)),dir,h*R(.55,.8),0.012+0.012*h*R(.8,1.2),0,SHRUB_O);
  }
  const geo=mergeGeos(geos); geos.forEach(g=>g.dispose());
  const cards=[];
  for(const tw of twigs){
    if(tw.w<1) continue;
    const n=Math.max(1,Math.round((tw.w>=2?3:2)*SH.leafDensity+R(-.5,.5)));
    for(let k=0;k<n;k++){
      const d=new THREE.Vector3(R(-1,1),R(-.3,.5),R(-1,1)).multiplyScalar(0.18*SH.leafSize*Math.sqrt(h));
      const out=tw.d.clone().multiplyScalar(0.6).add(d.clone().normalize()).add(new THREE.Vector3(0,0.4,0)).normalize();
      const kk=R(.85,1.1);
      pushCard(cards,tw.p.clone().add(d),out,R(.45,.75)*SH.leafSize*Math.sqrt(h/1.6),new THREE.Color(kk*R(.95,1.12),kk*R(1.0,1.12),kk*R(.6,.8)));
    }
  }
  return {geo, cards, h};
}
// Pakis: kartu tangkai mengelilingi satu titik (koordinat dunia)
function fernCards(FN, base, list, scale=1){
  const s=R(.6,1.15)*FN.size*scale, nf=Math.max(2,Math.round(FN.fronds+R(-1.5,1.5)));
  for(let k=0;k<nf;k++){
    const yaw=k/nf*6.28+R(-.3,.3), tilt=R(.7,1.2);
    const q=new THREE.Quaternion().setFromAxisAngle(UP,yaw).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),tilt));
    const lo=UP.clone().applyQuaternion(q.clone().invert());
    list.push({m:new THREE.Matrix4().compose(base,q,new THREE.Vector3(s,s,s)), o:lo, a:rng()<.5?0:.5, c:new THREE.Color(R(.8,1),R(.85,1),R(.75,.9))});
  }
}
// Rumpun rumput: hgt/wid, normal tanah (Vector3), posisi dunia
function grassCard(list, pos, nrm, G, shore=0){
  const hgt=R(.32,.65)*(1+shore*R(.5,1.0))*G.height, wid=hgt*R(1.1,1.5)*G.width;
  _q.setFromUnitVectors(UP,nrm.clone().lerp(UP,0.5).normalize()); _q2.setFromAxisAngle(UP,R(0,6.28)); const q=_q.clone().multiply(_q2);
  const dry=rng()<G.dry;
  list.push({m:new THREE.Matrix4().compose(new THREE.Vector3(pos.x,pos.y-0.04,pos.z),q,new THREE.Vector3(wid,hgt,wid)),
    o:UP.clone().applyQuaternion(q.clone().invert()), a:(shore>0.3||rng()<.45)?0.5:0,
    c:dry?new THREE.Color(0.95,0.85,0.45):new THREE.Color(R(.55,.75),R(.65,.82),R(.45,.62))});
}
function grassGeo(){ const cg=[]; for(let k=0;k<3;k++){ const pg=new THREE.PlaneGeometry(1,1); pg.translate(0,0.5,0); pg.rotateY(k*Math.PI/3); cg.push(pg); } return mergeGeos(cg); }
function fernGeo(){ const fg=new THREE.PlaneGeometry(.42,1.7); fg.translate(0,.85,0); return fg; }
function logGeo(){
  const lg=new THREE.CylinderGeometry(.45,.52,7.5,24,14,false), p=lg.attributes.position;
  for(let i=0;i<p.count;i++){ const x=p.getX(i),y=p.getY(i),z=p.getZ(i), n=1+(vn3(x*2,y*.6,z*2)-.5)*.18; p.setXYZ(i,x*n,y,z*n); }
  lg.computeVertexNormals(); return lg;
}
// InstancedMesh kartu (daun/pakis/rumput) dengan atribut aOut & aAtlas
function makeInst(list,geo,mat){
  if(!list.length) return null;
  const im=new THREE.InstancedMesh(geo,mat,list.length), outs=new Float32Array(list.length*3), atl=new Float32Array(list.length);
  list.forEach((l,i)=>{ im.setMatrixAt(i,l.m); im.setColorAt(i,l.c); outs.set([l.o.x,l.o.y,l.o.z],i*3); atl[i]=l.a||0; });
  geo.setAttribute('aOut',new THREE.InstancedBufferAttribute(outs,3));
  geo.setAttribute('aAtlas',new THREE.InstancedBufferAttribute(atl,1));
  im.castShadow=im.receiveShadow=true; im.frustumCulled=false; im.customDepthMaterial=mat.userData.depth;
  return im;
}
// Bentuk kolam tidak beraturan (faktor jari-jari menurut sudut)
const pondShape = (a, seed=0) => 1+0.4*(vn3(Math.cos(a)*1.4+7+seed,0.3,Math.sin(a)*1.4)-0.5);

/* ---------------- pinus: tekstur prosedural ---------------- */
// Kulit pinus: lempeng memanjang kemerahan dengan celah gelap & serpih abu (tileable, peta warna/normal/kasar/tinggi)
function pineBarkTex(){
  const N=512, NX=9, NY=4, r=mulberry32(77), pts=[];
  for(let j=0;j<NY;j++) for(let i=0;i<NX;i++) pts.push([(i+0.15+r()*0.7)/NX,(j+0.15+r()*0.7)/NY,r()]);
  const H=new Float32Array(N*N), C=new Float32Array(N*N*3), K=new Float32Array(N*N);
  for(let y=0;y<N;y++) for(let x=0;x<N;x++){
    const u=x/N, v=y/N, ci=Math.floor(u*NX), cj=Math.floor(v*NY); let f1=9,f2=9,id=0;
    for(let dj=-2;dj<=2;dj++) for(let di=-2;di<=2;di++){
      const ii=ci+di, jj=cj+dj, p=pts[((jj%NY+NY)%NY)*NX+((ii%NX+NX)%NX)];
      const ox=Math.floor(ii/NX), oy=Math.floor(jj/NY);
      const dx=(p[0]+ox-u)*NX, dy=(p[1]+oy-v)*NY*0.55, d=Math.sqrt(dx*dx+dy*dy);
      if(d<f1){ f2=f1; f1=d; id=p[2]; } else if(d<f2) f2=d;
    }
    const n=fbm3(u*24,v*6,id*9,3), fine=vn3(u*140,v*40,3.3);
    const crev=smoothstep(0.02,0.16+n*0.08,f2-f1);
    const flake=smoothstep(0.55,0.75,fbm3(u*14+id*5,v*5,1.7,3));
    const h=crev*(0.55+0.45*id)*(0.8+0.2*fine)-flake*0.12; H[y*N+x]=h;
    const plate=[mix(0.40,0.5,id)+n*0.06, mix(0.27,0.32,id)+n*0.04, mix(0.2,0.23,id)];
    const grey=[0.52,0.47,0.42], dark=[0.11,0.07,0.05], k=y*N+x;
    for(let c=0;c<3;c++){ let col=mix(plate[c],grey[c],flake*0.75*crev); col=mix(dark[c],col,crev); C[k*3+c]=col*(0.85+0.3*fine); }
    K[k]=mix(1,0.82,crev);
  }
  const mk=(fill)=>{ const cv=document.createElement('canvas'); cv.width=cv.height=N; const x=cv.getContext('2d'), id=x.createImageData(N,N); fill(id.data); x.putImageData(id,0,0);
    const t=new THREE.CanvasTexture(cv); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.anisotropy=8; return t; };
  const col=mk(d=>{ for(let i=0;i<N*N;i++){ d[i*4]=C[i*3]*255; d[i*4+1]=C[i*3+1]*255; d[i*4+2]=C[i*3+2]*255; d[i*4+3]=255; } });
  const nrm=mk(d=>{ for(let y=0;y<N;y++) for(let x=0;x<N;x++){ const g=(a,b)=>H[((b+N)%N)*N+((a+N)%N)];
    let nx=(g(x-1,y)-g(x+1,y))*6, ny=(g(x,y-1)-g(x,y+1))*6, nz=1; const l=Math.hypot(nx,ny,nz); const i=(y*N+x)*4;
    d[i]=(nx/l*0.5+0.5)*255; d[i+1]=(ny/l*0.5+0.5)*255; d[i+2]=(nz/l*0.5+0.5)*255; d[i+3]=255; } });
  const rough=mk(d=>{ for(let i=0;i<N*N;i++){ d[i*4]=d[i*4+1]=d[i*4+2]=K[i]*255; d[i*4+3]=255; } });
  const height=mk(d=>{ for(let i=0;i<N*N;i++){ d[i*4]=d[i*4+1]=d[i*4+2]=clamp01(H[i]*0.9+0.1)*255; d[i*4+3]=255; } });
  return {col,nrm,rough,height};
}
// Semprotan jarum pinus: ranting kecil cokelat + ratusan jarum berpasangan (pangkal di bawah kartu)
function needleTex(){
  const W=512, Hh=1024, c=document.createElement('canvas'); c.width=W; c.height=Hh; const x=c.getContext('2d'), r=mulberry32(19);
  x.lineCap='round';
  const path=(x0,y0,x1,y1,bow)=>t=>[mix(x0,x1,t)+Math.sin(t*3.1)*bow, mix(y0,y1,t)];
  const stem=(P,w0,w1,col)=>{ const n=14; for(let i=0;i<n;i++){ const a=P(i/n), b=P((i+1)/n); x.strokeStyle=col; x.lineWidth=mix(w0,w1,i/n); x.beginPath(); x.moveTo(a[0],a[1]); x.lineTo(b[0],b[1]); x.stroke(); } };
  // jarum: berkas berpasangan sepanjang ranting, condong ke ujung, lebih pendek di ujung
  const needles=(P,count,len,spread,tip0)=>{
    for(let i=0;i<count;i++){
      const t=Math.pow(r(),0.75), q=P(t), q2=P(Math.min(1,t+0.02)), dirA=Math.atan2(q2[0]-q[0],-(q2[1]-q[1]));
      for(const side of [-1,1]){
        const a=dirA+side*spread*(0.55+r()*0.6), L=len*(0.7+r()*0.45)*(1-t*tip0);
        const lum=0.75+r()*0.45, R0=Math.round(30*lum), G0=Math.round(58*lum+r()*10), B0=Math.round(34*lum+r()*8);
        const ex=q[0]+Math.sin(a)*L, ey=q[1]-Math.cos(a)*L, mx=q[0]+Math.sin(a)*L*0.5+side*3, my=q[1]-Math.cos(a)*L*0.56;
        x.strokeStyle=`rgb(${R0},${G0},${B0})`; x.lineWidth=1.1+r()*1.1; x.beginPath(); x.moveTo(q[0],q[1]); x.quadraticCurveTo(mx,my,ex,ey); x.stroke();
        if(r()<0.5){ x.strokeStyle='rgba(120,150,95,0.45)'; x.lineWidth=0.7; x.beginPath(); x.moveTo(mix(q[0],ex,0.55),mix(q[1],ey,0.55)); x.lineTo(ex,ey); x.stroke(); }
      }
    }
  };
  const main=path(256,1020,262,70,7);
  const subs=[[250,860,95,600,10],[262,760,420,470,-10],[252,620,120,380,8],[262,480,400,250,-8],[256,330,170,160,5],[258,250,350,120,-5]].map(v=>path(...v));
  stem(main,8,2,'#4e3322'); subs.forEach(P=>stem(P,3.5,1.2,'#553826'));
  subs.forEach(P=>needles(P,90,95,0.95,0.3));
  needles(main,260,135,0.85,0.4);
  // tunas ujung lebih terang
  x.globalCompositeOperation='source-atop'; const gr=x.createLinearGradient(0,0,0,Hh); gr.addColorStop(0,'rgba(140,170,90,0.22)'); gr.addColorStop(0.35,'rgba(0,0,0,0)'); x.fillStyle=gr; x.fillRect(0,0,W,Hh);
  x.globalCompositeOperation='source-over';
  return c;
}
/* ---------------- pinus: geometri ---------------- */
const PINE_TWIG={maxDepth:1, minRad:0.006, radial:[5,3], segs:[4,2], lift0:-0.02, lift:0.05, jit:0.12, kids:[2,4]};
function sprayCard(list, pos, dir, size, col){
  const d=dir.clone().normalize();
  let side=new THREE.Vector3().crossVectors(d,UP); if(side.lengthSq()<1e-4) side.set(1,0,0); side.normalize();
  side.applyAxisAngle(d,R(-0.6,0.6));
  const nrm=new THREE.Vector3().crossVectors(side,d).normalize();
  const m=new THREE.Matrix4().makeBasis(side,d,nrm), q=new THREE.Quaternion().setFromRotationMatrix(m);
  const lo=UP.clone().applyQuaternion(q.clone().invert()), sc=new THREE.Vector3(size*0.6,size,size*0.6);
  list.push({m:new THREE.Matrix4().compose(pos,q,sc), o:lo, c:col});
  // kartu kedua menyilang (diputar di sumbu ranting) agar semprotan bervolume
  const q2=q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),R(1.2,1.9)));
  list.push({m:new THREE.Matrix4().compose(pos,q2,sc.clone().multiplyScalar(0.85)), o:UP.clone().applyQuaternion(q2.clone().invert()), c:col.clone().multiplyScalar(0.92)});
}
// Pinus: batang lurus berlempeng, dahan berlingkar (whorl) yang menurun & melengkung, jarum di semprotan ranting. PN = P.pines
function makePine(PN, r0, h){
  const geos=[], cards=[];
  const g=new THREE.CylinderGeometry(1,1,h,22,36,true); g.translate(0,h/2,0);
  const p=g.attributes.position, seed=R(0,100), bend=new THREE.Vector2(R(-1,1),R(-1,1)).multiplyScalar(0.012*h);
  for(let i=0;i<p.count;i++){
    const px=p.getX(i), py=p.getY(i), pz=p.getZ(i), th=Math.atan2(px,pz), t=py/h;
    let r=r0*Math.pow(1-t*0.92,0.85)+0.015; r*=1+0.6*Math.exp(-py*2.2)*(0.6+0.4*Math.max(0,Math.sin(th*4+seed)));
    r*=1+(vn3(Math.cos(th)*1.5+seed,py*0.6,Math.sin(th)*1.5)-0.5)*0.08;
    p.setXYZ(i,Math.sin(th)*r+bend.x*t*t, py<0.01?-0.5:py, Math.cos(th)*r+bend.y*t*t);
  }
  g.computeVertexNormals(); geos.push(g);
  const axis=y=>{ const t=y/h; return new THREE.Vector3(bend.x*t*t,y,bend.y*t*t); };
  const y0=h*PN.crown, nW=Math.max(4,Math.round((h-y0)/1.1*PN.whorls)), maxL=h*0.24*PN.branchLen;
  const v=PN.needleVar;
  const spray=(pos,dir,size)=>{ const kk=R(1-v,1); sprayCard(cards,pos,dir,size*PN.needleSize,new THREE.Color(kk*R(0.85,1),kk,kk*R(0.8,0.95))); };
  // dahan mati di bawah tajuk
  for(let i=0;i<Math.round(6*PN.deadBranches);i++){
    const y=R(h*0.08,y0), a=R(0,6.28), base=axis(y), L=R(0.3,1.1);
    const d=new THREE.Vector3(Math.cos(a),R(-0.25,0.1),Math.sin(a)).normalize();
    const {g:bg}=taperTube([base,base.clone().addScaledVector(d,L*0.5),base.clone().addScaledVector(d,L)], 0.035, 0.008, 4); geos.push(bg);
  }
  for(let w=0;w<nW;w++){
    const t=w/(nW-1), y=mix(y0,h*0.97,t)+R(-0.2,0.2), base=axis(y);
    const L=maxL*Math.pow(1-t,0.85)*R(0.8,1.15)+0.35, nb=Math.round(R(4,6.5)), a0=R(0,6.28);
    for(let b=0;b<nb;b++){
      const a=a0+b/nb*6.283+R(-0.3,0.3), tilt=mix(-0.28*PN.droop, 0.45, t)+R(-0.08,0.08);
      const d=new THREE.Vector3(Math.cos(a),tilt,Math.sin(a)).normalize();
      const pts=[base.clone()]; let q=base.clone(); const dd=d.clone();
      for(let s=1;s<=4;s++){ dd.y-=0.09*PN.droop*(1-t)*s; dd.normalize(); q=q.clone().addScaledVector(dd,L/4); pts.push(q); }
      q.y+=0.12*L*(1-t); pts[4].copy(q);
      const rad=Math.max(0.012,r0*0.16*Math.pow(1-t,0.9));
      const {g:bg,curve}=taperTube(pts,rad,rad*0.25,5); geos.push(bg);
      const n=Math.max(2,Math.round(L*2.6*PN.needleDensity));
      for(let k=0;k<n;k++){
        const u=mix(0.12,1,k/(n-1||1)), pt=curve.getPointAt(Math.min(u,0.999)), tan=curve.getTangentAt(Math.min(u,0.999));
        const sideA=R(0.5,1.1)*(k%2?1:-1), sd=tan.clone().applyAxisAngle(UP,sideA); sd.y+=R(0.05,0.35);
        spray(pt,sd,R(0.75,1.05)*(0.7+0.3*L/maxL));
        if(u>0.55 && rng()<0.5) spray(pt,tan.clone().add(new THREE.Vector3(0,0.25,0)),R(0.45,0.65));
      }
      spray(curve.getPointAt(0.999), curve.getTangentAt(0.999).add(new THREE.Vector3(0,0.2,0)), R(0.85,1.1));
      if(L>1.2) for(let k=0;k<Math.round(L*0.8);k++){
        const u=R(0.3,0.85), sp=curve.getPointAt(u), tan=curve.getTangentAt(u), sd=tan.clone().applyAxisAngle(UP,R(-1.1,1.1)); sd.y=R(-0.15,0.15); sd.normalize();
        const tw=[sp.clone(), sp.clone().addScaledVector(sd,L*0.15), sp.clone().addScaledVector(sd,L*0.3)];
        const {g:tg}=taperTube(tw,rad*0.35,rad*0.12,3); geos.push(tg);
        spray(tw[2],sd.clone().add(new THREE.Vector3(0,0.2,0)),R(0.65,0.85)); spray(tw[1],sd.clone().applyAxisAngle(UP,R(-0.8,0.8)),R(0.55,0.75));
      }
    }
  }
  const top=axis(h*0.99); for(let i=0;i<5;i++) spray(top.clone().add(new THREE.Vector3(R(-.1,.1),R(-.3,0),R(-.1,.1))), new THREE.Vector3(R(-.3,.3),1,R(-.3,.3)), R(0.55,0.8));
  const geo=mergeGeos(geos); geos.forEach(q=>q.dispose());
  return {geo, cards, r0, h};
}
// kartu jarum: pangkal di titik ranting
function needleGeo(){ const g=new THREE.PlaneGeometry(1,1); g.translate(0,0.5,0); return g; }

window.ForestCore = {
  DEFAULTS, ROCK_MODELS, ROCK_LABELS, withDefaults, clone, deepMerge,
  mulberry32, setRng, seedRng, rand, R, mix, smoothstep, clamp01, vn3, fbm2, lin,
  U, TS, RU, HM_GLSL, setHeightmap, loadAssets, createMaterials, makeSurface, makeScanRock, makeLeafMat, swayDepthMat,
  canvasTex, imgCanvas, loadImg, mergeGeos, taperTube, pushCard, makeTree, makePine, needleGeo, makeShrub, fernCards, grassCard, grassGeo, fernGeo, logGeo, makeInst, pondShape
};
})();
