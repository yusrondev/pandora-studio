/* =========================================================
   BURUNG KECIL ANTAR POHON
   Burung pengicau (pipit, kutilang, jalak) hinggap di tajuk pohon, lalu terbang
   acak dari pohon A ke pohon B dengan pola terbang naik-turun khas burung kecil
   (kepak cepat - meluncur), mendarat sambil mengerem. Berlaku untuk semua jenis
   pohon: pohon Terra Paint (mati, rimbun, besar, birch, bambu, pinus) maupun
   pohon kuas lama (tree-manager). Takut pada pemain / musuh yang mendekat.
   Otomatis: tidak perlu digambar, populasi mengikuti jumlah pohon di sekitar kamera.
   ========================================================= */
(function () {
    'use strict';

    const MOBILE = (typeof PANDORA_IS_PHONE !== 'undefined' && PANDORA_IS_PHONE);
    const MAX_BIRDS = MOBILE ? 14 : 30;
    const NEAR_R = 75;          // pohon yang dihuni burung: dalam radius ini dari kamera
    const FLY_MAX = 42;         // jarak terbang terjauh antar pohon
    const SCARE_R = 5;
    const SCARE_LOW_R = 7.5;    // di semak / tanah burung lebih waspada
    const CFG = { bushChance: 0.3, diveMin: 16, diveMax: 38 }; // peluang turun ke semak; jeda burung menukik ke sungai (detik)
    const DIVE_T = 2.6;         // lama tukikan sampai menyentuh air (sama di semua layar)
    const DIVE_SCARE_R = 7;     // jari-jari ikan kabur di sekitar titik sentuh

    const group = new THREE.Group();
    group.name = 'birdsGroup';
    scene.add(group);

    const lin = (hex) => new THREE.Color(hex).convertSRGBToLinear();
    const rnd = (a, b) => a + Math.random() * (b - a);
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

    // =========================================================
    // 1. MODEL BURUNG (satu geometri, sayap dikepakkan di shader)
    //    lokal: maju +Z, atas +Y, sayap ke ±X. Panjang tubuh ±0.26 m
    // =========================================================
    function buildBirdGeometry() {
        const pos = [], col = [], wing = [], idx = [];
        const push = (x, y, z, c, w) => { pos.push(x, y, z); col.push(c.r, c.g, c.b); wing.push(w || 0); return pos.length / 3 - 1; };

        const back = lin('#6b4a2f'), backDk = lin('#3f2b1c'), belly = lin('#ddcaa6'), flank = lin('#c9ab80');
        const cap = lin('#4a3424'), brow = lin('#e3d4b6'), eyeLine = lin('#2e221a'), throat = lin('#ece2cc');
        const beakC = lin('#3a3330'), beakLo = lin('#5a4d44'), eye = lin('#0b0b0b'), ring = lin('#cdbd9e');
        const tailC = lin('#4d3523'), covert = lin('#7a5636'), primary = lin('#3e2d20'), bar = lin('#d9c7a4'), edge = lin('#8a6a48');
        const mix = (a, b, t) => new THREE.Color().copy(a).lerp(b, clamp(t, 0, 1));

        // ---- tubuh satu kesatuan: irisan elips sepanjang sumbu Z (tunggir -> dada -> leher -> kepala -> pangkal paruh)
        // [z, pusat y, setengah lebar, setengah tinggi]
        const PR = [
            [-0.080, 0.014, 0.010, 0.008],
            [-0.066, 0.008, 0.022, 0.019],
            [-0.046, 0.002, 0.034, 0.031],
            [-0.020, -0.002, 0.043, 0.041],
            [0.008, -0.001, 0.046, 0.045],
            [0.034, 0.004, 0.043, 0.043],
            [0.056, 0.015, 0.034, 0.035],
            [0.072, 0.026, 0.028, 0.029],
            [0.086, 0.034, 0.030, 0.031],
            [0.101, 0.037, 0.030, 0.030],
            [0.114, 0.035, 0.025, 0.025],
            [0.124, 0.031, 0.016, 0.017],
            [0.130, 0.029, 0.007, 0.008]
        ];
        // interpolasi halus (Catmull-Rom) supaya siluet tidak bersudut
        const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
        const rings = [];
        const SUB = 3;
        for (let i = 0; i < PR.length - 1; i++) {
            for (let k = 0; k < SUB; k++) {
                const t = k / SUB, a = PR[Math.max(0, i - 1)], b = PR[i], c = PR[i + 1], d = PR[Math.min(PR.length - 1, i + 2)];
                rings.push([0, 1, 2, 3].map(j => cr(a[j], b[j], c[j], d[j], t)));
            }
        }
        rings.push(PR[PR.length - 1]);
        const SEG = 14;
        const bodyColor = (z, nx, ny) => {
            const ax = Math.abs(nx);
            if (z > 0.074) {                                         // kepala
                if (ny > 0.55) return cap.clone();
                if (ny > 0.28 && ax > 0.35) return brow.clone();     // alis pucat
                if (ny > 0.02 && ny <= 0.28 && ax > 0.55) return eyeLine.clone(); // garis mata
                if (ny < -0.25) return throat.clone();
                return mix(brow, back, 0.25);                        // pipi
            }
            if (ny < -0.35 && z > 0.045) return throat.clone();      // tenggorokan
            const top = clamp(ny * 1.5 + 0.35, 0, 1);
            let c = mix(mix(belly, flank, ax * 0.7), back, top);
            // coretan gelap di punggung (pipit / jalak)
            if (top > 0.6 && z < 0.06) {
                const st = Math.sin(z * 260 + nx * 7) * Math.sin(nx * 31 + z * 40);
                if (st > 0.35) c = mix(c, backDk, 0.75);
            }
            // bercak halus di dada
            if (ny < 0 && ny > -0.6 && z > -0.01 && z < 0.05 && Math.sin(z * 300 + nx * 23) > 0.75) c = mix(c, flank, 0.6);
            return c;
        };
        const ringStart = [];
        for (const [z, cy, rx, ry] of rings) {
            ringStart.push(pos.length / 3);
            for (let j = 0; j <= SEG; j++) {
                const a = j / SEG * Math.PI * 2;
                const nx = Math.sin(a), ny = Math.cos(a);
                // perut sedikit rata, punggung membulat
                const yy = ny < 0 ? ny * 0.94 : ny;
                push(nx * rx, cy + yy * ry, z, bodyColor(z, nx, ny));
            }
        }
        for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < SEG; j++) {
            const a = ringStart[i] + j, b = ringStart[i + 1] + j;
            idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
        // tutup belakang (tunggir) & depan (tertutup paruh)
        {
            const r0 = rings[0], c0 = push(0, r0[1], r0[0] - 0.004, tailC);
            for (let j = 0; j < SEG; j++) idx.push(c0, ringStart[0] + j + 1, ringStart[0] + j);
            const rl = rings[rings.length - 1], cl = push(0, rl[1], rl[0] + 0.003, beakC), s0 = ringStart[rings.length - 1];
            for (let j = 0; j < SEG; j++) idx.push(cl, s0 + j, s0 + j + 1);
        }

        const ellipsoid = (cx, cy, cz, rx, ry, rz, lat, lon, colorFn) => {
            const base = pos.length / 3;
            for (let i = 0; i <= lat; i++) {
                const th = i / lat * Math.PI, st = Math.sin(th), ct = Math.cos(th);
                for (let j = 0; j <= lon; j++) {
                    const ph = j / lon * Math.PI * 2;
                    const nx = st * Math.cos(ph), ny = ct, nz = st * Math.sin(ph);
                    push(cx + nx * rx, cy + ny * ry, cz + nz * rz, colorFn(nx, ny, nz));
                }
            }
            for (let i = 0; i < lat; i++) for (let j = 0; j < lon; j++) {
                const a = base + i * (lon + 1) + j, b = a + lon + 1;
                idx.push(a, a + 1, b, a + 1, b + 1, b);
            }
        };
        // mata: bola hitam mengilap dengan lingkar pucat tipis
        for (const s of [-1, 1]) {
            ellipsoid(s * 0.0262, 0.0435, 0.1045, 0.0072, 0.0072, 0.0068, 5, 8, (nx) => (Math.abs(nx) < 0.55 ? ring.clone() : eye.clone()));
        }
        // paruh kerucut pemakan biji: rahang atas sedikit melengkung turun, rahang bawah lebih pendek
        {
            const z0 = 0.122, L = 0.027;
            const up = [], lo = [];
            const N = 6;
            for (let i = 0; i <= N; i++) {
                const a = Math.PI * i / N;                           // setengah lingkaran atas
                up.push(push(Math.cos(a) * 0.0105, 0.031 + Math.sin(a) * 0.0085, z0, beakC));
                lo.push(push(Math.cos(a) * 0.0095, 0.030 - Math.sin(a) * 0.0068, z0, beakLo));
            }
            const tipU = push(0, 0.0265, z0 + L, beakC), tipL = push(0, 0.0262, z0 + L * 0.82, beakLo);
            for (let i = 0; i < N; i++) { idx.push(up[i], up[i + 1], tipU); idx.push(lo[i + 1], lo[i], tipL); }
            // garis mulut: tutup celah antar rahang
            idx.push(up[0], tipL, tipU, up[N], tipU, tipL);
        }
        // ekor: dua lapis bulu (atas gelap, bawah pucat) dengan ujung bulu bergerigi & takik di tengah
        {
            const fan = (yOff, c0, c1, flip) => {
                const root = [], tip = [];
                const NF = 6;
                for (let k = 0; k <= NF; k++) {
                    const f = k / NF * 2 - 1;                        // -1 .. 1 melintang
                    root.push(push(f * 0.013, 0.012 + yOff, -0.072, c0));
                    const len = 0.11 - Math.abs(f) * 0.012 + (Math.abs(f) < 0.2 ? -0.008 : 0) + (k % 2 ? 0.006 : 0);
                    tip.push(push(f * 0.034, 0.024 + yOff - Math.abs(f) * 0.004, -0.072 - len, k % 2 ? c1 : mix(c1, edge, 0.35)));
                }
                for (let k = 0; k < NF; k++) {
                    if (!flip) idx.push(root[k], tip[k], root[k + 1], root[k + 1], tip[k], tip[k + 1]);
                    else idx.push(root[k], root[k + 1], tip[k], root[k + 1], tip[k + 1], tip[k]);
                }
            };
            fan(0.0025, tailC, primary, false);
            fan(-0.0015, flank, mix(belly, tailC, 0.5), true);
        }
        // kaki & cakar kecil (telapak cakar tepat di y = -0.066 agar pijakan di ujung joran / topi presisi tanpa melayang)
        {
            const legC = lin('#3c2d20');
            const seg = (x0, y0, z0, x1, y1, z1, r) => {
                const a = push(x0 - r, y0, z0, legC), b = push(x0 + r, y0, z0, legC);
                const c = push(x1 - r, y1, z1, legC), d = push(x1 + r, y1, z1, legC);
                const e = push(x0, y0, z0 - r, legC), f = push(x0, y0, z0 + r, legC);
                const g = push(x1, y1, z1 - r, legC), h = push(x1, y1, z1 + r, legC);
                idx.push(a, b, c, b, d, c, e, f, g, f, h, g);
            };
            for (const s of [-1, 1]) {
                const lx = s * 0.015;
                seg(lx, -0.03, -0.004, lx, -0.052, -0.008, 0.0034);
                seg(lx, -0.052, -0.008, lx, -0.066, 0.003, 0.0026);
                // tiga jari depan menyebar & satu jari belakang (hallux), semuanya di y = -0.066
                seg(lx, -0.066, 0.003, lx + s * 0.008, -0.066, 0.019, 0.0019);
                seg(lx, -0.066, 0.003, lx, -0.066, 0.022, 0.0019);
                seg(lx, -0.066, 0.003, lx - s * 0.006, -0.066, 0.019, 0.0019);
                seg(lx, -0.066, 0.003, lx, -0.066, -0.015, 0.0019);
            }
        }
        // sayap: stasiun sepanjang bentang. Penutup sayap -> garis sayap pucat -> bulu sekunder -> bulu primer
        // dengan ujung terpisah (jari-jari bulu) di bagian luar
        const ST = [0.026, 0.05, 0.075, 0.1, 0.122, 0.143, 0.162, 0.18, 0.196, 0.208];
        const LE = [0.04, 0.044, 0.043, 0.038, 0.03, 0.02, 0.008, -0.006, -0.022, -0.04];
        const TE = [-0.05, -0.066, -0.074, -0.08, -0.086, -0.078, -0.084, -0.07, -0.074, -0.056];
        for (const s of [-1, 1]) {
            const rows = [];
            for (let i = 0; i < ST.length; i++) {
                const row = [];
                const N = 5;
                const span = ST[i];
                for (let k = 0; k <= N; k++) {
                    const f = k / N;
                    const z = LE[i] + (TE[i] - LE[i]) * f;
                    let c;
                    if (f < 0.28) c = span < 0.11 ? covert.clone() : mix(covert, primary, 0.5);      // penutup sayap
                    else if (f < 0.42 && span < 0.13) c = bar.clone();                               // garis sayap pucat
                    else c = span > 0.12 ? primary.clone() : mix(primary, covert, 0.35);            // bulu terbang
                    if (k === N && i % 2 === 0) c = mix(c, edge, 0.5);                               // tepi bulu terang
                    // sayap sedikit melengkung (camber): tengah tali busur sedikit naik
                    const y = 0.022 + Math.sin(f * Math.PI) * 0.004 - f * 0.005 - (span - 0.026) * 0.03;
                    row.push(push(s * span, y, z, c, s * span));
                }
                rows.push(row);
            }
            for (let i = 0; i < rows.length - 1; i++) for (let k = 0; k < rows[i].length - 1; k++) {
                const a = rows[i][k], b = rows[i][k + 1], c = rows[i + 1][k], d = rows[i + 1][k + 1];
                if (s > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
            }
            // ujung bulu primer terpisah: segitiga runcing menjulur dari tepi luar
            for (let p = 0; p < 4; p++) {
                const sp = 0.168 + p * 0.012, zb = -0.03 - p * 0.012;
                const a = push(s * (sp - 0.006), 0.017 - (sp - 0.026) * 0.03, zb + 0.012, primary, s * sp);
                const b = push(s * (sp + 0.006), 0.017 - (sp - 0.026) * 0.03, zb - 0.012, primary, s * sp);
                const t = push(s * (sp + 0.03 - p * 0.003), 0.015 - (sp - 0.026) * 0.03, zb - 0.02 - p * 0.004, primary, s * Math.min(0.24, sp + 0.03));
                if (s > 0) idx.push(a, t, b); else idx.push(a, b, t);
            }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        geo.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        return geo;
    }

    function birdMaterial() {
        const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, side: THREE.DoubleSide });
        mat.onBeforeCompile = (sh) => {
            sh.vertexShader = sh.vertexShader
                .replace('#include <common>', `#include <common>
attribute float aWing;
attribute vec2 aBird; // x = sudut kepak (rad), y = lipat (0 terbuka .. 1 terlipat)
vec3 birdWing(vec3 p, float ang) {
    float s = sign(aWing), ax = abs(aWing);
    float fold = aBird.y;
    float d = ax - 0.026;
    // terlipat: pangkal pindah ke sisi badan, bentang memendek & mengarah ke belakang, tali busur ditegakkan
    // sehingga sayap menempel di sisi badan (bukan garis tipis yang menjulur melewati ekor)
    float rootX = mix(0.026, 0.037, fold) * s;
    float lx = (p.x - 0.026 * s) * mix(1.0, 0.13, fold);
    float zc = p.z;
    p.z -= fold * d * 0.3;
    p.y += fold * (0.004 + (zc + 0.015) * 0.3 + d * 0.02);
    // bulu ujung tertekuk lebih jauh dari pangkal
    float a = ang * s * (1.0 + 0.55 * smoothstep(0.09, 0.2, ax));
    float c = cos(a), sn = sin(a), py = p.y - 0.022;
    p.x = rootX + lx * c - py * sn;
    p.y = 0.022 + lx * sn + py * c;
    return p;
}`)
                .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
if (aWing != 0.0) {
    float s0 = sign(aWing);
    float a0 = aBird.x * s0 * (1.0 + 0.55 * smoothstep(0.09, 0.2, abs(aWing)));
    float c0 = cos(a0), n0 = sin(a0);
    objectNormal = vec3(objectNormal.x * c0 - objectNormal.y * n0, objectNormal.x * n0 + objectNormal.y * c0, objectNormal.z);
    // sayap terlipat menghadap ke samping
    objectNormal = normalize(mix(objectNormal, vec3(s0, 0.25, 0.0), aBird.y));
}`)
                .replace('#include <begin_vertex>', `#include <begin_vertex>
if (aWing != 0.0) transformed = birdWing(transformed, aBird.x);`);
        };
        mat.customProgramCacheKey = () => 'pandoraBird';
        return mat;
    }

    // Variasi warna: pipit coklat, jalak gelap, kutilang zaitun, gelatik kelabu
    const TINTS = [[1, 1, 1], [0.42, 0.4, 0.44], [0.85, 0.95, 0.66], [0.82, 0.82, 0.88], [1.08, 0.92, 0.78]];

    const BIRD_FOOT_Y = 0.066; // jarak pusat badan ke telapak cakar (meter lokal)
    const MESH_CAP = MAX_BIRDS + 24;
    let mesh = null, birdAttr = null;
    function ensureMesh() {
        if (mesh) return mesh;
        const geo = buildBirdGeometry();
        birdAttr = new THREE.InstancedBufferAttribute(new Float32Array(MESH_CAP * 2), 2);
        birdAttr.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('aBird', birdAttr);
        mesh = new THREE.InstancedMesh(geo, birdMaterial(), MESH_CAP);
        mesh.name = 'Birds';
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MESH_CAP * 3), 3);
        mesh.raycast = () => {};
        group.add(mesh);
        return mesh;
    }

    // =========================================================
    // 2. POHON (semua jenis)
    // =========================================================
    let trees = [];
    const _tpOut = [];
    const _box = new THREE.Box3();
    function collectTrees() {
        const out = [];
        const TP = window.TerraPaint;
        if (TP && TP.ready && TP.treeSpots) for (const s of TP.treeSpots(_tpOut)) out.push(Object.assign({}, s));
        if (Array.isArray(window.treesList)) {
            for (const t of window.treesList) {
                if (!t || !t.parent || t.visible === false) continue;
                const ud = t.userData || (t.userData = {});
                const key = t.position.x + ',' + t.position.z + ',' + t.scale.y;
                if (!ud._birdBox || ud._birdKey !== key) {
                    _box.setFromObject(t);
                    ud._birdBox = { h: _box.max.y - t.position.y, r: Math.max(_box.max.x - t.position.x, t.position.x - _box.min.x, _box.max.z - t.position.z, t.position.z - _box.min.z) };
                    ud._birdKey = key;
                }
                const b = ud._birdBox;
                if (b.h > 1 && b.h < 80) out.push({ x: t.position.x, z: t.position.z, y: t.position.y, h: b.h, r: Math.min(b.r, b.h * 0.6), kind: ud.typeCode || 'tree' });
            }
        }
        return out;
    }

    // Semak (Terra Paint: semak, pakis, daun lebar, ilalang; dan kuas Semak lama)
    let bushes = [];
    function collectBushes(f) {
        const TP = window.TerraPaint;
        const out = (TP && TP.ready && TP.bushSpots) ? TP.bushSpots(f.x, f.z, NEAR_R, [], 60) : [];
        if (Array.isArray(window.bushesList)) {
            for (const m of window.bushesList) {
                const u = m && m.userData;
                if (!u || typeof u.posX !== 'number' || Math.hypot(u.posX - f.x, u.posZ - f.z) > NEAR_R) continue;
                const rad = u.radius || 1.5;
                if (TP && TP.dryAt && !TP.dryAt(u.posX, u.posZ, rad * 0.5)) continue;   // semak di dalam air
                if (wetAt(u.posX, u.posZ)) continue;
                out.push({ x: u.posX, z: u.posZ, y: u.posY || 0, h: rad * (u.hy || 0.72) * 1.6, r: rad, kind: 'bush' });
            }
        }
        out.forEach(s => { s.bush = true; });
        return out;
    }
    const groundAt = (x, z) => typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(x, z) : 0;
    const wetAt = (x, z) => !!(window.PandoraWaterPlants && PandoraWaterPlants.waterAt(x, z));

    // semak: hinggap di puncak semak, atau mematuk-matuk di tanah tepat di sampingnya
    function perchOnBush(bush) {
        const a = Math.random() * Math.PI * 2;
        if (Math.random() < 0.55) {
            const d = bush.r * rnd(1.1, 1.9) + 0.25, x = bush.x + Math.cos(a) * d, z = bush.z + Math.sin(a) * d;
            if (!wetAt(x, z)) { const p = new THREE.Vector3(x, groundAt(x, z) + 0.02, z); p.ground = true; return p; }
        }
        const d = bush.r * rnd(0, 0.45);
        return new THREE.Vector3(bush.x + Math.cos(a) * d, bush.y + Math.max(0.3, bush.h * rnd(0.85, 1)), bush.z + Math.sin(a) * d);
    }

    // titik hinggap: tepi luar tajuk bagian atas (tampak dari luar, tidak tenggelam di dalam daun)
    function perchOn(tree) {
        if (tree.bush) return perchOnBush(tree);
        const a = Math.random() * Math.PI * 2;
        const thin = tree.kind === 'deadtree' || tree.kind === 'bamboo' || tree.kind === 'pine';
        const hf = thin ? rnd(0.6, 0.92) : rnd(0.66, 0.9);
        const rf = thin ? rnd(0.2, 0.5) : rnd(0.5, 0.78) * (1.15 - hf * 0.5);
        return new THREE.Vector3(tree.x + Math.cos(a) * tree.r * rf, tree.y + tree.h * hf, tree.z + Math.sin(a) * tree.r * rf);
    }

    function nearestTree(x, z) {
        let best = null, bd = 1e9;
        for (const t of trees) { const d = Math.hypot(t.x - x, t.z - z); if (d < bd) { bd = d; best = t; } }
        return best ? { tree: best, d: bd } : null;
    }

    // =========================================================
    // 3. PERILAKU
    // =========================================================
    const birds = [];
    function focusPoint() {
        const w = window.wolfCharacter;
        if (typeof isPlayMode !== 'undefined' && isPlayMode && w && w.root) return w.root.position;
        return (typeof camera !== 'undefined') ? camera.position : new THREE.Vector3();
    }

    function spawnBird(near) {
        if (!near.length) return null;
        const tree = near[Math.floor(Math.random() * near.length)];
        const p = perchOn(tree);
        const b = {
            pos: p, yaw: Math.random() * Math.PI * 2, pitch: 0, roll: 0,
            st: 'perch', tree, timer: rnd(1, 10), tint: TINTS[Math.floor(Math.random() * TINTS.length)],
            flap: 0, fold: 1, phase: Math.random() * 10, burst: 0, hop: 0, hopYaw: 0, flick: 0,
            scale: rnd(0.9, 1.15), path: null, fade: 0
        };
        birds.push(b);
        return b;
    }

    function pickTarget(b, near, far) {
        const cand = [];
        const lim = far ? FLY_MAX * 1.4 : FLY_MAX;
        for (const t of near) {
            if (t === b.tree) continue;
            const d = Math.hypot(t.x - b.pos.x, t.z - b.pos.z);
            if (d < 3 || d > lim) continue;
            cand.push({ t, w: far ? d : 1 / (1 + d * 0.06) });
        }
        if (!cand.length) return b.tree; // satu-satunya pohon: putar lalu kembali ke cabang lain
        const sum = cand.reduce((s, c) => s + c.w, 0);
        let r = Math.random() * sum;
        for (const c of cand) { r -= c.w; if (r <= 0) return c.t; }
        return cand[cand.length - 1].t;
    }

    function takeOff(b, target, scared) {
        const p0 = b.pos.clone(), p3 = perchOn(target);
        const dx = p3.x - p0.x, dz = p3.z - p0.z, dist = Math.hypot(dx, dz);
        let p1, p2;
        if (dist < 2) {
            // pohon yang sama: memutar lebar di sekitar tajuk
            const a = Math.random() * Math.PI * 2, R = Math.max(4, target.r * 1.6);
            p1 = new THREE.Vector3(target.x + Math.cos(a) * R, p0.y + rnd(2, 4), target.z + Math.sin(a) * R);
            p2 = new THREE.Vector3(target.x + Math.cos(a + 2.2) * R, p3.y + rnd(1.5, 3), target.z + Math.sin(a + 2.2) * R);
        } else {
            const ux = dx / dist, uz = dz / dist, side = rnd(-0.25, 0.25) * dist;
            const lift = clamp(dist * 0.12, 1.2, 6) + (scared ? 1.5 : 0);
            p1 = new THREE.Vector3(p0.x + ux * dist * 0.3 - uz * side, Math.max(p0.y, p3.y) + lift, p0.z + uz * dist * 0.3 + ux * side);
            p2 = new THREE.Vector3(p3.x - ux * dist * 0.28 - uz * side * 0.5, p3.y + lift * 0.7, p3.z - uz * dist * 0.28 + ux * side * 0.5);
        }
        const approxLen = p0.distanceTo(p1) + p1.distanceTo(p2) + p2.distanceTo(p3);
        const speed = scared ? rnd(9, 12) : rnd(6.5, 9);
        b.path = { p0, p1, p2, p3, dur: Math.max(1.3, approxLen / speed), t: 0 };
        b.tree = target;
        b.low = !!target.bush;
        b.ground = !!p3.ground;
        b.st = 'fly';
        b.burst = 0;
        chirp(b.pos, scared ? 3 : 1);
        // kepak sayap: selalu saat kabur, sesekali saat pindah pohon biasa (tidak riuh)
        if (window.PandoraSFX && (scared || Math.random() < 0.3)) PandoraSFX.play('bird_flap', { pos: b.pos, vol: scared ? 0.7 : 0.35, ref: 4, max: scared ? 25 : 16 });
    }

    const _v = new THREE.Vector3(), _d = new THREE.Vector3();
    function bez(P, u, out) {
        const a = 1 - u;
        return out.set(0, 0, 0)
            .addScaledVector(P.p0, a * a * a).addScaledVector(P.p1, 3 * a * a * u)
            .addScaledVector(P.p2, 3 * a * u * u).addScaledVector(P.p3, u * u * u);
    }
    const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
    function bezD(P, u, out) {
        const a = 1 - u;
        return out.set(0, 0, 0)
            .addScaledVector(_a.subVectors(P.p1, P.p0), 3 * a * a)
            .addScaledVector(_b.subVectors(P.p2, P.p1), 6 * a * u)
            .addScaledVector(_c.subVectors(P.p3, P.p2), 3 * u * u);
    }
    // percepatan saat lepas landas & pengereman saat mendarat
    const ease = (t) => { const s = t * t * (3 - 2 * t); return s * 0.45 + t * 0.55; };
    const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

    function threats() {
        const out = [];
        const play = typeof isPlayMode !== 'undefined' && isPlayMode;
        const w = window.wolfCharacter;
        if (play && w && w.root) out.push(w.root.position);
        if (window.PandoraRemotePlayers && PandoraRemotePlayers.active) for (const r of PandoraRemotePlayers.roots()) out.push(r.position);
        if (play && Array.isArray(window.spawnedFoxesList)) for (const f of window.spawnedFoxesList) if (f && f.root && f.root.parent) out.push(f.root.position);
        return out;
    }

    function stepBird(b, dt, t, near, danger) {
        if (b.st === 'perch') {
            b.timer -= dt;
            b.fold += (1 - b.fold) * Math.min(1, dt * 10);
            b.flap += (0.04 - b.flap) * Math.min(1, dt * 10);
            b.pitch += (0 - b.pitch) * Math.min(1, dt * 6);
            b.roll += (0 - b.roll) * Math.min(1, dt * 6);
            // melompat kecil & menoleh
            b.hop -= dt;
            if (b.hop < 0) { b.hop = rnd(0.6, 2.5); b.hopYaw = b.yaw + rnd(-1.4, 1.4); b.hopT = 0.16; }
            if (b.hopT > 0) { b.hopT -= dt; b.yaw += angDiff(b.yaw, b.hopYaw) * Math.min(1, dt * 18); }
            // sesekali merapikan sayap
            if (Math.random() < dt * 0.15) b.flick = 0.25;
            if (b.flick > 0) { b.flick -= dt; b.fold = 0.45; b.flap = 0.5 * Math.sin(t * 40); }
            if (b.low) {
                // mencari makan: mematuk (badan menunduk cepat) dan melompat pendek di tanah
                b.peck = (b.peck || 0) - dt;
                if (b.peck < 0) b.peck = rnd(0.35, 1.4);
                if (b.peck < 0.14) b.pitch = 0.75 * Math.sin((0.14 - b.peck) / 0.14 * Math.PI);
                if (b.ground && b.hopT > 0) {
                    const nx = b.pos.x + Math.sin(b.yaw) * dt * 0.7, nz = b.pos.z + Math.cos(b.yaw) * dt * 0.7;
                    if (!wetAt(nx, nz)) { b.pos.x = nx; b.pos.z = nz; b.pos.y = groundAt(nx, nz) + 0.02 + Math.sin(b.hopT / 0.16 * Math.PI) * 0.04; }
                }
            }
            // didekati: burung di semak/tanah langsung kabur ke pohon, kawan di dekatnya ikut terbang
            for (const p of danger) {
                const dh = Math.hypot(p.x - b.pos.x, p.z - b.pos.z);
                if (b.low ? dh < SCARE_LOW_R : (dh < SCARE_R && b.pos.y - p.y < 7)) {
                    const wasLow = b.low;
                    takeOff(b, pickTarget(b, near, true), true);
                    if (wasLow) for (const o of birds) if (o !== b && o.st === 'perch' && o.low && o.pos.distanceTo(b.pos) < 6) takeOff(o, pickTarget(o, near, true), true);
                    return;
                }
            }
            if (b.timer <= 0) {
                const goBush = !b.low && bushes.length && Math.random() < CFG.bushChance;
                let target = null;
                if (goBush) {
                    const cand = bushes.filter(s => { const d = Math.hypot(s.x - b.pos.x, s.z - b.pos.z); return d > 3 && d < 30; });
                    if (cand.length) target = cand[Math.floor(Math.random() * cand.length)];
                }
                takeOff(b, target || pickTarget(b, near, false), false);
                // burung lain di pohon yang sama kadang ikut terbang (kawanan kecil)
                for (const o of birds) if (o !== b && o.st === 'perch' && o.pos.distanceTo(b.pos) < 6 && Math.random() < 0.35) {
                    o.timer = rnd(0.1, 0.6); o.followTree = b.tree;
                }
            }
            if (b.followTree && b.timer < 0.05) { takeOff(b, b.followTree, false); b.followTree = null; }
            return;
        }
        // terbang
        const P = b.path;
        P.t += dt / P.dur;
        const done = P.t >= 1;
        const u = ease(Math.min(1, P.t));
        bez(P, u, b.pos);
        bezD(P, u, _d);
        const hl = Math.hypot(_d.x, _d.z);
        const targetYaw = Math.atan2(_d.x, _d.z);
        const dy = angDiff(b.yaw, targetYaw);
        b.yaw += dy * Math.min(1, dt * 8);
        b.roll += (clamp(-dy * 2.2, -0.9, 0.9) - b.roll) * Math.min(1, dt * 5);
        let pitchT = -Math.atan2(_d.y, Math.max(0.01, hl));
        // pola terbang burung kecil: rangkaian kepak cepat lalu meluncur dengan sayap dirapatkan
        const landing = !b.dive && P.t > 0.86, takeoff = P.t < 0.12;
        b.burst -= dt;
        if (b.burst < -0.24) b.burst = rnd(0.28, 0.5);
        // menukik: sayap dilipat meluncur turun, dikepak keras sesaat sebelum menyambar permukaan
        const flapping = b.dive ? (P.t < 0.1 || P.t > 0.82) : (landing || takeoff || b.burst > 0);
        if (b.dive && !flapping) {
            b.flap += (-0.2 - b.flap) * Math.min(1, dt * 16);
            b.fold += (0.85 - b.fold) * Math.min(1, dt * 10);
        } else if (flapping) {
            b.phase += dt * (landing || b.dive ? 17 : 14);
            b.flap = Math.sin(b.phase * Math.PI * 2) * (landing ? 1.15 : 0.95) + 0.15;
            b.fold += (0 - b.fold) * Math.min(1, dt * 20);
        } else {
            b.flap += (-0.12 - b.flap) * Math.min(1, dt * 16);
            b.fold += (0.55 - b.fold) * Math.min(1, dt * 12);
        }
        // turun sedikit saat meluncur, naik lagi saat mengepak (lintasan bergelombang), hilang menjelang hinggap
        b.dip = (b.dip || 0) + ((flapping ? 0.06 : -0.3) - (b.dip || 0)) * Math.min(1, dt * 3);
        if (!b.dive) b.pos.y += b.dip * (1 - smoothstep01((P.t - 0.75) / 0.2)) * smoothstep01(P.t / 0.15);
        if (landing) pitchT -= 0.55 * smoothstep01((P.t - 0.86) / 0.14); // mengerem: badan tegak
        b.pitch += (clamp(pitchT, -0.7, 0.9) - b.pitch) * Math.min(1, dt * 6);
        if (done && b.dive) { diveTouch(b, near); return; }
        if (done && b.leaving) { b.gone = true; return; }
        if (done) {
            b.pos.copy(P.p3);
            b.st = 'perch';
            b.timer = b.low ? rnd(3, 9) : rnd(4, 14);
            b.path = null;
            b.roll = 0;
            b.dip = 0;
            if (Math.random() < 0.4) chirp(b.pos, 1);
        }
    }
    const smoothstep01 = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

    // =========================================================
    // 3b. MENUKIK KE SUNGAI
    // Sesekali seekor burung turun menyambar permukaan air lalu naik lagi; ikan di sekitarnya berpencar.
    // Multiplayer: host (atau pemain tunggal) memilih tempat & waktunya lalu menyiarkan 'bdive'; semua layar
    // memutar tukikan yang sama dengan lama yang sama, ikan kabur di host dan ikut tersiar ke semua.
    // =========================================================
    const waterY = (x, z) => {
        const w = window.PandoraWaterPlants ? PandoraWaterPlants.waterAt(x, z) : null;
        if (w) return w.y;
        const TP = window.TerraPaint;
        const l = TP && TP.waterLevelAt ? TP.waterLevelAt(x, z) : NaN;
        return l === l ? l : NaN;
    };

    function dive(x, z, dur) {
        const wy = waterY(x, z);
        if (!(wy === wy)) return null;
        dur = dur || DIVE_T;
        const tgt = new THREE.Vector3(x, wy + 0.2, z);
        // burung terdekat yang sedang tidak sibuk; terlalu jauh untuk sampai tepat waktu: datang burung pendatang
        let best = null, bd = 1e9;
        for (const b of birds) {
            if (b.dive || b.leaving || (b.st === 'perch' && b.low)) continue;
            const d = b.pos.distanceTo(tgt);
            if (d < bd) { bd = d; best = b; }
        }
        let b = best && bd / dur < 20 && bd > 6 ? best : null;
        if (!b) {
            const a = Math.random() * Math.PI * 2, R = rnd(26, 34);
            b = {
                pos: new THREE.Vector3(x + Math.cos(a) * R, wy + rnd(13, 18), z + Math.sin(a) * R), yaw: 0, pitch: 0, roll: 0,
                st: 'fly', tree: null, timer: 0, tint: TINTS[Math.floor(Math.random() * TINTS.length)],
                flap: 0, fold: 0, phase: Math.random() * 10, burst: 0, hop: 0, hopYaw: 0, flick: 0,
                scale: rnd(1, 1.15), path: null, fade: 0, visitor: true
            };
            birds.push(b);
        }
        const p0 = b.pos.clone();
        const dx = tgt.x - p0.x, dz = tgt.z - p0.z, dist = Math.max(0.5, Math.hypot(dx, dz));
        const ux = dx / dist, uz = dz / dist;
        // naik sedikit, menukik curam, lalu mendatar rendah tepat di atas air sebelum menyambar
        const p1 = new THREE.Vector3(p0.x + ux * dist * 0.3, Math.max(p0.y + 1.2, wy + 7), p0.z + uz * dist * 0.3);
        const run = Math.min(5, dist * 0.3);
        const p2 = new THREE.Vector3(tgt.x - ux * run, wy + 0.9, tgt.z - uz * run);
        b.path = { p0, p1, p2, p3: tgt, dur, t: 0 };
        b.st = 'fly';
        b.dive = { x, z, wy, ux, uz };
        b.low = false; b.ground = false;
        b.followTree = null;
        chirp(b.pos, 2);
        return b;
    }

    function diveTouch(b, nearT) {
        const D = b.dive;
        b.dive = null;
        b.pos.copy(b.path.p3);
        const TP = window.TerraPaint;
        if (TP) {
            if (TP.waterRing) { TP.waterRing(D.x, D.z, 0.55); TP.waterRing(D.x + D.ux * 0.6, D.z + D.uz * 0.6, 0.35, 0.12); }
            if (TP.waterSpray) TP.waterSpray(D.x, D.wy, D.z, 12, 0.5, D.ux * 0.8, D.uz * 0.8);
            if (TP.waterNoise) TP.waterNoise(D.x, D.z, 2.4); // ikan ber-otak lokal di layar ini kabur
        }
        if (window.PandoraFishing && PandoraFishing.birdStartle) PandoraFishing.birdStartle(D.x, D.z, DIVE_SCARE_R);
        if (!(window.PandoraSFX && PandoraSFX.play('water_splash_small', { pos: b.pos, vol: 0.8, ref: 5, max: 40 })) && window.PandoraFishing && typeof camera !== 'undefined') {
            const d = camera.position.distanceTo(b.pos);
            if (d < 30) PandoraFishing.sound('plop', 0.9 * (1 - d / 30), { id: 'none' });
        }
        chirp(b.pos, 3);
        // naik lagi: ke pohon terdekat bila ada, burung pendatang terbang pergi menjauh
        if (!b.visitor && nearT.length) { takeOff(b, pickTarget(b, nearT, false), true); return; }
        const p0 = b.pos.clone();
        const p3 = new THREE.Vector3(p0.x + D.ux * 45 + rnd(-8, 8), D.wy + rnd(20, 28), p0.z + D.uz * 45 + rnd(-8, 8));
        const p1 = new THREE.Vector3(p0.x + D.ux * 7, D.wy + 1.5, p0.z + D.uz * 7);
        const p2 = new THREE.Vector3(p0.x + D.ux * 25, D.wy + 14, p0.z + D.uz * 25);
        b.path = { p0, p1, p2, p3, dur: rnd(4.5, 5.5), t: 0 };
        b.st = 'fly';
        b.leaving = true;
    }

    // host / pemain tunggal: pilih ikan di dekat salah satu pemain sebagai sasaran tukikan
    function players() {
        const out = [];
        const w = window.wolfCharacter;
        if (w && w.root) out.push(w.root.position);
        if (window.PandoraRemotePlayers && PandoraRemotePlayers.active) for (const r of PandoraRemotePlayers.roots()) out.push(r.position);
        return out;
    }
    function pickDiveSpot() {
        const TP = window.TerraPaint;
        if (!TP || !Array.isArray(TP.fish) || !TP.fish.length) return null;
        const ps = players();
        if (!ps.length) return null;
        const cand = [];
        for (const f of TP.fish) {
            if (!(f.y === f.y)) continue;
            for (const p of ps) if (Math.hypot(f.x - p.x, f.z - p.z) < 26) { cand.push(f); break; }
        }
        // sesekali tepat di dekat pelampung pemain sendiri (ikan yang sedang mengincar umpan ikut kabur)
        const F = window.PandoraFishing;
        if (F && F.onWater && F.state === 'wait' && Math.random() < 0.35) {
            const a = Math.random() * Math.PI * 2, r = rnd(1.5, 4);
            const x = F.bob.x + Math.cos(a) * r, z = F.bob.z + Math.sin(a) * r;
            if (waterY(x, z) === waterY(x, z)) return { x, z };
        }
        if (!cand.length) return null;
        const f = cand[Math.floor(Math.random() * cand.length)];
        const x = f.x + rnd(-1.2, 1.2), z = f.z + rnd(-1.2, 1.2);
        return waterY(x, z) === waterY(x, z) ? { x, z } : null;
    }

    let diveT = rnd(10, 22);
    function updateDiveSchedule(dt) {
        const play = typeof isPlayMode !== 'undefined' && isPlayMode;
        const FN = window.PandoraFishNet;
        if (!play || (FN && FN.isClient && FN.isClient())) return; // klien menunggu siaran host
        diveT -= dt;
        if (diveT > 0) return;
        const spot = pickDiveSpot();
        if (!spot) { diveT = 5; return; }
        diveT = rnd(CFG.diveMin, CFG.diveMax);
        if (!dive(spot.x, spot.z, DIVE_T)) return;
        const net = window.PandoraNet;
        if (FN && FN.isHost && FN.isHost() && net && net.sendEvent) {
            net.sendEvent('bdive', { x: Math.round(spot.x * 100), z: Math.round(spot.z * 100), t: Math.round(DIVE_T * 100), st: window.currentStageId || null });
        }
    }

    // klien: tukikan dari host
    function onNetDive(msg) {
        if (!msg || (msg.st || null) !== (window.currentStageId || null)) return;
        dive(msg.x / 100, msg.z / 100, (msg.t || DIVE_T * 100) / 100);
    }

    // =========================================================
    // 4. KICAU (Web Audio, sangat pelan, hanya bila audio game sudah aktif)
    // =========================================================
    let chirpAt = 0;
    function chirp(p, notes) {
        // kicau rekaman (assets/sfx) bila ada; sintesis di bawah hanya cadangan
        const S = window.PandoraSFX;
        if (S && S.has('bird_chirp')) {
            if (typeof camera === 'undefined' || camera.position.distanceTo(p) > 40) return;
            S.play(notes >= 3 ? (S.has('bird_alarm') ? 'bird_alarm' : 'bird_chirp') : 'bird_chirp', { pos: p, vol: 0.5, ref: 6, max: 40, rand: 0.1 });
            return;
        }
        const fx = typeof foxSoundFX !== 'undefined' ? foxSoundFX : window.foxSoundFX;
        if (!fx || fx.muted || !fx.ctx || fx.ctx.state !== 'running' || typeof camera === 'undefined') return;
        const d = camera.position.distanceTo(p);
        if (d > 30) return;
        const ctx = fx.ctx, now = ctx.currentTime;
        if (now - chirpAt < 0.15) return;
        chirpAt = now;
        const vol = 0.035 * (1 - d / 30);
        const base = rnd(3200, 5200);
        const n = notes + Math.floor(Math.random() * 2);
        for (let i = 0; i < n; i++) {
            const t0 = now + i * rnd(0.07, 0.12), len = rnd(0.04, 0.09);
            const o = ctx.createOscillator(), g = ctx.createGain();
            o.type = 'sine';
            o.frequency.setValueAtTime(base * rnd(0.9, 1.15), t0);
            o.frequency.exponentialRampToValueAtTime(base * rnd(0.6, 1.5), t0 + len);
            g.gain.setValueAtTime(0.0001, t0);
            g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
            o.connect(g); g.connect(ctx.destination);
            o.start(t0); o.stop(t0 + len + 0.02);
        }
    }

    // =========================================================
    // 4B. BURUNG MENCLOK DI UJUNG JORAN / KEPALA PEMAIN
    //     Saat pemain diam & tidak menggerakkan joran kiri/kanan selama >= 10 detik,
    //     seekor burung pengicau terbang mendekat dan mendarat presisi di ujung joran
    //     (atau sesekali di puncak topi/kepala pemain). Terbang pergi otomatis saat bergerak.
    // =========================================================
    const PERCH_IDLE_SEC = 10.0;
    const _pv1 = new THREE.Vector3(), _pv2 = new THREE.Vector3(), _pv3 = new THREE.Vector3(), _pv4 = new THREE.Vector3();
    const perchState = {
        calmT: 0,
        lastSteer: 0,
        lastYaw: 0,
        bird: null, // { mode: 'approach'|'perched'|'leave', spot: 'rod'|'head', pos, from, to, t, dur, yaw, targetYaw, lookT, stayT, chirpT, pitch, roll, flap, fold, scale, tint, tintIdx, phase }
        slotIndex: -1
    };
    const remotePerches = new Map(); // playerId -> bird state untuk pemain online lain

    // Ukur titik puncak kepala / topi dalam RUANG LOKAL tulang Head (sekali per model karakter)
    // sehingga saat kepala menoleh, menunduk, atau miring, posisi X/Y/Z burung ikut bergerak presisi mengikuti topi.
    const _headInv = new THREE.Matrix4();
    function getHeadTopLocal(w, head) {
        if (!w || !w.modelMesh || !head) return new THREE.Vector3(0, 0.21, 0);
        if (w._birdHeadLocalAnchor) return w._birdHeadLocalAnchor;
        w.root.updateMatrixWorld(true);
        const hp = head.getWorldPosition(_pv1);
        let bestY = -Infinity;
        let bestX = hp.x, bestZ = hp.z;
        w.modelMesh.traverse((o) => {
            if (!o.isSkinnedMesh || !o.geometry || !o.geometry.attributes.position) return;
            const pos = o.geometry.attributes.position;
            const step = Math.max(1, Math.floor(pos.count / 1200));
            for (let i = 0; i < pos.count; i += step) {
                _pv2.fromBufferAttribute(pos, i);
                o.boneTransform(i, _pv2);
                _pv2.applyMatrix4(o.matrixWorld);
                if (_pv2.y > hp.y && Math.hypot(_pv2.x - hp.x, _pv2.z - hp.z) < 0.24) {
                    if (_pv2.y > bestY) {
                        bestY = _pv2.y;
                        bestX = _pv2.x;
                        bestZ = _pv2.z;
                    }
                }
            }
        });
        const worldCrown = (bestY > hp.y + 0.06 && bestY < hp.y + 0.55)
            ? _pv4.set(bestX, bestY - 0.005, bestZ)
            : _pv4.set(hp.x, hp.y + 0.21, hp.z);
        _headInv.copy(head.matrixWorld).invert();
        w._birdHeadLocalAnchor = worldCrown.clone().applyMatrix4(_headInv);
        return w._birdHeadLocalAnchor;
    }

    // Hitung titik pijakan dunia yang presisi (ujung joran atau titik terkunci di tulang Head) untuk pemain mana saja (lokal / online)
    function computePerchPointFor(w, rod, spot, out) {
        if (!w || !w.root || !w.root.visible) return false;
        if (spot === 'rod') {
            if (!rod || !rod.tip || !rod.group || !rod.group.visible) return false;
            rod.group.updateMatrixWorld(true);
            rod.tip.getWorldPosition(_pv1);
            // Geser sedikit (14%) ke arah kolong terakhir agar cakar bertumpu tepat pada batang ujung joran
            const guides = rod.guides;
            const lastG = guides && guides.length ? guides[guides.length - 1] : null;
            if (lastG) {
                lastG.getWorldPosition(_pv2);
                out.copy(_pv1).lerp(_pv2, 0.14);
            } else {
                out.copy(_pv1);
            }
            out.y += 0.004; // jari-jari batang ujung joran
            return true;
        }
        // Puncak kepala / topi: transformasi titik anchor lokal tulang Head ke dunia tiap frame (ikut rotasi & gerak kepala X/Y/Z)
        const H = window.PandoraHitboxSystem;
        const head = H && H.resolveBone ? H.resolveBone(w, 'Head') : null;
        if (!head) return false;
        w.root.updateMatrixWorld(true);
        out.copy(getHeadTopLocal(w, head)).applyMatrix4(head.matrixWorld);
        return true;
    }

    function computePlayerPerchPoint(spot, out) {
        const w = typeof wolfCharacter !== 'undefined' ? wolfCharacter : window.wolfCharacter;
        const F = window.PandoraFishing;
        const rod = (F && F.equipped) ? F.rod : null;
        return computePerchPointFor(w, rod, spot, out);
    }

    function isPlayerCalmForPerch(dt) {
        if (typeof isPlayMode === 'undefined' || !isPlayMode) return false;
        const w = typeof wolfCharacter !== 'undefined' ? wolfCharacter : window.wolfCharacter;
        if (!w || !w.root || !w.root.visible || w.isDead || w.isJumping || w.isKicking || w.isPunching || w.isBlocking || w.isTakingHit) return false;
        if (typeof isFoxSwimmingDeep !== 'undefined' && isFoxSwimmingDeep) return false;
        if (window.isFoxShoulderInWater) return false;
        if (window.PandoraDodge && PandoraDodge.isBusy(w)) return false;
        if (window.PandoraBackflip && PandoraBackflip.active) return false;
        if (Math.abs(w.currentSpeed || 0) > 0.08) return false;

        const yaw = w.root.rotation.y || 0;
        let yawDiff = (yaw - perchState.lastYaw) % (Math.PI * 2);
        if (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        if (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        perchState.lastYaw = yaw;
        if (Math.abs(yawDiff) > 0.025) return false;

        const F = window.PandoraFishing;
        if (F && F.equipped) {
            const calmState = F.state === 'held' || F.state === 'wait' || F.state === 'settle';
            if (!calmState || F.circleHeld || F.biteWindow > 0) return false;
            const curSteer = F.steerVis || 0;
            const steerDelta = Math.abs(curSteer - perchState.lastSteer);
            perchState.lastSteer = curSteer;
            if (Math.abs(F.steer || 0) > 0.03 || steerDelta > 0.015) return false;
        }
        return true;
    }

    function spawnPlayerPerchBird() {
        const w = typeof wolfCharacter !== 'undefined' ? wolfCharacter : window.wolfCharacter;
        if (!w || !w.root) return;
        const F = window.PandoraFishing;
        const hasRod = !!(F && F.equipped && F.rod && F.rod.tip && F.rod.group && F.rod.group.visible);
        // Saat bawa pancing: 72% menclok di ujung joran, 28% di area kepala/topi; tangan kosong: di kepala
        const spot = hasRod ? (Math.random() < 0.72 ? 'rod' : 'head') : 'head';
        const target = new THREE.Vector3();
        if (!computePlayerPerchPoint(spot, target)) return;

        const ang = (w.root.rotation.y || 0) + rnd(-1.1, 1.1) + (Math.random() < 0.5 ? 0.7 : -0.7);
        const dist = rnd(8.5, 12.5);
        const from = new THREE.Vector3(
            target.x + Math.sin(ang) * dist,
            target.y + rnd(3.2, 5.2),
            target.z + Math.cos(ang) * dist
        );
        const scale = rnd(0.86, 0.96);
        const tintIdx = Math.random() < 0.65 ? 0 : (Math.random() < 0.5 ? 2 : 4);
        const tint = TINTS[tintIdx];
        perchState.bird = {
            mode: 'approach',
            spot,
            pos: from.clone(),
            from,
            to: target.clone(),
            t: 0,
            dur: rnd(1.55, 2.05),
            yaw: Math.atan2(target.x - from.x, target.z - from.z),
            targetYaw: (w.root.rotation.y || 0) + rnd(-0.6, 0.6),
            lookT: rnd(1.6, 3.2),
            stayT: rnd(18, 28),
            chirpT: rnd(4.5, 8.5),
            pitch: 0,
            roll: 0,
            flap: 0,
            fold: 0,
            scale,
            tint,
            tintIdx,
            phase: Math.random() * 6.28
        };
    }

    function startlePerchBird() {
        const pb = perchState.bird;
        if (!pb || pb.mode === 'leave') return;
        pb.mode = 'leave';
        pb.from = pb.pos.clone();
        const outAng = pb.yaw + rnd(-0.9, 0.9);
        pb.to = new THREE.Vector3(
            pb.pos.x + Math.sin(outAng) * rnd(12, 17),
            pb.pos.y + rnd(5.5, 8.5),
            pb.pos.z + Math.cos(outAng) * rnd(12, 17)
        );
        pb.t = 0;
        pb.dur = rnd(1.6, 2.2);
        chirp(pb.pos, 2);
    }

    // Snapshot ringkas burung menclok pemain lokal untuk dikirim via state multiplayer (bp)
    function perchSnapshot() {
        const pb = perchState.bird;
        if (!pb) return null;
        const m = pb.mode === 'approach' ? 0 : (pb.mode === 'perched' ? 1 : 2);
        const out = {
            m,
            s: pb.spot === 'rod' ? 1 : 0,
            t: pb.tintIdx != null ? pb.tintIdx : 0,
            sc: Math.round((pb.scale || 0.9) * 100),
            y: Math.round((pb.yaw || 0) * 100)
        };
        if (m === 0 && pb.from) {
            out.fx = Math.round(pb.from.x * 100);
            out.fy = Math.round(pb.from.y * 100);
            out.fz = Math.round(pb.from.z * 100);
            out.du = Math.round((pb.dur || 1.8) * 100);
        } else if (m === 2 && pb.to) {
            out.tx = Math.round(pb.to.x * 100);
            out.ty = Math.round(pb.to.y * 100);
            out.tz = Math.round(pb.to.z * 100);
            out.du = Math.round((pb.dur || 1.8) * 100);
        }
        return out;
    }

    function startRemoteLeave(rb, bp) {
        if (!rb || rb.mode === 'leave') return;
        rb.mode = 'leave';
        rb.from = rb.pos.clone();
        if (bp && typeof bp.tx === 'number' && typeof bp.ty === 'number' && typeof bp.tz === 'number') {
            rb.to = new THREE.Vector3(bp.tx / 100, bp.ty / 100, bp.tz / 100);
        } else {
            const outAng = (rb.yaw || 0) + rnd(-0.8, 0.8);
            rb.to = new THREE.Vector3(
                rb.pos.x + Math.sin(outAng) * 14,
                rb.pos.y + 6.8,
                rb.pos.z + Math.cos(outAng) * 14
            );
        }
        rb.t = 0;
        rb.dur = (bp && bp.du) ? Math.max(0.6, bp.du / 100) : 1.8;
    }

    function updateRemotePerches(dt) {
        const RP = window.PandoraRemotePlayers;
        if (!RP || !RP.active || !RP.players || !RP.players.size) {
            remotePerches.clear();
            return;
        }
        const seen = new Set();
        RP.players.forEach((p, id) => {
            const inst = p && p.instance;
            const visible = !!(inst && inst.root && inst.root.visible && !p.dead);
            const bp = visible ? p.birdPerch : null;
            let rb = remotePerches.get(id);

            if (!visible) {
                if (rb) remotePerches.delete(id);
                return;
            }
            seen.add(id);
            const rod = (p.fishing && p.fishing.rod) ? p.fishing.rod : null;

            if (bp) {
                const spot = bp.s ? 'rod' : 'head';
                const scale = clamp((bp.sc || 90) / 100, 0.7, 1.2);
                const tint = TINTS[bp.t] || TINTS[0];
                const remoteYaw = (bp.y || 0) / 100;
                const footH = BIRD_FOOT_Y * scale;

                if (bp.m === 0) {
                    if (!rb || rb.mode === 'leave') {
                        const target = new THREE.Vector3();
                        if (!computePerchPointFor(inst, rod, spot, target) && !computePerchPointFor(inst, null, 'head', target)) return;
                        const from = (typeof bp.fx === 'number' && typeof bp.fy === 'number' && typeof bp.fz === 'number')
                            ? new THREE.Vector3(bp.fx / 100, bp.fy / 100, bp.fz / 100)
                            : new THREE.Vector3(target.x + 8, target.y + 4, target.z + 8);
                        rb = {
                            mode: 'approach', spot, pos: from.clone(), from, to: target.clone(),
                            t: 0, dur: Math.max(0.8, (bp.du || 180) / 100),
                            yaw: Math.atan2(target.x - from.x, target.z - from.z),
                            pitch: 0, roll: 0, flap: 0, fold: 0, scale, tint, phase: Math.random() * 6.28
                        };
                        remotePerches.set(id, rb);
                    } else {
                        rb.spot = spot; rb.scale = scale; rb.tint = tint;
                    }
                } else if (bp.m === 1) {
                    const target = new THREE.Vector3();
                    if (!computePerchPointFor(inst, rod, spot, target) && !computePerchPointFor(inst, null, 'head', target)) return;
                    if (!rb) {
                        rb = {
                            mode: 'perched', spot, pos: new THREE.Vector3(target.x, target.y + footH, target.z),
                            from: target.clone(), to: target.clone(), t: 1, dur: 1.8,
                            yaw: remoteYaw, pitch: 0, roll: 0, flap: 0, fold: 1, scale, tint, phase: Math.random() * 6.28
                        };
                        remotePerches.set(id, rb);
                    } else {
                        rb.mode = 'perched'; rb.spot = spot; rb.scale = scale; rb.tint = tint; rb.targetYaw = remoteYaw;
                    }
                } else if (bp.m === 2) {
                    if (rb && rb.mode !== 'leave') startRemoteLeave(rb, bp);
                }
            } else if (rb && rb.mode !== 'leave') {
                startRemoteLeave(rb, null);
            }

            if (!rb) return;
            const footH = BIRD_FOOT_Y * rb.scale;
            if (rb.mode === 'approach') {
                if (computePerchPointFor(inst, rod, rb.spot, _pv3) || computePerchPointFor(inst, null, 'head', _pv3)) {
                    rb.to.copy(_pv3);
                }
                rb.t = Math.min(1, rb.t + dt / rb.dur);
                const u = rb.t;
                const ease = 1 - Math.pow(1 - u, 2.3);
                const arc = Math.sin(u * Math.PI) * 1.15;
                rb.pos.lerpVectors(rb.from, rb.to, ease);
                rb.pos.y += arc + footH * ease;
                const dx = rb.to.x - rb.pos.x, dz = rb.to.z - rb.pos.z;
                if (dx * dx + dz * dz > 1e-4) rb.yaw = Math.atan2(dx, dz);
                const brake = clamp((u - 0.72) / 0.28, 0, 1);
                rb.flap = Math.sin(time * (12 + brake * 9) * 6.28 + rb.phase) * (0.95 - brake * 0.25);
                rb.fold = clamp((u - 0.86) / 0.14, 0, 1);
                rb.pitch = -0.18 * (1 - brake) + 0.24 * brake;
                rb.roll = Math.sin(u * Math.PI) * 0.14;
                if (u >= 1) {
                    rb.mode = 'perched'; rb.fold = 1; rb.flap = 0; rb.pitch = 0; rb.roll = 0;
                    rb.pos.set(rb.to.x, rb.to.y + footH, rb.to.z);
                }
            } else if (rb.mode === 'perched') {
                if (computePerchPointFor(inst, rod, rb.spot, _pv3) || computePerchPointFor(inst, null, 'head', _pv3)) {
                    rb.pos.set(_pv3.x, _pv3.y + footH, _pv3.z);
                }
                rb.fold = 1;
                rb.flap = 0;
                const ty = (bp && typeof bp.y === 'number') ? bp.y / 100 : (rb.targetYaw != null ? rb.targetYaw : rb.yaw);
                let dy = (ty - rb.yaw) % (Math.PI * 2);
                if (dy > Math.PI) dy -= Math.PI * 2;
                if (dy < -Math.PI) dy += Math.PI * 2;
                rb.yaw += dy * Math.min(1, dt * 8);
                rb.pitch = Math.sin(time * 2.1 + rb.phase) * 0.05;
                rb.roll = Math.sin(time * 1.3 + rb.phase) * 0.04;
            } else if (rb.mode === 'leave') {
                rb.t += dt / rb.dur;
                const u = clamp(rb.t, 0, 1);
                const ease = u * u * (3 - 2 * u);
                rb.pos.lerpVectors(rb.from, rb.to, ease);
                rb.pos.y += Math.sin(u * Math.PI) * 0.85;
                const dx = rb.to.x - rb.from.x, dz = rb.to.z - rb.from.z;
                if (dx * dx + dz * dz > 1e-4) rb.yaw = Math.atan2(dx, dz);
                rb.fold = Math.max(0, 1 - u * 6);
                rb.flap = Math.sin(time * 16 * 6.28 + rb.phase) * 1.05;
                rb.pitch = -0.32;
                rb.roll = 0;
                if (u >= 1) remotePerches.delete(id);
            }
        });
        for (const id of Array.from(remotePerches.keys())) {
            if (!seen.has(id)) remotePerches.delete(id);
        }
    }

    // Dipanggil tepat setelah PandoraFishing.update() di render-loop.js agar cakar burung 0-frame lag di ujung joran / kepala
    function syncPerch(delta) {
        const dt = Math.min(Math.max(delta || 0.016, 0), 0.05);
        const calm = isPlayerCalmForPerch(dt);
        if (calm) {
            perchState.calmT += dt;
            if (!perchState.bird && perchState.calmT >= PERCH_IDLE_SEC) {
                spawnPlayerPerchBird();
            }
        } else {
            perchState.calmT = 0;
            if (perchState.bird) startlePerchBird();
        }

        const pb = perchState.bird;
        if (pb) {
            const footH = BIRD_FOOT_Y * pb.scale;
            if (pb.mode === 'approach') {
                if (!computePlayerPerchPoint(pb.spot, _pv3)) {
                    startlePerchBird();
                } else {
                    pb.to.copy(_pv3);
                    pb.t += dt / pb.dur;
                    const u = clamp(pb.t, 0, 1);
                    // Easing mulus melambat saat mendarat
                    const ease = 1 - Math.pow(1 - u, 2.3);
                    const arc = Math.sin(u * Math.PI) * 1.15;
                    pb.pos.lerpVectors(pb.from, pb.to, ease);
                    pb.pos.y += arc + footH * ease;
                    const dx = pb.to.x - pb.pos.x, dz = pb.to.z - pb.pos.z;
                    if (dx * dx + dz * dz > 1e-4) pb.yaw = Math.atan2(dx, dz);
                    // Kepak cepat di awal & saat mengerem tepat sebelum mendarat
                    const brake = clamp((u - 0.72) / 0.28, 0, 1);
                    const flapHz = 12 + brake * 9;
                    pb.flap = Math.sin(time * flapHz * 6.28 + pb.phase) * (0.95 - brake * 0.25);
                    pb.fold = clamp((u - 0.86) / 0.14, 0, 1);
                    pb.pitch = -0.18 * (1 - brake) + 0.24 * brake;
                    pb.roll = Math.sin(u * Math.PI) * 0.14;
                    if (u >= 1) {
                        pb.mode = 'perched';
                        pb.fold = 1;
                        pb.flap = 0;
                        pb.pitch = 0;
                        pb.roll = 0;
                        pb.pos.set(pb.to.x, pb.to.y + footH, pb.to.z);
                        chirp(pb.pos, 2);
                    }
                }
            } else if (pb.mode === 'perched') {
                if (!computePlayerPerchPoint(pb.spot, _pv3)) {
                    startlePerchBird();
                } else {
                    // Pijakan cakar 100% presisi menempel di ujung joran / puncak topi tanpa melayang
                    pb.pos.set(_pv3.x, _pv3.y + footH, _pv3.z);
                    pb.fold = 1;
                    pb.flap = 0;
                    // Gerakan hidup halus: menoleh kanan-kiri & sedikit miring kepala tanpa mengangkat kaki
                    pb.lookT -= dt;
                    if (pb.lookT <= 0) {
                        pb.lookT = rnd(1.8, 3.8);
                        const w = typeof wolfCharacter !== 'undefined' ? wolfCharacter : window.wolfCharacter;
                        const baseYaw = w && w.root ? w.root.rotation.y : 0;
                        pb.targetYaw = baseYaw + rnd(-1.1, 1.1);
                    }
                    let dy = (pb.targetYaw - pb.yaw) % (Math.PI * 2);
                    if (dy > Math.PI) dy -= Math.PI * 2;
                    if (dy < -Math.PI) dy += Math.PI * 2;
                    pb.yaw += dy * Math.min(1, dt * 6);
                    pb.pitch = Math.sin(time * 2.1 + pb.phase) * 0.05;
                    pb.roll = Math.sin(time * 1.3 + pb.phase) * 0.04;
                    pb.chirpT -= dt;
                    if (pb.chirpT <= 0) {
                        pb.chirpT = rnd(5.5, 10.5);
                        chirp(pb.pos, 2);
                    }
                    pb.stayT -= dt;
                    if (pb.stayT <= 0) {
                        perchState.calmT = 0;
                        startlePerchBird();
                    }
                }
            } else if (pb.mode === 'leave') {
                pb.t += dt / pb.dur;
                const u = clamp(pb.t, 0, 1);
                const ease = u * u * (3 - 2 * u);
                pb.pos.lerpVectors(pb.from, pb.to, ease);
                pb.pos.y += Math.sin(u * Math.PI) * 0.85;
                const dx = pb.to.x - pb.from.x, dz = pb.to.z - pb.from.z;
                if (dx * dx + dz * dz > 1e-4) pb.yaw = Math.atan2(dx, dz);
                pb.fold = Math.max(0, 1 - u * 6);
                pb.flap = Math.sin(time * 16 * 6.28 + pb.phase) * 1.05;
                pb.pitch = -0.32;
                pb.roll = 0;
                if (u >= 1) {
                    perchState.bird = null;
                    perchState.slotIndex = -1;
                }
            }
        }

        updateRemotePerches(dt);

        // Tulis matriks semua burung menclok (lokal + pemain online) ke slot ekstra di InstancedMesh
        const extra = [];
        if (perchState.bird) extra.push(perchState.bird);
        remotePerches.forEach((rb) => extra.push(rb));
        if (!extra.length) {
            if (mesh && mesh.count > birds.length) mesh.count = birds.length;
            perchState.slotIndex = -1;
            return;
        }
        const m = ensureMesh();
        let idx = birds.length;
        for (let i = 0; i < extra.length && idx < MESH_CAP; i++, idx++) {
            const b = extra[i];
            _e.set(b.pitch, b.yaw, b.roll, 'YXZ');
            _q.setFromEuler(_e);
            _s.setScalar(b.scale);
            _m.compose(b.pos, _q, _s);
            m.setMatrixAt(idx, _m);
            m.instanceColor.setXYZ(idx, b.tint[0], b.tint[1], b.tint[2]);
            birdAttr.setXY(idx, b.flap, b.fold);
        }
        m.count = Math.min(MESH_CAP, idx);
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor.needsUpdate = true;
        birdAttr.needsUpdate = true;
        perchState.slotIndex = perchState.bird ? birds.length : -1;
    }

    // =========================================================
    // 5. UPDATE
    // =========================================================
    let refreshT = 0, idleChirpT = 4, time = 0;
    const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _s = new THREE.Vector3();
    let near = [];

    function update(delta) {
        const dt = Math.min(Math.max(delta || 0.016, 0), 0.05);
        time += dt;
        refreshT -= dt;
        const f = focusPoint();
        if (refreshT <= 0) {
            refreshT = 2;
            trees = collectTrees();
            near = trees.filter(t => Math.hypot(t.x - f.x, t.z - f.z) < NEAR_R);
            bushes = collectBushes(f);
            // burung di pohon yang sudah tidak ada: terbang ke pohon lain
            for (const b of birds) {
                if (b.st !== 'perch' || b.low) continue;
                const nt = nearestTree(b.pos.x, b.pos.z);
                if (!nt || nt.d > nt.tree.r + 1.5) { if (near.length) takeOff(b, pickTarget(b, near, false), false); else b.gone = true; }
            }
            const want = near.length ? Math.min(MAX_BIRDS, Math.max(2, Math.round(near.length * 0.8))) : 0;
            // terlalu jauh dari kamera: dipindah diam-diam (hanya saat hinggap)
            for (let i = birds.length - 1; i >= 0; i--) {
                const b = birds[i];
                const far = Math.hypot(b.pos.x - f.x, b.pos.z - f.z) > NEAR_R + 20;
                if (b.gone || (b.st === 'perch' && !b.dive && (far || birds.length > want))) birds.splice(i, 1);
            }
            while (birds.length < want) if (!spawnBird(near)) break;
        }
        updateDiveSchedule(dt);
        if (!birds.length && !perchState.bird && !remotePerches.size) { if (mesh) mesh.count = 0; return; }

        const danger = threats();
        for (const b of birds) stepBird(b, dt, time, near, danger);
        for (let i = birds.length - 1; i >= 0; i--) if (birds[i].gone && birds[i].leaving) birds.splice(i, 1);

        idleChirpT -= dt;
        if (idleChirpT < 0) {
            idleChirpT = rnd(3, 9);
            const perched = birds.filter(b => b.st === 'perch');
            if (perched.length) chirp(perched[Math.floor(Math.random() * perched.length)].pos, 2);
        }

        const m = ensureMesh();
        let n = 0;
        for (const b of birds) {
            const bob = b.st === 'perch' ? Math.sin(time * 3 + b.phase) * 0.004 : 0;
            _e.set(b.pitch, b.yaw, b.roll, 'YXZ');
            _q.setFromEuler(_e);
            _s.setScalar(b.scale);
            _v.set(b.pos.x, b.pos.y + bob, b.pos.z);
            _m.compose(_v, _q, _s);
            m.setMatrixAt(n, _m);
            m.instanceColor.setXYZ(n, b.tint[0], b.tint[1], b.tint[2]);
            birdAttr.setXY(n, b.flap, b.fold);
            n++;
        }
        m.count = Math.min(MESH_CAP, n + (perchState.bird ? 1 : 0) + remotePerches.size);
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor.needsUpdate = true;
        birdAttr.needsUpdate = true;
    }

    window.PandoraBirds = {
        group, update, syncPerch, perchSnapshot,
        count: () => birds.length + (perchState.bird ? 1 : 0) + remotePerches.size,
        bushCount: () => bushes.length,
        config: CFG,
        birds,
        // diagnosa / uji: paksa semua burung terbang sekarang
        scatter() { for (const b of birds) if (b.st === 'perch') takeOff(b, pickTarget(b, near, true), true); startlePerchBird(); },
        // tukikan ke air: dari siaran host, atau paksa untuk uji (x, z dunia)
        dive: (x, z, t) => dive(x, z, t),
        onNetDive,
        pickDiveSpot,
        diveIn: (s) => { diveT = s; },
        // uji cepat: paksa burung langsung menclok ('rod' atau 'head')
        perchNow: (spot) => { perchState.calmT = PERCH_IDLE_SEC; if (spot) { perchState.bird = null; } spawnPlayerPerchBird(); }
    };
})();
