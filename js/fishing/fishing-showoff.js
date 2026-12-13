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
    const _fwd = new THREE.Vector3(), _out = new THREE.Vector3();
    const _m = new THREE.Matrix4();
    const _upAxis = new THREE.Vector3(0, 1, 0);

    function seatRocksFor(h, inst, x, z, seatW) {
        if (seatW <= 0.02) { h._seatRocks = null; return null; }
        const RS = window.PandoraRockSeat;
        if (RS && RS.active && RS.char === inst && RS.plan && RS.plan.rock) return [RS.plan.rock];
        const TP = window.TerraPaint;
        if (!TP || !TP.ready || !TP.seatRocks) return null;
        if (!h._seatRocks || Math.hypot(x - (h._srX || 0), z - (h._srZ || 0)) > 0.25) {
            h._seatRocks = TP.seatRocks(x, z, 1.8);
            h._srX = x; h._srZ = z;
        }
        return h._seatRocks;
    }

    function supportYAt(rocks, px, pz) {
        let y = (typeof getTerrainHeightFast === 'function') ? getTerrainHeightFast(px, pz) : -1e9;
        const TP = window.TerraPaint;
        if (rocks && rocks.length && TP && TP.rockSurfaceY) {
            for (let i = 0; i < rocks.length; i++) {
                const r = rocks[i];
                if (Math.hypot(px - r.x, pz - r.z) <= r.rM + 0.14) {
                    const ry = TP.rockSurfaceY(r, px, pz);
                    if (ry === ry && ry > y) y = ry;
                }
            }
        }
        return y;
    }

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
            const line = new THREE.Mesh(new THREE.BufferGeometry(), getRopeMat());
            line.name = 'ShowFishCord';
            line.frustumCulled = false;
            line.visible = false;
            line.castShadow = false;
            line.receiveShadow = true;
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
            h.line.geometry.dispose();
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
            const RS = window.PandoraRockSeat;
            const seatW = (RS && RS.seatWeight && RS.hasClip && RS.hasClip(inst)) ? RS.seatWeight(inst) : 0;
            const rocks = seatRocksFor(h, inst, T.x, T.z, seatW);
            _fwd.set(K.x - T.x, 0, K.z - T.z);
            if (_fwd.lengthSq() > 1e-4) _fwd.normalize();
            else _fwd.set(Math.sin(root.rotation.y || 0), 0, Math.cos(root.rotation.y || 0));
            _out.copy(_r).multiplyScalar(0.78).addScaledVector(_fwd, 0.62).normalize();

            const damp = Math.exp(-dt * (seatW > 0.1 ? 4.2 : 2.4));
            const vx = (h.C.x - h.P.x) * damp, vy = (h.C.y - h.P.y) * damp, vz = (h.C.z - h.P.z) * damp;
            h.P.copy(h.C);
            h.C.x += vx; h.C.y += vy + G * dt * dt; h.C.z += vz;
            if (seatW > 0.02) {
                // Dorongan halus keluar-depan saat duduk agar ikan terhampar alami di atas batu / samping paha, bukan masuk ke bawah pantat
                h.C.addScaledVector(_out, 2.2 * seatW * dt * dt);
            }
            const legR = 0.105 * s, thick = 0.035 + L * 0.09;
            const minSide = (0.025 + L * 0.05) * s;
            const headPad = 0.022 + L * 0.055;
            const bodyPad = 0.024 + L * 0.068;
            const tailPad = 0.024 + L * 0.048;
            let resting = false;
            for (let it = 0; it < 4; it++) {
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

                // Anti-tenggelam ke dalam batu (saat duduk) maupun tanah: cek 4 titik sepanjang badan ikan (kepala -> tengah -> badan bawah -> ekor)
                _up.subVectors(h.C, A);
                const len = _up.length() || 1e-4;
                let dx = _up.x / len, dy = _up.y / len, dz = _up.z / len;
                let reqY = -1;
                const d0 = Math.max(0.05, R - L * 0.28);
                const d1 = R;
                const d2 = R + L * 0.25;
                const d3 = R + L * 0.50;
                const pts = [[d0, headPad], [d1, bodyPad], [d2, bodyPad * 0.85], [d3, tailPad]];
                for (let ci = 0; ci < 4; ci++) {
                    const dist = pts[ci][0], pad = pts[ci][1];
                    const px = A.x + dx * dist, py = A.y + dy * dist, pz = A.z + dz * dist;
                    const sy = supportYAt(rocks, px, pz);
                    if (sy > -1e8 && py < sy + pad) {
                        const need = THREE.MathUtils.clamp((sy + pad - A.y) / dist, -0.99, 0.82);
                        if (need > reqY) reqY = need;
                        resting = true;
                    }
                }
                if (reqY > dy) {
                    const hNeed = Math.sqrt(Math.max(0, 1 - reqY * reqY));
                    const hCur = Math.hypot(dx, dz);
                    if (hCur < 0.05) {
                        dx = _out.x * hNeed;
                        dz = _out.z * hNeed;
                    } else {
                        const kH = hNeed / hCur;
                        dx *= kH;
                        dz *= kH;
                    }
                    h.C.set(A.x + dx * R, A.y + reqY * R, A.z + dz * R);
                }
            }
            if (resting) {
                // Redam gesekan agar ikan tenang bersandar di atas batu tanpa memantul/bergetar
                h.P.lerp(h.C, 0.35);
            }
            // orientasi: kepala (+z) ke titik ikat; saat bersandar mendatar di atas batu, sisi pipih (+x) menghadap atas agar perut/sirip tidak menembus batu
            _up.subVectors(A, h.C).normalize();
            const horizK = THREE.MathUtils.smoothstep(1 - Math.abs(_up.y), 0.25, 0.78);
            const flatW = Math.max(seatW * horizK, resting ? horizK : 0);
            _x.copy(_r).lerp(_upAxis, flatW);
            _x.addScaledVector(_up, -_x.dot(_up));
            if (_x.lengthSq() < 1e-6) _x.copy(_r).addScaledVector(_up, -_r.dot(_up));
            if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0);
            _x.normalize();
            // sumbu x mesh = sisi badan ikan: diarahkan ke luar paha (atau ke atas saat rebah di batu), punggung (+y) tegak lurus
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
            // tali rami pilin: melilit sabuk -> turun -> masuk mulut, keluar insang -> diikat kembali ke tali.
            // Tali selalu tegang searah sumbu kepala ikan, jadi bentuknya tetap di ruang lokal ikan: dibuat sekali.
            this.fitCord(h.line, h, L, R, h.mesh.geometry, h.sp);
            h.line.position.copy(h.C);
            h.line.quaternion.copy(h.mesh.quaternion);
        },

        // Geometri tali hanya dibuat ulang bila panjangnya berubah (ganti ikan / ukuran karakter)
        fitCord(line, h, L, R, fishGeo, key) {
            if (h.cordR != null && Math.abs(h.cordR - R) < 0.003 && h.cordL === L) return;
            h.cordR = R; h.cordL = L;
            if (line.geometry) line.geometry.dispose();
            line.geometry = buildShowCordGeo(L, R, fishHeadProfile('show:' + key, fishGeo));
        },

        // Dipakai Gear Preview (fishing-inventory.js): mesh tali yang sama untuk ikan di paha karakter studio
        makeCordMesh() {
            const m = new THREE.Mesh(new THREE.BufferGeometry(), getRopeMat());
            m.name = 'ShowFishCord';
            m.frustumCulled = false;
            m.raycast = () => {};
            return m;
        }
    };

    // Tali pamer di ruang lokal ikan (meter; +Z = arah kepala/ke titik ikat, X = sisi luar paha, Y = punggung).
    // Dibangun di ruang "gantung" (Y ke atas, sama dengan tali rak masak) lalu diputar ke ruang lokal ikan.
    const SHOW_R = 0.0024;          // tali pamer: tali rami tipis (sekitar 5 mm), lebih ramping dari tali rak masak
    function buildShowCordGeo(L, R, prof) {
        const r = SHOW_R;
        const cordLen = Math.max(0.03, R - L * prof.zM);
        const mY = -cordLen - L * prof.zM;                 // pusat ikan relatif titik ikat di sabuk
        const toP = (x, y, z) => new THREE.Vector3(L * x, mY + L * z, -L * y);
        const off = r / L;
        const mouth = toP(0, prof.yc, prof.zM);
        const jy = mouth.y + Math.min(0.026, cordLen * 0.4);
        const jz = mouth.z;
        const pts = [];
        // lilitan di sabuk (sabuk melintang sepanjang Z ruang gantung): 1.5 putaran + ujung terselip
        const bR = 0.011, bx = -0.008, by = 0.004;
        pts.push(new THREE.Vector3(bx - bR * 0.6, by + bR * 0.2, -0.008));
        for (let i = 0; i <= 18; i++) {
            const a = Math.PI * 0.75 + i / 12 * Math.PI * 2;
            pts.push(new THREE.Vector3(bx + Math.cos(a) * bR, by + Math.sin(a) * bR, -0.005 + i * 0.0005));
        }
        // simpul kecil di bawah sabuk lalu tali utama turun lurus ke mulut
        const ky = by - bR - r * 1.2;
        pts.push(new THREE.Vector3(0, ky, 0.004));
        pushHitch(pts, 0, 0.004, ky - r * 0.3, ky - r * 2.6, 1.25, r);
        pts.push(new THREE.Vector3(0, ky - r * 4, 0.002));
        pts.push(new THREE.Vector3(0, (ky + jy) * 0.5, jz * 0.5));
        pts.push(new THREE.Vector3(0, jy + 0.006, jz));
        pts.push(new THREE.Vector3(0, jy, jz));
        pts.push(new THREE.Vector3(0, mouth.y + 0.004, mouth.z));
        // masuk tepat di tengah mulut, keluar di celah insang bagian bawah, ujungnya diberi simpul mati kecil
        // (cara ikat stringer): tidak ada tali yang melintas di wajah / mata ikan
        const yG = prof.yEx;
        pts.push(toP(0, prof.yc, prof.zM - 0.025));                              // masuk ke mulut
        pts.push(toP(prof.wGb * 0.25, prof.yc + (yG - prof.yc) * 0.5, (prof.zM + prof.zG) * 0.5)); // di dalam kepala
        pts.push(toP(prof.wGb * 0.7, yG, prof.zG + 0.01));
        const E = toP(prof.wGb + off * 1.2, yG, prof.zG - 0.004);                // keluar di celah insang, rapat di kulit
        pts.push(E);
        // ujung tali menjuntai pendek ke arah ekor menempel kulit, lalu simpul mati (gulungan kecil)
        const T0 = toP(prof.wTb + off * 1.5, yG - 0.004, prof.zT);
        pts.push(T0);
        const dir = T0.clone().sub(E).normalize();
        const u = new THREE.Vector3(1, 0, 0).cross(dir).normalize(), v = new THREE.Vector3().crossVectors(dir, u);
        for (let i = 1; i <= 12; i++) {
            const a2 = i / 8 * Math.PI * 2, k = i / 12;
            pts.push(T0.clone().addScaledVector(dir, k * r * 3).addScaledVector(u, Math.cos(a2) * r * 1.7).addScaledVector(v, Math.sin(a2) * r * 1.7));
        }
        pts.push(T0.clone().addScaledVector(dir, r * 5));
        const geo = buildRopeTube(pts, 170, 5, r);
        // ruang gantung -> ruang lokal ikan: pusat ikan di titik asal, Y gantung = +Z ikan
        geo.translate(0, -mY, 0);
        geo.rotateX(Math.PI / 2);
        return geo;
    }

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
            if (item.ck != null && isFinite(+item.ck)) data.ck = +item.ck;   // ikan bakar: tetap matang, tidak menggelepar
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
            const ck = data.ck != null && isFinite(+data.ck) ? +data.ck : null;
            const mesh = ck != null && window.PandoraFishCook
                ? PandoraFishCook.makeCookedMesh(data.sp, data.cm, ck)
                : F.buildCatchMesh(k >= 0 ? k : null, data.sp);
            if (!mesh) return;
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
            const tag = this.makeTag(info, kg, ck);

            const d = {
                id: data.did,
                sp: data.sp,
                ck,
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
                flopIn: ck != null ? 1e9 : 0.55,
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

        makeTag(info, kg, ck) {
            if (!this.tagLayer) {
                const layer = document.createElement('div');
                layer.id = 'fish-drop-tags';
                document.body.appendChild(layer);
                this.tagLayer = layer;
            }
            const el = document.createElement('div');
            el.className = 'fd-tag r-' + String(info.rarity || 'umum').toLowerCase();
            const kgTxt = typeof fishBagKg === 'function' ? fishBagKg(kg) : (kg.toFixed(2) + ' kg');
            if (ck != null && window.PandoraFishCook) {
                const st = PandoraFishCook.doneState(ck);
                el.classList.add('cooked');
                el.innerHTML = `<i class="fd-dot"></i><b>${info.name} Bakar</b><span class="st-${st.key}">${st.label}</span>`;
            } else el.innerHTML = `<i class="fd-dot"></i><b>${info.name}</b><span>${kgTxt}</span>`;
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
            // ikan bakar tidak hidup lagi: tenggelam & hilang
            if (d.ck != null) { this.remove(d.id); return; }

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
                        d.flopIn = d.ck != null ? 1e9 : 0.45 + nextRand(d) * 0.9;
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
                ph.array[1] = d.ck != null ? 0 : d.mode === 'swim' ? 0.85 : (active ? 0.65 : 0.08);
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
            if (d.ck != null) {
                // ikan bakar: kembali ke tas sebagai ikan bakar (tidak menambah hitungan tangkapan / rekor)
                if (!B.addCooked(d.sp, d.cm, d.kg, d.ck)) { if (F && F.warnBagFull) F.warnBagFull(); return; }
                if (F) {
                    F.saveCreel();
                    if (F.updateCreelBadge) F.updateCreelBadge();
                    F.sound('catch', 0.6);
                    const C = window.PandoraFishCook;
                    if (C) F.toast('Mengambil ' + info.name + ' bakar', C.cookedState(d).label + ' · +' + C.cookedHp(d) + ' HP', 'good');
                }
                if (navigator.vibrate) navigator.vibrate(14);
                return;
            }
            // Ikan yang dipungut dari tanah (pemberian pemain lain / buangan) bukan tangkapan sendiri:
            // hanya masuk tas, tidak menambah Koleksi, rekor, maupun jumlah tangkapan
            if (!B.add(d.sp, d.cm, d.kg, { gift: true })) {
                if (F && F.warnBagFull) F.warnBagFull();
                return;
            }
            if (F && F.creel) {
                F.saveCreel();
                if (F.updateCreelBadge) F.updateCreelBadge();
                F.sound('catch', 0.7);
                const kgTxt = typeof fishBagKg === 'function' ? fishBagKg(d.kg) : (d.kg.toFixed(2) + ' kg');
                F.toast('Mengambil ' + info.name, kgTxt + ' · ' + d.cm + ' cm · masuk tas', 'good');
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
                        seed: d.rng, st: d.st, mode: 'land', ck: d.ck != null ? d.ck : undefined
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
                // simbol lingkaran hanya saat tombol aksi mobile tampil (body.touch-ui), selain itu keycap Q
                const key = '<span class="fh-key"><i class="fh-o"></i><kbd class="pk">Q</kbd></span>';
                this.promptEl.innerHTML = near.ck != null
                    ? `${key}<span>Ambil ${info ? info.name : near.sp} bakar</span>`
                    : `${key}<span>Ambil ${info ? info.name : near.sp} · ${kgTxt}</span>`;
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
       - Ikan diikat tali nyata: 3 lilitan di palang kayu atas + simpul, tali turun masuk mulut, keluar insang,
         naik di pipi lalu diikat kembali ke tali utama (ikan menggantung kepala di atas).
       - Api ringan & ter-"burn": noise fbm di-bake SEKALI ke tekstur, lidah api / percikan / asap dianimasikan
         penuh di GPU (tanpa update buffer CPU per frame), material dipakai bersama semua rak (kompilasi shader
         sekali di warmup), dan cahaya api dipalsukan (di-bake ke shader rak + decal tanah) tanpa PointLight
         sehingga tidak ada recompile shader seluruh scene & tidak ada biaya lampu per piksel.
       ========================================================= */
    const COOK_MODEL_URL = 'assets/attachments/wood-cook.glb';
    const COOK_TARGET_H = 1.24;     // tinggi rak masak ~1.24 m (proporsional terhadap karakter 1.8 m)
    const COOK_WATER_CLEAR = 3.2;   // jarak minimum dari sungai / air
    const COOK_CAMP_CLEAR = 3.8;    // jarak minimum antar api unggun (milik sendiri maupun pemain online lain)
    const COOK_MAX_LOCAL = 3;       // batas rak masak aktif agar performa selalu ringan
    const COOK_FX_FAR = 60;         // di luar jarak ini efek api disembunyikan (hemat fill-rate)
    const FLAME_TOP = 0.36;         // perkiraan tinggi puncak lidah api di atas dasar api
    const ROPE_R = 0.0045;          // jari-jari tali rami
    const ROPE_TWIST = 0.013;       // panjang satu pilinan serat tali (m)
    const COOK_MAX_TOTAL = 12;      // batas total rak di dunia (lokal + pemain lain) agar tetap ringan
    const COOK_RACK_FAR = 90;       // di luar jarak ini seluruh rak disembunyikan (mesh rak padat)
    const COOK_BAR_FAR = 16;        // bar kematangan hanya tampil dalam jarak ini
    // Kematangan ikan (1.0 = matang sempurna setelah COOK_SECS detik)
    const COOK_SECS = 24;
    const COOK_RAW = 0.4;           // mulai bisa dimakan (masih setengah matang)
    const COOK_DONE = 0.85;         // zona matang sempurna: COOK_DONE..COOK_PERFECT_END
    const COOK_PERFECT_END = 1.3;
    const COOK_BURNT = 1.6;         // gosong
    const COOK_BAR_MAX = 1.75;
    const EAT_DIST = 1.9;           // jarak pemain ke pusat rak untuk bisa makan
    const PANEL_ST = { raw: 'Mentah', half: 'Setengah', done: 'Matang', over: 'Kelewat', burnt: 'Gosong' };
    const COOK_SLOTS = 5;           // satu tungku memanggang sampai 5 ikan berjejer di palang
    const COOK_PANEL_DIST = 3.4;    // panel daftar ikan tampil saat pemain sedekat ini dengan tungku
    const COOK_ADD_DIST = 4.2;      // memasak dari tas saat sedekat ini dengan tungku sendiri: ikan ditambahkan ke tungku itu

    // Uniform bersama seluruh efek api (satu jam & satu kedip untuk semua rak)
    const FIRE_FX = {
        uTime: { value: 0 },
        uViewH: { value: 800 },
        uGlow: { value: 1 },
        uBase: { value: 0.14 },
        mats: null
    };

    const FLAME_VERT = `
        attribute vec2 aCorner;   // x: -0.5..0.5 (lebar), y: 0..1 (tinggi)
        attribute vec4 aP;        // lebar, tinggi, seed, inti
        uniform float uTime;
        varying vec2 vUv;
        varying float vSeed;
        varying float vCore;
        void main() {
            float s = aP.z;
            float t = uTime;
            float pulse = 0.78 + 0.15 * sin(t * 2.7 + s * 3.1) + 0.10 * sin(t * 6.3 + s * 1.7) + 0.06 * sin(t * 13.1 + s * 5.3);
            float k = aCorner.y;
            vec4 wc = modelMatrix * vec4(position, 1.0);
            // Billboard silindris: lidah api selalu tegak & menghadap kamera
            vec2 tc = cameraPosition.xz - wc.xz;
            tc /= max(length(tc), 1e-4);
            vec3 right = vec3(tc.y, 0.0, -tc.x);
            vec3 p = wc.xyz + right * aCorner.x * aP.x * (1.0 - 0.3 * k);
            p.y += k * aP.y * pulse;
            float kk = k * k;
            p += right * (sin(t * 4.1 + s * 2.3) * 0.6 + sin(t * 7.7 + s) * 0.4) * 0.045 * kk;
            p.x += cos(t * 3.3 + s) * 0.018 * kk;
            p.z += sin(t * 2.9 + s * 1.3) * 0.018 * kk;
            vUv = vec2(aCorner.x + 0.5, k);
            vSeed = s;
            vCore = aP.w;
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
    `;
    const FLAME_FRAG = `
        uniform sampler2D uNoise;
        uniform float uTime;
        varying vec2 vUv;
        varying float vSeed;
        varying float vCore;
        void main() {
            float y = vUv.y;
            // 2 sampel noise ter-bake (bukan fbm prosedural) -> sangat ringan
            float n1 = texture2D(uNoise, vec2(vUv.x * 0.45 + vSeed * 0.37, y * 0.42 - uTime * 0.95)).r;
            float n2 = texture2D(uNoise, vec2(vUv.x * 0.9 + vSeed * 0.61, y * 0.8 - uTime * 1.7)).g;
            float cx = (vUv.x - 0.5) * 2.0 + (n1 - 0.5) * 0.9 * y;
            float w = max(pow(max(1.0 - y, 0.0), 0.75) * smoothstep(-0.05, 0.22, y), 0.001);
            float body = 1.0 - abs(cx) / w;
            // Erosi noise: ujung api pecah & terlepas seperti api sungguhan
            float m = body + (n2 - 0.5) * 0.95 - y * 0.38;
            float a = smoothstep(0.0, 0.32, m) * smoothstep(0.0, 0.1, y);
            if (a < 0.01) discard;
            float T = clamp(body * (1.05 - y * 0.9) + vCore * 0.35 + (n1 - 0.5) * 0.35, 0.0, 1.0);
            // Gradien suhu (benda hitam): merah tua -> oranye -> kuning -> putih panas
            vec3 c = mix(vec3(0.55, 0.05, 0.0), vec3(1.0, 0.28, 0.03), smoothstep(0.0, 0.35, T));
            c = mix(c, vec3(1.0, 0.62, 0.14), smoothstep(0.3, 0.65, T));
            c = mix(c, vec3(1.0, 0.92, 0.62), smoothstep(0.62, 0.95, T));
            // Semburat biru tipis di dasar inti yang paling panas
            c = mix(c, vec3(0.35, 0.45, 1.0), vCore * (1.0 - smoothstep(0.0, 0.12, y)) * clamp(body, 0.0, 1.0) * 0.4);
            gl_FragColor = vec4(c * 1.15, a * (0.5 + 0.4 * T));
        }
    `;
    const BASIC_UV_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
    const COAL_FRAG = `
        uniform sampler2D uNoise;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float r = length(p);
            if (r > 1.0) discard;
            float n = texture2D(uNoise, vUv * 1.3 + vec2(uTime * 0.02, -uTime * 0.015)).g;
            float n2 = texture2D(uNoise, vUv * 0.6 - vec2(uTime * 0.03, 0.0)).r;
            float hot = smoothstep(0.42, 0.75, n * 0.7 + n2 * 0.5) * (1.0 - smoothstep(0.3, 1.0, r));
            float pulse = 0.72 + 0.28 * sin(uTime * 2.3 + n2 * 12.0);
            vec3 c = mix(vec3(0.5, 0.05, 0.0), vec3(1.0, 0.52, 0.1), hot * pulse);
            gl_FragColor = vec4(c, hot * pulse * 0.85 + (1.0 - r) * 0.12);
        }
    `;
    const GLOW_FRAG = `
        uniform float uGlow;
        varying vec2 vUv;
        void main() {
            float r = length((vUv - 0.5) * 2.0);
            if (r > 1.0) discard;
            float a = pow(1.0 - r, 2.4) * uGlow * 0.3;
            gl_FragColor = vec4(vec3(1.0, 0.42, 0.12), a);
        }
    `;
    const SPARK_VERT = `
        attribute vec4 aS;        // sudut, radius, kecepatan, fase
        uniform float uTime;
        uniform float uViewH;
        uniform float uBase;
        varying float vA;
        varying float vHot;
        void main() {
            float life = fract(uTime * aS.z + aS.w);
            float ang = aS.x + life * 3.0 + sin(uTime * 1.3 + aS.w * 20.0) * 0.4;
            float r = aS.y * (0.4 + life * 1.4);
            vec3 p = vec3(
                cos(ang) * r + sin(uTime * 3.0 + aS.w * 31.0) * 0.05 * life,
                uBase + 0.06 + life * (0.85 + aS.y * 2.2),
                sin(ang) * r + cos(uTime * 2.6 + aS.w * 17.0) * 0.05 * life);
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            float fl = 0.65 + 0.35 * sin(uTime * 25.0 + aS.w * 60.0);
            vA = (1.0 - life) * (1.0 - life) * smoothstep(0.0, 0.05, life) * fl;
            vHot = 1.0 - life;
            gl_PointSize = max(1.0, 0.022 * (1.0 - life * 0.6) * projectionMatrix[1][1] * uViewH * 0.5 / -mv.z);
        }
    `;
    const SPARK_FRAG = `
        varying float vA;
        varying float vHot;
        void main() {
            float r = length(gl_PointCoord - 0.5) * 2.0;
            if (r > 1.0) discard;
            float a = (1.0 - r);
            vec3 c = mix(vec3(1.0, 0.25, 0.02), vec3(1.0, 0.85, 0.45), vHot);
            gl_FragColor = vec4(c * 1.6, a * a * vA);
        }
    `;
    const SMOKE_VERT = `
        attribute vec4 aS;        // sudut, radius, kecepatan, fase
        uniform float uTime;
        uniform float uViewH;
        uniform float uBase;
        varying float vA;
        varying float vLife;
        varying float vSeed;
        void main() {
            float life = fract(uTime * aS.z + aS.w);
            float ang = aS.x + uTime * 0.35;
            float r = aS.y * (0.5 + life * 2.0);
            vec3 p = vec3(
                cos(ang) * r + sin(uTime * 0.5 + aS.w * 6.0) * 0.14 * life + life * life * 0.22,
                uBase + 0.42 + life * 1.65,
                sin(ang) * r + cos(uTime * 0.4 + aS.w * 9.0) * 0.12 * life);
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            vA = smoothstep(0.0, 0.15, life) * (1.0 - life) * (1.0 - life) * 0.62;
            vLife = life;
            vSeed = aS.w;
            gl_PointSize = max(1.0, mix(0.16, 0.8, life) * projectionMatrix[1][1] * uViewH * 0.5 / -mv.z);
        }
    `;
    const SMOKE_FRAG = `
        uniform sampler2D uNoise;
        uniform float uTime;
        varying float vA;
        varying float vLife;
        varying float vSeed;
        void main() {
            vec2 pc = gl_PointCoord - 0.5;
            float d = length(pc) * 2.0;
            if (d > 1.0) discard;
            float n = texture2D(uNoise, pc * 0.35 + vec2(vSeed * 3.7, vSeed * 1.9 + uTime * 0.02)).b;
            float a = smoothstep(1.0, 0.3, d) * smoothstep(0.25, 0.7, n + 0.25 * (1.0 - d));
            vec3 c = mix(vec3(0.2, 0.19, 0.18), vec3(0.56, 0.54, 0.51), vLife);
            c += vec3(0.28, 0.09, 0.0) * pow(1.0 - vLife, 3.0);
            gl_FragColor = vec4(c, a * vA);
        }
    `;

    // RNG deterministik (mulberry32) agar tekstur noise yang di-bake selalu sama
    function rng32(seed) {
        let a = seed >>> 0;
        return function () {
            a = (a + 0x6D2B79F5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // BAKE noise fbm tileable 128x128 (R, G, B = 3 pola berbeda) SEKALI di awal -> shader hanya sampling tekstur
    let _fireNoiseTex = null;
    function getFireNoiseTex() {
        if (_fireNoiseTex) return _fireNoiseTex;
        const N = 128;
        const data = new Uint8Array(N * N * 4);
        const rnd = rng32(1337);
        const grids = {};
        const grid = (key, P) => {
            if (!grids[key]) { const g = new Float32Array(P * P); for (let i = 0; i < g.length; i++) g[i] = rnd(); grids[key] = g; }
            return grids[key];
        };
        const vnoise = (g, P, x, y) => {
            const xi = Math.floor(x), yi = Math.floor(y);
            let u = x - xi, v = y - yi;
            u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
            const x0 = xi % P, x1 = (xi + 1) % P, y0 = yi % P, y1 = (yi + 1) % P;
            const a = g[y0 * P + x0], b = g[y0 * P + x1], c = g[y1 * P + x0], d = g[y1 * P + x1];
            return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
        };
        const fbm = (ch, base, x, y) => {
            let s = 0, amp = 0.5, tot = 0;
            for (let o = 0, P = base; o < 4; o++, P *= 2) {
                s += amp * vnoise(grid(ch + ':' + P, P), P, x * P, y * P);
                tot += amp; amp *= 0.5;
            }
            return s / tot;
        };
        for (let y = 0; y < N; y++) {
            for (let x = 0; x < N; x++) {
                const u = x / N, v = y / N, i = (y * N + x) * 4;
                data[i] = Math.round(fbm('r', 4, u, v) * 255);
                data[i + 1] = Math.round(fbm('g', 8, u, v) * 255);
                data[i + 2] = Math.round(fbm('b', 3, u, v) * 255);
                data[i + 3] = 255;
            }
        }
        const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.magFilter = THREE.LinearFilter;
        tex.minFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        tex.needsUpdate = true;
        _fireNoiseTex = tex;
        return tex;
    }

    // Material api dipakai bersama semua rak -> program shader dikompilasi sekali saja (di warmup)
    function getFireMats() {
        if (FIRE_FX.mats) return FIRE_FX.mats;
        const uNoise = { value: getFireNoiseTex() };
        const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
        const flame = new THREE.ShaderMaterial(Object.assign({
            vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG,
            uniforms: { uTime: FIRE_FX.uTime, uNoise }, side: THREE.DoubleSide
        }, add));
        const coal = new THREE.ShaderMaterial(Object.assign({
            vertexShader: BASIC_UV_VERT, fragmentShader: COAL_FRAG,
            uniforms: { uTime: FIRE_FX.uTime, uNoise }, side: THREE.DoubleSide
        }, add));
        const glow = new THREE.ShaderMaterial(Object.assign({
            vertexShader: BASIC_UV_VERT, fragmentShader: GLOW_FRAG,
            uniforms: { uGlow: FIRE_FX.uGlow },
            polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
        }, add));
        const spark = new THREE.ShaderMaterial(Object.assign({
            vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG,
            uniforms: { uTime: FIRE_FX.uTime, uViewH: FIRE_FX.uViewH, uBase: FIRE_FX.uBase }
        }, add));
        const smoke = new THREE.ShaderMaterial({
            vertexShader: SMOKE_VERT, fragmentShader: SMOKE_FRAG,
            uniforms: { uTime: FIRE_FX.uTime, uViewH: FIRE_FX.uViewH, uBase: FIRE_FX.uBase, uNoise },
            transparent: true, depthWrite: false
        });
        FIRE_FX.mats = { flame, coal, glow, spark, smoke };
        return FIRE_FX.mats;
    }

    // Tekstur tali rami terpilin (3 serat melingkar) - dibuat sekali
    let _ropeMat = null;
    function getRopeMat() {
        if (_ropeMat) return _ropeMat;
        const S = 32;
        const cv = document.createElement('canvas');
        cv.width = cv.height = S;
        const ctx = cv.getContext('2d');
        const img = ctx.createImageData(S, S);
        const rnd = rng32(77);
        for (let y = 0; y < S; y++) {
            for (let x = 0; x < S; x++) {
                const u = x / S, v = y / S;
                const s = (u + v * 3) % 1;                 // 3 serat memilin sepanjang tali
                const shade = 0.52 + 0.48 * Math.sin(s * Math.PI);
                const fib = 0.9 + rnd() * 0.16;            // serat-serat halus
                const i = (y * S + x) * 4;
                img.data[i] = Math.min(255, 212 * shade * fib);
                img.data[i + 1] = Math.min(255, 178 * shade * fib);
                img.data[i + 2] = Math.min(255, 118 * shade * fib);
                img.data[i + 3] = 255;
            }
        }
        ctx.putImageData(img, 0, 0);
        const tex = new THREE.CanvasTexture(cv);
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
        _ropeMat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: tex });
        return _ropeMat;
    }

    function buildRopeTube(points, segs, radial, radius) {
        const r = radius || ROPE_R;
        const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
        const geo = new THREE.TubeGeometry(curve, segs, r, radial || 6, false);
        const len = curve.getLength();
        const uv = geo.attributes.uv;
        const twist = ROPE_TWIST * r / ROPE_R;            // pilinan sebanding tebal tali
        for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / twist);
        return geo;
    }

    // Simpul tali (half hitch) melingkari tali utama: lingkaran kecil naik/turun di sumbu vertikal
    function pushHitch(pts, cx, cz, y0, y1, turns, radius) {
        const kr = (radius || ROPE_R) * 1.9;
        const n = Math.round(8 * turns);
        for (let j = 0; j <= n; j++) {
            const th = (j / 8) * Math.PI * 2;
            pts.push(new THREE.Vector3(cx + Math.cos(th) * kr, y0 + (y1 - y0) * (j / n), cz + Math.sin(th) * kr));
        }
    }

    // Lilitan tali di palang atas (statis, dibagi semua rak) + simpul di bawah palang
    function buildBarLashGeo(tpl) {
        const R = tpl.barR + ROPE_R * 0.85;
        const cy = tpl.barCY, cz = tpl.barCZ;
        const turns = 3, pitch = ROPE_R * 2.4;
        const x0 = -pitch * turns * 0.5;
        const pts = [];
        // Ujung tali terselip di bawah lilitan pertama
        pts.push(new THREE.Vector3(x0 - 0.006, cy - R + ROPE_R * 2.2, cz + 0.012));
        for (let i = 0; i <= turns * 12; i++) {
            const ph = (i / 12) * Math.PI * 2;
            const x = x0 + (ph / (Math.PI * 2)) * pitch;
            pts.push(new THREE.Vector3(x, cy - R * Math.cos(ph), cz + R * Math.sin(ph)));
        }
        const ky = cy - R - ROPE_R * 1.4;
        pts.push(new THREE.Vector3(x0 + turns * pitch * 0.6, ky, cz + ROPE_R * 1.2));
        pushHitch(pts, 0, cz, ky - ROPE_R * 0.4, ky - ROPE_R * 3.2, 1.25);
        pts.push(new THREE.Vector3(0, ky - ROPE_R * 4.2, cz));
        tpl.knotY = ky - ROPE_R * 2.2;   // titik gantung tali utama (di dalam simpul)
        return buildRopeTube(pts, 200, 6);
    }

    // Profil kepala ikan (ruang lokal mesh: +Z moncong, X lebar, Y punggung) untuk menempatkan tali mulut-insang
    const _headProfCache = {};
    function fishHeadProfile(key, geo) {
        if (_headProfCache[key]) return _headProfCache[key];
        const p = geo && geo.attributes && geo.attributes.position;
        const slices = { g: [0.30, 0, 9, -9], c: [0.39, 0, 9, -9], m: [0.45, 0, 9, -9] };
        let zMax = 0.48;
        if (p) {
            zMax = -9;
            for (let i = 0; i < p.count; i++) {
                const x = Math.abs(p.getX(i)), y = p.getY(i), z = p.getZ(i);
                if (z > zMax) zMax = z;
                for (const k in slices) {
                    const s = slices[k];
                    if (Math.abs(z - s[0]) < 0.025) { if (x > s[1]) s[1] = x; if (y < s[2]) s[2] = y; if (y > s[3]) s[3] = y; }
                }
            }
        }
        const w = (s, d) => (s[1] > 0 ? s[1] : d);
        const yc = slices.m[3] > slices.m[2] ? (slices.m[2] + slices.m[3]) * 0.5 : 0;
        const lo = (s, d) => (s[2] < 8 ? s[2] : d);
        const prof = {
            zM: Math.min(0.5, zMax) - 0.012, yc,
            yLoG: lo(slices.g, yc - 0.08), yLoC: lo(slices.c, yc - 0.06), yLoM: lo(slices.m, yc - 0.04),
            zG: slices.g[0], wG: w(slices.g, 0.05),
            zC: slices.c[0], wC: w(slices.c, 0.035),
            zN: slices.m[0], wN: w(slices.m, 0.025)
        };
        // lebar badan di pita tengah (tanpa sirip dada / perut): untuk tali yang harus menempel di kulit
        const band = (z0, yMid, hb) => {
            let w = 0;
            if (p) for (let i = 0; i < p.count; i++) {
                if (Math.abs(p.getZ(i) - z0) < 0.02 && Math.abs(p.getY(i) - yMid) < hb) w = Math.max(w, Math.abs(p.getX(i)));
            }
            return w;
        };
        const hb = Math.max(0.01, (yc - prof.yLoG) * 0.22);
        prof.yEx = yc + (prof.yLoG - yc) * 0.35;                    // tinggi celah insang tempat tali keluar
        prof.wGb = band(prof.zG, prof.yEx, hb) || prof.wG * 0.8;
        prof.zT = prof.zG - 0.05;
        prof.wTb = band(prof.zT, prof.yEx - 0.01, hb) || prof.wGb;
        _headProfCache[key] = prof;
        return prof;
    }

    // Tali gantung (ikut berayun): turun dari simpul palang -> masuk mulut -> keluar insang -> naik di pipi -> diikat ke tali utama
    function buildHangRopeGeo(L, cordLen, prof) {
        const mY = -cordLen - L * prof.zM;
        const toP = (x, y, z) => new THREE.Vector3(L * x, mY + L * z, -L * y);
        const off = ROPE_R / L;
        const mouth = toP(0, prof.yc, prof.zM);
        const jy = mouth.y + 0.032;
        const jz = mouth.z * 0.6;
        const pts = [
            new THREE.Vector3(0, ROPE_R, 0),
            new THREE.Vector3(0, -0.02, 0),
            new THREE.Vector3(0, jy * 0.5, jz * 0.3),
            new THREE.Vector3(0, jy + 0.012, jz * 0.9),
            new THREE.Vector3(0, jy, jz),
            new THREE.Vector3(0, mouth.y + 0.008, mouth.z),
            toP(0, prof.yc, prof.zM - 0.03),                              // masuk ke mulut
            toP(prof.wG * 0.45, prof.yc, (prof.zM + prof.zG) * 0.5),      // di dalam kepala
            toP(prof.wG * 0.85, prof.yc, prof.zG + 0.012),
            toP(prof.wG + off * 1.1, prof.yc, prof.zG),                   // keluar lewat insang
            toP(prof.wC + off * 1.25, prof.yc, prof.zC),                  // menyusuri pipi
            toP(prof.wN + off * 1.5, prof.yc, prof.zN),
            new THREE.Vector3(ROPE_R * 2.2, jy - 0.006, jz)
        ];
        pushHitch(pts, 0, jz, jy - 0.004, jy + 0.006, 1.25);               // simpul pengikat di tali utama
        pts.push(new THREE.Vector3(0, jy + 0.009, jz));
        return { geo: buildRopeTube(pts, 150, 5), mY };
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
    const fireGlowGeo = new THREE.PlaneGeometry(2.8, 2.8);
    fireGlowGeo.rotateX(-Math.PI / 2);
    const coalGeo = new THREE.PlaneGeometry(0.5, 0.5);
    coalGeo.rotateX(-Math.PI / 2);

    // Normalisasi nilai noise fbm (terkumpul di ~0.2..0.8) ke 0..1 — dipakai IDENTIK di CPU (bake partikel) & GPU (shader rak)
    const DIS_NOISE_LO = 0.22, DIS_NOISE_HI = 0.78;
    const DIS_SPAN = 0.22;           // lebar "pita bara" yang sedang terbakar habis
    const DIS_DUR = 2.6;             // durasi rak memudar jadi partikel (detik)
    const DUST_N = 2600;             // jumlah partikel debu/bara yang di-bake dari permukaan rak

    // Sampling noise ter-bake di CPU (bilinear + repeat, sama persis dengan texture2D di GPU)
    function sampleNoiseR(u, v) {
        const tex = getFireNoiseTex();
        const N = tex.image.width, d = tex.image.data;
        let x = u * N - 0.5, y = v * N - 0.5;
        x = ((x % N) + N) % N; y = ((y % N) + N) % N;
        const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
        const x1 = (x0 + 1) % N, y1 = (y0 + 1) % N;
        const g = (xx, yy) => d[(yy * N + xx) * 4] / 255;
        const a = g(x0, y0) + (g(x1, y0) - g(x0, y0)) * fx;
        const b = g(x0, y1) + (g(x1, y1) - g(x0, y1)) * fx;
        return a + (b - a) * fy;
    }
    function disNoiseAt(px, py, pz) {
        const n = sampleNoiseR(px * 1.7 + pz * 1.3, py * 1.9);
        return Math.min(1, Math.max(0, (n - DIS_NOISE_LO) / (DIS_NOISE_HI - DIS_NOISE_LO)));
    }

    // Satu fungsi shader bersama (string identik) -> semua rak berbagi program yang sama, dikompilasi sekali saja.
    // Cahaya api palsu di-"burn" ke shader rak (tanpa PointLight): kayu dekat api berpendar hangat & berkedip.
    // Varian dissolve: rak terbakar habis mengikuti noise 3D dengan tepi bara menyala.
    function rackShaderHook(sh) {
        const ud = this.userData;
        sh.uniforms.uFireGlow = FIRE_FX.uGlow;
        sh.uniforms.uFirePos = { value: ud.firePos };
        sh.uniforms.uFireK = { value: ud.fireK };
        let vHead = 'uniform vec3 uFirePos;\nuniform float uFireK;\nvarying float vFireLit;\n';
        let fHead = 'uniform float uFireGlow;\nvarying float vFireLit;\n';
        let vBody = `#include <begin_vertex>
                    vec3 fdv = uFirePos - transformed;
                    float fdl = length(fdv);
                    float fdm = fdl * uFireK;
                    vFireLit = (0.35 + 0.65 * max(dot(normalize(objectNormal), fdv / max(fdl, 1e-5)), 0.0)) / (1.0 + fdm * fdm * 7.0);`;
        let fEmis = `#include <emissivemap_fragment>
                    totalEmissiveRadiance += vec3(1.0, 0.42, 0.12) * uFireGlow * vFireLit * diffuseColor.rgb * 2.0;`;
        let fClip = '#include <clipping_planes_fragment>';
        if (ud.uDis) {
            sh.uniforms.uDis = ud.uDis;
            sh.uniforms.uNoise = { value: getFireNoiseTex() };
            vHead += 'varying vec3 vDisP;\n';
            vBody += '\nvDisP = transformed;';
            fHead += 'uniform float uDis;\nuniform sampler2D uNoise;\nvarying vec3 vDisP;\nfloat gDisEdge = 0.0;\n';
            fClip += `
                    float dnn = clamp((texture2D(uNoise, vec2(vDisP.x * 1.7 + vDisP.z * 1.3, vDisP.y * 1.9)).r - ${DIS_NOISE_LO.toFixed(2)}) / ${(DIS_NOISE_HI - DIS_NOISE_LO).toFixed(2)}, 0.0, 1.0);
                    float dth = uDis * (1.0 + ${DIS_SPAN.toFixed(2)}) - 0.001;
                    if (dnn < dth) discard;
                    gDisEdge = (1.0 - smoothstep(0.0, 0.08, dnn - dth)) * step(0.0005, uDis);`;
            fEmis += '\ntotalEmissiveRadiance += vec3(1.0, 0.45, 0.1) * gDisEdge * 3.0;\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.03, 0.02), gDisEdge * 0.7);';
        }
        sh.vertexShader = vHead + sh.vertexShader.replace('#include <begin_vertex>', vBody);
        sh.fragmentShader = fHead + sh.fragmentShader
            .replace('#include <clipping_planes_fragment>', fClip)
            .replace('#include <emissivemap_fragment>', fEmis);
    }
    const rackKeyBase = () => 'woodcook-firelit';
    const rackKeyDis = () => 'woodcook-firelit-dis';

    function bakeFireLitIntoRack(root, fireWrapPos) {
        root.traverse((o) => {
            if (!o.isMesh || !o.material || o.material.userData.fireLit) return;
            const mat = o.material;
            const inv = new THREE.Matrix4().copy(o.matrixWorld).invert();
            mat.userData.fireLit = true;
            mat.userData.firePos = fireWrapPos.clone().applyMatrix4(inv);
            mat.userData.fireK = o.matrixWorld.getMaxScaleOnAxis();
            mat.onBeforeCompile = rackShaderHook;
            mat.customProgramCacheKey = rackKeyBase;
            mat.needsUpdate = true;
        });
    }

    // Material rak varian dissolve (per rak yang sedang memudar). Fungsi & kunci program sama -> tanpa kompilasi ulang.
    function makeRackDissolveMat(base) {
        const m = base.clone();
        m.userData = { fireLit: true, firePos: base.userData.firePos, fireK: base.userData.fireK, uDis: { value: 0 } };
        m.onBeforeCompile = rackShaderHook;
        m.customProgramCacheKey = rackKeyDis;
        return m;
    }

    const DUST_VERT = `
        attribute float aN;
        attribute vec3 aCol;
        attribute vec3 aRnd;
        uniform float uDis;
        uniform float uViewH;
        uniform float uScale;
        varying float vLife;
        varying vec3 vCol;
        void main() {
            float t = (uDis * (1.0 + ${DIS_SPAN.toFixed(2)}) - aN) / ${DIS_SPAN.toFixed(2)};
            if (t <= 0.0 || t >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
            float ang = aRnd.x * 6.2832 + t * 3.0;
            vec3 off = vec3(cos(ang) * 0.12 * t, (0.06 + aRnd.y * 0.5) * t + 0.35 * t * t, sin(ang) * 0.12 * t) + vec3(aRnd.z - 0.5, 0.0, aRnd.x - 0.5) * 0.18 * t;
            vec4 mv = modelViewMatrix * vec4(position + off / uScale, 1.0);
            gl_Position = projectionMatrix * mv;
            vLife = t;
            vCol = aCol;
            gl_PointSize = max(1.0, mix(0.03, 0.012, t) * projectionMatrix[1][1] * uViewH * 0.5 / -mv.z);
        }
    `;
    const DUST_FRAG = `
        varying float vLife;
        varying vec3 vCol;
        void main() {
            float r = length(gl_PointCoord - 0.5) * 2.0;
            if (r > 1.0) discard;
            vec3 ember = vec3(1.0, 0.55, 0.15) * 1.7;
            vec3 c = mix(ember, vCol, smoothstep(0.05, 0.4, vLife));
            c = mix(c, vec3(0.42, 0.4, 0.38), smoothstep(0.55, 1.0, vLife));
            gl_FragColor = vec4(c, (1.0 - r * r) * (1.0 - vLife) * 0.95);
        }
    `;
    let _dustMatBase = null;
    function makeDustMat(uDis, scale) {
        if (!_dustMatBase) {
            _dustMatBase = new THREE.ShaderMaterial({
                vertexShader: DUST_VERT, fragmentShader: DUST_FRAG,
                uniforms: { uDis: { value: 0 }, uViewH: FIRE_FX.uViewH, uScale: { value: 1 } },
                transparent: true, depthWrite: false
            });
        }
        const m = _dustMatBase.clone();
        m.uniforms.uDis = uDis;
        m.uniforms.uViewH = FIRE_FX.uViewH;
        m.uniforms.uScale = { value: scale };
        return m;
    }

    // BAKE partikel debu rak SEKALI: titik di permukaan mesh nyata + warna tekstur kayu + nilai noise dissolve-nya.
    // Hasilnya satu geometri Points dibagi semua rak -> efek memudar mengikuti bentuk 3D tanpa hitungan CPU per frame.
    function bakeRackDust(mesh) {
        const geo = mesh.geometry;
        const pos = geo.attributes.position, uv = geo.attributes.uv;
        if (!pos) return null;
        let px = null, PW = 64, PH = 64;
        const img = mesh.material && mesh.material.map && mesh.material.map.image;
        if (img && uv) {
            try {
                const cv = document.createElement('canvas');
                cv.width = PW; cv.height = PH;
                const ctx = cv.getContext('2d');
                ctx.drawImage(img, 0, 0, PW, PH);
                px = ctx.getImageData(0, 0, PW, PH).data;
            } catch (_) { px = null; }
        }
        const rnd = rng32(911);
        const P = new Float32Array(DUST_N * 3), C = new Float32Array(DUST_N * 3), N = new Float32Array(DUST_N), R = new Float32Array(DUST_N * 3);
        for (let i = 0; i < DUST_N; i++) {
            const vi = Math.floor(rnd() * pos.count);
            const x = pos.getX(vi), y = pos.getY(vi), z = pos.getZ(vi);
            P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
            N[i] = disNoiseAt(x, y, z);
            let r = 0.36, g = 0.24, b = 0.16;
            if (px) {
                const u = uv.getX(vi), v = uv.getY(vi);
                const tx = Math.min(PW - 1, Math.max(0, Math.floor((u - Math.floor(u)) * PW)));
                const ty = Math.min(PH - 1, Math.max(0, Math.floor((v - Math.floor(v)) * PH)));
                const k = (ty * PW + tx) * 4;
                // tekstur sRGB -> linear kira-kira
                r = Math.pow(px[k] / 255, 2.2); g = Math.pow(px[k + 1] / 255, 2.2); b = Math.pow(px[k + 2] / 255, 2.2);
            }
            C[i * 3] = r; C[i * 3 + 1] = g; C[i * 3 + 2] = b;
            R[i * 3] = rnd(); R[i * 3 + 1] = rnd(); R[i * 3 + 2] = rnd();
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(P, 3));
        g.setAttribute('aCol', new THREE.BufferAttribute(C, 3));
        g.setAttribute('aN', new THREE.BufferAttribute(N, 1));
        g.setAttribute('aRnd', new THREE.BufferAttribute(R, 3));
        return g;
    }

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
                if (window.PandoraKTX2) PandoraKTX2.attach(loader);
                this._loader = loader;
            }
            return this._loader || null;
        },

        preload() {
            if (this.template) return Promise.resolve(this.template);
            // Satu muatan untuk semua rak (lokal & pemain lain): promise yang sama dipakai bersama.
            // Bila gagal, jangan coba ulang tiap event jaringan (bisa membuat game tersendat): tunggu jeda dulu.
            if (this.loading) return this.loading;
            if (this._failUntil && performance.now() < this._failUntil) return Promise.resolve(null);
            const loader = this.getLoader();
            if (!loader) return Promise.resolve(null);
            const prefix = (typeof window.PANDORA_ASSET_PREFIX === 'string') ? window.PANDORA_ASSET_PREFIX : '';
            const url = prefix + COOK_MODEL_URL;
            this.loading = (async () => {
                try {
                    // Pakai PandoraAssetCache / fetch + loader.parse agar aset terenkripsi (vault.js) di hasil build bisa dimuat
                    if (window.MeshoptDecoder && window.MeshoptDecoder.ready) await window.MeshoptDecoder.ready;
                    let buffer;
                    if (window.PandoraAssetCache && PandoraAssetCache.getAssetBuffer) {
                        buffer = await PandoraAssetCache.getAssetBuffer(url);
                    } else {
                        const resp = await fetch(url);
                        if (!resp.ok) throw new Error('HTTP ' + resp.status);
                        buffer = await resp.arrayBuffer();
                    }
                    const gltf = await new Promise((res, rej) => loader.parse(buffer, '', res, rej));
                    const root = gltf.scene || (gltf.scenes && gltf.scenes[0]);
                    if (!root) return null;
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

                    // Putar 90° jika palang memanjang di sumbu Z agar palang menghadap melintang di depan pemain
                    const rotBaseY = size.z > size.x ? Math.PI / 2 : 0;
                    const cs = Math.cos(rotBaseY), sn = Math.sin(rotBaseY);

                    // Ukur geometri nyata (ruang lokal setelah rotBaseY, palang memanjang di sumbu X):
                    // penampang palang atas di tengah (pusat & jari-jari) dan puncak tumpukan kayu bawah
                    const H = COOK_TARGET_H;
                    let bYmin = 9, bYmax = -9, bZmin = 9, bZmax = -9, bN = 0, foundBot = -1;
                    const v = new THREE.Vector3();
                    root.traverse((o) => {
                        if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
                        const pos = o.geometry.attributes.position;
                        for (let i = 0; i < pos.count; i++) {
                            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
                            const lx = v.x * cs + v.z * sn;
                            const lz = -v.x * sn + v.z * cs;
                            if (Math.abs(lx) < 0.02 && v.y > H * 0.62 && v.y < H * 0.97 && Math.abs(lz) < 0.12) {
                                bN++;
                                if (v.y < bYmin) bYmin = v.y; if (v.y > bYmax) bYmax = v.y;
                                if (lz < bZmin) bZmin = lz; if (lz > bZmax) bZmax = lz;
                            } else if (Math.abs(lx) < 0.09 && Math.abs(lz) < 0.09 && v.y < H * 0.36 && v.y > foundBot) {
                                foundBot = v.y;
                            }
                        }
                    });
                    let barCY = H * 0.86, barCZ = 0, barR = 0.035;
                    if (bN > 8) {
                        barCY = (bYmin + bYmax) * 0.5;
                        barCZ = (bZmin + bZmax) * 0.5;
                        barR = ((bYmax - bYmin) + (bZmax - bZmin)) * 0.25 * 0.94;   // rata-rata, sedikit masuk tonjolan kulit kayu
                    }
                    const fireBaseY = foundBot > 0 ? Math.min(foundBot * 0.8, H * 0.22) : H * 0.12;

                    // Burn cahaya api palsu ke material rak (pusat api di tengah tumpukan kayu)
                    bakeFireLitIntoRack(root, new THREE.Vector3(0, fireBaseY + 0.12, 0));

                    // Footprint kolisi presisi (setengah lebar & kedalaman dalam ruang lokal setelah rotBaseY)
                    const halfW = (rotBaseY ? size.z : size.x) * scale * 0.46;
                    const halfD = (rotBaseY ? size.x : size.z) * scale * 0.46;
                    // Panjang palang atas yang bisa dipakai menggantung ikan (di antara kaki rak)
                    let spanMin = 0, spanMax = 0;
                    root.traverse((o) => {
                        if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
                        const pos = o.geometry.attributes.position;
                        for (let i = 0; i < pos.count; i++) {
                            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
                            const lx = v.x * cs + v.z * sn;
                            const lz = -v.x * sn + v.z * cs;
                            if (Math.abs(v.y - barCY) < barR * 1.4 && Math.abs(lz - barCZ) < barR * 1.4) {
                                if (lx < spanMin) spanMin = lx; if (lx > spanMax) spanMax = lx;
                            }
                        }
                    });
                    const spanHalf = Math.max(0.2, Math.min(-spanMin, spanMax));
                    const step = THREE.MathUtils.clamp(spanHalf * 0.62 / 2, 0.085, 0.16);
                    const tpl = { wrap, barCY, barCZ, barR, topBarY: barCY - barR, fireBaseY, rotBaseY, height: H, halfW, halfD, spanHalf };
                    // urutan isi: tengah dulu, lalu bergantian kiri-kanan (tali makin banyak berjejer)
                    tpl.slotX = [0, -step, step, -step * 2, step * 2];
                    tpl.lashGeo = buildBarLashGeo(tpl);
                    // Bake partikel debu (bentuk 3D rak) & material dissolve dasar sekali saja
                    root.traverse((o) => {
                        if (o.isMesh && !tpl.rackMesh && o.material && o.material.userData.fireLit) {
                            tpl.rackMesh = o;
                            tpl.dustGeo = bakeRackDust(o);
                            tpl.dustScale = o.matrixWorld.getMaxScaleOnAxis();
                        }
                    });
                    FIRE_FX.uBase.value = fireBaseY;
                    this.template = tpl;
                    return this.template;
                } catch (err) {
                    console.warn('[FishCook] Gagal memuat wood-cook.glb:', err);
                    this.loading = null;
                    this._failUntil = performance.now() + 8000;
                    return null;
                }
            })();
            return this.loading;
        },

        // Cek apakah lokasi (x, z) benar-benar kering dan cukup jauh dari sungai / air
        isWetAt(px, pz) {
            const F = window.PandoraFishing;
            const TP = window.TerraPaint;
            if (F && F.waterInfo) {
                const wi = F.waterInfo(px, pz);
                if (wi && wi.depth > 0.03) return true;
            }
            if (TP && TP.ready && TP.waterDepthAt && TP.waterDepthAt(px, pz) > 0.03) return true;
            if (typeof isWaterAtWorld === 'function' && isWaterAtWorld(px, pz)) {
                const wl = typeof getWaterCurrentLevel === 'function' ? getWaterCurrentLevel() : 0;
                const gy = typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(px, pz) : 0;
                if (wl - gy > 0.03) return true;
            }
            return false;
        },

        isDrySpot(x, z) {
            if (this.isWetAt(x, z)) return false;
            for (const rad of [COOK_WATER_CLEAR * 0.5, COOK_WATER_CLEAR]) {
                for (let i = 0; i < 8; i++) {
                    const a = (i / 8) * Math.PI * 2;
                    if (this.isWetAt(x + Math.cos(a) * rad, z + Math.sin(a) * rad)) return false;
                }
            }
            return true;
        },

        // Api unggun: 5 draw call, geometri mungil per rak (seed acak), material & noise ter-bake dibagi bersama.
        // Tidak ada perhitungan per frame di CPU selain satu angka waktu.
        buildFire(fireBaseY) {
            const M = getFireMats();
            const group = new THREE.Group();
            group.name = 'CookCampfireFX';
            group.rotation.y = Math.random() * Math.PI * 2;
            const noRay = () => {};
            const geos = [];

            // 1. Pendar hangat di tanah (cahaya api yang di-bake, pengganti PointLight)
            const glow = new THREE.Mesh(fireGlowGeo, M.glow);
            glow.position.y = 0.03;
            glow.renderOrder = 3;
            glow.raycast = noRay;
            group.add(glow);

            // 2. Hamparan bara membara di sela tumpukan kayu
            const coal = new THREE.Mesh(coalGeo, M.coal);
            coal.position.y = fireBaseY + 0.02;
            coal.renderOrder = 12;
            coal.raycast = noRay;
            group.add(coal);

            // 3. Lidah-lidah api billboard (satu geometri, satu draw call)
            const tongues = [];
            const nOuter = 6;
            for (let i = 0; i < nOuter; i++) {
                const a = (i / nOuter) * Math.PI * 2 + Math.random() * 0.5;
                const r = 0.05 + Math.random() * 0.07;
                tongues.push([Math.cos(a) * r, Math.sin(a) * r, 0.15 + Math.random() * 0.07, 0.26 + Math.random() * 0.16, 0]);
            }
            tongues.push([0, 0, 0.24, 0.40, 0.6]);           // api utama tinggi di tengah
            tongues.push([0.02, -0.015, 0.22, 0.24, 1.0]);   // inti panas
            tongues.push([-0.025, 0.02, 0.2, 0.2, 1.0]);
            const rows = 4, nT = tongues.length;
            const pos = new Float32Array(nT * rows * 2 * 3);
            const cor = new Float32Array(nT * rows * 2 * 2);
            const par = new Float32Array(nT * rows * 2 * 4);
            const idx = [];
            tongues.forEach((tg, ti) => {
                const seed = Math.random() * 40;
                for (let r = 0; r < rows; r++) {
                    for (let c = 0; c < 2; c++) {
                        const vi = ti * rows * 2 + r * 2 + c;
                        pos.set([tg[0], fireBaseY - 0.02, tg[1]], vi * 3);
                        cor.set([c - 0.5, r / (rows - 1)], vi * 2);
                        par.set([tg[2], tg[3], seed, tg[4]], vi * 4);
                    }
                }
                const b = ti * rows * 2;
                for (let r = 0; r < rows - 1; r++) {
                    const a0 = b + r * 2, a1 = a0 + 1, b0 = a0 + 2, b1 = a0 + 3;
                    idx.push(a0, a1, b1, a0, b1, b0);
                }
            });
            const flameGeo = new THREE.BufferGeometry();
            flameGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
            flameGeo.setAttribute('aCorner', new THREE.BufferAttribute(cor, 2));
            flameGeo.setAttribute('aP', new THREE.BufferAttribute(par, 4));
            flameGeo.setIndex(idx);
            const flames = new THREE.Mesh(flameGeo, M.flame);
            flames.frustumCulled = false;
            flames.renderOrder = 14;
            flames.raycast = noRay;
            group.add(flames);
            geos.push(flameGeo);

            // 4 & 5. Percikan bara & asap: animasi penuh di vertex shader (atribut statis, tanpa upload buffer per frame)
            const mkPoints = (n, mat, rMin, rMax, sMin, sMax, order) => {
                const g = new THREE.BufferGeometry();
                g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
                const s = new Float32Array(n * 4);
                for (let i = 0; i < n; i++) {
                    s[i * 4] = Math.random() * Math.PI * 2;
                    s[i * 4 + 1] = rMin + Math.random() * (rMax - rMin);
                    s[i * 4 + 2] = sMin + Math.random() * (sMax - sMin);
                    s[i * 4 + 3] = Math.random();
                }
                g.setAttribute('aS', new THREE.BufferAttribute(s, 4));
                const p = new THREE.Points(g, mat);
                p.frustumCulled = false;
                p.renderOrder = order;
                p.raycast = noRay;
                group.add(p);
                geos.push(g);
                return p;
            };
            mkPoints(12, M.smoke, 0.03, 0.1, 0.16, 0.26, 13);
            mkPoints(28, M.spark, 0.02, 0.12, 0.4, 0.95, 15);

            return { group, geos, seed: Math.random() * 40 };
        },

        // ---------- Ikan di slot tungku (maks COOK_SLOTS, berjejer di palang) ----------
        fishes(c) { return c && c.slots ? c.slots.filter(Boolean) : []; },
        liveFishes(c) { return this.fishes(c).filter(f => !f.taken); },
        freeSlot(c) {
            if (!c || !c.slots) return -1;
            for (let i = 0; i < COOK_SLOTS; i++) if (!c.slots[i]) return i;
            return -1;
        },

        attachFish(camp, sp, cm, kg, done, slot) {
            const F = window.PandoraFishing;
            if (!F || !F.buildCatchMesh) return null;
            if (slot == null || slot < 0 || slot >= COOK_SLOTS) slot = this.freeSlot(camp);
            if (slot < 0) return null;
            // Slot dipakai ulang: ikan lama dibuang dulu
            if (camp.slots[slot]) this.disposeFish(camp, camp.slots[slot]);
            const k = speciesIndex(sp);
            const mesh = F.buildCatchMesh(k >= 0 ? k : null, sp);
            mesh.name = 'CookHangingFish';
            mesh.castShadow = true;
            mesh.raycast = () => {};
            // Kloning material agar warna matang / gosong per ikan tidak memengaruhi ikan lain
            if (mesh.material && mesh.material.clone) {
                mesh.material = mesh.material.clone();
                if (mesh.material.emissive) mesh.material.emissive.setHex(0x1a0800);
            }
            const L = THREE.MathUtils.clamp((+cm || 35) / 100, 0.16, 0.62);
            mesh.scale.setScalar(L);

            const tpl = camp.tpl;
            const sx = (tpl.slotX && tpl.slotX[slot]) || 0;
            const pivotY = tpl.knotY;
            const fireTopY = camp.fireBaseY + FLAME_TOP;
            const avail = Math.max(0.28, pivotY - fireTopY);
            // Panjang tali menyesuaikan panjang ikan agar ekor ikan tepat di atas lidah api (tidak menembus kayu bawah)
            const cordLen = THREE.MathUtils.clamp(avail - L * 1.05, 0.07, 0.3);

            // Lilitan tali + simpul di palang untuk slot ini (geometri dibagi semua rak)
            const lash = new THREE.Mesh(tpl.lashGeo, getRopeMat());
            lash.name = 'CookBarLash';
            lash.receiveShadow = true;
            lash.raycast = () => {};
            lash.position.x = sx;
            camp.group.add(lash);

            // Pivot ayunan tepat di simpul bawah palang (lilitan di palang statis, tali gantung + ikan berayun)
            const pivot = new THREE.Group();
            pivot.position.set(sx, pivotY, tpl.barCZ);

            const prof = fishHeadProfile(F.catchMeshKey ? F.catchMeshKey(k >= 0 ? k : null, sp) : sp, mesh.geometry);
            const hang = buildHangRopeGeo(L, cordLen, prof);
            const rope = new THREE.Mesh(hang.geo, getRopeMat());
            rope.name = 'CookFishRope';
            rope.frustumCulled = false;
            rope.receiveShadow = true;
            rope.raycast = () => {};
            pivot.add(rope);

            // Ikan menggantung vertikal: sumbu +Z mesh adalah moncong/kepala, jadi rotX = -PI/2 mengarahkan moncong lurus ke atas
            mesh.rotation.set(-Math.PI / 2, 0, 0);
            mesh.position.set(0, hang.mY, 0);
            pivot.add(mesh);

            camp.group.add(pivot);
            const kgv = +kg > 0 ? +kg : Math.max(0.05, Math.pow(L, 3) * 12);
            const fi = { slot, pivot, mesh, rope, lash, sp, cm, kg: kgv, L, done: Math.max(0, +done || 0), swayPh: Math.random() * 6, lastShade: -1, taken: false, claimedBy: null };
            camp.slots[slot] = fi;
            this.shadeFish(fi, true);
            return fi;
        },

        disposeFish(camp, fi) {
            if (!fi) return;
            if (camp && camp.slots && camp.slots[fi.slot] === fi) camp.slots[fi.slot] = null;
            if (fi.pivot && fi.pivot.parent) fi.pivot.parent.remove(fi.pivot);
            if (fi.lash && fi.lash.parent) fi.lash.parent.remove(fi.lash);
            if (fi.mesh) {
                if (fi.mesh.parent) fi.mesh.parent.remove(fi.mesh);
                if (fi.mesh.geometry) fi.mesh.geometry.dispose();
                if (fi.mesh.material && fi.mesh.material.dispose) fi.mesh.material.dispose();
            }
            if (fi.rope) fi.rope.geometry.dispose();
            fi.mesh = null;
        },

        // Ikan keluar dari tungku (dimakan / disimpan). Tungku kosong memudar; masih ada ikan = tetap menyala.
        releaseFish(c, fi, delay) {
            if (!c || !fi) return;
            const grabbed = this.eatOfFish(fi);
            if (grabbed && grabbed.grabbed) {
                // mesh sedang di tangan pemain: hanya tali & lilitan yang dilepas, mesh diurus animasi makan
                if (c.slots[fi.slot] === fi) c.slots[fi.slot] = null;
                if (fi.pivot && fi.pivot.parent) fi.pivot.parent.remove(fi.pivot);
                if (fi.lash && fi.lash.parent) fi.lash.parent.remove(fi.lash);
                if (fi.rope) fi.rope.geometry.dispose();
            } else {
                this.disposeFish(c, fi);
            }
            if (!this.fishes(c).length && this.camps.indexOf(c) >= 0) this.startDissolve(c, delay);
        },

        // animasi makan (lokal / pemain lain) yang sedang memakai ikan ini
        eatOfFish(fi) {
            if (!fi) return null;
            if (this.eat && this.eat.fish === fi) return this.eat;
            if (this.remoteEats.size) for (const e of this.remoteEats.values()) if (e.fish === fi) return e;
            return null;
        },

        // daftar ikan dari jaringan: [[slot, sp, cm, kg, ck], ...]
        applyFishList(c, list) {
            if (!Array.isArray(list)) return;
            for (const it of list) {
                if (!Array.isArray(it) || !FISH_SPECIES_INFO[it[1]]) continue;
                const sl = +it[0] | 0;
                if (sl < 0 || sl >= COOK_SLOTS) continue;
                const ex = c.slots[sl];
                if (ex && ex.sp === it[1]) { if (!ex.taken && isFinite(+it[4])) ex.doneNet = +it[4]; continue; }
                if (ex && this.eatOfFish(ex)) continue;
                this.attachFish(c, it[1], +it[2] || 35, +it[3] || 0, +it[4] || 0, sl);
            }
        },

        // ---------- Tingkat kematangan ----------
        doneState(d) {
            if (d < COOK_RAW) return { key: 'raw', label: 'Mentah' };
            if (d < COOK_DONE) return { key: 'half', label: 'Setengah matang' };
            if (d <= COOK_PERFECT_END) return { key: 'done', label: 'Matang' };
            if (d < COOK_BURNT) return { key: 'over', label: 'Hampir gosong' };
            return { key: 'burnt', label: 'Gosong' };
        },

        // Warna daging: mentah (asli) -> keemasan matang -> cokelat gelap -> hitam gosong (tint warna vertex, tanpa shader baru)
        shadeFish(fi, force) {
            const m = fi.mesh && fi.mesh.material;
            if (!m || !m.color) return;
            const d = fi.done;
            const q = Math.round(d * 60);
            if (!force && q === fi.lastShade) return;
            fi.lastShade = q;
            this.tintColor(m.color, d);
            if (m.roughness !== undefined) m.roughness = Math.min(1, 0.45 + Math.min(1, d) * 0.4);
        },

        // warna daging menurut tingkat kematangan d (dipakai rak, ikan bakar di tas & ikan bakar yang dibuang)
        tintColor(c, d) {
            if (d <= COOK_DONE) {
                const k = Math.min(1, d / COOK_DONE);
                c.setRGB(1 - k * 0.1, 1 - k * 0.36, 1 - k * 0.6);           // putih -> keemasan (0.9, 0.64, 0.4)
            } else if (d <= COOK_PERFECT_END) {
                const k = (d - COOK_DONE) / (COOK_PERFECT_END - COOK_DONE);
                c.setRGB(0.9 - k * 0.2, 0.64 - k * 0.2, 0.4 - k * 0.16);   // keemasan -> cokelat panggang
            } else {
                const k = Math.min(1, (d - COOK_PERFECT_END) / (COOK_BURNT - COOK_PERFECT_END));
                c.setRGB(0.7 - k * 0.58, 0.44 - k * 0.36, 0.24 - k * 0.18); // cokelat -> hitam gosong
            }
        },

        // ---------- Ikan bakar di tas: { sp, cm, kg, ck } (ck = tingkat kematangan saat diambil dari rak) ----------
        cookedState(it) { return this.doneState(+(it && it.ck) || 0); },
        cookedHp(it) { return this.eatValue({ done: +(it && it.ck) || 0, kg: +(it && it.kg) || 0.2 }); },

        // mesh ikan bakar baru (material sendiri, warna sesuai kematangan)
        makeCookedMesh(sp, cm, ck) {
            const F = window.PandoraFishing;
            if (!F || !F.buildCatchMesh) return null;
            const k = speciesIndex(sp);
            const mesh = F.buildCatchMesh(k >= 0 ? k : null, sp);
            mesh.castShadow = true;
            mesh.raycast = () => {};
            if (mesh.material && mesh.material.clone) {
                mesh.material = mesh.material.clone();
                if (mesh.material.emissive) mesh.material.emissive.setHex(0x1a0800);
                if (mesh.material.color) this.tintColor(mesh.material.color, +ck || 0);
                if (mesh.material.roughness !== undefined) mesh.material.roughness = Math.min(1, 0.45 + Math.min(1, +ck || 0) * 0.4);
            }
            return mesh;
        },

        // Tombol G (PC) / ketuk "Simpan" (mobile): ambil ikan paling matang dari tungku terdekat ke tas
        tryStore() {
            if (typeof isPlayMode === 'undefined' || !isPlayMode) return false;
            if (this.eat || this.storeReq) return true;
            const pick = this.nearestEdible();
            if (!pick) return false;
            this.storeFish(pick.c, pick.fi);
            return true;
        },

        storeFish(c, fi) {
            if (!c || !fi || fi.taken || c.dissolving || this.eat || this.storeReq) return false;
            if (fi.done < COOK_RAW) return false;
            const F = window.PandoraFishing, B = window.PandoraFishBag;
            if (!B) return false;
            if (B.items().length >= FISH_BAG_CAPACITY) {
                if (F && F.warnBagFull) F.warnBagFull();
                return false;
            }
            fi.taken = true;
            const ck = +fi.done.toFixed(2);
            if (isOnline()) {
                // wasit yang sama dengan makan: satu ikan tidak bisa diambil / dimakan dua pemain sekaligus
                const me = PandoraNet.myId, auth = this.eatAuthority(c);
                if (auth !== me) {
                    this.storeReq = { camp: c, fish: fi, at: performance.now(), ck };
                    PandoraNet.sendEvent('fceatreq', { cid: c.id, sl: fi.slot, ck, store: 1, st: window.currentStageId || null }, auth);
                    return true;
                }
                fi.claimedBy = me;
                PandoraNet.sendEvent('fceat', { cid: c.id, sl: fi.slot, eid: me, ck, store: 1, st: window.currentStageId || null });
            }
            this.doStore(c, fi, ck);
            return true;
        },

        doStore(c, fi, ck) {
            this.storeReq = null;
            const B = window.PandoraFishBag, F = window.PandoraFishing;
            if (!fi || !B) return;
            const cm = Math.round(+fi.cm || fi.L * 100 || 30);
            if (!B.addCooked(fi.sp, cm, fi.kg, ck)) {
                fi.taken = false;
                if (F && F.warnBagFull) F.warnBagFull();
                return;
            }
            this.releaseFish(c, fi, 0.25);
            if (F) {
                F.saveCreel();
                if (F.updateCreelBadge) F.updateCreelBadge();
                F.sound('catch', 0.6);
            }
            this.flashPanel(fi.slot, 'store');
            if (navigator.vibrate) navigator.vibrate(12);
        },

        // Makan ikan bakar dari tas: ikan langsung muncul di tangan kanan, lalu animasi gigit yang sama dengan di rak
        eatFromBag(item) {
            const w = window.wolfCharacter, F = window.PandoraFishing, B = window.PandoraFishBag;
            if (!item || item.ck == null || !w || !w.root || w.isDead || !B) return false;
            if (typeof isPlayMode === 'undefined' || !isPlayMode) return false;
            if (this.eat || (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead)) return false;
            if (F && F.busy) {
                if (F.toast) F.toast('Kail sedang di air', 'Gulung kail dulu sebelum makan', 'warn');
                return false;
            }
            if (F && F.state && F.state !== 'none' && F.unequip) F.unequip(true);
            const rig = window.PandoraFishingRig;
            if (!rig || !rig.bind(w)) return false;
            const e = this.newBagEat(w, rig, item, true);
            if (!e) return false;
            e.bagItem = item;
            this.eat = e;
            const items = B.items();
            const idx = items.indexOf(item);
            if (idx >= 0) items.splice(idx, 1);
            if (F) { F.saveCreel(); if (F.updateCreelBadge) F.updateCreelBadge(); }
            this.fxSound(e, 0.3);
            if (isOnline()) {
                PandoraNet.sendEvent('fcbag', { sp: item.sp, cm: Math.round(+item.cm || 30), kg: +(+item.kg || 0.2).toFixed(3), ck: +item.ck || 0, st: window.currentStageId || null });
            }
            return true;
        },

        eatValue(fi) {
            const d = fi.done;
            let mul = 1;
            if (d < COOK_DONE) mul = 0.55;
            else if (d > COOK_PERFECT_END) mul = THREE.MathUtils.lerp(1, 0.3, Math.min(1, (d - COOK_PERFECT_END) / (COOK_BURNT - COOK_PERFECT_END)));
            // HP sesuai bobot ikan: 10 HP dasar + 18 HP per kg (maks 65)
            const base = THREE.MathUtils.clamp(10 + fi.kg * 18, 10, 65);
            return Math.max(3, Math.round(base * mul));
        },

        // ---------- Penanda kecil di atas tungku: satu bar tegak per ikan (HTML ringan, posisinya diproyeksikan) ----------
        // Detail lengkap (nama, status, tombol) ada di panel daftar ikan saat pemain berdiri di dekat tungku.
        updateBar(c, cam, vw, vh) {
            const live = c.slots ? c.slots : [];
            let any = false;
            for (let i = 0; i < live.length; i++) if (live[i] && !live[i].taken) { any = true; break; }
            const show = !!(any && !c.dissolving && c.group.visible && cam && c !== this.panelCamp);
            let el = c.barEl;
            if (!show) { if (el) el.classList.remove('on'); return; }
            const dx = cam.position.x - c.x, dz = cam.position.z - c.z;
            if (dx * dx + dz * dz > COOK_BAR_FAR * COOK_BAR_FAR) { if (el) el.classList.remove('on'); return; }
            if (!el) {
                el = document.createElement('div');
                el.className = 'fc-cook';
                el._pips = [];
                const zoneB = (COOK_DONE / COOK_BAR_MAX * 100).toFixed(1) + '%';
                const zoneH = ((COOK_PERFECT_END - COOK_DONE) / COOK_BAR_MAX * 100).toFixed(1) + '%';
                for (let i = 0; i < COOK_SLOTS; i++) {
                    const pip = document.createElement('span');
                    pip.className = 'fcc-pip';
                    pip.innerHTML = '<i class="fcc-pz" style="bottom:' + zoneB + ';height:' + zoneH + '"></i><i class="fcc-pf"></i>';
                    pip._fill = pip.lastChild;
                    el.appendChild(pip);
                    el._pips.push(pip);
                }
                document.body.appendChild(el);
                c.barEl = el;
            }
            // urutan penanda mengikuti posisi tali di palang (kiri -> kanan)
            const order = this._slotOrder || (this._slotOrder = [3, 1, 0, 2, 4]);
            for (let j = 0; j < COOK_SLOTS; j++) {
                const fi = live[order[j]];
                const pip = el._pips[j];
                const on = !!(fi && !fi.taken);
                if (pip._on !== on) { pip._on = on; pip.style.display = on ? '' : 'none'; }
                if (!on) continue;
                const st = this.doneState(fi.done).key;
                if (pip._st !== st) { pip._st = st; pip.dataset.st = st; }
                const q = Math.round(Math.min(1, fi.done / COOK_BAR_MAX) * 100);
                if (pip._q !== q) { pip._q = q; pip._fill.style.transform = 'scaleY(' + (q / 100) + ')'; }
            }
            el._want = true;        // posisi layar diisi placeBars() setelah kamera frame ini final
        },

        // ---------- Panel daftar ikan di tungku terdekat ----------
        // (label status di panel dibuat pendek: PANEL_ST)
        ensurePanel() {
            if (this.panel) return this.panel;
            const el = document.createElement('div');
            el.id = 'fc-panel';
            el.setAttribute('role', 'region');
            el.setAttribute('aria-label', 'Tungku masak');
            const fireIco = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5c.4 2.3 3.6 3.9 3.6 7.3A3.6 3.6 0 0 1 8 12.4a3.6 3.6 0 0 1-3.6-3.6c0-1.6.8-2.6 1.6-3.4.1 1.1.6 1.8 1.3 2.1C7.1 5.6 7.2 3.4 8 1.5Z"/><path d="M3 14.5h10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" fill="none"/></svg>';
            // ikon tas sama dengan tombol inventory di HUD (ransel), bukan keranjang yang mirip tong sampah
            const bagIco = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6V5a3 3 0 0 1 6 0v1"/><path d="M5 10a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v8a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M5 11.5h14"/><rect x="9.5" y="10" width="5" height="3" rx="0.8"/></svg>';
            // makan: garpu & pisau
            const eatIco = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v6.5M5 3v5a2 2 0 0 0 4 0V3M7 10v11M17.5 21V3c-2.2.9-3.4 3.4-3.4 6.6V13h3.4"/></svg>';
            let pips = '';
            for (let i = 0; i < COOK_SLOTS; i++) pips += '<i></i>';
            el.innerHTML = '<div class="fcp-head">' + fireIco + '<span class="fcp-title">Tungku</span><span class="fcp-pips">' + pips + '</span>' +
                '<span class="fcp-keys"><kbd>Q</kbd>' + eatIco + '<kbd>G</kbd>' + bagIco + '</span></div>' +
                '<div class="fcp-list"></div><div class="fcp-pick"></div><div class="fcp-foot"></div>';
            const P = { el, count: el.querySelector('.fcp-pips'), list: el.querySelector('.fcp-list'), pick: el.querySelector('.fcp-pick'), foot: el.querySelector('.fcp-foot'), rows: [], camp: null, picking: false, footKey: '' };
            for (let i = 0; i < COOK_SLOTS; i++) {
                const row = document.createElement('div');
                row.className = 'fcp-row';
                row.style.display = 'none';
                row.innerHTML = '<i class="fcp-fish"></i><span class="fcp-name"></span>' +
                    '<span class="fcp-bar"><i class="fcp-zone"></i><i class="fcp-fill"></i></span>' +
                    '<em class="fcp-st"></em>' +
                    '<button type="button" class="fcp-btn eat" data-act="eat" data-slot="' + i + '" aria-label="Makan" title="Makan">' + eatIco + '</button>' +
                    '<button type="button" class="fcp-btn store" data-act="store" data-slot="' + i + '" aria-label="Simpan ke tas" title="Simpan ke tas">' + bagIco + '</button>';
                const zone = row.querySelector('.fcp-zone');
                zone.style.left = (COOK_DONE / COOK_BAR_MAX * 100).toFixed(1) + '%';
                zone.style.width = ((COOK_PERFECT_END - COOK_DONE) / COOK_BAR_MAX * 100).toFixed(1) + '%';
                P.list.appendChild(row);
                P.rows.push({ row, name: row.querySelector('.fcp-name'), fill: row.querySelector('.fcp-fill'), st: row.querySelector('.fcp-st'), eat: row.querySelector('.eat'), store: row.querySelector('.store') });
            }
            // ketukan panel tidak menggerakkan kamera / memicu aksi game di bawahnya
            ['pointerdown', 'mousedown', 'touchstart'].forEach(t => el.addEventListener(t, ev => ev.stopPropagation(), { passive: true }));
            el.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const b = ev.target.closest('button');
                if (!b || b.disabled) return;
                const c = P.camp;
                if (!c || this.camps.indexOf(c) < 0) return;
                const act = b.dataset.act;
                if (act === 'eat' || act === 'store') {
                    const fi = c.slots[+b.dataset.slot];
                    if (!fi) return;
                    if (act === 'eat') this.eatFish(c, fi); else this.storeFish(c, fi);
                } else if (act === 'add') {
                    P.picking = true; this.renderPick();
                } else if (act === 'back') {
                    P.picking = false; this.renderPick();
                } else if (act === 'cook') {
                    const B = window.PandoraFishBag;
                    const item = B ? B.items().find(it => it.id === b.dataset.id) : null;
                    if (item && this.cookFromBag(c, item)) {
                        if (this.freeSlot(c) < 0 || !this.rawBagFish().length) P.picking = false;
                        this.renderPick();
                    }
                }
                P.footKey = '';
            });
            document.body.appendChild(el);
            this.panel = P;
            return P;
        },

        rawBagFish() {
            const B = window.PandoraFishBag;
            if (!B) return [];
            return B.items().filter(it => it && it.ck == null && FISH_SPECIES_INFO[it.sp]).sort((a, b) => (+b.kg || 0) - (+a.kg || 0));
        },

        fishName(sp) {
            const info = FISH_SPECIES_INFO[sp];
            return (info ? info.name : sp).replace(/^Ikan\s+/i, '');
        },

        // daftar ikan mentah di tas untuk dimasak di tungku ini
        renderPick() {
            const P = this.panel;
            if (!P) return;
            P.el.classList.toggle('picking', P.picking);
            if (!P.picking) { P.pick.innerHTML = ''; return; }
            const list = this.rawBagFish().slice(0, 8);
            const free = P.camp ? COOK_SLOTS - this.fishes(P.camp).length : 0;
            let html = '<div class="fcp-pick-head"><button type="button" class="fcp-back" data-act="back" aria-label="Kembali"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5"/></svg></button><span>Pilih ikan</span><b>' + free + ' slot</b></div>';
            if (!list.length) html += '<div class="fcp-empty">Tidak ada ikan mentah di tas</div>';
            for (const it of list) {
                const kg = (+it.kg || 0);
                html += '<div class="fcp-prow"><span class="fcp-name"></span><small>' + (kg >= 1 ? kg.toFixed(1) + ' kg' : Math.round(kg * 1000) + ' g') + '</small>' +
                    '<button type="button" class="fcp-cook" data-act="cook" data-id="' + String(it.id).replace(/[^a-z0-9]/gi, '') + '"' + (free > 0 ? '' : ' disabled') + '>Masak</button></div>';
            }
            P.pick.innerHTML = html;
            // nama lewat textContent (aman dari karakter khusus)
            const names = P.pick.querySelectorAll('.fcp-prow .fcp-name');
            list.forEach((it, i) => { if (names[i]) names[i].textContent = this.fishName(it.sp); });
        },

        flashPanel(slot, kind) {
            const P = this.panel;
            if (!P || !P.rows[slot]) return;
            const r = P.rows[slot].row;
            r.classList.remove('flash-add', 'flash-store');
            void r.offsetWidth;
            r.classList.add(kind === 'add' ? 'flash-add' : 'flash-store');
        },

        // tungku untuk panel: terdekat dalam jangkauan yang punya ikan (atau milik sendiri, untuk menambah ikan)
        panelTarget() {
            const w = window.wolfCharacter;
            if (!w || !w.root || w.isDead) return null;
            if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) return null;
            const p = w.root.position;
            let best = null, bestD = COOK_PANEL_DIST;
            for (const c of this.camps) {
                if (c.dissolving) continue;
                if (Math.abs(p.y - c.y) > 1.5) continue;
                if (c.owner !== 'local' && !this.liveFishes(c).length) continue;
                const d = Math.hypot(c.x - p.x, c.z - p.z);
                if (d < bestD) { bestD = d; best = c; }
            }
            return best;
        },

        updatePanel(cam) {
            const c = cam ? this.panelTarget() : null;
            if (!c) {
                this.panelCamp = null;
                if (this.panel && this.panel.camp) {
                    this.panel.camp = null;
                    this.panel.picking = false;
                    this.panel.el.classList.remove('on', 'picking');
                    this.panel.pick.innerHTML = '';
                }
                return;
            }
            const P = this.ensurePanel();
            if (P.camp !== c) {
                P.camp = c;
                P.picking = false;
                P.footKey = '';
                this.renderPick();
            }
            this.panelCamp = c;
            P.el.classList.add('on');
            const busy = !!(this.eat || this.storeReq);
            let n = 0;
            for (let i = 0; i < COOK_SLOTS; i++) {
                const fi = c.slots[i], R = P.rows[i];
                const on = !!(fi && !fi.taken);
                if (R._on !== on) { R._on = on; R.row.style.display = on ? '' : 'none'; }
                if (!on) continue;
                n++;
                if (R._sp !== fi.sp) { R._sp = fi.sp; R.name.textContent = this.fishName(fi.sp); }
                const st = this.doneState(fi.done);
                if (R._st !== st.key) { R._st = st.key; R.row.dataset.st = st.key; R.st.textContent = PANEL_ST[st.key] || st.label; R.row.title = st.label; }
                const q = Math.round(Math.min(1, fi.done / COOK_BAR_MAX) * 200);
                if (R._q !== q) { R._q = q; R.fill.style.transform = 'scaleX(' + (q / 200) + ')'; }
                const can = !busy && fi.done >= COOK_RAW && !fi.claimedBy;
                if (R._can !== can) { R._can = can; R.eat.disabled = !can; R.store.disabled = !can; }
            }
            P.el.classList.toggle('empty', n === 0);
            if (P._cnt !== n) {
                P._cnt = n;
                const pipEls = P.count.children;
                for (let i = 0; i < pipEls.length; i++) pipEls[i].classList.toggle('on', i < n);
                P.count.setAttribute('aria-label', n + ' dari ' + COOK_SLOTS + ' ikan');
            }
            // tombol tambah ikan: hanya tungku sendiri yang masih punya slot kosong
            const own = c.owner === 'local';
            const free = own ? this.freeSlot(c) >= 0 : false;
            const raw = own ? this.rawBagFish().length : 0;
            const fk = (own ? 1 : 0) + ':' + (free ? 1 : 0) + ':' + raw;
            if (P.footKey !== fk) {
                P.footKey = fk;
                if (!own) P.foot.innerHTML = '';
                else if (!free) P.foot.innerHTML = '<span class="fcp-note">Tungku penuh</span>';
                else P.foot.innerHTML = '<button type="button" class="fcp-add" data-act="add"' + (raw ? '' : ' disabled') + '><b>+</b><span>Masak ikan</span>' +
                    '<small>' + (raw ? raw + ' mentah' : 'tas kosong') + '</small></button>';
                if (P.picking) this.renderPick();
            }
        },

        // Dipanggil render loop SETELAH kamera final (sama seperti nama pemain): bar tidak bergetar saat
        // kamera mengikuti / mengitari karakter (sebelumnya diproyeksikan dengan kamera frame sebelumnya)
        placeBars() {
            const cam = typeof camera !== 'undefined' ? camera : null;
            const canvas = typeof renderer !== 'undefined' && renderer.domElement ? renderer.domElement : null;
            const rect = canvas ? canvas.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
            for (let i = 0; i < this.camps.length; i++) {
                const c = this.camps[i], el = c.barEl;
                if (!el) continue;
                const want = el._want; el._want = false;
                if (!want || !cam) { el.classList.remove('on'); continue; }
                const p = this._v1.set(c.x, c.y + c.height + 0.16, c.z);
                const dist = cam.position.distanceTo(p);
                p.project(cam);
                if (p.z > 1 || p.x < -1.1 || p.x > 1.1 || p.y < -1.1 || p.y > 1.1) { el.classList.remove('on'); continue; }
                const sx = rect.left + (p.x * 0.5 + 0.5) * rect.width, sy = rect.top + (-p.y * 0.5 + 0.5) * rect.height;
                // bar rak yang jauh mengecil agar tidak saling menumpuk saat banyak pemain memasak
                const sc = Math.max(0.62, Math.min(1, 1.12 - dist * 0.04));
                el.style.transform = 'translate3d(' + sx.toFixed(1) + 'px,' + sy.toFixed(1) + 'px,0) translate(-50%,-100%) scale(' + sc.toFixed(3) + ')';
                el.classList.add('on');
            }
        },

        // ---------- Makan ikan bakar ----------
        // ikan yang bisa diambil (setengah matang ke atas) di tungku: yang paling matang lebih dulu
        bestFish(c) {
            let best = null;
            for (const fi of this.fishes(c)) {
                if (fi.taken || fi.claimedBy || fi.done < COOK_RAW || this.eatOfFish(fi)) continue;
                if (!best || fi.done > best.done) best = fi;
            }
            return best;
        },

        // tungku terdekat dalam jangkauan yang punya ikan siap: { c, fi }
        nearestEdible() {
            const w = window.wolfCharacter;
            if (!w || !w.root || w.isDead || this.eat) return null;
            if (typeof isPlayMode === 'undefined' || !isPlayMode) return null;
            if (window.PandoraFishBag && PandoraFishBag.isOpen) return null;
            if (window.PandoraFishing && PandoraFishing.busy) return null;
            if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) return null;
            const p = w.root.position;
            let best = null, bestD = EAT_DIST;
            for (let i = 0; i < this.camps.length; i++) {
                const c = this.camps[i];
                if (c.dissolving) continue;
                if (Math.abs(p.y - c.y) > 1.2) continue;
                const d = Math.hypot(c.x - p.x, c.z - p.z);
                if (d >= bestD) continue;
                const fi = this.bestFish(c);
                if (fi) { bestD = d; best = { c, fi }; }
            }
            return best;
        },

        // Panel daftar ikan menggantikan prompt besar; kelas body tetap dipakai label tombol aksi mobile
        updateEatPrompt(pick) {
            const pickupFirst = document.body.classList.contains('fish-pickup-ready');
            const has = !!pick && !pickupFirst;
            const was = document.body.classList.contains('fish-eat-ready');
            document.body.classList.toggle('fish-eat-ready', has);
            const oLab = document.querySelector('#btn-mobile-shield .fish-o-label');
            if (this.promptEl) this.promptEl.classList.remove('visible');
            if (has) {
                if (oLab) oLab.textContent = 'Makan';
            } else if (was && !pickupFirst) {
                if (window.PandoraFishing && PandoraFishing.updateHint) PandoraFishing.updateHint(true);
                else if (oLab) oLab.textContent = '';
            }
        },

        // Tombol O / Q: mulai animasi makan ikan di rak terdekat
        // Rak terdekat dalam jangkauan makan yang sedang "sibuk" (ikan mentah, sedang dimakan, atau rak memudar).
        // Tombol O / Q di dekatnya tidak boleh jatuh ke dodge (roll ke depan ke arah api).
        nearestBusyCamp() {
            const w = window.wolfCharacter;
            if (!w || !w.root) return null;
            const p = w.root.position;
            let best = null, bestD = EAT_DIST + 0.3;
            for (let i = 0; i < this.camps.length; i++) {
                const c = this.camps[i];
                if (!c.dissolving && !this.fishes(c).length) continue;
                if (Math.abs(p.y - c.y) > 1.2) continue;
                const d = Math.hypot(c.x - p.x, c.z - p.z);
                if (d < bestD) { bestD = d; best = c; }
            }
            return best;
        },

        // Tombol O / Q. true = tombol dipakai di sini (tidak memicu dodge)
        tryEat() {
            if (typeof isPlayMode === 'undefined' || !isPlayMode) return false;
            // selama animasi makan berjalan, tombol O / Q selalu ditelan (sebelumnya jatuh ke roll bawaan)
            if (this.eat) return true;
            const pick = this.nearestEdible();
            if (!pick) {
                const busy = this.nearestBusyCamp();
                if (!busy) return false;
                const F = window.PandoraFishing;
                const now = performance.now();
                if (this.liveFishes(busy).length && !busy.dissolving && F && F.toast && now - (this._rawToastAt || 0) > 2500) {
                    this._rawToastAt = now;
                    F.toast('Ikan belum matang', 'Tunggu sampai bar kematangan mencapai zona hijau', 'warn');
                }
                return true;
            }
            this.eatFish(pick.c, pick.fi);
            return true;
        },

        // makan ikan tertentu di tungku (tombol Q / O atau tombol makan di panel)
        eatFish(c, fi) {
            if (!c || !fi || fi.taken || fi.claimedBy || c.dissolving || this.eat || this.storeReq) return false;
            if (fi.done < COOK_RAW || c.slots[fi.slot] !== fi) return false;
            const w = window.wolfCharacter;
            const F = window.PandoraFishing;
            if (!w || !w.root || w.isDead) return false;
            if (F && F.busy) {
                if (F.toast) F.toast('Kail sedang di air', 'Gulung kail dulu sebelum makan', 'warn');
                return false;
            }
            if (F && F.state && F.state !== 'none' && F.unequip) F.unequip(true);
            if (!window.PandoraFishingRig || !PandoraFishingRig.bind(w)) return false;
            this.eat = this.newEat(c, fi, w, PandoraFishingRig, true);
            fi.taken = true;            // kunci lokal: ikan tidak bisa dipilih lagi di layar sendiri
            this.updateEatPrompt(null);
            if (isOnline()) {
                // Semua pemain boleh memakan ikan siapa pun. Agar satu ikan tidak dimakan dua orang sekaligus,
                // pemilik rak (atau host bila pemilik sudah keluar) menjadi wasit: yang pertama meminta yang dapat.
                const me = PandoraNet.myId, auth = this.eatAuthority(c);
                if (auth === me) {
                    fi.claimedBy = me;
                    PandoraNet.sendEvent('fceat', { cid: c.id, sl: fi.slot, eid: me, ck: +fi.done.toFixed(2), st: window.currentStageId || null });
                } else {
                    this.eat.pending = true;   // tangan menjangkau, tapi baru mengambil setelah wasit setuju
                    this.eat.reqT = 0;
                    PandoraNet.sendEvent('fceatreq', { cid: c.id, sl: fi.slot, ck: +fi.done.toFixed(2), st: window.currentStageId || null }, auth);
                }
            }
            return true;
        },

        // Wasit perebutan ikan: pemilik rak bila masih di room, selain itu host
        eatAuthority(c) {
            const me = PandoraNet.myId;
            const owner = c.owner === 'local' ? me : c.owner;
            if (owner === me) return me;
            if (owner && PandoraNet.player && PandoraNet.player(owner)) return owner;
            return (PandoraNet.room && PandoraNet.room.hostId) || me;
        },

        playerName(id) {
            const info = window.PandoraNet && PandoraNet.player ? PandoraNet.player(id) : null;
            return (info && info.name) || 'pemain lain';
        },

        newEat(c, fi, inst, rig, local) {
            return { camp: c, fish: fi, inst, rig, local, t: 0, grabbed: false, bites: 0, healed: false, from: null, grabPos: null };
        },

        // Pemain lain mulai makan: animasi yang sama diputar di karakter mereka (rig IK sendiri per karakter)
        remoteRigFor(eaterId, inst) {
            if (!window.PandoraFishingRig) return null;
            if (!this.remoteRigs) this.remoteRigs = new Map();
            let rig = this.remoteRigs.get(eaterId);
            if (!rig) {
                rig = Object.assign(Object.create(PandoraFishingRig), {
                    character: null, bones: null, hands: null, measure: null,
                    base: new Map(), written: new Map(), touched: []
                });
                this.remoteRigs.set(eaterId, rig);
            }
            return rig.bind(inst) ? rig : null;
        },

        // Ikan bakar di genggaman tangan kanan karakter inst, siap diputar animasi makan (lokal / pemain lain)
        newBagEat(inst, rig, m, local) {
            const mesh = this.makeCookedMesh(m.sp, m.cm, m.ck);
            if (!mesh) return null;
            mesh.name = 'BagCookedFish';
            const L = THREE.MathUtils.clamp((+m.cm || 35) / 100, 0.16, 0.62);
            mesh.scale.setScalar(L);
            const fi = { mesh, rope: null, sp: m.sp, cm: m.cm, kg: +m.kg || 0.2, L, done: +m.ck || 0, lastShade: -1 };
            const p = new THREE.Vector3(), q = new THREE.Quaternion();
            const hand = rig.bones && rig.bones.rHand;
            if (hand) { hand.updateMatrixWorld(true); hand.getWorldPosition(p); hand.getWorldQuaternion(q); }
            else p.copy(inst.root.position).y += 1;
            mesh.position.copy(p);
            mesh.quaternion.copy(q);
            scene.add(mesh);
            const rp = inst.root.position;
            const e = this.newEat({ id: 'bag', bag: true, x: rp.x, z: rp.z }, fi, inst, rig, local);
            e.grabbed = true;             // ikan sudah di genggaman; fase awal = tangan diam di tempat lalu naik ke mulut
            e.grabPos = p.clone();
            e.from = { p: p.clone(), q: q.clone() };
            return e;
        },

        // Pemain lain makan ikan bakar dari tasnya: animasi yang sama diputar di karakternya
        startRemoteBagEat(eaterId, m) {
            if (!m || !FISH_SPECIES_INFO[m.sp]) return;
            const RP = window.PandoraRemotePlayers;
            const rp = RP && RP.players && RP.players.get ? RP.players.get(eaterId) : null;
            const inst = rp && rp.instance;
            if (!inst || !inst.root || !inst.isLoaded || !inst.root.visible) return;
            const me = window.wolfCharacter && wolfCharacter.root ? wolfCharacter.root.position : null;
            if (me && Math.hypot(me.x - inst.root.position.x, me.z - inst.root.position.z) > 60) return;   // terlalu jauh untuk terlihat
            const rig = this.remoteRigFor(eaterId, inst);
            if (!rig) return;
            const prev = this.remoteEats.get(eaterId);
            if (prev) this.endEat(prev, true);
            const e = this.newBagEat(inst, rig, m, false);
            if (!e) return;
            e.eaterId = eaterId;
            this.remoteEats.set(eaterId, e);
            this.fxSound(e, 0.3);
        },

        startRemoteEat(c, fi, eaterId) {
            const RP = window.PandoraRemotePlayers;
            const rp = RP && RP.players && RP.players.get ? RP.players.get(eaterId) : null;
            const inst = rp && rp.instance;
            const near = inst && inst.root && inst.isLoaded && inst.root.visible &&
                Math.hypot(inst.root.position.x - c.x, inst.root.position.z - c.z) < EAT_DIST + 2.5;
            if (!near) return false;
            const rig = this.remoteRigFor(eaterId, inst);
            if (!rig) return false;
            const prev = this.remoteEats.get(eaterId);
            if (prev) this.endEat(prev, true);
            const re = this.newEat(c, fi, inst, rig, false);
            re.eaterId = eaterId;
            this.remoteEats.set(eaterId, re);
            return true;
        },

        endEat(e, aborted) {
            if (e.rig && e.rig.bones) e.rig.release();
            if (e.camp && e.camp.bag) {
                const m = e.fish && e.fish.mesh;
                if (m) {
                    if (m.parent) m.parent.remove(m);
                    if (m.geometry) m.geometry.dispose();
                    if (m.material && m.material.dispose) m.material.dispose();
                }
                if (e.local) this.eat = null;
                else for (const [k, v] of this.remoteEats) if (v === e) this.remoteEats.delete(k);
                const B = window.PandoraFishBag, F = window.PandoraFishing;
                if (e.local && !e.healed && e.bagItem && B) {
                    B.items().push(e.bagItem);
                    if (F) { F.saveCreel(); if (F.updateCreelBadge) F.updateCreelBadge(); }
                }
                return;
            }
            const fi = e.fish, c = e.camp;
            if (fi && fi.mesh && e.grabbed) {
                // ikan sudah di tangan: mesh dibuang di sini (tali & lilitan diurus releaseFish)
                const m = fi.mesh;
                if (m.parent) m.parent.remove(m);
                if (m.geometry) m.geometry.dispose();
                if (m.material && m.material.dispose) m.material.dispose();
                fi.mesh = null;
            }
            if (e.local) this.eat = null;
            else {
                for (const [k, v] of this.remoteEats) if (v === e) this.remoteEats.delete(k);
            }
            const inCamp = this.camps.indexOf(c) >= 0 && fi && c.slots[fi.slot] === fi;
            if (aborted && !e.grabbed && !e.local && !e.cancelled && inCamp) {
                // animasi pemain lain terputus (karakternya hilang dari pandangan) tapi klaimnya tetap sah: ikan habis
                this.releaseFish(c, fi, 1.2);
            } else if (aborted && !e.grabbed && inCamp) {
                // batal sebelum ikan diambil (menjauh, mati, kalah cepat): ikan kembali bisa dimakan siapa pun
                fi.taken = false;
                if (e.local && !e.denied && isOnline() && (e.pending || fi.claimedBy === PandoraNet.myId)) {
                    PandoraNet.sendEvent('fceatx', { cid: c.id, sl: fi.slot, st: window.currentStageId || null });
                }
                if (!e.denied && (e.local || fi.claimedBy === e.eaterId)) fi.claimedBy = null;
            } else if (inCamp || (fi && this.camps.indexOf(c) >= 0 && e.grabbed)) {
                this.releaseFish(c, fi, 0.15);
            }
        },

        updateEats(dt) {
            if (this.eat) this.updateEatAnim(this.eat, dt);
            if (this.remoteEats.size) for (const e of Array.from(this.remoteEats.values())) this.updateEatAnim(e, dt);
        },

        // Animasi makan prosedural (IK lengan kanan di atas pose mixer), sama untuk pemain lokal & pemain lain:
        // jangkau ikan -> ambil -> bawa ke mulut -> 3 gigitan (ikan mengecil) -> tangan turun, HP bertambah -> rak memudar
        updateEatAnim(e, dt) {
            const w = e.inst;
            const rig = e.rig;
            const c = e.camp, fi = e.fish;
            const deadLocal = e.local && typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead;
            const abort = !w || !w.root || w.isDead || deadLocal || !rig || !rig.bind(w) || (!e.local && !w.root.visible) ||
                (!e.grabbed && (this.camps.indexOf(c) < 0 || !fi || !fi.mesh || (c.slots && c.slots[fi.slot] !== fi)));
            if (abort) { this.endEat(e, true); return; }
            e.t += dt;
            if (e.pending) {
                // menunggu persetujuan wasit: tangan bertahan tepat di depan ikan (sebelum mengambil)
                e.reqT += dt;
                if (e.reqT > 1.6) {
                    // wasit tidak menjawab (terputus): lanjutkan dan umumkan
                    e.pending = false;
                    e.fish.claimedBy = PandoraNet.myId;
                    if (isOnline()) PandoraNet.sendEvent('fceat', { cid: e.camp.id, sl: e.fish.slot, eid: PandoraNet.myId, ck: +e.fish.done.toFixed(2), st: window.currentStageId || null });
                } else if (e.t > 0.52) e.t = 0.52;
            }
            const t = e.t;
            const T_REACH = 0.6, T_BRING = 1.2, T_BITE = 2.85, T_END = 3.4;
            const sm = (x) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };

            // tidak ada variasi idle (melambai, garuk kepala) selama makan
            if (e.local) { w.idleTimer = 0; w.activeIdleKey = null; }

            const root = w.root;
            const up = this._up;
            const fishTop = this._v2;
            if (!e.grabbed) {
                fi.mesh.updateMatrixWorld(true);
                fishTop.set(0, 0, this.fishGripProfile(fi.mesh.geometry).ped).applyMatrix4(fi.mesh.matrixWorld);    // pangkal ekor ikan (titik genggam)
                // badan pemain lokal berputar menghadap ikan (pemain lain: arah badan datang dari jaringan)
                if (e.local) {
                    const want = Math.atan2(fishTop.x - root.position.x, fishTop.z - root.position.z);
                    let dy = (want - root.rotation.y) % (Math.PI * 2);
                    if (dy > Math.PI) dy -= Math.PI * 2;
                    if (dy < -Math.PI) dy += Math.PI * 2;
                    if (!(window.PandoraRockSeat && PandoraRockSeat.applyYaw(root, root.rotation.y + dy * Math.min(1, dt * 9)))) root.rotation.y += dy * Math.min(1, dt * 9);
                }
                root.updateMatrixWorld(true);
            }
            if (c.bag) fishTop.copy(e.grabPos);
            const yaw = root.rotation.y;
            const fwd = this._v3.set(Math.sin(yaw), 0, Math.cos(yaw));
            const right = this._v4.set(-fwd.z, 0, fwd.x);

            if (!rig.beginFrame()) return;
            const B = rig.bones;
            const head = B.head ? B.head.getWorldPosition(this._v5) : this._v5.copy(root.position).setY(root.position.y + 1.6);
            // titik mulut dari tulang kepala, sebanding ukuran karakter; moncong rubah lebih maju dari wajah manusia
            const hs = rig.measure && rig.measure.shoulderH > 0.5 ? rig.measure.shoulderH / 1.45 : 1;
            const mo = this.mouthOffset(w);
            const mouth = this._v6.copy(head).addScaledVector(fwd, mo.f * hs).addScaledVector(up, mo.u * hs);

            // Ikan dipegang satu tangan di dekat ekor, di sisi kanan wajah; badan ikan melintang ke kiri sehingga
            // bagian tengah-depan badannya yang digigit. Tangan tidak menutupi wajah.
            const zA = this._v13.copy(right).negate();                    // arah kepala ikan (ke kiri karakter)
            const Ls = fi.L * (1 - 0.24 * e.bites);
            const prof = this.fishGripProfile(fi.mesh.geometry);
            // genggaman = pangkal ekor (bagian tersempit sebelum sirip); yang digigit = badan tengah ikan
            const holdGrip = (push, out) => out.copy(mouth)
                .addScaledVector(fwd, 0.045 * hs - push * 0.035 * hs)      // permukaan ikan tepat di bibir saat menggigit
                .addScaledVector(zA, (prof.ped - prof.bite) * Ls);

            // bobot IK & condong badan per fase
            let wArm, lean, target, oK;
            if (t < T_REACH) {
                const k = sm(t / T_REACH);
                wArm = k; lean = 0.32 * k; oK = 0;
                target = fishTop;
            } else if (t < T_BRING) {
                const k = sm((t - T_REACH) / (T_BRING - T_REACH));
                wArm = 1; lean = 0.32 * (1 - k); oK = k;
                target = this._v7.copy(e.grabPos || fishTop).lerp(holdGrip(0, this._v9), k);
            } else if (t < T_BITE) {
                const bt = (t - T_BRING) / (T_BITE - T_BRING) * 3;     // 3 gigitan
                const bi = Math.floor(bt), bf = bt - bi;
                const push = Math.sin(Math.min(1, bf / 0.55) * Math.PI);
                wArm = 1; lean = 0.04 + push * 0.05; oK = 1;
                target = holdGrip(push, this._v7);
                if (bf > 0.42 && e.bites <= bi && bi < 3) {
                    e.bites = bi + 1;
                    this.biteFx(e, mouth);
                }
            } else {
                const k = sm((t - T_BITE) / (T_END - T_BITE));
                wArm = 1 - k; lean = 0.04 * (1 - k); oK = 1;
                target = holdGrip(0, this._v7).addScaledVector(up, -0.25 * k);
                if (!e.healed) this.finishEat(e);
            }

            if (lean > 0.001 && B.spine) rig.applySpine(0, lean, 0, 1, right, up);
            // Orientasi telapak dikunci (sebelumnya mengikuti putaran lengan sehingga titik genggam meleset ~18 cm ke atas).
            // Pola sama dengan genggaman joran: jari diagonal 38 derajat mengitari pangkal ekor, ikan di tengah telapak.
            const hand = rig.hands.right;
            const qCur = B.rHand.getWorldQuaternion(this._q1);
            const th = 0.663, cth = Math.cos(th), sth = Math.sin(th);
            const hF = this._v8.copy(zA).multiplyScalar(cth).addScaledVector(up, sth);
            const hL = this._v14.copy(zA).multiplyScalar(sth).addScaledVector(up, -cth);
            const qHold = rig.handQuatFromBasis(hand, hF, hL, this._q2);
            const qHand = oK <= 0 ? qCur : oK >= 1 ? qHold : qCur.slerp(qHold, oK);
            const wrist = this.palmGrip(hand, qHand, target, -1, this._v10);
            const S = B.rArm.getWorldPosition(this._v11);
            const pole = S.addScaledVector(up, -1).addScaledVector(right, 0.7).addScaledVector(fwd, -0.15);
            const list = [B.rArm, B.rFore, B.rHand];
            const before = rig.snapshot(list);
            rig.solveArm(B.rArm, B.rFore, B.rHand, wrist, pole);
            rig.setHandQuat(B.rFore, B.rHand, qHand.clone());
            rig.blend(list, before, wArm);
            B.rArm.updateMatrixWorld(true);
            rig.curlFingers(true, 0.8 * (e.grabbed ? 1 : sm((t - T_REACH * 0.7) / (T_REACH * 0.3))));
            rig.lookAt(e.grabbed ? this._v9.copy(mouth).addScaledVector(fwd, 0.3).addScaledVector(up, -0.1) : fishTop, fwd, 0.8 * Math.max(wArm, 0.2));
            rig.endFrame();

            // titik genggam aktual: tengah kepalan tangan kanan
            B.rHand.updateMatrixWorld(true);
            const grip = this.palmGrip(hand, B.rHand.getWorldQuaternion(this._q1), B.rHand.getWorldPosition(this._v11), 1, this._v12);

            // ambil ikan dari tali (tali gantung disembunyikan, lilitan di palang tetap)
            if (!e.grabbed && t >= T_REACH) {
                e.grabbed = true;
                e.grabPos = fishTop.clone();
                fi.mesh.updateMatrixWorld(true);
                e.from = { p: fi.mesh.getWorldPosition(new THREE.Vector3()), q: fi.mesh.getWorldQuaternion(new THREE.Quaternion()) };
                scene.attach(fi.mesh);
                if (fi.rope) fi.rope.visible = false;
                this.fxSound(e, 0.35);
                if (e.local && navigator.vibrate) navigator.vibrate(10);
            }
            if (e.grabbed && fi.mesh.visible) {
                // ikan melintang: kepala ke kiri karakter, punggung ke atas, pangkal ekor di genggaman
                const xA = this._v14.crossVectors(up, zA).normalize();
                this._m1.makeBasis(xA, up, zA);
                const qFish = this._q2.setFromRotationMatrix(this._m1);
                const holdPos = this._v15.copy(grip).addScaledVector(zA, -prof.ped * Ls);   // pangkal ekor tepat di kepalan
                const k = sm((t - T_REACH) / 0.25);
                fi.mesh.position.copy(e.from.p).lerp(holdPos, k);
                fi.mesh.quaternion.copy(e.from.q).slerp(qFish, k);
                fi.mesh.scale.setScalar(Ls);
            }

            if (t >= T_END) this.endEat(e, false);
        },

        // Titik di tengah kepalan relatif pergelangan (sama dengan genggaman joran: 0.6 telapak + 2.7 cm ke sisi telapak).
        // dir = 1: pergelangan -> titik genggam; dir = -1: titik genggam -> pergelangan
        palmGrip(hand, qWorld, from, dir, out) {
            const q = this._q3.copy(qWorld).multiply(hand.qB);
            const F = this._v14.set(1, 0, 0).applyQuaternion(q);
            const L = this._v7b.set(0, 1, 0).applyQuaternion(q);
            const N = this._v8b.crossVectors(L, F);
            return out.copy(from).addScaledVector(F, dir * hand.palmLen * 0.6).addScaledVector(N, dir * 0.027).addScaledVector(L, dir * 0.004);
        },

        // Profil genggam model ikan (lokal, sumbu +z = kepala): ped = pangkal ekor tersempit sebelum sirip,
        // bite = bagian badan yang digigit. Dihitung sekali per geometri.
        fishGripProfile(geo) {
            if (!geo) return { ped: -0.4, bite: 0.05 };
            if (geo.userData.gripProf) return geo.userData.gripProf;
            const p = geo.attributes && geo.attributes.position;
            let ped = -0.4;
            if (p && p.count) {
                if (!geo.boundingBox) geo.computeBoundingBox();
                const z0 = geo.boundingBox.min.z, z1 = geo.boundingBox.max.z, N = 24, h = new Float32Array(N);
                for (let i = 0; i < p.count; i++) {
                    const k = Math.min(N - 1, Math.max(0, Math.floor((p.getZ(i) - z0) / (z1 - z0) * N)));
                    h[k] = Math.max(h[k], Math.abs(p.getY(i)));
                }
                let hMax = 0;
                for (let k = 0; k < N; k++) hMax = Math.max(hMax, h[k]);
                // separuh belakang: irisan tersempit yang masih berisi badan (bukan ujung runcing / irisan kosong)
                let best = -1;
                for (let k = 1; k < N * 0.45; k++) {
                    if (h[k] < hMax * 0.12) continue;
                    if (best < 0 || h[k] < h[best]) best = k;
                }
                if (best >= 0) ped = z0 + (best + 0.5) / N * (z1 - z0);
            }
            return (geo.userData.gripProf = { ped, bite: 0.05 });
        },

        // Posisi mulut relatif tulang kepala (meter pada tinggi bahu 1.45, dikali skala karakter).
        // Tulang kepala rig manusia ada di pangkal tengkorak (setinggi rahang); rubah bermoncong panjang.
        mouthOffset(inst) {
            const key = String((inst && (inst.speciesKey || inst.charKey || (inst.userData && inst.userData.charKey))) || '').toLowerCase();
            if (this._mouthKey === key && this._mouth) return this._mouth;
            const muzzle = /fox|^red/.test(key);
            this._mouthKey = key;
            this._mouth = muzzle ? { f: 0.2, u: -0.05 } : { f: 0.19, u: 0.07 };
            return this._mouth;
        },

        // suara efek: pemain lain terdengar mengecil sesuai jarak
        fxSound(e, vol) {
            const F = window.PandoraFishing;
            if (!F || !F.sound) return;
            if (!e.local) {
                const me = window.wolfCharacter && wolfCharacter.root ? wolfCharacter.root.position : null;
                if (!me) return;
                const d = Math.hypot(me.x - e.camp.x, me.z - e.camp.z);
                if (d > 12) return;
                vol *= Math.max(0.15, 1 - d / 12);
            }
            F.sound('plop', vol);
        },

        biteFx(e, mouth) {
            this.fxSound(e, 0.28);
            if (e.local && navigator.vibrate) navigator.vibrate(8);
            if (window.PandoraVitals) PandoraVitals.crumbs(mouth);
        },

        finishEat(e) {
            e.healed = true;
            const fi = e.fish;
            fi.mesh.visible = false;
            if (!e.local) return;      // HP & pesan hanya untuk yang makan
            const gain = this.eatValue(fi);
            if (typeof PlayerHealthState !== 'undefined') {
                if (PlayerHealthState.isDead) return;
                PlayerHealthState.heal(gain);
            }
            if (window.PandoraVitals) PandoraVitals.onHeal(gain);
            const F = window.PandoraFishing;
            const info = FISH_SPECIES_INFO[fi.sp];
            const st = this.doneState(fi.done);
            if (F && F.toast) {
                const tone = st.key === 'burnt' || st.key === 'half' ? 'warn' : 'good';
                F.toast('Makan ' + (info ? info.name : fi.sp) + ' · ' + st.label, '+' + gain + ' HP', tone);
            }
        },

        // ---------- Rak memudar jadi partikel bara & debu mengikuti bentuk 3D (semua di GPU) ----------
        startDissolve(c, delay) {
            if (!c || c.dissolving || this.camps.indexOf(c) < 0) return;
            const tpl = c.tpl;
            const uDis = { value: 0 };
            const state = { t: -(delay || 0), uDis, mats: [], dust: null, rackMesh: null };
            c.dissolving = state;
            c.group.traverse((o) => {
                if (!state.rackMesh && o.isMesh && o.material && o.material.userData && o.material.userData.fireLit && o.material.onBeforeCompile === rackShaderHook) {
                    state.rackMesh = o;
                }
            });
            if (state.rackMesh) {
                const dm = makeRackDissolveMat(state.rackMesh.material);
                dm.userData.uDis = uDis;
                state.rackMesh.material = dm;
                state.mats.push(dm);
                if (tpl.dustGeo) {
                    const pm = makeDustMat(uDis, tpl.dustScale || 1);
                    const pts = new THREE.Points(tpl.dustGeo, pm);
                    pts.frustumCulled = false;
                    pts.renderOrder = 16;
                    pts.raycast = () => {};
                    state.rackMesh.add(pts);
                    state.dust = pts;
                    state.mats.push(pm);
                }
            }
            if (c.barEl) c.barEl.classList.remove('on');
        },

        updateDissolve(c, dt) {
            const s = c.dissolving;
            s.t += dt;
            const t = Math.max(0, s.t);
            // api mengecil & padam lebih dulu
            const fk = Math.max(0, 1 - t / 0.7);
            c.fire.group.scale.setScalar(Math.max(0.001, fk));
            c.fire.group.visible = fk > 0.01;
            s.uDis.value = Math.min(1, t / DIS_DUR);
            const u = s.uDis.value;
            c.group.traverse((o) => {
                if (o.name === 'CookBarLash' || o.name === 'CookFishRope') o.visible = u < 0.45;
                else if (o.name === 'WoodCookBakedShadow') o.visible = u < 0.8;
            });
            for (const fi of this.fishes(c)) if (fi.mesh && !fi.taken) fi.mesh.visible = u < 0.5;
            return s.t >= DIS_DUR + 0.25;
        },

        // ---------- Spawn rak: satu muatan GLB bersama + antrian 1 rak per frame (tidak tersendat saat banyak pemain) ----------
        buildCampNow(opts) {
            const tpl = this.template;
            if (!tpl || typeof scene === 'undefined') return null;
            const ex = this.camps.find(c => c.id === opts.id);
            if (ex) {
                this.applyFishList(ex, this.optsFish(opts));
                return ex;
            }
            // Batas total rak di dunia: rak pemain lain paling lama dibuang dulu agar tetap ringan
            if (this.camps.length >= COOK_MAX_TOTAL) {
                const old = this.camps.find(c => c.owner !== 'local' && !c.dissolving && !this.eatOf(c)) || this.camps.find(c => !c.dissolving && !this.eatOf(c));
                if (old) this.removeCamp(old);
            }

            const group = new THREE.Group();
            group.name = 'WoodCookCamp_' + opts.id;
            // clone(true) berbagi geometri & material dengan template -> tidak ada muat / unggah GPU ulang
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
                tpl,
                group,
                x: opts.x, y: opts.y, z: opts.z, ry: opts.ry || 0,
                topBarY: tpl.topBarY,
                fireBaseY: tpl.fireBaseY,
                height: tpl.height || COOK_TARGET_H,
                halfW: tpl.halfW || 0.56,
                halfD: tpl.halfD || 0.36,
                fire,
                slots: new Array(COOK_SLOTS).fill(null),
                owner: opts.owner || 'local'
            };
            this.applyFishList(camp, this.optsFish(opts));
            this.camps.push(camp);
            return camp;
        },

        async spawnCamp(opts) {
            if (typeof scene === 'undefined') return null;
            const tpl = await this.preload();
            if (!tpl) return null;
            return this.buildCampNow(opts);
        },

        // Rak dari jaringan masuk antrian (dedup per id) lalu dibangun bertahap di update()
        queueCamp(opts) {
            if (!opts || !opts.id) return;
            const ex = this.camps.find(c => c.id === opts.id);
            if (ex) {
                this.applyFishList(ex, this.optsFish(opts));
                return;
            }
            this.pending.set(opts.id, opts);   // event berulang untuk id yang sama hanya menimpa, tidak menggandakan
            if (!this.template) this.preload();
        },

        // daftar ikan dari opsi rak: format baru f = [[slot, sp, cm, kg, ck]], format lama sp/cm/kg/ck (slot 0)
        optsFish(opts) {
            if (Array.isArray(opts.f)) return opts.f;
            return opts.sp ? [[0, opts.sp, opts.cm || 35, opts.kg || 0, opts.ck || 0]] : [];
        },

        // tungku milik sendiri terdekat dari pemain (untuk menambah ikan)
        ownCampNear(maxDist) {
            const w = window.wolfCharacter;
            if (!w || !w.root) return null;
            const p = w.root.position;
            let best = null, bestD = maxDist || COOK_ADD_DIST;
            for (const c of this.camps) {
                if (c.owner !== 'local' || c.dissolving) continue;
                if (Math.abs(p.y - c.y) > 1.5) continue;
                const d = Math.hypot(c.x - p.x, c.z - p.z);
                if (d < bestD) { bestD = d; best = c; }
            }
            return best;
        },

        // Tinggi permukaan tanah / objek 3D padat di (x, z)
        groundAt(x, z, refY) {
            const terrainY = typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(x, z) : (refY || 0);
            const objY = (window.PandoraGLBCollision && PandoraGLBCollision.surfaceAt)
                ? PandoraGLBCollision.surfaceAt(x, z, (refY || terrainY) + 2.0, terrainY - 0.15) : -999;
            return Math.max(terrainY, objY);
        },

        // Cek apakah posisi (x, z) terlalu dekat dengan api unggun aktif (milik sendiri maupun pemain online lain)
        nearbyCampAt(x, z, minDist) {
            const lim = minDist || COOK_CAMP_CLEAR;
            for (let i = 0; i < this.camps.length; i++) {
                const c = this.camps[i];
                if (!c || c.dissolving) continue;
                if (Math.hypot(c.x - x, c.z - z) < lim) return c;
            }
            if (this.pending && this.pending.size) {
                for (const p of this.pending.values()) {
                    if (!p) continue;
                    if (Math.hypot((p.x || 0) - x, (p.z || 0) - z) < lim) return p;
                }
            }
            return null;
        },

        // Cek cepat apakah posisi pemain saat ini valid untuk memasak (tanah kering & cukup jauh dari api unggun lain)
        canSpawnHere() {
            const w = window.wolfCharacter;
            if (!w || !w.root) return { ok: false, title: 'Tidak Bisa Memasak', short: 'Karakter belum siap', reason: 'Karakter belum siap.' };
            const p = w.root.position;
            if ((typeof foxInWaterState !== 'undefined' && foxInWaterState) || this.isWetAt(p.x, p.z)) {
                return {
                    ok: false,
                    nearWater: true,
                    title: 'Tidak Bisa Memasak di Dekat Air',
                    short: 'Tidak bisa memasak di dekat air · Pindah ke tanah kering',
                    reason: 'Tidak bisa memasak di dalam atau di dekat air. Menjauhlah ke tanah kering terlebih dahulu.'
                };
            }
            const own = this.ownCampNear(COOK_ADD_DIST);
            if (own) {
                if (this.freeSlot(own) >= 0) return { ok: true, addTo: own };
                return {
                    ok: false,
                    full: true,
                    title: 'Tungku Penuh',
                    short: 'Tungku penuh (' + COOK_SLOTS + ' ikan) · Ambil ikan yang matang dulu',
                    reason: 'Satu tungku memanggang maksimal ' + COOK_SLOTS + ' ikan. Makan atau simpan ikan yang sudah matang terlebih dahulu.'
                };
            }
            const yaw = w.root.rotation.y || 0;
            const fx = Math.sin(yaw), fz = Math.cos(yaw);
            let blockedCamp = null;
            for (const d of [1.55, 1.15, 0.85]) {
                const tx = p.x + fx * d, tz = p.z + fz * d;
                if (!this.isDrySpot(tx, tz)) continue;
                const nearC = this.nearbyCampAt(tx, tz, COOK_CAMP_CLEAR);
                if (!nearC) return { ok: true, x: tx, z: tz };
                if (!blockedCamp) blockedCamp = nearC;
            }
            if (blockedCamp) {
                const isOwn = blockedCamp.owner === 'local';
                return {
                    ok: false,
                    nearCamp: true,
                    title: 'Terlalu Dekat Api Unggun Lain',
                    short: isOwn
                        ? 'Terlalu dekat dengan tempat masakmu · Menjauhlah sedikit'
                        : 'Terlalu dekat dengan tempat masak pemain lain · Cari area kosong',
                    reason: isOwn
                        ? 'Area ini terlalu dekat dengan tempat masakmu yang sudah ada. Menjauhlah sedikit ke area kosong terlebih dahulu.'
                        : 'Area ini terlalu dekat dengan tempat masak pemain lain. Menjauhlah sedikit ke area kosong terlebih dahulu.'
                };
            }
            return {
                ok: false,
                nearWater: true,
                title: 'Tidak Bisa Memasak di Dekat Air',
                short: 'Tidak bisa memasak di dekat air · Pindah ke tanah kering',
                reason: 'Area ini terlalu dekat dengan air atau sungai. Menjauhlah ke tanah kering terlebih dahulu untuk menyalakan api unggun.'
            };
        },

        // Dipanggil dari tab Tas saat player memilih "Masak" pada ikan
        spawnFromBag(item) {
            const w = window.wolfCharacter;
            const F = window.PandoraFishing;
            if (!item || !w || !w.root) return false;
            const chk = this.canSpawnHere();
            if (!chk.ok) {
                if (F && F.toast) {
                    F.toast(
                        chk.title || 'Tidak bisa memasak di sini',
                        chk.reason || 'Cari tempat kering yang jauh dari sungai dan api unggun lain',
                        'warn'
                    );
                }
                return false;
            }
            // memasak = tangan kosong: joran disimpan dulu (mode hand), seperti saat makan
            if (F && F.state && F.state !== 'none' && F.unequip) F.unequip(true);
            if (chk.addTo) return this.addFishToCamp(chk.addTo, item);
            const yaw = w.root.rotation.y || 0;
            const p = w.root.position;

            const tx = chk.x, tz = chk.z;
            const ty = this.groundAt(tx, tz, p.y);
            // Batasi jumlah rak lokal agar tetap ringan (sinkron hapus ke pemain lain juga)
            const locals = this.camps.filter(c => c.owner === 'local' && !c.dissolving);
            if (locals.length >= COOK_MAX_LOCAL) {
                const old = locals.find(c => !this.eatOf(c));
                if (old) {
                    this.removeCamp(old);
                    if (isOnline()) PandoraNet.sendEvent('fcrm', { cid: old.id, st: window.currentStageId || null });
                }
            }

            const me = (window.PandoraNet && PandoraNet.myId) ? String(PandoraNet.myId).slice(-6) : 'l';
            const id = 'cook_' + me + '_' + (this.seq++) + '_' + Math.random().toString(36).slice(2, 6);
            const ry = yaw;
            this.spawnCamp({ id, x: tx, y: ty, z: tz, ry, f: [[0, item.sp, item.cm, item.kg, 0]], owner: 'local' }).then((camp) => {
                if (camp) this.broadcast(camp);
            });
            // tanpa notifikasi besar: panel tungku langsung muncul di dekat api
            if (F && F.sound) F.sound('thud', 0.4);
            return true;
        },

        // ikan dari tas ditambahkan ke tungku sendiri (slot kosong berikutnya, tali baru di palang)
        addFishToCamp(c, item) {
            if (!c || c.dissolving || c.owner !== 'local' || !item) return false;
            const fi = this.attachFish(c, item.sp, item.cm, item.kg, 0);
            if (!fi) return false;
            if (isOnline()) {
                PandoraNet.sendEvent('fcadd', { cid: c.id, sl: fi.slot, sp: fi.sp, cm: Math.round(+item.cm || 35), kg: +(+fi.kg).toFixed(2), ck: 0, st: window.currentStageId || null });
            }
            const F = window.PandoraFishing;
            if (F && F.sound) F.sound('thud', 0.35);
            this.flashPanel(fi.slot, 'add');
            return true;
        },

        // masak ikan mentah dari tas langsung dari panel tungku
        cookFromBag(c, item) {
            const B = window.PandoraFishBag, F = window.PandoraFishing;
            if (!B || !item || item.ck != null) return false;
            if (!this.addFishToCamp(c, item)) return false;
            const items = B.items();
            const idx = items.indexOf(item);
            if (idx >= 0) items.splice(idx, 1);
            if (B.creel && B.creel.show === item.id) B.creel.show = null;
            if (F) { F.saveCreel(); if (F.updateCreelBadge) F.updateCreelBadge(); }
            return true;
        },

        campPayload(c) {
            return {
                cid: c.id,
                x: +c.x.toFixed(2), y: +c.y.toFixed(2), z: +c.z.toFixed(2),
                ry: +c.ry.toFixed(2),
                f: this.liveFishes(c).map(fi => [fi.slot, fi.sp, Math.round(+fi.cm || 35), +(+fi.kg).toFixed(2), +fi.done.toFixed(2)])
            };
        },

        // Catatan: server menimpa field "id" dengan id pengirim, jadi id rak dikirim lewat "cid"
        broadcast(camp) {
            if (isOnline()) {
                PandoraNet.sendEvent('fcook', Object.assign(this.campPayload(camp), { st: window.currentStageId || null }));
            }
        },

        // Kolisi presisi berbasis Oriented Bounding Box (OBB) mengikuti rotasi aktual rak wood-cook
        resolveCollision(pos, radius = 0.36) {
            if (!pos || !this.camps.length) return false;
            let hit = false;
            const r = Math.max(0.22, radius || 0.36);
            for (let i = 0; i < this.camps.length; i++) {
                const c = this.camps[i];
                if (!c || !c.group || !c.group.visible || c.dissolving) continue;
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
                // Kirim daftar rak MILIK SENDIRI ke pemain yang baru bergabung (tiap pemain mengirim miliknya -> tanpa duplikasi)
                if (!isOnline()) return;
                const list = this.camps.filter(c => c.owner === 'local' && !c.dissolving).map(c => this.campPayload(c));
                if (list.length) PandoraNet.sendEvent('fcsync', { list, st: myStage }, msg.id);
                return;
            }
            if ((msg.st || null) !== myStage) return;
            if (ev === 'fcbag') { this.startRemoteBagEat(msg.id, msg); return; }
            if (ev === 'fcsync' && Array.isArray(msg.list)) {
                msg.list.forEach((item) => {
                    const cid = item && (item.cid || item.id);
                    if (!cid) return;
                    this.queueCamp({
                        id: cid, x: +item.x || 0, y: +item.y || 0, z: +item.z || 0, ry: +item.ry || 0,
                        f: item.f, sp: item.sp || null, cm: +item.cm || 35, kg: +item.kg || 0, ck: +item.ck || 0, owner: msg.id || 'remote'
                    });
                });
                return;
            }
            const cid = msg.cid || msg.id;
            if (!cid) return;
            if (ev === 'fcrm') {
                this.pending.delete(cid);
                const ex = this.camps.find(c => c.id === cid);
                if (ex) this.removeCamp(ex);
                return;
            }
            if (ev === 'fcadd') {
                // pemilik tungku menambah ikan di slot berikutnya
                const item = [msg.sl, msg.sp, msg.cm, msg.kg, msg.ck];
                const ex = this.camps.find(c => c.id === cid);
                if (ex) { if (!ex.dissolving) this.applyFishList(ex, [item]); return; }
                const pend = this.pending.get(cid);
                if (pend) {
                    const list = this.optsFish(pend).filter(it => it[0] !== item[0]);
                    list.push(item);
                    pend.f = list;
                }
                return;
            }
            const sl = msg.sl != null ? (+msg.sl | 0) : 0;
            if (ev === 'fceatreq') {
                // Saya wasit: pemain msg.id minta memakan / menyimpan ikan di slot ini
                const ex = this.camps.find(c => c.id === cid);
                const fi = ex && ex.slots[sl];
                const mine = fi && ((this.eat && this.eat.fish === fi) || (this.storeReq && this.storeReq.fish === fi));
                const free = fi && !ex.dissolving && !fi.claimedBy && !mine && !this.eatOfFish(fi);
                if (!free) {
                    PandoraNet.sendEvent('fceatno', { cid, sl, by: (fi && fi.claimedBy) || (mine ? PandoraNet.myId : '') }, msg.id);
                    return;
                }
                fi.claimedBy = msg.id;
                const ck = msg.ck != null && isFinite(+msg.ck) ? +msg.ck : +fi.done.toFixed(2);
                PandoraNet.sendEvent('fceat', { cid, sl, eid: msg.id, ck, store: msg.store ? 1 : 0, st: myStage });
                this.applyRemoteEat(ex, fi, msg.id, ck, !!msg.store);      // siaran sendiri tidak kembali ke pengirim
                return;
            }
            if (ev === 'fceatno' && this.storeReq && this.storeReq.camp.id === cid && this.storeReq.fish.slot === sl) {
                // kalah cepat menyimpan: ikan kembali seperti semula di rak
                const fi = this.storeReq.fish;
                this.storeReq = null;
                fi.taken = false;
                const F = window.PandoraFishing;
                if (F && F.toast) F.toast('Ikan sudah diambil', 'Ikan ini sedang diambil ' + this.playerName(msg.by), 'warn');
                return;
            }
            if (ev === 'fceatno') {
                // kalah cepat: tangan ditarik kembali sebelum mengambil ikan
                const e = this.eat;
                if (e && e.camp && e.camp.id === cid && e.fish && e.fish.slot === sl && !e.grabbed) {
                    e.denied = true;
                    this.endEat(e, true);
                    const F = window.PandoraFishing;
                    if (F && F.toast) F.toast('Ikan sudah diambil', 'Ikan ini sedang dimakan ' + this.playerName(msg.by), 'warn');
                }
                return;
            }
            if (ev === 'fceatx') {
                // pemain itu batal makan sebelum mengambil ikan: lepaskan klaimnya
                const ex = this.camps.find(c => c.id === cid);
                const fi = ex && ex.slots[sl];
                if (!fi) return;
                const re = this.remoteEats.get(msg.id);
                if (re && re.fish === fi && !re.grabbed) { re.cancelled = true; this.endEat(re, true); }
                if (fi.claimedBy === msg.id) fi.claimedBy = null;
                if (!ex.dissolving && !this.eatOfFish(fi) && fi.mesh) {
                    fi.taken = false;
                    fi.mesh.visible = true;
                    if (fi.rope) fi.rope.visible = true;
                }
                return;
            }
            if (ev === 'fceat') {
                // Ikan di slot ini resmi dimakan / disimpan pemain eid
                const eid = msg.eid || msg.id;
                const ex = this.camps.find(c => c.id === cid);
                if (!ex) {
                    const pend = this.pending.get(cid);
                    if (pend) pend.f = this.optsFish(pend).filter(it => it[0] !== sl);
                    return;
                }
                const fi = ex.slots[sl];
                if (!fi) return;
                if (window.PandoraNet && eid === PandoraNet.myId) {
                    // persetujuan untuk saya
                    if (this.storeReq && this.storeReq.fish === fi) { fi.claimedBy = eid; this.doStore(ex, fi, this.storeReq.ck); return; }
                    if (this.eat && this.eat.fish === fi) this.eat.pending = false;
                    fi.claimedBy = eid;
                    return;
                }
                // saya ikut meminta ikan yang sama tapi kalah cepat
                if (this.storeReq && this.storeReq.fish === fi) {
                    this.storeReq = null;
                    const F = window.PandoraFishing;
                    if (F && F.toast) F.toast('Ikan sudah diambil', 'Ikan ini diambil ' + this.playerName(eid), 'warn');
                }
                const e = this.eat;
                if (e && e.fish === fi) {
                    if (e.grabbed) return;      // (tidak terjadi dengan wasit; jaga-jaga)
                    e.denied = true;
                    this.endEat(e, true);
                    const F = window.PandoraFishing;
                    if (F && F.toast) F.toast('Ikan sudah diambil', 'Ikan ini dimakan ' + this.playerName(eid), 'warn');
                }
                this.applyRemoteEat(ex, fi, eid, msg.ck, !!msg.store);
                return;
            }
            if (ev === 'fcck' && Array.isArray(msg.list)) {
                // kematangan dari pemilik rak (sumber kebenaran): [cid, slot, done] (format lama: [cid, done])
                for (const it of msg.list) {
                    if (!Array.isArray(it)) continue;
                    const c = this.camps.find(x => x.id === it[0]);
                    if (!c || c.dissolving) continue;
                    const slot = it.length >= 3 ? (+it[1] | 0) : 0;
                    const v = +(it.length >= 3 ? it[2] : it[1]);
                    const fi = c.slots[slot];
                    if (!fi || fi.taken) continue;
                    if (isFinite(v)) fi.doneNet = Math.min(COOK_BAR_MAX, v);
                }
                return;
            }
            if (ev === 'fcook') {
                this.queueCamp({
                    id: cid,
                    x: +msg.x || 0, y: +msg.y || 0, z: +msg.z || 0, ry: +msg.ry || 0,
                    f: msg.f, sp: msg.sp || null, cm: +msg.cm || 35, kg: +msg.kg || 0, ck: +msg.ck || 0,
                    owner: msg.id || 'remote'
                });
            }
        },

        // Ikan ini dimakan / disimpan pemain lain (eid): animasi diputar di karakter itu, ikan lepas dari tungku
        applyRemoteEat(ex, fi, eid, ck, store) {
            fi.claimedBy = eid;
            if (this.eatOfFish(fi) || ex.dissolving) return;
            if (ck != null && isFinite(+ck)) fi.done = +ck;
            fi.taken = true;
            // disimpan ke tas pemain itu: ikan langsung hilang dari rak (tanpa animasi makan)
            if (!store && this.startRemoteEat(ex, fi, eid)) return;
            // karakter pemain itu tidak terlihat / jauh: ikan hilang saja
            this.releaseFish(ex, fi, 1.2);
        },

        // animasi makan (lokal / pemain lain) yang sedang memakai rak ini
        eatOf(camp) {
            if (this.eat && this.eat.camp === camp) return this.eat;
            if (this.remoteEats.size) for (const e of this.remoteEats.values()) if (e.camp === camp) return e;
            return null;
        },

        removeCamp(camp) {
            const idx = this.camps.indexOf(camp);
            if (idx >= 0) this.camps.splice(idx, 1);
            const eat = this.eatOf(camp);
            if (eat && !eat.grabbed) this.endEat(eat, true);
            if (camp && camp.group && typeof scene !== 'undefined') {
                scene.remove(camp.group);
                // Material api, rak, tali & lilitan palang dibagi bersama: hanya milik rak ini yang dibuang
                if (camp.fire && camp.fire.geos) camp.fire.geos.forEach(g => g.dispose());
                if (camp.dissolving) camp.dissolving.mats.forEach(m => m.dispose());
                for (const fi of this.fishes(camp)) {
                    const e = this.eatOfFish(fi);
                    if (e && e.grabbed) continue;    // mesh di tangan pemain: dibuang animasi makan
                    if (e) this.endEat(e, true);
                    this.disposeFish(camp, fi);
                }
                if (camp.barEl) { camp.barEl.remove(); camp.barEl = null; }
            }
        },

        clear() {
            while (this.camps.length) this.removeCamp(this.camps[0]);
            this.pending.clear();
            this.syncedRoom = '';
        },

        // Preload wood-cook.glb + bake noise api & partikel + burn/kompilasi seluruh shader (rak ber-cahaya-api,
        // varian dissolve, debu, bayangan panggang, lidah api, bara, pendar tanah, percikan, asap, tali, ikan matang)
        // di awal game agar tidak ada patah frame saat api dinyalakan, ikan dimakan, atau rak memudar
        async warmup() {
            if (this._warmed) return;
            const tpl = await this.preload();
            if (!tpl || typeof scene === 'undefined' || typeof renderer === 'undefined' || typeof camera === 'undefined') return;
            const tmp = new THREE.Group();
            tmp.name = 'WoodCookWarmupTemp';
            const rack = tpl.wrap.clone(true);
            rack.rotation.y = tpl.rotBaseY;
            const fire = this.buildFire(tpl.fireBaseY);
            const lash = new THREE.Mesh(tpl.lashGeo, getRopeMat());
            tmp.add(rack, fire.group, lash);
            const extraMats = [];
            if (tpl.rackMesh) {
                const dm = makeRackDissolveMat(tpl.rackMesh.material);
                const dis = new THREE.Mesh(tpl.rackMesh.geometry, dm);
                dis.scale.setScalar(tpl.dustScale || 1);
                tmp.add(dis);
                extraMats.push(dm);
                if (tpl.dustGeo) {
                    const pm = makeDustMat({ value: 0.5 }, tpl.dustScale || 1);
                    dis.add(new THREE.Points(tpl.dustGeo, pm));
                    extraMats.push(pm);
                }
            }
            let fishMesh = null;
            try {
                const F = window.PandoraFishing;
                if (F && F.buildCatchMesh) {
                    // ikan matang (klon material) versi Terra Paint bila tersedia, juga versi cadangan
                    const ki = speciesIndex('Mas');
                    [ki >= 0 ? ki : null, null].forEach((k, i) => {
                        if (i === 1 && ki < 0) return;
                        const fm = F.buildCatchMesh(k, 'Mas');
                        if (fm.material && fm.material.clone) { fm.material = fm.material.clone(); extraMats.push(fm.material); }
                        tmp.add(fm);
                        if (!fishMesh) fishMesh = fm;
                    });
                }
            } catch (_) { fishMesh = null; }
            if (window.PandoraVitals && PandoraVitals.ensureCrumbs) {
                const cr = PandoraVitals.ensureCrumbs();
                if (cr) { cr.removeFromParent && cr.removeFromParent(); tmp.add(cr); }
            }
            tmp.position.set(0, -500, 0);
            tmp.traverse((o) => { o.frustumCulled = false; });
            scene.add(tmp);
            try {
                renderer.compile(scene, camera);
            } catch (_) {}
            scene.remove(tmp);
            if (window.PandoraVitals && PandoraVitals.crumbsPts && PandoraVitals.crumbsPts.parent) PandoraVitals.crumbsPts.parent.remove(PandoraVitals.crumbsPts);
            fire.geos.forEach(g => g.dispose());
            // Material warmup TIDAK di-dispose: Three.js membuang program shader begitu material terakhir pemakainya
            // di-dispose, sehingga burn jadi sia-sia. Disimpan agar program dissolve / debu / ikan matang tetap hidup.
            this._keepMats = extraMats;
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
            const sr = this.storeReq;
            if (sr) {
                if (this.camps.indexOf(sr.camp) < 0 || sr.camp.dissolving || sr.camp.slots[sr.fish.slot] !== sr.fish) this.storeReq = null;
                else if (performance.now() - sr.at > 1600) {
                    sr.fish.claimedBy = isOnline() ? PandoraNet.myId : null;
                    if (isOnline()) PandoraNet.sendEvent('fceat', { cid: sr.camp.id, sl: sr.fish.slot, eid: PandoraNet.myId, ck: sr.ck, store: 1, st: window.currentStageId || null });
                    this.doStore(sr.camp, sr.fish, sr.ck);
                }
            }
            const dt = Math.min(Math.max(delta || 0.016, 1e-4), 0.05);

            // Antrian rak dari jaringan: maksimal satu rak dibangun per frame setelah GLB siap (sekali muat untuk semua)
            if (this.pending.size && this.template) {
                const it = this.pending.entries().next().value;
                this.pending.delete(it[0]);
                this.buildCampNow(it[1]);
            }

            this.updateEats(dt);
            if (!this.camps.length) { this.updateEatPrompt(null); this.updatePanel(null); return; }

            // pemilik rak mengirim kematangan berkala, pemain lain menyamakan diri (koreksi halus, tanpa loncat)
            this.ckSendT = (this.ckSendT || 0) - dt;
            if (this.ckSendT <= 0) {
                this.ckSendT = 3;
                if (isOnline()) {
                    const list = [];
                    for (const c of this.camps) {
                        if (c.owner !== 'local' || c.dissolving) continue;
                        for (const fi of this.liveFishes(c)) list.push([c.id, fi.slot, +fi.done.toFixed(3)]);
                    }
                    if (list.length) PandoraNet.sendEvent('fcck', { list, st: window.currentStageId || null });
                }
            }

            // Seluruh animasi api berjalan di GPU: CPU hanya memajukan waktu & satu nilai kedip bersama
            FIRE_FX.uTime.value = (FIRE_FX.uTime.value + dt) % 1000;
            const t = FIRE_FX.uTime.value;
            const fl = Math.sin(t * 11.3) * 0.09 + Math.sin(t * 23.7) * 0.05 + Math.cos(t * 6.1) * 0.07;
            FIRE_FX.uGlow.value = 0.92 + fl;
            let vw = window.innerWidth, vh = window.innerHeight;
            if (typeof renderer !== 'undefined' && renderer.domElement) {
                FIRE_FX.uViewH.value = renderer.domElement.height || 800;
                const r = renderer.domElement.getBoundingClientRect();
                vw = r.width || vw; vh = r.height || vh;
            }
            const cam = typeof camera !== 'undefined' ? camera : null;
            const play = typeof isPlayMode !== 'undefined' && isPlayMode;
            const bagOpen = !!(window.PandoraFishBag && PandoraFishBag.isOpen);
            const far2 = COOK_FX_FAR * COOK_FX_FAR, rackFar2 = COOK_RACK_FAR * COOK_RACK_FAR;

            for (let i = this.camps.length - 1; i >= 0; i--) {
                const c = this.camps[i];
                if (c.dissolving) {
                    if (this.updateDissolve(c, dt)) { this.removeCamp(c); continue; }
                } else if (cam) {
                    // Rak jauh disembunyikan seluruhnya (mesh rak padat), efek api lebih dulu (hemat fill-rate)
                    const dx = cam.position.x - c.x, dz = cam.position.z - c.z;
                    const d2 = dx * dx + dz * dz;
                    c.group.visible = d2 < rackFar2;
                    c.fire.group.visible = d2 < far2;
                }

                // Ikan menggantung: ayunan halus, kematangan bertambah, warna matang -> gosong
                for (let si = 0; si < COOK_SLOTS; si++) {
                    const fi = c.slots[si];
                    if (!fi || fi.taken || !fi.mesh) continue;
                    if (!c.dissolving) {
                        fi.done = Math.min(COOK_BAR_MAX, fi.done + dt / COOK_SECS);
                        if (fi.doneNet != null) {
                            fi.doneNet = Math.min(COOK_BAR_MAX, fi.doneNet + dt / COOK_SECS);
                            const err = fi.doneNet - fi.done;
                            fi.done += Math.abs(err) > 0.15 ? err : err * Math.min(1, dt * 2);
                        }
                    }
                    fi.pivot.rotation.z = Math.sin(t * 1.7 + fi.swayPh) * 0.035;
                    fi.pivot.rotation.x = Math.cos(t * 1.3 + fi.swayPh) * 0.025;
                    // putaran kecil saja: ikan berjejer tidak saling menembus
                    fi.pivot.rotation.y = Math.sin(t * 0.6 + fi.swayPh) * 0.12;
                    this.shadeFish(fi);
                    if (fi.mesh.material && fi.mesh.material.emissive) {
                        const g = FIRE_FX.uGlow.value * (1 - Math.min(1, Math.max(0, fi.done - COOK_PERFECT_END) * 2.2));
                        fi.mesh.material.emissive.setRGB(0.12 * g, 0.04 * g, 0.006);
                    }
                }
                this.updateBar(c, play && !bagOpen ? cam : null, vw, vh);
            }
            this.updateEatPrompt(this.nearestEdible());
            this.updatePanel(play && !bagOpen ? cam : null);
        }
    };
    PandoraFishCook.pending = new Map();
    PandoraFishCook.remoteEats = new Map();
    PandoraFishCook._up = new THREE.Vector3(0, 1, 0);
    ['_v1', '_v2', '_v3', '_v4', '_v5', '_v6', '_v7', '_v8', '_v9', '_v10', '_v11', '_v12', '_v13', '_v14', '_v15'].forEach(k => { PandoraFishCook[k] = new THREE.Vector3(); });
    PandoraFishCook._q1 = new THREE.Quaternion();
    PandoraFishCook._q2 = new THREE.Quaternion();
    PandoraFishCook._q3 = new THREE.Quaternion();
    PandoraFishCook._v7b = new THREE.Vector3();
    PandoraFishCook._v8b = new THREE.Vector3();
    PandoraFishCook._m1 = new THREE.Matrix4();

    window.PandoraFishCook = PandoraFishCook;

    // G = simpan ikan bakar di rak terdekat ke tas
    window.addEventListener('keydown', (e) => {
        if (e.code !== 'KeyG' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
        const tag = e.target && e.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
        if (window.PandoraFishBag && PandoraFishBag.isOpen) return;
        if (PandoraFishCook.tryStore()) e.preventDefault();
    });

    /* =========================================================
       HP PEMAIN (bar tengah bawah, senada HUD memancing)
       - Memakai PlayerHealthState yang sama dengan sistem combat (heal / damage tetap tersambung).
       - HP berkurang perlahan seiring waktu (lapar); makan ikan bakar memulihkannya sesuai bobot ikan.
       - Tidak mematikan: HP lapar berhenti di 1 (bar berdenyut merah sebagai peringatan).
       - DOM hanya diperbarui saat nilainya berubah (ringan).
       ========================================================= */
    const VITAL_DRAIN = 100 / 1500;  // lapar perlahan: 100 HP habis dalam ~25 menit tanpa makan
    const VITAL_FLOOR = 1;
    const VITAL_BLUR_HP = 15;        // di bawah ini pandangan sering rabun
    const VITAL_BLUR_PX = 4;         // kabur maksimum (px pada layar setinggi 900); bekas bayangan menambah kesan rabun
    const PandoraVitals = {
        el: null, fill: null, ghost: null, val: null, pop: null,
        shownPct: -1, shownVal: -1, warned: false, ghostT: 0, ghostPct: 100,
        crumbsPts: null, crumbsData: null, crumbsT: 0,

        build() {
            if (this.el) return;
            const el = document.createElement('div');
            el.id = 'vital-hp';
            el.innerHTML =
                '<span class="vh-ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.9 4.5c2.1 0 3.6 1.1 5.1 2.9 1.5-1.8 3-2.9 5.1-2.9 3.9 0 6 3.9 4.5 7.3C19.5 16.4 12 21 12 21z"/></svg></span>' +
                '<div class="vh-track"><i class="vh-ghost"></i><i class="vh-fill"></i><i class="vh-notch"></i></div>' +
                '<span class="vh-val"><b>100</b><em>/100</em></span>' +
                '<span class="vh-pop"></span>';
            document.body.appendChild(el);
            this.el = el;
            this.fill = el.querySelector('.vh-fill');
            this.ghost = el.querySelector('.vh-ghost');
            this.val = el.querySelector('.vh-val b');
            this.max = el.querySelector('.vh-val em');
            this.pop = el.querySelector('.vh-pop');
            this.ensureTrail();
        },

        // ---------- Bekas bayangan saat rabun (afterimage) ----------
        // Frame sebelumnya disimpan ke tekstur lalu dicampur ke frame berikutnya: objek meninggalkan bekas di posisi
        // lamanya yang memanjang saat kamera / pemain bergerak. Hanya aktif selama episode rabun (HP < 15).
        ensureTrail() {
            if (this.trail || typeof renderer === 'undefined') return this.trail;
            const mat = new THREE.ShaderMaterial({
                uniforms: { tHist: { value: null }, uK: { value: 0 }, uZoom: { value: 1 } },
                vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
                // tanpa tonemapping/encoding: isi tekstur sudah warna akhir layar
                fragmentShader: 'uniform sampler2D tHist; uniform float uK, uZoom; varying vec2 vUv;' +
                    'void main(){ vec2 uv = (vUv - 0.5) / uZoom + 0.5; gl_FragColor = vec4(texture2D(tHist, uv).rgb, uK); }',
                transparent: true, depthTest: false, depthWrite: false, toneMapped: false
            });
            const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
            quad.frustumCulled = false;
            const sc = new THREE.Scene();
            sc.add(quad);
            const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
            this.trail = { mat, scene: sc, cam, tex: null, w: 0, h: 0, valid: false, pos: new THREE.Vector2(), size: new THREE.Vector2() };
            try { renderer.compile(sc, cam); } catch (e) { /* dikompilasi saat pertama dipakai */ }
            return this.trail;
        },

        // Dipanggil render loop setelah frame permainan tergambar ke layar
        afterRender(dt) {
            const amt = this.blur ? this.blur.amt : 0;
            const T = this.trail;
            if (!T) return;
            if (!(amt > 0.03)) { T.valid = false; return; }
            const sz = renderer.getDrawingBufferSize(T.size);
            if (!T.tex || T.w !== sz.x || T.h !== sz.y) {
                if (T.tex) T.tex.dispose();
                T.tex = new THREE.DataTexture(null, sz.x, sz.y, THREE.RGBFormat);
                T.tex.minFilter = T.tex.magFilter = THREE.LinearFilter;
                T.tex.generateMipmaps = false;
                T.tex.needsUpdate = true;
                T.w = sz.x; T.h = sz.y;
                T.valid = false;
                T.mat.uniforms.tHist.value = T.tex;
            }
            if (T.valid) {
                // bobot bekas per frame, tidak bergantung FPS: makin rabun makin panjang bekasnya
                const k60 = Math.min(0.9, 0.64 + amt * 0.26) * Math.min(1, amt / 0.25);
                const d = Math.min(Math.max(dt || 0.016, 0.004), 0.1);
                T.mat.uniforms.uK.value = Math.pow(k60, d * 60);
                T.mat.uniforms.uZoom.value = 1 + amt * 0.004;      // bekas sedikit "mengembang", kesan pandangan berenang
                renderer.setRenderTarget(null);
                const ac = renderer.autoClear;
                renderer.autoClear = false;
                renderer.render(T.scene, T.cam);
                renderer.autoClear = ac;
            }
            renderer.copyFramebufferToTexture(T.pos, T.tex);
            T.valid = true;
        },

        // Tombol jeda (layar sentuh) terlihat: bar HP diletakkan tepat di kirinya, sejajar tengah -> [ BAR HP ] [ || ]
        // Diukur dari posisi tombol sebenarnya, jadi tidak bergantung media query (tablet / layar hibrida / safe-area)
        dock() {
            const el = this.el, pb = document.getElementById('btn-game-pause');
            let r = null;
            if (pb && getComputedStyle(pb).display !== 'none') {
                r = pb.getBoundingClientRect();
                // ponsel: tombol jeda kini di bawah minimap (kiri), bar HP tetap di kanan atas lewat CSS
                if (!(r.width > 0) || r.left < window.innerWidth / 2) r = null;
            }
            const key = r ? Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.height) + ',' + window.innerWidth + ',' + el.offsetHeight : '';
            if (key === this.dockKey) return;
            this.dockKey = key;
            if (!r) { el.style.right = el.style.top = ''; return; }
            const vw = document.documentElement.clientWidth || window.innerWidth;
            el.style.right = Math.max(0, Math.round(vw - r.left + 8)) + 'px';
            el.style.top = Math.round(r.top + (r.height - (el.offsetHeight || 22)) / 2) + 'px';
        },

        update(dt) {
            const H = typeof PlayerHealthState !== 'undefined' ? PlayerHealthState : null;
            const play = typeof isPlayMode !== 'undefined' && isPlayMode;
            if (!H) return;
            if (!this.el) { if (!play) return; this.build(); }
            document.body.classList.toggle('vital-hp-on', play);
            if (!play) { this.warned = false; this.updateBlur(0, null, false); return; }
            dt = Math.min(Math.max(dt || 0.016, 0), 0.1);
            this.dockT = (this.dockT || 0) - dt;
            if (this.dockT <= 0) { this.dockT = 0.25; this.dock(); }

            const cine = (typeof CinematicManager !== 'undefined' && CinematicManager.isPlaying) || document.body.classList.contains('boss-kill-cam');
            if (!H.isDead && !cine && H.current > VITAL_FLOOR) {
                H.current = Math.max(VITAL_FLOOR, H.current - VITAL_DRAIN * dt);
            }
            const pct = Math.max(0, Math.min(100, H.current / H.max * 100));
            const v = Math.ceil(H.current);
            if (v !== this.shownVal) {
                this.shownVal = v;
                this.val.textContent = String(H.isDead ? 0 : v);
                this.max.textContent = '/' + Math.round(H.max);
            }
            if (Math.abs(pct - this.shownPct) > 0.05) {
                const drop = pct < this.shownPct;
                this.shownPct = pct;
                this.fill.style.transform = 'scaleX(' + (pct / 100).toFixed(4) + ')';
                this.el.classList.toggle('low', pct <= 30);
                this.el.classList.toggle('crit', pct <= 12);
                // bar bayangan menyusul pelan setelah HP turun mendadak (kena pukul)
                if (!drop || pct > this.ghostPct) { this.ghostPct = pct; this.ghost.style.transform = 'scaleX(' + (pct / 100).toFixed(4) + ')'; }
                else this.ghostT = 0.45;
            }
            if (this.ghostT > 0) {
                this.ghostT -= dt;
                if (this.ghostT <= 0 || this.ghostPct - pct < 0.6) {
                    this.ghostPct = pct;
                    this.ghost.style.transform = 'scaleX(' + (pct / 100).toFixed(4) + ')';
                }
            } else if (this.ghostPct > pct + 0.6) {
                this.ghostT = 0.45;
            }
            if (pct <= 25 && !this.warned) {
                this.warned = true;
                const F = window.PandoraFishing;
                if (F && F.toast) F.toast('Kamu mulai lapar', 'Masak ikan di api unggun lalu makan untuk memulihkan HP', 'warn');
            } else if (pct > 40) this.warned = false;
            this.updateBlur(dt, H, !cine);
            this.updateCrumbs(dt);
        },

        // HP di bawah 15: pandangan tiba-tiba rabun lalu jernih lagi, berulang sampai makan (HP >= 15).
        // Hanya kanvas 3D yang dikaburkan (sudut pandang pemain); HUD & teks tetap tajam.
        updateBlur(dt, H, allowed) {
            const B = this.blur || (this.blur = { amt: 0, shown: -1, next: 1.2, ep: null, ph: 0 });
            const canvas = typeof renderer !== 'undefined' && renderer.domElement ? renderer.domElement : null;
            const hp = H ? H.current : 100;
            const weak = !!(H && allowed && !H.isDead && hp < VITAL_BLUR_HP);
            let want = 0;
            if (weak) {
                const sev = Math.min(1, (VITAL_BLUR_HP - hp) / VITAL_BLUR_HP);      // 0 di HP 15, 1 di HP 0
                if (!B.ep) {
                    B.next -= dt;
                    if (B.next <= 0) {
                        // episode rabun: makin rendah HP makin sering, lama & pekat
                        B.ep = { t: 0, dur: 1.3 + Math.random() * 1.1 + sev * 0.9, peak: 0.65 + Math.random() * 0.35 };
                    }
                }
                if (B.ep) {
                    const e = B.ep;
                    e.t += dt;
                    const inK = Math.min(1, e.t / 0.38), outK = Math.min(1, Math.max(0, (e.dur - e.t) / 0.7));
                    const env = inK * inK * (3 - 2 * inK) * outK * outK * (3 - 2 * outK);
                    B.ph += dt;
                    const hunt = 0.82 + 0.18 * Math.sin(B.ph * 7.3) * Math.sin(B.ph * 2.9 + 1.1);  // fokus mata "mencari"
                    want = env * e.peak * hunt * (0.55 + 0.45 * sev);
                    if (e.t >= e.dur) {
                        B.ep = null;
                        B.next = (2.6 + Math.random() * 3.6) * (1 - sev * 0.45);
                    }
                }
            } else {
                B.ep = null;
                B.next = 0.8 + Math.random() * 1.2;
            }
            // tidak lagi lemah: kabur memudar cepat
            B.amt = weak ? want : H ? Math.max(0, B.amt - dt * 2.5) : 0;
            if (!canvas) return;
            const scale = Math.max(0.6, Math.min(1.2, (window.innerHeight || 800) / 900));
            const px = Math.round(B.amt * VITAL_BLUR_PX * scale * 4) / 4;       // langkah 0.25 px: gaya CSS jarang berubah
            if (px === B.shown) return;
            B.shown = px;
            canvas.style.filter = px > 0
                ? 'blur(' + px + 'px) brightness(' + (1 - B.amt * 0.16).toFixed(3) + ') saturate(' + (1 - B.amt * 0.35).toFixed(3) + ')'
                : '';
            document.body.classList.toggle('vital-dizzy', px > 0);
            const vg = this.vignette || (this.vignette = (() => {
                const d = document.createElement('div');
                d.id = 'vital-vignette';
                document.body.appendChild(d);
                return d;
            })());
            vg.style.opacity = (B.amt * 0.85).toFixed(3);
        },

        onHeal(gain) {
            if (!this.el) this.build();
            this.pop.textContent = '+' + gain + ' HP';
            this.el.classList.remove('heal');
            void this.el.offsetWidth;  // ulang animasi
            this.el.classList.add('heal');
            // Lepas kelas setelah animasi selesai. Bila dibiarkan, bar HP yang disembunyikan lalu tampil lagi
            // (buka-tutup tas, cinematic) memutar ulang teks "+HP" padahal makannya sudah lama.
            clearTimeout(this._healT);
            this._healT = setTimeout(() => { if (this.el) this.el.classList.remove('heal'); }, 1400);
        },

        // Remah kecil saat menggigit: 18 titik bersama, CPU hanya berjalan ~0.6 detik setelah gigitan
        ensureCrumbs() {
            const N = 18;
            if (!this.crumbsPts) {
                const g = new THREE.BufferGeometry();
                g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
                const m = new THREE.PointsMaterial({ color: 0xc8955a, size: 0.016, sizeAttenuation: true, transparent: true, depthWrite: false });
                this.crumbsPts = new THREE.Points(g, m);
                this.crumbsPts.frustumCulled = false;
                this.crumbsPts.raycast = () => {};
                this.crumbsData = new Float32Array(N * 3);
            }
            return this.crumbsPts;
        },

        crumbs(pos) {
            if (typeof scene === 'undefined' || !pos) return;
            const N = 18;
            this.ensureCrumbs();
            const p = this.crumbsPts.geometry.attributes.position.array, v = this.crumbsData;
            for (let i = 0; i < N; i++) {
                p[i * 3] = pos.x; p[i * 3 + 1] = pos.y; p[i * 3 + 2] = pos.z;
                v[i * 3] = (Math.random() - 0.5) * 0.7; v[i * 3 + 1] = Math.random() * 0.6; v[i * 3 + 2] = (Math.random() - 0.5) * 0.7;
            }
            this.crumbsPts.geometry.attributes.position.needsUpdate = true;
            this.crumbsPts.material.opacity = 1;
            if (!this.crumbsPts.parent) scene.add(this.crumbsPts);
            this.crumbsT = 0.6;
        },

        updateCrumbs(dt) {
            if (!(this.crumbsT > 0) || !this.crumbsPts) return;
            this.crumbsT -= dt;
            const p = this.crumbsPts.geometry.attributes.position.array, v = this.crumbsData;
            for (let i = 0; i < v.length; i += 3) {
                v[i + 1] -= 9.8 * dt;
                p[i] += v[i] * dt; p[i + 1] += v[i + 1] * dt; p[i + 2] += v[i + 2] * dt;
            }
            this.crumbsPts.geometry.attributes.position.needsUpdate = true;
            this.crumbsPts.material.opacity = Math.max(0, this.crumbsT / 0.6);
            if (this.crumbsT <= 0 && this.crumbsPts.parent) this.crumbsPts.parent.remove(this.crumbsPts);
        }
    };
    window.PandoraVitals = PandoraVitals;
})();
