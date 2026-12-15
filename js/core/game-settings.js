/* =========================================================
   PENGATURAN FPS & GRAFIS (Studio dan game hasil generate)
   Dimuat sebelum scene.js karena renderer membaca nilainya saat dibuat.
   ========================================================= */
// Ponsel: nama dan isi preset tetap, tetapi resolusi dan pembaruan bayangan Tinggi dibuat lebih ringan agar tidak cepat panas
const PANDORA_IS_PHONE = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
// Ponsel di tingkat rendah: beban terbesar adalah piksel rumput, daun, dan awan.
// foliageShadow mematikan pembacaan bayangan per piksel; coverPower < 0.5 berarti helai tidak diperbesar penuh saat dikurangi.
const PHONE_LOW = { grassFar: 28, shadowTreeFar: 14, leafFraction: 0.32, shafts: 0.15, shadowSize: 512, cloudFraction: 0.08, cloudPuffScale: 1.5, grassFraction: 0.22, foliageShadow: false, coverPower: 0.32, fogFraction: 0.35 };
const PHONE_LOWEST = { grassFar: 22, shadowTreeFar: 10, leafFraction: 0.22, maxDpr: 0.7, cloudFraction: 0.05, cloudPuffScale: 1.7, grassFraction: 0.14, foliageShadow: false, coverPower: 0.28, shadowDynamicEvery: 1, fogFraction: 0.25 };
// lite: shader terrain & pohon versi ringan (sampel tekstur dan noise per piksel jauh lebih sedikit) dan LOD pohon lebih dekat
// Di ponsel: matikan multi-pass PostFX (4 FBO switch/frame) agar render 100% single-pass langsung ke layar — jauh lebih dingin & tetap tajam!
const PHONE_POST_FX = PANDORA_IS_PHONE ? false : true;
const GRAPHICS_PRESETS = {
    low:    { label: 'Rendah', lite: true, pixelBudget: 1.7, shadowDynamicEvery: 1, grassFar: 36, shadowTreeFar: 24, leafFraction: 0.55, shafts: 0.3, maxDpr: 0.9, shadowSize: 1024, shadowEvery: 4, cloudFraction: 0.25, grassFraction: 0.4,  waterDepthEvery: 12, antialias: false, gpu: 'default', ...(PANDORA_IS_PHONE ? PHONE_LOW : {}) },
    medium: { label: 'Sedang', pixelBudget: 2.1, shadowDynamicEvery: 1, grassFar: 54, shadowTreeFar: 38, postFx: false, leafFraction: 0.8, shafts: 0.6, maxDpr: PANDORA_IS_PHONE ? 1.1 : 1.15,  shadowSize: 1024, shadowEvery: 3, cloudFraction: 0.65, grassFraction: 0.7,  waterDepthEvery: 6, antialias: false, gpu: 'default' },
    high:   { label: 'Tinggi', pixelBudget: 3.0, shadowDynamicEvery: 1, grassFar: 90, shadowTreeFar: 60, postFx: PHONE_POST_FX, leafFraction: 1, shafts: 1, maxDpr: PANDORA_IS_PHONE ? 1.2 : 1.35, shadowSize: PANDORA_IS_PHONE ? 1024 : 2048, shadowEvery: PANDORA_IS_PHONE ? 3 : 2, cloudFraction: 1.0,  grassFraction: 1,  waterDepthEvery: 6, antialias: true,  gpu: 'default' },
    ultra:  { label: 'Ultra', pixelBudget: 5.0, shadowDynamicEvery: 1, grassFar: 140, shadowTreeFar: 90,  postFx: PHONE_POST_FX, leafFraction: 1, shafts: 1, maxDpr: 1.75, shadowSize: 2048, shadowEvery: 2, cloudFraction: 1.0,  grassFraction: 1,  waterDepthEvery: 4, antialias: true,  gpu: 'high-performance' },
    auto:   { label: 'Rekomendasi' } // Isinya salah satu tingkat AUTO_QUALITY_LEVELS, dipilih dari FPS perangkat
};

// Tingkat kualitas Rekomendasi, dari yang paling ringan
const AUTO_QUALITY_LEVELS = [
    { label: 'Sangat rendah', lite: true, pixelBudget: 1.35, shadowDynamicEvery: 1, grassFar: 28, shadowTreeFar: 18, leafFraction: 0.4, shafts: 0, maxDpr: 0.8, shadowSize: 512, shadowEvery: 6, cloudFraction: 0.12, grassFraction: 0.25, waterDepthEvery: 24, antialias: false, gpu: 'default', ...(PANDORA_IS_PHONE ? PHONE_LOWEST : {}) },
    GRAPHICS_PRESETS.low,
    { label: 'Rendah+', lite: true, pixelBudget: 2.1, shadowDynamicEvery: 1, grassFar: 44, shadowTreeFar: 30, leafFraction: 0.7, shafts: 0.45, maxDpr: 1.0, shadowSize: 1024, shadowEvery: 4, cloudFraction: 0.5, grassFraction: 0.55, waterDepthEvery: 6, antialias: false, gpu: 'default' },
    GRAPHICS_PRESETS.medium,
    { label: 'Sedang+', pixelBudget: 2.3, shadowDynamicEvery: 1, grassFar: 68, shadowTreeFar: 45, postFx: false, leafFraction: 0.9, shafts: 0.8, maxDpr: 1.2, shadowSize: PANDORA_IS_PHONE ? 1024 : 2048, shadowEvery: 3, cloudFraction: 0.85, grassFraction: 0.85, waterDepthEvery: 5, antialias: true, gpu: 'default' },
    GRAPHICS_PRESETS.high,
    GRAPHICS_PRESETS.ultra
];
const AUTO_START_PHONE = 1;
const AUTO_START_DESKTOP = 5;
// Rekomendasi tidak naik sendiri melewati Tinggi: Ultra hampir menggandakan beban render (panas)
// untuk perbedaan visual kecil, jadi hanya dipakai bila dipilih sendiri
const AUTO_MAX_LEVEL = 5;
const AUTO_TARGET_FPS = 60;
const AUTO_WINDOW_MS = 2000;
const AUTO_DROP_RATIO = 0.9;          // Di bawah 54 dari 60 FPS dianggap tidak sanggup
const AUTO_RAISE_RATIO = 0.98;
const AUTO_DROP_WINDOWS = 2;          // Dua jendela berturut-turut, agar satu sendatan tidak menurunkan kualitas
const AUTO_RAISE_AFTER_MS = 30000;
const AUTO_FAILED_RAISE_MS = 20000;   // Turun lagi secepat ini setelah naik berarti tingkat itu batas perangkat
const AUTO_CEILING_MS = 24 * 3600 * 1000;
const AUTO_WEAK_FPS = 30;              // Tingkat terendah pun tidak sanggup 60: stabil 30 FPS lebih nyaman dan tidak sepanas itu
const AUTO_FRAME_GAP_MS = 400;        // Jeda sepanjang ini berarti loading atau tab tersembunyi, bukan beban render
const FPS_LIMIT_OPTIONS = [30, 45, 60, 90, 120, 144, 0]; // 0 = tanpa batas
const EDITOR_FPS_OPTIONS = [30, 60];

const PandoraSettings = {
    // Nama baru: Rekomendasi menjadi pilihan awal, termasuk bagi yang sudah pernah membuka game
    storageKey: window.PANDORA_RUNTIME ? 'pandora.settings.game.v3' : 'pandora.settings.studio.v3',
    values: { graphics: 'auto', fpsLimit: 60, editorFps: 60, dynamicResolution: false, motionBlur: false, showFps: false },
    listeners: [],

    load() {
        let stored = null;
        try {
            stored = JSON.parse(localStorage.getItem(this.storageKey) || 'null');
            localStorage.removeItem('pandora.settings.game');
            localStorage.removeItem('pandora.settings.studio');
            localStorage.removeItem('pandora.settings.game.v2');
            localStorage.removeItem('pandora.settings.studio.v2');
        } catch (err) { /* memakai nilai bawaan */ }
        if (stored) Object.assign(this.values, stored);
        if (!GRAPHICS_PRESETS[this.values.graphics]) this.values.graphics = 'auto';
        // Pembukaan pertama: nilai bawaan (Rekomendasi, 60 FPS) ditulis sebagai pilihan yang tersimpan
        if (!stored) this.persist();
    },

    persist() {
        try {
            localStorage.setItem(this.storageKey, JSON.stringify(this.values));
        } catch (err) { /* tetap berlaku untuk sesi ini */ }
    },

    preset() {
        return this.presetFor(this.values.graphics);
    },

    // Batas resolusi render: DPR preset, dibatasi lagi oleh "anggaran piksel" (juta piksel perangkat) agar layar besar
    // (monitor 1440p/4K, tablet) tidak menggambar jutaan piksel lebih banyak daripada layar biasa di tingkat yang sama
    maxPixelRatio(width, height) {
        const preset = this.preset();
        let dpr = Math.min(window.devicePixelRatio || 1, preset.maxDpr);
        const area = Math.max(1, width) * Math.max(1, height);
        if (preset.pixelBudget) dpr = Math.min(dpr, Math.sqrt(preset.pixelBudget * 1e6 / area));
        return Math.max(0.5, Math.round(dpr * 100) / 100);
    },

    presetFor(key) {
        return key === 'auto' ? AUTO_QUALITY_LEVELS[PandoraAutoQuality.level] : GRAPHICS_PRESETS[key];
    },

    set(key, value) {
        this.values[key] = value;
        // Pemain memilih batas FPS / tingkat grafis sendiri: buang "kunci 30" & batas layar hasil ukur auto sebelumnya
        // (tersimpan 24 jam), supaya pilihan 60 FPS benar-benar dicoba lagi, bukan tetap terkunci 30
        if ((key === 'fpsLimit' || key === 'graphics') && typeof PandoraAutoQuality !== 'undefined') {
            PandoraAutoQuality.capped = false;
            PandoraAutoQuality.refreshCap = 0;
            PandoraAutoQuality.dropFrom = null;
            PandoraAutoQuality.windowStart = 0;
            PandoraAutoQuality.persist();
        }
        this.persist();
        this.listeners.forEach(fn => fn(key, value));
    },

    onChange(fn) {
        this.listeners.push(fn);
    }
};

// Rekomendasi: mencari kualitas tertinggi yang masih sanggup menahan 60 FPS di perangkat ini.
// Hasilnya disimpan, jadi pembukaan berikutnya langsung mulai dari tingkat yang tepat.
const PandoraAutoQuality = {
    // v2: hasil lama bisa salah (turun ke dasar + kunci 30 FPS karena layar/browser dibatasi 30 Hz), jadi diukur ulang
    storageKey: window.PANDORA_RUNTIME ? 'pandora.autoquality.game.v2' : 'pandora.autoquality.studio.v2',
    level: AUTO_START_DESKTOP,
    ceiling: AUTO_QUALITY_LEVELS.length - 1,
    ceilingAt: 0,
    capped: false,
    windowStart: 0,
    lastFrame: 0,
    frames: 0,
    slowWindows: 0,
    stableSince: 0,
    raisedAt: -Infinity,
    raisedLevel: -1,    // tingkat terakhir yang dicapai dengan naik sendiri
    dropFrom: null,     // { level, fps }: tingkat & FPS sebelum turun, untuk menguji apakah turun memang membantu
    refreshCap: 0,      // >0: browser/layar hanya memberi FPS sebesar ini (Mode Daya Rendah iOS, panas, 30 Hz)

    load() {
        this.level = PANDORA_IS_PHONE ? AUTO_START_PHONE : AUTO_START_DESKTOP;
        try {
            const stored = JSON.parse(localStorage.getItem(this.storageKey) || 'null');
            if (!stored) return;
            if (AUTO_QUALITY_LEVELS[stored.level]) this.level = Math.min(stored.level, AUTO_MAX_LEVEL);
            this.capped = !!stored.capped && Date.now() - (stored.ceilingAt || 0) < AUTO_CEILING_MS;
            // Batas lama dicoba ulang sesekali: perangkat yang tadinya panas bisa jadi kini sanggup
            if (AUTO_QUALITY_LEVELS[stored.ceiling] && Date.now() - stored.ceilingAt < AUTO_CEILING_MS) {
                this.ceiling = stored.ceiling;
                this.ceilingAt = stored.ceilingAt;
            }
        } catch (err) { /* memakai tingkat awal */ }
    },

    persist() {
        try {
            localStorage.setItem(this.storageKey, JSON.stringify({ level: this.level, ceiling: this.ceiling, ceilingAt: this.ceilingAt, capped: this.capped }));
        } catch (err) { /* tetap berlaku untuk sesi ini */ }
    },

    restart(now) {
        this.windowStart = now;
        this.frames = 0;
        this.slowWindows = 0;
        this.stableSince = now;
    },

    setLevel(level, now) {
        this.level = level;
        this.persist();
        applyGraphicsPreset();
        this.restart(now);
    },

    limit(frameLimit) {
        return this.capped ? Math.min(frameLimit > 0 ? frameLimit : AUTO_WEAK_FPS, AUTO_WEAK_FPS) : frameLimit;
    },

    // Dipanggil tiap frame yang digambar saat bermain
    update(now, frameLimit) {
        const gap = now - this.lastFrame;
        this.lastFrame = now;
        if (!this.windowStart || gap > AUTO_FRAME_GAP_MS) {
            this.restart(now);
            return;
        }
        this.frames++;
        if (now - this.windowStart < AUTO_WINDOW_MS) return;
        const fps = this.frames * 1000 / (now - this.windowStart);
        this.windowStart = now;
        this.frames = 0;
        let target = frameLimit > 0 ? Math.min(frameLimit, AUTO_TARGET_FPS) : AUTO_TARGET_FPS;

        // Uji setelah turun tingkat: bila FPS naik, turun memang membantu (beban grafis) dan uji selesai.
        // Bila sampai tingkat terendah pun FPS tidak pernah naik, yang membatasi bukan grafis (mis. iPhone
        // Mode Daya Rendah mengunci browser di 30 FPS): kualitas dikembalikan dan target mengikuti batas itu,
        // bukan berakhir di gambar paling buram yang dikunci 30 FPS.
        if (this.dropFrom) {
            const from = this.dropFrom;
            if (fps >= from.fps * 1.08) {
                this.dropFrom = null;
            } else if (this.level === 0 && fps < target * AUTO_DROP_RATIO) {
                this.dropFrom = null;
                this.refreshCap = Math.max(20, Math.round(Math.max(fps, from.fps)));
                this.setLevel(from.level, now);
                return;
            }
        }
        // Batas terlewati jauh: Mode Daya Rendah dimatikan / perangkat sudah dingin
        if (this.refreshCap && fps > this.refreshCap * 1.15) this.refreshCap = 0;
        if (this.refreshCap) target = Math.min(target, this.refreshCap);

        if (fps < target * AUTO_DROP_RATIO) {
            this.stableSince = now;
            this.slowWindows++;
            if (this.slowWindows < AUTO_DROP_WINDOWS) return;
            if (this.level === 0) {
                if (this.dropFrom) return; // masih diuji di atas
                if (!this.capped) {
                    this.capped = true;
                    this.ceiling = 0;
                    this.ceilingAt = Date.now();
                    this.persist();
                    this.restart(now);
                }
                return;
            }
            // Tingkat ini dicapai dengan menaikkan sendiri lalu tidak sanggup (kapan pun turunnya): jadikan batas,
            // supaya tidak naik-turun berulang (tiap ganti tingkat = rumput dibangun ulang & resolusi berganti = sentakan)
            if (now - this.raisedAt < AUTO_FAILED_RAISE_MS || this.raisedLevel === this.level) {
                this.ceiling = this.level - 1;
                this.ceilingAt = Date.now();
            }
            if (!this.dropFrom) this.dropFrom = { level: this.level, fps };
            this.setLevel(this.level - 1, now);
            return;
        }
        this.slowWindows = 0;
        if (fps < target * AUTO_RAISE_RATIO) {
            this.stableSince = now;
        } else if (!this.capped && now - this.stableSince >= AUTO_RAISE_AFTER_MS && this.level < Math.min(this.ceiling, AUTO_MAX_LEVEL)) {
            this.raisedAt = now;
            this.raisedLevel = this.level + 1;
            this.setLevel(this.level + 1, now);
        }
    }
};
window.PandoraAutoQuality = PandoraAutoQuality;

PandoraAutoQuality.load();
PandoraSettings.load();
window.PandoraSettings = PandoraSettings;

let appliedGrassFraction = PandoraSettings.preset().grassFraction;

function foliageShadowValue() {
    return PandoraSettings.preset().foliageShadow === false ? 0 : 1;
}

// Helai yang dikurangi dibuat lebih lebar agar tetap rimbun, sebanding dengan coverPower preset
function foliageCoverage(fraction) {
    return Math.pow(fraction, -(PandoraSettings.preset().coverPower || 0.5));
}

// Terapkan preset yang bisa berubah tanpa memuat ulang halaman
function applyGraphicsPreset() {
    if (typeof renderer === 'undefined') return;
    const preset = PandoraSettings.preset();
    const size = renderer.getSize(new THREE.Vector2());
    renderer.setPixelRatio(PandoraSettings.maxPixelRatio(size.x, size.y));
    if (typeof updateViewportSize === 'function') updateViewportSize();

    if (typeof sunLight !== 'undefined' && sunLight.shadow.mapSize.x !== preset.shadowSize) {
        sunLight.shadow.mapSize.set(preset.shadowSize, preset.shadowSize);
        if (sunLight.shadow.map) {
            sunLight.shadow.map.dispose();
            sunLight.shadow.map = null;
        }
    }
    renderer.shadowMap.needsUpdate = true;

    // Membangun ulang rumput mahal, jadi hanya saat jumlahnya memang berubah
    if (typeof rebuildGrassTransforms === 'function' && preset.grassFraction !== appliedGrassFraction) {
        appliedGrassFraction = preset.grassFraction;
        rebuildGrassTransforms();
    }

    if (window.PANDORA_RUNTIME && typeof applyTreeLeafFraction === 'function') applyTreeLeafFraction();

    if (typeof cloudInstancedMesh !== 'undefined' && typeof globalPuffIndex !== 'undefined') {
        cloudInstancedMesh.count = Math.round(globalPuffIndex * preset.cloudFraction);
        volumetricCloudMat.uniforms.uPuffScale.value = preset.cloudPuffScale || 1;
    }

    if (window.applyFogQuality) window.applyFogQuality();

    const shadowValue = foliageShadowValue();
    if (typeof foliageMaterialsList !== 'undefined') {
        foliageMaterialsList.forEach((material) => {
            if (material.uniforms.uFoliageShadow) material.uniforms.uFoliageShadow.value = shadowValue;
        });
    }
    if (typeof instancedGrassMesh !== 'undefined' && instancedGrassMesh) instancedGrassMesh.material.uniforms.uFoliageShadow.value = shadowValue;
}

PandoraSettings.onChange((key, value) => {
    if (key === 'graphics') applyGraphicsPreset();
    if (key === 'motionBlur' && !value && window.PandoraMotionBlur) PandoraMotionBlur.reset();
});

// ---------------------------------------------------------
// PANEL PENGATURAN
// ---------------------------------------------------------
// Dibuka dari ikon layar utama (PWA): sudah fullscreen dari sistem. Jangan panggil Fullscreen API lagi,
// karena gestur Back akan dipakai untuk keluar dari fullscreen itu. Diperiksa sekali saat dimuat, sebab
// '(display-mode: fullscreen)' juga cocok saat tab biasa sedang memakai Fullscreen API.
window.PandoraInstalledApp = !document.fullscreenElement && (window.navigator.standalone === true
    || !!(window.matchMedia && window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches));

const SettingsPanel = {
    root: null,
    isOpen: false,
    actions: [],     // tombol tambahan di kaki panel, diisi game runtime
    onClose: null,

    segment(title, options, current, onPick) {
        const row = document.createElement('div');
        row.className = 'pset-row';
        const label = document.createElement('div');
        label.className = 'pset-label';
        label.textContent = title;
        const group = document.createElement('div');
        group.className = 'pset-seg';
        options.forEach(opt => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = opt.label;
            btn.classList.toggle('active', opt.value === current);
            btn.addEventListener('click', () => {
                group.querySelectorAll('button').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                onPick(opt.value);
            });
            group.appendChild(btn);
        });
        row.append(label, group);
        return row;
    },

    toggle(title, current, onPick) {
        const row = document.createElement('label');
        row.className = 'pset-row pset-toggle';
        const label = document.createElement('div');
        label.className = 'pset-label';
        label.textContent = title;
        const box = document.createElement('button');
        box.type = 'button';
        box.className = 'pset-check' + (current ? ' on' : '');
        box.addEventListener('click', (e) => {
            e.preventDefault();
            const next = !box.classList.contains('on');
            box.classList.toggle('on', next);
            onPick(next);
        });
        row.append(label, box);
        return row;
    },

    section(title) {
        const el = document.createElement('div');
        el.className = 'pset-section';
        el.textContent = title;
        return el;
    },

    build() {
        const values = PandoraSettings.values;
        const body = document.createElement('div');
        body.className = 'pset-body';

        const startPreset = PandoraSettings.preset();
        const hint = document.createElement('div');
        hint.className = 'pset-hint';

        const autoInfo = document.createElement('div');
        autoInfo.className = 'pset-hint';
        const autoInfoText = () => 'Otomatis mengikuti kemampuan perangkat, saat ini: ' + AUTO_QUALITY_LEVELS[PandoraAutoQuality.level].label + (PandoraAutoQuality.capped ? ', 30 FPS.' : '.');
        if (values.graphics === 'auto') autoInfo.textContent = autoInfoText();

        // ---------- Layar & pemain ----------
        const root = document.documentElement;
        const canFull = !window.PandoraInstalledApp && !!(root.requestFullscreen || root.webkitRequestFullscreen);
        const netReady = !!window.PandoraNet;
        if (canFull || netReady) body.appendChild(this.section('Umum'));
        if (canFull) {
            const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
            const row = this.toggle('Layar penuh', isFull(), (on) => {
                // dipanggil langsung dari klik: browser hanya mengizinkan fullscreen di dalam gestur pemain
                const done = on
                    ? (root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen())
                    : (document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen());
                Promise.resolve(done).then(() => {
                    // layar penuh: kunci ke landscape (Android Chrome); keluar: lepas kunci. iPhone tidak mendukung keduanya.
                    const o = window.screen && screen.orientation;
                    if (!o) return;
                    if (on && isFull() && o.lock) return o.lock('landscape').catch(() => {});
                    if (!on && o.unlock) { try { o.unlock(); } catch (_) {} }
                }).catch(() => {}).then(() => setTimeout(sync, 200));
                setTimeout(sync, 1500);   // browser yang menolak diam-diam: kembalikan tanda centang ke keadaan asli
            });
            const box = row.querySelector('.pset-check');
            const sync = () => { if (box.isConnected) box.classList.toggle('on', isFull()); };
            document.addEventListener('fullscreenchange', sync);
            document.addEventListener('webkitfullscreenchange', sync);
            body.appendChild(row);
        }
        if (netReady) {
            const row = document.createElement('label');
            row.className = 'pset-row';
            const label = document.createElement('div');
            label.className = 'pset-label';
            label.textContent = 'Nama pemain';
            const input = document.createElement('input');
            input.className = 'pset-input';
            input.maxLength = 18;
            input.spellcheck = false;
            input.autocomplete = 'off';
            input.value = PandoraNet.playerName || '';
            input.placeholder = 'Nama yang tampil di lobby';
            const commit = () => {
                const v = input.value.trim();
                if (!v || v === PandoraNet.playerName) { input.value = PandoraNet.playerName || ''; return; }
                // akun Google: nama milik akun di server (yang dilihat pemain lain), bukan nama lokal perangkat ini
                const A = window.PandoraAccount;
                if (A && A.isUser && A.isUser()) {
                    if (v.length < 3) { input.value = PandoraNet.playerName || ''; return; }
                    A.setUsername(v);
                    setTimeout(syncInput, 1500);   // ditolak server (nama tidak valid): kembali ke nama akun
                    return;
                }
                PandoraNet.playerName = v;
                window.dispatchEvent(new CustomEvent('pandora:player-name', { detail: v }));
            };
            input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') input.blur(); });
            input.addEventListener('keyup', (e) => e.stopPropagation());
            input.addEventListener('change', commit);
            input.addEventListener('blur', commit);
            // nama berubah dari tempat lain (profil, balasan server): kolom ikut diperbarui
            function syncInput() {
                if (!input.isConnected) { window.removeEventListener('pandora:player-name', syncInput); return; }
                if (document.activeElement !== input) input.value = PandoraNet.playerName || '';
            }
            window.addEventListener('pandora:player-name', syncInput);
            row.append(label, input);
            body.appendChild(row);
        }

        body.appendChild(this.section('Grafis'));
        body.appendChild(this.segment('Kualitas',
            Object.keys(GRAPHICS_PRESETS).map(k => ({ label: GRAPHICS_PRESETS[k].label, value: k })),
            values.graphics,
            (value) => {
                PandoraSettings.set('graphics', value);
                const next = PandoraSettings.presetFor(value);
                const needsReload = next.antialias !== startPreset.antialias || next.gpu !== startPreset.gpu;
                hint.textContent = needsReload ? 'Anti-aliasing dan pilihan GPU berubah setelah dimuat ulang.' : '';
                autoInfo.textContent = value === 'auto' ? autoInfoText() : '';
            }));
        body.appendChild(autoInfo);
        body.appendChild(this.toggle('Resolusi dinamis', values.dynamicResolution, v => PandoraSettings.set('dynamicResolution', v)));
        body.appendChild(this.toggle('Motion blur', values.motionBlur, v => PandoraSettings.set('motionBlur', v)));

        body.appendChild(this.section('Performa'));
        body.appendChild(this.segment('Batas FPS',
            FPS_LIMIT_OPTIONS.map(v => ({ label: v === 0 ? 'Bebas' : String(v), value: v })),
            values.fpsLimit,
            v => PandoraSettings.set('fpsLimit', v)));
        // Build dan Play Demo tidak punya mode editor
        const gameRules = window.PANDORA_RUNTIME || (window.PandoraGameSession && PandoraGameSession.rulesActive());
        if (!gameRules) {
            body.appendChild(this.segment('FPS editor',
                EDITOR_FPS_OPTIONS.map(v => ({ label: String(v), value: v })),
                values.editorFps,
                v => PandoraSettings.set('editorFps', v)));
        }
        body.appendChild(this.toggle('Tampilkan FPS', values.showFps, v => PandoraSettings.set('showFps', v)));

        const monitor = document.createElement('div');
        monitor.className = 'pset-hint';
        body.append(monitor, hint);
        this.measureDisplay(monitor);
        return body;
    },

    // FPS tidak bisa melewati refresh rate layar kecuali dijalankan lewat Play.bat
    measureDisplay(el) {
        const samples = [];
        let last = performance.now();
        const step = (now) => {
            samples.push(now - last);
            last = now;
            if (samples.length < 40) {
                requestAnimationFrame(step);
                return;
            }
            samples.sort((a, b) => a - b);
            const hz = Math.round(1000 / Math.max(1, samples[Math.floor(samples.length * 0.3)]));
            el.textContent = 'Layar saat ini sekitar ' + hz + ' Hz. FPS tidak melebihi angka ini di browser biasa.';
        };
        requestAnimationFrame(step);
    },

    open() {
        if (this.isOpen) return;
        this.isOpen = true;

        const overlay = document.createElement('div');
        overlay.id = 'pset-overlay';
        // Dunia masih berjalan di belakang (online / editor): blur layar penuh dihitung ulang tiap frame, berat di HP
        if (!window.PandoraGamePaused) overlay.classList.add('live');
        const panel = document.createElement('div');
        panel.className = 'pset-panel';

        const head = document.createElement('div');
        head.className = 'pset-head';
        const title = document.createElement('span');
        title.textContent = 'Pengaturan';
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'pset-close';
        close.textContent = '×';
        close.addEventListener('click', () => this.close());
        head.append(title, close);

        const foot = document.createElement('div');
        foot.className = 'pset-foot';
        this.actions.forEach(action => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'pset-action' + (action.primary ? ' primary' : '');
            btn.textContent = action.label;
            btn.addEventListener('click', action.run);
            foot.appendChild(btn);
        });
        if (this.actions.length === 0) {
            const done = document.createElement('button');
            done.type = 'button';
            done.className = 'pset-action primary';
            done.textContent = 'Selesai';
            done.addEventListener('click', () => this.close());
            foot.appendChild(done);
        }

        panel.append(head, this.build(), foot);
        overlay.appendChild(panel);
        document.body.appendChild(overlay);
        this.root = overlay;
    },

    close() {
        if (!this.isOpen) return;
        this.isOpen = false;
        if (this.root) this.root.remove();
        this.root = null;
        if (this.onClose) this.onClose();
    }
};
window.SettingsPanel = SettingsPanel;

// Selama panel terbuka, klik dan tombol tidak boleh sampai ke kontrol permainan
['keydown', 'keyup', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'contextmenu'].forEach(type => {
    window.addEventListener(type, (e) => {
        if (!SettingsPanel.isOpen) return;
        if (type === 'keydown' && e.key === 'Escape') SettingsPanel.close();
        if (type !== 'contextmenu') e.stopImmediatePropagation();
    }, true);
});

// ---------------------------------------------------------
// PENGHITUNG FPS
// ---------------------------------------------------------
const FpsCounter = {
    el: null,
    frames: 0,
    since: 0,
    jsMs: 0,
    renderMs: 0,

    // Waktu CPU per frame: bila jauh di bawah waktu frame, yang membatasi adalah GPU
    note(jsMs, renderMs) {
        this.jsMs = jsMs;
        this.renderMs = renderMs;
    },

    tick(now) {
        if (!PandoraSettings.values.showFps) {
            if (this.el) this.el.style.display = 'none';
            return;
        }
        if (!this.el) {
            this.el = document.createElement('div');
            this.el.id = 'pset-fps';
            document.body.appendChild(this.el);
        }
        this.el.style.display = 'block';
        this.frames++;
        // Rata-rata 1 detik: jendela 0,5 detik membuat angka melompat 58/62 walau frame sebenarnya stabil
        if (now - this.since >= 1000) {
            const auto = ' | ' + PandoraSettings.preset().label + (PandoraSettings.values.graphics === 'auto' ? ' (auto)' : '');
            const info = renderer.info.render;
            this.el.textContent = Math.round(this.frames * 1000 / (now - this.since)) + ' FPS' + auto
                + ' | ' + info.calls + ' dc | ' + Math.round(info.triangles / 1000) + 'k'
                + ' | JS ' + this.jsMs.toFixed(0) + ' GL ' + this.renderMs.toFixed(0) + ' ms'
                + ' | ' + renderer.domElement.width + '×' + renderer.domElement.height
                + (PandoraAutoQuality.refreshCap ? ' | layar ' + PandoraAutoQuality.refreshCap + 'Hz' : '')
                + (PandoraSettings.values.graphics === 'auto' && PandoraAutoQuality.capped ? ' | kunci 30' : '');
            this.frames = 0;
            this.since = now;
        }
    }
};
window.FpsCounter = FpsCounter;
