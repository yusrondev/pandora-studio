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
    function buildBackground(size) {
        const N = BG_RES;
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
            ctx.arc(px, pz, Math.max(1.1, 1.4 * (t.scale ? t.scale.x : 1)), 0, Math.PI * 2);
            ctx.fill();
        }
        return cv;
    }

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
            el.innerHTML = '<div class="hm-frame"><canvas></canvas><i class="hm-n">N</i></div><div class="hm-label"><b></b><span></span></div>';
            document.body.appendChild(el);
            this.el = el;
            this.canvas = el.querySelector('canvas');
            this.ctx = this.canvas.getContext('2d');
            this.label = el.querySelector('.hm-label b');
            this.coords = el.querySelector('.hm-label span');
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
            this.draw(size);
        },

        draw(size) {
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
            const r = me.rotation.y;
            const fx = Math.sin(r), fz = Math.cos(r);
            const a = Math.atan2(fz, fx);
            const sz = Math.max(7, S * 0.06);
            ctx.save();
            ctx.translate(mx, my);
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

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => PandoraMinimap.build(), { once: true });
    else PandoraMinimap.build();
})();
