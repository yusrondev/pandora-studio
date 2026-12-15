#!/usr/bin/env node
/* =========================================================
   PANDORA MULTIPLAYER RELAY (Node.js, tanpa dependensi)
   Mengelola room: satu host + beberapa joiner. Server hanya menyimpan lobby
   (nama, karakter, siap) dan meneruskan pesan permainan antar pemain di room
   yang sama. Bila host keluar, anggota lain menjadi host (room tetap berjalan). Pemain yang
   terputus (refresh, tab ditutup, sinyal hilang) disimpan kursinya selama REJOIN_SEC detik
   dan bisa masuk lagi dengan id yang sama.

   Jalankan:   node server.js            (port 8787)
               PORT=9000 node server.js
   Klien terhubung ke ws://<host>:8787/ atau lewat proxy nginx di /mp

   Mode launcher (Play.bat di folder build):
               node deploy/multiplayer-server.js --static <folder-build> [--open]
   Melayani file game DAN relay di /mp pada satu port (127.0.0.1:8765-8785), jadi satu
   tunnel (cloudflared/ngrok) cukup untuk bermain online bersama.
   ========================================================= */
'use strict';

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function argValue(name) {
    const i = process.argv.indexOf(name);
    return i >= 0 ? process.argv[i + 1] : undefined;
}
const STATIC_ROOT = argValue('--static') || process.env.STATIC_ROOT || '';
const OPEN_BROWSER = process.argv.includes('--open');
const PORT = parseInt(process.env.PORT || process.env.PANDORA_MP_PORT || (STATIC_ROOT ? '8765' : '8787'), 10);
// Mode launcher hanya mendengarkan di komputer ini; tunnel yang membukanya ke luar
const HOST = process.env.HOST || (STATIC_ROOT ? '127.0.0.1' : '0.0.0.0');
const PORT_TRIES = STATIC_ROOT && !process.env.PORT ? 21 : 1;
const MAX_PLAYERS = 8;
const REJOIN_MS = Math.max(0, parseInt(process.env.REJOIN_SEC || '300', 10) || 0) * 1000;
const MAX_ROOMS = 500;
const MAX_FRAME_BYTES = 64 * 1024;
const MAX_MSGS_PER_SEC = 60;          // Paket posisi ~15/detik; sisanya ruang untuk aksi & chat
const PING_INTERVAL_MS = 15000;
const NAME_MAX = 18;
const CHAT_MAX = 160;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Tanpa I, O, 0, 1 yang mudah tertukar
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const rooms = new Map();   // code -> room
let nextClientId = 1;

// ---------- WebSocket minimal (RFC 6455) ----------
function encodeFrame(text) {
    const payload = Buffer.from(text, 'utf8');
    const len = payload.length;
    let header;
    if (len < 126) {
        header = Buffer.from([0x81, len]);
    } else if (len < 65536) {
        header = Buffer.alloc(4);
        header[0] = 0x81; header[1] = 126; header.writeUInt16BE(len, 2);
    } else {
        header = Buffer.alloc(10);
        header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2);
    }
    return Buffer.concat([header, payload]);
}

function controlFrame(opcode, payload = Buffer.alloc(0)) {
    return Buffer.concat([Buffer.from([0x80 | opcode, payload.length]), payload]);
}

class Client {
    constructor(socket) {
        this.id = 'p' + (nextClientId++).toString(36);
        this.socket = socket;
        this.buffer = Buffer.alloc(0);
        this.fragments = [];
        this.alive = true;
        this.closed = false;
        this.room = null;
        this.seatKey = null;     // rahasia kursi di room, untuk masuk lagi setelah terputus
        this.name = 'Petarung';
        this.char = 'red';
        this.ready = false;
        this.game = '';          // game yang sedang dibuka (dari 'hello'): daftar pemain online per game
        this.present = false;    // true setelah 'hello': tampil di daftar Pemain Online
        this.pid = '';           // id perangkat (dari 'hello'): sambungan lama perangkat yang sama tidak ikut terdaftar
        this.helloAt = 0;
        this.activity = null;    // { act: 'solo', where } saat bermain sendiri (tanpa room)
        this.dmHits = [];
        this.lastInviteAt = 0;
        this.msgWindowStart = Date.now();
        this.msgCount = 0;
        this.user = null;        // akun yang login (null = tamu)
        this.accountHits = [];
        this.voice = 0;          // obrolan suara room: 0 mati, 1 aktif, 2 aktif tapi mic dibisukan
        this.rtcHits = [];
    }

    // sinyal WebRTC (offer/answer/kandidat ICE) dibatasi terpisah dari paket posisi
    rtcRateOk() {
        const now = Date.now();
        this.rtcHits = this.rtcHits.filter(t => now - t < 5000);
        if (this.rtcHits.length >= 120) return false;
        this.rtcHits.push(now);
        return true;
    }

    // pesan pribadi dari lobby: 8 per 10 detik
    dmRateOk() {
        const now = Date.now();
        this.dmHits = this.dmHits.filter(t => now - t < 10000);
        if (this.dmHits.length >= 8) return false;
        this.dmHits.push(now);
        return true;
    }

    // pesan akun (login, simpan) dibatasi terpisah: 12 per 10 detik
    accountRateOk() {
        const now = Date.now();
        this.accountHits = this.accountHits.filter(t => now - t < 10000);
        if (this.accountHits.length >= 12) return false;
        this.accountHits.push(now);
        return true;
    }

    send(obj) {
        if (this.closed) return;
        try { this.socket.write(encodeFrame(typeof obj === 'string' ? obj : JSON.stringify(obj))); } catch (e) { /* soket sudah putus */ }
    }

    close(code = 1000) {
        if (this.closed) return;
        const payload = Buffer.alloc(2);
        payload.writeUInt16BE(code, 0);
        try { this.socket.write(controlFrame(0x8, payload)); } catch (e) { /* abaikan */ }
        this.socket.end();
        this.onGone();
    }

    onGone() {
        if (this.closed) return;
        this.closed = true;
        leaveRoom(this, 'disconnect');
        if (this.present) presenceChanged(this.game);
    }

    onData(chunk) {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        while (this.buffer.length >= 2) {
            const b0 = this.buffer[0];
            const b1 = this.buffer[1];
            const fin = (b0 & 0x80) !== 0;
            const opcode = b0 & 0x0f;
            const masked = (b1 & 0x80) !== 0;
            let len = b1 & 0x7f;
            let offset = 2;
            if (len === 126) {
                if (this.buffer.length < 4) return;
                len = this.buffer.readUInt16BE(2);
                offset = 4;
            } else if (len === 127) {
                if (this.buffer.length < 10) return;
                const big = this.buffer.readBigUInt64BE(2);
                if (big > BigInt(MAX_FRAME_BYTES)) return this.close(1009);
                len = Number(big);
                offset = 10;
            }
            if (len > MAX_FRAME_BYTES) return this.close(1009);
            // Klien wajib menyamarkan frame
            if (!masked) return this.close(1002);
            if (this.buffer.length < offset + 4 + len) return;
            const mask = this.buffer.slice(offset, offset + 4);
            const payload = Buffer.from(this.buffer.slice(offset + 4, offset + 4 + len));
            for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
            this.buffer = this.buffer.slice(offset + 4 + len);

            if (opcode === 0x8) { this.close(1000); return; }
            if (opcode === 0x9) { try { this.socket.write(controlFrame(0xA, payload.slice(0, 125))); } catch (e) {} continue; }
            if (opcode === 0xA) { this.alive = true; continue; }
            if (opcode === 0x1 || opcode === 0x2 || opcode === 0x0) {
                this.fragments.push(payload);
                const total = this.fragments.reduce((n, f) => n + f.length, 0);
                if (total > MAX_FRAME_BYTES) return this.close(1009);
                if (!fin) continue;
                const text = Buffer.concat(this.fragments).toString('utf8');
                this.fragments = [];
                this.alive = true;
                if (!this.rateOk()) continue;
                let msg;
                try { msg = JSON.parse(text); } catch (e) { continue; }
                if (msg && typeof msg === 'object') handleMessage(this, msg, text);
            }
        }
    }

    rateOk() {
        const now = Date.now();
        if (now - this.msgWindowStart >= 1000) {
            this.msgWindowStart = now;
            this.msgCount = 0;
        }
        this.msgCount++;
        return this.msgCount <= MAX_MSGS_PER_SEC;
    }
}

// ---------- Room ----------
function cleanName(value, fallback) {
    const name = String(value == null ? '' : value).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, NAME_MAX);
    return name || fallback;
}

// ikan yang dipamerkan di pinggang (lobby): [jenis, panjang cm] atau null
function cleanShow(v) {
    if (!Array.isArray(v)) return null;
    const sp = cleanId(v[0], '');
    const cm = Number(v[1]);
    if (!sp || !isFinite(cm)) return null;
    return [sp, Math.max(5, Math.min(200, Math.round(cm)))];
}

function cleanId(value, fallback) {
    const id = String(value == null ? '' : value).replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 48);
    return id || fallback;
}

function makeCode() {
    for (let attempt = 0; attempt < 50; attempt++) {
        let code = '';
        const bytes = crypto.randomBytes(5);
        for (let i = 0; i < 5; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
        if (!rooms.has(code)) return code;
    }
    return null;
}

function publicPlayer(c) {
    const p = { id: c.id, name: c.name, char: c.char, ready: c.ready };
    if (c.gear) p.gear = c.gear;
    if (c.show) p.show = c.show;
    if (c.voice) p.vc = c.voice;
    if (c.user) { p.acc = 1; if (c.user.avatar) p.av = c.user.avatar; }
    return p;
}

// ---------- Mode challenge ----------
// Aturan room dipilih host di lobby. 'free' = free roam tanpa aturan. Challenge lain berjalan dengan timer;
// skor dihitung server dari tangkapan ('fnote') yang dikirim pemain, pemenang & peringkat diumumkan di akhir.
//   target: pertama yang menangkap jenis ikan 'sp' menang (waktu habis = tidak ada pemenang)
//   most  : tangkapan terbanyak saat waktu habis (seri: total berat)
//   heavy : ikan terberat (satu ekor) saat waktu habis
const CH_MODES = ['free', 'target', 'most', 'heavy'];
const CH_MINUTES = [3, 5, 10, 15];
const CH_BACK_MS = 10000;   // challenge selesai: papan peringkat tampil sebentar lalu semua kembali ke lobby
function cleanRule(r, prev) {
    const base = prev || { mode: 'free', sp: null, min: 5 };
    if (!r || typeof r !== 'object') return base;
    const mode = CH_MODES.includes(r.mode) ? r.mode : base.mode;
    const min = CH_MINUTES.includes(+r.min) ? +r.min : base.min;
    const sp = r.sp == null ? base.sp : cleanId(r.sp, null);
    return { mode, sp: mode === 'target' ? (sp || 'Mas') : sp, min };
}
function chScore(ch, c) {
    let s = ch.scores.get(c.id);
    if (!s) { s = { id: c.id, name: c.name, char: c.char, n: 0, g: 0, best: 0, bestSp: null, hit: 0 }; ch.scores.set(c.id, s); }
    s.name = c.name;
    return s;
}
function chRanking(ch) {
    const list = Array.from(ch.scores.values());
    const key = s => ch.mode === 'heavy' ? [s.best, s.n] : [s.n, s.g];
    list.sort((a, b) => {
        if (ch.winner) { if (a.id === ch.winner) return -1; if (b.id === ch.winner) return 1; }
        const ka = key(a), kb = key(b);
        return (kb[0] - ka[0]) || (kb[1] - ka[1]) || (a.hit - b.hit);
    });
    return list.map(s => ({ id: s.id, name: s.name, char: s.char, n: s.n, g: s.g, best: s.best, bestSp: s.bestSp }));
}
function chPublic(room) {
    const ch = room.ch;
    if (!ch) return null;
    return { mode: ch.mode, sp: ch.sp, min: ch.min, left: Math.max(0, ch.endsAt - Date.now()), done: ch.done, winner: ch.winner || null, reason: ch.reason || null, rank: chRanking(ch) };
}
function chStart(room) {
    chStop(room);
    const r = room.rule || { mode: 'free' };
    if (r.mode === 'free') return;
    const ch = { mode: r.mode, sp: r.sp, min: r.min, endsAt: Date.now() + r.min * 60000, scores: new Map(), done: false, winner: null, timer: null };
    room.ch = ch;
    room.members.forEach(c => chScore(ch, c));
    ch.timer = setTimeout(() => chFinish(room, 'time'), r.min * 60000);
}
function chStop(room) {
    if (room.ch) { clearTimeout(room.ch.timer); clearTimeout(room.ch.backTimer); }
    room.ch = null;
}
// permainan selesai, semua pemain kembali ke lobby (host menekan "Kembali ke Lobby" atau challenge berakhir)
function endMatch(room) {
    if (!room.started) return;
    // Pemain yang baru selesai bermain bersama tetap Ready: host bisa langsung memilih map berikutnya
    room.started = false;
    chStop(room);
    broadcast(room, { t: 'end' });
    syncRoom(room);
    roomPresenceChanged(room);
}
function chFinish(room, reason) {
    const ch = room.ch;
    if (!ch || ch.done) return;
    ch.done = true;
    ch.reason = reason;
    clearTimeout(ch.timer); ch.timer = null;
    ch.endsAt = Date.now();
    // waktu habis: pemenang = peringkat teratas yang punya skor (mode buru ikan tanpa tangkapan target = tanpa pemenang)
    if (!ch.winner && ch.mode !== 'target') {
        const top = chRanking(ch)[0];
        if (top && (ch.mode === 'heavy' ? top.best > 0 : top.n > 0)) ch.winner = top.id;
    }
    broadcast(room, Object.assign({ t: 'ch-end', back: CH_BACK_MS }, chPublic(room)));
    ch.backTimer = setTimeout(() => { if (room.ch === ch) endMatch(room); }, CH_BACK_MS);
}
// tangkapan pemain (pesan 'fnote' yang juga diteruskan ke pemain lain sebagai notifikasi)
function chCatch(room, client, msg) {
    const ch = room.ch;
    if (!ch || ch.done) return;
    const g = Math.max(0, Math.min(500000, Math.round(+msg.g || 0)));
    const sp = cleanId(msg.sp, '');
    const s = chScore(ch, client);
    s.n++; s.g += g; s.hit = Date.now();
    if (g > s.best) { s.best = g; s.bestSp = sp; }
    if (ch.mode === 'target' && sp === ch.sp) { ch.winner = client.id; chFinish(room, 'target'); return; }
    broadcast(room, { t: 'ch', left: Math.max(0, ch.endsAt - Date.now()), rank: chRanking(ch), by: client.id, sp, g });
}

function roomSnapshot(room) {
    return {
        t: 'room',
        code: room.code,
        hostId: room.host ? room.host.id : null,
        match: room.match,
        name: room.name,
        game: room.game,
        stage: room.stage,
        stageName: room.stageName,
        started: room.started,
        isPublic: room.isPublic,
        max: MAX_PLAYERS,
        rule: room.rule || { mode: 'free', sp: null, min: 5 },
        ch: room.started ? chPublic(room) : null,
        players: room.members.map(publicPlayer)
    };
}

function broadcast(room, obj, except = null) {
    const text = typeof obj === 'string' ? obj : JSON.stringify(obj);
    room.members.forEach(c => { if (c !== except) c.send(text); });
}

function syncRoom(room) {
    const snap = roomSnapshot(room);
    room.members.forEach(c => c.send(Object.assign({ you: c.id }, snap)));
}

function seatCount(room) { return room.members.length + room.away.size; }

function dropRoom(room) {
    chStop(room);
    room.away.forEach(seat => clearTimeout(seat.timer));
    room.away.clear();
    rooms.delete(room.code);
}

// Kursi pemain yang terputus: disimpan sampai ia masuk lagi atau waktunya habis
function holdSeat(room, client) {
    const key = client.seatKey;
    const seat = { id: client.id, name: client.name, char: client.char, gear: client.gear, show: client.show || null, ready: client.ready };
    seat.timer = setTimeout(() => {
        room.away.delete(key);
        if (!seatCount(room)) dropRoom(room);
    }, REJOIN_MS);
    seat.timer.unref();
    room.away.set(key, seat);
}

// reason 'disconnect' = tidak disengaja (kursi disimpan); selain itu pemain benar-benar keluar
function leaveRoom(client, reason) {
    const room = client.room;
    if (!room) return;
    const hold = reason === 'disconnect' && REJOIN_MS > 0 && !!client.seatKey;
    if (hold) holdSeat(room, client);
    client.room = null;
    client.seatKey = null;
    client.ready = false;
    client.voice = 0;
    room.members = room.members.filter(c => c !== client);
    const wasHost = room.host === client;
    if (wasHost) room.host = room.members[0] || null;   // host pindah: permainan pemain lain tidak berhenti
    if (!seatCount(room)) { dropRoom(room); return; }
    broadcast(room, { t: 'left', id: client.id, name: client.name, away: hold || undefined });
    syncRoom(room);
    if (wasHost && room.host) broadcast(room, { t: 'host', id: room.host.id, name: room.host.name });
    roomPresenceChanged(room);
}

function joinRoom(client, room) {
    client.room = room;
    client.ready = false;
    client.seatKey = crypto.randomBytes(24).toString('base64url');
    room.members.push(client);
    if (!room.host) room.host = client;
    client.send({ t: 'seat', code: room.code, key: client.seatKey, hold: REJOIN_MS / 1000 });
    broadcast(room, { t: 'joined', id: client.id, name: client.name }, client);
    syncRoom(room);
    roomPresenceChanged(room);
}

// Masuk lagi ke kursi lama setelah refresh / sambungan putus
function resumeSeat(client, code, key) {
    const room = rooms.get(code);
    const fail = () => client.send({ t: 'resume-failed', code, reason: room ? 'expired' : 'not-found' });
    if (!room || !key) return fail();
    // sambungan lama belum terdeteksi putus (atau game dibuka di tab lain): kursinya diambil alih
    const live = room.members.find(c => c.seatKey === key);
    if (live && live !== client) {
        live.send({ t: 'closed', reason: 'replaced' });
        leaveRoom(live, 'disconnect');
        live.id = 'p' + (nextClientId++).toString(36);
    }
    if (live !== client) {
        const seat = room.away.get(key);
        if (!seat) return fail();
        if (client.room) leaveRoom(client, 'leave');
        clearTimeout(seat.timer);
        room.away.delete(key);
        client.id = seat.id;
        client.name = client.user ? cleanName(client.user.username, seat.name) : seat.name;
        client.char = seat.char;
        if (seat.gear) client.gear = seat.gear;
        if (seat.show !== undefined) client.show = seat.show;
        client.ready = seat.ready;
        client.seatKey = key;
        client.room = room;
        room.members.push(client);
        if (!room.host) room.host = client;
        if (room.started && !room.startPlayers.some(p => p.id === client.id)) room.startPlayers.push(publicPlayer(client));
        broadcast(room, { t: 'joined', id: client.id, name: client.name, back: true }, client);
    }
    syncRoom(room);
    client.send({ t: 'resumed', id: client.id, code, match: room.match, started: room.started, stage: room.stage, hostId: room.host.id, players: room.startPlayers });
    roomPresenceChanged(room);
}

function listRooms(game) {
    const list = [];
    rooms.forEach(room => {
        if (!room.isPublic || room.started || !room.host || seatCount(room) >= MAX_PLAYERS) return;
        if (game && room.game && room.game !== game) return;
        list.push({ code: room.code, name: room.name, host: room.host.name, stageName: room.stageName || room.stage, players: room.members.length, max: MAX_PLAYERS });
    });
    return list.slice(0, 50);
}

// ---------- Pemain online (lobby utama) ----------
// Klien yang mengirim 'hello' tampil di daftar Pemain Online milik game yang sama. Perubahan
// (masuk, keluar, ganti room) dikirim ulang ke semua klien game itu, digabung tiap 400 ms.
const presenceTimers = new Map();   // game -> timeout

function presenceStatus(c) {
    if (!c.room) return c.activity && c.activity.act === 'solo' ? 'playing' : 'lobby';
    return c.room.started ? 'playing' : 'room';
}

// Map yang sedang dimainkan / dipilih (untuk keterangan "Bermain di <map>")
function presenceWhere(c) {
    if (c.room) return c.room.stageName || c.room.stage || null;
    return c.activity && c.activity.where ? c.activity.where : null;
}

// Satu orang = satu baris: akun yang sama / perangkat yang sama hanya diwakili sambungan terbarunya
// (tab lama atau soket yang belum terdeteksi putus tidak muncul sebagai pemain lain)
function presenceKey(c) {
    if (c.user) return 'u' + c.user.id;
    if (c.pid) return 'd' + c.pid;
    return 'c' + c.id;
}

function onlineEntries(game) {
    const byKey = new Map();
    clients.forEach(c => {
        if (c.closed || !c.present || c.game !== game) return;
        const key = presenceKey(c);
        const prev = byKey.get(key);
        if (!prev || c.helloAt >= prev.helloAt) byKey.set(key, c);
    });
    const list = [];
    byKey.forEach((c, key) => {
        list.push({
            key,
            p: {
                id: c.id, name: c.name, char: c.char, status: presenceStatus(c),
                acc: c.user ? 1 : undefined, av: c.user && c.user.avatar ? c.user.avatar : undefined,
                room: c.room ? c.room.code : null,
                roomPlayers: c.room ? c.room.members.length : 0,
                where: presenceWhere(c) || undefined,
                solo: !c.room && c.activity && c.activity.act === 'solo' ? 1 : undefined
            }
        });
    });
    return list;
}

// Daftar untuk satu penerima: dirinya sendiri (akun / perangkat yang sama) tidak ikut
function onlineFor(entries, viewer) {
    const own = presenceKey(viewer);
    return entries.filter(e => e.key !== own && e.p.id !== viewer.id).map(e => e.p).slice(0, 300);
}

function onlineList(game, viewer) {
    return onlineFor(onlineEntries(game), viewer);
}

function presenceChanged(game) {
    if (presenceTimers.has(game)) return;
    presenceTimers.set(game, setTimeout(() => {
        presenceTimers.delete(game);
        const entries = onlineEntries(game);
        clients.forEach(c => {
            if (!c.closed && c.present && c.game === game) c.send({ t: 'online', you: c.id, players: onlineFor(entries, c) });
        });
    }, 400));
}

function roomPresenceChanged(room) {
    const games = new Set();
    room.members.forEach(c => { if (c.present) games.add(c.game); });
    games.forEach(presenceChanged);
}


// =========================================================
// AKUN PEMAIN (login Google + simpanan permanen)
// Login: klien mendapat access token Google (Google Identity Services), server memeriksanya ke
// Google (audience = Client ID game ini), lalu memberi sesi sendiri yang disimpan klien.
// Simpanan per game: koin, joran & umpan yang dibeli, rekor & koleksi ikan, statistik.
// Penyimpanan: SQLite bawaan Node (node:sqlite, Node 22.13+); Node lama memakai file JSON.
// Folder data: STATE_DIRECTORY (systemd) / PANDORA_DATA_DIR / <folder server>/data
// =========================================================
const SESSION_DAYS = 60;
const SAVE_MAX_BYTES = 48 * 1024;
const DATA_DIR = process.env.STATE_DIRECTORY || process.env.PANDORA_DATA_DIR || path.join(__dirname, 'data');

function readGoogleClientId() {
    if (process.env.GOOGLE_CLIENT_ID) return process.env.GOOGLE_CLIENT_ID.trim();
    const candidates = [path.join(__dirname, 'account.json'), path.join(__dirname, '..', '..', 'config', 'project.json')];
    for (const file of candidates) {
        try {
            const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (cfg && typeof cfg.googleClientId === 'string' && cfg.googleClientId.trim()) return cfg.googleClientId.trim();
        } catch (e) { /* tidak ada */ }
    }
    return '';
}
const GOOGLE_CLIENT_ID = readGoogleClientId();

// ---------- Voice: kredensial TURN sementara (coturn "use-auth-secret") ----------
// Rahasia dibaca dari systemd LoadCredential (turn-secret), env TURN_SECRET, atau <folder server>/turn.json.
// Alamat TURN: env TURN_HOST (IP publik, wajib di balik CDN); bila kosong klien memakai host halaman sendiri.
function readTurnConfig() {
    let secret = process.env.TURN_SECRET || '';
    if (!secret && process.env.CREDENTIALS_DIRECTORY) {
        try { secret = fs.readFileSync(path.join(process.env.CREDENTIALS_DIRECTORY, 'turn-secret'), 'utf8').trim(); } catch (e) { /* tidak ada */ }
    }
    let port = parseInt(process.env.TURN_PORT || '3478', 10);
    try {
        const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'turn.json'), 'utf8'));
        if (!secret && cfg.secret) secret = String(cfg.secret);
        if (cfg.port) port = parseInt(cfg.port, 10) || port;
    } catch (e) { /* tidak ada */ }
    return { secret, port };
}
const TURN = readTurnConfig();
const TURN_TTL_SEC = 6 * 3600;
function turnCredentials(client) {
    if (!TURN.secret) return { t: 'turn', ice: null };
    const username = (Math.floor(Date.now() / 1000) + TURN_TTL_SEC) + ':' + client.id;
    const credential = crypto.createHmac('sha1', TURN.secret).update(username).digest('base64');
    return { t: 'turn', host: process.env.TURN_HOST || undefined, port: TURN.port, username, credential, ttl: TURN_TTL_SEC };
}

const AccountStore = (() => {
    try { fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 }); } catch (e) { /* dicek saat menulis */ }
    let sqlite = null;
    try {
        // Peringatan "experimental" dari Node tidak perlu memenuhi log layanan
        const origEmit = process.emitWarning;
        process.emitWarning = (w, ...rest) => { if (String(w && w.message || w).includes('SQLite')) return; return origEmit.call(process, w, ...rest); };
        sqlite = require('node:sqlite');
        process.emitWarning = origEmit;
    } catch (e) { sqlite = null; }

    if (sqlite && sqlite.DatabaseSync) {
        const db = new sqlite.DatabaseSync(path.join(DATA_DIR, 'accounts.db'));
        db.exec(`
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                provider TEXT NOT NULL,
                subject TEXT NOT NULL,
                email TEXT,
                name TEXT,
                username TEXT NOT NULL,
                avatar TEXT,
                created_at INTEGER NOT NULL,
                last_login INTEGER NOT NULL,
                UNIQUE (provider, subject)
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at INTEGER NOT NULL,
                expires_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
            CREATE TABLE IF NOT EXISTS saves (
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                game TEXT NOT NULL,
                data TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (user_id, game)
            );
        `);
        const q = {
            userBySub: db.prepare('SELECT * FROM users WHERE provider = ? AND subject = ?'),
            userById: db.prepare('SELECT * FROM users WHERE id = ?'),
            insertUser: db.prepare('INSERT INTO users (provider, subject, email, name, username, avatar, created_at, last_login) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
            touchUser: db.prepare('UPDATE users SET email = ?, name = ?, avatar = ?, last_login = ? WHERE id = ?'),
            setUsername: db.prepare('UPDATE users SET username = ? WHERE id = ?'),
            insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'),
            session: db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?'),
            deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
            purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
            getSave: db.prepare('SELECT data, updated_at FROM saves WHERE user_id = ? AND game = ?'),
            putSave: db.prepare('INSERT INTO saves (user_id, game, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, game) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
        };
        setInterval(() => { try { q.purgeSessions.run(Date.now()); } catch (e) {} }, 6 * 3600 * 1000).unref();
        return {
            kind: 'sqlite',
            upsertUser(provider, sub, info) {
                const now = Date.now();
                const found = q.userBySub.get(provider, sub);
                if (found) {
                    q.touchUser.run(info.email || found.email, info.name || found.name, info.avatar || found.avatar, now, found.id);
                    return q.userById.get(found.id);
                }
                const r = q.insertUser.run(provider, sub, info.email || null, info.name || null, info.username, info.avatar || null, now, now);
                return q.userById.get(Number(r.lastInsertRowid));
            },
            userById(id) { return q.userById.get(id) || null; },
            setUsername(id, name) { q.setUsername.run(name, id); },
            createSession(userId, hash, expires) { q.insertSession.run(hash, userId, Date.now(), expires); },
            session(hash) { return q.session.get(hash) || null; },
            deleteSession(hash) { q.deleteSession.run(hash); },
            getSave(userId, game) { const r = q.getSave.get(userId, game); return r ? { data: r.data, updatedAt: r.updated_at } : null; },
            putSave(userId, game, json) { q.putSave.run(userId, game, json, Date.now()); }
        };
    }

    // Cadangan tanpa SQLite: satu file JSON, ditulis atomik (tulis file sementara lalu ganti nama)
    const file = path.join(DATA_DIR, 'accounts.json');
    let data = { nextId: 1, users: {}, sessions: {}, saves: {} };
    try { data = Object.assign(data, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (e) { /* file baru */ }
    let flushTimer = null;
    const flush = () => {
        flushTimer = null;
        try {
            fs.writeFileSync(file + '.tmp', JSON.stringify(data), { mode: 0o600 });
            fs.renameSync(file + '.tmp', file);
        } catch (e) { console.error('[Pandora MP] Gagal menyimpan akun:', e.message); }
    };
    const dirty = () => { if (!flushTimer) flushTimer = setTimeout(flush, 500); };
    process.on('exit', () => { if (flushTimer) { clearTimeout(flushTimer); flush(); } });
    ['SIGINT', 'SIGTERM'].forEach(sig => process.on(sig, () => { if (flushTimer) { clearTimeout(flushTimer); flush(); } process.exit(0); }));
    return {
        kind: 'json',
        upsertUser(provider, sub, info) {
            const now = Date.now();
            let u = Object.values(data.users).find(x => x.provider === provider && x.subject === sub);
            if (u) Object.assign(u, { email: info.email || u.email, name: info.name || u.name, avatar: info.avatar || u.avatar, last_login: now });
            else {
                u = { id: data.nextId++, provider, subject: sub, email: info.email || null, name: info.name || null, username: info.username, avatar: info.avatar || null, created_at: now, last_login: now };
                data.users[u.id] = u;
            }
            dirty();
            return u;
        },
        userById(id) { return data.users[id] || null; },
        setUsername(id, name) { if (data.users[id]) { data.users[id].username = name; dirty(); } },
        createSession(userId, hash, expires) { data.sessions[hash] = { user_id: userId, expires_at: expires }; dirty(); },
        session(hash) { return data.sessions[hash] || null; },
        deleteSession(hash) { delete data.sessions[hash]; dirty(); },
        getSave(userId, game) { const r = data.saves[userId + ':' + game]; return r ? { data: r.data, updatedAt: r.updated_at } : null; },
        putSave(userId, game, json) { data.saves[userId + ':' + game] = { data: json, updated_at: Date.now() }; dirty(); }
    };
})();
console.log('[Pandora MP] Akun: ' + (GOOGLE_CLIENT_ID ? 'login Google aktif' : 'login Google belum diatur (googleClientId)') + ', penyimpanan ' + AccountStore.kind + ' di ' + DATA_DIR);
console.log('[Pandora MP] Voice: ' + (TURN.secret ? 'TURN aktif di port ' + TURN.port : 'tanpa TURN, hanya STUN'));

const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

function httpsJson(url, headers) {
    return new Promise((resolve, reject) => {
        const req = require('https').get(url, { headers: headers || {}, timeout: 8000 }, (res) => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', (c) => { body += c; if (body.length > 65536) req.destroy(); });
            res.on('end', () => {
                let json = null;
                try { json = JSON.parse(body); } catch (e) { /* bukan JSON */ }
                resolve({ status: res.statusCode, json });
            });
        });
        req.on('timeout', () => req.destroy(new Error('timeout')));
        req.on('error', reject);
    });
}

// Access token Google -> identitas pemain. Token harus diterbitkan untuk Client ID game ini.
async function verifyGoogle(accessToken) {
    if (!GOOGLE_CLIENT_ID) throw new Error('Login Google belum diatur di server.');
    const token = String(accessToken || '');
    if (!/^[A-Za-z0-9._\-]{20,4096}$/.test(token)) throw new Error('Token Google tidak valid.');
    const info = await httpsJson('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token));
    const t = info.json || {};
    if (info.status !== 200 || (t.aud !== GOOGLE_CLIENT_ID && t.azp !== GOOGLE_CLIENT_ID)) throw new Error('Token Google ditolak.');
    if (!(Number(t.expires_in) > 0)) throw new Error('Token Google kedaluwarsa.');
    const prof = await httpsJson('https://www.googleapis.com/oauth2/v3/userinfo', { Authorization: 'Bearer ' + token });
    const u = prof.json || {};
    if (prof.status !== 200 || !u.sub || u.sub !== t.sub) throw new Error('Profil Google tidak terbaca.');
    if (u.email && u.email_verified === false) throw new Error('Email Google belum terverifikasi.');
    const avatar = typeof u.picture === 'string' && /^https:\/\/[a-z0-9.-]+\.googleusercontent\.com\//i.test(u.picture) ? u.picture.slice(0, 500) : null;
    return { sub: String(u.sub), email: u.email ? String(u.email).slice(0, 254) : null, name: u.name ? String(u.name).slice(0, 80) : null, avatar };
}

// nama pengguna awal dari email: "budi.santoso@gmail.com" -> "budisantoso"
function usernameFrom(email, name) {
    const base = String(email ? email.split('@')[0] : (name || 'pemancing')).replace(/[^a-zA-Z0-9_]/g, '').slice(0, 14);
    return base.length >= 3 ? base : 'pemancing' + Math.floor(100 + Math.random() * 900);
}
function cleanUsername(v) {
    const n = String(v == null ? '' : v).replace(/[^a-zA-Z0-9_ .-]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
    return n.length >= 3 ? n : null;
}
function publicUser(u) {
    return { id: u.id, username: u.username, name: u.name, email: u.email, avatar: u.avatar, since: u.created_at };
}

// Simpanan dari klien dibersihkan: hanya bentuk yang dikenal, angka dibatasi
function cleanSave(d) {
    if (!d || typeof d !== 'object') return null;
    const ids = (a) => (Array.isArray(a) ? a : []).map(x => cleanId(x, '')).filter(Boolean).slice(0, 64);
    const intIn = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
    const out = {
        coins: intIn(d.coins, 1e9),
        rods: Array.from(new Set(ids(d.rods))),
        baits: Array.from(new Set(ids(d.baits))),
        rodBait: {},
        skins: Array.from(new Set(ids(d.skins))),
        rodSkin: {},
        rod: cleanId(d.rod, '') || null,
        stats: {}
    };
    if (d.rodBait && typeof d.rodBait === 'object') Object.keys(d.rodBait).slice(0, 64).forEach(k => { const v = cleanId(d.rodBait[k], ''); if (v) out.rodBait[cleanId(k, 'x')] = v; });
    if (d.rodSkin && typeof d.rodSkin === 'object') Object.keys(d.rodSkin).slice(0, 64).forEach(k => { const v = cleanId(d.rodSkin[k], ''); if (v && out.skins.includes(v)) out.rodSkin[cleanId(k, 'x')] = v; });
    if (d.stats && typeof d.stats === 'object') ['caught', 'sold', 'earned', 'playSec'].forEach(k => { if (d.stats[k] != null) out.stats[k] = intIn(d.stats[k], 1e12); });
    // rekor & koleksi: { jenis: angka } / { jenis: 1 }
    ['best', 'seen'].forEach(key => {
        const src = d[key];
        if (!src || typeof src !== 'object') return;
        const o = {};
        Object.keys(src).slice(0, 200).forEach(k => {
            const id = cleanId(k, '');
            const v = src[k];
            if (!id) return;
            if (typeof v === 'number' && isFinite(v)) o[id] = Math.round(v * 100) / 100;
            else if (v && typeof v === 'object') {
                const e = {};
                ['cm', 'kg', 'at'].forEach(f => { if (typeof v[f] === 'number' && isFinite(v[f])) e[f] = Math.round(v[f] * 100) / 100; });
                o[id] = e;
            } else if (v) o[id] = 1;
        });
        out[key] = o;
    });
    // isi tas ikan (dibawa ke permainan berikutnya): { id, sp, cm, kg, t, ck?, gift? }
    if (Array.isArray(d.items)) {
        const num = (v, max) => { const n = Number(v); return isFinite(n) ? Math.max(0, Math.min(max, Math.round(n * 100) / 100)) : 0; };
        out.items = d.items.slice(0, 60).map(it => {
            if (!it || typeof it !== 'object') return null;
            const sp = cleanId(it.sp, '');
            if (!sp) return null;
            const e = { id: cleanId(it.id, '') || crypto.randomBytes(4).toString('hex'), sp, cm: num(it.cm, 1000), kg: num(it.kg, 10000), t: Math.floor(num(it.t, 1e14)) };
            if (it.ck != null) e.ck = num(it.ck, 10);
            if (it.gift) e.gift = 1;
            return e;
        }).filter(Boolean);
        out.show = cleanId(d.show, '') || null;
        out.count = Math.max(0, Math.min(1e9, Math.floor(Number(d.count) || 0)));
    }
    const json = JSON.stringify(out);
    return json.length <= SAVE_MAX_BYTES ? json : null;
}

function sendAuth(client, user, token) {
    const game = client.game || 'default';
    const save = AccountStore.getSave(user.id, game);
    let data = null;
    try { data = save ? JSON.parse(save.data) : null; } catch (e) { data = null; }
    client.send({ t: 'auth', ok: true, user: publicUser(user), session: token || undefined, save: data, savedAt: save ? save.updatedAt : 0 });
}

function attachUser(client, user) {
    client.user = user;
    client.name = cleanName(user.username, client.name);
    if (client.room) syncRoom(client.room);
    if (client.present) presenceChanged(client.game);
}

async function handleAccount(client, msg) {
    try {
        if (msg.game != null) client.game = cleanId(msg.game, client.game || '');
        if (msg.t === 'auth') {
            if (msg.google) {
                if (client.authBusy) return;
                client.authBusy = true;
                try {
                    const g = await verifyGoogle(msg.google);
                    const user = AccountStore.upsertUser('google', g.sub, { email: g.email, name: g.name, avatar: g.avatar, username: usernameFrom(g.email, g.name) });
                    const token = crypto.randomBytes(32).toString('base64url');
                    AccountStore.createSession(user.id, hashToken(token), Date.now() + SESSION_DAYS * 86400000);
                    attachUser(client, user);
                    sendAuth(client, user, token);
                } finally { client.authBusy = false; }
                return;
            }
            if (msg.session) {
                const s = AccountStore.session(hashToken(msg.session));
                const user = s && s.expires_at > Date.now() ? AccountStore.userById(s.user_id) : null;
                if (!user) return client.send({ t: 'auth', ok: false, expired: true, error: 'Sesi login berakhir. Masuk lagi.' });
                attachUser(client, user);
                sendAuth(client, user);
                return;
            }
            return client.send({ t: 'auth', ok: false, error: 'Data login tidak lengkap.' });
        }
        if (msg.t === 'logout') {
            if (msg.session) AccountStore.deleteSession(hashToken(msg.session));
            client.user = null;
            return client.send({ t: 'logged-out' });
        }
        if (!client.user) return client.send({ t: 'account-error', error: 'Belum masuk.' });
        if (msg.t === 'save') {
            const json = cleanSave(msg.data);
            if (!json) return client.send({ t: 'account-error', error: 'Data simpanan tidak valid.' });
            AccountStore.putSave(client.user.id, client.game || 'default', json);
            return client.send({ t: 'saved', at: Date.now(), seq: msg.seq });
        }
        if (msg.t === 'profile') {
            const name = cleanUsername(msg.username);
            if (!name) return client.send({ t: 'account-error', error: 'Nama minimal 3 huruf (huruf, angka, spasi, _ . -).' });
            AccountStore.setUsername(client.user.id, name);
            const user = AccountStore.userById(client.user.id);
            attachUser(client, user);
            return client.send({ t: 'profile', user: publicUser(user) });
        }
    } catch (err) {
        client.send({ t: msg.t === 'auth' ? 'auth' : 'account-error', ok: false, error: err.message || 'Akun bermasalah.' });
    }
}

// ---------- Pesan ----------
function handleMessage(client, msg, raw) {
    const room = client.room;
    switch (msg.t) {
        case 'auth':
        case 'logout':
        case 'save':
        case 'profile':
            if (!client.accountRateOk()) return client.send({ t: 'account-error', error: 'Terlalu sering. Coba lagi sebentar.' });
            handleAccount(client, msg);
            return;

        case 'ping':
            client.send({ t: 'pong', at: msg.at });
            return;

        case 'list':
            client.send({ t: 'rooms', rooms: listRooms(cleanId(msg.game, '')) });
            return;

        // Masuk daftar Pemain Online (nama, karakter, game); dikirim ulang saat nama/karakter berubah
        case 'hello': {
            const oldGame = client.game;
            client.game = cleanId(msg.game, '');
            client.name = client.user ? cleanName(client.user.username, client.name) : cleanName(msg.name, client.name || 'Pemain');
            if (msg.char != null && !(room && room.started)) client.char = cleanId(msg.char, client.char);
            if (msg.gear != null) client.gear = cleanId(msg.gear, null);
            if (msg.show !== undefined) client.show = cleanShow(msg.show);
            client.present = true;
            client.helloAt = Date.now();
            if (msg.pid != null) client.pid = cleanId(msg.pid, '');
            // aktivitas: 'solo' = sedang bermain sendiri di map tertentu, selain itu di lobby
            client.activity = msg.act === 'solo' ? { act: 'solo', where: msg.where == null ? null : cleanName(msg.where, null) } : null;
            if (oldGame !== client.game) presenceChanged(oldGame);
            presenceChanged(client.game);
            if (room) syncRoom(room);
            return;
        }

        case 'who':
            client.send({ t: 'online', you: client.id, players: onlineList(client.game, client) });
            return;

        // Undang pemain online lain ke room pengirim
        case 'invite': {
            if (!room) return client.send({ t: 'error', code: 'no-room', message: 'Buat room terlebih dahulu.' });
            if (room.started) return;
            const now = Date.now();
            if (now - client.lastInviteAt < 800) return;
            client.lastInviteAt = now;
            let target = null;
            clients.forEach(c => { if (c.id === msg.to && !c.closed && c.present) target = c; });
            if (!target || target === client) return client.send({ t: 'error', code: 'no-player', message: 'Pemain sudah tidak online.' });
            if (target.room === room) return;
            if (seatCount(room) >= MAX_PLAYERS) return client.send({ t: 'error', code: 'room-full', message: 'Room sudah penuh.' });
            target.send({ t: 'invite', fromId: client.id, from: client.name, code: room.code, roomName: room.name, stageName: room.stageName || null, players: room.members.length, max: MAX_PLAYERS });
            client.send({ t: 'invited', to: target.id, name: target.name });
            return;
        }

        // Pesan pribadi antar pemain online (dari lobby), tanpa perlu satu room
        case 'dm': {
            if (!client.present) return;
            const text = String(msg.text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, CHAT_MAX);
            if (!text) return;
            if (!client.dmRateOk()) return client.send({ t: 'error', code: 'dm-rate', message: 'Terlalu banyak pesan. Tunggu sebentar.' });
            let target = null;
            clients.forEach(c => { if (c.id === msg.to && !c.closed && c.present && c.game === client.game) target = c; });
            if (!target || target === client) return client.send({ t: 'error', code: 'no-player', message: 'Pemain sudah tidak online.' });
            const at = Date.now();
            target.send({ t: 'dm', from: client.id, name: client.name, text, at });
            client.send({ t: 'dm-sent', to: target.id, name: target.name, text, at });
            return;
        }

        case 'decline': {
            let target = null;
            clients.forEach(c => { if (c.id === msg.to && !c.closed) target = c; });
            if (target) target.send({ t: 'declined', id: client.id, name: client.name });
            return;
        }

        case 'create': {
            if (room) leaveRoom(client, 'leave');
            // penuh: room yang tinggal berisi kursi kosong dikorbankan lebih dulu
            if (rooms.size >= MAX_ROOMS) { const idle = Array.from(rooms.values()).find(r => !r.members.length); if (idle) dropRoom(idle); }
            if (rooms.size >= MAX_ROOMS) return client.send({ t: 'error', code: 'full', message: 'Server sedang penuh. Coba lagi nanti.' });
            const code = makeCode();
            if (!code) return client.send({ t: 'error', code: 'full', message: 'Gagal membuat room.' });
            client.name = client.user ? cleanName(client.user.username, 'Host') : cleanName(msg.name, 'Host');
            client.char = cleanId(msg.char, 'red');
            if (msg.gear != null) client.gear = cleanId(msg.gear, null);
            if (msg.show !== undefined) client.show = cleanShow(msg.show);
            const newRoom = {
                code,
                host: client,
                members: [],
                away: new Map(),      // seatKey -> kursi pemain yang terputus
                startPlayers: [],     // daftar pemain saat 'start' (nomor pemain tetap sama setelah masuk lagi)
                match: 0,
                name: cleanName(msg.roomName, client.name + "'s Room"),
                game: cleanId(msg.game, ''),
                stage: msg.stage == null ? null : cleanId(msg.stage, null),
                stageName: msg.stageName == null ? null : cleanName(msg.stageName, null),
                isPublic: msg.isPublic !== false,
                rule: cleanRule(msg.rule),
                ch: null,
                started: false,
                createdAt: Date.now()
            };
            rooms.set(code, newRoom);
            joinRoom(client, newRoom);
            return;
        }

        case 'join': {
            const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
            const target = rooms.get(code);
            if (!target) return client.send({ t: 'error', code: 'not-found', message: 'Room ' + (code || '') + ' tidak ditemukan.' });
            if (target === room) return syncRoom(room);
            if (target.started) return client.send({ t: 'error', code: 'started', message: 'Permainan di room ini sudah dimulai.' });
            if (seatCount(target) >= MAX_PLAYERS) return client.send({ t: 'error', code: 'room-full', message: 'Room sudah penuh.' });
            if (target.game && msg.game && cleanId(msg.game, '') !== target.game) {
                return client.send({ t: 'error', code: 'wrong-game', message: 'Room ini milik game lain.' });
            }
            if (room) leaveRoom(client, 'leave');
            client.name = client.user ? cleanName(client.user.username, 'Pemain') : cleanName(msg.name, 'Pemain');
            client.char = cleanId(msg.char, 'red');
            if (msg.gear != null) client.gear = cleanId(msg.gear, null);
            if (msg.show !== undefined) client.show = cleanShow(msg.show);
            joinRoom(client, target);
            return;
        }

        case 'lobby': {
            if (!room) return;
            if (msg.name != null && !client.user) client.name = cleanName(msg.name, client.name);
            if (msg.char != null && !room.started) client.char = cleanId(msg.char, client.char);
            if (msg.gear != null) client.gear = cleanId(msg.gear, null);
            if (msg.show !== undefined) client.show = cleanShow(msg.show);
            if (msg.ready != null) client.ready = !!msg.ready;
            if (client === room.host) {
                if (msg.stage !== undefined && !room.started) {
                    // Ganti map tidak mereset Ready: party yang sudah siap tetap siap
                    room.stage = msg.stage == null ? null : cleanId(msg.stage, null);
                    room.stageName = msg.stageName == null ? null : cleanName(msg.stageName, null);
                }
                if (msg.isPublic != null) room.isPublic = !!msg.isPublic;
                if (msg.rule != null && !room.started) room.rule = cleanRule(msg.rule, room.rule);
                if (msg.roomName != null) room.name = cleanName(msg.roomName, room.name);
            }
            syncRoom(room);
            if (client.present && (msg.char != null || msg.name != null)) presenceChanged(client.game);
            return;
        }

        // host menghentikan challenge lebih awal (peringkat diumumkan seperti waktu habis)
        case 'ch-stop': {
            if (!room || client !== room.host || !room.ch) return;
            chFinish(room, 'host');
            return;
        }

        case 'kick': {
            if (!room || client !== room.host) return;
            const target = room.members.find(c => c.id === msg.id);
            if (!target || target === client) return;
            target.send({ t: 'closed', reason: 'kicked' });
            leaveRoom(target, 'kicked');
            return;
        }

        case 'start': {
            if (!room || client !== room.host || room.started) return;
            room.started = true;
            room.match++;
            room.startPlayers = room.members.map(publicPlayer);
            if (msg.stage !== undefined) room.stage = msg.stage == null ? null : cleanId(msg.stage, null);
            chStart(room);
            broadcast(room, { t: 'start', stage: room.stage, match: room.match, seed: crypto.randomBytes(4).readUInt32BE(0), players: room.startPlayers, hostId: room.host.id, rule: room.rule, ch: chPublic(room) });
            syncRoom(room);
            roomPresenceChanged(room);
            return;
        }

        case 'end': {
            // Host mengembalikan semua pemain ke lobby
            if (!room || client !== room.host || !room.started) return;
            endMatch(room);
            return;
        }

        case 'resume':
            resumeSeat(client, String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), cleanId(msg.key, ''));
            return;

        // batal melanjutkan: kursi yang disimpan dilepas
        case 'forget': {
            const target = rooms.get(String(msg.code || ''));
            const seat = target && target.away.get(cleanId(msg.key, ''));
            if (!seat) return;
            clearTimeout(seat.timer);
            target.away.delete(cleanId(msg.key, ''));
            if (!seatCount(target)) dropRoom(target);
            return;
        }

        case 'leave':
            leaveRoom(client, 'leave');
            client.send({ t: 'left-room' });
            return;

        case 'chat': {
            if (!room) return;
            const text = String(msg.text || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, CHAT_MAX);
            if (!text) return;
            broadcast(room, { t: 'chat', id: client.id, name: client.name, text });
            return;
        }

        // ---------- Obrolan suara room ----------
        // Status voice anggota (aktif / bisu) dikirim ke semua anggota; audio sendiri lewat WebRTC peer-to-peer
        case 'voice': {
            if (!room) return;
            const v = msg.on ? (msg.mute ? 2 : 1) : 0;
            if (v === client.voice) return;
            client.voice = v;
            broadcast(room, { t: 'voice', id: client.id, v });
            return;
        }
        case 'turn':
            if (!room) return;
            client.send(turnCredentials(client));
            return;
        // Sinyal WebRTC hanya ke anggota room yang sama
        case 'rtc': {
            if (!room || typeof msg.to !== 'string' || !msg.d || typeof msg.d !== 'object') return;
            if (!client.rtcRateOk()) return;
            const target = room.members.find(c => c.id === msg.to);
            if (!target || target === client) return;
            const text = JSON.stringify({ t: 'rtc', from: client.id, d: msg.d });
            if (text.length > 16 * 1024) return;
            target.send(text);
            return;
        }

        // Pesan permainan: diteruskan apa adanya dengan pengirim. "to" opsional untuk pesan pribadi.
        case 's':
        case 'ev': {
            if (!room || !room.started) return;
            if (msg.ev === 'fnote' && msg.t === 'ev') chCatch(room, client, msg);
            msg.id = client.id;
            const text = JSON.stringify(msg);
            if (typeof msg.to === 'string') {
                const target = room.members.find(c => c.id === msg.to);
                if (target) target.send(text);
                return;
            }
            broadcast(room, text, client);
            return;
        }

        default:
            return;
    }
}

// ---------- File statis (mode launcher) ----------
const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.png': 'image/png',
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8',
    '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
    '.ico': 'image/x-icon'
};
const staticRoot = STATIC_ROOT ? path.resolve(STATIC_ROOT) : '';

/** File yang tidak boleh keluar lewat tunnel: folder deploy (berisi rahasia VPS), launcher, file tersembunyi. */
function isPrivatePath(rel) {
    const parts = rel.split('/');
    if (parts.some(p => p.startsWith('.'))) return true;
    // Windows membuang titik/spasi di ujung nama dan mengenal nama pendek 8.3 serta stream ':'
    // ("deploy.", "DEPLOY~1", "x:stream"), jadi bentuk seperti itu ditolak agar blokir tidak bisa diakali
    if (parts.some(p => /[.\s]$/.test(p) || p.includes(':') || /~\d/.test(p))) return true;
    if (parts[0].toLowerCase() === 'deploy') return true;
    return parts.length === 1 && /\.(bat|cmd|ps1|sh|exe)$/i.test(parts[0]);
}

function serveStatic(req, res) {
    const send = (status, text) => {
        res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(text);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Metode tidak didukung');
    let rel;
    try {
        rel = decodeURIComponent(String(req.url).split('?')[0].split('#')[0]);
    } catch (e) {
        return send(400, 'Alamat tidak valid');
    }
    rel = rel.replace(/\\/g, '/').replace(/^\/+/, '');
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    if (rel.includes('\0') || isPrivatePath(rel)) return send(404, 'Tidak ditemukan');
    const file = path.resolve(staticRoot, rel);
    if (!file.startsWith(staticRoot + path.sep)) return send(404, 'Tidak ditemukan');
    fs.stat(file, (err, stat) => {
        if (!err && stat.isDirectory()) {
            // /games -> /games/ agar alamat relatif di halaman tersebut benar
            res.writeHead(301, { Location: String(req.url).replace(/^([^?#]*)/, '$1/'), 'Cache-Control': 'no-cache' });
            return res.end();
        }
        if (err || !stat.isFile()) return send(404, 'Tidak ditemukan');
        res.writeHead(200, {
            'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
            'Content-Length': stat.size,
            'Cache-Control': 'no-cache',
            'X-Content-Type-Options': 'nosniff'
        });
        if (req.method === 'HEAD') return res.end();
        const stream = fs.createReadStream(file);
        stream.on('error', () => res.destroy());
        stream.pipe(res);
    });
}

// ---------- HTTP + upgrade ----------
const server = http.createServer((req, res) => {
    if (req.url === '/health' || req.url === '/mp/health') {
        let players = 0;
        rooms.forEach(r => { players += r.members.length; });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ ok: true, rooms: rooms.size, players }));
        return;
    }
    if (staticRoot) return serveStatic(req, res);
    res.writeHead(426, { 'Content-Type': 'text/plain' });
    res.end('Pandora multiplayer relay: gunakan WebSocket.');
});

server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const upgrade = String(req.headers.upgrade || '').toLowerCase();
    const wsPath = String(req.url || '/').split('?')[0];
    if (!key || upgrade !== 'websocket' || (staticRoot && wsPath !== '/mp')) {
        socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
        return;
    }
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
        'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
    );
    socket.setNoDelay(true);
    const client = new Client(socket);
    clients.add(client);
    client.send({ t: 'welcome', id: client.id, max: MAX_PLAYERS });
    socket.on('data', chunk => client.onData(chunk));
    socket.on('close', () => { client.onGone(); clients.delete(client); });
    socket.on('error', () => { client.onGone(); clients.delete(client); });
    // penutupan tanpa frame 'close' (proses mati, jaringan ditutup): soket HTTP setengah terbuka, jadi ditutup di sini
    socket.on('end', () => { client.onGone(); clients.delete(client); socket.end(); });
});

const clients = new Set();
setInterval(() => {
    clients.forEach(client => {
        if (!client.alive) {
            client.socket.destroy();
            client.onGone();
            clients.delete(client);
            return;
        }
        client.alive = false;
        try { client.socket.write(controlFrame(0x9)); } catch (e) { /* abaikan */ }
    });
}, PING_INTERVAL_MS);

/** Membuka game di jendela aplikasi Edge/Chrome (tanpa tab & address bar), seperti play-server.ps1. */
function openBrowser(url) {
    const { spawn } = require('child_process');
    const opts = { detached: true, stdio: 'ignore' };
    if (process.platform === 'win32') {
        const env = process.env;
        const browser = [
            path.join(env['ProgramFiles(x86)'] || '', 'Microsoft/Edge/Application/msedge.exe'),
            path.join(env.ProgramFiles || '', 'Microsoft/Edge/Application/msedge.exe'),
            path.join(env.ProgramFiles || '', 'Google/Chrome/Application/chrome.exe'),
            path.join(env['ProgramFiles(x86)'] || '', 'Google/Chrome/Application/chrome.exe'),
            path.join(env.LocalAppData || '', 'Google/Chrome/Application/chrome.exe')
        ].find(p => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } });
        if (browser) {
            // Profil terpisah wajib: flag diabaikan jika browser yang sama sudah terbuka
            const profile = path.join(env.LocalAppData || staticRoot, 'PandoraGames', 'browser-profile');
            spawn(browser, ['--app=' + url, '--user-data-dir=' + profile, '--no-first-run', '--disable-gpu-vsync', '--disable-frame-rate-limit'], opts).unref();
        } else {
            spawn('cmd', ['/c', 'start', '', url], opts).unref();
        }
    } else {
        spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], opts).on('error', () => {}).unref();
    }
}

function listen(port, triesLeft) {
    server.once('error', err => {
        if (err.code === 'EADDRINUSE' && triesLeft > 1) return listen(port + 1, triesLeft - 1);
        console.error('[Pandora MP] Gagal membuka port ' + port + ': ' + err.message);
        process.exit(1);
    });
    server.listen(port, HOST, () => {
        if (!staticRoot) {
            console.log('[Pandora MP] Relay berjalan di ws://' + HOST + ':' + port + '/');
            return;
        }
        const url = 'http://localhost:' + port + '/';
        console.log('Game berjalan di ' + url + '  (relay multiplayer di /mp)');
        console.log('');
        console.log('Main online bersama teman (satu tunnel cukup):');
        console.log('  cloudflared tunnel --url http://localhost:' + port);
        console.log('  atau: ngrok http ' + port);
        console.log('Bagikan alamat https dari tunnel, lalu semua pemain menekan "Main Online".');
        console.log('');
        console.log('Tutup jendela ini untuk mengakhiri.');
        if (OPEN_BROWSER) openBrowser(url);
    });
}
listen(PORT, PORT_TRIES);
