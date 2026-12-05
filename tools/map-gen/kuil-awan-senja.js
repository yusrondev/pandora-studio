/* =========================================================
   GENERATOR MAP "Kuil Awan Senja"
   Dijalankan di Studio (index.html) yang sudah terbuka:
     const s = document.createElement('script'); s.src = 'tools/map-gen/kuil-awan-senja.js'; document.body.appendChild(s);
     await PandoraMapGen.kuilAwanSenja({ save: true });
   Membangun bentuk tanah, cat layer Terra Paint, tanaman 3D, air kolam, aset China Kit dari Asset Library,
   langit senja & tone, lalu menyimpan lewat api/maps.php seperti tombol Simpan.
   Deterministik: hasil sama setiap dijalankan.
   ========================================================= */
(function () {
    'use strict';
    const SIZE = 160;
    const LOWER_Y = 1.0;   // halaman bawah kuil
    const UPPER_Y = 4.1;   // teras atas (tinggi tangga batu 3.1 m)
    const WALL_X = 40.2;   // tembok samping
    const FRONT_Z = 28;    // tembok depan & gerbang Shanmen
    const BACK_Z = -42.5;  // tembok belakang
    const WATER_Y = 0.0;
    const POND = { x: 0, z: 45, rx: 22, rz: 6.8 };
    const PAGODA = { x: 33, z: -62, r: 9, y: 10.5 };

    // ---------- noise deterministik ----------
    function hash(x, y, s) { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
    function noise(x, y, s = 0) {
        const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
        const g = (i, j, dx, dy) => { const a = hash(i, j, s) * 6.2831853; return Math.cos(a) * dx + Math.sin(a) * dy; };
        const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
        const a = g(ix, iy, fx, fy), b = g(ix + 1, iy, fx - 1, fy), c = g(ix, iy + 1, fx, fy - 1), d = g(ix + 1, iy + 1, fx - 1, fy - 1);
        return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 1.4;
    }
    function fbm(x, y, o, s) { let t = 0, a = 0.5, f = 1, n = 0; for (let i = 0; i < o; i++) { t += a * noise(x * f, y * f, s + i); n += a; a *= 0.5; f *= 2.03; } return t / n; }
    function ridge(x, y, o, s) { let t = 0, a = 0.5, f = 1, n = 0, w = 1; for (let i = 0; i < o; i++) { let v = 1 - Math.abs(noise(x * f + 0.31, y * f + 0.77, s + i)); v *= v * w; w = Math.min(1, v * 1.7); t += a * v; n += a; a *= 0.5; f *= 2.1; } return t / n; }
    const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const lerp = (a, b, t) => a + (b - a) * t;
    let rs = 12345; const rand = () => { rs = (Math.imul(rs, 1664525) + 1013904223) >>> 0; return rs / 4294967296; };
    const rr = (a, b) => a + rand() * (b - a);

    // ---------- bentuk tanah ----------
    // jarak "persegi membulat" dari pusat: lembah berbentuk mangkuk
    const bowl = (x, z) => Math.pow(Math.pow(Math.abs(x), 3.2) + Math.pow(Math.abs(z * 1.05), 3.2), 1 / 3.2);
    function rectW(x, z, x0, x1, z0, z1, fall) { // 1 di dalam persegi, turun halus sejauh fall di luar
        const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1);
        return 1 - sstep(0, fall, Math.hypot(dx, dz));
    }
    function heightAt(x, z) {
        // padang bergelombang lembut
        let h = 0.55 + fbm(x / 38, z / 38, 4, 3) * 1.3 + fbm(x / 11, z / 11, 3, 9) * 0.25;
        // pegunungan mengelilingi lembah, tertinggi di utara (belakang kuil)
        const d = bowl(x, z), north = sstep(10, -60, z);
        const mount = sstep(46, 79, d) * (8 + 17 * Math.pow(ridge(x / 40, z / 40, 5, 41), 1.6)) * lerp(0.4, 1.4, north) * (1 - sstep(30, 0, Math.abs(x)) * sstep(40, 70, z) * 0.75);
        h += mount + sstep(-40, -78, z) * sstep(30, 60, Math.abs(x) + 30) * 4 * (0.6 + ridge(x / 18, z / 18, 4, 77));
        // bukit pagoda: dataran kecil di lereng utara-timur
        const pd = Math.hypot(x - PAGODA.x, z - PAGODA.z);
        h = lerp(h, PAGODA.y, 1 - sstep(PAGODA.r, PAGODA.r + 9, pd));
        // jalur masuk dari selatan, lebar ±4 m, naik pelan ke pelataran Shanmen
        const pathW = 1 - sstep(4, 15, Math.abs(x + Math.sin(z / 14) * 1.2 * sstep(56, 62, z)));
        const pathY = lerp(0.65, LOWER_Y, sstep(52, 36, z));
        h = lerp(h, pathY, pathW * sstep(88, 74, z) * sstep(26, 34, z) * 0.95);
        // pelataran depan gerbang
        h = lerp(h, LOWER_Y, rectW(x, z, -16, 16, FRONT_Z, FRONT_Z + 6, 5));
        // kolam di depan kuil
        const pq = Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz);
        h = lerp(h, -2.2 + fbm(x / 6, z / 6, 2, 5) * 0.3, 1 - sstep(0.62, 1.12, pq));
        // kompleks kuil: halaman bawah & teras atas datar, tanggul halus di luar tembok
        const inside = rectW(x, z, -WALL_X, WALL_X, BACK_Z, FRONT_Z, 7);
        const ty = z < 0 ? UPPER_Y : LOWER_Y;
        h = lerp(h, ty, inside);
        // di dalam tembok benar-benar rata (lantai halaman)
        if (Math.abs(x) <= WALL_X + 1 && z >= BACK_Z - 1 && z <= FRONT_Z + 1) h = ty;
        // tepi peta turun supaya tidak ada sudut menggantung
        const edge = Math.max(Math.abs(x), Math.abs(z));
        return h * (1 - sstep(76, 80, edge) * 0.4);
    }

    // ---------- objek ----------
    const LIB = {};
    async function loadLibrary() {
        const lib = await (await fetch('assets/imported/library.json', { cache: 'no-cache' })).json();
        Object.keys(lib).forEach(f => { const n = lib[f] && lib[f].name; if (n) LIB[n] = 'assets/imported/' + f; });
    }
    const objects = [];
    function put(name, x, z, rotY = 0, opts = {}) {
        const file = LIB[name];
        if (!file) { console.warn('[MapGen] Aset tidak ada di library:', name); return; }
        const n = objects.filter(o => o.file === file).length;
        objects.push({
            name: n ? `${name}.${String(n).padStart(3, '0')}` : name, file,
            posX: +x.toFixed(2), posY: +((opts.y !== undefined ? opts.y : getTerrainHeightFast(x, z)) + (opts.dy || 0)).toFixed(2), posZ: +z.toFixed(2),
            rotX: 0, rotY: Math.round(rotY), rotZ: 0, scale: opts.scale || 1, hasCollision: opts.collision !== false
        });
    }

    function placeArchitecture() {
        // Jalur masuk
        put('CN Gerbang - Paifang Batu Tua', 0, 63, 0);
        [[-3.4, 67.5], [3.4, 67.5], [-3.4, 57], [3.4, 57]].forEach(([x, z]) => put('CN Ornamen - Lentera Batu Tua', x, z, 0));
        put('CN Ornamen - Tiang Lampion Ganda Tua', -4.2, 72, 90); put('CN Ornamen - Tiang Lampion Ganda Tua', 4.2, 72, 90);
        put('CN Jembatan - Jembatan Batu Melengkung Tua', 0, POND.z, 90, { y: 0.25 });
        // Taman kolam
        put('CN Paviliun - Paviliun Segi Enam Tua', -30, 47, 70);
        put('CN Taman - Batu Taihu Tinggi', -14, 52.5, 20); put('CN Taman - Batu Taihu Rendah Lebar', 17, 38.5, -40);
        put('CN Taman - Batu Taihu Rendah Lebar', -19, 39, 130); put('CN Taman - Batu Taihu Tinggi', 23, 51, 200);
        put('CN Taman - Meja dan Bangku Batu Tua', -30, 56, 15);
        put('CN Paviliun - Paviliun Segi Empat Tua', 34, 54, -30);
        put('CN Properti - Dermaga Kayu Tua 9m', 18.5, 47.5, 90, { y: 0.15, collision: false });
        // Pelataran & gerbang Shanmen
        put('CN Kuil - Gerbang Gunung Shanmen Tua', 0, FRONT_Z, 0, { y: LOWER_Y });
        put('CN Ornamen - Singa Batu Jantan Tua', -9.6, FRONT_Z + 5.5, 0, { y: LOWER_Y });
        put('CN Ornamen - Singa Batu Betina Tua', 9.6, FRONT_Z + 5.5, 0, { y: LOWER_Y });
        put('CN Ornamen - Lentera Batu Tua', -6, FRONT_Z + 8.5, 0); put('CN Ornamen - Lentera Batu Tua', 6, FRONT_Z + 8.5, 0);
        // Tembok merah: depan (kiri-kanan Shanmen), samping, belakang
        [13.2, 23.6, 34.0].forEach(x => { put('CN Kuil - Tembok Kuil Merah Tua 10m', -x, FRONT_Z, 0, { y: LOWER_Y }); put('CN Kuil - Tembok Kuil Merah Tua 10m', x, FRONT_Z, 0, { y: LOWER_Y }); });
        [5.2, 15.6, 23.4].forEach(z => { put('CN Kuil - Tembok Kuil Merah Tua 10m', -WALL_X, z, 90, { y: LOWER_Y }); put('CN Kuil - Tembok Kuil Merah Tua 10m', WALL_X, z, 90, { y: LOWER_Y }); });
        [-5.2, -15.6, -26.0, -36.4].forEach(z => { put('CN Kuil - Tembok Kuil Merah Tua 10m', -WALL_X, z, 90, { y: UPPER_Y }); put('CN Kuil - Tembok Kuil Merah Tua 10m', WALL_X, z, 90, { y: UPPER_Y }); });
        [5.2, 15.6, 26.0, 36.4].forEach(x => { put('CN Kuil - Tembok Kuil Merah Tua 10m', -x, BACK_Z, 0, { y: UPPER_Y }); put('CN Kuil - Tembok Kuil Merah Tua 10m', x, BACK_Z, 0, { y: UPPER_Y }); });
        // Halaman bawah
        put('CN Menara - Menara Genderang Tua', -26, 13, 90, { y: LOWER_Y });
        put('CN Menara - Menara Lonceng Tua', 26, 13, -90, { y: LOWER_Y });
        put('CN Ornamen - Tungku Dupa Ding Perunggu Tua', 0, 14, 0, { y: LOWER_Y });
        [[-4.5, 21], [4.5, 21], [-4.5, 8], [4.5, 8]].forEach(([x, z]) => put('CN Ornamen - Lentera Batu Tua', x, z, 0, { y: LOWER_Y }));
        put('CN Ornamen - Untaian Lampion 8m Tua', 0, 18, 0, { y: LOWER_Y, collision: false });
        put('CN Ornamen - Untaian Lampion 8m Tua', 0, 10, 0, { y: LOWER_Y, collision: false });
        put('CN Ornamen - Prasasti Kura-kura Tua', -13, 6, 30, { y: LOWER_Y });
        put('CN Ornamen - Prasasti Batu Tua', 13, 6, -20, { y: LOWER_Y });
        put('CN Properti - Kelompok Gentong Keramik Tua', -34, 24, 0, { y: LOWER_Y });
        put('CN Properti - Sumur Batu Berkerekan Tua', 33, 24, 0, { y: LOWER_Y });
        // lantai batu jalur tengah
        [[0, 23], [0, 13], [0, 4.5]].forEach(([x, z]) => put('CN Ornamen - Lantai Halaman Batu Tua 10m', x, z, 0, { y: LOWER_Y + 0.01, collision: false }));
        // Tangga & langkan teras atas
        put('CN Ornamen - Tangga Batu Berpagar Tua', 0, 2.25, 0, { y: LOWER_Y });
        for (let k = 0; k < 5; k++) {
            const x = 2.9 + 3.15 + k * 6.3;
            put('CN Ornamen - Pagar Batu Berukir Tua 6m', -x, -0.35, 0, { y: UPPER_Y });
            put('CN Ornamen - Pagar Batu Berukir Tua 6m', x, -0.35, 0, { y: UPPER_Y });
        }
        // Teras atas
        put('CN Kuil - Aula Utama Atap Ganda Tua', 0, -26, 0, { y: UPPER_Y });
        put('CN Kuil - Kuil Kecil Sisi Tua', -27.5, -10, 90, { y: UPPER_Y });
        put('CN Kuil - Kuil Kecil Sisi Tua', 27.5, -10, -90, { y: UPPER_Y });
        put('CN Ornamen - Tungku Dupa Bertingkat Perunggu', 0, -8, 0, { y: UPPER_Y });
        [[-6, -4], [6, -4], [-6, -12], [6, -12]].forEach(([x, z]) => put('CN Ornamen - Lentera Batu Tua', x, z, 0, { y: UPPER_Y }));
        put('CN Ornamen - Lantai Halaman Batu Tua 10m', 0, -6.5, 0, { y: UPPER_Y + 0.01, collision: false });
        put('CN Properti - Lonceng Perunggu Berangka Kayu', -14, -3.5, 0, { y: UPPER_Y });
        put('CN Properti - Gong Perunggu Berangka Kayu', 14, -3.5, 0, { y: UPPER_Y });
        put('CN Taman - Batu Taihu Tinggi', -33, -36, 40, { y: UPPER_Y }); put('CN Taman - Batu Taihu Rendah Lebar', 34, -37, -20, { y: UPPER_Y });
        // Bambu & pinus di sudut halaman
        put('CN Tanaman - Rumpun Bambu B Rapat', -35, -34, 0, { y: UPPER_Y });
        put('CN Tanaman - Rumpun Bambu A', 35.5, -31, 120, { y: UPPER_Y });
        put('CN Tanaman - Pinus Tua B Meliuk', -17, -36, 30, { y: UPPER_Y });
        put('CN Tanaman - Pinus Tua B Meliuk', 18, -37.5, 200, { y: UPPER_Y });
        put('CN Tanaman - Pinus Muda C', -33, 20, 0, { y: LOWER_Y }); put('CN Tanaman - Pinus Muda C', 33, 19, 140, { y: LOWER_Y });
        // Pagoda di bukit belakang
        put('CN Pagoda - Pagoda Segi Delapan 7 Tingkat Tua', PAGODA.x, PAGODA.z, -25, { y: PAGODA.y });
        put('CN Ornamen - Lentera Batu Tua', PAGODA.x - 6, PAGODA.z + 6, 0, { y: PAGODA.y });
        put('CN Pagoda - Pagoda Batu Teritis Rapat Tua', -46, -55, 10);
        // Luar tembok: bambu, pinus di lereng
        [[-48, 18, 'A'], [-46, -2, 'B Rapat'], [47, 24, 'C Kecil'], [49, -18, 'A'], [-12, 66, 'C Kecil'], [12, 70, 'A'], [-40, 60, 'B Rapat']]
            .forEach(([x, z, v], i) => put('CN Tanaman - Rumpun Bambu ' + v, x, z, i * 47));
        [[-52, -30, 'Pinus Tua A'], [55, -36, 'Pinus Tua A'], [-58, 8, 'Pinus Tua B Meliuk'], [57, 2, 'Pinus Muda C'], [-26, -58, 'Pinus Tua A'], [8, -60, 'Pinus Tua B Meliuk'], [44, 40, 'Pinus Tua B Meliuk'], [-46, 40, 'Pinus Muda C'], [22, 68, 'Pinus Muda C']]
            .forEach(([x, z, n], i) => put('CN Tanaman - ' + n, x, z, i * 71));
    }

    // ---------- cat layer Terra Paint ----------
    function paintLayers() {
        const TP = window.TerraPaint, W = TP.W, SPL = 1024, NL = 9, w = new Float32Array(NL);
        const over = (L, a) => { if (a <= 0) return; a = Math.min(1, a); for (let c = 0; c < NL; c++) w[c] *= 1 - a; w[L] += a; };
        for (let y = 0; y < SPL; y++) for (let xI = 0; xI < SPL; xI++) {
            const x = (xI + 0.5) / SPL * SIZE - SIZE / 2, z = (y + 0.5) / SPL * SIZE - SIZE / 2;
            const h = getTerrainHeightFast(x, z);
            const gx = getTerrainHeightFast(x + 0.6, z) - getTerrainHeightFast(x - 0.6, z), gz = getTerrainHeightFast(x, z + 0.6) - getTerrainHeightFast(x, z - 0.6);
            const slope = Math.hypot(gx, gz) / 1.2;
            const n1 = fbm(x / 16, z / 16, 3, 7), n2 = noise(x / 4.5, z / 4.5, 9), n3 = fbm(x / 40, z / 40, 2, 11);
            w.fill(0);
            const dry = sstep(0.1, 0.5, n3 + n2 * 0.15) * 0.45; w[0] = 1 - dry; w[1] = dry;
            over(2, sstep(0.35, 0.6, n1 + n2 * 0.2) * 0.35);
            // pegunungan: rumput kering, tanah kering & batu di lereng curam
            const highland = sstep(6, 16, h);
            over(1, highland * 0.3);
            over(0, highland * sstep(-0.2, 0.3, n1) * 0.45); // lereng berumput
            over(8, highland * sstep(0.25, 0.6, n1 + 0.2) * 0.3);
            over(2, sstep(0.5, 0.75, slope + n2 * 0.08) * 0.5);
            over(4, sstep(0.75, 1.15, slope + n2 * 0.1));
            // kolam: lumpur & pasir di tepi
            const pq = Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz);
            over(6, (1 - sstep(0.95, 1.18, pq + n2 * 0.06)));
            over(5, (1 - sstep(1.05, 1.35, pq + n2 * 0.08)) * sstep(0.85, 1.05, pq) * 0.7);
            // jalur masuk: tanah, kerikil di tepi, daun kering di pinggir
            const px = Math.abs(x + Math.sin(z / 14) * 1.2 * sstep(56, 62, z));
            const onPath = (1 - sstep(2.2, 3.4, px + n2 * 0.5)) * sstep(84, 76, z) * sstep(30, 35, z) * (1 - sstep(0.8, 1.0, pq) * (Math.abs(z - POND.z) < 9 ? 1 : 0));
            over(2, onPath);
            over(3, (1 - sstep(3.0, 4.2, px + n2 * 0.6)) * sstep(3.0, 2.0, px) * sstep(84, 76, z) * sstep(30, 35, z) * 0.6);
            over(7, sstep(3.4, 4.2, px) * (1 - sstep(4.5, 8, px + n1 * 2)) * sstep(84, 76, z) * sstep(30, 36, z) * sstep(-0.2, 0.3, n2) * 0.7);
            // pelataran & halaman kuil: tanah padat berdebu + kerikil + daun gugur di tepi tembok
            const yard = rectW(x, z, -WALL_X, WALL_X, BACK_Z, FRONT_Z + 6, 0.5);
            if (yard > 0) {
                over(2, yard * 0.85);
                over(3, yard * sstep(-0.1, 0.35, n1 + n2 * 0.3) * 0.75);
                over(8, yard * sstep(0.2, 0.5, n2) * 0.35);
                const nearWall = Math.min(WALL_X - Math.abs(x), z - BACK_Z, FRONT_Z - z);
                over(7, yard * (1 - sstep(1, 6, nearWall + n2 * 2)) * 0.8);
                over(0, yard * sstep(0.35, 0.6, n1) * (1 - sstep(4, 10, nearWall)) * 0.5); // rumput tumbuh di sudut
            }
            // tebing teras (tangga & dinding penahan)
            over(4, sstep(1.1, 1.6, slope));
            // lereng bukit pagoda
            const pd = Math.hypot(x - PAGODA.x, z - PAGODA.z);
            over(8, (1 - sstep(PAGODA.r - 1, PAGODA.r + 1, pd)) * 0.8);
            W.set(w, (y * SPL + xI) * NL);
        }
    }

    // ---------- tanaman & objek Terra Paint ----------
    function plant(k, x, z, s, opts = {}) {
        const TP = window.TerraPaint, P = TP.PLANTS[k], v = 0.85 + rand() * 0.3, hue = (rand() - 0.5) * 0.12;
        TP.FL[k].push({ x: +x.toFixed(2), z: +z.toFixed(2), r: rand() * 6.283, s, sy: 0.8 + rand() * 0.4, tx: rand() * 2 - 1, tz: rand() * 2 - 1, v: Math.floor(rand() * P.variants), c: opts.mono ? [v, v, v] : [v * (1 + hue), v, v * (1 - hue)] });
    }
    const blocked = (x, z, pad = 0) => {
        if (Math.abs(x) <= WALL_X + 2 + pad && z >= BACK_Z - 2 - pad && z <= FRONT_Z + 9 + pad) return true; // kompleks kuil
        if (Math.abs(x) < 6 + pad && z > 26 && z < 84) return true;   // jalur
        if (Math.hypot((x - POND.x) / (POND.rx + 2 + pad), (z - POND.z) / (POND.rz + 2 + pad)) < 1) return true; // kolam
        if (Math.hypot(x - PAGODA.x, z - PAGODA.z) < PAGODA.r + pad) return true;
        return Math.max(Math.abs(x), Math.abs(z)) > 76;
    };
    function scatter(k, count, sMin, sMax, test, minD) {
        const TP = window.TerraPaint, list = TP.FL[k];
        for (let t = 0; t < count * 12 && list.length < count; t++) {
            const x = rr(-76, 76), z = rr(-76, 76);
            if (!test(x, z)) continue;
            if (minD && list.some(it => Math.hypot(it.x - x, it.z - z) < minD)) continue;
            plant(k, x, z, rr(sMin, sMax));
        }
    }
    function placeFoliage() {
        const TP = window.TerraPaint;
        TP.FL.forEach(l => { l.length = 0; });
        const H = getTerrainHeightFast;
        const slopeAt = (x, z) => Math.hypot(H(x + 0.6, z) - H(x - 0.6, z), H(x, z + 0.6) - H(x, z - 0.6)) / 1.2;
        const meadow = (x, z) => !blocked(x, z) && H(x, z) < 7 && slopeAt(x, z) < 0.35;
        const hills = (x, z) => !blocked(x, z, 2) && H(x, z) > 4 && slopeAt(x, z) < 0.6;
        // pohon besar rindang & pohon rimbun di padang dan kaki bukit
        scatter(9, 10, 1.1, 1.5, (x, z) => meadow(x, z) && Math.abs(x) > 14, 16);
        scatter(7, 26, 0.9, 1.4, (x, z) => (meadow(x, z) || hills(x, z)) && Math.abs(x) > 10, 9);
        scatter(5, 7, 0.9, 1.3, hills, 12);
        // semak, pakis, daun lebar di sela pohon & kaki tembok
        scatter(1, 140, 0.8, 1.4, (x, z) => meadow(x, z) || hills(x, z), 2.2);
        scatter(2, 180, 0.8, 1.3, (x, z) => !blocked(x, z) && (Math.abs(Math.abs(x) - WALL_X - 4) < 3.5 || slopeAt(x, z) > 0.15) && H(x, z) < 12, 1.4);
        scatter(10, 160, 0.8, 1.2, (x, z) => meadow(x, z) && noise(x / 9, z / 9, 31) > 0.05, 1.2);
        // bunga liar & semanggi di padang depan, gulma kering di bukit
        scatter(4, 700, 0.8, 1.2, (x, z) => meadow(x, z) && z > -10 && noise(x / 12, z / 12, 33) > -0.1, 0.5);
        scatter(11, 900, 0.8, 1.2, (x, z) => meadow(x, z) && noise(x / 10, z / 10, 35) > 0, 0.45);
        scatter(3, 500, 0.8, 1.3, (x, z) => hills(x, z) || (!blocked(x, z) && H(x, z) > 3), 0.6);
        // ilalang & batu berlumut di tepi kolam
        for (let i = 0; i < 260; i++) {
            const a = rand() * 6.283, q = 1.0 + rand() * 0.35;
            const x = POND.x + Math.cos(a) * POND.rx * q, z = POND.z + Math.sin(a) * POND.rz * q * 1.15;
            if (Math.abs(x) < 6) continue; // ujung jembatan
            plant(0, x, z, rr(0.8, 1.3));
        }
        for (let i = 0; i < 16; i++) {
            const a = rand() * 6.283, x = POND.x + Math.cos(a) * POND.rx * 1.08, z = POND.z + Math.sin(a) * POND.rz * 1.25;
            if (Math.abs(x) < 7) continue;
            plant(12, x, z, rr(0.9, 1.6), { mono: true });
        }
        scatter(12, 40, 0.8, 1.8, (x, z) => (meadow(x, z) || hills(x, z)), 4);
        scatter(6, 60, 0.6, 1.6, (x, z) => hills(x, z) && slopeAt(x, z) > 0.2, 3);
        scatter(16, 40, 0.8, 1.2, (x, z) => hills(x, z), 3);
        // rumput 3D di halaman kuil (tanpa mengubah tekstur) di sela batu
        const M = TP.OM[0], SPL = 1024;
        for (let y = 0; y < SPL; y++) for (let xI = 0; xI < SPL; xI++) {
            const x = (xI + 0.5) / SPL * SIZE - SIZE / 2, z = (y + 0.5) / SPL * SIZE - SIZE / 2;
            if (!(Math.abs(x) < WALL_X && z > BACK_Z && z < FRONT_Z)) continue;
            const g = sstep(0.25, 0.6, fbm(x / 6, z / 6, 3, 51)) * (Math.abs(x) > 6 ? 1 : 0);
            if (g > 0) M[y * SPL + xI] = Math.round(g * 200);
        }
    }

    function paintPond() {
        if (typeof clearAllWater === 'function') clearAllWater();
        if (typeof setWaterLevel === 'function') setWaterLevel(WATER_Y);
        for (let z = POND.z - POND.rz * 1.1; z <= POND.z + POND.rz * 1.1; z += 1.5) {
            for (let x = POND.x - POND.rx * 1.05; x <= POND.x + POND.rx * 1.05; x += 1.5) {
                if (Math.hypot((x - POND.x) / POND.rx, (z - POND.z) / POND.rz) > 1.02) continue;
                resetWaterStroke(); paintWaterAt({ x, y: 0, z }, 2.4, 'paint');
            }
        }
        resetWaterStroke();
    }

    async function kuilAwanSenja(opts = {}) {
        const TP = window.TerraPaint;
        if (!TP) throw new Error('TerraPaint belum dimuat');
        await TP.whenReady;
        rs = 12345;
        await loadLibrary();
        // 1. bentuk tanah
        setCanvasSize(SIZE, { immediate: true });
        const pos = groundGeo.attributes.position, seg = groundSegments, vn = seg + 1;
        for (let j = 0; j < vn; j++) for (let i = 0; i < vn; i++) {
            const x = (i / seg - 0.5) * SIZE, z = (j / seg - 0.5) * SIZE;
            pos.setY(j * vn + i, heightAt(x, z));
        }
        pos.updateRange.count = -1; pos.needsUpdate = true;
        groundGeo.computeVertexNormals(); groundGeo.computeBoundingBox(); groundGeo.computeBoundingSphere();
        if (typeof syncTerrainHeightToWater === 'function') syncTerrainHeightToWater();
        if (typeof setTerrainPlaneColor === 'function') setTerrainPlaneColor('#6f7a4c');
        // 2. air kolam
        paintPond();
        // 3. layer, tanaman, objek
        TP.load(null);
        paintLayers();
        placeFoliage();
        objects.length = 0;
        placeArchitecture();
        // 4. susun data map lengkap lewat serializer Studio, lalu terapkan
        const terra = TP.serialize();
        const data = serializeMapData('Kuil Awan Senja', null);
        data.terra = terra;
        data.importedObjects = objects;
        data.trees = []; data.rocks = []; data.flowers = []; data.ferns = []; data.bushes = []; data.activeGrass = []; data.foxes = []; data.itemBoxes = [];
        data.butterflies = [];
        for (let i = 0; i < 14; i++) {
            const a = rand() * 6.283, d = rr(6, 30);
            data.butterflies.push({ centerX: +(Math.cos(a) * d).toFixed(2), centerZ: +(52 + Math.sin(a) * d * 0.5).toFixed(2), hoverHeight: rr(1.2, 2.6), radiusX: rr(2, 5), radiusZ: rr(2, 5), flightSpeed: rr(0.5, 1.1), phase: rand() * 6.28, flapSpeed: rr(9, 14), type: 'spawn_butterfly_' + (i % 3 ? 'blue' : 'cyan'), theme: i % 3 ? 'blue' : 'cyan' });
        }
        data.playerSpawn = { x: 0, z: 74, rotY: Math.PI };
        data.water = Object.assign({}, data.water, { level: WATER_Y, waveAmp: 0.12, waveSpeed: 0.6, waveChop: 0.2, outerOcean: false });
        data.environment = Object.assign({}, data.environment, {
            canvasSize: SIZE, planeColor: '#6f7a4c', showGrid: false, skyPreset: 'sunset',
            sunAzimuth: 235, sunElevation: 16, windSpeed: 0.8, leafFall: 1.2,
            weather: { type: 'clear', intensity: 0.5 }, clouds: { shape: 'cumulus', coverage: 0.35 },
            tone: { preset: 'wukong_gold', intensity: 0.85 }
        });
        data.meta = Object.assign({}, data.meta || {}, { generator: 'tools/map-gen/kuil-awan-senja.js' });
        data._skipHistory = true;
        applyMapDataToScene(data);
        delete data._skipHistory;
        if (opts.save) {
            const resp = await fetch('api/maps.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
            const json = await resp.json();
            if (!json || !json.success) throw new Error('Gagal menyimpan map: ' + JSON.stringify(json));
            data.id = json.id; data.filename = json.filename;
        }
        return { objects: objects.length, plants: TP.FL.map((l, k) => [TP.PLANTS[k].id, l.length]).filter(a => a[1]), id: data.id, filename: data.filename };
    }

    window.PandoraMapGen = Object.assign(window.PandoraMapGen || {}, { kuilAwanSenja, heightAt });
})();
