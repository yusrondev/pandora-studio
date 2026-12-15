/* =========================================================
   AKUN PEMAIN (PandoraAccount)
   - Tamu   : tanpa login; progres (koin, joran, umpan) hanya untuk sesi ini.
   - Google : login lewat Google Identity Services. Relay memeriksa token ke Google lalu memberi
              sesi sendiri (disimpan di perangkat, berlaku 60 hari). Koin, joran & umpan yang
              dibeli, rekor & koleksi ikan, serta statistik tersimpan di database server.
   Semua lalu lintas akun memakai koneksi WebSocket relay yang sama dengan multiplayer.
   ========================================================= */
(function () {
    const STORE_KEY = 'pandora.account.v1';
    const GIS_SRC = 'https://accounts.google.com/gsi/client';
    const SAVE_DELAY_MS = 1500;
    const AUTH_TIMEOUT_MS = 9000;

    const readStore = () => { try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (_) { return {}; } };
    const writeStore = (v) => { try { localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch (_) {} };

    let gisPromise = null;
    function loadGis() {
        if (window.google && google.accounts && google.accounts.oauth2) return Promise.resolve();
        if (gisPromise) return gisPromise;
        gisPromise = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = GIS_SRC;
            s.async = true;
            s.onload = () => resolve();
            s.onerror = () => { gisPromise = null; reject(new Error('Layanan login Google tidak bisa dimuat. Periksa koneksi internet.')); };
            document.head.appendChild(s);
        });
        return gisPromise;
    }

    const Account = {
        mode: null,           // null (belum memilih) | 'guest' | 'user'
        user: null,           // { id, username, name, email, avatar, since }
        save: null,           // simpanan dari server (koin, joran, umpan, rekor, statistik)
        pending: false,
        _listeners: [],
        _saveTimer: 0,
        _seq: 0,
        _tokenClient: null,
        _lastCount: null,
        _bound: false,

        // ---------- konfigurasi ----------
        clientId() {
            const rt = window.PandoraRuntime && PandoraRuntime.project;
            if (rt && rt.googleClientId) return rt.googleClientId;
            if (window.PandoraProjectConfig && PandoraProjectConfig.googleClientId) return PandoraProjectConfig.googleClientId;
            const pp = window.ProjectPanel && ProjectPanel.project;
            return (pp && pp.googleClientId) || '';
        },
        googleAvailable() { return !!this.clientId(); },
        isUser() { return this.mode === 'user' && !!this.user; },
        remembered() { return readStore(); },

        onChange(fn) { this._listeners.push(fn); return () => { this._listeners = this._listeners.filter(f => f !== fn); }; },
        emit() { this._listeners.slice().forEach(fn => { try { fn(this); } catch (e) { console.error('[Akun]', e); } }); },

        bindNet() {
            const Net = window.PandoraNet;
            if (this._bound || !Net) return;
            this._bound = true;
            // koneksi relay tersambung ulang: sesi dikirim lagi agar simpanan tetap tercatat
            Net.on('status', (st) => {
                if (st === 'online' && this.isUser() && !this.pending) {
                    const s = readStore();
                    if (s.session) Net.send({ t: 'auth', session: s.session, game: Net.gameKey() });
                }
            });
            Net.on('profile', (msg) => {
                if (!msg.user) return;
                this.user = msg.user;
                this.cacheUser();
                this.syncName();
                this.emit();
            });
            Net.on('account-error', (msg) => {
                if (msg && msg.error && typeof PandoraToast !== 'undefined') (window.PandoraNotice || PandoraToast).show(msg.error, 'error');
            });
            Net.on('auth', (msg) => {
                // auth susulan (sambung ulang) memperbarui profil tanpa menimpa progres yang sedang berjalan
                if (this.pending || !msg) return;
                // nama bisa diganti di perangkat lain: nama pemain lokal ikut diperbarui
                if (msg.ok && msg.user) { this.user = msg.user; this.cacheUser(); this.syncName(); this.emit(); }
                else if (msg.expired) this.logout(true);
            });
        },

        // Satu permintaan auth: menunggu balasan 'auth' dari relay
        async authRequest(payload) {
            const Net = window.PandoraNet;
            if (!Net) throw new Error('Server game tidak tersedia.');
            this.bindNet();
            await Net.connect();
            return new Promise((resolve, reject) => {
                const off = Net.on('auth', (msg) => { clearTimeout(timer); off(); resolve(msg); });
                const timer = setTimeout(() => { off(); reject(new Error('Server tidak menjawab. Coba lagi.')); }, AUTH_TIMEOUT_MS);
                Net.send(Object.assign({ t: 'auth', game: Net.gameKey() }, payload));
            });
        },

        applyAuth(msg) {
            if (!msg || !msg.ok) throw new Error((msg && msg.error) || 'Login gagal.');
            const store = readStore();
            if (msg.session) store.session = msg.session;
            store.mode = 'user';
            this.mode = 'user';
            this.user = msg.user;
            this.save = msg.save || null;
            writeStore(Object.assign(store, { user: msg.user }));
            this.syncName();
            this.applySaveToGame();
            this.emit();
        },
        cacheUser() { const s = readStore(); s.user = this.user; writeStore(s); },
        syncName() {
            const Net = window.PandoraNet;
            if (Net && this.user && this.user.username) Net.playerName = this.user.username;
            window.dispatchEvent(new CustomEvent('pandora:player-name'));
        },

        // Sesi tersimpan dari kunjungan sebelumnya: dipulihkan tanpa membuka Google lagi
        async restore() {
            const s = readStore();
            if (!s.session) return false;
            this.pending = true;
            try {
                const msg = await this.authRequest({ session: s.session });
                if (!msg.ok) {
                    if (msg.expired) { delete s.session; s.mode = null; writeStore(s); }
                    return false;
                }
                this.applyAuth(msg);
                return true;
            } finally { this.pending = false; }
        },

        // Disiapkan saat layar login tampil, supaya klik tombol langsung membuka jendela Google
        // (browser hanya mengizinkan popup dari klik pemain)
        prepareGoogle() {
            if (!this.googleAvailable()) return Promise.resolve(false);
            return loadGis().then(() => {
                if (!this._tokenClient) {
                    this._tokenClient = google.accounts.oauth2.initTokenClient({
                        client_id: this.clientId(),
                        scope: 'openid email profile',
                        callback: (resp) => this._onToken(resp),
                        error_callback: (err) => this._onToken({ error: (err && err.type) || 'popup_closed' })
                    });
                }
                return true;
            });
        },
        loginGoogle() {
            return new Promise((resolve, reject) => {
                if (!this._tokenClient) { reject(new Error('Login Google belum siap. Coba lagi sebentar.')); return; }
                this._tokenWaiter = { resolve, reject };
                this._tokenClient.requestAccessToken({ prompt: '' });
            });
        },
        async _onToken(resp) {
            const w = this._tokenWaiter;
            this._tokenWaiter = null;
            if (!w) return;
            if (!resp || resp.error || !resp.access_token) {
                const closed = resp && /popup_closed|access_denied/.test(resp.error || '');
                w.reject(new Error(closed ? 'Login dibatalkan.' : 'Login Google gagal (' + ((resp && resp.error) || 'tanpa token') + ').'));
                return;
            }
            this.pending = true;
            try {
                const msg = await this.authRequest({ google: resp.access_token });
                // token Google hanya dipakai sekali untuk masuk; selanjutnya memakai sesi relay
                try { google.accounts.oauth2.revoke(resp.access_token, () => {}); } catch (_) {}
                this.applyAuth(msg);
                w.resolve(this.user);
            } catch (err) { w.reject(err); }
            finally { this.pending = false; }
        },

        playAsGuest() {
            this.mode = 'guest';
            this.user = null;
            this.save = null;
            const s = readStore();
            s.mode = 'guest';
            writeStore(s);
            this.emit();
        },

        async logout(silent) {
            this.flush();
            const s = readStore();
            const Net = window.PandoraNet;
            if (s.session && Net && Net.status === 'online') Net.send({ t: 'logout', session: s.session });
            writeStore({ mode: null });
            this.mode = null;
            this.user = null;
            this.save = null;
            if (window.PandoraFishing && PandoraFishing.resetProgress) PandoraFishing.resetProgress();
            if (!silent && typeof PandoraToast !== 'undefined') (window.PandoraNotice || PandoraToast).show('Kamu sudah keluar dari akun.', 'info');
            this.emit();
        },

        setUsername(name) {
            const Net = window.PandoraNet;
            if (!this.isUser() || !Net) return;
            Net.send({ t: 'profile', username: String(name || '').trim(), game: Net.gameKey() });
        },

        // ---------- simpanan ----------
        // Dompet permanen = bagian creel yang dibawa antar permainan
        wallet() {
            const d = this.save || {};
            return {
                coins: d.coins || 0, rods: d.rods || ['bambu'], baits: d.baits || ['cacing'], rodBait: d.rodBait || {},
                skins: d.skins || [], rodSkin: d.rodSkin || {},
                rod: d.rod || null, best: d.best || {}, seen: d.seen || {}, stats: d.stats || {},
                // isi tas ikan ikut tersimpan: keluar dari game tidak menghilangkan tangkapan
                items: Array.isArray(d.items) ? d.items.map(it => Object.assign({}, it)) : [], show: d.show || null
            };
        },
        applySaveToGame() {
            const F = window.PandoraFishing;
            if (F && F.applyWallet) F.applyWallet(this.wallet());
            this._lastCount = null;
        },

        // Dipanggil sistem memancing tiap creel berubah (beli, jual, tangkap)
        onCreelChanged(creel, rodId) {
            if (!this.isUser() || !creel) return;
            const prev = this.save || {};
            const stats = Object.assign({}, prev.stats || {});
            const count = creel.count || 0;
            if (this._lastCount != null && count > this._lastCount) stats.caught = (stats.caught || 0) + (count - this._lastCount);
            this._lastCount = count;
            const earned = Math.max(0, (creel.coins || 0) - (prev.coins || 0));
            if (earned) stats.earned = (stats.earned || 0) + earned;
            this.save = {
                coins: creel.coins || 0, rods: (creel.rods || []).slice(), baits: (creel.baits || []).slice(),
                rodBait: Object.assign({}, creel.rodBait || {}), rod: rodId || creel.rod || prev.rod || null,
                skins: (creel.skins || []).slice(), rodSkin: Object.assign({}, creel.rodSkin || {}),
                best: Object.assign({}, prev.best || {}, creel.best || {}), seen: Object.assign({}, prev.seen || {}, creel.seen || {}),
                stats,
                items: (creel.items || []).map(it => Object.assign({}, it)), show: creel.show || null
            };
            this.queueSave();
            this.emit();
        },
        resetSessionCount() { this._lastCount = 0; },
        queueSave() {
            clearTimeout(this._saveTimer);
            this._saveTimer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
        },
        flush() {
            clearTimeout(this._saveTimer);
            this._saveTimer = 0;
            const Net = window.PandoraNet;
            if (!this.isUser() || !this.save || !Net) return;
            if (Net.status !== 'online') { Net.connect().then(() => this.queueSave()).catch(() => {}); return; }
            Net.send({ t: 'save', data: this.save, seq: ++this._seq, game: Net.gameKey() });
        }
    };

    // tab disembunyikan / ditutup: simpanan yang tertunda langsung dikirim
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') Account.flush(); });
    window.addEventListener('pagehide', () => Account.flush());

    window.PandoraAccount = Account;
})();
