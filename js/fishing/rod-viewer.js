/* =========================================================
   PRATINJAU JORAN 3D HIDUP (panel detail Toko / Skin)
   Satu renderer WebGL kecil terpisah dipakai bergantian. Joran dibaringkan mendatar, kamera menyusuri
   dari pangkal ke ujung sambil joran berputar pelan, jadi bentuk & efek skin (api, petir, rune, dll.)
   terlihat jelas. Geser kiri-kanan = maju/mundur sepanjang joran, geser atas-bawah = putar joran.
   ========================================================= */
(function () {
    let shared = null;

    function make() {
        const el = document.createElement('div');
        el.className = 'rod-viewer';
        let renderer;
        try {
            renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
        } catch (e) {
            return null;
        }
        renderer.setClearColor(0x000000, 0);
        renderer.outputEncoding = THREE.sRGBEncoding;
        if (THREE.ACESFilmicToneMapping) { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15; }
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
        el.appendChild(renderer.domElement);
        const hint = document.createElement('span');
        hint.className = 'rod-viewer-hint';
        hint.textContent = 'Geser untuk melihat';
        el.appendChild(hint);

        const scene = new THREE.Scene();
        scene.add(new THREE.HemisphereLight(0xfff1de, 0x2a2030, 0.75));
        const key = new THREE.DirectionalLight(0xfff0dc, 1.25); key.position.set(0.6, 2.2, 2.4); scene.add(key);
        const rim = new THREE.DirectionalLight(0x8fd8ff, 0.9); rim.position.set(-1.5, 0.5, -2.5); scene.add(rim);
        const cam = new THREE.PerspectiveCamera(28, 1, 0.02, 20);
        const holder = new THREE.Group();     // sumbu joran (Y lokal) dibaringkan ke +X dunia
        holder.rotation.z = -Math.PI / 2;
        scene.add(holder);
        const spin = new THREE.Group();
        holder.add(spin);

        let rod = null, key0 = '', raf = 0, last = 0, w = 0, h = 0;
        let pan = 0.08, panVel = 0, spinA = 0, auto = true, autoT = 0, idleAt = 0;
        let drag = null;
        let zoom = 1, zoomT = 1;   // 1 = menyusuri dari dekat, 0 = seluruh joran terlihat

        function size() {
            const r = el.getBoundingClientRect();
            if (r.width < 4 || r.height < 4) return false;
            if (r.width !== w || r.height !== h) {
                w = r.width; h = r.height;
                renderer.setSize(w, h, false);
                cam.aspect = w / h;
                cam.updateProjectionMatrix();
            }
            return true;
        }

        function frame(t) {
            raf = 0;
            if (!el.isConnected || !rod) return;
            raf = requestAnimationFrame(frame);
            const dt = Math.min(0.05, (t - (last || t)) / 1000);
            last = t;
            if (document.hidden || !size()) return;
            const L = rod.length;
            if (!drag && performance.now() - idleAt > 2200) auto = true;
            if (auto) {
                autoT += dt;
                // menyusuri pangkal -> ujung -> pangkal (lebih lama di gagang, tempat hiasan terbanyak)
                const k = 0.5 - 0.5 * Math.cos(autoT * 0.32);
                const target = 0.06 + Math.pow(k, 1.35) * 0.9;
                pan += (target - pan) * Math.min(1, dt * 1.6);
                spinA += dt * 0.55;
            } else {
                pan = Math.max(0.02, Math.min(0.98, pan + panVel * dt));
                panVel *= Math.exp(-dt * 6);
            }
            spin.rotation.y = spinA;
            zoom += (zoomT - zoom) * Math.min(1, dt * 5);
            const x = pan * L;
            // layar tegak (HP potret): kamera diputar 90° supaya joran berdiri memakai tinggi layar (ujung di atas)
            const tall = cam.aspect < 0.85;
            cam.up.set(tall ? 1 : 0, tall ? 0 : 1, 0);
            const ea = tall ? 1 / cam.aspect : cam.aspect;
            const near = (0.4 + Math.sin(pan * Math.PI) * 0.14) * Math.max(1, 1.3 / Math.max(0.6, ea));
            // jarak agar seluruh panjang joran muat di sisi panjang layar
            const far = (L * (tall ? 0.7 : 0.56)) / (Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * (tall ? 1 : cam.aspect));
            const z = zoom * zoom * (3 - 2 * zoom);
            const cx = L * 0.5 + (x - L * 0.5) * z;
            cam.position.set(cx - 0.04 * z, 0.16 * z + far * 0.12 * (1 - z), near * z + far * (1 - z));
            cam.lookAt(cx + 0.03 * z, 0, 0);
            renderer.render(scene, cam);
        }

        function wake() { if (!raf && rod) { last = 0; raf = requestAnimationFrame(frame); } }

        el.addEventListener('pointerdown', (e) => {
            drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
            auto = false;
            idleAt = performance.now();
            try { el.setPointerCapture(e.pointerId); } catch (_) { /* abaikan */ }
            el.classList.add('used');
        });
        el.addEventListener('pointermove', (e) => {
            if (!drag || e.pointerId !== drag.id) return;
            let dx = e.clientX - drag.x, dy = e.clientY - drag.y;
            if (cam.aspect < 0.85) { const t = dx; dx = dy; dy = -t; }
            drag.x = e.clientX; drag.y = e.clientY;
            pan = Math.max(0.02, Math.min(0.98, pan - dx / Math.max(120, w) * 0.5));
            panVel = -dx / Math.max(120, w) * 8;
            spinA += dy * 0.02;
            idleAt = performance.now();
        });
        el.addEventListener('wheel', (e) => {
            if (!el.classList.contains('zoomable')) return;
            e.preventDefault();
            zoomT = Math.max(0, Math.min(1, zoomT - e.deltaY * 0.0012));
            if (el.onzoom) el.onzoom(zoomT);
        }, { passive: false });
        const up = () => { drag = null; idleAt = performance.now(); };
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);

        return {
            el,
            show(rodId, skinId) {
                const k = rodId + '|' + (skinId || '');
                if (k !== key0) {
                    if (rod) { spin.remove(rod.group); rod.dispose(); rod = null; }
                    key0 = k;
                    if (window.PandoraFishingGear && FISHING_ROD_TYPES[rodId]) {
                        rod = PandoraFishingGear.buildRod(rodId, skinId || null);
                        rod.group.traverse((o) => { o.castShadow = false; });
                        // ring & reel (-Z) menghadap kamera sedikit di bawah
                        rod.group.rotation.y = Math.PI;
                        spin.add(rod.group);
                    }
                    pan = 0.08; autoT = 0; spinA = 0.35; auto = true;
                }
                wake();
            },
            wake,
            setZoom(v, instant) { zoomT = Math.max(0, Math.min(1, v)); if (instant) zoom = zoomT; },
            getZoom() { return zoomT; },
            // uji/tangkapan layar: kunci posisi kamera
            peek(p, a) { auto = false; pan = p; spinA = a || 0; panVel = 0; idleAt = performance.now() + 1e9; },
            dispose() {
                if (raf) cancelAnimationFrame(raf);
                raf = 0;
                if (rod) { rod.dispose(); rod = null; }
                renderer.dispose();
                if (renderer.forceContextLoss) renderer.forceContextLoss();
            }
        };
    }

    window.PandoraRodViewer = {
        // satu viewer dipakai bersama (konteks WebGL terbatas di HP)
        get() {
            if (!shared) shared = make();
            return shared;
        },
        // opts.zoom: 1 dekat (default panel detail), 0 seluruh joran; opts.zoomable: roda mouse aktif
        mount(parent, rodId, skinId, opts) {
            const v = this.get();
            if (!v) return null;
            const o = opts || {};
            if (v.el.parentNode !== parent) {
                parent.appendChild(v.el);
                v.setZoom(o.zoom != null ? o.zoom : 1, true);
            }
            v.el.classList.toggle('zoomable', !!o.zoomable);
            v.el.onzoom = o.onzoom || null;
            v.show(rodId, skinId);
            return v;
        },
        unmount() {
            if (shared && shared.el.parentNode) shared.el.parentNode.removeChild(shared.el);
        }
    };
})();
