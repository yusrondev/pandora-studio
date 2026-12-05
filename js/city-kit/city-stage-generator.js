/* ===================================================================
   GENERATOR STAGE KOTA (Pandora Studio)
   Membuat map kota besar yang padat dari komponen City Kit (Asset Library "CV ...")
   + jaringan Jalan Raya / Trotoar milik Pandora:
   - grid NB x NB blok; arteri Jalan Raya 4 lajur (tepi + tengah) dengan trotoar & lampu
     lalu lintas beranimasi, jalan kota 2 lajur (sudah bertrotoar) di antaranya
   - distrik: pusat kota (menara), gedung menengah, ruko/perumahan, industri, taman,
     plaza pasar, SPBU
   - gedung dijajarkan rapat menghadap jalan, halaman dalam berisi parkiran / pohon
   - perabot jalan: lampu, palem, bangku, tong sampah, hidran, rambu; mobil di lajur & parkiran
   Pemakaian (di halaman Studio): await PandoraCityStage.generate({ name: 'Kota Metropolis' })
   Hasil disimpan ke maps/ lewat api/maps.php lalu bisa dibuka dari daftar map.
   =================================================================== */
(function () {
    'use strict';

    function mulberry(seed) {
        let s = seed >>> 0;
        return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ s >>> 15, s | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    }

    const BUILD = {
        tower: ['Bangunan - Menara Kaca 30 Lantai', 'Bangunan - Pencakar Langit 44 Lantai', 'Bangunan - Menara 22 Lantai',
            'Gedung Varian - Menara Berpodium 16 Lantai', 'Gedung Varian - Menara Berpodium 26 Lantai', 'Gedung Varian - Menara Berpodium 36 Lantai', 'Gedung Varian - Menara Berpodium 46 Lantai',
            'Gedung Varian - Menara Antena Spire Kaca 24 Lantai', 'Gedung Varian - Menara Antena Spire Beton 20 Lantai', 'Gedung Varian - Mahkota LED Bertingkat Kaca 20 Lantai',
            'Gedung Varian - Mahkota Layar Kaca 18 Lantai', 'Gedung Varian - Setback Kue Pengantin Kaca 20 Lantai'],
        downtownFill: ['Gedung Varian - Mahkota Layar Beton 16 Lantai', 'Gedung Varian - Setback Kue Pengantin Beton 16 Lantai', 'Bangunan - Hotel Beton 12 Lantai',
            'Bangunan - Gedung Kaca 10 Lantai', 'Gedung Varian - Kaca Berpilar 12 Lantai', 'Gedung Varian - Kubah Kaca 12 Lantai', 'Bangunan - Kantor Beton 8 Lantai',
            'Gedung Varian - Atap Datar Kaca 8 Lantai', 'Gedung Varian - Beton Berpilar 10 Lantai', 'Gedung Varian - Art Deco Bertingkat Beton 14 Lantai'],
        mid: ['Bangunan - Apartemen Bata 10 Lantai', 'Bangunan - Apartemen Bata 6 Lantai', 'Bangunan - Apartemen Stucco 5 Lantai', 'Bangunan - Kantor Beton 8 Lantai',
            'Bangunan - Gedung Bata Bertingkat 18 Lantai', 'Gedung Varian - Art Deco Bertingkat Bata 14 Lantai', 'Gedung Varian - Atap Mansard Bata 7 Lantai',
            'Gedung Varian - Atap Mansard Beton 8 Lantai', 'Gedung Varian - Atap Mansard Stucco 7 Lantai', 'Gedung Varian - Atap Piramida Tembaga Beton 10 Lantai',
            'Gedung Varian - Atap Piramida Tembaga Stucco 8 Lantai', 'Gedung Varian - Kubah Beton 9 Lantai', 'Gedung Varian - Kubah Stucco 8 Lantai',
            'Gedung Varian - Cornice Bata 6 Lantai', 'Gedung Varian - Cornice Beton 6 Lantai', 'Gedung Varian - Cornice Stucco 6 Lantai',
            'Gedung Varian - Bata Bertangga Darurat 6 Lantai A', 'Gedung Varian - Bata Bertangga Darurat 6 Lantai B', 'Gedung Varian - Bata Bertangga Darurat 6 Lantai C', 'Gedung Varian - Bata Bertangga Darurat 6 Lantai D',
            'Gedung Varian - Setback Kue Pengantin Bata 16 Lantai', 'Gedung Varian - Setback Kue Pengantin Stucco 12 Lantai',
            'Gedung Varian - Stucco Berbalkon 5 Lantai A', 'Gedung Varian - Stucco Berbalkon 5 Lantai B', 'Gedung Varian - Atap Datar Beton 6 Lantai', 'Gedung Varian - Atap Datar Bata 5 Lantai'],
        low: ['Bangunan - Ruko Stucco 2 Lantai', 'Bangunan - Ruko Bata 3 Lantai', 'Bangunan - Ruko Beton 2 Lantai', 'Bangunan - Toko Kecil 1 Lantai',
            'Bangunan - Rumah Stucco 2 Lantai', 'Bangunan - Rumah Bata 3 Lantai', 'Bangunan - Rumah Stucco 4 Lantai',
            'Gedung Varian - Ruko Billboard Atap A', 'Gedung Varian - Ruko Billboard Atap B', 'Gedung Varian - Ruko Billboard Atap C', 'Gedung Varian - Ruko Billboard Atap D',
            'Gedung Varian - Atap Datar Stucco 4 Lantai', 'Gedung Varian - Stucco Berbalkon 5 Lantai C', 'Gedung Varian - Stucco Berbalkon 5 Lantai D'],
        industrial: ['Bangunan - Gudang', 'Gedung Varian - Atap Datar Gudang 2 Lantai']
    };
    const MISC = ['Perabot - Tong Sampah Hijau', 'Perabot - Tong Sampah Kawat', 'Perabot - Hidran', 'Perabot - Kotak Koran', 'Perabot - Kotak Surat',
        'Perabot - Meteran Parkir', 'Perabot - Rak Sepeda', 'Perabot - Pot Tanaman', 'Perabot - Bolar Kuning', 'Perabot - Mesin Minuman'];
    const CARS = ['Kendaraan - Sedan Putih', 'Kendaraan - Sedan Hitam', 'Kendaraan - Sedan Merah', 'Kendaraan - SUV Putih', 'Kendaraan - SUV Hitam', 'Kendaraan - SUV Merah',
        'Kendaraan - Sedan Perak', 'Kendaraan - Sedan Biru', 'Kendaraan - Pikap Putih', 'Kendaraan - Van Putih', 'Kendaraan - Coupe Kuning', 'Kendaraan - Coupe Merah'];
    const FLAT = /Zebra|Marka|Manhole|Got|Noda|Tambalan|Sampah -|Handuk|Garis/;

    async function generate(opts = {}) {
        const R = mulberry(opts.seed || 20261124);
        const pick = a => a[Math.floor(R() * a.length)];
        const rr = (a, b) => a + R() * (b - a);
        const log = opts.onProgress || ((m) => console.log('[CityStage]', m));

        /* ---------- aset ---------- */
        log('Membaca Asset Library…');
        const lib = (await (await fetch('api/asset-library.php', { cache: 'no-store' })).json()).assets || [];
        const byName = new Map(lib.filter(a => a.name.startsWith('CV ')).map(a => [a.name.slice(3), a]));
        if (!byName.size) throw new Error('Aset City Kit belum ada di library. Ekspor dulu dari City Kit.');
        const has = n => byName.has(n);
        const info = new Map(); // nama -> { file, c:[x,z], min:[x,y,z], max:[x,y,z] }
        async function ensure(n) {
            if (info.has(n)) return info.get(n);
            const a = byName.get(n);
            if (!a) return null;
            const m = await PandoraImportedObjects.loadModel(a.file);
            const b = new THREE.Box3().setFromObject(m.scene);
            const rec = { file: a.file, name: a.name, min: b.min.toArray(), max: b.max.toArray(), cx: (b.min.x + b.max.x) / 2, cz: (b.min.z + b.max.z) / 2, sx: b.max.x - b.min.x, sz: b.max.z - b.min.z };
            info.set(n, rec);
            return rec;
        }
        const wanted = [].concat(...Object.values(BUILD), MISC, CARS, ['Perabot - Lampu Jalan', 'Perabot - Bangku Taman', 'Perabot - Meja Kafe Berpayung',
            'Vegetasi - Palem Kelapa Kecil', 'Vegetasi - Palem Kelapa Sedang', 'Vegetasi - Palem Kelapa Besar', 'Vegetasi - Pohon Rindang Bulat', 'Vegetasi - Pohon Rindang Lebar',
            'Vegetasi - Pohon Rindang Tinggi', 'Vegetasi - Semak Daun', 'Vegetasi - Rumpun Semak', 'Vegetasi - Taman Bunga Campur', 'Jalan - Tiang Lampu Lalu Lintas', 'Jalan - Lahan Parkir dan Mobil',
            'Fasilitas - Air Mancur Besar', 'Fasilitas - Air Mancur Sedang', 'Fasilitas - Lapangan Basket', 'Fasilitas - Ayunan Taman', 'Fasilitas - Panggung dan Lampu Gantung',
            'Fasilitas - Kanopi SPBU', 'Fasilitas - Pompa Bensin', 'Fasilitas - Tiang Papan SPBU', 'Bangunan - Minimarket SPBU', 'Bangunan - Gedung Parkir 5 Lantai - berisi mobil',
            'Toko - Tumpukan Peti Kemas', 'Toko - Kios Pasar Merah', 'Toko - Kios Pasar Biru', 'Toko - Kios Pasar Hijau', 'Toko - Kios Pasar Oranye', 'Toko - Kios Pasar Ungu', 'Toko - Kios Pasar Pink',
            'Rambu - Rambu STOP', 'Rambu - Rambu Penyeberangan', 'Rambu - Rambu Dilarang Parkir', 'Rambu - Tiang Nama Jalan Ocean Ave - Vista Blvd', 'Rambu - Tiang Nama Jalan Palm St - Sunset Dr',
            'Perabot - Cerobong Uap Oranye', 'Jalan - Tutup Manhole Beruap']).filter(has);
        let done = 0;
        for (const n of wanted) { await ensure(n); if (++done % 10 === 0) log(`Memuat aset ${done}/${wanted.length}…`); }
        for (const k in BUILD) BUILD[k] = BUILD[k].filter(n => info.has(n));

        /* ---------- penempatan ---------- */
        const objects = [], counts = {};
        // titik asal lokal aset (x,z) diletakkan di (px,pz) dengan rotasi rotDeg; Pandora menaruh root di tengah bbox
        function placeOrigin(n, px, py, pz, rotDeg) {
            const a = info.get(n); if (!a) return null;
            const t = THREE.MathUtils.degToRad(rotDeg), c = Math.cos(t), s = Math.sin(t);
            const x = px + a.cx * c + a.cz * s, z = pz - a.cx * s + a.cz * c;
            return push(a, n, x, py + a.min[1], z, rotDeg);
        }
        // pusat bbox aset di (x,z)
        function placeCenter(n, x, y, z, rotDeg) {
            const a = info.get(n); if (!a) return null;
            return push(a, n, x, y + a.min[1], z, rotDeg);
        }
        function push(a, n, x, y, z, rotDeg) {
            counts[n] = (counts[n] || 0) + 1;
            const name = a.name + (counts[n] > 1 ? '.' + String(counts[n] - 1).padStart(3, '0') : '');
            objects.push({ name, file: a.file, posX: +x.toFixed(2), posY: +y.toFixed(3), posZ: +z.toFixed(2), rotX: 0, rotY: Math.round(rotDeg), rotZ: 0, scale: 1, hasCollision: !FLAT.test(n) });
            return true;
        }
        const footprint = (n, rot) => { const a = info.get(n); const q = ((rot % 180) + 180) % 180 === 90; return { w: q ? a.sz : a.sx, d: q ? a.sx : a.sz }; };

        /* ---------- grid jalan ---------- */
        const NB = opts.blocks || 6, P = 84, half = NB * P / 2;
        const rc = k => -half + k * P;
        const arterial = k => k === 0 || k === NB || k === NB / 2;
        const J4 = 7.2, J2 = 3.2, SW2 = 2.2, RUMBLE = 1, WALK4 = 3.5;
        const edgeOf = k => arterial(k) ? J4 + RUMBLE + WALK4 : J2 + SW2;   // tepi properti dari as jalan
        const nodes = [], nodeId = new Map(), segs = [];
        const node = (x, z) => { const key = x + ',' + z; if (!nodeId.has(key)) { nodeId.set(key, nodes.length); nodes.push([x, z]); } return nodeId.get(key); };
        for (let k = 0; k <= NB; k++) for (let m = 0; m < NB; m++) {
            const type = arterial(k) ? 'jalan4' : 'jalan2', lane = arterial(k) ? 3.6 : 3.2;
            segs.push([node(rc(k), rc(m)), node(rc(k), rc(m + 1)), type, lane]);   // sepanjang z
            segs.push([node(rc(m), rc(k)), node(rc(m + 1), rc(k)), type, lane]);   // sepanjang x
        }
        // trotoar di kedua sisi arteri, per ruas antar persimpangan
        for (let k = 0; k <= NB; k++) {
            if (!arterial(k)) continue;
            const off = J4 + RUMBLE + WALK4 / 2;
            for (let m = 0; m < NB; m++) {
                const a = rc(m) + edgeOf(m) + 0.3, b = rc(m + 1) - edgeOf(m + 1) - 0.3;
                for (const sg of [-1, 1]) {
                    const c = rc(k) + sg * off;
                    if (Math.abs(c) > half + 1 && (k === 0 || k === NB) && sg * (k === 0 ? -1 : 1) > 0) continue; // sisi luar kota: lewati
                    segs.push([node(c, a), node(c, b), 'trotoar', WALK4]);
                    segs.push([node(a, c), node(b, c), 'trotoar', WALK4]);
                }
            }
        }

        /* ---------- lampu lalu lintas & rambu persimpangan ---------- */
        log('Persimpangan…');
        const CORNER_ROT = [[1, 1, 0], [-1, 1, -90], [-1, -1, 180], [1, -1, 90]];
        for (let a = 0; a <= NB; a++) for (let b = 0; b <= NB; b++) {
            const x = rc(a), z = rc(b);
            if (arterial(a) && arterial(b)) {
                for (const [sx, sz, rot] of CORNER_ROT) placeOrigin('Jalan - Tiang Lampu Lalu Lintas', x + sx * (J4 + 1.2), 0.2, z + sz * (J4 + 1.2), rot);
            } else if (!arterial(a) && !arterial(b)) {
                const o = J2 + 0.9;
                placeOrigin('Rambu - Rambu STOP', x + o, 0.21, z + o, 0);
                placeOrigin('Rambu - Rambu STOP', x - o, 0.21, z - o, 180);
                placeOrigin(R() < .5 ? 'Rambu - Tiang Nama Jalan Ocean Ave - Vista Blvd' : 'Rambu - Tiang Nama Jalan Palm St - Sunset Dr', x - o, 0.21, z + o, 0);
            } else {
                const o = (arterial(a) ? J2 : J4) + 1.2;
                placeOrigin('Rambu - Rambu Penyeberangan', x + o * (arterial(a) ? 1.9 : 1), 0.21, z + o * (arterial(a) ? 1 : 1.9), 0);
            }
        }

        /* ---------- perabot trotoar & mobil di lajur ---------- */
        log('Perabot jalan…');
        for (let k = 0; k <= NB; k++) for (let m = 0; m < NB; m++) {
            const art = arterial(k), walkOff = art ? J4 + RUMBLE + WALK4 / 2 : J2 + 0.25 + SW2 * 0.55, y = art ? 0.2 : 0.21;
            const a0 = rc(m) + edgeOf(m) + 3, a1 = rc(m + 1) - edgeOf(m + 1) - 3;
            for (const axis of ['z', 'x']) for (const sg of [-1, 1]) {
                if ((k === 0 && sg < 0) || (k === NB && sg > 0)) continue; // sisi luar kota tanpa trotoar
                // titik di trotoar: t = posisi sepanjang jalan; rotasi supaya bagian depan (+z lokal) menghadap jalan
                const at = (t, extra) => axis === 'z' ? [rc(k) + sg * (walkOff + (extra || 0)), t] : [t, rc(k) + sg * (walkOff + (extra || 0))];
                const faceRoad = axis === 'z' ? (sg > 0 ? -90 : 90) : (sg > 0 ? 180 : 0);
                let lampIdx = 0;
                for (let t = a0 + 4; t < a1 - 2; t += 30) {
                    const [x, z] = at(t + (sg > 0 ? 15 : 0) % 30);
                    if ((axis === 'z' ? z : x) > a1 - 2) continue;
                    placeOrigin('Perabot - Lampu Jalan', x, y, z, faceRoad); lampIdx++;
                }
                for (let t = a0 + 11; t < a1 - 4; t += 15) {
                    const [x, z] = at(t + rr(-1.5, 1.5), art ? 0.6 : 0.4);
                    const r = R();
                    if (r < 0.32) placeOrigin(pick(['Vegetasi - Palem Kelapa Kecil', 'Vegetasi - Palem Kelapa Sedang']), x, y, z, rr(0, 360));
                    else if (r < 0.5) placeOrigin('Perabot - Bangku Taman', x, y, z, faceRoad);
                    else if (r < 0.88) placeOrigin(pick(MISC), x, y, z, faceRoad);
                }
                // mobil di lajur (lajur kanan sesuai arah)
                if (R() < 0.75) {
                    const lanes = art ? [1.8, 5.4] : [1.6];
                    const nCar = art ? 2 : 1;
                    for (let q = 0; q < nCar; q++) {
                        const t = rr(rc(m) + 14, rc(m + 1) - 14), lo = pick(lanes);
                        let x, z, rot;
                        if (axis === 'z') { x = rc(k) + sg * lo; z = t; rot = sg < 0 ? 0 : 180; } else { z = rc(k) + sg * lo; x = t; rot = sg > 0 ? 90 : -90; }
                        placeOrigin(pick(CARS.filter(has)), x, 0.03, z, rot);
                    }
                }
            }
        }

        /* ---------- distrik & blok ---------- */
        const C0 = Math.floor(NB / 2) - 1, C1 = Math.floor(NB / 2);
        const district = (i, j) => {
            if ((i === C0 || i === C1) && (j === C0 || j === C1)) return 'downtown';
            if (i === NB - 2 && j === 1) return 'park';
            if (i === 1 && j === NB - 2) return 'park';
            if (i === NB - 2 && j === NB - 2) return 'plaza';
            if (i === NB - 1 && j === NB - 1) return 'industrial';
            if (i === NB - 1 && j === NB - 2) return 'industrial';
            if (i === 0 && j === NB - 1) return 'gas';
            if (i === 1 && j === 1) return 'garage';
            if (i === 0 || j === 0 || i === NB - 1 || j === NB - 1) return 'low';
            return 'mid';
        };
        const parkBlocks = [];

        // jajarkan gedung di satu sisi blok; side: 'N','S','E','W'
        function frontRow(list, side, x0, z0, x1, z1, maxDepth) {
            const rot = { N: 0, S: 180, E: 90, W: -90 }[side];
            const along = (side === 'N' || side === 'S') ? [x0, x1] : [z0, z1];
            let cur = along[0] + 0.4, deepest = 0, guard = 0;
            while (cur < along[1] - 4 && guard++ < 40) {
                const opts2 = list.filter(n => { const f = footprint(n, rot); return f.d <= maxDepth && f.w <= along[1] - cur; });
                if (!opts2.length) break;
                const n = pick(opts2), f = footprint(n, rot), mid = cur + f.w / 2;
                let x, z;
                if (side === 'N') { x = mid; z = z1 - f.d / 2; }
                else if (side === 'S') { x = mid; z = z0 + f.d / 2; }
                else if (side === 'E') { z = mid; x = x1 - f.d / 2; }
                else { z = mid; x = x0 + f.d / 2; }
                placeCenter(n, x, 0, z, rot);
                deepest = Math.max(deepest, f.d);
                cur += f.w + rr(0.3, 1.2);
            }
            return deepest;
        }

        log('Gedung…');
        for (let i = 0; i < NB; i++) for (let j = 0; j < NB; j++) {
            const x0 = rc(i) + edgeOf(i) + 0.3, x1 = rc(i + 1) - edgeOf(i + 1) - 0.3;
            const z0 = rc(j) + edgeOf(j) + 0.3, z1 = rc(j + 1) - edgeOf(j + 1) - 0.3;
            const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, W = x1 - x0, D = z1 - z0;
            const d = district(i, j);
            if (d === 'downtown') {
                // empat menara di kuadran + plaza air mancur di tengah
                const q = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
                q.forEach(([sx, sz]) => {
                    const qx = cx + sx * W / 4, qz = cz + sz * D / 4, fits = BUILD.tower.filter(n => { const f = footprint(n, 0); return f.w <= W / 2 - 1 && f.d <= D / 2 - 1; });
                    const n = pick(fits.length ? fits : BUILD.downtownFill);
                    const rot = sz > 0 ? 0 : 180, f = footprint(n, rot);
                    placeCenter(n, qx + sx * (W / 4 - f.w / 2 - 0.5), 0, qz + sz * (D / 4 - f.d / 2 - 0.5), rot);
                });
                placeOrigin('Fasilitas - Air Mancur Sedang', cx, 0, cz, 0);
                for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; placeOrigin('Perabot - Bangku Taman', cx + Math.cos(a) * 9, 0, cz + Math.sin(a) * 9, -THREE.MathUtils.radToDeg(a) - 90); }
                for (const [sx, sz] of q) placeOrigin('Vegetasi - Palem Kelapa Besar', cx + sx * 6, 0, cz + sz * 6, rr(0, 360));
                continue;
            }
            if (d === 'park' || d === 'plaza') {
                if (d === 'park') parkBlocks.push({ x0, x1, z0, z1 });   // tanah rumput (plaza tetap paving)
                if (d === 'park') {
                    placeOrigin('Fasilitas - Air Mancur Besar', cx, 0, cz, 0);
                    // jalur taman diagonal bertemu di simpul tengah (persimpangan trotoar, bukan tumpang tindih)
                    const mid = node(cx, cz);
                    for (const [px, pz] of [[x0 + 3, z0 + 3], [x1 - 3, z1 - 3], [x0 + 3, z1 - 3], [x1 - 3, z0 + 3]]) segs.push([node(px, pz), mid, 'trotoar', 3]);
                    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + 0.39; placeOrigin('Perabot - Bangku Taman', cx + Math.cos(a) * 11, 0, cz + Math.sin(a) * 11, -THREE.MathUtils.radToDeg(a) - 90); }
                    placeOrigin('Fasilitas - Lapangan Basket', cx + W / 4 + 2, 0, cz, 90);
                    placeOrigin('Fasilitas - Ayunan Taman', cx - W / 4, 0, cz + 2, 0);
                    for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2; placeOrigin('Vegetasi - Taman Bunga Campur', cx + Math.cos(a) * 17, 0, cz + Math.sin(a) * 17, 0); }
                    for (let k = 0; k < 16; k++) {
                        const x = rr(x0 + 4, x1 - 4), z = rr(z0 + 4, z1 - 4);
                        if (Math.hypot(x - cx, z - cz) < 14 || Math.abs(Math.abs(x - cx) - Math.abs(z - cz)) < 4) continue;
                        placeOrigin(pick(['Vegetasi - Pohon Rindang Bulat', 'Vegetasi - Pohon Rindang Lebar', 'Vegetasi - Pohon Rindang Tinggi', 'Vegetasi - Palem Kelapa Sedang', 'Vegetasi - Rumpun Semak']), x, 0, z, rr(0, 360));
                    }
                    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) placeOrigin('Perabot - Lampu Jalan', cx + sx * 15, 0, cz + sz * 15, 0);
                } else {
                    const cols = ['Merah', 'Biru', 'Hijau', 'Oranye', 'Ungu', 'Pink'];
                    for (let k = 0; k < 6; k++) {
                        const x = x0 + 8 + k * (W - 16) / 5;
                        placeOrigin('Toko - Kios Pasar ' + cols[k], x, 0, cz - 10, 0);
                        placeOrigin('Toko - Kios Pasar ' + cols[(k + 3) % 6], x, 0, cz + 10, 180);
                    }
                    placeOrigin('Fasilitas - Panggung dan Lampu Gantung', cx, 0, z0 + 6, 0);
                    placeOrigin('Fasilitas - Air Mancur Sedang', cx, 0, cz, 0);
                    for (let k = 0; k < 6; k++) placeOrigin('Perabot - Meja Kafe Berpayung', rr(x0 + 5, x1 - 5), 0, rr(z1 - 10, z1 - 4), rr(0, 360));
                    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) placeOrigin('Vegetasi - Palem Kelapa Besar', cx + sx * (W / 2 - 4), 0, cz + sz * (D / 2 - 4), rr(0, 360));
                }
                continue;
            }
            if (d === 'gas') {
                placeOrigin('Fasilitas - Kanopi SPBU', cx + 6, 0, cz + 6, 0);
                for (const px of [-2, 6, 14]) for (const pz of [3, 9]) placeOrigin('Fasilitas - Pompa Bensin', cx + px, 0, cz + pz, 0);
                placeCenter('Bangunan - Minimarket SPBU', cx - W / 4, 0, z0 + 5, 180);
                placeOrigin('Fasilitas - Tiang Papan SPBU', x1 - 3, 0, z1 - 3, 0);
                frontRow(BUILD.low, 'W', x0, z0, x1, z1 - 34, 16);
                continue;
            }
            if (d === 'garage') {
                placeCenter('Bangunan - Gedung Parkir 5 Lantai - berisi mobil', cx, 0, cz, 0);
                continue;
            }
            const list = d === 'mid' ? BUILD.mid : d === 'industrial' ? BUILD.industrial : BUILD.low;
            const maxD = d === 'industrial' ? 22 : 19;
            const dn = frontRow(list, 'N', x0, z0, x1, z1, maxD);
            const ds = frontRow(list, 'S', x0, z0, x1, z1, maxD);
            const de = frontRow(list, 'E', x0, z0 + ds + 0.5, x1, z1 - dn - 0.5, maxD);
            const dw = frontRow(list, 'W', x0, z0 + ds + 0.5, x1, z1 - dn - 0.5, maxD);
            // halaman dalam
            const ix0 = x0 + dw + 1, ix1 = x1 - de - 1, iz0 = z0 + ds + 1, iz1 = z1 - dn - 1;
            if (ix1 - ix0 > 18 && iz1 - iz0 > 24) placeOrigin('Jalan - Lahan Parkir dan Mobil', (ix0 + ix1) / 2, 0, (iz0 + iz1) / 2, 0);
            else if (ix1 - ix0 > 8 && iz1 - iz0 > 8) {
                if (d === 'industrial') placeOrigin('Toko - Tumpukan Peti Kemas', (ix0 + ix1) / 2, 0, (iz0 + iz1) / 2, 0);
                else for (let k = 0; k < 3; k++) placeOrigin(pick(['Vegetasi - Pohon Rindang Bulat', 'Vegetasi - Semak Daun', 'Vegetasi - Palem Kelapa Kecil']), rr(ix0 + 2, ix1 - 2), 0, rr(iz0 + 2, iz1 - 2), rr(0, 360));
            }
            if (d === 'industrial' && R() < .8) placeOrigin('Perabot - Cerobong Uap Oranye', rr(ix0 + 1, ix1 - 1), 0, rr(iz0 + 1, iz1 - 1), 0);
        }

        /* ---------- warna tanah: paving di kota, rumput di taman ---------- */
        const size = Math.ceil((NB * P + 80) / 20) * 20;
        const segN = typeof terrainSegmentsFor === 'function' ? terrainSegmentsFor(size) : 100;
        const colors = new Array((segN + 1) * (segN + 1) * 3);
        const pave = new THREE.Color(opts.groundColor || '#a9a49b'), grass = new THREE.Color('#6f8f3e'), edge = new THREE.Color('#8d8a80');
        for (let r = 0; r <= segN; r++) for (let c = 0; c <= segN; c++) {
            const x = -size / 2 + c * size / segN, z = -size / 2 + r * size / segN, o = (r * (segN + 1) + c) * 3;
            let col = Math.abs(x) > half + 14 || Math.abs(z) > half + 14 ? edge : pave;
            if (parkBlocks.some(b => x > b.x0 - 0.5 && x < b.x1 + 0.5 && z > b.z0 - 0.5 && z < b.z1 + 0.5)) col = grass;
            const n = (Math.sin(x * 0.13) * Math.cos(z * 0.11)) * 0.02;
            colors[o] = +(col.r + n).toFixed(3); colors[o + 1] = +(col.g + n).toFixed(3); colors[o + 2] = +(col.b + n).toFixed(3);
        }

        /* ---------- susun map ---------- */
        const tpl = await (await fetch('maps/blank.json', { cache: 'no-store' })).json();
        const map = Object.assign({}, tpl, {
            id: opts.id || null,
            name: opts.name || 'Kota Metropolis',
            environment: Object.assign({}, tpl.environment, {
                canvasSize: size, planeColor: opts.groundColor || '#a9a49b', showGrid: false, skyPreset: 'day',
                sunAzimuth: 225, sunElevation: 38, clouds: { shape: 'cumulus', coverage: 0.25 }, weather: { type: 'clear', intensity: 0.7 }
            }),
            terrain: { heights: null, colors },
            roads: { v: 2, dust: false, nodes, segs },
            importedObjects: objects,
            playerSpawn: { x: rc(Math.floor(NB / 2)) + J4 + RUMBLE + WALK4 / 2, z: rc(Math.floor(NB / 2)) + 30, rotY: 0 },
            activeGrass: [], trees: [], rocks: [], flowers: [], ferns: [], bushes: [], butterflies: [], foxes: [], itemBoxes: [], portals: [], triggers: []
        });
        delete map.filename; delete map.updatedAt; delete map.createdAt;
        map.meta = Object.assign({}, tpl.meta || {}, { cityStage: { blocks: NB, objects: objects.length, seed: opts.seed || 20261124 } });

        if (opts.save !== false) {
            log(`Menyimpan map (${objects.length} objek, ${segs.length} ruas jalan)…`);
            const res = await fetch('api/maps.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(map) });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || 'Gagal menyimpan map');
            map.id = json.id;
        }
        log('Selesai.');
        return { map, objects: objects.length, roads: segs.length, size };
    }

    window.PandoraCityStage = { generate };
})();
