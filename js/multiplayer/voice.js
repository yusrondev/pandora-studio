/**
 * Obrolan suara room (PandoraVoice).
 *
 * Audio dikirim peer-to-peer lewat WebRTC (codec Opus) antar anggota room yang menyalakan voice.
 * Relay multiplayer hanya meneruskan sinyal (offer/answer/kandidat ICE) dan membagikan kredensial
 * TURN sementara; server TURN (coturn) di host yang sama menjadi jalur cadangan bila dua HP tidak
 * bisa tersambung langsung (NAT operator seluler).
 *
 * Kejernihan & kestabilan:
 * - mic memakai echo cancellation, noise suppression, dan auto gain bawaan browser
 * - Opus mono 48 kHz, FEC (pemulihan paket hilang) dan DTX (hemat data saat diam), 32 kbps
 *   (24 kbps bila banyak peserta), prioritas jaringan tinggi
 * - ICE restart otomatis saat jalur putus, koneksi dibuat ulang bila tetap gagal
 */
(function () {
    'use strict';

    const Net = window.PandoraNet;
    if (!Net) return;

    const STUN = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
    const BITRATE_FEW = 32000;
    const BITRATE_MANY = 24000;
    const CONNECT_TIMEOUT_MS = 12000;
    const DISCONNECT_GRACE_MS = 3000;
    const LEVEL_INTERVAL_MS = 110;
    const TALK_LEVEL = 0.035;       // ambang audioLevel (0..1) dianggap berbicara
    const TALK_HOLD_MS = 350;

    const listeners = {};
    function emit(type, data) { (listeners[type] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); }

    function toast(message, type) {
        const sink = window.PandoraNotice || (typeof PandoraToast !== 'undefined' ? PandoraToast : null);
        if (sink) sink.show(message, type || 'info');
    }

    function micError(e) {
        const n = e && e.name;
        if (n === 'NotAllowedError' || n === 'SecurityError') return 'Izin mikrofon ditolak. Izinkan mikrofon untuk situs ini di pengaturan browser (Safari: ikon aA › Pengaturan Situs Web › Mikrofon).';
        if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Mikrofon tidak ditemukan di perangkat ini.';
        if (n === 'NotReadableError' || n === 'AbortError') return 'Mikrofon sedang dipakai aplikasi lain (mis. panggilan WhatsApp). Tutup dulu, lalu coba lagi.';
        return 'Mikrofon tidak bisa dibuka' + (n ? ' (' + n + ')' : '') + '.';
    }

    // Atur parameter Opus di SDP: parameter di SDP kita memberi tahu lawan cara mengirim audio ke kita
    function tuneOpus(sdp, bitrate) {
        const m = sdp.match(/a=rtpmap:(\d+) opus\/48000/i);
        if (!m) return sdp;
        const pt = m[1];
        const want = { useinbandfec: '1', usedtx: '1', stereo: '0', 'sprop-stereo': '0', maxaveragebitrate: String(bitrate), maxplaybackrate: '48000', minptime: '10' };
        const re = new RegExp('a=fmtp:' + pt + ' ([^\\r\\n]*)');
        const line = sdp.match(re);
        const params = {};
        if (line) line[1].split(';').forEach(kv => { const [k, v] = kv.split('='); if (k) params[k.trim()] = (v || '').trim(); });
        Object.assign(params, want);
        const fmtp = 'a=fmtp:' + pt + ' ' + Object.keys(params).map(k => k + '=' + params[k]).join(';');
        if (line) return sdp.replace(re, fmtp);
        return sdp.replace(new RegExp('(a=rtpmap:' + pt + ' opus/48000[^\\r\\n]*\\r?\\n)', 'i'), '$1' + fmtp + '\r\n');
    }

    const Voice = {
        on: false,
        muted: false,
        joining: false,
        stream: null,
        peers: new Map(),      // id -> peer
        talking: new Set(),    // id yang sedang berbicara (termasuk Net.myId)
        _turn: null,           // { port, username, credential, until }
        _levelTimer: 0,
        _audioCtx: null,
        _localAnalyser: null,
        _lastTalk: new Map(),

        on_(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
        onChange(fn) { this.on_('change', fn); },
        onTalking(fn) { this.on_('talking', fn); },

        supported() {
            return !!(window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
        },
        // getUserMedia hanya tersedia di HTTPS (atau localhost)
        secure() { return window.isSecureContext !== false; },

        isTalking(id) { return this.talking.has(id); },
        peerState(id) { const p = this.peers.get(id); return p ? p.pc.connectionState : 'none'; },

        async toggle() { return this.on ? (this.leave(), false) : this.join(); },

        async join() {
            if (this.on || this.joining) return this.on;
            if (!Net.room) { toast('Masuk ke room dulu untuk memakai voice.', 'warning'); return false; }
            if (!this.secure()) { toast('Voice butuh koneksi aman (HTTPS). Pasang domain + HTTPS di server.', 'warning'); return false; }
            if (!this.supported()) { toast('Browser ini tidak mendukung voice chat.', 'warning'); return false; }
            this.joining = true;
            emit('change');
            const wasFullscreen = !!document.fullscreenElement;
            try {
                this.stream = await this._getMic();
            } catch (e) {
                this.joining = false;
                emit('change');
                console.warn('[Voice] mikrofon gagal', e);
                toast(micError(e), 'warning');
                return false;
            } finally {
                if (window.restoreFullscreenAfterPrompt) window.restoreFullscreenAfterPrompt(wasFullscreen);
            }
            if (!Net.room) { this.joining = false; this._stopStream(); emit('change'); return false; }
            this._prepStream();
            await this._ensureTurn();
            this.joining = false;
            this.on = true;
            this._startLevels();
            Net.send({ t: 'voice', on: true, mute: this.muted });
            this.sync();
            emit('change');
            return true;
        },

        leave(silent) {
            if (!this.on && !this.joining) return;
            this.on = false;
            this.joining = false;
            this.peers.forEach((p, id) => this._closePeer(id));
            this._stopStream();
            this._stopLevels();
            if (!silent) Net.send({ t: 'voice', on: false });
            emit('change');
        },

        setMuted(muted) {
            this.muted = !!muted;
            if (this.stream) this.stream.getAudioTracks().forEach(t => { t.enabled = !this.muted; });
            if (this.on) Net.send({ t: 'voice', on: true, mute: this.muted });
            if (this.muted) this.talking.delete(Net.myId);
            emit('change');
        },
        toggleMute() { this.setMuted(!this.muted); },

        _stopStream() {
            if (this.stream) this.stream.getTracks().forEach(t => { t.onended = null; t.stop(); });
            this.stream = null;
            this._localAnalyser = null;
        },

        // Mikrofon dengan pemrosesan suara; bila browser menolak constraint (Safari lama / perangkat tertentu)
        // dicoba ulang dengan {audio: true} biasa. Izin yang ditolak tidak dicoba ulang.
        async _getMic() {
            const md = navigator.mediaDevices;
            try {
                return await md.getUserMedia({
                    audio: {
                        echoCancellation: true,
                        noiseSuppression: true,
                        autoGainControl: true,
                        channelCount: 1,
                        sampleRate: { ideal: 48000 },
                        // Chrome: pemrosesan suara versi Google (lebih bersih di HP)
                        googEchoCancellation: true, googNoiseSuppression: true, googHighpassFilter: true
                    },
                    video: false
                });
            } catch (e) {
                if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) throw e;
                return md.getUserMedia({ audio: true, video: false });
            }
        },

        _prepStream() {
            if (!this.stream) return;
            this.stream.getAudioTracks().forEach(t => {
                t.enabled = !this.muted;
                t.contentHint = 'speech';
                // iOS: mikrofon diputus saat Safari ke latar belakang / panggilan masuk: buka lagi
                t.onended = () => this._reacquireMic();
            });
        },

        // Mikrofon putus di tengah voice: buka lagi lalu ganti track di semua koneksi (tanpa negosiasi ulang)
        async _reacquireMic() {
            if (!this.on || this._reacq) return;
            this._reacq = true;
            try {
                const s = await this._getMic();
                if (!this.on) { s.getTracks().forEach(t => t.stop()); return; }
                const old = this.stream;
                this.stream = s;
                this._prepStream();
                if (old) old.getTracks().forEach(t => { t.onended = null; t.stop(); });
                const track = s.getAudioTracks()[0];
                for (const peer of this.peers.values()) await this._attachLocal(peer, track);
                this._startLevels();
            } catch (e) {
                console.warn('[Voice] mikrofon gagal dibuka lagi', e);
                // tanpa gestur iOS bisa menolak: keluar supaya pemain bisa menyambung lagi lewat tombol voice
                this.leave();
                toast('Mikrofon terputus. Ketuk tombol voice untuk menyambung lagi.', 'warning');
            } finally {
                this._reacq = false;
            }
        },

        // Pasang track mikrofon ke transceiver audio koneksi (dipakai penjawab setelah offer diterima, dan saat mic diganti).
        // Penjawab tidak memakai addTrack sebelum offer: di Safari transceiver itu bisa tidak terpasang ke m-line offer
        // sehingga suara hanya satu arah.
        async _attachLocal(peer, track) {
            const pc = peer.pc;
            track = track || (this.stream && this.stream.getAudioTracks()[0]);
            if (!track || pc.signalingState === 'closed') return;
            const trs = pc.getTransceivers ? pc.getTransceivers().filter(t => !t.stopped && t.receiver && t.receiver.track && t.receiver.track.kind === 'audio') : [];
            if (!trs.length) {
                const has = pc.getSenders().some(sd => sd.track === track);
                if (!has) pc.addTrack(track, this.stream);
                return;
            }
            const tr = trs.find(t => t.mid != null) || trs[0];
            if (tr.sender.track !== track) { try { await tr.sender.replaceTrack(track); } catch (e) { console.warn('[Voice] replaceTrack gagal', e); } }
            if (tr.sender.setStreams) { try { tr.sender.setStreams(this.stream); } catch (e) { /* abaikan */ } }
            if (tr.direction !== 'sendrecv') { try { tr.direction = 'sendrecv'; } catch (e) { /* abaikan */ } }
        },

        // iOS menjeda audio pemain lain saat aplikasi ke latar belakang / pindah aplikasi: putar lagi
        _resumeAudio() {
            this.peers.forEach(peer => { if (peer.audio && peer.audio.paused && peer.audio.srcObject) peer.audio.play().catch(() => {}); });
            if (this._audioCtx && this._audioCtx.state !== 'running' && this._audioCtx.state !== 'closed') this._audioCtx.resume().catch(() => {});
        },

        // ---------- TURN ----------
        _ensureTurn() {
            if (this._turn && this._turn.until > Date.now() + 60000) return Promise.resolve(this._turn);
            return new Promise(resolve => {
                let done = false;
                const finish = (msg) => {
                    if (done) return;
                    done = true;
                    off();
                    if (msg && msg.username) {
                        this._turn = { host: msg.host, port: msg.port || 3478, username: msg.username, credential: msg.credential, until: Date.now() + (msg.ttl || 3600) * 1000 };
                    }
                    resolve(this._turn);
                };
                const handler = (msg) => finish(msg);
                const off = () => {
                    const arr = listeners.__turn || [];
                    const i = arr.indexOf(handler);
                    if (i >= 0) arr.splice(i, 1);
                };
                (listeners.__turn = listeners.__turn || []).push(handler);
                if (!Net.send({ t: 'turn' })) finish(null);
                setTimeout(() => finish(null), 2500);
            });
        },

        _iceServers() {
            const list = STUN.slice();
            const t = this._turn;
            if (t) {
                const host = t.host || location.hostname;
                const h = host.includes(':') ? '[' + host + ']' : host;
                list.unshift({
                    urls: ['turn:' + h + ':' + t.port + '?transport=udp', 'turn:' + h + ':' + t.port + '?transport=tcp'],
                    username: t.username,
                    credential: t.credential
                });
            }
            return list;
        },

        // ---------- Sinkron dengan anggota room ----------
        sync() {
            if (!this.on) return;
            const room = Net.room;
            if (!room) { this.leave(true); return; }
            const want = new Set();
            (room.players || []).forEach(p => {
                if (p.id !== Net.myId && p.vc) want.add(p.id);
            });
            this.peers.forEach((p, id) => { if (!want.has(id)) this._closePeer(id); });
            // pihak dengan id "lebih kecil" yang memulai offer; pihak lain menunggu
            want.forEach(id => { if (!this.peers.has(id) && this._isOfferer(id)) this._createPeer(id); });
            this._applyBitrate();
        },

        _isOfferer(id) { return String(Net.myId) < String(id); },

        _createPeer(id) {
            const pc = new RTCPeerConnection({ iceServers: this._iceServers(), bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' });
            const peer = { id, pc, offerer: this._isOfferer(id), audio: null, outCand: [], candTimer: 0, pendingCand: [], making: false, restarts: 0, discTimer: 0, connectTimer: 0 };
            this.peers.set(id, peer);
            const track = this.stream && this.stream.getAudioTracks()[0];
            if (track) {
                if (!pc.addTransceiver) pc.addTrack(track, this.stream);                                   // browser lama
                else if (peer.offerer) pc.addTransceiver(track, { direction: 'sendrecv', streams: [this.stream] });
                // penjawab: track dipasang ke transceiver dari offer (_attachLocal), lihat _onSignal
            }

            pc.onicecandidate = (e) => {
                if (!e.candidate) return;
                // kandidat dikumpulkan sebentar lalu dikirim sekaligus (hemat pesan relay)
                peer.outCand.push(e.candidate.toJSON ? e.candidate.toJSON() : e.candidate);
                if (!peer.candTimer) peer.candTimer = setTimeout(() => {
                    peer.candTimer = 0;
                    const c = peer.outCand.splice(0);
                    if (c.length) Net.send({ t: 'rtc', to: id, d: { c } });
                }, 90);
            };
            pc.ontrack = (e) => this._attachAudio(peer, e.streams[0] || new MediaStream([e.track]));
            pc.onnegotiationneeded = () => { if (peer.offerer) this._offer(peer); };
            pc.onconnectionstatechange = () => this._onState(peer);
            pc.oniceconnectionstatechange = () => this._onState(peer);
            peer.connectTimer = setTimeout(() => {
                if (this.peers.get(id) === peer && pc.connectionState !== 'connected') this._recreate(peer);
            }, CONNECT_TIMEOUT_MS);
            emit('change');
            return peer;
        },

        async _offer(peer, iceRestart) {
            const pc = peer.pc;
            if (peer.making) return;
            try {
                peer.making = true;
                const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
                offer.sdp = tuneOpus(offer.sdp, this._bitrate());
                if (pc.signalingState !== 'stable') return;
                await pc.setLocalDescription(offer);
                Net.send({ t: 'rtc', to: peer.id, d: { sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } } });
            } catch (e) {
                console.warn('[Voice] offer gagal', e);
            } finally {
                peer.making = false;
            }
        },

        async _onSignal(msg) {
            if (!this.on || !msg || !msg.d) return;
            const id = msg.from;
            const d = msg.d;
            let peer = this.peers.get(id);
            if (d.bye) {
                // lawan membuang koneksi lama: buang juga, pemberi offer langsung membuat yang baru
                if (peer) this._closePeer(id);
                this.sync();
                return;
            }
            if (!peer) {
                // offer dari peserta lain: buat koneksi di sisi penjawab
                if (!(d.sdp && d.sdp.type === 'offer')) {
                    // kandidat datang sebelum offer: tidak mungkin terjadi (urutan pesan WebSocket terjaga)
                    return;
                }
                peer = this._createPeer(id);
            }
            const pc = peer.pc;
            try {
                if (d.sdp) {
                    if (d.sdp.type === 'offer' && pc.signalingState !== 'stable') {
                        // tabrakan offer: penjawab mengalah (rollback), pemberi offer mengabaikan
                        if (peer.offerer) return;
                        await pc.setLocalDescription({ type: 'rollback' });
                    }
                    await pc.setRemoteDescription(d.sdp);
                    if (d.sdp.type === 'offer') {
                        await this._attachLocal(peer);
                        const answer = await pc.createAnswer();
                        answer.sdp = tuneOpus(answer.sdp, this._bitrate());
                        await pc.setLocalDescription(answer);
                        Net.send({ t: 'rtc', to: id, d: { sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } } });
                    }
                    this._applyBitrate(peer);
                    const queued = peer.pendingCand.splice(0);
                    for (const c of queued) { try { await pc.addIceCandidate(c); } catch (e) { /* kandidat usang */ } }
                }
                if (d.c) {
                    for (const c of d.c) {
                        if (!pc.remoteDescription) { peer.pendingCand.push(c); continue; }
                        try { await pc.addIceCandidate(c); } catch (e) { /* kandidat usang setelah restart */ }
                    }
                }
            } catch (e) {
                console.warn('[Voice] sinyal gagal', e);
            }
        },

        _onState(peer) {
            if (this.peers.get(peer.id) !== peer) return;
            const pc = peer.pc;
            const st = pc.connectionState || pc.iceConnectionState;
            if (st === 'connected') {
                clearTimeout(peer.discTimer); peer.discTimer = 0;
                clearTimeout(peer.connectTimer); peer.connectTimer = 0;
                peer.restarts = 0;
            } else if (st === 'disconnected') {
                // jalur sesaat hilang (ganti jaringan / sinyal lemah): tunggu sebentar lalu ICE restart
                if (!peer.discTimer) peer.discTimer = setTimeout(() => {
                    peer.discTimer = 0;
                    if (pc.connectionState === 'disconnected' || pc.iceConnectionState === 'disconnected') this._restart(peer);
                }, DISCONNECT_GRACE_MS);
            } else if (st === 'failed') {
                this._restart(peer);
            }
            emit('change');
        },

        _restart(peer) {
            if (!peer.offerer) return;   // pemberi offer yang memulai ulang
            peer.restarts++;
            if (peer.restarts > 2) { this._recreate(peer); return; }
            // kredensial TURN baru bila hampir kedaluwarsa
            this._ensureTurn().then(() => {
                if (this.peers.get(peer.id) !== peer) return;
                try { peer.pc.setConfiguration({ iceServers: this._iceServers(), bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require' }); } catch (e) { /* abaikan */ }
                this._offer(peer, true);
            });
        },

        // koneksi dibuang & dibuat ulang dari awal: lawan diberi tahu lebih dulu (urutan pesan relay terjaga)
        _recreate(peer) {
            const id = peer.id;
            this._closePeer(id);
            if (!this.on) return;
            Net.send({ t: 'rtc', to: id, d: { bye: 1 } });
            if (peer.offerer) this._createPeer(id);
        },

        _closePeer(id) {
            const peer = this.peers.get(id);
            if (!peer) return;
            this.peers.delete(id);
            clearTimeout(peer.candTimer); clearTimeout(peer.discTimer); clearTimeout(peer.connectTimer);
            try { peer.pc.close(); } catch (e) { /* abaikan */ }
            if (peer.audio) { peer.audio.srcObject = null; peer.audio.remove(); }
            this.talking.delete(id);
            emit('change');
        },

        _attachAudio(peer, stream) {
            if (!peer.audio) {
                const a = document.createElement('audio');
                a.autoplay = true;
                a.setAttribute('playsinline', '');
                a.style.display = 'none';
                document.body.appendChild(a);
                peer.audio = a;
            }
            if (peer.audio.srcObject !== stream) peer.audio.srcObject = stream;
            const play = peer.audio.play();
            if (play && play.catch) play.catch(() => { /* autoplay diblokir: diputar lagi pada sentuhan berikutnya (_resumeAudio) */ });
        },

        _bitrate() {
            let n = 0;
            if (Net.room && Net.room.players) Net.room.players.forEach(p => { if (p.vc && p.id !== Net.myId) n++; });
            return n > 3 ? BITRATE_MANY : BITRATE_FEW;
        },

        _applyBitrate(only) {
            const rate = this._bitrate();
            const apply = (peer) => {
                peer.pc.getSenders().forEach(sender => {
                    if (!sender.track || sender.track.kind !== 'audio' || !sender.getParameters) return;
                    const params = sender.getParameters();
                    if (!params.encodings || !params.encodings.length) return;
                    const enc = params.encodings[0];
                    if (enc.maxBitrate === rate && enc.priority === 'high') return;
                    enc.maxBitrate = rate;
                    enc.priority = 'high';
                    enc.networkPriority = 'high';
                    sender.setParameters(params).catch(() => { /* sebagian browser belum mendukung prioritas */ });
                });
            };
            if (only) apply(only); else this.peers.forEach(apply);
        },

        // ---------- Indikator berbicara ----------
        _startLevels() {
            this._stopLevels();
            try {
                const Ctx = window.AudioContext || window.webkitAudioContext;
                if (Ctx && this.stream) {
                    if (!this._audioCtx || this._audioCtx.state === 'closed') this._audioCtx = new Ctx();
                    if (this._audioCtx.state === 'suspended') this._audioCtx.resume().catch(() => {});
                    const src = this._audioCtx.createMediaStreamSource(this.stream);
                    const an = this._audioCtx.createAnalyser();
                    an.fftSize = 512;
                    src.connect(an);
                    this._localAnalyser = { an, buf: new Float32Array(an.fftSize), src };
                }
            } catch (e) { this._localAnalyser = null; }
            this._levelTimer = setInterval(() => this._pollLevels(), LEVEL_INTERVAL_MS);
        },

        _stopLevels() {
            clearInterval(this._levelTimer);
            this._levelTimer = 0;
            if (this._localAnalyser) { try { this._localAnalyser.src.disconnect(); } catch (e) { /* abaikan */ } }
            this._localAnalyser = null;
            if (this.talking.size) { this.talking.clear(); emit('talking', this.talking); }
        },

        _pollLevels() {
            const now = performance.now();
            const levels = new Map();
            if (this._localAnalyser && !this.muted) {
                const { an, buf } = this._localAnalyser;
                an.getFloatTimeDomainData(buf);
                let sum = 0;
                for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
                levels.set(Net.myId, Math.sqrt(sum / buf.length) * 2.2);
            }
            this.peers.forEach((peer, id) => {
                const r = peer.pc.getReceivers ? peer.pc.getReceivers().find(x => x.track && x.track.kind === 'audio') : null;
                if (!r || !r.getSynchronizationSources) return;
                const src = r.getSynchronizationSources()[0];
                if (src && now - (src.timestamp || 0) < 1000) levels.set(id, src.audioLevel || 0);
            });
            let changed = false;
            levels.forEach((lvl, id) => { if (lvl >= TALK_LEVEL) this._lastTalk.set(id, now); });
            const ids = new Set([Net.myId, ...this.peers.keys()]);
            ids.forEach(id => {
                const talk = now - (this._lastTalk.get(id) || -1e9) < TALK_HOLD_MS && (id !== Net.myId || !this.muted);
                if (talk !== this.talking.has(id)) { changed = true; if (talk) this.talking.add(id); else this.talking.delete(id); }
            });
            this.talking.forEach(id => { if (!ids.has(id)) { this.talking.delete(id); changed = true; } });
            if (changed) emit('talking', this.talking);
        }
    };

    // ---------- Ikatan jaringan ----------
    Net.on('turn', (msg) => (listeners.__turn || []).slice().forEach(fn => fn(msg)));
    Net.on('rtc', (msg) => Voice._onSignal(msg));
    Net.on('voice', () => { Voice.sync(); emit('change'); });
    Net.on('room', () => { if (Voice.on) Voice.sync(); emit('change'); });
    Net.on('closed', () => Voice.leave(true));
    // kembali dari aplikasi lain (iOS): audio pemain lain diputar lagi, mic yang terputus dibuka lagi
    document.addEventListener('visibilitychange', () => {
        if (document.hidden || !Voice.on) return;
        Voice._resumeAudio();
        const t = Voice.stream && Voice.stream.getAudioTracks()[0];
        if (!t || t.readyState === 'ended') Voice._reacquireMic();
    });
    window.addEventListener('pageshow', () => { if (Voice.on) Voice._resumeAudio(); });
    ['pointerdown', 'touchend'].forEach(type => window.addEventListener(type, () => { if (Voice.on) Voice._resumeAudio(); }, { capture: true, passive: true }));
    // keluar room / putus: koneksi suara ikut ditutup
    const origLeave = Net.leaveRoom ? Net.leaveRoom.bind(Net) : null;
    if (origLeave) Net.leaveRoom = function () { Voice.leave(); return origLeave.apply(null, arguments); };
    const origDisconnect = Net.disconnect ? Net.disconnect.bind(Net) : null;
    if (origDisconnect) Net.disconnect = function () { Voice.leave(true); return origDisconnect.apply(null, arguments); };
    Net.on('status', (st) => { if (st === 'offline') Voice.leave(true); });

    window.PandoraVoice = Voice;
})();
