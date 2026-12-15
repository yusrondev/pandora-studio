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
        return { root, pivot, mixer, height: base, hand, model: clone, grip: buildGripRig(clone) };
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
            return rod;
        } catch (e) { console.warn('[CharStage] joran gagal dibuat', e); return null; }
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
            // bayangan lembut di tanah (formasi 'hero' / layar utama): tanpa cincin agar terasa sinematik
            const me = kind === 'shadow-me';
            grd.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
            grd.addColorStop(0.45, 'rgba(0, 0, 0, 0.34)');
            grd.addColorStop(1, 'rgba(0, 0, 0, 0)');
            c.fillStyle = grd;
            c.fillRect(0, 0, 256, 256);
            if (me) {
                const glow = c.createRadialGradient(128, 128, 30, 128, 128, 124);
                glow.addColorStop(0, 'rgba(232, 160, 80, 0.0)');
                glow.addColorStop(0.7, 'rgba(232, 160, 80, 0.16)');
                glow.addColorStop(1, 'rgba(232, 160, 80, 0)');
                c.fillStyle = glow;
                c.fillRect(0, 0, 256, 256);
            }
            const t = new THREE.CanvasTexture(cv);
            t.encoding = THREE.sRGBEncoding;
            return t;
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
                const midY = opts.viewH * (0.5 - opts.feetAt);   // tengah bingkai: kaki di feetAt dari bawah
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
                    cell.style.setProperty('--fy', Math.min(84, foot.y).toFixed(2) + '%');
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
                    const geo = new THREE.CircleGeometry(0.95, 40);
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
                const want = s.empty ? null : (s.char || null);
                if (want !== f.charId) {
                    f.charId = want;
                    const token = ++f.token;
                    if (f.figure) { scene.remove(f.figure.root); disposeFigure(f.figure); f.figure = null; }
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
                            scene.add(f.figure.root);
                            placeFigures();
                            if (cell) cell.classList.remove('failed');
                            wake();
                        });
                    }
                }
            }
            figures.forEach((f) => { if (f) syncRod(f); });
            // slot berkurang: bersihkan sisa
            while (figures.length > slots.length) {
                const f = figures.pop();
                if (!f) continue;
                f.token++;
                if (f.rod) { f.rod.dispose(); f.rod = null; }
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
            if (f.rod) { f.figure.pivot.add(f.rod.group); poseStageRod(f.figure, f.rod); }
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
                if (f.rod && f.rodFig === f.figure) poseStageRod(f.figure, f.rod);
                else if (g && g.on) g.on = false;   // tanpa joran: pose tangan kembali ke animasi idle (sudah dipulihkan di atas)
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
