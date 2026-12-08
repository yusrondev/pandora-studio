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
        desc: 'Bambu berpernis, lentur sekali: hentakan ikan teredam. Lemparan pendek, umpan cacing untuk ikan kecil yang rajin menyambar.',
        length: 2.4,
        cast: [5, 13],
        reelSpeed: 0.55,
        strength: 0.82,
        flex: 0.5,
        biteWindow: 1.35,
        tackle: 'cacing',
        look: { blank: 'bamboo', nodes: true, radius: [0.0112, 0.0036], thread: 'threadAlt', band: 'threadAlt', handle: 'cord', seat: 'seatBrass',
            reel: { body: 'reelBodyVintage', accent: 'reelAccent', knob: 'cork' }, icon: '#c9a86a' }
    },
    karbon: {
        id: 'karbon',
        price: 180,
        name: 'Joran Karbon',
        short: 'Karbon',
        desc: 'Karbon hijau zaitun yang seimbang di semua hal. Umpan pelet disukai mas, koi, dan nila.',
        length: 2.25,
        cast: [7, 19],
        reelSpeed: 0.75,
        strength: 1,
        flex: 0.3,
        biteWindow: 1.0,
        tackle: 'pelet',
        look: { blank: 'carbon', radius: [0.0098, 0.003], thread: 'thread', handle: 'cork', seat: 'seatCarbon',
            reel: { body: 'reelBody', accent: 'rubber', knob: 'rubber' }, icon: '#7d9467' }
    },
    fiber: {
        id: 'fiber',
        price: 900,
        name: 'Joran Fiber Merah',
        short: 'Fiber',
        desc: 'Fiber tebal merah bata dengan reel besi. Senar paling kuat untuk lele & ikan besar berumpan udang, tapi kaku dan gulungannya berat.',
        length: 2.1,
        cast: [6, 15],
        reelSpeed: 0.6,
        strength: 1.4,
        flex: 0.12,
        biteWindow: 0.85,
        tackle: 'udang',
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
        tackle: 'cacing',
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

const FISHING_TACKLE_TYPES = {
    cacing: {
        id: 'cacing',
        name: 'Kail No.10 · Cacing',
        short: 'Cacing',
        desc: 'Kail kecil dengan cacing tanah. Cepat disambar wader, nila, dan trout.',
        hookScale: 0.85,
        biteRate: 1.25,
        sizeBias: 0,
        prefers: { Wader: 1, Trout: 0.9, Nila: 0.85, Mas: 0.5, Koi: 0.3, Lele: 0.6, Mujair: 0.9, Gurame: 0.4, Patin: 0.5, Baung: 0.8, Gabus: 0.7, Toman: 0.5, Arwana: 0.4, Dewa: 0.6 },
        stats: { sambaran: 0.9, ukuran: 0.35 }
    },
    pelet: {
        id: 'pelet',
        name: 'Kail No.6 · Pelet',
        short: 'Pelet',
        desc: 'Pelet harum untuk ikan mas, koi, dan nila. Ikan pemakan dasar paling suka.',
        hookScale: 1,
        biteRate: 1,
        sizeBias: 0.15,
        prefers: { Mas: 1, Koi: 1, Nila: 0.9, Lele: 0.5, Wader: 0.3, Trout: 0.2, Mujair: 1, Gurame: 1, Patin: 0.9, Baung: 0.4, Gabus: 0.2, Toman: 0.15, Arwana: 0.3, Dewa: 0.8 },
        stats: { sambaran: 0.65, ukuran: 0.6 }
    },
    udang: {
        id: 'udang',
        name: 'Kail No.4 · Udang',
        short: 'Udang',
        desc: 'Kail besar berumpan udang. Sambaran jarang, tapi lele dan trout besar tergoda.',
        hookScale: 1.2,
        biteRate: 0.75,
        sizeBias: 0.35,
        prefers: { Lele: 1, Trout: 0.9, Mas: 0.6, Nila: 0.4, Koi: 0.4, Wader: 0.1, Mujair: 0.4, Gurame: 0.5, Patin: 0.7, Baung: 1, Gabus: 0.9, Toman: 1, Arwana: 0.9, Dewa: 0.7 },
        stats: { sambaran: 0.4, ukuran: 0.9 }
    }
};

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
            case 'worm': m = std({ color: C.worm, roughness: 0.38, metalness: 0 }); break;
            case 'pellet': m = std({ color: C.pellet, roughness: 0.92, metalness: 0 }); break;
            case 'shrimp': m = std({ color: C.shrimp, roughness: 0.45, metalness: 0 }); break;
            default: m = std({ color: 0xff00ff });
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

    // Garis senar baru: posisi dinamis + arah (tangen) per titik untuk kilau. Tangen & cahaya dihitung tepat
    // sebelum digambar, jadi pemanggil cukup mengisi posisi seperti biasa.
    makeLine(n) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
        geo.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
        const line = new THREE.Line(geo, this.lineMaterial());
        line.frustumCulled = false;
        line.raycast = () => {};
        line.onBeforeRender = (r) => { this.lineTangents(geo); this.updateLineLight(r); };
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
        m.receiveShadow = false;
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
    buildRod(typeId) {
        const type = FISHING_ROD_TYPES[typeId] || FISHING_ROD_TYPES.karbon;
        const look = type.look;
        const L = type.length;
        const root = new THREE.Group();
        root.name = 'FishingRod_' + type.id;

        // --- gagang: tutup karet, gabus belakang, dudukan reel, gabus depan
        const handle = new THREE.Group();
        root.add(handle);
        handle.add(this.tube(0.0142, 0.0146, 0, 0.022, 'rubber'));
        const cap = this.mesh(new THREE.SphereGeometry(0.0142, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), 'rubber');
        handle.add(cap);
        const rearProfile = [[0.0136, 0.022], [0.0142, 0.06], [0.0144, 0.14], [0.0138, 0.22], [0.0124, 0.262]];
        const rear = this.lathe(rearProfile, look.handle);
        handle.add(rear);
        handle.add(this.tube(0.0128, 0.0128, 0.262, 0.27, 'trim'));
        // dudukan reel
        handle.add(this.tube(0.0104, 0.0104, 0.27, 0.392, look.seat));
        handle.add(this.tube(0.0122, 0.0118, 0.27, 0.285, look.seat));
        handle.add(this.tube(0.0118, 0.0124, 0.368, 0.392, look.seat));
        handle.add(this.tube(0.0127, 0.0127, 0.392, 0.398, 'trim'));
        const foreProfile = [[0.0122, 0.398], [0.0124, 0.43], [0.0116, 0.5], [0.0098, 0.535]];
        handle.add(this.lathe(foreProfile, 'cork'));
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
            seg.add(this.tube(radiusAt(u0), radiusAt(u1), 0, segLen + 0.0005, look.blank, 10, true));
            segments.push(seg);
            parent = seg;
        }
        // ruas bambu: cincin buku yang sedikit menonjol
        if (look.nodes) {
            const nodes = [0.08, 0.27, 0.45, 0.61, 0.75, 0.87];
            nodes.forEach((u) => {
                const { seg, y } = this.locateOnBlank(segments, segLen, u * blankLen);
                const r = radiusAt(u);
                seg.add(this.tube(r * 1.12, r * 1.12, y - 0.006, y + 0.006, 'bambooNode', 10));
            });
        }
        // ring pemandu senar di sisi bawah (-Z), makin kecil ke ujung
        const guideU = [0.16, 0.33, 0.49, 0.62, 0.74, 0.84, 0.925];
        const ringR = [0.0135, 0.0098, 0.0074, 0.006, 0.005, 0.0045, 0.004];
        const standoff = [0.03, 0.021, 0.0155, 0.012, 0.0098, 0.0088, 0.008];
        const guides = [];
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
            const ring = this.mesh(new THREE.TorusGeometry(ringR[gi], 0.0012 + ringR[gi] * 0.08, 6, 18), 'guideRing');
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
        });
        // ujung (tip-top)
        const last = segments[NSEG - 1];
        const tipTop = this.mesh(new THREE.TorusGeometry(0.0028, 0.0009, 6, 12), 'guideRing');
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

        root.traverse((o) => { if (o.isMesh) o.castShadow = true; });

        return {
            type,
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
                root.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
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
            const cover = this.tube(0.0185, 0.0185, -0.002, 0.002, 'reelAccent', 18);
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
        const bail = this.mesh(new THREE.TorusGeometry(0.0255, 0.0011, 6, 24, Math.PI), 'reelSpool');
        bail.rotation.x = Math.PI / 2;
        bail.rotation.z = Math.PI;
        bail.position.set(0, 0.038, 0);
        rotor.add(bail);
        const spool = new THREE.Group();
        spool.position.set(0, 0.03, 0);
        body.add(spool);
        spool.add(this.tube(0.0218, 0.0218, 0, 0.003, 'reelSpool', 20));
        spool.add(this.tube(0.0196, 0.0196, 0.003, 0.021, 'lineSpool', 20));
        spool.add(this.tube(0.0224, 0.0214, 0.021, 0.025, 'reelSpool', 20));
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
        if (tackle.id === 'pelet') {
            bait = this.mesh(new THREE.SphereGeometry(0.0048, 10, 8), 'pellet');
            bait.position.set(0.0056, -0.0255, 0);
            const bait2 = this.mesh(new THREE.SphereGeometry(0.0036, 8, 6), 'pellet');
            bait2.position.set(0.0012, -0.017, 0.001);
            g.add(bait2);
        } else if (tackle.id === 'udang') {
            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(0.001, -0.008, 0), new THREE.Vector3(0.004, -0.016, 0.002),
                new THREE.Vector3(0.0105, -0.023, 0.001), new THREE.Vector3(0.012, -0.031, -0.001),
                new THREE.Vector3(0.007, -0.036, -0.002)
            ]);
            bait = this.mesh(new THREE.TubeGeometry(curve, 16, 0.0026, 7, false), 'shrimp');
            const tail = this.mesh(new THREE.ConeGeometry(0.003, 0.006, 6), 'shrimp');
            tail.position.set(0.005, -0.039, -0.002);
            tail.rotation.z = 2.2;
            g.add(tail);
        } else {
            const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(0, -0.005, 0), new THREE.Vector3(0.0015, -0.013, 0.0015),
                new THREE.Vector3(0.005, -0.0235, 0), new THREE.Vector3(0.0105, -0.018, -0.0012),
                new THREE.Vector3(0.0135, -0.027, 0.002), new THREE.Vector3(0.009, -0.038, 0.004),
                new THREE.Vector3(0.0035, -0.042, 0.002)
            ]);
            bait = this.mesh(new THREE.TubeGeometry(curve, 24, 0.0017, 6, false), 'worm');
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
        mesh.add(tailMesh);
        mesh.castShadow = true;
        return mesh;
    }
};

window.PandoraFishingGear = PandoraFishingGear;
window.FISHING_ROD_TYPES = FISHING_ROD_TYPES;
window.FISHING_TACKLE_TYPES = FISHING_TACKLE_TYPES;
window.fishingRodStats = fishingRodStats;
window.FISHING_COLORS = FISHING_COLORS;
