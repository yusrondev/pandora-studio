/* ===================================================================
   PANDORA CHINA KIT - halaman generator (china-kit.html)
   Membangun aset lingkungan China kuno dari china-kit-catalog.js, pratinjau, lalu mengekspor
   masing-masing sebagai GLB berskala meter ke assets/imported/ (Asset Library, filter "China").
   =================================================================== */
(function () {
    'use strict';
    const $ = id => document.getElementById(id);
    const CATALOG = window.ChinaKitCatalog();
    const selected = new Set();
    const state = {};
    let existing = new Map(), activeId = null, busy = false;

    function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) || 1; }

    function assetName(it) {
        return ('CN ' + it.cat + ' - ' + it.name).replace(/[^\p{L}\p{N} _.\-]+/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
    }

    function build(it) {
        const acc = new ChinaGeo.Acc(it.age, hashStr(it.id) % 1000);
        it.build(acc);
        const g = acc.finish(it.id, { pandoraNoCollision: !!it.flat });
        g.userData.chinaKit = it.id;
        return g;
    }

    function stats(group) {
        let tris = 0, meshes = 0;
        group.traverse(o => { if (!o.isMesh) return; meshes++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; });
        const box = new THREE.Box3().setFromObject(group);
        return { tris: Math.round(tris), meshes, size: box.getSize(new THREE.Vector3()), box };
    }

    /* ---------- ekspor ---------- */
    const SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap'];
    function exportGLB(group) {
        // tekstur tanpa alfa ditulis JPEG oleh GLTFExporter (RGBFormat) -> file jauh lebih kecil
        const fmt = new Map();
        group.traverse(o => {
            if (!o.isMesh) return;
            [].concat(o.material).forEach(m => SLOTS.forEach(s => {
                const t = m[s];
                if (!t || !t.image) return;
                if (!fmt.has(t)) fmt.set(t, t.format);
                if (!(s === 'map' && (m.alphaTest > 0 || m.transparent))) t.format = THREE.RGBFormat;
            }));
        });
        const restore = () => fmt.forEach((f, t) => { t.format = f; });
        return new Promise((resolve, reject) => {
            try {
                new THREE.GLTFExporter().parse(group, r => { restore(); resolve(r); }, { binary: true, onlyVisible: true, embedImages: true, maxTextureSize: 1024 });
            } catch (e) { restore(); reject(e); }
        });
    }

    /* ---------- pratinjau ---------- */
    const pv = {};
    function initPreview() {
        const renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.outputEncoding = THREE.sRGBEncoding;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.0;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.setPixelRatio(Math.min(2, devicePixelRatio));
        $('app').appendChild(renderer.domElement);
        pv.renderer = renderer;
        pv.scene = new THREE.Scene();
        pv.scene.background = new THREE.Color(0x2a2e33);
        pv.scene.fog = new THREE.Fog(0x2a2e33, 60, 260);
        pv.scene.add(new THREE.HemisphereLight(0xb8c4d0, 0x3a3228, 0.9));
        const d = new THREE.DirectionalLight(0xffe8cc, 2.2);
        d.position.set(40, 60, 30);
        d.castShadow = true;
        d.shadow.mapSize.set(2048, 2048);
        d.shadow.bias = -0.0005;
        pv.sun = d;
        pv.scene.add(d, d.target);
        const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x3b3d35, roughness: 1 }));
        ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
        pv.scene.add(ground);
        pv.camera = new THREE.PerspectiveCamera(45, 1, 0.05, 2000);
        pv.camera.position.set(14, 8, 18);
        pv.controls = new THREE.OrbitControls(pv.camera, renderer.domElement);
        pv.controls.enableDamping = true;
        pv.controls.autoRotate = true;
        pv.controls.autoRotateSpeed = 0.6;
        renderer.domElement.addEventListener('pointerdown', () => { pv.controls.autoRotate = false; });
        const resize = () => {
            const w = Math.max(1, innerWidth - 400), h = innerHeight;
            renderer.setSize(w, h);
            pv.camera.aspect = w / h;
            pv.camera.updateProjectionMatrix();
        };
        addEventListener('resize', resize);
        resize();
        const clock = new THREE.Clock();
        const loop = () => {
            requestAnimationFrame(loop);
            const dt = clock.getDelta();
            if (window.PandoraCityRuntime) PandoraCityRuntime.update(dt);
            pv.controls.update();
            renderer.render(pv.scene, pv.camera);
        };
        loop();
        window.ChinaKitPreview = pv;
    }

    function showPreview(it, view) {
        if (pv.current) { pv.scene.remove(pv.current); pv.current = null; }
        let group;
        const t0 = performance.now();
        try { group = build(it); } catch (e) { console.error(e); setInfo('Gagal membangun ' + it.name + ': ' + e.message); return null; }
        const ms = performance.now() - t0;
        group.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        const st = stats(group);
        group.position.set(-(st.box.min.x + st.box.max.x) / 2, -st.box.min.y, -(st.box.min.z + st.box.max.z) / 2);
        pv.scene.add(group);
        pv.current = group;
        const r = Math.max(st.size.x, st.size.y, st.size.z, 0.5);
        pv.controls.target.set(0, st.size.y * 0.42, 0);
        if (view === 'low') {
            // sudut rendah setinggi bahu (kamera eksplorasi Play Demo)
            pv.camera.position.set(r * 0.25, 1.5, r * 0.75 + 2);
            pv.controls.target.set(0, st.size.y * 0.55, 0);
            pv.controls.autoRotate = false;
        } else {
            pv.camera.position.set(r * 0.95, r * 0.55 + st.size.y * 0.2, r * 1.2);
            pv.controls.autoRotate = true;
        }
        pv.camera.near = Math.max(0.02, r / 600); pv.camera.far = r * 40 + 200; pv.camera.updateProjectionMatrix();
        const s = pv.sun.shadow.camera, e = r * 0.8 + 4;
        s.left = -e; s.right = e; s.top = e; s.bottom = -e; s.near = 1; s.far = 400; s.updateProjectionMatrix();
        setInfo(`<b>${it.name}</b> · ${st.size.x.toFixed(1)} × ${st.size.y.toFixed(1)} × ${st.size.z.toFixed(1)} m · ${st.tris.toLocaleString('id-ID')} segitiga · ${st.meshes} mesh · ${ms.toFixed(0)} ms`);
        return group;
    }

    /* ---------- library ---------- */
    async function loadExisting() {
        try {
            const json = await (await fetch('api/asset-library.php', { cache: 'no-store' })).json();
            existing = new Map((json.assets || []).map(a => [a.name, a.file]));
        } catch (e) { console.warn('[ChinaKit] Gagal membaca Asset Library', e); }
    }
    async function deleteAsset(file) {
        const res = await fetch('api/asset-library.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', file: file.replace(/^assets\/imported\//, '') }) });
        return res.json().catch(() => ({ success: false }));
    }

    function setInfo(h) { $('info').innerHTML = h; }
    function setStatus(t, f) { $('status').textContent = t; if (f !== undefined) $('prog').firstElementChild.style.width = Math.round(f * 100) + '%'; }

    function renderList() {
        const q = $('kit-search').value.trim().toLowerCase();
        const cats = [];
        CATALOG.forEach(it => { if (!cats.includes(it.cat)) cats.push(it.cat); });
        let html = '';
        for (const cat of cats) {
            const items = CATALOG.filter(it => it.cat === cat && (!q || (it.name + ' ' + cat).toLowerCase().includes(q)));
            if (!items.length) continue;
            const nSel = items.filter(it => selected.has(it.id)).length;
            html += `<div class="cat"><div class="cat-h" data-cat="${cat}"><input type="checkbox" ${nSel === items.length ? 'checked' : ''}>${cat}<span class="n">${nSel}/${items.length}</span></div>`;
            for (const it of items) {
                const st = state[it.id], have = existing.has(assetName(it));
                let badge = it.age ? '<span class="badge old">tua</span>' : '<span class="badge clean">bersih</span>';
                if (st === 'busy') badge += '<span class="badge busy">proses</span>';
                else if (st === 'err') badge += '<span class="badge err">gagal</span>';
                else if (have) badge += '<span class="badge have">di library</span>';
                html += `<div class="item${it.id === activeId ? ' active' : ''}" data-id="${it.id}"><input type="checkbox" ${selected.has(it.id) ? 'checked' : ''}><span class="nm" title="${assetName(it)}">${it.name}</span>${badge}</div>`;
            }
            html += '</div>';
        }
        $('list').innerHTML = html;
        $('list').querySelectorAll('.item').forEach(el => {
            const id = el.dataset.id;
            el.querySelector('input').onclick = e => { e.stopPropagation(); e.target.checked ? selected.add(id) : selected.delete(id); renderList(); };
            el.onclick = () => { activeId = id; renderList(); showPreview(CATALOG.find(i => i.id === id)); };
        });
        $('list').querySelectorAll('.cat-h').forEach(el => {
            el.querySelector('input').onclick = e => {
                const on = e.target.checked;
                CATALOG.filter(it => it.cat === el.dataset.cat).forEach(it => on ? selected.add(it.id) : selected.delete(it.id));
                renderList();
            };
        });
        const have = CATALOG.filter(it => existing.has(assetName(it))).length;
        if (!busy) setStatus(`${CATALOG.length} elemen · ${have} sudah di library · ${selected.size} dipilih`);
    }

    async function exportSelected() {
        if (busy) return;
        const items = CATALOG.filter(it => selected.has(it.id));
        if (!items.length) { setStatus('Belum ada elemen yang dipilih'); return; }
        busy = true; $('btn-export').disabled = true;
        const replace = $('opt-replace').checked;
        let ok = 0, skip = 0, fail = 0;
        for (let i = 0; i < items.length; i++) {
            const it = items[i], name = assetName(it), old = existing.get(name);
            if (old && !replace) { skip++; continue; }
            state[it.id] = 'busy'; renderList();
            setStatus(`(${i + 1}/${items.length}) ${it.name}…`, i / items.length);
            await new Promise(r => setTimeout(r, 30));
            try {
                const glb = await exportGLB(build(it));
                const file = await window.PandoraModelUpload.upload(glb, null, name + '.glb');
                if (old && old !== file) {
                    const del = await deleteAsset(old);
                    if (!del.success) console.warn('[ChinaKit] Versi lama dipertahankan:', name, del.error);
                    await fetch('api/asset-library.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'rename', file: file.replace(/^assets\/imported\//, ''), name }) });
                }
                existing.set(name, file);
                state[it.id] = 'done'; ok++;
            } catch (e) {
                console.error('[ChinaKit] Gagal ekspor', it.id, e);
                state[it.id] = 'err'; fail++;
            }
        }
        busy = false; $('btn-export').disabled = false;
        renderList();
        setStatus(`Selesai: ${ok} diekspor, ${skip} dilewati (sudah ada), ${fail} gagal`, 1);
    }

    window.ChinaKit = { build, exportGLB, catalog: CATALOG, assetName, showPreview, exportSelected, select: ids => { selected.clear(); ids.forEach(i => selected.add(i)); renderList(); } };

    initPreview();
    loadExisting().then(() => {
        $('btn-export').onclick = exportSelected;
        $('btn-all').onclick = () => { CATALOG.forEach(it => selected.add(it.id)); renderList(); };
        $('btn-none').onclick = () => { selected.clear(); renderList(); };
        $('btn-new').onclick = () => { selected.clear(); CATALOG.forEach(it => { if (!existing.has(assetName(it))) selected.add(it.id); }); renderList(); };
        $('btn-low').onclick = () => { const it = CATALOG.find(i => i.id === activeId); if (it) showPreview(it, 'low'); };
        $('btn-back').onclick = () => { location.href = 'index.html'; };
        $('kit-search').oninput = renderList;
        activeId = CATALOG[0].id;
        renderList();
        showPreview(CATALOG[0]);
    });
})();
