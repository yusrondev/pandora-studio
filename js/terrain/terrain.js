/* Terrain mesh, sculpt & road brush */
// ==========================================
// 4. TERRAIN & SEAMLESS ROAD BRUSH
// ==========================================
let groundSize = 80;
window.groundSize = groundSize;
// Resolusi grid ikut ukuran map (sel ±0.8 m), dibatasi supaya map raksasa tetap ringan. Lihat setTerrainResolution.
let groundSegments = 100;
const TERRAIN_MAX_SIZE = 5000;
const TERRAIN_MAX_SEGMENTS = 512;
function terrainSegmentsFor(size) {
    // Map >= 256 m memakai sel 0.5 m seperti Terra Paint (256 m = 512 segmen), sehingga pahat, sungai,
    // erosi & "Terrain berbukit" (radius blur & talus dalam sel) identik dengan Terra Paint.
    if (size >= 256) return TERRAIN_MAX_SEGMENTS;
    return Math.max(100, Math.min(TERRAIN_MAX_SEGMENTS, Math.round(size / 0.8)));
}
window.terrainSegmentsFor = terrainSegmentsFor;
let terrainHeightOverlay = null; // Diisi terrain-shapes.js saat ada dataran
const groundGeo = new THREE.PlaneGeometry(groundSize, groundSize, groundSegments, groundSegments);
groundGeo.rotateX(-Math.PI / 2);

const vertexCount = groundGeo.attributes.position.count;
const terrainColors = new Float32Array(vertexCount * 3);
const defaultBaseGrassColor = new THREE.Color(0xa1998c); // warna kosong Terra Paint (.63,.6,.55)
for (let i = 0; i < vertexCount; i++) {
    terrainColors[i * 3] = defaultBaseGrassColor.r;
    terrainColors[i * 3 + 1] = defaultBaseGrassColor.g;
    terrainColors[i * 3 + 2] = defaultBaseGrassColor.b;
}
groundGeo.setAttribute('color', new THREE.BufferAttribute(terrainColors, 3));

// ==========================================
// PROCEDURAL CLAY BRUSH NOISE ALGORITHMS
// ==========================================
function hash(x, y) {
    let n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return n - Math.floor(n);
}

function smoothNoise(x, y) {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const u = fx * fx * (3.0 - 2.0 * fx);
    const v = fy * fy * (3.0 - 2.0 * fy);

    return (
        hash(i, j) * (1.0 - u) * (1.0 - v) +
        hash(i + 1, j) * u * (1.0 - v) +
        hash(i, j + 1) * (1.0 - u) * v +
        hash(i + 1, j + 1) * u * v
    );
}

function fbm(x, y) {
    let val = 0.0;
    let amp = 0.5;
    let freq = 1.0;
    for (let o = 0; o < 6; o++) {
        val += amp * smoothNoise(x * freq, y * freq);
        freq *= 2.05;
        amp *= 0.5;
    }
    return val;
}

// Warna rumput hijau kuas (satu sumber untuk kuas rumput, landscape & build game)
const PANDORA_GRASS_GREEN = 0x52b314;
window.PANDORA_GRASS_GREEN = PANDORA_GRASS_GREEN;

// ========================================================
// MATERIAL LANDSCAPE: Terra Paint PBR (js/terrain/terra-paint.js)
// 9 layer material PBR (splat), jejak roda, kuas Lukis/Pahat/Tanaman di atas MeshStandardMaterial.
// Warna vertex (warna bidang & cat jalan lama) menjadi warna dasar di area yang belum dicat layer,
// jadi map lama tetap terbuka dengan warna dasarnya. Fitur Pandora yang dipertahankan:
// bayangan air tidak ganda, salju & tanah tebal (cover), tanah basah & genangan hujan.
// ========================================================
const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1, metalness: 0 });

groundMat.customProgramCacheKey = function () {
    return 'groundMat_terraPaint_v2_' + (window.TerraPaint && TerraPaint.enabled ? 'pbr' + (TerraPaint.lite ? '_lite' : '') : 'plain');
};

groundMat.onBeforeCompile = function (shader) {
    const terra = !!(window.TerraPaint && TerraPaint.enabled);
    shader.uniforms.uGroundWaterMask = { value: (typeof waterMaskTexture !== 'undefined') ? waterMaskTexture : new THREE.Texture() };
    shader.uniforms.uGroundWaterLevel = { value: (typeof waterCurrentLevel === 'number') ? waterCurrentLevel : 0.0 };
    shader.uniforms.uGroundWaterGroundSize = { value: groundSize };
    shader.uniforms.uGroundWaterTime = { value: 0.0 };
    shader.uniforms.uGroundWaterAmp = { value: 0.70 };
    shader.uniforms.uGroundWaterSpeed = { value: 1.00 };
    Object.assign(shader.uniforms, groundCoverUniforms);
    Object.assign(shader.uniforms, WEATHER_UNIFORMS);
    // Genangan memantulkan warna cakrawala langit (objek uniform yang sama dengan kubah langit)
    shader.uniforms.uPuddleSky = (typeof skyMat !== 'undefined') ? skyMat.uniforms.uBottomColor : { value: new THREE.Color(0xb8ecff) };

    shader.vertexShader = `
        varying vec3 vGroundWorldPos;
        ${shader.vertexShader}
    `.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        #if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP )
            vGroundWorldPos = worldPosition.xyz;
        #else
            vGroundWorldPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
        #endif`
    );

    let frag = `
        uniform sampler2D uGroundWaterMask;
        uniform float uGroundWaterLevel;
        uniform float uGroundWaterGroundSize;
        uniform float uGroundWaterTime;
        uniform float uGroundWaterAmp;
        uniform float uGroundWaterSpeed;
        uniform float uWetness;
        uniform float uPuddles;
        uniform float uRainAmount;
        uniform float uWeatherTime;
        uniform vec3 uPuddleSky;
        uniform vec4 uPuddleRipples[12];
        uniform sampler2D uRainOcc;
        uniform vec3 uRainOccOrigin;
        uniform float uRainOccSize;
        uniform float uRainOccRange;

        // Terlindung hujan (0 terbuka .. 1 di bawah atap/teritis): peta kedalaman dari atas (weather.js)
        float rainOccDiff(vec2 xz, float y) {
            vec2 uv = vec2((xz.x - uRainOccOrigin.x) / uRainOccSize + 0.5, (uRainOccOrigin.z - xz.y) / uRainOccSize + 0.5);
            if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
            vec4 v = texture2D(uRainOcc, uv);
            float d = dot(v, vec4(1.0 / 16777216.0, 1.0 / 65536.0, 1.0 / 256.0, 1.0)) * (255.0 / 256.0);
            if (d > 0.999) return 0.0;
            return uRainOccOrigin.y - d * uRainOccRange - y;
        }
        float rainCover(vec2 xz, float y) { return smoothstep(0.6, 1.6, rainOccDiff(xz, y)); }
        // Terlindung hujan (0 terbuka .. 1 di bawah atap lebar). Rata-rata 9 sampel (radius 0.6 m): tepi lembut
        // tanpa sudut piksel; tiang & balok tipis hampir tidak berpengaruh.
        float rainShelter(vec3 wp) {
            float s = rainCover(wp.xz, wp.y) * 2.0;
            s += rainCover(wp.xz + vec2(0.6, 0.0), wp.y) + rainCover(wp.xz + vec2(-0.6, 0.0), wp.y);
            s += rainCover(wp.xz + vec2(0.0, 0.6), wp.y) + rainCover(wp.xz + vec2(0.0, -0.6), wp.y);
            s += rainCover(wp.xz + vec2(0.42, 0.42), wp.y) + rainCover(wp.xz + vec2(-0.42, 0.42), wp.y);
            s += rainCover(wp.xz + vec2(0.42, -0.42), wp.y) + rainCover(wp.xz + vec2(-0.42, -0.42), wp.y);
            return s / 10.0;
        }

        // Gelombang dari langkah kaki di genangan: paket cincin yang merambat ~0.85 m/s (riak air dangkal),
        // beberapa puncak di belakang muka gelombang, meredam seiring waktu & jarak, dan saling bertumpuk
        float puddleWaves(vec2 p, float t) {
            float h = 0.0;
            for (int i = 0; i < 12; i++) {
                vec4 r = uPuddleRipples[i];
                float age = t - r.z;
                if (age < 0.0 || age > 2.6) continue;
                float d = distance(p, r.xy);
                float w = d - age * 0.85;
                if (abs(w) > 0.6) continue;
                float damp = exp(-age * 1.4) / (1.0 + d * 1.2);
                h += r.w * damp * cos(w * 24.0) * exp(-w * w * 12.0);
            }
            return h;
        }

        // Riak tetes hujan: tiap sel punya satu tetes dengan waktu & posisi acak, cincinnya melebar lalu hilang
        float rainRipple(vec2 p, float t) {
            vec2 g = p * (2.2 + uRainAmount * 1.6);
            vec2 id = floor(g);
            vec2 f = fract(g);
            float acc = 0.0;
            for (int y = -1; y <= 1; y++) {
                for (int x = -1; x <= 1; x++) {
                    vec2 o = vec2(float(x), float(y));
                    vec2 cid = id + o;
                    float h = fract(sin(dot(cid, vec2(127.1, 311.7))) * 43758.5453);
                    float h2 = fract(sin(dot(cid, vec2(269.5, 183.3))) * 43758.5453);
                    float life = fract(t * (0.9 + h * 0.6) + h2);
                    float d = length(o + vec2(h, h2) - f);
                    acc += (smoothstep(0.05, 0.0, abs(d - life * 0.5)) + 0.5 * smoothstep(0.04, 0.0, abs(d - life * 0.32)) * step(0.12, life)) * (1.0 - life);
                }
            }
            return acc;
        }
        ${GROUND_COVER_GLSL}
        varying vec3 vGroundWorldPos;

        // Simulasi elevasi gelombang Gerstner dinamis (100% sinkron realtime dengan air)
        float getDynamicWaterWaveH(vec2 xz, float t, float amp, float speed) {
            float py = 0.0;
            for(int i = 0; i < 9; i++){
                float fi = float(i);
                float a = 0.5 + sin(fi * 12.9898 + 1.3) * 0.85;
                vec2 d = vec2(cos(a), sin(a));
                float L = 95.0 * pow(0.64, fi);
                float k = 6.28318 / L;
                float A = amp * L * 0.014;
                float ph = dot(d, xz) * k + t * sqrt(9.8 * k) * speed + fi * 1.7;
                py += A * sin(ph);
            }
            return py;
        }

        ${shader.fragmentShader}
    `.replace(
        '#include <shadowmap_pars_fragment>',
        THREE.ShaderChunk.shadowmap_pars_fragment.replace(
            'float getShadow(',
            'float getOriginalThreeShadow('
        ) + `
        // Hanya bila bayangan aktif: tanpa USE_SHADOWMAP fungsi bayangan asli three.js tidak dibuat,
        // jadi pengganti ini tidak boleh ada (kalau ada, shader tanah gagal dikompilasi)
        #ifdef USE_SHADOWMAP
        float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
            float origShadow = getOriginalThreeShadow( shadowMap, shadowMapSize, shadowBias, shadowRadius, shadowCoord );

            // Periksa apakah posisi dunia berada dalam jangkauan mask kuas air
            float halfG = uGroundWaterGroundSize * 0.5;
            vec2 wUv = vec2((vGroundWorldPos.x + halfG) / uGroundWaterGroundSize, (vGroundWorldPos.z + halfG) / uGroundWaterGroundSize);
            if (wUv.x < 0.0 || wUv.x > 1.0 || wUv.y < 0.0 || wUv.y > 1.0) {
                return origShadow;
            }

            vec4 rawW = texture2D(uGroundWaterMask, wUv);
            float wMask = max(rawW.r, rawW.a);
            // Jika area ini bukan air (daratan kering di luar kuas air), bayangan selalu penuh
            if (wMask <= 0.01) {
                return origShadow;
            }

            // Hitung ketinggian dinamis ombak air di koordinat ini secara realtime
            float dynamicWaveH = getDynamicWaterWaveH(vGroundWorldPos.xz, uGroundWaterTime, uGroundWaterAmp, uGroundWaterSpeed);
            float dynamicWaterSurfaceY = uGroundWaterLevel + dynamicWaveH;

            // Kedalaman tanah terhadap ombak air yang bergerak dinamis
            float waterDepth = dynamicWaterSurfaceY - vGroundWorldPos.y;

            // Jika tanah berada di atas air / saat ombak surut menjauhi pantai:
            // Bayangan tanah tetap utuh 100% mengikuti kontur air yang bergerak
            if (waterDepth <= 0.005) {
                return origShadow;
            }

            // Jika tanah tenggelam di bawah air, secara halus hilangkan bayangan di dasar air
            // agar tidak terjadi bayangan ganda (karena bayangan sudah diterima di permukaan air)
            float depthWeight = smoothstep(0.005, 0.12, waterDepth);
            float maskWeight = smoothstep(0.01, 0.20, wMask);
            float removeWeight = depthWeight * maskWeight;
            return mix(origShadow, 1.0, removeWeight);
        }
        #endif
        `
    );

    // Salju & tanah tebal menutup layer. Dengan Terra Paint, warna vertex sudah menjadi warna dasar
    // di terrainSample (map_fragment), jadi tidak dikalikan lagi di sini.
    frag = frag.replace(
        '#include <color_fragment>',
        `${terra ? '' : '#include <color_fragment>'}
        vec4 coverColor = groundCover(vGroundWorldPos.xz, vec3(0.0, 1.0, 0.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, coverColor.rgb, coverColor.a);`
    );

    // Tanah basah & genangan hujan (sebelum kabut)
    frag = frag.replace(
        '#include <fog_fragment>',
        `
        // ── Hujan: tanah basah & genangan ──
        float wetK = uWetness * (1.0 - coverColor.a);
        if (wetK > 0.001) {
            // Di bawah atap / teritis / tajuk lebat hujan tidak sampai: tanah hanya lembap, tanpa genangan & riak
            float shelter = rainShelter(vGroundWorldPos);
            // Di bawah atap tanah tetap gelap lembap (hujan tertiup angin, air mengalir), hanya tanpa genangan,
            // riak & kilau: tidak ada petak kering terang yang mencolok
            float wetPuddle = 1.0 - shelter;
            wetK *= 1.0 - shelter * 0.15;
            vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
            float flatness = smoothstep(0.93, 0.995, dot(normalize(normal), upV));
            // Genangan di cekungan acak tanah datar; makin lama hujan makin luas dan menyatu
            float pn = texture2D(uCoverNoise, vGroundWorldPos.xz * 0.045).r * 0.65
                     + texture2D(uCoverNoise, vGroundWorldPos.xz * 0.16).r * 0.35;
            float thr = mix(0.9, 0.5, uPuddles);
            float puddle = smoothstep(thr, thr + 0.05, pn) * flatness * min(1.0, uPuddles * 2.0) * (1.0 - coverColor.a) * (1.0 - shelter);
            // Tanah basah lebih gelap; tepi genangan paling gelap karena paling jenuh air
            float rim = smoothstep(thr - 0.08, thr, pn) * (1.0 - puddle);
            gl_FragColor.rgb *= mix(1.0, 0.6 - rim * 0.1, wetK);
            vec3 V = normalize(vViewPosition);
            float ndv = clamp(dot(V, upV), 0.0, 1.0);
            // Lapisan air tipis memantulkan langit di sudut rendah (kamera setinggi bahu)
            float sheen = pow(1.0 - ndv, 5.0) * flatness;
            gl_FragColor.rgb = mix(gl_FragColor.rgb, uPuddleSky * 0.8, sheen * 0.4 * wetK * wetPuddle);
            if (puddle > 0.001) {
                float fres = 0.04 + 0.96 * pow(1.0 - ndv, 4.0);
                float ripple = 0.0;
                vec2 slope = vec2(0.0);
                if (uRainAmount > 0.01) {
                    vec2 pp = vGroundWorldPos.xz;
                    float r0 = rainRipple(pp, uWeatherTime);
                    slope = vec2(rainRipple(pp + vec2(0.035, 0.0), uWeatherTime) - r0, rainRipple(pp + vec2(0.0, 0.035), uWeatherTime) - r0);
                    ripple = r0 * min(1.0, uRainAmount);
                    slope *= min(1.0, uRainAmount);
                }
                // Riak membelokkan pantulan: puncak memantul langit terang, lereng menampakkan dasar gelap
                float distort = clamp(slope.x * 1.6 + slope.y * 1.1, -1.0, 1.0);
                vec3 puddleCol = mix(gl_FragColor.rgb * 0.42, uPuddleSky * 0.9, clamp(fres * 0.9 + 0.12 + distort * 0.35, 0.0, 1.0));
                puddleCol += ripple * 0.12 * uPuddleSky;
                // Riak dari langkah karakter: puncak memantulkan langit lebih terang, lembah lebih gelap
                float wave = puddleWaves(vGroundWorldPos.xz, uWeatherTime);
                puddleCol = mix(puddleCol, uPuddleSky, clamp(wave, 0.0, 1.0) * 0.55);
                puddleCol *= 1.0 + clamp(wave, -1.0, 0.0) * 0.35;
                gl_FragColor.rgb = mix(gl_FragColor.rgb, puddleCol, puddle);
            }
        }
        #include <fog_fragment>`
    );

    shader.fragmentShader = frag;
    if (terra) {
        TerraPaint.patchGroundShader(shader);
        // Normal detail layer; di bawah salju/tanah tebal permukaan kembali halus
        shader.fragmentShader = shader.fragmentShader.replace(
            '#include <normal_fragment_maps>',
            'normal = normalize((viewMatrix * vec4(normalize(mix(gNW, normalize(vWNrm), coverColor.a * 0.85)), 0.0)).xyz);'
        );
    }
    groundMat.userData.shader = shader;
};

const ground = new THREE.Mesh(groundGeo, groundMat);
ground.receiveShadow = true; // Seluruh landscape menerima bayangan secara normal
ground.castShadow = true;    // Tebing & bukit Terra Paint membayangi lembah (saat bermain ikut cache bayangan statis)
scene.add(ground);

// Dataran di sekeliling canvas (seperti Terra Paint): cakrawala tidak berakhir tiba-tiba saat lautan
// pengelilingi pulau dimatikan. Warnanya = warna bidang, lalu ditelan kabut di kejauhan.
const terrainSkirtMat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
const terrainSkirt = new THREE.Group();
terrainSkirt.name = 'TerrainSkirt';
terrainSkirt.visible = false;
scene.add(terrainSkirt);
function updateTerrainSkirt() {
    terrainSkirtMat.color.copy(defaultBaseGrassColor).convertSRGBToLinear();
    terrainSkirt.children.forEach(m => { m.geometry.dispose(); });
    terrainSkirt.clear();
    const E = 6000, h = groundSize / 2;
    const parts = [[0, -(E + h) / 2, 2 * E + groundSize, E - h], [0, (E + h) / 2, 2 * E + groundSize, E - h], [-(E + h) / 2, 0, E - h, groundSize], [(E + h) / 2, 0, E - h, groundSize]];
    for (const [x, z, w, d] of parts) {
        const g = new THREE.PlaneGeometry(w, d, 1, 1); g.rotateX(-Math.PI / 2);
        const m = new THREE.Mesh(g, terrainSkirtMat); m.position.set(x, -0.01, z); m.receiveShadow = true; m.raycast = () => {};
        terrainSkirt.add(m);
    }
}
function setTerrainSkirtVisible(v) {
    if (v && !terrainSkirt.children.length) updateTerrainSkirt();
    terrainSkirt.visible = !!v;
}
window.updateTerrainSkirt = updateTerrainSkirt;
window.setTerrainSkirtVisible = setTerrainSkirtVisible;

// Studio Canvas Grid Lines (seperti new-character.html)
// Map raksasa: garis grid tiap 10 m / 50 m supaya tidak jadi ribuan garis
function studioGridDivisions(size) { return size <= 400 ? Math.round(size) : Math.round(size / (size <= 2000 ? 10 : 50)); }
let studioGrid = new THREE.GridHelper(groundSize, studioGridDivisions(groundSize), 0x6e5d5f, 0x8c797b);
studioGrid.position.y = 0.008;
studioGrid.material.opacity = 0.32;
studioGrid.material.transparent = true;
scene.add(studioGrid);
window.studioGrid = studioGrid;

// Ambil ulang grid (n+1)x(n+1) berisi comps nilai per titik ke grid baru (bilinear, koordinat ternormalisasi)
function resampleTerrainGrid(src, srcN, comps, dstN) {
    const ss = srcN + 1, ds = dstN + 1, out = new Float32Array(ds * ds * comps);
    for (let r = 0; r < ds; r++) {
        const fy = r / dstN * srcN, y0 = Math.min(srcN, Math.floor(fy)), y1 = Math.min(srcN, y0 + 1), ty = fy - y0;
        for (let c = 0; c < ds; c++) {
            const fx = c / dstN * srcN, x0 = Math.min(srcN, Math.floor(fx)), x1 = Math.min(srcN, x0 + 1), tx = fx - x0;
            const a = (y0 * ss + x0) * comps, b = (y0 * ss + x1) * comps, d = (y1 * ss + x0) * comps, e = (y1 * ss + x1) * comps, o = (r * ds + c) * comps;
            for (let k = 0; k < comps; k++) {
                out[o + k] = (src[a + k] * (1 - tx) + src[b + k] * tx) * (1 - ty) + (src[d + k] * (1 - tx) + src[e + k] * tx) * ty;
            }
        }
    }
    return out;
}
window.resampleTerrainGrid = resampleTerrainGrid;

// Grid data (tinggi / warna) dari map tersimpan dengan resolusi apa pun -> grid sekarang
function terrainGridFromSaved(values, comps) {
    if (!values || !values.length) return null;
    const n = Math.round(Math.sqrt(values.length / comps)) - 1;
    if (n < 1 || (n + 1) * (n + 1) * comps !== values.length) return null;
    const src = values instanceof Float32Array ? values : Float32Array.from(values);
    return n === groundSegments ? src : resampleTerrainGrid(src, n, comps, groundSegments);
}
window.terrainGridFromSaved = terrainGridFromSaved;

// Ganti jumlah segmen terrain di tempat (objek groundGeo tetap sama), sculpt & warna ikut diambil ulang
function setTerrainResolution(segs) {
    segs = Math.max(2, Math.round(segs));
    if (segs === groundSegments) return false;
    const pos = groundGeo.attributes.position, col = groundGeo.attributes.color;
    const oldH = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) oldH[i] = pos.getY(i);
    const newH = resampleTerrainGrid(oldH, groundSegments, 1, segs);
    const newC = resampleTerrainGrid(col.array, groundSegments, 3, segs);
    const g = new THREE.PlaneGeometry(groundSize, groundSize, segs, segs);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, newH[i]);
    groundGeo.dispose();
    groundGeo.setIndex(g.index);
    groundGeo.setAttribute('position', p);
    groundGeo.setAttribute('uv', g.attributes.uv);
    // computeVertexNormals memakai ulang atribut normal lama bila ada, jadi ukurannya harus ikut diganti
    groundGeo.setAttribute('normal', g.attributes.normal);
    groundGeo.setAttribute('color', new THREE.BufferAttribute(newC, 3));
    groundGeo.computeVertexNormals();
    groundGeo.computeBoundingBox();
    groundGeo.computeBoundingSphere();
    groundSegments = segs;
    window.groundSegments = segs;
    if (typeof resizeTerrainHeightTexture === 'function') resizeTerrainHeightTexture(segs + 1);
    if (typeof syncTerrainHeightToWater === 'function') syncTerrainHeightToWater();
    if (window.PandoraGroundCover && typeof PandoraGroundCover.rebuildHeights === 'function' && PandoraGroundCover.uniforms) {
        try { PandoraGroundCover.rebuildHeights(); } catch (err) { /* penutup tanah belum aktif */ }
    }
    return true;
}
window.setTerrainResolution = setTerrainResolution;

let terrainResolutionTimer = null;
// opts.immediate: resolusi langsung diganti (memuat map). Dari slider ditunda supaya tidak dihitung tiap geser.
function setCanvasSize(newSize, opts) {
    newSize = Math.max(30, Math.min(TERRAIN_MAX_SIZE, parseFloat(newSize) || 80));
    const immediate = !!(opts && opts.immediate);
    const applyResolution = () => {
        terrainResolutionTimer = null;
        if (setTerrainResolution(terrainSegmentsFor(groundSize))) {
            if (typeof updateWaterCanvasSize === 'function') updateWaterCanvasSize(groundSize);
            if (typeof syncTerrainHeightToWater === 'function') syncTerrainHeightToWater();
            if (typeof updateTreesAndGrassPositions === 'function') updateTreesAndGrassPositions();
        }
    };
    if (Math.abs(newSize - groundSize) < 0.001) {
        if (immediate && terrainSegmentsFor(groundSize) !== groundSegments) applyResolution();
        return;
    }

    const oldSize = groundSize;
    const scaleFactor = newSize / oldSize;
    groundSize = newSize;
    window.groundSize = newSize;

    // 1. Rescale vertices groundGeo (X & Z) sambil mempertahankan sculpt Y (ketinggian)
    if (typeof groundGeo !== 'undefined' && groundGeo && groundGeo.attributes && groundGeo.attributes.position) {
        const pos = groundGeo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            pos.setX(i, pos.getX(i) * scaleFactor);
            pos.setZ(i, pos.getZ(i) * scaleFactor);
        }
        pos.needsUpdate = true;
        groundGeo.computeVertexNormals();
        groundGeo.computeBoundingBox();
        groundGeo.computeBoundingSphere();
    }

    // 2. Buat ulang Studio Canvas Grid Helper agar ukurannya pas
    if (typeof studioGrid !== 'undefined' && studioGrid && typeof scene !== 'undefined') {
        const isVisible = studioGrid.visible;
        scene.remove(studioGrid);
        if (studioGrid.geometry) studioGrid.geometry.dispose();
        if (studioGrid.material) studioGrid.material.dispose();

        studioGrid = new THREE.GridHelper(groundSize, studioGridDivisions(groundSize), 0x6e5d5f, 0x8c797b);
        studioGrid.position.y = 0.008;
        studioGrid.material.opacity = 0.32;
        studioGrid.material.transparent = true;
        studioGrid.visible = isVisible;
        scene.add(studioGrid);
        window.studioGrid = studioGrid;
    }
    if (terrainSkirt.children.length) updateTerrainSkirt();

    // 3. Update uniform uGroundWaterGroundSize pada custom shader groundMat
    if (typeof groundMat !== 'undefined' && groundMat.userData && groundMat.userData.shader) {
        if (groundMat.userData.shader.uniforms && groundMat.userData.shader.uniforms.uGroundWaterGroundSize) {
            groundMat.userData.shader.uniforms.uGroundWaterGroundSize.value = newSize;
        }
    }

    // 4. Update water system (water plane, outer ocean rings, tebing skirt)
    if (typeof updateWaterCanvasSize === 'function') {
        updateWaterCanvasSize(newSize);
    }

    // 5. Sinkronkan tinggi kontur tanah ke water shader & cliff skirt
    if (typeof syncTerrainHeightToWater === 'function') {
        syncTerrainHeightToWater();
    }

    // 5b. Resolusi grid mengikuti ukuran baru (detail sculpt tetap ±0.8 m per sel sampai batas)
    if (terrainResolutionTimer) clearTimeout(terrainResolutionTimer);
    if (immediate) applyResolution();
    else terrainResolutionTimer = setTimeout(applyResolution, 300);

    // 5c. Kamera editor & jarak pandang ikut ukuran map
    if (typeof camera !== 'undefined' && camera) {
        camera.far = Math.max(1000, newSize * 2.2);
        camera.updateProjectionMatrix();
    }
    if (typeof controls !== 'undefined' && controls) controls.maxDistance = Math.max(160, newSize * 0.9);

    // 6. Update UI Slider & Badge
    const slider = document.getElementById('slider-canvas-size');
    const badge = document.getElementById('label-canvas-size');
    if (slider && Math.abs(parseFloat(slider.value) - newSize) > 0.1) {
        slider.value = newSize;
    }
    if (badge) {
        badge.textContent = `${Math.round(newSize)}m x ${Math.round(newSize)}m`;
    }

    // 7. Update active state tombol preset
    document.querySelectorAll('.btn-canvas-preset').forEach(btn => {
        const sz = parseFloat(btn.getAttribute('data-size'));
        if (Math.abs(sz - newSize) < 1.0) {
            btn.classList.add('active');
        } else {
            btn.classList.remove('active');
        }
    });
}
window.setCanvasSize = setCanvasSize;

function setTerrainPlaneColor(colorHex) {
    const col = new THREE.Color(colorHex);
    defaultBaseGrassColor.copy(col);
    const colors = groundGeo.attributes.color.array;
    const count = groundGeo.attributes.position.count;
    for (let i = 0; i < count; i++) {
        colors[i * 3] = col.r;
        colors[i * 3 + 1] = col.g;
        colors[i * 3 + 2] = col.b;
    }
    groundGeo.attributes.color.needsUpdate = true;
    if (terrainSkirt.children.length) terrainSkirtMat.color.copy(defaultBaseGrassColor).convertSRGBToLinear();
    if (typeof clearClayPebbles === 'function') {
        clearClayPebbles();
    }
}

function getTerrainHeightFast(x, z) {
    const halfSize = groundSize / 2;
    const gx = ((x + halfSize) / groundSize) * groundSegments;
    const gz = ((z + halfSize) / groundSize) * groundSegments;

    // Indeks grid 4 titik sudut terdekat untuk interpolasi bilinear mulus
    const x0 = Math.max(0, Math.min(groundSegments, Math.floor(gx)));
    const x1 = Math.max(0, Math.min(groundSegments, x0 + 1));
    const z0 = Math.max(0, Math.min(groundSegments, Math.floor(gz)));
    const z1 = Math.max(0, Math.min(groundSegments, z0 + 1));

    const tx = Math.max(0, Math.min(1, gx - Math.floor(gx)));
    const tz = Math.max(0, Math.min(1, gz - Math.floor(gz)));

    const stride = groundSegments + 1;
    const posAttr = groundGeo.attributes.position;
    if (!posAttr) return 0;

    const i00 = z0 * stride + x0;
    const i10 = z0 * stride + x1;
    const i01 = z1 * stride + x0;
    const i11 = z1 * stride + x1;

    const h00 = i00 < posAttr.count ? posAttr.getY(i00) : 0;
    const h10 = i10 < posAttr.count ? posAttr.getY(i10) : 0;
    const h01 = i01 < posAttr.count ? posAttr.getY(i01) : 0;
    const h11 = i11 < posAttr.count ? posAttr.getY(i11) : 0;

    // Interpolasi mulus (bilinear) untuk menghilangkan efek patah-patah seperti tangga
    const hTop = h00 * (1 - tx) + h10 * tx;
    const hBottom = h01 * (1 - tx) + h11 * tx;
    const height = hTop * (1 - tz) + hBottom * tz;
    return terrainHeightOverlay ? terrainHeightOverlay(x, z, height) : height;
}

// ========================================================
// RAYCAST TERRAIN CEPAT
// Mesh terrain bisa 512x512 segmen (524 ribu segitiga). Raycast Three menguji SEMUA segitiga satu per satu
// (~20 ms di PC, jauh lebih lama di HP) dan editor memanggilnya di tiap gerakan mouse. Terrain adalah heightfield,
// jadi cukup telusuri garis sinar di atas grid lalu persempit titik potongnya (biseksi).
// ========================================================
const _terrainRayHit = new THREE.Vector3();
function raycastTerrainHeightfield(origin, dir, near, far) {
    const half = groundSize / 2;
    // Potong sinar dengan kotak XZ peta
    let t0 = Math.max(0, near || 0), t1 = Math.min(far === undefined ? Infinity : far, 1e7);
    for (const [o, d] of [[origin.x, dir.x], [origin.z, dir.z]]) {
        if (Math.abs(d) < 1e-9) { if (o < -half || o > half) return null; continue; }
        let a = (-half - o) / d, b = (half - o) / d; if (a > b) { const tmp = a; a = b; b = tmp; }
        t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    }
    if (!(t0 <= t1)) return null;
    const step = Math.max(0.05, groundSize / groundSegments * 0.5);
    const f = t => origin.y + dir.y * t - getTerrainHeightFast(origin.x + dir.x * t, origin.z + dir.z * t);
    let prevT = t0, prevF = f(t0);
    if (prevF <= 0) { _terrainRayHit.set(origin.x + dir.x * t0, origin.y + dir.y * t0, origin.z + dir.z * t0); return t0; }
    // Langkah dipercepat saat sinar jauh di atas tanah (aman: kemiringan tanah dibatasi grid)
    for (let t = t0 + step; ; ) {
        const tt = Math.min(t, t1), v = f(tt);
        if (v <= 0) {
            let lo = prevT, hi = tt;
            for (let i = 0; i < 18; i++) { const m = (lo + hi) * 0.5; if (f(m) > 0) lo = m; else hi = m; }
            _terrainRayHit.set(origin.x + dir.x * hi, origin.y + dir.y * hi, origin.z + dir.z * hi);
            return hi;
        }
        if (tt >= t1) return null;
        prevT = tt; prevF = v;
        t = tt + Math.max(step, Math.min(v * 0.25, step * 8));
    }
}
window.raycastTerrainHeightfield = raycastTerrainHeightfield;
const _rayLocalOrigin = new THREE.Vector3();
ground.raycast = function (raycaster, intersects) {
    const r = raycaster.ray;
    const t = raycastTerrainHeightfield(r.origin, r.direction, raycaster.near, raycaster.far);
    if (t === null) return;
    intersects.push({ distance: t, point: _terrainRayHit.clone(), object: this, face: null, faceIndex: null, uv: null });
};

// ========================================================
// TERRAIN PER CHUNK + LOD
// Satu mesh terrain raksasa selalu digambar utuh (juga bagian di belakang kamera) di tiap pass: layar, pantulan,
// bayangan. Di sini grid dipecah jadi petak yang memakai buffer verteks yang SAMA (pahat & cat tetap langsung
// terlihat), tiap petak punya index sendiri: petak di luar pandangan dibuang, petak jauh memakai index jarang
// (langkah 2/4/8). Sisi petak LOD dijahit ke semua verteks halus di tepinya, jadi tidak ada retak antar petak.
// ========================================================
const PandoraTerrainChunks = {
    group: new THREE.Group(),
    chunks: [],
    seg: 0, posAttr: null, posVersion: -1, chunkSeg: 64,
    enabled: true,

    build() {
        for (const ch of this.chunks) for (const g of ch.lods) if (g) g.dispose();
        this.group.clear();
        this.chunks = [];
        const N = groundSegments, CS = Math.min(64, N), n = Math.ceil(N / CS);
        this.seg = N; this.chunkSeg = CS; this.posAttr = groundGeo.attributes.position; this.posVersion = -1;
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
            const c0 = i * CS, r0 = j * CS, c1 = Math.min(N, c0 + CS), r1 = Math.min(N, r0 + CS);
            const ch = { c0, r0, c1, r1, lods: [], level: -1, mesh: null, sphere: new THREE.Sphere() };
            const mesh = new THREE.Mesh(this.geometryFor(ch, 0), groundMat);
            mesh.name = 'TerrainChunk'; mesh.receiveShadow = true; mesh.castShadow = ground.castShadow;
            mesh.raycast = () => {}; // raycast lewat ground (heightfield cepat)
            mesh.matrixAutoUpdate = false;
            ch.mesh = mesh; ch.level = 0;
            this.group.add(mesh); this.chunks.push(ch);
        }
        this.updateBounds();
    },

    // Index petak dengan langkah 2^level; sel yang menyentuh tepi petak dikipas dari pusatnya ke semua verteks halus di tepi
    indexFor(ch, level) {
        const W = groundSegments + 1, s = Math.min(1 << level, ch.c1 - ch.c0, ch.r1 - ch.r0), out = [];
        const v = (r, c) => r * W + c;
        // Sisa petak yang tidak habis dibagi langkah dipecah halus; sel kasar di sebelahnya ikut dijahit halus
        const fullC1 = ch.c0 + Math.floor((ch.c1 - ch.c0) / s) * s, fullR1 = ch.r0 + Math.floor((ch.r1 - ch.r0) / s) * s;
        for (let r = ch.r0; r < ch.r1; r += s) for (let c = ch.c0; c < ch.c1; c += s) {
            const rs = Math.min(s, ch.r1 - r), cs = Math.min(s, ch.c1 - c);
            const top = r === ch.r0, bottom = r + rs === ch.r1 || r + s === fullR1, left = c === ch.c0, right = c + cs === ch.c1 || c + s === fullC1;
            if (s === 1 || rs !== s || cs !== s || !(top || bottom || left || right)) {
                // sel biasa (atau sisa tepi yang tidak penuh: dipecah halus supaya tetap rapat)
                if (rs !== s || cs !== s) {
                    for (let rr = r; rr < r + rs; rr++) for (let cc = c; cc < c + cs; cc++) out.push(v(rr, cc), v(rr + 1, cc), v(rr, cc + 1), v(rr + 1, cc), v(rr + 1, cc + 1), v(rr, cc + 1));
                } else out.push(v(r, c), v(r + rs, c), v(r, c + cs), v(r + rs, c), v(r + rs, c + cs), v(r, c + cs));
                continue;
            }
            const h = s >> 1, ctr = v(r + h, c + h), ring = [];
            for (let k = 0; k < s; k += top ? 1 : s) ring.push(v(r, c + k));        // sisi atas, kiri -> kanan
            for (let k = 0; k < s; k += right ? 1 : s) ring.push(v(r + k, c + s));  // sisi kanan, atas -> bawah
            for (let k = s; k > 0; k -= bottom ? 1 : s) ring.push(v(r + s, c + k)); // sisi bawah, kanan -> kiri
            for (let k = s; k > 0; k -= left ? 1 : s) ring.push(v(r + k, c));       // sisi kiri, bawah -> atas
            for (let k = 0; k < ring.length; k++) out.push(ctr, ring[(k + 1) % ring.length], ring[k]);
        }
        return new THREE.BufferAttribute(W * W > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1);
    },

    geometryFor(ch, level) {
        let g = ch.lods[level];
        if (!g) {
            g = new THREE.BufferGeometry();
            for (const name of ['position', 'normal', 'color', 'uv']) if (groundGeo.attributes[name]) g.setAttribute(name, groundGeo.attributes[name]);
            g.setIndex(this.indexFor(ch, level));
            g.boundingSphere = ch.sphere; // dibagi semua level, diperbarui saat tanah dipahat
            g.boundingBox = new THREE.Box3();
            ch.lods[level] = g;
        }
        return g;
    },

    updateBounds() {
        const pos = groundGeo.attributes.position, arr = pos.array, W = groundSegments + 1;
        for (const ch of this.chunks) {
            let y0 = Infinity, y1 = -Infinity;
            for (let r = ch.r0; r <= ch.r1; r++) for (let c = ch.c0; c <= ch.c1; c++) { const y = arr[(r * W + c) * 3 + 1]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
            const ax = arr[(ch.r0 * W + ch.c0) * 3], az = arr[(ch.r0 * W + ch.c0) * 3 + 2], bx = arr[(ch.r1 * W + ch.c1) * 3], bz = arr[(ch.r1 * W + ch.c1) * 3 + 2];
            ch.minY = y0; ch.maxY = y1; ch.x0 = Math.min(ax, bx); ch.x1 = Math.max(ax, bx); ch.z0 = Math.min(az, bz); ch.z1 = Math.max(az, bz);
            ch.sphere.center.set((ax + bx) / 2, (y0 + y1) / 2, (az + bz) / 2);
            ch.sphere.radius = Math.hypot(bx - ax, y1 - y0, bz - az) / 2 + 0.5; // +tanah tebal/salju yang dinaikkan shader
        }
        this.posVersion = pos.version;
    },

    // Dipanggil tiap frame sebelum render
    update(cam) {
        if (!this.enabled) { ground.visible = true; this.group.visible = false; return; }
        const pos = groundGeo.attributes.position;
        if (!this.chunks.length || this.seg !== groundSegments || this.posAttr !== pos) this.build();
        if (pos.version !== this.posVersion) this.updateBounds();
        ground.visible = false; this.group.visible = true; // ground tetap ada untuk raycast, tinggi & data
        // Atribut bisa diganti utuh (ubah warna dasar, muat map): pastikan semua level memakai yang terbaru
        for (const name of ['normal', 'color', 'uv']) {
            const a = groundGeo.attributes[name];
            if (a && this.chunks[0].lods[0].attributes[name] !== a) for (const ch of this.chunks) for (const g of ch.lods) if (g) g.setAttribute(name, a);
        }
        const p = cam.position, cell = groundSize / groundSegments;
        const lite = !!(window.TerraPaint && TerraPaint.lite) || (typeof PANDORA_IS_PHONE !== 'undefined' && PANDORA_IS_PHONE);
        // Jarak per level dalam meter, mengikuti ukuran sel (sel 0,6 m: penuh sampai ~45 m)
        const base = Math.max(30, cell * (lite ? 50 : 80));
        for (const ch of this.chunks) {
            const dx = Math.max(ch.x0 - p.x, 0, p.x - ch.x1), dz = Math.max(ch.z0 - p.z, 0, p.z - ch.z1), dy = Math.max(ch.minY - p.y, 0, p.y - ch.maxY);
            const d = Math.hypot(dx, dy, dz);
            const level = d < base ? 0 : d < base * 2 ? 1 : d < base * 4 ? 2 : 3;
            if (level !== ch.level) { ch.level = level; ch.mesh.geometry = this.geometryFor(ch, level); }
            ch.mesh.castShadow = ground.castShadow;
        }
    }
};
PandoraTerrainChunks.group.name = 'TerrainChunks';
scene.add(PandoraTerrainChunks.group);
window.PandoraTerrainChunks = PandoraTerrainChunks;

// Lapisan salju dan tanah tebal: peta ketebalan dari atas (Luminance = tanah, Alpha = salju).
const COVER_MAP_SIZE = 1024;
const COVER_MAP_EXTENT = 200;
const COVER_DIRT_DEPTH = 0.22;
const COVER_SNOW_DEPTH = 0.48;
const coverMapData = new Uint8Array(COVER_MAP_SIZE * COVER_MAP_SIZE * 2);
const coverMapTexture = new THREE.DataTexture(coverMapData, COVER_MAP_SIZE, COVER_MAP_SIZE, THREE.LuminanceAlphaFormat);
coverMapTexture.minFilter = THREE.LinearFilter;
coverMapTexture.magFilter = THREE.LinearFilter;
coverMapTexture.needsUpdate = true;
let dirtStrokes = [];
let coverVersion = 0;

// Noise menyambung untuk tanah dan salju: R gumpalan, G retakan, B dan A kemiringan R
function createCoverNoiseTexture() {
    const size = 256;
    const data = new Uint8Array(size * size * 4);
    const wrap = (v, n) => ((v % n) + n) % n;
    const gradientLayer = (cells) => {
        const angles = new Float32Array(cells * cells).map(() => Math.random() * Math.PI * 2);
        return (u, v) => {
            const fx = u * cells, fy = v * cells;
            const ix = Math.floor(fx), iy = Math.floor(fy);
            const tx = fx - ix, ty = fy - iy;
            const corner = (a, b) => {
                const angle = angles[wrap(iy + b, cells) * cells + wrap(ix + a, cells)];
                return Math.cos(angle) * (tx - a) + Math.sin(angle) * (ty - b);
            };
            const sx = tx * tx * tx * (tx * (tx * 6 - 15) + 10), sy = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
            return (corner(0, 0) * (1 - sx) + corner(1, 0) * sx) * (1 - sy) + (corner(0, 1) * (1 - sx) + corner(1, 1) * sx) * sy;
        };
    };
    const octaves = [[gradientLayer(4), 1], [gradientLayer(8), 0.55], [gradientLayer(16), 0.3], [gradientLayer(32), 0.16], [gradientLayer(64), 0.08]];
    const warpA = gradientLayer(6), warpB = gradientLayer(6);
    const fbm = (u, v) => octaves.reduce((sum, [layer, weight]) => sum + layer(u, v) * weight, 0);

    const crackCells = 18;
    const seeds = new Float32Array(crackCells * crackCells * 2).map(() => Math.random());
    const crackEdge = (u, v) => {
        const fx = u * crackCells, fy = v * crackCells;
        const ix = Math.floor(fx), iy = Math.floor(fy);
        let first = 9, second = 9;
        for (let b = -1; b <= 1; b++) {
            for (let a = -1; a <= 1; a++) {
                const cell = (wrap(iy + b, crackCells) * crackCells + wrap(ix + a, crackCells)) * 2;
                const d = Math.hypot(ix + a + seeds[cell] - fx, iy + b + seeds[cell + 1] - fy);
                if (d < first) { second = first; first = d; }
                else if (d < second) second = d;
            }
        }
        return second - first;
    };

    const height = new Float32Array(size * size);
    let low = Infinity, high = -Infinity;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = x / size, v = y / size;
            const wu = u + warpA(u, v) * 0.09, wv = v + warpB(u, v) * 0.09;
            const value = fbm(wu, wv);
            height[y * size + x] = value;
            low = Math.min(low, value);
            high = Math.max(high, value);
            data[(y * size + x) * 4 + 1] = 255 * Math.min(1, crackEdge(wu + warpB(u, v) * 0.03, wv + warpA(u, v) * 0.03));
        }
    }
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const i = y * size + x;
            const slopeX = height[y * size + wrap(x + 1, size)] - height[y * size + wrap(x - 1, size)];
            const slopeY = height[wrap(y + 1, size) * size + x] - height[wrap(y - 1, size) * size + x];
            data[i * 4] = 255 * (height[i] - low) / (high - low);
            data[i * 4 + 2] = Math.max(0, Math.min(255, 127.5 + slopeX * 900));
            data[i * 4 + 3] = Math.max(0, Math.min(255, 127.5 + slopeY * 900));
        }
    }
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    return texture;
}

const groundCoverUniforms = {
    uSnowCover: WEATHER_UNIFORMS.uSnowCover,   // Salju cuaca menutup tanah merata (weather.js)
    uCoverMap: { value: coverMapTexture },
    uCoverNoise: { value: createCoverNoiseTexture() },
    uCoverSun: { value: new THREE.Vector3(0.5, 0.8, 0.3).normalize() }
};

// Warna dipakai bersama oleh tanah jauh dan permukaan dekat pemain, supaya sambungannya tidak terlihat
const GROUND_COVER_GLSL = `
    uniform sampler2D uCoverMap;
    uniform sampler2D uCoverNoise;
    uniform vec3 uCoverSun;
    uniform float uSnowCover;
    vec4 groundCover(vec2 xz, vec3 shapeNormal) {
        vec4 cover = texture2D(uCoverMap, (xz + ${COVER_MAP_EXTENT.toFixed(1)} * 0.5) / ${COVER_MAP_EXTENT.toFixed(1)});
        float dirt = cover.r;
        float snow = cover.a;
        // Salju cuaca: mula-mula tipis berbintik, lalu menutup rata. Bercak tanah terakhir yang tertutup
        // mengikuti noise lebar, jadi tidak tampak seperti lapisan cat seragam.
        if (uSnowCover > 0.001) {
            float patchy = texture2D(uCoverNoise, xz * 0.05).r * 0.7 + texture2D(uCoverNoise, xz * 0.21).r * 0.3;
            snow = max(snow, clamp(uSnowCover * 1.35 - (1.0 - patchy) * 0.45, 0.0, 1.0));
            dirt *= 1.0 - snow;
        }
        float amount = max(dirt, snow);
        if (amount < 0.01) return vec4(0.0);
        // Empat skala dengan sudut dan periode berbeda, supaya ulangan teksturnya tidak pernah segaris
        mat2 r1 = mat2(0.809, 0.588, -0.588, 0.809);
        mat2 r2 = mat2(0.309, -0.951, 0.951, 0.309);
        mat2 r3 = mat2(-0.530, 0.848, -0.848, -0.530);
        mat2 r4 = mat2(0.946, 0.326, -0.326, 0.946);
        vec4 n1 = texture2D(uCoverNoise, r1 * xz * 0.037);
        vec4 n2 = texture2D(uCoverNoise, r2 * xz * 0.113);
        vec4 n3 = texture2D(uCoverNoise, r3 * xz * 0.331);
        vec4 n4 = texture2D(uCoverNoise, r4 * xz * 0.977);
        vec2 slope = ((n1.ba - 0.5) * r1) * 0.5 + ((n2.ba - 0.5) * r2) * 0.8 + ((n3.ba - 0.5) * r3) * 0.8 + ((n4.ba - 0.5) * r4) * 0.45;
        float snowShare = snow / max(0.001, dirt + snow);
        float bump = mix(1.15, 0.85, snowShare);
        vec3 n = normalize(shapeNormal - vec3(slope.x, 0.0, slope.y) * bump);
        float light = clamp(dot(n, uCoverSun) / max(uCoverSun.y, 0.3), 0.45, 1.3);

        // Tanah liat: warna berubah pelan, retakan halus hanya muncul di sebagian area
        float tone = n1.r * 0.5 + n2.r * 0.3 + n3.r * 0.2;
        vec3 dirtColor = mix(vec3(0.062, 0.031, 0.015), vec3(0.122, 0.064, 0.031), smoothstep(0.22, 0.8, tone));
        dirtColor *= 0.86 + n4.r * 0.28;
        float crack = (1.0 - smoothstep(0.02, 0.12, n2.g)) * smoothstep(0.5, 0.72, n1.r);
        dirtColor *= (1.0 - crack * 0.38) * light;

        // Salju: alur tiupan angin memanjang, gundukan besar, dan kilau halus
        vec4 wind = texture2D(uCoverNoise, r2 * xz * vec2(0.09, 0.62) + n1.rg * 0.12);
        float snowLight = light + (wind.g - 0.5) * 0.28 + (wind.r - 0.5) * 0.32;
        vec3 snowColor = mix(vec3(0.14, 0.2, 0.36), vec3(0.5, 0.53, 0.58), smoothstep(0.42, 1.08, snowLight));
        snowColor *= 0.84 + tone * 0.3;
        snowColor += smoothstep(0.74, 0.8, n4.r) * smoothstep(0.85, 1.15, snowLight) * 0.2;

        float mask = smoothstep(0.02, 0.1, amount + (n1.r + n2.r - 1.0) * 0.05);
        return vec4(mix(dirtColor, snowColor, snowShare), mask);
    }
`;

function stampCover(x, z, radius, thickness, erase, kind) {
    const scale = COVER_MAP_SIZE / COVER_MAP_EXTENT;
    const cx = (x + COVER_MAP_EXTENT / 2) * scale;
    const cz = (z + COVER_MAP_EXTENT / 2) * scale;
    const r = Math.max(1.2, radius * scale);
    const value = thickness * 255;
    const minX = Math.max(0, Math.floor(cx - r)), maxX = Math.min(COVER_MAP_SIZE - 1, Math.ceil(cx + r));
    const minZ = Math.max(0, Math.floor(cz - r)), maxZ = Math.min(COVER_MAP_SIZE - 1, Math.ceil(cz + r));
    for (let row = minZ; row <= maxZ; row++) {
        for (let col = minX; col <= maxX; col++) {
            const d = Math.hypot(col - cx, row - cz) / r;
            if (d >= 1) continue;
            const edge = 1 - Math.pow(d, 3);
            const index = (row * COVER_MAP_SIZE + col) * 2;
            if (erase) {
                coverMapData[index] *= 1 - edge;
                coverMapData[index + 1] *= 1 - edge;
            } else {
                const own = index + (kind === 1 ? 1 : 0);
                const other = index + (kind === 1 ? 0 : 1);
                coverMapData[own] = Math.max(coverMapData[own], value * edge);
                coverMapData[other] *= 1 - edge;
            }
        }
    }
}

// kind: 0 tanah, 1 salju
function paintDirt(point, radius, thickness, erase, kind) {
    const stroke = [+point.x.toFixed(2), +point.z.toFixed(2), +radius.toFixed(2), +thickness.toFixed(2), erase ? 1 : 0, kind === 1 ? 1 : 0];
    const last = dirtStrokes[dirtStrokes.length - 1];
    if (last && last[4] === stroke[4] && last[3] === stroke[3] && last[5] === stroke[5] && last[2] === stroke[2] && Math.hypot(last[0] - stroke[0], last[1] - stroke[1]) < radius * 0.2) return;
    if (erase && dirtStrokes.length === 0) return;
    dirtStrokes.push(stroke);
    stampCover(stroke[0], stroke[1], stroke[2], stroke[3], erase, stroke[5]);
    coverMapTexture.needsUpdate = true;
    coverVersion++;
}

function setDirtStrokes(strokes) {
    dirtStrokes = Array.isArray(strokes) ? strokes.slice() : [];
    coverMapData.fill(0);
    dirtStrokes.forEach(s => stampCover(s[0], s[1], s[2], s[3], s[4] === 1, s[5] === 1 ? 1 : 0));
    coverMapTexture.needsUpdate = true;
    coverVersion++;
}

function getDirtStrokes() {
    return dirtStrokes;
}

// ── Salju & genangan cuaca di sisi CPU, rumusnya sama persis dengan shader ──
// Dipakai fisika: jejak/alur di salju cuaca dan riak/percikan saat melewati genangan.
const WEATHER_SNOW_DEPTH = 0.14;    // Salju cuaca lebih tipis dari salju kuas

// Sampel kanal R noise penutup, bilinear + berulang (sama dengan texture2D pada RepeatWrapping)
function sampleCoverNoise(u, v) {
    const tex = groundCoverUniforms.uCoverNoise.value;
    const data = tex.image.data, size = tex.image.width;
    const fx = u * size - 0.5, fy = v * size - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const wrap = n => ((n % size) + size) % size;
    const at = (x, y) => data[(wrap(y) * size + wrap(x)) * 4] / 255;
    return (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
}

function weatherSnowAmountAt(x, z) {
    const cover = WEATHER_UNIFORMS.uSnowCover.value;
    if (cover <= 0.001) return 0;
    const patchy = sampleCoverNoise(x * 0.05, z * 0.05) * 0.7 + sampleCoverNoise(x * 0.21, z * 0.21) * 0.3;
    return Math.max(0, Math.min(1, cover * 1.35 - (1 - patchy) * 0.45));
}

// 0..1 seberapa dalam titik ini berada di genangan (sama dengan shader tanah)
function getPuddleAmountAt(x, z) {
    const puddles = WEATHER_UNIFORMS.uPuddles.value;
    if (puddles <= 0.001) return 0;
    const normal = getTerrainNormalAt(x, z);
    const flatness = THREE.MathUtils.smoothstep(normal.y, 0.93, 0.995);
    if (flatness <= 0) return 0;
    const pn = sampleCoverNoise(x * 0.045, z * 0.045) * 0.65 + sampleCoverNoise(x * 0.16, z * 0.16) * 0.35;
    const thr = 0.9 + (0.5 - 0.9) * puddles;
    return THREE.MathUtils.smoothstep(pn, thr, thr + 0.05) * flatness * Math.min(1, puddles * 2);
}
window.getPuddleAmountAt = getPuddleAmountAt;

function hasDirtPainted() {
    // Salju cuaca juga lapisan yang bisa diinjak (jejak, alur, butiran terlempar)
    return dirtStrokes.length > 0 || WEATHER_UNIFORMS.uSnowCover.value > 0.05;
}

// Kedalaman lapisan di titik ini dalam satuan dunia
function getCoverDepth(x, z) {
    const weather = weatherSnowAmountAt(x, z) * WEATHER_SNOW_DEPTH;
    const scale = COVER_MAP_SIZE / COVER_MAP_EXTENT;
    const col = Math.round((x + COVER_MAP_EXTENT / 2) * scale);
    const row = Math.round((z + COVER_MAP_EXTENT / 2) * scale);
    if (col < 0 || row < 0 || col >= COVER_MAP_SIZE || row >= COVER_MAP_SIZE) return weather;
    const index = (row * COVER_MAP_SIZE + col) * 2;
    return Math.max(weather, Math.max(coverMapData[index] * COVER_DIRT_DEPTH, coverMapData[index + 1] * COVER_SNOW_DEPTH) / 255);
}

function isCoverSnow(x, z) {
    const scale = COVER_MAP_SIZE / COVER_MAP_EXTENT;
    const index = (Math.round((z + COVER_MAP_EXTENT / 2) * scale) * COVER_MAP_SIZE + Math.round((x + COVER_MAP_EXTENT / 2) * scale)) * 2;
    const dirt = (coverMapData[index] || 0) * COVER_DIRT_DEPTH / 255;
    if (weatherSnowAmountAt(x, z) * WEATHER_SNOW_DEPTH > dirt) return true;
    return coverMapData[index + 1] > coverMapData[index];
}

function getTerrainNormalAt(x, z) {
    const delta = 0.15;
    const hL = getTerrainHeightFast(x - delta, z);
    const hR = getTerrainHeightFast(x + delta, z);
    const hD = getTerrainHeightFast(x, z - delta);
    const hU = getTerrainHeightFast(x, z + delta);

    const normal = new THREE.Vector3(hL - hR, 2.0 * delta, hD - hU);
    return normal.normalize();
}

/* ---------- Pahat tanah lanjutan ----------
 * raise / lower : naik-turun lembut (kekuatan bisa diatur)
 * hill          : bukit alami membulat + variasi noise, puncak dibatasi Tinggi Target
 * mesa          : dataran tinggi rata (puncak datar di Tinggi Target, lereng halus) — cocok untuk jalan
 * flatten       : ratakan ke tinggi titik awal sapuan (naik & turun)
 * ramp          : tanjakan lurus dari titik awal ke titik kursor (tinggi awal → tinggi akhir), untuk jalan naik bukit
 * smooth        : haluskan tonjolan / lekukan
 */
const sculptStroke = { active: false, mode: null, startX: 0, startZ: 0, startH: 0, snapshot: null };

function sculptParam(id, fallback) {
    const el = document.getElementById(id);
    const v = el ? parseFloat(el.value) : NaN;
    return Number.isFinite(v) ? v : fallback;
}

// noise nilai halus untuk variasi bentuk bukit
function sculptNoise(x, z) {
    const h = (ix, iz) => { let n = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
    const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
    return h(xi, zi) * (1 - u) * (1 - v) + h(xi + 1, zi) * u * (1 - v) + h(xi, zi + 1) * (1 - u) * v + h(xi + 1, zi + 1) * u * v;
}

function beginSculptStroke(hitPoint, mode) {
    const posAttr = groundGeo.attributes.position;
    sculptStroke.active = true;
    sculptStroke.mode = mode;
    sculptStroke.startX = hitPoint.x;
    sculptStroke.startZ = hitPoint.z;
    sculptStroke.startH = getTerrainHeightFast(hitPoint.x, hitPoint.z);
    // Tanjakan digambar ulang dari bentuk awal setiap kali kursor bergerak
    sculptStroke.snapshot = null;
    if (mode === 'ramp') {
        sculptStroke.snapshot = new Float32Array(posAttr.count);
        for (let i = 0; i < posAttr.count; i++) sculptStroke.snapshot[i] = posAttr.getY(i);
    }
}

function endSculptStroke() {
    sculptStroke.active = false;
    sculptStroke.snapshot = null;
}

// Bobot lereng: 1 di dalam inti datar, turun halus sampai 0 di tepi radius
function sculptFalloff(dist, radius, slope) {
    const inner = radius * (1 - slope);
    if (dist <= inner) return 1;
    if (dist >= radius) return 0;
    return smoothstep(radius, inner, dist);
}

function sculptTerrainAdvanced(hitPoint, mode, radius) {
    const posAttr = groundGeo.attributes.position;
    const strength = sculptParam('slider-sculpt-strength', 0.5);
    const target = sculptParam('slider-sculpt-height', 4);
    const slope = sculptParam('slider-sculpt-slope', 0.5);
    const halfSize = groundSize / 2;
    const stride = groundSegments + 1;
    if (!sculptStroke.active || sculptStroke.mode !== mode) beginSculptStroke(hitPoint, mode);

    if (mode === 'ramp') {
        const snap = sculptStroke.snapshot;
        if (!snap) return;
        const ax = sculptStroke.startX, az = sculptStroke.startZ, bx = hitPoint.x, bz = hitPoint.z;
        const ha = sculptStroke.startH;
        // tinggi ujung = tanah asli di titik kursor (sebelum sapuan ini)
        const hb = sampleSnapshotHeight(snap, bx, bz);
        const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
        for (let i = 0; i < posAttr.count; i++) posAttr.setY(i, snap[i]);
        if (L2 > 0.25) {
            const minX = Math.min(ax, bx) - radius, maxX = Math.max(ax, bx) + radius;
            const minZ = Math.min(az, bz) - radius, maxZ = Math.max(az, bz) + radius;
            const gx0 = Math.max(0, Math.floor((minX + halfSize) / groundSize * groundSegments));
            const gx1 = Math.min(groundSegments, Math.ceil((maxX + halfSize) / groundSize * groundSegments));
            const gz0 = Math.max(0, Math.floor((minZ + halfSize) / groundSize * groundSegments));
            const gz1 = Math.min(groundSegments, Math.ceil((maxZ + halfSize) / groundSize * groundSegments));
            for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
                const idx = gz * stride + gx, vx = posAttr.getX(idx), vz = posAttr.getZ(idx);
                const t = Math.max(0, Math.min(1, ((vx - ax) * dx + (vz - az) * dz) / L2));
                const px = ax + dx * t, pz = az + dz * t;
                const w = sculptFalloff(Math.hypot(vx - px, vz - pz), radius, slope);
                if (w <= 0) continue;
                const tt = t * t * (3 - 2 * t) * 0.35 + t * 0.65; // ujung sedikit melandai
                const want = ha + (hb - ha) * tt;
                posAttr.setY(idx, snap[idx] + (want - snap[idx]) * w);
            }
        }
        posAttr.needsUpdate = true;
        if (typeof syncTerrainHeightToWater === 'function') syncTerrainHeightToWater();
        return;
    }

    const centerGX = ((hitPoint.x + halfSize) / groundSize) * groundSegments;
    const centerGZ = ((hitPoint.z + halfSize) / groundSize) * groundSegments;
    const gridRadius = Math.ceil((radius / groundSize) * groundSegments) + 1;
    const minX = Math.max(0, Math.floor(centerGX - gridRadius)), maxX = Math.min(groundSegments, Math.ceil(centerGX + gridRadius));
    const minZ = Math.max(0, Math.floor(centerGZ - gridRadius)), maxZ = Math.min(groundSegments, Math.ceil(centerGZ + gridRadius));

    // Haluskan memakai salinan, agar hasil tidak bergantung urutan vertex
    let src = null;
    if (mode === 'smooth') {
        src = new Float32Array(posAttr.count);
        for (let i = 0; i < posAttr.count; i++) src[i] = posAttr.getY(i);
    }

    let modified = false;
    for (let gz = minZ; gz <= maxZ; gz++) {
        for (let gx = minX; gx <= maxX; gx++) {
            const idx = gz * stride + gx;
            const vx = posAttr.getX(idx), vz = posAttr.getZ(idx);
            const dist = Math.hypot(vx - hitPoint.x, vz - hitPoint.z);
            if (dist > radius) continue;
            const y = posAttr.getY(idx);
            let ny = y;

            if (mode === 'hill') {
                // profil lonceng + noise, tumbuh perlahan sampai tinggi target
                const bell = Math.pow(Math.cos(Math.min(1, dist / radius) * Math.PI / 2), 1.6);
                const n = sculptNoise(vx * 0.18 + 7.3, vz * 0.18 - 3.1) * 0.65 + sculptNoise(vx * 0.45, vz * 0.45) * 0.35;
                const want = target * bell * (0.78 + 0.44 * n);
                if (want > y) ny = y + (want - y) * (0.08 + 0.32 * strength);
            } else if (mode === 'mesa') {
                const w = sculptFalloff(dist, radius, slope);
                const want = target * w;
                if (want > y) ny = y + (want - y) * (0.25 + 0.75 * strength);
            } else if (mode === 'flatten') {
                const w = sculptFalloff(dist, radius, slope);
                ny = y + (sculptStroke.startH - y) * w * (0.2 + 0.8 * strength);
            } else if (mode === 'smooth') {
                let sum = 0, cnt = 0;
                for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
                    const nx = gx + ox, nz = gz + oz;
                    if (nx < 0 || nz < 0 || nx > groundSegments || nz > groundSegments) continue;
                    sum += src[nz * stride + nx]; cnt++;
                }
                const w = Math.cos((dist / radius) * (Math.PI / 2));
                ny = y + (sum / cnt - y) * w * (0.15 + 0.7 * strength);
            }
            if (ny !== y) { posAttr.setY(idx, ny); modified = true; }
        }
    }
    if (modified) {
        posAttr.needsUpdate = true;
        if (typeof syncTerrainHeightToWater === 'function') syncTerrainHeightToWater();
    }
}

function sampleSnapshotHeight(snap, x, z) {
    const halfSize = groundSize / 2;
    const gx = Math.max(0, Math.min(groundSegments, ((x + halfSize) / groundSize) * groundSegments));
    const gz = Math.max(0, Math.min(groundSegments, ((z + halfSize) / groundSize) * groundSegments));
    const x0 = Math.min(groundSegments - 1, Math.floor(gx)), z0 = Math.min(groundSegments - 1, Math.floor(gz));
    const tx = gx - x0, tz = gz - z0, s = groundSegments + 1;
    const a = snap[z0 * s + x0], b = snap[z0 * s + x0 + 1], c = snap[(z0 + 1) * s + x0], d = snap[(z0 + 1) * s + x0 + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
}

function sculptTerrain(hitPoint, mode, radius) {
    if (mode !== 'raise' && mode !== 'lower') {
        sculptTerrainAdvanced(hitPoint, mode, radius);
        return;
    }
    const posAttr = groundGeo.attributes.position;
    const strength = sculptParam('slider-sculpt-strength', 0.5);
    const delta = (mode === 'raise' ? 0.15 : -0.15) * (0.3 + strength * 1.4);

    const halfSize = groundSize / 2;
    const centerGX = ((hitPoint.x + halfSize) / groundSize) * groundSegments;
    const centerGZ = ((hitPoint.z + halfSize) / groundSize) * groundSegments;
    const gridRadius = Math.ceil((radius / groundSize) * groundSegments);

    const minX = Math.max(0, Math.floor(centerGX - gridRadius));
    const maxX = Math.min(groundSegments, Math.ceil(centerGX + gridRadius));
    const minZ = Math.max(0, Math.floor(centerGZ - gridRadius));
    const maxZ = Math.min(groundSegments, Math.ceil(centerGZ + gridRadius));

    let modified = false;

    for (let gz = minZ; gz <= maxZ; gz++) {
        for (let gx = minX; gx <= maxX; gx++) {
            const idx = gz * (groundSegments + 1) + gx;
            const vx = posAttr.getX(idx);
            const vz = posAttr.getZ(idx);

            const dist = Math.hypot(vx - hitPoint.x, vz - hitPoint.z);
            if (dist <= radius) {
                const factor = Math.cos((dist / radius) * (Math.PI / 2));
                posAttr.setY(idx, posAttr.getY(idx) + delta * factor);
                modified = true;
            }
        }
    }

    if (modified) {
        posAttr.needsUpdate = true;
        if (typeof syncTerrainHeightToWater === 'function') {
            syncTerrainHeightToWater();
        }
    }
}

function smoothstep(min, max, value) {
    const x = Math.max(0, Math.min(1, (value - min) / (max - min)));
    return x * x * (3 - 2 * x);
}

// ========================================================
// 4C. VOLUMETRIC PROCEDURAL CLAY CLODS & PEBBLES (3D Scatter Components)
// Ribuan komponen fisik 3D gumpalan lempung tebal & kerikil alami
// ========================================================
const maxClayPebbles = 5000;
const pebbleGeo = new THREE.DodecahedronGeometry(0.046, 0);
pebbleGeo.scale(1.15, 0.75, 1.0); // Proporsi batu kerikil dan gumpalan lempung

const pebbleMat = new THREE.MeshToonMaterial({
    color: 0x9e5b38,
    roughness: 0.78
});

const clayPebblesMesh = new THREE.InstancedMesh(pebbleGeo, pebbleMat, maxClayPebbles);
clayPebblesMesh.visible = false; // Dinonaktifkan: Tekstur tanah dibangun dengan 350.000+ butiran & agregat mikro di shader
clayPebblesMesh.castShadow = false;
clayPebblesMesh.receiveShadow = false;

const _dummyPebbleMatrix = new THREE.Matrix4();
const _dummyPebblePos = new THREE.Vector3();
const _dummyPebbleScale = new THREE.Vector3(0, 0, 0);
const _dummyPebbleQuat = new THREE.Quaternion();
const _dummyPebbleEuler = new THREE.Euler();

const clayPebbleActive = new Uint8Array(maxClayPebbles);
const clayPebblePos = new Float32Array(maxClayPebbles * 3);
let nextPebbleIdx = 0;

for (let i = 0; i < maxClayPebbles; i++) {
    _dummyPebbleMatrix.makeScale(0, 0, 0);
    clayPebblesMesh.setMatrixAt(i, _dummyPebbleMatrix);
}
clayPebblesMesh.instanceMatrix.needsUpdate = true;

// Palet warna lempung terakota beraneka ragam
const pebblePalette = [
    new THREE.Color(0x5a2f1a),
    new THREE.Color(0x7a3d22),
    new THREE.Color(0x9e5430),
    new THREE.Color(0xb2643a),
    new THREE.Color(0xc67c4e),
    new THREE.Color(0xd99564)
];
for (let i = 0; i < maxClayPebbles; i++) {
    clayPebblesMesh.setColorAt(i, pebblePalette[i % pebblePalette.length]);
}
if (clayPebblesMesh.instanceColor) clayPebblesMesh.instanceColor.needsUpdate = true;
scene.add(clayPebblesMesh);
window.clayPebblesMesh = clayPebblesMesh;

function spawnClayPebblesAround(hitX, hitZ, radius) {
    // No-op: Tekstur tanah sekarang dibangun mikroskopis langsung pada Albedo & Normal Map shader
}

function removeClayPebblesAround(hitX, hitZ, radius) {
    // No-op
}

function clearClayPebbles() {
    if (typeof clayPebblesMesh === 'undefined' || !clayPebblesMesh) return;
    for (let i = 0; i < maxClayPebbles; i++) {
        clayPebbleActive[i] = 0;
        _dummyPebbleMatrix.makeScale(0, 0, 0);
        clayPebblesMesh.setMatrixAt(i, _dummyPebbleMatrix);
    }
    clayPebblesMesh.instanceMatrix.needsUpdate = true;
}
window.clearClayPebbles = clearClayPebbles;
window.spawnClayPebblesAround = spawnClayPebblesAround;
window.removeClayPebblesAround = removeClayPebblesAround;

function paintRoadOnTerrain(hitPoint, roadType, radius) {
    const posAttr = groundGeo.attributes.position;
    const colAttr = groundGeo.attributes.color;

    const halfSize = groundSize / 2;
    const centerGX = ((hitPoint.x + halfSize) / groundSize) * groundSegments;
    const centerGZ = ((hitPoint.z + halfSize) / groundSize) * groundSegments;
    const gridRadius = Math.ceil((radius / groundSize) * groundSegments);

    const minX = Math.max(0, Math.floor(centerGX - gridRadius));
    const maxX = Math.min(groundSegments, Math.ceil(centerGX + gridRadius));
    const minZ = Math.max(0, Math.floor(centerGZ - gridRadius));
    const maxZ = Math.min(groundSegments, Math.ceil(centerGZ + gridRadius));

    const dirtPathBase = new THREE.Color(0xd9b882);
    const mossyPathBase = new THREE.Color(0x6e8f52);

    let colorModified = false;
    let posModified = false;

    for (let gz = minZ; gz <= maxZ; gz++) {
        for (let gx = minX; gx <= maxX; gx++) {
            const idx = gz * (groundSegments + 1) + gx;
            const vx = posAttr.getX(idx);
            const vz = posAttr.getZ(idx);

            const dist = Math.hypot(vx - hitPoint.x, vz - hitPoint.z);
            if (dist <= radius) {
                const edgeFactor = dist / radius;
                const factor = Math.pow(1.0 - smoothstep(0.4, 1.0, edgeFactor), 1.2);

                if (roadType === 'remove') {
                    colAttr.setXYZ(idx, defaultBaseGrassColor.r, defaultBaseGrassColor.g, defaultBaseGrassColor.b);
                    colorModified = true;
                } else if (roadType === 'road_clay') {
                    // ========================================================
                    // 1. ELEVASI TANAH LIAT TERPADATKAN (Compacted Soil Profile)
                    // ========================================================
                    // Sangat tipis (~0.010 - 0.014 unit) dan konvergen (tidak menumpuk berlebihan)
                    const domeShape = Math.cos(edgeFactor * Math.PI * 0.5); // 1.0 di tengah -> 0.0 di tepian
                    const targetLift = domeShape * 0.012 * factor;
                    const curY = posAttr.getY(idx);
                    const targetY = hitPoint.y + targetLift;
                    const diffY = targetY - curY;
                    if (Math.abs(diffY) > 0.0005) {
                        posAttr.setY(idx, curY + diffY * 0.12 * factor);
                        posModified = true;
                    }

                    // ========================================================
                    // 2. TEKSTUR TANAH LIAT MULTI-LAYER (Rich Terracotta Clay)
                    // ========================================================
                    const nx = (vx + halfSize) / groundSize;
                    const nz = (vz + halfSize) / groundSize;

                    // Multi-frekuensi variasi lempung (FBM + Smooth Noise berdensitas tinggi)
                    let clayNoise = fbm(nx * 28.0, nz * 28.0) * 0.65;
                    clayNoise += smoothNoise(nx * 95.0, nz * 95.0) * 0.25;
                    clayNoise += (smoothNoise(nx * 240.0, nz * 240.0) - 0.5) * 0.15;

                    // Rekahan / celah pori lempung (crevice cracks)
                    const crevice = Math.pow(Math.abs(smoothNoise(nx * 65.0 + 1.2, nz * 65.0 + 4.5) - 0.5) * 2.0, 4.0);

                    // Butiran pasir / silt mineral
                    const mineralGrain = (hash(Math.floor(vx * 16.0), Math.floor(vz * 16.0)) - 0.5) * (18.0 / 255.0);

                    const t = Math.min(1.0, Math.max(0.0, clayNoise * 1.1));

                    let targetR, targetG, targetB;
                    if (t < 0.5) {
                        const subT = t * 2.0;
                        targetR = THREE.MathUtils.lerp(82 / 255, 164 / 255, subT);
                        targetG = THREE.MathUtils.lerp(46 / 255, 88 / 255, subT);
                        targetB = THREE.MathUtils.lerp(30 / 255, 48 / 255, subT);
                    } else {
                        const subT = (t - 0.5) * 2.0;
                        targetR = THREE.MathUtils.lerp(164 / 255, 210 / 255, subT);
                        targetG = THREE.MathUtils.lerp(88 / 255, 138 / 255, subT);
                        targetB = THREE.MathUtils.lerp(48 / 255, 80 / 255, subT);
                    }

                    // Padukan rekahan pori lempung & butiran mineral silt
                    targetR = Math.min(1.0, Math.max(0.0, targetR * (1.0 - crevice * 0.22) + mineralGrain));
                    targetG = Math.min(1.0, Math.max(0.0, targetG * (1.0 - crevice * 0.22) + mineralGrain * 0.8));
                    targetB = Math.min(1.0, Math.max(0.0, targetB * (1.0 - crevice * 0.20) + mineralGrain * 0.6));

                    const curR = colAttr.getX(idx);
                    const curG = colAttr.getY(idx);
                    const curB = colAttr.getZ(idx);

                    const blendedR = THREE.MathUtils.lerp(curR, targetR, factor);
                    const blendedG = THREE.MathUtils.lerp(curG, targetG, factor);
                    const blendedB = THREE.MathUtils.lerp(curB, targetB, factor);

                    colAttr.setXYZ(idx, blendedR, blendedG, blendedB);
                    colorModified = true;
                } else {
                    const organicNoise = (Math.sin(vx * 1.8) * Math.cos(vz * 1.8) * 0.04) +
                        (Math.sin(vx * 5.2) * Math.cos(vz * 5.2) * 0.02) +
                        ((Math.random() - 0.5) * 0.03);

                    const targetCol = roadType === 'road_brown' ? dirtPathBase : mossyPathBase;

                    const curR = colAttr.getX(idx);
                    const curG = colAttr.getY(idx);
                    const curB = colAttr.getZ(idx);

                    const blendedR = THREE.MathUtils.lerp(curR, targetCol.r + organicNoise, factor);
                    const blendedG = THREE.MathUtils.lerp(curG, targetCol.g + organicNoise, factor);
                    const blendedB = THREE.MathUtils.lerp(curB, targetCol.b + organicNoise, factor);

                    colAttr.setXYZ(idx, blendedR, blendedG, blendedB);
                    colorModified = true;
                }
            }
        }
    }

    if (colorModified) {
        colAttr.needsUpdate = true;
    }
    if (posModified) {
        posAttr.needsUpdate = true;
        groundGeo.computeVertexNormals();
        groundGeo.computeBoundingBox();
        groundGeo.computeBoundingSphere();
        if (typeof syncTerrainHeightToWater === 'function') {
            syncTerrainHeightToWater();
        }
    }
}

// ==========================================
// SCORCHED / BURNED TERRAIN GROUND EFFECT (PERMANENT)
// ==========================================
function burnTerrainInRadius(centerPos, radius) {
    if (typeof groundGeo === 'undefined' || !groundGeo || !groundGeo.attributes.color || !groundGeo.attributes.position) return;
    const posAttr = groundGeo.attributes.position;
    const colAttr = groundGeo.attributes.color;
    const count = posAttr.count;
    let updated = false;
    const radSq = radius * radius;

    for (let i = 0; i < count; i++) {
        const vx = posAttr.getX(i);
        const vy = posAttr.getY(i);
        const vz = posAttr.getZ(i);

        const dx = vx - centerPos.x;
        const dy = vy - centerPos.y;
        const dz = vz - centerPos.z;
        const distSq = dx * dx + dy * dy + dz * dz;

        if (distSq <= radSq) {
            const dist = Math.sqrt(distSq);
            const falloff = dist / radius;
            const factor = Math.pow(Math.max(0, 1.0 - falloff), 1.6);
            const curR = colAttr.getX(i);
            const curG = colAttr.getY(i);
            const curB = colAttr.getZ(i);

            // Warna gosong hitam arang tanah di pusat kawah ledakan
            const targetChar = 0.045 + (Math.random() - 0.5) * 0.01;
            const newR = THREE.MathUtils.lerp(curR, targetChar, factor * 0.92);
            const newG = THREE.MathUtils.lerp(curG, targetChar, factor * 0.92);
            const newB = THREE.MathUtils.lerp(curB, targetChar, factor * 0.92);

            colAttr.setXYZ(i, newR, newG, newB);
            updated = true;
        }
    }

    if (updated) {
        colAttr.needsUpdate = true;
    }
}
window.burnTerrainInRadius = burnTerrainInRadius;

