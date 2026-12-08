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

        const back = lin('#6b4a2f'), belly = lin('#d8c3a0'), cap = lin('#4a3424'), cheek = lin('#e6d8bf');
        const beak = lin('#3a3330'), eye = lin('#111111'), tailC = lin('#4d3523');
        const covert = lin('#7a5636'), primary = lin('#3e2d20'), bar = lin('#d9c7a4');

        // elipsoid berwarna (punggung gelap, perut terang)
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
        // tubuh: sedikit membulat di dada
        ellipsoid(0, 0, 0, 0.045, 0.043, 0.088, 9, 12, (nx, ny, nz) => {
            const t = clamp(ny * 1.4 + 0.45 - Math.max(0, nz) * 0.25, 0, 1);
            return new THREE.Color().copy(belly).lerp(back, t);
        });
        // kepala
        ellipsoid(0, 0.035, 0.085, 0.032, 0.031, 0.034, 8, 10, (nx, ny, nz) => {
            if (ny > 0.35) return cap.clone();
            if (Math.abs(nx) > 0.55 && ny > -0.4) return cheek.clone();
            return new THREE.Color().copy(belly).lerp(back, clamp(ny + 0.5, 0, 1) * 0.6);
        });
        // mata
        for (const s of [-1, 1]) ellipsoid(s * 0.027, 0.043, 0.1, 0.0065, 0.0065, 0.0065, 4, 6, () => eye.clone());
        // paruh kerucut pendek (pemakan biji)
        {
            const bx = 0, by = 0.03, bz = 0.112, L = 0.032, r = 0.011;
            const tip = push(bx, by - 0.004, bz + L, beak);
            const ring = [];
            for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; ring.push(push(bx + Math.cos(a) * r, by + Math.sin(a) * r * 0.85, bz, beak)); }
            for (let i = 0; i < 6; i++) idx.push(ring[i], ring[(i + 1) % 6], tip);
        }
        // ekor: kipas pipih dua sisi
        {
            const r0 = push(-0.016, 0.012, -0.07, tailC), r1 = push(0.016, 0.012, -0.07, tailC);
            const t0 = push(-0.034, 0.028, -0.175, primary), t1 = push(0.034, 0.028, -0.175, primary), tm = push(0, 0.026, -0.168, primary);
            idx.push(r0, r1, tm, r0, tm, t0, r1, t1, tm);
        }
        // sayap: stasiun sepanjang bentang, warna: penutup sayap -> garis sayap pucat -> bulu primer gelap
        const ST = [0.026, 0.07, 0.115, 0.16, 0.2];
        const LE = [0.04, 0.042, 0.032, 0.012, -0.022];
        const TE = [-0.052, -0.07, -0.08, -0.085, -0.066];
        for (const s of [-1, 1]) {
            const rows = [];
            for (let i = 0; i < ST.length; i++) {
                const row = [];
                const N = 4;
                for (let k = 0; k <= N; k++) {
                    const f = k / N;
                    const z = LE[i] + (TE[i] - LE[i]) * f;
                    const span = ST[i];
                    let c = covert.clone();
                    if (span > 0.1 || f > 0.6) c = primary.clone().lerp(covert, clamp(0.15 - (span - 0.1), 0, 0.15) * 4);
                    if (f > 0.3 && f < 0.48 && span < 0.13) c = bar.clone();
                    const y = 0.022 - f * 0.006 - (span - 0.026) * 0.03;
                    row.push(push(s * span, y, z, c, s * span));
                }
                rows.push(row);
            }
            for (let i = 0; i < rows.length - 1; i++) for (let k = 0; k < rows[i].length - 1; k++) {
                const a = rows[i][k], b = rows[i][k + 1], c = rows[i + 1][k], d = rows[i + 1][k + 1];
                if (s > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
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
    float rootX = 0.026 * s;
    float fold = aBird.y;
    float lx = (p.x - rootX) * mix(1.0, 0.22, fold);
    p.z -= fold * (ax - 0.026) * 0.62;
    p.y += fold * 0.014;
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
}`)
                .replace('#include <begin_vertex>', `#include <begin_vertex>
if (aWing != 0.0) transformed = birdWing(transformed, aBird.x);`);
        };
        mat.customProgramCacheKey = () => 'pandoraBird';
        return mat;
    }

    // Variasi warna: pipit coklat, jalak gelap, kutilang zaitun, gelatik kelabu
    const TINTS = [[1, 1, 1], [0.42, 0.4, 0.44], [0.85, 0.95, 0.66], [0.82, 0.82, 0.88], [1.08, 0.92, 0.78]];

    let mesh = null, birdAttr = null;
    function ensureMesh() {
        if (mesh) return mesh;
        const geo = buildBirdGeometry();
        birdAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BIRDS * 2), 2);
        birdAttr.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('aBird', birdAttr);
        mesh = new THREE.InstancedMesh(geo, birdMaterial(), MAX_BIRDS);
        mesh.name = 'Birds';
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BIRDS * 3), 3);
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
        if (!birds.length) { if (mesh) mesh.count = 0; return; }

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
        m.count = n;
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor.needsUpdate = true;
        birdAttr.needsUpdate = true;
    }

    window.PandoraBirds = {
        group, update,
        count: () => birds.length,
        bushCount: () => bushes.length,
        config: CFG,
        birds,
        // diagnosa / uji: paksa semua burung terbang sekarang
        scatter() { for (const b of birds) if (b.st === 'perch') takeOff(b, pickTarget(b, near, true), true); },
        // tukikan ke air: dari siaran host, atau paksa untuk uji (x, z dunia)
        dive: (x, z, t) => dive(x, z, t),
        onNetDive,
        pickDiveSpot,
        diveIn: (s) => { diveT = s; }
    };
})();
