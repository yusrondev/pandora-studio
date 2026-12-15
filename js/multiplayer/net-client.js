/* =========================================================
   PANDORA NET (klien multiplayer)
   Koneksi WebSocket ke relay (runtime/multiplayer/server.js), state room/lobby,
   dan event untuk modul lain. Satu pemain menjadi host (pemilik room & dunia),
   yang lain joiner. Dipakai Studio (Play Demo) dan build hasil Generate Game.
   ========================================================= */
(function () {
    const STORAGE_KEY = 'pandora.mp.v1';
    const RECONNECT_TIMEOUT_MS = 6000;
    const RESUME_WINDOW_MS = 5 * 60 * 1000;     // selaras dengan REJOIN_SEC di relay
    const RESUME_DELAYS = [300, 1000, 2000, 3000, 5000];
    const DEAD_AFTER_MS = 12000;                // ping tidak dijawab selama ini: sambungan dianggap mati

    function loadPrefs() {
        try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch (e) { return {}; }
    }

    function savePrefs(prefs) {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch (e) { /* mode privat */ }
    }

    const PandoraNet = {
        ws: null,
        status: 'offline',      // offline | connecting | online
        myId: null,
        room: null,             // snapshot room terakhir dari server
        inGame: false,          // true selama permainan multiplayer berjalan
        startInfo: null,        // pesan 'start' terakhir (stage, daftar pemain)
        rtt: 0,
        online: [],             // daftar Pemain Online game ini (dari 'hello' / 'who'), tanpa diri sendiri
        present: false,         // true setelah hello terkirim pada koneksi ini
        prefs: loadPrefs(),
        seat: null,             // { code, key }: kursi di room, untuk masuk lagi setelah terputus
        resuming: false,        // sedang menyambung ulang ke kursi itu
        _resumeJob: null,
        _listeners: {},
        _pingTimer: null,
        _connectPromise: null,

        // ---------- Event ----------
        on(type, fn) {
            (this._listeners[type] = this._listeners[type] || []).push(fn);
            return () => this.off(type, fn);
        },
        off(type, fn) {
            const list = this._listeners[type];
            if (list) this._listeners[type] = list.filter(f => f !== fn);
        },
        emit(type, data) {
            (this._listeners[type] || []).slice().forEach(fn => {
                try { fn(data); } catch (err) { console.error('[PandoraNet] listener ' + type + ':', err); }
            });
        },

        // ---------- Preferensi ----------
        get playerName() { return this.prefs.name || ''; },
        set playerName(v) { this.prefs.name = String(v || '').slice(0, 18); savePrefs(this.prefs); },
        get preferredChar() { return this.prefs.char || ''; },
        set preferredChar(v) { this.prefs.char = v; savePrefs(this.prefs); },

        defaultServerUrl() {
            if (window.PANDORA_MP_SERVER) return window.PANDORA_MP_SERVER;
            const secure = location.protocol === 'https:';
            const host = location.hostname || 'localhost';
            // Build selalu memakai relay di /mp pada alamat yang sama: launcher Play.bat (Node) dan
            // proxy nginx di VPS (deploy/install-vps.sh) sama-sama menyediakannya, jadi satu tunnel cukup.
            // Studio di jaringan lokal terhubung langsung ke relay di port 8787.
            const servedOverHttp = location.protocol === 'http:' || secure;
            if (secure || (window.PANDORA_RUNTIME && servedOverHttp)) return (secure ? 'wss://' : 'ws://') + location.host + '/mp';
            return 'ws://' + host + ':8787';
        },
        get serverUrl() { return this.prefs.server || this.defaultServerUrl(); },
        set serverUrl(v) {
            const url = String(v || '').trim();
            if (url && url !== this.defaultServerUrl()) this.prefs.server = url;
            else delete this.prefs.server;
            savePrefs(this.prefs);
        },

        // ---------- Koneksi ----------
        isHost() {
            return !!(this.room && this.myId && this.room.hostId === this.myId);
        },
        me() {
            return this.room ? this.room.players.find(p => p.id === this.myId) : null;
        },
        player(id) {
            return this.room ? this.room.players.find(p => p.id === id) : null;
        },

        connect() {
            if (this.status === 'online' && this.ws) return Promise.resolve();
            if (this._connectPromise) return this._connectPromise;
            const url = this.serverUrl;
            this._setStatus('connecting');
            this._connectPromise = new Promise((resolve, reject) => {
                let ws;
                try {
                    ws = new WebSocket(url);
                } catch (err) {
                    this._connectPromise = null;
                    this._setStatus('offline');
                    reject(new Error('Alamat server tidak valid: ' + url));
                    return;
                }
                this.ws = ws;
                const timer = setTimeout(() => {
                    try { ws.close(); } catch (e) {}
                    fail(new Error('Server multiplayer tidak merespons (' + url + ').'));
                }, RECONNECT_TIMEOUT_MS);
                let settled = false;
                const fail = (err) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    this._connectPromise = null;
                    reject(err);
                };
                ws.onmessage = (ev) => {
                    let msg;
                    try { msg = JSON.parse(ev.data); } catch (e) { return; }
                    if (msg.t === 'welcome' && !settled) {
                        settled = true;
                        clearTimeout(timer);
                        this._connectPromise = null;
                        // saat menyambung ulang, id lama dipertahankan (relay mengembalikannya lewat 'room')
                        if (!this.resuming) this.myId = msg.id;
                        this.connId = msg.id;
                        this._setStatus('online');
                        this._startPing();
                        resolve();
                    }
                    this._handle(msg);
                };
                ws.onerror = () => fail(new Error('Tidak bisa terhubung ke server multiplayer (' + url + ').'));
                ws.onclose = () => {
                    fail(new Error('Koneksi ke server multiplayer ditutup.'));
                    this._dropped(ws);
                };
            });
            return this._connectPromise;
        },

        // Sambungan putus tanpa diminta. Bila sedang di room: room tidak ditinggalkan, disambung ulang.
        _dropped(ws) {
            if (this.ws !== ws) return;
            this.ws = null;
            this._stopPing();
            this.present = false;
            this.online = [];
            const rejoin = !!(this.seat && this.room);
            const hadRoom = !!this.room;
            if (!rejoin && !this.resuming) { this.room = null; this.myId = null; }
            this._setStatus('offline');
            if (rejoin && !this.resuming) {
                this.emit('reconnecting');
                this.resume(this.seat).catch(() => {});
            } else if (hadRoom && !this.resuming) this.emit('closed', { reason: 'disconnect' });
        },

        // Masuk lagi ke kursi lama (setelah sambungan putus atau halaman dimuat ulang).
        // Berhasil: event 'resumed'. Gagal: event 'resume-end' (dan 'closed' bila room sedang tampil).
        resume(seat) {
            if (this._resumeJob) return this._resumeJob.promise;
            const job = this._resumeJob = { cancelled: false };
            this.seat = { code: seat.code, key: seat.key };
            this.resuming = true;
            const deadline = Date.now() + RESUME_WINDOW_MS;
            const attempt = () => new Promise((resolve) => {
                const done = (result) => { clearTimeout(timer); offs.forEach(off => off()); job.wake = null; resolve(result); };
                const offs = [
                    this.on('resumed', msg => done({ ok: true, msg })),
                    this.on('resume-failed', msg => done({ reason: msg.reason || 'expired' })),
                    this.on('status', status => { if (status === 'offline') done({}); })
                ];
                const timer = setTimeout(() => done({}), RECONNECT_TIMEOUT_MS);
                job.wake = () => done({});
                this.connect().then(() => {
                    if (job.cancelled) return done({});
                    this.send({ t: 'resume', code: seat.code, key: seat.key, game: this.gameKey() });
                }).catch(() => done({}));
            });
            job.promise = (async () => {
                for (let i = 0; !job.cancelled; i++) {
                    const r = await attempt();
                    if (job.cancelled) break;
                    if (r.ok) { this._resumeJob = null; return r.msg; }
                    if (r.reason || Date.now() > deadline) return this._resumeEnded(r.reason || 'disconnect');
                    await new Promise(next => { job.wake = next; setTimeout(next, RESUME_DELAYS[Math.min(i, RESUME_DELAYS.length - 1)]); });
                }
                throw new Error('cancelled');
            })();
            return job.promise;
        },
        _resumeEnded(reason) {
            const shown = !!this.room;
            this._resumeJob = null;
            this.resuming = false;
            this.room = null;
            this.inGame = this.inGame && shown;
            this._forgetSeat(reason);
            this.emit('resume-end', { reason });
            if (shown) this.emit('closed', { reason });
            throw new Error(reason);
        },
        cancelResume() {
            const job = this._resumeJob;
            if (!job) return;
            job.cancelled = true;
            this._resumeJob = null;
            this.resuming = false;
            if (job.wake) job.wake();
        },
        _forgetSeat(reason) {
            if (!this.seat) return;
            const seat = this.seat;
            this.seat = null;
            this.emit('seat-end', { reason, code: seat.code, key: seat.key });
        },

        disconnect() {
            this.cancelResume();
            this._forgetSeat('leave');
            this._stopPing();
            const ws = this.ws;
            this.ws = null;
            this.room = null;
            this.myId = null;
            this.inGame = false;
            this.present = false;
            this.online = [];
            if (ws) { try { ws.close(); } catch (e) {} }
            this._setStatus('offline');
        },

        send(obj) {
            if (!this.ws || this.ws.readyState !== 1) return false;
            this.ws.send(JSON.stringify(obj));
            return true;
        },

        _setStatus(status) {
            if (this.status === status) return;
            this.status = status;
            this.emit('status', status);
        },

        _startPing() {
            this._stopPing();
            this._waiting = 0;
            this._late = 0;
            this._pingTimer = setInterval(() => {
                // sinyal hilang tanpa penutupan soket (ganti jaringan): jangan menunggu browser sadar
                if (this._waiting && performance.now() - this._waiting > DEAD_AFTER_MS && ++this._late >= 2 && this.ws) {
                    const ws = this.ws;
                    ws.onmessage = null;
                    try { ws.close(); } catch (e) {}
                    this._dropped(ws);
                    return;
                }
                if (this.send({ t: 'ping', at: performance.now() }) && !this._waiting) this._waiting = performance.now();
            }, 3000);
        },
        _stopPing() {
            clearInterval(this._pingTimer);
            this._pingTimer = null;
        },

        _handle(msg) {
            this._waiting = 0;
            this._late = 0;
            switch (msg.t) {
                case 'seat':
                    this.seat = { code: msg.code, key: msg.key };
                    this.emit('seat', msg);
                    return;
                case 'resumed':
                    this.resuming = false;
                    if (msg.id) { this.myId = msg.id; this.connId = msg.id; }
                    this.emit('resumed', msg);
                    return;
                case 'resume-failed':
                case 'host':
                    this.emit(msg.t, msg);
                    return;
                case 'pong':
                    if (typeof msg.at === 'number') { this.rtt = Math.round(performance.now() - msg.at); this.rttOk = true; }
                    this.emit('ping', this.rtt);
                    return;
                case 'room':
                    this.myId = msg.you || this.myId;
                    this.room = msg;
                    this.emit('room', msg);
                    return;
                case 'rooms':
                    this.emit('rooms', msg.rooms || []);
                    return;
                case 'online':
                    // server sudah membuang diri sendiri; tetap disaring dengan semua id yang pernah jadi milik kita
                    if (msg.you) this.connId = msg.you;
                    this.online = (msg.players || []).filter(p => p && p.id !== this.myId && p.id !== this.connId);
                    this.emit('online', this.online);
                    return;
                case 'invite':
                case 'invited':
                case 'declined':
                    this.emit(msg.t, msg);
                    return;
                case 'voice':
                    // status obrolan suara anggota room (js/multiplayer/voice.js)
                    if (this.room && this.room.players) {
                        const p = this.room.players.find(x => x.id === msg.id);
                        if (p) p.vc = msg.v;
                    }
                    this.emit('voice', msg);
                    return;
                case 'dm':
                case 'dm-sent':
                case 'rtc':
                case 'turn':
                case 'joined':
                case 'left':
                case 'chat':
                case 'error':
                // akun pemain (js/core/account.js)
                case 'auth':
                case 'saved':
                case 'profile':
                case 'logged-out':
                case 'account-error':
                    this.emit(msg.t, msg);
                    return;
                case 'closed':
                    this.cancelResume();
                    this.room = null;
                    this._forgetSeat(msg.reason);
                    this.emit('closed', msg);
                    return;
                case 'left-room':
                    this.room = null;
                    this.emit('left-room', msg);
                    return;
                case 'start':
                    this.startInfo = msg;
                    this.emit('start', msg);
                    return;
                case 'end':
                    this.emit('end', msg);
                    return;
                // mode challenge: skor berjalan & hasil akhir (js/multiplayer/challenge.js)
                case 'ch':
                case 'ch-end':
                    this.emit(msg.t, msg);
                    return;
                case 's':
                    this.emit('state', msg);
                    return;
                case 'ev':
                    this.emit('game-event', msg);
                    return;
                default:
                    return;
            }
        },

        // ---------- Aksi lobby ----------
        gameKey() {
            // Room hanya bisa dimasuki pemain dengan game yang sama
            return window.PANDORA_RUNTIME ? String(document.title || 'pandora').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 40) : 'studio';
        },
        // joran (+ skin) yang dibawa pemain: tampil di tangan karakternya di lobby teman
        myGear() {
            const F = window.PandoraFishing;
            return F && F.gearKey ? F.gearKey() : null;
        },
        // ikan yang dipamerkan di pinggang: [jenis, cm] atau null (tampil di karakter lobby teman)
        myShow() {
            const F = window.PandoraFishing;
            return (F && F.showSnapshot && F.showSnapshot()) || null;
        },
        async createRoom(opts) {
            this.cancelResume();
            await this.connect();
            this.send(Object.assign({ t: 'create', game: this.gameKey(), gear: this.myGear(), show: this.myShow() }, opts));
        },
        async joinRoom(code, opts) {
            this.cancelResume();
            await this.connect();
            this.send(Object.assign({ t: 'join', code, game: this.gameKey(), gear: this.myGear(), show: this.myShow() }, opts));
        },
        async listRooms() {
            await this.connect();
            this.send({ t: 'list', game: this.gameKey() });
        },
        // keluar dengan sengaja: kursi dilepas, tidak ada sambung ulang
        leaveRoom() {
            this.inGame = false;
            this.cancelResume();
            this.send({ t: 'leave' });
            this.room = null;
            this._forgetSeat('leave');
        },
        updateLobby(patch) { this.send(Object.assign({ t: 'lobby' }, patch)); },
        // Daftar Pemain Online: umumkan diri (nama + karakter) lalu minta daftar terbaru
        // info.act = 'solo' + info.where (nama map) saat bermain sendiri; selain itu tampil "di lobby"
        async hello(info = {}) {
            await this.connect();
            this.present = true;
            if ('act' in info) this.activity = info.act === 'solo' ? { act: 'solo', where: info.where || null } : null;
            const act = this.activity || {};
            this.send({ t: 'hello', game: this.gameKey(), pid: this.deviceId(), name: info.name || this.playerName || 'Pemain', char: info.char || this.preferredChar || null, act: act.act || null, where: act.where || null, gear: this.myGear(), show: this.myShow() });
        },
        // id acak per perangkat/browser: server memakai ini agar tab lama tidak tampil sebagai pemain lain
        deviceId() {
            if (this._pid) return this._pid;
            let id = '';
            try { id = localStorage.getItem('pandora.device.id') || ''; } catch (e) {}
            if (!/^[a-z0-9]{8,32}$/.test(id)) {
                id = (Date.now().toString(36) + Math.random().toString(36).slice(2, 12)).slice(0, 20);
                try { localStorage.setItem('pandora.device.id', id); } catch (e) {}
            }
            return (this._pid = id);
        },
        // ubah aktivitas tanpa menunggu (mis. mulai main solo / kembali ke lobby)
        setActivity(act, where) {
            this.activity = act === 'solo' ? { act: 'solo', where: where || null } : null;
            if (this.present && this.status === 'online') this.hello({ name: this.playerName, char: this.preferredChar }).catch(() => {});
        },
        dm(to, text) { return this.send({ t: 'dm', to, text }); },
        who() { this.send({ t: 'who' }); },
        invite(id) { this.send({ t: 'invite', to: id }); },
        decline(id) { this.send({ t: 'decline', to: id }); },
        startGame(stage) { this.send({ t: 'start', stage }); },
        endGame() { this.send({ t: 'end' }); },
        stopChallenge() { this.send({ t: 'ch-stop' }); },
        kick(id) { this.send({ t: 'kick', id }); },
        chat(text) { this.send({ t: 'chat', text }); },
        sendState(state) { this.send(Object.assign({ t: 's' }, state)); },
        sendEvent(ev, data, to) {
            const msg = Object.assign({ t: 'ev', ev }, data || {});
            if (to) msg.to = to;
            this.send(msg);
        }
    };

    window.PandoraNet = PandoraNet;
})();
