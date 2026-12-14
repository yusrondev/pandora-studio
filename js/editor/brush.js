/* Raycasting & brush actions */
// ==========================================
// 10. RAYCASTING & BRUSH ACTIONS
// ==========================================
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let isMouseDown = false;
let isRightMouseDown = false;

const greenColor = new THREE.Color(typeof PANDORA_GRASS_GREEN !== 'undefined' ? PANDORA_GRASS_GREEN : 0x52b314);
const yellowColor = new THREE.Color(0xd9ab23);
const whiteColor = new THREE.Color(0xf4f9fc);
const greenMixColor = new THREE.Color(0.28, 0.78, 0.42);
const yellowMixColor = new THREE.Color(0.88, 0.72, 0.42);

// Mencegah menu konteks klik-kanan browser muncul saat mengklik canvas 3D
window.addEventListener('contextmenu', (e) => {
    if (e.target && e.target.tagName === 'CANVAS') {
        e.preventDefault();
    }
});

// Kontrol navigasi kamera: memastikan mouse wheel (scroll zoom in/out) selalu aktif di semua mode spawn/brush
function updateToolControlsState() {
    if (typeof controls === 'undefined') return;
    if (typeof isPlayMode !== 'undefined' && isPlayMode) return;

    const isAnyToolActive = (
        (typeof selectTerrainMode !== 'undefined' && selectTerrainMode.value !== 'none') ||
        (typeof selectRoadBrush !== 'undefined' && selectRoadBrush.value !== 'none') ||
        (typeof selectWaterBrush !== 'undefined' && selectWaterBrush.value !== 'none') ||
        (typeof selectGrassBrush !== 'undefined' && selectGrassBrush.value !== 'none') ||
        (typeof selectRockBrush !== 'undefined' && selectRockBrush.value !== 'none') ||
        (typeof selectFlowerBrush !== 'undefined' && selectFlowerBrush.value !== 'none') ||
        (typeof selectFernBrush !== 'undefined' && selectFernBrush.value !== 'none') ||
        (typeof selectBushBrush !== 'undefined' && selectBushBrush.value !== 'none') ||
        (typeof selectButterflyBrush !== 'undefined' && selectButterflyBrush.value !== 'none') ||
        (typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush && selectWaterPlantBrush.value !== 'none') ||
        (typeof selectFogBrush !== 'undefined' && selectFogBrush.value !== 'none') ||
        (typeof selectTreeMode !== 'undefined' && selectTreeMode.value !== 'none') ||
        (window.TerraPaint && TerraPaint.isActive()) ||
        (window.ForestKit && ForestKit.isActive())
    );

    controls.enabled = true;
    controls.enableZoom = true;

    if (isAnyToolActive) {
        controls.enableRotate = false;
        controls.enablePan = false;
    } else {
        controls.enableRotate = true;
        controls.enablePan = true;
    }
}

// True selama ada mode spawner/kuas aktif: klik kiri hanya untuk tool itu, bukan memilih objek
function isSpawnerToolActive() {
    const foxSelect = (typeof selectFoxMode !== 'undefined' && selectFoxMode) ? selectFoxMode : (window.selectFoxMode || document.getElementById('select-fox-mode'));
    const brushSelects = [
        selectTreeMode, foxSelect, selectTerrainMode, selectRoadBrush, selectGrassBrush,
        (typeof selectWaterBrush !== 'undefined') ? selectWaterBrush : null,
        (typeof selectRockBrush !== 'undefined') ? selectRockBrush : null,
        (typeof selectFlowerBrush !== 'undefined') ? selectFlowerBrush : null,
        (typeof selectFernBrush !== 'undefined') ? selectFernBrush : null,
        (typeof selectBushBrush !== 'undefined') ? selectBushBrush : null,
        (typeof selectButterflyBrush !== 'undefined') ? selectButterflyBrush : null,
        (typeof selectWaterPlantBrush !== 'undefined') ? selectWaterPlantBrush : null,
        (typeof selectFogBrush !== 'undefined') ? selectFogBrush : null
    ];
    return brushSelects.some(sel => sel && sel.value !== 'none') ||
        !!window.isItemBoxSpawnerActive ||
        !!window.isPlayerSpawnModeActive ||
        !!window.isPortalPlacementActive ||
        !!window.isTriggerPlacementActive ||
        !!(window.TerraPaint && TerraPaint.isActive()) ||
        !!(window.ForestKit && ForestKit.isActive()) ||
        (typeof CinematicManager !== 'undefined' && (CinematicManager.isDrawingMode || CinematicManager.isDrawingFoxMode));
}
window.isSpawnerToolActive = isSpawnerToolActive;

// Menghapus rumput di radius tertentu (digunakan oleh kuas remove & klik kanan mode rumput)
function removeGrassInRadius(hitPoint, radius) {
    if (typeof maxGrassCapacity === 'undefined' || !grassActiveStates) return false;
    let updated = false;
    const currentCount = (typeof instancedGrassMesh !== 'undefined' && instancedGrassMesh) ? instancedGrassMesh.count : maxGrassCapacity;
    for (let i = 0; i < currentCount; i++) {
        if (grassActiveStates[i] === 1) {
            const gx = grassCoordsX[i];
            const gz = grassCoordsZ[i];
            const gy = getTerrainHeightFast(gx, gz);

            const dist3D = Math.hypot(gx - hitPoint.x, gy - hitPoint.y, gz - hitPoint.z);
            if (dist3D <= radius) {
                grassActiveStates[i] = 0;
                updated = true;
            }
        }
    }

    if (updated) {
        if (instancedGrassMesh && instancedGrassMesh.geometry && instancedGrassMesh.geometry.attributes.instanceColor) {
            instancedGrassMesh.geometry.attributes.instanceColor.needsUpdate = true;
        }
        rebuildGrassTransforms();
    }
    return updated;
}

function handleBrushAction(event) {
    if (typeof updateMouseCoords === 'function') updateMouseCoords(event, mouse);
    else {
        mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
        mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
    }

    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObject(ground);

    if (intersects.length > 0) {
        const sculptMode = selectTerrainMode.value;
        if (sculptMode.startsWith('shape_') && sculptMode !== 'shape_remove') {
            PandoraPlateaus.drag(sculptMode, intersects[0].point);
            return;
        }

        // Kuas lain mengikuti bidang dataran yang ditunjuk, bukan tanah di belakangnya
        const plateauHit = raycaster.intersectObjects(PandoraPlateaus.meshes, false)[0];
        const hitPoint = plateauHit && plateauHit.distance < intersects[0].distance ? plateauHit.point : intersects[0].point;

        if (sculptMode === 'shape_remove') {
            PandoraPlateaus.removeAt(hitPoint);
            return;
        }
        if (sculptMode !== 'none') {
            sculptTerrain(hitPoint, sculptMode, parseFloat(sliderSculptRadius.value));
            return;
        }

        const roadBrush = selectRoadBrush.value;
        if (roadBrush !== 'none') {
            if (roadBrush === 'road_asphalt' || roadBrush === 'road_sidewalk') {
                // Jalan raya / trotoar: tekan = titik awal, seret = pratinjau garis, lepas = bangun ruas (lihat pointerup)
                if (window.PandoraRoads) PandoraRoads.drag(hitPoint, !!event.shiftKey);
                return;
            }
            if (roadBrush === 'road_stone_floor') {
                if (typeof spawnStoneFloorGrid === 'function') {
                    spawnStoneFloorGrid(hitPoint);
                }
                return;
            }
            const roadRad = parseFloat(sliderRoadRadius.value);
            if (roadBrush === 'road_earth' || roadBrush === 'road_snow') {
                paintDirt(hitPoint, roadRad, parseFloat(document.getElementById('slider-dirt-thickness').value), false, roadBrush === 'road_snow' ? 1 : 0);
            } else {
                paintRoadOnTerrain(hitPoint, roadBrush, roadRad);
                if (roadBrush === 'remove') {
                    paintDirt(hitPoint, roadRad, 1, true);
                    if (typeof removeStoneFloorInRadius === 'function') {
                        removeStoneFloorInRadius(hitPoint, roadRad);
                    }
                }
            }
            if (roadBrush !== 'remove' && typeof removeGrassInRadius === 'function') {
                removeGrassInRadius(hitPoint, roadRad * 0.85);
            }
            return;
        }

        const waterBrush = (typeof selectWaterBrush !== 'undefined') ? selectWaterBrush.value : 'none';
        if (waterBrush !== 'none') {
            const waterRad = (typeof sliderWaterRadius !== 'undefined') ? (parseFloat(sliderWaterRadius.value) || 4.0) : 4.0;
            const mode = waterBrush === 'remove' ? 'erase' : 'paint';
            if (typeof paintWaterAt === 'function') {
                paintWaterAt(hitPoint, waterRad, mode);
            }
            return;
        }

        const fogBrush = (typeof selectFogBrush !== 'undefined') ? selectFogBrush.value : 'none';
        if (fogBrush !== 'none') {
            const fogRad = (typeof sliderFogRadius !== 'undefined') ? (parseFloat(sliderFogRadius.value) || 5.0) : 5.0;
            const mode = fogBrush === 'remove' ? 'erase' : 'paint';
            if (typeof paintFogAt === 'function') {
                paintFogAt(hitPoint, fogRad, mode);
            }
            return;
        }

        const grassBrush = selectGrassBrush.value;
        // Rumpun rumput tinggi berbunga berupa objek 3D (disimpan di sistem pakis)
        if (typeof isReedType === 'function' && isReedType(grassBrush)) {
            const radius = parseFloat(sliderGrassRadius.value) || 4.0;
            // Kepadatan 180 (default) di radius 4 ≈ 8 rumpun per tanam; Tinggi Rumput meninggikan helai
            const density = parseInt(sliderGrassDensity.value) || 180;
            const count = Math.max(1, Math.min(20, Math.round(radius * radius * 0.5 * density / 180)));
            placeFernsAt(hitPoint, grassBrush, { radius, count, heightScale: userGrassHeightSetting });
            return;
        }
        if (grassBrush !== 'none') {
            const radius = parseFloat(sliderGrassRadius.value);
            const userDensitySetting = parseInt(sliderGrassDensity.value);
            const colorAttr = instancedGrassMesh.geometry.attributes.instanceColor;
            let updated = false;

            let activeColor = greenColor;
            if (grassBrush === 'spawn_yellow') {
                activeColor = yellowColor;
            } else if (grassBrush === 'spawn_white') {
                activeColor = whiteColor;
            } else if (grassBrush === 'spawn_green_mix') {
                activeColor = greenMixColor;
            } else if (grassBrush === 'spawn_yellow_mix') {
                activeColor = yellowMixColor;
            }

            if (grassBrush === 'remove') {
                removeGrassInRadius(hitPoint, radius);
                if (typeof removeFernsInRadius === 'function') removeFernsInRadius(hitPoint, radius, true);
            } else {
                const currentCount = instancedGrassMesh ? instancedGrassMesh.count : maxGrassCapacity;
                for (let i = 0; i < currentCount; i++) {
                    if (grassActiveStates[i] === 1) {
                        const gx = grassCoordsX[i];
                        const gz = grassCoordsZ[i];
                        const gy = getTerrainHeightFast(gx, gz);

                        const dist3D = Math.hypot(gx - hitPoint.x, gy - hitPoint.y, gz - hitPoint.z);
                        if (dist3D <= radius) {
                            colorAttr.setXYZ(i, activeColor.r, activeColor.g, activeColor.b);
                            grassScalesArray[i] = (0.65 + Math.pow(Math.random(), 1.5) * 0.45) * userGrassHeightSetting;
                            updated = true;
                        }
                    }
                }

                const normalAtHit = getTerrainNormalAt(hitPoint.x, hitPoint.z);
                const slopeAtHit = 1.0 - normalAtHit.dot(worldUp);
                const slopeDensityMultiplier = 1.0 + slopeAtHit * 2.2;

                const desiredDensityCount = Math.floor(radius * radius * userDensitySetting * 0.08 * slopeDensityMultiplier);
                let spawnedInBrush = 0;
                let searchIdx = currentCount;

                for (let attempts = 0; attempts < maxGrassCapacity && spawnedInBrush < desiredDensityCount; attempts++) {
                    while (searchIdx < maxGrassCapacity && grassActiveStates[searchIdx] === 1) {
                        searchIdx++;
                    }
                    if (searchIdx >= maxGrassCapacity) break;
                    const i = searchIdx;
                    searchIdx++;

                    const r = Math.sqrt(Math.random()) * radius;
                    const theta = Math.random() * Math.PI * 2;

                    const newX = hitPoint.x + r * Math.cos(theta);
                    const newZ = hitPoint.z + r * Math.sin(theta);
                    const newY = getTerrainHeightFast(newX, newZ);

                    const dist3D = Math.hypot(newX - hitPoint.x, newY - hitPoint.y, newZ - hitPoint.z);

                    if (dist3D <= radius * 1.15 && Math.abs(newX) < groundSize / 2 && Math.abs(newZ) < groundSize / 2) {
                        grassActiveStates[i] = 1;
                        grassCoordsX[i] = newX;
                        grassCoordsZ[i] = newZ;
                        grassScalesArray[i] = (0.65 + Math.pow(Math.random(), 1.5) * 0.45) * userGrassHeightSetting;
                        colorAttr.setXYZ(i, activeColor.r, activeColor.g, activeColor.b);

                        spawnedInBrush++;
                        updated = true;
                    }
                }
            }

            if (updated) {
                colorAttr.needsUpdate = true;
                rebuildGrassTransforms();
            }
        }

        const rockBrush = (typeof selectRockBrush !== 'undefined') ? selectRockBrush.value : 'none';
        if (rockBrush !== 'none') {
            const radius = (typeof sliderRockRadius !== 'undefined') ? parseFloat(sliderRockRadius.value) : 4.0;
            if (rockBrush === 'spawn_moss' || rockBrush === 'erase_moss') {
                // Kuas lumut mengikuti batu yang ditunjuk, bukan tanah di belakangnya
                const rockHit = raycaster.intersectObjects(rocksList.concat(PandoraPlateaus.meshes), false)[0];
                paintRockMoss(rockHit ? rockHit.point : hitPoint, radius, rockBrush === 'erase_moss');
            } else if (rockBrush === 'remove') {
                removeRocksInRadius(hitPoint, radius);
            } else {
                placeRocksAt(hitPoint, rockBrush);
            }
            return;
        }

        const flowerBrush = (typeof selectFlowerBrush !== 'undefined') ? selectFlowerBrush.value : 'none';
        if (flowerBrush !== 'none') {
            const radius = (typeof sliderFlowerRadius !== 'undefined') ? parseFloat(sliderFlowerRadius.value) : 3.5;
            if (flowerBrush === 'remove') {
                removeFlowersInRadius(hitPoint, radius);
            } else {
                placeFlowersAt(hitPoint, flowerBrush);
            }
            return;
        }

        const fernBrush = (typeof selectFernBrush !== 'undefined') ? selectFernBrush.value : 'none';
        if (fernBrush !== 'none') {
            const radius = (typeof sliderFernRadius !== 'undefined') ? parseFloat(sliderFernRadius.value) : 3.5;
            if (fernBrush === 'remove') {
                removeFernsInRadius(hitPoint, radius);
            } else {
                placeFernsAt(hitPoint, fernBrush);
            }
            return;
        }

        const bushBrush = (typeof selectBushBrush !== 'undefined') ? selectBushBrush.value : 'none';
        if (bushBrush !== 'none') {
            const radius = (typeof sliderBushRadius !== 'undefined') ? parseFloat(sliderBushRadius.value) : 3.5;
            if (bushBrush === 'remove') {
                removeBushesInRadius(hitPoint, radius);
            } else {
                placeBushesAt(hitPoint, bushBrush);
            }
            return;
        }

        const butterflyBrush = (typeof selectButterflyBrush !== 'undefined') ? selectButterflyBrush.value : 'none';
        if (butterflyBrush !== 'none') {
            const radius = (typeof sliderButterflyRadius !== 'undefined') ? parseFloat(sliderButterflyRadius.value) : 4.0;
            if (butterflyBrush === 'remove') {
                removeButterfliesInRadius(hitPoint, radius);
            } else {
                placeButterfliesAt(hitPoint, butterflyBrush);
            }
            return;
        }

        const waterPlantBrush = (typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush) ? selectWaterPlantBrush.value : 'none';
        if (waterPlantBrush !== 'none') {
            const radius = (typeof sliderWaterPlantRadius !== 'undefined' && sliderWaterPlantRadius) ? (parseFloat(sliderWaterPlantRadius.value) || 3.0) : 3.0;
            if (waterPlantBrush === 'remove') {
                removeWaterPlantsInRadius(hitPoint, radius);
            } else {
                placeWaterPlantsAt(hitPoint, waterPlantBrush);
            }
            return;
        }
    }
}

let lastPointerActionTime = 0;
let selectionPointerDownInfo = null;
let isHoldingForCamera = false;
let lastFernSingleDragPos = null;

// Penempatan sekali klik, dijalankan dari pointerup setelah dipastikan bukan seret kamera.
// Mengembalikan true bila ada yang ditempatkan.
function performOneShotPlacement(hitPoint) {
    // Mode Player Spawn: Klik kiri = letakkan / pindahkan titik spawn player
    if (window.isPlayerSpawnModeActive && window.PlayerSpawnManager) {
        window.PlayerSpawnManager.setSpawnPosition(hitPoint.x, hitPoint.z);
        window.PlayerSpawnManager.togglePlacementMode(false);
        return true;
    }

    // Mode Trigger: Klik kiri = letakkan area trigger lalu keluar dari mode
    if (window.isTriggerPlacementActive) {
        const newTrigger = TriggerManager.create({ x: Math.round(hitPoint.x * 10) / 10, z: Math.round(hitPoint.z * 10) / 10 });
        TriggerManager.togglePlacement(false);
        TriggerPanel.select(newTrigger.id);
        return true;
    }

    // Mode Portal: Klik kiri = letakkan portal lalu keluar dari mode
    if (window.isPortalPlacementActive) {
        const newPortal = PortalManager.create({ x: Math.round(hitPoint.x * 10) / 10, z: Math.round(hitPoint.z * 10) / 10 });
        PortalManager.togglePlacement(false);
        PortalPanel.select(newPortal.id);
        return true;
    }

    // Mode Item Box Spawner: Klik kiri = letakkan item box di permukaan tanah
    if (window.isItemBoxSpawnerActive) {
        if (window.itemBoxManagerInstance) {
            window.itemBoxManagerInstance.createItemBox(hitPoint.x, hitPoint.z);
            window.itemBoxManagerInstance.updateCountUI();
        }
        return true;
    }

    const treeMode = selectTreeMode.value;
    if (treeMode !== 'none') {
        spawnTreeAtLocation(treeMode, hitPoint.x, hitPoint.z);
        return true;
    }

    const currentFoxSelect = (typeof selectFoxMode !== 'undefined' && selectFoxMode) ? selectFoxMode : (window.selectFoxMode || document.getElementById('select-fox-mode'));
    const foxMode = currentFoxSelect ? currentFoxSelect.value : 'none';
    if (foxMode !== 'none') {
        const pose = (typeof currentSpawnerPose === 'string') ? currentSpawnerPose : 'idle';
        if (typeof spawnFoxAtLocation === 'function') {
            spawnFoxAtLocation(foxMode, pose, hitPoint.x, hitPoint.z);
        }
        return true;
    }
    return false;
}

function isOneShotPlacementActive() {
    const foxSelect = (typeof selectFoxMode !== 'undefined' && selectFoxMode) ? selectFoxMode : (window.selectFoxMode || document.getElementById('select-fox-mode'));
    return !!(window.isPlayerSpawnModeActive || window.isTriggerPlacementActive || window.isPortalPlacementActive
        || window.isItemBoxSpawnerActive || selectTreeMode.value !== 'none' || (foxSelect && foxSelect.value !== 'none'));
}

let placementPointerDownInfo = null;

function handleCanvasPointerDown(e) {
    if (typeof isPlayMode !== 'undefined' && isPlayMode) return;
    if (e.target.tagName !== 'CANVAS') return;
    if (e.target.closest('#top-toolbar') || e.target.closest('#sidebar-left') || e.target.closest('#sidebar-right') || e.target.closest('.dock-trigger') || e.target.closest('.mode-banner') || e.target.closest('.play-hud') || e.target.closest('.fox-species-bar') || e.target.closest('#cinematic-bottom-panel')) return;
    if (typeof CinematicManager !== 'undefined' && (CinematicManager.isDraggingWaypoint || CinematicManager.isDragModeActive)) return;

    // Cegah double-trigger dari pointerdown + mousedown berturut-turut
    if (e.type === 'mousedown' && window.PointerEvent) return;
    const now = Date.now();
    if (now - lastPointerActionTime < 120) return;
    lastPointerActionTime = now;

    if (typeof updateMouseCoords === 'function') updateMouseCoords(e, mouse);
    else {
        mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
        mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
    }
    raycaster.setFromCamera(mouse, camera);

    // ==========================================
    // RIGHT CLICK (e.button === 2) -> HAPUS POHON / RUMPUT DI POINTER
    // ==========================================
    if (e.button === 2) {
        e.preventDefault();

        // 0. Mode Item Box Spawner: Klik kanan = hapus item box di pointer atau dekat klik
        if (window.isItemBoxSpawnerActive) {
            let deletedBox = false;
            if (window.itemBoxManagerInstance && window.itemBoxManagerInstance.boxes.length > 0) {
                const boxGroups = window.itemBoxManagerInstance.boxes.map(b => b.group).filter(Boolean);
                const boxHits = raycaster.intersectObjects(boxGroups, true);
                if (boxHits.length > 0) {
                    let hitMesh = boxHits[0].object;
                    while (hitMesh && hitMesh.parent && hitMesh.parent !== window.itemBoxManagerInstance.containerGroup) {
                        hitMesh = hitMesh.parent;
                    }
                    const foundBox = window.itemBoxManagerInstance.boxes.find(b => b.group === hitMesh);
                    if (foundBox) {
                        window.itemBoxManagerInstance.deleteItemBox(foundBox);
                        deletedBox = true;
                    }
                }
            }
            if (!deletedBox) {
                const groundHits = raycaster.intersectObject(ground);
                if (groundHits.length > 0) {
                    const pt = groundHits[0].point;
                    window.itemBoxManagerInstance.deleteItemBoxAtLocation(pt.x, pt.z, 3.0);
                }
            }
            if (e.stopPropagation) e.stopPropagation();
            return;
        }

        // 1. Mode Tree Spawner: Klik kanan = hapus pohon yang ada di pointer
        if (selectTreeMode.value !== 'none') {
            let deleted = false;
            if (typeof treesList !== 'undefined' && treesList.length > 0) {
                const treeHits = raycaster.intersectObjects(treesList, true);
                if (treeHits.length > 0) {
                    let rootTree = treeHits[0].object;
                    while (rootTree && rootTree.parent && rootTree.parent !== scene) {
                        rootTree = rootTree.parent;
                    }
                    const treeIdx = treesList.indexOf(rootTree);
                    if (treeIdx !== -1) {
                        saveState();
                        scene.remove(rootTree);
                        treesList.splice(treeIdx, 1);
                        if (selectedTreeIndex === treeIdx) {
                            selectedTreeIndex = treesList.length - 1;
                        } else if (selectedTreeIndex > treeIdx) {
                            selectedTreeIndex--;
                        }
                        refreshLayerUI();
                        updateEditorUI();
                        deleted = true;
                    }
                }
            }

            if (!deleted) {
                const groundHits = raycaster.intersectObject(ground);
                if (groundHits.length > 0) {
                    const pt = groundHits[0].point;
                    deleteTreeAtLocation(pt.x, pt.z, 4.0);
                }
            }
            if (e.stopPropagation) e.stopPropagation();
            return;
        }

        // Mode Fox Spawner: Klik kanan = hapus rubah di dekat kursor atau yang diklik
        const currentFoxSelect = (typeof selectFoxMode !== 'undefined' && selectFoxMode) ? selectFoxMode : (window.selectFoxMode || document.getElementById('select-fox-mode'));
        if (currentFoxSelect && currentFoxSelect.value !== 'none') {
            let deletedFox = false;
            if (typeof spawnedFoxesList !== 'undefined' && spawnedFoxesList.length > 0) {
                const foxRoots = spawnedFoxesList.map(f => f.root).filter(Boolean);
                const foxHits = raycaster.intersectObjects(foxRoots, true);
                if (foxHits.length > 0) {
                    for (let i = 0; i < foxHits.length; i++) {
                        const hitObj = foxHits[i].object;
                        const targetRoot = (hitObj.userData && hitObj.userData.foxRoot) ? hitObj.userData.foxRoot : hitObj;
                        const foxIdx = spawnedFoxesList.findIndex(f => f.root === targetRoot);
                        if (foxIdx !== -1) {
                            deleteFoxByIndex(foxIdx);
                            deletedFox = true;
                            break;
                        }
                    }
                }
            }
            if (!deletedFox) {
                const groundHits = raycaster.intersectObject(ground);
                if (groundHits.length > 0) {
                    const pt = groundHits[0].point;
                    if (typeof deleteFoxAtLocation === 'function') {
                        deleteFoxAtLocation(pt.x, pt.z, 3.5);
                    }
                }
            }
            if (e.stopPropagation) e.stopPropagation();
            return;
        }

        // 2. Mode Grass Brush: Klik kanan = hapus rumput dalam radius kursor
        if (selectGrassBrush.value !== 'none') {
            const groundHits = raycaster.intersectObject(ground);
            if (groundHits.length > 0) {
                saveState();
                isRightMouseDown = true;
                const radius = parseFloat(sliderGrassRadius.value) || 4.0;
                removeGrassInRadius(groundHits[0].point, radius);
                if (typeof removeFernsInRadius === 'function') removeFernsInRadius(groundHits[0].point, radius, true);
            }
            if (e.stopPropagation) e.stopPropagation();
            return;
        }

        // 3. Mode Road Brush: Klik kanan = hapus jalan setapak kembali ke rumput / hapus lantai batu
        if (selectRoadBrush.value !== 'none') {
            let hitPoint = null;
            const groundHits = raycaster.intersectObject(ground);
            if (groundHits.length > 0) hitPoint = groundHits[0].point;

            if (window.PandoraImportedObjects) {
                const importedHits = raycaster.intersectObject(PandoraImportedObjects.container(), true);
                if (importedHits.length > 0 && (!hitPoint || (groundHits.length > 0 && importedHits[0].distance < groundHits[0].distance))) {
                    hitPoint = importedHits[0].point;
                }
            }

            if (hitPoint && (selectRoadBrush.value === 'road_asphalt' || selectRoadBrush.value === 'road_sidewalk')) {
                // Klik kanan: hapus satu ruas jalan raya di bawah kursor
                if (window.PandoraRoads) {
                    if (PandoraRoads.isDrawing()) PandoraRoads.cancel();
                    saveState();
                    if (!PandoraRoads.removeAt(hitPoint)) undoStack.pop();
                }
                if (e.stopPropagation) e.stopPropagation();
                return;
            }
            if (hitPoint) {
                saveState();
                isRightMouseDown = true;
                const radius = parseFloat(sliderRoadRadius.value) || 4.0;
                paintRoadOnTerrain(hitPoint, 'remove', radius);
                if (typeof removeStoneFloorInRadius === 'function') {
                    removeStoneFloorInRadius(hitPoint, selectRoadBrush.value === 'road_stone_floor' ? 4.0 : radius);
                }
            }
            if (e.stopPropagation) e.stopPropagation();
            return;
        }

        // Mode Water Brush: Klik kanan = keringkan / hapus air
        if (typeof selectWaterBrush !== 'undefined' && selectWaterBrush.value !== 'none') {
            const groundHits = raycaster.intersectObject(ground);
            if (groundHits.length > 0) {
                saveState();
                isRightMouseDown = true;
                const radius = (typeof sliderWaterRadius !== 'undefined') ? (parseFloat(sliderWaterRadius.value) || 4.0) : 4.0;
                if (typeof paintWaterAt === 'function') {
                    paintWaterAt(groundHits[0].point, radius, 'erase');
                }
            }
            if (e.stopPropagation) e.stopPropagation();
            return;
        }

        // Mode Fog Brush: Klik kanan = hapus / tipiskan kabut
        if (typeof selectFogBrush !== 'undefined' && selectFogBrush.value !== 'none') {
            const groundHits = raycaster.intersectObject(ground);
            if (groundHits.length > 0) {
                saveState();
                isRightMouseDown = true;
                const radius = (typeof sliderFogRadius !== 'undefined') ? (parseFloat(sliderFogRadius.value) || 5.0) : 5.0;
                if (typeof paintFogAt === 'function') {
                    paintFogAt(groundHits[0].point, radius, 'erase');
                }
            }
            if (e.stopPropagation) e.stopPropagation();
            return;
        }

        // 4. Mode Rock Brush: Klik kanan = hapus bebatuan dalam radius kursor
        if (typeof selectRockBrush !== 'undefined' && selectRockBrush.value !== 'none') {
            const groundHits = raycaster.intersectObject(ground);
            if (groundHits.length > 0) {
                saveState();
                isRightMouseDown = true;
                const radius = (typeof sliderRockRadius !== 'undefined') ? (parseFloat(sliderRockRadius.value) || 4.0) : 4.0;
                removeRocksInRadius(groundHits[0].point, radius);
            }
            if (e.stopPropagation) e.stopPropagation();
            return;
        }

        // 5. Mode Flower Brush: Klik kanan = hapus bunga dalam radius kursor
        if (typeof selectFlowerBrush !== 'undefined' && selectFlowerBrush.value !== 'none') {
            const groundHits = raycaster.intersectObject(ground);
            if (groundHits.length > 0) {
                saveState();
                isRightMouseDown = true;
                const radius = (typeof sliderFlowerRadius !== 'undefined') ? (parseFloat(sliderFlowerRadius.value) || 3.5) : 3.5;
                removeFlowersInRadius(groundHits[0].point, radius);
            }
            if (e.stopPropagation) e.stopPropagation();
            return;
        }

        // 5b. Mode Fern Brush: Klik kanan = hapus pakis dalam radius kursor
        if (typeof selectFernBrush !== 'undefined' && selectFernBrush.value !== 'none') {
            const groundHits = raycaster.intersectObject(ground);
            if (groundHits.length > 0) {
                saveState();
                isRightMouseDown = true;
                const radius = (typeof sliderFernRadius !== 'undefined') ? (parseFloat(sliderFernRadius.value) || 3.5) : 3.5;
                removeFernsInRadius(groundHits[0].point, radius);
            }
            if (e.stopPropagation) e.stopPropagation();
            return;
        }

        // 5c. Mode Bush Brush: Klik kanan = hapus semak dalam radius kursor
        if (typeof selectBushBrush !== 'undefined' && selectBushBrush.value !== 'none') {
            const groundHits = raycaster.intersectObject(ground);
            if (groundHits.length > 0) {
                saveState();
                isRightMouseDown = true;
                const radius = (typeof sliderBushRadius !== 'undefined') ? (parseFloat(sliderBushRadius.value) || 3.5) : 3.5;
                removeBushesInRadius(groundHits[0].point, radius);
            }
            if (e.stopPropagation) e.stopPropagation();
            return;
        }

        // 6. Mode Butterfly Brush: Klik kanan = hapus kupu-kupu dalam radius kursor
        if (typeof selectButterflyBrush !== 'undefined' && selectButterflyBrush.value !== 'none') {
            const groundHits = raycaster.intersectObject(ground);
            if (groundHits.length > 0) {
                saveState();
                isRightMouseDown = true;
                const radius = (typeof sliderButterflyRadius !== 'undefined') ? (parseFloat(sliderButterflyRadius.value) || 4.0) : 4.0;
                removeButterfliesInRadius(groundHits[0].point, radius);
            }
            if (e.stopPropagation) e.stopPropagation();
            return;
        }

        // 7. Mode Tanaman Air: Klik kanan = hapus teratai / lemna dalam radius kursor
        if ((typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush && selectWaterPlantBrush.value !== 'none')) {
            const groundHits = raycaster.intersectObject(ground);
            if (groundHits.length > 0) {
                saveState();
                isRightMouseDown = true;
                const radius = (typeof sliderWaterPlantRadius !== 'undefined' && sliderWaterPlantRadius) ? (parseFloat(sliderWaterPlantRadius.value) || 3.0) : 3.0;
                removeWaterPlantsInRadius(groundHits[0].point, radius);
            }
            if (e.stopPropagation) e.stopPropagation();
            return;
        }

        return;
    }

    // ==========================================
    // LEFT CLICK (e.button === 0) -> SPAWN / PAINT
    // ==========================================
    if (e.button === 0) {
        const toolActive = isSpawnerToolActive();

        // Seleksi objek (musuh, trigger, portal, pohon, batu) TIDAK dijalankan di sini: menekan tombol bisa
        // berarti mulai memutar kamera. Seleksi baru terjadi di pointerup bila ternyata klik cepat.

        // Penempatan sekali klik (titik spawn, trigger, portal, item box, pohon, musuh) juga menunggu
        // pointerup: memutar kamera dengan spawner aktif tidak boleh menaruh objek.
        if (isOneShotPlacementActive()) {
            placementPointerDownInfo = { x: e.clientX, y: e.clientY, time: performance.now() };
            return;
        }

        const intersects = raycaster.intersectObject(ground);
        if (intersects.length > 0) {
            const hitPoint = intersects[0].point;

            if (selectTerrainMode.value !== 'none' || selectRoadBrush.value !== 'none' || (typeof selectWaterBrush !== 'undefined' && selectWaterBrush.value !== 'none') || (typeof selectFogBrush !== 'undefined' && selectFogBrush.value !== 'none') || selectGrassBrush.value !== 'none' || (typeof selectRockBrush !== 'undefined' && selectRockBrush.value !== 'none') || (typeof selectFlowerBrush !== 'undefined' && selectFlowerBrush.value !== 'none') || (typeof selectFernBrush !== 'undefined' && selectFernBrush.value !== 'none') || (typeof selectBushBrush !== 'undefined' && selectBushBrush.value !== 'none') || (typeof selectButterflyBrush !== 'undefined' && selectButterflyBrush.value !== 'none') || (typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush && selectWaterPlantBrush.value !== 'none')) {
                saveState();
                isMouseDown = true;
                if (typeof selectFernBrush !== 'undefined' && selectFernBrush.value === 'spawn_fern_single') {
                    lastFernSingleDragPos = hitPoint.clone();
                }
                // Pahat lanjutan butuh titik awal sapuan (ratakan, tanjakan)
                if (selectTerrainMode.value !== 'none' && !selectTerrainMode.value.startsWith('shape_') && typeof beginSculptStroke === 'function') {
                    beginSculptStroke(hitPoint, selectTerrainMode.value);
                }
                if (typeof controls !== 'undefined') controls.enabled = false;
                handleBrushAction(e);
                if (e.stopPropagation) e.stopPropagation();
                return;
            }
        }

        // 3. Selection Tracker: Jika tidak ada mode brush aktif, catat titik pointerdown untuk bedakan Click vs Hold
        if (!toolActive) {
            selectionPointerDownInfo = {
                x: e.clientX,
                y: e.clientY,
                time: performance.now(),
                target: e.target
            };
            isHoldingForCamera = false;
            // PENTING: JANGAN panggil e.stopPropagation() agar OrbitControls bebas menggerakkan kamera editor jika user melakukan on-hold / drag!
            return;
        }
    }
}

window.addEventListener('pointerdown', handleCanvasPointerDown);
window.addEventListener('mousedown', handleCanvasPointerDown);

// ==========================================
// 10B. 3D DYNAMIC BRUSH & SPAWNER RETICLE OUTLINE
// ==========================================
const brushReticleGroup = new THREE.Group();
brushReticleGroup.visible = false;
scene.add(brushReticleGroup);

// 1. Cincin Luar Glowing Utama (Outer Ring Outline)
const reticleOuterGeo = new THREE.RingGeometry(0.96, 1.0, 64);
reticleOuterGeo.rotateX(-Math.PI / 2);
const reticleOuterMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.95,
    depthWrite: false
});
const reticleOuterMesh = new THREE.Mesh(reticleOuterGeo, reticleOuterMat);
reticleOuterMesh.renderOrder = 999;
brushReticleGroup.add(reticleOuterMesh);

// 2. Area Dalam Semi-Transparan (Fill Indicator)
const reticleFillGeo = new THREE.RingGeometry(0.02, 0.96, 64);
reticleFillGeo.rotateX(-Math.PI / 2);
const reticleFillMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.14,
    depthWrite: false
});
const reticleFillMesh = new THREE.Mesh(reticleFillGeo, reticleFillMat);
reticleFillMesh.renderOrder = 998;
brushReticleGroup.add(reticleFillMesh);

// 3. Titik Tengah Akurat (Center Precision Dot)
const reticleCenterGeo = new THREE.CircleGeometry(0.12, 16);
reticleCenterGeo.rotateX(-Math.PI / 2);
const reticleCenterMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.95,
    depthWrite: false
});
const reticleCenterMesh = new THREE.Mesh(reticleCenterGeo, reticleCenterMat);
reticleCenterMesh.renderOrder = 1000;
brushReticleGroup.add(reticleCenterMesh);

// 4. Tree Spawner Planting Reticle & Silhouette
const treeReticleGroup = new THREE.Group();
treeReticleGroup.visible = false;
brushReticleGroup.add(treeReticleGroup);

// Lingkaran footprint batang pohon
const treeTrunkFootprintGeo = new THREE.RingGeometry(0.24, 0.32, 24);
treeTrunkFootprintGeo.rotateX(-Math.PI / 2);
const treeTrunkFootprintMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85,
    depthWrite: false
});
const treeTrunkFootprintMesh = new THREE.Mesh(treeTrunkFootprintGeo, treeTrunkFootprintMat);
treeTrunkFootprintMesh.renderOrder = 1001;
treeReticleGroup.add(treeTrunkFootprintMesh);

// Preview siluet kanopi pohon (wireframe)
const treeCrownPreviewGeo = new THREE.ConeGeometry(1.1, 2.2, 7);
treeCrownPreviewGeo.translate(0, 1.4, 0);
const treeCrownPreviewMat = new THREE.MeshBasicMaterial({
    color: 0x22c55e,
    wireframe: true,
    transparent: true,
    opacity: 0.38,
    depthWrite: false
});
const treeCrownPreviewMesh = new THREE.Mesh(treeCrownPreviewGeo, treeCrownPreviewMat);
treeCrownPreviewMesh.renderOrder = 1002;
treeReticleGroup.add(treeCrownPreviewMesh);

function updateBrushReticle(hitPoint, normal) {
    // Kuas Terra Paint menggambar cincinnya sendiri di shader landscape (mengikuti lekuk tanah)
    if ((window.TerraPaint && TerraPaint.isActive()) || (window.ForestKit && ForestKit.isActive()) || (typeof isPlayMode !== 'undefined' && isPlayMode) || (typeof CinematicManager !== 'undefined' && CinematicManager.isPlaying)) {
        brushReticleGroup.visible = false;
        return;
    }

    const sculptMode = selectTerrainMode.value;
    const roadBrush = selectRoadBrush.value;
    const waterBrush = (typeof selectWaterBrush !== 'undefined') ? selectWaterBrush.value : 'none';
    const grassBrush = selectGrassBrush.value;
    const rockBrush = (typeof selectRockBrush !== 'undefined') ? selectRockBrush.value : 'none';
    const flowerBrush = (typeof selectFlowerBrush !== 'undefined') ? selectFlowerBrush.value : 'none';
    const fernBrush = (typeof selectFernBrush !== 'undefined') ? selectFernBrush.value : 'none';
    const butterflyBrush = (typeof selectButterflyBrush !== 'undefined') ? selectButterflyBrush.value : 'none';
    const waterPlantBrush = (typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush) ? selectWaterPlantBrush.value : 'none';
    const fogBrush = (typeof selectFogBrush !== 'undefined') ? selectFogBrush.value : 'none';
    const treeMode = selectTreeMode.value;

    const isActive = (sculptMode !== 'none' || roadBrush !== 'none' || waterBrush !== 'none' || grassBrush !== 'none' || rockBrush !== 'none' || flowerBrush !== 'none' || fernBrush !== 'none' || butterflyBrush !== 'none' || waterPlantBrush !== 'none' || fogBrush !== 'none' || treeMode !== 'none');
    if (!isActive || !hitPoint) {
        brushReticleGroup.visible = false;
        return;
    }

    brushReticleGroup.visible = true;
    brushReticleGroup.position.set(hitPoint.x, hitPoint.y + 0.05, hitPoint.z);

    // Selaraskan kemiringan ring mengikuti lereng permukaan tanah
    if (normal) {
        const alignQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
        brushReticleGroup.quaternion.copy(alignQuat);
    } else {
        brushReticleGroup.quaternion.identity();
    }

    let radius = 1.0;
    let colorHex = 0x38bdf8;
    treeReticleGroup.visible = false;

    if (sculptMode !== 'none') {
        radius = parseFloat(sliderSculptRadius.value) || 5.0;
        if (sculptMode === 'raise') colorHex = 0x38bdf8;       // Biru muda cerah (Naikkan tanah)
        else if (sculptMode === 'lower') colorHex = 0xf97316;  // Oranye merah (Turunkan lembah)
        else colorHex = 0xeab308;                              // Kuning emas (Ratakan tanah)
    } else if (roadBrush !== 'none') {
        if (roadBrush === 'road_asphalt' || roadBrush === 'road_sidewalk') {
            radius = (window.PandoraRoads) ? PandoraRoads.halfWidth() : 3.6;
            colorHex = 0xff9a1f;
            if (window.PandoraRoads) {
                const sn = PandoraRoads.snapPreview(hitPoint, false);
                brushReticleGroup.position.set(sn.x, getTerrainHeightFast(sn.x, sn.z) + 0.08, sn.z);
                if (sn.kind !== 'free') colorHex = 0x22d3ee; // menempel ke simpul / jalan lain
            }
            brushReticleGroup.quaternion.identity();
        } else if (roadBrush === 'road_stone_floor') {
            const sz = (typeof StoneFloorBrush !== 'undefined' && StoneFloorBrush.getGridSize) ? StoneFloorBrush.getGridSize() : 4;
            const TILE = (typeof StoneFloorBrush !== 'undefined' && StoneFloorBrush.getActiveTileSize) ? StoneFloorBrush.getActiveTileSize() : 3.50;
            // Radius reticle mengikuti ukuran ubin dan grid (sz * TILE) / 2
            radius = (sz * TILE) * 0.5;
            colorHex = 0x38bdf8;
            const snapX = Math.round(hitPoint.x / TILE) * TILE;
            const snapZ = Math.round(hitPoint.z / TILE) * TILE;
            brushReticleGroup.position.set(snapX, hitPoint.y + 0.05, snapZ);
            brushReticleGroup.quaternion.identity(); // Selalu datar horizontal
        } else {
            radius = parseFloat(sliderRoadRadius.value) || 4.0;
            if (roadBrush === 'road_clay') colorHex = 0xb46b3f;      // Terakota tanah liat PBR
            else if (roadBrush === 'road_green') colorHex = 0x84cc16; // Hijau berlumut
            else if (roadBrush === 'road_snow') colorHex = 0xe0f2fe;  // Putih salju
            else if (roadBrush === 'remove') colorHex = 0xef4444;     // Merah hapus jalan
            else colorHex = 0xf59e0b;                                 // Amber jalan tanah coklat
        }
    } else if (waterBrush !== 'none') {
        radius = (typeof sliderWaterRadius !== 'undefined') ? (parseFloat(sliderWaterRadius.value) || 4.0) : 4.0;
        if (waterBrush === 'remove') colorHex = 0xef4444;        // Merah hapus air
        else colorHex = 0x06b6d4;                                // Cyan toska air jernih Genshin
    } else if (grassBrush !== 'none') {
        radius = parseFloat(sliderGrassRadius.value) || 4.0;
        if (grassBrush === 'remove') colorHex = 0xef4444;       // Merah hapus rumput
        else if (grassBrush === 'spawn_yellow' || grassBrush === 'spawn_yellow_mix') colorHex = 0xfacc15; // Kuning emas padang rumput
        else if (grassBrush === 'spawn_white') colorHex = 0xf8fafc; // Putih salju
        else if (grassBrush === 'spawn_reed_crocosmia') colorHex = 0xf08028; // Jingga lembut marigold
        else if (grassBrush === 'spawn_reed_golden') colorHex = 0xebba28;    // Kuning lembut dandelion
        else if (grassBrush === 'spawn_reed_tall') colorHex = 0x52b314;      // Hijau rumput tinggi (senada rumput hijau)
        else colorHex = 0x10b981;                               // Hijau zamrud rumput segar
    } else if (rockBrush !== 'none') {
        radius = (typeof sliderRockRadius !== 'undefined') ? (parseFloat(sliderRockRadius.value) || 4.0) : 4.0;
        if (rockBrush === 'remove') colorHex = 0xef4444;       // Merah hapus batu
        else if (rockBrush === 'spawn_boulder') colorHex = 0x475569; // Slate gelap boulder
        else colorHex = 0x94a3b8;                              // Abu-abu terang batu anime
    } else if (flowerBrush !== 'none') {
        radius = (typeof sliderFlowerRadius !== 'undefined') ? (parseFloat(sliderFlowerRadius.value) || 3.5) : 3.5;
        if (flowerBrush === 'remove') colorHex = 0xef4444;
        else if (flowerBrush === 'spawn_flower_yellow') colorHex = 0xfacc15;
        else colorHex = 0xf59e0b;
    } else if (fernBrush !== 'none') {
        radius = (typeof sliderFernRadius !== 'undefined') ? (parseFloat(sliderFernRadius.value) || 3.5) : 3.5;
        if (fernBrush === 'remove') colorHex = 0xef4444;
        else if (fernBrush === 'spawn_fern_golden') colorHex = 0xf59e0b;
        else colorHex = 0x22c55e;
    } else if (butterflyBrush !== 'none') {
        radius = (typeof sliderButterflyRadius !== 'undefined') ? (parseFloat(sliderButterflyRadius.value) || 4.0) : 4.0;
        if (butterflyBrush === 'remove') colorHex = 0xef4444;
        else if (butterflyBrush === 'spawn_butterfly_cyan') colorHex = 0x06b6d4;
        else colorHex = 0xa855f7;
    } else if (waterPlantBrush !== 'none') {
        radius = (typeof sliderWaterPlantRadius !== 'undefined' && sliderWaterPlantRadius) ? (parseFloat(sliderWaterPlantRadius.value) || 3.0) : 3.0;
        colorHex = waterPlantBrush === 'remove' ? 0xef4444 : waterPlantBrush === 'spawn_lemna' ? 0x84cc16 : waterPlantBrush === 'spawn_lily_pink' ? 0xf472b6 : 0x4ade80;
        // Lingkaran kuas di permukaan air, bukan di dasar
        const wInfo = window.PandoraWaterPlants ? PandoraWaterPlants.waterAt(hitPoint.x, hitPoint.z) : null;
        if (wInfo && wInfo.y > hitPoint.y) { brushReticleGroup.position.y = wInfo.y + 0.03; brushReticleGroup.quaternion.identity(); }
    } else if (fogBrush !== 'none') {
        radius = (typeof sliderFogRadius !== 'undefined') ? (parseFloat(sliderFogRadius.value) || 5.0) : 5.0;
        if (fogBrush === 'remove') colorHex = 0xef4444;
        else colorHex = 0x9fb4c4;
    } else if (treeMode !== 'none') {
        radius = 1.8; // Radius tajuk pohon rata-rata
        treeReticleGroup.visible = true;
        const tLower = treeMode.toLowerCase();
        if (tLower.includes('yellow')) colorHex = 0xfacc15;      // Kuning emas birch
        else if (tLower.includes('teal')) colorHex = 0x14b8a6;    // Teal toska birch
        else if (tLower.includes('red') || tLower.includes('autumn')) colorHex = 0xf97316; // Oranye kemerahan autumn
        else if (tLower.includes('pine')) colorHex = 0x059669;   // Hijau cemara pine
        else colorHex = 0x22c55e;                                 // Hijau oak klasik
        treeCrownPreviewMat.color.setHex(colorHex);
    }

    reticleOuterMesh.scale.set(radius, 1, radius);
    reticleFillMesh.scale.set(radius, 1, radius);
    reticleOuterMat.color.setHex(colorHex);
    reticleFillMat.color.setHex(colorHex);
}

function handleCanvasPointerMove(e) {
    if (typeof isPlayMode !== 'undefined' && isPlayMode) {
        if (brushReticleGroup.visible) brushReticleGroup.visible = false;
        return;
    }

    if (selectionPointerDownInfo) {
        const dist = Math.hypot(e.clientX - selectionPointerDownInfo.x, e.clientY - selectionPointerDownInfo.y);
        if (dist > 5 || (performance.now() - selectionPointerDownInfo.time) > 280) {
            isHoldingForCamera = true; // Terdeteksi On-Hold / Drag untuk gerakkan kamera editor
        }
    }

    if (typeof CinematicManager !== 'undefined' && CinematicManager.isPlaying) {
        if (brushReticleGroup.visible) brushReticleGroup.visible = false;
        return;
    }

    // Raycast kursor mouse untuk outline reticle instan di canvas
    if (typeof updateMouseCoords === 'function') updateMouseCoords(e, mouse);
    else {
        mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
        mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
    }
    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObject(ground);

    if (intersects.length > 0) {
        const hit = intersects[0];
        const normal = hit.face ? hit.face.normal : getTerrainNormalAt(hit.point.x, hit.point.z);
        updateBrushReticle(hit.point, normal);
    } else {
        if (brushReticleGroup.visible) brushReticleGroup.visible = false;
    }

    // Left mouse drag (Sculpt, Road paint, Water paint, Grass paint, Rock paint, Flower paint, Fern paint, Bush paint, Butterfly paint, Fog paint)
    if (isMouseDown && (selectTerrainMode.value !== 'none' || selectRoadBrush.value !== 'none' || (typeof selectWaterBrush !== 'undefined' && selectWaterBrush.value !== 'none') || (typeof selectFogBrush !== 'undefined' && selectFogBrush.value !== 'none') || selectGrassBrush.value !== 'none' || (typeof selectRockBrush !== 'undefined' && selectRockBrush.value !== 'none') || (typeof selectFlowerBrush !== 'undefined' && selectFlowerBrush.value !== 'none') || (typeof selectFernBrush !== 'undefined' && selectFernBrush.value !== 'none') || (typeof selectBushBrush !== 'undefined' && selectBushBrush.value !== 'none') || (typeof selectButterflyBrush !== 'undefined' && selectButterflyBrush.value !== 'none') || (typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush && selectWaterPlantBrush.value !== 'none'))) {
        if (typeof selectRockBrush !== 'undefined' && selectRockBrush.value !== 'none') {
            if (selectRockBrush.value === 'remove' || Math.random() > 0.65) {
                handleBrushAction(e);
            }
        } else if (typeof selectFlowerBrush !== 'undefined' && selectFlowerBrush.value !== 'none') {
            if (selectFlowerBrush.value === 'remove' || Math.random() > 0.65) {
                handleBrushAction(e);
            }
        } else if (typeof selectFernBrush !== 'undefined' && selectFernBrush.value !== 'none') {
            if (selectFernBrush.value === 'remove') {
                handleBrushAction(e);
            } else if (selectFernBrush.value === 'spawn_fern_single') {
                // Untuk Helai Tunggal, cegah spawn ganda akibat getaran kursor / micro-drag saat klik
                const intersects = raycaster.intersectObject(ground);
                if (intersects.length > 0) {
                    const hitPt = intersects[0].point;
                    if (!lastFernSingleDragPos || lastFernSingleDragPos.distanceTo(hitPt) > 2.0) {
                        lastFernSingleDragPos = hitPt.clone();
                        handleBrushAction(e);
                    }
                }
            } else if (Math.random() > 0.65) {
                handleBrushAction(e);
            }
        } else if (typeof selectBushBrush !== 'undefined' && selectBushBrush.value !== 'none') {
            if (selectBushBrush.value === 'remove' || Math.random() > 0.65) {
                handleBrushAction(e);
            }
        } else if (typeof selectButterflyBrush !== 'undefined' && selectButterflyBrush.value !== 'none') {
            if (selectButterflyBrush.value === 'remove' || Math.random() > 0.78) {
                handleBrushAction(e);
            }
        } else if ((typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush && selectWaterPlantBrush.value !== 'none')) {
            if (selectWaterPlantBrush.value === 'remove' || Math.random() > 0.7) {
                handleBrushAction(e);
            }
        } else if (typeof isReedType === 'function' && isReedType(selectGrassBrush.value)) {
            // Rumpun reed jauh lebih berat dari helai rumput instanced, jadi drag ditanam lebih jarang
            if (Math.random() > 0.65) handleBrushAction(e);
        } else {
            handleBrushAction(e);
        }
    }

    // Right mouse drag (Grass erase, Road erase, Water erase, Rock erase, Flower erase, Fern erase, Butterfly erase)
    if (isRightMouseDown && intersects.length > 0) {
        const hitPoint = intersects[0].point;
        if (selectGrassBrush.value !== 'none') {
            const radius = parseFloat(sliderGrassRadius.value) || 4.0;
            removeGrassInRadius(hitPoint, radius);
            if (typeof removeFernsInRadius === 'function') removeFernsInRadius(hitPoint, radius, true);
        } else if (selectRoadBrush.value !== 'none') {
            const radius = parseFloat(sliderRoadRadius.value) || 4.0;
            paintRoadOnTerrain(hitPoint, 'remove', radius);
            paintDirt(hitPoint, radius, 1, true);
            if (typeof removeStoneFloorInRadius === 'function') {
                removeStoneFloorInRadius(hitPoint, selectRoadBrush.value === 'road_stone_floor' ? 4.0 : radius);
            }
        } else if (typeof selectWaterBrush !== 'undefined' && selectWaterBrush.value !== 'none') {
            const radius = (typeof sliderWaterRadius !== 'undefined') ? (parseFloat(sliderWaterRadius.value) || 4.0) : 4.0;
            if (typeof paintWaterAt === 'function') {
                paintWaterAt(hitPoint, radius, 'erase');
            }
        } else if (typeof selectRockBrush !== 'undefined' && selectRockBrush.value !== 'none') {
            const radius = (typeof sliderRockRadius !== 'undefined') ? (parseFloat(sliderRockRadius.value) || 4.0) : 4.0;
            removeRocksInRadius(hitPoint, radius);
        } else if (typeof selectFlowerBrush !== 'undefined' && selectFlowerBrush.value !== 'none') {
            const radius = (typeof sliderFlowerRadius !== 'undefined') ? (parseFloat(sliderFlowerRadius.value) || 3.5) : 3.5;
            removeFlowersInRadius(hitPoint, radius);
        } else if (typeof selectFernBrush !== 'undefined' && selectFernBrush.value !== 'none') {
            const radius = (typeof sliderFernRadius !== 'undefined') ? (parseFloat(sliderFernRadius.value) || 3.5) : 3.5;
            removeFernsInRadius(hitPoint, radius);
        } else if (typeof selectBushBrush !== 'undefined' && selectBushBrush.value !== 'none') {
            const radius = (typeof sliderBushRadius !== 'undefined') ? (parseFloat(sliderBushRadius.value) || 3.5) : 3.5;
            removeBushesInRadius(hitPoint, radius);
        } else if (typeof selectButterflyBrush !== 'undefined' && selectButterflyBrush.value !== 'none') {
            const radius = (typeof sliderButterflyRadius !== 'undefined') ? (parseFloat(sliderButterflyRadius.value) || 4.0) : 4.0;
            removeButterfliesInRadius(hitPoint, radius);
        } else if ((typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush && selectWaterPlantBrush.value !== 'none')) {
            const radius = (typeof sliderWaterPlantRadius !== 'undefined' && sliderWaterPlantRadius) ? (parseFloat(sliderWaterPlantRadius.value) || 3.0) : 3.0;
            removeWaterPlantsInRadius(hitPoint, radius);
        } else if (typeof selectFogBrush !== 'undefined' && selectFogBrush.value !== 'none') {
            const radius = (typeof sliderFogRadius !== 'undefined') ? (parseFloat(sliderFogRadius.value) || 5.0) : 5.0;
            if (typeof paintFogAt === 'function') {
                paintFogAt(hitPoint, radius, 'erase');
            }
        }
    }
}

window.addEventListener('pointermove', handleCanvasPointerMove);
window.addEventListener('mousemove', handleCanvasPointerMove);

window.addEventListener('mouseleave', () => {
    brushReticleGroup.visible = false;
    if (typeof endSculptStroke === 'function') endSculptStroke();
    if (window.PandoraRoads && PandoraRoads.isDrawing()) {
        PandoraRoads.cancel();
        if (typeof undoStack !== 'undefined') undoStack.pop();
    }
    isMouseDown = false;
    isRightMouseDown = false;
    lastFernSingleDragPos = null;
    if (typeof resetWaterStroke === 'function') resetWaterStroke();
    if (typeof endFogStroke === 'function') endFogStroke();
    if (typeof resetStoneFloorStroke === 'function') resetStoneFloorStroke();
});

// Update ukuran reticle saat slider radius digeser
if (typeof sliderSculptRadius !== 'undefined') {
    sliderSculptRadius.addEventListener('input', () => {
        if (selectTerrainMode.value !== 'none') {
            const r = parseFloat(sliderSculptRadius.value) || 5.0;
            reticleOuterMesh.scale.set(r, 1, r);
            reticleFillMesh.scale.set(r, 1, r);
        }
    });
}

if (typeof sliderRoadRadius !== 'undefined') {
    sliderRoadRadius.addEventListener('input', () => {
        if (selectRoadBrush.value !== 'none') {
            const r = parseFloat(sliderRoadRadius.value) || 4.0;
            reticleOuterMesh.scale.set(r, 1, r);
            reticleFillMesh.scale.set(r, 1, r);
        }
    });
}

if (typeof sliderWaterRadius !== 'undefined') {
    sliderWaterRadius.addEventListener('input', () => {
        if (typeof selectWaterBrush !== 'undefined' && selectWaterBrush.value !== 'none') {
            const r = parseFloat(sliderWaterRadius.value) || 4.0;
            reticleOuterMesh.scale.set(r, 1, r);
            reticleFillMesh.scale.set(r, 1, r);
        }
    });
}

if (typeof sliderGrassRadius !== 'undefined') {
    sliderGrassRadius.addEventListener('input', () => {
        if (selectGrassBrush.value !== 'none') {
            const r = parseFloat(sliderGrassRadius.value) || 4.0;
            reticleOuterMesh.scale.set(r, 1, r);
            reticleFillMesh.scale.set(r, 1, r);
        }
    });
}

if (typeof sliderRockRadius !== 'undefined') {
    sliderRockRadius.addEventListener('input', () => {
        if (typeof selectRockBrush !== 'undefined' && selectRockBrush.value !== 'none') {
            const r = parseFloat(sliderRockRadius.value) || 4.0;
            reticleOuterMesh.scale.set(r, 1, r);
            reticleFillMesh.scale.set(r, 1, r);
        }
    });
}

if (typeof sliderFlowerRadius !== 'undefined') {
    sliderFlowerRadius.addEventListener('input', () => {
        if (typeof selectFlowerBrush !== 'undefined' && selectFlowerBrush.value !== 'none') {
            const r = parseFloat(sliderFlowerRadius.value) || 3.5;
            reticleOuterMesh.scale.set(r, 1, r);
            reticleFillMesh.scale.set(r, 1, r);
        }
    });
}

if (typeof sliderFernRadius !== 'undefined') {
    sliderFernRadius.addEventListener('input', () => {
        if (typeof selectFernBrush !== 'undefined' && selectFernBrush.value !== 'none') {
            const r = parseFloat(sliderFernRadius.value) || 3.5;
            reticleOuterMesh.scale.set(r, 1, r);
            reticleFillMesh.scale.set(r, 1, r);
        }
    });
}

if (typeof sliderBushRadius !== 'undefined') {
    sliderBushRadius.addEventListener('input', () => {
        if (typeof selectBushBrush !== 'undefined' && selectBushBrush.value !== 'none') {
            const r = parseFloat(sliderBushRadius.value) || 3.5;
            reticleOuterMesh.scale.set(r, 1, r);
            reticleFillMesh.scale.set(r, 1, r);
        }
    });
}

if (typeof sliderButterflyRadius !== 'undefined') {
    sliderButterflyRadius.addEventListener('input', () => {
        if (typeof selectButterflyBrush !== 'undefined' && selectButterflyBrush.value !== 'none') {
            const r = parseFloat(sliderButterflyRadius.value) || 4.0;
            reticleOuterMesh.scale.set(r, 1, r);
            reticleFillMesh.scale.set(r, 1, r);
        }
    });
}

if (typeof sliderWaterPlantRadius !== 'undefined' && sliderWaterPlantRadius) {
    sliderWaterPlantRadius.addEventListener('input', () => {
        if (typeof selectWaterPlantBrush !== 'undefined' && selectWaterPlantBrush && selectWaterPlantBrush.value !== 'none') {
            const r = parseFloat(sliderWaterPlantRadius.value) || 3.0;
            reticleOuterMesh.scale.set(r, 1, r);
            reticleFillMesh.scale.set(r, 1, r);
        }
    });
}

if (typeof sliderFogRadius !== 'undefined') {
    sliderFogRadius.addEventListener('input', () => {
        if (typeof selectFogBrush !== 'undefined' && selectFogBrush.value !== 'none') {
            const r = parseFloat(sliderFogRadius.value) || 5.0;
            reticleOuterMesh.scale.set(r, 1, r);
            reticleFillMesh.scale.set(r, 1, r);
        }
    });
}

function handleCanvasPointerUp(e) {
    if (typeof isPlayMode !== 'undefined' && isPlayMode) return;
    if (typeof endSculptStroke === 'function') endSculptStroke();
    if (isMouseDown && selectTerrainMode.value !== 'none') {
        groundGeo.computeVertexNormals();
        updateTreesAndGrassPositions();
        if (typeof syncWaterGeometryWithTerrain === 'function') syncWaterGeometryWithTerrain();
        if (window.PandoraRoads) PandoraRoads.refresh(); // jalan raya ikut lekuk tanah baru
    }
    if (window.PandoraRoads && PandoraRoads.isDrawing()) {
        // Ruas terlalu pendek / batal: buang snapshot undo yang diambil saat pointerdown
        if (!PandoraRoads.end() && typeof undoStack !== 'undefined') undoStack.pop();
    }
    isMouseDown = false;
    isRightMouseDown = false;
    lastFernSingleDragPos = null;
    if (typeof resetWaterStroke === 'function') resetWaterStroke();
    if (typeof endFogStroke === 'function') endFogStroke();
    if (typeof resetStoneFloorStroke === 'function') resetStoneFloorStroke();
    updateToolControlsState();

    // Penempatan sekali klik: hanya jika klik cepat, bukan seret kamera
    if (placementPointerDownInfo) {
        const info = placementPointerDownInfo;
        placementPointerDownInfo = null;
        const endX = (e && typeof e.clientX === 'number') ? e.clientX : info.x;
        const endY = (e && typeof e.clientY === 'number') ? e.clientY : info.y;
        // Geser > 6 px = memutar kamera. Waktu dilonggarkan: saat menaruh objek orang sering menahan klik sedikit lebih lama
        const isTap = Math.hypot(endX - info.x, endY - info.y) <= 6 && (performance.now() - info.time) <= 500;
        if (isTap && isOneShotPlacementActive()) {
            if (typeof updateMouseCoords === 'function') updateMouseCoords({ clientX: endX, clientY: endY }, mouse);
            else {
                mouse.x = (endX / window.innerWidth) * 2 - 1;
                mouse.y = -(endY / window.innerHeight) * 2 + 1;
            }
            raycaster.setFromCamera(mouse, camera);
            const groundHits = raycaster.intersectObject(ground);
            if (groundHits.length > 0) performOneShotPlacement(groundHits[0].point);
        }
    }

    // Seleksi & Fokus Objek HANYA dieksekusi jika Klik Cepat (Tap), BUKAN saat On-Hold / Drag Kamera
    if (selectionPointerDownInfo) {
        const info = selectionPointerDownInfo;
        selectionPointerDownInfo = null; // Segera konsumsi agar tidak double-trigger oleh mouseup
        const endX = (e && typeof e.clientX === 'number') ? e.clientX : info.x;
        const endY = (e && typeof e.clientY === 'number') ? e.clientY : info.y;
        const dist = Math.hypot(endX - info.x, endY - info.y);
        const duration = performance.now() - info.time;
        const wasHoldOrDrag = isHoldingForCamera || dist > 6 || duration > 320;
        isHoldingForCamera = false;

        if (!wasHoldOrDrag && !(typeof CinematicManager !== 'undefined' && CinematicManager.isPlaying)) {
            if (typeof updateMouseCoords === 'function') updateMouseCoords({ clientX: endX, clientY: endY }, mouse);
            else {
                mouse.x = (endX / window.innerWidth) * 2 - 1;
                mouse.y = -(endY / window.innerHeight) * 2 + 1;
            }
            raycaster.setFromCamera(mouse, camera);

            // 1. Cek Titik Waypoint Kamera Cinematic terlebih dahulu
            let handled = false;
            if (typeof CinematicManager !== 'undefined' && !CinematicManager.isDrawingMode && !CinematicManager.isDrawingFoxMode && CinematicManager.pathGroup && CinematicManager.pathGroup.visible) {
                const camHits = raycaster.intersectObjects(CinematicManager.pathGroup.children, true);
                if (camHits.length > 0) {
                    let obj = camHits[0].object;
                    while (obj && obj !== CinematicManager.pathGroup) {
                        if (obj.userData && obj.userData.isWaypointMarker) {
                            CinematicManager.selectWaypoint(obj.userData.index);
                            handled = true;
                            break;
                        }
                        obj = obj.parent;
                    }
                }
            }

            // 2. Cek Seleksi Rubah Terspawn
            if (!handled && typeof spawnedFoxesList !== 'undefined' && spawnedFoxesList.length > 0) {
                const foxRoots = spawnedFoxesList.map(f => f.root).filter(Boolean);
                const foxHits = raycaster.intersectObjects(foxRoots, true);
                if (foxHits.length > 0) {
                    let targetRoot = null;
                    for (let i = 0; i < foxHits.length; i++) {
                        const hitObj = foxHits[i].object;
                        if (hitObj.userData && hitObj.userData.foxRoot) {
                            targetRoot = hitObj.userData.foxRoot;
                            break;
                        }
                        let curr = hitObj;
                        while (curr && curr.parent && curr.parent !== scene) {
                            if (curr.userData && curr.userData.isSpawnedFox) {
                                targetRoot = curr;
                                break;
                            }
                            curr = curr.parent;
                        }
                        if (targetRoot) break;
                    }
                    if (targetRoot) {
                        const foxIdx = spawnedFoxesList.findIndex(f => f.root === targetRoot);
                        if (foxIdx !== -1) {
                            if (typeof selectFoxByIndex === 'function') {
                                selectFoxByIndex(foxIdx, true);
                            }
                            handled = true;
                        }
                    }
                }
            }

            // 2b. Seleksi trigger & portal
            if (!handled && typeof TriggerManager !== 'undefined') {
                const pickedTrigger = TriggerManager.pickFromRay(raycaster);
                if (pickedTrigger) {
                    TriggerPanel.select(pickedTrigger.id);
                    handled = true;
                }
            }
            if (!handled && typeof PortalManager !== 'undefined') {
                const pickedPortal = PortalManager.pickFromRay(raycaster);
                if (pickedPortal) {
                    PortalPanel.select(pickedPortal.id);
                    handled = true;
                }
            }

            // 3. Cek Seleksi Pohon & Smooth Focus Kamera
            if (!handled && typeof treesList !== 'undefined' && treesList.length > 0) {
                const treeHits = raycaster.intersectObjects(treesList, true);
                if (treeHits.length > 0) {
                    let rootTree = treeHits[0].object;
                    while (rootTree && rootTree.parent && rootTree.parent !== scene) {
                        rootTree = rootTree.parent;
                    }
                    const treeIdx = treesList.indexOf(rootTree);
                    if (treeIdx !== -1) {
                        selectedTreeIndex = treeIdx;
                        window.selectedTreeIndex = treeIdx;
                        window.selectedRockIndex = -1;
                        if (typeof selectedRockIndex !== 'undefined') selectedRockIndex = -1;
                        if (typeof selectedFoxIndex !== 'undefined') {
                            selectedFoxIndex = -1;
                            window.selectedFoxIndex = -1;
                        }
                        if (typeof layerGroupStates !== 'undefined') {
                            layerGroupStates.trees = true;
                        }
                        refreshLayerUI();
                        updateEditorUI();
                        if (typeof SelectionOutlineManager !== 'undefined') {
                            SelectionOutlineManager.selectObject(rootTree, true); // Smooth focus ke objek pohon terpilih!
                        }
                        handled = true;
                    }
                }
            }

            // 4. Cek Seleksi Bebatuan & Smooth Focus Kamera
            if (!handled && typeof rocksList !== 'undefined' && rocksList.length > 0) {
                const rockHits = raycaster.intersectObjects(rocksList, true);
                if (rockHits.length > 0) {
                    let rootRock = rockHits[0].object;
                    while (rootRock && rootRock.parent && rootRock.parent !== scene && (typeof rocksGroup === 'undefined' || rootRock.parent !== rocksGroup)) {
                        rootRock = rootRock.parent;
                    }
                    const rockIdx = rocksList.indexOf(rootRock);
                    if (rockIdx !== -1) {
                        selectedRockIndex = rockIdx;
                        window.selectedRockIndex = rockIdx;
                        window.selectedTreeIndex = -1;
                        if (typeof selectedTreeIndex !== 'undefined') selectedTreeIndex = -1;
                        if (typeof selectedFoxIndex !== 'undefined') {
                            selectedFoxIndex = -1;
                            window.selectedFoxIndex = -1;
                        }
                        if (typeof layerGroupStates !== 'undefined') {
                            layerGroupStates.rocks = true;
                        }
                        refreshLayerUI();
                        updateEditorUI();
                        if (typeof SelectionOutlineManager !== 'undefined') {
                            SelectionOutlineManager.selectObject(rootRock, true);
                        }
                        handled = true;
                    }
                }
            }

            if (!handled) {
                // Klik di luar objek (tanah kosong): bersihkan seleksi outline jika ada
                window.selectedTreeIndex = -1;
                window.selectedRockIndex = -1;
                if (typeof window.selectedFoxIndex !== 'undefined') window.selectedFoxIndex = -1;
                if (typeof selectedTreeIndex !== 'undefined') selectedTreeIndex = -1;
                if (typeof selectedRockIndex !== 'undefined') selectedRockIndex = -1;
                if (typeof selectedFoxIndex !== 'undefined') selectedFoxIndex = -1;
                refreshLayerUI();
                if (typeof updateEditorUI === 'function') updateEditorUI();
                if (typeof updateFoxInspectorUI === 'function') updateFoxInspectorUI();
                if (typeof SelectionOutlineManager !== 'undefined') {
                    SelectionOutlineManager.clearSelection();
                }
            }
        }
    }
}

window.addEventListener('pointerup', handleCanvasPointerUp);
window.addEventListener('mouseup', handleCanvasPointerUp);

selectTerrainMode.addEventListener('change', () => {
    if (selectTerrainMode.value !== 'none') {
        selectRoadBrush.value = 'none';
        selectGrassBrush.value = 'none';
        selectTreeMode.value = 'none';
    } else {
        brushReticleGroup.visible = false;
    }
    updateToolControlsState();
    if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
});

selectRoadBrush.addEventListener('change', () => {
    if (selectRoadBrush.value !== 'none') {
        selectTerrainMode.value = 'none';
        selectGrassBrush.value = 'none';
        selectTreeMode.value = 'none';
    } else {
        brushReticleGroup.visible = false;
    }
    updateToolControlsState();
    if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
});

selectGrassBrush.addEventListener('change', () => {
    if (selectGrassBrush.value !== 'none') {
        selectTerrainMode.value = 'none';
        selectRoadBrush.value = 'none';
        selectTreeMode.value = 'none';
    } else {
        brushReticleGroup.visible = false;
    }
    updateToolControlsState();
    if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
});

selectTreeMode.addEventListener('change', () => {
    if (selectTreeMode.value !== 'none') {
        selectTerrainMode.value = 'none';
        selectRoadBrush.value = 'none';
        selectGrassBrush.value = 'none';
    } else {
        brushReticleGroup.visible = false;
    }
    updateToolControlsState();
    if (typeof updateActiveModeHUD === 'function') updateActiveModeHUD();
});

saveState();
