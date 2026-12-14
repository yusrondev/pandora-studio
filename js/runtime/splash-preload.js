/* =========================================================
   PRELOAD SAAT SPLASH (Play Demo & build)
   Selama logo studio / Hookland tampil, aset yang dibutuhkan lobby dimuat lebih dulu:
   model idle karakter (+ teksturnya), gambar preview map, background layar judul, font.
   - Bar loading sederhana di bawah logo game.
   - Pilihan masuk (Google / Tamu) tampil di bawah logo game, jadi lobby tidak tertutup panel login.
   - Bila belum selesai saat splash seharusnya memudar, logo game ditahan di layar sampai selesai,
     jadi lobby tidak pernah tampil dengan karakter yang masih "berputar" (spinner).
   ========================================================= */
(function () {
    const SAFETY_MS = 90000;      // jaring pengaman: request macet tidak boleh menahan splash selamanya
    const W_CHAR = 5, W_IMG = 1, W_MISC = 1;

    let state = null;             // { splash, items, done, readyResolve, ... }

    const wait = (ms) => new Promise(r => setTimeout(r, ms));

    function imageReady(img) {
        if (!img) return Promise.resolve();
        if (typeof img.decode === 'function' && img.src) return img.decode().catch(() => {});
        if (img.complete !== false) return Promise.resolve();
        return new Promise(res => {
            img.addEventListener('load', res, { once: true });
            img.addEventListener('error', res, { once: true });
        });
    }

    function preloadImage(src) {
        if (!src) return Promise.resolve();
        const img = new Image();
        img.decoding = 'async';
        img.src = src;
        return imageReady(img);
    }

    // tekstur FBX dimuat terpisah setelah model terurai: tunggu juga supaya karakter tidak muncul polos
    function texturesOf(obj) {
        const list = [];
        if (!obj || !obj.traverse) return list;
        obj.traverse((c) => {
            if (!c.isMesh || !c.material) return;
            (Array.isArray(c.material) ? c.material : [c.material]).forEach((m) => {
                ['map', 'normalMap', 'emissiveMap'].forEach((k) => {
                    const t = m && m[k];
                    if (t && t.image && typeof HTMLImageElement !== 'undefined' && t.image instanceof HTMLImageElement) list.push(t.image);
                });
            });
        });
        return list;
    }

    async function preloadChar(id) {
        // tunggu skrip panggung karakter (dimuat di urutan skrip yang sama, jadi biasanya sudah ada)
        for (let i = 0; i < 50 && !window.PandoraCharStage; i++) await wait(100);
        if (!window.PandoraCharStage || !PandoraCharStage.preload) return;
        const asset = await PandoraCharStage.preload(id);
        if (asset && asset.base) await Promise.race([Promise.all(texturesOf(asset.base).map(imageReady)), wait(15000)]);
    }

    function buildUI(splash) {
        const bar = document.createElement('div');
        bar.className = 'sp-load';
        bar.innerHTML = '<div class="sp-track"><i class="sp-fill"></i></div><b class="sp-pct">0%</b>';
        splash.appendChild(bar);
        return { root: bar, fill: bar.querySelector('.sp-fill'), pct: bar.querySelector('.sp-pct') };
    }

    // pemain belum memilih akun: pilihan masuk ditampilkan di splash
    function needsGate() {
        const A = window.PandoraAccount;
        if (!A || A.mode || !window.PandoraAccountUI) return false;
        if (window.PandoraResume && PandoraResume.pending) return false;   // resume.js yang memulihkan akun
        return !!(A.googleAvailable() || window.PANDORA_RUNTIME);         // Studio tanpa Client ID: tanpa gerbang
    }

    function showGate(s) {
        const sp = s.splash;
        if (s !== state || s.gateClosed || !sp.isConnected) return;
        if (s.holdTimer) { clearTimeout(s.holdTimer); s.holdTimer = null; }
        sp.classList.add('sp-gate');
        if (!sp.classList.contains('has-game-logo')) sp.classList.add('sp-hold');
        PandoraAccountUI.gate(sp, { inline: true, onDone: s.closeGate });
    }

    // waktu (ms) yang sudah berjalan sejak splash muncul di layar (bahkan sebelum JS selesai dimuat)
    function splashElapsed(splash) {
        try {
            const target = splash.querySelector('img.splash-studio') || splash.querySelector('img.splash-game') || splash;
            const anim = target && target.getAnimations && target.getAnimations()[0];
            if (anim && typeof anim.currentTime === 'number') return anim.currentTime;
        } catch (_) {}
        return 0;
    }

    function splashTimeline(splash) {
        try {
            const anim = splash.getAnimations && splash.getAnimations()[0];
            if (anim && anim.effect && anim.effect.getTiming) {
                const delay = anim.effect.getTiming().delay || 0;
                const now = typeof anim.currentTime === 'number' ? anim.currentTime : 0;
                return { fadeAt: delay, now };
            }
        } catch (_) {}
        return null;
    }

    function tick() {
        const s = state;
        if (!s || s.closed) return;
        const t = performance.now();
        let pendW = 0;
        s.items.forEach(it => { if (!it.done) pendW += it.w * 0.85 * (1 - Math.exp(-(t - it.t0) / 2500)); });
        const goal = s.finished ? 1 : Math.min(0.97, (s.doneW + pendW) / s.totalW);
        s.shown += (goal - s.shown) * (s.finished ? 0.25 : 0.09);
        if (s.finished && goal - s.shown < 0.004) s.shown = 1;
        s.ui.fill.style.transform = 'scaleX(' + s.shown.toFixed(4) + ')';
        s.ui.pct.textContent = Math.round(s.shown * 100) + '%';
        if (s.finished && s.shown >= 1) { s.closed = true; s.onBarFull(); return; }
        requestAnimationFrame(tick);
    }

    function release() {
        const s = state;
        if (!s || s.released) return;
        s.released = true;
        if (s.showTimer) { clearTimeout(s.showTimer); s.showTimer = null; }
        if (s.holdTimer) { clearTimeout(s.holdTimer); s.holdTimer = null; }
        if (s.barShown && s.ui && s.ui.root) {
            setTimeout(() => { if (s.ui && s.ui.root) s.ui.root.classList.remove('sp-show'); }, 120);
        } else if (s.ui && s.ui.root) {
            s.ui.root.classList.remove('sp-show');
        }
        const sp = s.splash;
        const finishSplash = () => {
            if (s.fullyReleased) return;
            if (!s.gateClosed) return;   // menunggu pilihan masuk; closeGate melanjutkan
            if (!s.barDue) return;
            s.fullyReleased = true;
            if (sp && sp.isConnected) {
                const needRelease = sp.classList.contains('sp-hold') || sp.classList.contains('has-game-logo');
                if (needRelease) {
                    sp.classList.remove('sp-hold');
                    sp.classList.add('sp-release');   // logo game & splash memudar mulus satu kali, lalu lobby masuk
                }
            }
            s.readyResolve();
        };
        s.finish = finishSplash;
        const due = () => { s.barDue = true; finishSplash(); };
        if (sp && sp.isConnected && sp.classList.contains('has-game-logo')) {
            const rem = Math.max(0, 4350 - splashElapsed(sp));
            if (rem > 20) s.releaseTimer = setTimeout(due, rem);
            else due();
        } else {
            due();
        }
    }

    const PandoraSplashPreload = {
        ready: Promise.resolve(),

        pending() { return !!(state && !state.fullyReleased); },

        // true selama splash masih menunggu pemain memilih Google / Tamu
        gating() { return !!(state && !state.gateClosed); },

        // opts: { chars: [id], images: [src] }
        start(splash, opts) {
            if (!splash) return this.ready;
            if (state && !state.fullyReleased) this.cancel();
            const o = opts || {};
            const chars = [...new Set((o.chars || []).filter(Boolean))];
            const images = [...new Set((o.images || []).filter(Boolean))];
            const t0 = performance.now();
            const items = [];
            const add = (w, fn) => items.push({ w, t0, done: false, fn });
            chars.forEach(id => add(W_CHAR, () => preloadChar(id)));
            images.forEach(src => add(W_IMG, () => preloadImage(src)));
            add(W_MISC, () => (document.fonts && document.fonts.ready ? Promise.race([document.fonts.ready, wait(4000)]) : null));
            if (window.PandoraHeroRegistry && PandoraHeroRegistry.sync) add(W_MISC, () => PandoraHeroRegistry.sync());

            let readyResolve;
            this.ready = new Promise(r => { readyResolve = r; });
            const s = state = {
                splash, items, readyResolve, shown: 0, doneW: 0, finished: false, released: false, fullyReleased: false, closed: false,
                barShown: false, showTimer: null, holdTimer: null, releaseTimer: null,
                gateClosed: !needsGate(), gateTimer: null, barDue: false, finish: null,
                totalW: items.reduce((a, it) => a + it.w, 0),
                ui: buildUI(splash),
                onBarFull: () => release()
            };
            s.closeGate = () => {
                s.gateClosed = true;
                if (s.finish) s.finish();
            };
            splash.classList.add('sp-loading');

            // Tampilkan bar loader HANYA saat fase logo game (mis. Hookland), jangan pernah muncul saat logo Pandora Studio
            const elapsed = splashElapsed(splash);
            const hasGameLogo = splash.classList.contains('has-game-logo');
            const showAt = hasGameLogo ? 2650 : 400;
            const showIn = Math.max(0, showAt - elapsed);
            s.showTimer = setTimeout(() => {
                if (s !== state || s.released || !splash.isConnected) return;
                s.barShown = true;
                s.ui.root.classList.add('sp-show');
                splash.classList.add('sp-barred');
            }, showIn);

            // gerbang masuk muncul bersama bar (timer terpisah: aset dari cache bisa selesai lebih dulu)
            if (!s.gateClosed) s.gateTimer = setTimeout(() => showGate(s), showIn);

            // Untuk splash satu logo (tanpa has-game-logo), tahan splash sebelum memudar bila aset belum selesai.
            // Untuk dua logo (has-game-logo), logo game sudah tertahan alami di CSS sampai sp-release dipanggil.
            if (!hasGameLogo) {
                const tl = splashTimeline(splash);
                const holdIn = tl ? Math.max(0, tl.fadeAt - tl.now - 120) : 2100;
                s.holdTimer = setTimeout(() => {
                    if (s !== state || s.released || !splash.isConnected) return;
                    s.barShown = true;
                    s.ui.root.classList.add('sp-show');
                    splash.classList.add('sp-barred', 'sp-hold');
                }, holdIn);
            }

            // muat 2 sekaligus: file karakter besar, jangan saling berebut bandwidth semua bersamaan
            const queue = items.slice();
            const worker = async () => {
                while (queue.length) {
                    const it = queue.shift();
                    it.t0 = performance.now();
                    try { await it.fn(); } catch (err) { console.warn('[SplashPreload]', err); }
                    it.done = true;
                    s.doneW += it.w;
                }
            };
            Promise.race([Promise.all([worker(), worker()]), wait(SAFETY_MS)]).then(() => {
                if (s !== state) return;
                if (s.items.some(it => !it.done)) console.warn('[SplashPreload] Sebagian aset lambat, lobby dibuka.');
                s.finished = true;
            });
            requestAnimationFrame(tick);
            return this.ready;
        },

        cancel() {
            const s = state;
            if (!s) return;
            s.closed = true;
            if (s.gateTimer) { clearTimeout(s.gateTimer); s.gateTimer = null; }
            release();
            if (s.releaseTimer) { clearTimeout(s.releaseTimer); s.releaseTimer = null; }
            s.gateClosed = s.barDue = true;
            if (s.finish) s.finish();
        }
    };

    window.PandoraSplashPreload = PandoraSplashPreload;
})();
