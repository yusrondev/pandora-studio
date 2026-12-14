/* Studio UI interaction handlers & init */
// ==========================================
// 13. STUDIO UI INTERACTION HANDLERS
// ==========================================
const sidebarLeft = document.getElementById('sidebar-left');
const sidebarRight = document.getElementById('sidebar-right');
const btnToggleLeftSidebar = document.getElementById('btn-toggle-left-sidebar');
const btnToggleRightSidebar = document.getElementById('btn-toggle-right-sidebar');
const btnCloseLeftSidebar = document.getElementById('btn-close-left-sidebar');
const btnCloseRightSidebar = document.getElementById('btn-close-right-sidebar');

function updateSidebarCSSVariables() {
    const isMobile = window.innerWidth <= 768;
    const sLeft = document.getElementById('sidebar-left');
    const sRight = document.getElementById('sidebar-right');
    const isLeftOpen = sLeft && !sLeft.classList.contains('collapsed');
    const isRightOpen = sRight && !sRight.classList.contains('collapsed');

    // Pada mobile, sidebar menjadi overlay drawer di atas viewport (tidak memperkecil viewport)
    const leftW = (!isMobile && isLeftOpen) ? (sLeft.offsetWidth || parseFloat(sLeft.style.width) || 285) : 0;
    const rightW = (!isMobile && isRightOpen) ? (sRight.offsetWidth || parseFloat(sRight.style.width) || 285) : 0;

    document.documentElement.style.setProperty('--sidebar-left-actual-width', leftW + 'px');
    document.documentElement.style.setProperty('--sidebar-right-actual-width', rightW + 'px');

    // Sinkronkan backdrop mobile saat salah satu drawer terbuka
    const backdrop = document.getElementById('mobile-sidebar-backdrop');
    if (backdrop) {
        if (isMobile && (isLeftOpen || isRightOpen)) {
            backdrop.classList.add('visible');
        } else {
            backdrop.classList.remove('visible');
        }
    }

    if (typeof updateViewportSize === 'function') updateViewportSize();
    if (typeof window.checkToolbarOverflow === 'function') window.checkToolbarOverflow();
}
window.updateSidebarCSSVariables = updateSidebarCSSVariables;

function toggleLeftSidebar(forceState) {
    const willCollapse = forceState !== undefined ? !forceState : !sidebarLeft.classList.contains('collapsed');
    if (willCollapse) {
        sidebarLeft.classList.add('collapsed');
        btnToggleLeftSidebar.classList.remove('active');
    } else {
        sidebarLeft.classList.remove('collapsed');
        btnToggleLeftSidebar.classList.add('active');
        // Di mobile, jika buka panel kiri, otomatis tutup panel kanan agar rapi
        if (window.innerWidth <= 768 && sidebarRight && !sidebarRight.classList.contains('collapsed')) {
            toggleRightSidebar(false);
        }
    }
    updateSidebarCSSVariables();
}

function toggleRightSidebar(forceState) {
    const willCollapse = forceState !== undefined ? !forceState : !sidebarRight.classList.contains('collapsed');
    if (willCollapse) {
        sidebarRight.classList.add('collapsed');
        btnToggleRightSidebar.classList.remove('active');
    } else {
        sidebarRight.classList.remove('collapsed');
        btnToggleRightSidebar.classList.add('active');
        // Di mobile, jika buka panel kanan, otomatis tutup panel kiri agar rapi
        if (window.innerWidth <= 768 && sidebarLeft && !sidebarLeft.classList.contains('collapsed')) {
            toggleLeftSidebar(false);
        }
    }
    updateSidebarCSSVariables();
}

btnToggleLeftSidebar.addEventListener('click', () => toggleLeftSidebar());
btnCloseLeftSidebar.addEventListener('click', () => toggleLeftSidebar(false));

btnToggleRightSidebar.addEventListener('click', () => toggleRightSidebar());
btnCloseRightSidebar.addEventListener('click', () => toggleRightSidebar(false));

// Tutup sidebar saat backdrop di-tap di mobile
const mobileBackdrop = document.getElementById('mobile-sidebar-backdrop');
if (mobileBackdrop) {
    mobileBackdrop.addEventListener('click', () => {
        toggleLeftSidebar(false);
        toggleRightSidebar(false);
    });
}

btnToggleLeftSidebar.classList.add('active');
btnToggleRightSidebar.classList.add('active');

// --- RESIZE SIDEBAR WIDTH LOGIC ---
const resizerLeft = document.getElementById('resizer-sidebar-left');
const resizerRight = document.getElementById('resizer-sidebar-right');

if (resizerLeft && sidebarLeft) {
    let isDraggingLeft = false;
    let startX = 0;
    let startWidth = 0;

    resizerLeft.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        isDraggingLeft = true;
        startX = e.clientX;
        startWidth = sidebarLeft.getBoundingClientRect().width;
        resizerLeft.classList.add('dragging');
        document.body.classList.add('resizing-sidebar');
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'col-resize';
    });

    window.addEventListener('pointermove', (e) => {
        if (!isDraggingLeft) return;
        const newWidth = Math.min(650, Math.max(220, startWidth + (e.clientX - startX)));
        sidebarLeft.style.width = newWidth + 'px';
        document.documentElement.style.setProperty('--sidebar-left-actual-width', newWidth + 'px');
        if (typeof updateViewportSize === 'function') updateViewportSize();
    });

    window.addEventListener('pointerup', () => {
        if (!isDraggingLeft) return;
        isDraggingLeft = false;
        resizerLeft.classList.remove('dragging');
        document.body.classList.remove('resizing-sidebar');
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        updateSidebarCSSVariables();
    });
}

if (resizerRight && sidebarRight) {
    let isDraggingRight = false;
    let startX = 0;
    let startWidth = 0;

    resizerRight.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        isDraggingRight = true;
        startX = e.clientX;
        startWidth = sidebarRight.getBoundingClientRect().width;
        resizerRight.classList.add('dragging');
        document.body.classList.add('resizing-sidebar');
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'col-resize';
    });

    window.addEventListener('pointermove', (e) => {
        if (!isDraggingRight) return;
        const newWidth = Math.min(650, Math.max(200, startWidth - (e.clientX - startX)));
        sidebarRight.style.width = newWidth + 'px';
        document.documentElement.style.setProperty('--sidebar-right-actual-width', newWidth + 'px');
        if (typeof updateViewportSize === 'function') updateViewportSize();
    });

    window.addEventListener('pointerup', () => {
        if (!isDraggingRight) return;
        isDraggingRight = false;
        resizerRight.classList.remove('dragging');
        document.body.classList.remove('resizing-sidebar');
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        updateSidebarCSSVariables();
    });
}

// Inisialisasi awal sinkronisasi: sembunyikan panel timeline cinematic di awal
const bottomPanel = document.getElementById('cinematic-bottom-panel');
if (bottomPanel && bottomPanel.classList.contains('visible')) {
    bottomPanel.classList.remove('visible');
    document.body.classList.remove('cinematic-footer-open');
    const btnCinematicDock = document.getElementById('btn-toggle-cinematic-dock');
    if (btnCinematicDock) btnCinematicDock.classList.remove('active');
}
if (window.innerWidth <= 768) {
    if (sidebarLeft && !sidebarLeft.classList.contains('collapsed')) toggleLeftSidebar(false);
    if (sidebarRight && !sidebarRight.classList.contains('collapsed')) toggleRightSidebar(false);
}
updateSidebarCSSVariables();
window.addEventListener('resize', updateSidebarCSSVariables);

document.querySelectorAll('.accordion').forEach(acc => {
    const title = acc.querySelector('.accordion-title');
    if (title) {
        title.addEventListener('click', (e) => {
            if (['INPUT', 'SELECT', 'BUTTON'].includes(e.target.tagName)) return;
            acc.classList.toggle('collapsed');
        });
    }
});

const btnResetCamera = document.getElementById('btn-reset-camera');
if (btnResetCamera) {
    btnResetCamera.addEventListener('click', () => {
        camera.position.set(0, 16, 32);
        controls.target.set(0, 0, 0);
        controls.update();
    });
}

const btnUndo = document.getElementById('btn-undo');
const btnRedo = document.getElementById('btn-redo');
if (btnUndo) btnUndo.addEventListener('click', performUndo);
if (btnRedo) btnRedo.addEventListener('click', performRedo);

const btnToggleFullscreen = document.getElementById('btn-toggle-fullscreen');
function toggleFullscreen() {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => { });
    } else {
        document.exitFullscreen().catch(() => { });
    }
}
if (btnToggleFullscreen) {
    btnToggleFullscreen.addEventListener('click', toggleFullscreen);
}

function updateActiveModeHUD() {
    const banner = document.getElementById('active-mode-banner');
    const bannerText = document.getElementById('mode-banner-text');
    const btnCancelEsc = document.getElementById('btn-cancel-esc');

    let modeLabel = '';
    let modeIcon = '';

    if (selectTreeMode && selectTreeMode.value !== 'none') {
        const text = selectTreeMode.options[selectTreeMode.selectedIndex] ? selectTreeMode.options[selectTreeMode.selectedIndex].text : selectTreeMode.value;
        modeLabel = `Tanam Pohon: ${text}`;
        modeIcon = '🌲';
    } else if (typeof selectFoxMode !== 'undefined' && selectFoxMode && selectFoxMode.value !== 'none') {
        const text = selectFoxMode.options[selectFoxMode.selectedIndex] ? selectFoxMode.options[selectFoxMode.selectedIndex].text : selectFoxMode.value;
        const poseName = (typeof currentSpawnerPose === 'string') ? (currentSpawnerPose === 'sit' ? 'Duduk' : (currentSpawnerPose === 'prone' ? 'Prone' : 'Idle')) : 'Idle';
        modeLabel = `Spawner Rubah: ${text} (${poseName})`;
        modeIcon = '🦊';
    } else if (selectRoadBrush && selectRoadBrush.value !== 'none') {
        const text = selectRoadBrush.options[selectRoadBrush.selectedIndex] ? selectRoadBrush.options[selectRoadBrush.selectedIndex].text : selectRoadBrush.value;
        if (selectRoadBrush.value === 'road_stone_floor') {
            const sz = (typeof StoneFloorBrush !== 'undefined' && StoneFloorBrush.getGridSize) ? StoneFloorBrush.getGridSize() : 4;
            const activeModel = (typeof StoneFloorBrush !== 'undefined' && StoneFloorBrush.getActiveModel) ? StoneFloorBrush.getActiveModel() : null;
            const modelName = activeModel ? activeModel.name : 'Lantai 3D';
            modeLabel = `Lantai 3D: ${modelName} (${sz}x${sz} Grid)`;
            modeIcon = '🏛️';
        } else {
            modeLabel = `Kuas Jalan: ${text}`;
            modeIcon = '🛤️';
        }
    } else if (selectGrassBrush && selectGrassBrush.value !== 'none') {
        const text = selectGrassBrush.options[selectGrassBrush.selectedIndex] ? selectGrassBrush.options[selectGrassBrush.selectedIndex].text : selectGrassBrush.value;
        modeLabel = `Kuas Rumput: ${text}`;
        modeIcon = '🌿';
    } else if (typeof selectRockBrush !== 'undefined' && selectRockBrush && selectRockBrush.value !== 'none') {
        const text = selectRockBrush.options[selectRockBrush.selectedIndex] ? selectRockBrush.options[selectRockBrush.selectedIndex].text : selectRockBrush.value;
        modeLabel = `Kuas Batu: ${text}`;
        modeIcon = '🪨';
    } else if (typeof selectFlowerBrush !== 'undefined' && selectFlowerBrush && selectFlowerBrush.value !== 'none') {
        const text = selectFlowerBrush.options[selectFlowerBrush.selectedIndex] ? selectFlowerBrush.options[selectFlowerBrush.selectedIndex].text : selectFlowerBrush.value;
        modeLabel = `Kuas Bunga: ${text}`;
        modeIcon = '🌸';
    } else if (typeof selectFernBrush !== 'undefined' && selectFernBrush && selectFernBrush.value !== 'none') {
        const text = selectFernBrush.options[selectFernBrush.selectedIndex] ? selectFernBrush.options[selectFernBrush.selectedIndex].text : selectFernBrush.value;
        modeLabel = `Kuas Pakis: ${text}`;
        modeIcon = '🌿';
    } else if (typeof selectBushBrush !== 'undefined' && selectBushBrush && selectBushBrush.value !== 'none') {
        const text = selectBushBrush.options[selectBushBrush.selectedIndex] ? selectBushBrush.options[selectBushBrush.selectedIndex].text : selectBushBrush.value;
        modeLabel = `Kuas Semak: ${text}`;
        modeIcon = '🌳';
    } else if (typeof selectButterflyBrush !== 'undefined' && selectButterflyBrush && selectButterflyBrush.value !== 'none') {
        const text = selectButterflyBrush.options[selectButterflyBrush.selectedIndex] ? selectButterflyBrush.options[selectButterflyBrush.selectedIndex].text : selectButterflyBrush.value;
        modeLabel = `Kuas Kupu-kupu: ${text}`;
        modeIcon = '🦋';
    } else if (typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush && selectWaterPlantBrush.value !== 'none') {
        const text = selectWaterPlantBrush.options[selectWaterPlantBrush.selectedIndex] ? selectWaterPlantBrush.options[selectWaterPlantBrush.selectedIndex].text : selectWaterPlantBrush.value;
        modeLabel = `Kuas Tanaman Air: ${text}`;
        modeIcon = '🪷';
    } else if (typeof selectWaterBrush !== 'undefined' && selectWaterBrush && selectWaterBrush.value !== 'none') {
        const text = selectWaterBrush.options[selectWaterBrush.selectedIndex] ? selectWaterBrush.options[selectWaterBrush.selectedIndex].text : selectWaterBrush.value;
        modeLabel = `Kuas Air: ${text}`;
        modeIcon = '🌊';
    } else if (typeof selectFogBrush !== 'undefined' && selectFogBrush && selectFogBrush.value !== 'none') {
        const text = selectFogBrush.options[selectFogBrush.selectedIndex] ? selectFogBrush.options[selectFogBrush.selectedIndex].text : selectFogBrush.value;
        modeLabel = `Kuas Kabut: ${text}`;
        modeIcon = '🌫️';
    } else if (window.ForestKit && ForestKit.modeLabel()) {
        modeLabel = ForestKit.modeLabel();
        modeIcon = '🌲';
    } else if (window.TerraPaint && TerraPaint.modeLabel()) {
        modeLabel = TerraPaint.modeLabel();
        modeIcon = TerraPaint.S.mode === 'foliage' ? '🌿' : '🎨';
    } else if (selectTerrainMode && selectTerrainMode.value !== 'none') {
        const text = selectTerrainMode.options[selectTerrainMode.selectedIndex] ? selectTerrainMode.options[selectTerrainMode.selectedIndex].text : selectTerrainMode.value;
        modeLabel = `Sculpt Tanah: ${text}`;
        modeIcon = '⛰️';
    } else if (selectedTreeIndex >= 0 && treesList[selectedTreeIndex]) {
        const tree = treesList[selectedTreeIndex];
        modeLabel = `Pohon #${selectedTreeIndex + 1} Terpilih (${tree.userData.type || 'Pohon'})`;
        modeIcon = '📍';
    } else if (typeof selectedFoxIndex !== 'undefined' && selectedFoxIndex >= 0 && typeof spawnedFoxesList !== 'undefined' && spawnedFoxesList[selectedFoxIndex]) {
        const fox = spawnedFoxesList[selectedFoxIndex];
        const sName = (typeof FOX_SPECIES !== 'undefined' && FOX_SPECIES[fox.species]) ? FOX_SPECIES[fox.species].name : fox.species;
        modeLabel = `Rubah #${selectedFoxIndex + 1} Terpilih (${sName})`;
        modeIcon = '🦊';
    } else if (isPanMode) {
        modeLabel = 'Hand / Pan Tool Aktif';
        modeIcon = '✋';
    }

    const hasActive = !!modeLabel;

    if (banner && bannerText) {
        if (hasActive) {
            let actionHint = `Tekan <span class="esc-kbd">Esc</span> untuk batal / unset`;
            if (selectTreeMode && selectTreeMode.value !== 'none') {
                actionHint = `Klik Kiri: Tanam &bull; Klik Kanan: Hapus &bull; Scroll: Zoom &bull; <span class="esc-kbd">Esc</span> selesai`;
            } else if (typeof selectFoxMode !== 'undefined' && selectFoxMode && selectFoxMode.value !== 'none') {
                actionHint = `Klik Kiri: Spawn Rubah &bull; Klik Kanan: Hapus &bull; Klik Rubah: Seleksi &bull; <span class="esc-kbd">Esc</span> selesai`;
            } else if (selectGrassBrush && selectGrassBrush.value !== 'none') {
                actionHint = `Klik Kiri: Tanam &bull; Klik Kanan: Hapus &bull; Scroll: Zoom &bull; <span class="esc-kbd">Esc</span> selesai`;
            } else if (typeof selectFlowerBrush !== 'undefined' && selectFlowerBrush && selectFlowerBrush.value !== 'none') {
                actionHint = `Klik Kiri: Tanam Bunga &bull; Klik Kanan: Hapus &bull; Scroll: Zoom &bull; <span class="esc-kbd">Esc</span> selesai`;
            } else if (typeof selectFernBrush !== 'undefined' && selectFernBrush && selectFernBrush.value !== 'none') {
                actionHint = `Klik Kiri: Tanam Pakis &bull; Klik Kanan: Hapus &bull; Scroll: Zoom &bull; <span class="esc-kbd">Esc</span> selesai`;
            } else if (typeof selectButterflyBrush !== 'undefined' && selectButterflyBrush && selectButterflyBrush.value !== 'none') {
                actionHint = `Klik Kiri: Gambar Area Berputar &bull; Klik Kanan: Hapus &bull; Scroll: Zoom &bull; <span class="esc-kbd">Esc</span> selesai`;
            } else if (typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush && selectWaterPlantBrush.value !== 'none') {
                actionHint = `Klik Kiri: Tanam di Permukaan Air &bull; Klik Kanan: Hapus &bull; Scroll: Zoom &bull; <span class="esc-kbd">Esc</span> selesai`;
            } else if (typeof selectWaterBrush !== 'undefined' && selectWaterBrush && selectWaterBrush.value !== 'none') {
                actionHint = `Klik Kiri: Lukis Air &bull; Klik Kanan: Keringkan &bull; Scroll: Zoom &bull; <span class="esc-kbd">Esc</span> selesai`;
            } else if (typeof selectFogBrush !== 'undefined' && selectFogBrush && selectFogBrush.value !== 'none') {
                actionHint = `Klik Kiri: Lukis Kabut &bull; Klik Kanan: Hapus &bull; Scroll: Zoom &bull; <span class="esc-kbd">Esc</span> selesai`;
            } else if (selectRoadBrush && selectRoadBrush.value !== 'none') {
                if (selectRoadBrush.value === 'road_stone_floor') {
                    actionHint = `Klik Kiri / Geser: Pasang Lantai &bull; Klik Kanan: Hapus &bull; <span class="esc-kbd">Esc</span> selesai`;
                } else {
                    actionHint = `Klik Kiri: Buat Jalan &bull; Klik Kanan: Hapus &bull; Scroll: Zoom &bull; <span class="esc-kbd">Esc</span> selesai`;
                }
            } else {
                actionHint = `Scroll: Zoom &bull; Tekan <span class="esc-kbd">Esc</span> untuk selesai`;
            }
            bannerText.innerHTML = `<strong>${modeIcon} ${modeLabel}</strong> &mdash; ${actionHint}`;
            banner.classList.add('visible');
        } else {
            banner.classList.remove('visible');
        }
    }

    if (btnCancelEsc) {
        if (hasActive) {
            btnCancelEsc.classList.add('active-cancel');
            btnCancelEsc.title = `Batal / Unset ${modeLabel} (Esc)`;
        } else {
            btnCancelEsc.classList.remove('active-cancel');
            btnCancelEsc.title = "Batal / Unset Semua Pilihan (Esc)";
        }
    }

    // Sinkronisasi status visual kartu spawner pohon & rumput
    const treeGrid = document.getElementById('tree-picker-grid');
    if (treeGrid && selectTreeMode) {
        const val = selectTreeMode.value;
        treeGrid.querySelectorAll('.spawner-card').forEach(c => {
            c.classList.toggle('active', c.getAttribute('data-value') === val);
        });
    }
    const foxGrid = document.getElementById('fox-picker-grid');
    if (foxGrid && typeof selectFoxMode !== 'undefined' && selectFoxMode) {
        const val = selectFoxMode.value;
        foxGrid.querySelectorAll('.spawner-card').forEach(c => {
            c.classList.toggle('active', c.getAttribute('data-value') === val);
        });
    }
    const grassGrid = document.getElementById('grass-picker-grid');
    if (grassGrid && selectGrassBrush) {
        const val = selectGrassBrush.value;
        grassGrid.querySelectorAll('.spawner-card').forEach(c => {
            c.classList.toggle('active', c.getAttribute('data-value') === val);
        });
    }
    const flowerGrid = document.getElementById('flower-picker-grid');
    if (flowerGrid && typeof selectFlowerBrush !== 'undefined' && selectFlowerBrush) {
        const val = selectFlowerBrush.value;
        flowerGrid.querySelectorAll('.spawner-card').forEach(c => {
            c.classList.toggle('active', c.getAttribute('data-value') === val);
        });
    }
    const fernGrid = document.getElementById('fern-picker-grid');
    if (fernGrid && typeof selectFernBrush !== 'undefined' && selectFernBrush) {
        const val = selectFernBrush.value;
        fernGrid.querySelectorAll('.spawner-card').forEach(c => {
            c.classList.toggle('active', c.getAttribute('data-value') === val);
        });
    }
    const bushGrid = document.getElementById('bush-picker-grid');
    if (bushGrid && typeof selectBushBrush !== 'undefined' && selectBushBrush) {
        const val = selectBushBrush.value;
        bushGrid.querySelectorAll('.spawner-card').forEach(c => {
            c.classList.toggle('active', c.getAttribute('data-value') === val);
        });
    }
    const butterflyGrid = document.getElementById('butterfly-picker-grid');
    if (butterflyGrid && typeof selectButterflyBrush !== 'undefined' && selectButterflyBrush) {
        const val = selectButterflyBrush.value;
        butterflyGrid.querySelectorAll('.spawner-card').forEach(c => {
            c.classList.toggle('active', c.getAttribute('data-value') === val);
        });
    }
    const waterPlantGrid = document.getElementById('waterplant-picker-grid');
    if (waterPlantGrid && typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush) {
        const val = selectWaterPlantBrush.value;
        waterPlantGrid.querySelectorAll('.spawner-card').forEach(c => {
            c.classList.toggle('active', c.getAttribute('data-value') === val);
        });
    }
    const fogGrid = document.getElementById('fog-picker-grid');
    if (fogGrid && typeof selectFogBrush !== 'undefined' && selectFogBrush) {
        const val = selectFogBrush.value;
        fogGrid.querySelectorAll('.spawner-card').forEach(c => {
            c.classList.toggle('active', c.getAttribute('data-value') === val);
        });
    }
    const roadGrid = document.getElementById('road-picker-grid');
    if (roadGrid && selectRoadBrush) {
        const val = selectRoadBrush.value;
        roadGrid.querySelectorAll('.spawner-card').forEach(c => {
            c.classList.toggle('active', c.getAttribute('data-value') === val);
        });
    }
}

function cancelAllSelections() {
    if (selectTreeMode) selectTreeMode.value = 'none';
    const sFoxMode = document.getElementById('select-fox-mode');
    if (sFoxMode) sFoxMode.value = 'none';
    if (selectRoadBrush) {
        selectRoadBrush.value = 'none';
        selectRoadBrush.dispatchEvent(new Event('change'));
    }
    if (selectGrassBrush) selectGrassBrush.value = 'none';
    if (typeof selectRockBrush !== 'undefined' && selectRockBrush) selectRockBrush.value = 'none';
    if (typeof selectFlowerBrush !== 'undefined' && selectFlowerBrush) selectFlowerBrush.value = 'none';
    if (typeof selectFernBrush !== 'undefined' && selectFernBrush) selectFernBrush.value = 'none';
    if (typeof selectBushBrush !== 'undefined' && selectBushBrush) selectBushBrush.value = 'none';
    if (typeof selectButterflyBrush !== 'undefined' && selectButterflyBrush) selectButterflyBrush.value = 'none';
    if (typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush) selectWaterPlantBrush.value = 'none';
    if (typeof selectWaterBrush !== 'undefined' && selectWaterBrush) selectWaterBrush.value = 'none';
    if (typeof selectFogBrush !== 'undefined' && selectFogBrush) selectFogBrush.value = 'none';
    if (selectTerrainMode) {
        selectTerrainMode.value = 'none';
        selectTerrainMode.dispatchEvent(new Event('change'));
    }
    if (window.TerraPaint) TerraPaint.setMode('off');
    if (window.ForestKit) ForestKit.setTool('off');

    if (window.isItemBoxSpawnerActive && window.itemBoxManagerInstance) {
        window.itemBoxManagerInstance.toggleSpawnerMode(false);
    }
    if (window.isPortalPlacementActive && typeof PortalManager !== 'undefined') {
        PortalManager.togglePlacement(false);
    }
    if (window.isTriggerPlacementActive && typeof TriggerManager !== 'undefined') {
        TriggerManager.togglePlacement(false);
    }

    if (typeof brushReticleGroup !== 'undefined') {
        brushReticleGroup.visible = false;
    }

    if (typeof CinematicManager !== 'undefined') {
        if (CinematicManager.isDrawingMode) {
            CinematicManager.toggleDrawingMode(false);
        }
        if (CinematicManager.isPlaying || document.getElementById('cinematic-floating-timeline')?.classList.contains('visible')) {
            CinematicManager.stop();
        }
        const dofOverlay = document.getElementById('cinematic-dof-overlay');
        if (dofOverlay) {
            dofOverlay.classList.remove('active');
            dofOverlay.style.display = 'none';
        }
        document.body.classList.remove('cinematic-mode-active');
    }

    selectedTreeIndex = -1;
    if (typeof SelectionOutlineManager !== 'undefined') {
        SelectionOutlineManager.clearSelection();
    }

    if (isPanMode) {
        isPanMode = false;
        controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
        if (btnHandMode) btnHandMode.classList.remove('active');
    }

    isMouseDown = false;
    if (typeof isRightMouseDown !== 'undefined') isRightMouseDown = false;
    if (typeof updateToolControlsState === 'function') {
        updateToolControlsState();
    } else {
        controls.enabled = true;
        controls.enableRotate = true;
        controls.enablePan = true;
        controls.enableZoom = true;
    }

    refreshLayerUI();
    updateEditorUI();
    updateActiveModeHUD();

    if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
    }
}

const btnCancelEsc = document.getElementById('btn-cancel-esc');
if (btnCancelEsc) {
    btnCancelEsc.addEventListener('click', cancelAllSelections);
}

const btnBannerEsc = document.getElementById('btn-banner-sk');
if (btnBannerEsc) {
    btnBannerEsc.addEventListener('click', cancelAllSelections);
}

window.addEventListener('keydown', (e) => {
    const activeTag = document.activeElement ? document.activeElement.tagName : '';
    const isTyping = ['INPUT', 'SELECT', 'TEXTAREA'].includes(activeTag);

    if (e.key === 'Escape' || e.key === 'Esc') {
        e.preventDefault();
        // Saat Play Demo, Esc membuka menu jeda (ditangani play-mode.js), sama seperti build
        if (typeof isPlayMode !== 'undefined' && isPlayMode) return;
        cancelAllSelections();
        return;
    }

    // P hanya memulai Play Demo; keluar lewat menu jeda (Esc / tombol jeda) seperti di build
    if (!isTyping && !e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        if (typeof isPlayMode !== 'undefined' && !isPlayMode) {
            if (window.PandoraGameSession) PandoraGameSession.startDemo();
            else togglePlayMode();
        }
        return;
    }

    if (typeof isPlayMode !== 'undefined' && isPlayMode) {
        return;
    }

    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        performRedo();
        return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        performUndo();
        return;
    }
    if (e.ctrlKey && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        performRedo();
        return;
    }

    if (!isTyping && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (e.key.toLowerCase() === 'i') {
            e.preventDefault();
            toggleLeftSidebar();
        } else if (e.key.toLowerCase() === 'l') {
            e.preventDefault();
            toggleRightSidebar();
        } else if (e.key.toLowerCase() === 'f') {
            e.preventDefault();
            toggleFullscreen();
        }
    }
});

updateEditorUI();
updateActiveModeHUD();

// ========================================================
// SYNC VISUAL PREVIEW SPAWNER CARDS (TREE & GRASS)
// ========================================================
function setupSpawnerCardGrid(gridId, selectId) {
    const grid = document.getElementById(gridId);
    const select = document.getElementById(selectId);
    if (!grid || !select) return;

    function syncCards() {
        const val = select.value;
        const cards = grid.querySelectorAll('.spawner-card');
        cards.forEach(card => {
            const cardVal = card.getAttribute('data-value');
            card.classList.toggle('active', cardVal === val);
        });
    }

    if (grid.dataset.gridInitialized === 'true') {
        syncCards();
        return;
    }
    grid.dataset.gridInitialized = 'true';

    // Gunakan event delegation agar kartu spawner yang di-generate secara dinamis (dari hero/*) langsung berfungsi
    grid.addEventListener('click', (e) => {
        const card = e.target.closest('.spawner-card');
        if (!card || !grid.contains(card)) return;
        e.preventDefault();
        const val = card.getAttribute('data-value');
        if (select.value === val && val !== 'none') {
            select.value = 'none';
        } else {
            select.value = val;
        }
        select.dispatchEvent(new Event('change'));
        syncCards();
        if (typeof updateActiveModeHUD === 'function') {
            updateActiveModeHUD();
        }
    });

    select.addEventListener('change', syncCards);
    syncCards();
}

setupSpawnerCardGrid('tree-picker-grid', 'select-tree-mode');
setupSpawnerCardGrid('fox-picker-grid', 'select-fox-mode');
setupSpawnerCardGrid('grass-picker-grid', 'select-grass-brush');
setupSpawnerCardGrid('rock-picker-grid', 'select-rock-brush');
setupSpawnerCardGrid('flower-picker-grid', 'select-flower-brush');
setupSpawnerCardGrid('fern-picker-grid', 'select-fern-brush');
setupSpawnerCardGrid('bush-picker-grid', 'select-bush-brush');
setupSpawnerCardGrid('butterfly-picker-grid', 'select-butterfly-brush');
setupSpawnerCardGrid('fog-picker-grid', 'select-fog-brush');
setupSpawnerCardGrid('waterplant-picker-grid', 'select-waterplant-brush');
setupSpawnerCardGrid('road-picker-grid', 'select-road-brush');

// Tab switcher between Rumput, Jalan, Air, Bebatuan, Bunga, Pakis, Semak, Kupu-kupu, dan Kabut in Brush accordion
const tabBrushGrass = document.getElementById('btn-tab-brush-grass');
const tabBrushTree = document.getElementById('btn-tab-brush-tree');
const tabBrushRoad = document.getElementById('btn-tab-brush-road');
const tabBrushWater = document.getElementById('btn-tab-brush-water');
const tabBrushRock = document.getElementById('btn-tab-brush-rock');
const tabBrushFlower = document.getElementById('btn-tab-brush-flower');
const tabBrushFern = document.getElementById('btn-tab-brush-fern');
const tabBrushBush = document.getElementById('btn-tab-brush-bush');
const tabBrushButterfly = document.getElementById('btn-tab-brush-butterfly');
const tabBrushFog = document.getElementById('btn-tab-brush-fog');

const subpanelBrushGrass = document.getElementById('subpanel-brush-grass');
const subpanelBrushTree = document.getElementById('subpanel-brush-tree');
const subpanelBrushRoad = document.getElementById('subpanel-brush-road');
const subpanelBrushWater = document.getElementById('subpanel-brush-water');
const subpanelBrushRock = document.getElementById('subpanel-brush-rock');
const subpanelBrushFlower = document.getElementById('subpanel-brush-flower');
const subpanelBrushFern = document.getElementById('subpanel-brush-fern');
const subpanelBrushBush = document.getElementById('subpanel-brush-bush');
const subpanelBrushButterfly = document.getElementById('subpanel-brush-butterfly');
const tabBrushWaterPlant = document.getElementById('btn-tab-brush-waterplant');
const subpanelBrushWaterPlant = document.getElementById('subpanel-brush-waterplant');
const subpanelBrushFog = document.getElementById('subpanel-brush-fog');

const allBrushTabs = [
    { btn: tabBrushGrass, panel: subpanelBrushGrass },
    { btn: tabBrushTree, panel: subpanelBrushTree },
    { btn: tabBrushRoad, panel: subpanelBrushRoad },
    { btn: tabBrushWater, panel: subpanelBrushWater },
    { btn: tabBrushRock, panel: subpanelBrushRock },
    { btn: tabBrushFlower, panel: subpanelBrushFlower },
    { btn: tabBrushFern, panel: subpanelBrushFern },
    { btn: tabBrushBush, panel: subpanelBrushBush },
    { btn: tabBrushButterfly, panel: subpanelBrushButterfly },
    { btn: tabBrushWaterPlant, panel: subpanelBrushWaterPlant },
    { btn: tabBrushFog, panel: subpanelBrushFog }
];

allBrushTabs.forEach(tab => {
    if (tab.btn && tab.panel) {
        tab.btn.addEventListener('click', () => {
            allBrushTabs.forEach(t => {
                if (t.btn) t.btn.classList.toggle('active', t.btn === tab.btn);
                if (t.panel) t.panel.style.display = (t.panel === tab.panel) ? 'block' : 'none';
            });
        });
    }
});

// Mutual exclusivity helper across all tool modes
function unsetOtherTools(activeToolName) {
    if (activeToolName !== 'terra' && window.TerraPaint && TerraPaint.S.mode !== 'off') TerraPaint.setMode('off');
    if (activeToolName !== 'forest' && window.ForestKit && ForestKit.tool !== 'off') ForestKit.setTool('off');
    if (activeToolName !== 'rock' && typeof selectRockBrush !== 'undefined' && selectRockBrush && selectRockBrush.value !== 'none') {
        selectRockBrush.value = 'none';
        selectRockBrush.dispatchEvent(new Event('change'));
    }
    if (activeToolName !== 'grass' && typeof selectGrassBrush !== 'undefined' && selectGrassBrush && selectGrassBrush.value !== 'none') {
        selectGrassBrush.value = 'none';
        selectGrassBrush.dispatchEvent(new Event('change'));
    }
    if (activeToolName !== 'flower' && typeof selectFlowerBrush !== 'undefined' && selectFlowerBrush && selectFlowerBrush.value !== 'none') {
        selectFlowerBrush.value = 'none';
        selectFlowerBrush.dispatchEvent(new Event('change'));
    }
    if (activeToolName !== 'fern' && typeof selectFernBrush !== 'undefined' && selectFernBrush && selectFernBrush.value !== 'none') {
        selectFernBrush.value = 'none';
        selectFernBrush.dispatchEvent(new Event('change'));
    }
    if (activeToolName !== 'bush' && typeof selectBushBrush !== 'undefined' && selectBushBrush && selectBushBrush.value !== 'none') {
        selectBushBrush.value = 'none';
        selectBushBrush.dispatchEvent(new Event('change'));
    }
    if (activeToolName !== 'butterfly' && typeof selectButterflyBrush !== 'undefined' && selectButterflyBrush && selectButterflyBrush.value !== 'none') {
        selectButterflyBrush.value = 'none';
        selectButterflyBrush.dispatchEvent(new Event('change'));
    }
    if (activeToolName !== 'waterplant' && typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush && selectWaterPlantBrush.value !== 'none') {
        selectWaterPlantBrush.value = 'none';
        selectWaterPlantBrush.dispatchEvent(new Event('change'));
    }
    if (activeToolName !== 'tree' && typeof selectTreeMode !== 'undefined' && selectTreeMode && selectTreeMode.value !== 'none') {
        selectTreeMode.value = 'none';
        selectTreeMode.dispatchEvent(new Event('change'));
    }
    if (activeToolName !== 'fox') {
        const sFox = document.getElementById('select-fox-mode');
        if (sFox && sFox.value !== 'none') {
            sFox.value = 'none';
            sFox.dispatchEvent(new Event('change'));
        }
    }
    if (activeToolName !== 'road' && typeof selectRoadBrush !== 'undefined' && selectRoadBrush && selectRoadBrush.value !== 'none') {
        selectRoadBrush.value = 'none';
        selectRoadBrush.dispatchEvent(new Event('change'));
    }
    if (activeToolName !== 'water' && typeof selectWaterBrush !== 'undefined' && selectWaterBrush && selectWaterBrush.value !== 'none') {
        selectWaterBrush.value = 'none';
        selectWaterBrush.dispatchEvent(new Event('change'));
    }
    if (activeToolName !== 'fog' && typeof selectFogBrush !== 'undefined' && selectFogBrush && selectFogBrush.value !== 'none') {
        selectFogBrush.value = 'none';
        selectFogBrush.dispatchEvent(new Event('change'));
    }
    if (activeToolName !== 'sculpt' && typeof selectTerrainMode !== 'undefined' && selectTerrainMode && selectTerrainMode.value !== 'none') {
        selectTerrainMode.value = 'none';
    }
    if (typeof updateToolControlsState === 'function') updateToolControlsState();
    if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
}

if (typeof selectRoadBrush !== 'undefined' && selectRoadBrush) {
    selectRoadBrush.addEventListener('change', () => {
        if (selectRoadBrush.value !== 'none') unsetOtherTools('road');
        else {
            if (typeof updateToolControlsState === 'function') updateToolControlsState();
            if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
        }
    });
}

if (typeof selectWaterBrush !== 'undefined' && selectWaterBrush) {
    selectWaterBrush.addEventListener('change', () => {
        if (selectWaterBrush.value !== 'none') unsetOtherTools('water');
        else {
            if (typeof updateToolControlsState === 'function') updateToolControlsState();
            if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
        }
    });
}

if (typeof selectFogBrush !== 'undefined' && selectFogBrush) {
    selectFogBrush.addEventListener('change', () => {
        if (selectFogBrush.value !== 'none') unsetOtherTools('fog');
        else {
            if (typeof updateToolControlsState === 'function') updateToolControlsState();
            if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
        }
    });
}

if (typeof selectRockBrush !== 'undefined' && selectRockBrush) {
    selectRockBrush.addEventListener('change', () => {
        if (selectRockBrush.value !== 'none') unsetOtherTools('rock');
        else {
            if (typeof updateToolControlsState === 'function') updateToolControlsState();
            if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
        }
    });
}

if (typeof selectGrassBrush !== 'undefined' && selectGrassBrush) {
    selectGrassBrush.addEventListener('change', () => {
        if (selectGrassBrush.value !== 'none') unsetOtherTools('grass');
        else {
            if (typeof updateToolControlsState === 'function') updateToolControlsState();
            if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
        }
    });
}

if (typeof selectFlowerBrush !== 'undefined' && selectFlowerBrush) {
    selectFlowerBrush.addEventListener('change', () => {
        if (selectFlowerBrush.value !== 'none') unsetOtherTools('flower');
        else {
            if (typeof updateToolControlsState === 'function') updateToolControlsState();
            if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
        }
    });
}

if (typeof selectFernBrush !== 'undefined' && selectFernBrush) {
    selectFernBrush.addEventListener('change', () => {
        if (selectFernBrush.value !== 'none') unsetOtherTools('fern');
        else {
            if (typeof updateToolControlsState === 'function') updateToolControlsState();
            if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
        }
    });
}

if (typeof selectBushBrush !== 'undefined' && selectBushBrush) {
    selectBushBrush.addEventListener('change', () => {
        if (selectBushBrush.value !== 'none') unsetOtherTools('bush');
        else {
            if (typeof updateToolControlsState === 'function') updateToolControlsState();
            if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
        }
    });
}

if (typeof selectButterflyBrush !== 'undefined' && selectButterflyBrush) {
    selectButterflyBrush.addEventListener('change', () => {
        if (selectButterflyBrush.value !== 'none') unsetOtherTools('butterfly');
        else {
            if (typeof updateToolControlsState === 'function') updateToolControlsState();
            if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
        }
    });
}

if (typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush) {
    selectWaterPlantBrush.addEventListener('change', () => {
        if (selectWaterPlantBrush.value !== 'none') unsetOtherTools('waterplant');
        else {
            if (typeof updateToolControlsState === 'function') updateToolControlsState();
            if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
        }
    });
}

const sFoxModeEl = document.getElementById('select-fox-mode');
if (sFoxModeEl) {
    sFoxModeEl.addEventListener('change', () => {
        if (sFoxModeEl.value !== 'none') unsetOtherTools('fox');
        else {
            if (typeof updateToolControlsState === 'function') updateToolControlsState();
            if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
        }
    });
}

// ========================================================
// RESPONSIVE TOOLBAR OVERFLOW MANAGER (Titik Tiga / More Options)
// ========================================================
function initToolbarOverflowManager() {
    const toolbar = document.getElementById('top-toolbar');
    const overflowBtn = document.getElementById('btn-toolbar-overflow');
    const overflowDropdown = document.getElementById('toolbar-overflow-dropdown');
    const overflowContent = document.getElementById('toolbar-overflow-content');

    if (!toolbar || !overflowBtn || !overflowDropdown || !overflowContent) {
        return;
    }

    // Candidate elements that can overflow (in priority order: rightmost first)
    const candidateIds = [
        'btn-toggle-battle-mode',
        'btn-toggle-fullscreen',
        'toolbar-group-weather',
        'toolbar-group-leaves',
        'toolbar-group-wind',
        'toolbar-group-elevation',
        'toolbar-group-azimuth',
        'toolbar-group-clouds',
        'toolbar-group-sky',
        'btn-cancel-esc',
        'btn-redo',
        'btn-undo',
        'btn-reset-camera',
        'btn-hand-mode',
        // Layar sempit (mobile): tombol aksi utama ikut masuk ke menu titik tiga
        // supaya tidak terpotong / tertutup tombol overflow.
        'btn-toggle-right-sidebar',
        'btn-toggle-cinematic-dock',
        'btn-toggle-left-sidebar',
        'btn-player-spawn-tool',
        'btn-open-generate',
        'btn-open-deploy',
        'toolbar-group-character'
    ];

    const candidates = candidateIds.map(id => document.getElementById(id)).filter(Boolean);

    // Create persistent marker comment for each candidate to restore exact DOM slot
    candidates.forEach((el, idx) => {
        const marker = document.createComment(`overflow-slot-${el.id || idx}`);
        el.parentNode.insertBefore(marker, el);
        el._overflowMarker = marker;
    });

    const overflowedItems = [];

    // Urutkan isi dropdown mengikuti urutan asli di toolbar (posisi marker)
    function sortOverflowContent() {
        const items = Array.from(overflowContent.children).filter(el => el._overflowMarker);
        items.sort((a, b) =>
            (a._overflowMarker.compareDocumentPosition(b._overflowMarker) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1
        );
        items.forEach(item => overflowContent.appendChild(item));
    }

    function updateDividers() {
        const divEnv1 = document.getElementById('divider-env-1');
        const divEnv2 = document.getElementById('divider-env-2');
        if (divEnv1) {
            const windInToolbar = document.getElementById('toolbar-group-wind')?.parentNode === toolbar;
            const elevInToolbar = document.getElementById('toolbar-group-elevation')?.parentNode === toolbar;
            divEnv1.style.display = (windInToolbar && elevInToolbar) ? '' : 'none';
        }
        if (divEnv2) {
            const leavesInToolbar = document.getElementById('toolbar-group-leaves')?.parentNode === toolbar;
            const windInToolbar = document.getElementById('toolbar-group-wind')?.parentNode === toolbar;
            const fsInToolbar = document.getElementById('btn-toggle-fullscreen')?.parentNode === toolbar;
            divEnv2.style.display = ((leavesInToolbar || windInToolbar) && fsInToolbar) ? '' : 'none';
        }
    }

    function checkOverflow() {
        // 1. Kembalikan semua item ke slot aslinya di toolbar, lalu ukur ulang.
        //    (scrollWidth tidak pernah lebih kecil dari clientWidth, jadi sisa ruang
        //    tidak bisa diukur selama item masih di dropdown.)
        while (overflowedItems.length > 0) {
            const item = overflowedItems.pop();
            item._overflowMarker.parentNode.insertBefore(item, item._overflowMarker);
        }
        ['divider-env-1', 'divider-env-2'].forEach(id => {
            const d = document.getElementById(id);
            if (d) d.style.display = '';
        });
        overflowBtn.style.display = 'none';
        toolbar.classList.remove('has-overflow');

        // 2. Jika tidak muat, tampilkan tombol titik tiga (memesan ruang di kanan)
        //    lalu pindahkan kandidat satu per satu sampai toolbar muat.
        if (toolbar.scrollWidth > toolbar.clientWidth + 2) {
            overflowBtn.style.display = 'inline-flex';
            toolbar.classList.add('has-overflow');
            for (const item of candidates) {
                if (toolbar.scrollWidth <= toolbar.clientWidth + 2) break;
                if (item.parentNode !== toolbar) continue;
                overflowContent.appendChild(item);
                overflowedItems.push(item);
            }
        }

        sortOverflowContent();
        updateDividers();

        // 3. Update visibility of overflow button and dropdown
        if (overflowedItems.length === 0) {
            overflowBtn.style.display = 'none';
            toolbar.classList.remove('has-overflow');
            overflowDropdown.classList.remove('open');
            overflowBtn.classList.remove('active');
        } else {
            overflowBtn.style.display = 'inline-flex';
            toolbar.classList.add('has-overflow');
        }
    }

    // Toggle dropdown
    overflowBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = overflowDropdown.classList.contains('open');
        if (isOpen) {
            overflowDropdown.classList.remove('open');
            overflowBtn.classList.remove('active');
        } else {
            const rect = overflowBtn.getBoundingClientRect();
            const topPos = rect.bottom + 4;
            overflowDropdown.style.top = topPos + 'px';
            if (window.innerWidth <= 768) {
                overflowDropdown.style.left = '8px';
                overflowDropdown.style.right = '8px';
            } else {
                overflowDropdown.style.left = '';
                overflowDropdown.style.right = Math.max(6, window.innerWidth - rect.right) + 'px';
            }
            // Batasi tinggi dropdown secara dinamis agar pas di dalam layar HP dan scrollable
            const availableHeight = Math.max(160, window.innerHeight - topPos - 12);
            overflowDropdown.style.maxHeight = availableHeight + 'px';

            overflowDropdown.classList.add('open');
            overflowBtn.classList.add('active');
        }
    });

    overflowDropdown.addEventListener('click', (e) => {
        const btn = e.target.closest('button');
        if (btn && (btn.id === 'btn-play-mode' || btn.classList.contains('btn-compact') || btn.classList.contains('btn-icon-only'))) {
            // Tutup dropdown otomatis jika tombol aksi utama diklik
            overflowDropdown.classList.remove('open');
            overflowBtn.classList.remove('active');
        }
        e.stopPropagation();
    });

    // Cegah event swipe/scroll di dropdown mengganggu OrbitControls kamera 3D
    overflowDropdown.addEventListener('touchstart', (e) => {
        e.stopPropagation();
    }, { passive: true });
    overflowDropdown.addEventListener('touchmove', (e) => {
        e.stopPropagation();
    }, { passive: true });

    // Close when clicking outside
    document.addEventListener('click', (e) => {
        if (!overflowBtn.contains(e.target) && !overflowDropdown.contains(e.target)) {
            overflowDropdown.classList.remove('open');
            overflowBtn.classList.remove('active');
        }
    });

    // Close on Escape key
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            overflowDropdown.classList.remove('open');
            overflowBtn.classList.remove('active');
        }
    });

    let resizeTimer = 0;
    const scheduleCheck = () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(checkOverflow, 50);
    };
    window.addEventListener('resize', scheduleCheck);
    // Lebar toolbar tetap (fixed, full width) sehingga memindahkan item tidak memicu loop.
    if (typeof ResizeObserver === 'function') {
        new ResizeObserver(scheduleCheck).observe(toolbar);
    }

    // Initial checks
    setTimeout(checkOverflow, 50);
    setTimeout(checkOverflow, 250);
    setTimeout(checkOverflow, 600);

    window.checkToolbarOverflow = checkOverflow;
}

initToolbarOverflowManager();


