/* Water Manager - Genshin Impact Serene Glassy Water v2 (Brushable & Interactive) */
// ==========================================
// 4B. GENSHIN SERENE GLASSY WATER MANAGER
// ==========================================

let waterGroundSize = (typeof groundSize !== 'undefined') ? groundSize : 80;
window.waterGroundSize = waterGroundSize;
const waterMaskResolution = 1024; // Resolusi tinggi agar tepian air sangat halus

// Canvas untuk dynamic brush mask
const waterCanvas = document.createElement('canvas');
waterCanvas.width = waterMaskResolution;
waterCanvas.height = waterMaskResolution;
const waterCtx = waterCanvas.getContext('2d');

// Inisialisasi canvas transparan
waterCtx.clearRect(0, 0, waterMaskResolution, waterMaskResolution);

const waterMaskTexture = new THREE.CanvasTexture(waterCanvas);
waterMaskTexture.wrapS = THREE.ClampToEdgeWrapping;
waterMaskTexture.wrapT = THREE.ClampToEdgeWrapping;
waterMaskTexture.minFilter = THREE.LinearFilter;
waterMaskTexture.magFilter = THREE.LinearFilter;
waterMaskTexture.generateMipmaps = false;
// PENTING: flipY = false agar sumbu Z dunia berpadanan 1:1 dengan sumbu Y canvas tanpa terbalik!
waterMaskTexture.flipY = false;

if (typeof groundMat !== 'undefined' && groundMat && groundMat.userData && groundMat.userData.shader && groundMat.userData.shader.uniforms) {
    if (groundMat.userData.shader.uniforms.uGroundWaterMask) {
        groundMat.userData.shader.uniforms.uGroundWaterMask.value = waterMaskTexture;
    }
}

// ============================================================
// DATA TEXTURE TINGGI TANAH (Auto-deteksi air menyentuh sculpt tanah / landscape)
// ============================================================
const terrainGridStride = (typeof groundSegments !== 'undefined' ? groundSegments : 100) + 1;
let terrainHeightData = new Float32Array(terrainGridStride * terrainGridStride);
const terrainHeightTexture = new THREE.DataTexture(
    terrainHeightData,
    terrainGridStride,
    terrainGridStride,
    THREE.RedFormat,
    THREE.FloatType
);
// Tanpa ekstensi ini (iPhone dan banyak ponsel) tekstur float berfilter linear terbaca hitam
const terrainFloatFilter = renderer.getContext().getExtension('OES_texture_float_linear') ? THREE.LinearFilter : THREE.NearestFilter;
terrainHeightTexture.minFilter = terrainFloatFilter;
terrainHeightTexture.magFilter = terrainFloatFilter;
terrainHeightTexture.wrapS = THREE.ClampToEdgeWrapping;
terrainHeightTexture.wrapT = THREE.ClampToEdgeWrapping;
terrainHeightTexture.generateMipmaps = false;
terrainHeightTexture.flipY = false;
terrainHeightTexture.needsUpdate = true;

function syncTerrainHeightToWater() {
    if (typeof groundGeo === 'undefined' || !groundGeo || !groundGeo.attributes.position) return;
    const posAttr = groundGeo.attributes.position;
    const count = Math.min(posAttr.count, terrainHeightData.length);
    for (let i = 0; i < count; i++) {
        terrainHeightData[i] = posAttr.getY(i);
    }
    terrainHeightTexture.needsUpdate = true;
    if (typeof syncIslandCliffSkirt === 'function') {
        syncIslandCliffSkirt();
    }
}
window.syncTerrainHeightToWater = syncTerrainHeightToWater;

// Resolusi terrain berubah (map besar): tekstur tinggi tanah untuk shader air ikut diganti ukurannya
function resizeTerrainHeightTexture(stride) {
    if (terrainHeightTexture.image && terrainHeightTexture.image.width === stride) return;
    terrainHeightData = new Float32Array(stride * stride);
    terrainHeightTexture.dispose();
    terrainHeightTexture.image = { data: terrainHeightData, width: stride, height: stride };
    terrainHeightTexture.needsUpdate = true;
}
window.resizeTerrainHeightTexture = resizeTerrainHeightTexture;
setTimeout(syncTerrainHeightToWater, 100);

// ============================================================
// REALTIME SCENE DEPTH PASS UNTUK PERPOTONGAN FISIKA AIR 100% PRESISI
// Mengikuti bentuk 3D polygon mesh asli (Batu, Pohon, Rumput, Sculpt)
// ============================================================
let waterDepthTarget = null;
const _drawingBufferSize = new THREE.Vector2();

function getWaterDepthTarget(width, height) {
    if (!waterDepthTarget || waterDepthTarget.width !== width || waterDepthTarget.height !== height) {
        if (waterDepthTarget) waterDepthTarget.dispose();
        const depthTexture = new THREE.DepthTexture();
        // 24-bit: 16-bit terlalu kasar di kejauhan (tepi danau seberang jadi berundak/bersisik)
        depthTexture.type = THREE.UnsignedIntType;
        waterDepthTarget = new THREE.WebGLRenderTarget(width, height, {
            depthTexture: depthTexture,
            depthBuffer: true,
            minFilter: THREE.NearestFilter,
            magFilter: THREE.NearestFilter,
            generateMipmaps: false
        });
    }
    return waterDepthTarget;
}

// Pass kedalaman dibuat murah: setengah resolusi, tiap beberapa frame, tanpa objek
// transparan, tanpa bayangan, dan dengan material polos tanpa perhitungan warna.
const waterDepthMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
let waterDepthFrame = 0;

// Depth hanya benar untuk posisi kamera saat ia dibuat. Preset rendah membuatnya jarang (tiap 12-24 frame);
// kalau kamera sudah bergeser, garis pantai dari depth lama meleset dan tepi air tampak bergerigi.
// Jadi: depth dipakai penuh hanya bila kamera masih sama; saat kamera bergerak (preset murah) shader
// memudar ke kedalaman dari tinggi tanah yang selalu halus, lalu depth dibuat lagi begitu kamera diam.
const _depthCamCaptured = new THREE.Matrix4();
const _depthProjCaptured = new THREE.Matrix4();
const _depthCamPrev = new THREE.Matrix4();
let waterDepthStill = 0;
let waterDepthMix = 0;
let waterDepthMixAt = 0;
function sameCameraMatrix(a, b) {
    const x = a.elements, y = b.elements;
    for (let i = 0; i < 16; i++) if (Math.abs(x[i] - y[i]) > 1e-4) return false;
    return true;
}
function updateWaterDepthMix(fresh) {
    const now = performance.now();
    const dt = Math.min(0.1, waterDepthMixAt ? (now - waterDepthMixAt) / 1000 : 0.016);
    waterDepthMixAt = now;
    // memudar keluar cepat (depth lama langsung salah), masuk lebih pelan supaya buih kontak batu tidak meletup
    waterDepthMix += ((fresh ? 1 : 0) - waterDepthMix) * Math.min(1, dt * (fresh ? 7 : 25));
    if (waterMat && waterMat.uniforms && waterMat.uniforms.uDepthMix) waterMat.uniforms.uDepthMix.value = waterDepthMix;
}

function renderWaterDepthPass(renderer, scene, camera) {
    const isWaterActive = (waterMesh && waterMesh.visible && hasAnyWaterDrawn);
    const isOuterActive = (outerOceanMesh && outerOceanMesh.visible && isOuterOceanEnabled);
    if (!isWaterActive && !isOuterActive) return;

    renderer.getDrawingBufferSize(_drawingBufferSize);
    const width = Math.floor(_drawingBufferSize.x);
    const height = Math.floor(_drawingBufferSize.y);
    if (width <= 0 || height <= 0) return;

    if (waterMat && waterMat.uniforms && waterMat.uniforms.uResolution) {
        waterMat.uniforms.uResolution.value.set(width, height);
    }
    waterDepthFrame++;
    camera.updateMatrixWorld();
    const stillNow = sameCameraMatrix(camera.matrixWorld, _depthCamPrev);
    _depthCamPrev.copy(camera.matrixWorld);
    waterDepthStill = stillNow ? waterDepthStill + 1 : 0;
    const every = PandoraSettings.preset().waterDepthEvery;
    // ponsel & preset rendah: jangan membuat depth tiap frame saat kamera bergerak (mahal); desktop/ultra boleh
    const cheap = every > 4 || (typeof PANDORA_IS_PHONE !== 'undefined' && PANDORA_IS_PHONE && every > 2);
    const fresh = !!waterDepthTarget && sameCameraMatrix(camera.matrixWorld, _depthCamCaptured)
        && sameCameraMatrix(camera.projectionMatrix, _depthProjCaptured);
    let render;
    if (!waterDepthTarget) render = true;
    else if (!fresh) render = !cheap || waterDepthStill >= 2;   // murah: tunggu kamera berhenti sebentar
    else render = waterDepthFrame % every === 0;               // objek bergerak (ikan, pemain) tetap diperbarui
    if (!render) { updateWaterDepthMix(fresh); return; }

    const target = getWaterDepthTarget(Math.max(1, width >> 1), Math.max(1, height >> 1));

    const hidden = [waterMesh, waterAbsorbMesh, outerOceanMesh, islandCliffMesh,
        (typeof cloudGroup !== 'undefined') ? cloudGroup : null,
        (typeof instancedGrassMesh !== 'undefined') ? instancedGrassMesh : null,
        (typeof grassChunksGroup !== 'undefined') ? grassChunksGroup : null,
        // Daun jauh dari permukaan air, dan tanpa alpha test bentuknya hanya kotak
        (typeof treeLeafGroup !== 'undefined') ? treeLeafGroup : null,
        (typeof fallingLeavesMesh !== 'undefined') ? fallingLeavesMesh : null,
        // Teratai & lemna mengapung di permukaan: tanpa ini tepi tiap daun dianggap garis pantai (buih)
        window.PandoraWaterPlants ? PandoraWaterPlants.group : null,
        window.PandoraBirds ? PandoraBirds.group : null
    ].filter(Boolean);
    const wasVisible = hidden.map(obj => obj.visible);
    hidden.forEach(obj => { obj.visible = false; });

    const prevOverride = scene.overrideMaterial;
    const prevShadowUpdate = renderer.shadowMap.needsUpdate;
    scene.overrideMaterial = waterDepthMaterial;
    renderer.shadowMap.needsUpdate = false;

    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(prevTarget);
    _depthCamCaptured.copy(camera.matrixWorld);
    _depthProjCaptured.copy(camera.projectionMatrix);
    updateWaterDepthMix(true);

    scene.overrideMaterial = prevOverride;
    renderer.shadowMap.needsUpdate = prevShadowUpdate;
    hidden.forEach((obj, i) => { obj.visible = wasVisible[i]; });

    if (waterMat && waterMat.uniforms) {
        if (waterMat.uniforms.uSceneDepth) waterMat.uniforms.uSceneDepth.value = target.depthTexture;
        
        if (waterMat.uniforms.uCameraNear) waterMat.uniforms.uCameraNear.value = camera.near;
        if (waterMat.uniforms.uCameraFar)  waterMat.uniforms.uCameraFar.value = camera.far;
    }
}
window.renderWaterDepthPass = renderWaterDepthPass;

// Geometry bidang air horizontal datar (flat surface) dengan performa optimal 60 FPS
const waterSegments = 100;
let waterGeo = new THREE.PlaneGeometry(waterGroundSize, waterGroundSize, waterSegments, waterSegments);
waterGeo.rotateX(-Math.PI / 2);

// Preset Palet Warna Air Berdasarkan Suasana Waktu (Siang, Sore, Malam)
const waterAtmospherePresets = {
    day: {
        deep:       new THREE.Color(0x02162e), // Biru tua danau tenang di kedalaman
        shallow:    new THREE.Color(0x12a0b0), // Biru toska cerah berkilau di perairan dangkal
        skyReflect: new THREE.Color(0x78bcf5), // Pantulan langit siang cerah
        foam:       new THREE.Color(0xffffff)  // Busa putih bersih
    },
    sunset: {
        deep:       new THREE.Color(0x0c2238), // Biru laut senja hangat alami (bukan ungu!)
        shallow:    new THREE.Color(0xb86338), // Rona hangat tembaga keemasan di perairan dangkal
        skyReflect: new THREE.Color(0xf08852), // Pantulan mega merah & cahaya sore
        foam:       new THREE.Color(0xffeedb)  // Busa bernuansa krem hangat keemasan senja
    },
    night: {
        deep:       new THREE.Color(0x010812), // Obsidian navy pekat malam
        shallow:    new THREE.Color(0x081f33), // Sapphire biru malam tenang
        skyReflect: new THREE.Color(0x0d2238), // Pantulan langit malam bertabur bintang & aurora
        foam:       new THREE.Color(0x9ed3ff)  // Pendar buih rembulan sejuk
    }
};

// Target suasana aktif untuk transisi lerp halus antar preset
let currentWaterPresetKey = 'day';
const targetAtmosphere = {
    deep:       waterAtmospherePresets.day.deep.clone(),
    shallow:    waterAtmospherePresets.day.shallow.clone(),
    skyReflect: waterAtmospherePresets.day.skyReflect.clone(),
    foam:       waterAtmospherePresets.day.foam.clone()
};

// Fungsi beralih preset suasana air (dipanggil saat preset langit berubah)
function setWaterAtmospherePreset(presetKey) {
    const p = waterAtmospherePresets[presetKey] || waterAtmospherePresets.day;
    currentWaterPresetKey = presetKey;
    targetAtmosphere.deep.copy(p.deep);
    targetAtmosphere.shallow.copy(p.shallow);
    targetAtmosphere.skyReflect.copy(p.skyReflect);
    targetAtmosphere.foam.copy(p.foam);

    if (waterMat && waterMat.uniforms) {
        if (waterMat.uniforms.uWaterDeepColor)    waterMat.uniforms.uWaterDeepColor.value.copy(p.deep);
        if (waterMat.uniforms.uWaterShallowColor) waterMat.uniforms.uWaterShallowColor.value.copy(p.shallow);
        if (waterMat.uniforms.uWaterSkyColor)     waterMat.uniforms.uWaterSkyColor.value.copy(p.skyReflect);
        if (waterMat.uniforms.uWaterFoamColor)    waterMat.uniforms.uWaterFoamColor.value.copy(p.foam);
    }
}

// ============================================================
// OCEAN.HTML ENGINE — Realistic Ocean Water Shader (v4 Ocean)
// 100% ported from ocean.html: Gerstner Waves, Kelvin Wake,
// Hull SDF, Multi-layer Foam, ACES Tonemap, Fresnel Sky, Shadow
// ============================================================

// Jejak riak rubah: tiap sampel memantulkan riak melingkar (Kelvin Wake)
const OCEAN_TRAIL_MAX = 20;
const oceanTrailPos = [];
const oceanTrailDir = [];
for (let i = 0; i < OCEAN_TRAIL_MAX; i++) {
    oceanTrailPos.push(new THREE.Vector4(0, 0, -9999, 0)); // x, z, spawnTime, intensitas
    oceanTrailDir.push(new THREE.Vector2(0, 1));
}
let oceanTrailIdx = 0;
const oceanLastTrailSpawnPos = new THREE.Vector2(9999, 9999);

// Shader common functions (100% dari ocean.html + quintic smooth noise)
const oceanCommonGLSL = `
float sq(float x){ return x * x; }
float ohash(vec2 p){
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
// Quintic Hermite interpolation curve (C2 continuous) - Menghilangkan artefak grid kotak-kotak pada turunan normal
float onoise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(ohash(i), ohash(i + vec2(1.0, 0.0)), f.x),
               mix(ohash(i + vec2(0.0, 1.0)), ohash(i + vec2(1.0, 1.0)), f.x), f.y);
}
const mat2 om2 = mat2(0.8, -0.6, 0.6, 0.8);
float ofbm(vec2 p){
    float a = 0.5, s = 0.0;
    for(int i=0; i<4; i++){ s += a * onoise(p); p = om2 * p * 2.04 + vec2(7.1, 3.7); a *= 0.5; }
    return s;
}

// ── NOISE UTILITIES ───

// SDF badan objek (rubah / kapal) - 100% ocean.html
float hullSDF(vec2 worldXZ, vec2 centerXZ, vec2 fwd, vec2 halfSize, out vec2 localPos){
    vec2 right = vec2(fwd.y, -fwd.x);
    vec2 rel = worldXZ - centerXZ;
    localPos = vec2(dot(rel, right), dot(rel, fwd));
    float taper = smoothstep(halfSize.y, -halfSize.y * 0.2, localPos.y);
    float hw = halfSize.x * (0.15 + 0.85 * sin(taper * 1.57079));
    vec2 d = vec2(abs(localPos.x) - hw, abs(localPos.y) - halfSize.y * 0.95);
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// Air di sekitar lambung / badan: HANYA meniskus kontak air bulu tepat di badan, TIDAK menjalar ke belakang
vec2 hullField(vec2 q, vec3 objPos, vec2 objDir, vec2 objSize, float objSpd, float submerge){
    vec2 lp;
    float sdf = hullSDF(q, objPos.xz, objDir, objSize, lp);
    if(sdf > 3.0) return vec2(0.0);
    float spd = clamp(objSpd * 0.30, 0.0, 1.4);
    float hy = objSize.y * 0.95;
    float bow = smoothstep(-hy, hy, lp.y);
    float h = 0.0, foam = 0.0;

    // Meniskus halus dan kontak air tepat di sekeliling rubah
    h += exp(-sq((sdf - 0.08) / 0.25)) * (0.04 + 0.08 * spd * bow) * submerge;

    // Riak dada sangat halus di depan badan saat berenang
    vec2 bp = vec2(lp.x * 0.85, lp.y - hy - 0.10);
    float bowBump = exp(-dot(bp, bp) / (0.4 + spd * 0.4));
    h += bowBump * spd * 0.16 * submerge;

    // Buih kontak HANYA di garis air tepat menempel pada bulu rubah (tidak menjalar ke belakang mengikuti posisi rubah)
    // Busa kontak terkumpul di sisi depan (haluan) saat bergerak, bukan cincin rata di sekeliling badan
    foam += exp(-sq(max(0.0, sdf) / 0.10)) * (0.06 + 0.45 * spd * bow * bow) * submerge;
    foam += bowBump * spd * 0.35 * submerge;
    return vec2(h, clamp(foam, 0.0, 1.0));
}

// Gerstner wave height & normal (9 harmonics, 100% dari ocean.html)
vec3 gerstnerWaveNormal(vec2 xz, float t, float amp, float speed, float chop) {
    float nx = 0.0, ny = 1.0, nz = 0.0;
    float S = chop * 0.9 / 9.0 * clamp(amp, 0.0, 1.2);
    for(int i = 0; i < 9; i++){
        float fi = float(i);
        float a = 0.5 + sin(fi * 12.9898 + 1.3) * 0.85;
        vec2 d = vec2(cos(a), sin(a));
        float L = 95.0 * pow(0.64, fi), k = 6.28318 / L;
        float A = amp * L * 0.014;
        float ph = dot(d, xz) * k + t * sqrt(9.8 * k) * speed + fi * 1.7;
        float s = sin(ph), c = cos(ph);
        nx -= d.x * k * A * c;
        nz -= d.y * k * A * c;
        ny -= S * s;
    }
    float len = length(vec3(nx, ny, nz));
    return normalize(vec3(nx, ny, nz) / max(len, 0.001));
}

// Mikro-detail normal kapiler halus isotropik (2 rotated noise octaves - halus dan bebas aliasing kotak-kotak)
float mhgt(vec2 p){ 
    return onoise(p) * 0.65 + onoise(om2 * p * 2.2 + 3.0) * 0.35; 
}
vec2 mdN(vec2 p){ float e = 0.07, c = mhgt(p); return vec2(mhgt(p + vec2(e, 0.0)) - c, mhgt(p + vec2(0.0, e)) - c) / e; }

// Kelvin wake karakter yang berjalan / berlari di air (bentuk V di belakang badan, seperti di dunia nyata).
// Pola Kelvin diam terhadap karakter: dua lengan V bersudut ~19.5 derajat dari lintasan, masing-masing
// berisi puncak gelombang miring pendek (gelombang divergen, tampak seperti sirip/chevron). Gelombang
// melintang di dalam V sengaja lemah supaya bentuk V tetap tegas dan tidak menjadi distorsi bergelombang.
// .x = tinggi, .y = kekuatan pita lengan V (untuk buih)
vec2 kelvinWake(vec2 q, vec3 foxPos, vec2 foxDir, float foxSpeed){
    if (foxPos.y < -900.0 || foxSpeed < 0.15) return vec2(0.0);
    vec2 fwd = normalize(foxDir);
    vec2 right = vec2(fwd.y, -fwd.x);
    vec2 rel = q - foxPos.xz;
    float sb = -dot(rel, fwd) + 0.25;       // jarak di belakang karakter (lengan mulai dari sisi badan)
    if (sb <= 0.0 || sb > 14.0) return vec2(0.0);
    float al = abs(dot(rel, right));        // jarak menyamping dari garis lintasan
    float U = clamp(foxSpeed, 0.0, 6.0);
    float lambda = clamp(6.2832 * U * U / 9.8, 0.55, 2.4);
    float k = 6.2832 / lambda;
    float cusp = 0.34 * sb + 0.12;          // ~tan(19.47 derajat), mulai dari lebar badan
    // Pita lengan V: tipis & tegas
    float dc = (al - cusp) / (0.09 + 0.035 * sb);
    float arm = exp(-dc * dc);
    // Puncak divergen miring di sepanjang lengan (chevron) - bergerak bersama karakter
    float diverg = cos(k * 1.5 * (al * 0.82 + sb * 0.57));
    // Gelombang melintang lemah di dalam V
    float inside = 1.0 - smoothstep(cusp * 0.70, cusp, al);
    float trans = cos(k * sb) * inside * 0.18;
    float env = smoothstep(0.0, 0.45, sb) * exp(-sb * 0.17);
    float amp = 0.20 * clamp(U / 2.0, 0.0, 1.4);
    float h = amp * env * (arm * (0.55 + 0.45 * diverg) + trans);
    return vec2(h, arm * env * clamp(U / 1.4, 0.0, 1.0));
}

// Wake karakter: Kelvin wake berbentuk V + buih turbulen di jejak lintasan. Riak melingkar hanya untuk
// hantaman (jatuh / mendarat di air, intensitas positif); jejak langkah memakai intensitas negatif = buih saja.
vec4 foxWakeField(vec2 q, vec4 trailPos[${OCEAN_TRAIL_MAX}], float t, vec3 foxPos, vec2 foxDir, float foxSpeed) {
    float h = 0.0, foam = 0.0;
    vec2 g = vec2(0.0);
    for(int i = 0; i < ${OCEAN_TRAIL_MAX}; i++){
        float age = t - trailPos[i].z;
        if(age <= 0.0 || age >= 3.8) continue;
        vec2 rel = q - trailPos[i].xy;
        float d = length(rel);
        if(d > 8.5) continue;
        bool isStep = trailPos[i].w < 0.0;
        float inten = abs(trailPos[i].w);
        float a = 1.0 - age / 3.8;
        float fa = pow(a, 1.15) * inten;

        // Jejak langkah tidak membuat riak / buih bulat: bentuk V sepenuhnya dari kelvinWake
        if (isStep) continue;
        float rFoam = 0.45 + age * 0.35;
        foam = max(foam, exp(-sq(d / rFoam)) * fa * 0.85);

        // Hantaman: riak melingkar menyebar dari titik jatuh
        float R = age * 2.2;
        float w = 0.85 + age * 0.48;
        float u = (d - R) / w;
        float k = 3.2;
        foam = max(foam, exp(-u * u) * fa * 0.52 * smoothstep(0.0, 0.30, age));
        if(abs(u) < 2.8){
            float amp = a * a * inten * 0.075 / sqrt(1.0 + R * 0.55);
            float e = exp(-u * u);
            float ph1 = k * (d - R);
            float ph2 = (k * 2.1) * (d - R * 0.78);
            float waveShape = cos(ph1) * 0.72 + cos(ph2) * 0.32;
            h += amp * e * waveShape;
            float dWave = (-k * sin(ph1) * 0.72 - k * 2.1 * sin(ph2) * 0.32);
            float dd = amp * e * (dWave - 2.0 * u / w * waveShape);
            g += dd * rel / max(d, 0.04);
        }
    }

    // Kelvin wake (V) + gradien numerik untuk normal permukaan
    vec2 kw = kelvinWake(q, foxPos, foxDir, foxSpeed);
    if (kw.y > 0.002) {
        float ke = 0.05;
        float kx = kelvinWake(q + vec2(ke, 0.0), foxPos, foxDir, foxSpeed).x;
        float kz = kelvinWake(q + vec2(0.0, ke), foxPos, foxDir, foxSpeed).x;
        h += kw.x;
        g += vec2(kx - kw.x, kz - kw.x) / ke;
        // Buih tipis menyusuri kedua lengan V
        foam = max(foam, kw.y * 0.85);
    }

    float sc = 1.0 / (1.0 + 1.2 * abs(h));
    g *= sc * sc; h *= sc;
    return vec4(h, clamp(foam, 0.0, 1.0), g);
}

// Interpolasi Hermite bilineer halus untuk ketinggian tanah (menghilangkan 100% artefak kotak-kotak/waffle)
float sampleTerrainHeightSmooth(sampler2D tex, vec2 uv, float gridStride) {
    vec2 coord = clamp(uv * (gridStride - 1.0), 0.0, gridStride - 1.001);
    vec2 f = fract(coord);
    vec2 i = floor(coord);
    float texel = 1.0 / gridStride;
    vec2 uv00 = (i + 0.5) * texel;
    float h00 = texture2D(tex, uv00).r;
    float h10 = texture2D(tex, uv00 + vec2(texel, 0.0)).r;
    float h01 = texture2D(tex, uv00 + vec2(0.0, texel)).r;
    float h11 = texture2D(tex, uv00 + vec2(texel, texel)).r;
    vec2 s = f * f * (3.0 - 2.0 * f);
    return mix(mix(h00, h10, s.x), mix(h01, h11, s.x), s.y);
}

// Pola buih wake & foam alami di permukaan air (fluffy aerated froth lembut, bebas garis retakan)
float wakeFoamPattern(vec2 p, float t){
    vec2 warp = vec2(onoise(p * 0.75 + t * 0.14), onoise(p * 0.75 - t * 0.12 + 4.1));
    vec2 pw = p + (warp - 0.5) * 0.85;
    float n1 = onoise(pw * 2.2);
    float n2 = onoise(om2 * pw * 4.6 - t * 0.20);
    float n3 = onoise(om2 * pw * 9.5 + t * 0.28);
    float froth = n1 * 0.50 + n2 * 0.32 + n3 * 0.18;
    return smoothstep(0.18, 0.72, froth);
}

// Sky color dinamis mengikuti suasana atmosfer (Siang, Sore, Malam)
vec3 oceanSkyFast(vec3 d, vec3 sunDir, vec3 skyTint){
    float h = clamp(d.y, 0.0, 1.0);
    float low = pow(1.0 - clamp(sunDir.y * 2.5, 0.0, 1.0), 2.0);
    vec3 horizon = mix(skyTint * 1.15, vec3(1.0, 0.72, 0.5), low * 0.7);
    vec3 zenith  = mix(skyTint * 0.45, vec3(0.14, 0.2, 0.45), low * 0.5);
    vec3 c = mix(horizon, zenith, pow(h, 0.4));
    float s = max(dot(d, sunDir), 0.0);
    c += vec3(1.0, 0.8, 0.55) * pow(s, 6.0) * 0.3;
    return c;
}

// ACES filmic tonemapping (100% dari ocean.html)
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
`;

// ============================================================
// NORMAL MAP AIR BUATAN SENDIRI (tanpa file aset)
// Spektrum gelombang berarah: banyak gelombang menyebar di sekitar arah angin (sumbu +X tekstur),
// amplitudo tinggi ~ k^-1.7 sehingga riak pendek makin kecil. Vektor gelombang dibulatkan ke bilangan
// bulat per ubin, jadi tekstur menyambung tanpa jahitan di semua sisi. Normal dihitung analitik dari
// gradien tinggi. Alpha = tinggi (0..1) untuk variasi buih.
// cos(a + b) dipisah per baris & kolom (cos a cos b - sin a sin b), jadi pembuatannya hanya perkalian.
// ============================================================
const WATER_NORMAL_SIZE = 256;     // Riak terhalus 0.19 m ~ 5 piksel; cukup tajam dan dibuat ~4x lebih cepat dari 512
const WATER_NORMAL_TILE_METERS = 9.0;   // Satu ubin tekstur = 9 m permukaan air (lapisan pertama)
let waterNormalTexture = null;

function buildWaterNormalTexture(size = WATER_NORMAL_SIZE) {
    let seed = 0x9e3779b9;
    const rand = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const waves = [];
    const used = new Set();
    for (let tries = 0; waves.length < 64 && tries < 600; tries++) {
        const r = 2.0 * Math.pow(24.0, rand());                  // 2..48 siklus per ubin (4.5 m .. 0.19 m)
        const spread = 0.35 + 0.55 * (r / 48);                    // Riak pendek lebih acak arahnya
        const ang = (rand() + rand() - 1.0) * Math.PI * spread;   // Terkumpul di sekitar arah angin
        const m = Math.round(r * Math.cos(ang));
        const n = Math.round(r * Math.sin(ang));
        const key = m + ',' + n;
        if ((m === 0 && n === 0) || used.has(key)) continue;
        used.add(key);
        const k = Math.hypot(m, n);
        waves.push({ m, n, amp: Math.pow(k, -1.7) * (0.75 + 0.5 * rand()), phase: rand() * Math.PI * 2 });
    }

    const N = size * size;
    const gx = new Float32Array(N), gy = new Float32Array(N), h = new Float32Array(N);
    const cx = new Float32Array(size), sx = new Float32Array(size), cy = new Float32Array(size), sy = new Float32Array(size);
    const TAU = Math.PI * 2;
    for (const w of waves) {
        for (let i = 0; i < size; i++) {
            const a = w.phase + TAU * w.m * i / size;
            cx[i] = Math.cos(a); sx[i] = Math.sin(a);
            const b = TAU * w.n * i / size;
            cy[i] = Math.cos(b); sy[i] = Math.sin(b);
        }
        const kx = TAU * w.m, ky = TAU * w.n;   // Per ubin; skala diatur saat normalisasi
        for (let y = 0; y < size; y++) {
            const row = y * size, cyy = cy[y], syy = sy[y];
            for (let x = 0; x < size; x++) {
                const s = sx[x] * cyy + cx[x] * syy;    // sin(a + b)
                const c = cx[x] * cyy - sx[x] * syy;    // cos(a + b)
                const idx = row + x;
                h[idx] += w.amp * s;
                gx[idx] += w.amp * kx * c;
                gy[idx] += w.amp * ky * c;
            }
        }
    }

    // Kemiringan rata-rata (rms) dibuat ~0.32, cukup tajam tanpa membuat normal terbalik
    let sum = 0, hMin = Infinity, hMax = -Infinity;
    for (let i = 0; i < N; i++) {
        sum += gx[i] * gx[i] + gy[i] * gy[i];
        if (h[i] < hMin) hMin = h[i];
        if (h[i] > hMax) hMax = h[i];
    }
    const slopeScale = 0.32 / Math.sqrt(sum / N);
    const data = new Uint8Array(N * 4);
    for (let i = 0; i < N; i++) {
        const nx = -gx[i] * slopeScale, ny = -gy[i] * slopeScale;
        const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        data[i * 4]     = Math.round((nx * inv * 0.5 + 0.5) * 255);
        data[i * 4 + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
        data[i * 4 + 2] = Math.round((inv * 0.5 + 0.5) * 255);
        data[i * 4 + 3] = Math.round((h[i] - hMin) / (hMax - hMin) * 255);
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    tex.needsUpdate = true;
    return tex;
}

// Dibuat sekali saat tekstur realistis pertama kali dipakai (~beberapa puluh ms)
function ensureWaterNormalTexture() {
    if (!waterNormalTexture) {
        waterNormalTexture = buildWaterNormalTexture();
        if (waterMat && waterMat.uniforms && waterMat.uniforms.uWaterNormalTex) waterMat.uniforms.uWaterNormalTex.value = waterNormalTexture;
    }
    return waterNormalTexture;
}
window.buildWaterNormalTexture = buildWaterNormalTexture;

// ============================================================
// TEKSTUR AIR REALISTIS (Laut Lepas / Laguna Tropis)
// Kaidah air laut: Fresnel F0 0.02, penyerapan Beer-Lambert (merah terserap lebih dulu), hamburan volume,
// pantulan kubah langit asli, kilau matahari GGX yang melebar di kejauhan, riak arah angin dengan dispersi
// gravitasi-kapiler, cahaya tembus di puncak ombak, kaustik dangkal, buih whitecap & pantai, kabut cakrawala.
// ============================================================
const realOceanGLSL = `
uniform float uWaterStyle;      // 0 klasik, 1 laut lepas, 2 laguna tropis
uniform vec3  uSkyTop;
uniform vec3  uSkyMid;
uniform vec3  uSkyBottom;
uniform float uSkySunIntensity;
uniform vec2  uWindDir;
uniform float uWaterLevelY;
uniform sampler2D uWaterNormalTex;
uniform float uWaterNormalTile;
uniform float uRainAmount;
uniform float uWeatherTime;

// Riak tetes hujan di permukaan air: cincin melebar per sel acak. Mengembalikan gradien tinggi.
vec2 roRainSlope(vec2 p, float t){
    vec2 g = p * 1.6;
    vec2 id = floor(g);
    vec2 f = fract(g);
    vec2 acc = vec2(0.0);
    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec2 o = vec2(float(x), float(y));
            vec2 cid = id + o;
            float h = fract(sin(dot(cid, vec2(127.1, 311.7))) * 43758.5453);
            float h2 = fract(sin(dot(cid, vec2(269.5, 183.3))) * 43758.5453);
            float life = fract(t * (0.85 + h * 0.7) + h2);
            vec2 c = o + vec2(h, h2) - f;
            float d = max(length(c), 0.001);
            float w = d - life * 0.6;
            float k = 700.0;
            // Turunan profil cincin exp(-k w^2): arah radial, mengecil seiring umur riak
            float dprof = -2.0 * k * w * exp(-k * w * w) * (1.0 - life) * (1.0 - life);
            acc += dprof * (-c / d) * 0.0035;
        }
    }
    return acc * 1.6;
}

vec3 roLin(vec3 c){ return pow(max(c, vec3(0.0)), vec3(2.2)); }

// Koefisien penyerapan per meter (merah terserap paling cepat). Dipakai juga oleh pass penyerapan.
vec3 roSigma(){ return uWaterStyle > 1.5 ? vec3(0.30, 0.045, 0.040) : vec3(0.50, 0.110, 0.075); }

// Panjang lintasan cahaya di dalam air. Sinar dibiaskan ke arah normal (Snell, n = 1.33), jadi lintasan
// = kedalaman / cos(sudut bias). Lebih mulus daripada depth buffer 16-bit; depth buffer hanya dipakai bila
// ada objek (batu, karakter) yang lebih dekat daripada dasar.
float roPath(float vertDepth, float bufferDepth, vec3 V, vec3 N){
    float cosI = clamp(abs(dot(V, N)), 0.0, 1.0);
    float cosT = sqrt(max(0.0, 1.0 - (1.0 - cosI * cosI) / 1.769));
    float path = vertDepth / max(cosT, 0.2);
    if (bufferDepth < vertDepth - 0.05) path = min(path, bufferDepth);
    return path;
}

// Radiansi langit identik dengan shader kubah langit (sky.js), dalam ruang linear
vec3 roSky(vec3 d, vec3 L){
    float h = d.y;
    vec3 c = mix(uSkyBottom, uSkyMid, smoothstep(-0.06, 0.28, h));
    c = mix(c, uSkyTop, smoothstep(0.18, 0.85, h));
    float sd = max(dot(d, L), 0.0);
    float sunHigh = smoothstep(-0.02, 0.45, L.y);
    vec3 tint = mix(vec3(1.0, 0.55, 0.22), vec3(1.0, 0.96, 0.88), sunHigh);
    float mie = pow(sd, 600.0) * 0.28 + pow(sd, 40.0) * 0.12 + pow(sd, 6.0) * 0.06
              + pow(sd, 4.0) * (1.0 - smoothstep(0.0, 0.35, h)) * 0.28;
    c += tint * mie * uSkySunIntensity;
    return roLin(c);
}

// Pantulan langit + lapisan awan tipis (kubah langit juga berawan). Riak permukaan baru terbaca jelas
// bila ada variasi di langit yang dipantulkan, seperti air sungguhan.
vec3 roSkyReflect(vec3 d, vec3 L){
    vec3 c = roSky(d, L);
    float h = max(d.y, 0.02);
    vec2 cp = d.xz / (h + 0.18) * 1.4 + uTime * vec2(0.010, 0.004);
    float cloud = smoothstep(0.45, 0.80, ofbm(cp)) * smoothstep(0.02, 0.22, d.y);
    vec3 cloudCol = roLin(mix(uSkyBottom, vec3(1.0), 0.65)) * mix(0.35, 1.0, uSkySunIntensity);
    return mix(c, cloudCol, cloud * 0.6);
}

// Riak detail searah angin. Panjang gelombang 7.5 m s.d. ~0.1 m; kecepatan dari dispersi gravitasi-kapiler
// (w^2 = g k (1 + k^2 sigma/(rho g))). Bentuk puncak runcing-lembah landai seperti trochoid.
// Oktaf yang lebih kecil dari ukuran piksel di kejauhan dipudarkan agar tidak berkedip.
vec3 roWaves(vec2 p, float t, float dist, float strength){
    vec2 w = normalize(uWindDir);
    float base = atan(w.y, w.x);
    vec2 g = vec2(0.0);
    float h = 0.0;
    for(int i = 0; i < 14; i++){
        float fi = float(i);
        float L = 7.5 * pow(0.74, fi);
        float k = 6.28318 / L;
        float ang = base + (ohash(vec2(fi, 1.7)) - 0.5) * (0.9 + fi * 0.07);
        vec2 d = vec2(cos(ang), sin(ang));
        float omega = sqrt(9.81 * k * (1.0 + k * k * 7.4e-6));
        float A = L * 0.0105;
        float ph = dot(d, p) * k - omega * t * uSpeed + ohash(vec2(fi, 9.2)) * 6.28318;
        float fadeO = 1.0 - smoothstep(L * 12.0, L * 48.0, dist);
        float e = exp(1.6 * (sin(ph) - 1.0));
        h += A * e * fadeO;
        g += d * (k * A * e * 1.6 * cos(ph)) * fadeO;
    }
    return vec3(g, h) * strength;
}

// Riak halus dari normal map buatan sendiri: dua lapisan beda skala & arah, digeser searah angin.
// Mipmap menghaluskan otomatis di kejauhan. Mengembalikan gradien tinggi (dh/dx, dh/dz) di ruang dunia.
vec2 roNormalSlope(vec3 n){ n = n * 2.0 - 1.0; return -n.xy / max(n.z, 0.25); }
vec2 roNormalDetail(vec2 p, float t){
    vec2 w = normalize(uWindDir);
    vec2 perp = vec2(-w.y, w.x);
    vec2 uv = vec2(dot(p, w), dot(p, perp)) / uWaterNormalTile;
    // Lapisan 1: ubin penuh, bergerak searah angin
    vec2 s1 = roNormalSlope(texture2D(uWaterNormalTex, uv + vec2(t * 0.045, 0.0) * uSpeed).xyz);
    // Lapisan 2: 0.43x ukuran, diputar ~37 derajat, bergerak lebih lambat ke arah lain (memecah pola ulang)
    const mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    vec2 uv2 = rot * uv * 2.3 + vec2(0.37, 0.61);
    vec2 s2 = rot * roNormalSlope(texture2D(uWaterNormalTex, uv2 + vec2(t * 0.028, -t * 0.019) * uSpeed).xyz);
    vec2 g = s1 * 0.62 + s2 * 0.38;
    // Dari ruang angin ke ruang dunia; gradien per ubin dibagi ukuran ubin tidak perlu karena sudah kemiringan
    return w * g.x + perp * g.y;
}

// Kaustik: jaring cahaya dari permukaan yang membiaskan sinar matahari ke dasar
float roCaustic(vec2 p, float t){
    float c1 = 1.0 - abs(onoise(p * 1.7 + t * vec2(0.21, 0.13)) * 2.0 - 1.0);
    float c2 = 1.0 - abs(onoise(om2 * p * 2.3 - t * vec2(0.17, -0.19)) * 2.0 - 1.0);
    return pow(c1 * c2, 6.0) * 3.2;
}

// Hasil premultiplied (rgb sudah dikali alpha), sesuai blending material
vec4 realOcean(vec2 q, vec3 V, float dist, vec3 geoN, float pathLen, float vertDepth, float shadowMap,
               vec2 wakeSlope, float wakeH, float wakeFoam, float crestJ, float shoreAllowed, float maskAlpha,
               float absorbPass){
    bool lagoon = uWaterStyle > 1.5;
    vec3 L = normalize(uSunDir);
    float sunVis = smoothstep(-0.04, 0.12, L.y);
    // Malam: matahari diganti cahaya bulan yang jauh lebih redup
    vec3 sunRad = roLin(uSunColor) * mix(0.22, 3.0, uSkySunIntensity) * sunVis;
    vec3 ambient = mix(roLin(uSkyMid), roLin(uSkyBottom), 0.5);

    // ── Normal: ombak besar (vertex) + riak arah angin + jejak karakter ──
    // Di kejauhan riak kecil tidak terlihat per piksel; kekasaran GGX di bawah yang menggantikannya
    float farFade = exp(-dist * 0.010);
    float strength = clamp(0.35 + uAmp * 0.55 + uChop * 0.30, 0.30, 1.40) * mix(0.18, 1.0, farFade);
    // Riak arah angin analitik (gelombang menengah) + normal map (riak halus)
    vec3 dw = roWaves(q, uTime, dist, strength * 0.75);
    vec2 nd = roNormalDetail(q, uTime) * strength * mix(0.45, 0.85, farFade);
    vec2 rs = uRainAmount > 0.01 ? roRainSlope(q, uWeatherTime) * uRainAmount * farFade : vec2(0.0);
    vec3 N = normalize(geoN + vec3(-dw.x - nd.x - rs.x + wakeSlope.x * 0.85, 0.0, -dw.y - nd.y - rs.y + wakeSlope.y * 0.85));
    // ── Fresnel Schlick air (F0 = 0.02) & pantulan langit ──
    // Takaran pantul/tembus memakai normal ombak (sama dengan pass penyerapan, agar energinya pas);
    // arah pantulan memakai normal riak sehingga detail permukaan terbaca.
    float F = 0.02 + 0.98 * pow(1.0 - max(dot(geoN, V), 0.0), 5.0);
    vec3 R = reflect(-V, N);
    R.y = max(abs(R.y), 0.01);
    vec3 refl = roSkyReflect(normalize(R), L) * mix(0.8, 1.0, shadowMap);

    // ── Kilau matahari: GGX, makin kasar di kejauhan sehingga jalur kilau melebar ──
    vec3 H = normalize(L + V);
    float NdotL = max(dot(N, L), 0.0);
    float NdotH = max(dot(N, H), 0.0);
    float LdotH = max(dot(L, H), 0.0);
    float rough = mix(0.035, 0.22, 1.0 - farFade) + wakeFoam * 0.10;
    float a2 = rough * rough;
    float dd = NdotH * NdotH * (a2 - 1.0) + 1.0;
    float D = a2 / (3.14159 * dd * dd);
    float Fh = 0.02 + 0.98 * pow(1.0 - LdotH, 5.0);
    // Kerlip glitter hanya di dekat kamera (di jauh sudah tercakup kekasaran GGX)
    // Kilau matahari di laut berupa banyak titik kecil, bukan bercak besar
    float glint = 0.55 + pow(onoise(q * 21.0 + uTime * vec2(1.3, 0.7)), 10.0) * 2.5 * farFade * farFade * farFade;
    vec3 spec = sunRad * 0.6 * (D * Fh / (4.0 * max(LdotH * LdotH, 0.05))) * NdotL * shadowMap * glint;

    // ── Volume air: penyerapan Beer-Lambert + hamburan ──
    vec3 sigma   = roSigma();
    vec3 scatter = lagoon ? vec3(0.010, 0.075, 0.082) : vec3(0.0032, 0.019, 0.040);
    float path = clamp(roPath(vertDepth, pathLen, V, geoN), 0.0, 80.0);
    vec3 T = exp(-sigma * path * 1.35);
    float sunInWater = 0.35 + 0.65 * max(dot(geoN, L), 0.0);
    vec3 lightIn = sunRad * sunInWater * shadowMap + ambient * 0.9;
    vec3 inscatter = scatter * lightIn * 0.32 * (1.0 - T);

    // ── Cahaya tembus di puncak ombak saat menghadap matahari (subsurface scattering) ──
    float back = pow(clamp(dot(V, normalize(vec3(-L.x, -0.12, -L.z))), 0.0, 1.0), 4.0);
    float crest = clamp((uAmp > 0.01 ? (vH - uWaterLevelY) / (uAmp * 1.6) : 0.0) + dw.z * 2.2 + wakeH * 2.5, 0.0, 1.0);
    vec3 sssTint = lagoon ? vec3(0.035, 0.34, 0.27) : vec3(0.018, 0.22, 0.19);
    vec3 sss = sssTint * sunRad * (back * 0.85 + 0.10) * crest * (1.0 - F) * shadowMap;

    // ── Kaustik di dasar perairan dangkal (terlihat menembus air) ──
    vec3 caustics = vec3(0.0);
    float shallowK = 1.0 - smoothstep(0.0, lagoon ? 4.5 : 2.6, vertDepth);
    if (shallowK > 0.001) {
        float c = roCaustic(q * 0.9 + dw.xy * 0.35, uTime * uSpeed);
        caustics = c * sunRad * shallowK * shadowMap * T * (lagoon ? 0.17 : 0.11);
    }

    // ── Komposisi permukaan (radiansi linear) ──
    vec3 col = (1.0 - F) * (inscatter + caustics + sss) + F * refl + spec;
    // Dengan pass penyerapan, latar sudah dikali (1-F)*T per kanal; di sini hanya cahaya yang ditambahkan.
    // Tanpa pass itu (laut luar yang dalam), latar ditutup rata.
    float alpha = absorbPass > 0.5 ? 0.0 : 1.0 - (1.0 - F) * dot(T, vec3(0.2, 0.5, 0.3));

    // ── Buih: whitecap memanjang searah angin, jejak karakter, garis pantai ──
    vec2 wd = normalize(uWindDir);
    vec2 fq = vec2(dot(q, wd), dot(q, vec2(-wd.y, wd.x)));
    float streak = ofbm(vec2(fq.x * 0.32, fq.y * 1.45) - vec2(uTime * 0.06 * uSpeed, 0.0));
    float lace = mix(0.5, ofbm(q * 2.6 + uTime * 0.07), farFade);
    streak = mix(0.5, streak, sqrt(farFade));
    float whitecap = smoothstep(0.30, 0.85, crestJ * 1.10 + dw.z * 1.5)
                   * smoothstep(0.38, 0.66, lace * 0.55 + streak * 0.60);
    float foam = max(whitecap, wakeFoam * smoothstep(0.22, 0.60, lace));
    if (shoreAllowed > 0.0) {
        float d = clamp(pathLen, 0.0, 80.0);
        // Hanya di garis pantai: buih kontak tipis + 2-3 garis ombak yang datang, bukan seluruh perairan dangkal
        float edge = exp(-d * 16.0);
        float bands = smoothstep(0.62, 1.0, sin(d * 11.0 - uTime * 2.4 * uSpeed + lace * 3.0)) * exp(-d * 4.0);
        float shore = clamp(edge * 0.95 + bands * 0.7, 0.0, 1.0) * smoothstep(0.30, 0.64, lace + 0.15 * edge);
        foam = max(foam, shore * shoreAllowed);
    }
    // Buih di bawah permukaan memberi rona toska di sekitar buih
    float under = smoothstep(0.05, 0.6, foam) * 0.5;
    col += (lagoon ? vec3(0.05, 0.30, 0.28) : vec3(0.03, 0.18, 0.20)) * lightIn * 0.18 * under;
    alpha = max(alpha, under * 0.6);
    vec3 foamCol = vec3(0.86) * (sunRad * max(dot(geoN, L), 0.25) * shadowMap + ambient * 1.2) * 0.42;
    col = mix(col, foamCol, foam);
    alpha = mix(alpha, 1.0, foam);

    // ── Kabut cakrawala: permukaan jauh menyatu dengan langit di horizon ──
    float hz = smoothstep(260.0, 520.0, dist);
    col = mix(col, roSky(normalize(vec3(-V.x, 0.02, -V.z)), L), hz * 0.7);
    alpha = mix(alpha, 1.0, hz);

    // Tonemap lembut hanya di area terang (kilau & buih)
    vec3 knee = smoothstep(vec3(0.7), vec3(1.9), col);
    col = clamp(mix(col, 1.0 - exp(-col), knee), 0.0, 1.0);
    alpha = clamp(alpha, 0.0, 1.0);
    vec3 enc = pow(col, vec3(1.0 / 2.2));
    vec3 rgb;
    if (absorbPass > 0.5) {
        // Blending terjadi di sRGB, padahal cahaya seharusnya dijumlah di ruang linear. Tambahan sRGB
        // dihitung terhadap perkiraan latar yang sudah diredam (dasar pasir/tanah ~0.3), supaya
        // latar + cahaya tidak menjadi terlalu terang. Bagian yang tertutup buih memakai warna penuh.
        vec3 B = (1.0 - F) * T * 0.30;
        vec3 added = max(pow(col + B, vec3(1.0 / 2.2)) - pow(B, vec3(1.0 / 2.2)), 0.0);
        rgb = mix(added, enc, alpha);
    } else {
        rgb = enc * alpha;
    }
    // Premultiplied: hasil = rgb + latar * (1 - alpha)
    return vec4(rgb, alpha) * maskAlpha;
}
`;

// Nilai awal sudut matahari identik dengan ocean.html (22 derajat)
const defaultOceanSunEl = THREE.MathUtils.degToRad(22);
const defaultOceanSunDir = new THREE.Vector3(
    Math.cos(defaultOceanSunEl) * 0.5,
    Math.sin(defaultOceanSunEl),
    -Math.cos(defaultOceanSunEl) * 0.85
).normalize();

const dummyDepthTexture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
dummyDepthTexture.needsUpdate = true;

const waterMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    lights: true,
    fog: false,
    uniforms: Object.assign(
        THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
        {
            uTime: { value: 0 },
            // Mask brush system & terrain height map
            uWaterMask: { value: waterMaskTexture },
            uSceneDepth: { value: dummyDepthTexture },
            uDepthMix: { value: 0 }, // 0..1: seberapa depth buffer dipercaya (0 saat depth basi karena kamera bergerak)
            uTerrainHeightMap: { value: terrainHeightTexture },
            uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
            uCameraNear: { value: 0.1 },
            uCameraFar:  { value: 1000.0 },
            uGroundSize: { value: waterGroundSize },
            // Rubah / fox interaction (mapped ke ocean.html fox/hull system)
            uFoxPos: { value: new THREE.Vector3(0, -999, 0) },
            uFoxDir: { value: new THREE.Vector2(-1, 0) },
            uFoxSpeed: { value: 0.0 },
            uFoxMoving: { value: 0.0 },
            uFoxSubmerge: { value: 1.0 },
            // Matahari / sun (identik ocean.html default: 22 deg)
            uSunDir: { value: defaultOceanSunDir.clone() },
            uSunColor: { value: new THREE.Color(0xfffae6) },
            // Palet warna atmosfer air (Siang, Sore, Malam)
            uWaterDeepColor:    { value: waterAtmospherePresets.day.deep.clone() },
            uWaterShallowColor: { value: waterAtmospherePresets.day.shallow.clone() },
            uWaterSkyColor:     { value: waterAtmospherePresets.day.skyReflect.clone() },
            uWaterFoamColor:    { value: waterAtmospherePresets.day.foam.clone() },
            // Ocean parameters (100% identik ocean.html defaults: 0.70, 1.00, 0.80)
            uAmp: { value: 0.0 },    // Tinggi gelombang Gerstner (bawaan Studio: air tenang tanpa ombak)
            uSpeed: { value: 1.00 },   // Kecepatan gelombang
            uChop: { value: 0.0 },    // Ketajaman puncak gelombang
            // Kelvin wake / trail dari rubah
            uOceanTrailPos: { value: oceanTrailPos },
            uOceanTrailDir: { value: oceanTrailDir },
            // Tekstur air (lihat realOceanGLSL). Warna langit berbagi objek uniform dengan kubah langit,
            // jadi pantulan selalu sama dengan langit yang terlihat.
            uWaterStyle: { value: 0 },
            uSkyTop:    (typeof skyMat !== 'undefined') ? skyMat.uniforms.uTopColor : { value: new THREE.Color(0x1878ec) },
            uSkyMid:    (typeof skyMat !== 'undefined') ? skyMat.uniforms.uMidColor : { value: new THREE.Color(0x56b6fb) },
            uSkyBottom: (typeof skyMat !== 'undefined') ? skyMat.uniforms.uBottomColor : { value: new THREE.Color(0xb8ecff) },
            uSkySunIntensity: (typeof skyMat !== 'undefined') ? skyMat.uniforms.uSunIntensity : { value: 1.0 },
            // Searah komponen utama ombak Gerstner supaya riak dan alun bergerak sejalan
            uWindDir: { value: new THREE.Vector2(Math.cos(0.5), Math.sin(0.5)) },
            uWaterLevelY: { value: -0.4 },
            // Normal map air buatan sendiri (buildWaterNormalTexture); placeholder datar sampai dibuat
            uWaterNormalTex: { value: (() => { const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 128]), 1, 1, THREE.RGBAFormat); t.needsUpdate = true; return t; })() },
            uWaterNormalTile: { value: WATER_NORMAL_TILE_METERS },
            // Cuaca (scene.js): riak tetes hujan
            uRainAmount: WEATHER_UNIFORMS.uRainAmount,
            uWeatherTime: WEATHER_UNIFORMS.uWeatherTime,
        }
    ),
    // rgb keluaran shader sudah dikali alpha (premultiplied)
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    // ============================================================
    // VERTEX SHADER — Gerstner Wave Displacement (100% ocean.html)
    // ============================================================
    vertexShader: `
        #include <common>
        #include <shadowmap_pars_vertex>

        uniform float uTime, uAmp, uSpeed, uChop;
        uniform float uGroundSize;
        uniform vec3  uFoxPos;
        uniform vec2  uFoxDir;
        uniform float uFoxSpeed;
        uniform float uFoxSubmerge;
        uniform vec4  uOceanTrailPos[${OCEAN_TRAIL_MAX}];

        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vH;
        varying float vCrestFoam;
        varying vec2 vBaseUV;
        varying vec2 vBaseXZ;

        ${oceanCommonGLSL}

        void main() {
            // Posisi dunia (sebelum displacement)
            vec4 worldPosition = modelMatrix * vec4(position, 1.0);
            vec3 p0 = worldPosition.xyz;
            vec3 p = p0;
            vec3 n = vec3(0.0, 1.0, 0.0);
            vBaseUV = vec2((p0.x + uGroundSize * 0.5) / uGroundSize, (p0.z + uGroundSize * 0.5) / uGroundSize);
            vBaseXZ = p0.xz;

            // Jacobian untuk deteksi puncak gelombang (foam)
            float jxx = 1.0, jzz = 1.0, jxz = 0.0;
            float S = uChop * 0.9 / 9.0 * clamp(uAmp, 0.0, 1.2);

            // 9-wave Gerstner displacement (100% dari ocean.html vertexShader - kontinu melintasi batas canvas)
            for(int i = 0; i < 9; i++){
                float fi = float(i);
                float a = 0.5 + sin(fi * 12.9898 + 1.3) * 0.85;
                vec2 d = vec2(cos(a), sin(a));
                float L = 95.0 * pow(0.64, fi), k = 6.28318 / L;
                float A = uAmp * L * 0.014;
                float ph = dot(d, p0.xz) * k + uTime * sqrt(9.8 * k) * uSpeed + fi * 1.7;
                float s = sin(ph), c = cos(ph);
                float QA = S / k;
                p.x += QA * d.x * c;
                p.z += QA * d.y * c;
                p.y += A * s;
                n.x -= d.x * k * A * c;
                n.z -= d.y * k * A * c;
                n.y -= S * s;
                jxx -= S * d.x * d.x * s;
                jzz -= S * d.y * d.y * s;
                jxz -= S * d.x * d.y * s;
            }

            // Displacement fisik ombak & Kelvin wake di sekitar rubah (radius optimal)
            if (uFoxPos.y > -900.0 && length(p.xz - uFoxPos.xz) < 22.0) {
                vec2 objDir = (length(uFoxDir) > 0.001) ? normalize(uFoxDir) : vec2(0.0, 1.0);
                vec2 objSize = vec2(0.26, 0.30);
                p.y += hullField(p.xz, uFoxPos, objDir, objSize, uFoxSpeed, uFoxSubmerge).x + foxWakeField(p.xz, uOceanTrailPos, uTime, uFoxPos, uFoxDir, uFoxSpeed).x;
            }

            float J = jxx * jzz - jxz * jxz;
            vCrestFoam = 1.0 - smoothstep(0.12, 0.65, J);
            vH = p.y;
            vNormal = normalize((modelMatrix * vec4(n, 0.0)).xyz);
            vWorldPos = p;

            worldPosition = vec4(p, 1.0);
            vec4 mvPosition = viewMatrix * worldPosition;
            gl_Position = projectionMatrix * mvPosition;

            vec3 transformedNormal = vNormal;

            #include <shadowmap_vertex>
        }
    `,
    // ============================================================
    // FRAGMENT SHADER — 100% ocean.html visual engine + mask brush
    // ============================================================
    fragmentShader: `
        #include <common>
        #include <packing>
        #include <shadowmap_pars_fragment>

        uniform float uTime, uAmp, uSpeed, uChop;
        uniform sampler2D uWaterMask;
        uniform sampler2D uSceneDepth;
        uniform float uDepthMix;
        uniform sampler2D uTerrainHeightMap;
        uniform vec2  uResolution;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform float uGroundSize;
        uniform vec3  uFoxPos;
        uniform vec2  uFoxDir;
        uniform float uFoxSpeed;
        uniform float uFoxMoving;
        uniform float uFoxSubmerge;
        uniform vec3  uSunDir;
        uniform vec3  uSunColor;
        uniform vec3  uWaterDeepColor;
        uniform vec3  uWaterShallowColor;
        uniform vec3  uWaterSkyColor;
        uniform vec3  uWaterFoamColor;
        uniform vec4  uOceanTrailPos[${OCEAN_TRAIL_MAX}];

        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vH;
        varying float vCrestFoam;
        varying vec2 vBaseUV;

        ${oceanCommonGLSL}
        ${realOceanGLSL}

        void main() {
            // ── MASK CHECK (super-smooth multi-sample anti-aliased shoreline) ───
            vec2 baseUV = vBaseUV;
            if (baseUV.x < 0.0 || baseUV.x > 1.0 || baseUV.y < 0.0 || baseUV.y > 1.0) discard;

            // Cek awal apakah ada air yang digambar di koordinat ini (cegah busa di luar air)
            vec4 rawSample = texture2D(uWaterMask, baseUV);
            float rawMask = max(rawSample.r, rawSample.a);
            if (rawMask <= 0.005) discard;

            // Domain organic anti-aliasing di dalam area air yang digambar
            vec2 orgWarp = vec2(
                onoise(vWorldPos.xz * 0.45 + uTime * 0.12) - 0.5,
                onoise(vWorldPos.zx * 0.45 - uTime * 0.10) - 0.5
            ) * (1.6 / uGroundSize);
            vec2 smoothUV = clamp(baseUV + orgWarp, 0.0, 1.0);

            // 5-tap anti-aliased smooth texture sample
            float texel = 1.0 / 1024.0;
            float mCenter = texture2D(uWaterMask, smoothUV).r;
            float mR = texture2D(uWaterMask, smoothUV + vec2(texel, 0.0)).r;
            float mL = texture2D(uWaterMask, smoothUV - vec2(texel, 0.0)).r;
            float mT = texture2D(uWaterMask, smoothUV + vec2(0.0, texel)).r;
            float mB = texture2D(uWaterMask, smoothUV - vec2(0.0, texel)).r;
            float maskVal = mCenter * 0.40 + (mR + mL + mT + mB) * 0.15;
            if (maskVal <= 0.005) discard;

            // Pasang surut dinamis di tepi pantai (hanya berayun di dalam area air)
            float shoreEdgeFactor = smoothstep(0.005, 0.08, maskVal) * smoothstep(0.40, 0.10, maskVal);
            float tideWave = sin(uTime * 1.8 * uSpeed - maskVal * 18.0 + onoise(vWorldPos.xz * 0.7) * 3.2);
            float dynamicMask = clamp(maskVal + tideWave * 0.032 * clamp(uAmp, 0.0, 1.2) * shoreEdgeFactor, 0.0, 1.0);
            if (dynamicMask <= 0.005) discard;

            // ── DETEKSI OTOMATIS KEDALAMAN AIR TERHADAP SCULPT LANDSCAPE (Bilinear Hermite Smooth) ───
            float terrainH = sampleTerrainHeightSmooth(uTerrainHeightMap, baseUV, float(${terrainGridStride}));
            float waterDepth = vH - terrainH;
            if (waterDepth < -0.05) discard;

            // ── KEDALAMAN FISIK 3D SEJATI VIA DEPTH BUFFER (100% Presisi Mengikuti Geometri 3D Batu, Pohon, Rumput, Tanah) ───
            vec2 screenUV = gl_FragCoord.xy / uResolution;
            float sceneDepthRaw = texture2D(uSceneDepth, screenUV).r;
            float contactDepth = max(0.0, waterDepth);

            if (sceneDepthRaw > 0.0001 && sceneDepthRaw < 0.9999) {
                float sceneViewZ = perspectiveDepthToViewZ(sceneDepthRaw, uCameraNear, uCameraFar);
                float waterViewZ = perspectiveDepthToViewZ(gl_FragCoord.z, uCameraNear, uCameraFar);
                float depthDiff = waterViewZ - sceneViewZ;
                if (depthDiff >= -0.05) {
                    contactDepth = mix(contactDepth, min(contactDepth, max(0.0, depthDiff)), uDepthMix);
                }
            }

            // ── VIEW & GEOMETRY (100% ocean.html) ─────────────────────
            vec3 V = normalize(cameraPosition - vWorldPos);
            float dist = length(cameraPosition - vWorldPos);
            vec2 q = vWorldPos.xz;

            // ── WAKE & HULL INTERACTION (100% ocean.html) ─────────────
            float wakeFoam = 0.0, wakeWaveH = 0.0;
            vec2 wakeSlope = vec2(0.0);
            vec2 objDir = (length(uFoxDir) > 0.001) ? normalize(uFoxDir) : vec2(0.0, 1.0);
            vec2 objSize = vec2(0.26, 0.30);

            if (uFoxPos.y > -900.0 && length(q - uFoxPos.xz) < 60.0) {
                float e = 0.1;
                vec2 hc = hullField(q, uFoxPos, objDir, objSize, uFoxSpeed, uFoxSubmerge);
                float hx = hullField(q + vec2(e, 0.0), uFoxPos, objDir, objSize, uFoxSpeed, uFoxSubmerge).x;
                float hz = hullField(q + vec2(0.0, e), uFoxPos, objDir, objSize, uFoxSpeed, uFoxSubmerge).x;
                vec4 wk = foxWakeField(q, uOceanTrailPos, uTime, uFoxPos, uFoxDir, uFoxSpeed);
                wakeSlope = -(vec2(hx - hc.x, hz - hc.x) / e + wk.zw);
                wakeWaveH = hc.x + wk.x;
                wakeFoam = clamp(hc.y + wk.y, 0.0, 1.0);
            } else {
                vec4 wk = foxWakeField(q, uOceanTrailPos, uTime, uFoxPos, uFoxDir, uFoxSpeed);
                wakeSlope = -wk.zw;
                wakeWaveH = wk.x;
                wakeFoam = clamp(wk.y, 0.0, 1.0);
            }

            // ── OCEAN NORMAL (Analytical Gerstner normal + smooth isotropic capillary micro-detail) ──
            vec2 dt = (mdN(q * 0.7 + uTime * vec2(0.25, 0.10)) + mdN(q * 1.6 - uTime * vec2(0.18, -0.20))) * 0.5;
            float fade = exp(-dist * 0.014);
            float rough = 0.18 * fade + 0.20 * wakeFoam;
            // Riak halus dari normal map buatan sendiri, juga untuk tekstur Klasik (air brush & laut luar)
            vec2 nmd = roNormalDetail(q, uTime) * (0.55 * fade + 0.15) * clamp(0.5 + uAmp * 0.5, 0.4, 1.2);
            if (uRainAmount > 0.01) nmd += roRainSlope(q, uWeatherTime) * uRainAmount * fade;
            vec3 N = normalize(vNormal + vec3(wakeSlope.x * 0.85 + dt.x * rough - nmd.x, 0.0, wakeSlope.y * 0.85 + dt.y * rough - nmd.y));

            // ── FRESNEL & SUN (100% ocean.html) ──────────────────────
            vec3 R = reflect(-V, N);
            R.y = max(R.y, 0.015);
            R = normalize(R);
            float f = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);

            vec3 sunDir = normalize(uSunDir);
            float sunF = clamp(sunDir.y * 2.5, 0.15, 1.0);
            float NdotL = dot(N, sunDir);
            float waveShadow = smoothstep(-0.25, 0.35, NdotL) * 0.45 + 0.55;

            // Shadow map dari pepohonan/batu jika aktif
            float sceneShadow = 1.0;
            #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
                sceneShadow = getShadow(
                    directionalShadowMap[0],
                    directionalLightShadows[0].shadowMapSize,
                    directionalLightShadows[0].shadowBias,
                    directionalLightShadows[0].shadowRadius,
                    vDirectionalShadowCoord[0]
                );
                sceneShadow = mix(0.45, 1.0, smoothstep(0.05, 0.95, sceneShadow));
            #endif

            // Bayangan kontak lembut rubah dihilangkan untuk mencegah bayangan ganda (double shadow)
            // Tiga.js directional shadow map (sceneShadow) sudah merender siluet 3D rubah secara presisi
            float shadow = waveShadow * sceneShadow;

            // ── TEKSTUR AIR REALISTIS (Laut Lepas / Laguna Tropis) ──
            if (uWaterStyle > 0.5) {
                float borderDist = min(min(baseUV.x, 1.0 - baseUV.x), min(baseUV.y, 1.0 - baseUV.y)) * uGroundSize;
                // Air yang menyambung ke laut luar di tepi kanvas bukan bibir pantai
                float shoreOk = smoothstep(0.0, 1.5, borderDist);
                gl_FragColor = realOcean(q, V, dist, normalize(vNormal), contactDepth, max(0.0, waterDepth), sceneShadow,
                                         wakeSlope, wakeWaveH, wakeFoam, vCrestFoam, shoreOk, smoothstep(0.005, 0.35, dynamicMask), 1.0);
                return;
            }

            // ── BODY COLOR & LIT & SSS (Mengikuti suasana: Siang, Sore, Malam) ──────
            vec3 deep    = uWaterDeepColor;
            vec3 shallow = uWaterShallowColor;
            float lit = smoothstep(-1.2 * max(uAmp, 0.05), 2.0 * max(uAmp, 0.05), vH + wakeWaveH * 1.8);
            vec3 body = mix(deep, shallow, lit * 0.75) * sunF * shadow;

            float back = pow(max(dot(V, -normalize(vec3(sunDir.x, 0.1, sunDir.z))), 0.0), 3.0);
            float wakeSSS = clamp(wakeWaveH * 2.5, 0.0, 0.8);
            body += mix(shallow, vec3(0.08, 0.52, 0.44), 0.45) * (back * lit + wakeSSS * 0.6) * 0.55 * sunF;
            body = mix(body, shallow * sunF, clamp(wakeFoam * 0.45, 0.0, 0.45));

            // ── SKY REFLECTION & COMPOSITION ─────────────────────────
            vec3 col = mix(body, oceanSkyFast(R, sunDir, uWaterSkyColor), clamp(f, 0.0, 1.0));

            // ── SPECULAR HIGHLIGHT (Silky smooth dual lobe ocean specular - tanpa facet/grid) ──
            vec3 H = normalize(sunDir + V);
            float NdotH = max(dot(N, H), 0.0);
            float specVis = smoothstep(-0.05, 0.2, NdotL);
            float spec = (pow(NdotH, 180.0) * 3.5 + pow(NdotH, 32.0) * 0.35) * specVis;

            // ── MULTI-LAYER FOAM (crest foam + wake foam) ──
            float pattern = wakeFoamPattern(q * 1.5, uTime);
            float fineBubbles = onoise(q * 14.0);
            float combinedFoam = max(vCrestFoam * 0.9, wakeFoam);
            float subFoam  = smoothstep(0.24, 0.75, combinedFoam * (0.60 + 0.40 * pattern));
            float coreFoam = smoothstep(0.48, 0.88, combinedFoam * (0.65 + 0.35 * pattern) * (0.70 + 0.30 * fineBubbles));

            col += uSunColor * spec * (1.0 - subFoam * 0.85);

            vec3 underFoamCol = mix(shallow, vec3(0.50, 0.82, 0.88), 0.55) * sunF * (0.7 + 0.3 * shadow);
            vec3 topFoamCol   = mix(uWaterFoamColor, vec3(1.0), 0.40) * (0.60 + 0.40 * sunF) * (0.70 + 0.30 * shadow);
            col = mix(col, underFoamCol, subFoam * 0.55);
            col = mix(col, topFoamCol, coreFoam * 0.90);

            // ── SHORELINE FOAM & SWASH (Hanya pada pantai sculpt tanah/batu di dalam pulau, abaikan batas canvas) ────────
            float effDepth = contactDepth;
            float distToCanvasBorder = min(min(baseUV.x, 1.0 - baseUV.x), min(baseUV.y, 1.0 - baseUV.y)) * uGroundSize;
            float isNearCanvasBorder = 1.0 - smoothstep(0.0, 1.5, distToCanvasBorder);

            // Jika air menyentuh tepi batas canvas (terhubung ke laut luar), abaikan batas canvas (bukan bibir pantai!)
            float dDepth = clamp(effDepth / 0.55, 0.0, 1.0);
            float dMask = mix(clamp((dynamicMask - 0.010) / 0.35, 0.0, 1.0), 1.0, isNearCanvasBorder);
            float shoreDist = min(dDepth, dMask);
            float shoreZone = (1.0 - shoreDist) * (1.0 - isNearCanvasBorder);

            // 2. Ombak bibir pantai (swash & backwash) berirama alami menyapu lereng sculpt tanah
            float swashPhase = uTime * 2.2 * uSpeed - shoreDist * 12.0 + onoise(q * 1.4) * 2.5;
            float waveSwash = sin(swashPhase);
            float waveCrest = smoothstep(0.20, 0.75, waveSwash);

            // 3. Lapisan buih bibir pantai & garis kontak presisi terhadap batu/tanah
            float swashLip = waveCrest * smoothstep(0.42, 0.02, shoreDist) * 1.35;
            float backwashSuds = exp(-shoreDist * 9.0) * 0.70;
            float contactEdge = smoothstep(0.08, 0.00, effDepth) * 0.88;
            float foamBand = clamp(swashLip + backwashSuds + contactEdge, 0.0, 1.0);

            // 4. Pola buih lembut alami (Soft Aerated Froth & Micro-bubbles - bukan garis retakan)
            vec2 foamUV = q * 3.0;
            vec2 fWarp = vec2(onoise(foamUV * 0.6 + uTime * 0.10), onoise(foamUV * 0.6 - uTime * 0.08 + 3.1));
            vec2 pCell = foamUV + (fWarp - 0.5) * 0.85;

            float nMain = onoise(pCell * 2.2);
            float nSub  = onoise(om2 * pCell * 4.6 - uTime * 0.16);
            float nMicro = onoise(q * 12.0 + fWarp * 1.6);
            float naturalFroth = nMain * 0.50 + nSub * 0.32 + nMicro * 0.18;
            float softShorePattern = smoothstep(0.18, 0.72, naturalFroth);

            // 5. Shoreline foam alami menyatu lembut dengan kontak tepi
            float shorelineFoam = smoothstep(0.10, 0.60, foamBand * (0.50 + 0.50 * softShorePattern + contactEdge * 0.35)) * shoreZone;

            // 6. Rona kristal toska-aquamarine sangat cerah dan bercahaya di dekat dataran & objek 3D
            vec3 luminousShoreCol = vec3(0.22, 0.98, 0.92) * (0.88 + 0.35 * sunF);
            vec3 crystalShallowCol = mix(luminousShoreCol, shallow * (1.18 + 0.25 * sunF), 0.28);
            float gradFactor = smoothstep(0.02, 0.95, shoreZone);
            col = mix(col, crystalShallowCol, gradFactor * 0.92);

            // 7. Pewarnaan busa berbayang lembut & berkilau di puncak terkena sinar matahari
            vec3 foamPeakCol = mix(uWaterFoamColor, vec3(1.0), 0.55) * (0.88 + 0.12 * sunF);
            vec3 foamBodyCol = mix(crystalShallowCol, vec3(0.80, 0.94, 0.98), 0.65) * (0.80 + 0.20 * sunF);
            vec3 finalShoreFoamCol = mix(foamBodyCol, foamPeakCol, smoothstep(0.12, 0.65, shorelineFoam));
            col = mix(col, finalShoreFoamCol, shorelineFoam * 0.96);

            // ── ACES TONEMAPPING & GAMMA (Harmonis pada air, specular, dan busa pantai) ───
            col = aces(col * 0.95);

            // 8. Transparansi dinamis jernih kristal di dekat dataran & objek 3D
            // Sangat bening di tepi sehingga kontur batu/tanah terlihat jelas, berangsur pekat di perairan dalam
            float maskAlpha = smoothstep(0.005, 0.35, dynamicMask);
            float depthClarity = mix(0.48, 0.92, smoothstep(0.0, 0.85, contactDepth));
            float baseAlpha = maskAlpha * depthClarity;

            // Buih ombak pantai berkilau di atas air transparan tanpa pernah melubangi air
            float edgeAlpha = clamp(baseAlpha + shorelineFoam * 0.88, 0.0, 1.0);

            gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)) * edgeAlpha, edgeAlpha);
        }
    `
});

const waterMesh = new THREE.Mesh(waterGeo, waterMat);
waterMesh.position.y = -0.4; // Sama dengan waterCurrentLevel bawaan di bawah
waterMesh.renderOrder = 2;
waterMesh.receiveShadow = true; // Menerima bayangan dari pohon, bebatuan, dan karakter rubah
scene.add(waterMesh);

// ── PASS PENYERAPAN (tekstur realistis) ──
// Blending biasa hanya bisa meredupkan latar secara rata. Air sungguhan menyerap merah jauh lebih cepat
// daripada hijau-biru (Beer-Lambert), jadi dasar dangkal tampak toska dan yang dalam biru. Pass murah ini
// mengalikan latar dengan transmitansi per kanal sebelum shader air menambahkan pantulan, hamburan, dan buih.
const waterAbsorbMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
    // Berbagi objek uniform air (waktu, ombak, mask, kedalaman) kecuali uniform lampu & bayangan:
    // material ini tidak memakai lampu, dan ikut membawa uniform bayangan membuat three.js sesekali
    // mengunggah data bayangan yang belum terisi.
    uniforms: Object.fromEntries(Object.entries(waterMat.uniforms).filter(([key]) => !(key in THREE.UniformsLib.lights))),
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
    vertexShader: waterMat.vertexShader
        .replace('#include <shadowmap_pars_vertex>', '')
        .replace('#include <shadowmap_vertex>', ''),
    fragmentShader: `
        #include <common>
        #include <packing>

        uniform float uTime, uAmp, uSpeed, uChop;
        uniform sampler2D uWaterMask;
        uniform sampler2D uSceneDepth;
        uniform float uDepthMix;
        uniform sampler2D uTerrainHeightMap;
        uniform vec2  uResolution;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform float uGroundSize;
        uniform vec3  uSunDir;
        uniform vec3  uSunColor;

        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vH;
        varying float vCrestFoam;
        varying vec2 vBaseUV;

        ${oceanCommonGLSL}
        ${realOceanGLSL}

        void main() {
            if (uWaterStyle < 0.5) discard;
            // Mask identik dengan shader air (tepi harus berimpit persis)
            vec2 baseUV = vBaseUV;
            if (baseUV.x < 0.0 || baseUV.x > 1.0 || baseUV.y < 0.0 || baseUV.y > 1.0) discard;
            vec4 rawSample = texture2D(uWaterMask, baseUV);
            if (max(rawSample.r, rawSample.a) <= 0.005) discard;
            vec2 orgWarp = vec2(
                onoise(vWorldPos.xz * 0.45 + uTime * 0.12) - 0.5,
                onoise(vWorldPos.zx * 0.45 - uTime * 0.10) - 0.5
            ) * (1.6 / uGroundSize);
            vec2 smoothUV = clamp(baseUV + orgWarp, 0.0, 1.0);
            float texel = 1.0 / 1024.0;
            float maskVal = texture2D(uWaterMask, smoothUV).r * 0.40
                + (texture2D(uWaterMask, smoothUV + vec2(texel, 0.0)).r + texture2D(uWaterMask, smoothUV - vec2(texel, 0.0)).r
                 + texture2D(uWaterMask, smoothUV + vec2(0.0, texel)).r + texture2D(uWaterMask, smoothUV - vec2(0.0, texel)).r) * 0.15;
            if (maskVal <= 0.005) discard;
            float shoreEdgeFactor = smoothstep(0.005, 0.08, maskVal) * smoothstep(0.40, 0.10, maskVal);
            float tideWave = sin(uTime * 1.8 * uSpeed - maskVal * 18.0 + onoise(vWorldPos.xz * 0.7) * 3.2);
            float dynamicMask = clamp(maskVal + tideWave * 0.032 * clamp(uAmp, 0.0, 1.2) * shoreEdgeFactor, 0.0, 1.0);
            if (dynamicMask <= 0.005) discard;

            float terrainH = sampleTerrainHeightSmooth(uTerrainHeightMap, baseUV, float(${terrainGridStride}));
            float waterDepth = vH - terrainH;
            if (waterDepth < -0.05) discard;

            // Panjang lintasan cahaya di dalam air: dari depth buffer (batu, tanah, objek), atau kedalaman tegak
            vec2 screenUV = gl_FragCoord.xy / uResolution;
            float sceneDepthRaw = texture2D(uSceneDepth, screenUV).r;
            float vertDepth = max(0.0, waterDepth);
            float bufferDepth = vertDepth;
            if (sceneDepthRaw > 0.0001 && sceneDepthRaw < 0.9999) {
                float sceneViewZ = perspectiveDepthToViewZ(sceneDepthRaw, uCameraNear, uCameraFar);
                float waterViewZ = perspectiveDepthToViewZ(gl_FragCoord.z, uCameraNear, uCameraFar);
                float depthDiff = waterViewZ - sceneViewZ;
                if (depthDiff >= -0.05) bufferDepth = mix(bufferDepth, min(bufferDepth, max(0.0, depthDiff)), uDepthMix);
            }

            vec3 V = normalize(cameraPosition - vWorldPos);
            vec3 Ng = normalize(vNormal);
            float F = 0.02 + 0.98 * pow(1.0 - max(dot(Ng, V), 0.0), 5.0);
            vec3 T = exp(-roSigma() * min(roPath(vertDepth, bufferDepth, V, Ng), 80.0) * 1.35);
            float maskAlpha = smoothstep(0.005, 0.35, dynamicMask);
            // Latar di framebuffer berada di sRGB: (latar * T)^(1/2.2) = latar^(1/2.2) * T^(1/2.2)
            gl_FragColor = vec4(mix(vec3(1.0), pow((1.0 - F) * T, vec3(1.0 / 2.2)), maskAlpha), 1.0);
        }
    `
});
const waterAbsorbMesh = new THREE.Mesh(waterGeo, waterAbsorbMat);
waterAbsorbMesh.renderOrder = 1.9;   // Sebelum air (2): latar diredam dulu, baru cahaya air ditambahkan
waterAbsorbMesh.visible = false;
waterAbsorbMesh.frustumCulled = false;
scene.add(waterAbsorbMesh);

// ============================================================
// PARTIKEL PERCIKAN AIR / WATER SPLASH SYSTEM (100% ocean.html)
// ============================================================
const SPLASH_PARTICLE_COUNT = 260;
const splashGeo = new THREE.BufferGeometry();
const splashPos = new Float32Array(SPLASH_PARTICLE_COUNT * 3);
const splashScale = new Float32Array(SPLASH_PARTICLE_COUNT);
const splashData = [];
for (let i = 0; i < SPLASH_PARTICLE_COUNT; i++) {
    splashPos[i * 3 + 1] = -999;
    splashScale[i] = 0;
    splashData.push({ vel: new THREE.Vector3(), life: 0, maxLife: 1 });
}
splashGeo.setAttribute('position', new THREE.BufferAttribute(splashPos, 3));
splashGeo.setAttribute('aScale', new THREE.BufferAttribute(splashScale, 1));

const splashSystem = new THREE.Points(splashGeo, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
        attribute float aScale;
        varying float vAlpha;
        void main(){
            vAlpha = clamp(aScale, 0.0, 1.0);
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = aScale * (140.0 / -mvPos.z);
            gl_Position = projectionMatrix * mvPos;
        }`,
    fragmentShader: `
        varying float vAlpha;
        void main(){
            vec2 c = gl_PointCoord - 0.5;
            float r = dot(c, c);
            if(r > 0.25) discard;
            float a = pow(1.0 - r * 4.0, 1.5) * vAlpha * 0.75;
            gl_FragColor = vec4(0.92, 0.97, 1.0, a);
        }`
}));
splashSystem.frustumCulled = false;
scene.add(splashSystem);

let splashCursor = 0;
function spawnSplash(origin, count = 30, power = 1.0, forwardDir = null) {
    if (!origin) return;
    for (let i = 0; i < count; i++) {
        const p = splashData[splashCursor];
        const idx = splashCursor * 3;
        const angle = Math.random() * Math.PI * 2;
        const spread = (0.4 + Math.random() * 1.5) * power;
        splashPos[idx] = origin.x + (Math.random() - 0.5) * 0.8;
        splashPos[idx + 1] = origin.y + 0.12;
        splashPos[idx + 2] = origin.z + (Math.random() - 0.5) * 0.8;
        const fwdX = forwardDir ? forwardDir.x * 2.0 : 0;
        const fwdZ = forwardDir ? forwardDir.z * 2.0 : 0;
        p.vel.set(
            Math.cos(angle) * spread + fwdX,
            (2.2 + Math.random() * 4.0) * power,
            Math.sin(angle) * spread + fwdZ
        );
        p.life = 0.01;
        p.maxLife = 0.4 + Math.random() * 0.4;
        splashCursor = (splashCursor + 1) % SPLASH_PARTICLE_COUNT;
    }
}

// ── FUNGSI SAMPLING GELOMBANG DI CPU (100% ocean.html) ────────
function getWaterWaveHeightAndNormal(x, z, time) {
    const amp = (waterMat && waterMat.uniforms && waterMat.uniforms.uAmp) ? waterMat.uniforms.uAmp.value : 0.70;
    const speed = (waterMat && waterMat.uniforms && waterMat.uniforms.uSpeed) ? waterMat.uniforms.uSpeed.value : 1.00;
    const chop = (waterMat && waterMat.uniforms && waterMat.uniforms.uChop) ? waterMat.uniforms.uChop.value : 0.80;
    const t = (typeof time === 'number') ? time : ((waterMat && waterMat.uniforms && waterMat.uniforms.uTime) ? waterMat.uniforms.uTime.value : 0);
    let py = 0, nx = 0, ny = 1, nz = 0;
    const S = chop * 0.9 / 9.0 * Math.min(Math.max(amp, 0.0), 1.2);
    for (let i = 0; i < 9; i++) {
        const fi = i;
        const a = 0.5 + Math.sin(fi * 12.9898 + 1.3) * 0.85;
        const dx = Math.cos(a), dz = Math.sin(a);
        const L = 95.0 * Math.pow(0.64, fi), k = 6.28318 / L;
        const A = amp * L * 0.014;
        const ph = (dx * x + dz * z) * k + t * Math.sqrt(9.8 * k) * speed + fi * 1.7;
        const s = Math.sin(ph), c = Math.cos(ph);
        py += A * s;
        nx -= dx * k * A * c;
        nz -= dz * k * A * c;
        ny -= S * s;
    }
    const len = Math.hypot(nx, ny, nz) || 1;
    return { y: py, normal: new THREE.Vector3(nx / len, ny / len, nz / len) };
}

// Cek apakah koordinat dunia berada di area kuas air yang aktif
function isWaterAtWorld(worldX, worldZ) {
    if (typeof isOuterOceanEnabled !== 'undefined' && isOuterOceanEnabled && (Math.abs(worldX) >= 39.8 || Math.abs(worldZ) >= 39.8)) {
        return true;
    }
    const halfSize = waterGroundSize / 2;
    const normX = (worldX + halfSize) / waterGroundSize;
    const normZ = (worldZ + halfSize) / waterGroundSize;
    if (normX < 0 || normX > 1 || normZ < 0 || normZ > 1) return false;
    const px = Math.min(waterMaskResolution - 1, Math.max(0, Math.floor(normX * waterMaskResolution)));
    const py = Math.min(waterMaskResolution - 1, Math.max(0, Math.floor(normZ * waterMaskResolution)));
    try {
        const p = waterCtx.getImageData(px, py, 1, 1).data;
        return (p[0] > 15 || p[3] > 15);
    } catch (e) {
        return false;
    }
}

// Trigger riak hantaman air (impact ripple)
function triggerWaterImpactRipple(x, z, intensity = 1.4) {
    const t = (waterMat && waterMat.uniforms && waterMat.uniforms.uTime) ? waterMat.uniforms.uTime.value : 0;
    oceanTrailPos[oceanTrailIdx].set(x, z, t, intensity);
    oceanTrailDir[oceanTrailIdx].set(0, 1);
    oceanTrailIdx = (oceanTrailIdx + 1) % OCEAN_TRAIL_MAX;
    if (waterMat && waterMat.uniforms && waterMat.uniforms.uOceanTrailPos) {
        waterMat.uniforms.uOceanTrailPos.value = oceanTrailPos;
    }
}

// Bidang geometri air dipertahankan sebagai bidang datar horizontal (flat lake/ocean plane)
// Tidak melengkung mengikuti bentuk scrup/bukit landscape.
function resetWaterGeometryToFlat() {
    if (!waterGeo) return;
    const pos = waterGeo.attributes.position;
    if (!pos) return;
    const half = waterGroundSize / 2;
    const segs = waterSegments;
    let idx = 0;
    for (let iy = 0; iy <= segs; iy++) {
        const z = (iy / segs) * waterGroundSize - half;
        for (let ix = 0; ix <= segs; ix++) {
            const x = (ix / segs) * waterGroundSize - half;
            pos.setXYZ(idx, x, 0.0, z);
            idx++;
        }
    }
    pos.needsUpdate = true;
    waterGeo.computeVertexNormals();
}

// Kompatibilitas panggilan dari brush.js, history.js, dan map-storage.js
// Air tetap horizontal murni dan tidak dibengkokkan oleh lekukan bukit/sculpt
function syncWaterGeometryWithTerrain() {
    // No-op: Sengaja dibiarkan datar horizontal alami (tidak terdistorsi oleh bentuk sculpt tanah)
}

// Inisialisasi awal memastikan bidang air datar sempurna
resetWaterGeometryToFlat();

// State kuas air & interpolasi goresan halus
let waterCurrentLevel = -0.4; // Bawaan Studio sedikit di bawah tanah datar
let hasAnyWaterDrawn = false;
let lastStrokePoint = null;

// Menggambar satu titik radial halus pada canvas mask
function drawWaterDot(worldX, worldZ, radius, mode) {
    const halfSize = waterGroundSize / 2;
    const normX = (worldX + halfSize) / waterGroundSize;
    const normZ = (worldZ + halfSize) / waterGroundSize;

    if (normX < -0.1 || normX > 1.1 || normZ < -0.1 || normZ > 1.1) return;

    const cx = normX * waterMaskResolution;
    const cy = normZ * waterMaskResolution;
    const pixelRadius = Math.max(3, (radius / waterGroundSize) * waterMaskResolution);

    if (mode === 'paint') {
        const grad = waterCtx.createRadialGradient(cx, cy, 0, cx, cy, pixelRadius);
        grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
        grad.addColorStop(0.60, 'rgba(255, 255, 255, 0.98)');
        grad.addColorStop(0.82, 'rgba(255, 255, 255, 0.52)');
        grad.addColorStop(0.95, 'rgba(255, 255, 255, 0.12)');
        grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');

        waterCtx.globalCompositeOperation = 'source-over';
        waterCtx.fillStyle = grad;
        waterCtx.beginPath();
        waterCtx.arc(cx, cy, pixelRadius, 0, Math.PI * 2);
        waterCtx.fill();

        hasAnyWaterDrawn = true;
    } else {
        const grad = waterCtx.createRadialGradient(cx, cy, 0, cx, cy, pixelRadius);
        grad.addColorStop(0.0, 'rgba(0, 0, 0, 1.0)');
        grad.addColorStop(0.60, 'rgba(0, 0, 0, 0.98)');
        grad.addColorStop(0.82, 'rgba(0, 0, 0, 0.52)');
        grad.addColorStop(0.95, 'rgba(0, 0, 0, 0.12)');
        grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');

        waterCtx.globalCompositeOperation = 'destination-out';
        waterCtx.fillStyle = grad;
        waterCtx.beginPath();
        waterCtx.arc(cx, cy, pixelRadius, 0, Math.PI * 2);
        waterCtx.fill();
    }
}

// Menggambar jalur goresan air dengan interpolasi kontinu (mencegah tepi bergerigi/kasar)
function paintWaterAt(hitPoint, radius, mode = 'paint') {
    if (!hitPoint) return;

    if (!lastStrokePoint) {
        lastStrokePoint = new THREE.Vector2(hitPoint.x, hitPoint.z);
        drawWaterDot(hitPoint.x, hitPoint.z, radius, mode);
    } else {
        const dist = Math.hypot(hitPoint.x - lastStrokePoint.x, hitPoint.z - lastStrokePoint.z);
        // Step interpolasi rapat (8% dari radius kuas) agar garis sapuan mulus tanpa patahan atau pixelated
        const stepDist = Math.max(0.08, radius * 0.08);
        const steps = Math.max(1, Math.ceil(dist / stepDist));

        for (let i = 1; i <= steps; i++) {
            const t = i / steps;
            const ix = lastStrokePoint.x + (hitPoint.x - lastStrokePoint.x) * t;
            const iz = lastStrokePoint.z + (hitPoint.z - lastStrokePoint.z) * t;
            drawWaterDot(ix, iz, radius, mode);
        }

        lastStrokePoint.set(hitPoint.x, hitPoint.z);
    }

    if (mode === 'paint' && typeof removeGrassInRadius === 'function') {
        removeGrassInRadius(hitPoint, radius * 0.9);
    }

    waterMaskTexture.needsUpdate = true;
}

// Reset titik goresan saat mouse dilepas
function resetWaterStroke() {
    lastStrokePoint = null;
}

// Menghapus seluruh genangan air di map
function clearAllWater() {
    waterCtx.globalCompositeOperation = 'source-over';
    waterCtx.clearRect(0, 0, waterMaskResolution, waterMaskResolution);
    waterMaskTexture.needsUpdate = true;
    hasAnyWaterDrawn = false;
    lastStrokePoint = null;
}

// Mengatur ketinggian permukaan air (Water Level Y)
function setWaterLevel(y) {
    waterCurrentLevel = y;
    waterMesh.position.y = y;
    if (waterMat.uniforms.uWaterLevelY) waterMat.uniforms.uWaterLevelY.value = y;
    if (outerOceanMesh) {
        outerOceanMesh.position.y = y;
    }
    if (typeof groundMat !== 'undefined' && groundMat && groundMat.userData && groundMat.userData.shader && groundMat.userData.shader.uniforms) {
        if (groundMat.userData.shader.uniforms.uGroundWaterLevel) {
            groundMat.userData.shader.uniforms.uGroundWaterLevel.value = y;
        }
    }
}

// Variable state untuk kontrol matahari ocean
let oceanSunDeg = 22;
let oceanSunManual = false; // Default: sinkron realtime mengikuti matahari in-game

// Mengatur sudut elevasi matahari secara manual
function setOceanSunAngle(deg) {
    oceanSunDeg = deg;
    oceanSunManual = true;
    const el = THREE.MathUtils.degToRad(deg);
    const dir = new THREE.Vector3(
        Math.cos(el) * 0.5,
        Math.sin(el),
        -Math.cos(el) * 0.85
    ).normalize();
    if (waterMat && waterMat.uniforms && waterMat.uniforms.uSunDir) {
        waterMat.uniforms.uSunDir.value.copy(dir);
    }
}

// Mengatur parameter dinamis gelombang air (Tinggi / uAmp, Kecepatan / uSpeed, Chop / uChop, Sudut Matahari / sun)
function setWaterParam(param, val) {
    if (!waterMat || !waterMat.uniforms) return;
    const num = parseFloat(val);
    if (param === 'uAmp' && waterMat.uniforms.uAmp) {
        waterMat.uniforms.uAmp.value = num;
    } else if (param === 'uSpeed' && waterMat.uniforms.uSpeed) {
        waterMat.uniforms.uSpeed.value = num;
    } else if (param === 'uChop' && waterMat.uniforms.uChop) {
        waterMat.uniforms.uChop.value = num;
    } else if (param === 'sun' || param === 'uSun') {
        setOceanSunAngle(num);
    } else if (waterMat.uniforms[param]) {
        waterMat.uniforms[param].value = (typeof val === 'number') ? num : val;
    }
}

// ============================================================
// OUTER OCEAN & ISLAND CLIFF SYSTEM
// Menjadikan kanvas tampak seperti pulau alami di tengah samudra
// Menggunakan Ocean Engine yang sama + Dinding Tebing Pantai
// ============================================================
// ── TEKSTUR AIR (opsi di panel Brush Air) ──
// classic: toska stilistik (bawaan lama), ocean: laut lepas realistis, lagoon: laguna tropis realistis
const WATER_STYLES = { classic: 0, ocean: 1, lagoon: 2 };
let currentWaterStyle = 'classic';
function setWaterStyle(style) {
    if (!(style in WATER_STYLES)) style = 'classic';
    currentWaterStyle = style;
    if (style !== 'classic') ensureWaterNormalTexture();
    if (waterMat && waterMat.uniforms && waterMat.uniforms.uWaterStyle) waterMat.uniforms.uWaterStyle.value = WATER_STYLES[style];
    waterAbsorbMesh.visible = style !== 'classic' && waterMesh.visible;
    const select = document.getElementById('select-water-style');
    if (select && select.value !== style) select.value = style;
    if (typeof window.refreshWaterStyleHint === 'function') window.refreshWaterStyleHint();
}
function getWaterStyle() {
    return currentWaterStyle;
}
window.setWaterStyle = setWaterStyle;
window.getWaterStyle = getWaterStyle;

let outerOceanMesh = null;
let islandCliffMesh = null;
let isOuterOceanEnabled = true;

function createOuterOceanGeometry(islandHalf, outerHalf, numRings, segmentsPerSide) {
    const N = segmentsPerSide;
    const vertsPerRing = 4 * N;
    const totalVerts = (numRings + 1) * vertsPerRing;
    const totalQuads = numRings * vertsPerRing;
    const totalTris = totalQuads * 2;

    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const indices = new Uint32Array(totalTris * 3);

    let vIdx = 0;
    for (let r = 0; r <= numRings; r++) {
        const t = r / numRings;
        // Non-linear: kerapatan sangat rapat di tepi pulau (0.8m) menyebar mulus ke cakrawala luar (450m)
        const S = islandHalf + (outerHalf - islandHalf) * Math.pow(t, 1.85);

        for (let side = 0; side < 4; side++) {
            for (let i = 0; i < N; i++) {
                const frac = i / N;
                let x = 0, z = 0;
                if (side === 0) {
                    x = -S + (2 * S) * frac;
                    z = -S;
                } else if (side === 1) {
                    x = S;
                    z = -S + (2 * S) * frac;
                } else if (side === 2) {
                    x = S - (2 * S) * frac;
                    z = S;
                } else if (side === 3) {
                    x = -S;
                    z = S - (2 * S) * frac;
                }

                positions[vIdx * 3]     = x;
                positions[vIdx * 3 + 1] = 0.0;
                positions[vIdx * 3 + 2] = z;

                normals[vIdx * 3]       = 0.0;
                normals[vIdx * 3 + 1]   = 1.0;
                normals[vIdx * 3 + 2]   = 0.0;

                uvs[vIdx * 2]     = (x / (2 * outerHalf)) + 0.5;
                uvs[vIdx * 2 + 1] = (z / (2 * outerHalf)) + 0.5;

                vIdx++;
            }
        }
    }

    let iIdx = 0;
    for (let r = 0; r < numRings; r++) {
        const ringStart = r * vertsPerRing;
        const nextRingStart = (r + 1) * vertsPerRing;

        for (let k = 0; k < vertsPerRing; k++) {
            const next_k = (k + 1) % vertsPerRing;

            const v0 = ringStart + k;
            const v1 = ringStart + next_k;
            const v2 = nextRingStart + k;
            const v3 = nextRingStart + next_k;

            // 2 segitiga CCW menghadap ke atas (+Y)
            indices[iIdx++] = v0;
            indices[iIdx++] = v1;
            indices[iIdx++] = v2;

            indices[iIdx++] = v1;
            indices[iIdx++] = v3;
            indices[iIdx++] = v2;
        }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    return geo;
}

function initOuterOcean() {
    if (outerOceanMesh || typeof scene === 'undefined' || !scene) return;

    const islandHalf = (typeof waterGroundSize !== 'undefined' ? waterGroundSize : 80) / 2;
    const segsPerSide = (typeof waterSegments !== 'undefined') ? waterSegments : 100;
    // Build: laut jauh cukup lebih sedikit lingkaran; sambungannya ke air dekat tetap sama
    const outerGeo = createOuterOceanGeometry(islandHalf, 450.0, window.PANDORA_RUNTIME ? 30 : 90, segsPerSide);

    // 2. Material Lautan Luar: 100% Identik dengan Ocean Engine kanvas (Gerstner, Fox Wake, SSS, Multi-layer Foam, mdN)
    const outerMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        lights: true,
        fog: false,
        uniforms: Object.assign(
            THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
            waterMat.uniforms,
            {
                uIslandHalfSize: { value: islandHalf }
            }
        ),
        vertexShader: `
            #include <common>
            #include <shadowmap_pars_vertex>

            uniform float uTime, uAmp, uSpeed, uChop;
            uniform float uGroundSize;
            uniform float uIslandHalfSize;
            uniform vec3  uFoxPos;
            uniform vec2  uFoxDir;
            uniform float uFoxSpeed;
            uniform float uFoxSubmerge;
            uniform vec4  uOceanTrailPos[${OCEAN_TRAIL_MAX}];

            varying vec3 vWorldPos;
            varying vec3 vNormal;
            varying float vH;
            varying float vCrestFoam;
            varying vec2 vBaseUV;
            varying vec2 vBaseXZ;

            ${oceanCommonGLSL}

            void main() {
                vec4 worldPosition = modelMatrix * vec4(position, 1.0);
                vec3 p0 = worldPosition.xyz;
                vec3 p = p0;
                vec3 n = vec3(0.0, 1.0, 0.0);
                vBaseUV = vec2((p0.x + uGroundSize * 0.5) / uGroundSize, (p0.z + uGroundSize * 0.5) / uGroundSize);
                vBaseXZ = p0.xz;

                float jxx = 1.0, jzz = 1.0, jxz = 0.0;
                float S = uChop * 0.9 / 9.0 * clamp(uAmp, 0.0, 1.2);

                // 9-wave Gerstner displacement (100% dari ocean.html vertexShader - kontinu melintasi batas canvas)
                for(int i = 0; i < 9; i++){
                    float fi = float(i);
                    float a = 0.5 + sin(fi * 12.9898 + 1.3) * 0.85;
                    vec2 d = vec2(cos(a), sin(a));
                    float L = 95.0 * pow(0.64, fi), k = 6.28318 / L;
                    float A = uAmp * L * 0.014;
                    float ph = dot(d, p0.xz) * k + uTime * sqrt(9.8 * k) * uSpeed + fi * 1.7;
                    float s = sin(ph), c = cos(ph);
                    float QA = S / k;
                    p.x += QA * d.x * c;
                    p.z += QA * d.y * c;
                    p.y += A * s;
                    n.x -= d.x * k * A * c;
                    n.z -= d.y * k * A * c;
                    n.y -= S * s;
                    jxx -= S * d.x * d.x * s;
                    jzz -= S * d.y * d.y * s;
                    jxz -= S * d.x * d.y * s;
                }

                // Displacement fisik ombak & Kelvin wake di sekitar rubah
                if (uFoxPos.y > -900.0 && length(p.xz - uFoxPos.xz) < 22.0) {
                    vec2 objDir = (length(uFoxDir) > 0.001) ? normalize(uFoxDir) : vec2(0.0, 1.0);
                    vec2 objSize = vec2(0.26, 0.30);
                    p.y += hullField(p.xz, uFoxPos, objDir, objSize, uFoxSpeed, uFoxSubmerge).x + foxWakeField(p.xz, uOceanTrailPos, uTime, uFoxPos, uFoxDir, uFoxSpeed).x;
                }

                float J = jxx * jzz - jxz * jxz;
                vCrestFoam = 1.0 - smoothstep(0.12, 0.65, J);
                vH = p.y;
                vNormal = normalize((modelMatrix * vec4(n, 0.0)).xyz);
                vWorldPos = p;

                worldPosition = vec4(p, 1.0);
                vec4 mvPosition = viewMatrix * worldPosition;
                gl_Position = projectionMatrix * mvPosition;

                vec3 transformedNormal = vNormal;

                #include <shadowmap_vertex>
            }
        `,
        fragmentShader: `
            #include <common>
            #include <packing>
            #include <shadowmap_pars_fragment>

            uniform float uTime, uAmp, uSpeed, uChop;
            uniform sampler2D uSceneDepth;
            uniform float uDepthMix;
            uniform vec2  uResolution;
            uniform float uCameraNear;
            uniform float uCameraFar;
            uniform float uGroundSize;
            uniform float uIslandHalfSize;
            uniform vec3  uFoxPos;
            uniform vec2  uFoxDir;
            uniform float uFoxSpeed;
            uniform float uFoxMoving;
            uniform float uFoxSubmerge;
            uniform vec3  uSunDir;
            uniform vec3  uSunColor;
            uniform vec3  uWaterDeepColor;
            uniform vec3  uWaterShallowColor;
            uniform vec3  uWaterSkyColor;
            uniform vec3  uWaterFoamColor;
            uniform vec4  uOceanTrailPos[${OCEAN_TRAIL_MAX}];

            varying vec3 vWorldPos;
            varying vec3 vNormal;
            varying float vH;
            varying float vCrestFoam;
            varying vec2 vBaseUV;
            varying vec2 vBaseXZ;

            ${oceanCommonGLSL}
            ${realOceanGLSL}

            void main() {
                // Jarak ke batas pulau (canvas): 0.0 di tebing pulau, membesar ke laut lepas
                float distToIsland = max(max(abs(vBaseXZ.x), abs(vBaseXZ.y)) - uIslandHalfSize, 0.0);

                // Deteksi 3D Depth kontak fisik terhadap tebing pulau & objek 3D (batu/karang)
                vec2 screenUV = gl_FragCoord.xy / uResolution;
                float sceneDepthRaw = texture2D(uSceneDepth, screenUV).r;
                float contactDepth = 999.0;
                if (sceneDepthRaw > 0.0001 && sceneDepthRaw < 0.9999) {
                    float sceneViewZ = perspectiveDepthToViewZ(sceneDepthRaw, uCameraNear, uCameraFar);
                    float waterViewZ = perspectiveDepthToViewZ(gl_FragCoord.z, uCameraNear, uCameraFar);
                    float depthDiff = waterViewZ - sceneViewZ;
                    if (depthDiff >= -0.05) {
                        contactDepth = max(0.0, depthDiff) + (1.0 - uDepthMix) * 50.0;
                    }
                }

                // ── VIEW & GEOMETRY (100% ocean.html) ─────────────────────
                vec3 V = normalize(cameraPosition - vWorldPos);
                float dist = length(cameraPosition - vWorldPos);
                vec2 q = vWorldPos.xz;

                // ── WAKE & HULL INTERACTION (100% ocean.html) ─────────────
                float wakeFoam = 0.0, wakeWaveH = 0.0;
                vec2 wakeSlope = vec2(0.0);
                vec2 objDir = (length(uFoxDir) > 0.001) ? normalize(uFoxDir) : vec2(0.0, 1.0);
                vec2 objSize = vec2(0.26, 0.30);

                if (uFoxPos.y > -900.0 && length(q - uFoxPos.xz) < 60.0) {
                    float e = 0.1;
                    vec2 hc = hullField(q, uFoxPos, objDir, objSize, uFoxSpeed, uFoxSubmerge);
                    float hx = hullField(q + vec2(e, 0.0), uFoxPos, objDir, objSize, uFoxSpeed, uFoxSubmerge).x;
                    float hz = hullField(q + vec2(0.0, e), uFoxPos, objDir, objSize, uFoxSpeed, uFoxSubmerge).x;
                    vec4 wk = foxWakeField(q, uOceanTrailPos, uTime, uFoxPos, uFoxDir, uFoxSpeed);
                    wakeSlope = -(vec2(hx - hc.x, hz - hc.x) / e + wk.zw);
                    wakeWaveH = hc.x + wk.x;
                    wakeFoam = clamp(hc.y + wk.y, 0.0, 1.0);
                } else {
                    vec4 wk = foxWakeField(q, uOceanTrailPos, uTime, uFoxPos, uFoxDir, uFoxSpeed);
                    wakeSlope = -wk.zw;
                    wakeWaveH = wk.x;
                    wakeFoam = clamp(wk.y, 0.0, 1.0);
                }

                // ── OCEAN NORMAL (Analytical Gerstner normal + smooth isotropic capillary micro-detail) ──
                vec2 dt = (mdN(q * 0.7 + uTime * vec2(0.25, 0.10)) + mdN(q * 1.6 - uTime * vec2(0.18, -0.20))) * 0.5;
                float fade = exp(-dist * 0.014);
                float rough = 0.18 * fade + 0.20 * wakeFoam;
                // Riak halus dari normal map buatan sendiri, juga untuk tekstur Klasik (air brush & laut luar)
                vec2 nmd = roNormalDetail(q, uTime) * (0.55 * fade + 0.15) * clamp(0.5 + uAmp * 0.5, 0.4, 1.2);
                if (uRainAmount > 0.01) nmd += roRainSlope(q, uWeatherTime) * uRainAmount * fade;
                vec3 N = normalize(vNormal + vec3(wakeSlope.x * 0.85 + dt.x * rough - nmd.x, 0.0, wakeSlope.y * 0.85 + dt.y * rough - nmd.y));

                // ── FRESNEL & SUN (100% ocean.html) ──────────────────────
                vec3 R = reflect(-V, N);
                R.y = max(R.y, 0.015);
                R = normalize(R);
                float f = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);

                vec3 sunDir = normalize(uSunDir);
                float sunF = clamp(sunDir.y * 2.5, 0.15, 1.0);
                float NdotL = dot(N, sunDir);
                float waveShadow = smoothstep(-0.25, 0.35, NdotL) * 0.45 + 0.55;

                // Shadow map dari pepohonan/batu jika aktif
                float sceneShadow = 1.0;
                #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
                    sceneShadow = getShadow(
                        directionalShadowMap[0],
                        directionalLightShadows[0].shadowMapSize,
                        directionalLightShadows[0].shadowBias,
                        directionalLightShadows[0].shadowRadius,
                        vDirectionalShadowCoord[0]
                    );
                    sceneShadow = mix(0.45, 1.0, smoothstep(0.05, 0.95, sceneShadow));
                #endif

                float shadow = waveShadow * sceneShadow;

                // ── TEKSTUR AIR REALISTIS: laut luar memakai shader yang sama dengan air brush ──
                if (uWaterStyle > 0.5) {
                    // Laut lepas dalam; kontak dengan tebing pulau tetap berbuih
                    float cliffDepth = min(contactDepth, 60.0);
                    gl_FragColor = realOcean(q, V, dist, normalize(vNormal), cliffDepth, 40.0, sceneShadow,
                                             wakeSlope, wakeWaveH, wakeFoam, vCrestFoam, 1.0, 1.0, 0.0);
                    return;
                }

                // ── BODY COLOR & LIT & SSS (Mengikuti suasana: Siang, Sore, Malam) ──────
                vec3 deep    = uWaterDeepColor;
                vec3 shallow = uWaterShallowColor;
                float lit = smoothstep(-1.2 * max(uAmp, 0.05), 2.0 * max(uAmp, 0.05), vH + wakeWaveH * 1.8);
                vec3 body = mix(deep, shallow, lit * 0.75) * sunF * shadow;

                float back = pow(max(dot(V, -normalize(vec3(sunDir.x, 0.1, sunDir.z))), 0.0), 3.0);
                float wakeSSS = clamp(wakeWaveH * 2.5, 0.0, 0.8);
                body += mix(shallow, vec3(0.08, 0.52, 0.44), 0.45) * (back * lit + wakeSSS * 0.6) * 0.55 * sunF;
                body = mix(body, shallow * sunF, clamp(wakeFoam * 0.45, 0.0, 0.45));

                // ── SKY REFLECTION & COMPOSITION ─────────────────────────
                vec3 col = mix(body, oceanSkyFast(R, sunDir, uWaterSkyColor), clamp(f, 0.0, 1.0));

                // ── SPECULAR HIGHLIGHT (Silky smooth dual lobe ocean specular - tanpa facet/grid) ──
                vec3 H = normalize(sunDir + V);
                float NdotH = max(dot(N, H), 0.0);
                float specVis = smoothstep(-0.05, 0.2, NdotL);
                float spec = (pow(NdotH, 180.0) * 3.5 + pow(NdotH, 32.0) * 0.35) * specVis;

                // ── MULTI-LAYER FOAM (crest foam + wake foam) ──
                float pattern = wakeFoamPattern(q * 1.5, uTime);
                float fineBubbles = onoise(q * 14.0);
                float combinedFoam = max(vCrestFoam * 0.9, wakeFoam);
                float subFoam  = smoothstep(0.24, 0.75, combinedFoam * (0.60 + 0.40 * pattern));
                float coreFoam = smoothstep(0.48, 0.88, combinedFoam * (0.65 + 0.35 * pattern) * (0.70 + 0.30 * fineBubbles));

                col += uSunColor * spec * (1.0 - subFoam * 0.85);

                vec3 underFoamCol = mix(shallow, vec3(0.50, 0.82, 0.88), 0.55) * sunF * (0.7 + 0.3 * shadow);
                vec3 topFoamCol   = mix(uWaterFoamColor, vec3(1.0), 0.40) * (0.60 + 0.40 * sunF) * (0.70 + 0.30 * shadow);
                col = mix(col, underFoamCol, subFoam * 0.55);
                col = mix(col, topFoamCol, coreFoam * 0.90);

                // ── ACES TONEMAPPING & GAMMA (Harmonis pada air dan specular) ───
                col = aces(col * 0.95);

                gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
            }
        `,
        side: THREE.DoubleSide,
        // Sama dengan air brush: rgb premultiplied (klasik selalu alpha 1, jadi tidak berubah)
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor
    });

    outerOceanMesh = new THREE.Mesh(outerGeo, outerMat);
    outerOceanMesh.position.y = (typeof waterCurrentLevel === 'number') ? waterCurrentLevel : 0.0;
    outerOceanMesh.renderOrder = 2;
    scene.add(outerOceanMesh);

    // 3. Dinding Tebing Pantai Pulau (Island Cliff Skirt)
    createIslandCliffSkirt();
}

function createIslandCliffSkirt() {
    if (islandCliffMesh || typeof groundGeo === 'undefined' || !groundGeo) return;

    const segs = (typeof groundSegments !== 'undefined') ? groundSegments : 100;
    const stride = segs + 1;
    const vertCount = (segs + 1) * 2 * 4;

    const cliffGeo = new THREE.BufferGeometry();
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const indices = [];

    let vIdx = 0;
    function addEdge(getGroundVertexIdx, normalVec) {
        const startV = vIdx;
        for (let i = 0; i <= segs; i++) {
            const gIdx = getGroundVertexIdx(i);
            const gx = groundGeo.attributes.position.getX(gIdx);
            const gy = groundGeo.attributes.position.getY(gIdx);
            const gz = groundGeo.attributes.position.getZ(gIdx);

            // Warna tebing atas sinkron dengan warna tanah/rumput terrain di tepian
            let tr = 0.38, tg = 0.33, tb = 0.27;
            if (groundGeo.attributes.color) {
                tr = groundGeo.attributes.color.getX(gIdx);
                tg = groundGeo.attributes.color.getY(gIdx);
                tb = groundGeo.attributes.color.getZ(gIdx);
            }

            // Vertex atas (mengikuti tinggi tanah pulau & warna tanah tepi)
            positions[vIdx * 3]     = gx;
            positions[vIdx * 3 + 1] = gy;
            positions[vIdx * 3 + 2] = gz;
            normals[vIdx * 3]       = normalVec.x;
            normals[vIdx * 3 + 1]   = normalVec.y;
            normals[vIdx * 3 + 2]   = normalVec.z;
            colors[vIdx * 3]        = tr;
            colors[vIdx * 3 + 1]    = tg;
            colors[vIdx * 3 + 2]    = tb;
            vIdx++;

            // Vertex bawah (menembus ke dasar laut, warna batu gelap alami)
            positions[vIdx * 3]     = gx;
            positions[vIdx * 3 + 1] = -18.0;
            positions[vIdx * 3 + 2] = gz;
            normals[vIdx * 3]       = normalVec.x;
            normals[vIdx * 3 + 1]   = normalVec.y;
            normals[vIdx * 3 + 2]   = normalVec.z;
            colors[vIdx * 3]        = tr * 0.35;
            colors[vIdx * 3 + 1]    = tg * 0.35;
            colors[vIdx * 3 + 2]    = tb * 0.35;
            vIdx++;

            if (i < segs) {
                const base = startV + i * 2;
                indices.push(base, base + 1, base + 2);
                indices.push(base + 2, base + 1, base + 3);
            }
        }
    }

    // Sisi Utara (z = -half)
    addEdge(i => i, new THREE.Vector3(0, 0, -1));
    // Sisi Selatan (z = +half)
    addEdge(i => segs * stride + (segs - i), new THREE.Vector3(0, 0, 1));
    // Sisi Barat (x = -half)
    addEdge(i => (segs - i) * stride, new THREE.Vector3(-1, 0, 0));
    // Sisi Timur (x = +half)
    addEdge(i => i * stride + segs, new THREE.Vector3(1, 0, 0));

    cliffGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    cliffGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    cliffGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    cliffGeo.setIndex(indices);

    const cliffMat = new THREE.MeshToonMaterial({
        vertexColors: true,
        side: THREE.DoubleSide
    });

    islandCliffMesh = new THREE.Mesh(cliffGeo, cliffMat);
    islandCliffMesh.receiveShadow = true;
    scene.add(islandCliffMesh);
}

function syncIslandCliffSkirt() {
    if (!islandCliffMesh || typeof groundGeo === 'undefined' || !groundGeo) return;
    const segs = (typeof groundSegments !== 'undefined') ? groundSegments : 100;
    const stride = segs + 1;
    const cliffPos = islandCliffMesh.geometry.attributes.position;
    const cliffCol = islandCliffMesh.geometry.attributes.color;
    const groundPos = groundGeo.attributes.position;
    const groundCol = groundGeo.attributes.color;

    let vIdx = 0;
    function updateEdge(getGroundVertexIdx) {
        for (let i = 0; i <= segs; i++) {
            const gIdx = getGroundVertexIdx(i);
            const gy = groundPos.getY(gIdx);
            cliffPos.setY(vIdx * 2, gy);

            if (groundCol && cliffCol) {
                const tr = groundCol.getX(gIdx);
                const tg = groundCol.getY(gIdx);
                const tb = groundCol.getZ(gIdx);
                cliffCol.setXYZ(vIdx * 2, tr, tg, tb);
                cliffCol.setXYZ(vIdx * 2 + 1, tr * 0.35, tg * 0.35, tb * 0.35);
            }
            vIdx++;
        }
    }

    updateEdge(i => i);
    updateEdge(i => segs * stride + (segs - i));
    updateEdge(i => (segs - i) * stride);
    updateEdge(i => i * stride + segs);

    cliffPos.needsUpdate = true;
    if (cliffCol) cliffCol.needsUpdate = true;
}

function setOuterOceanEnabled(enabled) {
    isOuterOceanEnabled = !!enabled;
    if (outerOceanMesh) outerOceanMesh.visible = isOuterOceanEnabled;
    if (islandCliffMesh) islandCliffMesh.visible = isOuterOceanEnabled;
    // Tanpa lautan: dataran polos sampai cakrawala (seperti Terra Paint)
    if (typeof setTerrainSkirtVisible === 'function') setTerrainSkirtVisible(!isOuterOceanEnabled);
}

let lastFoxPos = null;
let lastFoxCalcTime = 0;

// Update animasi shader riak air, sinkronisasi waktu, matahari & interaksi rubah
let syncedGroundVersion = -1;
function updateWater(delta, elapsedTime) {
    if (!waterMat || !waterMat.uniforms) return;
    const u = waterMat.uniforms;
    // Normal map dipakai semua tekstur air (Klasik juga); dibuat sekali saat air pertama kali diperbarui
    if (!waterNormalTexture) ensureWaterNormalTexture();

    if (outerOceanMesh && outerOceanMesh.position.y !== waterCurrentLevel) {
        outerOceanMesh.position.y = waterCurrentLevel;
    }

    // Sinkronisasi mask air ke shader tanah agar bayangan tidak ganda di area air
    if (typeof groundMat !== 'undefined' && groundMat && groundMat.userData && groundMat.userData.shader && groundMat.userData.shader.uniforms) {
        const gu = groundMat.userData.shader.uniforms;
        if (gu.uGroundWaterMask && gu.uGroundWaterMask.value !== waterMaskTexture) {
            gu.uGroundWaterMask.value = waterMaskTexture;
        }
        if (gu.uGroundWaterLevel) {
            gu.uGroundWaterLevel.value = (typeof waterCurrentLevel === 'number') ? waterCurrentLevel : 0.0;
        }
    }

    // Sinkronisasi tinggi terrain ke texture air bila geometri tanah berubah.
    // needsUpdate di three r128 hanya setter (selalu undefined saat dibaca), jadi yang dibandingkan nomor versinya.
    if (typeof groundGeo !== 'undefined' && groundGeo && groundGeo.attributes.position) {
        const groundVersion = groundGeo.attributes.position.version;
        if (groundVersion !== syncedGroundVersion) {
            syncedGroundVersion = groundVersion;
            syncTerrainHeightToWater();
        }
    }

    // 0. Update partikel percikan air (100% ocean.html)
    if (splashData && splashData.length > 0) {
        for (let i = 0; i < SPLASH_PARTICLE_COUNT; i++) {
            const p = splashData[i];
            if (p.life > 0) {
                p.life += delta;
                if (p.life >= p.maxLife) {
                    p.life = 0;
                    splashScale[i] = 0;
                    splashPos[i * 3 + 1] = -999;
                } else {
                    const idx = i * 3;
                    p.vel.y -= 16.0 * delta;
                    splashPos[idx] += p.vel.x * delta;
                    splashPos[idx + 1] += p.vel.y * delta;
                    splashPos[idx + 2] += p.vel.z * delta;
                    splashScale[i] = Math.sin((1.0 - p.life / p.maxLife) * Math.PI) * 1.8;
                }
            }
        }
        splashGeo.attributes.position.needsUpdate = true;
        splashGeo.attributes.aScale.needsUpdate = true;
    }

    // 1. Animasi waktu
    if (u.uTime) {
        u.uTime.value = elapsedTime;
    }

    // 1B. Sinkronisasi waktu dan parameter gelombang air dinamis ke ground shader
    // agar bayangan tanah melacak kontur ombak air yang bergerak secara 100% presisi realtime
    if (typeof groundMat !== 'undefined' && groundMat && groundMat.userData && groundMat.userData.shader && groundMat.userData.shader.uniforms) {
        const gu = groundMat.userData.shader.uniforms;
        if (gu.uGroundWaterTime) gu.uGroundWaterTime.value = elapsedTime;
        if (gu.uGroundWaterAmp && u.uAmp) gu.uGroundWaterAmp.value = u.uAmp.value;
        if (gu.uGroundWaterSpeed && u.uSpeed) gu.uGroundWaterSpeed.value = u.uSpeed.value;
        if (gu.uGroundWaterLevel) gu.uGroundWaterLevel.value = waterCurrentLevel;
        if (gu.uGroundWaterMask && gu.uGroundWaterMask.value !== waterMaskTexture) gu.uGroundWaterMask.value = waterMaskTexture;
    }

    // 2. Sinkronisasi posisi & warna matahari realtime mengikuti sudut matahari in-game
    if (typeof sunLight !== 'undefined' && sunLight && u.uSunDir && !oceanSunManual) {
        // Arah asli matahari (posisi lampu bergeser mengikuti pemain untuk bayangan)
        if (typeof getSunDirection === 'function') getSunDirection(u.uSunDir.value);
        else u.uSunDir.value.copy(sunLight.position).sub(sunLight.target.position).normalize();
        if (u.uSunColor && sunLight.color) {
            u.uSunColor.value.copy(sunLight.color);
        }
    } else if (oceanSunManual) {
        const el = THREE.MathUtils.degToRad(oceanSunDeg);
        if (u.uSunDir) {
            u.uSunDir.value.set(
                Math.cos(el) * 0.5,
                Math.sin(el),
                -Math.cos(el) * 0.85
            ).normalize();
        }
    }

    // 2B. Transisi warna air realtime mengikuti suasana langit (Siang, Sore, Malam)
    const lerpSpd = Math.min(1.0, (delta || 0.016) * 4.0);
    if (u.uWaterDeepColor)    u.uWaterDeepColor.value.lerp(targetAtmosphere.deep, lerpSpd);
    if (u.uWaterShallowColor) u.uWaterShallowColor.value.lerp(targetAtmosphere.shallow, lerpSpd);
    if (u.uWaterSkyColor)     u.uWaterSkyColor.value.lerp(targetAtmosphere.skyReflect, lerpSpd);
    if (u.uWaterFoamColor)    u.uWaterFoamColor.value.lerp(targetAtmosphere.foam, lerpSpd);

    // 3. Interaksi gelombang dinamis di sekitar karakter rubah (Kelvin Wake + Hull Field)
    if (typeof wolfCharacter !== 'undefined' && wolfCharacter && wolfCharacter.root &&
        ((typeof isPlayMode !== 'undefined' && isPlayMode) || (typeof CinematicManager !== 'undefined' && CinematicManager.isFoxEnabled))) {

        const foxPos = wolfCharacter.root.position;

        if (!lastFoxPos) {
            lastFoxPos = foxPos.clone();
            lastFoxCalcTime = elapsedTime;
        }
        const dtFox = Math.max(0.001, elapsedTime - lastFoxCalcTime);
        const distThisFrame = Math.hypot(foxPos.x - lastFoxPos.x, foxPos.z - lastFoxPos.z);
        const computedSpeed = distThisFrame / dtFox;
        lastFoxPos.copy(foxPos);
        lastFoxCalcTime = elapsedTime;

        let speed = computedSpeed;
        if (typeof window.currentFoxSpeed === 'number' && Math.abs(window.currentFoxSpeed) > 0.05) {
            speed = Math.max(speed, Math.abs(window.currentFoxSpeed));
        }

        // Cek apakah posisi Y rubah dekat dengan bidang air (+/- 2.5m)
        if (Math.abs(foxPos.y - waterCurrentLevel) < 2.5) {
            u.uFoxPos.value.set(foxPos.x, foxPos.y, foxPos.z);

            // Submerge ratio (identik ocean.html) dengan damping halus agar busa tidak patah-patah
            if (u.uFoxSubmerge) {
                const targetSubmerge = THREE.MathUtils.clamp(1.2 - Math.abs(foxPos.y - waterCurrentLevel) * 0.5, 0.0, 1.0);
                u.uFoxSubmerge.value = THREE.MathUtils.lerp(
                    u.uFoxSubmerge.value,
                    targetSubmerge,
                    Math.min(1.0, (delta || 0.016) * 6.0)
                );
            }

            // Arah hadap hero: +Z lokal (rotation.y = atan2(dx, dz)), jadi maju = (sin, cos)
            const rotY = (wolfCharacter.root.rotation && typeof wolfCharacter.root.rotation.y === 'number')
                ? wolfCharacter.root.rotation.y : 0;
            const fwdX = Math.sin(rotY);
            const fwdZ = Math.cos(rotY);
            u.uFoxDir.value.set(fwdX, fwdZ).normalize();

            u.uFoxSpeed.value = THREE.MathUtils.lerp(u.uFoxSpeed.value, speed, Math.min(1.0, (delta || 0.016) * 8.0));

            // Target wave blend
            const targetWave = Math.min(1.5, Math.max(0.35, speed * 1.2 + 0.35));
            u.uFoxMoving.value = THREE.MathUtils.lerp(
                u.uFoxMoving.value,
                targetWave,
                Math.min(1.0, (delta || 0.016) * 8.0)
            );

            // ── KELVIN WAKE TRAIL SPAWN (World-anchored foam trail seperti efek rumput) ──
            const distMoved = Math.hypot(
                foxPos.x - oceanLastTrailSpawnPos.x,
                foxPos.z - oceanLastTrailSpawnPos.y
            );
            if (distMoved > 0.28 && speed > 0.18) {
                const trailX = foxPos.x;
                const trailZ = foxPos.z;
                const intensity = Math.min(1.4, speed * 0.14 + 0.40);
                // Intensitas negatif = jejak langkah (tanpa riak / buih bulat); bentuk V dari kelvinWake di shader
                oceanTrailPos[oceanTrailIdx].set(trailX, trailZ, elapsedTime, -intensity);
                oceanTrailDir[oceanTrailIdx].set(fwdX, fwdZ);
                oceanTrailIdx = (oceanTrailIdx + 1) % OCEAN_TRAIL_MAX;
                oceanLastTrailSpawnPos.set(foxPos.x, foxPos.z);
                if (u.uOceanTrailPos) u.uOceanTrailPos.value = oceanTrailPos;
            }
        } else {
            u.uFoxPos.value.set(0, -999, 0);
            u.uFoxMoving.value = 0.0;
            u.uFoxSpeed.value = 0.0;
        }
    } else {
        u.uFoxPos.value.set(0, -999, 0);
        u.uFoxMoving.value = 0.0;
        u.uFoxSpeed.value = 0.0;
    }
}

// Inisialisasi awal preset suasana air sesuai nilai UI saat ini
setTimeout(() => {
    const skySelect = document.getElementById('select-sky-preset');
    if (skySelect && skySelect.value) {
        setWaterAtmospherePreset(skySelect.value);
    }
}, 50);

function updateWaterCanvasSize(newSize) {
    waterGroundSize = newSize;
    window.waterGroundSize = newSize;

    // 1. Rebuild water plane geometry
    if (typeof waterMesh !== 'undefined' && waterMesh) {
        if (waterMesh.geometry) waterMesh.geometry.dispose();
        waterGeo = new THREE.PlaneGeometry(waterGroundSize, waterGroundSize, waterSegments, waterSegments);
        waterGeo.rotateX(-Math.PI / 2);
        waterMesh.geometry = waterGeo;
        waterAbsorbMesh.geometry = waterGeo;
    }

    // 2. Update water material uniform
    if (typeof waterMat !== 'undefined' && waterMat && waterMat.uniforms) {
        if (waterMat.uniforms.uGroundSize) {
            waterMat.uniforms.uGroundSize.value = newSize;
        }
    }

    // 3. Rebuild outer ocean geometry (lingkaran luar yang mengitari kanvas)
    const islandHalf = newSize / 2;
    if (typeof outerOceanMesh !== 'undefined' && outerOceanMesh) {
        if (outerOceanMesh.geometry) outerOceanMesh.geometry.dispose();
        const segsPerSide = (typeof waterSegments !== 'undefined') ? waterSegments : 100;
        outerOceanMesh.geometry = createOuterOceanGeometry(islandHalf, Math.max(450.0, islandHalf + 400), 90, segsPerSide);
        if (outerOceanMesh.material && outerOceanMesh.material.uniforms) {
            if (outerOceanMesh.material.uniforms.uGroundSize) {
                outerOceanMesh.material.uniforms.uGroundSize.value = newSize;
            }
            if (outerOceanMesh.material.uniforms.uIslandHalfSize) {
                outerOceanMesh.material.uniforms.uIslandHalfSize.value = islandHalf;
            }
        }
    }

    // 4. Rebuild tebing pulau (island cliff skirt) yang menempel tepat di perimeter baru
    if (typeof islandCliffMesh !== 'undefined' && islandCliffMesh && typeof scene !== 'undefined') {
        scene.remove(islandCliffMesh);
        if (islandCliffMesh.geometry) islandCliffMesh.geometry.dispose();
        if (islandCliffMesh.material) islandCliffMesh.material.dispose();
        islandCliffMesh = null;
        createIslandCliffSkirt();
    }
}
window.updateWaterCanvasSize = updateWaterCanvasSize;

// Export global untuk digunakan oleh brush.js, UI controls, sky.js, fox-physics.js dan map-storage.js
window.paintWaterAt = paintWaterAt;
window.resetWaterStroke = resetWaterStroke;
window.clearAllWater = clearAllWater;
window.setWaterLevel = setWaterLevel;
window.updateWater = updateWater;
window.setWaterParam = setWaterParam;
window.setOceanSunAngle = setOceanSunAngle;
window.setWaterAtmospherePreset = setWaterAtmospherePreset;
window.waterAtmospherePresets = waterAtmospherePresets;
window.waterMesh = waterMesh;
window.waterCanvas = waterCanvas;
window.waterMaskTexture = waterMaskTexture;
window.syncWaterGeometryWithTerrain = syncWaterGeometryWithTerrain;
window.resetWaterGeometryToFlat = resetWaterGeometryToFlat;
window.getWaterCurrentLevel = () => waterCurrentLevel;
window.hasWaterDrawn = () => hasAnyWaterDrawn;
window.setHasWaterDrawn = (val) => { hasAnyWaterDrawn = !!val; };
window.spawnSplash = spawnSplash;
window.getWaterWaveHeightAndNormal = getWaterWaveHeightAndNormal;
window.isWaterAtWorld = isWaterAtWorld;
window.triggerWaterImpactRipple = triggerWaterImpactRipple;
window.setOuterOceanEnabled = setOuterOceanEnabled;
window.isOuterOceanEnabled = () => isOuterOceanEnabled;
window.syncIslandCliffSkirt = syncIslandCliffSkirt;

setTimeout(initOuterOcean, 100);
