/**
 * Pandora - Tekstur & Bentuk Kain Jubah (prosedural)
 * Membuat lapisan kain untuk js/character/cloth-cape.js:
 *  - base   : warna kain. 'worn' = kain usang prosedural (tenun twill, serat, lipatan,
 *             jahitan, tambalan, pudar, noda, lumpur & debu di bagian bawah)
 *  - height : relief tenun/jahitan/lipatan -> normal map (kain terlihat bertekstur saat kena cahaya)
 *  - paint  : lukisan pengguna di atas kain
 *  - shape  : bentuk potongan (Sobek Alami: rumbai tak rata, lubang, tepi compang-camping, benang terurai)
 *  - cuts   : potongan manual dari kuas Hapus
 *  - out    : hasil akhir (warna + alpha). Piksel transparan = kain tidak ada.
 * Semua prosedural dari seed, jadi yang tersimpan di config hanya angka + coretan pengguna.
 */
(function () {
    'use strict';

    const W = 512;
    const H = 512; // ukuran pangkat dua: mipmap aman di WebGL1/mobile, tidak berkilau dari jauh

    function rng(seed) {
        let a = (seed >>> 0) || 1;
        return function () {
            a |= 0; a = (a + 0x6D2B79F5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function noise1D(r, n) {
        const vals = [];
        for (let i = 0; i < n + 2; i++) vals.push(r());
        return (x) => {
            x = Math.max(0, Math.min(1, x)) * n;
            const i = Math.floor(x), f = x - i;
            const t = f * f * (3 - 2 * f);
            return vals[i] + (vals[i + 1] - vals[i]) * t;
        };
    }

    function fbm1D(r) {
        const a = noise1D(r, 4), b = noise1D(r, 9), c = noise1D(r, 23), d = noise1D(r, 53);
        return (x) => a(x) * 0.5 + b(x) * 0.26 + c(x) * 0.15 + d(x) * 0.09;
    }

    function makeCanvas(w = W, h = H) {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        return c;
    }

    function hexToRgb(hex) {
        const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
        const n = m ? parseInt(m[1], 16) : 0x2b2a2c;
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }

    function rgba(rgb, f, a) {
        const c = rgb.map(v => Math.max(0, Math.min(255, Math.round(v * f))));
        return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    }

    // =====================================================================
    // BASE: kain polos (mode lama) & kain usang prosedural
    // =====================================================================
    function paintPlain(ctx, color) {
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = color || '#8b1e2d';
        ctx.fillRect(0, 0, W, H);
        const g = ctx.createLinearGradient(0, 0, W, 0);
        for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, i % 2 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.05)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(0, H - 20, W, 20);
        ctx.fillRect(0, 0, W, 16);
    }

    function twillPattern(ctx, on, off) {
        const p = makeCanvas(4, 4);
        const pc = p.getContext('2d');
        for (let y = 0; y < 4; y++) {
            for (let x = 0; x < 4; x++) {
                pc.fillStyle = ((x + y) % 4) < 2 ? on : off;
                pc.fillRect(x, y, 1, 1);
            }
        }
        return ctx.createPattern(p, 'repeat');
    }

    function softBlob(ctx, x, y, rad, color) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, color);
        g.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
    }

    function stitchLine(c, h, pts, rgb) {
        // Jahitan: alur gelap + tusukan benang terang tiap ~9px, relief di peta tinggi
        c.save(); h.save();
        c.lineCap = h.lineCap = 'round';
        c.strokeStyle = 'rgba(0,0,0,0.38)'; c.lineWidth = 2.6;
        h.strokeStyle = 'rgba(0,0,0,0.6)'; h.lineWidth = 2;
        [c, h].forEach(ctx => { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke(); });
        c.strokeStyle = 'rgba(255,255,255,0.06)'; c.lineWidth = 1;
        c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0] + 1.6, p[1]) : c.moveTo(p[0] + 1.6, p[1])); c.stroke();
        h.strokeStyle = 'rgba(255,255,255,0.45)'; h.lineWidth = 1.4;
        for (let i = 1; i < pts.length; i++) {
            const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
            const len = Math.hypot(x1 - x0, y1 - y0) || 1;
            const nxv = -(y1 - y0) / len, nyv = (x1 - x0) / len;
            for (let d = 0; d < len; d += 9) {
                const x = x0 + (x1 - x0) * d / len, y = y0 + (y1 - y0) * d / len;
                c.strokeStyle = rgba(rgb.map(v => v + 90), 1, 0.22);
                c.lineWidth = 1.3;
                c.beginPath(); c.moveTo(x - nxv * 3, y - nyv * 3); c.lineTo(x + nxv * 3, y + nyv * 3); c.stroke();
                h.beginPath(); h.moveTo(x - nxv * 3, y - nyv * 3); h.lineTo(x + nxv * 3, y + nyv * 3); h.stroke();
            }
        }
        c.restore(); h.restore();
    }

    /**
     * Noise 2D organik (fbm): beberapa oktaf noise acak resolusi rendah yang diperbesar & diburamkan.
     * Hasil: kanvas abu-abu W x H tanpa pola garis/blok.
     */
    function noiseCanvas(r, octaves) {
        const out = makeCanvas();
        const o = out.getContext('2d');
        o.fillStyle = '#808080';
        o.fillRect(0, 0, W, H);
        octaves.forEach(([gw, gh, blur, alpha]) => {
            const small = makeCanvas(gw, gh);
            const sc = small.getContext('2d');
            const img = sc.createImageData(gw, gh);
            for (let i = 0; i < gw * gh; i++) {
                const v = Math.floor(r() * 255);
                img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
                img.data[i * 4 + 3] = 255;
            }
            sc.putImageData(img, 0, 0);
            o.save();
            o.globalAlpha = alpha;
            o.imageSmoothingEnabled = true;
            o.imageSmoothingQuality = 'high';
            o.filter = `blur(${blur}px)`;
            // diperbesar melebihi tepi supaya blur tidak menggelapkan pinggir
            o.drawImage(small, -blur * 2, -blur * 2, W + blur * 4, H + blur * 4);
            o.restore();
        });
        return out;
    }

    /** Ubah kanvas abu-abu menjadi masker alpha (terang = pekat), dengan kontras. */
    function noiseToAlpha(src, contrast, bias) {
        const ctx = src.getContext('2d');
        const img = ctx.getImageData(0, 0, W, H);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
            const v = Math.max(0, Math.min(1, (d[i] / 255 - 0.5) * contrast + 0.5 + bias));
            d[i] = d[i + 1] = d[i + 2] = 255;
            d[i + 3] = v * 255;
        }
        const out = makeCanvas();
        out.getContext('2d').putImageData(img, 0, 0);
        return out;
    }

    function tinted(mask, color) {
        const out = makeCanvas();
        const o = out.getContext('2d');
        o.drawImage(mask, 0, 0);
        o.globalCompositeOperation = 'source-in';
        o.fillStyle = color;
        o.fillRect(0, 0, W, H);
        return out;
    }

    /** Butir serat per piksel (warna sedikit berbeda tiap benang), langsung di ImageData. */
    function addGrain(ctx, r, amount, streak) {
        const img = ctx.getImageData(0, 0, W, H);
        const d = img.data;
        // benang lusi (vertikal) punya nada sendiri, dimodulasi acak agar tidak jadi garis lurus panjang
        const warp = new Float32Array(W);
        for (let x = 0; x < W; x++) warp[x] = (r() - 0.5) * streak;
        for (let y = 0; y < H; y++) {
            const weft = (r() - 0.5) * streak;
            for (let x = 0; x < W; x++) {
                const i = (y * W + x) * 4;
                const fade = ((x * 7 + y * 13) % 29) / 29; // pecah keteraturan benang
                const n = (r() - 0.5) * amount + warp[x] * fade + weft * (1 - fade);
                d[i] += n; d[i + 1] += n; d[i + 2] += n;
            }
        }
        ctx.putImageData(img, 0, 0);
    }

    function paintWorn(c, h, opt) {
        const r = rng(opt.seed * 7 + 1);
        const rgb = hexToRgb(opt.color);
        const wear = opt.wear, dirt = opt.dirt;
        c.globalCompositeOperation = h.globalCompositeOperation = 'source-over';
        c.filter = h.filter = 'none';
        c.fillStyle = opt.color; c.fillRect(0, 0, W, H);
        h.fillStyle = '#808080'; h.fillRect(0, 0, W, H);

        // 1. Belang warna organik (kain celup tidak pernah rata)
        const mott = noiseCanvas(r, [[6, 6, 45, 1], [16, 16, 16, 0.7], [44, 44, 6, 0.45], [120, 120, 2, 0.3]]);
        c.save(); c.globalCompositeOperation = 'soft-light'; c.globalAlpha = 0.95; c.drawImage(mott, 0, 0); c.restore();

        // 2. Relief besar halus (kain menggembung & kusut, bukan garis)
        const bulge = noiseCanvas(r, [[8, 8, 30, 1], [22, 22, 10, 0.6]]);
        h.save(); h.globalAlpha = 0.55; h.drawImage(bulge, 0, 0); h.restore();

        // 3. Tenun twill halus (hanya terlihat dari dekat)
        c.fillStyle = twillPattern(c, 'rgba(0,0,0,0.08)', 'rgba(255,255,255,0.02)');
        c.fillRect(0, 0, W, H);
        h.fillStyle = twillPattern(h, 'rgba(255,255,255,0.14)', 'rgba(0,0,0,0.14)');
        h.fillRect(0, 0, W, H);

        // 4. Serat pendek ke berbagai arah (lusi & pakan), sangat tipis
        for (let i = 0; i < 900; i++) {
            const x = r() * W, y = r() * H, len = 2 + r() * 9;
            const ang = r() < 0.6 ? Math.PI / 2 + (r() - 0.5) * 0.5 : (r() - 0.5) * 0.5;
            c.strokeStyle = r() < 0.5 ? `rgba(255,255,255,${0.025 + r() * 0.04})` : `rgba(0,0,0,${0.04 + r() * 0.06})`;
            c.lineWidth = 0.5 + r() * 0.5;
            c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); c.stroke();
        }

        // 5. Kerutan lembut ke segala arah (diburamkan, bukan garis tajam)
        const wr = makeCanvas(), wc = wr.getContext('2d');
        const wrH = makeCanvas(), wh = wrH.getContext('2d');
        for (let i = 0; i < 45; i++) {
            const x = r() * W, y = r() * H, len = 25 + r() * 90, ang = r() * Math.PI;
            const dx = Math.cos(ang) * len, dy = Math.sin(ang) * len, bend = (r() - 0.5) * 40;
            const path = (ctx, off) => { ctx.beginPath(); ctx.moveTo(x + off, y); ctx.quadraticCurveTo(x + dx / 2 + bend + off, y + dy / 2, x + dx + off, y + dy); ctx.stroke(); };
            wc.lineCap = wh.lineCap = 'round';
            wc.lineWidth = 3 + r() * 5; wc.strokeStyle = `rgba(0,0,0,${0.08 + r() * 0.1})`; path(wc, 0);
            wc.lineWidth = 2 + r() * 3; wc.strokeStyle = `rgba(255,255,255,${0.03 + r() * 0.04})`; path(wc, 3);
            wh.lineWidth = 6 + r() * 6; wh.strokeStyle = 'rgba(0,0,0,0.3)'; path(wh, 0);
            wh.lineWidth = 4 + r() * 4; wh.strokeStyle = 'rgba(255,255,255,0.25)'; path(wh, 4);
        }
        c.save(); c.filter = 'blur(2.5px)'; c.drawImage(wr, 0, 0); c.restore();
        h.save(); h.filter = 'blur(3px)'; h.drawImage(wrH, 0, 0); h.restore();

        // 6. Pita kerah atas berjahit (satu-satunya jahitan panjang, horizontal)
        c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(0, 0, W, 22);
        h.fillStyle = 'rgba(255,255,255,0.2)'; h.fillRect(0, 0, W, 22);
        const collar = [];
        for (let x = 0; x <= W; x += 16) collar.push([x, 23 + (r() - 0.5) * 2]);
        stitchLine(c, h, collar, rgb);

        // 7. Tambalan dengan tepi tidak rata & jahitan tangan
        const patches = wear > 0.3 ? 1 + (r() < wear * 0.7 ? 1 : 0) : 0;
        for (let i = 0; i < patches; i++) {
            const pw = 45 + r() * 55, ph = 40 + r() * 60;
            const px = W * (0.15 + r() * 0.6), py = H * (0.22 + r() * 0.4);
            const rot = (r() - 0.5) * 0.4, tone = 0.8 + r() * 0.35;
            const poly = [];
            const N = 18;
            for (let k = 0; k < N; k++) {
                const t = k / N, side = Math.floor(t * 4), f = t * 4 - side;
                const corners = [[-pw / 2, -ph / 2], [pw / 2, -ph / 2], [pw / 2, ph / 2], [-pw / 2, ph / 2]];
                const a = corners[side], b = corners[(side + 1) % 4];
                poly.push([a[0] + (b[0] - a[0]) * f + (r() - 0.5) * 4, a[1] + (b[1] - a[1]) * f + (r() - 0.5) * 4]);
            }
            [c, h].forEach(ctx => { ctx.save(); ctx.translate(px, py); ctx.rotate(rot); ctx.beginPath(); poly.forEach((p, k) => k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); });
            c.fillStyle = rgba(rgb.map((v, k) => v + (k === 0 ? 8 : 2)), tone, 0.92); c.fill();
            c.save(); c.clip(); c.globalCompositeOperation = 'soft-light'; c.drawImage(mott, -px, -py); c.restore();
            c.strokeStyle = 'rgba(0,0,0,0.4)'; c.lineWidth = 1.5; c.stroke();
            h.fillStyle = 'rgba(255,255,255,0.16)'; h.fill();
            const inset = poly.map(p => [p[0] * 0.86, p[1] * 0.86]);
            inset.push(inset[0]);
            stitchLine(c, h, inset, rgb);
            [c, h].forEach(ctx => ctx.restore());
        }

        // 8. Pudar & kusam terkena matahari/gesekan: masker noise, lebih banyak di bahu & tepi
        const bleachMask = noiseToAlpha(noiseCanvas(r, [[10, 10, 26, 1], [30, 30, 8, 0.6]]), 2.4, -0.25 + wear * 0.2);
        c.save(); c.globalAlpha = 0.1 + wear * 0.14; c.drawImage(tinted(bleachMask, 'rgb(190,182,168)'), 0, 0); c.restore();

        // 9. Noda tak beraturan (bertumpuk dari masker noise)
        const stainMask = noiseToAlpha(noiseCanvas(r, [[12, 12, 18, 1], [40, 40, 5, 0.5]]), 3.2, -0.45);
        c.save(); c.globalAlpha = 0.35; c.drawImage(tinted(stainMask, 'rgb(20,13,8)'), 0, 0); c.restore();

        // 10. Kotor & lumpur: makin ke bawah, tapi bertompok mengikuti noise (bukan pita rata)
        const dirtMask = noiseToAlpha(noiseCanvas(r, [[14, 14, 14, 1], [48, 48, 4, 0.6]]), 2.6, 0.05);
        const dm = dirtMask.getContext('2d');
        dm.globalCompositeOperation = 'destination-in';
        const g = dm.createLinearGradient(0, H * 0.35, 0, H);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(0.55, 'rgba(0,0,0,0.55)');
        g.addColorStop(1, 'rgba(0,0,0,1)');
        dm.fillStyle = g; dm.fillRect(0, 0, W, H);
        c.save(); c.globalAlpha = 0.85 * dirt; c.drawImage(tinted(dirtMask, 'rgb(42,31,20)'), 0, 0); c.restore();
        for (let i = 0; i < 380 * dirt; i++) {
            const y = H - Math.pow(r(), 2.4) * H * 0.32, x = r() * W, rad = 0.5 + r() * 3.5;
            c.fillStyle = r() < 0.85 ? `rgba(45,34,22,${0.12 + r() * 0.3})` : `rgba(92,80,62,${0.06 + r() * 0.1})`;
            c.beginPath(); c.ellipse(x, y, rad, rad * (0.5 + r()), r() * 3, 0, Math.PI * 2); c.fill();
        }

        // 11. Butir benang per piksel (warna & tinggi)
        addGrain(c, r, 6, 4);
        addGrain(h, r, 26, 10);
    }

    // =====================================================================
    // SHAPE: potongan bentuk kain (opaque = kain ada)
    // =====================================================================
    function legacyShape(ctx, shape) {
        ctx.beginPath();
        if (shape === 'point') {
            ctx.moveTo(0, H * 0.62); ctx.lineTo(W / 2, H); ctx.lineTo(0, H); ctx.closePath();
            ctx.moveTo(W, H * 0.62); ctx.lineTo(W / 2, H); ctx.lineTo(W, H); ctx.closePath();
            ctx.fill();
        } else if (shape === 'round') {
            ctx.rect(0, H * 0.72, W, H * 0.28);
            ctx.ellipse(W / 2, H * 0.72, W / 2, H * 0.28, 0, 0, Math.PI * 2, true);
            ctx.fill('evenodd');
        } else if (shape === 'tattered') {
            ctx.moveTo(0, H);
            let seed = 7;
            const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
            const teeth = 11;
            for (let i = 0; i <= teeth * 2; i++) {
                ctx.lineTo((i / (teeth * 2)) * W, i % 2 ? H * (0.80 + rnd() * 0.1) : H * (0.95 + rnd() * 0.05));
            }
            ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
            for (let i = 0; i < 5; i++) {
                const x = 40 + rnd() * (W - 80), y = H * (0.6 + rnd() * 0.25);
                ctx.beginPath(); ctx.ellipse(x, y, 4 + rnd() * 8, 12 + rnd() * 20, rnd() - 0.5, 0, Math.PI * 2); ctx.fill();
            }
        }
    }

    /**
     * Sobek Alami. Robekan vertikal diletakkan tepat di tengah kolom grid kain (opt.cols),
     * sehingga cloth-cape.js dapat memutus ikatan horizontal di sana: tiap rumbai berkibar sendiri.
     */
    function shreddedShape(ctx, opt) {
        const r = rng(opt.seed * 13 + 5);
        const cols = Math.max(4, opt.cols | 0);
        const q = W / cols;
        const wear = opt.wear;
        const wob = fbm1D(r);
        const threads = [];
        // Syal (tabung): hanya ujung bawah yang berumbai. Tanpa lubang & tanpa merusak tepi samping,
        // karena tepi samping tekstur adalah sambungan belakang tabung (kalau dirusak jadi celah di tengkuk).
        const scarf = opt.kind === 'scarf';

        // 1. Robekan vertikal (lebar di bawah, menyempit ke atas, jalurnya berkelok)
        const tears = [];
        for (let i = 1 + Math.floor(r() * 2); i < cols - 1; i += 2 + Math.floor(r() * (3.4 - wear * 1.6))) tears.push(i);
        tears.forEach(t => {
            const xc = (t + 0.5) * q;
            const yStart = scarf ? H * (1 - (0.05 + r() * 0.1)) : H * (1 - (0.1 + r() * (0.18 + 0.45 * wear)));
            const wBottom = q * (scarf ? 0.35 + r() * 0.3 : 0.5 + r() * 0.55);
            const N = 26, left = [], right = [];
            const phase = r() * 10;
            for (let s = 0; s <= N; s++) {
                const tt = s / N;
                const y = yStart + (H + 6 - yStart) * tt;
                const half = wBottom * 0.5 * Math.pow(tt, 0.75) + 0.6;
                const drift = (wob((phase + tt * 3) % 1) - 0.5) * q * 0.35;
                left.push([xc + drift - half - r() * q * 0.08 * tt, y]);
                right.push([xc + drift + half + r() * q * 0.08 * tt, y]);
            }
            ctx.beginPath();
            left.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
            for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
            ctx.closePath(); ctx.fill();
            // benang melintang di awal robekan
            for (let k = 0; k < 2; k++) {
                const s = 3 + Math.floor(r() * 8);
                if (s < left.length) threads.push({ x: left[s][0], y: left[s][1], dx: (right[s][0] - left[s][0]) * (0.6 + r() * 0.6), dy: q * (0.3 + r() * 0.8) });
            }
        });

        // 2. Ujung rumbai: panjang tak rata, runcing / miring / terbelah
        const edges = [0].concat(tears.map(t => (t + 0.5) * q), [W]);
        for (let s = 0; s < edges.length - 1; s++) {
            const x0 = edges[s], x1 = edges[s + 1];
            const endY = H * (1 - r() * (scarf ? 0.04 : 0.04 + 0.24 * wear));
            const style = r();
            const depth = q * (scarf ? 0.3 + r() * 0.6 : 0.6 + r() * 1.6);
            ctx.beginPath(); ctx.moveTo(x0 - 1, H + 4);
            const K = 10;
            for (let k = 0; k <= K; k++) {
                const f = k / K;
                let tip;
                if (style < 0.45) tip = 1 - Math.abs(f * 2 - 1);          // runcing di tengah
                else if (style < 0.7) tip = f;                              // miring ke kanan
                else if (style < 0.9) tip = 1 - f;                          // miring ke kiri
                else tip = Math.abs(Math.sin(f * Math.PI * 2));             // terbelah dua
                const x = x0 + (x1 - x0) * f;
                const y = endY - (1 - tip) * depth + (r() - 0.5) * q * 0.3;
                ctx.lineTo(x, y);
                if (k > 0 && k < K && r() < 0.35) threads.push({ x, y: y - 1, dx: (r() - 0.5) * q * 0.5, dy: q * (0.4 + r() * 1.4) });
            }
            ctx.lineTo(x1 + 1, H + 4); ctx.closePath(); ctx.fill();
        }

        // 3. Tepi samping compang-camping (makin ke bawah makin rusak)
        if (!scarf) [0, W].forEach((ex, side) => {
            ctx.beginPath();
            ctx.moveTo(ex, H * 0.3);
            for (let y = H * 0.3; y <= H; y += 6) {
                const dmg = ((y - H * 0.3) / (H * 0.7)) * wear;
                const bite = (wob((y / H + side * 0.5) % 1) * 0.6 + r() * 0.4) * q * 0.55 * dmg + (r() < 0.05 * wear ? q * 0.6 : 0);
                ctx.lineTo(side ? ex - bite : ex + bite, y);
            }
            ctx.lineTo(ex, H); ctx.closePath(); ctx.fill();
        });

        // 4. Lubang tak beraturan (memanjang searah serat)
        const holes = scarf ? 0 : Math.round(wear * 6 + r() * 2 * wear);
        for (let i = 0; i < holes; i++) {
            const cx = q * 1.2 + r() * (W - q * 2.4), cy = H * (0.38 + r() * 0.48);
            const rx = q * (0.12 + r() * 0.4), ry = rx * (1.3 + r() * 1.6);
            ctx.beginPath();
            const P = 16;
            for (let k = 0; k < P; k++) {
                const a = (k / P) * Math.PI * 2, m = 0.55 + r() * 0.6;
                const x = cx + Math.cos(a) * rx * m, y = cy + Math.sin(a) * ry * m;
                k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
            }
            ctx.closePath(); ctx.fill();
            threads.push({ x: cx - rx * 0.5, y: cy - ry * 0.4, dx: rx * (0.4 + r()), dy: ry * (0.6 + r()) });
        }

        // 5. Benang terurai (digambar sebagai kain yang tetap ada)
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = '#fff';
        ctx.lineCap = 'round';
        threads.forEach(t => {
            ctx.lineWidth = 0.9 + r() * 0.9;
            ctx.beginPath(); ctx.moveTo(t.x, t.y);
            ctx.quadraticCurveTo(t.x + t.dx * 0.3 + (r() - 0.5) * 6, t.y + t.dy * 0.5, t.x + t.dx, t.y + t.dy);
            ctx.stroke();
        });
    }

    function buildShape(canvas, opt) {
        const ctx = canvas.getContext('2d');
        ctx.globalCompositeOperation = 'source-over';
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, W, H);
        // Syal: sobekan dibuat oleh syal sendiri (peta sobek sekali putaran leher), tekstur kain tetap utuh
        if (opt.kind === 'scarf') return;
        const shape = opt.shape || 'straight';
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillStyle = '#000';
        if (shape === 'shredded') shreddedShape(ctx, opt);
        else if (shape !== 'straight') legacyShape(ctx, shape);
        ctx.globalCompositeOperation = 'source-over';
    }

    // =====================================================================
    // NORMAL MAP dari peta tinggi
    // =====================================================================
    function heightToNormal(heightCanvas, normalCanvas, strength) {
        const soft = makeCanvas();
        const sctx = soft.getContext('2d');
        sctx.filter = 'blur(0.7px)';
        sctx.drawImage(heightCanvas, 0, 0);
        const hd = sctx.getImageData(0, 0, W, H).data;
        const nctx = normalCanvas.getContext('2d');
        const out = nctx.createImageData(W, H);
        const o = out.data;
        const hAt = (x, y) => hd[((Math.min(H - 1, Math.max(0, y)) * W) + Math.min(W - 1, Math.max(0, x))) * 4] / 255;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
                const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
                const len = Math.sqrt(dx * dx + dy * dy + 1);
                const i = (y * W + x) * 4;
                o[i] = (-dx / len * 0.5 + 0.5) * 255;
                o[i + 1] = (dy / len * 0.5 + 0.5) * 255;
                o[i + 2] = (1 / len * 0.5 + 0.5) * 255;
                o[i + 3] = 255;
            }
        }
        nctx.putImageData(out, 0, 0);
    }

    function flatNormal(normalCanvas) {
        const ctx = normalCanvas.getContext('2d');
        ctx.fillStyle = 'rgb(128,128,255)';
        ctx.fillRect(0, 0, W, H);
    }

    // =====================================================================
    // LAPISAN JUBAH
    // =====================================================================
    class CapeLayers {
        constructor(cape, onChange) {
            this.onChange = onChange || (() => {});
            this.base = makeCanvas();
            this.height = makeCanvas();
            this.normal = makeCanvas();
            this.paint = makeCanvas();
            this.shape = makeCanvas();
            this.cuts = makeCanvas();
            this.out = makeCanvas();
            this.blurA = makeCanvas();
            this.blurB = makeCanvas();
            this.paintCtx = this.paint.getContext('2d');
            this.cutsCtx = this.cuts.getContext('2d');
            this.baseKey = this.shapeKey = null;
            this.alphaData = null;
            this.paintHasContent = false;
            this.cutsHasContent = false;
            this.update(cape);
            this.loadImages(cape);
        }

        /** Mode lama: jubah tanpa field 'fabric' yang punya lukisan penuh (alpha-nya = bentuk). */
        static isLegacy(cape) {
            return !cape.fabric && !!cape.texture;
        }

        update(cape) {
            this.cape = cape;
            const legacy = CapeLayers.isLegacy(cape);
            const fabric = legacy ? 'legacy' : (cape.fabric || 'plain');
            const seed = cape.seed | 0;
            const baseKey = [fabric, cape.color, seed, cape.wear, cape.dirt].join('|');
            if (baseKey !== this.baseKey) {
                this.baseKey = baseKey;
                const bc = this.base.getContext('2d'), hc = this.height.getContext('2d');
                bc.clearRect(0, 0, W, H);
                if (fabric === 'worn') {
                    paintWorn(bc, hc, { color: cape.color, seed, wear: cape.wear, dirt: cape.dirt });
                    heightToNormal(this.height, this.normal, 3.2);
                } else {
                    if (fabric === 'plain') paintPlain(bc, cape.color);
                    flatNormal(this.normal);
                }
                this.normalChanged = true;
            }
            const shapeKey = [cape.shape, seed, cape.wear, cape.cols, cape.kind].join('|');
            if (shapeKey !== this.shapeKey) {
                this.shapeKey = shapeKey;
                buildShape(this.shape, { shape: cape.shape, seed, wear: cape.wear, cols: cape.cols, kind: cape.kind });
            }
            this.compose();
        }

        loadImages(cape) {
            const load = (url, ctx, flag) => {
                if (!url) return;
                const img = new Image();
                img.onload = () => {
                    ctx.clearRect(0, 0, W, H);
                    ctx.drawImage(img, 0, 0, W, H);
                    this[flag] = true;
                    this.compose();
                    this.onChange(true);
                };
                img.src = url;
            };
            load(cape.texture, this.paintCtx, 'paintHasContent');
            load(cape.cuts, this.cutsCtx, 'cutsHasContent');
        }

        clearUserLayers() {
            this.paintCtx.clearRect(0, 0, W, H);
            this.cutsCtx.clearRect(0, 0, W, H);
            this.paintHasContent = this.cutsHasContent = false;
        }

        /** Gabungkan semua lapisan. fast = saat melukis (tanpa baca ulang alpha untuk fisika). */
        compose(fast) {
            const ctx = this.out.getContext('2d');
            const worn = (this.cape.fabric === 'worn') && !CapeLayers.isLegacy(this.cape);
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1;
            ctx.clearRect(0, 0, W, H);
            if (!CapeLayers.isLegacy(this.cape)) ctx.drawImage(this.base, 0, 0);
            ctx.drawImage(this.paint, 0, 0);
            ctx.globalCompositeOperation = 'destination-in';
            ctx.drawImage(this.shape, 0, 0);
            ctx.globalCompositeOperation = 'destination-out';
            ctx.drawImage(this.cuts, 0, 0);
            ctx.globalCompositeOperation = 'source-over';
            if (worn) this.darkenEdges(ctx);
            if (!fast) this.alphaData = ctx.getImageData(0, 0, W, H).data;
        }

        /** Tepi sobekan menggelap & kusam (serat terurai, kotoran menumpuk di tepi). */
        darkenEdges(ctx) {
            const a = this.blurA.getContext('2d'), b = this.blurB.getContext('2d');
            a.globalCompositeOperation = 'source-over';
            a.clearRect(0, 0, W, H);
            a.drawImage(this.out, 0, 0);
            a.globalCompositeOperation = 'source-in';
            a.fillStyle = '#fff'; a.fillRect(0, 0, W, H);
            b.globalCompositeOperation = 'source-over';
            b.clearRect(0, 0, W, H);
            b.fillStyle = 'rgb(14,10,7)'; b.fillRect(0, 0, W, H);
            b.globalCompositeOperation = 'destination-out';
            b.filter = 'blur(5px)';
            b.drawImage(this.blurA, 0, 0);
            b.filter = 'none';
            ctx.globalCompositeOperation = 'source-atop';
            ctx.globalAlpha = 0.8;
            ctx.drawImage(this.blurB, 0, 0);
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
        }

        /** Apakah titik tekstur (u,v; v=0 di kerah) berisi kain. */
        solidAt(u, v) {
            const d = this.alphaData;
            if (!d) return true;
            const x = Math.min(W - 1, Math.max(0, Math.round(u * W)));
            const y = Math.min(H - 1, Math.max(0, Math.round(v * H)));
            return d[(y * W + x) * 4 + 3] > 127;
        }
    }

    window.PandoraClothFabric = { W, H, CapeLayers, paintPlain, rng };
})();
