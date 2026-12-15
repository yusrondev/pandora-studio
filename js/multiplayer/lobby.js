/* =========================================================
   LOBBY MULTIPLAYER + ALUR PERMAINAN ONLINE
   Tampilan lobby (room, undang, ready, pilih map) ada di lobby hub: js/runtime/title-screen.js.
   File ini mengikat event room (mulai / kembali ke lobby / ditutup / chat), alur masuk
   permainan online, dan HUD dalam permainan (daftar pemain bernomor + chat).
   ========================================================= */
(function () {
    const Net = window.PandoraNet;
    const CHAT_KEEP = 60;

    const el = (tag, cls, text) => {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text != null) node.textContent = text;
        return node;
    };

    function toast(message, type = 'info') {
        const sink = window.PandoraNotice || (typeof PandoraToast !== 'undefined' ? PandoraToast : null);
        if (sink) sink.show(message, type);
        else console.log('[Multiplayer]', message);
    }

    // Lobby kini sepenuhnya memakai layar utama (lobby hub, js/runtime/title-screen.js).
    // Objek ini hanya mengikat event jaringan room (mulai, selesai, ditutup, chat) dan
    // membuka kembali lobby hub saat pemain kembali dari permainan online.
    const PandoraLobby = {
        chatLog: [],
        playedOnce: false,
        _bound: false,

        // Buka lobby hub (dipakai tombol Online Studio & saat kembali dari permainan)
        open() {
            this.bindNet();
            if (window.PandoraTitleScreen && PandoraTitleScreen.reopen) PandoraTitleScreen.reopen();
        },

        close() {},

        // UI lobby lama sudah dihapus: tidak pernah ada panel lobby terpisah yang terbuka
        isOpen() { return false; },

        bindNet() {
            if (this._bound) return;
            this._bound = true;
            Net.on('joined', msg => {
                this.pushChat(null, msg.name + (msg.back ? ' tersambung lagi' : ' bergabung'));
                if (msg.back && Net.inGame) toast((msg.name || 'Pemain') + ' tersambung lagi', 'success');
            });
            Net.on('left', msg => {
                const text = msg.away ? ' terputus, menunggu kembali' : ' keluar';
                this.pushChat(null, msg.name + text);
                if (Net.inGame) toast((msg.name || 'Pemain') + (msg.away ? text : ' keluar dari room'), 'warning');
            });
            Net.on('host', msg => toast(msg.id === Net.myId ? 'Kamu sekarang host room' : (msg.name || 'Pemain') + ' sekarang host room', 'info'));
            Net.on('chat', msg => {
                this.pushChat(msg.name, msg.text, msg.id === Net.myId);
                if (Net.inGame) PandoraMultiplayer.showChatBubble(msg.name, msg.text);
            });
            Net.on('closed', msg => this.onRoomClosed(msg.reason));
            Net.on('start', info => PandoraMultiplayer.startMatch(info));
            Net.on('end', () => PandoraMultiplayer.returnToLobby());
        },

        closedText(reason) {
            return reason === 'kicked' ? 'Kamu dikeluarkan dari room oleh host.'
                : reason === 'disconnect' ? 'Koneksi ke server multiplayer terputus.'
                : reason === 'replaced' ? 'Permainan ini dilanjutkan di tab atau perangkat lain.'
                : reason === 'expired' || reason === 'not-found' ? 'Permainan sebelumnya sudah berakhir (room sudah ditutup).'
                : 'Host meninggalkan room. Room ditutup.';
        },

        onRoomClosed(reason) {
            const text = this.closedText(reason);
            const wasInGame = Net.inGame;
            this.chatLog = [];
            if (!wasInGame) return; // lobby hub sendiri yang memberi tahu & menggambar ulang
            PandoraMultiplayer.leaveMatch();
            toast(text, 'warning');
            this.open();
        },

        pushChat(name, text, mine) {
            this.chatLog.push({ name, text, mine: !!mine });
            if (this.chatLog.length > CHAT_KEEP) this.chatLog.shift();
        }
    };

    // =========================================================
    // ALUR PERMAINAN ONLINE
    // =========================================================
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

    const PandoraMultiplayer = {
        starting: false,
        _chatHud: null,
        _hudBound: false,

        // Karakter pilihan di lobby menimpa karakter bawaan stage (dibaca startPlayMode)
        characterOverride() {
            if (!Net.inGame) return null;
            const me = Net.me();
            return me ? me.char : (Net.myCharacter || null);
        },

        async loadCharacters(ids) {
            const Session = window.PandoraGameSession;
            for (const id of ids) {
                if (Session && Session.loadCharacterAssets) await Session.loadCharacterAssets(id);
            }
        },

        // restore = keadaan tersimpan pemain ini bila ia masuk lagi ke permainan yang sedang berjalan
        async startMatch(info, restore) {
            // Masih memuat permainan sebelumnya (ponsel lambat, host cepat kembali ke lobby lalu mulai lagi):
            // jangan dibuang, jalankan setelah pemuatan selesai supaya pemain tidak tertinggal di lobby
            if (this.starting) { this._queuedStart = info; return; }
            this.starting = true;
            const Session = window.PandoraGameSession;
            const me = (info.players || []).find(p => p.id === Net.myId) || Net.me() || {};
            Net.inGame = true;
            Net.myCharacter = me.char || 'red';
            Net.match = info.match;
            const Resume = window.PandoraResume;
            if (window.PandoraFishing && PandoraFishing.resetProgress) PandoraFishing.resetProgress(); // koleksi & tas ikan kosong tiap mulai game
            if (Resume && restore) Resume.beforeWorld(restore);
            PandoraLobby.playedOnce = true;
            const title = document.getElementById('game-title-screen');
            if (title) {
                if (typeof title._hubDispose === 'function') title._hubDispose();
                title.remove();
            }
            if (window.PandoraMapPicker && PandoraMapPicker.current && PandoraMapPicker.current()) PandoraMapPicker.current().close(true);
            if (typeof enterMobileGameView === 'function') { try { enterMobileGameView(); } catch (e) {} }

            let cover = document.getElementById('game-cover');
            if (!cover) {
                cover = document.createElement('div');
                cover.id = 'game-cover';
                cover.className = 'demo-cover';
                document.body.appendChild(cover);
            }
            cover.classList.remove('hide');
            const loading = Session.showLoadingView(cover);
            window.PandoraGamePaused = true;
            window.PandoraRenderHold = true;
            let ok = false;
            try {
                loading.phase(Session.LOAD_TEXT.character, 40);
                const ids = Array.from(new Set((info.players || []).map(p => p.char).concat([Net.myCharacter])));
                await this.loadCharacters(ids);
                loading.reach(40);

                loading.phase(Session.LOAD_TEXT.world, 60);
                if (window.PANDORA_RUNTIME) {
                    // Stage awal sudah disiapkan di balik menu judul; pemain dibangkitkan ulang dengan karakter pilihan
                    const rt = window.PandoraRuntime;
                    if (rt && rt.stagePrepared) await rt.stagePrepared;
                    const target = (restore && restore.stage) || info.stage || (rt && rt.project && rt.project.startStageId);
                    if (target && window.currentStageId !== target) await PandoraStageFlow.enterStage(target);
                    else PandoraStageFlow.respawnInPlace();
                } else {
                    if (typeof isPlayMode !== 'undefined' && isPlayMode) {
                        PandoraStageFlow.isTransitioning = true;
                        stopPlayMode();
                        PandoraStageFlow.isTransitioning = false;
                    }
                    if (window.itemBoxManagerInstance && itemBoxManagerInstance.collectedKeys) itemBoxManagerInstance.collectedKeys.clear();
                    const mine = (typeof currentActiveMapId !== 'undefined') ? currentActiveMapId : null;
                    if (info.stage && info.stage !== mine) {
                        PandoraStageFlow.rememberStudioStage();
                        const entered = await PandoraStageFlow.enterStage(info.stage);
                        if (!entered) {
                            toast('Map host (' + info.stage + ') tidak ada di Studio ini, memakai map yang sedang dibuka.', 'warning');
                            startPlayMode();
                        }
                    } else {
                        // Paket posisi membawa stage pengirim: semua pemain harus memakai id yang sama
                        window.currentStageId = info.stage || mine || null;
                        startPlayMode();
                    }
                    Session.isDemo = true;
                    if (Session.applyGameTheme) Session.applyGameTheme(true);
                }
                loading.reach(60);

                loading.phase(Session.LOAD_TEXT.spawn, 98);
                await PandoraStageFlow.prepareStage(progress => loading.reach(60 + progress * 38));
                if (Resume && restore) Resume.afterWorld(restore);
                ok = true;
            } catch (err) {
                console.error('[Multiplayer] Gagal memulai permainan online:', err);
                toast('Gagal memulai permainan online: ' + err.message, 'error');
            } finally {
                window.PandoraGamePaused = false;
                window.PandoraRenderHold = false;
                this.starting = false;
            }

            if (!ok) {
                this._queuedStart = null;
                this._queuedEnd = false;
                loading.dispose();
                cover.remove();
                this.leaveMatch();
                Net.leaveRoom();
                PandoraLobby.open();
                return;
            }
            loading.finish();
            await wait(200);
            Session.revealCover(cover);
            if (window.PANDORA_RUNTIME) Session.beginRuntime();
            else {
                Session.token++;
                Session.startDeathWatch();
                Session.bindPauseButton();
            }
            if (window.PandoraRemotePlayers) PandoraRemotePlayers.start();
            this.showHud();
            toast((info.resumed ? 'Permainan dilanjutkan' : 'Permainan online dimulai') + ' · Room ' + (Net.room ? Net.room.code : ''), 'success');
            this.drainQueued();
        },

        drainQueued() {
            if (this._queuedEnd) { this._queuedEnd = false; this.returnToLobby(); }
            const next = this._queuedStart;
            this._queuedStart = null;
            if (next && Net.room) this.startMatch(next);
        },

        // Host menekan "Kembali ke Lobby": semua pemain kembali ke ruang tunggu tanpa memutus room
        returnToLobby() {
            if (this.starting) { this._queuedEnd = true; this._queuedStart = null; return; }
            if (!Net.inGame) return;
            this.endLocalGame();
            PandoraLobby.open();
        },

        // Room selesai bagi pemain ini (keluar, ditendang, host pergi, putus)
        leaveMatch() {
            if (!Net.inGame) return;
            this.endLocalGame();
        },

        // Studio: Play Demo dihentikan dari luar (tombol Stop Demo) saat bermain online.
        // Dipanggil dari dalam stopPlayMode, jadi tidak boleh memanggil exitDemo lagi.
        onDemoStopped() {
            if (!Net.inGame) return;
            Net.inGame = false;
            if (Net.room) Net.leaveRoom();
            if (window.PandoraRemotePlayers) PandoraRemotePlayers.stop();
            if (window.PandoraSFX && PandoraSFX.silence) PandoraSFX.silence(0.15);
            this.hideHud();
        },

        endLocalGame() {
            Net.inGame = false;
            if (window.PandoraRemotePlayers) PandoraRemotePlayers.stop();
            if (window.PandoraSFX && PandoraSFX.silence) PandoraSFX.silence(0.15);
            this.hideHud();
            if (typeof SettingsPanel !== 'undefined' && SettingsPanel.isOpen) {
                SettingsPanel.onClose = null;
                SettingsPanel.close();
            }
            if (window.PANDORA_RUNTIME) {
                // Build tidak punya mode editor: dunia dibekukan di balik lobby sampai permainan berikutnya
                window.PandoraGamePaused = true;
                if (window.PandoraGameSession) PandoraGameSession.stopDeathWatch();
            } else if (window.PandoraGameSession) {
                PandoraGameSession.exitDemo();
            }
        },

        // Pilihan menu jeda selama bermain online
        pauseActions() {
            const actions = [];
            if (window.PandoraAccountUI) actions.push({ label: 'Profil', run: () => PandoraAccountUI.openProfile() });
            const CH = window.PandoraChallenge;
            if (CH && CH.isActive() && Net.isHost()) actions.push({ label: 'Akhiri Challenge', run: () => { SettingsPanel.close(); Net.stopChallenge(); } });
            if (CH && CH.last) actions.push({ label: 'Hasil Challenge', run: () => { SettingsPanel.close(); CH.openBoard(); } });
            if (Net.isHost()) actions.push({ label: 'Kembali ke Lobby', run: () => Net.endGame() });
            actions.push({
                label: 'Keluar Room', run: () => {
                    // Permainan lokal diakhiri dulu (menutup menu jeda, HUD, dunia) selagi Net.inGame masih
                    // true; Net.leaveRoom() langsung mematikan inGame sehingga leaveMatch() akan dilewati
                    this.leaveMatch();
                    Net.leaveRoom();
                    PandoraLobby.chatLog = [];
                    PandoraLobby.open();
                }
            });
            actions.push({ label: 'Lanjutkan', primary: true, run: () => SettingsPanel.close() });
            return actions;
        },

        // ---------- HUD dalam permainan: party frame (kiri atas) + chat (kiri bawah, Enter) ----------
        showHud() {
            if (!this._chatHud) {
                const hud = el('div', 'mp-hud');
                hud.id = 'mp-hud';
                const roster = el('div', 'mp-party');
                const chat = el('div', 'mp-hchat');
                const feed = el('div', 'mp-hchat-feed');
                const input = el('input', 'mp-hchat-input');
                input.maxLength = 160;
                input.placeholder = 'Ketik pesan…';
                input.enterKeyHint = 'send';
                input.autocomplete = 'off';
                input.addEventListener('keydown', e => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                        const text = input.value.trim();
                        if (text) Net.chat(text);
                        input.value = '';
                        input.blur();
                    } else if (e.key === 'Escape') {
                        input.value = '';
                        input.blur();
                    }
                });
                input.addEventListener('keyup', e => e.stopPropagation());
                input.addEventListener('blur', () => hud.classList.remove('typing'));
                const inputRow = el('label', 'mp-hchat-row');
                inputRow.append(el('kbd', null, 'Enter'), input);
                chat.append(feed, inputRow);
                const quick = this.buildQuickBar(hud, input);
                hud.append(roster, quick.bar, chat);
                document.body.appendChild(hud);
                this._chatHud = { hud, roster, feed, input, quick, members: new Map() };
                Net.on('room', () => this.renderRoster());
                Net.on('ping', () => this.updateParty());
            }
            if (!this._hudBound) {
                this._hudBound = true;
                window.addEventListener('keydown', e => {
                    if (!Net.inGame || e.key !== 'Enter' || !this._chatHud) return;
                    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
                    if (typeof SettingsPanel !== 'undefined' && SettingsPanel.isOpen) return;
                    e.preventDefault();
                    // Lepas tombol gerak supaya karakter tidak terus berlari saat mengetik
                    if (typeof keys !== 'undefined') Object.keys(keys).forEach(k => { if (typeof keys[k] === 'boolean') keys[k] = false; });
                    this._chatHud.hud.classList.add('typing');
                    this._chatHud.input.focus();
                }, true);
            }
            this._chatHud.hud.classList.add('visible');
            this._chatHud.feed.innerHTML = '';
            this.renderRoster();
            clearInterval(this._partyTimer);
            this._partyTimer = setInterval(() => this.updateParty(), 200);
        },

        // Tombol bulat di bawah minimap: pesan (ponsel), voice room, dan mic (saat voice aktif)
        buildQuickBar(hud, input) {
            const svg = (d) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>';
            const ICON = {
                chat: svg('<path d="M4 5.5h16v10H9.5L5.5 19v-3.5H4z"/><path class="ln" d="M8 9.5h8M8 12.5h5"/>'),
                voice: svg('<path d="M4 13.5v-1a8 8 0 0 1 16 0v1"/><rect x="3" y="13" width="4.5" height="6.5" rx="1.6"/><rect x="16.5" y="13" width="4.5" height="6.5" rx="1.6"/>'),
                mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path class="ln" d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>'),
                micOff: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path class="ln" d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/><path class="x" d="M4 4l16 16"/>')
            };
            const bar = el('div', 'mp-quick');
            const mk = (cls, label, icon) => {
                const b = el('button', 'mp-qbtn ' + cls);
                b.type = 'button';
                b.setAttribute('aria-label', label);
                b.title = label;
                b.innerHTML = icon;
                // tombol tidak mengambil fokus / menggerakkan kamera
                b.addEventListener('pointerdown', e => { e.stopPropagation(); });
                b.addEventListener('touchstart', e => { e.stopPropagation(); }, { passive: true });
                bar.appendChild(b);
                return b;
            };
            const chatBtn = mk('chat', 'Kirim pesan', ICON.chat);
            const voiceBtn = mk('voice', 'Voice room', ICON.voice);
            const micBtn = mk('mic', 'Bisukan mikrofon', ICON.mic);
            const count = el('i', 'mp-qcount');
            voiceBtn.appendChild(count);

            chatBtn.addEventListener('click', e => {
                e.preventDefault();
                if (hud.classList.contains('typing')) { input.blur(); return; }
                if (typeof keys !== 'undefined') Object.keys(keys).forEach(k => { if (typeof keys[k] === 'boolean') keys[k] = false; });
                hud.classList.add('typing');
                input.focus();
            });
            const V = () => window.PandoraVoice;
            // Ponsel: tombol mic digabung ke tombol voice (baris bawah minimap hanya muat 3 tombol).
            // Ketuk = gabung / bisukan / nyalakan mic, tahan 0,6 detik = keluar dari voice.
            const compact = () => matchMedia('(pointer: coarse), (max-height: 500px)').matches;
            let holdTimer = 0, held = false;
            const clearHold = () => { clearTimeout(holdTimer); holdTimer = 0; };
            voiceBtn.addEventListener('pointerdown', () => {
                held = false;
                const v = V();
                if (!v || !v.on || !compact()) return;
                clearHold();
                holdTimer = setTimeout(() => {
                    held = true;
                    v.leave();
                    if (navigator.vibrate) navigator.vibrate(18);
                    toast('Keluar dari voice room', 'info');
                }, 600);
            });
            ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => voiceBtn.addEventListener(t, clearHold));
            voiceBtn.addEventListener('contextmenu', e => e.preventDefault());
            voiceBtn.addEventListener('click', e => {
                e.preventDefault();
                if (held) { held = false; return; }
                const v = V();
                if (!v) return;
                if (v.on && compact()) { v.toggleMute(); return; }
                const wasOn = v.on;
                Promise.resolve(v.toggle()).then(ok => {
                    if (!wasOn && ok && compact() && !this._voiceHinted) {
                        this._voiceHinted = true;
                        toast('Voice aktif · ketuk untuk bisukan, tahan untuk keluar', 'info');
                    }
                });
            });
            micBtn.addEventListener('click', e => { e.preventDefault(); if (V()) V().toggleMute(); });

            const render = () => {
                const v = V();
                const on = !!(v && v.on);
                const muted = !!(v && v.muted);
                voiceBtn.classList.toggle('on', on);
                voiceBtn.classList.toggle('muted', on && muted);
                voiceBtn.classList.toggle('busy', !!(v && v.joining));
                voiceBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
                voiceBtn.title = on ? 'Keluar dari voice' : 'Gabung voice room';
                // ponsel: ikon tombol voice ikut menunjukkan status mic
                const vIcon = on && compact() ? (muted ? ICON.micOff : ICON.mic) : ICON.voice;
                if (voiceBtn._icon !== vIcon) { voiceBtn._icon = vIcon; voiceBtn.innerHTML = vIcon; voiceBtn.appendChild(count); }
                micBtn.classList.toggle('shown', on);
                micBtn.classList.toggle('muted', muted);
                micBtn.innerHTML = muted ? ICON.micOff : ICON.mic;
                micBtn.title = muted ? 'Nyalakan mikrofon' : 'Bisukan mikrofon';
                // jumlah pemain lain yang sedang di voice
                let n = 0;
                if (Net.room && Net.room.players) Net.room.players.forEach(p => { if (p.vc && p.id !== Net.myId) n++; });
                count.textContent = n ? String(n) : '';
                count.classList.toggle('shown', n > 0);
            };
            const talking = () => {
                const v = V();
                micBtn.classList.toggle('talking', !!(v && v.on && v.isTalking(Net.myId)));
                voiceBtn.classList.toggle('talking', !!(v && v.on && !v.muted && v.isTalking(Net.myId)));
                if (!this._chatHud) return;
                this._chatHud.members.forEach((m, id) => m.row.classList.toggle('talking', !!(v && v.isTalking(id))));
            };
            if (V()) { V().onChange(() => { render(); this.updateVoiceMarks(); }); V().onTalking(talking); }
            Net.on('voice', render);
            Net.on('room', render);
            render();
            return { bar, render, talking };
        },

        // ikon kecil di daftar pemain: siapa yang sedang di voice / dibisukan
        updateVoiceMarks() {
            if (!this._chatHud || !Net.room) return;
            const players = Net.room.players || [];
            this._chatHud.members.forEach((m, id) => {
                const p = players.find(x => x.id === id);
                const vc = p ? p.vc || 0 : 0;
                m.row.classList.toggle('vc', vc > 0);
                m.row.classList.toggle('vc-mute', vc === 2);
            });
        },

        hideHud() {
            clearInterval(this._partyTimer);
            this._partyTimer = null;
            if (this._chatHud) this._chatHud.hud.classList.remove('visible', 'typing');
        },

        // Kekuatan sinyal dari ping: 4 bar seperti di game online, angka ms kecil di sampingnya
        signalLevel(rtt) {
            if (!rtt && !Net.rttOk) return 0;
            return rtt < 80 ? 4 : rtt < 150 ? 3 : rtt < 260 ? 2 : 1;
        },

        // Daftar pemain bernomor (khas Hookland): lencana pelampung berwarna 1, 2, 3 ... yang sama dengan
        // nomor di minimap & papan nama, nama, bar HP tipis, dan status (memancing / gugur / terputus).
        // Pemain sendiri ikut tampil (ditandai) supaya nomor sendiri juga diketahui.
        renderRoster() {
            if (!this._chatHud || !Net.room) return;
            const H = this._chatHud;
            const party = H.roster;
            party.innerHTML = '';
            H.members.clear();

            const head = el('div', 'mp-party-head');
            const signal = el('span', 'mp-signal');
            for (let i = 0; i < 4; i++) signal.appendChild(el('i'));
            const code = el('b', 'mp-party-code', Net.room.code);
            const ms = el('span', 'mp-party-ms', '');
            head.append(signal, code, ms);
            party.appendChild(head);
            H.signal = signal;
            H.ms = ms;

            const Squad = window.PandoraSquad;
            const list = Squad ? Squad.list() : Net.room.players.map((p, i) => ({ id: p.id, no: i + 1, name: p.name, me: p.id === Net.myId, host: p.id === Net.room.hostId }));
            party.classList.toggle('solo', list.length <= 1);
            list.forEach(p => {
                const row = el('div', 'mp-member' + (p.me ? ' me' : '') + (p.host ? ' host' : ''));
                if (Squad) row.style.setProperty('--pc', Squad.color(p.no));
                const bob = el('u', 'mp-bob', String(p.no || ''));
                const body = el('div', 'mp-member-body');
                const name = el('div', 'mp-member-name');
                name.appendChild(el('span', null, p.name));
                if (p.host) name.appendChild(el('small', 'mp-member-crown', 'Host'));
                const tag = el('em', 'mp-member-tag', '');
                name.appendChild(tag);
                const bar = el('div', 'mp-member-hp');
                const lag = el('i', 'lag');
                const fill = el('i', 'fill');
                bar.append(lag, fill);
                // tenaga ikan yang sedang ditarik (tampil hanya saat menarik)
                const fishBar = el('div', 'mp-member-fish');
                const fishFill = el('i');
                fishBar.appendChild(fishFill);
                body.append(name, bar, fishBar);
                row.append(bob, body);
                row.appendChild(el('span', 'mp-member-ring'));
                party.appendChild(row);
                H.members.set(p.id, { row, fill, lag, tag, fishFill, hp: -1, stage: 0, strikeUntil: 0, me: p.me });
            });
            this.updateVoiceMarks();
            if (H.quick) { H.quick.render(); H.quick.talking(); }
            this.updateParty();
        },

        // Diperbarui ~5x/detik dari data pemain (HP, gugur, memancing, terputus) tanpa membangun ulang DOM
        updateParty() {
            const H = this._chatHud;
            if (!H || !Net.room) return;
            const lvl = Net.status === 'online' ? this.signalLevel(Net.rtt) : 0;
            if (H.signal) {
                H.signal.className = 'mp-signal s' + lvl;
                // ping 0 (server lokal) tetap ditampilkan, kosong hanya sebelum pong pertama / saat offline
                const msTxt = Net.status === 'online' && (Net.rtt || Net.rttOk) ? Math.max(1, Net.rtt) + 'ms' : '';
                if (H.ms.textContent !== msTxt) H.ms.textContent = msTxt;
            }
            const RP = window.PandoraRemotePlayers;
            const now = performance.now();
            const myStage = window.currentStageId || null;
            H.members.forEach((m, id) => {
                let hp, dead, lost, fishing, away, stage = 0, fishSt = 1;
                if (m.me) {
                    const P = typeof PlayerHealthState !== 'undefined' ? PlayerHealthState : null;
                    hp = P && P.max > 0 ? P.current / P.max : 1;
                    dead = !!(P && P.isDead);
                    lost = false;
                    away = false;
                    const F = window.PandoraFishing;
                    fishing = !!(F && /^(cast|flight|settle|wait|strike|fight|reelin|land|trophy)$/.test(F.state || ''));
                    if (F && F.state === 'strike') stage = 1;
                    else if (F && F.state === 'fight') { stage = F.fightCue === 'danger' ? 3 : 2; fishSt = F.fish ? F.fish.stamina : 1; }
                } else {
                    const remote = RP && RP.players ? RP.players.get(id) : null;
                    hp = remote ? remote.hp : 1;
                    dead = !!(remote && remote.dead);
                    lost = !remote || now - remote.lastHeard > 6000;
                    const fd = remote && remote.fishing && remote.fishing.data;
                    fishing = !!fd;
                    if (fd) { stage = fd.st || 0; if (fd.fs != null) fishSt = fd.fs; }
                    away = !!(remote && !lost && (remote.stage || null) !== myStage);
                }
                hp = Math.max(0, Math.min(1, hp));
                if (m.hp !== hp) {
                    m.fill.style.width = (hp * 100).toFixed(1) + '%';
                    m.lag.style.width = (hp * 100).toFixed(1) + '%';
                    m.hp = hp;
                }
                m.row.classList.toggle('low', hp > 0 && hp <= 0.3);
                m.row.classList.toggle('dead', dead);
                m.row.classList.toggle('lost', lost && !dead);
                // Strike singkat (±1 dtk) & data datang ~5x/dtk: tahan tampilannya minimal 1,6 dtk agar terlihat
                if (dead || lost || away) stage = 0;
                if (stage === 1) m.strikeUntil = now + 1600;
                else if (!stage && m.strikeUntil > now) stage = 1;
                const tag = dead ? 'Gugur' : lost ? 'Terputus' : away ? 'Map lain'
                    : stage === 1 ? 'Strike!' : stage === 3 ? 'Awas putus!' : stage === 2 ? 'Menarik' : fishing ? 'Mancing' : '';
                if (m.tag.textContent !== tag) m.tag.textContent = tag;
                if (m.stage !== stage) {
                    m.row.classList.toggle('strike', stage === 1);
                    m.row.classList.toggle('fight', stage >= 2);
                    m.row.classList.toggle('danger', stage === 3);
                    // animasi masuk diputar ulang tiap kali strike baru
                    if (stage === 1) { m.row.classList.remove('strike'); void m.row.offsetWidth; m.row.classList.add('strike'); }
                    m.stage = stage;
                }
                if (stage >= 2) {
                    const w = (Math.max(0, Math.min(1, fishSt)) * 100).toFixed(0) + '%';
                    if (m.fishW !== w) { m.fishFill.style.width = w; m.fishW = w; }
                }
            });
        },

        showChatBubble(name, text) {
            if (!this._chatHud) return;
            const line = el('div', 'mp-hchat-line');
            line.appendChild(el('b', null, name + ': '));
            line.appendChild(el('span', null, text));
            this._chatHud.feed.appendChild(line);
            while (this._chatHud.feed.children.length > 5) this._chatHud.feed.firstChild.remove();
            setTimeout(() => line.classList.add('fade'), 9000);
            setTimeout(() => line.remove(), 10000);
        }
    };

    window.PandoraLobby = PandoraLobby;
    window.PandoraMultiplayer = PandoraMultiplayer;

    // Tombol "Online" di toolbar Studio: buka lobby hub (layar utama) tanpa splash
    const btnOnline = document.getElementById('btn-open-multiplayer');
    if (btnOnline) {
        btnOnline.addEventListener('click', () => {
            if (typeof isPlayMode !== 'undefined' && isPlayMode && !Net.inGame) {
                toast('Hentikan Play Demo terlebih dahulu untuk bermain online.', 'warning');
                return;
            }
            PandoraLobby.open();
        });
    }
    PandoraLobby.bindNet();

    // Menutup / memuat ulang halaman TIDAK mengirim 'leave': relay menyimpan kursinya dan pemain
    // masuk lagi lewat js/multiplayer/resume.js. Hanya "Keluar Room" yang benar-benar keluar.
})();
