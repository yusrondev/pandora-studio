/* =========================================================
   LANJUTKAN PERMAINAN ONLINE
   Refresh, tab tertutup, atau sinyal hilang tidak mengeluarkan pemain dari room:
   - kursi (kode room + kunci rahasia dari relay) dan keadaan pemain disimpan di perangkat;
   - saat game dibuka lagi, pemain otomatis masuk ke room & permainan yang sama;
   - "Keluar Room" menghapus simpanan ini, jadi tidak ada sambung ulang.
   Kursi disimpan relay beberapa menit (REJOIN_SEC di runtime/multiplayer/server.js).
   ========================================================= */
(function () {
    const Net = window.PandoraNet;
    if (!Net) return;
    const KEY = 'pandora.mp.resume';
    const KEEP_MS = 10 * 60 * 1000;     // lebih lama dari kursi di relay, supaya "room sudah berakhir" sempat disampaikan
    const ALIVE_MS = 6000;              // tab lain yang masih menulis simpanan = masih bermain, jangan diambil alih
    const SAVE_MS = 1000;

    const read = (store) => { try { return JSON.parse(window[store].getItem(KEY)) || null; } catch (_) { return null; } };
    const write = (store, value) => {
        try {
            if (value) window[store].setItem(KEY, JSON.stringify(value));
            else window[store].removeItem(KEY);
        } catch (_) { /* penyimpanan tidak tersedia */ }
    };
    const toast = (message, type) => {
        const sink = window.PandoraNotice || (typeof PandoraToast !== 'undefined' ? PandoraToast : null);
        if (sink) sink.show(message, type);
    };
    const fish = () => window.PandoraFishing;
    const account = () => window.PandoraAccount;
    const myUid = () => { const A = account(); return A && A.isUser() ? A.user.id : null; };
    const r3 = v => Math.round(v * 1000) / 1000;

    // simpanan tab ini (bertahan saat refresh), atau yang terbaru dari tab yang sudah tidak aktif
    function findRecord() {
        const now = Date.now();
        const usable = r => r && r.code && r.key && r.game === Net.gameKey() && now - r.at < KEEP_MS;
        const own = read('sessionStorage');
        if (usable(own)) return own;
        return Object.values(read('localStorage') || {})
            .filter(r => usable(r) && (r.released || now - r.at > ALIVE_MS))
            .sort((a, b) => b.at - a.at)[0] || null;
    }

    function store(record) {
        write('sessionStorage', record);
        const all = read('localStorage') || {};
        Object.keys(all).forEach(k => { if (Date.now() - all[k].at >= KEEP_MS) delete all[k]; });
        all[record.key] = record;
        write('localStorage', all);
    }

    function erase(key, onlyThisTab) {
        const own = read('sessionStorage');
        if (own && own.key === key) write('sessionStorage', null);
        if (onlyThisTab) return;
        const all = read('localStorage') || {};
        delete all[key];
        write('localStorage', Object.keys(all).length ? all : null);
    }

    const Resume = {
        pending: null,      // simpanan yang sedang dipulihkan saat halaman baru dibuka
        data: null,         // keadaan terakhir pemain selama bermain
        overlay: null,
        banner: null,

        // ---------- simpan ----------
        // Dunia sudah siap dan pemain benar-benar bermain; selain itu keadaan lama dipertahankan
        playing() {
            const M = window.PandoraMultiplayer;
            const flow = window.PandoraStageFlow;
            return !!(Net.inGame && Net.room && M && !M.starting && !(flow && flow.isTransitioning)
                && typeof isPlayMode !== 'undefined' && isPlayMode && window.wolfCharacter && wolfCharacter.root);
        },

        snapshot() {
            const p = wolfCharacter.root.position;
            const F = fish();
            const H = typeof PlayerHealthState !== 'undefined' ? PlayerHealthState : null;
            const boxes = window.itemBoxManagerInstance && itemBoxManagerInstance.collectedKeys;
            const Cook = window.PandoraFishCook, Drop = window.PandoraFishDrop;
            const marker = window.PandoraMarkers && PandoraMarkers.mine();
            const V = window.PandoraVoice;
            return {
                match: Net.match,
                stage: window.currentStageId || null,
                pos: [r3(p.x), r3(p.y), r3(p.z), r3(wolfCharacter.root.rotation.y)],
                hp: H ? H.current : null,
                dead: !!(H && H.isDead),
                uid: myUid(),
                creel: F ? F.creel : null,
                rodId: F ? F.rodId : null,
                rodOut: !!(F && F.state && F.state !== 'none' && F.state !== 'unequip'),
                boxes: boxes ? Array.from(boxes) : [],
                marker: marker || null,
                camps: Cook && Cook.camps ? Cook.camps.filter(c => c.owner === 'local' && !c.dissolving).map(c => Cook.campPayload(c)) : [],
                drops: Drop ? Array.from(Drop.items.values()).filter(d => d.mode === 'land').map(d => ({
                    did: d.id, sp: d.sp, cm: d.cm, kg: d.kg, x: r3(d.x), y: r3(d.y), z: r3(d.z),
                    yaw: r3(d.yaw), seed: d.rng, st: d.st, mode: 'land', ck: d.ck != null ? d.ck : undefined
                })) : [],
                voice: !!(V && V.on)
            };
        },

        save(released) {
            if (!Net.seat || this.pending) return;
            const connected = Net.status === 'online' && !Net.resuming;
            if (connected && this.playing()) this.data = this.snapshot();
            else if (connected && !Net.inGame) this.data = null;
            store({ code: Net.seat.code, key: Net.seat.key, game: Net.gameKey(), at: Date.now(), released: !!released, data: this.data });
        },

        // ---------- pulihkan ----------
        // sebelum dunia dibangun: benda yang sudah diambil tidak boleh muncul lagi
        beforeWorld(data) {
            const boxes = window.itemBoxManagerInstance && itemBoxManagerInstance.collectedKeys;
            if (boxes) (data.boxes || []).forEach(k => boxes.add(k));
            this.restoreInventory(data);
        },

        restoreInventory(data) {
            const F = fish();
            if (!F || !data.creel || data.uid !== myUid()) return;
            const A = account();
            // Pemain login: koin & peralatan dari akun (bisa lebih baru), isi tas ikan dari simpanan perangkat
            const bag = data.creel;
            F.creel = F.normCreel(A && A.isUser() ? Object.assign({}, A.wallet(), { items: bag.items, count: bag.count, show: bag.show }) : bag);
            F.creelLoaded = true;
            const rod = data.rodId && F.ownsRod(data.rodId) ? data.rodId : 'bambu';
            F.rodId = rod;
            F.tackleId = F.baitFor(rod);
            if (F.built) { F.rebuildRod(); F.rebuildHook(); }
            if (A) A._lastCount = F.creel.count;      // isi tas lama bukan tangkapan baru
            F.saveCreel();
            if (F.hud) F.updateCreelBadge();
        },

        afterWorld(data) {
            const sameStage = (data.stage || null) === (window.currentStageId || null);
            // gugur saat terputus: bangkit seperti biasa di titik awal
            if (sameStage && !data.dead && data.pos && window.wolfCharacter && wolfCharacter.root) {
                const [x, y, z, r] = data.pos;
                wolfCharacter.root.position.set(x, y, z);
                wolfCharacter.root.rotation.y = r;
                wolfCharacter.root.updateMatrixWorld(true);
                if (typeof PlayerHealthState !== 'undefined' && data.hp > 0) {
                    PlayerHealthState.current = Math.min(PlayerHealthState.max, data.hp);
                    PlayerHealthState.updateHUD();
                }
            }
            if (data.marker && window.PandoraMarkers) {
                PandoraMarkers.list.set(Net.myId, data.marker);
                PandoraMarkers.ver++;
                PandoraMarkers.broadcast();
            }
            if (!sameStage) return;
            const Cook = window.PandoraFishCook;
            if (Cook) (data.camps || []).forEach(c => Cook.queueCamp({ id: c.cid, x: c.x, y: c.y, z: c.z, ry: c.ry, f: c.f, owner: 'local' }));
            // ikan di tanah: bila ada pemain lain, daftarnya diminta dari host (yang tersimpan bisa sudah dipungut)
            if (window.PandoraFishDrop && Net.room && Net.room.players.length === 1) (data.drops || []).forEach(d => PandoraFishDrop.spawn(d));
            this.afterStart = data;
        },

        // setelah permainan terlihat: pegang joran & gabung voice lagi
        finishRestore() {
            const data = this.afterStart;
            const M = window.PandoraMultiplayer;
            if (!data || !M || M.starting) return;
            this.afterStart = null;
            if (data.rodOut && fish()) fish().equip(data.rodId);
            this.rejoinVoice(data);
        },

        rejoinVoice(data) {
            const V = window.PandoraVoice;
            if (data && data.voice && V && !V.on && !V.joining && V.supported()) V.join();
        },

        onResumed(msg) {
            const M = window.PandoraMultiplayer;
            const saved = this.pending ? this.pending.data : this.data;
            this.pending = null;
            this.hideOverlay();
            this.hideBanner();
            if (!M) return;
            if (!msg.started) {
                if (Net.inGame) M.returnToLobby();          // host kembali ke lobby selama kita terputus
                else toast('Kembali ke room ' + msg.code, 'success');
                return;
            }
            const info = { stage: msg.stage, players: msg.players, hostId: msg.hostId, match: msg.match, resumed: true };
            if (Net.inGame && Net.match === msg.match) {    // hanya sambungan yang putus: dunia masih ada
                toast('Tersambung lagi', 'success');
                if (window.PandoraMarkers) PandoraMarkers.broadcast();
                this.rejoinVoice(saved);
                return;
            }
            if (Net.inGame) M.endLocalGame();               // permainan baru dimulai selama kita terputus
            Net.startInfo = info;
            this.data = saved && saved.match === msg.match ? saved : null;
            M.startMatch(info, this.data);
        },

        // ---------- tampilan ----------
        showOverlay() {
            const root = document.createElement('div');
            root.id = 'mp-resume';
            const card = document.createElement('div');
            const title = document.createElement('b');
            title.textContent = 'Melanjutkan permainan…';
            const note = document.createElement('p');
            note.textContent = 'Menyambung lagi ke room ' + this.pending.code;
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.textContent = 'Batal';
            cancel.addEventListener('click', () => this.cancel());
            card.append(title, note, cancel);
            root.appendChild(card);
            document.body.appendChild(root);
            this.overlay = root;
        },
        hideOverlay() { if (this.overlay) { this.overlay.remove(); this.overlay = null; } },
        showBanner() {
            if (this.banner || this.overlay) return;
            this.banner = document.createElement('div');
            this.banner.id = 'mp-reconnect';
            this.banner.textContent = 'Koneksi terputus, menyambung ulang…';
            document.body.appendChild(this.banner);
        },
        hideBanner() { if (this.banner) { this.banner.remove(); this.banner = null; } },

        cancel() {
            const rec = this.pending;
            this.pending = null;
            this.hideOverlay();
            Net.cancelResume();
            Net.seat = null;
            Net.room = null;
            if (!rec) return;
            erase(rec.key);
            Net.send({ t: 'forget', code: rec.code, key: rec.key });
            this.showGate();
        },

        // batal / gagal: pemain yang belum memilih akun kembali ke layar masuk biasa
        showGate() {
            const A = account();
            const screen = document.getElementById('game-title-screen');
            if (!A || A.mode || !screen || !window.PandoraAccountUI) return;
            screen.classList.add('gate-on');
            PandoraAccountUI.gate(screen, { gameName: document.title, onDone: () => screen.classList.remove('gate-on') });
        },

        // ---------- halaman baru dibuka ----------
        async begin() {
            const rec = this.pending;
            this.showOverlay();
            // tunggu layar utama siap (project.json terbaca, stage disiapkan di belakangnya)
            while (!(window.PandoraTitleScreen && PandoraTitleScreen.isHubActive() && window.PandoraRuntime)) {
                await new Promise(resolve => setTimeout(resolve, 150));
            }
            const A = account();
            if (A && !A.mode) {
                const known = A.remembered();
                if (known.mode === 'user' && known.session) {
                    await A.restore().catch(() => {});
                    // akun tidak terjangkau: tetap lanjut bermain, pilihan akun tersimpan tidak diubah
                    if (!A.mode) { A.mode = 'guest'; toast('Akun belum bisa dipulihkan, sementara bermain sebagai tamu.', 'warning'); }
                } else A.playAsGuest();
            }
            if (this.pending !== rec) return;     // dibatalkan
            window.PandoraLobby.bindNet();
            Net.resume(rec).catch(() => {});
        }
    };
    window.PandoraResume = Resume;

    Net.on('seat', () => { Resume.data = null; Resume.save(); });
    Net.on('resumed', msg => Resume.onResumed(msg));
    Net.on('reconnecting', () => Resume.showBanner());
    Net.on('seat-end', e => {
        Resume.data = null;
        Resume.hideBanner();
        erase(e.key, e.reason === 'replaced');
    });
    Net.on('resume-end', e => {
        Resume.hideBanner();
        const reload = !!Resume.pending;
        Resume.pending = null;
        Resume.hideOverlay();
        if (!reload) return;                       // sambungan putus saat bermain: ditangani 'closed'
        toast(window.PandoraLobby.closedText(e.reason), 'warning');
        Resume.showGate();
    });

    setInterval(() => { Resume.save(); Resume.finishRestore(); }, SAVE_MS);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') Resume.save(); });
    window.addEventListener('pagehide', () => Resume.save(true));

    // Hanya di game hasil build: Studio dimuat ulang sebagai editor, bukan permainan
    if (window.PANDORA_RUNTIME) {
        Resume.pending = findRecord();
        if (Resume.pending) {
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => Resume.begin(), { once: true });
            else Resume.begin();
        }
    }
})();
