/* Jaringan jalan raya aspal (PandoraRoads)
 * Tekstur prosedural diadaptasi dari referensi "Jalan Raya ala GTA V — Three.js":
 * aspal bercak, butiran agregat (detail + grit), jejak ban, marka aus, rumble strip, bahu kerikil, beton.
 *
 * Cara pakai di editor (kuas Jalan → "Jalan Raya"): tekan klik kiri di titik awal, seret, lepas.
 * Ujung ruas menempel ke simpul / ruas lain, ruas yang bersilangan otomatis dipotong jadi persimpangan.
 * Klik kanan menghapus ruas di bawah kursor. Shift = kunci sudut per 15°.
 *
 * Data map: { v:2, nodes:[[x,z],...], segs:[[a,b,type,lane,[x,z,x,z...]?],...] }
 *   a,b = indeks node; array ke-5 (opsional) = titik tengah lintasan untuk ruas yang berbelok
 * Kuas "Trotoar" memakai mesin yang sama dengan tipe 'trotoar': jalur pejalan kaki setinggi kerb (17 cm,
 * gaya Costa Vista) dengan paving lempeng beton. Trotoar hanya menempel/bersilangan dengan trotoar lain,
 * tidak memotong jalan raya (dan sebaliknya).
 * File ini juga dipakai runtime game (tanpa UI editor).
 */
(function () {
    'use strict';

    const TAU = Math.PI * 2;
    const STEP = 1.0;          // jarak baris vertex sepanjang jalan (m) supaya mengikuti lekuk tanah
    const COL = 1.6;           // jarak kolom melintang (m)
    const MIN_LEN = 2.5;       // ruas lebih pendek dari ini dibatalkan

    /* ---------- tipe jalan ---------- */
    const TYPES = {
        jalan2: { label: 'Jalan Kota 2 Lajur', lane: 3.2, lanes: 2 },
        jalan4: { label: 'Jalan Raya 4 Lajur', lane: 3.6, lanes: 4 },
        tol6: { label: 'Tol 6 Lajur + Pembatas', lane: 3.5, lanes: 6 },
        trotoar: { label: 'Trotoar', lane: 4.5, lanes: 0 }   // lane = lebar total trotoar
    };
    const WALK_TOP = 0.20;     // permukaan trotoar (aspal di 0.03 + kerb 17 cm)
    const WALK_CURB = 0.12;    // lebar batu kerb di tepi trotoar
    const familyOf = type => type === 'trotoar' ? 'walk' : 'road';
    const MED = 1.1;           // setengah lebar median tol
    const SIDEWALK = 2.2;      // lebar trotoar jalan kota
    const SHOULDER = 3.2;      // lebar bahu kerikil

    function halfOf(type, lane) {
        if (type === 'trotoar') return lane / 2;
        if (type === 'tol6') return MED + 3 * lane;
        if (type === 'jalan4') return 2 * lane;
        return lane;
    }
    // Setengah lebar jejak total (aspal + trotoar/bahu), untuk membersihkan rumput
    function outerOf(type, lane) {
        const h = halfOf(type, lane);
        if (type === 'trotoar') return h + 0.1;
        if (type === 'jalan2') return h + SIDEWALK;
        if (type === 'jalan4') return h + 1 + SHOULDER * 0.6;
        return h + SHOULDER * 0.6;
    }
    function lanesOf(type, lane) {
        if (type === 'tol6') return [-1, 1].flatMap(sg => [0, 1, 2].map(k => sg * (MED + lane * (k + 0.5))));
        if (type === 'jalan4') return [-1.5, -0.5, 0.5, 1.5].map(k => k * lane);
        return [-0.5, 0.5].map(k => k * lane);
    }
    function markingsOf(type, lane) {
        const h = halfOf(type, lane);
        if (type === 'tol6') {
            return [['ysingle', -0.95], ['ysingle', 0.95],
                ['wdash', -MED - lane], ['wdash', MED + lane], ['wdash', -MED - 2 * lane], ['wdash', MED + 2 * lane],
                ['wsolid', h - 0.3], ['wsolid', -(h - 0.3)]];
        }
        if (type === 'jalan4') {
            return [['ydouble', 0], ['wdash', -lane], ['wdash', lane], ['wsolid', h - 0.4], ['wsolid', -(h - 0.4)]];
        }
        return [['ydouble', 0], ['wsolid', h - 0.3], ['wsolid', -(h - 0.3)]];
    }

    /* ---------- util noise (dari referensi) ---------- */
    function rng(seed) { let s = seed >>> 0; return function () { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
    function hash(x, y) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
    function vnoise(x, y) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); return hash(xi, yi) * (1 - u) * (1 - v) + hash(xi + 1, yi) * u * (1 - v) + hash(xi, yi + 1) * (1 - u) * v + hash(xi + 1, yi + 1) * u * v; }
    const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const mkCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    function noiseField(W, H, gx, gy, seed) {
        const q = rng(seed), gv = new Float32Array(gx * gy); for (let i = 0; i < gv.length; i++) gv[i] = q() * 2 - 1;
        const out = new Float32Array(W * H), sx = gx / W, sy = gy / H;
        for (let y = 0; y < H; y++) {
            const fy = y * sy, yi = Math.floor(fy), v = fy - yi, sv = v * v * (3 - 2 * v), y0 = (yi % gy) * gx, y1 = ((yi + 1) % gy) * gx;
            for (let x = 0; x < W; x++) {
                const fx = x * sx, xi = Math.floor(fx), u = fx - xi, su = u * u * (3 - 2 * u), x0 = xi % gx, x1 = (xi + 1) % gx;
                const a = gv[y0 + x0], b = gv[y0 + x1], c = gv[y1 + x0], d = gv[y1 + x1]; out[y * W + x] = (a + (b - a) * su) * (1 - sv) + (c + (d - c) * su) * sv;
            }
        }
        return out;
    }
    function deCheck(c) {
        const w = c.width, h = c.height, t = mkCanvas(w, h), tg = t.getContext('2d'), g = c.getContext('2d');
        for (const [dx, dy] of [[1, 0], [0, 1]]) { tg.clearRect(0, 0, w, h); tg.drawImage(c, 0, 0); g.save(); g.globalCompositeOperation = 'copy'; g.drawImage(t, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 0.5; g.drawImage(t, dx, dy); g.restore(); }
    }
    function grain(g, w, h, amp, speck) { const im = g.getImageData(0, 0, w, h), d = im.data; for (let i = 0; i < d.length; i += 4) { let v = (Math.random() - 0.5) * amp; const q = Math.random(); if (q < speck) v += 40 + Math.random() * 35; else if (q > 1 - speck * 0.7) v -= 30; d[i] += v; d[i + 1] += v; d[i + 2] += v; } g.putImageData(im, 0, 0); }
    function addNoise(g, S, seedA, seedB, amp, blueK) {
        const f1 = noiseField(S, S, 8, 8, seedA), f2 = noiseField(S, S, 16, 16, seedB), im = g.getImageData(0, 0, S, S), d = im.data;
        for (let i = 0; i < S * S; i++) { const k = (f1[i] * 0.6 + f2[i] * 0.4) * amp, o = i * 4; d[o] += k; d[o + 1] += k; d[o + 2] += k * (blueK || 1); }
        g.putImageData(im, 0, 0);
    }

    let maxAniso = 8;
    function tex(c, srgb, repeatU, repeatV) {
        const t = new THREE.CanvasTexture(c);
        if (srgb) t.encoding = THREE.sRGBEncoding;
        t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = maxAniso;
        t.repeat.set(repeatU, repeatV);
        return t;
    }

    /* ---------- tekstur ---------- */
    // Aspal dasar tileable (1 tile = 8 m)
    function makeAsphalt() {
        const S = 512, c = mkCanvas(S, S), g = c.getContext('2d');
        g.fillStyle = '#3a3b40'; g.fillRect(0, 0, S, S);
        const f1 = noiseField(S, S, 4, 4, 31), f2 = noiseField(S, S, 12, 12, 32), f3 = noiseField(S, S, 32, 32, 33);
        const im = g.getImageData(0, 0, S, S), d = im.data;
        for (let i = 0; i < S * S; i++) { const k = (f1[i] * 0.6 + f2[i] * 0.35 + f3[i] * 0.25) * 7, o = i * 4; d[o] += k; d[o + 1] += k; d[o + 2] += k * 1.05; }
        g.putImageData(im, 0, 0);
        grain(g, S, S, 3, 0.002);
        deCheck(c);
        return tex(c, true, 1 / 8, 1 / 8);
    }

    function makeAsphaltDetail() {
        const S = 512, c = mkCanvas(S, S), g = c.getContext('2d'), r = rng(77);
        g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
        const wrap2 = (x, y, m, fn) => { for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { const xx = x + dx, yy = y + dy; if (xx < -m || xx > S + m || yy < -m || yy > S + m) continue; fn(xx, yy); } };
        const G = 7, grid = []; for (let i = 0; i < G * G; i++) grid.push(r());
        const dens = (x, y) => {
            const fx = x / S * G, fy = y / S * G, xi = Math.floor(fx), yi = Math.floor(fy), u = fx - xi, v = fy - yi, sm = t => t * t * (3 - 2 * t), a = sm(u), b = sm(v);
            const q = (i, j) => grid[((j % G + G) % G) * G + ((i % G + G) % G)]; return q(xi, yi) * (1 - a) * (1 - b) + q(xi + 1, yi) * a * (1 - b) + q(xi, yi + 1) * (1 - a) * b + q(xi + 1, yi + 1) * a * b;
        };
        const accept = (x, y, k) => r() < Math.pow(dens(x, y), k);
        const dot = (x, y, rx, ry, v, a) => wrap2(x, y, rx + ry + 4, (xx, yy) => { g.save(); g.translate(xx, yy); g.scale(1, ry / rx); const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx); gr.addColorStop(0, 'rgba(' + v + ',' + v + ',' + v + ',' + a + ')'); gr.addColorStop(0.7, 'rgba(' + v + ',' + v + ',' + v + ',' + a * 0.8 + ')'); gr.addColorStop(1, 'rgba(' + v + ',' + v + ',' + v + ',0)'); g.fillStyle = gr; g.fillRect(-rx, -rx, rx * 2, rx * 2); g.restore(); });
        const chip = (x, y, rad, v, a) => {
            const n = 5 + (r() * 3 | 0), ang0 = r() * TAU, el = 0.7 + r() * 0.6, pts = []; for (let k = 0; k < n; k++) { const an = ang0 + k / n * TAU, rr = rad * (0.65 + r() * 0.5); pts.push([Math.cos(an) * rr, Math.sin(an) * rr * el]); }
            wrap2(x, y, rad * 2, (xx, yy) => { for (const [o, vv, aa] of [[1.1, 25, 0.45], [0, v, a]]) { g.fillStyle = 'rgba(' + vv + ',' + vv + ',' + vv + ',' + aa + ')'; g.beginPath(); pts.forEach((q, i) => i ? g.lineTo(xx + q[0] + o, yy + q[1] + o) : g.moveTo(xx + q[0] + o, yy + q[1] + o)); g.closePath(); g.fill(); } });
        };
        addNoise(g, S, 61, 62, 8);
        for (let n = 0; n < 9000; n++) { const x = r() * S, y = r() * S; if (!accept(x, y, 1.4)) continue; const v = (128 + (r() - 0.5) * 70) | 0; dot(x, y, 0.9 + r() * 1.2, 1 + r() * 1.5, v, 0.3 + r() * 0.3); }
        for (let n = 0; n < 3400; n++) { const x = r() * S, y = r() * S; if (!accept(x, y, 1.5)) continue; chip(x, y, 1.6 + r() * 2.2, (128 + (r() - 0.5) * 170) | 0, 0.85); }
        for (let n = 0; n < 110; n++) { const x = r() * S, y = r() * S; chip(x, y, 3 + r() * 3.2, (128 + (r() - 0.5) * 120) | 0, 0.85); }
        for (let i = 0; i < 60; i++) { const x = r() * S, y = r() * S; chip(x, y, 1.6 + r() * 1.8, 225 + r() * 30 | 0, 0.9); }
        for (let i = 0; i < 80; i++) dot(r() * S, r() * S, 1.2 + r() * 1.6, 1.4 + r() * 2.2, 10 + r() * 30 | 0, 0.7);
        grain(g, S, S, 5, 0);
        return tex(c, false, 1, 1);
    }

    function makeGrit() {
        const S = 512, r = rng(4242), c = mkCanvas(S, S), g = c.getContext('2d'), im = g.createImageData(S, S), d = im.data;
        const n1 = new Float32Array(S * S), n2 = new Float32Array(S * S);
        for (let i = 0; i < S * S; i++) n1[i] = r();
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let t = 0; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) t += n1[((y + j) % S) * S + (x + i) % S]; n2[y * S + x] = t / 4; }
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
            const i = y * S + x; let v = (n1[i] - 0.5) * 0.9 + (n2[i] - 0.5) * 1.1; const q = r();
            if (q < 0.05) v += 0.25 + r() * 0.45; else if (q < 0.085) v -= 0.25 + r() * 0.35;
            v = Math.max(-0.95, Math.min(0.95, v));
            const o = i * 4, b = 128 + v * 127; d[o] = Math.min(255, b * 1.04); d[o + 1] = b; d[o + 2] = b * 0.93; d[o + 3] = 255;
        }
        g.putImageData(im, 0, 0);
        const t = tex(c, false, 1, 1); t.magFilter = THREE.NearestFilter; return t;
    }

    // Jejak ban & tetesan oli per lajur (u = 0..1 melintang aspal, 1 tile = H/ppx meter)
    function makeTracks(roadW, lanes, seedBase, dense) {
        const W = 512, H = 2048, half = roadW / 2, ppx = W / roadW, r = rng(seedBase);
        const c = mkCanvas(W, H), g = c.getContext('2d');
        const pn = seed => { const q = rng(seed), cs = []; for (const f of [1, 2, 3, 5, 8, 13, 21, 34]) cs.push({ f, a: 1 / Math.pow(f, 0.55), ph: q() * TAU }); const tot = cs.reduce((t, k) => t + k.a, 0); return y => cs.reduce((t, k) => t + k.a * Math.sin(TAU * k.f * y / H + k.ph), 0) / tot * 1.7; };
        const im = g.createImageData(W, H), d = im.data, A = new Float32Array(W * H);
        const hv = (x, y) => { const t = y / H; return vnoise(x * 0.8, y * 0.012) * (1 - t) + vnoise(x * 0.8, (y - H) * 0.012) * t; };
        let seed = seedBase + 100;
        const lw = lanes.map(() => 0.35 + 0.65 * r());
        let li = 0;
        for (const lc of lanes) {
            const LW = dense ? lw[li++] : 1;
            for (const o of [-0.85, 0.85]) {
                const passes = dense ? 2 + (r() < 0.5 ? 1 : 0) : 1;
                for (let pz = 0; pz < passes; pz++) {
                    seed++; const drift = pn(seed), inten = pn(seed + 50), wid = pn(seed + 90), x0 = (lc + o + half) * ppx + (dense ? (r() - 0.5) * 0.34 * ppx : 0);
                    const dAmp = (0.18 + 0.1 * r()) * ppx, dAmp2 = 0.07 * ppx, drift2 = pn(seed + 7), bias = dense ? (r() - 0.5) * 0.9 : 0;
                    const pw = dense ? 0.65 + 0.5 * r() : 1, pI = dense ? 0.5 + 0.5 * r() : 1;
                    for (let y = 0; y < H; y++) {
                        const cx = x0 + drift(y) * dAmp + drift2(y) * dAmp2;
                        const I = dense ? smooth(0.15, 0.95, inten(y) + bias) * LW * pI : smooth(0.2, 0.95, inten(y)) * 0.75;
                        if (I <= 0) continue;
                        const w = (0.2 + 0.07 * wid(y)) * ppx * pw;
                        const xa = Math.max(0, Math.floor(cx - 3 * w)), xb = Math.min(W - 1, Math.ceil(cx + 3 * w));
                        for (let x = xa; x <= xb; x++) { const u = (x - cx) / w, prof = Math.exp(-u * u * 1.1), st = 0.5 + 0.5 * hv(x, y), a = I * prof * st * 0.3, i = y * W + x; A[i] = 1 - (1 - A[i]) * (1 - a); }
                    }
                }
            }
        }
        for (const lc of lanes) {
            seed++; const dr = pn(seed), it = pn(seed + 31), xc = (lc + half) * ppx;
            for (let y = 0; y < H; y++) {
                const cx = xc + dr(y) * 0.2 * ppx, I = smooth(0.55, 1.1, it(y)) * 0.35; if (I <= 0) continue;
                for (let x = Math.floor(cx - 6); x <= Math.ceil(cx + 6); x++) { if (x < 0 || x >= W) continue; const u = (x - cx) / 2.6, a = I * Math.exp(-u * u) * 0.28 * (0.6 + 0.4 * hv(x + 400, y)), i = y * W + x; A[i] = 1 - (1 - A[i]) * (1 - a); }
            }
        }
        for (let k = 0; k < 7; k++) {
            const big = Math.pow(r(), 2.2), rx = (0.08 + big * 0.55) * ppx, ry = rx * (1 + r() * 2.2), rot = (r() - 0.5) * 0.5;
            const lc = lanes[r() * lanes.length | 0], o = r() < 0.5 ? -0.85 : 0.85, cx0 = r() < 0.6 ? (lc + o + half) * ppx + (r() - 0.5) * 0.5 * ppx : r() * W, cy0 = r() * H, amp = 0.18 + r() * 0.3, sd = r() * 500;
            const R = Math.ceil(Math.max(rx, ry) * 1.5), co = Math.cos(rot), si = Math.sin(rot);
            for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
                const px = Math.round(cx0 + dx), py = ((Math.round(cy0 + dy) % H) + H) % H; if (px < 0 || px >= W) continue;
                const u = (dx * co + dy * si) / rx, v = (-dx * si + dy * co) / ry, ang = Math.atan2(v, u), rr = Math.hypot(u, v);
                const edge = 1 + 0.45 * (vnoise(Math.cos(ang) * 1.7 + sd, Math.sin(ang) * 1.7 + sd) - 0.5) * 2 + 0.25 * (vnoise(px * 0.35 + sd, py * 0.35) - 0.5) * 2;
                const f = rr / edge; if (f >= 1) continue;
                const a = amp * Math.pow(1 - f, 1.3) * (0.55 + 0.45 * vnoise(px * 0.18 + sd, py * 0.18 + 9)), i = py * W + px; A[i] = 1 - (1 - A[i]) * (1 - a);
            }
        }
        for (let i = 0; i < W * H; i++) { d[i * 4] = 10; d[i * 4 + 1] = 9; d[i * 4 + 2] = 8; d[i * 4 + 3] = Math.min(255, A[i] * 255); }
        g.putImageData(im, 0, 0);
        deCheck(c);
        const tile = H / ppx;
        const t = tex(c, true, 1 / roadW, 1 / tile); t.wrapS = THREE.ClampToEdgeWrapping;
        return t;
    }

    function makeRumble() {
        const S = 256, c = mkCanvas(S, S), g = c.getContext('2d');
        g.fillStyle = '#55565a'; g.fillRect(0, 0, S, S);
        addNoise(g, S, 73, 74, 24, 0.9);
        for (let k = 0; k < 4; k++) {
            const y = k * 64;
            const gr = g.createLinearGradient(0, y + 6, 0, y + 44); gr.addColorStop(0, 'rgba(6,6,8,0)'); gr.addColorStop(0.25, 'rgba(6,6,8,.3)'); gr.addColorStop(0.8, 'rgba(6,6,8,.26)'); gr.addColorStop(1, 'rgba(6,6,8,0)');
            g.fillStyle = gr; g.fillRect(12, y + 6, S - 24, 38);
            g.fillStyle = 'rgba(150,150,156,.28)'; g.fillRect(12, y + 46, S - 24, 4);
        }
        grain(g, S, S, 16, 0.01);
        deCheck(c); deCheck(c);
        return tex(c, true, 1, 1);
    }

    // Bahu kerikil: opak di tepi aspal (u=0), memudar ke luar (u=1)
    function makeShoulder() {
        const S = 512, c = mkCanvas(S, S), g = c.getContext('2d'), r = rng(23);
        g.fillStyle = '#8c7e64'; g.fillRect(0, 0, S, S);
        addNoise(g, S, 71, 72, 34, 0.9);
        for (let i = 0; i < 2600; i++) { const x = r() * S, y = r() * S, rad = 0.8 + r() * 2.4, v = 70 + r() * 120 | 0; g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(x + 1, y + 1, rad, 0, TAU); g.fill(); g.fillStyle = 'rgb(' + v + ',' + (v - 6) + ',' + (v - 20) + ')'; g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill(); }
        grain(g, S, S, 30, 0.01);
        deCheck(c);
        const im = g.getImageData(0, 0, S, S), d = im.data;
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = (y * S + x) * 4, lum = (d[i] + d[i + 1] + d[i + 2]) / 765, u = x / S; d[i + 3] = 255 * (1 - smooth(0.5, 1, u + (lum - 0.5) * 0.8 + (Math.random() - 0.5) * 0.14)); }
        g.putImageData(im, 0, 0);
        const t = tex(c, true, 1 / SHOULDER, 1 / SHOULDER); t.wrapS = THREE.ClampToEdgeWrapping;
        return t;
    }

    function makeConcrete() {
        const S = 256, c = mkCanvas(S, S), g = c.getContext('2d'), r = rng(5);
        g.fillStyle = '#a9a7a0'; g.fillRect(0, 0, S, S);
        addNoise(g, S, 75, 76, 22, 0.9);
        for (let i = 0; i < 1400; i++) { g.fillStyle = 'rgba(' + (r() < 0.5 ? '40,38,34' : '255,255,250') + ',' + (0.1 + r() * 0.25) + ')'; g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2); }
        grain(g, S, S, 14, 0);
        deCheck(c);
        return tex(c, true, 1 / 1.5, 1 / 3);
    }

    // Paving trotoar: lempeng beton 1 m dengan nat gelap (1 tile = 2 m)
    function makePaver() {
        const S = 256, c = mkCanvas(S, S), g = c.getContext('2d'), r = rng(19);
        g.fillStyle = '#a19d95'; g.fillRect(0, 0, S, S);
        for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { const v = (r() - 0.5) * 18; g.fillStyle = v > 0 ? 'rgba(255,255,250,' + v / 90 + ')' : 'rgba(30,28,24,' + (-v) / 90 + ')'; g.fillRect(x * 128, y * 128, 128, 128); }
        addNoise(g, S, 77, 78, 16, 0.92);
        for (let i = 0; i < 900; i++) { g.fillStyle = 'rgba(' + (r() < 0.5 ? '50,46,40' : '245,242,235') + ',' + (0.08 + r() * 0.2) + ')'; g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2); }
        g.fillStyle = 'rgba(38,36,32,.55)';
        for (const k of [0, 128]) { g.fillRect(k, 0, 3, S); g.fillRect(0, k, S, 3); }
        grain(g, S, S, 10, 0);
        deCheck(c);
        return tex(c, true, 1 / 2, 1 / 2);
    }

    // Paving trotoar gaya Costa Vista: beton abu hangat, nat tiap 1.5 m, bintik, noda, bekas permen karet (1 tile = 6 m)
    function makeWalkPaver() {
        const S = 256, c = mkCanvas(S, S), g = c.getContext('2d'), r = rng(91);
        const pick = a => a[Math.floor(r() * a.length)];
        g.fillStyle = '#b9b2a5'; g.fillRect(0, 0, S, S);
        grain(g, S, S, 22, 0);
        for (let i = 0; i < 1500; i++) { g.fillStyle = pick(['#8d877c', '#cfc9bc', '#a79f92']); const sz = 0.5 + r() * 1.5; g.fillRect(r() * S, r() * S, sz, sz); }
        g.strokeStyle = '#7d776d'; g.lineWidth = 2;
        for (let i = 0; i <= S; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(S, i); g.stroke(); }
        for (let i = 0; i < 10; i++) { g.fillStyle = 'rgba(40,35,30,.12)'; g.beginPath(); g.arc(r() * S, r() * S, 3 + r() * 9, 0, TAU); g.fill(); }
        for (let i = 0; i < 30; i++) { g.fillStyle = '#2d2a27'; g.fillRect(r() * S, r() * S, 3, 2); }
        return tex(c, true, 1 / 6, 1 / 6);
    }

    /* Marka beresolusi tinggi (256 px/m), aus: butir aspal menembus cat */
    const MARK_W = { ydouble: 0.5, ysingle: 0.3, wdash: 0.3, wsolid: 0.3, wbar: 0.5 };
    function makeMarking(kind) {
        const ppm = 256, Hp = 3072, wm = MARK_W[kind], Wp = Math.round(wm * ppm);
        const c = mkCanvas(Wp, Hp), g = c.getContext('2d'), r = rng(kind.length * 131 + kind.charCodeAt(0) * 7 + kind.charCodeAt(1));
        const yel = kind[0] === 'y', col = yel ? '#dcae1e' : '#e6e6de';
        const per = sd => { const q = rng(sd), cs = []; for (const f of [3, 7, 17, 41, 97]) cs.push({ f, a: 1 / Math.pow(f, 0.45), ph: q() * TAU }); return y => cs.reduce((t, k) => t + k.a * Math.sin(TAU * k.f * y / Hp + k.ph), 0) / 2.2; };
        const lw = (kind === 'wbar' ? 0.44 : (yel ? 0.13 : 0.15)) * ppm;
        const cxs = kind === 'ydouble' ? [Wp / 2 - 0.13 * ppm, Wp / 2 + 0.13 * ppm] : [Wp / 2];
        const spans = kind === 'wdash' ? [[2.4 * ppm, 5.4 * ppm]] : [[-12, Hp + 12]];
        g.fillStyle = col;
        cxs.forEach((cx, li) => {
            const jl = per(11 + li), jr = per(23 + li), wv = per(37 + li);
            for (const [y0, y1] of spans) {
                const ys = []; for (let y = y0; y <= y1; y += 6) ys.push(Math.min(y, y1)); if (ys[ys.length - 1] < y1) ys.push(y1);
                const dash = kind === 'wdash', ea = dash ? (r() - 0.5) * 5 : 0, eb = dash ? (r() - 0.5) * 5 : 0;
                g.beginPath();
                ys.forEach((y, i) => { const x = cx - lw / 2 + jl(y) * 0.9 - wv(y) * 0.5, yy = y + (i === 0 ? ea : 0); i ? g.lineTo(x, yy) : g.moveTo(x, yy); });
                for (let i = ys.length - 1; i >= 0; i--) { const y = ys[i], x = cx + lw / 2 + jr(y) * 0.9 + wv(y) * 0.5; g.lineTo(x, y + (i === ys.length - 1 ? eb : 0)); }
                g.closePath(); g.fill();
            }
        });
        g.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < Wp * Hp / 420; i++) { const x = r() * Wp, y = r() * Hp, rx = 0.6 + r() * 1.6; g.fillStyle = 'rgba(0,0,0,' + (0.35 + r() * 0.6) + ')'; g.beginPath(); g.ellipse(x, y, rx, rx * (1 + r() * 1.5), 0, 0, TAU); g.fill(); }
        for (let i = 0; i < 46; i++) { const x = r() * Wp, y = r() * Hp, rad = 5 + r() * 20; const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, 'rgba(0,0,0,' + (0.15 + r() * 0.25) + ')'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.save(); g.translate(0, y); g.scale(1, 1.8); g.translate(0, -y); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); g.restore(); }
        g.globalCompositeOperation = 'source-over';
        const im = g.getImageData(0, 0, Wp, Hp), d = im.data; for (let i = 3; i < d.length; i += 4) { if (d[i]) d[i] *= 0.86 + Math.random() * 0.14; } g.putImageData(im, 0, 0);
        const t = tex(c, true, 1 / wm, ppm / Hp); t.wrapS = THREE.ClampToEdgeWrapping;
        return t;
    }

    /* ---------- material (dibuat sekali, lazy) ---------- */
    let TEX = null;
    const MAT = {};
    const trackMats = {};

    function ensureTextures() {
        if (TEX) return;
        if (typeof renderer !== 'undefined' && renderer.capabilities) maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        TEX = {
            asphalt: makeAsphalt(), detail: makeAsphaltDetail(), grit: makeGrit(),
            rumble: makeRumble(), shoulder: makeShoulder(), concrete: makeConcrete(), paver: makePaver(), walk: makeWalkPaver(), mark: {}
        };
        for (const k of Object.keys(MARK_W)) TEX.mark[k] = makeMarking(k);

        // Butiran agregat di ruang dunia, sehingga persimpangan & ruas menyambung tanpa jahitan
        const patchDetail = (mat, strength) => {
            mat.onBeforeCompile = sh => {
                sh.uniforms.detailMap = { value: TEX.detail };
                sh.uniforms.gritMap = { value: TEX.grit };
                sh.vertexShader = sh.vertexShader
                    .replace('#include <common>', '#include <common>\nvarying vec2 vRoadW;')
                    .replace('#include <begin_vertex>', '#include <begin_vertex>\n vRoadW = (modelMatrix * vec4(transformed, 1.0)).xz;');
                sh.fragmentShader = sh.fragmentShader
                    .replace('#include <common>', '#include <common>\nuniform sampler2D detailMap;\nuniform sampler2D gritMap;\nvarying vec2 vRoadW;')
                    .replace('#include <map_fragment>', '#include <map_fragment>\n vec2 mp = vRoadW;\n float d1 = texture2D(detailMap, mp / 2.6).r;\n float d2 = texture2D(detailMap, mat2(.8,.6,-.6,.8) * mp / 1.55 + vec2(.37,.11)).r;\n float d3 = texture2D(detailMap, mat2(.6,-.8,.8,.6) * mp / .72 + vec2(.71,.23)).r;\n float hh = (d1-.5) + (d2-.5)*.55 + (d3-.5)*.2;\n diffuseColor.rgb *= clamp(1.0 + hh*' + (1.2 * strength).toFixed(2) + ', .3, 2.1);\n vec3 gA = texture2D(gritMap, mp / .95).rgb;\n vec3 gB = texture2D(gritMap, mat2(.8,.6,-.6,.8) * mp / 1.43 + vec2(.29,.53)).rgb;\n diffuseColor.rgb *= clamp(vec3(1.0) + ((gA+gB) - vec3(1.0)) * ' + (1.05 * strength).toFixed(2) + ', vec3(.35), vec3(2.0));');
            };
            mat.customProgramCacheKey = () => 'pandoraRoadDetail' + strength;
            return mat;
        };
        const flat = (o) => Object.assign({ side: THREE.DoubleSide, polygonOffset: true }, o);

        MAT.asphalt = patchDetail(new THREE.MeshStandardMaterial(flat({ map: TEX.asphalt, roughness: 0.93, metalness: 0, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })), 1);
        MAT.rumble = new THREE.MeshStandardMaterial(flat({ map: TEX.rumble, roughness: 0.95, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
        MAT.shoulder = new THREE.MeshStandardMaterial(flat({ map: TEX.shoulder, roughness: 1, transparent: true, depthWrite: false, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
        MAT.concrete = new THREE.MeshStandardMaterial({ map: TEX.concrete, roughness: 0.95, side: THREE.DoubleSide });
        MAT.paver = new THREE.MeshStandardMaterial(flat({ map: TEX.paver, roughness: 0.9, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
        MAT.walk = new THREE.MeshStandardMaterial({ map: TEX.walk, roughness: 0.9, side: THREE.DoubleSide });
        MAT.curb = new THREE.MeshStandardMaterial({ map: TEX.concrete, color: 0xd8d2c6, roughness: 0.9, side: THREE.DoubleSide });
        MAT.mark = {};
        for (const k of Object.keys(MARK_W)) {
            MAT.mark[k] = patchDetail(new THREE.MeshStandardMaterial(flat({ map: TEX.mark[k], transparent: true, depthWrite: false, roughness: 0.72, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })), 0.6);
        }
    }

    function trackMat(type, lane) {
        const key = type + '_' + lane.toFixed(2);
        if (trackMats[key]) return trackMats[key];
        const h = halfOf(type, lane);
        const t = makeTracks(h * 2, lanesOf(type, lane), type === 'tol6' ? 3030 : (type === 'jalan4' ? 2024 : 1717), type !== 'jalan4');
        trackMats[key] = new THREE.MeshStandardMaterial({ map: t, roughness: 0.96, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
        return trackMats[key];
    }

    /* ---------- builder geometri ---------- */
    function groundY(x, z) {
        return (typeof getTerrainHeightFast === 'function') ? getTerrainHeightFast(x, z) : 0;
    }

    // Kumpulan geometri per material, digabung jadi satu mesh per material (sedikit draw call)
    function Batches() { this.map = new Map(); }
    Batches.prototype.get = function (mat, order) {
        let b = this.map.get(mat);
        if (!b) { b = { mat, order: order || 0, pos: [], uv: [], idx: [] }; this.map.set(mat, b); }
        return b;
    };

    /* --- lintasan (polyline) --- */
    function cumLen(path) {
        const c = [0];
        for (let i = 1; i < path.length; i++) c.push(c[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
        return c;
    }
    function makeFrames(path) { const cum = cumLen(path); return { path, cum, L: cum[cum.length - 1] }; }
    function pieceAt(F, s) {
        const c = F.cum; let lo = 1, hi = c.length - 1;
        while (lo < hi) { const m = (lo + hi) >> 1; if (c[m] < s) lo = m + 1; else hi = m; }
        return lo;
    }
    function pointAt(F, s) {
        s = Math.max(0, Math.min(F.L, s));
        const i = pieceAt(F, s), p = F.path[i - 1], q = F.path[i], len = (F.cum[i] - F.cum[i - 1]) || 1, t = (s - F.cum[i - 1]) / len;
        return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    }
    // posisi + tangen halus (selisih titik ±0.8 m) agar sambungan polyline tidak berlubang
    function frameAt(F, s) {
        const p = pointAt(F, s), a = pointAt(F, s - 0.8), b = pointAt(F, s + 0.8);
        let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
        return { x: p[0], z: p[1], tx, tz };
    }
    function subPath(F, t0, t1) {
        const out = [pointAt(F, t0)];
        for (let i = 1; i < F.path.length - 1; i++) if (F.cum[i] > t0 + 0.3 && F.cum[i] < t1 - 0.3) out.push(F.path[i].slice());
        out.push(pointAt(F, t1));
        return out;
    }
    function resampleEven(pts, step) {
        const F = makeFrames(pts);
        if (F.L < 1e-3) return [pts[0].slice(), pts[pts.length - 1].slice()];
        const n = Math.max(1, Math.ceil(F.L / step)), out = [];
        for (let i = 0; i <= n; i++) out.push(pointAt(F, F.L * i / n));
        return out;
    }
    // Douglas–Peucker: buang titik yang nyaris segaris
    function simplify(pts, tol) {
        if (pts.length < 3) return pts;
        const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
        const stack = [[0, pts.length - 1]];
        while (stack.length) {
            const [i0, i1] = stack.pop(), a = pts[i0], b = pts[i1];
            const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
            let best = -1, bd = tol;
            for (let i = i0 + 1; i < i1; i++) { const d = Math.abs((pts[i][0] - a[0]) * dz - (pts[i][1] - a[1]) * dx) / L; if (d > bd) { bd = d; best = i; } }
            if (best > 0) { keep[best] = 1; stack.push([i0, best], [best, i1]); }
        }
        return pts.filter((p, i) => keep[i]);
    }
    // Haluskan coretan tangan: rata-rata bergerak, jendela mengikuti lebar jalan (mencegah tikungan terlipat)
    function smoothPath(pts, halfW) {
        let P = resampleEven(pts, 1.0);
        if (P.length < 4) return [P[0], P[P.length - 1]];
        const n = P.length, k = Math.round(Math.max(3, Math.min(10, halfW)));
        for (let it = 0; it < 3; it++) {
            P = P.map((p, i) => {
                const w = Math.min(k, i, n - 1 - i); if (w <= 0) return p;
                let sx = 0, sz = 0; for (let j = i - w; j <= i + w; j++) { sx += P[j][0]; sz += P[j][1]; }
                return [sx / (2 * w + 1), sz / (2 * w + 1)];
            });
        }
        return simplify(resampleEven(P, 2.0), 0.06);
    }

    // Grid draped di sepanjang lintasan F (s = jarak sepanjang lintasan, lat = offset melintang)
    function stripF(b, F, s0, s1, off0, off1, yOff) {
        const len = s1 - s0, wid = Math.abs(off1 - off0);
        if (len <= 0.01 || wid <= 0.001) return;
        const rows = Math.max(1, Math.ceil(len / STEP)), cols = Math.max(1, Math.ceil(wid / COL)), base = b.pos.length / 3;
        const prev = new Array(cols + 1);
        for (let i = 0; i <= rows; i++) {
            const s = s0 + len * i / rows, f = frameAt(F, s), px = -f.tz, pz = f.tx;
            for (let j = 0; j <= cols; j++) {
                const lat = off0 + (off1 - off0) * j / cols;
                let x = f.x + px * lat, z = f.z + pz * lat;
                // sisi dalam tikungan tajam: jangan mundur (mencegah segitiga terlipat)
                const q = prev[j];
                if (q && (x - q[0]) * f.tx + (z - q[1]) * f.tz < 0) { x = q[0]; z = q[1]; }
                prev[j] = [x, z];
                b.pos.push(x, groundY(x, z) + yOff, z);
                b.uv.push(Math.abs(lat - off0), s);
            }
        }
        const C = cols + 1;
        for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
            const a = base + i * C + j, c = a + 1, d = a + C, e = d + 1;
            b.idx.push(a, c, d, c, e, d);
        }
    }
    // Strip lurus dalam bingkai O + D*s + P*lat (untuk garis henti melintang)
    function strip(b, ox, oz, dx, dz, s0, s1, off0, off1, yOff) {
        stripF(b, makeFrames([[ox + dx * s0, oz + dz * s0], [ox + dx * s1, oz + dz * s1]]), 0, s1 - s0, off0, off1, yOff);
    }

    // Ekstrusi profil (lat, tinggi) sepanjang lintasan — kerb & pembatas beton
    function profileF(b, F, s0, s1, prof, yOff) {
        const len = s1 - s0; if (len <= 0.01) return;
        const rows = Math.max(1, Math.ceil(len / STEP)), m = prof.length, base = b.pos.length / 3;
        const us = [0]; for (let k = 1; k < m; k++) us.push(us[k - 1] + Math.hypot(prof[k][0] - prof[k - 1][0], prof[k][1] - prof[k - 1][1]));
        const prev = new Array(m);
        for (let i = 0; i <= rows; i++) {
            const s = s0 + len * i / rows, f = frameAt(F, s), px = -f.tz, pz = f.tx;
            for (let k = 0; k < m; k++) {
                let x = f.x + px * prof[k][0], z = f.z + pz * prof[k][0];
                const q = prev[k];
                if (q && (x - q[0]) * f.tx + (z - q[1]) * f.tz < 0) { x = q[0]; z = q[1]; }
                prev[k] = [x, z];
                b.pos.push(x, groundY(x, z) + yOff + prof[k][1], z);
                b.uv.push(us[k], s);
            }
        }
        for (let i = 0; i < rows; i++) for (let k = 0; k < m - 1; k++) {
            const a = base + i * m + k, c = a + 1, d = a + m, e = d + 1;
            b.idx.push(a, c, d, c, e, d);
        }
    }

    // Tambalan persimpangan: kipas dari pusat, dibagi cincin agar ikut lekuk tanah. UV = koordinat dunia.
    function fan(b, cx, cz, ring, yOff) {
        const pts = [];
        for (let k = 0; k < ring.length; k++) {
            const p = ring[k], q = ring[(k + 1) % ring.length];
            const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / COL));
            for (let t = 0; t < n; t++) pts.push([p[0] + (q[0] - p[0]) * t / n, p[1] + (q[1] - p[1]) * t / n]);
        }
        const R = 4, N = pts.length, base = b.pos.length / 3;
        b.pos.push(cx, groundY(cx, cz) + yOff, cz); b.uv.push(cx, cz);
        for (let r = 1; r <= R; r++) for (let k = 0; k < N; k++) {
            const x = cx + (pts[k][0] - cx) * r / R, z = cz + (pts[k][1] - cz) * r / R;
            b.pos.push(x, groundY(x, z) + yOff, z); b.uv.push(x, z);
        }
        const at = (r, k) => base + 1 + (r - 1) * N + ((k % N) + N) % N;
        // arah putaran harus sama dengan cincin luar, kalau tidak normal vertex saling meniadakan (bercak hitam)
        for (let k = 0; k < N; k++) b.idx.push(base, at(1, k + 1), at(1, k));
        for (let r = 1; r < R; r++) for (let k = 0; k < N; k++) {
            const a = at(r, k), c = at(r, k + 1), d = at(r + 1, k), e = at(r + 1, k + 1);
            b.idx.push(a, c, d, c, e, d);
        }
    }

    function batchesToGroup(batches, group) {
        batches.map.forEach(b => {
            if (!b.idx.length) return;
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
            geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
            geo.setIndex(b.idx);
            geo.computeVertexNormals();
            const mesh = new THREE.Mesh(geo, b.mat);
            mesh.receiveShadow = true;
            mesh.castShadow = b.mat === MAT.concrete || b.mat === MAT.curb;
            mesh.renderOrder = b.order;
            group.add(mesh);
        });
    }

    /* ---------- graf jalan ---------- */
    // seg = { id, a, b, type, lane, pts:[[x,z],...] }  pts = titik tengah lintasan (tanpa simpul ujung)
    const state = { nodes: new Map(), segs: new Map(), nextId: 1 };
    // Pengaturan per map: dust = bahu kerikil berdebu di tepi Jalan Raya 4 & Tol
    const settings = { dust: true };
    let group = null;

    function addNode(x, z) { const id = state.nextId++; state.nodes.set(id, { id, x, z }); return id; }
    function addSeg(a, b, type, lane, pts) {
        if (a === b) return null;
        pts = (pts || []).map(p => [p[0], p[1]]);
        if (!pts.length) for (const s of state.segs.values()) if (!s.pts.length && ((s.a === a && s.b === b) || (s.a === b && s.b === a))) return s.id;
        const id = state.nextId++; state.segs.set(id, { id, a, b, type, lane, pts }); return id;
    }
    function segsAt(nid) { const out = []; state.segs.forEach(s => { if (s.a === nid || s.b === nid) out.push(s); }); return out; }
    function pruneNodes() { const used = new Set(); state.segs.forEach(s => { used.add(s.a); used.add(s.b); }); state.nodes.forEach((n, id) => { if (!used.has(id)) state.nodes.delete(id); }); }
    function pathOf(s) {
        const A = state.nodes.get(s.a), B = state.nodes.get(s.b);
        return [[A.x, A.z]].concat(s.pts, [[B.x, B.z]]);
    }

    function projectOnSeg(s, x, z) {
        const F = makeFrames(pathOf(s));
        let best = { dist: Infinity };
        for (let i = 1; i < F.path.length; i++) {
            const p = F.path[i - 1], q = F.path[i], dx = q[0] - p[0], dz = q[1] - p[1], L2 = dx * dx + dz * dz || 1e-9;
            const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / L2));
            const px = p[0] + dx * t, pz = p[1] + dz * t, d = Math.hypot(x - px, z - pz);
            if (d < best.dist) best = { dist: d, x: px, z: pz, arc: F.cum[i - 1] + Math.sqrt(L2) * t };
        }
        best.len = F.L;
        return best;
    }

    function splitSeg(s, arc) {
        const F = makeFrames(pathOf(s)), P = pointAt(F, arc);
        const n = addNode(P[0], P[1]);
        state.segs.delete(s.id);
        const first = addSeg(s.a, n, s.type, s.lane, subPath(F, 0, arc).slice(1, -1));
        const second = addSeg(n, s.b, s.type, s.lane, subPath(F, arc, F.L).slice(1, -1));
        return { node: n, first, second };
    }

    // Titik tempel: simpul terdekat → ruas terdekat → bebas
    function nodeFamily(nid) { for (const s of state.segs.values()) if (s.a === nid || s.b === nid) return familyOf(s.type); return null; }
    function findSnap(x, z, halfW, fam) {
        fam = fam || 'road';
        const nodeR = Math.max(2.0, Math.min(halfW * 0.9, 4.0));
        let best = null, bd = nodeR;
        state.nodes.forEach(n => { if (nodeFamily(n.id) !== fam) return; const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = n; } });
        if (best) return { kind: 'node', id: best.id, x: best.x, z: best.z };
        let bs = null, bp = null;
        state.segs.forEach(s => {
            if (familyOf(s.type) !== fam) return;
            const p = projectOnSeg(s, x, z);
            // seluruh jejak jalan (aspal + trotoar/bahu) dihitung sebagai "di atas jalan"
            if (p.dist < outerOf(s.type, s.lane) && (!bp || p.dist < bp.dist)) { bs = s; bp = p; }
        });
        if (bs) return { kind: 'seg', seg: bs.id, x: bp.x, z: bp.z };
        return { kind: 'free', x, z };
    }

    function resolveSnap(sn, halfW, fam) {
        if (sn.kind === 'node' && state.nodes.has(sn.id)) return sn.id;
        if (sn.kind === 'seg') {
            // ruas bisa sudah terpotong sejak snap dihitung: cari ulang
            const again = findSnap(sn.x, sn.z, halfW, fam);
            if (again.kind === 'node') return again.id;
            if (again.kind === 'seg') { const s = state.segs.get(again.seg); return splitSeg(s, projectOnSeg(s, again.x, again.z).arc).node; }
        }
        return addNode(sn.x, sn.z);
    }

    function segIntersect(p, q, r, s) {
        const rx = q[0] - p[0], rz = q[1] - p[1], sx = s[0] - r[0], sz = s[1] - r[1], den = rx * sz - rz * sx;
        if (Math.abs(den) < 1e-9) return null;
        const t = ((r[0] - p[0]) * sz - (r[1] - p[1]) * sx) / den, u = ((r[0] - p[0]) * rz - (r[1] - p[1]) * rx) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) return null;
        return { t, u };
    }

    // Tambah jalan sepanjang lintasan path (titik pertama = sa, terakhir = sb), memotong jalan lain yang bersilangan
    function addRoad(sa, sb, path, type, lane) {
        const F = makeFrames(path), L = F.L, h = halfOf(type, lane), fam = familyOf(type);
        if (L < MIN_LEN) return false;
        const na = resolveSnap(sa, h, fam);
        // Ujung kembali ke titik awal (lingkar): simpul awal baru dibuat barusan sehingga belum ikut
        // dicari saat snap -> tempelkan manual supaya lingkarannya benar-benar tertutup
        const A0 = state.nodes.get(na), closeR = Math.max(2.0, Math.min(h * 0.9, 4.0));
        const nb = (sb.kind === 'free' && A0 && Math.hypot(sb.x - A0.x, sb.z - A0.z) < closeR) ? na : resolveSnap(sb, h, fam);
        if (na === nb && L < 8) { pruneNodes(); return false; }

        // kumpulkan perpotongan dengan setiap ruas lain
        const crossings = [];
        Array.from(state.segs.values()).forEach(s => {
            if (familyOf(s.type) !== fam) return;
            const G = makeFrames(pathOf(s)), hits = [];
            for (let i = 1; i < F.path.length; i++) for (let j = 1; j < G.path.length; j++) {
                const r = segIntersect(F.path[i - 1], F.path[i], G.path[j - 1], G.path[j]);
                if (!r) continue;
                const tArc = F.cum[i - 1] + (F.cum[i] - F.cum[i - 1]) * r.t, uArc = G.cum[j - 1] + (G.cum[j] - G.cum[j - 1]) * r.u;
                if (tArc < 1.0 || tArc > L - 1.0) continue;
                hits.push({ t: tArc, u: uArc });
            }
            if (!hits.length) return;
            hits.sort((p, q) => q.u - p.u);
            let cur = s;
            hits.forEach(hh => {
                let nid;
                if (hh.u < 1.5) nid = s.a;
                else if (hh.u > G.L - 1.5) nid = s.b;
                else if (cur) { const r = splitSeg(cur, hh.u); nid = r.node; cur = state.segs.get(r.first); }
                if (nid !== undefined && nid !== na && nid !== nb) crossings.push({ t: hh.t, nid });
            });
        });
        crossings.sort((p, q) => p.t - q.t);

        // lintasan berputar kembali ke simpul awal (jalan lingkar): pecah di tengah
        if (na === nb && !crossings.length) {
            const mid = pointAt(F, L / 2);
            crossings.push({ t: L / 2, nid: addNode(mid[0], mid[1]) });
        }

        let prev = na, prevT = 0;
        const link = (to, t) => {
            if (to === prev) return;
            addSeg(prev, to, type, lane, subPath(F, prevT, t).slice(1, -1));
            prev = to; prevT = t;
        };
        crossings.forEach(c => link(c.nid, c.t));
        link(nb, L);
        return true;
    }

    /* ---------- pemotongan di simpul ---------- */
    function armDir(s, nid) {
        const F = makeFrames(pathOf(s)), d = Math.min(2.0, F.L * 0.3);
        const n = state.nodes.get(nid), p = s.a === nid ? pointAt(F, d) : pointAt(F, F.L - d);
        let dx = p[0] - n.x, dz = p[1] - n.z; const l = Math.hypot(dx, dz) || 1;
        return { dx: dx / l, dz: dz / l, len: F.L };
    }

    function nodeInfo(nid) {
        const n = state.nodes.get(nid), list = segsAt(nid);
        const arms = list.map(s => {
            const d = armDir(s, nid);
            return { seg: s, dx: d.dx, dz: d.dz, ang: Math.atan2(d.dz, d.dx), h: halfOf(s.type, s.lane), len: d.len, trim: 0 };
        }).sort((p, q) => p.ang - q.ang);
        const deg = arms.length;
        if (deg >= 2) {
            for (let i = 0; i < deg; i++) {
                const A = arms[i], B = arms[(i + 1) % deg];
                let gap = B.ang - A.ang; if (gap <= 0) gap += TAU;
                if (gap >= Math.PI - 0.02) continue;
                // tepi kiri lengan A (offset +hA) bertemu tepi kanan lengan B (offset -hB)
                const pAx = -A.dz, pAz = A.dx, pBx = -B.dz, pBz = B.dx;
                const cx = (-pBx * B.h) - (pAx * A.h), cz = (-pBz * B.h) - (pAz * A.h);
                const den = A.dx * (-B.dz) - A.dz * (-B.dx);
                if (Math.abs(den) < 1e-6) continue;
                const a = (cx * (-B.dz) - cz * (-B.dx)) / den;
                const b2 = (A.dx * cz - A.dz * cx) / den;
                // sudut lancip: batasi pemotongan, sisa irisan cukup ditumpuk aspal (tidak jadi tambalan raksasa)
                const cap = Math.max(A.h, B.h) * 1.6;
                A.trim = Math.max(A.trim, Math.min(a, cap));
                B.trim = Math.max(B.trim, Math.min(b2, cap));
            }
            if (deg >= 3) {
                const maxH = Math.max.apply(null, arms.map(a => a.h));
                arms.forEach(a => { a.trim = Math.max(a.trim, maxH * 0.6) + 1.2; });
            }
            arms.forEach(a => { a.trim = Math.max(0, Math.min(a.trim, a.len * 0.48)); });
        }
        return { n, arms, deg };
    }

    /* ---------- kelokan mulus ----------
       Ruas setipe yang bertemu di simpul berderajat 2 (mis. dua garis lurus membentuk tikungan) digambar
       sebagai SATU lintasan, dan setiap sudutnya dibulatkan. Dengan begitu aspal, marka, rumble strip, bahu,
       dan kerb menyambung tanpa tambalan bersudut / celah di sisi luar tikungan. */
    function filletPath(pts, R) {
        if (pts.length < 3) return pts;
        const out = [pts[0].slice()];
        for (let i = 1; i < pts.length - 1; i++) {
            const A = pts[i - 1], Bp = pts[i], C = pts[i + 1];
            let ux = A[0] - Bp[0], uz = A[1] - Bp[1], vx = C[0] - Bp[0], vz = C[1] - Bp[1];
            const la = Math.hypot(ux, uz), lc = Math.hypot(vx, vz);
            if (la < 1e-3 || lc < 1e-3) continue;
            ux /= la; uz /= la; vx /= lc; vz /= lc;
            const theta = Math.acos(Math.max(-1, Math.min(1, ux * vx + uz * vz))); // sudut dalam
            const turn = Math.PI - theta;
            if (turn < 0.06) { out.push(Bp.slice()); continue; }
            let t = R / Math.tan(theta / 2);
            t = Math.min(t, la * 0.48, lc * 0.48);
            const P1 = [Bp[0] + ux * t, Bp[1] + uz * t], P2 = [Bp[0] + vx * t, Bp[1] + vz * t];
            const n = Math.max(3, Math.ceil(turn * t / 0.8));
            for (let k = 0; k <= n; k++) {
                const q = k / n, w = 1 - q;
                out.push([w * w * P1[0] + 2 * w * q * Bp[0] + q * q * P2[0], w * w * P1[1] + 2 * w * q * Bp[1] + q * q * P2[1]]);
            }
        }
        out.push(pts[pts.length - 1].slice());
        return out;
    }

    // Jalan lingkar tertutup: mulai & akhiri lintasan di tengah sisi terpanjang supaya semua sudut
    // (termasuk simpul awal) ikut dibulatkan dan kedua ujung bertemu di bagian lurus tanpa celah
    function loopPath(pts) {
        const P = pts.slice(0, -1), n = P.length;
        if (n < 3) return pts;
        let bi = 0, bl = -1;
        for (let i = 0; i < n; i++) {
            const q = P[(i + 1) % n], l = Math.hypot(q[0] - P[i][0], q[1] - P[i][1]);
            if (l > bl) { bl = l; bi = i; }
        }
        const a = P[bi], b = P[(bi + 1) % n], mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const out = [mid];
        for (let k = 1; k <= n; k++) out.push(P[(bi + k) % n].slice());
        out.push(mid.slice());
        return out;
    }

    // Haluskan lintasan rangkaian (rata-rata bergerak, 1 m per titik). Bagian lurus tidak berubah;
    // tikungan & sambungan berkaki pendek (coretan bebas yang ujungnya kembali ke awal) jadi lengkung rata.
    // closed = lingkar tertutup (jendela melingkar), selain itu ujung lintasan tetap di tempatnya.
    function smoothRun(pts, halfW, closed) {
        let P = resampleEven(pts, 1.0);
        if (closed) P = P.slice(0, -1);
        const n = P.length;
        if (n < 5) return pts;
        const k = Math.round(Math.max(3, Math.min(10, halfW)));
        for (let it = 0; it < 2; it++) {
            P = P.map((p, i) => {
                const w = closed ? Math.min(k, Math.floor((n - 1) / 2)) : Math.min(k, i, n - 1 - i);
                if (w <= 0) return p;
                let sx = 0, sz = 0;
                for (let j = i - w; j <= i + w; j++) { const q = P[((j % n) + n) % n]; sx += q[0]; sz += q[1]; }
                return [sx / (2 * w + 1), sz / (2 * w + 1)];
            });
        }
        if (!closed) return simplify(P, 0.02);
        // titik awal = titik akhir: sederhanakan sebagai garis terbuka dulu, baru ditutup
        P = simplify(P, 0.02);
        P.push(P[0].slice());
        return P;
    }

    function joinable(info, nid) {
        const inf = info.get(nid);
        if (!inf || inf.deg !== 2) return false;
        const x = inf.arms[0].seg, y = inf.arms[1].seg;
        return x.id !== y.id && x.type === y.type && Math.abs(x.lane - y.lane) < 0.01;
    }

    // Rangkaian = urutan ruas yang tersambung lewat simpul "joinable"
    function buildRuns(info) {
        const used = new Set(), runs = [];
        const walk = (start, seg) => {
            let node = start, cur = seg, pts = [];
            const run = { a: start, first: seg, type: seg.type, lane: seg.lane };
            for (;;) {
                used.add(cur.id);
                let p = pathOf(cur);
                if (cur.a !== node) p = p.slice().reverse();
                pts = pts.length ? pts.concat(p.slice(1)) : p;
                const next = cur.a === node ? cur.b : cur.a;
                const other = joinable(info, next) ? info.get(next).arms.map(a => a.seg).find(x => x.id !== cur.id) : null;
                if (!other || used.has(other.id)) {
                    run.b = next; run.last = cur;
                    // kembali ke simpul awal lewat simpul berderajat 2: jalan lingkar tertutup
                    run.loop = next === start && joinable(info, start);
                    break;
                }
                node = next; cur = other;
            }
            run.pts = pts;
            return run;
        };
        state.segs.forEach(sg => {
            if (used.has(sg.id)) return;
            if (!joinable(info, sg.a)) runs.push(walk(sg.a, sg));
            else if (!joinable(info, sg.b)) runs.push(walk(sg.b, sg));
        });
        state.segs.forEach(sg => { if (!used.has(sg.id)) runs.push(walk(sg.a, sg)); }); // jalan lingkar tertutup
        return runs;
    }

    /* ---------- bangun ulang mesh ---------- */
    function disposeGroup() {
        if (!group) return;
        group.children.slice().forEach(m => { group.remove(m); if (m.geometry) m.geometry.dispose(); });
    }

    function ensureGroup() {
        if (group) return group;
        group = new THREE.Group();
        group.name = 'PandoraRoads';
        if (typeof scene !== 'undefined') scene.add(group);
        return group;
    }

    function rebuild() {
        ensureGroup();
        disposeGroup();
        if (!state.segs.size) { markShadows(); updateCountUI(); return; }
        ensureTextures();

        const info = new Map();
        state.nodes.forEach((n, id) => info.set(id, nodeInfo(id)));
        const trimOf = (nid, segId) => { const inf = info.get(nid); const a = inf.arms.find(x => x.seg.id === segId); return a ? a.trim : 0; };

        const B = new Batches();
        const asph = B.get(MAT.asphalt, 0);

        buildRuns(info).forEach(s => {
            const R = outerOf(s.type, s.lane) * 1.25 + 3;
            const runPath = smoothRun(filletPath(s.loop ? loopPath(s.pts) : s.pts, R), outerOf(s.type, s.lane), !!s.loop);
            const F = makeFrames(runPath), L = F.L; if (L < 0.1) return;
            const h = halfOf(s.type, s.lane);
            const s0 = s.loop ? 0 : trimOf(s.a, s.first.id), s1 = L - (s.loop ? 0 : trimOf(s.b, s.last.id));
            if (s1 - s0 < 0.05) return;
            const jA = info.get(s.a).deg >= 3, jB = info.get(s.b).deg >= 3;

            if (s.type === 'trotoar') {
                const wk = B.get(MAT.walk, 0), cb = B.get(MAT.curb, 0), hi = Math.max(0.05, h - WALK_CURB);
                stripF(wk, F, s0, s1, -hi, hi, WALK_TOP);
                for (const sg of [1, -1]) profileF(cb, F, s0, s1, [[sg * hi, WALK_TOP], [sg * (h - 0.02), WALK_TOP - 0.005], [sg * h, WALK_TOP - 0.03], [sg * h, -0.15]], 0);
                // tutup ujung trotoar yang tidak tersambung
                [[s.a, s0], [s.b, s1]].forEach(([nid, sv]) => {
                    if (info.get(nid).deg !== 1) return;
                    const f = frameAt(F, sv), px = -f.tz, pz = f.tx;
                    profileF(cb, makeFrames([[f.x - px * h, f.z - pz * h], [f.x + px * h, f.z + pz * h]]), 0, 2 * h, [[0, WALK_TOP], [0, -0.15]], 0);
                });
                return;
            }

            stripF(asph, F, s0, s1, -h, h, 0.03);
            stripF(B.get(trackMat(s.type, s.lane), 1), F, s0, s1, -h, h, 0.034);

            // zebra cross + garis henti di mulut persimpangan (bukan tol)
            const ZL = 3.0, gapIn = 0.5, stopGap = 0.6, room = s1 - s0 > ZL + 3;
            let m0 = s0, m1 = s1;
            if (s.type !== 'tol6') {
                const bar = B.get(MAT.mark.wbar, 2), ends = [];
                if (jA && room) ends.push({ z0: s0 + gapIn, side: 1 });
                if (jB && room) ends.push({ z0: s1 - gapIn - ZL, side: -1 });
                ends.forEach(e => {
                    for (let c = -h + 0.75; c <= h - 0.5; c += 1.0) stripF(bar, F, e.z0, e.z0 + ZL, c - 0.25, c + 0.25, 0.042);
                    // garis henti melintang setengah badan jalan, bingkai diputar 90°
                    const f = frameAt(F, e.side > 0 ? e.z0 + ZL + stopGap : e.z0 - stopGap), px = -f.tz, pz = f.tx;
                    if (e.side > 0) strip(bar, f.x, f.z, px, pz, -h + 0.3, -0.3, -0.25, 0.25, 0.042);
                    else strip(bar, f.x, f.z, px, pz, 0.3, h - 0.3, -0.25, 0.25, 0.042);
                });
                if (jA && room) m0 = s0 + gapIn + ZL + stopGap + 0.4;
                if (jB && room) m1 = s1 - gapIn - ZL - stopGap - 0.4;
            }
            if (m1 > m0) {
                markingsOf(s.type, s.lane).forEach(([kind, c]) => {
                    const w = MARK_W[kind];
                    stripF(B.get(MAT.mark[kind], 2), F, m0, m1, c - w / 2, c + w / 2, 0.04);
                });
            }

            if (s.type === 'jalan4') {
                const rb = B.get(MAT.rumble, 0), sh = B.get(MAT.shoulder, 1);
                stripF(rb, F, s0, s1, h, h + 1, 0.028);
                stripF(rb, F, s0, s1, -h, -h - 1, 0.028);
                if (settings.dust) {
                    stripF(sh, F, s0, s1, h + 1, h + 1 + SHOULDER, 0.02);
                    stripF(sh, F, s0, s1, -h - 1, -h - 1 - SHOULDER, 0.02);
                }
            } else if (s.type === 'tol6') {
                const sh = B.get(MAT.shoulder, 1);
                if (settings.dust) {
                    stripF(sh, F, s0, s1, h, h + SHOULDER, 0.02);
                    stripF(sh, F, s0, s1, -h, -h - SHOULDER, 0.02);
                }
                const bs0 = s0 + (jA ? 1.5 : 0), bs1 = s1 - (jB ? 1.5 : 0);
                if (bs1 > bs0) profileF(B.get(MAT.concrete, 0), F, bs0, bs1,
                    [[-0.32, 0], [-0.32, 0.22], [-0.14, 0.78], [0.14, 0.78], [0.32, 0.22], [0.32, 0]], 0.03);
            } else {
                // kerb beton + trotoar paving di kedua sisi
                const cb = B.get(MAT.concrete, 0), pv = B.get(MAT.paver, 0);
                for (const sg of [1, -1]) {
                    profileF(cb, F, s0, s1, [[sg * h, 0.0], [sg * h, 0.16], [sg * (h + 0.04), 0.18], [sg * (h + 0.25), 0.18]], 0.03);
                    stripF(pv, F, s0, s1, sg * (h + 0.25), sg * (h + SIDEWALK), 0.21);
                    profileF(cb, F, s0, s1, [[sg * (h + SIDEWALK), 0.18], [sg * (h + SIDEWALK), -0.2]], 0.03);
                }
            }
        });

        // tambalan aspal di setiap simpul berderajat ≥ 2
        info.forEach((inf, nid) => {
            if (inf.deg < 2 || joinable(info, nid)) return;
            const walk = inf.arms[0].seg.type === 'trotoar';
            const ring = [];
            inf.arms.forEach(a => {
                const px = -a.dz, pz = a.dx, bx = inf.n.x + a.dx * a.trim, bz = inf.n.z + a.dz * a.trim;
                ring.push([bx - px * a.h, bz - pz * a.h]);
                ring.push([bx + px * a.h, bz + pz * a.h]);
            });
            if (!walk) { fan(asph, inf.n.x, inf.n.z, ring, 0.03); return; }
            // trotoar: tambalan paving setinggi kerb + dinding kerb di sudut antar lengan
            fan(B.get(MAT.walk, 0), inf.n.x, inf.n.z, ring, WALK_TOP);
            const cb = B.get(MAT.curb, 0);
            for (let i = 1; i < ring.length; i += 2) {
                const p = ring[i], q = ring[(i + 1) % ring.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
                if (L > 0.05) profileF(cb, makeFrames([p, q]), 0, L, [[0, WALK_TOP], [0, -0.15]], 0);
            }
        });

        batchesToGroup(B, group);
        markShadows();
        updateCountUI();
    }

    function markShadows() {
        if (typeof renderer !== 'undefined' && renderer.shadowMap) renderer.shadowMap.needsUpdate = true;
    }

    /* ---------- serialisasi ---------- */
    const r2 = v => Math.round(v * 100) / 100;
    function serialize() {
        const ids = Array.from(state.nodes.keys()), index = new Map();
        ids.forEach((id, i) => index.set(id, i));
        return {
            v: 2,
            dust: settings.dust,
            nodes: ids.map(id => { const n = state.nodes.get(id); return [r2(n.x), r2(n.z)]; }),
            segs: Array.from(state.segs.values()).map(s => {
                const row = [index.get(s.a), index.get(s.b), s.type, r2(s.lane)];
                if (s.pts.length) row.push([].concat.apply([], s.pts.map(p => [r2(p[0]), r2(p[1])])));
                return row;
            })
        };
    }

    function load(data) {
        state.nodes.clear(); state.segs.clear(); state.nextId = 1;
        settings.dust = !(data && data.dust === false);
        syncDustUI();
        if (data && Array.isArray(data.nodes) && Array.isArray(data.segs)) {
            const ids = data.nodes.map(p => addNode(+p[0] || 0, +p[1] || 0));
            data.segs.forEach(s => {
                const a = ids[s[0]], b = ids[s[1]];
                if (a === undefined || b === undefined) return;
                const type = TYPES[s[2]] ? s[2] : 'jalan4';
                const pts = [];
                if (Array.isArray(s[4])) for (let i = 0; i + 1 < s[4].length; i += 2) pts.push([+s[4][i], +s[4][i + 1]]);
                addSeg(a, b, type, +s[3] || TYPES[type].lane, pts);
            });
            pruneNodes();
        }
        if (state.segs.size || group) rebuild();
    }

    /* ---------- editor: menggambar ---------- */
    // mode 'free' = coretan bebas yang dihaluskan jadi kurva, 'straight' = garis lurus titik ke titik
    const draw = { active: false, start: null, end: null, raw: [], mode: 'free', type: 'jalan4', lane: TYPES.jalan4.lane, angleSnap: false, grade: true };
    let preview = null;
    const prevMats = {};

    function previewGroup() {
        if (preview) return preview;
        preview = new THREE.Group();
        preview.name = 'PandoraRoadPreview';
        if (typeof scene !== 'undefined') scene.add(preview);
        const basic = (color, opacity, off) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: off, polygonOffsetUnits: off });
        prevMats.glow = basic(0xffa21f, 0.95, -6);
        prevMats.ghost = basic(0xff8a00, 0.16, -5);
        prevMats.node = basic(0xffc04d, 0.95, -6);
        return preview;
    }
    function clearPreview() {
        if (!preview) return;
        preview.children.slice().forEach(m => { preview.remove(m); m.geometry.dispose(); });
    }

    // Lintasan yang akan dibangun dari keadaan gambar sekarang
    function drawPath() {
        const s = draw.start, e = draw.end;
        if (!s || !e) return null;
        if (draw.mode === 'straight' || draw.raw.length < 3) return [[s.x, s.z], [e.x, e.z]];
        const pts = draw.raw.slice(1).map(p => p.slice());
        pts.unshift([s.x, s.z]);
        const last = pts[pts.length - 1];
        if (Math.hypot(last[0] - e.x, last[1] - e.z) < 0.6) pts[pts.length - 1] = [e.x, e.z]; else pts.push([e.x, e.z]);
        return smoothPath(pts, outerOf(draw.type, draw.lane));
    }

    function updatePreview() {
        previewGroup(); clearPreview();
        if (!draw.active || !draw.start || !draw.end) return;
        const path = drawPath(), h = halfOf(draw.type, draw.lane), B = new Batches();
        const F = makeFrames(path);
        if (F.L > 0.05) {
            stripF(B.get(prevMats.ghost), F, 0, F.L, -h, h, 0.1);
            stripF(B.get(prevMats.glow), F, 0, F.L, -0.22, 0.22, 0.14);
        }
        const dot = (x, z) => { const pts = []; for (let k = 0; k < 20; k++) { const a = k / 20 * TAU; pts.push([x + Math.cos(a) * 0.7, z + Math.sin(a) * 0.7]); } fan(B.get(prevMats.node), x, z, pts, 0.12); };
        dot(draw.start.x, draw.start.z); dot(draw.end.x, draw.end.z);
        B.map.forEach(b => {
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
            geo.setIndex(b.idx);
            const m = new THREE.Mesh(geo, b.mat); m.renderOrder = 999; m.frustumCulled = false;
            preview.add(m);
        });
    }

    function applyAngleSnap(sx, sz, x, z, shift) {
        if (!(shift || draw.angleSnap)) return { x, z };
        const dx = x - sx, dz = z - sz, L = Math.hypot(dx, dz);
        if (L < 0.01) return { x, z };
        const step = Math.PI / 12, a = Math.round(Math.atan2(dz, dx) / step) * step;
        return { x: sx + Math.cos(a) * L, z: sz + Math.sin(a) * L };
    }
    function clampToGround(p) {
        const half = (typeof groundSize !== 'undefined' ? groundSize : 80) / 2 - 0.5;
        return { x: Math.max(-half, Math.min(half, p.x)), z: Math.max(-half, Math.min(half, p.z)) };
    }

    function snapPoint(p, shift) {
        const h = halfOf(draw.type, draw.lane);
        let q = clampToGround(p);
        const angled = draw.active && draw.start && draw.mode === 'straight';
        if (angled) q = applyAngleSnap(draw.start.x, draw.start.z, q.x, q.z, shift);
        const sn = findSnap(q.x, q.z, h, familyOf(draw.type));
        // saat kunci sudut aktif, tempel ke ruas/simpul hanya bila sangat dekat
        if (angled && (shift || draw.angleSnap) && sn.kind !== 'free' && Math.hypot(sn.x - q.x, sn.z - q.z) > 1.0) return { kind: 'free', x: q.x, z: q.z };
        return sn;
    }

    function begin(p, shift) {
        draw.active = true;
        draw.start = snapPoint(p, shift);
        draw.end = { kind: 'free', x: draw.start.x, z: draw.start.z };
        draw.raw = [[draw.start.x, draw.start.z]];
        updatePreview();
    }
    function drag(p, shift) {
        if (!draw.active) return begin(p, shift);
        draw.end = snapPoint(p, shift);
        if (draw.mode === 'free') {
            const q = clampToGround(p), last = draw.raw[draw.raw.length - 1];
            if (Math.hypot(q.x - last[0], q.z - last[1]) >= 0.8) draw.raw.push([q.x, q.z]);
        }
        updatePreview();
    }
    function cancel() {
        draw.active = false; draw.start = draw.end = null; draw.raw = [];
        clearPreview();
    }
    // return true bila ruas baru terbentuk
    function end() {
        if (!draw.active) return false;
        const sa = draw.start, sb = draw.end, path = drawPath();
        cancel();
        if (!sa || !sb || !path) return false;
        // jalan yang sudah ada dilindungi saat meratakan tanah untuk jalan baru
        const others = Array.from(state.segs.values()).map(s => ({ F: makeFrames(pathOf(s)), outer: outerOf(s.type, s.lane) }));
        const ok = addRoad(sa, sb, path, draw.type, draw.lane);
        pruneNodes();
        if (ok) {
            if (draw.grade) gradeTerrain(path, outerOf(draw.type, draw.lane), others);
            clearVegetation(path, outerOf(draw.type, draw.lane));
            rebuild();
        }
        return ok;
    }

    // Ratakan tanah di bawah jalan: datar melintang, landai halus memanjang, menyatu ke tanah sekitar
    function distToPath(F, x, z) {
        let bd = Infinity;
        for (let j = 1; j < F.path.length; j++) {
            const p = F.path[j - 1], q = F.path[j], dx = q[0] - p[0], dz = q[1] - p[1], L2 = dx * dx + dz * dz || 1e-9;
            const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / L2));
            bd = Math.min(bd, Math.hypot(x - p[0] - dx * t, z - p[1] - dz * t));
        }
        return bd;
    }

    function gradeTerrain(path, outer, others) {
        if (typeof groundGeo === 'undefined' || !groundGeo.attributes.position) return;
        const pos = groundGeo.attributes.position, F = makeFrames(path);
        if (F.L < 1) return;
        const n = Math.max(2, Math.ceil(F.L));
        let H = [];
        for (let i = 0; i <= n; i++) { const p = pointAt(F, F.L * i / n); H.push(groundY(p[0], p[1])); }
        const k = 5;
        for (let it = 0; it < 4; it++) {
            H = H.map((h, i) => {
                const w = Math.min(k, i, n - i); if (w <= 0) return h;
                let s = 0; for (let j = i - w; j <= i + w; j++) s += H[j];
                return s / (2 * w + 1);
            });
        }
        const heightAtArc = arc => { const f = Math.max(0, Math.min(n, arc / F.L * n)), i = Math.min(n - 1, Math.floor(f)), t = f - i; return H[i] * (1 - t) + H[i + 1] * t; };
        const core = outer + 0.4, blend = Math.max(2.5, Math.min(6, outer * 0.5)), reach = core + blend;
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        F.path.forEach(p => { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); });
        let changed = false;
        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i), z = pos.getZ(i);
            if (x < minX - reach || x > maxX + reach || z < minZ - reach || z > maxZ + reach) continue;
            let bd = Infinity, barc = 0;
            for (let j = 1; j < F.path.length; j++) {
                const p = F.path[j - 1], q = F.path[j], dx = q[0] - p[0], dz = q[1] - p[1], L2 = dx * dx + dz * dz || 1e-9;
                const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / L2));
                const d = Math.hypot(x - p[0] - dx * t, z - p[1] - dz * t);
                if (d < bd) { bd = d; barc = F.cum[j - 1] + Math.sqrt(L2) * t; }
            }
            if (bd >= reach) continue;
            let w = bd <= core ? 1 : smooth(reach, core, bd);
            // tanah di bawah jalan lain tidak diubah (memudar 2 m di luar jejaknya)
            if (others) for (const o of others) {
                const d = distToPath(o.F, x, z);
                if (d < o.outer + 2.5) w *= smooth(o.outer + 0.3, o.outer + 2.5, d);
                if (w <= 0) break;
            }
            if (w <= 0) continue;
            const y = pos.getY(i), ny = y + (heightAtArc(barc) - y) * w;
            if (Math.abs(ny - y) > 1e-4) { pos.setY(i, ny); changed = true; }
        }
        if (!changed) return;
        pos.needsUpdate = true;
        groundGeo.computeVertexNormals();
        if (typeof syncTerrainHeightToWater === 'function') syncTerrainHeightToWater();
        if (typeof syncWaterGeometryWithTerrain === 'function') syncWaterGeometryWithTerrain();
        if (typeof updateTreesAndGrassPositions === 'function') updateTreesAndGrassPositions();
    }

    // Bersihkan rumput/tanaman di bawah jalan (editor saja)
    function clearVegetation(path, r) {
        const F = makeFrames(path), n = Math.max(1, Math.ceil(F.L / (r * 0.5)));
        for (let i = 0; i <= n; i++) {
            const q = pointAt(F, F.L * i / n), p = new THREE.Vector3(q[0], groundY(q[0], q[1]), q[1]);
            if (typeof removeGrassInRadius === 'function') removeGrassInRadius(p, r);
            if (typeof removeFernsInRadius === 'function') removeFernsInRadius(p, r, false);
            if (typeof removeFlowersInRadius === 'function') removeFlowersInRadius(p, r);
            if (typeof removeBushesInRadius === 'function') removeBushesInRadius(p, r);
        }
    }

    function removeAt(p) {
        let best = null, bd = Infinity;
        const fam = familyOf(draw.type);
        state.segs.forEach(s => {
            if (familyOf(s.type) !== fam) return;
            const pr = projectOnSeg(s, p.x, p.z);
            if (pr.dist <= outerOf(s.type, s.lane) && pr.dist < bd) { bd = pr.dist; best = s; }
        });
        if (!best) return false;
        state.segs.delete(best.id);
        pruneNodes();
        mergeStraightNodes();
        rebuild();
        return true;
    }

    // Simpul derajat 2 yang menyambung mulus & setipe (sisa pemotongan) digabung kembali jadi satu ruas
    function mergeStraightNodes() {
        let changed = true;
        while (changed) {
            changed = false;
            for (const id of Array.from(state.nodes.keys())) {
                const list = segsAt(id);
                if (list.length !== 2) continue;
                const [s1, s2] = list;
                if (s1.type !== s2.type || Math.abs(s1.lane - s2.lane) > 0.01) continue;
                const o1 = s1.a === id ? s1.b : s1.a, o2 = s2.a === id ? s2.b : s2.a;
                if (o1 === o2) continue;
                const d1 = armDir(s1, id), d2 = armDir(s2, id);
                if (d1.dx * d2.dx + d1.dz * d2.dz > -0.995) continue; // tidak segaris
                const p1 = pathOf(s1), p2 = pathOf(s2);
                if (s1.a === id) p1.reverse();      // p1: o1 → id
                if (s2.b === id) p2.reverse();      // p2: id → o2
                const joined = p1.concat(p2.slice(1));
                state.segs.delete(s1.id); state.segs.delete(s2.id); state.nodes.delete(id);
                addSeg(o1, o2, s1.type, s1.lane, simplify(joined, 0.03).slice(1, -1));
                changed = true;
            }
        }
    }

    function clearAll() { state.nodes.clear(); state.segs.clear(); rebuild(); }

    /* ---------- editor UI ---------- */
    function syncDustUI() {
        const chk = typeof document !== 'undefined' && document.getElementById('chk-road-dust');
        if (chk) chk.checked = settings.dust;
    }

    function updateCountUI() {
        const el = document.getElementById('val-road-asphalt-count');
        if (!el) return;
        const fam = familyOf(draw.type);
        let len = 0, n = 0;
        state.segs.forEach(s => { if (familyOf(s.type) !== fam) return; n++; len += makeFrames(pathOf(s)).L; });
        el.textContent = n + ' ruas · ' + Math.round(len) + ' m';
    }

    function initUI() {
        const box = document.getElementById('road-asphalt-controls');
        const select = document.getElementById('select-road-brush');
        if (!box || !select) return;
        const radiusGroups = ['slider-road-radius', 'slider-dirt-thickness'].map(id => { const el = document.getElementById(id); return el ? el.closest('.control-group') : null; });
        const typeGroup = box.querySelector('.road-type-group');
        const title = document.getElementById('road-asphalt-title');
        const laneLabel = document.getElementById('label-road-lane');
        const btnClearEl = document.getElementById('btn-clear-roads');
        let roadType = draw.type, roadLane = draw.lane, walkLane = TYPES.trotoar.lane;
        const sync = () => {
            const on = select.value === 'road_asphalt' || select.value === 'road_sidewalk';
            const walk = select.value === 'road_sidewalk';
            box.style.display = on ? 'block' : 'none';
            radiusGroups.forEach(g => { if (g) g.style.display = on ? 'none' : ''; });
            if (!on) cancel();
            if (!on) return;
            if (walk && draw.type !== 'trotoar') { roadType = draw.type; roadLane = draw.lane; draw.type = 'trotoar'; setLane(walkLane); }
            if (!walk && draw.type === 'trotoar') { walkLane = draw.lane; draw.type = roadType; setLane(roadLane); }
            if (typeGroup) typeGroup.style.display = walk ? 'none' : '';
            if (title) title.textContent = walk ? 'Trotoar' : 'Jalan Raya Aspal';
            if (laneLabel) laneLabel.textContent = walk ? 'Lebar Trotoar' : 'Lebar Lajur';
            if (laneSlider) { laneSlider.min = walk ? 1.5 : 2.4; laneSlider.max = walk ? 10 : 4.2; laneSlider.step = walk ? 0.5 : 0.1; laneSlider.value = draw.lane; }
            if (btnClearEl) btnClearEl.textContent = walk ? 'Hapus Semua Trotoar' : 'Hapus Semua Jalan';
            updateCountUI();
        };
        const laneSlider = document.getElementById('slider-road-lane');
        const laneVal = document.getElementById('val-road-lane');
        const setLane = v => { draw.lane = v; if (laneSlider) laneSlider.value = v; if (laneVal) laneVal.textContent = v.toFixed(1) + ' m'; };
        select.addEventListener('change', sync);
        box.querySelectorAll('.road-type-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                box.querySelectorAll('.road-type-btn').forEach(b => b.classList.toggle('active', b === btn));
                draw.type = btn.getAttribute('data-type');
                setLane(TYPES[draw.type].lane);
            });
        });
        const snapRow = document.getElementById('row-road-angle-snap');
        box.querySelectorAll('.road-mode-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                box.querySelectorAll('.road-mode-btn').forEach(b => b.classList.toggle('active', b === btn));
                draw.mode = btn.getAttribute('data-mode');
                if (snapRow) snapRow.style.display = draw.mode === 'straight' ? '' : 'none';
            });
        });
        if (snapRow) snapRow.style.display = draw.mode === 'straight' ? '' : 'none';
        if (laneSlider) laneSlider.addEventListener('input', () => setLane(parseFloat(laneSlider.value) || TYPES[draw.type].lane));
        setLane(draw.lane);
        sync();
        const chk = document.getElementById('chk-road-angle-snap');
        if (chk) chk.addEventListener('change', () => { draw.angleSnap = chk.checked; });
        const chkDust = document.getElementById('chk-road-dust');
        if (chkDust) {
            chkDust.checked = settings.dust;
            chkDust.addEventListener('change', () => {
                if (typeof saveState === 'function') saveState();
                settings.dust = chkDust.checked;
                if (state.segs.size) rebuild();
            });
        }
        const chkGrade = document.getElementById('chk-road-grade');
        if (chkGrade) { draw.grade = chkGrade.checked; chkGrade.addEventListener('change', () => { draw.grade = chkGrade.checked; }); }
        const btnClear = document.getElementById('btn-clear-roads');
        if (btnClear) btnClear.addEventListener('click', () => {
            const fam = familyOf(draw.type), mine = Array.from(state.segs.values()).filter(s => familyOf(s.type) === fam);
            if (!mine.length) return;
            if (!window.confirm(fam === 'walk' ? 'Hapus semua trotoar dari map?' : 'Hapus semua jalan raya dari map?')) return;
            if (typeof saveState === 'function') saveState();
            mine.forEach(s => state.segs.delete(s.id));
            pruneNodes();
            rebuild();
        });
    }

    window.PandoraRoads = {
        TYPES,
        serialize, load, rebuild, clear: clearAll,
        refresh: () => { if (state.segs.size) rebuild(); },
        setDust: on => { settings.dust = !!on; syncDustUI(); if (state.segs.size) rebuild(); },
        begin, drag, end, cancel, removeAt,
        setMode: m => { draw.mode = m === 'straight' ? 'straight' : 'free'; },
        isDrawing: () => draw.active,
        halfWidth: () => halfOf(draw.type, draw.lane),
        snapPreview: (p, shift) => snapPoint(p, shift),
        count: () => state.segs.size
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initUI);
    else initUI();
})();
