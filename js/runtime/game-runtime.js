/* =========================================================
   GAME RUNTIME (hanya dimuat oleh build hasil Generate Game)
   Membaca data/project.json, memuat aset bertahap per stage,
   menampilkan layar judul, lalu menjalankan stage awal.
   ========================================================= */
(function () {
    const DOWNLOAD_CONCURRENCY = 6;
    const BACKGROUND_DOWNLOAD_PAUSE_MS = 400;
    // Gugur/bangkit, menu jeda, dan layar pemuatan ada di js/core/game-session.js (dipakai juga Play Demo Studio)
    const Session = window.PandoraGameSession;

    // Karakter ditentukan tiap stage, jadi tombol ganti karakter 2-9 dimatikan. Tombol 1 tetap diteruskan:
    // dipakai untuk mengeluarkan / menyimpan pancing (fishing-system.js); ganti karakter di play-mode.js
    // sudah dimatikan sendiri saat aturan game aktif.
    window.addEventListener('keydown', (e) => {
        if (/^[2-9]$/.test(e.key)) e.stopImmediatePropagation();
    }, true);
    window.addEventListener('contextmenu', (e) => e.preventDefault());

    // Layar judul (gaya klasik / kayu) ada di js/runtime/title-screen.js

    // ---------- Pemuatan bertahap ----------
    const StageLoader = {
        project: null,

        characterFiles(id) {
            const meta = PandoraHeroRegistry.characters.find(c => c.id === id);
            if (!meta) return [];
            return (meta.files || []).map(f => (meta.basePath || ('hero/' + id + '/')) + f);
        },

        generalFiles() {
            const general = PandoraHeroRegistry.general || {};
            return (general.files || []).map(f => (general.basePath || 'hero/general/') + f);
        },

        // Hanya unduh ke cache, tanpa mengurai: tidak mengganggu frame
        async download(urls, onProgress, concurrency = DOWNLOAD_CONCURRENCY, pauseMs = 0) {
            const queue = Array.from(new Set(urls));
            const total = queue.length;
            let done = 0;
            const worker = async () => {
                while (queue.length > 0) {
                    const url = queue.shift();
                    try { await PandoraAssetCache.getAssetBuffer(url); } catch (err) { /* file opsional */ }
                    done++;
                    if (onProgress) onProgress(done / total);
                    if (pauseMs > 0) await new Promise(resolve => setTimeout(resolve, pauseMs));
                }
            };
            await Promise.all(Array.from({ length: concurrency }, worker));
        },

        loadCharacter(id) {
            const manager = PandoraHeroRegistry.getAssetManager(id);
            return (manager && manager.load) ? manager.load().catch(() => {}) : Promise.resolve();
        },

        // Tahap 1, sudah berjalan sejak halaman terbuka: karakter pemain awal + sumber animasi (fisher & red)
        async essentials(stage, onProgress) {
            await PandoraHeroRegistry.sync();
            const files = this.characterFiles(stage.player).concat(this.generalFiles());
            if (this.project.fisherDonor) files.push(...this.characterFiles(this.project.fisherDonor));
            if (this.project.animationDonor) files.push(...this.characterFiles(this.project.animationDonor));
            await this.download(files, p => onProgress(p * 0.75));
            await this.loadCharacter(stage.player);
            onProgress(1);
        },

        // Tahap 2, di balik menu judul: mengurai FBX menghentikan frame, jadi semua milik stage ini
        // harus selesai sebelum permainan terlihat
        async stageAssets(stage) {
            for (const id of stage.others) await this.loadCharacter(id);
            for (const manager of [window.GeneralTakingAssetManager, window.GeneralDeadAssetManager, window.GeneralBlockAssetManager]) {
                if (manager && manager.load) await manager.load();
            }
        },

        // Tahap 3, saat permainan berjalan / di layar judul: unduh karakter opsional & stage lain ke cache
        async laterStages(stage) {
            const later = [];
            if (Array.isArray(stage.characters)) {
                stage.characters.forEach(id => {
                    if (id && id !== stage.player) later.push(...this.characterFiles(id));
                });
            }
            this.project.stages.forEach(s => {
                if (s.id === stage.id) return;
                const extra = Array.isArray(s.characters) ? s.characters : [];
                [s.player].concat(extra, s.others).forEach(id => later.push(...this.characterFiles(id)));
            });
            // Menyimpan file besar ke cache berjalan di thread utama, jadi jangan menumpuk saat bermain
            await this.download(later, null, 1, BACKGROUND_DOWNLOAD_PAUSE_MS);
            await this.laterMaps(stage);
        },

        // Tahap 4: data map & model impor milik map lain, agar pindah map tidak menunggu unduhan
        async laterMaps(stage) {
            // pemain yang menyalakan hemat data tidak diunduhi map yang belum tentu dimainkan
            if (navigator.connection && navigator.connection.saveData) return;
            const playable = this.project.playableStages || [];
            for (const s of this.project.stages) {
                if (s.id === stage.id || (playable.length && !playable.includes(s.id))) continue;
                try {
                    const res = await fetch('data/maps/' + encodeURIComponent(s.id) + '.json');
                    if (!res.ok) continue;
                    // cukup cari nama filenya: mengurai JSON belasan MB akan membuat permainan tersendat
                    const text = (await res.text()).split('\\/').join('/');
                    const models = new Set(text.match(/assets\/(?:imported|attachments)\/[^"\\]+?\.glb/g) || []);
                    await this.download([...models], null, 1, BACKGROUND_DOWNLOAD_PAUSE_MS);
                } catch (err) { /* opsional: diunduh saat map dibuka */ }
            }
        }
    };

    async function boot() {
        const res = await fetch('data/project.json');
        const project = await res.json();
        document.title = project.name;
        StageLoader.project = project;

        const splash = document.getElementById('game-splash');
        // animasi logo di dalam splash juga memicu animationend (menggelembung): hanya pudar splash itu sendiri yang menghapusnya
        if (splash) splash.addEventListener('animationend', (e) => { if (e.target === splash) splash.remove(); });
        const startStage0 = project.stages.find(s => s.id === project.startStageId) || project.stages[0];
        const playable0 = (Array.isArray(project.playableStages) && project.playableStages.length ? project.playableStages : [startStage0.id])
            .map(id => project.stages.find(s => s.id === id)).filter(Boolean);
        window.PandoraRuntime = { project };   // Client ID Google sudah diperlukan pilihan masuk di splash
        // aset lobby dimuat selama logo tampil; lobby baru masuk setelah semuanya siap
        if (splash && window.PandoraSplashPreload) {
            let stored = '';
            try { stored = localStorage.getItem('pandora_chosen_char') || ''; } catch (_) {}
            const chars = [stored];
            playable0.forEach(st => (Array.isArray(st.characters) && st.characters.length ? st.characters : [st.player]).forEach(id => chars.push(id)));
            PandoraSplashPreload.start(splash, {
                chars,
                images: playable0.map(st => st.preview).concat(project.titleBackground || '')
            });
        }
        const cover = document.getElementById('game-cover');
        const startStage = project.stages.find(s => s.id === project.startStageId) || project.stages[0];
        // pilihan map di menu Mulai & lobby online (build lama tanpa daftar ini: hanya stage awal)
        const playable = (Array.isArray(project.playableStages) && project.playableStages.length ? project.playableStages : [startStage.id])
            .map(id => project.stages.find(s => s.id === id)).filter(Boolean);

        // Menu judul langsung tampil dan seluruh stage disiapkan di belakangnya, jadi "Mulai" hanya
        // menunggu sisa yang belum selesai; pemain yang berlama-lama di menu langsung masuk.
        let loadingView = null;
        const T = Session.LOAD_TEXT;
        const loadState = { label: T.character, cap: 38, value: 0 };
        const setPhase = (label, cap) => {
            loadState.label = label;
            loadState.cap = cap;
            if (loadingView) loadingView.phase(label, cap);
        };
        const reach = (value) => {
            loadState.value = Math.max(loadState.value, value);
            if (loadingView) loadingView.reach(value);
        };

        window.PandoraGamePaused = true;
        window.PandoraRenderHold = true;

        // Tampilkan layar judul terlebih dulu agar siap seketika begitu logo studio memudar (tanpa jeda hitam),
        // lalu jalankan preloading stage di latar pada tick berikutnya.
        let stagePrepared = null;
        const startPreload = () => {
            const essentialsReady = StageLoader.essentials(startStage, progress => reach(progress * 40));
            const stageAssetsReady = essentialsReady.then(() => {
                reach(40);
                setPhase(T.gear, 58);
                return StageLoader.stageAssets(startStage);
            });
            stagePrepared = stageAssetsReady.then(async () => {
                reach(60);
                setPhase(T.world, 80);
                const ok = await PandoraStageFlow.enterStage(project.startStageId);
                if (!ok) return false;
                reach(80);
                setPhase(T.spawn, 98);
                await PandoraStageFlow.prepareStage(progress => reach(80 + progress * 18));
                return true;
            });
            window.PandoraRuntime = { project, stagePrepared, playable };
            stageAssetsReady.then(() => StageLoader.laterStages(startStage));
        };
        startPreload();

        let played = false;
        PandoraTitleScreen.show(project, playable, async (stageId, chosenCharId) => {
            // Layar utama bisa dibuka lagi setelah bermain online: lapisan pemuatan lama sudah dilepas
            let cv = cover && cover.isConnected ? cover : document.getElementById('game-cover');
            if (!cv) {
                cv = document.createElement('div');
                cv.id = 'game-cover';
                cv.className = 'demo-cover';
                document.body.appendChild(cv);
            }
            cv.classList.remove('hide');
            const replay = played;
            played = true;
            window.PandoraGamePaused = true;
            window.PandoraRenderHold = true;
            loadingView = Session.showLoadingView(cv);
            loadingView.reach(loadState.value);
            loadingView.phase(loadState.label, loadState.cap);
            const chosen = project.stages.find(s => s.id === stageId) || startStage;
            const targetChar = chosenCharId || (chosen && chosen.player) || null;
            window.PandoraChosenCharacter = targetChar;

            let ok = await stagePrepared;
            if (ok && targetChar) {
                const mgr = window.PandoraHeroRegistry && PandoraHeroRegistry.getAssetManager(targetChar);
                if (mgr && !mgr.isLoaded) {
                    loadingView.phase(T.character, 50);
                    await StageLoader.loadCharacter(targetChar);
                }
            }
            // map lain dipilih: stage awal sudah disiapkan di balik menu, lalu pindah ke map pilihan
            if (replay && window.itemBoxManagerInstance && itemBoxManagerInstance.collectedKeys) itemBoxManagerInstance.collectedKeys.clear();
            if (ok && chosen && chosen.id !== (replay ? window.currentStageId : project.startStageId)) {
                loadingView.phase(T.character, 40);
                await StageLoader.loadCharacter(targetChar || chosen.player);
                await StageLoader.stageAssets(chosen);
                loadingView.reach(60);
                loadingView.phase(T.world, 80);
                ok = await PandoraStageFlow.enterStage(chosen.id);
                if (ok) {
                    loadingView.reach(80);
                    loadingView.phase(T.spawn, 98);
                    await PandoraStageFlow.prepareStage(progress => loadingView.reach(80 + progress * 18));
                }
            } else if (ok && (replay || (targetChar && window.currentFoxSpeciesKey !== targetChar))) {
                // Stage awal sama, tapi pemain memilih karakter berbeda sebelum main -> bangkitkan dengan karakter pilihan
                loadingView.phase(T.spawn, 92);
                PandoraStageFlow.respawnInPlace();
                await PandoraStageFlow.prepareStage(progress => loadingView.reach(80 + progress * 18));
            }
            window.PandoraGamePaused = false;
            window.PandoraRenderHold = false;
            if (!ok) {
                document.body.insertAdjacentHTML('beforeend', '<div id="game-title-screen"><h1>Stage awal tidak ditemukan</h1></div>');
                return;
            }
            loadingView.finish();
            await new Promise(resolve => setTimeout(resolve, 200));
            Session.revealCover(cv);
            Session.beginRuntime();
        }, project);
    }

    // Safari iOS mengabaikan user-scalable: cubit dan ketuk dua kali harus dicegah sendiri
    ['gesturestart', 'gesturechange', 'gestureend'].forEach((name) => {
        document.addEventListener(name, event => event.preventDefault(), { passive: false });
    });
    // Audio di ponsel baru boleh berbunyi setelah sentuhan pertama
    const unlockAudio = () => {
        if (typeof foxSoundFX !== 'undefined' && foxSoundFX.init) {
            foxSoundFX.init();
            if (foxSoundFX.ctx && foxSoundFX.ctx.state === 'suspended') foxSoundFX.ctx.resume();
        }
    };
    document.addEventListener('touchend', unlockAudio, { once: true });
    // Ponsel bisa mencabut konteks WebGL saat memori penuh atau tab ditinggal: muat ulang saat pulih
    renderer.domElement.addEventListener('webglcontextlost', event => event.preventDefault());
    renderer.domElement.addEventListener('webglcontextrestored', () => location.reload());

    // Jalankan boot segera setelah DOM siap (jangan menunggu window.load agar tidak tertinggal dari animasi splash logo studio)
    if (document.readyState !== 'loading') boot();
    else document.addEventListener('DOMContentLoaded', boot, { once: true });
})();
