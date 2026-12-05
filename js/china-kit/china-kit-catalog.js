/* ===================================================================
   CHINA KIT - KATALOG ASET
   Tiap resep membangun satu aset di titik (0,0,0), depan menghadap +Z, satuan meter.
   Nama di library: "CN <kategori> - <nama>" (filter "China" di Asset Library).
   Nuansa: wuxia gelap - kebanyakan tua, pudar, berlumut; beberapa varian bersih/terawat.
   =================================================================== */
(function () {
    'use strict';
    const G = window.ChinaGeo, TX = window.ChinaTex;
    const { M, box, boxB, cyl, lathe, sphere, bumpy, sweep, polyPrism, mergeRaw, between, cylRaw } = G;
    const V3 = THREE.Vector3;
    const sum = a => a.reduce((s, x) => s + x, 0);
    const cum = a => { const o = [0]; a.forEach(x => o.push(o[o.length - 1] + x)); const t = o[o.length - 1]; return o.map(x => x - t / 2); };

    // Set material per tingkat usia
    function mats(old, gold) {
        return old ? {
            tile: gold ? 'tileGold' : 'tileOld', wood: 'woodRedOld', beam: 'beamOld', br: 'bracketOld', lat: 'latticeOld', win: 'windowOld',
            plaster: 'plasterRedOld', stone: 'stoneOld', pave: 'paveOld', carve: 'carveOld', brick: 'brickOld', bronze: 'bronzeOld', door: 'gateDoorOld', age: 0.5
        } : {
            tile: gold ? 'tileGold' : 'tileClean', wood: 'woodRed', beam: 'beam', br: 'bracket', lat: 'lattice', win: 'window',
            plaster: 'plasterRed', stone: 'stone', pave: 'pave', carve: 'carve', brick: 'brick', bronze: 'bronze', door: 'gateDoor', age: 0.2
        };
    }

    // Uji UV kotak dari normal (untuk ekstrusi)
    function remapUV(g, S = 1.2) {
        const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
        for (let i = 0; i < p.count; i++) {
            const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
            if (ay > ax && ay > az) uv.setXY(i, p.getX(i) / S, p.getZ(i) / S);
            else if (ax > az) uv.setXY(i, p.getZ(i) / S, p.getY(i) / S);
            else uv.setXY(i, p.getX(i) / S, p.getY(i) / S);
        }
        return g;
    }
    // ekstrusi bentuk XY sepanjang Z (depth), terpusat di z
    function extrudeXY(pts, holes, depth, S = 1.2) {
        const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
        (holes || []).forEach(h => sh.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p[0], p[1])))));
        const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 16 });
        g.translate(0, 0, -depth / 2);
        g.computeVertexNormals();
        return remapUV(g, S);
    }
    // Kontur luar trapesium dengan lorong lengkung terbuka di bawah (a = setengah lebar dasar, b = setengah lebar atas)
    function archOutline(a, b, H, w, h, seg = 14) {
        const r = w / 2, pts = [[-a, 0], [-r, 0], [-r, h - r]];
        for (let i = 1; i < seg; i++) { const t = Math.PI - i / seg * Math.PI; pts.push([Math.cos(t) * r, h - r + Math.sin(t) * r]); }
        pts.push([r, h - r], [r, 0], [a, 0], [b, H], [-b, H]);
        return pts;
    }
    const archPts = (w, h, seg = 14) => {
        // lubang gerbang: dinding tegak lalu setengah lingkaran
        const r = w / 2, pts = [[-r, 0], [r, 0], [r, h - r]];
        for (let i = 1; i < seg; i++) { const a = i / seg * Math.PI; pts.push([Math.cos(a) * r, h - r + Math.sin(a) * r]); }
        pts.push([-r, h - r]);
        return pts;
    };

    /* ======================= AULA / BANGUNAN KAYU ======================= */
    // o: bays, dbays, colH, colR, ph, margin, roof:'xieshan'|'hip', double, gold, old, doors:[idx], plaque, dsc
    function hall(acc, o) {
        const m = mats(o.old, o.gold);
        const W = sum(o.bays), D = sum(o.dbays), xs = cum(o.bays), zs = cum(o.dbays);
        const ph = o.ph !== undefined ? o.ph : 1.0, margin = o.margin || 1.8, colH = o.colH || 4.2, colR = o.colR || 0.24;
        const Wp = W + margin * 2, Dp = D + margin * 2;
        if (ph > 0.05) {
            G.platform(acc, Wp, Dp, ph, m.stone, m.pave);
            const sw = o.bays[Math.floor(o.bays.length / 2)] * 1.1;
            const L = Math.round(ph / 0.16) * 0.32;
            acc.push(M(0, 0, Dp / 2 + L)); G.stairs(acc, sw, ph, m.stone, { ramp: !!o.ramp, rampMat: m.carve }); acc.pop();
            if (o.rail) {
                const y = ph, e = 0.25;
                const pts = [[-Wp / 2 + e, Dp / 2 - e], [-sw / 2 - 0.5, Dp / 2 - e]];
                G.balustrade(acc, new V3(pts[0][0], y, pts[0][1]), new V3(pts[1][0], y, pts[1][1]), 0.9, m.stone, m.carve);
                G.balustrade(acc, new V3(sw / 2 + 0.5, y, Dp / 2 - e), new V3(Wp / 2 - e, y, Dp / 2 - e), 0.9, m.stone, m.carve);
                G.balustrade(acc, new V3(Wp / 2 - e, y, Dp / 2 - e), new V3(Wp / 2 - e, y, -Dp / 2 + e), 0.9, m.stone, m.carve);
                G.balustrade(acc, new V3(Wp / 2 - e, y, -Dp / 2 + e), new V3(-Wp / 2 + e, y, -Dp / 2 + e), 0.9, m.stone, m.carve);
                G.balustrade(acc, new V3(-Wp / 2 + e, y, -Dp / 2 + e), new V3(-Wp / 2 + e, y, Dp / 2 - e), 0.9, m.stone, m.carve);
            }
        }
        const zf = zs[zs.length - 1], zb = zs[0], x0 = xs[0], xn = xs[xs.length - 1];
        const ring = [[x0, zf], [xn, zf], [xn, zb], [x0, zb]];
        const cols = [];
        xs.forEach(x => { cols.push([x, zf], [x, zb]); });
        zs.slice(1, -1).forEach(z => { cols.push([x0, z], [xn, z]); });
        G.columns(acc, cols, ph, colH, colR, m.wood, m.stone);
        // dinding & pintu
        const wallH = colH - 0.55;
        const doors = o.doors || [Math.floor(o.bays.length / 2) - 1, Math.floor(o.bays.length / 2), Math.floor(o.bays.length / 2) + 1];
        if (o.open) {
            // paviliun terbuka (menara): pagar kisi rendah antar tiang, depan dibiarkan terbuka di tengah
            const rail = (a, b) => {
                const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ry = -Math.atan2(b[1] - a[1], b[0] - a[0]);
                acc.add(m.win, box(L - 2 * colR, 0.7, 0.06, 1.2, { pz: [1, 1], nz: [1, 1] }), M((a[0] + b[0]) / 2, ph + 0.4, (a[1] + b[1]) / 2, ry));
                acc.add(m.wood, boxB(L - 2 * colR, 0.08, 0.14), M((a[0] + b[0]) / 2, ph + 0.75, (a[1] + b[1]) / 2, ry));
            };
            for (let i = 0; i < o.bays.length; i++) { if (i !== Math.floor(o.bays.length / 2)) rail([xs[i], zf], [xs[i + 1], zf]); rail([xs[i], zb], [xs[i + 1], zb]); }
            for (let j = 0; j < o.dbays.length; j++) { rail([x0, zs[j]], [x0, zs[j + 1]]); rail([xn, zs[j]], [xn, zs[j + 1]]); }
        } else {
            for (let i = 0; i < o.bays.length; i++) {
                const a = [xs[i] + colR, zf - 0.05], b = [xs[i + 1] - colR, zf - 0.05];
                if (doors.includes(i)) G.doorBay(acc, a, b, ph, wallH, 4, m.lat, m.wood, m.win);
                else if (o.frontWall === 'plaster') G.wall(acc, a, b, ph, wallH, 0.4, m.plaster);
                else G.windowBay(acc, a, b, ph, wallH, 0.95, m.win, m.wood, m.brick, 3);
                G.wall(acc, [xs[i], zb + 0.05], [xs[i + 1], zb + 0.05], ph, wallH, 0.5, m.plaster);
            }
            for (let j = 0; j < o.dbays.length; j++) {
                G.wall(acc, [x0 + 0.05, zs[j]], [x0 + 0.05, zs[j + 1]], ph, wallH, 0.5, m.plaster);
                G.wall(acc, [xn - 0.05, zs[j]], [xn - 0.05, zs[j + 1]], ph, wallH, 0.5, m.plaster);
            }
        }
        // balok & dougong
        const yB = ph + colH;
        for (let k = 0; k < o.bays.length; k++) {
            G.beam(acc, [xs[k], zf], [xs[k + 1], zf], yB - 0.58, 0.46, 0.3, m.beam);
            G.beam(acc, [xs[k + 1], zb], [xs[k], zb], yB - 0.58, 0.46, 0.3, m.beam);
        }
        for (let k = 0; k < o.dbays.length; k++) {
            G.beam(acc, [xn, zs[k + 1]], [xn, zs[k]], yB - 0.58, 0.46, 0.3, m.beam);
            G.beam(acc, [x0, zs[k]], [x0, zs[k + 1]], yB - 0.58, 0.46, 0.3, m.beam);
        }
        G.beamLoop(acc, ring, yB - 0.08, 0.08, 0.2, m.wood);
        G.beamLoop(acc, ring, yB, 0.13, 0.4, m.wood);
        const dsc = o.dsc || 1;
        const hb = G.dougongRing(acc, ring, yB + 0.13, dsc, m.br, o.tiers || 3, o.dgPerBay || 2);
        const yTop = yB + 0.13 + hb;
        // plakat
        const plaque = (y, z, w) => {
            if (!o.plaque) return;
            const pm = 'plaque:' + (o.old ? 1 : 0.15) + ':' + o.plaque;
            const pw = w || Math.min(3.2, 0.9 + o.plaque.length * 0.6), phh = pw * 0.4;
            acc.add(pm, box(pw, phh, 0.08, 1.2, { pz: [1, 1], nz: [1, 1] }), M(0, y, z, 0, -0.12));
        };
        // atap
        const reach = (0.38 + 2 * 0.26) * dsc;
        const O = 1.15 + reach;
        const X = W / 2 + O, Z = D / 2 + O, H = Z * (o.pitch || 0.52);
        const T = 0.2;
        const vw = (O - reach) / Z, yR = yTop + 0.02 - (H * G.prof(vw) - T);
        G.beamLoop(acc, ring.map(([x, z]) => [x + Math.sign(x) * (reach - 0.1), z + Math.sign(z) * (reach - 0.1)]), yTop - 0.18, 0.18, 0.18, m.wood);
        const lift = (o.lift !== undefined ? o.lift : 0.55) * Math.min(1.4, Z / 6);
        const flare = (o.flare !== undefined ? o.flare : 0.45) * Math.min(1.4, Z / 6);
        if (!o.double) {
            acc.push(M(0, yR, 0));
            G.roof(acc, { type: o.roof || 'xieshan', X, Z, H, lift, flare, O, sc: dsc, tile: m.tile, fascia: m.wood, soffit: m.wood, rafter: m.br, pediment: m.wood, pearl: o.pearl, ridgeH: 0.5 });
            acc.pop();
            plaque(yB - 0.2, zf + 0.32);
            return { top: yR + H };
        }
        // 重檐: atap bawah terpotong di dinding dalam, badan atas, lalu atap atas
        const I = o.inset || Math.min(o.dbays[0], 2.6);
        const vt = (O + I) / Z;
        acc.push(M(0, yR, 0));
        G.roof(acc, { type: 'hip', X, Z, H, lift, flare, O, sc: dsc, tile: m.tile, fascia: m.wood, soffit: m.wood, rafter: m.br, vMax: vt });
        acc.pop();
        const yLow = yR + H * G.prof(vt);
        const W2 = W - 2 * I, D2 = D - 2 * I;
        const ring2 = [[-W2 / 2, D2 / 2], [W2 / 2, D2 / 2], [W2 / 2, -D2 / 2], [-W2 / 2, -D2 / 2]];
        const upH = o.upperH || 2.0;
        const cols2 = [];
        const nb2 = Math.max(1, o.bays.length - 2), nd2 = Math.max(1, o.dbays.length - 2);
        for (let i = 0; i <= nb2; i++) { const x = -W2 / 2 + W2 * i / nb2; cols2.push([x, D2 / 2], [x, -D2 / 2]); }
        for (let j = 1; j < nd2; j++) { const z = -D2 / 2 + D2 * j / nd2; cols2.push([-W2 / 2, z], [W2 / 2, z]); }
        G.columns(acc, cols2, yLow - 0.6, upH + 0.6, colR * 0.9, m.wood, null);
        // panel antara tiang atas: jendela kisi
        for (let i = 0; i < 4; i++) {
            const a = ring2[i], b = ring2[(i + 1) % 4], n = i % 2 ? nd2 : nb2;
            for (let k = 0; k < n; k++) {
                const p0 = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n], p1 = [a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n];
                G.windowBay(acc, p0, p1, yLow - 0.25, upH - 0.3, 0.25, m.win, m.wood, m.wood, 3);
                G.beam(acc, p0, p1, yLow + upH - 0.45, 0.4, 0.28, m.beam);
            }
        }
        const yB2 = yLow + upH;
        G.beamLoop(acc, ring2, yB2, 0.12, 0.36, m.wood);
        const hb2 = G.dougongRing(acc, ring2, yB2 + 0.12, dsc * 0.9, m.br, o.tiers || 3, o.dgPerBay || 2);
        const yTop2 = yB2 + 0.12 + hb2;
        const reach2 = (0.38 + 2 * 0.26) * dsc * 0.9, O2 = 1.0 + reach2;
        const X2 = W2 / 2 + O2, Z2 = D2 / 2 + O2, H2 = Z2 * (o.pitch2 || 0.62);
        const vw2 = (O2 - reach2) / Z2, yR2 = yTop2 + 0.02 - (H2 * G.prof(vw2) - T);
        G.beamLoop(acc, ring2.map(([x, z]) => [x + Math.sign(x) * (reach2 - 0.1), z + Math.sign(z) * (reach2 - 0.1)]), yTop2 - 0.18, 0.18, 0.18, m.wood);
        acc.push(M(0, yR2, 0));
        G.roof(acc, { type: o.roof || 'hip', X: X2, Z: Z2, H: H2, lift: lift * 0.9, flare: flare * 0.9, O: O2, sc: dsc, tile: m.tile, fascia: m.wood, soffit: m.wood, rafter: m.br, pediment: m.wood, ridgeH: 0.6, pearl: o.pearl });
        acc.pop();
        plaque(yLow + upH * 0.55, D2 / 2 + 0.25, Math.min(W2 * 0.4, 3.4));
        return { top: yR2 + H2 };
    }

    /* ======================= PAVILIUN (攒尖亭) ======================= */
    function pavilion(acc, o) {
        const m = mats(o.old);
        const n = o.n || 6, R = o.R || 2.4, colH = o.colH || 3.2, ph = 0.6;
        const ang = i => (i + 0.5) * 2 * Math.PI / n + Math.PI / 2;
        const C = []; for (let i = 0; i < n; i++) C.push([Math.cos(ang(i)) * R, Math.sin(ang(i)) * R]);
        const Rb = R + 1.0, CB = []; for (let i = 0; i < n; i++) CB.push([Math.cos(ang(i)) * Rb, Math.sin(ang(i)) * Rb]);
        acc.add(m.stone, polyPrism(CB, ph - 0.1, 1.2), null, { grime: 0 });
        acc.add(m.pave, polyPrism(CB.map(([x, z]) => [x * 1.01, z * 1.01]), 0.1, 2.4), M(0, ph - 0.1, 0));
        // tangga di sisi depan (+z)
        const L = Math.round(ph / 0.16) * 0.32;
        acc.push(M(0, 0, Rb * Math.cos(Math.PI / n) + L)); G.stairs(acc, 1.8, ph, m.stone, { cheek: false }); acc.pop();
        G.columns(acc, C, ph, colH, 0.15, m.wood, m.stone);
        // bangku bersandar (美人靠) di sisi selain depan
        for (let i = 0; i < n; i++) {
            const a = C[i], b = C[(i + 1) % n], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
            if (Math.abs(Math.atan2(mx, mz)) < Math.PI / n + 0.01) continue;
            const L = Math.hypot(b[0] - a[0], b[1] - a[1]) - 0.3, ry = -Math.atan2(b[1] - a[1], b[0] - a[0]);
            acc.add(m.wood, boxB(L, 0.08, 0.4), M(mx * 0.97, ph + 0.42, mz * 0.97, ry));
            acc.add(m.lat, box(L, 0.42, 0.05, 1.2, { pz: [1, 0.45], nz: [1, 0.45], off: [0, 0.45] }), M(mx * 0.97, ph + 0.21, mz * 0.97, ry));
            acc.add(m.win, box(L, 0.45, 0.04, 1.2, { pz: [1, 1], nz: [1, 1] }), M(mx * 1.01, ph + 0.72, mz * 1.01, ry, -0.35));
        }
        const yB = ph + colH;
        G.beamLoop(acc, C, yB - 0.42, 0.34, 0.22, m.beam);
        // 雀替: braket hias di pertemuan tiang-balok
        for (let i = 0; i < n; i++) {
            const a = C[i], b = C[(i + 1) % n];
            [[a, b], [b, a]].forEach(([p, q]) => {
                const d = [q[0] - p[0], q[1] - p[1]], L = Math.hypot(...d);
                const g = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.55, 0), new THREE.Vector2(0, -0.35)]);
                const eg = new THREE.ExtrudeGeometry(g, { depth: 0.06, bevelEnabled: false });
                remapUV(eg, 0.6);
                acc.add(m.br, eg, M(p[0] + d[0] / L * 0.12, yB - 0.42, p[1] + d[1] / L * 0.12, -Math.atan2(d[1], d[0])));
            });
        }
        G.beamLoop(acc, C, yB - 0.08, 0.12, 0.3, m.wood);
        const hb = G.dougongRing(acc, C, yB + 0.04, 0.5, m.br, 2, 1);
        const yTop = yB + 0.04 + hb;
        const reach = (0.38 + 0.26) * 0.5, O = 0.95 + reach;
        const run = R * Math.cos(Math.PI / n) + O, Re = run / Math.cos(Math.PI / n), H = run * (o.pitch || 0.95);
        const yR = yTop + 0.02 - (H * G.prof((O - reach) / run) - 0.16);
        acc.push(M(0, yR, 0));
        G.roof(acc, { type: 'pyramid', n, Re, H, lift: o.lift || 0.9, flare: o.flare || 0.55, O, sc: 0.62, tile: m.tile, fascia: m.wood, soffit: m.wood, rafter: m.br, T: 0.16 });
        // 宝顶
        acc.add(o.old ? 'bronzeOld' : 'bronze', lathe([[0, 0], [0.32, 0], [0.28, 0.12], [0.18, 0.18], [0.26, 0.38], [0.22, 0.6], [0.08, 0.72], [0.12, 0.8], [0.06, 0.95], [0, 1.05]], 12, 1.2, true), M(0, H - 0.05, 0));
        acc.pop();
    }

    /* ======================= PAGODA ======================= */
    function pagoda(acc, o) {
        const m = mats(o.old);
        const n = o.n || 8, tiers = o.tiers || 7;
        const ang = i => (i + 0.5) * 2 * Math.PI / n + Math.PI / 2;
        const ringOf = R => { const c = []; for (let i = 0; i < n; i++) c.push([Math.cos(ang(i)) * R, Math.sin(ang(i)) * R]); return c; };
        const R0 = o.R || 3.6, ph = 1.0;
        acc.add(m.stone, polyPrism(ringOf(R0 + 2.2), ph - 0.12), null, { grime: 0 });
        acc.add(m.pave, polyPrism(ringOf(R0 + 2.25), 0.12, 2.4), M(0, ph - 0.12, 0));
        const L = Math.round(ph / 0.16) * 0.32;
        acc.push(M(0, 0, (R0 + 2.2) * Math.cos(Math.PI / n) + L)); G.stairs(acc, 2.0, ph, m.stone); acc.pop();
        let y = ph, R = R0;
        const wallMat = o.wall || (o.old ? 'plasterWhiteOld' : 'plasterRed');
        for (let t = 0; t < tiers; t++) {
            const last = t === tiers - 1;
            const bodyH = t === 0 ? (o.h0 || 4.2) : (o.h1 || 2.4) * (1 - t * 0.03);
            const C = ringOf(R);
            const body = polyPrism(C.map(([x, z]) => [x * 0.96, z * 0.96]), bodyH, 1.2);
            // UV v 0..1 setinggi badan untuk plester
            if (/plaster/.test(wallMat)) { const uv = body.attributes.uv, p = body.attributes.position; for (let i = 0; i < uv.count; i++) if (Math.abs(body.attributes.normal.getY(i)) < 0.5) uv.setY(i, p.getY(i) / bodyH); }
            acc.add(wallMat, body, M(0, y, 0), { grime: t === 0 ? ph : y + 0.3 });
            G.columns(acc, C, y, bodyH, 0.13 + R * 0.012, m.wood, t === 0 ? m.stone : null);
            // pintu & jendela di tiap sisi (bergantian)
            for (let i = 0; i < n; i++) {
                const a = C[i], b = C[(i + 1) % n], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, ry = -Math.atan2(b[1] - a[1], b[0] - a[0]);
                const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
                const isDoor = (i + t) % 2 === 0;
                const dw = Math.min(L * 0.55, t === 0 ? 1.6 : 1.1), dh = Math.min(bodyH * 0.72, t === 0 ? 2.6 : 1.6);
                const k = 0.985;
                acc.add(isDoor ? (t === 0 ? m.door : m.lat) : m.win, box(dw, dh, 0.06, 1.2, { pz: [1, 1], nz: [-1, 1] }), M(mx * k, y + 0.2 + dh / 2, mz * k, ry + Math.PI));
                acc.add(m.wood, boxB(dw + 0.2, 0.12, 0.12), M(mx * k, y + 0.2 + dh, mz * k, ry + Math.PI));
            }
            const yB = y + bodyH;
            G.beamLoop(acc, C, yB - 0.4, 0.34, 0.22, m.beam);
            G.beamLoop(acc, C, yB - 0.06, 0.1, 0.3, m.wood);
            const dsc = Math.max(0.45, 0.7 - t * 0.03);
            const dt = t < 2 ? 2 : 1;
            const hb = G.dougongRing(acc, C, yB + 0.04, dsc, m.br, dt, 1);
            const yTop = yB + 0.04 + hb;
            const reach = (0.38 + 0.26 * (dt - 1)) * dsc, O = 1.0 + reach;
            const run = R * Math.cos(Math.PI / n) + O, Re = run / Math.cos(Math.PI / n);
            const Rn = R * (o.shrink || 0.9);
            const H = last ? run * 1.15 : run * 0.62;
            const yR = yTop + 0.02 - (H * G.prof((O - reach) / run) - 0.16);
            const vt = last ? 1 : Math.min(0.92, (O + (R - Rn) * Math.cos(Math.PI / n) + 0.25) / run);
            acc.push(M(0, yR, 0));
            G.roof(acc, { type: 'pyramid', n, Re, H, lift: 0.75 * dsc / 0.7, flare: 0.5 * dsc / 0.7, O, sc: dsc, tile: m.tile, fascia: m.wood, soffit: m.wood, rafter: m.br, vMax: vt, T: 0.16 });
            acc.pop();
            if (last) {
                // 塔刹: cincin bertumpuk + mutiara
                const sp = [[0, 0], [0.5, 0], [0.5, 0.3], [0.3, 0.4]];
                let yy = 0.4;
                for (let k = 0; k < 7; k++) { sp.push([0.12, yy], [0.36 - k * 0.025, yy + 0.05], [0.36 - k * 0.025, yy + 0.13], [0.12, yy + 0.18]); yy += 0.3; }
                sp.push([0.1, yy], [0.24, yy + 0.25], [0.1, yy + 0.5], [0.04, yy + 0.9], [0, yy + 1.0]);
                acc.add(o.old ? 'bronzeOld' : 'bronze', lathe(sp, 12, 1.2), M(0, yR + H - 0.1, 0));
            } else {
                // pagar balkon tingkat berikutnya
                y = yR + H * G.prof(vt) - 0.05;
                R = Rn;
            }
        }
    }

    // Pagoda batu berteritis rapat (密檐塔), semuanya batu
    function stonePagoda(acc, o) {
        const n = o.n || 8, tiers = o.tiers || 9, st = o.old ? 'stoneOld' : 'stone';
        const ang = i => (i + 0.5) * 2 * Math.PI / n + Math.PI / 2;
        const ringOf = R => { const c = []; for (let i = 0; i < n; i++) c.push([Math.cos(ang(i)) * R, Math.sin(ang(i)) * R]); return c; };
        let y = 0;
        acc.add(st, polyPrism(ringOf(3.4), 0.6), null, { grime: 0 });
        acc.add(o.old ? 'carveOld' : 'carve', polyPrism(ringOf(2.7), 1.4), M(0, 0.6, 0), { grime: 0 });
        acc.add(st, polyPrism(ringOf(3.0), 0.25), M(0, 2.0, 0));
        y = 2.25;
        let R = 2.3;
        acc.add('plasterWhiteOld', polyPrism(ringOf(R), 4.0), M(0, y, 0), { grime: y });
        // pintu buta di depan
        acc.add(o.old ? 'gateDoorOld' : 'gateDoor', box(1.1, 1.9, 0.05, 1.2, { pz: [1, 1], nz: [1, 1] }), M(0, y + 1.0, R * Math.cos(Math.PI / n) * 0.985));
        y += 4.0;
        for (let t = 0; t < tiers; t++) {
            const k = 1 - t * 0.055;
            const Re = (R + 0.9) * k;
            // teritis bata/batu bertingkat (叠涩)
            [0.35, 0.6, 0.85].forEach((f, i) => acc.add(st, polyPrism(ringOf(R * k + 0.9 * f), 0.12), M(0, y + i * 0.12, 0)));
            const ry = y + 0.36;
            acc.add(st, lathe([[Re * 1.02, 0], [Re, 0.1], [Re * 0.6, 0.3], [R * k * 0.9, 0.42], [0, 0.42]], n, 1.2), M(0, ry, 0, Math.PI / n));
            y = ry + 0.42;
            acc.add(st, polyPrism(ringOf(R * k * 0.92), 0.55), M(0, y, 0));
            y += 0.55;
        }
        acc.add(st, lathe([[0, 0], [0.8, 0], [0.7, 0.3], [0.4, 0.5], [0.5, 0.8], [0.3, 1.2], [0.15, 1.6], [0.25, 1.8], [0.08, 2.4], [0, 2.6]], 10, 1.2), M(0, y, 0));
    }

    /* ======================= PAIFANG ======================= */
    function paifang(acc, o) {
        const m = mats(o.old);
        const stone = o.stone;
        const sp = [3.0, 4.4, 3.0], xs = cum(sp), H = 6.2;
        const colMat = stone ? m.stone : m.wood;
        xs.forEach((x, i) => {
            const h = (i === 1 || i === 2) ? H : H - 1.2;
            if (stone) acc.add(colMat, boxB(0.5, h, 0.5, 1.2, {}, 4), M(x, 0, 0), { grime: 0 });
            else G.columns(acc, [[x, 0]], 0.25, h - 0.25, 0.22, colMat, m.stone);
            // 抱鼓石: batu drum penjepit kaki tiang
            [1, -1].forEach(s => {
                acc.add(m.stone, boxB(0.42, 0.6, 0.9), M(x, 0, s * 0.62), { grime: 0 });
                const dr = cyl(0.42, 0.42, 0.34, 16, 1.2); dr.rotateZ(Math.PI / 2); dr.translate(-0.17, 0, 0);
                acc.add(m.carve, dr, M(x, 0.95, s * 0.75));
            });
        });
        const ys = [H - 1.6, H - 0.55];
        for (let i = 0; i < 3; i++) {
            const top = i === 1 ? H + 0.9 : H - 0.4;
            const a = xs[i], b = xs[i + 1], w = b - a, cx = (a + b) / 2;
            const yb = i === 1 ? H - 1.5 : H - 2.4;
            acc.add(stone ? m.stone : m.beam, box(w, 0.5, 0.35, 1.2, stone ? {} : { pz: [1, 1], nz: [1, 1] }), M(cx, yb, 0));
            acc.add(stone ? m.carve : m.beam, box(w, 0.42, 0.3, 1.2, { pz: [1, 1], nz: [1, 1] }), M(cx, yb + 0.95, 0));
            if (i === 1 && o.plaque) acc.add('plaque:' + (o.old ? 1 : 0.15) + ':' + o.plaque, box(1.8, 0.8, 0.08, 1.2, { pz: [1, 1], nz: [1, 1] }), M(cx, yb + 0.48, 0.2));
            else acc.add(stone ? m.carve : m.win, box(w - 0.4, 0.5, 0.12, 1.2, { pz: [1, 1], nz: [1, 1] }), M(cx, yb + 0.48, 0));
            // atap kecil berdougong
            const yd = yb + 1.16;
            acc.add(stone ? m.stone : m.wood, box(w + 0.3, 0.12, 0.5), M(cx, yd + 0.06, 0));
            const ring = [[a, 0.12], [b, 0.12], [b, -0.12], [a, -0.12]];
            const hb = G.dougongRing(acc, ring.map(([x, z]) => [x - cx, z]).map(([x, z]) => [x + cx, z]), yd + 0.12, 0.42, stone ? m.stone : m.br, 2, 2);
            const O = 0.9, X = w / 2 + O * 0.9, Z = 0.12 + O, Hh = 1.0;
            const yR = yd + 0.14 + hb - (Hh * G.prof((O - 0.42 * 0.64) / Z) - 0.12);
            acc.push(M(cx, yR, 0));
            G.roof(acc, { type: 'hip', X, Z, H: Hh, lift: 0.35, flare: 0.3, O, sc: 0.5, tile: m.tile, fascia: stone ? m.stone : m.wood, soffit: stone ? m.stone : m.wood, rafter: stone ? m.stone : m.br, T: 0.12, ridgeH: 0.35 });
            acc.pop();
        }
    }

    /* ======================= MENARA LONCENG / GENDERANG ======================= */
    function tower(acc, o) {
        const m = mats(o.old);
        const S = 9, Hb = 4.6;
        // podium bata berlorong lengkung
        const pod = extrudeXY(archOutline(S / 2, S / 2 - 0.25, Hb, 2.6, 3.1), null, S, 1.2);
        acc.add(m.brick, pod, null, { grime: 0 });
        acc.add(m.stone, boxB(S + 0.3, 0.6, S + 0.3, 1.2), null, { grime: 0 });
        acc.add(m.pave, boxB(S - 0.4, 0.12, S - 0.4, 2.4), M(0, Hb, 0));
        // gerigi pembatas atas
        for (let s = 0; s < 4; s++) {
            const ry = s * Math.PI / 2;
            for (let k = -3; k <= 3; k++) acc.add(m.brick, boxB(0.7, 0.9, 0.4), M(...rot2(k * 1.2, S / 2 - 0.45, ry), ry).premultiply(M(0, Hb, 0)));
        }
        acc.add(m.brick, boxB(S - 0.5, 0.45, 0.4), M(0, Hb, S / 2 - 0.45));
        acc.add(m.brick, boxB(S - 0.5, 0.45, 0.4), M(0, Hb, -S / 2 + 0.45));
        acc.add(m.brick, boxB(0.4, 0.45, S - 0.5), M(S / 2 - 0.45, Hb, 0));
        acc.add(m.brick, boxB(0.4, 0.45, S - 0.5), M(-S / 2 + 0.45, Hb, 0));
        // paviliun atas terbuka
        acc.push(M(0, Hb + 0.12, 0));
        hall(acc, { bays: [1.8, 2.4, 1.8], dbays: [1.8, 2.4, 1.8], colH: 3.4, colR: 0.2, ph: 0.25, margin: 0.4, roof: 'xieshan', old: o.old, doors: [], frontWall: 'open', dsc: 0.62, tiers: 2, plaque: o.plaque, double: o.double, inset: 1.4, upperH: 1.4, lift: 0.75, flare: 0.5, open: true });
        acc.pop();
        // isi: lonceng perunggu / genderang
        const yc = Hb + 0.4;
        if (o.kind === 'bell') {
            const prof = [[0.0001, 0.6], [0.8, 0.5], [0.88, 0.3], [0.95, 0.3], [0.92, 0.38], [0.78, 0.6], [0.68, 1.1], [0.62, 1.7], [0.5, 1.95], [0.16, 2.05], [0.12, 2.2], [0.0001, 2.2]];
            acc.add(m.bronze, lathe(prof, 18, 1.2, true), M(0, yc + 0.8, 0));
            acc.add(m.wood, boxB(4.2, 0.3, 0.3), M(0, yc + 3.0, 0));
            acc.add(m.wood, boxB(0.25, 3.0, 0.25), M(-1.9, yc, 0));
            acc.add(m.wood, boxB(0.25, 3.0, 0.25), M(1.9, yc, 0));
            acc.add(m.wood, between(cylRaw(0.1, 8), new V3(-1.6, yc + 1.6, 0.9), new V3(-1.6, yc + 1.6, 2.4)));
        } else {
            const d = cyl(1.0, 1.0, 1.3, 20, 1.2); d.rotateX(Math.PI / 2); d.translate(0, 0, -0.65);
            acc.add(m.wood, d, M(0, yc + 1.7, 0));
            const hide = cyl(0.98, 0.98, 1.34, 20, 1.2, false); hide.rotateX(Math.PI / 2); hide.translate(0, 0, -0.67); hide.scale(1, 1, 1);
            acc.add('stoneWarm', new THREE.CircleGeometry(0.98, 20).translate(0, 0, 0.67), M(0, yc + 1.7, 0));
            acc.add('stoneWarm', new THREE.CircleGeometry(0.98, 20).rotateY(Math.PI).translate(0, 0, -0.67), M(0, yc + 1.7, 0));
            acc.add(m.wood, boxB(2.2, 0.2, 0.3), M(0, yc + 0.4, 0.4));
            acc.add(m.wood, boxB(2.2, 0.2, 0.3), M(0, yc + 0.4, -0.4));
            [[-0.8, 1], [0.8, 1], [-0.8, -1], [0.8, -1]].forEach(([x, s]) => acc.add(m.wood, boxB(0.15, 0.9, 0.15), M(x, yc, s * 0.4)));
        }
    }
    function rot2(x, z, ry) { return [x * Math.cos(ry) + z * Math.sin(ry), 0, -x * Math.sin(ry) + z * Math.cos(ry)]; }

    /* ======================= RUMAH RAKYAT ======================= */
    function house(acc, o) {
        const old = o.old;
        const brick = old ? 'brickOld' : 'brick', wood = old ? 'woodDark' : 'woodRed', lat = old ? 'latticeDark' : 'lattice', win = old ? 'windowDark' : 'window';
        const st = old ? 'stoneOld' : 'stone', tile = old ? 'tileOld' : 'tileClean';
        const w = o.w || 10, d = o.d || 6, h = o.h || 3.1, ph = 0.45, t = 0.42;
        G.platform(acc, w + 1.2, d + 1.6, ph, st, old ? 'paveOld' : 'pave');
        acc.push(M(0, 0, (d + 1.6) / 2 + 0.64)); G.stairs(acc, 2.0, ph, st, { cheek: false }); acc.pop();
        const z0 = d / 2, bays = o.bays || [w / 3, w / 3, w / 3], xs = cum(bays);
        // dinding belakang & samping bata
        G.wall(acc, [-w / 2, -z0], [w / 2, -z0], ph, h, t, brick);
        // fasad depan kayu
        G.columns(acc, xs.map(x => [x, z0]), ph, h, 0.16, wood, st);
        for (let i = 0; i < bays.length; i++) {
            const a = [xs[i] + 0.16, z0], b = [xs[i + 1] - 0.16, z0];
            if (i === Math.floor(bays.length / 2)) G.doorBay(acc, a, b, ph, h - 0.35, 4, lat, wood, win);
            else G.windowBay(acc, a, b, ph, h - 0.35, 0.95, win, wood, brick, 3);
        }
        G.beam(acc, [-w / 2, z0], [w / 2, z0], ph + h - 0.38, 0.38, 0.26, wood);
        // atap pelana (硬山): dinding gable naik sampai atap
        const O = 0.85, Z = d / 2 + O, H = Z * (o.pitch || 0.55), T = 0.16;
        const yR = ph + h + 0.28 - (H * G.prof(O / Z) - T);
        [-1, 1].forEach(s => {
            // profil simetris: ambil dari -Z..Z
            const prof = [];
            for (let j = 0; j <= 20; j++) { const zz = -Z + 0.2 + (2 * Z - 0.4) * j / 20; const v = 1 - Math.abs(zz) / Z; prof.push([zz, yR - ph + H * G.prof(v) - 0.06]); }
            const shape = [[-(Z - 0.2), 0], [Z - 0.2, 0], ...prof.reverse()];
            const sh = new THREE.Shape(shape.map(p => new THREE.Vector2(p[0], p[1])));
            const g = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false });
            g.translate(0, 0, -t / 2); g.rotateY(Math.PI / 2); g.computeVertexNormals(); remapUV(g, 1.2);
            acc.add(brick, g, M(s * (w / 2 - t / 2), ph, 0), { grime: ph });
            // 墀头: kepala dinding di bawah teritis
            acc.add(old ? 'carveOld' : 'carve', boxB(t + 0.12, 0.5, 0.5, 0.6), M(s * (w / 2 - t / 2), ph + h - 0.1, Z - 0.6));
            acc.add(old ? 'carveOld' : 'carve', boxB(t + 0.12, 0.5, 0.5, 0.6), M(s * (w / 2 - t / 2), ph + h - 0.1, -Z + 0.6));
        });
        acc.push(M(0, yR, 0));
        G.roof(acc, { type: 'gable', X: w / 2 + 0.22, Z, H, O, sc: 0.75, tile, fascia: wood, soffit: wood, rafter: wood, T, ridgeH: 0.38 });
        acc.pop();
        return { top: yR + H };
    }

    function siheyuan(acc, o) {
        const old = o.old;
        const brick = old ? 'brickOld' : 'brick';
        const C = 24;  // halaman 24 x 24
        acc.add(old ? 'paveOld' : 'pave', boxB(C, 0.12, C, 2.4), null);
        const place = (x, z, ry, opt) => { acc.push(M(x, 0, z, ry)); house(acc, Object.assign({ old }, opt)); acc.pop(); };
        place(0, -C / 2 + 4.2, 0, { w: 13, d: 6.4, h: 3.4, bays: [2.6, 2.6, 2.6, 2.6, 2.6] });      // 正房 (utara)
        place(-C / 2 + 3.6, 1.2, Math.PI / 2, { w: 9, d: 5.2, h: 3.0 });                                 // 厢房 barat
        place(C / 2 - 3.6, 1.2, -Math.PI / 2, { w: 9, d: 5.2, h: 3.0 });                                 // 厢房 timur
        place(-2.5, C / 2 - 3.2, Math.PI, { w: 14, d: 4.8, h: 2.9, bays: [2.8, 2.8, 2.8, 2.8, 2.8] });  // 倒座 selatan
        // tembok penghubung keliling
        const wallH = 3.2;
        const seg = (a, b) => {
            G.wall(acc, a, b, 0, wallH, 0.45, brick);
            const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
            acc.push(M((a[0] + b[0]) / 2, wallH, (a[1] + b[1]) / 2, -Math.atan2(b[1] - a[1], b[0] - a[0])));
            G.roof(acc, { type: 'gable', X: L / 2 + 0.1, Z: 0.5, H: 0.32, O: 0.3, sc: 0.45, tile: old ? 'tileOld' : 'tileClean', fascia: brick, soffit: brick, rafter: brick, T: 0.08, orn: false, ridgeH: 0.18 });
            acc.pop();
        };
        seg([-C / 2, -C / 2 + 7.6], [-C / 2, -C / 2 + 0.2]);
        seg([C / 2, -C / 2 + 7.6], [C / 2, -C / 2 + 0.2]);
        seg([-C / 2, C / 2 - 0.2], [-C / 2, 6]);
        seg([C / 2, 6.2], [C / 2, C / 2 - 0.2]);
        seg([-C / 2 + 0.3, C / 2 - 0.2], [-C / 2 + 2.4, C / 2 - 0.2]);
        // gerbang utama (宅门) di tenggara
        const gx = C / 2 - 2.0, gz = C / 2 - 0.2;
        acc.push(M(gx, 0, gz));
        houseGate(acc, old);
        acc.pop();
        // 影壁 di dalam gerbang
        acc.add(brick, boxB(3.2, 2.6, 0.5, 1.2, {}, 4), M(gx, 0.12, gz - 3.0), { grime: 0.12 });
        acc.add(old ? 'carveOld' : 'carve', box(2.0, 1.4, 0.04, 1.2, { pz: [1, 1], nz: [1, 1] }), M(gx, 1.5, gz - 2.73));
        acc.push(M(gx, 2.72, gz - 3.0));
        G.roof(acc, { type: 'gable', X: 1.85, Z: 0.55, H: 0.35, O: 0.25, sc: 0.45, tile: old ? 'tileOld' : 'tileClean', fascia: brick, soffit: brick, rafter: brick, T: 0.08, ridgeH: 0.2 });
        acc.pop();
    }

    /* ======================= TEMBOK & GERBANG KOTA ======================= */
    function merlons(acc, L, y, z, mat, dir = 1) {
        const n = Math.floor(L / 2.0);
        acc.add(mat, boxB(L, 0.55, 0.6), M(0, y, z));
        for (let i = 0; i < n; i++) {
            const x = -L / 2 + 1.0 + i * 2.0;
            acc.add(mat, boxB(1.35, 1.25, 0.6), M(x, y + 0.55, z));
        }
    }
    function cityWall(acc, o) {
        const m = mats(o.old);
        const L = o.L || 20, H = 9, B = 11, Tt = 9.6;
        const sec = extrudeXY([[-B / 2, 0], [B / 2, 0], [Tt / 2, H], [-Tt / 2, H]], null, L, 1.2);
        sec.rotateY(Math.PI / 2);
        remapUV(sec, 1.2);
        // potong jadi baris supaya gradasi lumut di kaki dinding terlihat
        acc.add(m.brick, sec, null, { grime: 0 });
        acc.add(m.stone, boxB(L, 1.3, B + 0.4, 1.2, {}, 2), null, { grime: 0 });
        acc.add(m.pave, boxB(L, 0.1, Tt - 1.6, 2.4), M(0, H, 0));
        merlons(acc, L, H, Tt / 2 - 0.3, m.brick);
        acc.add(m.brick, boxB(L, 1.0, 0.45), M(0, H, -Tt / 2 + 0.25));
        // pancuran batu
        for (let x = -L / 2 + 5; x < L / 2; x += 10) acc.add(m.stone, boxB(0.35, 0.25, 1.0), M(x, H - 0.4, -Tt / 2 - 0.4));
    }
    function cityGate(acc, o) {
        const m = mats(o.old);
        const L = 26, D = 14, H = 10;
        const blk = extrudeXY(archOutline(L / 2, L / 2 - 0.6, H, 5.2, 6.8, 18), null, D, 1.2);
        acc.add(m.brick, blk, null, { grime: 0 });
        // lantai lorong: batu ubin sedikit di atas tanah
        acc.add(m.pave, boxB(5.2, 0.08, D + 0.4, 2.4), null, { grime: 0 });
        acc.add(m.stone, boxB(5.2, 0.14, 0.45, 1.2), M(0, 0, 0));
        [-1, 1].forEach(sx => acc.add(m.stone, boxB(L / 2 - 2.6 + 0.2, 1.4, D + 0.4, 1.2, {}, 2), M(sx * (2.6 + (L / 2 - 2.6 + 0.2) / 2), 0, 0), { grime: 0 }));
        // cincin batu lengkung di muka gerbang
        const arc = archPts(5.4, 7.0, 18).slice(2).map(([x, y]) => new V3(x, y, D / 2 + 0.03));
        acc.add(m.stone, sweep(arc, 0.12, 0.55, 1.2, new V3(0, 0, 1)));
        acc.add(m.stone, sweep(arc.map(p => p.clone().setZ(-D / 2 - 0.03)), 0.12, 0.55, 1.2, new V3(0, 0, 1)));
        // kusen kayu, ambang atas, papan pengisi lengkung di atas pintu
        const Hd = 4.15;
        [-1, 1].forEach(s => acc.add('woodDark', boxB(0.24, Hd + 0.45, 0.42), M(s * 2.48, 0, 0), { grime: 0 }));
        acc.add('woodDark', boxB(5.3, 0.42, 0.44), M(0, Hd, 0));
        const a0 = Math.asin((Hd + 0.42 - 4.2) / 2.6), fill = [];
        for (let i = 0; i <= 16; i++) { const t = a0 + (Math.PI - 2 * a0) * i / 16; fill.push([Math.cos(t) * 2.62, 4.2 + Math.sin(t) * 2.62]); }
        acc.add(m.wood, extrudeXY(fill, null, 0.24, 1.2));
        for (let i = -2; i <= 2; i++) acc.add('woodDark', boxB(0.1, 2.0, 0.3), M(i * 0.95, Hd + 0.42, 0));
        // daun gerbang papan berpaku, terbuka ke dalam
        doorPair(acc, { W: 4.72, H: Hd - 0.14, y: 0.14, z: 0, open: 1.36, old: o.old, t: 0.18, studs: 9, studCols: 7, studR: 0.065, ks: 1.15 });
        acc.add(m.pave, boxB(L - 1.4, 0.1, D - 1.2, 2.4), M(0, H, 0));
        merlons(acc, L - 1.2, H, D / 2 - 0.3, m.brick);
        merlons(acc, L - 1.2, H, -D / 2 + 0.3, m.brick);
        acc.push(M(0, H + 0.1, 0));
        hall(acc, { bays: [3.2, 3.6, 4.0, 3.6, 3.2], dbays: [2.8, 3.4, 2.8], colH: 4.0, colR: 0.24, ph: 0.5, margin: 0.9, roof: 'xieshan', old: o.old, double: true, inset: 2.4, upperH: 1.8, doors: [1, 2, 3], dsc: 0.85, plaque: o.plaque || '镇远门', rail: false, lift: 0.6, flare: 0.45 });
        acc.pop();
    }

    function templeWall(acc, o) {
        const m = mats(o.old);
        const L = o.L || 10, H = 3.6, t = 0.9;
        acc.add(m.stone, boxB(L, 0.55, t + 0.15, 1.2), null, { grime: 0 });
        const g = box(L, H - 0.55, t, 1.2, { pz: [L / 3, 1], nz: [L / 3, 1] }, 6); g.translate(0, (H - 0.55) / 2 + 0.55, 0);
        // UV v plester mengikuti tinggi dinding (bawah lembap, atas noda)
        acc.add(m.plaster, g, null, { grime: 0 });
        acc.add(m.brick, boxB(L, 0.25, t + 0.2), M(0, H, 0));
        acc.add(m.brick, boxB(L, 0.15, t + 0.4), M(0, H + 0.25, 0));
        acc.push(M(0, H + 0.4, 0));
        G.roof(acc, { type: 'gable', X: L / 2, Z: t / 2 + 0.45, H: 0.42, O: 0.45, sc: 0.5, tile: m.tile, fascia: m.brick, soffit: m.brick, rafter: m.brick, T: 0.08, orn: false, ridgeH: 0.22 });
        acc.pop();
    }

    /* ======================= JEMBATAN BATU ======================= */
    function bridge(acc, o) {
        const m = mats(o.old);
        const S = o.span || 10, rise = o.rise || 3.4, ramp = 4.5, Wb = 4.2, Lh = S / 2 + ramp, Yt = rise + 0.9;
        const Ra = (S * S / 4 + rise * rise) / (2 * rise);
        const yA = x => Math.abs(x) >= S / 2 ? 0 : Math.sqrt(Math.max(0, Ra * Ra - x * x)) - (Ra - rise);
        const yD = x => Yt * (1 - Math.pow(Math.min(1, Math.abs(x) / Lh), 1.7)) + 0.15;
        const N = 48, xsN = [];
        for (let i = 0; i <= N; i++) xsN.push(-Lh + 2 * Lh * i / N);
        // sisi (spandrel) kiri/kanan
        [-1, 1].forEach(s => {
            const P = [], U = [], I = [];
            xsN.forEach((x, i) => {
                const yb = Math.max(yA(x), 0) * (Math.abs(x) < S / 2 ? 1 : 0), yt = yD(x);
                P.push(x, yb, s * Wb / 2, x, yt, s * Wb / 2);
                U.push(x / 1.2, yb / 1.2, x / 1.2, yt / 1.2);
                if (i) { const a = (i - 1) * 2; s > 0 ? I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) : I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
            });
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
            acc.add(m.stone, g, null, { grime: 0 });
            // cincin batu lengkung (券脸)
            const arc = [];
            for (let i = 0; i <= 24; i++) { const x = -S / 2 + S * i / 24; arc.push(new V3(x, yA(x), s * (Wb / 2 + 0.06))); }
            acc.add(m.stone, sweep(arc, 0.14, 0.6, 1.2, new V3(0, 0, 1)));
            acc.add(m.carve, box(0.9, 0.7, 0.12, 1.2, { pz: [1, 1], nz: [1, 1] }), M(0, rise + 0.32, s * (Wb / 2 + 0.08)));
        });
        // bawah lengkung
        {
            const P = [], U = [], I = [];
            const xs2 = []; for (let i = 0; i <= 24; i++) xs2.push(-S / 2 + S * i / 24);
            xs2.forEach((x, i) => {
                P.push(x, yA(x), -Wb / 2, x, yA(x), Wb / 2);
                const sl = i ? x : x;
                U.push(sl / 1.2, 0, sl / 1.2, Wb / 1.2);
                if (i) { const a = (i - 1) * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
            });
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
            if (g.attributes.normal.getY(0) > 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } g.computeVertexNormals(); }
            acc.add(m.stone, g);
        }
        // geladak
        {
            const P = [], U = [], I = [];
            let s = 0;
            xsN.forEach((x, i) => {
                if (i) s += Math.hypot(x - xsN[i - 1], yD(x) - yD(xsN[i - 1]));
                P.push(x, yD(x), Wb / 2, x, yD(x), -Wb / 2);
                U.push(s / 2.4, 0, s / 2.4, Wb / 2.4);
                if (i) { const a = (i - 1) * 2; I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
            });
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
            if (g.attributes.normal.getY(0) < 0) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } g.computeVertexNormals(); }
            acc.add(m.pave, g);
        }
        // pagar mengikuti lengkung
        const nP = 12;
        for (let i = 0; i < nP; i++) {
            const xa = -Lh + 0.6 + (2 * Lh - 1.2) * i / nP, xb = -Lh + 0.6 + (2 * Lh - 1.2) * (i + 1) / nP;
            [-1, 1].forEach(s => G.balustrade(acc, new V3(xa, yD(xa) - 0.02, s * (Wb / 2 - 0.15)), new V3(xb, yD(xb) - 0.02, s * (Wb / 2 - 0.15)), 0.85, m.stone, m.carve));
        }
        // batu pangkal & singa kecil di ujung
        [-1, 1].forEach(sx => [-1, 1].forEach(sz => {
            acc.add(m.stone, boxB(0.5, 1.1, 0.5), M(sx * (Lh + 0.1), 0, sz * (Wb / 2 - 0.15)), { grime: 0 });
            acc.add(m.stone, lathe([[0.2, 0], [0.22, 0.12], [0.14, 0.2], [0.18, 0.4], [0, 0.5]], 8), M(sx * (Lh + 0.1), 1.1, sz * (Wb / 2 - 0.15)));
        }));
    }

    /* ======================= ORNAMEN ======================= */
    function smoke(acc, x, y, z, s = 1) {
        const o = new THREE.Object3D();
        o.name = 'cv_steam';
        o.position.set(x, y, z);
        o.userData = { cvSpawn: { type: 'steam', n: 12, h: 2.6 * s, w: 0.12 * s, sp: 0.5 * s, a: 0.32, spread: 0.3 * s } };
        acc.objects.push(o);
    }
    function incenseSticks(acc, y, r, n = 9) {
        const rr = TX.rng(77), sticks = [], tips = [];
        for (let i = 0; i < n; i++) {
            const a = rr() * 6.28, d = rr() * r, x = Math.cos(a) * d, z = Math.sin(a) * d, h = 0.35 + rr() * 0.25;
            const top = new V3(x + (rr() - 0.5) * 0.08, y + h, z + (rr() - 0.5) * 0.08);
            sticks.push(between(cylRaw(0.006, 4), new V3(x, y, z), top));
            tips.push(sphere(0.012, 5, 4).translate(top.x, top.y, top.z));
        }
        acc.add('woodRedOld', mergeRaw(sticks));
        acc.add('paper', mergeRaw(tips));
    }
    function ding(acc, o) {
        const b = o.old ? 'bronzeOld' : 'bronze', st = o.old ? 'stoneOld' : 'stone';
        acc.add(st, lathe([[0, 0], [0.95, 0], [0.95, 0.12], [0.8, 0.2], [0.7, 0.55], [0.85, 0.62], [0.85, 0.72], [0, 0.72]], 8), null, { grime: 0 });
        const y0 = 0.72;
        // badan bejana
        acc.add(b, lathe([[0, 0.42], [0.35, 0.42], [0.58, 0.55], [0.68, 0.8], [0.66, 1.05], [0.6, 1.12], [0.7, 1.16], [0.7, 1.22], [0.6, 1.22], [0.55, 1.12]], 20, 1.2, true), M(0, y0, 0));
        acc.add(o.old ? 'stoneOld' : 'stone', new THREE.CircleGeometry(0.56, 16).rotateX(-Math.PI / 2), M(0, y0 + 1.08, 0));
        for (let i = 0; i < 3; i++) {
            const a = i * 2 * Math.PI / 3 + 0.3, x = Math.cos(a), z = Math.sin(a);
            const pts = [new V3(x * 0.48, 0.55, z * 0.48), new V3(x * 0.56, 0.3, z * 0.56), new V3(x * 0.6, 0.12, z * 0.6), new V3(x * 0.66, 0.0, z * 0.66)];
            const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.08, 8, false);
            acc.add(b, g, M(0, y0, 0));
            acc.add(b, sphere(0.11, 8, 6), M(x * 0.66, y0 + 0.04, z * 0.66));
        }
        // telinga tegak (鼎耳)
        [-1, 1].forEach(s => {
            const pts = [new V3(s * 0.62, 1.2, -0.2), new V3(s * 0.66, 1.55, -0.2), new V3(s * 0.66, 1.55, 0.2), new V3(s * 0.62, 1.2, 0.2)];
            acc.add(b, sweep(pts, 0.08, 0.06, 0.6, new V3(s, 0, 0)), M(0, y0, 0));
        });
        incenseSticks(acc, y0 + 1.08, 0.3, 14);
        smoke(acc, 0, y0 + 1.5, 0, 1);
    }
    function censerTower(acc, o) {
        const b = o.old ? 'bronzeOld' : 'bronze';
        acc.add(o.old ? 'stoneOld' : 'stone', boxB(1.6, 0.5, 1.6, 1.2), null, { grime: 0 });
        acc.add(b, boxB(1.2, 0.8, 1.2, 1.2, { pz: [1, 1], nz: [1, 1], px: [1, 1], nx: [1, 1] }), M(0, 0.5, 0));
        let y = 1.3, w = 1.0;
        for (let t = 0; t < 3; t++) {
            acc.add(b, boxB(w * 0.7, 0.45, w * 0.7, 1.2, { pz: [1, 1], nz: [1, 1], px: [1, 1], nx: [1, 1] }), M(0, y, 0));
            acc.push(M(0, y + 0.45, 0));
            G.roof(acc, { type: 'pyramid', n: 4, Re: w * 0.95, H: w * 0.55, lift: 0.18, flare: 0.1, O: 0.3, sc: 0.28, tile: b, fascia: b, soffit: b, rafter: b, T: 0.05, vMax: t < 2 ? 0.7 : 1, orn: false, pitch: 0.5 });
            acc.pop();
            y += 0.45 + w * 0.55 * G.prof(t < 2 ? 0.7 : 1);
            w *= 0.75;
        }
        acc.add(b, lathe([[0, 0], [0.1, 0], [0.12, 0.1], [0.06, 0.2], [0.09, 0.3], [0, 0.42]], 8), M(0, y - 0.05, 0));
        // lubang asap di sisi badan atas
        smoke(acc, 0, 1.9, 0, 0.9);
    }
    function stoneLantern(acc, o) {
        const st = o.old ? 'stoneOld' : 'stone';
        acc.add(st, lathe([[0, 0], [0.55, 0], [0.55, 0.16], [0.42, 0.24], [0.3, 0.3], [0, 0.3]], 8), null, { grime: 0 });
        acc.add(st, cyl(0.16, 0.2, 1.1, 8), M(0, 0.3, 0), { grime: 0 });
        acc.add(st, lathe([[0, 0], [0.24, 0], [0.5, 0.15], [0.5, 0.25], [0, 0.25]], 8), M(0, 1.4, 0));
        // kotak api dengan bukaan
        const y = 1.65, h = 0.55, r = 0.3;
        for (let i = 0; i < 4; i++) {
            const a = i * Math.PI / 2 + Math.PI / 4;
            acc.add(st, boxB(0.1, h, 0.1), M(Math.cos(a) * r * 1.1, y, Math.sin(a) * r * 1.1));
        }
        acc.add('paper', boxB(0.42, h * 0.8, 0.42, 1.2, { pz: [1, 1], nz: [1, 1], px: [1, 1], nx: [1, 1] }), M(0, y + 0.05, 0));
        acc.add(st, lathe([[0, 0], [0.62, 0], [0.64, 0.06], [0.42, 0.2], [0.14, 0.38], [0.06, 0.42], [0, 0.42]], 6), M(0, y + h, 0, Math.PI / 6));
        acc.add(st, lathe([[0, 0], [0.09, 0], [0.12, 0.08], [0.08, 0.18], [0, 0.26]], 8), M(0, y + h + 0.4, 0));
    }
    function lanternGeo(acc, mat, x, y, z, s = 1) {
        // badan lonjong kertas + tutup hitam + rumbai merah. (x,y,z) = titik kait atas
        const prof = [];
        for (let i = 0; i <= 12; i++) { const t = i / 12, a = -Math.PI / 2 + t * Math.PI; prof.push([Math.cos(a) * 0.3 * s + 0.0001, (Math.sin(a) * 0.5 + 0.5) * 0.52 * s]); }
        acc.add(mat, lathe(prof, 16, 1, true), M(x, y - 0.08 * s - 0.52 * s, z));
        acc.add('woodDark', cyl(0.14 * s, 0.14 * s, 0.08 * s, 12), M(x, y - 0.09 * s, z));
        acc.add('woodDark', cyl(0.14 * s, 0.14 * s, 0.07 * s, 12), M(x, y - 0.66 * s, z));
        acc.add('woodRed', cyl(0.02 * s, 0.07 * s, 0.32 * s, 6), M(x, y - 1.0 * s, z));
        acc.add('woodDark', cyl(0.008, 0.008, 0.1 * s, 4), M(x, y - 0.02 * s, z));
    }
    function stoneLion(acc, o) {
        const st = o.old ? 'stoneOld' : 'stone', side = o.side || 1;
        // alas (须弥座)
        acc.add(st, boxB(1.15, 0.22, 1.55), null, { grime: 0 });
        acc.add(o.old ? 'carveOld' : 'carve', box(0.95, 0.6, 1.35, 1.2, { pz: [1, 1], nz: [1, 1], px: [1.35, 1], nx: [1.35, 1] }), M(0, 0.52, 0), { grime: 0 });
        acc.add(st, boxB(1.1, 0.14, 1.5), M(0, 0.82, 0));
        const y = 0.96, parts = [];
        const add = (g, m) => { if (m) g.applyMatrix4(m); parts.push(g); };
        add(sphere(0.5, 14, 10), M(0, y + 0.38, -0.25, 0, 0, 0, 0.82, 0.72, 0.95));    // pinggul duduk
        add(sphere(0.42, 14, 10), M(0, y + 0.78, 0.12, 0, 0.3, 0, 0.85, 1.05, 0.8));   // dada
        [-1, 1].forEach(s => {
            add(cyl(0.11, 0.15, 0.75, 8), M(s * 0.24, y + 0.02, 0.38, 0, -0.08));        // kaki depan
            add(sphere(0.16, 8, 6), M(s * 0.25, y + 0.07, 0.5, 0, 0, 0, 1, 0.65, 1.3));  // telapak
            add(sphere(0.24, 10, 8), M(s * 0.34, y + 0.2, -0.32, 0, 0, 0, 0.8, 0.8, 1.2)); // paha belakang
        });
        // kepala besar + surai keriting
        const hy = y + 1.32, hz = 0.28;
        add(sphere(0.36, 16, 12), M(0, hy, hz, 0, 0, 0, 1.05, 0.95, 0.95));
        for (let i = 0; i < 16; i++) {
            const a = i / 16 * Math.PI * 2;
            add(sphere(0.12, 8, 6), M(Math.cos(a) * 0.36, hy + Math.sin(a) * 0.34, hz - 0.18));
            if (i % 2 === 0) add(sphere(0.1, 8, 6), M(Math.cos(a) * 0.24, hy + Math.sin(a) * 0.24 + 0.04, hz - 0.32));
        }
        for (let k = 0; k < 9; k++) add(sphere(0.085, 6, 5), M(((k % 3) - 1) * 0.15, hy + 0.32 + Math.floor(k / 3) * 0.05, hz + 0.06 - Math.floor(k / 3) * 0.13));
        add(sphere(0.18, 10, 8), M(0, hy - 0.08, hz + 0.3, 0, 0, 0, 1.2, 0.8, 1));          // moncong
        add(sphere(0.07, 6, 5), M(0, hy + 0.02, hz + 0.47));                                 // hidung
        [-1, 1].forEach(s => {
            add(sphere(0.075, 8, 6), M(s * 0.15, hy + 0.12, hz + 0.3));                       // mata menonjol
            add(sphere(0.07, 6, 5), M(s * 0.3, hy + 0.26, hz + 0.02, 0, 0, 0, 0.6, 1, 0.6));  // telinga
        });
        add(sphere(0.12, 8, 6), M(0, hy - 0.24, hz + 0.3, 0, 0, 0, 1.3, 0.5, 0.9));          // rahang terbuka
        // ekor keriting
        for (let k = 0; k < 5; k++) add(sphere(0.1, 6, 5), M(((k % 3) - 1) * 0.12, y + 0.5 + k * 0.07, -0.68));
        // bola (jantan) atau anak singa (betina) di bawah kaki
        if (o.female) add(sphere(0.18, 10, 8), M(side * 0.28, y + 0.14, 0.52, 0, 0, 0, 1, 0.8, 1));
        else {
            add(sphere(0.2, 12, 10), M(side * 0.3, y + 0.2, 0.55));
        }
        const body = bumpy(mergeRaw(parts), 0.018, 7, o.female ? 3 : 2);
        acc.add(st, body, null, { grime: 0.8 });
    }
    function stele(acc, o) {
        const st = o.old ? 'stoneOld' : 'stone';
        if (o.turtle) {
            acc.add(st, boxB(2.0, 0.25, 3.0), null, { grime: 0 });
            const shell = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
            shell.scale(0.95, 0.55, 1.35);
            acc.add(st, bumpy(shell, 0.03, 4, 5), M(0, 0.25, 0), { grime: 0.25 });
            acc.add(st, bumpy(mergeRaw([sphere(0.32, 12, 10).scale(1, 0.85, 1.2).translate(0, 0.5, 1.5), cyl(0.2, 0.26, 0.5, 10).rotateX(Math.PI / 2).translate(0, 0.42, 1.0)]), 0.02, 8, 6), M(0, 0.25, 0));
            [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(([sx, sz]) => acc.add(st, sphere(0.25, 10, 8).scale(1.2, 0.6, 1), M(sx * 0.85, 0.35, sz * 0.9)));
            acc.add(st, boxB(1.3, 0.25, 0.55), M(0, 0.78, 0));
        } else {
            acc.add(st, boxB(1.7, 0.6, 0.85), null, { grime: 0 });
        }
        const y0 = o.turtle ? 1.03 : 0.6, h = 2.6, w = 1.15;
        acc.add('steleOld', box(w, h, 0.3, 1.2, { pz: [1, 1], nz: [1, 1] }), M(0, y0 + h / 2, 0), { grime: y0 });
        const crown = new THREE.CylinderGeometry(w / 2, w / 2, 0.34, 20, 1, false, -Math.PI / 2, Math.PI);
        crown.rotateX(Math.PI / 2); remapUV(crown, 0.8);
        acc.add(o.old ? 'carveOld' : 'carve', crown, M(0, y0 + h, 0));
    }
    function balustradeAsset(acc, o) {
        const m = mats(o.old);
        acc.add(m.stone, boxB(6.2, 0.18, 0.5), null, { grime: 0 });
        G.balustrade(acc, new V3(-3, 0.18, 0), new V3(3, 0.18, 0), 0.95, m.stone, m.carve);
    }
    function stairsAsset(acc, o) {
        const m = mats(o.old);
        const h = 1.6;
        acc.push(M(0, 0, 3.2)); const L = G.stairs(acc, 3.2, h, m.stone, { ramp: false }); acc.pop();
        acc.add(m.pave, boxB(4.4, 0.08, 1.2, 2.4), M(0, h - 0.08, 3.2 - L - 0.6));
        acc.add(m.stone, boxB(4.4, h - 0.08, 1.2, 1.2), M(0, 0, 3.2 - L - 0.6), { grime: 0 });
        G.balustrade(acc, new V3(-1.85, 0.05, 3.1), new V3(-1.85, h, 3.2 - L), 0.9, m.stone, m.carve);
        G.balustrade(acc, new V3(1.85, 0.05, 3.1), new V3(1.85, h, 3.2 - L), 0.9, m.stone, m.carve);
    }

    /* ======================= PINTU KAYU PAPAN ======================= */
    // Satu daun pintu: engsel di x=0, daun memanjang ke arah dir (+1 / -1), muka depan menghadap +z, dasar y=0.
    // Papan vertikal terpisah (celah & tebal sedikit beda), palang belakang, paku (门钉) setengah bola,
    // pelat sudut besi (包叶), pegangan singa + gelang (铺首), dan poros engsel.
    function doorLeaf(acc, o) {
        const w = o.w, h = o.h, t = o.t || 0.14, dir = o.dir || 1, old = o.old;
        const wood = old ? 'woodRedOld' : 'woodRed', metal = 'bronze', iron = old ? 'ironOld' : 'iron';
        const r = TX.rng(o.seed || 7);
        const n = Math.max(3, Math.round(w / 0.42)), pw = w / n;
        for (let i = 0; i < n; i++) {
            const tt = t * (0.93 + r() * 0.07), hh = h - (old ? r() * 0.025 : 0);
            acc.add(wood, box(pw - 0.01, hh, tt, 1.2, { off: [r(), r()] }), M(dir * pw * (i + 0.5), hh / 2, (tt - t) / 2));
        }
        // palang belakang (穿带) + papan penahan bawah
        const nb = Math.max(3, Math.round(h / 0.9));
        for (let k = 0; k < nb; k++) acc.add('woodDark', box(w - 0.08, 0.14, 0.06), M(dir * w / 2, h * (0.1 + 0.8 * k / (nb - 1)), -t / 2 - 0.03));
        acc.add('woodDark', box(w, 0.12, t + 0.03), M(dir * w / 2, 0.06, 0));
        // paku pintu
        if (o.studs) {
            const rows = o.studs, cols = o.studCols || o.studs, sr = o.studR || 0.06, list = [];
            const dome = new THREE.SphereGeometry(sr, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2);
            dome.rotateX(Math.PI / 2); dome.scale(1, 1, 0.8);
            for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
                const x = dir * w * (0.13 + 0.74 * i / (cols - 1)), y = h * (0.1 + 0.8 * j / (rows - 1));
                list.push(dome.clone().translate(x, y, t / 2));
            }
            acc.add(metal, mergeRaw(list));
        }
        // pelat besi sudut (depan) di keempat pojok
        const pl = Math.min(0.5, w * 0.22);
        [[pl / 2, 0.16], [w - pl / 2, 0.16], [pl / 2, h - 0.16], [w - pl / 2, h - 0.16]].forEach(([x, y]) => {
            acc.add(iron, box(pl, 0.3, 0.012, 0.6), M(dir * x, y, t / 2 + 0.006));
            acc.add(iron, box(pl, 0.3, 0.012, 0.6), M(dir * x, y, -t / 2 - 0.006));
        });
        // pegangan singa + gelang di tepi pertemuan
        if (o.knock !== false) {
            const ks = o.ks || 1, x = dir * (w - 0.3 * ks), y = Math.min(h * 0.48, 1.25 + h * 0.1);
            const plate = cyl(0.19 * ks, 0.19 * ks, 0.03, 16, 0.6); plate.rotateX(Math.PI / 2);
            acc.add(metal, plate, M(x, y, t / 2));
            const face = bumpy(sphere(0.12 * ks, 10, 8, 0.6), 0.02 * ks, 18 / ks, (o.seed || 7) + 3); face.scale(1, 1, 0.55);
            acc.add(metal, face, M(x, y + 0.01, t / 2 + 0.03));
            const ring = new THREE.TorusGeometry(0.12 * ks, 0.016 * ks, 6, 18);
            acc.add(metal, ring, M(x, y - 0.16 * ks, t / 2 + 0.05, 0, -0.25));
        }
        // poros engsel
        acc.add('woodDark', cyl(0.05, 0.05, h + 0.12, 8), M(dir * 0.045, -0.06, -0.02));
    }
    // Sepasang daun pintu pada bukaan selebar W (tengah x=0) di bidang z; open = sudut buka ke dalam (-z), rad.
    function doorPair(acc, o) {
        const hw = o.W / 2;
        [-1, 1].forEach(s => {
            acc.push(M(s * hw, o.y || 0, o.z || 0, -s * (o.open || 0)));
            doorLeaf(acc, Object.assign({}, o, { w: hw - 0.005, h: o.H, dir: -s, seed: s > 0 ? 11 : 7 }));
            acc.pop();
        });
    }

    // Dinding bata berpenutup genteng (pagar halaman)
    function copingWall(acc, a, b, h, brick, tile) {
        G.wall(acc, a, b, 0, h, 0.45, brick);
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        acc.push(M((a[0] + b[0]) / 2, h, (a[1] + b[1]) / 2, -Math.atan2(b[1] - a[1], b[0] - a[0])));
        G.roof(acc, { type: 'gable', X: L / 2 + 0.1, Z: 0.5, H: 0.32, O: 0.3, sc: 0.45, tile, fascia: brick, soffit: brick, rafter: brick, T: 0.08, orn: false, ridgeH: 0.18 });
        acc.pop();
    }
    // Gerbang rumah bangsawan (宅门): pintu ganda, 门簪, batu genderang (抱鼓石), atap pelana. Pusat di bidang pintu.
    function houseGate(acc, old) {
        const brick = old ? 'brickOld' : 'brick', st = old ? 'stoneOld' : 'stone';
        acc.add(st, boxB(3.0, 0.4, 2.6), null, { grime: 0 });
        G.wall(acc, [-1.5, 0], [-0.75, 0], 0.4, 3.0, 0.5, brick);
        G.wall(acc, [0.75, 0], [1.5, 0], 0.4, 3.0, 0.5, brick);
        // kusen + ambang
        acc.add('woodDark', boxB(0.1, 2.5, 0.22), M(-0.79, 0.4, 0));
        acc.add('woodDark', boxB(0.1, 2.5, 0.22), M(0.79, 0.4, 0));
        acc.add(st, boxB(1.6, 0.18, 0.3), M(0, 0.4, 0));
        doorPair(acc, { W: 1.48, H: 2.32, y: 0.58, z: 0, open: 0, old, t: 0.08, ks: 0.55, studs: 0 });
        acc.add(old ? 'woodDark' : 'woodRed', boxB(1.6, 0.5, 0.3), M(0, 2.9, 0));
        [-0.55, 0.55].forEach(x => { const d = cyl(0.12, 0.12, 0.16, 8); d.rotateX(Math.PI / 2); acc.add(old ? 'bronzeOld' : 'bronze', d, M(x * 0.5, 3.05, 0.2)); });
        // 抱鼓石 di kiri-kanan depan pintu
        [-1, 1].forEach(s => {
            acc.add(st, boxB(0.3, 0.45, 0.55), M(s * 0.98, 0.4, 0.42), { grime: 0.4 });
            const drum = cyl(0.3, 0.3, 0.24, 16, 1.2); drum.translate(0, -0.12, 0); drum.rotateZ(Math.PI / 2);
            acc.add(old ? 'carveOld' : 'carve', drum, M(s * 0.98, 1.15, 0.42));
        });
        acc.push(M(0, 3.4, 0));
        G.roof(acc, { type: 'gable', X: 1.9, Z: 1.8, H: 1.0, O: 0.6, sc: 0.55, tile: old ? 'tileOld' : 'tileClean', fascia: 'woodDark', soffit: 'woodDark', rafter: 'woodDark', T: 0.12, ridgeH: 0.28 });
        acc.pop();
    }
    function mansionGate(acc, o) {
        const old = o.old, brick = old ? 'brickOld' : 'brick', tile = old ? 'tileOld' : 'tileClean';
        houseGate(acc, old);
        copingWall(acc, [-5, 0], [-1.5, 0], 3.2, brick, tile);
        copingWall(acc, [1.5, 0], [5, 0], 3.2, brick, tile);
        lanternGeo(acc, 'lantern:1:王', -1.15, 3.25, 0.75, 0.75);
        lanternGeo(acc, 'lantern:1:府', 1.15, 3.25, 0.75, 0.75);
    }

    /* ======================= PROPERTI KAMPUNG / PASAR ======================= */
    function well(acc, o) {
        const old = o.old, st = old ? 'stoneOld' : 'stone';
        acc.add(old ? 'paveOld' : 'pave', boxB(3.2, 0.1, 3.2, 2.4), null, { grime: 0 });
        acc.add(st, lathe([[0.84, 0.1], [0.86, 0.2], [0.8, 0.72], [0.88, 0.78], [0.88, 0.9], [0.52, 0.9], [0.52, -0.8]], 8, 1.2), null, { grime: 0.1 });
        acc.add('iron', new THREE.CircleGeometry(0.52, 8).rotateX(-Math.PI / 2), M(0, -0.35, 0));
        // kerekan kayu beratap
        [-1, 1].forEach(s => acc.add('woodDark', boxB(0.14, 2.25, 0.14), M(s * 1.02, 0.1, 0), { grime: 0.1 }));
        const axle = cyl(0.06, 0.06, 2.1, 8); axle.rotateZ(Math.PI / 2); axle.translate(1.05, 0, 0);
        acc.add('woodDark', axle, M(0, 1.55, 0));
        const coil = cyl(0.11, 0.11, 0.55, 10); coil.rotateZ(Math.PI / 2); coil.translate(0.27, 0, 0);
        acc.add('clothHempOld', coil, M(0, 1.55, 0));
        acc.add('woodDark', boxB(0.06, 0.4, 0.06), M(1.18, 1.2, 0.0));
        acc.add('woodDark', box(0.32, 0.05, 0.05), M(1.3, 1.22, 0));
        acc.add('clothHempOld', cyl(0.012, 0.012, 1.1, 4), M(0.05, 0.45, 0.1));
        acc.add('woodDark', boxB(2.3, 0.12, 0.16), M(0, 2.3, 0));
        acc.push(M(0, 2.42, 0));
        G.roof(acc, { type: 'gable', X: 1.35, Z: 0.85, H: 0.5, O: 0.3, sc: 0.45, tile: old ? 'tileOld' : 'tileClean', fascia: 'woodDark', soffit: 'woodDark', rafter: 'woodDark', T: 0.07, orn: false, ridgeH: 0.16 });
        acc.pop();
        // ember kayu di lantai
        bucket(acc, 1.25, 0.1, 0.75, 1);
    }
    function bucket(acc, x, y, z, s) {
        acc.add('woodDark', lathe([[0.17, 0], [0.2, 0.3], [0.18, 0.3], [0.15, 0.03], [0.0001, 0.03]].map(p => [p[0] * s, p[1] * s]), 10, 0.6), M(x, y, z));
        [0.06, 0.24].forEach(h => acc.add('iron', lathe([[0.18 * s + 0.012, (h - 0.02) * s], [0.18 * s + 0.012, (h + 0.02) * s]], 10, 0.6), M(x, y, z)));
    }
    function barrel(acc, x, y, z, s, lying) {
        const prof = [[0.0001, 0], [0.26, 0], [0.3, 0.2], [0.31, 0.4], [0.3, 0.6], [0.26, 0.8], [0.0001, 0.8]].map(p => [p[0] * s, p[1] * s]);
        const g = lathe(prof, 12, 1.2);
        [0.1, 0.24, 0.56, 0.7].forEach(h => {
            const rr = (h < 0.4 ? 0.26 + (h / 0.2) * 0.04 : 0.26 + ((0.8 - h) / 0.2) * 0.04);
            const hoop = lathe([[Math.min(0.31, rr) * s + 0.01, (h - 0.025) * s], [Math.min(0.31, rr) * s + 0.01, (h + 0.025) * s]], 12, 0.6);
            acc.add('ironOld', hoop, lying ? M(x, y + 0.31 * s, z - 0.4 * s, 0, Math.PI / 2) : M(x, y, z));
        });
        acc.add('woodDark', g, lying ? M(x, y + 0.31 * s, z - 0.4 * s, 0, Math.PI / 2) : M(x, y, z), { grime: 0 });
    }
    function crate(acc, x, y, z, s, ry = 0) {
        acc.add('woodDark', boxB(s, s, s, 1.2, { px: [1, 1], nx: [1, 1], py: [1, 1], ny: [1, 1], pz: [1, 1], nz: [1, 1], off: [x * 0.37, z * 0.21] }), M(x, y, z, ry), { grime: 0 });
        [0, s - 0.07].forEach(h => acc.add('woodDark', boxB(s + 0.03, 0.07, s + 0.03, 1.2, {}), M(x, y + h, z, ry)));
    }
    function barrelsCrates(acc) {
        barrel(acc, 0, 0, 0, 1); barrel(acc, 0.68, 0, 0.15, 0.95); barrel(acc, 0.3, 0, 0.72, 1);
        barrel(acc, -0.9, 0, 0.6, 1, true);
        crate(acc, -0.9, 0, -0.5, 0.8, 0.2); crate(acc, -0.85, 0.8, -0.5, 0.6, -0.15); crate(acc, 1.5, 0, -0.4, 0.7, 0.5);
        acc.add('clothHempOld', bumpy(sphere(0.32, 10, 8), 0.04, 5, 3).scale(1, 0.62, 0.85), M(1.5, 0.92, -0.4));
    }
    function jars(acc) {
        const big = [[0.0001, 0], [0.42, 0], [0.56, 0.15], [0.68, 0.5], [0.66, 0.8], [0.6, 0.93], [0.63, 0.98], [0.56, 1.0], [0.52, 0.9], [0.5, 0.3], [0.0001, 0.3]];
        const small = [[0.0001, 0], [0.18, 0], [0.3, 0.25], [0.33, 0.42], [0.26, 0.6], [0.14, 0.66], [0.15, 0.72], [0.12, 0.74], [0.0001, 0.74]];
        const put = (prof, x, z, s, ry = 0) => acc.add('jarOld', lathe(prof.map(p => [p[0] * s, p[1] * s]), 16, 1.2, true), M(x, 0, z, ry), { grime: 0 });
        put(big, 0, 0, 1); put(big, 1.45, 0.25, 0.85, 1);
        acc.add('iron', new THREE.CircleGeometry(0.52, 16).rotateX(-Math.PI / 2), M(0, 0.86, 0));
        acc.add('woodDark', cyl(0.6, 0.6, 0.05, 16), M(1.45, 0.85, 0.25));
        put(small, -0.95, 0.4, 1); put(small, -0.85, -0.45, 0.8, 2); put(small, -1.5, 0.05, 1.15, 4);
        [[-0.95, 0.4, 1], [-1.5, 0.05, 1.15]].forEach(([x, z, s]) => acc.add('clothRedOld', lathe([[0.16 * s, 0.68 * s], [0.18 * s, 0.73 * s], [0.0001, 0.79 * s]], 10, 0.6), M(x, 0, z)));
        // satu guci kecil terguling
        acc.add('jarOld', lathe(small.map(p => [p[0] * 0.7, p[1] * 0.7]), 12, 1.2, true), M(0.7, 0.23, 1.0, 0.6, Math.PI / 2 - 0.15));
    }
    function weaponRack(acc, o) {
        const wood = 'woodRedOld', st = 'ironOld';
        [-1.25, 1.25].forEach(x => {
            acc.add('woodDark', boxB(0.22, 0.12, 0.8), M(x, 0, 0), { grime: 0 });
            acc.add(wood, boxB(0.12, 2.0, 0.12), M(x, 0.12, 0), { grime: 0 });
            acc.add(wood, lathe([[0.0001, 0], [0.09, 0], [0.05, 0.1], [0.0001, 0.12]], 6), M(x, 2.12, 0));
        });
        acc.add(wood, boxB(2.7, 0.1, 0.14), M(0, 1.82, 0));
        acc.add(wood, boxB(2.7, 0.08, 0.3), M(0, 0.35, 0));
        acc.add('woodDark', boxB(2.5, 0.06, 0.3), M(0, 0.12, 0));
        const shaft = (x, L, lean) => { acc.add(lean ? 'woodDark' : wood, cyl(0.02, 0.025, L, 6), M(x, 0.18, 0, 0, lean || 0)); return L + 0.18; };
        const tip = (x, y, lean) => {
            acc.push(M(x, 0.18, 0, 0, lean || 0)); acc.push(M(0, y - 0.18, 0));
            acc.add(st, lathe([[0.0001, 0], [0.03, 0], [0.04, 0.06], [0.025, 0.24], [0.0001, 0.32]], 4, 0.3));
            acc.add('clothRedOld', cyl(0.025, 0.1, 0.16, 8), M(0, -0.16, 0));
            acc.pop(); acc.pop();
        };
        // tombak berumbai merah
        [-0.9, -0.55, -0.2].forEach((x, i) => { const y = shaft(x, 2.4 + i * 0.05); tip(x, y); });
        // golok bulan sabit (guandao)
        [0.25, 0.7].forEach((x, i) => {
            const y = shaft(x, 2.2);
            const blade = extrudeXY([[0, 0], [0.1, 0.04], [0.2, 0.3], [0.2, 0.62], [0.06, 0.8], [0.03, 0.58], [0.06, 0.3], [0, 0.18]], null, 0.014, 0.4);
            acc.add(st, blade, M(x - 0.02, y - 0.1, 0, Math.PI / 2 * (i ? 1 : -1)));
            acc.add('bronzeOld', cyl(0.035, 0.035, 0.08, 8), M(x, y - 0.14, 0));
        });
        // tombak bercabang (ji)
        const xj = 1.0, yj = shaft(xj, 2.5);
        tip(xj, yj);
        acc.add(st, extrudeXY([[0, 0], [0.22, -0.04], [0.3, 0.06], [0.2, 0.04], [0, 0.07]], null, 0.012, 0.4), M(xj, yj - 0.05, 0, Math.PI / 2));
    }
    function marketStall(acc, o) {
        const W = 2.6, D = 1.3;
        acc.add('woodDark', boxB(W, 0.07, D, 1.2), M(0, 0.85, 0));
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => {
            acc.add('woodDark', boxB(0.08, 0.85, 0.08), M(sx * (W / 2 - 0.1), 0, sz * (D / 2 - 0.1)), { grime: 0 });
            acc.add('culm', cyl(0.035, 0.04, sz > 0 ? 2.3 : 2.75, 8), M(sx * (W / 2 + 0.1), 0, sz * (D / 2 + 0.15)), { grime: 0 });
        });
        acc.add('woodDark', boxB(W - 0.2, 0.05, D - 0.2, 1.2), M(0, 0.25, 0));
        // atap kain melendut (miring ke depan)
        const aw = new THREE.PlaneGeometry(W + 0.5, D + 0.7, 10, 5);
        aw.rotateX(-Math.PI / 2);
        const p = aw.attributes.position;
        for (let i = 0; i < p.count; i++) {
            const x = p.getX(i), z = p.getZ(i), u = x / (W / 2 + 0.25), v = z / (D / 2 + 0.35);
            p.setY(i, 2.52 - (v + 1) / 2 * 0.45 - (1 - u * u) * 0.07 - Math.sin((u + 1) * Math.PI * 2.5) * 0.015);
        }
        aw.computeVertexNormals();
        acc.add('clothIndigoOld', aw);
        const val = new THREE.PlaneGeometry(W + 0.5, 0.32, 10, 1);
        const vp = val.attributes.position;
        for (let i = 0; i < vp.count; i++) { const x = vp.getX(i); vp.setZ(i, Math.sin(x * 7) * 0.02); }
        val.computeVertexNormals();
        acc.add('clothRedOld', val, M(0, 1.92, D / 2 + 0.35));
        // dagangan: keranjang, gulungan kain, guci
        const basket = [[0.0001, 0], [0.2, 0], [0.27, 0.18], [0.25, 0.19], [0.18, 0.03], [0.0001, 0.03]];
        [[-0.85, 0.1], [-0.3, -0.2]].forEach(([x, z]) => {
            acc.add('culm', lathe(basket, 12, 0.5), M(x, 0.92, z));
            acc.add('clothHempOld', bumpy(sphere(0.21, 8, 6), 0.03, 9, 5).scale(1, 0.35, 1), M(x, 1.05, z));
        });
        [['clothIndigoOld', 0.4, 0.2], ['clothRedOld', 0.65, 0.05], ['clothHempOld', 0.9, 0.25]].forEach(([m, x, z]) => {
            const b = cyl(0.11, 0.11, 0.9, 12, 0.6); b.translate(0, -0.45, 0); b.rotateX(Math.PI / 2);
            acc.add(m, b, M(x, 1.03, z - 0.05));
        });
        acc.add('jarOld', lathe([[0.0001, 0], [0.12, 0], [0.18, 0.15], [0.17, 0.28], [0.09, 0.34], [0.1, 0.38], [0.0001, 0.38]], 10, 1.2, true), M(1.05, 0.92, -0.35));
        // papan nama gantung
        acc.add('banner:1:布:red', new THREE.PlaneGeometry(0.4, 0.85), M(-W / 2 + 0.25, 1.33, D / 2 + 0.38));
    }
    function cart(acc, o) {
        [-1, 1].forEach(s => {
            const rim = new THREE.TorusGeometry(0.56, 0.05, 5, 20); rim.rotateY(Math.PI / 2);
            acc.add('woodDark', rim, M(s * 0.88, 0.6, 0));
            acc.add('ironOld', (() => { const t = new THREE.TorusGeometry(0.605, 0.012, 4, 20); t.rotateY(Math.PI / 2); return t; })(), M(s * 0.88, 0.6, 0));
            for (let k = 0; k < 4; k++) acc.add('woodDark', box(0.04, 1.1, 0.05), M(s * 0.88, 0.6, 0, 0, k * Math.PI / 4 + 0.2));
            const hub = cyl(0.1, 0.1, 0.22, 10); hub.translate(0, -0.11, 0); hub.rotateZ(Math.PI / 2);
            acc.add('woodDark', hub, M(s * 0.88, 0.6, 0));
        });
        const ax = cyl(0.05, 0.05, 1.9, 8); ax.translate(0, -0.95, 0); ax.rotateZ(Math.PI / 2);
        acc.add('woodDark', ax, M(0, 0.6, 0));
        acc.push(M(0, 0.68, 0, 0, 0.08));
        acc.add('woodDark', boxB(1.45, 0.08, 2.3, 1.2), M(0, 0, 0));
        [-1, 1].forEach(s => acc.add('woodDark', boxB(0.06, 0.32, 2.3, 1.2), M(s * 0.7, 0.08, 0)));
        acc.add('woodDark', boxB(1.45, 0.32, 0.06, 1.2), M(0, 0.08, -1.12));
        // poros penarik
        [-0.55, 0.55].forEach(x => acc.add('woodDark', between(cylRaw(0.045, 6), new V3(x, 0.02, -0.9), new V3(x * 0.85, 0.02, 2.9))));
        acc.add('woodDark', box(1.0, 0.06, 0.06), M(0, 0.04, 2.6));
        // karung muatan
        [[-0.3, 0.2, -0.5], [0.32, 0.2, -0.3], [0, 0.2, 0.4], [0.05, 0.55, -0.4]].forEach(([x, y, z], i) =>
            acc.add('clothHempOld', bumpy(sphere(0.36, 10, 8), 0.05, 4, 11 + i).scale(1, 0.55, 0.78), M(x, y, z, i * 0.7)));
        acc.pop();
    }
    function stoneTableSet(acc, o) {
        const st = o.old ? 'stoneOld' : 'stone';
        acc.add(st, lathe([[0.0001, 0], [0.34, 0], [0.24, 0.1], [0.18, 0.55], [0.26, 0.66], [0.6, 0.7], [0.6, 0.8], [0.0001, 0.8]], 14, 1.2), null, { grime: 0 });
        for (let i = 0; i < 4; i++) {
            const a = i * Math.PI / 2 + 0.4;
            acc.add(st, lathe([[0.0001, 0], [0.19, 0], [0.24, 0.12], [0.25, 0.24], [0.2, 0.42], [0.0001, 0.42]], 12, 1.2), M(Math.cos(a) * 1.0, 0, Math.sin(a) * 1.0), { grime: 0 });
        }
        // teko + cawan
        acc.add('jarOld', lathe([[0.0001, 0], [0.07, 0], [0.1, 0.06], [0.08, 0.12], [0.03, 0.14], [0.035, 0.16], [0.0001, 0.17]], 10, 1.2, true), M(0.1, 0.8, -0.1));
        acc.add('jarOld', between(cylRaw(0.012, 5), new V3(0.18, 0.86, -0.1), new V3(0.26, 0.93, -0.1)));
        [[-0.25, 0.15], [0.3, 0.25], [-0.1, -0.35]].forEach(([x, z]) => acc.add('jarOld', lathe([[0.0001, 0], [0.025, 0], [0.04, 0.045], [0.035, 0.045], [0.02, 0.008], [0.0001, 0.008]], 8, 0.3, true), M(x, 0.8, z)));
    }
    function wineFlag(acc, o) {
        acc.add('stoneOld', boxB(0.6, 0.35, 0.6), null, { grime: 0 });
        acc.add('culm', cyl(0.05, 0.065, 6.2, 8), M(0, 0.35, 0), { grime: 0.35 });
        const arm = cyl(0.035, 0.035, 1.3, 6); arm.rotateZ(Math.PI / 2);
        acc.add('culm', arm, M(0.62, 6.1, 0));
        const flag = new THREE.PlaneGeometry(0.95, 2.6, 1, 10);
        const p = flag.attributes.position;
        for (let i = 0; i < p.count; i++) { const y = p.getY(i), t = (1.3 - y) / 2.6; p.setZ(i, Math.sin(t * 5) * 0.05 * t); p.setX(i, p.getX(i) + t * t * 0.12); }
        flag.computeVertexNormals();
        acc.add('banner:1:' + (o.text || '酒'), flag, M(0.7, 6.05 - 1.3, 0, Math.PI / 2 * 0.15));
        acc.add('clothRedOld', cyl(0.015, 0.015, 0.25, 4), M(0.3, 5.85, 0));
        acc.add('clothRedOld', cyl(0.015, 0.015, 0.25, 4), M(1.1, 5.85, 0));
    }
    function taihuRock(acc, o) {
        const r = TX.rng(o.seed), st = o.mat || 'stoneOld';
        let y = 0;
        for (let i = 0; i < o.n; i++) {
            const s = (1 - i / (o.n + 1)) * o.s;
            const g = sphere(s * (0.55 + r() * 0.2), 14, 10, 1.2);
            g.scale(0.9 + r() * 0.4, 1.3 + r() * 0.6, 0.7 + r() * 0.3);
            bumpy(g, s * 0.22, 1.5 / s, o.seed * 7 + i);
            bumpy(g, s * 0.07, 5 / s, o.seed * 13 + i);
            g.computeBoundingBox();
            const lift = -g.boundingBox.min.y;
            acc.add(st, g, M((r() - 0.5) * s * 0.6, y + lift * 0.85, (r() - 0.5) * s * 0.3, r() * 6, (r() - 0.5) * 0.3, (r() - 0.5) * 0.35), { grime: 0 });
            y += (g.boundingBox.max.y - g.boundingBox.min.y) * 0.62;
        }
        for (let i = 0; i < 5; i++) {
            const a = r() * 6.28, d = o.s * (0.7 + r() * 0.4), g = bumpy(sphere(o.s * (0.18 + r() * 0.12), 8, 6, 1.2), o.s * 0.05, 4 / o.s, i + o.seed);
            g.scale(1, 0.6, 1);
            acc.add(st, g, M(Math.cos(a) * d, 0.05, Math.sin(a) * d), { grime: 0 });
        }
    }
    function moonGateWall(acc, o) {
        const old = o.old, L = 8, H = 3.2, t = 0.4, cy = 1.55, R = 1.27;
        const holeC = [];
        for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2; holeC.push([Math.cos(a) * R, cy + Math.sin(a) * R]); }
        const win = x => [[x - 0.45, 1.25], [x + 0.45, 1.25], [x + 0.45, 2.15], [x - 0.45, 2.15]];
        const g = extrudeXY([[-L / 2, 0], [L / 2, 0], [L / 2, H], [-L / 2, H]], [holeC, win(-2.7), win(2.7)], t, 1.2);
        // plester: v 0..1 = kaki..puncak dinding (noda lembap di bawah)
        const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
        for (let i = 0; i < p.count; i++) {
            const az = Math.abs(n.getZ(i)), ax = Math.abs(n.getX(i));
            uv.setXY(i, (az > ax ? p.getX(i) : p.getZ(i) + p.getX(i)) / (L / 3), p.getY(i) / H);
        }
        acc.add(old ? 'plasterWhiteOld' : 'plasterWhiteOld', g, null, { grime: 0 });
        acc.add(old ? 'stoneOld' : 'stone', boxB(L, 0.26, t + 0.1, 1.2), null, { grime: 0 });
        const ring = new THREE.TorusGeometry(R + 0.06, 0.07, 4, 40);
        [-1, 1].forEach(s => acc.add('brickOld', ring.clone(), M(0, cy, s * (t / 2 + 0.01))));
        [-2.7, 2.7].forEach(x => {
            acc.add('windowDark', box(0.9, 0.9, 0.06, 1.2, { pz: [1, 1], nz: [1, 1] }), M(x, 1.7, 0));
            acc.add('brickOld', box(1.06, 0.08, t + 0.06), M(x, 2.19, 0));
            acc.add('brickOld', box(1.06, 0.08, t + 0.06), M(x, 1.21, 0));
            acc.add('brickOld', box(0.08, 0.98, t + 0.06), M(x - 0.49, 1.7, 0));
            acc.add('brickOld', box(0.08, 0.98, t + 0.06), M(x + 0.49, 1.7, 0));
        });
        acc.add('brickOld', boxB(L, 0.18, t + 0.16), M(0, H, 0));
        acc.push(M(0, H + 0.18, 0));
        G.roof(acc, { type: 'gable', X: L / 2, Z: t / 2 + 0.4, H: 0.4, O: 0.42, sc: 0.5, tile: old ? 'tileOld' : 'tileClean', fascia: 'brickOld', soffit: 'brickOld', rafter: 'brickOld', T: 0.08, orn: false, ridgeH: 0.2 });
        acc.pop();
    }
    function flipG(g) {
        const ix = g.index.array;
        for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 2]; ix[i + 2] = t; }
        const n = g.attributes.normal;
        for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
        return g;
    }
    function tomb(acc, o) {
        const brick = 'brickOld', st = 'stoneOld';
        acc.add(st, cyl(1.85, 1.9, 0.3, 24, 1.2), null, { grime: 0 });
        acc.add(brick, cyl(1.6, 1.6, 0.85, 24, 1.2), M(0, 0.3, 0), { grime: 0.3 });
        const dome = [];
        for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI / 2; dome.push([Math.cos(a) * 1.68 + 0.0001, Math.sin(a) * 1.05]); }
        acc.add(brick, lathe(dome, 24, 1.2), M(0, 1.15, 0));
        acc.add(brick, cyl(1.72, 1.72, 0.08, 24, 1.2), M(0, 1.12, 0));
        acc.add(st, lathe([[0.0001, 0], [0.18, 0], [0.12, 0.18], [0.16, 0.3], [0.0001, 0.42]], 8), M(0, 2.17, 0));
        // nisan + meja persembahan
        acc.add(st, boxB(1.3, 0.25, 0.5), M(0, 0.3, 1.75), { grime: 0.3 });
        acc.add('steleOld', box(0.78, 1.3, 0.16, 1.2, { pz: [1, 1], nz: [1, 1] }), M(0, 0.55 + 0.65, 1.75));
        acc.add(st, boxB(0.95, 0.12, 0.26), M(0, 1.85, 1.75));
        acc.add(st, boxB(1.2, 0.5, 0.6), M(0, 0, 2.6), { grime: 0 });
        acc.add('bronzeOld', lathe([[0.0001, 0], [0.12, 0], [0.18, 0.06], [0.19, 0.16], [0.16, 0.2], [0.14, 0.18], [0.0001, 0.18]], 12, 0.6, true), M(0, 0.5, 2.6));
        acc.push(M(0, 0, 2.6)); incenseSticks(acc, 0.68, 0.1, 5); acc.pop();
        smoke(acc, 0, 1.05, 2.6, 0.6);
        acc.add('jarOld', lathe([[0.0001, 0], [0.05, 0], [0.08, 0.08], [0.05, 0.16], [0.03, 0.2], [0.0001, 0.2]], 8, 0.4, true), M(-0.4, 0.5, 2.6));
        acc.add('jarOld', lathe([[0.0001, 0], [0.05, 0], [0.08, 0.08], [0.05, 0.16], [0.03, 0.2], [0.0001, 0.2]], 8, 0.4, true), M(0.42, 0.5, 2.55));
    }
    function gongStand(acc, o) {
        const wood = 'woodRedOld';
        [-1.1, 1.1].forEach(x => {
            acc.add('woodDark', boxB(0.3, 0.12, 0.8), M(x, 0, 0), { grime: 0 });
            acc.add(wood, boxB(0.14, 2.5, 0.14), M(x, 0.12, 0), { grime: 0 });
        });
        acc.add(wood, boxB(2.6, 0.16, 0.18), M(0, 2.45, 0));
        acc.add(wood, boxB(2.2, 0.08, 0.12), M(0, 2.25, 0));
        const prof = [[0.0001, -0.03], [0.16, -0.03], [0.7, -0.05], [0.75, -0.04], [0.72, 0.02], [0.16, 0.02], [0.12, 0.06], [0.0001, 0.07]];
        const g = lathe(prof, 28, 1.2, false); g.rotateX(Math.PI / 2);
        acc.add('bronzeOld', g, M(0, 1.3, 0));
        [-0.45, 0.45].forEach(x => acc.add('clothHempOld', between(cylRaw(0.012, 4), new V3(x, 2.25, 0), new V3(x * 0.85, 1.3 + 0.58, 0))));
        acc.add('woodDark', between(cylRaw(0.025, 6), new V3(0.9, 0.12, 0.35), new V3(0.75, 1.0, 0.25)));
        acc.add('clothRedOld', bumpy(sphere(0.1, 8, 6), 0.01, 10, 4), M(0.74, 1.05, 0.25));
    }
    function bellFrame(acc, o) {
        const wood = 'woodRedOld';
        acc.add('stoneOld', boxB(3.4, 0.25, 1.6), null, { grime: 0 });
        [-1.3, 1.3].forEach(x => {
            acc.add(wood, boxB(0.24, 3.3, 0.24), M(x, 0.25, 0), { grime: 0.25 });
            [-1, 1].forEach(s => acc.add(wood, between(cylRaw(0.06, 6), new V3(x, 0.25, s * 0.65), new V3(x, 1.8, 0))));
        });
        acc.add(wood, boxB(3.2, 0.3, 0.3), M(0, 3.5, 0));
        acc.add('woodDark', boxB(3.0, 0.14, 0.2), M(0, 3.3, 0));
        const prof = [[0.0001, 0.6], [0.8, 0.5], [0.88, 0.3], [0.95, 0.3], [0.92, 0.38], [0.78, 0.6], [0.68, 1.1], [0.62, 1.7], [0.5, 1.95], [0.16, 2.05], [0.12, 2.2], [0.0001, 2.2]];
        acc.add('bronzeOld', lathe(prof, 20, 1.2, true), M(0, 0.95, 0));
        acc.add('bronzeOld', new THREE.TorusGeometry(0.12, 0.04, 6, 12), M(0, 3.25, 0));
        // batang pemukul gantung
        acc.add('woodDark', between(cylRaw(0.09, 8), new V3(0, 1.75, 1.0), new V3(0, 1.75, 2.4)));
        [1.2, 2.2].forEach(z => acc.add('clothHempOld', between(cylRaw(0.012, 4), new V3(0, 3.3, z * 0.3), new V3(0, 1.8, z))));
    }
    function zigzagBridge(acc, o) {
        const st = 'stoneOld', y = 0.65, Wd = 1.3;
        const P = [[-6.5, 0], [-3.3, 2.0], [0, 0], [3.3, 2.0], [6.5, 0]];
        for (let i = 0; i < P.length - 1; i++) {
            const [ax, az] = P[i], [bx, bz] = P[i + 1], L = Math.hypot(bx - ax, bz - az), ry = -Math.atan2(bz - az, bx - ax);
            acc.push(M((ax + bx) / 2, 0, (az + bz) / 2, ry));
            acc.add(st, boxB(L + Wd, 0.2, Wd, 1.2, { off: [i * 0.37, i * 0.53] }), M(0, y - 0.2, 0));
            [-1, 1].forEach(s => {
                const z = s * (Wd / 2 - 0.08), n = Math.max(2, Math.round(L / 1.1));
                for (let k = 0; k <= n; k++) acc.add(st, boxB(0.13, 0.55, 0.13), M(-L / 2 + L * k / n, y, z));
                acc.add(st, boxB(L, 0.09, 0.1), M(0, y + 0.42, z));
                acc.add(st, boxB(L, 0.06, 0.08), M(0, y + 0.12, z));
            });
            acc.pop();
        }
        P.forEach(([x, z], i) => acc.add(st, boxB(Wd + 0.1, y - 0.2, Wd + 0.1, 1.2, { off: [i * 0.3, 0] }), M(x, 0, z), { grime: 0 }));
        [[-7.6, 0], [7.6, 0]].forEach(([x, z]) => {
            acc.add(st, boxB(0.8, 0.22, Wd), M(x, 0, z), { grime: 0 });
            acc.add(st, boxB(0.5, 0.44, Wd), M(x + Math.sign(x) * -0.45, 0, z), { grime: 0 });
        });
    }
    function bambooFence(acc, o) {
        const r = TX.rng(o.seed || 5), L = 6, poles = [];
        for (let x = -L / 2; x <= L / 2 + 0.001; x += 0.13) {
            const h = 1.45 + r() * 0.2, g = cyl(0.03 + r() * 0.01, 0.035, h, 6, 1.2);
            g.applyMatrix4(M(x, 0, (r() - 0.5) * 0.02, r() * 3, (r() - 0.5) * 0.04));
            poles.push(g);
        }
        acc.add('culm', mergeRaw(poles), null, { grime: 0 });
        [0.35, 1.15].forEach(h => [-1, 1].forEach(s => {
            const g = cyl(0.025, 0.025, L, 6, 1.2); g.translate(0, -L / 2, 0); g.rotateZ(Math.PI / 2);
            acc.add('culm', g, M(0, h, s * 0.05));
        }));
        [-L / 2, 0, L / 2].forEach(x => acc.add('woodDark', boxB(0.12, 1.7, 0.12), M(x, 0, -0.1), { grime: 0 }));
    }
    function dock(acc, o) {
        const y = 0.6, L = 9, W = 2.4;
        acc.add('woodDark', boxB(W, 0.08, L, 1.2), M(0, y, 0), { grime: y - 0.1 });
        for (let z = -L / 2 + 0.5; z <= L / 2; z += 2) [-1, 1].forEach(s => {
            acc.add('woodDark', cyl(0.13, 0.14, y + 0.4, 8), M(s * (W / 2 - 0.1), 0, z), { grime: 0 });
            acc.add('woodDark', boxB(W, 0.14, 0.16), M(0, y - 0.16, z));
        });
        [-1, 1].forEach(s => acc.add('woodDark', boxB(0.12, 0.14, L), M(s * (W / 2 - 0.1), y - 0.16, 0)));
        // tiang tambat + gulungan tali
        acc.add('woodDark', cyl(0.12, 0.12, 0.6, 8), M(W / 2 - 0.25, y + 0.08, L / 2 - 0.4));
        acc.add('clothHempOld', new THREE.TorusGeometry(0.2, 0.04, 6, 14).rotateX(Math.PI / 2), M(-0.5, y + 0.12, L / 2 - 1.2));
        acc.add('clothHempOld', new THREE.TorusGeometry(0.17, 0.04, 6, 14).rotateX(Math.PI / 2), M(-0.5, y + 0.2, L / 2 - 1.2));
        acc.add('woodDark', cyl(0.06, 0.07, 2.6, 8), M(-W / 2 + 0.2, y, L / 2 - 0.3));
        acc.add('woodDark', boxB(0.9, 0.07, 0.07), M(-W / 2 + 0.55, y + 2.4, L / 2 - 0.3));
        lanternGeo(acc, 'lantern:1:渡', -W / 2 + 0.85, y + 2.4, L / 2 - 0.3, 0.8);
    }

    /* ======================= DAFTAR ======================= */
    window.ChinaKitCatalog = function () {
        const L = [];
        const add = (cat, id, name, age, build, extra = {}) => L.push(Object.assign({ cat, id, name, age, build }, extra));
        const OLD = 1, CLEAN = 0;
        // Kuil
        add('Kuil', 'hall_double_old', 'Aula Utama Atap Ganda Tua', OLD, a => hall(a, { bays: [3.2, 3.6, 3.8, 4.6, 3.8, 3.6, 3.2], dbays: [3.0, 3.6, 3.6, 3.0], colH: 5.0, colR: 0.3, ph: 1.4, margin: 2.4, roof: 'xieshan', double: true, inset: 3.0, upperH: 2.2, old: true, plaque: '大雄宝殿', rail: true, ramp: true, dsc: 1.05, pearl: true, dgPerBay: 1.5 }));
        add('Kuil', 'hall_xieshan_old', 'Aula Kuil Xieshan Tua', OLD, a => hall(a, { bays: [3.2, 3.8, 4.4, 3.8, 3.2], dbays: [3.2, 3.6, 3.2], colH: 4.4, ph: 1.0, roof: 'xieshan', old: true, plaque: '天王殿', dsc: 0.9 }));
        add('Kuil', 'hall_xieshan_clean', 'Aula Kuil Xieshan Bersih', CLEAN, a => hall(a, { bays: [3.2, 3.8, 4.4, 3.8, 3.2], dbays: [3.2, 3.6, 3.2], colH: 4.4, ph: 1.0, roof: 'xieshan', old: false, plaque: '观音殿', dsc: 0.9, rail: true }));
        add('Kuil', 'hall_hip_gold', 'Aula Istana Atap Emas', CLEAN, a => hall(a, { bays: [3.4, 3.8, 4.6, 3.8, 3.4], dbays: [3.2, 3.8, 3.2], colH: 4.8, colR: 0.28, ph: 1.6, margin: 2.6, roof: 'hip', double: true, inset: 2.8, upperH: 2.0, old: false, gold: true, plaque: '太和殿', rail: true, ramp: true, dsc: 1.0, pearl: false }));
        add('Kuil', 'hall_small_old', 'Kuil Kecil Sisi Tua', OLD, a => hall(a, { bays: [3.0, 3.6, 3.0], dbays: [3.0, 3.0], colH: 3.6, colR: 0.2, ph: 0.6, margin: 1.2, roof: 'xieshan', old: true, doors: [1], plaque: '土地祠', dsc: 0.7, tiers: 2 }));
        add('Kuil', 'gate_hall_old', 'Gerbang Gunung Shanmen Tua', OLD, a => hall(a, { bays: [3.4, 4.2, 3.4], dbays: [3.0, 3.0], colH: 4.2, ph: 0.8, margin: 1.4, roof: 'xieshan', old: true, doors: [0, 1, 2], frontWall: 'plaster', plaque: '古刹', dsc: 0.85 }));
        add('Kuil', 'temple_wall_old', 'Tembok Kuil Merah Tua 10m', OLD, a => templeWall(a, { old: true }));
        add('Kuil', 'temple_wall_clean', 'Tembok Kuil Merah Bersih 10m', CLEAN, a => templeWall(a, { old: false }));
        // Gerbang
        add('Gerbang', 'paifang_stone_old', 'Paifang Batu Tua', OLD, a => paifang(a, { old: true, stone: true, plaque: '忠义' }));
        add('Gerbang', 'paifang_wood_old', 'Paifang Kayu Tua', OLD, a => paifang(a, { old: true, plaque: '山门' }));
        add('Gerbang', 'paifang_wood_clean', 'Paifang Kayu Merah Bersih', CLEAN, a => paifang(a, { old: false, plaque: '福地' }));
        // Pagoda
        add('Pagoda', 'pagoda8_old', 'Pagoda Segi Delapan 7 Tingkat Tua', OLD, a => pagoda(a, { n: 8, tiers: 7, R: 3.1, old: true }));
        add('Pagoda', 'pagoda4_clean', 'Pagoda Segi Empat 5 Tingkat Bersih', CLEAN, a => pagoda(a, { n: 4, tiers: 5, R: 3.0, old: false, shrink: 0.88 }));
        add('Pagoda', 'pagoda6_old', 'Pagoda Segi Enam 3 Tingkat Tua', OLD, a => pagoda(a, { n: 6, tiers: 3, R: 2.6, old: true, h0: 3.6, h1: 2.4 }));
        add('Pagoda', 'pagoda_stone_old', 'Pagoda Batu Teritis Rapat Tua', OLD, a => stonePagoda(a, { old: true, tiers: 11 }));
        // Menara
        add('Menara', 'bell_tower_old', 'Menara Lonceng Tua', OLD, a => tower(a, { old: true, kind: 'bell', plaque: '钟楼' }));
        add('Menara', 'drum_tower_old', 'Menara Genderang Tua', OLD, a => tower(a, { old: true, kind: 'drum', plaque: '鼓楼' }));
        // Paviliun
        add('Paviliun', 'pavilion6_old', 'Paviliun Segi Enam Tua', OLD, a => pavilion(a, { n: 6, R: 2.4, old: true }));
        add('Paviliun', 'pavilion8_clean', 'Paviliun Segi Delapan Bersih', CLEAN, a => pavilion(a, { n: 8, R: 2.8, old: false }));
        add('Paviliun', 'pavilion4_old', 'Paviliun Segi Empat Tua', OLD, a => pavilion(a, { n: 4, R: 2.2, old: true, pitch: 0.8, lift: 0.7 }));
        // Rumah
        add('Rumah', 'house_old', 'Rumah Rakyat Bata Tua', OLD, a => house(a, { old: true }));
        add('Rumah', 'house_clean', 'Rumah Rakyat Bersih', CLEAN, a => house(a, { old: false }));
        add('Rumah', 'house_long_old', 'Rumah Panjang Lima Ruang Tua', OLD, a => house(a, { old: true, w: 15, d: 6.4, bays: [3, 3, 3, 3, 3] }));
        add('Rumah', 'siheyuan_old', 'Siheyuan Rumah Halaman Tua', OLD, a => siheyuan(a, { old: true }));
        // Tembok kota
        add('Tembok Kota', 'city_wall_old', 'Tembok Kota Bergerigi Tua 20m', OLD, a => cityWall(a, { old: true }));
        add('Tembok Kota', 'city_gate_old', 'Gerbang Kota Bermenara Tua', OLD, a => cityGate(a, { old: true }));
        // Jembatan
        add('Jembatan', 'bridge_old', 'Jembatan Batu Melengkung Tua', OLD, a => bridge(a, { old: true }));
        add('Jembatan', 'bridge_clean', 'Jembatan Batu Melengkung Bersih', CLEAN, a => bridge(a, { old: false, span: 8, rise: 2.8 }));
        // Ornamen
        add('Ornamen', 'ding_old', 'Tungku Dupa Ding Perunggu Tua', OLD, a => ding(a, { old: true }));
        add('Ornamen', 'censer_tower', 'Tungku Dupa Bertingkat Perunggu', CLEAN, a => censerTower(a, { old: false }));
        add('Ornamen', 'stone_lantern_old', 'Lentera Batu Tua', OLD, a => stoneLantern(a, { old: true }));
        add('Ornamen', 'lantern_single', 'Lampion Kertas Merah Gantung', CLEAN, a => lanternGeo(a, 'lantern:0.1:福', 0, 1.2, 0, 1.2), { flat: false });
        add('Ornamen', 'lantern_post_old', 'Tiang Lampion Ganda Tua', OLD, a => {
            a.add('woodDark', cyl(0.09, 0.11, 3.6, 8), null, { grime: 0 });
            a.add('stoneOld', lathe([[0, 0], [0.35, 0], [0.32, 0.25], [0.15, 0.32], [0, 0.32]], 8), null, { grime: 0 });
            a.add('woodDark', boxB(1.6, 0.1, 0.1), M(0, 3.3, 0));
            lanternGeo(a, 'lantern:1:平', -0.7, 3.3, 0, 1);
            lanternGeo(a, 'lantern:1:安', 0.7, 3.3, 0, 1);
        });
        add('Ornamen', 'lantern_string_old', 'Untaian Lampion 8m Tua', OLD, a => {
            [-4, 4].forEach(x => { a.add('woodDark', cyl(0.1, 0.12, 4.6, 8), M(x, 0, 0), { grime: 0 }); a.add('stoneOld', boxB(0.5, 0.3, 0.5), M(x, 0, 0), { grime: 0 }); });
            const pts = [];
            for (let i = 0; i <= 20; i++) { const x = -4 + 8 * i / 20; pts.push(new V3(x, 4.5 - 0.8 * (1 - Math.pow(x / 4, 2)), 0)); }
            a.add('woodDark', sweep(pts, 0.025, 0.025, 0.6));
            const words = ['福', '寿', '安', '康', '喜'];
            for (let k = 0; k < 5; k++) { const x = -2.8 + k * 1.4; lanternGeo(a, 'lantern:1:' + words[k], x, 4.5 - 0.8 * (1 - Math.pow(x / 4, 2)), 0, 0.8); }
        });
        add('Ornamen', 'lion_l_old', 'Singa Batu Jantan Tua', OLD, a => stoneLion(a, { old: true, side: 1 }));
        add('Ornamen', 'lion_r_old', 'Singa Batu Betina Tua', OLD, a => stoneLion(a, { old: true, side: -1, female: true }));
        add('Ornamen', 'stele_turtle_old', 'Prasasti Kura-kura Tua', OLD, a => stele(a, { old: true, turtle: true }));
        add('Ornamen', 'stele_old', 'Prasasti Batu Tua', OLD, a => stele(a, { old: true }));
        add('Ornamen', 'balustrade_old', 'Pagar Batu Berukir Tua 6m', OLD, a => balustradeAsset(a, { old: true }));
        add('Ornamen', 'stairs_old', 'Tangga Batu Berpagar Tua', OLD, a => stairsAsset(a, { old: true }));
        add('Ornamen', 'paving_old', 'Lantai Halaman Batu Tua 10m', OLD, a => a.add('paveOld', boxB(10, 0.12, 10, 2.4), null, { grime: 0 }));
        // Tanaman
        add('Tanaman', 'pine_a', 'Pinus Tua A', OLD, a => G.pine(a, 11, 9));
        add('Tanaman', 'pine_b', 'Pinus Tua B Meliuk', OLD, a => G.pine(a, 29, 7));
        add('Tanaman', 'bamboo_a', 'Rumpun Bambu A', OLD, a => G.bamboo(a, 5, 16, 8));
        add('Tanaman', 'bamboo_b', 'Rumpun Bambu B Rapat', OLD, a => G.bamboo(a, 17, 26, 9));
        add('Tanaman', 'pine_c', 'Pinus Muda C', OLD, a => G.pine(a, 47, 6));
        add('Tanaman', 'bamboo_c', 'Rumpun Bambu C Kecil', OLD, a => G.bamboo(a, 31, 8, 6));
        // Rumah tambahan
        add('Rumah', 'mansion_gate_old', 'Gerbang Rumah Bangsawan Tua', OLD, a => mansionGate(a, { old: true }));
        add('Rumah', 'inn_old', 'Penginapan Atap Ganda Tua', OLD, a => {
            hall(a, { bays: [3.0, 3.4, 3.0], dbays: [3.0, 3.0], colH: 3.6, colR: 0.2, ph: 0.5, margin: 1.2, roof: 'xieshan', double: true, inset: 1.6, upperH: 2.4, old: true, doors: [0, 1, 2], plaque: '客栈', dsc: 0.7, tiers: 2 });
            a.push(M(7.2, 0, 3.2)); wineFlag(a, { text: '酒' }); a.pop();
        });
        add('Tembok Kota', 'city_wall10_old', 'Tembok Kota Bergerigi Tua 10m', OLD, a => cityWall(a, { old: true, L: 10 }));
        // Properti kampung & pasar
        add('Properti', 'well_old', 'Sumur Batu Berkerekan Tua', OLD, a => well(a, { old: true }));
        add('Properti', 'jars_old', 'Kelompok Gentong Keramik Tua', OLD, a => jars(a));
        add('Properti', 'barrels_old', 'Tumpukan Tong dan Peti Kayu', OLD, a => barrelsCrates(a));
        add('Properti', 'weapon_rack_old', 'Rak Senjata Tombak dan Golok', OLD, a => weaponRack(a, {}));
        add('Properti', 'market_stall_old', 'Lapak Pasar Beratap Kain', OLD, a => marketStall(a, {}));
        add('Properti', 'cart_old', 'Gerobak Kayu Bermuatan Karung', OLD, a => cart(a, {}));
        add('Properti', 'wine_flag_old', 'Tiang Bendera Kedai Arak', OLD, a => wineFlag(a, { text: '酒' }));
        add('Properti', 'tea_flag_old', 'Tiang Bendera Kedai Teh', OLD, a => wineFlag(a, { text: '茶馆' }));
        add('Properti', 'gong_old', 'Gong Perunggu Berangka Kayu', OLD, a => gongStand(a, {}));
        add('Properti', 'bell_frame_old', 'Lonceng Perunggu Berangka Kayu', OLD, a => bellFrame(a, {}));
        add('Properti', 'dock_old', 'Dermaga Kayu Tua 9m', OLD, a => dock(a, {}));
        add('Properti', 'tomb_old', 'Makam Bata Bundar Tua', OLD, a => tomb(a, {}));
        // Taman
        add('Taman', 'moon_gate_old', 'Tembok Gerbang Bulan Tua 8m', OLD, a => moonGateWall(a, { old: true }));
        add('Taman', 'zigzag_bridge_old', 'Jembatan Batu Zigzag Tua', OLD, a => zigzagBridge(a, {}));
        add('Taman', 'stone_table_old', 'Meja dan Bangku Batu Tua', OLD, a => stoneTableSet(a, { old: true }));
        add('Taman', 'taihu_a', 'Batu Taihu Tinggi', OLD, a => taihuRock(a, { seed: 3, n: 4, s: 1.0 }));
        add('Taman', 'taihu_b', 'Batu Taihu Rendah Lebar', OLD, a => taihuRock(a, { seed: 9, n: 2, s: 1.4, mat: 'stoneWarm' }));
        add('Taman', 'bamboo_fence_old', 'Pagar Bambu 6m', OLD, a => bambooFence(a, {}));
        return L;
    };
})();
