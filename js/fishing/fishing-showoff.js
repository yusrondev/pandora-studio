/* =========================================================
   PAMER IKAN: satu ikan dari tas digantung di pinggang kanan pemain
   - Diikat tali pendek di sabuk sisi kanan (sedikit di atas sendi paha), kepala ke atas.
   - Berayun seperti bandul (verlet) mengikuti langkah, lari, dan putaran badan; tidak menembus paha.
   - Sesekali ikan menggelepar kecil.
   - Pemain lain melihatnya juga: jenis & panjang ikan dikirim di paket state ('sf': [jenis, cm]).
   Pilih ikan di tas (tombol P / "Pamerkan"); hanya satu ikan yang bisa dipamerkan.
   ========================================================= */
(function () {
    const G = -9.8;
    const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
    const _r = new THREE.Vector3(), _up = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3();
    const _m = new THREE.Matrix4();
    const _upAxis = new THREE.Vector3(0, 1, 0);
    const cordGeo = new THREE.CylinderGeometry(0.0042, 0.0042, 1, 6);
    const cordMat = new THREE.MeshLambertMaterial({ color: 0xdfd3ba, emissive: 0x262016 });

    function bone(inst, name) {
        const H = window.PandoraHitboxSystem;
        return H && H.resolveBone ? H.resolveBone(inst, name) : null;
    }

    function speciesIndex(sp) {
        const TP = window.TerraPaint;
        if (!TP || !TP.fishSpecies) return -1;
        return TP.fishSpecies.findIndex(p => p.n === sp);
    }

    const PandoraFishShow = {
        holders: new Map(),   // instance karakter -> ikan yang digantung

        // spec: [jenis, panjang cm] atau null untuk melepas
        sync(inst, spec) {
            let h = this.holders.get(inst);
            const valid = inst && inst.root && Array.isArray(spec) && typeof spec[0] === 'string' && typeof FISH_SPECIES_INFO !== 'undefined' && FISH_SPECIES_INFO[spec[0]];
            if (!valid) { if (h) this.drop(inst); return; }
            const cm = Math.max(5, Math.min(200, +spec[1] || 30));
            if (h && h.sp === spec[0] && h.cm === cm) return;
            if (h) this.drop(inst);
            h = this.make(inst, spec[0], cm);
            if (h) this.holders.set(inst, h);
        },

        make(inst, sp, cm) {
            const F = window.PandoraFishing;
            if (!F || !F.buildCatchMesh || typeof scene === 'undefined') return null;
            const k = speciesIndex(sp);
            const mesh = F.buildCatchMesh(k >= 0 ? k : null, sp);
            mesh.name = 'ShowFish';
            mesh.visible = false;
            scene.add(mesh);
            const line = new THREE.Mesh(cordGeo, cordMat);
            line.name = 'ShowFishCord';
            line.frustumCulled = false;
            line.visible = false;
            line.castShadow = false;
            line.raycast = () => {};
            scene.add(line);
            return {
                inst, sp, cm, mesh, line,
                L: THREE.MathUtils.clamp(cm / 100, 0.12, 0.85),
                C: new THREE.Vector3(), P: new THREE.Vector3(), init: false,
                ph: Math.random() * 6, twitch: 0, nextTwitch: 4 + Math.random() * 8, bend: 0
            };
        },

        drop(inst) {
            const h = this.holders.get(inst);
            if (!h) return;
            scene.remove(h.mesh);
            if (h.mesh.geometry) h.mesh.geometry.dispose();
            scene.remove(h.line);
            this.holders.delete(inst);
        },

        // ikan pemain sendiri: dari tas, hanya di Play Mode
        syncLocal() {
            const w = window.wolfCharacter;
            const play = typeof isPlayMode !== 'undefined' && isPlayMode;
            const F = window.PandoraFishing;
            const spec = play && w && w.root && !w.isDead && F && F.showSnapshot ? F.showSnapshot() : null;
            if (w) this.sync(w, spec || null);
            // karakter lokal diganti: ikan di model lama dilepas
            for (const inst of this.holders.keys()) if (!inst.isRemotePlayer && inst !== w) this.drop(inst);
        },

        update(delta) {
            this.syncLocal();
            if (!this.holders.size) return;
            const dt = Math.min(Math.max(delta || 0.016, 1e-4), 0.05);
            for (const [inst, h] of this.holders) {
                const root = inst.root;
                if (!root || !root.parent) { this.drop(inst); continue; }
                this.step(h, dt);
            }
        },

        step(h, dt) {
            const inst = h.inst, root = inst.root;
            const hips = bone(inst, 'Hips'), thigh = bone(inst, 'RightUpLeg'), knee = bone(inst, 'RightLeg');
            const show = root.visible && !!thigh;
            h.mesh.visible = show;
            h.line.visible = show;
            if (!show) { h.init = false; return; }
            root.updateMatrixWorld(true);
            const T = thigh.getWorldPosition(_a);
            const K = knee ? knee.getWorldPosition(_b) : _b.copy(T).add(_c.set(0, -0.42, 0));
            const legLen = Math.max(0.1, T.distanceTo(K));
            const s = legLen / 0.42; // ukuran badan relatif manusia 1.8 m
            // arah kanan badan: dari pinggul ke sendi paha kanan (mendatar)
            if (hips) { hips.getWorldPosition(_c); _r.subVectors(T, _c); } else _r.set(1, 0, 0).applyQuaternion(root.quaternion).negate();
            _r.y = 0;
            if (_r.lengthSq() < 1e-6) _r.set(1, 0, 0);
            _r.normalize();
            // titik ikat di sabuk: samakan persis dengan Gear Preview agar bebas tembus paha/rompi
            const A = _d.copy(T).addScaledVector(_r, 0.115 * s);
            A.y += 0.055 * s;
            const L = h.L;
            const R = 0.068 * s + L * 0.48; // tali terlihat jelas (~7cm) + setengah badan ikan
            if (!h.init || h.C.distanceTo(A) > R * 4) {
                h.C.set(A.x, A.y - R, A.z).addScaledVector(_r, (0.045 + L * 0.07) * s);
                h.P.copy(h.C);
                h.init = true;
            }
            // bandul verlet: inersia + gravitasi + redaman
            const damp = Math.exp(-dt * 2.4);
            const vx = (h.C.x - h.P.x) * damp, vy = (h.C.y - h.P.y) * damp, vz = (h.C.z - h.P.z) * damp;
            h.P.copy(h.C);
            h.C.x += vx; h.C.y += vy + G * dt * dt; h.C.z += vz;
            const legR = 0.105 * s, thick = 0.035 + L * 0.09;
            const minSide = (0.025 + L * 0.05) * s;
            for (let it = 0; it < 3; it++) {
                // panjang tali tetap
                _up.subVectors(h.C, A);
                const d = _up.length() || 1e-4;
                h.C.copy(A).addScaledVector(_up, R / d);
                // tidak menembus paha (kapsul sendi paha -> lutut)
                _x.subVectors(K, T);
                const tt = THREE.MathUtils.clamp(_y.subVectors(h.C, T).dot(_x) / Math.max(1e-6, _x.lengthSq()), 0, 1);
                const Q = _y.copy(T).addScaledVector(_x, tt);
                _up.subVectors(h.C, Q);
                const dq = _up.length();
                const minD = legR + thick;
                if (dq < minD) {
                    if (dq < 1e-4) _up.copy(_r); else _up.divideScalar(dq);
                    h.C.copy(Q).addScaledVector(_up, minD);
                }
                // tetap di sisi luar pinggul/paha
                const side = _up.subVectors(h.C, A).dot(_r);
                if (side < minSide) h.C.addScaledVector(_r, minSide - side);
            }
            // orientasi: kepala (+z) ke titik ikat, sisi badan menempel ke paha
            _up.subVectors(A, h.C).normalize();
            _x.copy(_r).addScaledVector(_up, -_r.dot(_up));
            if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0);
            _x.normalize();
            // sumbu x mesh = sisi badan ikan: diarahkan ke luar paha, punggung (+y) ke depan / belakang
            _y.crossVectors(_up, _x);
            _m.makeBasis(_x, _y, _up);
            h.mesh.quaternion.setFromRotationMatrix(_m);
            h.mesh.position.copy(h.C);
            h.mesh.scale.setScalar(L);
            // menggelepar sesekali + lengkung badan dari ayunan
            h.nextTwitch -= dt;
            if (h.nextTwitch < 0) { h.twitch = 0.7; h.nextTwitch = 6 + Math.random() * 10; }
            h.twitch = Math.max(0, h.twitch - dt);
            const swing = Math.hypot(vx, vz) / dt;
            h.ph += dt * (h.twitch > 0 ? 16 : 3);
            const ph = h.mesh.userData.ph;
            if (ph) {
                ph.array[0] = h.ph;
                ph.array[1] = h.twitch > 0 ? 0.55 * (h.twitch / 0.7) : Math.min(0.15, swing * 0.06);
                ph.array[2] = 0;
                h.bend += ((h.twitch > 0 ? Math.sin(h.ph * 0.5) * 0.25 : 0) - h.bend) * Math.min(1, dt * 8);
                ph.array[3] = h.bend;
                ph.needsUpdate = true;
            }
            // tali 3D dari sabuk ke mulut ikan (terlihat jelas di in-game)
            const M = _c.copy(h.C).addScaledVector(_up, L * 0.48);
            const cordDir = _x.subVectors(M, A);
            const cordLen = cordDir.length();
            if (cordLen > 0.005) {
                h.line.visible = true;
                h.line.position.copy(A).addScaledVector(cordDir, 0.5);
                h.line.quaternion.setFromUnitVectors(_upAxis, cordDir.divideScalar(cordLen));
                h.line.scale.set(1, cordLen, 1);
            } else {
                h.line.visible = false;
            }
        }
    };

    window.PandoraFishShow = PandoraFishShow;

    /* =========================================================
       BUANG & BAGIKAN IKAN (PandoraFishDrop)
       - Buang dari tas (tombol Lepas / X): ikan dilempar ke depan posisi pemain.
       - Jatuh di air (depth > 0.08): cipratan air, ikan hidup & berenang menjauh
         (masuk kawanan TerraPaint.fish dan tersinkron ke semua pemain online).
       - Jatuh di darat: ikan berbaring menyamping & melompat-lompat pelan seperti ikan asli,
         bisa diambil lagi oleh pemain mana pun (termasuk pembuang) dengan tombol O / Q.
       - Online: sinkron penuh lewat event 'fdrop', 'fpick', 'fpickok', 'fdreq', 'fdrops'
         dengan otoritas host agar tidak pernah terjadi duplikasi ikan.
       ========================================================= */
    const DROP_PICKUP_DIST = 2.35;
    const DROP_MAX_AGE = 300; // detik di darat sebelum hilang otomatis
    const DROP_TAG_DIST = 22;
    const DROP_RARITY_HEX = {
        Umum: 0x8ad8d4,
        Sedang: 0x7fd46a,
        Jarang: 0x5ea8ff,
        Langka: 0xc285ff,
        Epik: 0xff8e3c,
        Legendaris: 0xffd24a
    };
    let _dropGlowTex = null;
    function getDropGlowTex() {
        if (_dropGlowTex) return _dropGlowTex;
        const cv = document.createElement('canvas');
        cv.width = 128; cv.height = 128;
        const g = cv.getContext('2d');
        const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
        grd.addColorStop(0, 'rgba(255,255,255,0.48)');
        grd.addColorStop(0.42, 'rgba(255,255,255,0.22)');
        grd.addColorStop(0.72, 'rgba(255,255,255,0.68)');
        grd.addColorStop(0.84, 'rgba(255,255,255,0.16)');
        grd.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grd;
        g.fillRect(0, 0, 128, 128);
        _dropGlowTex = new THREE.CanvasTexture(cv);
        return _dropGlowTex;
    }

    function nextRand(d) {
        d.rng = (Math.imul(d.rng, 1664525) + 1013904223) >>> 0;
        return d.rng / 4294967296;
    }

    function isOnline() {
        return !!(window.PandoraNet && PandoraNet.inGame && PandoraNet.room && window.PandoraRemotePlayers && PandoraRemotePlayers.active);
    }
    function isHost() {
        return !isOnline() || PandoraNet.room.hostId === PandoraNet.myId;
    }

    const PandoraFishDrop = {
        items: new Map(),   // dropId -> state object
        promptEl: null,
        tagLayer: null,
        nearId: null,
        syncedRoom: null,
        _proj: new THREE.Vector3(),
        _qRoll: new THREE.Quaternion(),
        _qYaw: new THREE.Quaternion(),
        _qPitch: new THREE.Quaternion(),
        _axisX: new THREE.Vector3(1, 0, 0),
        _axisY: new THREE.Vector3(0, 1, 0),
        _axisZ: new THREE.Vector3(0, 0, 1),

        // ---------- Buang ikan dari tas pemain lokal ----------
        dropLocal(item) {
            const w = window.wolfCharacter;
            if (!item || !item.sp || !FISH_SPECIES_INFO[item.sp] || !w || !w.root) return false;
            const root = w.root.position;
            const yaw = w.root.rotation.y || 0;
            const fx = Math.sin(yaw), fz = Math.cos(yaw);
            const myId = (window.PandoraNet && PandoraNet.myId) || 'loc';
            const data = {
                did: 'fd_' + myId + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
                sp: item.sp,
                cm: Math.round(item.cm || 30),
                kg: +(Number(item.kg) || 0.3).toFixed(3),
                x: +(root.x + fx * 0.42).toFixed(3),
                y: +(root.y + 1.05).toFixed(3),
                z: +(root.z + fz * 0.42).toFixed(3),
                vx: +(fx * 2.15).toFixed(3),
                vy: 2.05,
                vz: +(fz * 2.15).toFixed(3),
                yaw: +yaw.toFixed(3),
                seed: Math.floor(Math.random() * 99999) + 1,
                st: window.currentStageId || null,
                mode: 'air'
            };
            this.spawn(data);
            if (isOnline()) PandoraNet.sendEvent('fdrop', data);
            if (window.PandoraFishing) PandoraFishing.sound('whoosh', 0.45);
            return true;
        },

        spawn(data) {
            if (!data || !data.did || this.items.has(data.did)) return;
            if (!FISH_SPECIES_INFO[data.sp] || typeof scene === 'undefined') return;
            const F = window.PandoraFishing;
            if (!F || !F.buildCatchMesh) return;
            const k = speciesIndex(data.sp);
            const mesh = F.buildCatchMesh(k >= 0 ? k : null, data.sp);
            mesh.name = 'DroppedFish_' + data.did;
            mesh.frustumCulled = false;
            const cm = Math.max(5, Math.min(200, +data.cm || 30));
            const L = THREE.MathUtils.clamp(cm / 100, 0.14, 0.85);
            mesh.scale.setScalar(L);
            scene.add(mesh);

            // Highlight menyala di area tanah sekitar ikan darat
            const info = FISH_SPECIES_INFO[data.sp] || { name: data.sp, rarity: 'Umum' };
            const rKey = info.rarity || 'Umum';
            const auraR = 0.44 + L * 0.42;
            const auraGeo = new THREE.CircleGeometry(auraR, 32);
            auraGeo.rotateX(-Math.PI / 2);
            const auraMat = new THREE.MeshBasicMaterial({
                map: getDropGlowTex(),
                color: DROP_RARITY_HEX[rKey] || 0x8ad8d4,
                transparent: true,
                opacity: 0.82,
                blending: THREE.AdditiveBlending,
                depthWrite: false
            });
            const aura = new THREE.Mesh(auraGeo, auraMat);
            aura.visible = false;
            aura.renderOrder = 12;
            aura.raycast = () => {};
            scene.add(aura);

            // Label mengambang nama + berat ikan (terlihat oleh semua pemain)
            const kg = Math.max(0.01, +data.kg || 0.2);
            const tag = this.makeTag(info, kg);

            const d = {
                id: data.did,
                sp: data.sp,
                k,
                cm,
                kg,
                L,
                thick: 0.024 + L * 0.055,
                x: +data.x || 0,
                y: +data.y || 1,
                z: +data.z || 0,
                vx: +data.vx || 0,
                vy: +data.vy || 0,
                vz: +data.vz || 0,
                yaw: +data.yaw || 0,
                side: ((data.seed || 1) & 1) ? 1 : -1,
                rng: ((+data.seed || 12345) >>> 0) || 12345,
                st: data.st || null,
                mode: data.mode || 'air', // 'air' | 'land' | 'swim'
                age: 0,
                flopIn: 0.55,
                hopT: 0,
                ph: 0,
                bend: 0,
                swimT: 0,
                pickingUntil: 0,
                gY: +data.y || 0,
                mesh,
                aura,
                tag
            };
            this.items.set(d.id, d);
            this.applyTransform(d, 0);
        },

        makeTag(info, kg) {
            if (!this.tagLayer) {
                const layer = document.createElement('div');
                layer.id = 'fish-drop-tags';
                document.body.appendChild(layer);
                this.tagLayer = layer;
            }
            const el = document.createElement('div');
            el.className = 'fd-tag r-' + String(info.rarity || 'umum').toLowerCase();
            const kgTxt = typeof fishBagKg === 'function' ? fishBagKg(kg) : (kg.toFixed(2) + ' kg');
            el.innerHTML = `<i class="fd-dot"></i><b>${info.name}</b><span>${kgTxt}</span>`;
            this.tagLayer.appendChild(el);
            return el;
        },

        remove(id) {
            const d = this.items.get(id);
            if (!d) return;
            if (d.mesh) {
                scene.remove(d.mesh);
                if (d.mesh.geometry) d.mesh.geometry.dispose();
            }
            if (d.aura) {
                scene.remove(d.aura);
                if (d.aura.geometry) d.aura.geometry.dispose();
                if (d.aura.material) d.aura.material.dispose();
            }
            if (d.tag && d.tag.parentNode) d.tag.parentNode.removeChild(d.tag);
            this.items.delete(id);
            if (this.nearId === id) this.nearId = null;
        },

        clear() {
            for (const id of Array.from(this.items.keys())) this.remove(id);
            this.nearId = null;
            this.syncedRoom = null;
            this.updatePrompt(null);
        },

        // ---------- Masuk air -> hidup & berenang lagi ----------
        enterWater(d, wLevel, gY) {
            const TP = window.TerraPaint;
            const F = window.PandoraFishing;
            if (TP && TP.waterRing) TP.waterRing(d.x, d.z, 0.48);
            const me = window.wolfCharacter && wolfCharacter.root ? wolfCharacter.root.position : null;
            if (F && (!me || Math.hypot(me.x - d.x, me.z - d.z) < 18)) F.sound('plop', 0.8);

            const heading = Math.hypot(d.vx, d.vz) > 0.1 ? Math.atan2(d.vz, d.vx) : d.yaw;
            const swimY = Math.max(gY + 0.14, wLevel - 0.18);

            // Offline atau Host: hidupkan ikan ke kawanan TerraPaint (otomatis disiarkan PandoraFishNet ke semua klien)
            if (isHost() && TP && Array.isArray(TP.fish) && d.k >= 0 && TP.fishSpecies && TP.fishSpecies[d.k]) {
                const P = TP.fishSpecies[d.k];
                const newId = TP.fishNewId ? TP.fishNewId() : undefined;
                TP.fish.push({
                    id: newId, k: d.k,
                    x: d.x, z: d.z, y: swimY, vy: 0,
                    h: heading, sp: P.spd[1] * 1.15, tsp: P.spd[1], turn: 0,
                    ph: d.ph || 0, s: d.L, dz: Math.random(), t: 2.5,
                    st: 'flee', wan: Math.random() * 6.28, pitch: 0,
                    scare: 2.6, fx: d.x - Math.cos(heading) * 2, fz: d.z - Math.sin(heading) * 2, alert: 2
                });
                this.remove(d.id);
                return;
            }
            // Klien online: host yang menghidupkan ikan di TP.fish lalu menyiarkannya, jadi hapus mesh lempar
            if (isOnline() && TP && Array.isArray(TP.fish) && d.k >= 0 && TP.fishSpecies && TP.fishSpecies[d.k]) {
                this.remove(d.id);
                return;
            }
            // Cadangan bila map tidak punya kawanan TerraPaint: berenang menjauh lalu menghilang
            d.mode = 'swim';
            d.y = swimY;
            d.yaw = Math.atan2(d.vx, d.vz);
            d.vx = Math.sin(d.yaw) * 1.65;
            d.vz = Math.cos(d.yaw) * 1.65;
            d.vy = 0;
            d.swimT = 5.5;
        },

        // ---------- Update tiap frame ----------
        update(delta) {
            const play = typeof isPlayMode !== 'undefined' && isPlayMode;
            if (!play) {
                if (this.items.size) this.clear();
                return;
            }
            // Klien baru masuk room: minta daftar ikan di darat yang sudah ada dari host
            if (isOnline() && !isHost()) {
                const key = (PandoraNet.room.code || '') + ':' + (window.currentStageId || '');
                if (this.syncedRoom !== key) {
                    this.syncedRoom = key;
                    PandoraNet.sendEvent('fdreq', { st: window.currentStageId || null }, PandoraNet.room.hostId);
                }
            }
            const dt = Math.min(Math.max(delta || 0.016, 1e-4), 0.05);
            const F = window.PandoraFishing;
            const myStage = window.currentStageId || null;

            for (const d of Array.from(this.items.values())) {
                d.age += dt;
                const sameStage = (d.st || null) === myStage;
                d.mesh.visible = sameStage;
                if (d.age > DROP_MAX_AGE) { this.remove(d.id); continue; }
                if (!sameStage) continue;

                const terrainY = F && F.groundAt ? F.groundAt(d.x, d.z) : 0;
                const objY = (window.PandoraGLBCollision && PandoraGLBCollision.surfaceAt)
                    ? PandoraGLBCollision.surfaceAt(d.x, d.z, d.y + 0.35, terrainY - 0.1) : -999;
                const g = Math.max(terrainY, objY);
                d.gY = g;
                const wi = F && F.waterInfo ? F.waterInfo(d.x, d.z) : { depth: 0, level: -999 };
                const inWater = wi.depth > 0.08 && !(objY > wi.level - 0.02);

                if (d.mode === 'air') {
                    d.vy += G * dt;
                    d.x += d.vx * dt;
                    d.y += d.vy * dt;
                    d.z += d.vz * dt;
                    d.ph += dt * 16;
                    if (inWater && d.y <= wi.level + 0.02) {
                        this.enterWater(d, wi.level, g);
                        continue;
                    }
                    if (d.y <= g + d.thick) {
                        d.y = g + d.thick;
                        d.vx = 0; d.vy = 0; d.vz = 0;
                        d.mode = 'land';
                        d.flopIn = 0.45 + nextRand(d) * 0.9;
                    }
                } else if (d.mode === 'land') {
                    if (d.hopT > 0 || d.y > g + d.thick + 0.002) {
                        // sedang melompat pelan di daratan
                        d.vy += G * dt;
                        d.x += d.vx * dt;
                        d.y += d.vy * dt;
                        d.z += d.vz * dt;
                        d.vx *= Math.exp(-dt * 2.2);
                        d.vz *= Math.exp(-dt * 2.2);
                        d.hopT = Math.max(0, d.hopT - dt);
                        d.ph += dt * 20;
                        if (inWater && d.y <= wi.level + 0.04) {
                            this.enterWater(d, wi.level, g);
                            continue;
                        }
                        if (d.y <= g + d.thick) {
                            d.y = g + d.thick;
                            d.vy = 0; d.vx = 0; d.vz = 0;
                        }
                    } else {
                        d.y = g + d.thick;
                        d.ph += dt * 2.5;
                        d.flopIn -= dt;
                        if (d.flopIn <= 0) {
                            // lompat pelan seperti ikan segar di daratan
                            d.flopIn = 1.15 + nextRand(d) * 1.45;
                            d.vy = 0.9 + nextRand(d) * 0.55;
                            const ang = d.yaw + (nextRand(d) - 0.5) * 1.6;
                            const spd = 0.16 + nextRand(d) * 0.24;
                            d.vx = Math.sin(ang) * spd;
                            d.vz = Math.cos(ang) * spd;
                            d.yaw += (nextRand(d) - 0.5) * 0.7;
                            d.hopT = 0.36;
                            const me = window.wolfCharacter && wolfCharacter.root ? wolfCharacter.root.position : null;
                            if (F && me && Math.hypot(me.x - d.x, me.z - d.z) < 7) F.sound('plop', 0.22);
                        }
                    }
                } else if (d.mode === 'swim') {
                    d.x += d.vx * dt;
                    d.z += d.vz * dt;
                    d.y = inWater ? Math.max(g + 0.12, wi.level - 0.18) : d.y;
                    d.ph += dt * 14;
                    d.swimT -= dt;
                    if (d.swimT <= 0) { this.remove(d.id); continue; }
                }

                this.applyTransform(d, dt);
            }

            // Cek ikan darat terdekat untuk prompt tombol O
            const near = this.nearestLandFish();
            this.nearId = near ? near.id : null;
            this.updatePrompt(near);
        },

        applyTransform(d, dt) {
            const m = d.mesh;
            m.position.set(d.x, d.y, d.z);
            if (d.aura) {
                const showAura = d.mode === 'land' && m.visible;
                d.aura.visible = showAura;
                if (showAura) {
                    d.aura.position.set(d.x, d.gY + 0.032, d.z);
                    const pulse = 0.5 + 0.5 * Math.sin(d.age * 3.8);
                    const sc = 0.92 + pulse * 0.14;
                    d.aura.scale.set(sc, 1, sc);
                    d.aura.material.opacity = 0.58 + pulse * 0.34;
                }
            }
            this._qYaw.setFromAxisAngle(this._axisY, d.yaw);
            if (d.mode === 'land') {
                // berbaring menyamping di tanah, sedikit miring & melengkung saat melompat
                const tilt = d.hopT > 0 ? Math.sin(d.ph * 0.6) * 0.35 : 0;
                this._qRoll.setFromAxisAngle(this._axisZ, d.side * (Math.PI * 0.5) + tilt);
                this._qPitch.setFromAxisAngle(this._axisX, d.hopT > 0 ? -0.22 : 0);
                m.quaternion.copy(this._qYaw).multiply(this._qPitch).multiply(this._qRoll);
            } else if (d.mode === 'air') {
                const pitch = THREE.MathUtils.clamp(-d.vy * 0.22, -0.7, 0.7);
                this._qPitch.setFromAxisAngle(this._axisX, pitch);
                this._qRoll.setFromAxisAngle(this._axisZ, Math.sin(d.ph * 0.4) * 0.35);
                m.quaternion.copy(this._qYaw).multiply(this._qPitch).multiply(this._qRoll);
            } else {
                m.quaternion.copy(this._qYaw);
            }
            const ph = m.userData.ph;
            if (ph) {
                const active = d.mode !== 'land' || d.hopT > 0;
                ph.array[0] = d.ph;
                ph.array[1] = d.mode === 'swim' ? 0.85 : (active ? 0.65 : 0.08);
                ph.array[2] = 0;
                const wantBend = d.mode === 'land' && d.hopT > 0 ? Math.sin(d.ph * 0.5) * 0.42 : 0;
                d.bend += (wantBend - d.bend) * Math.min(1, (dt || 0.016) * 14);
                ph.array[3] = d.bend;
                ph.needsUpdate = true;
            }
        },

        // ---------- Ambil ikan di darat dengan tombol O / Q ----------
        nearestLandFish() {
            const w = window.wolfCharacter;
            if (!w || !w.root || w.isDead) return null;
            if (window.PandoraFishBag && PandoraFishBag.isOpen) return null;
            if (window.PandoraFishing && PandoraFishing.busy) return null;
            const p = w.root.position;
            const myStage = window.currentStageId || null;
            const now = performance.now();
            let best = null, bestD = DROP_PICKUP_DIST;
            for (const d of this.items.values()) {
                if (d.mode !== 'land' || (d.st || null) !== myStage) continue;
                if (d.pickingUntil > now) continue;
                const dist = Math.hypot(d.x - p.x, d.z - p.z);
                if (dist < bestD) { bestD = dist; best = d; }
            }
            return best;
        },

        tryPickup() {
            const d = this.nearestLandFish();
            if (!d) return false;
            const F = window.PandoraFishing;
            const B = window.PandoraFishBag;
            if (B && B.items().length >= FISH_BAG_CAPACITY) {
                if (F && F.warnBagFull) F.warnBagFull();
                return true;
            }
            if (!isOnline()) {
                this.awardLocal(d);
                this.remove(d.id);
                return true;
            }
            if (isHost()) {
                this.awardLocal(d);
                this.remove(d.id);
                PandoraNet.sendEvent('fpickok', { did: d.id, by: PandoraNet.myId });
                return true;
            }
            // Klien online: minta otorisasi host agar 2 pemain tidak menduplikasi ikan yang sama
            d.pickingUntil = performance.now() + 1200;
            PandoraNet.sendEvent('fpick', { did: d.id }, PandoraNet.room.hostId);
            return true;
        },

        awardLocal(d) {
            const F = window.PandoraFishing;
            const B = window.PandoraFishBag;
            const info = FISH_SPECIES_INFO[d.sp];
            if (!B || !info) return;
            if (!B.add(d.sp, d.cm, d.kg)) {
                if (F && F.warnBagFull) F.warnBagFull();
                return;
            }
            if (F && F.creel) {
                F.creel.count = (F.creel.count || 0) + 1;
                if (d.kg > (F.creel.best[d.sp] || 0)) F.creel.best[d.sp] = d.kg;
                F.saveCreel();
                if (F.updateCreelBadge) F.updateCreelBadge();
                F.sound('catch', 0.7);
                const kgTxt = typeof fishBagKg === 'function' ? fishBagKg(d.kg) : (d.kg.toFixed(2) + ' kg');
                F.toast('Mengambil ' + info.name, kgTxt + ' · ' + d.cm + ' cm', 'good');
            }
            if (navigator.vibrate) navigator.vibrate(14);
        },

        // ---------- Sinkronisasi Online ----------
        onNetEvent(msg) {
            if (!msg || !msg.ev) return;
            const ev = msg.ev;
            if (ev === 'fdrop') {
                this.spawn(msg);
            } else if (ev === 'fpick') {
                if (!isHost()) return;
                const d = this.items.get(msg.did);
                if (!d || d.mode !== 'land') return;
                this.remove(d.id);
                PandoraNet.sendEvent('fpickok', { did: d.id, by: msg.id });
            } else if (ev === 'fpickok') {
                const d = this.items.get(msg.did);
                if (d && window.PandoraNet && msg.by === PandoraNet.myId) this.awardLocal(d);
                this.remove(msg.did);
            } else if (ev === 'fdreq') {
                if (!isHost()) return;
                const list = [];
                for (const d of this.items.values()) {
                    if (d.mode !== 'land') continue;
                    if (msg.st != null && (d.st || null) !== msg.st) continue;
                    list.push({
                        did: d.id, sp: d.sp, cm: d.cm, kg: d.kg,
                        x: +d.x.toFixed(3), y: +d.y.toFixed(3), z: +d.z.toFixed(3),
                        vx: 0, vy: 0, vz: 0, yaw: +d.yaw.toFixed(3),
                        seed: d.rng, st: d.st, mode: 'land'
                    });
                }
                if (list.length) PandoraNet.sendEvent('fdrops', { list }, msg.id);
            } else if (ev === 'fdrops' && Array.isArray(msg.list)) {
                msg.list.forEach((item) => this.spawn(item));
            }
        },

        // ---------- Label mengambang nama + berat ikan di daratan ----------
        updateTags() {
            if (!this.items.size) return;
            const play = typeof isPlayMode !== 'undefined' && isPlayMode;
            const bagOpen = !!(window.PandoraFishBag && PandoraFishBag.isOpen);
            const cam = typeof camera !== 'undefined' ? camera : null;
            const ren = typeof renderer !== 'undefined' ? renderer : null;
            if (!play || bagOpen || !cam || !ren) {
                for (const d of this.items.values()) if (d.tag) d.tag.classList.remove('on');
                return;
            }
            const rect = ren.domElement.getBoundingClientRect();
            const myStage = window.currentStageId || null;
            const me = window.wolfCharacter && wolfCharacter.root ? wolfCharacter.root.position : null;
            for (const d of this.items.values()) {
                if (!d.tag) continue;
                const show = d.mode === 'land' && (d.st || null) === myStage;
                if (!show) { d.tag.classList.remove('on'); continue; }
                const dist = me ? Math.hypot(d.x - me.x, d.z - me.z) : 0;
                if (dist > DROP_TAG_DIST) { d.tag.classList.remove('on'); continue; }
                this._proj.set(d.x, d.y + 0.24 + d.L * 0.14, d.z).project(cam);
                if (this._proj.z > 1 || this._proj.z < -1) { d.tag.classList.remove('on'); continue; }
                const sx = rect.left + (this._proj.x * 0.5 + 0.5) * rect.width;
                const sy = rect.top + (-this._proj.y * 0.5 + 0.5) * rect.height;
                if (sx < -80 || sx > window.innerWidth + 80 || sy < -40 || sy > window.innerHeight + 40) {
                    d.tag.classList.remove('on');
                    continue;
                }
                const fade = dist > 14 ? Math.max(0.25, 1 - (dist - 14) / (DROP_TAG_DIST - 14)) : 1;
                d.tag.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
                d.tag.style.opacity = fade.toFixed(2);
                d.tag.classList.toggle('near', d.id === this.nearId);
                d.tag.classList.add('on');
            }
        },

        // ---------- Prompt HUD Ambil Ikan (memprioritaskan Ambil & menyembunyikan hint O pancing) ----------
        updatePrompt(near) {
            const has = !!near;
            const was = document.body.classList.contains('fish-pickup-ready');
            document.body.classList.toggle('fish-pickup-ready', has);
            const oLab = document.querySelector('#btn-mobile-shield .fish-o-label');
            if (has) {
                if (!this.promptEl) {
                    const el = document.createElement('div');
                    el.id = 'fish-drop-prompt';
                    document.body.appendChild(el);
                    this.promptEl = el;
                }
                const info = FISH_SPECIES_INFO[near.sp];
                const kgTxt = typeof fishBagKg === 'function' ? fishBagKg(near.kg) : (near.kg.toFixed(2) + ' kg');
                const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
                const key = coarse ? '<span class="fh-key"><span class="fh-o"></span></span>' : '<span class="fh-key"><span class="fh-o"></span>Q</span>';
                this.promptEl.innerHTML = `${key}<span>Ambil ${info ? info.name : near.sp} · ${kgTxt}</span>`;
                this.promptEl.classList.add('visible');
                if (oLab) oLab.textContent = 'Ambil';
            } else {
                if (this.promptEl) this.promptEl.classList.remove('visible');
                if (was) {
                    if (window.PandoraFishing && PandoraFishing.updateHint) PandoraFishing.updateHint(true);
                    else if (oLab) oLab.textContent = '';
                }
            }
        }
    };

    window.PandoraFishDrop = PandoraFishDrop;

    /* =========================================================
       MASAK IKAN (wood-cook.glb + api unggun realistis Three.js)
       - Player dapat memunculkan rak masak wood-cook.glb untuk memasak ikan dari tas.
       - Wajib di area kering (tidak boleh di air / berdekatan dengan sungai, jarak aman >= 3.2 m).
       - Ikan diikat tali di tengah palang kayu atas (menggantung vertikal kepala di atas seperti pamer ikan).
       - Tepat di tumpukan kayu bawah terdapat api realistis (shader lidah api, bara, percikan, asap, & cahaya hangat).
       ========================================================= */
    const COOK_MODEL_URL = 'assets/attachments/wood-cook.glb';
    const COOK_TARGET_H = 1.24;     // tinggi rak masak ~1.24 m (proporsional terhadap karakter 1.8 m)
    const COOK_WATER_CLEAR = 3.2;   // jarak minimum dari sungai / air
    const COOK_MAX_LOCAL = 3;       // batas rak masak aktif agar performa selalu ringan

    const FLAME_VERT = `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uSeed;
        void main() {
            vUv = uv;
            vec3 p = position;
            float h = clamp(uv.y, 0.0, 1.0);
            float sway = sin(uTime * 5.2 + h * 4.5 + uSeed) * 0.055 * h * h;
            float sway2 = cos(uTime * 7.8 + h * 6.0 + uSeed * 1.7) * 0.028 * h;
            p.x += sway + sway2;
            p.z += cos(uTime * 4.6 + h * 3.8 + uSeed * 2.1) * 0.04 * h * h;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
    `;
    const FLAME_FRAG = `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uSeed;
        uniform float uCore;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                       mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float fbm(vec2 p) {
            float v = 0.0, a = 0.5;
            for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.04; a *= 0.5; }
            return v;
        }
        void main() {
            vec2 uv = vUv;
            float cx = (uv.x - 0.5) * 2.0;
            float y = uv.y;
            float n = fbm(vec2(uv.x * 3.4 + uSeed, y * 3.6 - uTime * 3.4));
            float n2 = fbm(vec2(uv.x * 6.2 - uSeed * 0.7, y * 5.2 - uTime * 5.1));
            float shape = 1.0 - abs(cx) / max(0.08, (1.0 - pow(y, 1.15)) * (0.82 + n * 0.48));
            float flame = smoothstep(0.02, 0.55, shape + (n - 0.42) * 0.55 + (n2 - 0.5) * 0.25);
            flame *= smoothstep(0.0, 0.14, y) * smoothstep(1.0, 0.52, y);
            if (flame < 0.02) discard;
            vec3 colTip = vec3(0.92, 0.16, 0.02);
            vec3 colMid = vec3(1.0, 0.48, 0.05);
            vec3 colHot = vec3(1.0, 0.94, 0.62);
            float heat = clamp(flame * (1.18 - y * 0.78) + uCore * 0.25, 0.0, 1.0);
            vec3 col = mix(colTip, colMid, smoothstep(0.12, 0.58, heat));
            col = mix(col, colHot, smoothstep(0.58, 0.95, heat));
            gl_FragColor = vec4(col * (1.15 + uCore * 0.35), flame * 0.92);
        }
    `;
    const EMBER_FRAG = `
        varying vec2 vUv;
        uniform float uTime;
        uniform float uSeed;
        void main() {
            float d = length((vUv - 0.5) * 2.0);
            if (d > 1.0) discard;
            float pulse = 0.78 + 0.22 * sin(uTime * 4.2 + uSeed + d * 6.0);
            float core = pow(1.0 - d, 1.8) * pulse;
            vec3 col = mix(vec3(0.65, 0.08, 0.01), vec3(1.0, 0.62, 0.12), core);
            gl_FragColor = vec4(col, core * 0.85);
        }
    `;

    let _softSpriteTex = null;
    function getSoftSpriteTex() {
        if (_softSpriteTex) return _softSpriteTex;
        const cv = document.createElement('canvas');
        cv.width = cv.height = 64;
        const ctx = cv.getContext('2d');
        const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.4, 'rgba(255,235,190,0.65)');
        g.addColorStop(1, 'rgba(255,160,80,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 64, 64);
        _softSpriteTex = new THREE.CanvasTexture(cv);
        return _softSpriteTex;
    }

    let _cookShadowTex = null;
    function getCookShadowTex() {
        if (_cookShadowTex) return _cookShadowTex;
        const cv = document.createElement('canvas');
        cv.width = cv.height = 128;
        const ctx = cv.getContext('2d');
        // Bayangan panggang (burned contact shadow) berbentuk oval mengikuti kaki rak & tumpukan kayu
        const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 58);
        g.addColorStop(0, 'rgba(0,0,0,0.58)');
        g.addColorStop(0.55, 'rgba(0,0,0,0.34)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 128, 128);
        _cookShadowTex = new THREE.CanvasTexture(cv);
        return _cookShadowTex;
    }
    const cookShadowGeo = new THREE.PlaneGeometry(1.48, 1.18);
    cookShadowGeo.rotateX(-Math.PI / 2);

    const knotGeo = new THREE.TorusGeometry(0.032, 0.006, 6, 14);
    const PandoraFishCook = {
        camps: [],            // { id, group, x, y, z, ry, fire, fish, owner }
        template: null,
        loading: null,
        seq: 1,

        getLoader() {
            if (window.PandoraImportedObjects && PandoraImportedObjects.getLoader) {
                return PandoraImportedObjects.getLoader();
            }
            if (!this._loader && typeof THREE !== 'undefined' && THREE.GLTFLoader) {
                const loader = new THREE.GLTFLoader();
                if (THREE.DRACOLoader) {
                    const draco = new THREE.DRACOLoader();
                    draco.setDecoderPath(window.PANDORA_RUNTIME ? window.PANDORA_VENDOR_PATH + 'draco/' : 'https://www.gstatic.com/draco/versioned/decoders/1.4.3/');
                    loader.setDRACOLoader(draco);
                }
                if (window.MeshoptDecoder && loader.setMeshoptDecoder) loader.setMeshoptDecoder(window.MeshoptDecoder);
                this._loader = loader;
            }
            return this._loader || null;
        },

        preload() {
            if (this.template) return Promise.resolve(this.template);
            if (this.loading) return this.loading;
            const loader = this.getLoader();
            if (!loader) return Promise.resolve(null);
            const prefix = (typeof window.PANDORA_ASSET_PREFIX === 'string') ? window.PANDORA_ASSET_PREFIX : '';
            this.loading = new Promise((resolve) => {
                loader.load(prefix + COOK_MODEL_URL, (gltf) => {
                    const root = gltf.scene || (gltf.scenes && gltf.scenes[0]);
                    if (!root) { resolve(null); return; }
                    root.updateMatrixWorld(true);
                    const box = new THREE.Box3().setFromObject(root);
                    const size = box.getSize(new THREE.Vector3());
                    const center = box.getCenter(new THREE.Vector3());
                    const hRaw = Math.max(0.1, size.y);
                    const scale = COOK_TARGET_H / hRaw;
                    const wrap = new THREE.Group();
                    wrap.name = 'WoodCookTemplate';
                    root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
                    root.scale.setScalar(scale);
                    root.traverse((o) => {
                        if (o.isMesh) {
                            // Bayangan statis rak sudah di-burn (contact shadow) agar ringan tanpa beban shadow map realtime
                            o.castShadow = false;
                            o.receiveShadow = true;
                        }
                    });
                    wrap.add(root);
                    const shMat = new THREE.MeshBasicMaterial({
                        map: getCookShadowTex(), transparent: true, opacity: 0.92,
                        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
                    });
                    const shMesh = new THREE.Mesh(cookShadowGeo, shMat);
                    shMesh.name = 'WoodCookBakedShadow';
                    shMesh.position.y = 0.018;
                    shMesh.renderOrder = 2;
                    shMesh.raycast = () => {};
                    wrap.add(shMesh);
                    wrap.updateMatrixWorld(true);

                    // Ukur posisi Y aktual palang kayu atas (tengah) & tumpukan kayu bawah dari geometri nyata
                    let topBarY = COOK_TARGET_H * 0.86;
                    let fireBaseY = COOK_TARGET_H * 0.14;
                    let foundTop = -1, foundBot = -1;
                    const v = new THREE.Vector3();
                    root.traverse((o) => {
                        if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
                        const pos = o.geometry.attributes.position;
                        const step = Math.max(1, Math.floor(pos.count / 1800));
                        for (let i = 0; i < pos.count; i += step) {
                            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
                            if (Math.abs(v.x) < 0.09 && Math.abs(v.z) < 0.09) {
                                if (v.y > COOK_TARGET_H * 0.62 && v.y < COOK_TARGET_H * 0.96) {
                                    if (foundTop < 0 || v.y < foundTop) foundTop = v.y;
                                }
                                if (v.y < COOK_TARGET_H * 0.36 && v.y > foundBot) {
                                    foundBot = v.y;
                                }
                            }
                        }
                    });
                    if (foundTop > 0) topBarY = foundTop;
                    if (foundBot > 0) fireBaseY = Math.min(foundBot * 0.72, COOK_TARGET_H * 0.22);

                    // Putar 90° jika palang memanjang di sumbu Z agar palang menghadap melintang di depan pemain
                    const rotBaseY = size.z > size.x ? Math.PI / 2 : 0;
                    // Hitung footprint kolisi presisi (setengah lebar & kedalaman dalam ruang lokal setelah rotBaseY)
                    const halfW = (rotBaseY ? size.z : size.x) * scale * 0.46;
                    const halfD = (rotBaseY ? size.x : size.z) * scale * 0.46;
                    this.template = { wrap, topBarY, fireBaseY, rotBaseY, height: COOK_TARGET_H, halfW, halfD };
                    resolve(this.template);
                }, undefined, (err) => {
                    console.warn('[FishCook] Gagal memuat wood-cook.glb:', err);
                    this.loading = null;
                    resolve(null);
                });
            });
            return this.loading;
        },

        // Cek apakah lokasi (x, z) benar-benar kering dan cukup jauh dari sungai / air
        isDrySpot(x, z) {
            const F = window.PandoraFishing;
            const TP = window.TerraPaint;
            const wetAt = (px, pz) => {
                if (F && F.waterInfo) {
                    const wi = F.waterInfo(px, pz);
                    if (wi && wi.depth > 0.03) return true;
                } else if (TP && TP.ready && TP.waterDepthAt) {
                    if (TP.waterDepthAt(px, pz) > 0.03) return true;
                }
                return false;
            };
            if (wetAt(x, z)) return false;
            for (const rad of [COOK_WATER_CLEAR * 0.5, COOK_WATER_CLEAR]) {
                for (let i = 0; i < 8; i++) {
                    const a = (i / 8) * Math.PI * 2;
                    if (wetAt(x + Math.cos(a) * rad, z + Math.sin(a) * rad)) return false;
                }
            }
            return true;
        },

        buildFire(fireBaseY) {
            const group = new THREE.Group();
            group.name = 'CookCampfireFX';
            const seed = Math.random() * 40;
            const uTime = { value: 0 };

            // 1. Bara api membara di tumpukan kayu bawah
            const emberMat = new THREE.ShaderMaterial({
                vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
                fragmentShader: EMBER_FRAG,
                uniforms: { uTime, uSeed: { value: seed } },
                transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
            });
            const ember = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), emberMat);
            ember.rotation.x = -Math.PI / 2;
            ember.position.y = fireBaseY + 0.03;
            group.add(ember);

            // 2. Lidah api volumetrik (3 bidang bersilangan + 1 inti terang) dengan shader noise organik
            const flameMats = [];
            const addSheet = (w, h, rotY, coreVal, sOff) => {
                const mat = new THREE.ShaderMaterial({
                    vertexShader: FLAME_VERT,
                    fragmentShader: FLAME_FRAG,
                    uniforms: { uTime, uSeed: { value: seed + sOff }, uCore: { value: coreVal } },
                    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
                });
                const geo = new THREE.PlaneGeometry(w, h, 4, 10);
                geo.translate(0, h * 0.5, 0);
                const m = new THREE.Mesh(geo, mat);
                m.position.y = fireBaseY + 0.01;
                m.rotation.y = rotY;
                m.renderOrder = 14;
                m.raycast = () => {};
                group.add(m);
                flameMats.push(mat);
            };
            addSheet(0.38, 0.48, 0, 0.0, 0);
            addSheet(0.36, 0.45, Math.PI / 3, 0.0, 7.3);
            addSheet(0.36, 0.46, (Math.PI * 2) / 3, 0.0, 14.9);
            addSheet(0.22, 0.30, Math.PI / 6, 1.0, 21.4);

            // 3. Percikan bara api naik ke udara
            const sparkN = 26;
            const sparkPos = new Float32Array(sparkN * 3);
            const sparkData = [];
            for (let i = 0; i < sparkN; i++) {
                sparkData.push({
                    a: Math.random() * Math.PI * 2,
                    r: 0.03 + Math.random() * 0.14,
                    spd: 0.45 + Math.random() * 0.55,
                    ph: Math.random(),
                    sw: 1.5 + Math.random() * 2.5
                });
            }
            const sparkGeo = new THREE.BufferGeometry();
            sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
            const sparkMat = new THREE.PointsMaterial({
                size: 0.048, map: getSoftSpriteTex(), color: 0xffb84d,
                transparent: true, opacity: 0.92, depthWrite: false, blending: THREE.AdditiveBlending
            });
            const sparks = new THREE.Points(sparkGeo, sparkMat);
            sparks.frustumCulled = false;
            sparks.raycast = () => {};
            group.add(sparks);

            // 4. Asap / uap hangat naik melewati ikan yang dimasak
            const smokeN = 14;
            const smokePos = new Float32Array(smokeN * 3);
            const smokeData = [];
            for (let i = 0; i < smokeN; i++) {
                smokeData.push({
                    a: Math.random() * Math.PI * 2,
                    r: 0.04 + Math.random() * 0.12,
                    spd: 0.28 + Math.random() * 0.24,
                    ph: Math.random()
                });
            }
            const smokeGeo = new THREE.BufferGeometry();
            smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
            const smokeMat = new THREE.PointsMaterial({
                size: 0.22, map: getSoftSpriteTex(), color: 0xd8d2c8,
                transparent: true, opacity: 0.24, depthWrite: false
            });
            const smoke = new THREE.Points(smokeGeo, smokeMat);
            smoke.frustumCulled = false;
            smoke.raycast = () => {};
            group.add(smoke);

            // 5. Cahaya hangat api yang berkedip lembut menerangi rak kayu & ikan
            const light = new THREE.PointLight(0xff7824, 2.1, 7.5, 2);
            light.position.set(0, fireBaseY + 0.34, 0);
            group.add(light);

            return { group, uTime, seed, fireBaseY, emberMat, flameMats, sparks, sparkGeo, sparkPos, sparkData, smoke, smokeGeo, smokePos, smokeData, light };
        },

        attachFish(camp, sp, cm) {
            const F = window.PandoraFishing;
            if (!F || !F.buildCatchMesh) return;
            // Hapus ikan lama jika rak dipakai ulang
            if (camp.fish) {
                camp.group.remove(camp.fish.pivot);
                if (camp.fish.mesh && camp.fish.mesh.geometry) camp.fish.mesh.geometry.dispose();
                camp.fish = null;
            }
            const k = speciesIndex(sp);
            const mesh = F.buildCatchMesh(k >= 0 ? k : null, sp);
            mesh.name = 'CookHangingFish';
            mesh.castShadow = true;
            mesh.raycast = () => {};
            // Kloning material agar bisa berubah warna kecokelatan hangat saat matang tanpa memengaruhi ikan lain
            if (mesh.material && mesh.material.clone) {
                mesh.material = mesh.material.clone();
                if (mesh.material.emissive) mesh.material.emissive.setHex(0x1a0800);
            }
            const L = THREE.MathUtils.clamp((+cm || 35) / 100, 0.16, 0.62);
            mesh.scale.setScalar(L);

            const topY = camp.topBarY;
            const fireTopY = camp.fireBaseY + 0.34;
            const avail = Math.max(0.28, topY - fireTopY);
            // Panjang tali menyesuaikan panjang ikan agar ekor ikan tepat di atas lidah api (tidak menembus kayu bawah)
            const cordLen = THREE.MathUtils.clamp(avail - L * 0.92, 0.08, 0.32);

            const pivot = new THREE.Group();
            pivot.position.set(0, topY, 0);

            // Simpul tali melingkari palang kayu atas
            const knot = new THREE.Mesh(knotGeo, cordMat);
            knot.rotation.y = Math.PI / 2;
            pivot.add(knot);

            // Tali penggantung dari tengah palang atas ke mulut ikan
            const cord = new THREE.Mesh(cordGeo, cordMat);
            cord.scale.set(1.25, cordLen, 1.25);
            cord.position.set(0, -cordLen * 0.5, 0);
            pivot.add(cord);

            // Ikan menggantung vertikal: sumbu +Z mesh adalah moncong/kepala, jadi rotX = -PI/2 mengarahkan moncong lurus ke atas
            mesh.rotation.set(-Math.PI / 2, 0, 0);
            mesh.position.set(0, -cordLen - L * 0.46, 0);
            pivot.add(mesh);

            camp.group.add(pivot);
            camp.fish = { pivot, mesh, sp, cm, L, cookT: 0, swayPh: Math.random() * 6 };
        },

        async spawnCamp(opts) {
            if (typeof scene === 'undefined') return null;
            const tpl = await this.preload();
            if (!tpl) return null;

            const group = new THREE.Group();
            group.name = 'WoodCookCamp_' + opts.id;
            const rack = tpl.wrap.clone(true);
            rack.rotation.y = tpl.rotBaseY;
            group.add(rack);

            const fire = this.buildFire(tpl.fireBaseY);
            group.add(fire.group);

            group.position.set(opts.x, opts.y, opts.z);
            group.rotation.y = opts.ry || 0;
            scene.add(group);

            const camp = {
                id: opts.id,
                group,
                x: opts.x, y: opts.y, z: opts.z, ry: opts.ry || 0,
                topBarY: tpl.topBarY,
                fireBaseY: tpl.fireBaseY,
                height: tpl.height || COOK_TARGET_H,
                halfW: tpl.halfW || 0.56,
                halfD: tpl.halfD || 0.36,
                fire,
                fish: null,
                owner: opts.owner || 'local'
            };
            if (opts.sp) this.attachFish(camp, opts.sp, opts.cm || 35);
            this.camps.push(camp);
            return camp;
        },

        // Tinggi permukaan tanah / objek 3D padat di (x, z)
        groundAt(x, z, refY) {
            const terrainY = typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(x, z) : (refY || 0);
            const objY = (window.PandoraGLBCollision && PandoraGLBCollision.surfaceAt)
                ? PandoraGLBCollision.surfaceAt(x, z, (refY || terrainY) + 2.0, terrainY - 0.15) : -999;
            return Math.max(terrainY, objY);
        },

        // Cek cepat apakah posisi pemain saat ini valid untuk memasak (ada rak dekat atau tanah kering di depan)
        canSpawnHere() {
            const w = window.wolfCharacter;
            if (!w || !w.root) return { ok: false, reason: 'Karakter belum siap.' };
            const p = w.root.position;
            const near = this.camps.find(c => c.owner === 'local' && Math.hypot(c.x - p.x, c.z - p.z) < 3.8);
            if (near) return { ok: true, reuse: near };
            const yaw = w.root.rotation.y || 0;
            const fx = Math.sin(yaw), fz = Math.cos(yaw);
            for (const d of [1.55, 1.15, 0.85]) {
                const tx = p.x + fx * d, tz = p.z + fz * d;
                if (this.isDrySpot(tx, tz)) return { ok: true, x: tx, z: tz };
            }
            return { ok: false, reason: 'Area terlalu dekat air / sungai. Pindah ke tempat kering terlebih dahulu.' };
        },

        // Dipanggil dari tab Tas saat player memilih "Masak" pada ikan
        spawnFromBag(item) {
            const w = window.wolfCharacter;
            const F = window.PandoraFishing;
            if (!item || !w || !w.root) return false;
            const chk = this.canSpawnHere();
            if (!chk.ok) {
                if (F && F.toast) F.toast('Area terlalu dekat air', 'Cari tempat kering yang jauh dari sungai untuk memasak', 'warn');
                return false;
            }
            const yaw = w.root.rotation.y || 0;
            const p = w.root.position;

            // Jika sudah ada rak masak milik pemain dalam radius 3.8 m, langsung gantung ikan di sana
            if (chk.reuse) {
                this.attachFish(chk.reuse, item.sp, item.cm);
                if (F && F.sound) F.sound('plop', 0.45);
                if (F && F.toast) {
                    const info = FISH_SPECIES_INFO[item.sp];
                    F.toast('Memasak ikan', (info ? info.name : item.sp) + ' digantung di atas api unggun', 'good');
                }
                this.broadcast(chk.reuse, item.sp, item.cm);
                return true;
            }

            const tx = chk.x, tz = chk.z;
            const ty = this.groundAt(tx, tz, p.y);
            // Batasi jumlah rak lokal agar tetap ringan (sinkron hapus ke pemain lain juga)
            const locals = this.camps.filter(c => c.owner === 'local');
            if (locals.length >= COOK_MAX_LOCAL) {
                const old = locals[0];
                this.removeCamp(old);
                if (isOnline()) PandoraNet.sendEvent('fcrm', { id: old.id, st: window.currentStageId || null });
            }

            const id = 'cook_' + (this.seq++) + '_' + Math.random().toString(36).slice(2, 6);
            const ry = yaw;
            this.spawnCamp({ id, x: tx, y: ty, z: tz, ry, sp: item.sp, cm: item.cm, owner: 'local' }).then((camp) => {
                if (camp) this.broadcast(camp, item.sp, item.cm);
            });
            if (F && F.toast) {
                const info = FISH_SPECIES_INFO[item.sp];
                F.toast('Api unggun dinyalakan', (info ? info.name : item.sp) + ' mulai dimasak di atas api', 'good');
            }
            return true;
        },

        broadcast(camp, sp, cm) {
            if (window.PandoraNet && PandoraNet.inGame && PandoraNet.room && PandoraNet.sendEvent) {
                PandoraNet.sendEvent('fcook', {
                    id: camp.id,
                    x: +camp.x.toFixed(2), y: +camp.y.toFixed(2), z: +camp.z.toFixed(2),
                    ry: +camp.ry.toFixed(2),
                    sp, cm: Math.round(+cm || 35),
                    st: window.currentStageId || null
                });
            }
        },

        // Kolisi presisi berbasis Oriented Bounding Box (OBB) mengikuti rotasi aktual rak wood-cook
        resolveCollision(pos, radius = 0.36) {
            if (!pos || !this.camps.length) return false;
            let hit = false;
            const r = Math.max(0.22, radius || 0.36);
            for (let i = 0; i < this.camps.length; i++) {
                const c = this.camps[i];
                if (!c || !c.group || !c.group.visible) continue;
                // Lewati jika pemain jauh di atas atau di bawah rak masak
                if (pos.y > c.y + c.height - 0.08 || pos.y + 1.65 < c.y) continue;
                const dx = pos.x - c.x, dz = pos.z - c.z;
                const maxR = Math.hypot(c.halfW, c.halfD) + r + 0.1;
                if (dx * dx + dz * dz > maxR * maxR) continue;
                // Transformasi ke ruang lokal rak (putar -c.ry) agar kolisi presisi di semua sudut 360°
                const cs = Math.cos(-c.ry), sn = Math.sin(-c.ry);
                const lx = dx * cs - dz * sn;
                const lz = dx * sn + dz * cs;
                const cx = THREE.MathUtils.clamp(lx, -c.halfW, c.halfW);
                const cz = THREE.MathUtils.clamp(lz, -c.halfD, c.halfD);
                const ox = lx - cx, oz = lz - cz;
                const d2 = ox * ox + oz * oz;
                if (d2 >= r * r) continue;

                let plx = 0, plz = 0;
                if (d2 > 1e-8) {
                    const d = Math.sqrt(d2);
                    const push = r - d;
                    plx = (ox / d) * push;
                    plz = (oz / d) * push;
                } else {
                    // Di dalam OBB: dorong keluar lewat sisi terdekat
                    const dL = lx + c.halfW, dR = c.halfW - lx;
                    const dB = lz + c.halfD, dF = c.halfD - lz;
                    const m = Math.min(dL, dR, dB, dF);
                    if (m === dL) plx = -(dL + r);
                    else if (m === dR) plx = (dR + r);
                    else if (m === dB) plz = -(dB + r);
                    else plz = (dF + r);
                }
                // Putar vektor dorong kembali ke ruang dunia (+c.ry)
                const wcs = Math.cos(c.ry), wsn = Math.sin(c.ry);
                pos.x += plx * wcs - plz * wsn;
                pos.z += plx * wsn + plz * wcs;
                hit = true;
            }
            return hit;
        },

        onNetEvent(msg) {
            if (!msg) return;
            const ev = msg.ev;
            const myStage = window.currentStageId || null;
            if (ev === 'fcreq') {
                // Host / pemilik rak mengirim daftar seluruh rak masak aktif ke pemain yang baru bergabung
                if (!isOnline() || !this.camps.length) return;
                const list = this.camps.map(c => ({
                    id: c.id,
                    x: +c.x.toFixed(2), y: +c.y.toFixed(2), z: +c.z.toFixed(2),
                    ry: +c.ry.toFixed(2),
                    sp: c.fish ? c.fish.sp : null,
                    cm: c.fish ? Math.round(+c.fish.cm || 35) : 35
                }));
                PandoraNet.sendEvent('fcsync', { list, st: myStage }, msg.id);
                return;
            }
            if ((msg.st || null) !== myStage) return;
            if (ev === 'fcsync' && Array.isArray(msg.list)) {
                msg.list.forEach((item) => {
                    if (!item || !item.id) return;
                    const ex = this.camps.find(c => c.id === item.id);
                    if (ex) { if (item.sp) this.attachFish(ex, item.sp, item.cm || 35); return; }
                    this.spawnCamp({
                        id: item.id, x: +item.x || 0, y: +item.y || 0, z: +item.z || 0, ry: +item.ry || 0,
                        sp: item.sp || null, cm: +item.cm || 35, owner: item.id
                    });
                });
                return;
            }
            if (ev === 'fcrm') {
                const ex = this.camps.find(c => c.id === msg.id);
                if (ex) this.removeCamp(ex);
                return;
            }
            if (!msg.id) return;
            const ex = this.camps.find(c => c.id === msg.id);
            if (ex) {
                if (msg.sp) this.attachFish(ex, msg.sp, msg.cm || 35);
                return;
            }
            this.spawnCamp({
                id: msg.id,
                x: +msg.x || 0, y: +msg.y || 0, z: +msg.z || 0, ry: +msg.ry || 0,
                sp: msg.sp || null, cm: +msg.cm || 35,
                owner: msg.id
            });
        },

        removeCamp(camp) {
            const idx = this.camps.indexOf(camp);
            if (idx >= 0) this.camps.splice(idx, 1);
            if (camp && camp.group && typeof scene !== 'undefined') {
                scene.remove(camp.group);
                camp.group.traverse((o) => {
                    if (o.parent === camp.fire.group && (o.isMesh || o.isPoints)) {
                        if (o.geometry) o.geometry.dispose();
                        if (o.material && o.material.dispose) o.material.dispose();
                    }
                });
                if (camp.fish && camp.fish.mesh) {
                    if (camp.fish.mesh.geometry) camp.fish.mesh.geometry.dispose();
                    if (camp.fish.mesh.material && camp.fish.mesh.material.dispose) camp.fish.mesh.material.dispose();
                }
            }
        },

        clear() {
            while (this.camps.length) this.removeCamp(this.camps[0]);
            this.syncedRoom = '';
        },

        // Preload wood-cook.glb + burn/kompilasi seluruh shader (rak, bayangan panggang, api GLSL, bara, percikan, asap) di awal game
        async warmup() {
            if (this._warmed) return;
            const tpl = await this.preload();
            if (!tpl || typeof scene === 'undefined' || typeof renderer === 'undefined' || typeof camera === 'undefined') return;
            const tmp = new THREE.Group();
            tmp.name = 'WoodCookWarmupTemp';
            const rack = tpl.wrap.clone(true);
            rack.rotation.y = tpl.rotBaseY;
            const fire = this.buildFire(tpl.fireBaseY);
            const cord = new THREE.Mesh(cordGeo, cordMat);
            const knot = new THREE.Mesh(knotGeo, cordMat);
            tmp.add(rack, fire.group, cord, knot);
            tmp.position.set(0, -500, 0);
            tmp.traverse((o) => { o.frustumCulled = false; });
            scene.add(tmp);
            try {
                renderer.compile(scene, camera);
            } catch (_) {}
            scene.remove(tmp);
            tmp.traverse((o) => {
                if ((o.isMesh || o.isPoints) && o.geometry && o.geometry !== cordGeo && o.geometry !== knotGeo && o.geometry !== cookShadowGeo) {
                    if (o.parent === fire.group) o.geometry.dispose();
                }
                if (o.material && o.material !== cordMat && o.parent === fire.group && o.material.dispose) o.material.dispose();
            });
            this._warmed = true;
        },

        update(delta) {
            // Pemain yang baru masuk room/stage langsung meminta sinkronisasi rak masak yang sudah ada
            if (isOnline()) {
                const key = (PandoraNet.room.code || '') + ':' + (window.currentStageId || '');
                if (this.syncedRoom !== key) {
                    this.syncedRoom = key;
                    PandoraNet.sendEvent('fcreq', { st: window.currentStageId || null });
                }
            } else {
                this.syncedRoom = '';
            }
            if (!this.camps.length) return;
            const dt = Math.min(Math.max(delta || 0.016, 1e-4), 0.05);
            for (let i = 0; i < this.camps.length; i++) {
                const c = this.camps[i];
                const f = c.fire;
                f.uTime.value += dt;
                const t = f.uTime.value;

                // Kedip cahaya hangat api unggun yang organik
                const fl = Math.sin(t * 11.3 + f.seed) * 0.22 + Math.sin(t * 23.7 + f.seed * 1.9) * 0.12 + Math.cos(t * 6.1 + f.seed) * 0.14;
                f.light.intensity = 2.15 + fl;
                f.light.position.x = Math.sin(t * 8.4 + f.seed) * 0.025;
                f.light.position.z = Math.cos(t * 7.2 + f.seed) * 0.025;

                // Percikan bara naik & berputar halus
                const sp = f.sparkPos, sd = f.sparkData;
                for (let j = 0; j < sd.length; j++) {
                    const d = sd[j];
                    d.ph = (d.ph + dt * d.spd) % 1;
                    const y = f.fireBaseY + 0.08 + d.ph * 1.15;
                    const rad = d.r * (1 + d.ph * 1.2);
                    const ang = d.a + t * d.sw;
                    sp[j * 3] = Math.cos(ang) * rad;
                    sp[j * 3 + 1] = y;
                    sp[j * 3 + 2] = Math.sin(ang) * rad;
                }
                f.sparkGeo.attributes.position.needsUpdate = true;

                // Asap / uap masakan naik perlahan melewati ikan
                const sm = f.smokePos, smd = f.smokeData;
                for (let j = 0; j < smd.length; j++) {
                    const d = smd[j];
                    d.ph = (d.ph + dt * d.spd) % 1;
                    const y = f.fireBaseY + 0.36 + d.ph * 1.35;
                    const rad = d.r * (0.8 + d.ph * 2.1);
                    const ang = d.a + t * 0.8;
                    sm[j * 3] = Math.cos(ang) * rad;
                    sm[j * 3 + 1] = y;
                    sm[j * 3 + 2] = Math.sin(ang) * rad;
                }
                f.smokeGeo.attributes.position.needsUpdate = true;

                // Ayunan hangat + perubahan warna matang pada ikan yang menggantung
                if (c.fish) {
                    const fi = c.fish;
                    fi.cookT = Math.min(1, fi.cookT + dt / 14);
                    fi.pivot.rotation.z = Math.sin(t * 1.7 + fi.swayPh) * 0.045;
                    fi.pivot.rotation.x = Math.cos(t * 1.3 + fi.swayPh) * 0.03;
                    fi.pivot.rotation.y = Math.sin(t * 0.75 + fi.swayPh) * 0.28;
                    if (fi.mesh.material && fi.mesh.material.emissive) {
                        fi.mesh.material.emissive.setRGB(0.14 + fi.cookT * 0.16, 0.045 + fi.cookT * 0.045, 0.008);
                    }
                }
            }
        }
    };

    window.PandoraFishCook = PandoraFishCook;
})();
