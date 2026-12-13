/* =========================================================
   MINIMAP HOOKLAND + NOMOR PEMAIN
   - PandoraSquad  : nomor tetap tiap pemain selama satu permainan online (1, 2, 3 ...) beserta warnanya.
                     Nomor yang sama tampil di daftar pemain (HUD), di minimap, dan di papan nama atas kepala.
   - PandoraMinimap: peta kecil di pojok kiri atas (desktop & ponsel). Latar dibangun sekali per stage dari
                     tinggi tanah + air (bayangan bukit, kedalaman air, pohon), lalu tiap frame digambar
                     bergeser mengikuti pemain. Utara selalu di atas; panah = pemain sendiri + kerucut kamera,
                     lencana pelampung bernomor = rekan (menempel di tepi bila di luar jangkauan).
   ========================================================= */
(function () {
    // Warna khas Hookland (bukan kuning/oranye/biru/hijau ala battle royale): teal sungai, kuning kayu, karang, ungu senja ...
    const SQUAD_COLORS = ['#5cc8bd', '#f0b955', '#ef7f62', '#b291e6', '#93d36b', '#6fb2ef', '#ec8db5', '#d9b38a'];

    const PandoraSquad = {
        _map: new Map(),
        _src: null,
        _room: null,

        sync() {
            const net = window.PandoraNet;
            if (!net) return;
            const base = net.startInfo && Array.isArray(net.startInfo.players) ? net.startInfo.players : null;
            // pertandingan baru: nomor dibagi ulang menurut urutan room saat host menekan Mulai
            if (base !== this._src) {
                this._src = base;
                this._map.clear();
                if (base) base.forEach(p => this.assign(p.id));
            }
            if (net.room && net.room.players) net.room.players.forEach(p => this.assign(p.id));
        },

        // nomor tidak pernah dipakai ulang selama permainan: pemain yang keluar lalu masuk lagi tetap bernomor sama
        assign(id) {
            if (!id || this._map.has(id)) return;
            const used = new Set(this._map.values());
            let n = 1;
            while (used.has(n)) n++;
            this._map.set(id, n);
        },

        no(id) {
            this.sync();
            return this._map.get(id) || 0;
        },

        color(n) {
            return SQUAD_COLORS[((n || 1) - 1) % SQUAD_COLORS.length];
        },

        // daftar pemain room berurutan nomor: [{ id, no, name, char, me, host }]
        list() {
            const net = window.PandoraNet;
            if (!net || !net.room) return [];
            this.sync();
            return net.room.players.map(p => ({
                id: p.id, no: this.no(p.id), name: p.name || 'Pemain', char: p.char,
                me: p.id === net.myId, host: p.id === net.room.hostId
            })).sort((a, b) => a.no - b.no);
        }
    };
    window.PandoraSquad = PandoraSquad;

    // ---------- Minimap ----------
    const BG_RES = 192;           // resolusi latar (piksel) untuk seluruh map
    const VIEW_MAX = 34;          // radius jangkauan maksimal (meter) di sekitar pemain
    const FPS = 20;

    const online = () => !!(window.PandoraNet && PandoraNet.inGame && PandoraNet.room);

    function stageName() {
        const id = window.currentStageId || null;
        const rt = window.PandoraRuntime;
        if (rt && rt.project && Array.isArray(rt.project.stages)) {
            const st = rt.project.stages.find(s => s && s.id === id);
            if (st) return st.name || st.id;
        }
        if (typeof currentActiveMapName !== 'undefined' && currentActiveMapName) return currentActiveMapName;
        return id || '';
    }

    function mapSize() {
        if (typeof groundSize !== 'undefined' && groundSize > 0) return groundSize;
        return window.groundSize || 80;
    }

    function waterAt(x, z) {
        const F = window.PandoraFishing;
        if (F && F.waterInfo) return F.waterInfo(x, z);
        const TP = window.TerraPaint;
        if (TP && TP.ready && TP.waterLevelAt) {
            const level = TP.waterLevelAt(x, z);
            if (level === level) return { level, depth: TP.waterDepthAt ? TP.waterDepthAt(x, z) : 0 };
        }
        return { level: NaN, depth: -1 };
    }

    const heightAt = (x, z) => (typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(x, z) : 0);

    // Latar peta: bayangan bukit (cahaya dari barat laut), tanah rumput -> tanah -> batu menurut tinggi,
    // air menggelap menurut kedalaman dengan garis pantai terang, titik pohon gelap
    function buildBackground(size, res) {
        const N = res || BG_RES;
        const cv = document.createElement('canvas');
        cv.width = cv.height = N;
        const ctx = cv.getContext('2d');
        const img = ctx.createImageData(N, N);
        const d = img.data;
        const cell = size / N;
        const H = new Float32Array(N * N), W = new Float32Array(N * N);
        let hMin = Infinity, hMax = -Infinity;
        for (let j = 0; j < N; j++) {
            for (let i = 0; i < N; i++) {
                const x = (i + 0.5) / N * size - size / 2, z = (j + 0.5) / N * size - size / 2;
                const h = heightAt(x, z);
                H[j * N + i] = h;
                const w = waterAt(x, z);
                W[j * N + i] = w && w.depth > 0.03 ? w.depth : 0;
                if (!W[j * N + i]) { if (h < hMin) hMin = h; if (h > hMax) hMax = h; }
            }
        }
        if (!(hMax > hMin)) { hMin = 0; hMax = 1; }
        const lerp = (a, b, t) => a + (b - a) * t;
        for (let j = 0; j < N; j++) {
            for (let i = 0; i < N; i++) {
                const o = j * N + i, p = o * 4;
                const hl = H[j * N + Math.max(0, i - 1)], hr = H[j * N + Math.min(N - 1, i + 1)];
                const hu = H[Math.max(0, j - 1) * N + i], hd = H[Math.min(N - 1, j + 1) * N + i];
                const dx = (hr - hl) / (2 * cell), dz = (hd - hu) / (2 * cell);
                // lambert sederhana dari normal permukaan, cahaya dari kiri atas peta
                const nl = 1 / Math.sqrt(dx * dx + dz * dz + 1);
                const shade = Math.max(0.45, Math.min(1.25, (-dx * -0.55 + -dz * -0.6 + 1) * nl * 1.05));
                let r, g, b;
                const wd = W[o];
                if (wd > 0) {
                    const t = Math.min(1, wd / 1.6);
                    r = lerp(86, 22, t); g = lerp(170, 78, t); b = lerp(168, 104, t);
                    // tepian air: garis busa terang tipis
                    const edge = (i > 0 && !W[o - 1]) || (i < N - 1 && !W[o + 1]) || (j > 0 && !W[o - N]) || (j < N - 1 && !W[o + N]);
                    if (edge) { r = 196; g = 226; b = 214; }
                } else {
                    const t = (H[o] - hMin) / (hMax - hMin);
                    const slope = Math.min(1, Math.hypot(dx, dz) * 0.9);
                    // rumput -> tanah -> batu (lereng curam ke batu)
                    r = lerp(92, 128, t); g = lerp(112, 110, t); b = lerp(58, 78, t);
                    r = lerp(r, 132, slope * 0.75); g = lerp(g, 122, slope * 0.75); b = lerp(b, 106, slope * 0.75);
                    r *= shade; g *= shade; b *= shade;
                }
                d[p] = r; d[p + 1] = g; d[p + 2] = b; d[p + 3] = 255;
            }
        }
        ctx.putImageData(img, 0, 0);
        // pohon sebagai penanda arah (tajuk gelap kecil)
        const trees = Array.isArray(window.treesList) ? window.treesList : [];
        ctx.fillStyle = 'rgba(26, 46, 24, 0.75)';
        for (let k = 0; k < trees.length && k < 1500; k++) {
            const t = trees[k];
            if (!t || !t.position) continue;
            const px = (t.position.x / size + 0.5) * N, pz = (t.position.z / size + 0.5) * N;
            if (px < 0 || pz < 0 || px >= N || pz >= N) continue;
            ctx.beginPath();
            ctx.arc(px, pz, Math.max(1.1, 1.4 * (t.scale ? t.scale.x : 1)) * N / BG_RES * (N > BG_RES ? 0.55 : 1), 0, Math.PI * 2);
            ctx.fill();
        }
        return cv;
    }

    // ---------- Gambar bersama (minimap & peta besar) ----------
    // Panah pemain sendiri
    function drawArrow(ctx, x, y, rotY, sz, col, dpr) {
        const a = Math.atan2(Math.cos(rotY), Math.sin(rotY));
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        ctx.beginPath();
        ctx.moveTo(sz, 0);
        ctx.lineTo(-sz * 0.7, sz * 0.68);
        ctx.lineTo(-sz * 0.35, 0);
        ctx.lineTo(-sz * 0.7, -sz * 0.68);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.strokeStyle = 'rgba(18, 12, 8, 0.9)';
        ctx.lineWidth = Math.max(1.5, dpr * 1.4);
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.fill();
        ctx.restore();
    }

    // Penanda: pin tetes berwarna pemain, ujungnya tepat di titik; nomor pemain di kepala pin
    function drawPin(ctx, x, y, r, col, n, dpr, alpha) {
        const cy = y - r * 1.6;
        ctx.save();
        ctx.globalAlpha = alpha == null ? 1 : alpha;
        // bayangan kecil di tanah
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.beginPath();
        ctx.ellipse(x, y, r * 0.55, r * 0.22, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.bezierCurveTo(x - r * 0.3, y - r * 0.55, x - r, cy + r * 0.6, x - r, cy);
        ctx.arc(x, cy, r, Math.PI, 0);
        ctx.bezierCurveTo(x + r, cy + r * 0.6, x + r * 0.3, y - r * 0.55, x, y);
        ctx.closePath();
        ctx.fillStyle = col;
        ctx.strokeStyle = 'rgba(18, 12, 8, 0.92)';
        ctx.lineWidth = Math.max(1.4, dpr * 1.3);
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.fill();
        // kilap tipis di sisi kiri kepala pin
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.lineWidth = Math.max(1, dpr * 0.9);
        ctx.beginPath();
        ctx.arc(x, cy, r * 0.72, Math.PI * 1.05, Math.PI * 1.45);
        ctx.stroke();
        if (n) {
            ctx.fillStyle = '#16100a';
            ctx.font = '400 ' + Math.round(r * 1.15) + 'px Hookland, Inter, "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(n), x, cy + r * 0.08);
        } else {
            ctx.fillStyle = 'rgba(22, 16, 10, 0.85)';
            ctx.beginPath();
            ctx.arc(x, cy, r * 0.34, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    // Jalur putus-putus dari pemain ke penandanya sendiri (garis gelap di bawah supaya terbaca di air & rumput)
    function drawRoute(ctx, x0, y0, x1, y1, col, dpr, t) {
        const len = Math.hypot(x1 - x0, y1 - y0);
        if (len < 4 * dpr) return;
        ctx.save();
        ctx.lineCap = 'round';
        ctx.setLineDash([5 * dpr, 4 * dpr]);
        ctx.lineDashOffset = -((t || 0) * 0.012 * dpr) % (9 * dpr);
        ctx.strokeStyle = 'rgba(14, 10, 6, 0.7)';
        ctx.lineWidth = 3.4 * dpr;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.8 * dpr;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        ctx.restore();
    }

    // Jepit titik ke dalam kotak tampilan; bila di luar, geser sepanjang garis dari pusat (arahnya tetap benar)
    function clampToBox(X, Y, S, m) {
        if (X >= m && Y >= m && X <= S - m && Y <= S - m) return { X, Y, out: false };
        const c = S / 2, dx = X - c, dy = Y - c;
        const k = Math.min((c - m) / Math.max(1e-6, Math.abs(dx)), (c - m) / Math.max(1e-6, Math.abs(dy)));
        return { X: c + dx * k, Y: c + dy * k, out: true };
    }

    // ---------- Penanda peta (sinkron ke semua pemain) ----------
    // Satu penanda per pemain. Warnanya = warna nomor pemain. Dikirim lewat event 'mk' ke seluruh room;
    // pemain yang baru masuk menerima ulang penanda tiap pemain lain.
    const PandoraMarkers = {
        list: new Map(),    // kunci: id pemain (online) atau 'me' (main sendiri) -> { x, z, stage }
        ver: 0,
        bound: false,

        bind() {
            if (this.bound || !window.PandoraNet || !PandoraNet.on) return;
            this.bound = true;
            PandoraNet.on('game-event', (msg) => this.onNet(msg));
            PandoraNet.on('joined', () => setTimeout(() => this.broadcast(), 700));
            PandoraNet.on('left', (msg) => { if (msg && this.list.delete(msg.id)) this.ver++; });
            PandoraNet.on('start', () => { this.list.clear(); this.ver++; });
            PandoraNet.on('left-room', () => { this.list.clear(); this.ver++; });
            PandoraNet.on('closed', () => { this.list.clear(); this.ver++; });
        },
        myKey() { return online() ? PandoraNet.myId : 'me'; },
        mine() { return this.list.get(this.myKey()) || null; },
        colorOf(id) {
            if (online()) { const n = PandoraSquad.no(id); if (n) return PandoraSquad.color(n); }
            return '#f2c66a';
        },
        set(x, z) {
            this.list.set(this.myKey(), { x, z, stage: window.currentStageId || null });
            this.ver++;
            this.broadcast();
        },
        clear() {
            if (!this.list.delete(this.myKey())) return;
            this.ver++;
            this.broadcast();
        },
        broadcast() {
            if (!online()) return;
            const m = this.mine();
            PandoraNet.sendEvent('mk', m ? { x: Math.round(m.x * 100) / 100, z: Math.round(m.z * 100) / 100, st: m.stage } : { clr: 1 });
        },
        onNet(msg) {
            if (!msg || msg.ev !== 'mk' || !msg.id || msg.id === PandoraNet.myId) return;
            if (msg.clr) this.list.delete(msg.id);
            else if (isFinite(msg.x) && isFinite(msg.z)) this.list.set(msg.id, { x: +msg.x, z: +msg.z, stage: msg.st == null ? null : msg.st });
            this.ver++;
        },
        // penanda yang tampil di stage ini: [{ x, z, col, n, mine }], penanda sendiri digambar terakhir (paling atas)
        visible() {
            const st = window.currentStageId || null, on = online(), me = this.myKey(), out = [];
            this.list.forEach((m, id) => {
                if ((m.stage || null) !== st) return;
                const mine = id === me;
                if (on && !mine && !(PandoraNet.player && PandoraNet.player(id))) return;
                if (!on && !mine) return;
                out.push({ x: m.x, z: m.z, col: this.colorOf(mine && !on ? null : id), n: on ? PandoraSquad.no(id) : 0, mine });
            });
            return out.sort((a, b) => (a.mine ? 1 : 0) - (b.mine ? 1 : 0));
        }
    };
    window.PandoraMarkers = PandoraMarkers;

    const PandoraMinimap = {
        el: null,
        canvas: null,
        ctx: null,
        bg: null,
        bgKey: '',
        bgAt: 0,
        last: 0,
        raf: 0,

        build() {
            if (this.el) return;
            const el = document.createElement('div');
            el.id = 'hl-minimap';
            el.setAttribute('aria-hidden', 'true');
            el.innerHTML = '<div class="hm-frame"><canvas></canvas><i class="hm-n">N</i></div><div class="hm-label"><b></b><em class="hm-fish" hidden><svg viewBox="0 0 24 14" aria-hidden="true"><path d="M2 7c3-4.6 9.6-6.2 14.6-2.4L22 1.2v11.6l-5.4-3.4C11.6 13.2 5 11.6 2 7z"/><circle cx="7" cy="6" r="1.1"/></svg><i></i></em><span></span></div>';
            document.body.appendChild(el);
            this.el = el;
            this.canvas = el.querySelector('canvas');
            this.ctx = this.canvas.getContext('2d');
            this.label = el.querySelector('.hm-label b');
            this.coords = el.querySelector('.hm-label span');
            this.fishEl = el.querySelector('.hm-fish');
            this.fishN = this.fishEl.querySelector('i');
            this.fishCount = -1;
            // ketuk / klik minimap: buka peta besar
            const frame = el.querySelector('.hm-frame');
            ['pointerdown', 'mousedown', 'touchstart'].forEach(ev => frame.addEventListener(ev, (e) => e.stopPropagation(), { passive: true }));
            frame.addEventListener('click', (e) => { e.stopPropagation(); if (window.PandoraWorldMap) PandoraWorldMap.open(); });
            const loop = (t) => {
                this.raf = requestAnimationFrame(loop);
                if (t - this.last < 1000 / FPS) return;
                this.last = t;
                this.tick(t);
            };
            this.raf = requestAnimationFrame(loop);
        },

        visibleNow() {
            const b = document.body;
            if (!b.classList.contains('play-mode-active')) return false;
            if (typeof isPlayMode !== 'undefined' && !isPlayMode) return false;
            if (window.PandoraRenderHold || document.getElementById('game-title-screen')) return false;
            const ch = window.wolfCharacter;
            return !!(ch && ch.root);
        },

        tick(t) {
            PandoraMarkers.bind();
            const show = this.visibleNow();
            this.el.classList.toggle('on', show);
            if (!show || document.hidden) return;

            const size = mapSize();
            const key = (window.currentStageId || '') + '|' + size + '|' + (window.TerraPaint && TerraPaint.ready ? 1 : 0);
            // dibangun ulang saat stage berganti, dan sekali lagi sesaat setelah masuk (air & pohon selesai dimuat)
            if (key !== this.bgKey || (this.bgAt && t - this.bgAt > 2500 && !this.bgSettled)) {
                if (key !== this.bgKey) this.bgSettled = false; else this.bgSettled = true;
                this.bgKey = key;
                this.bgAt = t;
                try { this.bg = buildBackground(size); } catch (_) { this.bg = null; }
                const nm = stageName();
                if (this.label.textContent !== nm) this.label.textContent = nm;
            }
            this.updateFish();
            if (window.PandoraWorldMap && PandoraWorldMap.isOpen) return;
            this.draw(size, t);
        },

        // Jumlah ikan yang masih berenang di map (pemain online: daftar ikan dari host). Saat berkurang
        // (ada yang tertangkap / sedang diangkat), angkanya berdenyut sebentar.
        updateFish() {
            const TP = window.TerraPaint;
            const on = !!(TP && TP.ready && Array.isArray(TP.fish) && (!TP.S || TP.S.fishOn !== false));
            const n = on ? TP.fish.length : -1;
            if (n === this.fishCount) return;
            const prev = this.fishCount;
            this.fishCount = n;
            this.fishEl.hidden = n < 0;
            if (n < 0) return;
            this.fishN.textContent = String(n);
            this.fishEl.classList.toggle('empty', n === 0);
            this.fishEl.title = n + ' ikan tersisa di map ini';
            if (prev >= 0 && n < prev) {
                this.fishEl.classList.remove('bump');
                void this.fishEl.offsetWidth;
                this.fishEl.classList.add('bump');
            }
        },

        draw(size, now) {
            const cv = this.canvas, ctx = this.ctx;
            const css = cv.clientWidth || 160;
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            const px = Math.round(css * dpr);
            if (cv.width !== px) { cv.width = cv.height = px; }
            const S = px;
            const me = window.wolfCharacter.root;
            const half = size / 2;
            const R = Math.min(half, VIEW_MAX);              // radius jangkauan (m)
            // pusat tampilan mengikuti pemain, dijepit supaya tidak melihat di luar batas map
            const cx = Math.max(-half + R, Math.min(half - R, me.position.x));
            const cz = Math.max(-half + R, Math.min(half - R, me.position.z));
            const k = S / (R * 2);                           // piksel per meter
            const toX = (x) => (x - cx) * k + S / 2, toY = (z) => (z - cz) * k + S / 2;

            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, S, S);
            ctx.fillStyle = '#1a2418';
            ctx.fillRect(0, 0, S, S);
            if (this.bg) {
                const n = this.bg.width, u = n / size;
                ctx.imageSmoothingEnabled = true;
                ctx.drawImage(this.bg, (cx - R + half) * u, (cz - R + half) * u, R * 2 * u, R * 2 * u, 0, 0, S, S);
            }
            // kisi halus tiap 10 m (membantu memperkirakan jarak)
            ctx.strokeStyle = 'rgba(255, 244, 220, 0.07)';
            ctx.lineWidth = Math.max(1, dpr * 0.8);
            ctx.beginPath();
            for (let g = Math.ceil((cx - R) / 10) * 10; g <= cx + R; g += 10) { const X = Math.round(toX(g)) + 0.5; ctx.moveTo(X, 0); ctx.lineTo(X, S); }
            for (let g = Math.ceil((cz - R) / 10) * 10; g <= cz + R; g += 10) { const Y = Math.round(toY(g)) + 0.5; ctx.moveTo(0, Y); ctx.lineTo(S, Y); }
            ctx.stroke();

            // kerucut pandang kamera
            const cam = typeof camera !== 'undefined' ? camera : null;
            const mx = toX(me.position.x), my = toY(me.position.z);
            if (cam) {
                const dir = cam.getWorldDirection(this._v || (this._v = new THREE.Vector3()));
                const yaw = Math.atan2(dir.z, dir.x);
                const fov = 0.62;
                const len = S * 0.34;
                const grad = ctx.createRadialGradient(mx, my, 0, mx, my, len);
                grad.addColorStop(0, 'rgba(255, 246, 222, 0.34)');
                grad.addColorStop(1, 'rgba(255, 246, 222, 0)');
                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.moveTo(mx, my);
                ctx.arc(mx, my, len, yaw - fov, yaw + fov);
                ctx.closePath();
                ctx.fill();
            }

            // penanda: milik sendiri dengan jalur putus-putus dari panah ke penanda
            const pinR = Math.max(4.5, S * 0.04);
            PandoraMarkers.visible().forEach((m) => {
                const c = clampToBox(toX(m.x), toY(m.z), S, pinR + 2);
                if (m.mine) drawRoute(ctx, mx, my, c.X, c.Y, m.col, dpr, now);
                // di tepi: pin sedikit lebih kecil, ujungnya menunjuk arah penanda
                drawPin(ctx, c.X, c.out ? c.Y + pinR * 1.3 : c.Y, c.out ? pinR * 0.85 : pinR, m.col, 0, dpr, c.out ? 0.85 : 1);
            });

            // rekan (online): lencana pelampung bernomor
            const rad = Math.max(6.5, S * 0.058);
            if (online() && window.PandoraRemotePlayers && PandoraRemotePlayers.players) {
                const myStage = window.currentStageId || null;
                PandoraRemotePlayers.players.forEach((p, id) => {
                    if ((p.stage || null) !== myStage) return;
                    const snap = p.snapshots && p.snapshots[p.snapshots.length - 1];
                    if (!snap) return;
                    const n = PandoraSquad.no(id);
                    let X = toX(snap.x), Y = toY(snap.z);
                    const m = rad + 2;
                    const out = X < m || Y < m || X > S - m || Y > S - m;
                    X = Math.max(m, Math.min(S - m, X));
                    Y = Math.max(m, Math.min(S - m, Y));
                    this.drawBobber(ctx, X, Y, out ? rad * 0.82 : rad, n, PandoraSquad.color(n), p.dead, out, dpr);
                });
            }

            // diri sendiri: panah berwarna sesuai nomor (putih saat bermain sendiri)
            const myNo = online() ? PandoraSquad.no(PandoraNet.myId) : 0;
            const col = myNo ? PandoraSquad.color(myNo) : '#fff4dc';
            drawArrow(ctx, mx, my, me.rotation.y, Math.max(7, S * 0.06), col, dpr);

            // koordinat kecil (desktop) untuk menyebut lokasi ke teman
            if (this.coords) {
                const txt = Math.round(me.position.x) + ' · ' + Math.round(me.position.z);
                if (this.coords.textContent !== txt) this.coords.textContent = txt;
            }
        },

        // Lencana pelampung: setengah atas warna pemain, setengah bawah krem, nomor di tengah
        drawBobber(ctx, x, y, r, n, col, dead, edge, dpr) {
            ctx.save();
            ctx.globalAlpha = edge ? 0.85 : 1;
            ctx.beginPath();
            ctx.arc(x, y, r + Math.max(1.2, dpr), 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(18, 12, 8, 0.92)';
            ctx.fill();
            ctx.beginPath();
            ctx.arc(x, y, r, Math.PI, 0);
            ctx.closePath();
            ctx.fillStyle = dead ? '#8b867c' : col;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI);
            ctx.closePath();
            ctx.fillStyle = dead ? '#bdb8ae' : '#fff4dc';
            ctx.fill();
            ctx.fillStyle = '#16100a';
            ctx.font = '400 ' + Math.round(r * 1.3) + 'px Hookland, Inter, "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(dead ? '×' : String(n || '?'), x, y + r * 0.08);
            ctx.restore();
        }
    };
    window.PandoraMinimap = PandoraMinimap;


    // ---------- Peta besar (M di desktop, ketuk minimap di ponsel) ----------
    // Seluruh map dengan latar resolusi tinggi; geser (seret), zoom (roda / cubit / tombol), ketuk untuk
    // memasang penanda, ketuk penanda sendiri (atau klik kanan) untuk menghapus. Permainan tetap berjalan.
    const HI_RES = 512;
    const isTouchUI = () => !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
    const ICON = {
        close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
        plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
        minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/></svg>',
        me: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
        unpin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-6-6.2-6-11a6 6 0 0112 0c0 4.8-6 11-6 11z"/><path d="M9.5 7.5l5 5M14.5 7.5l-5 5"/></svg>'
    };

    const PandoraWorldMap = {
        isOpen: false,
        el: null,
        canvas: null,
        ctx: null,
        hiBg: null,
        hiKey: '',
        view: { z: 1, cx: 0, cz: 0 },
        ptrs: new Map(),
        gesture: null,
        raf: 0,

        build() {
            if (this.el) return;
            const el = document.createElement('div');
            el.id = 'hl-worldmap';
            el.innerHTML =
                '<div class="wm-body">' +
                    '<div class="wm-frame"><canvas></canvas><i class="hm-n">N</i>' +
                        '<div class="wm-head"><b class="wm-name"></b><em class="hm-fish wm-fish" hidden><svg viewBox="0 0 24 14" aria-hidden="true"><path d="M2 7c3-4.6 9.6-6.2 14.6-2.4L22 1.2v11.6l-5.4-3.4C11.6 13.2 5 11.6 2 7z"/><circle cx="7" cy="6" r="1.1"/></svg><i></i></em></div>' +
                        '<div class="wm-scale"><i></i><span></span></div>' +
                    '</div>' +
                    '<div class="wm-side">' +
                        '<button type="button" class="wm-btn wm-close" title="Tutup peta (M)">' + ICON.close + '</button>' +
                        '<span class="wm-gap"></span>' +
                        '<button type="button" class="wm-btn wm-zin" title="Perbesar">' + ICON.plus + '</button>' +
                        '<button type="button" class="wm-btn wm-zout" title="Perkecil">' + ICON.minus + '</button>' +
                        '<button type="button" class="wm-btn wm-me" title="Ke posisiku">' + ICON.me + '</button>' +
                        '<span class="wm-gap"></span>' +
                        '<button type="button" class="wm-btn wm-unpin" title="Hapus penandaku" hidden>' + ICON.unpin + '</button>' +
                    '</div>' +
                '</div>' +
                '<div class="wm-hint"></div>';
            document.body.appendChild(el);
            this.el = el;
            this.canvas = el.querySelector('canvas');
            this.ctx = this.canvas.getContext('2d');
            this.nameEl = el.querySelector('.wm-name');
            this.fishEl = el.querySelector('.wm-fish');
            this.scaleBar = el.querySelector('.wm-scale i');
            this.scaleTxt = el.querySelector('.wm-scale span');
            this.unpinBtn = el.querySelector('.wm-unpin');
            this.hint = el.querySelector('.wm-hint');

            // klik & sentuhan di peta tidak boleh sampai ke kontrol permainan / kamera
            ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend', 'touchmove', 'dblclick'].forEach(ev =>
                el.addEventListener(ev, (e) => e.stopPropagation()));
            el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); });
            el.querySelector('.wm-close').addEventListener('click', () => this.close());
            el.querySelector('.wm-zin').addEventListener('click', () => this.zoomBy(1.6));
            el.querySelector('.wm-zout').addEventListener('click', () => this.zoomBy(1 / 1.6));
            el.querySelector('.wm-me').addEventListener('click', () => this.centerOnMe());
            this.unpinBtn.addEventListener('click', () => PandoraMarkers.clear());
            // ketuk di luar peta (latar gelap) = tutup
            el.addEventListener('click', (e) => { if (e.target === el) this.close(); });

            const cv = this.canvas;
            cv.addEventListener('pointerdown', (e) => this.onDown(e));
            cv.addEventListener('pointermove', (e) => this.onMove(e));
            cv.addEventListener('pointerup', (e) => this.onUp(e));
            cv.addEventListener('pointercancel', (e) => { this.ptrs.delete(e.pointerId); this.gesture = null; });
            cv.addEventListener('wheel', (e) => {
                e.preventDefault(); e.stopPropagation();
                const r = cv.getBoundingClientRect();
                this.zoomBy(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top);
            }, { passive: false });
        },

        toggle() { if (this.isOpen) this.close(); else this.open(); },

        open() {
            if (this.isOpen || !PandoraMinimap.visibleNow()) return;
            this.build();
            this.isOpen = true;
            document.body.classList.add('world-map-open');
            // lepaskan tombol gerak yang masih tertahan supaya karakter tidak terus berjalan
            if (window.keys) Object.keys(window.keys).forEach(k => { if (typeof window.keys[k] === 'boolean') window.keys[k] = false; });
            const touch = isTouchUI();
            this.el.classList.toggle('touch', touch);
            this.hint.innerHTML = touch
                ? '<span><b>Ketuk</b> pasang penanda</span><span><b>Ketuk penanda</b> hapus</span><span><b>Cubit</b> zoom</span>'
                : '<span><kbd>Klik</kbd> pasang penanda</span><span><kbd>Klik kanan</kbd> hapus</span><span><kbd>Scroll</kbd> zoom</span><span><kbd>Seret</kbd> geser</span><span><kbd>M</kbd> tutup</span>';
            const nm = stageName();
            if (this.nameEl.textContent !== nm) this.nameEl.textContent = nm;
            this.view.z = 1; this.view.cx = 0; this.view.cz = 0;
            this.ensureBg();
            this.ptrs.clear(); this.gesture = null;
            const loop = (t) => { if (!this.isOpen) return; this.raf = requestAnimationFrame(loop); this.frame(t); };
            this.raf = requestAnimationFrame(loop);
        },

        close() {
            if (!this.isOpen) return;
            this.isOpen = false;
            cancelAnimationFrame(this.raf);
            document.body.classList.remove('world-map-open');
            this.ptrs.clear(); this.gesture = null;
        },

        ensureBg() {
            const size = mapSize();
            const key = PandoraMinimap.bgKey + '|' + size + '|' + (PandoraMinimap.bgSettled ? 1 : 0);
            if (key === this.hiKey && this.hiBg) return;
            this.hiKey = key;
            try { this.hiBg = buildBackground(size, HI_RES); } catch (_) { this.hiBg = PandoraMinimap.bg; }
        },

        // ukuran & skala tampilan saat ini
        metrics() {
            const cv = this.canvas;
            const css = cv.clientWidth || 300;
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            const S = Math.round(css * dpr);
            const half = mapSize() / 2;
            const R = half / this.view.z;
            return { css, dpr, S, half, R, k: S / (R * 2) };
        },
        clampView() {
            const half = mapSize() / 2;
            const zMax = Math.max(1, half / 6);           // terdekat: jangkauan 12 m
            this.view.z = Math.max(1, Math.min(zMax, this.view.z));
            const R = half / this.view.z;
            this.view.cx = Math.max(-half + R, Math.min(half - R, this.view.cx));
            this.view.cz = Math.max(-half + R, Math.min(half - R, this.view.cz));
        },
        // titik layar (px CSS dalam kanvas) -> dunia
        toWorld(px, py) {
            const m = this.metrics();
            const sx = px * m.dpr, sy = py * m.dpr;
            return { x: (sx - m.S / 2) / m.k + this.view.cx, z: (sy - m.S / 2) / m.k + this.view.cz };
        },
        // zoom dengan titik jangkar tetap di bawah kursor / jari
        zoomBy(f, px, py) {
            const m = this.metrics();
            if (px == null) { px = m.css / 2; py = m.css / 2; }
            const before = this.toWorld(px, py);
            this.view.z *= f;
            this.clampView();
            const after = this.toWorld(px, py);
            this.view.cx += before.x - after.x;
            this.view.cz += before.z - after.z;
            this.clampView();
        },
        centerOnMe() {
            const me = window.wolfCharacter && wolfCharacter.root;
            if (!me) return;
            if (this.view.z < 2) this.view.z = 2.2;
            this.view.cx = me.position.x; this.view.cz = me.position.z;
            this.clampView();
        },

        localXY(e) { const r = this.canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; },

        onDown(e) {
            e.preventDefault();
            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
            const p = this.localXY(e);
            this.ptrs.set(e.pointerId, p);
            if (this.ptrs.size === 1) {
                this.gesture = { kind: 'tap', x: p.x, y: p.y, cx: this.view.cx, cz: this.view.cz, t: performance.now(), btn: e.button };
            } else if (this.ptrs.size === 2) {
                const [a, b] = [...this.ptrs.values()];
                const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
                this.gesture = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: this.view.z, mid, w: this.toWorld(mid.x, mid.y) };
            }
        },
        onMove(e) {
            if (!this.ptrs.has(e.pointerId)) return;
            const p = this.localXY(e);
            this.ptrs.set(e.pointerId, p);
            const g = this.gesture;
            if (!g) return;
            const m = this.metrics();
            if (g.kind === 'pinch' && this.ptrs.size >= 2) {
                const [a, b] = [...this.ptrs.values()];
                const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
                const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
                this.view.z = g.z0 * d / g.d0;
                this.clampView();
                // titik dunia di antara kedua jari tetap di bawah jari
                const m2 = this.metrics();
                this.view.cx = g.w.x - (mid.x * m2.dpr - m2.S / 2) / m2.k;
                this.view.cz = g.w.z - (mid.y * m2.dpr - m2.S / 2) / m2.k;
                this.clampView();
            } else if (g.kind === 'tap' || g.kind === 'drag') {
                const dx = p.x - g.x, dy = p.y - g.y;
                if (g.kind === 'tap' && Math.hypot(dx, dy) > 7) g.kind = 'drag';
                if (g.kind === 'drag') {
                    this.view.cx = g.cx - dx * m.dpr / m.k;
                    this.view.cz = g.cz - dy * m.dpr / m.k;
                    this.clampView();
                }
            }
        },
        onUp(e) {
            const had = this.ptrs.delete(e.pointerId);
            const g = this.gesture;
            if (!had || !g) return;
            if (g.kind === 'pinch') { if (this.ptrs.size === 0) this.gesture = null; else this.gesture = { kind: 'drag', x: [...this.ptrs.values()][0].x, y: [...this.ptrs.values()][0].y, cx: this.view.cx, cz: this.view.cz }; return; }
            this.gesture = null;
            if (g.kind !== 'tap' || performance.now() - g.t > 600) return;
            if (g.btn === 2) { PandoraMarkers.clear(); return; }
            this.tapAt(g.x, g.y);
        },
        tapAt(px, py) {
            const w = this.toWorld(px, py);
            const half = mapSize() / 2;
            if (Math.abs(w.x) > half || Math.abs(w.z) > half) return;
            // ketuk penanda sendiri (kepala atau ujung pin) = hapus
            const mine = PandoraMarkers.mine();
            if (mine) {
                const m = this.metrics();
                const sx = (mine.x - this.view.cx) * m.k / m.dpr + m.css / 2, sy = (mine.z - this.view.cz) * m.k / m.dpr + m.css / 2;
                const r = this.pinR(m) / m.dpr;
                if (Math.hypot(px - sx, py - (sy - r * 1.1)) < r * 1.9) { PandoraMarkers.clear(); return; }
            }
            PandoraMarkers.set(w.x, w.z);
        },
        pinR(m) { return Math.max(8, 10.5 * m.dpr); },

        frame(t) {
            if (!PandoraMinimap.visibleNow() || (window.PandoraFishBag && PandoraFishBag.isOpen) || (window.SettingsPanel && SettingsPanel.isOpen)) { this.close(); return; }
            const m = this.metrics();
            const cv = this.canvas, ctx = this.ctx;
            if (cv.width !== m.S) cv.width = cv.height = m.S;
            const { S, dpr, half, R, k } = m;
            const cx = this.view.cx, cz = this.view.cz;
            const toX = (x) => (x - cx) * k + S / 2, toY = (z) => (z - cz) * k + S / 2;

            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.fillStyle = '#1a2418';
            ctx.fillRect(0, 0, S, S);
            const bg = this.hiBg || PandoraMinimap.bg;
            if (bg) {
                const n = bg.width, u = n / (half * 2);
                ctx.imageSmoothingEnabled = true;
                ctx.drawImage(bg, (cx - R + half) * u, (cz - R + half) * u, R * 2 * u, R * 2 * u, 0, 0, S, S);
            }

            // kisi: jarak garis menyesuaikan zoom (sekitar 6-10 kotak terlihat), skala di pojok kiri bawah
            const steps = [2, 5, 10, 20, 25, 50, 100, 200];
            const step = steps.find(v => (R * 2) / v <= 10) || 200;
            ctx.strokeStyle = 'rgba(255, 244, 220, 0.09)';
            ctx.lineWidth = Math.max(1, dpr * 0.8);
            ctx.beginPath();
            for (let g = Math.ceil((cx - R) / step) * step; g <= cx + R; g += step) { const X = Math.round(toX(g)) + 0.5; ctx.moveTo(X, 0); ctx.lineTo(X, S); }
            for (let g = Math.ceil((cz - R) / step) * step; g <= cz + R; g += step) { const Y = Math.round(toY(g)) + 0.5; ctx.moveTo(0, Y); ctx.lineTo(S, Y); }
            ctx.stroke();
            const barCss = step * k / dpr;
            if (this._bar !== barCss) { this._bar = barCss; this.scaleBar.style.width = barCss.toFixed(1) + 'px'; this.scaleTxt.textContent = step + ' m'; }

            const me = window.wolfCharacter.root;
            const mx = toX(me.position.x), my = toY(me.position.z);

            // kerucut pandang kamera
            const cam = typeof camera !== 'undefined' ? camera : null;
            if (cam) {
                const dir = cam.getWorldDirection(this._v || (this._v = new THREE.Vector3()));
                const yaw = Math.atan2(dir.z, dir.x);
                const len = 46 * dpr;
                const grad = ctx.createRadialGradient(mx, my, 0, mx, my, len);
                grad.addColorStop(0, 'rgba(255, 246, 222, 0.32)');
                grad.addColorStop(1, 'rgba(255, 246, 222, 0)');
                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.moveTo(mx, my);
                ctx.arc(mx, my, len, yaw - 0.62, yaw + 0.62);
                ctx.closePath();
                ctx.fill();
            }

            // penanda + jalur ke penanda sendiri (dengan jarak)
            const pr = this.pinR(m);
            let myPin = null;
            PandoraMarkers.visible().forEach((mk) => {
                const c = clampToBox(toX(mk.x), toY(mk.z), S, pr + 3 * dpr);
                const py = c.out ? Math.max(pr * 2.7, c.Y) : c.Y;
                if (mk.mine) { drawRoute(ctx, mx, my, c.X, py, mk.col, dpr, t); myPin = { mk, X: c.X, Y: py }; }
                drawPin(ctx, c.X, py, c.out ? pr * 0.85 : pr, mk.col, mk.n, dpr, c.out ? 0.85 : 1);
            });
            if (myPin) {
                const dist = Math.hypot(myPin.mk.x - me.position.x, myPin.mk.z - me.position.z);
                const txt = Math.round(dist) + ' m';
                ctx.save();
                ctx.font = '700 ' + Math.round(11 * dpr) + 'px Inter, "Segoe UI", sans-serif';
                const w = ctx.measureText(txt).width + 10 * dpr, h = 16 * dpr;
                let bx = myPin.X - w / 2, by = myPin.Y - pr * 2.75 - h - 3 * dpr;
                bx = Math.max(2 * dpr, Math.min(S - w - 2 * dpr, bx));
                if (by < 2 * dpr) by = myPin.Y + 4 * dpr;
                ctx.fillStyle = 'rgba(18, 12, 8, 0.82)';
                ctx.beginPath();
                if (ctx.roundRect) ctx.roundRect(bx, by, w, h, 3 * dpr); else ctx.rect(bx, by, w, h);
                ctx.fill();
                ctx.fillStyle = '#fff4dc';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(txt, bx + w / 2, by + h / 2 + 0.5 * dpr);
                ctx.restore();
            }
            this.unpinBtn.hidden = !PandoraMarkers.mine();

            // rekan
            const rad = 8.5 * dpr;
            if (online() && window.PandoraRemotePlayers && PandoraRemotePlayers.players) {
                const myStage = window.currentStageId || null;
                PandoraRemotePlayers.players.forEach((p, id) => {
                    if ((p.stage || null) !== myStage) return;
                    const snap = p.snapshots && p.snapshots[p.snapshots.length - 1];
                    if (!snap) return;
                    const n = PandoraSquad.no(id);
                    const c = clampToBox(toX(snap.x), toY(snap.z), S, rad + 2);
                    PandoraMinimap.drawBobber(ctx, c.X, c.Y, c.out ? rad * 0.82 : rad, n, PandoraSquad.color(n), p.dead, c.out, dpr);
                });
            }

            // diri sendiri
            const myNo = online() ? PandoraSquad.no(PandoraNet.myId) : 0;
            const c = clampToBox(mx, my, S, 12 * dpr);
            // cincin berdenyut di bawah panah: posisi sendiri mudah ditemukan & tidak tertukar dengan kursor
            const pulse = (t % 1600) / 1600;
            ctx.save();
            ctx.strokeStyle = 'rgba(255, 244, 220, ' + (0.7 * (1 - pulse)).toFixed(3) + ')';
            ctx.lineWidth = 2 * dpr;
            ctx.beginPath(); ctx.arc(c.X, c.Y, (10 + pulse * 16) * dpr, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = 'rgba(18, 12, 8, 0.55)';
            ctx.beginPath(); ctx.arc(c.X, c.Y, 13 * dpr, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
            drawArrow(ctx, c.X, c.Y, me.rotation.y, 11 * dpr, myNo ? PandoraSquad.color(myNo) : '#fff4dc', dpr);

            // jumlah ikan (sama dengan minimap)
            const fc = PandoraMinimap.fishCount;
            if (this._fc !== fc) {
                this._fc = fc;
                this.fishEl.hidden = fc < 0;
                if (fc >= 0) { this.fishEl.querySelector('i').textContent = String(fc); this.fishEl.classList.toggle('empty', fc === 0); }
            }
        }
    };
    window.PandoraWorldMap = PandoraWorldMap;

    // M: buka / tutup peta (bukan saat mengetik, tas ikan atau pengaturan terbuka). Selama peta terbuka,
    // tombol lain tidak diteruskan ke permainan; Esc menutup peta.
    window.addEventListener('keydown', (e) => {
        const t = e.target;
        const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
        if (e.code === 'KeyM' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
            const blocked = (window.PandoraFishBag && PandoraFishBag.isOpen) || (window.SettingsPanel && SettingsPanel.isOpen);
            if (!blocked && (PandoraWorldMap.isOpen || PandoraMinimap.visibleNow())) {
                if (!e.repeat) PandoraWorldMap.toggle();
                e.preventDefault();
                e.stopImmediatePropagation();
                return;
            }
        }
        if (!PandoraWorldMap.isOpen || typing) return;
        if (e.key === 'Escape') PandoraWorldMap.close();
        else if (e.key === '+' || e.key === '=') PandoraWorldMap.zoomBy(1.4);
        else if (e.key === '-' || e.key === '_') PandoraWorldMap.zoomBy(1 / 1.4);
        if (!e.ctrlKey && !e.metaKey && e.key !== 'F5' && e.key !== 'F11' && e.key !== 'F12') e.preventDefault();
        e.stopImmediatePropagation();
    }, true);

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => PandoraMinimap.build(), { once: true });
    else PandoraMinimap.build();
})();
