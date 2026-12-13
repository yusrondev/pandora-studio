/* Pemanasan shader di layar loading (seperti "Compiling shaders..." di game AAA)
 *
 * Driver GPU harus mengompilasi tiap kombinasi material sebelum bisa menggambarnya (10-200 ms per shader di HP).
 * Bila itu terjadi saat bermain, permainan "nyangkut" sesaat ketika efek atau area baru pertama kali terlihat.
 * Modul ini memindahkan semua kompilasi itu ke balik layar loading:
 *   1. Modul lain menyiapkan objek yang biasanya baru dibuat belakangan (TerraPaint.warmup: rumput per petak,
 *      jalur pantulan & volume air, berkas cahaya).
 *   2. Objek tersembunyi (efek yang disimpan dalam pool, mesh bayangan pohon, partikel air) ditampilkan sementara
 *      dan culling dimatikan, jadi semua ikut terkompilasi, termasuk varian bayangan & pass tambahan.
 *   3. Shader utama dikompilasi per kelompok kecil dengan jeda di antaranya, jadi bar loading terus bergerak.
 *   4. Satu frame penuh digambar lewat jalur render yang sama dengan permainan (air, pasca-proses, bayangan,
 *      peta oklusi hujan): varian yang hanya muncul di pass itu ikut siap, tekstur ikut terkirim ke GPU.
 * Peramban menyimpan hasil kompilasi di cache GPU-nya, jadi membuka game berikutnya lebih cepat lagi.
 *
 * Diagnosa dari konsol: pandoraShaderLog() = shader yang masih dikompilasi SETELAH pemanasan (sumber patah). */
(function () {
    const BATCH_MS = 40;
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));

    // Objek editor tidak ikut ditampilkan: tidak pernah terlihat saat bermain, hanya memperlama loading
    function editorOnly(o) {
        return !!(o.isTransformControls || (o.type && /Helper$/.test(o.type)) || (o.userData && (o.userData.editorOnly || o.userData.noWarmup)));
    }
    // Lampu tersembunyi tidak boleh ikut menyala: jumlah lampu adalah bagian dari kunci shader, jadi semua shader
    // akan terkompilasi untuk susunan lampu yang salah
    function hasLight(o) {
        let found = false;
        o.traverse(c => { if (c.isLight) found = true; });
        return found;
    }

    function reveal(root) {
        const shown = [], culled = [];
        const visit = (o) => {
            if (o !== root && editorOnly(o)) return;
            if (!o.visible) {
                if (o.isLight || hasLight(o)) return;
                o.visible = true;
                shown.push(o);
            }
            if (o.frustumCulled) { o.frustumCulled = false; culled.push(o); }
            for (let i = 0; i < o.children.length; i++) visit(o.children[i]);
        };
        visit(root);
        return () => {
            shown.forEach(o => { o.visible = false; });
            culled.forEach(o => { o.frustumCulled = true; });
        };
    }

    // renderer.compile memakai scene.traverse untuk daftar material; diarahkan ke sebagian objek saja supaya
    // kompilasi bisa dicicil antar-frame. Lampu (traverseVisible) diambil dari daftar yang dikumpulkan sekali,
    // supaya tiap cicilan tidak menelusuri seluruh scene lagi.
    function compileSubset(objects, lights) {
        const traverse = scene.traverse, traverseVisible = scene.traverseVisible;
        scene.traverse = function (cb) { for (let i = 0; i < objects.length; i++) cb(objects[i]); };
        scene.traverseVisible = function (cb) { for (let i = 0; i < lights.length; i++) cb(lights[i]); };
        try { renderer.compile(scene, camera); } finally { scene.traverse = traverse; scene.traverseVisible = traverseVisible; }
    }

    function renderLikeGame() {
        if (typeof renderWaterDepthPass === 'function') renderWaterDepthPass(renderer, scene, camera);
        if (window.PandoraPostFX && PandoraPostFX.enabled()) PandoraPostFX.render();
        else if (window.PandoraTone && PandoraTone.active()) PandoraTone.render();
        else renderSceneTo(null);
    }

    let warmedPrograms = null;
    const lateLog = [];
    function watchLatePrograms() {
        const list = renderer.info.programs;
        if (list.__pandoraWatched) return;
        list.__pandoraWatched = true;
        const push = list.push;
        list.push = function (...programs) {
            if (warmedPrograms !== null) programs.forEach(p => lateLog.push({ name: p.name, at: Math.round(performance.now()) }));
            return push.apply(this, programs);
        };
    }

    const PandoraShaderWarmup = {
        running: false,

        // onProgress(0..1). Aman dipanggil berulang: shader yang sudah ada diambil dari cache Three.
        async run(onProgress) {
            if (typeof renderer === 'undefined' || typeof scene === 'undefined' || this.running) return;
            this.running = true;
            const report = f => { if (onProgress) onProgress(Math.min(1, f)); };
            const t0 = performance.now(), before = renderer.info.programs.length;
            watchLatePrograms();
            warmedPrograms = null;
            const cleanups = [];
            try {
                if (window.TerraPaint && TerraPaint.warmup) cleanups.push(TerraPaint.warmup());
                cleanups.push(reveal(scene));
                scene.updateMatrixWorld(true);

                const objects = [], lights = [];
                scene.traverse(o => { if (o.material) objects.push(o); });
                scene.traverseVisible(o => { if (o.isLight) lights.push(o); });
                renderer.setRenderTarget(null);
                let i = 0;
                const one = [null];
                while (i < objects.length) {
                    const start = performance.now();
                    // Satu objek per panggilan, sampai jatah waktu habis: shader baru mahal, yang sudah ada di cache hampir gratis
                    while (i < objects.length && performance.now() - start < BATCH_MS) {
                        one[0] = objects[i++];
                        try { compileSubset(one, lights); } catch (err) { console.warn('[Warmup] kompilasi dilewati:', err.message); }
                    }
                    report((i / objects.length) * 0.8);
                    await tick();
                }

                if (window.PandoraCharPreview && PandoraCharPreview.warm) {
                    try { PandoraCharPreview.warm(); } catch (err) { console.warn('[Warmup] pratinjau gear:', err.message); }
                }
                // DOM inventory disiapkan sekarang juga: membangunnya saat tombol tas pertama ditekan membuat game tersendat
                if (window.PandoraFishBag && PandoraFishBag.build) {
                    try { PandoraFishBag.build(); } catch (err) { console.warn('[Warmup] inventory:', err.message); }
                }
                // Ikon ikan, umpan & joran (render 3D + baca piksel) dibuat sekarang, bukan saat tab Koleksi/Toko pertama dibuka
                {
                    const jobs = [];
                    if (window.PandoraFishThumbs && window.TerraPaint && Array.isArray(TerraPaint.fishSpecies)) TerraPaint.fishSpecies.forEach(sp => sp && sp.n && jobs.push(() => PandoraFishThumbs.get(sp.n)));
                    if (window.PandoraBaitThumbs && window.PandoraFishBag && PandoraFishBag.baitIds) PandoraFishBag.baitIds().forEach(id => jobs.push(() => PandoraBaitThumbs.get(id)));
                    if (window.PandoraRodThumbs && window.PandoraFishBag && PandoraFishBag.rodIds) PandoraFishBag.rodIds().forEach(id => jobs.push(() => PandoraRodThumbs.get(id)));
                    let start = performance.now();
                    for (const job of jobs) {
                        try { job(); } catch (err) { console.warn('[Warmup] ikon:', err.message); }
                        if (performance.now() - start > BATCH_MS) { await tick(); start = performance.now(); }
                    }
                }
                // Frame penuh lewat jalur permainan. Dua kali: berkas cahaya butuh peta bayangan dari frame pertama.
                for (let pass = 0; pass < 2; pass++) {
                    renderer.shadowMap.needsUpdate = true;
                    if (typeof ShadowCache !== 'undefined') ShadowCache.lightX = NaN;
                    if (window.PandoraWeather && PandoraWeather.occ) {
                        PandoraWeather.occ.timer = 0;
                        try { PandoraWeather.renderOcclusion(0); } catch (err) { console.warn('[Warmup] oklusi hujan:', err.message); }
                    }
                    try { renderLikeGame(); } catch (err) { console.warn('[Warmup] render dilewati:', err.message); }
                    report(0.85 + pass * 0.1);
                    await tick();
                }
            } finally {
                for (let c = cleanups.length - 1; c >= 0; c--) { try { cleanups[c](); } catch (err) { console.warn('[Warmup]', err); } }
                renderer.setRenderTarget(null);
                renderer.shadowMap.needsUpdate = true;
                if (typeof ShadowCache !== 'undefined') ShadowCache.lightX = NaN;
                this.running = false;
            }
            this.doneAt = performance.now();
            warmedPrograms = renderer.info.programs.length;
            lateLog.length = 0;
            this.last = { ms: Math.round(performance.now() - t0), newPrograms: warmedPrograms - before, programs: warmedPrograms };
            console.info('[Warmup] shader siap:', this.last);
            report(1);
        }
    };

    window.PandoraShaderWarmup = PandoraShaderWarmup;
    window.pandoraShaderLog = () => lateLog.slice();
})();
