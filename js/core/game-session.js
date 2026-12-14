/* =========================================================
   GAME SESSION (dipakai build hasil Generate Game DAN Play Demo di Studio)
   Satu sumber aturan permainan: layar pemuatan yang menunggu semua model siap,
   gugur -> layar gelap + kata-kata -> bangkit, serta menu jeda (panel Pengaturan).
   Play Demo di Studio memakai alur ini supaya hasilnya sama persis dengan build.
   ========================================================= */
(function () {
    const DEATH_QUOTE_FADE_MS = 320;
    const DEATH_QUOTE_MIN_MS = 3000;    // Waktu baca kata-kata saat layar gelap
    const RESPAWN_DELAY_MS = 4200;      // Memberi waktu kamera kematian selesai sebelum layar gelap
    const DEATH_POLL_MS = 500;
    const LEAF_COUNT = 16;

    const DEATH_QUOTES = [
        'Pedang yang patah pernah mengenal api. Tempa dirimu sekali lagi.',
        'Tanah tidak menghina yang jatuh. Ia hanya menunggu kau berdiri.',
        'Luka adalah guru yang tidak pernah meminta bayaran dua kali.',
        'Petarung sejati dihitung dari berapa kali ia bangkit, bukan dari berapa kali ia menang.',
        'Angin tidak bertanya pada daun yang gugur. Ia hanya membawanya lebih jauh.',
        'Musuh terbesar tidak berdiri di depanmu. Ia berbisik agar kau berhenti.',
        'Setiap kekalahan mengajarkan satu langkah yang belum kau kuasai.',
        'Yang kuat bukan yang tidak pernah takut, tetapi yang tetap melangkah.',
        'Hari ini tubuhmu rebah. Tekadmu tidak diminta ikut rebah.',
        'Sungai tidak melawan batu. Ia terus datang sampai batu itu berubah.',
        'Kehormatan seorang petarung lahir saat tak ada lagi yang menyaksikan.',
        'Diam sejenak di dalam gelap. Dari sanalah langkah berikutnya bermula.',
        'Gunung tak pernah didaki oleh mereka yang pulang di tanjakan pertama.',
        'Tarik napas. Genggam lagi. Perang belum menyebut namamu untuk terakhir kali.'
    ];

    // Teks layar pemuatan (satu sumber untuk build & Play Demo)
    const LOAD_TEXT = {
        character: 'Membangunkan sang pemancing',
        gear: 'Mengikat kail & umpan',
        world: 'Mengalirkan sungai',
        spawn: 'Memanggil ikan-ikan',
        ready: 'Siap mancing!'
    };
    const LOAD_TIPS = [
        'Saat ikan melawan ke kiri, tarik joran ke kanan. Lawan arahnya!',
        'Layar memerah tanda senar hampir putus. Kendurkan sebentar.',
        'Makin berat ikannya, makin dalam joran melengkung. Sabar, kuras tenaganya.',
        'Ikan yang melompat sedang panik. Tahan senar, jangan buru-buru menggulung.',
        'Bersama teman lebih seru: buka Multiplayer dan adu tangkapan terbesar.',
        'Sungai yang tenang belum tentu sepi. Coba lempar lebih jauh.',
        'Setiap ikan punya cerita. Kumpulkan semuanya di koleksimu.'
    ];
    const TIP_MS = 4200;

    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

    const PandoraGameSession = {
        // Studio: true selama Play Demo berjalan (termasuk saat pindah stage lewat portal)
        isDemo: false,
        isStarting: false,
        // Naik setiap sesi dimulai/berakhir, supaya timer sesi lama tidak menyentuh sesi baru
        token: 0,
        _deathTimer: null,
        _deathPoll: null,
        _respawning: false,
        _quoteEl: null,
        _pauseBound: false,

        // Aturan build berlaku: di game hasil generate, dan di Studio selama Play Demo
        rulesActive() {
            return !!window.PANDORA_RUNTIME || this.isDemo;
        },

        // ---------- Tampilan ----------
        // Dedaunan terhembus dari pojok kanan atas. Hanya animasi CSS (transform), jadi tetap
        // bergerak mulus walau thread utama sedang sibuk mengurai model FBX.
        addFallingLeaves(host) {
            const layer = document.createElement('div');
            layer.className = 'leaf-layer';
            for (let i = 0; i < LEAF_COUNT; i++) {
                const leaf = document.createElement('div');
                leaf.className = 'leaf-path';
                leaf.style.setProperty('--leaf-dur', (5.5 + Math.random() * 5).toFixed(2) + 's');
                leaf.style.setProperty('--leaf-delay', (-Math.random() * 10).toFixed(2) + 's');
                leaf.style.setProperty('--leaf-x', (-70 - Math.random() * 60).toFixed(1) + 'vw');
                leaf.style.setProperty('--leaf-y', (70 + Math.random() * 55).toFixed(1) + 'vh');
                leaf.style.top = (-8 + Math.random() * 16).toFixed(1) + 'vh';
                leaf.style.right = (-10 + Math.random() * 34).toFixed(1) + 'vw';
                const body = document.createElement('i');
                body.style.setProperty('--leaf-spin', (2.2 + Math.random() * 3).toFixed(2) + 's');
                body.style.setProperty('--leaf-size', (13 + Math.random() * 15).toFixed(1) + 'px');
                body.style.opacity = (0.35 + Math.random() * 0.5).toFixed(2);
                leaf.appendChild(body);
                layer.appendChild(leaf);
            }
            host.insertBefore(layer, host.firstChild);
        },

        showDeathQuote() {
            const el = document.createElement('div');
            el.id = 'death-quote';
            const text = document.createElement('div');
            text.className = 'quote-text';
            text.textContent = DEATH_QUOTES[Math.floor(Math.random() * DEATH_QUOTES.length)];
            const rule = document.createElement('div');
            rule.className = 'death-quote-rule';
            el.append(text, rule);
            document.body.appendChild(el);
            return el;
        },

        LOAD_TEXT,

        // Layar pemuatan: judul tahap (font Hookland + titik berayun), bar dengan pelampung, persen, dan tips
        // yang bergiliran. Semua gerakannya animasi CSS, jadi tetap hidup saat thread utama sibuk mengurai model.
        showLoadingView(cover) {
            const el = document.createElement('div');
            el.className = 'game-loading';
            const status = document.createElement('div');
            status.className = 'game-loading-status';
            const label = document.createElement('span');
            const dots = document.createElement('em');
            dots.className = 'game-loading-dots';
            dots.innerHTML = '<i></i><i></i><i></i>';
            status.append(label, dots);
            const bar = document.createElement('div');
            bar.className = 'game-loading-bar';
            const fill = document.createElement('i');
            const bobber = document.createElement('u');
            bobber.className = 'game-loading-bobber';
            fill.appendChild(bobber);
            bar.append(fill, document.createElement('b'));
            const meta = document.createElement('div');
            meta.className = 'game-loading-meta';
            const tip = document.createElement('span');
            tip.className = 'game-loading-tip';
            const percent = document.createElement('span');
            percent.className = 'game-loading-pct';
            meta.append(tip, percent);
            el.append(status, bar, meta);
            cover.append(el);

            let tipIndex = Math.floor(Math.random() * LOAD_TIPS.length);
            const showTip = () => {
                tip.classList.remove('in');
                void tip.offsetWidth; // ulang animasi masuk
                tip.textContent = LOAD_TIPS[tipIndex++ % LOAD_TIPS.length];
                tip.classList.add('in');
            };
            showTip();
            const tipTimer = setInterval(showTip, TIP_MS);
            const setLabel = (text) => {
                if (label.textContent === text) return;
                label.textContent = text;
                status.classList.remove('swap');
                void status.offsetWidth;
                status.classList.add('swap');
            };

            let value = 0;
            let cap = 0;
            const render = () => {
                fill.style.width = value.toFixed(1) + '%';
                percent.textContent = Math.floor(value) + '%';
            };
            // Tahap tanpa angka pasti tetap merayap pelan, tetapi tidak pernah melewati batas tahapnya
            const creep = setInterval(() => {
                if (value < cap) value += (cap - value) * 0.03;
                render();
            }, 100);
            render();
            return {
                phase(text, nextCap) { setLabel(text); cap = nextCap; },
                reach(target) { value = Math.max(value, target); render(); },
                finish() {
                    clearInterval(creep);
                    clearInterval(tipTimer);
                    setLabel(LOAD_TEXT.ready);
                    el.classList.add('done');
                    value = 100;
                    render();
                },
                dispose() { clearInterval(creep); clearInterval(tipTimer); }
            };
        },

        revealCover(cover) {
            cover.classList.add('hide');
            setTimeout(() => cover.remove(), 700);
        },

        // ---------- Gugur & bangkit ----------
        startDeathWatch() {
            this.stopDeathWatch();
            const token = this.token;
            this._deathPoll = setInterval(() => {
                if (token !== this.token) return;
                const flow = window.PandoraStageFlow;
                const dead = typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead;
                if (!dead || this._deathTimer || !flow || flow.isTransitioning) return;
                if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
                this._deathTimer = setTimeout(() => this.respawnAfterDeath(token), RESPAWN_DELAY_MS);
            }, DEATH_POLL_MS);
        },

        stopDeathWatch() {
            clearInterval(this._deathPoll);
            clearTimeout(this._deathTimer);
            this._deathPoll = null;
            this._deathTimer = null;
        },

        async respawnAfterDeath(token) {
            const flow = window.PandoraStageFlow;
            // Timer baru dilepas setelah pemain hidup kembali. Status mati masih true selama
            // fade, jadi melepasnya lebih awal membuat respawn kedua terpicu saat pemain sudah hidup.
            this._respawning = true;
            await flow._fade(true);
            if (token !== this.token) return;
            const quote = this.showDeathQuote();
            this._quoteEl = quote;
            await wait(DEATH_QUOTE_MIN_MS);
            if (token !== this.token) return;
            try {
                flow.respawnInPlace();
            } finally {
                // Quote hilang lebih dulu supaya tidak pernah menimpa permainan yang sudah berjalan
                quote.classList.add('hide');
                await wait(DEATH_QUOTE_FADE_MS);
                quote.remove();
                if (this._quoteEl === quote) this._quoteEl = null;
                if (token === this.token) {
                    await flow._fade(false);
                    this._deathTimer = null;
                    this._respawning = false;
                }
            }
        },

        // ---------- Menu jeda ----------
        pauseActions() {
            if (window.PandoraNet && PandoraNet.inGame && window.PandoraMultiplayer) return PandoraMultiplayer.pauseActions();
            const resume = { label: 'Lanjutkan', primary: true, run: () => SettingsPanel.close() };
            if (window.PANDORA_RUNTIME) {
                const profile = window.PandoraAccountUI ? [{ label: 'Profil', run: () => PandoraAccountUI.openProfile() }] : [];
                return profile.concat([{ label: 'Keluar ke Judul', run: () => this.backToTitle() }, resume]);
            }
            return [{ label: 'Keluar dari Demo', run: () => this.exitDemo() }, resume];
        },

        // Build: kembali ke layar judul di halaman yang sama. Memuat ulang halaman membuat browser
        // keluar dari fullscreen; dunia cukup dibekukan di balik layar judul seperti saat kembali ke lobby.
        backToTitle() {
            if (!window.PandoraTitleScreen || !PandoraTitleScreen.reopen) { location.reload(); return; }
            if (typeof SettingsPanel !== 'undefined' && SettingsPanel.isOpen) {
                SettingsPanel.onClose = null;
                SettingsPanel.close();
            }
            this.token++;
            this.stopDeathWatch();
            this._respawning = false;
            window.PandoraGamePaused = true;
            window.PandoraTimeScale = 1;
            if (window.PandoraSFX && PandoraSFX.silence) PandoraSFX.silence(0.15);
            if (!PandoraTitleScreen.reopen()) location.reload();
        },

        openPause() {
            if (typeof SettingsPanel === 'undefined' || SettingsPanel.isOpen) return;
            if (typeof isPlayMode === 'undefined' || !isPlayMode || this.isStarting) return;
            if (typeof CinematicPlayer !== 'undefined' && CinematicPlayer.active) return;
            // Layar judul / loading masih tampil: stage disiapkan di belakangnya. Menu jeda di sini akan
            // melepas jeda saat ditutup, lalu dunia (burung, suasana) berjalan & berbunyi di balik layar judul.
            if (window.PandoraRenderHold || document.getElementById('game-title-screen')) return;
            // Online: dunia milik bersama tidak bisa dihentikan satu pemain, menu hanya menutupi layar
            const online = !!(window.PandoraNet && PandoraNet.inGame);
            if (!online) window.PandoraGamePaused = true;
            SettingsPanel.actions = this.pauseActions();
            SettingsPanel.onClose = () => { if (!online) window.PandoraGamePaused = false; };
            SettingsPanel.open();
        },

        // Esc ditangani play-mode.js (memanggil openPause); di sini hanya tombol jeda layar sentuh
        bindPauseButton() {
            if (this._pauseBound) return;
            this._pauseBound = true;
            const pauseBtn = document.createElement('button');
            pauseBtn.type = 'button';
            pauseBtn.id = 'btn-game-pause';
            pauseBtn.innerHTML = '<i></i><i></i>';
            pauseBtn.classList.toggle('touch', typeof isTouchDevice === 'function' && isTouchDevice());
            pauseBtn.addEventListener('click', () => {
                // klik hantu: tas / roda baru saja ditutup oleh sentuhan yang sama di posisi tombol ini
                if (document.body.classList.contains('fish-bag-open') || document.body.classList.contains('gear-wheel-open')) return;
                if (performance.now() - (window.PandoraOverlayClosedAt || 0) < 500) return;
                this.openPause();
            });
            document.body.appendChild(pauseBtn);
        },

        // Build: dipanggil sekali saat permainan terlihat
        beginRuntime() {
            this.token++;
            this.startDeathWatch();
            this.bindPauseButton();
        },

        // ---------- Play Demo Studio ----------
        demoCharacterId() {
            const selPlayerHero = document.getElementById('select-player-hero-folder');
            return window._pendingStageCharacter || (selPlayerHero && selPlayerHero.value)
                || window.currentFoxSpeciesKey || 'red';
        },

        async loadCharacterAssets(id) {
            const registry = window.PandoraHeroRegistry;
            if (registry && registry.sync) await registry.sync().catch(() => {});
            const manager = registry && registry.getAssetManager ? registry.getAssetManager(id) : null;
            const loads = [manager && manager.load ? manager.load() : null];
            [window.GeneralTakingAssetManager, window.GeneralDeadAssetManager, window.GeneralBlockAssetManager]
                .forEach(m => loads.push(m && m.load ? m.load() : null));
            await Promise.all(loads.map(p => Promise.resolve(p).catch(() => {})));
        },

        // Sama seperti tombol "Mulai" di build: layar gelap + bar pemuatan sampai seluruh model stage
        // termuat dan shader terkompilasi, baru permainan terlihat.
        // Studio: Play Demo memakai tema UI game yang sama dengan build (config/project.json titleTheme),
        // supaya tas, toko, lobby & pengaturan bisa dicek tanpa mengekspor. Editor sendiri tetap bergaya Studio.
        applyGameTheme(on) {
            if (window.PANDORA_RUNTIME) return;
            const P = window.ProjectPanel && ProjectPanel.project;
            document.body.classList.toggle('theme-wood', !!on && !!P && P.titleTheme === 'wood');
        },

        async startDemo() {
            if (window.PANDORA_RUNTIME || this.isStarting || (typeof isPlayMode !== 'undefined' && isPlayMode)) return;
            window.PandoraChosenCharacter = null; // Demo Map memakai karakter pilihan toolbar Studio
            this.isStarting = true;
            this.applyGameTheme(true);
            const token = ++this.token;

            const cover = document.createElement('div');
            cover.id = 'game-cover';
            cover.className = 'demo-cover';
            document.body.appendChild(cover);
            const loading = this.showLoadingView(cover);
            window.PandoraGamePaused = true;
            window.PandoraRenderHold = true;

            let ok = false;
            try {
                loading.phase(LOAD_TEXT.character, 38);
                await this.loadCharacterAssets(this.demoCharacterId());
                if (token !== this.token) return;
                loading.reach(40);

                loading.phase(LOAD_TEXT.world, 58);
                // Studio: stage awal = map yang sedang dibuka. Pickup & energi penuh di awal sesi,
                // setelah itu aturan build berlaku (yang sudah diambil tidak kembali saat bangkit).
                if (window.itemBoxManagerInstance && itemBoxManagerInstance.collectedKeys) itemBoxManagerInstance.collectedKeys.clear();
                if (window.PandoraFishing && PandoraFishing.resetProgress) PandoraFishing.resetProgress(); // koleksi & tas ikan kosong tiap mulai game
                startPlayMode();
                this.isDemo = true;
                loading.reach(60);

                loading.phase(LOAD_TEXT.spawn, 98);
                await PandoraStageFlow.prepareStage(progress => loading.reach(60 + progress * 38));
                if (token !== this.token) return;
                // Pastikan karakter utama tetap di dalam scene & terlihat setelah seluruh warmup selesai
                if (window.CinematicWorld && CinematicWorld.hidden) CinematicWorld.restore();
                if (typeof wolfCharacter !== 'undefined' && wolfCharacter && wolfCharacter.root) {
                    if (wolfCharacter.root.parent !== scene) scene.add(wolfCharacter.root);
                    wolfCharacter.root.visible = true;
                    if (wolfCharacter.modelMesh) wolfCharacter.modelMesh.visible = true;
                }
                ok = true;
            } catch (err) {
                console.error('[Demo] Gagal menyiapkan Play Demo:', err);
            } finally {
                window.PandoraGamePaused = false;
                window.PandoraRenderHold = false;
                this.isStarting = false;
            }

            if (!ok) {
                loading.dispose();
                cover.remove();
                if (token === this.token && typeof isPlayMode !== 'undefined' && isPlayMode) stopPlayMode();
                return;
            }
            loading.finish();
            await wait(200);
            this.revealCover(cover);
            if (token !== this.token) return;
            this.startDeathWatch();
            this.bindPauseButton();
        },

        // Studio: jalankan demo penuh dari awal (Splash Studio → Home Screen → Pilih Karakter/Map/Lobby → Gameplay) layaknya hasil build
        // opts.skipSplash: kembali ke layar utama dari permainan online (tanpa logo studio lagi)
        async startFullDemo(opts) {
            const skipSplash = !!(opts && opts.skipSplash);
            if (window.PANDORA_RUNTIME || this.isStarting || (typeof isPlayMode !== 'undefined' && isPlayMode)) return;
            if (!window.PandoraTitleScreen || typeof PandoraTitleScreen.show !== 'function') {
                return this.startDemo();
            }
            this.isStarting = true;
            const token = ++this.token;

            let project = (window.ProjectPanel && ProjectPanel.project) ? Object.assign({}, ProjectPanel.project) : null;
            if (!project) {
                try {
                    const res = await fetch('api/project.php');
                    if (res.ok) {
                        const json = await res.json();
                        project = json && (json.project || json);
                    }
                } catch (_) {}
            }
            if (!project) {
                try {
                    const res = await fetch('config/project.json');
                    if (res.ok) project = await res.json();
                } catch (_) {}
            }
            project = Object.assign({ name: 'Pandora Game', titleTheme: 'wood' }, project || {});

            // Kumpulkan daftar map yang tersedia & daftar karakter per map seperti hasil Generate Game
            let maps = [];
            try {
                if (typeof MapStorageAPI !== 'undefined' && MapStorageAPI.fetchMapsList) {
                    maps = (await MapStorageAPI.fetchMapsList()) || [];
                }
            } catch (_) {}
            if (window.PandoraHeroRegistry && PandoraHeroRegistry.sync) {
                await PandoraHeroRegistry.sync().catch(() => {});
            }

            const startId = project.startStageId || (typeof currentActiveMapId !== 'undefined' && currentActiveMapId) || (maps[0] && maps[0].id) || null;
            const rawPlayable = (Array.isArray(project.playableStages) && project.playableStages.length)
                ? project.playableStages.slice()
                : (startId ? [startId] : []);
            if (startId && !rawPlayable.includes(startId)) rawPlayable.unshift(startId);

            const stageObjOf = (id) => {
                const m = maps.find(item => item && item.id === id);
                if (m) {
                    const defChar = m.character || 'fisher';
                    const chars = (Array.isArray(m.playableCharacters) && m.playableCharacters.length) ? m.playableCharacters.slice() : [defChar];
                    if (defChar && !chars.includes(defChar)) chars.unshift(defChar);
                    return { id: m.id, name: m.name || m.id, player: defChar, characters: chars, size: m.mapSize || 0, preview: m.previewImage || '' };
                }
                if (typeof currentActiveMapId !== 'undefined' && id === currentActiveMapId) {
                    const defChar = this.demoCharacterId();
                    const chars = (Array.isArray(window.currentStagePlayableCharacters) && window.currentStagePlayableCharacters.length)
                        ? window.currentStagePlayableCharacters.slice() : [defChar];
                    return { id, name: (typeof currentActiveMapName !== 'undefined' && currentActiveMapName) || id, player: defChar, characters: chars };
                }
                return null;
            };
            let playableStages = rawPlayable.map(stageObjOf).filter(Boolean);
            if (!playableStages.length) {
                const curId = (typeof currentActiveMapId !== 'undefined' && currentActiveMapId) || '__current__';
                const defChar = this.demoCharacterId();
                const chars = (Array.isArray(window.currentStagePlayableCharacters) && window.currentStagePlayableCharacters.length)
                    ? window.currentStagePlayableCharacters.slice() : [defChar];
                playableStages = [{ id: curId, name: (typeof currentActiveMapName !== 'undefined' && currentActiveMapName) || 'Map Aktif', player: defChar, characters: chars }];
            }

            if (token !== this.token) { this.isStarting = false; return; }

            // Terapkan tema build & jeda render editor selama Splash / Home Screen tampil
            document.body.classList.toggle('theme-wood', project.titleTheme === 'wood');
            window.PandoraGamePaused = true;
            window.PandoraRenderHold = true;
            this.isStarting = false;

            // 1. Splash Logo Studio (sama persis dengan build)
            const oldSplash = document.getElementById('game-splash');
            if (oldSplash) oldSplash.remove();
            if (!skipSplash) {
                const splash = document.createElement('div');
                splash.id = 'game-splash';
                // logo studio lalu logo game (mis. Hookland) — logo game tidak lagi tampil di layar utama
                const addLogo = (src, cls, alt) => {
                    const img = document.createElement('img');
                    img.src = src;
                    img.alt = alt;
                    img.className = cls;
                    img.draggable = false;
                    splash.appendChild(img);
                };
                if (project.studioLogo) {
                    splash.classList.add('has-logo');
                    addLogo(project.studioLogo, 'splash-studio', 'Pandora Studio');
                    if (project.titleLogo) {
                        splash.classList.add('has-game-logo');
                        addLogo(project.titleLogo, 'splash-game', project.name || '');
                    }
                } else {
                    const sp = document.createElement('span');
                    sp.textContent = (project.name || 'PANDORA').toUpperCase();
                    splash.appendChild(sp);
                }
                document.body.appendChild(splash);
                // aset lobby (karakter, preview map, background) dimuat selama logo tampil; splash ditahan sampai siap
                if (window.PandoraSplashPreload) {
                    let stored = '';
                    try { stored = localStorage.getItem('pandora_chosen_char') || ''; } catch (_) {}
                    const chars = [stored];
                    playableStages.forEach(st => (st.characters && st.characters.length ? st.characters : [st.player]).forEach(id => chars.push(id)));
                    PandoraSplashPreload.start(splash, {
                        chars,
                        images: playableStages.map(st => st.preview).concat(project.titleBackground || '')
                    });
                }
            }

            // 2. Home Screen (dengan tombol ‹ Editor di pojok kiri atas untuk keluar kembali ke Studio)
            const oldTitle = document.getElementById('game-title-screen');
            if (oldTitle) oldTitle.remove();

            PandoraTitleScreen.show(project, playableStages, async (stageId, chosenCharId) => {
                if (token !== this.token) return;
                this.isStarting = true;
                const cover = document.createElement('div');
                cover.id = 'game-cover';
                cover.className = 'demo-cover';
                document.body.appendChild(cover);
                const loading = this.showLoadingView(cover);
                window.PandoraGamePaused = true;
                window.PandoraRenderHold = true;

                let ok = false;
                try {
                    const targetStage = playableStages.find(s => s.id === stageId) || playableStages[0];
                    const targetChar = chosenCharId || (targetStage && targetStage.player) || this.demoCharacterId();
                    window.PandoraChosenCharacter = targetChar;

                    loading.phase(LOAD_TEXT.character, 38);
                    await this.loadCharacterAssets(targetChar);
                    if (token !== this.token) return;
                    loading.reach(40);

                    loading.phase(LOAD_TEXT.world, 58);
                    if (window.itemBoxManagerInstance && itemBoxManagerInstance.collectedKeys) itemBoxManagerInstance.collectedKeys.clear();
                    if (window.PandoraFishing && PandoraFishing.resetProgress) PandoraFishing.resetProgress();

                    const curOpenId = (typeof currentActiveMapId !== 'undefined') ? currentActiveMapId : null;
                    const needLoadStage = stageId && stageId !== '__current__' && stageId !== curOpenId;
                    if (needLoadStage && window.PandoraStageFlow && PandoraStageFlow.enterStage) {
                        PandoraStageFlow.rememberStudioStage();
                        ok = await PandoraStageFlow.enterStage(stageId);
                    } else {
                        startPlayMode();
                        ok = true;
                    }
                    if (!ok || token !== this.token) return;
                    this.isDemo = true;
                    loading.reach(60);

                    loading.phase(LOAD_TEXT.spawn, 98);
                    await PandoraStageFlow.prepareStage(progress => loading.reach(60 + progress * 38));
                    if (token !== this.token) return;
                    if (window.CinematicWorld && CinematicWorld.hidden) CinematicWorld.restore();
                    if (typeof wolfCharacter !== 'undefined' && wolfCharacter && wolfCharacter.root) {
                        if (wolfCharacter.root.parent !== scene) scene.add(wolfCharacter.root);
                        wolfCharacter.root.visible = true;
                        if (wolfCharacter.modelMesh) wolfCharacter.modelMesh.visible = true;
                    }
                } catch (err) {
                    console.error('[FullDemo] Gagal memulai Play Demo penuh:', err);
                    ok = false;
                } finally {
                    window.PandoraGamePaused = false;
                    window.PandoraRenderHold = false;
                    this.isStarting = false;
                }

                if (!ok) {
                    loading.dispose();
                    cover.remove();
                    this.onDemoEnded();
                    return;
                }
                loading.finish();
                await wait(200);
                this.revealCover(cover);
                if (token !== this.token) return;
                this.startDeathWatch();
                this.bindPauseButton();
            }, {
                onExit: () => {
                    const sp = document.getElementById('game-splash');
                    if (sp) sp.remove();
                    this.onDemoEnded();
                }
            });
        },

        exitDemo() {
            if (typeof SettingsPanel !== 'undefined' && SettingsPanel.isOpen) {
                SettingsPanel.onClose = null;
                SettingsPanel.close();
            }
            window.PandoraGamePaused = false;
            if (typeof isPlayMode !== 'undefined' && isPlayMode) stopPlayMode();
            else this.onDemoEnded();
        },

        // Dipanggil stopPlayMode (Studio) sebelum apa pun direset, kecuali saat pindah stage / bangkit
        onDemoEnded() {
            if (window.PANDORA_RUNTIME) return;
            if (window.PandoraMultiplayer) PandoraMultiplayer.onDemoStopped();
            this.isDemo = false;
            this.applyGameTheme(false);
            this.token++;
            this.stopDeathWatch();
            this._respawning = false;
            window.PandoraGamePaused = false;
            window.PandoraRenderHold = false;
            window.PandoraTimeScale = 1;
            window.PandoraChosenCharacter = null;
            if (window.PandoraSplashPreload) PandoraSplashPreload.cancel();
            if (this._quoteEl) { this._quoteEl.remove(); this._quoteEl = null; }
            const splash = document.getElementById('game-splash');
            if (splash) splash.remove();
            const title = document.getElementById('game-title-screen');
            if (title) title.remove();
            const cover = document.querySelector('#game-cover.demo-cover');
            if (cover) cover.remove();
            const flow = window.PandoraStageFlow;
            if (flow && flow._fadeEl && flow._fadeEl.classList.contains('active')) flow._fade(false);
        }
    };

    window.PandoraGameSession = PandoraGameSession;

    // Background layar judul (gambar dari panel Project): sisi kiri digelapkan supaya judul & menu tetap terbaca.
    // Dipakai layar judul build (js/runtime/game-runtime.js) dan pratinjau di panel Project.
    window.PandoraTitleBackdrop = {
        shade(dim) {
            const d = Math.max(0, Math.min(0.9, dim));
            return `linear-gradient(90deg, rgba(4,4,6,${d.toFixed(2)}) 0%, rgba(4,4,6,${(d * 0.55).toFixed(2)}) 45%, rgba(4,4,6,${(d * 0.12).toFixed(2)}) 100%)`;
        },
        apply(el, project) {
            if (!el || !project || !project.titleBackground) return false;
            const dim = (project.titleBackgroundDim === undefined ? 45 : project.titleBackgroundDim) / 100;
            // gaya kayu: logo & menu di tengah, jadi bayangannya merata (bukan gelap di kiri)
            const shade = el.classList.contains('title-wood')
                ? `radial-gradient(75% 70% at 50% 45%, rgba(4,4,6,${(dim * 0.35).toFixed(2)}), rgba(4,4,6,${dim.toFixed(2)}))`
                : this.shade(dim);
            el.style.backgroundImage = `${shade}, url("${project.titleBackground}")`;
            el.style.backgroundSize = 'cover, cover';
            el.style.backgroundPosition = `center, ${project.titleBackgroundPos || 'center'}`;
            el.style.backgroundRepeat = 'no-repeat';
            el.classList.add('has-backdrop');
            return true;
        }
    };
})();
