/* ===================================================================
   KATALOG CITY KIT
   Satu resep = satu aset GLB. build() dijalankan dengan akumulator artifact
   yang sudah dikosongkan (PG, SG, ACC, LISTS, PALMS, TREES, ...) dan scene.add
   yang ditangkap, jadi resep cukup memanggil fungsi pembangun asli artifact
   di sekitar titik (0,0,0). Objek tambahan (mis. mesh beranimasi) dikembalikan
   lewat { objects, animations }.
   flat: dekal/marka datar (tanpa tabrakan di Pandora)
   block: blok kota besar (pohon rindang hanya ikut bila opsi dicentang)
   =================================================================== */
window.CityKitCatalog = function (K) {
    'use strict';
    const C = [];
    const add = (cat, id, name, build, extra = {}) => C.push({ cat, id, name, build, ...extra });
    const one = (geo, mat, name, t = {}) => K.bake(geo, mat, [t], name);
    const titleCase = s => s.toLowerCase().replace(/(^|\s|-)\S/g, m => m.toUpperCase());

    /* ================= JALAN & LALU LINTAS ================= */
    function asphalt(w, d, name) {
        const g = new THREE.PlaneGeometry(w, d);
        roadGeoUV(g, ROAD_TILE);
        g.rotateX(-Math.PI / 2);
        return one(g, roadMat, name || 'asphalt');
    }

    function signalCorner(cx, cz, sx, sz, axis) {
        const px = cx + sx * (R / 2 + 1.2), pz = cz + sz * (R / 2 + 1.2), h = 7.3;
        const arm = axis === 'z' ? [-sx, 0] : [0, -sz], armLen = 10.8, f = axis === 'z' ? [0, sz] : [sx, 0];
        const ry = axis === 'z' ? (sz > 0 ? 0 : Math.PI) : (sx > 0 ? Math.PI / 2 : -Math.PI / 2);
        const P3 = (g, c, x, y, z, rx = 0, rz = 0) => SGP.push(G(g, c, x, y, z, rx, 0, rz));
        P3(cyl(.12, .18, h, 14), '#6a6f73', px, h / 2, pz); P3(cyl(.27, .31, .18, 14), '#585c60', px, .09, pz); P3(box(.3, .5, .22), '#585c60', px, .5, pz + .18);
        P3(cyl(.055, .1, armLen, 10), '#6a6f73', px + arm[0] * armLen / 2, h - .3, pz + arm[1] * armLen / 2, arm[1] ? (arm[1] > 0 ? Math.PI / 2 : -Math.PI / 2) : 0, arm[0] ? (arm[0] < 0 ? Math.PI / 2 : -Math.PI / 2) : 0);
        P3(sph(.14, 10, 8), '#6a6f73', px, h + .1, pz);
        for (const dist of [5.9, 9.9]) {
            const hx = px + arm[0] * dist, hz = pz + arm[1] * dist;
            SGP.push(G(cyl(.03, .03, .5, 6), '#2a2d30', hx, h - .5, hz));
            sigHead(hx, h - 1.3, hz, ry, axis);
        }
        sigHead(px + f[0] * .42, 3.1, pz + f[1] * .42, ry, axis);
        for (const [axisX, fdir] of [['z', [-sx, 0]], ['x', [0, -sz]]]) {
            const ryp = fdir[0] ? (fdir[0] > 0 ? Math.PI / 2 : -Math.PI / 2) : (fdir[1] > 0 ? 0 : Math.PI);
            PEDH(px + fdir[0] * .3, 2.55, pz + fdir[1] * .3, ryp, axisX);
            SGP.push(G(box(.14, .2, .08), '#c9a21a', px + fdir[0] * .24 + (fdir[0] ? 0 : .12), 1.1, pz + fdir[1] * .24 + (fdir[1] ? 0 : .12)));
        }
    }

    // Lampu sinyal & penyeberangan dianimasikan lewat skala (STEP) mengikuti siklus asli 46 detik
    function signalLights(prefix) {
        const T = SIG.T, times = [];
        for (let t = 0; t <= T + 1e-6; t += .5) times.push(+t.toFixed(3));
        const objects = [], tracks = [];
        const disc = new THREE.CircleGeometry(.14, 24), sq = new THREE.PlaneGeometry(.26, .26);
        const led = (hex) => K.kitMat('led' + hex, () => new THREE.MeshBasicMaterial({ map: ledTex, color: hex }));
        const icon = (tex, hex) => K.kitMat('ped' + tex.uuid + hex, () => new THREE.MeshBasicMaterial({ map: tex, color: hex, alphaTest: .4 }));
        const place = (geo, mat, l, push, name) => {
            const m = new THREE.Mesh(geo, mat);
            m.position.set(l.x + Math.sin(l.ry) * push, l.y, l.z + Math.cos(l.ry) * push);
            m.rotation.y = l.ry;
            if (name) m.name = name;
            objects.push(m);
            return m;
        };
        const scaleTrack = (name, on) => {
            const v = [];
            times.forEach(t => { const s = on(t) ? 1 : .001; v.push(s, s, s); });
            tracks.push(new THREE.VectorKeyframeTrack(name + '.scale', times, v, THREE.InterpolateDiscrete));
        };
        const haloG = new THREE.PlaneGeometry(.9, .9);
        const halo = (k) => K.kitMat('halo' + k, () => K.tagged(new THREE.MeshBasicMaterial({ map: radial('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), color: new THREE.Color(...LAMPH[k]), transparent: true, opacity: .22, depthWrite: false }), { night: 'halo' }));
        lampList.forEach((l, i) => {
            const m = lampMeta[i];
            place(disc, led(LAMPC[m.kind][1]), l, 0);
            const name = `${prefix}_lamp${i}`;
            const on = place(disc, led(LAMPC[m.kind][0]), l, .004, name);
            const h = new THREE.Mesh(haloG, halo(m.kind)); h.position.z = .06; on.add(h);
            scaleTrack(name, t => { const st = sigState(m.axis, t % T); return (st === 'r' && m.kind === 0) || (st === 'y' && m.kind === 1) || (st === 'g' && m.kind === 2); });
        });
        pedList.forEach((l, i) => {
            const m = pedMeta[i];
            place(sq, icon(handTex, 0x120800), l, 0);
            place(sq, icon(walkTex, 0x0a0c10), l, .001);
            const hn = `${prefix}_hand${i}`, wn = `${prefix}_walk${i}`;
            place(sq, icon(handTex, 0xff6a10), l, .004, hn);
            place(sq, icon(walkTex, 0xf2f8ff), l, .005, wn);
            scaleTrack(hn, t => { const s = pedSt(m.axis, t % T); return s === 'h' || (s === 'f' && Math.floor(t * 2) % 2 === 1); });
            scaleTrack(wn, t => pedSt(m.axis, t % T) === 'w');
        });
        return { objects, clip: new THREE.AnimationClip(prefix + '_cycle', T, tracks) };
    }

    function sidewalkBlock() {
        const g = new THREE.BoxGeometry(B, blockTop, B), u = g.attributes.uv;
        for (let k = 8; k < 12; k++) u.setXY(k, u.getX(k) * B / 6, u.getY(k) * B / 6);
        g.translate(0, blockTop / 2, 0);
        const m = new THREE.Mesh(g, K.clean([curbMat, curbMat, sideMat, curbMat, curbMat, curbMat]));
        m.name = 'sidewalk';
        const Gt = [];
        for (let s = 0; s < 4; s++) {
            const gg = new THREE.PlaneGeometry(.95, B, 1, 1), uu = gg.attributes.uv;
            for (let q = 0; q < uu.count; q++) uu.setY(q, uu.getY(q) * B / 8);
            gg.rotateX(-Math.PI / 2);
            const h = B / 2 + .475;
            if (s === 1) gg.translate(h, .034, 0);
            else if (s === 3) { gg.rotateY(Math.PI); gg.translate(-h, .034, 0); }
            else if (s === 0) { gg.rotateY(Math.PI / 2); gg.translate(0, .034, -h); }
            else { gg.rotateY(-Math.PI / 2); gg.translate(0, .034, h); }
            Gt.push(gg);
        }
        return [m, one(K.mergeGeos(Gt), gutterMat, 'gutter'), K.marker({ type: 'block', size: B })];
    }

    const roadSeg = (k) => () => {
        const len = P - R;
        const objects = [asphalt(R, len), K.marker({ type: 'road', len })];
        roadMarks('z', 0, k);
        const keep = MK.filter(g => { g.computeBoundingBox(); return Math.abs((g.boundingBox.min.z + g.boundingBox.max.z) / 2) <= len / 2 + .01; });
        MK.length = 0; MK.push(...keep);
        const T = [];
        for (const off of [-6.3, -2.3, 2.3, 6.3]) {
            const tg = new THREE.PlaneGeometry(2.05, len), u = tg.attributes.uv;
            for (let i = 0; i < u.count; i++) u.setY(i, u.getY(i) * len / 8);
            tg.rotateX(-Math.PI / 2); tg.translate(off, .033, 0); T.push(tg);
        }
        objects.push(one(K.mergeGeos(T), trackMat, 'tire_tracks'));
        return { objects };
    };
    add('Jalan', 'jalan_ruas', 'Ruas Jalan 58 m (marka, zebra, bekas ban)', roadSeg(2), { flat: true });
    add('Jalan', 'jalan_ruas_tepi', 'Ruas Jalan Tepi 58 m (tanpa zebra)', roadSeg(0), { flat: true });
    add('Jalan', 'jalan_promenade', 'Trotoar Promenade 10 x 80 m', () => {
        const g = new THREE.BoxGeometry(10, .17, 80), u = g.attributes.uv;
        for (let k = 8; k < 12; k++) u.setXY(k, u.getX(k) * 10 / 6, u.getY(k) * 80 / 6);
        g.translate(0, .085, 0);
        const m = new THREE.Mesh(g, K.clean([curbMat, curbMat, sideMat, curbMat, curbMat, curbMat])); m.name = 'promenade';
        return { objects: [m] };
    }, { flat: true });
    add('Jalan', 'jalan_simpang', 'Persimpangan + 4 Lampu Lalu Lintas', () => {
        const objects = [asphalt(R, R), K.marker({ type: 'node' })];
        for (const [sx, sz, axis] of [[1, 1, 'z'], [-1, 1, 'x'], [-1, -1, 'z'], [1, -1, 'x']]) signalCorner(0, 0, sx, sz, axis);
        const s = signalLights('simpang');
        return { objects: objects.concat(s.objects), animations: [s.clip] };
    }, { anim: true });
    add('Jalan', 'jalan_tiang_sinyal', 'Tiang Lampu Lalu Lintas', () => {
        signalCorner(-(R / 2 + 1.2), -(R / 2 + 1.2), 1, 1, 'z');
        const s = signalLights('sinyal');
        return { objects: s.objects, animations: [s.clip] };
    }, { anim: true });
    add('Jalan', 'jalan_trotoar', 'Blok Trotoar 58 m + Got', () => ({ objects: sidewalkBlock() }), { flat: true });
    add('Jalan', 'jalan_zebra', 'Zebra Cross', () => { for (let i = 0; i < 15; i++) strip((i - 7) * 1.35, 0, .62, 3.2, WH); }, { flat: true });
    add('Jalan', 'jalan_garis_henti', 'Garis Henti', () => { strip(0, 0, 7.5, .45, WH); }, { flat: true });
    add('Jalan', 'jalan_kuning_ganda', 'Marka Kuning Ganda 10 m', () => { strip(-.2, 0, .15, 10, YL); strip(.2, 0, .15, 10, YL); }, { flat: true });
    add('Jalan', 'jalan_putus', 'Marka Putus-putus 27 m', () => { for (let i = 0; i < 3; i++) strip(0, -9 + i * 9, .14, 3, WH); }, { flat: true });
    add('Jalan', 'jalan_parkir_tepi', 'Marka Parkir Tepi 10 m', () => { strip(0, 0, .14, 10, WH); for (let i = 0; i < 2; i++) strip(1.4, -3.2 + i * 6.4, 2.6, .12, WH); }, { flat: true });
    add('Jalan', 'jalan_manhole', 'Tutup Manhole', () => {
        const g = new THREE.CircleGeometry(.46, 24); g.rotateX(-Math.PI / 2);
        return { objects: [one(g, K.kitMat('man', () => new THREE.MeshStandardMaterial({ map: manTex, roughness: .6, metalness: .5 })), 'manhole', { y: .01 })] };
    }, { flat: true });
    add('Jalan', 'jalan_manhole_uap', 'Tutup Manhole Beruap', () => {
        const g = new THREE.CircleGeometry(.46, 24); g.rotateX(-Math.PI / 2);
        return { objects: [one(g, K.kitMat('man', () => new THREE.MeshStandardMaterial({ map: manTex, roughness: .6, metalness: .5 })), 'manhole', { y: .01 }), K.marker({ type: 'steam', n: 20, h: 6.5, w: .34, sp: 1.1, a: .8, spread: .35 }, 0, .1, 0)] };
    }, { flat: true });
    add('Jalan', 'jalan_got', 'Saringan Got', () => {
        const g = new THREE.PlaneGeometry(1.1, .42); g.rotateX(-Math.PI / 2);
        return { objects: [one(g, K.kitMat('drain', () => new THREE.MeshStandardMaterial({ map: drainTex, roughness: .6, metalness: .4 })), 'drain', { y: .01 })] };
    }, { flat: true });
    add('Jalan', 'jalan_noda_oli', 'Noda Oli', () => {
        const g = new THREE.CircleGeometry(1, 10); g.rotateX(-Math.PI / 2);
        return { objects: [one(g, K.kitMat('oil', () => new THREE.MeshBasicMaterial({ map: radial('rgba(10,10,10,.34)', 'rgba(10,10,10,0)'), transparent: true, depthWrite: false })), 'oil', { y: .01, s: 2.2, sz: .8 })] };
    }, { flat: true });
    add('Jalan', 'jalan_tambalan', 'Tambalan Aspal', () => {
        const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2);
        return { objects: [one(g, K.kitMat('patch', () => new THREE.MeshStandardMaterial({ color: 0x2c2b2b, transparent: true, opacity: .22, depthWrite: false, roughness: .95 })), 'patch', { y: .01, sx: 4.5, sz: 2.2 })] };
    }, { flat: true });
    add('Jalan', 'jalan_parkiran', 'Lahan Parkir + Mobil', () => { parkingLot(0, 0, 8, 11, .7); });
    add('Jalan', 'jalan_tol', 'Jalan Tol Layang 32 m', () => {
        const L = 32, Y = FWY;
        PG.push(G(box(26, 1.2, L), '#9a968c', 0, Y, 0), G(box(.6, 1.1, L), '#b8b4a8', -12.8, Y + 1.1, 0), G(box(.6, 1.1, L), '#b8b4a8', 12.8, Y + 1.1, 0), G(box(.8, .9, L), '#8d897f', 0, Y + 1, 0));
        PG.push(G(box(3, Y - .6, 3.2), '#a39f95', -6, (Y - .6) / 2, 0), G(box(3, Y - .6, 3.2), '#a39f95', 6, (Y - .6) / 2, 0), G(box(24, 1.6, 3.4), '#9a968c', 0, Y - .9, 0));
        PG.push(G(cyl(.1, .13, 8, 6), '#555', -12.4, Y + 4.5, -6), G(box(.3, .15, 2.2), '#ddd', -11.4, Y + 8.4, -6), G(cyl(.1, .13, 8, 6), '#555', 12.4, Y + 4.5, -6), G(box(.3, .15, 2.2), '#ddd', 11.4, Y + 8.4, -6));
        const mk = (w, d, col, x, z) => { const a = new THREE.PlaneGeometry(w, d); a.rotateX(-Math.PI / 2); MK2.push(G(a, col, x, Y + .62, z)); };
        for (const z of [-11, 0, 11]) for (const x of [-6.5, 6.5]) mk(.14, 5, WH, x, z);
        mk(.15, L, YL, .3, 0); mk(.15, L, YL, -.3, 0);
        return { objects: [K.marker({ type: 'freeway', len: L }, 0, Y + .62, 0)] };
    });
    add('Jalan', 'jalan_tiang_listrik', 'Tiang Listrik', () => utilityPole(0, 0, false));
    add('Jalan', 'jalan_tiang_trafo', 'Tiang Listrik + Trafo', () => utilityPole(0, 0, true));
    add('Jalan', 'jalan_kabel', 'Tiang + Kabel Listrik 40 m', () => {
        utilityPole(0, -20, false); utilityPole(0, 20, true);
        const wires = [];
        for (const o of [-1, -.4, .4, 1]) {
            let px = o, py = 9.9, pz = -20;
            for (let q = 1; q <= 10; q++) { const f = q / 10, nz = -20 + 40 * f, ny = 9.9 - 1.1 * 4 * f * (1 - f); wires.push(px, py, pz, o, ny, nz); py = ny; pz = nz; }
        }
        const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
        return { objects: [new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x1a1a1a }))] };
    });
    add('Jalan', 'jalan_kabel_saja', 'Kabel Listrik 40 m (tanpa tiang)', () => {
        const wires = [];
        for (const o of [-1, -.4, .4, 1]) {
            let py = 9.9, pz = -20;
            for (let q = 1; q <= 10; q++) { const f = q / 10, nz = -20 + 40 * f, ny = 9.9 - 1.1 * 4 * f * (1 - f); wires.push(o, py, pz, o, ny, nz); py = ny; pz = nz; }
        }
        const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
        return { objects: [new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x1a1a1a }))] };
    }, { flat: true });
    function utilityPole(x, z, trafo) {
        PG.push(G(cyl(.13, .19, 10.4, 10), '#5a4630', x, 5.2, z), G(box(2.4, .13, .13), '#4a3a28', x, 9.53, z), G(box(2.0, .11, .11), '#4a3a28', x, 8.73, z), G(box(.12, 1.2, .12), '#4a3a28', x + .55, 9.03, z, 0, 0, .6));
        for (const o of [-1, -.4, .4, 1]) PG.push(G(cyl(.04, .05, .2, 8), '#8ab0b8', x + o, 9.68, z));
        if (trafo) PG.push(G(cyl(.3, .3, .75, 12), '#7a7f82', x + .5, 7.53, z), G(cyl(.07, .07, .1, 8), '#222', x + .5, 7.98, z));
    }
    add('Jalan', 'jalan_halte', 'Halte Bus', () => {
        const mk = (g, col, lx, ly, lz, rx = 0) => place(G(g, col, lx, ly, lz, rx), 0, .17, 0, 0);
        for (const sx of [-1.6, 1.6]) for (const sz of [-.7, .7]) PG.push(mk(box(.07, 2.5, .07), '#2a2d30', sx, 1.25, sz));
        PG.push(mk(box(3.5, .1, 1.7), '#2a2d30', 0, 2.55, 0), mk(box(3.3, .05, .5), '#d8d8d0', 0, 2.62, -.5), mk(box(1.8, .06, .5), '#6a4a2a', 0, .48, -.5), mk(box(.06, .5, .5), '#2a2d30', -.8, .25, -.5), mk(box(.06, .5, .5), '#2a2d30', .8, .25, -.5));
        const gl = [mk(box(3.2, 2.2, .03), '#aac8d4', 0, 1.25, -.72), mk(box(.03, 2.2, 1.3), '#aac8d4', -1.6, 1.25, 0), mk(box(.03, 2.2, 1.3), '#aac8d4', 1.6, 1.25, 0)];
        SG.push(place(G(signQuad(ri(0, 31), 1.05, 1.7, 0, 0, 0, 0), null, 1.8, 1.25, -.1, 0, Math.PI / 2, 0), 0, .17, 0, 0));
        PG.push(mk(box(.08, 1.9, 1.15), '#222', 1.75, 1.25, -.1));
        const glass = K.kitMat('shelterGlass', () => new THREE.MeshStandardMaterial({ color: 0xcfe6ee, roughness: .05, metalness: .2, transparent: true, opacity: .28, side: THREE.DoubleSide, depthWrite: false }));
        return { objects: [one(merge(gl), glass, 'glass')] };
    });

    /* ================= RAMBU ================= */
    const SIGN_NAMES = ['Rambu STOP', 'Rambu Batas Kecepatan 35', 'Rambu Dilarang Parkir', 'Rambu Satu Arah', 'Rambu Penyeberangan', 'Rambu Halte Bus', 'Rambu Dilarang Buang Sampah', 'Rambu Dilarang Masuk'];
    SIGN_NAMES.forEach((n, i) => add('Rambu', 'rambu_' + i, n, () => { if (i === 4) postSign(0, 0, 0, i, 2.6, .7, .7); else postSign(0, 0, 0, i); }));
    [['Ocean Ave', 'Vista Blvd', 0, 0], ['Palm St', 'Sunset Dr', 1, 1], ['Ocean Ave', 'Sunset Dr', 0, 1], ['Palm St', 'Vista Blvd', 1, 0]].forEach(([a, b, i, j]) =>
        add('Rambu', `rambu_nama_${i}${j}`, `Tiang Nama Jalan ${a} - ${b}`, () => {
            PG.push(G(cyl(.05, .06, 3.2, 8), '#6b7075', 0, 1.77, 0));
            signPlate(8 + i, 1.5, .3, 0, 3.2, 0, 0, .32, .66);
            signPlate(10 + j, 1.5, .3, 0, 2.85, 0, Math.PI / 2, .32, .66);
        }));

    /* ================= PERABOT JALAN ================= */
    const LIB_NAMES = {
        lamp: 'Lampu Jalan', bin: 'Tong Sampah Hijau', binW: 'Tong Sampah Kawat', cart: 'Gerobak Hijau', cartb: 'Gerobak Biru', dump: 'Kontainer Sampah',
        hydr: 'Hidran', bench: 'Bangku Taman', mail: 'Kotak Surat', meter: 'Meteran Parkir', bollard: 'Bolar Kuning', news: 'Kotak Koran',
        crate: 'Tumpukan Kardus', wcrate: 'Peti Kayu', bags: 'Kantong Sampah', cone: 'Kerucut Lalu Lintas', plant: 'Pot Tanaman', rack: 'Rak Sepeda',
        vend: 'Mesin Minuman', barr: 'Barikade', pallet: 'Palet Kayu', cafe: 'Meja Kafe Berpayung', sandw: 'Papan Menu Berdiri'
    };
    Object.keys(LIB_NAMES).forEach(k => add('Perabot', 'perabot_' + k, LIB_NAMES[k], () => {
        if (k === 'lamp') LAMPS.push({ x: 0, y: 0, z: 0, ry: 0 });
        else LISTS[k].push({ x: 0, y: 0, z: 0, ry: 0, s: 1 });
    }));
    add('Perabot', 'perabot_cerobong_uap', 'Cerobong Uap Oranye', () => ({ objects: [one(LIBSTK.p, propP, 'stack_paint'), one(LIBSTK.m, propM, 'stack_metal'), K.marker({ type: 'steam', n: 34, h: 16, w: .68, sp: 1.55, a: 1, spread: .7 }, 0, 3.45, 0)] }));

    /* ================= ATAP & FASAD ================= */
    const ROOF_NAMES = {
        hvacA: 'AC Sentral Kecil', hvacB: 'AC Sentral Besar', cond: 'Kondensor AC', tankWood: 'Tangki Air Kayu', tankSteel: 'Tangki Air Baja',
        vent: 'Ventilasi Atap', dome: 'Kubah Ventilasi', skylight: 'Skylight', bulk: 'Rumah Tangga Atap', dish: 'Parabola', cell: 'Antena BTS',
        duct: 'Saluran Udara', solar: 'Panel Surya', cool: 'Menara Pendingin', chim: 'Cerobong Bata', hatch: 'Pintu Atap', pipe: 'Pipa Atap', flag: 'Tiang Bendera'
    };
    Object.keys(ROOF_NAMES).forEach(k => add('Atap', 'atap_' + k, ROOF_NAMES[k], () => { LISTR[k].push({ x: 0, y: 0, z: 0, ry: 0, s: 1 }); }));
    add('Atap', 'fasad_ac_jendela', 'AC Jendela', () => {
        const A = (g, c, lx, ly, lz) => PG.push(G(g, c, lx, ly, lz));
        A(box(.86, .52, .5), '#d4d6d6', 0, 0, 0); A(box(.88, .05, .52), '#bfc2c2', 0, .27, 0); A(box(.7, .34, .04), '#2a2d30', 0, -.02, .27);
        for (let q = 0; q < 6; q++) A(box(.66, .018, .05), '#9a9ea2', 0, -.15 + q * .062, .29);
        A(box(.14, .08, .03), '#8a9096', .3, .2, .27); A(box(.05, .05, .05), '#4a8fd0', .34, .2, .29); A(box(.7, .04, .4), '#8a8d90', 0, -.3, .05);
        A(box(.04, .18, .05), '#777', -.3, -.4, .2); A(box(.04, .18, .05), '#777', .3, -.4, .2); A(cyl(.015, .015, .3, 6), '#999', -.38, -.38, 0);
    });
    add('Atap', 'fasad_balkon', 'Balkon Besi', () => {
        PG.push(G(box(2.6, .14, 1.2), '#a9a59b', 0, 0, 0), G(box(2.62, .05, .06), '#23262a', 0, 1.0, .58), G(box(.06, .05, 1.2), '#23262a', 1.28, 1.0, 0), G(box(.06, .05, 1.2), '#23262a', -1.28, 1.0, 0), G(box(2.62, .04, .05), '#23262a', 0, .16, .58));
        for (let q = 0; q <= 12; q++) PG.push(G(box(.025, .86, .025), '#23262a', -1.25 + q * .208, .58, .58));
        for (let q = 1; q < 5; q++) for (const sg of [-1, 1]) PG.push(G(box(.025, .86, .025), '#23262a', 1.28 * sg, .58, -.58 + q * .24));
    });
    add('Atap', 'fasad_tangga_darurat', 'Tangga Darurat 4 Lantai', () => {
        for (let f = 1; f <= 4; f++) {
            const yy = f * FLR;
            PG.push(G(box(2.6, .08, .9), '#25282b', 0, yy, 0), G(box(2.6, .7, .04), '#2c2f32', 0, yy + .4, .4), G(box(.8, .06, 2.5), '#25282b', 1, yy + FLR / 2, 0));
        }
    });
    [[3, 20], [11, 24], [7, 28], [21, 15]].forEach(([a, b], n) => add('Atap', 'atap_billboard_' + n, `Billboard ${titleCase(SIGNS[a][0])}`, () => {
        PG.push(G(box(.25, 3.2, .25), '#4a4d50', -2.5, 1.6, 0), G(box(.25, 3.2, .25), '#4a4d50', 2.5, 1.6, 0), G(box(7.4, 3.9, .3), '#2b2d30', 0, 4.2, 0));
        SG.push(G(signQuad(a, 7, 3.5, 0, 0, 0, 0), null, 0, 4.2, .17, 0, 0, 0), G(signQuad(b, 7, 3.5, 0, 0, 0, 0), null, 0, 4.2, -.17, 0, Math.PI, 0));
        PG.push(G(box(.2, .2, 1), '#222', -2, 6.4, .5), G(box(.2, .2, 1), '#222', 2, 6.4, .5));
    }));

    /* ================= BANGUNAN ================= */
    const BLD = [
        ['ruko_stucco_2', 'Ruko Stucco 2 Lantai', 3, 15, 2, 'stucco', { shop: true }],
        ['ruko_bata_3', 'Ruko Bata 3 Lantai', 4, 15, 3, 'brick', { shop: true }],
        ['ruko_beton_2', 'Ruko Beton 2 Lantai', 3, 15, 2, 'concrete', { shop: true }],
        ['toko_1', 'Toko Kecil 1 Lantai', 2, 12, 1, 'stucco', { shop: true }],
        ['rumah_stucco_2', 'Rumah Stucco 2 Lantai', 3, 14, 2, 'stucco', {}],
        ['rumah_bata_3', 'Rumah Bata 3 Lantai', 3, 14, 3, 'brick', {}],
        ['rumah_stucco_4', 'Rumah Stucco 4 Lantai', 4, 14, 4, 'stucco', {}],
        ['apartemen_bata_6', 'Apartemen Bata 6 Lantai', 4, 17, 6, 'brick', { shop: true }],
        ['apartemen_stucco_5', 'Apartemen Stucco 5 Lantai', 5, 17, 5, 'stucco', {}],
        ['apartemen_bata_10', 'Apartemen Bata 10 Lantai', 5, 17, 10, 'brick', { shop: true }],
        ['kantor_beton_8', 'Kantor Beton 8 Lantai', 5, 17, 8, 'concrete', { shop: true }],
        ['kantor_kaca_10', 'Gedung Kaca 10 Lantai', 4, 17, 10, 'glass', {}],
        ['hotel_beton_12', 'Hotel Beton 12 Lantai', 5, 17, 12, 'concrete', { shop: true, bill: true }],
        ['gedung_bata_18', 'Gedung Bata Bertingkat 18 Lantai', 5, 18, 18, 'brick', {}],
        ['gudang', 'Gudang', 5, 18, 2, 'warehouse', {}]
    ];
    BLD.forEach(([id, name, bays, d, fl, style, o]) => add('Bangunan', 'bangunan_' + id, name, () => { building(0, 0, bays * BAY, d, fl, style, 0, { ...o }); }));
    add('Bangunan', 'bangunan_menara_30', 'Menara Kaca 30 Lantai', () => { tower(0, 0, 15, 15, 30); });
    add('Bangunan', 'bangunan_menara_22', 'Menara 22 Lantai', () => { tower(0, 0, 13, 13, 22); });
    add('Bangunan', 'bangunan_menara_44', 'Pencakar Langit 44 Lantai', () => { tower(0, 0, 17, 17, 44); });
    add('Bangunan', 'bangunan_rumah_bukit_a', 'Rumah Bukit Krem', () => ({ objects: [hillHouse(0xe8dcc0)] }));
    add('Bangunan', 'bangunan_rumah_bukit_b', 'Rumah Bukit Terakota', () => ({ objects: [hillHouse(0xd9b99a)] }));
    function hillHouse(c) {
        const hb = merge([G(box(1, 1, 1), '#ffffff', 0, .5, 0), G(new THREE.ConeGeometry(.8, .4, 4), '#8a4a30', 0, 1.2, 0, 0, Math.PI / 4, 0, 1.3, 1, 1)]);
        return K.bake(hb, propMat, [{ sx: 11, sy: 5, sz: 10, c }], 'house');
    }

    /* ================= TOKO & PASAR ================= */
    const AWN = [['merah', '#c0392b'], ['biru', '#2e86ab'], ['oranye', '#d9941c'], ['hijau', '#1e7a4a'], ['ungu', '#7d3c98'], ['abu', '#34495e']];
    AWN.forEach(([n, col]) => add('Toko', 'kanopi_' + n, 'Kanopi Toko ' + titleCase(n), () => { awning(0, 0, 6, 0, 0, col); }));
    AWN.concat([['pink', '#b0306a']]).forEach(([n, col]) => add('Toko', 'kios_' + n, 'Kios Pasar ' + titleCase(n), () => { marketStall(0, 0, 0, col); }));
    FRUIT_C.forEach((col, i) => add('Toko', 'peti_buah_' + i, 'Peti Buah ' + ['Tomat', 'Jeruk', 'Apel Hijau', 'Lemon', 'Anggur', 'Cabai'][i], () => {
        const out = []; crate(0, 0, 0, .62, .55, .34, out, col); PG.push(...out);
    }));
    [['merah', 0xb5412d], ['biru', 0x2e5f8f], ['hijau', 0x3a7a52], ['kuning', 0xd9a21c], ['abu', 0x7a7e82], ['krem', 0xc9c2b0]].forEach(([n, c]) =>
        add('Toko', 'peti_kemas_' + n, 'Peti Kemas ' + titleCase(n), () => ({ objects: [K.bake(CONT, propMat, [{ y: 1.3, c }], 'container')] })));
    SIGNS.forEach((s, i) => add('Papan Nama', 'papan_' + i, titleCase(s[0]), () => {
        SG.push(signQuad(i, 3.4, 1.7, 0, 0, .045, 0));
        PG.push(G(box(3.5, 1.8, .08), '#2b2d30', 0, 0, 0));
    }));

    /* ================= VEGETASI ================= */
    ['Palem Kelapa Kecil', 'Palem Kelapa Sedang', 'Palem Kelapa Besar'].forEach((n, v) => add('Vegetasi', 'palem_' + v, n, () => { PALMS.push({ x: 0, y: 0, z: 0, ry: 0, s: 1, rz: 0, v }); }));
    ['Pohon Rindang Bulat', 'Pohon Rindang Tinggi', 'Pohon Rindang Lebar'].forEach((n, v) => add('Vegetasi', 'pohon_' + v, n, () => { TREES.push({ x: 0, y: 0, z: 0, ry: 0, s: 1, v }); }));
    add('Vegetasi', 'semak', 'Semak Daun', () => { BUSHES.push({ x: 0, y: 0, z: 0, s: 1, ry: 0, c: 0xffffff }); });
    add('Vegetasi', 'semak_rumpun', 'Rumpun Semak', () => { for (let k = 0; k < 7; k++) BUSHES.push({ x: rr(-1.6, 1.6), y: 0, z: rr(-1.6, 1.6), s: rr(.7, 1.4), ry: rnd() * 6 }); });
    add('Vegetasi', 'rumput_petak', 'Rumput 3D Petak 4 m', () => ({ objects: [grassPatch(4, 150)] }));
    add('Vegetasi', 'rumput_tuft', 'Rumput 3D Rumpun', () => ({ objects: [grassPatch(.6, 6)] }));
    const FLOWER_C = [['Merah', 0xe8394a], ['Kuning', 0xf2c230], ['Pink', 0xf06aa8], ['Putih', 0xffffff], ['Ungu', 0xb06ae8], ['Oranye', 0xff8a30]];
    FLOWER_C.forEach(([n, c]) => add('Vegetasi', 'bunga_' + n.toLowerCase(), 'Rumpun Bunga ' + n, () => ({ objects: flowerPatch([c], 14, .7) })));
    add('Vegetasi', 'bunga_campur', 'Taman Bunga Campur', () => ({ objects: flowerPatch(FLOWER_C.map(f => f[1]).concat([0xf2f0e0]), 60, 2) }));
    add('Vegetasi', 'kelapa_jatuh', 'Kelapa Jatuh', () => {
        const L = [0x6b4a28, 0x7a5530, 0x6f8a34].map((c, i) => ({ x: Math.cos(i * 2.1) * .35, y: .14, z: Math.sin(i * 2.1) * .35, s: rr(.12, .16), c }));
        return { objects: [K.bake(new THREE.SphereGeometry(1, 10, 8), K.kitMat('coco', () => new THREE.MeshStandardMaterial({ roughness: .85 })), L, 'coconuts')] };
    });

    function grassPatch(size, count) {
        const blade = (h, w, bend, ang, x, z) => {
            const p = [], c = [], i = [];
            const ca = Math.cos(ang), sa = Math.sin(ang);
            const rows = [[0, w], [h * .5, w * .72], [h * .98, w * .28]];
            for (let k = 0; k < 3; k++) {
                const yy = rows[k][0], ww = rows[k][1], fw = bend * (yy / h) * (yy / h) * h * .55;
                for (const sg of [-1, 1]) { p.push(x + (sg * ww * ca) + sa * fw, yy, z + (-sg * ww * sa)); c.push(.1 + .38 * (yy / h), .2 + .5 * (yy / h), .05 + .1 * (yy / h)); }
            }
            p.push(x + sa * bend * h * .55, h, z); c.push(.5, .7, .16);
            [[0, 1, 2], [1, 3, 2], [2, 3, 4], [3, 5, 4], [4, 5, 6]].forEach(a => i.push(...a));
            return { p, c, i };
        };
        const bp = [], bc2 = [], bi = [], Rr = rng(5);
        for (let b = 0; b < 11; b++) {
            const a = Rr() * 6.28, rad = Math.sqrt(Rr()) * .16, h = .26 + Rr() * .26;
            const bl = blade(h, .012 + Rr() * .008, .4 + Rr() * .5, Rr() * 6.28, Math.cos(a) * rad, Math.sin(a) * rad);
            const o = bp.length / 3; bp.push(...bl.p); bc2.push(...bl.c); bl.i.forEach(v => bi.push(v + o));
        }
        const gg = new THREE.BufferGeometry();
        gg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); gg.setAttribute('color', new THREE.Float32BufferAttribute(bc2, 3)); gg.setIndex(bi); gg.computeVertexNormals();
        const nrm = gg.attributes.normal;
        for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, nrm.getX(i) * .35, 1, nrm.getZ(i) * .35);
        const L = [];
        for (let k = 0; k < count; k++) L.push({ x: rr(-size / 2, size / 2), y: 0, z: rr(-size / 2, size / 2), ry: rnd() * 6.28, s: rr(.75, 1.35), c: pick([0xffffff, 0xe0f0b8, 0xf0eeb0, 0xb8d890, 0xd8e8a0, 0xc8c890]) });
        return K.bake(gg, K.kitMat('grass', () => K.tagged(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85, side: THREE.DoubleSide }), { shader: 'grass' })), L, 'grass');
    }

    function flowerPatch(cols, n, r) {
        const p = [], c = [], i = [], L = .05, w = .022;
        for (let k = 0; k < 9; k++) {
            const a = k / 9 * 6.2832, ca = Math.cos(a), sa = Math.sin(a), tl = .55, o = p.length / 3;
            const pt = (rr2, y, s) => [ca * rr2 - sa * s, y, sa * rr2 + ca * s];
            [pt(.008, 0, 0), pt(L * .5, L * tl * .5, -w), pt(L, L * tl * .9, 0), pt(L * .5, L * tl * .5, w)].forEach(v => { p.push(...v); c.push(1, 1, 1); });
            i.push(o, o + 1, o + 3, o + 1, o + 2, o + 3);
        }
        const pg = new THREE.BufferGeometry();
        pg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); pg.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); pg.setIndex(i); pg.computeVertexNormals();
        const H = .4;
        const petals = G(pg, null, 0, H, 0, -.25);
        const stem = merge([G(new THREE.SphereGeometry(.014, 6, 5), '#e0a818', 0, H + .01, 0), G(new THREE.CylinderGeometry(.005, .008, H, 5), '#3f6a22', 0, H / 2, 0),
            G(new THREE.PlaneGeometry(.05, .13, 1, 2), '#4f8a2a', .035, .12, 0, .3, 0, -.5), G(new THREE.PlaneGeometry(.05, .13, 1, 2), '#4f8a2a', -.035, .18, 0, -.3, 3.14, .5)]);
        const mat = K.kitMat('flower', () => K.tagged(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75, side: THREE.DoubleSide }), { shader: 'flower' }));
        const heads = [], stems = [];
        for (let k = 0; k < n; k++) {
            const a = rnd() * 6.28, d = Math.sqrt(rnd()) * r, t = { x: Math.cos(a) * d, y: 0, z: Math.sin(a) * d, ry: rnd() * 6.28, s: rr(.85, 1.4) };
            heads.push({ ...t, c: pick(cols) }); stems.push(t);
        }
        return [K.bake(petals, mat, heads, 'petals'), K.bake(stem, mat, stems, 'stems')];
    }

    /* ================= SAMPAH ================= */
    const LIT = [
        ['can0', 'Kaleng Berdiri', 'm', 0xc8261e], ['can1', 'Kaleng Rebah', 'm', 0x1c4fa8], ['can2', 'Kaleng Penyok', 'm', 0x1f8a3a], ['can3', 'Kaleng Gepeng', 'm', 0xc9ccd0],
        ['cup0', 'Gelas Kertas', 'p', 0xf2f0ea], ['cup1', 'Gelas Kertas Rebah', 'p', 0xc8261e], ['bot', 'Botol Plastik', 'b', 0xbfd8e0],
        ['cr0', 'Kertas Remuk A', 'p', 0xf0ece0], ['cr1', 'Kertas Remuk B', 'p', 0xe4dfcf], ['cr2', 'Kertas Remuk C', 'p', 0xd8d2c0], ['wrap', 'Bungkus Permen', 'p', 0xe0b020],
        ['bag', 'Kantong Plastik', 'bag', 0xf4f4f4], ['sheet0', 'Koran Datar', 'paper', 0xf0ece0], ['sheet1', 'Koran Melengkung', 'paper', 0xe4dfcf],
        ['sheet2', 'Koran Terlipat', 'paper', 0xf6f2e8], ['sheet3', 'Koran Kusut', 'paper', 0xd8d2c0], ['card', 'Kardus Pipih', 'p', 0xc8a878]
    ];
    const litMat = k => k === 'paper' ? paperMat : LTM[k];
    LIT.forEach(([k, n, m, c]) => add('Sampah', 'sampah_' + k, n, () => ({ objects: [K.bake(LTX[k], litMat(m), [{ c }], k)] }), { flat: true }));
    add('Sampah', 'sampah_sebaran', 'Sebaran Sampah', () => {
        const groups = {};
        for (let q = 0; q < 22; q++) {
            const e = pick(LIT), a = rnd() * 6.28, d = Math.pow(rnd(), 1.4) * 1.6;
            (groups[e[0]] = groups[e[0]] || { e, list: [] }).list.push({ x: Math.cos(a) * d, y: 0, z: Math.sin(a) * d, ry: rnd() * 6.28, s: rr(.9, 1.15), c: e[3] });
        }
        return { objects: Object.values(groups).map(g => K.bake(LTX[g.e[0]], litMat(g.e[2]), g.list, g.e[0])) };
    }, { flat: true });
    add('Sampah', 'sampah_daun', 'Dekal Daun & Sampah Tipis', () => {
        const L = [];
        for (let n = 0; n < 40; n++) {
            const k = ri(0, 15), sz = k >= 7 && k <= 10 ? rr(.35, .6) : k === 15 ? .06 : rr(.12, .3), g = new THREE.PlaneGeometry(sz, sz), u = g.attributes.uv, cx = k % 4, cy = Math.floor(k / 4);
            for (let q = 0; q < u.count; q++) u.setXY(q, (cx + u.getX(q)) / 4, 1 - (cy + 1 - u.getY(q)) / 4);
            g.rotateX(-Math.PI / 2);
            L.push(G(g, null, rr(-2, 2), .012 + rnd() * .004, rr(-2, 2), 0, rnd() * 6.28, 0));
        }
        return { objects: [one(merge(L), K.kitMat('litdecal', () => new THREE.MeshStandardMaterial({ map: litTex, alphaTest: .4, roughness: .9 })), 'litter_decal')] };
    }, { flat: true });
    add('Sampah', 'sampah_noda', 'Noda Trotoar', () => {
        const g = new THREE.CircleGeometry(1, 12); g.rotateX(-Math.PI / 2);
        return { objects: [one(g, K.kitMat('stain', () => new THREE.MeshBasicMaterial({ map: radial('rgba(20,16,12,.34)', 'rgba(20,16,12,0)'), transparent: true, depthWrite: false })), 'stain', { y: .01, s: 1.2, sz: .8 })] };
    }, { flat: true });

    /* ================= KENDARAAN ================= */
    const CAR_T = [['sedan', 'Sedan'], ['suv', 'SUV'], ['van', 'Van'], ['pickup', 'Pikap'], ['coupe', 'Coupe']];
    const CAR_K = [['Putih', 0xf2f0ea], ['Hitam', 0x111214], ['Perak', 0x9aa0a6], ['Merah', 0x6e1218], ['Biru', 0x1d2f52], ['Kuning', 0xe8c20e]];
    CAR_T.forEach(([t, tn]) => CAR_K.forEach(([cn, c]) => add('Kendaraan', `mobil_${t}_${cn.toLowerCase()}`, `${tn} ${cn}`, () => ({ objects: K.carMeshes([{ type: t, color: c, x: 0, y: 0, z: 0, ry: 0 }]) }))));

    /* ================= ORANG ================= */
    const PEOPLE = [
        [0x2a4f8f, 0x1d2a44, 0xf1c9a5, 0x1a1410], [0xb0302a, 0x2b2b2e, 0xe0ac82, 0x3b2a1c], [0xf0f0f0, 0x5a4a38, 0xc68863, 0x0e0e0e],
        [0x2f7a4a, 0x8a8f96, 0x8d5a3b, 0x1a1410], [0xe0b02a, 0x3a4a5a, 0xf7d9bd, 0xb8864a], [0x8a5aa8, 0xd8c9a6, 0x5e3a24, 0x0e0e0e],
        [0x4a8aa8, 0x1a1a1a, 0xf1c9a5, 0xa33a24], [0xe8786a, 0x1d2a44, 0xc68863, 0x6b4a2a]
    ];
    PEOPLE.forEach((p, i) => {
        const walk = i >= 4;
        add('Orang', 'orang_' + i, `Pejalan Kaki ${String.fromCharCode(65 + i)}${walk ? ' (berjalan)' : ''}`, () => {
            const id = 'orang' + i;
            const g = K.personGroup(id, { shirt: p[0], pant: p[1], skin: p[2], hair: p[3] });
            if (!walk) return { objects: [g] };
            const w = 1.4 * 5.2, D = 2 * Math.PI / w, times = [], tracks = [];
            for (let k = 0; k <= 16; k++) times.push(+(k / 16 * D).toFixed(4));
            const q = new THREE.Quaternion(), ax = new THREE.Vector3(1, 0, 0);
            const rotTrack = (node, amp) => {
                const v = [];
                times.forEach(t => { q.setFromAxisAngle(ax, Math.sin(t * w) * amp); v.push(q.x, q.y, q.z, q.w); });
                tracks.push(new THREE.QuaternionKeyframeTrack(node.name + '.quaternion', times, v));
            };
            const L = g.userData.limbs;
            rotTrack(L.legL, .55); rotTrack(L.legR, -.55); rotTrack(L.armL, -.44); rotTrack(L.armR, .44);
            return { objects: [g], animations: [new THREE.AnimationClip(id + '_walk', D, tracks)] };
        }, walk ? { anim: true } : {});
    });

    /* ================= FASILITAS ================= */
    [['besar', 6], ['sedang', 5.5], ['kecil', 2.2]].forEach(([n, r]) => add('Fasilitas', 'air_mancur_' + n, 'Air Mancur ' + titleCase(n), () => { fountain(0, 0, r); }));
    add('Fasilitas', 'lapangan_basket', 'Lapangan Basket', () => {
        const [c, x] = cv(256, 512);
        x.fillStyle = '#c0553a'; x.fillRect(0, 0, 256, 512); x.strokeStyle = '#f2efe6'; x.lineWidth = 5; x.strokeRect(10, 10, 236, 492);
        x.beginPath(); x.moveTo(10, 256); x.lineTo(246, 256); x.stroke(); x.beginPath(); x.arc(128, 256, 40, 0, 7); x.stroke(); x.strokeRect(78, 10, 100, 110); x.strokeRect(78, 392, 100, 110);
        const cg = new THREE.PlaneGeometry(10, 19); cg.rotateX(-Math.PI / 2);
        const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding;
        for (const e of [-9, 9]) PG.push(G(cyl(.06, .06, 3.2, 6), '#444', 0, 1.6, e), G(box(1.8, 1.1, .05), '#e8e8e8', 0, 3.1, e * .97), G(cyl(.2, .2, .04, 10), '#e8631a', 0, 2.7, e * .9));
        return { objects: [one(cg, new THREE.MeshStandardMaterial({ map: tex, roughness: .8 }), 'court', { y: .02 })] };
    });
    add('Fasilitas', 'ayunan', 'Ayunan Taman', () => {
        for (const sx of [-1.5, 1.5]) PG.push(G(cyl(.05, .05, 3, 5), '#d9a21c', sx, 1.5, 0, 0, 0, sx > 0 ? .25 : -.25));
        PG.push(G(cyl(.05, .05, 3.4, 5), '#d9a21c', 0, 3, 0, 0, 0, 1.57));
        for (let k = -1; k <= 1; k += 2) PG.push(G(box(.5, .05, .2), '#2b2d30', k * .6, 1.1, 0), G(cyl(.01, .01, 1.9, 4), '#777', k * .6 - .2, 2.05, 0), G(cyl(.01, .01, 1.9, 4), '#777', k * .6 + .2, 2.05, 0));
    });
    add('Fasilitas', 'panggung', 'Panggung + Lampu Gantung', () => {
        PG.push(G(box(12, 1, 6), '#403e3c', 0, .5, 0), G(box(12, .3, .3), '#8f8d85', 0, 5.2, -2), G(box(.3, 5, .3), '#8f8d85', -6, 2.7, -2), G(box(.3, 5, .3), '#8f8d85', 6, 2.7, -2));
        for (let k = 0; k < 14; k++) { const a = k / 13; PG.push(G(sph(.12, 5, 4), '#fff2c0', -6 + a * 12, 5 - Math.sin(a * 3.14) * .9, -1.8)); }
    });
    [['merah', 0xd9392a], ['kuning', 0xf2c230], ['biru', 0x2a8fb0], ['putih', 0xf0f0ea]].forEach(([n, c]) => add('Fasilitas', 'payung_' + n, 'Payung Pantai ' + titleCase(n), () => {
        const um = merge([G(cyl(.03, .03, 2.3, 5), '#d8d8d0', 0, 1.05, 0), G(new THREE.ConeGeometry(1.7, .6, 10), '#ffffff', 0, 2.2, 0)]);
        return { objects: [K.bake(um, propMat, [{ y: .1, c }], 'umbrella')] };
    }));
    add('Fasilitas', 'handuk_pantai', 'Handuk Pantai', () => {
        const tg = new THREE.PlaneGeometry(.9, 1.9); tg.rotateX(-Math.PI / 2);
        return { objects: [K.bake(tg, K.kitMat('towel', () => new THREE.MeshStandardMaterial({ roughness: .9 })), [{ y: .02, c: 0xe86aa0 }], 'towel')] };
    }, { flat: true });
    add('Fasilitas', 'menara_penjaga', 'Menara Penjaga Pantai', () => {
        PG.push(G(box(2.4, 2, 2.4), '#f2efe6', 0, 3.4, 0), G(box(2.8, .2, 2.8), '#d9392a', 0, 4.5, 0), G(box(.2, 3, .2), '#8a6a4a', -1, 1.5, 0), G(box(.2, 3, .2), '#8a6a4a', 1, 1.5, 0), G(box(2.2, .08, 3), '#8a6a4a', 0, 2.1, 2.5));
    });
    add('Fasilitas', 'net_voli', 'Net Voli Pantai', () => { PG.push(G(cyl(.05, .05, 2.6, 5), '#ddd', -3, 1.3, 0), G(cyl(.05, .05, 2.6, 5), '#ddd', 3, 1.3, 0), G(box(6, 1, .03), '#eee', 0, 2.2, 0)); });
    add('Fasilitas', 'dermaga', 'Dermaga Kayu 150 m', () => {
        PG.push(G(box(7, .35, 150), '#7d6648', 0, 1.1, 0));
        for (let k = 0; k < 26; k++) for (const s of [-1, 1]) PG.push(G(cyl(.22, .22, 3.5, 6), '#4d3d28', s * 3.3, -.3, -70 + k * 6));
        for (let k = 0; k < 12; k++) for (const s of [-1, 1]) PG.push(G(cyl(.08, .1, 5, 6), '#3a3d40', s * 3.2, 3.5, -60 + k * 11), G(sph(.35, 6, 5), '#fff4c0', s * 3.2, 6.1, -60 + k * 11));
    });
    add('Fasilitas', 'kios_dermaga_a', 'Kios Dermaga Motel', () => { PG.push(G(box(14, 5, 10), '#e8dfc8', 0, 2.5, 0), G(box(15, .6, 11), '#c0392b', 0, 5.3, 0)); SG.push(signQuad(3, 6, 3, 0, 4.6, -5.1, 0)); });
    add('Fasilitas', 'kios_dermaga_b', 'Kios Dermaga Donat', () => { PG.push(G(box(10, 4, 8), '#2e86ab', 0, 2, 0), G(box(11, .5, 9), '#f2f0e6', 0, 4.3, 0)); SG.push(signQuad(20, 5, 2.5, 0, 3.6, -4.1, 0)); });
    add('Fasilitas', 'bianglala', 'Bianglala (berputar)', () => {
        const root = new THREE.Group();
        const wheel = new THREE.Group(); wheel.name = 'bianglala_roda'; wheel.position.y = 17; root.add(wheel);
        const rimMat = K.kitMat('ferrisRim', () => new THREE.MeshStandardMaterial({ color: 0xe8e4da, metalness: .4, roughness: .4 }));
        const sm = K.kitMat('ferrisSteel', () => new THREE.MeshStandardMaterial({ color: 0xcfcac0, metalness: .5, roughness: .5 }));
        const rimG = new THREE.TorusGeometry(15, .25, 6, 48);
        for (const z of [-2.6, 2.6]) { const r = new THREE.Mesh(rimG, rimMat); r.position.z = z; wheel.add(r); }
        const spokes = [];
        for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283; for (const z of [-2.6, 2.6]) spokes.push(G(new THREE.BoxGeometry(.1, 15, .1), null, Math.sin(a) * 7.5, Math.cos(a) * 7.5, z, 0, 0, -a)); }
        wheel.add(new THREE.Mesh(merge(spokes), sm));
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 5.6, 10), sm); hub.rotation.x = Math.PI / 2; wheel.add(hub);
        const bulbs = {};
        for (let k = 0; k < 48; k++) { const a = k / 48 * 6.283, c = pick([0xff4a3a, 0xffd23c, 0x4ac8ff, 0xffffff]); (bulbs[c] = bulbs[c] || []).push({ x: Math.sin(a) * 15, y: Math.cos(a) * 15, z: 2.9, s: .18 }); }
        for (const c in bulbs) wheel.add(K.bake(new THREE.SphereGeometry(1, 6, 5), K.kitMat('bulb' + c, () => new THREE.MeshBasicMaterial({ color: +c })), bulbs[c], 'bulbs'));
        const gondolas = [];
        for (let k = 0; k < 12; k++) {
            const a = k / 12 * 6.283;
            const gd = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.8, 3.8), K.kitMat('gond' + k % 4, () => new THREE.MeshStandardMaterial({ color: [0xd9392a, 0x2a8fb0, 0xf2c230, 0x3a9a5a][k % 4], roughness: .5 })));
            gd.name = 'bianglala_kabin' + k; gd.position.set(Math.sin(a) * 15, Math.cos(a) * 15 - 1, 0); wheel.add(gd); gondolas.push(gd);
        }
        for (const s of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(.5, 19, .5), sm); l.position.set(s * 6, 8.5, 0); l.rotation.z = s * .35; root.add(l); }
        const D = 2 * Math.PI / .12, times = [], wv = [], gv = [], q = new THREE.Quaternion(), zax = new THREE.Vector3(0, 0, 1);
        for (let k = 0; k <= 48; k++) {
            const t = k / 48 * D, ang = -k / 48 * 2 * Math.PI;
            times.push(+t.toFixed(3));
            q.setFromAxisAngle(zax, ang); wv.push(q.x, q.y, q.z, q.w);
            q.setFromAxisAngle(zax, -ang); gv.push(q.x, q.y, q.z, q.w);
        }
        const tracks = [new THREE.QuaternionKeyframeTrack(wheel.name + '.quaternion', times, wv)];
        gondolas.forEach(g => tracks.push(new THREE.QuaternionKeyframeTrack(g.name + '.quaternion', times, gv)));
        return { objects: [root], animations: [new THREE.AnimationClip('bianglala_putar', D, tracks)] };
    }, { anim: true });

    /* ================= KOMPONEN FASILITAS KOTA (yang di artifact hanya ada di dalam blok) ================= */
    add('Bangunan', 'bangunan_gedung_parkir', 'Gedung Parkir 5 Lantai', () => { garage(2, 2); PARK.length = 0; });
    add('Bangunan', 'bangunan_gedung_parkir_isi', 'Gedung Parkir 5 Lantai - berisi mobil', () => { garage(2, 2); });
    add('Bangunan', 'bangunan_minimarket_spbu', 'Minimarket SPBU', () => { building(0, 0, 16, 8, 1, 'stucco', 0, { shop: true }); });
    add('Fasilitas', 'spbu_kanopi', 'Kanopi SPBU', () => {
        PG.push(G(box(22, .6, 12), '#f4f1e8', 0, 5.4, 0), G(box(22.2, .5, 12.2), '#c9302c', 0, 5.05, 0), G(box(22.2, .18, 12.2), '#1f4e8c', 0, 5.7, 0));
        for (const x of [-9, 9]) for (const z of [-5, 5]) PG.push(G(cyl(.35, .35, 5.2, 10), '#cfcac0', x, 2.6, z));
    });
    add('Fasilitas', 'spbu_pompa', 'Pompa Bensin', () => {
        PG.push(G(box(.8, 1.6, .6), '#e8e4da', 0, .8, 0), G(box(.82, .5, .62), '#c9302c', 0, 1.43, 0), G(box(.5, .3, .05), '#1b2a38', 0, 1.13, .33), G(box(2, .1, 2.6), '#8d8a82', 0, .05, 0));
    });
    add('Fasilitas', 'spbu_tiang', 'Tiang Papan SPBU', () => {
        PG.push(G(cyl(.25, .3, 10, 8), '#6b6f72', 0, 5, 0));
        SG.push(signQuad(10, 5, 2.5, 0, 10.3, .1, 0), signQuad(10, 5, 2.5, 0, 10.3, -.1, Math.PI));
    });
    add('Toko', 'peti_kemas_tumpuk', 'Tumpukan Peti Kemas', () => {
        const L = [];
        for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < ri(1, 3); k++) L.push({ x: r * 2.6 * 3.2 - 4, y: 1.3 + k * 2.6, z: c * 7 - 7, c: pick([0xb5412d, 0x2e5f8f, 0x3a7a52, 0xd9a21c, 0x7a7e82, 0xc9c2b0]) });
        return { objects: [K.bake(CONT, propMat, L, 'containers')] };
    });

    /* ================= VARIAN GEDUNG LENGKAP (semua jenis mahkota & detail) ================= */
    const crown = (kind, fn) => () => { window.__cvCrown = kind; try { fn(); } finally { window.__cvCrown = null; } };
    const CROWNS = [
        ['cornice', 'Cornice', [['stucco', 6], ['brick', 6], ['concrete', 6]]],
        ['mansard', 'Atap Mansard', [['brick', 7], ['stucco', 7], ['concrete', 8]]],
        ['pyramid', 'Atap Piramida Tembaga', [['concrete', 10], ['stucco', 8]]],
        ['dome', 'Kubah', [['stucco', 8], ['glass', 12], ['concrete', 9]]],
        ['deco', 'Art Deco Bertingkat', [['concrete', 14], ['brick', 14]]],
        ['spire', 'Menara Antena Spire', [['glass', 24], ['concrete', 20]]],
        ['led', 'Mahkota LED Bertingkat', [['glass', 20]]],
        ['sail', 'Mahkota Layar', [['glass', 18], ['concrete', 16]]],
        ['setback', 'Setback Kue Pengantin', [['brick', 16], ['concrete', 16], ['glass', 20], ['stucco', 12]]],
        ['flat', 'Atap Datar', [['stucco', 4], ['brick', 5], ['concrete', 6], ['glass', 8], ['warehouse', 2]]]
    ];
    const STYLE_N = { stucco: 'Stucco', brick: 'Bata', concrete: 'Beton', glass: 'Kaca', warehouse: 'Gudang' };
    CROWNS.forEach(([kind, kn, list]) => list.forEach(([style, fl]) => {
        const shop = style !== 'warehouse' && style !== 'glass';
        add('Gedung Varian', `gv_${kind}_${style}`, `${kn} ${STYLE_N[style]} ${fl} Lantai`, crown(kind, () => building(0, 0, (fl > 12 ? 5 : 4) * BAY, 17, fl, style, 0, { shop })));
    }));
    // Detail acak (balkon, tangga darurat, billboard atap, AC jendela, pilaster) dipastikan muncul lewat beberapa seed
    for (let v = 0; v < 4; v++) {
        add('Gedung Varian', 'gv_balkon_' + v, `Stucco Berbalkon 5 Lantai ${'ABCD'[v]}`, crown('cornice', () => building(0, 0, 5 * BAY, 15, 5, 'stucco', 0, {})));
        add('Gedung Varian', 'gv_tangga_' + v, `Bata Bertangga Darurat 6 Lantai ${'ABCD'[v]}`, crown(v % 2 ? 'mansard' : 'cornice', () => building(0, 0, 4 * BAY, 15, 6, 'brick', 0, { shop: true })));
        add('Gedung Varian', 'gv_billboard_' + v, `Ruko Billboard Atap ${'ABCD'[v]}`, crown('flat', () => building(0, 0, 4 * BAY, 15, 2 + v, v % 2 ? 'brick' : 'stucco', 0, { shop: true, bill: true })));
    }
    add('Gedung Varian', 'gv_pilaster_kaca', 'Kaca Berpilar 12 Lantai', crown('flat', () => building(0, 0, 5 * BAY, 17, 12, 'glass', 0, {})));
    add('Gedung Varian', 'gv_pilaster_beton', 'Beton Berpilar 10 Lantai', crown('cornice', () => building(0, 0, 5 * BAY, 17, 10, 'concrete', 0, { shop: true })));
    for (let v = 0; v < 4; v++) add('Gedung Varian', 'gv_menara_' + v, `Menara Berpodium ${['16', '26', '36', '46'][v]} Lantai`, () => tower(0, 0, [13, 15, 17, 15][v], [13, 17, 15, 17][v], [16, 26, 36, 46][v]));

    return C;
};
