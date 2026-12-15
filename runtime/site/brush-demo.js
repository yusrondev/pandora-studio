/* PandoraStudio landing: mini editor with two Terra Paint brushes, copied from the Studio.
   Ground: the default Studio canvas (80 m, flat, Terra base colour #a1998c) rendered with the Terra Paint
   ground shader (TERRAIN_PARS) and its GPU-baked materials (BAKE_FS), both copied verbatim from
   js/terrain/terra-paint.js. Only the two layers the cliff tool paints are baked (rock, dry earth).
   Pine: the "Pinus" plant of Terra Paint (needle atlas + buildTree pine, a bit lighter).
   Cliff: the "Tebing" sculpt tool (sculptAt, tool 'cliff') with the Studio defaults (size 6, height 10,
   strength 0.5, natural shape) and its rock / weathered-earth splat painting. Shift / right click carves.
   three.js is loaded only when the demo scrolls into view. No inline script (site CSP). */
(function () {
    'use strict';

    var root = document.querySelector('[data-brush-demo]');
    if (!root) return;

    var stage = root.querySelector('.bd-stage');
    var hint = root.querySelector('.bd-hint');
    var hintText = root.querySelector('.bd-hint-text');
    var counter = root.querySelector('[data-bd-count]');
    var cta = root.querySelector('.bd-cta');
    var coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

    var tag = root.querySelector('.ed-tag');
    // site language (site.js sets <html lang> and fires 'site:lang'); Indonesian is the default
    function L(id, en) { return (document.documentElement.lang || 'id').slice(0, 2) === 'en' ? en : id; }
    var buttons = root.querySelectorAll('[data-bd-tool]');

    function loadThree(cb) {
        if (window.THREE) return cb();
        var s = document.createElement('script');
        s.src = root.getAttribute('data-three');
        s.onload = cb;
        s.onerror = function () { root.classList.add('bd-failed'); };
        document.head.appendChild(s);
    }

    var started = false;
    var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
            if (e.isIntersecting && !started) { started = true; loadThree(init); }
            if (window.__bdVisible) window.__bdVisible(e.isIntersecting);
        });
    }, { rootMargin: '300px 0px' });
    io.observe(root);

    function init() {
        var THREE = window.THREE;
        var canvas = document.createElement('canvas');
        var gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
        if (!gl) { root.classList.add('bd-failed'); return; }

        // ---------------- renderer / scene (Studio: ACES tone mapping, sRGB output, "day" sky lights) ----------------
        var renderer = new THREE.WebGLRenderer({ canvas: canvas, context: gl, antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 1.75));
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.outputEncoding = THREE.sRGBEncoding;
        renderer.toneMappingExposure = 1.0;
        stage.appendChild(canvas);
        var WEBGL2 = !!(renderer.capabilities && renderer.capabilities.isWebGL2);

        var BG = 0x0b0c0e;
        var scene = new THREE.Scene();
        scene.background = new THREE.Color(BG);
        scene.fog = new THREE.Fog(BG, 150, 330);

        var camera = new THREE.PerspectiveCamera(32, 2, 1, 900);
        var target = new THREE.Vector3(0, 3, 0);

        scene.add(new THREE.HemisphereLight(0xedf4fc, 0x33333e, 0.65));
        scene.add(new THREE.AmbientLight(0x7397c0, 0.85));
        var sun = new THREE.DirectionalLight(0xfffae6, 2.1);
        // azimuth 300, elevation 45 like the "day" preset
        sun.position.set(Math.sin(300 * Math.PI / 180) * 70, 70, Math.cos(300 * Math.PI / 180) * 70);
        sun.castShadow = true;
        sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
        var sc = sun.shadow.camera;
        sc.left = -52; sc.right = 52; sc.top = 52; sc.bottom = -52; sc.near = 1; sc.far = 240;
        sun.shadow.bias = -0.0006;
        sun.shadow.normalBias = 0.05;
        scene.add(sun);

        // ---------------- noise: copied from js/terrain/terra-paint.js ----------------
        function hsh(x, y, s) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
        function noise2(x, y, s = 0) {
            const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
            const g = (i, j, dx, dy) => { const a = hsh(i, j, s) * 6.2831853; return Math.cos(a) * dx + Math.sin(a) * dy; };
            const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
            const a = g(ix, iy, fx, fy), b = g(ix + 1, iy, fx - 1, fy), c = g(ix, iy + 1, fx, fy - 1), d = g(ix + 1, iy + 1, fx - 1, fy - 1);
            return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 1.4;
        }
        function fbm2(x, y, o, s = 0) { let t = 0, a = 0.5, f = 1, n = 0; for (let i = 0; i < o; i++) { t += a * noise2(x * f, y * f, s + i); n += a; a *= 0.5; f *= 2.03; } return t / n; }
        function ridge2(x, y, o, s = 0) { let t = 0, a = 0.5, f = 1, n = 0, w = 1; for (let i = 0; i < o; i++) { let v = 1 - Math.abs(noise2(x * f, y * f, s + i)); v *= v * w; w = Math.min(1, v * 1.7); t += a * v; n += a; a *= 0.5; f *= 2.1; } return t / n; }
        const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
        function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }

        // ---------------- terrain: the default Studio canvas (80 m x 80 m, flat, cell 0.5 m) ----------------
        var SIZE = 80, HALF = SIZE / 2, SEG = 160, VN = SEG + 1, CELL = SIZE / SEG;
        var SOIL_BOTTOM = -6;
        var BASE = new THREE.Color('#a1998c'); // TP.DEFAULT_BASE

        var tg = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
        tg.rotateX(-Math.PI / 2);
        var tp = tg.attributes.position, P = tp.array;
        var colors = new Float32Array(tp.count * 3);
        for (var i = 0; i < tp.count; i++) { tp.setY(i, 0); colors[i * 3] = BASE.r; colors[i * 3 + 1] = BASE.g; colors[i * 3 + 2] = BASE.b; }
        tg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        tg.computeVertexNormals();

        function heightAt(x, z) {
            var gx = clamp01(x / SIZE + 0.5) * SEG, gz = clamp01(z / SIZE + 0.5) * SEG;
            var ix = Math.min(SEG - 1, gx | 0), iz = Math.min(SEG - 1, gz | 0), fx = gx - ix, fz = gz - iz, o = iz * VN + ix;
            var a = P[o * 3 + 1], b = P[(o + 1) * 3 + 1], c = P[(o + VN) * 3 + 1], d = P[(o + VN + 1) * 3 + 1];
            return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
        }
        function slopeAt(x, z) { return Math.hypot(heightAt(x + 0.5, z) - heightAt(x - 0.5, z), heightAt(x, z + 0.5) - heightAt(x, z - 0.5)); }

        // ---------------- Terra Paint splat weights (10 layers, like the Studio) ----------------
        var NL = 10, SPL = 256, TEX = coarse ? 256 : 512;
        var NK = [3.2, 3.2, 13, 5, 6, 5, 3.5, 4.5, 6, 5];
        var LAYER_SCALE = [4, 4, 4.5, 2.4, 9, 5, 4, 2.6, 5, 3.2], LAYER_N = [1, 1, 1, 1, 1.2, 1, 1, 1.1, 1.1, 1.15];
        var W = new Float32Array(SPL * SPL * NL);
        var S0 = new Uint8Array(SPL * SPL * 4), S1 = new Uint8Array(SPL * SPL * 4), S2 = new Uint8Array(SPL * SPL * 4);
        function mkSplat(d) { var t = new THREE.DataTexture(d, SPL, SPL, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t; }
        var splat0 = mkSplat(S0), splat1 = mkSplat(S1), splat2 = mkSplat(S2), splatDirty = false;
        function writeSplat(x0, y0, x1, y1) {
            for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
                var p = y * SPL + x, o = p * NL, q = p * 4;
                S0[q] = W[o] * 255 + 0.5; S0[q + 1] = W[o + 1] * 255 + 0.5; S0[q + 2] = W[o + 2] * 255 + 0.5; S0[q + 3] = W[o + 3] * 255 + 0.5;
                S1[q] = W[o + 4] * 255 + 0.5; S1[q + 1] = W[o + 5] * 255 + 0.5; S1[q + 2] = W[o + 6] * 255 + 0.5; S1[q + 3] = W[o + 7] * 255 + 0.5; S2[q] = W[o + 8] * 255 + 0.5; S2[q + 1] = W[o + 9] * 255 + 0.5;
            }
            splatDirty = true;
        }
        function addW(o, Lr, f) { for (var c = 0; c < NL; c++) W[o + c] = c === Lr ? W[o + c] + (1 - W[o + c]) * f : W[o + c] * (1 - f); }
        function sToW(sv) { return sv / SPL * SIZE - SIZE / 2; }

        // ---------------- Terra Paint ground material (WebGL2), plain Studio canvas otherwise ----------------
        var groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1, metalness: 0 });
        var TU = null;
        if (WEBGL2 && THREE.DataTexture2DArray) {
            var ALB = new Uint8Array(TEX * TEX * 4 * NL), NRA = new Uint8Array(TEX * TEX * 4 * NL);
            var mkArr = function (d) {
                var t = new THREE.DataTexture2DArray(d, TEX, TEX, NL);
                t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping;
                t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
                t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t;
            };
            var texA = mkArr(ALB), texB = mkArr(NRA);
            var rutTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1, THREE.RGBAFormat); rutTex.needsUpdate = true;
            var sunDir = sun.position.clone().normalize();
            TU = {
                uAlbH: { value: texA }, uNRA: { value: texB }, uSplat0: { value: splat0 }, uSplat1: { value: splat1 }, uSplat2: { value: splat2 },
                uRut: { value: rutTex }, uRutE: { value: 1 / 2048 }, uLod: { value: coarse ? 40 : 60 }, uSun: { value: sunDir },
                uScale: { value: LAYER_SCALE }, uTop: { value: [0, 0.05, 0, 0.25, 0.1, 0, 0, 0.75, 0.05, 0.08] }, uNStr: { value: LAYER_N },
                uSize: { value: SIZE }, uTerraReady: { value: 0 },
                uHB: { value: 0.55 }, uNMul: { value: 1 }, uMacro: { value: 0.7 },
                uBrush: { value: new THREE.Vector4(0, 0, 6, 0.55) }, uBrushOn: { value: 0 }, uBrushCol: { value: new THREE.Color(1, 0.62, 0.22) }
            };
            var TERRAIN_PARS = `
uniform highp sampler2DArray uAlbH; uniform highp sampler2DArray uNRA;
uniform sampler2D uSplat0; uniform sampler2D uSplat1; uniform sampler2D uSplat2; uniform sampler2D uRut; uniform float uRutE;
uniform float uLod; float gDist; uniform vec3 uSun; float gSh;
uniform float uScale[10]; uniform float uNStr[10]; uniform float uTop[10];
float rh(vec2 p){ return (texture(uRut, p).r - .50196)*2.; } uniform float uSize, uHB, uNMul, uMacro, uBrushOn, uTerraReady;
uniform vec4 uBrush; uniform vec3 uBrushCol;
varying vec3 vWPos; varying vec3 vWNrm;
vec3 gAlb; float gRough; float gAO; vec3 gNW; vec3 gEmis; vec3 gDx; vec3 gDy;
float th(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(th(i),th(i+vec2(1,0)),f.x), mix(th(i+vec2(0,1)),th(i+1.),f.x), f.y); }
mat2 rot2(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float gnz(vec2 p){ vec2 i = floor(p), f = fract(p), u = f*f*f*(f*(f*6.-15.)+10.);
 #define GG(o) dot(fract(sin(vec2(dot(i+o,vec2(127.1,311.7)), dot(i+o,vec2(269.5,183.3))))*43758.5453)*2.-1., f-o)
 return mix(mix(GG(vec2(0,0)), GG(vec2(1,0)), u.x), mix(GG(vec2(0,1)), GG(vec2(1,1)), u.x), u.y)*1.4+.5; }
vec2 hh2(vec2 p){ return fract(sin(vec2(dot(p,vec2(127.1,311.7)), dot(p,vec2(269.5,183.3))))*43758.5453); }
void samp2(vec2 uv, float L, vec2 dx, vec2 dy, out vec4 A, out vec4 B){
 vec2 g = uv*3.0;
 vec2 sk = vec2(g.x, -.57735027*g.x + 1.15470054*g.y);
 vec2 base = floor(sk); vec3 t = vec3(fract(sk), 0.); t.z = 1.-t.x-t.y;
 float s = step(0., -t.z), s2 = 2.*s-1.;
 vec3 w = vec3(-t.z*s2, s-t.y*s2, s-t.x*s2);
 vec2 vv[3]; vv[0] = base+vec2(s,s); vv[1] = base+vec2(s,1.-s); vv[2] = base+vec2(1.-s,s);
 #ifdef TP_LITE
 if(true){
 #else
 if(gDist > uLod){
 #endif
 int kk = w.x>w.y ? (w.x>w.z ? 0 : 2) : (w.y>w.z ? 1 : 2); vec2 hr = hh2(vv[kk] + L*13.7); mat2 R = rot2(hr.x*6.2831853); vec2 uk = R*uv + hr*7.;
  A = textureGrad(uAlbH, vec3(uk, L), R*dx, R*dy); B = textureGrad(uNRA, vec3(uk, L), R*dx, R*dy); B.xy = (transpose(R)*(B.xy*2.-1.))*.5+.5; return; }
 vec4 a[3]; vec4 b[3];
 for(int k=0;k<3;k++){
  vec2 hr = hh2(vv[k] + L*13.7);
  mat2 R = rot2(hr.x*6.2831853);
  vec2 uk = R*uv + hr*7.;
  a[k] = textureGrad(uAlbH, vec3(uk, L), R*dx, R*dy);
  b[k] = textureGrad(uNRA, vec3(uk, L), R*dx, R*dy);
  b[k].xy = (transpose(R)*(b[k].xy*2.-1.))*.5+.5;
 }
 vec3 hw = w*w*w*(vec3(a[0].a, a[1].a, a[2].a)*1.6 + .2); hw *= hw; hw /= max(dot(hw, vec3(1.)), 1e-5);
 A = a[0]*hw.x + a[1]*hw.y + a[2]*hw.z; B = b[0]*hw.x + b[1]*hw.y + b[2]*hw.z;
}
float hgt(vec2 uv, float L, vec2 dx, vec2 dy){
 vec2 g = uv*3.0, sk = vec2(g.x, -.57735027*g.x + 1.15470054*g.y), base = floor(sk); vec3 t = vec3(fract(sk), 0.); t.z = 1.-t.x-t.y;
 float s = step(0., -t.z), s2 = 2.*s-1.; vec3 w = vec3(-t.z*s2, s-t.y*s2, s-t.x*s2);
 vec2 vv[3]; vv[0] = base+vec2(s,s); vv[1] = base+vec2(s,1.-s); vv[2] = base+vec2(1.-s,s);
 float hs = 0., ws = 0.;
 for(int k=0;k<3;k++){ vec2 hr = hh2(vv[k] + L*13.7); mat2 R = rot2(hr.x*6.2831853); float a = textureGrad(uAlbH, vec3(R*uv + hr*7., L), R*dx, R*dy).a; float ww = w[k]*w[k]*w[k]*(a*1.6+.2); ww *= ww; hs += a*ww; ws += ww; }
 return hs/max(ws,1e-5);
}
void layerSample(int L, vec3 tw, out vec4 A, out vec4 B, out vec3 P){
 float s = 1./uScale[L], fl = float(L); vec4 a, b; vec2 tn;
 A = vec4(0.); B = vec4(0.); P = vec3(0.);
 if(tw.y>0.){ samp2(vWPos.xz*s, fl, gDx.xz*s, gDy.xz*s, a, b); A += a*tw.y; B += b*tw.y; tn = b.xy*2.-1.; P += vec3(tn.x, 0., tn.y)*tw.y; }
 if(tw.x>0.){ samp2(vWPos.zy*s, fl, gDx.zy*s, gDy.zy*s, a, b); A += a*tw.x; B += b*tw.x; tn = b.xy*2.-1.; P += vec3(0., tn.y, tn.x)*tw.x; }
 if(tw.z>0.){ samp2(vWPos.xy*s, fl, gDx.xy*s, gDy.xy*s, a, b); A += a*tw.z; B += b*tw.z; tn = b.xy*2.-1.; P += vec3(tn.x, tn.y, 0.)*tw.z; }
 P *= uNStr[L];
}
// baseCol: warna dasar landscape Pandora (warna bidang / cat lama) untuk area tanpa layer
void terrainSample(vec3 baseCol){
 gDist = length(cameraPosition - vWPos);
 vec3 N = normalize(vWNrm);
 gDx = dFdx(vWPos); gDy = dFdy(vWPos);
 vec2 suv = vWPos.xz/uSize + .5;
 vec4 s0 = texture(uSplat0, suv), s1 = texture(uSplat1, suv), s2 = texture(uSplat2, suv);
 float r0 = rh(suv), e = uRutE;
 float rgx = rh(suv+vec2(e,0.)) - rh(suv-vec2(e,0.)), rgz = rh(suv+vec2(0.,e)) - rh(suv-vec2(0.,e));
 vec3 rutP = vec3(-rgx, 0., -rgz)*(.16/(2.*uSize*e));
 float w[10]; w[0]=s0.r; w[1]=s0.g; w[2]=s0.b; w[3]=s0.a; w[4]=s1.r; w[5]=s1.g; w[6]=s1.b; w[7]=s1.a; w[8]=s2.r; w[9]=s2.g;
 for(int i=0;i<10;i++) w[i] *= uTerraReady;
 vec3 tw = pow(abs(N), vec3(8.)); tw /= dot(tw, vec3(1.)); tw = max(tw-.06, 0.); tw /= dot(tw, vec3(1.));
 // hanya 3 layer terkuat yang diambil sampelnya (seperti shader terrain game): ~3x lebih sedikit fetch tekstur
 int id[3]; float wv[3]; id[0] = -1; id[1] = -1; id[2] = -1; wv[0] = .004; wv[1] = .004; wv[2] = .004;
 for(int i=0;i<10;i++){ float x = w[i];
  if(x > wv[0]){ wv[2] = wv[1]; id[2] = id[1]; wv[1] = wv[0]; id[1] = id[0]; wv[0] = x; id[0] = i; }
  else if(x > wv[1]){ wv[2] = wv[1]; id[2] = id[1]; wv[1] = x; id[1] = i; }
  else if(x > wv[2]){ wv[2] = x; id[2] = i; } }
 vec4 As[3]; vec4 Bs[3]; vec3 Ps[3]; float v[3]; float mx = -1.;
 #ifdef TP_LITE
 // ringan: 2 layer terkuat saja (layer ke-3 hampir tak pernah terlihat di sambungan)
 v[2] = -1.; As[2] = vec4(0.); Bs[2] = vec4(0.); Ps[2] = vec3(0.);
 for(int k=0;k<2;k++){
 #else
 for(int k=0;k<3;k++){
 #endif
  As[k] = vec4(0.); Bs[k] = vec4(0.); Ps[k] = vec3(0.); v[k] = -1.; int i = id[k];
  if(i >= 0){ layerSample(i, tw, As[k], Bs[k], Ps[k]); v[k] = As[k].a*(uHB + uTop[i]) + wv[k] + (i<2 ? min(r0,0.)*1.2 : 0.); mx = max(mx, v[k]); }
 }
 float ws = 0.; for(int i=0;i<10;i++) ws += w[i];
 float vc = .3*uHB + max(1.-ws, 0.) - .02; mx = max(mx, vc);
 float tot = 0.; vec4 A = vec4(0.), B = vec4(0.); vec3 P = vec3(0.);
 { float b = max(vc-mx+.05, 0.); b *= b; A += vec4(baseCol,.3)*b; B += vec4(.5,.5,.85,1.)*b; tot += b; }
 int li = -1; float bmax = 0.;
 for(int k=0;k<3;k++){ if(v[k]>-.5){ float b = max(v[k]-mx+.05, 0.); b *= b; A += As[k]*b; B += Bs[k]*b; P += Ps[k]*b; tot += b; if(b>bmax){ bmax = b; li = id[k]; } } }
 gSh = 1.;
 float shR = min(30., uLod*1.4);
 #ifndef TP_LITE
 if(li >= 0 && gDist < shR && tw.y > .5 && uSun.y > .03){ // bayangan tekstur: tonjolan membayangi tanah di sekitarnya
  float sc = 1./uScale[li], fl = float(li); vec2 uv0 = vWPos.xz*sc, dx = gDx.xz*sc, dy = gDy.xz*sc;
  vec3 Ls = normalize(uSun); float hl = max(length(Ls.xz), 1e-3); vec2 sd = Ls.xz/hl;
  float depth = .026, stp = .003, rise = stp*(Ls.y/hl)/depth;
  float h0 = hgt(uv0, fl, dx, dy), occ = 0.;
  for(int k=1;k<=4;k++){ float hs = hgt(uv0 + sd*stp*float(k)*1.25, fl, dx, dy); occ = max(occ, hs - h0 - rise*float(k)); }
  gSh = 1. - clamp(occ*6., 0., .85)*(1.-smoothstep(shR*.6, shR, gDist))*smoothstep(.5,.8,tw.y);
 }
 #endif
 tot = max(tot, 1e-5); A /= tot; B /= tot; P /= tot;
 vec3 alb = pow(A.rgb, vec3(2.2));
 vec2 mp = vWPos.xz;
 #ifndef TP_LITE
 { // undulasi skala menengah (0.3-3 m) di antara detail tekstur dan resolusi mesh: tanah terasa bervolume
  float soft = (1. - (w[0]+w[1])*.6 - w[4]*.8) * min(1., ws*4.); float fade = 1.-smoothstep(min(25., uLod*.5), min(120., uLod*1.6), gDist);
  if(soft*fade > .01){ float e2 = .06;
   #define MB(p) (gnz(mat2(.8,.6,-.6,.8)*(p)*.7)*.55 + gnz(mat2(.31,-.95,.95,.31)*(p)*1.9+4.)*.3 + gnz(mat2(-.7,.71,-.71,-.7)*(p)*4.3+9.)*.15)
   float b0 = MB(mp), bx = MB(mp+vec2(e2,0.)), bz = MB(mp+vec2(0.,e2));
   vec3 bn = vec3(b0-bx, 0., b0-bz)/e2*.16*soft*fade; P += bn;
   alb *= mix(1., .82+.3*b0, .6*soft*fade); }
 }
 #endif
 #ifdef TP_LITE
 float m = vn(mp*.018)*.6 + vn(mp*.17+7.)*.4, m2 = vn(mp*.09+21.);
 #else
 float m = vn(mp*.018)*.45 + vn(mp*.06+3.)*.3 + vn(mp*.17+7.)*.15 + vn(mp*.55+11.)*.1;
 float m2 = vn(mp*.09+21.)*.6 + vn(mp*.33+5.)*.4;
 #endif
 alb *= mix(vec3(1.), (vec3(.74,.76,.8) + vec3(.5,.46,.36)*m) * mix(vec3(.9,.88,.86), vec3(1.08,1.04,.98), m2), uMacro*min(1., ws*2.));
 alb *= 1. + min(r0,0.)*.42 + max(r0,0.)*.12; alb = mix(alb, alb*vec3(1.05,.97,.88), clamp(-r0,0.,1.)*.5);
 gAlb = alb; gRough = clamp(B.b*(1.+min(r0,0.)*.12), .03, 1.); gAO = B.a*(1.+min(r0,0.)*.35);
 float dist = length(cameraPosition - vWPos);
 gNW = normalize(N + P*uNMul*mix(1., .55, smoothstep(60., 400., dist))*(1.+min(r0,0.)*.4) + rutP);
 float d = length(vWPos.xz - uBrush.xy), r = uBrush.z, fw = fwidth(d)*1.4;
 float ring = 1.-smoothstep(0., fw, abs(d-r));
 float inner = 1.-uBrush.w; float t = clamp(d/r, 0., 1.);
 float fall = t<=inner ? 1. : 1.-smoothstep(inner, 1., t);
 float ring2 = (1.-smoothstep(0., fw, abs(d-r*inner)))*step(.02, uBrush.w)*.5;
 gEmis = uBrushOn*uBrushCol*(ring*1.6 + ring2 + fall*step(d,r)*.07);
}`;
            // TP.patchGroundShader (js/terrain/terra-paint.js)
            groundMat.onBeforeCompile = function (sh) {
                Object.assign(sh.uniforms, TU);
                sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm;')
                    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix*vec4(transformed,1.0)).xyz; vWNrm = normalize(mat3(modelMatrix)*objectNormal);');
                sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + (coarse ? '#define TP_LITE\n' : '') + TERRAIN_PARS)
                    .replace('#include <map_fragment>', '\n#ifdef USE_COLOR\nterrainSample(vColor.rgb);\n#else\nterrainSample(vec3(.63,.6,.55));\n#endif\ndiffuseColor.rgb = gAlb;')
                    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
                    .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gEmis;')
                    .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= mix(1.0, gAO, .85); reflectedLight.directDiffuse *= mix(1.0, gAO, .4)*gSh; reflectedLight.directSpecular *= mix(1.0, gAO, .5)*gSh;');
            };
            groundMat.customProgramCacheKey = function () { return 'terraGround_landing'; };
            bakeLayers([4, 8], ALB, NRA).then(function () {
                texA.needsUpdate = true; texB.needsUpdate = true; TU.uTerraReady.value = 1;
            }).catch(function () { /* the plain Studio canvas colour stays */ });
        }

        // ---------------- material bake (bakeAll of terra-paint.js, only the layers the cliff tool paints) ----------------
        var BAKE_FS = `
precision highp float;
uniform int uMat; uniform int uPass; uniform float uTexel; uniform float uNK;
varying vec2 vUv;
#define TAU 6.2831853
vec2 h22(vec2 p){ p = vec2(dot(p,vec2(127.1,311.7)), dot(p,vec2(269.5,183.3))); return fract(sin(p)*43758.5453); }
float h12(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
float gn(vec2 p, float per){
 vec2 i = floor(p), f = fract(p); vec2 u = f*f*f*(f*(f*6.-15.)+10.);
 float a = dot(h22(mod(i,per))*2.-1., f), b = dot(h22(mod(i+vec2(1,0),per))*2.-1., f-vec2(1,0));
 float c = dot(h22(mod(i+vec2(0,1),per))*2.-1., f-vec2(0,1)), d = dot(h22(mod(i+vec2(1,1),per))*2.-1., f-vec2(1,1));
 return mix(mix(a,b,u.x), mix(c,d,u.x), u.y)*1.6;
}
// Oktaf berhenti sebelum sel noise < ~10 texel: kisi noise gradien yang terlalu rapat tampak sebagai anyaman lurus
float fbm(vec2 uv, float s, int o, float g){ float t=0., a=.5, n=0.; for(int i=0;i<9;i++){ if(i>=o || (i>0 && s>100.)) break; t += a*gn(uv*s, s); n += a; s *= 2.; a *= g; } return t/n; }
float rid(vec2 uv, float s, int o){ float t=0., a=.5, n=0.; for(int i=0;i<9;i++){ if(i>=o || (i>0 && s>100.)) break; float v = 1.-abs(gn(uv*s, s)); t += a*v*v; n += a; s *= 2.; a *= .5; } return t/n; }
vec4 voro(vec2 uv, float s, float jit){
 vec2 p = uv*s, i = floor(p), f = fract(p); float f1 = 8., f2 = 8.; vec2 id = vec2(0);
 for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g = vec2(x,y), c = mod(i+g, s); vec2 o = h22(c)*jit + (1.-jit)*.5; vec2 r = g+o-f; float d = dot(r,r);
  if(d<f1){ f2=f1; f1=d; id=c; } else if(d<f2) f2=d; }
 return vec4(sqrt(f1), sqrt(f2), h12(id), h12(id+7.31));
}
vec4 blades(vec2 uv, float s, float seed, float len, float wid){
 vec2 p = uv*s, i = floor(p), f = fract(p); vec4 best = vec4(0.);
 for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
  vec2 g = vec2(x,y), c = mod(i+g, s); vec2 o = h22(c+seed);
  float a = h12(c+seed*1.37)*TAU; vec2 dir = vec2(cos(a), sin(a));
  float L = len*(.6+.6*h12(c+seed*2.11));
  vec2 q = f-(g+o); float t = clamp(dot(q,dir)/L, 0., 1.); float d = length(q-dir*t*L);
  float w = wid*(1.-t*.82);
  if(d<w){ float prof = sqrt(1.-d/w); float hb = prof*(.55+.45*h12(c+seed*3.7))*(1.-.45*t);
   if(hb>best.x) best = vec4(hb, h12(c+seed*5.3), t, 1.); }
 }
 return best;
}
float ss(float a, float b, float x){ return smoothstep(a,b,x); }
// grain per texel tanpa pola kisi (tetap menyambung antar tile)
float wn(vec2 uv){ float s = 1./uTexel; return h12(mod(floor(uv*s), s))*2.-1.; }
// value noise halus berukuran 2 texel, untuk butiran sedikit lebih besar
float vz(vec2 uv){ float s = .5/uTexel; vec2 p = uv*s, i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
 float a = h12(mod(i,s)), b = h12(mod(i+vec2(1,0),s)), c = h12(mod(i+vec2(0,1),s)), d = h12(mod(i+vec2(1,1),s));
 return mix(mix(a,b,f.x), mix(c,d,f.x), f.y)*2.-1.; }

void grassM(vec2 uv, float dry, out vec3 c, out float h, out float r, out float ao){
 float pn = fbm(uv,4.,4,.5)*.5+.5, sn = fbm(uv,40.,3,.5);
 c = mix(mix(vec3(.30,.30,.15), vec3(.48,.42,.26), dry), mix(vec3(.42,.42,.22), vec3(.62,.55,.36), dry), sn*.5+.5); h = .1+.08*sn; r = .92;
 float rnd = 0., al = 0., lay = -1.; vec4 b; float hh;
 b = blades(uv, 22., 3., .55, .11); hh = .16+.22*b.x; if(b.w>0. && hh>h){ h=hh; rnd=b.y; al=b.z; lay=0.; }
 b = blades(uv, 28., 11., .55, .13); hh = .33+.3*b.x; if(b.w>0. && hh>h && (dry<.5 || b.y>.35)){ h=hh; rnd=b.y; al=b.z; lay=1.; }
 b = blades(uv, 36., 23., .55, .14); hh = .48+.35*b.x; if(b.w>0. && hh>h && (dry<.5 || b.y>.3)){ h=hh; rnd=b.y; al=b.z; lay=2.; }
 b = blades(uv, 48., 37., .5, .15); hh = .62+.38*b.x; if(b.w>0. && hh>h && (dry<.5 || b.y>.4)){ h=hh; rnd=b.y; al=b.z; lay=3.; }
 if(lay>=0.){
  vec3 g1 = mix(vec3(.27,.40,.10), vec3(.54,.62,.21), rnd);
  vec3 d1 = mix(vec3(.55,.47,.29), vec3(.76,.68,.47), rnd);
  vec3 col = mix(g1, d1, dry);
  if(rnd>.86) col = mix(col, vec3(.66,.60,.38), .6);
  if(dry<.5 && rnd<.12) col *= vec3(.8,.9,.75);
  if(lay<.5) col = mix(vec3(.42,.35,.22), vec3(.56,.48,.32), rnd)*mix(.85,1.,dry);
  col *= .72+.28*al; col = mix(col, vec3(.74,.70,.38), al*al*.22*(1.-dry));
  c = col*mix(.86,1.12,pn); r = mix(.78,.86,rnd);
 }
 ao = mix(.62, 1., ss(.08,.85,h));
}
void dirtM(vec2 uv, out vec3 c, out float h, out float r, out float ao){
 float n1 = fbm(uv,5.,6,.55), n2 = fbm(uv+.3,18.,5,.5), n3 = wn(uv)*.6, n4 = vz(uv)*.8;
 vec2 wuv = uv + vec2(fbm(uv,14.,3,.5), fbm(uv+.71,14.,3,.5))*.03;
 float lump = ss(-.4,.3,n1+.1);
 vec4 c1 = voro(wuv,20.,1.); float d1 = 1.-ss(0.,.42+.25*c1.w,c1.x); d1 = d1*d1*step(.3,c1.z)*(.5+.5*c1.z);
 vec4 c2 = voro(wuv+.37,42.,1.); float d2 = 1.-ss(0.,.4+.3*c2.w,c2.x); d2 = d2*d2*step(.25,c2.z)*(.4+.6*c2.z);
 vec4 c3 = voro(uv+.11,96.,1.); float d3 = (1.-ss(0.,.55,c3.x))*c3.z;
 vec4 v = voro(wuv,12.,1.); float sm = v.x/(.26+.36*v.w); float stone = ss(.4,.32,sm)*step(.93,v.z); float sd = pow(max(0.,1.-sm/.4),.6);
 float rim = ss(.62,.4,sm)*(1.-stone)*step(.93,v.z);
 vec4 tw = blades(uv, 10., 61., .55, .028); float twig = tw.w*step(.8,tw.y);
 h = .28 + .12*n1 + .07*n2 + lump*(.22*d1 + .13*d2) + .07*d3*(.5+.5*lump) + .03*n3 + .02*n4 - rim*.05;
 h += stone*(.12+.22*sd);
 if(twig>0.) h = max(h, .64+.14*tw.x);
 c = mix(vec3(.49,.40,.30), vec3(.62,.52,.40), ss(-.8,.8,n1*.3+n2*.55+n4*.25));
 c *= mix(.84, 1.03, ss(.24,.58,h));
 c = mix(c, c*vec3(1.03,1.01,.98), d1*lump*.4);
 c *= .9+.12*n3+.07*n4;
 c = mix(c, mix(c*.9, mix(vec3(.34,.31,.27), vec3(.45,.4,.34), v.w), .55)*(.72+.3*sd)*(.85+.3*n3), stone);
 c *= 1.-.25*rim;
 if(twig>0. && h>.62) c = mix(vec3(.28,.2,.14), vec3(.46,.36,.25), tw.y)*(.7+.3*tw.z);
 r = .95 - stone*.05;
 ao = mix(.28,1.,ss(.2,.6,h))*(1.-.4*rim);
}
void gravelM(vec2 uv, out vec3 c, out float h, out float r, out float ao){
 float surf = fbm(uv,64.,2,.5), soil = fbm(uv,12.,4,.5), n3 = wn(uv)*.6;
 vec4 v = voro(uv,18.,1.), v2 = voro(uv+.37,40.,1.), v3 = voro(uv+.71,90.,1.);
 float sA = ss(.0,.5,(v.y-v.x)/(.35+.4*v.w)), sB = ss(.0,.45,(v2.y-v2.x)/(.35+.4*v2.w)), sC = ss(.0,.4,(v3.y-v3.x));
 float dens = ss(-.4,.4,soil+.15);
 float hA = (v.z < .3+.35*dens && v.x < .32+.1*v.w) ? .3+.6*pow(sA,.6) : 0.;
 float hB = (v2.z < .5+.3*dens && v2.x < .34) ? .18+.38*pow(sB,.6) : 0.;
 float hC = (v3.z < .6 && v3.x < .35) ? .08+.18*sC : 0.;
 h = max(.06+.06*soil+.02*n3, max(hA, max(hB, hC))) + surf*.03;
 vec3 sc = mix(vec3(.36,.29,.21), vec3(.5,.42,.32), ss(-.5,.5,soil+n3*.3));
 vec3 pal = v.w<.3 ? vec3(.52,.48,.43) : v.w<.6 ? vec3(.6,.5,.38) : v.w<.85 ? vec3(.46,.41,.35) : vec3(.38,.36,.34);
 vec3 pal2 = v2.w<.5 ? vec3(.55,.49,.41) : vec3(.47,.42,.36);
 c = sc;
 if(hC>0. && hC>=max(hA,hB)) c = mix(sc, vec3(.55,.5,.43), .6)*(.85+.3*v3.w);
 if(hB>0. && hB>=hA) c = pal2*(.8+.35*v2.w)*(.85+.2*sB);
 if(hA>0. && hA>hB) c = pal*(.8+.3*v.z)*(.8+.3*sA);
 c *= .9+.15*surf;
 r = hA>0. ? .82 : .93; ao = mix(.3,1.,ss(.05,.5,h));
}
#ifdef ROCK_SIMPLE
void rockM(vec2 uv, out vec3 c, out float h, out float r, out float ao){
 vec2 w = uv + vec2(fbm(uv,4.,4,.5), fbm(uv+.4,4.,4,.5))*.05;
 float f = fbm(w,8.,5,.5), f2 = fbm(w,32.,4,.5), r1 = rid(w,3.,6);
 float sy = w.y*7. + fbm(w,2.,3,.5)*.7, sb = fract(sy), sid = mod(floor(sy),7.);
 float bandH = h12(vec2(sid,3.)), seam = ss(.0,.07+.05*bandH,sb)*(1.-ss(.9,1.,sb));
 vec4 vj = voro(vec2(w.x*3.,w.y), 4., 1.); float je = vj.y-vj.x, joint = 1.-ss(0.,.03,je);
 vec4 vc2 = voro(w,14.,1.); float crack2 = 1.-ss(0.,.02,vc2.y-vc2.x);
 float block = ss(0.,.3,je)*seam;
 h = .3 + .26*block + .16*r1 + .1*f + .05*f2 + .1*bandH*seam + .06*vj.z - joint*.12 - crack2*.02;
 h = clamp(h, 0., 1.);
 c = mix(vec3(.35,.34,.32), vec3(.56,.54,.5), ss(.15,.85,r1*.55+bandH*.45));
 c = mix(c, vec3(.53,.45,.36), ss(.6,.95,h12(vec2(sid,9.)))*.45);
 c *= .84 + .2*f2 + .1*f + .08*(vj.z-.5);
 float li = ss(.15,.35,fbm(w+5.,10.,5,.6))*ss(.4,.65,h);
 c = mix(c, vec3(.44,.47,.30), li*.5);
 float wl = ss(.55,.6,h12(floor(uv*180.)))*ss(.45,.7,fbm(uv+9.,6.,3,.5));
 c = mix(c, vec3(.76,.76,.7), wl*.4);
 c *= 1. - (1.-seam)*.3 - joint*.14;
 r = .8+.08*f-li*.05; ao = mix(.4,1.,ss(.05,.55,h))*(1.-joint*.2)*(1.-(1.-seam)*.25);
}
#else
vec4 vorr(vec2 uv, float s, out vec2 rel){
 vec2 p = uv*s, i = floor(p), f = fract(p); float f1 = 8., f2 = 8.; vec2 id = vec2(0); rel = vec2(0.);
 for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g = vec2(x,y), c = mod(i+g, s); vec2 o = h22(c)*.9 + .05; vec2 r = g+o-f; float d = dot(r,r);
  if(d<f1){ f2=f1; f1=d; id=c; rel=r; } else if(d<f2) f2=d; }
 return vec4(sqrt(f1), sqrt(f2), h12(id), h12(id+7.31));
}
// batu: bongkah bersudut dengan bevel, retakan antar bongkah, lubang kecil, lumut & lumut kerak di permukaan atas
void rockM(vec2 uv, out vec3 c, out float h, out float r, out float ao){
 vec2 w = uv + vec2(fbm(uv,3.,4,.5), fbm(uv+.4,3.,4,.5))*.07;
 vec2 rl; vec4 vb = vorr(w, 4., rl); float e1 = vb.y - vb.x;
 float bev = ss(0.,.14,e1), facet = vb.z*.22 + dot(rl, (vb.zw-.5)*2.4)*.34;
 vec2 rl2; vec4 vs = vorr(w+.13, 13., rl2); float e2 = vs.y - vs.x, bev2 = ss(0.,.08,e2), facet2 = dot(rl2, (vs.zw-.5))*.22;
 float crack = (1.-ss(0.,.016,e1))*ss(.3,.6,fbm(w+7.,6.,3,.5)+.25), crack2 = (1.-ss(0.,.01,e2))*ss(.45,.7,fbm(w+9.,9.,3,.5)+.2);
 float f = fbm(w,8.,5,.5), f2 = fbm(w,32.,4,.5), gr = wn(uv)*.5+.5, pit = ss(.62,.75,fbm(uv+2.,24.,2,.5));
 h = .34 + facet*bev + facet2*bev2*bev + bev*.16 + bev2*.05 + f*.12 + f2*.05 + gr*.025 - crack*.2 - crack2*.07 - pit*.04;
 h = clamp(h, 0., 1.);
 vec3 b = mix(vec3(.36,.35,.32), vec3(.56,.54,.5), vb.z*.7 + vs.z*.3);
 b = mix(b, vec3(.52,.44,.35), ss(.55,.9,vb.w)*.45);
 b *= .8 + .24*f + .12*f2 + .07*gr;
 float sp = h12(floor(uv*512.)); b *= sp > .93 ? 1.16 : (sp < .06 ? .72 : 1.);
 float low = 1.-ss(.22,.48,h);
 b = mix(b, vec3(.21,.18,.14), clamp(crack*.55 + crack2*.25 + low*.45 + pit*.25, 0., 1.)*.6);
 b *= 1. + .12*ss(.02,.06,e1)*(1.-ss(.06,.16,e1));
 float moss = ss(.48,.74, fbm(w+3.,6.,5,.55)) * ss(.45,.68,h);
 b = mix(b, mix(vec3(.24,.29,.14), vec3(.33,.36,.2), f2), moss*.55);
 vec4 vl = voro(uv+.7, 40., 1.); float lic = (1.-ss(.12,.32,vl.x)) * ss(.72,.9,vl.z) * ss(.4,.6,fbm(uv,5.,3,.5)) * bev;
 b = mix(b, mix(vec3(.74,.74,.66), vec3(.6,.63,.42), vl.w), lic*.55);
 c = b;
 r = .8 + .08*f - moss*.06; ao = mix(.32,1.,ss(.05,.5,h))*(1.-crack*.35)*(1.-crack2*.15);
}
#endif
void sandM(vec2 uv, out vec3 c, out float h, out float r, out float ao){
 float w = fbm(uv,3.,4,.5);
 float s = fract(uv.y*9. + w*1.3 + fbm(uv,7.,3,.5)*.25);
 float rip = ss(0.,.72,s)*(1.-ss(.72,1.,s));
 float grain = wn(uv)*.5+.5, g2 = vz(uv)*.5+.5;
 h = .38+rip*.3+fbm(uv,8.,4,.5)*.12+grain*.05+g2*.03;
 c = mix(vec3(.60,.51,.38), vec3(.75,.65,.50), ss(.2,.9,rip*.6+fbm(uv,16.,3,.5)*.5+.35));
 c *= .88+.22*grain; float sp = h12(floor(uv*700.)); if(sp>.965) c *= .55; else if(sp>.94) c *= 1.12;
 r = .9-.05*grain; ao = mix(.72,1.,rip);
}
void mudM(vec2 uv, out vec3 c, out float h, out float r, out float ao){
 float n = fbm(uv,4.,6,.55), n2 = fbm(uv,16.,4,.5), n3 = vz(uv);
 vec4 v = voro(uv,24.,1.); float peb = ss(.22,.1,v.x)*step(.82,v.z);
 h = .5+n*.45+n2*.1+n3*.02+peb*.12; float pud = ss(.355,.33,h); h = max(h,.34);
 c = mix(vec3(.22,.17,.12), vec3(.34,.27,.19), ss(.38,.8,h));
 float wet = ss(.58,.40,h); c = mix(c, c*.62, wet); c = mix(c, vec3(.13,.10,.075), pud);
 c = mix(c, vec3(.42,.38,.33), peb);
 r = mix(.85,.32,wet); r = mix(r,.04,pud); ao = mix(.55,1.,ss(.36,.7,h));
}
vec4 leaves(vec2 uv, float s, float seed, float sz){
 vec2 p = uv*s, i = floor(p), f = fract(p); vec4 best = vec4(0.);
 for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
  vec2 g = vec2(x,y), c = mod(i+g, s);
  if(h12(c+seed*9.1) < .18) continue;
  vec2 o = h22(c+seed); float a = h12(c+seed*1.37)*TAU; vec2 dir = vec2(cos(a), sin(a));
  vec2 q = f-(g+o); vec2 lq = vec2(dot(q,dir), dot(q,vec2(-dir.y,dir.x)));
  float L = sz*(.7+.5*h12(c+seed*2.11)); float xx = lq.x/L;
  float wd = L*(.30+.16*h12(c+seed*4.3))*(1.-xx*xx)*(xx>0. ? 1. : .9);
  float hb = -1., e = 1., vein = 0.;
  if(abs(xx)<1. && abs(lq.y)<wd){ e = abs(lq.y)/wd;
   vein = (1.-smoothstep(0.,.035,abs(lq.y)/L))*(1.-xx*.3) + (1.-smoothstep(0.,.08,abs(fract(xx*3.5 - abs(lq.y)/L*4.)-.5)))*.35*(1.-e);
   hb = .55+.35*h12(c+seed*3.7) + (1.-e*e)*.18*(h12(c+seed*6.1)>.5 ? 1. : -.6) + xx*.06 - vein*.04; }
  else if(xx<-.95 && xx>-1.35 && abs(lq.y)<.018*L*3.){ hb = .5; e = .5; vein = 1.; }
  if(hb>best.x) best = vec4(hb, h12(c+seed*5.3), vein, e);
 }
 return best;
}
void leavesM(vec2 uv, out vec3 c, out float h, out float r, out float ao){
 dirtM(uv, c, h, r, ao); c *= .75; h *= .25; float lay = -1., rnd = 0., vein = 0., e = 0.;
 vec4 b; float hh;
 b = leaves(uv, 9., 2., .62); hh = .25+.2*b.x; if(b.x>0. && hh>h){ h=hh; rnd=b.y; vein=b.z; e=b.w; lay=0.; }
 b = leaves(uv, 11., 13., .6); hh = .42+.2*b.x; if(b.x>0. && hh>h){ h=hh; rnd=b.y; vein=b.z; e=b.w; lay=1.; }
 b = leaves(uv, 13., 29., .6); hh = .6+.2*b.x; if(b.x>0. && hh>h){ h=hh; rnd=b.y; vein=b.z; e=b.w; lay=2.; }
 b = leaves(uv, 8., 41., .6); hh = .78+.2*b.x; if(b.x>0. && hh>h && b.y>.35){ h=hh; rnd=b.y; vein=b.z; e=b.w; lay=3.; }
 if(lay>=0.){
  vec3 col = rnd<.3 ? vec3(.80,.62,.28) : rnd<.55 ? vec3(.68,.44,.19) : rnd<.8 ? vec3(.72,.60,.40) : vec3(.44,.31,.18);
  float sp = fbm(uv+rnd*3.,40.,3,.5);
  col *= .85+.3*sp; col = mix(col, col*vec3(.75,.6,.45), ss(.2,.6,sp)*.5);
  col *= 1.-vein*.28; col *= mix(1., .78, ss(.75,1.,e));
  col *= .62+.13*lay;
  c = col; r = .72+.1*sp; ao = mix(.35,1.,ss(.2,.9,h));
 } else ao *= .55;
}
void dryM(vec2 uv, out vec3 c, out float h, out float r, out float ao){
 float n1 = fbm(uv,4.,6,.55), n2 = fbm(uv+.7,20.,4,.5), n3 = wn(uv)*.6;
 vec4 vc = voro(uv,7.,.9); float e = vc.y-vc.x;
 float crack = 1.-ss(.0,.022+.012*vc.w,e); float curl = ss(.16,.0,e)*.14;
 vec4 vf = voro(uv+.31,19.,1.); float fine = 1.-ss(0.,.018,vf.y-vf.x);
 float dusty = ss(-.15,.35,n1);
 vec4 vs = voro(uv,46.,1.); float st = ss(.24,.08,vs.x/(.6+.6*vs.w))*step(.8,vs.z);
 vec4 st1 = blades(uv, 14., 51., .55, .045); float straw = st1.w*step(.62,st1.y);
 h = .5 + .18*n1 + .08*n2 + .03*n3 + curl + vc.z*.05 - crack*.42*(1.-dusty*.6) - fine*.1*(1.-dusty) + st*.14 + straw*(.18+.12*st1.x);
 c = mix(vec3(.50,.40,.29), vec3(.66,.55,.41), ss(-.5,.6,n1+n2*.5));
 c = mix(c, vec3(.74,.66,.54), dusty*.45); c *= .9+.12*vc.z+.08*n3;
 c *= 1.-crack*.55*(1.-dusty*.5)-fine*.15;
 c = mix(c, vec3(.60,.56,.50)*(.8+.3*vs.w), st);
 c = mix(c, mix(vec3(.70,.57,.33), vec3(.86,.74,.48), st1.y)*(.6+.4*st1.z), straw);
 r = .95-.08*st-.1*straw; ao = mix(.4,1.,ss(.1,.6,h))*(1.-crack*.35);
}
void mossM(vec2 uv, out vec3 c, out float h, out float r, out float ao){ // lumut bantalan: hamparan bergumpal dari helai halus, celah lembap lebih gelap, ujung tumbuh terang, beberapa helai rumput tipis menembus
 float lump = fbm(uv, 10., 4, .55), lump2 = fbm(uv + 1.7, 26., 3, .5);
 vec4 v1 = voro(uv, 14., 1.); float dome = 1. - ss(.0, .95, v1.x); dome *= dome;
 float f1 = fbm(uv, 150., 3, .65), f2 = fbm(uv + 3.1, 320., 2, .6), pn = fbm(uv, 4., 3, .5);
 float body = lump*.5 + lump2*.25 + dome*.35;
 h = .3 + .4*ss(-.6, .8, body) + .08*f1 + .05*f2;
 float crev = ss(.35, .1, h);
 vec3 deep = vec3(.12,.19,.05), mid = vec3(.27,.38,.09), tip = vec3(.52,.6,.16);
 vec3 base = mix(deep, mid, ss(.25,.7,h));
 base = mix(base, tip, ss(.15,.8,f2)*ss(.4,.8,h)*.7);
 base *= .85 + .25*f1;
 base = mix(base, base*vec3(1.22,1.1,.62), ss(.25,.7,lump2 + v1.z*.3 - .2)*.45);
 base = mix(base, vec3(.34,.28,.14), ss(.55,.85,pn + v1.w*.25)*.4);
 base *= .86 + .22*pn;
 c = mix(base, vec3(.1,.08,.05), crev*.7);
 r = .93; ao = mix(.35, 1., ss(.15,.75,h));
 vec4 b = blades(uv, 14., 61., .75, .045); if(b.w > 0. && b.y > .68){ float hh = .72 + .28*b.x; if(hh > h){ h = hh; c = mix(vec3(.25,.37,.1), vec3(.5,.56,.22), b.y)*(.7+.3*b.z); r = .8; ao = 1.; } }
}
void mat(vec2 uv, out vec3 c, out float h, out float r, out float ao){
 if(uMat==0) grassM(uv,0.,c,h,r,ao); else if(uMat==1) grassM(uv,1.,c,h,r,ao);
 else if(uMat==2) dirtM(uv,c,h,r,ao); else if(uMat==3) gravelM(uv,c,h,r,ao);
 else if(uMat==4) rockM(uv,c,h,r,ao); else if(uMat==5) sandM(uv,c,h,r,ao);
 else if(uMat==6) mudM(uv,c,h,r,ao); else if(uMat==7) leavesM(uv,c,h,r,ao); else if(uMat==8) dryM(uv,c,h,r,ao); else mossM(uv,c,h,r,ao);
}
void main(){
 vec3 c; float h, r, ao; mat(vUv, c, h, r, ao);
 if(uPass==0){ gl_FragColor = vec4(clamp(c,0.,1.), clamp(h,0.,1.)); return; }
 float e = uTexel, hl, hr, hd, hu, t1, t2; vec3 cc;
 mat(vUv-vec2(e,0.),cc,hl,t1,t2); mat(vUv+vec2(e,0.),cc,hr,t1,t2); mat(vUv-vec2(0.,e),cc,hd,t1,t2); mat(vUv+vec2(0.,e),cc,hu,t1,t2);
 vec3 n = normalize(vec3((hl-hr)*uNK, (hd-hu)*uNK, 1.));
 gl_FragColor = vec4(n.xy*.5+.5, clamp(r,0.,1.), clamp(ao,0.,1.));
}`;
        function bakeLayers(layers, ALB, NRA) {
            var frameWait = function () { return new Promise(function (r) { requestAnimationFrame(function () { r(); }); }); };
            return (async function () {
                var cv = document.createElement('canvas'); cv.width = cv.height = 1;
                var g2 = cv.getContext('webgl2', { antialias: false, depth: false, stencil: false, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: false });
                if (!g2) throw new Error('no webgl2');
                var par = g2.getExtension('KHR_parallel_shader_compile');
                var VS = '#version 300 es\nin vec2 aPos; out vec2 vUv; void main(){ vUv = aPos * .5 + .5; gl_Position = vec4(aPos, 0., 1.); }';
                var fsFor = function (Ly, pass) {
                    return '#version 300 es\nprecision highp float; precision highp int;\n#define varying in\n#define gl_FragColor fragColor\nout vec4 fragColor;\n'
                        + BAKE_FS.replace('uniform int uMat; uniform int uPass;', '').replace(/\buMat\b/g, String(Ly)).replace(/\buPass\b/g, String(pass));
                };
                var shader = function (type, src) { var sh = g2.createShader(type); g2.shaderSource(sh, src); g2.compileShader(sh); return sh; };
                var vs = shader(g2.VERTEX_SHADER, VS), progs = [];
                layers.forEach(function (Ly) {
                    for (var pp = 0; pp < 2; pp++) {
                        var prog = g2.createProgram(), fs = shader(g2.FRAGMENT_SHADER, fsFor(Ly, pp));
                        g2.attachShader(prog, vs); g2.attachShader(prog, fs); g2.bindAttribLocation(prog, 0, 'aPos'); g2.linkProgram(prog);
                        progs.push({ prog: prog, fs: fs, L: Ly, p: pp });
                    }
                });
                var ready = function (pr) { return !par || g2.getProgramParameter(pr.prog, par.COMPLETION_STATUS_KHR); };
                var buf = g2.createBuffer(); g2.bindBuffer(g2.ARRAY_BUFFER, buf);
                g2.bufferData(g2.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g2.STATIC_DRAW);
                g2.enableVertexAttribArray(0); g2.vertexAttribPointer(0, 2, g2.FLOAT, false, 0, 0);
                var tx = g2.createTexture(); g2.bindTexture(g2.TEXTURE_2D, tx);
                g2.texImage2D(g2.TEXTURE_2D, 0, g2.RGBA8, TEX, TEX, 0, g2.RGBA, g2.UNSIGNED_BYTE, null);
                g2.texParameteri(g2.TEXTURE_2D, g2.TEXTURE_MIN_FILTER, g2.NEAREST); g2.texParameteri(g2.TEXTURE_2D, g2.TEXTURE_MAG_FILTER, g2.NEAREST);
                var fb = g2.createFramebuffer(); g2.bindFramebuffer(g2.FRAMEBUFFER, fb);
                g2.framebufferTexture2D(g2.FRAMEBUFFER, g2.COLOR_ATTACHMENT0, g2.TEXTURE_2D, tx, 0);
                g2.viewport(0, 0, TEX, TEX); g2.disable(g2.BLEND); g2.disable(g2.DEPTH_TEST); g2.enable(g2.SCISSOR_TEST);
                var out = new Uint8Array(TEX * TEX * 4), T = Math.min(TEX, 256);
                try {
                    for (var i = 0; i < progs.length; i++) {
                        var pr = progs[i];
                        while (!ready(pr)) await frameWait();
                        if (!g2.getProgramParameter(pr.prog, g2.LINK_STATUS)) throw new Error('bake failed');
                        g2.useProgram(pr.prog);
                        g2.uniform1f(g2.getUniformLocation(pr.prog, 'uTexel'), 1 / TEX);
                        g2.uniform1f(g2.getUniformLocation(pr.prog, 'uNK'), NK[pr.L]);
                        for (var ty = 0; ty < TEX; ty += T) { for (var tx0 = 0; tx0 < TEX; tx0 += T) { g2.scissor(tx0, ty, T, T); g2.drawArrays(g2.TRIANGLES, 0, 3); } await frameWait(); }
                        g2.readPixels(0, 0, TEX, TEX, g2.RGBA, g2.UNSIGNED_BYTE, out);
                        (pr.p ? NRA : ALB).set(out, pr.L * TEX * TEX * 4);
                    }
                } finally {
                    progs.forEach(function (pr) { g2.deleteProgram(pr.prog); g2.deleteShader(pr.fs); });
                    g2.deleteShader(vs); g2.deleteFramebuffer(fb); g2.deleteTexture(tx); g2.deleteBuffer(buf);
                    var lose = g2.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
                }
            })();
        }

        var terrain = new THREE.Mesh(tg, groundMat);
        terrain.receiveShadow = true;
        terrain.castShadow = true;
        terrain.frustumCulled = false;
        scene.add(terrain);

        // canvas skirt under the tile border (terrainSkirtMat: canvas colour), no top face so carved ground stays visible
        var skirtMat = new THREE.MeshStandardMaterial({ color: BASE.clone().convertSRGBToLinear().multiplyScalar(0.55), roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
        var skirts = [];
        [[0, 1], [0, -1], [1, 1], [1, -1]].forEach(function (side) {
            var g = new THREE.BufferGeometry(), pos = new Float32Array((SEG + 1) * 6), idx = [];
            for (var k = 0; k < SEG; k++) { var a = k * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
            g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            g.setIndex(idx);
            skirts.push({ g: g, side: side });
            scene.add(new THREE.Mesh(g, skirtMat));
        });
        function updateSkirts() {
            skirts.forEach(function (sk) {
                var arr = sk.g.attributes.position.array, side = sk.side;
                for (var k = 0; k <= SEG; k++) {
                    var t = -HALF + k * CELL, x = side[0] ? side[1] * HALF : t, z = side[0] ? t : side[1] * HALF, o = k * 6;
                    arr[o] = x; arr[o + 1] = heightAt(x, z); arr[o + 2] = z; arr[o + 3] = x; arr[o + 4] = SOIL_BOTTOM; arr[o + 5] = z;
                }
                sk.g.attributes.position.needsUpdate = true;
                sk.g.computeBoundingSphere();
            });
        }
        updateSkirts();

        // ---------------- Pinus: Terra Paint pine (needle atlas + tree geometry) ----------------
        function needleTexture() {
            var Wa = 1024, Ha = 1024, cv = document.createElement('canvas'); cv.width = Wa; cv.height = Ha;
            var x = cv.getContext('2d');
            x.fillStyle = '#fff'; x.fillRect(0, Ha - 8, 8, 8); // opaque texel at uv(0,0) for the bark
            var R = function (a, b) { return a + Math.random() * (b - a); };
            x.lineCap = 'round';
            function shoot(x0, y0, x1, y1, len, n) {
                var bend = R(-25, 25), at = function (t) { return [x0 + (x1 - x0) * t + bend * Math.sin(Math.PI * t), y0 + (y1 - y0) * t]; };
                var ang = function (t) { var a = at(Math.max(0, t - 0.01)), b = at(Math.min(1, t + 0.01)); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
                x.strokeStyle = 'rgb(120,104,88)'; x.lineWidth = 6; x.beginPath();
                for (var i = 0; i <= 12; i++) { var q = at(i / 12 * 0.85); if (i) x.lineTo(q[0], q[1]); else x.moveTo(q[0], q[1]); }
                x.stroke();
                for (i = 0; i < n; i++) {
                    var t = 0.06 + 0.94 * Math.pow(i / n, 0.8), p = at(t), sd = i % 2 ? 1 : -1, A = ang(t) + sd * R(0.22, 0.5) * (1 - t * 0.3);
                    var L = len * R(0.75, 1.1) * (0.75 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.1))), g = (R(130, 205) + t * 35) | 0;
                    var cx = p[0] + Math.cos(A) * L, cy = p[1] + Math.sin(A) * L, bw = sd * R(2, 6);
                    x.strokeStyle = 'rgb(' + (g - 8) + ',' + g + ',' + (g - 20) + ')'; x.lineWidth = R(3.4, 4.6);
                    x.beginPath(); x.moveTo(p[0], p[1]); x.quadraticCurveTo((p[0] + cx) / 2 + bw, (p[1] + cy) / 2, cx, cy); x.stroke();
                }
                var tip = at(1); x.fillStyle = 'rgb(205,190,150)'; x.beginPath(); x.ellipse(tip[0], tip[1] + 6, 7, 12, 0, 0, 6.283); x.fill();
            }
            [0, 512].forEach(function (ox) {
                var bx = ox + 256, by = Ha - 30;
                x.strokeStyle = 'rgb(118,100,84)'; x.lineWidth = 9; x.beginPath(); x.moveTo(bx, by); x.lineTo(bx, by - 170); x.stroke();
                shoot(bx, by - 150, bx - R(120, 170), R(170, 260), 150, 52);
                shoot(bx, by - 150, bx + R(120, 170), R(170, 260), 150, 52);
                shoot(bx, by - 40, bx + R(-30, 30), 50, 165, 80);
            });
            // half size, then colour the transparent pixels from their neighbours so mipmaps keep no dark fringe
            var S = 512, c2 = document.createElement('canvas'); c2.width = c2.height = S;
            var x2 = c2.getContext('2d'); x2.drawImage(cv, 0, 0, S, S);
            var d = x2.getImageData(0, 0, S, S).data, filled = new Uint8Array(S * S), mr = 0, mg = 0, mb = 0, mc = 0, j;
            for (j = 0; j < S * S; j++) if (d[j * 4 + 3] > 8) { filled[j] = 1; mr += d[j * 4]; mg += d[j * 4 + 1]; mb += d[j * 4 + 2]; mc++; }
            for (var pass = 0; pass < 6; pass++) {
                var next = filled.slice();
                for (var yy = 1; yy < S - 1; yy++) for (var xx = 1; xx < S - 1; xx++) {
                    var o = yy * S + xx; if (filled[o]) continue;
                    var from = filled[o - 1] ? o - 1 : filled[o + 1] ? o + 1 : filled[o - S] ? o - S : filled[o + S] ? o + S : -1;
                    if (from < 0) continue;
                    d[o * 4] = d[from * 4]; d[o * 4 + 1] = d[from * 4 + 1]; d[o * 4 + 2] = d[from * 4 + 2]; next[o] = 1;
                }
                filled = next;
            }
            for (j = 0; j < S * S; j++) if (!filled[j]) { d[j * 4] = mr / mc; d[j * 4 + 1] = mg / mc; d[j * 4 + 2] = mb / mc; }
            var out = new Uint8Array(S * S * 4);
            for (var row = 0; row < S; row++) out.set(d.subarray((S - 1 - row) * S * 4, (S - row) * S * 4), row * S * 4); // flipped for GL
            var tex = new THREE.DataTexture(out, S, S, THREE.RGBAFormat);
            tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
            tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
            return tex;
        }

        var V3 = THREE.Vector3, UP = new V3(0, 1, 0);
        function rnd(a, b) { return a + Math.random() * (b - a); }
        function mixc(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

        var PINES = [ // same three styles as TREE_STYLES (pine) in terra-paint.js
            { h: 11, r: 0.26, cb: 0.2, bl: 2.8, wh: 0.46, nb: 6, lean: 0.015, bend: 0.03, lsz: 1 },
            { h: 13, r: 0.32, cb: 0.22, bl: 3.2, wh: 0.48, nb: 7, lean: 0.02, bend: 0.04, lsz: 1.05 },
            { h: 15.5, r: 0.36, cb: 0.24, bl: 3.4, wh: 0.52, nb: 7, lean: 0.02, bend: 0.05, lsz: 1.1 }
        ];
        var LITE = coarse ? 1.6 : 1.3; // fewer whorls and twigs than the editor, so a whole forest stays smooth

        function buildPine(T) {
            var g = { p: [], c: [], n: [], u: [], i: [] }, UVX = 0.002, UVY = 0.002, bseed = Math.random() * 100;
            function vtx(x, y, z, col, nx, ny, nz) {
                g.p.push(x, y, z); g.c.push(col[0], col[1], col[2]); g.n.push(nx, ny, nz); g.u.push(UVX, UVY);
                return g.p.length / 3 - 1;
            }
            function barkCol(ang, y) {
                var ca = Math.cos(ang), sa = Math.sin(ang), n = noise2(ca * 1.1 + bseed, y * 2.4 + sa * 1.1) * 0.5 + 0.5, st = noise2(ca * 2.2 + bseed, sa * 2.2 + y * 0.5);
                var c = mixc([0.3, 0.25, 0.21], [0.52, 0.45, 0.38], clamp01(n * 0.85 + st * 0.3 + 0.08));
                var pl = noise2(ca * 2.6 + bseed, y * 3.2);
                if (pl > 0.3) c = mixc(c, [0.46, 0.34, 0.26], Math.min(1, (pl - 0.3) * 2.2) * 0.4);
                if (y > 2) c = mixc(c, [0.2, 0.18, 0.14], sstep(2, 5, y) * 0.55);
                return c;
            }
            function limb(pts, radsIn) {
                var rads = radsIn.map(function (r) { return Math.max(r, 0.011); }), n = pts.length, r0 = rads[0];
                var S = r0 > 0.12 ? 8 : r0 > 0.05 ? 5 : 3, base = g.p.length / 3, RW = S + 1, a = null, i, k;
                for (i = 0; i < n; i++) {
                    var d = (i < n - 1 ? pts[i + 1].clone().sub(pts[i]) : pts[i].clone().sub(pts[i - 1])).normalize();
                    if (!a) a = new V3().crossVectors(d, Math.abs(d.y) < 0.9 ? UP : new V3(1, 0, 0)).normalize(); else a.addScaledVector(d, -a.dot(d)).normalize();
                    var b = new V3().crossVectors(d, a).normalize(), o = pts[i], r = rads[i];
                    for (k = 0; k <= S; k++) {
                        var t = k / S * 6.283, ca = Math.cos(t), sa = Math.sin(t), nx = a.x * ca + b.x * sa, ny = a.y * ca + b.y * sa, nz = a.z * ca + b.z * sa;
                        vtx(o.x + nx * r, o.y + ny * r, o.z + nz * r, barkCol(t, o.y), nx, ny, nz);
                    }
                }
                for (i = 0; i < n - 1; i++) for (k = 0; k < S; k++) { var q = base + i * RW + k; g.i.push(q, q + 1, q + RW, q + 1, q + RW + 1, q + RW); }
            }
            var la = rnd(0, 6.283), H = T.h * rnd(0.9, 1.1), r0 = T.r * rnd(0.9, 1.1), bph = rnd(0, 6.283), ba = la + rnd(-1, 1);
            var leanX = Math.cos(la) * T.lean, leanZ = Math.sin(la) * T.lean;
            function at(y) {
                var t = Math.max(0, y) / H, b = T.bend * Math.sin(t * Math.PI * 1.25 + bph) * t * 1.6 + T.bend * 0.25 * Math.sin(t * 9 + bph) * t;
                return new V3(leanX * y + Math.cos(ba) * b, y, leanZ * y + Math.sin(ba) * b);
            }
            function rAt(y) { return r0 * Math.pow(1 - clamp01((y + 0.25) / (H + 0.25)), 0.8) + 0.014; }
            var i, k, pts = [], rads = [];
            for (i = 0; i <= 14; i++) {
                var yy = -0.25 + (H + 0.25) * i / 14, rr = rAt(yy);
                if (i < 3) rr *= 1 + 0.9 * Math.pow(1 - i / 3, 2);
                pts.push(at(yy)); rads.push(rr);
            }
            limb(pts, rads);

            function needleCol(edgeK, rel) {
                var b = Math.random() < 0.06 ? mixc([0.5, 0.48, 0.28], [0.62, 0.58, 0.34], Math.random()) : mixc([0.3, 0.35, 0.19], [0.6, 0.64, 0.4], Math.random() * (0.35 + 0.65 * edgeK));
                return b.map(function (v) { return Math.min(1, v * (0.78 + 0.32 * edgeK) * (0.9 + 0.2 * rel) * 1.15); });
            }
            // one needle shoot: crossed cards around the shoot axis
            function tuft(B, dir, L, col, Nn, planes) {
                var a0 = new V3().crossVectors(dir, Math.abs(dir.y) < 0.95 ? UP : new V3(1, 0, 0)).normalize(), b0 = new V3().crossVectors(dir, a0).normalize(), Wd = L * 0.5, rot = rnd(0, 1);
                for (var k = 0; k < planes; k++) {
                    var th = (k / planes + rot) * Math.PI, sd = a0.clone().multiplyScalar(Math.cos(th)).addScaledVector(b0, Math.sin(th)), u0 = Math.random() < 0.5 ? 0 : 0.5;
                    var c0 = B.clone().addScaledVector(sd, -Wd), c1 = B.clone().addScaledVector(sd, Wd), c2 = c1.clone().addScaledVector(dir, L), c3 = c0.clone().addScaledVector(dir, L);
                    var vv = [[c0, 0, 0], [c1, 0.5, 0], [c2, 0.5, 1], [c3, 0, 1]].map(function (q) {
                        UVX = u0 + q[1] * 0.998 + 0.001; UVY = q[2] * 0.97 + 0.02;
                        // soft crown volume: blend the card normal with the direction away from the trunk
                        var p = q[0], n = new V3(p.x, 0, p.z).normalize().multiplyScalar(0.6).addScaledVector(Nn, 0.6).normalize();
                        return vtx(p.x, p.y, p.z, col, n.x, n.y, n.z);
                    });
                    g.i.push(vv[0], vv[1], vv[2], vv[0], vv[2], vv[3]);
                }
                UVX = UVY = 0.002;
            }
            var cb = H * T.cb, topY = H * 0.97;
            function twig(B, dir, L, rel, edgeK, planes) {
                var Ls = L * T.lsz;
                if (B.y + Math.min(0, dir.y) * Ls < 0.2) { if (B.y < 0.25) return; dir = dir.clone(); dir.y = Math.max(dir.y, (0.2 - B.y) / Ls); dir.normalize(); }
                var Nn = dir.clone().setY(0).normalize().addScaledVector(UP, 0.8).normalize();
                tuft(B, dir, Ls * (LITE > 1.4 ? 1.25 : 1.12), needleCol(edgeK, rel), Nn, planes || 2);
            }
            var wi = 0;
            for (var y = cb; y < topY - 0.25; y += T.wh * LITE * rnd(0.8, 1.2), wi++) {
                var rel = (y - cb) / Math.max(0.5, topY - cb), nB = Math.max(4, Math.round(T.nb * (1 - rel * 0.35))), rot = wi * 2.4;
                for (var b = 0; b < nB; b++) {
                    var a = rot + b / nB * 6.283 + rnd(-0.3, 0.3), out = new V3(Math.cos(a), 0, Math.sin(a));
                    var Lb = (T.bl * Math.pow(1 - rel, 1.05) * (rel < 0.08 ? 0.85 + rel * 1.9 : 1) + 0.25) * rnd(0.82, 1.15);
                    var pitch = -0.32 + 0.55 * rel + rnd(-0.06, 0.06), sag = Lb * (0.16 + 0.12 * (1 - rel)), upTip = Lb * 0.22;
                    var P0 = at(y), bp = [], br = [], rb = Math.max(0.018, Math.min(0.075, rAt(y) * 0.32));
                    for (k = 0; k <= 4; k++) {
                        var t = k / 4;
                        bp.push(P0.clone().addScaledVector(out, Lb * t).add(new V3(0, Math.sin(pitch) * Lb * t - sag * t * t + upTip * Math.pow(t, 3), 0)));
                        br.push(rb * (1 - t * 0.8));
                    }
                    var minY = 1e9, floor = Math.min(0.45, P0.y * 0.6);
                    bp.forEach(function (q) { minY = Math.min(minY, q.y); });
                    if (minY < floor) {
                        var f = Math.max(0, (P0.y - floor) / Math.max(1e-3, P0.y - minY));
                        bp.forEach(function (q) { if (q.y < P0.y) q.y = P0.y + (q.y - P0.y) * f; });
                    }
                    bp[0].addScaledVector(out, -rAt(y) * 0.6); limb(bp, br);
                    var step = (0.32 + 0.08 * Lb / T.bl) * LITE;
                    for (t = Math.max(0.06, 0.3 / Lb); t < 0.97; t += step / Lb) {
                        k = Math.min(3, Math.floor(t * 4));
                        var q = bp[k].clone().lerp(bp[k + 1], t * 4 - k), tl = (0.55 + 0.5 * (1 - t)) * Math.min(1, 0.45 + Lb * 0.35), ek = 0.4 + 0.6 * t, d;
                        for (var sd = -1; sd <= 1; sd += 2) {
                            d = out.clone().applyAxisAngle(UP, sd * rnd(0.55, 1.0)); d.y = rnd(-0.45, -0.1) * (1 - rel * 0.5); d.normalize();
                            twig(q.clone().addScaledVector(d, -tl * 0.15), d, tl, rel, ek);
                        }
                        if (Math.random() < 0.55) { d = out.clone().applyAxisAngle(UP, rnd(-0.5, 0.5)); d.y = rnd(0.25, 0.7); d.normalize(); twig(q, d, tl * 0.75, rel, Math.min(1, ek + 0.2)); }
                        if (Math.random() < 0.4) { d = out.clone().applyAxisAngle(UP, rnd(-0.6, 0.6)); d.y = rnd(-1, -0.6); d.normalize(); twig(q, d, tl * 0.7, rel, ek * 0.7); }
                    }
                    var tip = bp[4], td = tip.clone().sub(bp[3]).normalize(); td.y += 0.15; td.normalize();
                    twig(tip.clone().addScaledVector(td, -0.2), td, 0.75, rel, 1);
                }
            }
            for (y = topY - 0.6; y < H + 0.1; y += 0.22) {
                var c = at(Math.min(H, y)), fk = (y - (topY - 0.6)) / (H + 0.1 - (topY - 0.6));
                for (var w = 0; w < 3; w++) {
                    var an = w / 3 * 6.283 + y * 3, dv = new V3(Math.cos(an) * (0.7 - fk * 0.5), 1, Math.sin(an) * (0.7 - fk * 0.5)).normalize();
                    twig(c, dv, 0.55 * (1 - fk * 0.5), 1, 1);
                }
            }
            twig(at(H).clone().addScaledVector(UP, -0.25), UP.clone(), 0.7, 1, 1);

            var geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3));
            geo.setAttribute('color', new THREE.Float32BufferAttribute(g.c, 3));
            geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3));
            geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.u, 2));
            geo.setIndex(g.i);
            return geo;
        }

        var needles = needleTexture();
        var windUniform = { value: 0 };
        function sway(shader) {
            shader.uniforms.uTime = windUniform;
            shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace('#include <begin_vertex>',
                '#include <begin_vertex>\n' +
                '#ifdef USE_INSTANCING\n' +
                '{ float hh = max(position.y, 0.), ph = uTime * 1.4 + instanceMatrix[3][0] * .6 + instanceMatrix[3][2] * .4;\n' +
                '  transformed.x += (sin(ph) + .4 * sin(ph * 2.3)) * .0016 * hh * hh; transformed.z += cos(ph * .8) * .0008 * hh * hh; }\n' +
                '#endif');
        }
        var pineMat = new THREE.MeshLambertMaterial({ map: needles, vertexColors: true, alphaTest: 0.4, side: THREE.DoubleSide, emissive: 0x070c05 });
        pineMat.onBeforeCompile = function (shader) {
            sway(shader);
            // needle cards keep the front-face lighting on both sides, so the crown never turns black
            shader.fragmentShader = shader.fragmentShader.replace(/gl_FrontFacing/g, 'true');
        };
        var pineDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: needles, alphaTest: 0.4, side: THREE.DoubleSide });
        pineDepth.onBeforeCompile = sway;

        var MAX_TREES = coarse ? 70 : 130;
        var variants = PINES.map(function (style) {
            var m = new THREE.InstancedMesh(buildPine(style), pineMat, MAX_TREES);
            m.castShadow = true;
            m.receiveShadow = !coarse;
            m.customDepthMaterial = pineDepth;
            // r128 sizes instanceColor from the current count: create it before count drops to 0
            m.setColorAt(0, new THREE.Color(1, 1, 1));
            m.instanceColor.setUsage(THREE.DynamicDrawUsage);
            m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            m.count = 0;
            m.frustumCulled = false;
            scene.add(m);
            return { mesh: m, list: [] };
        });

        var trees = []; // oldest first
        var mTmp = new THREE.Matrix4(), qTmp = new THREE.Quaternion(), vPos = new V3(), vScl = new V3(), cTmp = new THREE.Color();

        function writeTree(tr) {
            var s = tr.scale * tr.grow;
            vPos.set(tr.x, tr.y - 0.08, tr.z);
            qTmp.setFromAxisAngle(UP, tr.yaw);
            vScl.set(s, s, s);
            mTmp.compose(vPos, qTmp, vScl);
            tr.v.mesh.setMatrixAt(tr.index, mTmp);
            tr.v.mesh.instanceMatrix.needsUpdate = true;
        }
        function tintTree(tr) {
            cTmp.setRGB(tr.tint[0], tr.tint[1], tr.tint[2]);
            tr.v.mesh.setColorAt(tr.index, cTmp);
            tr.v.mesh.instanceColor.needsUpdate = true;
        }
        function removeTree(tr) {
            var v = tr.v, last = v.list.pop();
            if (last !== tr) { last.index = tr.index; v.list[tr.index] = last; tintTree(last); writeTree(last); }
            v.mesh.count = v.list.length;
            trees.splice(trees.indexOf(tr), 1);
            updateCounter();
        }
        function updateCounter() {
            if (counter) counter.textContent = trees.length + ' ' + L('pinus', trees.length === 1 ? 'pine' : 'pines');
        }
        function tooClose(x, z, minD) {
            for (var i = 0; i < trees.length; i++) {
                var dx = trees[i].x - x, dz = trees[i].z - z;
                if (dx * dx + dz * dz < minD * minD) return true;
            }
            return false;
        }
        var planted = 0;
        function plant(x, z) {
            if (Math.abs(x) > HALF - 1.5 || Math.abs(z) > HALF - 1.5 || slopeAt(x, z) > 0.55) return false;
            var scale = 1 - 0.35 * 0.2 + Math.random() * 0.35 * 1.2;
            if (tooClose(x, z, 4.5 * Math.max(0.6, Math.min(1.5, scale)))) return false;
            if (trees.length >= MAX_TREES) removeTree(trees[0]);
            var v = variants[(Math.random() * variants.length) | 0], warm = Math.random();
            var tr = {
                v: v, index: v.list.length, x: x, z: z, y: heightAt(x, z), yaw: Math.random() * Math.PI * 2, scale: scale,
                tint: [0.9 + warm * 0.14, 0.94 + Math.random() * 0.1, 0.9 + (1 - warm) * 0.08],
                grow: 0.001, born: clock
            };
            v.list.push(tr);
            v.mesh.count = v.list.length;
            trees.push(tr);
            tintTree(tr);
            writeTree(tr);
            planted++;
            updateCounter();
            if (planted >= 18 && cta && !cta.classList.contains('on')) cta.classList.add('on');
            return true;
        }

        // ---------------- Tebing: sculptAt(tool 'cliff') of js/terrain/terra-paint.js, Studio defaults ----------------
        var TS = { size: 6, strength: 0.5, falloff: 0.55, rough: 0.65, cliffH: 10, strokeSeed: 1 };
        var flatH = 0, terrainDirty = false, dirtyRect = null;
        function fall(d) { var inner = 1 - TS.falloff; if (d <= inner) return 1; var t = (d - inner) / Math.max(1e-4, 1 - inner); return 1 - t * t * (3 - 2 * t); }
        function shapeF(d, wx, wz) { // shape 'natural'
            var fq = 1.15 / TS.size, n = fbm2(wx * fq + 31.7, wz * fq - 12.3, 3, 91), n2 = noise2(wx * 1.4, wz * 1.4, 93);
            var de = d * (1 + TS.rough * (1.25 * n + 0.28 * n2)); return de > 1 ? 0 : fall(Math.max(0, de));
        }
        function sculpt(cx, cz, dt, inv) {
            var seg = SEG, vn = VN, size = SIZE, cell = CELL;
            var gx = (cx / size + 0.5) * seg, gz = (cz / size + 0.5) * seg, rp0 = TS.size / cell, rp = rp0 * (1 + TS.rough * 0.9);
            var x0 = Math.max(1, Math.floor(gx - rp)), x1 = Math.min(seg - 1, Math.ceil(gx + rp)), y0 = Math.max(1, Math.floor(gz - rp)), y1 = Math.min(seg - 1, Math.ceil(gz + rp));
            if (x0 > x1 || y0 > y1) return;
            var k = TS.strength * dt, i, j, o;
            var H = function (q) { return P[q * 3 + 1]; };
            for (j = y0; j <= y1; j++) for (i = x0; i <= x1; i++) {
                var dd = Math.hypot(i - gx, j - gz); if (dd > rp) continue;
                var sf = shapeF(dd / rp0, (i / seg - 0.5) * size, (j / seg - 0.5) * size); if (sf <= 0) continue;
                var hi = (j * vn + i) * 3 + 1;
                // dinding curam bergerigi dengan undakan lapisan batu dan dataran atas kasar
                var x = (i / seg - 0.5) * size, z = (j / seg - 0.5) * size;
                var dw = dd / rp0 + fbm2(x * 0.08 + TS.strokeSeed, z * 0.08, 3, 91) * 0.3 * (0.4 + TS.rough) + noise2(x * 0.3, z * 0.3, 93) * 0.03;
                var prof = sstep(1, 0.74, dw); if (prof <= 0) continue;
                var sgn = inv ? -1 : 1, st = 1.8 + 1.1 * (noise2(x * 0.03, z * 0.03, 95) * 0.5 + 0.5);
                var rel0 = TS.cliffH * prof / st, rel = Math.floor(rel0) + sstep(0.3, 0.8, rel0 - Math.floor(rel0)); rel = rel0 + (rel - rel0) * sstep(0.12, 0.4, prof);
                var tgt = flatH + sgn * (Math.min(rel * st, TS.cliffH) + fbm2(x * 0.25, z * 0.25, 3, 97) * 0.45 * prof * prof);
                // the landing tile has no neighbours: keep the outermost cells near the skirt
                var border = sstep(0.5, 3, HALF - Math.max(Math.abs(x), Math.abs(z)));
                if ((tgt - P[hi]) * sgn > 0) P[hi] += (tgt - P[hi]) * Math.min(1, sf * k * 8) * border;
            }
            for (j = y0; j <= y1; j++) for (i = x0; i <= x1; i++) { // buang paku / lubang satu titik
                o = j * vn + i;
                var a = H(o - 1), b = H(o + 1), c = H(o - vn), d = H(o + vn), mx = Math.max(a, b, c, d), mn = Math.min(a, b, c, d);
                if (H(o) > mx + 0.6 || H(o) < mn - 0.6) P[o * 3 + 1] = (a + b + c + d) / 4;
            }
            terrainDirty = true;
            // material batu mengikuti dinding curam
            var sx0 = Math.max(0, Math.floor(x0 / seg * SPL)), sx1 = Math.min(SPL - 1, Math.ceil(x1 / seg * SPL)), sy0 = Math.max(0, Math.floor(y0 / seg * SPL)), sy1 = Math.min(SPL - 1, Math.ceil(y1 / seg * SPL));
            for (var y = sy0; y <= sy1; y++) for (var xx = sx0; xx <= sx1; xx++) {
                var wx = sToW(xx + 0.5), wz = sToW(y + 0.5);
                var gx2 = heightAt(wx + 0.5, wz) - heightAt(wx - 0.5, wz), gz2 = heightAt(wx, wz + 0.5) - heightAt(wx, wz - 0.5), sl = Math.hypot(gx2, gz2);
                var nz = fbm2(wx * 0.35, wz * 0.35, 3, 101) * 0.3, want = sstep(1.15, 2.1, sl + nz), ow = (y * SPL + xx) * NL;
                if (want > W[ow + 4] + 0.01) addW(ow, 4, (want - W[ow + 4]) / Math.max(0.01, 1 - W[ow + 4]) * 0.5);
                var earth = sstep(0.6, 1.15, sl + nz) * (1 - want) * 0.6; // tanah lapuk di bahu tebing, bukan kerikil
                if (earth > W[ow + 8] + 0.02) addW(ow, 8, (earth - W[ow + 8]) * 0.25);
            }
            writeSplat(sx0, sy0, sx1, sy1);
            // pines follow the new ground; the ones left on a wall are removed
            for (i = trees.length - 1; i >= 0; i--) {
                var tr = trees[i];
                if (Math.hypot(tr.x - cx, tr.z - cz) > TS.size * 1.6 + 0.6) continue;
                if (slopeAt(tr.x, tr.z) > 0.95) removeTree(tr);
                else { tr.y = heightAt(tr.x, tr.z); writeTree(tr); }
            }
        }

        // ---------------- brush cursor (draped over the ground) ----------------
        var BRUSH = {
            pine: { r: 6, color: 0xffffff, hint: function () { return coarse ? L('Ketuk lalu geser untuk menanam pinus', 'Tap to start, then drag to paint pines') : L('Klik & geser untuk menanam pinus', 'Click & drag to paint pines'); }, tag: function () { return L('kuas: pinus · radius 6.0', 'brush: pine · radius 6.0'); } },
            cliff: { r: 6, color: 0xffb454, hint: function () { return coarse ? L('Ketuk lalu geser untuk membuat tebing', 'Tap to start, then drag to raise cliffs') : L('Klik & geser untuk membuat tebing', 'Click & drag to raise cliffs'); }, tag: function () { return coarse ? L('kuas: tebing · tinggi 10', 'brush: cliff · height 10') : L('kuas: tebing · shift / klik kanan: gali', 'brush: cliff · shift / right click: carve'); } }
        };
        var tool = 'pine';
        var RSEG = 72;
        var ringGeo = new THREE.BufferGeometry();
        ringGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RSEG + 1) * 2 * 3), 3));
        var ringIdx = [];
        for (i = 0; i < RSEG; i++) ringIdx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
        ringGeo.setIndex(ringIdx);
        var cursorMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
        var cursor = new THREE.Mesh(ringGeo, cursorMat);
        cursor.visible = false;
        cursor.frustumCulled = false;
        cursor.renderOrder = 5;
        scene.add(cursor);

        function drapeCursor() {
            if (TU) {
                cursor.visible = false;
                TU.uBrushOn.value = hit ? 1 : 0;
                if (hit) TU.uBrush.value.set(hit.x, hit.z, BRUSH[tool].r, 0.55);
                return;
            }
            if (!hit) return;
            var arr = ringGeo.attributes.position.array, R = BRUSH[tool].r;
            for (var s = 0; s <= RSEG; s++) {
                var a = s / RSEG * Math.PI * 2;
                for (var k = 0; k < 2; k++) {
                    var rr = R - k * 0.18, x = hit.x + Math.cos(a) * rr, z = hit.z + Math.sin(a) * rr, o = (s * 2 + k) * 3;
                    arr[o] = x; arr[o + 1] = heightAt(x, z) + 0.08; arr[o + 2] = z;
                }
            }
            ringGeo.attributes.position.needsUpdate = true;
        }

        var raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = null, hitV = new V3();
        var painting = false, carving = false, armed = !coarse, lastPaint = 0, everPainted = false, pointer = null;

        // march the pointer ray over the height grid
        function pick(ev) {
            var r = canvas.getBoundingClientRect();
            pointer = { clientX: ev.clientX, clientY: ev.clientY };
            ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
            raycaster.setFromCamera(ndc, camera);
            var o = raycaster.ray.origin, d = raycaster.ray.direction, prev = 0;
            hit = null;
            for (var t = 30; t < 320; t += 0.4) {
                var x = o.x + d.x * t, z = o.z + d.z * t;
                if (Math.abs(x) <= HALF && Math.abs(z) <= HALF && o.y + d.y * t <= heightAt(x, z)) {
                    var lo = prev, hi = t;
                    for (var k = 0; k < 6; k++) {
                        var m = (lo + hi) / 2;
                        if (o.y + d.y * m <= heightAt(o.x + d.x * m, o.z + d.z * m)) hi = m; else lo = m;
                    }
                    hit = hitV.set(o.x + d.x * hi, o.y + d.y * hi, o.z + d.z * hi);
                    break;
                }
                prev = t;
            }
            cursor.visible = !!hit && !TU;
            drapeCursor();
        }

        function dab(count) {
            if (!hit) return;
            for (var k = 0; k < count; k++) {
                var a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * BRUSH.pine.r;
                plant(hit.x + Math.cos(a) * r, hit.z + Math.sin(a) * r);
            }
        }
        function erase() {
            if (!hit) return;
            for (var i = trees.length - 1; i >= 0; i--) if (Math.hypot(trees[i].x - hit.x, trees[i].z - hit.z) < BRUSH.pine.r) removeTree(trees[i]);
        }

        function arm() {
            armed = true;
            canvas.style.touchAction = 'none';
            root.classList.add('bd-armed');
        }
        function hideHint() {
            if (!everPainted) { everPainted = true; if (hint) hint.classList.add('off'); }
        }
        function setTool(name) {
            tool = name;
            var b = BRUSH[name];
            cursorMat.color.setHex(b.color);
            if (hintText) hintText.textContent = b.hint();
            if (tag) tag.textContent = b.tag();
            if (TU) { TU.uBrushCol.value.setHex(name === 'cliff' ? 0xff9e38 : 0xffffff); TU.uBrush.value.z = b.r; }
            buttons.forEach(function (el) { el.setAttribute('aria-pressed', el.getAttribute('data-bd-tool') === name ? 'true' : 'false'); });
            everPainted = false;
            if (hint) hint.classList.remove('off');
            drapeCursor();
        }
        buttons.forEach(function (el) {
            el.addEventListener('click', function () { setTool(el.getAttribute('data-bd-tool')); idleT = 0; });
        });
        setTool('pine');
        document.addEventListener('site:lang', function () { setTool(tool); updateCounter(); });

        canvas.style.touchAction = coarse ? 'pan-y' : 'none';
        canvas.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
        canvas.addEventListener('pointerdown', function (ev) {
            if (!armed) { arm(); pick(ev); return; }
            ev.preventDefault();
            canvas.setPointerCapture && canvas.setPointerCapture(ev.pointerId);
            pick(ev);
            if (!hit) return;
            painting = true;
            carving = ev.shiftKey || ev.button === 2;
            lastDab = hit.clone();
            flatH = hit ? hit.y : 0;
            TS.strokeSeed = Math.random() * 100;
            if (tool === 'pine') { if (carving) erase(); else dab(4); }
            lastPaint = clock;
            hideHint();
            idleT = 0;
        });
        var lastDab = null;
        canvas.addEventListener('pointermove', function (ev) {
            if (!armed && ev.pointerType !== 'mouse') return;
            pick(ev);
            idleT = 0;
            // fast pine strokes: drop a dab every ~1.6 m along the path, not only once per frame
            if (painting && hit && tool === 'pine') {
                if (!lastDab) lastDab = hit.clone();
                var d = lastDab.distanceTo(hit);
                if (d > 3) {
                    var steps = Math.min(12, Math.floor(d / 3)), end = hit.clone();
                    for (var s = 1; s <= steps; s++) { hit.copy(lastDab).lerp(end, s / steps); if (carving) erase(); else dab(2); }
                    hit.copy(end);
                    lastDab.copy(end);
                    lastPaint = clock;
                }
            }
        });
        function stop() { painting = false; lastDab = null; }
        canvas.addEventListener('pointerup', stop);
        canvas.addEventListener('pointercancel', stop);
        canvas.addEventListener('pointerleave', function (ev) { if (ev.pointerType === 'mouse') { cursor.visible = false; hit = null; if (TU) TU.uBrushOn.value = 0; } stop(); });

        // ---------------- camera, sizing, loop ----------------
        var orbit = 0.72, idleT = 10, clock = 0, visible = true, last = performance.now();
        function placeCamera() {
            var dist = 118;
            camera.position.set(Math.sin(orbit) * dist, 60, Math.cos(orbit) * dist);
            camera.lookAt(target);
        }
        function resize() {
            var w = stage.clientWidth, h = stage.clientHeight;
            if (!w || !h) return;
            renderer.setSize(w, h, false);
            camera.aspect = w / h;
            // keep the whole tile in frame on narrow screens
            camera.fov = w / h < 1.2 ? 50 : 30;
            camera.updateProjectionMatrix();
        }
        new ResizeObserver(resize).observe(stage);
        resize();
        placeCamera();

        window.__bdVisible = function (v) {
            visible = v;
            if (!v && coarse && armed) { armed = false; canvas.style.touchAction = 'pan-y'; root.classList.remove('bd-armed'); }
        };

        // a few seed trees so the map never looks empty on first sight
        clock = -10;
        [[-19, -12], [-13, -19], [-25, -6], [21, 16], [26, 9], [-20, 18]].forEach(function (p) { plant(p[0], p[1]); });
        trees.forEach(function (t) { t.grow = 1; writeTree(t); });
        planted = 0;
        clock = 0;

        function easeOutBack(t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }

        function frame(now) {
            requestAnimationFrame(frame);
            var dt = Math.min(0.05, (now - last) / 1000);
            last = now;
            if (!visible) return;
            clock += dt;
            idleT += dt;
            windUniform.value = clock;

            if (painting && hit) {
                if (tool === 'cliff') {
                    // a fast drag is filled in, so the wall stays continuous
                    var from = lastDab || hit, dist = Math.hypot(hit.x - from.x, hit.z - from.z), n = Math.max(1, Math.min(6, Math.ceil(dist / 2)));
                    for (var s = 1; s <= n; s++) sculpt(from.x + (hit.x - from.x) * s / n, from.z + (hit.z - from.z) * s / n, dt, carving);
                    if (lastDab) lastDab.copy(hit);
                } else if (clock - lastPaint > 0.08) {
                    if (carving) erase(); else dab(2);
                    lastPaint = clock;
                }
            }
            if (terrainDirty) {
                terrainDirty = false;
                tp.needsUpdate = true;
                tg.computeVertexNormals();
                updateSkirts();
                if (pointer) pick(pointer);
            }
            if (splatDirty) {
                splatDirty = false;
                splat0.needsUpdate = true; splat1.needsUpdate = true; splat2.needsUpdate = true;
            }

            for (var i = 0; i < trees.length; i++) {
                var tr = trees[i];
                if (tr.grow < 1) {
                    var k = Math.min(1, (clock - tr.born) / 0.55);
                    tr.grow = reduced ? 1 : Math.max(0.001, easeOutBack(k));
                    if (k >= 1) tr.grow = 1;
                    writeTree(tr);
                }
            }

            // slow turntable while nobody is painting
            if (!reduced && !painting && idleT > 2.5) { orbit += dt * 0.05; placeCamera(); }

            renderer.render(scene, camera);
        }
        requestAnimationFrame(frame);
        root.classList.add('bd-ready');
    }
})();
