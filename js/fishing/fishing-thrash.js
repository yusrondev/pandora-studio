/* Pandora Fishing — ikan meronta di kail: gerak badan + cipratan & busa di permukaan.
   Dipakai bersama oleh pemancing sendiri (fishing-system.js) dan pemain lain (remote-players.js):
   pemancing hanya mengirim pose dasar ikan, tingkat rontaan (k 0..1) dan hitungan sentakan; tiap layar
   menghitung sendiri goyangan, tetesan, busa dan riak secara realtime, jadi semua pemain melihat hal yang sama
   tanpa mengirim partikel lewat jaringan. */
(function () {
    const _q = new THREE.Quaternion(), _e = new THREE.Euler();
    const clamp = THREE.MathUtils.clamp;
    const rnd = (a, b) => a + Math.random() * (b - a);

    const PandoraFishThrash = {
        // status per ikan (lokal atau milik pemain lain)
        state() {
            return { t: Math.random() * 10, k: 0, slapT: 0, ringT: 0, foamT: 0, mistT: 0, jump: 0, jumpDur: 0, jumpH: 0, jumpIn: false, side: 1, lc: -1 };
        },

        // berat (kg) -> 0..1 bobot visual: 50 g ~0.1, 500 g ~0.5, 2 kg ~0.85, 3 kg ke atas 1
        weightK(kg) {
            return clamp(Math.log10(Math.max(0, kg) * 10 + 1) / 1.6, 0.05, 1);
        },

        // terlalu jauh dari kamera: lewati efek air (hemat tetesan untuk yang terlihat)
        visible(x, z) {
            if (typeof camera === 'undefined') return true;
            return Math.hypot(camera.position.x - x, camera.position.z - z) < 70;
        },

        // Sentakan baru (ikan mulai menarik). breach = ikan melompat keluar air sebentar (ditentukan pemancing).
        lunge(st, x, lvl, z, L, k, breach) {
            const TP = window.TerraPaint;
            st.slapT = 0;
            if (!TP || lvl !== lvl || !this.visible(x, z)) return;
            const pw = 0.35 + k * 0.6;
            if (TP.waterSplash) TP.waterSplash(x, lvl, z, pw * (breach ? 1.2 : 0.75), Math.max(0.06, L * 0.3));
            if (TP.waterFoam) TP.waterFoam(x, z, 0.35 + k * 0.5 + L * 0.4);
            if (TP.waterRing) { TP.waterRing(x, z, 0.6 + k * 0.5); TP.waterRing(x, z, 0.4, 0.25); }
            if (breach) {
                st.jumpDur = 0.5 + L * 0.35;
                st.jump = st.jumpDur;
                st.jumpH = Math.min(1.05, (0.2 + L * 0.55) * (0.6 + k * 0.4));
                st.jumpIn = false;
            }
        },

        // Pose meronta di atas pose dasar (posisi & arah dari simulasi): geleng kepala, berguling memperlihatkan
        // sisi badan, kepala menyentak naik, punggung & ekor menyembul ke permukaan, sesekali melompat keluar air.
        // Mengembalikan lengkung badan tambahan untuk shader ikan.
        pose(st, mesh, lvl, L, k, dt) {
            st.t += dt * (7 + 11 * k);
            const t = st.t;
            let jumpK = 0;
            if (st.jump > 0) {
                st.jump = Math.max(0, st.jump - dt);
                jumpK = 1 - st.jump / st.jumpDur;
                // masuk kembali ke air: cebur besar + busa
                if (jumpK > 0.82 && !st.jumpIn) {
                    st.jumpIn = true;
                    const TP = window.TerraPaint, p = mesh.position;
                    if (TP && lvl === lvl && this.visible(p.x, p.z)) {
                        if (TP.waterSplash) TP.waterSplash(p.x, lvl, p.z, 0.7 + L * 0.6, Math.max(0.07, L * 0.32));
                        if (TP.waterFoam) TP.waterFoam(p.x, p.z, 0.6 + L * 0.5);
                        if (TP.waterNoise) TP.waterNoise(p.x, p.z, 0.6);
                    }
                    if (window.PandoraSFX) PandoraSFX.play('water_splash_small', { pos: p, vol: 0.5 + L * 0.5, rand: 0.1 });
                }
            }
            if (k < 0.01 && jumpK <= 0) return 0;
            const yaw = Math.sin(t) * 0.38 * k + Math.sin(t * 2.3 + 1.3) * 0.08 * k;
            const roll = Math.sin(t * 0.55 + 0.7) * 0.75 * k;
            let pitch = -(Math.max(0, Math.sin(t * 0.47)) * 0.45 * k);
            if (jumpK > 0) {
                // lompatan: lengkung parabola, kepala naik lalu turun menukik
                const arc = 4 * jumpK * (1 - jumpK);
                mesh.position.y = Math.max(mesh.position.y, (lvl === lvl ? lvl : mesh.position.y) + arc * st.jumpH - L * 0.2 * (1 - arc));
                pitch = (jumpK - 0.5) * 1.6;
            } else if (lvl === lvl) {
                // punggung menyembul: makin keras meronta, makin dekat badan ke permukaan
                const top = lvl - L * 0.06;
                if (top > mesh.position.y) mesh.position.y += (top - mesh.position.y) * Math.min(1, k * 0.95);
            }
            _e.set(pitch, yaw, roll, 'YXZ');
            mesh.quaternion.multiply(_q.setFromEuler(_e));
            return Math.sin(t * 1.0 + 0.4) * 0.42 * k + (jumpK > 0 ? Math.sin(jumpK * 18) * 0.35 : 0);
        },

        // Air di sekitar ikan: air putih bergolak (riak & busa dari shader air), kibasan ekor memercik ke samping,
        // busa yang menumpuk dan kabut halus saat rontaan keras.
        water(st, x, z, lvl, h, vx, vz, L, k, depthBelow, dt) {
            const TP = window.TerraPaint;
            if (!TP || lvl !== lvl || !this.visible(x, z)) return;
            const near = clamp(1 - (depthBelow - L * 0.1) / 0.55, 0, 1);
            const fx = Math.cos(h), fz = Math.sin(h);
            // riak V + air putih: laju semu dinaikkan oleh rontaan supaya shader menggambar golakan busa
            if (TP.wakeExtra) {
                const boost = k * 4.2 * (0.4 + near * 0.6);
                const sx = -fz * Math.sin(st.t) * boost * 0.5, sz = fx * Math.sin(st.t) * boost * 0.5;
                TP.wakeExtra(x, z, vx + fx * boost + sx, vz + fz * boost + sz, Math.max(0.06, L * (0.28 + k * 0.25)), (0.35 + 0.65 * near) * (0.55 + k * 0.45));
            }
            if (k < 0.05 || near < 0.15) return;
            const kk = k * near;
            // kibasan ekor: percik ke samping bergantian kiri/kanan dari pangkal ekor
            st.slapT -= dt;
            if (st.slapT <= 0 && TP.waterSpray) {
                st.slapT = rnd(0.55, 0.85) - kk * 0.42;
                st.side = Math.sin(st.t) >= 0 ? 1 : -1;
                const tx = x - fx * L * 0.45, tz = z - fz * L * 0.45;
                const n = Math.round(4 + kk * 14 * (0.5 + L));
                TP.waterSpray(tx, lvl, tz, n, 0.22 + kk * 0.5, -fz * st.side * (0.25 + kk * 0.3) - fx * 0.1, fx * st.side * (0.25 + kk * 0.3) - fz * 0.1);
                if (kk > 0.45) TP.waterSpray(x + fx * L * 0.3, lvl, z + fz * L * 0.3, Math.round(3 + kk * 6), 0.2 + kk * 0.3, fx * 0.15, fz * 0.15);
            }
            st.ringT -= dt;
            if (st.ringT <= 0 && TP.waterRing) {
                st.ringT = 0.45 - kk * 0.25;
                TP.waterRing(x + rnd(-0.1, 0.1) * L, z + rnd(-0.1, 0.1) * L, 0.25 + kk * 0.55);
            }
            // busa menumpuk di titik rontaan
            st.foamT -= dt;
            if (st.foamT <= 0 && kk > 0.3 && TP.waterFoam) {
                st.foamT = 1.1 - kk * 0.5;
                TP.waterFoam(x, z, 0.2 + kk * 0.45 + L * 0.3);
            }
            // kabut & tetes besar saat rontaan paling keras
            st.mistT -= dt;
            if (st.mistT <= 0 && kk > 0.65 && TP.waterSplash) {
                st.mistT = rnd(0.7, 1.2);
                TP.waterSplash(x - fx * L * 0.3, lvl, z - fz * L * 0.3, 0.25 + kk * 0.35, Math.max(0.05, L * 0.22));
            }
        }
    };
    window.PandoraFishThrash = PandoraFishThrash;
})();
