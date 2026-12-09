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
})();
