/* =========================================================
   PEMAIN LAIN (multiplayer)
   - Mengirim keadaan pemain lokal ~15x/detik: posisi, hadap, HP, stage, dan
     bobot + waktu setiap animasi yang sedang aktif.
   - Menampilkan pemain lain memakai model hero yang sama. Animasi tidak
     dijalankan ulang oleh state machine lokal: bobot dan waktu tiap aksi
     disalin dari pengirim, jadi pukulan, tendangan, blok, kena hit, dodge,
     dan gugur terlihat persis seperti di layar pemiliknya.
   - Gerak pemain lain (netcode "entity interpolation" + "dead reckoning"):
     * paket diberi cap waktu pengirim, jadi naik-turunnya jeda jaringan (jitter) tidak ikut
       terlihat sebagai gerak tersendat;
     * posisi digambar sedikit di belakang paket terbaru dan diinterpolasi; jeda ini menyesuaikan
       sendiri dengan kualitas koneksi masing-masing pemain;
     * paket telat: posisi diprediksi dari kecepatan terakhir (maks. ~0,25 dtk) alih-alih berhenti;
     * koreksi saat paket asli tiba dihaluskan sehingga tidak terlihat meloncat.
   ========================================================= */
(function () {
    const SEND_HZ = 15;
    const INTERP_DELAY_MS = 110;        // jeda awal; menyesuaikan jitter tiap pemain
    const INTERP_DELAY_MIN = 75;
    const INTERP_DELAY_MAX = 260;
    const EXTRAP_MAX_MS = 250;          // batas prediksi saat paket terlambat
    const TELEPORT_DIST = 4;            // lompatan sejauh ini = pindah tempat (respawn, portal): tanpa interpolasi
    const VIS_SMOOTH = 16;              // kecepatan tampilan mengejar posisi hasil sampling
    const MAX_SNAPSHOTS = 24;
    const TIME_SNAP_THRESHOLD = 0.22;   // Detik: selisih waktu animasi yang langsung dikoreksi
    const WEIGHT_RATE = 18;             // Kecepatan bobot mengejar bobot pengirim
    const STALE_MS = 6000;              // Tanpa paket selama ini: pemain dianggap terputus/AFK
    const TAG_HEIGHT = 2.35;
    const CULL_RADIUS = 3;              // bola pembatas pemain (m), longgar untuk animasi rebah, lompat, ayunan
    const CULL_HEIGHT = 1;              // tinggi pusat bola dari kaki
    const SPAWN_RING = 2.4;

    const r2 = v => Math.round(v * 100) / 100;
    const r3 = v => Math.round(v * 1000) / 1000;

    function lerpAngle(a, b, t) {
        let d = b - a;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        return a + d * t;
    }

    // Aksi tambahan yang dibuat modul lain hanya saat dipakai (dodge, backflip, ultimate, duduk, jatuh-bangun)
    function lazyClip(key, inst) {
        if (key === 'dodge' && window.PandoraDodge) return PandoraDodge.clip;
        if (key === 'backflip' && window.PandoraBackflip) return PandoraBackflip.clip;
        if (key === 'rageIntro' && window.PandoraUltimate) return PandoraUltimate.rageClip;
        if (key === 'jutsuPose' && window.PandoraUltimate) return PandoraUltimate.jutsuClip;
        if ((key === 'crashFall' || key === 'crashGetUpAligned' || key === 'crashGetUp') && window.PandoraCrashFall && PandoraCrashFall.getRemoteClip) {
            return PandoraCrashFall.getRemoteClip(key, inst);
        }
        if (key === 'stand_to_sitting') {
            const w = window.wolfCharacter;
            if (w && w.actions && w.actions.stand_to_sitting && w.actions.stand_to_sitting.getClip) {
                return w.actions.stand_to_sitting.getClip();
            }
            if (window.PandoraHeroRegistry && PandoraHeroRegistry.heroes) {
                for (const h of Object.values(PandoraHeroRegistry.heroes)) {
                    if (h && h.clips && h.clips.stand_to_sitting) return h.clips.stand_to_sitting;
                }
            }
        }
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

    // ---------- Papan nama (HTML di atas kepala) ----------
    // Bukan sprite 3D: air digambar di pass kedua dan menimpa sprite, jadi nama tampak tenggelam saat
    // pemain berdiri di depan air. Elemen HTML diproyeksikan dari posisi kepala setiap frame.
    let tagLayer = null;
    function nameTagLayer() {
        if (tagLayer && tagLayer.isConnected) return tagLayer;
        tagLayer = document.createElement('div');
        tagLayer.id = 'mp-nametags';
        document.body.appendChild(tagLayer);
        return tagLayer;
    }

    function createNameTag() {
        const root = document.createElement('div');
        root.className = 'mp-nt';
        const head = document.createElement('b');
        // nomor pemain (sama dengan daftar pemain & minimap) dalam lencana pelampung berwarna
        const no = document.createElement('u');
        no.className = 'mp-bob';
        const name = document.createElement('span');
        head.append(no, name);
        const bar = document.createElement('i');
        const fill = document.createElement('span');
        bar.appendChild(fill);
        root.append(head, bar);
        // tersembunyi sampai diproyeksikan pertama kali (kalau tidak, papan nama muncul sesaat di pojok kiri atas)
        root.style.display = 'none';
        nameTagLayer().appendChild(root);
        return { root, name, no, fill, key: '', shown: false };
    }

    function drawNameTag(tag, name, hpPct, isHost, dead, stale, id) {
        const pct = Math.max(0, Math.min(1, hpPct));
        const S = window.PandoraSquad;
        const n = S && id ? S.no(id) : 0;
        const key = name + '|' + Math.round(pct * 100) + '|' + isHost + '|' + dead + '|' + stale + '|' + n;
        if (tag.key === key) return;
        tag.key = key;
        if (tag.name.textContent !== name) tag.name.textContent = name;
        tag.no.textContent = n ? String(n) : '';
        tag.no.hidden = !n;
        if (n) tag.root.style.setProperty('--pc', S.color(n));
        tag.fill.style.width = (pct * 100).toFixed(0) + '%';
        tag.root.classList.toggle('host', isHost);
        tag.root.classList.toggle('dead', dead);
        tag.root.classList.toggle('stale', stale);
        tag.root.classList.toggle('low', pct <= 0.3);
    }

    const _tagV = new THREE.Vector3();
    function placeNameTag(tag, x, y, z) {
        const cam = typeof camera !== 'undefined' ? camera : null;
        if (!cam) return setTagShown(tag, false);
        _tagV.set(x, y, z);
        const dist = cam.position.distanceTo(_tagV);
        _tagV.project(cam);
        if (_tagV.z > 1 || _tagV.z < -1 || Math.abs(_tagV.x) > 1.2 || Math.abs(_tagV.y) > 1.2 || dist > 60) return setTagShown(tag, false);
        setTagShown(tag, true);
        // kanvas di Studio tidak selalu selebar jendela (panel samping): pakai kotak kanvasnya
        const canvas = typeof renderer !== 'undefined' && renderer.domElement ? renderer.domElement : null;
        const rect = canvas ? canvas.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
        const sx = rect.left + (_tagV.x * 0.5 + 0.5) * rect.width;
        const sy = rect.top + (-_tagV.y * 0.5 + 0.5) * rect.height;
        // makin jauh makin kecil, tidak pernah lebih besar dari ukuran aslinya
        const scale = Math.max(0.6, Math.min(1, 9 / Math.max(1, dist)));
        tag.root.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%) scale(${scale.toFixed(3)})`;
        tag.root.style.opacity = dist > 40 ? String(Math.max(0, (60 - dist) / 20)) : '';
    }

    function setTagShown(tag, v) {
        if (tag.shown === v) return;
        tag.shown = v;
        tag.root.style.display = v ? '' : 'none';
    }

    // ---------- Memancing milik pemain lain ----------
    // Tidak ada mesin keadaan di sini: pose tulang hasil IK, letak joran, titik senar, dan ikan disalin dari
    // snapshot pengirim (PandoraFishing.netSnapshot) lalu dihaluskan antar paket.
    const FISH_SMOOTH = 16;
    const _rv1 = new THREE.Vector3(), _rv2 = new THREE.Vector3(), _rv3 = new THREE.Vector3();
    const _rq1 = new THREE.Quaternion(), _rq2 = new THREE.Quaternion();
    const _rUp = new THREE.Vector3(0, 1, 0);

    function fishingAvailable() {
        return typeof FISH_NET_BONES !== 'undefined' && window.PandoraFishingRig && window.PandoraFishingGear && window.PandoraFishing;
    }

    // Rig IK sendiri per pemain: PandoraFishingRig adalah objek tunggal milik pemain lokal
    function makeRig() {
        return Object.assign(Object.create(PandoraFishingRig), {
            character: null, bones: null, hands: null, measure: null,
            base: new Map(), written: new Map(), touched: []
        });
    }

    class RemoteFishing {
        constructor() {
            this.data = null;
            this.rig = null;
            this.rod = null; this.rodId = null; this.skinId = null;
            this.hook = null; this.tackleId = null;
            this.bobber = null; this.sinker = null;
            this.lineRod = null; this.lineFree = null;
            this.fishMesh = null; this.fishKey = '';
            this.quats = null;
            this.pts = null;
            this.crank = 0;
            this.fishPh = 0;
            this.fresh = false;
        }

        push(f) {
            this.data = f || null;
            this.fresh = !!f;
        }

        build() {
            if (this.lineRod) return;
            this.bobber = PandoraFishingGear.buildBobber();
            this.sinker = PandoraFishingGear.buildSinker();
            scene.add(this.bobber, this.sinker);
            const mk = (n) => {
                const line = PandoraFishingGear.makeLine(n);
                scene.add(line);
                return line;
            };
            this.lineFree = mk(FISH_HOOK + 2);
            this.mkLine = mk;
        }

        ensureRod(id, sk) {
            if (!FISHING_ROD_TYPES[id]) id = Object.keys(FISHING_ROD_TYPES)[0];
            sk = window.PandoraRodSkins && PandoraRodSkins.get(id, sk) ? sk : null;
            if (this.rod && this.rodId === id && this.skinId === sk) return;
            if (this.rod) { scene.remove(this.rod.group); this.rod.dispose(); }
            if (this.lineRod) { scene.remove(this.lineRod); this.lineRod.geometry.dispose(); }
            this.rod = PandoraFishingGear.buildRod(id, sk);
            this.rodId = id;
            this.skinId = sk;
            if (this.lineFree && PandoraFishingGear.lineMaterialFor) this.lineFree.material = PandoraFishingGear.lineMaterialFor(sk);
            this.rod.group.traverse(o => { o.raycast = () => {}; });
            scene.add(this.rod.group);
            if (window.TerraPaint && TerraPaint.drawAfterWater) TerraPaint.drawAfterWater(this.rod.group);   // efek skin di atas air sungai
            this.lineRod = this.mkLine(this.rod.guides.length + 2);
            if (PandoraFishingGear.lineMaterialFor) this.lineRod.material = PandoraFishingGear.lineMaterialFor(sk);
        }

        ensureHook(id) {
            if (!FISHING_TACKLE_TYPES[id]) id = 'cacing';
            if (this.hook && this.tackleId === id) return;
            if (this.hook) scene.remove(this.hook.group);
            this.hook = PandoraFishingGear.buildHook(id);
            this.tackleId = id;
            scene.add(this.hook.group);
        }

        ensureFish(k, species) {
            const key = PandoraFishing.catchMeshKey(k >= 0 ? k : null, species);
            if (this.fishMesh && this.fishKey === key) return;
            this.disposeFish();
            this.fishMesh = PandoraFishing.buildCatchMesh(k >= 0 ? k : null, species);
            // mulai tersembunyi: frame pertama update() mengisi pose dasar & lengkung badan dari snapshot
            // (tanpa ini fishBend masih undefined -> NaN di shader dan ikan tidak tergambar sama sekali)
            this.fishMesh.visible = false;
            this.fishKey = key;
            scene.add(this.fishMesh);
        }

        disposeFish() {
            if (!this.fishMesh) return;
            scene.remove(this.fishMesh);
            if (this.fishMesh.geometry) this.fishMesh.geometry.dispose();
            this.fishMesh = null;
            this.fishKey = '';
        }

        hide() {
            this.wasAnchored = false;
            this.fishPrev = null; this.lc = null; this.tk = 0;
            if (this.rig && this.rig.bones) this.rig.release();
            if (!this.lineFree) return;
            if (this.rod) this.rod.group.visible = false;
            if (this.lineRod) this.lineRod.visible = false;
            this.lineFree.visible = false;
            this.bobber.visible = this.sinker.visible = false;
            if (this.hook) this.hook.group.visible = false;
            if (this.fishMesh) this.fishMesh.visible = false;
            this.quats = null;
            this.pts = null;
        }

        // Dipanggil setelah mixer pemain itu diperbarui
        update(dt, inst, visible) {
            const d = this.data;
            if (inst) inst._remoteFishing = !!(d && visible);   // duduk di batu (rock-seat.js): lengan milik joran
            if (!d || !visible || !fishingAvailable() || !inst || !inst.isLoaded) { this.hide(); return; }
            if (!this.rig) this.rig = makeRig();
            const rig = this.rig;
            if (!rig.bind(inst)) { this.hide(); return; }
            this.build();
            this.ensureRod(d.r, d.sk);
            this.ensureHook(d.k);
            const k = this.quats ? 1 - Math.exp(-dt * FISH_SMOOTH) : 1;

            // ----- badan & lengan -----
            rig.beginFrame();
            if (!this.quats) this.quats = FISH_NET_BONES.map(() => new THREE.Quaternion());
            FISH_NET_BONES.forEach((name, i) => {
                const bn = rig.bones[name];
                if (!bn || !Array.isArray(d.q)) return;
                _rq1.set(d.q[i * 4], d.q[i * 4 + 1], d.q[i * 4 + 2], d.q[i * 4 + 3]).normalize();
                const cur = this.quats[i];
                if (k >= 1) cur.copy(_rq1); else cur.slerp(_rq1, k);
                bn.quaternion.copy(cur);
            });
            inst.root.updateMatrixWorld(true);
            if (Array.isArray(d.c)) {
                rig.curlFingers(true, d.c[0] || 0);
                rig.curlFingers(false, d.c[1] || 0);
            }
            rig.endFrame();

            // ----- joran di genggaman -----
            const o = d.o || [0, 0, 0, 1, 0, 0, 0];
            const handBone = rig.bones.rHand;
            const hq = handBone.getWorldQuaternion(_rq1);
            const hp = handBone.getWorldPosition(_rv1);
            const rodQ = _rq2.set(o[0], o[1], o[2], o[3]).normalize().premultiply(hq);
            const rodP = _rv2.set(o[4], o[5], o[6]).applyQuaternion(hq).add(hp);
            const sc = 0.2 + 0.8 * THREE.MathUtils.smoothstep(d.e || 0, 0, 1);
            rodP.addScaledVector(_rv3.set(0, 1, 0).applyQuaternion(rodQ), this.rod.gripY * (1 - sc));
            const g = this.rod.group;
            g.position.copy(rodP);
            g.quaternion.copy(rodQ);
            g.scale.setScalar(sc);
            g.visible = (d.e || 0) > 0.01;
            const b = d.b || [0, 0, 0];
            this.rod.bend(b[0], b[1]);
            if (this.fresh && Math.abs(this.crank - b[2]) > 1.5) this.crank = b[2];
            this.crank += (d.cs || 0) * dt;
            this.rod.setCrank(this.crank);
            g.updateMatrixWorld(true);

            // ----- ikan yang sedang ditarik / diangkat -----
            const f = d.f;
            if (Array.isArray(f) && f.length >= 13) {
                this.ensureFish(f[0], f[1]);
                const m = this.fishMesh;
                const first = !m.visible || !Number.isFinite(this.fishBend);
                m.visible = true;
                const fk = first ? 1 : k;
                // pose dasar dari pemancing (tanpa goyangan), dihaluskan; rontaan ditumpuk di layar ini
                const bp = this.fishBaseP || (this.fishBaseP = new THREE.Vector3());
                const bq = this.fishBaseQ || (this.fishBaseQ = new THREE.Quaternion());
                if (first) { bp.set(f[2], f[3], f[4]); bq.set(f[5], f[6], f[7], f[8]).normalize(); this.fishBend = f[12]; }
                else {
                    bp.lerp(_rv1.set(f[2], f[3], f[4]), fk);
                    bq.slerp(_rq1.set(f[5], f[6], f[7], f[8]).normalize(), fk);
                    this.fishBend += (f[12] - this.fishBend) * k;
                }
                m.position.copy(bp);
                m.quaternion.copy(bq);
                m.scale.setScalar(f[9] || 0.3);
                const L = m.scale.x;
                const FT = window.PandoraFishThrash;
                const st = this.thrashSt || (this.thrashSt = FT ? FT.state() : null);
                const tk = f[13] || 0;
                this.tk = (this.tk || 0) + (tk - (this.tk || 0)) * Math.min(1, dt * (tk > (this.tk || 0) ? 8 : 2.5));
                const TPw = window.TerraPaint;
                const lvl = TPw && TPw.waterLevelAt ? TPw.waterLevelAt(bp.x, bp.z) : NaN;
                // sentakan baru (hitungan dari pemancing berubah): cebur, busa & kemungkinan lompatan yang sama
                if (f[14] != null && f[14] !== this.lc) {
                    if (this.lc != null && tk > 0 && FT && st) FT.lunge(st, bp.x, lvl, bp.z, L, Math.max(tk, 0.6), !!f[15]);
                    this.lc = f[14];
                }
                // ikan yang sedang dilawan pemain lain: riak V, air putih, kibasan ekor & busa seperti di layar pemancingnya
                if (TPw && dt > 0) {
                    const px = this.fishPrev ? this.fishPrev.x : bp.x, pz = this.fishPrev ? this.fishPrev.z : bp.z;
                    const vx = (bp.x - px) / dt, vz = (bp.z - pz) / dt;
                    this.fishV = this.fishV || { x: 0, z: 0 };
                    this.fishV.x += (vx - this.fishV.x) * Math.min(1, dt * 6);
                    this.fishV.z += (vz - this.fishV.z) * Math.min(1, dt * 6);
                    if (lvl === lvl && bp.y < lvl + 0.05 && FT && st) {
                        const h = f.length > 16 ? f[16] : Math.atan2(this.fishV.z, this.fishV.x);
                        FT.water(st, bp.x, bp.z, lvl, h, this.fishV.x, this.fishV.z, L, this.tk, lvl - bp.y, dt);
                    }
                    this.fishPrev = this.fishPrev || new THREE.Vector3();
                    this.fishPrev.copy(bp);
                }
                let extraBend = 0;
                if (FT && st && (this.tk > 0.01 || st.jump > 0)) extraBend = FT.pose(st, m, lvl, L, this.tk, dt);
                const ph = m.userData.ph;
                if (ph) {
                    this.fishPh += dt * (10 + this.tk * 8);
                    ph.array[0] = this.fishPh;
                    ph.array[1] = Math.max(f[10], this.tk * 1.1);
                    ph.array[2] = f[11];
                    ph.array[3] = this.fishBend + extraBend;
                    ph.needsUpdate = true;
                }
            } else if (this.fishMesh) {
                this.fishMesh.visible = false;
                this.fishPrev = null; this.lc = null; this.tk = 0;
            }
            // ----- senar -----
            const n = FISH_HOOK + 1;
            const root = inst.root.position;
            const L = d.l;
            if (!Array.isArray(L) || L.length < n * 3) { this.hide(); return; }
            if (!this.pts) this.pts = Float32Array.from(L);
            else for (let i = 0; i < n * 3; i++) this.pts[i] += (L[i] - this.pts[i]) * k;
            const P = this.pts;
            const fl = d.fl || 0;
            const snapped = !!(fl & 1), bobUp = !!(fl & 2), hookHidden = !!(fl & 4), anchored = !!(fl & 8);
            // ujung senar ditempelkan ke ujung joran di layar ini; koreksi memudar ke arah pelampung bila
            // pelampung sudah di air (tetap di tempatnya), atau menggeser seluruh senar bila masih menggantung
            const tip = this.rod.tip.getWorldPosition(_rv1);
            const dx = tip.x - (root.x + P[0]), dy = tip.y - (root.y + P[1]), dz = tip.z - (root.z + P[2]);
            const world = this._world || (this._world = new Float32Array(n * 3));
            for (let i = 0; i < n; i++) {
                const f = anchored ? Math.max(0, 1 - i / FISH_BOB) : 1;
                world[i * 3] = root.x + P[i * 3] + dx * f;
                world[i * 3 + 1] = root.y + P[i * 3 + 1] + dy * f;
                world[i * 3 + 2] = root.z + P[i * 3 + 2] + dz * f;
            }
            // ikan meronta / melompat di layar ini: ujung senar ditempel ke mulut ikan yang tergambar di sini
            // (goyangannya dihitung lokal, jadi bisa sedikit beda dari layar pemancing)
            const fm = this.fishMesh;
            if (fm && fm.visible && hookHidden && !snapped) {
                fm.updateMatrixWorld(true);
                const mouth = fm.localToWorld(_rv2.set(0, 0, 0.48));
                const h = FISH_HOOK * 3;
                const ddx = mouth.x - world[h], ddy = mouth.y - world[h + 1], ddz = mouth.z - world[h + 2];
                const span = Math.max(1, FISH_HOOK - FISH_BOB);
                for (let i = FISH_BOB + 1; i <= FISH_HOOK; i++) {
                    const w = (i - FISH_BOB) / span;
                    world[i * 3] += ddx * w; world[i * 3 + 1] += ddy * w; world[i * 3 + 2] += ddz * w;
                }
            }
            const vis = (d.e || 0) > 0.01;
            const lr = this.lineRod.geometry.attributes.position;
            const spool = this.rod.reel.spoolFront.getWorldPosition(_rv2);
            lr.setXYZ(0, spool.x, spool.y, spool.z);
            this.rod.guides.forEach((gd, i) => {
                const v = gd.getWorldPosition(_rv2);
                lr.setXYZ(i + 1, v.x, v.y, v.z);
            });
            lr.setXYZ(this.rod.guides.length + 1, tip.x, tip.y, tip.z);
            lr.needsUpdate = true;
            this.lineRod.visible = vis;
            const lf = this.lineFree.geometry.attributes.position;
            const drawN = snapped ? Math.min(n, 8) : n;
            for (let i = 0; i <= n; i++) {
                const j = Math.min(i, drawN - 1);
                lf.setXYZ(i, world[j * 3], world[j * 3 + 1], world[j * 3 + 2]);
            }
            lf.needsUpdate = true;
            this.lineFree.visible = vis && d.e > 0.6;

            // ----- pelampung, pemberat, kail -----
            const rigVis = vis && !snapped && d.e > 0.6;
            this.bobber.visible = this.sinker.visible = rigVis;
            this.hook.group.visible = rigVis && !hookHidden;
            if (rigVis) {
                const at = (i, out) => out.set(world[i * 3], world[i * 3 + 1], world[i * 3 + 2]);
                const eye = at(FISH_BOB, _rv1);
                const axis = _rv3;
                if (bobUp) {
                    const t = performance.now() * 0.001;
                    axis.set(Math.sin(t * 1.3) * 0.04, 1, Math.cos(t * 1.1) * 0.04).normalize();
                } else {
                    at(FISH_BOB - 1, axis).sub(eye);
                    if (axis.lengthSq() < 1e-8) axis.set(0, 1, 0);
                    axis.normalize();
                }
                this.bobber.quaternion.setFromUnitVectors(_rUp, axis);
                this.bobber.position.copy(eye).addScaledVector(axis, FISH_BOBBER_EYE);
                const hook = at(FISH_HOOK, _rv1);
                const up = at(FISH_HOOK - 1, _rv2).sub(hook);
                if (up.lengthSq() < 1e-8) up.set(0, 1, 0);
                this.hook.group.position.copy(hook);
                this.hook.group.quaternion.setFromUnitVectors(_rUp, up.normalize());
                this.sinker.position.copy(at(FISH_SINKER, _rv2));
            }
            // pelampung baru mendarat di air: cipratan + riak (dan di layar host ikan sekitar ikut kaget)
            const TP = window.TerraPaint;
            if (anchored && !this.wasAnchored && rigVis && TP && TP.waterSplash && TP.waterDepthAt) {
                const bx = world[FISH_BOB * 3], bz = world[FISH_BOB * 3 + 2];
                if (TP.waterDepthAt(bx, bz) > 0.12) {
                    const lvl = TP.waterLevelAt(bx, bz);
                    TP.waterSplash(bx, lvl, bz, 0.22, 0.05);
                    TP.waterRing(bx, bz, 0.55);
                    TP.waterRing(bx, bz, 0.35, 0.3);
                    if (TP.waterNoise) TP.waterNoise(bx, bz, 0.35);
                }
            }
            this.wasAnchored = anchored && rigVis;

            this.fresh = false;
        }

        dispose() {
            this.hide();
            if (this.rod) { scene.remove(this.rod.group); this.rod.dispose(); }
            if (this.hook) scene.remove(this.hook.group);
            [this.bobber, this.sinker].forEach(o => o && scene.remove(o));
            [this.lineRod, this.lineFree].forEach(l => { if (l) { scene.remove(l); l.geometry.dispose(); } });
            this.disposeFish();
            this.rod = this.hook = this.bobber = this.sinker = this.lineRod = this.lineFree = null;
        }
    }

    // ---------- Satu pemain lain ----------
    class RemotePlayer {
        constructor(id, char, name) {
            this.id = id;
            this.char = char;
            this.name = name;
            this.snapshots = [];
            this.clockOffset = null;     // waktu lokal - waktu pengirim (estimasi)
            this.jitter = 12;            // ms, rata-rata keterlambatan tak menentu
            this.delay = INTERP_DELAY_MS;
            this.vis = null;             // posisi yang benar-benar digambar (dihaluskan)
            this.anim = {};          // key -> [weight, time, timeScale]
            this.animFresh = false;
            this.lastHeard = performance.now();
            this.hp = 1;
            this.dead = false;
            this.stage = null;
            this.instance = null;
            this.fishing = new RemoteFishing();
            this.hasPebble = false;
            this.pebbleMesh = null;
            this.birdPerch = null;
            this.tag = createNameTag();
            this.tagPos = null;
            this.buildModel();
        }

        buildModel() {
            if (window.PandoraFishShow && this.instance) PandoraFishShow.drop(this.instance);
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
            const prevHadCrashAligned = !!(this.anim && this.anim.crashGetUpAligned);
            const prevSnapR = this.snapshots.length ? this.snapshots[this.snapshots.length - 1].r : (msg.r || 0);
            if (Array.isArray(msg.p)) {
                let at = now;
                if (typeof msg.ts === 'number' && isFinite(msg.ts)) {
                    // Cap waktu pengirim dipetakan ke jam lokal. Offset mengikuti paket tercepat (jeda terkecil)
                    // dan bergeser pelan, sehingga paket yang tertahan di jaringan tetap ditempatkan di waktu kirimnya.
                    const off = now - msg.ts;
                    if (this.clockOffset === null || off < this.clockOffset) this.clockOffset = off;
                    else this.clockOffset += (off - this.clockOffset) * 0.01;
                    at = msg.ts + this.clockOffset;
                    const late = now - at;
                    this.jitter += (Math.min(late, 400) - this.jitter) * 0.08;
                    const want = Math.min(INTERP_DELAY_MAX, Math.max(INTERP_DELAY_MIN, 1000 / SEND_HZ + this.jitter * 2 + 12));
                    this.delay += (want - this.delay) * 0.05;
                }
                const last = this.snapshots[this.snapshots.length - 1];
                if (last && at <= last.at) at = last.at + 1; // urutan waktu harus naik
                const snap = { at, x: msg.p[0], y: msg.p[1], z: msg.p[2], r: msg.r || 0 };
                // Pindah tempat (bangkit, portal, ganti stage): buang riwayat agar tidak terlihat meluncur
                if (last && Math.hypot(snap.x - last.x, snap.z - last.z) > TELEPORT_DIST) {
                    this.snapshots.length = 0;
                    this.vis = null;
                }
                this.snapshots.push(snap);
                if (this.snapshots.length > MAX_SNAPSHOTS) this.snapshots.shift();
            }
            if (Array.isArray(msg.a)) {
                const anim = {};
                msg.a.forEach(entry => {
                    if (Array.isArray(entry) && typeof entry[0] === 'string') anim[entry[0]] = entry;
                });
                // Serah terima atomik crashGetUpAligned -> crashGetUp: geser sudut buffer snapshot agar
                // pemain online lain tidak melihat tubuh berputar 150° selama 110ms interpolasi
                if (prevHadCrashAligned && anim.crashGetUp && !anim.crashGetUpAligned) {
                    const newR = msg.r || 0;
                    let rDiff = newR - prevSnapR;
                    while (rDiff > Math.PI) rDiff -= Math.PI * 2;
                    while (rDiff < -Math.PI) rDiff += Math.PI * 2;
                    for (let i = 0; i < this.snapshots.length - 1; i++) {
                        this.snapshots[i].r += rDiff;
                    }
                    this._snapCrashSwap = true;
                }
                this.anim = anim;
                this.animFresh = true;
            }
            if (typeof msg.hp === 'number') this.hp = msg.hp;
            this.dead = !!msg.d;
            if (msg.st !== undefined) this.stage = msg.st;
            if (msg.c && msg.c !== this.char) this.setChar(msg.c);
            if (msg.a !== undefined || msg.p !== undefined) {
                this.fishing.push(msg.fi);
                this.showFish = Array.isArray(msg.sf) ? msg.sf : null; // ikan yang dipamerkan di pinggang
                this.hasPebble = !!msg.pb;
                this.birdPerch = (msg.bp && typeof msg.bp === 'object') ? msg.bp : null;
                this.seat = (msg.ss && typeof msg.ss === 'object') ? msg.ss : null;
            }
        }

        sampleTransform(now) {
            const snaps = this.snapshots;
            if (snaps.length === 0) return null;
            const renderAt = now - this.delay;
            if (snaps.length === 1 || renderAt <= snaps[0].at) return snaps[0];
            for (let i = snaps.length - 1; i > 0; i--) {
                const a = snaps[i - 1];
                const b = snaps[i];
                if (renderAt >= a.at) {
                    if (renderAt >= b.at) {
                        // Paket terlambat: lanjutkan gerak dengan kecepatan terakhir (dead reckoning), makin
                        // lama makin direm supaya berhenti lembut bila pemain itu memang berhenti / putus
                        const span = Math.max(1, b.at - a.at);
                        const ahead = Math.min(renderAt - b.at, EXTRAP_MAX_MS);
                        if (ahead <= 0 || span > 400 || this.dead) return b;
                        const k = (ahead / span) * (1 - 0.5 * ahead / EXTRAP_MAX_MS);
                        let dr = b.r - a.r;
                        while (dr > Math.PI) dr -= Math.PI * 2;
                        while (dr < -Math.PI) dr += Math.PI * 2;
                        return {
                            x: b.x + (b.x - a.x) * k,
                            y: b.y + Math.max(-0.5, Math.min(0.5, (b.y - a.y) * k)),
                            z: b.z + (b.z - a.z) * k,
                            r: b.r + Math.max(-0.6, Math.min(0.6, dr * k))
                        };
                    }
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
            const clip = lazyClip(key, inst);
            if (inst.actions[key]) return inst.actions[key];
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
                enableViewCulling(inst.root);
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
            // Pastikan klip duduk tersedia & aktif bila pengirim sedang duduk (ss.s === 1)
            const seatForced = !!(this.seat && this.seat.s === 1 && !this.anim.stand_to_sitting);
            if (seatForced || this.anim.stand_to_sitting) this.ensureLazyAction('stand_to_sitting');
            if (window.PandoraRockSeat) PandoraRockSeat.preAnim(inst);
            const blend = Math.min(1, dt * WEIGHT_RATE);
            const snapCrash = !!this._snapCrashSwap;
            this._snapCrashSwap = false;
            uniqueActions(inst).forEach(([key, action]) => {
                let entry = this.anim[key] || (key === 'treadingWater' ? this.anim.treading_water : null) || (key === 'treading_water' ? this.anim.treadingWater : null);
                if (snapCrash && (key === 'crashGetUpAligned' || key === 'crashGetUp' || key === 'crashFall')) {
                    const w = entry ? entry[1] : 0;
                    action.setEffectiveWeight(w);
                    if (entry) {
                        action.time = entry[2];
                        action.timeScale = entry[3];
                    }
                    return;
                }
                if (seatForced) {
                    if (key === 'stand_to_sitting') {
                        const dur = (action.getClip && action.getClip().duration) || 2.23;
                        entry = ['stand_to_sitting', 1, dur, 0];
                    } else {
                        entry = null;
                    }
                }
                const target = entry ? entry[1] : 0;
                const current = action.getEffectiveWeight();
                const next = Math.abs(target - current) < 0.01 ? target : current + (target - current) * blend;
                if (target > 0.01 && typeof action.isScheduled === 'function' && !action.isScheduled()) action.play();
                action.enabled = true;
                action.setEffectiveWeight(next);
                if (!entry) return;
                const remoteScale = typeof entry[3] === 'number' ? entry[3] : 1;
                const isPaused = Math.abs(remoteScale) < 1e-4;
                action.timeScale = isPaused ? 0 : remoteScale;
                action.paused = isPaused;
                const remoteTime = entry[2];
                if (isPaused) {
                    if (Number.isFinite(remoteTime) && Math.abs(action.time - remoteTime) > 0.02) action.time = remoteTime;
                } else if (this.animFresh) {
                    const duration = action.getClip().duration || 0;
                    if (action.paused && remoteTime < duration - 0.02) action.paused = false;
                    if (!action.isRunning()) action.play();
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
            this.tagPos = null;
            if (!visible) {
                setTagShown(this.tag, false);
                this.fishing.hide();
                if (this.pebbleMesh) this.pebbleMesh.visible = false;
                return;
            }
            // Tampilan mengejar hasil sampling secara halus: koreksi kecil saat paket asli menggantikan
            // prediksi tidak terlihat meloncat. Selisih besar (pindah tempat) langsung disamakan.
            const v = this.vis;
            if (!v || Math.hypot(pose.x - v.x, pose.z - v.z) > TELEPORT_DIST) {
                this.vis = { x: pose.x, y: pose.y, z: pose.z, r: pose.r };
            } else {
                const f = 1 - Math.exp(-VIS_SMOOTH * Math.min(dt, 0.1));
                v.x += (pose.x - v.x) * f;
                v.y += (pose.y - v.y) * f;
                v.z += (pose.z - v.z) * f;
                v.r = lerpAngle(v.r, pose.r, f);
            }
            const shown = this.vis;
            inst.root.position.set(shown.x, shown.y, shown.z);
            inst.root.rotation.y = shown.r;
            this.applyAnimation(dt);
            if (window.PandoraRockSeat) PandoraRockSeat.afterAnim(inst);
            this.fishing.update(dt, inst, visible && !this.dead);
            // Kerikil di tangan kanan pemain lain saat sedang membawa / membidik batu
            const showPebble = visible && !this.dead && this.hasPebble && !this.fishing.data;
            if (showPebble) {
                if (!this.pebbleMesh && typeof THREE !== 'undefined') {
                    const geo = new THREE.IcosahedronGeometry(0.044, 1);
                    geo.scale(1.15, 0.72, 0.92);
                    const mat = new THREE.MeshLambertMaterial({ color: 0x867e72 });
                    const m = new THREE.Mesh(geo, mat);
                    m.name = 'RemoteHeldPebble';
                    m.castShadow = true;
                    m.raycast = () => {};
                    scene.add(m);
                    this.pebbleMesh = m;
                }
                if (this.pebbleMesh) {
                    const H = window.PandoraHitboxSystem;
                    const rHand = H && H.resolveBone ? H.resolveBone(inst, 'RightHand') : null;
                    if (rHand) {
                        inst.root.updateMatrixWorld(true);
                        rHand.getWorldPosition(_rv1);
                        this.pebbleMesh.position.copy(_rv1);
                        this.pebbleMesh.visible = true;
                    } else {
                        this.pebbleMesh.visible = false;
                    }
                }
            } else if (this.pebbleMesh) {
                this.pebbleMesh.visible = false;
            }
            if (window.PandoraFishShow) PandoraFishShow.sync(inst, this.dead ? null : this.showFish);
            const info = window.PandoraNet ? PandoraNet.player(this.id) : null;
            const isHost = !!(PandoraNet.room && PandoraNet.room.hostId === this.id);
            drawNameTag(this.tag, (info && info.name) || this.name || 'Pemain', this.hp, isHost, this.dead, stale, this.id);
            // cincin menyala di papan nama saat pemain ini berbicara di voice room
            const talking = !!(window.PandoraVoice && PandoraVoice.talking.has(this.id));
            if (talking !== this._talking) { this._talking = talking; this.tag.root.classList.toggle('talking', talking); }
            // Posisi papan nama mengikuti tulang kepala asli agar tetap dekat di atas topi baik saat berdiri maupun duduk
            if (this._headBoneOwner !== inst.modelMesh) {
                this._headBoneOwner = inst.modelMesh;
                const H = window.PandoraHitboxSystem;
                this._headBone = (H && H.resolveBone) ? (H.resolveBone(inst, 'Head') || null) : null;
                if (!this._headBone && inst.root) {
                    inst.root.traverse(o => { if (!this._headBone && o.isBone && /Head$/i.test(o.name)) this._headBone = o; });
                }
            }
            if (this._headBone) {
                inst.root.updateMatrixWorld(true);
                this._headBone.getWorldPosition(_rv1);
                this.tagPos = [_rv1.x, _rv1.y + 0.44, _rv1.z];
            } else {
                this.tagPos = [shown.x, shown.y + TAG_HEIGHT, shown.z];
            }
        }

        // Setelah kamera final untuk frame ini (dipanggil dari render loop), supaya nama tidak bergetar
        placeTag() {
            if (!this.tagPos) { setTagShown(this.tag, false); return; }
            placeNameTag(this.tag, this.tagPos[0], this.tagPos[1], this.tagPos[2]);
        }

        dispose() {
            this.fishing.dispose();
            if (this.pebbleMesh) {
                scene.remove(this.pebbleMesh);
                if (this.pebbleMesh.geometry) this.pebbleMesh.geometry.dispose();
                if (this.pebbleMesh.material) this.pebbleMesh.material.dispose();
                this.pebbleMesh = null;
            }
            if (window.PandoraFishShow && this.instance) PandoraFishShow.drop(this.instance);
            if (this.instance && this.instance.root) scene.remove(this.instance.root);
            if (this.instance && this.instance.mixer) this.instance.mixer.stopAllAction();
            this.tag.root.remove();
            this.instance = null;
        }
    }


    // ---------- Ikan bersama (multiplayer) ----------
    // Host menjalankan otak semua ikan Terra Paint dan menyiarkan posisinya 5x per detik; pemain lain hanya
    // menampilkan ikan dari siaran itu, jadi jenis, ukuran, posisi & gerak ikan sama di semua layar.
    // Ikan yang sedang didekati umpan pemain lain "dipinjam" pemain itu: otaknya jalan di layar pemancing,
    // posisinya dikirim lewat paket state ('wf') dan host meneruskannya ke semua. Pesan ke host:
    // (nomor ikan dikirim sebagai 'fid': field 'id' diisi server dengan id pengirim)
    //   fc = pinjam ikan, ft = ikan diambil (mulai mematuk), fr = ikan kembali ke air / batal, fl = umpan hidup.
    const FISH_NET_HZ = 5;
    const FISH_TOMB_MS = 6000;
    const FISH_ST = ['cruise', 'rest', 'hide', 'flee', 'dart'];
    const r100 = v => Math.round(v * 100);

    const PandoraFishNet = {
        role: null,          // 'host' | 'client' | null (bukan multiplayer)
        owned: new Map(),    // klien: id -> ikan yang sedang dipinjam layar ini
        tomb: new Map(),     // klien: id -> waktu ikan diambil (siaran host yang tertinggal diabaikan)
        sendAcc: 0,
        lastHost: 0,

        tp() {
            const TP = window.TerraPaint;
            return TP && Array.isArray(TP.fish) && TP.fishSpecies ? TP : null;
        },
        net() { return window.PandoraNet; },
        hostId() { const n = this.net(); return n && n.room ? n.room.hostId : null; },
        isClient() { return this.role === 'client'; },
        isHost() { return this.role === 'host'; },

        setRole(role) {
            if (role === this.role) return;
            const prev = this.role;
            this.role = role;
            const TP = this.tp();
            if (TP) TP.fishNetRole = role;
            if (!TP) return;
            if (role === 'client') {
                // ikan lokal hasil acak layar ini dibuang; daftar diisi siaran host
                TP.fish.length = 0;
                this.owned.clear();
            } else {
                // jadi host / keluar dari multiplayer: semua ikan kembali punya otak lokal
                for (const f of TP.fish) { f.net = false; f.owner = null; f.claimed = false; f.own = false; f.scare = 0; f.nt = null; }
                this.owned.clear();
                if (prev === 'client' && !role && TP.fishResync) TP.fishResync();
                // jadi host tanpa pernah menerima daftar ikan (mis. host lama pergi saat kita masih memuat): isi sendiri
                if (role === 'host' && !TP.fish.length && TP.fishResync) TP.fishResync();
            }
        },

        // permainan selesai: kelipatan ikan kembali 1x (dulu, selagi peran lama masih berlaku: klien tidak membuat ikan sendiri)
        stop() { const TP = this.tp(); if (TP && TP.setFishPlayers) TP.setFishPlayers(1, true); this.setRole(null); this.tomb.clear(); },

        makeFish(id, k, x, z, y, h, sp, sz) {
            return {
                id, k, x, z, y, vy: 0, h, sp, tsp: sp, turn: 0, ph: Math.random() * 6.283, s: sz,
                dz: Math.random(), t: 1 + Math.random() * 2, st: 'cruise', wan: Math.random() * 6.283, pitch: 0, scare: 0
            };
        },

        byId(id) {
            const TP = this.tp();
            if (!TP) return null;
            for (const f of TP.fish) if (f.id === id) return f;
            return null;
        },

        // ----- dipanggil tiap frame (render loop lewat PandoraRemotePlayers.update) -----
        update(dt) {
            const net = this.net();
            const TP = this.tp();
            const mp = !!(net && net.inGame && net.room && PandoraRemotePlayers.active);
            this.setRole(!mp || !TP ? null : (net.room.hostId === net.myId ? 'host' : 'client'));
            // ikan berlipat sesuai jumlah pemain di room. Semua peran mencatat kelipatannya (hanya naik selama permainan),
            // jadi pemain yang naik jadi host saat host lama putus meneruskan kolam apa adanya tanpa menambah / mengisi ulang
            if (TP && TP.setFishPlayers && this.role) TP.setFishPlayers(net.room.players.length);
            if (!this.role) { this.seenHost = null; return; }
            // host pindah: ikan yang sedang dipinjam layar ini didaftarkan lagi ke host baru
            const host = net.room.hostId;
            if (host !== this.seenHost) {
                this.seenHost = host;
                if (this.role === 'client') {
                    this.tomb.clear();
                    for (const id of this.owned.keys()) this.toHost('fc', { fid: id });
                }
            }
            if (this.role === 'client') this.updateClient(TP);
            this.sendAcc += dt;
            if (this.sendAcc < 1 / FISH_NET_HZ) return;
            this.sendAcc = 0;
            if (this.role === 'host') this.broadcast(TP);
        },

        // host: siarkan semua ikan. Per ikan: id, jenis, x, z, y, arah, laju (x100), ukuran (x1000), bendera
        // (bit 0-2 keadaan, bit 3 sedang takut, bit 4 dipinjam umpan seseorang)
        broadcast(TP) {
            const out = [];
            const busyF = window.PandoraFishing && PandoraFishing.candidate ? PandoraFishing.candidate.f : null;
            for (const f of TP.fish) {
                if (!(f.y === f.y)) continue;
                if (!f.id && TP.fishNewId) f.id = TP.fishNewId();
                let st = FISH_ST.indexOf(f.st); if (st < 0) st = 4;
                const h = Math.atan2(Math.sin(f.h), Math.cos(f.h));
                const flags = st | ((f.scare > 0 || f.esc > 0) ? 8 : 0) | ((f.owner || f === busyF) ? 16 : 0);
                out.push(f.id, f.k, r100(f.x), r100(f.z), r100(f.y), r100(h), r100(f.sp || 0), Math.round(f.s * 1000), flags);
            }
            this.net().sendEvent('fish', { f: out, st: window.currentStageId || null });
        },

        // klien: terima siaran host
        onFish(msg) {
            if (this.role !== 'client' || !Array.isArray(msg.f)) return;
            if ((msg.st || null) !== (window.currentStageId || null)) return;
            const TP = this.tp();
            if (!TP) return;
            const now = performance.now();
            this.lastHost = now;
            const seen = new Set();
            const index = new Map();
            for (const f of TP.fish) if (f.id) index.set(f.id, f);
            const A = msg.f;
            for (let i = 0; i + 8 < A.length; i += 9) {
                const id = A[i], k = A[i + 1];
                if (!TP.fishSpecies[k]) continue;
                seen.add(id);
                const t = this.tomb.get(id);
                if (t && now - t < FISH_TOMB_MS) continue;
                const x = A[i + 2] / 100, z = A[i + 3] / 100, y = A[i + 4] / 100, h = A[i + 5] / 100, sp = A[i + 6] / 100, sz = A[i + 7] / 1000, fl = A[i + 8];
                let f = index.get(id);
                if (!f) {
                    f = this.makeFish(id, k, x, z, y, h, sp, sz);
                    f.net = true;
                    TP.fish.push(f);
                    index.set(id, f);
                }
                if (TP.fishSeqAtLeast) TP.fishSeqAtLeast(id);
                f.k = k; f.s = sz;
                f.claimed = !!(fl & 16);
                if (f.own) continue; // ikan pinjaman layar ini: posisinya dari otak lokal
                const st = FISH_ST[fl & 7] || 'cruise';
                f.st = st;
                f.scare = (fl & 8) ? 1 : 0;
                f.nt = { x, z, y, h, sp, at: now, rest: st === 'rest' || st === 'hide' || st === 'hold' };
            }
            // ikan yang tidak lagi disiarkan sudah diambil / hilang di host
            for (let i = TP.fish.length - 1; i >= 0; i--) {
                const f = TP.fish[i];
                if (f.own || (f.id && seen.has(f.id))) continue;
                if (f.net || f.id) TP.fish.splice(i, 1);
            }
            for (const [id, t] of this.tomb) if (now - t > FISH_TOMB_MS) this.tomb.delete(id);
        },

        // klien: pinjam ikan yang dipilih umpan sendiri, lepaskan saat batal, laporkan saat diambil / dikembalikan
        updateClient(TP) {
            const F = window.PandoraFishing;
            const cand = F && F.candidate && !F.candidate.nibbling ? F.candidate.f : null;
            if (cand && cand.id && !cand.own && TP.fish.includes(cand)) {
                cand.own = true; cand.net = false; cand.scare = 0; cand.nt = null;
                cand.ownUntil = 0;
                this.owned.set(cand.id, cand);
                this.toHost('fc', { fid: cand.id });
            }
            const now = performance.now();
            for (const [id, f] of this.owned) {
                if (!TP.fish.includes(f)) { // umpan dipatuk: ikan pindah ke engine memancing
                    this.owned.delete(id);
                    this.tomb.set(id, now);
                    this.toHost('ft', { fid: id });
                    continue;
                }
                if (f === cand) continue;
                if (f.ownUntil > now) continue;
                // batal / masa kembali ke air selesai: serahkan lagi ke host di posisi sekarang
                this.owned.delete(id);
                f.own = false; f.net = true;
                f.nt = { x: f.x, z: f.z, y: f.y, h: f.h, sp: f.sp || 0, at: now, rest: false };
                this.toHost('fr', this.fishMsg(f, false));
            }
            // ikan yang dikembalikan engine memancing ke air (lepas / dilepas dari tas)
            for (let i = TP.fish.length - 1; i >= 0; i--) {
                const f = TP.fish[i];
                if (f.net || f.own) continue;
                const msg = this.fishMsg(f, f.scare > 0);
                const me = window.wolfCharacter && wolfCharacter.root ? wolfCharacter.root.position : null;
                if (me) { msg.rx = r100(me.x); msg.rz = r100(me.z); }
                this.toHost('fr', msg);
                if (f.id) {
                    // tetap berenang kabur dengan otak lokal sebentar, lalu ikut siaran host lagi
                    this.tomb.delete(f.id);
                    f.own = true; f.ownUntil = performance.now() + Math.max(2500, (f.free || 0) * 1000 + 600); // termasuk waktu menggelepar kembali ke air dalam
                    this.owned.set(f.id, f);
                } else {
                    TP.fish.splice(i, 1); // ikan baru: host memberi nomor & menyiarkannya
                }
            }
        },

        fishMsg(f, scared) {
            return { fid: f.id || 0, k: f.k, x: r100(f.x), z: r100(f.z), y: r100(f.y), h: r100(f.h), s: Math.round(f.s * 1000), sc: scared ? 1 : 0 };
        },

        toHost(ev, data) {
            const net = this.net(), host = this.hostId();
            if (net && host) net.sendEvent(ev, data, host);
        },

        sendLure(bx, bz, pw, rx, rz, cand) {
            this.toHost('fl', { x: r100(bx), z: r100(bz), pw: Math.round(pw * 100), rx: r100(rx), rz: r100(rz), c: cand && cand.id ? cand.id : 0 });
        },

        // klien: posisi ikan pinjaman ikut paket state (15x per detik)
        ownedSnapshot() {
            if (this.role !== 'client' || !this.owned.size) return undefined;
            const out = [];
            for (const f of this.owned.values()) {
                if (!(f.y === f.y)) continue;
                out.push(f.id, r100(f.x), r100(f.z), r100(f.y), r100(Math.atan2(Math.sin(f.h), Math.cos(f.h))), r100(f.sp || 0));
            }
            return out.length ? out : undefined;
        },

        // host: posisi ikan pinjaman dari paket state pemiliknya
        onOwnerState(id, wf) {
            if (this.role !== 'host' || !Array.isArray(wf)) return;
            const now = performance.now();
            for (let i = 0; i + 5 < wf.length; i += 6) {
                const f = this.byId(wf[i]);
                if (!f || f.owner !== id) continue;
                f.nt = { x: wf[i + 1] / 100, z: wf[i + 2] / 100, y: wf[i + 3] / 100, h: wf[i + 4] / 100, sp: wf[i + 5] / 100, at: now, rest: false };
            }
        },

        // host: pesan dari pemain lain
        onHostEvent(ev, from, d) {
            if (this.role !== 'host') return;
            const TP = this.tp();
            if (!TP) return;
            const F = window.PandoraFishing;
            if (ev === 'fc') {
                const f = this.byId(d.fid);
                if (!f || (f.owner && f.owner !== from)) return;
                // ikan yang sedang didekati umpan host sendiri tetap milik host
                if (F && F.candidate && F.candidate.f === f) return;
                f.owner = from; f.net = true; f.scare = 0;
                f.nt = { x: f.x, z: f.z, y: f.y, h: f.h, sp: f.sp || 0, at: performance.now(), rest: false };
            } else if (ev === 'ft') {
                const f = this.byId(d.fid);
                if (f && f.owner === from) TP.fish.splice(TP.fish.indexOf(f), 1);
            } else if (ev === 'fr') {
                const x = d.x / 100, z = d.z / 100, y = d.y / 100, h = d.h / 100;
                let f = d.fid ? this.byId(d.fid) : null;
                if (f && f.owner && f.owner !== from) return;
                if (!f) {
                    if (!TP.fishSpecies[d.k]) return;
                    const id = d.fid && !this.byId(d.fid) ? d.fid : (TP.fishNewId ? TP.fishNewId() : 0);
                    f = this.makeFish(id, d.k, x, z, y, h, 0.3, (d.s || 300) / 1000);
                    if (TP.fishSeqAtLeast) TP.fishSeqAtLeast(id);
                    TP.fish.push(f);
                }
                f.owner = null; f.net = false; f.nt = null;
                f.x = x; f.z = z; f.y = y === y ? y : NaN; f.h = h;
                if (d.sc) {
                    const P = TP.fishSpecies[f.k];
                    const rx = typeof d.rx === 'number' ? d.rx / 100 : x, rz = typeof d.rz === 'number' ? d.rz / 100 : z;
                    Object.assign(f, { st: 'flee', t: 2.5, scare: 2.5, fx: rx, fz: rz, alert: 2, sp: P.spd[1], tsp: P.spd[1] });
                }
            } else if (ev === 'fl') {
                if (!F || !F.attractFish) return;
                const cand = d.c ? this.byId(d.c) : null;
                F.attractFish(d.x / 100, d.z / 100, (d.pw || 0) / 100, d.rx / 100, d.rz / 100, cand);
            }
        },

        // pemain keluar: ikan pinjamannya kembali ke otak host
        releaseOwner(id) {
            const TP = this.tp();
            if (this.role !== 'host' || !TP) return;
            for (const f of TP.fish) if (f.owner === id) { f.owner = null; f.net = false; f.nt = null; }
        }
    };
    window.PandoraFishNet = PandoraFishNet;

    // three.js menguji mesh ber-skin memakai bola pose ikat yang tidak mengikuti animasi, karena itu pemilahan
    // dimatikan saat model dimuat dan pemain di belakang kamera tetap digambar. Di sini bolanya diganti bola
    // longgar di sekitar badan. Geometri baru memakai atribut yang sama (buffer GPU tidak digandakan).
    const cullGeometries = new WeakMap();   // geometri asli -> geometri berbola longgar
    function enableViewCulling(root) {
        root.updateMatrixWorld(true);
        const center = new THREE.Vector3().setFromMatrixPosition(root.matrixWorld);
        center.y += CULL_HEIGHT;
        root.traverse((mesh) => {
            if (!mesh.isSkinnedMesh) return;
            const source = mesh.geometry;
            let geometry = cullGeometries.get(source);
            if (!geometry) {
                geometry = new THREE.BufferGeometry();
                for (const key in source.attributes) geometry.setAttribute(key, source.attributes[key]);
                geometry.index = source.index;
                geometry.groups = source.groups;
                geometry.morphAttributes = source.morphAttributes;
                geometry.morphTargetsRelative = source.morphTargetsRelative;
                geometry.boundingSphere = new THREE.Sphere(mesh.worldToLocal(center.clone()), CULL_RADIUS / mesh.matrixWorld.getMaxScaleOnAxis());
                cullGeometries.set(source, geometry);
                cullGeometries.set(geometry, geometry);
            }
            mesh.geometry = geometry;
            mesh.frustumCulled = true;
        });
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
                net.on('room', room => this.syncRoster(room)),
                net.on('game-event', msg => this.onGameEvent(msg))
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
            PandoraFishNet.stop();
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
            if (msg.wf) PandoraFishNet.onOwnerState(msg.id, msg.wf);
        },

        onGameEvent(msg) {
            if (!this.active || !msg || msg.id === PandoraNet.myId) return;
            if (msg.ev === 'fish') PandoraFishNet.onFish(msg);
            else if (msg.ev === 'fc' || msg.ev === 'ft' || msg.ev === 'fr' || msg.ev === 'fl') PandoraFishNet.onHostEvent(msg.ev, msg.id, msg);
            else if ((msg.ev === 'fdrop' || msg.ev === 'fpick' || msg.ev === 'fpickok' || msg.ev === 'fdreq' || msg.ev === 'fdrops') && window.PandoraFishDrop && PandoraFishDrop.onNetEvent) PandoraFishDrop.onNetEvent(msg);
            else if (msg.ev === 'bdive' && window.PandoraBirds && PandoraBirds.onNetDive) PandoraBirds.onNetDive(msg); // burung menukik ke sungai (dari host)
            else if (msg.ev === 'pthrow' && window.PandoraPebbleThrow && PandoraPebbleThrow.onNetThrow) PandoraPebbleThrow.onNetThrow(msg);
            else if (msg.ev === 'fnote' && window.PandoraFishing && PandoraFishing.onNetCatch) PandoraFishing.onNetCatch(msg);
            else if ((msg.ev === 'fcook' || msg.ev === 'fcrm' || msg.ev === 'fceat' || msg.ev === 'fceatreq' || msg.ev === 'fceatno' || msg.ev === 'fceatx' || msg.ev === 'fcck' || msg.ev === 'fcreq' || msg.ev === 'fcsync' || msg.ev === 'fcbag' || msg.ev === 'fcadd') && window.PandoraFishCook && PandoraFishCook.onNetEvent) PandoraFishCook.onNetEvent(msg);
        },

        remove(id) {
            PandoraFishNet.releaseOwner(id);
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
                // Saat klip ditahan (paused, mis. membidik kerikil / duduk), kirim timeScale 0 agar layar lain ikut diam di frame itu
                const scale = action.paused ? 0 : action.timeScale;
                const entry = [key, r2(w), r3(action.time)];
                if (Math.abs(scale - 1) > 0.01) entry.push(r2(scale));
                anim.push(entry);
            });
            const hp = (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.max > 0)
                ? PlayerHealthState.current / PlayerHealthState.max : 1;
            const hasPebble = !!(window.PandoraPebbleThrow && (PandoraPebbleThrow.hasPebble || PandoraPebbleThrow.state === 'aim'));
            const birdPerch = (window.PandoraBirds && PandoraBirds.perchSnapshot) ? (PandoraBirds.perchSnapshot() || undefined) : undefined;
            const seatSnap = (window.PandoraRockSeat && PandoraRockSeat.netSnapshot) ? (PandoraRockSeat.netSnapshot() || undefined) : undefined;
            net.sendState({
                ts: Math.round(performance.now()),   // cap waktu kirim: penerima menghitung jitter dari sini
                p: [r3(pos.x), r3(pos.y), r3(pos.z)],
                r: r3(ch.root.rotation.y),
                a: anim,
                hp: r2(hp),
                d: ch.isDead ? 1 : 0,
                c: window.currentFoxSpeciesKey || ch.speciesKey,
                st: window.currentStageId || null,
                fi: (window.PandoraFishing && PandoraFishing.netSnapshot) ? (PandoraFishing.netSnapshot() || undefined) : undefined,
                wf: PandoraFishNet.ownedSnapshot(),
                sf: (window.PandoraFishing && PandoraFishing.showSnapshot) ? PandoraFishing.showSnapshot() : undefined,
                pb: hasPebble ? 1 : undefined,
                bp: birdPerch,
                ss: seatSnap
            });
        },

        // Dipanggil render loop setiap frame
        update(dt) {
            if (!this.active) return;
            PandoraFishNet.update(dt);
            if (this.players.size === 0) return;
            const now = performance.now();
            const myStage = window.currentStageId || null;
            this.players.forEach(p => p.update(dt, now, myStage));
        },

        // Akar model pemain lain yang sedang tampil (dipakai efek air, basah & tanaman di Terra Paint)
        roots() {
            const out = this._roots || (this._roots = []);
            out.length = 0;
            if (!this.active) return out;
            this.players.forEach(p => { const r = p.instance && p.instance.root; if (r && r.visible && r.parent) out.push(r); });
            return out;
        },

        // Papan nama diproyeksikan setelah kamera bergerak (render loop, sesudah semua sistem)
        updateTags() {
            if (!this.active || this.players.size === 0) return;
            this.players.forEach(p => p.placeTag());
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
