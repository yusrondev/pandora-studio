/* ===================================================================
   CHINA KIT - PUSTAKA GEOMETRI
   Semua bagian dikumpulkan per material lalu digabung jadi satu mesh per material (sedikit draw call).
   Unsur arsitektur: atap melengkung (廡殿 hip, 歇山 xieshan, 悬山/硬山 pelana, 攒尖 piramida) dengan
   ujung jurai naik (起翘/出翘), genteng barel nyata di geometri, usuk & papan di bawah teritis, dougong,
   tiang berumpak, balok bercat, pintu/jendela berkisi, dinding, teras, tangga, pagar batu.
   Satuan meter; titik asal aset di tengah bawah.
   =================================================================== */
(function () {
    'use strict';
    const TX = window.ChinaTex;
    const { lerp, sstep, clamp01 } = TX;
    const V3 = THREE.Vector3;
    const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new V3(), _p = new V3();

    function M(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
        _e.set(rx, ry, rz, 'YXZ');
        _q.setFromEuler(_e);
        return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
    }

    /* ---------------- akumulator per material ---------------- */
    class Acc {
        constructor(age = 0, seed = 1) {
            this.parts = new Map();
            this.age = age;
            this.seed = seed;
            this.objects = [];
            this.stack = [];   // matriks induk (push/pop) untuk menyusun komposisi
        }
        push(m) { const top = this.stack.length ? this.stack[this.stack.length - 1].clone().multiply(m) : m.clone(); this.stack.push(top); }
        pop() { this.stack.pop(); }
        // opt.grime = tinggi dasar lokal (kotor/lumut naik dari situ), opt.ao = [bawah, atas] gelap
        add(mat, geo, m, opt) {
            if (!geo) return;
            if (!geo.attributes.normal) geo.computeVertexNormals();
            if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
            if (m) geo.applyMatrix4(m);
            const baseY = opt && opt.grime !== undefined ? opt.grime : null;
            if (this.stack.length) geo.applyMatrix4(this.stack[this.stack.length - 1]);
            const n = geo.attributes.position.count;
            let col = geo.attributes.color;
            if (!col) { col = new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3); geo.setAttribute('color', col); }
            if (baseY !== null && this.age > 0) {
                // y lokal sebelum stack: hitung ulang dari posisi akhir dengan stack invers (cukup pakai y akhir - offset stack)
                const off = this.stack.length ? new V3().setFromMatrixPosition(this.stack[this.stack.length - 1]).y : 0;
                const p = geo.attributes.position;
                for (let i = 0; i < n; i++) {
                    const h = p.getY(i) - off - baseY;
                    const g = sstep(1.1, 0.0, h) * this.age;
                    const nz = TX.vnoise(p.getX(i) * 0.9, p.getZ(i) * 0.9, 4096, 5);
                    const k = g * (0.55 + nz * 0.45);
                    col.setXYZ(i, col.getX(i) * (1 - k * 0.45), col.getY(i) * (1 - k * 0.3), col.getZ(i) * (1 - k * 0.55));
                }
            }
            if (!this.parts.has(mat)) this.parts.set(mat, []);
            this.parts.get(mat).push(geo);
            return geo;
        }
        // Gabung + noda besar acak untuk aset tua, lalu jadi Group
        finish(name, flags = {}) {
            const group = new THREE.Group();
            group.name = name;
            for (const [key, list] of this.parts) {
                const geo = merge(list);
                if (!geo) continue;
                if (this.age > 0 && !/needles|bambooLeaf|paper|lantern|plaque|^fol|banner/.test(key)) {
                    const p = geo.attributes.position, c = geo.attributes.color;
                    for (let i = 0; i < p.count; i++) {
                        const nz = TX.vnoise(p.getX(i) * 0.35 + this.seed, p.getZ(i) * 0.35 + p.getY(i) * 0.2, 4096, 9);
                        const k = 1 - this.age * sstep(0.45, 0.85, nz) * 0.28;
                        c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k * 0.97);
                    }
                }
                const mesh = new THREE.Mesh(geo, TX.material(key));
                mesh.name = name + '_' + key.replace(/[^a-z0-9]+/gi, '_');
                group.add(mesh);
            }
            this.objects.forEach(o => group.add(o));
            group.userData = Object.assign({ pandoraRealScale: true, chinaKit: name }, flags);
            return group;
        }
    }

    function merge(list) {
        list = list.filter(g => g && g.attributes.position.count);
        if (!list.length) return null;
        let nv = 0, ni = 0;
        list.forEach(g => { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; });
        const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
        const I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
        let ov = 0, oi = 0;
        for (const g of list) {
            const c = g.attributes.position.count;
            P.set(g.attributes.position.array.subarray(0, c * 3), ov * 3);
            N.set(g.attributes.normal.array.subarray(0, c * 3), ov * 3);
            const uv = g.attributes.uv;
            if (uv) for (let i = 0; i < c; i++) { U[(ov + i) * 2] = uv.getX(i); U[(ov + i) * 2 + 1] = uv.getY(i); }
            const col = g.attributes.color;
            for (let i = 0; i < c; i++) { C[(ov + i) * 3] = col.getX(i); C[(ov + i) * 3 + 1] = col.getY(i); C[(ov + i) * 3 + 2] = col.getZ(i); }
            if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i++) I[oi + i] = a[i] + ov; oi += a.length; }
            else { for (let i = 0; i < c; i++) I[oi + i] = ov + i; oi += c; }
            ov += c;
        }
        const m = new THREE.BufferGeometry();
        m.setAttribute('position', new THREE.BufferAttribute(P, 3));
        m.setAttribute('normal', new THREE.BufferAttribute(N, 3));
        m.setAttribute('uv', new THREE.BufferAttribute(U, 2));
        m.setAttribute('color', new THREE.BufferAttribute(C, 3));
        m.setIndex(new THREE.BufferAttribute(I, 1));
        return m;
    }

    /* ---------------- primitif dengan UV meter ---------------- */
    // UV per sisi kotak. S = meter per 1 ubin tekstur. face: {px,nx,py,ny,pz,nz: [su,sv]} menimpa skala (mis. [1,1] = 0..1)
    function box(w, h, d, S = 1.2, face = {}, segY = 1) {
        const g = new THREE.BoxGeometry(w, h, d, 1, segY, 1);
        const def = { px: [d / S, h / S], nx: [d / S, h / S], py: [w / S, d / S], ny: [w / S, d / S], pz: [w / S, h / S], nz: [w / S, h / S] };
        const keys = ['px', 'nx', 'py', 'ny', 'pz', 'nz'], uv = g.attributes.uv, idx = g.index.array;
        g.groups.forEach((gr, fi) => {
            const sc = face[keys[fi]] || def[keys[fi]], seen = new Set();
            for (let i = gr.start; i < gr.start + gr.count; i++) {
                const v = idx[i];
                if (seen.has(v)) continue;
                seen.add(v);
                uv.setXY(v, uv.getX(v) * sc[0] + (face.off ? face.off[0] : 0), uv.getY(v) * sc[1] + (face.off ? face.off[1] : 0));
            }
        });
        g.clearGroups();
        return g;
    }
    // kotak dengan dasar di y=0
    function boxB(w, h, d, S, face, segY) { const g = box(w, h, d, S, face, segY); g.translate(0, h / 2, 0); return g; }

    function cyl(rt, rb, h, seg = 10, S = 1.2, open = false) {
        const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
        const uv = g.attributes.uv, r = Math.max(rt, rb);
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * r / S, uv.getY(i) * h / S);
        g.translate(0, h / 2, 0);
        return g;
    }
    // lathe dari profil [[r,y],...] ; UV u = keliling meter/S, v = panjang profil meter/S (atau 0..1 bila norm)
    function lathe(pts, seg = 16, S = 1.2, norm = false) {
        const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(Math.max(0.0001, p[0]), p[1])), seg);
        const uv = g.attributes.uv;
        let rmax = 0, len = 0;
        pts.forEach((p, i) => { rmax = Math.max(rmax, p[0]); if (i) len += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]); });
        if (!norm) for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * rmax / S, uv.getY(i) * len / S);
        g.computeVertexNormals();
        return g;
    }
    function sphere(r, ws = 10, hs = 8, S = 1.2) {
        const g = new THREE.SphereGeometry(r, ws, hs);
        const uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * r / S, uv.getY(i) * Math.PI * r / S);
        return g;
    }
    // displacement derau radial (untuk patung batu: singa, kura-kura, batu)
    function bumpy(g, amp, freq, seed = 1) {
        const p = g.attributes.position, nrm = g.attributes.normal;
        if (!nrm) g.computeVertexNormals();
        const n = g.attributes.normal;
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
            const d = (TX.vnoise(x * freq + seed, y * freq + z * freq * 0.7, 4096, seed) - 0.5) * 2 * amp;
            p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d);
        }
        g.computeVertexNormals();
        return g;
    }

    // Tabung persegi menyapu titik-titik (bubungan atap, pagar, rel). w lebar, h tinggi; titik = sisi bawah tengah
    function sweep(pts, w, h, S = 1.2, upHint) {
        const n = pts.length, P = [], U = [], idx = [];
        const up0 = upHint || new V3(0, 1, 0);
        let len = 0;
        const corners = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]];
        for (let i = 0; i < n; i++) {
            const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
            const t = new V3().subVectors(b, a).normalize();
            const side = new V3().crossVectors(t, up0);
            if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
            side.normalize();
            const up = new V3().crossVectors(side, t).normalize();
            if (i) len += pts[i].distanceTo(pts[i - 1]);
            // 4 sisi, tiap sisi 2 vertex sendiri (normal tajam)
            for (let s = 0; s < 4; s++) {
                const c0 = corners[s], c1 = corners[(s + 1) % 4];
                [c0, c1].forEach((c, k) => {
                    const q = pts[i].clone().addScaledVector(side, c[0] * w).addScaledVector(up, c[1] * h);
                    P.push(q.x, q.y, q.z);
                    U.push(len / S, (s + k) * (s % 2 ? h : w) / S);
                });
            }
        }
        for (let i = 0; i < n - 1; i++) for (let s = 0; s < 4; s++) {
            const a = i * 8 + s * 2, b = a + 1, c = a + 8, d = c + 1;
            idx.push(a, c, b, b, c, d);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
        g.setIndex(idx);
        g.computeVertexNormals();
        // tutup ujung
        const caps = [];
        [0, n - 1].forEach(i => {
            const base = i * 8, q = [0, 2, 4, 6].map(k => new V3().fromBufferAttribute(g.attributes.position, base + k));
            const cg = new THREE.BufferGeometry().setFromPoints([q[0], q[1], q[2], q[0], q[2], q[3]]);
            cg.computeVertexNormals();
            caps.push(cg);
        });
        return mergeRaw([g, ...caps]);
    }
    function mergeRaw(list) {
        const out = merge(list.map(g => {
            if (!g.attributes.normal) g.computeVertexNormals();
            if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
            if (!g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3));
            return g;
        }));
        return out;
    }

    // Poligon datar (alas teras segi-n) dengan UV meter
    function polyPrism(pts2, h, S = 1.2) {
        const shape = new THREE.Shape(pts2.map(p => new THREE.Vector2(p[0], -p[1])));
        const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
        g.rotateX(-Math.PI / 2);
        // UV kotak dari normal
        const p = g.attributes.position, nn = g.attributes.normal, uv = g.attributes.uv;
        for (let i = 0; i < p.count; i++) {
            const ax = Math.abs(nn.getX(i)), ay = Math.abs(nn.getY(i)), az = Math.abs(nn.getZ(i));
            if (ay > ax && ay > az) uv.setXY(i, p.getX(i) / S, p.getZ(i) / S);
            else if (ax > az) uv.setXY(i, p.getZ(i) / S, p.getY(i) / S);
            else uv.setXY(i, p.getX(i) / S, p.getY(i) / S);
        }
        return g;
    }

    // Segi-empat bebas (4 titik searah jarum jam dilihat dari depan) dengan UV [0..su]x[0..sv]
    function quad(a, b, c, d, su = 1, sv = 1) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...d], 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, su, 0, su, sv, 0, sv], 2));
        g.setIndex([0, 1, 2, 0, 2, 3]);
        g.computeVertexNormals();
        return g;
    }

    /* ======================= ATAP ======================= */
    const prof = v => 0.45 * v + 0.55 * v * v;          // 举折: landai di teritis, curam di bubungan
    const kU = u => Math.pow(sstep(0.32, 1, Math.abs(2 * u - 1)), 1.6);
    const TILE_S = [0, 0.12, 0.26, 0.4, 0.7];          // profil barel + alur per satu baris genteng
    const TILE_S4 = [0, 0.2, 0.4, 0.7];
    const tileH = t => t <= 0.4 ? Math.sin(Math.PI * t / 0.4) : -0.35 * Math.sin(Math.PI * (t - 0.4) / 0.6);

    /*  o: { type:'hip'|'xieshan'|'gable'|'pyramid', X,Z (setengah ukuran garis teritis), n,Re (piramida),
             H tinggi, lift naik ujung, flare melebar ujung, O teritis horizontal (teritis -> garis dinding),
             vMax (potong, atap bawah 重檐), tile, fascia, soffit, rafter, sc skala detail, orn ornamen,
             vk (xieshan), ridgeH }
        Dasar: y=0 = permukaan genteng di tengah teritis. Mengembalikan info tinggi. */
    function roof(acc, o) {
        const sc = o.sc || 1, P = o.pitch || (sc >= 0.75 ? 0.32 : 0.28), A = 0.055 * Math.max(0.6, Math.min(1.2, sc));
        const T = (o.T || 0.2) * Math.max(0.5, sc);
        const vMax = o.vMax || 1, lift = o.lift || 0, flare = o.flare || 0, H = o.H;
        const facets = [];
        const diag = (x, z) => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
        let ridgeA = null, ridgeB = null, gx = 0, pedi = false;
        if (o.type === 'pyramid') {
            const n = o.n || 4, Re = o.Re;
            const C = [];
            for (let i = 0; i < n; i++) { const a = (i + 0.5) * 2 * Math.PI / n + Math.PI / 2; C.push([Math.cos(a) * Re, Math.sin(a) * Re]); }
            for (let i = 0; i < n; i++) {
                const a = C[i], b = C[(i + 1) % n];
                facets.push({ A: a, B: b, TA: [0, 0], TB: [0, 0], dA: diag(...a), dB: diag(...b), run: Re * Math.cos(Math.PI / n), len: Math.hypot(b[0] - a[0], b[1] - a[1]), vMax, hipA: true });
            }
        } else {
            const X = o.X, Z = o.Z;
            const c0 = [-X, Z], c1 = [X, Z], c2 = [X, -Z], c3 = [-X, -Z];
            if (o.type === 'gable') {
                facets.push({ A: c0, B: c1, TA: [-X, 0], TB: [X, 0], dA: [0, 1], dB: [0, 1], run: Z, len: 2 * X, vMax, barge: true });
                facets.push({ A: c2, B: c3, TA: [X, 0], TB: [-X, 0], dA: [0, -1], dB: [0, -1], run: Z, len: 2 * X, vMax, barge: true });
                ridgeA = [-X, 0]; ridgeB = [X, 0];
            } else if (o.type === 'xieshan') {
                const vk = o.vk || 0.45, rv = X - Z;
                gx = X - Z * vk;
                const R0 = [-rv, 0], R1 = [rv, 0];
                facets.push({ A: c0, B: c1, TA: R0, TB: R1, dA: diag(-1, 1), dB: diag(1, 1), run: Z, len: 2 * X, vMax, gx, hipA: true, hipB: true });
                facets.push({ A: c1, B: c2, TA: R1, TB: R1, dA: diag(1, 1), dB: diag(1, -1), run: Z, len: 2 * Z, vMax: Math.min(vMax, vk), side: true });
                facets.push({ A: c2, B: c3, TA: R1, TB: R0, dA: diag(1, -1), dB: diag(-1, -1), run: Z, len: 2 * X, vMax, gx, hipA: true, hipB: true });
                facets.push({ A: c3, B: c0, TA: R0, TB: R0, dA: diag(-1, -1), dB: diag(-1, 1), run: Z, len: 2 * Z, vMax: Math.min(vMax, vk), side: true });
                ridgeA = [-gx, 0]; ridgeB = [gx, 0]; pedi = vMax > vk;
                o._vk = vk;
            } else {
                const r = Math.max(0, X - Z);
                const R0 = [-r, 0], R1 = [r, 0];
                facets.push({ A: c0, B: c1, TA: R0, TB: R1, dA: diag(-1, 1), dB: diag(1, 1), run: Z, len: 2 * X, vMax, hipA: true });
                facets.push({ A: c1, B: c2, TA: R1, TB: R1, dA: diag(1, 1), dB: diag(1, -1), run: Z, len: 2 * Z, vMax, hipA: true });
                facets.push({ A: c2, B: c3, TA: R1, TB: R0, dA: diag(1, -1), dB: diag(-1, -1), run: Z, len: 2 * X, vMax, hipA: true });
                facets.push({ A: c3, B: c0, TA: R0, TB: R0, dA: diag(-1, -1), dB: diag(-1, 1), run: Z, len: 2 * Z, vMax, hipA: true });
                if (r > 0.01) { ridgeA = R0; ridgeB = R1; }
            }
        }
        const isGable = o.type === 'gable';
        function bnd(f, end, v) {
            const E = end ? f.B : f.A, Tp = end ? f.TB : f.TA;
            let x = E[0] + (Tp[0] - E[0]) * v, z = E[1] + (Tp[1] - E[1]) * v;
            if (f.gx && Math.abs(x) < f.gx) x = Math.sign(E[0]) * f.gx;
            return [x, z];
        }
        // titik permukaan (tanpa gelombang genteng)
        function pt(f, u, v) {
            const a = bnd(f, 0, v), b = bnd(f, 1, v);
            let x = lerp(a[0], b[0], u), z = lerp(a[1], b[1], u);
            const k = isGable ? 0 : kU(u), fall = (1 - v) * (1 - v);
            const d = u < 0.5 ? f.dA : f.dB;
            x += d[0] * flare * k * fall; z += d[1] * flare * k * fall;
            return new V3(x, H * prof(v) + lift * k * fall, z);
        }
        o._pt = pt; o._facets = facets;
        const tileMat = o.tile || 'tileOld';
        const ageK = acc.age;

        facets.forEach((f, fi) => {
            const NV = Math.max(3, Math.min(9, Math.round(f.run * f.vMax / 1.1)));
            const nT = Math.max(2, Math.round(f.len / P));
            const us = [];
            const TS = sc < 0.8 ? TILE_S4 : TILE_S;
            for (let i = 0; i < nT; i++) TS.forEach(s => us.push((i + s) / nT));
            us.push(1);
            const vs = [];
            for (let j = 0; j <= NV; j++) vs.push(f.vMax * j / NV);
            // panjang lereng (untuk UV v)
            const sl = [0];
            for (let j = 1; j <= NV; j++) sl.push(sl[j - 1] + pt(f, 0.5, vs[j]).distanceTo(pt(f, 0.5, vs[j - 1])));
            const pos = [], uv = [], col = [];
            const W0 = f.len;
            for (let j = 0; j <= NV; j++) {
                const v = vs[j];
                const wv = bnd(f, 0, v), wb = bnd(f, 1, v), Wv = Math.hypot(wb[0] - wv[0], wb[1] - wv[1]);
                const ampK = Math.sqrt(clamp01(Wv / W0 * 1.6));
                for (let i = 0; i < us.length; i++) {
                    const u = us[i], q = pt(f, u, v);
                    const t = (u * nT) % 1;
                    const edge = clamp01(Math.min(u, 1 - u) * Wv / 0.18);
                    q.y += A * tileH(i === us.length - 1 ? 0 : TS[i % TS.length]) * ampK * edge + 0.02;
                    pos.push(q.x, q.y, q.z);
                    uv.push(u * nT / 4, sl[j] / 1.2);
                    // lumut & gelap di teritis, sedikit AO dekat jurai
                    const ao = 1 - 0.18 * sstep(0.12, 0, Math.min(u, 1 - u) * Wv / 2);
                    const mossy = ageK * sstep(0.45, 0, v) * 0.35;
                    col.push(ao * (1 - mossy * 0.35), ao * (1 - mossy * 0.18), ao * (1 - mossy * 0.5));
                }
            }
            const nu = us.length;
            const idx = [];
            for (let j = 0; j < NV; j++) for (let i = 0; i < nu - 1; i++) {
                const a = j * nu + i, b = a + 1, c = a + nu, d = c + 1;
                idx.push(a, b, d, a, d, c);
            }
            const g = gridGeo(pos, uv, col, idx, true);
            acc.add(tileMat, g);

            // ---- papan bawah teritis (望板), lis teritis (连檐), usuk (椽) ----
            const vS = Math.min(f.vMax, ((o.O || 1.2) + 0.35) / f.run);
            const nS = Math.max(2, Math.round(f.len / 0.6));
            const sp = [], su = [], sIdx = [], fp = [], fu = [];
            const NS = 3;
            for (let j = 0; j <= NS; j++) {
                const v = vS * j / NS;
                for (let i = 0; i <= nS; i++) {
                    const u = i / nS, q = pt(f, u, v);
                    sp.push(q.x, q.y - T, q.z);
                    su.push(u * f.len / 1.2, v * f.run / 1.2);
                }
            }
            for (let j = 0; j < NS; j++) for (let i = 0; i < nS; i++) {
                const a = j * (nS + 1) + i, b = a + 1, c = a + nS + 1, d = c + 1;
                sIdx.push(a, b, d, a, d, c);
            }
            acc.add(o.soffit || 'woodRedOld', gridGeo(sp, su, null, sIdx, false));
            for (let i = 0; i <= nS; i++) {
                const u = i / nS, q = pt(f, u, 0);
                fp.push(q.x, q.y + 0.03, q.z, q.x, q.y - T, q.z);
                fu.push(u * f.len / 1.2, 0, u * f.len / 1.2, T / 1.2);
            }
            const fIdx = [];
            for (let i = 0; i < nS; i++) { const a = i * 2; fIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
            acc.add(o.fascia || 'woodRedOld', gridGeo(fp, fu, null, fIdx, null, true));
            // usuk bulat
            const rr = 0.05 * Math.max(0.5, Math.min(1, sc));
            const nR = Math.max(2, Math.round(f.len / (sc < 0.8 ? 0.6 : 0.45)));
            const rafters = [];
            for (let i = 0; i < nR; i++) {
                const u = (i + 0.5) / nR;
                const p0 = pt(f, u, 0.004), p1 = pt(f, u, vS);
                p0.y -= T + rr * 0.8; p1.y -= T + rr * 0.8;
                rafters.push(between(cylRaw(rr, 4), p0, p1));
            }
            acc.add(o.rafter || 'bracketOld', mergeRaw(rafters));
            // ujung genteng bulat (瓦当) & genteng tetes (滴水)
            const ends = [], drips = [];
            const er = A * 1.05;
            for (let i = 0; i < nT; i++) {
                const u = (i + 0.2) / nT, q = pt(f, u, 0), q2 = pt(f, u, 0.05);
                const out = new V3().subVectors(q, q2).normalize();
                const k = clamp01(Math.min(u, 1 - u) * f.len / 0.18);
                q.y += A * 0.6 * k + 0.02;
                const d = discRaw(er);
                ends.push(between(d, q.clone().addScaledVector(out, -0.03), q.clone().addScaledVector(out, 0.025)));
                const u2 = (i + 0.7) / nT, w = 0.45 / nT;
                const a = pt(f, u2 - w, 0), b = pt(f, u2 + w, 0), c = pt(f, u2, 0);
                c.y -= 0.12 * Math.max(0.5, Math.min(1, sc)); c.addScaledVector(out, 0.03);
                a.y += 0.01; b.y += 0.01;
                drips.push(new THREE.BufferGeometry().setFromPoints([a, b, c]));
            }
            acc.add(tileMat, mergeRaw(ends));
            acc.add(tileMat, mergeRaw(drips));
        });

        // ---- bubungan jurai (戗脊/垂脊) dengan ujung melengkung naik & figur kecil ----
        const rw = 0.24 * Math.max(0.55, Math.min(1.2, sc)), rh = 0.24 * Math.max(0.55, Math.min(1.2, sc));
        const ridgeMat = o.ridge || tileMat;
        const ridgeAt = (f, end) => {
            const pts = [];
            const N = 16;
            for (let j = 0; j <= N; j++) {
                const v = f.vMax * j / N, q = pt(f, end, v);
                q.y += 0.01;
                pts.push(q);
            }
            if (!isGable && o.orn !== false) {
                // ujung jurai mencuat & melengkung ke atas (仔角梁 + 套兽)
                const d = new V3().subVectors(pts[0], pts[1]).setY(0).normalize();
                const p0 = pts[0];
                const up = 0.35 * Math.max(0.5, sc);
                pts.unshift(p0.clone().addScaledVector(d, 0.25 * sc).add(new V3(0, up * 0.35, 0)));
                pts.unshift(p0.clone().addScaledVector(d, 0.45 * sc).add(new V3(0, up, 0)));
                // figur penjaga (仙人走兽) di atas jurai dekat ujung
                const nFig = sc > 0.9 ? 5 : 3;
                for (let k = 0; k < nFig; k++) {
                    const q = pt(f, end, f.vMax * (0.04 + k * 0.045));
                    q.y += rh + 0.01;
                    const s = 0.11 * Math.max(0.5, Math.min(1.1, sc));
                    const fig = mergeRaw([
                        boxB(s * 0.9, s * 1.1, s * 1.3),
                        new THREE.SphereGeometry(s * 0.55, 6, 5).translate(0, s * 1.4, s * 0.3)
                    ]);
                    acc.add(ridgeMat, fig, M(q.x, q.y, q.z, Math.atan2(d.x, d.z)));
                }
                // kepala binatang (垂兽)
                const q = pt(f, end, f.vMax * 0.3); q.y += rh;
                const s = 0.22 * Math.max(0.5, Math.min(1.1, sc));
                acc.add(ridgeMat, mergeRaw([boxB(s * 0.8, s, s * 1.2), new THREE.SphereGeometry(s * 0.5, 6, 5).translate(0, s * 1.15, s * 0.25)]), M(q.x, q.y, q.z, Math.atan2(d.x, d.z)));
            }
            acc.add(ridgeMat, sweep(pts, rw, rh));
        };
        facets.forEach(f => {
            if (o.type === 'pyramid' || (o.type === 'hip')) ridgeAt(f, 0);
            else if (o.type === 'xieshan' && !f.side) { ridgeAt(f, 0); }
            else if (isGable) { ridgeAt(f, 0); ridgeAt(f, 1); }
        });
        // ---- bubungan utama (正脊) + 鸱吻 ----
        const info = { H, top: H };
        if (vMax >= 0.999 && ridgeA) {
            const y = H + 0.01;
            const mh = (o.ridgeH || 0.45) * Math.max(0.5, Math.min(1.4, sc));
            const pts = [new V3(ridgeA[0] - 0.15, y - 0.08, 0), new V3(ridgeB[0] + 0.15, y - 0.08, 0)];
            acc.add(ridgeMat, sweep(pts, rw * 1.5, mh));
            acc.add(ridgeMat, sweep([pts[0].clone().setY(y + mh), pts[1].clone().setY(y + mh)], rw * 1.8, 0.06 * sc));
            info.top = H + mh;
            if (o.orn !== false) {
                const s = mh * (o.type === 'gable' ? 1.2 : 2.3);
                [[ridgeA[0] - 0.1, 1], [ridgeB[0] + 0.1, -1]].forEach(([x, dir]) => {
                    if (o.type === 'gable') acc.add(ridgeMat, ridgeEndCurl(s), M(x, y + mh * 0.5, 0, dir > 0 ? Math.PI : 0));
                    else acc.add(ridgeMat, chiwen(s), M(x, y + mh * 0.6, 0, dir > 0 ? 0 : Math.PI));
                });
                info.top = H + mh + (o.type === 'gable' ? s * 0.4 : s * 0.8);
                if (o.pearl) {
                    acc.add(o.pearlMat || ridgeMat, lathe([[0, 0], [0.18, 0.02], [0.14, 0.2], [0.22, 0.35], [0.2, 0.55], [0.05, 0.75], [0, 0.8]].map(p => [p[0] * sc, p[1] * sc]), 10), M(0, y + mh, 0));
                }
            }
        } else if (vMax < 0.999) {
            // atap bawah 重檐: bubungan keliling (围脊) di garis potong
            facets.forEach(f => {
                const pts = [];
                for (let i = 0; i <= 12; i++) { const q = pt(f, i / 12, f.vMax); q.y -= 0.05; pts.push(q); }
                acc.add(ridgeMat, sweep(pts, rw, rh * 1.3));
            });
            info.top = H * prof(vMax);
        }
        // ---- pediment 歇山 (山花板) ----
        if (pedi) {
            const front = facets[0], vk = o._vk;
            [1, -1].forEach(sx => {
                const pts = [];
                const N = 10;
                for (let j = 0; j <= N; j++) {
                    const v = vk + (1 - vk) * j / N;
                    const q = pt(front, sx > 0 ? 1 : 0, v); q.x = sx * (gx - 0.18); q.y -= 0.05;
                    pts.push(q);
                }
                const back = pts.map(q => new V3(q.x, q.y, -q.z)).reverse();
                const poly = pts.concat(back.slice(1));
                const cen = new V3(sx * (gx - 0.18), pts[0].y, 0);
                const P = [], U = [];
                for (let i = 0; i < poly.length - 1; i++) {
                    const a = poly[i], b = poly[i + 1];
                    P.push(cen.x, cen.y, cen.z, a.x, a.y, a.z, b.x, b.y, b.z);
                    U.push(0, 0, a.z / 1.2, (a.y - cen.y) / 1.2, b.z / 1.2, (b.y - cen.y) / 1.2);
                }
                const g = new THREE.BufferGeometry();
                g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
                g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
                g.computeVertexNormals();
                acc.add(o.pediment || 'woodRedOld', g);
                // papan angin (博风板) mengikuti lereng atas pediment
                acc.add(o.fascia || 'woodRedOld', sweep(poly.map(q => q.clone().add(new V3(sx * 0.1, -0.22 * sc, 0))), 0.06, 0.26 * sc, 1.2, new V3(sx, 0, 0)));
                // bubungan kecil (博脊) di kaki pediment
                acc.add(ridgeMat, sweep([new V3(cen.x + sx * 0.05, cen.y - 0.04, pts[0].z), new V3(cen.x + sx * 0.05, cen.y - 0.04, -pts[0].z)], rw, rh * 0.9));
            });
        }
        // ---- papan angin atap pelana ----
        if (isGable) {
            facets.forEach(f => [0, 1].forEach(end => {
                const pts = [];
                for (let j = 0; j <= 10; j++) { const q = pt(f, end, j / 10); q.y -= 0.32 * Math.max(0.6, sc); pts.push(q); }
                acc.add(o.fascia || 'woodDark', sweep(pts, 0.07, 0.34 * Math.max(0.6, sc), 1.2, new V3(1, 0, 0)));
            }));
        }
        info.facets = facets;
        info.pt = pt;
        info.soffitY = (v) => H * prof(v) - T;
        return info;
    }

    function gridGeo(pos, uv, col, idx, up, outward) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        // orientasi: permukaan atas menghadap atas, papan bawah menghadap bawah
        if (up !== null && up !== undefined) {
            const n = g.attributes.normal;
            let sy = 0;
            for (let i = 0; i < n.count; i++) sy += n.getY(i);
            if ((up && sy < 0) || (!up && sy > 0)) flip(g);
        }
        return g;
    }
    function flip(g) {
        const a = g.index.array;
        for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }
        g.index.needsUpdate = true;
        g.computeVertexNormals();
    }
    // ujung genteng bulat: tabung 6 sisi terbuka + tutup depan (18 segitiga)
    function discRaw(r) {
        const g = new THREE.CylinderGeometry(r, r, 0.05, 6, 1, true);
        const c = new THREE.CircleGeometry(r, 6).rotateX(-Math.PI / 2).translate(0, 0.025, 0);
        return mergeRaw([g, c]);
    }
    function cylRaw(r, seg, h = 1) {
        const g = new THREE.CylinderGeometry(r, r, h, seg, 1, false);
        const uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * Math.PI * r / 0.6, uv.getY(i) * h / 1.2);
        return g;
    }
    // silinder satuan (sumbu y, tinggi h) diregangkan dari a ke b
    function between(g, a, b) {
        const d = new V3().subVectors(b, a), L = d.length();
        g = g.clone();
        g.computeBoundingBox();
        const h = g.boundingBox.max.y - g.boundingBox.min.y;
        g.translate(0, -(g.boundingBox.min.y + h / 2), 0);
        g.scale(1, L / h, 1);
        const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize());
        g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
        g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
        return g;
    }

    // 鸱吻: ekor ikan-naga melengkung ke dalam (siluet diekstrusi)
    function chiwen(s) {
        const sh = new THREE.Shape();
        const pts = [[0, 0], [0.5, 0], [0.62, 0.18], [0.5, 0.26], [0.6, 0.42], [0.48, 0.5], [0.56, 0.72], [0.42, 0.98], [0.18, 1.06], [0.02, 0.92], [0.1, 0.8], [0.26, 0.82], [0.3, 0.64], [0.16, 0.52], [0.0, 0.5]];
        sh.moveTo(pts[0][0] * s, pts[0][1] * s);
        pts.slice(1).forEach(p => sh.lineTo(p[0] * s, p[1] * s));
        const g = new THREE.ExtrudeGeometry(sh, { depth: 0.16 * s, bevelEnabled: true, bevelThickness: 0.03 * s, bevelSize: 0.03 * s, bevelSegments: 1 });
        g.translate(-0.3 * s, 0, -0.08 * s);
        const uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 1.2, uv.getY(i) / 1.2);
        return g;
    }
    // ujung bubungan rumah rakyat (蝎子尾) melengkung naik
    function ridgeEndCurl(s) {
        const pts = [];
        for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(new V3(-t * 0.55 * s, Math.pow(t, 2.2) * 0.5 * s, 0)); }
        return sweep(pts, 0.12 * s, 0.14 * s);
    }

    /* ======================= DOUGONG ======================= */
    // Satu set braket: x sepanjang dinding, z keluar, y naik dari 0 sampai h. sc = skala.
    const dgCache = new Map();
    function dougong(sc = 1, tiers = 3) {
        const key = sc.toFixed(2) + ':' + tiers;
        if (dgCache.has(key)) return dgCache.get(key).clone();
        const parts = [];
        const B = (w, h, d, x, y, z, rx = 0) => { const g = box(w * sc, h * sc, d * sc, 0.6); g.rotateX(rx); g.translate(x * sc, (y + h / 2) * sc, z * sc); parts.push(g); };
        B(0.34, 0.2, 0.34, 0, 0, 0);                       // 坐斗
        let y = 0.2;
        for (let t = 0; t < tiers; t++) {
            const ax = 0.9 + t * 0.25, az = 0.38 + t * 0.26;
            B(ax, 0.14, 0.11, 0, y, 0);                     // 栱 sejajar dinding
            B(0.11, 0.14, az + 0.3, 0, y, az / 2 - 0.1);    // 翘 menjorok keluar
            B(ax + 0.08, 0.09, 0.15, 0, y + 0.14, 0);       // 升 (digabung jadi satu bilah)
            B(0.16, 0.09, 0.16, 0, y + 0.14, az);
            if (t === tiers - 1) {
                B(0.12, 0.12, 0.9, 0, y + 0.06, az * 0.6, -0.32);   // 昂 miring
                B(0.7, 0.12, 0.11, 0, y + 0.23, az);                 // 栱 luar
            }
            y += 0.23;
        }
        const g = mergeRaw(parts);
        g.userData.h = (y + 0.02) * sc;
        dgCache.set(key, g);
        return g.clone();
    }

    /* ======================= BADAN BANGUNAN ======================= */
    // tiang + umpak batu. pts: [[x,z],...]
    function columns(acc, pts, y0, h, r, mat, plinth = 'stoneOld') {
        const cols = [], pl = [];
        pts.forEach(([x, z]) => {
            const c = cyl(r * 0.9, r, h, 12, 1.2);
            c.translate(x, y0, z);
            cols.push(c);
            if (!plinth) return;
            const p = lathe([[0, 0], [r * 1.75, 0], [r * 1.75, r * 0.25], [r * 1.55, r * 0.55], [r * 1.12, r * 0.75], [r * 1.05, r * 0.8], [0, r * 0.8]], 14);
            p.translate(x, y0 - r * 0.2, z);
            pl.push(p);
        });
        acc.add(mat, mergeRaw(cols), null, { grime: y0 });
        if (pl.length) acc.add(plinth, mergeRaw(pl), null, { grime: y0 });
    }
    // balok dari a ke b (titik [x,z]) di ketinggian y (dasar), tinggi h, tebal d, tekstur beam 0..1 per bentang
    function beam(acc, a, b, y, h, d, mat) {
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const g = box(L, h, d, 1.2, { pz: [1, 1], nz: [1, 1] });
        acc.add(mat, g, M((a[0] + b[0]) / 2, y + h / 2, (a[1] + b[1]) / 2, -Math.atan2(b[1] - a[1], b[0] - a[0])));
    }
    function beamLoop(acc, ring, y, h, d, mat) { ring.forEach((p, i) => beam(acc, p, ring[(i + 1) % ring.length], y, h, d, mat)); }
    // dinding antar tiang. tex 'plaster' memakai v 0..1 setinggi dinding
    function wall(acc, a, b, y0, h, t, mat, opt = {}) {
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const vNorm = /plaster/.test(mat);
        const fu = vNorm ? [L / 3, 1] : null;
        const g = box(L, h, t, 1.2, vNorm ? { pz: fu, nz: fu } : {}, Math.max(1, Math.round(h / 0.5)));
        acc.add(mat, g, M((a[0] + b[0]) / 2, y0 + h / 2, (a[1] + b[1]) / 2, -Math.atan2(b[1] - a[1], b[0] - a[0])), { grime: opt.grime !== undefined ? opt.grime : y0 });
    }
    // satu bentang pintu kisi (槅扇): n daun + ambang + jendela atas
    function doorBay(acc, a, b, y0, h, n, mat, frameMat, winMat) {
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = -Math.atan2(b[1] - a[1], b[0] - a[0]);
        const cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2;
        acc.push(M(cx, y0, cz, ang));
        const sill = 0.18, top = h * 0.8, fw = 0.1;
        acc.add(frameMat, boxB(L, sill, 0.18), null, { grime: 0 });               // 下槛
        acc.add(frameMat, boxB(L, 0.12, 0.16), M(0, top, 0));                     // 中槛
        acc.add(frameMat, boxB(fw, h, 0.16), M(-L / 2 + fw / 2, 0, 0));
        acc.add(frameMat, boxB(fw, h, 0.16), M(L / 2 - fw / 2, 0, 0));
        const lw = (L - fw * 2) / n;
        for (let i = 0; i < n; i++) {
            const g = box(lw - 0.02, top - sill, 0.07, 1.2, { pz: [1, 1], nz: [-1, 1] });
            acc.add(mat, g, M(-L / 2 + fw + lw * (i + 0.5), sill + (top - sill) / 2, 0));
        }
        // 横披窗 di atas
        const tw = (L - fw * 2) / Math.max(1, Math.round(n / 2));
        for (let i = 0; i < Math.round(n / 2); i++) {
            const g = box(tw - 0.03, h - top - 0.14, 0.06, 1.2, { pz: [1, 1], nz: [-1, 1] });
            acc.add(winMat, g, M(-L / 2 + fw + tw * (i + 0.5), top + 0.12 + (h - top - 0.12) / 2, 0));
        }
        acc.pop();
    }
    // jendela di atas dinding rendah (槛墙)
    function windowBay(acc, a, b, y0, h, sillH, mat, frameMat, wallMat, n = 2) {
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = -Math.atan2(b[1] - a[1], b[0] - a[0]);
        acc.push(M((a[0] + b[0]) / 2, y0, (a[1] + b[1]) / 2, ang));
        acc.add(wallMat, boxB(L, sillH, 0.36, 1.2, {}, 2), null, { grime: 0 });
        acc.add(frameMat, boxB(L, 0.1, 0.4), M(0, sillH, 0));
        acc.add(frameMat, boxB(L, 0.12, 0.16), M(0, h - 0.12, 0));
        const fw = 0.08, lw = (L - fw * 2) / n;
        acc.add(frameMat, boxB(fw, h - sillH, 0.16), M(-L / 2 + fw / 2, sillH, 0));
        acc.add(frameMat, boxB(fw, h - sillH, 0.16), M(L / 2 - fw / 2, sillH, 0));
        for (let i = 0; i < n; i++) acc.add(mat, box(lw - 0.03, h - sillH - 0.22, 0.06, 1.2, { pz: [1, 1], nz: [-1, 1] }), M(-L / 2 + fw + lw * (i + 0.5), sillH + 0.1 + (h - sillH - 0.22) / 2, 0));
        acc.pop();
    }
    // dougong sepanjang cincin (tiap bentang + pojok diagonal)
    function dougongRing(acc, ring, y, sc, mat, tiers = 3, perBay = 2) {
        const n = ring.length;
        let h = 0;
        // pusat cincin
        let cx = 0, cz = 0;
        ring.forEach(p => { cx += p[0]; cz += p[1]; });
        cx /= n; cz /= n;
        const parts = [];
        for (let i = 0; i < n; i++) {
            const a = ring[i], b = ring[(i + 1) % n];
            const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
            // normal keluar
            let nx = dz / L, nz = -dx / L;
            const mx = (a[0] + b[0]) / 2 - cx, mz = (a[1] + b[1]) / 2 - cz;
            if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; }
            const ry = Math.atan2(nx, nz);
            const k = Math.max(1, Math.round(L / 1.6 * perBay / 2));
            for (let j = 1; j < k + 1; j++) {
                const t = j / (k + 1);
                const g = dougong(sc, tiers);
                h = g.userData.h;
                g.applyMatrix4(M(a[0] + dx * t, y, a[1] + dz * t, ry));
                parts.push(g);
            }
            // set pojok: menghadap diagonal
            const pa = ring[i];
            const dg = dougong(sc, tiers);
            const ca = Math.atan2(pa[0] - cx, pa[1] - cz);
            dg.applyMatrix4(M(pa[0], y, pa[1], ca, 0, 0, 1, 1, 1.25));
            parts.push(dg);
        }
        acc.add(mat, mergeRaw(parts));
        return h;
    }

    /* ======================= TERAS, TANGGA, PAGAR ======================= */
    function platform(acc, w, d, h, mat = 'stoneOld', top = 'paveOld') {
        acc.add(mat, boxB(w, h - 0.12, d, 1.2, {}, Math.max(1, Math.round(h / 0.5))), null, { grime: 0 });
        acc.add(top, boxB(w + 0.08, 0.12, d + 0.08, 2.4), M(0, h - 0.12, 0));
        // batu tepi (阶条石) & batu sudut
        acc.add(mat, boxB(w + 0.14, 0.1, 0.5), M(0, h - 0.1, d / 2 - 0.2));
        acc.add(mat, boxB(w + 0.14, 0.1, 0.5), M(0, h - 0.1, -d / 2 + 0.2));
        acc.add(mat, boxB(w + 0.2, 0.18, d + 0.2), M(0, 0, 0), { grime: 0 });  // 土衬石 di kaki
    }
    // tangga lurus. Dasar di z=0 naik ke arah -z, lebar w, tinggi h
    function stairs(acc, w, h, mat = 'stoneOld', opt = {}) {
        const n = Math.max(2, Math.round(h / 0.16)), rise = h / n, run = opt.run || 0.32;
        for (let i = 0; i < n; i++) {
            acc.add(mat, boxB(w, rise * (i + 1), run, 1.2), M(0, 0, -i * run - run / 2), { grime: 0 });
        }
        if (opt.cheek !== false) {
            // pipi tangga (垂带) miring
            const L = n * run, cw = 0.45;
            [-1, 1].forEach(s => {
                const P = [[s * (w / 2 + cw / 2), 0, 0], [s * (w / 2 + cw / 2), h + 0.06, -L]];
                const g = sweep([new V3(...P[0]).setY(0.02), new V3(...P[1])], cw, 0.25);
                acc.add(mat, g);
                acc.add(mat, boxB(cw, h - 0.0, 0.01 + L, 1.2), M(s * (w / 2 + cw / 2), 0, -L / 2), { grime: 0 });
            });
            if (opt.ramp) {
                // 御路: lempeng relief di tengah tangga utama
                const g = sweep([new V3(0, 0.05, 0.05), new V3(0, h + 0.03, -L)], w * 0.32, 0.1);
                acc.add(opt.rampMat || 'carveOld', g);
            }
        }
        return n * run;
    }
    // pagar batu berukir (栏板 + 望柱) dari a ke b (vec3 dasar)
    function balustrade(acc, a, b, h = 0.95, mat = 'stoneOld', panel = 'carveOld') {
        const d = new V3().subVectors(b, a), L = Math.hypot(d.x, d.z);
        const n = Math.max(1, Math.round(L / 1.6)), ang = -Math.atan2(d.z, d.x);
        for (let i = 0; i <= n; i++) {
            const t = i / n, p = a.clone().addScaledVector(d, t);
            acc.add(mat, mergeRaw([boxB(0.22, h + 0.25, 0.22, 0.6), lathe([[0.13, 0], [0.13, 0.1], [0.1, 0.16], [0.12, 0.24], [0.06, 0.34], [0, 0.36]], 8, 0.6).translate(0, h + 0.25, 0)]), M(p.x, p.y, p.z, ang), { grime: p.y });
            if (i < n) {
                const q = a.clone().addScaledVector(d, (i + 0.5) / n);
                const pl = L / n - 0.22, dy = d.y / n;
                const g = box(pl, h * 0.62, 0.12, 1.2, { pz: [1, 1], nz: [1, 1] });
                const sh = new THREE.Matrix4().set(1, 0, 0, 0, dy / pl, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
                g.applyMatrix4(sh);
                acc.add(panel, g, M(q.x, q.y + 0.12 + h * 0.31, q.z, ang));
                const rail = box(pl, 0.1, 0.16, 1.2); rail.applyMatrix4(sh);
                acc.add(mat, rail, M(q.x, q.y + h * 0.83, q.z, ang));
                const base = box(pl, 0.12, 0.2, 1.2); base.applyMatrix4(sh);
                acc.add(mat, base, M(q.x, q.y + 0.06, q.z, ang), { grime: q.y });
            }
        }
    }

    /* ======================= ALAM ======================= */
    // Pinus bergaya lukisan tinta: batang meliuk, dahan mendatar, tajuk "awan" berlapis kartu jarum
    function pine(acc, seed, H = 9) {
        const r = TX.rng(seed);
        const trunk = [];
        let p = new V3(0, 0, 0), dir = new V3(0, 1, 0);
        const N = 12;
        for (let i = 0; i <= N; i++) {
            trunk.push(p.clone());
            dir.x += (r() - 0.5) * 0.35; dir.z += (r() - 0.5) * 0.35; dir.y = 1; dir.normalize();
            p = p.clone().addScaledVector(dir, H * 0.72 / N);
        }
        const tube = (pts, r0, r1) => {
            const curve = new THREE.CatmullRomCurve3(pts);
            const g = new THREE.TubeGeometry(curve, pts.length * 2, 1, 8, false);
            const pos = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv;
            const seg = pts.length * 2;
            for (let i = 0; i < pos.count; i++) {
                const t = Math.floor(i / 9) / seg, c = curve.getPointAt(Math.min(1, t)), rr = lerp(r0, r1, t);
                pos.setXYZ(i, c.x + nrm.getX(i) * rr, c.y + nrm.getY(i) * rr, c.z + nrm.getZ(i) * rr);
                uv.setXY(i, uv.getX(i) * 6, uv.getY(i) * curve.getLength() / 1.2 * 4);
            }
            g.computeVertexNormals();
            return g;
        };
        acc.add('bark', tube(trunk, 0.32 * H / 9, 0.08), null, { grime: 0 });
        const pads = [];
        const pad = (c, rad) => {
            // tajuk pipih: 3 lapis kartu menyilang + kartu datar
            const n = 7;
            for (let k = 0; k < n; k++) {
                const a = k / n * Math.PI * 2 + r(), rr = rad * (0.3 + r() * 0.7);
                const q = c.clone().add(new V3(Math.cos(a) * rr, (r() - 0.3) * rad * 0.25, Math.sin(a) * rr));
                const s = rad * (0.7 + r() * 0.5);
                const g = new THREE.PlaneGeometry(s * 1.6, s);
                g.rotateX(-Math.PI / 2 + (r() - 0.5) * 0.9);
                g.rotateY(r() * Math.PI);
                g.translate(q.x, q.y, q.z);
                pads.push(g);
                const g2 = new THREE.PlaneGeometry(s * 1.3, s * 0.7);
                g2.rotateY(a);
                g2.translate(q.x, q.y + s * 0.1, q.z);
                pads.push(g2);
            }
        };
        // dahan
        const nb = 6;
        for (let b = 0; b < nb; b++) {
            const t = 0.45 + b / nb * 0.5, i = Math.floor(t * N), base = trunk[i];
            const a = b * 2.4 + r() * 0.8, L = H * (0.35 - b * 0.03) * (0.7 + r() * 0.5);
            const pts = [base.clone()];
            let q = base.clone();
            for (let k = 1; k <= 4; k++) {
                q = q.clone().add(new V3(Math.cos(a) * L / 4, (r() - 0.25) * L * 0.12, Math.sin(a) * L / 4));
                pts.push(q);
            }
            acc.add('bark', tube(pts, 0.12 * H / 9, 0.03));
            pad(q, H * 0.16);
            pad(pts[2], H * 0.11);
        }
        pad(trunk[N], H * 0.18);
        const fol = mergeRaw(pads);
        const col = fol.attributes.color;
        for (let i = 0; i < col.count; i++) { const k = 0.75 + r() * 0.3; col.setXYZ(i, k * 0.9, k, k * 0.85); }
        acc.add('needles', fol);
    }

    function bamboo(acc, seed, n = 14, H = 8) {
        const r = TX.rng(seed);
        const culms = [], leaves = [];
        for (let i = 0; i < n; i++) {
            const a = r() * Math.PI * 2, rad = r() * 1.2;
            const x = Math.cos(a) * rad, z = Math.sin(a) * rad, h = H * (0.6 + r() * 0.5), rr = 0.035 + r() * 0.03;
            const lean = new V3(x * 0.15 + (r() - 0.5) * 0.4, 1, z * 0.15 + (r() - 0.5) * 0.4).normalize();
            const top = new V3(x, 0, z).addScaledVector(lean, h);
            const g = cyl(rr * 0.8, rr, 1, 7, 0.5);
            g.scale(1, h, 1);
            const uv = g.attributes.uv;
            for (let k = 0; k < uv.count; k++) uv.setY(k, uv.getY(k) / 1); // tekstur ruas 0.5 m
            const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), lean);
            g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
            g.translate(x, 0, z);
            culms.push(g);
            for (let k = 0; k < 9; k++) {
                const t = 0.45 + r() * 0.55, p = new V3(x, 0, z).addScaledVector(lean, h * t);
                const s = 0.9 + r() * 0.7;
                const pl = new THREE.PlaneGeometry(s, s);
                pl.translate(s * 0.4, 0, 0);
                pl.rotateZ(-0.6 - r() * 0.6);
                pl.rotateY(r() * Math.PI * 2);
                pl.translate(p.x, p.y, p.z);
                leaves.push(pl);
            }
        }
        acc.add('culm', mergeRaw(culms), null, { grime: 0 });
        const lf = mergeRaw(leaves), col = lf.attributes.color;
        for (let i = 0; i < col.count; i++) { const k = 0.7 + r() * 0.35; col.setXYZ(i, k, k, k * 0.9); }
        acc.add('bambooLeaf', lf);
    }

    window.ChinaGeo = {
        Acc, M, merge, mergeRaw, box, boxB, cyl, lathe, sphere, bumpy, sweep, polyPrism, quad, between, cylRaw,
        roof, prof, dougong, dougongRing, columns, beam, beamLoop, wall, doorBay, windowBay,
        platform, stairs, balustrade, pine, bamboo, chiwen
    };
})();
