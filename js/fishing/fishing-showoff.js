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
    const lineMat = new THREE.LineBasicMaterial({ color: 0x3a2a18 });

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
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
            const line = new THREE.Line(geo, lineMat);
            line.frustumCulled = false;
            line.visible = false;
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
            // titik ikat di sabuk: sisi luar paha kanan, sedikit di atas sendi
            const A = _d.copy(T).addScaledVector(_r, 0.085 * s);
            A.y += 0.05 * s;
            const L = h.L;
            const R = 0.045 * s + L * 0.48; // tali + setengah badan ikan sampai titik tengah
            if (!h.init || h.C.distanceTo(A) > R * 4) {
                h.C.set(A.x, A.y - R, A.z).addScaledVector(_r, 0.02 * s);
                h.P.copy(h.C);
                h.init = true;
            }
            // bandul verlet: inersia + gravitasi + redaman
            const damp = Math.exp(-dt * 2.2);
            const vx = (h.C.x - h.P.x) * damp, vy = (h.C.y - h.P.y) * damp, vz = (h.C.z - h.P.z) * damp;
            h.P.copy(h.C);
            h.C.x += vx; h.C.y += vy + G * dt * dt; h.C.z += vz;
            const legR = 0.075 * s, thick = 0.025 + L * 0.07;
            for (let it = 0; it < 2; it++) {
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
                // tetap di sisi luar (tidak terselip di antara kedua kaki)
                const side = _up.subVectors(h.C, A).dot(_r);
                if (side < 0.01 * s) h.C.addScaledVector(_r, 0.01 * s - side);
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
            // tali dari sabuk ke mulut ikan
            const pos = h.line.geometry.attributes.position;
            const M = _c.copy(h.C).addScaledVector(_up, L * 0.48);
            pos.setXYZ(0, A.x, A.y, A.z);
            pos.setXYZ(1, M.x, M.y, M.z);
            pos.needsUpdate = true;
        }
    };

    window.PandoraFishShow = PandoraFishShow;
})();
