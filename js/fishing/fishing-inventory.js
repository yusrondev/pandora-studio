/* =========================================================
   INVENTORY TERPADU & PRATINJAU KARAKTER (PandoraFishBag + PandoraCharPreview)
   - GEAR: alat pancing + umpan per joran (kiri), karakter asli dengan pose preview sendiri
     (idle / pegang joran, tidak ikut aktivitas di dunia) di tengah, pamerkan ikan (kanan),
     tooltip statistik joran melayang (toggle).
   - TAS, KOLEKSI, TOKO (kategori Joran / Umpan).
   Membuka inventory tidak memperlambat waktu: dunia & karakter tetap berjalan normal.
   ========================================================= */
const FISH_BAG_CAPACITY = 30;
const FISH_RARITY_ORDER = ['Umum', 'Sedang', 'Jarang', 'Langka', 'Epik', 'Legendaris'];
const FISH_GEAR_SLOTS = [
    { id: 'bambu', kind: 'rod', label: 'Bambu' },
    { id: 'karbon', kind: 'rod', label: 'Karbon' },
    { id: 'ultralight', kind: 'rod', label: 'Ultralight' },
    { id: 'fiber', kind: 'rod', label: 'Fiber' }
];

// ---------- Gambar ikan 3D (thumbnail) ----------
const PandoraFishThumbs = {
    cache: {},
    W: 384,
    H: 192,

    get(species) {
        if (this.cache[species]) return this.cache[species];
        let url = null;
        try { url = this.render3D(species); } catch (e) { url = null; }
        if (!url) url = this.svgFallback(species);
        this.cache[species] = url;
        return url;
    },

    render3D(species) {
        const TP = window.TerraPaint;
        if (!TP || !TP.fishSpecies || !TP.fishGeometry || !TP.fishMaterial || typeof renderer === 'undefined') return null;
        const k = TP.fishSpecies.findIndex(p => p.n === species);
        const src = k >= 0 ? TP.fishGeometry(k) : null;
        if (!src) return null;
        const geo = src.clone();
        const ph = new THREE.InstancedBufferAttribute(new Float32Array([0, -0.6, 0, 0]), 4);
        geo.setAttribute('aPh', ph);
        const mesh = new THREE.InstancedMesh(geo, TP.fishMaterial, 1);
        mesh.setMatrixAt(0, new THREE.Matrix4());
        mesh.frustumCulled = false;
        geo.computeBoundingBox();
        const bb = geo.boundingBox, cz = (bb.min.z + bb.max.z) / 2, cy = (bb.min.y + bb.max.y) / 2;
        mesh.position.set(0, -cy, -cz);
        const sc = new THREE.Scene();
        sc.add(mesh);
        sc.add(new THREE.HemisphereLight(0xe4ecf2, 0x3b3428, 0.95));
        const key = new THREE.DirectionalLight(0xfff4e2, 1.7);
        key.position.set(-2, 4, 2.5);
        sc.add(key);
        const rim = new THREE.DirectionalLight(0x9fc4dc, 0.7);
        rim.position.set(2, 1, -3);
        sc.add(rim);
        const W = this.W, H = this.H, asp = W / H;
        const len = bb.max.z - bb.min.z, hgt = bb.max.y - bb.min.y;
        const half = Math.max(len * 0.54, hgt * asp * 0.56);
        const cam = new THREE.OrthographicCamera(-half, half, half / asp, -half / asp, 0.1, 20);
        cam.position.set(-6, 1.3, 0.9);
        cam.lookAt(0, 0, 0);
        const rt = new THREE.WebGLRenderTarget(W, H);
        rt.texture.encoding = THREE.sRGBEncoding;
        const prevRT = renderer.getRenderTarget();
        const prevCol = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha();
        const prevShadow = renderer.shadowMap.autoUpdate;
        renderer.shadowMap.autoUpdate = false;
        renderer.setRenderTarget(rt);
        renderer.setClearColor(0x000000, 0);
        renderer.clear();
        renderer.render(sc, cam);
        const buf = new Uint8Array(W * H * 4);
        renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
        renderer.setRenderTarget(prevRT);
        renderer.setClearColor(prevCol, prevA);
        renderer.shadowMap.autoUpdate = prevShadow;
        rt.dispose();
        geo.dispose();
        let any = false;
        for (let i = 3; i < buf.length; i += 16) if (buf[i] > 8) { any = true; break; }
        if (!any) return null;
        const big = document.createElement('canvas');
        big.width = W; big.height = H;
        const bctx = big.getContext('2d');
        const img = bctx.createImageData(W, H);
        for (let y = 0; y < H; y++) img.data.set(buf.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
        bctx.putImageData(img, 0, 0);
        const out = document.createElement('canvas');
        out.width = W / 2; out.height = H / 2;
        const octx = out.getContext('2d');
        octx.imageSmoothingQuality = 'high';
        octx.drawImage(big, 0, 0, W / 2, H / 2);
        return out.toDataURL('image/png');
    },

    svgFallback(species) {
        const info = FISH_SPECIES_INFO[species] || FISH_SPECIES_INFO.Mas;
        const c = '#' + info.color.toString(16).padStart(6, '0');
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 48"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="#e8e2d2"/></linearGradient></defs>` +
            `<path d="M8 24c10-13 34-16 56-8l14-9-3 17 3 17-14-9c-22 8-46 5-56-8z" fill="url(#g)" stroke="#000" stroke-opacity=".35"/><circle cx="58" cy="21" r="2.2" fill="#111"/></svg>`;
        return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
    }
};

// ---------- Gambar umpan 3D realistis (kail + umpan dari PandoraFishingGear.buildHook) ----------
const PandoraBaitThumbs = {
    cache: {},
    S: 384,

    get(id) {
        if (id in this.cache) return this.cache[id];
        let url = null;
        try { url = this.render(id); } catch (e) { url = null; }
        if (url) this.cache[id] = url;
        return url;
    },

    render(id) {
        if (typeof renderer === 'undefined' || !window.PandoraFishingGear || !FISHING_TACKLE_TYPES[id]) return null;
        const built = PandoraFishingGear.buildHook(id);
        const g = built.group;
        // sudut 3/4 realistis agar kail logam & tekstur 3D umpan tampak berdimensi
        g.rotation.set(0.18, 0.42, -0.22);
        g.updateMatrixWorld(true);
        const bb = new THREE.Box3().setFromObject(g);
        const center = bb.getCenter(new THREE.Vector3());
        const size = bb.getSize(new THREE.Vector3());
        g.position.sub(center);
        g.updateMatrixWorld(true);

        const half = Math.max(size.x, size.y, size.z) * 0.62;
        const sc = new THREE.Scene();
        sc.add(g);
        sc.add(new THREE.HemisphereLight(0xf2f6ff, 0x262018, 1.05));
        const key = new THREE.DirectionalLight(0xfff4e2, 1.75);
        key.position.set(-1.2, 2.2, 2.6);
        sc.add(key);
        const rim = new THREE.DirectionalLight(0x8ec4e8, 0.95);
        rim.position.set(1.8, -0.6, -2.0);
        sc.add(rim);
        const fill = new THREE.DirectionalLight(0xffcf9e, 0.45);
        fill.position.set(1.4, 0.8, 1.8);
        sc.add(fill);

        const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.001, 10);
        cam.position.set(0, 0, 2);
        cam.lookAt(0, 0, 0);

        const S = this.S;
        const rt = new THREE.WebGLRenderTarget(S, S, { samples: 4 });
        rt.texture.encoding = THREE.sRGBEncoding;
        const prevRT = renderer.getRenderTarget();
        const prevCol = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha();
        const prevShadow = renderer.shadowMap.autoUpdate;
        renderer.shadowMap.autoUpdate = false;
        renderer.setRenderTarget(rt);
        renderer.setClearColor(0x000000, 0);
        renderer.clear();
        renderer.render(sc, cam);
        const buf = new Uint8Array(S * S * 4);
        renderer.readRenderTargetPixels(rt, 0, 0, S, S, buf);
        renderer.setRenderTarget(prevRT);
        renderer.setClearColor(prevCol, prevA);
        renderer.shadowMap.autoUpdate = prevShadow;
        rt.dispose();
        g.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });

        let any = false;
        for (let i = 3; i < buf.length; i += 32) if (buf[i] > 8) { any = true; break; }
        if (!any) return null;
        const big = document.createElement('canvas');
        big.width = S; big.height = S;
        const bctx = big.getContext('2d');
        const img = bctx.createImageData(S, S);
        for (let y = 0; y < S; y++) img.data.set(buf.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
        bctx.putImageData(img, 0, 0);
        const out = document.createElement('canvas');
        out.width = S / 2; out.height = S / 2;
        const octx = out.getContext('2d');
        octx.imageSmoothingQuality = 'high';
        octx.drawImage(big, 0, 0, S / 2, S / 2);
        return out.toDataURL('image/png');
    }
};
window.PandoraBaitThumbs = PandoraBaitThumbs;

// ---------- Pratinjau Karakter 3D (model asli, pose preview sendiri) ----------
const PandoraCharPreview = {
    // Pratinjau memakai MODEL KARAKTER ASLI (wolfCharacter), tetapi dengan pose sendiri:
    // tiap frame tulang disimpan -> dipasangi animasi idle preview (+ pegang joran yang dipilih) ->
    // dirender di studio gelap -> tulang dikembalikan persis. Jadi karakter di dunia (memancing,
    // berjalan, dsb.) dan yang dilihat pemain lain sama sekali tidak terpengaruh.
    group: null,
    cam: null,
    keyLight: null,
    rimLight: null,
    accentLight: null,
    pedestal: null,

    model: null,
    boneList: null,
    snapQ: null,
    snapP: null,
    snapS: null,
    mixer: null,
    hand: null,

    rodId: null,
    hookBait: null,
    rod: null,
    bobber: null,
    hook: null,
    line: null,
    rodWeight: 0,

    showKey: '',
    showFish: null,

    yawOffset: -0.22,
    targetYaw: -0.22,
    yawVel: 0,
    time: 0,
    dragging: false,
    dragId: null,
    lastX: 0,

    _v1: new THREE.Vector3(),
    _v2: new THREE.Vector3(),
    _v3: new THREE.Vector3(),
    _v4: new THREE.Vector3(),
    _v5: new THREE.Vector3(),
    _q1: new THREE.Quaternion(),
    _q2: new THREE.Quaternion(),
    _q3: new THREE.Quaternion(),
    _m1: new THREE.Matrix4(),
    _col: new THREE.Color(),
    _clearCol: new THREE.Color(0x110d09),

    ensureStudio() {
        if (this.group) return;
        this.cam = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
        const g = new THREE.Group();
        g.name = 'InvPreviewStudio';
        g.add(new THREE.HemisphereLight(0xe8dfd0, 0x241a11, 0.98));
        const key = new THREE.DirectionalLight(0xfff1dc, 1.55);
        const rim = new THREE.DirectionalLight(0x58b5ac, 1.05);
        const accent = new THREE.DirectionalLight(0xd69650, 0.42);
        [key, rim, accent].forEach((l) => { g.add(l); g.add(l.target); });
        this.keyLight = key; this.rimLight = rim; this.accentLight = accent;

        const cv = document.createElement('canvas');
        cv.width = 256; cv.height = 256;
        const c = cv.getContext('2d');
        const grd = c.createRadialGradient(128, 128, 12, 128, 128, 124);
        grd.addColorStop(0, 'rgba(48, 36, 24, 0.68)');
        grd.addColorStop(0.55, 'rgba(30, 22, 15, 0.34)');
        grd.addColorStop(0.82, 'rgba(18, 14, 10, 0.08)');
        grd.addColorStop(1, 'rgba(14, 10, 7, 0)');
        c.fillStyle = grd;
        c.fillRect(0, 0, 256, 256);
        c.strokeStyle = 'rgba(88, 181, 172, 0.30)';
        c.lineWidth = 2;
        c.beginPath(); c.arc(128, 128, 88, 0, Math.PI * 2); c.stroke();
        c.strokeStyle = 'rgba(216, 170, 114, 0.18)';
        c.lineWidth = 1.5;
        c.beginPath(); c.arc(128, 128, 108, 0, Math.PI * 2); c.stroke();
        const discGeo = new THREE.CircleGeometry(1.18, 48);
        discGeo.rotateX(-Math.PI / 2);
        const disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false }));
        g.add(disc);
        this.pedestal = disc;
        this.group = g;
    },

    // Kompilasi shader karakter untuk cahaya studio di awal (layar loading). Tanpa ini, membuka tab Gear
    // pertama kali tersendat ±0,2 s di PC (lebih lama di HP) karena semua material karakter dikompilasi ulang.
    warm() {
        const w = window.wolfCharacter;
        if (typeof renderer === 'undefined' || typeof scene === 'undefined' || !w || !w.root) return;
        this.ensureStudio();
        const children = scene.children.slice(), prev = children.map(c => c.visible), rootVis = w.root.visible, fog = scene.fog;
        children.forEach(c => { if (c !== w.root) c.visible = false; });
        w.root.visible = true;
        scene.add(this.group);
        scene.fog = null;
        this.group.updateMatrixWorld(true);
        try { renderer.compile(scene, this.cam); }
        finally {
            scene.remove(this.group);
            children.forEach((c, i) => { c.visible = prev[i]; });
            w.root.visible = rootVis;
            scene.fog = fog;
        }
    },

    bone(w, name) {
        const H = window.PandoraHitboxSystem;
        return H && H.resolveBone ? H.resolveBone(w, name) : null;
    },

    // Siapkan daftar tulang, mixer preview (idle), dan info telapak kanan untuk model aktif
    bindModel(w) {
        const model = w.modelMesh || w.meshContainer;
        if (!model) return false;
        if (this.model === model && this.boneList) return true;
        if (this.mixer) { this.mixer.stopAllAction(); this.mixer = null; }
        this.model = model;
        const list = [];
        model.traverse((o) => { if (o.isBone) list.push(o); });
        this.boneList = list;
        this.snapQ = list.map(() => new THREE.Quaternion());
        this.snapP = list.map(() => new THREE.Vector3());
        this.snapS = list.map(() => new THREE.Vector3());

        let clip = w.actions && w.actions.idle && w.actions.idle.getClip ? w.actions.idle.getClip() : null;
        if (!clip && window.HeroAssetManager && HeroAssetManager.clips) clip = HeroAssetManager.clips.idle || null;
        if (clip) {
            this.mixer = new THREE.AnimationMixer(model);
            const act = this.mixer.clipAction(clip);
            act.setLoop(THREE.LoopRepeat);
            act.setEffectiveWeight(1);
            act.play();
        }

        const B = {
            spine: this.bone(w, 'Spine'), spine1: this.bone(w, 'Spine1'), spine2: this.bone(w, 'Spine2'),
            head: this.bone(w, 'Head'), hips: this.bone(w, 'Hips'),
            rArm: this.bone(w, 'RightArm'), lArm: this.bone(w, 'LeftArm'),
            rFore: this.bone(w, 'RightForeArm'), rHand: this.bone(w, 'RightHand'),
            rThigh: this.bone(w, 'RightUpLeg'), rKnee: this.bone(w, 'RightLeg')
        };
        this.bones = B;
        this.hand = null;
        if (B.rHand) {
            const index1 = this.bone(w, 'RightHandIndex1') || this.bone(w, 'RightHandMiddle1');
            const thumb1 = this.bone(w, 'RightHandThumb1');
            const F = index1 ? index1.position.clone().normalize() : new THREE.Vector3(0, 1, 0);
            const L = thumb1 ? thumb1.position.clone() : new THREE.Vector3(-1, 0, 0);
            L.addScaledVector(F, -L.dot(F));
            if (L.lengthSq() < 1e-10) L.set(-1, 0, 0);
            L.normalize();
            const qB = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(F, L, new THREE.Vector3().crossVectors(F, L)));
            const fingers = ['Index', 'Middle', 'Ring', 'Pinky']
                .map((f) => [1, 2, 3].map((n) => this.bone(w, 'RightHand' + f + n)).filter(Boolean))
                .filter((ch) => ch.length);
            const thumb = [1, 2, 3].map((n) => this.bone(w, 'RightHandThumb' + n)).filter(Boolean);
            this.hand = { qB, qBInv: qB.clone().invert(), index1, fingers, thumb };
        }
        return true;
    },

    snapshot() {
        const L = this.boneList;
        for (let i = 0; i < L.length; i++) {
            this.snapQ[i].copy(L[i].quaternion);
            this.snapP[i].copy(L[i].position);
            this.snapS[i].copy(L[i].scale);
        }
    },

    restore(w) {
        const L = this.boneList;
        for (let i = 0; i < L.length; i++) {
            L[i].quaternion.copy(this.snapQ[i]);
            L[i].position.copy(this.snapP[i]);
            L[i].scale.copy(this.snapS[i]);
        }
        w.root.updateMatrixWorld(true);
    },

    _setWorldQuat(bone, q) {
        bone.parent.getWorldQuaternion(this._q1).invert();
        bone.quaternion.copy(this._q1.multiply(q));
        bone.updateMatrixWorld(true);
    },

    _rotateWorld(bone, q) {
        bone.getWorldQuaternion(this._q2);
        this._q3.copy(q).multiply(this._q2);
        this._setWorldQuat(bone, this._q3);
    },

    _rotateToward(bone, from, to) {
        if (from.lengthSq() < 1e-12 || to.lengthSq() < 1e-12) return;
        this._rotateWorld(bone, new THREE.Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize()));
    },

    // ---------- Joran studio (terpisah dari joran asli) ----------
    desiredRodId() {
        const B = window.PandoraFishBag;
        const F = window.PandoraFishing;
        if (B && B.tipRod && FISHING_ROD_TYPES[B.tipRod]) return B.tipRod;
        if (F && F.equipped && FISHING_ROD_TYPES[F.rodId]) return F.rodId;
        return null;
    },

    clearRod() {
        const g = this.group;
        if (this.rod) { g.remove(this.rod.group); this.rod.dispose(); this.rod = null; }
        if (this.bobber) { g.remove(this.bobber); this.bobber = null; }
        if (this.hook) { g.remove(this.hook.group); this.hook = null; }
        if (this.line) { g.remove(this.line); this.line.geometry.dispose(); this.line = null; }
    },

    syncRod(wantId) {
        const F = window.PandoraFishing;
        const bait = wantId && F && F.baitFor ? F.baitFor(wantId) : 'cacing';
        const skin = wantId && F && F.skinFor ? F.skinFor(wantId) : null;
        if (wantId === this.rodId && bait === this.hookBait && skin === this.skinId) return;
        if (wantId !== this.rodId || skin !== this.skinId) this.clearRod();
        this.rodId = wantId;
        this.skinId = skin;
        this.hookBait = bait;
        if (!wantId || !window.PandoraFishingGear || !FISHING_ROD_TYPES[wantId]) return;
        const g = this.group;
        if (!this.rod) {
            this.rod = PandoraFishingGear.buildRod(wantId, skin);
            g.add(this.rod.group);
            this.bobber = PandoraFishingGear.buildBobber();
            g.add(this.bobber);
            const lineGeo = new THREE.BufferGeometry();
            lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
            const skl = skin && window.PandoraRodSkins ? (PandoraRodSkins.byId(skin) || {}).line : null;
            this.line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: skl ? (skl.glow2 || skl.glow || skl.color) : 0xcfd6c6, transparent: true, opacity: skl ? 1 : 0.72 }));
            this.line.frustumCulled = false;
            g.add(this.line);
        }
        if (this.hook) g.remove(this.hook.group);
        this.hook = PandoraFishingGear.buildHook(bait);
        g.add(this.hook.group);
    },

    hideRod() {
        if (this.rod) this.rod.group.visible = false;
        if (this.bobber) this.bobber.visible = false;
        if (this.hook) this.hook.group.visible = false;
        if (this.line) this.line.visible = false;
    },

    // Pose pegang joran di atas idle preview (IK lengan kanan + genggaman), frame badan dari root karakter
    poseWithRod(w, wgt) {
        const B = this.bones, hand = this.hand;
        if (!this.rod || !B.rArm || !B.rFore || !B.rHand || !hand || wgt <= 0.001) { this.hideRod(); return; }
        const root = w.root;
        const yaw = root.rotation.y;
        const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
        const right = new THREE.Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
        const up = new THREE.Vector3(0, 1, 0);
        const rs = B.rArm.getWorldPosition(this._v1);
        const ls = B.lArm ? B.lArm.getWorldPosition(this._v2) : rs;
        const chest = rs.clone().add(ls).multiplyScalar(0.5);
        const shoulderY = chest.y;
        const sc = THREE.MathUtils.clamp((shoulderY - root.position.y) / 1.6, 0.6, 1.6);

        // Samakan persis dengan pose bawa joran in-game (FISH_POSES.carry) agar identik dan natural
        const breath = Math.sin(this.time * 1.55);
        const pr = THREE.MathUtils.degToRad(34 + breath * 0.9);
        const yr = THREE.MathUtils.degToRad(11);
        const hdir = fwd.clone().multiplyScalar(Math.cos(yr)).addScaledVector(right, Math.sin(yr));
        const D = hdir.clone().multiplyScalar(Math.cos(pr)).addScaledVector(up, Math.sin(pr)).normalize();
        const U = hdir.clone().multiplyScalar(-Math.sin(pr)).addScaledVector(up, Math.cos(pr)).normalize();
        const X = new THREE.Vector3().crossVectors(D, U);
        const rodQuat = new THREE.Quaternion().setFromRotationMatrix(this._m1.makeBasis(X, D, U));
        const grip = chest.clone()
            .addScaledVector(right, 0.31 * sc)
            .addScaledVector(up, (-0.29 + breath * 0.01) * sc)
            .addScaledVector(fwd, 0.34 * sc);
        // Pelindung silinder torso agar tangan & gagang tidak pernah menembus rompi/badan
        if (B.hips) {
            const hipsP = B.hips.getWorldPosition(this._v3);
            const segY = Math.max(0.25, chest.y - hipsP.y);
            const tH = THREE.MathUtils.clamp((grip.y - hipsP.y) / segY, -0.15, 1.05);
            const cX = hipsP.x + (chest.x - hipsP.x) * tH;
            const cZ = hipsP.z + (chest.z - hipsP.z) * tH;
            const dx = grip.x - cX, dz = grip.z - cZ;
            const dXZ = Math.hypot(dx, dz);
            const torsoR = Math.max(0.21, (rs.distanceTo(ls) * 0.5 || 0.2) * 1.05);
            const minClear = torsoR + 0.08 * sc;
            if (dXZ < minClear) {
                if (dXZ > 1e-4) {
                    const push = minClear - dXZ;
                    grip.x += (dx / dXZ) * push;
                    grip.z += (dz / dXZ) * push;
                } else {
                    grip.addScaledVector(fwd, minClear);
                }
            }
        }
        const rodPos = grip.clone().addScaledVector(D, -this.rod.gripY);

        const thR = THREE.MathUtils.degToRad(38);
        const Fb = D.clone().multiplyScalar(Math.cos(thR)).addScaledVector(U, -Math.sin(thR)).normalize();
        const Lb = D.clone().multiplyScalar(Math.sin(thR)).addScaledVector(U, Math.cos(thR)).normalize();
        const Nb = new THREE.Vector3().crossVectors(U, D).normalize();
        this._m1.makeBasis(Fb, Lb, this._v5.crossVectors(Fb, Lb));
        const qHand = new THREE.Quaternion().setFromRotationMatrix(this._m1).multiply(hand.qBInv);
        let palmLen = 0.09;
        if (hand.index1) {
            palmLen = B.rHand.getWorldPosition(this._v3).distanceTo(hand.index1.getWorldPosition(this._v4));
            if (!(palmLen > 0.03 && palmLen < 0.25)) palmLen = 0.09;
        }
        const wristTarget = grip.clone().addScaledVector(Fb, -palmLen * 0.6).addScaledVector(Nb, -0.027).addScaledVector(Lb, -0.004);
        const poleR = chest.clone().addScaledVector(right, 0.82 * sc).addScaledVector(up, -0.52 * sc).addScaledVector(fwd, -0.22 * sc);

        const arm = [B.rArm, B.rFore, B.rHand];
        const before = arm.map((bn) => bn.quaternion.clone());
        const a = B.rArm.getWorldPosition(new THREE.Vector3());
        const b = B.rFore.getWorldPosition(new THREE.Vector3());
        const c = B.rHand.getWorldPosition(new THREE.Vector3());
        const la = a.distanceTo(b), lb = b.distanceTo(c);
        const toT = wristTarget.clone().sub(a);
        let d = toT.length();
        if (d > 1e-5) {
            const dir = toT.divideScalar(d);
            d = THREE.MathUtils.clamp(d, Math.abs(la - lb) + 1e-3, (la + lb) * 0.998);
            const pv = poleR.clone().sub(a);
            pv.addScaledVector(dir, -pv.dot(dir));
            if (pv.lengthSq() < 1e-10) pv.set(0, -1, 0).addScaledVector(dir, -dir.y);
            pv.normalize();
            const cosA = THREE.MathUtils.clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1);
            const sinA = Math.sqrt(1 - cosA * cosA);
            const elbow = a.clone().addScaledVector(dir, cosA * la).addScaledVector(pv, sinA * la);
            const wrist = a.clone().addScaledVector(dir, d);
            this._rotateToward(B.rArm, b.clone().sub(a), elbow.sub(a));
            const b2 = B.rFore.getWorldPosition(new THREE.Vector3());
            const c2 = B.rHand.getWorldPosition(new THREE.Vector3());
            this._rotateToward(B.rFore, c2.sub(b2), wrist.sub(b2));
        }
        const axis = B.rHand.getWorldPosition(new THREE.Vector3()).sub(B.rFore.getWorldPosition(new THREE.Vector3())).normalize();
        const delta = qHand.clone().multiply(B.rHand.getWorldQuaternion(new THREE.Quaternion()).invert());
        if (delta.w < 0) { delta.x *= -1; delta.y *= -1; delta.z *= -1; delta.w *= -1; }
        const proj = axis.dot(new THREE.Vector3(delta.x, delta.y, delta.z));
        const twist = new THREE.Quaternion(axis.x * proj, axis.y * proj, axis.z * proj, delta.w);
        if (twist.lengthSq() > 1e-8) { twist.normalize(); this._rotateWorld(B.rFore, new THREE.Quaternion().slerp(twist, 0.5)); }
        this._setWorldQuat(B.rHand, qHand);
        if (wgt < 0.999) {
            arm.forEach((bn, i) => { const ik = bn.quaternion.clone(); bn.quaternion.copy(before[i]).slerp(ik, wgt); });
            B.rArm.updateMatrixWorld(true);
        }

        const hq = B.rHand.getWorldQuaternion(new THREE.Quaternion());
        const basisQ = hq.clone().multiply(hand.qB);
        const Fh = new THREE.Vector3(1, 0, 0).applyQuaternion(basisQ);
        const Lh = new THREE.Vector3(0, 1, 0).applyQuaternion(basisQ);
        const qF = new THREE.Quaternion();
        const curl = [0.95, 1.15, 0.75], tcurl = [0.3, 0.35, 0.4];
        hand.fingers.forEach((ch) => ch.forEach((bn, j) => { qF.setFromAxisAngle(Lh, curl[j] * wgt); this._rotateWorld(bn, qF); }));
        const axT = Fh.clone().negate();
        hand.thumb.forEach((bn, j) => { qF.setFromAxisAngle(axT, tcurl[j] * wgt); this._rotateWorld(bn, qF); });

        const qInv = qHand.clone().invert();
        const offQ = qInv.clone().multiply(rodQuat);
        const offP = rodPos.clone().sub(wristTarget).applyQuaternion(qInv);
        const hp = B.rHand.getWorldPosition(new THREE.Vector3());
        const rodQ = hq.clone().multiply(offQ);
        const rodP = hp.clone().add(offP.applyQuaternion(hq));
        const vis = 0.25 + 0.75 * wgt;
        rodP.addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(rodQ), this.rod.gripY * (1 - vis));
        const g = this.rod.group;
        g.position.copy(rodP);
        g.quaternion.copy(rodQ);
        g.scale.setScalar(vis);
        g.visible = wgt > 0.02;
        g.updateMatrixWorld(true);

        if (this.rod.tip && this.bobber && this.hook && this.line) {
            const tip = this.rod.tip.getWorldPosition(new THREE.Vector3());
            const dx = Math.sin(this.time * 1.9) * 0.018, dz = Math.cos(this.time * 1.4) * 0.012;
            const bobP = new THREE.Vector3(tip.x + dx, tip.y - 0.46, tip.z + dz);
            const hookP = new THREE.Vector3(tip.x + dx * 1.35, tip.y - 0.78, tip.z + dz * 1.35);
            const on = wgt > 0.2;
            this.bobber.visible = on;
            this.bobber.position.copy(bobP);
            this.bobber.rotation.set(dz * 2, 0, -dx * 2);
            this.hook.group.visible = on;
            this.hook.group.position.copy(hookP);
            this.line.visible = on;
            const pos = this.line.geometry.attributes.position;
            pos.setXYZ(0, tip.x, tip.y, tip.z);
            pos.setXYZ(1, bobP.x, bobP.y, bobP.z);
            pos.setXYZ(2, hookP.x, hookP.y, hookP.z);
            pos.needsUpdate = true;
        }
    },

    // Ikan "Pamerkan" versi studio: digantung di paha kanan pose preview (ikan asli di dunia disembunyikan saat render)
    syncShowFish(w, dt) {
        const F = window.PandoraFishing;
        const spec = F && F.showSnapshot ? F.showSnapshot() : null;
        const key = spec ? spec[0] + ':' + spec[1] : '';
        const g = this.group;
        if (key !== this.showKey) {
            if (this.showFish) {
                g.remove(this.showFish.mesh);
                g.remove(this.showFish.line);
                this.showFish.line.geometry.dispose();
                this.showFish = null;
            }
            this.showKey = key;
            if (spec && F && F.buildCatchMesh) {
                const TP = window.TerraPaint;
                const k = TP && TP.fishSpecies ? TP.fishSpecies.findIndex(p => p.n === spec[0]) : -1;
                const mesh = F.buildCatchMesh(k >= 0 ? k : null, spec[0]);
                mesh.frustumCulled = false;
                g.add(mesh);
                // tali rami pilin yang sama dengan ikan pamer di dunia (lilit sabuk, mulut -> insang, simpul)
                const line = window.PandoraFishShow && PandoraFishShow.makeCordMesh ? PandoraFishShow.makeCordMesh() : new THREE.Mesh(new THREE.BufferGeometry());
                g.add(line);
                const cm = Math.max(5, Math.min(200, +spec[1] || 30));
                this.showFish = { mesh, line, sp: spec[0], L: THREE.MathUtils.clamp(cm / 100, 0.12, 0.85), ph: 0, twitch: 0, nextTwitch: 3 + Math.random() * 4 };
            }
        }
        const sf = this.showFish;
        if (!sf) return;
        const B = this.bones;
        if (!B.rThigh) { sf.mesh.visible = sf.line.visible = false; return; }
        const T = B.rThigh.getWorldPosition(new THREE.Vector3());
        const K = B.rKnee ? B.rKnee.getWorldPosition(new THREE.Vector3()) : T.clone().add(new THREE.Vector3(0, -0.42, 0));
        const s = Math.max(0.1, T.distanceTo(K)) / 0.42;
        // arah kanan mengikuti tulang pinggul -> sendi paha kanan yang sebenarnya (bukan sekadar rotasi root)
        const right = new THREE.Vector3();
        if (B.hips) {
            right.subVectors(T, B.hips.getWorldPosition(this._v1));
            right.y = 0;
        }
        if (right.lengthSq() < 1e-6) {
            const yaw = w.root.rotation.y;
            right.set(-Math.cos(yaw), 0, Math.sin(yaw));
        }
        right.normalize();
        const fwd = new THREE.Vector3(-right.z, 0, right.x);
        const A = T.clone().addScaledVector(right, 0.115 * s);
        A.y += 0.05 * s;
        const R = 0.05 * s + sf.L * 0.48;
        const C = A.clone()
            .addScaledVector(right, (0.045 + sf.L * 0.07) * s + Math.sin(this.time * 1.8) * 0.012)
            .addScaledVector(fwd, Math.cos(this.time * 1.35) * 0.018);
        C.y -= R;

        // Dorong keluar dari kapsul paha (T -> K) & jaga selalu di sisi luar pinggul agar tidak menembus tubuh
        const legR = 0.105 * s;
        const thick = 0.035 + sf.L * 0.09;
        const minD = legR + thick;
        const seg = K.clone().sub(T);
        const segLenSq = Math.max(1e-6, seg.lengthSq());
        for (let it = 0; it < 3; it++) {
            const toC = C.clone().sub(A);
            const dLen = toC.length() || 1e-4;
            C.copy(A).addScaledVector(toC, R / dLen);

            const tt = THREE.MathUtils.clamp(C.clone().sub(T).dot(seg) / segLenSq, 0, 1);
            const Q = T.clone().addScaledVector(seg, tt);
            const out = C.clone().sub(Q);
            const dq = out.length();
            if (dq < minD) {
                if (dq < 1e-4) out.copy(right); else out.divideScalar(dq);
                C.copy(Q).addScaledVector(out, minD);
            }
            const side = C.clone().sub(A).dot(right);
            const minSide = (0.025 + sf.L * 0.05) * s;
            if (side < minSide) C.addScaledVector(right, minSide - side);
        }

        const upV = A.clone().sub(C).normalize();
        const xV = right.clone().addScaledVector(upV, -right.dot(upV)).normalize();
        const yV = new THREE.Vector3().crossVectors(upV, xV);
        sf.mesh.quaternion.setFromRotationMatrix(this._m1.makeBasis(xV, yV, upV));
        sf.mesh.position.copy(C);
        sf.mesh.scale.setScalar(sf.L);
        sf.mesh.visible = sf.line.visible = true;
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
        // tali tegang searah sumbu kepala ikan: geometri tetap di ruang lokal ikan, cukup ikut posisi & arah ikan
        if (window.PandoraFishShow && PandoraFishShow.fitCord) PandoraFishShow.fitCord(sf.line, sf, sf.L, R, sf.mesh.geometry, sf.sp);
        sf.line.position.copy(C);
        sf.line.quaternion.copy(sf.mesh.quaternion);
    },

    nudgeYaw(rad) { this.yawVel = 0; this.targetYaw = rad; },

    // Sorot zoom halus ke area pinggang tempat ikan dipamerkan -> tahan sebentar -> zoom out kembali normal
    focusWaistFish() {
        this.waistFocusActive = true;
        this.waistFocusT = 0;
        this.nudgeYaw(-1.12);
    },

    cancelFocus() {
        this.waistFocusActive = false;
    },

    reset() {
        this.dragging = false;
        this.dragId = null;
        this.yawVel = 0;
        this.yawOffset = -0.22;
        this.targetYaw = -0.22;
        this.waistFocusActive = false;
        this.waistFocusT = 0;
        this.waistZoomK = 0;
    },

    bindStage(stageEl) {
        if (!stageEl || stageEl._previewBound) return;
        stageEl._previewBound = true;
        stageEl.addEventListener('pointerdown', (e) => {
            if (e.target.closest('button')) return;
            if (window.PandoraFishBag && PandoraFishBag.tipRod) PandoraFishBag.closeRodTip();
            this.dragging = true;
            this.dragId = e.pointerId;
            this.lastX = e.clientX;
            this.targetYaw = null;
            this.yawVel = 0;
            this.waistFocusActive = false;
            stageEl.classList.add('dragging');
            try { stageEl.setPointerCapture(e.pointerId); } catch (_) {}
        });
        stageEl.addEventListener('pointermove', (e) => {
            if (!this.dragging || e.pointerId !== this.dragId) return;
            const dx = e.clientX - this.lastX;
            this.lastX = e.clientX;
            const step = dx * 0.011;
            this.yawOffset -= step;
            this.yawVel = -step * 38;
        });
        const end = (e) => {
            if (!this.dragging || (e.pointerId != null && e.pointerId !== this.dragId)) return;
            this.dragging = false;
            this.dragId = null;
            stageEl.classList.remove('dragging');
        };
        stageEl.addEventListener('pointerup', end);
        stageEl.addEventListener('pointercancel', end);
    },

    render(realDt) {
        const w = window.wolfCharacter;
        if (typeof renderer === 'undefined' || typeof scene === 'undefined' || !w || !w.root) return;
        this.ensureStudio();
        if (!this.bindModel(w)) return;
        const dt = Math.min(Math.max(realDt || 0.016, 1e-4), 0.05);
        this.time += dt;

        if (!this.dragging) {
            if (this.targetYaw != null) {
                let diff = (this.targetYaw - this.yawOffset) % (Math.PI * 2);
                if (diff > Math.PI) diff -= Math.PI * 2;
                if (diff < -Math.PI) diff += Math.PI * 2;
                this.yawOffset += diff * Math.min(1, dt * 8);
                if (Math.abs(diff) < 0.002) this.yawOffset = this.targetYaw;
            } else if (Math.abs(this.yawVel) > 0.001) {
                this.yawOffset += this.yawVel * dt;
                this.yawVel *= Math.exp(-dt * 6.5);
            }
        }

        const wantRod = this.desiredRodId();
        this.syncRod(wantRod);
        const tw = wantRod ? 1 : 0;
        this.rodWeight += (tw - this.rodWeight) * Math.min(1, dt * 11);
        if (Math.abs(tw - this.rodWeight) < 0.004) this.rodWeight = tw;

        const rootPos = w.root.position;
        const children = scene.children;
        const prevVis = [];
        const prevBg = scene.background, prevFog = scene.fog;
        const prevRT = renderer.getRenderTarget();
        const prevCol = renderer.getClearColor(this._col).clone();
        const prevA = renderer.getClearAlpha();
        const prevShadow = renderer.shadowMap.autoUpdate;
        const prevRootVis = w.root.visible;
        const prevModelY = w.modelMesh ? w.modelMesh.position.y : null;

        // 1) simpan pose asli, 2) reset offset grounding dunia & pasang pose preview berdiri netral
        this.snapshot();
        if (w.modelMesh && w._soleCheck) w.modelMesh.position.y = w._soleCheck.base;
        try {
            if (this.mixer) this.mixer.update(dt);
            w.root.updateMatrixWorld(true);
            this.poseWithRod(w, this.rodWeight);
            w.root.updateMatrixWorld(true);
            this.syncShowFish(w, dt);

            // tinggi karakter dari tulang kepala (pose preview)
            let charH = 1.85;
            if (this.bones.head) {
                const hy = this.bones.head.getWorldPosition(this._v1).y - rootPos.y;
                if (hy > 0.7 && hy < 3.2) charH = THREE.MathUtils.clamp(hy + 0.24, 1.35, 2.6);
            }

            const cRect = renderer.domElement.getBoundingClientRect();
            const cW = Math.max(1, cRect.width), cH = Math.max(1, cRect.height);
            const stageEl = window.PandoraFishBag && PandoraFishBag.ui ? PandoraFishBag.ui.stage : null;
            let sL = cRect.left, sT = cRect.top, sW = cW, sH = cH;
            if (stageEl) {
                const sr = stageEl.getBoundingClientRect();
                if (sr.width > 30 && sr.height > 30) { sL = sr.left; sT = sr.top; sW = sr.width; sH = sr.height; }
            }
            const cx = (sL + sW * 0.5) - cRect.left, cy = (sT + sH * 0.5) - cRect.top;
            if (window.PandoraFishBag && PandoraFishBag.el) {
                PandoraFishBag.el.style.setProperty('--stage-cx', ((cx / cW) * 100).toFixed(1) + '%');
                PandoraFishBag.el.style.setProperty('--stage-cy', ((cy / cH) * 100).toFixed(1) + '%');
            }
            const fov = 30, tanHalf = Math.tan(THREE.MathUtils.degToRad(fov * 0.5));
            // Desktop: panggung gear sempit & tinggi, jadi tanpa joran bingkai lebar 0.58 membuat kamera terlalu dekat
            // (karakter tampak sangat besar). Di desktop selalu pakai bingkai "memegang joran" agar ukurannya konsisten.
            // Layar sentuh / sempit (mobile) tetap memakai perhitungan lama.
            if (this._coarseMQ === undefined) this._coarseMQ = window.matchMedia ? window.matchMedia('(pointer: coarse)') : null;
            const desktopFit = !(this._coarseMQ && this._coarseMQ.matches) && cW >= 900;
            const rodFrame = wantRod || desktopFit;
            const fitH = charH * (rodFrame ? 1.24 : 1.18), fitW = charH * (rodFrame ? 0.78 : 0.58);
            const baseDist = THREE.MathUtils.clamp(Math.max(
                fitH / (2 * tanHalf * Math.max(0.24, sH / cH)),
                fitW / (2 * tanHalf * Math.max(0.18, sW / cH))), 2.1, 13.0);

            // Animasi zoom sorot ikan di pinggang: zoom in (0..0.55s) -> tahan (0.55..1.45s) -> zoom out normal (1.45..2.25s)
            const sm = (x) => { const c = Math.max(0, Math.min(1, x)); return c * c * c * (c * (c * 6 - 15) + 10); };
            let wantZoom = 0;
            if (this.waistFocusActive) {
                this.waistFocusT = (this.waistFocusT || 0) + dt;
                const ft = this.waistFocusT;
                if (ft < 0.55) {
                    wantZoom = sm(ft / 0.55);
                } else if (ft < 1.45) {
                    wantZoom = 1.0;
                } else if (ft < 2.25) {
                    if (!this.dragging && this.targetYaw === -1.12) this.targetYaw = -0.22;
                    wantZoom = 1.0 - sm((ft - 1.45) / 0.80);
                } else {
                    wantZoom = 0;
                    this.waistFocusActive = false;
                }
            }
            this.waistZoomK = (this.waistZoomK || 0) + (wantZoom - (this.waistZoomK || 0)) * Math.min(1, dt * 10);
            const zk = this.waistZoomK;
            const dist = baseDist * (1.0 - 0.48 * zk);

            const yaw = w.root.rotation.y + this.yawOffset;
            const fx = Math.sin(yaw), fz = Math.cos(yaw), rx = -fz, rz = fx;
            const target = this._v2.set(rootPos.x, rootPos.y + charH * 0.51, rootPos.z);
            if (zk > 0.002) {
                const sf = this.showFish;
                const wx = (sf && sf.mesh && sf.mesh.visible) ? sf.mesh.position.x : rootPos.x;
                const wy = (sf && sf.mesh && sf.mesh.visible) ? sf.mesh.position.y : (rootPos.y + charH * 0.37);
                const wz = (sf && sf.mesh && sf.mesh.visible) ? sf.mesh.position.z : rootPos.z;
                target.x += (wx - target.x) * zk;
                target.y += (wy - target.y) * zk;
                target.z += (wz - target.z) * zk;
            }
            const cam = this.cam;
            cam.fov = fov;
            cam.aspect = cW / cH;
            cam.position.set(target.x + fx * dist, target.y + charH * 0.05 * (1 - zk), target.z + fz * dist);
            cam.lookAt(target);
            cam.setViewOffset(cW, cH, cW * 0.5 - cx, cH * 0.5 - cy, cW, cH);
            cam.updateProjectionMatrix();
            cam.updateMatrixWorld();

            const ly = rootPos.y;
            this.pedestal.position.set(rootPos.x, ly + 0.01, rootPos.z);
            this.keyLight.position.set(rootPos.x + fx * 3 - rx * 2.2, ly + 3.6, rootPos.z + fz * 3 - rz * 2.2);
            this.keyLight.target.position.set(rootPos.x, ly + charH * 0.52, rootPos.z);
            this.rimLight.position.set(rootPos.x - fx * 2.8 + rx * 2.4, ly + 2.7, rootPos.z - fz * 2.8 + rz * 2.4);
            this.rimLight.target.position.set(rootPos.x, ly + charH * 0.55, rootPos.z);
            this.accentLight.position.set(rootPos.x + fx * 1.4 + rx * 2.6, ly + 0.8, rootPos.z + fz * 1.4 + rz * 2.6);
            this.accentLight.target.position.set(rootPos.x, ly + charH * 0.45, rootPos.z);
            this.group.updateMatrixWorld(true);

            // 3) render hanya karakter + studio
            for (let i = 0; i < children.length; i++) {
                const ch = children[i];
                prevVis.push(ch.visible);
                if (ch !== w.root) ch.visible = false;
            }
            w.root.visible = true;
            scene.add(this.group);
            scene.background = null;
            scene.fog = null;
            renderer.shadowMap.autoUpdate = false;
            renderer.setRenderTarget(null);
            renderer.setClearColor(this._clearCol, 1);
            renderer.clear();
            renderer.render(scene, cam);
        } finally {
            scene.remove(this.group);
            for (let i = 0; i < prevVis.length; i++) children[i].visible = prevVis[i];
            w.root.visible = prevRootVis;
            scene.background = prevBg;
            scene.fog = prevFog;
            renderer.setRenderTarget(prevRT);
            renderer.setClearColor(prevCol, prevA);
            renderer.shadowMap.autoUpdate = prevShadow;
            // 4) kembalikan posisi grounding & pose asli persis (dunia & pemain lain tidak melihat pose preview)
            if (w.modelMesh && prevModelY !== null) w.modelMesh.position.y = prevModelY;
            this.restore(w);
        }
    }
};
window.PandoraCharPreview = PandoraCharPreview;

// ---------- Inventory Terpadu (PandoraFishBag) ----------
const PandoraFishBag = {
    isOpen: false,
    el: null,
    tab: 'gear',           // 'gear' | 'bag' | 'dex' | 'shop'
    sort: 'new',           // 'new' | 'heavy' | 'rare'
    dexFilter: 'all',      // 'all' | rarity key
    shopCat: 'rod',        // 'rod' | 'bait'
    sel: 0,
    tipRod: null,          // joran yang tooltip statistiknya sedang tampil (toggle)
    armed: '',             // konfirmasi 2x ('release' | 'sell' | 'sellall')
    mobileGearSub: 'rods', // portrait sempit: 'rods' | 'show'
    ui: null,

    get creel() { return window.PandoraFishing ? PandoraFishing.creel : { items: [], best: {}, count: 0, coins: 0, rods: ['bambu'], baits: ['cacing'], rodBait: {}, show: null }; },
    items() { return this.creel.items || (this.creel.items = []); },

    wantsCharPreview() { return !!(this.isOpen && this.tab === 'gear' && !this.lobby); },

    // opts.gift: ikan pemberian / pungutan dari tanah (bukan tangkapan sendiri) hanya masuk tas,
    // tidak tercatat di Koleksi
    add(species, cm, kg, opts) {
        const items = this.items();
        const c = this.creel;
        const gift = !!(opts && opts.gift);
        if (!gift) {
            c.seen = c.seen || {};
            c.seen[species] = (c.seen[species] || 0) + 1;
        }
        if (items.length >= FISH_BAG_CAPACITY) return false;
        const item = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), sp: species, cm, kg, t: Date.now() };
        if (gift) item.gift = 1;
        items.push(item);
        this.newIds = (this.newIds || 0) + 1;
        return true;
    },

    // Ikan bakar dari rak masak: memakai 1 slot tas, bisa dimakan / dibuang, tidak bisa dijual atau dipamerkan
    addCooked(species, cm, kg, ck) {
        const items = this.items();
        if (items.length >= FISH_BAG_CAPACITY) return false;
        items.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), sp: species, cm: Math.round(+cm || 30), kg: +kg || 0.2, ck: +(+ck || 0).toFixed(2), t: Date.now() });
        this.newIds = (this.newIds || 0) + 1;
        if (this.isOpen) this.render();
        return true;
    },
    isCooked(it) { return !!(it && it.ck != null); },
    cookInfo(it) {
        const C = window.PandoraFishCook;
        return {
            st: C ? C.cookedState(it) : { key: 'done', label: 'Matang' },
            hp: C ? C.cookedHp(it) : 0
        };
    },

    // ---------- Bangun DOM ----------
    build() {
        if (this.el) return;
        const el = document.createElement('div');
        el.id = 'fish-bag';
        el.setAttribute('data-tab', this.tab);
        el.innerHTML = `
            <div class="fb-backdrop"></div>
            <div class="inv-shell">
                <header class="inv-top">
                    <nav class="inv-nav" role="tablist">
                        <button type="button" class="inv-tab" data-tab="gear" role="tab">Gear</button>
                        <button type="button" class="inv-tab" data-tab="bag" role="tab">Tas<span class="inv-tab-n"></span></button>
                        <button type="button" class="inv-tab" data-tab="dex" role="tab">Koleksi</button>
                        <button type="button" class="inv-tab" data-tab="shop" role="tab">Toko</button>
                    </nav>
                    <button type="button" class="inv-close" aria-label="Tutup"><span>×</span><kbd>Esc</kbd></button>
                </header>

                <div class="inv-telemetry">
                    <div class="inv-coins" title="Koin">
                        <i class="inv-coin-ico"></i>
                        <b class="inv-coins-val">0</b>
                        <em class="inv-gain"></em>
                    </div>
                    <div class="inv-cap" title="Kapasitas Tas">
                        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <path d="M4 7h12l-1.2 10H5.2z"/><path d="M7.2 7V5.4a2.8 2.8 0 015.6 0V7"/>
                        </svg>
                        <span class="inv-cap-txt">0/30</span>
                    </div>
                </div>

                <section class="inv-view inv-view-gear">
                    <div class="inv-col inv-col-left">
                        <div class="inv-sec">
                            <div class="inv-sec-hd"><span>Pancing</span><em>Ketuk: pakai · Tahan: stats</em></div>
                            <div class="inv-rod-grid"></div>
                        </div>
                        <div class="inv-sec inv-sec-skin">
                            <div class="inv-sec-hd"><span>Skin Joran</span><em class="inv-skin-for"></em></div>
                            <div class="inv-skin-strip"></div>
                        </div>
                        <div class="inv-sec inv-sec-grow">
                            <div class="inv-sec-hd"><span>Umpan Terpasang</span><em class="inv-bait-for"></em></div>
                            <div class="inv-bait-list"></div>
                        </div>
                    </div>

                    <div class="inv-stage-viewport" title="Geser untuk memutar karakter">
                        <div class="inv-drag-hint">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0115-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 01-15 6.7L3 16"/><path d="M3 21v-5h5"/></svg>
                            <span>Geser 360°</span>
                        </div>
                        <div class="inv-stage-side left" aria-hidden="true">
                            <span class="inv-ss-thin">Pemancing</span>
                            <b class="inv-ss-bold inv-hero-name">VICTOR</b>
                        </div>
                        <div class="inv-stage-side right" aria-hidden="true">
                            <span class="inv-ss-thin">Tangkapan</span>
                            <b class="inv-ss-bold inv-hero-catches">0</b>
                            <small class="inv-ss-sub inv-hero-sub"></small>
                        </div>
                    </div>

                    <div class="inv-mob-sub">
                        <button type="button" class="inv-mob-btn" data-sub="rods">Joran &amp; Umpan</button>
                        <button type="button" class="inv-mob-btn" data-sub="show">Pamerkan Ikan</button>
                    </div>

                    <div class="inv-col inv-col-right">
                        <div class="inv-sec">
                            <div class="inv-sec-hd"><span>Pamerkan Ikan</span><em class="inv-show-tag">Pinggang Kanan</em></div>
                            <div class="inv-show-slot"></div>
                        </div>
                        <div class="inv-sec inv-sec-grow">
                            <div class="inv-sec-hd"><span>Pilih dari Tas</span><button type="button" class="inv-link-btn" data-jump="bag">Kelola Tas ›</button></div>
                            <div class="inv-show-list"></div>
                        </div>
                    </div>

                    <!-- Tooltip statistik joran: melayang kecil di samping slot, toggle -->
                    <div class="inv-rod-tip" aria-hidden="true"></div>
                </section>

                <section class="inv-view inv-view-list">
                    <div class="inv-toolbar"></div>
                    <div class="inv-split">
                        <div class="inv-grid-wrap">
                            <div class="inv-grid"></div>
                            <div class="inv-empty"></div>
                        </div>
                        <aside class="inv-detail">
                            <div class="inv-dpic">
                                <img class="inv-dimg" alt="">
                                <svg class="inv-drod" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"></svg>
                            </div>
                            <div class="inv-dhead">
                                <span class="inv-drar"></span>
                                <h3 class="inv-dname"></h3>
                            </div>
                            <div class="inv-ddesc"></div>
                            <div class="inv-drows"></div>
                            <div class="inv-dalert" hidden></div>
                            <div class="inv-dacts"></div>
                        </aside>
                    </div>
                </section>

                <footer class="inv-foot"></footer>
            </div>`;
        document.body.appendChild(el);
        this.el = el;

        const q = (s) => el.querySelector(s);
        this.ui = {
            tabs: Array.from(el.querySelectorAll('.inv-tab')),
            tabBagN: q('.inv-tab[data-tab="bag"] .inv-tab-n'),
            coinsBox: q('.inv-coins'), coinsVal: q('.inv-coins-val'), gain: q('.inv-gain'),
            capBox: q('.inv-cap'), capTxt: q('.inv-cap-txt'),
            gearView: q('.inv-view-gear'), rodGrid: q('.inv-rod-grid'), tip: q('.inv-rod-tip'),
            baitFor: q('.inv-bait-for'), baitList: q('.inv-bait-list'),
            skinFor: q('.inv-skin-for'), skinStrip: q('.inv-skin-strip'), dPic: q('.inv-dpic'),
            stage: q('.inv-stage-viewport'),
            heroName: q('.inv-hero-name'), heroCatches: q('.inv-hero-catches'), heroSub: q('.inv-hero-sub'),
            mobBtns: Array.from(el.querySelectorAll('.inv-mob-btn')),
            showTag: q('.inv-show-tag'), showSlot: q('.inv-show-slot'), showList: q('.inv-show-list'),
            toolbar: q('.inv-toolbar'), grid: q('.inv-grid'), empty: q('.inv-empty'),
            detail: q('.inv-detail'), dImg: q('.inv-dimg'), dRod: q('.inv-drod'), dRar: q('.inv-drar'),
            dName: q('.inv-dname'), dDesc: q('.inv-ddesc'), dRows: q('.inv-drows'), dAlert: q('.inv-dalert'), dActs: q('.inv-dacts'),
            foot: q('.inv-foot')
        };
        // animasi "+koin" hanya sekali: kelas dilepas setelah selesai (tidak terulang saat panel dibuka lagi)
        this.ui.coinsBox.addEventListener('animationend', (e) => {
            if (e.target === this.ui.gain) this.ui.coinsBox.classList.remove('bump');
        });

        PandoraCharPreview.bindStage(this.ui.stage);
        this.bindEvents();
    },

    bindEvents() {
        const el = this.el;
        // Aksi ketukan (dipanggil saat pointerdown untuk mouse, atau saat jari diangkat untuk layar sentuh)
        const press = (e) => {
            const t = e.target;
            if (!t || !t.closest) return;
            if (t.closest('.rod-pv')) {
                if (t.closest('[data-pv-close]')) { e.preventDefault(); this.closeSkinPreview(); this.tick(0.4); return; }
                const look = t.closest('[data-pv-look]');
                if (look) { e.preventDefault(); this.pv.look = look.dataset.pvLook; this.renderSkinPreview(); this.tick(0.4); return; }
                const zb = t.closest('[data-pv-zoom]');
                if (zb) { e.preventDefault(); const v = PandoraRodViewer.get(); if (v) { v.setZoom(+zb.dataset.pvZoom); this.pv.range.value = +zb.dataset.pvZoom * 100; } return; }
                const pa = t.closest('.inv-act');
                if (pa && !pa.disabled) { e.preventDefault(); if (pa.dataset.act === 'goto-rod') this.closeSkinPreview(); this.action(pa.dataset.act); }
                return;
            }
            if (t.closest('.inv-close')) { e.preventDefault(); this.close(); return; }
            const tab = t.closest('.inv-tab');
            if (tab) { e.preventDefault(); this.setTab(tab.dataset.tab); return; }
            const jump = t.closest('[data-jump]');
            if (jump) { e.preventDefault(); this.setTab(jump.dataset.jump, jump.dataset.focus); return; }
            if (t.closest('[data-close-tip]')) { e.preventDefault(); this.closeRodTip(); return; }
            const mobBtn = t.closest('.inv-mob-btn');
            if (t.closest('.inv-confirm-backdrop')) return;
            if (mobBtn) { e.preventDefault(); this.mobileGearSub = mobBtn.dataset.sub; this.renderGearMobileSub(); return; }
            const gearSlot = t.closest('.inv-rod-slot');
            if (gearSlot) {
                e.preventDefault();
                this.startRodHold(gearSlot.dataset.rod, e.pointerId);
                return;
            }
            const buyRod = t.closest('[data-buy-rod]');
            if (buyRod) { e.preventDefault(); this.buyRodInline(buyRod.dataset.buyRod); return; }
            const skinPick = t.closest('[data-set-skin]');
            if (skinPick) { e.preventDefault(); this.applySkin(skinPick.dataset.rod, skinPick.dataset.setSkin || null); return; }
            const baitPick = t.closest('[data-set-bait]');
            if (baitPick) { e.preventDefault(); this.applyBait(baitPick.dataset.rod, baitPick.dataset.setBait); return; }
            const showPick = t.closest('.inv-show-pick');
            if (showPick) { e.preventDefault(); this.toggleShowFish(showPick.dataset.fishId); return; }
            if (t.closest('[data-unshow]')) { e.preventDefault(); this.toggleShowFish(null); return; }
            const sortBtn = t.closest('[data-sort]');
            if (sortBtn) { e.preventDefault(); this.sort = sortBtn.dataset.sort; this.sel = 0; this.armed = ''; this.render(); this.tick(0.4); return; }
            const filterBtn = t.closest('[data-filter]');
            if (filterBtn) { e.preventDefault(); this.dexFilter = filterBtn.dataset.filter; this.sel = 0; this.render(); this.tick(0.4); return; }
            const catBtn = t.closest('[data-cat]');
            if (catBtn) { e.preventDefault(); this.shopCat = catBtn.dataset.cat; this.sel = 0; this.armed = ''; this.render(); this.tick(0.4); return; }
            if (t.closest('[data-sell-all]')) { e.preventDefault(); this.sellAll(); return; }
            const act = t.closest('.inv-act');
            if (act && !act.disabled) { e.preventDefault(); this.action(act.dataset.act); return; }
            const slot = t.closest('.inv-slot[data-i]');
            if (slot) { this.select(+slot.dataset.i); return; }
            // ketuk di luar tooltip menutupnya
            if (this.tipRod && !t.closest('.inv-rod-tip')) this.closeRodTip();
        };
        // Layar sentuh: jari yang menyentuh lalu menggeser (scroll daftar) tidak boleh memencet item / tombol.
        // Ketukan baru dijalankan saat jari diangkat dan bergeser < 10 px; tahan joran (info stats) tetap
        // dimulai saat menyentuh, tetapi batal begitu jari bergeser.
        const TAP_SLOP = 10;
        let tap = null;
        el.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            if (e.pointerType === 'mouse' || e.button > 0) { tap = null; press(e); return; }
            tap = { id: e.pointerId, x: e.clientX, y: e.clientY, target: e.target, moved: false };
            const slot = e.target.closest && e.target.closest('.inv-rod-slot');
            if (slot && !e.target.closest('.rod-pv')) { tap.hold = true; press(e); }
        });
        el.addEventListener('pointermove', (e) => {
            if (!tap || e.pointerId !== tap.id || tap.moved) return;
            if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= TAP_SLOP) return;
            tap.moved = true;
            if (this._rodHold && this._rodHold.ptr === e.pointerId && !this._rodHold.fired) this.cancelRodHold();
        });
        el.addEventListener('pointerup', (e) => {
            const t0 = tap;
            tap = null;
            if (!t0 || e.pointerId !== t0.id || t0.moved || t0.hold) return;
            if (Math.hypot(e.clientX - t0.x, e.clientY - t0.y) > TAP_SLOP) return;
            const target = t0.target && t0.target.isConnected ? t0.target : document.elementFromPoint(t0.x, t0.y);
            press({ target, pointerId: e.pointerId, clientX: t0.x, clientY: t0.y, preventDefault() {} });
        });
        el.addEventListener('pointercancel', (e) => {
            if (tap && e.pointerId === tap.id) tap = null;
            if (this._rodHold && this._rodHold.ptr === e.pointerId && !this._rodHold.fired) this.cancelRodHold();
        });
        const endRodHold = (e) => {
            if (!this._rodHold || (e.pointerId != null && e.pointerId !== this._rodHold.ptr)) return;
            const h = this._rodHold;
            this._rodHold = null;
            clearTimeout(h.timer);
            if (h.fired) {
                this.closeRodTip();
            } else if (e.type === 'pointerup') {
                this.pickGearRod(h.id);
            }
        };
        window.addEventListener('pointerup', endRodHold);
        window.addEventListener('pointercancel', endRodHold);
        ['click', 'mousedown', 'mouseup', 'contextmenu', 'touchstart', 'touchend', 'wheel'].forEach((ev) => {
            el.addEventListener(ev, (e) => {
                e.stopPropagation();
                if (ev === 'contextmenu') e.preventDefault();
            }, { passive: ev !== 'contextmenu' });
        });
    },

    tick(v) { if (window.PandoraFishing) PandoraFishing.sound('tick', v); },

    // ---------- Buka / Tutup ----------
    canOpen() {
        if (this.lobby) return true;
        if (typeof isPlayMode === 'undefined' || !isPlayMode || !window.wolfCharacter) return false;
        if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) return false;
        if (window.PandoraGamePaused || (window.PandoraStageFlow && PandoraStageFlow.isTransitioning)) return false;
        if (window.PandoraCrashFall && PandoraCrashFall.active) return false;
        if (typeof CinematicPlayer !== 'undefined' && CinematicPlayer.active) return false;
        if (window.PandoraFishing && ['fight', 'land', 'trophy', 'strike', 'cast'].includes(PandoraFishing.state)) return false;
        return true;
    },

    // Dari layar lobby (di luar permainan): hanya Gear & Toko; karakter lobby di belakang panel jadi pratinjau
    openLobby(tab, focusId) {
        // Build: dunia game sudah berjalan (isPlayMode) di belakang lobby, jadi lobby yang tampil
        // menentukan, bukan isPlayMode. Tanpa ini canOpen() menolak dan Toko / Tas / Gear tidak terbuka.
        const hub = window.PandoraTitleScreen && PandoraTitleScreen.isHubActive && PandoraTitleScreen.isHubActive();
        const inGame = !hub && typeof isPlayMode !== 'undefined' && isPlayMode;
        if (inGame) return this.open(tab, focusId);
        if (this.isOpen) { if (!this.lobby) return; this.setTab(tab || 'shop', focusId); return; }
        const F = window.PandoraFishing;
        if (F) { if (F.syncFromAccount) F.syncFromAccount(); else if (F.loadCreel) F.loadCreel(); }
        this.lobby = true;
        this.open(tab === 'gear' || tab === 'bag' ? tab : 'shop', focusId);
        if (!this.isOpen) this.lobby = false;
    },

    open(tab, focusId) {
        if (this.isOpen) { if (tab) this.setTab(tab, focusId); return; }
        if (!this.canOpen()) return;
        if (window.PandoraFishing && !this.lobby) PandoraFishing.buildHud();
        this.build();
        this.el.classList.toggle('lobby', !!this.lobby);
        if (this.lobby && tab === 'dex') tab = 'shop';
        this.isOpen = true;
        this.openedAt = performance.now();
        this.armed = '';
        this.tipRod = null;
        this.tab = tab || 'bag';
        this.sel = 0;
        this.applyFocus(focusId);
        this.newIds = 0;
        this.ui.coinsBox.classList.remove('bump');
        if (!this.lobby && window.PandoraBackflip && window.wolfCharacter) PandoraBackflip.stop(wolfCharacter);
        PandoraCharPreview.reset();
        // input gerak dikunci selama menu terbuka, tetapi waktu & animasi dunia tetap berjalan normal
        window.PandoraUltimateCasting = true;
        document.body.classList.add('fish-bag-open');
        document.body.classList.toggle('gear-wheel-open', this.tab === 'gear');
        this.el.setAttribute('data-tab', this.tab);
        this.el.classList.add('open');
        this.render();
        this.tick(0.6);
        this.centerLobbyHero();
    },

    // Gear dari lobby: karakter lobby (di belakang panel) digeser tepat ke tengah ruang kosong di antara kolom joran
    // (kiri) dan kolom pamer ikan (kanan). Diukur dari posisi karakter yang sebenarnya, jadi tetap pas di semua layar.
    centerLobbyHero() {
        if (!this._heroResize) {
            this._heroResize = () => this.centerLobbyHero();
            window.addEventListener('resize', this._heroResize);
            window.addEventListener('orientationchange', this._heroResize);
        }
        const measure = () => {
            const stage = document.querySelector('#game-title-screen .hub-stage');
            if (!stage) return;
            if (!this.isOpen || !this.lobby || this.tab !== 'gear') { stage.style.removeProperty('--gear-shift'); return; }
            const cell = stage.querySelector('.cs-slot.me');
            const L = this.el.querySelector('.inv-col-left'), R = this.el.querySelector('.inv-col-right');
            if (!cell || !L) return;
            // posisi panggung TANPA translate (getBoundingClientRect ikut animasi geser yang sedang berjalan)
            const op = stage.offsetParent;
            const baseLeft = (op ? op.getBoundingClientRect().left : 0) + stage.offsetLeft;
            const heroX = baseLeft + (parseFloat(cell.style.left) || 50) / 100 * stage.offsetWidth;
            const vw = window.innerWidth;
            const lr = L.getBoundingClientRect();
            const rShown = R && R.offsetWidth > 0 && getComputedStyle(R).display !== 'none';
            const rr = rShown ? R.getBoundingClientRect() : null;
            let target = vw / 2;
            // kolom berdampingan (landscape / desktop): tengah di antara tepi kanan kolom kiri dan tepi kiri kolom kanan
            if (lr.width > 0 && lr.width < vw * 0.6 && (!rr || rr.left > lr.right)) target = (lr.right + (rr ? rr.left : vw)) / 2;
            stage.style.setProperty('--gear-shift', (target - heroX).toFixed(1) + 'px');
        };
        requestAnimationFrame(() => requestAnimationFrame(measure));
        clearTimeout(this._heroT);
        this._heroT = setTimeout(measure, 320);   // ulang setelah panggung karakter menata ulang (layar diputar / ukuran berubah)
    },

    close() {
        if (!this.isOpen) return;
        this.cancelRodHold();
        this.closeConfirm();
        if (this.pv) { this.pv.el.classList.remove('open'); this.el.classList.remove('pv-open'); }
        this.isOpen = false;
        this.armed = '';
        this.tipRod = null;
        window.PandoraOverlayClosedAt = performance.now();
        // Panel ditutup saat jari menyentuh (pointerdown). Di layar sentuh "click" dari ketukan yang sama
        // menyusul setelah jari diangkat dan jatuh ke tombol di belakang panel (mis. ikon pengaturan lobby).
        fishBagSwallowGhostClick();
        this.el.classList.remove('open');
        this.ui.coinsBox.classList.remove('bump');
        document.body.classList.remove('fish-bag-open', 'gear-wheel-open');
        window.PandoraUltimateCasting = false;
        if (window.PandoraRodViewer) PandoraRodViewer.unmount();
        if (window.PandoraFishing) PandoraFishing.saveCreel();
        if (this.lobby) {
            this.lobby = false;
            this.el.classList.remove('lobby');
            try { window.dispatchEvent(new CustomEvent('pandora:bag-closed')); } catch (e) { /* abaikan */ }
        }
    },

    toggle(tab) {
        if (this.isOpen && (!tab || this.tab === tab)) this.close();
        else if (this.isOpen && tab) this.setTab(tab);
        else this.open(tab || 'bag');
    },

    holdsTime() {
        if (!this.isOpen) return false;
        if (typeof isPlayMode === 'undefined' || !isPlayMode || (typeof CinematicPlayer !== 'undefined' && CinematicPlayer.active)) {
            this.close();
            return false;
        }
        return true;
    },

    applyFocus(focusId) {
        if (this.tab !== 'shop' || !focusId) return;
        if (focusId === 'bait') { this.shopCat = 'bait'; this.sel = 0; return; }
        if (focusId === 'skin') { this.shopCat = 'skin'; this.sel = 0; return; }
        if (window.PandoraRodSkins && PandoraRodSkins.byId(focusId)) { this.shopCat = 'skin'; this.sel = Math.max(0, this.skinIds().indexOf(focusId)); return; }
        if (FISHING_TACKLE_TYPES[focusId]) { this.shopCat = 'bait'; this.sel = Math.max(0, this.baitIds().indexOf(focusId)); return; }
        if (FISHING_ROD_TYPES[focusId]) { this.shopCat = 'rod'; this.sel = Math.max(0, this.rodIds().indexOf(focusId)); }
    },

    setTab(tab, focusId) {
        if (!['gear', 'bag', 'dex', 'shop'].includes(tab)) return;
        if (this.lobby && tab === 'dex') tab = 'shop';
        this.tab = tab;
        this.sel = 0;
        this.armed = '';
        this.tipRod = null;
        this.applyFocus(focusId);
        if (tab === 'gear') PandoraCharPreview.nudgeYaw(focusId === 'fish' ? -1.12 : -0.22);
        this.el.setAttribute('data-tab', tab);
        document.body.classList.toggle('gear-wheel-open', tab === 'gear');
        this.render();
        this.tick(0.5);
        this.centerLobbyHero();
    },

    rodThumb(id, skin) { return window.PandoraRodThumbs ? PandoraRodThumbs.get(id, skin) : null; },
    skinFor(rodId) { const F = window.PandoraFishing; return F && F.skinFor ? F.skinFor(rodId) : null; },
    ownsSkin(id) { const F = window.PandoraFishing; return !!(F && F.ownsSkin && F.ownsSkin(id)); },
    // urutan Toko: per joran (urutan slot Gear), langka -> legendaris
    skinIds() {
        const SK = window.PandoraRodSkins;
        if (!SK) return [];
        const rodOrder = FISH_GEAR_SLOTS.map(s => s.id);
        const tier = ['rare', 'epic', 'legend'];
        return SK.ids().slice().sort((a, b) => {
            const A = SK.byId(a), B = SK.byId(b);
            return rodOrder.indexOf(A.rod) - rodOrder.indexOf(B.rod) || tier.indexOf(A.tier) - tier.indexOf(B.tier);
        });
    },
    // joran yang sedang "dibawa": dipegang di game, atau pilihan terakhir (lobby / belum memegang joran)
    activeRodId() {
        const F = window.PandoraFishing;
        if (!F) return null;
        if (F.equipped) return F.rodId;
        if (this.lobby) return F.ownsRod(F.rodId) ? F.rodId : 'bambu';
        return null;
    },
    rodIds() { return typeof FISHING_ROD_TYPES !== 'undefined' ? Object.keys(FISHING_ROD_TYPES) : []; },
    baitIds() { return typeof FISHING_TACKLE_TYPES !== 'undefined' ? Object.keys(FISHING_TACKLE_TYPES) : []; },
    coins() { return (this.creel.coins || 0); },
    ownsBait(id) { const F = window.PandoraFishing; return !F || (F.ownsBait ? F.ownsBait(id) : id === 'cacing'); },
    baitFor(rodId) { const F = window.PandoraFishing; return F && F.baitFor ? F.baitFor(rodId) : 'cacing'; },
    rodsUsingBait(baitId) { return this.rodIds().filter(r => (!window.PandoraFishing || PandoraFishing.ownsRod(r)) && this.baitFor(r) === baitId); },
    baitTargets(id) { return typeof fishingBaitTargets === 'function' ? fishingBaitTargets(id) : []; },
    fishShort(sp) { const i = FISH_SPECIES_INFO[sp]; return i ? i.name.replace(/^Ikan /, '') : sp; },
    rarLabel(r) { return typeof fishRarityLabel === 'function' ? fishRarityLabel(r) : r; },

    // ---------- Data ----------
    sortedItems() {
        // di lobby Tas hanya untuk menjual: ikan bakar (hanya bisa dimakan di game) tidak ditampilkan
        const list = this.lobby ? this.items().filter(it => !this.isCooked(it)) : this.items().slice();
        const rank = (it) => FISH_RARITY_ORDER.indexOf((FISH_SPECIES_INFO[it.sp] || {}).rarity);
        if (this.sort === 'heavy') list.sort((a, b) => b.kg - a.kg);
        else if (this.sort === 'rare') list.sort((a, b) => rank(b) - rank(a) || b.kg - a.kg);
        else list.sort((a, b) => b.t - a.t);
        return list;
    },

    trophySortedItems() {
        const list = this.items().filter(it => !this.isCooked(it));
        const rank = (it) => FISH_RARITY_ORDER.indexOf((FISH_SPECIES_INFO[it.sp] || {}).rarity);
        const shownId = this.creel.show;
        list.sort((a, b) => {
            if (a.id === shownId) return -1;
            if (b.id === shownId) return 1;
            return rank(b) - rank(a) || b.kg - a.kg;
        });
        return list;
    },

    speciesList() {
        let all = Object.keys(FISH_SPECIES_INFO).sort((a, b) =>
            FISH_RARITY_ORDER.indexOf(FISH_SPECIES_INFO[a].rarity) - FISH_RARITY_ORDER.indexOf(FISH_SPECIES_INFO[b].rarity));
        if (this.dexFilter && this.dexFilter !== 'all') all = all.filter(sp => FISH_SPECIES_INFO[sp].rarity === this.dexFilter);
        return all;
    },

    entries() {
        if (this.tab === 'bag') return this.sortedItems().map(it => ({ kind: 'item', sp: it.sp, it }));
        if (this.tab === 'shop') {
            if (this.shopCat === 'bait') return this.baitIds().map(id => ({ kind: 'bait', id, t: FISHING_TACKLE_TYPES[id] }));
            if (this.shopCat === 'skin') return this.skinIds().map(id => ({ kind: 'skin', id, t: PandoraRodSkins.byId(id) }));
            return this.rodIds().map(id => ({ kind: 'rod', id, t: FISHING_ROD_TYPES[id] }));
        }
        if (this.tab === 'dex') {
            const seen = this.creel.seen || {};
            return this.speciesList().map(sp => ({ kind: 'dex', sp, known: !!(seen[sp] || this.creel.best[sp]) }));
        }
        return [];
    },

    playerLabel() {
        const netName = window.PandoraNet && PandoraNet.playerName ? String(PandoraNet.playerName).trim() : '';
        if (netName) return netName.toUpperCase();
        return 'VICTOR';
    },

    // umpan terbaik (milik pemain lebih dulu) untuk satu jenis ikan
    bestBaitFor(species) {
        let best = null, bestScore = -1;
        this.baitIds().forEach((k) => {
            const sc = (FISHING_TACKLE_TYPES[k].prefers || {})[species] || 0;
            if (sc > bestScore) { bestScore = sc; best = FISHING_TACKLE_TYPES[k].short; }
        });
        return best || '-';
    },

    baitThumb(id) { return window.PandoraBaitThumbs ? PandoraBaitThumbs.get(id) : null; },

    baitIcon(t, cls) {
        const thumb = this.baitThumb(t.id);
        if (thumb) return `<img class="${cls || 'inv-bait-svg'} inv-bait-3d" src="${thumb}" alt="">`;
        const c = t.icon || '#c9a46a';
        let body;
        if (t.look === 'minnow' || t.mat === 'minnow') body = `<path d="M10 25c6-7 16-8 24-3l6-4-1.5 7 1.5 7-6-4c-8 5-18 4-24-3z" fill="${c}"/><circle cx="31" cy="23.5" r="1.4" fill="#0c0f14"/>`;
        else if (t.look === 'pellet' || t.look === 'moss') body = `<circle cx="22" cy="27" r="7" fill="${c}"/><circle cx="31" cy="21" r="5" fill="${c}" opacity=".85"/><circle cx="20" cy="25" r="2" fill="#fff" opacity=".25"/>`;
        else if (t.look === 'shrimp') body = `<path d="M14 18c8-6 20-3 22 6 1 6-4 11-11 11" fill="none" stroke="${c}" stroke-width="6" stroke-linecap="round"/><path d="M25 35l-5 4 1-6z" fill="${c}"/>`;
        else body = `<path d="M12 16c6 2 4 8 10 10s4 8 10 10" fill="none" stroke="${c}" stroke-width="4.5" stroke-linecap="round"/>`;
        return `<svg class="${cls || 'inv-bait-svg'}" viewBox="0 0 48 48" aria-hidden="true">${body}<path d="M38 6v12a5 5 0 01-10 0" fill="none" stroke="rgba(238,242,247,.55)" stroke-width="1.8" stroke-linecap="round"/></svg>`;
    },

    // ---------- Render ----------
    render() {
        if (!this.ui) return;
        const ui = this.ui;
        const items = this.items();
        const seen = this.creel.seen || {};
        const allSp = Object.keys(FISH_SPECIES_INFO);
        const knownCount = allSp.filter(sp => seen[sp] || this.creel.best[sp]).length;
        ui.tabs.forEach(b => b.classList.toggle('on', b.dataset.tab === this.tab));
        const nBag = this.lobby ? items.filter(it => !this.isCooked(it)).length : items.length;
        ui.tabBagN.textContent = nBag ? String(nBag) : '';
        ui.coinsVal.textContent = this.coins().toLocaleString('id-ID');
        ui.capTxt.textContent = `${items.length}/${FISH_BAG_CAPACITY}`;
        ui.capBox.classList.toggle('full', items.length >= FISH_BAG_CAPACITY);
        if (this.tab === 'gear') this.renderGear(knownCount, allSp.length);
        else this.renderListView(knownCount, allSp.length);
        this.renderFooter();
    },

    renderGear(knownCount, totalSpecies) {
        const ui = this.ui;
        const F = window.PandoraFishing;
        const curRodId = this.activeRodId() || 'hand';
        const catches = this.creel.count || 0;
        ui.heroName.textContent = this.playerLabel();
        if (ui.heroCatches) ui.heroCatches.textContent = String(catches);
        ui.heroSub.textContent = `${knownCount}/${totalSpecies} jenis`;
        this.renderGearMobileSub();

        const ownedSlots = FISH_GEAR_SLOTS.filter((sl) => (!F || F.ownsRod(sl.id)) && !(this.lobby && sl.kind === 'hand'));
        ui.rodGrid.innerHTML = ownedSlots.map((sl) => {
            const isHand = sl.kind === 'hand';
            const rod = isHand ? null : FISHING_ROD_TYPES[sl.id];
            const owned = isHand || !F || F.ownsRod(sl.id);
            const isCur = curRodId === sl.id;
            const thumb = !isHand ? this.rodThumb(sl.id, this.skinFor(sl.id)) : null;
            const vis = isHand
                ? `<svg class="inv-rs-svg" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">${GEAR_WHEEL_ICONS.hand}</svg>`
                : (thumb ? `<img class="inv-rs-img" src="${thumb}" alt="">` : `<svg class="inv-rs-svg" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.3">${typeof gearWheelRodIcon === 'function' ? gearWheelRodIcon(rod) : ''}</svg>`);
            return `<button type="button" class="inv-rod-slot${isCur ? ' on' : ''}${owned ? '' : ' locked'}${this.tipRod === sl.id ? ' inspecting' : ''}" data-rod="${sl.id}" style="--rc:${rod ? rod.look.icon : '#9fb4c4'}">
                ${vis}
                <span class="inv-rs-lab">${sl.label}</span>
                ${!owned ? `<span class="inv-rs-price">${(rod.price || 0).toLocaleString('id-ID')}</span>` : (isCur ? '<i class="inv-rs-dot"></i>' : '')}
            </button>`;
        }).join('');

        this.renderBaitPanel();
        this.renderSkinStrip();
        this.renderRodTip();
        this.renderShowoffManager();
    },

    // joran yang menerima umpan: joran yang sedang dilihat (bila dimiliki), atau yang sedang dipakai
    baitTargetRod() {
        const F = window.PandoraFishing;
        if (this.tipRod && (!F || F.ownsRod(this.tipRod))) return this.tipRod;
        return this.activeRodId();
    },

    // Skin untuk joran yang dipilih: Asli + skin dimiliki (ketuk = pasang) + sisanya mengarah ke Toko
    renderSkinStrip() {
        const ui = this.ui, SK = window.PandoraRodSkins;
        if (!ui.skinStrip) return;
        const F = window.PandoraFishing;
        const rodId = this.baitTargetRod() || (F && F.ownsRod(F.rodId) ? F.rodId : null);
        if (!SK || !rodId) {
            ui.skinFor.textContent = '';
            ui.skinStrip.innerHTML = '<div class="inv-bait-none">Pilih joran untuk memasang skin.</div>';
            return;
        }
        const cur = this.skinFor(rodId);
        ui.skinFor.textContent = FISHING_ROD_TYPES[rodId].short;
        const all = SK.list(rodId);
        const owned = all.filter(sk => this.ownsSkin(sk.id));
        // kartu skin: gambar joran ber-skin (thumbnail sama dengan Toko), garis warna kelangkaan, nama & status
        const TI = SK.TIERS || {};
        const card = (sk, on, locked) => {
            const id = sk ? sk.id : '';
            const tier = sk ? (TI[sk.tier] || {}) : {};
            const thumb = this.rodThumb(rodId, sk ? sk.id : null);
            const col = sk ? sk.icon : FISHING_ROD_TYPES[rodId].look.icon;
            const status = locked ? (sk.price || 0).toLocaleString('id-ID') + ' koin' : (on ? 'Dipakai' : 'Pasang');
            const act = locked ? `data-jump="shop" data-focus="${id}"` : `data-set-skin="${id}" data-rod="${rodId}"`;
            return `<button type="button" class="inv-skin-card${on ? ' on' : ''}${locked ? ' locked' : ''}${sk ? ' t-' + sk.tier : ' t-base'}" ${act} style="--sc:${col};--tc:${tier.color || 'rgba(244,236,220,.35)'}">
                <span class="inv-skin-pic">${thumb ? `<img src="${thumb}" alt="">` : ''}</span>
                <span class="inv-skin-meta"><b>${sk ? sk.name : 'Asli'}</b><small>${sk ? (tier.label || '') : 'Bawaan'}</small></span>
                <em>${status}</em></button>`;
        };
        let h = card(null, !cur, false);
        owned.forEach(sk => { h += card(sk, cur === sk.id, false); });
        // skin yang belum dimiliki tidak ditampilkan di Gear: cukup tautan kecil ke Toko
        const locked = all.length - owned.length;
        if (locked > 0) h += `<button type="button" class="inv-skin-more" data-jump="shop">+${locked} skin di Toko ›</button>`;
        ui.skinStrip.innerHTML = h;
    },

    applySkin(rodId, skinId) {
        const F = window.PandoraFishing;
        if (!F || !F.setRodSkin) return;
        if (!F.setRodSkin(rodId, skinId)) { F.sound('thud', 0.7); return; }
        this.tick(0.65);
        this.render();
    },

    renderBaitPanel() {
        const ui = this.ui;
        const rodId = this.baitTargetRod();
        if (!rodId) {
            ui.baitFor.textContent = '';
            ui.baitList.innerHTML = `<div class="inv-bait-none">Pilih joran untuk memasang umpan.<br><span>Tanpa umpan khusus, kail memakai cacing.</span></div>`;
            return;
        }
        const cur = this.baitFor(rodId);
        ui.baitFor.textContent = FISHING_ROD_TYPES[rodId].short;
        const owned = this.baitIds().filter(id => this.ownsBait(id));
        const notOwned = this.baitIds().length - owned.length;
        ui.baitList.innerHTML = owned.map((id) => {
            const t = FISHING_TACKLE_TYPES[id];
            const tg = this.baitTargets(id).slice(0, 3).map(sp => this.fishShort(sp)).join(' · ');
            const on = id === cur;
            return `<button type="button" class="inv-bait-row${on ? ' on' : ''}" data-set-bait="${id}" data-rod="${rodId}" style="--bc:${t.icon}">
                ${this.baitIcon(t)}
                <span class="inv-br-txt"><b>${t.short}</b><em>${tg ? 'Ampuh: ' + tg : '-'}</em></span>
                <i class="inv-br-tag">${on ? 'Terpasang' : 'Pasang'}</i>
            </button>`;
        }).join('') + (notOwned > 0
            ? `<button type="button" class="inv-bait-more" data-jump="shop" data-focus="bait">+ ${notOwned} umpan lain di Toko ›</button>`
            : '');
    },

    // Tooltip statistik joran: kecil, melayang di samping slot yang diketuk
    renderRodTip() {
        const ui = this.ui;
        const id = this.tipRod;
        const rt = id ? FISHING_ROD_TYPES[id] : null;
        if (!rt) { ui.tip.classList.remove('open'); ui.tip.setAttribute('aria-hidden', 'true'); return; }
        const F = window.PandoraFishing;
        const owned = !F || F.ownsRod(id);
        const using = !!(F && F.equipped && F.rodId === id);
        const stats = typeof fishingRodStats === 'function' ? fishingRodStats(rt) : [];
        const rows = stats.map(([lbl, v]) => {
            const n = Math.max(1, Math.round(v * 10));
            return `<div class="inv-tip-row"><em>${lbl}</em><span><i style="width:${n * 10}%"></i></span><b>${n}</b></div>`;
        }).join('');
        let foot = '';
        if (!owned) {
            const price = rt.price || 0;
            const ok = this.coins() >= price;
            foot = `<button type="button" class="inv-tip-btn${ok ? ' gold' : ''}" ${ok ? `data-buy-rod="${id}"` : `data-jump="shop" data-focus="${id}"`}>${ok ? 'Beli & Pakai · ' : 'Koin kurang · '}${fishCoinTxt(price)}</button>`;
        }
        ui.tip.style.setProperty('--rc', rt.look.icon);
        ui.tip.innerHTML = `
            <div class="inv-tip-hd">
                <b>${rt.name}</b>
                <span class="inv-tip-tag${using ? ' on' : (owned ? '' : ' locked')}">${using ? 'Dipakai' : (owned ? 'Dimiliki' : 'Terkunci')}</span>
                <button type="button" class="inv-tip-x" data-close-tip="1" aria-label="Tutup">×</button>
            </div>
            <div class="inv-tip-sub">Lempar ${rt.cast[0]}–${rt.cast[1]} m</div>
            <div class="inv-tip-rows">${rows}</div>
            ${foot}`;
        ui.tip.classList.add('open');
        ui.tip.setAttribute('aria-hidden', 'false');
        this.positionRodTip();
    },

    positionRodTip() {
        const ui = this.ui;
        const slot = ui.rodGrid.querySelector(`.inv-rod-slot[data-rod="${this.tipRod}"]`);
        if (!slot) return;
        const vr = ui.gearView.getBoundingClientRect();
        const sr = slot.getBoundingClientRect();
        const tw = ui.tip.offsetWidth || 210, th = ui.tip.offsetHeight || 160;
        const portrait = vr.width < 520;
        let left, top;
        if (portrait) {
            left = Math.min(Math.max(4, sr.left - vr.left), vr.width - tw - 4);
            top = sr.top - vr.top - th - 6;
            if (top < 4) top = sr.bottom - vr.top + 6;
        } else {
            left = sr.right - vr.left + 8;
            top = sr.top - vr.top;
        }
        top = Math.min(Math.max(4, top), Math.max(4, vr.height - th - 4));
        ui.tip.style.left = left.toFixed(0) + 'px';
        ui.tip.style.top = top.toFixed(0) + 'px';
    },

    closeRodTip() {
        if (!this.tipRod) return;
        this.tipRod = null;
        if (this.ui && this.tab === 'gear') this.render();
    },

    renderShowoffManager() {
        const ui = this.ui;
        const F = window.PandoraFishing;
        const shown = F && F.shownItem ? F.shownItem() : null;
        if (shown && FISH_SPECIES_INFO[shown.sp]) {
            const info = FISH_SPECIES_INFO[shown.sp];
            ui.showTag.textContent = 'Aktif · Pinggang';
            ui.showSlot.className = `inv-show-slot filled r-${info.rarity.toLowerCase()}`;
            ui.showSlot.innerHTML = `
                <div class="inv-sh-vis"><img src="${PandoraFishThumbs.get(shown.sp)}" alt=""></div>
                <div class="inv-sh-info">
                    <span class="inv-sh-rar">${this.rarLabel(info.rarity)}</span>
                    <b>${info.name}</b>
                    <em>${fishBagKg(shown.kg)} · ${shown.cm} cm</em>
                </div>`;
        } else {
            ui.showTag.textContent = 'Kosong';
            ui.showSlot.className = 'inv-show-slot empty';
            ui.showSlot.innerHTML = `
                <div class="inv-reticle" aria-hidden="true"><span></span></div>
                <div class="inv-sh-empty"><b>Belum Dipamerkan</b><em>Pilih ikan di bawah untuk digantung di pinggang</em></div>`;
        }
        const list = this.trophySortedItems();
        if (!list.length) {
            ui.showList.innerHTML = `<div class="inv-sh-none">Tas masih kosong.<br>Tangkap ikan untuk dipamerkan di karakter.</div>`;
            return;
        }
        const shownId = this.creel.show;
        ui.showList.innerHTML = list.map((it) => {
            const info = FISH_SPECIES_INFO[it.sp];
            const isOn = it.id === shownId;
            return `<button type="button" class="inv-show-pick r-${info.rarity.toLowerCase()}${isOn ? ' on' : ''}" data-fish-id="${it.id}">
                <img src="${PandoraFishThumbs.get(it.sp)}" alt="">
                <div class="inv-sp-txt"><b>${this.fishShort(it.sp)}</b><span>${fishBagKg(it.kg)} · ${it.cm}cm</span></div>
                <i class="inv-sp-tag">${isOn ? 'Aktif' : 'Pamer'}</i>
            </button>`;
        }).join('');
    },

    renderGearMobileSub() {
        if (!this.ui) return;
        this.ui.gearView.setAttribute('data-msub', this.mobileGearSub);
        this.ui.mobBtns.forEach(b => b.classList.toggle('on', b.dataset.sub === this.mobileGearSub));
    },

    startRodHold(id, pointerId) {
        this.cancelRodHold();
        if (!FISHING_ROD_TYPES[id]) return;
        const hold = { id, ptr: pointerId, fired: false, timer: null };
        hold.timer = setTimeout(() => {
            if (this._rodHold !== hold || !this.isOpen) return;
            hold.fired = true;
            this.tipRod = id;
            this.tick(0.45);
            this.render();
        }, 260);
        this._rodHold = hold;
    },

    cancelRodHold() {
        if (this._rodHold) {
            clearTimeout(this._rodHold.timer);
            this._rodHold = null;
        }
    },

    pickGearRod(id) {
        const F = window.PandoraFishing;
        if (!F || !FISHING_ROD_TYPES[id]) return;
        this.tipRod = null;
        if (this.lobby) {
            if (F.ownsRod(id)) { F.selectRod(id); this.tick(0.65); this.render(); }
            else { this.shopCat = 'rod'; this.setTab('shop', id); }
            return;
        }
        const isActive = F.equipped && F.rodId === id;
        if (isActive) {
            if (F.busy) {
                if (F.toast) F.toast('Kail sedang di air', 'Gulung kail dulu sebelum melepas joran', 'warn');
                F.sound('thud', 0.7);
                return;
            }
            // Ketuk lagi joran aktif -> langsung lepas kembali ke tangan kosong
            F.unequip(false);
            this.tick(0.55);
            PandoraCharPreview.nudgeYaw(-0.22);
            this.render();
            return;
        }
        if (F.ownsRod(id)) {
            if (F.busy) {
                if (F.toast) F.toast('Kail sedang di air', 'Gulung kail dulu sebelum mengganti joran', 'warn');
                F.sound('thud', 0.7);
                this.render();
                return;
            }
            F.equip(id);
            this.tick(0.65);
            PandoraCharPreview.nudgeYaw(0.28);
            this.render();
        } else {
            // Joran belum dimiliki: ketuk biasa buka Toko untuk membeli; tahan untuk lihat stats
            this.shopCat = 'rod';
            this.setTab('shop', id);
        }
    },

    buyRodInline(id) {
        const F = window.PandoraFishing;
        const rt = FISHING_ROD_TYPES[id];
        if (!F || !rt) return;
        if (!F.buyRod(id)) { F.sound('thud', 0.8); return; }
        this.flashCoins(-(rt.price || 0));
        if (this.lobby) F.selectRod(id); else F.equip(id);
        if (this.tab === 'gear') this.tipRod = id;
        this.render();
    },

    applyBait(rodId, baitId) {
        const F = window.PandoraFishing;
        if (!F || !F.setRodBait) return;
        if (!F.setRodBait(rodId, baitId)) { F.sound('thud', 0.7); return; }
        this.tick(0.65);
        this.render();
    },

    toggleShowFish(fishId) {
        const F = window.PandoraFishing;
        if (!F) return;
        const nextId = (!fishId || this.creel.show === fishId) ? null : fishId;
        F.setShown(nextId);
        F.sound('tick', 0.7);
        this.tipRod = null;
        if (nextId) PandoraCharPreview.focusWaistFish();
        else { PandoraCharPreview.cancelFocus(); PandoraCharPreview.nudgeYaw(-0.22); }
        this.render();
    },

    // ---------- Tas / Koleksi / Toko ----------
    renderListView(knownCount, totalSpecies) {
        const ui = this.ui;
        const F = window.PandoraFishing;
        const items = this.items();

        if (this.tab === 'bag') {
            const totalKg = items.filter(it => !this.lobby || !this.isCooked(it)).reduce((s, it) => s + it.kg, 0);
            const sellable = items.filter(it => it.id !== this.creel.show && !this.isCooked(it));
            const sellAllVal = F ? sellable.reduce((s, it) => s + F.fishPrice(it), 0) : 0;
            const sorts = [['new', 'Terbaru'], ['heavy', 'Terberat'], ['rare', 'Terlangka']];
            ui.toolbar.innerHTML = `
                <div class="inv-pills">${sorts.map(([k, l]) => `<button type="button" class="inv-pill${this.sort === k ? ' on' : ''}" data-sort="${k}">${l}</button>`).join('')}</div>
                <div class="inv-tb-right">
                    <span class="inv-tb-stat">${fishBagKg(totalKg)}</span>
                    ${sellable.length ? `<button type="button" class="inv-sellall${this.armed === 'sellall' ? ' armed' : ''}" data-sell-all="1">${this.armed === 'sellall' ? `Yakin jual ${sellable.length}?` : `Jual Semua · ${sellAllVal.toLocaleString('id-ID')}`}</button>` : ''}
                </div>`;
        } else if (this.tab === 'dex') {
            const pct = Math.round((knownCount / Math.max(1, totalSpecies)) * 100);
            const filters = [['all', 'Semua']].concat(FISH_RARITY_ORDER.map(r => [r, this.rarLabel(r)]));
            ui.toolbar.innerHTML = `
                <div class="inv-pills inv-pills-scroll">${filters.map(([k, l]) => `<button type="button" class="inv-pill${k !== 'all' ? ' r-' + k.toLowerCase() : ''}${this.dexFilter === k ? ' on' : ''}" data-filter="${k}">${l}</button>`).join('')}</div>
                <div class="inv-tb-right inv-dex-prog"><span><b>${knownCount}</b>/${totalSpecies}</span><i><b style="width:${pct}%"></b></i></div>`;
        } else {
            const rods = this.rodIds(), baits = this.baitIds(), skins = this.skinIds();
            const ownR = rods.filter(id => !F || F.ownsRod(id)).length;
            const ownB = baits.filter(id => this.ownsBait(id)).length;
            const ownS = skins.filter(id => this.ownsSkin(id)).length;
            const hint = this.shopCat === 'bait' ? 'Umpan dipasang per joran di tab Gear'
                : this.shopCat === 'skin' ? 'Tiap skin khusus untuk satu joran · bentuk & efek ikut berubah'
                : (this.lobby ? 'Joran terpilih dibawa saat masuk game' : 'Pakai joran langsung setelah membeli');
            ui.toolbar.innerHTML = `
                <div class="inv-pills inv-cats">
                    <button type="button" class="inv-pill inv-cat${this.shopCat === 'rod' ? ' on' : ''}" data-cat="rod">Joran <small>${ownR}/${rods.length}</small></button>
                    <button type="button" class="inv-pill inv-cat${this.shopCat === 'bait' ? ' on' : ''}" data-cat="bait">Umpan <small>${ownB}/${baits.length}</small></button>
                    ${skins.length ? `<button type="button" class="inv-pill inv-cat inv-cat-skin${this.shopCat === 'skin' ? ' on' : ''}" data-cat="skin">Skin <small>${ownS}/${skins.length}</small></button>` : ''}
                </div>
                <div class="inv-tb-right"><span class="inv-tb-stat">${hint}</span></div>`;
        }

        const list = this.entries();
        this.list = list;
        const shownId = this.creel.show;
        let html = '';
        list.forEach((e, i) => {
            if (e.kind === 'skin') {
                const owned = this.ownsSkin(e.id);
                const on = this.skinFor(e.t.rod) === e.id;
                const thumb = this.rodThumb(e.t.rod, e.id);
                const tier = PandoraRodSkins.TIERS[e.t.tier] || {};
                html += `<div class="inv-slot skin t-${e.t.tier}${owned ? ' owned' : ' locked'}${on ? ' using' : ''}" data-i="${i}" style="--rc:${e.t.icon};--tc:${tier.color || '#fff'}">
                    <span class="inv-skin-tier">${tier.label || ''}</span>
                    ${thumb ? `<img class="inv-srod" src="${thumb}" alt="">` : ''}
                    <span class="inv-sn">${e.t.name}</span>
                    <span class="inv-sw">${owned ? (on ? 'Dipakai' : 'Dimiliki') : (e.t.price || 0).toLocaleString('id-ID') + ' koin'}</span>
                </div>`;
                return;
            }
            if (e.kind === 'rod') {
                const owned = !F || F.ownsRod(e.id);
                const using = this.activeRodId() === e.id;
                const thumb = this.rodThumb(e.id, this.skinFor(e.id));
                html += `<div class="inv-slot rod${owned ? ' owned' : ' locked'}${using ? ' using' : ''}" data-i="${i}" style="--rc:${e.t.look.icon}">
                    ${thumb ? `<img class="inv-srod" src="${thumb}" alt="">` : `<svg class="inv-srod-svg" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4">${typeof gearWheelRodIcon === 'function' ? gearWheelRodIcon(e.t) : ''}</svg>`}
                    <span class="inv-sn">${e.t.short}</span>
                    <span class="inv-sw">${owned ? (using ? 'Dipakai' : 'Dimiliki') : (e.t.price || 0).toLocaleString('id-ID') + ' koin'}</span>
                </div>`;
                return;
            }
            if (e.kind === 'bait') {
                const owned = this.ownsBait(e.id);
                const used = this.rodsUsingBait(e.id).length;
                html += `<div class="inv-slot bait${owned ? ' owned' : ' locked'}" data-i="${i}" style="--rc:${e.t.icon}">
                    ${this.baitIcon(e.t, 'inv-sbait')}
                    <span class="inv-sn">${e.t.short}</span>
                    <span class="inv-sw">${owned ? (used ? `Di ${used} joran` : 'Dimiliki') : (e.t.price || 0).toLocaleString('id-ID') + ' koin'}</span>
                </div>`;
                return;
            }
            const info = FISH_SPECIES_INFO[e.sp];
            const r = info.rarity.toLowerCase();
            if (e.kind === 'item' && this.isCooked(e.it)) {
                const ci = this.cookInfo(e.it);
                html += `<div class="inv-slot cooked ck-${ci.st.key}" data-i="${i}">
                    <span class="inv-badge-ck">${ci.st.key === 'burnt' ? 'Gosong' : ci.st.key === 'half' ? '½ Matang' : ci.st.key === 'over' ? 'Kering' : 'Matang'}</span>
                    <img src="${PandoraFishThumbs.get(e.sp)}" alt="">
                    <span class="inv-sn">${this.fishShort(e.sp)}</span>
                    <span class="inv-sw inv-hp">+${ci.hp} HP</span>
                </div>`;
            } else if (e.kind === 'item') {
                const isShown = e.it.id === shownId;
                const best = this.creel.best[e.sp] || 0;
                const isRec = best > 0 && Math.abs(e.it.kg - best) < 1e-6;
                html += `<div class="inv-slot r-${r}${isShown ? ' shown' : ''}" data-i="${i}">
                    ${isShown ? '<span class="inv-badge-show">PAMER</span>' : (isRec ? '<span class="inv-badge-rec">★</span>' : '')}
                    <img src="${PandoraFishThumbs.get(e.sp)}" alt="">
                    <span class="inv-sn">${this.fishShort(e.sp)}</span>
                    <span class="inv-sw">${fishBagKg(e.it.kg)}</span>
                </div>`;
            } else {
                const best = this.creel.best[e.sp] || 0;
                html += `<div class="inv-slot dex r-${r}${e.known ? '' : ' unknown'}" data-i="${i}">
                    <img src="${PandoraFishThumbs.get(e.sp)}" alt="">
                    <span class="inv-sn">${e.known ? this.fishShort(e.sp) : '???'}</span>
                    <span class="inv-sw">${e.known && best ? fishBagKg(best) : this.rarLabel(info.rarity)}</span>
                </div>`;
            }
        });
        if (this.tab === 'bag') {
            const pad = Math.max(0, Math.min(FISH_BAG_CAPACITY, Math.ceil(Math.max(list.length, 12) / 6) * 6) - list.length);
            for (let i = 0; i < pad; i++) html += '<div class="inv-slot empty"></div>';
        }
        ui.grid.innerHTML = html;
        if (this.tab === 'bag' && !list.length) { ui.empty.style.display = ''; ui.empty.innerHTML = 'Tas masih kosong.<br>Lempar kail dan tangkap ikan pertamamu.'; }
        else if (this.tab === 'dex' && !list.length) { ui.empty.style.display = ''; ui.empty.innerHTML = 'Tidak ada ikan di tingkat ini.'; }
        else ui.empty.style.display = 'none';
        this.slotEls = Array.from(ui.grid.querySelectorAll('.inv-slot[data-i]'));
        this.sel = Math.min(this.sel, Math.max(0, list.length - 1));
        this.renderSelection();
    },

    select(i) {
        if (i === this.sel) return;
        this.sel = i;
        this.armed = '';
        this.renderSelection();
        this.tick(0.4);
    },

    renderSelection() {
        const ui = this.ui;
        this.slotEls.forEach((s, i) => s.classList.toggle('sel', i === this.sel));
        const e = this.list && this.list[this.sel];
        ui.detail.classList.toggle('none', !e);
        if (ui.dAlert) { ui.dAlert.hidden = true; ui.dAlert.innerHTML = ''; }
        if (!e) { ui.dActs.innerHTML = ''; if (window.PandoraRodViewer) PandoraRodViewer.unmount(); return; }
        // joran & skin: pratinjau 3D hidup (efek skin bergerak), selain itu gambar biasa
        const live = (e.kind === 'rod' || e.kind === 'skin') && window.PandoraRodViewer && ui.dPic && !this.isPreviewOpen();
        if (live) {
            const rodId = e.kind === 'skin' ? e.t.rod : e.id;
            const skinId = e.kind === 'skin' ? e.id : this.skinFor(e.id);
            if (!PandoraRodViewer.mount(ui.dPic, rodId, skinId)) ui.dPic.classList.remove('live');
            else ui.dPic.classList.add('live');
        } else if (ui.dPic) {
            ui.dPic.classList.remove('live');
            if (window.PandoraRodViewer && !this.isPreviewOpen()) PandoraRodViewer.unmount();
        }
        if (e.kind === 'skin') { this.renderSkinDetail(e); return; }
        if (e.kind === 'rod') { this.renderRodDetail(e); return; }
        if (e.kind === 'bait') { this.renderBaitDetail(e); return; }

        ui.detail.style.removeProperty('--rc');
        const info = FISH_SPECIES_INFO[e.sp];
        const best = this.creel.best[e.sp] || 0;
        ui.dImg.src = PandoraFishThumbs.get(e.sp);
        ui.detail.className = 'inv-detail r-' + info.rarity.toLowerCase() + (e.kind === 'dex' && !e.known ? ' unknown' : '');
        ui.dRar.textContent = this.rarLabel(info.rarity);
        ui.dDesc.textContent = '';
        let rows = [];
        if (e.kind === 'item' && this.isCooked(e.it)) {
            const ci = this.cookInfo(e.it);
            ui.detail.className = 'inv-detail cooked ck-' + ci.st.key;
            ui.dRar.textContent = 'Ikan Bakar · ' + ci.st.label;
            ui.dName.textContent = info.name + ' Bakar';
            ui.dDesc.textContent = ci.st.key === 'burnt' ? 'Gosong, HP yang didapat jauh berkurang.'
                : ci.st.key === 'half' ? 'Belum matang sempurna, HP yang didapat berkurang.'
                : ci.st.key === 'over' ? 'Agak kering, HP sedikit berkurang.' : 'Matang sempurna, siap disantap.';
            rows = [['Kematangan', `<span class="inv-ck st-${ci.st.key}">${ci.st.label}</span>`], ['Tambah HP', `<span class="inv-hpv">+${ci.hp} HP</span>`], ['Berat', fishBagKg(e.it.kg)], ['Dimasak', fishBagAgo(e.it.t)]];
            this.setActs([
                { act: 'cook', key: 'M', label: 'Makan · +' + ci.hp + ' HP', cls: 'primary span2' },
                { act: 'sell', label: 'Tidak bisa dijual', cls: 'subtle', off: true },
                { act: 'release', key: 'X', label: 'Buang', cls: '' }
            ]);
        } else if (e.kind === 'item') {
            ui.dName.textContent = info.name;
            const rec = best > 0 && Math.abs(e.it.kg - best) < 1e-6;
            const F = window.PandoraFishing;
            const price = F ? F.fishPrice(e.it) : 0;
            const shown = this.creel.show === e.it.id;
            const cookChk = (window.PandoraFishCook && PandoraFishCook.canSpawnHere) ? PandoraFishCook.canSpawnHere() : { ok: true };
            if (!cookChk.ok && ui.dAlert) {
                ui.dAlert.hidden = false;
                const alertMsg = cookChk.short || 'Tidak bisa memasak di dekat air · Pindah ke tanah kering';
                ui.dAlert.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.2 18.2 16.8H1.8Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 7.6v4.4M10 14.2v.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg><span>${alertMsg}</span>`;
            }
            rows = [['Panjang', e.it.cm + ' cm'], ['Berat', fishBagKg(e.it.kg) + (rec ? ' <s>Rekor</s>' : '')], ['Harga Jual', fishCoinTxt(price)], ['Ditangkap', fishBagAgo(e.it.t)]];
            if (this.lobby) {
                if (ui.dAlert) ui.dAlert.hidden = true;
                this.setActs([{ act: 'sell', key: 'J', label: this.armed === 'sell' ? 'Yakin jual?' : 'Jual · ' + fishCoinTxt(price), cls: 'gold span2' + (this.armed === 'sell' ? ' armed' : '') }]);
                ui.dRows.innerHTML = rows.map(([k, v]) => `<div><em>${k}</em><b>${v}</b></div>`).join('');
                return;
            }
            const acts = [
                { act: 'sell', key: 'J', label: this.armed === 'sell' ? 'Yakin jual?' : 'Jual · ' + fishCoinTxt(price), cls: 'gold span2' + (this.armed === 'sell' ? ' armed' : '') },
                { act: 'cook', key: 'M', label: 'Masak', cls: 'primary' + (!cookChk.ok ? ' cook-blocked' : '') },
                { act: 'release', key: 'X', label: this.armed === 'release' ? 'Yakin buang?' : 'Buang', cls: this.armed === 'release' ? 'armed' : '' }
            ];
            if (shown) acts.push({ act: 'preview-fish', label: 'Lihat di Karakter', cls: 'span2 subtle' });
            this.setActs(acts);
        } else {
            ui.dName.textContent = e.known ? info.name : '???';
            const n = (this.creel.seen || {})[e.sp] || 0;
            rows = e.known
                ? [['Rekor', best ? fishBagKg(best) : '-'], ['Ditangkap', n + ' kali'], ['Ukuran', Math.round(info.size[0] * 100) + '–' + Math.round(info.size[1] * 100) + ' cm'], ['Umpan Terbaik', this.bestBaitFor(e.sp)]]
                : [['Status', 'Belum ditemukan'], ['Umpan Terbaik', this.bestBaitFor(e.sp)], ['Petunjuk', fishBagHint(info.rarity)]];
            this.setActs([]);
        }
        ui.dRows.innerHTML = rows.map(([k, v]) => `<div><em>${k}</em><b>${v}</b></div>`).join('');
        const sl = this.slotEls[this.sel];
        if (sl && sl.scrollIntoView) sl.scrollIntoView({ block: 'nearest' });
    },

    statBar(v) {
        const n = Math.max(1, Math.round(v * 10));
        let h = '';
        for (let j = 0; j < 10; j++) h += `<i${j < n ? ' class="on"' : ''}></i>`;
        return `<span class="inv-bar">${h}</span>`;
    },

    renderRodDetail(e) {
        const ui = this.ui, t = e.t, F = window.PandoraFishing;
        const owned = !F || F.ownsRod(e.id);
        const using = this.activeRodId() === e.id;
        const thumb = this.rodThumb(e.id, this.skinFor(e.id));
        ui.detail.className = 'inv-detail rod' + (thumb ? ' rod-3d' : '') + (owned ? '' : ' rod-locked');
        if (thumb) ui.dImg.src = thumb;
        ui.detail.style.setProperty('--rc', t.look.icon);
        ui.dRod.innerHTML = typeof gearWheelRodIcon === 'function' ? gearWheelRodIcon(t) : '';
        ui.dRar.textContent = using ? 'Dipakai' : (owned ? 'Dimiliki' : 'Joran');
        ui.dName.textContent = t.name;
        ui.dDesc.textContent = t.desc || '';
        const st = typeof fishingRodStats === 'function' ? fishingRodStats(t) : [];
        const rows = st.map(([k, v]) => [k, this.statBar(v)]);
        if (owned) {
            rows.push(['Umpan Terpasang', FISHING_TACKLE_TYPES[this.baitFor(e.id)].short]);
            const sk = this.skinFor(e.id);
            if (sk) rows.push(['Skin', PandoraRodSkins.byId(sk).name]);
        } else rows.push(['Harga', fishCoinTxt(t.price || 0)]);
        ui.dRows.innerHTML = rows.map(([k, v]) => `<div><em>${k}</em><b>${v}</b></div>`).join('');
        if (owned) {
            const acts = [{ act: 'use', key: 'Enter', label: using ? 'Sedang Dipakai' : 'Pakai Joran', cls: 'span2' + (using ? ' on' : ' gold'), off: using }];
            const nSkin = window.PandoraRodSkins ? PandoraRodSkins.list(e.id).length : 0;
            if (nSkin) acts.push({ act: 'rod-skins', label: 'Lihat ' + nSkin + ' Skin', cls: this.lobby ? 'span2 subtle' : 'subtle' });
            if (!this.lobby) acts.push({ act: 'preview-rod', label: 'Lihat di Karakter', cls: nSkin ? 'subtle' : 'span2 subtle' });
            this.setActs(acts);
        } else {
            const ok = this.coins() >= (t.price || 0);
            this.setActs([{ act: 'buy', key: 'Enter', label: (ok ? 'Beli · ' : 'Koin kurang · ') + fishCoinTxt(t.price || 0), cls: 'gold span2', off: !ok }]);
        }
        const sl = this.slotEls[this.sel];
        if (sl && sl.scrollIntoView) sl.scrollIntoView({ block: 'nearest' });
    },

    renderSkinDetail(e) {
        const ui = this.ui, sk = e.t, F = window.PandoraFishing;
        const rodT = FISHING_ROD_TYPES[sk.rod];
        const owned = this.ownsSkin(e.id);
        const ownRod = !F || F.ownsRod(sk.rod);
        const on = this.skinFor(sk.rod) === e.id;
        const tier = PandoraRodSkins.TIERS[sk.tier] || {};
        ui.detail.className = 'inv-detail rod skin t-' + sk.tier + (owned ? '' : ' rod-locked');
        ui.detail.style.setProperty('--rc', sk.icon);
        ui.detail.style.setProperty('--tc', tier.color || '#fff');
        ui.dImg.removeAttribute('src');
        ui.dRod.innerHTML = '';
        ui.dRar.textContent = (tier.label || '') + ' · Skin ' + rodT.short;
        ui.dName.textContent = sk.name;
        ui.dDesc.textContent = sk.desc || '';
        const rows = [['Untuk Joran', rodT.name], ['Efek', sk.fx || '-']];
        rows.push(owned ? ['Status', on ? '<span class="inv-on-tag">Terpasang</span>' : 'Dimiliki'] : ['Harga', fishCoinTxt(sk.price || 0)]);
        ui.dRows.innerHTML = rows.map(([k, v]) => `<div><em>${k}</em><b>${v}</b></div>`).join('');
        const acts = [{ act: 'skin-preview', key: 'P', label: 'Preview', cls: 'pv-btn' }].concat(this.skinActs(e));
        this.setActs(acts);
        if (this.isPreviewOpen()) this.renderSkinPreview();
        const sl = this.slotEls[this.sel];
        if (sl && sl.scrollIntoView) sl.scrollIntoView({ block: 'nearest' });
    },

    // tombol beli / pasang skin (dipakai panel detail & layar Preview)
    skinActs(e) {
        const sk = e.t, F = window.PandoraFishing;
        const rodT = FISHING_ROD_TYPES[sk.rod];
        const owned = this.ownsSkin(e.id);
        const ownRod = !F || F.ownsRod(sk.rod);
        const on = this.skinFor(sk.rod) === e.id;
        if (!owned) {
            if (!ownRod) return [{ act: 'goto-rod', label: 'Butuh ' + rodT.short, cls: 'subtle' }];
            const ok = this.coins() >= (sk.price || 0);
            return [{ act: 'buy', key: 'Enter', label: (ok ? 'Beli · ' : 'Koin kurang · ') + fishCoinTxt(sk.price || 0), cls: 'gold', off: !ok }];
        }
        if (on) return [{ act: 'skin-off', label: 'Lepas Skin', cls: 'subtle' }];
        return [{ act: 'skin-on', key: 'Enter', label: 'Pasang ke ' + rodT.short, cls: 'gold' }];
    },

    // ---------- Layar Preview skin: joran besar, bisa diputar, digeser & di-zoom; bandingkan dengan versi asli ----------
    openSkinPreview() {
        const e = this.list && this.list[this.sel];
        if (!e || e.kind !== 'skin' || !window.PandoraRodViewer) return;
        if (!this.pv) {
            const el = document.createElement('div');
            el.className = 'rod-pv';
            el.innerHTML = `
                <div class="rod-pv-stage"></div>
                <div class="rod-pv-head">
                    <span class="rod-pv-tier"></span>
                    <h2 class="rod-pv-name"></h2>
                    <p class="rod-pv-desc"></p>
                    <div class="rod-pv-fx"></div>
                </div>
                <button type="button" class="rod-pv-close" data-pv-close><span>Tutup</span><kbd>Esc</kbd></button>
                <div class="rod-pv-bar">
                    <div class="rod-pv-seg">
                        <button type="button" data-pv-look="skin" class="on">Skin</button>
                        <button type="button" data-pv-look="base">Asli</button>
                    </div>
                    <div class="rod-pv-zoom">
                        <button type="button" data-pv-zoom="0" title="Seluruh joran">Seluruh</button>
                        <input type="range" min="0" max="100" value="0" aria-label="Zoom">
                        <button type="button" data-pv-zoom="1" title="Lihat detail dari dekat">Detail</button>
                    </div>
                    <div class="rod-pv-acts inv-dacts"></div>
                </div>`;
            this.el.appendChild(el);
            const range = el.querySelector('input[type=range]');
            range.addEventListener('input', () => { const v = PandoraRodViewer.get(); if (v) v.setZoom(range.value / 100); });
            this.pv = { el, range, look: 'skin' };
        }
        this.pv.look = 'skin';
        this.pv.el.classList.add('open');
        this.el.classList.add('pv-open');
        this.renderSkinPreview(true);
        this.tick(0.5);
    },
    renderSkinPreview(fresh) {
        const pv = this.pv, e = this.list && this.list[this.sel];
        if (!pv || !e || e.kind !== 'skin') { this.closeSkinPreview(); return; }
        const sk = e.t, tier = PandoraRodSkins.TIERS[sk.tier] || {};
        const rodT = FISHING_ROD_TYPES[sk.rod];
        pv.el.className = 'rod-pv open t-' + sk.tier + (pv.look === 'base' ? ' base' : '');
        pv.el.style.setProperty('--tc', tier.color || '#fff');
        pv.el.style.setProperty('--rc', sk.icon || '#fff');
        pv.el.querySelector('.rod-pv-tier').textContent = (tier.label || '') + ' · Skin ' + rodT.short;
        pv.el.querySelector('.rod-pv-name').textContent = pv.look === 'base' ? rodT.name + ' (Asli)' : sk.name;
        pv.el.querySelector('.rod-pv-desc').textContent = pv.look === 'base' ? 'Tampilan bawaan tanpa skin. Ketuk Skin untuk membandingkan.' : (sk.desc || '');
        pv.el.querySelector('.rod-pv-fx').innerHTML = pv.look === 'base' ? '' : String(sk.fx || '').split('·').map((x) => x.trim()).filter(Boolean).map((x) => `<span>${x}</span>`).join('');
        pv.el.querySelectorAll('[data-pv-look]').forEach((b) => b.classList.toggle('on', b.dataset.pvLook === pv.look));
        const acts = this.skinActs(e);
        pv.el.querySelector('.rod-pv-acts').innerHTML = acts.map(a =>
            `<button type="button" class="inv-act ${a.cls || ''}" data-act="${a.act}"${a.off ? ' disabled' : ''}>${a.key ? `<kbd>${a.key}</kbd>` : ''}<span>${a.label}</span></button>`).join('');
        const v = PandoraRodViewer.mount(pv.el.querySelector('.rod-pv-stage'), sk.rod, pv.look === 'base' ? null : e.id, {
            zoom: fresh ? 0 : undefined, zoomable: true, onzoom: (z) => { pv.range.value = Math.round(z * 100); }
        });
        if (v) pv.range.value = Math.round(v.getZoom() * 100);
    },
    closeSkinPreview() {
        const pv = this.pv;
        if (!pv || !pv.el.classList.contains('open')) return;
        pv.el.classList.remove('open');
        this.el.classList.remove('pv-open');
        if (window.PandoraRodViewer) PandoraRodViewer.unmount();
        if (this.isOpen) this.render();   // viewer kembali ke panel detail
    },
    isPreviewOpen() { return !!(this.pv && this.pv.el.classList.contains('open')); },

    renderBaitDetail(e) {
        const ui = this.ui, t = e.t, F = window.PandoraFishing;
        const owned = this.ownsBait(e.id);
        const thumb = this.baitThumb(e.id);
        ui.detail.className = 'inv-detail bait' + (thumb ? ' bait-3d' : '') + (owned ? '' : ' rod-locked');
        ui.detail.style.setProperty('--rc', t.icon);
        if (thumb) {
            ui.dImg.src = thumb;
            ui.dRod.innerHTML = '';
        } else {
            ui.dImg.removeAttribute('src');
            ui.dRod.innerHTML = this.baitIcon(t, 'x').replace(/^<svg[^>]*>|<\/svg>$/g, '');
        }
        ui.dRar.textContent = owned ? 'Dimiliki' : 'Umpan';
        ui.dName.textContent = t.short;
        ui.dDesc.textContent = t.desc || '';
        const targets = this.baitTargets(e.id);
        const using = this.rodsUsingBait(e.id).map(r => FISHING_ROD_TYPES[r].short);
        const rows = [
            ['Sambaran', this.statBar(t.stats.sambaran || 0.5)],
            ['Ukuran Ikan', this.statBar(t.stats.ukuran || 0.5)]
        ];
        if (owned) rows.push(['Terpasang di', using.length ? using.join(', ') : '-']);
        else rows.push(['Harga', t.price ? fishCoinTxt(t.price) : 'Gratis']);
        ui.dRows.innerHTML = rows.map(([k, v]) => `<div><em>${k}</em><b>${v}</b></div>`).join('') +
            `<div class="inv-targets"><em>Ampuh untuk</em><span>${targets.map(sp => `<i class="r-${FISH_SPECIES_INFO[sp].rarity.toLowerCase()}">${this.fishShort(sp)}</i>`).join('')}</span></div>`;
        const acts = [];
        if (!owned) {
            const ok = this.coins() >= (t.price || 0);
            acts.push({ act: 'buy', key: 'Enter', label: (ok ? 'Beli · ' : 'Koin kurang · ') + fishCoinTxt(t.price || 0), cls: 'gold span2', off: !ok });
        } else if (F && F.equipped) {
            const on = this.baitFor(F.rodId) === e.id;
            acts.push({ act: 'apply-bait', key: 'Enter', label: on ? 'Terpasang di ' + FISHING_ROD_TYPES[F.rodId].short : 'Pasang ke ' + FISHING_ROD_TYPES[F.rodId].short, cls: 'span2' + (on ? ' on' : ' gold'), off: on });
        } else {
            acts.push({ act: 'goto-gear', label: 'Pasang di tab Gear', cls: 'span2 subtle' });
        }
        this.setActs(acts);
        const sl = this.slotEls[this.sel];
        if (sl && sl.scrollIntoView) sl.scrollIntoView({ block: 'nearest' });
    },

    setActs(list) {
        this.ui.dActs.innerHTML = list.map(a =>
            `<button type="button" class="inv-act ${a.cls || ''}" data-act="${a.act}"${a.off ? ' disabled' : ''}>${a.key ? `<kbd>${a.key}</kbd>` : ''}<span>${a.label}</span></button>`
        ).join('');
    },

    renderFooter() {
        const ui = this.ui;
        const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        if (touch) {
            ui.foot.innerHTML = this.tab === 'gear' ? '<span>Geser karakter 360°</span><span>Ketuk joran untuk info</span>' : '<span>Ketuk item untuk detail</span>';
            return;
        }
        const nextLbl = this.lobby ? { gear: 'Tas', bag: 'Toko', shop: 'Gear' }[this.tab] : { gear: 'Tas', bag: 'Koleksi', dex: 'Toko', shop: 'Gear' }[this.tab];
        // lobby: satu menu per panel (tanpa pindah tab), jadi petunjuk Tab tidak ditampilkan
        let h = this.lobby ? '' : `<span><kbd>Tab</kbd> ${nextLbl}</span>`;
        if (this.tab === 'gear') h += this.lobby ? '<span>Joran & skin langsung tampil di karakter lobby</span><span><kbd>Esc</kbd> Tutup</span>' : '<span>Geser karakter untuk putar 360°</span><span><kbd>E</kbd> Tutup</span>';
        else if (this.tab === 'bag' && this.lobby) h += '<span><kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> Pilih</span><span><kbd>J</kbd> Jual</span><span>Ikan bakar hanya bisa dimakan di dalam game</span><span><kbd>Esc</kbd> Tutup</span>';
        else if (this.tab === 'bag') h += '<span><kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> Pilih</span><span><kbd>J</kbd> Jual</span><span><kbd>M</kbd> Masak</span><span><kbd>X</kbd> Buang</span><span><kbd>I</kbd> Tutup</span>';
        else if (this.tab === 'shop') h += '<span><kbd>Q</kbd> Joran / Umpan / Skin</span><span><kbd>Enter</kbd> Beli / Pakai</span><span><kbd>Esc</kbd> Tutup</span>';
        else h += '<span><kbd>←</kbd><kbd>→</kbd> Pilih</span><span><kbd>Esc</kbd> Tutup</span>';
        ui.foot.innerHTML = h;
    },

    // ---------- Aksi ----------
    action(act) {
        const e = this.list && this.list[this.sel];
        const F = window.PandoraFishing;
        if (!e) return;
        if (act === 'preview-fish') { this.setTab('gear', 'fish'); return; }
        if (act === 'goto-gear') { this.setTab('gear'); return; }
        if (act === 'preview-rod') {
            if (e.kind === 'rod' && F && F.ownsRod(e.id) && (!F.equipped || F.rodId !== e.id)) {
                if (F.busy) {
                    if (F.toast) F.toast('Kail sedang di air', 'Gulung kail dulu sebelum mengganti joran', 'warn');
                    F.sound('thud', 0.7);
                } else {
                    F.equip(e.id);
                }
            }
            this.setTab('gear');
            PandoraCharPreview.nudgeYaw(0.28);
            return;
        }
        if (e.kind === 'skin') {
            if (!F) return;
            const sk = e.t;
            if (act === 'skin-preview') { this.openSkinPreview(); return; }
            if (act === 'goto-rod') { this.shopCat = 'rod'; this.sel = Math.max(0, this.rodIds().indexOf(sk.rod)); this.render(); return; }
            if (act === 'buy' || (act === 'enter' && !this.ownsSkin(e.id))) {
                if (!F.ownsRod(sk.rod) || !F.buySkin || !F.buySkin(e.id)) { F.sound('thud', 0.8); return; }
                this.flashCoins(-(sk.price || 0));
                // langsung dipasang: pembeli ingin segera melihatnya
                F.setRodSkin(sk.rod, e.id);
                if (F.toast && !this.lobby) F.toast('Skin terpasang', sk.name + ' · ' + FISHING_ROD_TYPES[sk.rod].short, 'ok');
                this.render();
            } else if (act === 'skin-on' || act === 'enter') {
                if (this.skinFor(sk.rod) === e.id) return;
                F.setRodSkin(sk.rod, e.id);
                this.tick(0.65);
                this.render();
            } else if (act === 'skin-off') {
                F.setRodSkin(sk.rod, null);
                this.tick(0.5);
                this.render();
            }
            return;
        }
        if (e.kind === 'bait') {
            if (!F) return;
            if (act === 'buy' || (act === 'enter' && !this.ownsBait(e.id))) {
                if (!F.buyBait || !F.buyBait(e.id)) { F.sound('thud', 0.8); return; }
                this.flashCoins(-(e.t.price || 0));
                this.render();
            } else if ((act === 'apply-bait' || act === 'enter') && F.equipped) {
                this.applyBait(F.rodId, e.id);
            }
            return;
        }
        if (e.kind === 'rod') {
            if (!F) return;
            if (act === 'rod-skins') {
                this.shopCat = 'skin';
                this.sel = Math.max(0, this.skinIds().findIndex(id => PandoraRodSkins.byId(id).rod === e.id));
                this.render();
                return;
            }
            if (act === 'buy' || (act === 'enter' && !F.ownsRod(e.id))) {
                if (!F.buyRod(e.id)) { F.sound('thud', 0.8); return; }
                this.flashCoins(-(e.t.price || 0));
                this.render();
            } else if (this.lobby && (act === 'use' || act === 'enter')) {
                F.selectRod(e.id);
                this.tick(0.65);
                this.render();
            } else if (act === 'use' || act === 'enter') {
                if (F.equipped && F.rodId === e.id) return;
                if (F.busy) {
                    if (F.toast) F.toast('Kail sedang di air', 'Gulung kail dulu sebelum mengganti joran', 'warn');
                    F.sound('thud', 0.7);
                    return;
                }
                F.equip(e.id);
                this.tick(0.65);
                this.render();
            }
            return;
        }
        if (e.kind !== 'item') return;
        if (this.lobby && act !== 'sell') return;   // lobby: hanya jual
        const info = FISH_SPECIES_INFO[e.sp];
        if (this.isCooked(e.it)) {
            const it = e.it;
            const nm = (info ? info.name : e.sp) + ' bakar';
            if (act === 'cook') {
                // makan langsung dari tas: tas ditutup, animasi makan diputar di karakter
                const C = window.PandoraFishCook;
                if (C && C.eat) { if (F) F.sound('thud', 0.6); return; }
                this.close();
                if (!C || !C.eatFromBag(it)) {
                    if (F && F.toast) F.toast('Tidak bisa makan sekarang', 'Coba lagi saat karakter diam', 'warn');
                }
                return;
            }
            if (act === 'sell') {
                if (F) { F.sound('thud', 0.6); if (F.toast) F.toast('Tidak bisa dijual', 'Ikan bakar hanya bisa dimakan atau dibuang', 'warn'); }
                return;
            }
            if (act === 'release') {
                this.armed = '';
                this.askConfirm({
                    title: 'Buang Ikan Bakar',
                    body: `Buang <b>${nm}</b> di posisi sekarang? Ikan bakar di daratan bisa diambil kembali.`,
                    okLabel: 'Ya, Buang',
                    okCls: 'danger',
                    onConfirm: () => {
                        const items = this.items();
                        const idx = items.indexOf(it);
                        if (idx >= 0) items.splice(idx, 1);
                        if (window.PandoraFishDrop) PandoraFishDrop.dropLocal(it);
                        if (F) { F.saveCreel(); if (F.updateCreelBadge) F.updateCreelBadge(); }
                        this.render();
                    }
                });
            }
            return;
        }
        if (act === 'show') {
            if (F) F.setShown(this.creel.show === e.it.id ? null : e.it.id);
            this.armed = '';
            this.tick(0.7);
            this.render();
            return;
        }
        if (act !== 'sell' && act !== 'release' && act !== 'cook') return;
        this.armed = '';
        const itemRef = e.it;
        const nameTxt = info ? info.name : e.sp;
        const kgTxt = fishBagKg(itemRef.kg);
        if (act === 'cook') {
            const chk = window.PandoraFishCook && PandoraFishCook.canSpawnHere ? PandoraFishCook.canSpawnHere() : { ok: false, reason: 'Sistem masak belum siap.' };
            if (!chk.ok) {
                this.showAlert({
                    title: chk.title || 'Tidak Bisa Memasak di Sini',
                    body: chk.reason || 'Area ini tidak cocok untuk memasak. Menjauhlah ke tanah kering yang kosong terlebih dahulu.',
                    okLabel: 'Mengerti'
                });
                if (F && F.sound) F.sound('thud', 0.7);
                return;
            }
            this.askConfirm({
                title: 'Masak Ikan',
                body: `Masak <b>${nameTxt}</b> (${kgTxt}) di api unggun sekarang?`,
                okLabel: 'Ya, Masak',
                okCls: 'gold',
                onConfirm: () => {
                    if (!window.PandoraFishCook || !PandoraFishCook.spawnFromBag(itemRef)) {
                        const re = window.PandoraFishCook && PandoraFishCook.canSpawnHere ? PandoraFishCook.canSpawnHere() : null;
                        this.showAlert({
                            title: (re && re.title) || 'Tidak Bisa Memasak di Sini',
                            body: (re && re.reason) || 'Area ini tidak cocok untuk memasak. Menjauhlah ke tanah kering yang kosong terlebih dahulu.',
                            okLabel: 'Mengerti'
                        });
                        return;
                    }
                    const items = this.items();
                    const idx = items.indexOf(itemRef);
                    if (idx >= 0) items.splice(idx, 1);
                    if (this.creel.show === itemRef.id) this.creel.show = null;
                    if (F) F.saveCreel();
                    this.close();
                }
            });
            return;
        }
        if (act === 'sell') {
            const val = F && F.fishPrice ? F.fishPrice(itemRef) : 0;
            this.askConfirm({
                title: 'Jual Ikan',
                body: `Jual <b>${nameTxt}</b> (${kgTxt}) seharga <em>${fishCoinTxt(val)}</em>?`,
                okLabel: 'Ya, Jual',
                okCls: 'gold',
                onConfirm: () => {
                    const got = F ? F.sellItem(itemRef) : 0;
                    if (got) this.flashCoins(got);
                    this.render();
                }
            });
        } else {
            this.askConfirm({
                title: 'Buang Ikan',
                body: `Buang <b>${nameTxt}</b> (${kgTxt}) di posisi sekarang? Ikan di daratan bisa diambil kembali.`,
                okLabel: 'Ya, Buang',
                okCls: 'danger',
                onConfirm: () => {
                    const items = this.items();
                    const idx = items.indexOf(itemRef);
                    if (idx >= 0) items.splice(idx, 1);
                    if (this.creel.show === itemRef.id) this.creel.show = null;
                    if (window.PandoraFishDrop) PandoraFishDrop.dropLocal(itemRef);
                    if (F) { F.saveCreel(); if (!window.PandoraFishDrop) F.sound('plop', 0.7); }
                    this.render();
                }
            });
        }
    },

    sellAll() {
        const F = window.PandoraFishing;
        const sellable = this.items().filter(it => it.id !== this.creel.show && !this.isCooked(it));
        if (!sellable.length) return;
        this.armed = '';
        let est = 0;
        sellable.forEach((it) => { est += (F && F.fishPrice ? F.fishPrice(it) : 0); });
        this.askConfirm({
            title: 'Jual Semua Ikan',
            body: `Jual semua <b>${sellable.length} ikan</b> di tas seharga <em>${fishCoinTxt(est)}</em>?`,
            okLabel: 'Ya, Jual Semua',
            okCls: 'gold',
            onConfirm: () => {
                let total = 0;
                sellable.forEach((it) => { if (F) total += F.sellItem(it); });
                if (total) this.flashCoins(total);
                this.render();
            }
        });
    },

    // ---------- Dialog Peringatan di dalam Inventory (1 tombol, senada UI RPG) ----------
    showAlert(opts) {
        this.askConfirm({
            title: (opts && opts.title) || 'Peringatan',
            body: (opts && opts.body) || '',
            okLabel: (opts && opts.okLabel) || 'Mengerti',
            okCls: (opts && opts.okCls) || 'warn',
            alertOnly: true,
            onConfirm: opts && opts.onConfirm
        });
    },

    // ---------- Dialog Konfirmasi (Ya / Batal) & Alert ----------
    askConfirm(opts) {
        this.closeConfirm();
        if (!this.el) return;
        const isAlert = !!opts.alertOnly;
        const wrap = document.createElement('div');
        wrap.className = 'inv-confirm-backdrop';
        const iconHtml = isAlert
            ? `<span class="inv-cf-ico" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M10 2.2 18.2 16.8H1.8Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M10 7.6v4.4M10 14.2v.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></span>`
            : '';
        const actsHtml = isAlert
            ? `<div class="inv-cf-acts single"><button type="button" class="inv-cf-btn ok ${opts.okCls || 'warn'}">${opts.okLabel || 'Mengerti'}</button></div>`
            : `<div class="inv-cf-acts"><button type="button" class="inv-cf-btn cancel">Batal</button><button type="button" class="inv-cf-btn ok ${opts.okCls || 'gold'}">${opts.okLabel || 'Ya'}</button></div>`;
        wrap.innerHTML = `
            <div class="inv-confirm-box${isAlert ? ' is-alert' : ''}" role="${isAlert ? 'alertdialog' : 'dialog'}" aria-modal="true">
                <div class="inv-cf-head">${iconHtml}<div class="inv-cf-title">${opts.title || 'Konfirmasi'}</div></div>
                <div class="inv-cf-body">${opts.body || ''}</div>
                ${actsHtml}
            </div>`;
        const openedAt = performance.now();
        wrap.addEventListener('pointerdown', (ev) => {
            ev.stopPropagation();
            ev.preventDefault();
            if (performance.now() - openedAt < 120) return;
            if (ev.target === wrap || ev.target.closest('.cancel')) {
                this.tick(0.4);
                this.closeConfirm();
            } else if (ev.target.closest('.ok')) {
                const fn = opts.onConfirm;
                this.closeConfirm();
                if (fn) fn();
            }
        });
        wrap.addEventListener('click', (ev) => { ev.stopPropagation(); ev.preventDefault(); });
        this.el.appendChild(wrap);
        this._confirmEl = wrap;
        this._confirmOk = opts.onConfirm || null;
        this.tick(0.45);
    },

    closeConfirm() {
        if (this._confirmEl) {
            this._confirmEl.remove();
            this._confirmEl = null;
        }
        this._confirmOk = null;
    },

    flashCoins(delta) {
        const ui = this.ui;
        if (!ui) return;
        ui.gain.textContent = (delta > 0 ? '+' : '') + delta.toLocaleString('id-ID');
        ui.gain.classList.toggle('neg', delta < 0);
        ui.coinsBox.classList.remove('bump');
        void ui.coinsBox.offsetWidth;
        ui.coinsBox.classList.add('bump');
    },

    // ---------- Keyboard ----------
    onKeyDown(event) {
        if (!(this.lobby && this.isOpen) && (typeof isPlayMode === 'undefined' || !isPlayMode)) return;
        const k = event.code;
        if (!this.isOpen) {
            if (k === 'KeyI' && !event.repeat) {
                if (typeof pandoraIsTyping === 'function' && pandoraIsTyping(event)) return;
                event.preventDefault();
                this.open('bag');
            }
            return;
        }
        if (k === 'KeyE') return;
        event.stopImmediatePropagation();
        event.preventDefault();
        if (event.repeat && /^Key[WASD]$/.test(k)) return;
        if (this.isPreviewOpen()) {
            if (k === 'Escape' || k === 'KeyP') { this.tick(0.4); this.closeSkinPreview(); }
            else if (k === 'Enter') { const b = this.pv.el.querySelector('.inv-act:not(:disabled)'); if (b) this.action(b.dataset.act); }
            else if (k === 'ArrowLeft' || k === 'ArrowRight') {
                // pindah ke skin lain langsung dari layar Preview
                const n = this.list ? this.list.length : 0;
                if (n > 1) { this.sel = (this.sel + (k === 'ArrowRight' ? 1 : n - 1)) % n; this.pv.look = 'skin'; this.render(); this.tick(0.3); }
            }
            return;
        }
        if (this._confirmEl) {
            if (k === 'Escape') { this.tick(0.4); this.closeConfirm(); }
            else if (k === 'Enter') { const fn = this._confirmOk; this.closeConfirm(); if (fn) fn(); }
            return;
        }
        if (k === 'Escape') {
            if (this.tab === 'gear' && this.tipRod) { this.closeRodTip(); return; }
            this.close();
            return;
        }
        if (k === 'KeyI') { this.close(); return; }
        if (k === 'Tab') { if (!this.lobby) this.setTab({ gear: 'bag', bag: 'dex', dex: 'shop', shop: 'gear' }[this.tab]); return; }
        if (this.tab === 'gear') {
            if (this.lobby) return;
            if (k === 'ArrowLeft' || k === 'KeyA') { PandoraCharPreview.targetYaw = null; PandoraCharPreview.yawOffset += 0.35; }
            else if (k === 'ArrowRight' || k === 'KeyD') { PandoraCharPreview.targetYaw = null; PandoraCharPreview.yawOffset -= 0.35; }
            return;
        }
        if (k === 'KeyP' && this.tab === 'shop') {
            const e = this.list && this.list[this.sel];
            if (e && e.kind === 'skin') this.openSkinPreview();
            return;
        }
        if (k === 'KeyQ' && this.tab === 'shop') {
            const cats = this.skinIds().length ? ['rod', 'bait', 'skin'] : ['rod', 'bait'];
            this.shopCat = cats[(cats.indexOf(this.shopCat) + 1) % cats.length];
            this.sel = 0; this.render(); return;
        }
        const n = this.list ? this.list.length : 0;
        const cols = this.columns();
        if (k === 'KeyR' && this.tab === 'bag') {
            const order = ['new', 'heavy', 'rare'];
            this.sort = order[(order.indexOf(this.sort) + 1) % order.length];
            this.sel = 0; this.armed = ''; this.render();
        } else if (k === 'KeyX' || k === 'Delete' || k === 'Backspace') this.action('release');
        else if (k === 'KeyJ') this.action('sell');
        else if (k === 'KeyM') this.action('cook');
        else if (k === 'Enter' || k === 'KeyB') this.action(this.tab === 'shop' ? 'enter' : '');
        else if (!n) return;
        else if (k === 'ArrowRight' || k === 'KeyD') this.select(Math.min(n - 1, this.sel + 1));
        else if (k === 'ArrowLeft' || k === 'KeyA') this.select(Math.max(0, this.sel - 1));
        else if (k === 'ArrowDown' || k === 'KeyS') this.select(Math.min(n - 1, this.sel + cols));
        else if (k === 'ArrowUp' || k === 'KeyW') this.select(Math.max(0, this.sel - cols));
    },

    columns() {
        const g = this.ui && this.ui.grid;
        if (!g) return 6;
        return Math.max(1, getComputedStyle(g).gridTemplateColumns.split(' ').length);
    }
};

// Telan satu "click" susulan dari ketukan yang menutup panel (maks. ~0,5 dtk), supaya tidak mengenai
// tombol yang ada di belakang panel. Dipasang di window fase capture: sebelum handler dokumen mana pun.
function fishBagSwallowGhostClick() {
    const until = performance.now() + 500;
    const eat = (e) => {
        window.removeEventListener('click', eat, true);
        if (performance.now() > until) return;
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
    };
    window.addEventListener('click', eat, true);
    setTimeout(() => window.removeEventListener('click', eat, true), 520);
}
function fishCoinTxt(n) { return Math.round(n).toLocaleString('id-ID') + ' koin'; }
// Satu format bobot untuk kartu tangkapan, notifikasi, tas & koleksi: dihitung dari gram bulat,
// jadi angka yang dilihat penangkap dan pemain lain selalu sama persis
function fishBagKg(kg) {
    const g = Math.max(0, Math.round((+kg || 0) * 1000));
    return g >= 1000 ? (g / 1000).toFixed(2) + ' kg' : g + ' g';
}
function fishBagAgo(t) {
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return 'Barusan';
    if (s < 3600) return Math.floor(s / 60) + ' mnt lalu';
    if (s < 86400) return Math.floor(s / 3600) + ' jam lalu';
    return Math.floor(s / 86400) + ' hari lalu';
}
function fishBagHint(r) {
    return { Umum: 'Banyak di air dangkal', Sedang: 'Suka dasar berlumpur', Jarang: 'Butuh kesabaran', Langka: 'Jarang menyambar umpan', Epik: 'Pemangsa kuat, senar harus kuat', Legendaris: 'Hanya sedikit yang pernah melihatnya' }[r] || '';
}

window.PandoraFishBag = PandoraFishBag;
window.PandoraFishThumbs = PandoraFishThumbs;
window.addEventListener('keydown', (e) => PandoraFishBag.onKeyDown(e), true);
