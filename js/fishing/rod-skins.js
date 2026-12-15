/* =========================================================
   SKIN JORAN: dijual di Toko (panel Skin), tiap skin khusus untuk SATU joran.
   Skin bukan sekadar warna: bentuk batang/gagang berubah (bersegi, bersisik, sirip, kepala naga,
   kristal, cincin rune) dan membawa efek hidup (petir, api, kelopak, salju, bintang) + senar neon.
   Semua prosedural (tanpa file aset). Efek berjalan sendiri lewat onBeforeRender, jadi tampil sama di
   game, pratinjau Gear, thumbnail Toko, pemain lain, dan panggung karakter lobby.
   Sumbu lokal joran: +Y pangkal -> ujung, -Z sisi ring & reel, +Z sisi atas.
   ========================================================= */
(function () {
    const TIERS = {
        rare: { label: 'Langka', color: '#5fb0ff' },
        epic: { label: 'Epik', color: '#c27bff' },
        legend: { label: 'Legendaris', color: '#ffb547' }
    };

    // id skin = '<joran>-<nama>' (aman untuk cleanId server)
    const SKINS = {
        'bambu-giok': {
            rod: 'bambu', tier: 'epic', price: 650, name: 'Giok Kaisar', icon: '#3fc796',
            desc: 'Batang giok hijau dengan buku emas bertatah, lilitan naga emas, dan rumbai sutra merah. Berkilau emas.',
            fx: 'Kilau emas · senar emas',
            look: { blank: 'sk_jade', node: 'sk_gold', thread: 'sk_gold', band: 'sk_silkRed', handle: 'sk_silkRed', fore: 'sk_jadeDark', seat: 'sk_gold', ring: 'sk_gold',
                reel: { body: 'sk_jadeDark', accent: 'sk_gold', knob: 'sk_jade', spool: 'sk_gold', cover: 'sk_gold', line: 'sk_lineGold' } },
            line: { color: 0xffe2a0, glow: 0xc78a1c, glow2: 0xffe9a6, flow: 0.5 },
            deco: 'giok'
        },
        'bambu-sakura': {
            rod: 'bambu', tier: 'rare', price: 320, name: 'Sakura Senja', icon: '#ff8fb8',
            desc: 'Bambu pernis ungu tua bertabur bunga sakura mekar. Kelopak berguguran pelan dari batangnya.',
            fx: 'Kelopak gugur · senar merah muda',
            look: { blank: 'sk_plum', node: 'sk_blossomDark', thread: 'sk_blossom', band: 'sk_blossom', handle: 'sk_plumDark', fore: 'sk_plumDark', seat: 'sk_rosegold',
                reel: { body: 'sk_plumDark', accent: 'sk_rosegold', knob: 'sk_blossom', spool: 'sk_rosegold', cover: 'sk_rosegold' } },
            line: { color: 0xffc4da, glow: 0xd8558b, glow2: 0xffd1e3, flow: 0.4 },
            deco: 'sakura'
        },
        'karbon-petir': {
            rod: 'karbon', tier: 'legend', price: 1500, name: 'Badai Petir', icon: '#4fd8ff',
            desc: 'Karbon biru malam beraliran listrik. Kumparan tembaga di gagang, kilat merambat di batang, bola plasma di ujung.',
            fx: 'Kilat hidup · plasma · senar listrik',
            look: { blank: 'sk_storm', thread: 'sk_volt', handle: 'sk_stormGrip', fore: 'sk_stormGrip', seat: 'sk_gunmetal', ring: 'sk_volt',
                reel: { body: 'sk_gunmetal', accent: 'sk_volt', knob: 'sk_volt', spool: 'sk_chrome', cover: 'sk_volt', line: 'sk_lineVolt' } },
            line: { color: 0xbff4ff, glow: 0x1a8cff, glow2: 0xe8fdff, flow: 2.2, flicker: 0.55 },
            deco: 'petir'
        },
        'karbon-bayang': {
            rod: 'karbon', tier: 'rare', price: 380, name: 'Bayang Merah', icon: '#ff3b4f',
            desc: 'Karbon hitam bersegi enam ala stealth, sirip pisau di gagang, dan cincin neon merah di tiap ring.',
            fx: 'Neon merah · bara melayang',
            look: { facets: 6, blank: 'sk_hex', thread: 'sk_neonRed', handle: 'sk_hexGrip', fore: 'sk_hexGrip', seat: 'sk_neonRed', ring: 'sk_hexRing',
                reel: { body: 'sk_hex', accent: 'sk_neonRed', knob: 'sk_neonRed', spool: 'sk_hexRing', cover: 'sk_neonRed' } },
            line: { color: 0xff8f98, glow: 0xff1e3c, glow2: 0xff9aa6, flow: 1.2 },
            deco: 'bayang'
        },
        'fiber-naga': {
            rod: 'fiber', tier: 'legend', price: 1800, name: 'Api Naga', icon: '#ff6a1f',
            desc: 'Fiber obsidian beretak magma, sirip punggung naga, dan kepala naga bertanduk di pangkal. Api menyala di sepanjang batang.',
            fx: 'Api hidup · retak magma · senar bara',
            look: { blank: 'sk_magma', thread: 'sk_ember', band: 'sk_ember', handle: 'sk_scale', fore: 'sk_scale', seat: 'sk_obsidian', ring: 'sk_ember',
                rearProfile: [[0.015, 0.022], [0.0165, 0.07], [0.0158, 0.15], [0.0146, 0.22], [0.0128, 0.262]],
                reel: { body: 'sk_obsidian', accent: 'sk_ember', knob: 'sk_ember', spool: 'sk_darkGold', cover: 'sk_ember', line: 'sk_lineEmber' } },
            line: { color: 0xffc070, glow: 0xff4a0a, glow2: 0xffd27a, flow: 1.4, flicker: 0.15 },
            deco: 'naga'
        },
        'fiber-es': {
            rod: 'fiber', tier: 'epic', price: 900, name: 'Kristal Beku', icon: '#8fe6ff',
            desc: 'Batang es tembus pandang dengan gugusan kristal tajam di gagang dan mahkota es di ujung. Salju turun pelan.',
            fx: 'Kristal · salju · senar es',
            look: { blank: 'sk_ice', thread: 'sk_iceGlow', band: 'sk_iceGlow', handle: 'sk_frost', fore: 'sk_frost', seat: 'sk_silver', ring: 'sk_iceGlow',
                reel: { body: 'sk_silver', accent: 'sk_iceGlow', knob: 'sk_ice', spool: 'sk_silver', cover: 'sk_iceGlow' } },
            line: { color: 0xd8f8ff, glow: 0x39bfff, glow2: 0xf2feff, flow: 0.7 },
            deco: 'es'
        },
        'ultralight-aurora': {
            rod: 'ultralight', tier: 'epic', price: 850, name: 'Neon Aurora', icon: '#7cff9e',
            desc: 'Batang putih susu dengan pita cahaya aurora yang mengalir. Cincin neon melayang di sekeliling batang.',
            fx: 'Aurora mengalir · cincin neon · senar pelangi',
            look: { blank: 'sk_aurora', thread: 'sk_pearl', handle: 'sk_pearl', fore: 'sk_pearl', seat: 'sk_chrome', ring: 'sk_chrome',
                reel: { body: 'sk_pearl', accent: 'sk_chrome', knob: 'sk_aurora', spool: 'sk_chrome', cover: 'sk_aurora' } },
            line: { color: 0xffffff, glow: 0x6effc4, cycle: true, flow: 1 },
            deco: 'aurora'
        },
        'ultralight-kosmik': {
            rod: 'ultralight', tier: 'legend', price: 1600, name: 'Rune Kosmik', icon: '#a77bff',
            desc: 'Batang langit malam penuh bintang, cincin rune yang berputar mengorbit, dan bulan sabit di pangkal.',
            fx: 'Rune mengorbit · debu bintang · senar ungu',
            look: { blank: 'sk_cosmos', thread: 'sk_runeGlow', handle: 'sk_cosmosGrip', fore: 'sk_cosmosGrip', seat: 'sk_darkGold', ring: 'sk_runeGlow',
                reel: { body: 'sk_cosmosGrip', accent: 'sk_darkGold', knob: 'sk_runeGlow', spool: 'sk_darkGold', cover: 'sk_runeGlow' } },
            line: { color: 0xe2d2ff, glow: 0x8a4dff, glow2: 0xf0e6ff, flow: 0.9 },
            deco: 'kosmik'
        }
    };
    Object.keys(SKINS).forEach((id) => { SKINS[id].id = id; });

    // ---------------- tekstur kanvas ----------------
    const texCache = {};
    function canvasTex(key, w, h, paint, opts) {
        if (texCache[key]) return texCache[key];
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        paint(c.getContext('2d'), w, h);
        const t = new THREE.CanvasTexture(c);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = 4;
        if (!(opts && opts.linear) && THREE.sRGBEncoding) t.encoding = THREE.sRGBEncoding;
        texCache[key] = t;
        return t;
    }
    const rnd = (a, b) => a + Math.random() * (b - a);

    const T = {
        jade: () => canvasTex('jade', 128, 256, (g, w, h) => {
            const gr = g.createLinearGradient(0, 0, w, 0);
            gr.addColorStop(0, '#1f7a55'); gr.addColorStop(0.5, '#3fb07f'); gr.addColorStop(1, '#1d6e4d');
            g.fillStyle = gr; g.fillRect(0, 0, w, h);
            for (let i = 0; i < 26; i++) {           // urat giok berawan
                g.strokeStyle = `rgba(${200 + rnd(0, 55) | 0},255,${220 + rnd(0, 35) | 0},${rnd(0.08, 0.28)})`;
                g.lineWidth = rnd(1, 5);
                g.beginPath();
                let x = rnd(0, w), y = rnd(0, h);
                g.moveTo(x, y);
                for (let k = 0; k < 5; k++) { x += rnd(-18, 18); y += rnd(10, 40); g.lineTo(x, y); }
                g.stroke();
            }
            for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(10,60,35,${rnd(0.05, 0.2)})`; g.fillRect(rnd(0, w), rnd(0, h), 2, 2); }
        }),
        plum: () => canvasTex('plum', 64, 256, (g, w, h) => {
            const gr = g.createLinearGradient(0, 0, w, 0);
            gr.addColorStop(0, '#2a0f24'); gr.addColorStop(0.5, '#4a1c3c'); gr.addColorStop(1, '#260c20');
            g.fillStyle = gr; g.fillRect(0, 0, w, h);
            for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,${190 + rnd(0, 50) | 0},140,${rnd(0.25, 0.7)})`; g.fillRect(rnd(0, w), rnd(0, h), rnd(0.6, 1.8), rnd(0.6, 1.8)); }
        }),
        stormEmis: () => canvasTex('stormEmis', 64, 256, (g, w, h) => {
            g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
            g.strokeStyle = '#7fe8ff'; g.lineWidth = 3;   // dua spiral sejajar
            for (let s = 0; s < 2; s++) {
                g.beginPath();
                for (let y = -h; y <= h * 2; y += 4) { const x = ((y / h) * w * 2 + s * w / 2) % w; g.lineTo((x + w) % w, y); }
                g.stroke();
            }
            for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(160,240,255,${rnd(0.3, 0.9)})`; g.fillRect(rnd(0, w), rnd(0, h), 1.5, 1.5); }
        }),
        storm: () => canvasTex('storm', 64, 64, (g, w, h) => {
            g.fillStyle = '#0d1830'; g.fillRect(0, 0, w, h);
            for (let y = 0; y < h; y += 8) for (let x = 0; x < w; x += 8) {   // anyaman karbon
                g.fillStyle = ((x + y) / 8) % 2 ? '#14244a' : '#0a1226';
                g.fillRect(x, y, 8, 8);
                g.fillStyle = 'rgba(120,170,255,0.08)'; g.fillRect(x, y, 8, 2);
            }
        }),
        magma: () => canvasTex('magma', 128, 256, (g, w, h) => {
            g.fillStyle = '#120807'; g.fillRect(0, 0, w, h);
            for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(60,30,25,${rnd(0.1, 0.4)})`; g.fillRect(rnd(0, w), rnd(0, h), 3, 3); }
        }),
        magmaEmis: () => canvasTex('magmaEmis', 128, 256, (g, w, h) => {
            g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
            g.lineCap = 'round';
            for (let i = 0; i < 18; i++) {          // retakan bercabang
                let x = rnd(0, w), y = rnd(0, h);
                const wd = rnd(1.5, 4);
                for (let k = 0; k < 7; k++) {
                    const nx = x + rnd(-22, 22), ny = y + rnd(-26, 26);
                    g.strokeStyle = '#ff7a1a'; g.lineWidth = wd * 2.2; g.globalAlpha = 0.35;
                    g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
                    g.strokeStyle = '#ffd36a'; g.lineWidth = wd * 0.7; g.globalAlpha = 1;
                    g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
                    x = nx; y = ny;
                }
            }
            g.globalAlpha = 1;
        }),
        scale: () => canvasTex('scale', 64, 128, (g, w, h) => {
            g.fillStyle = '#1b0b08'; g.fillRect(0, 0, w, h);
            const s = 12;
            for (let row = 0; row < h / (s * 0.6) + 2; row++) {
                for (let col = -1; col < w / s + 1; col++) {
                    const x = col * s + (row % 2) * s / 2, y = row * s * 0.6;
                    const gr = g.createRadialGradient(x, y - 3, 1, x, y, s * 0.7);
                    gr.addColorStop(0, '#a3261a'); gr.addColorStop(0.7, '#5a120c'); gr.addColorStop(1, '#1b0604');
                    g.fillStyle = gr;
                    g.beginPath(); g.arc(x, y, s * 0.62, 0, Math.PI); g.fill();
                    g.strokeStyle = 'rgba(255,150,60,0.35)'; g.lineWidth = 1; g.stroke();
                }
            }
        }),
        frost: () => canvasTex('frost', 64, 128, (g, w, h) => {
            g.fillStyle = '#cfeefa'; g.fillRect(0, 0, w, h);
            for (let i = 0; i < 90; i++) {
                g.strokeStyle = `rgba(255,255,255,${rnd(0.3, 0.9)})`; g.lineWidth = rnd(0.5, 1.6);
                const x = rnd(0, w), y = rnd(0, h), l = rnd(3, 9), a = rnd(0, Math.PI);
                g.beginPath(); g.moveTo(x - Math.cos(a) * l, y - Math.sin(a) * l); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
            }
            for (let i = 0; i < 200; i++) { g.fillStyle = `rgba(90,170,210,${rnd(0.05, 0.25)})`; g.fillRect(rnd(0, w), rnd(0, h), 2, 2); }
        }),
        aurora: () => canvasTex('aurora', 8, 256, (g, w, h) => {
            const gr = g.createLinearGradient(0, 0, 0, h);
            ['#00ffa3', '#00d4ff', '#5b6bff', '#c34dff', '#ff4fd8', '#00ffa3'].forEach((c, i, a) => gr.addColorStop(i / (a.length - 1), c));
            g.fillStyle = gr; g.fillRect(0, 0, w, h);
            for (let y = 0; y < h; y += 16) { g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, y, w, 7); }
        }),
        cosmos: () => canvasTex('cosmos', 128, 256, (g, w, h) => {
            const gr = g.createLinearGradient(0, 0, w, h);
            gr.addColorStop(0, '#0b0620'); gr.addColorStop(0.5, '#24104a'); gr.addColorStop(1, '#0a0a24');
            g.fillStyle = gr; g.fillRect(0, 0, w, h);
            for (let i = 0; i < 6; i++) {            // nebula
                const rg = g.createRadialGradient(rnd(0, w), rnd(0, h), 2, rnd(0, w), rnd(0, h), rnd(20, 50));
                rg.addColorStop(0, `rgba(${rnd(120, 200) | 0},60,${rnd(200, 255) | 0},0.35)`); rg.addColorStop(1, 'rgba(0,0,0,0)');
                g.fillStyle = rg; g.fillRect(0, 0, w, h);
            }
        }),
        cosmosEmis: () => canvasTex('cosmosEmis', 128, 256, (g, w, h) => {
            g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
            for (let i = 0; i < 140; i++) {
                const s = Math.random() < 0.08 ? 2.4 : rnd(0.6, 1.4);
                g.fillStyle = Math.random() < 0.3 ? '#c9b6ff' : '#ffffff';
                g.fillRect(rnd(0, w), rnd(0, h), s, s);
            }
        }),
        rune: () => canvasTex('rune', 512, 32, (g, w, h) => {
            g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
            g.strokeStyle = '#d9c6ff'; g.lineWidth = 2.2; g.lineCap = 'round';
            for (let x = 8; x < w - 10; x += 22) {    // aksara rune acak
                g.beginPath();
                g.moveTo(x, 6); g.lineTo(x, 26);
                const k = Math.floor(Math.random() * 4);
                if (k === 0) { g.moveTo(x, 10); g.lineTo(x + 10, 4); g.moveTo(x, 18); g.lineTo(x + 10, 12); }
                if (k === 1) { g.moveTo(x, 16); g.lineTo(x + 10, 6); g.lineTo(x + 10, 26); }
                if (k === 2) { g.moveTo(x, 6); g.lineTo(x + 10, 16); g.lineTo(x, 26); }
                if (k === 3) { g.moveTo(x + 10, 6); g.lineTo(x + 10, 26); g.moveTo(x, 16); g.lineTo(x + 10, 16); }
                g.stroke();
            }
        }),
        silk: () => canvasTex('silk', 32, 128, (g, w, h) => {
            g.fillStyle = '#5e0a12'; g.fillRect(0, 0, w, h);
            for (let y = -w; y < h + w; y += 4) {      // lilitan benang sutra + garis emas tipis
                g.strokeStyle = 'rgba(190,40,50,0.75)'; g.lineWidth = 1.6;
                g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + 2.4); g.stroke();
                g.strokeStyle = 'rgba(20,0,4,0.6)'; g.lineWidth = 0.8;
                g.beginPath(); g.moveTo(0, y + 2.4); g.lineTo(w, y + 4.8); g.stroke();
            }
            for (let y = 10; y < h; y += 32) { g.fillStyle = 'rgba(230,180,80,0.85)'; g.fillRect(0, y, w, 2); }
        }),
        hex: () => canvasTex('hex', 64, 64, (g, w, h) => {
            g.fillStyle = '#0e0e10'; g.fillRect(0, 0, w, h);
            for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(255,255,255,${rnd(0.01, 0.05)})`; g.fillRect(rnd(0, w), rnd(0, h), 1, 1); }
        })
    };

    // ---------------- material ----------------
    const mats = {};
    const animMats = [];   // { m, fn(t) } : diperbarui sekali per frame
    function std(p) { return new THREE.MeshStandardMaterial(p); }
    function anim(m, fn) { animMats.push({ m, fn }); return m; }
    function mat(key) {
        if (mats[key]) return mats[key];
        let m = null;
        switch (key) {
            case 'sk_gold': m = std({ color: 0xe0b04a, roughness: 0.22, metalness: 0.95, emissive: 0x3a2200, emissiveIntensity: 0.4 }); break;
            case 'sk_darkGold': m = std({ color: 0xa47a2e, roughness: 0.3, metalness: 0.9 }); break;
            case 'sk_jade': m = std({ color: 0xffffff, map: T.jade(), roughness: 0.16, metalness: 0.05, emissive: 0x0a3a24, emissiveIntensity: 0.35 }); break;
            case 'sk_jadeDark': m = std({ color: 0x175c40, roughness: 0.2, metalness: 0.1 }); break;
            case 'sk_silkRed': m = std({ color: 0xffffff, map: T.silk(), roughness: 0.5, metalness: 0.05 }); break;
            case 'sk_lineGold': m = std({ color: 0xffd987, roughness: 0.35, metalness: 0.4, emissive: 0x7a4c00, emissiveIntensity: 0.6 }); break;
            case 'sk_plum': m = std({ color: 0xffffff, map: T.plum(), roughness: 0.18, metalness: 0.15 }); break;
            case 'sk_plumDark': m = std({ color: 0x2a0d22, roughness: 0.35, metalness: 0.2 }); break;
            case 'sk_blossom': m = std({ color: 0xffb6d0, roughness: 0.5, metalness: 0, emissive: 0x5a1830, emissiveIntensity: 0.35 }); break;
            case 'sk_blossomDark': m = std({ color: 0xd2558a, roughness: 0.45, metalness: 0.05 }); break;
            case 'sk_blossomCore': m = std({ color: 0xffe07a, roughness: 0.4, metalness: 0.1, emissive: 0x6a4a00, emissiveIntensity: 0.5 }); break;
            case 'sk_branch': m = std({ color: 0x3a2418, roughness: 0.85, metalness: 0 }); break;
            case 'sk_rosegold': m = std({ color: 0xe8a38a, roughness: 0.25, metalness: 0.9 }); break;
            case 'sk_storm':
                m = anim(std({ color: 0xffffff, map: T.storm(), roughness: 0.25, metalness: 0.35, emissive: 0x7fe8ff, emissiveMap: T.stormEmis(), emissiveIntensity: 1 }),
                    (m, t) => { m.emissiveIntensity = 0.55 + 0.45 * Math.abs(Math.sin(t * 2.1)) + (Math.random() < 0.06 ? 1.2 : 0); });
                break;
            case 'sk_stormGrip': m = std({ color: 0x111827, roughness: 0.75, metalness: 0.1 }); break;
            case 'sk_gunmetal': m = std({ color: 0x2b313a, roughness: 0.3, metalness: 0.85 }); break;
            case 'sk_chrome': m = std({ color: 0xdfe6ee, roughness: 0.1, metalness: 1 }); break;
            case 'sk_copper': m = std({ color: 0xc56a32, roughness: 0.28, metalness: 0.95 }); break;
            case 'sk_volt':
                m = anim(std({ color: 0x9ff0ff, roughness: 0.2, metalness: 0.3, emissive: 0x2fb8ff, emissiveIntensity: 1.6 }),
                    (m, t) => { m.emissiveIntensity = 1.2 + 0.6 * Math.sin(t * 9) + (Math.random() < 0.08 ? 1.5 : 0); });
                break;
            case 'sk_lineVolt': m = std({ color: 0xbff4ff, roughness: 0.3, metalness: 0.2, emissive: 0x1a8cff, emissiveIntensity: 1.1 }); break;
            case 'sk_hex': m = std({ color: 0xffffff, map: T.hex(), roughness: 0.62, metalness: 0.4, flatShading: true }); break;
            case 'sk_hexGrip': m = std({ color: 0x18181b, roughness: 0.9, metalness: 0.1, flatShading: true }); break;
            case 'sk_hexRing': m = std({ color: 0x3a3a40, roughness: 0.2, metalness: 0.95, flatShading: true }); break;
            case 'sk_neonRed':
                m = anim(std({ color: 0x8a0614, roughness: 0.3, metalness: 0.1, emissive: 0xff0a28, emissiveIntensity: 1 }),
                    (m, t) => { m.emissiveIntensity = 0.85 + 0.25 * Math.sin(t * 3.2); });
                break;
            case 'sk_magma':
                m = anim(std({ color: 0xffffff, map: T.magma(), roughness: 0.55, metalness: 0.2, emissive: 0xffffff, emissiveMap: T.magmaEmis(), emissiveIntensity: 1.2 }),
                    (m, t) => { m.emissiveIntensity = 1.05 + 0.35 * Math.sin(t * 2.4) + 0.2 * Math.sin(t * 7.3); });
                break;
            case 'sk_obsidian': m = std({ color: 0x140b0b, roughness: 0.18, metalness: 0.6 }); break;
            case 'sk_scale': m = std({ color: 0xffffff, map: T.scale(), roughness: 0.4, metalness: 0.35 }); break;
            case 'sk_ember':
                m = anim(std({ color: 0xff8a2a, roughness: 0.4, metalness: 0.2, emissive: 0xff4a00, emissiveIntensity: 1.5 }),
                    (m, t) => { m.emissiveIntensity = 1.3 + 0.4 * Math.sin(t * 4.1) + 0.2 * Math.sin(t * 11); });
                break;
            case 'sk_horn': m = std({ color: 0x2a1a14, roughness: 0.35, metalness: 0.3 }); break;
            case 'sk_eye': m = std({ color: 0xffe070, roughness: 0.2, metalness: 0, emissive: 0xffb000, emissiveIntensity: 2.2 }); break;
            case 'sk_lineEmber': m = std({ color: 0xffb070, roughness: 0.4, metalness: 0.2, emissive: 0xff4a00, emissiveIntensity: 0.8 }); break;
            case 'sk_ice': m = std({ color: 0xbfefff, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.72, emissive: 0x1d6c8f, emissiveIntensity: 0.45 }); break;
            case 'sk_iceGlow':
                m = anim(std({ color: 0xd8fbff, roughness: 0.1, metalness: 0.1, emissive: 0x39bfff, emissiveIntensity: 1.1 }),
                    (m, t) => { m.emissiveIntensity = 0.9 + 0.35 * Math.sin(t * 1.7); });
                break;
            case 'sk_crystal': m = std({ color: 0xc8f4ff, roughness: 0.04, metalness: 0.15, transparent: true, opacity: 0.82, emissive: 0x2a9fd6, emissiveIntensity: 0.6, flatShading: true }); break;
            case 'sk_frost': m = std({ color: 0xffffff, map: T.frost(), roughness: 0.6, metalness: 0.05 }); break;
            case 'sk_silver': m = std({ color: 0xcfd8e0, roughness: 0.18, metalness: 0.95 }); break;
            case 'sk_aurora': {
                const em = T.aurora();
                m = anim(std({ color: 0xf2f4ff, roughness: 0.2, metalness: 0.1, emissive: 0xffffff, emissiveMap: em, emissiveIntensity: 1.25 }),
                    (m, t) => { em.offset.y = -t * 0.18; });
                break;
            }
            case 'sk_pearl': m = std({ color: 0xf3f1ec, roughness: 0.28, metalness: 0.25 }); break;
            case 'sk_neonRing':
                m = anim(new THREE.MeshBasicMaterial({ color: 0x6effc4, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
                    (m, t) => { m.color.setHSL((t * 0.07) % 1, 1, 0.6); });
                break;
            case 'sk_cosmos':
                m = anim(std({ color: 0xffffff, map: T.cosmos(), roughness: 0.25, metalness: 0.3, emissive: 0xffffff, emissiveMap: T.cosmosEmis(), emissiveIntensity: 1 }),
                    (m, t) => { m.emissiveIntensity = 0.75 + 0.35 * Math.sin(t * 1.3); });
                break;
            case 'sk_cosmosGrip': m = std({ color: 0x1a1033, roughness: 0.55, metalness: 0.3 }); break;
            case 'sk_runeGlow':
                m = anim(std({ color: 0xd9c6ff, roughness: 0.2, metalness: 0.2, emissive: 0x8a4dff, emissiveIntensity: 1.5 }),
                    (m, t) => { m.emissiveIntensity = 1.2 + 0.5 * Math.sin(t * 2.6); });
                break;
            case 'sk_runeBand': {
                m = anim(new THREE.MeshBasicMaterial({ color: 0xb48cff, map: T.rune(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
                    (m, t) => { m.opacity = 0.75 + 0.25 * Math.sin(t * 3); });
                break;
            }
            case 'sk_moon': m = std({ color: 0xfff3c8, roughness: 0.4, metalness: 0.1, emissive: 0xffd77a, emissiveIntensity: 0.8 }); break;
            case 'sk_bolt': m = new THREE.MeshBasicMaterial({ color: 0xd8f8ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }); break;
            case 'sk_boltHalo': m = new THREE.MeshBasicMaterial({ color: 0x2f8fff, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false }); break;
            default: return null;
        }
        mats[key] = m;
        return m;
    }

    let lastAnimT = -1;
    function tickMats(t) {
        if (Math.abs(t - lastAnimT) < 0.012) return;     // sekali per frame walau banyak joran
        lastAnimT = t;
        for (let i = 0; i < animMats.length; i++) animMats[i].fn(animMats[i].m, t);
    }

    // ---------------- partikel (Points + shader, semua gerak di GPU) ----------------
    // MODE 0 api naik (arah atas dunia) · 1 kilau diam berkelip · 2 jatuh (kelopak/salju) · 3 mengorbit batang · 4 bola cahaya berdenyut
    // SHAPE 0 bulat lembut · 1 bintang 4 sudut · 2 kelopak · 3 kepingan salju
    const PVERT = `
uniform float uTime; uniform float uSize; uniform float uScale; uniform float uOrtho; uniform float uLen; uniform float uR; uniform float uSpeed; uniform float uRise;
attribute vec4 aSeed; varying float vA; varying float vT; varying float vS; varying float vRot;
void main(){
  float life = fract(uTime*uSpeed*(0.6 + 0.8*aSeed.w) + aSeed.z);
  float ang = aSeed.y*6.2831853;
  float rr = uR*(0.85 + 0.5*aSeed.w);
#if MODE == 3
  ang += uTime*uSpeed*(1.0 + aSeed.w) ;
  rr = uR*(1.0 + aSeed.w*0.9);
#endif
  vec3 p = vec3(cos(ang)*rr, aSeed.x*uLen, sin(ang)*rr);
#if MODE == 3
  p.y = fract(aSeed.x + uTime*0.04*(aSeed.w - 0.5))*uLen;
#endif
#if MODE == 4
  p = vec3(0.0);
#endif
  vec4 wp = modelMatrix*vec4(p, 1.0);
  float size = uSize; float a = 1.0;
#if MODE == 0
  wp.xyz += vec3(sin(life*7.0 + aSeed.w*20.0)*0.012, life*uRise, cos(life*5.0 + aSeed.x*30.0)*0.012);
  size *= (1.15 - life*0.8); a = smoothstep(0.0, 0.12, life)*(1.0 - life);
#elif MODE == 1
  float tw = sin(uTime*(2.0 + aSeed.w*5.0) + aSeed.z*40.0);
  a = smoothstep(0.35, 1.0, tw); size *= 0.4 + 0.9*a;
#elif MODE == 2
  wp.xyz += vec3(sin(life*6.0 + aSeed.w*9.0)*0.06, -life*uRise, cos(life*4.0 + aSeed.x*7.0)*0.06);
  a = smoothstep(0.0, 0.08, life)*(1.0 - smoothstep(0.7, 1.0, life));
#elif MODE == 3
  a = 0.55 + 0.45*sin(uTime*3.0 + aSeed.z*30.0);
#elif MODE == 4
  a = 0.75 + 0.25*sin(uTime*5.0) + 0.15*sin(uTime*17.0);
  size *= 0.85 + 0.2*sin(uTime*5.0);
#endif
  vA = a; vT = life; vS = aSeed.w; vRot = aSeed.z*6.28 + uTime*(aSeed.w - 0.5)*3.0;
  vec4 mv = viewMatrix*wp;
  gl_Position = projectionMatrix*mv;
  gl_PointSize = min(90.0, size*uScale/mix(max(0.05, -mv.z), 1.0, uOrtho));
}`;
    const PFRAG = `
uniform vec3 uColA; uniform vec3 uColB; uniform float uGain;
varying float vA; varying float vT; varying float vS; varying float vRot;
void main(){
  vec2 q = gl_PointCoord - 0.5;
  float d = length(q);
  float s;
#if SHAPE == 0
  s = smoothstep(0.5, 0.0, d); s *= s;
#elif SHAPE == 1
  float core = smoothstep(0.22, 0.0, d);
  float crs = max(smoothstep(0.06, 0.0, abs(q.x))*smoothstep(0.5, 0.0, abs(q.y)), smoothstep(0.06, 0.0, abs(q.y))*smoothstep(0.5, 0.0, abs(q.x)));
  s = max(core, crs);
#elif SHAPE == 2
  float c = cos(vRot), sn = sin(vRot);
  vec2 r = vec2(c*q.x - sn*q.y, sn*q.x + c*q.y);
  s = 1.0 - smoothstep(0.85, 1.0, length(r*vec2(2.0, 3.4)) );
  s *= 1.0 - smoothstep(0.0, 0.05, -r.y - 0.24);
#else
  float c = cos(vRot), sn = sin(vRot);
  vec2 r = vec2(c*q.x - sn*q.y, sn*q.x + c*q.y);
  float arms = max(smoothstep(0.05, 0.0, abs(r.x))*step(abs(r.y), 0.45), smoothstep(0.05, 0.0, abs(r.y))*step(abs(r.x), 0.45));
  float diag = max(smoothstep(0.05, 0.0, abs(r.x - r.y)), smoothstep(0.05, 0.0, abs(r.x + r.y)))*step(d, 0.36);
  s = max(max(arms, diag)*0.9, smoothstep(0.14, 0.0, d));
#endif
#if MODE == 0
  vec3 col = mix(uColA, uColB, smoothstep(0.0, 0.7, vT));
#else
  vec3 col = mix(uColA, uColB, vS);
#endif
  float a = s*vA;
  if (a < 0.01) discard;
#if BLEND_ADD == 1
  gl_FragColor = vec4(col*a*uGain, a);
#else
  gl_FragColor = vec4(col, a);
#endif
}`;
    const _sz = new THREE.Vector2();

    function points(o) {
        const n = o.count || 20;
        const seeds = new Float32Array(n * 4);
        for (let i = 0; i < n * 4; i++) seeds[i] = Math.random();
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
        geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
        const add = o.blend !== 'normal';
        const m = new THREE.ShaderMaterial({
            defines: { MODE: o.mode || 0, SHAPE: o.shape || 0, BLEND_ADD: add ? 1 : 0 },
            uniforms: {
                uTime: { value: 0 }, uSize: { value: o.size || 0.03 }, uScale: { value: 500 }, uOrtho: { value: 0 },
                uLen: { value: o.len || 0.2 }, uR: { value: o.r || 0.01 }, uSpeed: { value: o.speed || 1 }, uRise: { value: o.rise || 0.15 },
                uColA: { value: new THREE.Color(o.colA || 0xffffff) }, uColB: { value: new THREE.Color(o.colB || o.colA || 0xffffff) },
                uGain: { value: o.gain || 1.3 }
            },
            vertexShader: PVERT, fragmentShader: PFRAG,
            transparent: true, depthWrite: false,
            blending: add ? THREE.AdditiveBlending : THREE.NormalBlending
        });
        const p = new THREE.Points(geo, m);
        p.frustumCulled = false;
        p.raycast = () => {};
        p.renderOrder = 3;
        p.userData.fx = true;
        p.userData.ownMat = true;
        p.onBeforeRender = (renderer, scene, camera) => {
            const t = performance.now() / 1000;
            const U = m.uniforms;
            U.uTime.value = t;
            renderer.getDrawingBufferSize(_sz);
            U.uScale.value = _sz.y * camera.projectionMatrix.elements[5] * 0.5;
            U.uOrtho.value = camera.isOrthographicCamera ? 1 : 0;
            tickMats(t);
        };
        return p;
    }

    // ---------------- bantu bentuk ----------------
    function decorate(G, skin, C) {
        const M = (k) => G.mat(k);
        const mesh = (geo, k) => G.mesh(geo, k);
        const at = (u) => {
            const d = Math.max(0, Math.min(C.blankLen - 0.0001, u * C.blankLen));
            const r = G.locateOnBlank(C.segments, C.segLen, d);
            return { seg: r.seg, y: r.y, r: C.radiusAt(u) };
        };
        const fxMesh = (m) => { m.userData.fx = true; m.castShadow = false; return m; };
        // partikel sepanjang batang: satu awan per beberapa ruas (ikut lengkung joran)
        const alongBlank = (o, every = 3, from = 0) => {
            for (let i = from; i < C.segments.length; i += every) {
                const u = (i + every / 2) / C.segments.length;
                const p = points(Object.assign({}, o, { len: C.segLen * every, r: (o.r || 0) + C.radiusAt(Math.min(1, u)) * (o.rMul || 1.2) }));
                C.segments[i].add(p);
            }
        };
        const helix = (parent, r, y0, y1, turns, tube, key, phase = 0) => {
            const pts = [];
            const N = Math.max(24, Math.round(turns * 18));
            for (let i = 0; i <= N; i++) {
                const k = i / N, a = phase + k * turns * Math.PI * 2;
                pts.push(new THREE.Vector3(Math.cos(a) * r, y0 + (y1 - y0) * k, Math.sin(a) * r));
            }
            const m = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), N, tube, 5, false), key);
            parent.add(m);
            return m;
        };
        const tipOrb = (o) => {
            const p = points(Object.assign({ mode: 4, shape: 0, count: 1, size: 0.07 }, o));
            p.position.copy(C.tip.position);
            C.last.add(p);
            return p;
        };
        const dispose = [];
        const h = C.handle;

        switch (skin.deco) {
            // ---------- GIOK KAISAR ----------
            case 'giok': {
                // buku bambu: cincin emas tebal + manik giok kecil
                [0.08, 0.27, 0.45, 0.61, 0.75, 0.87].forEach((u, i) => {
                    const a = at(u);
                    const ring = mesh(new THREE.TorusGeometry(a.r * 1.18, a.r * 0.32, 6, 18), 'sk_gold');
                    ring.rotation.x = Math.PI / 2; ring.position.y = a.y; a.seg.add(ring);
                    if (i < 4) {
                        const bead = mesh(new THREE.SphereGeometry(a.r * 0.45, 10, 8), 'sk_jade');
                        bead.position.set(0, a.y, a.r * 1.45); a.seg.add(bead);
                    }
                });
                // naga emas melilit pangkal batang (dua lilitan berlawanan)
                const a0 = at(0.015);
                helix(a0.seg, a0.r * 1.2, a0.y, a0.y + 0.3, 2.2, 0.0016, 'sk_gold', 0);
                helix(a0.seg, a0.r * 1.2, a0.y, a0.y + 0.3, 2.2, 0.0011, 'sk_darkGold', Math.PI);
                // kepala tutup pangkal: bola giok bertatah emas
                const cap = mesh(new THREE.SphereGeometry(0.019, 16, 12), 'sk_jade');
                cap.position.y = -0.004; h.add(cap);
                const capRing = mesh(new THREE.TorusGeometry(0.0165, 0.0022, 6, 20), 'sk_gold');
                capRing.rotation.x = Math.PI / 2; capRing.position.y = 0.004; h.add(capRing);
                // rumbai sutra merah menggantung dari pangkal
                const tassel = new THREE.Group();
                tassel.position.set(0, -0.022, 0); h.add(tassel);
                tassel.add(mesh(new THREE.SphereGeometry(0.0055, 10, 8), 'sk_gold'));
                for (let i = 0; i < 9; i++) {
                    const s = mesh(new THREE.CylinderGeometry(0.0012, 0.0006, 0.07, 4), 'sk_silkRed');
                    const a = (i / 9) * Math.PI * 2;
                    s.position.set(Math.cos(a) * 0.003, -0.04, Math.sin(a) * 0.003);
                    s.rotation.set(Math.sin(a) * 0.12, 0, Math.cos(a) * 0.12);
                    tassel.add(s);
                }
                tassel.userData.sway = true;
                // kilau emas berkelip
                alongBlank({ mode: 1, shape: 1, count: 7, size: 0.03, colA: 0xffe7a0, colB: 0xffc23a, speed: 1, rMul: 1.6 }, 2);
                C.anim = (t) => { tassel.rotation.z = Math.sin(t * 1.4) * 0.12; tassel.rotation.x = Math.sin(t * 1.1 + 1) * 0.08; };
                break;
            }
            // ---------- SAKURA SENJA ----------
            case 'sakura': {
                const flower = (s) => {
                    const g = new THREE.Group();
                    for (let i = 0; i < 5; i++) {
                        const pt = mesh(new THREE.SphereGeometry(s, 8, 6), 'sk_blossom');
                        const a = (i / 5) * Math.PI * 2;
                        pt.scale.set(1, 0.35, 0.7);
                        pt.position.set(Math.cos(a) * s * 0.95, 0, Math.sin(a) * s * 0.95);
                        pt.rotation.y = -a;
                        g.add(pt);
                    }
                    const c = mesh(new THREE.SphereGeometry(s * 0.42, 8, 6), 'sk_blossomCore');
                    c.position.y = s * 0.12; g.add(c);
                    return g;
                };
                // gugusan bunga di batang: menempel di sisi atas & samping
                [[0.06, 0.9], [0.09, -0.6], [0.2, 2.4], [0.34, 0.2], [0.47, -1.6], [0.6, 1.1], [0.73, 2.8]].forEach(([u, ang], i) => {
                    const a = at(u);
                    const f = flower(0.0062 * (1 - u * 0.45));
                    f.position.set(Math.cos(ang) * a.r * 1.05, a.y, Math.abs(Math.sin(ang)) * a.r * 1.05);
                    f.lookAt(new THREE.Vector3(Math.cos(ang) * 3, a.y, Math.abs(Math.sin(ang)) * 3));
                    f.rotateX(Math.PI / 2);
                    a.seg.add(f);
                });
                // ranting kecil dengan kuncup di gagang depan
                const twig = new THREE.Group();
                twig.position.set(0.012, 0.47, 0.004); h.add(twig);
                const br = mesh(new THREE.CylinderGeometry(0.0012, 0.0019, 0.06, 5), 'sk_branch');
                br.position.y = 0.03; br.rotation.z = -0.5; twig.add(br);
                const f1 = flower(0.0068); f1.position.set(0.016, 0.052, 0); f1.rotation.z = -0.9; twig.add(f1);
                const bud = mesh(new THREE.SphereGeometry(0.0035, 8, 6), 'sk_blossomDark'); bud.position.set(0.006, 0.03, 0.004); twig.add(bud);
                // kelopak berguguran (normal blend: warna kelopak tidak "menyala")
                alongBlank({ mode: 2, shape: 2, count: 4, size: 0.022, colA: 0xffb3cf, colB: 0xff7aa8, speed: 0.22, rise: 0.55, blend: 'normal', rMul: 1.5 }, 3);
                alongBlank({ mode: 1, shape: 0, count: 4, size: 0.02, colA: 0xffd6e6, colB: 0xff9cc1, speed: 1, rMul: 2, gain: 0.9 }, 3, 1);
                break;
            }
            // ---------- BADAI PETIR ----------
            case 'petir': {
                // kumparan tembaga + inti menyala di gagang belakang
                helix(h, 0.0158, 0.05, 0.2, 9, 0.0012, 'sk_copper');
                const core = mesh(new THREE.CylinderGeometry(0.0128, 0.0128, 0.16, 12), 'sk_volt');
                core.position.y = 0.125; h.add(core);
                [0.045, 0.205].forEach((y) => { const r = mesh(new THREE.CylinderGeometry(0.0175, 0.0175, 0.008, 14), 'sk_gunmetal'); r.position.y = y; h.add(r); });
                // sirip penangkal petir di dudukan reel
                [-1, 1].forEach((s) => {
                    const fin = mesh(new THREE.BoxGeometry(0.002, 0.05, 0.012), 'sk_chrome');
                    fin.position.set(s * 0.013, 0.43, 0.006); fin.rotation.z = s * 0.25; h.add(fin);
                });
                // cincin pemandu bercahaya: halo tambahan
                C.guideInfo.forEach((gi) => {
                    const halo = fxMesh(mesh(new THREE.TorusGeometry(gi.ringR * 1.35, gi.ringR * 0.22, 6, 18), 'sk_boltHalo'));
                    halo.rotation.x = Math.PI / 2; halo.position.z = gi.cz; gi.g.add(halo);
                });
                // kilat: beberapa varian zig-zag per ruas dibuat sekali, lalu ditampilkan bergantian acak (tanpa alokasi per frame)
                const bolts = [];
                const zig = (r, len, jit) => {
                    const pts = [];
                    const a0 = Math.random() * Math.PI * 2, a1 = a0 + rnd(-1.6, 1.6);
                    const N = 7;
                    for (let i = 0; i <= N; i++) {
                        const k = i / N, a = a0 + (a1 - a0) * k;
                        const rr = r * (1.15 + (i === 0 || i === N ? 0 : rnd(0.3, 1.6)));
                        pts.push(new THREE.Vector3(Math.cos(a) * rr + (i && i < N ? rnd(-jit, jit) : 0), k * len, Math.sin(a) * rr + (i && i < N ? rnd(-jit, jit) : 0)));
                    }
                    return new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.05);
                };
                for (let i = 0; i < C.segments.length - 1; i++) {
                    const r = C.radiusAt((i + 0.5) / C.segments.length);
                    const set = [];
                    for (let v = 0; v < 3; v++) {
                        const curve = zig(r, C.segLen * 1.6, 0.007);
                        const b = fxMesh(mesh(new THREE.TubeGeometry(curve, 14, 0.00075, 3, false), 'sk_bolt'));
                        const gl = fxMesh(mesh(new THREE.TubeGeometry(curve, 14, 0.0024, 4, false), 'sk_boltHalo'));
                        b.add(gl);
                        b.visible = false;
                        C.segments[i].add(b);
                        set.push(b);
                    }
                    bolts.push(set);
                }
                // bola plasma di ujung + percikan listrik
                tipOrb({ size: 0.09, colA: 0x9feaff, colB: 0x9feaff, gain: 1.6 });
                tipOrb({ size: 0.035, colA: 0xffffff, colB: 0xffffff, gain: 2 });
                alongBlank({ mode: 1, shape: 1, count: 6, size: 0.028, colA: 0xbff6ff, colB: 0x3aa8ff, speed: 1, rMul: 1.8, gain: 1.6 }, 2);
                let next = 0;
                C.anim = (t) => {
                    if (t < next) return;
                    next = t + rnd(0.05, 0.11);
                    for (let i = 0; i < bolts.length; i++) {
                        const on = Math.random() < 0.32 ? Math.floor(Math.random() * 3) : -1;
                        for (let v = 0; v < 3; v++) bolts[i][v].visible = v === on;
                    }
                };
                break;
            }
            // ---------- BAYANG MERAH ----------
            case 'bayang': {
                // sirip pisau tiga arah di gagang depan
                const shape = new THREE.Shape();
                shape.moveTo(0, 0); shape.lineTo(0.022, 0.012); shape.lineTo(0.026, 0.05); shape.lineTo(0.004, 0.11); shape.lineTo(0, 0.1); shape.lineTo(0, 0);
                const finGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.0018, bevelEnabled: true, bevelThickness: 0.0006, bevelSize: 0.0006, bevelSegments: 1 });
                finGeo.translate(0, 0, -0.0009);
                [0, 2.094, 4.189].forEach((a) => {
                    const pivot = new THREE.Group(); pivot.position.y = 0.4; pivot.rotation.y = a + 0.5; h.add(pivot);
                    const f = mesh(finGeo.clone(), 'sk_hexRing'); f.position.x = 0.009; pivot.add(f);
                    const edge = mesh(new THREE.BoxGeometry(0.0012, 0.07, 0.0026), 'sk_neonRed');
                    edge.position.set(0.024, 0.05, 0); edge.rotation.z = 0.25; pivot.add(edge);
                });
                finGeo.dispose();
                // cincin neon merah di tiap ring pemandu + garis neon memanjang di batang
                C.guideInfo.forEach((gi) => {
                    const band = mesh(new THREE.CylinderGeometry(gi.rb * 1.35, gi.rb * 1.35, 0.005, 6), 'sk_neonRed');
                    band.position.y = 0.022; gi.g.add(band);
                });
                for (let i = 0; i < C.segments.length; i += 1) {
                    const r = C.radiusAt((i + 0.5) / C.segments.length);
                    const strip = mesh(new THREE.BoxGeometry(r * 0.35, C.segLen * 0.82, r * 0.2), 'sk_neonRed');
                    strip.position.set(0, C.segLen / 2, r * 0.95); C.segments[i].add(strip);
                }
                // tutup pangkal: mata pisau
                const spike = mesh(new THREE.ConeGeometry(0.0145, 0.045, 6), 'sk_hexRing');
                spike.rotation.x = Math.PI; spike.position.y = -0.018; h.add(spike);
                tipOrb({ size: 0.04, colA: 0xff2a44, colB: 0xff2a44, gain: 1.4 });
                alongBlank({ mode: 3, shape: 0, count: 5, size: 0.02, colA: 0xff3048, colB: 0xff9a40, speed: 0.6, r: 0.012, rMul: 1, gain: 1.4 }, 3);
                break;
            }
            // ---------- API NAGA ----------
            case 'naga': {
                // kepala naga di pangkal: moncong, rahang, tanduk melengkung, mata menyala
                const head = new THREE.Group();
                head.position.y = -0.016; head.rotation.x = Math.PI; head.scale.setScalar(1.35); h.add(head);
                const skull = mesh(new THREE.SphereGeometry(0.019, 14, 10), 'sk_scale'); skull.scale.set(1, 1.25, 1.05); head.add(skull);
                const snout = mesh(new THREE.ConeGeometry(0.013, 0.05, 8), 'sk_obsidian'); snout.position.set(0, 0.036, 0.004); head.add(snout);
                const jaw = mesh(new THREE.ConeGeometry(0.0095, 0.04, 7), 'sk_scale'); jaw.position.set(0, 0.028, -0.009); jaw.rotation.x = -0.35; head.add(jaw);
                [-1, 1].forEach((s) => {
                    const horn = new THREE.Group(); horn.position.set(s * 0.011, -0.006, 0.012); head.add(horn);
                    const pts = [];
                    for (let i = 0; i <= 8; i++) { const k = i / 8; pts.push(new THREE.Vector3(s * k * 0.018, -k * 0.045, k * 0.012 + k * k * 0.02)); }
                    const hc = new THREE.CatmullRomCurve3(pts);
                    const hornGeo = new THREE.TubeGeometry(hc, 10, 0.0032, 6, false);
                    // runcing: perkecil jari-jari menuju ujung
                    const pos = hornGeo.attributes.position;
                    const tmp = new THREE.Vector3();
                    for (let i = 0; i < pos.count; i++) {
                        const ring = Math.floor(i / 7), k = ring / 10;
                        const c = hc.getPoint(Math.min(1, k));
                        tmp.fromBufferAttribute(pos, i).sub(c).multiplyScalar(1 - k * 0.85).add(c);
                        pos.setXYZ(i, tmp.x, tmp.y, tmp.z);
                    }
                    hornGeo.computeVertexNormals();
                    horn.add(mesh(hornGeo, 'sk_horn'));
                    const eye = mesh(new THREE.SphereGeometry(0.0034, 8, 6), 'sk_eye'); eye.position.set(s * 0.0105, 0.012, 0.0125); eye.scale.set(1, 0.6, 0.6); head.add(eye);
                });
                // sirip punggung naga di sisi atas (+Z) batang, makin kecil ke ujung
                for (let i = 0; i < 14; i++) {
                    const u = 0.03 + i * 0.062;
                    const a = at(u);
                    const s = 1 - u * 0.75;
                    const spine = mesh(new THREE.ConeGeometry(0.0042 * s, 0.022 * s, 4), i % 2 ? 'sk_obsidian' : 'sk_ember');
                    spine.position.set(0, a.y, a.r + 0.008 * s); spine.rotation.x = Math.PI / 2 - 0.55; a.seg.add(spine);
                }
                // api di sepanjang batang + bara melayang + nyala di ujung
                alongBlank({ mode: 0, shape: 0, count: 16, size: 0.05, colA: 0xfff0a0, colB: 0xff3a00, speed: 0.9, rise: 0.13, rMul: 1, gain: 1.5 }, 2);
                alongBlank({ mode: 0, shape: 0, count: 4, size: 0.016, colA: 0xffd36a, colB: 0xff5a10, speed: 0.35, rise: 0.4, rMul: 1.4, gain: 1.8 }, 3, 1);
                const flame = points({ mode: 0, shape: 0, count: 22, size: 0.075, colA: 0xffffc0, colB: 0xff2a00, speed: 1.2, rise: 0.16, len: 0.01, r: 0.003, gain: 1.6 });
                flame.position.copy(C.tip.position); C.last.add(flame);
                const fl2 = points({ mode: 0, shape: 0, count: 10, size: 0.07, colA: 0xffd080, colB: 0xff4000, speed: 1.4, rise: 0.12, len: 0.01, r: 0.004, gain: 1.4 });
                fl2.position.set(0, -0.06, 0); head.add(fl2);
                break;
            }
            // ---------- KRISTAL BEKU ----------
            case 'es': {
                const shard = (len, w, key) => {
                    const g = new THREE.OctahedronGeometry(1, 0);
                    g.scale(w, len, w);
                    return mesh(g, key || 'sk_crystal');
                };
                // gugusan kristal di gagang belakang (mengarah keluar & ke pangkal)
                for (let i = 0; i < 9; i++) {
                    const a = (i / 9) * Math.PI * 2 + rnd(-0.2, 0.2);
                    const s = shard(rnd(0.018, 0.034), rnd(0.004, 0.007));
                    s.position.set(Math.cos(a) * 0.015, rnd(0.03, 0.08), Math.sin(a) * 0.015);
                    s.rotation.set(Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1 + 0.4);
                    h.add(s);
                }
                const cap = shard(0.04, 0.012); cap.position.y = -0.02; h.add(cap);
                // kristal kecil di tiap ring pemandu (sisi atas)
                C.guideInfo.forEach((gi, i) => {
                    const s = shard(0.014 * (1 - i * 0.08), 0.0035);
                    s.position.set(0, 0, gi.rb + 0.006); s.rotation.x = Math.PI / 2 - 0.5; gi.g.add(s);
                    const s2 = shard(0.009, 0.0025);
                    s2.position.set(gi.rb * 0.9, 0.004, gi.rb * 0.6); s2.rotation.set(0.6, 0, -0.9); gi.g.add(s2);
                });
                // mahkota es di ujung
                const crown = new THREE.Group(); crown.position.copy(C.tip.position); C.last.add(crown);
                for (let i = 0; i < 5; i++) {
                    const a = (i / 5) * Math.PI * 2;
                    const s = shard(0.016, 0.003, 'sk_iceGlow');
                    s.position.set(Math.cos(a) * 0.006, -0.008, Math.sin(a) * 0.006); s.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
                    crown.add(s);
                }
                tipOrb({ size: 0.05, colA: 0x9fe8ff, colB: 0x9fe8ff, gain: 1.3 });
                // salju turun + kilau beku
                alongBlank({ mode: 2, shape: 3, count: 4, size: 0.02, colA: 0xffffff, colB: 0xbfefff, speed: 0.18, rise: 0.5, rMul: 1.6, gain: 1.1 }, 3);
                alongBlank({ mode: 1, shape: 1, count: 6, size: 0.026, colA: 0xffffff, colB: 0x8fdcff, speed: 1, rMul: 1.5, gain: 1.4 }, 2, 1);
                break;
            }
            // ---------- NEON AURORA ----------
            case 'aurora': {
                // cincin neon melayang di sekitar batang (mengapung naik-turun & berputar)
                const rings = [];
                [0.12, 0.3, 0.48, 0.66, 0.82].forEach((u, i) => {
                    const a = at(u);
                    const ring = fxMesh(mesh(new THREE.TorusGeometry(a.r * 2.6 + 0.004, 0.0011, 6, 28), 'sk_neonRing'));
                    ring.rotation.x = Math.PI / 2; ring.position.y = a.y; a.seg.add(ring);
                    rings.push({ ring, y: a.y, ph: i * 1.3 });
                });
                // pangkal: kristal prisma pelangi
                const prism = mesh(new THREE.OctahedronGeometry(0.016, 0), 'sk_aurora'); prism.scale.set(1, 1.6, 1); prism.position.y = -0.016; h.add(prism);
                tipOrb({ size: 0.05, colA: 0xb6ffe0, colB: 0xb6ffe0, gain: 1.4 });
                alongBlank({ mode: 3, shape: 0, count: 6, size: 0.022, colA: 0x5bffb0, colB: 0xd45bff, speed: 0.8, r: 0.01, rMul: 1, gain: 1.5 }, 2);
                C.anim = (t) => {
                    for (let i = 0; i < rings.length; i++) {
                        const R = rings[i];
                        R.ring.position.y = R.y + Math.sin(t * 1.6 + R.ph) * 0.012;
                        R.ring.rotation.y = t * 0.8 + R.ph;
                        R.ring.rotation.z = Math.sin(t * 1.1 + R.ph) * 0.25;
                    }
                    prism.rotation.y = t * 0.9;
                };
                break;
            }
            // ---------- RUNE KOSMIK ----------
            case 'kosmik': {
                // cincin rune bertulisan yang mengorbit miring
                const orbits = [];
                [0.18, 0.46, 0.72].forEach((u, i) => {
                    const a = at(u);
                    const piv = new THREE.Group(); piv.position.y = a.y; a.seg.add(piv);
                    const rr = a.r * 3 + 0.01;
                    const band = fxMesh(mesh(new THREE.CylinderGeometry(rr, rr, 0.006, 40, 1, true), 'sk_runeBand'));
                    piv.add(band);
                    const edge = fxMesh(mesh(new THREE.TorusGeometry(rr, 0.0007, 4, 40), 'sk_runeGlow'));
                    edge.rotation.x = Math.PI / 2; edge.position.y = 0.003; piv.add(edge);
                    orbits.push({ piv, ph: i * 2.1, sp: 0.6 + i * 0.25 });
                });
                // bulan sabit di pangkal
                const moonShape = new THREE.Shape();
                moonShape.absarc(0, 0, 0.024, Math.PI * 0.15, Math.PI * 1.85, false);
                moonShape.absarc(0.011, 0, 0.019, Math.PI * 1.75, Math.PI * 0.25, true);
                const moonGeo = new THREE.ExtrudeGeometry(moonShape, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.0012, bevelSize: 0.001, bevelSegments: 2, curveSegments: 18 });
                moonGeo.translate(0, 0, -0.002);
                const moon = mesh(moonGeo, 'sk_moon'); moon.position.set(0, -0.022, 0); moon.rotation.z = Math.PI / 2; h.add(moon);
                // bintang 4 sudut di ujung
                tipOrb({ size: 0.06, colA: 0xc7a8ff, colB: 0xc7a8ff, gain: 1.4 });
                const star = points({ mode: 4, shape: 1, count: 1, size: 0.09, colA: 0xffffff, colB: 0xffffff, gain: 1.6 });
                star.position.copy(C.tip.position); C.last.add(star);
                alongBlank({ mode: 3, shape: 1, count: 6, size: 0.026, colA: 0xffffff, colB: 0xb48cff, speed: 0.5, r: 0.014, rMul: 1, gain: 1.4 }, 2);
                alongBlank({ mode: 1, shape: 1, count: 5, size: 0.02, colA: 0xffe9a8, colB: 0xc7a8ff, speed: 1, rMul: 2.2, gain: 1.4 }, 3, 1);
                C.anim = (t) => {
                    for (let i = 0; i < orbits.length; i++) {
                        const o = orbits[i];
                        o.piv.rotation.y = t * o.sp + o.ph;
                        o.piv.rotation.x = 0.45 * Math.sin(t * 0.7 + o.ph);
                        o.piv.rotation.z = 0.35 * Math.cos(t * 0.5 + o.ph);
                    }
                    moon.rotation.y = Math.sin(t * 0.8) * 0.4;
                };
                break;
            }
        }

        // penggerak: satu mesh joran menjalankan animasi bentuk + material tiap kali digambar
        let driver = null;
        C.root.traverse((o) => { if (!driver && o.isMesh) driver = o; });
        if (driver) {
            driver.onBeforeRender = () => {
                const t = performance.now() / 1000;
                tickMats(t);
                if (C.anim) C.anim(t);
            };
        }
        return { dispose() { dispose.forEach((d) => d.dispose && d.dispose()); } };
    }

    const API = {
        TIERS,
        list(rodId) { return Object.keys(SKINS).map(k => SKINS[k]).filter(s => !rodId || s.rod === rodId); },
        ids() { return Object.keys(SKINS); },
        byId(id) { return SKINS[id] || null; },
        get(rodId, skinId) { const s = SKINS[skinId]; return s && s.rod === rodId ? s : null; },
        // 'karbon' atau 'karbon-petir' -> { rod, skin }
        parseGear(g) {
            const s = String(g || '');
            if (SKINS[s]) return { rod: SKINS[s].rod, skin: s };
            return { rod: (typeof FISHING_ROD_TYPES !== 'undefined' && FISHING_ROD_TYPES[s]) ? s : null, skin: null };
        },
        mat,
        decorate
    };
    window.PandoraRodSkins = API;
    window.FISHING_ROD_SKINS = SKINS;
})();
