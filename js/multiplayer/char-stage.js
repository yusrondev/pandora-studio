/* =========================================================
   PANGGUNG PRATINJAU KARAKTER 3D (layar judul + lobby multiplayer)
   Satu canvas WebGL kecil (renderer terpisah dari dunia game) yang menampilkan beberapa karakter
   berdiri berjajar dengan animasi idle, seperti lobi tim di game battle royale mobile.
   - Hanya idle.fbx karakter yang dimuat (ringan), hasilnya di-cache dan dipakai bersama.
   - Posisi tiap karakter dihitung dari kolom DOM-nya, jadi nama / status di bawahnya selalu sejajar.
   - Digambar maksimal 30 fps dan berhenti otomatis saat tidak terlihat (hemat baterai, perangkat dingin).
   ========================================================= */
(function () {
    const FPS = 30;
    const FOV = 26;
    const VIEW_H = 2.72;          // tinggi dunia yang terlihat di bidang karakter (m)
    const FEET_AT = 0.18;         // telapak kaki berada 18% dari tepi bawah (ruang untuk status)
    const MODEL_W = 0.95;         // lebar kasar satu karakter (m), dipakai untuk menyusutkan saat kolom sempit

    const assetCache = new Map(); // id -> Promise<{ base, clip, meta } | null>

    function rootPrefix() {
        const scripts = document.getElementsByTagName('script');
        for (let i = 0; i < scripts.length; i++) {
            const src = scripts[i].src;
            if (src && src.includes('char-stage.js')) return src.replace(/js\/multiplayer\/char-stage\.js(\?.*)?$/, '');
        }
        return '';
    }

    function matte(material) {
        const mat = new THREE.MeshLambertMaterial({
            map: material.map || null,
            color: material.color ? material.color : new THREE.Color(0xffffff),
            emissive: new THREE.Color(0x000000),
            skinning: true
        });
        if (mat.map) mat.map.encoding = THREE.sRGBEncoding;
        return mat;
    }

    function prepareBase(obj) {
        obj.traverse((child) => {
            if (!child.isMesh) return;
            child.castShadow = false;
            child.receiveShadow = false;
            child.frustumCulled = false;
            if (child.material) child.material = Array.isArray(child.material) ? child.material.map(matte) : matte(child.material);
        });
        return obj;
    }

    async function loadFbx(url) {
        const loader = new THREE.FBXLoader();
        if (window.PandoraAssetCache) return window.PandoraAssetCache.loadFBX(url, loader);
        return new Promise((resolve, reject) => loader.load(url, resolve, undefined, reject));
    }

    async function fetchAsset(id) {
        const reg = window.PandoraHeroRegistry;
        if (reg && reg.sync) { try { await reg.sync(); } catch (_) {} }
        const meta = reg && reg.getCharacterMeta ? reg.getCharacterMeta(id) : { id, basePath: 'hero/' + id + '/', slots: { idle: 'idle.fbx' }, yOffset: 0.05 };
        // karakter yang sudah dimuat penuh oleh game: pakai langsung
        const mgr = reg && reg.getAssetManager ? reg.getAssetManager(id) : null;
        if (mgr && mgr.isLoaded && mgr.baseModel && mgr.clips && mgr.clips.idle) {
            return { base: mgr.baseModel, clip: mgr.clips.idle, meta };
        }
        const base = rootPrefix() + (meta.basePath || ('hero/' + id + '/'));
        const idleFile = (meta.slots && meta.slots.idle) || 'idle.fbx';
        const obj = prepareBase(await loadFbx(base + idleFile));
        let clip = obj.animations && obj.animations.length ? obj.animations[0].clone() : null;
        // karakter tanpa animasi sendiri meminjam idle fisher (acuan gerakan)
        if (!clip && id !== 'fisher') {
            try {
                const donor = await loadFbx(rootPrefix() + 'hero/fisher/idle.fbx');
                if (donor.animations && donor.animations.length) clip = donor.animations[0].clone();
            } catch (_) {}
        }
        if (clip) clip.name = 'idle';
        return { base: obj, clip, meta };
    }

    function loadAsset(id) {
        if (!id) return Promise.resolve(null);
        if (!assetCache.has(id)) {
            const p = fetchAsset(id).catch((err) => {
                console.warn('[CharStage] Gagal memuat pratinjau ' + id + ':', err);
                assetCache.delete(id);
                return null;
            });
            assetCache.set(id, p);
        }
        return assetCache.get(id);
    }

    function buildFigure(asset, id) {
        const clone = THREE.SkeletonUtils ? THREE.SkeletonUtils.clone(asset.base) : asset.base.clone(true);
        clone.position.set(0, (asset.meta && typeof asset.meta.yOffset === 'number' && asset.meta.yOffset !== 0) ? asset.meta.yOffset : 0.05, 0);
        const base = (typeof HERO_CHARACTER_CONFIG !== 'undefined' ? HERO_CHARACTER_CONFIG.baseScale : 1.85)
            * (typeof window.getPandoraHeroScale === 'function' ? window.getPandoraHeroScale(id) : 1);
        const root = new THREE.Group();
        const pivot = new THREE.Group();   // putaran (hadap) + penyusutan sesuai lebar kolom
        root.add(pivot);
        const scaled = new THREE.Group();
        scaled.scale.setScalar(base);
        scaled.add(clone);
        pivot.add(scaled);
        let mixer = null;
        if (asset.clip) {
            mixer = new THREE.AnimationMixer(clone);
            const clip = window.sanitizeAnimationClipForModel ? window.sanitizeAnimationClipForModel(asset.clip, clone) : asset.clip;
            const act = mixer.clipAction(clip);
            act.setLoop(THREE.LoopRepeat);
            act.play();
            mixer.update(Math.random() * 1.5); // tiap karakter mulai di titik idle berbeda
        }
        // tulang tangan kanan: joran yang dibawa pemain digenggam di sini
        let hand = null;
        clone.traverse((o) => { if (!hand && o.isBone && /righthand$/i.test(String(o.name).replace(/[^a-z]/gi, ''))) hand = o; });
        // tulang pinggul & paha kanan: tempat ikan yang dipamerkan digantung
        const bn = (re) => { let b = null; clone.traverse((o) => { if (!b && o.isBone && re.test(String(o.name).replace(/[^a-z]/gi, ''))) b = o; }); return b; };
        const legs = { hips: bn(/hips$/i), thigh: bn(/rightupleg$/i), knee: bn(/rightleg$/i) };
        return { root, pivot, mixer, height: base, hand, legs, model: clone, grip: buildGripRig(clone) };
    }

    // ---------- joran di tangan (gear yang sedang dipakai, termasuk skin) ----------
    const _hv = new THREE.Vector3(), _bv = new THREE.Vector3(), _yv = new THREE.Vector3(), _zv = new THREE.Vector3(), _xv = new THREE.Vector3();
    const _rm = new THREE.Matrix4();
    function buildStageRod(gear) {
        if (!gear || !window.PandoraFishingGear || typeof FISHING_ROD_TYPES === 'undefined') return null;
        const pg = window.PandoraRodSkins ? PandoraRodSkins.parseGear(gear) : { rod: FISHING_ROD_TYPES[gear] ? gear : null, skin: null };
        if (!pg.rod) return null;
        try {
            const rod = PandoraFishingGear.buildRod(pg.rod, pg.skin);
            rod.group.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
            // panggung lobby dilihat dari jauh: batang dipertebal (panjang tetap) supaya bentuk & efek skin terbaca
            rod.group.scale.set(1.7, 1, 1.7);
            rod.stageLine = buildStageLine(rod, pg.skin);
            return rod;
        } catch (e) { console.warn('[CharStage] joran gagal dibuat', e); return null; }
    }
    // ---------- ikan yang dipamerkan: digantung tali di sabuk kanan (sama seperti di game) ----------
    function buildStageFish(spec) {
        const F = window.PandoraFishing;
        if (!Array.isArray(spec) || !F || !F.buildCatchMesh) return null;
        if (typeof FISH_SPECIES_INFO !== 'undefined' && !FISH_SPECIES_INFO[spec[0]]) return null;
        const TP = window.TerraPaint;
        const k = TP && TP.fishSpecies ? TP.fishSpecies.findIndex((p) => p.n === spec[0]) : -1;
        let mesh;
        try { mesh = F.buildCatchMesh(k >= 0 ? k : null, spec[0]); } catch (e) { console.warn('[CharStage] ikan pamer gagal dibuat', e); return null; }
        mesh.frustumCulled = false;
        mesh.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
        const line = window.PandoraFishShow && PandoraFishShow.makeCordMesh ? PandoraFishShow.makeCordMesh() : null;
        const cm = Math.max(5, Math.min(200, +spec[1] || 30));
        return {
            mesh, line, sp: spec[0], L: THREE.MathUtils.clamp(cm / 100, 0.12, 0.85),
            t: Math.random() * 10, ph: Math.random() * 6, twitch: 0, nextTwitch: 2.5 + Math.random() * 4
        };
    }
    const _fT = new THREE.Vector3(), _fK = new THREE.Vector3(), _fH = new THREE.Vector3(), _fR = new THREE.Vector3(), _fF = new THREE.Vector3();
    const _fA = new THREE.Vector3(), _fC = new THREE.Vector3(), _fS = new THREE.Vector3(), _fQ = new THREE.Vector3(), _fO = new THREE.Vector3();
    const _fU = new THREE.Vector3(), _fX = new THREE.Vector3(), _fY = new THREE.Vector3(), _fM = new THREE.Matrix4();
    function updateStageFish(fig, sf, dt) {
        const lg = fig.legs;
        const show = !!(lg && lg.thigh);
        sf.mesh.visible = show;
        if (sf.line) sf.line.visible = show;
        if (!show) return;
        fig.root.updateMatrixWorld(true);
        const T = lg.thigh.getWorldPosition(_fT);
        const K = lg.knee ? lg.knee.getWorldPosition(_fK) : _fK.copy(T).add(_fO.set(0, -0.42, 0));
        const s = Math.max(0.1, T.distanceTo(K)) / 0.42;
        // sisi kanan badan: pinggul -> sendi paha kanan (mendatar)
        if (lg.hips) _fR.subVectors(T, lg.hips.getWorldPosition(_fH)); else _fR.set(0, 0, 0);
        _fR.y = 0;
        if (_fR.lengthSq() < 1e-6) { const yaw = fig.pivot.rotation.y; _fR.set(-Math.cos(yaw), 0, Math.sin(yaw)); }
        _fR.normalize();
        _fF.set(-_fR.z, 0, _fR.x);
        const L = sf.L;
        const A = _fA.copy(T).addScaledVector(_fR, 0.115 * s);
        A.y += 0.05 * s;
        const R = (0.05 + L * 0.48) * s;
        sf.t += dt;
        // ayunan bandul pelan (karakter lobby diam, jadi cukup goyangan halus)
        const C = _fC.copy(A)
            .addScaledVector(_fR, (0.045 + L * 0.07) * s + Math.sin(sf.t * 1.8) * 0.012 * s)
            .addScaledVector(_fF, (0.05 + Math.cos(sf.t * 1.35) * 0.018) * s);   // sedikit ke depan paha: tidak tertutup kaki
        C.y -= R;
        // jangan menembus paha (kapsul paha -> lutut) & tetap di sisi luar pinggul
        const legR = 0.105 * s, minD = legR + (0.035 + L * 0.09) * s, minSide = (0.025 + L * 0.05) * s;
        _fS.subVectors(K, T);
        const segSq = Math.max(1e-6, _fS.lengthSq());
        for (let it = 0; it < 3; it++) {
            _fO.subVectors(C, A);
            C.copy(A).addScaledVector(_fO, R / (_fO.length() || 1e-4));
            const tt = THREE.MathUtils.clamp(_fO.subVectors(C, T).dot(_fS) / segSq, 0, 1);
            _fQ.copy(T).addScaledVector(_fS, tt);
            _fO.subVectors(C, _fQ);
            const dq = _fO.length();
            if (dq < minD) { if (dq < 1e-4) _fO.copy(_fR); else _fO.divideScalar(dq); C.copy(_fQ).addScaledVector(_fO, minD); }
            const side = _fO.subVectors(C, A).dot(_fR);
            if (side < minSide) C.addScaledVector(_fR, minSide - side);
        }
        _fU.subVectors(A, C).normalize();
        // sisi pipih ikan diputar menghadap kamera (lobby dilihat dari depan), bukan ke samping seperti di game
        _fX.copy(_fR).multiplyScalar(0.5).addScaledVector(_fF, 0.87);
        _fX.addScaledVector(_fU, -_fX.dot(_fU)).normalize();
        _fY.crossVectors(_fU, _fX);
        sf.mesh.quaternion.setFromRotationMatrix(_fM.makeBasis(_fX, _fY, _fU));
        sf.mesh.position.copy(C);
        sf.mesh.scale.setScalar(L * s);
        // sesekali menggelepar kecil
        sf.nextTwitch -= dt;
        if (sf.nextTwitch < 0) { sf.twitch = 0.65; sf.nextTwitch = 4 + Math.random() * 7; }
        sf.twitch = Math.max(0, sf.twitch - dt);
        sf.ph += dt * (sf.twitch > 0 ? 15 : 2.6);
        const ph = sf.mesh.userData.ph;
        if (ph) {
            ph.array[0] = sf.ph;
            ph.array[1] = sf.twitch > 0 ? 0.5 * (sf.twitch / 0.65) : 0.08;
            ph.array[2] = 0;
            ph.array[3] = sf.twitch > 0 ? Math.sin(sf.ph * 0.5) * 0.22 : 0;
            ph.needsUpdate = true;
        }
        // tali rami: geometri di ruang lokal ikan (ukuran 1), diskalakan mengikuti ukuran karakter
        if (sf.line && window.PandoraFishShow && PandoraFishShow.fitCord) {
            PandoraFishShow.fitCord(sf.line, sf, L, R / s, sf.mesh.geometry, sf.sp);
            sf.line.position.copy(C);
            sf.line.quaternion.copy(sf.mesh.quaternion);
            sf.line.scale.setScalar(s);
        }
    }

    // ---------- senar + pelampung di joran lobby ----------
    // Senar sama seperti di game (material + skin neon): reel -> ring pemandu -> ujung, lalu menjuntai
    // dari ujung joran dengan pelampung di ujungnya. Titik dihitung di ruang lokal pivot karakter.
    // Ujung joran di lobby terpotong tepi atas panggung, jadi senar menjuntai sampai ~0,6 m di atas reel
    // (sekitar kepala) supaya pelampung tetap terlihat; minimal sepanjang senar menggantung di game.
    const STAGE_HANG_MIN = 0.55, STAGE_HANG_MAX = 1.6, STAGE_HANG_ABOVE_REEL = 0.6, STAGE_HANG_N = 10;
    const _ls = new THREE.Vector3();
    const _lw = new THREE.Vector3(), _lt = new THREE.Vector3();
    function buildStageLine(rod, skinId) {
        const G = window.PandoraFishingGear;
        if (!G || !G.makeLine || !rod.tip || !rod.reel || !rod.reel.spoolFront) return null;
        try {
            const n = rod.guides.length + 2 + STAGE_HANG_N;
            const line = G.makeLine(n);
            const m = G.lineMaterialFor ? G.lineMaterialFor(skinId) : null;
            if (m) line.material = m;
            const bobber = G.buildBobber ? G.buildBobber() : null;
            if (bobber) bobber.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
            const top = 0.098 * (typeof FISHING_BOBBER_SCALE !== 'undefined' ? FISHING_BOBBER_SCALE : 1);
            const baseDispose = rod.dispose;
            rod.dispose = function () {
                if (line.parent) line.parent.remove(line);
                line.geometry.dispose();
                if (bobber) {
                    if (bobber.parent) bobber.parent.remove(bobber);
                    bobber.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
                }
                return baseDispose.apply(this, arguments);
            };
            return { line, bobber, top };
        } catch (e) { console.warn('[CharStage] senar gagal dibuat', e); return null; }
    }
    function attachStageLine(pivot, rod) {
        const L = rod && rod.stageLine;
        if (!L) return;
        pivot.add(L.line);
        if (L.bobber) pivot.add(L.bobber);
    }
    function updateStageLine(fig, rod) {
        const L = rod && rod.stageLine;
        if (!L) return;
        const pv = fig.pivot;
        rod.group.updateMatrixWorld(true);
        const P = L.line.geometry.attributes.position;
        let i = 0;
        const put = (v) => { pv.worldToLocal(v); P.setXYZ(i++, v.x, v.y, v.z); };
        put(rod.reel.spoolFront.getWorldPosition(_lw));
        _ls.copy(_lw);
        rod.guides.forEach((g) => put(g.getWorldPosition(_lw)));
        rod.tip.getWorldPosition(_lt);
        put(_lt.clone());
        pv.worldToLocal(_lt);
        const hang = Math.min(STAGE_HANG_MAX, Math.max(STAGE_HANG_MIN, _lt.y - _ls.y - STAGE_HANG_ABOVE_REEL));
        // menjuntai lurus ke bawah (sumbu Y lokal pivot = vertikal dunia), bergoyang pelan
        const t = performance.now() / 1000;
        const sx = Math.sin(t * 1.3) * 0.035, sz = Math.cos(t * 0.9) * 0.025;
        for (let k = 1; k <= STAGE_HANG_N; k++) {
            const u = k / STAGE_HANG_N;
            P.setXYZ(i++, _lt.x + sx * u * u, _lt.y - hang * u, _lt.z + sz * u * u);
        }
        P.needsUpdate = true;
        if (L.bobber) L.bobber.position.set(_lt.x + sx, _lt.y - hang - L.top, _lt.z + sz);
    }

    // ---------- genggaman tangan kanan (khusus panggung lobby) ----------
    // Lengan kanan ditekuk seperti memegang tongkat: siku di samping badan, lengan bawah ke depan,
    // kepalan tegak (jempol ke atas), joran berdiri menembus kepalan di dudukan reel.
    const GRIP_CURL = [0.95, 1.15, 0.75], GRIP_THUMB = [0.35, 0.4, 0.45];
    function buildGripRig(model) {
        const by = {};
        model.traverse((o) => {
            if (!o.isBone) return;
            const n = String(o.name).replace(/[^a-z0-9]/gi, '').toLowerCase();
            const m = n.match(/(rightarm|rightforearm|righthand|righthand(?:index|middle|ring|pinky|thumb)[123])$/);
            if (m && !by[m[1]]) by[m[1]] = o;
        });
        const arm = by.rightarm, fore = by.rightforearm, hand = by.righthand;
        if (!arm || !fore || !hand || !arm.parent || !fore.parent || !hand.parent) return null;
        const fingers = ['index', 'middle', 'ring', 'pinky'].map((f) => [1, 2, 3].map((k) => by['righthand' + f + k]).filter(Boolean)).filter((c) => c.length);
        const thumb = [1, 2, 3].map((k) => by['righthandthumb' + k]).filter(Boolean);
        const index1 = by.righthandindex1 || by.righthandmiddle1;
        const F = index1 ? index1.position.clone().normalize() : new THREE.Vector3(0, 1, 0);
        const L = thumb[0] ? thumb[0].position.clone() : new THREE.Vector3(-1, 0, 0);
        L.addScaledVector(F, -L.dot(F));
        if (L.lengthSq() < 1e-10) L.set(-1, 0, 0);
        L.normalize();
        const qB = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(F, L, new THREE.Vector3().crossVectors(F, L)));
        const bones = [arm, fore, hand].concat(...fingers, thumb);
        return { arm, fore, hand, index1, fingers, thumb, qBInv: qB.clone().invert(), bones, saved: null, on: false };
    }
    // Pose dari mixer dikembalikan dulu (supaya koreksi kita tidak menumpuk pada tulang yang tidak dianimasikan)
    function gripRestore(g) {
        if (g && g.saved) g.bones.forEach((b, i) => b.quaternion.copy(g.saved[i]));
    }
    function gripSave(g) {
        if (!g) return;
        if (!g.saved) g.saved = g.bones.map((b) => b.quaternion.clone());
        else g.bones.forEach((b, i) => g.saved[i].copy(b.quaternion));
    }
    const _gq1 = new THREE.Quaternion(), _gq2 = new THREE.Quaternion(), _gq3 = new THREE.Quaternion();
    const _gS = new THREE.Vector3(), _gE = new THREE.Vector3(), _gW = new THREE.Vector3(), _gT = new THREE.Vector3(), _gP = new THREE.Vector3();
    const _gF = new THREE.Vector3(), _gU = new THREE.Vector3(0, 1, 0), _gR = new THREE.Vector3(), _gA = new THREE.Vector3(), _gB = new THREE.Vector3();
    const _gFd = new THREE.Vector3(), _gLd = new THREE.Vector3(), _gNd = new THREE.Vector3(), _gD = new THREE.Vector3();
    const _gM = new THREE.Matrix4();
    function rotWorld(b, q) {
        b.parent.getWorldQuaternion(_gq1).invert();
        b.getWorldQuaternion(_gq2);
        b.quaternion.copy(_gq1.multiply(q).multiply(_gq2));
        b.updateMatrixWorld(true);
    }
    function setWorldQuat(b, q) {
        b.parent.getWorldQuaternion(_gq1).invert();
        b.quaternion.copy(_gq1.multiply(q));
        b.updateMatrixWorld(true);
    }
    // hasil: titik genggam (_gP) & arah batang (_gD) di ruang dunia
    function gripSolve(fig) {
        const g = fig.grip;
        if (!g.saved) gripSave(g);
        fig.root.updateMatrixWorld(true);
        g.arm.getWorldPosition(_gS); g.fore.getWorldPosition(_gE); g.hand.getWorldPosition(_gW);
        const l1 = _gS.distanceTo(_gE), l2 = _gE.distanceTo(_gW);
        if (!(l1 > 1e-4 && l2 > 1e-4)) return false;
        fig.model.getWorldQuaternion(_gq3);
        _gF.set(0, 0, 1).applyQuaternion(_gq3); _gF.y = 0; _gF.normalize();        // arah hadap karakter
        _gR.crossVectors(_gF, _gU).normalize();                                     // sisi kanan karakter
        // target pergelangan: siku menggantung di samping, lengan bawah condong ke depan & sedikit keluar
        _gT.copy(_gS).addScaledVector(_gU, -l1 * 0.93).addScaledVector(_gF, l2 * 0.78).addScaledVector(_gR, l1 * 0.12);
        // IK dua tulang dengan siku mengarah ke belakang-luar
        _gA.copy(_gT).sub(_gS);
        const d = THREE.MathUtils.clamp(_gA.length(), 1e-4, (l1 + l2) * 0.999);
        _gA.normalize();
        const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
        _gB.copy(_gF).multiplyScalar(-0.8).addScaledVector(_gR, 0.45).addScaledVector(_gU, -0.2);
        _gB.addScaledVector(_gA, -_gB.dot(_gA)).normalize();
        const elbow = _gB.multiplyScalar(h).addScaledVector(_gA, a).add(_gS);
        rotWorld(g.arm, _gq3.setFromUnitVectors(_gE.sub(_gS).normalize(), _gA.copy(elbow).sub(_gS).normalize()));
        g.fore.getWorldPosition(_gE); g.hand.getWorldPosition(_gW);
        const tgt = _gT.copy(_gS).addScaledVector(_gU, -l1 * 0.93).addScaledVector(_gF, l2 * 0.78).addScaledVector(_gR, l1 * 0.12);
        rotWorld(g.fore, _gq3.setFromUnitVectors(_gW.sub(_gE).normalize(), _gA.copy(tgt).sub(_gE).normalize()));
        // arah batang: tegak, sedikit condong ke depan & keluar
        _gD.copy(_gU).addScaledVector(_gF, 0.1).addScaledVector(_gR, 0.07).normalize();
        // kepalan: buku jari ke depan, jempol searah batang, telapak menghadap ke badan
        _gFd.copy(_gF).addScaledVector(_gR, -0.25).addScaledVector(_gU, -0.12);
        _gFd.addScaledVector(_gD, -_gFd.dot(_gD)).normalize();
        _gLd.copy(_gD);
        _gNd.crossVectors(_gFd, _gLd);
        _gM.makeBasis(_gFd, _gLd, _gNd);
        setWorldQuat(g.hand, _gq3.setFromRotationMatrix(_gM).multiply(g.qBInv));
        // jari menekuk melingkari batang
        g.fingers.forEach((chain) => chain.forEach((b, j) => rotWorld(b, _gq3.setFromAxisAngle(_gLd, GRIP_CURL[j] || 0.8))));
        _gA.copy(_gFd).negate();
        g.thumb.forEach((b, j) => rotWorld(b, _gq3.setFromAxisAngle(_gA, GRIP_THUMB[j] || 0.4)));
        // titik genggam: di tengah kepalan, sedikit ke sisi telapak
        g.hand.getWorldPosition(_gW);
        const palm = g.index1 ? g.index1.getWorldPosition(_gE).distanceTo(_gW) : l2 * 0.35;
        _gP.copy(_gW).addScaledVector(_gFd, palm * 0.62).addScaledVector(_gNd, -palm * 0.38);
        g.on = true;
        return true;
    }

    // Joran digenggam tangan kanan (atau, bila rig tangan tidak lengkap, berdiri disandarkan ke tangan).
    function poseStageRod(fig, rod) {
        const pv = fig.pivot;
        if (fig.grip && gripSolve(fig)) {
            pv.updateMatrixWorld(true);
            _hv.copy(_gP); pv.worldToLocal(_hv);
            pv.getWorldQuaternion(_gq3).invert();
            _yv.copy(_gD).applyQuaternion(_gq3).normalize();
            // sisi reel (-Z lokal) searah buku jari: kaki reel terjepit di antara jari
            _zv.copy(_gFd).applyQuaternion(_gq3).negate();
            _zv.addScaledVector(_yv, -_zv.dot(_yv)).normalize();
            _xv.crossVectors(_yv, _zv).normalize();
            _rm.makeBasis(_xv, _yv, _zv);
            rod.group.quaternion.setFromRotationMatrix(_rm);
            rod.group.position.copy(_hv).addScaledVector(_yv, -rod.gripY);
            return;
        }
        if (fig.hand) {
            fig.root.updateMatrixWorld(true);
            fig.hand.getWorldPosition(_hv);
            pv.worldToLocal(_hv);
        } else {
            _hv.set(-0.3, 0.86, 0.06);
        }
        const out = _hv.x >= 0 ? 1 : -1;
        _bv.set(_hv.x + out * 0.07, 0.02, _hv.z + 0.05);
        _yv.copy(_hv).sub(_bv).normalize();
        // sisi reel (-Z lokal) menghadap keluar-depan supaya siluet reel & ring terlihat
        _zv.set(-out * 0.75, 0, -0.65).normalize();
        _zv.addScaledVector(_yv, -_zv.dot(_yv)).normalize();
        _xv.crossVectors(_yv, _zv).normalize();
        _rm.makeBasis(_xv, _yv, _zv);
        rod.group.quaternion.setFromRotationMatrix(_rm);
        rod.group.position.copy(_bv);
    }

    // ---------- tekstur lantai bulat ----------
    function shadowDiscTexture(me) {
        const N = 512, cv = document.createElement('canvas');
        cv.width = cv.height = N;
        const c = cv.getContext('2d');
        const img = c.createImageData(N, N), d = img.data;
        const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
        for (let y = 0; y < N; y++) {
            for (let x = 0; x < N; x++) {
                const dx = (x + 0.5) / N * 2 - 1, dy = (y + 0.5) / N * 2 - 1;
                const r = Math.sqrt(dx * dx + dy * dy);
                const edge = 1 - sm(0.72, 1, r);                       // pudar mulus ke 0 sebelum tepi
                // inti gelap di bawah kaki + bayangan lebar yang sangat lembut
                let as = (0.72 * Math.exp(-(r * r) / 0.05) + 0.3 * Math.exp(-(r * r) / 0.22)) * edge;
                let ag = (me ? 0.34 : 0.16) * Math.exp(-(r * r) / 0.5) * edge;   // genangan cahaya hangat yang menyebar halus
                const n = (Math.random() - 0.5) / 255;                  // dithering: hilangkan banding 8 bit
                as = Math.max(0, as + n); ag = Math.max(0, ag + n * 0.5);
                const a = as + ag * (1 - as);
                const i = (y * N + x) * 4;
                if (a <= 0) { d[i + 3] = 0; continue; }
                // bayangan coklat sangat gelap (bukan hitam pekat) di atas cahaya hangat
                const wS = as / a, wG = ag * (1 - as) / a;
                d[i] = 14 * wS + 232 * wG; d[i + 1] = 10 * wS + 160 * wG; d[i + 2] = 7 * wS + 88 * wG;
                d[i + 3] = Math.round(a * 255);
            }
        }
        c.putImageData(img, 0, 0);
        const t = new THREE.CanvasTexture(cv);
        t.encoding = THREE.sRGBEncoding;
        t.anisotropy = 4;
        return t;
    }
    function discTexture(kind) {
        const cv = document.createElement('canvas');
        cv.width = cv.height = 256;
        const c = cv.getContext('2d');
        const grd = c.createRadialGradient(128, 128, 10, 128, 128, 124);
        if (kind === 'me') {
            grd.addColorStop(0, 'rgba(88, 181, 172, 0.50)');
            grd.addColorStop(0.6, 'rgba(48, 110, 104, 0.26)');
            grd.addColorStop(1, 'rgba(20, 40, 38, 0)');
        } else if (kind === 'shadow' || kind === 'shadow-me') {
            // Bayangan kontak lembut (formasi 'hero' / layar utama): dihitung per piksel dengan falloff gaussian
            // + dithering, jadi tanpa garis gradasi (banding) dan tanpa cincin. Pemain sendiri mendapat cahaya
            // hangat yang sangat tipis di bawah kaki, menyebar halus (bukan lingkaran).
            return shadowDiscTexture(kind === 'shadow-me');
        } else if (kind === 'empty') {
            grd.addColorStop(0, 'rgba(60, 46, 32, 0.30)');
            grd.addColorStop(1, 'rgba(20, 14, 10, 0)');
        } else {
            grd.addColorStop(0, 'rgba(70, 52, 34, 0.62)');
            grd.addColorStop(0.6, 'rgba(38, 28, 19, 0.32)');
            grd.addColorStop(1, 'rgba(16, 12, 8, 0)');
        }
        c.fillStyle = grd;
        c.fillRect(0, 0, 256, 256);
        c.lineWidth = kind === 'me' ? 3 : 2;
        c.strokeStyle = kind === 'me' ? 'rgba(122, 210, 201, 0.85)' : kind === 'empty' ? 'rgba(216, 170, 114, 0.22)' : 'rgba(216, 170, 114, 0.34)';
        if (kind === 'empty') c.setLineDash([10, 9]);
        c.beginPath(); c.arc(128, 128, 96, 0, Math.PI * 2); c.stroke();
        c.setLineDash([]);
        c.lineWidth = 1.5;
        c.strokeStyle = kind === 'me' ? 'rgba(88, 181, 172, 0.40)' : 'rgba(216, 170, 114, 0.16)';
        c.beginPath(); c.arc(128, 128, 116, 0, Math.PI * 2); c.stroke();
        const tex = new THREE.CanvasTexture(cv);
        tex.encoding = THREE.sRGBEncoding;
        return tex;
    }

    const el = (tag, cls, text) => {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
    };

    function create(options = {}) {
        // formation 'row' = berjajar rata (lobby lama); 'hero' = pemain sendiri di tengah depan dengan pose
        // sedikit menyamping, rekan di kiri-kanan agak ke belakang (layar utama bergaya lobby squad).
        const opts = Object.assign({ draggable: true, compact: false, formation: 'row', viewH: VIEW_H, feetAt: FEET_AT, heroYaw: 0.42 }, options);
        const HERO = opts.formation === 'hero';
        const root = el('div', 'cs-stage' + (opts.compact ? ' compact' : '') + (HERO ? ' cs-hero' : ''));
        const canvasWrap = el('div', 'cs-canvas');
        const slotsEl = el('div', 'cs-slots');
        root.append(canvasWrap, slotsEl);

        let renderer = null, scene = null, camera = null, discs = null;
        let width = 0, height = 0;
        let slots = [];               // data slot terakhir
        const figures = [];           // per indeks slot: { charId, token, figure|null, disc }
        let running = false, raf = 0, lastT = 0, acc = 0, disposed = false, observer = null;
        const tex = {};

        function ensureRenderer() {
            if (renderer || disposed) return !!renderer;
            try {
                renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
            } catch (err) {
                console.warn('[CharStage] WebGL tidak tersedia:', err);
                root.classList.add('no-gl');
                return false;
            }
            renderer.setClearColor(0x000000, 0);
            renderer.outputEncoding = THREE.sRGBEncoding;
            renderer.domElement.className = 'cs-gl';
            canvasWrap.appendChild(renderer.domElement);
            scene = new THREE.Scene();
            camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 40);
            scene.add(new THREE.HemisphereLight(0xfff0dc, 0x2b1f14, 1.05));
            const key = new THREE.DirectionalLight(0xfff1dc, 1.35);
            key.position.set(2.2, 4.2, 5);
            const rim = new THREE.DirectionalLight(0x58b5ac, 1.1);
            rim.position.set(-3.5, 2.6, -3.2);
            const fill = new THREE.DirectionalLight(0xd69650, 0.35);
            fill.position.set(-3, 1.2, 4);
            scene.add(key, rim, fill);
            if (HERO) { tex.normal = discTexture('shadow'); tex.me = discTexture('shadow-me'); tex.empty = discTexture('empty'); }
            else { tex.normal = discTexture('normal'); tex.me = discTexture('me'); tex.empty = discTexture('empty'); }
            discs = new THREE.Group();
            scene.add(discs);
            return true;
        }

        function layout() {
            if (!renderer) return;
            const w = root.clientWidth, h = root.clientHeight;
            if (w < 8 || h < 8) return;
            const dpr = Math.min(window.devicePixelRatio || 1, opts.compact ? 1.5 : 2);
            if (w !== width || h !== height || renderer.getPixelRatio() !== dpr) {
                width = w; height = h;
                renderer.setPixelRatio(dpr);
                renderer.setSize(w, h, false);
                renderer.domElement.style.width = w + 'px';
                renderer.domElement.style.height = h + 'px';
                camera.aspect = w / h;
                const dist = opts.viewH / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
                // feetAt boleh berupa fungsi (lebar, tinggi kanvas px): posisi kaki menyesuaikan ukuran layar
                const feetAt = typeof opts.feetAt === 'function' ? opts.feetAt(w, h) : opts.feetAt;
                const midY = opts.viewH * (0.5 - feetAt);   // tengah bingkai: kaki di feetAt dari bawah
                // formasi hero: kamera sedikit lebih rendah & menengadah -> karakter terasa lebih gagah
                camera.position.set(0, HERO ? midY * 0.78 : midY, dist);
                camera.lookAt(0, midY, 0);
                camera.updateProjectionMatrix();
            }
            placeFigures();
        }

        // Posisi tiap slot formasi hero: 0 tengah depan, lalu bergantian kiri / kanan makin ke belakang.
        // Jarak antar pemain dibuat rata di layar (bukan di dunia), dan saat ramai semua sedikit dikecilkan,
        // supaya 8 pemain tetap muat tanpa yang paling samping keluar layar.
        function heroSpot(i, viewW, count) {
            const rings = Math.max(1, Math.ceil((count - 1) / 2));
            const scale = rings <= 1 ? 1 : rings === 2 ? 0.9 : rings === 3 ? 0.8 : 0.72;
            if (i === 0) return { x: 0, z: 0, yaw: opts.heroYaw, s: scale };
            const ring = Math.ceil(i / 2);
            const side = i % 2 === 1 ? -1 : 1;
            const wide = Math.min(1.7, Math.max(0.85, viewW * 0.27));
            const step = rings <= 1 ? wide : Math.min(wide, (viewW * 0.94) / (2 * rings + 1));
            const z = -(rings <= 1 ? 0.85 : 0.55) * ring;
            const dist = opts.viewH / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
            const x = side * step * ring * (dist - z) / dist;   // posisi layar tetap rata walau makin ke belakang
            // kiri condong ke kiri, kanan condong ke kanan (seperti foto grup)
            return { x, z, yaw: side * (rings <= 1 ? 0.42 : 0.3), s: scale };
        }
        const _v = typeof THREE !== 'undefined' ? new THREE.Vector3() : null;
        function projectPct(x, y, z) {
            _v.set(x, y, z).project(camera);
            return { x: (_v.x + 1) * 50, y: (1 - _v.y) * 50 };
        }

        function placeFigures() {
            if (!renderer) return;
            if (HERO) return placeHero();
            const n = Math.max(1, slots.length);
            const viewW = VIEW_H * camera.aspect;
            const slotW = viewW / n;
            const fit = Math.min(1, (slotW * 0.9) / MODEL_W);
            for (let i = 0; i < figures.length; i++) {
                const f = figures[i];
                if (!f) continue;
                const nx = ((i + 0.5) / n - 0.5) * 2;     // -1..1
                const x = ((i + 0.5) / n - 0.5) * viewW;
                if (f.disc) {
                    f.disc.position.set(x, 0.01, 0);
                    const s = Math.max(0.5, Math.min(1.15, fit * 1.12));
                    f.disc.scale.setScalar(s);
                }
                if (f.figure) {
                    f.figure.root.position.set(x, 0, 0);
                    f.figure.pivot.scale.setScalar(fit);
                    f.baseYaw = -nx * 0.32;
                }
            }
        }

        function placeHero() {
            const viewW = opts.viewH * camera.aspect;
            const cells = slotsEl.children;
            for (let i = 0; i < Math.max(figures.length, slots.length); i++) {
                const spot = heroSpot(i, viewW, Math.max(figures.length, slots.length));
                const f = figures[i];
                if (f && f.disc) {
                    f.disc.position.set(spot.x, 0.01, spot.z);
                    f.disc.scale.set((i === 0 ? 1.05 : 0.85) * spot.s, 1, (i === 0 ? 0.75 : 0.6) * spot.s);
                }
                if (f && f.figure) {
                    f.figure.root.position.set(spot.x, 0, spot.z);
                    f.figure.pivot.scale.setScalar(spot.s);
                    f.baseYaw = spot.yaw;
                }
                const cell = cells[i];
                if (cell) {
                    const head = projectPct(spot.x, 2.22 * spot.s, spot.z);
                    const foot = projectPct(spot.x, -0.04, spot.z);
                    cell.style.left = head.x.toFixed(2) + '%';
                    cell.style.setProperty('--hy', Math.max(i === 0 ? 17 : 12, head.y).toFixed(2) + '%');
                    // papan nama (~32 px di bawah kaki) tetap di dalam panggung yang memotong isi di luar batas
                    const maxFy = Math.max(84, 100 - 3200 / Math.max(1, height));
                    cell.style.setProperty('--fy', Math.min(maxFy, foot.y).toFixed(2) + '%');
                    cell.style.zIndex = String(20 - i);
                    cell.classList.toggle('crowd', Math.max(figures.length, slots.length) > 5);
                }
            }
        }

        function syncFigures() {
            if (!ensureRenderer()) return;
            for (let i = 0; i < slots.length; i++) {
                const s = slots[i];
                let f = figures[i];
                if (!f) f = figures[i] = { charId: null, token: 0, figure: null, disc: null, kind: '', yaw: 0, baseYaw: 0, drag: 0 };
                const kind = s.empty ? 'empty' : (s.me ? 'me' : 'normal');
                if (!f.disc) {
                    const geo = new THREE.CircleGeometry(0.95, 64);
                    geo.rotateX(-Math.PI / 2);
                    f.disc = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex[kind], transparent: true, depthWrite: false }));
                    f.disc.renderOrder = -1;
                    discs.add(f.disc);
                    f.kind = kind;
                } else if (f.kind !== kind) {
                    f.disc.material.map = tex[kind];
                    f.disc.material.needsUpdate = true;
                    f.kind = kind;
                }
                f.gearWant = s.empty ? null : (s.gear || null);
                f.showWant = s.empty ? null : (Array.isArray(s.show) ? s.show : null);
                const want = s.empty ? null : (s.char || null);
                if (want !== f.charId) {
                    f.charId = want;
                    const token = ++f.token;
                    if (f.figure) { scene.remove(f.figure.root); disposeFigure(f.figure); f.figure = null; }
                    dropFish(f);
                    if (want) {
                        slotsEl.children[i] && slotsEl.children[i].classList.add('loading');
                        loadAsset(want).then((asset) => {
                            if (disposed || f.token !== token) return;
                            const cell = slotsEl.children[i];
                            if (cell) cell.classList.remove('loading');
                            if (!asset || !asset.base) { if (cell) cell.classList.add('failed'); return; }
                            f.figure = buildFigure(asset, want);
                            f.drag = 0;
                            f.gearKey = undefined;
                            syncRod(f);
                            syncFish(f);
                            scene.add(f.figure.root);
                            placeFigures();
                            if (cell) cell.classList.remove('failed');
                            wake();
                        });
                    }
                }
            }
            figures.forEach((f) => { if (f) { syncRod(f); syncFish(f); } });
            // slot berkurang: bersihkan sisa
            while (figures.length > slots.length) {
                const f = figures.pop();
                if (!f) continue;
                f.token++;
                if (f.rod) { f.rod.dispose(); f.rod = null; }
                dropFish(f);
                if (f.figure) { scene.remove(f.figure.root); disposeFigure(f.figure); }
                if (f.disc) { discs.remove(f.disc); f.disc.geometry.dispose(); f.disc.material.dispose(); }
            }
            placeFigures();
        }

        function syncRod(f) {
            const want = f.figure ? (f.gearWant || null) : null;
            if (f.gearKey === want && f.rodFig === f.figure) return;
            if (f.rod) {
                if (f.rod.group.parent) f.rod.group.parent.remove(f.rod.group);
                f.rod.dispose();
                f.rod = null;
            }
            f.gearKey = want;
            f.rodFig = f.figure;
            if (!want || !f.figure) return;
            f.rod = buildStageRod(want);
            if (f.rod) { f.figure.pivot.add(f.rod.group); attachStageLine(f.figure.pivot, f.rod); poseStageRod(f.figure, f.rod); updateStageLine(f.figure, f.rod); }
        }

        function dropFish(f) {
            const sf = f.fish;
            if (!sf) return;
            scene.remove(sf.mesh);
            if (sf.line) { scene.remove(sf.line); sf.line.geometry.dispose(); }
            f.fish = null;
        }
        function syncFish(f) {
            const want = f.figure && f.showWant ? f.showWant : null;
            const key = want ? want[0] + ':' + want[1] : '';
            if (f.fishKey === key && f.fishFig === f.figure) return;
            dropFish(f);
            f.fishKey = key;
            f.fishFig = f.figure;
            if (!want || !f.figure) return;
            f.fish = buildStageFish(want);
            if (f.fish) {
                scene.add(f.fish.mesh);
                if (f.fish.line) scene.add(f.fish.line);
                updateStageFish(f.figure, f.fish, 0);
            }
        }

        function disposeFigure(fig) {
            if (fig.mixer) fig.mixer.stopAllAction();
            fig.root.traverse((o) => { if (o.isSkinnedMesh && o.skeleton && o.skeleton.dispose) o.skeleton.dispose(); });
        }

        // ---------- DOM keterangan tiap kolom ----------
        function renderCaptions() {
            if (!HERO) slotsEl.style.gridTemplateColumns = 'repeat(' + Math.max(1, slots.length) + ', minmax(0, 1fr))';
            const old = Array.from(slotsEl.children);
            const loadingFlags = old.map((c) => c.classList.contains('loading'));
            slotsEl.replaceChildren();
            slots.forEach((s, i) => {
                const cell = el('div', 'cs-slot' + (s.me ? ' me' : '') + (s.empty ? ' empty' : ''));
                if (loadingFlags[i] && s.char) cell.classList.add('loading');
                const head = el('div', 'cs-head');
                if (s.empty) {
                    if (s.name !== '') head.appendChild(el('span', 'cs-name dim', s.name || 'Slot kosong'));
                } else {
                    const name = el('span', 'cs-name', s.name || '-');
                    head.appendChild(name);
                    if (s.sub) head.appendChild(el('small', 'cs-sub', s.sub));
                }
                // formasi hero: nama + status jadi satu papan nama di bawah kaki
                const foot = HERO ? head : el('div', 'cs-foot');
                if (s.badge) foot.appendChild(el('span', 'cs-badge ' + (s.badgeClass || ''), s.badge));
                if (s.onKick) {
                    const kick = el('button', 'cs-kick', '✕');
                    kick.type = 'button';
                    kick.title = 'Keluarkan ' + (s.name || '');
                    kick.addEventListener('click', (e) => { e.stopPropagation(); s.onKick(); });
                    foot.appendChild(kick);
                }
                const spin = el('i', 'cs-spin');
                if (HERO) cell.append(head, spin); else cell.append(head, spin, foot);
                if (s.onInvite) {
                    const inv = el('button', 'cs-invite', '+');
                    inv.type = 'button';
                    inv.title = 'Undang pemain';
                    inv.addEventListener('click', (e) => { e.stopPropagation(); s.onInvite(); });
                    cell.appendChild(inv);
                }
                if (s.me && (s.onPrev || s.onNext)) {
                    const prev = el('button', 'cs-arrow prev', '‹');
                    const next = el('button', 'cs-arrow next', '›');
                    prev.type = next.type = 'button';
                    prev.setAttribute('aria-label', 'Karakter sebelumnya');
                    next.setAttribute('aria-label', 'Karakter berikutnya');
                    prev.addEventListener('click', (e) => { e.stopPropagation(); if (s.onPrev) s.onPrev(); });
                    next.addEventListener('click', (e) => { e.stopPropagation(); if (s.onNext) s.onNext(); });
                    cell.append(prev, next);
                }
                slotsEl.appendChild(cell);
            });
            if (HERO && renderer) placeHero();
        }

        // ---------- putar karakter sendiri dengan seret ----------
        let dragIdx = -1, dragX = 0, dragId = null;
        function meIndex() { return slots.findIndex((s) => s.me); }
        if (opts.draggable) {
            root.addEventListener('pointerdown', (e) => {
                if (e.target.closest && e.target.closest('button')) return;
                const idx = meIndex();
                if (idx < 0) return;
                dragIdx = idx; dragX = e.clientX; dragId = e.pointerId;
                try { root.setPointerCapture(e.pointerId); } catch (_) {}
                root.classList.add('dragging');
            });
            root.addEventListener('pointermove', (e) => {
                if (dragIdx < 0 || e.pointerId !== dragId) return;
                const f = figures[dragIdx];
                if (f) f.drag += (e.clientX - dragX) * 0.012;
                dragX = e.clientX;
            });
            const end = (e) => {
                if (dragIdx < 0 || (e && e.pointerId !== dragId)) return;
                dragIdx = -1; dragId = null;
                root.classList.remove('dragging');
            };
            root.addEventListener('pointerup', end);
            root.addEventListener('pointercancel', end);
        }

        // ---------- loop gambar ----------
        function frame(t) {
            raf = 0;
            if (disposed || !running) return;
            if (!root.isConnected) { running = false; return; }
            raf = requestAnimationFrame(frame);
            const dt = Math.min(0.1, (t - lastT) / 1000);
            lastT = t;
            acc += dt;
            if (acc < 1 / FPS - 0.002) return;
            const step = acc;
            acc = 0;
            if (document.hidden || !renderer || !root.clientWidth) return;
            if (width !== root.clientWidth || height !== root.clientHeight) layout();
            for (let i = 0; i < figures.length; i++) {
                const f = figures[i];
                if (!f || !f.figure) continue;
                const g = f.figure.grip;
                gripRestore(g);
                if (f.figure.mixer) f.figure.mixer.update(step);
                gripSave(g);
                if (f.drag && dragIdx !== i) f.drag *= Math.exp(-step * 1.6);   // kembali menghadap depan perlahan
                if (Math.abs(f.drag) < 0.001) f.drag = 0;
                f.figure.pivot.rotation.y = f.baseYaw + f.drag;
                if (f.rod && f.rodFig === f.figure) { poseStageRod(f.figure, f.rod); updateStageLine(f.figure, f.rod); }
                else if (g && g.on) g.on = false;   // tanpa joran: pose tangan kembali ke animasi idle (sudah dipulihkan di atas)
                if (f.fish && f.fishFig === f.figure) updateStageFish(f.figure, f.fish, step);
            }
            renderer.render(scene, camera);
        }
        function wake() {
            if (disposed || running || !root.isConnected) return;
            running = true;
            lastT = performance.now();
            if (!raf) raf = requestAnimationFrame(frame);
        }

        function pause() {
            running = false;
            if (raf) { cancelAnimationFrame(raf); raf = 0; }
        }

        function setSlots(list) {
            slots = Array.isArray(list) ? list.slice() : [];
            renderCaptions();
            syncFigures();
            layout();
            wake();
        }

        function attach(parent, before) {
            if (disposed) return;
            if (root.parentNode !== parent) {
                if (before) parent.insertBefore(root, before); else parent.appendChild(root);
            }
            if (!observer && typeof ResizeObserver !== 'undefined') {
                observer = new ResizeObserver(() => layout());
                observer.observe(root);
            }
            ensureRenderer();
            layout();
            wake();
        }

        function dispose() {
            if (disposed) return;
            disposed = true;
            running = false;
            if (raf) cancelAnimationFrame(raf);
            if (observer) observer.disconnect();
            figures.forEach((f) => { if (f && f.figure) disposeFigure(f.figure); });
            if (renderer) {
                Object.values(tex).forEach((t) => t.dispose());
                renderer.dispose();
                if (renderer.forceContextLoss) renderer.forceContextLoss();
                if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
            }
            if (root.parentNode) root.parentNode.removeChild(root);
            renderer = scene = camera = null;
        }

        return { el: root, setSlots, attach, dispose, pause, resume: wake, relayout: layout };
    }

    window.PandoraCharStage = { create, preload: loadAsset };
})();
