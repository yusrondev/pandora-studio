/* ===================================================================
   CHINA KIT - TEKSTUR PROSEDURAL PBR (canvas)
   Semua tekstur dibuat dari derau deterministik (seed tetap), jadi ekspor ulang menghasilkan
   file yang identik. Tiap material punya: map (albedo sRGB), normalMap (dari peta tinggi),
   roughnessMap = metalnessMap (G = kekasaran, B = logam; syarat GLTFExporter r128).
   Varian "old" = tua, pudar, berlumut, retak; "clean" = terawat.
   =================================================================== */
(function () {
    'use strict';

    /* ---------------- derau ---------------- */
    function hash2(ix, iy, s) {
        let h = Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(s | 0, 982451653);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        h ^= h >>> 16;
        return (h >>> 0) / 4294967296;
    }
    const sm = t => t * t * (3 - 2 * t);
    const mod = (a, n) => ((a % n) + n) % n;
    // value noise periodik (per = jumlah sel per satu ubin tekstur) supaya tekstur bisa diulang mulus
    function vnoise(x, y, per, s) {
        const ix = Math.floor(x), iy = Math.floor(y), fx = sm(x - ix), fy = sm(y - iy);
        const x0 = mod(ix, per), x1 = mod(ix + 1, per), y0 = mod(iy, per), y1 = mod(iy + 1, per);
        const a = hash2(x0, y0, s), b = hash2(x1, y0, s), c = hash2(x0, y1, s), d = hash2(x1, y1, s);
        return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    }
    // u,v 0..1 ; base = jumlah sel oktaf pertama
    function fbm(u, v, base, oct, s, gain = 0.5) {
        let sum = 0, amp = 1, norm = 0, f = base;
        for (let o = 0; o < oct; o++) {
            sum += amp * vnoise(u * f, v * f, f, s + o * 101);
            norm += amp; amp *= gain; f *= 2;
        }
        return sum / norm;
    }
    // derau sel (Worley sederhana) periodik: jarak ke titik terdekat
    function cell(u, v, per, s) {
        const x = u * per, y = v * per, ix = Math.floor(x), iy = Math.floor(y);
        let d1 = 9, d2 = 9, id = 0;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
            const cx = ix + i, cy = iy + j, wx = mod(cx, per), wy = mod(cy, per);
            const px = cx + hash2(wx, wy, s), py = cy + hash2(wx, wy, s + 7);
            const d = Math.hypot(px - x, py - y);
            if (d < d1) { d2 = d1; d1 = d; id = hash2(wx, wy, s + 13); } else if (d < d2) d2 = d;
        }
        return { d1, d2, id };
    }
    function rng(seed) {
        let s = seed >>> 0;
        return function () {
            s = (s + 0x6D2B79F5) >>> 0;
            let t = Math.imul(s ^ s >>> 15, s | 1);
            t ^= t + Math.imul(t ^ t >>> 7, t | 61);
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    }
    const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;
    const lerp = (a, b, t) => a + (b - a) * t;
    const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
    const hex = h => [(h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255];
    const sstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

    /* ---------------- kanvas -> tekstur ---------------- */
    function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; }

    // fn(u, v, x, y) -> { c:[r,g,b] (linear-ish 0..1, ditulis sRGB apa adanya), h:0..1, r:roughness, m:metal, a:alpha }
    function paint(w, h, fn) {
        const n = w * h;
        const col = new Uint8ClampedArray(n * 4), H = new Float32Array(n), R = new Uint8ClampedArray(n * 4);
        let alpha = false;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const i = y * w + x, p = fn((x + 0.5) / w, 1 - (y + 0.5) / h, x, y);
            const c = p.c;
            col[i * 4] = c[0] * 255; col[i * 4 + 1] = c[1] * 255; col[i * 4 + 2] = c[2] * 255;
            const a = p.a === undefined ? 1 : p.a;
            if (a < 1) alpha = true;
            col[i * 4 + 3] = a * 255;
            H[i] = p.h || 0;
            R[i * 4] = 255; R[i * 4 + 1] = (p.r === undefined ? 0.85 : p.r) * 255; R[i * 4 + 2] = (p.m || 0) * 255; R[i * 4 + 3] = 255;
        }
        return { w, h, col, H, R, alpha };
    }

    function toTex(c, srgb, wrap = true) {
        const t = new THREE.CanvasTexture(c);
        if (wrap) { t.wrapS = t.wrapT = THREE.RepeatWrapping; } else { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; }
        if (srgb) t.encoding = THREE.sRGBEncoding;
        t.anisotropy = 4;
        return t;
    }
    function putCanvas(w, h, data) {
        const c = canvas(w, h), x = c.getContext('2d'), id = x.createImageData(w, h);
        id.data.set(data);
        x.putImageData(id, 0, 0);
        return c;
    }
    // peta tinggi -> normal map (sobel), tileable
    function heightToNormal(H, w, h, strength, wrap = true) {
        const o = new Uint8ClampedArray(w * h * 4);
        const at = (x, y) => {
            if (wrap) { x = mod(x, w); y = mod(y, h); } else { x = Math.max(0, Math.min(w - 1, x)); y = Math.max(0, Math.min(h - 1, y)); }
            return H[y * w + x];
        };
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
            const dx = (at(x + 1, y) - at(x - 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength;
            const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
            o[i] = (-dx / l * 0.5 + 0.5) * 255; o[i + 1] = (dy / l * 0.5 + 0.5) * 255; o[i + 2] = (1 / l * 0.5 + 0.5) * 255; o[i + 3] = 255;
        }
        return o;
    }
    function downsample(R, w, h, f) {
        const W = w / f | 0, Hh = h / f | 0, o = new Uint8ClampedArray(W * Hh * 4);
        for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
            let g = 0, b = 0;
            for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) { const k = ((y * f + j) * w + x * f + i) * 4; g += R[k + 1]; b += R[k + 2]; }
            const k = (y * W + x) * 4;
            o[k] = 255; o[k + 1] = g / (f * f); o[k + 2] = b / (f * f); o[k + 3] = 255;
        }
        return { data: o, w: W, h: Hh };
    }

    function finish(p, opt = {}) {
        const map = toTex(putCanvas(p.w, p.h, p.col), true, opt.wrap !== false);
        const normalMap = toTex(putCanvas(p.w, p.h, heightToNormal(p.H, p.w, p.h, opt.normal || 4, opt.wrap !== false)), false, opt.wrap !== false);
        const rd = downsample(p.R, p.w, p.h, opt.roughDown || 2);
        const rough = toTex(putCanvas(rd.w, rd.h, rd.data), false, opt.wrap !== false);
        return { map, normalMap, rough, alpha: p.alpha };
    }

    /* ======================= RESEP TEKSTUR ======================= */
    const T = {};

    // ---------- Genteng silinder (abu-abu / kuning glasir). Ubin = 4 baris genteng x 5 lapis ----------
    // geometri atap sudah membentuk lengkung barel; tekstur memberi lapisan tumpang, warna per genteng,
    // lumut di alur, lichen, noda air, dan genteng patah.
    T.tile = function (o) {
        const age = o.age, gold = o.kind === 'gold', green = o.kind === 'green';
        const base = gold ? hex(0xc79a2e) : green ? hex(0x3f6b4c) : hex(0x4c5054);
        const moss = hex(0x4d5a2a), lichen = hex(0xa59a6a), dark = hex(0x1d1e1d);
        return paint(512, 512, (u, v) => {
            const col = Math.floor(u * 4), t = u * 4 - col;
            const crs = Math.floor(v * 5), c = v * 5 - crs;
            const id = hash2(col, crs, 11), id2 = hash2(col, crs, 23);
            const barrel = t < 0.42;
            const n = fbm(u, v, 8, 4, 3), n2 = fbm(u, v, 32, 3, 5);
            // tinggi: lapisan tumpang (gigi gergaji), tepi bawah genteng sedikit membulat
            let h = c * 0.55 + sstep(0, 0.06, c) * 0.25 + n2 * 0.12;
            let k = 0.9 + id * 0.2 - (1 - c) * 0.05;
            let rgb = base.map(x => x * k);
            if (gold || green) {
                // glasir: kilap di punggung barel, glasir aus di tepi menampakkan tanah liat
                const wear = sstep(0.55, 0.8, n + (1 - c) * 0.2) * age;
                rgb = mix3(rgb, hex(0x8a6a4a), wear * 0.7);
            } else if (barrel) rgb = rgb.map(x => x * 1.06);
            else rgb = rgb.map(x => x * 0.82);
            // bayangan di bawah tepi genteng berikutnya
            const shade = sstep(0.82, 1.0, c);
            rgb = rgb.map(x => x * (1 - shade * 0.45));
            let rough = gold || green ? lerp(0.32, 0.6, age * n) : 0.82 + n2 * 0.12;
            // lumut di alur & tepi lapisan
            const mossK = age * sstep(0.6, 0.82, fbm(u, v, 6, 4, 17) + (barrel ? -0.2 : 0.1) + shade * 0.2);
            if (mossK > 0) { rgb = mix3(rgb, moss.map(x => x * (0.7 + n2 * 0.6)), mossK); h += mossK * 0.15 * n2; rough = lerp(rough, 0.97, mossK); }
            // lichen bercak pucat di punggung barel
            const li = age * (barrel ? 0.45 : 0.12) * sstep(0.68, 0.8, fbm(u, v, 8, 4, 41));
            rgb = mix3(rgb, lichen, li * 0.7);
            // noda air menurun
            const streak = age * sstep(0.55, 0.9, vnoise(u * 64, v * 3, 64, 59)) * 0.25;
            rgb = rgb.map(x => x * (1 - streak));
            // genteng patah / hilang
            if (!gold && age > 0.3 && id2 < 0.035 * age && barrel) { rgb = mix3(rgb, dark, 0.8 * sstep(0.1, 0.4, c)); h -= 0.4 * sstep(0.1, 0.4, c); }
            return { c: rgb, h, r: rough };
        });
    };

    // ---------- Kayu bercat merah (tiang, balok, papan) ----------
    T.woodRed = function (o) {
        const age = o.age;
        const red = age > 0.5 ? hex(0x7a2318) : hex(0x84190f), fade = hex(0x9a5444), wood = hex(0x6e6357), crack = hex(0x2a1a14);
        return paint(512, 512, (u, v) => {
            const g = fbm(u * 0.25, v * 4, 16, 4, 7) ;                       // serat memanjang di v
            const grain = Math.sin((u * 40 + g * 6) * Math.PI) * 0.5 + 0.5;
            const n = fbm(u, v, 4, 5, 13), n2 = fbm(u, v, 24, 3, 19);
            let rgb = mix3(red, fade, clamp01(age * (0.4 + n * 0.8 - 0.25)));
            rgb = rgb.map(x => x * (0.92 + n2 * 0.16));
            let h = 0.6 + n2 * 0.05;
            let rough = lerp(0.42, 0.78, age) + n2 * 0.1;
            // cat mengelupas -> kayu abu-abu lapuk berserat
            const peel = age * sstep(0.62, 0.66, fbm(u, v, 6, 5, 29) + (1 - v) * 0.0);
            if (peel > 0) {
                const w = wood.map(x => x * (0.75 + grain * 0.35));
                rgb = mix3(rgb, w, peel);
                h = lerp(h, 0.35 + grain * 0.12, peel);
                rough = lerp(rough, 0.95, peel);
            }
            // retak cat memanjang
            const ck = age * sstep(0.93, 0.98, 1 - Math.abs(vnoise(u * 48, v * 2.5, 48, 37) - 0.5) * 2);
            rgb = mix3(rgb, crack, ck * 0.8); h -= ck * 0.3;
            return { c: rgb, h, r: Math.min(1, rough) };
        });
    };

    // ---------- Kayu tua gelap (rumah rakyat, jembatan, rangka) ----------
    T.woodDark = function (o) {
        const age = o.age;
        return paint(512, 512, (u, v) => {
            const plank = Math.floor(u * 4), pu = u * 4 - plank, pid = hash2(plank, 0, 3);
            const g = fbm(u * 0.25 + pid, v * 3, 16, 4, 9);
            const grain = Math.sin((u * 60 + g * 8) * Math.PI) * 0.5 + 0.5;
            const n = fbm(u, v, 4, 4, 15);
            let rgb = mix3(hex(0x3a2c22), hex(0x6d6358), clamp01(age * (n * 1.2 - 0.1) + pid * 0.2));
            rgb = rgb.map(x => x * (0.8 + grain * 0.3));
            const seam = sstep(0.03, 0.0, Math.min(pu, 1 - pu));
            rgb = rgb.map(x => x * (1 - seam * 0.6));
            return { c: rgb, h: 0.5 + grain * 0.15 - seam * 0.5, r: 0.88 + n * 0.1 };
        });
    };

    // ---------- Pintu & jendela berkisi (槅扇). UV 0..1 = satu daun pintu / jendela ----------
    T.lattice = function (o) {
        const age = o.age, door = o.kind !== 'window', dark = !!o.dark;
        const red = dark ? hex(0x3b2a20) : hex(0x7f2116), fade = dark ? hex(0x6a5d50) : hex(0x9b5847);
        const paperA = hex(0xb9aa88), hole = hex(0x0d0a08);
        const W = 256, H = door ? 768 : 384;
        return paint(W, H, (u, v) => {
            const aspect = H / W;
            const fw = 0.07, fy = fw / aspect;
            const n = fbm(u, v, 4, 4, 51), n2 = fbm(u, v * aspect, 32, 3, 53);
            let frame = u < fw || u > 1 - fw || v < fy || v > 1 - fy;
            let lat = false, panel = false, bar = false;
            const lt0 = door ? 0.42 : fy * 1.5, lt1 = 1 - fy * 1.5;
            if (!frame) {
                if (door && (Math.abs(v - 0.39) < fy * 0.6 || Math.abs(v - 0.06 / 1) < 0.0)) frame = true;
                else if (v > lt0 && v < lt1) {
                    lat = true;
                    // kisi kotak (方格) dengan jalusi diagonal kecil di tengah
                    const cu = (u - fw) / (1 - 2 * fw) * 4, cv = (v - lt0) / (lt1 - lt0) * (door ? 7 : 4);
                    const fu = cu - Math.floor(cu), fv = cv - Math.floor(cv);
                    const bw = 0.12;
                    bar = fu < bw || fu > 1 - bw || fv < bw * 0.9 || fv > 1 - bw * 0.9;
                    const dd = Math.abs(((fu + fv) % 1) - 0.5) < 0.05 || Math.abs(((fu - fv + 1) % 1) - 0.5) < 0.05;
                    if (!bar && dd && Math.abs(fu - 0.5) < 0.28 && Math.abs(fv - 0.5) < 0.28) bar = true;
                } else if (door && v < 0.36 && v > fy) panel = true;
                else frame = true;
            }
            let rgb, h, r = lerp(0.5, 0.82, age);
            const paint_ = mix3(red, fade, clamp01(age * (n * 1.3 - 0.2)));
            if (frame) { rgb = paint_; h = 1; }
            else if (bar) { rgb = paint_.map(x => x * 0.95); h = 0.82; }
            else if (lat) {
                // kertas jendela: utuh (krem, kusam) atau robek (gelap)
                const cid = hash2(Math.floor((u - fw) * 4 / (1 - 2 * fw) * 2), Math.floor(v * 14), 61);
                const torn = age * 0.9 > 0.3 && cid < age * 0.45;
                rgb = torn ? hole : paperA.map(x => x * (0.55 + n2 * 0.25) * (1 - age * 0.35));
                h = 0.2; r = 0.95;
            } else {
                // panel bawah timbul dengan bingkai dalam
                const pu = Math.min(u - fw, 1 - fw - u), pv = Math.min(v - fy, 0.36 - v);
                const inset = Math.min(pu, pv * aspect);
                h = 0.65 + sstep(0.02, 0.06, inset) * 0.25;
                rgb = paint_.map(x => x * (0.9 + sstep(0.02, 0.04, inset) * 0.1));
            }
            // kotoran & cat mengelupas
            const peel = age * sstep(0.66, 0.7, fbm(u, v, 5, 4, 57));
            if (peel > 0 && (frame || bar || panel)) { rgb = mix3(rgb, hex(0x5f554a).map(x => x * (0.8 + n2 * 0.4)), peel); r = lerp(r, 0.95, peel); }
            rgb = rgb.map(x => x * (1 - age * sstep(0.3, 0.0, v) * 0.35));
            return { c: rgb, h, r };
        });
    };

    // ---------- Cat balok (旋子彩画) : UV u 0..1 sepanjang satu bentang, v 0..1 tinggi balok ----------
    T.beam = function (o) {
        const age = o.age;
        const blue = hex(0x264a6e), green = hex(0x2f6b58), gold = hex(0xb08a3a), white = hex(0xd8d4c4), red = hex(0x7a2318);
        return paint(1024, 128, (u, v) => {
            const n = fbm(u * 8, v, 4, 4, 71), n2 = fbm(u * 8, v, 32, 3, 73);
            const vv = v * 2 - 1;
            let rgb, h = 0.6;
            const edge = Math.abs(vv) > 0.82;
            const center = Math.abs(u - 0.5) < 0.2;
            if (edge) rgb = green;
            else if (center) {
                // 枋心: panel tengah biru tua bergaris emas
                const d = Math.min(0.2 - Math.abs(u - 0.5), (0.82 - Math.abs(vv)) * 0.06);
                rgb = d < 0.006 ? gold : d < 0.012 ? white : blue.map(x => x * 0.85);
                if (d < 0.006) h = 0.7;
            } else {
                // ujung: lingkaran pusaran (旋子) hijau-biru bertepi putih
                const cu = ((u < 0.5 ? u : 1 - u) - 0.15) / 0.07, cv = vv * 1.6;
                const r = Math.hypot(cu, cv);
                const band = Math.floor(r * 3);
                rgb = r < 1.3 ? (band % 2 ? green : blue) : (Math.floor(u * 40) % 2 ? blue : green);
                const ring = Math.abs(r * 3 - Math.round(r * 3)) < 0.12;
                if (ring && r < 1.3) { rgb = white; h = 0.66; }
                if (r < 0.25) { rgb = gold; h = 0.7; }
                if (Math.abs(Math.abs(u - 0.5) - 0.2) < 0.004 || Math.abs((u < 0.5 ? u : 1 - u) - 0.045) < 0.004) rgb = gold;
            }
            // pudar, debu, mengelupas jadi kayu
            rgb = mix3(rgb, hex(0x8d8a80), age * 0.35 * (0.5 + n));
            const peel = age * sstep(0.62, 0.67, fbm(u * 8, v, 6, 4, 77));
            if (peel > 0) { rgb = mix3(rgb, hex(0x6a5e52).map(x => x * (0.8 + n2 * 0.4)), peel); h -= 0.15 * peel; }
            if (Math.abs(vv) > 0.95) { rgb = red; }
            return { c: rgb, h: h + n2 * 0.04, r: lerp(0.6, 0.88, age) };
        });
    };

    // ---------- Dougong & usuk bercat (biru-hijau pudar, tepi emas) ----------
    T.bracket = function (o) {
        const age = o.age;
        return paint(256, 256, (u, v) => {
            const n = fbm(u, v, 4, 4, 81), n2 = fbm(u, v, 24, 3, 83);
            const stripe = Math.floor(v * 4) % 2;
            let rgb = stripe ? hex(0x2f6658) : hex(0x2a4a6a);
            const edge = Math.abs(v * 4 - Math.round(v * 4)) < 0.05;
            if (edge) rgb = hex(0xc8c0a0);
            rgb = mix3(rgb, hex(0x7d7a70), age * 0.4 * (0.4 + n));
            let h = 0.6 + n2 * 0.05;
            const peel = age * sstep(0.6, 0.65, fbm(u, v, 6, 4, 87));
            if (peel > 0) { rgb = mix3(rgb, hex(0x5a5046).map(x => x * (0.8 + n2 * 0.4)), peel); h -= 0.2 * peel; }
            return { c: rgb.map(x => x * (0.9 + n2 * 0.2)), h, r: lerp(0.6, 0.9, age) };
        });
    };

    // ---------- Bata abu-abu (青砖). Ubin 1.2 m: 5 bata x 20 lapis ----------
    T.brick = function (o) {
        const age = o.age;
        return paint(512, 512, (u, v) => {
            const row = Math.floor(v * 20), rv = v * 20 - row;
            const off = row % 2 ? 0.5 : 0;
            const bu = u * 5 + off, col = Math.floor(bu), ru = bu - col;
            const id = hash2(mod(col, 5), row, 91), n = fbm(u, v, 8, 4, 93), n2 = fbm(u, v, 48, 3, 95);
            const mort = Math.min(ru * 0.24 / 0.012, (1 - ru) * 0.24 / 0.012, rv * 0.06 / 0.008, (1 - rv) * 0.06 / 0.008);
            const isM = mort < 1;
            let rgb, h, r = 0.9;
            if (isM) { rgb = hex(0x9a9890).map(x => x * (0.75 + n2 * 0.3)); h = 0.2 + n2 * 0.1; }
            else {
                rgb = mix3(hex(0x5c6062), hex(0x777a79), id).map(x => x * (0.88 + n2 * 0.18));
                if (id > 0.93) rgb = rgb.map(x => x * 0.7);            // bata gosong
                h = 0.7 + n2 * 0.15 - sstep(0.75, 1, n) * 0.25 * age; // terkikis
                // tepi bata aus
                h -= sstep(2.5, 1, mort) * 0.15;
            }
            // efloresensi putih & lumut di nat
            rgb = mix3(rgb, hex(0xc9c6bb), age * sstep(0.72, 0.85, fbm(u, v, 5, 4, 97)) * 0.45);
            if (isM) rgb = mix3(rgb, hex(0x45512a), age * sstep(0.5, 0.75, n) * 0.6);
            return { c: rgb, h, r };
        });
    };

    // ---------- Plester (merah oker kuil / putih kapur). UV v 0..1 = bawah..atas dinding ----------
    T.plaster = function (o) {
        const age = o.age, white = o.kind === 'white';
        const base = white ? hex(0xc4bdae) : hex(0x8a3426), fade = white ? hex(0xa9a597) : hex(0xa66a55);
        return paint(512, 512, (u, v) => {
            const n = fbm(u, v, 4, 5, 101), n2 = fbm(u, v, 32, 3, 103);
            let rgb = mix3(base, fade, clamp01(age * (n * 1.2 - 0.1)));
            rgb = rgb.map(x => x * (0.9 + n2 * 0.15));
            let h = 0.7 + n2 * 0.06, r = 0.92;
            // noda air dari atas (garis turun) & lembap di bawah
            const streak = age * sstep(0.5, 0.85, vnoise(u * 40, v * 2.2, 40, 107)) * sstep(0.2, 0.95, v);
            rgb = rgb.map(x => x * (1 - streak * 0.35));
            const damp = age * sstep(0.28, 0.0, v + (n - 0.5) * 0.12);
            rgb = mix3(rgb, rgb.map(x => x * 0.45), damp);
            rgb = mix3(rgb, hex(0x3e4a25), damp * sstep(0.45, 0.7, n2) * 0.7);
            // plester lepas menampakkan bata abu-abu
            const loss = age * sstep(0.68, 0.71, fbm(u, v, 5, 5, 109) + (v < 0.3 ? 0.06 : 0));
            if (loss > 0) {
                const row = Math.floor(v * 40), bu = u * 8 + (row % 2) * 0.5, ru = bu - Math.floor(bu), rv = v * 40 - row;
                const m = ru < 0.06 || rv < 0.1;
                const b = m ? hex(0x8c8a82) : hex(0x5f6264).map(x => x * (0.85 + hash2(Math.floor(bu), row, 3) * 0.25));
                rgb = mix3(rgb, b, loss);
                h = lerp(h, m ? 0.2 : 0.45, loss);
            }
            return { c: rgb, h, r };
        });
    };

    // ---------- Batu granit/kapur lapuk ----------
    T.stone = function (o) {
        const age = o.age, warm = o.kind === 'warm';
        return paint(512, 512, (u, v) => {
            const n = fbm(u, v, 4, 6, 111), n2 = fbm(u, v, 64, 2, 113), sp = hash2(Math.floor(u * 512), Math.floor(v * 512), 7);
            let rgb = mix3(warm ? hex(0x8f877a) : hex(0x7d7c78), warm ? hex(0xa59d8e) : hex(0x9a9993), n);
            if (sp > 0.93) rgb = rgb.map(x => x * 0.72); else if (sp < 0.05) rgb = rgb.map(x => Math.min(1, x * 1.18));
            let h = n * 0.6 + n2 * 0.3;
            // lubang lapuk
            const pit = sstep(0.12, 0.05, cell(u, v, 24, 117).d1) * age;
            h -= pit * 0.4; rgb = rgb.map(x => x * (1 - pit * 0.4));
            // kerak hitam & lichen & lumut
            rgb = rgb.map(x => x * (1 - age * sstep(0.55, 0.8, fbm(u, v, 3, 4, 119)) * 0.45));
            const li = age * sstep(0.7, 0.76, fbm(u, v, 12, 3, 121));
            rgb = mix3(rgb, hex(0xb9b28a), li * 0.6);
            const mo = age * sstep(0.66, 0.8, fbm(u, v, 6, 4, 123));
            rgb = mix3(rgb, hex(0x4b5a28).map(x => x * (0.7 + n2 * 0.6)), mo * 0.8);
            return { c: rgb, h: h + mo * n2 * 0.2, r: 0.88 + n2 * 0.1 - li * 0.05 };
        });
    };

    // ---------- Lantai batu (slab tak seragam). Ubin 2.4 m ----------
    T.pave = function (o) {
        const age = o.age;
        return paint(512, 512, (u, v) => {
            const row = Math.floor(v * 4), off = hash2(row, 0, 131) * 0.5;
            const pu = u * 4 + off, col = Math.floor(pu);
            const ru = pu - col, rv = v * 4 - row, id = hash2(mod(col, 4), row, 133);
            const n = fbm(u, v, 6, 5, 135), n2 = fbm(u, v, 48, 3, 137);
            const j = Math.min(ru, 1 - ru, rv, 1 - rv);
            const joint = j < 0.018;
            let rgb = mix3(hex(0x6f6e69), hex(0x8f8c84), id * 0.7 + n * 0.3).map(x => x * (0.88 + n2 * 0.2));
            let h = 0.7 + n2 * 0.12 - sstep(0.06, 0.0, j) * 0.2 + id * 0.05;
            // aus di tengah, retak
            const crack = sstep(0.04, 0.0, Math.abs(cell(u, v, 6, 139).d2 - cell(u, v, 6, 139).d1)) * (id > 0.7 ? 1 : 0) * age;
            rgb = rgb.map(x => x * (1 - crack * 0.6)); h -= crack * 0.3;
            if (joint) { rgb = age > 0.3 ? hex(0x3a4a20).map(x => x * (0.6 + n2 * 0.8)) : hex(0x4a4843); h = 0.1; }
            rgb = mix3(rgb, hex(0x4d5a2c), age * sstep(0.08, 0.0, j) * sstep(0.4, 0.7, n) * 0.7);
            rgb = rgb.map(x => x * (1 - age * sstep(0.6, 0.85, fbm(u, v, 3, 3, 141)) * 0.3));
            return { c: rgb, h, r: 0.86 + n2 * 0.1 };
        });
    };

    // ---------- Relief batu berukir (awan & teratai) untuk panel pagar / prasasti ----------
    T.carve = function (o) {
        const age = o.age;
        return paint(512, 256, (u, v) => {
            const n = fbm(u, v, 6, 5, 151), n2 = fbm(u, v, 48, 3, 153);
            const bx = Math.min(u, 1 - u) * 2, by = Math.min(v, 1 - v);
            const border = bx < 0.06 || by < 0.1;
            let h = border ? 0.9 : 0.35;
            if (!border) {
                // awan bergulung (如意云): spiral di sel-sel
                const cu = u * 3, cv = v * 1.5, ix = Math.floor(cu), iy = Math.floor(cv);
                const fx = cu - ix - 0.5, fy = cv - iy - 0.5, r = Math.hypot(fx, fy * 2), a = Math.atan2(fy * 2, fx);
                const sp = Math.sin(a + r * 18 + hash2(ix, iy, 5) * 6);
                h += sstep(0.3, 0.7, sp) * sstep(0.48, 0.3, r) * 0.45;
                const bead = Math.abs(bx - 0.09) < 0.012 || Math.abs(by - 0.14) < 0.02;
                if (bead) h = 0.75;
            }
            h += n2 * 0.1 - sstep(0.7, 0.9, n) * 0.25 * age;
            let rgb = mix3(hex(0x8a8780), hex(0xa29f96), n).map(x => x * (0.75 + h * 0.3));
            rgb = mix3(rgb, hex(0x485529), age * sstep(0.62, 0.78, fbm(u, v, 5, 4, 157) + (0.4 - h) * 0.4) * 0.7);
            rgb = rgb.map(x => x * (1 - age * sstep(0.5, 0.0, h) * 0.3));
            return { c: rgb, h, r: 0.9 };
        });
    };

    // ---------- Perunggu (logam gelap + patina hijau di cekungan) ----------
    T.bronze = function (o) {
        const age = o.age;
        return paint(512, 512, (u, v) => {
            const n = fbm(u, v, 6, 5, 161), n2 = fbm(u, v, 48, 3, 163);
            // pita ornamen 回纹 (meander) di tengah
            let h = 0.5 + n2 * 0.06;
            if (v > 0.55 && v < 0.75) {
                const gx = u * 48, gy = (v - 0.55) / 0.2 * 4, ix = Math.floor(gx), iy = Math.floor(gy);
                const fx = gx - ix, fy = gy - iy, k = (ix + iy) % 4;
                const line = (k === 0 && fy < 0.25) || (k === 1 && fx > 0.75) || (k === 2 && fy > 0.75) || (k === 3 && fx < 0.25);
                h += line ? 0.25 : 0;
            }
            if (Math.abs(v - 0.53) < 0.01 || Math.abs(v - 0.77) < 0.01) h += 0.3;
            const metal = mix3(hex(0x2e2418), hex(0x5a4128), n).map(x => x * (0.8 + n2 * 0.35));
            const pat = clamp01(age * sstep(0.6, 0.78, n * 0.8 + (0.62 - h) * 0.9 + n2 * 0.15));
            const patC = mix3(hex(0x44594f), hex(0x6a8174), n2).map(x => x * (0.75 + n * 0.3));
            const rgb = mix3(metal, patC, pat);
            return { c: rgb, h, r: lerp(0.38, 0.85, pat), m: 1 - pat };
        });
    };

    // ---------- Kertas lampion merah (dengan rusuk & aksara 福) ----------
    T.paper = function (o) {
        const age = o.age;
        const p = paint(512, 256, (u, v) => {
            const n = fbm(u, v, 6, 4, 171), n2 = fbm(u, v, 40, 3, 173);
            const rib = Math.abs(v * 12 - Math.round(v * 12)) < 0.06;
            let rgb = mix3(hex(0xb2261b), hex(0x8a3a2a), age * n).map(x => x * (0.85 + n2 * 0.25));
            if (rib) rgb = rgb.map(x => x * 0.55);
            rgb = rgb.map(x => x * (1 - age * sstep(0.6, 0.8, fbm(u, v, 4, 3, 177)) * 0.4));
            return { c: rgb, h: rib ? 0.8 : 0.5 + n2 * 0.08, r: 0.8 };
        });
        // aksara emas di dua sisi
        const c = putCanvas(p.w, p.h, p.col), x = c.getContext('2d');
        x.fillStyle = age > 0.5 ? '#c9a24a' : '#f2c45a';
        x.font = 'bold 130px "KaiTi","STKaiti","SimSun","Microsoft YaHei",serif';
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(o.text || '福', 128, 132); x.fillText(o.text || '福', 384, 132);
        const em = canvas(p.w, p.h), ex = em.getContext('2d');
        ex.drawImage(c, 0, 0);
        ex.globalCompositeOperation = 'multiply'; ex.fillStyle = '#ffb070'; ex.fillRect(0, 0, p.w, p.h);
        const map = toTex(c, true), emissiveMap = toTex(em, true);
        const normalMap = toTex(putCanvas(p.w, p.h, heightToNormal(p.H, p.w, p.h, 3)), false);
        const rd = downsample(p.R, p.w, p.h, 4);
        return { map, normalMap, rough: toTex(putCanvas(rd.w, rd.h, rd.data), false), emissiveMap };
    };

    // ---------- Papan nama (匾额) hitam berbingkai emas dengan aksara ----------
    T.plaque = function (o) {
        const age = o.age, txt = o.text || '古寺';
        const vertical = !!o.vertical;
        const W = vertical ? 256 : 512, H = vertical ? 512 : 256;
        const p = paint(W, H, (u, v) => {
            const n = fbm(u, v, 6, 4, 181), n2 = fbm(u, v, 40, 3, 183);
            const b = Math.min(u, 1 - u, (v < 0.5 ? v : 1 - v) * H / W) * (vertical ? W / H : 1);
            const bm = Math.min(u * W, (1 - u) * W, v * H, (1 - v) * H) / Math.min(W, H);
            let rgb, h;
            if (bm < 0.07) { rgb = mix3(hex(0xa8822e), hex(0x5f4a2a), age * n); h = 0.9 - (bm < 0.03 ? 0.2 : 0); }
            else if (bm < 0.1) { rgb = hex(0x2a6250); h = 0.6; }
            else { rgb = mix3(hex(0x16130f), hex(0x3d3a33), age * sstep(0.4, 0.9, n)); h = 0.5; }
            rgb = rgb.map(x => x * (0.9 + n2 * 0.2));
            return { c: rgb, h, r: lerp(0.4, 0.8, age), m: bm < 0.07 ? 0.6 : 0 };
        });
        const c = putCanvas(W, H, p.col), x = c.getContext('2d');
        x.fillStyle = age > 0.5 ? '#b89340' : '#e8c060';
        x.textAlign = 'center'; x.textBaseline = 'middle';
        const chars = Array.from(txt);
        if (vertical) {
            const fs = Math.min(150, 380 / chars.length);
            x.font = `bold ${fs}px "KaiTi","STKaiti","SimSun","Microsoft YaHei",serif`;
            chars.forEach((ch, i) => x.fillText(ch, W / 2, H / 2 + (i - (chars.length - 1) / 2) * fs * 1.05));
        } else {
            const fs = Math.min(150, 400 / chars.length);
            x.font = `bold ${fs}px "KaiTi","STKaiti","SimSun","Microsoft YaHei",serif`;
            chars.forEach((ch, i) => x.fillText(ch, W / 2 + (i - (chars.length - 1) / 2) * fs * 1.05, H / 2 + 6));
        }
        // tinggi aksara timbul dari kanal merah teks
        const d = x.getImageData(0, 0, W, H).data;
        for (let i = 0; i < W * H; i++) if (d[i * 4] > 150 && d[i * 4 + 2] < 140) p.H[i] = Math.max(p.H[i], 0.75);
        return {
            map: toTex(c, true, false),
            normalMap: toTex(putCanvas(W, H, heightToNormal(p.H, W, H, 4, false)), false, false),
            rough: (() => { const rd = downsample(p.R, W, H, 2); return toTex(putCanvas(rd.w, rd.h, rd.data), false, false); })()
        };
    };

    // ---------- Prasasti batu dengan aksara terukir ----------
    T.stele = function (o) {
        const age = o.age;
        const W = 256, H = 512;
        const base = T.stone({ age, kind: 'warm' });
        const c = canvas(W, H), x = c.getContext('2d');
        x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
        x.fillStyle = '#fff';
        x.font = '30px "KaiTi","STKaiti","SimSun","Microsoft YaHei",serif';
        x.textAlign = 'center'; x.textBaseline = 'middle';
        const POOL = '天地玄黄宇宙洪荒日月盈昃辰宿列张寒来暑往秋收冬藏闰余成岁律吕调阳云腾致雨露结为霜金生丽水玉出昆冈剑号巨阙珠称夜光果珍李柰菜重芥姜海咸河淡鳞潜羽翔龙师火帝鸟官人皇';
        const r = rng(o.seed || 7);
        for (let col = 0; col < 6; col++) for (let row = 0; row < 12; row++) {
            if (r() < 0.06 * age) continue;
            x.fillText(POOL[Math.floor(r() * POOL.length)], W - 40 - col * 35, 70 + row * 32);
        }
        x.font = 'bold 44px "KaiTi","STKaiti","SimSun",serif';
        x.fillText('功', W / 2, 30); // judul kecil di atas
        const td = x.getImageData(0, 0, W, H).data;
        // gabungkan dengan tekstur batu (sampel ulang 512 -> 256x512)
        const col = new Uint8ClampedArray(W * H * 4), Hh = new Float32Array(W * H), R = new Uint8ClampedArray(W * H * 4);
        for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
            const s = (y % 512) * 512 + (xx * 2 % 512), i = y * W + xx, t = td[i * 4] / 255;
            const bx = Math.min(xx, W - 1 - xx) / W, by = Math.min(y, H - 1 - y) / H;
            const frame = bx < 0.06 || by < 0.035;
            for (let k = 0; k < 3; k++) col[i * 4 + k] = base.col[s * 4 + k] * (1 - t * 0.55) * (frame ? 1.05 : 1);
            col[i * 4 + 3] = 255;
            Hh[i] = base.H[s] - t * 0.5 + (frame ? 0.25 : 0);
            R[i * 4] = 255; R[i * 4 + 1] = base.R[s * 4 + 1]; R[i * 4 + 2] = 0; R[i * 4 + 3] = 255;
        }
        return finish({ w: W, h: H, col, H: Hh, R }, { wrap: false, normal: 5 });
    };

    // ---------- Pintu gerbang besar merah berpaku perunggu ----------
    T.gateDoor = function (o) {
        const age = o.age;
        const red = T.woodRed({ age });
        return paint(256, 512, (u, v, px, py) => {
            const s = (py % 512) * 512 + ((px * 2) % 512);
            let rgb = [red.col[s * 4] / 255, red.col[s * 4 + 1] / 255, red.col[s * 4 + 2] / 255];
            let h = red.H[s], r = red.R[s * 4 + 1] / 255, m = 0;
            // paku 9 x 9 (门钉)
            const gu = (u - 0.1) / 0.8 * 9, gv = (v - 0.08) / 0.84 * 9;
            if (gu > 0 && gu < 9 && gv > 0 && gv < 9) {
                const d = Math.hypot(gu - Math.floor(gu) - 0.5, (gv - Math.floor(gv) - 0.5));
                if (d < 0.28) {
                    const k = Math.sqrt(1 - (d / 0.28) ** 2);
                    const pat = age * sstep(0.4, 0.7, fbm(u, v, 12, 3, 191));
                    rgb = mix3(mix3(hex(0x8a6a2a), hex(0xd0a848), k), hex(0x4f7d68), pat);
                    h = 0.6 + k * 0.4; r = lerp(0.35, 0.8, pat); m = 1 - pat;
                }
            }
            return { c: rgb, h, r, m };
        });
    };

    // ---------- Kulit pinus (lempeng bersisik) ----------
    T.bark = function (o) {
        return paint(256, 512, (u, v) => {
            const c = cell(u, v * 0.5, 6, 201), n = fbm(u, v, 8, 4, 203);
            const plate = sstep(0.0, 0.18, c.d2 - c.d1);
            const rgb = mix3(hex(0x2e231c), mix3(hex(0x6b5442), hex(0x8a7a68), c.id), plate).map(x => x * (0.8 + n * 0.4));
            return { c: mix3(rgb, hex(0x4a5a2a), sstep(0.7, 0.85, fbm(u, v, 4, 3, 207)) * 0.5), h: plate * 0.8 + n * 0.2, r: 0.95 };
        });
    };

    // ---------- Kartu daun jarum pinus (alpha) ----------
    T.needles = function () {
        const W = 256, c = canvas(W, W), x = c.getContext('2d');
        const r = rng(211);
        x.clearRect(0, 0, W, W);
        // ranting
        x.strokeStyle = '#3a2b1f'; x.lineWidth = 3;
        x.beginPath(); x.moveTo(W * 0.5, W * 0.98); x.quadraticCurveTo(W * 0.45, W * 0.5, W * 0.52, W * 0.1); x.stroke();
        for (let i = 0; i < 900; i++) {
            const t = r(), bx = W * (0.5 - 0.05 * Math.sin(t * 3)), by = W * (0.98 - t * 0.88);
            const a = (r() - 0.5) * 2.6 + (r() < 0.5 ? -1 : 1) * 0.6 - Math.PI / 2;
            const L = W * (0.12 + r() * 0.14) * (1 - Math.abs(t - 0.5) * 0.9);
            const g = 60 + r() * 60;
            x.strokeStyle = `rgba(${g * 0.45 | 0},${g | 0},${g * 0.5 | 0},${0.75 + r() * 0.25})`;
            x.lineWidth = 1.1;
            x.beginPath(); x.moveTo(bx, by); x.lineTo(bx + Math.cos(a) * L, by + Math.sin(a) * L); x.stroke();
        }
        const map = toTex(c, true, false);
        return { map, alpha: true };
    };

    // ---------- Batang bambu ----------
    T.culm = function (o) {
        const age = o.age;
        return paint(128, 512, (u, v) => {
            const n = fbm(u, v, 4, 4, 221), n2 = fbm(u * 4, v * 0.25, 32, 3, 223);
            const node = Math.abs(v * 2 - Math.round(v * 2)) < 0.012;
            let rgb = mix3(hex(0x4e7a32), hex(0x9a9a52), clamp01(age * n * 1.2 + v * 0.1)).map(x => x * (0.85 + n2 * 0.25));
            rgb = mix3(rgb, hex(0x3a3a2a), age * sstep(0.75, 0.85, fbm(u, v, 10, 3, 227)) * 0.6);
            if (node) rgb = rgb.map(x => x * 0.7);
            return { c: rgb, h: node ? 1 : 0.5 + n2 * 0.1, r: 0.55 };
        });
    };

    // ---------- Kartu daun bambu (alpha) ----------
    T.bambooLeaf = function () {
        const W = 256, c = canvas(W, W), x = c.getContext('2d');
        const r = rng(231);
        x.clearRect(0, 0, W, W);
        x.strokeStyle = '#4a5a2a'; x.lineWidth = 2;
        x.beginPath(); x.moveTo(W * 0.1, W * 0.9); x.quadraticCurveTo(W * 0.5, W * 0.55, W * 0.9, W * 0.15); x.stroke();
        for (let i = 0; i < 26; i++) {
            const t = 0.1 + r() * 0.85;
            const bx = W * (0.1 + 0.8 * t), by = W * (0.9 - 0.75 * t - 0.08 * Math.sin(t * 3));
            const a = -Math.PI / 2 + (r() - 0.5) * 2.8, L = W * (0.18 + r() * 0.12), w = L * 0.13;
            const g = 70 + r() * 70;
            x.fillStyle = `rgb(${g * 0.5 | 0},${g | 0},${g * 0.35 | 0})`;
            x.save(); x.translate(bx, by); x.rotate(a);
            x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(w, L * 0.4, 0, L); x.quadraticCurveTo(-w, L * 0.4, 0, 0); x.fill();
            x.restore();
        }
        return { map: toTex(c, true, false), alpha: true };
    };

    // ---------- Besi tempa (paku keling, pita, ujung senjata) ----------
    T.iron = function (o) {
        const age = o.age;
        return paint(256, 256, (u, v) => {
            const n = fbm(u, v, 6, 5, 241), n2 = fbm(u, v, 40, 3, 243);
            let rgb = mix3(hex(0x1c1d1f), hex(0x3a3b3d), n).map(x => x * (0.85 + n2 * 0.3));
            const rust = age * sstep(0.5, 0.75, n * 0.7 + n2 * 0.4);
            rgb = mix3(rgb, mix3(hex(0x5a2e16), hex(0x8a4a22), n2), rust);
            return { c: rgb, h: 0.5 + n2 * 0.15 + rust * 0.1, r: lerp(0.45, 0.95, rust), m: 1 - rust };
        });
    };

    // ---------- Gentong keramik berglasir. UV v 0..1 = dasar..bibir (lathe norm) ----------
    T.glaze = function (o) {
        const age = o.age;
        return paint(512, 256, (u, v) => {
            const n = fbm(u, v, 6, 4, 251), n2 = fbm(u, v, 48, 3, 253);
            // batas glasir bergelombang dengan tetesan ke bawah
            const drip = Math.pow(vnoise(u * 40, 0.5, 40, 257), 3) * 0.14;
            const edge = 0.24 - drip + (n - 0.5) * 0.04;
            const glazed = sstep(edge - 0.01, edge + 0.01, v);
            const clay = mix3(hex(0x7a5a3e), hex(0x9a7a5a), n).map(x => x * (0.85 + n2 * 0.25));
            let gl = mix3(hex(0x1a120c), hex(0x4a2a14), sstep(0.3, 0.9, n + (v - 0.5) * 0.3)).map(x => x * (0.9 + n2 * 0.15));
            let rgb = mix3(clay, gl, glazed);
            // kapur air & lumut di bagian bawah, noda debu di atas
            const dirt = age * sstep(0.55, 0.8, fbm(u, v, 5, 4, 259)) * (1 - v * 0.6);
            rgb = mix3(rgb, mix3(hex(0x8a8a78), hex(0x4d5a2a), sstep(0.5, 0.2, v)), dirt * 0.55);
            return { c: rgb, h: 0.5 + glazed * 0.05 + n2 * 0.05, r: lerp(0.9, lerp(0.22, 0.6, dirt), glazed) };
        });
    };

    // ---------- Kain tenun (biru nila / merah / rami), pudar & bernoda ----------
    T.cloth = function (o) {
        const age = o.age;
        const base = o.kind === 'red' ? hex(0x7a1c14) : o.kind === 'hemp' ? hex(0x8a7a5e) : hex(0x1f2f4a);
        return paint(256, 256, (u, v) => {
            const n = fbm(u, v, 4, 4, 261), n2 = fbm(u, v, 32, 3, 263);
            const weave = (Math.sin(u * Math.PI * 160) * Math.sin(v * Math.PI * 160)) * 0.5 + 0.5;
            let rgb = mix3(base, mix3(base, hex(0x9a9486), 0.45), age * sstep(0.3, 0.8, n)).map(x => x * (0.88 + weave * 0.12 + n2 * 0.1));
            const stain = age * sstep(0.62, 0.8, fbm(u, v, 6, 4, 267));
            rgb = mix3(rgb, hex(0x3a3328), stain * 0.5);
            return { c: rgb, h: 0.5 + weave * 0.08, r: 0.95 };
        });
    };

    // ---------- Panji / bendera kedai (酒旗): kain berbingkai dengan aksara ----------
    T.banner = function (o) {
        const age = o.age, txt = o.text || '酒';
        const W = 256, H = 512;
        const bg = o.kind === 'red' ? hex(0x7e1e16) : hex(0xb8a77e);
        const p = paint(W, H, (u, v) => {
            const n = fbm(u, v, 4, 4, 271), n2 = fbm(u, v, 40, 3, 273);
            const bm = Math.min(u, 1 - u, (v) * H / W, (1 - v) * H / W);
            let rgb = bm < 0.09 ? (o.kind === 'red' ? hex(0x1c1a18) : hex(0x6a1a14)) : bg;
            rgb = mix3(rgb, hex(0x5a5040), age * sstep(0.45, 0.85, n) * 0.6).map(x => x * (0.86 + n2 * 0.2));
            // ujung bawah robek / berumbai
            const fray = age * sstep(0.06, 0.0, v - vnoise(u * 30, 1, 30, 277) * 0.06);
            return { c: rgb, h: 0.5, r: 0.95, a: fray > 0.5 ? 0 : 1 };
        });
        const c = putCanvas(W, H, p.col), x = c.getContext('2d');
        x.globalAlpha = age > 0.5 ? 0.82 : 0.95;
        x.fillStyle = o.kind === 'red' ? '#d8b25a' : '#1a1612';
        x.textAlign = 'center'; x.textBaseline = 'middle';
        const chars = Array.from(txt), fs = Math.min(200, 400 / chars.length);
        x.font = `bold ${fs}px "KaiTi","STKaiti","SimSun","Microsoft YaHei",serif`;
        chars.forEach((ch, i) => x.fillText(ch, W / 2, H / 2 + (i - (chars.length - 1) / 2) * fs * 1.05));
        return {
            map: toTex(c, true, false),
            normalMap: toTex(putCanvas(W, H, heightToNormal(p.H, W, H, 3, false)), false, false),
            rough: (() => { const rd = downsample(p.R, W, H, 2); return toTex(putCanvas(rd.w, rd.h, rd.data), false, false); })()
        };
    };

    /* ======================= MATERIAL ======================= */
    const cache = new Map();
    function texSet(key, recipe, opts) {
        if (cache.has(key)) return cache.get(key);
        const out = recipe.raw ? recipe.fn(opts) : (() => {
            const p = recipe.fn(opts);
            return p.map ? p : finish(p, recipe.finish);
        })();
        cache.set(key, out);
        return out;
    }

    // Kunci material -> resep. Nama tetap dipakai runtime (china-kit-runtime.js) untuk berbagi tekstur.
    const RECIPES = {
        tileOld: { fn: () => T.tile({ age: 1 }), m: { roughness: 1 } },
        tileClean: { fn: () => T.tile({ age: 0.25 }), m: { roughness: 1 } },
        tileGold: { fn: () => T.tile({ age: 0.5, kind: 'gold' }), m: { roughness: 1 } },
        tileGreen: { fn: () => T.tile({ age: 0.7, kind: 'green' }), m: { roughness: 1 } },
        woodRedOld: { fn: () => T.woodRed({ age: 1 }) },
        woodRed: { fn: () => T.woodRed({ age: 0.2 }) },
        woodDark: { fn: () => T.woodDark({ age: 0.8 }) },
        latticeOld: { fn: () => T.lattice({ age: 1 }), finish: { wrap: false } },
        lattice: { fn: () => T.lattice({ age: 0.2 }), finish: { wrap: false } },
        latticeDark: { fn: () => T.lattice({ age: 0.8, dark: true }), finish: { wrap: false } },
        windowOld: { fn: () => T.lattice({ age: 1, kind: 'window' }), finish: { wrap: false } },
        window: { fn: () => T.lattice({ age: 0.2, kind: 'window' }), finish: { wrap: false } },
        windowDark: { fn: () => T.lattice({ age: 0.8, kind: 'window', dark: true }), finish: { wrap: false } },
        beamOld: { fn: () => T.beam({ age: 1 }), finish: { wrap: false } },
        beam: { fn: () => T.beam({ age: 0.15 }), finish: { wrap: false } },
        bracketOld: { fn: () => T.bracket({ age: 1 }) },
        bracket: { fn: () => T.bracket({ age: 0.15 }) },
        brickOld: { fn: () => T.brick({ age: 1 }) },
        brick: { fn: () => T.brick({ age: 0.3 }) },
        plasterRedOld: { fn: () => T.plaster({ age: 1 }) },
        plasterRed: { fn: () => T.plaster({ age: 0.25 }) },
        plasterWhiteOld: { fn: () => T.plaster({ age: 1, kind: 'white' }) },
        stoneOld: { fn: () => T.stone({ age: 1 }) },
        stone: { fn: () => T.stone({ age: 0.25 }) },
        stoneWarm: { fn: () => T.stone({ age: 0.7, kind: 'warm' }) },
        paveOld: { fn: () => T.pave({ age: 1 }) },
        pave: { fn: () => T.pave({ age: 0.3 }) },
        carveOld: { fn: () => T.carve({ age: 1 }), finish: { wrap: false } },
        carve: { fn: () => T.carve({ age: 0.2 }), finish: { wrap: false } },
        bronzeOld: { fn: () => T.bronze({ age: 1 }), m: { metalness: 1 } },
        bronze: { fn: () => T.bronze({ age: 0.35 }), m: { metalness: 1 } },
        paperOld: { raw: true, fn: () => T.paper({ age: 1 }), m: { emissive: 0xffffff, emissiveIntensity: 0.35, night: 'sign' } },
        paper: { raw: true, fn: () => T.paper({ age: 0.1 }), m: { emissive: 0xffffff, emissiveIntensity: 0.35, night: 'sign' } },
        gateDoorOld: { fn: () => T.gateDoor({ age: 1 }), finish: { wrap: false } },
        gateDoor: { fn: () => T.gateDoor({ age: 0.2 }), finish: { wrap: false } },
        bark: { fn: () => T.bark({}) },
        needles: { raw: true, fn: () => T.needles(), m: { alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8, noShadowSide: true } },
        culm: { fn: () => T.culm({ age: 0.5 }) },
        bambooLeaf: { raw: true, fn: () => T.bambooLeaf(), m: { alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7 } },
        steleOld: { raw: true, fn: () => T.stele({ age: 1, seed: 3 }) },
        ironOld: { fn: () => T.iron({ age: 1 }), m: { metalness: 1 } },
        iron: { fn: () => T.iron({ age: 0.2 }), m: { metalness: 1 } },
        jarOld: { fn: () => T.glaze({ age: 1 }), finish: { wrap: false } },
        clothIndigoOld: { fn: () => T.cloth({ age: 1 }), m: { double: true } },
        clothRedOld: { fn: () => T.cloth({ age: 1, kind: 'red' }), m: { double: true } },
        clothHempOld: { fn: () => T.cloth({ age: 1, kind: 'hemp' }), m: { double: true } }
    };

    function foliageCompile(sh) {
        sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
            '#include <normal_fragment_begin>
#ifdef DOUBLE_SIDED
normal *= faceDirection;
#endif
');
    }

    const matCache = new Map();
    // Material plakat / lampion berteks dibuat per teks
    function material(key, opt = {}) {
        let mk = key, recipe = RECIPES[key], params = null;
        if (!recipe && key.startsWith('plaque:')) {
            const [, age, text, vert] = key.split(':');
            recipe = { raw: true, fn: () => T.plaque({ age: +age, text, vertical: vert === 'v' }) };
        }
        if (!recipe && key.startsWith('lantern:')) {
            const [, age, text] = key.split(':');
            recipe = { raw: true, fn: () => T.paper({ age: +age, text }), m: { emissive: 0xffffff, emissiveIntensity: 0.35, night: 'sign' } };
        }
        if (!recipe && key.startsWith('banner:')) {
            const [, age, text, kind] = key.split(':');
            recipe = { raw: true, fn: () => T.banner({ age: +age, text, kind }), m: { alphaTest: 0.5, double: true } };
        }
        if (!recipe) throw new Error('Material China Kit tidak dikenal: ' + key);
        if (matCache.has(mk)) return matCache.get(mk);
        const t = texSet(mk, recipe, params);
        const m = recipe.m || {};
        const mat = new THREE.MeshStandardMaterial({
            color: 0xffffff, map: t.map, normalMap: t.normalMap || null,
            roughness: m.roughness !== undefined ? m.roughness : 1, metalness: m.metalness || 0,
            vertexColors: true
        });
        if (t.rough) { mat.roughnessMap = t.rough; mat.metalnessMap = t.rough; }
        if (t.emissiveMap) { mat.emissiveMap = t.emissiveMap; mat.emissive = new THREE.Color(m.emissive || 0xffffff); mat.emissiveIntensity = m.emissiveIntensity || 0.3; }
        if (m.alphaTest) { mat.alphaTest = m.alphaTest; mat.side = THREE.DoubleSide; }
        if (m.metalness === undefined && m.roughness !== undefined && !t.rough) mat.roughness = m.roughness;
        if (m.double) mat.side = THREE.DoubleSide;
        if (mat.normalMap) mat.normalScale = new THREE.Vector2(1, 1);
        mat.name = 'cn_' + mk.replace(/[^a-z0-9]+/gi, '_');
        // Tanda untuk runtime: tekstur dibagi pakai antar aset, lampion menyala malam (city-kit-runtime)
        mat.userData = { cn: { key: mk } };
        if (m.night) mat.userData.cv = { night: m.night };
        // Daun/kelopak (kartu alfa dua sisi): goyang angin di Studio (city-kit-runtime) dan normal tidak dibalik
        // di sisi belakang supaya tajuk diterangi seperti volume (china-kit-runtime menambal hal yang sama)
        if (m.foliage) {
            mat.userData.cn.foliage = true;
            if (m.sway) mat.userData.cv = { shader: 'leaf', amp: m.sway, flutter: true };
            mat.onBeforeCompile = foliageCompile;
        }
        matCache.set(mk, mat);
        return mat;
    }

    window.ChinaTex = {
        material, fbm, vnoise, hash2, rng, sstep, clamp01, lerp, T, RECIPES, foliageCompile,
        util: { paint, finish, canvas, toTex, putCanvas, heightToNormal, downsample, hex, mix3, cell, fbm, vnoise, hash2, rng, sstep, clamp01, lerp }
    };
})();
