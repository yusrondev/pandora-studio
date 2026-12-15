/* =========================================================
   GEAR MEMANCING: joran, reel spinning, pelampung, kail, umpan, pemberat
   Semua model dibuat prosedural (tanpa file aset). Warna diambil dari peta "Fisher":
   gabus & kayu hangat, hijau lumut, logam perunggu kusam, dan aksen merah bata seperti
   kemeja flanel si pemancing, supaya gear menyatu dengan cahaya senja dan air hijau toska.
   Sumbu lokal joran: +Y dari pangkal ke ujung, -Z sisi bawah (reel & ring), +X kanan.
   ========================================================= */
const FISHING_BOBBER_SCALE = 1.6;
const _lineAmb = new THREE.Color();
const FISHING_COLORS = {
    cork: 0xa98b62,
    corkDark: 0x7c6243,
    cord: 0x5b4331,
    bamboo: 0xbc9d63,
    bambooNode: 0x7a5c33,
    carbon: 0x3a4332,
    thread: 0x3b4a2d,       // ikatan ring: hijau lumut
    threadAlt: 0x7e2f22,    // ikatan pemanis: merah bata flanel
    trim: 0xb08a4a,         // perunggu
    guideFrame: 0x2a2a27,
    guideRing: 0x8f9699,
    reelBody: 0x3d3c35,
    reelBodyVintage: 0x4a3f2c,
    reelSpool: 0x9a988b,
    reelAccent: 0xa0763c,
    rubber: 0x22221f,
    line: 0xdfe2cc,
    bobberTip: 0xc4472c,
    bobberBody: 0xe9dfc4,
    bobberBase: 0x37452f,
    bobberBand: 0x23231f,
    hook: 0x3b3227,
    sinker: 0x68696a,
    worm: 0x8b4a3e,
    pellet: 0xc9a46a,
    shrimp: 0xd59478
};

// Empat joran dengan watak berbeda. Tiap joran membawa umpannya sendiri (tackle), jadi pemain cukup memilih joran.
//  cast: jarak lempar [min, maks] m · reelSpeed: m/detik per ketukan · strength: batas tegangan senar
//  flex: kelenturan, meredam hentakan ketukan saat ikan menarik · biteWindow: detik untuk menyentak saat pelampung tenggelam
//  look: material tiap bagian (lihat PandoraFishingGear.mat) + warna ikon roda
const FISHING_ROD_TYPES = {
    bambu: {
        id: 'bambu',
        price: 0,           // joran awal
        name: 'Joran Bambu',
        short: 'Bambu',
        desc: 'Bambu berpernis, lentur sekali: hentakan ikan teredam. Lemparan pendek, cocok untuk pemula.',
        length: 2.4,
        cast: [5, 13],
        reelSpeed: 0.55,
        strength: 0.82,
        flex: 0.5,
        biteWindow: 1.35,
        look: { blank: 'bamboo', nodes: true, radius: [0.0112, 0.0036], thread: 'threadAlt', band: 'threadAlt', handle: 'cord', seat: 'seatBrass',
            reel: { body: 'reelBodyVintage', accent: 'reelAccent', knob: 'cork' }, icon: '#c9a86a' }
    },
    karbon: {
        id: 'karbon',
        price: 180,
        name: 'Joran Karbon',
        short: 'Karbon',
        desc: 'Karbon hijau zaitun yang seimbang di semua hal: lempar, senar, dan gulungan.',
        length: 2.25,
        cast: [7, 19],
        reelSpeed: 0.75,
        strength: 1,
        flex: 0.3,
        biteWindow: 1.0,
        look: { blank: 'carbon', radius: [0.0098, 0.003], thread: 'thread', handle: 'cork', seat: 'seatCarbon',
            reel: { body: 'reelBody', accent: 'rubber', knob: 'rubber' }, icon: '#7d9467' }
    },
    fiber: {
        id: 'fiber',
        price: 900,
        name: 'Joran Fiber Merah',
        short: 'Fiber',
        desc: 'Fiber tebal merah bata dengan reel besi. Senar paling kuat untuk ikan besar, tapi kaku dan gulungannya berat.',
        length: 2.1,
        cast: [6, 15],
        reelSpeed: 0.6,
        strength: 1.4,
        flex: 0.12,
        biteWindow: 0.85,
        look: { blank: 'fiberRed', radius: [0.0125, 0.0045], thread: 'threadCream', band: 'threadCream', handle: 'rubber', seat: 'seatSteel',
            reel: { body: 'reelBodyGun', accent: 'reelAccent', knob: 'rubber' }, icon: '#b4503a' }
    },
    ultralight: {
        id: 'ultralight',
        price: 450,
        name: 'Joran Ultralight',
        short: 'Ultralight',
        desc: 'Ramping biru petang dengan reel cepat. Lemparan terjauh dan gulungan kilat, tapi senar tipis mudah putus saat ikan melawan.',
        length: 2.5,
        cast: [8, 23],
        reelSpeed: 1.0,
        strength: 0.72,
        flex: 0.35,
        biteWindow: 1.25,
        look: { blank: 'blankTeal', radius: [0.0088, 0.0026], thread: 'threadAmber', handle: 'cork', seat: 'seatSteel',
            reel: { body: 'reelBodyLight', accent: 'reelAccent', knob: 'cork' }, icon: '#5f98a6' }
    }
};
// nilai 0..1 untuk batang spesifikasi di roda L1
function fishingRodStats(t) {
    const n = (v, a, b) => Math.max(0.08, Math.min(1, (v - a) / (b - a)));
    return [
        ['Jarak lempar', n(t.cast[1], 9, 24)],
        ['Kekuatan senar', n(t.strength, 0.5, 1.45)],
        ['Gulungan', n(t.reelSpeed, 0.4, 1.05)],
        ['Kelenturan', n(t.flex, 0, 0.55)],
        ['Waktu sentak', n(t.biteWindow, 0.6, 1.4)]
    ];
}

// Umpan: dibeli di Toko lalu dipasang bebas ke joran mana pun (per joran). Tanpa umpan terpasang = cacing.
//  price: harga di Toko (0 = sudah dimiliki) · look: bentuk umpan di kail · prefers: ketertarikan tiap jenis ikan
const FISHING_TACKLE_TYPES = {
    cacing: {
        id: 'cacing', price: 0, look: 'worm', icon: '#b5655a',
        name: 'Umpan Cacing', short: 'Cacing',
        desc: 'Cacing tanah gratis. Cepat disambar ikan kecil yang rajin makan.',
        hookScale: 0.85, biteRate: 1.25, sizeBias: 0,
        prefers: { Wader: 1, Trout: 0.9, Nila: 0.85, Mas: 0.5, Koi: 0.3, Lele: 0.6, Mujair: 0.9, Gurame: 0.4, Patin: 0.5, Baung: 0.85, Gabus: 0.6, Toman: 0.4, Arwana: 0.3, Dewa: 0.5 },
        stats: { sambaran: 0.9, ukuran: 0.35 }
    },
    pelet: {
        id: 'pelet', price: 150, look: 'pellet', icon: '#c9a46a',
        name: 'Umpan Pelet', short: 'Pelet',
        desc: 'Pelet harum. Ikan pemakan dasar seperti mas, koi, dan patin paling suka.',
        hookScale: 1, biteRate: 1, sizeBias: 0.15,
        prefers: { Mas: 1, Koi: 1, Nila: 0.8, Lele: 0.5, Wader: 0.3, Trout: 0.2, Mujair: 0.9, Gurame: 0.85, Patin: 0.95, Baung: 0.4, Gabus: 0.2, Toman: 0.15, Arwana: 0.3, Dewa: 0.9 },
        stats: { sambaran: 0.65, ukuran: 0.6 }
    },
    lumut: {
        id: 'lumut', price: 220, look: 'moss', mat: 'moss', icon: '#7f9c4a',
        name: 'Umpan Lumut', short: 'Lumut',
        desc: 'Gumpalan lumut & dedak. Umpan andalan untuk ikan pemakan tumbuhan.',
        hookScale: 0.95, biteRate: 1.05, sizeBias: 0.1,
        prefers: { Gurame: 1, Nila: 1, Mujair: 1, Koi: 0.9, Dewa: 0.85, Mas: 0.6, Wader: 0.4, Patin: 0.4, Trout: 0.1, Lele: 0.15, Baung: 0.15, Gabus: 0.05, Toman: 0.05, Arwana: 0.1 },
        stats: { sambaran: 0.75, ukuran: 0.5 }
    },
    udang: {
        id: 'udang', price: 320, look: 'shrimp', icon: '#d59478',
        name: 'Umpan Udang', short: 'Udang',
        desc: 'Udang segar di kail besar. Sambaran jarang, tapi ikan dasar besar tergoda.',
        hookScale: 1.2, biteRate: 0.75, sizeBias: 0.35,
        prefers: { Lele: 1, Trout: 0.85, Mas: 0.6, Nila: 0.4, Koi: 0.4, Wader: 0.1, Mujair: 0.4, Gurame: 0.5, Patin: 0.7, Baung: 1, Gabus: 0.9, Toman: 0.85, Arwana: 0.7, Dewa: 0.6 },
        stats: { sambaran: 0.4, ukuran: 0.85 }
    },
    anakan: {
        id: 'anakan', price: 700, look: 'minnow', mat: 'minnow', icon: '#9fb4c4',
        name: 'Umpan Ikan Kecil', short: 'Ikan Kecil',
        desc: 'Ikan kecil hidup. Memancing ikan predator buas & legendaris.',
        hookScale: 1.35, biteRate: 0.6, sizeBias: 0.5,
        prefers: { Toman: 1, Gabus: 1, Arwana: 1, Trout: 0.8, Patin: 0.75, Lele: 0.7, Baung: 0.6, Dewa: 0.7, Mas: 0.15, Koi: 0.1, Nila: 0.1, Wader: 0.05, Mujair: 0.1, Gurame: 0.1 },
        stats: { sambaran: 0.3, ukuran: 1 }
    }
};
// jenis ikan yang paling mudah didapat dengan umpan ini (ketertarikan >= 0.85), urut terkuat
function fishingBaitTargets(id) {
    const t = FISHING_TACKLE_TYPES[id];
    if (!t) return [];
    return Object.keys(t.prefers).filter(n => t.prefers[n] >= 0.85).sort((a, b) => t.prefers[b] - t.prefers[a]);
}

const PandoraFishingGear = {
    textures: {},
    materials: {},

    // ---------- Tekstur kanvas kecil (gabus, serat bambu, lilitan tali) ----------
    canvasTexture(key, w, h, paint) {
        if (this.textures[key]) return this.textures[key];
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        paint(canvas.getContext('2d'), w, h);
        const tex = new THREE.CanvasTexture(canvas);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = 4;
        if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
        this.textures[key] = tex;
        return tex;
    },

    corkTexture() {
        return this.canvasTexture('cork', 64, 256, (g, w, h) => {
            g.fillStyle = '#a98b62';
            g.fillRect(0, 0, w, h);
            // cincin gabus tersusun (pita mendatar) lalu bintik pori gelap dan terang
            for (let y = 0; y < h; y += 9 + Math.random() * 6) {
                g.fillStyle = `rgba(${90 + Math.random() * 30},${70 + Math.random() * 20},${45 + Math.random() * 15},0.18)`;
                g.fillRect(0, y, w, 1.5);
            }
            for (let i = 0; i < 900; i++) {
                const dark = Math.random() < 0.65;
                g.fillStyle = dark ? `rgba(70,50,30,${0.25 + Math.random() * 0.45})` : `rgba(215,190,150,${0.2 + Math.random() * 0.35})`;
                const r = Math.random() < 0.08 ? 1.6 + Math.random() * 1.6 : 0.4 + Math.random() * 0.9;
                g.beginPath();
                g.ellipse(Math.random() * w, Math.random() * h, r * 1.3, r, 0, 0, Math.PI * 2);
                g.fill();
            }
        });
    },

    bambooTexture() {
        return this.canvasTexture('bamboo', 64, 256, (g, w, h) => {
            const grad = g.createLinearGradient(0, 0, w, 0);
            grad.addColorStop(0, '#b09056');
            grad.addColorStop(0.5, '#c6a86e');
            grad.addColorStop(1, '#ab8b52');
            g.fillStyle = grad;
            g.fillRect(0, 0, w, h);
            // serat memanjang searah batang
            for (let i = 0; i < 140; i++) {
                const x = Math.random() * w;
                g.strokeStyle = Math.random() < 0.5 ? `rgba(95,70,35,${0.12 + Math.random() * 0.2})` : `rgba(230,205,150,${0.1 + Math.random() * 0.2})`;
                g.lineWidth = 0.5 + Math.random();
                g.beginPath();
                g.moveTo(x, 0);
                g.lineTo(x + (Math.random() - 0.5) * 3, h);
                g.stroke();
            }
        });
    },

    wrapTexture() {
        return this.canvasTexture('wrap', 32, 128, (g, w, h) => {
            g.fillStyle = '#5b4331';
            g.fillRect(0, 0, w, h);
            // lilitan tali rotan: garis miring rapat dengan sorot halus
            for (let y = -w; y < h + w; y += 4) {
                g.strokeStyle = 'rgba(150,115,80,0.55)';
                g.lineWidth = 1.4;
                g.beginPath();
                g.moveTo(0, y);
                g.lineTo(w, y + 2.2);
                g.stroke();
                g.strokeStyle = 'rgba(30,20,12,0.6)';
                g.lineWidth = 0.8;
                g.beginPath();
                g.moveTo(0, y + 2.2);
                g.lineTo(w, y + 4.4);
                g.stroke();
            }
        });
    },

    mat(key) {
        if (this.materials[key]) return this.materials[key];
        const C = FISHING_COLORS;
        const std = (p) => new THREE.MeshStandardMaterial(p);
        let m;
        switch (key) {
            case 'cork': m = std({ color: 0xffffff, map: this.corkTexture(), roughness: 0.93, metalness: 0 }); break;
            case 'cord': m = std({ color: 0xffffff, map: this.wrapTexture(), roughness: 0.85, metalness: 0 }); break;
            case 'bamboo': m = std({ color: 0xffffff, map: this.bambooTexture(), roughness: 0.38, metalness: 0.02 }); break;
            case 'bambooNode': m = std({ color: C.bambooNode, roughness: 0.42, metalness: 0.02 }); break;
            case 'carbon': m = std({ color: C.carbon, roughness: 0.26, metalness: 0.22 }); break;
            case 'thread': m = std({ color: C.thread, roughness: 0.28, metalness: 0.05 }); break;
            case 'threadAlt': m = std({ color: C.threadAlt, roughness: 0.28, metalness: 0.05 }); break;
            case 'trim': m = std({ color: C.trim, roughness: 0.32, metalness: 0.75 }); break;
            case 'guideFrame': m = std({ color: C.guideFrame, roughness: 0.3, metalness: 0.85 }); break;
            case 'guideRing': m = std({ color: C.guideRing, roughness: 0.2, metalness: 0.7 }); break;
            case 'reelBody': m = std({ color: C.reelBody, roughness: 0.42, metalness: 0.55 }); break;
            case 'reelBodyVintage': m = std({ color: C.reelBodyVintage, roughness: 0.45, metalness: 0.6 }); break;
            case 'reelSpool': m = std({ color: C.reelSpool, roughness: 0.28, metalness: 0.78 }); break;
            case 'reelAccent': m = std({ color: C.reelAccent, roughness: 0.33, metalness: 0.72 }); break;
            case 'rubber': m = std({ color: C.rubber, roughness: 0.88, metalness: 0 }); break;
            case 'lineSpool': m = std({ color: C.line, roughness: 0.55, metalness: 0 }); break;
            case 'seatCarbon': m = std({ color: 0x34382f, roughness: 0.45, metalness: 0.35 }); break;
            case 'seatBrass': m = std({ color: 0x8f7446, roughness: 0.38, metalness: 0.65 }); break;
            case 'seatSteel': m = std({ color: 0x8d9296, roughness: 0.3, metalness: 0.8 }); break;
            case 'fiberRed': m = std({ color: 0x7a2a1f, roughness: 0.2, metalness: 0.08 }); break;
            case 'blankTeal': m = std({ color: 0x2b4f57, roughness: 0.22, metalness: 0.3 }); break;
            case 'threadCream': m = std({ color: 0xd8ccae, roughness: 0.3, metalness: 0.02 }); break;
            case 'threadAmber': m = std({ color: 0xb07a3a, roughness: 0.3, metalness: 0.1 }); break;
            case 'reelBodyGun': m = std({ color: 0x2c2e30, roughness: 0.35, metalness: 0.65 }); break;
            case 'reelBodyLight': m = std({ color: 0x9fa3a0, roughness: 0.3, metalness: 0.7 }); break;
            case 'bobberTip': m = std({ color: C.bobberTip, roughness: 0.4, metalness: 0, emissive: 0x5a1608, emissiveIntensity: 0.9 }); break;
            case 'bobberBody': m = std({ color: C.bobberBody, roughness: 0.35, metalness: 0 }); break;
            case 'bobberBase': m = std({ color: C.bobberBase, roughness: 0.4, metalness: 0 }); break;
            case 'bobberBand': m = std({ color: C.bobberBand, roughness: 0.4, metalness: 0 }); break;
            case 'hook': m = std({ color: C.hook, roughness: 0.3, metalness: 0.85 }); break;
            case 'sinker': m = std({ color: C.sinker, roughness: 0.55, metalness: 0.5 }); break;
            case 'worm': m = std({ color: 0xa45245, roughness: 0.28, metalness: 0.04 }); break;
            case 'wormBand': m = std({ color: 0xc97b68, roughness: 0.32, metalness: 0.02 }); break;
            case 'pellet': m = std({ color: C.pellet, roughness: 0.88, metalness: 0 }); break;
            case 'pelletDark': m = std({ color: 0x9b7444, roughness: 0.92, metalness: 0 }); break;
            case 'shrimp': m = std({ color: 0xe39b7e, roughness: 0.3, metalness: 0.06 }); break;
            case 'shrimpBand': m = std({ color: 0xc86446, roughness: 0.35, metalness: 0.04 }); break;
            case 'moss': m = std({ color: 0x5c8034, roughness: 0.92, metalness: 0 }); break;
            case 'mossDark': m = std({ color: 0x3b5820, roughness: 0.96, metalness: 0 }); break;
            case 'minnow': m = std({ color: 0xc8d4db, roughness: 0.22, metalness: 0.58 }); break;
            case 'minnowBack': m = std({ color: 0x4b6a7a, roughness: 0.3, metalness: 0.42 }); break;
            case 'baitEye': m = std({ color: 0x101215, roughness: 0.12, metalness: 0.2 }); break;
            default: m = (window.PandoraRodSkins && PandoraRodSkins.mat(key)) || std({ color: 0xff00ff });
        }
        this.materials[key] = m;
        return m;
    },

    // Senar nilon: buram & menulis kedalaman (air butuh itu), tapi warnanya mengikuti terang lingkungan
    // (bukan putih menyala) dan berkilau tipis di bagian yang memantulkan matahari (model kilau rambut
    // Kajiya-Kay, dihitung per titik senar ~30 titik: sangat ringan). Satu material dipakai semua senar.
    lineMaterial() {
        if (this._lineMat) return this._lineMat;
        const mat = new THREE.ShaderMaterial({
            uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
                uBase: { value: new THREE.Color(FISHING_COLORS.line) },
                uSunDir: { value: new THREE.Vector3(0, 1, 0) },
                uSunCol: { value: new THREE.Color(1, 1, 1) },
                uSky: { value: new THREE.Color(0.6, 0.6, 0.6) },
                uGnd: { value: new THREE.Color(0.2, 0.2, 0.2) }
            }]),
            fog: true,
            vertexShader: `attribute vec3 aT; varying vec3 vT; varying vec3 vV;
#include <fog_pars_vertex>
void main(){ vec4 wp = modelMatrix*vec4(position,1.); vT = mat3(modelMatrix)*aT; vV = cameraPosition - wp.xyz;
 vec4 mvPosition = viewMatrix*wp; gl_Position = projectionMatrix*mvPosition;
#include <fog_vertex>
}`,
            fragmentShader: `uniform vec3 uBase; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uGnd; varying vec3 vT; varying vec3 vV;
#include <fog_pars_fragment>
void main(){ vec3 T = normalize(vT + vec3(1e-5)), L = normalize(uSunDir), V = normalize(vV), H = normalize(L + V);
 float tl = dot(T, L), th = dot(T, H);
 float diff = sqrt(max(0., 1. - tl*tl));                 // silinder tipis: terang bila matahari tegak lurus senar
 float spec = pow(sqrt(max(0., 1. - th*th)), 90.);       // garis kilau sempit yang bergeser sepanjang senar
 vec3 amb = mix(uGnd, uSky, .65);
 vec3 col = uBase*(amb*.32 + uSunCol*diff*.22) + uSunCol*spec*.85*step(0., L.y);
 gl_FragColor = vec4(col, 1.);
#include <tonemapping_fragment>
#include <encodings_fragment>
#include <fog_fragment>
}`
        });
        this._lineMat = mat;
        this._lineFrame = -1;
        return mat;
    },

    // Senar neon untuk skin: cahaya lingkungan tetap dipakai (uniform dibagi dengan senar biasa), lalu ditambah
    // pancaran warna skin + denyut energi yang mengalir dari reel ke ujung (aU = posisi 0..1 di sepanjang senar).
    lineMaterialFor(skinId) {
        const base = this.lineMaterial();
        const sk = window.PandoraRodSkins && skinId ? PandoraRodSkins.byId(skinId) : null;
        if (!sk || !sk.line) return base;
        this._lineSkin = this._lineSkin || {};
        if (this._lineSkin[sk.id]) return this._lineSkin[sk.id];
        const L = sk.line, U = base.uniforms;
        const mat = new THREE.ShaderMaterial({
            uniforms: {
                fogColor: U.fogColor, fogNear: U.fogNear, fogFar: U.fogFar, fogDensity: U.fogDensity,
                uSunDir: U.uSunDir, uSunCol: U.uSunCol, uSky: U.uSky, uGnd: U.uGnd,
                uBase: { value: new THREE.Color(L.color) },
                uGlow: { value: new THREE.Color(L.glow || L.color) },
                uGlow2: { value: new THREE.Color(L.glow2 || L.glow || L.color) },
                uTime: { value: 0 },
                uFlow: { value: L.flow == null ? 1 : L.flow },
                uFlick: { value: L.flicker || 0 },
                uCycle: { value: L.cycle ? 1 : 0 }
            },
            fog: true,
            vertexShader: `attribute vec3 aT; attribute float aU; varying vec3 vT; varying vec3 vV; varying float vU;
#include <fog_pars_vertex>
void main(){ vec4 wp = modelMatrix*vec4(position,1.); vT = mat3(modelMatrix)*aT; vV = cameraPosition - wp.xyz; vU = aU;
 vec4 mvPosition = viewMatrix*wp; gl_Position = projectionMatrix*mvPosition;
#include <fog_vertex>
}`,
            fragmentShader: `uniform vec3 uBase; uniform vec3 uGlow; uniform vec3 uGlow2; uniform vec3 uSunDir; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uGnd;
uniform float uTime; uniform float uFlow; uniform float uFlick; uniform float uCycle; varying vec3 vT; varying vec3 vV; varying float vU;
#include <fog_pars_fragment>
vec3 hue(float h){ return clamp(abs(mod(h*6.+vec3(0.,4.,2.),6.)-3.)-1., 0., 1.); }
void main(){ vec3 T = normalize(vT + vec3(1e-5)), L = normalize(uSunDir), V = normalize(vV), H = normalize(L + V);
 float tl = dot(T, L), th = dot(T, H);
 float diff = sqrt(max(0., 1. - tl*tl));
 float spec = pow(sqrt(max(0., 1. - th*th)), 90.);
 vec3 amb = mix(uGnd, uSky, .65);
 vec3 lit = uBase*(amb*.32 + uSunCol*diff*.22) + uSunCol*spec*.85*step(0., L.y);
 float wave = pow(.5 + .5*sin(vU*48. - uTime*7.*uFlow), 6.);
 float flick = 1. - uFlick*step(.82, fract(sin(floor(uTime*18.)*91.7 + vU*7.)*4375.85));
 vec3 g = mix(uGlow, uGlow2, wave);
 if (uCycle > .5) g = mix(hue(fract(vU*1.6 - uTime*.25)), vec3(1.), .15);
 vec3 col = lit*.35 + g*(.95 + wave*1.1)*flick;
 gl_FragColor = vec4(col, 1.);
#include <tonemapping_fragment>
#include <encodings_fragment>
#include <fog_fragment>
}`
        });
        mat.userData.skinLine = true;
        this._lineSkin[sk.id] = mat;
        return mat;
    },

    // Garis senar baru: posisi dinamis + arah (tangen) per titik untuk kilau. Tangen & cahaya dihitung tepat
    // sebelum digambar, jadi pemanggil cukup mengisi posisi seperti biasa.
    makeLine(n) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
        geo.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
        const au = new Float32Array(n);
        for (let i = 0; i < n; i++) au[i] = i / Math.max(1, n - 1);
        geo.setAttribute('aU', new THREE.BufferAttribute(au, 1));
        const line = new THREE.Line(geo, this.lineMaterial());
        line.frustumCulled = false;
        line.raycast = () => {};
        line.onBeforeRender = (r) => {
            this.lineTangents(geo);
            this.updateLineLight(r);
            const u = line.material.uniforms;
            if (u && u.uTime) u.uTime.value = performance.now() / 1000;
        };
        return line;
    },

    lineTangents(geo) {
        const P = geo.attributes.position, T = geo.attributes.aT;
        if (geo.userData.tv === P.version) return; // posisi belum berubah sejak tangen terakhir
        const p = P.array, t = T.array, n = P.count;
        for (let i = 0; i < n; i++) {
            const a = Math.max(0, i - 1) * 3, b = Math.min(n - 1, i + 1) * 3;
            let x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2];
            const l = Math.hypot(x, y, z);
            if (l > 1e-6) { x /= l; y /= l; z /= l; } else { x = 0; y = 1; z = 0; }
            t[i * 3] = x; t[i * 3 + 1] = y; t[i * 3 + 2] = z;
        }
        T.needsUpdate = true;
        geo.userData.tv = P.version;
    },

    // cahaya matahari & langit sekali per frame (siang/malam & cuaca ikut berubah)
    updateLineLight(renderer) {
        const f = renderer && renderer.info ? renderer.info.render.frame : 0;
        if (f === this._lineFrame) return;
        this._lineFrame = f;
        const U = this._lineMat.uniforms;
        if (typeof sunLight !== 'undefined') {
            U.uSunDir.value.copy(sunLight.position).sub(sunLight.target.position).normalize();
            U.uSunCol.value.copy(sunLight.color).multiplyScalar(sunLight.visible ? sunLight.intensity : 0);
        }
        if (typeof hemiLight !== 'undefined') {
            U.uSky.value.copy(hemiLight.color).multiplyScalar(hemiLight.intensity);
            U.uGnd.value.copy(hemiLight.groundColor).multiplyScalar(hemiLight.intensity);
        }
        if (typeof ambientLight !== 'undefined') {
            _lineAmb.copy(ambientLight.color).multiplyScalar(ambientLight.intensity);
            U.uSky.value.add(_lineAmb);
            U.uGnd.value.add(_lineAmb);
        }
    },

    mesh(geo, matKey, shadow = true) {
        const m = new THREE.Mesh(geo, this.mat(matKey));
        m.castShadow = shadow;
        m.receiveShadow = true;
        m.frustumCulled = false;
        m.raycast = () => {};
        return m;
    },

    // Silinder di sumbu Y dari y0 sampai y1
    tube(r0, r1, y0, y1, matKey, radial = 12, open = false) {
        const geo = new THREE.CylinderGeometry(r1, r0, y1 - y0, radial, 1, open);
        geo.translate(0, (y0 + y1) / 2, 0);
        return this.mesh(geo, matKey);
    },

    // Bentuk bulat memanjang (gagang gabus, badan pelampung) dari profil [r, y]
    lathe(profile, matKey, radial = 16) {
        const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0001, r), y));
        return this.mesh(new THREE.LatheGeometry(pts, radial), matKey);
    },

    // ---------- Joran ----------
    // skinId (opsional): skin dari Toko (rod-skins.js) mengganti material, bentuk, hiasan & efek visual
    buildRod(typeId, skinId) {
        const type = FISHING_ROD_TYPES[typeId] || FISHING_ROD_TYPES.karbon;
        const skin = window.PandoraRodSkins ? PandoraRodSkins.get(type.id, skinId) : null;
        const look = skin && skin.look ? Object.assign({}, type.look, skin.look, { reel: Object.assign({}, type.look.reel, skin.look.reel || {}) }) : type.look;
        const facets = look.facets || 0;
        const L = type.length;
        const root = new THREE.Group();
        root.name = 'FishingRod_' + type.id;

        // --- gagang: tutup karet, gabus belakang, dudukan reel, gabus depan
        const handle = new THREE.Group();
        root.add(handle);
        handle.add(this.tube(0.0142, 0.0146, 0, 0.022, 'rubber'));
        const cap = this.mesh(new THREE.SphereGeometry(0.0142, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), 'rubber');
        handle.add(cap);
        const rearProfile = look.rearProfile || [[0.0136, 0.022], [0.0142, 0.06], [0.0144, 0.14], [0.0138, 0.22], [0.0124, 0.262]];
        const rear = this.lathe(rearProfile, look.handle, facets || 16);
        handle.add(rear);
        handle.add(this.tube(0.0128, 0.0128, 0.262, 0.27, 'trim'));
        // dudukan reel
        handle.add(this.tube(0.0104, 0.0104, 0.27, 0.392, look.seat));
        handle.add(this.tube(0.0122, 0.0118, 0.27, 0.285, look.seat));
        handle.add(this.tube(0.0118, 0.0124, 0.368, 0.392, look.seat));
        handle.add(this.tube(0.0127, 0.0127, 0.392, 0.398, 'trim'));
        const foreProfile = [[0.0122, 0.398], [0.0124, 0.43], [0.0116, 0.5], [0.0098, 0.535]];
        handle.add(this.lathe(foreProfile, look.fore || 'cork', facets || 16));
        handle.add(this.tube(0.0093, 0.0089, 0.535, 0.543, 'trim'));
        if (look.band) {
            // pita di atas gabus, seperti ikatan tangan
            handle.add(this.tube(0.0091, 0.0089, 0.543, 0.556, look.band));
        }

        // --- batang (blank) dibagi beberapa ruas agar bisa melengkung
        const blankStart = 0.543;
        const blankLen = L - blankStart;
        const NSEG = 12;
        const segLen = blankLen / NSEG;
        // sedikit lebih tebal dari aslinya: joran asli (ujung 3 mm) hilang dari layar pada jarak kamera game
        const radiusAt = (u) => THREE.MathUtils.lerp(look.radius[0], look.radius[1], Math.pow(u, 0.8));
        const segments = [];
        let parent = root;
        for (let i = 0; i < NSEG; i++) {
            const seg = new THREE.Group();
            seg.position.set(0, i === 0 ? blankStart : segLen, 0);
            parent.add(seg);
            const u0 = i / NSEG, u1 = (i + 1) / NSEG;
            seg.add(this.tube(radiusAt(u0), radiusAt(u1), 0, segLen + 0.0005, look.blank, facets || 10, true));
            segments.push(seg);
            parent = seg;
        }
        // ruas bambu: cincin buku yang sedikit menonjol
        if (look.nodes) {
            const nodes = [0.08, 0.27, 0.45, 0.61, 0.75, 0.87];
            nodes.forEach((u) => {
                const { seg, y } = this.locateOnBlank(segments, segLen, u * blankLen);
                const r = radiusAt(u);
                seg.add(this.tube(r * 1.12, r * 1.12, y - 0.006, y + 0.006, look.node || 'bambooNode', 10));
            });
        }
        // ring pemandu senar di sisi bawah (-Z), makin kecil ke ujung
        const guideU = [0.16, 0.33, 0.49, 0.62, 0.74, 0.84, 0.925];
        const ringR = [0.0135, 0.0098, 0.0074, 0.006, 0.005, 0.0045, 0.004];
        const standoff = [0.03, 0.021, 0.0155, 0.012, 0.0098, 0.0088, 0.008];
        const guides = [];
        const guideInfo = [];
        guideU.forEach((u, gi) => {
            const { seg, y } = this.locateOnBlank(segments, segLen, u * blankLen);
            const rb = radiusAt(u);
            const g = new THREE.Group();
            g.position.set(0, y, 0);
            seg.add(g);
            const cz = -(rb + standoff[gi] + ringR[gi]);
            // dua kaki rangka dari permukaan batang ke ring
            const legLen = Math.hypot(standoff[gi] + ringR[gi] * 0.6, 0.012);
            [-1, 1].forEach((side) => {
                const leg = this.tube(0.0007, 0.0007, 0, legLen, 'guideFrame', 5);
                leg.position.set(0, side * 0.012, -rb);
                leg.rotation.x = -Math.PI / 2 - side * Math.atan2(0.012, standoff[gi] + ringR[gi] * 0.6);
                g.add(leg);
            });
            const ring = this.mesh(new THREE.TorusGeometry(ringR[gi], 0.0012 + ringR[gi] * 0.08, 6, 18), look.ring || 'guideRing');
            ring.rotation.x = Math.PI / 2;
            ring.position.z = cz;
            g.add(ring);
            // ikatan benang di kaki ring + garis perunggu
            g.add(this.tube(rb + 0.0008, rb + 0.0008, -0.016, 0.016, look.thread, 10));
            g.add(this.tube(rb + 0.0009, rb + 0.0009, 0.016, 0.018, 'trim', 10));
            const anchor = new THREE.Object3D();
            anchor.position.set(0, 0, cz);
            g.add(anchor);
            guides.push(anchor);
            guideInfo.push({ g, cz, u, rb, ringR: ringR[gi] });
        });
        // ujung (tip-top)
        const last = segments[NSEG - 1];
        const tipTop = this.mesh(new THREE.TorusGeometry(0.0028, 0.0009, 6, 12), look.ring || 'guideRing');
        tipTop.rotation.x = Math.PI / 2;
        tipTop.position.set(0, segLen, -0.003);
        last.add(tipTop);
        last.add(this.tube(radiusAt(1) + 0.0006, radiusAt(1) + 0.0006, segLen - 0.012, segLen, 'guideFrame', 8));
        const tip = new THREE.Object3D();
        tip.position.set(0, segLen + 0.002, -0.003);
        last.add(tip);

        // --- reel spinning di bawah dudukan
        const reel = this.buildReel(look.reel);
        reel.group.position.set(0, 0.331, -0.0104);
        handle.add(reel.group);

        // bobot kelenturan: ujung paling lentur (aksi progresif)
        const weights = [];
        let sum = 0;
        for (let i = 0; i < NSEG; i++) {
            const w = Math.pow((i + 1) / NSEG, 1.7);
            weights.push(w);
            sum += w;
        }
        for (let i = 0; i < NSEG; i++) weights[i] /= sum;

        // hiasan bentuk & efek visual skin (petir, api, kristal, dsb.); hidup sendiri lewat onBeforeRender
        let fx = null;
        if (skin) {
            fx = PandoraRodSkins.decorate(this, skin, {
                root, handle, segments, segLen, blankStart, blankLen, radiusAt, guideInfo, last, tip, reel, look, length: L
            });
        }

        root.traverse((o) => { if (o.isMesh && !(o.userData && o.userData.fx)) o.castShadow = true; });

        return {
            type,
            skin: skin ? skin.id : null,
            group: root,
            segments,
            weights,
            tip,
            guides,
            reel,
            length: L,
            gripY: 0.325,    // titik genggam tangan kanan (dudukan reel)
            buttY: 0.11,     // tangan kiri di gagang belakang saat melempar
            bend(bx, bz) {
                // bz positif: ujung melengkung ke atas (+Z), bx positif: ke kanan (+X)
                for (let i = 0; i < segments.length; i++) {
                    segments[i].rotation.x = bz * weights[i];
                    segments[i].rotation.z = -bx * weights[i];
                }
            },
            setCrank(angle) {
                reel.handlePivot.rotation.x = angle;
                reel.rotor.rotation.y = -angle * 5.2;
            },
            // posisi kenop reel di ruang lokal joran (untuk target tangan kiri)
            knobLocal(out) {
                root.updateMatrixWorld(true);
                const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
                return reel.knob.getWorldPosition(out).applyMatrix4(inv);
            },
            dispose() {
                root.traverse((o) => {
                    if ((o.isMesh || o.isPoints || o.isLine) && o.geometry) o.geometry.dispose();
                    if (o.material && o.userData && o.userData.ownMat) o.material.dispose();
                });
                if (fx && fx.dispose) fx.dispose();
            }
        };
    },

    locateOnBlank(segments, segLen, distance) {
        const i = Math.min(segments.length - 1, Math.max(0, Math.floor(distance / segLen)));
        return { seg: segments[i], y: distance - i * segLen };
    },

    buildReel(rl) {
        const group = new THREE.Group();
        group.name = 'SpinningReel';
        const bodyMat = rl.body;
        // kaki & batang reel
        const foot = this.mesh(new THREE.BoxGeometry(0.0075, 0.056, 0.0032), bodyMat);
        foot.position.set(0, 0, -0.0016);
        group.add(foot);
        const stem = this.tube(0.0038, 0.0046, 0, 0.044, bodyMat, 8);
        stem.rotation.x = -Math.PI / 2 - 0.12;
        stem.position.set(0, 0.0, -0.002);
        group.add(stem);
        // rumah gigi
        const body = new THREE.Group();
        body.position.set(0, -0.006, -0.066);
        group.add(body);
        const box = this.mesh(new THREE.SphereGeometry(0.025, 18, 14), bodyMat);
        box.scale.set(0.82, 1.05, 1.0);
        body.add(box);
        [-1, 1].forEach((s) => {
            const cover = this.tube(0.0185, 0.0185, -0.002, 0.002, rl.cover || 'reelAccent', 18);
            cover.rotation.z = Math.PI / 2;
            cover.position.x = s * 0.0205;
            body.add(cover);
        });
        // rotor + bail + spool menghadap ke ujung joran
        const rotor = new THREE.Group();
        rotor.position.set(0, 0.026, 0);
        body.add(rotor);
        rotor.add(this.tube(0.019, 0.0235, 0, 0.026, bodyMat, 18));
        [-1, 1].forEach((s) => {
            const arm = this.mesh(new THREE.BoxGeometry(0.004, 0.026, 0.005), bodyMat);
            arm.position.set(s * 0.0235, 0.026, 0);
            rotor.add(arm);
        });
        const bail = this.mesh(new THREE.TorusGeometry(0.0255, 0.0011, 6, 24, Math.PI), (rl.spool || 'reelSpool'));
        bail.rotation.x = Math.PI / 2;
        bail.rotation.z = Math.PI;
        bail.position.set(0, 0.038, 0);
        rotor.add(bail);
        const spool = new THREE.Group();
        spool.position.set(0, 0.03, 0);
        body.add(spool);
        spool.add(this.tube(0.0218, 0.0218, 0, 0.003, (rl.spool || 'reelSpool'), 20));
        spool.add(this.tube(0.0196, 0.0196, 0.003, 0.021, (rl.line || 'lineSpool'), 20));
        spool.add(this.tube(0.0224, 0.0214, 0.021, 0.025, (rl.spool || 'reelSpool'), 20));
        spool.add(this.tube(0.0085, 0.0095, 0.025, 0.036, rl.accent, 12));
        const spoolFront = new THREE.Object3D();
        spoolFront.position.set(0, 0.026, -0.02);
        spool.add(spoolFront);
        // engkol di sisi kiri (-X): diputar tangan kiri
        const handlePivot = new THREE.Group();
        handlePivot.position.set(-0.024, 0, 0);
        body.add(handlePivot);
        const crankArm = this.mesh(new THREE.BoxGeometry(0.0035, 0.05, 0.006), bodyMat);
        crankArm.position.set(-0.003, 0.022, 0);
        handlePivot.add(crankArm);
        const knob = new THREE.Group();
        knob.position.set(-0.012, 0.046, 0);
        handlePivot.add(knob);
        const knobMesh = this.tube(0.0072, 0.0078, -0.011, 0.011, rl.knob, 12);
        knobMesh.rotation.z = Math.PI / 2;
        knob.add(knobMesh);
        const hub = this.tube(0.004, 0.004, -0.003, 0.003, 'reelAccent', 10);
        hub.rotation.z = Math.PI / 2;
        handlePivot.add(hub);
        return { group, rotor, spool, spoolFront, handlePivot, knob };
    },

    // ---------- Pelampung batang (pelampung tegak), titik asal = garis air ----------
    buildBobber() {
        const g = new THREE.Group();
        g.name = 'FishingBobber';
        // badan: atas krem, bawah hijau lumut, dipisah pita gelap tipis
        const upper = [[0.0001, 0.034], [0.006, 0.03], [0.0115, 0.018], [0.0135, 0.004], [0.0136, 0]];
        const lower = [[0.0136, 0], [0.0128, -0.018], [0.0095, -0.038], [0.005, -0.054], [0.0022, -0.06]];
        g.add(this.lathe(upper, 'bobberBody'));
        g.add(this.lathe(lower, 'bobberBase'));
        const band = this.mesh(new THREE.TorusGeometry(0.0137, 0.0012, 6, 20), 'bobberBand');
        band.rotation.x = Math.PI / 2;
        g.add(band);
        // antena: krem lalu merah bata menyala di ujung supaya kelihatan dari jauh
        g.add(this.tube(0.0034, 0.0032, 0.03, 0.052, 'bobberBody', 8));
        g.add(this.tube(0.0034, 0.0034, 0.052, 0.056, 'bobberBand', 8));
        g.add(this.tube(0.0034, 0.0031, 0.056, 0.098, 'bobberTip', 8));
        const tipCap = this.mesh(new THREE.SphereGeometry(0.0031, 8, 6), 'bobberTip');
        tipCap.position.y = 0.098;
        g.add(tipCap);
        // batang bawah dan mata kail kecil
        g.add(this.tube(0.0019, 0.0019, -0.086, -0.058, 'bobberBand', 6));
        const eye = this.mesh(new THREE.TorusGeometry(0.0022, 0.0006, 5, 10), 'guideFrame');
        eye.position.y = -0.089;
        g.add(eye);
        // sedikit lebih besar dari aslinya supaya gerakannya terbaca dari jarak 10-20 m
        g.scale.setScalar(FISHING_BOBBER_SCALE);
        g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
        return g;
    },

    // ---------- Kail + umpan (mata kail di titik asal, menggantung ke -Y) ----------
    buildHook(tackleId) {
        const tackle = FISHING_TACKLE_TYPES[tackleId] || FISHING_TACKLE_TYPES.cacing;
        const g = new THREE.Group();
        g.name = 'FishingHook_' + tackle.id;
        const eye = this.mesh(new THREE.TorusGeometry(0.0016, 0.00055, 5, 10), 'hook');
        eye.position.y = -0.0016;
        g.add(eye);
        g.add(this.tube(0.00065, 0.00065, -0.02, -0.003, 'hook', 6));
        const bend = this.mesh(new THREE.TorusGeometry(0.0056, 0.00065, 6, 14, Math.PI * 1.15), 'hook');
        bend.rotation.z = Math.PI;
        bend.position.set(0.0056, -0.02, 0);
        g.add(bend);
        const end = 2.15 * Math.PI;
        const point = this.mesh(new THREE.ConeGeometry(0.0009, 0.0045, 6), 'hook');
        point.position.set(0.0056 + Math.cos(end) * 0.0056, -0.02 + Math.sin(end) * 0.0056 + 0.0018, 0);
        point.rotation.z = 0.35;
        g.add(point);

        let bait;
        const look = tackle.look || 'worm';
        if (look === 'pellet') {
            bait = new THREE.Group();
            const b1 = this.mesh(new THREE.SphereGeometry(0.0054, 14, 12), 'pellet');
            b1.position.set(0.0058, -0.025, 0);
            b1.scale.set(1.06, 0.94, 0.98);
            bait.add(b1);
            const b2 = this.mesh(new THREE.SphereGeometry(0.0042, 12, 10), 'pelletDark');
            b2.position.set(0.0014, -0.0175, 0.0012);
            b2.scale.set(0.95, 1.05, 0.92);
            bait.add(b2);
            const b3 = this.mesh(new THREE.SphereGeometry(0.0032, 10, 8), 'pellet');
            b3.position.set(0.0092, -0.0205, -0.0014);
            bait.add(b3);
        } else if (look === 'moss') {
            bait = new THREE.Group();
            const puffs = [
                [0.0055, -0.0245, 0, 0.0052, 'moss'],
                [0.0022, -0.019, 0.0018, 0.0044, 'mossDark'],
                [0.0086, -0.021, -0.0015, 0.0041, 'moss'],
                [0.0045, -0.0295, 0.0014, 0.0038, 'mossDark'],
                [0.0068, -0.0165, -0.001, 0.0034, 'moss']
            ];
            puffs.forEach(([x, y, z, r, mk]) => {
                const m = this.mesh(new THREE.DodecahedronGeometry(r, 1), mk);
                m.position.set(x, y, z);
                m.scale.set(1.15, 0.9, 0.95);
                bait.add(m);
            });
        } else if (look === 'shrimp') {
            bait = new THREE.Group();
            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(0.001, -0.0085, 0), new THREE.Vector3(0.0045, -0.016, 0.0016),
                new THREE.Vector3(0.0108, -0.023, 0.0008), new THREE.Vector3(0.012, -0.031, -0.0008),
                new THREE.Vector3(0.0068, -0.0365, -0.0016)
            ]);
            bait.add(this.mesh(new THREE.TubeGeometry(curve, 20, 0.0028, 10, false), 'shrimp'));
            [0.28, 0.5, 0.72].forEach((u) => {
                const p = curve.getPoint(u);
                const t = curve.getTangent(u);
                const ring = this.mesh(new THREE.TorusGeometry(0.0027, 0.00045, 6, 12), 'shrimpBand');
                ring.position.copy(p);
                ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), t);
                bait.add(ring);
            });
            const tail = this.mesh(new THREE.ConeGeometry(0.0034, 0.0068, 8), 'shrimpBand');
            tail.position.set(0.0046, -0.0392, -0.0018);
            tail.rotation.z = 2.25;
            tail.scale.set(1.2, 1, 0.45);
            bait.add(tail);
            [-0.0013, 0.0013].forEach((ez) => {
                const eyeM = this.mesh(new THREE.SphereGeometry(0.00085, 8, 6), 'baitEye');
                eyeM.position.set(0.0025, -0.011, ez);
                bait.add(eyeM);
            });
        } else if (look === 'minnow') {
            bait = new THREE.Group();
            const body = this.mesh(new THREE.SphereGeometry(0.0044, 16, 12), 'minnow');
            body.position.set(0.0068, -0.0245, 0);
            body.scale.set(0.75, 2.55, 0.56);
            body.rotation.z = 0.24;
            bait.add(body);
            const back = this.mesh(new THREE.SphereGeometry(0.0036, 14, 10), 'minnowBack');
            back.position.set(0.0054, -0.0238, 0);
            back.scale.set(0.55, 2.3, 0.45);
            back.rotation.z = 0.24;
            bait.add(back);
            const tail = this.mesh(new THREE.ConeGeometry(0.0042, 0.0075, 6), 'minnowBack');
            tail.position.set(0.0098, -0.0362, 0);
            tail.scale.set(1.1, 1, 0.24);
            tail.rotation.z = 0.26;
            bait.add(tail);
            [-0.0018, 0.0018].forEach((ez) => {
                const eyeM = this.mesh(new THREE.SphereGeometry(0.00095, 8, 6), 'baitEye');
                eyeM.position.set(0.0052, -0.0162, ez);
                bait.add(eyeM);
            });
        } else {
            bait = new THREE.Group();
            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(-0.0005, -0.006, 0), new THREE.Vector3(0.0016, -0.0135, 0.0016),
                new THREE.Vector3(0.0054, -0.0235, 0), new THREE.Vector3(0.0108, -0.0185, -0.0012),
                new THREE.Vector3(0.0134, -0.0275, 0.0022), new THREE.Vector3(0.0088, -0.0375, 0.0036),
                new THREE.Vector3(0.0032, -0.0415, 0.0016)
            ]);
            bait.add(this.mesh(new THREE.TubeGeometry(curve, 28, 0.0019, 10, false), 'worm'));
            const clit = this.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([curve.getPoint(0.24), curve.getPoint(0.32), curve.getPoint(0.4)]), 10, 0.0023, 10, false), 'wormBand');
            bait.add(clit);
        }
        g.add(bait);
        g.scale.setScalar(1.35 * tackle.hookScale);
        return { group: g, bait };
    },

    buildSinker() {
        const m = this.mesh(new THREE.SphereGeometry(0.0034, 10, 8), 'sinker');
        m.scale.set(1, 0.85, 1);
        return m;
    },

    // Ikan cadangan bila Terra Paint tidak aktif: badan lathe dengan warna punggung gelap & perut terang
    buildFallbackFish(color) {
        const prof = [];
        for (let i = 0; i <= 16; i++) {
            const t = i / 16;
            prof.push(new THREE.Vector2(Math.max(0.001, Math.pow(Math.sin(Math.PI * Math.pow(t, 0.75)), 0.9) * 0.11 * (1 - 0.6 * Math.max(0, t - 0.7) / 0.3)), 0.5 - t));
        }
        const geo = new THREE.LatheGeometry(prof, 14);
        geo.rotateX(Math.PI / 2); // sumbu badan ke +Z (kepala)
        geo.scale(0.55, 1, 1);
        const base = new THREE.Color(color || 0x6d7457);
        const belly = new THREE.Color(0xe6e0cc);
        const pos = geo.attributes.position;
        const cols = new Float32Array(pos.count * 3);
        const c = new THREE.Color();
        for (let i = 0; i < pos.count; i++) {
            const k = THREE.MathUtils.smoothstep(pos.getY(i), -0.06, 0.05);
            c.copy(belly).lerp(base, k);
            cols.set([c.r, c.g, c.b], i * 3);
        }
        geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        geo.computeVertexNormals();
        const tail = new THREE.ConeGeometry(0.09, 0.16, 4);
        const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1 });
        const mesh = new THREE.Mesh(geo, mat);
        const tailMesh = new THREE.Mesh(tail, new THREE.MeshStandardMaterial({ color: base, roughness: 0.5 }));
        tailMesh.rotation.x = -Math.PI / 2;
        tailMesh.scale.set(1, 1, 0.15);
        tailMesh.position.z = -0.55;
        tailMesh.castShadow = true;
        tailMesh.receiveShadow = true;
        mesh.add(tailMesh);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        return mesh;
    }
};

window.PandoraFishingGear = PandoraFishingGear;
window.FISHING_ROD_TYPES = FISHING_ROD_TYPES;
window.FISHING_TACKLE_TYPES = FISHING_TACKLE_TYPES;
window.fishingRodStats = fishingRodStats;
window.FISHING_COLORS = FISHING_COLORS;
