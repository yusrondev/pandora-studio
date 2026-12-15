/* =========================================================
   ENGINE MEMANCING
   Alur: pilih joran di roda L1 -> joran di tangan -> tekan/tahan O untuk ancang-ancang
   (joran ke belakang bahu, tenaga terisi) -> lepas O: ayunan ke depan, kail & pelampung terlempar
   -> pelampung mengapung, ikan Terra Paint di sekitar mendekat, mematuk, lalu menyambar
   -> tekan O untuk menyentak -> tarik-ulur: tahan O menggulung, lepas saat senar terlalu tegang
   -> ikan diangkat dari air dan masuk keranjang.
   Animasi tubuh prosedural (fishing-rig.js), senar disimulasikan verlet, ikan memakai bentuk
   dan material yang sama dengan ikan di air supaya yang ditarik adalah ikan yang tadi terlihat.
   ========================================================= */
// harga jual dasar per kelangkaan (koin), lihat PandoraFishing.fishPrice
// jenis suara memancing -> id sampel bawaan di assets/sfx/manifest.json
// keadaan memancing yang boleh memutar engkol reel
const FISH_CRANK_STATES = { settle: 1, reelin: 1, fight: 1, land: 1 };
const FISH_SFX_IDS = { whoosh: 'fish_cast', plop: 'water_plop', bite: 'fish_bite', tick: 'ui_tick', snap: 'fish_line_snap', thud: 'ui_deny', catch: 'ui_catch', coin: 'ui_coin' };
const FISH_PRICE_BASE = { Umum: 6, Sedang: 14, Jarang: 32, Langka: 75, Epik: 180, Legendaris: 480 };
const FISH_SPECIES_INFO = {
    Wader: { name: 'Ikan Wader', a: 0.0105, b: 3.0, power: 0.35, rarity: 'Umum', size: [0.1, 0.17], color: 0x8a948a },
    Trout: { name: 'Ikan Trout', a: 0.0105, b: 3.0, power: 0.85, rarity: 'Jarang', size: [0.28, 0.55], color: 0x6d7457 },
    Nila: { name: 'Ikan Nila', a: 0.0174, b: 3.03, power: 0.55, rarity: 'Umum', size: [0.22, 0.4], color: 0x5f6863 },
    Mas: { name: 'Ikan Mas', a: 0.0158, b: 3.0, power: 0.8, rarity: 'Sedang', size: [0.35, 0.7], color: 0xc48a2c },
    Koi: { name: 'Ikan Koi', a: 0.0158, b: 3.0, power: 0.7, rarity: 'Langka', size: [0.35, 0.7], color: 0xe9e4da },
    Lele: { name: 'Ikan Lele', a: 0.0067, b: 3.05, power: 0.9, rarity: 'Sedang', size: [0.4, 0.75], color: 0x2c2b26 },
    Mujair: { name: 'Ikan Mujair', a: 0.0174, b: 3.0, power: 0.5, rarity: 'Umum', size: [0.15, 0.3], color: 0x3a3e3a },
    Gurame: { name: 'Ikan Gurame', a: 0.02, b: 3.0, power: 0.75, rarity: 'Jarang', size: [0.35, 0.65], color: 0x8c8a6c },
    Patin: { name: 'Ikan Patin', a: 0.009, b: 3.05, power: 1.0, rarity: 'Jarang', size: [0.45, 0.9], color: 0x8e959c },
    Baung: { name: 'Ikan Baung', a: 0.008, b: 3.05, power: 0.85, rarity: 'Sedang', size: [0.3, 0.6], color: 0x6b5a40 },
    Gabus: { name: 'Ikan Gabus', a: 0.0085, b: 3.0, power: 1.0, rarity: 'Jarang', size: [0.3, 0.6], color: 0x3c3a2e },
    Toman: { name: 'Ikan Toman', a: 0.0085, b: 3.02, power: 1.25, rarity: 'Epik', size: [0.6, 1.1], color: 0x33312a },
    Arwana: { name: 'Arwana Emas', a: 0.006, b: 3.05, power: 1.15, rarity: 'Legendaris', size: [0.55, 0.9], color: 0xd9a63a },
    Dewa: { name: 'Ikan Dewa', a: 0.0135, b: 3.0, power: 1.35, rarity: 'Legendaris', size: [0.6, 1.1], color: 0x8f8f7a }
};
// makin langka makin jarang menyambar umpan
const FISH_RARITY_BITE = { Umum: 1, Sedang: 0.85, Jarang: 0.6, Langka: 0.45, Epik: 0.3, Legendaris: 0.18 };
const fishRarityBite = (n) => FISH_RARITY_BITE[(FISH_SPECIES_INFO[n] || {}).rarity] || 0.5;
// Nama tingkat kelangkaan yang tampil di layar (kunci data tetap: Umum..Legendaris)
const FISH_RARITY_LABEL = { Umum: 'Biasa', Sedang: 'Unggul', Jarang: 'Istimewa', Langka: 'Elite', Epik: 'Epik', Legendaris: 'Legendaris' };
const FISH_RARITY_TIER = { Umum: 1, Sedang: 2, Jarang: 3, Langka: 4, Epik: 5, Legendaris: 6 };
function fishRarityLabel(r) { return FISH_RARITY_LABEL[r] || r || ''; }
window.fishRarityLabel = fishRarityLabel;

// Pose joran di ruang badan: g = titik genggam kanan relatif titik tengah dada setinggi bahu
// (x kanan, y atas, z depan, meter untuk tinggi bahu 1.6 m), pitch = sudut joran dari horizontal,
// yaw = belok ke kanan, twist + = dada memutar ke kiri, lean + = condong ke depan,
// lw = bobot tangan kiri, lmode = 'butt' (gagang belakang) / 'knob' (engkol reel).
const FISH_POSES = {
    carry: { g: [0.38, -0.27, 0.39], pitch: 34, yaw: 12, roll: 0, twist: 0, lean: 0, side: 0, lw: 0, lmode: 'butt', poleR: [0.98, -0.46, -0.14], poleL: [-0.55, -0.85, -0.1], curl: 1 },
    ready: { g: [0.16, -0.22, 0.49], pitch: 30, yaw: 4, roll: 0, twist: 0.04, lean: 0.04, side: 0, lw: 1, lmode: 'butt', poleR: [0.88, -0.56, -0.06], poleL: [-1.15, -0.55, 0.55], curl: 1 },
    windup: { g: [0.16, 0.14, 0.34], pitch: 112, yaw: 6, roll: 0.12, twist: -0.48, lean: -0.06, side: 0.04, lw: 1, lmode: 'butt', poleR: [0.92, -0.35, 0.30], poleL: [-1.15, -0.32, 0.88], curl: 1 },
    release: { g: [0.17, 0.02, 0.46], pitch: 64, yaw: 4, roll: 0.05, twist: -0.08, lean: 0.07, side: 0, lw: 1, lmode: 'butt', poleR: [0.85, -0.58, 0.08], poleL: [-1.15, -0.48, 0.68], curl: 1 },
    follow: { g: [0.11, -0.18, 0.58], pitch: 18, yaw: 0, roll: 0, twist: -0.18, lean: 0.10, side: -0.02, lw: 1, lmode: 'butt', poleR: [0.85, -0.60, 0.04], poleL: [-1.25, -0.45, 0.72], curl: 1 },
    flight: { g: [0.11, -0.20, 0.56], pitch: 26, yaw: 0, roll: 0, twist: -0.16, lean: 0.06, side: 0, lw: 1, lmode: 'butt', poleR: [0.85, -0.60, 0.02], poleL: [-1.25, -0.48, 0.68], curl: 1 },
    // lengan kiri memutar engkol: joran agak ke tengah & cukup maju agar kedua lengan bebas dari rompi/saku dada
    wait: { g: [0.15, -0.18, 0.54], pitch: 30, yaw: 2, roll: 0, twist: -0.22, lean: 0.03, side: 0, lw: 1, lmode: 'knob', poleR: [0.92, -0.56, -0.06], poleL: [-1.35, -0.52, 0.55], curl: 1 },
    strike: { g: [0.13, -0.02, 0.43], pitch: 82, yaw: 0, roll: 0, twist: -0.25, lean: -0.12, side: 0, lw: 1, lmode: 'knob', poleR: [0.82, -0.62, -0.10], poleL: [-1.35, -0.60, 0.50], curl: 1 },
    fight: { g: [0.13, -0.13, 0.49], pitch: 54, yaw: 0, roll: 0, twist: -0.22, lean: -0.06, side: 0, lw: 1, lmode: 'knob', poleR: [0.82, -0.68, -0.12], poleL: [-1.38, -0.50, 0.55], curl: 1 },
    lift: { g: [0.13, -0.02, 0.45], pitch: 74, yaw: 0, roll: 0, twist: -0.22, lean: -0.08, side: 0, lw: 1, lmode: 'knob', poleR: [0.82, -0.64, -0.10], poleL: [-1.35, -0.60, 0.50], curl: 1 }
};

const FISH_LINE_MAIN = 22;          // ruas senar ujung joran -> pelampung
const FISH_LINE_LEADER = 6;         // ruas senar pelampung -> kail
const FISH_BOB = FISH_LINE_MAIN;    // indeks titik pelampung (mata bawah)
const FISH_HOOK = FISH_LINE_MAIN + FISH_LINE_LEADER;
const FISH_SINKER = FISH_HOOK - 2;
const FISH_HELD_LINE = 0.55;        // panjang senar menggantung saat joran dibawa
const FISH_LEADER_LEN = 0.42;
const FISH_BOBBER_EYE = 0.089 * FISHING_BOBBER_SCALE; // jarak mata bawah pelampung ke garis air
const FISH_WINDUP_MIN = 0.36;
const FISH_CHARGE_PERIOD = 1.15;
const FISH_GRAVITY = 9.8;
const FISH_STEER_MAX = 0.6;        // radian: joran digeser paling jauh ~34 derajat ke kiri/kanan
const FISH_STEER_SPEED = 0.95;     // radian per detik saat panah ditahan
const FISH_STEER_FIGHT = 3.6;
const FISH_SIDE_LEAN = 0.25;       // tanda & besar condong badan per radian geser saat bertarung      // pengali kecepatan geser saat bertarung: sentakan kiri/kanan cepat & dramatis
const FISH_FLOAT_FOLLOW = 1.1;     // m/detik paling cepat: pelampung menyusul arah joran, melambat saat hampir sampai
const FISH_FLOAT_ACCEL = 0.55;     // m/detik²: pelampung terseret pelan-pelan, tidak langsung melesat
const FISH_FLOAT_SLACK = 0.45;     // m busur yang diambil senar (melengkung) sebelum pelampung ikut bergerak
const FISH_REEL_TAP = 0.32;        // detik engkol berputar untuk satu ketukan O
const FISH_TROPHY_TIME = 4.8;      // detik kamera menyorot ikan tangkapan
// Tarik-ulur berbasis ketukan: O tidak bisa ditahan. Ikan bergantian MENARIK (jangan ketuk: senar bisa putus)
// dan DIAM (ketuk cepat untuk menggulung). Senar kendor terlalu lama saat ikan diam = ikan lepas.
const FISH_TAP_SPIKE_RUN = 0.55;   // lonjakan tegangan satu ketukan saat ikan menarik (dikurangi kelenturan joran)
const FISH_TAP_SPIKE_REST = 0.1;   // ... saat ikan diam
const FISH_SPIKE_DECAY = 2.2;      // per detik: 1-2 ketukan salah dimaafkan, 3-4 beruntun saat ikan menarik = putus
const FISH_SNAP_TIME = 0.45;       // detik di atas batas sebelum senar putus
const FISH_SLACK_LIMIT = 2.6;      // detik senar kendor sebelum ikan melepaskan kail
const FISH_LAND_STAMINA = 0.3;     // ikan baru bisa diangkat bila tenaganya di bawah ini

// Tulang yang ditulis lapisan IK memancing dan dikirim ke pemain lain (urutan tetap)
const FISH_NET_BONES = ['spine', 'spine1', 'spine2', 'neck', 'head', 'rArm', 'rFore', 'rHand', 'lArm', 'lFore', 'lHand'];

const _fv1 = new THREE.Vector3(), _fv2 = new THREE.Vector3(), _fv3 = new THREE.Vector3(), _fv4 = new THREE.Vector3();
const _fq1 = new THREE.Quaternion(), _fq2 = new THREE.Quaternion();
const _fm1 = new THREE.Matrix4();
const _fUp = new THREE.Vector3(0, 1, 0);

function fishEaseInQuad(t) { return t * t; }
function fishEaseOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
function fishLerpAngle(a, b, k) {
    let d = (b - a) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return a + d * k;
}
function fishClonePose(p) {
    return { g: p.g.slice(), pitch: p.pitch, yaw: p.yaw, roll: p.roll, twist: p.twist, lean: p.lean, side: p.side, lw: p.lw, lmode: p.lmode, poleR: p.poleR.slice(), poleL: p.poleL.slice(), curl: p.curl };
}
function fishLerpPose(a, b, t, out) {
    for (let i = 0; i < 3; i++) {
        out.g[i] = a.g[i] + (b.g[i] - a.g[i]) * t;
        out.poleR[i] = a.poleR[i] + (b.poleR[i] - a.poleR[i]) * t;
        out.poleL[i] = a.poleL[i] + (b.poleL[i] - a.poleL[i]) * t;
    }
    ['pitch', 'yaw', 'roll', 'twist', 'lean', 'side', 'lw', 'curl'].forEach((k) => { out[k] = a[k] + (b[k] - a[k]) * t; });
    out.lmode = b.lmode;
    return out;
}

const PandoraFishing = {
    state: 'none',
    stateT: 0,
    rodId: 'bambu',      // awal game hanya punya joran bambu; joran lain dibeli di Toko (tab tas)
    tackleId: 'cacing',   // umpan yang dipasang pemain di joran ini (creel.rodBait), tanpa pasangan = cacing
    rod: null,
    bobber: null,
    hook: null,
    sinker: null,
    lineRod: null,
    lineFree: null,
    built: false,
    equipT: 0,
    weight: 0,
    pose: fishClonePose(FISH_POSES.carry),
    poseTarget: FISH_POSES.carry,
    poseRate: 6,
    leftMode: 'butt',
    leftW: 0,
    aimYaw: null,
    castYaw: null,
    steer: 0,          // geser joran kiri(-)/kanan(+) relatif badan, radian
    steerVis: 0,
    steerVisV: 0,
    thrash: 0,         // tingkat rontaan ikan di kail 0..1 (tampilan & sinkron)
    thrashSt: window.PandoraFishThrash ? PandoraFishThrash.state() : null,      // laju ayun joran (pegas saat bertarung), juga dipakai untuk condong badan
    steerTouch: 0,     // tombol panah layar sentuh
    steerArrowL: false,
    steerArrowR: false,
    castCrosshair: null,
    castCrossMat: null,
    castCrossInner: null,
    reelQueue: 0,      // sisa putaran engkol dari ketukan O
    catchCam: null,
    circleHeld: false,
    releaseQueued: false,
    charge: 0,
    chargeT: 0,
    crank: 0,
    crankSpeed: 0,
    tickAcc: 0,
    bend: { x: 0, z: 0, vx: 0, vz: 0 },
    pitchPrev: null,
    pitchVel: 0,
    handOffset: null,
    // senar
    pts: null, prev: null, inv: null, pinned: null,
    mainLen: FISH_HELD_LINE,
    leaderLen: FISH_LEADER_LEN,
    lastDt: 1 / 60,
    // lemparan & pelampung
    flight: null,
    landing: null,
    onWater: false,
    bob: { x: 0, z: 0, dip: 0, dipV: 0, drift: new THREE.Vector2() },
    tension: 0,
    lineOut: 0,
    // ikan
    candidate: null,
    fish: null,
    fishMesh: null,
    biteT: 0,
    nibbles: 0,
    nextNibble: 0,
    biteWindow: 0,
    baitStolen: false,
    waitT: 0,
    nextCheck: 0,
    virtualAt: 0,
    overload: 0,
    snapped: false,
    creel: { count: 0, best: {}, items: [], seen: {}, coins: 0, rods: ['bambu'], baits: ['cacing'], rodBait: {}, show: null },
    hud: null,
    hintKey: '',

    // ---------- API dipakai roda L1 ----------
    get equipped() { return this.state !== 'none' && this.state !== 'unequip'; },
    get busy() { return !['none', 'held', 'equip', 'unequip'].includes(this.state); },

    // Batas maksimal kedalaman air untuk memancing: air tidak boleh menyentuh bagian bawah perut (tulang Hips)
    isWaterTooDeepToFish() {
        if (window.isFoxShoulderInWater || (typeof isFoxSwimmingDeep !== 'undefined' && isFoxSwimmingDeep)) return true;
        const w = window.wolfCharacter;
        if (!w || !w.root) return false;
        const pos = w.root.position;
        const wi = this.waterInfo(pos.x, pos.z);
        if (!(wi && wi.depth > 0.05 && wi.level === wi.level)) return false;
        const H = window.PandoraHitboxSystem;
        const hips = H && H.resolveBone ? H.resolveBone(w, 'Hips') : null;
        const lowerBellyY = hips ? hips.getWorldPosition(_fv1).y : (pos.y + 0.96);
        return wi.level >= lowerBellyY - 0.02;
    },

    equip(rodId) {
        if (this.isWaterTooDeepToFish()) {
            this.toast('Air terlalu dalam', 'Mundur ke darat atau air lebih dangkal untuk memancing', 'warn');
            return;
        }
        if (this.busy) {
            if (rodId && rodId !== this.rodId) {
                this.toast('Kail sedang di air', 'Gulung kail dulu sebelum mengganti joran', 'warn');
            }
            return;
        }
        if (rodId && FISHING_ROD_TYPES[rodId] && !this.ownsRod(rodId)) {
            this.toast('Joran belum dimiliki', 'Beli ' + FISHING_ROD_TYPES[rodId].name + ' di Toko · tas [I]', 'warn');
            return;
        }
        if (!this.ownsRod(this.rodId)) this.rodId = 'bambu';
        if (rodId && FISHING_ROD_TYPES[rodId]) {
            if (this.rodId !== rodId) {
                this.rodId = rodId;
                if (this.built) this.rebuildRod();
                // joran terakhir yang dipakai ikut tersimpan di akun
                if (window.PandoraAccount && PandoraAccount.isUser()) PandoraAccount.onCreelChanged(this.creel, rodId);
                this.creel.rod = rodId;
                this.gearChanged();
            }
        }
        // umpan yang dipasang pemain di joran ini (dibeli di Toko), bawaan cacing
        const tk = this.baitFor(this.rodId);
        if (tk && tk !== this.tackleId && FISHING_TACKLE_TYPES[tk]) {
            this.tackleId = tk;
            if (this.built) this.rebuildHook();
        }
        this.ensureBuilt();
        if (this.state === 'none' || this.state === 'unequip') {
            this.setState('equip');
            this.equipT = 0;
            this.resetLine(true);
        }
        document.body.classList.add('fishing-rod-equipped');
        this.updateHint(true);
    },

    unequip(instant) {
        if (this.state === 'none') return;
        if (this.busy && !instant) {
            this.toast('Kail sedang di air', 'Gulung kail dulu sebelum melepas joran', 'warn');
            return;
        }
        this.abortFish(true);
        if (instant) {
            this.finishUnequip();
            return;
        }
        this.setState('unequip');
    },

    // Tombol "1" (PC) / tombol Kotak (mobile), saat tangan kosong / memegang joran: keluarkan joran terpilih di Gear, atau simpan kembali ke tangan kosong
    toggleRod() {
        if (typeof isPlayMode === 'undefined' || !isPlayMode) return false;
        if (window.PandoraGearWheel && PandoraGearWheel.isOpen) return false;
        if (window.PandoraGamePaused || window.PandoraUltimateCasting) return false;
        if (window.PandoraCrashFall && PandoraCrashFall.active) return false;
        if (typeof CinematicPlayer !== 'undefined' && CinematicPlayer.active) return false;
        if (typeof ItemSystem !== 'undefined' && ItemSystem.equippedItem) return false;
        const w = window.wolfCharacter;
        if (!w || !w.root || w.isDead || w.isTakingHit) return false;
        if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) return false;
        if (typeof isFoxSwimmingDeep !== 'undefined' && isFoxSwimmingDeep) return false;
        if (window.isFoxShoulderInWater) return false;
        if (window.PandoraDodge && PandoraDodge.active) return false;
        if (window.PandoraBackflip && PandoraBackflip.active) return false;
        if (window.PandoraRockSeat && PandoraRockSeat.state === 'approach') return false;
        if (window.PandoraPebbleThrow && (PandoraPebbleThrow.state === 'aim' || PandoraPebbleThrow.state === 'throw')) return false;

        if (this.state !== 'none' && this.state !== 'unequip') {
            if (this.busy) {
                this.toast('Kail sedang di air', 'Gulung kail dulu sebelum menyimpan pancing', 'warn');
                if (this.sound) this.sound('thud', 0.6);
                return true;
            }
            this.unequip(false);
            if (this.sound) this.sound('tick', 0.6);
            return true;
        }
        const id = (this.rodId && FISHING_ROD_TYPES[this.rodId] && this.ownsRod(this.rodId)) ? this.rodId : 'bambu';
        this.equip(id);
        if (this.state !== 'none' && this.sound) this.sound('tick', 0.7);
        return true;
    },

    setTackle(id) {
        if (!FISHING_TACKLE_TYPES[id]) return;
        this.tackleId = id;
        if (this.built) this.rebuildHook();
        // ganti umpan saat senar di air: kail digulung dulu
        if (this.state === 'wait' || this.state === 'settle') this.startReelIn();
    },

    blocksActions() {
        return this.busy;
    },

    // ---------- Tombol O (lingkaran) / Q ----------
    onCircleDown() {
        if (typeof isPlayMode === 'undefined' || !isPlayMode) return false;
        if (window.PandoraCrashFall && PandoraCrashFall.active) return true;
        if (window.PandoraGearWheel && PandoraGearWheel.isOpen) return true;
        if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) return false;
        // Ambil ikan yang tergeletak di daratan (bisa saat tangan kosong maupun memegang joran, selama tidak sedang bertarung)
        if (!this.busy && window.PandoraFishDrop && PandoraFishDrop.tryPickup()) return true;
        // Makan ikan bakar yang sudah matang di rak masak terdekat
        if (!this.busy && window.PandoraFishCook && PandoraFishCook.tryEat()) return true;
        if (!this.equipped) return false;
        this.circleHeld = true;
        switch (this.state) {
            case 'equip':
            case 'held':
                if (this.isWaterTooDeepToFish()) {
                    this.toast('Air terlalu dalam', 'Mundur ke air lebih dangkal untuk memancing', 'warn');
                    return true;
                }
                if (!this.canCastNow()) return false;
                // tas penuh: tidak melempar; ingatkan untuk membuang ikan dulu
                if (this.bagFull()) { this.warnBagFull(); return true; }
                this.startWindup();
                return true;
            case 'wait':
                if (this.biteWindow > 0) this.startStrike(true);
                else if (this.candidate && this.candidate.nibbling) this.startStrike(false);
                else this.startReelIn();
                return true;
            case 'reelin':
                // satu ketukan = satu putaran engkol pendek; ditahan = terus menggulung
                this.reelQueue = Math.max(this.reelQueue, FISH_REEL_TAP);
                return true;
            case 'fight':
                // tarik-ulur: hanya ketukan yang menggulung, menahan O tidak berbuat apa-apa
                this.fightTap();
                return true;
            case 'trophy':
                this.finishTrophy();
                return true;
            default:
                return this.busy;
        }
    },

    onCircleUp() {
        if (!this.circleHeld) return false;
        this.circleHeld = false;
        if (this.state === 'windup') {
            this.releaseQueued = true;
            return true;
        }
        return this.equipped;
    },

    canCastNow() {
        const w = window.wolfCharacter;
        if (!w || !w.isLoaded) return false;
        if (w.isPunching || w.isKicking || w.isBlocking || w.isTakingHit || w.isJumping || w.isDead) return false;
        if (window.PandoraDodge && PandoraDodge.isBusy(w)) return false;
        if (window.PandoraBackflip && PandoraBackflip.active) return false;
        if (window.PandoraUltimateCasting) return false;
        if (this.isWaterTooDeepToFish()) return false;
        return true;
    },

    // ---------- Bangun objek ----------
    ensureBuilt() {
        if (this.built) return;
        this.built = true;
        this.rebuildRod();
        this.bobber = PandoraFishingGear.buildBobber();
        scene.add(this.bobber);
        this.rebuildHook();
        this.sinker = PandoraFishingGear.buildSinker();
        scene.add(this.sinker);
        // Senar harus buram & menulis kedalaman: air digambar di pass kedua dan memakai depth buffer untuk tahu
        // apa yang ada di atas permukaan. Senar transparan (tanpa kedalaman) dianggap "tidak ada", jadi air
        // menimpanya dan bagian senar di atas air ikut tampak tenggelam saat kamera digeser.
        // material senar (buram, mengikuti cahaya, berkilau tipis): lihat PandoraFishingGear.lineMaterial
        const mk = (n) => {
            const line = PandoraFishingGear.makeLine(n);
            scene.add(line);
            return line;
        };
        this.lineRod = mk(this.rod.guides.length + 2);
        this.lineFree = mk(FISH_HOOK + 2);
        this.applyLineSkin();
        const n = FISH_HOOK + 1;
        this.pts = new Float32Array(n * 3);
        this.prev = new Float32Array(n * 3);
        this.inv = new Float32Array(n);
        this.pinned = new Uint8Array(n);
        this.setVisible(false);
    },

    rebuildRod() {
        const old = this.rod;
        if (old) {
            scene.remove(old.group);
            old.dispose();
        }
        this.rod = PandoraFishingGear.buildRod(this.rodId, this.skinFor(this.rodId));
        scene.add(this.rod.group);
        // efek skin (partikel, cahaya) tetap terlihat di atas permukaan sungai saat kamera mengarah ke air
        if (window.TerraPaint && TerraPaint.drawAfterWater) TerraPaint.drawAfterWater(this.rod.group);
        this.handOffset = null;
        this.rod.group.visible = this.equipped;
        this.applyLineSkin();
    },

    rebuildHook() {
        if (this.hook) scene.remove(this.hook.group);
        this.hook = PandoraFishingGear.buildHook(this.tackleId);
        scene.add(this.hook.group);
        this.hook.group.visible = this.equipped && !this.snapped;
    },

    setVisible(v) {
        if (!this.built) return;
        this.rod.group.visible = v;
        this.bobber.visible = v && !this.snapped;
        this.hook.group.visible = v && !this.snapped;
        this.sinker.visible = v && !this.snapped;
        this.lineRod.visible = v;
        this.lineFree.visible = v;
    },

    setState(s) {
        this.state = s;
        this.stateT = 0;
        // engkol hanya berputar di keadaan yang menggulung; selain itu berhenti (klik reel tidak berbunyi terus)
        if (!FISH_CRANK_STATES[s]) { this.crankSpeed = 0; this.tickAcc = 0; }
        window.PandoraFishingBusy = this.busy;
        document.body.classList.toggle('fishing-busy', this.busy);
        // analog dimatikan total saat memancing (termasuk begitu O/Q ditahan) supaya sentuhan analog tidak nyantol
        if (this.busy) {
            if (typeof window.resetMobileJoystick === 'function') window.resetMobileJoystick();
            else if (typeof mobileJoystickForward !== 'undefined') {
                mobileJoystickForward = 0;
                mobileJoystickTurn = 0;
            }
        }
        if (!this.busy) this.steerTouch = 0;
        this.updateHint(true);
    },

    setPose(name, rate) {
        this.poseTarget = FISH_POSES[name] || FISH_POSES.carry;
        this.poseRate = rate || 6;
    },

    // ---------- Frame ----------
    update(dt, realDt) {
        if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
        const w = window.wolfCharacter;
        if (!this.built || this.state === 'none') {
            if (PandoraFishingRig.bones && !(window.PandoraFishCook && PandoraFishCook.eat)) PandoraFishingRig.release();
            this.buildHud();
            this.updateCreelBadge();
            // banner toast juga harus hilang saat tangan kosong (mis. setelah makan ikan bakar)
            this.tickToast(Math.min(realDt || dt, 0.1));
            return;
        }
        if (!w || !w.root || !w.isLoaded || !PandoraFishingRig.bind(w)) {
            this.setVisible(false);
            return;
        }
        dt = Math.min(dt, 0.05);
        realDt = Math.min(realDt || dt, 0.1);
        this.lastDt = this.lastDt || dt;
        this.stateT += dt;
        if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) {
            this.unequip(true);
            PandoraFishingRig.release();
            return;
        }
        // kena pukul: batalkan lemparan; air menyentuh bawah perut / mulai berenang: joran otomatis disimpan ke tangan kosong
        if (this.equipped && this.isWaterTooDeepToFish()) {
            this.abortFish(true);
            this.snapRigHome();
            this.setState('unequip');
        } else if (this.busy && w.isTakingHit) {
            this.abortFish(true);
            this.snapRigHome();
            this.setState('held');
        }

        this.updateStateMachine(dt, realDt);
        this.updateSteer(dt);
        this.updateWeight(dt, w);
        this.updateCrank(dt);
        this.solveBody(dt, w);
        this.simulateLine(dt);
        this.straightenFightLine(dt);
        this.updateFish(dt);
        this.attachHookToShownFish();
        this.renderRig();
        this.updateCatchCam(realDt);
        this.updateHud(realDt);
    },

    updateWeight(dt, w) {
        const blocked = w.isPunching || w.isKicking || w.isBlocking || w.isTakingHit || w.isDead ||
            (w.isJumping && this.state === 'held') ||
            (window.PandoraDodge && PandoraDodge.isBusy(w)) || (window.PandoraBackflip && PandoraBackflip.active) ||
            (w.castAction && w.castTarget && !(window.PandoraRockSeat && PandoraRockSeat.ownsAction(w, w.castAction))) ||
            (typeof isFoxSwimmingDeep !== 'undefined' && isFoxSwimmingDeep);
        let target = blocked ? 0 : 1;
        if (this.state === 'unequip') target = 0;
        this.weight += (target - this.weight) * Math.min(1, dt * (target > this.weight ? 7 : 14));
        // variasi idle (melambai, garuk kepala) tidak boleh muncul selama joran dipegang:
        // lengan kiri yang bebas akan bergerak aneh di samping joran
        w.idleTimer = 0;
        w.activeIdleKey = null;
        if (this.state === 'unequip') {
            this.equipT = Math.max(0, this.equipT - dt / 0.25);
            if (this.equipT <= 0) this.finishUnequip();
        } else {
            // tetap berjalan walau O sudah ditekan sebelum joran selesai dikeluarkan
            this.equipT = Math.min(1, this.equipT + dt / 0.35);
            if (this.state === 'equip' && this.equipT >= 1) this.setState('held');
        }
    },

    finishUnequip() {
        this.state = 'none';
        window.PandoraFishingBusy = false;
        document.body.classList.remove('fishing-rod-equipped', 'fishing-busy', 'fishing-fighting');
        this.clearFightHud();
        this.endCatchCam(true);
        this.steerTouch = 0;
        this.steerArrowL = false;
        this.steerArrowR = false;
        if (this.castCrosshair) this.castCrosshair.visible = false;
        this.setVisible(false);
        this.weight = 0;
        this.equipT = 0;
        PandoraFishingRig.release();
        this.updateHint(true);
    },

    // ---------- Mesin keadaan ----------
    updateStateMachine(dt, realDt) {
        const s = this.state;
        if (s === 'equip' || s === 'held' || s === 'unequip') {
            this.setPose('carry', 6);
            this.aimYaw = null;
            this.mainLen += (FISH_HELD_LINE - this.mainLen) * Math.min(1, dt * 6);
            if (this.snapped && this.stateT > 0.6) this.retie();
        } else if (s === 'windup') {
            this.setPose(this.stateT < 0.14 ? 'ready' : 'windup', this.stateT < 0.14 ? 16 : 10);
            this.chargeT += realDt;
            const ph = (this.chargeT / FISH_CHARGE_PERIOD) % 2;
            this.charge = ph < 1 ? ph : 2 - ph;
            // Geser arah jatuh kail kiri/kanan saat menahan O / Q (tombol panah layar, ArrowLeft/Right, atau A/D)
            const st = this.steerInput();
            if (Math.abs(st) > 0.05) {
                if (this.aimYaw == null) this.aimYaw = wolfCharacter.root.rotation.y;
                this.aimYaw -= st * 1.45 * realDt;
                if (!this.castDir) this.castDir = new THREE.Vector3();
                this.castDir.set(Math.sin(this.aimYaw), 0, Math.cos(this.aimYaw));
            }
            this.updateCastCrosshair();
            if (this.releaseQueued && this.stateT >= FISH_WINDUP_MIN) this.startCast();
            this.mainLen += (0.32 - this.mainLen) * Math.min(1, dt * 5);
        } else if (s === 'cast') {
            this.stepCast(dt);
        } else if (s === 'flight') {
            this.setPose('flight', 3);
            this.stepFlight(dt);
        } else if (s === 'settle') {
            this.setPose('wait', 4);
            this.crankSpeed = this.stateT < 0.7 ? 13 : 0;
            // senar kendur sisa lemparan digulung sampai hampir lurus, seperti pemancing sungguhan
            const taut = this.rod.tip.getWorldPosition(_fv1).distanceTo(this.pointVec(FISH_BOB, _fv2)) * 1.006;
            if (this.mainLen > taut) this.mainLen += (taut - this.mainLen) * Math.min(1, dt * 4);
            if (this.stateT > 0.85) { this.setState('wait'); this.waitT = 0; this.nextCheck = 1.6; }
        } else if (s === 'wait') {
            this.setPose('wait', 3);
            this.crankSpeed = 0;
            // pemancing mengambil senar kendur pelan-pelan (misalnya setelah joran digeser)
            if (this.onWater) {
                const taut = this.rod.tip.getWorldPosition(_fv1).distanceTo(this.pointVec(FISH_BOB, _fv2)) * 1.008;
                if (this.mainLen > taut) this.mainLen += (taut - this.mainLen) * Math.min(1, dt * 1.5);
            }
            this.stepWait(dt);
        } else if (s === 'strike') {
            this.setPose('strike', 22);
            if (this.stateT > 0.32) {
                if (this.fish) {
                    this.setState('fight');
                    this.overload = 0;
                } else {
                    this.setState('wait');
                    this.nextCheck = 2.5;
                }
            }
        } else if (s === 'fight') {
            this.setPose('fight', 5);
            this.stepFight(dt);
            // senar utama mengikuti jarak ujung joran -> ikan: makin digulung makin pendek dan selalu tegang
            // (kelonggaran sangat kecil hanya saat tegangan rendah); bentuknya diluruskan di straightenFightLine
            if (this.fish) {
                const tip = this.rod.tip.getWorldPosition(_fv1);
                const mouth = this.fishMouth(this.fish, _fv2);
                const rod = FISHING_ROD_TYPES[this.rodId];
                const tn = THREE.MathUtils.clamp(this.tension / (0.95 * rod.strength + 0.12), 0, 1);
                const want = Math.max(0.3, tip.distanceTo(mouth) - FISH_LEADER_LEN * 0.92) * (1.0 + (1 - tn) * 0.008);
                this.mainLen += (want - this.mainLen) * Math.min(1, dt * (want < this.mainLen ? 7 : 3));
            }
        } else if (s === 'land') {
            this.setPose('lift', 4);
            this.stepLand(dt);
        } else if (s === 'trophy') {
            this.setPose('lift', 3);
            this.mainLen += (0.55 - this.mainLen) * Math.min(1, dt * 2.5);
            if (this.stateT > FISH_TROPHY_TIME) this.finishTrophy();
        } else if (s === 'reelin') {
            this.setPose('wait', 4);
            this.stepReelIn(dt);
        } else if (s === 'lost') {
            this.setPose('carry', 4);
            if (this.stateT > 0.9) {
                if (this.snapped) this.setState('held');
                else this.startReelIn();
            }
        }
        if (s !== 'windup' && this.castCrosshair && this.castCrosshair.visible) {
            this.castCrosshair.visible = false;
        }
        this.updateFacing(dt);
    },

    // ---------- Lempar ----------
    warnBagFull() {
        const now = performance.now();
        if (this.bagWarnAt && now - this.bagWarnAt < 900) return; // tombol ditahan / ditekan beruntun: sekali saja
        this.bagWarnAt = now;
        const cap = typeof FISH_BAG_CAPACITY !== 'undefined' ? FISH_BAG_CAPACITY : 30;
        this.toast('Tas ikan penuh', cap + '/' + cap + ' ikan · jual atau lepas ikan di tas [I] dulu', 'warn');
        const hud = this.buildHud();
        hud.creel.classList.remove('bump');
        void hud.creel.offsetWidth;
        hud.creel.classList.add('bump');
        this.sound('thud', 0.5);
        if (navigator.vibrate) navigator.vibrate(30);
    },

    startWindup() {
        this.setState('windup');
        this.releaseQueued = false;
        this.charge = 0;
        this.chargeT = 0;
        this.biteWindow = 0;
        // arah lempar = arah hadap terakhir tokoh (bukan arah kamera), jadi kail jatuh tepat di depan badannya
        const yaw = wolfCharacter.root.rotation.y;
        this.aimYaw = yaw;
        this.castDir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
        this.steer = 0;
        if (navigator.vibrate) navigator.vibrate(12);
    },

    // Ancang-ancang dibatalkan sebelum melempar (mouse ternyata dipakai memutar kamera): joran kembali dibawa
    cancelWindup() {
        if (this.state !== 'windup') return false;
        this.releaseQueued = false;
        this.circleHeld = false;
        this.charge = 0;
        this.chargeT = 0;
        this.aimYaw = null;
        if (this.castCrosshair) this.castCrosshair.visible = false;
        this.setState('held');
        return true;
    },

    ensureCastCrosshair() {
        if (this.castCrosshair || typeof THREE === 'undefined' || typeof scene === 'undefined') return this.castCrosshair;
        const g = new THREE.Group();
        g.name = 'FishingCastCrosshair';
        const mat = new THREE.MeshBasicMaterial({
            color: 0xf2c652, transparent: true, opacity: 0.95,
            side: THREE.DoubleSide, depthWrite: false, depthTest: false
        });
        const barGeo = new THREE.PlaneGeometry(0.64, 0.09);
        const bar1 = new THREE.Mesh(barGeo, mat);
        bar1.rotation.set(-Math.PI / 2, 0, Math.PI / 4);
        const bar2 = new THREE.Mesh(barGeo, mat);
        bar2.rotation.set(-Math.PI / 2, 0, -Math.PI / 4);
        g.add(bar1, bar2);
        // Layer 1 + renderOrder 30 (> rvMesh 10) agar X kuning selalu tergambar tajam di atas permukaan air
        g.traverse((o) => { o.raycast = () => {}; o.renderOrder = 30; o.layers.enable(1); });
        g.visible = false;
        scene.add(g);
        this.castCrosshair = g;
        this.castCrossMat = mat;
        return g;
    },

    updateCastCrosshair() {
        const g = this.ensureCastCrosshair();
        if (!g || !wolfCharacter || !wolfCharacter.root || !this.castDir) return;
        const rod = FISHING_ROD_TYPES[this.rodId];
        if (!rod) return;
        const power = Math.max(0.25, this.charge);
        const dist = rod.cast[0] + power * (rod.cast[1] - rod.cast[0]);
        const land = this.pickLanding(wolfCharacter.root.position, this.castDir, dist);
        const y = land.water ? (land.level + 0.09) : (land.y + 0.05);
        g.position.set(land.x, y, land.z);
        const s = 0.82 + power * 0.36;
        g.scale.setScalar(s);
        g.visible = true;
    },

    startCast() {
        const power = Math.max(0.25, this.charge);
        this.castPower = power;
        this.castFrom = fishClonePose(this.pose);
        this.launched = false;
        this.setState('cast');
        this.sound('whoosh', 0.5 + power * 0.5, { id: 'fish_cast' });
    },

    stepCast(dt) {
        const t = this.stateT;
        const A = this.castFrom, R = FISH_POSES.release, F = FISH_POSES.follow;
        if (t < 0.13) fishLerpPose(A, R, fishEaseInQuad(t / 0.13), this.pose);
        else if (t < 0.32) fishLerpPose(R, F, fishEaseOutCubic((t - 0.13) / 0.19), this.pose);
        else fishLerpPose(this.pose, F, Math.min(1, dt * 8), this.pose);
        this.poseTarget = F;
        this.poseRate = 0; // pose diatur langsung oleh timeline ini
        if (!this.launched && t >= 0.115) this.launchRig();
        if (t > 0.34 && this.launched) this.setState('flight');
    },

    // titik jatuh: arah hadap tokoh, jarak sesuai tenaga; cari air terdekat di garis lemparan
    pickLanding(from, dir, dist) {
        const rod = FISHING_ROD_TYPES[this.rodId];
        const ok = (d) => {
            const x = from.x + dir.x * d, z = from.z + dir.z * d;
            return this.waterInfo(x, z).depth > 0.15 ? { x, z, d } : null;
        };
        // lemparan cenderung jatuh sedikit lebih dekat daripada melewati air
        let hit = ok(dist);
        for (let k = 0.5; !hit && k <= rod.cast[1]; k += 0.5) {
            if (dist - k >= 2) hit = ok(dist - k);
            if (!hit && dist + k <= rod.cast[1] + 2) hit = ok(dist + k);
        }
        const p = hit || { x: from.x + dir.x * dist, z: from.z + dir.z * dist, d: dist };
        const info = this.waterInfo(p.x, p.z);
        const water = info.depth > 0.15;
        const ground = this.groundAt(p.x, p.z);
        return { x: p.x, z: p.z, water, level: info.level, y: water ? info.level - FISH_BOBBER_EYE : ground + 0.05 };
    },

    launchRig() {
        this.launched = true;
        const rod = FISHING_ROD_TYPES[this.rodId];
        const tip = this.rod.tip.getWorldPosition(new THREE.Vector3());
        const dist = rod.cast[0] + this.castPower * (rod.cast[1] - rod.cast[0]);
        const root = wolfCharacter.root.position;
        // arah tetap arah hadap saat ancang-ancang dimulai
        this.castYaw = Math.atan2(this.castDir.x, this.castDir.z);
        const land = this.pickLanding(root, this.castDir, dist);
        const p0 = this.pointVec(FISH_BOB, new THREE.Vector3());
        const target = new THREE.Vector3(land.x, land.y, land.z);
        const horiz = Math.hypot(target.x - p0.x, target.z - p0.z);
        const T = 0.55 + horiz * 0.05;
        const v0 = target.clone().sub(p0).addScaledVector(_fUp, 0.5 * FISH_GRAVITY * T * T).divideScalar(T);
        this.flight = { p0, v0, T, t: 0, land };
        this.landing = land;
        this.snapped = false;
        this.virtualAt = 0;
        this.mainLen = p0.distanceTo(tip);
        this.baitStolen = false;
    },

    stepFlight(dt) {
        const f = this.flight;
        if (!f) return;
        f.t = Math.min(f.T, f.t + dt);
        const p = _fv1.copy(f.p0).addScaledVector(f.v0, f.t).addScaledVector(_fUp, -0.5 * FISH_GRAVITY * f.t * f.t);
        this.pinPoint(FISH_BOB, p);
        const tip = this.rod.tip.getWorldPosition(_fv2);
        this.mainLen = Math.max(this.mainLen, tip.distanceTo(p) * 1.01);
        if (f.t >= f.T) this.landRig();
    },

    landRig() {
        const L = this.landing;
        this.flight = null;
        this.onWater = L.water;
        this.bob.x = L.x;
        this.bob.z = L.z;
        this.bob.dip = -0.05;
        this.bob.dipV = 0;
        this.bob.drift.set(0, 0);
        const TP = window.TerraPaint;
        if (L.water) {
            if (TP && TP.waterSplash) {
                TP.waterSplash(L.x, L.level, L.z, 0.22, 0.05);
                TP.waterRing(L.x, L.z, 0.55);
                TP.waterRing(L.x, L.z, 0.35, 0.3);
                // cipratan menakuti ikan yang terlalu dekat, mereka kembali beberapa detik kemudian
                if (TP.waterNoise) TP.waterNoise(L.x, L.z, 0.35);
            } else if (typeof triggerWaterImpactRipple === 'function') {
                triggerWaterImpactRipple(L.x, L.z, 0.6);
            }
            this.sound('plop', 1, { id: 'fish_bobber', pos: new THREE.Vector3(L.x, L.y, L.z) });
        } else {
            this.sound('thud', 1, { id: 'fish_bobber_ground', pos: new THREE.Vector3(L.x, L.y, L.z) });
            this.toast('Kail jatuh di darat', 'Hadapkan badan ke air lalu lempar lagi', 'warn');
        }
        const tip = this.rod.tip.getWorldPosition(_fv1);
        this.mainLen = tip.distanceTo(this.pointVec(FISH_BOB, _fv2)) * 1.04;
        this.setState('settle');
    },

    // ---------- Menunggu sambaran ----------
    stepWait(dt) {
        this.waitT += dt;
        if (this.biteWindow > 0) {
            this.biteWindow -= dt;
            if (this.biteWindow <= 0) this.missBite();
        }
        if (!this.onWater) return;
        // pelampung naik-turun pelan di air, sesekali didorong arus kecil
        const c = this.candidate;
        if (c && c.nibbling) {
            this.stepNibble(dt);
        } else if (c) {
            this.stepApproach(dt);
        } else if (!this.baitStolen) {
            this.nextCheck -= dt;
            if (this.nextCheck <= 0) {
                this.nextCheck = 0.9;
                this.lookForFish();
            }
        }
    },

    lookForFish() {
        const TP = window.TerraPaint;
        const tackle = FISHING_TACKLE_TYPES[this.tackleId];
        const hook = this.pointVec(FISH_HOOK, _fv1);
        const root = wolfCharacter.root.position;
        if (TP && TP.fish && TP.fish.length && TP.fishSpecies) {
            let best = null, bestW = 0;
            for (const f of TP.fish) {
                // ikan yang sedang didekati umpan pemain lain (multiplayer) tidak direbut
                if (!(f.y === f.y) || f.scare > 0 || f.st === 'flee' || f.st === 'hide' || f.esc > 0 || f.owner || f.claimed) continue;
                const d = Math.hypot(f.x - hook.x, f.z - hook.z);
                if (d > 11 || Math.hypot(f.x - root.x, f.z - root.z) < 2.5) continue;
                const sp = TP.fishSpecies[f.k];
                const pref = (tackle.prefers[sp.n] || 0.2) * fishRarityBite(sp.n);
                const wgt = pref * (1 - d / 11) * (0.6 + Math.random() * 0.8);
                if (wgt > bestW) { bestW = wgt; best = f; }
            }
            const chance = 0.32 * tackle.biteRate * Math.min(1, this.waitT / 3) * (1 + (this.lureInterest || 0) * 0.8);
            if (best && Math.random() < chance * Math.min(1.4, 0.5 + bestW)) {
                this.candidate = { f: best, nibbling: false, t: 0 };
                return;
            }
        }
        // Map yang punya ikan Terra Paint: sambaran HANYA dari ikan yang terlihat di air (tidak ada ikan "gaib"
        // dari dasar yang tiba-tiba menyambar di tempat yang tampak kosong). Ikan tak terlihat hanya dipakai
        // sebagai cadangan untuk map yang sama sekali tidak punya ikan Terra Paint.
        if (TP && TP.fish && (TP.fish.length || TP.fishNetRole === 'client')) { this.virtualAt = 0; return; }
        if (!this.virtualAt) this.virtualAt = this.waitT + 6 + Math.random() * 9 / tackle.biteRate;
        if (this.waitT > this.virtualAt) {
            this.virtualAt = 0;
            this.candidate = { f: null, nibbling: true, t: 0, virtual: true };
            this.beginNibble(this.makeVirtualFish(hook));
        }
    },

    stepApproach(dt) {
        const c = this.candidate;
        const f = c.f;
        const TP = window.TerraPaint;
        c.t += dt;
        if (!TP || !TP.fish.includes(f) || f.scare > 0 || c.t > 16) {
            this.candidate = null;
            this.nextCheck = 2;
            return;
        }
        const hook = this.pointVec(FISH_HOOK, _fv1);
        const P = TP.fishSpecies[f.k];
        // ikan berenang hati-hati menuju umpan lewat sistem kemudi Terra Paint
        f.gx = hook.x; f.gz = hook.z; f.gt = 0.6; f.wp = null; f.esc = 0;
        if (f.st !== 'cruise') { f.st = 'cruise'; }
        f.t = Math.max(f.t, 1.2);
        f.tsp = P.spd[0] + 0.12;
        const L = f.s * (TP.S ? TP.S.fishS : 1);
        if (Math.hypot(f.x - hook.x, f.z - hook.z) < 0.45 + L * 0.35) {
            // ambil alih ikan dari kawanan: sekarang ikan ini dikendalikan engine memancing
            const idx = TP.fish.indexOf(f);
            if (idx >= 0) TP.fish.splice(idx, 1);
            c.nibbling = true;
            this.beginNibble({ id: f.id, k: f.k, s: f.s, x: f.x, y: f.y, z: f.z, h: f.h, sp: f.sp, ph: f.ph || 0, species: P.n, fromTP: true });
        }
    },

    beginNibble(fish) {
        this.fish = null;
        this.nibbleFish = fish;
        this.ensureFishMesh(fish);
        this.nibbles = 1 + Math.floor(Math.random() * 3);
        this.nextNibble = 0.5 + Math.random() * 0.8;
        this.candidate.nibbling = true;
        this.updateHint(true);
    },

    stepNibble(dt) {
        const fish = this.nibbleFish;
        if (!fish) { this.candidate = null; return; }
        const hook = this.pointVec(FISH_HOOK, _fv1);
        // ikan menahan posisi di depan umpan, kepala menghadap kail
        const L = this.fishLength(fish);
        const want = Math.atan2(hook.z - fish.z, hook.x - fish.x);
        fish.h = fishLerpAngle(fish.h, want, Math.min(1, dt * 3));
        const mouthDist = Math.hypot(hook.x - fish.x, hook.z - fish.z) - L * 0.48;
        fish.x += Math.cos(fish.h) * mouthDist * Math.min(1, dt * 2);
        fish.z += Math.sin(fish.h) * mouthDist * Math.min(1, dt * 2);
        fish.sp = 0.15;
        const lvl = this.waterInfo(fish.x, fish.z).level;
        fish.y += ((lvl - 0.25 - L * 0.1) - fish.y) * Math.min(1, dt * 2);
        fish.y = Math.max(fish.y, this.fishFloorY(fish, L));
        if (this.biteWindow > 0) return;
        this.nextNibble -= dt;
        if (this.nextNibble <= 0) {
            if (this.nibbles > 0) {
                this.nibbles--;
                this.nextNibble = 0.6 + Math.random() * 1.1;
                this.bob.dipV -= 0.35 + Math.random() * 0.25;
                const TP = window.TerraPaint;
                if (TP && TP.waterRing) TP.waterRing(this.bob.x, this.bob.z, 0.22);
                this.sound('tick', 0.5, { id: 'fish_nibble', pos: this.bobPos() });
            } else {
                this.startBite();
            }
        }
    },

    startBite() {
        const rod = FISHING_ROD_TYPES[this.rodId];
        this.biteWindow = rod.biteWindow;
        this.bob.dipV -= 1.6;
        const fish = this.nibbleFish;
        if (fish) this.bob.drift.set(Math.cos(fish.h) * 0.4, Math.sin(fish.h) * 0.4);
        const TP = window.TerraPaint;
        if (TP && TP.waterRing) {
            TP.waterRing(this.bob.x, this.bob.z, 0.6);
            TP.waterSpray && TP.waterSpray(this.bob.x, this.waterInfo(this.bob.x, this.bob.z).level, this.bob.z, 5, 0.2);
        }
        this.sound('bite', 1, { id: 'fish_bite', pos: this.bobPos() });
        if (navigator.vibrate) navigator.vibrate([40, 30, 60]);
        this.updateHint(true);
    },

    missBite() {
        this.biteWindow = 0;
        // ikan melepas umpan: kadang umpannya ikut habis
        this.releaseNibbleFish(true);
        if (Math.random() < 0.45) {
            this.baitStolen = true;
            this.toast('Umpan dicuri', 'Gulung [O] untuk memasang umpan baru', 'bad');
        } else {
            this.toast('Ikan melepas umpan', 'Sentak [O] tepat saat pelampung tenggelam', 'warn');
        }
        this.nextCheck = 3;
    },

    startStrike(onBite) {
        this.sound('whoosh', 0.7, { id: 'fish_strike' });
        if (onBite && this.nibbleFish) {
            this.fish = this.nibbleFish;
            this.nibbleFish = null;
            this.biteWindow = 0;
            this.candidate = null;
            this.hookFish();
        } else {
            // sentakan terlalu cepat / tidak ada ikan: pelampung tertarik mendekat, ikan kaget
            if (this.nibbleFish) {
                this.releaseNibbleFish(true);
                this.toast('Terlalu cepat', 'Tunggu pelampung benar-benar tenggelam', 'warn');
            }
            if (this.onWater) {
                const root = wolfCharacter.root.position;
                const dx = root.x - this.bob.x, dz = root.z - this.bob.z, d = Math.hypot(dx, dz) || 1;
                const step = Math.min(0.7, Math.max(0, d - 3));
                const nx = this.bob.x + dx / d * step, nz = this.bob.z + dz / d * step;
                if (this.waterInfo(nx, nz).depth > 0.12) { this.bob.x = nx; this.bob.z = nz; }
                const TP = window.TerraPaint;
                if (TP && TP.waterRing) TP.waterRing(this.bob.x, this.bob.z, 0.3);
            }
        }
        this.setState('strike');
    },

    hookFish() {
        const fish = this.fish;
        const info = FISH_SPECIES_INFO[fish.species] || FISH_SPECIES_INFO.Mas;
        const rod = FISHING_ROD_TYPES[this.rodId];
        const sizeK = THREE.MathUtils.clamp(fish.s / ((info.size[0] + info.size[1]) / 2), 0.4, 1.6);
        fish.power = info.power * (0.55 + sizeK * 0.45);
        fish.stamina = 1;
        fish.phase = 'run';
        fish.phaseT = 1.4 + Math.random() * 0.8;
        fish.runDir = Math.random() < 0.5 ? -1 : 1;
        fish.sp = 1.2;
        fish.lunge = 1;
        this.fightSteer = 0;
        this.steerHold = 0;
        this.tension = 0.4;
        this.tapSpike = 0;
        this.slackT = 0;
        this.reelGain = 0;
        this.lastTapT = 0;
        this.fightCue = 'run';
        const tip = this.rod.tip.getWorldPosition(_fv1);
        this.lineOut = Math.hypot(fish.x - tip.x, fish.z - tip.z) + 0.5;
        this.reelSpeed = rod.reelSpeed;
        this.overload = 0;
        const TP = window.TerraPaint;
        const lvl = this.waterInfo(fish.x, fish.z).level;
        if (TP && TP.waterSpray) {
            TP.waterSpray(fish.x, lvl, fish.z, 14, 0.55, Math.cos(fish.h) * 0.3, Math.sin(fish.h) * 0.3);
            TP.waterRing(fish.x, fish.z, 0.8);
            if (TP.waterNoise) TP.waterNoise(fish.x, fish.z, 0.8);
        }
        if (navigator.vibrate) navigator.vibrate(80);
    },

    // ---------- Tarik-ulur ----------
    // Satu ketukan O: engkol berputar sebentar, senar memendek. Saat ikan MENARIK ketukan hampir tidak
    // menghasilkan apa-apa dan menghentak tegangan; saat ikan DIAM ketukan menggulung banyak & menguras tenaganya.
    fightTap() {
        const fish = this.fish;
        if (!fish) return;
        const rod = FISHING_ROD_TYPES[this.rodId];
        const run = fish.phase === 'run';
        const pull = fish.power * (0.35 + fish.stamina * 0.65);
        const soft = 1 - rod.flex;
        this.tapSpike += (run ? FISH_TAP_SPIKE_RUN : FISH_TAP_SPIKE_REST) * soft * (run ? 0.7 + pull * 0.5 : 1);
        this.reelGain += rod.reelSpeed * (run ? 0.18 : 1 - Math.min(0.45, pull * 0.35));
        this.reelQueue = Math.max(this.reelQueue, 0.22);
        if (!run) fish.stamina = Math.max(0, fish.stamina - 0.011 / Math.max(0.6, fish.power));
        this.slackT = Math.max(0, this.slackT - 0.9);
        this.lastTapT = 0;
        // umpan balik HUD: ketukan saat ikan diam = bagus, saat ikan menarik = salah
        this.tapCount = (this.tapCount || 0) + 1;
        this.tapBad = run;
    },

    stepFight(dt) {
        const fish = this.fish;
        if (!fish) { this.setState('held'); return; }
        const rod = FISHING_ROD_TYPES[this.rodId];
        const tip = this.rod.tip.getWorldPosition(_fv1);
        const root = wolfCharacter.root.position;
        const P = this.speciesParams(fish);
        const tired = fish.stamina < FISH_LAND_STAMINA;
        fish.phaseT -= dt;
        this.lastTapT += dt;
        if (fish.phaseT <= 0) {
            if (fish.phase === 'run') {
                fish.phase = 'rest';
                fish.phaseT = 1.3 + Math.random() * 1.1 + (tired ? 0.8 : 0);
            } else {
                // ikan lelah lebih jarang & lebih singkat menarik, tapi tetap meronta sesekali
                fish.phase = 'run';
                fish.phaseT = (0.9 + Math.random() * 1.4) * (0.45 + fish.stamina * 0.7);
                fish.lunge = 1;
                // ikan berganti sisi tiap kali menarik: kiri, kanan, kiri... (panah lawan muncul bergantian)
                fish.runDir *= -1;
                this.onFishLunge(fish);
            }
        }
        const run = fish.phase === 'run';
        this.fightCounterT = Math.max(0, (this.fightCounterT || 0) - dt);
        fish.lunge = Math.max(0, (fish.lunge || 0) - dt * 2.5);
        // ikan menjauhi pemancing, menyamping, dan berbelok saat menemui tepian
        const away = Math.atan2(fish.z - root.z, fish.x - root.x);
        const wantH = away + fish.runDir * (run ? 0.8 : 1.5);
        fish.h = fishLerpAngle(fish.h, wantH, Math.min(1, dt * (run ? 2.6 : 1.2)));
        const speed = run ? (P.spd[1] * 0.8 * (0.45 + fish.stamina * 0.6) + 0.35 + fish.lunge * 0.8) : (tired ? 0.12 : 0.3);
        fish.sp += (speed - fish.sp) * Math.min(1, dt * 4);
        let nx = fish.x + Math.cos(fish.h) * fish.sp * dt;
        let nz = fish.z + Math.sin(fish.h) * fish.sp * dt;
        if (this.waterInfo(nx, nz).depth < Math.max(0.25, P.min * 0.5)) {
            // menabrak tepian: berbalik, tapi paling cepat sekali per 0.9 s supaya tidak bolak-balik tiap frame
            if (!(fish.bounceT > 0)) { fish.runDir *= -1; fish.bounceT = 0.9; }
            fish.h += fish.runDir * 1.2 * Math.min(1, dt * 8);
            nx = fish.x; nz = fish.z;
        }
        fish.bounceT = Math.max(0, (fish.bounceT || 0) - dt);
        const pull = fish.power * (0.35 + fish.stamina * 0.65);
        // joran digeser ke samping: kepala ikan ikut terbelok; melawan arah larinya memperpendek tarikan
        // dan menguras tenaga ikan lebih cepat
        const st = this.steerVis / FISH_STEER_MAX;
        const ry = wolfCharacter.root.rotation.y;
        const rx = -Math.cos(ry), rz = Math.sin(ry);
        let sideDrain = 1;
        // arah yang disarankan untuk melawan larinya ikan (dipakai HUD): -1 = kiri, 1 = kanan.
        // Dikunci per tarikan dari arah tujuan lari (bukan arah kepala saat ini yang terus berayun), jadi panah
        // tidak berkedip kiri-kanan; baru boleh berganti bila ikan benar-benar berbalik dan panah sudah tampil 0.8 s
        this.steerHold = Math.max(0, (this.steerHold || 0) - dt);
        if (run) {
            const latW = Math.cos(wantH) * rx + Math.sin(wantH) * rz;
            const want = Math.abs(latW) > 0.15 ? -Math.sign(latW) : (this.fightSteer || 0);
            if (!this.fightSteer || (want !== this.fightSteer && this.steerHold <= 0)) {
                if (want !== this.fightSteer) this.steerHold = 0.8;
                this.fightSteer = want;
            }
        } else if (this.fightSteer && this.steerHold <= 0) {
            this.fightSteer = 0;
        }
        if (Math.abs(st) > 0.05) {
            nx += rx * st * 0.5 * dt;
            nz += rz * st * 0.5 * dt;
            if (this.fightSteer && st * this.fightSteer > 0.1) {
                sideDrain = 1.8;
                this.fightCounterT = 0.25;
                if (run) fish.phaseT -= dt * 0.6;
            }
        }
        // ketukan menggulung sedikit demi sedikit (engkol berputar selama reelQueue)
        const reeling = this.reelQueue > 0;
        this.reelQueue = Math.max(0, this.reelQueue - dt);
        if (this.reelGain > 0) {
            const g = Math.min(this.reelGain, Math.max(dt * 6, this.reelGain * Math.min(1, dt * 9)));
            this.reelGain -= g;
            this.lineOut -= g;
        }
        this.crankSpeed = reeling ? 15 : 0;
        // saat menarik, drag reel memberi senar mengikuti laju ikan
        let dh = Math.hypot(nx - tip.x, nz - tip.z);
        if (dh > this.lineOut) this.lineOut = Math.min(dh, this.lineOut + fish.sp * dt * (run ? 1 : 0.4));
        dh = Math.hypot(nx - tip.x, nz - tip.z);
        if (dh > this.lineOut) {
            const k = this.lineOut / dh;
            nx = tip.x + (nx - tip.x) * k;
            nz = tip.z + (nz - tip.z) * k;
        }
        const pvx = (nx - fish.x) / Math.max(1e-3, dt), pvz = (nz - fish.z) / Math.max(1e-3, dt);
        fish.wvx = (fish.wvx || 0) + (pvx - (fish.wvx || 0)) * Math.min(1, dt * 6);
        fish.wvz = (fish.wvz || 0) + (pvz - (fish.wvz || 0)) * Math.min(1, dt * 6);
        fish.x = nx;
        fish.z = nz;
        const info = this.waterInfo(fish.x, fish.z);
        const L = this.fishLength(fish);
        const groundY = this.groundAt(fish.x, fish.z);
        const validLvl = Number.isFinite(info.level);
        if (!Number.isFinite(fish.y)) fish.y = validLvl ? info.level - 0.15 : groundY + 0.05;
        // riak V di permukaan seperti pemain berjalan di air: makin dekat permukaan & makin cepat, makin jelas
        // tingkat rontaan 0..1 (tampilan): ikan menarik / baru menyentak / senar tegang, ikan berat & segar meronta paling keras
        const wk = this.fishWeightK(fish);
        const thr = THREE.MathUtils.clamp((run ? 0.5 : 0.12) + fish.lunge * 0.45 + this.tension * 0.3, 0, 1)
            * (0.45 + 0.55 * wk) * (0.45 + 0.55 * fish.stamina);
        this.thrash += (thr - this.thrash) * Math.min(1, dt * (thr > this.thrash ? 8 : 2.5));
        if (validLvl && info.depth > 0 && window.PandoraFishThrash) {
            PandoraFishThrash.water(this.thrashSt, fish.x, fish.z, info.level, fish.h, fish.wvx, fish.wvz, L, this.thrash, info.level - fish.y, dt);
        }
        const depthWant = validLvl
            ? info.level - Math.min(Math.max(0.12, info.depth * 0.5), 0.18 + 0.35 * fish.stamina) - L * 0.05
            : Math.max(fish.y, groundY + 0.06);
        fish.y += (depthWant - fish.y) * Math.min(1, dt * 2);
        // air dangkal: badan (tengah, kepala, ekor) tidak boleh masuk ke dasar
        fish.y = Math.max(fish.y, this.fishFloorY(fish, L));
        // tegangan = tarikan ikan + hentakan ketukan (meluruh); hentakan awal tarikan juga terasa di senar
        this.tapSpike = Math.max(0, this.tapSpike * Math.exp(-FISH_SPIKE_DECAY * dt));
        const limit = 0.95 * rod.strength + 0.12;
        // drag reel: tarikan ikan sendiri tidak pernah melewati ~88% batas (reel memberi senar); yang bisa
        // memutus senar hanya ketukan pemain saat ikan menarik. Ikan besar di joran lemah = tarik-ulur lebih lama.
        const base = Math.min(limit * 0.88, run ? 0.18 + pull * 0.62 + fish.lunge * 0.18 : 0.06 + pull * 0.16);
        const target = base + this.tapSpike;
        this.tension += (target - this.tension) * Math.min(1, dt * 10);
        fish.stamina = Math.max(0, fish.stamina - dt * sideDrain * (0.01 + (run ? this.tension * 0.045 : 0)) / Math.max(0.6, fish.power));
        if (this.tension > limit) this.overload += dt; else this.overload = Math.max(0, this.overload - dt * 1.5);
        // senar kendor saat ikan diam & tidak digulung: ikan bisa melepaskan kail
        // (hanya berkurang lewat ketukan; saat ikan menarik hitungannya ditahan, tidak direset)
        if (!run && this.tension < 0.24 && this.lastTapT > 0.7) this.slackT += dt;
        this.fightCue = this.overload > 0.05 || this.tension > limit * 0.82 ? 'danger'
            : run ? 'run'
                : this.slackT > 0.9 ? 'slack' : 'tap';
        if (this.overload > FISH_SNAP_TIME) {
            this.snapLine();
            return;
        }
        if (this.slackT > FISH_SLACK_LIMIT) {
            this.fishThrowsHook();
            return;
        }
        // sudah dekat: hanya bisa diangkat bila ikan sudah lelah; kalau belum, ikan meronta menjauh lagi
        const nearShore = this.waterInfo(tip.x + (fish.x - tip.x) * 0.8, tip.z + (fish.z - tip.z) * 0.8).depth < 0.1;
        const close = this.lineOut < 2.6 || (nearShore && this.lineOut < 4.2);
        if (close && tired) this.startLand();
        else if (close && !run) {
            fish.phase = 'run';
            fish.phaseT = 1 + Math.random() * 0.8;
            fish.lunge = 1;
            fish.runDir *= -1;
            fish.h = Math.atan2(fish.z - root.z, fish.x - root.x);
            this.onFishLunge(fish);
        }
    },

    // awal tarikan: getar, cipratan, joran tersentak (lunge di solveBody/tension)
    onFishLunge(fish) {
        this.lungeCount = (this.lungeCount || 0) + 1;
        const info = this.waterInfo(fish.x, fish.z);
        const surfY = Number.isFinite(info.level) ? info.level : (Number.isFinite(fish.y) ? fish.y : this.groundAt(fish.x, fish.z));
        const TP = window.TerraPaint;
        if (TP && TP.waterSpray && Number.isFinite(info.level)) TP.waterSpray(fish.x, surfY, fish.z, 12, 0.5, Math.cos(fish.h) * 0.4, Math.sin(fish.h) * 0.4);
        // ikan cukup berat & masih segar sesekali melompat keluar air (sentakan pertama, lalu tiap ke-3/ke-4); dikirim ke pemain lain
        const wk = this.fishWeightK(fish);
        this.lungeBreach = wk > 0.3 && fish.stamina > 0.3 && this.lungeCount % (wk > 0.7 ? 3 : 4) === 1 && surfY - fish.y < 0.9;
        if (window.PandoraFishThrash && Number.isFinite(info.level)) {
            PandoraFishThrash.lunge(this.thrashSt, fish.x, surfY, fish.z, this.fishLength(fish),
                Math.max(this.thrash, 0.5 + wk * 0.4), this.lungeBreach);
        }
        this.sound('whoosh', 0.35, { id: 'water_splash_small', pos: new THREE.Vector3(fish.x, surfY, fish.z) });
        if (navigator.vibrate) navigator.vibrate(fish.stamina > 0.4 ? 60 : 30);
    },

    // senar terlalu lama kendor: ikan lepas, kail kosong tertinggal di air
    fishThrowsHook() {
        this.toast('Ikan lepas', 'Senar kendor · terus ketuk [O] saat ikan diam', 'bad');
        if (navigator.vibrate) navigator.vibrate(40);
        const fish = this.fish;
        this.releaseFightFish();
        const b = this.pointVec(FISH_BOB, _fv2);
        this.bob.x = fish ? fish.x : b.x;
        this.bob.z = fish ? fish.z : b.z;
        this.bob.dip = 0; this.bob.dipV = 0;
        this.onWater = this.waterInfo(this.bob.x, this.bob.z).depth > 0.05;
        this.baitStolen = true;
        this.tension = 0;
        this.crankSpeed = 0;
        this.setState('wait');
    },

    snapLine() {
        this.sound('snap', 1);
        this.toast('Senar putus', 'Jangan ketuk saat ikan menarik', 'bad');
        if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
        this.releaseFightFish();
        this.snapped = true;
        this.pinned[FISH_BOB] = 0;
        this.pinned[FISH_HOOK] = 0;
        this.bobber.visible = false;
        this.hook.group.visible = false;
        this.sinker.visible = false;
        this.setState('lost');
    },

    startLand() {
        const fish = this.fish;
        const info = this.waterInfo(fish.x, fish.z);
        const gY = this.groundAt(fish.x, fish.z);
        if (!Number.isFinite(fish.y)) fish.y = Number.isFinite(info.level) ? info.level - 0.1 : gY + 0.08;
        fish.liftFrom = this.fishMouth(fish, new THREE.Vector3());
        if (!Number.isFinite(fish.liftFrom.x + fish.liftFrom.y + fish.liftFrom.z)) {
            const tip = this.rod && this.rod.tip ? this.rod.tip.getWorldPosition(new THREE.Vector3()) : wolfCharacter.root.position.clone().addScaledVector(_fUp, 1.5);
            fish.liftFrom.copy(tip).addScaledVector(_fUp, -0.8);
        }
        fish.lift = 0;
        fish.scaleFrom = this.fishLength(fish);
        const TP = window.TerraPaint;
        if (TP && TP.waterSplash && Number.isFinite(info.level)) {
            TP.waterSplash(fish.x, info.level, fish.z, 0.6, 0.12);
            TP.waterRing(fish.x, fish.z, 0.9);
        }
        if (typeof foxSoundFX !== 'undefined' && foxSoundFX.playSplash) foxSoundFX.playSplash();
        this.crankSpeed = 12;
        this.setState('land');
    },

    stepLand(dt) {
        const fish = this.fish;
        if (!fish) return;
        fish.lift = Math.min(1, fish.lift + dt / 0.55);
        this.crankSpeed = fish.lift < 1 ? 12 : 0;
        // senar memendek sampai ikan menggantung dekat ujung joran
        this.mainLen += (0.95 - this.mainLen) * Math.min(1, dt * 3.5);
        this.tension = 0.35;
        if (this.stateT > 1.0 && !fish.shown) {
            fish.shown = true;
            this.showCatchCard(fish);
            this.setState('trophy');
            this.startCatchCam(fish);
        }
    },

    finishTrophy() {
        if (this.state !== 'trophy') return;
        this.hideCatchCard();
        this.endCatchCam(false);
        if (this.fishMesh) this.fishMesh.visible = false;
        this.fish = null;
        this.pinned[FISH_HOOK] = 0;
        this.setState('held');
    },

    // Burung menukik ke air di dekat pelampung: ikan yang sedang mendekat / mematuk umpan kabur
    birdStartle(x, z, r) {
        if (!this.onWater || this.state !== 'wait') return;
        if (Math.hypot(this.bob.x - x, this.bob.z - z) > r) return;
        // tanpa banner notifikasi: ikan cukup terlihat kabur
        if (this.nibbleFish) {
            this.biteWindow = 0;
            this.releaseNibbleFish(true);
        } else if (!this.candidate) return;
        this.candidate = null;
        this.nextCheck = 4;
    },

    bobPos() {
        const lvl = this.waterInfo(this.bob.x, this.bob.z).level;
        return new THREE.Vector3(this.bob.x, lvl === lvl ? lvl : 0, this.bob.z);
    },

    // ---------- Gulung pulang ----------
    startReelIn() {
        this.releaseNibbleFish(true);
        this.biteWindow = 0;
        this.candidate = null;
        this.reelHoldT = 0;
        this.reelQueue = Math.max(this.reelQueue, FISH_REEL_TAP);
        this.setState('reelin');
    },

    // O diketuk: pelampung mendekat sedikit (sekitar satu meter), lalu kembali menunggu sambaran.
    // O ditahan (saat tidak ada ikan mengincar): gulungan dipercepat drastis ke permukaan.
    stepReelIn(dt) {
        const tip = this.rod.tip.getWorldPosition(_fv1);
        const rod = FISHING_ROD_TYPES[this.rodId];
        const reeling = this.circleHeld || this.reelQueue > 0;
        this.reelQueue = Math.max(0, this.reelQueue - dt);
        if (!reeling) {
            this.reelHoldT = 0;
            this.crankSpeed = 0;
            this.setState('wait');
            this.nextCheck = Math.min(this.nextCheck || 1, 1.2);
            return;
        }
        const noFishInterest = !this.nibbleFish && !(this.biteWindow > 0) && !(this.candidate && this.candidate.nibbling);
        if (this.circleHeld && noFishInterest) this.reelHoldT = (this.reelHoldT || 0) + dt;
        else this.reelHoldT = 0;
        // Tahan O: ramp cepat 0.12s -> 0.45s menjadi 2.8x kecepatan gulung biasa
        const boostK = THREE.MathUtils.smoothstep(this.reelHoldT, 0.12, 0.45);
        const speedMul = 1 + boostK * 1.85;
        this.crankSpeed = 15 + boostK * 20;
        const dx = tip.x - this.bob.x, dz = tip.z - this.bob.z;
        const d = Math.hypot(dx, dz);
        const step = Math.min(d, (1.2 + rod.reelSpeed * 0.75) * speedMul * dt);
        this.lureAcc = (this.lureAcc || 0) + step * (boostK > 0.3 ? 0.5 : 1.6); // sentakan pelan menarik ikan; gulung cepat langsung pulang
        this.bob.x += dx / (d || 1) * step;
        this.bob.z += dz / (d || 1) * step;
        const info = this.waterInfo(this.bob.x, this.bob.z);
        this.onWater = info.depth > 0.05;
        if (this.onWater && Math.random() < dt * (6 + boostK * 8)) {
            const TP = window.TerraPaint;
            if (TP && TP.waterRing) TP.waterRing(this.bob.x, this.bob.z, 0.12 + boostK * 0.05);
        }
        this.mainLen = Math.max(FISH_HELD_LINE, tip.distanceTo(this.pointVec(FISH_BOB, _fv2)) * 1.0);
        if (d < 1.3) {
            // pelampung keluar dari air & menggantung lagi
            this.reelHoldT = 0;
            this.pinned[FISH_BOB] = 0;
            this.setState('held');
            if (this.baitStolen) {
                this.baitStolen = false;
                const tk = this.baitFor(this.rodId);
                if (this.tackleId !== tk) { this.tackleId = tk; if (this.built) this.rebuildHook(); }
                this.toast('Umpan baru terpasang', FISHING_TACKLE_TYPES[this.tackleId].name, 'good');
            }
        }
    },

    retie() {
        this.snapped = false;
        const tk = this.baitFor(this.rodId);
        if (this.tackleId !== tk) { this.tackleId = tk; if (this.built) this.rebuildHook(); }
        this.resetLine(true);
        this.bobber.visible = this.hook.group.visible = this.sinker.visible = true;
        this.toast('Senar & umpan terpasang', FISHING_TACKLE_TYPES[this.tackleId].name, 'good');
    },

    // Keluar paksa (ganti joran, kena pukul): ikan yang sedang dimainkan dilepas
    abortFish(silent) {
        this.releaseNibbleFish(!silent);
        if (this.fish && (this.state === 'fight' || this.state === 'strike')) this.releaseFightFish();
        this.endCatchCam(true);
        if (this.state === 'trophy' || this.state === 'land') {
            this.hideCatchCard();
            this.fish = null;
            if (this.fishMesh) this.fishMesh.visible = false;
        }
        this.candidate = null;
        this.biteWindow = 0;
        this.flight = null;
    },

    snapRigHome() {
        this.pinned[FISH_BOB] = 0;
        this.pinned[FISH_HOOK] = 0;
        this.resetLine(true);
    },

    // ---------- Ikan ----------
    speciesParams(fish) {
        const TP = window.TerraPaint;
        if (TP && TP.fishSpecies && fish.k != null && TP.fishSpecies[fish.k]) return TP.fishSpecies[fish.k];
        return { spd: [0.2, 1.3], min: 0.3 };
    },

    // berat ikan (kg) dari spesies & panjang: rumus panjang-berat yang sama dengan kartu tangkapan
    fishKg(fish) {
        const info = FISH_SPECIES_INFO[fish.species] || FISH_SPECIES_INFO.Mas;
        return info.a * Math.pow(Math.round(fish.s * 100), info.b) / 1000;
    },

    // 0..1: seberapa berat ikan terasa di joran (dipakai lengkung joran & rontaan)
    fishWeightK(fish) {
        if (!fish) return 0;
        if (fish.wk == null) fish.wk = window.PandoraFishThrash ? PandoraFishThrash.weightK(this.fishKg(fish)) : 0.5;
        return fish.wk;
    },

    fishLength(fish) {
        const TP = window.TerraPaint;
        const S = TP && TP.S ? TP.S.fishS : 1;
        // di air tampak sedikit lebih besar (pembiasan, S ~1,33); saat diangkat keluar dari air menyusut halus ke
        // ukuran asli, sama dengan ikan yang dipegang & angka cm di kartu tangkapan
        if (fish.lift != null && fish.scaleFrom != null) return THREE.MathUtils.lerp(fish.scaleFrom, fish.s, Math.min(1, fish.lift * 1.2));
        return fish.s * S;
    },

    makeVirtualFish(hook) {
        const tackle = FISHING_TACKLE_TYPES[this.tackleId];
        // hanya jenis yang dihidupkan di pengaturan map (panel Pahat > Ikan) yang bisa menyambar dari dasar
        const TPc = window.TerraPaint;
        const allowed = (n) => {
            if (!TPc || !TPc.fishCfg) return true;
            const c = TPc.fishCfg(n);
            return c.on && c.n > 0;
        };
        let names = Object.keys(FISH_SPECIES_INFO).filter(allowed);
        if (!names.length) names = ['Wader'];
        let total = 0;
        const wts = names.map((n) => { const w = (tackle.prefers[n] || 0.1) * fishRarityBite(n); total += w; return w; });
        let r = Math.random() * total, i = 0;
        while (i < names.length - 1 && (r -= wts[i]) > 0) i++;
        const n = names[i];
        const info = FISH_SPECIES_INFO[n];
        const TP = window.TerraPaint;
        const k = TP && TP.fishSpecies ? TP.fishSpecies.findIndex((p) => p.n === n) : -1;
        const sizeMul = TPc && TPc.fishCfg ? TPc.fishCfg(n).size : 1;
        const s = (info.size[0] + Math.pow(Math.random(), 1.6 - tackle.sizeBias) * (info.size[1] - info.size[0])) * sizeMul;
        const h = Math.random() * Math.PI * 2;
        const lvl = this.waterInfo(hook.x, hook.z).level;
        return { k: k >= 0 ? k : null, s, x: hook.x - Math.cos(h) * 0.4, y: lvl - 0.4, z: hook.z - Math.sin(h) * 0.4, h, sp: 0.2, ph: 0, species: n, fromTP: false };
    },

    ensureFishMesh(fish) {
        const key = this.catchMeshKey(fish.k, fish.species);
        if (this.fishMesh && this.fishMeshKey === key) {
            this.fishMesh.visible = true;
            return;
        }
        if (this.fishMesh) {
            scene.remove(this.fishMesh);
            if (this.fishMesh.geometry && this.fishMeshOwnGeo) this.fishMesh.geometry.dispose();
        }
        const mesh = this.buildCatchMesh(fish.k, fish.species);
        this.fishMeshOwnGeo = true;
        scene.add(mesh);
        this.fishMesh = mesh;
        this.fishMeshKey = key;
        this.fishMeshInfo = [fish.k != null ? fish.k : -1, fish.species || ''];
    },

    catchMeshKey(k, species) {
        const TP = window.TerraPaint;
        return k != null && TP && TP.fishGeometry ? 'tp' + k : 'fb' + species;
    },

    // Ikan tangkapan: bentuk & material ikan Terra Paint bila ada, cadangan sederhana bila tidak.
    // Dipakai juga untuk menampilkan tangkapan pemain lain (multiplayer).
    buildCatchMesh(k, species) {
        const TP = window.TerraPaint;
        const fish = { k, species };
        let mesh;
        const srcGeo = fish.k != null && TP && TP.fishGeometry ? TP.fishGeometry(fish.k) : null;
        if (srcGeo && TP.fishMaterial) {
            const geo = srcGeo.clone();
            const ph = new THREE.InstancedBufferAttribute(new Float32Array(4), 4); // x fase, y amplitudo, z kedalaman, w lengkung badan
            ph.setUsage(THREE.DynamicDrawUsage);
            geo.setAttribute('aPh', ph);
            mesh = new THREE.InstancedMesh(geo, TP.fishMaterial, 1);
            mesh.setMatrixAt(0, new THREE.Matrix4());
            mesh.userData.ph = ph;
        } else {
            const info = FISH_SPECIES_INFO[fish.species] || FISH_SPECIES_INFO.Mas;
            mesh = PandoraFishingGear.buildFallbackFish(info.color);
        }
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.raycast = () => {};
        mesh.name = 'FishingCatch';
        return mesh;
    },

    fishMouth(fish, out) {
        const L = this.fishLength(fish);
        out.set(fish.x + Math.cos(fish.h) * L * 0.48, fish.y, fish.z + Math.sin(fish.h) * L * 0.48);
        // ikan yang sedang meronta / melompat tampil bergeser dari posisi simulasinya: kail ikut mulut yang terlihat
        if (fish === this.fish && this.state === 'fight' && this.mouthOff) out.add(this.mouthOff);
        return out;
    },

    // mulut ikan seperti yang tergambar (setelah goyangan & lompatan), di ruang dunia
    shownMouth(mesh, out) {
        mesh.updateMatrixWorld(true);
        return mesh.localToWorld(out.set(0, 0, 0.48));
    },

    // Setelah pose rontaan dihitung: catat selisih mulut tampil vs simulasi (dipakai senar frame berikutnya)
    // dan tempelkan ujung senar tepat di mulut frame ini juga, tanpa memberi kecepatan ke verlet.
    attachHookToShownFish() {
        const fish = this.fish, mesh = this.fishMesh;
        const off = this.mouthOff || (this.mouthOff = new THREE.Vector3());
        if (!fish || !mesh || !mesh.visible || this.state !== 'fight' || !this.pts) { off.set(0, 0, 0); return; }
        const prevOff = _fv4.copy(off);
        off.set(0, 0, 0);
        const base = this.fishMouth(fish, _fv2);
        const shown = this.shownMouth(mesh, _fv3);
        if (!Number.isFinite(base.x + base.y + base.z + shown.x + shown.y + shown.z)) return;
        off.subVectors(shown, base);
        // geser ujung senar (kail + sedikit tali di atasnya) ke mulut yang terlihat
        const p = this.pts, q = this.prev;
        const d = _fv1.subVectors(shown, base).sub(prevOff);
        const span = Math.max(1, FISH_HOOK - FISH_BOB);
        for (let i = FISH_BOB + 1; i <= FISH_HOOK; i++) {
            const w = (i - FISH_BOB) / span, ix = i * 3;
            p[ix] += d.x * w; p[ix + 1] += d.y * w; p[ix + 2] += d.z * w;
            if (q) { q[ix] += d.x * w; q[ix + 1] += d.y * w; q[ix + 2] += d.z * w; }
        }
        const h = FISH_HOOK * 3;
        if (q) { q[h] += shown.x - p[h]; q[h + 1] += shown.y - p[h + 1]; q[h + 2] += shown.z - p[h + 2]; }
        p[h] = shown.x; p[h + 1] = shown.y; p[h + 2] = shown.z;
    },

    releaseNibbleFish(scare) {
        const fish = this.nibbleFish;
        this.nibbleFish = null;
        if (this.candidate) this.candidate = null;
        if (!fish) return;
        this.returnFishToWater(fish, scare);
    },

    releaseFightFish() {
        const fish = this.fish;
        this.fish = null;
        if (fish) this.returnFishToWater(fish, true);
    },

    // Ikan yang lepas kembali ke kawanan Terra Paint dan kabur menjauh
    returnFishToWater(fish, scare) {
        if (this.fishMesh) this.fishMesh.visible = false;
        const TP = window.TerraPaint;
        if (!TP || !TP.fish || fish.k == null || !TP.fishSpecies[fish.k]) return;
        const root = wolfCharacter.root.position;
        const P = TP.fishSpecies[fish.k];
        if (!Number.isFinite(fish.x) || !Number.isFinite(fish.z)) return;
        const f = {
            id: fish.id, k: fish.k, x: fish.x, z: fish.z, y: fish.y, vy: 0, h: fish.h, sp: P.spd[1], tsp: P.spd[1], turn: 0,
            ph: fish.ph || 0, s: fish.s, dz: Math.random(), t: 2.5, st: scare ? 'flee' : 'cruise', wan: Math.random() * 6.28,
            pitch: 0, scare: scare ? 2.5 : 0, fx: root.x, fz: root.z, alert: scare ? 2 : 0.5
        };
        // Lepas di air dangkal / tepian (tarikan sering berakhir dekat darat): kawanan tidak bisa berenang di sana,
        // jadi ikan menggelepar lurus ke air dalam terdekat dulu (lihat f.free di TerraPaint), lalu kabur seperti biasa.
        const need = Math.max(P.min, 0.22) + 0.06;
        if (!(TP.waterDepthAt(f.x, f.z) >= need)) {
            const deep = this.nearestDeepWater(f.x, f.z, need, root);
            if (deep) {
                f.gx = deep[0]; f.gz = deep[1];
                f.free = Math.min(3, 0.4 + Math.hypot(deep[0] - f.x, deep[1] - f.z) / 2.2);
                f.h = Math.atan2(deep[1] - f.z, deep[0] - f.x);
                if (!Number.isFinite(f.y)) f.y = this.groundAt(f.x, f.z);
            } else if (!(TP.waterDepthAt(f.x, f.z) > 0.02)) {
                return; // tidak ada air dalam di sekitar (sangat jarang): lebih baik tidak dikembalikan daripada nyangkut
            }
        }
        TP.fish.push(f);
        if (scare && TP.waterRing) TP.waterRing(fish.x, fish.z, 0.45);
    },

    // Titik air yang cukup dalam terdekat dari (x, z); bila jaraknya mirip, pilih yang menjauhi pemain
    nearestDeepWater(x, z, need, from) {
        const TP = window.TerraPaint;
        let best = null, bestScore = Infinity;
        for (let r = 0.4; r <= 9; r += r < 3 ? 0.3 : 0.75) {
            for (let a = 0; a < 24; a++) {
                const ang = a / 24 * Math.PI * 2, px = x + Math.cos(ang) * r, pz = z + Math.sin(ang) * r;
                if (!(TP.waterDepthAt(px, pz) >= need)) continue;
                // sedikit masuk lagi supaya tidak berhenti tepat di bibir air dalam
                const qx = px + Math.cos(ang) * 0.5, qz = pz + Math.sin(ang) * 0.5;
                const tx = TP.waterDepthAt(qx, qz) >= need ? qx : px, tz = tx === qx ? qz : pz;
                const away = from ? Math.hypot(tx - from.x, tz - from.z) : 0;
                const score = r - Math.min(away, 6) * 0.08;
                if (score < bestScore) { bestScore = score; best = [tx, tz]; }
            }
            if (best) return best;
        }
        return null;
    },

    updateFish(dt) {
        const fish = this.fish || this.nibbleFish;
        const mesh = this.fishMesh;
        if (!fish || !mesh) {
            if (mesh) mesh.visible = false;
            return;
        }
        mesh.visible = true;
        const L = this.fishLength(fish);
        fish.ph = (fish.ph || 0) + dt * (3 + (fish.sp || 0.2) * 14 / Math.max(0.4, Math.sqrt(L * 2)) + (this.state === 'fight' ? 3 : 0));
        let wiggle = Math.min(1, (fish.sp || 0.2) * 0.9);
        const airborne = this.state === 'land' || this.state === 'trophy';
        if (airborne) {
            // menggantung di kail: kepala ke atas, mengibas-ngibas
            const hook = this.pointVec(FISH_HOOK, _fv1);
            const above = this.rod.tip.getWorldPosition(_fv2);
            const up = _fv3.subVectors(above, hook);
            if (up.lengthSq() < 1e-8) up.set(0, 1, 0);
            up.normalize();
            fish.ph += dt * 10;
            wiggle = 0.7 + Math.sin(this.stateT * 5) * 0.3;
            _fq1.setFromUnitVectors(new THREE.Vector3(0, 0, 1), up);
            let spin = Math.sin(this.stateT * 2.3) * 0.9 + this.stateT * 0.4;
            if (this.state === 'trophy' && this.catchCam) {
                const side = _fv4.set(1, 0, 0).applyQuaternion(_fq1);
                const face = Math.atan2(side.clone().cross(this.catchCam.dir).dot(up), side.dot(this.catchCam.dir));
                spin = face + Math.sin(this.stateT * 1.6) * 0.28;
                wiggle = 0.35 + Math.sin(this.stateT * 3) * 0.2;
            }
            _fq2.setFromAxisAngle(up, spin);
            mesh.quaternion.copy(_fq2).multiply(_fq1);
            mesh.position.copy(hook).addScaledVector(up, -L * 0.48);
        } else {
            const e = new THREE.Euler(0, Math.PI / 2 - fish.h, 0, 'YXZ');
            if (this.state === 'fight') e.z = Math.sin(fish.ph * 0.5) * 0.25;
            mesh.quaternion.setFromEuler(e);
            mesh.position.set(fish.x, fish.y, fish.z);
        }
        mesh.scale.setScalar(L);
        // pose dasar disimpan (dikirim ke pemain lain), lalu rontaan ditumpuk di atasnya
        const ud = mesh.userData;
        (ud.baseP || (ud.baseP = new THREE.Vector3())).copy(mesh.position);
        (ud.baseQ || (ud.baseQ = new THREE.Quaternion())).copy(mesh.quaternion);
        let thrashBend = 0;
        if (this.state !== 'fight') this.thrash = Math.max(0, this.thrash - dt * 3);
        if (window.PandoraFishThrash && this.thrashSt && !airborne && (this.state === 'fight' || this.thrashSt.jump > 0)) {
            const wLvl = this.waterInfo(fish.x, fish.z).level;
            const thrLvl = Number.isFinite(wLvl) ? wLvl : (Number.isFinite(fish.y) ? fish.y : this.groundAt(fish.x, fish.z));
            thrashBend = PandoraFishThrash.pose(this.thrashSt, mesh, thrLvl, L, this.thrash, dt);
            wiggle = Math.max(wiggle, this.thrash * 1.1);
        }
        const ph = mesh.userData.ph;
        if (ph) {
            ph.array[0] = fish.ph;
            ph.array[1] = wiggle;
            ph.array[2] = airborne ? 0 : 0.3;
            // lengkung badan: di udara meronta (C kiri-kanan), di air mengikuti laju belok
            let bend;
            if (airborne) bend = Math.sin(this.stateT * (this.state === 'trophy' ? 2.2 : 7.5)) * (this.state === 'trophy' ? 0.12 : 0.32);
            else {
                let dh = fish.h - (fish.hPrev === undefined ? fish.h : fish.hPrev); dh = Math.atan2(Math.sin(dh), Math.cos(dh));
                bend = THREE.MathUtils.clamp(dh / Math.max(1e-3, dt) * 0.14, -0.42, 0.42);
            }
            fish.hPrev = fish.h;
            fish.bd = (fish.bd || 0) + (bend - (fish.bd || 0)) * Math.min(1, dt * 10);
            ph.array[3] = fish.bd + thrashBend;
            ud.baseBend = fish.bd;
            ph.needsUpdate = true;
        }
    },

    // ---------- Air & tanah ----------
    waterInfo(x, z) {
        const TP = window.TerraPaint;
        if (TP && TP.ready && TP.waterLevelAt) {
            const level = TP.waterLevelAt(x, z);
            if (level === level) {
                const depth = TP.waterDepthAt ? TP.waterDepthAt(x, z) : level - this.groundAt(x, z);
                return { level, depth };
            }
        }
        if (typeof isWaterAtWorld === 'function' && typeof hasWaterDrawn === 'function' && hasWaterDrawn() && isWaterAtWorld(x, z)) {
            const level = typeof getWaterCurrentLevel === 'function' ? getWaterCurrentLevel() : 0;
            return { level, depth: level - this.groundAt(x, z) };
        }
        return { level: NaN, depth: -1 };
    },

    groundAt(x, z) {
        return typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(x, z) : 0;
    },

    // Tinggi terendah yang aman untuk titik tengah ikan: dasar tertinggi di bawah tengah, kepala & ekor
    // ditambah setengah tinggi badan, supaya tidak ada bagian tubuh yang menembus tanah di dalam air
    fishFloorY(fish, L) {
        const hl = L * 0.48, cx = Math.cos(fish.h || 0) * hl, cz = Math.sin(fish.h || 0) * hl;
        const g = Math.max(this.groundAt(fish.x, fish.z), this.groundAt(fish.x + cx, fish.z + cz), this.groundAt(fish.x - cx, fish.z - cz));
        return g + L * 0.11;
    },

    // ---------- Badan & joran ----------
    updateFacing(dt) {
        const root = wolfCharacter.root;
        let want = this.aimYaw;
        if ((this.state === 'wait' || this.state === 'settle' || this.state === 'reelin') && this.castYaw != null) {
            // badan tetap menghadap arah lemparan; panah kiri/kanan hanya menggeser joran
            want = this.castYaw;
        } else if (this.state === 'wait' || this.state === 'settle' || this.state === 'reelin' || this.state === 'strike') {
            want = Math.atan2(this.bob.x - root.position.x, this.bob.z - root.position.z);
        } else if ((this.state === 'fight') && this.fish) {
            want = Math.atan2(this.fish.x - root.position.x, this.fish.z - root.position.z);
        }
        if (want == null || !this.busy) return;
        const yaw = fishLerpAngle(root.rotation.y, want, Math.min(1, dt * (this.state === 'windup' ? 9 : 3.5)));
        // duduk di batu: badan berputar di atas pantat (terbatas), bukan bergeser dari batu
        if (window.PandoraRockSeat && PandoraRockSeat.applyYaw(root, yaw)) return;
        root.rotation.y = yaw;
    },

    // ---------- Geser joran kiri / kanan ----------
    // Panah kiri/kanan (A/D, atau tombol panah di layar sentuh) menggeser joran. Joran tetap di posisi
    // terakhir saat tombol dilepas; pelampung menyusul arah joran pelan-pelan di permukaan air.
    steerInput() {
        if (window.PandoraGearWheel && PandoraGearWheel.isOpen) return 0;
        let v = this.steerTouch;
        if (typeof keys !== 'undefined') v += (keys.d ? 1 : 0) - (keys.a ? 1 : 0);
        v += (this.steerArrowR ? 1 : 0) - (this.steerArrowL ? 1 : 0);
        return THREE.MathUtils.clamp(v, -1, 1);
    },

    updateSteer(dt) {
        const s = this.state;
        const canSteer = s === 'settle' || s === 'wait' || s === 'reelin' || s === 'fight';
        if (canSteer) {
            const input = this.steerInput();
            const spd = FISH_STEER_SPEED * (s === 'fight' ? FISH_STEER_FIGHT : 1);
            this.steer = THREE.MathUtils.clamp(this.steer + input * spd * dt, -FISH_STEER_MAX, FISH_STEER_MAX);
        } else if (s === 'held' || s === 'equip' || s === 'unequip' || s === 'windup') {
            this.steer += (0 - this.steer) * Math.min(1, dt * 4);
        }
        if (s === 'fight') {
            // bertarung: badan & joran menyentak cepat ke arah geser lalu sedikit memantul (pegas kurang teredam)
            for (let left = Math.min(dt, 0.1); left > 1e-5; left -= 0.02) {
                const h = Math.min(0.02, left);
                this.steerVisV += ((this.steer - this.steerVis) * 380 - this.steerVisV * 24) * h;
                this.steerVis += this.steerVisV * h;
            }
        } else {
            this.steerVis += (this.steer - this.steerVis) * Math.min(1, dt * 7);
            this.steerVisV *= Math.max(0, 1 - dt * 10);
        }
        if ((s === 'wait' || s === 'reelin') && this.castYaw != null && this.onWater && !this.nibbleFish) this.followFloat(dt);
        if (s === 'wait' || s === 'reelin') this.stepLureAttract(dt); else this.lureAcc = 0;
    },

    // Umpan yang bergerak (ditarik sedikit / digeser) memancing rasa penasaran ikan di sekitarnya:
    // ikan berbelok, berenang mendekat lalu berputar-putar di dekat umpan. Makin sering umpan hidup, makin cepat disambar.
    stepLureAttract(dt) {
        this.lureInterest = Math.max(0, (this.lureInterest || 0) - dt * 0.06);
        this.lureT = (this.lureT || 0) - dt;
        if (this.lureT > 0) return;
        this.lureT = 0.3;
        const m = this.lureAcc || 0;
        this.lureAcc = 0;
        const TP = window.TerraPaint;
        if (TP && TP.fish) for (const f of TP.fish) if (f.curT > 0) f.curT -= 0.3; // rasa penasaran memudar
        if (m < 0.03 || !this.onWater || this.nibbleFish || !TP || !TP.fish || !TP.fishSpecies) return;
        const pw = Math.min(1, m / 0.35);
        this.lureInterest = Math.min(1, this.lureInterest + pw * 0.2);
        const root = wolfCharacter.root.position;
        const cand = this.candidate && this.candidate.f;
        // multiplayer (bukan host): ikan digerakkan host, jadi umpan yang hidup dilaporkan ke host
        if (window.PandoraFishNet && PandoraFishNet.isClient()) PandoraFishNet.sendLure(this.bob.x, this.bob.z, pw, root.x, root.z, cand);
        else this.attractFish(this.bob.x, this.bob.z, pw, root.x, root.z, cand);
        // umpan yang hidup memendekkan tunggu ikan menyambar
        if (this.state === 'wait' && !this.candidate) this.nextCheck = Math.min(this.nextCheck, 0.5 + Math.random() * 0.4);
    },

    // Ikan di sekitar umpan yang ditarik tersentak jadi penasaran dan berenang mendekat (juga dipanggil host
    // untuk umpan pemain lain)
    attractFish(bx, bz, pw, rootX, rootZ, cand) {
        const TP = window.TerraPaint;
        if (!TP || !TP.fish || !TP.fishSpecies) return;
        const R = 3.5 + pw * 4.5;
        const root = { x: rootX, z: rootZ };
        // hanya beberapa ikan terdekat yang terpancing sekaligus, tidak seluruh danau
        let n = 0, busy = 0;
        for (const f of TP.fish) if (f.curT > 0) busy++;
        const room = Math.round(3 + pw * 4) - busy;
        const pool = [];
        for (const f of TP.fish) {
            if (f === cand || f.net || !(f.y === f.y) || f.scare > 0 || f.pend > 0 || f.st === 'flee' || f.esc > 0) continue;
            const d = Math.hypot(f.x - bx, f.z - bz);
            if (d > R || d < 0.5 || Math.hypot(f.x - root.x, f.z - root.z) < 2.5) continue;
            const again = (f.curT || 0) > 0;
            if (again && Math.random() < 0.6) continue; // sudah penasaran: sesekali saja diperbarui
            pool.push([d, f, again]);
        }
        pool.sort((a, b) => a[0] - b[0]);
        for (const [d, f, again] of pool) {
            if (!again && n >= room) continue;
            const shy = f.st === 'hide' ? 0.25 : 1;
            if (Math.random() > (0.3 + pw * 0.5) * shy * (1 - d / R * 0.5)) continue;
            const P = TP.fishSpecies[f.k];
            // tujuan: titik di sekitar umpan dari sisi ikan datang (tidak menabrak umpan)
            const a = Math.atan2(f.z - bz, f.x - bx) + (Math.random() - 0.5) * 1.6, r = 0.5 + Math.random() * 0.6;
            f.gx = bx + Math.cos(a) * r; f.gz = bz + Math.sin(a) * r;
            f.gt = 1.4 + Math.random() * 1.6 + pw; f.wp = null; f.esc = 0; f.curT = 2.5;
            if (f.st === 'hide' || f.st === 'rest' || f.st === 'hold' || f.st === 'graze') f.st = 'cruise';
            f.t = Math.max(f.t || 0, f.gt);
            f.tsp = P.spd[0] + (P.spd[1] - P.spd[0]) * (0.25 + pw * 0.35) * (0.7 + Math.random() * 0.6);
            if (!again) n++;
        }
    },

    // Pelampung berputar mengelilingi pemancing menuju arah ujung joran, jaraknya tetap. Seperti aslinya,
    // yang bergerak duluan adalah joran & senar (senar melengkung lalu menegang), baru setelah senar cukup
    // tertarik pelampung ikut terseret: mulai pelan, makin cepat, lalu melambat saat hampir lurus lagi.
    followFloat(dt) {
        const root = wolfCharacter.root.position;
        const bx = this.bob.x - root.x, bz = this.bob.z - root.z;
        const dist = Math.hypot(bx, bz);
        if (dist < 1.5) { this.floatVel = 0; return; }
        const cur = Math.atan2(bx, bz);
        const want = this.castYaw - this.steer; // ke kanan = sudut mengecil
        let da = (want - cur) % (Math.PI * 2);
        if (da > Math.PI) da -= Math.PI * 2;
        if (da < -Math.PI) da += Math.PI * 2;
        // busur yang harus ditempuh (m); sebagian pertama "dimakan" senar yang melengkung dulu
        const arc = Math.abs(da) * dist;
        const slackTake = FISH_FLOAT_SLACK;
        const wantSpeed = arc > slackTake ? Math.min(FISH_FLOAT_FOLLOW, (arc - slackTake) * 0.9 + 0.12) : 0;
        const v0 = this.floatVel || 0;
        // percepatan terbatas: air menahan pelampung, jadi tidak pernah melompat langsung
        const acc = wantSpeed > v0 ? FISH_FLOAT_ACCEL : FISH_FLOAT_ACCEL * 2.2;
        const v = v0 + THREE.MathUtils.clamp(wantSpeed - v0, -acc * dt, acc * dt);
        this.floatVel = v;
        if (v < 0.002 || Math.abs(da) < 0.002) return;
        const step = Math.min(Math.abs(da), v / dist * dt) * Math.sign(da);
        const a = cur + step;
        const nx = root.x + Math.sin(a) * dist, nz = root.z + Math.cos(a) * dist;
        if (this.waterInfo(nx, nz).depth < 0.15) { this.floatVel = 0; return; } // tidak menyeret pelampung ke darat
        this.lureAcc = (this.lureAcc || 0) + Math.abs(step) * dist;
        this.bob.x = nx;
        this.bob.z = nz;
        // riak kecil di belakang pelampung yang terseret
        this.floatRingT = (this.floatRingT || 0) - dt;
        if (this.floatRingT <= 0) {
            this.floatRingT = 0.45;
            const TP = window.TerraPaint;
            if (TP && TP.waterRing) TP.waterRing(nx, nz, 0.1);
        }
    },

    // ---------- Kamera tangkapan: zoom ke ikan, tepi layar digelapkan (vignette) ----------
    startCatchCam(fish) {
        const focus = this.fishMesh && this.fishMesh.visible ? this.fishMesh.position.clone() : this.pointVec(FISH_HOOK, new THREE.Vector3());
        if (!Number.isFinite(focus.x + focus.y + focus.z)) {
            if (this.rod && this.rod.tip) this.rod.tip.getWorldPosition(focus).addScaledVector(_fUp, -0.7);
            else focus.copy(wolfCharacter.root.position).addScaledVector(_fUp, 1.3);
        }
        // kamera tetap di sisi pemain melihat: arah dari ikan ke kamera saat ini, mendatar
        const dir = new THREE.Vector3().subVectors(camera.position, focus).setY(0);
        if (!(dir.lengthSq() > 1e-4)) dir.set(-Math.sin(wolfCharacter.root.rotation.y || 0), 0, -Math.cos(wolfCharacter.root.rotation.y || 0));
        dir.normalize();
        // sedikit menyamping supaya pemancing tidak menutupi ikan
        dir.applyAxisAngle(_fUp, 0.35);
        const L = this.fishLength(fish);
        this.catchCam = { k: 0, out: false, dir, focus, dist: THREE.MathUtils.clamp(L * 3.2 + 0.5, 0.9, 2.4), L };
        document.body.classList.add('fishing-catch-cam');
    },

    endCatchCam(instant) {
        if (!this.catchCam) return;
        if (instant) {
            this.catchCam = null;
            document.body.classList.remove('fishing-catch-cam');
            if (typeof camera !== 'undefined' && camera && camera.view && camera.view.enabled) camera.clearViewOffset();
            if (this.hud && this.hud.bokeh) { this.hud.bokeh.style.opacity = '0'; this.hud.bokeh.classList.remove('on'); }
        } else {
            this.catchCam.out = true;
            document.body.classList.remove('fishing-catch-cam');
        }
    },

    // Area layar yang bebas dari kartu tangkapan & petunjuk bawah: pusat (px) dan tinggi (pecahan tinggi layar)
    catchFrame() {
        const W = window.innerWidth, H = window.innerHeight;
        const bottom = H - Math.min(90, H * 0.16);
        const card = this.hud && this.hud.card;
        const r = card && card.classList.contains('visible') ? card.getBoundingClientRect() : null;
        if (r && r.width > 0) {
            if (W > H * 1.1) {
                const left = Math.min(W * 0.6, r.right + 16);
                return { cx: (left + W) / 2, cy: bottom / 2 + 8, h: bottom / H * 0.92 };
            }
            const top = Math.min(H * 0.55, r.bottom + 12);
            return { cx: W / 2, cy: (top + bottom) / 2, h: (bottom - top) / H };
        }
        return { cx: W / 2, cy: H * 0.48, h: 0.8 };
    },

    updateCatchCam(dt) {
        const cc = this.catchCam;
        if (!cc) return;
        cc.k = cc.out ? Math.max(0, cc.k - dt / 0.5) : Math.min(1, cc.k + dt / 0.75);
        const bokeh = this.hud && this.hud.bokeh;
        if (cc.out && cc.k <= 0) {
            this.catchCam = null;
            if (bokeh) { bokeh.style.opacity = '0'; bokeh.classList.remove('on'); }
            return;
        }
        const e = THREE.MathUtils.smootherstep(cc.k, 0, 1);
        if (bokeh && !bokeh.classList.contains('on')) bokeh.classList.add('on');
        if (this.fish && this.fishMesh && this.fishMesh.visible) {
            const fp = this.fishMesh.position;
            if (Number.isFinite(fp.x + fp.y + fp.z)) cc.focus.lerp(fp, 1 - Math.exp(-18 * dt));
        }
        if (!Number.isFinite(cc.focus.x + cc.focus.y + cc.focus.z) || !Number.isFinite(cc.dir.x + cc.dir.y + cc.dir.z)) {
            this.endCatchCam(true);
            return;
        }
        // ikan dibingkai di area layar yang tidak tertutup kartu nama ikan: layar mendatar = kartu di kiri,
        // ikan di tengah sisa kanan; layar tegak = kartu di atas, ikan di tengah sisa bawah
        const frame = this.catchFrame();
        const FOV = 36;
        const tanH = Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
        const distFit = THREE.MathUtils.clamp(cc.L / (2 * tanH * 0.62 * frame.h), 0.9, 3.4);
        cc.distCur = cc.distCur == null ? distFit : cc.distCur + (distFit - cc.distCur) * Math.min(1, dt * 4);
        cc.dist = cc.distCur;
        // kamera permainan sudah dihitung untuk frame ini; kamera tangkapan dicampur di atasnya
        const camPos = _fv1.copy(cc.focus).addScaledVector(cc.dir, cc.dist).addScaledVector(_fUp, 0.05 + cc.L * 0.15);
        const g = this.groundAt(camPos.x, camPos.z) + 0.3;
        if (camPos.y < g) camPos.y = g;
        if (!Number.isFinite(camPos.x + camPos.y + camPos.z)) { this.endCatchCam(true); return; }
        const lookFrom = _fv2.copy(controls.target);
        if (!Number.isFinite(lookFrom.x + lookFrom.y + lookFrom.z)) lookFrom.copy(cc.focus);
        camera.position.lerp(camPos, e);
        camera.lookAt(lookFrom.lerp(cc.focus, e));
        const fov = THREE.MathUtils.lerp(camera.fov, FOV, e);
        if (Math.abs(fov - camera.fov) > 0.001) { camera.fov = fov; camera.updateProjectionMatrix(); }
        // geser bidang pandang (satuan: tinggi layar) supaya titik fokus jatuh di tengah area bebas
        const W = window.innerWidth, H = window.innerHeight, asp = W / H;
        const v = camera.view && camera.view.enabled ? camera.view : null;
        const baseX = v ? v.offsetX / v.fullHeight : 0, baseY = v ? v.offsetY / v.fullHeight : 0;
        const wantX = (W / 2 - frame.cx) / H, wantY = (H / 2 - frame.cy) / H;
        cc.offX = cc.offX == null ? wantX : cc.offX + (wantX - cc.offX) * Math.min(1, dt * 5);
        cc.offY = cc.offY == null ? wantY : cc.offY + (wantY - cc.offY) * Math.min(1, dt * 5);
        camera.setViewOffset(asp, 1, THREE.MathUtils.lerp(baseX, cc.offX, e), THREE.MathUtils.lerp(baseY, cc.offY, e), asp, 1);
        camera.updateMatrixWorld();
        // vignette lembut berpusat di area ikan (tanpa blur)
        if (bokeh) {
            bokeh.style.setProperty('--fx', frame.cx.toFixed(0) + 'px');
            bokeh.style.setProperty('--fy', frame.cy.toFixed(0) + 'px');
            bokeh.style.opacity = e.toFixed(3);
        }
    },

    updateCrank(dt) {
        if (!FISH_CRANK_STATES[this.state]) this.crankSpeed = 0;
        this.crank += this.crankSpeed * dt;
        // bunyi gulungan: klik ratchet sintetis (gelombang buatan) mengikuti putaran engkol, bukan rekaman
        if (this.crankSpeed > 0) {
            this.tickAcc += this.crankSpeed * dt;
            if (this.tickAcc > 0.9) {
                this.tickAcc = 0;
                this.sound('tick', 0.35, { id: 'none' });
            }
        }
        if (this.rod) this.rod.setCrank(this.crank);
    },

    // Frame badan: mengikuti titik tengah bahu aktual (bukan sekadar root kaku) agar lengan ikut bergerak alami
    // saat berjalan/berlari/idle dan tidak menembus dada atau rompi.
    bodyFrame() {
        const root = wolfCharacter.root;
        const yaw = root.rotation.y;
        const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
        const right = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
        const M = PandoraFishingRig.measure;
        const B = PandoraFishingRig.bones;
        const chest = new THREE.Vector3();
        if (B.rArm && B.lArm) {
            const rs = B.rArm.getWorldPosition(_fv4);
            const ls = B.lArm.getWorldPosition(_fv3);
            chest.addVectors(rs, ls).multiplyScalar(0.5);
        } else {
            let bob = 0;
            if (B.hips) bob = B.hips.getWorldPosition(_fv4).y - root.position.y - M.hipsH;
            chest.copy(root.position).addScaledVector(_fUp, M.shoulderH + THREE.MathUtils.clamp(bob, -0.3, 0.2));
        }
        const torsoAxis = B.hips ? B.hips.getWorldPosition(new THREE.Vector3()) : root.position.clone().addScaledVector(_fUp, M.hipsH);
        const torsoR = Math.max(0.21, (M.shoulderHalf || 0.2) * 1.05);
        return { fwd, right, up: _fUp.clone(), chest, hips: torsoAxis, torsoR, scale: THREE.MathUtils.clamp(M.shoulderH / 1.6, 0.6, 1.6) };
    },

    bodyPoint(frame, v, out) {
        return out.copy(frame.chest).addScaledVector(frame.right, v[0] * frame.scale).addScaledVector(frame.up, v[1] * frame.scale).addScaledVector(frame.fwd, v[2] * frame.scale);
    },

    solveBody(dt, w) {
        const rig = PandoraFishingRig;
        if (!rig.beginFrame()) return;
        // pose menuju target
        if (this.poseRate > 0) fishLerpPose(this.pose, this.poseTarget, Math.min(1, dt * this.poseRate), this.pose);
        const pose = this.pose;
        // pose tangan kiri:
        // - saat bertarung dengan ikan ('strike' / 'fight' / 'land'): kedua tangan selalu memegang joran/reel
        // - saat menunggu umpan ('wait' / 'settle' / 'reelin'): tangan kiri natural ke bawah, naik memutar engkol hanya saat O / Q ditekan
        const wantLeft = this.poseTarget.lmode;
        const inFight = this.state === 'fight' || this.state === 'strike' || this.state === 'land';
        const crankingNow = !!(this.circleHeld || this.reelQueue > 0.02);
        const targetLW = (wantLeft === 'knob' && !inFight) ? (crankingNow ? pose.lw : 0) : pose.lw;
        if (wantLeft !== this.leftMode) {
            this.leftW = Math.max(0, this.leftW - dt * 9);
            if (this.leftW <= 0.02) this.leftMode = wantLeft;
        } else {
            const rateL = targetLW > this.leftW ? 11 : 7;
            this.leftW += (targetLW - this.leftW) * Math.min(1, dt * rateL);
        }
        const F = this.bodyFrame();
        const W = this.weight * THREE.MathUtils.smoothstep(this.equipT, 0, 1);

        // pitch yang dinamis saat tarik-ulur: joran makin tegak saat ikan menarik
        let pitch = pose.pitch;
        let yaw = pose.yaw + THREE.MathUtils.radToDeg(this.steerVis);
        // ayunan halus organik saat membawa joran (bernapas waktu diam, ikut langkah saat jalan/lari)
        let carryBobY = 0, carryBobF = 0, carryBobR = 0;
        if (this.state === 'held' || this.state === 'equip') {
            const spd = Math.abs((w && w.currentSpeed) || 0);
            const t = this.stateT || 0;
            if (spd > 0.25) {
                const walkK = Math.min(1, spd / 4.5);
                const freq = 4.6 + walkK * 4.4;
                carryBobY = Math.sin(t * freq) * (0.016 + walkK * 0.018);
                carryBobF = Math.cos(t * freq * 0.5) * (0.014 + walkK * 0.018);
                carryBobR = Math.sin(t * freq * 0.5) * 0.012;
                pitch += Math.sin(t * freq) * (1.8 + walkK * 2.2);
            } else {
                carryBobY = Math.sin(t * 1.55) * 0.01;
                pitch += Math.sin(t * 1.55) * 0.9;
            }
        }
        if (this.state === 'fight') pitch += this.tension * 16 - 6 + Math.sin(this.stateT * 9) * this.tension * 2;
        if (this.state === 'wait') pitch += Math.sin(this.stateT * 0.9) * 1.5;
        const pr = THREE.MathUtils.degToRad(pitch);
        const yr = THREE.MathUtils.degToRad(yaw);
        // kecepatan & percepatan sudut joran untuk lengkungan inersia
        const dtSafe = Math.max(dt, 1e-4);
        if (this.pitchPrev == null) this.pitchPrev = pr;
        const vel = (pr - this.pitchPrev) / dtSafe;
        const acc = (vel - this.pitchVel) / dtSafe;
        this.pitchVel = vel;
        this.pitchPrev = pr;
        this.pitchAcc = THREE.MathUtils.clamp(acc, -900, 900);

        // badan
        // dada ikut arah joran; ke kiri hanya sedikit supaya bahu kiri tidak mundur (lengan kiri menempel rompi)
        // saat bertarung badan ikut condong ke arah sentakan (makin cepat ayunan, makin dalam condongnya)
        const fightSide = this.state === 'fight'
            ? THREE.MathUtils.clamp(this.steerVis * FISH_SIDE_LEAN + this.steerVisV * 0.025, -0.22, 0.22) : 0;
        const twistBase = (this.leftMode === 'knob') ? (pose.twist * this.leftW) : pose.twist;
        rig.applySpine(twistBase - this.steerVis * (this.steerVis < 0 ? 0.12 : 0.4), pose.lean, pose.side + fightSide, W, F.right, F.up);

        // rangka joran prosedural
        const hdir = F.fwd.clone().multiplyScalar(Math.cos(yr)).addScaledVector(F.right, Math.sin(yr));
        const D = hdir.clone().multiplyScalar(Math.cos(pr)).addScaledVector(F.up, Math.sin(pr)).normalize();
        const U = hdir.clone().multiplyScalar(-Math.sin(pr)).addScaledVector(F.up, Math.cos(pr)).normalize();
        if (pose.roll) U.applyAxisAngle(D, pose.roll);
        const X = new THREE.Vector3().crossVectors(D, U);
        const rodQuat = new THREE.Quaternion().setFromRotationMatrix(_fm1.makeBasis(X, D, U));
        const gs = Math.sin(this.steerVis);
        // geser ke kanan: genggaman ke samping kanan; ke kiri: sedikit ke tengah tapi lebih maju, menjauhi perut
        const grip = this.bodyPoint(F, gs >= 0
            ? [pose.g[0] + gs * 0.1 + carryBobR, pose.g[1] + carryBobY, pose.g[2] - gs * 0.04 + carryBobF]
            : [pose.g[0] + gs * 0.05 + carryBobR, pose.g[1] + carryBobY, pose.g[2] - gs * 0.06 + carryBobF], new THREE.Vector3());
        // Duduk di batu: genggaman turun ke atas paha kanan dekat lutut (lengan bawah bertumpu di paha), siku ke luar
        const seatPole = new THREE.Vector3();
        const seatK = window.PandoraRockSeat ? PandoraRockSeat.seatGrip(wolfCharacter, F.fwd, F.right, _fv4, seatPole) : 0;
        if (seatK > 0) grip.lerp(_fv4, seatK);
        // Tolak titik genggam keluar dari silinder badan (pinggul -> dada) agar tangan & gagang tidak pernah menembus rompi/perut
        if (F.hips) {
            const segY = Math.max(0.25, F.chest.y - F.hips.y);
            const tH = THREE.MathUtils.clamp((grip.y - F.hips.y) / segY, -0.15, 1.05);
            const cX = F.hips.x + (F.chest.x - F.hips.x) * tH;
            const cZ = F.hips.z + (F.chest.z - F.hips.z) * tH;
            const dx = grip.x - cX, dz = grip.z - cZ;
            const dXZ = Math.hypot(dx, dz);
            const minClear = F.torsoR + 0.13 * F.scale;
            if (dXZ < minClear) {
                if (dXZ > 1e-4) {
                    const push = minClear - dXZ;
                    grip.x += (dx / dXZ) * push;
                    grip.z += (dz / dXZ) * push;
                } else {
                    grip.addScaledVector(F.fwd, minClear);
                }
            }
            // Saat berdiri tegak (bukan duduk), pastikan tangan kanan tidak terlalu masuk ke sisi kanan badan/rompi
            const sideRight = (grip.x - cX) * F.right.x + (grip.z - cZ) * F.right.z;
            const minRight = F.torsoR + 0.04 * F.scale;
            if (seatK < 0.05 && this.state === 'held' && sideRight < minRight) {
                grip.addScaledVector(F.right, minRight - sideRight);
            }
        }
        const rodPos = grip.clone().addScaledVector(D, -this.rod.gripY);

        // tangan kanan menggenggam dudukan reel (genggaman diagonal di telapak)
        const thR = THREE.MathUtils.degToRad(38);
        const basisR = {
            F: D.clone().multiplyScalar(Math.cos(thR)).addScaledVector(U, -Math.sin(thR)).normalize(),
            L: D.clone().multiplyScalar(Math.sin(thR)).addScaledVector(U, Math.cos(thR)).normalize(),
            N: new THREE.Vector3().crossVectors(U, D).normalize()
        };
        const torso = F.hips ? { hips: F.hips, chest: F.chest, radius: F.torsoR, fwd: F.fwd } : null;
        const targetR = rig.handTarget(true, grip, basisR, { f: 0.6, n: 0.027, l: 0.004 });
        const poleR = this.bodyPoint(F, pose.poleR, new THREE.Vector3());
        if (seatK > 0) poleR.lerp(seatPole, seatK);
        rig.solveHand(true, targetR, poleR, W, torso);
        // offset joran terhadap tangan dihitung dari pose yang diinginkan (konstan), lalu joran
        // mengikuti tangan sebenarnya: saat bobot IK turun (memukul, dodge) joran tetap di genggaman
        const qInv = targetR.qHand.clone().invert();
        this.handOffset = {
            q: qInv.clone().multiply(rodQuat),
            p: rodPos.clone().sub(targetR.wristTarget).applyQuaternion(qInv)
        };
        const handBone = rig.bones.rHand;
        const hq = handBone.getWorldQuaternion(new THREE.Quaternion());
        const hp = handBone.getWorldPosition(new THREE.Vector3());
        const rodQ = hq.clone().multiply(this.handOffset.q);
        const rodP = hp.clone().add(this.handOffset.p.clone().applyQuaternion(hq));
        const g = this.rod.group;
        // saat dikeluarkan / disimpan joran mengecil ke arah genggaman, bukan ke pangkalnya
        const sc = 0.2 + 0.8 * THREE.MathUtils.smoothstep(this.equipT, 0, 1);
        const axisD = new THREE.Vector3(0, 1, 0).applyQuaternion(rodQ);
        rodP.addScaledVector(axisD, this.rod.gripY * (1 - sc));
        g.position.copy(rodP);
        g.quaternion.copy(rodQ);
        g.scale.setScalar(sc);
        g.visible = this.equipT > 0.01;
        this.updateBend(dt, rodQ);
        g.updateMatrixWorld(true);

        // tangan kiri: gagang belakang (melempar) atau kenop engkol (menggulung)
        // Arah jari (F) dibuat sejajar datangnya lengan bawah kiri (maju & sedikit ke kanan) dengan ibu jari ke atas
        // agar pergelangan tidak patah/terpelintir dan telapak menghadap ke dalam ke arah reel/gagang.
        const DL = new THREE.Vector3(0, 1, 0).applyQuaternion(rodQ);
        const UL = new THREE.Vector3(0, 0, 1).applyQuaternion(rodQ);
        const XL = new THREE.Vector3(1, 0, 0).applyQuaternion(rodQ);
        let targetL;
        if (this.leftMode === 'knob') {
            const knob = this.rod.reel.knob.getWorldPosition(new THREE.Vector3());
            const Fk = DL.clone().multiplyScalar(0.72).addScaledVector(XL, 0.55).addScaledVector(UL, -0.28).normalize();
            const Lk = UL.clone().addScaledVector(DL, 0.25);
            Lk.addScaledVector(Fk, -Lk.dot(Fk)).normalize();
            const Nk = new THREE.Vector3().crossVectors(Fk, Lk).normalize();
            targetL = rig.handTarget(false, knob, { F: Fk, L: Lk, N: Nk }, { f: 0.78, n: 0.014, l: 0.006 });
        } else {
            const butt = rodP.clone().addScaledVector(DL, this.rod.buttY * sc);
            const Fb = DL.clone().multiplyScalar(0.76).addScaledVector(XL, 0.44).addScaledVector(UL, -0.36).normalize();
            const Lb = UL.clone().multiplyScalar(0.86).addScaledVector(DL, 0.51);
            Lb.addScaledVector(Fb, -Lb.dot(Fb)).normalize();
            const Nb = new THREE.Vector3().crossVectors(Fb, Lb).normalize();
            targetL = rig.handTarget(false, butt, { F: Fb, L: Lb, N: Nb }, { f: 0.62, n: 0.026, l: 0.005 });
        }
        const poleL = this.bodyPoint(F, pose.poleL, new THREE.Vector3());
        const wl = W * this.leftW;
        rig.solveHand(false, targetL, poleL, wl, torso);

        // jari menggenggam
        const curlR = W * pose.curl;
        const curlL = wl * pose.curl * (this.leftMode === 'knob' ? 0.75 : 1);
        rig.curlFingers(true, curlR);
        rig.curlFingers(false, curlL);
        this.netCurl = [curlR, curlL];

        // kepala melihat pelampung / ikan / arah lemparan
        let look = null;
        if (this.state === 'fight' && this.fish) look = new THREE.Vector3(this.fish.x, this.fish.y, this.fish.z);
        else if (['wait', 'settle', 'reelin', 'strike'].includes(this.state)) look = this.pointVec(FISH_BOB, new THREE.Vector3());
        else if (this.state === 'flight') look = this.pointVec(FISH_BOB, new THREE.Vector3());
        else if (this.state === 'windup' || this.state === 'cast') look = wolfCharacter.root.position.clone().addScaledVector(this.castDir || F.fwd, 12);
        else if (this.state === 'land' || this.state === 'trophy') look = this.pointVec(FISH_HOOK, new THREE.Vector3());
        // arah wajah saat ini = depan badan yang sudah diputar twist
        if (look) rig.lookAt(look, F.fwd.clone().applyAxisAngle(F.up, pose.twist * W), W * 0.85);
        rig.endFrame();
    },

    // Lengkung joran: pegas teredam (whip) dari tarikan senar + inersia ayunan
    updateBend(dt, rodQ) {
        const b = this.bend;
        let tx = 0, tz = 0;
        if (this.pts) {
            const tip = this.rod.tip.getWorldPosition(_fv1);
            const next = this.pointVec(1, _fv2);
            const dir = next.sub(tip);
            if (dir.lengthSq() > 1e-8) {
                dir.normalize().applyQuaternion(_fq1.copy(rodQ).invert());
                let mag = 0.06;
                // makin berat ikan, makin dalam lengkungnya; joran yang lebih lentur (strength kecil) melengkung lebih jauh
                const wk = this.fish ? this.fishWeightK(this.fish) : 0;
                const soft = 1.18 - 0.28 * Math.min(1.4, FISHING_ROD_TYPES[this.rodId].strength || 1);
                if (this.state === 'fight') mag = Math.min(1.08, (0.12 + this.tension * 0.62) * (0.5 + wk * 0.95) * soft + (this.fish ? this.fish.lunge || 0 : 0) * 0.12 * wk);
                else if (this.state === 'land' || this.state === 'trophy') mag = Math.min(1, (0.14 + wk * 0.75) * soft);
                else if (this.state === 'flight') mag = 0.18;
                else if (this.state === 'reelin') mag = 0.14;
                tx = dir.x * mag;
                tz = dir.z * mag;
            }
        }
        // ujung tertinggal saat joran dipercepat (ayunan ke depan melengkung ke belakang)
        tz += THREE.MathUtils.clamp(-(this.pitchAcc || 0) * 0.0028, -0.55, 0.55);
        const K = 280, C = 6.5;
        b.vx += ((tx - b.x) * K - b.vx * C) * dt;
        b.vz += ((tz - b.z) * K - b.vz * C) * dt;
        b.x += b.vx * dt;
        b.z += b.vz * dt;
        b.x = THREE.MathUtils.clamp(b.x, -1.1, 1.1);
        b.z = THREE.MathUtils.clamp(b.z, -1.1, 1.1);
        this.rod.bend(b.x, b.z);
    },

    // ---------- Senar (verlet) ----------
    pointVec(i, out) {
        const p = this.pts;
        return out.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
    },

    setPoint(i, v) {
        const p = this.pts, q = this.prev;
        p[i * 3] = q[i * 3] = v.x;
        p[i * 3 + 1] = q[i * 3 + 1] = v.y;
        p[i * 3 + 2] = q[i * 3 + 2] = v.z;
    },

    pinPoint(i, v) {
        if (!v || !Number.isFinite(v.x + v.y + v.z)) return;
        const p = this.pts, q = this.prev;
        q[i * 3] = p[i * 3]; q[i * 3 + 1] = p[i * 3 + 1]; q[i * 3 + 2] = p[i * 3 + 2];
        p[i * 3] = v.x; p[i * 3 + 1] = v.y; p[i * 3 + 2] = v.z;
        this.pinned[i] = 1;
    },

    // Senar disusun ulang menggantung dari ujung joran. Dijalankan di simulateLine setelah joran
    // ditempatkan di tangan, supaya titik-titik tidak terlempar dari posisi lama.
    resetLine(home) {
        if (!this.pts) return;
        this.lineResetPending = true;
        if (home) {
            this.flight = null;
            this.onWater = false;
        }
    },

    placeLineHome() {
        this.lineResetPending = false;
        const tip = this.rod.tip.getWorldPosition(new THREE.Vector3());
        this.mainLen = FISH_HELD_LINE;
        const n = FISH_HOOK + 1;
        for (let i = 0; i < n; i++) {
            const d = i <= FISH_BOB ? (i / FISH_BOB) * FISH_HELD_LINE : FISH_HELD_LINE + ((i - FISH_BOB) / FISH_LINE_LEADER) * FISH_LEADER_LEN;
            this.setPoint(i, _fv1.copy(tip).addScaledVector(_fUp, -d));
            this.inv[i] = 1;
            this.pinned[i] = 0;
        }
        this.inv[0] = 0;
        this.inv[FISH_BOB] = 0.3;
        this.inv[FISH_SINKER] = 0.45;
        this.inv[FISH_HOOK] = 0.6;
        this.pinned[0] = 1;
    },

    simulateLine(dt) {
        if (!this.pts) return;
        if (this.lineResetPending) this.placeLineHome();
        const p = this.pts, q = this.prev, inv = this.inv, pin = this.pinned;
        const n = FISH_HOOK + 1;
        const tip = this.rod.tip.getWorldPosition(_fv1);
        p[0] = tip.x; p[1] = tip.y; p[2] = tip.z;
        q[0] = tip.x; q[1] = tip.y; q[2] = tip.z;
        // pelampung kinematik di air: naik-turun, celupan saat dipatuk, hanyut sedikit
        const s = this.state;
        const bobInWater = this.onWater && (s === 'settle' || s === 'wait' || s === 'strike' || s === 'reelin');
        if (bobInWater) {
            const bob = this.bob;
            bob.dipV += (-bob.dip * 60 - bob.dipV * 7) * dt;
            if (this.biteWindow > 0) bob.dipV += (-0.2 - bob.dip) * 30 * dt;
            bob.dip += bob.dipV * dt;
            bob.x += bob.drift.x * dt * (this.biteWindow > 0 ? 1 : 0);
            bob.z += bob.drift.y * dt * (this.biteWindow > 0 ? 1 : 0);
            const lvl = this.waterInfo(bob.x, bob.z).level;
            const t = performance.now() * 0.001;
            const y = (lvl === lvl ? lvl : this.groundAt(bob.x, bob.z)) - FISH_BOBBER_EYE + Math.sin(t * 1.7) * 0.006 + Math.min(0.02, bob.dip);
            this.pinPoint(FISH_BOB, _fv2.set(bob.x, y, bob.z));
        } else if (s === 'settle' || s === 'wait' || s === 'reelin' || s === 'strike') {
            // di darat: pelampung tergeletak
            const g = this.groundAt(this.bob.x, this.bob.z);
            this.pinPoint(FISH_BOB, _fv2.set(this.bob.x, g + 0.02, this.bob.z));
        } else if (s !== 'flight') {
            pin[FISH_BOB] = 0;
        }
        // kail menempel di mulut ikan saat ditarik / diangkat
        const fish = this.fish;
        if (fish && (s === 'fight' || s === 'strike')) {
            this.pinPoint(FISH_HOOK, this.fishMouth(fish, _fv3));
        } else if (fish && (s === 'land' || s === 'trophy')) {
            // ikan diangkat dari air lalu menggantung tenang di bawah ujung joran, siap disorot kamera
            const to = _fv3.copy(tip).addScaledVector(_fUp, -(this.mainLen + FISH_LEADER_LEN));
            if (this.catchCam) {
                // ayunan kecil ke kiri-kanan layar supaya ikan tetap terasa hidup
                const side = _fv4.crossVectors(_fUp, this.catchCam.dir).normalize();
                to.addScaledVector(side, Math.sin(this.stateT * 1.5) * 0.035);
            }
            const k = fish.lift;
            if (k < 1) this.pinPoint(FISH_HOOK, _fv4.copy(fish.liftFrom).lerp(to, fishEaseOutCubic(k)).addScaledVector(_fUp, Math.sin(k * Math.PI) * 0.6));
            else this.pinPoint(FISH_HOOK, to);
        } else {
            pin[FISH_HOOK] = 0;
        }
        this.inv[FISH_HOOK] = 0.6;
        // integrasi verlet dengan koreksi waktu (dibatasi agar lonjakan dt / jeda tab tidak meledakkan senar jadi NaN)
        const dt0 = this.lastDt || dt;
        const ratio = THREE.MathUtils.clamp(dt0 > 1e-4 ? dt / dt0 : 1, 0.25, 2.0);
        this.lastDt = dt;
        // redaman per detik (bukan per frame): saat waktu dilambatkan (roda L1 / tas) redaman per frame
        // menghabiskan kecepatan sebelum gravitasi sempat bekerja, sehingga kail tampak melayang di udara
        const dampWater = Math.pow(0.82, dt * 60), dampAir = Math.pow(0.985, dt * 60);
        for (let i = 1; i < n; i++) {
            if (pin[i]) continue;
            const ix = i * 3;
            if (!Number.isFinite(p[ix] + p[ix + 1] + p[ix + 2] + q[ix] + q[ix + 1] + q[ix + 2])) {
                p[ix] = q[ix] = tip.x;
                p[ix + 1] = q[ix + 1] = tip.y - i * 0.05;
                p[ix + 2] = q[ix + 2] = tip.z;
                continue;
            }
            const under = this.isUnderwater(p[ix], p[ix + 1], p[ix + 2]);
            const damp = under ? dampWater : dampAir;
            const grav = under ? (i >= FISH_SINKER ? 2.5 : 0.6) : FISH_GRAVITY;
            for (let k = 0; k < 3; k++) {
                const cur = p[ix + k];
                const v = (cur - q[ix + k]) * damp * ratio;
                q[ix + k] = cur;
                p[ix + k] = cur + v - (k === 1 ? grav * dt * dt : 0);
            }
        }
        // batasan jarak antar titik
        const mainSeg = Math.max(0.02, this.mainLen / FISH_LINE_MAIN);
        const leadSeg = FISH_LEADER_LEN / FISH_LINE_LEADER;
        for (let it = 0; it < 18; it++) {
            for (let i = 0; i < n - 1; i++) {
                const a = i * 3, b = a + 3;
                const wa = pin[i] ? 0 : inv[i], wb = pin[i + 1] ? 0 : inv[i + 1];
                const ws = wa + wb;
                if (ws <= 0) continue;
                const rest = i < FISH_BOB ? mainSeg : leadSeg;
                const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
                const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
                // senar tidak bisa didorong (hanya menarik): ruas yang lebih pendek dibiarkan kendur
                if (d <= rest) continue;
                const diff = (d - rest) / d / ws;
                p[a] += dx * diff * wa; p[a + 1] += dy * diff * wa; p[a + 2] += dz * diff * wa;
                p[b] -= dx * diff * wb; p[b + 1] -= dy * diff * wb; p[b + 2] -= dz * diff * wb;
            }
        }
        // senar mengapung di permukaan air, tidak menembus tanah
        for (let i = 1; i < n; i++) {
            if (pin[i]) continue;
            const ix = i * 3;
            const x = p[ix], z = p[ix + 2];
            const gnd = this.groundAt(x, z) + 0.006;
            if (p[ix + 1] < gnd) {
                p[ix + 1] = gnd;
                q[ix] += (p[ix] - q[ix]) * 0.4;
                q[ix + 2] += (p[ix + 2] - q[ix + 2]) * 0.4;
                q[ix + 1] = gnd;
            }
            if (i < FISH_BOB) {
                const info = this.waterInfo(x, z);
                if (info.depth > 0 && p[ix + 1] < info.level - 0.004) p[ix + 1] = info.level - 0.004;
            } else if (i === FISH_BOB && this.state === 'fight') {
                // pelampung terseret tapi tetap ingin mengapung
                const info = this.waterInfo(x, z);
                if (info.depth > 0 && p[ix + 1] < info.level - FISH_BOBBER_EYE) p[ix + 1] += (info.level - FISH_BOBBER_EYE - p[ix + 1]) * 0.25;
            }
        }
    },

    // Saat bertarung senar tertarik ikan: titik-titik verlet (yang melendut karena gravitasi) ditarik ke
    // garis lurus ujung joran -> pelampung -> mulut ikan. Lendutan kecil hanya tersisa saat tegangan rendah,
    // dan senar bergetar halus saat ikan menarik kuat.
    straightenFightLine(dt) {
        const fish = this.fish;
        if (!fish || this.snapped || !this.pts) {
            this.lineTautK = 0;
            return;
        }
        // Ikan tergantung di udara (diangkat / sorotan trofi): berat ikan menarik senar lurus tegang
        // dari ujung joran ke moncong ikan sehingga tidak menekuk / melendut di sekitar mulut ikan
        if (this.state === 'trophy' || this.state === 'land') {
            this.lineTautK = 0;
            const p = this.pts, q = this.prev;
            const ax = p[0], ay = p[1], az = p[2];
            const hi = FISH_HOOK * 3;
            const bx = p[hi], by = p[hi + 1], bz = p[hi + 2];
            const total = Math.max(0.01, this.mainLen + FISH_LEADER_LEN);
            const bobU = this.mainLen / total;
            const k = this.state === 'trophy' ? Math.min(1, dt * 22 + 0.35) : Math.min(1, dt * 10);
            for (let i = 1; i < FISH_HOOK; i++) {
                const u = i <= FISH_BOB
                    ? (i / FISH_BOB) * bobU
                    : bobU + ((i - FISH_BOB) / (FISH_HOOK - FISH_BOB)) * (1 - bobU);
                const ix = i * 3;
                const tx = ax + (bx - ax) * u;
                const ty = ay + (by - ay) * u;
                const tz = az + (bz - az) * u;
                p[ix] += (tx - p[ix]) * k;
                p[ix + 1] += (ty - p[ix + 1]) * k;
                p[ix + 2] += (tz - p[ix + 2]) * k;
                if (q) {
                    q[ix] += (p[ix] - q[ix]) * k;
                    q[ix + 1] += (p[ix + 1] - q[ix + 1]) * k;
                    q[ix + 2] += (p[ix + 2] - q[ix + 2]) * k;
                }
            }
            return;
        }
        if (this.state !== 'fight') {
            this.lineTautK = 0;
            return;
        }
        const rod = FISHING_ROD_TYPES[this.rodId];
        const tn = THREE.MathUtils.clamp(this.tension / (0.95 * rod.strength + 0.12), 0, 1);
        // masuk ke kondisi tegang cepat (sentakan pertama), tidak langsung kaku
        this.lineTautK = Math.min(1, (this.lineTautK || 0) + dt * 5);
        const k = this.lineTautK * (0.82 + 0.18 * Math.min(1, tn * 1.6));
        const p = this.pts, q = this.prev;
        const t = performance.now() * 0.001;
        const hum = Math.max(0, tn - 0.55) * 0.016;     // getaran senar saat tegangan tinggi
        const tip = _fv1.set(p[0], p[1], p[2]);
        const straighten = (i0, i1, sagMax) => {
            const ax = p[i0 * 3], ay = p[i0 * 3 + 1], az = p[i0 * 3 + 2];
            const bx = p[i1 * 3], by = p[i1 * 3 + 1], bz = p[i1 * 3 + 2];
            const len = Math.hypot(bx - ax, by - ay, bz - az);
            const sag = sagMax * len;
            for (let i = i0 + 1; i < i1; i++) {
                const u = (i - i0) / (i1 - i0);
                const bell = 4 * u * (1 - u);
                const ix = i * 3;
                const tx = ax + (bx - ax) * u;
                const ty = ay + (by - ay) * u - sag * bell + Math.sin(t * 47 + i * 1.7) * hum * bell;
                const tz = az + (bz - az) * u;
                p[ix] += (tx - p[ix]) * k;
                p[ix + 1] += (ty - p[ix + 1]) * k;
                p[ix + 2] += (tz - p[ix + 2]) * k;
                // kecepatan verlet ikut diredam supaya tidak memantul kembali ke lendutan
                q[ix] += (p[ix] - q[ix]) * k;
                q[ix + 1] += (p[ix + 1] - q[ix + 1]) * k;
                q[ix + 2] += (p[ix + 2] - q[ix + 2]) * k;
            }
        };
        // pelampung terseret di garis lurus joran -> ikan, tetap di permukaan bila ada air
        const mouth = this.fishMouth(fish, _fv2);
        const bi = FISH_BOB * 3;
        const along = Math.min(0.97, Math.max(0.5, this.mainLen / Math.max(0.01, this.mainLen + FISH_LEADER_LEN)));
        const bx = tip.x + (mouth.x - tip.x) * along, bz = tip.z + (mouth.z - tip.z) * along;
        let by = tip.y + (mouth.y - tip.y) * along;
        const info = this.waterInfo(bx, bz);
        if (info.depth > 0) by = Math.max(by, info.level - FISH_BOBBER_EYE - 0.02);
        p[bi] += (bx - p[bi]) * k * 0.6;
        p[bi + 1] += (by - p[bi + 1]) * k * 0.6;
        p[bi + 2] += (bz - p[bi + 2]) * k * 0.6;
        const slack = (1 - tn) * 0.012;                    // maksimal ~1,2% panjang saat kendor
        straighten(0, FISH_BOB, slack);
        straighten(FISH_BOB, FISH_HOOK, slack * 0.5);
    },

    isUnderwater(x, y, z) {
        const info = this.waterInfo(x, z);
        return info.depth > 0 && y < info.level;
    },

    // ---------- Gambar senar, pelampung, kail ----------
    renderRig() {
        if (!this.built) return;
        const vis = this.equipT > 0.01;
        const lr = this.lineRod.geometry.attributes.position;
        const spool = this.rod.reel.spoolFront.getWorldPosition(_fv1);
        lr.setXYZ(0, spool.x, spool.y, spool.z);
        this.rod.guides.forEach((g, i) => {
            const v = g.getWorldPosition(_fv2);
            lr.setXYZ(i + 1, v.x, v.y, v.z);
        });
        const tip = this.rod.tip.getWorldPosition(_fv2);
        lr.setXYZ(this.rod.guides.length + 1, tip.x, tip.y, tip.z);
        lr.needsUpdate = true;
        const lf = this.lineFree.geometry.attributes.position;
        const p = this.pts;
        const n = FISH_HOOK + 1;
        // setelah putus hanya sisa senar pendek yang menjuntai
        const drawN = this.snapped ? Math.min(n, 8) : n;
        for (let i = 0; i < n; i++) {
            const j = Math.min(i, drawN - 1);
            lf.setXYZ(i, p[j * 3], p[j * 3 + 1], p[j * 3 + 2]);
        }
        lf.setXYZ(n, p[(drawN - 1) * 3], p[(drawN - 1) * 3 + 1], p[(drawN - 1) * 3 + 2]);
        lf.needsUpdate = true;
        this.lineRod.visible = vis;
        this.lineFree.visible = vis && this.equipT > 0.6;

        const rigVis = vis && !this.snapped && this.equipT > 0.6;
        this.bobber.visible = this.hook.group.visible = this.sinker.visible = rigVis;
        if (!rigVis) return;
        // pelampung: tegak di air, searah senar di udara
        const eye = this.pointVec(FISH_BOB, _fv1);
        const axis = _fv3;
        const s = this.state;
        if (this.onWater && (s === 'settle' || s === 'wait' || s === 'strike' || s === 'reelin')) {
            const t = performance.now() * 0.001;
            axis.set(Math.sin(t * 1.3) * 0.04 + this.bob.dipV * 0.02, 1, Math.cos(t * 1.1) * 0.04).normalize();
        } else {
            axis.copy(this.pointVec(FISH_BOB - 1, _fv2)).sub(eye);
            if (axis.lengthSq() < 1e-8) axis.set(0, 1, 0);
            axis.normalize();
        }
        this.bobber.quaternion.setFromUnitVectors(_fUp, axis);
        this.bobber.position.copy(eye).addScaledVector(axis, FISH_BOBBER_EYE);
        // kail menggantung searah senar
        const hook = this.pointVec(FISH_HOOK, _fv1);
        const up = this.pointVec(FISH_HOOK - 1, _fv2).sub(hook);
        if (up.lengthSq() < 1e-8) up.set(0, 1, 0);
        up.normalize();
        this.hook.group.position.copy(hook);
        this.hook.group.quaternion.setFromUnitVectors(_fUp, up);
        this.hook.group.visible = !(this.fish && (s === 'land' || s === 'trophy' || s === 'fight'));
        this.sinker.position.copy(this.pointVec(FISH_SINKER, _fv2));
    },

    // ---------- Multiplayer ----------
    // Ringkasan visual memancing untuk pemain lain (dikirim ~15x/detik bersama posisi): quaternion lokal
    // tulang badan/lengan hasil IK, tekukan jari, letak joran di genggaman, titik senar relatif kaki,
    // dan ikan yang sedang ditarik. Pemain lain tidak menjalankan mesin keadaan: cukup menyalin hasilnya.
    netSnapshot() {
        const w = window.wolfCharacter;
        const rig = PandoraFishingRig;
        if (!this.built || this.state === 'none' || !w || !w.root || rig.character !== w || !rig.bones || !this.handOffset || !this.pts) return null;
        const r3 = v => Math.round(v * 1000) / 1000;
        const r2 = v => Math.round(v * 100) / 100;
        const B = rig.bones;
        const q = [];
        FISH_NET_BONES.forEach((k) => {
            const bn = B[k];
            if (bn) q.push(r3(bn.quaternion.x), r3(bn.quaternion.y), r3(bn.quaternion.z), r3(bn.quaternion.w));
            else q.push(0, 0, 0, 1);
        });
        const root = w.root.position;
        const p = this.pts;
        const n = FISH_HOOK + 1;
        const l = new Array(n * 3);
        for (let i = 0; i < n; i++) {
            l[i * 3] = r3(p[i * 3] - root.x);
            l[i * 3 + 1] = r3(p[i * 3 + 1] - root.y);
            l[i * 3 + 2] = r3(p[i * 3 + 2] - root.z);
        }
        const ho = this.handOffset;
        const s = this.state;
        const anchored = (this.onWater || ['settle', 'wait', 'strike', 'reelin', 'fight', 'flight'].includes(s)) ? 1 : 0;
        const bobUp = this.onWater && (s === 'settle' || s === 'wait' || s === 'strike' || s === 'reelin');
        const hookHidden = !!(this.fish && (s === 'land' || s === 'trophy' || s === 'fight'));
        const out = {
            r: this.rodId,
            sk: this.skinFor(this.rodId) || undefined,
            k: this.tackleId,
            q,
            c: [r2((this.netCurl && this.netCurl[0]) || 0), r2((this.netCurl && this.netCurl[1]) || 0)],
            o: [r3(ho.q.x), r3(ho.q.y), r3(ho.q.z), r3(ho.q.w), r3(ho.p.x), r3(ho.p.y), r3(ho.p.z)],
            e: r2(this.equipT),
            b: [r2(this.bend.x), r2(this.bend.z), r2(this.crank % (Math.PI * 2))],
            cs: r2(this.crankSpeed),
            l,
            fl: (this.snapped ? 1 : 0) | (bobUp ? 2 : 0) | (hookHidden ? 4 : 0) | (anchored ? 8 : 0),
            // tahap untuk daftar pemain: 1 = strike, 2 = menarik ikan, 3 = menarik & senar hampir putus
            st: s === 'strike' ? 1 : s === 'fight' ? (this.fightCue === 'danger' ? 3 : 2) : 0
        };
        if (s === 'fight' && this.fish) out.fs = r2(this.fish.stamina || 0); // sisa tenaga ikan
        const fm = this.fishMesh;
        if (fm && fm.visible && this.fishMeshInfo) {
            const ph = fm.userData.ph;
            const thrashing = this.state === 'fight';
            // ikan yang sedang dilawan: kirim pose dasar (tanpa goyangan) + tingkat rontaan & hitungan sentakan;
            // goyangan, cipratan & busa dihitung ulang di layar pemain lain
            const P = thrashing && fm.userData.baseP ? fm.userData.baseP : fm.position;
            const Q = thrashing && fm.userData.baseQ ? fm.userData.baseQ : fm.quaternion;
            const bend = thrashing && fm.userData.baseBend != null ? fm.userData.baseBend : (ph ? ph.array[3] : 0);
            out.f = [this.fishMeshInfo[0], this.fishMeshInfo[1],
                r3(P.x), r3(P.y), r3(P.z),
                r3(Q.x), r3(Q.y), r3(Q.z), r3(Q.w),
                r3(fm.scale.x),
                ph ? r2(ph.array[1]) : 0, ph ? r2(ph.array[2]) : 0, r2(bend),
                thrashing ? r2(this.thrash) : 0, this.lungeCount || 0, this.lungeBreach ? 1 : 0,
                this.fish ? r2(this.fish.h) : 0];
        }
        return out;
    },

    // ---------- HUD ----------
    buildHud() {
        if (this.hud) return this.hud;
        const root = document.createElement('div');
        root.id = 'fishing-hud';
        root.innerHTML = `
            <div class="fh-hint"><span class="fh-key"><i class="fh-o"></i><kbd class="pk">Q</kbd></span><span class="fh-hint-text"></span></div>
            <div class="fh-power" aria-hidden="true">
                <svg class="fh-power-svg" viewBox="0 0 44 164" preserveAspectRatio="xMidYMid meet">
                    <defs>
                        <linearGradient id="fhp-wood-out" x1="0" y1="0" x2="1" y2="0">
                            <stop offset="0%" stop-color="#a57a49"/>
                            <stop offset="22%" stop-color="#5d3b1e"/>
                            <stop offset="50%" stop-color="#8b5e34"/>
                            <stop offset="80%" stop-color="#4e3017"/>
                            <stop offset="100%" stop-color="#b58955"/>
                        </linearGradient>
                        <linearGradient id="fhp-wood-in" x1="0" y1="0" x2="1" y2="0">
                            <stop offset="0%" stop-color="#3c2310"/>
                            <stop offset="50%" stop-color="#6b4423"/>
                            <stop offset="100%" stop-color="#2e1a0b"/>
                        </linearGradient>
                        <linearGradient id="fhp-fill-grad" x1="0" y1="1" x2="0" y2="0">
                            <stop offset="0%" stop-color="#1ca235"/>
                            <stop offset="22%" stop-color="#68c93b"/>
                            <stop offset="48%" stop-color="#f2d538"/>
                            <stop offset="72%" stop-color="#f57c24"/>
                            <stop offset="100%" stop-color="#ef2d24"/>
                        </linearGradient>
                        <clipPath id="fhp-clip">
                            <polygon points="9,12 35,12 26,152 18,152"/>
                        </clipPath>
                    </defs>
                    <polygon points="6,3 38,3 42,8 30,157 26,161 18,161 14,157 2,8" fill="url(#fhp-wood-out)" stroke="#2c190a" stroke-width="1.3" stroke-linejoin="round"/>
                    <polygon points="8,7 36,7 38,10 28,154 25,157 19,157 16,154 6,10" fill="url(#fhp-wood-in)" stroke="#c79b5e" stroke-width="0.9" stroke-linejoin="round"/>
                    <polygon points="9,12 35,12 26,152 18,152" fill="rgba(16,13,10,0.82)"/>
                    <g clip-path="url(#fhp-clip)">
                        <rect class="fh-power-fill" x="8" y="152" width="28" height="0" fill="url(#fhp-fill-grad)"/>
                        <g stroke="rgba(255,255,255,0.28)" stroke-width="0.85">
                            <line x1="8" y1="26" x2="36" y2="26"/>
                            <line x1="9" y1="40" x2="35" y2="40"/>
                            <line x1="10" y1="54" x2="34" y2="54"/>
                            <line x1="11" y1="68" x2="33" y2="68"/>
                            <line x1="12" y1="82" x2="32" y2="82"/>
                            <line x1="13" y1="96" x2="31" y2="96"/>
                            <line x1="14" y1="110" x2="30" y2="110"/>
                            <line x1="15" y1="124" x2="29" y2="124"/>
                            <line x1="16" y1="138" x2="28" y2="138"/>
                        </g>
                    </g>
                    <polygon points="9,12 35,12 26,152 18,152" fill="none" stroke="rgba(255,220,160,0.3)" stroke-width="0.8"/>
                </svg>
            </div>
            <div class="fh-bite-edge"></div>
            <div class="fh-bite">
                <i class="sk-burst"></i>
                <i class="sk-slash l"></i><i class="sk-slash r"></i>
                <div class="sk-row">
                    <span class="sk-key">
                        <svg viewBox="0 0 48 48" aria-hidden="true"><circle class="sk-track" cx="24" cy="24" r="21" pathLength="100"/><circle class="sk-time" cx="24" cy="24" r="21" pathLength="100" stroke-dasharray="100 100"/></svg>
                        <i class="fh-o"></i><em>Q</em>
                    </span>
                    <b class="sk-title">Sentak!</b>
                </div>
                <div class="sk-sub">Ikan menyambar</div>
            </div>
            <div class="ff-vig"></div>
            <div class="ff-boss">
                <div class="ff-top"><span class="ff-rar"></span><span class="ff-name"></span><span class="ff-dist"><b>0.0</b>m</span></div>
                <div class="ff-hp"><i class="ff-hp-lag"></i><i class="ff-hp-fill"></i><b class="ff-tired"></b></div>
                <div class="ff-state"></div>
            </div>
            <div class="ff-gauge">
                <svg viewBox="0 0 200 112" aria-hidden="true">
                    <path class="ff-track" d="M18 100A82 82 0 0 1 182 100" pathLength="100" />
                    <path class="ff-zone warn" d="M18 100A82 82 0 0 1 182 100" pathLength="100" stroke-dasharray="0 60 22 100" />
                    <path class="ff-zone red" d="M18 100A82 82 0 0 1 182 100" pathLength="100" stroke-dasharray="0 82 18 100" />
                    <path class="ff-fill" d="M18 100A82 82 0 0 1 182 100" pathLength="100" stroke-dasharray="0 100" />
                    <path class="ff-ticks" d="M10 100A90 90 0 0 1 190 100" pathLength="100" stroke-dasharray="0.6 9.4" stroke-dashoffset="0.3" />
                    <g class="ff-needle"><path d="M100 4L100 30" /><path class="ff-tip" d="M94 2h12l-6 7z" /></g>
                </svg>
                <div class="ff-cue"><span class="ff-ico"><i class="ff-ring"></i><i class="ff-o"></i><em>Q</em></span><span class="ff-txt"></span></div>
                <div class="ff-pct"><b>0</b>% tegangan</div>
            </div>
            <div class="ff-steer l"><div class="ffs-chev"><i></i><i></i><i></i></div><div class="ffs-lab"><kbd>A</kbd><span>Tarik kiri</span></div><i class="ffs-meter"><i></i></i></div>
            <div class="ff-steer r"><div class="ffs-chev"><i></i><i></i><i></i></div><div class="ffs-lab"><span>Tarik kanan</span><kbd>D</kbd></div><i class="ffs-meter"><i></i></i></div>
            <div class="fh-card">
                <div class="fh-card-top"><span class="fh-card-kicker">Tangkapan</span><span class="fh-card-rar"><i class="fh-pips"><i></i><i></i><i></i><i></i><i></i><i></i></i><b class="fh-rar"></b></span></div>
                <div class="fh-card-name"></div>
                <div class="fh-card-main">
                    <div class="fh-card-kg"><em>Berat</em><b class="fh-kg"></b></div>
                    <div class="fh-card-len">
                        <div class="fh-len-head"><em>Panjang</em><b class="fh-len"></b></div>
                        <div class="fh-ruler"><i class="fh-ruler-fill"></i><i class="fh-ruler-mark"></i></div>
                        <div class="fh-ruler-lab"><span class="fh-rmin"></span><span class="fh-rmax"></span></div>
                    </div>
                </div>
                <div class="fh-card-foot"><i class="fh-foot-ico"></i><span></span></div>
            </div>
            <div class="fh-toast"><i class="ft-line"></i><div class="ft-row"><span class="ft-ico"><svg viewBox="0 0 24 24"><path class="ft-g-bad" d="M7 7l10 10M17 7L7 17"/><path class="ft-g-warn" d="M12 5v9M12 18.2v.6"/><path class="ft-g-good" d="M6 12.5l4 4 8-9"/></svg></span><b></b></div><span class="ft-sub"></span><i class="ft-line"></i></div>
            <div class="fh-creel" title="Tas ikan (I)">
                <div class="fhc-medal">
                    <svg class="fhc-ring" viewBox="0 0 44 44" aria-hidden="true"><circle class="fhc-track" cx="22" cy="22" r="19" pathLength="100"/><circle class="fhc-fill" cx="22" cy="22" r="19" pathLength="100" stroke-dasharray="0 100"/></svg>
                    <svg class="fhc-icon" viewBox="0 0 24 24" aria-hidden="true">
                        <path class="fhc-fish" d="M7.6 9.2c.4-3.1 3-5.2 6.2-4.9l2.9-2.4.1 3.4 2.3 2.7-3.5-.2C14.4 9.4 11.2 9.9 7.6 9.2z"/>
                        <path class="fhc-basket" d="M4.3 11.2h15.4l-1.5 8.3a2.2 2.2 0 0 1-2.2 1.8H8a2.2 2.2 0 0 1-2.2-1.8z"/>
                        <path class="fhc-weave" d="M5.4 14.4h13.2M6 17.6h12M9.4 11.4l.5 9.7M14.6 11.4l-.5 9.7"/>
                        <rect class="fhc-rim" x="3" y="9.2" width="18" height="2.6" rx="1.1"/>
                    </svg>
                </div>
                <div class="fhc-text"><small>Tas ikan</small><b><span>0</span><em>/30</em></b></div>
                <kbd>I</kbd>
            </div>`;
        document.body.appendChild(root);
        // lapisan vignette kamera tangkapan (di luar #fishing-hud supaya tidak ikut disembunyikan)
        const bokeh = document.createElement('div');
        bokeh.id = 'fishing-catch-vignette';
        document.body.appendChild(bokeh);
        const q = (s) => root.querySelector(s);
        this.hud = {
            root,
            hint: q('.fh-hint'), hintText: q('.fh-hint-text'),
            power: q('.fh-power'), powerFill: q('.fh-power-fill'), powerX: null, powerY: null,
            bite: q('.fh-bite'), biteEdge: q('.fh-bite-edge'), biteTime: q('.sk-time'),
            vig: q('.ff-vig'), boss: q('.ff-boss'), bRar: q('.ff-rar'), bName: q('.ff-name'), bDist: q('.ff-dist b'), hpFill: q('.ff-hp-fill'), hpLag: q('.ff-hp-lag'), bState: q('.ff-state'),
            gauge: q('.ff-gauge'), gFill: q('.ff-fill'), needle: q('.ff-needle'), cue: q('.ff-cue'), cueTxt: q('.ff-txt'), pct: q('.ff-pct b'),
            steerL: q('.ff-steer.l'), steerR: q('.ff-steer.r'),
            card: q('.fh-card'), cardName: q('.fh-card-name'), cardLen: q('.fh-len'), cardKg: q('.fh-kg'), cardRar: q('.fh-rar'), cardFoot: q('.fh-card-foot'), cardFootTxt: q('.fh-card-foot span'),
            cardPips: q('.fh-pips'), cardRulerFill: q('.fh-ruler-fill'), cardRulerMark: q('.fh-ruler-mark'), cardRMin: q('.fh-rmin'), cardRMax: q('.fh-rmax'),
            toast: q('.fh-toast'), toastTitle: q('.fh-toast b'), toastText: q('.fh-toast .ft-sub'),
            creel: q('.fh-creel'), creelCount: q('.fhc-text span'), creelCap: q('.fhc-text em'), creelRing: q('.fhc-fill'),
            bokeh
        };
        // lencana tas: ketuk / klik untuk membuka inventory
        this.hud.creel.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (window.PandoraFishBag) PandoraFishBag.open();
        });
        this.buildSteerButtons();
        // label kecil di bawah tombol O mobile
        const btn = document.getElementById('btn-mobile-shield');
        if (btn && !btn.querySelector('.fish-o-label')) {
            const lab = document.createElement('span');
            lab.className = 'fish-o-label';
            btn.appendChild(lab);
            this.hud.oLabel = lab;
        }
        this.loadCreel();
        return this.hud;
    },

    // Selama memancing analog disembunyikan, diganti dua tombol panah untuk menggeser joran
    buildSteerButtons() {
        const host = document.getElementById('mobile-play-controls');
        if (!host || host.querySelector('.fish-steer')) return;
        const wrap = document.createElement('div');
        wrap.className = 'fish-steer';
        const arrow = (dir) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${dir < 0 ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7'}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
        wrap.innerHTML = `<button type="button" class="fish-steer-btn" data-dir="-1" aria-label="Geser joran ke kiri">${arrow(-1)}</button>` +
            `<button type="button" class="fish-steer-btn" data-dir="1" aria-label="Geser joran ke kanan">${arrow(1)}</button>`;
        host.appendChild(wrap);
        wrap.querySelectorAll('.fish-steer-btn').forEach((btn) => {
            const dir = Number(btn.dataset.dir);
            const down = (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.steerTouch = dir;
                btn.classList.add('active');
            };
            const up = (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (this.steerTouch === dir) this.steerTouch = 0;
                btn.classList.remove('active');
            };
            btn.addEventListener('touchstart', down, { passive: false });
            btn.addEventListener('touchend', up, { passive: false });
            btn.addEventListener('touchcancel', up, { passive: false });
            btn.addEventListener('mousedown', down);
            btn.addEventListener('mouseup', up);
            btn.addEventListener('mouseleave', up);
        });
    },

    // jenis ikan sudah tercatat di koleksi (pernah ditangkap)
    knowsSpecies(sp) {
        const c = this.creel || {};
        return !!((c.seen && c.seen[sp]) || (c.best && c.best[sp]));
    },

    bagFull() {
        const cap = typeof FISH_BAG_CAPACITY !== 'undefined' ? FISH_BAG_CAPACITY : 30;
        return ((this.creel && this.creel.items) || []).length >= cap;
    },

    hintFor() {
        const s = this.state;
        if ((s === 'held' || s === 'equip') && this.bagFull()) return ['Tas penuh · buang beberapa ikan dulu', 'Tas'];
        if (s === 'held' || s === 'equip') return ['Lempar kail · tahan untuk tenaga', 'Lempar'];
        if (s === 'windup') return ['◀ ▶ geser arah · lepas untuk melempar', 'Lepas'];
        if (s === 'wait') {
            if (this.biteWindow > 0) return ['', 'Sentak'];
            if (!this.onWater) return ['Kail di darat · tahan untuk menggulung', 'Gulung'];
            if (this.baitStolen) return ['Umpan habis · tahan untuk menggulung', 'Gulung'];
            if (this.nibbleFish) return ['Ada yang mematuk… tunggu tenggelam', 'Sentak'];
            return ['◀ ▶ geser joran · ketuk untuk menggulung sedikit', 'Gulung'];
        }
        if (s === 'reelin') return ['Ketuk menggulung sedikit · tahan menggulung terus', 'Gulung'];
        if (s === 'fight') return ['', 'Ketuk'];
        if (s === 'trophy') return ['Simpan ke keranjang', 'Simpan'];
        return ['', ''];
    },

    updateHint(force) {
        const hud = this.buildHud();
        const [text, label] = this.equipped ? this.hintFor() : ['', ''];
        const key = text + '|' + label;
        if (!force && key === this.hintKey) return;
        this.hintKey = key;
        hud.hintText.textContent = text;
        hud.hint.classList.toggle('visible', !!text);
        if (hud.oLabel && !document.body.classList.contains('fish-pickup-ready')) hud.oLabel.textContent = label;
        if (window.PandoraRockSeat && PandoraRockSeat.updatePromptStack) PandoraRockSeat.updatePromptStack();
    },

    // Sembunyikan HUD sambaran & pertarungan sekarang juga. update() berhenti lebih awal saat tangan kosong,
    // jadi tanpa ini notif "sentak" / bar ikan tertinggal di layar setelah pindah map atau mati di tengah strike.
    clearFightHud() {
        const hud = this.hud;
        if (!hud) return;
        hud.biteOn = false;
        hud.bite.classList.remove('visible', 'late');
        hud.biteEdge.classList.remove('visible');
        hud.power.classList.remove('visible');
        hud.powerX = hud.powerY = null;
        for (const el of [hud.boss, hud.gauge]) el.classList.remove('visible');
        hud.vig.className = 'ff-vig';
        hud.steerL.classList.remove('visible', 'good'); hud.steerR.classList.remove('visible', 'good');
        hud.steerSide = 0;
        hud.fightFish = null;
        document.body.classList.remove('fishing-fighting');
    },

    updateHud(realDt) {
        const hud = this.buildHud();
        this.updateHint(false);
        const charging = this.state === 'windup';
        hud.power.classList.toggle('visible', charging);
        if (charging) {
            const p = THREE.MathUtils.clamp(this.charge, 0.04, 1);
            const h = 140 * p;
            hud.powerFill.setAttribute('y', (152 - h).toFixed(1));
            hud.powerFill.setAttribute('height', h.toFixed(1));
            this.positionPowerMeter(hud, realDt);
        } else {
            hud.powerX = null;
            hud.powerY = null;
        }
        // SENTAK: banner menegangkan + lingkar waktu yang menyusut selama jendela sambaran masih terbuka
        const biting = this.state === 'wait' && this.biteWindow > 0;
        if (biting !== !!hud.biteOn) {
            hud.biteOn = biting;
            hud.bite.classList.remove('visible');
            if (biting) { void hud.bite.offsetWidth; hud.bite.classList.add('visible'); }
        } else if (!biting && hud.bite.classList.contains('visible')) hud.bite.classList.remove('visible');
        hud.biteEdge.classList.toggle('visible', biting);
        if (biting) {
            const bw = THREE.MathUtils.clamp(this.biteWindow / Math.max(0.05, FISHING_ROD_TYPES[this.rodId].biteWindow), 0, 1);
            hud.biteTime.setAttribute('stroke-dasharray', (bw * 100).toFixed(1) + ' 100');
            hud.bite.classList.toggle('late', bw < 0.35);
        }
        const fighting = this.state === 'fight' && this.fish;
        document.body.classList.toggle('fishing-fighting', !!fighting);
        for (const el of [hud.boss, hud.gauge, hud.vig]) el.classList.toggle('visible', !!fighting);
        if (!fighting) {
            // kelas nada (danger/slack) ikut dilepas: animasi kedipnya mengubah opacity dan akan menimpa
            // opacity 0 milik elemen yang disembunyikan (pulse merah tertinggal setelah senar putus)
            if (hud.vig.className !== 'ff-vig') hud.vig.className = 'ff-vig';
            hud.steerL.classList.remove('visible', 'good'); hud.steerR.classList.remove('visible', 'good');
            hud.steerSide = 0;
            hud.fightFish = null;
        } else {
            const rod = FISHING_ROD_TYPES[this.rodId];
            const fish = this.fish;
            const info = FISH_SPECIES_INFO[fish.species] || { name: 'Ikan', rarity: 'Umum' };
            if (hud.fightFish !== fish) { // ikan baru: isi nama & reset bar
                hud.fightFish = fish;
                // jenis yang sudah pernah ditangkap langsung dikenali; jenis baru dirahasiakan sampai ikan
                // berhasil diangkat (terungkap di kartu tangkapan)
                if (this.knowsSpecies(fish.species)) {
                    hud.bName.textContent = info.name;
                    hud.bRar.textContent = fishRarityLabel(info.rarity);
                    hud.boss.className = 'ff-boss visible r-' + String(info.rarity).toLowerCase();
                } else {
                    hud.bName.textContent = 'Ikan tak dikenal';
                    hud.bRar.textContent = '???';
                    hud.boss.className = 'ff-boss visible r-unknown';
                }
                hud.hpLagV = fish.stamina;
                hud.tapSeen = this.tapCount || 0;
                hud.lungeSeen = this.lungeCount || 0;
                hud.tView = 0;
            }
            // jarum tegangan diperhalus sedikit supaya tidak bergetar kasar
            const t = THREE.MathUtils.clamp(this.tension / (0.95 * rod.strength + 0.12), 0, 1.05);
            hud.tView += (t - hud.tView) * Math.min(1, realDt * 14);
            const tv = Math.min(1, hud.tView);
            hud.gFill.setAttribute('stroke-dasharray', (tv * 100).toFixed(1) + ' 100');
            hud.needle.style.transform = `rotate(${(-90 + tv * 180).toFixed(1)}deg)`;
            hud.pct.textContent = Math.round(t * 100);
            const zone = t > 0.82 ? 'red' : t > 0.6 ? 'warn' : 'ok';
            const cue = this.fightCue || 'run';
            hud.gauge.className = 'ff-gauge visible z-' + zone + ' cue-' + cue;
            hud.vig.className = 'ff-vig visible ' + (cue === 'danger' ? 'danger' : cue === 'slack' ? 'slack' : '');
            if (hud.cueKey !== cue) {
                hud.cueKey = cue;
                hud.cueTxt.textContent = { run: 'Stop', danger: 'Lepas!', slack: 'Ketuk cepat', tap: 'Ketuk' }[cue];
            }
            // ketukan: denyut pada tombol, merah bila salah waktu
            if ((this.tapCount || 0) !== hud.tapSeen) {
                hud.tapSeen = this.tapCount;
                hud.cue.classList.remove('hit', 'bad');
                void hud.cue.offsetWidth;
                hud.cue.classList.add(this.tapBad ? 'bad' : 'hit');
            }
            // tenaga ikan seperti bar nyawa bos: isi turun langsung, jejak putih menyusul pelan
            const stam = Math.max(0, fish.stamina);
            hud.hpLagV = Math.max(stam, (hud.hpLagV || stam) - realDt * 0.12);
            hud.hpFill.style.transform = `scaleX(${stam.toFixed(3)})`;
            hud.hpLag.style.transform = `scaleX(${hud.hpLagV.toFixed(3)})`;
            const tired = stam < FISH_LAND_STAMINA;
            hud.boss.classList.toggle('tired', tired);
            hud.bDist.textContent = Math.max(0, this.lineOut).toFixed(1);
            const st = tired ? 'Kelelahan · gulung ke tepi' : fish.phase === 'run' ? 'Ikan melawan' : 'Ikan diam';
            if (hud.bStateTxt !== st) { hud.bStateTxt = st; hud.bState.textContent = st; }
            if ((this.lungeCount || 0) !== hud.lungeSeen) {
                hud.lungeSeen = this.lungeCount;
                hud.boss.classList.remove('lunge');
                void hud.boss.offsetWidth;
                hud.boss.classList.add('lunge');
            }
            // panah melawan arah lari ikan: hanya satu sisi tampil, bergantian per tarikan; meteran di bawahnya
            // terisi selama pemain menahan arah yang benar dan panah menyala hijau
            const sd = this.fightSteer || 0, good = (this.fightCounterT || 0) > 0;
            if (sd !== (hud.steerSide || 0)) {
                hud.steerSide = sd;
                hud.steerFill = 0;
                for (const [el, side] of [[hud.steerL, -1], [hud.steerR, 1]]) {
                    el.classList.remove('visible', 'good');
                    if (side === sd) { void el.offsetWidth; el.classList.add('visible'); }
                }
            }
            if (sd) {
                const el = sd < 0 ? hud.steerL : hud.steerR;
                hud.steerFill = THREE.MathUtils.clamp((hud.steerFill || 0) + realDt * (good ? 1.1 : -0.6), 0, 1);
                el.classList.toggle('good', good);
                el.style.setProperty('--sf', hud.steerFill.toFixed(3));
            }
        }
        this.updateCreelBadge();
        this.tickToast(realDt);
    },

    // Posisikan meter tenaga vertikal di sebelah kanan bahu karakter (ukuran statis dari CSS, tidak berubah saat kamera bergerak)
    positionPowerMeter(hud, dt) {
        if (!hud || !hud.power || typeof wolfCharacter === 'undefined' || !wolfCharacter || !wolfCharacter.root || typeof camera === 'undefined') return;
        const root = wolfCharacter.root;
        let sh = 0;
        if (typeof StaminaGauge !== 'undefined' && typeof StaminaGauge.shoulderHeight === 'function') {
            sh = StaminaGauge.shoulderHeight(root);
        }
        if (!(sh > 0.2)) {
            const R = window.PandoraHitboxSystem;
            const neck = R && R.resolveBone ? (R.resolveBone(wolfCharacter, 'Neck') || R.resolveBone(wolfCharacter, 'Head')) : null;
            if (neck) {
                neck.updateWorldMatrix(true, false);
                sh = (neck.getWorldPosition(_fv1).y - root.position.y) * 0.95;
            }
        }
        if (!(sh > 0.2)) sh = 1.45;

        // Jangkar setinggi bahu/dada atas agar berada rapi di samping atas bahu kanan & jauh di atas alert bawah
        _fv1.set(root.position.x, root.position.y + sh * 1.12, root.position.z);
        camera.updateMatrixWorld();
        _fv2.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(sh * 0.56).add(_fv1).project(camera);
        _fv1.project(camera);
        if (_fv1.z > 1) return;

        const vw = window.innerWidth, vh = window.innerHeight;
        const w = hud.power.offsetWidth || 26;
        const h = hud.power.offsetHeight || 96;
        const worldGap = (_fv2.x - _fv1.x) * 0.5 * vw;
        const gap = Math.max(44, Math.min(110, Math.max(0.085 * vh, worldGap)));
        const tx = (_fv1.x * 0.5 + 0.5) * vw + gap;
        const ty = (0.5 - _fv1.y * 0.5) * vh - h * 0.5;
        const alpha = hud.powerX === null ? 1 : 1 - Math.exp(-18 * (dt || 0.016));
        hud.powerX = hud.powerX === null ? tx : hud.powerX + (tx - hud.powerX) * alpha;
        hud.powerY = hud.powerY === null ? ty : hud.powerY + (ty - hud.powerY) * alpha;
        const cx = Math.max(12, Math.min(vw - w - 12, hud.powerX));
        // Pastikan tidak pernah menabrak / menutupi bar alert .fh-hint di bawah layar
        const maxBottomY = Math.max(12, vh - h - 84);
        const cy = Math.max(12, Math.min(maxBottomY, hud.powerY));
        hud.power.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
    },

    tickToast(realDt) {
        if (!(this.toastT > 0) || !this.hud || !this.hud.toast) return;
        this.toastT -= realDt;
        if (this.toastT <= 0) this.hud.toast.classList.remove('visible');
    },

    // Banner pesan bergaya game. tone: 'bad' (gagal), 'warn' (peringatan), 'good' (berhasil).
    // Token [O] di teks menjadi chip tombol: Q di keyboard, lingkaran di layar sentuh.
    toast(title, text, tone = 'warn') {
        const hud = this.buildHud();
        hud.toastTitle.textContent = title;
        const sub = hud.toastText;
        sub.textContent = '';
        const touch = document.body.classList.contains('touch-ui');   // tombol aksi mobile sedang tampil
        // [O] = tombol aksi (Q / lingkaran), [I] = tas ikan (I / ikon tas di layar sentuh)
        String(text || '').split(/(\[O\]|\[I\])/).forEach((part) => {
            if (part === '[O]' || part === '[I]') {
                const k = document.createElement('kbd');
                if (part === '[O]') { k.className = touch ? 'ft-o' : 'pk'; k.textContent = touch ? '' : 'Q'; }
                else { k.className = touch ? '' : 'pk'; k.textContent = touch ? 'Tas di roda' : 'I'; }
                sub.appendChild(k);
            } else if (part) sub.appendChild(document.createTextNode(part));
        });
        // ulangi animasi masuk walau banner sebelumnya masih tampil
        hud.toast.className = 'fh-toast t-' + tone;
        void hud.toast.offsetWidth;
        hud.toast.classList.add('visible');
        this.toastT = 2.8;
    },

    // lencana tas di pojok kanan atas: jumlah isi tas, terlihat selama memegang joran atau tas berisi
    updateCreelBadge() {
        const hud = this.hud;
        if (!hud) return;      // HUD belum dibuat: lencana disegarkan saat HUD dibangun
        const nBag = (this.creel.items || []).length;
        hud.creel.classList.toggle('visible', this.equipped || nBag > 0);
        if (hud.creelN !== nBag) {
            const cap = typeof FISH_BAG_CAPACITY !== 'undefined' ? FISH_BAG_CAPACITY : 30;
            // ikan baru masuk: lencana berdenyut sekali
            if (hud.creelN != null && nBag > hud.creelN) {
                hud.creel.classList.remove('bump');
                void hud.creel.offsetWidth;
                hud.creel.classList.add('bump');
            }
            hud.creelN = nBag;
            hud.creelCount.textContent = String(nBag);
            hud.creelCap.textContent = '/' + cap;
            const pct = Math.min(100, nBag / cap * 100);
            hud.creelRing.setAttribute('stroke-dasharray', pct.toFixed(1) + ' 100');
            hud.creel.classList.toggle('full', nBag >= cap);
            hud.creel.classList.toggle('near', nBag < cap && nBag >= cap * 0.8);
        }
    },

    showCatchCard(fish) {
        const hud = this.buildHud();
        const info = FISH_SPECIES_INFO[fish.species] || FISH_SPECIES_INFO.Mas;
        const cm = Math.round(fish.s * 100);
        const kg = info.a * Math.pow(cm, info.b) / 1000;
        hud.cardName.textContent = info.name;
        hud.cardLen.textContent = cm + ' cm';
        hud.cardKg.textContent = typeof fishBagKg === 'function' ? fishBagKg(kg) : (kg >= 1 ? kg.toFixed(2) + ' kg' : Math.round(kg * 1000) + ' g');
        hud.cardRar.textContent = fishRarityLabel(info.rarity);
        hud.card.className = hud.card.className.replace(/\s*rar-\S+/g, '') + ' rar-' + info.rarity.toLowerCase();
        const kick = hud.card.querySelector('.fh-card-kicker');
        if (kick) kick.textContent = info.rarity === 'Legendaris' || info.rarity === 'Epik' ? 'Tangkapan langka!' : 'Tangkapan';
        const prevBest = this.creel.best[fish.species] || 0;
        const firstTime = !(this.creel.seen && this.creel.seen[fish.species]) && !prevBest;
        this.creel.count++;
        const stored = window.PandoraFishBag ? PandoraFishBag.add(fish.species, cm, kg) : true;
        const nBag = (this.creel.items || []).length;
        let foot = stored ? `Masuk tas · ${nBag}/${typeof FISH_BAG_CAPACITY !== 'undefined' ? FISH_BAG_CAPACITY : '-'}` : 'Tas penuh · ikan dilepas lagi ke air';
        if (kg > prevBest) {
            this.creel.best[fish.species] = kg;
            if (prevBest > 0) foot = 'Rekor baru untuk ' + info.name.toLowerCase() + '!' + (stored ? '' : ' (tas penuh)');
        }
        if (firstTime) foot = 'Jenis baru tercatat di koleksi!' + (stored ? '' : ' (tas penuh)');
        hud.cardFootTxt.textContent = foot;
        hud.cardFoot.className = 'fh-card-foot ' + (firstTime ? 'f-new' : (kg >= (this.creel.best[fish.species] || 0) && prevBest > 0) ? 'f-rec' : stored ? 'f-bag' : 'f-full');
        // tingkat kelangkaan (pip) & penggaris ukuran: panjang ikan di antara ukuran terkecil-terbesar jenisnya
        const order = ['Umum', 'Sedang', 'Jarang', 'Langka', 'Epik', 'Legendaris'];
        const tier = Math.max(0, order.indexOf(info.rarity));
        Array.from(hud.cardPips.children).forEach((pip, i) => pip.classList.toggle('on', i <= tier));
        const sMin = Math.round((info.size ? info.size[0] : 0.1) * 100), sMax = Math.round((info.size ? info.size[1] : 1) * 100);
        const t = Math.max(0, Math.min(1, (cm - sMin) / Math.max(1, sMax - sMin)));
        hud.cardRulerFill.style.width = (4 + t * 96).toFixed(1) + '%';
        hud.cardRulerMark.style.left = (4 + t * 96).toFixed(1) + '%';
        hud.cardRMin.textContent = sMin + ' cm';
        hud.cardRMax.textContent = sMax + ' cm';
        hud.card.classList.toggle('big', t >= 0.85);
        hud.card.classList.add('visible');
        this.saveCreel();
        const myName = (window.PandoraNet && PandoraNet.playerName && String(PandoraNet.playerName).trim()) || 'Victor';
        this.pushCatchFeed({ name: myName, species: fish.species, kg, cm, rarity: info.rarity, isSelf: true });
        if (window.PandoraNet && PandoraNet.inGame && PandoraNet.room && PandoraNet.sendEvent) {
            // bobot dikirim persis dalam gram: dibulatkan ke 0,01 kg membuat ikan < 1 kg tampil
            // beda di notifikasi pemain lain (mis. 237 g menjadi 240 g, 996 g menjadi 1.00 kg)
            PandoraNet.sendEvent('fnote', {
                nm: myName, sp: fish.species, g: Math.round(kg * 1000), kg: +kg.toFixed(3), cm,
                st: window.currentStageId || null
            });
        }
        if (navigator.vibrate) navigator.vibrate([30, 40, 30]);
        this.sound('catch', 1);
    },

    // Notifikasi global tangkapan ikan (lokal + multiplayer) di kanan atas: pita kayu gelap dengan
    // aksen warna kelangkaan, nomor pelampung pemain (online), "Nama · menangkap" lalu nama ikan & berat
    pushCatchFeed(entry) {
        if (!entry || typeof document === 'undefined') return;
        let feed = document.getElementById('fish-catch-feed');
        if (!feed) {
            feed = document.createElement('div');
            feed.id = 'fish-catch-feed';
            document.body.appendChild(feed);
        }
        const info = FISH_SPECIES_INFO[entry.species] || FISH_SPECIES_INFO.Mas;
        const rar = (entry.rarity || info.rarity || 'Umum');
        const rarCls = 'rar-' + rar.toLowerCase();
        const kg = Number(entry.kg) || 0;
        const wStr = typeof fishBagKg === 'function' ? fishBagKg(kg) : (kg >= 1 ? kg.toFixed(2) + ' kg' : Math.round(kg * 1000) + ' g');
        const esc = (s) => String(s || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
        const Sq = window.PandoraSquad;
        const onl = !!(window.PandoraNet && PandoraNet.inGame && PandoraNet.room);
        const pid = entry.isSelf ? (window.PandoraNet && PandoraNet.myId) : entry.id;
        const no = onl && Sq && pid ? Sq.no(pid) : 0;
        const item = document.createElement('div');
        item.className = 'fcf-item ' + rarCls + (entry.isSelf ? ' is-self' : '');
        if (no) item.style.setProperty('--pc', Sq.color(no));
        const who = entry.isSelf ? 'Kamu' : esc(entry.name || 'Pemancing');
        item.innerHTML =
            (no ? `<u class="mp-bob">${no}</u>` : `<span class="fcf-ico" aria-hidden="true"><svg viewBox="0 0 24 14" fill="currentColor"><path d="M16.5 7c-2.2-3.3-6.2-5-10.2-3.8L2.2 1.4 3.4 7 2.2 12.6l4.1-1.8c4 1.2 8-.5 10.2-3.8zm5.3 0c-1.1-1.8-2.9-3.1-4.8-3.7 1.4 1.2 2.2 2.4 2.8 3.7-.6 1.3-1.4 2.5-2.8 3.7 1.9-.6 3.7-1.9 4.8-3.7z"/><circle cx="13.4" cy="6.1" r="1.05" fill="#0a0d13"/></svg></span>`) +
            `<span class="fcf-txt"><small><b class="fcf-player">${who}</b> menangkap</small><strong class="fcf-fish">${esc(info.name)}</strong></span>` +
            `<span class="fcf-wt">${wStr}</span>`;
        feed.appendChild(item);
        while (feed.children.length > 4) feed.firstChild.remove();
        requestAnimationFrame(() => item.classList.add('in'));
        const ttl = (rar === 'Legendaris' || rar === 'Epik') ? 6800 : 5000;
        setTimeout(() => {
            item.classList.remove('in');
            item.classList.add('out');
            setTimeout(() => { if (item.parentNode) item.remove(); }, 320);
        }, ttl);
    },

    onNetCatch(msg) {
        if (!msg || !msg.sp) return;
        const info = FISH_SPECIES_INFO[msg.sp] || FISH_SPECIES_INFO.Mas;
        this.pushCatchFeed({
            id: msg.id,
            name: msg.nm || 'Pemancing',
            species: msg.sp,
            kg: msg.g != null ? (+msg.g || 0) / 1000 : (+msg.kg || 0),
            cm: +msg.cm || 0,
            rarity: info.rarity,
            isSelf: false
        });
    },

    hideCatchCard() {
        if (this.hud) this.hud.card.classList.remove('visible');
    },

    // Tiap mulai game (Mulai di menu judul, Play di Studio, atau match online) progres disiapkan ulang.
    // Tamu: koleksi & tas dikosongkan. Pemain login: koin, joran, umpan, rekor, koleksi DAN isi tas
    // dibawa dari akun (tangkapan tidak hilang saat keluar lalu bermain lagi).
    resetProgress() {
        const A = window.PandoraAccount;
        const wallet = A && A.isUser() ? A.wallet() : null;
        this.creel = this.normCreel(wallet ? Object.assign({}, wallet, { items: wallet.items || [], count: 0, show: wallet.show || null }) : null);
        this.creelLoaded = true;
        if (A && A.resetSessionCount) A.resetSessionCount();
        // joran: yang terakhir dipakai (akun) atau kembali ke bambu
        const rod = wallet && wallet.rod && this.ownsRod(wallet.rod) ? wallet.rod : 'bambu';
        if (this.rodId !== rod) {
            this.rodId = rod;
            this.tackleId = this.baitFor(rod);
            if (this.built) { this.rebuildRod(); this.rebuildHook(); }
        } else if (this.built && this.rod && this.rod.skin !== this.skinFor(this.rodId)) this.rebuildRod();
        this.saveCreel();
        if (window.PandoraFishDrop) PandoraFishDrop.clear();
        if (window.PandoraFishCook) PandoraFishCook.clear();
        if (window.PandoraFishBag && PandoraFishBag.isOpen && PandoraFishBag.close) PandoraFishBag.close();
        if (this.hud) this.updateCreelBadge();
    },

    // Lobby (di luar permainan): isi dompet akun dipakai Toko & Gear; tamu memakai simpanan lokal
    syncFromAccount() {
        const A = window.PandoraAccount;
        if (!A || !A.isUser || !A.isUser()) { this.loadCreel(); return; }
        if (typeof isPlayMode !== 'undefined' && isPlayMode) return;
        const w = A.wallet();
        this.creel = this.normCreel(Object.assign({}, w, { count: 0 }));
        this.creelLoaded = true;
        const rod = w.rod && this.ownsRod(w.rod) ? w.rod : (this.ownsRod(this.rodId) ? this.rodId : 'bambu');
        if (rod !== this.rodId) {
            this.rodId = rod;
            this.tackleId = this.baitFor(rod);
            if (this.built) { this.rebuildRod(); this.rebuildHook(); }
        }
    },

    loadCreel() {
        if (this.creelLoaded) return;
        this.creelLoaded = true;
        try {
            const raw = localStorage.getItem('pandora.fishing.creel');
            if (raw) {
                const d = JSON.parse(raw);
                if (d && typeof d.count === 'number') this.creel = this.normCreel(d);
            }
        } catch (e) { /* penyimpanan tidak tersedia */ }
        // joran pilihan terakhir (dipilih di lobby / dipakai terakhir)
        if (!this.equipped && this.creel.rod && this.creel.rod !== this.rodId && this.ownsRod(this.creel.rod)) {
            this.rodId = this.creel.rod;
            this.tackleId = this.baitFor(this.rodId);
            if (this.built) { this.rebuildRod(); this.rebuildHook(); }
        }
        if (!this.ownsRod(this.rodId)) {
            this.rodId = 'bambu';
            this.tackleId = this.baitFor('bambu');
            if (this.built) { this.rebuildRod(); this.rebuildHook(); }
        }
    },

    // data tas lengkap: ikan, rekor, koleksi, koin, joran yang dimiliki, ikan yang dipamerkan
    normCreel(d) {
        d = d || {};
        const items = Array.isArray(d.items) ? d.items.filter(it => it && FISH_SPECIES_INFO[it.sp]) : [];
        const rods = (Array.isArray(d.rods) ? d.rods : []).filter(id => FISHING_ROD_TYPES[id]);
        if (!rods.includes('bambu')) rods.unshift('bambu');
        const show = d.show && items.some(it => it.id === d.show) ? d.show : null;
        const baits = (Array.isArray(d.baits) ? d.baits : []).filter(id => FISHING_TACKLE_TYPES[id]);
        if (!baits.includes('cacing')) baits.unshift('cacing');
        const rodBait = {};
        if (d.rodBait && typeof d.rodBait === 'object') {
            Object.keys(d.rodBait).forEach((r) => { if (FISHING_ROD_TYPES[r] && baits.includes(d.rodBait[r])) rodBait[r] = d.rodBait[r]; });
        }
        // skin joran: daftar yang dibeli + skin terpasang per joran
        const SK = window.PandoraRodSkins;
        const skins = SK ? Array.from(new Set((Array.isArray(d.skins) ? d.skins : []).filter(id => SK.byId(id)))) : [];
        const rodSkin = {};
        if (SK && d.rodSkin && typeof d.rodSkin === 'object') {
            Object.keys(d.rodSkin).forEach((r) => { const sk = SK.get(r, d.rodSkin[r]); if (sk && skins.includes(sk.id)) rodSkin[r] = sk.id; });
        }
        return {
            count: typeof d.count === 'number' ? d.count : 0, best: d.best || {}, items, seen: d.seen || {},
            coins: Math.max(0, Math.floor(+d.coins || 0)), rods, baits, rodBait, skins, rodSkin, show,
            rod: d.rod && FISHING_ROD_TYPES[d.rod] && rods.includes(d.rod) ? d.rod : null
        };
    },

    // ---------- Toko: koin, jual ikan, beli joran ----------
    ownsRod(id) {
        if (id === 'bambu') return true;
        const r = this.creel && this.creel.rods;
        return !!(r && r.includes(id));
    },

    // harga jual: dasar menurut kelangkaan, naik menurut berat dibanding ikan terbesar jenisnya
    fishPrice(it) {
        const info = FISH_SPECIES_INFO[it && it.sp];
        if (!info) return 0;
        const base = FISH_PRICE_BASE[info.rarity] || 5;
        const kgMax = info.a * Math.pow(info.size[1] * 100, info.b) / 1000;
        const rel = THREE.MathUtils.clamp(it.kg / Math.max(0.01, kgMax), 0, 1.3);
        return Math.max(1, Math.round(base * (0.55 + rel * 1.35) + it.kg * 2));
    },

    sellItem(it) {
        const items = this.creel.items || [];
        const idx = items.indexOf(it);
        if (idx < 0 || it.ck != null) return 0;     // ikan bakar tidak bisa dijual
        const price = this.fishPrice(it);
        items.splice(idx, 1);
        if (this.creel.show === it.id) this.creel.show = null;
        this.creel.coins = (this.creel.coins || 0) + price;
        this.saveCreel();
        this.sound('coin', 1);
        return price;
    },

    // ---------- Umpan: dibeli sekali di Toko, lalu dipasang ke joran mana pun ----------
    ownsBait(id) {
        if (id === 'cacing') return true;
        const b = this.creel && this.creel.baits;
        return !!(b && b.includes(id));
    },

    baitFor(rodId) {
        const m = (this.creel && this.creel.rodBait) || {};
        const id = m[rodId];
        return id && FISHING_TACKLE_TYPES[id] && this.ownsBait(id) ? id : 'cacing';
    },

    buyBait(id) {
        const t = FISHING_TACKLE_TYPES[id];
        if (!t || this.ownsBait(id)) return false;
        const price = t.price || 0;
        if ((this.creel.coins || 0) < price) return false;
        this.creel.coins -= price;
        this.creel.baits = (this.creel.baits || ['cacing']).concat(id);
        this.saveCreel();
        this.sound('coin', 1);
        return true;
    },

    setRodBait(rodId, baitId) {
        if (!FISHING_ROD_TYPES[rodId] || !FISHING_TACKLE_TYPES[baitId] || !this.ownsBait(baitId)) return false;
        this.creel.rodBait = this.creel.rodBait || {};
        this.creel.rodBait[rodId] = baitId;
        this.saveCreel();
        // joran ini sedang dipegang: kail diganti (senar di air digulung dulu)
        if (this.rodId === rodId && baitId !== this.tackleId) {
            if (this.equipped) this.setTackle(baitId);
            else this.tackleId = baitId;
        }
        return true;
    },

    // ---------- Skin joran: dibeli sekali, dipasang per joran (tanpa skin = tampilan asli) ----------
    ownsSkin(id) {
        const k = this.creel && this.creel.skins;
        return !!(k && k.includes(id));
    },

    skinFor(rodId) {
        const m = (this.creel && this.creel.rodSkin) || {};
        const id = m[rodId];
        const SK = window.PandoraRodSkins;
        return id && SK && SK.get(rodId, id) && this.ownsSkin(id) ? id : null;
    },

    // 'karbon' / 'karbon-petir': dikirim ke lobby & pemain lain
    gearKey() {
        const rod = FISHING_ROD_TYPES[this.rodId] && this.ownsRod(this.rodId) ? this.rodId : 'bambu';
        return this.skinFor(rod) || rod;
    },

    buySkin(id) {
        const SK = window.PandoraRodSkins;
        const sk = SK && SK.byId(id);
        if (!sk || this.ownsSkin(id)) return false;
        if ((this.creel.coins || 0) < (sk.price || 0)) return false;
        this.creel.coins -= sk.price || 0;
        this.creel.skins = (this.creel.skins || []).concat(id);
        this.saveCreel();
        this.sound('coin', 1);
        return true;
    },

    // skinId null = kembali ke tampilan asli joran
    setRodSkin(rodId, skinId) {
        const SK = window.PandoraRodSkins;
        if (!FISHING_ROD_TYPES[rodId]) return false;
        if (skinId && (!SK || !SK.get(rodId, skinId) || !this.ownsSkin(skinId))) return false;
        this.creel.rodSkin = this.creel.rodSkin || {};
        if (skinId) this.creel.rodSkin[rodId] = skinId; else delete this.creel.rodSkin[rodId];
        this.saveCreel();
        if (this.rodId === rodId && this.built) this.rebuildRod();
        this.gearChanged();
        return true;
    },

    // Pilih joran tanpa memegangnya (menu lobby): jadi joran yang dibawa saat masuk game
    selectRod(rodId) {
        if (!FISHING_ROD_TYPES[rodId] || !this.ownsRod(rodId)) return false;
        if (this.equipped) { this.equip(rodId); return true; }
        if (this.rodId !== rodId) {
            this.rodId = rodId;
            this.tackleId = this.baitFor(rodId);
            if (this.built) { this.rebuildRod(); this.rebuildHook(); }
        }
        this.creel.rod = rodId;
        this.saveCreel();
        if (window.PandoraAccount && PandoraAccount.isUser()) PandoraAccount.onCreelChanged(this.creel, rodId);
        this.gearChanged();
        return true;
    },

    gearChanged() {
        try { window.dispatchEvent(new CustomEvent('pandora:gear-changed', { detail: { rod: this.rodId, gear: this.gearKey() } })); } catch (e) { /* abaikan */ }
    },

    // garis senar mengikuti skin joran yang dipegang (senar neon)
    applyLineSkin() {
        const m = PandoraFishingGear.lineMaterialFor ? PandoraFishingGear.lineMaterialFor(this.skinFor(this.rodId)) : null;
        if (!m) return;
        if (this.lineRod) this.lineRod.material = m;
        if (this.lineFree) this.lineFree.material = m;
    },

    buyRod(id) {
        const t = FISHING_ROD_TYPES[id];
        if (!t || this.ownsRod(id)) return false;
        const price = t.price || 0;
        if ((this.creel.coins || 0) < price) return false;
        this.creel.coins -= price;
        this.creel.rods = (this.creel.rods || ['bambu']).concat(id);
        this.saveCreel();
        this.sound('coin', 1);
        return true;
    },

    // ---------- Pamer ikan: satu ikan digantung di pinggang kanan ----------
    shownItem() {
        const id = this.creel && this.creel.show;
        if (!id) return null;
        return (this.creel.items || []).find(it => it.id === id) || null;
    },

    setShown(id) {
        this.creel.show = id && (this.creel.items || []).some(it => it.id === id && it.ck == null) ? id : null;
        this.saveCreel();
        this.gearChanged();   // lobby & rekan room ikut memperbarui ikan di pinggang karakter
    },

    // dikirim ke pemain lain bersama paket state: [jenis, panjang cm]
    showSnapshot() {
        const it = this.shownItem();
        return it ? [it.sp, it.cm] : undefined;
    },

    saveCreel() {
        try { localStorage.setItem('pandora.fishing.creel', JSON.stringify(this.creel)); } catch (e) { /* abaikan */ }
        if (window.PandoraAccount) PandoraAccount.onCreelChanged(this.creel);
    },

    // Login berhasil di tengah sesi: dompet akun menggantikan milik tamu (ikan di tas tetap)
    applyWallet(w) {
        if (!w) return;
        const keep = this.creel || {};
        // tas sesi ini kosong: pakai isi tas yang tersimpan di akun
        const useSaved = !(keep.items && keep.items.length) && Array.isArray(w.items) && w.items.length;
        this.creel = this.normCreel(Object.assign({}, w, {
            items: useSaved ? w.items : (keep.items || []), count: keep.count || 0, show: useSaved ? (w.show || null) : (keep.show || null)
        }));
        this.creelLoaded = true;
        // joran terakhir dari akun dipakai bila sedang tidak memegang joran
        const want = w.rod && this.ownsRod(w.rod) && !this.equipped ? w.rod : (this.ownsRod(this.rodId) ? this.rodId : 'bambu');
        if (this.rodId !== want) {
            this.rodId = want;
            this.tackleId = this.baitFor(want);
            if (this.built) { this.rebuildRod(); this.rebuildHook(); }
        }
        if (this.built && this.rod && this.rod.skin !== this.skinFor(this.rodId)) this.rebuildRod();
        try { localStorage.setItem('pandora.fishing.creel', JSON.stringify(this.creel)); } catch (e) { /* abaikan */ }
        if (this.hud) this.updateCreelBadge();
        this.gearChanged();
    },

    // ---------- Suara prosedural kecil ----------
    // Suara rekaman dari bank SFX (assets/sfx) bila ada; sintesis lama hanya cadangan.
    // opt.id = id sampel khusus, opt.pos = posisi dunia (suara 3D)
    sound(kind, vol = 1, opt) {
        const S = window.PandoraSFX;
        if (S && S.isInMenu && S.isInMenu()) return;
        if (S) {
            const id = (opt && opt.id) || FISH_SFX_IDS[kind];
            if (id && S.play(id, { vol, pos: opt && opt.pos, ref: 5 })) return;
        }
        const fx = typeof foxSoundFX !== 'undefined' ? foxSoundFX : null;
        if (!fx || fx.muted) return;
        fx.init();
        const ctx = fx.ctx;
        if (!ctx) return;
        if (ctx.state === 'suspended') ctx.resume();
        const now = ctx.currentTime;
        const out = ctx.createGain();
        out.connect(ctx.destination);
        const noise = (dur) => {
            const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
            const buf = ctx.createBuffer(1, len, ctx.sampleRate);
            const d = buf.getChannelData(0);
            for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
            const src = ctx.createBufferSource();
            src.buffer = buf;
            return src;
        };
        if (kind === 'whoosh') {
            const src = noise(0.4);
            const f = ctx.createBiquadFilter();
            f.type = 'bandpass';
            f.Q.value = 1.2;
            f.frequency.setValueAtTime(500, now);
            f.frequency.exponentialRampToValueAtTime(2600, now + 0.18);
            f.frequency.exponentialRampToValueAtTime(900, now + 0.38);
            out.gain.setValueAtTime(0.0001, now);
            out.gain.exponentialRampToValueAtTime(0.22 * vol, now + 0.1);
            out.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
            src.connect(f); f.connect(out);
            src.start(now); src.stop(now + 0.42);
        } else if (kind === 'plop' || kind === 'bite') {
            const o = ctx.createOscillator();
            o.type = 'sine';
            const f0 = kind === 'bite' ? 260 : 420;
            o.frequency.setValueAtTime(f0, now);
            o.frequency.exponentialRampToValueAtTime(f0 * 0.38, now + 0.16);
            out.gain.setValueAtTime(0.0001, now);
            out.gain.exponentialRampToValueAtTime(0.28 * vol, now + 0.01);
            out.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
            o.connect(out);
            o.start(now); o.stop(now + 0.22);
            const src = noise(0.12);
            const f = ctx.createBiquadFilter();
            f.type = 'lowpass';
            f.frequency.value = 1400;
            const g2 = ctx.createGain();
            g2.gain.setValueAtTime(0.12 * vol, now);
            g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
            src.connect(f); f.connect(g2); g2.connect(ctx.destination);
            src.start(now); src.stop(now + 0.13);
        } else if (kind === 'tick') {
            const o = ctx.createOscillator();
            o.type = 'square';
            o.frequency.value = 2300;
            out.gain.setValueAtTime(0.025 * vol, now);
            out.gain.exponentialRampToValueAtTime(0.0001, now + 0.012);
            o.connect(out);
            o.start(now); o.stop(now + 0.015);
        } else if (kind === 'snap') {
            const src = noise(0.09);
            const f = ctx.createBiquadFilter();
            f.type = 'highpass';
            f.frequency.value = 2400;
            out.gain.setValueAtTime(0.35 * vol, now);
            out.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
            src.connect(f); f.connect(out);
            src.start(now); src.stop(now + 0.1);
        } else if (kind === 'thud') {
            const src = noise(0.1);
            const f = ctx.createBiquadFilter();
            f.type = 'lowpass';
            f.frequency.value = 300;
            out.gain.setValueAtTime(0.25 * vol, now);
            out.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
            src.connect(f); f.connect(out);
            src.start(now); src.stop(now + 0.11);
        } else if (kind === 'catch') {
            [523, 659, 784].forEach((hz, i) => {
                const o = ctx.createOscillator();
                const g = ctx.createGain();
                o.type = 'triangle';
                o.frequency.value = hz;
                const t0 = now + i * 0.09;
                g.gain.setValueAtTime(0.0001, t0);
                g.gain.exponentialRampToValueAtTime(0.12 * vol, t0 + 0.02);
                g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
                o.connect(g); g.connect(ctx.destination);
                o.start(t0); o.stop(t0 + 0.42);
            });
        } else if (kind === 'coin') {
            // dentingan koin: dua nada logam tinggi
            [1568, 2093].forEach((hz, i) => {
                const o = ctx.createOscillator();
                const g = ctx.createGain();
                o.type = 'square';
                o.frequency.value = hz;
                const t0 = now + i * 0.07;
                g.gain.setValueAtTime(0.0001, t0);
                g.gain.exponentialRampToValueAtTime(0.05 * vol, t0 + 0.005);
                g.gain.exponentialRampToValueAtTime(0.0001, t0 + (i ? 0.32 : 0.09));
                o.connect(g); g.connect(ctx.destination);
                o.start(t0); o.stop(t0 + 0.34);
            });
        }
    },

    // ---------- Play Mode mulai / berhenti ----------
    reset() {
        this.abortFish(true);
        if (this.state !== 'none') this.finishUnequip();
        this.clearFightHud();
        this.nibbleFish = null;
        this.fish = null;
        this.hideCatchCard();
        this.circleHeld = false;
        this.releaseQueued = false;
        this.snapped = false;
        if (this.hud) {
            this.hud.toast.classList.remove('visible');
            this.updateHint(true);
        }
        PandoraFishingRig.character = null;
        PandoraFishingRig.bones = null;
    }
};

window.PandoraFishing = PandoraFishing;
window.PandoraFishingBusy = false;

window.addEventListener('keydown', (e) => {
    if (e.code === 'ArrowLeft') PandoraFishing.steerArrowL = true;
    else if (e.code === 'ArrowRight') PandoraFishing.steerArrowR = true;
    // Tombol "1": keluarkan joran terpilih di Gear / simpan kembali ke tangan kosong
    else if ((e.code === 'Digit1' || e.code === 'Numpad1') && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const tag = e.target && e.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
        if (PandoraFishing.toggleRod()) e.preventDefault();
    }
});
window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft') PandoraFishing.steerArrowL = false;
    else if (e.code === 'ArrowRight') PandoraFishing.steerArrowR = false;
});
window.addEventListener('blur', () => {
    PandoraFishing.steerArrowL = false;
    PandoraFishing.steerArrowR = false;
});
