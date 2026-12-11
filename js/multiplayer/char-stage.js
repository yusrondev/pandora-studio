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
        return { root, pivot, mixer, height: base };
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
                            scene.add(f.figure.root);
                            placeFigures();
                            if (cell) cell.classList.remove('failed');
                            wake();
                        });
                    }
                }
            }
            // slot berkurang: bersihkan sisa
            while (figures.length > slots.length) {
                const f = figures.pop();
                if (!f) continue;
                f.token++;
                if (f.figure) { scene.remove(f.figure.root); disposeFigure(f.figure); }
                if (f.disc) { discs.remove(f.disc); f.disc.geometry.dispose(); f.disc.material.dispose(); }
            }
            placeFigures();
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
                if (f.figure.mixer) f.figure.mixer.update(step);
                if (f.drag && dragIdx !== i) f.drag *= Math.exp(-step * 1.6);   // kembali menghadap depan perlahan
                if (Math.abs(f.drag) < 0.001) f.drag = 0;
                f.figure.pivot.rotation.y = f.baseYaw + f.drag;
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
