/* =========================================================
   BANK SFX REKAMAN (sampel audio asli, bukan sintesis gelombang)
   - Daftar suara di assets/sfx/manifest.json: { "id": ["folder/file_01.ogg", ...], ... }.
     Tiap id boleh punya beberapa varian: dipilih acak (tidak berulang berturut-turut), nada & volume sedikit diacak.
   - Posisi 3D sederhana: volume turun menurut jarak ke kamera + panning kiri/kanan.
   - Loop suasana (hutan) di-crossfade halus. Loop aliran air sengaja tidak dipakai.
   - Langkah kaki memilih permukaan: air (dangkal/dalam), batu (kerikil, tebing, di atas batu), rumput, tanah, daun.
   Bila sebuah id belum punya file, play() mengembalikan false dan pemanggil memakai suara sintesis lamanya.
   ========================================================= */
(function () {
    const MANIFEST_URL = 'assets/sfx/manifest.json';
    const MAX_VOICES = 24;

    // permukaan langkah dari lapisan cat Terra Paint (urutan sama dengan LAYERS di terra-paint.js)
    // Rumput, Rumput kering, Tanah, Kerikil, Batu tebing, Pasir, Lumpur, Daun kering, Tanah kering, Lumut
    const LAYER_SURF = ['grass', 'grass', 'dirt', 'gravel', 'stone', 'dirt', 'mud', 'leaves', 'dirt', 'grass'];
    // permukaan tanpa file sendiri jatuh ke permukaan terdekat
    // rekaman air & rumput lebih pelan dari batu/kerikil: disamakan di sini
    const SURF_GAIN = { water: 0.8, wade: 0.85, grass: 1.7, dirt: 1.5, leaves: 0.9 };
    const SURF_FALLBACK = { gravel: ['stone', 'dirt'], stone: ['gravel', 'dirt'], leaves: ['grass', 'dirt'], dirt: ['grass'], mud: ['water', 'dirt'], grass: ['dirt'], water: [] };

    const _fp = new THREE.Vector3();
    const SFX = {
        ctx: null,
        master: null,
        buffers: {},       // id -> [AudioBuffer]
        manifest: null,
        loading: null,
        lastPick: {},
        voices: 0,
        volume: 1,
        amb: {},           // id -> { src, gain, target }
        ambT: 0,

        fx() { return typeof foxSoundFX !== 'undefined' ? foxSoundFX : (window.foxSoundFX || null); },
        audioCtx() {
            const fx = this.fx();
            if (fx) { if (!fx.ctx) fx.init(); return fx.ctx; }
            return null;
        },

        // dipanggil sekali saat audio boleh jalan (Play / Mulai); aman dipanggil berulang
        init() {
            const ctx = this.audioCtx();
            if (!ctx) return;
            if (this.ctx !== ctx) {
                this.ctx = ctx;
                this.master = ctx.createGain();
                this.master.gain.value = this.volume;
                this.master.connect(ctx.destination);
            }
            if (!this.loading) this.loading = this.load();
        },

        async load() {
            try {
                const res = await fetch(MANIFEST_URL, { cache: 'no-cache' });
                if (!res.ok) return;
                const man = await res.json();
                this.manifest = man;
                const jobs = [];
                // Ogg Vorbis bila bisa, selain itu .m4a (AAC) bernama sama (Safari / iOS lama)
                const a = document.createElement('audio');
                const ogg = !!(a.canPlayType && a.canPlayType('audio/ogg; codecs="vorbis"'));
                Object.keys(man).forEach((id) => {
                    if (id.charAt(0) === '_' || !Array.isArray(man[id])) return;
                    man[id].forEach((file) => jobs.push(this.loadOne(id, 'assets/sfx/' + (ogg ? file : file.replace(/\.ogg$/i, '.m4a')))));
                });
                await Promise.all(jobs);
            } catch (e) { /* manifest tidak ada: semua pemanggil memakai sintesis */ }
        },

        async loadOne(id, url) {
            try {
                const res = await fetch(url);
                if (!res.ok) return;
                const data = await res.arrayBuffer();
                const buf = await new Promise((ok, fail) => this.ctx.decodeAudioData(data, ok, fail));
                (this.buffers[id] || (this.buffers[id] = [])).push(buf);
            } catch (e) { console.warn('[SFX] gagal memuat', url); }
        },

        has(id) { return !!(this.buffers[id] && this.buffers[id].length); },
        muted() { const fx = this.fx(); return !!(fx && fx.muted); },
        isInMenu() {
            return !!(window.PandoraGamePaused || window.PandoraRenderHold ||
                (window.PandoraLobby && PandoraLobby.isOpen && PandoraLobby.isOpen()) ||
                document.getElementById('game-title-screen'));
        },

        pick(id) {
            const list = this.buffers[id];
            if (!list || !list.length) return null;
            if (list.length === 1) return list[0];
            let i = Math.floor(Math.random() * list.length);
            if (i === this.lastPick[id]) i = (i + 1) % list.length;
            this.lastPick[id] = i;
            return list[i];
        },

        // jarak & arah dari kamera: [gain jarak, pan -1..1]
        spatial(pos, ref) {
            if (!pos || typeof camera === 'undefined') return [1, 0];
            const c = camera.position;
            const dx = pos.x - c.x, dy = pos.y - c.y, dz = pos.z - c.z;
            const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const r = ref || 6;
            const g = d <= r ? 1 : r / (r + (d - r) * 1.15);
            const e = camera.matrixWorld.elements; // sumbu kanan kamera = kolom pertama
            const pan = d > 0.3 ? Math.max(-1, Math.min(1, (dx * e[0] + dy * e[1] + dz * e[2]) / d)) * 0.75 : 0;
            return [g, pan];
        },

        // opsi: vol, rate, rand (acakan nada), pos (Vector3 dunia), ref (jarak tanpa redaman), max (jarak terdengar)
        play(id, o = {}) {
            if (this.muted() || this.isInMenu()) return this.has(id); // dianggap terputar: jangan jatuh ke sintesis
            this.init();
            const buf = this.pick(id);
            if (!buf || !this.ctx) return false;
            const ctx = this.ctx;
            if (ctx.state === 'suspended') ctx.resume();
            if (this.voices >= MAX_VOICES) return true;
            let [g, pan] = this.spatial(o.pos, o.ref);
            if (o.pos && typeof camera !== 'undefined' && camera.position.distanceTo(o.pos) > (o.max || 45)) return true;
            const vol = (o.vol == null ? 1 : o.vol) * g * (0.88 + Math.random() * 0.12);
            if (vol < 0.004) return true;
            const src = ctx.createBufferSource();
            src.buffer = buf;
            const rnd = o.rand == null ? 0.06 : o.rand;
            src.playbackRate.value = (o.rate || 1) * (1 + (Math.random() * 2 - 1) * rnd);
            const gain = ctx.createGain();
            gain.gain.value = vol;
            let node = gain;
            if (ctx.createStereoPanner && pan) {
                const p = ctx.createStereoPanner();
                p.pan.value = pan;
                gain.connect(p);
                node = p;
            }
            node.connect(this.master);
            src.connect(gain);
            this.voices++;
            src.onended = () => { this.voices--; try { node.disconnect(); } catch (e) { /* */ } };
            src.start(ctx.currentTime + (o.delay || 0));
            return true;
        },

        // ---------- Loop suasana ----------
        setLoop(id, target, fade = 1.5) {
            if (!this.ctx || !this.has(id)) return;
            let a = this.amb[id];
            if (!a && target <= 0.001) return;
            const ctx = this.ctx;
            if (!a) {
                const src = ctx.createBufferSource();
                src.buffer = this.pick(id);
                src.loop = true;
                const gain = ctx.createGain();
                gain.gain.value = 0;
                src.connect(gain);
                gain.connect(this.master);
                // mulai di titik acak supaya loop yang sama tidak terdengar seragam tiap kali
                src.start(0, Math.random() * src.buffer.duration);
                a = this.amb[id] = { src, gain, target: 0 };
            }
            if (Math.abs(a.target - target) < 0.01) return;
            a.target = target;
            const now = ctx.currentTime;
            a.gain.gain.cancelScheduledValues(now);
            a.gain.gain.setValueAtTime(a.gain.gain.value, now);
            a.gain.gain.linearRampToValueAtTime(target, now + fade);
        },

        stopLoops(fade = 0.8) {
            Object.keys(this.amb).forEach((id) => {
                const a = this.amb[id];
                if (!this.ctx) return;
                const now = this.ctx.currentTime;
                a.gain.gain.cancelScheduledValues(now);
                a.gain.gain.setValueAtTime(a.gain.gain.value, now);
                a.gain.gain.linearRampToValueAtTime(0, now + fade);
                try { a.src.stop(now + fade + 0.05); } catch (e) { /* */ }
                delete this.amb[id];
            });
        },

        // Hentikan semua suara in-game saat keluar ke room/lobby/menu jeda/layar judul
        silence(fade = 0.15) {
            if (Object.keys(this.amb).length) this.stopLoops(fade);
            this.feet.clear();
            if (window.PandoraWeather && PandoraWeather.stopAudio) PandoraWeather.stopAudio(fade);
            if (!this.ctx) return;
            if (this._silenced) return;
            this._silenced = true;
            if (this.master) {
                const now = this.ctx.currentTime;
                this.master.gain.cancelScheduledValues(now);
                this.master.gain.setValueAtTime(this.master.gain.value, now);
                this.master.gain.linearRampToValueAtTime(0, now + Math.max(0.02, fade));
            }
            clearTimeout(this._suspendTimer);
            this._suspendTimer = setTimeout(() => {
                if (this._silenced && this.ctx && this.ctx.state === 'running') {
                    this.ctx.suspend().catch(() => {});
                }
            }, Math.round(Math.max(0.05, fade) * 1000) + 60);
        },

        wake() {
            clearTimeout(this._suspendTimer);
            this._suspendTimer = null;
            if (!this.ctx) return;
            if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
            if (this._silenced) {
                this._silenced = false;
                if (this.master) {
                    const now = this.ctx.currentTime;
                    this.master.gain.cancelScheduledValues(now);
                    this.master.gain.setValueAtTime(this.master.gain.value, now);
                    this.master.gain.linearRampToValueAtTime(this.volume, now + 0.15);
                }
            }
        },

        waterLevel(x, z) {
            const TP = window.TerraPaint;
            if (TP && TP.ready && TP.waterLevelAt) { const l = TP.waterLevelAt(x, z); if (l === l) return l; }
            if (typeof isWaterAtWorld === 'function' && typeof hasWaterDrawn === 'function' && hasWaterDrawn() && isWaterAtWorld(x, z)) {
                return typeof getWaterCurrentLevel === 'function' ? getWaterCurrentLevel() : 0;
            }
            return NaN;
        },

        // jarak ke air terdekat di sekitar titik (sampel cincin), 0 = di air, 1 = tidak ada air dalam 24 m
        waterProximity(p) {
            if (this.waterLevel(p.x, p.z) === this.waterLevel(p.x, p.z)) return 0;
            for (const r of [4, 9, 16, 24]) {
                for (let k = 0; k < 10; k++) {
                    const a = k / 10 * Math.PI * 2;
                    const l = this.waterLevel(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r);
                    if (l === l) return r / 24;
                }
            }
            return 1;
        },

        // dipanggil render loop: suasana hanya di Play Mode aktif (bukan di lobby/room/title/jeda)
        update(dt) {
            const play = typeof isPlayMode !== 'undefined' && isPlayMode && !this.muted() && !this.isInMenu();
            if (!play) { this.silence(0.2); return; }
            if (!this.ctx) {
                this.init();
                if (!this.ctx) return;
            }
            this.wake();
            if (this.stepsReady()) {
                if (window.wolfCharacter) this.trackFeet(wolfCharacter, dt);
                const R = window.PandoraRemotePlayers;
                if (R && R.active && R.players) R.players.forEach(p => this.trackFeet(p.instance, dt));
                for (const inst of this.feet.keys()) if (!inst.root || !inst.root.parent) this.feet.delete(inst);
            }
            this.ambT -= dt;
            if (this.ambT > 0) return;
            this.ambT = 0.5;
            const day = this.ambDay();
            this.setLoop('amb_forest', 0.3 * day, 2.5);
        },

        // 1 = siang, 0 = malam (bila ada sistem waktu; default siang)
        ambDay() {
            const tod = window.PandoraTimeOfDay;
            if (tod && typeof tod.daylight === 'function') return Math.max(0, Math.min(1, tod.daylight()));
            return 1;
        },

        // ---------- Langkah kaki ----------
        surfaceAt(x, y, z) {
            const lvl = this.waterLevel(x, z);
            if (lvl === lvl && lvl - y > -0.08) return lvl - y > 0.35 ? 'wade' : 'water';
            const ground = typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(x, z) : y;
            if (y - ground > 0.25) return 'stone'; // berdiri di atas batu / objek
            const TP = window.TerraPaint;
            const L = TP && TP.layerAt ? TP.layerAt(x, z) : -1;
            return L >= 0 ? LAYER_SURF[L] || 'grass' : 'grass';
        },

        resolveSurf(kind, surf) {
            if (surf === 'wade') return this.has(kind + '_wade') ? kind + '_wade' : (this.has(kind + '_water') ? kind + '_water' : null);
            if (this.has(kind + '_' + surf)) return kind + '_' + surf;
            for (const f of SURF_FALLBACK[surf] || []) if (this.has(kind + '_' + f)) return kind + '_' + f;
            return null;
        },

        // ada sampel langkah: langkah diambil dari kontak telapak kaki animasi, bukan ketukan berirama
        stepsReady() {
            if (this._stepsReady == null || this._stepsN !== Object.keys(this.buffers).length) {
                this._stepsN = Object.keys(this.buffers).length;
                this._stepsReady = Object.keys(this.buffers).some(k => k.startsWith('step_'));
            }
            return this._stepsReady;
        },

        // Deteksi telapak menapak dari tulang kaki: tinggi telapak terhadap akar karakter turun ke titik terendahnya
        // (dengan histeresis) selagi karakter bergerak = satu langkah. Dipakai untuk pemain sendiri & pemain lain.
        feet: new Map(),
        trackFeet(inst, dt) {
            const H = window.PandoraHitboxSystem;
            if (!inst || !inst.root || !inst.root.visible || !inst.isLoaded || !H || !H.resolveBone) return;
            let st = this.feet.get(inst);
            if (!st) {
                st = { prev: inst.root.position.clone(), speed: 0, f: [] };
                ['LeftFoot', 'RightFoot'].forEach(n => st.f.push({ n, lo: 1e9, armed: false, cool: 0 }));
                this.feet.set(inst, st);
            }
            const rp = inst.root.position;
            const v = Math.hypot(rp.x - st.prev.x, rp.z - st.prev.z) / Math.max(1e-3, dt);
            st.prev.copy(rp);
            st.speed += (Math.min(v, 12) - st.speed) * Math.min(1, dt * 8);
            const moving = st.speed > 0.35;
            // tumit menapak: telapak turun dari ayunan dan sudah dekat ke titik terendahnya
            // (ambang = 30% dari tinggi ayunan di atas dasar), bukan menunggu tengah tapakan
            for (const f of st.f) {
                const b = H.resolveBone(inst, f.n);
                if (!b) continue;
                b.getWorldPosition(_fp);
                const h = _fp.y - rp.y;
                f.cool -= dt;
                f.lo = Math.min(f.lo + dt * 0.08, h); // dasar perlahan naik lagi (lereng, ganti animasi)
                if (h > f.lo + 0.06) { f.armed = true; f.peak = Math.max(f.peak || 0, h); }
                const thr = f.lo + Math.max(0.02, ((f.peak || h) - f.lo) * 0.3);
                const falling = f.prevH != null && h < f.prevH;
                f.prevH = h;
                if (f.armed && falling && h < thr && f.cool <= 0) {
                    f.armed = false;
                    f.peak = 0;
                    f.cool = 0.18;
                    if (moving) this.footstep(_fp.clone(), 0.55 + Math.min(1, st.speed / 6) * 0.75);
                }
            }
        },

        footstep(pos, intensity = 1) {
            if (!pos) return false;
            const surf = this.surfaceAt(pos.x, pos.y, pos.z);
            const id = this.resolveSurf('step', surf);
            if (!id) return false;
            // di air kecipak lari tidak boleh menyamai cebur: intensitas dibatasi
            const wet = surf === 'water' || surf === 'wade';
            const run = Math.max(0.3, Math.min(wet ? 1 : 1.4, intensity));
            return this.play(id, { pos, vol: 0.95 * run * (SURF_GAIN[surf] || 1), rand: 0.08, ref: 7, max: 30 });
        },

        land(pos, intensity = 1) {
            if (!pos) return false;
            const surf = this.surfaceAt(pos.x, pos.y, pos.z);
            const id = this.resolveSurf('land', surf) || this.resolveSurf('step', surf);
            if (!id) return false;
            return this.play(id, { pos, vol: 0.6 + Math.min(1, intensity) * 0.4, rate: id.startsWith('step') ? 0.85 : 1, ref: 4 });
        }
    };

    window.PandoraSFX = SFX;
})();
