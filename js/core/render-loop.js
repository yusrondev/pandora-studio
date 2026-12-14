/* Main render loop */
// ==========================================
// 12. RENDER LOOP
// ==========================================
const clock = new THREE.Clock();

// Render scene utama ke target (null = layar). Sungai Terra Paint butuh pass volume (dasar, batu & ikan
// terlihat menembus air) dan pantulan planar, jadi semua jalur render lewat sini.
function renderSceneTo(target) {
    if (window.TerraPaint && TerraPaint.renderScene && TerraPaint.renderScene(target)) return;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
}
window.renderSceneTo = renderSceneTo;

// Material yang dipakai bersama InstancedMesh berwarna dan tanpa warna membuat Three membaca instanceColor
// yang null, dan galat itu menghentikan render tiap frame. Mesh tersebut diberi warna putih (tampilan sama).
const renderBufferDirectOriginal = renderer.renderBufferDirect;
renderer.renderBufferDirect = function (cam, activeScene, geometry, material, object, group) {
    try {
        return renderBufferDirectOriginal.call(this, cam, activeScene, geometry, material, object, group);
    } catch (err) {
        if (!object.isInstancedMesh || object.instanceColor !== null) throw err;
        const names = [];
        for (let node = object; node; node = node.parent) names.push(node.name || node.type);
        console.warn('[Render] InstancedMesh tanpa instanceColor:', names.join(' < '), material.type, err.message);
        object.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(object.instanceMatrix.count * 3).fill(1), 3);
    }
};

const SHADOW_UPDATE_EVERY_EDITOR = 6;
const SHADOW_FOLLOW_SNAP = 4;
// Pusat area bayangan saat bermain: digeser hanya bila pemain menjauh cukup jauh (histeresis), bukan tiap 4 m,
// karena tiap geseran memanggang ulang bayangan statis (lonjakan frame). Tepi bayangan memudar (scene.js).
const shadowCenter = { x: NaN, z: NaN };
const shadowFadeV = new THREE.Vector3();
// Delta waktu dari timestamp rAF, dibulatkan ke kelipatan jeda vsync: gerak per frame tampil rata (tanpa "micro-stutter")
let lastFrameTs = 0;
const VSYNC_SAMPLE_COUNT = 30;
const vsyncSamples = [];
let vsyncMs = 1000 / 60;
let lastVsyncTime = 0;
let limiterLastTs = 0;          // Jadwal frame terakhir pembatas FPS (timestamp rAF)
const lastValidCameraPosition = new THREE.Vector3(0, 16, 32);
let frameCounter = 0;

// Resolusi dinamis (opsional): turun saat FPS jauh di bawah target, naik lagi saat longgar
const ADAPTIVE_MIN_DPR = 0.7;
const ADAPTIVE_WINDOW_MS = 2000;
const ADAPTIVE_MAX_TARGET_FPS = 60;
let adaptiveSince = 0;
let adaptiveFrames = 0;

function updateAdaptiveResolution(now, frameLimit) {
    if (!adaptiveSince) adaptiveSince = now;
    adaptiveFrames++;
    if (now - adaptiveSince < ADAPTIVE_WINDOW_MS) return;
    const fps = adaptiveFrames * 1000 / (now - adaptiveSince);
    adaptiveSince = now;
    adaptiveFrames = 0;
    const target = frameLimit > 0 ? Math.min(frameLimit, ADAPTIVE_MAX_TARGET_FPS) : ADAPTIVE_MAX_TARGET_FPS;
    const size = renderer.getSize(new THREE.Vector2());
    const maxDpr = PandoraSettings.maxPixelRatio(size.x, size.y);
    const current = renderer.getPixelRatio();
    let next = current;
    if (fps < target * 0.75) next = Math.max(ADAPTIVE_MIN_DPR, current - 0.1);
    else if (fps > target * 0.95) next = Math.min(maxDpr, current + 0.05);
    if (Math.abs(next - current) > 0.001) {
        renderer.setPixelRatio(next);
        updateViewportSize();
    }
}

// Saat bermain, bayangan karakter diperbarui tiap frame agar tidak tersendat. Pohon dan batu yang mahal
// digambar jarang ke peta terpisah, lalu disalin sebagai dasar peta bayangan tiap frame.
const SHADOW_STATIC_REFRESH_FACTOR = 3; // Dikali shadowEvery preset; daun yang bergoyang tetap hidup
const ShadowCache = {
    target: null,
    framesSinceBake: Infinity,
    lightX: NaN,
    lightZ: NaN,

    framebuffer(renderTarget) {
        return renderer.properties.get(renderTarget).__webglFramebuffer;
    },

    blit(from, to, width, height) {
        const gl = renderer.getContext();
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
        gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    },

    staticCasters() {
        const casters = [];
        const collect = (object) => {
            if (object.isMesh && object.castShadow) casters.push(object);
        };
        treesList.forEach(tree => tree.traverse(collect));
        rocksGroup.traverse(collect);
        treeBarkGroup.traverse(collect);
        treeLeafGroup.traverse(collect);
        PandoraPlateaus.group.traverse(collect);
        // Landscape & tanaman Terra Paint diam selama bermain (dipanggang ulang saat diubah)
        if (typeof ground !== 'undefined' && ground.castShadow) casters.push(ground);
        if (window.PandoraTerrainChunks) PandoraTerrainChunks.group.traverse(collect);
        const terraPlants = scene.getObjectByName('TerraPlants');
        if (terraPlants) terraPlants.traverse(collect);
        return casters;
    },

    setCasting(casters, value) {
        for (let i = 0; i < casters.length; i++) casters[i].castShadow = value;
    },

    bake(renderShadows, statics, activeScene, map) {
        const staticSet = new Set(statics);
        const others = [];
        activeScene.traverse((object) => {
            if (object.isMesh && object.castShadow && !staticSet.has(object)) others.push(object);
        });
        this.setCasting(others, false);
        renderShadows();
        this.setCasting(others, true);

        if (!this.target || this.target.width !== map.width || this.target.height !== map.height) {
            if (this.target) this.target.dispose();
            this.target = new THREE.WebGLRenderTarget(map.width, map.height, {
                minFilter: THREE.NearestFilter,
                magFilter: THREE.NearestFilter,
                format: THREE.RGBAFormat
            });
        }
        const previous = renderer.getRenderTarget();
        renderer.setRenderTarget(this.target);
        const gl = renderer.getContext();
        const targetBuffer = this.framebuffer(this.target);
        this.blit(this.framebuffer(map), targetBuffer, map.width, map.height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, targetBuffer);
        renderer.setRenderTarget(previous);
    },

    install() {
        const shadowMap = renderer.shadowMap;
        const renderOriginal = shadowMap.render;
        const cache = this;
        shadowMap.render = function (lights, activeScene, activeCamera) {
            const baked = window.PandoraBakedShadow;
            // Pemanggangan bayangan (js/core/baked-shadow.js) memakai pass bayangan apa adanya
            if (baked && baked.baking) {
                renderOriginal.call(this, lights, activeScene, activeCamera);
                return;
            }
            // Bayangan statis sudah dipanggang ke tekstur: peta realtime hanya berisi karakter & benda bergerak,
            // tanpa dasar statis yang perlu disalin atau dipanggang ulang
            if (baked && isPlayMode && baked.isActive()) {
                renderOriginal.call(this, lights, baked.dynamicScene(), activeCamera);
                return;
            }
            const map = sunLight.shadow.map;
            // Lampu pembawa bayangan panggang tidak pernah digambar (autoUpdate false), jadi tidak dihitung
            const drawnLights = lights.filter(l => !(l.shadow && l.shadow.autoUpdate === false && !l.shadow.needsUpdate));
            const usable = this.needsUpdate && isPlayMode && map && drawnLights.length === 1 && drawnLights[0] === sunLight && renderer.capabilities.isWebGL2;
            if (!usable) {
                renderOriginal.call(this, lights, activeScene, activeCamera);
                return;
            }
            const renderShadows = () => {
                this.needsUpdate = true;
                renderOriginal.call(this, lights, activeScene, activeCamera);
            };
            const statics = cache.staticCasters();
            const lightMoved = sunLight.position.x !== cache.lightX || sunLight.position.z !== cache.lightZ;
            // Dasar statis dipanggang ulang hanya saat perlu (cahaya/area bergeser, isi berubah), bukan berkala:
            // memanggang berkala membuat lonjakan frame tiap beberapa frame yang terasa patah-patah walau FPS tinggi
            if (lightMoved || cache.dirty || !cache.target || cache.target.width !== map.width) {
                cache.dirty = false;
                cache.bake(renderShadows, statics, activeScene, map);
                cache.lightX = sunLight.position.x;
                cache.lightZ = sunLight.position.z;
                cache.framesSinceBake = 0;
            }
            cache.framesSinceBake++;

            // Pengganti clear() di dalam pass bayangan: isi peta dengan dasar statis, termasuk kedalamannya
            const clearOriginal = renderer.clear;
            renderer.clear = function () {
                const gl = renderer.getContext();
                const buffer = cache.framebuffer(map);
                cache.blit(cache.framebuffer(cache.target), buffer, map.width, map.height);
                gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
            };
            cache.setCasting(statics, false);
            try {
                renderShadows();
            } finally {
                cache.setCasting(statics, true);
                renderer.clear = clearOriginal;
            }
        };
    }
};
ShadowCache.install();

// Area peta bayangan saat bermain mengikuti resolusi peta: tiap texel paling besar ~5-6 cm. Dengan area tetap
// 90 m, peta 512-1024 (preset ponsel) = 9-18 cm per texel: lebih lebar dari kaki & lengan karakter, sehingga
// bayangannya bolong-bolong berganti-ganti saat berjalan. normalBias mengikuti ukuran texel (bayangan tidak
// terlepas dari kaki, tanpa jerawat bayangan).
const SHADOW_EXTENT_EDITOR = 45;
const SHADOW_NORMAL_BIAS_EDITOR = 0.07;
function applyShadowExtent(isGameplay) {
    const size = sunLight.shadow.mapSize.x || 1024;
    const extent = isGameplay ? THREE.MathUtils.clamp(size * 0.026, 16, SHADOW_EXTENT_EDITOR) : SHADOW_EXTENT_EDITOR;
    const cam = sunLight.shadow.camera;
    if (cam.right === extent && applyShadowExtent.gameplay === isGameplay) return;
    applyShadowExtent.gameplay = isGameplay;
    cam.left = -extent;
    cam.right = extent;
    cam.top = extent;
    cam.bottom = -extent;
    cam.updateProjectionMatrix();
    const texel = (extent * 2) / size;
    sunLight.shadow.normalBias = isGameplay ? Math.min(SHADOW_NORMAL_BIAS_EDITOR, texel * 0.8) : SHADOW_NORMAL_BIAS_EDITOR;
    // Dasar bayangan statis (pohon/batu) harus dipanggang ulang dengan area baru
    ShadowCache.lightX = NaN;
    renderer.shadowMap.needsUpdate = true;
}

function updateShadowSchedule(isGameplay) {
    applyShadowExtent(isPlayMode);
    if (isPlayMode && window.PandoraBakedShadow) PandoraBakedShadow.checkSun();
    if (isPlayMode) {
        // Bayangan dinamis karakter selalu diperbarui mulus setiap frame saat Play Mode
        // (PandoraBakedShadow sudah memisahkan dynamicScene sehingga hanya karakter yang digambar ulang — super ringan & tidak sendat!)
        renderer.shadowMap.needsUpdate = true;
        if (typeof sunBasePosition !== 'undefined' && typeof wolfCharacter !== 'undefined' && wolfCharacter && wolfCharacter.root) {
            const p = wolfCharacter.root.position, ext = sunLight.shadow.camera.right, texel = ext * 2 / (sunLight.shadow.mapSize.x || 1024);
            if (!(Math.hypot(p.x - shadowCenter.x, p.z - shadowCenter.z) < ext * 0.28)) {
                const snap = Math.max(texel, 0.5);
                shadowCenter.x = Math.round(p.x / snap) * snap; shadowCenter.z = Math.round(p.z / snap) * snap;
            }
            sunLight.position.set(sunBasePosition.x + shadowCenter.x, sunBasePosition.y, sunBasePosition.z + shadowCenter.z);
            sunLight.target.position.set(sunBaseTarget.x + shadowCenter.x, sunBaseTarget.y, sunBaseTarget.z + shadowCenter.z);
            sunLight.target.updateMatrixWorld();
            // Pudar bayangan berpusat di pemain (lihat scene.js). Pemain selalu < 0.14 UV dari tengah kotak,
            // jadi pudar sampai 0.35 UV (tepi kotak >= 0.36 UV) tidak pernah menyentuh tepi kotak: saat kotak bergeser, tidak ada yang meletup.
            const F = window.PANDORA_SHADOW_FADE;
            if (F) {
                sunLight.updateMatrixWorld();
                sunLight.shadow.updateMatrices(sunLight);
                shadowFadeV.copy(p).applyMatrix4(sunLight.shadow.matrix);
                F.x = shadowFadeV.x; F.y = shadowFadeV.y; F.z = 0.24; F.w = 0.35;
            }
        }
        return;
    }
    shadowCenter.x = NaN;
    if (window.PANDORA_SHADOW_FADE) window.PANDORA_SHADOW_FADE.w = 0;
    const every = isPlayMode ? (PandoraSettings.preset().shadowDynamicEvery || 1) : (isGameplay ? PandoraSettings.preset().shadowEvery : SHADOW_UPDATE_EVERY_EDITOR);
    if (frameCounter % every !== 0) return;
    renderer.shadowMap.needsUpdate = true;

    // Saat bermain, area bayangan mengikuti pemain dengan langkah kasar agar tidak berkedip
    if (typeof sunBasePosition !== 'undefined') {
        let offsetX = 0;
        let offsetZ = 0;
        if (isGameplay && typeof wolfCharacter !== 'undefined' && wolfCharacter && wolfCharacter.root) {
            offsetX = Math.round(wolfCharacter.root.position.x / SHADOW_FOLLOW_SNAP) * SHADOW_FOLLOW_SNAP;
            offsetZ = Math.round(wolfCharacter.root.position.z / SHADOW_FOLLOW_SNAP) * SHADOW_FOLLOW_SNAP;
        }
        sunLight.position.set(sunBasePosition.x + offsetX, sunBasePosition.y, sunBasePosition.z + offsetZ);
        sunLight.target.position.set(sunBaseTarget.x + offsetX, sunBaseTarget.y, sunBaseTarget.z + offsetZ);
        sunLight.target.updateMatrixWorld();
    }
}

// Jeda rAF yang umum terjadi (median), supaya frame berat tidak dianggap sebagai refresh rate
function sampleVsync(now) {
    if (lastVsyncTime) vsyncSamples.push(now - lastVsyncTime);
    lastVsyncTime = now;
    if (vsyncSamples.length < VSYNC_SAMPLE_COUNT) return;
    vsyncSamples.sort((a, b) => a - b);
    vsyncMs = vsyncSamples[VSYNC_SAMPLE_COUNT >> 1];
    vsyncSamples.length = 0;
}

function animate(rafTs) {
    requestAnimationFrame(animate);

    const frameNow = performance.now();
    const isCinematicRunning = (typeof CinematicPlayer !== 'undefined' && CinematicPlayer.active) ||
        (typeof CinematicManager !== 'undefined' && CinematicManager.isPlaying);
    const isGameplay = isPlayMode || isCinematicRunning;
    const settings = PandoraSettings.values;
    const gameplayLimit = settings.graphics === 'auto' ? PandoraAutoQuality.limit(settings.fpsLimit) : settings.fpsLimit;
    const frameLimit = isGameplay
        ? gameplayLimit
        : (settings.fpsLimit > 0 ? Math.min(settings.fpsLimit, settings.editorFps) : settings.editorFps);
    sampleVsync(frameNow);
    const tsNow = typeof rafTs === 'number' ? rafTs : frameNow;
    if (frameLimit > 0) {
        // Kunci tepat di batas FPS: frame digambar tiap 1000/batas ms (dibulatkan ke refresh terdekat).
        // Layar 144 Hz dengan batas 60 tetap 60 FPS (bukan 72); layar 60 Hz menggambar tiap refresh.
        const interval = 1000 / frameLimit;
        const tolerance = Math.min(vsyncMs * 0.5, interval * 0.25);
        if (limiterLastTs && tsNow - limiterLastTs < interval - tolerance) return;
        // Terlambat sedikit: jadwal tetap (rata-rata tepat di batas). Tertinggal jauh (frame berat, tab kembali): mulai ulang.
        limiterLastTs = (limiterLastTs && tsNow - limiterLastTs < interval * 2) ? limiterLastTs + interval : tsNow;
    } else {
        limiterLastTs = 0;
    }
    frameCounter++;
    // Delta rata: jeda antar frame yang digambar, dibulatkan ke kelipatan vsync bila dekat (jitter JS tidak ikut)
    let smoothMs = lastFrameTs ? tsNow - lastFrameTs : 1000 / 60;
    lastFrameTs = tsNow;
    if (vsyncMs > 2) { const n = Math.max(1, Math.round(smoothMs / vsyncMs)); if (Math.abs(smoothMs - n * vsyncMs) < vsyncMs * 0.35) smoothMs = n * vsyncMs; }
    FpsCounter.tick(frameNow);
    // Menu yang menutupi layar (inventory, panel jeda saat online): dunia tetap berjalan, tetapi frame-nya bukan
    // beban permainan biasa. Kalau ikut dinilai, kualitas/resolusi otomatis naik selama menu terbuka lalu game
    // tersendat begitu menu ditutup.
    const menuOpen = !!((window.PandoraFishBag && PandoraFishBag.isOpen) || (typeof SettingsPanel !== 'undefined' && SettingsPanel.isOpen));
    if (settings.graphics === 'auto') {
        // Menu jeda, loading, dan kamera bokeh L1 bukan beban permainan biasa, jadi tidak ikut dinilai
        const measuring = isPlayMode && !window.PandoraGamePaused && !menuOpen && !document.hidden && !BossKillCam.active;
        if (measuring) PandoraAutoQuality.update(frameNow, gameplayLimit);
        else PandoraAutoQuality.windowStart = 0;
    } else if (isGameplay && settings.dynamicResolution && !menuOpen) {
        updateAdaptiveResolution(frameNow, settings.fpsLimit);
    }

    if (window.PandoraGamePaused) {
        clock.getDelta();
        if (window.PandoraMotionBlur) PandoraMotionBlur.reset();
        if (window.PandoraSFX && PandoraSFX.silence) PandoraSFX.silence(0.15);
        // Hemat suhu & baterai saat menu jeda/pengaturan terbuka: cukup gambar ulang tiap 10 frame (~6 FPS)
        if (!window.PandoraRenderHold && frameCounter % 10 === 0) renderSceneTo(null);
        return;
    }
    updateShadowSchedule(isGameplay);
    // Saat mulai bermain: kompilasi semua shader di scene sekaligus (LOD jauh, impostor, pre-pass), supaya tidak ada
    // patah sesaat ketika objek jenis baru pertama kali terlihat di tengah permainan
    if (isPlayMode !== animate.wasPlay) {
        animate.wasPlay = isPlayMode;
        // Lewati bila layar loading baru saja memanaskan shader (shader-warmup.js): semuanya sudah siap
        const warmed = window.PandoraShaderWarmup && performance.now() - (PandoraShaderWarmup.doneAt || -1e9) < 15000;
        if (isPlayMode && !warmed) { try { renderer.compile(scene, camera); } catch (e) { console.warn('[Render] precompile gagal', e); } }
    }

    // Panggil getDelta() terlebih dahulu sebelum getElapsedTime agar delta bernilai valid (>0)
    clock.getDelta();
    const realDelta = Math.min(smoothMs / 1000, 0.1);
    const delta = realDelta * (window.PandoraTimeScale || 1);
    const elapsedTime = clock.getElapsedTime();

    // Galat di satu sistem tidak boleh menghentikan render: canvas yang tidak digambar tampil hitam
    try {

    grassSystem.material.uniforms.uTime.value = elapsedTime;
    if (typeof updateGrassTrample === 'function') {
        updateGrassTrample(delta);
    }

    foliageMaterialsList.forEach(mat => {
        mat.uniforms.uTime.value = elapsedTime;
    });

    // --- AWAN BERGERAK MANDIRI & LEBIH CEPAT ---
    volumetricCloudMat.uniforms.uTime.value = elapsedTime;
    cloudInstancedMesh.rotation.y = 1400;

    // --- ANIMASI LANGIT MALAM (AURORA BOREALIS & BINTANG) ---
    if (typeof updateNightSky === 'function') {
        updateNightSky(elapsedTime, delta);
    }

    if (treesList.length > 0 && leafFallRate > 0) {
        const spawnChance = 4.8 * delta * leafFallRate;
        if (Math.random() < spawnChance) {
            const randomTree = treesList[Math.floor(Math.random() * treesList.length)];
            spawnFallingLeafFromTree(randomTree);
        }
    }

    updateFallingLeaves(delta);

    // --- ANIMASI BUNGA & KAWANAN KUPU-KUPU ---
    if (typeof updateFlowers === 'function') {
        updateFlowers(delta, elapsedTime);
    }
    if (typeof updateFerns === 'function') {
        updateFerns(delta, elapsedTime);
    }
    if (typeof updateBushes === 'function') {
        updateBushes(delta, elapsedTime);
    }
    if (typeof updateButterflies === 'function') {
        updateButterflies(delta, elapsedTime);
    }
    if (window.PandoraWaterPlants) PandoraWaterPlants.update(delta);
    if (window.PandoraBirds) PandoraBirds.update(delta);
    if (typeof updateWater === 'function') {
        updateWater(delta, elapsedTime);
    }
    if (window.PandoraWeather) PandoraWeather.update(delta);
    if (window.PandoraImportBatcher) PandoraImportBatcher.update(delta);
    if (window.PandoraCityRuntime) PandoraCityRuntime.update(delta);
    if (typeof updateFog === 'function') {
        updateFog(delta, elapsedTime);
    }

    if (typeof updateAllSpawnedFoxesAnimation === 'function') {
        updateAllSpawnedFoxesAnimation(delta, elapsedTime);
        if (window.PandoraFootGrounding) PandoraFootGrounding.update();
    }
    // pemain lain & siaran ikan mengikuti waktu nyata: waktu lambat lokal (roda L1, hit-stop) tidak boleh membekukan mereka
    if (window.PandoraRemotePlayers) PandoraRemotePlayers.update(realDelta);
    if (window.PandoraWetFootprints) PandoraWetFootprints.update(realDelta); // bekas kaki basah setelah keluar dari air

    if (typeof SelectionOutlineManager !== 'undefined') {
        SelectionOutlineManager.updateAnimation(elapsedTime, delta);
    }

    // --- ITEM BOX SPANWER & PLASMA WEAPON SYSTEM ---
    if (typeof itemBoxManagerInstance !== 'undefined' && itemBoxManagerInstance) {
        itemBoxManagerInstance.update(delta, elapsedTime);
    }
    if (typeof ItemSystem !== 'undefined' && ItemSystem) {
        ItemSystem.update(delta, elapsedTime);
    }
    if (typeof FoxAIManager !== 'undefined' && FoxAIManager) {
        if (isPlayMode) {
            if (typeof CinematicPlayer === 'undefined' || !CinematicPlayer.active) FoxAIManager.update(delta, elapsedTime);
        } else if (typeof FoxAIManager.updateInEditor === 'function') {
            FoxAIManager.updateInEditor(delta, elapsedTime);
        }
    }
    if (typeof glbImporterInstance !== 'undefined' && glbImporterInstance) {
        glbImporterInstance.update(delta, elapsedTime);
    }
    if (typeof PlayerSpawnManager !== 'undefined' && !isPlayMode) {
        PlayerSpawnManager.update(delta, elapsedTime);
    }

    if (window.PandoraImportedObjects) {
        PandoraImportedObjects.update(delta);
    }
    if (typeof PandoraUltimate !== 'undefined') {
        PandoraUltimate.update(delta, realDelta);
    }

    if (typeof PortalManager !== 'undefined') {
        PortalManager.tick(delta, elapsedTime);
    }
    if (typeof TriggerManager !== 'undefined') {
        TriggerManager.tick();
    }
    if (typeof CinematicPlayer !== 'undefined') {
        CinematicPlayer.tick(delta);
    }
    if (typeof CinematicManager !== 'undefined') {
        CinematicManager.syncWorldVisibility();
    }

    if (typeof CinematicPlayer !== 'undefined' && CinematicPlayer.active) {
        CinematicPlayer.update(delta);
    } else if (isPlayMode && wolfCharacter) {
        if (wolfCharacter.root) {
            if (wolfCharacter.root.parent !== scene) scene.add(wolfCharacter.root);
            if (!wolfCharacter.root.visible) wolfCharacter.root.visible = true;
            if (wolfCharacter.modelMesh && !wolfCharacter.modelMesh.visible) wolfCharacter.modelMesh.visible = true;
        }
        updateWolfPhysics(delta, elapsedTime);
        // duduk di batu: IK kaki tepat setelah mixer, sebelum rig joran & makan memakai posisi lutut
        if (window.PandoraRockSeat) PandoraRockSeat.afterAnim(wolfCharacter);
    } else if (typeof CinematicManager !== 'undefined' && CinematicManager.isPlaying) {
        CinematicManager.update(delta, elapsedTime);
    } else {
        controls.update();
        if (camera.position.y < 0.6) {
            camera.position.y = 0.6;
            controls.update();
        }
        // Aktor tetap hidup walau karakter pemain disembunyikan saat tab Cinematic terbuka
        if (typeof CinematicManager !== 'undefined' && CinematicManager.isFoxEnabled && !isPlayMode) {
            CinematicManager.updateIdleFox(delta, elapsedTime);
        }
    }

    // Memancing: lapisan pose prosedural (pegang joran, lempar, tarik) di atas animasi mixer,
    // lalu joran, senar, pelampung, dan ikan. Roda L1 memulihkan waktu lambat dengan detik nyata.
    if (window.PandoraGearWheel) PandoraGearWheel.update(realDelta);
    if (window.PandoraFishing) PandoraFishing.update(delta, realDelta);
    if (window.PandoraBirds && PandoraBirds.syncPerch) PandoraBirds.syncPerch(delta);
    // ikan yang dipamerkan (digantung di pinggang kanan) & ikan yang dibuang/dibagikan di dunia
    if (window.PandoraFishShow) PandoraFishShow.update(delta);
    if (window.PandoraFishDrop) PandoraFishDrop.update(delta);
    if (window.PandoraFishCook) PandoraFishCook.update(delta);
    // duduk di batu: kaki menapak tanah (IK) di atas pose final, petunjuk tombol segitiga
    if (isPlayMode && window.PandoraRockSeat) PandoraRockSeat.postUpdate(realDelta);
    // bar HP tengah bawah (lapar perlahan, pulih dengan makan ikan bakar)
    if (window.PandoraVitals) PandoraVitals.update(delta);
    if (window.PandoraPebbleThrow) PandoraPebbleThrow.update(delta);
    // suara rekaman: langkah dari kontak telapak kaki + loop suasana (hutan, angin, air)
    if (window.PandoraSFX) PandoraSFX.update(delta);

    // Api Rage Mode mengikuti tulang tangan yang sudah final untuk frame ini
    if (typeof PandoraUltimate !== 'undefined') {
        PandoraUltimate.updateFlames(realDelta);
    }

    // UPDATE COMBAT HUD (Floating HP & Boss Bar) tepat setelah posisi kamera dan karakter sudah final
    // Meniadakan jeda 1-frame latency yang membuat HP bar dan nametag bergetar saat kamera digerakkan
    if (typeof CombatHUD !== 'undefined' && CombatHUD.update) {
        CombatHUD.update(delta, elapsedTime);
    }
    if (window.PandoraRemotePlayers) PandoraRemotePlayers.updateTags();
    if (window.PandoraFishDrop) PandoraFishDrop.updateTags();
    if (window.PandoraFishCook && PandoraFishCook.placeBars) PandoraFishCook.placeBars();

    } catch (frameError) {
        if (!window._pandoraFrameErrorLogged) {
            window._pandoraFrameErrorLogged = true;
            console.error('[Render Loop] Galat saat update frame:', frameError);
        }
    }

    // Posisi / rotasi / FOV kamera tidak valid membuat layar putih kosong: pulihkan ke nilai aman terakhir
    if (Number.isFinite(camera.position.x + camera.position.y + camera.position.z)) {
        lastValidCameraPosition.copy(camera.position);
    } else {
        camera.position.copy(lastValidCameraPosition);
    }
    if (!Number.isFinite(camera.quaternion.x + camera.quaternion.y + camera.quaternion.z + camera.quaternion.w)) {
        camera.quaternion.identity();
        if (typeof controls !== 'undefined' && controls && controls.target && Number.isFinite(controls.target.x + controls.target.y + controls.target.z)) {
            camera.lookAt(controls.target);
        }
    }
    if (!Number.isFinite(camera.fov) || camera.fov < 5 || camera.fov > 150) {
        camera.fov = 60;
        camera.updateProjectionMatrix();
    }

    if (typeof BossKillCam !== 'undefined') BossKillCam.beforeRender(realDelta);
    // Geser bahu hanya untuk kamera permainan; sinematik, kamera L1, dan editor memakai bingkai penuh
    if (camera.view && camera.view.enabled && (!isPlayMode || isCinematicRunning || BossKillCam.active)) camera.clearViewOffset();
    if (window.PANDORA_RUNTIME && isPlayMode) PandoraFoliageLod.update(frameCounter);
    if (window.PandoraTerrainChunks) PandoraTerrainChunks.update(camera); // petak terrain: culling & LOD dari kamera final
    if (window.ForestKit) ForestKit.tick(frameNow, realDelta); // Forest Kit: angin, tone hutan, pantulan kolam, ikut lekuk tanah
    if (window.TerraPaint && TerraPaint.tick) TerraPaint.tick(frameNow, realDelta); // Terra Paint ikut loop ini: sekali per frame yang digambar
    PandoraSunMotes.update(realDelta);
    PandoraGroundCover.update(realDelta);
    PandoraBarrier.update(realDelta);
    PandoraHitFeedback.update(realDelta);
    PandoraSoulAbsorb.update(realDelta);
    PandoraLightShafts.update(realDelta);
    const updatesDone = performance.now();

    // Tas/Koleksi/Toko berlatar buram penuh: dunia tidak terlihat, jadi tidak perlu digambar (simulasi tetap jalan).
    // Panel jeda saat online: dunia hanya samar di balik panel, cukup digambar tiap 3 frame.
    const bagCovers = !!(window.PandoraFishBag && PandoraFishBag.isOpen && PandoraFishBag.tab !== 'gear' && frameNow - (PandoraFishBag.openedAt || 0) > 250);
    const pauseLive = isPlayMode && typeof SettingsPanel !== 'undefined' && SettingsPanel.isOpen && frameCounter % 3 !== 0;
    if (bagCovers || pauseLive) {
        if (window.PandoraMotionBlur) PandoraMotionBlur.reset();
        FpsCounter.note(updatesDone - frameNow, performance.now() - updatesDone);
        return;
    }

    // Render scene depth pass untuk perpotongan fisika air 100% presisi mengikuti bentuk 3D mesh (batu, pohon, rumput)
    if (typeof renderWaterDepthPass === 'function') {
        renderWaterDepthPass(renderer, scene, camera);
    }

    if (window.PandoraMotionBlur) PandoraMotionBlur.tick(realDelta);
    const invCharPreview = !!(window.PandoraFishBag && PandoraFishBag.wantsCharPreview && PandoraFishBag.wantsCharPreview() && window.PandoraCharPreview);
    if (invCharPreview) {
        if (window.PandoraMotionBlur) PandoraMotionBlur.reset();
        PandoraCharPreview.render(realDelta);
    } else if (typeof BossKillCam !== 'undefined' && BossKillCam.active) {
        if (window.PandoraMotionBlur) PandoraMotionBlur.reset();
        BossKillCam.render();
        BossKillCam.afterRender();
    } else if (PandoraPostFX.enabled()) {
        if (window.PandoraTone) PandoraTone.tick(realDelta);
        PandoraPostFX.render();
    } else if (window.PandoraTone && (PandoraTone.active() || (window.PandoraMotionBlur && PandoraMotionBlur.active()))) {
        PandoraTone.tick(realDelta);
        PandoraTone.render();
    } else {
        renderSceneTo(null);
    }
    // rabun karena lapar: bekas bayangan frame sebelumnya (hanya saat episode rabun berjalan)
    if (!invCharPreview && window.PandoraVitals && PandoraVitals.afterRender) PandoraVitals.afterRender(realDelta);
    FpsCounter.note(updatesDone - frameNow, performance.now() - updatesDone);
}
// Uji performa dari konsol: await pandoraBench(10) -> FPS rata-rata & waktu frame (p50/p95/terburuk) selama N detik.
// Bandingkan, misalnya: TerraPaint.perfOff = true (tanpa culling/LOD) lalu false, di posisi kamera yang sama.
window.pandoraBench = function (seconds = 10) {
    return new Promise(resolve => {
        const dts = [], start = performance.now(); let last = start;
        const tick = FpsCounter.tick;
        FpsCounter.tick = function (now) {
            dts.push(now - last); last = now;
            if (now - start >= seconds * 1000 && dts.length > 2) {
                FpsCounter.tick = tick;
                const s = dts.slice(1).sort((a, b) => a - b), pick = q => +s[Math.min(s.length - 1, Math.floor(s.length * q))].toFixed(2);
                const avg = s.reduce((a, b) => a + b, 0) / s.length;
                resolve({ fps: +(1000 / avg).toFixed(1), frames: s.length, p50ms: pick(0.5), p95ms: pick(0.95), worstMs: +s[s.length - 1].toFixed(2), preset: PandoraSettings.preset().label, fpsLimit: PandoraSettings.values.fpsLimit });
            }
            return tick.apply(this, arguments);
        };
    });
};

// Frame pertama setelah semua skrip selesai: di build, seluruh engine adalah satu berkas
requestAnimationFrame(animate);

// Synchronous & Reactive Viewport Resizing (Dedicated Viewport)
function updateViewportSize() {
    const container = document.getElementById('viewport-container');
    if (!renderer || !camera) return;
    const width = container ? container.clientWidth : window.innerWidth;
    const height = container ? container.clientHeight : window.innerHeight;
    if (width <= 0 || height <= 0) return;

    const currentSize = renderer.getSize(new THREE.Vector2());
    if (currentSize.x === width && currentSize.y === height) return;
    // Ukuran berubah (rotasi, layar penuh, jendela diperbesar): patuhi lagi anggaran piksel tingkat grafis
    const cap = PandoraSettings.maxPixelRatio(width, height);
    const dynamic = PandoraSettings.values.dynamicResolution;
    if (renderer.getPixelRatio() > cap + 0.001 || (!dynamic && Math.abs(renderer.getPixelRatio() - cap) > 0.001)) renderer.setPixelRatio(cap);

    if (camera.aspect !== width / height) {
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
    }
    renderer.setSize(width, height);
}
window.updateViewportSize = updateViewportSize;

window.addEventListener('resize', () => {
    updateViewportSize();
    setTimeout(updateViewportSize, 50);
});

// Listener khusus fullscreen change (Android Chrome / Safari iOS)
const onFullscreenChange = () => {
    updateViewportSize();
    requestAnimationFrame(updateViewportSize);
    setTimeout(updateViewportSize, 60);
    setTimeout(updateViewportSize, 200);
    setTimeout(updateViewportSize, 500);
};
document.addEventListener('fullscreenchange', onFullscreenChange);
document.addEventListener('webkitfullscreenchange', onFullscreenChange);

if (typeof ResizeObserver !== 'undefined') {
    const container = document.getElementById('viewport-container');
    if (container) {
        new ResizeObserver(() => {
            updateViewportSize();
        }).observe(container);
    }
}
