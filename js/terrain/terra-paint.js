/* =========================================================
   TERRA PAINT: landscape PBR 10 layer untuk Pandora
   Port penuh dari Terra Paint (terapaint.html) ke three.js r128:
   - 10 material PBR dipanggang di GPU (albedo+height, normal+roughness+AO), texture array
   - splat map 10 layer, kuas Bulat / Natural / Percik / Roda (jejak roda + tanah kering)
   - pahat: naik/turun, haluskan, ratakan, kasarkan, tebing bertingkat
   - tanaman & objek 3D: ilalang, semak, pakis, gulma, bunga, pohon mati/rimbun/besar,
     batu, batu berlumut, tebing batu, daun lebar, semanggi, pecahan batu
   - rumput 3D, daun kering 3D, kerikil 3D di sekitar fokus kamera / pemain
   Tinggi tanah tetap disimpan di groundGeo (sumber tunggal fisika, air, jalan, simpan map).
   Splat & jejak roda berada di ruang UV landscape, jadi ikut melar saat ukuran map diubah.
   ========================================================= */
(function () {
    'use strict';
    const TP = {};
    window.TerraPaint = TP;

    const MOBILE = (typeof PANDORA_IS_PHONE !== 'undefined' && PANDORA_IS_PHONE) || (typeof isMobileDevice !== 'undefined' && isMobileDevice);
    const SPL = 1024, NL = 10, RUT = 2048, TEX = MOBILE ? 512 : 1024;
    const LAYERS = [
        { name: 'Rumput', desc: 'hijau segar', scale: 4, n: 1 },
        { name: 'Rumput kering', desc: 'jerami, ilalang', scale: 4, n: 1 },
        { name: 'Tanah', desc: 'tanah gembur', scale: 4.5, n: 1 },
        { name: 'Kerikil', desc: 'batu kecil', scale: 2.4, n: 1 },
        { name: 'Batu tebing', desc: 'retak, berlumut', scale: 9, n: 1.2 },
        { name: 'Pasir', desc: 'riak angin', scale: 5, n: 1 },
        { name: 'Lumpur', desc: 'basah, genangan', scale: 4, n: 1 },
        { name: 'Daun kering', desc: 'dedaunan gugur', scale: 2.6, n: 1.1 },
        { name: 'Tanah kering', desc: 'padat, retak, berdebu', scale: 5, n: 1.1 },
        { name: 'Lumut', desc: 'bantalan lumut, rumput tipis', scale: 3.2, n: 1.15 }
    ];
    const LAYER_DEFAULTS = LAYERS.map(l => [l.scale, l.n]);
    const NK = [3.2, 3.2, 13, 5, 6, 5, 3.5, 4.5, 6, 5];
    const TERRA_SCULPT_TOOLS = { raise: 1, lower: 1, smooth: 1, flatten: 1, noise: 1, cliff: 1, river: 1 };
    const S = {
        mode: 'off', tool: 'raise', cliffH: 10, layer: 0, size: 6, strength: 0.5, falloff: 0.55, gauge: 1.6, plant: 0,
        fdens: 1, fscale: 1, fvar: 0.35, shape: 'natural', rough: 0.65, strokeSeed: 1, invert: false, objOnly: false,
        hblend: 0.55, nmul: 1, macro: 0.7, grass: true, gdens: 1, gh: 1, grng: 1, bugD: 1, autoPl: true,
        fishOn: true, fishD: 1, fishS: 1.33, /* pembiasan air: ikan di dalam air tampak ~1,33x lebih besar (indeks bias air); di udara kembali ukuran asli = angka cm di kartu. Tetap, tidak disimpan per map */ showLines: true, leafTone: 0, recolor: false
    };
    TP.S = S;
    TP.LAYERS = LAYERS;
    TP.enabled = !!(renderer.capabilities && renderer.capabilities.isWebGL2);
    TP.ready = false;

    // ---------- akses landscape Pandora ----------
    const SIZE = () => groundSize;
    const SEG = () => groundSegments;
    const HA = () => groundGeo.attributes.position.array; // tinggi di indeks o*3+1
    const heightAt = (x, z) => getTerrainHeightFast(x, z);
    const inMap = (x, z, pad) => Math.abs(x) <= SIZE() / 2 - (pad || 0) && Math.abs(z) <= SIZE() / 2 - (pad || 0);
    // Pengganti setRGB(..., SRGBColorSpace) di three r160
    const setSRGB = (c, r, g, b) => c.setRGB(r, g, b).convertSRGBToLinear();

    // ---------- kualitas, mengikuti preset grafis Pandora ----------
    let Q = null;
    function computeQuality() {
        const p = (typeof PandoraSettings !== 'undefined') ? PandoraSettings.preset() : {};
        const gf = p.grassFraction !== undefined ? p.grassFraction : 0.7;
        const far = p.grassFar || 54;
        const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
        Q = {
            grass: Math.round(90000 * gf),
            gr: clamp(far * 0.33, 14, 32),
            fdist: clamp(far * 1.6, 40, 170),
            lod: clamp(far * 0.9, 18, 120),
            plantShadows: p.foliageShadow !== false && (p.shadowSize || 1024) >= 1024,
            // Perangkat lemah: shader ringan & pohon jauh memakai LOD lebih dekat
            lite: !!p.lite,
            treeLod: p.lite ? 16 : 32,
            // pohon dekat: bagian kartu daun yang dipertahankan (sisanya diperbesar supaya tajuk tetap rimbun)
            treeNear: (p.leafFraction !== undefined ? p.leafFraction : 1) >= 0.95 ? 1 : (p.leafFraction >= 0.75 ? 0.75 : 0.55),
            // pohon sejauh ini digambar sebagai impostor (gambar hasil bake, 2 segitiga)
            treeImp: p.lite ? 40 : far >= 120 ? 110 : far >= 80 ? 85 : 65
        };
        TP.lite = Q.lite;
        return Q;
    }
    computeQuality();

    /* ---------- noise (CPU) ---------- */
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
    const rnd = (a, b) => a + Math.random() * (b - a);

    /* ---------- heightfield (groundGeo) ---------- */
    let seed = 3;
    function genHeight() {
        const P = HA(), seg = SEG(), vn = seg + 1, size = SIZE(), cell = size / seg;
        // Rumus 100% Terra Paint (map 256 m, sel 0.5 m, tepi landai 48 m). Map lebih kecil memakai lanskap
        // yang sama persis, diperkecil menyeluruh (posisi, tepi & tinggi), supaya canvas 80 m tidak berubah
        // jadi dinding gunung 40 m. Map >= 256 m identik dengan Terra Paint.
        const k = Math.min(1, size / 256);
        for (let j = 0; j < vn; j++) for (let i = 0; i < vn; i++) {
            const x = (i / seg - 0.5) * size / k, z = (j / seg - 0.5) * size / k;
            const edge = Math.min(i, j, seg - i, seg - j) * cell / k, em = sstep(0, 48, edge);
            let h = fbm2(x / 70, z / 70, 5, seed) * 9;
            const mm = sstep(-0.05, 0.45, noise2(x / 150 + 3.1, z / 150 - 1.7, seed + 50));
            h += Math.pow(ridge2(x / 52, z / 52, 6, seed + 100), 1.7) * 40 * mm;
            h += fbm2(x / 11, z / 11, 3, seed + 200) * 0.7;
            P[(j * vn + i) * 3 + 1] = h * em * k;
        }
    }
    // Normal & unggah hanya baris yang berubah (updateRange), seperti updateGeom di Terra Paint
    function updateGeom(i0, j0, i1, j1) {
        const seg = SEG(), vn = seg + 1, cell = SIZE() / seg, P = HA();
        const nAttr = groundGeo.attributes.normal, N = nAttr.array, pAttr = groundGeo.attributes.position;
        if (i0 === undefined) { i0 = 0; j0 = 0; i1 = seg; j1 = seg; }
        i0 = Math.max(0, i0); j0 = Math.max(0, j0); i1 = Math.min(seg, i1); j1 = Math.min(seg, j1);
        const H = o => P[o * 3 + 1];
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
            const o = j * vn + i;
            const hl = H(j * vn + Math.max(0, i - 1)), hr = H(j * vn + Math.min(seg, i + 1)), hd = H(Math.max(0, j - 1) * vn + i), hu = H(Math.min(seg, j + 1) * vn + i);
            const nx = hl - hr, ny = 2 * cell, nz = hd - hu, l = Math.hypot(nx, ny, nz);
            N[o * 3] = nx / l; N[o * 3 + 1] = ny / l; N[o * 3 + 2] = nz / l;
        }
        // Unggah sebagian: three r128 mengembalikan updateRange.count ke -1 setelah tiap unggahan
        const off = j0 * vn * 3, cnt = (j1 - j0 + 1) * vn * 3;
        const grow = (attr) => {
            const r = attr.updateRange;
            if (r.count === -1) { r.offset = off; r.count = cnt; }
            else { const end = Math.max(r.offset + r.count, off + cnt); r.offset = Math.min(r.offset, off); r.count = end - r.offset; }
            attr.needsUpdate = true;
        };
        grow(pAttr); grow(nAttr);
    }
    // Kode Pandora lain mengharapkan unggahan penuh saat menyetel needsUpdate
    function fullUpload() {
        const a = groundGeo.attributes.position, b = groundGeo.attributes.normal;
        a.updateRange.count = -1; b.updateRange.count = -1; a.needsUpdate = true; b.needsUpdate = true;
    }
    // Setelah bentuk tanah berubah: sistem Pandora lain ikut tanah baru
    let waterSyncT = 0;
    function syncDuringSculpt(now) {
        if (now - waterSyncT < 120) return;
        waterSyncT = now;
        if (typeof syncTerrainHeightToWater === 'function') syncTerrainHeightToWater();
    }
    function afterHeightChange() {
        fullUpload();
        groundGeo.computeVertexNormals();
        groundGeo.computeBoundingBox();
        groundGeo.computeBoundingSphere();
        if (typeof syncTerrainHeightToWater === 'function') syncTerrainHeightToWater();
        if (typeof updateTreesAndGrassPositions === 'function') updateTreesAndGrassPositions();
        if (typeof syncWaterGeometryWithTerrain === 'function') syncWaterGeometryWithTerrain();
        if (window.PandoraRoads) PandoraRoads.refresh();
        if (typeof ShadowCache !== 'undefined') ShadowCache.lightX = NaN;
        renderer.shadowMap.needsUpdate = true;
        rebuildAllPlants();
        placeGrass();
        if (wlBox || rvMesh) buildWater();
    }

    /* ---------- splat weights ---------- */
    const W = new Float32Array(SPL * SPL * NL);
    const OM = [0, 1, 2].map(() => new Uint8Array(SPL * SPL)); // objek 3D saja: rumput, daun kering, kerikil (tanpa tekstur tanah)
    const S0 = new Uint8Array(SPL * SPL * 4), S1 = new Uint8Array(SPL * SPL * 4), S2 = new Uint8Array(SPL * SPL * 4);
    const mkSplat = d => { const t = new THREE.DataTexture(d, SPL, SPL, THREE.RGBAFormat); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t; };
    const splat0 = mkSplat(S0), splat1 = mkSplat(S1), splat2 = mkSplat(S2);
    const RM = new Uint8Array(RUT * RUT).fill(128);
    const rutTex = new THREE.DataTexture(RM, RUT, RUT, THREE.RedFormat, THREE.UnsignedByteType);
    rutTex.magFilter = THREE.LinearFilter; rutTex.minFilter = THREE.LinearMipmapLinearFilter; rutTex.generateMipmaps = true; rutTex.needsUpdate = true;
    let rutDirty = false, splatDirty = false, splatRect = null, rutRect = null;
    const growRect = (r, x0, y0, x1, y1) => r ? [Math.min(r[0], x0), Math.min(r[1], y0), Math.max(r[2], x1), Math.max(r[3], y1)] : [x0, y0, x1, y1];
    function uploadRegion(tex, data, size, rect, fmt) {
        const gl = renderer.getContext(), pr = renderer.properties.get(tex);
        if (!pr.__webglTexture || tex.version === 0) { tex.needsUpdate = true; return; }
        const [x0, y0, x1, y1] = rect, w = x1 - x0 + 1, h = y1 - y0 + 1;
        renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, pr.__webglTexture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, size); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, fmt, gl.UNSIGNED_BYTE, data);
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
        gl.generateMipmap(gl.TEXTURE_2D);
    }
    function writeSplat(x0 = 0, y0 = 0, x1 = SPL - 1, y1 = SPL - 1) {
        splatRect = growRect(splatRect, x0, y0, x1, y1);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const p = y * SPL + x, o = p * NL, q = p * 4;
            S0[q] = W[o] * 255 + 0.5; S0[q + 1] = W[o + 1] * 255 + 0.5; S0[q + 2] = W[o + 2] * 255 + 0.5; S0[q + 3] = W[o + 3] * 255 + 0.5;
            S1[q] = W[o + 4] * 255 + 0.5; S1[q + 1] = W[o + 5] * 255 + 0.5; S1[q + 2] = W[o + 6] * 255 + 0.5; S1[q + 3] = W[o + 7] * 255 + 0.5; S2[q] = W[o + 8] * 255 + 0.5; S2[q + 1] = W[o + 9] * 255 + 0.5;
        }
        splatDirty = true;
    }
    // koordinat dunia -> indeks texel splat
    const wToS = v => (v / SIZE() + 0.5) * SPL;
    const sToW = s => s / SPL * SIZE() - SIZE() / 2;
    // Sadar bentuk: membaca lereng, cekungan/punggung, ketinggian, sisi matahari, sungai, pohon dan batu
    function autoPaint() {
        ensureWL();
        const seg = SEG(), V = seg + 1, N = V * V, size = SIZE(), cell = size / seg, rs = Math.random() * 1000, H = heightsCopy();
        const B1 = blurF(blurF(H, 5, V), 5, V), B2 = blurF(blurF(H, 16, V), 16, V);
        let hmin = 1e9, hmax = -1e9; for (let o = 0; o < N; o++) { hmin = Math.min(hmin, B2[o]); hmax = Math.max(hmax, B2[o]); } const hr = Math.max(4, hmax - hmin);
        // Kecuraman di sekitar (lereng diblur ~4 m): menandai kaki tebing/bukit. Di sana "cekungan" hasil blur hanya
        // karena dinding yang tinggi, bukan genangan; tanpa ini kaki tebing jadi pita lumpur & gumpalan lumut gelap.
        const GS = new Float32Array(N);
        for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) { const o = j * V + i, gx = (H[j * V + Math.min(V - 1, i + 1)] - H[j * V + Math.max(0, i - 1)]) / (2 * cell), gz = (H[Math.min(V - 1, j + 1) * V + i] - H[Math.max(0, j - 1) * V + i]) / (2 * cell); GS[o] = Math.min(3, Math.hypot(gx, gz)); }
        const GN = blurF(blurF(GS, Math.max(2, Math.round(4 / cell)), V), Math.max(2, Math.round(4 / cell)), V);
        // nilai cekungan/lembah yang wajar: dibatasi & dimatikan dekat dinding curam
        const concOf = (c, g, gn) => { const toe = sstep(0.25, 0.7, gn) * (1 - sstep(0.7, 1.1, g)); return Math.max(-0.8, Math.min(0.45, c)) * (1 - toe); };
        // jarak ke air (chamfer, sel)
        const WD = new Float32Array(N).fill(1e4); for (let o = 0; o < N; o++) if (WL[o] === WL[o] && WL[o] > H[o] - 0.05) WD[o] = 0;
        for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) { const o = j * V + i; let d = WD[o]; if (i) d = Math.min(d, WD[o - 1] + 1); if (j) { d = Math.min(d, WD[o - V] + 1); if (i) d = Math.min(d, WD[o - V - 1] + 1.414); if (i < V - 1) d = Math.min(d, WD[o - V + 1] + 1.414); } WD[o] = d; }
        for (let j = V - 1; j >= 0; j--) for (let i = V - 1; i >= 0; i--) { const o = j * V + i; let d = WD[o]; if (i < V - 1) d = Math.min(d, WD[o + 1] + 1); if (j < V - 1) { d = Math.min(d, WD[o + V] + 1); if (i < V - 1) d = Math.min(d, WD[o + V + 1] + 1.414); if (i) d = Math.min(d, WD[o + V - 1] + 1.414); } WD[o] = d; }
        const hasWater = WD.some(v => v === 0);
        // pengaruh tajuk pohon & batu dari objek yang ditanam
        const CA = new Float32Array(N), RK = new Float32Array(N);
        const splat = (A, x, z, r, amt) => {
            const gi = (x / size + 0.5) * seg, gj = (z / size + 0.5) * seg, rc = r / cell;
            for (let j = Math.max(0, Math.floor(gj - rc)); j <= Math.min(seg, Math.ceil(gj + rc)); j++) for (let i = Math.max(0, Math.floor(gi - rc)); i <= Math.min(seg, Math.ceil(gi + rc)); i++) { const d = Math.hypot(i - gi, j - gj) / rc; if (d < 1) { const o = j * V + i; A[o] = Math.min(1.5, A[o] + amt * (1 - d * d)); } }
        };
        PLANTS.forEach((P, k) => { if (!P.tree && !P.solid) return; for (const it of FL[k]) { if (P.tree) splat(CA, it.x, it.z, 3.2 + 3.5 * it.s, 0.8); else splat(RK, it.x, it.z, 0.6 + 1.6 * it.s * (P.stamp ? 2.5 : 1), 0.9); } });
        const smp = (A, x, z) => {
            const gx = Math.min(seg - 0.001, Math.max(0, (x / size + 0.5) * seg)), gz = Math.min(seg - 0.001, Math.max(0, (z / size + 0.5) * seg)), i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, o = j * V + i;
            return A[o] * (1 - fx) * (1 - fz) + A[o + 1] * fx * (1 - fz) + A[o + V] * (1 - fx) * fz + A[o + V + 1] * fx * fz;
        };
        const sx = TU.uSun.value.x, sz = TU.uSun.value.z, w = new Float32Array(NL);
        const over = (L, a) => { if (a <= 0) return; a = Math.min(1, a); for (let c = 0; c < NL; c++) w[c] *= 1 - a; w[L] += a; };
        for (let y = 0; y < SPL; y++) for (let x = 0; x < SPL; x++) {
            const wx = (x + 0.5) / SPL * size - size / 2, wz = (y + 0.5) / SPL * size - size / 2, h = heightAt(wx, wz);
            const gx = (heightAt(wx + 0.6, wz) - heightAt(wx - 0.6, wz)) / 1.2, gz = (heightAt(wx, wz + 0.6) - heightAt(wx, wz - 0.6)) / 1.2, g = Math.hypot(gx, gz);
            const gnb = smp(GN, wx, wz), toe = sstep(0.25, 0.7, gnb) * (1 - sstep(0.7, 1.1, g)); // kaki lereng curam
            const conc = concOf(smp(B1, wx, wz) - h, g, gnb), valley = Math.min(2.5, smp(B2, wx, wz) - h) * (1 - toe), alt = (smp(B2, wx, wz) - hmin) / hr;
            const sun = g > 0.05 ? (-gx * sx - gz * sz) / g * Math.min(1, g * 2) : 0; // > 0 menghadap matahari
            const wd = smp(WD, wx, wz) * cell, can = Math.min(1, smp(CA, wx, wz)), rk = Math.min(1, smp(RK, wx, wz)), wet = hasWater ? Math.exp(-wd / 9) : 0;
            const n1 = fbm2(wx / 16 + rs, wz / 16, 3, 7), n2 = noise2(wx / 4.5 + rs, wz / 4.5, 9), n3 = fbm2(wx / 50 + rs, wz / 50, 2, 11), n4 = fbm2(wx / 7, wz / 7 + rs, 3, 23);
            // kelembapan: cekungan, dasar lembah, dekat air & teduh basah; punggung, tempat tinggi & lereng bermatahari kering
            const moist = 0.5 + wet * 1.1 + valley * 0.18 + conc * 0.9 + can * 0.25 - alt * 0.55 - sun * 0.3 + n3 * 0.55 + n2 * 0.1;
            w.fill(0); const dry = Math.min(0.7, sstep(0.75, -0.35, moist) * 0.7 + sstep(0.1, 0.5, n3 * 0.7 + n4 * 0.2) * 0.15); w[0] = 1 - dry; w[1] = dry; // variasi rumput kering berskala lebar (bukan bercak kecil); rumput hijau tetap dominan kecuali di tempat yang sangat kering
            over(8, sstep(-0.1, -0.6, moist) * sstep(0.05, 0.4, n1) * 0.6 + sstep(-0.35, -0.8, conc) * 0.4); // tanah kering retak di punggung / tempat terpanggang matahari
            over(2, sstep(0.38, 0.8, g + n2 * 0.08) * 0.5 + sstep(0.4, 0.65, n1 + n4 * 0.3) * 0.18 * (1 - wet)); // tanah terbuka hanya di lereng yang cukup curam (lereng bukit landai tetap berumput) & bagian aus
            over(6, sstep(0.25, 0.6, conc + n4 * 0.12) * sstep(0.55, 1, moist) * (1 - sstep(0.12, 0.35, g)) * 0.7); // lumpur hanya di cekungan datar yang benar-benar basah
            over(3, toe * sstep(-0.25, 0.35, n2 * 0.6 + n4 * 0.5) * 0.55); over(2, toe * sstep(-0.1, 0.5, n1 + n4 * 0.3) * 0.3); // kaki tebing: reruntuhan kerikil & tanah, bukan lumpur
            if (hasWater) {
                over(6, sstep(1.2, 0.2, wd + n2 * 0.8) * sstep(-0.1, 0.35, n4) * (1 - sstep(0.5, 1.2, g)) * 0.5); // hanya bercak basah tipis
                over(3, sstep(2.4, 0.2, wd + n4 * 1.4) * sstep(-0.15, 0.3, n2 + 0.2) * 0.9); // pita kerikil di garis air
                over(5, sstep(5, 1.5, wd) * sstep(0.3, 0.6, n1 + n2 * 0.3) * (1 - sstep(0.08, 0.25, g)) * 0.7); // gosong pasir kecil di tikungan dalam yang datar
            }
            over(9, sstep(0.65, 1.35, moist + can * 0.3 - sun * 0.4) * sstep(-0.15, 0.45, n3 * 0.7 + n4 * 0.35) * (1 - sstep(0.45, 0.9, g)) * (1 - toe * 0.7) * 0.5); // lumut tipis bertahap: teduh lembap & tepi air, berpola lebar (bukan bercak), tidak di lereng curam
            over(7, sstep(0.3, 0.9, can) * sstep(-0.05, 0.45, n4 + n2 * 0.3) * (1 - wet * 0.8) * 0.6); // serasah daun tipis & berbercak hanya di bawah tajuk yang lebat
            over(2, can * sstep(0.2, 0.6, n2) * 0.35);
            over(3, sstep(0.75, 1.25, g + n2 * 0.15) * 0.9 + rk * sstep(-0.2, 0.3, n4) * 0.8 + sstep(0.6, 0.95, g) * sstep(0.3, 1, -conc) * 0.5); // reruntuhan di kaki tebing & sekitar batu
            over(4, sstep(1.15, 1.9, g + n2 * 0.2 + n1 * 0.25) + sstep(0.75, 0.95, alt + n1 * 0.2) * sstep(0.45, 0.9, g) * 0.8); // batu terbuka di dinding curam / puncak tinggi
            W.set(w, (y * SPL + x) * NL);
        }
        writeSplat();
        if (S.autoPl) { // tanaman mengikuti bacaan tanah yang sama: ilalang di tepi air, pakis & daun lebar di teduh lembap, hamparan bunga di padang bermatahari, gulma kering di punggung terpanggang
            const AK = [0, 1, 2, 3, 4, 10, 11, 12, 6, 17];
            for (const k of AK) { const L = FL[k], n0 = L.length; for (let i = L.length - 1; i >= 0; i--) if (L[i].auto) L.splice(i, 1); if (L.length !== n0) fDirty.add(k); }
            const cnt = {}; AK.forEach(k => { cnt[k] = FL[k].length; }); const step = 1.15, pts = [];
            for (let z = -size / 2 + 2; z < size / 2 - 2; z += step) for (let x = -size / 2 + 2; x < size / 2 - 2; x += step) pts.push(x + (Math.random() - 0.5) * step, z + (Math.random() - 0.5) * step);
            for (let i = pts.length / 2 - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); let t = pts[i * 2]; pts[i * 2] = pts[j * 2]; pts[j * 2] = t; t = pts[i * 2 + 1]; pts[i * 2 + 1] = pts[j * 2 + 1]; pts[j * 2 + 1] = t; }
            const patch = (x, z, sd, sc) => sstep(-0.05, 0.45, fbm2(x / sc + rs + sd, z / sc - sd, 3, 40 + sd)); // tiap jenis tumbuh di hamparannya sendiri
            const wts = new Float32Array(AK.length);
            for (let q = 0; q < pts.length; q += 2) {
                const x = pts[q], z = pts[q + 1], h = heightAt(x, z), wl = wlAt(x, z); if (wl === wl && wl > h - 0.04) continue;
                const gx = (heightAt(x + 0.6, z) - heightAt(x - 0.6, z)) / 1.2, gz = (heightAt(x, z + 0.6) - heightAt(x, z - 0.6)) / 1.2, g = Math.hypot(gx, gz);
                const gnb = smp(GN, x, z), toe = sstep(0.25, 0.7, gnb) * (1 - sstep(0.7, 1.1, g));
                const conc = concOf(smp(B1, x, z) - h, g, gnb), valley = Math.min(2.5, smp(B2, x, z) - h) * (1 - toe), alt = (smp(B2, x, z) - hmin) / hr, sun = g > 0.05 ? (-gx * sx - gz * sz) / g * Math.min(1, g * 2) : 0;
                const wd = smp(WD, x, z) * cell, can = Math.min(1, smp(CA, x, z)), rk = Math.min(1, smp(RK, x, z)), wet = hasWater ? Math.exp(-wd / 9) : 0;
                const moist = 0.5 + wet * 1.1 + valley * 0.18 + conc * 0.9 + can * 0.25 - alt * 0.55 - sun * 0.3 + fbm2(x / 50 + rs, z / 50, 2, 11) * 0.55;
                if (rk > 0.7 || TREE_K.some(k => FL[k].some(t => Math.abs(t.x - x) < 0.9 && Math.abs(t.z - z) < 0.9))) continue; // tidak di dalam batang atau batu
                const flat = 1 - sstep(0.35, 0.8, g), open = 1 - sstep(0.15, 0.5, can), bank = hasWater ? sstep(4, 0.6, wd) : 0;
                wts[0] = 0.5 * bank * flat * patch(x, z, 1, 6);                                                        // ilalang di tepi sungai
                wts[1] = (0.1 * sstep(0.05, 0.3, can) * (1 - sstep(0.5, 0.9, can)) + 0.025 * patch(x, z, 2, 14)) * flat;  // semak di tepi tajuk, beberapa rumpun di tempat terbuka
                wts[2] = 0.32 * sstep(0.2, 0.6, can) * sstep(0.2, 0.7, moist) * patch(x, z, 3, 7);                     // pakis di teduh lembap
                wts[3] = 0.3 * sstep(0.4, -0.25, moist) * open * patch(x, z, 4, 8) * (1 - bank);                       // gulma kering di tanah terpanggang
                wts[4] = 0.6 * open * flat * sstep(-0.3, 0.1, sun) * sstep(0.1, 0.45, moist) * (1 - sstep(1.4, 1.9, moist)) * sstep(0.12, 0.45, fbm2(x / 9 + rs, z / 9, 3, 47)); // hamparan bunga liar di padang bermatahari
                wts[5] = 0.16 * sstep(0.6, 1.1, moist) * Math.max(bank * 0.8, sstep(0.2, 0.5, can)) * patch(x, z, 6, 5); // daun lebar di tempat lembap
                wts[6] = 0.3 * sstep(0.65, 1.05, moist) * (1 - sstep(0.15, 0.35, g)) * open * patch(x, z, 7, 6);      // hamparan semanggi di dataran lembap
                wts[7] = 0.02 * (bank + sstep(0.3, 0.7, can) * sstep(0.6, 1, moist));                                  // batu berlumut di tepi air & teduh
                wts[8] = 0.04 * sstep(0.45, 1, g) + 0.002 + rk * 0.02;                                                 // batu di lereng, sedikit di mana saja
                wts[9] = 0.07 * sstep(0.7, 1.2, g) * patch(x, z, 9, 5);                                                // pecahan batu di reruntuhan
                let T = 0; for (let i = 0; i < wts.length; i++) T += wts[i]; if (Math.random() > Math.min(0.85, T)) continue;
                let r = Math.random() * T, i = 0; while (i < wts.length - 1 && (r -= wts[i]) > 0) i++;
                const k = AK[i], P = PLANTS[k]; if (cnt[k] >= P.max * 0.7) continue;
                const sc = k === 6 ? 0.35 + Math.pow(Math.random(), 2) * 1.1 : k === 17 ? 0.6 + Math.random() * 0.5 : k === 12 ? 0.5 + Math.random() * 0.5 : (k === 1 ? 0.7 : 0.8) + Math.random() * 0.5;
                const vv = 0.85 + Math.random() * 0.3, hue = (Math.random() - 0.5) * 0.12;
                FL[k].push({ x, z, r: Math.random() * 6.283, s: sc, sy: 0.8 + Math.random() * 0.4, tx: Math.random() * 2 - 1, tz: Math.random() * 2 - 1, v: Math.floor(Math.random() * P.variants), c: [vv * (1 + hue), vv, vv * (1 - hue)], auto: 1 }); cnt[k]++; fDirty.add(k);
                if ((k === 4 || k === 11 || k === 3) && Math.random() < 0.6) for (let e = 0; e < 3; e++) { // rumpun
                    const ex = x + (Math.random() - 0.5) * 1.1, ez = z + (Math.random() - 0.5) * 1.1, ew = wlAt(ex, ez); if (ew === ew && ew > heightAt(ex, ez) - 0.04) continue;
                    FL[k].push({ x: ex, z: ez, r: Math.random() * 6.283, s: sc * (0.7 + Math.random() * 0.4), sy: 0.8 + Math.random() * 0.4, tx: Math.random() * 2 - 1, tz: Math.random() * 2 - 1, v: Math.floor(Math.random() * P.variants), c: [vv, vv, vv], auto: 1 }); cnt[k]++;
                }
            }
        }
    }

    /* ---------- bake material PBR prosedural di GPU ---------- */
    const BAKE_FS = `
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
    const ALB = new Uint8Array(TEX * TEX * 4 * NL), NRA = new Uint8Array(TEX * TEX * 4 * NL);
    const BAKED_A = [], BAKED_B = [];
    const frameWait = () => new Promise(r => requestAnimationFrame(() => r()));
    let BAKE_SAFE = (() => { try { return localStorage.getItem('tp_safe') === '1'; } catch (err) { return false; } })();
    // Dipanggang dengan konteks WebGL2 sendiri (tanpa three.js) supaya tidak mengganggu render utama Pandora.
    // Satu program kecil per material & pass (MAT/PASS konstanta), bukan satu shader raksasa berisi 10 material:
    // di Chrome/ANGLE shader raksasa butuh puluhan detik untuk dikompilasi dan memblok halaman (splash macet 0%).
    // Dengan KHR_parallel_shader_compile semua program dikompilasi di latar, thread utama tidak ikut menunggu.
    async function bakeAll(onProgress) {
        const cv = document.createElement('canvas'); cv.width = cv.height = 1;
        const gl = cv.getContext('webgl2', { antialias: false, depth: false, stencil: false, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: false });
        if (!gl) throw new Error('WebGL2 tidak tersedia untuk bake');
        const par = gl.getExtension('KHR_parallel_shader_compile');
        const VS = '#version 300 es\nin vec2 aPos; out vec2 vUv; void main(){ vUv = aPos * .5 + .5; gl_Position = vec4(aPos, 0., 1.); }';
        const fsFor = (L, pass) => '#version 300 es\nprecision highp float; precision highp int;\n#define varying in\n#define gl_FragColor fragColor\nout vec4 fragColor;\n' + (BAKE_SAFE ? '#define ROCK_SIMPLE 1\n' : '')
            + BAKE_FS.replace('uniform int uMat; uniform int uPass;', '').replace(/\buMat\b/g, String(L)).replace(/\buPass\b/g, String(pass));
        const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
        const vs = shader(gl.VERTEX_SHADER, VS);
        const progs = [];
        for (let L = 0; L < NL; L++) for (let p = 0; p < 2; p++) {
            const prog = gl.createProgram(), fs = shader(gl.FRAGMENT_SHADER, fsFor(L, p));
            gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.bindAttribLocation(prog, 0, 'aPos'); gl.linkProgram(prog);
            progs.push({ prog, fs, L, p });
        }
        const ready = pr => !par || gl.getProgramParameter(pr.prog, par.COMPLETION_STATUS_KHR);
        const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, TEX, TEX, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        gl.viewport(0, 0, TEX, TEX); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.enable(gl.SCISSOR_TEST);
        const out = new Uint8Array(TEX * TEX * 4), T = Math.min(TEX, 256);
        try {
            for (let i = 0; i < progs.length; i++) {
                const pr = progs[i];
                while (!ready(pr)) await frameWait(); // tunggu kompilasi latar tanpa memblok
                if (!gl.getProgramParameter(pr.prog, gl.LINK_STATUS)) throw new Error('Shader bake gagal: ' + LAYERS[pr.L].name + ' ' + gl.getShaderInfoLog(pr.fs));
                if (onProgress) onProgress(i / progs.length, LAYERS[pr.L].name);
                gl.useProgram(pr.prog);
                gl.uniform1f(gl.getUniformLocation(pr.prog, 'uTexel'), 1 / TEX);
                gl.uniform1f(gl.getUniformLocation(pr.prog, 'uNK'), NK[pr.L]);
                // Dicicil 256x256 per frame: tiap langkah pendek, jadi editor tetap responsif selama memanggang
                for (let ty = 0; ty < TEX; ty += T) { for (let tx = 0; tx < TEX; tx += T) { gl.scissor(tx, ty, T, T); gl.drawArrays(gl.TRIANGLES, 0, 3); } await frameWait(); }
                gl.readPixels(0, 0, TEX, TEX, gl.RGBA, gl.UNSIGNED_BYTE, out);
                (pr.p ? NRA : ALB).set(out, pr.L * TEX * TEX * 4);
            }
        } finally {
            progs.forEach(pr => { gl.deleteProgram(pr.prog); gl.deleteShader(pr.fs); });
            gl.deleteShader(vs); gl.deleteFramebuffer(fb); gl.deleteTexture(tex); gl.deleteBuffer(buf);
            const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
        }
        // GPU yang menghasilkan material kosong (semua nol) untuk shader batu berat: panggang ulang dengan versi sederhana
        let zero = 0;
        for (let L = 0; L < NL; L++) { let m = 0; const o = L * TEX * TEX * 4; for (let i = 0; i < 4096; i += 4) m += ALB[o + ((i * 61) % (TEX * TEX * 4) & ~3)]; if (m === 0) zero++; }
        if (zero && !BAKE_SAFE) { BAKE_SAFE = true; try { localStorage.setItem('tp_safe', '1'); } catch (err) { /* abaikan */ } return bakeAll(onProgress); }
        keepBaked();
    }
    function keepBaked() { for (let L = 0; L < NL; L++) { const o = L * TEX * TEX * 4, n = TEX * TEX * 4; BAKED_A[L] = ALB.slice(o, o + n); BAKED_B[L] = NRA.slice(o, o + n); } }
    // Cache hasil bake di IndexedDB. Kunci berubah otomatis bila shader material / resolusi berubah.
    const BAKE_KEY = (() => { const src = BAKE_FS + '|' + NK.join(',') + '|' + TEX + (BAKE_SAFE ? '|safe' : ''); let h = 2166136261; for (let i = 0; i < src.length; i++) { h ^= src.charCodeAt(i); h = Math.imul(h, 16777619); } return 'bake-' + TEX + '-' + (h >>> 0).toString(36); })();
    function bakeDB() {
        return new Promise((res, rej) => {
            if (typeof indexedDB === 'undefined') { rej(new Error('no indexedDB')); return; }
            const r = indexedDB.open('pandora-terra-paint', 1);
            r.onupgradeneeded = () => r.result.createObjectStore('bake');
            r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
        });
    }
    async function loadBaked() {
        try {
            const db = await bakeDB();
            const v = await new Promise(res => { const q = db.transaction('bake', 'readonly').objectStore('bake').get(BAKE_KEY); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); });
            db.close();
            if (!v || !v.a || !v.b || v.a.length !== ALB.length || v.b.length !== NRA.length) return false;
            ALB.set(v.a); NRA.set(v.b); keepBaked();
            return true;
        } catch (err) { return false; }
    }
    async function saveBaked() {
        try {
            const db = await bakeDB(), tx = db.transaction('bake', 'readwrite'), st = tx.objectStore('bake');
            st.clear(); st.put({ a: ALB, b: NRA }, BAKE_KEY); // disalin saat put, aman dipakai lagi
            tx.oncomplete = () => db.close();
        } catch (err) { /* tanpa cache: pembukaan berikutnya memanggang lagi */ }
    }
    const mkArr = d => {
        const t = new THREE.DataTexture2DArray(d, TEX, TEX, NL);
        t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
        t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t;
    };
    const texA = mkArr(ALB), texB = mkArr(NRA);

    /* ---------- material landscape (dipasang ke groundMat oleh terrain.js) ---------- */
    const TU = {
        uAlbH: { value: texA }, uNRA: { value: texB }, uSplat0: { value: splat0 }, uSplat1: { value: splat1 }, uSplat2: { value: splat2 },
        uRut: { value: rutTex }, uRutE: { value: 1 / RUT }, uLod: { value: Q.lod }, uSun: { value: new THREE.Vector3(0.5, 0.8, 0.3).normalize() },
        uScale: { value: LAYERS.map(l => l.scale) }, uTop: { value: [0, 0.05, 0, 0.25, 0.1, 0, 0, 0.75, 0.05, 0.08] }, uNStr: { value: LAYERS.map(l => l.n) },
        uSize: { value: groundSize }, uTerraReady: { value: 0 },
        uHB: { value: S.hblend }, uNMul: { value: S.nmul }, uMacro: { value: S.macro },
        uBrush: { value: new THREE.Vector4(0, 0, 6, 0.5) }, uBrushOn: { value: 0 }, uBrushCol: { value: new THREE.Color(1, 0.62, 0.22) }
    };
    TP.uniforms = TU;
    const TERRAIN_PARS = `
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
    TP.TERRAIN_PARS = TERRAIN_PARS;
    // Dipanggil dari groundMat.onBeforeCompile (terrain.js) pada shader MeshStandardMaterial
    TP.patchGroundShader = function (sh) {
        Object.assign(sh.uniforms, TU);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix*vec4(transformed,1.0)).xyz; vWNrm = normalize(mat3(modelMatrix)*objectNormal);');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + (Q.lite ? '#define TP_LITE\n' : '') + TERRAIN_PARS)
            .replace('#include <map_fragment>', `
                #ifdef USE_COLOR
                    terrainSample(vColor.rgb);
                #else
                    terrainSample(vec3(.63,.6,.55));
                #endif
                diffuseColor.rgb = gAlb;`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
            .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gEmis;')
            .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= mix(1.0, gAO, .85); reflectedLight.directDiffuse *= mix(1.0, gAO, .4)*gSh; reflectedLight.directSpecular *= mix(1.0, gAO, .5)*gSh;');
    };

    /* ---------- rumput 3D ---------- */
    const GN = 90000; let GR = Q.gr;
    // NB helai per rumpun, segs ruas per helai, wMul pelebar helai (versi LOD: lebih sedikit helai, sedikit lebih lebar)
    const makeBladeGeo = (NB, segs, wMul) => {
        const p = [], uv = [], n = [], ix = [], col = [];
        for (let bI = 0; bI < NB; bI++) {
            const a = bI / NB * 6.283 + Math.random() * 0.8, ox = Math.cos(a) * 0.035 * Math.random(), oz = Math.sin(a) * 0.035 * Math.random();
            const ya = Math.random() * 6.283, cx = Math.cos(ya), cz = Math.sin(ya), lean = 0.12 + Math.random() * 0.35, L = 0.65 + Math.random() * 0.45, w0 = (0.009 + Math.random() * 0.006) * wMul;
            const lx = Math.cos(a), lz = Math.sin(a), base = p.length / 3, tint = [0.85 + Math.random() * 0.3, 0.9 + Math.random() * 0.2, 0.8 + Math.random() * 0.3];
            for (let k = 0; k <= segs; k++) {
                const y = k / segs, w = w0 * Math.pow(1 - y, 0.8) + 0.0008, bend = lean * y * y;
                const px = ox + lx * bend, pz = oz + lz * bend, py = y * L * (1 - lean * 0.35 * y);
                p.push(px - cx * w, py, pz - cz * w, px + cx * w, py, pz + cz * w); uv.push(0, y, 1, y); n.push(0, 1, 0, 0, 1, 0); col.push(...tint, ...tint);
            }
            for (let k = 0; k < segs; k++) { const q = base + k * 2; ix.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(ix); return g;
    };
    const bladeGeo = makeBladeGeo(5, 3, 1), bladeGeoLow = makeBladeGeo(3, 2, 1.45); // LOD: 12 segitiga (dekat 30)
    const GU = { uTime: { value: 0 } };
    // Interaksi tanaman: titik dorong dari karakter (.xy = posisi xz, .z = waktu, .w = jari-jari badan). Semak & bunga
    // di sekitarnya rebah menjauhi badan, tetap agak rebah sebentar di jejak yang dilewati, lalu pelan tegak kembali.
    const PUSH_N = 12, PUSH_U = { uPush: { value: Array.from({ length: PUSH_N }, () => new THREE.Vector4(0, 0, -99, 0)) } };
    // GLSL bersama (juga dipakai pakis fern-manager lewat window.PandoraPlantPush). Butuh: mat4 pIM (model*instans),
    // vec3 pIP (pangkal di dunia), uniform uPush[12], uPushT (waktu), uBendK (sudut maks); mengubah 'transformed'.
    // Kekuatan = MAKSIMUM antar titik (bukan jumlah): titik jejak baru yang muncul tepat di posisi badan tidak
    // menambah tekukan mendadak, dan titik tua hilang hanya setelah pulihnya selesai -> gerak tanpa patah.
    const PUSH_GLSL = `if (uBendK > 0.) { vec2 pv = vec2(0.); float pm = 0.;
      for (int i = 0; i < 12; i++) { vec4 Q = uPush[i]; if (Q.w <= 0.) continue; float age = max(uPushT - Q.z, 0.); if (age > 2.8) continue;
       vec2 dv = pIP.xz - Q.xy; float d = length(dv), f = 1. - smoothstep(Q.w*.5, Q.w*1.8, d); if (f <= 0.) continue;
       f = f*f*(3. - 2.*f);
       float rec = smoothstep(2.8, .25, age); rec = rec*rec*(3. - 2.*rec); // tegak lagi perlahan (ease in-out)
       float m = f*rec; pm = max(pm, m); pv += dv/max(d, .08)*m*m; }
      float pl = length(pv);
      if (pl > 1e-5 && pm > 1e-3) { float th = pm*uBendK; vec2 dw = pv/pl;
       vec3 ld = vec3(dw.x, 0., dw.y)*mat3(pIM); vec2 ln = normalize(ld.xz + vec2(1e-5)); // arah dunia -> ruang lokal instans
       float sy = length(pIM[1].xyz), y = max(transformed.y, 0.), tv = th*y/(y + .12/max(sy, 1e-3)), c = cos(tv), sn = sin(tv), a = dot(transformed.xz, ln); // pangkal tetap tertanam
       float a2 = a*c + y*sn, y2 = y*c - a*sn*.4;
       transformed.xz += ln*(a2 - a); transformed.y += y2 - y; } }`;
    const PUSH_PARS = 'uniform vec4 uPush[12]; uniform float uPushT; uniform float uBendK; ';
    window.PandoraPlantPush = { uPush: PUSH_U.uPush, uPushT: GU.uTime, glsl: PUSH_GLSL, pars: PUSH_PARS };
    const PLANT_BEND = { reed: 1.0, bush: 0.45, fern: 0.8, weed: 0.9, flower: 1.05, broadleaf: 0.75, clover: 0.55 }; // sudut rebah maks (rad) per jenis
    // Normal bilah dari turunan layar (dFdx/dFdy) berubah-ubah per 2x2 piksel. Bilah jauh lebih tipis dari 1 piksel
    // (terutama di HP dengan resolusi render rendah tanpa MSAA), jadi cahayanya berkedip dan berbintik. Makin jauh,
    // normal makin condong ke atas (hamparan rumput tersorot rata) -> bintik & kesan "sharpen" hilang, dekat tetap detail.
    const BLADE_N = `{ vec3 fn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); if(dot(fn, vViewPosition) > 0.) fn = -fn;
 vec3 upv = normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz); float gk = smoothstep(1.5, 11., length(vViewPosition));
 normal = normalize(mix(fn, upv, mix(.38, .92, gk))); }`;
    const gMat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, vertexColors: true, roughness: 0.8, metalness: 0 });
    gMat.customProgramCacheKey = () => 'terraGrass_v3';
    gMat.onBeforeCompile = sh => {
        sh.uniforms.uTime = GU.uTime; sh.uniforms.uTpFade = fadeG;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying float vH; ' + FADE_GLSL_PARS)
            .replace('#include <begin_vertex>', `vec3 transformed = vec3(position); vH = position.y; ${FADE_GLSL}
  vec3 ip = vec3(instanceMatrix[3]); float ph = uTime*1.7 + ip.x*.13 + ip.z*.09;
  float sw = (sin(ph)*.55 + sin(ph*2.7+ip.x*.7)*.2)*.18 + .22;
  float yy = position.y*position.y; transformed.z += sw*yy; transformed.x += sin(ph*.7+ip.z)*.06*yy;`);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH;')
            .replace('#include <color_fragment>', '#include <color_fragment>\n{ float gd = smoothstep(2., 14., length(vViewPosition)); // jauh: kontras pangkal gelap vs ujung terang diredam (bintik terang-gelap antar piksel)\n diffuseColor.rgb = mix(diffuseColor.rgb*mix(.38, .62, gd), diffuseColor.rgb*mix(1.02, .92, gd) + vec3(.02,.018,0.), smoothstep(0.,.8,vH)); }')
            .replace('#include <normal_fragment_maps>', BLADE_N)
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb*vH*vH*.05;');
    };
    // Ribuan instance: jangan ikut raycast seleksi editor (klik akan sangat lambat)
    const noRay = () => {};
    /* ---------- sebaran kecil per petak ----------
     * Rumput, daun kering, dan kerikil dipecah per petak dunia SCAT_CHUNK m. Tiap petak satu InstancedMesh dengan bola
     * pembatas petaknya sendiri, jadi Three membuang petak di luar pandangan (di belakang / samping kamera) di setiap
     * pass (layar, pantulan air), dan cullPlants menyembunyikan petak yang tertutup bukit. Dulu satu mesh raksasa
     * tanpa culling menggambar seluruh lingkaran di sekitar pemain, termasuk yang tidak terlihat sama sekali. */
    const SCAT_CHUNK = 12;
    let occDirty = true; // isi petak berubah: uji tertutup-bukit perlu diulang
    function makeScatter(name, geo, mat) {
        if (!geo.boundingSphere) geo.computeBoundingSphere();
        const group = new THREE.Group(); group.name = name; scene.add(group);
        return { name, geo, mat, group, live: new Map(), free: [], freeGeo: [], reach: geo.boundingSphere.center.length() + geo.boundingSphere.radius };
    }
    function scatterGeo(sc) { // pembungkus geometri: buffer verteks dipakai bersama, bola pembatas milik petak
        if (sc.freeGeo.length) return sc.freeGeo.pop();
        const g = new THREE.BufferGeometry(); g.index = sc.geo.index;
        for (const a in sc.geo.attributes) g.setAttribute(a, sc.geo.attributes[a]);
        g.boundingSphere = new THREE.Sphere(); return g;
    }
    function scatterMesh(sc, key, need) {
        let m = sc.live.get(key);
        if (m && m.instanceMatrix.count >= need) return m;
        if (m) { sc.live.delete(key); sc.group.remove(m); sc.freeGeo.push(m.userData.hiGeo || m.geometry); m.dispose(); m = null; }
        for (let i = sc.free.length - 1; i >= 0; i--) if (sc.free[i].instanceMatrix.count >= need) { m = sc.free.splice(i, 1)[0]; break; }
        if (!m) {
            const cap = Math.ceil(need / 256) * 256;
            m = new THREE.InstancedMesh(scatterGeo(sc), sc.mat, cap);
            // Hemat suhu GPU: rumput & daun kering kecil tidak perlu membaca PCF shadow map per piksel
            m.name = sc.name + '_chunk'; m.raycast = noRay; m.receiveShadow = (sc.name !== 'TerraGrass3D' && sc.name !== 'TerraLeafLitter3D'); m.castShadow = false;
            m.frustumCulled = true; // InstancedMesh r128 bawaannya false: tanpa ini petak di belakang kamera tetap digambar
            m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
            sc.group.add(m);
        }
        sc.live.set(key, m); m.visible = true;
        return m;
    }
    const _scatGroups = new Map();
    function commitScatter(sc, st) {
        const n = st.n, M = st.mat, C = st.col, G = _scatGroups; G.clear();
        for (let i = 0; i < n; i++) {
            const k = (Math.floor(M[i * 16 + 12] / SCAT_CHUNK) + 32768) * 65536 + (Math.floor(M[i * 16 + 14] / SCAT_CHUNK) + 32768);
            let a = G.get(k); if (!a) G.set(k, a = []); a.push(i);
        }
        for (const [k, m] of sc.live) if (!G.has(k)) { sc.live.delete(k); m.count = 0; m.visible = false; sc.free.push(m); }
        for (const [k, idx] of G) {
            const m = scatterMesh(sc, k, idx.length), A = m.instanceMatrix.array, CC = m.instanceColor.array;
            let y0 = Infinity, y1 = -Infinity, sMax = 0;
            for (let j = 0; j < idx.length; j++) {
                const i = idx[j], o = i * 16;
                A.set(M.subarray(o, o + 16), j * 16); CC[j * 3] = C[i * 3]; CC[j * 3 + 1] = C[i * 3 + 1]; CC[j * 3 + 2] = C[i * 3 + 2];
                const y = M[o + 13]; if (y < y0) y0 = y; if (y > y1) y1 = y;
                const s = Math.max(M[o] * M[o] + M[o + 1] * M[o + 1] + M[o + 2] * M[o + 2], M[o + 4] * M[o + 4] + M[o + 5] * M[o + 5] + M[o + 6] * M[o + 6], M[o + 8] * M[o + 8] + M[o + 9] * M[o + 9] + M[o + 10] * M[o + 10]);
                if (s > sMax) sMax = s;
            }
            m.count = idx.length; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true;
            const ix = Math.floor(k / 65536) - 32768, iz = (k % 65536) - 32768, ext = sc.reach * Math.sqrt(sMax) + 1.8; // +goyang angin & daun terbang
            const bs = m.geometry.boundingSphere;
            bs.center.set((ix + 0.5) * SCAT_CHUNK, (y0 + y1) * 0.5, (iz + 0.5) * SCAT_CHUNK);
            bs.radius = Math.hypot(SCAT_CHUNK * 0.7072, (y1 - y0) * 0.5) + ext;
            m.userData.top = y1 + ext; m.userData.ix = ix; m.userData.iz = iz; m.userData.nwVer = -1;
        }
        occDirty = true;
    }
    // Garis pandang (a -> b) terhalang tanah? Satu sampel garis yang berada di bawah permukaan berarti garis menembus
    // bukit. Ujung dekat target dilewati (objek berdiri di tanah itu sendiri) dan ada margin: ragu = dianggap terlihat.
    function terrainBlocks(ax, ay, az, bx, by, bz) {
        const dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dz);
        if (L < 10) return false;
        const n = Math.min(48, Math.ceil(L / 1.5)), tEnd = 1 - 3 / L;
        for (let s = 1; s < n; s++) {
            const t = s / n; if (t > tEnd) break;
            if (heightAt(ax + dx * t, az + dz * t) > ay + dy * t + 0.4) return true;
        }
        return false;
    }
    // Kamera di bawah / menempel tanah (tabrakan kamera, editor): uji tertutup-bukit tidak dapat dipercaya
    const occlusionUsable = (x, y, z) => TP.occlusion !== false && TP.perfOff !== true && y > heightAt(x, z) + 0.3; // TerraPaint.occlusion = false: matikan (uji A/B)
    function lodGeo(sc, m, d) { // petak jauh memakai geometri sederhana (bola pembatas tetap milik petak)
        const u = m.userData, far = d > sc.lowDist();
        if (!u.hiGeo) u.hiGeo = m.geometry;
        if (far && !u.loGeo) { const g = new THREE.BufferGeometry(); g.index = sc.lowGeo.index; for (const a in sc.lowGeo.attributes) g.setAttribute(a, sc.lowGeo.attributes[a]); g.boundingSphere = u.hiGeo.boundingSphere; u.loGeo = g; }
        m.geometry = far ? u.loGeo : u.hiGeo;
    }
    function occludeScatter(sc, cx, cy, cz, occ) {
        const h = SCAT_CHUNK * 0.5, off = TP.perfOff === true;
        for (const m of sc.live.values()) {
            m.frustumCulled = !off;
            if (off) { m.visible = true; if (sc.lowGeo) lodGeo(sc, m, 0); continue; }
            const bs = m.geometry.boundingSphere, x = bs.center.x, z = bs.center.z, d = Math.hypot(x - cx, z - cz);
            if (sc.lowGeo) lodGeo(sc, m, Math.max(0, d - SCAT_CHUNK * 0.71)); // jarak ke titik petak terdekat
            if (!occ || d < SCAT_CHUNK * 1.5) { m.visible = true; continue; }
            const top = m.userData.top + d * 0.03; // margin melebar dengan jarak: menutup gerak kamera sebelum dihitung ulang
            m.visible = !(terrainBlocks(cx, cy, cz, x, top, z) && terrainBlocks(cx, cy, cz, x - h, top, z - h) && terrainBlocks(cx, cy, cz, x + h, top, z - h) &&
                terrainBlocks(cx, cy, cz, x - h, top, z + h) && terrainBlocks(cx, cy, cz, x + h, top, z + h));
        }
    }
    const grassSc = makeScatter('TerraGrass3D', bladeGeo, gMat);
    grassSc.lowGeo = bladeGeoLow; grassSc.lowDist = () => Q.lite ? 8 : 15;
    const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
    const _flip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI);
    const grassCenter = new THREE.Vector3(1e9, 0, 0); let grassCamD = 0;
    const focus = new THREE.Vector3();
    function getFocus() {
        // Pemanggangan bayangan (js/core/baked-shadow.js) membangun tanaman per petak map, bukan di sekitar pemain
        if (TP.focusOverride) return focus.copy(TP.focusOverride);
        const pc = window.wolfCharacter, playerObj = pc && (pc.root || (pc.isObject3D ? pc : null));
        if (typeof isPlayMode !== 'undefined' && isPlayMode && playerObj) focus.copy(playerObj.position);
        else if (typeof controls !== 'undefined' && controls && controls.target) focus.copy(controls.target);
        else focus.set(0, 0, 0);
        return focus;
    }
    function focusCamDist() {
        if (typeof isPlayMode !== 'undefined' && isPlayMode) return 10; // kamera orang ketiga: rumput penuh di sekitar pemain
        return camera.position.distanceTo(getFocus());
    }
    const sIdx = (x, z) => { const sx = Math.min(SPL - 1, Math.max(0, Math.floor(wToS(x)))), sz = Math.min(SPL - 1, Math.max(0, Math.floor(wToS(z)))); return sz * SPL + sx; };
    const rIdx = (x, z) => { const s = SIZE(); return Math.min(RUT - 1, Math.max(0, Math.floor((z / s + 0.5) * RUT))) * RUT + Math.min(RUT - 1, Math.max(0, Math.floor((x / s + 0.5) * RUT))); };
    /* Sebaran objek kecil (rumput, daun kering, kerikil) TETAP di dunia:
     * dunia dibagi grid sel, tiap sel punya angka acak sendiri dari hash koordinat selnya. Saat pemain / kamera
     * bergeser, sel yang sama menghasilkan objek yang sama di tempat yang sama; hanya sel di tepi yang masuk/keluar.
     * Area dipasang lebih lebar (SCATTER_MARGIN) dari jarak fade, dan fade jarak dihitung di shader dari posisi
     * fokus saat ini, jadi tidak ada objek yang meloncat, berganti, atau berkedip saat berjalan / berlari. */
    const SCATTER_MARGIN = 10;  // > ambang pasang ulang (6 m) + jarak tempuh selama penempatan dicicil
    const PLACE_STEP = 6;       // pasang ulang setelah fokus bergeser sejauh ini
    const PLACE_BUDGET_MS = MOBILE ? 2.5 : 4;  // waktu penempatan per frame: tidak pernah memblok satu frame panjang
    let jobDeadline = Infinity;
    // Sel diperiksa per cincin persegi dari sel pusat ke luar (tanpa sorting): bila batas jumlah tercapai,
    // yang terpotong adalah yang terjauh, dan urutannya stabil. Dicicil: yield bila jatah waktu frame habis.
    function* scatterIter(cx, cz, R, budget, seed, fn) {
        let c = Math.sqrt(Math.PI * R * R / Math.max(1, budget));
        c = Math.pow(1.2, Math.round(Math.log(c) / Math.log(1.2))); // ukuran sel dibulatkan: pola tidak berubah tiap sedikit zoom
        const cix = Math.floor(cx / c), ciz = Math.floor(cz / c), rings = Math.ceil(R / c) + 1, R2 = R * R;
        let k = 0;
        for (let ring = 0; ring <= rings; ring++) {
            for (let iz = ciz - ring; iz <= ciz + ring; iz++) {
                const edge = iz === ciz - ring || iz === ciz + ring, step = edge || ring === 0 ? 1 : 2 * ring;
                for (let ix = cix - ring; ix <= cix + ring; ix += step) {
                    const x = (ix + hsh(ix, iz, seed)) * c, z = (iz + hsh(ix, iz, seed + 1)) * c;
                    const d2 = (x - cx) * (x - cx) + (z - cz) * (z - cz);
                    if (d2 <= R2 && fn(x, z, Math.sqrt(d2), j => hsh(ix, iz, seed + 2 + j))) return;
                    if ((++k & 127) === 0 && performance.now() > jobDeadline) yield;
                }
            }
        }
    }
    // Fade jarak di shader: objek mengecil halus mendekati tepi, mengikuti fokus tiap frame
    const FADE_GLSL_PARS = 'uniform vec4 uTpFade;';
    const FADE_GLSL = '{ float tpFd = 1. - smoothstep(uTpFade.z, uTpFade.w, distance(vec3(instanceMatrix[3]).xz, uTpFade.xy)); transformed *= tpFd; }';
    const fadeG = { value: new THREE.Vector4(0, 0, 1e5, 2e5) }, fadeL = { value: new THREE.Vector4(0, 0, 1e5, 2e5) }, fadeP = { value: new THREE.Vector4(0, 0, 1e5, 2e5) };
    // Hasil penempatan ditulis ke buffer cadangan, lalu disalin sekaligus saat selesai (yang tampil tetap utuh)
    const stages = {};
    function stageFor(sc, cap) {
        cap = Math.max(1, Math.ceil(cap / 10000) * 10000);
        let st = stages[sc.name];
        if (!st || st.mat.length < cap * 16) st = stages[sc.name] = { mat: new Float32Array(cap * 16), col: new Float32Array(cap * 3), n: 0 };
        st.n = 0;
        return st;
    }
    function stagePut(st) { _m.compose(_p, _q, _s).toArray(st.mat, st.n * 16); _c.toArray(st.col, st.n * 3); st.n++; }
    function commit(sc, st, fade, inner, outer) {
        commitScatter(sc, st);
        if (fade) { fade.value.z = inner; fade.value.w = outer; }
    }
    let placeJob = null;
    function* placeAllGen(cx, cz, camD) {
        yield* litterGen(cx, cz, camD);
        yield* pebbleGen(cx, cz, camD);
        yield* grassGen(cx, cz, camD);
    }
    function runPlaceJob(budgetMs) {
        if (!placeJob) return;
        jobDeadline = performance.now() + budgetMs;
        try { if (placeJob.next().done) placeJob = null; }
        finally { jobDeadline = Infinity; }
    }
    // sync: selesaikan sekarang juga (memuat map, setelah undo); selain itu dicicil oleh frame()
    function placeGrass(sync) {
        if (!TP.ready) return;
        const f = getFocus();
        grassCenter.set(f.x, 0, f.z); grassCamD = focusCamDist();
        placeJob = placeAllGen(f.x, f.z, grassCamD);
        if (sync === true) runPlaceJob(Infinity);
    }
    function* grassGen(cx, cz, camD) {
        const R = Q.gr * S.grng * Math.min(1.8, Math.max(1, camD / 22));
        const RP = R + SCATTER_MARGIN, area = (RP * RP) / (R * R);
        const max = !S.grass || camD > 90 * Math.max(1, S.grng) ? 0 : Math.floor(Q.grass * S.gdens * S.grng * S.grng * (MOBILE ? 0.28 : 0.4) * area);
        const st = stageFor(grassSc, max);
        if (max) yield* scatterIter(cx, cz, RP, max * 1.7, 101, (x, z, rr, r) => {
            if (!inMap(x, z, 1)) return false;
            const si = sIdx(x, z), o = si * NL;
            const om = OM[0][si] / 255, wm = W[o + 9], wg = Math.max(W[o], om * 0.7) + wm * 0.22, wd = Math.max(W[o + 1], om * 0.3), wt = wg + wd; // lumut: rumput tipis menembus
            if (wt <= 0.03) return false;
            if (r(0) > wt * 1.15 - 0.1) return false;
            if (RM[rIdx(x, z)] < 116) return false;
            const clump = sstep(-0.25, 0.35, noise2(x / 2.5, z / 2.5, 5));
            if (r(1) > 0.35 + 0.65 * clump) return false;
            const gx = heightAt(x + 0.4, z) - heightAt(x - 0.4, z), gz = heightAt(x, z + 0.4) - heightAt(x, z - 0.4);
            if (gx * gx + gz * gz > 0.5) return false;
            const hgt = (0.18 + r(2) * 0.4) * (0.5 + 0.9 * clump) * (0.35 + 0.65 * Math.min(1, wt)) * (wm > 0.3 ? 0.7 : 1);
            if (hgt < 0.05) return false;
            _p.set(x, heightAt(x, z) - 0.02, z);
            _e.set((r(3) - 0.5) * 0.5, r(4) * 6.2832, (r(5) - 0.5) * 0.5); _q.setFromEuler(_e);
            const rc = r(6), dry = r(7) < wd / Math.max(wt, 1e-4);
            const wsc = (0.8 + r(8) * 0.6) * (0.75 + 0.25 * Math.min(2, S.gh)); _s.set(wsc, hgt * (dry ? 1.45 : 1.05) * S.gh, wsc);
            if (dry) setSRGB(_c, 0.46 + rc * 0.12, 0.38 + rc * 0.1, 0.21 + rc * 0.06);
            else if (rc > 0.86) setSRGB(_c, 0.42 + rc * 0.06, 0.43, 0.18);
            else setSRGB(_c, 0.15 + rc * 0.14, 0.27 + rc * 0.14, 0.06 + rc * 0.04);
            stagePut(st);
            return st.n >= max;
        });
        commit(grassSc, st, fadeG, R * 0.4, R);
    }
    /* ---------- daun kering 3D (layer "Daun kering") ---------- */
    const LN = 26000;
    const litterGeo = (() => {
        const R = 6, C = 2, p = [], c = [], ix = [];
        for (let i = 0; i <= R; i++) {
            const t = i / R, w = Math.sin(Math.PI * Math.pow(t, 0.8)) * 0.26 + 0.004, z = t - 0.5;
            for (let j = -C; j <= C; j++) {
                const u = j / C, x = u * w, y = 0.11 * u * u + 0.07 * Math.sin(t * Math.PI) - 0.05 * t * t + (j === 0 ? -0.012 : 0);
                p.push(x, y, z); const sh = (j === 0 ? 0.78 : 1) * (0.82 + 0.18 * Math.abs(u)) * (t > 0.85 ? 0.85 : 1); c.push(sh, sh, sh);
            }
        }
        const Wd = 2 * C + 1; for (let i = 0; i < R; i++) for (let j = 0; j < Wd - 1; j++) { const a = i * Wd + j; ix.push(a, a + Wd, a + 1, a + 1, a + Wd, a + Wd + 1); }
        const b = p.length / 3; p.push(-0.008, 0, -0.5, 0.008, 0, -0.5, 0, -0.01, -0.62); c.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.4, 0.4, 0.4); ix.push(b, b + 2, b + 1);
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
    })();
    const lMat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, vertexColors: true, roughness: 0.92, metalness: 0 });
    lMat.customProgramCacheKey = () => 'terraLitter_v2';
    lMat.onBeforeCompile = sh => {
        sh.uniforms.uTime = GU.uTime; sh.uniforms.uTpFade = fadeL;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; varying float vFade; ' + FADE_GLSL_PARS)
            .replace('#include <begin_vertex>', `vec3 transformed = vec3(position); vFade = 1.; ${FADE_GLSL}
  vec3 ip = vec3(instanceMatrix[3]); float hsh = fract(sin(dot(ip.xz, vec2(12.9898,78.233)))*43758.5453);
  float gust = .5 + .5*sin(uTime*.6 + ip.x*.05 + ip.z*.03);
  float amp = (hsh > .7 ? .9 : .25)*gust; float ph = uTime*(5. + hsh*4.) + hsh*40.;
  float edge = abs(position.x)*3. + max(position.z+.1, 0.)*1.2;
  transformed.y += sin(ph)*amp*.09*edge; transformed.x += cos(ph*1.3)*amp*.03*edge;`)
            .replace('#include <project_vertex>', `vec4 mvPosition = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  #endif
  { vec3 ip2 = vec3(instanceMatrix[3]); float h2 = fract(sin(dot(ip2.xz, vec2(39.3468,11.135)))*24634.6345);
    if(h2 > .965){ float cyc = fract(uTime*(.05 + .05*h2) + h2*17.); float d = cyc*1.6;
     mvPosition.xyz += vec3(d, abs(sin(cyc*18.85))*.05*(1.-cyc), d*.35);
     vFade = smoothstep(0.,.12,cyc)*(1.-smoothstep(.85,1.,cyc)); mvPosition.xyz = mix(ip2, mvPosition.xyz, vFade); } }
  mvPosition = modelViewMatrix * mvPosition; gl_Position = projectionMatrix * mvPosition;`);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFade;')
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb*.05;');
    };
    const litterSc = makeScatter('TerraLeafLitter3D', litterGeo, lMat);
    const LEAFPAL = [[0.55, 0.33, 0.14], [0.62, 0.42, 0.18], [0.45, 0.27, 0.12], [0.7, 0.52, 0.26], [0.38, 0.25, 0.14], [0.5, 0.4, 0.22], [0.58, 0.24, 0.1]];
    const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
    const lin = c => c.map(v => Math.pow(v, 2.2));

    function chunkGeo(det = 0) {
        const g = new THREE.IcosahedronGeometry(1, det), p = g.attributes.position, sd = Math.random() * 50, q = new THREE.Vector3();
        const cuts = Array.from({ length: 4 }, () => ({ n: new THREE.Vector3(rnd(-1, 1), rnd(-0.2, 1), rnd(-1, 1)).normalize(), d: rnd(0.45, 0.8) }));
        for (let i = 0; i < p.count; i++) {
            q.fromBufferAttribute(p, i); q.multiplyScalar(1 + noise2(q.x * 2 + sd, q.y * 2 + q.z * 2, 3) * 0.25);
            for (const c of cuts) { const e = q.dot(c.n) - c.d; if (e > 0) q.addScaledVector(c.n, -e); }
            p.setXYZ(i, q.x, q.y * 0.65, q.z);
        }
        g.computeVertexNormals(); return g;
    }
    const PN = 20000, pebbleGeo = chunkGeo(1);
    const pMat = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0 });
    pMat.customProgramCacheKey = () => 'terraPebble_v2';
    pMat.onBeforeCompile = sh => {
        sh.uniforms.uTpFade = fadeP;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + FADE_GLSL_PARS)
            .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + FADE_GLSL);
    };
    const pebbleSc = makeScatter('TerraPebbles3D', pebbleGeo, pMat);
    pebbleSc.lowGeo = chunkGeo(0); pebbleSc.lowDist = () => Q.lite ? 0 : 8; // kerikil 3-11 cm: 20 segitiga cukup kecuali dari dekat (80); mode ringan selalu 20
    function* pebbleGen(cx, cz, camD) {
        const st = stageFor(pebbleSc, PN);
        const PR = Math.max(9, Q.gr * 0.7) * Math.min(1.5, Math.max(1, camD / 22)), RP = PR + SCATTER_MARGIN;
        const max = camD > 70 ? 0 : Math.min(PN, Math.floor(Q.grass * (MOBILE ? 0.12 : 0.2) * (Q.lite ? 0.6 : 1) * (RP * RP) / (PR * PR)));
        if (max) yield* scatterIter(cx, cz, RP, max * 2, 202, (x, z, rr, r) => {
            if (!inMap(x, z, 1)) return false;
            const si = sIdx(x, z), o = si * NL;
            const wg = Math.max(W[o + 3] + W[o + 4] * 0.35 + W[o + 8] * 0.15, OM[2][si] / 255); if (r(0) > wg * 1.2 - 0.1) return false;
            const s = (0.025 + 0.09 * Math.pow(r(1), 2.4)) * (W[o + 4] > 0.5 ? 1.6 : 1);
            _p.set(x, heightAt(x, z) + s * 0.1, z); _e.set(r(2) - 0.5, r(3) * 6.283, r(4) - 0.5, 'XYZ'); _q.setFromEuler(_e);
            _s.set(s * (0.8 + r(5) * 0.5), s * (0.55 + r(6) * 0.45), s * (0.7 + r(7) * 0.4));
            const t = r(8), u = r(9), c = t < 0.55 ? mixc([0.42, 0.37, 0.31], [0.62, 0.55, 0.46], u) : t < 0.85 ? mixc([0.5, 0.4, 0.29], [0.68, 0.55, 0.39], u) : [0.42, 0.4, 0.38];
            setSRGB(_c, c[0], c[1], c[2]); stagePut(st);
            return st.n >= max;
        });
        commit(pebbleSc, st, fadeP, PR * 0.55, PR);
    }
    // Cek kepadatan kerikil di koordinat dunia (x, z) untuk fitur ambil & lempar kerikil
    TP.pebbleWeightAt = (x, z) => {
        if (!TP.ready || !W || !OM || !inMap(x, z, 1)) return 0;
        const si = sIdx(x, z), o = si * NL;
        return Math.max((W[o + 3] || 0) + (W[o + 4] || 0) * 0.35 + (W[o + 8] || 0) * 0.15, (OM[2] && OM[2][si] ? OM[2][si] / 255 : 0));
    };
    // Cek apakah kaki karakter benar-benar menapak langsung di atas kerikil 3D (TerraPebbles3D)
    TP.hasPebbleAtFoot = (x, y, z, radius = 0.34) => {
        if (!TP.ready || !inMap(x, z, 1)) return false;
        const r2 = radius * radius;
        if (pebbleSc && pebbleSc.live && pebbleSc.live.size > 0) {
            for (const m of pebbleSc.live.values()) {
                if (!m || !m.visible || !m.count) continue;
                const bs = m.geometry && m.geometry.boundingSphere;
                if (bs && bs.radius > 0) {
                    const dx = x - bs.center.x, dz = z - bs.center.z;
                    const lim = bs.radius + radius + 0.5;
                    if (dx * dx + dz * dz > lim * lim) continue;
                }
                const arr = m.instanceMatrix && m.instanceMatrix.array;
                if (!arr) continue;
                for (let i = 0, n = m.count; i < n; i++) {
                    const o = i * 16;
                    const dx = arr[o + 12] - x, dz = arr[o + 14] - z;
                    if (dx * dx + dz * dz <= r2 && Math.abs(arr[o + 13] - y) <= 0.45) return true;
                }
            }
            return false;
        }
        return TP.pebbleWeightAt(x, z) >= 0.45 && Math.abs(heightAt(x, z) - y) <= 0.35;
    };
    // Distraksi / bubarkan ikan di sekitar titik jatuhnya kerikil ke air
    TP.scareFishAt = (x, z, radius = 7) => {
        if (!Array.isArray(TP.fish) || !TP.fishSpecies) return 0;
        let hit = 0;
        for (let i = 0; i < TP.fish.length; i++) {
            const f = TP.fish[i];
            if (!f || !(f.y === f.y)) continue;
            const d = Math.hypot(f.x - x, f.z - z);
            if (d > radius) continue;
            const P = TP.fishSpecies[f.k];
            const k = 1 - d / radius;
            f.st = 'flee';
            f.t = 2.2 + k * 1.8;
            f.scare = Math.max(f.scare || 0, 2.4 + k * 1.6);
            f.fx = x;
            f.fz = z;
            f.alert = 2;
            if (P && P.spd) { f.sp = P.spd[1]; f.tsp = P.spd[1]; }
            f.h = Math.atan2(f.z - z, f.x - x);
            hit++;
        }
        return hit;
    };
    function* litterGen(cx, cz, camD) {
        const st = stageFor(litterSc, LN);
        const LR = Math.max(10, Q.gr * 0.8) * Math.min(1.6, Math.max(1, camD / 22)), RP = LR + SCATTER_MARGIN;
        const max = camD > 80 ? 0 : Math.min(LN, Math.floor(Q.grass * (MOBILE ? 0.18 : 0.3) * S.gdens * (RP * RP) / (LR * LR)));
        if (max) yield* scatterIter(cx, cz, RP, max * 2, 303, (x, z, rr, r) => {
            if (!inMap(x, z, 1)) return false;
            const si = sIdx(x, z), wl = Math.max(W[si * NL + 7], OM[1][si] / 255);
            if (r(0) > wl * 0.9 - 0.2) return false;
            const gx = heightAt(x + 0.3, z) - heightAt(x - 0.3, z), gz = heightAt(x, z + 0.3) - heightAt(x, z - 0.3);
            const sc = (0.06 + r(1) * 0.07) * (r(2) < 0.15 ? 1.5 : 1);
            _p.set(x, heightAt(x, z) + 0.004 + r(3) * 0.012, z);
            _e.set(Math.atan2(gz, 0.6) + (r(4) - 0.5) * 0.5, r(5) * 6.2832, -Math.atan2(gx, 0.6) + (r(6) - 0.5) * 0.5, 'XYZ');
            _q.setFromEuler(_e); if (r(7) < 0.3) _q.multiply(_flip); // sebagian tertelungkup
            _s.set(sc * (0.8 + r(8) * 0.4), sc * (0.6 + r(9) * 0.9), sc);
            const pc = LEAFPAL[Math.floor(r(10) * LEAFPAL.length)], v = 0.75 + r(11) * 0.4;
            setSRGB(_c, pc[0] * v, pc[1] * v, pc[2] * v); stagePut(st);
            return st.n >= max;
        });
        commit(litterSc, st, fadeL, LR * 0.55, LR);
    }
    /* ---------- tanaman & objek (kuas Tanaman) ---------- */
    let LEAF = 0, UVX = 0.002, UVY = 0.002;
    function GB() { return { p: [], c: [], n: [], i: [], l: [], u: [] }; }
    function vtx(g, x, y, z, col, nx = 0, ny = 1, nz = 0) { g.p.push(x, y, z); g.c.push(col[0], col[1], col[2]); g.n.push(nx, ny, nz); g.l.push(LEAF); g.u.push(UVX, UVY); return g.p.length / 3 - 1; }
    /* Atlas semprotan daun untuk kartu daun pohon: dua ranting berdaun bulat telur bergerigi, digambar abu-abu
     * (diwarnai per kartu), dipotong alpha. Dibuat saat pohon pertama kali dipakai. */
    let LEAF_ATLAS = null;
    function leafAtlas() {
        if (LEAF_ATLAS) return LEAF_ATLAS;
        const Wa = 1024, Ha = 1024, cv = document.createElement('canvas'); cv.width = Wa; cv.height = Ha; const x = cv.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, Ha - 8, 8, 8); // texel buram di uv(0,0) untuk kulit batang
        const R = (a, b) => a + Math.random() * (b - a);
        const leaf = (cx, cy, ang, L) => { // daun bertekstur: gradien pangkal-ujung, tint per daun, tepi lebih gelap, tulang & urat terang, bercak, sesekali ujung terbakar matahari
            const sc0 = L / 180; L = 180; // digambar di ukuran kanonik lalu diskalakan: detail (urat, bercak, tepi) ikut mengecil pada daun kecil
            const Wd = L * R(0.55, 0.68), pts = [], N = 22;
            for (let i = 0; i <= N; i++) { const t = i / N, w = Wd * 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.9) * (i % 2 ? 1 : 0.9); pts.push([t * L, w]); }
            x.save(); x.translate(cx, cy); x.rotate(ang); x.scale(sc0, sc0);
            const path = () => { x.beginPath(); x.moveTo(0, 0); for (const [px, py] of pts) x.lineTo(px, -py); for (let i = pts.length - 1; i >= 0; i--) x.lineTo(pts[i][0], pts[i][1]); x.closePath(); };
            const tint = Math.random(), tr = tint < 0.18 ? [255, 236, 160] : tint < 0.3 ? [205, 225, 235] : tint < 0.4 ? [250, 225, 190] : [235, 245, 225]; // kekuningan, kebiruan, hangat atau polos
            const k = R(0.9, 1.05), col = (m, a = 1) => `rgba(${Math.min(255, tr[0] * k * m) | 0},${Math.min(255, tr[1] * k * m) | 0},${Math.min(255, tr[2] * k * m) | 0},${a})`;
            const gl = x.createLinearGradient(0, 0, L, 0); gl.addColorStop(0, col(0.88)); gl.addColorStop(0.35, col(1.06)); gl.addColorStop(0.8, col(0.98)); gl.addColorStop(1, col(0.82)); // pangkal & ujung sedikit lebih gelap
            path(); x.fillStyle = gl; x.fill(); x.save(); path(); x.clip();
            const gw = x.createLinearGradient(0, -Wd / 2, 0, Wd / 2); gw.addColorStop(0, 'rgba(0,0,0,.18)'); gw.addColorStop(0.3, 'rgba(0,0,0,0)'); gw.addColorStop(0.5, 'rgba(255,255,255,.1)'); gw.addColorStop(0.7, 'rgba(0,0,0,0)'); gw.addColorStop(1, 'rgba(0,0,0,.24)'); // helai terlipat: satu sisi lebih teduh
            x.fillStyle = gw; x.fillRect(0, -Wd, L, Wd * 2);
            for (let m = 0; m < 26; m++) { const r = R(3, 14); x.fillStyle = Math.random() < 0.5 ? `rgba(0,0,0,${R(0.04, 0.12)})` : `rgba(255,255,220,${R(0.04, 0.1)})`; x.beginPath(); x.ellipse(R(0, L), R(-Wd / 2, Wd / 2), r, r * R(0.5, 1), R(0, 3), 0, 6.283); x.fill(); } // bercak
            if (Math.random() < 0.22) { const gt = x.createRadialGradient(L, 0, 0, L, 0, L * R(0.2, 0.4)); gt.addColorStop(0, 'rgba(150,100,40,.75)'); gt.addColorStop(1, 'rgba(150,100,40,0)'); x.fillStyle = gt; x.fillRect(0, -Wd, L, Wd * 2); } // ujung kering
            if (Math.random() < 0.15) for (let m = 0; m < 3; m++) { x.fillStyle = `rgba(110,80,40,${R(0.35, 0.6)})`; x.beginPath(); x.arc(R(L * 0.2, L * 0.9), R(-Wd * 0.35, Wd * 0.35), R(2, 5), 0, 6.283); x.fill(); } // noda kecil
            x.lineCap = 'round';
            for (let v = 1; v < 9; v++) {
                const t = v / 9.5;
                for (const sg of [-1, 1]) {
                    const ex = t * L + L * 0.16, ey = sg * Wd * 0.46 * Math.sin(Math.PI * Math.min(1, t + 0.08));
                    x.strokeStyle = 'rgba(0,0,0,.13)'; x.lineWidth = 3; x.beginPath(); x.moveTo(t * L, 0); x.quadraticCurveTo(t * L + L * 0.05, ey * 0.6, ex, ey); x.stroke(); // alur urat
                    x.strokeStyle = 'rgba(255,255,225,.32)'; x.lineWidth = 1.2; x.beginPath(); x.moveTo(t * L, 0); x.quadraticCurveTo(t * L + L * 0.05, ey * 0.6, ex, ey); x.stroke();
                }
            }
            x.restore();
            path(); x.strokeStyle = 'rgba(40,40,30,.4)'; x.lineWidth = 2.5; x.stroke(); // tepi lebih gelap
            x.strokeStyle = 'rgba(255,255,230,.55)'; x.lineWidth = 3; x.beginPath(); x.moveTo(0, 0); x.lineTo(L * 0.95, 0); x.stroke(); // tulang daun pucat
            x.restore();
        };
        // ranting berdaun rapat (gaya pohon gugur realistis): tangkai utama, 7-8 ranting samping, tiap ranting ~7 daun kecil berselang-seling
        const spray = (ox) => {
            const x0 = ox + 256, y0 = Ha - 30, x1 = ox + 256 + R(-40, 40), y1 = 70, bend = R(-60, 60);
            const P = t => [x0 + (x1 - x0) * t + bend * Math.sin(Math.PI * t) * 0.6, y0 + (y1 - y0) * t];
            const dirAt = t => { const [a, b] = P(Math.max(0, t - 0.01)), [c, d] = P(Math.min(1, t + 0.01)); return Math.atan2(d - b, c - a); };
            const leafsAlong = (Q, ang, n, Lmin, Lmax, t0) => {
                for (let i = 0; i < n; i++) {
                    const t = t0 + (1 - t0) * (i + 0.5) / n, [a, b] = Q(t), sd = i % 2 ? 1 : -1, la = ang(t) + sd * R(0.55, 1.05), L = R(Lmin, Lmax) * (1 - t * 0.25);
                    x.strokeStyle = 'rgb(120,110,90)'; x.lineWidth = 1.6; x.beginPath(); x.moveTo(a, b); x.lineTo(a + Math.cos(la) * 7, b + Math.sin(la) * 7); x.stroke(); // tangkai daun
                    leaf(a + Math.cos(la) * 6, b + Math.sin(la) * 6, la + R(-0.15, 0.15), L);
                }
                const [ta, tb] = Q(1); leaf(ta, tb, ang(1) + R(-0.2, 0.2), (Lmin + Lmax) * 0.5); // daun ujung
            };
            x.strokeStyle = 'rgb(110,96,84)'; x.lineWidth = 5; x.beginPath(); for (let i = 0; i <= 20; i++) { const [a, b] = P(i / 20); if (i) x.lineTo(a, b); else x.moveTo(a, b); } x.stroke();
            const nt = 7 + Math.floor(Math.random() * 2);
            for (let k = 0; k < nt; k++) {
                const t0 = 0.1 + k / nt * 0.78, [a, b] = P(t0), sd = k % 2 ? 1 : -1, A = dirAt(t0) + sd * R(0.55, 0.95), Lt = R(140, 215) * (1 - t0 * 0.4), cb = R(-0.35, 0.35);
                const Q = t => [a + Math.cos(A + cb * t) * Lt * t, b + Math.sin(A + cb * t) * Lt * t];
                x.strokeStyle = 'rgb(118,104,90)'; x.lineWidth = 2.6; x.beginPath(); x.moveTo(a, b); for (let i = 1; i <= 8; i++) { const [c, d] = Q(i / 8); x.lineTo(c, d); } x.stroke();
                leafsAlong(Q, () => A + cb * 0.5, 6 + Math.floor(Math.random() * 3), 42, 66, 0.15);
            }
            leafsAlong(P, dirAt, 8, 46, 70, 0.08); // daun di tangkai utama & gerombol ujung
        };
        spray(0); spray(512);
        LEAF_ATLAS = atlasToTexture(x, Wa, Ha); return LEAF_ATLAS;
    }
    // Atlas jarum pinus: dua ranting (kiri & kanan atlas, tata letak sama dengan atlas daun) penuh jarum tipis berpasangan, abu-abu (diwarnai per kartu)
    let NEEDLE_ATLAS = null;
    function needleAtlas() {
        if (NEEDLE_ATLAS) return NEEDLE_ATLAS;
        const Wa = 1024, Ha = 1024, cv = document.createElement('canvas'); cv.width = Wa; cv.height = Ha; const x = cv.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, Ha - 8, 8, 8); // texel buram di uv(0,0) untuk kulit batang
        const R = (a, b) => a + Math.random() * (b - a); x.lineCap = 'round';
        // tunas "sikat botol": tangkai dari bawah-tengah ke atas, jarum rapat memancar ke dua sisi miring ke depan, makin rapat & pucat di ujung
        const shoot = (x0, y0, x1, y1, len, n) => {
            const bend = R(-25, 25), P = t => [x0 + (x1 - x0) * t + bend * Math.sin(Math.PI * t), y0 + (y1 - y0) * t];
            const ang = t => { const [a, b] = P(Math.max(0, t - 0.01)), [c, d] = P(Math.min(1, t + 0.01)); return Math.atan2(d - b, c - a); };
            x.strokeStyle = 'rgb(120,104,88)'; x.lineWidth = 6; x.beginPath(); for (let i = 0; i <= 12; i++) { const [a, b] = P(i / 12 * 0.85); if (i) x.lineTo(a, b); else x.moveTo(a, b); } x.stroke();
            for (let i = 0; i < n; i++) {
                const t = 0.06 + 0.94 * Math.pow(i / n, 0.8), [a, b] = P(t), sd = i % 2 ? 1 : -1, A = ang(t) + sd * R(0.22, 0.5) * (1 - t * 0.3); // jarum runcing condong ke depan
                const L = len * R(0.75, 1.1) * (0.75 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.1))), g = (R(130, 205) + t * 35) | 0;
                const cx = a + Math.cos(A) * L, cy = b + Math.sin(A) * L, bw = sd * R(2, 6);
                x.strokeStyle = `rgb(${g - 8},${g},${g - 20})`; x.lineWidth = R(3.4, 4.6); x.beginPath(); x.moveTo(a, b); x.quadraticCurveTo((a + cx) / 2 + bw, (b + cy) / 2, cx, cy); x.stroke();
            }
            const [ta, tb] = P(1); x.fillStyle = 'rgb(205,190,150)'; x.beginPath(); x.ellipse(ta, tb + 6, 7, 12, 0, 0, 6.283); x.fill(); // kuncup ujung
        };
        const spray = ox => { // tiga tunas sikat-botol yang menyebar dari pangkal (satu kartu = satu ujung ranting pinus)
            const bx = ox + 256, by = Ha - 30;
            x.strokeStyle = 'rgb(118,100,84)'; x.lineWidth = 9; x.beginPath(); x.moveTo(bx, by); x.lineTo(bx, by - 170); x.stroke();
            shoot(bx, by - 150, bx - R(120, 170), R(170, 260), 150, 52);
            shoot(bx, by - 150, bx + R(120, 170), R(170, 260), 150, 52);
            shoot(bx, by - 40, bx + R(-30, 30), 50, 165, 80);
        };
        spray(0); spray(512);
        NEEDLE_ATLAS = atlasToTexture(x, Wa, Ha); return NEEDLE_ATLAS;
    }
    // Kanvas atlas -> tekstur: piksel transparan diwarnai tetangga (dilatasi) supaya mipmap tidak bertepi gelap
    function atlasToTexture(x, Wa, Ha) {
        if (MOBILE || Q.lite) { // perangkat lemah: atlas daun separuh resolusi (memori GPU 4x lebih kecil)
            const c2 = document.createElement('canvas'); c2.width = Wa / 2; c2.height = Ha / 2; const x2 = c2.getContext('2d');
            x2.imageSmoothingEnabled = true; x2.imageSmoothingQuality = 'high'; x2.drawImage(x.canvas, 0, 0, Wa / 2, Ha / 2); x = x2; Wa /= 2; Ha /= 2;
        }
        const im = x.getImageData(0, 0, Wa, Ha), d = im.data;
        // warnai piksel transparan dengan warna tetangga (dilatasi) supaya mipmap tidak bertepi gelap
        let filled = new Uint8Array(Wa * Ha); for (let i = 0; i < Wa * Ha; i++) filled[i] = d[i * 4 + 3] > 8 ? 1 : 0;
        for (let pass = 0; pass < 10; pass++) {
            const nf = filled.slice(); let any = false;
            for (let y = 0; y < Ha; y++) for (let xx = 0; xx < Wa; xx++) {
                const i = y * Wa + xx; if (filled[i]) continue; let r = 0, gg = 0, b = 0, c = 0;
                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = xx + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= Wa || Y >= Ha) continue; const j = Y * Wa + X; if (filled[j]) { r += d[j * 4]; gg += d[j * 4 + 1]; b += d[j * 4 + 2]; c++; } }
                if (c) { d[i * 4] = r / c; d[i * 4 + 1] = gg / c; d[i * 4 + 2] = b / c; nf[i] = 1; any = true; }
            }
            filled = nf; if (!any) break;
        }
        { // sisa piksel kosong = rata-rata warna piksel buram (bukan abu terang 200 yang bocor jadi tepi putih di mipmap)
            let mr = 0, mg = 0, mb = 0, mc = 0; for (let i = 0; i < Wa * Ha; i += 7) if (d[i * 4 + 3] > 8) { mr += d[i * 4]; mg += d[i * 4 + 1]; mb += d[i * 4 + 2]; mc++; }
            mc = Math.max(1, mc); for (let i = 0; i < Wa * Ha; i++) if (!filled[i]) { d[i * 4] = mr / mc; d[i * 4 + 1] = mg / mc; d[i * 4 + 2] = mb / mc; }
        }
        const out = new Uint8Array(Wa * Ha * 4); for (let y = 0; y < Ha; y++) out.set(d.subarray((Ha - 1 - y) * Wa * 4, (Ha - y) * Wa * 4), y * Wa * 4); // baris dibalik untuk GL
        const t = new THREE.DataTexture(out, Wa, Ha, THREE.RGBAFormat); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
        return t;
    }
    function strip(g, pts, wd, side, colA, colB, normal) {
        const base = g.p.length / 3, n = pts.length;
        for (let k = 0; k < n; k++) {
            const t = k / (n - 1), [x, y, z] = pts[k], [sx, sz] = side, w = wd(t), col = lin(mixc(colA, colB, t)), nm = normal ? normal(t) : [0, 1, 0];
            vtx(g, x - sx * w, y, z - sz * w, col, ...nm); vtx(g, x + sx * w, y, z + sz * w, col, ...nm);
        }
        for (let k = 0; k < n - 1; k++) { const a = base + k * 2; g.i.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    function finish(g, computeN) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(g.c, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.n, 3)); geo.setAttribute('aLeaf', new THREE.Float32BufferAttribute(g.l, 1)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.u, 2)); geo.setIndex(g.i); if (computeN) geo.computeVertexNormals(); return geo;
    }
    // Geometri tanpa aLeaf (batu, tebing, pecahan) diberi aLeaf = 0 supaya shader tanaman yang sama bisa dipakai
    function withLeafAttr(geo) {
        if (!geo.attributes.aLeaf) geo.setAttribute('aLeaf', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count), 1));
        return geo;
    }
    function blade(g, a, L, lean, wid, colA, colB, segs = 5, droop = 0.15) {
        const dx = Math.cos(a), dz = Math.sin(a), pts = [];
        for (let k = 0; k <= segs; k++) { const t = k / segs, h = lean * Math.pow(t, 1.6) * L; pts.push([dx * h, t * L * (1 - droop * lean * t), dz * h]); }
        strip(g, pts, t => wid * (1 - t * 0.92), [-dz, dx], colA, colB);
    }
    function buildReed() {
        const g = GB();
        for (let i = 0; i < 26; i++) { const green = Math.random() < 0.25; blade(g, rnd(0, 6.283), rnd(0.6, 1.3), rnd(0.15, 0.75), rnd(0.012, 0.02), green ? [0.24, 0.27, 0.1] : [0.32, 0.24, 0.11], green ? [0.46, 0.48, 0.22] : [0.6, 0.48, 0.28], 5, 0.35); }
        for (let i = 0; i < 6; i++) {
            const a = rnd(0, 6.283), L = rnd(1.1, 1.65), lean = rnd(0.05, 0.3), dx = Math.cos(a), dz = Math.sin(a), pts = [];
            for (let k = 0; k <= 7; k++) { const t = k / 7, h = lean * t * t * L; pts.push([dx * h, t * L, dz * h]); }
            strip(g, pts, t => t > 0.62 ? 0.035 * Math.sin((t - 0.62) / 0.38 * Math.PI) + 0.004 : 0.004, [-dz, dx], [0.4, 0.32, 0.19], [0.68, 0.58, 0.42]);
        }
        return finish(g);
    }
    function buildWeed(v = 0) { // gulma kering: rumpun rumput mati (sebagian patah & terlipat), bulir ekor rubah, atau tumbuhan mati bercabang dengan kapsul biji
        const g = GB(), straw = () => { const r = Math.random(); return r < 0.55 ? [[0.33, 0.27, 0.17], [0.7, 0.6, 0.41]] : r < 0.8 ? [[0.3, 0.27, 0.21], [0.56, 0.52, 0.44]] : [[0.36, 0.3, 0.16], [0.66, 0.58, 0.3]]; };
        const spike = (base, dx, dz, len, wid, cA, cB) => {
            for (let q = 0; q < 3; q++) {
                const a = q * 1.047 + rnd(0, 0.5), sx = Math.cos(a), sz = Math.sin(a), pts = [];
                for (let k = 0; k <= 4; k++) { const t = k / 4; pts.push([base[0] + dx * len * t, base[1] + len * t * 0.96, base[2] + dz * len * t]); }
                strip(g, pts, t => wid * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.08)) + 0.001, [sx, sz], cA, cB);
            }
        };
        const stalk = (a, L, lean, w, cA, cB, curve = 1.6) => { const dx = Math.cos(a), dz = Math.sin(a), pts = []; for (let k = 0; k <= 6; k++) { const t = k / 6, h = lean * Math.pow(t, curve) * L; pts.push([dx * h, t * L * (1 - lean * 0.25 * t), dz * h]); } strip(g, pts, () => w, [-dz, dx], cA, cB); return pts; };
        // rumpun rumput mati (kedua varian)
        const nb = v ? 16 : 34;
        for (let i = 0; i < nb; i++) {
            const [cA, cB] = straw(), r = Math.random();
            if (r < 0.18) blade(g, rnd(0, 6.283), rnd(0.25, 0.5), rnd(0.9, 1.3), rnd(0.006, 0.011), cA, cB, 5, 0.9); // terlipat, rebah di atas jerami
            else if (r < 0.3) blade(g, rnd(0, 6.283), rnd(0.15, 0.3), rnd(0.05, 0.3), rnd(0.007, 0.011), cA, mixc(cA, cB, 0.5), 3, 0.1); // potongan patah
            else blade(g, rnd(0, 6.283), rnd(0.35, 0.75), rnd(0.2, 0.8), rnd(0.006, 0.012), cA, cB, 5, 0.3);
        }
        if (!v) { // bulir ekor rubah / berbulu di tangkai tipis
            const ns = 5 + Math.floor(Math.random() * 5);
            for (let i = 0; i < ns; i++) {
                const a = rnd(0, 6.283), L = rnd(0.5, 0.85), lean = rnd(0.1, 0.45), pts = stalk(a, L, lean, 0.0025, [0.4, 0.34, 0.22], [0.62, 0.55, 0.38]), tp = pts[6], pv = pts[5];
                const d = [tp[0] - pv[0], tp[1] - pv[1], tp[2] - pv[2]], dl = Math.hypot(d[0], d[1], d[2]) || 1;
                spike(tp, d[0] / dl * 0.9, d[2] / dl * 0.9, rnd(0.08, 0.15), rnd(0.009, 0.014), [0.58, 0.5, 0.34], Math.random() < 0.5 ? [0.8, 0.72, 0.54] : [0.7, 0.6, 0.42]);
            }
        } else { // tumbuhan mati bercabang dengan kapsul biji bulat dan beberapa daun kering menggulung
            const ns = 3 + Math.floor(Math.random() * 3);
            for (let i = 0; i < ns; i++) {
                const a = rnd(0, 6.283), L = rnd(0.55, 0.95), lean = rnd(0.05, 0.3), pts = stalk(a, L, lean, 0.0045, [0.26, 0.19, 0.12], [0.42, 0.33, 0.22], 1.3);
                for (let b = 0; b < 4; b++) {
                    const t0 = rnd(0.45, 0.9), k = Math.min(5, Math.floor(t0 * 6)), b0 = pts[k], ba = a + rnd(-1.6, 1.6), bl = L * rnd(0.12, 0.25), bx = Math.cos(ba), bz = Math.sin(ba);
                    const tip = [b0[0] + bx * bl * 0.7, b0[1] + bl * 0.75, b0[2] + bz * bl * 0.7]; strip(g, [b0, tip], () => 0.003, [-bz, bx], [0.3, 0.22, 0.14], [0.4, 0.3, 0.2]);
                    for (let q = 0; q < 2; q++) { const a2 = q * 1.57; strip(g, [[tip[0], tip[1] - 0.012, tip[2]], [tip[0], tip[1], tip[2]], [tip[0], tip[1] + 0.014, tip[2]]], t => 0.011 * Math.sin(Math.PI * (t * 0.8 + 0.1)), [Math.cos(a2), Math.sin(a2)], [0.22, 0.15, 0.09], [0.34, 0.25, 0.15]); }
                }
                for (let l = 0; l < 3; l++) {
                    const k = 1 + Math.floor(Math.random() * 3), b0 = pts[k], la = a + rnd(-2.5, 2.5), lx = Math.cos(la), lz = Math.sin(la), ll = rnd(0.06, 0.11), lp = [];
                    for (let q = 0; q <= 3; q++) { const t = q / 3; lp.push([b0[0] + lx * ll * t, b0[1] + ll * (0.3 * t - 0.7 * t * t), b0[2] + lz * ll * t]); }
                    strip(g, lp, t => 0.016 * Math.sin(Math.PI * (t * 0.85 + 0.1)) * (1 - t * 0.3), [-lz, lx], [0.36, 0.26, 0.15], [0.5, 0.38, 0.22]);
                }
            }
        }
        return finish(g);
    }
    function buildBroadleaf() {
        const g = GB(), n = 7 + Math.floor(Math.random() * 4);
        for (let i = 0; i < n; i++) {
            const a = i / n * 6.283 + rnd(-0.3, 0.3), dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx;
            const sh = rnd(0.22, 0.5), sl = rnd(0.05, 0.18), L = rnd(0.32, 0.55), Wd = L * rnd(0.2, 0.27), droop = rnd(0.25, 0.6);
            const base = [dx * sl, sh, dz * sl];
            strip(g, [[0, 0, 0], [dx * sl * 0.4, sh * 0.6, dz * sl * 0.4], base], () => 0.007, [sx, sz], [0.12, 0.2, 0.06], [0.2, 0.3, 0.09]);
            const yellow = Math.random() < 0.15, cA = yellow ? [0.32, 0.34, 0.1] : [0.06, 0.15, 0.035], cB = yellow ? [0.55, 0.5, 0.18] : [0.2, 0.36, 0.09];
            const R = 7, rows = [];
            for (let k = 0; k <= R; k++) {
                const t = k / R, w = Math.sin(Math.PI * Math.pow(t, 0.7)) * Wd * 0.5 + 0.002, fold = w * 0.35;
                const px = base[0] + dx * t * L, pz = base[2] + dz * t * L, py = base[1] + Math.sin(t * 1.6) * L * 0.22 - droop * t * t * L;
                const col = lin(mixc(cA, cB, (0.3 + 0.7 * Math.random()) * (1 - t * 0.3))), mid = lin(mixc(cB, [0.5, 0.6, 0.3], 0.35));
                rows.push([vtx(g, px - sx * w, py - fold, pz - sz * w, col), vtx(g, px, py, pz, mid), vtx(g, px + sx * w, py - fold, pz + sz * w, col)]);
            }
            for (let k = 0; k < R; k++) { const A = rows[k], B = rows[k + 1]; g.i.push(A[0], B[0], A[1], A[1], B[0], B[1], A[1], B[1], A[2], A[2], B[1], B[2]); }
        }
        return finish(g);
    }
    function buildClover() {
        const g = GB();
        for (let i = 0; i < 22; i++) {
            const r0 = Math.sqrt(Math.random()) * 0.28, a0 = rnd(0, 6.283), x0 = Math.cos(a0) * r0, z0 = Math.sin(a0) * r0, h = rnd(0.05, 0.16);
            strip(g, [[x0, 0, z0], [x0, h, z0]], () => 0.003, [1, 0], [0.2, 0.28, 0.1], [0.3, 0.42, 0.14]);
            const pale = Math.random() < 0.25, col = lin(pale ? mixc([0.55, 0.6, 0.25], [0.75, 0.75, 0.4], Math.random()) : mixc([0.16, 0.32, 0.07], [0.34, 0.52, 0.14], Math.random()));
            const rot = rnd(0, 6.283), s = rnd(0.025, 0.045);
            for (let l = 0; l < 3; l++) {
                const la = rot + l * 2.094, c = vtx(g, x0, h, z0, col), pts = [];
                for (let q = 0; q <= 6; q++) { const t = (q / 6 - 0.5) * 1.9, rr = s * (1 - 0.25 * Math.cos(t * 3.3)), ang = la + t * 0.6; pts.push(vtx(g, x0 + Math.cos(ang) * rr, h + 0.006 * Math.sin(q / 6 * Math.PI), z0 + Math.sin(ang) * rr, col)); }
                for (let q = 0; q < 6; q++) g.i.push(c, pts[q], pts[q + 1]);
            }
        }
        return finish(g);
    }
    // Verteks bersama -> normal halus (polihedron three datang tanpa indeks)
    function weld(g) {
        const p = g.attributes.position, map = new Map(), pos = [], ix = [];
        for (let i = 0; i < p.count; i++) { const k = Math.round(p.getX(i) * 1e4) + ',' + Math.round(p.getY(i) * 1e4) + ',' + Math.round(p.getZ(i) * 1e4); let j = map.get(k); if (j === undefined) { j = pos.length / 3; map.set(k, j); pos.push(p.getX(i), p.getY(i), p.getZ(i)); } ix.push(j); }
        const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setIndex(ix); g.dispose(); return o;
    }
    function buildRock() {
        const geo = weld(new THREE.IcosahedronGeometry(0.5, MOBILE ? 3 : 4)), p = geo.attributes.position, cols = [], v = new THREE.Vector3(), sd = Math.random() * 50;
        for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i); const n = v.clone().normalize(); const d = 1 + fbm2(n.x * 1.6 + sd, n.z * 1.6 + n.y * 1.3, 4, 31) * 0.5 + noise2(n.x * 5 + sd, n.y * 5 + n.z * 3, 33) * 0.06;
            v.multiplyScalar(d); v.y = v.y * 0.62 + 0.12; p.setXYZ(i, v.x, v.y, v.z);
        }
        geo.computeVertexNormals(); const nm = geo.attributes.normal;
        for (let i = 0; i < p.count; i++) { const ny = nm.getY(i), dk = sstep(-0.2, 0.4, p.getY(i)); let c = mixc([0.3, 0.28, 0.25], [0.55, 0.52, 0.48], dk * (0.8 + 0.2 * Math.random())); if (ny > 0.65 && Math.random() < 0.7) c = mixc(c, [0.42, 0.45, 0.26], 0.45); cols.push(...lin(c)); }
        geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); return withLeafAttr(geo);
    }
    function buildMossRock(v) {
        const geo = buildRock(v), p = geo.attributes.position, nm = geo.attributes.normal, c = geo.attributes.color, sd = Math.random() * 40;
        for (let i = 0; i < p.count; i++) {
            const ny = nm.getY(i), x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = noise2(x * 4 + sd, z * 4 + y * 3, 61) * 0.5 + 0.5;
            const m = sstep(0.2, 0.65, ny + (n - 0.5) * 0.6) * sstep(-0.1, 0.15, y - 0.05);
            const mc = lin(mixc([0.12, 0.2, 0.05], [0.3, 0.42, 0.12], n)); c.setXYZ(i, c.getX(i) + (mc[0] - c.getX(i)) * m, c.getY(i) + (mc[1] - c.getY(i)) * m, c.getZ(i) + (mc[2] - c.getZ(i)) * m);
        }
        return geo;
    }
    function buildFlower(v = 0) { // rumpun bunga liar: aster, buttercup atau bulir ungu, dengan daun batang, roset dasar dan rumput; makin gelap ke tanah untuk kedalaman
        const g = GB(), sp = v % 3, V3 = THREE.Vector3;
        const petal = (C, dir, up, len, wid, cA, cB, cup) => {
            const side = new V3().crossVectors(up, dir).normalize(), tip = C.clone().addScaledVector(dir, len).addScaledVector(up, cup * len), m = C.clone().addScaledVector(dir, len * 0.5).addScaledVector(up, cup * len * 0.25);
            const n = up.clone().addScaledVector(dir, -cup * 0.6).normalize(), a = vtx(g, C.x, C.y, C.z, lin(cA), n.x, n.y, n.z), b = vtx(g, m.x + side.x * wid, m.y + side.y * wid, m.z + side.z * wid, lin(mixc(cA, cB, 0.6)), n.x, n.y, n.z), c = vtx(g, tip.x, tip.y, tip.z, lin(cB), n.x, n.y, n.z), d = vtx(g, m.x - side.x * wid, m.y - side.y * wid, m.z - side.z * wid, lin(mixc(cA, cB, 0.6)), n.x, n.y, n.z);
            g.i.push(a, b, c, a, c, d);
        };
        const stems = 6 + Math.floor(Math.random() * 5);
        for (let i = 0; i < stems; i++) {
            const kind = Math.random() < 0.8 ? sp : Math.floor(Math.random() * 3), a = rnd(0, 6.283), o = Math.sqrt(Math.random()) * 0.12, L = rnd(0.25, 0.55) * (kind === 2 ? 1.2 : 1), lean = rnd(0.05, 0.35), dx = Math.cos(a), dz = Math.sin(a), pts = [];
            for (let k = 0; k <= 4; k++) { const t = k / 4; pts.push([dx * (o + lean * t * t * L), t * L, dz * (o + lean * t * t * L)]); }
            strip(g, pts, t => 0.0045 * (1 - t * 0.4), [-dz, dx], [0.12, 0.2, 0.06], [0.3, 0.42, 0.14]);
            for (let lf = 0; lf < 2; lf++) {
                const t = rnd(0.2, 0.55), q = pts[Math.round(t * 4)], la = a + (lf ? Math.PI : 0) + rnd(-0.5, 0.5), ld = new V3(Math.cos(la), rnd(0.3, 0.7), Math.sin(la)).normalize();
                petal(new V3(q[0], q[1], q[2]), ld, new V3(0, 1, 0), rnd(0.06, 0.1), 0.011, [0.14, 0.24, 0.07], [0.3, 0.44, 0.14], -0.25);
            }
            const [cx, cy, cz] = pts[4], C = new V3(cx, cy, cz), face = new V3(dx * lean * 1.2, 1, dz * lean * 1.2).normalize(), t1 = new V3().crossVectors(face, new V3(1, 0, 0)).normalize(), t2 = new V3().crossVectors(face, t1);
            if (kind === 0) { // aster: 14 kelopak putih, kubah kuning
                const r = rnd(0.022, 0.034);
                for (let p = 0; p < 14; p++) { const an = p / 14 * 6.283 + rnd(-0.1, 0.1), dir = t1.clone().multiplyScalar(Math.cos(an)).addScaledVector(t2, Math.sin(an)).normalize(); petal(C.clone().addScaledVector(dir, r * 0.25), dir, face, r, r * 0.17, [0.86, 0.86, 0.8], [0.98, 0.98, 0.95], rnd(-0.25, 0.05)); }
                for (let p = 0; p < 6; p++) { const an = p / 6 * 6.283, dir = t1.clone().multiplyScalar(Math.cos(an)).addScaledVector(t2, Math.sin(an)); petal(C.clone().addScaledVector(face, 0.006), dir, face, r * 0.3, r * 0.2, [0.8, 0.55, 0.08], [0.9, 0.7, 0.15], -0.3); }
            } else if (kind === 1) { // buttercup: 5 kelopak kuning mengilap berbentuk mangkuk
                const r = rnd(0.016, 0.024);
                for (let p = 0; p < 5; p++) { const an = p / 5 * 6.283, dir = t1.clone().multiplyScalar(Math.cos(an)).addScaledVector(t2, Math.sin(an)).normalize(); petal(C, dir, face, r, r * 0.55, [0.85, 0.62, 0.05], [1, 0.86, 0.12], 0.7); }
            } else { // bulir ungu: kuntum bertumpuk di ujung batang
                for (let f = 0; f < 9; f++) { const y = cy - 0.09 + f * 0.012, rr = 0.012 * (1 - f / 12); for (let p = 0; p < 3; p++) { const an = f * 2.4 + p * 2.094, dir = new V3(Math.cos(an), 0.35, Math.sin(an)).normalize(); petal(new V3(cx, y, cz), dir, new V3(0, 1, 0), rr * 1.4, rr * 0.6, [0.32, 0.16, 0.5], [0.55, 0.36, 0.78], 0.4); } }
            }
        }
        for (let i = 0; i < 7; i++) { const a = rnd(0, 6.283), ld = new V3(Math.cos(a), rnd(0.12, 0.35), Math.sin(a)).normalize(); petal(new V3(0, 0.01, 0), ld, new V3(0, 1, 0), rnd(0.08, 0.14), 0.014, [0.08, 0.14, 0.04], [0.24, 0.36, 0.1], -0.2); }
        for (let i = 0; i < 12; i++) blade(g, rnd(0, 6.283), rnd(0.12, 0.28), rnd(0.3, 0.9), 0.011, [0.1, 0.18, 0.05], [0.35, 0.5, 0.15], 3, 0.4);
        return finish(g);
    }
    function buildFern() {
        const g = GB();
        for (let f = 0; f < 13; f++) {
            const a = f / 13 * 6.283 + rnd(-0.2, 0.2), L = rnd(0.6, 1.05), dx = Math.cos(a), dz = Math.sin(a), sx = -dz, sz = dx, P = t => [dx * t * L, Math.sin(t * Math.PI * 0.85) * L * 0.42, dz * t * L];
            const pts = []; for (let k = 0; k <= 8; k++) pts.push(P(k / 8));
            strip(g, pts, () => 0.006, [sx, sz], [0.2, 0.28, 0.1], [0.3, 0.42, 0.14]);
            for (let k = 1; k < 20; k++) {
                const t = k / 20, [x, y, z] = P(t), s = (1 - t) * 0.16 + 0.02, col = lin(mixc([0.08, 0.2, 0.04], [0.28, 0.44, 0.12], Math.random() * (1 - t * 0.4)));
                for (const side of [-1, 1]) { const c = vtx(g, x, y, z, col), tip = vtx(g, x + sx * s * side + dx * s * 0.35, y - s * 0.15, z + sz * s * side + dz * s * 0.35, col), b2 = vtx(g, x + dx * s * 0.45, y + 0.01, z + dz * s * 0.45, col); g.i.push(c, tip, b2); }
            }
        }
        return finish(g);
    }
    function buildBush(v = 0) { // 3 gaya semak dari referensi: kubah daun rapat (hijau segar), kubah melebar rendah (zaitun kekuningan), semak tegak kipas berdaun sempit (hijau sage)
        const g = GB(), V3 = THREE.Vector3, UP = new V3(0, 1, 0), sd0 = Math.random() * 50;
        if (v % 3 === 2) { // ---------- semak tegak kipas: banyak batang tipis dari satu pangkal, daun lanset sempit mengarah ke atas ----------
            const nS = 38 + Math.floor(Math.random() * 10), Hm = rnd(1.05, 1.45);
            const SAGE = [[0.24, 0.31, 0.2], [0.5, 0.58, 0.42]];
            const leafQ = (B, dir, L, Wd, col, Nn) => { // daun sempit: belah ketupat memanjang (pangkal, sisi, ujung)
                const side = new V3().crossVectors(dir, Nn).normalize(), m = B.clone().addScaledVector(dir, L * 0.42), tip = B.clone().addScaledVector(dir, L);
                const a = vtx(g, B.x, B.y, B.z, col, Nn.x, Nn.y, Nn.z), b = vtx(g, m.x + side.x * Wd, m.y + side.y * Wd, m.z + side.z * Wd, col, Nn.x, Nn.y, Nn.z), c = vtx(g, tip.x, tip.y, tip.z, col, Nn.x, Nn.y, Nn.z), d = vtx(g, m.x - side.x * Wd, m.y - side.y * Wd, m.z - side.z * Wd, col, Nn.x, Nn.y, Nn.z);
                g.i.push(a, b, c, a, c, d);
            };
            UVX = UVY = 0.002;
            for (let k = 0; k < nS; k++) {
                const a = k / nS * 6.283 + rnd(-0.25, 0.25), r0 = Math.sqrt(Math.random()) * 0.09, tilt = rnd(0.12, 0.62), out = new V3(Math.cos(a), 0, Math.sin(a));
                const L = Hm * (1.05 - tilt * 0.55) * rnd(0.8, 1.1), pts = [];
                for (let q = 0; q <= 6; q++) { const t = q / 6, h = L * t * (1 - tilt * 0.3 * t); pts.push([out.x * (r0 + Math.sin(tilt) * L * t * (0.6 + 0.6 * t)), h, out.z * (r0 + Math.sin(tilt) * L * t * (0.6 + 0.6 * t))]); }
                for (const sdv of [[-out.z, out.x], [out.x, out.z]]) strip(g, pts, t => 0.006 * (1 - t * 0.7), sdv, [0.36, 0.28, 0.21], [0.46, 0.4, 0.3], () => [out.x, 0.4, out.z]);
                LEAF = 1;
                const nl = Math.round(L / 0.03);
                for (let q = Math.round(nl * 0.22); q < nl; q++) {
                    const t = q / nl, f = t * 6, i0 = Math.min(5, Math.floor(f)), fr = f - i0, P = new V3(pts[i0][0] + (pts[i0 + 1][0] - pts[i0][0]) * fr, pts[i0][1] + (pts[i0 + 1][1] - pts[i0][1]) * fr, pts[i0][2] + (pts[i0 + 1][2] - pts[i0][2]) * fr);
                    const sdir = new V3(pts[i0 + 1][0] - pts[i0][0], pts[i0 + 1][1] - pts[i0][1], pts[i0 + 1][2] - pts[i0][2]).normalize();
                    for (let e = 0; e < 3; e++) {
                        const ang = (q % 2 ? 1 : -1) * rnd(0.6, 1.1) + e * 2.094 + rnd(-0.4, 0.4), lat = new V3().crossVectors(sdir, UP); if (lat.lengthSq() < 1e-4) lat.copy(out); lat.normalize();
                        const ldir = sdir.clone().applyAxisAngle(sdir.clone().cross(lat).normalize(), 0).addScaledVector(lat.applyAxisAngle(sdir, ang), 0.75).normalize(); ldir.y = Math.max(ldir.y, 0.15); ldir.normalize();
                        const Ll = rnd(0.055, 0.09) * (1 - t * 0.35), Nn = out.clone().multiplyScalar(0.6).addScaledVector(UP, 0.5).add(new V3(rnd(-0.3, 0.3), 0, rnd(-0.3, 0.3))).normalize();
                        const tone = Math.random() * (0.35 + 0.65 * t), col = lin(mixc(SAGE[0], SAGE[1], tone).map(c => c * (0.85 + 0.2 * Math.random())));
                        leafQ(P, ldir, Ll, Ll * rnd(0.16, 0.24), col, Nn);
                    }
                }
                LEAF = 0;
            }
            UVX = UVY = 0.002; LEAF = 0;
            return finish(g);
        }
        // ---------- semak kubah: dahan menyebar membawa kartu ranting berdaun dari atlas (selalu bersilang), kulit kubah bergelombang ----------
        const PALS = [[[0.15, 0.26, 0.09], [0.4, 0.54, 0.23]], [[0.24, 0.29, 0.12], [0.5, 0.55, 0.27]]], pal = PALS[v % 3 === 1 ? 1 : 0];
        const wide = v % 3 === 1, RX = wide ? rnd(1.05, 1.3) : rnd(0.75, 0.95), RY = wide ? rnd(0.48, 0.6) : rnd(0.6, 0.8), CY = RY * (wide ? 0.88 : 0.85), nS = 9 + Math.floor(Math.random() * 4);
        // batang bulat (tabung 5 sisi) cokelat keabuan, melengkung keluar lalu naik, pangkal menyebar & bercabang; sebagian besar tertutup daun
        const tubeP = (pts, r0, r1) => {
            const S5 = 5, base = g.p.length / 3, n = pts.length;
            for (let i = 0; i < n; i++) {
                const d = (i < n - 1 ? pts[i + 1].clone().sub(pts[i]) : pts[i].clone().sub(pts[i - 1])).normalize(), a1 = new V3().crossVectors(d, Math.abs(d.y) < 0.95 ? UP : new V3(1, 0, 0)).normalize(), b1 = new V3().crossVectors(d, a1), r = r0 + (r1 - r0) * i / (n - 1);
                const col = lin(mixc([0.32, 0.26, 0.2], [0.46, 0.39, 0.3], 0.3 + 0.5 * i / (n - 1)));
                for (let k = 0; k <= S5; k++) { const t = k / S5 * 6.283, nx = a1.x * Math.cos(t) + b1.x * Math.sin(t), ny = a1.y * Math.cos(t) + b1.y * Math.sin(t), nz = a1.z * Math.cos(t) + b1.z * Math.sin(t); vtx(g, pts[i].x + nx * r, pts[i].y + ny * r, pts[i].z + nz * r, col, nx, ny, nz); }
            }
            for (let i = 0; i < n - 1; i++) for (let k = 0; k < S5; k++) { const o = base + i * (S5 + 1) + k; g.i.push(o, o + 1, o + S5 + 1, o + 1, o + S5 + 2, o + S5 + 1); }
        };
        for (let b = 0; b < nS; b++) {
            const a = b / nS * 6.283 + rnd(-0.3, 0.3), out = rnd(0.35, 0.95), L = rnd(0.75, 1.1), r0 = rnd(0.04, 0.16), dx = Math.cos(a), dz = Math.sin(a), bend = rnd(-0.3, 0.3), pts = [];
            for (let k = 0; k <= 5; k++) { const t = k / 5, r = r0 + Math.sin(t * 1.3) * RX * out * 0.75, aa = a + bend * t; pts.push(new V3(Math.cos(aa) * r, -0.05 + L * RY * 1.25 * Math.pow(t, 0.85) * (1 - t * 0.2), Math.sin(aa) * r)); }
            tubeP(pts, 0.017, 0.006);
            const f = pts[2 + Math.floor(Math.random() * 2)], fa = a + rnd(-0.9, 0.9), fe = f.clone().add(new V3(Math.cos(fa) * RX * 0.35, RY * rnd(0.35, 0.6), Math.sin(fa) * RX * 0.35)); // cabang samping
            tubeP([f.clone(), f.clone().lerp(fe, 0.5).add(new V3(0, 0.04, 0)), fe], 0.009, 0.005);
        }
        LEAF = 1; const cards = Math.round((wide ? 175 : 150) + Math.random() * 25);
        for (let q = 0; q < cards; q++) {
            const inner = q < cards * 0.18, u = rnd(0, 6.283), cv = rnd(-0.7, 1), sv = Math.sqrt(1 - cv * cv);
            const lump = 0.88 + 0.2 * noise2(Math.cos(u) * sv * 2 + sd0, cv * 2 + Math.sin(u) * sv * 2, 91), rr = inner ? rnd(0.3, 0.65) : rnd(0.82, 1.02) * lump;
            const P = new V3(Math.cos(u) * sv * RX * rr, CY + cv * RY * rr, Math.sin(u) * sv * RX * rr); if (P.y < 0.12) P.y = 0.12 + Math.random() * 0.1; // daun turun hampir ke tanah
            const off = new V3(P.x / RX, (P.y - CY) / RY + 0.25, P.z / RX), edge = Math.min(1, off.length()); off.normalize();
            const fwd = off.clone().add(new V3(rnd(-0.6, 0.6), rnd(0.1, 0.7), rnd(-0.6, 0.6))).normalize();
            const nrm = new V3(rnd(-0.4, 0.4), 1, rnd(-0.4, 0.4)).add(off.clone().multiplyScalar(0.6)).normalize(), side = new V3().crossVectors(nrm, fwd).normalize(); fwd.crossVectors(side, nrm).normalize();
            const L = rnd(0.36, 0.52) * (inner ? 0.8 : 1), Wd = L * 0.5, droop = rnd(0.05, 0.16) * L;
            const tone = Math.random() * (0.35 + 0.65 * edge), col = lin(mixc(pal[0], pal[1], tone).map(c => Math.min(1, c * (inner ? 0.6 : 0.8 + 0.35 * edge) * 1.15)));
            const Nn = off.clone().multiplyScalar(0.75).addScaledVector(nrm, 0.25).normalize(), u0 = Math.random() < 0.5 ? 0 : 0.5;
            for (let cross = 0; cross < 2; cross++) { // dua bidang bersilang: bervolume dari samping
                const sd2 = cross ? nrm.clone() : side, b0 = P.clone().addScaledVector(fwd, -L * 0.3);
                const c0 = b0.clone().addScaledVector(sd2, -Wd), c1 = b0.clone().addScaledVector(sd2, Wd), c2 = c1.clone().addScaledVector(fwd, L), c3 = c0.clone().addScaledVector(fwd, L);
                const m0 = c0.clone().lerp(c3, 0.5).addScaledVector(UP, -droop * 0.35), m1 = c1.clone().lerp(c2, 0.5).addScaledVector(UP, -droop * 0.35); c2.y -= droop; c3.y -= droop;
                const vv = [[c0, 0, 0], [c1, 0.5, 0], [m1, 0.5, 0.5], [m0, 0, 0.5], [c3, 0, 1], [c2, 0.5, 1]].map(([pp, uu, vq]) => { UVX = u0 + uu * 0.998 + 0.001; UVY = vq * 0.97 + 0.02; return vtx(g, pp.x, Math.max(0.01, pp.y), pp.z, col, Nn.x, Nn.y, Nn.z); });
                g.i.push(vv[0], vv[1], vv[2], vv[0], vv[2], vv[3], vv[3], vv[2], vv[5], vv[3], vv[5], vv[4]);
            }
        }
        UVX = UVY = 0.002; LEAF = 0;
        return finish(g);
    }
    const TREE_STYLES = [
        { h: 2.2, r: 0.16, depth: 5, spread: [0.35, 0.8], kids: [2, 3], leaf: 3, lean: 0.1 },
        { h: 3.4, r: 0.14, depth: 4, spread: [0.2, 0.5], kids: [2, 2], leaf: 0, lean: 0.05 },
        { h: 2.3, r: 0.24, depth: 5, spread: [0.7, 1.15], kids: [2, 4], leaf: 4, lean: 0.12 },
        { h: 2.6, r: 0.18, depth: 4, spread: [0.3, 0.7], kids: [2, 3], leaf: 1, lean: 0.5 },
        { h: 3.6, r: 0.27, depth: 2, spread: [0.4, 0.9], kids: [1, 2], leaf: 0, lean: 0.12, snag: true },
        { h: 2.3, r: 0.15, depth: 5, spread: [0.3, 0.75], kids: [2, 3], leaf: 9, lean: 0.22, green: true },
        { h: 2.5, r: 0.3, depth: 5, spread: [0.45, 0.9], kids: [2, 3], leaf: 11, lean: 0.12, green: true, ls: 0.78, lsz: 1.35, dome: true },
        { h: 3.4, r: 0.17, depth: 5, spread: [0.3, 0.6], kids: [2, 3], leaf: 12, lean: 0.06, green: true, ls: 0.62, lsz: 1.2, bark: 1, dome: true },
        { h: 2.4, r: 0.22, depth: 4, spread: [0.55, 1.0], kids: [3, 3], leaf: 13, lean: 0.1, green: true, ls: 0.72, lsz: 1.3, dome: true },
        { h: 2.6, r: 0.45, depth: 6, spread: [0.5, 0.95], kids: [2, 3], leaf: 12, lean: 0.08, green: true, ls: 0.85, lsz: 1.25, dense: true, dome: true },
        { h: 3.2, r: 0.4, depth: 6, spread: [0.4, 0.8], kids: [2, 3], leaf: 11, lean: 0.14, green: true, ls: 0.8, lsz: 1.2, dense: true, dome: true },
        // birch musim gugur berbatang banyak: 3-4 batang putih ramping, ranting gelap tipis, semprotan daun kecil bulat telur
        { h: 5, r: 0.15, depth: 4, spread: [0.32, 0.62], kids: [2, 3], leaf: 24, lean: 0.1, green: true, birch: true, multi: 3, ls: 0.75, lsz: 1.1, dense: true },
        { h: 5.4, r: 0.14, depth: 4, spread: [0.3, 0.58], kids: [2, 3], leaf: 22, lean: 0.08, green: true, birch: true, multi: 4, ls: 0.72, lsz: 1.1, dense: true },
        // pinus: batang lurus meruncing, dahan melingkar bertingkat (whorl) membentuk kerucut, kartu jarum
        // cemara/pinus kerucut: runcing ke atas, lebat sampai dekat tanah
        { pine: true, h: 11, r: 0.26, cb: 0.2, bl: 2.8, wh: 0.46, nb: 6, lean: 0.015, bend: 0.03, lsz: 1 },    // muda (tidak lagi mungil)
        { pine: true, h: 13, r: 0.32, cb: 0.22, bl: 3.2, wh: 0.48, nb: 7, lean: 0.02, bend: 0.04, lsz: 1.05 },  // dewasa
        { pine: true, h: 15.5, r: 0.36, cb: 0.24, bl: 3.4, wh: 0.52, nb: 7, lean: 0.02, bend: 0.05, lsz: 1.1 } // tinggi ramping
    ];
    function buildTree(style = 0) {
        const g = GB(), T = TREE_STYLES[style % TREE_STYLES.length];
        const PAL = [[[0.15, 0.25, 0.09], [0.4, 0.54, 0.22]], [[0.17, 0.27, 0.1], [0.45, 0.57, 0.25]], [[0.14, 0.24, 0.1], [0.37, 0.5, 0.23]]][Math.floor(Math.random() * 3)]; // hijau daun segar alami (seperti referensi pohon gugur), tidak neon
        const BK = T.birch ? [[0.74, 0.73, 0.7], [0.9, 0.89, 0.86]] : T.pine ? [[0.3, 0.25, 0.21], [0.52, 0.45, 0.38]] : T.bark ? [[0.32, 0.3, 0.27], [0.52, 0.48, 0.43]] : T.green ? [[0.33, 0.28, 0.23], [0.52, 0.46, 0.39]] : [[0.2, 0.16, 0.13], [0.38, 0.32, 0.25]]; // kulit pohon hidup: krem keabuan hangat, pinus kemerahan
        const AUT = [[0.62, 0.16, 0.06], [0.82, 0.33, 0.09], [0.93, 0.52, 0.14], [0.97, 0.7, 0.25]], autShift = Math.random() * 0.25;
        const V3 = THREE.Vector3, UP = new V3(0, 1, 0), bseed = Math.random() * 100;
        const barkCol = (ang, y, r) => {
            const ca = Math.cos(ang), sa = Math.sin(ang), n = noise2(ca * 1.1 + bseed, y * 2.4 + sa * 1.1, 41) * 0.5 + 0.5, st = noise2(ca * 2.2 + bseed, sa * 2.2 + y * 0.5, 43);
            let c = mixc(BK[0], BK[1], Math.min(1, Math.max(0, n * 0.85 + st * 0.3 + 0.08))); if (r < 0.03) c = mixc(c, BK[1], T.pine ? 0.45 : T.green ? 0.3 : 0.25); // ranting kecil pucat
            if (T.pine) { const pl = noise2(ca * 2.6 + bseed, y * 3.2, 49); if (pl > 0.3) c = mixc(c, [0.46, 0.34, 0.26], Math.min(1, (pl - 0.3) * 2.2) * 0.4); if (y > 2) c = mixc(c, [0.2, 0.18, 0.14], sstep(2, 5, y) * 0.55); } // kulit cemara cokelat keabuan bersisik; di dalam tajuk lebih gelap (teduh)
            if (T.birch) { // kulit putih, lentisel & mata kayu gelap mendatar, pangkal gelap, ranting abu kecokelatan
                const len = Math.abs(noise2(ca * 0.9 + bseed, y * 9, 45)), knot = noise2(ca * 1.5 + bseed, y * 2.2, 47);
                if (knot > 0.62) c = mixc([0.16, 0.14, 0.13], [0.3, 0.27, 0.25], Math.random()); void len; // lentisel kini digambar per piksel di shader kulit birch
                if (y < 0.6) c = mixc(c, [0.3, 0.27, 0.24], sstep(0.6, -0.2, y) * 0.45);
                if (r < 0.045) c = mixc(c, [0.2, 0.17, 0.16], sstep(0.045, 0.02, r));
            }
            return lin(c);
        };
        const SKEL = []; // titik kerangka dahan (untuk mengisi tajuk kubah)
        const limb = (pts, radsIn) => { // tabung halus mengikuti polyline, frame parallel transport, normal bersama
            if (T.dome) for (let i = 0; i < pts.length; i++) if (radsIn[i] < 0.14) SKEL.push(pts[i].clone());
            const rads = radsIn.map(r => Math.max(r, 0.011)), n = pts.length, r0 = rads[0], S6 = r0 > 0.12 ? 12 : r0 > 0.05 ? 8 : r0 > 0.02 ? 6 : 4, base = g.p.length / 3, RW = S6 + 1;
            let a = null;
            for (let i = 0; i < n; i++) {
                const d = (i < n - 1 ? pts[i + 1].clone().sub(pts[i]) : pts[i].clone().sub(pts[i - 1])).normalize();
                if (i > 0 && i < n - 1) d.add(pts[i].clone().sub(pts[i - 1]).normalize()).normalize();
                if (!a) a = new V3().crossVectors(d, Math.abs(d.y) < 0.9 ? UP : new V3(1, 0, 0)).normalize(); else a.addScaledVector(d, -a.dot(d)).normalize();
                const b = new V3().crossVectors(d, a).normalize(), P = pts[i], r = rads[i];
                for (let k = 0; k <= S6; k++) {
                    const t = k / S6 * 6.283, ca = Math.cos(t), sa = Math.sin(t), nx = a.x * ca + b.x * sa, ny = a.y * ca + b.y * sa, nz = a.z * ca + b.z * sa;
                    const bump = r > 0.04 ? 1 + 0.07 * noise2(ca * 1.7 + bseed, sa * 1.7 + P.y * 3, 47) : 1;
                    vtx(g, P.x + nx * r * bump, P.y + ny * r * bump, P.z + nz * r * bump, barkCol(t, P.y, r), nx, ny, nz);
                }
            }
            for (let i = 0; i < n - 1; i++) for (let k = 0; k < S6; k++) { const o = base + i * RW + k; g.i.push(o, o + 1, o + RW, o + 1, o + RW + 1, o + RW); }
        };
        const tube = (p0, p1, r0, r1) => limb([new V3(...p0), new V3(...p1)], [r0, r1]);
        const leaves = (c0, n, dir) => {
            const C = new V3(...c0), D = dir ? dir.clone() : UP.clone(), spread = T.ls || (T.green ? 0.5 : 0.38);
            for (let tw = 0; tw < 3; tw++) { const td = D.clone().add(new V3(rnd(-1, 1), rnd(-0.2, 0.6), rnd(-1, 1))).normalize(); tube(c0, [C.x + td.x * spread * 0.8, C.y + td.y * spread * 0.8, C.z + td.z * spread * 0.8], 0.016, 0.011); }
            // kartu semprotan daun (semua pohon), seperti foliage game engine
            if (T.birch && C.y < 3.4) return; // batang bawah gundul
            LEAF = 1; const cards = Math.max(2, Math.round(n * (T.birch ? 0.75 : T.dome ? 0.85 : T.green ? 1.05 : 0.6))); // daun kecil rapat: kartu lebih banyak
            for (let q = 0; q < cards; q++) {
                const off = new V3(rnd(-1, 1), rnd(-0.5, 0.8) * 0.5, rnd(-1, 1)).normalize().multiplyScalar(spread * (0.25 + 0.75 * Math.sqrt(Math.random())));
                off.addScaledVector(D, spread * 0.3); const P = C.clone().add(off), edge = off.length() / spread;
                const out = off.clone().addScaledVector(UP, 0.5).normalize();
                let fwd = D.clone().setY(0).add(new V3(rnd(-0.8, 0.8), 0, rnd(-0.8, 0.8))).add(off.clone().setY(0).multiplyScalar(1.5)); if (fwd.lengthSq() < 1e-4) fwd.set(1, 0, 0); fwd.normalize(); fwd.y = rnd(-0.15, 0.45); fwd.normalize();
                const nrm = new V3(rnd(-0.35, 0.35), 1, rnd(-0.35, 0.35)).normalize(), side = new V3().crossVectors(nrm, fwd).normalize(); fwd.crossVectors(side, nrm).normalize();
                const L = rnd(0.55, 0.85) * (T.birch ? (T.lsz || 1) : (T.green ? 1.05 : 0.6) * (T.lsz || 1)), Wd = L * 0.5, droop = rnd(0.1, 0.3) * L;
                const tA = Math.min(1, Math.max(0, autShift * 0.6 + edge * 0.42 + Math.random() * 0.38)), kk = tA * 3, ii = Math.min(2, Math.floor(kk));
                const base = T.birch ? mixc(AUT[ii], AUT[ii + 1], kk - ii) : T.green ? (Math.random() < 0.07 ? mixc([0.55, 0.52, 0.28], [0.66, 0.6, 0.34], Math.random()) : mixc(PAL[0], PAL[1], Math.random() * (0.4 + 0.6 * edge))).map(v => v * 1.3) : mixc([0.42, 0.25, 0.1], [0.84, 0.62, 0.28], Math.random());
                // daun pohon hidup memakai tone yang sama dengan jarum pinus: hijau sage/zaitun kalem, sedikit kekuningan, ujung luar lebih terang
                const col = T.green ? lin((Math.random() < 0.06 ? mixc([0.5, 0.48, 0.28], [0.62, 0.58, 0.34], Math.random()) : mixc([0.3, 0.35, 0.19], [0.6, 0.64, 0.4], Math.random() * (0.35 + 0.65 * edge))).map(v => Math.min(1, v * (0.78 + 0.32 * edge))))
                    : lin(base.map(v => Math.min(1, v * (0.68 + 0.4 * edge))));
                const Nn = out.clone().multiplyScalar(0.7).addScaledVector(nrm, 0.3).normalize(), u0 = Math.random() < 0.5 ? 0 : 0.5;
                for (let cross = 0; cross < (T.green || T.birch || Math.random() < 0.35 ? 2 : 1); cross++) { // pohon hidup: selalu 2 bidang bersilang, tajuk bervolume dari samping
                    const sd2 = cross ? nrm.clone() : side, bs = P.clone().addScaledVector(fwd, -L * 0.08);
                    const c0v = bs.clone().addScaledVector(sd2, -Wd), c1 = bs.clone().addScaledVector(sd2, Wd), c2 = c1.clone().addScaledVector(fwd, L), c3 = c0v.clone().addScaledVector(fwd, L);
                    const mid0 = c0v.clone().lerp(c3, 0.5).addScaledVector(UP, -droop * 0.35), mid1 = c1.clone().lerp(c2, 0.5).addScaledVector(UP, -droop * 0.35); c2.y -= droop; c3.y -= droop;
                    const vv = [[c0v, 0, 0], [c1, 0.5, 0], [mid1, 0.5, 0.5], [mid0, 0, 0.5], [c3, 0, 1], [c2, 0.5, 1]].map(([pp, uu, vq]) => { UVX = u0 + uu * 0.998 + 0.001; UVY = vq * 0.97 + 0.02; return vtx(g, pp.x, pp.y, pp.z, col, Nn.x, Nn.y, Nn.z); });
                    g.i.push(vv[0], vv[1], vv[2], vv[0], vv[2], vv[3], vv[3], vv[2], vv[5], vv[3], vv[5], vv[4]);
                }
            }
            UVX = UVY = 0.002; LEAF = 0;
        };
        const branch = (p, dir, len, r, depth) => {
            // dahan melengkung & mengecil, terdiri dari beberapa cincin; anak dahan tumbuh darinya
            const segs = depth === 0 ? 8 : depth < 3 ? 5 : 3, pts = [p.clone()], rads = [], d = dir.clone(), q = p.clone();
            const bAx = new V3(rnd(-1, 1), 0, rnd(-1, 1)).normalize(), bend = rnd(-0.35, 0.35) * (depth ? 1 : 0.45), last = depth >= T.depth;
            for (let i = 1; i <= segs; i++) {
                d.applyAxisAngle(bAx, bend / segs); d.x += rnd(-0.06, 0.06); d.z += rnd(-0.06, 0.06);
                if (depth > 0) d.y += T.green ? 0.035 : -0.012; d.normalize();
                q.addScaledVector(d, len / segs); pts.push(q.clone());
            }
            const rEnd = r * (last ? 0.3 : 0.62);
            for (let i = 0; i <= segs; i++) { const t = i / segs; let rr = r + (rEnd - r) * Math.pow(t, 0.85); if (depth === 0) rr *= 1 + 0.75 * Math.pow(Math.max(0, 1 - t * 5), 2.2); rads.push(rr); }
            limb(pts, rads);
            if (T.snag && depth === 0) { // puncak patah + beberapa tunggul pendek
                for (let k = 0; k < 2; k++) { const sp = pts[Math.floor(segs * rnd(0.4, 0.7))], nd = new V3(rnd(-1, 1), rnd(0.2, 0.6), rnd(-1, 1)).normalize(); limb([sp.clone(), sp.clone().addScaledVector(nd, 0.35), sp.clone().addScaledVector(nd, 0.7)], [r * 0.4, r * 0.28, r * 0.12]); }
            }
            if (last) { if (T.leaf) leaves([q.x, q.y, q.z], T.leaf, d); return; }
            const kids = T.kids[0] + Math.floor(Math.random() * (T.kids[1] - T.kids[0] + 1));
            for (let k = 0; k < kids; k++) {
                const main = k === 0 && !T.snag, ti = main ? segs : Math.max(1, Math.min(segs, Math.round(segs * (T.birch && depth === 0 ? rnd(0.55, 1) : rnd(0.5, 1))))), sp = pts[ti], sr = rads[ti];
                const nd = d.clone().applyAxisAngle(new V3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize(), rnd(T.spread[0], T.spread[1]) * (main ? 0.4 : 1)); nd.y = Math.max(nd.y, 0.1); nd.normalize();
                const cr = main ? sr * 0.97 : Math.min(sr * 0.78, r * rnd(0.42, 0.6));
                // mulai di dalam induk supaya sambungan tidak pernah terbuka
                branch(sp.clone().addScaledVector(main ? d : nd, -Math.max(cr, sr) * 1.2), nd, len * (main ? rnd(0.6, 0.78) : T.birch ? rnd(0.36, 0.55) : rnd(0.52, 0.76)), cr, depth + 1);
            }
            if (T.leaf && depth >= T.depth - (T.dense || T.green ? 2 : 1) && Math.random() < (T.dense || T.green ? 0.95 : 0.5)) { const m = pts[Math.floor(segs / 2)]; leaves([m.x, m.y, m.z], Math.ceil(T.leaf / 2), d); }
        };
        const la = rnd(0, 6.283);
        if (T.pine) { // ---------- pinus (gaya Scots pine): batang meruncing & melengkung, dahan jarang tak beraturan, gumpalan jarum datar berlapis di ujung dahan ----------
            const H = T.h * rnd(0.9, 1.1), r0 = T.r * rnd(0.9, 1.1), bph = rnd(0, 6.283), ba = la + rnd(-1, 1);
            const leanX = Math.cos(la) * T.lean, leanZ = Math.sin(la) * T.lean;
            const at = y => { const t = Math.max(0, y) / H, b = T.bend * Math.sin(t * Math.PI * 1.25 + bph) * t * 1.6 + T.bend * 0.25 * Math.sin(t * 9 + bph) * t;
                return new V3(leanX * y + Math.cos(ba) * b, y, leanZ * y + Math.sin(ba) * b); };
            const rAt = y => { const t = Math.min(1, Math.max(0, (y + 0.25) / (H + 0.25))); return r0 * Math.pow(1 - t, 0.8) + 0.014; };
            { const pts = [], rads = []; for (let i = 0; i <= 16; i++) { const y = -0.25 + (H + 0.25) * i / 16; pts.push(at(y)); let rr = rAt(y); if (i < 3) rr *= 1 + 0.9 * Math.pow(1 - i / 3, 2); rads.push(rr); } limb(pts, rads); }
            for (let k = 0; k < 5; k++) { const a = la + k / 5 * 6.283 + rnd(-0.3, 0.3), d = new V3(Math.cos(a), 0, Math.sin(a)), L = rnd(0.5, 0.9) * r0 / 0.3; limb([at(0.35).addScaledVector(d, r0 * 0.3), at(0).addScaledVector(d, r0 * 1.3).add(new V3(0, 0.02, 0)), at(0).addScaledVector(d, r0 * 1.3 + L).add(new V3(0, -0.12, 0))], [r0 * 0.4, r0 * 0.3, 0.03]); } // akar banir
            const NPAL = [[0.3, 0.35, 0.19], [0.6, 0.64, 0.4]]; // hijau sage/zaitun kalem seperti referensi
            const needleCol = (edge, rel) => { const b = Math.random() < 0.06 ? mixc([0.5, 0.48, 0.28], [0.62, 0.58, 0.34], Math.random()) : mixc(NPAL[0], NPAL[1], Math.random() * (0.35 + 0.65 * edge)); return lin(b.map(v => Math.min(1, v * (0.78 + 0.32 * edge) * (0.9 + 0.2 * rel)))); };
            // satu tunas jarum: 3 bidang bersilang di sekitar sumbu tunas (bintang), jadi bervolume dari sudut mana pun, tidak tipis dari samping
            const tuft = (B, dir, L, col, Nn, planes = 3) => {
                const a0 = new V3().crossVectors(dir, Math.abs(dir.y) < 0.95 ? UP : new V3(1, 0, 0)).normalize(), b0 = new V3().crossVectors(dir, a0).normalize(), Wd = L * 0.5, rot = rnd(0, 1);
                for (let k = 0; k < planes; k++) {
                    const th = (k / planes + rot) * Math.PI, sd = a0.clone().multiplyScalar(Math.cos(th)).addScaledVector(b0, Math.sin(th)), u0 = Math.random() < 0.5 ? 0 : 0.5;
                    const c0v = B.clone().addScaledVector(sd, -Wd), c1 = B.clone().addScaledVector(sd, Wd), c2 = c1.clone().addScaledVector(dir, L), c3 = c0v.clone().addScaledVector(dir, L);
                    const mid0 = c0v.clone().lerp(c3, 0.5), mid1 = c1.clone().lerp(c2, 0.5);
                    const vv = [[c0v, 0, 0], [c1, 0.5, 0], [mid1, 0.5, 0.5], [mid0, 0, 0.5], [c3, 0, 1], [c2, 0.5, 1]].map(([pp, uu, vq]) => { UVX = u0 + uu * 0.998 + 0.001; UVY = vq * 0.97 + 0.02; return vtx(g, pp.x, pp.y, pp.z, col, Nn.x, Nn.y, Nn.z); });
                    g.i.push(vv[0], vv[1], vv[2], vv[0], vv[2], vv[3], vv[3], vv[2], vv[5], vv[3], vv[5], vv[4]);
                }
                UVX = UVY = 0.002;
            };
            // ---------- tajuk kerucut cemara: dahan rapat sampai dekat tanah, terkulai lalu ujungnya naik, jarum lebat di sepanjang dahan ----------
            const cb = H * T.cb, topY = H * 0.97;
            // ranting jarum: tunas silang mengikuti arah dir (sedikit terkulai), panjang L
            const twig = (B, dir, L, rel, edge, planes = 2) => { L *= T.lsz; const lowY = B.y + Math.min(0, dir.y) * L; if (lowY < 0.2) { if (B.y < 0.25) return; dir = dir.clone(); dir.y = Math.max(dir.y, (0.2 - B.y) / L); dir.normalize(); } L /= T.lsz; // ranting tidak menembus tanah
                const Nn = dir.clone().setY(0).normalize().addScaledVector(UP, 0.8).normalize(); tuft(B, dir, L * T.lsz, needleCol(edge, rel), Nn, planes); };
            // tunggul dahan mati di batang bawah (hanya bila ada batang telanjang)
            for (let y = 0.6; y < cb - 0.3; y += rnd(0.4, 0.8)) { const a = rnd(0, 6.283), d = new V3(Math.cos(a), rnd(-0.4, 0), Math.sin(a)).normalize(), P = at(y), L = rnd(0.2, 0.5); limb([P.clone(), P.clone().addScaledVector(d, L * 0.5), P.clone().addScaledVector(d, L)], [rAt(y) * 0.22, rAt(y) * 0.14, 0.012]); }
            let wi = 0;
            for (let y = cb; y < topY - 0.25; y += T.wh * rnd(0.8, 1.2), wi++) {
                const rel = (y - cb) / Math.max(0.5, topY - cb), nB = Math.max(4, Math.round(T.nb * (1 - rel * 0.35))), rot = wi * 2.4;
                for (let b = 0; b < nB; b++) {
                    const a = rot + b / nB * 6.283 + rnd(-0.3, 0.3), out = new V3(Math.cos(a), 0, Math.sin(a));
                    // profil kerucut: panjang turun lurus ke pucuk; dahan bawah sedikit lebih pendek (membulat di kaki)
                    const Lb = (T.bl * Math.pow(1 - rel, 1.05) * (rel < 0.08 ? 0.85 + rel * 1.9 : 1) + 0.25) * rnd(0.82, 1.15);
                    const pitch = -0.32 + 0.55 * rel + rnd(-0.06, 0.06), sag = Lb * (0.16 + 0.12 * (1 - rel)), upTip = Lb * 0.22;
                    const P0 = at(y), pts = [], rads = [], rb = Math.max(0.018, Math.min(0.075, rAt(y) * 0.32));
                    for (let k = 0; k <= 5; k++) { const t = k / 5; pts.push(P0.clone().addScaledVector(out, Lb * t).add(new V3(0, Math.sin(pitch) * Lb * t - sag * t * t + upTip * Math.pow(t, 3), 0))); rads.push(rb * (1 - t * 0.8)); }
                    { // dahan bawah tidak boleh menembus tanah: lengkung turunnya dipadatkan supaya ujung tetap >= 0.45 m (tanpa ini pohon terlihat tenggelam)
                        let minY = 1e9; for (const q of pts) minY = Math.min(minY, q.y);
                        const floor = Math.min(0.45, P0.y * 0.6); if (minY < floor) { const k = Math.max(0, (P0.y - floor) / Math.max(1e-3, P0.y - minY)); for (const q of pts) if (q.y < P0.y) q.y = P0.y + (q.y - P0.y) * k; }
                    }
                    pts[0].addScaledVector(out, -rAt(y) * 0.6); limb(pts, rads);
                    LEAF = 1;
                    // ranting jarum berpasangan di sepanjang dahan, condong ke depan & terkulai (khas cemara), lebih pendek ke ujung
                    const step = 0.32 + 0.08 * Lb / T.bl;
                    for (let t = Math.max(0.06, 0.3 / Lb); t < 0.97; t += step / Lb) {
                        const k = Math.min(4, Math.floor(t * 5)), P = pts[k].clone().lerp(pts[k + 1], t * 5 - k), tl = (0.55 + 0.5 * (1 - t)) * Math.min(1, 0.45 + Lb * 0.35), edge = 0.4 + 0.6 * t;
                        for (const sd of [-1, 1]) { const d = out.clone().applyAxisAngle(UP, sd * rnd(0.55, 1.0)); d.y = rnd(-0.45, -0.1) * (1 - rel * 0.5); d.normalize(); twig(P.clone().addScaledVector(d, -tl * 0.15), d, tl, rel, edge); }
                        if (Math.random() < 0.55) { const d = out.clone().applyAxisAngle(UP, rnd(-0.5, 0.5)); d.y = rnd(0.25, 0.7); d.normalize(); twig(P, d, tl * 0.75, rel, Math.min(1, edge + 0.2)); } // tunas atas
                        if (Math.random() < 0.4) { const d = out.clone().applyAxisAngle(UP, rnd(-0.6, 0.6)); d.y = rnd(-1, -0.6); d.normalize(); twig(P, d, tl * 0.7, rel, edge * 0.7); } // ranting gantung di bawah dahan
                    }
                    { const tip = pts[5], d = tip.clone().sub(pts[4]).normalize(); d.y += 0.15; d.normalize(); twig(tip.clone().addScaledVector(d, -0.2), d, 0.75, rel, 1, 3); } // ujung dahan
                    LEAF = 0;
                }
            }
            // pucuk runcing: tunas tegak bertumpuk & tunas pendek di sekeliling
            LEAF = 1;
            for (let y = topY - 0.6; y < H + 0.1; y += 0.22) { const P = at(Math.min(H, y)), f = (y - (topY - 0.6)) / (H + 0.1 - (topY - 0.6));
                for (let q = 0; q < 3; q++) { const a = q / 3 * 6.283 + y * 3, d = new V3(Math.cos(a) * (0.7 - f * 0.5), 1, Math.sin(a) * (0.7 - f * 0.5)).normalize(); twig(P, d, 0.55 * (1 - f * 0.5), 1, 1); } }
            twig(at(H).clone().addScaledVector(UP, -0.25), UP.clone(), 0.7, 1, 1);
            LEAF = 0; UVX = UVY = 0.002;
            return finish(g);
        }
        if (T.multi) for (let t = 0; t < T.multi; t++) { // rumpun batang yang sedikit condong keluar
            const a = la + t / T.multi * 6.283 + rnd(-0.4, 0.4), o = rnd(0.12, 0.3), lean = T.lean * rnd(0.6, 1.4), sm = t === T.multi - 1 && T.multi > 3 ? 0.55 : 1;
            branch(new V3(Math.cos(a) * o, -0.25, Math.sin(a) * o), new V3(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize(), T.h * rnd(0.85, 1.05) * sm, T.r * rnd(0.8, 1.05) * sm, 0);
        }
        else branch(new V3(0, -0.25, 0), new V3(Math.cos(la) * T.lean, 1, Math.sin(la) * T.lean).normalize(), T.h, T.r, 0);
        if (T.dome && SKEL.length > 8) { // ---------- tajuk kubah: gumpalan daun bergelombang di kulit elipsoid, tiap gumpal disambung ranting ke dahan terdekat ----------
            let maxY = -1e9; for (const q of SKEL) maxY = Math.max(maxY, q.y);
            const crown = SKEL.filter(q => q.y > maxY * 0.35); let cx = 0, cz = 0; for (const q of crown) { cx += q.x; cz += q.z; } cx /= crown.length; cz /= crown.length;
            let rad = 0; for (const q of crown) rad = Math.max(rad, Math.hypot(q.x - cx, q.z - cz));
            const yLo = maxY * 0.42, yHi = maxY * 1.08, cy = (yLo + yHi) / 2, ry = (yHi - yLo) / 2, rx = Math.max(rad * 1.05, ry * 0.9), sd = Math.random() * 50;
            const area = 4 * Math.PI * Math.pow((rx * rx * 2 + ry * ry) / 3, 1), nC = Math.min(80, Math.round(area * 0.55));
            const sav = T.ls; T.ls = Math.min(0.85, Math.max(0.6, rx * 0.22));
            for (let c = 0; c < nC; c++) {
                const u = Math.random() * 6.283, v = rnd(-0.45, 1), sv = Math.sqrt(1 - v * v), d = new V3(Math.cos(u) * sv, v, Math.sin(u) * sv);
                const lump = 0.86 + 0.22 * noise2(d.x * 2.1 + sd, d.z * 2.1 + d.y * 1.7, 81) + 0.08 * noise2(d.x * 5 + sd, d.y * 5 - d.z * 3, 83); // gumpalan bergelombang seperti awan
                const P = new V3(cx + d.x * rx * lump * rnd(0.85, 1.02), cy + d.y * ry * lump * rnd(0.85, 1.02), cz + d.z * rx * lump * rnd(0.85, 1.02));
                let best = null, bd = 1e9; for (let k = 0; k < SKEL.length; k += 2) { const q = SKEL[k], dd = q.distanceToSquared(P); if (dd < bd) { bd = dd; best = q; } }
                if (best && bd > 0.09) { const mid = best.clone().lerp(P, 0.5); mid.y += 0.08; limb([best.clone(), mid, P.clone()], [0.03, 0.02, 0.012]); } // ranting penyambung
                leaves([P.x, P.y, P.z], 7, d.clone().multiplyScalar(0.7).addScaledVector(UP, 0.3).normalize());
            }
            T.ls = sav;
        }
        return finish(g);
    }
    function buildCliff(v = 0) {
        const P = [], C = [], I = [], sd = v * 37.1 + Math.random() * 20, V = THREE.Vector3;
        const baseW = [5.5, 7.5, 4.5, 9][v % 4], nSlab = 3 + (v % 4) + Math.floor(Math.random() * 2);
        let y = -0.8, cx = 0, cz = 0;
        for (let si = 0; si < nSlab; si++) {
            const th = rnd(1.2, 2.6), w = baseW * rnd(0.85, 1) * (1 - si / nSlab * 0.35), d = w * rnd(0.6, 0.85), rad = Math.min(th * 0.28, 0.32);
            const g = new THREE.BoxGeometry(w, th, d, Math.max(5, Math.round(w * 2.5)), 4, Math.max(4, Math.round(d * 2.5)));
            const p = g.attributes.position, hx = w / 2, hy = th / 2, hz = d / 2, rot = rnd(-0.35, 0.35), cr = Math.cos(rot), srn = Math.sin(rot), q = new V();
            const ox = cx + rnd(-0.3, 0.3) * w * 0.15, oz = cz + rnd(-0.3, 0.3) * d * 0.15, oy = y + th / 2;
            for (let i = 0; i < p.count; i++) {
                q.fromBufferAttribute(p, i);
                const inn = new V(Math.max(-hx + rad, Math.min(hx - rad, q.x)), Math.max(-hy + rad, Math.min(hy - rad, q.y)), Math.max(-hz + rad, Math.min(hz - rad, q.z)));
                const dir = q.clone().sub(inn); if (dir.lengthSq() > 1e-8) q.copy(inn).addScaledVector(dir.normalize(), rad);
                let wx = ox + q.x * cr - q.z * srn, wz = oz + q.x * srn + q.z * cr, wy = oy + q.y;
                const out = new V(q.x / hx, q.y / hy * 0.6, q.z / hz).normalize();
                const e = fbm2(wx * 0.45 + sd, wz * 0.45 + wy * 0.7, 4, 3) * 0.38 + noise2(wx * 1.6 + sd, wy * 2.2 + wz * 1.6, 5) * 0.08;
                const undercut = q.y < -hy * 0.3 ? -0.25 * sstep(-hy * 0.3, -hy, q.y) : 0;
                wx += out.x * (e + undercut) * th; wz += out.z * (e + undercut) * th; wy += out.y * e * th * 0.5;
                p.setXYZ(i, wx, wy, wz);
            }
            const base = P.length / 3; P.push(...p.array); for (const k of g.index.array) I.push(k + base);
            g.dispose();
            y += th * rnd(0.6, 0.78); cx = ox; cz = oz;
        }
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setIndex(I); geo.computeVertexNormals();
        const p = geo.attributes.position, nm = geo.attributes.normal;
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), yy = p.getY(i), z = p.getZ(i), ny = nm.getY(i);
            const band = noise2(yy * 2.2 + sd, x * 0.1, 15) * 0.5 + 0.5, n2 = noise2(x * 0.7 + sd, z * 0.7 + yy * 0.5, 17) * 0.5 + 0.5;
            let c = mixc([0.56, 0.46, 0.35], [0.78, 0.65, 0.5], band * 0.6 + n2 * 0.4);
            if (ny < -0.25) c = c.map(t => t * 0.62);
            C.push(...lin(c));
        }
        geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return withLeafAttr(geo);
    }
    function buildRubble() {
        const P = [], C = [], N = [];
        for (let k = 0; k < 16; k++) {
            const g = chunkGeo(0), s = 0.035 + 0.14 * Math.pow(Math.random(), 2.2), a = rnd(0, 6.283), r = Math.sqrt(Math.random()) * 0.75;
            const m = new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * r, s * 0.2, Math.sin(a) * r), new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(-0.4, 0.4), rnd(0, 6.283), rnd(-0.4, 0.4))), new THREE.Vector3(s * rnd(0.8, 1.3), s * rnd(0.6, 1), s * rnd(0.7, 1.1)));
            g.applyMatrix4(m); const p = g.attributes.position, n = g.attributes.normal, tone = Math.random();
            const base = tone < 0.5 ? mixc([0.42, 0.36, 0.29], [0.6, 0.52, 0.42], Math.random()) : tone < 0.8 ? mixc([0.5, 0.4, 0.28], [0.7, 0.56, 0.38], Math.random()) : [0.36, 0.34, 0.32];
            for (let i = 0; i < p.count; i++) { P.push(p.getX(i), p.getY(i), p.getZ(i)); N.push(n.getX(i), n.getY(i), n.getZ(i)); const lit = 0.75 + 0.35 * Math.max(0, n.getY(i)); C.push(...lin(base.map(t => t * lit))); }
            g.dispose();
        }
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return withLeafAttr(geo);
    }
    function buildBamboo(v = 0) { // rumpun batang beruas dengan cincin buku, pucuk melengkung, ranting bersemprot daun panjang sempit
        const g = GB(), V3 = THREE.Vector3, n = 7 + (v % 3) * 3 + Math.floor(Math.random() * 3), sd = Math.random() * 100; UVX = UVY = 0.002; LEAF = 0;
        const tube = (a, b, r0, r1, col) => {
            const d = b.clone().sub(a).normalize(), s1 = new V3().crossVectors(d, Math.abs(d.y) < 0.9 ? new V3(0, 1, 0) : new V3(1, 0, 0)).normalize(), s2 = new V3().crossVectors(d, s1), base = g.p.length / 3;
            for (const [P, r] of [[a, r0], [b, r1]]) for (let k = 0; k < 4; k++) { const t = k / 4 * 6.283, nx = s1.x * Math.cos(t) + s2.x * Math.sin(t), ny = s1.y * Math.cos(t) + s2.y * Math.sin(t), nz = s1.z * Math.cos(t) + s2.z * Math.sin(t); vtx(g, P.x + nx * r, P.y + ny * r, P.z + nz * r, col, nx, ny, nz); }
            for (let k = 0; k < 4; k++) { const k2 = (k + 1) % 4; g.i.push(base + k, base + k2, base + 4 + k, base + k2, base + 4 + k2, base + 4 + k); }
        };
        const leafSpray = (P, dir) => {
            LEAF = 1; const m = 4 + Math.floor(Math.random() * 3);
            for (let l = 0; l < m; l++) {
                const a = (l / m - 0.5) * 1.8 + rnd(-0.2, 0.2), side0 = new V3().crossVectors(dir, new V3(0, 1, 0)).normalize();
                const lt = dir.clone().applyAxisAngle(new V3(0, 1, 0), a); lt.y -= rnd(0.35, 0.8); lt.normalize(); const side = new V3().crossVectors(lt, new V3(0, 1, 0)).normalize(); if (side.lengthSq() < 0.01) side.copy(side0);
                const L = rnd(0.17, 0.28), W = L * rnd(0.1, 0.14), N = new V3().crossVectors(side, lt).normalize(); if (N.y < 0) N.negate(); N.y += 0.4; N.normalize();
                const yel = Math.random() < 0.12, col = lin(yel ? mixc([0.55, 0.52, 0.2], [0.68, 0.6, 0.26], Math.random()) : mixc([0.16, 0.3, 0.07], [0.32, 0.46, 0.14], Math.random()));
                const p0 = P, p1 = P.clone().addScaledVector(lt, L * 0.35).addScaledVector(side, W), p2 = P.clone().addScaledVector(lt, L * 0.35).addScaledVector(side, -W), p3 = P.clone().addScaledVector(lt, L * 0.4).addScaledVector(N, W * 0.25), p4 = P.clone().addScaledVector(lt, L);
                p4.y -= L * 0.18; const ids = [p0, p1, p3, p2, p4].map(q => vtx(g, q.x, q.y, q.z, col, N.x, N.y, N.z));
                g.i.push(ids[0], ids[1], ids[2], ids[2], ids[1], ids[4], ids[0], ids[2], ids[3], ids[2], ids[4], ids[3]);
            }
            LEAF = 0;
        };
        for (let c = 0; c < n; c++) {
            const a = Math.random() * 6.283, o = Math.sqrt(Math.random()) * (0.35 + n * 0.04), H = rnd(6.5, 10.5) * (Math.random() < 0.2 ? 0.55 : 1), R = rnd(0.035, 0.055) * H / 8.5;
            const lean = rnd(0.03, 0.1) + o * 0.08, dir = new V3(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize(), arch = new V3(Math.cos(a), 0, Math.sin(a)), base = new V3(Math.cos(a) * o, -0.25, Math.sin(a) * o);
            const age = Math.random(), green = mixc([0.2, 0.36, 0.1], [0.46, 0.5, 0.18], age * 0.8), nodeH = rnd(0.28, 0.38), bend = rnd(0.06, 0.16);
            const at = s0 => base.clone().addScaledVector(dir, s0).addScaledVector(arch, Math.pow(s0 / H, 2.2) * H * bend);
            const ys = []; for (let y = 0; y < H;) { const step = nodeH * (y < 1.2 ? 0.55 : 1) * rnd(0.92, 1.08); ys.push([y, 1]); ys.push([y + 0.025, 0.5]); ys.push([y + step * 0.5, 0]); ys.push([y + step - 0.03, 0.2]); y += step; }
            const S6 = 8, b0 = g.p.length / 3, RW = S6 + 1;
            for (const [y, nd] of ys) {
                const t = y / H, P = at(y), d = at(Math.min(H, y + 0.05)).sub(at(Math.max(0, y - 0.05))).normalize(), ax = new V3().crossVectors(d, new V3(0, 0, 1)).normalize(), bx = new V3().crossVectors(d, ax);
                const r = R * (1 - t * 0.65) * (1 + (nd === 1 ? 0.1 : 0));
                for (let k = 0; k <= S6; k++) {
                    const th = k / S6 * 6.283, nx = ax.x * Math.cos(th) + bx.x * Math.sin(th), ny = ax.y * Math.cos(th) + bx.y * Math.sin(th), nz = ax.z * Math.cos(th) + bx.z * Math.sin(th);
                    let col = mixc(green, mixc(green, [0.62, 0.6, 0.3], 0.5), (noise2(Math.cos(th) * 1.3 + sd + c, y * 1.5, 61) * 0.5 + 0.5) * 0.45);
                    if (nd === 1) col = mixc(col, [0.2, 0.22, 0.1], 0.65); else if (nd === 0.2) col = mixc(col, [0.78, 0.8, 0.7], 0.35); // cincin buku gelap, pita lilin putih di bawahnya
                    if (y < 1.1 && nd !== 1) col = mixc(col, [0.45, 0.36, 0.22], sstep(1.1, 0.2, y) * 0.7 * (noise2(th + c, y * 3, 63) > -0.2 ? 1 : 0.3)); // sisa pelepah kering di pangkal
                    vtx(g, P.x + nx * r, P.y + ny * r, P.z + nz * r, lin(col), nx, ny, nz);
                }
            }
            for (let i = 0; i < ys.length - 1; i++) for (let k = 0; k < S6; k++) { const o2 = b0 + i * RW + k; g.i.push(o2, o2 + 1, o2 + RW, o2 + 1, o2 + RW + 1, o2 + RW); }
            // ranting dengan semprotan daun dari buku-buku atas
            for (const [y, nd] of ys) {
                if (nd !== 1 || y < H * 0.32) continue; const tw = 1 + Math.floor(Math.random() * 2.6);
                for (let q = 0; q < tw; q++) {
                    const P = at(y), ta = Math.random() * 6.283, td = new V3(Math.cos(ta), rnd(0.15, 0.55), Math.sin(ta)).addScaledVector(arch, 0.4).normalize(), tl = rnd(0.35, 0.8) * (1.1 - y / H * 0.5);
                    const e = P.clone().addScaledVector(td, tl); e.y -= tl * 0.15; tube(P, e, 0.007, 0.004, lin([0.36, 0.42, 0.16]));
                    for (let sp = 0; sp < 4; sp++) { const f = 0.25 + sp * 0.25, q2 = P.clone().lerp(e, f); leafSpray(q2, td.clone().setY(0).normalize()); }
                }
            }
            leafSpray(at(H), arch.clone());
        }
        return finish(g);
    }
    // id stabil dipakai saat simpan map (urutan tombol boleh berubah)
    const PLANTS = [
        { id: 'reed', name: 'Ilalang tinggi', variants: 3, build: buildReed, minD: 0.55, dens: 1.1, max: 6000, shadow: true, sway: 0.12, tilt: 0.12 },
        { id: 'bush', name: 'Semak', variants: 3, build: buildBush, atlas: true, aoH: 1.1, minD: 1.3, dens: 0.25, max: 2500, shadow: true, sway: 0.04, tilt: 0.05 },
        { id: 'fern', name: 'Pakis', variants: 2, build: buildFern, minD: 0.9, dens: 0.45, max: 3000, shadow: true, sway: 0.07, tilt: 0.1 },
        { id: 'weed', name: 'Gulma kering', variants: 2, build: buildWeed, minD: 0.45, dens: 0.9, max: 6000, shadow: true, aoH: 0.35, sway: 0.1, tilt: 0.15 },
        { id: 'flower', name: 'Bunga liar', variants: 3, build: buildFlower, minD: 0.35, dens: 1.3, max: 6000, shadow: true, sway: 0.12, tilt: 0.1, aoH: 0.3 },
        { id: 'deadtree', name: 'Pohon mati', tree: true, variants: 6, build: buildTree, minD: 3.5, dens: 0.02, max: 800, shadow: true, sway: 0.006, tilt: 0.04, slope: 0.6, stamp: true },
        { id: 'rock', name: 'Batu', solid: true, rockTex: [2.4, 0.5], variants: 4, build: buildRock, minD: 0.9, dens: 0.18, max: 2000, shadow: true, sway: 0, tilt: 0.4 },
        { id: 'leafytree', name: 'Pohon rimbun', tree: true, variants: 3, build: v => buildTree(6 + v), minD: 5, dens: 0.02, max: 500, shadow: true, sway: 0.008, tilt: 0.03, slope: 0.6, stamp: true },
        { id: 'cliff', name: 'Tebing batu', solid: true, cliff: true, rockTex: [1, 1], variants: 4, build: buildCliff, minD: 2.6, dens: 0.02, max: 900, shadow: true, sway: 0, tilt: 0.06, stamp: true },
        { id: 'bigtree', name: 'Pohon besar rindang', tree: true, variants: 2, build: v => buildTree(9 + v), minD: 8, dens: 0.01, max: 250, shadow: true, sway: 0.006, tilt: 0.02, slope: 0.5, stamp: true },
        { id: 'broadleaf', name: 'Daun lebar', variants: 3, build: buildBroadleaf, minD: 0.8, dens: 0.5, max: 3000, shadow: true, sway: 0.05, tilt: 0.12 },
        { id: 'clover', name: 'Semanggi', variants: 3, build: buildClover, minD: 0.35, dens: 1.6, max: 7000, shadow: false, sway: 0.06, tilt: 0.05 },
        { id: 'mossrock', name: 'Batu berlumut', solid: true, rockTex: [2.4, 0], variants: 4, build: buildMossRock, minD: 1, dens: 0.15, max: 1500, shadow: true, sway: 0, tilt: 0.4 },
        { id: 'birch', name: 'Birch musim gugur', tree: true, birch: true, variants: 2, build: v => buildTree(11 + v), minD: 6, dens: 0.01, max: 400, shadow: true, sway: 0.008, tilt: 0.02, slope: 0.5, stamp: true },
        { id: 'mask_grass', name: 'Rumput saja', mask: 0 },
        { id: 'mask_leaves', name: 'Daun kering saja', mask: 1 },
        { id: 'mask_pebbles', name: 'Kerikil saja', mask: 2 },
        { id: 'rubble', name: 'Pecahan batu', solid: true, variants: 3, build: buildRubble, minD: 0.9, dens: 0.6, max: 4000, shadow: true, sway: 0, tilt: 0.1 },
        { id: 'bamboo', name: 'Bambu', tree: true, bamboo: true, variants: 3, build: v => buildBamboo(v), minD: 4.5, dens: 0.012, max: 300, shadow: true, sway: 0.004, tilt: 0.02, slope: 0.5, stamp: true },
        { id: 'pine', name: 'Pinus', tree: true, needle: true, variants: 3, build: v => buildTree(13 + v), minD: 4.5, dens: 0.015, max: 500, shadow: true, sway: 0.005, tilt: 0.015, slope: 0.55, stamp: true }
    ];
    TP.PLANTS = PLANTS;
    const FL = PLANTS.map(() => []);
    const TREE_K = PLANTS.map((P, k) => P.tree ? k : -1).filter(k => k >= 0);
    const plantGroup = new THREE.Group(); plantGroup.name = 'TerraPlants'; scene.add(plantGroup);
    // Geometri tanaman dibuat saat jenis itu pertama kali dipakai (map kosong tidak membayar biaya pohon & tebing)
    const fMeshes = PLANTS.map(() => null);
    /* Normal tajuk dibulatkan + oklusi tajuk, per gumpalan lokal (pohon besar bergumpal banyak dinaungi per gumpal).
     * aCN.xyz = normal bola gumpalan, aCN.w = 0 di inti tajuk (gelap) .. 1 di kulit luar (terang). */
    function addCrown(g) {
        const p = g.attributes.position, lf = g.attributes.aLeaf, n = p.count, A = new Float32Array(n * 4); if (!lf) return g;
        const L = []; for (let i = 0; i < n; i++) if (lf.getX(i) > 0.5) L.push(i);
        if (!L.length) { for (let i = 0; i < n; i++) { A[i * 4 + 1] = 1; A[i * 4 + 3] = 1; } g.setAttribute('aCN', new THREE.BufferAttribute(A, 4)); return g; }
        // gumpalan ala k-means (maks 5) atas posisi daun
        const K = Math.min(5, Math.max(1, Math.round(L.length / 400))), C = []; for (let c = 0; c < K; c++) { const i = L[Math.floor((c + 0.5) / K * L.length)]; C.push([p.getX(i), p.getY(i), p.getZ(i), 0]); }
        const asg = new Int32Array(n);
        for (let it = 0; it < 6; it++) {
            const S2 = C.map(() => [0, 0, 0, 0]);
            for (const i of L) { let b = 0, bd = 1e9; for (let c = 0; c < K; c++) { const dx = p.getX(i) - C[c][0], dy = (p.getY(i) - C[c][1]) * 1.3, dz = p.getZ(i) - C[c][2], d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; b = c; } } asg[i] = b; S2[b][0] += p.getX(i); S2[b][1] += p.getY(i); S2[b][2] += p.getZ(i); S2[b][3]++; }
            S2.forEach((q, c) => { if (q[3]) C[c] = [q[0] / q[3], q[1] / q[3], q[2] / q[3], 0]; });
        }
        for (const i of L) { const c = C[asg[i]], d = Math.hypot(p.getX(i) - c[0], (p.getY(i) - c[1]) * 1.25, p.getZ(i) - c[2]); if (d > c[3]) c[3] = d; }
        for (let i = 0; i < n; i++) {
            if (lf.getX(i) <= 0.5) { A[i * 4 + 1] = 1; A[i * 4 + 3] = 1; continue; }
            const c = C[asg[i]], dx = p.getX(i) - c[0], dy = (p.getY(i) - c[1]) * 1.25 + c[3] * 0.15, dz = p.getZ(i) - c[2], d = Math.hypot(dx, dy, dz) || 1;
            A[i * 4] = dx / d; A[i * 4 + 1] = dy / d; A[i * 4 + 2] = dz / d; A[i * 4 + 3] = Math.min(1, Math.pow(d / (c[3] || 1), 1.4) * 1.15 + (dy / d) * 0.15);
        }
        g.setAttribute('aCN', new THREE.BufferAttribute(A, 4)); return g;
    }
    // Posisi verteks tanaman (angin, getar daun, fade jarak): dipakai bersama oleh material utama dan depth pre-pass,
    // supaya kedalaman kedua pass sama persis
    const PLANT_VERT_PARS = 'uniform float uTime; uniform float uSway; ' + PUSH_PARS + ' attribute float aLeaf; varying float vLeaf; varying float vHY; varying vec3 vLP; uniform vec3 uLodCam; varying float vLodD; ';
    /* Peralihan LOD tanpa loncatan (dithered crossfade, seperti engine native): dalam pita jarak peralihan kedua
     * versi digambar bersamaan, masing-masing membuang piksel menurut pola dither layar yang saling melengkapi,
     * jadi pohon 3D -> LOD -> impostor larut perlahan. uLodR = (masuk mulai, masuk penuh, keluar mulai, keluar habis). */
    const LODU = { uLodCam: { value: new THREE.Vector3() } };
    const LOD_FRAG_PARS = 'uniform vec4 uLodR; varying float vLodD; float tpDith(){ return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); }';
    const LOD_FRAG = '{ float la = clamp((vLodD - uLodR.x) / max(uLodR.y - uLodR.x, 1e-3), 0., 1.), lb = 1. - clamp((vLodD - uLodR.z) / max(uLodR.w - uLodR.z, 1e-3), 0., 1.), ln = tpDith(); if (ln < 1. - la || ln >= lb) discard; }';
    const lodRange = () => ({ value: new THREE.Vector4(-2, -1, 1e6, 1e6 + 1) });
    function lodPatch(sh, lodR) {
        sh.uniforms.uLodCam = LODU.uLodCam; sh.uniforms.uLodR = lodR;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + String.fromCharCode(10) + LOD_FRAG_PARS)
            .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>' + String.fromCharCode(10) + LOD_FRAG);
    }
    const plantBeginVertex = () => `vec3 transformed = vec3(position); vLodD = distance(uLodCam, vec3(instanceMatrix[3])); ${FADE_GLSL}
   { vec3 ip = vec3(instanceMatrix[3]); float hh = max(position.y, 0.); float ph = uTime*1.4 + ip.x*.21 + ip.z*.17;
     transformed.x += (sin(ph) + .4*sin(ph*2.3+ip.z))*uSway*hh*hh; transformed.z += cos(ph*.8+ip.x)*uSway*.5*hh*hh;
     vLeaf = aLeaf; vHY = position.y; vLP = position + ip * .37; transformed += normal*sin(uTime*7. + position.x*17. + position.z*13. + ip.x)*.018*aLeaf;
     { mat4 pIM = modelMatrix*instanceMatrix; vec3 pIP = vec3(pIM[3]); ${PUSH_GLSL} } }`;
    /* Depth pre-pass daun alpha-test: tanpa ini GPU tidak bisa menolak piksel tertutup sebelum shader berjalan
     * (discard mematikan early-Z), jadi setiap lapis kartu daun dihitung penuh dengan cahaya & bayangan: di tes,
     * daun pohon 5x lebih mahal. Pre-pass menulis kedalaman dengan shader murah (tekstur alpha saja); pass utama
     * lalu tidak menulis kedalaman, dan hanya lapis terdepan yang lolos uji kedalaman sebelum shader berat berjalan. */
    function plantDepthMaterial(P, mat) {
        if (mat.userData.depthMat) return mat.userData.depthMat;
        const dm = new THREE.MeshBasicMaterial({ map: mat.map, alphaTest: mat.alphaTest, side: mat.side, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });
        dm.customProgramCacheKey = () => 'terraPlantDepth_v3_' + P.id;
        dm.onBeforeCompile = sh => {
            sh.uniforms.uTime = GU.uTime; sh.uniforms.uSway = { value: P.sway }; sh.uniforms.uTpFade = plantFade(P); sh.uniforms.uLodCam = LODU.uLodCam;
            sh.uniforms.uPush = PUSH_U.uPush; sh.uniforms.uPushT = GU.uTime; sh.uniforms.uBendK = { value: PLANT_BEND[P.id] || 0 };
            sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + String.fromCharCode(10) + PLANT_VERT_PARS + FADE_GLSL_PARS)
                .replace('#include <begin_vertex>', plantBeginVertex());
            if (P.tree) lodPatch(sh, mat.userData.lodR);
        };
        mat.userData.depthMat = dm;
        mat.depthWrite = false; // kedalaman sudah ditulis pre-pass
        return dm;
    }
    // Mesh pre-pass anak dari mesh tanaman: ikut visible induknya, berbagi buffer instans, digambar paling awal
    function attachDepthPrepass(m, P) {
        if (!m.material.alphaTest) return;
        const dm = new THREE.InstancedMesh(m.geometry, plantDepthMaterial(P, m.material), 1);
        dm.instanceMatrix = m.instanceMatrix; dm.count = 0; dm.frustumCulled = false; dm.renderOrder = -10;
        dm.castShadow = false; dm.receiveShadow = false; dm.raycast = noRay; dm.name = m.name + '_depth';
        m.add(dm); m.userData.depth = dm;
    }
    function syncDepth(m) { const dm = m && m.userData.depth; if (dm) { dm.count = m.count; dm.geometry = m.geometry; } }
    // bake: 'alb' = keluarkan albedo (dengan oklusi tajuk), 'nrm' = normal ruang-pandang + tanda daun; dipakai membuat impostor
    function plantMaterial(P, k, bake) {
        const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: P.solid ? THREE.FrontSide : THREE.DoubleSide, roughness: 0.92, metalness: 0 });
        if (P.tree || P.atlas) { mat.map = P.needle ? needleAtlas() : leafAtlas(); mat.alphaTest = 0.5; mat.alphaToCoverage = !bake; }
        mat.envMapIntensity = 0.55; if (bake) mat.toneMapped = false;
        mat.customProgramCacheKey = () => 'terraPlant_v11_' + P.id + (Q.lite ? '_lite' : '') + (bake ? '_bake' + bake : '');
        mat.userData.lodR = lodRange();
        mat.onBeforeCompile = sh => {
            sh.uniforms.uLodCam = LODU.uLodCam;
            if (P.tree && !bake) lodPatch(sh, mat.userData.lodR);
            if (bake) sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>' + String.fromCharCode(10) + (bake === 'alb'
                ? 'gl_FragColor = vec4(diffuseColor.rgb * (vLeaf > .5 ? mix(.6, 1., vAO) : bAO), 1.);'
                : 'gl_FragColor = vec4(normal * .5 + .5, vLeaf > .5 ? 1. : .5);'));
            if (Q.lite) sh.fragmentShader = '#define TP_LITE' + String.fromCharCode(10) + sh.fragmentShader; // shader ringan: tanpa noise per piksel & cahaya tembus
            sh.uniforms.uTime = GU.uTime; sh.uniforms.uSway = { value: P.sway }; sh.uniforms.uTpFade = plantFade(P);
            sh.uniforms.uPush = PUSH_U.uPush; sh.uniforms.uPushT = GU.uTime; sh.uniforms.uBendK = { value: bake ? 0 : (PLANT_BEND[P.id] || 0) };
            sh.uniforms.uAOH = { value: P.aoH || 0.45 };
            sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>' + String.fromCharCode(10) + PLANT_VERT_PARS + FADE_GLSL_PARS)
                .replace('#include <begin_vertex>', plantBeginVertex());
            sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLeaf; varying float vHY; uniform float uAOH; varying vec3 vLP;\nfloat lhash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }\nfloat lnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(lhash(i), lhash(i + vec3(1,0,0)), f.x), mix(lhash(i + vec3(0,1,0)), lhash(i + vec3(1,1,0)), f.x), f.y), mix(mix(lhash(i + vec3(0,0,1)), lhash(i + vec3(1,0,1)), f.x), mix(lhash(i + vec3(0,1,1)), lhash(i + vec3(1,1,1)), f.x), f.y), f.z); }').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb*vLeaf*' + (P.tree ? '.0' : '.16') + ';');
            // variasi warna per piksel: daun atlas berbintik halus & sebagian menguning; tanaman kecil bertekstur, lebih gelap di pangkal
            if (!P.solid) sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', P.tree || P.atlas ? `#include <color_fragment>
  #ifndef TP_LITE
  if (vLeaf > .5) { float n1 = lnoise(vLP * 3.1), n2 = lnoise(vLP * 1.2 + 7.); diffuseColor.rgb *= .88 + .24 * n1; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.06, .72), smoothstep(.55, .85, n2) * .4); }
  #endif` : `#include <color_fragment>
  #ifdef TP_LITE
  diffuseColor.rgb *= mix(.84, 1.12, smoothstep(0., uAOH * 1.6, vHY));
  #else
  { float n1 = lnoise(vLP * 9.), n2 = lnoise(vLP * 37.), n3 = lnoise(vLP * 2.3 + 3.), tip = smoothstep(0., uAOH * 1.6, vHY);
    diffuseColor.rgb *= .8 + .26 * n1 + .14 * n2; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.16, 1.07, .68), smoothstep(.55, .82, n3) * .4); diffuseColor.rgb *= mix(.84, 1.12, tip); }
  #endif`);
            // tanaman kecil: cahaya tembus yang menghormati bayangan, dan AO tanah yang memudar ke atas (pangkal gelap, ujung terang)
            if (!P.solid && !P.tree) sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
 { float hk = smoothstep(0., uAOH, vHY), lsh = 1.;
 #ifndef TP_LITE
 #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  { DirectionalLightShadow ds = directionalLightShadows[0]; lsh = getShadow(directionalShadowMap[0], ds.shadowMapSize, ds.shadowBias, ds.shadowRadius, vDirectionalShadowCoord[0]); }
 #endif
 #if NUM_DIR_LIGHTS > 0
  { vec3 Ld = directionalLights[0].direction, Vd = normalize(vViewPosition); float back = pow(max(dot(Vd, -Ld), 0.), 3.)*.7 + max(dot(-normal, Ld), 0.)*.25;
    reflectedLight.directDiffuse += diffuseColor.rgb*directionalLights[0].color*back*lsh*.4*hk; }
 #endif
 #endif
  reflectedLight.indirectDiffuse *= mix(.3, 1., hk); reflectedLight.directDiffuse *= mix(.55, 1., hk); reflectedLight.indirectSpecular *= mix(.25, 1., hk); }`);
            if (!P.solid) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', P.atlas ? 'normal = normalize(vNormal);' : P.tree ? 'normal = normalize(vNormal);\nif(vLeaf < .5) normal = normalize(normal + (viewMatrix*vec4(bP*1.7*uBarkK, 0.)).xyz);' : BLADE_N);
            if (P.tree) { // warna daun per pohon: palet baru dengan terang-gelap & detail daun asli (konsep tone sage yang sama)
                sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aTone; varying float vTone;')
                    .replace('#include <color_vertex>', '#include <color_vertex>\nvTone = aTone;');
                sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vTone;')
                    .replace('#include <color_fragment>', `#include <color_fragment>
 if(vLeaf > .5 && vTone > .5){
  float lum = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)), t = smoothstep(.012, .2, lum);
  vec3 d0, d1; // gelap -> terang (sRGB), kalem & sedikit redup seperti daun hijau sekarang
  if(vTone < 1.5){ d0 = vec3(.34, .28, .09); d1 = vec3(.84, .71, .33); }        // kuning keemasan
  else if(vTone < 2.5){ d0 = vec3(.3, .09, .05); d1 = vec3(.76, .3, .17); }     // merah maple
  else { d0 = vec3(.62, .36, .45); d1 = vec3(1., .8, .87); }                     // pink sakura
  vec3 c = pow(mix(d0, d1, t), vec3(2.2)), g = vec3(dot(c, vec3(.2126, .7152, .0722)));
  diffuseColor.rgb = mix(c, g, .12) * (.85 + .3 * smoothstep(.05, .25, lum)); }`);
            }
            if (P.tree) { // kulit batang: detail ruang dunia dengan alur tegak, normal asli merespons matahari
                sh.uniforms.uAlbH = TU.uAlbH; sh.uniforms.uNRA = TU.uNRA; sh.uniforms.uBarkK = { value: P.birch ? 0.12 : P.bamboo ? 0 : 1 }; sh.uniforms.uBirch = { value: P.birch ? 1 : 0 }; sh.uniforms.uBarkR = { value: P.bamboo ? 0.36 : 0.82 }; sh.uniforms.uTerraReady = TU.uTerraReady;
                sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTW; varying vec3 vTN; attribute vec4 aCN; varying float vAO; varying float vIB;')
                    .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n if(aLeaf > .5) objectNormal = normalize(mix(objectNormal, aCN.xyz, .72)); vAO = aCN.w;')
                    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n{ mat4 im = modelMatrix*instanceMatrix; vTW = (im*vec4(transformed,1.)).xyz; vTN = normalize(mat3(im)*objectNormal); vIB = (im*vec4(0.,0.,0.,1.)).y; }');
                sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform highp sampler2DArray uAlbH; uniform highp sampler2DArray uNRA; uniform float uBarkK; uniform float uBirch; uniform float uBarkR; uniform float uTerraReady; varying vec3 vTW; varying vec3 vTN; varying float vAO; varying float vIB; vec3 bP = vec3(0.); float bAO = 1., bRough = .82;
float bh21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
float bvn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(bh21(i), bh21(i+vec2(1.,0.)), f.x), mix(bh21(i+vec2(0.,1.)), bh21(i+1.), f.x), f.y); }`)
                    .replace('#include <color_fragment>', `#include <color_fragment>
 if(vLeaf < .5){ vec3 N = normalize(vTN), tw = pow(abs(N), vec3(4.)); tw /= dot(tw, vec3(1.));
  bRough = uBarkR;
  #ifndef TP_LITE
  if(uTerraReady > .5){
   vec2 ux = vec2(vTW.z*1.6, vTW.y*.45), uz = vec2(vTW.x*1.6, vTW.y*.45);
   vec4 ax = texture(uAlbH, vec3(ux, 4.)), az = texture(uAlbH, vec3(uz, 4.)), bx = texture(uNRA, vec3(ux, 4.)), bz = texture(uNRA, vec3(uz, 4.));
   float lum = dot(ax.rgb*tw.x + az.rgb*tw.z + vec3(.45)*tw.y, vec3(.333));
   diffuseColor.rgb *= mix(1., clamp(lum*2.1, .35, 1.35), uBarkK);
   bP = vec3(0., bx.y*2.-1., bx.x*2.-1.)*tw.x + vec3(bz.x*2.-1., bz.y*2.-1., 0.)*tw.z; bAO = mix(1., bx.a*tw.x + bz.a*tw.z + tw.y, uBarkK); }
  #endif
  #ifdef TP_LITE
  if(uBirch > .5){ float hb = vTW.y - vIB; diffuseColor.rgb = mix(vec3(.46, .45, .42), vec3(.05, .045, .04), smoothstep(1., .1, hb)*.7) * clamp(dot(diffuseColor.rgb, vec3(.333))/.8, .6, 1.05); }
  #else
  if(uBirch > .5){ // birch kertas: putih kapur dengan bercak kulit mengelupas hangat, lentisel gelap mendatar, pangkal hitam beralur
   float hb = vTW.y - vIB, sx = tw.x/(tw.x + tw.z + 1e-4); vec2 uv = vec2(mix(vTW.x, vTW.z, sx), hb);
   float n1 = bvn(vec2(uv.x*5., uv.y*34.)), n2 = bvn(vec2(uv.x*15., uv.y*34.) + 5.3), n3 = bvn(uv*vec2(4.5, 2.2) + 11.), n4 = bvn(uv*vec2(1.6, .9) + 3.), n5 = bvn(uv*vec2(7., 3.5) + 1.);
   float len = smoothstep(.7, .8, n1)*smoothstep(.3, .62, n2), peel = smoothstep(.55, .78, n3), baseD = smoothstep(1., .1, hb + (n4 - .5)*.7);
   vec3 wht = mix(vec3(.48, .47, .44), vec3(.42, .34, .26), peel*.55) * (.9 + .16*bvn(uv*vec2(3., 46.)));
   vec3 bc = mix(wht, vec3(.025, .022, .02), len*.92);
   float fis = baseD*smoothstep(.45, .7, n5*.7 + n3*.3 + baseD*.3); bc = mix(bc, vec3(.045, .04, .035)*(.7 + .6*n2), fis);
   // Albedo kulit birch asli ~0,5 (bukan putih murni) agar ikut meredup saat mendung/malam; vk hanya variasi per pohon
   float vk = clamp(dot(diffuseColor.rgb, vec3(.333))/.8, .6, 1.05);
   diffuseColor.rgb = bc*vk; bRough = mix(.6, .92, max(len, fis)); bAO *= 1. - fis*.35;
   bP += vec3(0., (n1 - .5)*.5*len, 0.) + vec3(n5 - .5, 0., n4 - .5)*fis*.8; }
  #endif
 }`)
                    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vLeaf < .5 ? bRough : .86;') // daun matte: tanpa kilau putih dari langit
                    .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= bAO; reflectedLight.directDiffuse *= mix(1., bAO, .6);')
                    // daun: tembus cahaya matahari yang menghormati peta bayangan (daun di bawah bayangan tidak berpendar),
                    // dan oklusi tajuk sehingga kanopi terbaca sebagai volume yang diterangi
                    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
 if(vLeaf > .5){ float lsh = 1.;
 #ifndef TP_LITE
 #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  { DirectionalLightShadow ds = directionalLightShadows[0]; lsh = getShadow(directionalShadowMap[0], ds.shadowMapSize, ds.shadowBias, ds.shadowRadius, vDirectionalShadowCoord[0]); }
 #endif
 #if NUM_DIR_LIGHTS > 0
  { vec3 Ld = directionalLights[0].direction, Vd = normalize(vViewPosition);
    float back = pow(max(dot(Vd, -Ld), 0.), 4.)*.85 + max(dot(-normal, Ld), 0.)*.3;
    reflectedLight.directDiffuse += diffuseColor.rgb*vec3(1.,1.08,.75)*directionalLights[0].color*back*lsh*.26; } // cahaya tembus lebih halus: daun tidak memutih saat melawan matahari
 #endif
 #endif
  reflectedLight.indirectDiffuse *= mix(.45, 1., vAO); reflectedLight.directDiffuse *= mix(.72, 1., vAO); reflectedLight.indirectSpecular *= mix(.35, 1., vAO) * .35; }`); // oklusi tajuk lebih lembut: tajuk terang merata seperti referensi
            }
            if (bake) { sh.uniforms.uSway = { value: 0 }; sh.uniforms.uTpFade = { value: new THREE.Vector4(0, 0, 1e8, 2e8) }; }
            if (P.rockTex) { // tebing & batu memakai material batu tebing hasil bake, triplanar di ruang dunia, jadi cocok dengan lereng yang dicat
                const rsK = P.rockTex[0], top = P.rockTex[1];
                sh.uniforms.uAlbH = TU.uAlbH; sh.uniforms.uNRA = TU.uNRA; sh.uniforms.uRS = { get value() { return rsK / LAYERS[4].scale; } }; sh.uniforms.uTop = { value: top };
                sh.uniforms.uTerraReady = TU.uTerraReady;
                sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCW; varying vec3 vCN;')
                    .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n{ mat4 im = modelMatrix*instanceMatrix; vCW = (im*vec4(transformed,1.)).xyz; vCN = normalize(mat3(im)*objectNormal); }');
                sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform highp sampler2DArray uAlbH; uniform highp sampler2DArray uNRA; uniform float uRS; uniform float uTop; uniform float uTerraReady; varying vec3 vCW; varying vec3 vCN; vec3 cP; float cR, cAO;`)
                    .replace('#include <color_fragment>', `#include <color_fragment>
 cP = vec3(0.); cR = .9; cAO = 1.;
 if (uTerraReady > .5) { vec3 N = normalize(vCN), tw = pow(abs(N), vec3(6.)); tw /= dot(tw, vec3(1.));
   vec4 ax = texture(uAlbH, vec3(vCW.zy*uRS, 4.)), ay = texture(uAlbH, vec3(vCW.xz*uRS, 4.)), az = texture(uAlbH, vec3(vCW.xy*uRS, 4.));
   vec4 bx = texture(uNRA, vec3(vCW.zy*uRS, 4.)), by = texture(uNRA, vec3(vCW.xz*uRS, 4.)), bz = texture(uNRA, vec3(vCW.xy*uRS, 4.));
   vec3 a = ax.rgb*tw.x + ay.rgb*tw.y + az.rgb*tw.z; vec4 b = bx*tw.x + by*tw.y + bz*tw.z;
   vec2 nx = bx.xy*2.-1., ny = by.xy*2.-1., nz = bz.xy*2.-1.;
   cP = vec3(0., ny.y, nx.x)*tw.x + vec3(ny.x, 0., ny.y)*tw.y + vec3(nz.x, nz.y, 0.)*tw.z; cR = b.b; cAO = b.a;
   diffuseColor.rgb = pow(a, vec3(2.2))*diffuseColor.rgb*4.2;
   float dm = smoothstep(.45, .8, N.y + (ay.a-.5)*.7 + (az.a-.5)*.2)*uTop;
   vec4 dt = texture(uAlbH, vec3(vCW.xz/4.5, 2.)), dn = texture(uNRA, vec3(vCW.xz/4.5, 2.));
   diffuseColor.rgb = mix(diffuseColor.rgb, pow(dt.rgb, vec3(2.2))*vec3(1.05,.98,.9), dm);
   cP = mix(cP, vec3(dn.x*2.-1., 0., dn.y*2.-1.), dm); cR = mix(cR, dn.b, dm); cAO = mix(cAO, dn.a, dm); }`)
                    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(cR, .5, 1.);')
                    .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + (viewMatrix*vec4(cP*1.3, 0.)).xyz);')
                    .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= cAO; reflectedLight.directDiffuse *= mix(1., cAO, .5);');
            }
        };
        return mat;
    }
    /* ---------- LOD pohon ----------
     * Pohon Terra 20-55 ribu segitiga. Dari jauh sebagian besar kartu daun hanya menumpuk di piksel yang sama
     * (overdraw alpha-test, mahal di GPU lemah). Versi LOD: tiap kartu daun (komponen segitiga yang saling berbagi
     * verteks) dipertahankan dengan peluang `keep` lalu diperbesar 1/sqrt(keep) di sekitar pusatnya, sehingga
     * luas tajuk tetap sama; komponen kulit kayu kecil (ranting < 0,6 m) dibuang. Batang & dahan besar tetap. */
    const lodGeoCache = new Map();
    const lodKeep = () => Q.lite ? 0.28 : 0.42;
    function lodSource(geo, keep) {
        const key = geo.uuid + '|' + keep; let src = lodGeoCache.get(key); if (src) return src;
        const idx = geo.index.array, P0 = geo.attributes.position.array, LF = geo.attributes.aLeaf ? geo.attributes.aLeaf.array : null, n = geo.attributes.position.count;
        const par = new Int32Array(n); for (let i = 0; i < n; i++) par[i] = i;
        const find = a => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
        const join = (a, b) => { a = find(a); b = find(b); if (a !== b) par[b] = a; };
        for (let t = 0; t < idx.length; t += 3) { join(idx[t], idx[t + 1]); join(idx[t], idx[t + 2]); }
        // pusat & ukuran tiap komponen
        const cx = new Float32Array(n), cy = new Float32Array(n), cz = new Float32Array(n), cn = new Float32Array(n);
        const mn = new Float32Array(n * 3).fill(1e9), mx = new Float32Array(n * 3).fill(-1e9);
        for (let i = 0; i < n; i++) {
            const r = find(i), x = P0[i * 3], y = P0[i * 3 + 1], z = P0[i * 3 + 2];
            cx[r] += x; cy[r] += y; cz[r] += z; cn[r]++;
            if (x < mn[r * 3]) mn[r * 3] = x; if (y < mn[r * 3 + 1]) mn[r * 3 + 1] = y; if (z < mn[r * 3 + 2]) mn[r * 3 + 2] = z;
            if (x > mx[r * 3]) mx[r * 3] = x; if (y > mx[r * 3 + 1]) mx[r * 3 + 1] = y; if (z > mx[r * 3 + 2]) mx[r * 3 + 2] = z;
        }
        const sc = Math.min(1.9, 1 / Math.sqrt(keep)), keepC = new Uint8Array(n); // 0 = belum dinilai, 1 = buang, 2 = simpan
        const pos = new Float32Array(P0), out = [];
        for (let t = 0; t < idx.length; t += 3) {
            const a = idx[t], r = find(a);
            if (!keepC[r]) {
                const leaf = LF && LF[a] > 0.5;
                if (leaf) keepC[r] = hsh(r, 7, 913) < keep ? 2 : 1;
                else keepC[r] = Math.max(mx[r * 3] - mn[r * 3], mx[r * 3 + 1] - mn[r * 3 + 1], mx[r * 3 + 2] - mn[r * 3 + 2]) > 0.6 ? 2 : 1;
            }
            if (keepC[r] === 2) out.push(a, idx[t + 1], idx[t + 2]);
        }
        // kartu daun yang dipertahankan diperbesar di sekitar pusatnya
        for (let i = 0; i < n; i++) {
            const r = find(i); if (keepC[r] !== 2 || !LF || LF[i] <= 0.5) continue;
            const ox = cx[r] / cn[r], oy = cy[r] / cn[r], oz = cz[r] / cn[r];
            pos[i * 3] = ox + (P0[i * 3] - ox) * sc; pos[i * 3 + 1] = oy + (P0[i * 3 + 1] - oy) * sc; pos[i * 3 + 2] = oz + (P0[i * 3 + 2] - oz) * sc;
        }
        src = { pos: new THREE.Float32BufferAttribute(pos, 3), index: new THREE.BufferAttribute(n > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1), tris: out.length / 3 };
        lodGeoCache.set(key, src); return src;
    }
    function lodGeometry(geo, keep, toneAttr) {
        const src = lodSource(geo, keep), g = new THREE.BufferGeometry();
        for (const a in geo.attributes) if (a !== 'aTone') g.setAttribute(a, a === 'position' ? src.pos : geo.attributes[a]);
        if (toneAttr) g.setAttribute('aTone', toneAttr);
        g.setIndex(src.index); g.boundingSphere = geo.boundingSphere; g.boundingBox = geo.boundingBox;
        return g;
    }
    // Mesh jauh selalu LOD; pada mode ringan bayangan pohon juga memakai LOD (pass bayangan statis jauh lebih ringan)
    function applyLodGeo(m, k) {
        if (!PLANTS[k].tree) return;
        const u = m.userData, hiGeo = u.hiGeo || (u.hiGeo = m.geometry), keep = lodKeep(), nk = Q.treeNear;
        m.geometry = nk < 1 ? lodGeometry(hiGeo, nk, hiGeo.attributes.aTone) : hiGeo; syncDepth(m); // pohon dekat: detail mengikuti preset
        if (u.far) { u.far.geometry = lodGeometry(hiGeo, keep, u.far.geometry.attributes.aTone); syncDepth(u.far); }
        const full = u.full; if (!full) return;
        const fu = full.userData, fHi = fu.hiGeo || (fu.hiGeo = full.geometry);
        full.geometry = Q.lite ? lodGeometry(hiGeo, keep, fHi.attributes.aTone) : nk < 1 ? lodGeometry(hiGeo, nk, fHi.attributes.aTone) : fHi;
        cullDirty = true;
    }
    function plantMeshes(k) {
        const P = PLANTS[k];
        if (P.mask !== undefined) return [];
        if (fMeshes[k]) return fMeshes[k];
        const mat = plantMaterial(P, k), per = Math.ceil(P.max / P.variants);
        fMeshes[k] = Array.from({ length: P.variants }, (_, v) => {
            const geo = P.tree ? addCrown(P.build(v)) : P.build(v);
            if (P.tree) geo.setAttribute('aTone', new THREE.InstancedBufferAttribute(new Float32Array(per), 1)); // warna daun per pohon: 0 hijau, 1 kuning, 2 merah, 3 pink
            const m = new THREE.InstancedMesh(geo, mat, per); m.count = 0; m.castShadow = !!P.shadow; m.receiveShadow = true; m.frustumCulled = false;
            m.name = 'TerraPlant_' + P.id + '_' + v; m.raycast = noRay; attachDepthPrepass(m, P);
            m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(per * 3), 3); plantGroup.add(m);
            if (!geo.boundingSphere) geo.computeBoundingSphere();
            // Data semua instans di sekitar fokus; mesh tampilan hanya menerima yang masuk pandangan kamera (cullPlants)
            m.userData.cull = { n: 0, mats: new Float32Array(per * 16), cols: new Float32Array(per * 3), tones: P.tree ? new Float32Array(per) : null, sph: new Float32Array(per * 4), dist: new Float32Array(per) };
            if (P.tree || P.solid || P.shadow) {
                // Salinan berisi SEMUA instans: dipakai pass bayangan (pohon di belakang kamera tetap membayangi)
                // dan pantulan air. Tidak digambar di pass utama (visible dinyalakan hanya selama pass itu).
                // Geometri berbagi buffer verteks yang sama; hanya aTone (warna daun per instans) yang terpisah
                const fgeo = new THREE.BufferGeometry(); fgeo.index = geo.index;
                for (const name in geo.attributes) fgeo.setAttribute(name, name === 'aTone' ? new THREE.InstancedBufferAttribute(new Float32Array(per), 1) : geo.attributes[name]);
                fgeo.boundingSphere = geo.boundingSphere; fgeo.boundingBox = geo.boundingBox;
                const full = new THREE.InstancedMesh(fgeo, mat, per); full.count = 0; full.castShadow = m.castShadow; full.receiveShadow = true;
                full.frustumCulled = false; full.visible = false; full.name = m.name + '_full'; full.raycast = noRay;
                full.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(per * 3), 3); plantGroup.add(full);
                m.castShadow = false; m.userData.full = full; full.userData.src = m; fullMeshes.push(full);
            }
            if (P.tree) { // pohon jauh: geometri LOD (kartu daun dijarangkan & diperbesar, ranting kecil dibuang)
                const farMat = mat.userData.farMat || (mat.userData.farMat = plantMaterial(P, k));
                const far = new THREE.InstancedMesh(lodGeometry(geo, lodKeep(), new THREE.InstancedBufferAttribute(new Float32Array(per), 1)), farMat, per);
                far.count = 0; far.castShadow = false; far.receiveShadow = true; far.frustumCulled = false; far.name = m.name + '_lod'; far.raycast = noRay;
                far.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(per * 3), 3); plantGroup.add(far);
                attachDepthPrepass(far, P); m.userData.far = far; applyLodGeo(m, k);
                try { m.userData.imp = makeImpostor(P, k, geo, per, m.name); } catch (e) { console.warn('Terra Paint: impostor pohon gagal dibuat', e); }
            }
            return m;
        });
        return fMeshes[k];
    }
    /* ---------- impostor pohon jauh ----------
     * Tiap varian pohon dipotret sekali dari 8 arah (kamera ortografis) ke atlas albedo + atlas normal. Pohon jauh
     * lalu digambar sebagai satu kuad yang menghadap kamera (tegak), memilih & memadukan dua potret terdekat menurut
     * arah pandang relatif terhadap putaran pohon. Normal hasil bake membuat impostor tetap diterangi matahari,
     * bayangan, kabut, dan warna daun (tone) yang sama dengan pohon asli, jadi peralihan dari LOD hampir tak terlihat. */
    const IMP_N = 8;
    const impScene = new THREE.Scene(), impCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 200);
    const _impClr = new THREE.Color();
    function impRT(W, H) {
        const rt = new THREE.WebGLRenderTarget(W, H, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, depthBuffer: true, stencilBuffer: false });
        rt.texture.generateMipmaps = true; return rt;
    }
    function bakeImpostor(P, k, geo) {
        const res = (MOBILE || Q.lite) ? 128 : 256, W = res * 4, H = res * 2;
        if (!geo.boundingBox) geo.computeBoundingBox();
        const bb = geo.boundingBox, rx = Math.max(-bb.min.x, bb.max.x, -bb.min.z, bb.max.z), y0 = Math.min(0, bb.min.y);
        const S = Math.max(rx * 2, bb.max.y - y0) * 1.06, cy = (bb.max.y + y0) / 2;
        const bg = new THREE.BufferGeometry(); bg.index = geo.index;
        for (const a in geo.attributes) if (a !== 'aTone') bg.setAttribute(a, geo.attributes[a]);
        bg.setAttribute('aTone', new THREE.InstancedBufferAttribute(new Float32Array(1), 1));
        const out = {}, prevRT = renderer.getRenderTarget(), prevAC = renderer.autoClear, prevA = renderer.getClearAlpha(); renderer.getClearColor(_impClr);
        const prevSM = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
        try {
            for (const mode of ['alb', 'nrm']) {
                const mat = plantMaterial(P, k, mode), bm = new THREE.InstancedMesh(bg, mat, 1);
                bm.setMatrixAt(0, _m.identity()); bm.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3); bm.frustumCulled = false;
                impScene.add(bm);
                const rt = impRT(W, H); renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.autoClear = false;
                rt.scissorTest = false; renderer.clear(true, true, false);
                impCam.left = -S / 2; impCam.right = S / 2; impCam.top = S / 2; impCam.bottom = -S / 2; impCam.updateProjectionMatrix();
                for (let f = 0; f < IMP_N; f++) {
                    const th = f / IMP_N * Math.PI * 2, col = f % 4, row = Math.floor(f / 4);
                    rt.viewport.set(col * res, row * res, res, res); rt.scissor.set(col * res, row * res, res, res); rt.scissorTest = true;
                    renderer.setRenderTarget(rt); renderer.clear(false, true, false);
                    impCam.position.set(Math.sin(th) * 60, cy, Math.cos(th) * 60); impCam.lookAt(0, cy, 0); impCam.updateMatrixWorld();
                    renderer.render(impScene, impCam);
                }
                rt.scissorTest = false; rt.viewport.set(0, 0, W, H); rt.scissor.set(0, 0, W, H);
                impScene.remove(bm); mat.dispose(); out[mode] = rt;
            }
        } finally {
            renderer.setRenderTarget(prevRT); renderer.setClearColor(_impClr, prevA); renderer.autoClear = prevAC; renderer.shadowMap.autoUpdate = prevSM;
        }
        return { alb: out.alb, nrm: out.nrm, S, cy };
    }
    function impostorMaterial(P, imp) {
        const mat = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0 });
        mat.envMapIntensity = 0.55;
        mat.customProgramCacheKey = () => 'terraImp_v2';
        mat.userData.lodR = lodRange();
        mat.onBeforeCompile = sh => {
            lodPatch(sh, mat.userData.lodR);
            sh.uniforms.uAlb = { value: imp.alb.texture }; sh.uniforms.uNrm = { value: imp.nrm.texture }; sh.uniforms.uImp = { value: new THREE.Vector2(imp.S, imp.cy) }; sh.uniforms.uTpFade = plantFade(P);
            sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute float aTone; uniform vec2 uImp; uniform vec4 uTpFade; uniform vec3 uLodCam; varying float vLodD; varying float vTone; varying vec2 vUv0; varying vec2 vUv1; varying float vW; varying float vYaw0; varying float vYaw1; varying vec3 vIC; vec3 impP;`)
                .replace('#include <begin_vertex>', `vec3 transformed;
 { vec3 ip = vec3(instanceMatrix[3]); float s = length(instanceMatrix[0].xyz), yaw = atan(-instanceMatrix[0].z, instanceMatrix[0].x); vLodD = distance(uLodCam, ip);
   vec3 vv = cameraPosition - ip; vec2 hv = normalize(vv.xz + vec2(1e-5)); float phi = atan(hv.x, hv.y);
   float fl = mod((phi - yaw) / 6.2831853 * 8., 8.), f0 = floor(fl), f1 = mod(f0 + 1., 8.); vW = fl - f0;
   float fd = 1. - smoothstep(uTpFade.z, uTpFade.w, distance(ip.xz, uTpFade.xy));
   vec3 right = vec3(hv.y, 0., -hv.x);
   transformed = right * position.x * uImp.x * s * fd + vec3(0., (position.y * uImp.x + uImp.y) * s * fd, 0.);
   impP = ip + transformed;
   vec2 q = uv; vUv0 = (vec2(mod(f0, 4.), floor(f0 / 4.)) + q) * vec2(.25, .5); vUv1 = (vec2(mod(f1, 4.), floor(f1 / 4.)) + q) * vec2(.25, .5);
   vYaw0 = yaw + f0 * .7853982; vYaw1 = yaw + f1 * .7853982; vTone = aTone;
   #ifdef USE_INSTANCING_COLOR
   vIC = instanceColor;
   #else
   vIC = vec3(1.);
   #endif
 }`)
                .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * vec4(impP, 1.); gl_Position = projectionMatrix * mvPosition;')
                .replace('#include <worldpos_vertex>', '#if defined( USE_SHADOWMAP ) || defined( USE_ENVMAP ) || defined( DISTANCE ) || defined( USE_TRANSMISSION )\nvec4 worldPosition = vec4(impP, 1.);\n#endif');
            sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform sampler2D uAlb; uniform sampler2D uNrm; varying float vTone; varying vec2 vUv0; varying vec2 vUv1; varying float vW; varying float vYaw0; varying float vYaw1; varying vec3 vIC;
vec4 iA0, iA1, iN0, iN1; float iCov;
vec3 impN(vec4 n, float a, float th){ vec3 d = n.rgb / max(a, 1e-3) * 2. - 1.; return vec3(cos(th), 0., -sin(th)) * d.x + vec3(0., d.y, 0.) + vec3(sin(th), 0., cos(th)) * d.z; }`)
                .replace('#include <map_fragment>', `iA0 = texture2D(uAlb, vUv0); iA1 = texture2D(uAlb, vUv1); iN0 = texture2D(uNrm, vUv0); iN1 = texture2D(uNrm, vUv1);
 iCov = mix(iA0.a, iA1.a, vW); if (iCov < .5) discard;
 { vec4 a = mix(iA0, iA1, vW); diffuseColor.rgb = a.rgb / a.a * vIC;
   float leaf = mix(iN0.a, iN1.a, vW) / iCov;
   if (leaf > .75 && vTone > .5) {
    float lum = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)), t = smoothstep(.012, .2, lum); vec3 d0, d1;
    if (vTone < 1.5) { d0 = vec3(.34, .28, .09); d1 = vec3(.84, .71, .33); } else if (vTone < 2.5) { d0 = vec3(.3, .09, .05); d1 = vec3(.76, .3, .17); } else { d0 = vec3(.62, .36, .45); d1 = vec3(1., .8, .87); }
    vec3 c = pow(mix(d0, d1, t), vec3(2.2)), g = vec3(dot(c, vec3(.2126, .7152, .0722))); diffuseColor.rgb = mix(c, g, .12) * (.85 + .3 * smoothstep(.05, .25, lum)); } }`)
                .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = .86;')
                .replace('#include <normal_fragment_maps>', '{ vec3 nw = normalize(impN(iN0, iA0.a, vYaw0) * iA0.a * (1. - vW) + impN(iN1, iA1.a, vYaw1) * iA1.a * vW + vec3(0., 1e-4, 0.)); normal = normalize((viewMatrix * vec4(nw, 0.)).xyz); }');
        };
        return mat;
    }
    function makeImpostor(P, k, geo, per, name) {
        const b = bakeImpostor(P, k, geo), g = new THREE.PlaneGeometry(1, 1);
        g.setAttribute('aTone', new THREE.InstancedBufferAttribute(new Float32Array(per), 1));
        const im = new THREE.InstancedMesh(g, impostorMaterial(P, b), per);
        im.count = 0; im.castShadow = false; im.receiveShadow = true; im.frustumCulled = false; im.name = name + '_imp'; im.raycast = noRay;
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(per * 3), 3); im.userData.bake = b; plantGroup.add(im);
        return im;
    }
    /* ---------- hanya gambar yang terlihat ----------
     * Pass utama hanya menerima instans yang bola pembatasnya menyentuh frustum kamera (plus margin, supaya tidak
     * perlu dihitung ulang tiap frame) dan tidak tertutup bukit. Di belakangnya (count..reflN) menyusul instans yang
     * hanya tampak di pantulan air: dipakai pass pantulan, bukan set penuh. Bayangan memakai mesh penuh, dibatasi
     * ke sekitar area peta bayangan (shadowReach). */
    const fullMeshes = [];
    const _cullFr = new THREE.Frustum(), _cullPM = new THREE.Matrix4(), _cullDir = new THREE.Vector3(), _cullPos = new THREE.Vector3(1e9, 0, 0), _cullLastDir = new THREE.Vector3();
    let cullDirty = true, cullFov = 0, cullAspect = 0, reflLvl = NaN, cullReflLvl = NaN, cullOcc = false, cullPerfOff;
    // TerraPaint.perfOff = true: matikan semua culling & LOD (uji A/B performa); false/undefined = normal
    const CULL_TURN_DOT = 0.99863, CULL_MOVE = 1.5; // hitung ulang setelah berputar ~3 derajat atau bergeser 1,5 m
    const OCC_MIN_DIST = 14; // instans lebih dekat dari ini tidak diuji (hampir tak pernah tertutup bukit)
    let _reflIdx = new Int32Array(1024);
    const cullStats = TP.cullStats = { shown: 0, occluded: 0, reflOnly: 0, lod: 0 }; // diagnosa: isi hitungan terakhir
    function inFrustum(pl, x, y, z, r) {
        for (let p = 0; p < 6; p++) { const n = pl[p].normal; if (n.x * x + n.y * y + n.z * z + pl[p].constant < -r) return false; }
        return true;
    }
    let _farIdx = new Int32Array(1024);
    function putInst(dst, slot, d, i) {
        dst.instanceMatrix.array.set(d.mats.subarray(i * 16, i * 16 + 16), slot * 16);
        const cd = dst.instanceColor.array; cd[slot * 3] = d.cols[i * 3]; cd[slot * 3 + 1] = d.cols[i * 3 + 1]; cd[slot * 3 + 2] = d.cols[i * 3 + 2];
        const tone = dst.geometry.attributes.aTone; if (d.tones && tone) tone.array[slot] = d.tones[i];
    }
    function markUpload(dst, n) {
        dst.instanceMatrix.updateRange.offset = 0; dst.instanceMatrix.updateRange.count = n * 16; dst.instanceMatrix.needsUpdate = true;
        dst.instanceColor.updateRange.offset = 0; dst.instanceColor.updateRange.count = n * 3; dst.instanceColor.needsUpdate = true;
        const tone = dst.geometry.attributes.aTone; if (tone) { tone.updateRange.offset = 0; tone.updateRange.count = n; tone.needsUpdate = true; }
    }
    function cullMesh(m, cx, cy, cz, occ, rl) {
        const d = m.userData.cull; if (!d) return;
        const off = TP.perfOff === true, pl = _cullFr.planes, far = m.userData.far, lodD = far && !off ? Q.treeLod : Infinity, imp = m.userData.imp, impD = imp && !off ? Math.max(Q.treeImp, lodD + LOD_W2 + 4) : Infinity;
        const M = CULL_MOVE + 1; // pita peralihan diperlebar sejauh kamera boleh bergeser sebelum hitung ulang
        const refl = rl === rl; // NaN = pantulan tidak aktif
        if (_reflIdx.length < d.n) _reflIdx = new Int32Array(d.n);
        if (far && _farIdx.length < d.n) _farIdx = new Int32Array(d.n);
        let vis = 0, nr = 0, nf = 0, ni = 0;
        for (let i = 0; i < d.n; i++) {
            const o = i * 4, x = d.sph[o], y = d.sph[o + 1], z = d.sph[o + 2], dist = Math.hypot(x - cx, y - cy, z - cz);
            // Margin melebar dengan jarak: menutup putaran kecil kamera sebelum hitungan berikutnya
            const r = d.sph[o + 3] + 2 + dist * 0.07;
            let seen = off || inFrustum(pl, x, y, z, r);
            if (seen && occ && dist > OCC_MIN_DIST && terrainBlocks(cx, cy, cz, x, y + d.sph[o + 3] + 0.6 + dist * 0.03, z)) { seen = false; cullStats.occluded++; }
            if (!seen) {
                // Pantulan: kamera cermin melihat instans ini bila bayangan cerminnya (y -> 2*level - y) ada di frustum utama
                if (refl && y + d.sph[o + 3] > rl && inFrustum(pl, x, 2 * rl - y, z, r)) _reflIdx[nr++] = i;
                continue;
            }
            if (far && !off) { // jarak ke pangkal pohon, sama dengan yang dihitung shader peralihan
                const b = i * 16, db = Math.hypot(d.mats[b + 12] - cx, d.mats[b + 13] - cy, d.mats[b + 14] - cz);
                if (db < lodD + M) putInst(m, vis++, d, i);
                if (db > lodD - LOD_W1 - M && db < impD + M) _farIdx[nf++] = i;
                if (imp && db > impD - LOD_W2 - M) putInst(imp, ni++, d, i);
                continue;
            }
            putInst(m, vis++, d, i);
        }
        cullStats.shown += vis + nf + ni; cullStats.reflOnly += nr; cullStats.lod += nf; cullStats.imp = (cullStats.imp || 0) + ni;
        if (imp) { imp.count = ni; markUpload(imp, ni); }
        if (far) { // jauh + yang hanya terpantul memakai LOD; pantulan memakai count..reflN
            for (let j = 0; j < nf; j++) putInst(far, j, d, _farIdx[j]);
            for (let j = 0; j < nr; j++) putInst(far, nf + j, d, _reflIdx[j]);
            far.count = nf; far.userData.mainN = nf; far.userData.reflN = nf + nr; markUpload(far, nf + nr);
            m.count = vis; m.userData.mainN = vis; m.userData.reflN = vis; markUpload(m, vis);
            syncDepth(far);
        } else {
            for (let j = 0; j < nr; j++) putInst(m, vis + j, d, _reflIdx[j]);
            m.count = vis; m.userData.mainN = vis; m.userData.reflN = vis + nr; markUpload(m, vis + nr);
        }
        syncDepth(m);
    }
    const LOD_W1 = 6, LOD_W2 = 10; // lebar pita peralihan: 3D -> LOD, LOD -> impostor (meter)
    function setLodRanges() {
        const off = TP.perfOff === true, L = Q.treeLod, I = Math.max(Q.treeImp, L + LOD_W2 + 4);
        for (const ms of fMeshes) if (ms) for (const m of ms) {
            const far = m.userData.far, imp = m.userData.imp; if (!far) continue;
            m.material.userData.lodR.value.set(-2, -1, off ? 1e6 : L - LOD_W1, off ? 1e6 + 1 : L);
            far.material.userData.lodR.value.set(L - LOD_W1, L, imp ? I - LOD_W2 : 1e6, imp ? I : 1e6 + 1);
            if (imp) imp.material.userData.lodR.value.set(I - LOD_W2, I, 1e6, 1e6 + 1);
        }
    }
    function cullPlants(force) {
        if (!TP.ready || typeof camera === 'undefined') return;
        LODU.uLodCam.value.copy(camera.position);
        camera.getWorldDirection(_cullDir);
        const moved = _cullPos.distanceToSquared(camera.position) > CULL_MOVE * CULL_MOVE;
        const turned = _cullLastDir.dot(_cullDir) < CULL_TURN_DOT || Math.abs(cullFov - camera.fov) > 0.5 || Math.abs(cullAspect - camera.aspect) > 0.01;
        const reflChanged = (reflLvl === reflLvl) !== (cullReflLvl === cullReflLvl) || Math.abs(reflLvl - cullReflLvl) > 0.05;
        if (TP.perfOff !== cullPerfOff) { cullPerfOff = TP.perfOff; force = true; }
        if (!force && !cullDirty && !occDirty && !moved && !turned && !reflChanged) return;
        cullDirty = false; occDirty = false; setLodRanges(); _cullPos.copy(camera.position); _cullLastDir.copy(_cullDir); cullFov = camera.fov; cullAspect = camera.aspect; cullReflLvl = reflLvl;
        camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
        _cullFr.setFromProjectionMatrix(_cullPM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        const c = camera.position, occ = occlusionUsable(c.x, c.y, c.z);
        cullStats.shown = cullStats.occluded = cullStats.reflOnly = cullStats.lod = cullStats.imp = 0;
        cullOcc = occ;
        for (let k = 0; k < fMeshes.length; k++) { const ms = fMeshes[k]; if (ms) for (let v = 0; v < ms.length; v++) cullMesh(ms[v], c.x, c.y, c.z, occ, reflLvl); }
        for (const sc of [grassSc, litterSc, pebbleSc]) occludeScatter(sc, c.x, c.y, c.z, occ);
    }
    TP.cullPlants = cullPlants;
    TP.quality = () => Q; // diagnosa: nilai kualitas aktif (treeNear, treeLod, treeImp, ...)
    // Area yang bisa dibayangi peta bayangan matahari: kotak kamera bayangan di sekitar target cahaya, ditambah
    // jangkauan bayangan pohon tinggi yang berdiri di luar kotak itu.
    function shadowReach() {
        const sl = (typeof sunLight !== 'undefined' && sunLight && sunLight.isDirectionalLight) ? sunLight : null;
        if (!sl || !sl.target) return null;
        const sc = sl.shadow.camera, half = Math.max(sc.right - sc.left, sc.top - sc.bottom) * 0.5;
        return { x: sl.target.position.x, z: sl.target.position.z, r: half * 1.415 + 35 };
    }
    // Instans mesh penuh urut dari yang terdekat ke pusat pembangunan: cukup potong count di batas jarak
    function countWithin(d, n, lim) {
        let lo = 0, hi = n;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (d.dist[mid] <= lim) lo = mid + 1; else hi = mid; }
        return lo;
    }
    // Mesh penuh hanya ikut pass bayangan. Dibungkus di sini (render-loop.js boleh membungkus sebelum/sesudahnya).
    (function wrapShadowPass() {
        const sm = renderer.shadowMap, prev = sm.render;
        sm.render = function () {
            const sr = shadowReach();
            for (let i = 0; i < fullMeshes.length; i++) {
                const f = fullMeshes[i], d = f.userData.src && f.userData.src.userData.cull;
                f.userData.allN = f.count;
                if (d && sr && d.cx !== undefined) f.count = countWithin(d, Math.min(d.n, f.count), sr.r + Math.hypot(sr.x - d.cx, sr.z - d.cz));
                f.visible = f.count > 0;
            }
            try { return prev.apply(this, arguments); }
            finally { for (let i = 0; i < fullMeshes.length; i++) { const f = fullMeshes[i]; f.count = f.userData.allN; f.visible = false; } }
        };
    })();
    // Pass pantulan: set utama + instans yang hanya tampak di pantulan (disusun cullMesh di belakang set utama)
    function plantsReflView(on) {
        // pantulan: instans yang hanya terpantul memakai mesh LOD walau dekat, jadi peralihan dither dimatikan selama pass ini
        if (on) { for (const ms of fMeshes) if (ms) for (const m of ms) if (m.userData.far) m.userData.far.material.userData.lodR.value.set(-2, -1, 1e6, 1e6 + 1); }
        else setLodRanges();
        for (let k = 0; k < fMeshes.length; k++) {
            const ms = fMeshes[k]; if (!ms) continue;
            for (const m0 of ms) for (const m of [m0, m0.userData.far]) { if (!m) continue; const u = m.userData; if (u.reflN === undefined) continue; m.count = on ? u.reflN : u.mainN; syncDepth(m); }
        }
    }
    const fCenter = new THREE.Vector3(1e9, 0, 0);
    const plantFade = P => P._fade || (P._fade = { value: new THREE.Vector4(0, 0, 1e5, 2e5) });
    function rebuildPlants(k) {
        const list = FL[k], P = PLANTS[k]; if (P.tree || P.solid) colDirty = true;
        if (P.mask !== undefined) return;
        if (!list.length && !fMeshes[k]) return;
        const ms = plantMeshes(k), cnt = ms.map(() => 0), per = Math.ceil(P.max / P.variants), f = getFocus(), cx = f.x, cz = f.z, R = Q.fdist * (P.tree || P.solid ? 1.6 : Q.lite ? 0.65 : 1); // ringan: bunga & semak kecil memudar lebih dekat
        // Ukuran tetap; fade tepi dihitung di shader dari fokus saat ini (tidak meloncat saat dibangun ulang).
        // Dipasang sedikit lebih jauh dari R supaya depan pemain sudah terisi sebelum pembangunan ulang berikutnya.
        const RP = R + Q.fdist * 0.15 + 2;
        plantFade(P).value.z = R * 0.8; plantFade(P).value.w = R;
        // Terdekat dulu, supaya bila batas jumlah tercapai yang terpotong adalah yang terjauh
        const near = [];
        for (let i = 0; i < list.length; i++) { const it = list[i], d = Math.hypot(it.x - cx, it.z - cz); if (d <= RP) near.push(d, i); }
        const order = []; for (let i = 0; i < near.length; i += 2) order.push(i); order.sort((a, b) => near[a] - near[b]);
        for (let q = 0; q < order.length; q++) {
            const it = list[near[order[q] + 1]];
            const v = (it.v || 0) % ms.length, m = ms[v], d = m.userData.cull, i = cnt[v]; if (i >= per) continue;
            const sc = it.s, sy = P.tree ? Math.min(1.1, Math.max(0.95, it.sy)) : it.sy;
            _p.set(it.x, heightAt(it.x, it.z) - (P.tree ? 0 : P.cliff ? 0.3 * it.s : 0.02), it.z); _e.set(it.tx * P.tilt, it.r, it.tz * P.tilt); _q.setFromEuler(_e); _s.set(sc, sc * sy, sc); // pohon: tidak pernah dipendekkan acak
            _m.compose(_p, _q, _s); _m.toArray(d.mats, i * 16);
            d.cols[i * 3] = it.c[0]; d.cols[i * 3 + 1] = it.c[1]; d.cols[i * 3 + 2] = it.c[2];
            if (d.tones) d.tones[i] = it.lc || 0;
            d.dist[i] = near[order[q]];
            const bs = m.geometry.boundingSphere; _cullDir.copy(bs.center).applyMatrix4(_m);
            d.sph[i * 4] = _cullDir.x; d.sph[i * 4 + 1] = _cullDir.y; d.sph[i * 4 + 2] = _cullDir.z; d.sph[i * 4 + 3] = bs.radius * sc * Math.max(1, sy);
            cnt[v]++;
        }
        ms.forEach((m, v) => {
            const d = m.userData.cull, full = m.userData.full; d.n = cnt[v]; d.cx = cx; d.cz = cz;
            if (full) {
                full.instanceMatrix.array.set(d.mats.subarray(0, d.n * 16)); full.instanceColor.array.set(d.cols.subarray(0, d.n * 3));
                const ft = full.geometry.attributes.aTone; if (ft && d.tones) { ft.array.set(d.tones.subarray(0, d.n)); ft.needsUpdate = true; }
                full.count = d.n; full.instanceMatrix.needsUpdate = true; full.instanceColor.needsUpdate = true;
                full.castShadow = !!P.shadow && (Q.plantShadows || TP.bakeMode); m.castShadow = false;
            } else m.castShadow = !!P.shadow && (Q.plantShadows || TP.bakeMode); // bake: bayangan tanaman selalu ikut, preset apa pun
        });
        cullDirty = true; // culling dihitung sekali di akhir frame, bukan per jenis
        renderer.shadowMap.needsUpdate = true;
    }
    const rebuildQ = [];
    function rebuildAllPlants(fromMove) {
        if (!TP.ready) return;
        fCenter.copy(getFocus());
        if (fromMove) { rebuildQ.length = 0; PLANTS.forEach((P, k) => { if (FL[k].length || fMeshes[k]) rebuildQ.push(k); }); return; }
        rebuildQ.length = 0; PLANTS.forEach((_, k) => rebuildPlants(k));
        // Hanya perubahan isi (kuas, undo, muat map) yang memaksa bayangan statis dipanggang ulang; pergeseran
        // pemain tidak (bayangan statis tetap disegarkan berkala oleh render loop), agar tidak ada lonjakan frame
        if (!fromMove && typeof ShadowCache !== 'undefined') ShadowCache.lightX = NaN;
    }
    const fDirty = new Set();
    let maskTouched = false, lastMaskPlace = 0;
    let warnT = 0; const warnOnce = m => { const n = performance.now(); if (n - warnT > 1500) { warnT = n; toast(m); } };
    function foliageAt(cx, cz, dt, inv) {
        const k = S.plant, P = PLANTS[k], list = FL[k], R = S.size, size = SIZE();
        if (P.mask !== undefined) { // hanya tempat objek 3D muncul; tekstur tanah tidak berubah
            const M = OM[P.mask], gx = wToS(cx) - 0.5, gz = wToS(cz) - 0.5, rp = R / size * SPL, ext = S.shape === 'natural' ? rp * (1 + S.rough * 0.9) : rp;
            const kk = Math.min(1, S.strength * S.strength * dt * 9 + S.strength * dt * 2) * S.fdens;
            jTouch('M' + P.mask, Math.floor(gx - ext), Math.floor(gz - ext), Math.ceil(gx + ext), Math.ceil(gz + ext));
            for (let y = Math.max(0, Math.floor(gz - ext)); y <= Math.min(SPL - 1, Math.ceil(gz + ext)); y++) for (let x = Math.max(0, Math.floor(gx - ext)); x <= Math.min(SPL - 1, Math.ceil(gx + ext)); x++) {
                const d = Math.hypot(x - gx, y - gz) / rp; if (d * rp > ext) continue;
                const f = Math.min(1, shapeF(d, sToW(x + 0.5), sToW(y + 0.5)) * kk); if (f <= 0) continue;
                const i = y * SPL + x; M[i] = inv ? M[i] * (1 - f) : M[i] + (255 - M[i]) * f;
            }
            maskTouched = true; const now = performance.now(); if (now - lastMaskPlace > 350) { lastMaskPlace = now; placeGrass(); }
            return;
        }
        if (S.recolor && !inv) { // kuas ubah warna daun: semua pohon di bawah kuas memakai warna daun terpilih
            PLANTS.forEach((P2, k2) => { if (!P2.tree) return; let ch = false; for (const it of FL[k2]) if (Math.hypot(it.x - cx, it.z - cz) < R && (it.lc || 0) !== S.leafTone) { it.lc = S.leafTone; ch = true; } if (ch) fDirty.add(k2); });
            return;
        }
        if (inv) { const before = list.length; for (let i = list.length - 1; i >= 0; i--) { const it = list[i], d = Math.hypot(it.x - cx, it.z - cz) / R; if (d < 1 && Math.random() < fall(d) * S.strength * dt * 12) list.splice(i, 1); } if (list.length !== before) fDirty.add(k); return; }
        if (P.stamp) { // satu pohon per klik / tiap beberapa meter saat diseret, tepat di bawah kursor
            const sc = S.fscale * (1 - S.fvar * 0.2 + Math.random() * S.fvar * 1.2), md = P.minD * Math.max(0.6, Math.min(1.5, sc)) * Math.min(1.4, 0.6 + 0.4 / Math.max(0.5, S.fdens));
            if (list.length >= P.max) { warnOnce('Batas ' + P.name + ' tercapai (' + P.max + ')'); return; }
            if (list.some(it => Math.hypot(it.x - cx, it.z - cz) < md * Math.max(0.6, Math.min(1.5, (it.s + sc) / 2)) / Math.max(0.6, Math.min(1.5, sc)))) { warnOnce('Terlalu dekat dengan ' + P.name + ' lain, geser sedikit'); return; }
            const v = 0.85 + Math.random() * 0.3; list.push({ x: cx, z: cz, r: Math.random() * 6.283, s: sc, sy: 0.8 + Math.random() * 0.4, tx: Math.random() * 2 - 1, tz: Math.random() * 2 - 1, v: Math.floor(Math.random() * P.variants), c: [v, v, v], lc: P.tree ? S.leafTone : 0 });
            fDirty.add(k); return;
        }
        const tries = Math.min(80, Math.PI * R * R * P.dens * S.fdens * dt * (0.5 + S.strength * 1.5));
        const n = Math.floor(tries) + (Math.random() < tries % 1 ? 1 : 0);
        for (let t = 0; t < n && list.length < P.max; t++) {
            const a = Math.random() * 6.283, rr = Math.sqrt(Math.random()) * R, x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
            if (!inMap(x, z, 1)) continue;
            if (Math.random() > shapeF(rr / R, x, z)) continue;
            if (P.slope) { const gx = heightAt(x + 0.5, z) - heightAt(x - 0.5, z), gz = heightAt(x, z + 0.5) - heightAt(x, z - 0.5); if (Math.hypot(gx, gz) > P.slope * 2) continue; }
            const sc = S.fscale * (1 - S.fvar * 0.2 + Math.random() * S.fvar * 1.2), md = P.minD * Math.max(0.5, sc);
            if (list.length >= P.max) { warnOnce('Batas ' + P.name + ' tercapai (' + P.max + ')'); break; }
            let ok = true; for (const it of list) { if (Math.abs(it.x - x) < md && Math.abs(it.z - z) < md && Math.hypot(it.x - x, it.z - z) < md * Math.max(0.6, (it.s + sc) / 2)) { ok = false; break; } }
            if (!ok) continue;
            const v = 0.85 + Math.random() * 0.3, hue = (Math.random() - 0.5) * 0.12;
            list.push({ x, z, r: Math.random() * 6.283, s: sc, sy: 0.8 + Math.random() * 0.4, tx: Math.random() * 2 - 1, tz: Math.random() * 2 - 1, v: Math.floor(Math.random() * P.variants), c: [v * (1 + hue), v, v * (1 - hue)] });
            fDirty.add(k);
        }
    }

    /* ---------- picking: ray march di atas heightfield ---------- */
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    function rayHit(o, d) {
        if (o.y < heightAt(o.x, o.z)) return null;
        const tMax = Math.max(2500, SIZE() * 2);
        let t = 0.05;
        for (let k = 0; k < 4000; k++) {
            const step = Math.max(0.1, t * 0.008), tt = t + step;
            if (o.y + d.y * tt < heightAt(o.x + d.x * tt, o.z + d.z * tt)) {
                let a = t, b = tt; for (let i = 0; i < 10; i++) { const m = (a + b) / 2; if (o.y + d.y * m < heightAt(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m; }
                const x = o.x + d.x * b, z = o.z + d.z * b;
                if (!inMap(x, z)) return null;
                return { x, z, y: heightAt(x, z) };
            }
            t = tt; if (t > tMax) break;
        }
        return null;
    }
    let hit = null, painting = false, shiftDown = false, lastPtr = null, strokeRight = false;
    function updateHit(e) {
        const r = renderer.domElement.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
        ray.setFromCamera(ndc, camera); hit = rayHit(ray.ray.origin, ray.ray.direction);
    }

    /* ---------- kuas ---------- */
    function brushSize() { const el = document.getElementById('slider-sculpt-radius'); const v = el ? parseFloat(el.value) : NaN; return Number.isFinite(v) ? v : S.size; }
    function brushStrength() { const el = document.getElementById('slider-sculpt-strength'); const v = el ? parseFloat(el.value) : NaN; return Number.isFinite(v) ? v : S.strength; }
    const fall = d => { const inner = 1 - S.falloff; if (d <= inner) return 1; const t = (d - inner) / Math.max(1e-4, 1 - inner); return 1 - t * t * (3 - 2 * t); };
    const shapeF = (d, wx, wz) => {
        if (S.shape === 'round' || S.shape === 'tire') return d > 1 ? 0 : fall(d);
        if (S.shape === 'natural') {
            const fq = 1.15 / S.size, n = fbm2(wx * fq + 31.7, wz * fq - 12.3, 3, 91), n2 = noise2(wx * 1.4, wz * 1.4, 93);
            const de = d * (1 + S.rough * (1.25 * n + 0.28 * n2)); return de > 1 ? 0 : fall(Math.max(0, de));
        }
        if (d > 1) return 0;
        const sp = noise2(wx * 1.9 + S.strokeSeed * 17.3, wz * 1.9 - S.strokeSeed * 9.1, 95) + 0.35 * noise2(wx * 5, wz * 5, 96);
        return fall(d) * sstep(0.05 + 0.25 * S.rough - 0.25 * (1 - d), 0.25 + 0.25 * S.rough - 0.25 * (1 - d), sp);
    };
    const OBJ_LAYER = { 0: 0, 1: 0, 7: 1, 3: 2 };
    function addW(o, L, f) { for (let c = 0; c < NL; c++) W[o + c] = c === L ? W[o + c] + (1 - W[o + c]) * f : W[o + c] * (1 - f); }
    // lumut mengendap di cekungan, di sisi teduh dan lereng landai, dalam bercak tak beraturan; menipis di lereng curam terpanggang matahari & punggung tajam
    function mossK(x, z) {
        const h = heightAt(x, z), e = 1.5, hx0 = heightAt(x - e, z), hx1 = heightAt(x + e, z), hz0 = heightAt(x, z - e), hz1 = heightAt(x, z + e), sd = TU.uSun.value;
        const gx = (hx1 - hx0) / (2 * e), gz = (hz1 - hz0) / (2 * e), g = Math.hypot(gx, gz), conc = (hx0 + hx1 + hz0 + hz1) / 4 - h;
        const sunF = g > 0.05 ? (-gx * sd.x - gz * sd.z) / g * Math.min(1, g * 1.5) : 0;
        const pat = sstep(-0.35, 0.25, fbm2(x / 2.2 + 7, z / 2.2, 3, 71) + conc * 1.5);
        return Math.max(0.08, Math.min(1.25, (0.55 + conc * 2.2 - sunF * 0.35 - sstep(1.4, 2.6, g) * 0.45) * (0.35 + 0.65 * pat)));
    }
    function paintAt(cx, cz, dt, inv) {
        if (S.objOnly && OBJ_LAYER[S.layer] !== undefined) { const keep = S.plant; S.plant = PLANTS.findIndex(p => p.mask === OBJ_LAYER[S.layer]); foliageAt(cx, cz, dt, inv); S.plant = keep; return; }
        const L = S.layer, k = Math.min(1, S.strength * S.strength * dt * 9 + S.strength * dt * 2);
        const gx = wToS(cx) - 0.5, gz = wToS(cz) - 0.5, rp = S.size / SIZE() * SPL, ext = S.shape === 'natural' ? rp * (1 + S.rough * 0.9) : rp;
        const x0 = Math.max(0, Math.floor(gx - ext)), x1 = Math.min(SPL - 1, Math.ceil(gx + ext)), y0 = Math.max(0, Math.floor(gz - ext)), y1 = Math.min(SPL - 1, Math.ceil(gz + ext));
        jTouch('W', x0, y0, x1, y1);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const d = Math.hypot(x - gx, y - gz) / rp; if (d * rp > ext) continue;
            let f = Math.min(1, shapeF(d, sToW(x + 0.5), sToW(y + 0.5)) * k); if (f <= 0) continue; const o = (y * SPL + x) * NL;
            if (L === 9 && !inv) f = Math.min(1, f * mossK(sToW(x + 0.5), sToW(y + 0.5)));
            if (!inv) { for (let c = 0; c < NL; c++) W[o + c] = c === L ? W[o + c] + (1 - W[o + c]) * f : W[o + c] * (1 - f); }
            else { const old = W[o + L], nw = old * (1 - f), rest = 1 - old; W[o + L] = nw; if (rest > 1e-4) { const sc = (1 - nw) / rest; for (let c = 0; c < NL; c++) if (c !== L) W[o + c] *= sc; } }
        }
        writeSplat(x0, y0, x1, y1);
    }
    let heightTouched = false;
    function sculptAt(cx, cz, dt, inv) {
        if (S.tool === 'river') { riverAt(cx, cz); return; }
        const seg = SEG(), vn = seg + 1, size = SIZE(), cell = size / seg, P = HA();
        const gx = (cx / size + 0.5) * seg, gz = (cz / size + 0.5) * seg, rp0 = S.size / cell, rp = S.shape === 'natural' ? rp0 * (1 + S.rough * 0.9) : rp0;
        const x0 = Math.max(1, Math.floor(gx - rp)), x1 = Math.min(seg - 1, Math.ceil(gx + rp)), y0 = Math.max(1, Math.floor(gz - rp)), y1 = Math.min(seg - 1, Math.ceil(gz + rp));
        if (x0 > x1 || y0 > y1) return;
        const k = S.strength * dt, tool = S.tool;
        const H = o => P[o * 3 + 1];
        for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
            const dd = Math.hypot(i - gx, j - gz); if (dd > rp) continue; const sf = shapeF(dd / rp0, (i / seg - 0.5) * size, (j / seg - 0.5) * size); if (sf <= 0) continue; const f = sf * k, o = j * vn + i, hi = o * 3 + 1;
            if (tool === 'raise') P[hi] += f * 7 * (inv ? -1 : 1);
            else if (tool === 'smooth') { const avg = (H(o - 1) + H(o + 1) + H(o - vn) + H(o + vn) + H(o - vn - 1) + H(o - vn + 1) + H(o + vn - 1) + H(o + vn + 1)) / 8; P[hi] += (avg - P[hi]) * Math.min(1, f * 14); }
            else if (tool === 'flatten') P[hi] += (flatH - P[hi]) * Math.min(1, f * 7);
            else if (tool === 'cliff') { // dinding curam bergerigi dengan undakan lapisan batu dan dataran atas kasar
                const x = (i / seg - 0.5) * size, z = (j / seg - 0.5) * size;
                const dw = dd / rp0 + fbm2(x * 0.08 + S.strokeSeed, z * 0.08, 3, 91) * 0.3 * (0.4 + S.rough) + noise2(x * 0.3, z * 0.3, 93) * 0.03;
                const prof = sstep(1, 0.74, dw); if (prof <= 0) continue;
                const sgn = inv ? -1 : 1, st = 1.8 + 1.1 * (noise2(x * 0.03, z * 0.03, 95) * 0.5 + 0.5);
                const rel0 = S.cliffH * prof / st; let rel = Math.floor(rel0) + sstep(0.3, 0.8, rel0 - Math.floor(rel0)); rel = rel0 + (rel - rel0) * sstep(0.12, 0.4, prof);
                const tgt = flatH + sgn * (Math.min(rel * st, S.cliffH) + fbm2(x * 0.25, z * 0.25, 3, 97) * 0.45 * prof * prof);
                if ((tgt - P[hi]) * sgn > 0) P[hi] += (tgt - P[hi]) * Math.min(1, sf * k * 8);
            }
            else P[hi] += fbm2(i * cell * 0.22, j * cell * 0.22, 2, 77) * f * 9 * (inv ? -1 : 1);
        }
        if (tool === 'cliff') for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) { // buang paku / lubang satu titik
            const o = j * vn + i, a = H(o - 1), b = H(o + 1), c = H(o - vn), d = H(o + vn), mx = Math.max(a, b, c, d), mn = Math.min(a, b, c, d);
            if (H(o) > mx + 0.6 || H(o) < mn - 0.6) P[o * 3 + 1] = (a + b + c + d) / 4;
        }
        heightTouched = true;
        updateGeom(x0 - 1, y0 - 1, x1 + 1, y1 + 1);
        if (tool === 'cliff') { // material batu mengikuti dinding curam
            const sx0 = Math.max(0, Math.floor(x0 / seg * SPL)), sx1 = Math.min(SPL - 1, Math.ceil(x1 / seg * SPL)), sy0 = Math.max(0, Math.floor(y0 / seg * SPL)), sy1 = Math.min(SPL - 1, Math.ceil(y1 / seg * SPL));
            jTouch('W', sx0, sy0, sx1, sy1);
            for (let y = sy0; y <= sy1; y++) for (let xx = sx0; xx <= sx1; xx++) {
                const wx = sToW(xx + 0.5), wz = sToW(y + 0.5);
                const gx2 = heightAt(wx + 0.5, wz) - heightAt(wx - 0.5, wz), gz2 = heightAt(wx, wz + 0.5) - heightAt(wx, wz - 0.5), sl = Math.hypot(gx2, gz2);
                const nz = fbm2(wx * 0.35, wz * 0.35, 3, 101) * 0.3, want = sstep(1.15, 2.1, sl + nz), o = (y * SPL + xx) * NL;
                if (want > W[o + 4] + 0.01) addW(o, 4, (want - W[o + 4]) / Math.max(0.01, 1 - W[o + 4]) * 0.5);
                const earth = sstep(0.6, 1.15, sl + nz) * (1 - want) * 0.6; // tanah lapuk di bahu tebing, bukan kerikil
                if (earth > W[o + 8] + 0.02) addW(o, 8, (earth - W[o + 8]) * 0.25);
            }
            writeSplat(sx0, sy0, sx1, sy1);
        }
    }

    /* ---------- jejak roda ---------- */
    let lastTire = null;
    function tireAt(px, pz, dt, inv) {
        if (!lastTire) { lastTire = { x: px, z: pz }; return; }
        const dx = px - lastTire.x, dz = pz - lastTire.z, len = Math.hypot(dx, dz); if (len < 0.12) return;
        const size = SIZE();
        const tx = dx / len, tz = dz / len, nx = -tz, nz = tx, G = S.gauge / 2, gw = 0.2 + S.size * 0.006, dep = 0.35 + 0.65 * S.strength, reach = G + gw * 3 + 0.9;
        const ax = lastTire.x, az = lastTire.z;
        const minx = Math.min(ax, px) - reach, maxx = Math.max(ax, px) + reach, minz = Math.min(az, pz) - reach, maxz = Math.max(az, pz) + reach;
        const R = RUT / size, rx0 = Math.max(1, Math.floor((minx + size / 2) * R)), rx1 = Math.min(RUT - 2, Math.ceil((maxx + size / 2) * R)), rz0 = Math.max(1, Math.floor((minz + size / 2) * R)), rz1 = Math.min(RUT - 2, Math.ceil((maxz + size / 2) * R));
        jTouch('R', rx0, rz0, rx1, rz1);
        for (let y = rz0; y <= rz1; y++) for (let x = rx0; x <= rx1; x++) {
            const wx = (x + 0.5) / R - size / 2, wz = (y + 0.5) / R - size / 2, qx = wx - ax, qz = wz - az, a = qx * tx + qz * tz; if (a < -0.15 || a > len + 0.15) continue;
            const cc = qx * nx + qz * nz + noise2(wx * 0.9, wz * 0.9, 97) * 0.05, o = y * RUT + x;
            if (inv) { if (Math.abs(cc) < reach) RM[o] += (128 - RM[o]) * 0.35; continue; }
            for (const sd of [-1, 1]) {
                const d = Math.abs(cc - sd * G), jit = 0.85 + 0.3 * noise2(wx * 7, wz * 7, 98);
                if (d < gw) { const g = (1 - (d / gw) ** 2) * dep * jit * (0.9 + 0.1 * Math.sin(a * 40)); const t = 128 - g * 120; if (t < RM[o]) RM[o] = t; }
                else if (d < gw * 2.4 && RM[o] >= 126) { const l = Math.sin((d - gw) / (gw * 1.4) * Math.PI) * 0.1 * dep * jit; RM[o] = Math.max(RM[o], 128 + l * 120); }
            }
        }
        rutDirty = true; rutRect = growRect(rutRect, rx0, rz0, rx1, rz1);
        if (!inv) { // pita tanah kering sepanjang jejak
            const Pp = SPL / size, x0 = Math.max(0, Math.floor((minx + size / 2) * Pp)), x1 = Math.min(SPL - 1, Math.ceil((maxx + size / 2) * Pp)), y0 = Math.max(0, Math.floor((minz + size / 2) * Pp)), y1 = Math.min(SPL - 1, Math.ceil((maxz + size / 2) * Pp));
            jTouch('W', x0, y0, x1, y1);
            for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
                const wx = (x + 0.5) / Pp - size / 2, wz = (y + 0.5) / Pp - size / 2, qx = wx - ax, qz = wz - az, a = qx * tx + qz * tz; if (a < -0.1 || a > len + 0.1) continue;
                const cc = Math.abs(qx * nx + qz * nz), nn = noise2(wx * 0.7, wz * 0.7, 99) * 0.5;
                const inTrack = 1 - sstep(0, gw * 2.2 + 0.25 + nn * 0.4, Math.abs(cc - G));
                const band = (1 - sstep(G + 0.2, G + 0.9 + nn, cc)) * 0.22;
                const f = Math.min(1, Math.max(inTrack * 0.9, band) * (0.5 + 0.5 * S.strength)); if (f > 0.01) addW((y * SPL + x) * NL, 8, f);
            }
            writeSplat(x0, y0, x1, y1);
        }
        lastTire = { x: px, z: pz };
    }

    /* ---------- sungai (satu heightfield air per verteks landscape: tidak bertumpuk) ----------
     * WL = tinggi permukaan air (NaN = kering), WFX/WFZ = arah arus. genBase = bentuk dasar hasil
     * "Terrain berbukit" terakhir: selisih H - genBase adalah semua yang dipahat/digali pengguna. */
    let VNW = 0, WL = new Float32Array(0), WFX = new Float32Array(0), WFZ = new Float32Array(0), genBase = new Float32Array(0);
    let wlBox = null, wlStart = null, curRiver = null, beforeH = null, rvMesh = null, rvSize = 0, waterT = 0, waterVer = 0, gbVer = 0;
    function ensureWL() {
        const vn = SEG() + 1;
        if (vn === VNW) return;
        const had = !!wlBox;
        VNW = vn; const n = vn * vn;
        WL = new Float32Array(n).fill(NaN); WFX = new Float32Array(n); WFZ = new Float32Array(n); genBase = new Float32Array(n);
        wlBox = null; waterVer++; gbVer++;
        if (had || rvMesh) buildWater();
    }
    function heightsCopy() { const P = HA(), n = (SEG() + 1) * (SEG() + 1), out = new Float32Array(n); for (let o = 0; o < n; o++) out[o] = P[o * 3 + 1]; return out; }
    function setHeights(A) { const P = HA(); for (let o = 0; o < A.length; o++) P[o * 3 + 1] = A[o]; }
    const chk = (id, def) => { const el = document.getElementById(id); return el ? el.checked : def; };

    // Peta riak yang bisa diulang: fbm noise gradien periodik + spektrum gelombang acak padat (tanpa satu arah dominan)
    let WAVE_N = null;
    function waveTex() {
        if (WAVE_N) return WAVE_N;
        const N = 256, d = new Uint8Array(N * N * 4), Hh = new Float32Array(N * N);
        const grad = (P, ix, iy) => { const h = Math.sin((((ix % P) + P) % P) * 127.1 + (((iy % P) + P) % P) * 311.7 + P * 74.7) * 43758.5453; const a = (h - Math.floor(h)) * 6.2832; return [Math.cos(a), Math.sin(a)]; };
        const pn = (x, y, P) => {
            const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
            const dot = (gx, gy, dx, dy) => { const g = grad(P, ix + gx, iy + gy); return g[0] * dx + g[1] * dy; };
            const a = dot(0, 0, fx, fy), b = dot(1, 0, fx - 1, fy), c = dot(0, 1, fx, fy - 1), e = dot(1, 1, fx - 1, fy - 1); return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
        };
        const Wv = []; for (let i = 0; i < 90; i++) { let kx, ky, k; do { kx = Math.round((Math.random() * 2 - 1) * 40); ky = Math.round((Math.random() * 2 - 1) * 40); k = Math.hypot(kx, ky); } while (k < 4); Wv.push([kx, ky, Math.pow(k, -1.6), Math.random() * 6.283]); }
        let wsum = 0; for (const w of Wv) wsum += w[2];
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
            let h = 0, amp = 1, tot = 0; for (const P of [6, 12, 24, 48, 96]) { h += pn(x / N * P, y / N * P, P) * amp; tot += amp; amp *= 0.52; } h /= tot;
            let wv = 0; for (const [kx, ky, a, ph] of Wv) wv += a * Math.sin(6.2832 * (kx * x + ky * y) / N + ph); h = h * 0.7 + wv / wsum * 0.3; Hh[y * N + x] = h;
        }
        let hmin = 1e9, hmax = -1e9, gm = 0; for (const v of Hh) { hmin = Math.min(hmin, v); hmax = Math.max(hmax, v); }
        const G = new Float32Array(N * N * 2);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = y * N + x, gx = Hh[y * N + (x + 1) % N] - Hh[y * N + (x + N - 1) % N], gy = Hh[((y + 1) % N) * N + x] - Hh[((y + N - 1) % N) * N + x]; G[o * 2] = gx; G[o * 2 + 1] = gy; gm = Math.max(gm, Math.hypot(gx, gy)); }
        for (let o = 0; o < N * N; o++) { d[o * 4] = (G[o * 2] / gm * 0.5 + 0.5) * 255; d[o * 4 + 1] = (G[o * 2 + 1] / gm * 0.5 + 0.5) * 255; d[o * 4 + 2] = (Hh[o] - hmin) / (hmax - hmin) * 255; d[o * 4 + 3] = 255; }
        const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
        WAVE_N = t; WU.uWN.value = t; return t;
    }
    const WU = { uWN: { value: null }, uSkyCol: { value: new THREE.Color(0.6, 0.7, 0.8) } };
    const FOAMU = { uFoamT: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat) }, uFoamB: { value: new THREE.Vector4(0, 0, 1, 1) } }; FOAMU.uFoamT.value.needsUpdate = true;
    const waterMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.07, metalness: 0, transparent: true, premultipliedAlpha: true, depthWrite: true, side: THREE.DoubleSide });
    waterMat.envMapIntensity = 0.75;
    waterMat.customProgramCacheKey = () => 'terraRiver_v5';

    /* Volume air: dunia buram (dasar, batu, ikan) dirender ke tekstur berkedalaman, disalin ke target, lalu lapisan air
     * (layer 1) digambar di atasnya sambil membaca keduanya. Target memakai encoding yang sama dengan tujuan akhir,
     * jadi program shader yang sudah ada dipakai ulang (tidak ada kompilasi ganda); air menggabungkan di ruang tampilan. */
    const VOL = { rt: null, cp: null, cpz: null, uZ: { value: null }, uZP: { value: 0 }, uC: { value: null }, uCp: { value: null }, uDS: { value: 1 }, uD: { value: null }, uRI: { value: new THREE.Vector2(1, 1) }, uN: { value: 0.1 }, uF: { value: 1000 }, uSRGB: { value: 1 }, sz: new THREE.Vector2() };
    /* Bawah air: saat kamera tenggelam, seluruh gambar diserap sepanjang jarak pandang dengan koefisien yang SAMA dengan
     * permukaan (Tr = exp(-jarak*k)) dan diisi warna hamburan badan air, jadi warnanya senada dengan air dilihat dari atas.
     * Permukaan air ikut menulis kedalaman, sehingga langit di jendela Snell hanya diserap sejauh jarak ke permukaan. */
    const UW = { uOn: { value: 0 }, uCol: { value: new THREE.Vector3(0.02, 0.06, 0.05) }, uK: { value: new THREE.Vector3(0.6, 0.16, 0.22) }, uPI: { value: new THREE.Matrix4() }, uCW: { value: new THREE.Matrix4() }, uWL: { value: 0 }, n: 0, irr: new THREE.Vector3(1, 1, 1), p: new THREE.Vector3() };
    const compMat = new THREE.ShaderMaterial({
        uniforms: { tC: VOL.uC, tD: VOL.uD, uSRGB: VOL.uSRGB, uOn: UW.uOn, uCol: UW.uCol, uK: UW.uK, uPI: UW.uPI, uCW: UW.uCW, uWL: UW.uWL }, depthTest: false, depthWrite: false, toneMapped: false,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
        fragmentShader: `uniform sampler2D tC, tD; uniform float uSRGB, uOn; uniform vec3 uCol, uK; uniform mat4 uPI, uCW; uniform float uWL; varying vec2 vUv;
  void main(){ vec4 c = texture2D(tC, vUv); if(uOn < .5){ gl_FragColor = c; return; }
   float d = texture2D(tD, vUv).r; vec4 vp = uPI*vec4(vUv*2. - 1., d*2. - 1., 1.); vp /= vp.w; float L = d >= .99999 ? 1e3 : length(vp.xyz);
   float wy = (uCW*vec4(vp.xyz, 1.)).y, sf = d >= .99999 ? 0. : smoothstep(uWL - .35, uWL - .03, wy); // piksel permukaan air: serapan dikurangi agar tetap tembus
   vec3 T = exp(-L*uK*mix(1., .3, sf)), lc = (uSRGB > .5 ? sRGBToLinear(vec4(c.rgb, 1.)).rgb : c.rgb)*T + uCol*(1. - T);
   gl_FragColor = vec4(uSRGB > .5 ? LinearTosRGB(vec4(lc, 1.)).rgb : lc, c.a); }`
    });
    const acesFit = v => { const a = v * (v + 0.0245786) - 0.000090537, b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; };
    function acesTone(r, g, b) { // salinan ACESFilmicToneMapping three r128 (warna bawah air harus berada di ruang yang sama dengan keluaran air)
        const e = (renderer.toneMappingExposure || 1) / 0.6; r *= e; g *= e; b *= e;
        const x = 0.59719 * r + 0.35458 * g + 0.04823 * b, y = 0.07600 * r + 0.90834 * g + 0.01566 * b, z = 0.02840 * r + 0.13383 * g + 0.83777 * b;
        const fx = acesFit(x), fy = acesFit(y), fz = acesFit(z), cl = v => Math.max(0, Math.min(1, v));
        return [cl(1.60475 * fx - 0.53108 * fy - 0.07367 * fz), cl(-0.10208 * fx + 1.10813 * fy - 0.00605 * fz), cl(-0.00327 * fx - 0.07276 * fy + 1.07602 * fz)];
    }
    function updateUnderwater() {
        camera.getWorldPosition(UW.p); const wl = TP.ready ? wlAt(UW.p.x, UW.p.z) : NaN;
        const on = wl === wl && wl > heightAt(UW.p.x, UW.p.z) + 0.05 && UW.p.y < wl - 0.02;
        UW.uOn.value = on ? 1 : 0; if (!on) return false;
        if (UW.n++ % 20 === 0) { // cahaya yang sampai ke badan air (sama seperti lambert permukaan: langit + ambien + matahari)
            const I = UW.irr.set(0, 0, 0);
            scene.traverse(o => { if (!o.isLight || o.visible === false) return;
                if (o.isHemisphereLight) I.add(new THREE.Vector3(o.color.r, o.color.g, o.color.b).multiplyScalar(o.intensity));
                else if (o.isAmbientLight) I.add(new THREE.Vector3(o.color.r, o.color.g, o.color.b).multiplyScalar(o.intensity));
                else if (o.isDirectionalLight) { const dy = Math.max(0, o.position.y - (o.target ? o.target.position.y : 0)) / Math.max(1e-3, o.position.distanceTo(o.target ? o.target.position : UW.p)); I.add(new THREE.Vector3(o.color.r, o.color.g, o.color.b).multiplyScalar(o.intensity * dy)); } });
        }
        const dk = Math.exp(-Math.max(0, wl - UW.p.y) * 0.12) * 0.85; // makin dalam makin gelap
        const t = acesTone(0.03 * UW.irr.x * dk, 0.085 * UW.irr.y * dk, 0.07 * UW.irr.z * dk);
        UW.uCol.value.set(t[0], t[1], t[2]);
        camera.updateMatrixWorld(); UW.uPI.value.copy(camera.projectionMatrixInverse); UW.uCW.value.copy(camera.matrixWorld); UW.uWL.value = wl;
        return true;
    }
    const compScene = new THREE.Scene(), compCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    { const q = new THREE.Mesh(new THREE.PlaneBufferGeometry(2, 2), compMat); q.frustumCulled = false; compScene.add(q); }
    // Salinan dunia di belakang air: warna + kedalaman linear di alpha. Air lalu digambar ke target yang SAMA dengan
    // depth buffer asli, jadi tersembunyi di balik batu & tebing tanpa membaca balik kedalaman (tanpa pita/banding layar).
    const cpMat = new THREE.ShaderMaterial({
        uniforms: { tC: VOL.uC, tD: VOL.uD, uN: VOL.uN, uF: VOL.uF, uDS: VOL.uDS }, depthTest: false, depthWrite: false, toneMapped: false,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
        fragmentShader: '#include <packing>\nuniform sampler2D tC, tD; uniform float uN, uF, uDS; varying vec2 vUv; void main(){ gl_FragColor = vec4(texture2D(tC, vUv).rgb, -perspectiveDepthToViewZ(texture2D(tD, vUv).r, uN, uF) / uDS); }'
    });
    const cpScene = new THREE.Scene(); { const q = new THREE.Mesh(new THREE.PlaneBufferGeometry(2, 2), cpMat); q.frustumCulled = false; cpScene.add(q); }
    // Ponsel tanpa target half-float: alpha 8 bit x 250 m = anak tangga ~1 m, jadi ketebalan air dangkal di tepi
    // berundak (tepi danau bersisik / bolong). Di perangkat itu kedalaman disalin terpisah, dikemas ke RGBA (~24 bit).
    const cpzMat = new THREE.ShaderMaterial({
        uniforms: { tD: VOL.uD, uN: VOL.uN, uF: VOL.uF }, depthTest: false, depthWrite: false, toneMapped: false,
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
        fragmentShader: '#include <packing>\nuniform sampler2D tD; uniform float uN, uF; varying vec2 vUv; void main(){ gl_FragColor = packDepthToRGBA(clamp(-perspectiveDepthToViewZ(texture2D(tD, vUv).r, uN, uF) / uF, 0., .99999)); }'
    });
    const cpzScene = new THREE.Scene(); { const q = new THREE.Mesh(new THREE.PlaneBufferGeometry(2, 2), cpzMat); q.frustumCulled = false; cpzScene.add(q); }
    // Pantulan planar: scene dicerminkan terhadap permukaan air dekat fokus, dirender kecil lalu didistorsi gelombang
    // Pantulan air ter-bake (burned) sekali ke CubeMap statis: 0 pass render tambahan per frame saat bermain,
    // mulus 60fps tanpa sendat saat berjalan, tetap beriak realtime lewat normal gelombang nW.
    const REFL = { cubeRT: null, cubeCam: null, uCube: { value: null }, uOn: { value: 0 }, bakedKey: '', lvl: 0 };
    function reflSize() {
        const p = (typeof PandoraSettings !== 'undefined') ? PandoraSettings.preset() : {}, l = p.label || '';
        if (l === 'Sangat rendah') return 0;
        if (l === 'Rendah') return 128;
        return (MOBILE || Q.lite) ? 192 : 256;
    }
    // Objek Pandora yang tidak perlu ikut dipantulkan (deklarasi global skrip lain, bisa tidak ada di game hasil export)
    const PANDORA_NO_REFL = {
        fallingLeavesMesh: () => (typeof fallingLeavesMesh !== 'undefined' ? fallingLeavesMesh : null),
        instancedGrassMesh: () => (typeof instancedGrassMesh !== 'undefined' ? instancedGrassMesh : null),
        grassChunksGroup: () => (typeof grassChunksGroup !== 'undefined' ? grassChunksGroup : null)
    };
    const pandoraGlobal = name => { try { return PANDORA_NO_REFL[name] ? PANDORA_NO_REFL[name]() : null; } catch (err) { return null; } };
    function chunkNearWater(m) {
        const u = m.userData; if (u.nwVer === waterVer) return u.nw;
        u.nwVer = waterVer; u.nw = false;
        if (!wlBox) return false;
        const seg = SEG(), size = SIZE(), pad = SCAT_CHUNK * 0.5 + 3, bs = m.geometry.boundingSphere;
        const gi = x => Math.round((x / size + 0.5) * seg);
        const i0 = Math.max(wlBox[0], gi(bs.center.x - pad)), i1 = Math.min(wlBox[2], gi(bs.center.x + pad));
        const j0 = Math.max(wlBox[1], gi(bs.center.z - pad)), j1 = Math.min(wlBox[3], gi(bs.center.z + pad));
        const st = Math.max(1, Math.round(seg / size)); // ~1 m
        for (let j = j0; j <= j1 && !u.nw; j += st) for (let i = i0; i <= i1; i += st) { const w = WL[j * VNW + i]; if (w === w) { u.nw = true; break; } }
        return u.nw;
    }
    function renderReflection() {
        const res = reflSize(); if (!rvMesh || !res) { REFL.uOn.value = 0; reflLvl = NaN; return; }
        const seg = SEG(), size = SIZE();
        if (!wlBox) { REFL.uOn.value = 0; reflLvl = NaN; return; }
        // Cek apakah sudah ter-bake untuk versi air, resolusi, encoding, dan warna langit saat ini
        const sc = WU.uSkyCol.value;
        const skyBucket = `${Math.round(sc.r * 12)}_${Math.round(sc.g * 12)}_${Math.round(sc.b * 12)}`;
        const key = `${waterVer}|${res}|${renderer.outputEncoding}|${skyBucket}`;
        if (!warmForce && REFL.bakedKey === key && REFL.cubeRT) {
            REFL.uOn.value = 1;
            reflLvl = REFL.lvl;
            return;
        }
        // Hitung pusat permukaan air dan ketinggian rata-rata untuk titik bake CubeMap
        let sumX = 0, sumZ = 0, sumY = 0, cnt = 0;
        const step = Math.max(1, Math.floor(Math.max(wlBox[2] - wlBox[0], wlBox[3] - wlBox[1]) / 16));
        for (let j = wlBox[1]; j <= wlBox[3]; j += step) {
            for (let i = wlBox[0]; i <= wlBox[2]; i += step) {
                const w = WL[j * VNW + i];
                if (w !== w) continue;
                sumX += (i / seg - 0.5) * size;
                sumZ += (j / seg - 0.5) * size;
                sumY += w;
                cnt++;
            }
        }
        if (!cnt) { REFL.uOn.value = 0; reflLvl = NaN; return; }
        const cx = sumX / cnt, cz = sumZ / cnt, lvl = sumY / cnt;
        REFL.lvl = lvl;
        reflLvl = lvl;

        if (!REFL.cubeRT || REFL.cubeRT.width !== res || REFL.cubeRT.texture.encoding !== renderer.outputEncoding) {
            if (REFL.cubeRT) REFL.cubeRT.dispose();
            REFL.cubeRT = new THREE.WebGLCubeRenderTarget(res, {
                minFilter: THREE.LinearMipmapLinearFilter,
                magFilter: THREE.LinearFilter,
                generateMipmaps: true,
                format: THREE.RGBAFormat,
                encoding: renderer.outputEncoding
            });
            REFL.cubeCam = new THREE.CubeCamera(0.35, Math.min(camera.far || 500, 420), REFL.cubeRT);
            REFL.uCube.value = REFL.cubeRT.texture;
        }
        REFL.cubeCam.position.set(cx, lvl + 1.8, cz);

        // Sembunyikan air, ikan, objek dinamis pemain/AI agar hanya lingkungan statis yang ter-burn ke pantulan
        const hide = [rvMesh, shMesh, litterSc.group, pebbleSc.group, ...fishMeshes];
        for (const m of grassSc.live.values()) if (m.visible && !chunkNearWater(m)) hide.push(m);
        for (const n of ['fallingLeavesMesh']) { const o = pandoraGlobal(n); if (o && o.isObject3D) hide.push(o); }
        if (typeof wolfCharacter !== 'undefined' && wolfCharacter && wolfCharacter.root) hide.push(wolfCharacter.root);
        if (window.PandoraRemotePlayers && PandoraRemotePlayers.roots) hide.push(...PandoraRemotePlayers.roots());
        if (MOBILE || Q.lite) {
            hide.push(grassSc.group);
            for (const n of ['instancedGrassMesh', 'grassChunksGroup']) { const o = pandoraGlobal(n); if (o && o.isObject3D) hide.push(o); }
            PLANTS.forEach((P, k) => { if (!P.tree && !P.solid && fMeshes[k]) hide.push(...fMeshes[k]); });
        }
        const vis = hide.map(o => o.visible); hide.forEach(o => { o.visible = false; });
        const prevRT = renderer.getRenderTarget();
        const su = renderer.shadowMap.needsUpdate; renderer.shadowMap.needsUpdate = false;
        plantsReflView(true);
        if (window.PandoraImportBatcher) PandoraImportBatcher.showAll(); // pantulan melihat ke segala arah
        try { REFL.cubeCam.update(renderer, scene); }
        finally {
            plantsReflView(false);
            renderer.setRenderTarget(prevRT);
            renderer.shadowMap.needsUpdate = su;
            hide.forEach((o, i) => { o.visible = vis[i]; });
        }
        REFL.uOn.value = 1;
        if (!warmForce) REFL.bakedKey = key;
    }
    TP.rebakeReflection = () => { REFL.bakedKey = ''; };
    // Cahaya harus aktif juga di layer 1 (layer air), kalau tidak air tampil tanpa cahaya
    let lightSyncN = 0;
    function syncLightLayers() { if (lightSyncN++ % 30) return; scene.traverse(o => { if (o.isLight) o.layers.enable(1); }); }
    const _frus = new THREE.Frustum(), _pm = new THREE.Matrix4();
    function riverInView() {
        if (!rvMesh || !TP.ready || !rvMesh.geometry.boundingSphere) return false;
        if (warmForce) return true;
        camera.updateMatrixWorld();
        _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _frus.setFromProjectionMatrix(_pm);
        return _frus.intersectsSphere(rvMesh.geometry.boundingSphere);
    }
    /* ---------- pemanasan shader (layar loading, js/core/shader-warmup.js) ----------
     * Selama pemanasan: jalur air (pantulan + pass volume) dan berkas cahaya dipaksa jalan walau tidak terlihat dari
     * posisi kamera, dan tiap sebaran (rumput, serasah, kerikil) diberi satu mesh wakil bila belum ada petak hidup.
     * Tanpa ini shader itu baru dikompilasi saat pemain pertama kali melihat air / masuk area berumput, terasa
     * sebagai patah sesaat. Mengembalikan fungsi pembersih. */
    let warmForce = false;
    TP.warmup = function () {
        if (!TP.ready) return () => {};
        warmForce = true;
        const proxies = [];
        for (const sc of [grassSc, litterSc, pebbleSc]) {
            const m = new THREE.InstancedMesh(sc.geo, sc.mat, 1);
            m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3);
            m.receiveShadow = true; m.castShadow = false; m.frustumCulled = false; m.raycast = noRay;
            sc.group.add(m); proxies.push([sc.group, m]);
        }
        return () => {
            warmForce = false; REFL.uOn.value = 0; reflLvl = NaN;
            proxies.forEach(([g, m]) => { g.remove(m); m.dispose(); });
        };
    };
    // Efek transparan tanpa kedalaman (percikan, partikel & cahaya skin joran) tidak tercatat di depth buffer, jadi air
    // (pass kedua) menimpanya dan efek di atas permukaan tampak seperti di dalam air. Objek yang didaftarkan di sini
    // dilewati di pass pertama lalu digambar di pass air sesudah permukaan (renderOrder > air); bagian yang benar-benar
    // di bawah permukaan tetap tertutup karena air menulis kedalaman.
    const AFTER_WATER = new Set();
    TP.drawAfterWater = (root) => {
        if (!root || !root.traverse) return;
        root.traverse((o) => {
            if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return;
            const m = Array.isArray(o.material) ? o.material[0] : o.material;
            if (!m || !m.transparent || m.depthWrite) return;
            o.layers.enable(1);
            o.renderOrder = Math.max(o.renderOrder, 20);
            AFTER_WATER.add(o);
        });
    };
    const afterWaterHidden = [];
    function hideAfterWater() {
        AFTER_WATER.forEach((o) => {
            let n = o; while (n.parent) n = n.parent;
            if (n !== scene) { AFTER_WATER.delete(o); return; }   // sudah dikeluarkan dari scene (mis. joran diganti)
            if (o.visible) { o.visible = false; afterWaterHidden.push(o); }
        });
    }
    function showAfterWater() { for (const o of afterWaterHidden) o.visible = true; afterWaterHidden.length = 0; }
    // Dipanggil renderSceneTo (render-loop.js): true = scene sudah digambar ke target (sungai dan/atau berkas cahaya)
    TP.renderScene = function (target) {
        const water = riverInView(), rays = raysOn(), uw = updateUnderwater();
        if (!water) { REFL.uOn.value = 0; reflLvl = NaN; }
        if (!water && !rays && !uw) return false;
        if (water) {
            syncLightLayers();
            const bgc = scene.background && scene.background.isColor ? scene.background : (scene.fog ? scene.fog.color : null);
            if (bgc) WU.uSkyCol.value.copy(bgc);
            renderReflection();
        }
        let w, h;
        if (target) { w = target.width; h = target.height; } else { renderer.getDrawingBufferSize(VOL.sz); w = VOL.sz.x; h = VOL.sz.y; }
        const enc = target ? target.texture.encoding : renderer.outputEncoding;
        if (!VOL.rt || VOL.rt.width !== w || VOL.rt.height !== h || VOL.rt.texture.encoding !== enc) {
            if (VOL.rt) { VOL.rt.depthTexture.dispose(); VOL.rt.dispose(); }
            const dt = new THREE.DepthTexture(w, h); dt.type = THREE.UnsignedIntType; // 24 bit
            VOL.rt = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, encoding: enc, depthTexture: dt, depthBuffer: true });
            const gl = renderer.getContext(), hf = !!(gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'));
            if (VOL.cp) VOL.cp.dispose();
            VOL.cp = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: hf ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false });
            VOL.uDS.value = hf ? 1 : 250;
            if (VOL.cpz) { VOL.cpz.dispose(); VOL.cpz = null; }
            if (!hf) VOL.cpz = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, format: THREE.RGBAFormat, type: THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: false });
            VOL.uZP.value = VOL.cpz ? 1 : 0; VOL.uZ.value = VOL.cpz ? VOL.cpz.texture : VOL.cp.texture;
            VOL.uC.value = VOL.rt.texture; VOL.uCp.value = VOL.cp.texture; VOL.uD.value = dt; VOL.uRI.value.set(1 / w, 1 / h); VOL.uSRGB.value = enc === THREE.sRGBEncoding ? 1 : 0;
        }
        VOL.uN.value = camera.near; VOL.uF.value = camera.far;
        renderer.setRenderTarget(VOL.rt);
        if (water) hideAfterWater();
        try { renderer.render(scene, camera); } finally { showAfterWater(); }
        const ac = renderer.autoClear, su = renderer.shadowMap.needsUpdate;
        if (water) { // air digambar ke target yang sama: depth buffer asli menyembunyikannya di balik batu & tepian
            renderer.setRenderTarget(VOL.cp); renderer.render(cpScene, compCam);
            if (VOL.cpz) { renderer.setRenderTarget(VOL.cpz); renderer.render(cpzScene, compCam); }
            const mask = camera.layers.mask, bg = scene.background;
            renderer.setRenderTarget(VOL.rt); renderer.autoClear = false; camera.layers.set(1); scene.background = null; renderer.shadowMap.needsUpdate = false;
            try { renderer.render(scene, camera); }
            finally { renderer.autoClear = ac; camera.layers.mask = mask; scene.background = bg; renderer.shadowMap.needsUpdate = su; }
        }
        if (rays) renderRays(w, h);
        renderer.setRenderTarget(target); renderer.render(compScene, compCam);
        if (rays) { renderer.autoClear = false; try { renderer.render(RAYS.cScene, compCam); } finally { renderer.autoClear = ac; } }
        return true;
    };
    /* ---------- berkas cahaya: tiap sinar pandang ditelusuri di udara dan tiap langkah diuji ke peta bayangan matahari
     * yang asli, jadi cahaya hanya tampak di tempat yang benar-benar lolos di antara daun ---------- */
    const RAYS = { rt: null, f: 0, uK: { value: 0 } };
    const sunElev = () => Math.asin(Math.max(-1, Math.min(1, TU.uSun.value.y))) * 180 / Math.PI;
    const raysSunUp = () => { const e = sunElev(); return sstep(3, 14, e) * (1 - sstep(70, 88, e)); };
    const isXLow = () => { const p = (typeof PandoraSettings !== 'undefined') ? PandoraSettings.preset() : {}; return (p.label || '') === 'Sangat rendah'; };
    const pandoraSun = () => (typeof sunLight !== 'undefined' && sunLight && sunLight.isDirectionalLight) ? sunLight : null;
    function raysOn() { if (MOBILE) return false; const sl = pandoraSun(); return TP.ready && !isXLow() && !!sl && sl.visible !== false && sl.castShadow && renderer.shadowMap.enabled && !!sl.shadow.map && (warmForce || raysSunUp() > 0.01); }
    const rayMat = new THREE.ShaderMaterial({
        depthTest: false, depthWrite: false, toneMapped: false, defines: { RN: MOBILE ? 14 : 24 },
        uniforms: { tB: { value: null }, uBM: { value: new THREE.Matrix4() }, uBOn: { value: 0 }, tD: VOL.uD, tS: { value: null }, uSM: { value: new THREE.Matrix4() }, uPI: { value: new THREE.Matrix4() }, uCW: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uSun: TU.uSun, uMaxD: { value: 55 }, uDen: { value: 0.005 }, uJ: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
        fragmentShader: `#include <packing>
  uniform sampler2D tD, tS, tB; uniform mat4 uSM, uPI, uCW, uBM; uniform vec3 uCam, uSun; uniform float uMaxD, uDen, uJ, uBOn; varying vec2 vUv;
  // Bayangan panggang (js/core/baked-shadow.js): peta kedalaman matahari 16 bit di kanal RG
  float bakedLit(vec3 p){ vec3 b = (uBM * vec4(p, 1.)).xyz; if (b.x <= 0. || b.x >= 1. || b.y <= 0. || b.y >= 1. || b.z >= 1.) return 1.;
   vec4 t = texture2D(tB, b.xy); return step(b.z - .0015, dot(t.rg, vec2(65280. / 65536., 255. / 65536.))); }
  void main(){
   float d = texture2D(tD, vUv).r; vec4 vp = uPI * vec4(vUv * 2. - 1., d * 2. - 1., 1.); vp /= vp.w;
   vec3 wp = (uCW * vp).xyz, rd = wp - uCam; float L = length(rd); rd /= L; float D = min(L, uMaxD), st = D / float(RN);
   float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))) + uJ);
   float acc = 0., wsum = 0.;
   for (int i = 0; i < RN; i++) { float t = (float(i) + j) * st; vec3 wpi = uCam + rd * t, sc = (uSM * vec4(wpi, 1.)).xyz;
    float lit = 1.; if (all(greaterThan(sc, vec3(0.))) && all(lessThan(sc, vec3(1.)))) lit = step(sc.z - .0015, unpackRGBAToDepth(texture2D(tS, sc.xy)));
    if (uBOn > .5) lit *= bakedLit(wpi);
    float w = exp(-t * uDen); acc += lit * w; wsum += w; }
   float lit = acc / max(wsum, 1e-4), amt = 1. - exp(-D * uDen);
   float c = dot(rd, uSun), g = .62, hg = (1. - g * g) / pow(1. + g * g - 2. * g * c, 1.5);
   gl_FragColor = vec4(lit * amt, amt, hg, 1.); }`
    });
    const rayScene = new THREE.Scene(); { const q = new THREE.Mesh(new THREE.PlaneBufferGeometry(2, 2), rayMat); q.frustumCulled = false; rayScene.add(q); }
    const rayCMat = new THREE.ShaderMaterial({
        defines: { BR: MOBILE ? 1 : 2 }, depthTest: false, depthWrite: false, toneMapped: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
        uniforms: { tR: { value: null }, uTx: { value: new THREE.Vector2() }, uCol: { value: new THREE.Color() }, uK: RAYS.uK },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
        fragmentShader: `uniform sampler2D tR; uniform vec2 uTx; uniform vec3 uCol; uniform float uK; varying vec2 vUv;
  void main(){ vec3 s = vec3(0.); float ws = 0.;
   for (int y = -BR; y <= BR; y++) for (int x = -BR; x <= BR; x++) { vec2 o = vec2(float(x), float(y)); float w = exp(-dot(o, o) * (BR == 1 ? .5 : .3)); s += texture2D(tR, vUv + o * uTx * (BR == 1 ? 1.8 : 1.3)).rgb * w; ws += w; }
   s /= ws; // s.x udara tersinari, s.y total udara, s.z fase matahari
   float shade = min(.5, (s.y - s.x) * .8) * uK; // udara di bayangan daun kehilangan cahaya kabut: inilah yang membuat berkas terbaca
   vec3 c = uCol * s.x * (.04 + s.z * .1) * uK; gl_FragColor = vec4(c / (1. + c), shade); }`
    });
    RAYS.cScene = new THREE.Scene(); { const q = new THREE.Mesh(new THREE.PlaneBufferGeometry(2, 2), rayCMat); q.frustumCulled = false; RAYS.cScene.add(q); }
    function renderRays(w, h) {
        const sl = pandoraSun(), rw = Math.max(1, w >> 1), rh = Math.max(1, h >> 1);
        if (!RAYS.rt || RAYS.rt.width !== rw || RAYS.rt.height !== rh) {
            if (RAYS.rt) RAYS.rt.dispose(); const gl = renderer.getContext(), hf = gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float');
            RAYS.rt = new THREE.WebGLRenderTarget(rw, rh, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: hf ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false });
            rayCMat.uniforms.tR.value = RAYS.rt.texture; rayCMat.uniforms.uTx.value.set(1 / rw, 1 / rh);
        }
        const u = rayMat.uniforms; u.tS.value = sl.shadow.map.texture; u.uSM.value.copy(sl.shadow.matrix);
        // Saat bake aktif peta realtime hanya berisi karakter: celah daun dibaca dari tekstur panggang
        const bk = window.PandoraBakedShadow, bOn = !!(bk && bk.isActive() && bk.texture);
        u.uBOn.value = bOn ? 1 : 0; u.tB.value = bOn ? bk.texture : sl.shadow.map.texture; if (bOn) u.uBM.value.copy(bk.matrix); camera.updateMatrixWorld(); u.uPI.value.copy(camera.projectionMatrixInverse); u.uCW.value.copy(camera.matrixWorld); camera.getWorldPosition(u.uCam.value);
        const fog = scene.fog, fd = !fog ? 0.002 : typeof fog.density === 'number' ? fog.density : 2 / Math.max(1, fog.far); // kabut linear Pandora: kerapatan setara
        u.uDen.value = Math.max(0.004, fd * 2.2); u.uJ.value = (RAYS.f = (RAYS.f + 1) % 64) * 0.618;
        rayCMat.uniforms.uCol.value.copy(sl.color).multiplyScalar(Math.min(1.5, sl.intensity * Math.PI / 3)); // lampu three r128 (legacy) = intensitas fisik / PI
        RAYS.uK.value = raysSunUp();
        const ac = renderer.autoClear; renderer.autoClear = true;
        renderer.setRenderTarget(RAYS.rt); renderer.render(rayScene, compCam); renderer.setRenderTarget(null); renderer.autoClear = ac;
    }
    /* ---------- BIBIR AIR: sapuan ombak, busa renda, pasir basah (dipakai shader air & mesh tepi TerraShore) ----------
     * s = kedalaman air di titik itu (+ di air, - tinggi di atas muka air di darat). Satu fungsi swash() menentukan posisi
     * depan sapuan dalam satuan s untuk tiap titik & waktu, jadi air (s > 0) dan lapisan air tipis di darat (s < 0) selalu
     * selaras: puncak ombak datang di air -> pecah -> menyapu naik ke pasir -> surut meninggalkan pasir basah mengilap.
     * K = kekuatan ombak per titik (danau luas & tenang besar, sungai sempit / berarus deras kecil), dihitung saat air dibangun. */
    const SHORE_U = { uSwK: { value: 1 }, uSwP: { value: 6.5 }, uSObj: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) }, uSObjV: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) } };
    // Ponsel / mode ringan: satu lapis pola sel (separuh biaya per piksel), garis depan memakai renda yang sama
    const swLite = () => (MOBILE || (Q && Q.lite) ? '#define SW_LITE\n' : '');
    const SW_GLSL = `uniform float uSwK; uniform float uSwP;
vec2 swH2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p)*43758.5453); }
float swCell(vec2 p, float t){ vec2 i = floor(p), f = fract(p); float d1 = 8., d2 = 8.;
 for(int y = -1; y <= 1; y++) for(int x = -1; x <= 1; x++){ vec2 g = vec2(float(x), float(y)), o = swH2(i + g); o = .5 + .42*sin(t + 6.2831*o); vec2 r = g + o - f; float d = dot(r, r); if(d < d1){ d2 = d1; d1 = d; } else if(d < d2) d2 = d; }
 return sqrt(d2) - sqrt(d1); }
// renda busa: jaring gelembung yang tidak beraturan. Koordinat dibelokkan noise (tidak ada sel seragam), tebal tepi
// sel bervariasi, skala halus hanya mengisi skala kasar (tanpa titik silang berkilau), lalu dibatasi bercak besar
float swLace(vec2 p, float t){
 vec2 w = texture(uWN, p*.11 + vec2(.23, .61)).xy - .5; p += w*1.1;
 float wd = mix(.06, .26, texture(uWN, p*.21 + vec2(.71, .19)).b);
 float a = 1. - smoothstep(0., wd, swCell(p*3.4, t*.45));
#ifdef SW_LITE
 float b = texture(uWN, p*.9 + vec2(.3, .8)).b;
#else
 float b = 1. - smoothstep(0., wd*.6, swCell(p*8.1 + 3.1, t*.8));
#endif
 float m = texture(uWN, p*.07 + vec2(.41, .07)).b, m2 = texture(uWN, p*.23 + vec2(.13, .37)).b;
 // serat busa tipis bergradasi (bukan jaring rata), sebagian sel pecah membentuk bercak & lubang besar
 float lace = a*(.45 + .55*b)*smoothstep(.2, .65, m2 + .1) + b*.16;
 return clamp(lace, 0., 1.)*smoothstep(.28, .72, m + .12); }
// x = posisi depan sapuan (satuan s), y = 1 saat naik, z = detik sejak mulai surut, w = jangkauan siklus ini; ph = fase 0..1
// g = 0..1: apakah titik ini kebagian sapuan pada siklus ini (acak per bentang tepi & per siklus)
vec4 swash(vec2 P, float K, out float ph, out float g){
 float n1 = texture(uWN, P*.019 + vec2(.13, .71)).b, n2 = texture(uWN, P*.051 + vec2(.61, .29)).b;
 float pr = uTime/uSwP + n1*2.6 + n2*.7, cyc = floor(pr); ph = fract(pr);
 // riak sungai/danau: naik hanya 1-6 cm (bukan ombak laut), jadi di tepian landai pun tidak menjalar jauh ke darat
 float R = K*uSwK*(.012 + .045*texture(uWN, P*.011 + vec2(cyc*.173, cyc*.291)).b);
 // hanya sebagian tepi yang disapu tiap siklus: bercak acak ±3-6 m, berpindah tiap gelombang
 float gn = texture(uWN, P*.047 + vec2(cyc*.379 + .21, cyc*.217 + .63)).b*.75 + texture(uWN, P*.13 + vec2(cyc*.11, .37)).b*.25;
 g = smoothstep(.47, .6, gn); R *= g;
 float a = .36, s0 = .05, f;
 if(ph < a){ float u = ph/a; f = mix(s0, -R, 1. - (1. - u)*(1. - u)); } // naik: cepat lalu melambat (gravitasi)
 else { float u = (ph - a)/(1. - a); f = mix(-R, s0, pow(u, 1.7)); }     // surut: mula-mula pelan, lalu mengalir turun
 return vec4(f, ph < a ? 1. : 0., ph < a ? 0. : (ph - a)*uSwP, R); }`;
    let shoreMat = null, shMesh = null, SHS = null, SHK = null;
    function getShoreMat() {
        if (shoreMat) return shoreMat;
        shoreMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
        shoreMat.onBeforeCompile = sh => {
            Object.assign(sh.uniforms, { uTime: GU.uTime, uWN: WU.uWN, uSkyCol: WU.uSkyCol, uWake: WAKE_U.uWake, uSplash: WAKE_U.uSplash, uSObj: SHORE_U.uSObj, uSObjV: SHORE_U.uSObjV, uSwK: SHORE_U.uSwK, uSwP: SHORE_U.uSwP });
            sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aS; attribute float aK; attribute vec2 aF; varying float vS; varying float vK; varying vec2 vFl; varying vec2 vWP; varying float vNy;')
                .replace('#include <begin_vertex>', '#include <begin_vertex>\nvS = aS; vK = aK; vFl = aF; vWP = (modelMatrix*vec4(position, 1.)).xz; vNy = normalize(mat3(modelMatrix)*objectNormal).y;');
            sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uTime; uniform sampler2D uWN; uniform vec3 uSkyCol; uniform vec4 uWake[16]; uniform vec4 uSplash[2]; uniform vec4 uSObj[4]; uniform vec4 uSObjV[4];
varying float vS; varying float vK; varying vec2 vFl; varying vec2 vWP; varying float vNy;
${swLite()}${SW_GLSL}`)
                .replace('#include <color_fragment>', `#include <color_fragment>
 float swFade = 1. - smoothstep(40., 75., length(vViewPosition));
 float sS = vS, sK = vK*swFade, sPh, sG; vec4 sw = swash(vWP, sK, sPh, sG);
 float sF = sw.x, sR = sw.w, sRm = sK*uSwK*.06 + .008;
 float sE = sS + (texture(uWN, vWP*.31 + vec2(.17, .53)).b - .5)*.02;   // tepi sapuan tidak lurus
 float cov = smoothstep(sF - .003, sF + .008, sE), thick = clamp((sE - sF)/.06, 0., 1.);
 float lc = swLace(vWP - vFl*uTime*.04, uTime);
 float foamA = 0.; // busa bibir air dimatikan; hanya busa dari objek/karakter di bawah
 float wet = 0.; // efek pasir basah di tepian air dimatikan (tanpa pita gelap / bekas basah)
 float gloss = (1. - cov)*(1. - sw.y)*clamp((sE + sR)/max(sF + sR, .002), 0., 1.); // baru ditinggal air: mengilap
 gloss = 0.; // tanpa kilap basah setelah air surut
 vec2 swGr = vec2(0.);
 for(int i = 0; i < 4; i++){ vec4 O = uSObj[i]; if(O.z <= 0.) continue; vec2 dv = vWP - O.xy; float d = length(dv) + 1e-3;
  // kaki di lapisan air tipis: hanya riak kecil (tanpa busa / bercak bundar; bekas kaki basah: wet-footprints.js)
  swGr += dv/d*sin((d - O.z)*40. - uTime*9.)*exp(-max(d - O.z, 0.)*5.)*cov*.15; }
 for(int i = 0; i < 16; i++){ vec4 W = uWake[i]; float age = uTime - W.z; if(age < 0. || age > 2.) continue; vec2 dv = vWP - W.xy; float d = length(dv) + 1e-3, x = d - (.1 + age*.8);
  float rim = exp(-x*x/(.01 + age*.05))*(1. - age*.5)*W.w; foamA = max(foamA, rim*cov*.6*lc); swGr += dv/d*sin(x*30.)*rim*cov*.4; }
 for(int i = 0; i < 2; i++){ vec4 S2 = uSplash[i]; float age = uTime - S2.z; if(age < 0. || age > 3.) continue; float d = length(vWP - S2.xy), r = .2 + (.3 + age*.5)*S2.w, k = 1. - age/3.;
  foamA = max(foamA, smoothstep(r, r*.3, d)*k*k*.7*lc); }
 swGr += (texture(uWN, vWP*.6 + uTime*vec2(.03, .02)).xy*2. - 1.)*.12*thick*cov;           // riak halus di lapisan air
 foamA *= smoothstep(.5, .85, vNy); // tebing curam: pola dari atas memanjang tegak, jadi busa diredam
 float filmA = cov*(.12 + .22*thick);
 float wa = wet*(.5 + .12*gloss), la = filmA, fa = foamA*.93;
 float sA = fa + la*(1. - fa) + wa*(1. - fa)*(1. - la);
 vec3 sC = vec3(.9, .92, .9)*fa + vec3(.035, .05, .045)*la*(1. - fa) + vec3(.012, .01, .008)*wa*(1. - fa)*(1. - la);
 float swRough = mix(mix(.85, .07, max(cov, gloss)), .9, foamA), swRefl = max(filmA*1.6, gloss*.45)*(1. - foamA);
 diffuseColor = vec4(sC/max(sA, 1e-4), sA*smoothstep(.025, .0, sS)*swFade); // di bawah air: busa digambar shader air`)
                .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = swRough;')
                .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize(normal + (viewMatrix*vec4(swGr.x, 0., swGr.y, 0.)).xyz);')
                .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
 { vec3 wV = normalize(vViewPosition); float fr = .02 + .98*pow(1. - clamp(dot(normal, wV), 0., 1.), 5.);
   vec3 rW = inverseTransformDirection(reflect(-wV, normal), viewMatrix);
   totalEmissiveRadiance += uSkyCol*(.55 + .45*clamp(rW.y, 0., 1.))*fr*swRefl/max(diffuseColor.a, .08); }`);
        };
        return shoreMat;
    }
    // Lapisan tepi: grid terrain di pita bibir air. Muka air diperpanjang beberapa sel ke darat (rata-rata tetangga),
    // s = muka air - tanah tiap titik, K dari luas air terbuka di sekitar (jumlah sel air dalam radius ~8 m) & arus.
    function buildShore(i0, j0, bw, bh, LV, FX, FZ, org) {
        if (shMesh) { scene.remove(shMesh); shMesh.geometry.dispose(); shMesh = null; }
        const seg = SEG(), vn = seg + 1, size = SIZE(), cell = size / seg, Hp = HA();
        SHS = new Float32Array(vn * vn).fill(NaN); SHK = new Float32Array(vn * vn);
        const M = Math.max(3, Math.ceil(3 / cell)), a0 = Math.max(0, i0 - M), b0 = Math.max(0, j0 - M), a1 = Math.min(seg, i0 + bw - 1 + M), b1 = Math.min(seg, j0 + bh - 1 + M);
        const W = a1 - a0 + 1, H = b1 - b0 + 1, N = W * H, L = new Float32Array(N).fill(NaN), K = new Float32Array(N), SX = new Float32Array(N), SZ = new Float32Array(N), wet = new Uint8Array(N);
        for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { const k = j * bw + i, q = (j + j0 - b0) * W + (i + i0 - a0); if (LV[k] === LV[k]) { L[q] = LV[k]; SX[q] = FX[k]; SZ[q] = FZ[k]; wet[q] = org[k]; } }
        // luas air terbuka: tabel jumlah kumulatif sel air, dibaca dalam kotak radius ~8 m
        const sat = new Float32Array((W + 1) * (H + 1)), rr = Math.max(3, Math.round(8 / cell));
        for (let j = 0; j < H; j++) { let row = 0; for (let i = 0; i < W; i++) { row += wet[j * W + i]; sat[(j + 1) * (W + 1) + i + 1] = sat[j * (W + 1) + i + 1] + row; } }
        for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
            const q = j * W + i; if (L[q] !== L[q]) continue;
            const x0 = Math.max(0, i - rr), x1 = Math.min(W, i + rr + 1), y0 = Math.max(0, j - rr), y1 = Math.min(H, j + rr + 1);
            const n = sat[y1 * (W + 1) + x1] - sat[y0 * (W + 1) + x1] - sat[y1 * (W + 1) + x0] + sat[y0 * (W + 1) + x0], frac = n / ((x1 - x0) * (y1 - y0));
            K[q] = (0.3 + 0.7 * sstep(0.15, 0.5, frac)) * (1 - 0.55 * sstep(0.35, 1.3, Math.hypot(SX[q], SZ[q])));
        }
        for (let it = 0; it < M; it++) { // perpanjang muka air, K & arus ke darat
            const T = L.slice(), TK = K.slice(), TX = SX.slice(), TZ = SZ.slice();
            for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
                const q = j * W + i; if (L[q] === L[q]) continue; let sl = 0, sk = 0, sx = 0, sz = 0, n = 0;
                for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue; const r = jj * W + ii; if (L[r] === L[r]) { sl += L[r]; sk += K[r]; sx += SX[r]; sz += SZ[r]; n++; } }
                if (n) { T[q] = sl / n; TK[q] = sk / n; TX[q] = sx / n; TZ[q] = sz / n; }
            }
            L.set(T); K.set(TK); SX.set(TX); SZ.set(TZ);
        }
        const S = new Float32Array(N).fill(NaN);
        for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const q = j * W + i; if (L[q] !== L[q]) continue; const o = (j + b0) * vn + i + a0; S[q] = L[q] - 0.02 - Hp[o * 3 + 1]; SHS[o] = S[q]; SHK[o] = K[q]; }
        const pos = [], aS = [], aK = [], aF = [], ix = [], vi = new Int32Array(N).fill(-1); let nv = 0;
        const vert = q => { if (vi[q] >= 0) return vi[q]; const i = q % W, j = (q - i) / W, o = (j + b0) * vn + i + a0; pos.push(((i + a0) / seg - 0.5) * size, Hp[o * 3 + 1] + 0.012, ((j + b0) / seg - 0.5) * size); aS.push(S[q]); aK.push(K[q]); aF.push(SX[q], SZ[q]); return vi[q] = nv++; };
        for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
            const a = j * W + i, b = a + 1, c = a + W, d = c + 1, sa = S[a], sb = S[b], sc = S[c], sd = S[d];
            if (sa !== sa || sb !== sb || sc !== sc || sd !== sd) continue;
            const mn = Math.min(sa, sb, sc, sd), mx = Math.max(sa, sb, sc, sd);
            if (mn > 0.05 || mx < -0.15) continue; // terendam (digambar air) atau terlalu tinggi dari air (sapuan maks. ±7 cm)
            const A = vert(a), B = vert(b), C = vert(c), D = vert(d); ix.push(A, C, B, B, C, D);
        }
        if (!ix.length) return;
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aS', new THREE.Float32BufferAttribute(aS, 1)); g.setAttribute('aK', new THREE.Float32BufferAttribute(aK, 1)); g.setAttribute('aF', new THREE.Float32BufferAttribute(aF, 2));
        g.setIndex(ix); g.computeVertexNormals(); g.computeBoundingSphere();
        shMesh = new THREE.Mesh(g, getShoreMat()); shMesh.name = 'TerraShore'; shMesh.raycast = noRay; shMesh.receiveShadow = true; shMesh.renderOrder = 9; scene.add(shMesh);
    }
    // s di titik dunia (muka air - tanah, diperpanjang ke darat); NaN bila jauh dari air
    const shoreAt = (x, z) => { if (!SHS) return NaN; const seg = SEG(), size = SIZE(), i = Math.round((x / size + 0.5) * seg), j = Math.round((z / size + 0.5) * seg); if (i < 0 || j < 0 || i > seg || j > seg) return NaN; return SHS[j * (seg + 1) + i]; };
    TP.shore = SHORE_U; TP.shoreAt = shoreAt; TP.timeU = GU.uTime;
    waterMat.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, { uSwK: SHORE_U.uSwK, uSwP: SHORE_U.uSwP, uTime: GU.uTime, uWN: WU.uWN, uSkyCol: WU.uSkyCol, uFoamT: FOAMU.uFoamT, uFoamB: FOAMU.uFoamB, uReflCube: REFL.uCube, uReflOn: REFL.uOn, uRise: LIFE_U.uRise, uWake: WAKE_U.uWake, uTrail: WAKE_U.uTrail, uUWCol: UW.uCol, uCamUW: UW.uOn, uWader: WAKE_U.uWader, uWaderV: WAKE_U.uWaderV, uSplash: WAKE_U.uSplash, uSceneC: VOL.uCp, uSceneZ: VOL.uZ, uZPack: VOL.uZP, uDS: VOL.uDS, uResInv: VOL.uRI, uNear: VOL.uN, uFar: VOL.uF, uSceneSRGB: VOL.uSRGB });
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aR; attribute vec2 aF; attribute float aK; varying float vK; varying vec3 vRU; varying vec2 vRF; varying vec2 vWP; varying vec3 vWP3;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvK = aK; vRU = aR; vRF = aF; vec4 wp4 = modelMatrix*vec4(position,1.); vWP = wp4.xz; vWP3 = wp4.xyz;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uTime; uniform sampler2D uWN; uniform vec3 uSkyCol; uniform sampler2D uFoamT; uniform vec4 uFoamB; uniform vec4 uRise[4]; uniform vec4 uWake[16]; uniform vec4 uTrail[64]; uniform vec3 uUWCol; uniform float uCamUW; uniform vec4 uWader[2]; uniform vec4 uWaderV[2]; uniform vec4 uSplash[2]; uniform samplerCube uReflCube; uniform float uReflOn; varying vec3 vWP3;
uniform sampler2D uSceneC; uniform sampler2D uSceneZ; uniform float uZPack; uniform float uDS; uniform vec2 uResInv; uniform float uNear; uniform float uFar; uniform float uSceneSRGB; varying vec3 vRU; varying vec2 vRF; varying vec2 vWP;
vec2 wnt(vec2 uv){ return texture(uWN, uv).xy*2.-1.; }
vec3 tpDec(vec4 c){ return uSceneSRGB > .5 ? sRGBToLinear(c).rgb : c.rgb; }
varying float vK;
${swLite()}${SW_GLSL}`)
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
 float wd = vRU.x, sl = min(vRU.y, 1.), absb = 1. - exp(-max(wd,0.)*1.25);
 vec2 fl = vRF*(.3 + min(sl, .8)*1.1);
 float cy = uTime*.22, p0 = fract(cy), p1 = fract(cy+.5), xw = abs(p0-.5)*2.;
 vec2 q0 = vWP - fl*p0*2.6, q1 = vWP - fl*p1*2.6;
 vec2 g0 = wnt(q0*.11) + wnt(q0*.31 + vec2(.37,.11))*.55;
 vec2 g1 = wnt(q1*.11 + vec2(.5,.25)) + wnt(q1*.31 + vec2(.87,.61))*.55;
 vec2 g = mix(g0, g1, xw) + wnt(vWP*.035 + uTime*vec2(.006,.004))*.35;
 for(int i=0;i<4;i++){ vec4 R = uRise[i]; float age = uTime - R.z; if(age < 0. || age > 3.2) continue; vec2 dv = vWP - R.xy; float d = length(dv) + 1e-3, r = .06 + age*.45, w = .04 + age*.05;
  float env = exp(-(d - r)*(d - r)/(w*w))*(1. - age/3.2)*R.w; g += dv/d*sin((d - r)*48.)*env*1.3; } // riak cincin saat ikan menyambar permukaan
 float wkF = 0.; vec2 gw = vec2(0.);
 { // WAKE JEJAK LINTASAN (world-anchored): tiap bagian jalur yang dilewati pemain memancarkan paket gelombang
   // yang merambat menjauh ke samping. Bagian jalur yang lebih tua sudah merambat lebih jauh, sehingga bentuk V
   // muncul sendiri dari riwayat gerak (melengkung saat berbelok, tertinggal di air, memudar perlahan) - tidak
   // menempel pada arah hadap. uTrail[0] = posisi kini, [1..] = titik jalur dari terbaru ke terlama.
   // .xy = posisi, .z = waktu, .w = kekuatan (0..1) + 2*floor(kecepatan*4)
   // Dua lintasan: (1) jarak terdekat ke jalur, (2) rata-rata berbobot semua segmen yang hampir sama dekat, supaya
   // umur/kekuatan tidak melompat di sambungan segmen (penyebab V tampak putus-putus).
   // Beberapa lintasan (pemain sendiri + pemain lain) berurutan dalam satu array: dipisah slot .z=-99 (.w=0), diakhiri .w=-1.
   float bx = 1e9;
   for(int i=0;i<63;i++){ vec4 A = uTrail[i], B = uTrail[i+1]; if(A.w < -.5) break; if(B.z < -50. || A.z < -50. || A.z - B.z > .9) continue;
    vec2 ab = B.xy - A.xy; float L2 = dot(ab, ab); if(L2 < 1e-5) continue;
    float t = clamp(dot(vWP - A.xy, ab)/L2, 0., 1.); bx = min(bx, length(vWP - (A.xy + ab*t))); }
   float bAge = 0., bStr = 0., bSp = 0., bW = 0.; vec2 bDv = vec2(0.);
   if(bx < 7.){
    float ps = 1.;
    for(int i=0;i<63;i++){ vec4 A = uTrail[i], B = uTrail[i+1]; if(A.w < -.5) break; float hd = ps; ps = A.z < -50. ? 1. : 0.; if(B.z < -50. || A.z < -50. || A.z - B.z > .9) continue;
     vec2 ab = B.xy - A.xy; float L2 = dot(ab, ab); if(L2 < 1e-5) continue;
     float tr = dot(vWP - A.xy, ab)/L2, t = clamp(tr, 0., 1.); vec2 dv = vWP - (A.xy + ab*t); float x = length(dv);
     float wt = exp(-(x - bx)*9.); if(wt < .01) continue;
     float sA = floor(A.w*.5), sB = floor(B.w*.5), st = mix(A.w - sA*2., B.w - sB*2., t);
     if(hd > .5) st *= smoothstep(-.7, 0., tr*sqrt(L2)); // di depan kepala jalur: memudar, tidak ada cincin di depan badan
     bW += wt; bAge += (uTime - mix(A.z, B.z, t))*wt; bStr += st*wt; bSp += mix(sA, sB, t)*.25*wt; bDv += dv/max(x, 1e-3)*wt; }
    if(bW > 0.){ bAge /= bW; bStr /= bW; bSp /= bW; bDv = normalize(bDv + vec2(1e-5))*bx; } }
   if(bx < 7. && bStr > .01){
    float a = bAge, life = 4.5;
    if(a > 0. && a < life){
     float c = .32 + .2*min(bSp, 5.), R = .22 + c*a;              // jari-jari depan gelombang (merambat ke samping)
     float w = .24 + a*.18, k = 6.2832/(.75 + a*.30);           // paket melebar & panjang gelombang memanjang (dispersi): alun halus, bukan garis rapat
     float fd = smoothstep(life, life*.45, a); // ujung jejak meluruh halus ke nol (tanpa potongan tajam)
     float u = (bx - R)/w, env = exp(-u*u), A0 = bStr*fd*smoothstep(0., .4, a)/(1. + a*.5); // muncul lembut dari badan
     float ph = k*(bx - R), dEnv = -2.*u/w*env;
     float dh = (dEnv*cos(ph) - env*k*sin(ph))*A0;                // turunan tinggi terhadap jarak menyamping
     gw += bDv/max(bx, 1e-3)*dh*1.1;
     // busa tipis: hanya di puncak terdepan saat masih muda + air bergolak sempit tepat di jalur
     wkF = max(wkF, exp(-u*u*3.)*smoothstep(1.6, .2, a)*smoothstep(0., .35, a)*bStr*.22);
     wkF = max(wkF, exp(-bx*bx/(.05 + a*.08))*exp(-a*1.3)*bStr*.3);
    } } }
 for(int i=0;i<16;i++){ vec4 R = uWake[i]; float age = uTime - R.z; if(age < 0. || age > 2.4) continue; vec2 dv = vWP - R.xy; float d = length(dv) + 1e-3, r = .1 + age*.8, fd = 1. - age/2.4;
  float x = d - r, env = exp(-x*x/(.012 + age*.06))*fd*fd*R.w; // kereta gelombang melebar & melemah saat merambat (dispersi)
  gw += dv/d*sin(x*30. - age*3.)*env; wkF = max(wkF, exp(-x*x/.005)*smoothstep(.8, 0., age)*R.w); } // riak & busa jejak karakter
 for(int i=0;i<2;i++){ vec4 C = uWader[i]; if(C.w <= 0.) continue; vec2 dv = vWP - C.xy; float d = length(dv) + 1e-3, x = d - C.w;
  gw += dv/d*sin(d*34. - uTime*10.)*exp(-max(x, 0.)*6.)*.12*C.z; wkF = max(wkF, exp(-x*x/(C.w*C.w*.10))*(.22 + C.z*.30)); // riak kecil & busa tipis tepat di garis air tubuh
  vec4 V = uWaderV[i]; if(V.w > .01){ // bergerak: gundukan haluan di depan badan, air putih bergolak (lari) di belakang
   vec2 fw = V.xy, sd = vec2(-fw.y, fw.x); float R = C.w, al = dot(dv, fw), lt = dot(dv, sd), b = -al, sa = R*.6, sl = R*1.1, a0 = al - R*.8;
   float bow = exp(-a0*a0/(sa*sa) - lt*lt/(sl*sl)); gw += (fw*(-2.*a0/(sa*sa)) + sd*(-2.*lt/(sl*sl)))*bow*V.w*.18;
   // (bentuk V digambar dari jejak lintasan di atas, bukan dari arah hadap)
   float bb = max(b + R*.4, 0.);
   float rnk = smoothstep(2.4, 5.8, V.z); // air putih bergolak hanya saat lari
   float churn = exp(-lt*lt/(R*R*(.5 + bb*1.2)))*exp(-bb/(.9 + V.z*.25))*step(-R*.3, b)*rnk;
   gw += vec2(sin(vWP.y*23. + uTime*13.), cos(vWP.x*21. - uTime*11.))*churn*V.w*.5;
   wkF = max(wkF, max(churn, bow*.6)*V.w); } }
 for(int i=0;i<2;i++){ vec4 S2 = uSplash[i]; float age = uTime - S2.z; if(age < 0. || age > 3.5) continue; float d = length(vWP - S2.xy) + 1e-3, r = .2 + (.3 + age*.55)*S2.w, k = 1. - age/3.5;
  float x = d - r, rim = exp(-x*x/(.015 + age*.03)); wkF = max(wkF, (smoothstep(r, r*.2, d)*.65 + rim*.8)*k*k*min(1., S2.w*1.4)); gw += (vWP - S2.xy)/d*sin(x*24.)*rim*k*S2.w*.6; } // busa & gelembung di titik mencebur
 vec4 fmT = texture(uFoamT, (vWP - uFoamB.xy)*uFoamB.zw); float rf = max(fmT.r*.6, fmT.g), kk = .15 + min(sl, .6)*.3 + rf*.45;
 vec2 gk = g*kk + gw*.3; vec3 nW = normalize(vec3(-gk.x, 1., -gk.y));
 normal = normalize((viewMatrix*vec4(nW,0.)).xyz);
 vec3 wV = normalize(vViewPosition);
 float aAbs = mix(.04, .9, absb);
 mat2 wr = mat2(.6,.8,-.8,.6); float fh = mix(texture(uWN, q0*.6).b * texture(uWN, wr*q0*1.7 + .2).b, texture(uWN, q1*.6 + .5).b * texture(uWN, wr*q1*1.7 + .7).b, xw) * 1.6;
 float foam = smoothstep(.3,.7,sl) * smoothstep(.25,.7,wd) * smoothstep(.66,.88, fh) * .55;
 { // busa kontak mengikuti garis air asli batu (R = kedekatan), gumpalan sobek hanyut ke hilir (G), semua terbawa arus
  vec2 fv = vRF*(.55 + min(sl,.8)*1.2); float cf = uTime*.5, f0 = fract(cf), f1 = fract(cf+.5), fx2 = abs(f0-.5)*2.;
  vec2 r0 = vWP - fv*f0*1.6, r1 = vWP - fv*f1*1.6;
  float nA = mix(texture(uWN, r0*1.9 + .13).b * texture(uWN, wr*r0*4.3 + .51).b, texture(uWN, r1*1.9 + .63).b * texture(uWN, wr*r1*4.3 + .21).b, fx2) * 1.6;
  float nB = mix(texture(uWN, r0*.7 + .33).b, texture(uWN, r1*.7 + .83).b, fx2);
  float px = fmT.r, lap = sin(uTime*2.6 - px*7. + nB*6.)*.5 + .5;
  float contact = smoothstep(.5, .82, px + (nA - .5)*.42 + lap*.13 - .06);
  float lace = smoothstep(.35, .75, nA);
  float wk = fmT.g * smoothstep(.62, .95, nA*.85 + nB*.45 + fmT.g*.3 - .15);
  foam = max(foam, max(contact*mix(.55, .85, lace), wk*.7));
  foam = max(foam, wkF*smoothstep(.3, .85, nA*.45 + nB*.65)*.7); }
 diffuseColor.rgb = mix(vec3(.03,.085,.07), vec3(.8,.84,.82), foam); // albedo hamburan badan air (disinari + dibayangi matahari)
 float wShore = smoothstep(0.,.06,wd), wEdge = smoothstep(.02,.45,wd);`)
            .replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );', `if(!gl_FrontFacing){ // dilihat dari BAWAH air: jendela Snell (dunia atas terbiaskan) + pantulan total di luar sudut kritis
   float cI = clamp(dot(-wV, normal), 0., 1.), s2 = 1.769*(1. - cI*cI), tir = smoothstep(.84, 1., s2);
   float cT = sqrt(max(0., 1. - s2)), F = mix(.02 + .98*pow(1. - cT, 5.), .55, tir); // di luar jendela tetap agak tembus (dunia atas redup & terdistorsi)
   vec2 suv = gl_FragCoord.xy*uResInv, ruv = clamp(suv - nW.xz*vec2(.07,.05)*(.5 + kk)*(1. + tir*1.5), vec2(.001), vec2(.999));
   vec3 above = tpDec(texture2D(uSceneC, ruv))*mix(1., .6, tir);
   vec3 c = mix(above*(1. - F), uUWCol*.8, F);
   c = mix(c, uUWCol*2.5 + vec3(.04), foam*.55); // busa dari bawah: bayangan keruh terang, bukan putih solid
   gl_FragColor = vec4(c, 1.); } else { vec3 rV = reflect(-wV, normal); float ry = dot(rV, normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz)), skyK = smoothstep(.1,.6,ry);
   vec3 tint = mix(vec3(.07,.1,.07), vec3(.7,.76,.78), skyK) * (1.-foam);
   // volume asli: yang ada di balik permukaan (dasar, batu, ikan) dibaca dari pass buram dan diserap sepanjang jalur cahaya di air
   vec2 suv = gl_FragCoord.xy*uResInv; float zW = vViewPosition.z, rl = length(vViewPosition)/max(zW, 1e-3);
   float zS0 = uZPack > .5 ? unpackRGBAToDepth(texture2D(uSceneZ, suv)) * uFar : texture2D(uSceneC, suv).a * uDS; float th0 = max(0., zS0 - zW)*rl;
   vec2 ruv2 = clamp(suv + nW.xz*vec2(.05,.035)*min(th0, 1.2)*(.5 + kk)/max(1., zW*.06), vec2(.001), vec2(.999));
   float zS = uZPack > .5 ? unpackRGBAToDepth(texture2D(uSceneZ, ruv2)) * uFar : texture2D(uSceneC, ruv2).a * uDS; if(zS < zW){ ruv2 = suv; zS = zS0; }
   float th = max(0., zS - zW)*rl; vec3 Tr = exp(-th*vec3(.6,.16,.22));
   vec3 scn = tpDec(texture2D(uSceneC, ruv2)), scn0 = tpDec(texture2D(uSceneC, suv));
   vec3 tD = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
   // Fresnel dibatasi: pada sudut sangat rendah air tetap memperlihatkan warna badannya (tidak jadi cermin putih polos)
   float frS = min(.02 + .98*pow(1.-clamp(dot(normal, wV),0.,1.), 5.), .66) * mix(.35, 1., wEdge) * (1.-foam);
   vec3 hdr = mix(tD*(1.-Tr), tD, foam)*(1.-frS) + reflectedLight.directSpecular*(1.-foam) + totalEmissiveRadiance;
   if(uReflOn < .5) hdr += reflectedLight.indirectSpecular*tint + uSkyCol*tint*frS;
   #ifdef TONE_MAPPING
   hdr = toneMapping(hdr);
   #endif
   vec3 wo = hdr + scn*Tr*(1.-foam)*(1.-frS);
   if(uReflOn > .5){
    vec3 viewW = normalize(cameraPosition - vWP3);
    vec3 nRefl = normalize(vec3(nW.x * 1.15, max(nW.y, 0.25), nW.z * 1.15));
    vec3 rDir = reflect(-viewW, nRefl);
    rDir.y = max(rDir.y, 0.02);
    vec3 rc = tpDec(textureCube(uReflCube, rDir));
    // langit pantulan yang sangat terang dikompres & sedikit diwarnai air agar tidak menjadi bidang putih terang
    rc = rc / (1. + max(max(rc.r, rc.g), rc.b) * .45) * vec3(.86, .95, .97);
    wo += rc * frS * 1.1; }
   gl_FragColor = vec4(mix(scn0, min(wo, vec3(1.)), wShore), 1.); }`)
            .replace('#include <tonemapping_fragment>', '')
            .replace('#include <premultiplied_alpha_fragment>', '');
    };
    const _fv = new THREE.Vector3(), _fm2 = new THREE.Matrix4(), _fq2 = new THREE.Quaternion(), _fe2 = new THREE.Euler();
    const ROCK_KS = () => ['rock', 'cliff', 'mossrock'].map(id => PLANTS.findIndex(P => P.id === id));
    // Tekstur halus di sekitar tiap batu yang menembus permukaan: R = kedekatan ke garis air aslinya, G = bantalan + jejak arus
    function buildFoamTex(i0, j0, bw, bh, LV, FX, FZ) {
        const seg = SEG(), size = SIZE(), cell = size / seg;
        const x0 = (i0 / seg - 0.5) * size, z0 = (j0 / seg - 0.5) * size, wm = (bw - 1) * cell, hm = (bh - 1) * cell, cap = MOBILE ? 768 : 1280, fc = Math.max(0.1, Math.max(wm, hm) / cap);
        const TW = Math.max(1, Math.ceil(wm / fc) + 1), TH = Math.max(1, Math.ceil(hm / fc) + 1), D = new Uint8Array(TW * TH * 4), NB = 48, prof = new Float32Array(NB), cntb = new Uint8Array(NB);
        const lvAt = (x, z) => { const i = Math.round((x - x0) / cell), j = Math.round((z - z0) / cell); if (i < 0 || j < 0 || i >= bw || j >= bh) return NaN; return LV[j * bw + i]; };
        const [, kCliff] = ROCK_KS();
        for (const k of ROCK_KS()) {
            if (k < 0 || !FL[k].length) continue;
            const P = PLANTS[k], ms = plantMeshes(k);
            for (const it of FL[k]) {
                const wl = lvAt(it.x, it.z); if (wl !== wl) continue;
                const geo = ms[(it.v || 0) % ms.length].geometry, pa = geo.attributes.position;
                _fe2.set(it.tx * P.tilt, it.r, it.tz * P.tilt); _fq2.setFromEuler(_fe2); _fm2.compose(_fv.set(it.x, heightAt(it.x, it.z) - (k === kCliff ? 0.3 * it.s : 0.02), it.z), _fq2, _s.set(it.s, it.s * it.sy, it.s));
                let ymin = 1e9, ymax = -1e9; const vs = new Float32Array(pa.count * 3);
                for (let n = 0; n < pa.count; n++) { _fv.fromBufferAttribute(pa, n).applyMatrix4(_fm2); vs[n * 3] = _fv.x - it.x; vs[n * 3 + 1] = _fv.y; vs[n * 3 + 2] = _fv.z - it.z; ymin = Math.min(ymin, _fv.y); ymax = Math.max(ymax, _fv.y); }
                if (ymax < wl - 0.03 || ymin > wl) continue; // terendam penuh, atau kering di atas air
                prof.fill(0); cntb.fill(0); let band = Math.max(0.05, (ymax - ymin) * 0.1);
                for (let tries = 0; tries < 3; tries++) {
                    for (let n = 0; n < pa.count; n++) { const y = vs[n * 3 + 1]; if (Math.abs(y - wl) > band) continue; const dx = vs[n * 3], dz = vs[n * 3 + 2], b = ((Math.atan2(dz, dx) / 6.2832 + 1) * NB | 0) % NB, r = Math.hypot(dx, dz); if (r > prof[b]) prof[b] = r; cntb[b] = 1; }
                    let c = 0; for (let b = 0; b < NB; b++) c += cntb[b]; if (c > NB * 0.4) break; band *= 2;
                }
                let any = 0; for (let b = 0; b < NB; b++) any += cntb[b]; if (!any) continue;
                for (let b = 0; b < NB; b++) if (!cntb[b]) { let l = 1, r = 1; while (!cntb[(b - l + NB) % NB]) l++; while (!cntb[(b + r) % NB]) r++; prof[b] = (prof[(b - l + NB) % NB] * r + prof[(b + r) % NB] * l) / (l + r); }
                { const t = prof.slice(); for (let b = 0; b < NB; b++) prof[b] = (t[(b + NB - 1) % NB] + 2 * t[b] + t[(b + 1) % NB]) / 4; }
                let rl = 0, rmax = 0; for (let b = 0; b < NB; b++) { rl += prof[b]; rmax = Math.max(rmax, prof[b]); } rl /= NB; if (rmax < 0.05) continue;
                const ci = Math.round((it.x - x0) / cell), cj = Math.round((it.z - z0) / cell), ck = Math.min(bh - 1, Math.max(0, cj)) * bw + Math.min(bw - 1, Math.max(0, ci));
                let fx = FX[ck] || 0, fz = FZ[ck] || 0; const fs = Math.min(1, Math.hypot(fx, fz)); const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
                const reach = rmax + 0.5 + rl * 4 * (0.3 + fs), ti0 = Math.max(0, Math.floor((it.x - reach - x0) / fc)), ti1 = Math.min(TW - 1, Math.ceil((it.x + reach - x0) / fc)), tj0 = Math.max(0, Math.floor((it.z - reach - z0) / fc)), tj1 = Math.min(TH - 1, Math.ceil((it.z + reach - z0) / fc));
                for (let j = tj0; j <= tj1; j++) for (let i = ti0; i <= ti1; i++) {
                    const dx = x0 + i * fc - it.x, dz = z0 + j * fc - it.z, rad = Math.hypot(dx, dz), ab = ((Math.atan2(dz, dx) / 6.2832 + 1) * NB) % NB, b0 = ab | 0, fr = ab - b0, ro = prof[b0] * (1 - fr) + prof[(b0 + 1) % NB] * fr, dist = rad - ro;
                    const prox = dist <= 0 ? 1 : Math.exp(-dist / 0.2), al = dx * fx + dz * fz, ac = Math.abs(-dx * fz + dz * fx);
                    let G = 0; if (dist > -0.02 && fs > 0.05) {
                        const pil = al < 0 ? Math.exp(-Math.max(0, dist) / (0.1 + 0.25 * fs)) * Math.min(1, -al / (rl + 0.01)) * fs : 0;
                        const ww = rl * 0.75 + Math.max(0, al) * 0.2, wake = al > 0 ? Math.exp(-(ac / ww) * (ac / ww)) * Math.exp(-al / (rl * (1.5 + 3 * fs) + 0.3)) * sstep(0, rl * 0.6, al) * (0.3 + 0.7 * fs) : 0;
                        G = Math.min(1, pil * 0.9 + wake);
                    }
                    const o = (j * TW + i) * 4; D[o] = Math.max(D[o], prox * 255 | 0); D[o + 1] = Math.max(D[o + 1], G * 255 | 0);
                }
            }
        }
        const old = FOAMU.uFoamT.value; const t = new THREE.DataTexture(D, TW, TH, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true;
        FOAMU.uFoamT.value = t; FOAMU.uFoamB.value.set(x0, z0, 1 / ((TW - 1) * fc || 1), 1 / ((TH - 1) * fc || 1)); old.dispose();
    }
    function buildWater() {
        waterT = performance.now(); REFUGE.ver++;
        if (rvMesh) { scene.remove(rvMesh); rvMesh.geometry.dispose(); rvMesh = null; }
        if (shMesh) { scene.remove(shMesh); shMesh.geometry.dispose(); shMesh = null; } SHS = null;
        if (!TP.ready) return;
        ensureWL();
        if (!wlBox) { fishSync(); return; }
        waveTex();
        const seg = SEG(), vn = seg + 1, size = SIZE(), cell = size / seg, Hp = HA();
        rvSize = size;
        const i0 = Math.max(0, wlBox[0] - 1), j0 = Math.max(0, wlBox[1] - 1), i1 = Math.min(seg, wlBox[2] + 1), j1 = Math.min(seg, wlBox[3] + 1), bw = i1 - i0 + 1, bh = j1 - j0 + 1, N = bw * bh;
        const LV = new Float32Array(N).fill(NaN), FX = new Float32Array(N), FZ = new Float32Array(N), org = new Uint8Array(N), vi = new Int32Array(N).fill(-1);
        for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { const o = (j + j0) * vn + i + i0, v = WL[o]; if (v === v) { const k = j * bw + i; LV[k] = v; FX[k] = WFX[o]; FZ[k] = WFZ[o]; org[k] = 1; } }
        for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
            const k = j * bw + i; if (org[k]) continue; let s = 0, n = 0, fx = 0, fz = 0;
            for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= bw || jj >= bh) continue; const q = jj * bw + ii; if (org[q]) { s += LV[q]; fx += FX[q]; fz += FZ[q]; n++; } }
            if (n) { LV[k] = s / n; FX[k] = fx / n; FZ[k] = fz / n; }
        }
        {
            const T = new Float32Array(N), TX = new Float32Array(N), TZ = new Float32Array(N);
            for (let it = 0; it < 6; it++) {
                for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
                    const k = j * bw + i; if (LV[k] !== LV[k]) { T[k] = NaN; continue; } let s = 0, n = 0, fx = 0, fz = 0;
                    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= bw || jj >= bh) continue; const q = jj * bw + ii; if (LV[q] === LV[q]) { s += LV[q]; fx += FX[q]; fz += FZ[q]; n++; } }
                    T[k] = s / n; TX[k] = fx / n; TZ[k] = fz / n;
                }
                LV.set(T); FX.set(TX); FZ.set(TZ);
            }
        }
        const FMa = new Float32Array(N), [, kCliff] = ROCK_KS();
        for (const k of ROCK_KS()) if (k >= 0) for (const it of FL[k]) {
            const gi = (it.x / size + 0.5) * seg - i0, gj = (it.z / size + 0.5) * seg - j0, rr = (k === kCliff ? 0.9 : 0.55) * it.s, rc = rr / cell, ext = rc * 5;
            if (gi < -ext || gj < -ext || gi > bw + ext || gj > bh + ext) continue;
            const ci = Math.min(bw - 1, Math.max(0, Math.round(gi))), cj = Math.min(bh - 1, Math.max(0, Math.round(gj))), ck = cj * bw + ci; if (LV[ck] !== LV[ck]) continue;
            if (heightAt(it.x, it.z) + 0.45 * it.s * (k === kCliff ? 2 : 1) < LV[ck] - 0.35) continue; // terendam penuh: tanpa air putih
            let fx = FX[ck], fz = FZ[ck]; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
            for (let j = Math.max(0, Math.floor(gj - ext)); j <= Math.min(bh - 1, Math.ceil(gj + ext)); j++) for (let i = Math.max(0, Math.floor(gi - ext)); i <= Math.min(bw - 1, Math.ceil(gi + ext)); i++) {
                const ddx = (i - gi) * cell, ddz = (j - gj) * cell, d = Math.hypot(ddx, ddz), al = ddx * fx + ddz * fz, ac = Math.abs(-ddx * fz + ddz * fx);
                const ring = sstep(rr * 1.9, rr * 0.9, d), wake = al > 0 ? sstep(rr * 1.2, rr * 0.25, ac) * sstep(rr * 5, rr * 0.7, al) * 0.8 : 0, k2 = j * bw + i;
                FMa[k2] = Math.max(FMa[k2], ring, wake);
            }
        }
        for (let it = 0; it < 2; it++) { const T2 = FMa.slice(); for (let j = 1; j < bh - 1; j++) for (let i = 1; i < bw - 1; i++) { const k = j * bw + i; FMa[k] = (T2[k] * 4 + T2[k - 1] + T2[k + 1] + T2[k - bw] + T2[k + bw]) / 8; } }
        buildFoamTex(i0, j0, bw, bh, LV, FX, FZ);
        buildShore(i0, j0, bw, bh, LV, FX, FZ, org);
        const pos = [], aR = [], aF = [], aKw = [], ix = []; let nv = 0;
        const vert = k => {
            if (vi[k] >= 0) return vi[k]; const i = k % bw, j = (k - i) / bw, gi = i + i0, gj = j + j0, y = LV[k] - 0.02;
            const L = i > 0 && LV[k - 1] === LV[k - 1] ? LV[k - 1] : LV[k], R = i < bw - 1 && LV[k + 1] === LV[k + 1] ? LV[k + 1] : LV[k], Dn = j > 0 && LV[k - bw] === LV[k - bw] ? LV[k - bw] : LV[k], U = j < bh - 1 && LV[k + bw] === LV[k + bw] ? LV[k + bw] : LV[k];
            pos.push((gi / seg - 0.5) * size, y, (gj / seg - 0.5) * size); aR.push(y - Hp[(gj * vn + gi) * 3 + 1], Math.hypot(R - L, U - Dn) / (2 * cell), FMa[k]); aF.push(FX[k], FZ[k]); aKw.push(SHK ? SHK[gj * vn + gi] || 0 : 0); return vi[k] = nv++;
        };
        for (let j = 0; j < bh - 1; j++) for (let i = 0; i < bw - 1; i++) {
            const a = j * bw + i, b = a + 1, c = a + bw, d = c + 1;
            if (LV[a] !== LV[a] || LV[b] !== LV[b] || LV[c] !== LV[c] || LV[d] !== LV[d] || !(org[a] | org[b] | org[c] | org[d])) continue;
            const A = vert(a), B = vert(b), C = vert(c), Dd = vert(d); ix.push(A, C, B, B, C, Dd);
        }
        setTimeout(fishSync, 0);
        if (!ix.length) return;
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aR', new THREE.Float32BufferAttribute(aR, 3)); g.setAttribute('aF', new THREE.Float32BufferAttribute(aF, 2)); g.setAttribute('aK', new THREE.Float32BufferAttribute(aKw, 1));
        g.setIndex(ix); g.computeVertexNormals(); g.computeBoundingSphere();
        rvMesh = new THREE.Mesh(g, waterMat); rvMesh.name = 'TerraRiverWater'; rvMesh.raycast = noRay;
        rvMesh.layers.set(1); rvMesh.receiveShadow = true; rvMesh.frustumCulled = false; rvMesh.renderOrder = 10; scene.add(rvMesh);
        lightSyncN = 0;
    }

    /* ---------- ikan: instanced, berenang dengan gelombang badan; tiap jenis punya mesh & perilaku sendiri
     * (bergerombol, menahan posisi melawan arus, mencari makan di dasar, diam di dasar) ---------- */
    const FISH_MAX = 90;          // batas ikan satu pemain (ponsel 40)
    const FISH_MAX_MP = 360;      // batas total saat populasi dilipatgandakan untuk banyak pemain (ponsel 160); juga kapasitas mesh per jenis
    const FISH_SP = [
        { n: 'Wader', dep: 0.085, wid: 0.42, blunt: 0.75, back: [0.26, 0.32, 0.28], flank: [0.8, 0.82, 0.8], belly: [0.92, 0.92, 0.88], stripe: [0.12, 0.13, 0.12], tail: 'fork', dors: 'short', size: [0.1, 0.17], depth: [0.06, 0.22], spd: [0.35, 1.6], turn: 4.5, school: 1, min: 0.2 },
        { n: 'Trout', dep: 0.11, wid: 0.52, blunt: 0.7, back: [0.16, 0.2, 0.13], flank: [0.62, 0.64, 0.55], belly: [0.86, 0.86, 0.8], spots: 0.14, band: [0.75, 0.48, 0.45], tail: 'fork', dors: 'short', size: [0.28, 0.55], depth: [0.3, 0.55], spd: [0.2, 1.5], turn: 3, rheo: 1, min: 0.35 },
        { n: 'Nila', dep: 0.17, wid: 0.42, blunt: 0.55, back: [0.17, 0.2, 0.19], flank: [0.42, 0.46, 0.44], belly: [0.74, 0.74, 0.7], bars: 1, tail: 'round', dors: 'long', size: [0.22, 0.4], depth: [0.35, 0.65], spd: [0.1, 1.1], turn: 2.4, graze: 1, min: 0.35 },
        { n: 'Mas', dep: 0.15, wid: 0.55, blunt: 0.6, back: [0.5, 0.3, 0.07], flank: [0.86, 0.56, 0.16], belly: [0.96, 0.86, 0.6], scales: 1, tail: 'fork', dors: 'long', barb: 2, size: [0.35, 0.7], depth: [0.4, 0.7], spd: [0.1, 0.9], turn: 1.8, graze: 1, min: 0.45 },
        { n: 'Koi', dep: 0.145, wid: 0.55, blunt: 0.6, back: [0.95, 0.95, 0.92], flank: [0.95, 0.95, 0.92], belly: [0.97, 0.96, 0.94], koi: 1, tail: 'fork', dors: 'long', barb: 2, size: [0.35, 0.7], depth: [0.3, 0.6], spd: [0.1, 0.8], turn: 1.6, graze: 1, min: 0.45 },
        { n: 'Lele', dep: 0.075, wid: 0.8, blunt: 0.45, back: [0.09, 0.09, 0.08], flank: [0.2, 0.19, 0.16], belly: [0.55, 0.52, 0.44], tail: 'round', dors: 'lele', barb: 4, size: [0.4, 0.75], depth: [0.92, 0.97], spd: [0.05, 0.8], turn: 1.6, bottom: 1, cat: 1, min: 0.5 },
        // jenis tambahan (ikan air tawar Nusantara): tiap jenis punya bentuk badan, warna, dan kebiasaan sendiri
        { n: 'Mujair', dep: 0.16, wid: 0.42, blunt: 0.55, back: [0.08, 0.09, 0.08], flank: [0.26, 0.28, 0.26], belly: [0.52, 0.52, 0.47], bars: 1, tail: 'round', dors: 'long', size: [0.15, 0.3], depth: [0.3, 0.6], spd: [0.1, 1.1], turn: 2.5, graze: 1, min: 0.3 },
        { n: 'Gurame', dep: 0.21, wid: 0.36, blunt: 0.48, back: [0.3, 0.29, 0.2], flank: [0.62, 0.6, 0.48], belly: [0.88, 0.84, 0.72], bars: 1, tail: 'round', dors: 'long', size: [0.35, 0.65], depth: [0.25, 0.55], spd: [0.08, 0.8], turn: 1.5, graze: 1, min: 0.5 },
        { n: 'Patin', dep: 0.1, wid: 0.55, blunt: 0.55, back: [0.18, 0.2, 0.24], flank: [0.6, 0.63, 0.67], belly: [0.92, 0.92, 0.92], tail: 'fork', dors: 'short', barb: 2, cat: 1, size: [0.45, 0.9], depth: [0.55, 0.85], spd: [0.15, 1.2], turn: 2, school: 1, min: 0.6 },
        { n: 'Baung', dep: 0.085, wid: 0.65, blunt: 0.5, back: [0.24, 0.19, 0.13], flank: [0.46, 0.38, 0.27], belly: [0.8, 0.75, 0.62], tail: 'fork', dors: 'short', barb: 4, cat: 1, size: [0.3, 0.6], depth: [0.85, 0.96], spd: [0.05, 0.9], turn: 1.8, bottom: 1, min: 0.5 },
        { n: 'Gabus', dep: 0.07, wid: 0.85, blunt: 0.4, back: [0.1, 0.11, 0.08], flank: [0.3, 0.29, 0.22], belly: [0.72, 0.7, 0.6], spots: 0.2, tail: 'round', dors: 'long', size: [0.3, 0.6], depth: [0.4, 0.8], spd: [0.05, 1.4], turn: 2.2, min: 0.4 },
        { n: 'Toman', dep: 0.075, wid: 0.85, blunt: 0.4, back: [0.08, 0.09, 0.07], flank: [0.24, 0.22, 0.16], belly: [0.78, 0.74, 0.62], band: [0.72, 0.36, 0.14], spots: 0.2, tail: 'round', dors: 'long', size: [0.6, 1.1], depth: [0.35, 0.7], spd: [0.05, 1.6], turn: 2, min: 0.7 },
        { n: 'Arwana', dep: 0.105, wid: 0.32, blunt: 0.62, back: [0.5, 0.36, 0.08], flank: [0.96, 0.72, 0.2], belly: [0.99, 0.88, 0.55], tail: 'round', dors: 'short', barb: 2, size: [0.55, 0.9], depth: [0.05, 0.2], spd: [0.15, 1.2], turn: 2.2, min: 0.6 },
        { n: 'Dewa', dep: 0.14, wid: 0.5, blunt: 0.62, back: [0.16, 0.22, 0.2], flank: [0.66, 0.64, 0.54], belly: [0.92, 0.9, 0.8], band: [0.55, 0.42, 0.24], tail: 'fork', dors: 'short', barb: 4, size: [0.6, 1.1], depth: [0.35, 0.65], spd: [0.2, 1.5], turn: 2, rheo: 1, min: 0.7 }
    ];
    // Kelangkaan & bobot kemunculan. Pengaturan per map (centang, populasi, ukuran) ada di S.fishCfg (panel Pahat > Ikan).
    const FISH_RARITY = { Wader: 'Umum', Nila: 'Umum', Mujair: 'Umum', Mas: 'Sedang', Lele: 'Sedang', Baung: 'Sedang', Trout: 'Jarang', Gurame: 'Jarang', Patin: 'Jarang', Gabus: 'Jarang', Koi: 'Langka', Toman: 'Epik', Arwana: 'Legendaris', Dewa: 'Legendaris' };
    const FISH_LABEL = { Wader: 'Wader', Trout: 'Trout', Nila: 'Nila', Mas: 'Mas', Koi: 'Koi', Lele: 'Lele', Mujair: 'Mujair', Gurame: 'Gurame', Patin: 'Patin', Baung: 'Baung', Gabus: 'Gabus', Toman: 'Toman', Arwana: 'Arwana Emas', Dewa: 'Ikan Dewa' };
    const FISH_DEF_POP = { Umum: 8, Sedang: 5, Jarang: 3, Langka: 2, Epik: 1, Legendaris: 1 };
    function fishCfgOf(n) {
        if (!S.fishCfg) S.fishCfg = {};
        let c = S.fishCfg[n];
        if (!c) c = S.fishCfg[n] = { on: true, n: FISH_DEF_POP[FISH_RARITY[n]] || 3, size: 1 };
        return c;
    }
    function makeFishGeo(P) { // badan halus (40 cincin x 18 sisi), sirip bergaris jari-jari, sisik/mata/gurat sisi per piksel di shader
        const L = 1, segs = 40, rad = 18, pos = [], col = [], ix = [], aT = [], aX = [], lele = !!P.cat, sc = lele ? 0 : P.n === 'Wader' ? 0.6 : 1;
        const prof = t => { const a = Math.pow(Math.sin(Math.PI * Math.pow(Math.min(1, t * 1.06), P.blunt)), 0.85); return P.dep * a * (1 - 0.62 * sstep(0.62, 1, t)) + 0.006; };
        for (let i = 0; i <= segs; i++) {
            const t = i / segs, z = (0.5 - t) * L, r = prof(t), hw = P.wid * (lele ? 1 + (1 - sstep(0, 0.4, t)) * 0.5 : 1) * (1 - 0.25 * sstep(0.75, 1, t));
            for (let j = 0; j <= rad; j++) {
                const a = j / rad * 6.2832, cy = Math.cos(a), cx = Math.sin(a);
                const belly = cy < 0 ? 1 + 0.12 * Math.sin(Math.PI * Math.min(1, t * 1.6)) : 1, y = cy * r * (1 + 0.08 * cy) * belly * (lele && cy > 0 ? 1 - (1 - t) * 0.25 : 1), x = cx * r * hw * (1 + 0.06 * Math.abs(cx) * (1 - Math.abs(cy)));
                pos.push(x, y, z); aT.push(t); aX.push(j / rad, sc, 0);
                const up = cy * 0.5 + 0.5; let c = mixc(mixc(P.belly, P.flank, sstep(0.12, 0.45, up)), P.back, sstep(0.55, 0.88, up));
                if (P.band && Math.abs(cy) < 0.2 && t > 0.15 && t < 0.85) c = mixc(c, P.band, 0.35 * (1 - Math.abs(cy) / 0.2));
                if (P.stripe && Math.abs(cy) < 0.1 && t > 0.2 && t < 0.92) c = mixc(c, P.stripe, 0.55);
                if (P.spots && up > 0.45 && t > 0.1 && noise2(t * 38 + P.seed, a * 3.1, 71) > 0.55) c = mixc(c, [0.07, 0.08, 0.06], 0.75);
                if (P.bars && up > 0.3 && Math.sin(t * 38) > 0.5 && t > 0.2 && t < 0.85) c = mixc(c, [0.08, 0.1, 0.09], 0.4);
                if (P.koi) { const pt = Math.sin(t * 11 + cx * 2.3 + P.seed) + Math.sin(t * 5 - cy * 3 + P.seed * 2); if (pt > 0.5) c = [0.9, 0.32, 0.05]; else if (pt < -1.3 && up > 0.5) c = [0.06, 0.06, 0.06]; }
                col.push(...lin(c));
            }
        }
        for (let i = 0; i < segs; i++) for (let j = 0; j < rad; j++) { const a = i * (rad + 1) + j, b = a + rad + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
        // Sirip: tiap sirip berupa grid halus (u = sepanjang pangkal / antar jari-jari, v = pangkal -> tepi) dengan
        // garis luar melengkung. aX = (-1 - jenis, u, v): jenis 0 = sirip tengah (ekor, punggung, dubur), 1 = sirip dada,
        // 2 = sirip perut, 3 = sungut. Shader memakai u/v untuk jari-jari, tepi bergerigi, dan gerak lentur/kayuh.
        const finGrid = (nu, nv, at, c0, c1, type) => {
            const o = pos.length / 3;
            for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
                const u = i / nu, v = j / nv, q = at(u, v);
                pos.push(q[0], q[1], q[2]); aT.push(q[3]); aX.push(-1 - type, u, v); col.push(...lin(mixc(c0, c1, v * v)));
            }
            for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = o + i * (nv + 1) + j, b = a + nv + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
        };
        const zt = -0.5 * L + 0.02, fc = P.koi ? [0.95, 0.55, 0.25] : mixc(P.back, P.flank, 0.35), d = P.dep / 0.11, top = P.dep * 0.86;
        const fin0 = mixc(fc, P.back, 0.25), fin1 = mixc(fc, [0.82, 0.84, 0.8], P.koi ? 0.15 : 0.28), finB = mixc(P.belly, fc, 0.5);
        const lerp3 = (A, B, v) => [A[0] + (B[0] - A[0]) * v, A[1] + (B[1] - A[1]) * v, A[2] + (B[2] - A[2]) * v];
        // --- ekor: pangkal tegak di batang ekor, cuping atas & bawah memanjang (bercabang) atau membulat
        {
            const hb = Math.max(0.012, prof(0.965) * 0.9), zb = zt + 0.035, fork = P.tail === 'fork', span = (fork ? 0.15 : 0.115) * d * (lele ? 0.85 : 1);
            const len = u => { const e = Math.abs(2 * u - 1); return fork ? 0.075 + 0.115 * Math.pow(e, 1.25) - 0.012 * Math.pow(e, 8) : 0.15 * (1 - 0.42 * e * e) * (lele ? 0.9 : 1); };
            finGrid(14, 5, (u, v) => {
                const by = (0.5 - u) * 2 * hb, ty = (0.5 - u) * 2 * span * (fork ? 1 : 1 - 0.1 * Math.abs(2 * u - 1)), tz = zt - len(u);
                const y = by + (ty - by) * Math.pow(v, 0.85), z = zb + (tz - zb) * v + Math.sin(Math.PI * v) * 0.006;
                return [0, y, z, 0.5 - z];
            }, fin0, fin1, 0);
        }
        // --- sirip punggung: layar yang condong ke belakang (pendek runcing / panjang / rendah memanjang pada lele)
        {
            const dz0 = P.dors === 'long' ? 0.2 : P.dors === 'lele' ? 0.1 : 0.08, dz1 = P.dors === 'long' ? -0.26 : P.dors === 'lele' ? -0.05 : -0.14, dh = (P.dors === 'lele' ? 0.045 : 0.095) * d;
            const h = u => P.dors === 'long' ? dh * (u < 0.12 ? Math.sin(u / 0.12 * Math.PI / 2) : 1 - (u - 0.12) * 0.45) * (1 - Math.pow(u, 6) * 0.6)
                : dh * Math.sin(Math.PI * Math.pow(u, 0.5)) * (1 - u * 0.25);
            finGrid(14, 4, (u, v) => {
                const z0 = dz0 + (dz1 - dz0) * u, yb = prof(0.5 - z0) * 0.83, hh = h(u) + 0.004, z = z0 - hh * 0.5 * v * v, y = yb + hh * v;
                return [0, y, z, 0.5 - z];
            }, fin0, fin1, 0);
        }
        // --- sirip dubur di bawah, dekat ekor
        finGrid(9, 3, (u, v) => {
            const z0 = -0.12 - 0.14 * u, yb = -prof(0.5 - z0) * 0.8, hh = (0.058 * d * Math.sin(Math.PI * Math.pow(u, 0.55)) + 0.003) * (lele ? 1.3 : 1), z = z0 - hh * 0.45 * v * v;
            return [0, yb - hh * v, z, 0.5 - z];
        }, finB, fin1, 0);
        for (const sd of [-1, 1]) {
            // --- sirip dada: dayung membulat di belakang tutup insang, menyudut keluar & ke bawah, jari-jari menyebar
            const tp = 0.23, zp = 0.5 - tp, bx = prof(tp) * P.wid * 0.8, byp = -prof(tp) * 0.32, Lp = (lele ? 0.1 : 0.14) * (0.8 + 0.2 * d);
            finGrid(8, 4, (u, v) => {
                const B = [sd * bx, byp - u * 0.018, zp - u * 0.022];
                const a = (u - 0.5) * 1.0, dx = sd * (0.42 + 0.08 * Math.cos(a)), dy = -0.28 - Math.sin(a) * 0.55, dz = -1;
                const ln = Lp * (0.62 + 0.38 * Math.sin(Math.PI * (0.15 + 0.7 * u))) / Math.hypot(dx, dy, dz);
                const T = [B[0] + dx * ln, B[1] + dy * ln, B[2] + dz * ln], q = lerp3(B, T, v);
                q[0] += sd * Math.sin(Math.PI * v) * 0.006; return [q[0], q[1], q[2], 0.5 - q[2]];
            }, mixc(finB, fc, 0.3), fin1, 1);
            // --- sirip perut: kecil di bawah perut
            const tv = 0.55, zv = 0.5 - tv, Lv = 0.075 * (0.8 + 0.2 * d);
            finGrid(5, 3, (u, v) => {
                const B = [sd * prof(tv) * P.wid * 0.35, -prof(tv) * 0.86, zv - u * 0.03];
                const a = (u - 0.5) * 0.6, dx = sd * 0.3, dy = -0.55 - a * 0.4, dz = -1, ln = Lv * (0.7 + 0.3 * Math.sin(Math.PI * u)) / Math.hypot(dx, dy, dz);
                const q = lerp3(B, [B[0] + dx * ln, B[1] + dy * ln, B[2] + dz * ln], v); return [q[0], q[1], q[2], 0.5 - q[2]];
            }, finB, fin1, 2);
        }
        // --- sungut (lele, patin, baung, mas): pita tipis meruncing dari sudut mulut
        if (P.barb) for (let bI = 0; bI < P.barb; bI++) {
            const sd = bI & 1 ? 1 : -1, lo = bI > 1 ? -0.03 : 0, len = lele ? 0.22 : 0.07;
            finGrid(1, 6, (u, v) => {
                const w = 0.006 * (1 - v * 0.85) * (u - 0.5) * 2, droop = v * v * len * 0.35;
                return [sd * (0.03 + v * len * 0.55), lo - 0.012 - droop + w, 0.47 - v * len * 0.75, 0.02 + v * 0.08];
            }, [0.12, 0.1, 0.08], [0.2, 0.17, 0.13], 3);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1)); g.setAttribute('aX', new THREE.Float32BufferAttribute(aX, 3));
        g.setIndex(ix); g.computeVertexNormals(); return g;
    }
    // buram: terlihat menembus volume air. three r128 belum punya iridescence fisik, jadi kilau pelangi tipis film
    // (iridescence 0.3, IOR 1.3, tebal 180-480 nm di Terra Paint) didekati dengan pergeseran warna spekular yang bergantung sudut pandang.
    const fishMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.05, side: THREE.DoubleSide, clearcoat: 0.15, clearcoatRoughness: 0.3 });
    fishMat.envMapIntensity = 0.6;
    fishMat.customProgramCacheKey = () => 'terraFish_v3';
    fishMat.onBeforeCompile = sh => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aT; attribute vec4 aPh; attribute vec3 aX; varying float vFT; varying vec3 vFX;')
            .replace('#include <begin_vertex>', `vec3 transformed = vec3(position); vFT = aT; vFX = aX;
  { float t = aT, amp = (.015 + .11*t*t)*(.6 + aPh.y), w = sin(aPh.x - t*5.2); transformed.x += w*amp;
    float tb = t - .45; transformed.x -= aPh.w*tb*tb; // lengkung badan saat berbelok: kepala & ekor ke dalam belokan
    if(aX.x < -.5){ float ty = floor(-aX.x + .5), u = aX.y, v = aX.z, sw = .5 + aPh.y;
      if(ty < 1.5){ // sirip tengah: selaput melentur menyusul gelombang badan, tepi bergetar halus
        transformed.x += sin(aPh.x - t*5.2 - v*1.5 - u*.8)*(.01 + .045*t)*v*sw + sin(aPh.x*1.7 - u*7.)*.004*v;
      } else if(ty < 2.5){ // sirip dada: mengayuh pelan saat diam, terlipat rapat ke badan saat melaju
        float sd = sign(position.x), fold = clamp(aPh.y*.9, 0., .85), k = v*(.55 + .45*u), w = sin(aPh.x*.5 + u*.9);
        transformed.x += sd*(w*.028*(1. - fold) - fold*.045)*k;
        transformed.y += cos(aPh.x*.5 + u*.9)*.016*k*(1. - fold);
        transformed.z -= fold*.02*k;
      } else if(ty < 3.5){ // sirip perut: kibasan kecil
        transformed.x += sign(position.x)*sin(aPh.x*.5 + 1.3)*.008*v;
      } else { // sungut melambai
        transformed.x += sin(aPh.x*.8 + v*2.)*.012*v*v; transformed.y += sin(aPh.x*.6 + v*1.5)*.006*v;
      }
    } }`)
            .replace('#include <beginnormal_vertex>', `vec3 objectNormal = vec3(normal); { float t = aT, amp = (.015 + .11*t*t)*(.6 + aPh.y); objectNormal.x -= cos(aPh.x - t*5.2)*amp*5.2*.8 + 2.*aPh.w*(t - .45)*.8; }`);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFT; varying vec3 vFX; float fRgh = .38, fScl = 0.;')
            .replace('#include <color_fragment>', `#include <color_fragment>
 if(vFX.x < -.5){ // sirip: jari-jari tipis lebih gelap, selaput makin pucat ke tepi, tepi bergerigi di antara jari-jari
  float ty = floor(-vFX.x + .5), u = vFX.y, v = vFX.z;
  if(ty < 3.5){
   float rc = ty < 1.5 ? 17. : ty < 2.5 ? 10. : 6.;
   float ry = abs(fract(u*rc + .5) - .5)*2.; // 0 = di jari-jari, 1 = tengah selaput
   if(v > 1. - .13*pow(ry, 1.6)) discard;
   float ray = smoothstep(.32, .05, ry)*smoothstep(1., .55, v);
   diffuseColor.rgb *= mix(1., .62, ray);
   diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*1.18 + .03, smoothstep(.35, 1., v)*(1. - ray)*.7);
   diffuseColor.rgb *= mix(.82, 1., smoothstep(0., .25, v)); // pangkal sedikit gelap (bayangan badan)
   fRgh = .42;
  } else fRgh = .5;
 } else {
  float t = vFT, ang = vFX.x*6.2832, cy = cos(ang);
  // sisik bertumpuk (baris berselang), memudar di kepala & perut
  vec2 s = vec2(t*62., vFX.x*34.); s.y += step(1., mod(floor(s.x), 2.))*.5; vec2 f = fract(s) - vec2(.25, .5); float e = length(f*vec2(1.2, 1.));
  float sm = vFX.y * smoothstep(.16, .26, t) * smoothstep(.97, .85, t) * smoothstep(-.85, -.4, cy); fScl = sm;
  diffuseColor.rgb *= 1. - sm*(smoothstep(.32, .5, e)*.22 - smoothstep(.3, 0., e)*.1);
  // lengkung tutup insang & gurat sisi
  float gill = smoothstep(.012, 0., abs(t - .2 - .035*cy*cy)) * smoothstep(-.95, -.3, cy); diffuseColor.rgb *= 1. - gill*.45;
  float lat = smoothstep(.04, 0., abs(cy - .08)) * smoothstep(.2, .3, t) * smoothstep(.95, .8, t); diffuseColor.rgb *= 1. - lat*.3*vFX.y;
  // mata: pupil gelap, cincin iris keemasan
  // satu mata di tiap sisi kepala (kiri & kanan), sedikit di atas garis tengah; su = jarak keliling dari punggung (0..0.5)
  float su = abs(fract(vFX.x + .5) - .5); vec2 ed = vec2((t - .085)*1.05, (su - .2)*.62); float er = length(ed);
  if(er < .034){ vec3 ec = mix(vec3(.62, .5, .2), vec3(.85, .72, .35), smoothstep(.026, .018, er)); // iris keemasan
   ec = mix(ec, vec3(.005), smoothstep(.015, .011, er)); // pupil bulat
   ec = mix(ec, vec3(.12, .1, .07), smoothstep(.028, .034, er)); // tepi gelap kelopak
   ec += vec3(.9) * smoothstep(.006, .0, length(ed - vec2(-.006, -.006))); // kilau kornea
   diffuseColor.rgb = ec; fRgh = .04; }
  // garis mulut
  diffuseColor.rgb *= 1. - smoothstep(.01, 0., abs(cy + .15))*smoothstep(.04, .0, t)*.6;
 }`)
            .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = fRgh + fScl*.08;')
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
 if(fScl > .01){ vec2 s2 = vec2(vFT*62., vFX.x*34.); s2.y += step(1., mod(floor(s2.x), 2.))*.5; vec2 f2 = fract(s2) - vec2(.25, .5);
  normal = normalize(normal + vec3(f2.y, f2.x, 0.)*.12*fScl); }`)
            .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
 { float cv = clamp(dot(normal, normalize(vViewPosition)), 0., 1.), film = mix(480., 180., cv) * 1.3 / 550.; // pendekatan tipis film: ketebalan efektif berubah dengan sudut pandang
   vec3 irid = .5 + .5*cos(6.2832*(film*2. + vec3(0., .33, .67)));
   reflectedLight.directSpecular = mix(reflectedLight.directSpecular, reflectedLight.directSpecular*irid*1.8, .3);
   reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, reflectedLight.indirectSpecular*irid*1.8, .3); }`);
    };
    const fishGroup = new THREE.Group(); fishGroup.name = 'TerraFish'; scene.add(fishGroup);
    const fishMeshes = FISH_SP.map((P, k) => {
        P.seed = k * 1.7; const g = makeFishGeo(P), ph = new THREE.InstancedBufferAttribute(new Float32Array(FISH_MAX_MP * 4), 4); ph.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aPh', ph);
        const m = new THREE.InstancedMesh(g, fishMat, FISH_MAX_MP); m.count = 0; m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.userData.ph = ph;
        m.name = 'TerraFish_' + P.n; m.raycast = noRay; fishGroup.add(m); return m;
    });
    const FISH = [];
    const wAt = (x, z) => { const seg = SEG(), size = SIZE(), i = Math.round((x / size + 0.5) * seg), j = Math.round((z / size + 0.5) * seg); if (i < 1 || j < 1 || i >= seg || j >= seg) return -1; const o = j * VNW + i, w = WL[o]; return w === w ? w - HA()[o * 3 + 1] : -1; };
    // Tambah / kurangi ikan sesuai banyaknya air; jenis dipilih dari habitat di titik muncul
    // target ekor per jenis untuk kelipatan pemain sekarang (fishMul)
    function fishWant() {
        const Hp = HA();
        const deep = []; for (let j = wlBox[1]; j <= wlBox[3]; j += 2) for (let i = wlBox[0]; i <= wlBox[2]; i += 2) { const o = j * VNW + i, w = WL[o]; if (w === w && w - Hp[o * 3 + 1] > 0.3) deep.push(o); }
        // target per jenis = populasi (ekor) di pengaturan map; total dibatasi daya tampung air (luas air x "Daya
        // tampung") dan batas perangkat. Bila melebihi, semua jenis dikurangi sebanding (minimal 1 ekor per jenis aktif).
        // multiplayer: populasi & daya tampung dikali jumlah pemain (4 pemain = 4x ikan), dibatasi FISH_MAX_MP
        const cap = Math.min(MOBILE ? Math.min(40 * fishMul, 160) : Math.min(FISH_MAX * fishMul, FISH_MAX_MP), Math.max(4, Math.round(deep.length / 12 * S.fishD * fishMul)));
        let wantK = FISH_SP.map(P => { const c = fishCfgOf(P.n); return c.on ? c.n * fishMul : 0; });
        const tot = wantK.reduce((a, b) => a + b, 0);
        if (tot > cap) { const k = cap / tot; wantK = wantK.map(v => v > 0 ? Math.max(1, Math.floor(v * k)) : 0); }
        return { cap, wantK, deep };
    }
    // munculkan ikan baru sampai have[k] mencapai wantK[k]; jenis dipilih dari habitat di titik muncul
    function fishSpawn(wantK, have, deep) {
        const Hp = HA(), seg = SEG(), size = SIZE();
        let guard = 0;
        for (let k = 0; k < FISH_SP.length; k++) {
            const P = FISH_SP[k], sizeK = fishCfgOf(P.n).size;
            const cells = deep.filter(o => WL[o] - Hp[o * 3 + 1] >= P.min); if (!cells.length) continue;
            while (have[k] < wantK[k] && guard++ < 900) {
                let o = cells[Math.floor(Math.random() * cells.length)];
                for (let t = 0; t < 3; t++) { const o2 = cells[Math.floor(Math.random() * cells.length)]; const f2 = Math.hypot(WFX[o2], WFZ[o2]); if (P.rheo ? f2 > Math.hypot(WFX[o], WFZ[o]) : WL[o2] - Hp[o2 * 3 + 1] > WL[o] - Hp[o * 3 + 1]) o = o2; } // trout & ikan dewa suka arus, lainnya bagian dalam
                const x = ((o % VNW) / seg - 0.5) * size + (Math.random() - 0.5) * 0.4, z = (Math.floor(o / VNW) / seg - 0.5) * size + (Math.random() - 0.5) * 0.4;
                const n = P.school ? Math.min(wantK[k] - have[k], 3 + Math.floor(Math.random() * 4)) : 1, h0 = Math.random() * 6.283;
                for (let q = 0; q < n; q++) {
                    const fx = x + (Math.random() - 0.5) * (P.school ? 0.8 : 1.5), fz = z + (Math.random() - 0.5) * (P.school ? 0.8 : 1.5); if (wAt(fx, fz) < P.min * 0.7) continue;
                    const s0 = P.size[0] + Math.pow(Math.random(), 1.5) * (P.size[1] - P.size[0]);
                    FISH.push({
                        id: fishSeq++, k, x: fx, z: fz, y: NaN, vy: 0, h: h0 + (Math.random() - 0.5) * (P.school ? 0.4 : 3), sp: P.spd[0], tsp: P.spd[0], turn: 0, ph: Math.random() * 6.283, s0, s: s0 * sizeK,
                        dz: Math.random(), t: Math.random() * 3, st: 'cruise', wan: Math.random() * 6.283, pitch: 0, scare: 0
                    });
                    have[k]++;
                }
            }
        }
    }
    function fishSync() {
        ensureWL();
        if (!S.fishOn || !wlBox || !TP.ready) { FISH.length = 0; fishMeshes.forEach(m => { m.count = 0; }); return; }
        // multiplayer: ikan hanya dibuat oleh host; pemain lain menerima daftar ikan dari host (js/multiplayer)
        if (TP.fishNetRole === 'client') { if (TP._fishUI) TP._fishUI(); return; }
        const W = fishWant();
        if (!W) return;
        const { cap, deep } = W; let wantK = W.wantK;
        fishCap = cap;
        for (let i = FISH.length - 1; i >= 0; i--) if (wAt(FISH[i].x, FISH[i].z) < 0.18) FISH.splice(i, 1);
        const have = FISH_SP.map(() => 0); FISH.forEach(f => have[f.k]++);
        // kelebihan dibuang (mis. pemain keluar), ikan yang sedang dipatuk / dipinjam umpan pemain lain dibiarkan
        for (let i = FISH.length - 1; i >= 0; i--) { const f = FISH[i], k = f.k; if (have[k] > wantK[k] && !f.owner && !f.claimed && !f.own) { FISH.splice(i, 1); have[k]--; } }
        fishSpawn(wantK, have, deep);
        if (TP._fishUI) TP._fishUI();
    }
    let fishCap = 0, fishSeq = 1, fishMul = 1;
    // jumlah pemain di permainan online (dipanggil host): populasi ikan ikut berlipat, 1 = main sendiri
    // Selama satu permainan kelipatan hanya bisa naik: pemain putus / keluar sebentar tidak membuat kolam dihitung ulang
    // (fishSync mengisi ulang ikan yang sudah ditangkap, jadi populasi terasa "reset"). Pemain baru: hanya selisihnya
    // yang ditambahkan, ikan yang sudah ditangkap tetap hilang. reset = permainan selesai, kembali ke 1x.
    TP.setFishPlayers = (n, reset) => {
        const m = Math.max(1, Math.min(8, Math.round(+n) || 1));
        if (reset) { if (m === fishMul) return; fishMul = m; if (TP.ready) fishSync(); return; }
        if (m <= fishMul) return;
        const old = fishMul; fishMul = m;
        if (TP.ready && TP.fishNetRole !== 'client') fishGrow(old);
    };
    // tambah ikan sebanyak selisih target kelipatan lama -> baru (per jenis), tanpa mengisi ulang yang sudah tertangkap
    function fishGrow(oldMul) {
        ensureWL();
        if (!S.fishOn || !wlBox) return;
        const now = fishMul;
        fishMul = oldMul; const before = fishWant();
        fishMul = now; const after = fishWant();
        if (!before || !after) return;
        const add = after.wantK.map((v, k) => Math.max(0, v - before.wantK[k]));
        const have = FISH_SP.map(() => 0); FISH.forEach(f => have[f.k]++);
        fishSpawn(have.map((h, k) => h + add[k]), have, after.deep);
        fishCap = after.cap;
        if (TP._fishUI) TP._fishUI();
    }
    TP.fishPlayers = () => fishMul;
    // nomor unik ikan untuk sinkron multiplayer (ikan yang dikembalikan ke air tanpa nomor diberi nomor baru)
    TP.fishNewId = () => fishSeq++;
    TP.fishResync = () => fishSync();
    TP.fishSeqAtLeast = n => { if (n >= fishSeq) fishSeq = n + 1; };
    // ukuran per jenis diubah di panel: ikan yang sudah ada ikut membesar/mengecil
    function fishResize() { FISH.forEach(f => { const P = FISH_SP[f.k]; if (f.s0 == null) f.s0 = f.s; f.s = f.s0 * fishCfgOf(P.n).size; }); }
    const _fq = new THREE.Quaternion(), _fe = new THREE.Euler(0, 0, 0, 'YXZ'), _fcnt = new Int32Array(FISH_SP.length);
    // tinggi permukaan air terdekat (NaN = kering / di luar map), seperti wlAt di Terra Paint
    const wlAt = (x, z) => { const seg = SEG(), size = SIZE(), i = Math.round((x / size + 0.5) * seg), j = Math.round((z / size + 0.5) * seg); if (i < 0 || j < 0 || i > seg || j > seg || !WL.length) return NaN; return WL[j * VNW + i]; };
    const flowAt = (x, z) => { const seg = SEG(), size = SIZE(), i = Math.round((x / size + 0.5) * seg), j = Math.round((z / size + 0.5) * seg); if (i < 0 || j < 0 || i > seg || j > seg) return [0, 0]; const o = j * VNW + i; return WL[o] === WL[o] ? [WFX[o], WFZ[o]] : [0, 0]; };
    // Air terdalam yang cocok dalam jangkauan, dicari di cincin-cincin sekitar ikan
    function fishGoal(x, z, need, R) { let best = null, bd = need; for (let r = 1; r <= (R || 6); r += r < 6 ? 1 : 3) { for (let a = 0; a < 16; a++) { const px = x + Math.cos(a * 0.3927) * r, pz = z + Math.sin(a * 0.3927) * r, d = wAt(px, pz); if (d > bd) { bd = d; best = [px, pz]; } } if (best && r >= 2) break; } return best; }
    /* ---------- karakter di air: riak, busa kontak, cipratan, dan ancaman bagi ikan ---------- */
    const WAKE_N = 16;
    const TRAIL_N = 64, TRAIL_PER = 32, TRAILS = new Map(); // jejak lintasan tiap pemain (sendiri & online) di air (world-anchored) untuk wake berbentuk V
    const WAKE_U = { uWake: { value: Array.from({ length: WAKE_N }, () => new THREE.Vector4(0, 0, -99, 0)) }, uTrail: { value: Array.from({ length: TRAIL_N }, () => new THREE.Vector4(0, 0, -99, -1)) }, uWader: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uWaderV: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uSplash: { value: [new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0)] } };
    let wakeI = 0;
    const WADERS = new Map(), THREATS = [], NOISE = [];
    const wakeRing = (x, z, amp, delay) => WAKE_U.uWake.value[wakeI++ % WAKE_N].set(x, z, GU.uTime.value + (delay || 0), amp);
    let splI = 0; const splashFoam = (x, z, pw) => WAKE_U.uSplash.value[splI++ % 2].set(x, z, GU.uTime.value, pw);
    // tetesan & kabut cipratan: titik berukuran dunia, jatuh balistik dengan hambatan udara, hilang saat kembali ke permukaan
    const DROP_N = MOBILE ? 360 : 900, DP = new Float32Array(DROP_N * 3), DA = new Float32Array(DROP_N), DO = new Float32Array(DROP_N), DV = new Float32Array(DROP_N * 3), DL = new Float32Array(DROP_N), DL0 = new Float32Array(DROP_N), DK = new Float32Array(DROP_N), DW = new Float32Array(DROP_N), DS = new Float32Array(DROP_N);
    let dropI = 0, dropLive = 0; const JETS = [];
    const dropGeo = new THREE.BufferGeometry(); dropGeo.setAttribute('position', new THREE.BufferAttribute(DP, 3)); dropGeo.setAttribute('aS', new THREE.BufferAttribute(DA, 1)); dropGeo.setAttribute('aO', new THREE.BufferAttribute(DO, 1)); dropGeo.setAttribute('aV', new THREE.BufferAttribute(DV, 3));
    const dropMat = new THREE.ShaderMaterial({
        uniforms: { uPS: { value: 400 }, uRes: { value: new THREE.Vector2(800, 600) }, uSh: { value: 1 / 50 }, uCol: { value: new THREE.Color() } }, transparent: true, depthWrite: false, toneMapped: false,
        // tiap tetesan digambar sebagai garis gerak sepanjang kecepatannya di layar (seperti tertangkap mata/kamera), kabut sebagai bulatan lembut
        vertexShader: `attribute float aS; attribute float aO; attribute vec3 aV; uniform float uPS; uniform vec2 uRes; uniform float uSh; varying float vO; varying vec2 vD; varying float vL; varying float vW;
void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vec4 c1 = projectionMatrix*mv; vO = aO;
 float w = clamp(aS*uPS/max(.1,-mv.z), 1., 40.); float L = 0.;
 if(aO > 0.){ vec4 c2 = projectionMatrix*(modelViewMatrix*vec4(position - aV*uSh,1.)); vec2 dpx = (c2.xy/max(c2.w,1e-3) - c1.xy/c1.w)*uRes*.5; L = min(length(dpx), 64. - w); vD = L > .01 ? normalize(dpx) : vec2(1.,0.); vO *= mix(1., .55, L/(L + w*2.)); }
 else vD = vec2(1.,0.);
 if(w < 1.5) vO *= w/1.5; float sz = w + L; vL = L/sz; vW = w/sz; gl_PointSize = aS > 0. ? sz : 0.; gl_Position = c1; }`,
        fragmentShader: `uniform vec3 uCol; varying float vO; varying vec2 vD; varying float vL; varying float vW;
void main(){ vec2 p = gl_PointCoord - .5; p.y = -p.y; float o = abs(vO); if(o <= 0.) discard;
 if(vO < 0.){ float r = dot(p,p)*4.; if(r > 1.) discard; gl_FragColor = vec4(uCol, o*exp(-r*3.)*(1. - r)); return; }
 vec2 a = vD*vL*.5; float h = clamp(dot(p + a, vD)/max(vL, 1e-4), 0., 1.); float d = length(p + a - vD*vL*h);
 float al = 1. - smoothstep(vW*.18, vW*.5, d); if(al <= 0.) discard; al *= mix(.45, 1., h);
 gl_FragColor = vec4(uCol*(1. + .35*(1. - smoothstep(0., vW*.25, d))), o*al); }`
    });
    const drops = new THREE.Points(dropGeo, dropMat); drops.name = 'TerraWaterDrops'; drops.frustumCulled = false; drops.renderOrder = 5; drops.visible = false; drops.raycast = noRay; scene.add(drops); TP.drawAfterWater(drops);
    // satu tetesan: posisi, kecepatan, ukuran (m), hambatan, umur, opasitas
    function emit(x, y, z, vx, vy, vz, sz, drag, life, op, wl) {
        const i = dropI++ % DROP_N; DP[i * 3] = x; DP[i * 3 + 1] = y; DP[i * 3 + 2] = z; DV[i * 3] = vx; DV[i * 3 + 1] = vy; DV[i * 3 + 2] = vz;
        DS[i] = DA[i] = sz; DK[i] = drag; DL[i] = DL0[i] = life; DO[i] = op; DW[i] = wl; dropLive = DROP_N;
    }
    // percik kecil (langkah, haluan): kipas tetesan ke arah gerak dan ke samping
    function spray(x, y, z, n, pw, fx, fz) {
        fx = fx || 0; fz = fz || 0;
        for (let q = 0; q < n; q++) {
            const a = Math.random() * 6.283, rj = Math.random() * 0.12 * (0.6 + pw), hs = rnd(0.25, 1.35) * pw, f = rnd(2, 5);
            emit(x + Math.cos(a) * rj, y + 0.02, z + Math.sin(a) * rj, Math.cos(a) * hs + fx * f, rnd(1, 3.2) * Math.sqrt(pw) * 1.4, Math.sin(a) * hs + fz * f, rnd(0.008, 0.02) * (0.8 + Math.min(pw, 1.5) * 0.3), 0.6, 1.6, 0.9, y);
        }
    }
    // mencebur: mahkota (dinding tetesan yang terlempar miring keluar), kabut halus, lalu semburan tengah (Worthington) yang naik terlambat
    function bigSplash(x, y, z, pw, vx, vz, R) {
        const sq = Math.sqrt(pw), nC = Math.round((MOBILE ? 35 : 70) * Math.min(1.6, pw)), nM = Math.round((MOBILE ? 12 : 26) * Math.min(1.6, pw));
        for (let q = 0; q < nC; q++) {
            const a = q / nC * 6.283 + rnd(-0.12, 0.12), el = rnd(0.95, 1.35), v = rnd(2.2, 4.4) * sq, r0 = R * rnd(0.7, 1.05);
            emit(x + Math.cos(a) * r0, y + 0.03, z + Math.sin(a) * r0, Math.cos(a) * Math.cos(el) * v + vx * 0.25, Math.sin(el) * v, Math.sin(a) * Math.cos(el) * v + vz * 0.25, rnd(0.011, 0.028) * (0.8 + sq * 0.25), 0.45, 2, 0.95, y);
        }
        for (let q = 0; q < nM; q++) { // kabut: butir halus, cepat diperlambat udara, memudar
            const a = Math.random() * 6.283, v = rnd(1.5, 3.5) * sq, r0 = R * rnd(0.3, 1.1);
            emit(x + Math.cos(a) * r0, y + 0.05, z + Math.sin(a) * r0, Math.cos(a) * v * 0.8, rnd(1.5, 3.2) * sq, Math.sin(a) * v * 0.8, rnd(0.1, 0.22) * (0.8 + sq * 0.3), 3.2, rnd(0.6, 1.1), -0.1, y - 9);
        }
        if (pw > 0.7) JETS.push({ x, y, z, pw, t: 0.16 + 0.05 * sq });
    }
    function updateDrops(dt) {
        for (let j = JETS.length - 1; j >= 0; j--) {
            const J = JETS[j]; J.t -= dt; if (J.t > 0) continue; JETS.splice(j, 1); const sq = Math.sqrt(J.pw), n = Math.round((MOBILE ? 10 : 22) * Math.min(1.6, J.pw));
            for (let q = 0; q < n; q++) { const a = Math.random() * 6.283, h = rnd(0, 0.35); emit(J.x + Math.cos(a) * 0.06, J.y + 0.05, J.z + Math.sin(a) * 0.06, Math.cos(a) * rnd(0.1, 0.5), (rnd(2.6, 4.2) - h * 3) * sq, Math.sin(a) * rnd(0.1, 0.5), rnd(0.014, 0.032), 0.3, 2, 0.95, J.y); }
            wakeRing(J.x, J.z, 0.8 * Math.min(1.5, J.pw));
        }
        if (!dropLive) return;
        let live = 0;
        for (let i = 0; i < DROP_N; i++) {
            if (DL[i] <= 0) continue;
            DL[i] -= dt; DV[i * 3 + 1] -= 9.8 * dt * (DK[i] > 2 ? 0.25 : 1); const k = Math.max(0, 1 - dt * DK[i]); DV[i * 3] *= k; DV[i * 3 + 2] *= k; if (DK[i] > 2) DV[i * 3 + 1] *= k;
            DP[i * 3] += DV[i * 3] * dt; DP[i * 3 + 1] += DV[i * 3 + 1] * dt; DP[i * 3 + 2] += DV[i * 3 + 2] * dt;
            const lf = DL[i] / DL0[i];
            if (DK[i] > 2) { DO[i] = -0.1 * Math.min(1, lf * 2.5); DA[i] = DS[i] * (1.6 - lf * 0.6); } // kabut mengembang & memudar
            if (DL[i] <= 0 || (DV[i * 3 + 1] < 0 && DP[i * 3 + 1] < DW[i])) { DL[i] = 0; DA[i] = 0; DO[i] = 0; } else live++;
        }
        dropLive = live; drops.visible = live > 0;
        dropMat.uniforms.uPS.value = renderer.domElement.height * camera.projectionMatrix.elements[5] * 0.5; dropMat.uniforms.uRes.value.set(renderer.domElement.width, renderer.domElement.height);
        dropMat.uniforms.uCol.value.copy(WU.uSkyCol.value).lerp(_c.setRGB(1, 1, 1), 0.5);
        dropGeo.attributes.position.needsUpdate = true; dropGeo.attributes.aS.needsUpdate = true; dropGeo.attributes.aO.needsUpdate = true; dropGeo.attributes.aV.needsUpdate = true;
    }
    TP.waterNoise = (x, z, p) => { NOISE.push({ x, z, p: p || 1 }); };
    TP.waterLevelAt = (x, z) => wlAt(x, z);
    // Tanah kering di (x, z) dan sekelilingnya (radius r): tidak ada air menggenang di atas tanah
    TP.dryAt = (x, z, r) => {
        if (wAt(x, z) > 0.01) return false;
        if (r > 0) for (let a = 0; a < 4; a++) if (wAt(x + Math.cos(a * 1.571) * r, z + Math.sin(a * 1.571) * r) > 0.01) return false;
        return true;
    };
    // Tinggi permukaan yang bisa dilayang serangga: tanah, atau permukaan air bila tanah di bawah air
    TP.surfaceAt = (x, z) => { const g = heightAt(x, z), w = wlAt(x, z); return w === w && w > g ? w : g; }; TP.fish = FISH; TP.wake = WAKE_U;
    // Dipakai engine memancing (js/fishing): kedalaman air, jenis & bentuk ikan, serta efek air yang sama dengan pemain
    TP.waterDepthAt = (x, z) => wAt(x, z); TP.fishSpecies = FISH_SP; TP.fishRarity = n => FISH_RARITY[n] || 'Umum'; TP.fishCfg = n => fishCfgOf(n); TP.fishGeometry = k => fishMeshes[k] && fishMeshes[k].geometry; TP.fishMaterial = fishMat;
    TP.waterRing = (x, z, amp, delay) => wakeRing(x, z, amp, delay); TP.waterSpray = (x, y, z, n, pw, fx, fz) => spray(x, y, z, n, pw, fx, fz);
    TP.waterSplash = (x, y, z, pw, R) => bigSplash(x, y, z, pw, 0, 0, R || 0.08); TP.waterFoam = (x, z, pw) => splashFoam(x, z, pw);
    // Titik dorong tanaman: posisi kini tiap karakter + jejak pemain (tiap ~0.35 m) supaya tanaman yang baru dilewati
    // masih rebah lalu pulih. Pemain lebih dulu, musuh terdekat kamera mengisi sisa slot.
    const PUSHERS = new Map();
    function updatePush(dt) {
        const PU = PUSH_U.uPush.value, now = GU.uTime.value; let n = 0;
        const w = window.wolfCharacter, play = typeof isPlayMode !== 'undefined' && isPlayMode, list = [];
        if (play && w && w.root) list.push(w.root);
        if (play && window.PandoraRemotePlayers) list.push(...PandoraRemotePlayers.roots()); // pemain lain (multiplayer) ikut merebahkan tanaman
        if (Array.isArray(window.spawnedFoxesList)) {
            const cp = camera.position, en = window.spawnedFoxesList.filter(f => f && f.root && f.root.parent && f.root.visible !== false).map(f => f.root);
            en.sort((a, b) => a.position.distanceToSquared(cp) - b.position.distanceToSquared(cp)); list.push(...en.slice(0, 4));
        }
        for (const root of list) {
            const p = root.position; let s = PUSHERS.get(root);
            if (!s) { s = { tr: [], sc: 0, scAt: -1e9 }; PUSHERS.set(root, s); }
            if (now - s.scAt > 5) { const hb = new THREE.Box3().setFromObject(root), hh = hb.max.y - hb.min.y; s.sc = (hh > 0.3 && hh < 50) ? hh / 0.98 : (root.scale.x || 1.85); s.scAt = now; }
            s.seen = now; const r = 0.42 * s.sc / 1.85, isP = root === (w && w.root);
            const ddt = Math.max(1e-3, Math.min(dt || 0.016, 0.1)), mv = s.px === undefined ? 0 : Math.hypot(p.x - s.px, p.z - s.pz);
            s.sp = mv > 3 ? 0 : (s.sp || 0) + (mv / ddt - (s.sp || 0)) * Math.min(1, ddt * 6); s.px = p.x; s.pz = p.z;
            // melompat tinggi: titik badan dibekukan di tempat terakhir menyentuh tanaman dan ikut memudar (tidak hilang mendadak)
            const onGround = p.y <= heightAt(p.x, p.z) + 0.6 * s.sc / 1.85;
            if (onGround) s.cur = { x: p.x, z: p.z, t: now };
            if (s.cur && n < PUSH_N && now - s.cur.t < 2.8) PU[n++].set(s.cur.x, s.cur.z, s.cur.t, r);
            if (!isP) continue; // musuh: cukup titik badan (slot terbatas); tanaman pulih mengikuti jarak
            // jejak pemain: jarak titik menyesuaikan laju sehingga 7 titik selalu mencakup seluruh masa pulih (2.8 s),
            // jadi titik lama hanya lepas setelah tanamannya sudah tegak kembali
            const last = s.tr[0], gap = Math.max(0.3, s.sp * 0.42);
            if (onGround && (!last || Math.hypot(p.x - last.x, p.z - last.z) > gap)) { s.tr.unshift({ x: p.x, z: p.z, t: now }); if (s.tr.length > 7) s.tr.length = 7; }
            for (let i = 0; i < s.tr.length && n < PUSH_N; i++) { const q = s.tr[i]; if (now - q.t < 2.8) PU[n++].set(q.x, q.z, q.t, r); }
        }
        for (const [k, s] of PUSHERS) if (now - (s.seen || 0) > 2) PUSHERS.delete(k);
        for (; n < PUSH_N; n++) PU[n].set(0, 0, -99, 0);
    }
    /* ---------- karakter basah: bagian tubuh yang pernah terendam tampak lebih gelap & berkilau, tepat sampai garis air
     * tertinggi yang dicapai (ditambah sedikit percikan saat berlari). Bagian di atas air sekarang mengering perlahan
     * (~30 s); bagian yang masih terendam tetap basah. Material karakter disalin per karakter (uniform sendiri) dan
     * shadernya ditambah lewat onBeforeCompile (berantai dengan patch yang sudah ada). ---------- */
    const WET_GLSL_V = 'varying float vWetY; varying vec3 vWetN; varying vec3 vWetV;';
    const WET_GLSL_F = `uniform float uWetW; uniform float uWetLine; uniform float uWetA; uniform vec3 uWetSun; uniform vec3 uWetSunC; varying float vWetY; varying vec3 vWetN; varying vec3 vWetV;
float wetK(){ float sub = smoothstep(uWetW + .05, uWetW - .01, vWetY); // terendam sekarang
 float up = smoothstep(uWetLine + .04, uWetLine - .05, vWetY) * uWetA; // garis basah tertinggi, mengering
 float n = fract(sin(dot(floor(vWetY * 60.), 12.9898)) * 43758.5453); // tepi garis basah sedikit tidak rata
 return clamp(max(sub, up * (.85 + .15 * n)), 0., 1.); }`;
    function wetPatch(mat, U) {
        if (!mat || mat.isShaderMaterial || !(mat.isMeshLambertMaterial || mat.isMeshPhongMaterial || mat.isMeshStandardMaterial || mat.isMeshToonMaterial)) return mat;
        const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
        mat.onBeforeCompile = function (sh, r) {
            if (prev) prev.call(this, sh, r);
            Object.assign(sh.uniforms, U);
            sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + WET_GLSL_V)
                .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n vWetY = (modelMatrix * vec4(transformed, 1.0)).y;')
                .replace('#include <project_vertex>', '#include <project_vertex>\n vWetV = -mvPosition.xyz; vWetN = normalize(normalMatrix * objectNormal);');
            sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + WET_GLSL_F)
                .replace('#include <color_fragment>', '#include <color_fragment>\n float wetF = wetK(); diffuseColor.rgb = mix(diffuseColor.rgb, pow(diffuseColor.rgb, vec3(1.18)) * .62, wetF); // kain/kulit basah: lebih gelap & pekat')
                .replace('#include <tonemapping_fragment>', `{ vec3 N = normalize(vWetN), V = normalize(vWetV), L = normalize((viewMatrix * vec4(uWetSun, 0.)).xyz), H = normalize(L + V);
   if (dot(N, V) < 0.) N = -N;
   float sp = pow(max(dot(N, H), 0.), 48.) * .55 + pow(1. - max(dot(N, V), 0.), 4.) * .06; // kilap air tipis + pinggiran
   gl_FragColor.rgb += uWetSunC * sp * wetF * step(0., dot(N, L) + .2); }
 #include <tonemapping_fragment>`);
        };
        // kunci bawaan three = onBeforeCompile.toString() -> akan sama untuk semua wrapper; pakai kode patch sebelumnya
        const baseKey = prevKey && prevKey !== THREE.Material.prototype.customProgramCacheKey ? () => prevKey.call(mat) : () => (prev ? prev.toString() : '');
        mat.customProgramCacheKey = function () { return baseKey() + '|tpWet1'; };
        mat.needsUpdate = true;
        return mat;
    }
    function updateWet(root, s, lvl, sp, dt) {
        const now = GU.uTime.value;
        if (!s.wetU) s.wetU = { uWetW: { value: -1e4 }, uWetLine: { value: -1e4 }, uWetA: { value: 0 }, uWetSun: TU.uSun, uWetSunC: { value: new THREE.Color(1, 1, 1) } };
        const U = s.wetU;
        if (!(s.wetScan > now - 2)) { // pasang patch (diulang berkala: model hero bisa diganti / aksesoris ditambah)
            s.wetScan = now;
            if (!s.wetMats) s.wetMats = new WeakSet();
            const W = s.wetMats, one = m => {
                if (!m || m.isShaderMaterial || W.has(m)) return m;
                const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey;
                if (m.userData && m.userData.bodyClipSource) c.userData.bodyClipSource = m.userData.bodyClipSource;
                W.add(wetPatch(c, U)); return c; };
            root.traverse(o => {
                if (!o.isMesh || !o.material) return;
                const ms = Array.isArray(o.material) ? o.material : [o.material]; if (ms.every(m => !m || m.isShaderMaterial || W.has(m))) return;
                o.material = Array.isArray(o.material) ? o.material.map(one) : one(o.material);
            });
        }
        const sl = typeof sunLight !== 'undefined' && sunLight ? sunLight : null;
        if (sl) U.uWetSunC.value.copy(sl.color).multiplyScalar(Math.min(2, sl.intensity));
        // garis basah disimpan RELATIF terhadap kaki karakter (ikut berpindah saat naik ke darat yang lebih tinggi)
        const py = root.position.y;
        if (lvl === lvl) { // di air: garis basah = permukaan + percik (lari)
            const top = lvl - py + 0.03 + Math.min(0.22, Math.max(0, sp - 1) * 0.05);
            if (top >= s.wetH - 0.01 || !(s.wetA > 0.02)) { s.wetH = Math.max(top, s.wetA > 0.02 ? s.wetH : -1e4); s.wetA = 1; }
            else s.wetA = Math.max(0, s.wetA - dt / 30); // lebih dangkal dari tadi: bagian atas mulai kering
            U.uWetW.value = lvl;
        } else { s.wetA = Math.max(0, (s.wetA || 0) - dt / 30); U.uWetW.value = -1e4; } // di darat: mengering perlahan
        if (!(s.wetA > 0)) s.wetH = -1e4;
        U.uWetLine.value = py + s.wetH; U.uWetA.value = s.wetA;
    }
    const WAKE_EXTRA = [];
    TP.wakeExtra = (x, z, vx, vz, r, k) => { if (WAKE_EXTRA.length < 4) WAKE_EXTRA.push({ x, z, vx, vz, r, k: Math.max(0, Math.min(1, k)) }); };
    function updateWake(dt) {
        THREATS.length = 0; updateDrops(Math.min(dt, 0.05));
        const U = WAKE_U.uWader.value, UV = WAKE_U.uWaderV.value; U[0].w = U[1].w = 0; UV[0].w = UV[1].w = 0;
        const SO = SHORE_U.uSObj.value, SOV = SHORE_U.uSObjV.value; for (const v of SO) v.z = 0; let soI = 0;
        if (!rvMesh || !WL.length) { WADERS.clear(); return; }
        dt = Math.max(1e-3, Math.min(dt, 0.1));
        const list = [], w = window.wolfCharacter, play = typeof isPlayMode !== 'undefined' && isPlayMode;
        if (play && w && w.root) list.push([w.root, 1]);
        // pemain lain (multiplayer): cebur, cipratan langkah, riak V & badan basah sama seperti pemain sendiri
        if (play && window.PandoraRemotePlayers) for (const r of PandoraRemotePlayers.roots()) list.push([r, 2]);
        if (Array.isArray(window.spawnedFoxesList)) for (const f of window.spawnedFoxesList) if (f && f.root && f.root.parent) list.push([f.root, 0]);
        let ui = 0;
        for (const [root, isP] of list) {
            const p = root.position; let s = WADERS.get(root);
            if (!s) { s = { x: p.x, y: p.y, z: p.z, wet: false, em: 0, step: 0, vx: 0, vz: 0, seen: 0, sc: 0 }; WADERS.set(root, s); }
            // Ukuran badan dari tinggi mesh sebenarnya (karakter 1.81 m -> 1.85), sehingga hero dengan skala
            // root kecil karena satuan FBX (mis. cm) tetap mendapat lingkar badan & riak berukuran wajar
            if (!(s.sc > 0) || !(s.scAt > GU.uTime.value - 5)) {
                const hb = new THREE.Box3().setFromObject(root), hh = hb.max.y - hb.min.y;
                s.sc = (hh > 0.3 && hh < 50) ? hh / 0.98 : (root.scale.x || 1); s.scAt = GU.uTime.value;
            }
            s.seen = GU.uTime.value;
            const tele = Math.hypot(p.x - s.x, p.z - s.z) > 3, vy = tele ? 0 : (p.y - s.y) / dt;
            s.vx += ((tele ? 0 : (p.x - s.x) / dt) - s.vx) * Math.min(1, dt * 8); s.vz += ((tele ? 0 : (p.z - s.z) / dt) - s.vz) * Math.min(1, dt * 8);
            s.x = p.x; s.y = p.y; s.z = p.z;
            const lvl = wlAt(p.x, p.z), dep = lvl === lvl ? lvl - heightAt(p.x, p.z) : -1, sp = Math.hypot(s.vx, s.vz), sc = s.sc;
            const inW = dep > 0.03 && p.y < lvl + 0.2;
            if (soI < 4) { // di pita bibir air (darat basah / air dangkal): busa di kaki, jejak busa, pasir basah
                const ss = shoreAt(p.x, p.z);
                if (ss > -0.08 && ss < 0.3 && p.y < heightAt(p.x, p.z) + 0.6) { SOV[soI].set(sp > 0.1 ? s.vx / sp : 0, sp > 0.1 ? s.vz / sp : 0, sp, 0); SO[soI++].set(p.x, p.z, 0.11 * Math.min(1.6, s.sc / 1.85) + 0.04, Math.min(3, sp)); }
            }
            THREATS.push({ x: p.x, z: p.z, vx: s.vx, vz: s.vz, sp, inW });
            updateWet(root, s, inW ? lvl : NaN, sp, dt);
            const R = 0.24 * sc;
            if (!inW) {
                s.dryT = (s.dryT || 0) + dt;
                if (s.wet && lvl === lvl) {
                    if (vy > 1.5) { bigSplash(p.x, lvl, p.z, 0.45, s.vx, s.vz, R); wakeRing(p.x, p.z, 0.9); splashFoam(p.x, p.z, 0.5); } // tolakan lompat dari air
                    else if (sp > 1) spray(p.x, lvl, p.z, 4, 0.25, s.vx * 0.05, s.vz * 0.05); // keluar dari air: tetesan terakhir
                }
                s.wet = false; continue;
            }
            // Hanya mencebur bila benar-benar jatuh ke air atau sudah cukup lama di darat: status basah/kering yang
            // berkedip saat berjalan di tepi / dasar tidak rata tidak boleh menebar percikan & cincin di sepanjang jalur
            if (!s.wet && !(Math.max(0, -vy) > 1.2 || (s.dryT || 0) > 0.6 || !s.everWet)) s.wet = true;
            s.everWet = true;
            if (!s.wet) { // mencebur: mahkota + kabut + semburan tengah, busa, cincin beruntun, suara menakuti ikan
                const fall = Math.max(0, -vy), pw = Math.min(2.4, 0.35 + fall * 0.26 + sp * 0.07);
                bigSplash(p.x, lvl, p.z, pw, s.vx, s.vz, R); splashFoam(p.x, p.z, Math.min(1.6, 0.4 + pw * 0.5));
                wakeRing(p.x, p.z, Math.min(1.8, 0.8 + pw * 0.45)); wakeRing(p.x, p.z, Math.min(1.4, 0.5 + pw * 0.35), 0.22); wakeRing(p.x, p.z, Math.min(1, 0.3 + pw * 0.25), 0.5);
                NOISE.push({ x: p.x, z: p.z, p: 0.8 + pw * 1.4 });
                if (isP === 1 && fall > 3 && performance.now() * 0.001 - (window._foxSplashAt || -9) > 1.2 && typeof foxSoundFX !== 'undefined' && foxSoundFX.playSplash) (window._foxSplashAt = performance.now() * 0.001), foxSoundFX.playSplash(fall > 6 ? { vol: Math.min(1, 0.45 + fall * 0.06) } : { small: true, vol: 0.35 + fall * 0.06 });
            }
            s.wet = true; s.dryT = 0;
            const sub = Math.min(1, dep / (0.55 * sc)), shallow = dep < 0.4 * sc, rn = sstep(2.4, 5.8, sp); // rn: 0 = jalan, 1 = lari
            // Diam: sesekali riak cincin kecil dari badan (alami). Bergerak: TIDAK ada cincin berkala (dulu cincin
            // bertumpuk tampak bulat-bulat di jejak); bentuk V (Kelvin) digambar langsung di shader lewat uWaderV
            s.em -= dt;
            if (sp > 0.25) s.em = Math.max(s.em, 0.6);
            else if (s.em <= 0) {
                s.em = (1.1 + Math.random() * 0.6) * (isP ? 1 : 1.7);
                wakeRing(p.x, p.z, 0.22);
            }
            // langkah di air dangkal memercik ke depan; berenang: semprotan kecil di haluan
            if (sp > 0.7) {
                s.step -= dt * sp * (shallow ? 1.5 : 0.7);
                if (s.step <= 0) {
                    s.step = 0.7 + Math.random() * 0.6; const fx = s.vx / sp, fz = s.vz / sp;
                    spray(p.x + fx * 0.35 * sc, lvl, p.z + fz * 0.35 * sc, (shallow ? 2 + Math.round(Math.min(sp, 2.5) * 0.7) : 1 + Math.round(Math.min(sp, 2.5) * 0.4)) + Math.round(rn * (MOBILE ? 7 : 14)), (shallow ? 0.2 + Math.min(sp, 2.5) * 0.05 : 0.14 + Math.min(sp, 2.5) * 0.035) + rn * 0.45, fx * (0.2 + rn * 0.25), fz * (0.2 + rn * 0.25));
                    if (rn > 0.3) { // lari: tiap hentakan kaki melempar lembar air ke kedua sisi + kabut, dan menampar permukaan
                        for (const sd of [-1, 1]) { const lx = -fz * sd, lz = fx * sd; for (let q = 0; q < (MOBILE ? 3 : 6); q++) { const v = rnd(1.5, 3) * rn; emit(p.x + lx * R + fx * R, lvl + 0.03, p.z + lz * R + fz * R, (lx * 0.8 + fx * 0.9) * v, rnd(1.6, 3.4) * rn, (lz * 0.8 + fz * 0.9) * v, rnd(0.01, 0.024), 0.5, 1.5, 0.9, lvl); } }
                        emit(p.x + fx * R, lvl + 0.1, p.z + fz * R, fx * sp * 0.5, rnd(1, 2), fz * sp * 0.5, rnd(0.14, 0.26), 3.2, rnd(0.6, 1), -0.08, lvl - 9);
                    }
                }
            }
            const vk = sstep(0.2, 0.9, sp) * (0.6 + 0.4 * rn) * (0.5 + sub * 0.5); // kekuatan V: jalan sudah terlihat, lari lebih kuat
            if (isP) { // catat titik jalur tiap ~0.2 m selama bergerak di air (pemain sendiri & pemain online: V sama persis)
                let T = TRAILS.get(root); if (!T) { T = { pts: [], head: null, own: isP === 1 }; TRAILS.set(root, T); }
                const TRAIL = T.pts; T.seen = GU.uTime.value;
                const last = TRAIL[0], str0 = Math.min(1, sstep(0.15, 1.2, sp) * (0.45 + 0.55 * sub)) * Math.min(1.6, sc / 1.85);
                const fresh = last && GU.uTime.value - last.t < 0.9, str = fresh ? last.str + (str0 - last.str) * 0.3 : str0 * 0.15; // kekuatan dihaluskan, jejak baru mulai lembut
                const gap = Math.max(0.22, sp * 4.6 / (TRAIL_PER - 2)); // jarak titik menyesuaikan kecepatan: jejak selalu mencakup umur penuh gelombang
                if (sp > 0.2 && (!last || Math.hypot(p.x - last.x, p.z - last.z) > gap || GU.uTime.value - last.t > 0.5)) {
                    TRAIL.unshift({ x: p.x, z: p.z, t: GU.uTime.value, str, sp });
                    if (TRAIL.length > TRAIL_PER - 1) TRAIL.length = TRAIL_PER - 1;
                }
                T.head = { x: p.x, z: p.z, str: sp > 0.2 ? str : 0, sp };
            }
            if (ui < 2) { UV[ui].set(sp > 0.1 ? s.vx / sp : 0, sp > 0.1 ? s.vz / sp : 0, sp, vk); U[ui++].set(p.x, p.z, Math.min(1, 0.3 + sp * 0.18), (0.12 + 0.05 * sub) * sc); } // radius pinggang ~0.25-0.35 m
        }
        // sumber riak V tambahan (mis. ikan yang sedang dilawan pemancing): diisi lewat TP.wakeExtra tiap frame
        for (const e of WAKE_EXTRA) {
            if (ui >= 2) break;
            const sp = Math.hypot(e.vx, e.vz), vk = sstep(0.12, 0.9, sp) * e.k;
            UV[ui].set(sp > 0.05 ? e.vx / sp : 0, sp > 0.05 ? e.vz / sp : 0, sp, vk); U[ui++].set(e.x, e.z, Math.min(1, 0.3 + sp * 0.18) * e.k, e.r);
        }
        WAKE_EXTRA.length = 0;
        for (const [r, s] of WADERS) if (GU.uTime.value - s.seen > 1) WADERS.delete(r);
        // Kirim jejak ke shader: [0] = posisi kini (kepala), lalu titik jalur terbaru -> terlama
        const now = GU.uTime.value, TU = WAKE_U.uTrail.value;
        const me = window.wolfCharacter && window.wolfCharacter.root, mp = me ? me.position : null, chains = [];
        for (const [r, T] of TRAILS) {
            const P = T.pts; while (P.length && now - P[P.length - 1].t > 4.6) P.pop();
            if (!P.length && now - (T.seen || 0) > 1) { TRAILS.delete(r); continue; }
            if (!P.length) { T.head = null; continue; }
            chains.push([T, T.own ? -1 : mp ? Math.hypot(r.position.x - mp.x, r.position.z - mp.z) : 0]);
        }
        chains.sort((a, b) => a[1] - b[1]); // pemain sendiri dulu, lalu pemain online terdekat
        const pack = (str, sp) => Math.max(0, Math.min(0.999, str)) + 2 * Math.floor(Math.min(sp, 12) * 4);
        let n = 0;
        for (const [T] of chains) {
            if (n > 0) { if (n >= TRAIL_N - 3) break; TU[n++].set(0, 0, -99, 0); } // pemisah antar lintasan
            const P = T.pts, h = T.head, end = Math.min(TRAIL_N - 1, n + TRAIL_PER);
            // kepala hanya disambung bila titik jalur terakhir masih baru (berhenti / diam: jejak lama tetap tertinggal & memudar)
            if (h && now - P[0].t < 0.6) TU[n++].set(h.x, h.z, now, pack(h.str || P[0].str, h.sp));
            for (const q of P) { if (n >= end) break; TU[n++].set(q.x, q.z, q.t, pack(q.str, q.sp)); }
            T.head = null;
        }
        for (; n < TRAIL_N; n++) TU[n].set(0, 0, -99, -1);
    }
    // Lonjakan kabur (C-start): tubuh menghentak berbalik menjauhi ancaman, melesat lalu meluncur ke air dalam; alarm menjalar ke tetangga
    /* ---------- peta perairan untuk ikan: sel 1 m, kedalaman + nomor genangan yang terhubung (flood fill), supaya
     * ikan yang terganggu mencari bagian air TERJAUH dari pemain di genangan yang sama (tidak "kabur" ke kolam lain
     * di seberang daratan), lalu menjaga jarak selama pemain masih dekat. Dibangun ulang saat air berubah. */
    const REFUGE = { ver: 1, built: 0, cs: 1, nx: 0, nz: 0, x0: 0, z0: 0, dep: null, comp: null, cells: [] };
    function refugeMap() {
        if (REFUGE.built === REFUGE.ver && REFUGE.dep) return REFUGE;
        const size = SIZE(), cs = Math.max(0.75, size / 220), nx = Math.max(2, Math.ceil(size / cs)), nz = nx, x0 = -size / 2, z0 = -size / 2;
        const dep = new Float32Array(nx * nz), comp = new Int32Array(nx * nz).fill(-1), cells = [];
        for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) dep[j * nx + i] = wAt(x0 + (i + 0.5) * cs, z0 + (j + 0.5) * cs);
        let nc = 0; const st = [];
        for (let o = 0; o < dep.length; o++) {
            if (comp[o] >= 0 || !(dep[o] > 0.12)) continue;
            const list = []; comp[o] = nc; st.push(o);
            while (st.length) { const q = st.pop(), i = q % nx, j = (q / nx) | 0; list.push(q);
                if (i > 0 && comp[q - 1] < 0 && dep[q - 1] > 0.12) { comp[q - 1] = nc; st.push(q - 1); }
                if (i < nx - 1 && comp[q + 1] < 0 && dep[q + 1] > 0.12) { comp[q + 1] = nc; st.push(q + 1); }
                if (j > 0 && comp[q - nx] < 0 && dep[q - nx] > 0.12) { comp[q - nx] = nc; st.push(q - nx); }
                if (j < nz - 1 && comp[q + nx] < 0 && dep[q + nx] > 0.12) { comp[q + nx] = nc; st.push(q + nx); } }
            cells.push(list); nc++;
        }
        // jarak ke tepian (dalam sel, maks 8): tempat berlindung harus di air lapang, bukan terjepit di sudut/tepi
        const clr = new Uint8Array(nx * nz).fill(255), bq = new Int32Array(nx * nz); let bh = 0, bt = 0;
        for (let o = 0; o < dep.length; o++) if (!(dep[o] > 0.12)) { clr[o] = 0; bq[bt++] = o; }
        while (bh < bt) { const o = bq[bh++], i = o % nx, j = (o / nx) | 0, c1 = clr[o] + 1; if (c1 > 8) continue;
            if (i > 0 && clr[o - 1] > c1) { clr[o - 1] = c1; bq[bt++] = o - 1; } if (i < nx - 1 && clr[o + 1] > c1) { clr[o + 1] = c1; bq[bt++] = o + 1; }
            if (j > 0 && clr[o - nx] > c1) { clr[o - nx] = c1; bq[bt++] = o - nx; } if (j < nz - 1 && clr[o + nx] > c1) { clr[o + nx] = c1; bq[bt++] = o + nx; } }
        for (let o = 0; o < clr.length; o++) if (clr[o] > 8) clr[o] = 8;
        Object.assign(REFUGE, { built: REFUGE.ver, cs, nx, nz, x0, z0, dep, comp, cells, clr });
        return REFUGE;
    }
    // Tujuan berlindung: dari sel ikan, BFS menyusuri air yang cukup dalam untuk jenisnya (jadi tujuan pasti bisa
    // dicapai dan rutenya tidak menabrak bagian dangkal), lalu pilih sel terjauh dari semua ancaman yang rutenya tidak
    // melintas dekat pemain. Hasil: [x, z, rute] dengan rute = titik-titik jalan dari ikan ke tujuan.
    const RB = { prev: null, mark: null, stamp: 0, q: null };
    function clearAt(x, z) { const M = refugeMap(); if (!M.clr) return 9; const i = Math.floor((x - M.x0) / M.cs), j = Math.floor((z - M.z0) / M.cs); return (i < 0 || j < 0 || i >= M.nx || j >= M.nz) ? 0 : M.clr[j * M.nx + i] * M.cs; }
    function farRefuge(f, P, thr, cap) {
        cap = cap || 40; // pemain di darat: cukup menjauh secukupnya (tidak berhamburan ke ujung kolam)
        const M = refugeMap(); if (!M.dep) return null;
        const N = M.nx * M.nz; if (!RB.prev || RB.prev.length !== N) { RB.prev = new Int32Array(N); RB.mark = new Int32Array(N); RB.q = new Int32Array(N); RB.dist = new Float32Array(N); RB.stamp = 0; }
        const ci = Math.floor((f.x - M.x0) / M.cs), cj = Math.floor((f.z - M.z0) / M.cs); if (ci < 0 || cj < 0 || ci >= M.nx || cj >= M.nz) return null;
        const need = Math.max(0.15, Math.min(P.min || 0.2, 0.45)), st = ++RB.stamp, start = cj * M.nx + ci, prev = RB.prev, mark = RB.mark, q = RB.q, dist = RB.dist;
        let qh = 0, qt = 0; q[qt++] = start; mark[start] = st; prev[start] = -1; dist[start] = 0;
        let best = -1, bs = -1e9;
        while (qh < qt) {
            const o = q[qh++], i = o % M.nx, j = (o / M.nx) | 0, px = M.x0 + (i + 0.5) * M.cs, pz = M.z0 + (j + 0.5) * M.cs;
            if (o !== start && M.dep[o] >= need) {
                let dt = 40, pass = 0, toward = 0; const sx = px - f.x, sz = pz - f.z, slq = Math.hypot(sx, sz) + 1e-3;
                for (const T of thr) {
                    dt = Math.min(dt, Math.hypot(px - T.x, pz - T.z), cap);
                    const tx = f.x - T.x, tz = f.z - T.z, tl = Math.hypot(tx, tz) + 1e-3, cs = (sx * tx + sz * tz) / (slq * tl);
                    if (tl < 14) toward = Math.max(toward, Math.max(0, -cs + 0.2) * (1 - tl / 14)); // arah awal menuju pemain
                    const u = Math.max(0, Math.min(1, ((T.x - f.x) * sx + (T.z - f.z) * sz) / (slq * slq))), pd = Math.hypot(f.x + sx * u - T.x, f.z + sz * u - T.z);
                    if (pd < 4.5) pass = Math.max(pass, 4.5 - pd);
                }
                const cl = M.clr[o] * M.cs, v = dt + Math.min(M.dep[o], 1.6) * 2.2 + Math.min(cl, 4) * 1.2 - (cl < 2 ? 6 : 0) - dist[o] * (cap < 40 ? 0.35 : 0.05) - pass * 6 - toward * 25 + Math.random() * 0.8;
                if (v > bs) { bs = v; best = o; }
            }
            const nb = [i > 0 ? o - 1 : -1, i < M.nx - 1 ? o + 1 : -1, j > 0 ? o - M.nx : -1, j < M.nz - 1 ? o + M.nx : -1];
            for (const n of nb) { if (n < 0 || mark[n] === st || !(M.dep[n] >= need)) continue; mark[n] = st; prev[n] = o; dist[n] = dist[o] + M.cs; q[qt++] = n; }
        }
        if (best < 0) return null;
        const path = []; for (let o = best, k = 0; o >= 0 && o !== start; o = prev[o], k++) if (k % 2 === 0) path.push([M.x0 + (o % M.nx + 0.5) * M.cs, M.z0 + (((o / M.nx) | 0) + 0.5) * M.cs]);
        path.reverse();
        const g = path.length ? path[path.length - 1] : [M.x0 + (best % M.nx + 0.5) * M.cs, M.z0 + (((best / M.nx) | 0) + 0.5) * M.cs];
        return [g[0], g[1], path];
    }
    function startle(f, tx, tz, k) {
        const P = FISH_SP[f.k], L = f.s * S.fishS; f.pend = 0;
        const away = Math.atan2(f.z - tz, f.x - tx) + (Math.random() - 0.5) * 0.9;
        let da = away - f.h; da = Math.atan2(Math.sin(da), Math.cos(da));
        f.h += da * (0.25 + Math.random() * 0.15); f.turn = da * 9; // C-start: sentakan belok cepat, badan melengkung, bukan melompat arah
        f.sp = Math.max(f.sp, P.spd[1] * (1.4 + k * 0.6)); f.tsp = P.spd[1] * (1.05 + k * 0.3);
        f.st = 'flee'; f.t = 1.3 + Math.random() * 1.2 + k; f.scare = f.t; f.fx = tx; f.fz = tz; f.alert = Math.min(2.5, (f.alert || 0) + 0.7);
        let best = null, bs = -1e9; // tempat berlindung: air terdalam di depan arah kabur, jauh dari ancaman
        for (let r = 2.5; r <= 8; r += 1.8) for (let a = -1.3; a <= 1.31; a += 0.433) {
            const px = f.x + Math.cos(away + a) * r, pz = f.z + Math.sin(away + a) * r, d = wAt(px, pz); if (d < P.min) continue;
            const v = d * 2 + Math.hypot(px - tx, pz - tz) * 0.25 - Math.abs(a) * 0.3; if (v > bs) { bs = v; best = [px, pz]; }
        }
        // sudah mengungsi dengan rute yang tujuannya tetap jauh dari ancaman ini: jangan ganti rute (ikan tidak bolak-balik)
        const keep = f.esc > 0 && f.wp && f.gt > 0 && Math.hypot(f.gx - tx, f.gz - tz) > (THREATS.some(T => T.inW) ? 8 : 5);
        const far = keep ? null : farRefuge(f, P, THREATS.length ? THREATS : [{ x: tx, z: tz }], THREATS.some(T => T.inW) ? 40 : 7); if (far) best = far; // berlindung di bagian air terjauh
        if (keep) { f.gt = Math.max(f.gt, f.t + 1); f.esc = Math.max(f.esc, 6); best = null; }
        if (best) { const wet = THREATS.some(T => T.inW); f.gx = best[0]; f.gz = best[1]; f.gt = Math.max(f.t + 1, far && wet ? 20 : 7); f.rq = 1.2; f.wp = far ? best[2] : null; f.wi = 0; if (far && wet) f.esc = 20; }
        for (const g of FISH) {
            if (g === f || g.scare > 0 || g.pend > 0) continue; const d = Math.hypot(g.x - f.x, g.z - f.z), R = g.k === f.k && P.school ? 2.4 : 1 + L;
            if (d < R) { g.pend = 0.05 + d * 0.06 + Math.random() * 0.08; g.px = tx; g.pz = tz; g.pk = k * 0.8; } // gelombang alarm (efek Trafalgar)
        }
    }
    // Ikan yang dikendalikan lewat jaringan: kejar posisi terakhir yang diterima (diperkirakan maju sesuai laju
    // dan arah kepala selama paket berikutnya belum tiba), lalu turunkan kibasan ekor, belokan & tunduk badan
    // dari gerak yang dihasilkan supaya animasinya sama hidupnya dengan ikan ber-otak lokal.
    function fishNetStep(f, dt, L) {
        const T = f.nt; if (!T) return;
        const age = Math.min(0.6, (performance.now() - T.at) / 1000);
        const tx = T.x + Math.cos(T.h) * T.sp * 1.4 * age, tz = T.z + Math.sin(T.h) * T.sp * 1.4 * age;
        if (f.y !== f.y || (tx - f.x) ** 2 + (tz - f.z) ** 2 > 9) { f.x = tx; f.z = tz; f.y = T.y; f.h = T.h; f.vy = 0; }
        const k = Math.min(1, dt * 5);
        f.x += (tx - f.x) * k; f.z += (tz - f.z) * k;
        const dy = (T.y - f.y) * Math.min(1, dt * 4); f.y += dy; f.vy = dy / Math.max(dt, 1e-3);
        let da = T.h - f.h; da = Math.atan2(Math.sin(da), Math.cos(da));
        const dh = da * Math.min(1, dt * 6); f.h += dh;
        f.turn += (dh / Math.max(dt, 1e-3) - f.turn) * Math.min(1, dt * 4);
        f.sp += (T.sp - f.sp) * Math.min(1, dt * 4);
        const ak = f.ak === undefined ? 1 : f.ak; f.ak = ak + ((T.rest ? 0.35 : 1) - ak) * Math.min(1, dt * 3);
        f.bd = (f.bd || 0) + (Math.max(-0.42, Math.min(0.42, f.turn * 0.14)) - (f.bd || 0)) * Math.min(1, dt * 8);
        const pt = -Math.atan2(f.vy, Math.max(0.15, f.sp)) * 0.8; f.pitch += (pt - f.pitch) * Math.min(1, dt * 2);
        f.ph += dt * (3 + f.sp * 14 / Math.max(0.4, Math.sqrt(L * 2)) + (T.rest ? 0 : 1.5)) * (0.3 + 0.7 * f.ak);
    }
    function updateFish(dt) {
        if (!FISH.length) { for (let k = 0; k < fishMeshes.length; k++) if (fishMeshes[k].count) fishMeshes[k].count = 0; return; }
        dt = Math.min(dt, 0.1);
        const seg = SEG(), size = SIZE(), Hp = HA(), gIdx = (x, z) => Math.round((z / size + 0.5) * seg) * VNW + Math.round((x / size + 0.5) * seg);
        const cx = camera.position.x, cz = camera.position.z, cy = camera.position.y, nF = FISH.length;
        for (let n = 0; n < nF; n++) {
            const f = FISH[n], P = FISH_SP[f.k], L = f.s * S.fishS;
            if (!f.id && TP.fishNetRole !== 'client') f.id = fishSeq++;
            // ikan milik pemain lain (multiplayer): posisi dari jaringan, tanpa otak lokal
            if (f.net) { fishNetStep(f, dt, L); continue; }
            // ikan yang lepas di air dangkal / darat (senar putus di tepian): menggelepar lurus kembali ke air dalam,
            // tanpa aturan "harus cukup dalam" yang membuatnya terkunci di tempat
            if (f.free > 0) {
                f.free -= dt;
                const gx = f.gx - f.x, gz = f.gz - f.z, gd = Math.hypot(gx, gz) + 1e-3, st = Math.min(gd, 2.4 * dt);
                f.x += gx / gd * st; f.z += gz / gd * st;
                f.h = Math.atan2(gz, gx) + Math.sin(f.free * 26) * 0.35; f.turn = 0;
                const lv = WL[gIdx(f.x, f.z)], bed = heightAt(f.x, f.z), wet = lv === lv && lv - bed > L * 0.35;
                const hop = wet ? 0 : Math.abs(Math.sin(f.free * 11)) * (0.05 + L * 0.25); // di darat: loncat-loncat
                const ty = wet ? Math.max(bed + L * 0.15, lv - L * 0.2) : bed + L * 0.12 + hop;
                f.y = f.y === f.y ? f.y + (ty - f.y) * Math.min(1, dt * 12) : ty; f.vy = 0;
                f.pitch = wet ? 0 : Math.sin(f.free * 11) * 0.35; f.bd = Math.sin(f.free * 26) * 0.4;
                f.sp = 1.5; f.ak = 1; f.ph += dt * 32;
                if (gd < 0.2 || f.free <= 0) { f.free = 0; f.st = 'flee'; f.t = 2.5; f.scare = Math.max(f.scare || 0, 1.5); f.stuck = 0; f.ck = 0; }
                if (lv === lv && f.free > 0 && Math.random() < dt * 6 && TP.waterRing) TP.waterRing(f.x, f.z, 0.2); // cipratan saat menggelepar di air dangkal
                continue;
            }
            // --- mesin keadaan: jelajah / istirahat / melesat / makan, dipilih per jenis
            f.t -= dt; if (f.alert > 0) f.alert = Math.max(0, f.alert - dt * 0.035);
            if (f.t < 0 && f.st === 'flee' && f.esc > 0 && f.gt > 0 && Math.hypot(f.gx - f.x, f.gz - f.z) > 2) { f.st = 'cruise'; f.t = 2; } // belum sampai tempat berlindung: terus berenang
            else if (f.t < 0 && f.st === 'flee') { f.st = 'hide'; f.t = 1.5 + Math.random() * 3 * (1 + (f.alert || 0)); f.tsp = P.spd[0] * 0.25; } // setelah kabur: diam bersembunyi di dasar, lalu kembali hati-hati
            else if (f.t < 0) {
                const r = Math.random();
                if (clearAt(f.x, f.z) < 1.6 && !(f.gt > 0)) { const g = fishGoal(f.x, f.z, Math.max(P.min, 0.3), 8); if (g) { f.gx = g[0]; f.gz = g[1]; f.gt = 5; f.wp = null; } } // terjepit di tepi/sudut: keluar ke air lapang dulu
                if (P.bottom) { f.st = r < 0.55 ? 'rest' : r < 0.9 ? 'cruise' : 'dart'; f.t = f.st === 'rest' ? 3 + Math.random() * 7 : 1.5 + Math.random() * 3; }
                else if (P.graze) { f.st = r < 0.35 ? 'graze' : r < 0.5 ? 'rest' : r < 0.92 ? 'cruise' : 'dart'; f.t = 1.5 + Math.random() * 4; }
                else if (P.rheo) { f.st = r < 0.6 ? 'hold' : r < 0.85 ? 'cruise' : 'dart'; f.t = 2 + Math.random() * 4; }
                else { f.st = r < 0.12 ? 'dart' : 'cruise'; f.t = 0.8 + Math.random() * 2.5; }
                f.tsp = f.st === 'rest' ? 0 : f.st === 'dart' ? P.spd[1] * (0.8 + Math.random() * 0.2) : f.st === 'graze' ? P.spd[0] * 1.5 : P.spd[0] + Math.random() * (P.spd[1] - P.spd[0]) * 0.45;
            }
            // --- kemudi: jumlah keinginan sebagai vektor 2D
            let ax = Math.cos(f.h) * 0.6, az = Math.sin(f.h) * 0.6;
            f.wan += (Math.random() - 0.5) * dt * 3; ax += Math.cos(f.h + Math.sin(f.wan) * 1.2) * 0.5; az += Math.sin(f.h + Math.sin(f.wan) * 1.2) * 0.5;
            const [wx, wz] = flowAt(f.x, f.z), fs = Math.hypot(wx, wz);
            if (P.rheo && fs > 0.1 && f.st !== 'dart') { ax -= wx * 2; az -= wz * 2; } // trout menghadap hulu dan menahan posisi
            // pemusatan alur: rasakan kedalaman di sekeliling dan bergeser ke yang lebih dalam, jadi ikan menjaga tengah sungai, tidak menyusuri tepian
            {
                const cr = 1 + L * 2 + Math.min(2.5, f.sp * 1.5), d0 = Math.max(0.15, wAt(f.x, f.z)); let gx = 0, gz = 0;
                for (let a = 0; a < 8; a++) { const c = Math.cos(a * 0.7854), sn = Math.sin(a * 0.7854), d = Math.max(-0.3, wAt(f.x + c * cr, f.z + sn * cr)); gx += c * d; gz += sn * d; }
                const kc = (P.bottom ? 1.6 : 2.4) * (f.st === 'rest' ? 0.3 : 1) / d0; ax += gx * kc; az += gz * kc;
            }
            // tetangga: jaga jarak untuk semua, kumpul + searah untuk jenis bergerombol
            let sx = 0, sz = 0, mx = 0, mz = 0, hx = 0, hz = 0, nn = 0;
            for (let q = 0; q < nF; q++) {
                if (q === n) continue; const g = FISH[q], dx = g.x - f.x, dz = g.z - f.z, d2 = dx * dx + dz * dz; if (d2 > 4) continue;
                const rr = (L + g.s * S.fishS) * 0.55; if (d2 < rr * rr) { const d = Math.sqrt(d2) + 1e-3; sx -= dx / d * (rr - d) / rr; sz -= dz / d * (rr - d) / rr; }
                if (P.school && g.k === f.k) { mx += g.x; mz += g.z; hx += Math.cos(g.h); hz += Math.sin(g.h); nn++; }
            }
            ax += sx * 3; az += sz * 3;
            if (nn) { ax += (mx / nn - f.x) * 0.8 + hx / nn * 0.9; az += (mz / nn - f.z) * 0.8 + hz / nn * 0.9; }
            // takut: jarak kabur bergantung ukuran, gerombolan, kewaspadaan, dan laju ancaman mendekat; dari darat hanya terlihat lewat jendela Snell
            if (f.pend > 0) { f.pend -= dt; if (f.pend <= 0) startle(f, f.px, f.pz, f.pk); }
            else if (f.scare <= 0) {
                const base = (1.6 + L * 4.5) * (P.school ? 1.15 : 1) * (1 + (f.alert || 0) * 0.5); // jarak kaget (melesat)
                // zona nyaman: selama pemain masih dekat, ikan terus menjauh ke bagian air terjauh, tidak kembali berputar di sekitarnya
                f.rq = (f.rq || 0) - dt;
                // jarak waspada ~8-14 m: ikan sudah menyadari pemain dari jauh (lebih jauh bila pemain bergerak / ikan sudah waspada)
                let near = 1e9, nT = null;
                for (const T of THREATS) { const aw = (T.inW ? 11 + L * 6 : 3.5 + L * 3) * (1 + (f.alert || 0) * 0.3) * (0.8 + 0.2 * Math.min(1, T.sp / 1.5)), r = Math.hypot(f.x - T.x, f.z - T.z) / aw; if (r < near) { near = r; nT = T; } }
                const escaping = f.esc > 0 && f.gt > 0 && Math.hypot(f.gx - f.x, f.gz - f.z) > 1.5;
                if (near < 1 && f.rq <= 0 && (!escaping || Math.hypot(f.gx - nT.x, f.gz - nT.z) < 7)) { // tujuan lama kini dekat pemain: cari ulang
                    const g = farRefuge(f, P, THREATS, THREATS.some(T => T.inW) ? 40 : 7); f.rq = 1.2 + Math.random() * 0.8;
                    if (g && Math.hypot(g[0] - f.x, g[1] - f.z) > 1.5) {
                        const wet = nT.inW; f.gx = g[0]; f.gz = g[1]; f.wp = g[2]; f.wi = 0; f.gt = wet ? 20 : 8; f.esc = wet ? 20 : 0;
                        if (f.st !== 'flee') { f.st = 'cruise'; f.t = 4; } f.tsp = Math.max(f.tsp, wet ? P.spd[1] * 1.15 : P.spd[0] + (P.spd[1] - P.spd[0]) * 0.4); }
                }
                for (const T of THREATS) {
                    const dx = f.x - T.x, dz = f.z - T.z, d = Math.hypot(dx, dz) + 1e-3, app = Math.max(0, -(T.vx * dx + T.vz * dz) / d);
                    const fid = base * (1 + app * 0.45 + T.sp * 0.1) * (T.inW ? 1 : 0.5);
                    if (d < fid) { startle(f, T.x, T.z, Math.min(1, 1 - d / fid + app * 0.1)); break; }
                    const kr = fid * 2.6; if (d < kr) { const k = (1 - d / kr) * 2.6; ax += dx / d * k; az += dz / d * k; } // menjaga jarak sambil mengamati
                }
                if (!THREATS.length && f.scare <= 0) { // editor: kamera rendah di dekat air
                    const cd = Math.hypot(f.x - cx, f.z - cz), lvl0 = WL[gIdx(f.x, f.z)];
                    if (cd < 1.2 + L * 2 && cy - (lvl0 === lvl0 ? lvl0 : f.y) < 2.2) startle(f, cx, cz, 0.5);
                }
                for (const N of NOISE) { const d = Math.hypot(f.x - N.x, f.z - N.z); if (f.scare <= 0 && !(f.pend > 0) && d < N.p * (3 + L * 4)) { f.pend = 0.03 + d * 0.015 + Math.random() * 0.06; f.px = N.x; f.pz = N.z; f.pk = Math.min(1, N.p * 0.5); } }
            }
            if (f.scare > 0) {
                f.scare -= dt; const dx = f.x - f.fx, dz = f.z - f.fz, d = Math.hypot(dx, dz) + 0.1; ax += dx / d * 3; az += dz / d * 3;
                f.tsp = Math.max(P.spd[0] + 0.2, f.tsp - dt * P.spd[1] * 0.4); // ledakan awal lalu meluncur melambat
            }
            // hindari tepian: periksa ke depan dan samping, belok ke air terdalam yang cocok untuk jenisnya
            const look = 0.5 + f.sp * 0.9 + L, dc = wAt(f.x + Math.cos(f.h) * look, f.z + Math.sin(f.h) * look);
            if (dc < P.min) {
                let best = -1, bh = f.h; for (const a of [-0.6, 0.6, -1.2, 1.2, -2, 2, 3.14]) { const d = wAt(f.x + Math.cos(f.h + a) * look, f.z + Math.sin(f.h + a) * look); if (d > best + 0.02) { best = d; bh = f.h + a; } }
                ax += Math.cos(bh) * 4; az += Math.sin(bh) * 4; if (dc < P.min * 0.5) f.tsp = Math.min(f.tsp, P.spd[0] + 0.2);
            }
            // penjaga macet: ikan yang lama hampir tidak bergerak (dan tidak sedang diam) diberi tujuan ke air terbuka
            f.ck = (f.ck || 0) + dt; if (f.ck > 2.5) {
                const mvd = Math.hypot(f.x - (f.cx ?? f.x + 9), f.z - (f.cz ?? 0)); if (mvd < 0.25 && f.st !== 'rest' && f.st !== 'hold' && f.st !== 'hide') f.stuck = (f.stuck || 0) + 1; else f.stuck = 0; f.cx = f.x; f.cz = f.z; f.ck = 0;
                if (f.stuck) {
                    const g = fishGoal(f.x, f.z, P.min, f.stuck > 1 ? 14 : 6);
                    if (g) { f.gx = g[0]; f.gz = g[1]; f.gt = 4; f.wp = null; f.h += Math.atan2(Math.sin(Math.atan2(g[1] - f.z, g[0] - f.x) - f.h), Math.cos(Math.atan2(g[1] - f.z, g[0] - f.x) - f.h)) * 0.6; f.turn = 0; }
                    else if (f.stuck > 2) f.respawn = 1;
                }
            }
            if (f.gt > 0) { f.gt -= dt; const gx = f.gx - f.x, gz = f.gz - f.z, gd = Math.hypot(gx, gz) + 1e-3;
                let tx = gx / gd, tz = gz / gd;
                if (f.wp && f.wi < f.wp.length) { // ikuti rute titik demi titik (melewati air yang cukup dalam)
                    while (f.wi < f.wp.length - 1 && Math.hypot(f.wp[f.wi][0] - f.x, f.wp[f.wi][1] - f.z) < 1.6) f.wi++;
                    const wx2 = f.wp[f.wi][0] - f.x, wz2 = f.wp[f.wi][1] - f.z, wl2 = Math.hypot(wx2, wz2) + 1e-3; tx = wx2 / wl2; tz = wz2 / wl2;
                }
                const gk = f.esc > 0 ? 9 : 5; ax += tx * gk; az += tz * gk; f.tsp = Math.max(f.tsp, P.spd[0] + 0.3);
                if (f.esc > 0) { f.esc -= dt; f.tsp = Math.max(f.tsp, P.spd[1] * 1.2 * Math.min(1, 0.35 + gd * 0.1)); } // mengungsi: renang mantap, melambat saat hampir tiba
                if (gd < 0.8) { f.gt = 0; if (f.esc > 0) { f.st = 'hide'; f.t = 4 + Math.random() * 6; f.tsp = 0; } f.esc = 0; } } // tiba: diam bersembunyi
            // belok ke arah keinginan dengan batas kecepatan belok per jenis
            let da = Math.atan2(az, ax) - f.h; da = Math.atan2(Math.sin(da), Math.cos(da));
            const maxT = P.turn * (f.scare > 0 ? 2.6 : f.st === 'dart' || f.gt > 0 ? 1.8 : 1) * (f.st === 'rest' ? 0.25 : 1), tw = Math.max(-maxT, Math.min(maxT, da * 2.5));
            f.turn += (tw - f.turn) * Math.min(1, dt * (f.scare > 0 ? 6 : 2.6)); f.h += f.turn * dt;
            // renang "kibas lalu meluncur": beberapa kibasan ekor mendorong, lalu badan meluncur lurus melambat
            const calm = f.scare <= 0 && f.st !== 'dart' && !(f.esc > 0) && f.tsp > 0.02 && f.tsp < P.spd[1] * 0.75;
            f.bcT = (f.bcT || 0) - dt;
            if (f.bcT <= 0) { f.gl = calm && !f.gl; f.bcT = f.gl ? 0.35 + Math.random() * 0.9 * (P.school ? 0.6 : 1) : 0.5 + Math.random() * 1.1; }
            if (!calm) f.gl = false;
            f.ak = (f.ak === undefined ? 1 : f.ak) + ((f.gl ? 0.18 : f.st === 'rest' ? 0.35 : 1) - (f.ak === undefined ? 1 : f.ak)) * Math.min(1, dt * 3);
            const spT = f.tsp * (calm ? (f.gl ? 0.72 : 1.12) : 1);
            f.sp += (spT - f.sp) * Math.min(1, dt * (spT > f.sp ? 2.4 * (0.4 + 0.6 * f.ak) : f.gl ? 0.7 : 1.4));
            f.bd = (f.bd || 0) + (Math.max(-0.42, Math.min(0.42, f.turn * 0.14)) - (f.bd || 0)) * Math.min(1, dt * 8);
            // gerak: renang sendiri ditambah sebagian arus
            const dr = P.rheo ? 0.9 : 0.45, mvK = 1.4; // ikan dibesarkan (fishS) jadi lajunya ikut dinaikkan agar tidak terasa lamban
            const nx = f.x + (Math.cos(f.h) * f.sp * mvK + wx * fs * 0.35 * dr) * dt, nz = f.z + (Math.sin(f.h) * f.sp * mvK + wz * fs * 0.35 * dr) * dt;
            // badan ikan punya panjang: kepala (bukan hanya titik tengah) juga harus tetap di air yang cukup dalam,
            // supaya moncong tidak menembus tebing / dasar yang menanjak
            const hl = L * 0.48, clr = L * (P.dep * 0.55 + 0.04), headNeed = Math.max(0.05, clr * 1.6);
            const canAt = (x, z, h) => wAt(x, z) > P.min * 0.45 && wAt(x + Math.cos(h) * hl, z + Math.sin(h) * hl) > headNeed;
            if (canAt(nx, nz, f.h)) { f.x = nx; f.z = nz; } else {
                const stp = Math.hypot(nx - f.x, nz - f.z); let ok = false;
                for (const a of [0.5, -0.5, 1, -1, 1.6, -1.6]) { const hx2 = f.x + Math.cos(f.h + a) * stp, hz2 = f.z + Math.sin(f.h + a) * stp; if (canAt(hx2, hz2, f.h + a)) { f.x = hx2; f.z = hz2; f.turn += a * 1.5; ok = true; break; } }
                if (!ok) {
                    // buntu: berbalik di tempat ke arah air terdalam (ikan sungguhan memutar badan, tidak menabrak terus)
                    let bd = -1, bh = f.h + Math.PI;
                    for (let a = 0; a < 8; a++) { const h2 = f.h + a * 0.7854, d = wAt(f.x + Math.cos(h2) * (hl + 0.5), f.z + Math.sin(h2) * (hl + 0.5)); if (d > bd) { bd = d; bh = h2; } }
                    let dh = bh - f.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
                    f.h += dh * Math.min(1, dt * 4); f.turn = dh * 2; f.sp *= 0.5;
                    if (!(f.esc > 0 && f.wp)) { const g = fishGoal(f.x, f.z, P.min); if (g) { f.gx = g[0]; f.gz = g[1]; f.gt = 3; f.wp = null; } }
                }
            }
            // kedalaman: pita kolom air per jenis; pemakan dasar menunduk ke dasar, ikan dasar menempel di dasar
            const o = gIdx(f.x, f.z), lvl = WL[o];
            if (lvl !== lvl) continue;
            // dasar diinterpolasi (bukan titik grid terdekat) di tengah, kepala, dan ekor: di dasar miring
            // ujung badan tidak lagi masuk ke tanah
            const hcx = Math.cos(f.h) * hl, hcz = Math.sin(f.h) * hl;
            const bed = heightAt(f.x, f.z), bedN = heightAt(f.x + hcx, f.z + hcz), bedT = heightAt(f.x - hcx, f.z - hcz), dep = lvl - bed;
            let fr = P.depth[0] + (P.depth[1] - P.depth[0]) * f.dz; if (f.st === 'graze') fr = 0.9; if ((f.scare > 0 || f.st === 'hide') && !P.bottom) fr = Math.max(fr, f.st === 'hide' ? 0.92 : 0.8); // menyelam ke dasar saat terancam
            let top = lvl - 0.05 - L * 0.08, low = Math.max(bed, (bedN + bedT) * 0.5) + clr; if (top < low) top = low; const ty = Math.max(low, Math.min(top, lvl - dep * fr));
            if (f.y !== f.y || Math.abs(f.y - ty) > 3) f.y = ty; const vyM = f.scare > 0 ? 1.3 : 0.6; f.vy += (Math.max(-vyM, Math.min(vyM, (ty - f.y) * 2.2)) - f.vy) * Math.min(1, dt * 2.5); f.y += f.vy * dt; if (f.y > top || f.y < low) { f.y = Math.max(low, Math.min(top, f.y)); f.vy *= 0.3; }
            // dekat dasar badan mengikuti kontur (menunduk di turunan, mendongak di tanjakan); pemakan dasar sedikit menunduk
            const slope = Math.atan2(bedT - bedN, hl * 2), nearBed = Math.max(0, Math.min(1, 1 - (f.y - low) / (L * 0.4 + 0.05)));
            let pt = -Math.atan2(f.vy, Math.max(0.15, f.sp)) * 0.8;
            if (f.st === 'graze' && f.y < bed + clr + L * 0.25) pt = slope + 0.45; else pt += (slope - pt) * nearBed;
            f.pitch += (pt - f.pitch) * Math.min(1, dt * 2);
            // batas keras: moncong & ekor tidak boleh di bawah dasar. Bila celah terlalu sempit, badan diangkat.
            {
                const cN = L * (P.dep * 0.35 + 0.02), cT = L * (P.dep * 0.3 + 0.02);
                let sMax = (f.y - bedN - cN) / hl, sMin = -(f.y - bedT - cT) / hl;
                if (sMax < sMin) { const up = (sMin - sMax) * hl * 0.5; f.y += up; sMax += up / hl; sMin -= up / hl; if (f.vy < 0) f.vy = 0; }
                const sp0 = Math.sin(f.pitch), sc = Math.max(Math.max(-0.95, sMin), Math.min(Math.min(0.95, sMax), sp0));
                if (sc !== sp0) f.pitch = Math.asin(sc);
            }
            f.ph += dt * (3 + f.sp * 14 / Math.max(0.4, Math.sqrt(L * 2)) + (f.st === 'rest' ? 0 : 1.5)) * (0.3 + 0.7 * f.ak);
        }
        for (const f of FISH) if (f.respawn) { f.respawn = 0; f.stuck = 0; const g = fishGoal(f.x, f.z, FISH_SP[f.k].min, 30); if (g) { f.x = g[0]; f.z = g[1]; f.y = NaN; f.vy = 0; } }
        _fcnt.fill(0);
        for (const f of FISH) {
            if (f.y !== f.y) continue;
            if (_fcnt[f.k] >= FISH_MAX_MP) continue;
            const m = fishMeshes[f.k], c = _fcnt[f.k]++, ph = m.userData.ph.array, L = f.s * S.fishS;
            _fe.set(f.pitch, Math.PI / 2 - f.h, (f.bd || 0) * -0.35); _fq.setFromEuler(_fe); _s.setScalar(L); _p.set(f.x, f.y, f.z);
            m.setMatrixAt(c, _m.compose(_p, _fq, _s)); const wl2 = WL[gIdx(f.x, f.z)];
            ph[c * 4] = f.ph; ph[c * 4 + 1] = Math.min(1, f.sp * 0.9 + Math.abs(f.turn) * 0.15) * (0.25 + 0.75 * (f.ak === undefined ? 1 : f.ak)) - 0.6 * (1 - (f.ak === undefined ? 1 : f.ak)) * 0.5; ph[c * 4 + 2] = wl2 === wl2 ? Math.max(0, wl2 - f.y) : 0.3; ph[c * 4 + 3] = f.bd || 0;
        }
        fishMeshes.forEach((m, k) => { m.count = _fcnt[k]; m.instanceMatrix.needsUpdate = true; m.userData.ph.needsUpdate = true; });
    }

    /* ---------- kuas sungai ---------- */
    function hAtArr(A, x, z) { const seg = SEG(), size = SIZE(), vn = seg + 1, gx = Math.max(0, Math.min(seg - 1.001, (x / size + 0.5) * seg)), gz = Math.max(0, Math.min(seg - 1.001, (z / size + 0.5) * seg)), i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, o = j * vn + i; return A[o] * (1 - fx) * (1 - fz) + A[o + 1] * fx * (1 - fz) + A[o + vn] * (1 - fx) * fz + A[o + vn + 1] * fx * fz; }
    function riverCarve(a, b, skipSplat) {
        const r = curRiver, seg = SEG(), vn = seg + 1, size = SIZE(), cell = size / seg, Hp = HA(), B0 = beforeH;
        const hw0 = r.hw, D0 = r.D, nat = r.nat, rg = r.rg, aw = a.w || 1, bw = b.w || 1, ext = hw0 * 1.9 * Math.max(aw, bw) * (1 + rg * 0.6);
        const gx0 = Math.max(1, Math.floor((Math.min(a.x, b.x) - ext) / cell + seg / 2)), gx1 = Math.min(seg - 1, Math.ceil((Math.max(a.x, b.x) + ext) / cell + seg / 2));
        const gz0 = Math.max(1, Math.floor((Math.min(a.z, b.z) - ext) / cell + seg / 2)), gz1 = Math.min(seg - 1, Math.ceil((Math.max(a.z, b.z) + ext) / cell + seg / 2));
        if (gx0 > gx1 || gz0 > gz1) return;
        const sx = b.x - a.x, sz = b.z - a.z, sl = sx * sx + sz * sz || 1, sn = Math.sqrt(sl), fx = sx / sn, fz = sz / sn;
        for (let j = gz0; j <= gz1; j++) for (let i = gx0; i <= gx1; i++) {
            const x = (i / seg - 0.5) * size, z = (j / seg - 0.5) * size, s = Math.max(0, Math.min(1, ((x - a.x) * sx + (z - a.z) * sz) / sl));
            const hw = hw0 * (aw + (bw - aw) * s), D = D0 * ((a.d || 1) + ((b.d || 1) - (a.d || 1)) * s), asy = ((a.as || 0) + ((b.as || 0) - (a.as || 0)) * s) * Math.sign((x - a.x) * sz - (z - a.z) * sx);
            const d = Math.hypot(x - a.x - sx * s, z - a.z - sz * s), t = Math.max(0, d / hw * (1 + asy) + (nat ? fbm2(x * 0.16, z * 0.16, 3, 147) * 0.34 * rg + noise2(x * 0.7, z * 0.7, 149) * 0.06 * rg : 0)); if (t >= 1.9) continue;
            const lv = a.lv + (b.lv - a.lv) * s, o = j * vn + i, orig = B0[o];
            const tgt = t < 1 ? lv - D * (1 - t * t) * (0.85 + 0.15 * noise2(x * 0.4, z * 0.4, 131)) : lv + (orig - lv) * sstep(1, 1.9, t) + 0.05 * (1 - sstep(1, 1.9, t));
            if (tgt < Hp[o * 3 + 1]) Hp[o * 3 + 1] = tgt;
            if (t < 1.3) {
                const cur = WL[o];
                if (!r.step) {
                    const same = cur === cur && Math.abs(lv - cur) <= 0.01;
                    WL[o] = lv;
                    if (same) { const m = 1 - Math.min(1, t); WFX[o] += (fx - WFX[o]) * m; WFZ[o] += (fz - WFZ[o]) * m; }
                    else { WFX[o] = fx; WFZ[o] = fz; }
                } else if (cur !== cur || lv < cur - 0.01) {
                    WL[o] = lv; WFX[o] = fx; WFZ[o] = fz;
                } else if (Math.abs(lv - cur) <= 0.01) {
                    const m = 1 - Math.min(1, t); WFX[o] += (fx - WFX[o]) * m; WFZ[o] += (fz - WFZ[o]) * m;
                }
            }
        }
        r.box = growRect(r.box, gx0, gz0, gx1, gz1);
        wlBox = growRect(wlBox, gx0, gz0, gx1, gz1); waterVer++;
        heightTouched = true;
        updateGeom(gx0 - 1, gz0 - 1, gx1 + 1, gz1 + 1);
        if (skipSplat) return;
        const sx0 = Math.max(0, Math.floor(gx0 / seg * SPL)), sx1 = Math.min(SPL - 1, Math.ceil(gx1 / seg * SPL)), sy0 = Math.max(0, Math.floor(gz0 / seg * SPL)), sy1 = Math.min(SPL - 1, Math.ceil(gz1 / seg * SPL));
        jTouch('W', sx0, sy0, sx1, sy1);
        for (let y = sy0; y <= sy1; y++) for (let xx = sx0; xx <= sx1; xx++) {
            const x = sToW(xx + 0.5), z = sToW(y + 0.5), s = Math.max(0, Math.min(1, ((x - a.x) * sx + (z - a.z) * sz) / sl));
            const t = Math.hypot(x - a.x - sx * s, z - a.z - sz * s) / (hw0 * (aw + (bw - aw) * s)) + fbm2(x * 0.3, z * 0.3, 2, 133) * 0.25 + (nat ? fbm2(x * 0.16, z * 0.16, 3, 147) * 0.34 * rg : 0); if (t >= 1.5) continue; const o = (y * SPL + xx) * NL;
            if (t < 0.95) { const L = noise2(x * 0.15, z * 0.15, 135) > -0.2 ? 3 : 2, w = sstep(0.95, 0.6, t); if (w > W[o + L]) addW(o, L, (w - W[o + L]) * 0.6); }
            else {
                const e = t - 0.95, nz = noise2(x * 0.5, z * 0.5, 151), gw = sstep(0.5, 0.08, e + nz * 0.18) * 0.9; if (gw > W[o + 3]) addW(o, 3, (gw - W[o + 3]) * 0.6); // pita kerikil tipis di garis air (memunculkan kerikil 3D)
                const mw = sstep(0.22, 0, e) * sstep(0.05, 0.45, nz) * 0.45; if (mw > W[o + 6]) addW(o, 6, (mw - W[o + 6]) * 0.4);
            }
        }
        writeSplat(sx0, sy0, sx1, sy1);
    }
    function addObj(k, x, z, s, ry, sy) { if (k < 0 || FL[k].length >= PLANTS[k].max) return; const v = 0.85 + Math.random() * 0.3; FL[k].push({ x, z, r: ry === undefined ? Math.random() * 6.283 : ry, s, sy: sy || 0.7 + Math.random() * 0.35, tx: Math.random() * 2 - 1, tz: Math.random() * 2 - 1, v: Math.floor(Math.random() * PLANTS[k].variants), c: [v, v * 0.98, v * 0.95] }); fDirty.add(k); }
    // Batu besar di arus, bibir berbatu di tiap air terjun, lempeng batu di tepian
    function riverRocks(r, p, dx, dz, stepped, step) {
        const [kRock, , kMoss] = ROCK_KS(), hw = r.hw * (p.w || 1), px = -dz, pz = dx;
        const emerge = (x, z, extra) => Math.min(4.5, Math.max(0.7, (p.lv - heightAt(x, z) + extra) / 0.42));
        if (stepped) {
            const n = 2 + Math.floor(Math.random() * 3);
            for (let i = 0; i < n; i++) { const u = (i / Math.max(1, n - 1) * 2 - 1) * 0.8 + (Math.random() - 0.5) * 0.25, x = p.x + px * u * hw, z = p.z + pz * u * hw; addObj(kRock, x, z, emerge(x, z, 0.1 + Math.random() * 0.35) * (0.8 + Math.random() * 0.35)); }
            for (const sd of [-1, 1]) if (Math.random() < 0.8) { const u = sd * (1.05 + Math.random() * 0.25), x = p.x + px * u * hw, z = p.z + pz * u * hw; addObj(kRock, x, z, 1.4 + Math.random() * 1.2 + hw * 0.1, Math.atan2(dx, dz) + (Math.random() - 0.5) * 0.6, 0.38 + Math.random() * 0.2); }
        }
        if (Math.random() < step / (hw * 2.4) * 0.7) {
            const u = (Math.random() * 2 - 1) * 0.85, x = p.x + px * u * hw, z = p.z + pz * u * hw, big = Math.random() < 0.55;
            addObj(Math.random() < 0.25 ? kMoss : kRock, x, z, big ? emerge(x, z, 0.15 + Math.random() * 0.5) : 0.5 + Math.random() * 0.7);
        }
        if (Math.random() < step / (hw * 3) * 0.5) { const sd = Math.random() < 0.5 ? -1 : 1, u = sd * (1 + Math.random() * 0.3), x = p.x + px * u * hw, z = p.z + pz * u * hw; addObj(kRock, x, z, 0.8 + Math.random() * 1.4); }
    }
    function riverAt(px, pz) {
        const r = curRiver; if (!r) return; const P = r.pts, hw = r.hw, step = Math.max(0.5, hw * 0.35), rg = r.rg, seg = SEG(), size = SIZE(), vn = seg + 1, cell = size / seg;
        const surf = (x, z) => { const i = Math.round((x / size + 0.5) * seg), j = Math.round((z / size + 0.5) * seg); const w = i >= 0 && j >= 0 && i <= seg && j <= seg ? wlStart[j * vn + i] : NaN; return w === w ? w + 0.12 : hAtArr(beforeH, x, z); };
        const lvAt = (x, z, dx, dz, wf) => { let m = surf(x, z); for (const u of [-1.1, -0.6, 0.6, 1.1]) m = Math.min(m, surf(x - dz * u * hw * wf, z + dx * u * hw * wf)); return m - 0.12; };
        // Cari ketinggian air eksisting terdekat (dari snapshot wlStart) agar mode ukir air biasa selalu sejajar rata
        const nearWaterLv = (x, z, rad) => {
            const ci = Math.round((x / size + 0.5) * seg), cj = Math.round((z / size + 0.5) * seg);
            if (ci >= 0 && cj >= 0 && ci <= seg && cj <= seg) { const w0 = wlStart[cj * vn + ci]; if (w0 === w0) return w0; }
            const cr = Math.max(1, Math.ceil(rad / cell));
            const i0 = Math.max(0, ci - cr), i1 = Math.min(seg, ci + cr), j0 = Math.max(0, cj - cr), j1 = Math.min(seg, cj + cr);
            let bestD = rad * rad + 1e-6, bestW = NaN;
            for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
                const w = wlStart[j * vn + i]; if (w !== w) continue;
                const wx = (i / seg - 0.5) * size, wz = (j / seg - 0.5) * size, d2 = (wx - x) * (wx - x) + (wz - z) * (wz - z);
                if (d2 < bestD) { bestD = d2; bestW = w; }
            }
            return bestW;
        };
        // mode natural: goresan hanya panduan; alur berkelok di sekitarnya, lebar bernapas, ada lubuk/riam dan penampang asimetris
        const shapeAt = Lr => r.nat ? {
            off: (fbm2(Lr / (hw * 6) + r.ns, 1.7, 2, 141) * 1.3 + fbm2(Lr / (hw * 2.2) + r.ns, 4.1, 2, 142) * 0.35) * hw * rg,
            w: Math.max(0.55, 1 + fbm2(Lr / (hw * 3.5) + r.ns, 5.3, 2, 143) * 0.75 * rg) * Math.min(1, 0.4 + Lr / (hw * 3)),
            d: Math.max(0.5, 1 + fbm2(Lr / (hw * 2.6) + r.ns, 9.2, 2, 145) * 0.9 * rg),
            as: fbm2(Lr / (hw * 4) + r.ns, 13.1, 2, 146) * 0.5 * rg
        } : { off: 0, w: 1, d: 1, as: 0 };
        if (!P.length) {
            r.rx = px; r.rz = pz; r.L = 0; const sh = shapeAt(0);
            let lv0;
            if (!r.step) {
                const wExist = nearWaterLv(px, pz, Math.max(hw * 1.4, cell * 2));
                if (wExist === wExist) { lv0 = wExist; r.fromWater = true; }
                else { lv0 = hAtArr(beforeH, px, pz) - 0.12; r.fromWater = false; }
                r.flatLv = lv0;
            } else {
                lv0 = lvAt(px, pz, 1, 0, sh.w);
            }
            P.push({ x: px, z: pz, lv: lv0, w: sh.w, d: sh.d, as: sh.as });
            return;
        }
        let last = P[P.length - 1]; const dist = Math.hypot(px - r.rx, pz - r.rz); if (dist < step) return;
        const dx = (px - r.rx) / dist, dz = (pz - r.rz) / dist, k = Math.floor(dist / step);
        for (let q = 1; q <= k; q++) {
            r.rx += dx * step; r.rz += dz * step; r.L += step; const sh = shapeAt(r.L);
            const x = r.rx - dz * sh.off, z = r.rz + dx * sh.off;
            let lvN, stepped = false;
            if (!r.step) {
                // Mode ukir air biasa: permukaan atas air selalu datar sejajar (tidak turun/terasiring).
                // Jika mulai dari darat lalu menyentuh air eksisting, samakan ketinggian seluruh goresan dengan air eksisting.
                if (!r.fromWater) {
                    const wHit = nearWaterLv(x, z, hw * sh.w * 1.15);
                    if (wHit === wHit && Math.abs(wHit - r.flatLv) <= 3.0 && wHit <= hAtArr(beforeH, P[0].x, P[0].z) + 0.35) {
                        r.flatLv = wHit; r.fromWater = true;
                        if (r.box) {
                            const Hp = HA(), [bx0, bz0, bx1, bz1] = r.box;
                            for (let jj = bz0; jj <= bz1; jj++) for (let ii = bx0; ii <= bx1; ii++) {
                                const oo = jj * vn + ii;
                                Hp[oo * 3 + 1] = beforeH[oo]; WL[oo] = wlStart[oo]; WFX[oo] = r.wfx0[oo]; WFZ[oo] = r.wfz0[oo];
                            }
                            updateGeom(bx0 - 1, bz0 - 1, bx1 + 1, bz1 + 1);
                        }
                        for (let m = 0; m < P.length; m++) P[m].lv = r.flatLv;
                        for (let m = 1; m < P.length; m++) riverCarve(P[m - 1], P[m], true);
                        last = P[P.length - 1];
                    }
                }
                lvN = r.flatLv;
            } else {
                const base = lvAt(x, z, dx, dz, sh.w);
                if (r.nl === undefined) r.nl = last.lv;
                r.nl = Math.max(Math.min(r.nl - 0.045 * step, base), base - 6);
                lvN = r.nl;
                // undakan: permukaan tetap datar (kolam) lalu turun satu tingkat penuh (air terjun kecil)
                if (r.q0 === undefined) { r.q0 = P[0].lv; r.pool = P[0].lv; }
                const qv = Math.floor((lvN - r.q0) / r.sh) * r.sh + r.q0 + r.sh; if (qv < r.pool - 0.01) { stepped = r.pool - qv > 0.2; r.pool = qv; } lvN = Math.min(r.pool, base);
            }
            const p = { x, z, lv: lvN, w: sh.w, d: sh.d, as: sh.as };
            if (P.length === 1 && r.step) P[0].lv = Math.max(P[0].lv, p.lv);
            P.push(p); riverCarve(last, p); last = p;
            if (r.rocks) riverRocks(r, p, dx, dz, stepped, step);
        }
        if (performance.now() - waterT > 150) buildWater();
    }

    /* ---------- "Terrain berbukit" pintar: sungai, pahatan & pohon dipertahankan; bukit tumbuh di sekitarnya ---------- */
    function blurF(src, r, V) {
        const N = V * V, a = new Float32Array(N), b = new Float32Array(N);
        for (let j = 0; j < V; j++) { let s = 0; const row = j * V; for (let i = -r; i <= r; i++) s += src[row + Math.min(V - 1, Math.max(0, i))]; for (let i = 0; i < V; i++) { a[row + i] = s / (2 * r + 1); s += src[row + Math.min(V - 1, i + r + 1)] - src[row + Math.max(0, i - r)]; } }
        for (let i = 0; i < V; i++) { let s = 0; for (let j = -r; j <= r; j++) s += a[Math.min(V - 1, Math.max(0, j)) * V + i]; for (let j = 0; j < V; j++) { b[j * V + i] = s / (2 * r + 1); s += a[Math.min(V - 1, j + r + 1) * V + i] - a[Math.max(0, j - r) * V + i]; } }
        return b;
    }
    function smartHills() {
        ensureWL();
        const seg = SEG(), V = seg + 1, N = V * V, size = SIZE(), cell = size / seg;
        const old = heightsCopy(), userD = new Float32Array(N); for (let o = 0; o < N; o++) userD[o] = old[o] - genBase[o];
        seed = (seed * 7 + 13) % 997; genHeight(); const G = heightsCopy(); setHeights(old);
        const style = Math.random(), amp = 0.55 + style * 0.6; for (let o = 0; o < N; o++) G[o] *= amp;
        // jarak ke air + level air terdekat (chamfer transform yang membawa level)
        const WD = new Float32Array(N).fill(1e6), LN = new Float32Array(N); let anyW = false;
        for (let o = 0; o < N; o++) if (WL[o] === WL[o]) { WD[o] = 0; LN[o] = WL[o]; anyW = true; }
        if (anyW) {
            const rel = (o, q, c) => { if (WD[q] + c < WD[o]) { WD[o] = WD[q] + c; LN[o] = LN[q]; } };
            for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) { const o = j * V + i; if (i) rel(o, o - 1, 1); if (j) { rel(o, o - V, 1); if (i) rel(o, o - V - 1, 1.414); if (i < V - 1) rel(o, o - V + 1, 1.414); } }
            for (let j = V - 1; j >= 0; j--) for (let i = V - 1; i >= 0; i--) { const o = j * V + i; if (i < V - 1) rel(o, o + 1, 1); if (j < V - 1) { rel(o, o + V, 1); if (i < V - 1) rel(o, o + V + 1, 1.414); if (i) rel(o, o + V - 1, 1.414); } }
        }
        let gmin = 1e9; for (let o = 0; o < N; o++) gmin = Math.min(gmin, G[o]);
        const nb = new Float32Array(N);
        for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
            const o = j * V + i; let b = G[o];
            if (anyW) { // sungai duduk di dasar lembah: tepian tetap, bukit naik halus menjauhi air
                const d = WD[o] * cell, m = sstep(3, 26, d), x = (i / seg - 0.5) * size, z = (j / seg - 0.5) * size;
                const far = LN[o] + 0.35 + (G[o] - gmin) * sstep(5, 45, d) + Math.min(d, 60) * (0.05 + 0.04 * fbm2(x / 60, z / 60, 2, seed + 7));
                b = genBase[o] * (1 - m) + far * m;
            }
            nb[o] = b;
        }
        // pohon tetap berdiri di tanah landai
        const CA = new Float32Array(N);
        PLANTS.forEach((P, k) => {
            if (!P.tree && !P.stamp) return;
            for (const it of FL[k]) {
                const gi = (it.x / size + 0.5) * seg, gj = (it.z / size + 0.5) * seg, rc = (2.5 + 2.5 * it.s) / cell;
                for (let j = Math.max(0, Math.floor(gj - rc)); j <= Math.min(seg, Math.ceil(gj + rc)); j++) for (let i = Math.max(0, Math.floor(gi - rc)); i <= Math.min(seg, Math.ceil(gi + rc)); i++) { const d = Math.hypot(i - gi, j - gj) / rc; if (d < 1) CA[j * V + i] = Math.max(CA[j * V + i], 1 - d * d); }
            }
        });
        const sm = blurF(blurF(nb, 6, V), 6, V); for (let o = 0; o < N; o++) nb[o] += (sm[o] - nb[o]) * CA[o] * 0.85;
        // erosi termal ringan: lereng mengendap ke sudut alami (hanya bagian hasil generate)
        const talus = 0.55 * cell;
        for (let it = 0; it < 14; it++) for (let j = 1; j < seg; j++) for (let i = 1; i < seg; i++) {
            const o = j * V + i; for (const q of [o + 1, o + V]) { const dh = nb[o] - nb[q]; if (Math.abs(dh) > talus) { const mv = (Math.abs(dh) - talus) * 0.22 * Math.sign(dh) * (1 - Math.max(CA[o], CA[q]) * 0.5); nb[o] -= mv; nb[q] += mv; } }
        }
        if (anyW) for (let o = 0; o < N; o++) { const m = sstep(3, 26, WD[o] * cell); nb[o] = genBase[o] + (nb[o] - genBase[o]) * m; if (WD[o] * cell < 30 && nb[o] < LN[o] + 0.2 && m > 0) nb[o] = Math.max(nb[o], LN[o] + 0.2 * m); }
        const H = new Float32Array(N);
        for (let o = 0; o < N; o++) { H[o] = nb[o] + userD[o]; genBase[o] = nb[o]; }
        setHeights(H); gbVer++;
    }

    /* ---------- riwayat & simpan untuk air sungai ---------- */
    let waterSnap = null, waterSnapVer = -1, gbSnap = null, gbSnapVer = -1;
    TP.captureWater = function () {
        ensureWL();
        if (waterSnapVer !== waterVer) {
            waterSnapVer = waterVer; waterSnap = null;
            if (wlBox) {
                const [i0, j0, i1, j1] = wlBox, w = i1 - i0 + 1, h = j1 - j0 + 1, L = new Float32Array(w * h), X = new Float32Array(w * h), Z = new Float32Array(w * h);
                for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const o = (j + j0) * VNW + i + i0, k = j * w + i; L[k] = WL[o]; X[k] = WFX[o]; Z[k] = WFZ[o]; }
                waterSnap = { vn: VNW, box: wlBox.slice(), L, X, Z };
            }
        }
        if (gbSnapVer !== gbVer) {
            gbSnapVer = gbVer; gbSnap = null;
            for (let o = 0; o < genBase.length; o++) if (genBase[o]) { gbSnap = { vn: VNW, a: genBase.slice() }; break; }
        }
        return { w: waterSnap, gb: gbSnap };
    };
    function applyWaterSnap(s) {
        ensureWL();
        WL.fill(NaN); WFX.fill(0); WFZ.fill(0); wlBox = null; genBase.fill(0);
        const w = s && s.w;
        if (w && w.vn === VNW) {
            const [i0, j0, i1, j1] = w.box, bw = i1 - i0 + 1, bh = j1 - j0 + 1;
            for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { const o = (j + j0) * VNW + i + i0, k = j * bw + i; WL[o] = w.L[k]; WFX[o] = w.X[k]; WFZ[o] = w.Z[k]; }
            wlBox = w.box.slice();
        }
        if (s && s.gb && s.gb.vn === VNW) genBase.set(s.gb.a);
        waterVer++; gbVer++;
        // keadaan yang dipulihkan = snapshot itu sendiri: dipakai ulang tanpa menyalin
        waterSnap = w && w.vn === VNW ? w : null; waterSnapVer = waterVer;
        gbSnap = s && s.gb && s.gb.vn === VNW ? s.gb : null; gbSnapVer = gbVer;
    }
    function serializeWater() {
        ensureWL();
        const out = { water: null, gb: null };
        if (wlBox) {
            const [i0, j0, i1, j1] = wlBox, w = i1 - i0 + 1, h = j1 - j0 + 1, L = new Float32Array(w * h), F = new Int8Array(w * h * 2);
            for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const o = (j + j0) * VNW + i + i0, k = j * w + i; L[k] = WL[o]; F[k * 2] = Math.round(Math.max(-1, Math.min(1, WFX[o])) * 127); F[k * 2 + 1] = Math.round(Math.max(-1, Math.min(1, WFZ[o])) * 127); }
            out.water = { vn: VNW, box: wlBox.slice(), L: pack(new Uint8Array(L.buffer), 4), F: pack(new Uint8Array(F.buffer), 2) };
        }
        let anyG = false; for (let o = 0; o < genBase.length; o++) if (genBase[o]) { anyG = true; break; }
        if (anyG) { const q = new Int16Array(genBase.length); for (let o = 0; o < q.length; o++) q[o] = Math.max(-32767, Math.min(32767, Math.round(genBase[o] * 100))); out.gb = { vn: VNW, a: pack(new Uint8Array(q.buffer), 2) }; }
        return out;
    }
    function loadWater(data) {
        ensureWL();
        WL.fill(NaN); WFX.fill(0); WFZ.fill(0); wlBox = null; genBase.fill(0);
        const wd = data && data.water;
        if (wd && wd.vn === VNW && Array.isArray(wd.box)) {
            const [i0, j0, i1, j1] = wd.box, bw = i1 - i0 + 1, bh = j1 - j0 + 1, Lb = unpack(wd.L), Fb = unpack(wd.F);
            if (Lb && Fb && Lb.length === bw * bh * 4 && Fb.length === bw * bh * 2 && i0 >= 0 && j0 >= 0 && i1 < VNW && j1 < VNW) {
                const L = new Float32Array(Lb.buffer.slice(Lb.byteOffset, Lb.byteOffset + Lb.length)), F = new Int8Array(Fb.buffer.slice(Fb.byteOffset, Fb.byteOffset + Fb.length));
                for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { const o = (j + j0) * VNW + i + i0, k = j * bw + i; WL[o] = L[k]; WFX[o] = F[k * 2] / 127; WFZ[o] = F[k * 2 + 1] / 127; }
                wlBox = wd.box.slice();
            }
        }
        const gd = data && data.gb;
        if (gd && gd.vn === VNW) { const b = unpack(gd.a); if (b && b.length === genBase.length * 2) { const q = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); for (let o = 0; o < q.length; o++) genBase[o] = q[o] / 100; } }
        waterVer++; gbVer++;
    }

    /* ---------- riwayat (menyatu dengan undo/redo Pandora) ----------
     * Tinggi tanah & daftar tanaman ikut snapshot Pandora (captureStateSnapshot).
     * Splat, jejak roda & mask dicatat per tile 64x64: sebelum tile pertama kali diubah dalam satu sapuan,
     * isinya disalin; di akhir hanya tile yang benar-benar berubah yang disimpan (sebelum & sesudah).
     * Tile yang masih kosong (nilai bawaan) tidak disalin sama sekali, jadi map tanpa lukisan tidak
     * memakan memori undo. Catatan ditempel ke snapshot Pandora (lihat history.js). */
    const TILE = 64;
    const STORES = {
        W: { arr: () => W, size: SPL, ch: NL, q: true, def: 0 },
        R: { arr: () => RM, size: RUT, ch: 1, def: 128 },
        M0: { arr: () => OM[0], size: SPL, ch: 1, def: 0 },
        M1: { arr: () => OM[1], size: SPL, ch: 1, def: 0 },
        M2: { arr: () => OM[2], size: SPL, ch: 1, def: 0 }
    };
    // Salinan satu tile (W dikuantisasi 16 bit). null = seluruh tile bernilai bawaan.
    function copyTile(st, key) {
        const n = st.size / TILE, tx = key % n, ty = (key / n) | 0, a = st.arr(), row = TILE * st.ch;
        const out = st.q ? new Uint16Array(TILE * row) : new Uint8Array(TILE * row);
        let any = false;
        for (let y = 0; y < TILE; y++) {
            const src = ((ty * TILE + y) * st.size + tx * TILE) * st.ch, o = y * row;
            if (st.q) { for (let i = 0; i < row; i++) { const v = a[src + i]; if (v !== 0) any = true; out[o + i] = Math.round((v < 0 ? 0 : v > 1 ? 1 : v) * 65535); } }
            else { for (let i = 0; i < row; i++) { const v = a[src + i]; if (v !== st.def) any = true; out[o + i] = v; } }
        }
        return any ? out : null;
    }
    function writeTile(st, key, data) {
        const n = st.size / TILE, tx = key % n, ty = (key / n) | 0, a = st.arr(), row = TILE * st.ch;
        for (let y = 0; y < TILE; y++) {
            const dst = ((ty * TILE + y) * st.size + tx * TILE) * st.ch, o = y * row;
            if (!data) a.fill(st.def, dst, dst + row);
            else if (st.q) for (let i = 0; i < row; i++) a[dst + i] = data[o + i] / 65535;
            else a.set(data.subarray(o, o + row), dst);
        }
        return [tx * TILE, ty * TILE, tx * TILE + TILE - 1, ty * TILE + TILE - 1];
    }
    const sameTile = (a, b) => { if (a === b) return true; if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
    let jr = null; // jurnal sapuan aktif: { W: Map(key -> salinan sebelum), R: ..., M0..M2 }
    function jBegin() { return { W: new Map(), R: new Map(), M0: new Map(), M1: new Map(), M2: new Map() }; }
    // Catat tile yang akan diubah (koordinat texel inklusif pada array itu)
    function jTouch(name, x0, y0, x1, y1) {
        if (!jr) return;
        const st = STORES[name], n = st.size / TILE, m = jr[name];
        const tx0 = Math.max(0, Math.floor(x0 / TILE)), tx1 = Math.min(n - 1, Math.floor(x1 / TILE)), ty0 = Math.max(0, Math.floor(y0 / TILE)), ty1 = Math.min(n - 1, Math.floor(y1 / TILE));
        for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) { const key = ty * n + tx; if (!m.has(key)) m.set(key, copyTile(st, key)); }
    }
    function jTouchAll() { for (const name in STORES) { const s = STORES[name].size - 1; jTouch(name, 0, 0, s, s); } }
    function jEnd(j) {
        const parts = [];
        for (const name in STORES) for (const [key, b] of j[name]) { const a = copyTile(STORES[name], key); if (!sameTile(a, b)) parts.push({ s: name, key, b, a }); }
        return parts.length ? { t: 'tiles', parts } : null;
    }
    function attachRec(rec) {
        if (!rec || typeof undoStack === 'undefined' || !undoStack.length) return;
        const top = undoStack[undoStack.length - 1];
        top.terraRec = rec; top.terraSide = 'before';
    }
    TP.applyRec = function (rec, side) {
        if (!rec || rec.t !== 'tiles') return;
        const back = side !== 'after';
        let masks = false;
        for (const p of rec.parts) {
            const r = writeTile(STORES[p.s], p.key, back ? p.b : p.a);
            if (p.s === 'W') writeSplat(r[0], r[1], r[2], r[3]);
            else if (p.s === 'R') { rutDirty = true; rutRect = growRect(rutRect, r[0], r[1], r[2], r[3]); }
            else masks = true;
        }
        if (masks) placeGrass();
    };
    TP.captureFoliage = () => FL.map(l => l.slice());
    // Dipanggil applyState (history.js) setelah tinggi tanah Pandora dipulihkan
    TP.applyHistory = function (state) {
        if (state.terraFoliage) FL.forEach((l, k) => { l.length = 0; if (state.terraFoliage[k]) l.push(...state.terraFoliage[k]); });
        if (state.terraRec) TP.applyRec(state.terraRec, state.terraSide);
        if (state.terraWater !== undefined) applyWaterSnap(state.terraWater);
        if (state.terraLines) setLines(state.terraLines);
        colDirty = true; rebuildAllPlants(); placeGrass();
        if (state.terraWater !== undefined) buildWater();
    };
    TP.historyBytes = function () { // diagnosa: memori yang dipakai catatan undo terra
        let s = 0; const add = st => { if (st && st.terraRec) st.terraRec.parts.forEach(p => { s += (p.a ? p.a.byteLength : 0) + (p.b ? p.b.byteLength : 0); }); };
        if (typeof undoStack !== 'undefined') undoStack.forEach(add);
        if (typeof redoStack !== 'undefined') redoStack.forEach(add);
        return s;
    };
    let beforeF = null, flatH = 0;
    function strokeStart() {
        lastTire = null; heightTouched = false; maskTouched = false;
        S.strokeSeed = Math.random() * 100;
        S.size = brushSize(); S.strength = brushStrength();
        if (typeof saveState === 'function') saveState();
        const mode = TP.activeMode();
        jr = jBegin();
        beforeF = mode === 'foliage' ? FL.map(l => l.slice()) : null;
        if (mode === 'sculpt') {
            flatH = hit ? hit.y : 0;
            if (S.tool === 'river') {
                ensureWL(); beforeH = heightsCopy(); wlStart = WL.slice();
                curRiver = {
                    step: chk('tp-rv-step', false), rocks: chk('tp-rv-rock', true), sh: 0.55 + S.rough * 0.5, nat: S.shape !== 'round', rg: 0.45 + S.rough * 0.8, ns: Math.random() * 100, pts: [],
                    hw: S.size * 0.55, D: Math.min(2.6, Math.max(0.45, S.size * 0.55 * 0.42)) * (0.55 + S.strength * 0.9),
                    wfx0: WFX.slice(), wfz0: WFZ.slice(), box: null
                };
            }
        }
    }
    function strokeEnd() {
        if (!painting) return;
        painting = false;
        const mode = lastStrokeMode;
        const rec = jr ? jEnd(jr) : null;
        jr = null;
        let changed = !!rec || heightTouched;
        if (beforeF && FL.some((l, k) => l.length !== beforeF[k].length || l.some((v, i) => v !== beforeF[k][i]))) changed = true;
        attachRec(rec);
        // Sapuan tanpa perubahan: buang snapshot undo yang diambil saat mulai
        if (!changed && typeof undoStack !== 'undefined' && undoStack.length) undoStack.pop();
        beforeF = null; lastTire = null;
        const wasRiver = !!curRiver;
        curRiver = null; wlStart = null; beforeH = null;
        if (mode === 'sculpt' && heightTouched) { if (fDirty.size) fDirty.clear(); afterHeightChange(); }
        else { if (fDirty.size) { for (const k of fDirty) rebuildPlants(k); fDirty.clear(); } placeGrass(); }
        if (wasRiver && !heightTouched) buildWater();
        if (mode === 'foliage' && wlBox) setTimeout(buildWater, 0); // busa mengikuti batu yang baru ditanam / dihapus
        heightTouched = false;
        if (typeof updateToolControlsState === 'function') updateToolControlsState();
    }
    // Perubahan besar (isi penuh, isi otomatis, kanvas kosong, terrain baru): satu langkah undo
    function bigChange(fn, label, withHeights) {
        if (typeof saveState === 'function') saveState();
        const j = jBegin(); jr = j; jTouchAll(); jr = null;
        fn();
        attachRec(jEnd(j));
        if (withHeights) afterHeightChange(); else placeGrass();
        toast(label);
    }

    /* ---------- simpan / muat map ---------- */
    const hasFflate = () => typeof fflate !== 'undefined' && fflate.deflateSync && fflate.inflateSync;
    function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
    function unb64(str) { const s = atob(str), u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i); return u8; }
    // Selisih terhadap texel sebelumnya (stride = jumlah kanal) membuat data halus jauh lebih kecil setelah deflate
    function deltaEnc(a, st) { const d = new Uint8Array(a.length); for (let i = 0; i < a.length; i++) d[i] = i < st ? a[i] : (a[i] - a[i - st]) & 255; return d; }
    function deltaDec(d, st) { const a = new Uint8Array(d.length); for (let i = 0; i < d.length; i++) a[i] = i < st ? d[i] : (d[i] + a[i - st]) & 255; return a; }
    // Format: "<jenis>:<base64>", jenis = z (deflate), r (mentah), zd<stride> (selisih + deflate)
    function pack(u8, st) {
        if (!hasFflate()) return 'r:' + b64(u8);
        return st ? 'zd' + st + ':' + b64(fflate.deflateSync(deltaEnc(u8, st), { level: 6 })) : 'z:' + b64(fflate.deflateSync(u8, { level: 6 }));
    }
    function unpack(str) {
        if (!str) return null;
        const c = str.indexOf(':'), kind = str.slice(0, c), raw = unb64(str.slice(c + 1));
        if (kind === 'r') return raw;
        if (!hasFflate()) return null;
        if (kind === 'z') return fflate.inflateSync(raw);
        if (kind.startsWith('zd')) return deltaDec(fflate.inflateSync(raw), parseInt(kind.slice(2), 10) || 1);
        return null;
    }
    const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
    TP.serialize = function () {
        let anyW = false; for (let i = 0; i < W.length; i++) if (W[i] > 0.002) { anyW = true; break; }
        let anyR = false; for (let i = 0; i < RM.length; i++) if (RM[i] !== 128) { anyR = true; break; }
        const masks = OM.map(m => { for (let i = 0; i < m.length; i++) if (m[i]) return pack(m, 1); return null; });
        let splat = null;
        if (anyW) { const q = new Uint8Array(SPL * SPL * NL); for (let i = 0; i < W.length; i++) q[i] = Math.round(Math.min(1, Math.max(0, W[i])) * 255); splat = pack(q, NL); }
        const plants = {}, plantsAuto = {}, plantsTone = {};
        PLANTS.forEach((P, k) => {
            if (!FL[k].length) return;
            const a = []; let au = '', anyAu = false, tn = '', anyTn = false;
            FL[k].forEach(it => { tn += (it.lc || 0); if (it.lc) anyTn = true; a.push(r2(it.x), r2(it.z), r2(it.r), r3(it.s), r3(it.sy), r2(it.tx), r2(it.tz), it.v | 0, r3(it.c[0]), r3(it.c[1]), r3(it.c[2])); au += it.auto ? '1' : '0'; if (it.auto) anyAu = true; });
            plants[P.id] = a;
            if (anyAu) plantsAuto[P.id] = au; // tanaman hasil "Isi otomatis" (diganti saat isi otomatis diulang)
            if (anyTn) plantsTone[P.id] = tn; // warna daun per pohon (0 hijau, 1 kuning, 2 merah, 3 pink)
        });
        const layers = LAYERS.map(l => [l.scale, l.n]);
        const wat = serializeWater();
        const isDefault = !anyW && !anyR && masks.every(m => !m) && !Object.keys(plants).length && !wat.water && !wat.gb && !CLINES.length;
        if (isDefault) return null;
        return { v: 1, spl: SPL, nl: NL, splat, rut: anyR ? pack(RM, 1) : null, rutN: RUT, masks, plants, plantsAuto, plantsTone, layers, water: wat.water, gb: wat.gb, cl: CLINES.map(l => l.p.map(r2)), look: { hblend: S.hblend, nmul: S.nmul, macro: S.macro, gdens: S.gdens, gh: S.gh, grng: S.grng, bugD: S.bugD, fishOn: S.fishOn, fishD: S.fishD, fishCfg: S.fishCfg ? JSON.parse(JSON.stringify(S.fishCfg)) : undefined } };
    };
    function resetAll() {
        W.fill(0); RM.fill(128); OM.forEach(m => m.fill(0)); FL.forEach(l => { l.length = 0; }); setLines(null); colDirty = true;
        loadWater(null); FISH.length = 0;
        writeSplat(); rutDirty = true; rutRect = null;
    }
    TP.load = function (data) {
        resetAll();
        if (data && data.v === 1) {
            try {
                if (data.splat && data.spl === SPL) {
                    const q = unpack(data.splat), nl = +data.nl || 9;
                    if (q && nl === NL && q.length === W.length) for (let i = 0; i < W.length; i++) W[i] = q[i] / 255;
                    else if (q && nl < NL && q.length === SPL * SPL * nl) for (let p = 0; p < SPL * SPL; p++) for (let c = 0; c < nl; c++) W[p * NL + c] = q[p * nl + c] / 255; // map lama (9 layer): layer baru (Lumut) kosong
                }
                if (data.rut && data.rutN === RUT) { const r = unpack(data.rut); if (r && r.length === RM.length) RM.set(r); }
                if (Array.isArray(data.masks)) data.masks.forEach((m, i) => { if (m && OM[i]) { const u = unpack(m); if (u && u.length === OM[i].length) OM[i].set(u); } });
                if (data.plants) PLANTS.forEach((P, k) => {
                    const a = data.plants[P.id]; if (!Array.isArray(a)) return;
                    const au = data.plantsAuto && typeof data.plantsAuto[P.id] === 'string' ? data.plantsAuto[P.id] : '';
                    const tn = data.plantsTone && typeof data.plantsTone[P.id] === 'string' ? data.plantsTone[P.id] : '';
                    for (let i = 0; i + 10 < a.length; i += 11) { const it = { x: a[i], z: a[i + 1], r: a[i + 2], s: a[i + 3], sy: a[i + 4], tx: a[i + 5], tz: a[i + 6], v: a[i + 7], c: [a[i + 8], a[i + 9], a[i + 10]] }; if (au[i / 11] === '1') it.auto = 1; const lc = +tn[i / 11] || 0; if (lc) it.lc = Math.min(3, lc); FL[k].push(it); }
                });
                if (Array.isArray(data.layers)) data.layers.forEach((l, i) => { if (LAYERS[i] && Array.isArray(l)) { LAYERS[i].scale = +l[0] || LAYERS[i].scale; LAYERS[i].n = Number.isFinite(+l[1]) ? +l[1] : LAYERS[i].n; } });
                else LAYERS.forEach((l, i) => { l.scale = LAYER_DEFAULTS[i][0]; l.n = LAYER_DEFAULTS[i][1]; });
                if (data.look) ['hblend', 'nmul', 'macro', 'gdens', 'gh', 'grng', 'bugD', 'fishD'].forEach(k => { if (Number.isFinite(+data.look[k])) S[k] = +data.look[k]; });
                // pengaturan ikan per jenis: map lama tanpa data ini memakai bawaan (semua jenis, populasi sesuai kelangkaan)
                S.fishCfg = {};
                if (data.look && data.look.fishCfg && typeof data.look.fishCfg === 'object') Object.keys(data.look.fishCfg).forEach(n => {
                    const c = data.look.fishCfg[n]; if (!c || !FISH_LABEL[n]) return;
                    S.fishCfg[n] = { on: c.on !== false, n: Math.max(0, Math.min(30, Math.round(+c.n) || 0)), size: Math.max(0.5, Math.min(2, +c.size || 1)) };
                });
                if (data.look && typeof data.look.fishOn === 'boolean') S.fishOn = data.look.fishOn;
                if (Array.isArray(data.cl)) setLines(data.cl);
                loadWater(data);
            } catch (err) { console.warn('Terra Paint: data landscape map tidak bisa dibaca', err); resetAll(); }
        } else {
            LAYERS.forEach((l, i) => { l.scale = LAYER_DEFAULTS[i][0]; l.n = LAYER_DEFAULTS[i][1]; });
        }
        TU.uScale.value = LAYERS.map(l => l.scale); TU.uNStr.value = LAYERS.map(l => l.n);
        TU.uHB.value = S.hblend; TU.uNMul.value = S.nmul; TU.uMacro.value = S.macro;
        writeSplat(); rutDirty = true; rutRect = null;
        if (TP.ready) { rebuildAllPlants(); placeGrass(); buildWater(); }
        if (ui) ui.refresh();
    };
    // Memuat map: seluruh state terra lama bisa dikembalikan dengan undo
    TP.beginMapLoad = () => { const j = jBegin(); jr = j; jTouchAll(); jr = null; return j; };
    TP.endMapLoad = (j) => { if (j) attachRec(jEnd(j)); };

    /* ---------- input (fase capture: kuas Terra mendahului kuas lama & OrbitControls) ---------- */
    TP.activeMode = function () {
        if (!TP.enabled) return 'off';
        if (S.mode === 'paint' || S.mode === 'foliage' || S.mode === 'line') return S.mode;
        const sel = document.getElementById('select-terrain-mode');
        if (sel && TERRA_SCULPT_TOOLS[sel.value]) return 'sculpt';
        return 'off';
    };
    TP.isActive = () => TP.activeMode() !== 'off' && !(typeof isPlayMode !== 'undefined' && isPlayMode);
    let lastStrokeMode = 'off', strokeBaseInv = false;
    const touches = new Set();
    function onDown(e) {
        if (!TP.isActive() || !TP.ready) return;
        if (e.target !== renderer.domElement) return;
        if (e.pointerType === 'touch') { touches.add(e.pointerId); if (touches.size > 1) { if (painting) strokeEnd(); return; } }
        if ((e.button !== 0 && e.button !== 2) || e.altKey) return;
        updateHit(e);
        e.stopPropagation(); e.preventDefault();
        if (!hit) return;
        if (TP.activeMode() === 'line') { // garis collision: kiri = tambah titik, kanan = selesai / hapus garis terdekat
            if (e.button === 2) { if (clDraft) lineFinish(); else lineDeleteNear(hit.x, hit.z); }
            else lineAddPoint(hit.x, hit.z);
            return;
        }
        const sel = document.getElementById('select-terrain-mode');
        lastStrokeMode = TP.activeMode();
        // "Turunkan" = alat naik/turun yang dibalik; klik kanan juga membalik (hapus / turunkan)
        strokeBaseInv = false;
        if (lastStrokeMode === 'sculpt') { S.tool = sel.value === 'lower' ? 'raise' : sel.value; strokeBaseInv = sel.value === 'lower'; }
        strokeRight = e.button === 2;
        painting = true; lastPtr = e; strokeStart();
        if (renderer.domElement.setPointerCapture && e.pointerId !== undefined) { try { renderer.domElement.setPointerCapture(e.pointerId); } catch (err) { /* abaikan */ } }
    }
    function onMouseDown(e) {
        if (!TP.isActive() || e.target !== renderer.domElement || e.altKey) return;
        if (e.button === 0 || e.button === 2) e.stopPropagation();
    }
    function onMove(e) {
        lastPtr = e;
        shiftDown = e.shiftKey;
        if (TP.isActive() && e.target === renderer.domElement && !painting) updateHit(e);
    }
    function onUp(e) { touches.delete(e.pointerId); if (painting) strokeEnd(); }
    // OrbitControls juga mendengar touchstart: satu jari = kuas, dua jari tetap untuk kamera
    function onTouchStart(e) {
        if (!TP.isActive() || e.target !== renderer.domElement) return;
        if (e.touches && e.touches.length === 1) e.stopPropagation();
    }
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    renderer.domElement.addEventListener('pointerleave', () => { if (!painting) hit = null; });
    window.addEventListener('keydown', e => {
        shiftDown = e.shiftKey;
        if (!TP.isActive()) return;
        const t = e.target;
        if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable || (t.tagName === 'INPUT' && t.type !== 'checkbox' && t.type !== 'range'))) return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const el = document.getElementById('slider-sculpt-radius');
        if ((e.key === '[' || e.key === ']') && el) {
            const v = e.key === '[' ? Math.max(+el.min || 0.5, brushSize() / 1.15) : Math.min(+el.max || 150, brushSize() * 1.15);
            el.value = v; el.dispatchEvent(new Event('input')); e.preventDefault();
        }
        if (S.mode === 'paint' && /^[0-9]$/.test(e.key)) { selectLayer(e.key === '0' ? 9 : +e.key - 1); e.preventDefault(); }
        if (S.mode === 'line') {
            if (e.key === 'Enter') { lineFinish(); e.preventDefault(); }
            else if (e.key === 'Escape' && clDraft) { clDraft = null; clPreview = null; clVer++; e.preventDefault(); e.stopPropagation(); }
            else if (e.key === 'Backspace' && clDraft) { TP.undoLinePoint(); e.preventDefault(); }
        }
    }, true);
    window.addEventListener('keyup', e => { shiftDown = e.shiftKey; }, true);
    window.addEventListener('blur', () => { shiftDown = false; if (painting) strokeEnd(); });


    /* ---------- COLLISION: batang pohon (presisi dari geometri) & garis collision buatan ----------
     * Batang: tiap varian pohon diiris di setinggi badan (0.35-1.6 m lokal); titik kulit batang dikelompokkan jadi
     * lingkaran per batang (birch/bambu berbatang banyak ikut terpisah), lalu ditransformasi ke dunia per pohon
     * (posisi, rotasi Y, skala). Garis: polyline yang digambar di editor; pemain tidak bisa melewatinya. */
    function trunkCircles(k, v) {
        const P = PLANTS[k]; P._trunk = P._trunk || [];
        if (P._trunk[v]) return P._trunk[v];
        const ms = plantMeshes(k), geo = ms[v % ms.length].geometry, pa = geo.attributes.position, lf = geo.attributes.aLeaf, pts = [];
        for (let i = 0; i < pa.count; i += 1) { if (lf && lf.getX(i) > 0.5) continue; const y = pa.getY(i); if (y < 0.35 || y > 1.6) continue; const x = pa.getX(i), z = pa.getZ(i); if (x * x + z * z > 4) continue; pts.push(x, z); }
        const cl = []; // pengelompokan rakus: titik bergabung ke kelompok terdekat (<= 0.16 m dari pusatnya)
        for (let i = 0; i < pts.length; i += 2) {
            const x = pts[i], z = pts[i + 1]; let best = null, bd = 0.16 * 0.16 + 0.0001;
            for (const c of cl) { const dx = c.sx / c.n - x, dz = c.sz / c.n - z, d = dx * dx + dz * dz; if (d < bd) { bd = d; best = c; } }
            if (!best) { best = { sx: 0, sz: 0, n: 0, p: [] }; cl.push(best); }
            best.sx += x; best.sz += z; best.n++; best.p.push(x, z);
        }
        const out = [];
        for (const c of cl) {
            if (c.n < 6) continue; const cx = c.sx / c.n, cz = c.sz / c.n; let r = 0;
            for (let i = 0; i < c.p.length; i += 2) r = Math.max(r, Math.hypot(c.p[i] - cx, c.p[i + 1] - cz));
            if (r < 0.025) continue; out.push(cx, cz, r);
        }
        P._trunk[v] = out; return out;
    }
    let colGrid = null, colDirty = true; const COL_CELL = 4;
    const colKey = (ix, iz) => ix * 73856093 ^ iz * 19349663;
    /* ---------- Batu: bentuk penampang asli setinggi badan ----------
     * Tiap batu (batu, batu berlumut, tebing, pecahan) diubah ke dunia persis seperti saat dirender (posisi, miring,
     * rotasi, skala), lalu titik-titik kulitnya yang berada setinggi badan (12 cm - 1.8 m di atas tanah) diproyeksikan
     * ke bidang datar dan dikumpulkan per sudut (48 irisan) -> poligon bintang yang mengikuti lekuk batu.
     * Dihitung malas (hanya batu di dekat pemain) dan disimpan sampai batunya berubah. Batu < 30 cm bisa dilangkahi. */
    const ROCK_BINS = 48, ROCK_STEP = 0.3;
    function rockLocal(k, v) {
        const P = PLANTS[k]; P._rockL = P._rockL || [];
        if (P._rockL[v]) return P._rockL[v];
        const ms = plantMeshes(k), geo = ms[v % ms.length].geometry, pa = geo.attributes.position;
        let rmax = 0; for (let i = 0; i < pa.count; i++) rmax = Math.max(rmax, Math.hypot(pa.getX(i), pa.getY(i), pa.getZ(i)));
        return (P._rockL[v] = { pa, rmax });
    }
    const _rm = new THREE.Matrix4(), _rq = new THREE.Quaternion(), _re = new THREE.Euler(), _rp = new THREE.Vector3(), _rs = new THREE.Vector3(), _rv = new THREE.Vector3();
    function rockShape(e) {
        const it = e.it, P = PLANTS[e.k], g0 = heightAt(it.x, it.z);
        const key = it.x + ',' + it.z + ',' + it.r + ',' + it.s + ',' + it.sy + ',' + it.tx + ',' + it.tz + ',' + (it.v | 0) + ',' + g0.toFixed(3);
        if (it._rk === key) return it._rc;
        const L = rockLocal(e.k, (it.v || 0) % P.variants), pa = L.pa;
        _rp.set(it.x, g0 - (P.cliff ? 0.3 * it.s : 0.02), it.z); _re.set(it.tx * P.tilt, it.r, it.tz * P.tilt); _rq.setFromEuler(_re); _rs.set(it.s, it.s * it.sy, it.s);
        _rm.compose(_rp, _rq, _rs);
        const r = new Float32Array(ROCK_BINS); let top = -1e9, n = 0;
        for (let i = 0; i < pa.count; i++) {
            _rv.fromBufferAttribute(pa, i).applyMatrix4(_rm); top = Math.max(top, _rv.y);
            const gy = heightAt(_rv.x, _rv.z), h = _rv.y - gy; if (h < 0.12 || _rv.y > g0 + 1.8 + Math.max(0, gy - g0)) continue;
            const dx = _rv.x - it.x, dz = _rv.z - it.z, d = Math.hypot(dx, dz);
            let b = Math.floor((Math.atan2(dz, dx) / 6.2832 + 0.5) * ROCK_BINS); if (b >= ROCK_BINS) b = 0;
            if (d > r[b]) { if (!r[b]) n++; r[b] = d; }
        }
        let rc = null;
        if (n >= 3 && top - g0 >= ROCK_STEP) {
            // irisan kosong (jarang, di batu kecil) diisi interpolasi tetangga yang terisi
            for (let b = 0; b < ROCK_BINS; b++) if (!r[b]) {
                let a = 1, c = 1; while (!r[(b - a + ROCK_BINS) % ROCK_BINS] && a < ROCK_BINS) a++; while (!r[(b + c) % ROCK_BINS] && c < ROCK_BINS) c++;
                const ra = r[(b - a + ROCK_BINS) % ROCK_BINS], rb = r[(b + c) % ROCK_BINS]; r[b] = ra + (rb - ra) * a / (a + c);
            }
            // titik poligon di tengah tiap irisan
            const pts = new Float32Array(ROCK_BINS * 2); let rM = 0;
            for (let b = 0; b < ROCK_BINS; b++) { const a = ((b + 0.5) / ROCK_BINS - 0.5) * 6.2832; pts[b * 2] = it.x + Math.cos(a) * r[b]; pts[b * 2 + 1] = it.z + Math.sin(a) * r[b]; rM = Math.max(rM, r[b]); }
            rc = { pts, rM, top };
        }
        it._rk = key; it._rc = rc; return rc;
    }
    // ---------- Batu untuk diduduki (js/character/rock-seat.js) ----------
    // Batu biasa, batu berlumut, pecahan batu di sekitar (cx, cz). Tebing tidak termasuk.
    const SEAT_IDS = { rock: 1, mossrock: 1, rubble: 1 };
    TP.seatRocks = function (cx, cz, R) {
        const out = [];
        if (!TP.ready) return out;
        const gUser = heightAt(cx, cz);
        PLANTS.forEach((P, k) => {
            if (!SEAT_IDS[P.id] || !FL[k].length) return;
            for (const it of FL[k]) {
                if (Math.abs(it.x - cx) > R + 8 || Math.abs(it.z - cz) > R + 8) continue;
                const L = rockLocal(k, (it.v || 0) % P.variants), rb = L.rmax * it.s * Math.max(1, it.sy);
                const d = Math.hypot(it.x - cx, it.z - cz);
                if (d > R + rb) continue;
                const g0 = heightAt(it.x, it.z);
                const rc = rockShape({ it, k });
                if (rc) {
                    out.push({ k, it, x: it.x, z: it.z, g0, top: rc.top, rM: rc.rM, pts: rc.pts, d });
                } else if (rb >= 0.28) {
                    // Batu sedang / di lereng yang puncaknya < ROCK_STEP (0.3 m) di pusatnya tetapi cukup tinggi diduduki di sisi pemain
                    const key = it.x + ',' + it.z + ',' + it.r + ',' + it.s + ',' + it.sy + ',' + it.tx + ',' + it.tz + ',' + (it.v | 0) + ',' + g0.toFixed(3);
                    let sm = it._seatM;
                    if (!sm || it._seatK !== key) {
                        const pa = L.pa;
                        _rp.set(it.x, g0 - (P.cliff ? 0.3 * it.s : 0.02), it.z); _re.set(it.tx * P.tilt, it.r, it.tz * P.tilt); _rq.setFromEuler(_re); _rs.set(it.s, it.s * it.sy, it.s);
                        _rm.compose(_rp, _rq, _rs);
                        let top = -1e9, rM = 0;
                        for (let i = 0; i < pa.count; i++) {
                            _rv.fromBufferAttribute(pa, i).applyMatrix4(_rm);
                            if (_rv.y > top) top = _rv.y;
                            const rd = Math.hypot(_rv.x - it.x, _rv.z - it.z);
                            if (rd > rM) rM = rd;
                        }
                        sm = { top, rM };
                        it._seatK = key; it._seatM = sm;
                    }
                    if (sm.top - Math.min(g0, gUser) >= 0.2) {
                        out.push({ k, it, x: it.x, z: it.z, g0, top: sm.top, rM: sm.rM, pts: null, d });
                    }
                }
            }
        });
        return out;
    };
    // Tinggi permukaan batu tepat di (x, z): raycast ke mesh batu itu sendiri (NaN bila di luar batu)
    const _seatRay = new THREE.Raycaster(), _seatMesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    const _seatO = new THREE.Vector3(), _seatDown = new THREE.Vector3(0, -1, 0);
    _seatMesh.matrixAutoUpdate = false;
    TP.rockSurfaceY = function (r, x, z) {
        const P = PLANTS[r.k], it = r.it, g0 = heightAt(it.x, it.z), ms = plantMeshes(r.k);
        if (!ms || !ms.length) return NaN;
        _rp.set(it.x, g0 - (P.cliff ? 0.3 * it.s : 0.02), it.z); _re.set(it.tx * P.tilt, it.r, it.tz * P.tilt); _rq.setFromEuler(_re); _rs.set(it.s, it.s * it.sy, it.s);
        _seatMesh.geometry = ms[((it.v || 0) % P.variants) % ms.length].geometry;
        _seatMesh.matrixWorld.compose(_rp, _rq, _rs);
        _seatO.set(x, r.top + 1, z);
        _seatRay.set(_seatO, _seatDown); _seatRay.far = Math.max(4, r.top - g0 + 3);
        const hit = _seatRay.intersectObject(_seatMesh, false);
        return hit.length ? hit[0].point.y : NaN;
    };
    // dorong lingkaran keluar dari poligon batu; mengembalikan posisi baru di _rockOut atau false
    const _rockOut = { x: 0, z: 0 };
    function rockPush(rc, cx, cz, px, pz, rad) {
        const dx0 = px - cx, dz0 = pz - cz; if (dx0 * dx0 + dz0 * dz0 > (rc.rM + rad) * (rc.rM + rad)) return false;
        const pts = rc.pts; let best = 1e9, qx = 0, qz = 0, ex = 0, ez = 0, inside = false;
        for (let b = 0; b < ROCK_BINS; b++) {
            const b2 = (b + 1) % ROCK_BINS, ax = pts[b * 2], az = pts[b * 2 + 1], bx = pts[b2 * 2], bz = pts[b2 * 2 + 1], vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz;
            // titik di dalam poligon bintang: cek segitiga (pusat, a, b)
            const c1 = (ax - cx) * (pz - cz) - (az - cz) * (px - cx), c2 = vx * (pz - az) - vz * (px - ax), c3 = (cx - bx) * (pz - bz) - (cz - bz) * (px - bx);
            if (c1 >= 0 && c2 >= 0 && c3 >= 0) inside = true;
            let t = L2 > 1e-9 ? ((px - ax) * vx + (pz - az) * vz) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
            const sx = ax + vx * t, sz = az + vz * t, d2 = (px - sx) * (px - sx) + (pz - sz) * (pz - sz);
            if (d2 < best) { best = d2; qx = sx; qz = sz; const L = Math.sqrt(L2) || 1; ex = vz / L; ez = -vx / L; }
        }
        const d = Math.sqrt(best);
        if (inside) {
            // normal tepi menghadap keluar (poligon berputar berlawanan jarum jam di bidang x-z)
            if (ex * (qx - cx) + ez * (qz - cz) < 0) { ex = -ex; ez = -ez; }
            _rockOut.x = qx + ex * (rad + 0.005); _rockOut.z = qz + ez * (rad + 0.005); return true;
        }
        if (d >= rad) return false;
        _rockOut.x = qx + (px - qx) / (d || 1) * rad; _rockOut.z = qz + (pz - qz) / (d || 1) * rad; return true;
    }
    let colStamp = 0;
    function buildColGrid() {
        colGrid = new Map(); colDirty = false;
        PLANTS.forEach((P, k) => { // batu: masuk ke semua sel yang tersentuh lingkaran batasnya
            if (P.tree || !P.solid || !FL[k].length) return;
            const isCliff = P.id === 'cliff';
            for (const it of FL[k]) {
                const L = rockLocal(k, (it.v || 0) % P.variants), rb = L.rmax * it.s * Math.max(1, it.sy) * 1.05 + 0.05;
                if (rb < 0.12) continue;
                const e = { rock: true, cliff: isCliff, it, k, rb, st: 0 };
                for (let ix = Math.floor((it.x - rb) / COL_CELL); ix <= Math.floor((it.x + rb) / COL_CELL); ix++)
                    for (let iz = Math.floor((it.z - rb) / COL_CELL); iz <= Math.floor((it.z + rb) / COL_CELL); iz++) {
                        const key = colKey(ix, iz); let arr = colGrid.get(key); if (!arr) colGrid.set(key, arr = []); arr.push(e);
                    }
            }
        });
        PLANTS.forEach((P, k) => {
            if (!P.tree || !FL[k].length) return;
            for (const it of FL[k]) {
                const circ = trunkCircles(k, (it.v || 0) % P.variants), c = Math.cos(it.r), sn = Math.sin(it.r), sc = it.s, hy = sc * Math.min(1.1, Math.max(0.95, it.sy));
                for (let i = 0; i < circ.length; i += 3) {
                    const lx = circ[i] * sc, lz = circ[i + 1] * sc, wx = it.x + lx * c + lz * sn, wz = it.z - lx * sn + lz * c, r = circ[i + 2] * sc;
                    const e = { x: wx, z: wz, r, tx: it.x, tz: it.z, h: 3.2 * hy }, ix = Math.floor(wx / COL_CELL), iz = Math.floor(wz / COL_CELL);
                    const key = colKey(ix, iz); let arr = colGrid.get(key); if (!arr) colGrid.set(key, arr = []); arr.push(e);
                }
            }
        });
    }
    // garis collision: [{ p: [x0,z0,x1,z1,...] }]
    const CLINES = []; let clDraft = null, clGroup = null, clVer = 0, clBuiltVer = -1, clPreview = null;
    TP.captureLines = () => CLINES.map(l => ({ p: l.p.slice() }));
    function setLines(arr) { CLINES.length = 0; if (Array.isArray(arr)) for (const l of arr) { const p = (l && l.p) || l; if (Array.isArray(p) && p.length >= 4) CLINES.push({ p: p.map(Number).filter(Number.isFinite) }); } clDraft = null; clVer++; }
    // Dorong lingkaran (x, z, radius) keluar dari batang & garis. Mengembalikan geseran {dx, dz} atau null.
    // (prevX, prevZ) = posisi aman frame sebelumnya: garis collision diuji sebagai sapuan dari posisi itu, jadi
    // langkah besar (lari, dodge, FPS rendah) tidak bisa melompati garis. Sisi yang dipakai selalu sisi asal.
    const _colOut = { dx: 0, dz: 0, crashDx: 0, crashDz: 0, crashTopY: -Infinity };
    TP.collideCircle = function (x, z, y, rad, prevX, prevZ) {
        // garis collision tetap aktif walau material landscape belum / tidak bisa disiapkan (mis. tanpa WebGL2)
        const trees = TP.ready;
        if (!trees && !CLINES.length) return null;
        if (trees && (colDirty || !colGrid)) buildColGrid();
        let px = x, pz = z;
        let crashDx = 0, crashDz = 0, crashTopY = -Infinity;
        const sweep = Number.isFinite(prevX) && Number.isFinite(prevZ) && Math.hypot(x - prevX, z - prevZ) < 6; // > 6 m = teleport / respawn
        if (sweep && CLINES.length) {
            // potong lintasan prev -> sekarang dengan tiap segmen; bila menyeberang, kembalikan ke sisi asal
            // (komponen sejajar garis dipertahankan supaya tetap bisa meluncur di sepanjang garis)
            for (let pass = 0; pass < 2; pass++) for (const l of CLINES) {
                const p = l.p;
                for (let i = 0; i + 3 < p.length; i += 2) {
                    const ax = p[i], az = p[i + 1], vx = p[i + 2] - ax, vz = p[i + 3] - az, L = Math.hypot(vx, vz);
                    if (L < 1e-6) continue;
                    const nx = -vz / L, nz = vx / L; // normal segmen
                    const s0 = (prevX - ax) * nx + (prevZ - az) * nz, s1 = (px - ax) * nx + (pz - az) * nz;
                    if (s0 === 0 || (s0 > 0) === (s1 > 0)) continue; // tidak berpindah sisi
                    const k = s0 / (s0 - s1), cx = prevX + (px - prevX) * k, cz = prevZ + (pz - prevZ) * k;
                    const t = ((cx - ax) * vx + (cz - az) * vz) / (L * L);
                    if (t < -rad / L || t > 1 + rad / L) continue; // lewat di luar ujung segmen
                    const sg = s0 > 0 ? 1 : -1, push = sg * (rad + 0.05) - s1;
                    px += nx * push; pz += nz * push;
                }
            }
        }
        for (let iter = 0; iter < 3; iter++) {
            const ix0 = Math.floor((px - rad - 1.5) / COL_CELL), ix1 = Math.floor((px + rad + 1.5) / COL_CELL), iz0 = Math.floor((pz - rad - 1.5) / COL_CELL), iz1 = Math.floor((pz + rad + 1.5) / COL_CELL);
            colStamp++;
            if (trees) for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
                const arr = colGrid.get(colKey(ix, iz)); if (!arr) continue;
                for (const e of arr) {
                    if (e.rock) {
                        if (e.st === colStamp) continue; e.st = colStamp; // batu yang menempati beberapa sel: sekali saja
                        const it = e.it, ddx = px - it.x, ddz = pz - it.z, mr = e.rb + rad; if (ddx * ddx + ddz * ddz >= mr * mr) continue;
                        const rc = rockShape(e); if (!rc) continue;
                        if (y !== undefined && y > rc.top - 0.2) continue; // di atas batu (melompat / turun dari tebing)
                        if (rockPush(rc, it.x, it.z, px, pz, rad)) {
                            const pdx = _rockOut.x - px, pdz = _rockOut.z - pz;
                            px = _rockOut.x; pz = _rockOut.z;
                            // Tebing (cliff) tidak menyebabkan karakter jatuh saat ditabrak berlari
                            if (!e.cliff) {
                                crashDx += pdx; crashDz += pdz;
                                if (rc.top > crashTopY) crashTopY = rc.top;
                            }
                        }
                        continue;
                    }
                    const dx = px - e.x, dz = pz - e.z, md = e.r + rad, d2 = dx * dx + dz * dz; if (d2 >= md * md) continue;
                    const topH = heightAt(e.tx, e.tz) + e.h;
                    if (y !== undefined && y > topH) continue; // di atas batang (mis. melompat dari tebing)
                    const d = Math.sqrt(d2);
                    const pdx = d > 1e-4 ? (dx / d * (md - d)) : md;
                    const pdz = d > 1e-4 ? (dz / d * (md - d)) : 0;
                    px += pdx; pz += pdz;
                    crashDx += pdx; crashDz += pdz;
                    if (topH > crashTopY) crashTopY = topH;
                }
            }
            for (const l of CLINES) {
                const p = l.p;
                for (let i = 0; i + 3 < p.length; i += 2) {
                    const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3], vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz;
                    let t = L2 > 1e-8 ? ((px - ax) * vx + (pz - az) * vz) / L2 : 0; t = Math.max(0, Math.min(1, t));
                    const qx = ax + vx * t, qz = az + vz * t, dx = px - qx, dz = pz - qz, d2 = dx * dx + dz * dz, md = rad + 0.05;
                    if (d2 >= md * md) continue;
                    const d = Math.sqrt(d2);
                    if (sweep && t > 0 && t < 1 && L2 > 1e-8) {
                        // di badan garis: dorong ke sisi tempat pemain datang, bukan sisi terdekat (yang bisa sisi seberang)
                        const L = Math.sqrt(L2), nx = -vz / L, nz = vx / L, s0 = (prevX - ax) * nx + (prevZ - az) * nz, s1 = (px - ax) * nx + (pz - az) * nz;
                        const sg = Math.abs(s0) > 1e-4 ? (s0 > 0 ? 1 : -1) : (s1 >= 0 ? 1 : -1), push = sg * md - s1;
                        if (push * sg > 0) { px += nx * push; pz += nz * push; }
                    } else if (d > 1e-4) { px += dx / d * (md - d); pz += dz / d * (md - d); }
                    else { const L = Math.sqrt(L2) || 1; px += -vz / L * md; pz += vx / L * md; }
                }
            }
        }
        if (px === x && pz === z) return null;
        _colOut.dx = px - x; _colOut.dz = pz - z;
        _colOut.crashDx = crashDx; _colOut.crashDz = crashDz; _colOut.crashTopY = crashTopY;
        return _colOut;
    };
    // tampilan garis di editor: dinding tipis transparan 2 m mengikuti tanah + garis atas
    function buildLineMeshes() {
        clBuiltVer = clVer;
        if (!clGroup) { clGroup = new THREE.Group(); clGroup.name = 'TerraCollisionLines'; scene.add(clGroup); }
        clGroup.children.slice().forEach(o => { clGroup.remove(o); o.geometry.dispose(); });
        const draw = (p, draft) => {
            const pos = [], idx = [], top = [];
            const seg = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 0.5)); for (let k = 0; k <= n; k++) { const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; top.push([x, heightAt(x, z), z]); } };
            for (let i = 0; i + 3 < p.length; i += 2) seg(p[i], p[i + 1], p[i + 2], p[i + 3]);
            if (top.length < 2) return;
            for (let i = 0; i < top.length; i++) { const [x, y, z] = top[i]; pos.push(x, y, z, x, y + 2, z); if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
            const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
            const wall = new THREE.Mesh(g, draft ? clMatDraft : clMat); wall.raycast = noRay; wall.renderOrder = 6; clGroup.add(wall);
            const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(top.flatMap(([x, y, z]) => [x, y + 2, z]), 3));
            const ln = new THREE.Line(lg, clLineMat); ln.raycast = noRay; clGroup.add(ln);
            const lb = new THREE.BufferGeometry(); lb.setAttribute('position', new THREE.Float32BufferAttribute(top.flatMap(([x, y, z]) => [x, y + 0.03, z]), 3));
            const lnb = new THREE.Line(lb, clLineMat); lnb.raycast = noRay; clGroup.add(lnb);
        };
        for (const l of CLINES) draw(l.p, false);
        if (clDraft && clDraft.length >= 2) draw(clPreview ? clDraft.concat(clPreview) : clDraft, true);
    }
    const clMat = new THREE.MeshBasicMaterial({ color: 0xff5a3c, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false });
    const clMatDraft = new THREE.MeshBasicMaterial({ color: 0xffc23c, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false });
    const clLineMat = new THREE.LineBasicMaterial({ color: 0xff7a50 });
    function updateLineView() {
        const playing = typeof isPlayMode !== 'undefined' && isPlayMode;
        const show = !playing && S.showLines && (CLINES.length || clDraft);
        if (clGroup) clGroup.visible = !!show;
        if (show && clBuiltVer !== clVer) buildLineMeshes();
    }
    function lineCommit(fn, label) { if (typeof saveState === 'function') saveState(); fn(); clVer++; if (label) toast(label); }
    function lineAddPoint(x, z) {
        if (!clDraft) clDraft = [];
        const n = clDraft.length; if (n >= 2 && Math.hypot(clDraft[n - 2] - x, clDraft[n - 1] - z) < 0.15) return;
        clDraft.push(+x.toFixed(2), +z.toFixed(2)); clVer++;
    }
    function lineFinish() {
        if (clDraft && clDraft.length >= 4) { const d = clDraft; lineCommit(() => { CLINES.push({ p: d }); }, 'Garis collision dibuat (' + (d.length / 2 - 1) + ' segmen)'); }
        clDraft = null; clPreview = null; clVer++;
    }
    function lineDeleteNear(x, z) {
        let best = -1, bd = 1.5;
        CLINES.forEach((l, li) => { const p = l.p; for (let i = 0; i + 3 < p.length; i += 2) { const vx = p[i + 2] - p[i], vz = p[i + 3] - p[i + 1], L2 = vx * vx + vz * vz; let t = L2 > 1e-8 ? ((x - p[i]) * vx + (z - p[i + 1]) * vz) / L2 : 0; t = Math.max(0, Math.min(1, t)); const d = Math.hypot(x - p[i] - vx * t, z - p[i + 1] - vz * t); if (d < bd) { bd = d; best = li; } } });
        if (best >= 0) lineCommit(() => { CLINES.splice(best, 1); }, 'Garis collision dihapus');
    }
    TP.clearLines = () => { if (!CLINES.length) return; lineCommit(() => { CLINES.length = 0; }, 'Semua garis collision dihapus'); };
    TP.undoLinePoint = () => { if (clDraft && clDraft.length) { clDraft.length -= 2; if (!clDraft.length) clDraft = null; clVer++; } };
    TP.setPreviewClean = (on) => {
        if (on) {
            TP._prevBrushOn = TU.uBrushOn.value;
            TU.uBrushOn.value = 0;
            if (clGroup) { TP._prevClVis = clGroup.visible; clGroup.visible = false; }
        } else {
            if (TP._prevBrushOn !== undefined) { TU.uBrushOn.value = TP._prevBrushOn; delete TP._prevBrushOn; }
            if (clGroup && TP._prevClVis !== undefined) { clGroup.visible = TP._prevClVis; delete TP._prevClVis; }
        }
    };
    TP.refreshFrustum = () => { if (TP.ready) cullPlants(true); };
    /* ---------- kehidupan: serangga, burung, kunang-kunang, daun hanyut, ikan menyambar permukaan ----------
     * (berkas cahaya kini dihitung dari peta bayangan di renderRays, jadi kartu berkas lama tidak dipakai) */
    const LIFE_U = { uRise: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, -99, 0)) } };
    // satu material kepak bersama; aW = sayap (sisi * jangkauan), aFP = (fase, laju kepak, amplitudo)
    const critMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15, side: THREE.DoubleSide, transparent: false });
    critMat.customProgramCacheKey = () => 'terraCrit_v1';
    critMat.onBeforeCompile = sh => {
        sh.uniforms.uTime = GU.uTime;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; attribute float aW; attribute vec3 aFP;')
            .replace('#include <begin_vertex>', `vec3 transformed = vec3(position);
   if(abs(aW) > .001){ float a = sin(uTime*aFP.y + aFP.x)*aFP.z + aFP.z*.3; float r = abs(transformed.x); transformed.x = sign(transformed.x)*r*cos(a); transformed.y += r*sin(a); }`);
    };
    function critGeo(kind) {
        const g = GB(); UVX = UVY = 0.002; LEAF = 0; const Wg = [];
        const tri = (a, b, c, col, w) => { for (const v of [a, b, c]) { vtx(g, v[0], v[1], v[2], lin(col)); Wg.push(w); } g.i.push(g.p.length / 3 - 3, g.p.length / 3 - 2, g.p.length / 3 - 1); };
        const body = (len, r, col) => {
            for (let k = 0; k < 4; k++) {
                const a0 = k / 4 * 6.283, a1 = (k + 1) / 4 * 6.283, p0 = [Math.cos(a0) * r, Math.sin(a0) * r], p1 = [Math.cos(a1) * r, Math.sin(a1) * r];
                tri([p0[0], p0[1], len * 0.5], [p1[0], p1[1], len * 0.5], [0, 0, -len * 0.5], col, 0); tri([p0[0], p0[1], len * 0.5], [0, 0, len * 0.55], [p1[0], p1[1], len * 0.5], col, 0);
            }
        };
        if (kind === 0) { // capung
            body(0.09, 0.004, [0.08, 0.3, 0.32]);
            for (const sd of [-1, 1]) for (const z of [0.018, -0.004]) { tri([0, 0, z + 0.006], [sd * 0.055, 0.002, z + 0.002], [sd * 0.05, 0.002, z - 0.008], [0.75, 0.8, 0.82], sd); tri([0, 0, z + 0.006], [sd * 0.05, 0.002, z - 0.008], [0, 0, z - 0.006], [0.75, 0.8, 0.82], sd); }
        } else if (kind === 1) { // kupu-kupu
            body(0.03, 0.003, [0.08, 0.07, 0.06]);
            for (const sd of [-1, 1]) { tri([0, 0, 0.008], [sd * 0.04, 0, 0.022], [sd * 0.045, 0, -0.006], [1, 1, 1], sd); tri([0, 0, -0.002], [sd * 0.035, 0, -0.008], [sd * 0.02, 0, -0.03], [0.85, 0.85, 0.85], sd); }
        } else if (kind === 3) { // lebah / lalat bunga
            body(0.016, 0.005, [0.78, 0.55, 0.1]); tri([-0.004, 0.001, 0.009], [0.004, 0.001, 0.009], [0, 0.001, 0.013], [0.06, 0.05, 0.04], 0); tri([-0.004, 0.002, -0.004], [0.004, 0.002, -0.004], [0, 0.001, -0.009], [0.08, 0.06, 0.04], 0);
            for (const sd of [-1, 1]) tri([0, 0.004, 0.003], [sd * 0.014, 0.005, -0.001], [sd * 0.01, 0.005, -0.008], [0.92, 0.94, 0.98], sd);
        } else if (kind === 4) { // belalang: badan panjang, sayap terlipat yang terbuka saat terbang, kaki belakang besar
            body(0.042, 0.005, [0.36, 0.46, 0.16]); tri([-0.004, 0.002, 0.022], [0.004, 0.002, 0.022], [0, -0.002, 0.028], [0.3, 0.38, 0.14], 0);
            for (const sd of [-1, 1]) {
                tri([sd * 0.003, 0, 0.002], [sd * 0.009, 0.013, -0.012], [sd * 0.004, -0.001, -0.008], [0.3, 0.4, 0.14], 0); tri([sd * 0.009, 0.013, -0.012], [sd * 0.008, -0.004, -0.026], [sd * 0.007, 0.011, -0.01], [0.26, 0.32, 0.12], 0);
                tri([sd * 0.002, 0.001, 0.012], [sd * 0.008, -0.005, 0.018], [sd * 0.004, 0, 0.008], [0.24, 0.3, 0.1], 0); tri([0, 0.005, 0.01], [sd * 0.028, 0.006, -0.004], [sd * 0.006, 0.005, -0.02], [0.5, 0.42, 0.28], sd);
            }
        } else if (kind === 5) { // anggang-anggang: badan gelap kecil di atas enam kaki panjang yang melekuk permukaan
            body(0.016, 0.0022, [0.07, 0.06, 0.05]);
            for (const sd of [-1, 1]) for (const [tx, tz, z0] of [[0.009, 0.016, 0.006], [0.03, 0.006, 0.001], [0.026, -0.026, -0.003]]) tri([sd * 0.0015, 0, z0], [sd * tx, -0.0015, tz], [sd * 0.0015, 0, z0 + 0.0018], [0.08, 0.07, 0.06], 0);
        } else { // burung
            body(0.32, 0.035, [0.12, 0.11, 0.1]);
            for (const sd of [-1, 1]) { tri([0, 0, 0.06], [sd * 0.22, 0.02, 0], [0, 0, -0.06], [0.14, 0.13, 0.12], sd * 0.5); tri([sd * 0.22, 0.02, 0], [sd * 0.42, 0, -0.06], [sd * 0.2, 0.02, -0.05], [0.1, 0.1, 0.09], sd); }
            tri([0, 0, -0.14], [0.06, 0, -0.24], [-0.06, 0, -0.24], [0.12, 0.11, 0.1], 0);
        }
        const geo = finish(g); geo.setAttribute('aW', new THREE.Float32BufferAttribute(Wg, 1)); geo.computeVertexNormals(); return geo;
    }
    const lifeGroup = new THREE.Group(); lifeGroup.name = 'TerraLife'; scene.add(lifeGroup);
    // jumlah dasar pada 1x slider Serangga; tiap jenis bisa naik sampai 3x
    const CRIT = [{ b: MOBILE ? 4 : 7 }, { b: MOBILE ? 6 : 10 }, { b: 7, fixed: 1 }, { b: MOBILE ? 7 : 12 }, { b: MOBILE ? 6 : 10 }, { b: MOBILE ? 7 : 12 }].map((C, k) => {
        const cap = C.fixed ? C.b : C.b * 3, g = critGeo(k), fp = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); g.setAttribute('aFP', fp);
        const m = new THREE.InstancedMesh(g, critMat, cap); m.count = 0; m.frustumCulled = false; m.castShadow = false; m.raycast = noRay; m.name = 'TerraCritter_' + k;
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3); if (k === 5) m.layers.set(1); lifeGroup.add(m);
        return { m, fp, list: [], n: C.b, b: C.b, cap, fixed: C.fixed };
    });
    const DFLY = [[1, 1, 1], [1.5, 0.55, 0.45], [0.7, 1.25, 0.7], [1.2, 1.1, 0.5]];
    // kawanan agas: awan bintik kecil menari di tempat, digerakkan di vertex shader
    const GN_S = MOBILE ? 3 : 5, GN_P = 36, gnGeo = new THREE.BufferGeometry();
    gnGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GN_S * GN_P * 3), 3)); gnGeo.setAttribute('aSd', new THREE.BufferAttribute(Float32Array.from({ length: GN_S * GN_P }, () => Math.random()), 1));
    const gnMat = new THREE.ShaderMaterial({
        uniforms: { uTime: GU.uTime, uSun: TU.uSun, uCol: { value: new THREE.Color() } }, transparent: true, depthWrite: false,
        vertexShader: `attribute float aSd; uniform float uTime; uniform vec3 uSun; varying float vA; void main(){ float s = aSd * 97.;
   vec3 o = vec3(sin(uTime * (1.7 + aSd * 2.3) + s) * .32 + sin(uTime * 7.1 + s * 3.) * .04, sin(uTime * (2.9 + aSd) + s * 1.7) * .22 + sin(uTime * 9. + s) * .03, cos(uTime * (1.3 + aSd * 1.9) + s * 2.1) * .32);
   vec4 w = modelMatrix * vec4(position + o, 1.); vec4 mv = viewMatrix * w; vec3 V = normalize(w.xyz - cameraPosition);
   vA = .55 + 1.6 * pow(max(dot(V, uSun), 0.), 6.); gl_PointSize = clamp(5. / max(.5, -mv.z), 1.2, 3.); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform vec3 uCol; varying float vA; void main(){ float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; gl_FragColor = vec4(mix(vec3(.04, .035, .03), uCol, clamp(vA - .55, 0., 1.)), .8 * (1. - d * d));
  #include <encodings_fragment>
  }`
    });
    const gnats = new THREE.Points(gnGeo, gnMat); gnats.frustumCulled = false; gnats.visible = false; gnats.raycast = noRay; gnats.name = 'TerraGnats'; lifeGroup.add(gnats);
    const GNS = Array.from({ length: GN_S }, () => ({ ok: 0, x: 0, y: 0, z: 0 }));
    const BFLY = [[0.95, 0.45, 0.08], [0.95, 0.9, 0.8], [0.98, 0.85, 0.2], [0.35, 0.55, 0.9], [0.15, 0.12, 0.1]];
    // kunang-kunang saat senja
    const FF_N = MOBILE ? 40 : 80, ffGeo = new THREE.BufferGeometry();
    ffGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FF_N * 3), 3)); ffGeo.setAttribute('aSd', new THREE.BufferAttribute(Float32Array.from({ length: FF_N }, () => Math.random()), 1));
    const ffMat = new THREE.ShaderMaterial({
        uniforms: { uTime: GU.uTime, uOn: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: 'attribute float aSd; uniform float uTime; varying float vB; void main(){ vec4 mv = viewMatrix*modelMatrix*vec4(position,1.); float bl = sin(uTime*(1.3 + aSd) + aSd*40.); vB = smoothstep(.55, 1., bl); gl_PointSize = 26./max(1., -mv.z); gl_Position = projectionMatrix*mv; }',
        fragmentShader: 'uniform float uOn; varying float vB; void main(){ float d = length(gl_PointCoord - .5)*2.; float a = exp(-d*d*4.)*vB*uOn; gl_FragColor = vec4(vec3(.75, 1., .25)*a*3., 1.);\n#include <tonemapping_fragment>\n#include <encodings_fragment>\n}'
    });
    const fireflies = new THREE.Points(ffGeo, ffMat); fireflies.frustumCulled = false; fireflies.visible = false; fireflies.raycast = noRay; fireflies.name = 'TerraFireflies'; lifeGroup.add(fireflies);
    const FFP = Array.from({ length: FF_N }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ok: 0 }));
    // daun mengapung di air (digambar bersama layer air supaya duduk di atas permukaan)
    const FLT_N = MOBILE ? 18 : 32;
    const fleafGeo = (() => { const g = GB(); UVX = UVY = 0.002; LEAF = 0; const c = [0.5, 0.3, 0.12], pts = [[0, 0, 0.05], [0.022, 0, 0.01], [0.018, 0, -0.025], [0, 0, -0.045], [-0.018, 0, -0.025], [-0.022, 0, 0.01]]; const ctr = vtx(g, 0, 0.002, 0, lin(c)); const ids = pts.map(q => vtx(g, q[0], q[1], q[2], lin(c))); for (let i = 0; i < 6; i++) g.i.push(ctr, ids[i], ids[(i + 1) % 6]); return finish(g); })();
    const fleaves = new THREE.InstancedMesh(fleafGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }), FLT_N); fleaves.count = 0; fleaves.frustumCulled = false; fleaves.layers.set(1); fleaves.raycast = noRay; fleaves.name = 'TerraFloatLeaves';
    fleaves.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(FLT_N * 3).fill(1), 3); lifeGroup.add(fleaves);
    const FLT = Array.from({ length: FLT_N }, () => ({ x: 0, z: 0, r: 0, w: 0, ok: 0, s: 1 }));
    let riseT = 3, riseI = 0, birdT = 12;
    function wetNear(r, tries = 30) { const f = getFocus(), tx = f.x, tz = f.z; for (let i = 0; i < tries; i++) { const x = tx + (Math.random() * 2 - 1) * r, z = tz + (Math.random() * 2 - 1) * r, w = wlAt(x, z); if (w === w && w - heightAt(x, z) > 0.08) return [x, z, w]; } return null; }
    TP.setAtmos = () => { }; // debu melayang (titik kotak) dihapus atas permintaan; dipertahankan sebagai no-op untuk sky.js
    function updateLife(dt) {
        const on = TP.ready && !isXLow(), t = GU.uTime.value, foc = getFocus(), tx = foc.x, tz = foc.z, elev = sunElev(), sl = pandoraSun();
        const sunUp = sstep(3, 14, elev) * (1 - sstep(70, 88, elev)), hasWater = !!rvMesh;
        for (const C of CRIT) if (!C.fixed) { C.n = Math.min(C.cap, Math.round(C.b * S.bugD)); if (C.list.length > C.n) C.list.length = C.n; }
        // capung di atas air
        {
            const C = CRIT[0], L = C.list;
            if (!on || !hasWater) { C.m.count = 0; L.length = 0; } else {
                while (L.length < C.n) { const w = wetNear(22); if (!w) break; L.push({ x: w[0], z: w[1], y: w[2] + 0.5, tx: w[0], tz: w[1], ty: w[2] + 0.5, h: 0, st: 0, t: Math.random(), c: DFLY[Math.floor(Math.random() * DFLY.length)] }); }
                L.forEach((d, i) => {
                    d.t -= dt;
                    if (d.t < 0) { if (d.st === 0) { const a = Math.random() * 6.283, r = 1 + Math.random() * 3.5, nx = d.x + Math.cos(a) * r, nz = d.z + Math.sin(a) * r, w = wlAt(nx, nz); if (w === w) { d.tx = nx; d.tz = nz; d.ty = w + 0.25 + Math.random() * 0.7; } d.st = 1; d.t = 0.5; } else { d.st = 0; d.t = 0.6 + Math.random() * 2; } }
                    const k = d.st ? Math.min(1, dt * 6) : Math.min(1, dt * 0.8), ox = d.x; d.x += (d.tx - d.x) * k + (d.st ? 0 : Math.sin(t * 7 + i) * 0.002); d.z += (d.tz - d.z) * k; d.y += (d.ty - d.y) * k + Math.sin(t * 3 + i) * 0.001;
                    if (Math.abs(d.x - ox) > 1e-3) d.h = Math.atan2(d.tz - d.z, d.tx - d.x);
                    if (Math.hypot(d.x - tx, d.z - tz) > 30) { const w = wetNear(20); if (w) { d.x = d.tx = w[0]; d.z = d.tz = w[1]; d.y = d.ty = w[2] + 0.5; } }
                    _q.setFromEuler(_e.set(0, Math.PI / 2 - d.h, 0)); _s.setScalar(1.6); _p.set(d.x, d.y, d.z); C.m.setMatrixAt(i, _m.compose(_p, _q, _s)); C.fp.setXYZ(i, i * 1.7, 70, 0.5); C.m.setColorAt(i, _c.setRGB(d.c[0], d.c[1], d.c[2]));
                });
                C.m.count = L.length; C.m.instanceMatrix.needsUpdate = true; C.fp.needsUpdate = true; C.m.instanceColor.needsUpdate = true;
            }
        }
        // kupu-kupu di sekitar bunga / daun lebar
        {
            const C = CRIT[1], L = C.list, fl = []; if (on && sunUp > 0.01) for (const k of [4, 10]) for (const it of FL[k]) if (Math.hypot(it.x - tx, it.z - tz) < 22 && TP.dryAt(it.x, it.z, 0)) fl.push(it);
            if (!fl.length) { C.m.count = 0; L.length = 0; } else {
                while (L.length < C.n) { const f = fl[Math.floor(Math.random() * fl.length)]; L.push({ x: f.x, z: f.z, y: heightAt(f.x, f.z) + 0.6, f, h: 0, ph: Math.random() * 9, c: BFLY[Math.floor(Math.random() * BFLY.length)], t: 0 }); }
                L.forEach((b, i) => {
                    b.t -= dt; if (b.t < 0 || !b.f) { b.f = fl[Math.floor(Math.random() * fl.length)]; b.t = 3 + Math.random() * 6; }
                    const gx = b.f.x - b.x, gz = b.f.z - b.z, gd = Math.hypot(gx, gz) + 1e-3, wob = Math.sin(t * 2.3 + b.ph) * 1.2, sp = gd > 0.6 ? 1 : 0.25;
                    const hx = gx / gd + Math.cos(t * 1.7 + b.ph) * wob * 0.6, hz = gz / gd + Math.sin(t * 1.9 + b.ph) * wob * 0.6; b.h = Math.atan2(hz, hx);
                    b.x += Math.cos(b.h) * sp * dt; b.z += Math.sin(b.h) * sp * dt; const gy = TP.surfaceAt(b.x, b.z) + (gd > 0.6 ? 0.7 : 0.35) + Math.sin(t * 3.1 + b.ph) * 0.15; b.y += (gy - b.y) * Math.min(1, dt * 2);
                    _q.setFromEuler(_e.set(0, Math.PI / 2 - b.h, Math.sin(t * 2 + b.ph) * 0.2)); _s.setScalar(1.3); _p.set(b.x, b.y, b.z); C.m.setMatrixAt(i, _m.compose(_p, _q, _s)); C.fp.setXYZ(i, b.ph, 14 + (i % 3) * 2, 1.05);
                    const lc = lin(b.c); C.m.setColorAt(i, _c.setRGB(lc[0], lc[1], lc[2]));
                });
                C.m.count = L.length; C.m.instanceMatrix.needsUpdate = true; C.fp.needsUpdate = true; C.m.instanceColor.needsUpdate = true;
            }
        }
        // lebah & lalat bunga: melayang di depan bunga, lalu melesat ke bunga berikutnya
        {
            const C = CRIT[3], L = C.list, fl = []; if (on && sunUp > 0.01 && C.n) for (const k of [4, 11, 10]) for (const it of FL[k]) if (Math.hypot(it.x - tx, it.z - tz) < 16 && TP.dryAt(it.x, it.z, 0)) fl.push(it);
            if (!fl.length) { C.m.count = 0; L.length = 0; } else {
                const pick = b => { let f = fl[Math.floor(Math.random() * fl.length)]; for (let q = 0; q < 4 && b; q++) { const g = fl[Math.floor(Math.random() * fl.length)]; if (Math.hypot(g.x - b.x, g.z - b.z) < Math.hypot(f.x - b.x, f.z - b.z)) f = g; } return f; };
                while (L.length < C.n) { const f = pick(null); L.push({ x: f.x, z: f.z, y: heightAt(f.x, f.z) + 0.4, f, ox: 0, oz: 0, h: Math.random() * 6, ph: Math.random() * 9, t: Math.random() * 2, hov: 0, hf: Math.random() < 0.35 }); }
                L.forEach((b, i) => {
                    b.t -= dt; if (b.t < 0) { b.f = pick(b); b.ox = (Math.random() - 0.5) * 0.25; b.oz = (Math.random() - 0.5) * 0.25; b.t = 1 + Math.random() * 3.5; }
                    const fy = heightAt(b.f.x, b.f.z) + 0.22 + (b.f.s || 1) * 0.12, gx = b.f.x + b.ox - b.x, gz = b.f.z + b.oz - b.z, gy = fy - b.y, gd = Math.hypot(gx, gz, gy);
                    const sp = Math.min(gd * 4, 2.6), jit = gd < 0.12 ? 0.03 : 0; b.x += (gx / (gd + 1e-4) * sp + Math.sin(t * 13 + b.ph) * jit * 9) * dt; b.z += (gz / (gd + 1e-4) * sp + Math.cos(t * 11 + b.ph) * jit * 9) * dt; b.y += (gy / (gd + 1e-4) * sp + Math.sin(t * 9 + b.ph) * jit * 6) * dt;
                    if (gd > 0.15) { let da = Math.atan2(gz, gx) - b.h; da = Math.atan2(Math.sin(da), Math.cos(da)); b.h += da * Math.min(1, dt * 10); } else b.h += Math.sin(t * 2 + b.ph) * dt * 0.8;
                    _q.setFromEuler(_e.set(gd > 0.15 ? 0.25 : 0, Math.PI / 2 - b.h, 0)); _s.setScalar(b.hf ? 0.9 : 1.1); _p.set(b.x, b.y, b.z); C.m.setMatrixAt(i, _m.compose(_p, _q, _s)); C.fp.setXYZ(i, b.ph, 110, 0.7);
                    C.m.setColorAt(i, b.hf ? _c.setRGB(1.1, 0.95, 0.55) : _c.setRGB(1, 1, 1));
                });
                C.m.count = L.length; C.m.instanceMatrix.needsUpdate = true; C.fp.needsUpdate = true; C.m.instanceColor.needsUpdate = true;
            }
        }
        // belalang: diam di rumput, lalu melompat menjauh dalam lengkung pendek, kadang terbang beberapa meter dengan sayap terbuka
        {
            const C = CRIT[4], L = C.list;
            if (!on || sunUp < 0.01 || !C.n) { C.m.count = 0; L.length = 0; } else {
                const dry = r => { for (let q = 0; q < 12; q++) { const x = tx + (Math.random() * 2 - 1) * r, z = tz + (Math.random() * 2 - 1) * r, w = wlAt(x, z); if (inMap(x, z, 1) && !(w === w && w - heightAt(x, z) > -0.05)) return [x, z]; } return null; };
                while (L.length < C.n) { const p0 = dry(12); if (!p0) break; L.push({ x: p0[0], z: p0[1], h: Math.random() * 6.283, st: 0, t: 1 + Math.random() * 5, u: 0, sx: 0, sz: 0, ex: 0, ez: 0, hy: 0, dur: 0, c: Math.random() }); }
                const cx = camera.position.x, cz = camera.position.z;
                L.forEach((g, i) => {
                    const near = Math.hypot(g.x - cx, g.z - cz) < 1.5; g.t -= dt;
                    if (g.st === 0 && (g.t < 0 || near)) {
                        const fly = Math.random() < (near ? 0.6 : 0.2), dist = fly ? 1.8 + Math.random() * 2.5 : 0.35 + Math.random() * 0.8; let a = near ? Math.atan2(g.z - cz, g.x - cx) + (Math.random() - 0.5) : g.h + (Math.random() - 0.5) * 2.2;
                        let ex = g.x + Math.cos(a) * dist, ez = g.z + Math.sin(a) * dist; const w = wlAt(ex, ez); if (w === w && w - heightAt(ex, ez) > -0.05) { a += Math.PI; ex = g.x + Math.cos(a) * dist; ez = g.z + Math.sin(a) * dist; }
                        Object.assign(g, { st: fly ? 2 : 1, u: 0, sx: g.x, sz: g.z, ex, ez, h: a, hy: fly ? 0.5 + Math.random() * 0.6 : 0.12 + dist * 0.25, dur: fly ? dist / 2.2 : 0.3 + dist * 0.12 });
                    }
                    let y, pit = 0;
                    if (g.st) { g.u += dt / g.dur; const u = Math.min(1, g.u); g.x = g.sx + (g.ex - g.sx) * u; g.z = g.sz + (g.ez - g.sz) * u; y = heightAt(g.x, g.z) + 0.012 + 4 * g.hy * u * (1 - u); pit = (1 - 2 * u) * 0.7; if (g.u >= 1) { g.st = 0; g.t = 1.5 + Math.random() * 6; } }
                    else y = heightAt(g.x, g.z) + 0.012;
                    if (Math.hypot(g.x - tx, g.z - tz) > 16) { const p0 = dry(11); if (p0) { g.x = p0[0]; g.z = p0[1]; g.st = 0; } }
                    _q.setFromEuler(_e.set(-pit, Math.PI / 2 - g.h, 0)); _s.setScalar(1); _p.set(g.x, y, g.z); C.m.setMatrixAt(i, _m.compose(_p, _q, _s)); C.fp.setXYZ(i, i * 2.1, g.st === 2 ? 60 : 0, g.st === 2 ? 0.6 : 0);
                    C.m.setColorAt(i, g.c < 0.55 ? _c.setRGB(1, 1, 1) : g.c < 0.85 ? _c.setRGB(1.35, 1.05, 0.7) : _c.setRGB(0.8, 0.9, 0.6));
                });
                C.m.count = L.length; C.m.instanceMatrix.needsUpdate = true; C.fp.needsUpdate = true; C.m.instanceColor.needsUpdate = true;
            }
        }
        // anggang-anggang: meluncur di air tenang dengan kayuhan pendek tersentak, ikut hanyut arus
        {
            const C = CRIT[5], L = C.list;
            if (!on || !hasWater || !C.n) { C.m.count = 0; L.length = 0; } else {
                const calm = r => { let best = null, bf = 1e9; for (let q = 0; q < 20; q++) { const w = wetNear(r, 3); if (!w) continue; const [fx, fz] = flowAt(w[0], w[1]), fs = Math.hypot(fx, fz); if (fs < bf) { bf = fs; best = w; } if (fs < 0.3) break; } return best; }; // air paling tenang di dekat, biasanya di tepi
                while (L.length < C.n) { const w = calm(16); if (!w) break; L.push({ x: w[0], z: w[1], vx: 0, vz: 0, h: Math.random() * 6.283, t: Math.random() * 2 }); }
                L.forEach((d, i) => {
                    d.t -= dt; if (d.t < 0) { d.t = 0.25 + Math.random() * 1.4; d.h += (Math.random() - 0.5) * 2.4; const imp = 0.35 + Math.random() * 0.5; d.vx += Math.cos(d.h) * imp; d.vz += Math.sin(d.h) * imp; }
                    const k = Math.exp(-dt * 3.5); d.vx *= k; d.vz *= k; const [fx, fz] = flowAt(d.x, d.z); const nx = d.x + (d.vx + fx * 0.25) * dt, nz = d.z + (d.vz + fz * 0.25) * dt; let w = wlAt(nx, nz);
                    if (w === w && w - heightAt(nx, nz) > 0.03) { d.x = nx; d.z = nz; } else { d.vx *= -0.4; d.vz *= -0.4; d.h += Math.PI; }
                    w = wlAt(d.x, d.z); if (w !== w || Math.hypot(d.x - tx, d.z - tz) > 22) { const p2 = calm(16); if (p2) { d.x = p2[0]; d.z = p2[1]; w = p2[2]; } }
                    _q.setFromEuler(_e.set(0, Math.PI / 2 - d.h, 0)); _s.setScalar(1.4); _p.set(d.x, (w === w ? w : 0) + 0.004, d.z); C.m.setMatrixAt(i, _m.compose(_p, _q, _s)); C.fp.setXYZ(i, 0, 0, 0);
                });
                C.m.count = L.length; C.m.instanceMatrix.needsUpdate = true;
            }
        }
        // kawanan agas menari di teduh dekat air dan di bawah pohon
        {
            const ns = Math.min(GN_S, Math.round(GN_S * Math.min(1, S.bugD))); gnats.visible = on && ns > 0 && elev > 1;
            if (gnats.visible) {
                const pa = gnGeo.attributes.position; let moved = false;
                GNS.forEach((g, si) => {
                    if (si >= ns) return;
                    if (!g.ok || Math.hypot(g.x - tx, g.z - tz) > 20) {
                        let x = tx + (Math.random() * 2 - 1) * 12, z = tz + (Math.random() * 2 - 1) * 12;
                        const tr = []; for (const k of TREE_K) for (const it of FL[k]) if (Math.hypot(it.x - tx, it.z - tz) < 14) tr.push(it); const w = wetNear(12, 8);
                        if (w && Math.random() < 0.5) { x = w[0] + (Math.random() - 0.5) * 2; z = w[1] + (Math.random() - 0.5) * 2; } else if (tr.length) { const it = tr[Math.floor(Math.random() * tr.length)]; x = it.x + (Math.random() - 0.5) * 3; z = it.z + (Math.random() - 0.5) * 3; }
                        const wl = wlAt(x, z); g.x = x; g.z = z; g.y = Math.max(heightAt(x, z), wl === wl ? wl : -1e9) + 0.8 + Math.random() * 1.2; g.ok = 1; moved = true; for (let q = 0; q < GN_P; q++) pa.setXYZ(si * GN_P + q, g.x, g.y, g.z);
                    }
                });
                if (moved) pa.needsUpdate = true; gnGeo.setDrawRange(0, ns * GN_P); if (sl) gnMat.uniforms.uCol.value.copy(sl.color).multiplyScalar(0.9);
            }
        }
        // sekawanan kecil burung sesekali melintas
        {
            const C = CRIT[2], L = C.list; birdT -= dt;
            if (on && !L.length && birdT < 0 && sunUp > 0.01) {
                birdT = 25 + Math.random() * 40; const a = Math.random() * 6.283, dx = Math.cos(a), dz = Math.sin(a), y = foc.y + 28 + Math.random() * 20, n = 3 + Math.floor(Math.random() * 5);
                for (let i = 0; i < n; i++) { const row = Math.ceil(i / 2), sd = i % 2 ? 1 : -1; L.push({ x: tx - dx * 130 - dx * row * 2.5 + -dz * sd * row * 2.2, z: tz - dz * 130 - dz * row * 2.5 + dx * sd * row * 2.2, y: y + Math.random(), dx, dz, ph: Math.random() * 6, gl: 0 }); }
            }
            if (!on) L.length = 0;
            L.forEach((b, i) => {
                b.x += b.dx * 11 * dt; b.z += b.dz * 11 * dt; b.y += Math.sin(t * 0.5 + b.ph) * 0.01; b.gl = (Math.sin(t * 0.4 + b.ph) > 0.3) ? 1 : 0;
                _q.setFromEuler(_e.set(0, Math.atan2(b.dx, b.dz), Math.sin(t * 0.7 + b.ph) * 0.15)); _s.setScalar(2.2); _p.set(b.x, b.y, b.z); C.m.setMatrixAt(i, _m.compose(_p, _q, _s)); C.fp.setXYZ(i, b.ph, b.gl ? 0.8 : 13, b.gl ? 0.08 : 0.75);
            });
            for (let i = L.length - 1; i >= 0; i--) if ((L[i].x - tx) * L[i].dx + (L[i].z - tz) * L[i].dz > 150) L.splice(i, 1);
            C.m.count = L.length; if (L.length) { C.m.instanceMatrix.needsUpdate = true; C.fp.needsUpdate = true; }
        }
        // kunang-kunang saat matahari rendah
        {
            const dusk = on ? 1 - sstep(4, 12, elev) : 0; fireflies.visible = dusk > 0.01; ffMat.uniforms.uOn.value = dusk;
            if (fireflies.visible) {
                const pa = ffGeo.attributes.position;
                FFP.forEach((f, i) => {
                    if (!f.ok || Math.hypot(f.x - tx, f.z - tz) > 18) { f.x = tx + (Math.random() * 2 - 1) * 15; f.z = tz + (Math.random() * 2 - 1) * 15; f.y = heightAt(f.x, f.z) + 0.3 + Math.random() * 1.4; f.ok = 1; }
                    f.vx += (Math.random() - 0.5) * dt * 0.6; f.vz += (Math.random() - 0.5) * dt * 0.6; f.vy += (Math.random() - 0.5) * dt * 0.3; f.vx *= 0.98; f.vz *= 0.98; f.vy *= 0.97; f.x += f.vx * dt; f.z += f.vz * dt; f.y += f.vy * dt;
                    const g = heightAt(f.x, f.z); if (f.y < g + 0.2) { f.y = g + 0.2; f.vy = Math.abs(f.vy); } if (f.y > g + 2) f.vy -= dt; pa.setXYZ(i, f.x, f.y, f.z);
                });
                pa.needsUpdate = true;
            }
        }
        // daun mengapung hanyut mengikuti arus
        {
            if (!on || !hasWater) fleaves.count = 0; else {
                let n = 0;
                FLT.forEach(l => {
                    let w = l.ok ? wlAt(l.x, l.z) : NaN;
                    if (!l.ok || w !== w || Math.hypot(l.x - tx, l.z - tz) > 26 || w - heightAt(l.x, l.z) < 0.03) { const p2 = wetNear(20); if (!p2) { l.ok = 0; return; } l.x = p2[0]; l.z = p2[1]; w = p2[2]; l.r = Math.random() * 6.283; l.w = (Math.random() - 0.5) * 0.6; l.s = 0.8 + Math.random() * 0.9; l.ok = 1; l.c = Math.random(); }
                    const [fx, fz] = flowAt(l.x, l.z); l.x += (fx * 0.35 + Math.sin(t * 0.3 + l.r) * 0.02) * dt; l.z += (fz * 0.35 + Math.cos(t * 0.27 + l.r) * 0.02) * dt; l.r += l.w * dt;
                    _q.setFromEuler(_e.set(Math.sin(t * 1.3 + l.r) * 0.06, l.r, Math.cos(t * 1.1 + l.r) * 0.06)); _s.setScalar(l.s * 0.9); _p.set(l.x, w + 0.006 + Math.sin(t * 1.5 + l.r) * 0.004, l.z); fleaves.setMatrixAt(n, _m.compose(_p, _q, _s));
                    fleaves.setColorAt(n, l.c < 0.4 ? _c.setRGB(1, 1, 1) : l.c < 0.7 ? _c.setRGB(1.35, 1.15, 0.7) : _c.setRGB(0.75, 1.05, 0.55)); n++;
                });
                fleaves.count = n; fleaves.instanceMatrix.needsUpdate = true; fleaves.instanceColor.needsUpdate = true;
            }
        }
        // ikan menyambar permukaan: ikan dekat permukaan menyesap, meninggalkan satu cincin riak yang melebar
        riseT -= dt;
        if (riseT < 0) {
            riseT = 3 + Math.random() * 7; const c = FISH.filter(f => Math.hypot(f.x - tx, f.z - tz) < 25 && FISH_SP[f.k].depth[0] < 0.5 && !(f.scare > 0) && f.st !== 'hide');
            if (c.length && on) { const f = c[Math.floor(Math.random() * c.length)]; LIFE_U.uRise.value[riseI++ % 4].set(f.x + Math.cos(f.h) * f.s * S.fishS * 0.45, f.z + Math.sin(f.h) * f.s * S.fishS * 0.45, t, 0.6 + Math.random() * 0.6); f.vy = 0.5; }
        }
    }
    /* ---------- loop per frame (kuas berjalan terus selama ditahan, seperti airbrush) ---------- */
    let lastT = performance.now();
    const BRUSH_COL = { paint: [0.25, 0.62, 1], foliage: [0.35, 1, 0.4], sculpt: [1, 0.62, 0.22], line: [1, 0.4, 0.25] };
    // Digerakkan render loop utama (TP.tick, sekali per frame yang digambar, setelah kamera final): culling memakai
    // kamera frame ini dan kerja tidak berjalan dua kali di layar 120 Hz. rAF sendiri hanya cadangan (menu jeda, editor tanpa loop).
    let tickedAt = -1e9;
    TP.tick = (now, dt) => { tickedAt = performance.now(); frame(now, dt); };
    function frameRaf(now) { requestAnimationFrame(frameRaf); if (performance.now() - tickedAt > 250) frame(now); }
    function frame(now, dtIn) {
        const dt = dtIn !== undefined ? Math.min(dtIn, 0.1) : Math.min((now - lastT) / 1000, 0.1); lastT = now;
        GU.uTime.value += dt;
        if (!TP.ready) return;
        TU.uSize.value = groundSize;
        if (VNW && VNW !== SEG() + 1) ensureWL(); // resolusi landscape diubah: data sungai lama tidak berlaku
        if (rvMesh && Math.abs(rvSize - SIZE()) > 1e-6) buildWater(); // ukuran map diubah
        updateWake(dt); updatePush(dt);
        updateFish(dt); NOISE.length = 0;
        if (typeof sunLight !== 'undefined' && sunLight) TU.uSun.value.copy(sunLight.position).sub(sunLight.target ? sunLight.target.position : _p.set(0, 0, 0)).normalize();
        updateLife(dt);
        const mode = TP.activeMode();
        if (painting && lastPtr) {
            if (!TP.isActive()) strokeEnd();
            else {
                updateHit(lastPtr);
                if (hit) {
                    S.size = brushSize(); S.strength = brushStrength();
                    const inv = ((S.invert !== (shiftDown || !!lastPtr.shiftKey)) !== strokeRight) !== strokeBaseInv;
                    if (mode === 'paint') { if (S.shape === 'tire') tireAt(hit.x, hit.z, dt, inv); else paintAt(hit.x, hit.z, dt, inv); }
                    else if (mode === 'foliage') foliageAt(hit.x, hit.z, dt, inv);
                    else if (mode === 'sculpt') { sculptAt(hit.x, hit.z, dt, inv); syncDuringSculpt(now); }
                }
            }
        }
        if (splatDirty && splatRect) { const gl = renderer.getContext(); uploadRegion(splat0, S0, SPL, splatRect, gl.RGBA); uploadRegion(splat1, S1, SPL, splatRect, gl.RGBA); uploadRegion(splat2, S2, SPL, splatRect, gl.RGBA); splatDirty = false; splatRect = null; }
        if (fDirty.size) { for (const k of fDirty) rebuildPlants(k); fDirty.clear(); }
        if (rutDirty) { const gl = renderer.getContext(); uploadRegion(rutTex, RM, RUT, rutRect || [0, 0, RUT - 1, RUT - 1], gl.RED); rutDirty = false; rutRect = null; }
        if (mode === 'line') { clPreview = hit && clDraft ? [+hit.x.toFixed(2), +hit.z.toFixed(2)] : null; if (clDraft) clVer++; }
        updateLineView();
        if (hit && TP.isActive() && mode === 'line') { TU.uBrush.value.set(hit.x, hit.z, 0.35, 0); TU.uBrushOn.value = 1; TU.uBrushCol.value.setRGB(...BRUSH_COL.line); }
        else if (hit && TP.isActive()) { TU.uBrush.value.set(hit.x, hit.z, brushSize(), S.falloff); TU.uBrushOn.value = 1; TU.uBrushCol.value.setRGB(...BRUSH_COL[mode]); }
        else TU.uBrushOn.value = 0;
        const f = getFocus(), camD = focusCamDist();
        // Pusat fade shader ikut fokus tiap frame: objek mengecil/membesar halus, tanpa loncatan
        fadeG.value.x = fadeL.value.x = fadeP.value.x = f.x; fadeG.value.y = fadeL.value.y = fadeP.value.y = f.z;
        PLANTS.forEach(P => { if (P._fade) { P._fade.value.x = f.x; P._fade.value.y = f.z; } });
        if (placeJob) runPlaceJob(PLACE_BUDGET_MS);
        else if (!painting && (Math.hypot(f.x - grassCenter.x, f.z - grassCenter.z) > PLACE_STEP || Math.abs(camD - grassCamD) > Math.max(6, grassCamD * 0.3))) placeGrass();
        if (!painting && Math.hypot(f.x - fCenter.x, f.z - fCenter.z) > Q.fdist * 0.15) rebuildAllPlants(true);
        if (rebuildQ.length) { // geser pemain: tanaman dibangun ulang bertahap (satu jenis per frame), tidak sekaligus
            const t0 = performance.now(); while (rebuildQ.length && performance.now() - t0 < (MOBILE ? 2 : 3)) rebuildPlants(rebuildQ.shift());
        }
        cullPlants(false);
    }
    requestAnimationFrame(frameRaf);

    /* ---------- aksi besar ---------- */
    function fillLayer() { bigChange(() => { for (let p = 0; p < SPL * SPL; p++) { W.fill(0, p * NL, p * NL + NL); W[p * NL + S.layer] = 1; } writeSplat(); }, 'Semua area diisi ' + LAYERS[S.layer].name); }
    function reAuto() {
        bigChange(autoPaint, 'Isi otomatis: tanah dan tanaman mengikuti lereng, cekungan, sungai, pohon dan batu');
        if (fDirty.size) { for (const k of fDirty) rebuildPlants(k); fDirty.clear(); }
        if (wlBox) setTimeout(buildWater, 0); // busa mengikuti batu yang ikut ditanam
    }
    function clearSplat() { RM.fill(128); rutDirty = true; rutRect = null; W.fill(0); writeSplat(); }
    function clearMap() {
        bigChange(() => {
            OM.forEach(m => m.fill(0));
            const P = HA(); for (let i = 1; i < P.length; i += 3) P[i] = 0;
            ensureWL(); WL.fill(NaN); WFX.fill(0); WFZ.fill(0); wlBox = null; genBase.fill(0); waterVer++; gbVer++;
            updateGeom();
            clearSplat();
            // Polos seperti Terra Paint: warna dasar kosong Terra di seluruh bidang (cat warna lama dihapus)
            if (typeof setTerrainPlaneColor === 'function') {
                setTerrainPlaneColor(TP.DEFAULT_BASE);
                const pk = document.getElementById('picker-plane-color'), lb = document.getElementById('label-plane-color');
                if (pk) pk.value = TP.DEFAULT_BASE; if (lb) lb.innerText = TP.DEFAULT_BASE;
            }
        }, 'Kanvas dikosongkan', true);
    }
    function newTerrain() {
        bigChange(() => {
            smartHills(); updateGeom();
            autoPaint();
        }, 'Perbukitan disesuaikan dengan sungai, pahatan dan pohon', true);
    }
    function clearPlants() {
        if (typeof saveState === 'function') saveState();
        FL.forEach(l => { l.length = 0; }); rebuildAllPlants(); toast('Semua tanaman dihapus');
    }
    TP.fillLayer = fillLayer; TP.autoPaint = reAuto; TP.clearMap = clearMap; TP.newTerrain = newTerrain; TP.clearPlants = clearPlants;

    /* ---------- kanvas kosong bawaan = Terra Paint ----------
     * 256 m datar & polos (warna kosong Terra .63/.6/.55), tanpa grid & lautan (dataran sampai cakrawala),
     * langit "Hutan sunyi", tone vignette Terra, dan awan Terra. Dipakai saat editor dibuka tanpa map. */
    TP.DEFAULT_BASE = '#a1998c';
    TP.applyDefaultCanvas = function () {
        const sz = 80, $id = id => document.getElementById(id); // map awal: 80 m x 80 m
        if (typeof setCanvasSize === 'function') setCanvasSize(sz, { immediate: true });
        if ($id('slider-canvas-size')) $id('slider-canvas-size').value = sz;
        if ($id('label-canvas-size')) $id('label-canvas-size').innerText = `${sz}m x ${sz}m`;
        if (typeof setTerrainPlaneColor === 'function') setTerrainPlaneColor(TP.DEFAULT_BASE);
        if ($id('picker-plane-color')) $id('picker-plane-color').value = TP.DEFAULT_BASE;
        if ($id('label-plane-color')) $id('label-plane-color').innerText = TP.DEFAULT_BASE;
        if (typeof studioGrid !== 'undefined') studioGrid.visible = false;
        if ($id('toggle-studio-grid')) $id('toggle-studio-grid').checked = false;
        if (typeof setOuterOceanEnabled === 'function') setOuterOceanEnabled(false);
        if ($id('check-outer-ocean')) $id('check-outer-ocean').checked = false;
        if (typeof applySkyPreset === 'function') { applySkyPreset('day'); if ($id('select-sky-preset')) $id('select-sky-preset').value = 'day'; }
        if (window.PandoraTone) PandoraTone.set('off', 1);
        if (window.PandoraClouds) { PandoraClouds.set('terra', 0, true); if (typeof window.refreshCloudControls === 'function') window.refreshCloudControls(); }
    };
    // Hanya di editor (map-storage ada) dan hanya bila belum ada map yang dibuka
    window.addEventListener('load', () => setTimeout(() => {
        if (typeof MapManagerUI === 'undefined') return;
        if (typeof currentActiveMapId !== 'undefined' && currentActiveMapId) return;
        TP.applyDefaultCanvas();
    }, 0));
    TP.heightAt = heightAt;
    TP.placeGrass = placeGrass; TP.rebuildAllPlants = rebuildAllPlants;
    // lapisan cat tanah paling dominan di titik dunia (dipakai suara langkah kaki): indeks LAYERS, -1 bila di luar peta
    TP.layerAt = (x, z) => {
        const gx = Math.floor(wToS(x)), gz = Math.floor(wToS(z));
        if (gx < 0 || gz < 0 || gx >= SPL || gz >= SPL || !W) return -1;
        const o = (gz * SPL + gx) * NL; let best = -1, bw = 0.05;
        for (let c = 0; c < NL; c++) if (W[o + c] > bw) { bw = W[o + c]; best = c; }
        return best;
    };
    TP.layerNames = LAYERS.map(l => l.name);
    TP.paintAt = paintAt; TP.sculptAt = sculptAt; TP.foliageAt = foliageAt; TP.tireAt = tireAt;
    TP.W = W; TP.FL = FL; TP.OM = OM; TP.RM = RM;
    // Pohon untuk burung (js/birds): posisi, tinggi tanah, tinggi puncak tajuk & jari-jari tajuk (dari bounding box geometri)
    const _treeBox = {};
    TP.treeSpots = function (out) {
        out = out || []; out.length = 0;
        for (const k of TREE_K) {
            if (!FL[k].length) continue;
            const P = PLANTS[k], ms = fMeshes[k];
            for (const it of FL[k]) {
                const v = (it.v || 0) % P.variants, key = k + ':' + v;
                let bb = _treeBox[key];
                if (!bb && ms && ms[v]) { const g = (ms[v].userData.full || ms[v]).geometry; if (!g.boundingBox) g.computeBoundingBox(); bb = _treeBox[key] = g.boundingBox; }
                const sy = Math.min(1.1, Math.max(0.95, it.sy));
                const top = bb ? bb.max.y * it.s * sy : 7 * it.s, rad = bb ? Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z) * it.s : 2.5 * it.s;
                out.push({ x: it.x, z: it.z, y: heightAt(it.x, it.z), h: top, r: rad, kind: P.id });
            }
        }
        return out;
    };
    TP.treeCount = () => TREE_K.reduce((n, k) => n + FL[k].length, 0);
    // Semak & tanaman rendah rimbun di sekitar (cx, cz) untuk burung yang turun mencari makan (js/birds)
    const BUSH_IDS = { bush: 1.1, fern: 0.8, broadleaf: 0.6, reed: 1.3 };
    TP.bushSpots = function (cx, cz, R, out, max) {
        out = out || []; out.length = 0; max = max || 80;
        PLANTS.forEach((P, k) => {
            const hh = BUSH_IDS[P.id]; if (!hh) return;
            const L = FL[k], step = Math.max(1, Math.floor(L.length / 600)); // peta besar: cukup sampel merata
            for (let i = (Math.random() * step) | 0; i < L.length && out.length < max * 4; i += step) {
                const it = L[i]; if (Math.hypot(it.x - cx, it.z - cz) > R) continue;
                if (!TP.dryAt(it.x, it.z, 0.5 * it.s)) continue;   // semak terendam / di tepi genangan: burung tidak turun ke air
                out.push({ x: it.x, z: it.z, y: heightAt(it.x, it.z), h: hh * it.s * it.sy, r: 0.5 * it.s, kind: P.id });
            }
        });
        for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = out[i]; out[i] = out[j]; out[j] = t; }
        if (out.length > max) out.length = max;
        return out;
    };
    /* ---------- impor tekstur PBR asli ---------- */
    function kindOf(name) {
        const n = name.toLowerCase();
        if (/(nor|normal|nrm)/.test(n)) return 'normal';
        if (/(rough)/.test(n)) return 'rough';
        if (/(ao|ambient|occlusion)/.test(n) && !/(albedo|diff|color)/.test(n)) return 'ao';
        if (/(disp|height|bump|depth)/.test(n)) return 'height';
        if (/(arm|metal|spec|gloss|opacity|mask)/.test(n)) return null;
        return 'albedo';
    }
    async function readPixels(file) {
        const bmp = await createImageBitmap(file); const c = document.createElement('canvas'); c.width = c.height = TEX;
        const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.translate(0, TEX); ctx.scale(1, -1); ctx.drawImage(bmp, 0, 0, TEX, TEX); if (bmp.close) bmp.close();
        return ctx.getImageData(0, 0, TEX, TEX).data;
    }
    async function importLayerTextures(files) {
        const L = S.layer, o = L * TEX * TEX * 4, N = TEX * TEX; const got = {};
        toast('Memproses tekstur…');
        for (const f of files) { const k = kindOf(f.name); if (k && !got[k]) got[k] = await readPixels(f); }
        if (!got.albedo && !got.normal && !got.height) { toast('File tidak dikenali'); return; }
        const A = ALB, B = NRA;
        if (got.albedo) for (let p = 0; p < N; p++) { A[o + p * 4] = got.albedo[p * 4]; A[o + p * 4 + 1] = got.albedo[p * 4 + 1]; A[o + p * 4 + 2] = got.albedo[p * 4 + 2]; }
        const lum = p => (A[o + p * 4] * 0.3 + A[o + p * 4 + 1] * 0.59 + A[o + p * 4 + 2] * 0.11);
        for (let p = 0; p < N; p++) A[o + p * 4 + 3] = got.height ? got.height[p * 4] : (got.albedo ? lum(p) : A[o + p * 4 + 3]);
        if (got.normal) for (let p = 0; p < N; p++) { B[o + p * 4] = got.normal[p * 4]; B[o + p * 4 + 1] = got.normal[p * 4 + 1]; }
        else for (let y = 0; y < TEX; y++) for (let x = 0; x < TEX; x++) {
            const hA = (xx, yy) => A[o + (((yy + TEX) % TEX) * TEX + ((xx + TEX) % TEX)) * 4 + 3] / 255;
            const nx = (hA(x - 1, y) - hA(x + 1, y)) * 4, ny = (hA(x, y - 1) - hA(x, y + 1)) * 4; const l = Math.hypot(nx, ny, 1); const p = (y * TEX + x) * 4;
            B[o + p] = (nx / l * 0.5 + 0.5) * 255; B[o + p + 1] = (ny / l * 0.5 + 0.5) * 255;
        }
        for (let p = 0; p < N; p++) {
            B[o + p * 4 + 2] = got.rough ? got.rough[p * 4] : (got.albedo ? 255 - lum(p) * 0.25 : B[o + p * 4 + 2]);
            B[o + p * 4 + 3] = got.ao ? got.ao[p * 4] : (got.albedo || got.height ? 140 + A[o + p * 4 + 3] * 0.45 : B[o + p * 4 + 3]);
        }
        texA.needsUpdate = texB.needsUpdate = true; if (ui) ui.drawThumb(L);
        toast(LAYERS[L].name + ': ' + Object.keys(got).join(', ') + ' dimuat');
    }
    function resetLayerTextures() {
        const L = S.layer, o = L * TEX * TEX * 4; if (!BAKED_A[L]) return;
        ALB.set(BAKED_A[L], o); NRA.set(BAKED_B[L], o); texA.needsUpdate = texB.needsUpdate = true; if (ui) ui.drawThumb(L); toast('Material bawaan dipulihkan');
    }

    /* ---------- UI panel (hanya di Studio; game hasil generate tidak punya panel) ---------- */
    function toast(t) { if (typeof PandoraToast !== 'undefined' && PandoraToast.show) PandoraToast.show(t, 'info'); }
    let ui = null;
    function selectLayer(i) { S.layer = i; if (ui) ui.selectLayer(i); }
    TP.setMode = function (m) {
        if (m !== 'paint' && m !== 'foliage' && m !== 'line') m = 'off';
        if (painting && m !== S.mode) strokeEnd();
        S.mode = m;
        if (m !== 'off') {
            const sel = document.getElementById('select-terrain-mode');
            if (sel && sel.value !== 'none') { sel.value = 'none'; sel.dispatchEvent(new Event('change')); }
            if (typeof unsetOtherTools === 'function') unsetOtherTools('terra');
        }
        if (ui) ui.syncMode();
        if (typeof updateToolControlsState === 'function') updateToolControlsState();
        if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
        if (typeof brushReticleGroup !== 'undefined' && TP.isActive()) brushReticleGroup.visible = false;
    };
    TP.modeLabel = function () {
        const m = TP.activeMode();
        if (m === 'paint') return 'Lukis Landscape: ' + LAYERS[S.layer].name + (S.shape === 'tire' ? ' (jejak roda)' : '');
        if (m === 'foliage') return 'Tanaman: ' + PLANTS[S.plant].name;
        if (m === 'line') return 'Garis collision: klik = titik, klik kanan / Enter = selesai, klik kanan di garis = hapus';
        return '';
    };

    function buildUI() {
        const root = document.getElementById('tp-panel');
        if (!root) return null;
        const $ = s => root.querySelector(s);
        const thumbs = [];
        const sliders = {};
        function slider(parent, key, label, min, max, step, fmt, on) {
            if (!parent) return;
            const row = document.createElement('div'); row.className = 'control-group';
            const id = 'tp-s-' + key.replace('.', '-');
            row.innerHTML = `<label for="${id}"><span>${label}</span><span class="val-badge"></span></label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}">`;
            const inp = row.querySelector('input'), out = row.querySelector('.val-badge');
            const get = () => key.startsWith('L.') ? LAYERS[S.layer][key.slice(2)] : S[key];
            const show = () => { inp.value = get(); out.textContent = fmt(+get()); };
            inp.addEventListener('input', () => { const v = +inp.value; if (key.startsWith('L.')) LAYERS[S.layer][key.slice(2)] = v; else S[key] = v; out.textContent = fmt(v); if (on) on(v); });
            parent.appendChild(row); sliders[key] = show; show();
        }
        const f2 = v => v.toFixed(2), pc = v => Math.round(v * 100) + '%';
        // Kuas
        const bs = $('#tp-brush-sliders');
        slider(bs, 'cliffH', 'Tinggi tebing', 2, 40, 0.5, v => v.toFixed(1) + ' m');
        slider(bs, 'falloff', 'Falloff', 0, 1, 0.01, pc);
        slider(bs, 'rough', 'Kasar tepi', 0, 1, 0.01, pc);
        slider(bs, 'gauge', 'Lebar roda', 0.8, 3, 0.05, v => v.toFixed(2) + ' m');
        root.querySelectorAll('#tp-shapes button').forEach(b => b.addEventListener('click', () => { S.shape = b.dataset.s; root.querySelectorAll('#tp-shapes button').forEach(x => x.classList.toggle('active', x === b)); if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD(); }));
        // Layer
        const ls = $('#tp-layer-sliders');
        slider(ls, 'L.scale', 'Skala tile', 0.5, 20, 0.1, v => v.toFixed(1) + ' m', () => { TU.uScale.value = LAYERS.map(l => l.scale); });
        slider(ls, 'L.n', 'Kekuatan normal', 0, 2.5, 0.01, f2, () => { TU.uNStr.value = LAYERS.map(l => l.n); });
        // Tampilan
        const look = $('#tp-look-sliders');
        slider(look, 'hblend', 'Height blend', 0, 1.5, 0.01, f2, v => { TU.uHB.value = v; });
        slider(look, 'nmul', 'Detail normal', 0, 2, 0.01, f2, v => { TU.uNMul.value = v; });
        slider(look, 'macro', 'Variasi makro', 0, 1, 0.01, pc, v => { TU.uMacro.value = v; });
        slider(look, 'bugD', 'Serangga', 0, 3, 0.1, v => v.toFixed(1) + 'x');
        slider(look, 'gdens', 'Kelebatan rumput', 0.1, 5, 0.05, v => Math.round(v * 100) + '%', () => placeGrass());
        slider(look, 'gh', 'Tinggi rumput', 0.3, 3, 0.05, v => v.toFixed(2) + 'x', () => placeGrass());
        slider(look, 'grng', 'Jarak sebaran rumput', 0.5, 3, 0.05, v => Math.round(Q.gr * v) + ' m', () => placeGrass());
        // Tanaman
        const fs = $('#tp-foliage-sliders');
        slider(fs, 'fdens', 'Kepadatan', 0.1, 3, 0.05, f2);
        slider(fs, 'fscale', 'Skala', 0.3, 3, 0.05, f2);
        slider(fs, 'fvar', 'Variasi skala', 0, 0.8, 0.01, pc);
        // Ikan
        const fsl = $('#tp-fish-sliders');
        slider(fsl, 'fishD', 'Daya tampung air', 0.2, 3, 0.1, v => v.toFixed(1) + 'x', () => { fishSync(); fishTotalUI(); });
        // Daftar jenis ikan di danau/sungai map ini: centang, populasi (ekor), ukuran per jenis
        const fsp = $('#tp-fish-species');
        function fishTotalUI() {
            const t = fsp && fsp.querySelector('.tp-fs-total'); if (!t) return;
            const sum = FISH_SP.reduce((a, P) => { const c = fishCfgOf(P.n); return a + (c.on ? c.n : 0); }, 0);
            t.textContent = sum + ' ekor' + (fishCap ? ' · air muat ' + fishCap : '');
            t.classList.toggle('over', !!fishCap && sum > fishCap);
            t.title = fishCap && sum > fishCap ? 'Air terlalu kecil: populasi dikurangi sebanding. Perluas air atau naikkan daya tampung.' : '';
        }
        function buildFishSpecies() {
            if (!fsp) return;
            const order = ['Umum', 'Sedang', 'Jarang', 'Langka', 'Epik', 'Legendaris'];
            const list = FISH_SP.map(P => P.n).sort((a, b) => order.indexOf(FISH_RARITY[a]) - order.indexOf(FISH_RARITY[b]));
            fsp.innerHTML = '<div class="tp-fs-head"><span>Jenis ikan di map ini</span><span class="tp-fs-total"></span></div>' + list.map(n => {
                const c = fishCfgOf(n), r = FISH_RARITY[n];
                return `<div class="tp-fs-row${c.on ? '' : ' off'}" data-n="${n}">
                    <label class="tp-fs-name"><input type="checkbox"${c.on ? ' checked' : ''}><b>${FISH_LABEL[n]}</b><i class="tp-fs-rar r-${r.toLowerCase()}">${r}</i></label>
                    <label class="tp-fs-ctl"><span>Populasi</span><input type="range" class="tp-fs-pop" min="0" max="30" step="1" value="${c.n}"><em>${c.n} ekor</em></label>
                    <label class="tp-fs-ctl"><span>Ukuran</span><input type="range" class="tp-fs-size" min="0.5" max="2" step="0.05" value="${c.size}"><em>${c.size.toFixed(2)}x</em></label>
                </div>`;
            }).join('');
            const total = fishTotalUI;
            total();
            let syncT = 0; const later = () => { clearTimeout(syncT); syncT = setTimeout(() => { fishSync(); fishTotalUI(); }, 120); };
            fsp.querySelectorAll('.tp-fs-row').forEach(row => {
                const c = fishCfgOf(row.dataset.n);
                row.querySelector('input[type=checkbox]').addEventListener('change', e => { c.on = e.target.checked; row.classList.toggle('off', !c.on); total(); later(); });
                const pop = row.querySelector('.tp-fs-pop'), size = row.querySelector('.tp-fs-size');
                pop.addEventListener('input', () => { c.n = +pop.value; pop.nextElementSibling.textContent = c.n + ' ekor'; total(); later(); });
                size.addEventListener('input', () => { c.size = +size.value; size.nextElementSibling.textContent = c.size.toFixed(2) + 'x'; fishResize(); });
            });
        }
        buildFishSpecies();
        TP._fishUI = fishTotalUI;
        const plantsEl = $('#tp-plants');
        plantsEl.innerHTML = PLANTS.map((p, i) => `<button type="button" class="tp-btn${i === S.plant ? ' active' : ''}" data-p="${i}">${p.name}</button>`).join('');
        plantsEl.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
            S.plant = +b.dataset.p; plantsEl.querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
            if (S.mode !== 'foliage') TP.setMode('foliage'); else if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
        }));
        // Layer list
        const layersEl = $('#tp-layers');
        layersEl.innerHTML = LAYERS.map((l, i) => `<button type="button" class="tp-ly" data-l="${i}"><canvas width="88" height="88"></canvas><span><b>${l.name}</b><i>${l.desc}</i></span><kbd>${(i + 1) % 10}</kbd></button>`).join('');
        layersEl.querySelectorAll('.tp-ly').forEach((b, i) => { thumbs[i] = b.querySelector('canvas'); b.addEventListener('click', () => { selectLayerUI(i); if (S.mode !== 'paint') TP.setMode('paint'); }); });
        function selectLayerUI(i) {
            S.layer = i; layersEl.querySelectorAll('.tp-ly').forEach((b, k) => b.classList.toggle('active', k === i));
            const ln = $('#tp-lname'); if (ln) ln.textContent = LAYERS[i].name;
            if (sliders['L.scale']) sliders['L.scale'](); if (sliders['L.n']) sliders['L.n']();
            if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
        }
        function drawThumb(L) {
            if (!thumbs[L] || !BAKED_A[L]) return;
            const big = document.createElement('canvas'); big.width = big.height = 128; const ctx = big.getContext('2d'), id = ctx.createImageData(128, 128), o = L * TEX * TEX * 4, st = TEX / 128;
            for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) { const s = o + ((y * st) * TEX + x * st) * 4, d = (y * 128 + x) * 4; id.data[d] = ALB[s]; id.data[d + 1] = ALB[s + 1]; id.data[d + 2] = ALB[s + 2]; id.data[d + 3] = 255; }
            ctx.putImageData(id, 0, 0); thumbs[L].getContext('2d').drawImage(big, 0, 0, 88, 88);
        }
        // Mode tabs
        const tabs = root.querySelectorAll('#tp-modes [data-tp-tab]');
        let shownTab = 'sculpt';
        function showTab(t) {
            shownTab = t;
            $('#tp-sec-sculpt').hidden = t !== 'sculpt'; $('#tp-sec-paint').hidden = t !== 'paint'; $('#tp-sec-foliage').hidden = t !== 'foliage'; const sl = $('#tp-sec-line'); if (sl) sl.hidden = t !== 'line';
            const sh = $('#tp-shape-tire'); if (sh) sh.hidden = t !== 'paint';
        }
        tabs.forEach(b => b.addEventListener('click', () => {
            const t = b.dataset.tpTab; showTab(t);
            if (t === 'sculpt') {
                if (S.mode !== 'off') TP.setMode('off');
                const sel = document.getElementById('select-terrain-mode');
                if (sel && sel.value === 'none') setSculptTool(lastTool);
            } else TP.setMode(t);
            syncMode();
        }));
        // Alat pahat (memilih nilai select-terrain-mode yang dipakai brush.js & HUD)
        let lastTool = 'raise';
        const toolsEl = $('#tp-tools');
        function setSculptTool(v) {
            const sel = document.getElementById('select-terrain-mode'); if (!sel) return;
            if (v !== 'none') lastTool = v;
            if (S.mode !== 'off') { S.mode = 'off'; }
            sel.value = v; sel.dispatchEvent(new Event('change'));
            if (v !== 'none' && typeof unsetOtherTools === 'function') unsetOtherTools('sculpt');
            syncMode();
        }
        toolsEl.querySelectorAll('button[data-t]').forEach(b => b.addEventListener('click', () => {
            const sel = document.getElementById('select-terrain-mode');
            setSculptTool(sel && sel.value === b.dataset.t ? 'none' : b.dataset.t);
        }));
        function syncMode() {
            const m = TP.activeMode();
            const sel = document.getElementById('select-terrain-mode');
            const sculptOn = sel && sel.value !== 'none';
            tabs.forEach(b => b.classList.toggle('active', b.dataset.tpTab === m || (b.dataset.tpTab === 'sculpt' && sculptOn && S.mode === 'off')));
            toolsEl.querySelectorAll('button[data-t]').forEach(b => b.classList.toggle('active', !!sel && sel.value === b.dataset.t));
            if (m === 'paint' || m === 'foliage' || m === 'line') { if (shownTab !== m) showTab(m); }
            else if (sculptOn && shownTab !== 'sculpt') showTab('sculpt');
            const ro = $('#tp-river-opts'); if (ro) ro.hidden = !(sel && sel.value === 'river');
        }
        const sel = document.getElementById('select-terrain-mode');
        if (sel) sel.addEventListener('change', syncMode);
        // Tombol
        const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', fn); };
        on('#tp-fill', fillLayer); on('#tp-autopaint', reAuto); on('#tp-autopaint2', reAuto);
        on('#tp-clear-map', clearMap); on('#tp-clear-map2', clearMap); on('#tp-new-terrain', newTerrain);
        on('#tp-clear-plants', clearPlants); on('#tp-reset-layer', resetLayerTextures);
        const toneEl = $('#tp-leaf-tone'); if (toneEl) toneEl.querySelectorAll('button[data-tone]').forEach(b => b.addEventListener('click', () => { S.leafTone = +b.dataset.tone; toneEl.querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b)); }));
        const recol = $('#tp-recolor'); if (recol) recol.addEventListener('change', e => { S.recolor = e.target.checked; if (S.recolor && S.mode !== 'foliage') TP.setMode('foliage'); });
        on('#tp-line-finish', lineFinish); on('#tp-line-undo', () => TP.undoLinePoint()); on('#tp-line-clear', () => TP.clearLines());
        const showL = $('#tp-line-show'); if (showL) { showL.checked = S.showLines; showL.addEventListener('change', e => { S.showLines = e.target.checked; clVer++; }); }
        const objOnly = $('#tp-objonly'); if (objOnly) objOnly.addEventListener('change', e => { S.objOnly = e.target.checked; });
        const grassOn = $('#tp-grass'); if (grassOn) grassOn.addEventListener('change', e => { S.grass = e.target.checked; placeGrass(); });
        const autoPl = $('#tp-autopl'); if (autoPl) { autoPl.checked = S.autoPl; autoPl.addEventListener('change', e => { S.autoPl = e.target.checked; }); }
        const inv = $('#tp-invert'); if (inv) inv.addEventListener('change', e => { S.invert = e.target.checked; });
        const fishOn = $('#tp-fish-on'); if (fishOn) fishOn.addEventListener('change', e => { S.fishOn = e.target.checked; fishSync(); });
        const imp = $('#tp-imp'); if (imp) imp.addEventListener('change', e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) importLayerTextures(files); });
        showTab('sculpt'); selectLayerUI(S.layer); syncMode();
        return {
            drawThumb, selectLayer: selectLayerUI, syncMode,
            drawAllThumbs() { for (let L = 0; L < NL; L++) drawThumb(L); },
            refresh() { Object.keys(sliders).forEach(k => sliders[k]()); const fo = $('#tp-fish-on'); if (fo) fo.checked = S.fishOn; buildFishSpecies(); fishResize(); }
        };
    }
    ui = buildUI();

    /* ---------- mulai: panggang material lalu aktifkan ---------- */
    function onQualityChange() {
        const wasLite = Q.lite, wasNear = Q.treeNear;
        computeQuality(); TU.uLod.value = Q.lod;
        if (wasLite !== Q.lite) { // shader ringan/penuh: kompilasi ulang material terrain & tanaman
            if (typeof groundMat !== 'undefined') groundMat.needsUpdate = true;
            fMeshes.forEach(ms => ms && ms.forEach(m => { m.material.needsUpdate = true; if (m.userData.far) m.userData.far.material.needsUpdate = true; }));
            lodGeoCache.clear();
        }
        if (wasLite !== Q.lite || wasNear !== Q.treeNear) fMeshes.forEach((ms, k) => ms && ms.forEach(m => applyLodGeo(m, k)));
        cullDirty = true;
        if (TP.ready) { placeGrass(); rebuildAllPlants(); }
    }
    if (typeof PandoraSettings !== 'undefined' && PandoraSettings.onChange) PandoraSettings.onChange(onQualityChange);
    TP.whenReady = new Promise(resolve => {
        if (!TP.enabled) { console.warn('Terra Paint: WebGL2 tidak tersedia, landscape PBR dimatikan'); resolve(false); return; }
        (async () => {
            try {
                if (document.readyState !== 'complete') await new Promise(r => window.addEventListener('load', r, { once: true }));
                await frameWait();
                if (!(await loadBaked())) { await bakeAll(); saveBaked(); }
                texA.needsUpdate = texB.needsUpdate = true;
                TU.uTerraReady.value = 1;
                TP.ready = true;
                { const ss = document.getElementById('select-sky-preset'); if (ss) TP.setAtmos(ss.value); }
                if (ui) ui.drawAllThumbs();
                writeSplat(); rebuildAllPlants(); placeGrass(); buildWater();
                resolve(true);
            } catch (err) {
                console.error('Terra Paint: gagal memanggang material', err);
                resolve(false);
            }
        })();
    });
})();
