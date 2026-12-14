/* =========================================================
   CUACA: HUJAN & SALJU
   - Partikel dianimasikan seluruhnya di GPU: posisi dihitung dari waktu, jadi tidak ada biaya CPU per butir.
     Butir diikat ke grid dunia yang membungkus kamera, jadi tidak ikut bergeser saat kamera bergerak.
   - Hujan: garis jatuh miring searah angin (motion blur), percikan mahkota kecil di tanah, langit mendung,
     suara hujan. Permukaan perlahan basah lalu genangan terbentuk di tanah datar (shader tanah).
   - Salju: kepingan melayang bergoyang, lalu menumpuk di permukaan yang menghadap ke atas: tanah, rumput,
     daun, batu, dan tubuh karakter/musuh (bahu, kepala).
   Semua akumulasi naik/turun bertahap, kecuali saat stage dimuat (langsung sesuai cuaca stage).
   ========================================================= */
const WEATHER_RAIN_BOX = 44;        // Lebar kotak hujan lapis tengah di sekitar kamera (m)
const WEATHER_RAIN_HEIGHT = 24;
const WEATHER_RAIN_NEAR_BOX = 12;   // Lapis dekat: butir besar di sekitar bahu
const WEATHER_RAIN_NEAR_HEIGHT = 9;
const WEATHER_OCC_SIZE = 56;        // Luas peta oklusi hujan (m), dirender dari atas saat kamera bergeser
const WEATHER_OCC_LAYER = 7;
const WEATHER_SNOW_BOX = 30;
const WEATHER_SNOW_HEIGHT = 16;
const WEATHER_SPLASH_COUNT = 260;
// Intensitas 0..1 = gerimis sampai deras (sama seperti sebelumnya), di atas 1 = badai.
// Buffer partikel dibuat untuk intensitas maksimum; intensitas memilih sebagian butir yang aktif.
const WEATHER_MAX_INTENSITY = 1.6;
const WEATHER_LEVELS = [            // Label slider di Studio
    { upTo: 0.3, rain: 'Gerimis', snow: 'Tipis' },
    { upTo: 0.65, rain: 'Sedang', snow: 'Sedang' },
    { upTo: 1.05, rain: 'Deras', snow: 'Lebat' },
    { upTo: Infinity, rain: 'Badai', snow: 'Badai Salju' }
];
const WEATHER_SPLASH_LIFE = 0.32;
const WEATHER_RATES = {             // Per detik: naik / turun
    precip: [0.9, 0.9],             // Hujan/salju yang terlihat turun
    wet: [1 / 6, 1 / 40],           // Basah cepat, kering lama
    puddle: [1 / 16, 1 / 70],
    snow: [1 / 22, 1 / 50],
    overcast: [0.5, 0.35]
};

// Peta oklusi hujan (kedalaman dilihat dari atas): butir berhenti dan memercik di permukaan pertama
// yang ditabrak (atap, batu, jembatan, tanah); tanah di bawah atap tetap kering (dipakai shader tanah juga).
const WEATHER_OCC_GLSL = `
    uniform sampler2D uRainOcc;
    uniform vec3 uRainOccOrigin;   // x,z pusat peta; y = tinggi bidang dekat kamera atas
    uniform float uRainOccSize;
    uniform float uRainOccRange;
    float rainOccUnpack(vec4 v) {
        return dot(v, vec4(1.0 / (256.0 * 256.0 * 256.0), 1.0 / (256.0 * 256.0), 1.0 / 256.0, 1.0)) * (255.0 / 256.0);
    }
    float rainOccHeight(vec2 xz) {
        vec2 uv = vec2((xz.x - uRainOccOrigin.x) / uRainOccSize + 0.5, (uRainOccOrigin.z - xz.y) / uRainOccSize + 0.5);
        if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return -1e5;
        float d = rainOccUnpack(texture2D(uRainOcc, uv));
        if (d > 0.999) return -1e5;
        return uRainOccOrigin.y - d * uRainOccRange;
    }
`;

// Butir hujan = pita tipis menghadap kamera sepanjang arah jatuh selama waktu eksposur (motion blur).
// Lebar fisik ~1.5 mm; bila lebih kecil dari 1 piksel, pita dilebarkan ke ukuran piksel dan alfanya
// dikurangi sebanding (energi tetap), jadi butir jauh tampak halus, bukan garis bergerigi.
const WEATHER_RAIN_VERTEX = `
    uniform float uTime, uAmount, uBox, uHeight, uSpeedScale, uWidth, uExposure, uPixelScale, uFar;
    uniform vec3 uCenter;
    uniform vec2 uWind;
    attribute vec4 aSeed;     // x,z acak di kotak, fase jatuh, variasi (juga ambang intensitas)
    attribute vec2 aCorner;   // x: sisi -1/1, y: 0 kepala / 1 ekor
    varying float vAlpha;
    varying vec2 vCorner;
    #ifdef RAIN_OCC
    ${WEATHER_OCC_GLSL}
    #endif
    void main() {
        vCorner = aCorner;
        vAlpha = 0.0;
        if (aSeed.w > uAmount) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        float h2 = fract(aSeed.x * 13.37 + aSeed.y * 7.1);
        float speed = (7.5 + h2 * 2.8 + aSeed.w * 1.2) * uSpeedScale;   // kecepatan terminal 7.5-11 m/s
        float fall = mod(aSeed.z * uHeight + uTime * speed, uHeight);
        vec3 p;
        // Grid dunia yang membungkus kamera: butir tetap di tempatnya walau kamera bergerak
        p.x = uCenter.x + (fract((aSeed.x * uBox - uCenter.x) / uBox) - 0.5) * uBox;
        p.z = uCenter.z + (fract((aSeed.y * uBox - uCenter.z) / uBox) - 0.5) * uBox;
        p.y = uCenter.y + uHeight * 0.62 - fall;
        // Embusan angin bervariasi menurut tempat & waktu (tirai hujan tampak bergelombang)
        float gust = 0.8 + 0.35 * sin(uTime * 1.1 + p.x * 0.09 + p.z * 0.05) + 0.15 * sin(uTime * 2.9 + p.z * 0.21);
        vec2 wind = uWind * gust;
        p.xz += wind * (fall / speed);
        vec3 vel = vec3(wind.x, -speed, wind.y);
        #ifdef RAIN_OCC
            if (p.y < rainOccHeight(p.xz)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        #endif
        vec3 tail = p - vel * uExposure * (0.85 + h2 * 0.3);
        vec4 a = modelViewMatrix * vec4(p, 1.0);
        vec4 b = modelViewMatrix * vec4(tail, 1.0);
        vec4 mv = mix(a, b, aCorner.y);
        float dist = max(-mv.z, 0.05);
        vec2 d = b.xy / max(-b.z, 0.05) - a.xy / max(-a.z, 0.05);
        vec2 dirV = length(d) > 1e-6 ? normalize(d) : vec2(0.0, 1.0);
        vec2 side = vec2(-dirV.y, dirV.x);
        float pix = dist / uPixelScale;                  // meter per piksel pada kedalaman ini
        float w = max(uWidth, pix * 1.15);
        mv.xy += side * w * 0.5 * aCorner.x;
        float hd = length(p.xz - uCenter.xz);
        vAlpha = (uWidth / w) * smoothstep(0.35, 1.3, dist) * (1.0 - smoothstep(uFar * 0.7, uFar, hd));
        gl_Position = projectionMatrix * mv;
    }
`;
const WEATHER_RAIN_FRAGMENT = `
    uniform vec3 uColor;
    uniform float uOpacity;
    varying float vAlpha;
    varying vec2 vCorner;
    void main() {
        float across = 1.0 - vCorner.x * vCorner.x;
        float along = smoothstep(0.0, 0.18, vCorner.y) * (1.0 - smoothstep(0.55, 1.0, vCorner.y));
        float a = across * along * mix(1.0, 0.55, vCorner.y) * vAlpha * uOpacity;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor, a);
    }
`;

// Tirai hujan jauh: silinder di sekeliling kamera berisi garis hujan bergerak + kabut kelabu.
// Memberi kedalaman berlapis & jarak pandang yang turun saat hujan deras (1 draw call per lapis).
const WEATHER_CURTAIN_VERTEX = `
    varying vec3 vWorld;
    void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
    }
`;
const WEATHER_CURTAIN_FRAGMENT = `
    uniform float uTime, uAmount, uRadius, uHaze, uStreak;
    uniform vec3 uColor, uCenter;
    uniform vec2 uWind;
    varying vec3 vWorld;
    float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
    void main() {
        vec3 r = vWorld - uCenter;
        float ang = atan(r.z, r.x);
        float y = vWorld.y;
        vec2 tang = normalize(vec2(-r.z, r.x) + 1e-4);
        float u = ang * uRadius / 0.12 + y * dot(uWind, tang) / 9.0 / 0.12;
        float col = floor(u);
        float hc = h1(col), hc2 = h1(col + 17.3);
        float v = (y + uTime * (9.0 + hc * 3.0)) / (1.6 + hc2 * 2.0) + hc * 10.0;
        float seg = fract(v);
        float line = (1.0 - abs(fract(u) - 0.5) * 2.0) * smoothstep(0.0, 0.08, seg) * (1.0 - smoothstep(0.12, 0.5, seg));
        line *= step(1.0 - uAmount * 0.7, hc2);
        float vfade = smoothstep(uCenter.y - 14.0, uCenter.y - 6.0, y) * (1.0 - smoothstep(uCenter.y + 8.0, uCenter.y + 26.0, y));
        float a = (uHaze + line * uStreak) * vfade;
        gl_FragColor = vec4(uColor, clamp(a, 0.0, 1.0));
    }
`;

// Percikan GPU: tiap partikel muncul berulang di lokasi acak sekitar kamera, menempel di permukaan
// pertama (peta oklusi: tanah, atap, batu, jembatan), lalu memercikkan mahkota tetes kecil + cincin.
const WEATHER_GSPLASH_VERTEX = `
    uniform float uTime, uAmount, uBox, uSize;
    uniform vec3 uCenter;
    attribute vec4 aSeed;
    attribute vec2 aCorner;   // x -1..1, y 0..1
    varying vec2 vUv;
    varying float vAge;
    varying float vFade;
    varying float vSeed;
    varying float vFar;
    ${WEATHER_OCC_GLSL}
    vec2 hash22(vec2 p) {
        vec3 a = fract(vec3(p.xyx) * vec3(123.34, 234.34, 345.65));
        a += dot(a, a + 34.45);
        return fract(vec2(a.x * a.y, a.y * a.z));
    }
    void hide() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
    void main() {
        vUv = aCorner; vAge = 1.0; vFade = 0.0; vSeed = 0.0;
        // 45% instans = lapis dekat (sekitar kaki, 0..9 m); sisanya lapis jauh tersebar acak di depan kamera (6..35 m)
        float far = step(0.45, aSeed.z);
        vFar = far;
        // Tiap instans berulang dengan periode acak; percikan hidup ~0.15 s lalu menunggu siklus berikut
        float period = mix(0.3, 0.75, fract(aSeed.z * 7.13));
        float cyc = uTime / period + aSeed.w * 9.7;
        float id = floor(cyc);
        float life = 0.17 + fract(aSeed.x * 5.3) * 0.08;
        float age = fract(cyc) * period / life;
        if (aSeed.w > uAmount || age > 1.0) { hide(); return; }
        vec2 h1 = hash22(aSeed.xy * 91.7 + vec2(id * 0.6180339, id * 0.3819));
        vec2 h2 = hash22(aSeed.yx * 47.3 + vec2(id * 1.37, id * 0.71));
        if (h2.x > 0.75) { hide(); return; }
        // Titik jatuh tetap di dunia: dasar kotak dikunci ke grid (tidak bergeser bersama kamera)
        vec3 fwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
        vec2 f2 = normalize(fwd.xz + vec2(1e-4, 0.0));
        float box = mix(uBox, uBox * 3.4, far);
        float grid = mix(6.0, 14.0, far);
        vec2 anchor = uCenter.xz + f2 * far * box * 0.36;
        vec2 base = floor(anchor / grid + 0.5) * grid;
        vec2 xz = base + (h1 - 0.5) * box;
        float y = rainOccHeight(xz);
        if (y < uCenter.y - 40.0) { hide(); return; }
        float dist = length(xz - uCenter.xz);
        // Pertukaran halus antar lapis + pudar di tepi kotak
        float fade = far > 0.5
            ? smoothstep(6.0, 9.5, dist) * (1.0 - smoothstep(box * 0.36, box * 0.5, length(xz - anchor)))
            : 1.0 - smoothstep(7.0, 9.5, dist);
        // Ukuran: dekat ~0.07..0.15 m (percikan hujan asli kecil); jauh sedikit membesar agar tetap terbaca
        float s = uSize * (0.55 + h2.y * 0.7) * mix(1.0, max(1.0, dist * 0.035), far);
        vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]) + vec3(1e-5, 0.0, 0.0));
        vec3 wp = vec3(xz.x, y + 0.01, xz.y) + right * aCorner.x * s + vec3(0.0, aCorner.y * s * 1.15, 0.0);
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        vAge = age;
        vSeed = h1.x * 13.7 + h2.y * 7.1;
        vFade = fade * smoothstep(0.8, 2.5, -mv.z) * (0.45 + fract(h2.y * 3.7) * 0.55);
        gl_Position = projectionMatrix * mv;
    }
`;
const WEATHER_GSPLASH_FRAGMENT = `
    uniform vec3 uColor;
    varying vec2 vUv;
    varying float vAge;
    varying float vFade;
    varying float vSeed;
    varying float vFar;
    float h1(float n) { return fract(sin(n * 127.1 + vSeed * 311.7) * 43758.5453); }
    float segDist(vec2 p, vec2 a, vec2 b) {
        vec2 pa = p - a, ba = b - a;
        float t = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
        return length(pa - ba * t);
    }
    void main() {
        vec2 p = vec2(vUv.x, vUv.y * 1.15);     // satuan sama di x dan y (1 = ukuran percikan)
        float t = vAge;
        float a = 0.0;
        // 1. Kilatan tumbukan: tetes pecah jadi cakram pipih terang di permukaan
        float flash = exp(-dot(p * vec2(1.0, 4.0), p * vec2(1.0, 4.0)) * 5.0) * (1.0 - smoothstep(0.0, 0.35, t));
        a += flash * 0.3;
        // 2. Dinding mahkota tipis: melebar & naik lalu runtuh
        float r = 0.12 + t * 0.55;
        float hC = 0.32 * sin(3.14159 * min(1.0, t * 1.3)) * (0.7 + h1(1.0) * 0.6);
        float wall = smoothstep(0.06, 0.0, abs(abs(p.x) - r * (0.75 + p.y * 0.6))) * step(p.y, hC) * smoothstep(0.0, 0.02, hC);
        a += wall * (0.15 + 0.25 * smoothstep(hC - 0.06, hC, p.y)) * (1.0 - t);
        // 3. Butir terlempar: lintasan parabola acak, digambar sebagai garis pendek searah gerak (motion blur)
        if (vFar < 0.5 || t < 0.7) {
            for (int k = 0; k < 5; k++) {
                float fk = float(k);
                if (h1(fk + 20.0) > 0.6 && k > 2) continue;
                float side = h1(fk) * 2.0 - 1.0;
                float vx = side * (0.5 + h1(fk + 3.0) * 0.6);
                float vy = 0.55 + h1(fk + 7.0) * 0.85;
                float g = 1.5;
                vec2 pos = vec2(vx * t, vy * t - g * t * t) + vec2(side * 0.1, 0.0);
                if (pos.y < -0.02) continue;
                vec2 vel = vec2(vx, vy - 2.0 * g * t);
                vec2 tail = pos - vel * 0.13;
                float rad = 0.03 + h1(fk + 11.0) * 0.025;
                float d = segDist(p, tail, pos);
                a += smoothstep(rad, rad * 0.3, d) * 0.5;
            }
        }
        // 4. Kabut halus di kaki percikan (butir sangat kecil)
        float mist = exp(-(p.x * p.x * 2.5 + p.y * p.y * 30.0)) * t * (1.0 - t) * 1.2;
        a += mist * 0.12;
        a *= (1.0 - t * t) * vFade;
        if (a < 0.01) discard;
        // Air bening: hanya sedikit lebih terang dari latar, bukan bercak putih
        gl_FragColor = vec4(uColor, min(a, 1.0) * 0.6);
    }
`;

const WEATHER_SNOW_VERTEX = `
    uniform float uTime, uAmount, uBox, uHeight, uPixelScale;
    uniform vec3 uCenter;
    uniform vec2 uWind;
    attribute vec4 aSeed;
    varying float vAlpha;
    void main() {
        if (aSeed.w > uAmount) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; return; }
        float speed = 0.9 + aSeed.w * 0.7;
        float fall = mod(aSeed.z * uHeight + uTime * speed, uHeight);
        vec3 p;
        p.x = uCenter.x + (fract((aSeed.x * uBox - uCenter.x) / uBox) - 0.5) * uBox;
        p.z = uCenter.z + (fract((aSeed.y * uBox - uCenter.z) / uBox) - 0.5) * uBox;
        p.y = uCenter.y + uHeight * 0.55 - fall;
        // Kepingan bergoyang ke samping saat jatuh, terbawa angin
        float phase = aSeed.z * 31.0 + uTime * (0.8 + aSeed.w);
        p.x += sin(phase) * 0.35 + uWind.x * fall / speed * 0.35;
        p.z += cos(phase * 0.83) * 0.35 + uWind.y * fall / speed * 0.35;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        float size = mix(0.022, 0.06, fract(aSeed.x * 17.0));
        gl_PointSize = max(1.0, size * uPixelScale / max(dist, 0.1));
        vAlpha = smoothstep(0.3, 1.2, dist) * (1.0 - smoothstep(uBox * 0.35, uBox * 0.5, dist));
        gl_Position = projectionMatrix * mv;
    }
`;
const WEATHER_SNOW_FRAGMENT = `
    uniform vec3 uColor;
    varying float vAlpha;
    void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        float a = smoothstep(0.5, 0.15, d);
        gl_FragColor = vec4(uColor, a * vAlpha * 0.9);
    }
`;

// Percikan mahkota: cincin tipis melebar + titik-titik kecil memantul, lalu memudar
const WEATHER_SPLASH_VERTEX = `
    uniform float uPixelScale;
    attribute float aAge;    // 0..1, >= 1 tidak aktif
    attribute float aSize;
    varying float vAge;
    void main() {
        vAge = aAge;
        if (aAge >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (0.5 + aAge * 0.9) * uPixelScale / max(-mv.z, 0.1);
        gl_Position = projectionMatrix * mv;
    }
`;
const WEATHER_SPLASH_FRAGMENT = `
    uniform vec3 uColor;
    varying float vAge;
    void main() {
        vec2 c = gl_PointCoord - 0.5;
        c.y *= 1.9;                      // Cincin terlihat pipih karena dilihat menyerong ke tanah
        float d = length(c);
        float ring = smoothstep(0.08, 0.0, abs(d - 0.18 - vAge * 0.24));
        float drops = step(0.92, fract(sin(floor(atan(c.y, c.x) * 2.0) * 91.7) * 43758.5)) * smoothstep(0.1, 0.0, abs(d - 0.12 - vAge * 0.3));
        float a = (ring + drops) * (1.0 - vAge) * 0.7;
        if (a < 0.01) discard;
        gl_FragColor = vec4(uColor, a);
    }
`;

const PandoraWeather = {
    type: 'clear',
    intensity: 0.7,
    precip: 0,          // Hujan/salju yang sedang terlihat turun (0..1)
    overcast: 0,
    wet: 0,
    puddle: 0,
    snowCover: 0,
    time: 0,
    rain: null,
    snow: null,
    splash: null,
    splashCursor: 0,
    splashTimer: 0,
    audio: null,
    lastSun: null,
    lastHemi: null,
    baseSun: 1,
    baseHemi: 1,
    skyBase: null,
    skyApplied: null,
    patchTimer: 0,
    overcastApplied: 0,
    rippleCursor: 0,
    walkers: new WeakMap(),   // root karakter -> { x, z, travel }

    particleBudget() {
        const preset = (typeof PandoraSettings !== 'undefined' && PandoraSettings.preset) ? PandoraSettings.preset() : null;
        const frac = preset && typeof preset.grassFraction === 'number' ? preset.grassFraction : 1;
        const phone = typeof PANDORA_IS_PHONE !== 'undefined' && PANDORA_IS_PHONE;
        return {
            rain: Math.round((phone ? 2600 : 6500) * (0.45 + 0.55 * frac) * WEATHER_MAX_INTENSITY),
            rainNear: Math.round((phone ? 700 : 1800) * (0.45 + 0.55 * frac) * WEATHER_MAX_INTENSITY),
            splash: Math.round((phone ? 700 : 2000) * (0.45 + 0.55 * frac) * WEATHER_MAX_INTENSITY),
            snow: Math.round((phone ? 1800 : 4200) * (0.45 + 0.55 * frac) * WEATHER_MAX_INTENSITY)
        };
    },

    seeds(count, perDrop) {
        const seeds = new Float32Array(count * perDrop * 4);
        for (let i = 0; i < count; i++) {
            const s = [Math.random(), Math.random(), Math.random(), Math.random()];
            for (let k = 0; k < perDrop; k++) seeds.set(s, (i * perDrop + k) * 4);
        }
        return seeds;
    },

    // Pita butir hujan: 4 vertex per butir (kiri/kanan x kepala/ekor)
    buildRainLayer(count, box, height, width, far) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 4 * 3), 3));
        geo.setAttribute('aSeed', new THREE.BufferAttribute(this.seeds(count, 4), 4));
        const corner = new Float32Array(count * 8), index = new Uint32Array(count * 6);
        for (let i = 0; i < count; i++) {
            corner.set([-1, 0, 1, 0, -1, 1, 1, 1], i * 8);
            const v = i * 4;
            index.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], i * 6);
        }
        geo.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
        geo.setIndex(new THREE.BufferAttribute(index, 1));
        const occ = this.occSupported();
        const uniforms = {
            uTime: WEATHER_UNIFORMS.uWeatherTime, uAmount: { value: 0 }, uBox: { value: box }, uHeight: { value: height },
            uSpeedScale: { value: 1 }, uCenter: { value: new THREE.Vector3() }, uWind: { value: new THREE.Vector2(1.2, 0.6) },
            uColor: { value: new THREE.Color(0xc9d2dc) }, uOpacity: { value: 0.6 }, uWidth: { value: width },
            uExposure: { value: 1 / 30 }, uPixelScale: { value: 600 }, uFar: { value: far }
        };
        if (occ) Object.assign(uniforms, this.occUniforms());
        const mat = new THREE.ShaderMaterial({
            uniforms, vertexShader: WEATHER_RAIN_VERTEX, fragmentShader: WEATHER_RAIN_FRAGMENT,
            defines: occ ? { RAIN_OCC: 1 } : {}, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false;
        mesh.renderOrder = 6;
        mesh.userData.noWeather = true;
        return mesh;
    },

    buildCurtain(radius, height) {
        const geo = new THREE.CylinderGeometry(radius, radius, height, 40, 1, true);
        const mat = new THREE.ShaderMaterial({
            uniforms: {
                uTime: WEATHER_UNIFORMS.uWeatherTime, uAmount: { value: 0 }, uRadius: { value: radius }, uHaze: { value: 0 },
                uStreak: { value: 0 }, uColor: { value: new THREE.Color(0x8a939c) }, uCenter: { value: new THREE.Vector3() },
                uWind: { value: new THREE.Vector2() }
            },
            vertexShader: WEATHER_CURTAIN_VERTEX, fragmentShader: WEATHER_CURTAIN_FRAGMENT,
            transparent: true, depthWrite: false, fog: false, side: THREE.BackSide
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false;
        mesh.renderOrder = 5;
        mesh.userData.noWeather = true;
        return mesh;
    },

    buildGpuSplash(count) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 4 * 3), 3));
        geo.setAttribute('aSeed', new THREE.BufferAttribute(this.seeds(count, 4), 4));
        const corner = new Float32Array(count * 8), index = new Uint32Array(count * 6);
        for (let i = 0; i < count; i++) {
            corner.set([-1, 0, 1, 0, -1, 1, 1, 1], i * 8);
            const v = i * 4;
            index.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6);
        }
        geo.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
        geo.setIndex(new THREE.BufferAttribute(index, 1));
        const mat = new THREE.ShaderMaterial({
            uniforms: Object.assign({
                uTime: WEATHER_UNIFORMS.uWeatherTime, uAmount: { value: 0 }, uBox: { value: 22 }, uSize: { value: 0.2 },
                uCenter: { value: new THREE.Vector3() }, uColor: { value: new THREE.Color(0xd5dde6) }
            }, this.occUniforms()),
            vertexShader: WEATHER_GSPLASH_VERTEX, fragmentShader: WEATHER_GSPLASH_FRAGMENT,
            transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.frustumCulled = false;
        mesh.renderOrder = 6;
        mesh.userData.noWeather = true;
        return mesh;
    },

    // Butuh tekstur di vertex shader (hampir semua GPU, termasuk ponsel modern)
    occSupported() {
        return typeof renderer !== 'undefined' && renderer.capabilities && renderer.capabilities.maxVertexTextures > 0;
    },
    occUniforms() {
        return {
            uRainOcc: WEATHER_UNIFORMS.uRainOcc, uRainOccOrigin: WEATHER_UNIFORMS.uRainOccOrigin,
            uRainOccSize: WEATHER_UNIFORMS.uRainOccSize, uRainOccRange: WEATHER_UNIFORMS.uRainOccRange
        };
    },

    // Kamera ortografis dari atas merender kedalaman tanah + objek statis (atap, batu, jembatan) ke tekstur kecil
    buildOcclusion() {
        if (!this.occSupported() || this.occ) return;
        const phone = typeof PANDORA_IS_PHONE !== 'undefined' && PANDORA_IS_PHONE;
        const res = phone ? 128 : 256, size = WEATHER_OCC_SIZE;
        const rt = new THREE.WebGLRenderTarget(res, res, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthBuffer: true });
        const cam = new THREE.OrthographicCamera(-size / 2, size / 2, size / 2, -size / 2, 0.5, 160);
        cam.up.set(0, 0, -1);
        cam.layers.set(WEATHER_OCC_LAYER);
        const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
        this.occ = { rt, cam, mat, res, size, cx: 1e9, cz: 1e9, cy: 1e9, timer: 0, tagTimer: 0 };
        WEATHER_UNIFORMS.uRainOcc.value = rt.texture;
        WEATHER_UNIFORMS.uRainOccSize.value = size;
        WEATHER_UNIFORMS.uRainOccRange.value = cam.far - cam.near;
    },

    // Penghalang hujan: mesh statis buram (tanah, objek impor, batu, pohon). Bukan karakter, rumput instanced,
    // air, langit, awan, atau efek (ShaderMaterial / transparan).
    tagOccluders() {
        // Objek impor statis digambar PandoraImportBatcher sebagai InstancedMesh (aslinya disembunyikan);
        // InstancedMesh lain (rumput, bunga) bukan penghalang.
        const batch = window.PandoraImportBatcher && PandoraImportBatcher.group;
        const inBatch = (o) => { for (let p = o.parent; p; p = p.parent) if (p === batch) return true; return false; };
        // Akar karakter (anak langsung scene yang berisi SkinnedMesh): topi, senjata, tas ikut bergerak -> bukan atap
        const topOf = (o) => { while (o.parent && o.parent !== scene) o = o.parent; return o; };
        const actors = new Set();
        scene.traverse((o) => { if (o.isSkinnedMesh) actors.add(topOf(o)); });
        const _sph = new THREE.Sphere();
        scene.traverse((o) => {
            if (o.isMesh && (o.layers.mask & (1 << WEATHER_OCC_LAYER)) && actors.has(topOf(o))) o.layers.disable(WEATHER_OCC_LAYER);
        });
        scene.traverse((o) => {
            if (!o.isMesh || o.isSkinnedMesh || o.userData.noWeather) return;
            if (o.isInstancedMesh && !(batch && inBatch(o))) return;
            if (o.onBeforeRender !== THREE.Mesh.prototype.onBeforeRender) return;   // attachment karakter dll.
            if (o.layers.mask & (1 << WEATHER_OCC_LAYER)) return;
            if (actors.has(topOf(o))) return;
            if (!o.isInstancedMesh && o.geometry) {
                if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
                _sph.copy(o.geometry.boundingSphere).applyMatrix4(o.matrixWorld);
                if (_sph.radius < 0.6) return;   // benda kecil tidak meneduhi tanah
            }
            const m = Array.isArray(o.material) ? o.material[0] : o.material;
            if (!m || m.isShaderMaterial || m.transparent || m.isPointsMaterial || m.isSpriteMaterial) return;
            o.layers.enable(WEATHER_OCC_LAYER);
        });
    },

    renderOcclusion(dt) {
        const occ = this.occ;
        if (!occ || typeof renderer === 'undefined') return;
        occ.tagTimer -= dt;
        if (occ.tagTimer <= 0) { occ.tagTimer = 2; this.tagOccluders(); occ.timer = 0; }
        const c = camera.position, step = occ.size / occ.res * 4;
        const cx = Math.round(c.x / step) * step, cz = Math.round(c.z / step) * step;
        occ.timer -= dt;
        if (occ.timer > 0 && Math.hypot(cx - occ.cx, cz - occ.cz) < 4 && Math.abs(c.y - occ.cy) < 8) return;
        occ.timer = 1.2;
        occ.cx = cx; occ.cz = cz; occ.cy = c.y;
        const top = c.y + 60;
        occ.cam.position.set(cx, top, cz);
        occ.cam.lookAt(cx, top - 10, cz);
        occ.cam.updateMatrixWorld(true);
        const prevTarget = renderer.getRenderTarget(), prevOverride = scene.overrideMaterial, prevBg = scene.background;
        const prevAuto = renderer.shadowMap.autoUpdate, prevNeeds = renderer.shadowMap.needsUpdate;
        const prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
        scene.overrideMaterial = occ.mat;
        scene.background = null;
        renderer.shadowMap.autoUpdate = false;
        renderer.shadowMap.needsUpdate = false;
        renderer.setRenderTarget(occ.rt);
        renderer.setClearColor(0xffffff, 1);
        renderer.clear(true, true, false);
        if (window.PandoraImportBatcher) PandoraImportBatcher.showAll(); // atap di belakang kamera tetap meneduhi
        renderer.render(scene, occ.cam);
        renderer.setRenderTarget(prevTarget);
        renderer.setClearColor(prevClear, prevAlpha);
        scene.overrideMaterial = prevOverride;
        scene.background = prevBg;
        renderer.shadowMap.autoUpdate = prevAuto;
        renderer.shadowMap.needsUpdate = prevNeeds;
        WEATHER_UNIFORMS.uRainOccOrigin.value.set(cx, top - occ.cam.near, cz);
    },

    buildRain() {
        const b = this.particleBudget();
        this.buildOcclusion();
        const group = new THREE.Group();
        group.name = 'PandoraRain';
        group.userData.noWeather = true;
        // Lapis dekat: butir besar & panjang di sekitar bahu kamera; lapis tengah: hujan lebat sampai ~22 m
        this.rainNear = this.buildRainLayer(b.rainNear, WEATHER_RAIN_NEAR_BOX, WEATHER_RAIN_NEAR_HEIGHT, 0.0026, WEATHER_RAIN_NEAR_BOX * 0.5);
        this.rainMid = this.buildRainLayer(b.rain, WEATHER_RAIN_BOX, WEATHER_RAIN_HEIGHT, 0.0016, WEATHER_RAIN_BOX * 0.5);
        // Tirai jauh (2 lapis) = garis hujan samar + kabut kelabu yang menurunkan jarak pandang
        this.curtains = [this.buildCurtain(24, 46), this.buildCurtain(46, 60)];
        group.add(this.rainNear, this.rainMid, ...this.curtains);
        if (this.occ) {
            this.gsplash = this.buildGpuSplash(b.splash);
            group.add(this.gsplash);
        }
        group.visible = false;
        scene.add(group);
        this.rain = group;
    },

    buildSnow() {
        const count = this.particleBudget().snow;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
        geo.setAttribute('aSeed', new THREE.BufferAttribute(this.seeds(count, 1), 4));
        const mat = new THREE.ShaderMaterial({
            uniforms: {
                uTime: WEATHER_UNIFORMS.uWeatherTime, uAmount: { value: 0 }, uBox: { value: WEATHER_SNOW_BOX },
                uHeight: { value: WEATHER_SNOW_HEIGHT }, uPixelScale: { value: 600 }, uCenter: { value: new THREE.Vector3() },
                uWind: { value: new THREE.Vector2(0.6, 0.3) }, uColor: { value: new THREE.Color(0xf4f8ff) }
            },
            vertexShader: WEATHER_SNOW_VERTEX,
            fragmentShader: WEATHER_SNOW_FRAGMENT,
            transparent: true,
            depthWrite: false,
            fog: false
        });
        const points = new THREE.Points(geo, mat);
        points.frustumCulled = false;
        points.renderOrder = 6;
        points.visible = false;
        points.userData.noWeather = true;
        scene.add(points);
        this.snow = points;
    },

    buildSplash() {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(WEATHER_SPLASH_COUNT * 3), 3));
        const age = new Float32Array(WEATHER_SPLASH_COUNT).fill(1);
        geo.setAttribute('aAge', new THREE.BufferAttribute(age, 1));
        const size = new Float32Array(WEATHER_SPLASH_COUNT);
        for (let i = 0; i < size.length; i++) size[i] = 0.12 + Math.random() * 0.12;
        geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
        const mat = new THREE.ShaderMaterial({
            uniforms: { uPixelScale: { value: 600 }, uColor: { value: new THREE.Color(0xdde6ef) } },
            vertexShader: WEATHER_SPLASH_VERTEX,
            fragmentShader: WEATHER_SPLASH_FRAGMENT,
            transparent: true,
            depthWrite: false,
            fog: false
        });
        const points = new THREE.Points(geo, mat);
        points.frustumCulled = false;
        points.renderOrder = 6;
        points.visible = false;
        points.userData.noWeather = true;
        scene.add(points);
        this.splash = points;
        this.splashLife = new Float32Array(WEATHER_SPLASH_COUNT).fill(WEATHER_SPLASH_LIFE);
    },

    ensureBuilt() {
        if (!this.rain) this.buildRain();
        if (!this.snow) this.buildSnow();
        if (!this.splash) this.buildSplash();
    },

    // type: 'clear' | 'rain' | 'snow'. instant: akumulasi langsung (stage dimuat)
    set(type, intensity, instant) {
        if (!['clear', 'rain', 'snow'].includes(type)) type = 'clear';
        this.type = type;
        if (typeof intensity === 'number' && isFinite(intensity)) this.intensity = Math.max(0.05, Math.min(WEATHER_MAX_INTENSITY, intensity));
        if (type !== 'clear') this.ensureBuilt();
        if (instant) {
            const t = this.targets();
            this.precip = t.precip; this.overcast = t.overcast; this.wet = t.wet; this.puddle = t.puddle; this.snowCover = t.snow;
            this.applyUniforms();
        }
        // Pasang efek salju/basah sekarang juga: saat stage dimuat loop update belum berjalan, dan
        // prepareStage perlu mengompilasi shader yang sudah final
        if (type !== 'clear') this.patchScene();
        this.patchTimer = 2;
        const select = document.getElementById('select-weather');
        if (select && select.value !== type) select.value = type;
        const slider = document.getElementById('slider-weather-intensity');
        if (slider && Math.abs(parseFloat(slider.value) - this.intensity) > 0.001) slider.value = this.intensity;
    },

    targets() {
        const i = this.intensity;
        const storm = Math.max(0, i - 1);   // Bagian di atas "deras"
        const rain = this.type === 'rain', snow = this.type === 'snow';
        return {
            precip: rain || snow ? i : 0,
            overcast: rain ? Math.min(1, 0.45 + Math.min(1, i) * 0.5 + storm * 0.35) : (snow ? Math.min(1, 0.25 + Math.min(1, i) * 0.35 + storm * 0.4) : 0),
            wet: rain ? 1 : 0,
            puddle: rain ? Math.min(1, 0.35 + i * 0.75) : 0,
            snow: snow ? Math.min(1, 0.25 + i * 0.85) : 0
        };
    },

    approach(current, target, rates, dt) {
        const rate = target > current ? rates[0] : rates[1];
        return current + Math.sign(target - current) * Math.min(Math.abs(target - current), rate * dt);
    },

    applyUniforms() {
        WEATHER_UNIFORMS.uSnowCover.value = this.snowCover;
        WEATHER_UNIFORMS.uWetness.value = this.wet * (1 - this.snowCover);
        WEATHER_UNIFORMS.uPuddles.value = this.puddle * (1 - this.snowCover);
        WEATHER_UNIFORMS.uRainAmount.value = this.type === 'rain' ? this.precip : 0;
    },

    // ---------- Langit & cahaya mendung ----------
    // Lampu/langit bisa diubah sistem lain (preset langit, sudut matahari). Nilai yang berbeda dari yang
    // terakhir kita pasang berarti nilai dasar baru, jadi faktor mendung tidak pernah menumpuk.
    applyOvercast() {
        const k = this.overcast;
        const snowy = this.type === 'snow';
        if (typeof sunLight !== 'undefined' && sunLight) {
            if (this.lastSun === null || Math.abs(sunLight.intensity - this.lastSun) > 1e-6) this.baseSun = sunLight.intensity;
            sunLight.intensity = this.baseSun * (1 - k * (snowy ? 0.45 : 0.8));
            this.lastSun = sunLight.intensity;
        }
        if (typeof hemiLight !== 'undefined' && hemiLight) {
            if (this.lastHemi === null || Math.abs(hemiLight.intensity - this.lastHemi) > 1e-6) this.baseHemi = hemiLight.intensity;
            hemiLight.intensity = this.baseHemi * (snowy ? 1 + k * 0.15 : 1 - k * 0.22);   // Salju: terang merata; hujan: suram
            this.lastHemi = hemiLight.intensity;
        }
        if (typeof skyMat === 'undefined' || !skyMat) return;
        const u = skyMat.uniforms;
        // Awan di shader langit menutup langit dan menjadi kelabu tebal saat hujan/salju
        if (u.uCloudOvercast) u.uCloudOvercast.value = Math.min(1, k * (snowy ? 0.85 : 1.0));
        // Langit & awan menuju abu-abu mendung. Hujan lebat: langit kelabu gelap, awan tebal kelabu
        const targets = snowy ? [
            [u.uTopColor, 0x9aabbd], [u.uMidColor, 0xbcc6d1], [u.uBottomColor, 0xdce2e9]
        ] : [
            [u.uTopColor, 0x353c45], [u.uMidColor, 0x525a64], [u.uBottomColor, 0x737c86]
        ];
        if (typeof volumetricCloudMat !== 'undefined' && volumetricCloudMat) {
            const cu = volumetricCloudMat.uniforms;
            targets.push([cu.uBaseColor, snowy ? 0xdfe5ec : 0x6f7882], [cu.uShadowColor, snowy ? 0x8e9cad : 0x363d45]);
        }
        if (!this.overcastSlots) this.overcastSlots = new Map();
        targets.forEach(([uniform, greyHex]) => {
            let slot = this.overcastSlots.get(uniform);
            if (!slot) {
                slot = { base: uniform.value.clone(), applied: uniform.value.clone(), grey: new THREE.Color() };
                this.overcastSlots.set(uniform, slot);
            }
            if (!uniform.value.equals(slot.applied)) slot.base.copy(uniform.value);   // Preset langit baru
            slot.grey.setHex(greyHex);
            uniform.value.copy(slot.base).lerp(slot.grey, Math.min(1, k * 1.05));
            slot.applied.copy(uniform.value);
        });
        if (u.uSunIntensity) {
            if (this.sunDiscBase === undefined || Math.abs(u.uSunIntensity.value - this.sunDiscApplied) > 1e-6) this.sunDiscBase = u.uSunIntensity.value;
            u.uSunIntensity.value = this.sunDiscBase * (1 - k);
            this.sunDiscApplied = u.uSunIntensity.value;
        }
    },

    // ---------- Suara hujan (derau tersaring, tanpa file audio) ----------
    stopAudio(fade = 0.1) {
        if (this.audio && this.audio.gain && this.audio.ctx) {
            this.audio.gain.gain.setTargetAtTime(0, this.audio.ctx.currentTime, Math.max(0.02, fade * 0.4));
        }
    },

    updateAudio() {
        const inMenu = !!(window.PandoraGamePaused || window.PandoraRenderHold ||
            (window.PandoraLobby && PandoraLobby.isOpen && PandoraLobby.isOpen()) ||
            document.getElementById('game-title-screen'));
        const playing = !inMenu && ((typeof isPlayMode !== 'undefined' && isPlayMode) || !!window.PANDORA_RUNTIME);
        const level = playing && this.type === 'rain' ? this.precip : 0;
        const fx = typeof foxSoundFX !== 'undefined' ? foxSoundFX : null;
        if (!fx || !fx.ctx) return;
        if (!this.audio && level > 0.01) {
            const ctx = fx.ctx;
            const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
            const data = buffer.getChannelData(0);
            let brown = 0;
            for (let i = 0; i < data.length; i++) {
                const white = Math.random() * 2 - 1;
                brown = (brown + 0.02 * white) / 1.02;
                data[i] = white * 0.55 + brown * 3.2;   // Desis butir + gemuruh rendah
            }
            const src = ctx.createBufferSource();
            src.buffer = buffer;
            src.loop = true;
            const high = ctx.createBiquadFilter(); high.type = 'highpass'; high.frequency.value = 280;
            const low = ctx.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 5200;
            const gain = ctx.createGain(); gain.gain.value = 0;
            src.connect(high); high.connect(low); low.connect(gain); gain.connect(ctx.destination);
            src.start();
            this.audio = { gain, ctx };
        }
        if (this.audio) this.audio.gain.gain.setTargetAtTime(Math.min(1.4, level) * 0.16, this.audio.ctx.currentTime, 0.4);
    },

    // ---------- Genangan: riak & percikan dari langkah karakter ----------
    addPuddleRipple(x, z, strength) {
        const slot = WEATHER_UNIFORMS.uPuddleRipples.value[this.rippleCursor];
        slot.set(x, z, this.time, strength);
        this.rippleCursor = (this.rippleCursor + 1) % WEATHER_UNIFORMS.uPuddleRipples.value.length;
    },

    spawnSplash(x, y, z, size) {
        if (!this.splash) return;
        const i = this.splashCursor;
        this.splashCursor = (this.splashCursor + 1) % WEATHER_SPLASH_COUNT;
        this.splash.geometry.attributes.position.setXYZ(i, x, y, z);
        this.splash.geometry.attributes.aAge.array[i] = 0;
        this.splash.geometry.attributes.aSize.array[i] = size;
        this.splash.geometry.attributes.aSize.needsUpdate = true;
        this.splashLife[i] = WEATHER_SPLASH_LIFE * (0.8 + Math.random() * 0.6);
        this.splashActive = true;
    },

    // Pemain, musuh, dan bunshin yang berjalan di genangan memancarkan riak tiap langkah, dan
    // memercikkan air di kaki (lebih banyak saat berlari)
    updateWalkers(dt) {
        if (WEATHER_UNIFORMS.uPuddles.value <= 0.02 || typeof getPuddleAmountAt !== 'function') return;
        const roots = [];
        if (typeof isPlayMode !== 'undefined' && isPlayMode && typeof wolfCharacter !== 'undefined' && wolfCharacter && wolfCharacter.root) roots.push(wolfCharacter.root);
        if (typeof FoxAIManager !== 'undefined' && FoxAIManager.agents) {
            FoxAIManager.agents.forEach(a => { if (a && a.root && a.root.visible && !a.isDead) roots.push(a.root); });
        }
        if (window.PandoraUltimate && PandoraUltimate.bunshins) {
            PandoraUltimate.bunshins.forEach(b => { if (b && b.root && b.root.visible) roots.push(b.root); });
        }
        roots.forEach((root) => {
            const x = root.position.x, z = root.position.z;
            let w = this.walkers.get(root);
            if (!w) { w = { x, z, travel: 0 }; this.walkers.set(root, w); return; }
            const moved = Math.hypot(x - w.x, z - w.z);
            w.x = x; w.z = z;
            if (moved > 3) return;                 // Teleport / pindah stage
            const ground = typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(x, z) : 0;
            if (root.position.y > ground + 0.35) return;   // Sedang melompat
            const speed = dt > 0 ? moved / dt : 0;
            w.travel += moved;
            const stride = speed > 3.5 ? 0.75 : 0.5;
            if (w.travel < stride) return;
            w.travel = 0;
            const puddle = getPuddleAmountAt(x, z);
            if (puddle < 0.15) return;
            const strength = Math.min(1, 0.35 + speed / 6) * puddle;
            this.addPuddleRipple(x, z, strength);
            const drops = speed > 3.5 ? 5 : 2;
            for (let k = 0; k < drops; k++) {
                const a = Math.random() * Math.PI * 2, r = 0.1 + Math.random() * 0.35;
                this.spawnSplash(x + Math.cos(a) * r, ground + 0.04, z + Math.sin(a) * r, 0.22 + Math.random() * 0.2 + speed * 0.02);
            }
        });
    },

    // ---------- Percikan ----------
    updateSplashes(dt) {
        const amount = this.type === 'rain' ? this.precip : 0;
        const pos = this.splash.geometry.attributes.position;
        const age = this.splash.geometry.attributes.aAge;
        let anyAlive = false;
        for (let i = 0; i < WEATHER_SPLASH_COUNT; i++) {
            if (age.array[i] < 1) {
                age.array[i] = Math.min(1, age.array[i] + dt / this.splashLife[i]);
                anyAlive = true;
            }
        }
        age.needsUpdate = true;
        // Tetap tampil setelah hujan berhenti selama masih ada percikan langkah
        this.splash.visible = amount > 0.01 || anyAlive;
        if (amount <= 0.01 || this.gsplash) return;
        // Percikan muncul di depan kamera, di tanah (bukan di atas air: air punya riak sendiri)
        this.splashTimer += dt * amount * 320;   // Badai (amount > 1) otomatis lebih banyak percikan
        const fwd = new THREE.Vector3();
        camera.getWorldDirection(fwd);
        fwd.y = 0;
        if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
        fwd.normalize();
        while (this.splashTimer >= 1) {
            this.splashTimer -= 1;
            const i = this.splashCursor;
            this.splashCursor = (this.splashCursor + 1) % WEATHER_SPLASH_COUNT;
            const r = 1.5 + Math.random() * 13;
            const a = (Math.random() - 0.5) * 2.2;
            const x = camera.position.x + (fwd.x * Math.cos(a) - fwd.z * Math.sin(a)) * r;
            const z = camera.position.z + (fwd.z * Math.cos(a) + fwd.x * Math.sin(a)) * r;
            if (typeof isWaterAtWorld === 'function' && isWaterAtWorld(x, z)) continue;
            const y = typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(x, z) : 0;
            pos.setXYZ(i, x, y + 0.03, z);
            this.splash.geometry.attributes.aSize.array[i] = 0.12 + Math.random() * 0.12;
            this.splash.geometry.attributes.aSize.needsUpdate = true;
            age.array[i] = 0;
            this.splashLife[i] = WEATHER_SPLASH_LIFE * (0.7 + Math.random() * 0.6);
        }
        pos.needsUpdate = true;
        age.needsUpdate = true;
    },

    // ---------- Salju & basah di material objek / karakter ----------
    // Material bawaan three.js disisipi kode kecil: salju di permukaan yang menghadap atas (normal dunia,
    // ikut tulang karakter), basah = lebih gelap dan lebih licin. Dipasang sekali per material.
    patchMaterial(mat) {
        if (!mat || mat.userData.weatherPatched || mat.userData.noWeather) return false;
        if (!(mat.isMeshStandardMaterial || mat.isMeshPhongMaterial || mat.isMeshLambertMaterial || mat.isMeshToonMaterial)) return false;
        if (typeof groundMat !== 'undefined' && mat === groundMat) return false;
        // userData bisa diganti kode lain setelah dipasang; penanda di fungsinya mencegah pembungkusan ganda
        if (mat.onBeforeCompile && mat.onBeforeCompile.__pandoraWeather) {
            mat.userData.weatherPatched = true;
            return false;
        }
        mat.userData.weatherPatched = true;
        const prevCompile = mat.onBeforeCompile;
        const prevKey = mat.customProgramCacheKey;
        mat.onBeforeCompile = function (shader, renderer) {
            if (prevCompile) prevCompile.call(this, shader, renderer);
            shader.uniforms.uSnowCover = WEATHER_UNIFORMS.uSnowCover;
            shader.uniforms.uWetness = WEATHER_UNIFORMS.uWetness;
            // Shader sudah berisi kode cuaca (material salinan yang ikut membawa pembungkus lama)
            if (shader.fragmentShader.includes('varying vec3 vWeatherNormal;')) return;
            // Salju dikunci ke TUBUH, bukan ke dunia:
            // - normal dari pose istirahat (sebelum animasi tulang) yang hanya diputar oleh objeknya, jadi
            //   batas salju tidak bergeser saat lengan/badan berayun;
            // - pola bintik dari posisi pose istirahat dalam meter (ruang objek), jadi pola ikut bergerak
            //   bersama tubuh dan nilainya kecil (presisi GPU ponsel tetap cukup, tanpa pola belah ketupat).
            let vs = shader.vertexShader.replace('#include <common>',
                '#include <common>\nvarying vec3 vWeatherNormal;\nvarying vec3 vWeatherLocal;\nvarying float vWeatherH;');
            const restBlock = `
                vWeatherH = 1.0;
                #ifdef USE_INSTANCING
                    vWeatherNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
                #else
                    vWeatherNormal = normalize(mat3(modelMatrix) * objectNormal);
                #endif
                vec3 wScale = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
                vWeatherLocal = position * wScale;
                #ifdef USE_INSTANCING
                    vWeatherLocal += instanceMatrix[3].xyz * wScale;
                #endif`;
            if (vs.includes('#include <beginnormal_vertex>')) {
                vs = vs.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>' + restBlock);
            } else {
                // Material yang mengganti potongan normal sendiri: pakai normal akhir dalam ruang dunia
                vs = vs.replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
                    vWeatherNormal = normalize((vec4(transformedNormal, 0.0) * viewMatrix).xyz);
                    vWeatherLocal = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
                    vWeatherH = 1.0;`);
            }
            // Karakter (mesh berkulit): tinggi titik di atas titik asal mesh (di game = telapak kaki, lihat
            // PandoraFootGrounding), dalam satuan model. Salju di sepatu & betis dihilangkan: sepatu yang
            // memutih menyatu dengan tanah bersalju membuat kaki tampak tenggelam.
            vs = vs.replace('#include <skinning_vertex>', `#include <skinning_vertex>
                #ifdef USE_SKINNING
                    vWeatherH = ((modelMatrix * vec4(transformed, 1.0)).y - modelMatrix[3].y) / max(length(modelMatrix[1].xyz), 1e-4);
                #endif`);
            shader.vertexShader = vs;
            shader.fragmentShader = shader.fragmentShader
                .replace('#include <common>', `#include <common>
                    uniform float uSnowCover;
                    uniform float uWetness;
                    varying vec3 vWeatherNormal;
                    varying vec3 vWeatherLocal;
                    varying float vWeatherH;
                    float wHash(vec3 p) {
                        p = fract(p * 0.3183099 + 0.1);
                        p *= 17.0;
                        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
                    }
                    // Value noise 3D halus (interpolasi smoothstep), tanpa tepi sel yang tajam
                    float wNoise(vec3 x) {
                        vec3 i = floor(x);
                        vec3 f = fract(x);
                        f = f * f * (3.0 - 2.0 * f);
                        return mix(mix(mix(wHash(i), wHash(i + vec3(1.0, 0.0, 0.0)), f.x),
                                       mix(wHash(i + vec3(0.0, 1.0, 0.0)), wHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
                                   mix(mix(wHash(i + vec3(0.0, 0.0, 1.0)), wHash(i + vec3(1.0, 0.0, 1.0)), f.x),
                                       mix(wHash(i + vec3(0.0, 1.0, 1.0)), wHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
                    }`)
                .replace('#include <color_fragment>', `#include <color_fragment>
                    float wSnow = 0.0;
                    if (uSnowCover > 0.001) {
                        // Gumpalan ~20 cm + butiran ~6 cm; tepi lembut seperti salju yang menempel
                        float wN = wNoise(vWeatherLocal * 5.0) * 0.65 + wNoise(vWeatherLocal * 17.0) * 0.35;
                        float wUp = normalize(vWeatherNormal).y + (wN - 0.5) * 0.55;
                        float wLo = 0.6 - uSnowCover * 0.4;
                        wSnow = uSnowCover * smoothstep(wLo, wLo + 0.28, wUp);
                        wSnow *= smoothstep(0.1, 0.2, vWeatherH); // tanpa salju di sepatu & betis karakter
                    }
                    diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - uWetness * 0.28), vec3(0.93, 0.95, 1.0), wSnow);`);
            if (shader.fragmentShader.includes('#include <roughnessmap_fragment>')) {
                shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
                    roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.7, uWetness * (1.0 - wSnow));`);
            }
        };
        mat.onBeforeCompile.__pandoraWeather = true;
        mat.customProgramCacheKey = function () {
            const base = prevKey ? prevKey.call(this) : '';
            return base.includes('|weather4') ? base : base + '|weather4';
        };
        mat.needsUpdate = true;
        return true;
    },

    // Material baru (musuh yang dispawn, bunshin, objek impor) dipasang berkala selama cuaca aktif
    patchScene() {
        scene.traverse((obj) => {
            if (!obj.isMesh || obj.userData.noWeather || obj.isPoints || obj.isLine) return;
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach(mat => this.patchMaterial(mat));
        });
    },

    update(delta) {
        const dt = Math.min(0.1, Math.max(0, delta || 0));
        this.time += dt;
        WEATHER_UNIFORMS.uWeatherTime.value = this.time;
        const t = this.targets();
        this.precip = this.approach(this.precip, t.precip, WEATHER_RATES.precip, dt);
        this.overcast = this.approach(this.overcast, t.overcast, WEATHER_RATES.overcast, dt);
        this.wet = this.approach(this.wet, t.wet, WEATHER_RATES.wet, dt);
        this.puddle = this.approach(this.puddle, t.puddle, WEATHER_RATES.puddle, dt);
        this.snowCover = this.approach(this.snowCover, t.snow, WEATHER_RATES.snow, dt);
        this.applyUniforms();

        // Mendung juga diterapkan sekali lagi saat kembali 0, supaya langit & cahaya pulih persis
        if (this.overcast > 0 || this.overcastApplied > 0) {
            this.applyOvercast();
            this.overcastApplied = this.overcast;
        }
        const active = this.type !== 'clear' || this.precip > 0 || this.wet > 0 || this.snowCover > 0;
        if (!active) {
            if (this.rain) this.rain.visible = false;
            if (this.snow) this.snow.visible = false;
            if (this.splash) this.splash.visible = false;
            this.updateAudio();
            return;
        }
        this.ensureBuilt();

        this.patchTimer -= dt;
        if (this.patchTimer <= 0) {
            this.patchTimer = 2;
            this.patchScene();
        }

        const center = camera.position;
        const pixelScale = renderer.domElement.height * 0.5 / Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5);
        const windSlider = document.getElementById('slider-wind-speed');
        const wind = windSlider ? parseFloat(windSlider.value) || 1 : 1;

        // Di atas "deras": butir lebih cepat & panjang, angin kencang berembus (gust), lebih pekat
        const storm = Math.max(0, this.precip - 1) / (WEATHER_MAX_INTENSITY - 1);
        const gust = 1 + storm * (1.6 + Math.sin(this.time * 0.7) * 0.6 + Math.sin(this.time * 2.3) * 0.25);
        const rainAmount = this.type === 'rain' ? this.precip : 0;
        this.rain.visible = rainAmount > 0.01;
        if (this.rain.visible) {
            this.renderOcclusion(dt);
            const amt = rainAmount / WEATHER_MAX_INTENSITY;
            const windV = new THREE.Vector2(1.6 * wind * gust, 0.8 * wind * gust);
            // Warna butir = cahaya langit di cakrawala (butir membiaskan langit), sedikit lebih terang dari latar
            const sky = (typeof skyMat !== 'undefined' && skyMat && skyMat.uniforms.uBottomColor) ? skyMat.uniforms.uBottomColor.value : null;
            const hemi = (typeof hemiLight !== 'undefined' && hemiLight) ? hemiLight.intensity : 1;
            const tint = this._rainTint || (this._rainTint = new THREE.Color());
            tint.setRGB(0.78, 0.82, 0.88);
            if (sky) tint.lerp(sky, 0.5);
            tint.multiplyScalar(Math.min(1.25, 0.55 + hemi * 0.45));
            [this.rainNear, this.rainMid].forEach((layer, i) => {
                const u = layer.material.uniforms;
                u.uAmount.value = amt;
                u.uCenter.value.copy(center);
                u.uWind.value.copy(windV);
                u.uSpeedScale.value = 1 + storm * 0.35;
                u.uPixelScale.value = pixelScale;
                u.uColor.value.copy(tint);
                u.uOpacity.value = (i === 0 ? 0.5 : 0.62) + storm * 0.2;
                // Eksposur kamera ~1/30 s: garis lebih panjang saat badai (angin kencang)
                u.uExposure.value = (i === 0 ? 1 / 34 : 1 / 26) * (1 + storm * 0.3);
            });
            // Tirai: kabut kelabu naik dengan intensitas -> jarak pandang turun, lapis jauh lebih pekat
            const haze = this._hazeColor || (this._hazeColor = new THREE.Color());
            haze.setRGB(0.42, 0.46, 0.5);
            if (sky) haze.lerp(sky, 0.6);
            haze.multiplyScalar(Math.min(1.1, 0.5 + hemi * 0.4));
            this.curtains.forEach((c, i) => {
                const u = c.material.uniforms;
                u.uAmount.value = Math.min(1, rainAmount);
                u.uHaze.value = Math.min(0.55, (i === 0 ? 0.07 : 0.2) * rainAmount * (1 + storm));
                u.uStreak.value = (i === 0 ? 0.16 : 0.1) * Math.min(1.3, rainAmount);
                u.uColor.value.copy(haze);
                u.uCenter.value.copy(center);
                u.uWind.value.copy(windV);
                c.position.set(center.x, center.y + 4, center.z);
            });
            if (this.gsplash) {
                const u = this.gsplash.material.uniforms;
                u.uAmount.value = amt;
                u.uCenter.value.copy(center);
                u.uColor.value.copy(tint);
            }
        } else if (this.occ && WEATHER_UNIFORMS.uWetness.value > 0.02) {
            // Hujan reda tapi tanah masih basah: area teduh (kering) tetap mengikuti kamera
            this.renderOcclusion(dt);
        }
        const snowAmount = this.type === 'snow' ? this.precip : 0;
        this.snow.visible = snowAmount > 0.01;
        if (this.snow.visible) {
            const u = this.snow.material.uniforms;
            u.uAmount.value = snowAmount / WEATHER_MAX_INTENSITY;
            u.uCenter.value.copy(center);
            u.uPixelScale.value = pixelScale;
            u.uWind.value.set(1.0 * wind * gust * (1 + storm * 2.5), 0.5 * wind * gust * (1 + storm * 2.5));
        }
        this.splash.material.uniforms.uPixelScale.value = pixelScale;
        this.updateWalkers(dt);
        this.updateSplashes(dt);
        this.updateAudio();
    },

    serialize() {
        return { type: this.type, intensity: Math.round(this.intensity * 100) / 100 };
    }
};
window.PandoraWeather = PandoraWeather;

// ---------- Panel Studio (elemen hanya ada di Studio) ----------
(function bindWeatherControls() {
    const select = document.getElementById('select-weather');
    const slider = document.getElementById('slider-weather-intensity');
    const label = document.getElementById('val-weather-intensity');
    if (!select) return;
    if (slider) slider.max = String(WEATHER_MAX_INTENSITY);
    const refresh = () => {
        if (slider) slider.disabled = select.value === 'clear';
        if (label && slider) {
            const v = parseFloat(slider.value);
            const level = WEATHER_LEVELS.find(l => v <= l.upTo);
            label.textContent = select.value === 'clear' ? Math.round(v * 100) + '%' : (select.value === 'snow' ? level.snow : level.rain);
            label.title = `Intensitas ${Math.round(v * 100)}%`;
        }
    };
    select.addEventListener('change', () => {
        PandoraWeather.set(select.value, slider ? parseFloat(slider.value) : undefined);
        refresh();
    });
    if (slider) slider.addEventListener('input', () => {
        PandoraWeather.set(select.value, parseFloat(slider.value));
        refresh();
    });
    refresh();
    window.refreshWeatherControls = refresh;
})();
