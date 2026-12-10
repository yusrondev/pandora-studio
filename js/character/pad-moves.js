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
})();
