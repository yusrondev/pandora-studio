/* =========================================================
   PEMAIN LAIN (multiplayer)
   - Mengirim keadaan pemain lokal ~15x/detik: posisi, hadap, HP, stage, dan
     bobot + waktu setiap animasi yang sedang aktif.
   - Menampilkan pemain lain memakai model hero yang sama. Animasi tidak
     dijalankan ulang oleh state machine lokal: bobot dan waktu tiap aksi
     disalin dari pengirim, jadi pukulan, tendangan, blok, kena hit, dodge,
     dan gugur terlihat persis seperti di layar pemiliknya.
   - Posisi digambar sedikit di belakang paket terbaru dan diinterpolasi
     supaya gerakan tetap mulus walau paket datang tidak rata.
   ========================================================= */
(function () {
    const SEND_HZ = 15;
    const INTERP_DELAY_MS = 110;
    const MAX_SNAPSHOTS = 24;
    const TIME_SNAP_THRESHOLD = 0.22;   // Detik: selisih waktu animasi yang langsung dikoreksi
    const WEIGHT_RATE = 18;             // Kecepatan bobot mengejar bobot pengirim
    const STALE_MS = 6000;              // Tanpa paket selama ini: pemain dianggap terputus/AFK
    const TAG_HEIGHT = 2.35;
    const SPAWN_RING = 2.4;

    const r2 = v => Math.round(v * 100) / 100;
    const r3 = v => Math.round(v * 1000) / 1000;

    function lerpAngle(a, b, t) {
        let d = b - a;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        return a + d * t;
    }

    // Aksi tambahan yang dibuat modul lain hanya saat dipakai (dodge, backflip, ultimate)
    function lazyClip(key) {
        if (key === 'dodge' && window.PandoraDodge) return PandoraDodge.clip;
        if (key === 'backflip' && window.PandoraBackflip) return PandoraBackflip.clip;
        if (key === 'rageIntro' && window.PandoraUltimate) return PandoraUltimate.rageClip;
        if (key === 'jutsuPose' && window.PandoraUltimate) return PandoraUltimate.jutsuClip;
        return null;
    }

    function uniqueActions(instance) {
        const out = [];
        const seen = new Set();
        if (!instance || !instance.actions) return out;
        Object.keys(instance.actions).forEach(key => {
            const action = instance.actions[key];
            if (!action || seen.has(action)) return;
            seen.add(action);
            out.push([key, action]);
        });
        return out;
    }

    // ---------- Papan nama ----------
    function createNameTag() {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 72;
        const texture = new THREE.CanvasTexture(canvas);
        texture.encoding = THREE.sRGBEncoding;
        const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false });
        const sprite = new THREE.Sprite(material);
        sprite.scale.set(1.6, 0.45, 1);
        sprite.renderOrder = 999;
        sprite.userData.isRemoteNameTag = true;
        return { sprite, canvas, texture, key: '' };
    }

    function drawNameTag(tag, name, hpPct, isHost, dead) {
        const key = name + '|' + Math.round(hpPct * 40) + '|' + isHost + '|' + dead;
        if (tag.key === key) return;
        tag.key = key;
        const ctx = tag.canvas.getContext('2d');
        ctx.clearRect(0, 0, 256, 72);
        ctx.font = '600 26px "Pandora Serif", Georgia, serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const label = (isHost ? '♛ ' : '') + name;
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(0,0,0,0.75)';
        ctx.strokeText(label, 128, 24);
        ctx.fillStyle = dead ? '#9a958c' : (isHost ? '#f0c879' : '#f2eee6');
        ctx.fillText(label, 128, 24);
        // Bar HP
        const w = 150, h = 9, x = 128 - w / 2, y = 48;
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
        ctx.fillStyle = '#3a1a16';
        ctx.fillRect(x, y, w, h);
        const pct = Math.max(0, Math.min(1, hpPct));
        ctx.fillStyle = pct > 0.5 ? '#7fd46b' : (pct > 0.25 ? '#e6b84a' : '#e05a45');
        ctx.fillRect(x, y, w * pct, h);
        tag.texture.needsUpdate = true;
    }

    // ---------- Satu pemain lain ----------
    class RemotePlayer {
        constructor(id, char, name) {
            this.id = id;
            this.char = char;
            this.name = name;
            this.snapshots = [];
            this.anim = {};          // key -> [weight, time, timeScale]
            this.animFresh = false;
            this.lastHeard = performance.now();
            this.hp = 1;
            this.dead = false;
            this.stage = null;
            this.instance = null;
            this.tag = createNameTag();
            scene.add(this.tag.sprite);
            this.buildModel();
        }

        buildModel() {
            if (this.instance && this.instance.root) scene.remove(this.instance.root);
            const instance = createWolfCharacterModel(this.char);
            instance.isRemotePlayer = true;
            instance.root.userData.isRemotePlayer = true;
            instance.root.userData.remotePlayerId = this.id;
            instance.root.visible = false;
            instance.root.traverse(child => { if (child.isMesh) child.frustumCulled = false; });
            scene.add(instance.root);
            this.instance = instance;
            // Model dibuat sebelum FBX siap: bobot awal dipasang begitu mixer ada
            this.boundMixer = null;
        }

        setChar(char) {
            if (!char || char === this.char) return;
            this.char = char;
            this.buildModel();
        }

        push(msg) {
            const now = performance.now();
            this.lastHeard = now;
            if (Array.isArray(msg.p)) {
                this.snapshots.push({ at: now, x: msg.p[0], y: msg.p[1], z: msg.p[2], r: msg.r || 0 });
                if (this.snapshots.length > MAX_SNAPSHOTS) this.snapshots.shift();
            }
            if (Array.isArray(msg.a)) {
                const anim = {};
                msg.a.forEach(entry => {
                    if (Array.isArray(entry) && typeof entry[0] === 'string') anim[entry[0]] = entry;
                });
                this.anim = anim;
                this.animFresh = true;
            }
            if (typeof msg.hp === 'number') this.hp = msg.hp;
            this.dead = !!msg.d;
            if (msg.st !== undefined) this.stage = msg.st;
            if (msg.c && msg.c !== this.char) this.setChar(msg.c);
        }

        sampleTransform(now) {
            const snaps = this.snapshots;
            if (snaps.length === 0) return null;
            const renderAt = now - INTERP_DELAY_MS;
            if (snaps.length === 1 || renderAt <= snaps[0].at) return snaps[0];
            for (let i = snaps.length - 1; i > 0; i--) {
                const a = snaps[i - 1];
                const b = snaps[i];
                if (renderAt >= a.at) {
                    if (renderAt >= b.at) return b; // Paket terlambat: tahan di posisi terakhir
                    const t = (renderAt - a.at) / Math.max(1, b.at - a.at);
                    return {
                        x: a.x + (b.x - a.x) * t,
                        y: a.y + (b.y - a.y) * t,
                        z: a.z + (b.z - a.z) * t,
                        r: lerpAngle(a.r, b.r, t)
                    };
                }
            }
            return snaps[snaps.length - 1];
        }

        ensureLazyAction(key) {
            const inst = this.instance;
            if (inst.actions[key]) return inst.actions[key];
            const clip = lazyClip(key);
            if (!clip || typeof sanitizeAnimationClipForModel !== 'function') return null;
            const target = inst.modelMesh || inst.meshContainer || inst.root;
            const action = inst.mixer.clipAction(sanitizeAnimationClipForModel(clip, target));
            action.setLoop(THREE.LoopOnce);
            action.clampWhenFinished = true;
            action.setEffectiveWeight(0);
            action.play();
            inst.actions[key] = action;
            return action;
        }

        applyAnimation(dt) {
            const inst = this.instance;
            if (!inst || !inst.mixer || !inst.isLoaded) return;
            if (this.boundMixer !== inst.mixer) {
                this.boundMixer = inst.mixer;
                // State machine lokal tidak pernah menyentuh model ini: semua aksi diambil alih
                uniqueActions(inst).forEach(([, action]) => {
                    action.stopFading();
                    action.enabled = true;
                    action.play();
                });
                this.animFresh = true;
            }
            if (this.animFresh) {
                Object.keys(this.anim).forEach(key => this.ensureLazyAction(key));
            }
            const blend = Math.min(1, dt * WEIGHT_RATE);
            uniqueActions(inst).forEach(([key, action]) => {
                const entry = this.anim[key];
                const target = entry ? entry[1] : 0;
                const current = action.getEffectiveWeight();
                const next = Math.abs(target - current) < 0.01 ? target : current + (target - current) * blend;
                action.enabled = true;
                action.setEffectiveWeight(next);
                if (!entry) return;
                action.timeScale = typeof entry[3] === 'number' ? entry[3] : 1;
                if (this.animFresh) {
                    const duration = action.getClip().duration || 0;
                    const remoteTime = entry[2];
                    if (action.paused && remoteTime < duration - 0.02) action.paused = false;
                    if (!action.isRunning() && !action.paused) action.play();
                    if (Math.abs(action.time - remoteTime) > TIME_SNAP_THRESHOLD) action.time = remoteTime;
                }
            });
            this.animFresh = false;
            inst.mixer.update(dt);
        }

        update(dt, now, myStage) {
            const inst = this.instance;
            if (!inst || !inst.root) return;
            const sameStage = this.stage == null || myStage == null || this.stage === myStage;
            const stale = now - this.lastHeard > STALE_MS;
            const pose = this.sampleTransform(now);
            const visible = !!pose && sameStage && inst.isLoaded;
            inst.root.visible = visible;
            this.tag.sprite.visible = visible;
            if (!visible) return;
            inst.root.position.set(pose.x, pose.y, pose.z);
            inst.root.rotation.y = pose.r;
            this.applyAnimation(dt);
            const info = window.PandoraNet ? PandoraNet.player(this.id) : null;
            const isHost = !!(PandoraNet.room && PandoraNet.room.hostId === this.id);
            drawNameTag(this.tag, (info && info.name) || this.name || 'Pemain', this.hp, isHost, this.dead || stale);
            this.tag.sprite.position.set(pose.x, pose.y + TAG_HEIGHT, pose.z);
            this.tag.sprite.material.opacity = stale ? 0.45 : 1;
        }

        dispose() {
            if (this.instance && this.instance.root) scene.remove(this.instance.root);
            if (this.instance && this.instance.mixer) this.instance.mixer.stopAllAction();
            scene.remove(this.tag.sprite);
            this.tag.texture.dispose();
            this.tag.sprite.material.dispose();
            this.instance = null;
        }
    }

    // ---------- Pengelola ----------
    const PandoraRemotePlayers = {
        players: new Map(),
        active: false,
        _sendTimer: null,
        _unsubs: [],

        start() {
            if (this.active) return;
            this.active = true;
            const net = window.PandoraNet;
            this._unsubs = [
                net.on('state', msg => this.onState(msg)),
                net.on('left', msg => this.remove(msg.id)),
                net.on('room', room => this.syncRoster(room))
            ];
            if (net.room) this.syncRoster(net.room);
            this._sendTimer = setInterval(() => this.sendLocalState(), 1000 / SEND_HZ);
        },

        stop() {
            this.active = false;
            clearInterval(this._sendTimer);
            this._sendTimer = null;
            this._unsubs.forEach(off => off());
            this._unsubs = [];
            this.players.forEach(p => p.dispose());
            this.players.clear();
        },

        // Pemain yang keluar dari room dihapus; karakter yang diganti di lobby ikut diperbarui
        syncRoster(room) {
            if (!room) return;
            const ids = new Set(room.players.map(p => p.id));
            Array.from(this.players.keys()).forEach(id => { if (!ids.has(id)) this.remove(id); });
            room.players.forEach(p => {
                const remote = this.players.get(p.id);
                if (remote) {
                    remote.name = p.name;
                    remote.setChar(p.char);
                }
            });
        },

        onState(msg) {
            if (!this.active || !msg.id || msg.id === PandoraNet.myId) return;
            let remote = this.players.get(msg.id);
            if (!remote) {
                const info = PandoraNet.player(msg.id);
                remote = new RemotePlayer(msg.id, msg.c || (info && info.char) || 'red', (info && info.name) || 'Pemain');
                this.players.set(msg.id, remote);
            }
            remote.push(msg);
        },

        remove(id) {
            const remote = this.players.get(id);
            if (!remote) return;
            remote.dispose();
            this.players.delete(id);
        },

        sendLocalState() {
            const net = window.PandoraNet;
            if (!this.active || !net || !net.inGame) return;
            if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
            const ch = window.wolfCharacter;
            if (!ch || !ch.root) return;
            const pos = ch.root.position;
            const anim = [];
            uniqueActions(ch).forEach(([key, action]) => {
                if (!action.enabled) return;
                const w = action.getEffectiveWeight();
                if (w < 0.02) return;
                const entry = [key, r2(w), r3(action.time)];
                if (Math.abs(action.timeScale - 1) > 0.01) entry.push(r2(action.timeScale));
                anim.push(entry);
            });
            const hp = (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.max > 0)
                ? PlayerHealthState.current / PlayerHealthState.max : 1;
            net.sendState({
                p: [r3(pos.x), r3(pos.y), r3(pos.z)],
                r: r3(ch.root.rotation.y),
                a: anim,
                hp: r2(hp),
                d: ch.isDead ? 1 : 0,
                c: window.currentFoxSpeciesKey || ch.speciesKey,
                st: window.currentStageId || null
            });
        },

        // Dipanggil render loop setiap frame
        update(dt) {
            if (!this.active || this.players.size === 0) return;
            const now = performance.now();
            const myStage = window.currentStageId || null;
            this.players.forEach(p => p.update(dt, now, myStage));
        },

        // Pemain tidak muncul bertumpuk di satu titik spawn: tiap kursi room mendapat posisi melingkar
        spawnOffset() {
            const net = window.PandoraNet;
            if (!net || !net.inGame || !net.room) return { x: 0, z: 0 };
            const players = (net.startInfo && net.startInfo.players) || net.room.players;
            const index = Math.max(0, players.findIndex(p => p.id === net.myId));
            if (index === 0) return { x: 0, z: 0 };
            const angle = (index - 1) / Math.max(1, players.length - 1) * Math.PI * 2;
            return { x: Math.sin(angle) * SPAWN_RING, z: Math.cos(angle) * SPAWN_RING };
        }
    };

    window.PandoraRemotePlayers = PandoraRemotePlayers;
})();
