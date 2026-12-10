/* =========================================================
   GERAKAN TOMBOL PAD SAAT TANGAN KOSONG
   Bila hero aktif punya hero/<folder>/square.fbx, triangle.fbx, atau circle.fbx, tombol kotak /
   segitiga / lingkaran memutar klip itu (sekali jalan) selama tangan kosong: tidak memegang joran
   maupun senjata. Hero tanpa file tersebut tetap memakai pukul / tendang / dodge seperti biasa.

   - File didaftarkan otomatis oleh api/heroes.php sebagai klip ekstra bernama square/triangle/circle.
   - Keyboard: klik kiri = kotak, klik kanan = segitiga, Q = lingkaran (sama seperti pemetaan serangan).
   - Klip menimpa animasi lain lewat castAction (seperti dodge), lalu berbaur kembali ke idle.
   - Menekan arah gerak atau melompat membatalkan gerakan; tombol yang sama ditekan lagi = ulang dari awal.
   ========================================================= */
const PAD_MOVE_KEYS = ['square', 'triangle'];
const PAD_MOVE_BLEND_OUT = 0.22;    // Detik terakhir klip berbaur kembali ke idle

const PandoraPadMoves = {
    active: null,        // Nama klip yang sedang diputar
    time: 0,

    character() {
        return (typeof wolfCharacter !== 'undefined' && wolfCharacter) ? wolfCharacter : window.wolfCharacter;
    },

    // Tangan kosong = tidak memegang joran dan tidak memegang senjata/item
    isEmptyHand() {
        if (window.PandoraFishing && PandoraFishing.equipped) return false;
        if (typeof ItemSystem !== 'undefined' && ItemSystem.equippedItem) return false;
        return true;
    },

    // Hero aktif punya klip untuk tombol ini dan sedang tangan kosong
    handles(key) {
        const c = this.character();
        return !!(c && c.actions && c.actions[key] && this.isEmptyHand());
    },

    canStart(c) {
        if (typeof isPlayMode === 'undefined' || !isPlayMode) return false;
        if (!c || !c.root || !c.mixer || c.isDead || c.isJumping || c.isTakingHit) return false;
        if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) return false;
        if (window.PandoraUltimateCasting || window.PandoraGamePaused || window.PandoraFishingBusy) return false;
        if (typeof CinematicPlayer !== 'undefined' && CinematicPlayer.active) return false;
        if (window.PandoraBackflip && PandoraBackflip.active) return false;
        if (window.PandoraDodge && PandoraDodge.isBusy(c)) return false;
        // Pose lain yang sedang menimpa (jutsu, rage) tidak boleh dipotong
        const own = this.active && c.castAction === c.actions[this.active];
        return !(c.castAction && !own && c.castTarget);
    },

    // Dipanggil dari tombol. true = tombol ditangani di sini (aksi bawaan tidak dijalankan).
    request(key) {
        if (!this.handles(key)) return false;
        const c = this.character();
        if (!this.canStart(c)) return true; // Tetap ditelan: tangan kosong tidak memukul dengan klip pengganti
        this.start(c, key);
        return true;
    },

    start(c, key) {
        if (this.active && this.active !== key) this.stop(c, true);
        if (c.isPunching && typeof c.cancelPunch === 'function') c.cancelPunch();
        if (c.isKicking && typeof c.cancelKick === 'function') c.cancelKick();
        if (c.isBlocking && typeof c.stopBlock === 'function') c.stopBlock();

        const action = c.actions[key];
        action.reset();
        if (typeof action.stopFading === 'function') action.stopFading();
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        action.timeScale = 1;
        action.enabled = true;
        action.play();

        c.castAction = action;
        c.castTarget = 1;
        c.castWeight = Math.max(c.castWeight || 0, 0.35);
        c.idleTimer = 0;
        c.activeIdleKey = null;
        c.idleCycleTimer = 0;

        this.active = key;
        this.time = 0;
    },

    // hard = lepas seketika (ganti klip / reset); selain itu berbaur keluar
    stop(c, hard = false) {
        const key = this.active;
        this.active = null;
        if (!c || !key || !c.actions) return;
        const action = c.actions[key];
        if (c.castAction !== action) return;
        c.castTarget = 0;
        if (hard) {
            c.castWeight = 0;
            action.stop();
            c.castAction = null;
        }
    },

    // Dipanggil tiap frame dari fisika pemain. moving = ada input arah / lompat.
    update(dt, c, moving) {
        if (!this.active) return;
        const action = c && c.actions ? c.actions[this.active] : null;
        if (!action || c.castAction !== action || c.isDead || c.isTakingHit || !this.isEmptyHand()) {
            this.stop(c, !action || c.castAction !== action);
            return;
        }
        if (moving) {
            this.stop(c);
            return;
        }
        this.time += dt;
        if (this.time >= action.getClip().duration - PAD_MOVE_BLEND_OUT) this.stop(c);
    }
};
window.PandoraPadMoves = PandoraPadMoves;

/* =========================================================
   LEMPAR KERIKIL / BATU KECIL (PandoraPebbleThrow)
   - Menggantikan aksi lama tombol O (circle) dengan throw-object.fbx.
   - Di area berkerikil (TerraPaint.pebbleWeightAt): klik O / Q untuk mengambil kerikil ke tangan kanan.
   - Tahan O / Q saat membawa kerikil: masuk pose membidik tepat di frame 65 / 146 (Mixamo),
     menampilkan crosshair 3D + lintasan parabola ke titik jatuh (air / daratan / objek 3D).
   - Lepas O / Q: lempar kerikil ke arah crosshair. Jika jatuh di air, langsung menimbulkan riak
     dan mendistraksi / membubarkan ikan di sekitar titik jatuh (sinkron online).
   ========================================================= */
(function () {
    const AIM_RATIO = 65 / 146;      // Frame 65 / 146 Mixamo: pose ancang-ancang membidik
    const RELEASE_RATIO = 75 / 146;  // Momen tepat tangan kanan melontarkan kerikil
    const GRAVITY = -14.8;
    const ARC_DOTS = 12;
    const PEBBLE_SCARE_R = 7.2;

    const PandoraPebbleThrow = {
        hasPebble: false,
        state: 'idle',        // 'idle' | 'aim' | 'throw'
        heldMesh: null,
        crosshair: null,
        crossMat: null,
        crossBeaconMat: null,
        arcDots: null,
        arcDotMat: null,
        promptEl: null,
        nearPebble: false,
        holdingCircle: false,
        aimHoldT: 0,
        aimRangeBias: 0,      // dikendalikan analog atas/bawah saat membidik (-1 dekat .. +1 jauh)
        aimReady: false,      // true setelah animasi sampai frame 65 (posisi menahan bidik)
        aimPos: new THREE.Vector3(),
        aimVel: new THREE.Vector3(),
        aimStart: new THREE.Vector3(),
        aimIsWater: false,
        aimValid: false,
        launched: false,
        throwAct: null,
        flying: [],           // kerikil yang sedang terbang / memantul
        _v1: new THREE.Vector3(),
        _v2: new THREE.Vector3(),
        _v3: new THREE.Vector3(),
        _v4: new THREE.Vector3(),

        char() {
            return (typeof wolfCharacter !== 'undefined' && wolfCharacter) ? wolfCharacter : window.wolfCharacter;
        },

        isEmptyHand() {
            if (window.PandoraFishing && PandoraFishing.equipped) return false;
            if (typeof ItemSystem !== 'undefined' && ItemSystem.equippedItem) return false;
            return true;
        },

        // Pakai animasi asli throw-object.fbx (full-body) tanpa modifikasi kustom
        getAction(c) {
            if (!c || !c.actions) return null;
            return c.actions.throwObject || c.actions.throw_object || null;
        },

        canUse(c) {
            if (typeof isPlayMode === 'undefined' || !isPlayMode) return false;
            if (!c || !c.root || !c.mixer || !c.isLoaded || c.isDead || c.isJumping || c.isTakingHit) return false;
            if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) return false;
            if (window.PandoraUltimateCasting || window.PandoraGamePaused || window.PandoraFishingBusy) return false;
            if (typeof isFoxSwimmingDeep !== 'undefined' && isFoxSwimmingDeep) return false;
            if (window.isFoxShoulderInWater) return false;
            if (window.PandoraDodge && PandoraDodge.isBusy(c)) return false;
            if (window.PandoraBackflip && PandoraBackflip.active) return false;
            if (window.PandoraRockSeat && PandoraRockSeat.active) return false;   // sedang duduk di batu
            return this.isEmptyHand();
        },

        // Cek apakah posisi (x, z) tergenang air (sungai/kolam TerraPaint maupun air water-manager)
        isInWaterAt(x, z) {
            const F = window.PandoraFishing;
            if (F && F.waterInfo) {
                const wi = F.waterInfo(x, z);
                if (wi && wi.depth > 0.03) return true;
            }
            const TP = window.TerraPaint;
            if (TP && TP.ready && TP.waterDepthAt && TP.waterDepthAt(x, z) > 0.03) return true;
            if (typeof isWaterAtWorld === 'function' && isWaterAtWorld(x, z)) {
                const wl = typeof getWaterCurrentLevel === 'function' ? getWaterCurrentLevel() : 0;
                const gy = typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(x, z) : 0;
                if (wl - gy > 0.03) return true;
            }
            return false;
        },

        // Karakter harus benar-benar berhenti (tidak berjalan / berlari) untuk mengambil kerikil
        isStandingStill(c) {
            const spd = Math.abs(
                (typeof window.currentFoxSpeed === 'number') ? window.currentFoxSpeed
                : (typeof currentSpeed === 'number' ? currentSpeed : ((c && c.currentSpeed) || 0))
            );
            if (spd > 0.15) return false;
            if (typeof keys !== 'undefined' && (keys.w || keys.s || keys.a || keys.d)) return false;
            const jf = (typeof mobileJoystickForward === 'number') ? mobileJoystickForward : 0;
            const jt = (typeof mobileJoystickTurn === 'number') ? mobileJoystickTurn : 0;
            if (Math.hypot(jf, jt) > 0.12) return false;
            return true;
        },

        // Cek apakah kaki karakter benar-benar menapak langsung di atas kerikil 3D pada permukaan tanah kering
        checkNearPebble(c) {
            const TP = window.TerraPaint;
            if (!c || !c.root || !TP) return false;
            // Di dalam air (dangkal maupun dalam) tidak boleh mengambil batu / kerikil
            if (typeof foxInWaterState !== 'undefined' && foxInWaterState) return false;
            const p = c.root.position;
            if (this.isInWaterAt(p.x, p.z)) return false;
            // Jika berdiri di atas objek 3D (jembatan/batu besar/box), kaki tidak menapak kerikil tanah
            const terrainY = typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(p.x, p.z) : p.y;
            if (p.y > terrainY + 0.22) return false;

            const H = window.PandoraHitboxSystem;
            const lFoot = H && H.resolveBone ? H.resolveBone(c, 'LeftFoot') : null;
            const rFoot = H && H.resolveBone ? H.resolveBone(c, 'RightFoot') : null;
            const testPt = (fx, fy, fz) => {
                if (this.isInWaterAt(fx, fz)) return false;
                if (TP.hasPebbleAtFoot) return TP.hasPebbleAtFoot(fx, fy, fz, 0.34);
                return TP.pebbleWeightAt ? TP.pebbleWeightAt(fx, fz) >= 0.45 : false;
            };
            if (lFoot) {
                lFoot.getWorldPosition(this._v4);
                if (testPt(this._v4.x, terrainY, this._v4.z)) return true;
            }
            if (rFoot) {
                rFoot.getWorldPosition(this._v4);
                if (testPt(this._v4.x, terrainY, this._v4.z)) return true;
            }
            return testPt(p.x, terrainY, p.z);
        },

        ensureVisuals() {
            if (typeof THREE === 'undefined' || typeof scene === 'undefined') return;
            if (!this.heldMesh) {
                const geo = new THREE.IcosahedronGeometry(0.044, 1);
                geo.scale(1.15, 0.72, 0.92);
                const mat = new THREE.MeshLambertMaterial({ color: 0x867e72 });
                const m = new THREE.Mesh(geo, mat);
                m.name = 'HeldPebble';
                m.castShadow = true;
                m.visible = false;
                m.raycast = () => {};
                scene.add(m);
                this.heldMesh = m;
            }
            if (!this.crosshair) {
                const g = new THREE.Group();
                g.name = 'PebbleCrosshair';
                const col = 0xf2c652;
                const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false, depthTest: false });
                // Crosshair minimalis: 1 cincin tipis + 1 titik pusat (tanpa kerucut halo & garis berlebih)
                const ring = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.275, 36), mat);
                ring.rotation.x = -Math.PI / 2;
                const dot = new THREE.Mesh(new THREE.CircleGeometry(0.042, 20), mat);
                dot.rotation.x = -Math.PI / 2;
                g.add(ring, dot);
                // Aktifkan layer 1 + renderOrder > rvMesh (10) agar crosshair selalu tergambar DI ATAS permukaan air (tidak tenggelam)
                g.traverse((o) => { o.raycast = () => {}; o.renderOrder = 30; o.layers.enable(1); });
                g.visible = false;
                scene.add(g);
                this.crosshair = g;
                this.crossMat = mat;
                this.crossBeaconMat = null;
            }
            if (!this.arcDots) {
                const dg = new THREE.Group();
                dg.name = 'PebbleArcDots';
                // Titik lintasan kecil & rapi agar tidak menghalangi pandangan
                const dotGeo = new THREE.SphereGeometry(0.020, 10, 8);
                const dotMat = new THREE.MeshBasicMaterial({ color: 0xf2c652, transparent: true, opacity: 0.62, depthWrite: false, depthTest: false });
                const dots = [];
                for (let i = 0; i < ARC_DOTS; i++) {
                    const dm = new THREE.Mesh(dotGeo, dotMat);
                    dm.raycast = () => {};
                    dm.renderOrder = 29;
                    dm.layers.enable(1);
                    const u = i / Math.max(1, ARC_DOTS - 1);
                    const s = 0.7 + Math.sin(u * Math.PI) * 0.3;
                    dm.scale.setScalar(s);
                    dg.add(dm);
                    dots.push(dm);
                }
                dg.visible = false;
                scene.add(dg);
                this.arcDots = { group: dg, list: dots };
                this.arcDotMat = dotMat;
            }
        },

        surfaceAt(x, z, refY) {
            const F = window.PandoraFishing;
            const terrainY = F && F.groundAt ? F.groundAt(x, z) : (typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(x, z) : 0);
            const objY = (window.PandoraGLBCollision && PandoraGLBCollision.surfaceAt)
                ? PandoraGLBCollision.surfaceAt(x, z, refY + 2.5, terrainY - 0.25) : -999;
            const g = Math.max(terrainY, objY);
            const wi = F && F.waterInfo ? F.waterInfo(x, z) : { depth: 0, level: -999 };
            const inWater = wi && wi.depth > 0.05 && wi.level === wi.level && !(objY > wi.level - 0.02);
            return { y: inWater ? wi.level : g, groundY: g, isWater: !!inWater, waterY: wi ? wi.level : -999 };
        },

        // Hitung arah & lintasan parabola lemparan dari tangan kanan mengikuti hadap karakter (analog) + pitch kamera
        computeAim(c, showVisual = true) {
            if (!c || !c.root || typeof camera === 'undefined') { this.aimValid = false; return; }
            const yaw = c.root.rotation.y || 0;
            const horiz = this._v2.set(Math.sin(yaw), 0, Math.cos(yaw)).normalize();
            const rightX = -horiz.z, rightZ = horiz.x;
            const H = window.PandoraHitboxSystem;
            const rHand = H && H.resolveBone ? H.resolveBone(c, 'RightHand') : null;
            if (rHand) {
                rHand.getWorldPosition(this.aimStart);
            } else {
                this.aimStart.set(c.root.position.x + horiz.x * 0.35, c.root.position.y + 1.42, c.root.position.z + horiz.z * 0.35);
            }
            // Geser sedikit ke sisi kanan bahu agar lintasan & crosshair tidak tertutup badan pemain
            this.aimStart.x += rightX * 0.14;
            this.aimStart.z += rightZ * 0.14;
            // Arah horizontal mengikuti hadap player (analog kiri/kanan); jarak & elevasi mengikuti pitch kamera + analog atas/bawah
            const camDir = camera.getWorldDirection(this._v1);
            const camPitch = Math.asin(THREE.MathUtils.clamp(camDir.y, -0.75, 0.75));
            const pitchEff = THREE.MathUtils.clamp(camPitch + (this.aimRangeBias || 0) * 0.42, -0.55, 0.75);
            const launchPitch = THREE.MathUtils.clamp(pitchEff + 0.34, 0.08, 0.90);
            const speed = THREE.MathUtils.clamp(17.5 + pitchEff * 12.0, 9.5, 25.5);
            const vx = horiz.x * Math.cos(launchPitch) * speed;
            const vy = Math.sin(launchPitch) * speed;
            const vz = horiz.z * Math.cos(launchPitch) * speed;
            this.aimVel.set(vx, vy, vz);

            // Simulasikan lintasan untuk menemukan titik jatuh akurat (air / darat / objek 3D)
            const s = this.aimStart;
            let hitT = 2.6, hitX = s.x + vx * hitT, hitY = s.y, hitZ = s.z + vz * hitT, hitWater = false;
            const stepDt = 0.04;
            for (let t = stepDt; t <= 3.2; t += stepDt) {
                const px = s.x + vx * t;
                const py = s.y + vy * t + 0.5 * GRAVITY * t * t;
                const pz = s.z + vz * t;
                const surf = this.surfaceAt(px, pz, py);
                if (py <= surf.y + 0.02) {
                    hitT = t;
                    hitX = px;
                    hitY = surf.y;
                    hitZ = pz;
                    hitWater = surf.isWater;
                    break;
                }
            }
            this.aimPos.set(hitX, hitY, hitZ);
            this.aimIsWater = hitWater;
            this.aimValid = true;

            const col = hitWater ? 0x6ce5e8 : 0xf2c652;
            if (!showVisual) {
                if (this.arcDots) this.arcDots.group.visible = false;
                if (this.crosshair) this.crosshair.visible = false;
                return;
            }
            // Perbarui titik-titik lintasan parabola 3D (ringan & tidak menghalangi pandangan)
            if (this.arcDots) {
                if (this.arcDotMat) this.arcDotMat.color.setHex(col);
                const list = this.arcDots.list;
                const phase = (performance.now() * 0.0011) % 1;
                for (let i = 0; i < ARC_DOTS; i++) {
                    const f = 0.08 + ((i + phase) / ARC_DOTS) * 0.88;
                    const tt = Math.min(hitT, f * hitT);
                    list[i].position.set(s.x + vx * tt, s.y + vy * tt + 0.5 * GRAVITY * tt * tt, s.z + vz * tt);
                }
                this.arcDots.group.visible = true;
            }
            if (this.crosshair) {
                this.crossMat.color.setHex(col);
                this.crosshair.position.set(hitX, hitY + (hitWater ? 0.09 : 0.05), hitZ);
                const pulse = 1 + Math.sin(performance.now() * 0.005) * 0.05;
                this.crosshair.scale.setScalar(pulse);
                this.crosshair.visible = true;
            }
        },

        startAim(c) {
            if (this.state !== 'idle' || !this.hasPebble) return;
            const act = this.getAction(c);
            if (act) {
                if (window.PandoraPadMoves) PandoraPadMoves.stop(c, true);
                if (c.isPunching && c.cancelPunch) c.cancelPunch();
                if (c.isKicking && c.cancelKick) c.cancelKick();
                if (c.isBlocking && c.stopBlock) c.stopBlock();
                act.reset();
                if (act.stopFading) act.stopFading();
                act.setLoop(THREE.LoopOnce, 1);
                act.clampWhenFinished = true;
                act.paused = false;
                act.time = 0;
                act.timeScale = 1.65;
                act.enabled = true;
                act.play();
                c.castAction = act;
                c.castTarget = 1;
                c.castWeight = Math.max(c.castWeight || 0, 0.35);
                this.throwAct = act;
            }
            this.aimRangeBias = 0;
            this.aimReady = !act;
            this.state = 'aim';
            this.launched = false;
            if (this.crosshair) this.crosshair.visible = false;
            if (this.arcDots) this.arcDots.group.visible = false;
        },

        triggerThrow(c) {
            if (this.state !== 'aim') return false;
            if (!this.aimReady) this.computeAim(c, false);
            this.aimReady = false;
            this.holdingCircle = false;
            this.aimHoldT = 0;
            this.state = 'throw';
            this.launched = false;
            if (this.crosshair) this.crosshair.visible = false;
            if (this.arcDots) this.arcDots.group.visible = false;
            const act = this.throwAct || this.getAction(c);
            if (act) {
                const dur = (act.getClip && act.getClip()) ? act.getClip().duration : 2.0;
                const aimT = dur * AIM_RATIO;
                act.paused = false;
                if (act.time < aimT) act.time = aimT;
                act.timeScale = 1.5;
            } else {
                this.launchPebble(c);
                this.state = 'idle';
            }
            return true;
        },

        // Tombol O / Q ditekan: langsung ambil kerikil & masuk posisi tahan membidik (baik tap maupun hold)
        // Jika sudah dalam posisi membidik, tekan lagi akan langsung melempar
        onCircleDown() {
            const c = this.char();
            if (!this.canUse(c)) return false;
            this.ensureVisuals();

            if (this.state === 'aim') {
                return this.triggerThrow(c);
            }
            if (this.state !== 'idle') return true;

            if (!this.hasPebble) {
                if (!this.isStandingStill(c) || !this.checkNearPebble(c)) return false;
                this.hasPebble = true;
                if (window.PandoraFishing && PandoraFishing.sound) PandoraFishing.sound('tick', 0.8);
            }

            this.holdingCircle = true;
            this.aimHoldT = 0;
            this.startAim(c);
            return true;
        },

        // Tombol O / Q dilepas: jika sebelumnya ditahan saat membidik -> lempar; jika hanya tap -> tetap di posisi tahan membidik
        onCircleUp() {
            const wasHeldToAim = this.holdingCircle && this.aimReady && this.aimHoldT >= 0.22;
            this.holdingCircle = false;
            this.aimHoldT = 0;
            if (this.state === 'aim' && wasHeldToAim) {
                return this.triggerThrow(this.char());
            }
            return this.state === 'aim';
        },

        launchPebble(c) {
            if (this.launched) return;
            this.launched = true;
            this.hasPebble = false;
            const s = this.aimStart.clone();
            const v = this.aimVel.clone();
            if (v.lengthSq() < 1) {
                const yaw = (c && c.root ? c.root.rotation.y : 0);
                v.set(Math.sin(yaw) * 10, 4.5, Math.cos(yaw) * 10);
            }
            this.spawnFlying(s.x, s.y, s.z, v.x, v.y, v.z);
            if (window.PandoraFishing && PandoraFishing.sound) PandoraFishing.sound('whoosh', 0.6);
            if (window.PandoraNet && PandoraNet.inGame && PandoraNet.room && PandoraNet.sendEvent) {
                PandoraNet.sendEvent('pthrow', {
                    x: +s.x.toFixed(2), y: +s.y.toFixed(2), z: +s.z.toFixed(2),
                    vx: +v.x.toFixed(2), vy: +v.y.toFixed(2), vz: +v.z.toFixed(2),
                    st: window.currentStageId || null
                });
            }
        },

        spawnFlying(x, y, z, vx, vy, vz) {
            if (typeof THREE === 'undefined' || typeof scene === 'undefined') return;
            const geo = new THREE.IcosahedronGeometry(0.044, 1);
            geo.scale(1.15, 0.72, 0.92);
            const mat = new THREE.MeshLambertMaterial({ color: 0x867e72 });
            const mesh = new THREE.Mesh(geo, mat);
            mesh.position.set(x, y, z);
            mesh.castShadow = true;
            mesh.raycast = () => {};
            scene.add(mesh);
            this.flying.push({ mesh, x, y, z, vx, vy, vz, age: 0, bounced: false, restT: 0 });
        },

        onNetThrow(msg) {
            if (!msg || (msg.st || null) !== (window.currentStageId || null)) return;
            this.spawnFlying(+msg.x || 0, +msg.y || 1, +msg.z || 0, +msg.vx || 0, +msg.vy || 0, +msg.vz || 0);
        },

        cancel(c) {
            this.state = 'idle';
            this.aimReady = false;
            this.launched = false;
            this.holdingCircle = false;
            this.aimHoldT = 0;
            if (this.crosshair) this.crosshair.visible = false;
            if (this.arcDots) this.arcDots.group.visible = false;
            if (c && this.throwAct && c.castAction === this.throwAct) {
                this.throwAct.paused = false;
                c.castTarget = 0;
            }
            this.throwAct = null;
        },

        update(delta) {
            const dt = Math.min(Math.max(delta || 0.016, 1e-4), 0.05);
            const c = this.char();
            const play = typeof isPlayMode !== 'undefined' && isPlayMode;

            if (!play || !c || !c.root) {
                if (this.state !== 'idle') this.cancel(c);
                this.hasPebble = false;
                if (this.heldMesh) this.heldMesh.visible = false;
                this.updatePrompt(false);
                return;
            }
            if (!this.isEmptyHand() || c.isDead || (typeof isFoxSwimmingDeep !== 'undefined' && isFoxSwimmingDeep)) {
                if (this.state !== 'idle') this.cancel(c);
                if (!this.isEmptyHand()) this.hasPebble = false;
            }
            // Update pose membidik (tahan frame 65/146); kamera zoom & crosshair baru muncul setelah sampai posisi menahan
            if (this.state === 'aim') {
                if (this.aimReady && this.holdingCircle) this.aimHoldT += dt;
                const ai = window._pebbleAimInput;
                if (ai) {
                    if (Math.abs(ai.x) > 0.08) {
                        c.root.rotation.y -= ai.x * 2.1 * dt;
                    }
                    if (Math.abs(ai.y) > 0.08) {
                        this.aimRangeBias = THREE.MathUtils.clamp((this.aimRangeBias || 0) + ai.y * 1.15 * dt, -1.0, 1.0);
                    }
                }
                const act = this.throwAct;
                if (act && act.getClip) {
                    const aimT = act.getClip().duration * AIM_RATIO;
                    if (act.time >= aimT) {
                        act.time = aimT;
                        act.paused = true;
                        this.aimReady = true;
                    }
                } else {
                    this.aimReady = true;
                }
                if (this.aimReady) {
                    this.computeAim(c, true);
                } else {
                    if (this.crosshair) this.crosshair.visible = false;
                    if (this.arcDots) this.arcDots.group.visible = false;
                }
            } else if (this.state === 'throw') {
                const act = this.throwAct;
                if (act && act.getClip) {
                    const dur = act.getClip().duration;
                    if (!this.launched && act.time >= dur * RELEASE_RATIO) {
                        this.launchPebble(c);
                    }
                    if (act.time >= dur - 0.24) {
                        if (!this.launched) this.launchPebble(c);
                        c.castTarget = 0;
                        this.state = 'idle';
                        this.throwAct = null;
                    }
                } else {
                    if (!this.launched) this.launchPebble(c);
                    this.state = 'idle';
                    this.throwAct = null;
                }
            }

            // Posisi kerikil di tangan kanan saat dipegang
            if (this.heldMesh) {
                const showHeld = this.hasPebble && this.isEmptyHand() && c.root.visible;
                this.heldMesh.visible = showHeld;
                if (showHeld) {
                    const H = window.PandoraHitboxSystem;
                    const rHand = H && H.resolveBone ? H.resolveBone(c, 'RightHand') : null;
                    if (rHand) {
                        rHand.getWorldPosition(this._v3);
                        this.heldMesh.position.copy(this._v3);
                    }
                }
            }

            // Update kerikil yang sedang melayang di udara / memantul / menyentuh air
            for (let i = this.flying.length - 1; i >= 0; i--) {
                const p = this.flying[i];
                p.age += dt;
                if (p.age > 5.0 || p.restT > 2.2) {
                    scene.remove(p.mesh);
                    p.mesh.geometry.dispose();
                    p.mesh.material.dispose();
                    this.flying.splice(i, 1);
                    continue;
                }
                if (p.restT > 0) {
                    p.restT += dt;
                    continue;
                }
                p.vy += GRAVITY * dt;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.z += p.vz * dt;
                p.mesh.position.set(p.x, p.y, p.z);
                p.mesh.rotation.x += dt * 11;
                p.mesh.rotation.z += dt * 8;

                const surf = this.surfaceAt(p.x, p.z, p.y);
                if (surf.isWater && p.y <= surf.waterY + 0.02) {
                    // Jatuh ke air: pakai efek cipratan, busa, dan riak radial bawaan TerraPaint (sedikit dilebihkan agar jelas terlihat)
                    const TP = window.TerraPaint;
                    if (TP) {
                        if (TP.waterSplash) TP.waterSplash(p.x, surf.waterY, p.z, 0.72, 0.14);
                        if (TP.waterFoam) TP.waterFoam(p.x, p.z, 0.95);
                        if (TP.waterRing) {
                            TP.waterRing(p.x, p.z, 1.05);
                            TP.waterRing(p.x, p.z, 0.72, 0.22);
                            TP.waterRing(p.x, p.z, 0.45, 0.46);
                        }
                        if (TP.waterSpray) TP.waterSpray(p.x, surf.waterY, p.z, 12, 0.55, 0, 0);
                        if (TP.scareFishAt) TP.scareFishAt(p.x, p.z, PEBBLE_SCARE_R);
                    }
                    if (window.PandoraFishing) {
                        if (PandoraFishing.birdStartle) PandoraFishing.birdStartle(p.x, p.z, PEBBLE_SCARE_R);
                        if (PandoraFishing.sound) PandoraFishing.sound('plop', 0.9);
                    }
                    scene.remove(p.mesh);
                    p.mesh.geometry.dispose();
                    p.mesh.material.dispose();
                    this.flying.splice(i, 1);
                    continue;
                }
                if (p.y <= surf.groundY + 0.03) {
                    p.y = surf.groundY + 0.03;
                    p.mesh.position.y = p.y;
                    if (!p.bounced && Math.abs(p.vy) > 2.2) {
                        p.bounced = true;
                        p.vy = -p.vy * 0.30;
                        p.vx *= 0.48;
                        p.vz *= 0.48;
                        if (window.PandoraFishing && PandoraFishing.sound) PandoraFishing.sound('tick', 0.45);
                    } else {
                        p.vx = p.vy = p.vz = 0;
                        p.restT = 0.01;
                    }
                }
            }

            this.nearPebble = !this.hasPebble && this.canUse(c) && this.isStandingStill(c) && this.checkNearPebble(c);
            const showPrompt = this.state === 'aim' || this.hasPebble || this.nearPebble;
            this.updatePrompt(showPrompt);
        },

        updatePrompt(show) {
            const hideForFish = document.body.classList.contains('fish-pickup-ready') || document.body.classList.contains('fish-eat-ready');
            if (!show || hideForFish) {
                if (this.promptEl) this.promptEl.classList.remove('visible');
                return;
            }
            if (!this.promptEl) {
                const el = document.createElement('div');
                el.id = 'pebble-prompt';
                document.body.appendChild(el);
                this.promptEl = el;
            }
            const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
            const key = coarse ? '<span class="fh-key"><span class="fh-o"></span></span>' : '<span class="fh-key"><span class="fh-o"></span>Q</span>';
            let txt = 'Ambil kerikil';
            if (this.state === 'aim') txt = this.aimReady ? 'Lempar kerikil' : 'Mengambil kerikil…';
            else if (this.hasPebble) txt = 'Lempar kerikil';
            this.promptEl.innerHTML = `${key}<span>${txt}</span>`;
            this.promptEl.classList.add('visible');
        }
    };

    window.PandoraPebbleThrow = PandoraPebbleThrow;

    /* =========================================================
       JATUH & BANGUN SAAT MENABRAK OBJEK 3D KETIKA BERLARI (PandoraCrashFall)
       - Dipicu saat karakter berlari kencang lalu menabrak pohon, objek 3D GLB, atau batu besar.
       - Memutar fall.fbx -> jeda sejenak di tanah -> transisi mulus ke getting-up.fbx -> kembali ke idle.
       - Hips XZ dikunci in-place + orientasi spine getting-up diselaraskan persis dengan akhir fall.fbx
         sehingga transisi roll di tanah & bangun berdiri 100% mulus tanpa teleport, tanpa berputar aneh,
         dan tanpa menembus objek yang ditabrak.
       - Semua kontrol interaksi (analog, WASD, segitiga, kotak, bulat, silang, tas) dinonaktifkan sementara,
         HANYA perputaran kamera yang tetap bebas digerakkan pemain.
       ========================================================= */
    const FALL_SPEED = 1.18;
    const REST_DUR = 0.12;
    const BLEND_UP_DUR = 0.34;
    const GETUP_START_T = 0.85; // Lewati 0.85s awal berbaring diam agar langsung mulai mendorong tubuh bangun
    const GETUP_SPEED = 2.35;   // Bangun cepat & sigap (~2.1s) namun tetap mulus
    const GETUP_END_CAP = 5.85; // Di t=5.85s sudah tegak berdiri, langsung berbaur halus ke idle
    const RECOVER_DUR = 0.24;
    const CRASH_COOLDOWN = 1.3;

    function normAngle(a) {
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
    }

    function lockClipHipsXZ(clip, name) {
        const cloned = clip.clone();
        cloned.name = name;
        for (let i = 0; i < cloned.tracks.length; i++) {
            const t = cloned.tracks[i];
            if (/Hips\.position$/i.test(t.name)) {
                const v = t.values.slice();
                for (let k = 0; k < v.length; k += 3) {
                    v[k] = 0;
                    v[k + 2] = 0;
                }
                t.values = v;
                break;
            }
        }
        return cloned;
    }

    function sampleClipHipsQuat(clip, atEnd) {
        const q = new THREE.Quaternion();
        for (let i = 0; i < clip.tracks.length; i++) {
            const t = clip.tracks[i];
            if (/Hips\.quaternion$/i.test(t.name) && t.values && t.values.length >= 4) {
                const off = atEnd ? (t.values.length - 4) : 0;
                q.set(t.values[off], t.values[off + 1], t.values[off + 2], t.values[off + 3]).normalize();
                return q;
            }
        }
        return q;
    }

    function rotateClipHipsYaw(clip, yaw, name) {
        const cloned = clip.clone();
        cloned.name = name;
        const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
        const q = new THREE.Quaternion();
        const prev = new THREE.Quaternion();
        for (let i = 0; i < cloned.tracks.length; i++) {
            const t = cloned.tracks[i];
            if (/Hips\.quaternion$/i.test(t.name) && t.values && t.values.length >= 4) {
                const v = t.values.slice();
                for (let k = 0; k < v.length; k += 4) {
                    q.set(v[k], v[k + 1], v[k + 2], v[k + 3]).normalize();
                    q.premultiply(qYaw).normalize();
                    if (k > 0 && q.dot(prev) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
                    v[k] = q.x; v[k + 1] = q.y; v[k + 2] = q.z; v[k + 3] = q.w;
                    prev.copy(q);
                }
                t.values = v;
                break;
            }
        }
        return cloned;
    }

    const PandoraCrashFall = {
        active: false,
        phase: 'idle',        // 'idle' | 'fall' | 'rest' | 'blend_up' | 'getup' | 'recover'
        phaseT: 0,
        cooldown: 0,
        slideVx: 0,
        slideVz: 0,
        slideT: 0,
        spinYawVel: 0,
        fallMode: 'side',     // 'forward_over' | 'forward_side' | 'side'
        pendingVaultVy: 0,
        _char: null,
        _deltaYaw: 0,
        _getUpEndT: GETUP_END_CAP,

        // Siapkan & cache klip fall (in-place) + gettingUp (in-place & yaw-aligned) pada instance karakter
        ensureActions(c) {
            if (!c || !c.mixer || !c.actions) return null;
            if (c._crashRig && c._crashRig.mixer === c.mixer) return c._crashRig;
            const rawFallAct = c.actions.fall;
            const rawGetUpAct = c.actions.gettingUp || c.actions.getting_up;
            if (!rawFallAct || !rawGetUpAct || !rawFallAct.getClip || !rawGetUpAct.getClip) return null;

            const fallClip = lockClipHipsXZ(rawFallAct.getClip(), 'crashFall');
            const getUpClip = lockClipHipsXZ(rawGetUpAct.getClip(), 'crashGetUp');

            // Hitung sudut arah tulang punggung di akhir fall.fbx vs awal getting-up.fbx agar roll di tanah 100% searah
            const qFallEnd = sampleClipHipsQuat(fallClip, true);
            const fallUp = new THREE.Vector3(0, 1, 0).applyQuaternion(qFallEnd);
            const fallEndYaw = Math.atan2(fallUp.x, fallUp.z);

            const qGetStart = sampleClipHipsQuat(getUpClip, false);
            const getUp = new THREE.Vector3(0, 1, 0).applyQuaternion(qGetStart);
            const getStartYaw = Math.atan2(getUp.x, getUp.z);

            const deltaYaw = normAngle(fallEndYaw - getStartYaw);
            const getUpAlignedClip = rotateClipHipsYaw(getUpClip, deltaYaw, 'crashGetUpAligned');

            const makeAct = (clip) => {
                const a = c.mixer.clipAction(clip);
                a.setLoop(THREE.LoopOnce, 1);
                a.clampWhenFinished = true;
                a.setEffectiveWeight(0);
                if (c.isRemotePlayer) {
                    a.enabled = true;
                    a.play();
                }
                return a;
            };

            const actFall = makeAct(fallClip);
            const actGetUpAligned = makeAct(getUpAlignedClip);
            const actGetUp = makeAct(getUpClip);

            // Daftarkan ke c.actions agar remote-players.js otomatis menyinkronkan ke pemain online lain
            c.actions.crashFall = actFall;
            c.actions.crashGetUpAligned = actGetUpAligned;
            c.actions.crashGetUp = actGetUp;

            c._crashRig = {
                mixer: c.mixer,
                fallClip,
                getUpClip,
                getUpAlignedClip,
                actFall,
                actGetUpAligned,
                actGetUp,
                deltaYaw,
                fallDur: fallClip.duration || 1.6,
                getUpEndT: Math.min(Math.max(1.0, (getUpClip.duration || 7.5) - 0.18), GETUP_END_CAP)
            };
            return c._crashRig;
        },

        // Untuk remote-players.js: bangun klip yang identik pada pemain online lain
        getRemoteClip(key, remoteInstance) {
            if (key !== 'crashFall' && key !== 'crashGetUpAligned' && key !== 'crashGetUp') return null;
            const rig = this.ensureActions(remoteInstance);
            if (!rig) return null;
            if (key === 'crashFall') return rig.fallClip;
            if (key === 'crashGetUpAligned') return rig.getUpAlignedClip;
            if (key === 'crashGetUp') return rig.getUpClip;
            return null;
        },

        canTrigger(c) {
            if (this.active || this.cooldown > 0) return false;
            if (typeof isPlayMode === 'undefined' || !isPlayMode) return false;
            if (!c || !c.root || !c.mixer || !c.isLoaded || c.isDead || c.isTakingHit) return false;
            if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) return false;
            if (window.PandoraGamePaused || window.PandoraUltimateCasting) return false;
            if (typeof CinematicPlayer !== 'undefined' && CinematicPlayer.active) return false;
            if (window.PandoraRockSeat && PandoraRockSeat.active) return false;
            if (window.PandoraFishingBusy) return false;
            if (typeof isFoxSwimmingDeep !== 'undefined' && isFoxSwimmingDeep) return false;
            if (window.isFoxShoulderInWater) return false;
            return !!this.ensureActions(c);
        },

        // Cek apakah titik daratan (x, z) bebas dari pohon, tebing/batu tinggi, objek 3D tinggi, dan air dalam
        probeSpotClear(x, z, footY) {
            const mapHalf = (typeof groundSize !== 'undefined' ? groundSize : 80) / 2;
            if (Math.abs(x) >= mapHalf - 1.5 || Math.abs(z) >= mapHalf - 1.5) return false;
            const gy = (typeof getTerrainHeightFast === 'function') ? getTerrainHeightFast(x, z) : footY;
            if (Math.abs(gy - footY) > 1.35) return false;

            // Jangan jatuh tercebur ke air dalam
            const TP = window.TerraPaint;
            if (TP && TP.ready && TP.waterDepthAt && TP.waterDepthAt(x, z) > 0.45) return false;
            if (typeof isWaterAtWorld === 'function' && isWaterAtWorld(x, z)) {
                const wl = (typeof getWaterCurrentLevel === 'function') ? getWaterCurrentLevel() : 0;
                if (wl - gy > 0.45) return false;
            }

            // Cek batang pohon standar
            if (typeof treesList !== 'undefined' && Array.isArray(treesList)) {
                for (let i = 0; i < treesList.length; i++) {
                    const tr = treesList[i];
                    if (!tr || !tr.visible) continue;
                    const dx = x - tr.position.x, dz = z - tr.position.z;
                    if (dx * dx + dz * dz < 0.72 * 0.72) return false;
                }
            }

            // Cek pohon, tebing & garis collision TerraPaint
            if (TP && TP.collideCircle) {
                const tc = TP.collideCircle(x, z, gy, 0.36);
                if (tc && Math.hypot(tc.dx, tc.dz) > 0.02) return false;
            }

            // Cek batu besar
            if (typeof rocksList !== 'undefined' && Array.isArray(rocksList)) {
                for (let i = 0; i < rocksList.length; i++) {
                    const rk = rocksList[i];
                    if (!rk || !rk.visible) continue;
                    const rd = rk.userData || {};
                    const topY = (rd.topY !== undefined) ? rd.topY : (rk.position.y + rk.scale.y * 1.12);
                    if (topY - gy <= 0.7) continue;
                    const cx = rd.centerX !== undefined ? rd.centerX : rk.position.x;
                    const cz = rd.centerZ !== undefined ? rd.centerZ : rk.position.z;
                    const r = (rd.radiusMax || Math.max(rk.scale.x, rk.scale.z) * 1.0) + 0.32;
                    const dx = x - cx, dz = z - cz;
                    if (dx * dx + dz * dz < r * r) return false;
                }
            }

            // Cek objek 3D GLB impor yang tinggi (tembok / bangunan / benda padat di depan)
            if (window.PandoraGLBCollision && typeof PandoraGLBCollision.surfaceAt === 'function') {
                const surfY = PandoraGLBCollision.surfaceAt(x, z, gy + 2.3, gy + 0.45);
                if (surfY > gy + 0.45) return false;
            } else if (Array.isArray(window.importedObjectsList)) {
                for (let i = 0; i < window.importedObjectsList.length; i++) {
                    const it = window.importedObjectsList[i];
                    if (!it || it.hasCollision === false || !it.root || !it.root.visible) continue;
                    const box = it._box3;
                    if (!box || box.isEmpty() || box.max.y - gy <= 0.65) continue;
                    if (x >= box.min.x - 0.34 && x <= box.max.x + 0.34 && z >= box.min.z - 0.34 && z <= box.max.z + 0.34) return false;
                }
            }
            return true;
        },

        probeCorridorClear(px, pz, footY, dx, dz, dists) {
            for (let i = 0; i < dists.length; i++) {
                if (!this.probeSpotClear(px + dx * dists[i], pz + dz * dists[i], footY)) return false;
            }
            return true;
        },

        trigger(c, nx, nz, runSpd, mx, mz, obstTopY) {
            if (!this.canTrigger(c)) return false;
            const rig = this.ensureActions(c);
            if (!rig) return false;

            // Batalkan aksi lain yang mungkin sedang berjalan & simpan joran agar tidak menembus tanah
            if (window.PandoraPebbleThrow && PandoraPebbleThrow.state !== 'idle') PandoraPebbleThrow.cancel(c);
            if (window.PandoraPadMoves && PandoraPadMoves.active) PandoraPadMoves.stop(c, true);
            if (window.PandoraFishing && PandoraFishing.state && PandoraFishing.state !== 'none') PandoraFishing.unequip(true);
            if (c.isPunching && typeof c.cancelPunch === 'function') c.cancelPunch();
            if (c.isKicking && typeof c.cancelKick === 'function') c.cancelKick();
            if (c.isBlocking && typeof c.stopBlock === 'function') c.stopBlock();
            if (typeof window.resetMobileJoystick === 'function') window.resetMobileJoystick();

            // Pastikan aksi lain yang mungkin tersisa berhenti bersih
            rig.actGetUpAligned.stop();
            rig.actGetUp.stop();
            rig.actFall.reset();
            rig.actFall.setLoop(THREE.LoopOnce, 1);
            rig.actFall.clampWhenFinished = true;
            rig.actFall.timeScale = FALL_SPEED;
            rig.actFall.enabled = true;
            rig.actFall.play();

            c.castAction = rig.actFall;
            c.castActionB = null;
            c.castBlendB = 0;
            c.castLerpRate = 18.0;
            c.castTarget = 1;
            c.castWeight = Math.max(c.castWeight || 0, 0.25);

            // Arah jatuhan realistis 3-tingkat:
            // 1) Objek rendah (<= ~1.28 m di atas kaki) & ruang di depannya bebas -> tersandung & jatuh LURUS KE DEPAN melewati objek!
            // 2) Objek tinggi (pohon/sudut batu/objek 3D) namun koridor depan-samping di sisi tabrakan bebas -> jatuh KE DEPAN melewati sisi objek!
            // 3) Ruang depan tertutup (tembok/tebing lebar/rapat) -> terpelanting memantul ke kiri/kanan seperti sebelumnya.
            const pos = c.root.position;
            const yaw = c.root.rotation.y || 0;
            const nLen = Math.hypot(nx || 0, nz || 0);
            const unx = nLen > 1e-4 ? (nx / nLen) : -Math.sin(yaw);
            const unz = nLen > 1e-4 ? (nz / nLen) : -Math.cos(yaw);
            const mLen = Math.hypot(mx || 0, mz || 0);
            const umx = mLen > 1e-4 ? (mx / mLen) : Math.sin(yaw);
            const umz = mLen > 1e-4 ? (mz / mLen) : Math.cos(yaw);

            const dotMN = umx * unx + umz * unz;
            let tx = umx - dotMN * unx;
            let tz = umz - dotMN * unz;
            let tLen = Math.hypot(tx, tz);
            let sideSign = 1;
            if (tLen > 0.16) {
                tx /= tLen;
                tz /= tLen;
                sideSign = (umx * unz - umz * unx) >= 0 ? 1 : -1;
            } else {
                sideSign = Math.random() < 0.5 ? 1 : -1;
                tx = -unz * sideSign;
                tz = unx * sideSign;
                tLen = 0.65;
            }

            const randMul = 0.90 + Math.random() * 0.24;
            const spd = runSpd || 5.2;
            const obstH = (typeof obstTopY === 'number' && isFinite(obstTopY)) ? (obstTopY - pos.y) : 99;
            const isLowObst = obstH > 0.22 && obstH <= 1.28;

            // Cek kandidat koridor jatuh ke depan melewati sisi tabrakan
            let fsx = umx * 0.72 + tx * 0.68;
            let fsz = umz * 0.72 + tz * 0.68;
            const fsLen = Math.hypot(fsx, fsz) || 1;
            fsx /= fsLen; fsz /= fsLen;

            this.pendingVaultVy = 0;

            if (isLowObst && this.probeCorridorClear(pos.x, pos.z, pos.y, umx, umz, [1.25, 1.95])) {
                // Mode 1: Tersandung objek rendah -> jatuh terlempar ke depan melewatinya!
                this.fallMode = 'forward_over';
                const fwdSpd = Math.min(3.9, 2.0 + spd * 0.26) * randMul;
                const jitterA = (Math.random() - 0.5) * 0.20;
                const ca = Math.cos(jitterA), sa = Math.sin(jitterA);
                this.slideVx = (umx * ca - umz * sa) * fwdSpd;
                this.slideVz = (umx * sa + umz * ca) * fwdSpd;
                this.pendingVaultVy = THREE.MathUtils.clamp(2.4 + obstH * 1.4, 2.8, 4.1);
                this.spinYawVel = sideSign * (0.35 + Math.random() * 0.45);
            } else if (this.probeCorridorClear(pos.x, pos.z, pos.y, fsx, fsz, [0.80, 1.40, 2.00])) {
                // Mode 2: Ruang depan-samping di sisi objek bebas -> momentum membawa tubuh jatuh KE DEPAN melewati sisi objek!
                this.fallMode = 'forward_side';
                const fwdSideSpd = Math.min(3.7, 1.85 + spd * 0.24) * randMul;
                const jitterA = (Math.random() - 0.5) * 0.24;
                const ca = Math.cos(jitterA), sa = Math.sin(jitterA);
                this.slideVx = (fsx * ca - fsz * sa) * fwdSideSpd;
                this.slideVz = (fsx * sa + fsz * ca) * fwdSideSpd;
                this.spinYawVel = sideSign * (0.85 + Math.random() * 0.75);
            } else {
                // Mode 3: Depan tertutup (tembok/tebing/objek lebar) -> memantul terpelanting ke kiri/kanan menjauhi objek
                this.fallMode = 'side';
                const bounceSpd = Math.min(2.3, 1.05 + spd * 0.14) * randMul;
                const glanceK = THREE.MathUtils.clamp(0.55 + tLen * 0.65, 0.55, 1.15);
                const glanceSpd = Math.min(3.5, (1.45 + spd * 0.24) * glanceK) * randMul;
                const jitterA = (Math.random() - 0.5) * 0.34;
                const rawVx = unx * bounceSpd + tx * glanceSpd;
                const rawVz = unz * bounceSpd + tz * glanceSpd;
                const ca = Math.cos(jitterA), sa = Math.sin(jitterA);
                this.slideVx = rawVx * ca - rawVz * sa;
                this.slideVz = rawVx * sa + rawVz * ca;
                this.spinYawVel = sideSign * (1.8 + Math.random() * 1.4);
            }
            this.slideT = 0;

            this.active = true;
            this.phase = 'fall';
            this.phaseT = 0;
            this._char = c;
            this._deltaYaw = rig.deltaYaw;
            this._getUpEndT = rig.getUpEndT;
            document.body.classList.add('player-crash-fall');

            // Umpan balik benturan fisik (getar kamera singkat + suara benturan)
            if (window.PandoraHitFeedback && typeof PandoraHitFeedback.trigger === 'function') {
                PandoraHitFeedback.trigger(0.45);
            }
            if (window.PandoraFishing && typeof PandoraFishing.sound === 'function') {
                PandoraFishing.sound('thud', 0.95);
            }
            return true;
        },

        cancel(c) {
            const target = c || this._char || (typeof wolfCharacter !== 'undefined' ? wolfCharacter : window.wolfCharacter);
            if (target && target._crashRig) {
                const rig = target._crashRig;
                if (target.castAction === rig.actFall || target.castAction === rig.actGetUpAligned || target.castAction === rig.actGetUp) {
                    target.castTarget = 0;
                    target.castWeight = 0;
                    target.castAction = null;
                    target.castActionB = null;
                    target.castBlendB = 0;
                    target.castLerpRate = 0;
                }
                try { rig.actFall.stop(); rig.actGetUpAligned.stop(); rig.actGetUp.stop(); } catch (_) {}
            }
            this.active = false;
            this.phase = 'idle';
            this.phaseT = 0;
            this.slideVx = 0;
            this.slideVz = 0;
            this.slideT = 0;
            this.spinYawVel = 0;
            this.fallMode = 'side';
            this.pendingVaultVy = 0;
            this._char = null;
            document.body.classList.remove('player-crash-fall');
        },

        update(dt, c) {
            if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
            if (!this.active) return;

            const ch = c || this._char;
            if (!ch || !ch.root || ch.isDead || (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead)
                || (typeof isPlayMode !== 'undefined' && !isPlayMode)) {
                this.cancel(ch);
                return;
            }
            const rig = this.ensureActions(ch);
            if (!rig) { this.cancel(ch); return; }

            // Kunci analog sentuh agar tidak nyantol
            if (typeof window.resetMobileJoystick === 'function') window.resetMobileJoystick();

            this.phaseT += dt;

            if (this.phase === 'fall') {
                // Dorongan terpelanting dinamis (kiri/kanan objek) selama 0.92s dengan gesekan tanah halus
                if (this.slideT < 0.92) {
                    this.slideT += dt;
                    ch.root.position.x += this.slideVx * dt;
                    ch.root.position.z += this.slideVz * dt;
                    const decay = Math.exp(-3.4 * dt);
                    this.slideVx *= decay;
                    this.slideVz *= decay;
                    if (Math.abs(this.spinYawVel) > 0.01) {
                        ch.root.rotation.y = normAngle((ch.root.rotation.y || 0) + this.spinYawVel * dt);
                        this.spinYawVel *= Math.exp(-4.6 * dt);
                    }
                }
                if (rig.actFall.time >= rig.fallDur - 0.03 || this.phaseT >= rig.fallDur / FALL_SPEED + 0.08) {
                    this.phase = 'rest';
                    this.phaseT = 0;
                }
            } else if (this.phase === 'rest') {
                if (this.phaseT >= REST_DUR) {
                    // Mulai transisi roll mulus di tanah: fall (akhir) -> gettingUpAligned (langsung masuk fase bangun)
                    rig.actGetUpAligned.reset();
                    rig.actGetUpAligned.setLoop(THREE.LoopOnce, 1);
                    rig.actGetUpAligned.clampWhenFinished = true;
                    rig.actGetUpAligned.timeScale = GETUP_SPEED;
                    rig.actGetUpAligned.time = Math.min(GETUP_START_T, Math.max(0, rig.getUpEndT - 0.8));
                    rig.actGetUpAligned.enabled = true;
                    rig.actGetUpAligned.play();

                    ch.castAction = rig.actFall;
                    ch.castActionB = rig.actGetUpAligned;
                    ch.castBlendB = 0;
                    ch.castTarget = 1;
                    ch.castWeight = 1;
                    this.phase = 'blend_up';
                    this.phaseT = 0;
                }
            } else if (this.phase === 'blend_up') {
                const u = THREE.MathUtils.clamp(this.phaseT / BLEND_UP_DUR, 0, 1);
                ch.castBlendB = u * u * (3 - 2 * u); // smoothstep
                if (u >= 1) {
                    // Serah terima tak terlihat: pindahkan deltaYaw ke root.rotation.y & tukar ke klip gettingUp asli di waktu yang sama persis!
                    const curT = rig.actGetUpAligned.time;
                    ch.root.rotation.y = normAngle((ch.root.rotation.y || 0) + rig.deltaYaw);
                    rig.actFall.stop();
                    rig.actGetUpAligned.stop();

                    rig.actGetUp.reset();
                    rig.actGetUp.setLoop(THREE.LoopOnce, 1);
                    rig.actGetUp.clampWhenFinished = true;
                    rig.actGetUp.timeScale = GETUP_SPEED;
                    rig.actGetUp.time = curT;
                    rig.actGetUp.enabled = true;
                    rig.actGetUp.play();
                    rig.actGetUp.setEffectiveWeight(1);

                    ch.castAction = rig.actGetUp;
                    ch.castActionB = null;
                    ch.castBlendB = 0;
                    ch.castWeight = 1;
                    ch.castTarget = 1;
                    this.phase = 'getup';
                    this.phaseT = 0;
                }
            } else if (this.phase === 'getup') {
                if (rig.actGetUp.time >= this._getUpEndT) {
                    // Mulai fade halus dari berdiri tegak getting-up -> idle
                    ch.castTarget = 0;
                    ch.castLerpRate = 7.5;
                    this.phase = 'recover';
                    this.phaseT = 0;
                }
            } else if (this.phase === 'recover') {
                if (this.phaseT >= RECOVER_DUR || !ch.castAction || ch.castWeight < 0.03) {
                    if (ch.castAction === rig.actGetUp) {
                        rig.actGetUp.stop();
                        ch.castAction = null;
                        ch.castWeight = 0;
                        ch.castTarget = 0;
                        ch.castLerpRate = 0;
                    }
                    this.active = false;
                    this.phase = 'idle';
                    this.phaseT = 0;
                    this.cooldown = CRASH_COOLDOWN;
                    this._char = null;
                    document.body.classList.remove('player-crash-fall');
                }
            }
        }
    };

    window.PandoraCrashFall = PandoraCrashFall;
})();
