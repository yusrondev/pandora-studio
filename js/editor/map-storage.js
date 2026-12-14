/* =========================================================
   PANDORA EDITOR - MAP STORAGE & CUSTOM MODAL SYSTEM
   Menyimpan, memuat, menamai, dan mengedit map ke folder maps/
   ========================================================= */

// Current loaded map tracking
let currentActiveMapId = null;
let currentActiveMapName = null;
let cachedMapsList = [];

// --- 1. CUSTOM PANDORA MODAL & ALERT SYSTEM ---
const PandoraModal = {
    overlay: null,

    init() {
        if (this.overlay) return;

        // Container modal overlay
        const overlay = document.createElement('div');
        overlay.id = 'pandora-modal-overlay';
        overlay.className = 'pandora-modal-overlay';
        overlay.innerHTML = `
            <div class="pandora-modal-card" id="pandora-modal-card">
                <div class="pandora-modal-header">
                    <div class="pandora-modal-title" id="pandora-modal-title">
                        <svg class="modal-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                            <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
                            <polyline points="2 17 12 22 22 17"></polyline>
                            <polyline points="2 12 12 17 22 12"></polyline>
                        </svg>
                        <span id="pandora-modal-title-text">Pandora Editor</span>
                    </div>
                    <button class="pandora-modal-close" id="pandora-modal-btn-close" title="Tutup (Esc)">✕</button>
                </div>
                <div class="pandora-modal-body" id="pandora-modal-body"></div>
                <div class="pandora-modal-actions" id="pandora-modal-actions"></div>
            </div>
        `;
        document.body.appendChild(overlay);
        this.overlay = overlay;

        // Close on escape key
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.overlay.classList.contains('active')) {
                this.close();
            }
        });

        // Close button click
        document.getElementById('pandora-modal-btn-close').addEventListener('click', () => {
            this.close();
        });

        // Click outside card to close
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) {
                this.close();
            }
        });
    },

    close() {
        if (!this.overlay) return;
        this.overlay.classList.remove('active');
        if (this._onCancelCallback) {
            this._onCancelCallback();
            this._onCancelCallback = null;
        }
    },

    /**
     * Alert konfirmasi hapus / aksi penting
     */
    showConfirm({ title, message, subtext, confirmText = 'Lanjutkan', cancelText = 'Batal', isDanger = false, onConfirm, onCancel }) {
        this.init();
        const card = document.getElementById('pandora-modal-card');
        const titleText = document.getElementById('pandora-modal-title-text');
        const body = document.getElementById('pandora-modal-body');
        const actions = document.getElementById('pandora-modal-actions');

        card.className = `pandora-modal-card ${isDanger ? 'modal-danger' : ''}`;
        titleText.innerText = title || 'Konfirmasi Tindakan';

        body.innerHTML = `
            <p>${message || ''}</p>
            ${subtext ? `<div style="font-size:11px; opacity:0.75; margin-top:6px;">${subtext}</div>` : ''}
        `;

        actions.innerHTML = `
            <button class="btn-modal-cancel" id="btn-modal-cancel">${cancelText}</button>
            <button class="btn-modal-confirm ${isDanger ? 'btn-modal-danger' : ''}" id="btn-modal-confirm">
                ${isDanger ? `
                    <svg style="width:14px; height:14px;" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <polyline points="3 6 5 6 21 6"></polyline>
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                ` : `
                    <svg style="width:14px; height:14px;" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                `}
                ${confirmText}
            </button>
        `;

        this._onCancelCallback = onCancel;

        document.getElementById('btn-modal-cancel').onclick = () => {
            this._onCancelCallback = null;
            this.close();
            if (onCancel) onCancel();
        };

        document.getElementById('btn-modal-confirm').onclick = () => {
            this._onCancelCallback = null;
            this.close();
            if (onConfirm) onConfirm();
        };

        this.overlay.classList.add('active');
        document.getElementById('btn-modal-confirm').focus();
    },

    /**
     * Modal input nama / edit
     */
    showPrompt({ title, message, defaultValue = '', placeholder = 'Nama Map...', metaText = '', confirmText = 'Simpan', cancelText = 'Batal', onConfirm, onCancel }) {
        this.init();
        const card = document.getElementById('pandora-modal-card');
        const titleText = document.getElementById('pandora-modal-title-text');
        const body = document.getElementById('pandora-modal-body');
        const actions = document.getElementById('pandora-modal-actions');

        card.className = 'pandora-modal-card';
        titleText.innerText = title || 'Simpan Map';

        body.innerHTML = `
            <p>${message || 'Masukkan nama untuk map ini:'}</p>
            <div class="pandora-modal-input-group">
                <label class="pandora-modal-input-label">
                    <span>Nama Map</span>
                    <span style="font-size:10px; opacity:0.6;">Disimpan ke folder maps/</span>
                </label>
                <input type="text" id="pandora-modal-input-val" class="pandora-modal-input" placeholder="${placeholder}" value="${defaultValue.replace(/"/g, '&quot;')}" maxlength="60" autofocus>
            </div>
            ${metaText ? `<div class="pandora-modal-meta-box">${metaText}</div>` : ''}
        `;

        actions.innerHTML = `
            <button class="btn-modal-cancel" id="btn-modal-cancel">${cancelText}</button>
            <button class="btn-modal-confirm" id="btn-modal-confirm">
                <svg style="width:14px; height:14px;" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
                    <polyline points="17 21 17 13 7 13 7 21"></polyline>
                </svg>
                ${confirmText}
            </button>
        `;

        const inputEl = document.getElementById('pandora-modal-input-val');
        this._onCancelCallback = onCancel;

        const handleConfirm = () => {
            const val = inputEl.value.trim();
            if (!val) {
                inputEl.focus();
                inputEl.style.borderColor = '#ef4444';
                return;
            }
            this._onCancelCallback = null;
            this.close();
            if (onConfirm) onConfirm(val);
        };

        inputEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                handleConfirm();
            }
        });

        document.getElementById('btn-modal-cancel').onclick = () => {
            this._onCancelCallback = null;
            this.close();
            if (onCancel) onCancel();
        };

        document.getElementById('btn-modal-confirm').onclick = handleConfirm;

        this.overlay.classList.add('active');
        setTimeout(() => {
            inputEl.focus();
            inputEl.select();
        }, 50);
    }
};

// --- 2. TOAST NOTIFICATION SYSTEM (Disabled per user request) ---
const PandoraToast = {
    container: null,

    init() {
        // Disabled: all notifications removed
    },

    show(message, type = 'info', duration = 3200) {
        // Disabled: all notifications removed
    }
};

// --- 3. SERIALIZATION & DESERIALIZATION OF 3D MAP ---
// Entri lama yang filenya belum diimpor ulang ikut disimpan, supaya posisinya tidak hilang
function serializeImportedObjects() {
    const objects = (window.importedObjectsList || []).map(o => ({
        name: o.name,
        file: o.file || null,
        posX: Math.round(o.root.position.x * 100) / 100,
        posY: Math.round(o.root.position.y * 100) / 100,
        posZ: Math.round(o.root.position.z * 100) / 100,
        rotX: Math.round(o.root.rotation.x * 10000) / 10000,
        rotY: o.rotY || 0,
        rotZ: Math.round(o.root.rotation.z * 10000) / 10000,
        scale: o.scale || 1.0,
        hasCollision: !!o.hasCollision,
        ...(o.isSittable ? { isSittable: true } : {}),
        ...(o.isSittable && o.seatYawOffset ? { seatYawOffset: o.seatYawOffset } : {}),
        ...(o.isDraggable ? { isDraggable: true } : {})
    }));
    return objects.concat(window.PandoraImportedObjects ? PandoraImportedObjects.missing : []);
}

function serializeMapData(name, existingId = null) {
    // 1. Terrain data
    const posAttr = groundGeo.attributes.position;
    const colAttr = groundGeo.attributes.color;

    const terrainHeights = [];
    const terrainColors = [];

    // Cek apakah terrain ada perubahan elevasi dari 0
    let hasCustomHeight = false;
    for (let i = 0; i < posAttr.count; i++) {
        const y = posAttr.getY(i);
        if (Math.abs(y) > 0.001) hasCustomHeight = true;
        terrainHeights.push(Math.round(y * 1000) / 1000);
    }

    // Cek apakah warna terrain ada perubahan dari defaultBaseGrassColor
    for (let i = 0; i < colAttr.count; i++) {
        terrainColors.push(Math.round(colAttr.getX(i) * 1000) / 1000);
        terrainColors.push(Math.round(colAttr.getY(i) * 1000) / 1000);
        terrainColors.push(Math.round(colAttr.getZ(i) * 1000) / 1000);
    }

    // 2. Active Grass data (simpan hanya index yang aktif agar file ringan & cepat)
    const activeGrass = [];
    if (typeof maxGrassCapacity !== 'undefined' && typeof grassActiveStates !== 'undefined') {
        const colorArray = instancedGrassMesh ? instancedGrassMesh.geometry.attributes.instanceColor.array : null;
        for (let i = 0; i < maxGrassCapacity; i++) {
            if (grassActiveStates[i] === 1) {
                activeGrass.push({
                    i: i,
                    x: Math.round(grassCoordsX[i] * 100) / 100,
                    z: Math.round(grassCoordsZ[i] * 100) / 100,
                    s: Math.round(grassScalesArray[i] * 100) / 100,
                    r: Math.round(grassRotYArray[i] * 100) / 100,
                    c: colorArray ? [
                        Math.round(colorArray[i * 3] * 100) / 100,
                        Math.round(colorArray[i * 3 + 1] * 100) / 100,
                        Math.round(colorArray[i * 3 + 2] * 100) / 100
                    ] : null
                });
            }
        }
    }

    // 3. Trees data
    const trees = treesList.map(t => ({
        type: t.userData.typeCode,
        posX: Math.round(t.position.x * 100) / 100,
        posZ: Math.round(t.position.z * 100) / 100,
        rotY: Math.round(t.rotation.y * 100) / 100,
        trunkScaleY: t.userData.trunkGroup ? Math.round(t.userData.trunkGroup.scale.y * 100) / 100 : 1.0,
        trunkThickness: t.userData.trunkGroup ? (
            t.userData.isPine && t.userData.trunkGroup.scale.y > 0.001
                ? Math.round((t.userData.trunkGroup.scale.x / t.userData.trunkGroup.scale.y) * 100) / 100
                : Math.round(t.userData.trunkGroup.scale.x * 100) / 100
        ) : 1.0,
        branchCount: t.userData.branchCount || 3,
        curvature: t.userData.curvature !== undefined ? Math.round(t.userData.curvature * 100) / 100 : 0.5,
        leafCount: t.userData.leafMesh ? t.userData.leafMesh.count : 1200,
        seed: t.userData.seed
    }));

    // 4. Environment data
    const pickerPlaneColor = document.getElementById('picker-plane-color');
    const toggleGrid = document.getElementById('toggle-studio-grid');
    const selectSky = document.getElementById('select-sky-preset');
    const sliderAzim = document.getElementById('slider-azimuth');
    const sliderElev = document.getElementById('slider-elevation');
    const sliderWind = document.getElementById('slider-wind-speed');
    const sliderLeaf = document.getElementById('slider-leaf-fall');
    const sliderCanvasSize = document.getElementById('slider-canvas-size');
    const canvasSizeVal = sliderCanvasSize ? parseFloat(sliderCanvasSize.value) : ((typeof groundSize !== 'undefined') ? groundSize : 80);

    const env = {
        canvasSize: canvasSizeVal,
        planeColor: pickerPlaneColor ? pickerPlaneColor.value : '#cbb6b8',
        showGrid: toggleGrid ? toggleGrid.checked : true,
        skyPreset: selectSky ? selectSky.value : 'day',
rockTheme: typeof rockParams !== 'undefined' ? rockParams.currentTheme : undefined,
        sunAzimuth: sliderAzim ? parseFloat(sliderAzim.value) : 300,
        sunElevation: sliderElev ? parseFloat(sliderElev.value) : 45,
        windSpeed: sliderWind ? parseFloat(sliderWind.value) : 1.0,
        leafFall: sliderLeaf ? parseFloat(sliderLeaf.value) : 1.0,
        weather: window.PandoraWeather ? PandoraWeather.serialize() : { type: 'clear', intensity: 0.7 },
        clouds: window.PandoraClouds ? PandoraClouds.serialize() : { shape: 'cumulus', coverage: 0 },
        tone: window.PandoraTone ? PandoraTone.serialize() : null,
        fog: window.PandoraMapFog ? PandoraMapFog.serialize() : { mode: 'auto' }
    };

    return {
        id: existingId || null,
        name: name,
        environment: env,
        terrain: {
            heights: hasCustomHeight ? terrainHeights : null,
            colors: terrainColors
        },
        // Landscape Terra Paint: splat 9 layer, jejak roda, mask objek 3D, tanaman (null = belum dipakai)
        terra: window.TerraPaint ? TerraPaint.serialize() : null,
        // Forest Kit: komponen hutan realistis Forest Studio + gayanya (null = belum dipakai)
        forestKit: window.ForestKit ? ForestKit.serialize() : null,
        trees: trees,
        rockMoss: typeof getRockMossStrokes === 'function' ? getRockMossStrokes() : [],
        plateaus: PandoraPlateaus.serialize(),
        dirt: getDirtStrokes().slice(),
        roads: window.PandoraRoads ? PandoraRoads.serialize() : null,
        rocks: typeof rocksList !== 'undefined' ? rocksList.map(r => ({
            posX: r.position.x,
            posY: r.position.y,
            posZ: r.position.z,
            rotX: r.rotation.x,
            rotY: r.rotation.y,
            rotZ: r.rotation.z,
            scaleX: r.scale.x,
            scaleY: r.scale.y,
            scaleZ: r.scale.z,
            variant: r.userData ? r.userData.rockVariant : undefined
        })) : [],
        flowers: typeof flowersList !== 'undefined' ? flowersList.map(f => ({
            posX: f.posX !== undefined ? f.posX : (f.position ? f.position.x : 0),
            posY: f.posY !== undefined ? f.posY : (f.position ? f.position.y : 0),
            posZ: f.posZ !== undefined ? f.posZ : (f.position ? f.position.z : 0),
            rotY: f.rotY !== undefined ? f.rotY : (f.rotation ? f.rotation.y : 0),
            flowerType: f.flowerType || (f.userData ? f.userData.flowerType : 'spawn_flower_stem'),
            scaleBase: f.scaleBase !== undefined ? f.scaleBase : (f.userData ? f.userData.scaleBase : 1.0),
            seed: f.seed !== undefined ? f.seed : (f.userData ? f.userData.seed : 0)
        })) : [],
        ferns: typeof fernsList !== 'undefined' ? fernsList.map(f => ({
            posX: f.position.x,
            posY: f.position.y,
            posZ: f.position.z,
            rotX: f.rotation.x,
            rotY: f.rotation.y,
            rotZ: f.rotation.z,
            scaleX: f.scale.x,
            scaleY: f.scale.y,
            scaleZ: f.scale.z,
            scaleBase: f.userData ? f.userData.scaleBase : 1.0,
            fernType: f.userData ? f.userData.fernType : 'spawn_fern_clump',
            variantIndex: f.userData ? f.userData.variantIndex : 0
        })) : [],
        bushes: typeof exportBushesData === 'function' ? exportBushesData() : [],
        waterPlants: window.PandoraWaterPlants ? PandoraWaterPlants.serialize() : [],
        butterflies: typeof butterfliesList !== 'undefined' ? butterfliesList.map(b => ({
            centerX: b.centerX,
            centerZ: b.centerZ,
            hoverHeight: b.hoverHeight,
            radiusX: b.radiusX,
            radiusZ: b.radiusZ,
            flightSpeed: b.flightSpeed,
            phase: b.phase,
            flapSpeed: b.flapSpeed,
            type: b.type,
            theme: b.theme
        })) : [],
        foxes: (typeof spawnedFoxesList !== 'undefined') ? spawnedFoxesList.map(f => ({
            species: f.species,
            pose: f.pose,
            posX: Math.round(f.root.position.x * 100) / 100,
            posZ: Math.round(f.root.position.z * 100) / 100,
            rotY: Math.round(f.root.rotation.y * 100) / 100,
            scale: f.scaleMultiplier || 1.0,
            isBoss: !!f.isBoss,
            name: f.name,
            maxHealth: f.maxHealth,
            damagePerHit: f.damagePerHit,
            aiMode: f.aiMode,
            detectionRadius: f.detectionRadius,
            deathMode: f.deathMode || 'fade',
            deathLine: f.deathLine || '',
            deathFrom: f.deathFrom || 0,
            deathTo: f.deathTo === undefined ? -1 : f.deathTo
        })) : [],
        itemBoxes: (typeof itemBoxManagerInstance !== 'undefined' && itemBoxManagerInstance.boxes) ? itemBoxManagerInstance.boxes.filter(b => !b.isDrop).map(b => ({
            x: Math.round(b.baseX * 100) / 100,
            z: Math.round(b.baseZ * 100) / 100,
            type: b.type
        })) : [],
        playerSpawn: (typeof PlayerSpawnManager !== 'undefined') ? PlayerSpawnManager.serialize() : null,
        importedObjects: serializeImportedObjects(),
        water: {
            level: typeof getWaterCurrentLevel === 'function' ? getWaterCurrentLevel() : 0.02,
            mask: (typeof hasWaterDrawn === 'function' && hasWaterDrawn() && typeof waterCanvas !== 'undefined') ? waterCanvas.toDataURL('image/png') : null,
            waveAmp: (typeof waterMat !== 'undefined' && waterMat && waterMat.uniforms && waterMat.uniforms.uAmp) ? waterMat.uniforms.uAmp.value : 0.70,
            waveSpeed: (typeof waterMat !== 'undefined' && waterMat && waterMat.uniforms && waterMat.uniforms.uSpeed) ? waterMat.uniforms.uSpeed.value : 1.00,
            waveChop: (typeof waterMat !== 'undefined' && waterMat && waterMat.uniforms && waterMat.uniforms.uChop) ? waterMat.uniforms.uChop.value : 0.80,
            outerOcean: (typeof isOuterOceanEnabled !== 'undefined') ? isOuterOceanEnabled : true,
            style: (typeof getWaterStyle === 'function') ? getWaterStyle() : 'classic'
        },
        fog: typeof exportFogData === 'function' ? exportFogData() : null,
        activeGrass: activeGrass,
        portals: (typeof PortalManager !== 'undefined') ? PortalManager.serialize() : [],
        triggers: (typeof TriggerManager !== 'undefined') ? TriggerManager.serialize() : [],
        character: (document.getElementById('select-player-hero-folder') || {}).value || null,
        playableCharacters: (window.PandoraMapCharacters && typeof window.PandoraMapCharacters.getSelected === 'function')
            ? window.PandoraMapCharacters.getSelected()
            : ((document.getElementById('select-player-hero-folder') || {}).value ? [(document.getElementById('select-player-hero-folder') || {}).value] : []),
        cinematic: (typeof CinematicManager !== 'undefined' && CinematicManager.scenes && CinematicManager.scenes.length > 0) ? {
            activeSceneIndex: CinematicManager.activeSceneIndex,
            scenes: (typeof CinematicManager.saveCurrentSceneState === 'function' && CinematicManager.saveCurrentSceneState(), JSON.parse(JSON.stringify(CinematicManager.scenes)))
        } : null,
        meta: {
            treeCount: trees.length,
            rockCount: typeof rocksList !== 'undefined' ? rocksList.length : 0,
            flowerCount: typeof flowersList !== 'undefined' ? flowersList.length : 0,
            fernCount: typeof fernsList !== 'undefined' ? fernsList.length : 0,
            bushCount: typeof bushesList !== 'undefined' ? bushesList.length : 0,
            butterflyCount: typeof butterfliesList !== 'undefined' ? butterfliesList.length : 0,
            waterPlantCount: window.PandoraWaterPlants ? PandoraWaterPlants.count() : 0,
            foxCount: typeof spawnedFoxesList !== 'undefined' ? spawnedFoxesList.length : 0,
            grassCount: activeGrass.length,
            version: '1.0'
        }
    };
}

// Bayangan statis dipanggang saat map disimpan dan ikut tersimpan di JSON (js/core/baked-shadow.js), jadi
// Play Demo dan game hasil Generate tinggal memuatnya tanpa menghitung bayangan lagi
async function attachBakedShadow(mapData) {
    if (!window.PandoraBakedShadow) return;
    let dialog = null;
    try {
        const record = await PandoraBakedShadow.bakeForSave(mapData, (f) => {
            if (!dialog && typeof ProjectPanel !== 'undefined' && ProjectPanel.showProgressDialog) dialog = ProjectPanel.showProgressDialog('Memanggang Bayangan');
            if (dialog) dialog.update(f, 'Menghitung bayangan statis per petak map');
        });
        if (record) mapData.bakedShadow = record;
    } catch (err) {
        console.warn('[MapStorage] Bayangan panggang gagal, map tetap disimpan tanpa data bake:', err);
    } finally {
        if (dialog) dialog.close();
    }
}

// --- 4. BACKEND API CLIENT WITH LOCALSTORAGE SYNC FALLBACK ---
const MapStorageAPI = {
    isFileProtocol() {
        return typeof window !== 'undefined' && window.location && window.location.protocol === 'file:';
    },

    async fetchMapsList() {
        if (!this.isFileProtocol()) {
            try {
                const resp = await fetch('api/maps.php', { cache: 'no-cache' });
                if (resp.ok) {
                    const json = await resp.json();
                    if (json && json.success && Array.isArray(json.maps)) {
                        cachedMapsList = json.maps;
                        return json.maps;
                    }
                }
            } catch (e) {
                console.warn('API maps.php tidak dapat dijangkau via HTTP, beralih ke local storage fallback.', e);
            }
        }

        // Fallback LocalStorage (atau saat dibuka via file:///)
        try {
            const raw = localStorage.getItem('pandora_maps_store');
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    cachedMapsList = parsed;
                    return parsed;
                }
            }
        } catch (err) {
            console.error('Gagal membaca localStorage fallback:', err);
        }

        return [];
    },

    async fetchMapDetail(id) {
        if (!this.isFileProtocol()) {
            try {
                const resp = await fetch(`api/maps.php?id=${encodeURIComponent(id)}`, { cache: 'no-cache' });
                if (resp.ok) {
                    const json = await resp.json();
                    if (json && json.success && json.map) {
                        return json.map;
                    }
                }
            } catch (e) {
                console.warn('Fetch map detail via API gagal, mencari di local storage fallback:', e);
            }
        }

        // Fallback LocalStorage
        try {
            const raw = localStorage.getItem('pandora_maps_store');
            if (raw) {
                const list = JSON.parse(raw);
                const found = list.find(m => m.id === id);
                if (found) return found;
            }
        } catch (err) {}

        return null;
    },

    async saveMap(mapData) {
        let savedApi = false;
        let responseJson = null;

        if (!this.isFileProtocol()) {
            try {
                const resp = await fetch('api/maps.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(mapData)
                });
                if (resp.ok) {
                    responseJson = await resp.json();
                    if (responseJson && responseJson.success) {
                        savedApi = true;
                        mapData.id = responseJson.id;
                        mapData.filename = responseJson.filename;
                    }
                }
            } catch (e) {
                console.warn('Simpan via API gagal, menyimpan ke local storage fallback:', e);
            }
        }

        // Sudah tersimpan di disk: stage terlalu besar untuk localStorage (batas sekitar 5 MB),
        // dan salinan lama di browser dihapus agar tidak menimpa versi disk saat API tidak terjangkau
        if (savedApi) {
            try {
                const raw = localStorage.getItem('pandora_maps_store');
                if (raw) {
                    const list = JSON.parse(raw);
                    const kept = list.filter(m => m.id !== mapData.id);
                    if (kept.length !== list.length) localStorage.setItem('pandora_maps_store', JSON.stringify(kept));
                }
            } catch (err) {
                console.warn('Gagal membersihkan salinan map di localStorage:', err);
            }
            return { success: true, savedToDisk: true, map: mapData, message: responseJson.message };
        }

        // Fallback LocalStorage (atau saat dibuka via file:///)
        try {
            const raw = localStorage.getItem('pandora_maps_store') || '[]';
            let list = JSON.parse(raw);
            if (!mapData.id) {
                mapData.id = 'map-' + Date.now();
            }
            const existingIdx = list.findIndex(m => m.id === mapData.id);
            if (existingIdx >= 0) {
                list[existingIdx] = mapData;
            } else {
                list.unshift(mapData);
            }
            localStorage.setItem('pandora_maps_store', JSON.stringify(list));
        } catch (err) {
            console.error('Gagal menulis ke localStorage:', err);
            return {
                success: false,
                savedToDisk: false,
                map: mapData,
                message: `Map '${mapData.name}' TIDAK tersimpan: server tidak terjangkau dan map terlalu besar untuk browser.`
            };
        }

        return {
            success: true,
            savedToDisk: false,
            map: mapData,
            message: `Map '${mapData.name}' tersimpan di browser!`
        };
    },

    async deleteMap(id) {
        let deletedApi = false;
        if (!this.isFileProtocol()) {
            try {
                const resp = await fetch(`api/maps.php?id=${encodeURIComponent(id)}`, {
                    method: 'DELETE'
                });
                if (resp.ok) {
                    const res = await resp.json();
                    if (res && res.success) deletedApi = true;
                }
            } catch (e) {
                console.warn('Hapus via API gagal, menghapus dari local storage fallback:', e);
            }
        }

        // Sync hapus dari LocalStorage
        try {
            const raw = localStorage.getItem('pandora_maps_store');
            if (raw) {
                let list = JSON.parse(raw);
                list = list.filter(m => m.id !== id);
                localStorage.setItem('pandora_maps_store', JSON.stringify(list));
            }
        } catch (err) {}

        return { success: true, deletedFromDisk: deletedApi };
    }
};

// --- 5. UI CONTROLLER & EVENT BINDINGS ---
const MapManagerUI = {
    selectEl: null,
    btnSave: null,
    btnEdit: null,
    btnDelete: null,
    badgeCount: null,

    async init() {
        this.selectEl = document.getElementById('select-saved-maps');
        this.btnSave = document.getElementById('btn-save-map');
        this.btnEdit = document.getElementById('btn-edit-map');
        this.btnDelete = document.getElementById('btn-delete-map');
        this.badgeCount = document.getElementById('map-badge-count');

        if (!this.selectEl || !this.btnSave) return;

        this.bindEvents();
        await this.refreshList();
    },

    async refreshList(selectedIdToKeep = null) {
        const maps = await MapStorageAPI.fetchMapsList();
        cachedMapsList = maps;

        if (this.badgeCount) {
            this.badgeCount.innerText = maps.length;
        }

        // Kosongkan dan render opsi
        this.selectEl.innerHTML = '';

        const defaultOption = document.createElement('option');
        defaultOption.value = '';
        defaultOption.innerText = maps.length === 0 ? '-- Belum Ada Map --' : '-- Pilih Map Tersimpan --';
        this.selectEl.appendChild(defaultOption);

        maps.forEach(m => {
            const opt = document.createElement('option');
            opt.value = m.id;
            const treeTxt = m.treeCount !== undefined ? ` (${m.treeCount} pohon)` : '';
            opt.innerText = `${m.name}${treeTxt}`;
            if (selectedIdToKeep && m.id === selectedIdToKeep) {
                opt.selected = true;
            }
            this.selectEl.appendChild(opt);
        });

        if (selectedIdToKeep) {
            this.selectEl.value = selectedIdToKeep;
            this.updateActionButtons(true);
        } else if (currentActiveMapId) {
            this.selectEl.value = currentActiveMapId;
            this.updateActionButtons(true);
        } else {
            this.updateActionButtons(false);
        }
    },

    updateActionButtons(hasSelection) {
        if (this.btnEdit) this.btnEdit.disabled = !hasSelection;
        if (this.btnDelete) this.btnDelete.disabled = false;
    },

    bindEvents() {
        // Change selection
        this.selectEl.addEventListener('change', async (e) => {
            const mapId = e.target.value;
            if (!mapId) {
                this.updateActionButtons(false);
                return;
            }
            this.updateActionButtons(true);
            await this.handleLoadMap(mapId);
        });

        // Click Save button
        this.btnSave.addEventListener('click', () => {
            this.handleSaveClick();
        });

        // Click Edit button
        if (this.btnEdit) {
            this.btnEdit.addEventListener('click', () => {
                if (!currentActiveMapId) return;
                this.handleEditClick();
            });
        }

        // Tombol hapus membuka pengelola map: pilih & hapus map mana pun tanpa memuatnya dulu
        if (this.btnDelete) {
            this.btnDelete.title = 'Kelola Map: buka atau hapus map tanpa memuatnya dulu';
            this.btnDelete.addEventListener('click', () => MapManagerDialog.open());
        }
    },

    async handleLoadMap(mapId) {
        const dialog = ProjectPanel.showProgressDialog('Membuka Stage');
        dialog.update(0.05, 'Membaca data stage');
        const nextPaint = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
        let mapDetail = null;
        try {
            await nextPaint();
            mapDetail = await MapStorageAPI.fetchMapDetail(mapId);
            if (!mapDetail) {
                PandoraToast.show('Gagal memuat data map.', 'danger');
                return;
            }

            // Terapkan ke scene 3D
            dialog.update(0.2, 'Membangun scene');
            await nextPaint();
            applyMapDataToScene(mapDetail);
            await this.waitForStageContent(dialog);
        } finally {
            dialog.close();
        }
        if (!mapDetail) return;
        currentActiveMapId = mapDetail.id;
        currentActiveMapName = mapDetail.name;

        // Update tombol simpan teks status jika sedang mengedit
        const txtSave = document.getElementById('txt-save-map');
        if (txtSave) txtSave.innerText = 'Simpan';

        PandoraToast.show(`Map '${mapDetail.name}' berhasil dimuat ke editor!`, 'success');
    },

    // Objek impor dan model karakter dimuat di latar setelah data stage diterapkan
    async waitForStageContent(dialog) {
        const deadline = performance.now() + STAGE_READY_TIMEOUT_MS;
        const objects = window.PandoraImportedObjects;
        while (performance.now() < deadline) {
            const total = objects.pending > 0 ? objects.total : 0;
            if (total > 0) {
                const done = total - objects.pending;
                dialog.update(0.3 + 0.6 * done / total, `Memuat objek 3D (${done + 1}/${total}): ${objects.currentName}`);
            } else {
                const waiting = spawnedFoxesList.filter(fox => !(fox.model && fox.model.mixer)).length;
                if (waiting === 0) return;
                dialog.update(0.92, 'Menyiapkan karakter');
            }
            await new Promise(resolve => setTimeout(resolve, 80));
        }
    },

    handleSaveClick() {
        const defaultName = currentActiveMapName || `Map Cantik ${cachedMapsList.length + 1}`;
        const treeCount = treesList ? treesList.length : 0;
        const metaInfo = `<span>Pohon di Scene: <b>${treeCount}</b></span><span>Format: JSON</span>`;

        PandoraModal.showPrompt({
            title: currentActiveMapId ? 'Simpan / Perbarui Map' : 'Simpan Map Baru',
            message: currentActiveMapId
                ? `Perbarui file map saat ini atau ganti namanya:`
                : 'Beri nama map ini untuk disimpan ke dalam project folder <code>maps/</code>:',
            defaultValue: defaultName,
            placeholder: 'Contoh: Lembah Senja Monstadt',
            metaText: metaInfo,
            confirmText: currentActiveMapId ? 'Perbarui Map' : 'Simpan Map',
            onConfirm: async (mapName) => {
                const mapData = serializeMapData(mapName, currentActiveMapId);
                await attachBakedShadow(mapData);
                const result = await MapStorageAPI.saveMap(mapData);

                if (result.success) {
                    currentActiveMapId = result.map.id;
                    currentActiveMapName = result.map.name;
                    await this.refreshList(currentActiveMapId);
                    PandoraToast.show(result.message || `Map '${result.map.name}' berhasil disimpan!`, 'success');
                } else {
                    PandoraToast.show(result.message || 'Gagal menyimpan map.', 'danger');
                }
            }
        });
    },

    handleEditClick() {
        if (!currentActiveMapId) return;

        const currentName = currentActiveMapName || '';
        const treeCount = treesList ? treesList.length : 0;
        const metaInfo = `<span>ID: <code>${currentActiveMapId}</code></span><span>Pohon: <b>${treeCount}</b></span>`;

        PandoraModal.showPrompt({
            title: 'Edit & Perbarui Map',
            message: `Ubah nama map atau perbarui file <code>maps/${currentActiveMapId}.json</code> dengan hasil perubahan terbaru:`,
            defaultValue: currentName,
            placeholder: 'Nama Map...',
            metaText: metaInfo,
            confirmText: 'Perbarui Map',
            onConfirm: async (newName) => {
                const mapData = serializeMapData(newName, currentActiveMapId);
                await attachBakedShadow(mapData);
                const result = await MapStorageAPI.saveMap(mapData);

                if (result.success) {
                    currentActiveMapName = newName;
                    await this.refreshList(currentActiveMapId);
                    PandoraToast.show(`Map '${newName}' berhasil diperbarui!`, 'success');
                } else {
                    PandoraToast.show('Gagal memperbarui map.', 'danger');
                }
            }
        });
    }
};

// --- 6. PENGELOLA MAP: daftar semua map dengan preview, buka atau hapus (satu / banyak) ---
const MapManagerDialog = {
    root: null,
    maps: [],
    selected: new Set(),
    query: '',
    busy: false,
    previewQueue: [],
    previewRunning: false,
    observer: null,

    escape(text) {
        return String(text == null ? '' : text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    startStageId() {
        return (typeof ProjectPanel !== 'undefined' && ProjectPanel.project) ? ProjectPanel.project.startStageId : '';
    },

    build() {
        const root = document.createElement('div');
        root.className = 'map-mgr-overlay';
        root.innerHTML = `
            <div class="map-mgr-card" role="dialog" aria-label="Kelola Map">
                <div class="map-mgr-head">
                    <div class="map-mgr-title">Kelola Map <span class="map-mgr-count"></span></div>
                    <input class="map-mgr-search" type="search" placeholder="Cari map..." aria-label="Cari map">
                    <button class="map-mgr-close" type="button" title="Tutup (Esc)">&times;</button>
                </div>
                <div class="map-mgr-list"></div>
                <div class="map-mgr-foot">
                    <label class="map-mgr-all"><input type="checkbox"> Pilih semua</label>
                    <span class="map-mgr-hint">Preview dibuat dari data map, tanpa memuat map ke editor.</span>
                    <button class="map-mgr-delete-sel" type="button" disabled>Hapus terpilih</button>
                </div>
            </div>`;
        root.addEventListener('mousedown', e => { if (e.target === root) this.close(); });
        root.querySelector('.map-mgr-close').onclick = () => this.close();
        root.querySelector('.map-mgr-search').addEventListener('input', e => {
            this.query = e.target.value.trim().toLowerCase();
            this.renderList();
        });
        root.querySelector('.map-mgr-all input').addEventListener('change', e => {
            this.visibleMaps().forEach(m => e.target.checked ? this.selected.add(m.id) : this.selected.delete(m.id));
            this.renderList();
        });
        root.querySelector('.map-mgr-delete-sel').onclick = () => this.confirmDelete([...this.selected]);
        this.onKey = e => {
            if (e.key === 'Escape' && this.root && this.root.classList.contains('active') && !document.querySelector('.pandora-modal-overlay.active')) this.close();
        };
        document.addEventListener('keydown', this.onKey);
        document.body.appendChild(root);
        this.root = root;
        this.observer = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                if (!entry.isIntersecting) return;
                this.observer.unobserve(entry.target);
                this.queuePreview(entry.target.dataset.id);
            });
        }, { root: root.querySelector('.map-mgr-list'), rootMargin: '120px' });
    },

    async open() {
        if (!this.root) this.build();
        this.selected.clear();
        this.query = '';
        this.root.querySelector('.map-mgr-search').value = '';
        this.root.classList.add('active');
        this.root.querySelector('.map-mgr-list').innerHTML = '<div class="map-mgr-empty">Memuat daftar map...</div>';
        this.maps = await MapStorageAPI.fetchMapsList();
        this.renderList();
        this.root.querySelector('.map-mgr-search').focus();
    },

    close() {
        if (this.root) this.root.classList.remove('active');
        this.previewQueue.length = 0;
    },

    visibleMaps() {
        if (!this.query) return this.maps;
        return this.maps.filter(m => (m.name || '').toLowerCase().includes(this.query) || m.id.toLowerCase().includes(this.query));
    },

    renderList() {
        const list = this.root.querySelector('.map-mgr-list');
        const maps = this.visibleMaps();
        const activeId = typeof currentActiveMapId !== 'undefined' ? currentActiveMapId : null;
        const startId = this.startStageId();
        this.root.querySelector('.map-mgr-count').textContent = `(${this.maps.length})`;
        this.observer.disconnect();
        this.selected.forEach(id => { if (!this.maps.some(m => m.id === id)) this.selected.delete(id); });

        if (!maps.length) {
            list.innerHTML = `<div class="map-mgr-empty">${this.maps.length ? 'Tidak ada map yang cocok.' : 'Belum ada map tersimpan.'}</div>`;
        } else {
            list.innerHTML = maps.map(m => {
                const date = m.updatedAt ? new Date(m.updatedAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
                const size = m.fileSize ? (m.fileSize / 1048576).toFixed(1) + ' MB' : '';
                const facts = [date, size, m.treeCount ? m.treeCount + ' pohon' : '', m.portalCount ? m.portalCount + ' portal' : ''].filter(Boolean).join(' · ');
                const badges = (m.id === activeId ? '<span class="map-mgr-badge is-open">Sedang dibuka</span>' : '')
                    + (m.id === startId ? '<span class="map-mgr-badge is-start">Stage awal</span>' : '');
                return `
                    <div class="map-mgr-row${this.selected.has(m.id) ? ' is-selected' : ''}" data-id="${this.escape(m.id)}">
                        <input type="checkbox" class="map-mgr-check" ${this.selected.has(m.id) ? 'checked' : ''} aria-label="Pilih ${this.escape(m.name)}">
                        <div class="map-mgr-thumb" data-id="${this.escape(m.id)}"></div>
                        <div class="map-mgr-info">
                            <div class="map-mgr-name">${this.escape(m.name || m.id)} ${badges}</div>
                            <div class="map-mgr-meta">${this.escape(m.id)}.json${facts ? ' · ' + this.escape(facts) : ''}</div>
                        </div>
                        <button type="button" class="map-mgr-shot" ${m.id === activeId ? '' : 'disabled'} title="${m.id === activeId ? 'Jadikan sudut kamera editor saat ini sebagai gambar preview map (layar Pilih Map)' : 'Buka map ini dulu untuk mengambil screenshot preview'}">${m.previewImage ? 'Ganti Preview' : 'Ambil Preview'}</button>
                        ${m.previewImage ? '<button type="button" class="map-mgr-unshot" title="Hapus screenshot, kembali ke peta otomatis">✕</button>' : ''}
                        <button type="button" class="map-mgr-open" ${m.id === activeId ? 'disabled' : ''}>Buka</button>
                        <button type="button" class="map-mgr-del" title="Hapus map ini">Hapus</button>
                    </div>`;
            }).join('');
            list.querySelectorAll('.map-mgr-row').forEach(row => {
                const id = row.dataset.id;
                row.querySelector('.map-mgr-check').addEventListener('change', e => {
                    e.target.checked ? this.selected.add(id) : this.selected.delete(id);
                    row.classList.toggle('is-selected', e.target.checked);
                    this.updateFooter();
                });
                row.querySelector('.map-mgr-open').onclick = () => this.openMap(id);
                row.querySelector('.map-mgr-del').onclick = () => this.confirmDelete([id]);
                row.querySelector('.map-mgr-shot').onclick = () => this.capturePreview(id);
                const unshot = row.querySelector('.map-mgr-unshot');
                if (unshot) unshot.onclick = () => this.removePreview(id);
                const thumb = row.querySelector('.map-mgr-thumb');
                const own = (this.maps.find(x => x.id === id) || {}).previewImage;
                if (own) { thumb.style.backgroundImage = `url("${own}")`; thumb.classList.add('is-shot'); return; }
                const ready = window.PandoraMapPreview && PandoraMapPreview.peek(id);
                if (ready) this.fillThumb(thumb, ready);
                else if (window.PandoraMapPreview) this.observer.observe(thumb);
            });
        }
        this.updateFooter();
    },

    updateFooter() {
        const n = this.selected.size;
        const btn = this.root.querySelector('.map-mgr-delete-sel');
        btn.disabled = n === 0 || this.busy;
        btn.textContent = n ? `Hapus terpilih (${n})` : 'Hapus terpilih';
        const visible = this.visibleMaps();
        const all = this.root.querySelector('.map-mgr-all input');
        all.checked = visible.length > 0 && visible.every(m => this.selected.has(m.id));
    },

    fillThumb(el, preview) {
        if (!el) return;
        el.classList.toggle('is-missing', !preview);
        el.style.backgroundImage = preview ? `url("${preview.url}")` : '';
    },

    // Preview dibuat satu per satu: tiap map bisa berukuran puluhan MB, jangan diunduh bersamaan
    queuePreview(id) {
        this.previewQueue.push(id);
        if (this.previewRunning) return;
        this.previewRunning = true;
        (async () => {
            while (this.previewQueue.length) {
                const next = this.previewQueue.shift();
                const preview = await PandoraMapPreview.get(next);
                if (this.root) this.fillThumb(this.root.querySelector(`.map-mgr-thumb[data-id="${CSS.escape(next)}"]`), preview);
            }
            this.previewRunning = false;
        })();
    },

    // Screenshot HD (1920x1080, 16:9) sudut kamera editor saat ini -> preview map di layar Pilih Map.
    // Semua collision, player spawn, grid, kursor kuas & gizmo editor disembunyikan sementara agar hasil bersih.
    async capturePreview(id) {
        if (typeof renderer === 'undefined' || typeof scene === 'undefined' || typeof camera === 'undefined') return;
        let url = '';
        const hidden = [];
        const hideObj = (obj) => {
            if (!obj || !obj.visible) return;
            hidden.push([obj, obj.visible]);
            obj.visible = false;
        };
        const prevSize = renderer.getSize(new THREE.Vector2());
        const prevPixelRatio = renderer.getPixelRatio();
        const prevAspect = camera.aspect;
        const mbU = (window.PandoraMotionBlur && PandoraMotionBlur.uniforms && PandoraMotionBlur.uniforms.uMbStrength) || null;
        const prevMb = mbU ? mbU.value : null;
        const renderFrame = () => {
            if (typeof renderWaterDepthPass === 'function') renderWaterDepthPass(renderer, scene, camera);
            if (typeof PandoraPostFX !== 'undefined' && PandoraPostFX.enabled && PandoraPostFX.enabled()) {
                PandoraPostFX.render();
            } else if (window.PandoraTone && PandoraTone.active && PandoraTone.active()) {
                PandoraTone.render();
            } else if (typeof window.renderSceneTo === 'function') {
                window.renderSceneTo(null);
            } else {
                renderer.render(scene, camera);
            }
        };
        try {
            // 1. Sembunyikan Karakter, Player Spawn, semua Collision, dan seluruh gizmo/helper editor
            if (window.TerraPaint && typeof TerraPaint.setPreviewClean === 'function') TerraPaint.setPreviewClean(true);
            if (typeof wolfCharacter !== 'undefined' && wolfCharacter && wolfCharacter.root) hideObj(wolfCharacter.root);
            const foxes = (typeof spawnedFoxesList !== 'undefined' && Array.isArray(spawnedFoxesList))
                ? spawnedFoxesList
                : (Array.isArray(window.spawnedFoxesList) ? window.spawnedFoxesList : null);
            if (foxes) foxes.forEach(f => { if (f && f.root) hideObj(f.root); if (f && f.ai && f.ai.ringGroup) hideObj(f.ai.ringGroup); });
            if (typeof FoxAIManager !== 'undefined' && Array.isArray(FoxAIManager.agents)) {
                FoxAIManager.agents.forEach(a => {
                    if (a && a.model && a.model.root) hideObj(a.model.root);
                    if (a && a.ringGroup) hideObj(a.ringGroup);
                });
            }
            if (window.PandoraUltimate && Array.isArray(PandoraUltimate.bunshins)) {
                PandoraUltimate.bunshins.forEach(b => { if (b && (b.root || (b.model && b.model.root))) hideObj(b.root || b.model.root); });
            }
            if (window.PandoraRemotePlayers && PandoraRemotePlayers.players) {
                const rpList = PandoraRemotePlayers.players instanceof Map
                    ? Array.from(PandoraRemotePlayers.players.values())
                    : Object.values(PandoraRemotePlayers.players);
                rpList.forEach(p => { if (p && p.model && p.model.root) hideObj(p.model.root); });
            }
            if (typeof PlayerSpawnManager !== 'undefined' && PlayerSpawnManager.markerGroup) hideObj(PlayerSpawnManager.markerGroup);
            if (typeof studioGrid !== 'undefined' && studioGrid) hideObj(studioGrid);
            if (typeof brushReticleGroup !== 'undefined' && brushReticleGroup) hideObj(brushReticleGroup);
            if (typeof SelectionOutlineManager !== 'undefined' && SelectionOutlineManager.group) hideObj(SelectionOutlineManager.group);
            if (typeof TriggerManager !== 'undefined' && TriggerManager.group) hideObj(TriggerManager.group);
            if (typeof CinematicManager !== 'undefined' && CinematicManager.pathGroup) hideObj(CinematicManager.pathGroup);
            if (window.TerrainShapeTool && TerrainShapeTool.preview) hideObj(TerrainShapeTool.preview);
            if (window.glbImporterInstance) {
                const gi = window.glbImporterInstance;
                if (gi.boxHelpers) gi.boxHelpers.forEach(h => hideObj(h));
                if (gi.seatHelper) hideObj(gi.seatHelper);
                if (gi.transformControl) hideObj(gi.transformControl);
            }
            const helperTypeRe = /^(BoxHelper|Box3Helper|GridHelper|AxesHelper|ArrowHelper|CameraHelper|DirectionalLightHelper|PointLightHelper|SpotLightHelper|HemisphereLightHelper|SkeletonHelper|PlaneHelper)$/;
            const editorNameRe = /^(PlayerSpawnMarker|TerraCollisionLines|SelectionOutlineGizmo|SeatPreviewHelper|CinematicTriggerGroup|CinematicPathGroup|BoneDotsGroup|HitboxVisualGroup|HurtboxVisualGroup|BoneHighlightMarker|HeroCharacterRoot)$/;
            scene.traverse(obj => {
                if (!obj.visible) return;
                const ud = obj.userData || {};
                if (obj.isTransformControls ||
                    ud.isHeroCharacter || ud.isEnemyCharacter || ud.isClothCape ||
                    ud.isPlayerSpawnMarker || ud.editorOnly || ud.isCollisionHelper || ud.isCollisionVisual ||
                    (obj.type && helperTypeRe.test(obj.type)) ||
                    (obj.name && (editorNameRe.test(obj.name) || /^EnemyCharacterRoot_/.test(obj.name)))) {
                    hideObj(obj);
                }
            });

            // 2. Render HD 1920x1080 (16:9) penuh lewat pipeline visual utama (PostFX + Tone Grading)
            const gl = renderer.getContext();
            const maxTex = (gl && gl.getParameter) ? (gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096) : 4096;
            const outW = Math.min(1920, maxTex);
            const outH = Math.round(outW * 9 / 16);
            if (mbU) mbU.value = 0;
            if (window.PandoraMotionBlur && PandoraMotionBlur.reset) PandoraMotionBlur.reset();
            renderer.setPixelRatio(1);
            renderer.setSize(outW, outH, false);
            camera.aspect = outW / outH;
            camera.updateProjectionMatrix();
            camera.updateMatrixWorld();
            if (window.TerraPaint && typeof TerraPaint.refreshFrustum === 'function') TerraPaint.refreshFrustum();
            if (renderer.shadowMap && renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
            renderFrame();

            const out = document.createElement('canvas');
            out.width = outW;
            out.height = outH;
            const ctx = out.getContext('2d');
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(renderer.domElement, 0, 0, outW, outH);
            url = out.toDataURL('image/jpeg', 0.94);
        } catch (err) {
            PandoraToast.show('Gagal mengambil screenshot: ' + err.message, 'danger');
            return;
        } finally {
            for (let i = hidden.length - 1; i >= 0; i--) hidden[i][0].visible = hidden[i][1];
            if (window.TerraPaint && typeof TerraPaint.setPreviewClean === 'function') TerraPaint.setPreviewClean(false);
            if (mbU && prevMb !== null) mbU.value = prevMb;
            renderer.setPixelRatio(prevPixelRatio);
            renderer.setSize(prevSize.x, prevSize.y, false);
            camera.aspect = prevAspect;
            camera.updateProjectionMatrix();
            camera.updateMatrixWorld();
            if (window.TerraPaint && typeof TerraPaint.refreshFrustum === 'function') TerraPaint.refreshFrustum();
            try { renderFrame(); } catch (_) {}
        }
        try {
            const res = await fetch('api/map-preview.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, image: url }) });
            const json = await res.json();
            if (!json.success) throw new Error(json.error || 'Gagal menyimpan');
            const m = this.maps.find(x => x.id === id);
            if (m) m.previewImage = json.previewImage;
            PandoraToast.show('Preview HD map disimpan. Tampil di layar Pilih Map.', 'success');
            this.renderList();
        } catch (err) {
            PandoraToast.show('Gagal menyimpan preview: ' + err.message, 'danger');
        }
    },

    async removePreview(id) {
        try {
            await fetch('api/map-preview.php?id=' + encodeURIComponent(id), { method: 'DELETE' });
            const m = this.maps.find(x => x.id === id);
            if (m) m.previewImage = '';
            PandoraToast.show('Preview map dihapus, kembali ke peta otomatis.', 'info');
            this.renderList();
        } catch (_) {}
    },

    async openMap(id) {
        this.close();
        if (MapManagerUI.selectEl) MapManagerUI.selectEl.value = id;
        MapManagerUI.updateActionButtons(true);
        await MapManagerUI.handleLoadMap(id);
    },

    confirmDelete(ids) {
        if (!ids.length || this.busy) return;
        const byId = new Map(this.maps.map(m => [m.id, m]));
        const names = ids.map(id => (byId.get(id) && byId.get(id).name) || id);
        const activeId = typeof currentActiveMapId !== 'undefined' ? currentActiveMapId : null;
        const notes = [];
        if (ids.includes(activeId)) notes.push('Map yang sedang dibuka ikut dihapus; isi editor tetap ada sampai Anda membuka map lain, tetapi tidak lagi tersimpan.');
        if (ids.includes(this.startStageId())) notes.push('Stage awal game ikut dihapus; stage awal pindah ke map lain di daftar project.');
        const label = ids.length === 1
            ? `map <span class="pandora-modal-highlight">"${this.escape(names[0])}"</span>`
            : `<span class="pandora-modal-highlight">${ids.length} map</span>: ${names.slice(0, 6).map(n => this.escape(n)).join(', ')}${names.length > 6 ? ', ...' : ''}`;
        PandoraModal.showConfirm({
            title: ids.length === 1 ? 'Hapus Map' : 'Hapus Beberapa Map',
            message: `Hapus ${label}?`,
            subtext: `File di folder <code>maps/</code> dihapus permanen dan tidak dapat dibatalkan.${notes.length ? '<br><br>' + notes.join('<br>') : ''}`,
            confirmText: ids.length === 1 ? 'Ya, Hapus Map' : `Ya, Hapus ${ids.length} Map`,
            cancelText: 'Batal',
            isDanger: true,
            onConfirm: () => this.deleteMaps(ids, byId)
        });
    },

    async deleteMaps(ids, byId) {
        this.busy = true;
        this.updateFooter();
        const failed = [];
        for (const id of ids) {
            const res = await MapStorageAPI.deleteMap(id);
            if (!res || !res.success) { failed.push(id); continue; }
            this.selected.delete(id);
            if (window.PandoraMapPreview) PandoraMapPreview.invalidate(id);
            if (typeof currentActiveMapId !== 'undefined' && currentActiveMapId === id) {
                currentActiveMapId = null;
                currentActiveMapName = null;
            }
        }
        this.busy = false;
        const done = ids.length - failed.length;
        if (done) {
            const name = done === 1 && ids.length === 1 ? `Map '${(byId.get(ids[0]) || {}).name || ids[0]}'` : `${done} map`;
            PandoraToast.show(`${name} berhasil dihapus.`, 'info');
        }
        if (failed.length) PandoraToast.show(`Gagal menghapus: ${failed.join(', ')}`, 'danger');
        await MapManagerUI.refreshList();
        this.maps = await MapStorageAPI.fetchMapsList();
        if (this.root && this.root.classList.contains('active')) this.renderList();
    }
};
window.MapManagerDialog = MapManagerDialog;

// Inisialisasi otomatis setelah DOM selesai dimuat
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => MapManagerUI.init());
} else {
    MapManagerUI.init();
}
