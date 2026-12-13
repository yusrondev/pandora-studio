/* =========================================================
   PANDORA NET (klien multiplayer)
   Koneksi WebSocket ke relay (runtime/multiplayer/server.js), state room/lobby,
   dan event untuk modul lain. Satu pemain menjadi host (pemilik room & dunia),
   yang lain joiner. Dipakai Studio (Play Demo) dan build hasil Generate Game.
   ========================================================= */
(function () {
    const STORAGE_KEY = 'pandora.mp.v1';
    const RECONNECT_TIMEOUT_MS = 6000;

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
                        this.myId = msg.id;
                        this._setStatus('online');
                        this._startPing();
                        resolve();
                    }
                    this._handle(msg);
                };
                ws.onerror = () => fail(new Error('Tidak bisa terhubung ke server multiplayer (' + url + ').'));
                ws.onclose = () => {
                    fail(new Error('Koneksi ke server multiplayer ditutup.'));
                    if (this.ws !== ws) return;
                    this.ws = null;
                    this._stopPing();
                    const hadRoom = !!this.room;
                    this.room = null;
                    this.myId = null;
                    this.present = false;
                    this.online = [];
                    this._setStatus('offline');
                    if (hadRoom) this.emit('closed', { reason: 'disconnect' });
                };
            });
            return this._connectPromise;
        },

        disconnect() {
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
            this._pingTimer = setInterval(() => this.send({ t: 'ping', at: performance.now() }), 3000);
        },
        _stopPing() {
            clearInterval(this._pingTimer);
            this._pingTimer = null;
        },

        _handle(msg) {
            switch (msg.t) {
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
                    this.online = (msg.players || []).filter(p => p && p.id !== this.myId);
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
                    this.room = null;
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
        async createRoom(opts) {
            await this.connect();
            this.send(Object.assign({ t: 'create', game: this.gameKey() }, opts));
        },
        async joinRoom(code, opts) {
            await this.connect();
            this.send(Object.assign({ t: 'join', code, game: this.gameKey() }, opts));
        },
        async listRooms() {
            await this.connect();
            this.send({ t: 'list', game: this.gameKey() });
        },
        leaveRoom() {
            this.inGame = false;
            this.send({ t: 'leave' });
            this.room = null;
        },
        updateLobby(patch) { this.send(Object.assign({ t: 'lobby' }, patch)); },
        // Daftar Pemain Online: umumkan diri (nama + karakter) lalu minta daftar terbaru
        async hello(info = {}) {
            await this.connect();
            this.present = true;
            this.send({ t: 'hello', game: this.gameKey(), name: info.name || this.playerName || 'Pemain', char: info.char || this.preferredChar || null });
        },
        who() { this.send({ t: 'who' }); },
        invite(id) { this.send({ t: 'invite', to: id }); },
        decline(id) { this.send({ t: 'decline', to: id }); },
        startGame(stage) { this.send({ t: 'start', stage }); },
        endGame() { this.send({ t: 'end' }); },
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
