#!/usr/bin/env node
/* =========================================================
   PANDORA MULTIPLAYER RELAY (Node.js, tanpa dependensi)
   Mengelola room: satu host + beberapa joiner. Server hanya menyimpan lobby
   (nama, karakter, siap) dan meneruskan pesan permainan antar pemain di room
   yang sama. Host adalah pemilik room: bila host keluar, room ditutup.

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
        this.name = 'Petarung';
        this.char = 'red';
        this.ready = false;
        this.game = '';          // game yang sedang dibuka (dari 'hello'): daftar pemain online per game
        this.present = false;    // true setelah 'hello': tampil di daftar Pemain Online
        this.lastInviteAt = 0;
        this.msgWindowStart = Date.now();
        this.msgCount = 0;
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
    return { id: c.id, name: c.name, char: c.char, ready: c.ready };
}

function roomSnapshot(room) {
    return {
        t: 'room',
        code: room.code,
        hostId: room.host.id,
        name: room.name,
        game: room.game,
        stage: room.stage,
        stageName: room.stageName,
        started: room.started,
        isPublic: room.isPublic,
        max: MAX_PLAYERS,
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

function leaveRoom(client, reason) {
    const room = client.room;
    if (!room) return;
    client.room = null;
    client.ready = false;
    room.members = room.members.filter(c => c !== client);
    if (room.host === client) {
        // Host pemilik dunia: tanpa host permainan tidak bisa berlanjut
        rooms.delete(room.code);
        room.members.forEach(c => {
            c.room = null;
            c.ready = false;
            c.send({ t: 'closed', reason: reason === 'kicked' ? 'kicked' : 'host-left' });
        });
        const gone = room.members.concat([client]);
        room.members = [];
        gone.forEach(c => { if (c.present) presenceChanged(c.game); });
        return;
    }
    broadcast(room, { t: 'left', id: client.id, name: client.name });
    syncRoom(room);
    roomPresenceChanged(room);
}

function joinRoom(client, room) {
    client.room = room;
    client.ready = false;
    room.members.push(client);
    broadcast(room, { t: 'joined', id: client.id, name: client.name }, client);
    syncRoom(room);
    roomPresenceChanged(room);
}

function listRooms(game) {
    const list = [];
    rooms.forEach(room => {
        if (!room.isPublic || room.started || room.members.length >= MAX_PLAYERS) return;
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
    if (!c.room) return 'lobby';
    return c.room.started ? 'playing' : 'room';
}

function onlineList(game) {
    const list = [];
    clients.forEach(c => {
        if (c.closed || !c.present || c.game !== game) return;
        list.push({
            id: c.id, name: c.name, char: c.char, status: presenceStatus(c),
            room: c.room ? c.room.code : null,
            roomPlayers: c.room ? c.room.members.length : 0
        });
    });
    return list.slice(0, 200);
}

function presenceChanged(game) {
    if (presenceTimers.has(game)) return;
    presenceTimers.set(game, setTimeout(() => {
        presenceTimers.delete(game);
        const text = JSON.stringify({ t: 'online', players: onlineList(game) });
        clients.forEach(c => { if (!c.closed && c.present && c.game === game) c.send(text); });
    }, 400));
}

function roomPresenceChanged(room) {
    const games = new Set();
    room.members.forEach(c => { if (c.present) games.add(c.game); });
    games.forEach(presenceChanged);
}

// ---------- Pesan ----------
function handleMessage(client, msg, raw) {
    const room = client.room;
    switch (msg.t) {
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
            client.name = cleanName(msg.name, client.name || 'Pemain');
            if (msg.char != null && !(room && room.started)) client.char = cleanId(msg.char, client.char);
            client.present = true;
            if (oldGame !== client.game) presenceChanged(oldGame);
            presenceChanged(client.game);
            if (room) syncRoom(room);
            return;
        }

        case 'who':
            client.send({ t: 'online', players: onlineList(client.game) });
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
            if (room.members.length >= MAX_PLAYERS) return client.send({ t: 'error', code: 'room-full', message: 'Room sudah penuh.' });
            target.send({ t: 'invite', fromId: client.id, from: client.name, code: room.code, roomName: room.name, stageName: room.stageName || null, players: room.members.length, max: MAX_PLAYERS });
            client.send({ t: 'invited', to: target.id, name: target.name });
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
            if (rooms.size >= MAX_ROOMS) return client.send({ t: 'error', code: 'full', message: 'Server sedang penuh. Coba lagi nanti.' });
            const code = makeCode();
            if (!code) return client.send({ t: 'error', code: 'full', message: 'Gagal membuat room.' });
            client.name = cleanName(msg.name, 'Host');
            client.char = cleanId(msg.char, 'red');
            const newRoom = {
                code,
                host: client,
                members: [],
                name: cleanName(msg.roomName, client.name + "'s Room"),
                game: cleanId(msg.game, ''),
                stage: msg.stage == null ? null : cleanId(msg.stage, null),
                stageName: msg.stageName == null ? null : cleanName(msg.stageName, null),
                isPublic: msg.isPublic !== false,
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
            if (target.members.length >= MAX_PLAYERS) return client.send({ t: 'error', code: 'room-full', message: 'Room sudah penuh.' });
            if (target.game && msg.game && cleanId(msg.game, '') !== target.game) {
                return client.send({ t: 'error', code: 'wrong-game', message: 'Room ini milik game lain.' });
            }
            if (room) leaveRoom(client, 'leave');
            client.name = cleanName(msg.name, 'Pemain');
            client.char = cleanId(msg.char, 'red');
            joinRoom(client, target);
            return;
        }

        case 'lobby': {
            if (!room) return;
            if (msg.name != null) client.name = cleanName(msg.name, client.name);
            if (msg.char != null && !room.started) client.char = cleanId(msg.char, client.char);
            if (msg.ready != null) client.ready = !!msg.ready;
            if (client === room.host) {
                if (msg.stage !== undefined && !room.started) {
                    const stage = msg.stage == null ? null : cleanId(msg.stage, null);
                    if (stage !== room.stage) {
                        // Map berganti: pemain harus menyetujui lagi
                        room.members.forEach(c => { if (c !== room.host) c.ready = false; });
                    }
                    room.stage = stage;
                    room.stageName = msg.stageName == null ? null : cleanName(msg.stageName, null);
                }
                if (msg.isPublic != null) room.isPublic = !!msg.isPublic;
                if (msg.roomName != null) room.name = cleanName(msg.roomName, room.name);
            }
            syncRoom(room);
            if (client.present && (msg.char != null || msg.name != null)) presenceChanged(client.game);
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
            if (msg.stage !== undefined) room.stage = msg.stage == null ? null : cleanId(msg.stage, null);
            broadcast(room, Object.assign({ t: 'start', stage: room.stage, seed: crypto.randomBytes(4).readUInt32BE(0) }, { players: room.members.map(publicPlayer), hostId: room.host.id }));
            syncRoom(room);
            roomPresenceChanged(room);
            return;
        }

        case 'end': {
            // Host mengembalikan semua pemain ke lobby
            if (!room || client !== room.host || !room.started) return;
            room.started = false;
            room.members.forEach(c => { c.ready = false; });
            broadcast(room, { t: 'end' });
            syncRoom(room);
            roomPresenceChanged(room);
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

        // Pesan permainan: diteruskan apa adanya dengan pengirim. "to" opsional untuk pesan pribadi.
        case 's':
        case 'ev': {
            if (!room || !room.started) return;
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
