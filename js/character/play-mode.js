
let lastKickTriggerTime = 0;
// Selama dodge semua aksi lain menunggu sampai guling selesai
function isPlayerDodging() {
    return !!(window.PandoraDodge && PandoraDodge.isBusy(window.wolfCharacter));
}
window.isPlayerDodging = isPlayerDodging;

function triggerWolfKick() {
    if (window.PandoraCrashFall && PandoraCrashFall.active) return;
    if (window.PandoraUltimateCasting || window.PandoraFishingBusy || isPlayerDodging()) return;
    // Satu klik fisik bisa memicu pointerdown + mousedown + contextmenu sekaligus:
    // hanya event pertama dalam 40ms yang dihitung agar jumlah klik untuk combo akurat.
    const now = (typeof performance !== 'undefined') ? performance.now() : Date.now();
    if (now - lastKickTriggerTime < 40) return;
    lastKickTriggerTime = now;
    // Mobile: dekat rak ikan bakar yang bisa dimakan, segitiga = simpan ikan ke tas (di PC pakai G)
    if (document.body.classList.contains('touch-ui') && window.PandoraFishCook && PandoraFishCook.nearestEdible && PandoraFishCook.nearestEdible()) {
        PandoraFishCook.tryStore();
        return;
    }
    // Dekat batu daratan: segitiga = duduk / berdiri (hero dengan stand-to-sitting.fbx)
    if (window.PandoraRockSeat && PandoraRockSeat.request()) return;
    // Saat membawa joran: jangan menendang jika tidak sedang di dekat batu
    if (window.PandoraFishing && PandoraFishing.equipped) return;
    // Tangan kosong + hero punya triangle.fbx: segitiga memutar klip itu, bukan tendangan
    if (window.PandoraPadMoves && PandoraPadMoves.request('triangle')) return;

    const char = (typeof wolfCharacter !== 'undefined' && wolfCharacter) ? wolfCharacter : window.wolfCharacter;
    if (char && typeof char.triggerKick === 'function') {
        char.triggerKick();
    }
}
window.triggerWolfKick = triggerWolfKick;

let lastPunchTriggerTime = 0;
function triggerWolfPunch() {
    if (window.PandoraCrashFall && PandoraCrashFall.active) return;
    if (window.PandoraUltimateCasting || window.PandoraFishingBusy || isPlayerDodging()) return;
    // Debounce 40ms agar pointerdown + mousedown fisik dihitung tepat 1x klik per input
    const now = (typeof performance !== 'undefined') ? performance.now() : Date.now();
    if (now - lastPunchTriggerTime < 40) return;
    lastPunchTriggerTime = now;
    // Klik kiri tidak lagi mengeluarkan joran: pakai / simpan joran lewat tombol "1" (PC) atau tombol kotak (mobile)
    if (window.PandoraRockSeat && PandoraRockSeat.active) return; // sedang duduk / menuju batu
    // Tangan kosong + hero punya square.fbx: kotak memutar klip itu, bukan pukulan
    if (window.PandoraPadMoves && PandoraPadMoves.request('square')) return;

    const char = (typeof wolfCharacter !== 'undefined' && wolfCharacter) ? wolfCharacter : window.wolfCharacter;
    if (char && typeof char.triggerPunch === 'function') {
        char.triggerPunch();
    }
}
window.triggerWolfPunch = triggerWolfPunch;

function startWolfBlock() {
    if (window.PandoraCrashFall && PandoraCrashFall.active) return;
    if (window.PandoraBackflip && PandoraBackflip.active) return;
    if (isPlayerDodging()) return;
    if (window.PandoraUltimateCasting || window.PandoraFishingBusy) return;
    const char = (typeof wolfCharacter !== 'undefined' && wolfCharacter) ? wolfCharacter : window.wolfCharacter;
    if (char && typeof char.startBlock === 'function') {
        char.startBlock();
    }
}
window.startWolfBlock = startWolfBlock;

function stopWolfBlock() {
    const char = (typeof wolfCharacter !== 'undefined' && wolfCharacter) ? wolfCharacter : window.wolfCharacter;
    if (char && typeof char.stopBlock === 'function') {
        char.stopBlock();
    }
}
window.stopWolfBlock = stopWolfBlock;

function triggerWolfBlock() {
    if (isPlayerDodging()) return;
    const char = (typeof wolfCharacter !== 'undefined' && wolfCharacter) ? wolfCharacter : window.wolfCharacter;
    if (char && typeof char.triggerBlock === 'function') {
        char.triggerBlock();
    }
}
window.triggerWolfBlock = triggerWolfBlock;

// Menangkap klik kanan (Kick) & klik kiri (Punch)
let lastRightButtonDownTime = -10000;

// Tracking klik kiri: membedakan Click biasa (Punch) vs Hold / Drag untuk Menggerakkan Kamera
let leftButtonDownTime = 0;
let leftButtonDownX = 0;
let leftButtonDownY = 0;
let isLeftButtonHeld = false;
let leftButtonIsDrag = false;
const LEFT_CLICK_MAX_HOLD_MS = 250; // Lebih dari 250ms dianggap hold kamera
const LEFT_CLICK_MAX_MOVE_PX = 6;   // Lebih dari 6px perpindahan dianggap drag kamera

function handleLeftPointerDown(e) {
    if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
    if (e.pointerType === 'touch') {
        // Pada perangkat touch / mobile, kontrol serangan menggunakan tombol on-screen Punch & Kick
        isLeftButtonHeld = false;
        return;
    }
    // Hindari trigger saat user mengklik tombol UI / HUD (seperti tombol exit, mobile button, roda L1, tas ikan, dll).
    // Listener ini capture di window, jadi menerima klik sebelum roda/tas sempat menghentikannya.
    if (overlayOwnsPointer() || isHudTarget(e)) {
        isLeftButtonHeld = false;
        return;
    }
    isLeftButtonHeld = true;
    leftButtonIsDrag = false;
    leftButtonDownTime = (typeof performance !== 'undefined') ? performance.now() : Date.now();
    leftButtonDownX = e.clientX || 0;
    leftButtonDownY = e.clientY || 0;
}

function handleLeftPointerMove(e) {
    if (!isLeftButtonHeld) return;
    const dx = (e.clientX || 0) - leftButtonDownX;
    const dy = (e.clientY || 0) - leftButtonDownY;
    if (Math.hypot(dx, dy) > LEFT_CLICK_MAX_MOVE_PX) {
        leftButtonIsDrag = true;
    }
}

function handleLeftPointerUp(e) {
    if (typeof isPlayMode === 'undefined' || !isPlayMode) {
        isLeftButtonHeld = false;
        return;
    }
    if (e.button !== 0) return;
    if (!isLeftButtonHeld) return;

    const now = (typeof performance !== 'undefined') ? performance.now() : Date.now();
    const duration = now - leftButtonDownTime;
    const wasDrag = leftButtonIsDrag;

    // Reset state
    isLeftButtonHeld = false;
    leftButtonIsDrag = false;

    // Jika bukan drag kamera dan durasi hold singkat (klik / tap murni), eksekusi punch.
    // Joran baru saja dipilih lewat klik di roda (atau panel terbuka): klik itu bukan pukulan.
    if (!wasDrag && duration <= LEFT_CLICK_MAX_HOLD_MS && !fishingOwnsMouse() && !overlayOwnsPointer()) {
        triggerWolfPunch();
    }
    // Jika wasDrag atau duration > LEFT_CLICK_MAX_HOLD_MS, itu adalah hold/drag kamera -> JANGAN punch!
}

// Joran di tangan: klik mouse dipakai untuk memancing, bukan bertarung. Klik kanan diabaikan.
// Klik kiri juga dipakai untuk memutar kamera (tahan + geser), jadi aksi memancing tidak langsung jalan saat ditekan:
// - mouse bergeser sebelum aksi mulai  -> hanya memutar kamera
// - klik singkat (lepas tanpa geser)   -> satu ketukan O/Q (lempar cepat, sentak, gulung)
// - tahan diam FISH_MOUSE_HOLD_MS      -> tahan O/Q (ancang-ancang mengisi tenaga lempar)
// - ancang-ancang lalu diseret jauh     -> ancang-ancang dibatalkan, ternyata ingin memutar kamera
const FISH_MOUSE_HOLD_MS = 220;
const FISH_MOUSE_DRAG_PX = 6;
const FISH_MOUSE_CANCEL_PX = 40;
let fishingMouseHeld = false;   // aksi tahan sedang berjalan (onCircleDown sudah dipanggil)
let fishingMousePending = null; // { x, y, timer }: tombol ditekan, belum jelas klik / tahan / geser kamera
function fishingOwnsMouse() {
    return !!(window.PandoraFishing && PandoraFishing.equipped);
}
function isHudTarget(e) {
    const t = e.target;
    return !!(t && t.closest && (t.closest('button') || t.closest('input') || t.closest('.play-hud') || t.closest('#play-hud') ||
        t.closest('.mobile-joystick') || t.closest('#mobile-play-controls') || t.closest('.fh-creel') || t.closest('#fish-bag') || t.closest('#gear-wheel') ||
        t.closest('#hl-worldmap') || t.closest('#hl-minimap')));
}
// Roda L1 / tas ikan terbuka: klik milik panel itu, bukan aksi karakter
function overlayOwnsPointer() {
    return !!((window.PandoraGearWheel && PandoraGearWheel.isOpen) ||
        (window.PandoraFishBag && PandoraFishBag.isOpen) ||
        (window.PandoraWorldMap && PandoraWorldMap.isOpen));
}
function clearFishingPending() {
    if (fishingMousePending) clearTimeout(fishingMousePending.timer);
    fishingMousePending = null;
}
function fishingMouseDown(e) {
    if (e.pointerType === 'touch') return false;
    if (!fishingOwnsMouse()) return false;
    if (e.button === 2) {
        // joran dipegang: klik kanan tetap bisa duduk / berdiri di batu (memancing sambil duduk)
        if (isHudTarget(e) || overlayOwnsPointer()) return true;
        e.preventDefault();
        if (!window.PandoraFishingBusy && window.PandoraRockSeat) PandoraRockSeat.request();
        return true;
    }
    if (e.button !== 0) return false;
    isLeftButtonHeld = false;
    if (fishingMouseHeld || fishingMousePending || isHudTarget(e) || overlayOwnsPointer()) return true;
    const pending = { x: e.clientX || 0, y: e.clientY || 0, timer: 0 };
    pending.timer = setTimeout(() => {
        if (fishingMousePending !== pending) return;
        fishingMousePending = null;
        fishingMouseHeld = { x: pending.x, y: pending.y };
        PandoraFishing.onCircleDown();
    }, FISH_MOUSE_HOLD_MS);
    fishingMousePending = pending;
    return true;
}
function fishingMouseMove(e) {
    const x = e.clientX || 0, y = e.clientY || 0;
    if (fishingMousePending) {
        if (Math.hypot(x - fishingMousePending.x, y - fishingMousePending.y) > FISH_MOUSE_DRAG_PX) clearFishingPending();
    } else if (fishingMouseHeld && Math.hypot(x - fishingMouseHeld.x, y - fishingMouseHeld.y) > FISH_MOUSE_CANCEL_PX) {
        if (window.PandoraFishing && PandoraFishing.cancelWindup && PandoraFishing.cancelWindup()) fishingMouseHeld = false;
    }
}
function fishingMouseUp(e) {
    if (e.button !== 0) return false;
    if (fishingMousePending) {
        // klik singkat tanpa geser: satu ketukan
        clearFishingPending();
        if (window.PandoraFishing && fishingOwnsMouse()) {
            PandoraFishing.onCircleDown();
            PandoraFishing.onCircleUp();
        }
        return true;
    }
    if (!fishingMouseHeld) return false;
    fishingMouseHeld = false;
    if (window.PandoraFishing) PandoraFishing.onCircleUp();
    return true;
}

window.addEventListener('pointerdown', (e) => {
    if (typeof isPlayMode !== 'undefined' && isPlayMode) {
        if (fishingMouseDown(e)) return;
        if (e.button === 2) {
            e.preventDefault();
            lastRightButtonDownTime = performance.now();
            triggerWolfKick();
        } else if (e.button === 0) {
            handleLeftPointerDown(e);
        }
    }
}, { capture: true });

window.addEventListener('pointermove', (e) => {
    fishingMouseMove(e);
    handleLeftPointerMove(e);
}, { capture: true });

window.addEventListener('pointerup', (e) => {
    if (fishingMouseUp(e)) return;
    handleLeftPointerUp(e);
}, { capture: true });

window.addEventListener('pointercancel', () => {
    clearFishingPending();
    isLeftButtonHeld = false;
    leftButtonIsDrag = false;
});

window.addEventListener('blur', () => {
    clearFishingPending();
    if (fishingMouseHeld) { fishingMouseHeld = false; if (window.PandoraFishing) PandoraFishing.onCircleUp(); }
    isLeftButtonHeld = false;
    leftButtonIsDrag = false;
});

// Fallback mousedown / mouseup jika pointer events tidak memicu di beberapa environment browser
window.addEventListener('mousedown', (e) => {
    if (typeof isPlayMode !== 'undefined' && isPlayMode) {
        if (fishingMouseDown(e)) return;
        if (e.button === 2) {
            e.preventDefault();
            lastRightButtonDownTime = performance.now();
            triggerWolfKick();
        } else if (e.button === 0 && !isLeftButtonHeld) {
            handleLeftPointerDown(e);
        }
    }
}, { capture: true });

window.addEventListener('mousemove', (e) => {
    handleLeftPointerMove(e);
}, { capture: true });

window.addEventListener('mouseup', (e) => {
    if (fishingMouseUp(e)) return;
    if (isLeftButtonHeld) {
        handleLeftPointerUp(e);
    }
}, { capture: true });

// Di Windows contextmenu muncul saat tombol DILEPAS -> hanya dipakai sebagai cadangan
// jika pointerdown/mousedown tidak tertangkap, agar 1 klik tidak terhitung 2 kali.
window.addEventListener('contextmenu', (e) => {
    if (typeof isPlayMode !== 'undefined' && isPlayMode) {
        e.preventDefault();
        if (fishingOwnsMouse()) return;
        if (performance.now() - lastRightButtonDownTime > 1500) {
            triggerWolfKick();
        }
    }
}, { capture: true });

/* Play mode actions & start/stop */

function triggerWolfJump() {
    if (isPlayerDodging()) return;
    keys.space = true;
    setTimeout(() => { keys.space = false; }, 120);
}

function toggleWolfSprint() {
    keys.shift = !keys.shift;
    const btnSprint = document.getElementById('btn-play-sprint');
    if (btnSprint) {
        if (keys.shift) btnSprint.classList.add('active');
        else btnSprint.classList.remove('active');
    }
}

function startPlayMode() {
    if (typeof cancelAllSelections === 'function') cancelAllSelections();

    // Pastikan menu overflow tertutup
    const overflowDropdown = document.getElementById('toolbar-overflow-dropdown');
    if (overflowDropdown) overflowDropdown.classList.remove('open');
    const overflowBtn = document.getElementById('btn-toolbar-overflow');
    if (overflowBtn) overflowBtn.classList.remove('active');

    // Simpan posisi & konfigurasi OrbitControls kamera editor
    savedEditorCamera.position.copy(camera.position);
    savedEditorCamera.target.copy(controls.target);
    savedEditorCamera.minPolarAngle = (typeof controls.minPolarAngle === 'number') ? controls.minPolarAngle : 0;
    savedEditorCamera.maxPolarAngle = (typeof controls.maxPolarAngle === 'number') ? controls.maxPolarAngle : (Math.PI / 2 - 0.04);
    savedEditorCamera.minDistance = (typeof controls.minDistance === 'number') ? controls.minDistance : 1.0;
    savedEditorCamera.maxDistance = (typeof controls.maxDistance === 'number') ? controls.maxDistance : 160.0;
    savedEditorCamera.enablePan = (typeof controls.enablePan === 'boolean') ? controls.enablePan : true;
    savedEditorCamera.enableDamping = (typeof controls.enableDamping === 'boolean') ? controls.enableDamping : true;
    savedEditorCamera.mouseButtons = controls.mouseButtons ? { ...controls.mouseButtons } : null;

    // Simpan status sidebar dan collapse agar tampilan full-screen imersif
    const sidebarLeft = document.getElementById('sidebar-left');
    const sidebarRight = document.getElementById('sidebar-right');
    if (sidebarLeft) {
        wasLeftSidebarCollapsed = sidebarLeft.classList.contains('collapsed');
        sidebarLeft.classList.add('collapsed');
    }
    if (sidebarRight) {
        wasRightSidebarCollapsed = sidebarRight.classList.contains('collapsed');
        sidebarRight.classList.add('collapsed');
    }
    if (typeof updateSidebarCSSVariables === 'function') {
        updateSidebarCSSVariables();
    }

    // Sembunyikan panel footer timeline cinematic & upward dropdown jika sedang terbuka
    const bottomPanel = document.getElementById('cinematic-bottom-panel');
    if (bottomPanel) {
        wasCinematicBottomOpen = bottomPanel.classList.contains('visible');
        bottomPanel.classList.remove('visible');
    }
    const cinematicOverflow = document.getElementById('cinematic-overflow-dropdown');
    if (cinematicOverflow) cinematicOverflow.classList.remove('open');

    // HILANGKAN SEMUA GARIS DAN PENANDA DARI CINEMATIC CAMERA & ACTOR SAAT PLAY MODE
    if (typeof CinematicManager !== 'undefined') {
        if (CinematicManager.pathGroup) CinematicManager.pathGroup.visible = false;
        if (CinematicManager.previewMarker) CinematicManager.previewMarker.visible = false;
        if (CinematicManager.foxes) {
            // Model aktor timeline hanya pratinjau editor; cinematic di game membuat model sendiri
            CinematicManager.foxes.forEach(f => {
                if (f && f.pathGroup) f.pathGroup.visible = false;
                if (f && f.model && f.model.root) f.model.root.visible = false;
            });
        }
        if (CinematicManager.foxPreviewMarker) CinematicManager.foxPreviewMarker.visible = false;
    }
    if (typeof SelectionOutlineManager !== 'undefined') {
        SelectionOutlineManager.clearSelection();
        if (SelectionOutlineManager.group) SelectionOutlineManager.group.visible = false;
    }
    if (typeof brushReticleGroup !== 'undefined' && brushReticleGroup) {
        brushReticleGroup.visible = false;
    }

    // Pulihkan visibilitas CinematicWorld SEBELUM menampilkan wolfCharacter & musuh agar
    // syncWorldVisibility() di frame pertama Play Mode tidak menimpa wolfCharacter.root.visible kembali jadi false
    if (window.CinematicWorld && CinematicWorld.hidden) {
        CinematicWorld.restore();
    }

    // Inisialisasi atau sinkronisasi model rubah sesuai karakter yang dipilih di Player Spawn Inspector / switcher
    const selPlayerHero = document.getElementById('select-player-hero-folder');
    // Online: karakter pilihan di lobby menimpa karakter bawaan stage; Solo build: karakter pilihan sebelum main juga diprioritaskan
    const onlineCharacter = window.PandoraMultiplayer ? PandoraMultiplayer.characterOverride() : null;
    const soloCharacter = window.PandoraChosenCharacter || null;
    const targetSpecies = onlineCharacter || soloCharacter || window._pendingStageCharacter || (selPlayerHero && selPlayerHero.value) || window.currentFoxSpeciesKey || currentFoxSpeciesKey || 'red';
    window._pendingStageCharacter = null;

    // Di Studio Demo, bangun ulang instance wolfCharacter dari cache HeroAssetManager (instan ~2ms)
    // agar sesi Play Demo ke-2+ selalu punya mesh, material, attachment, & mixer yang 100% bersih seperti sesi pertama
    const forceFreshDemoChar = !window.PANDORA_RUNTIME && !(window.PandoraStageFlow && PandoraStageFlow.isTransitioning);
    if (!wolfCharacter || currentFoxSpeciesKey !== targetSpecies || forceFreshDemoChar) {
        if (wolfCharacter && wolfCharacter.root) {
            scene.remove(wolfCharacter.root);
        }
        currentFoxSpeciesKey = targetSpecies;
        wolfCharacter = createWolfCharacterModel(targetSpecies);
        scene.add(wolfCharacter.root);
        if (window.PandoraBakedShadow) PandoraBakedShadow._dynAt = -1e9;
    }
    // Ganti karakter yang gagal di tengah jalan bisa meninggalkan root di luar scene
    if (wolfCharacter.root && wolfCharacter.root.parent !== scene) scene.add(wolfCharacter.root);
    window.wolfCharacter = wolfCharacter;
    window.currentFoxSpeciesKey = currentFoxSpeciesKey;
    // Skala hero bisa berubah di editor setelah model dibuat: pakai nilai terbaru
    if (window.PandoraHeroRegistry && typeof PandoraHeroRegistry.applyHeroScale === 'function') {
        PandoraHeroRegistry.applyHeroScale(wolfCharacter);
    }

    // Spawn rubah di titik area spawn Player (atau target kamera sebagai fallback)
    let spawnX = controls.target.x || 0;
    let spawnZ = controls.target.z || 0;
    let spawnRotY = 0;

    if (typeof PlayerSpawnManager !== 'undefined' && PlayerSpawnManager.hasSpawnPoint) {
        const sp = PlayerSpawnManager.getSpawnPosition();
        spawnX = sp.x;
        spawnZ = sp.z;
        spawnRotY = sp.rotY || 0;
        PlayerSpawnManager.updateVisibility(true);
    }

    // Tiba lewat portal dengan koordinat khusus
    if (window._pendingStageSpawn) {
        spawnX = window._pendingStageSpawn.x;
        spawnZ = window._pendingStageSpawn.z;
        spawnRotY = window._pendingStageSpawn.rotY || 0;
        window._pendingStageSpawn = null;
    }

    // Online: tiap pemain mendapat titik sendiri di sekitar spawn supaya tidak bertumpuk
    if (window.PandoraRemotePlayers && window.PandoraNet && PandoraNet.inGame) {
        const offset = PandoraRemotePlayers.spawnOffset();
        spawnX += offset.x;
        spawnZ += offset.z;
    }

    const spawnY = typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(spawnX, spawnZ) : 0;

    wolfCharacter.root.position.set(spawnX, spawnY, spawnZ);
    wolfCharacter.root.rotation.y = spawnRotY;
    wolfCharacter.root.visible = true;
    wolfCharacter.root.traverse(child => {
        if (!child.userData || (!child.userData.isEagleVisionTwin && !child.userData.isShadowProxy)) {
            child.visible = true;
        }
        if (child.isMesh) child.frustumCulled = false;
    });
    if (wolfCharacter.modelMesh) wolfCharacter.modelMesh.visible = true;
    wolfCharacter.root.updateMatrix();
    wolfCharacter.root.updateMatrixWorld(true);

    // Reset physics state
    currentSpeed = 0;
    currentTurnRate = 0;
    huntBlend = 0;
    velocityY = 0;
    isGrounded = true;
    if (typeof isFoxSwimmingDeep !== 'undefined') isFoxSwimmingDeep = false;
    if (typeof foxInWaterState !== 'undefined') foxInWaterState = false;
    window.isFoxShoulderInWater = false;
    window._pebbleAimCamBlend = 0;
    window._pebbleAimCamManual = false;
    window._pebbleAimPitchManual = false;
    gaitPhase = 0;
    landingSquash = 0;
    if (window.plasmaWeaponInstance && typeof window.plasmaWeaponInstance.clearMissiles === 'function') {
        window.plasmaWeaponInstance.clearMissiles();
    }
    isLeftButtonHeld = false;
    leftButtonIsDrag = false;
    lastPunchTriggerTime = 0;
    lastKickTriggerTime = 0;
    window.wolfCharacter = wolfCharacter;
    if (typeof foxIdleTimer !== 'undefined') foxIdleTimer = 0;
    if (wolfCharacter) {
        wolfCharacter.isFlyingPunch = false;
        wolfCharacter.isFlyingKick = false;
        wolfCharacter.isPunching = false;
        wolfCharacter.isKicking = false;
        wolfCharacter.isTakingHit = false;
        wolfCharacter.isDead = false;
        if (typeof wolfCharacter.resetAnimation === 'function') {
            wolfCharacter.resetAnimation();
        }
    }
    if (typeof foxProneBlend !== 'undefined') foxProneBlend = 0;
    if (typeof foxSitBlend !== 'undefined') foxSitBlend = 0;
    if (typeof foxState !== 'undefined') foxState = 'IDLE';
    if (typeof manualProne !== 'undefined') manualProne = false;
    if (typeof keys !== 'undefined') {
        keys.w = false;
        keys.a = false;
        keys.s = false;
        keys.d = false;
        keys.shift = false;
        keys.space = false;
    }

    // Atur OrbitControls: Matikan touch handling OrbitControls di Play Mode agar tidak bentrok dengan analog & kamera mobile
    controls.enabled = true;
    controls.enableRotate = false; // Saat bermain kamera diputar oleh fox-physics
    controls.enablePan = false;
    controls.enableZoom = true;
    controls.enableDamping = false;
    if (controls.touches) {
        controls.touches.ONE = null;
        controls.touches.TWO = null;
    }
    controls.minDistance = 2.4;
    controls.maxDistance = 25.0;
    controls.minPolarAngle = Math.PI * 0.28; // ~50.4 deg dari vertikal (Kamera TIDAK BISA menukik top-down 90 deg)
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: null
    };

    userPreferredDist = PLAY_CAMERA_START_DIST;
    currentCamDist = PLAY_CAMERA_START_DIST;
    isCameraOccluded = false;

    controls.target.set(spawnX, spawnY + 1.15, spawnZ);
    // Posisikan kamera langsung berada tepat di belakang player saat Play Mode dimulai
    const charYaw = (wolfCharacter && wolfCharacter.root) ? wolfCharacter.root.rotation.y : spawnRotY;
    const behindYaw = Math.atan2(-Math.sin(charYaw), -Math.cos(charYaw));
    const camPitch = THREE.MathUtils.degToRad(PLAY_CAMERA_START_PITCH);
    const camDist = PLAY_CAMERA_START_DIST;
    const cosP = Math.cos(camPitch);
    const sinP = Math.sin(camPitch);
    const rayDir = new THREE.Vector3(Math.sin(behindYaw) * cosP, sinP, Math.cos(behindYaw) * cosP).normalize();

    camera.position.copy(controls.target).addScaledVector(rayDir, camDist);
    camera.lookAt(controls.target);

    window.camOrbitYaw = behindYaw;
    window.camOrbitPitch = camPitch;
    window._forceCameraBehindPlayer = true;
    controls.update();

    if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
    }

    isPlayMode = true;
    // Pohon digabung seperti di build selama bermain; dikembalikan di stopPlayMode
    if (!window.PANDORA_RUNTIME && typeof bakeTreesForRuntime === 'function') bakeTreesForRuntime();
    if (typeof window.glbImporterInstance !== 'undefined' && window.glbImporterInstance.boxHelpers) {
        window.glbImporterInstance.boxHelpers.forEach(h => { h.visible = false; });
    }
    if (typeof window.glbImporterInstance !== 'undefined' && window.glbImporterInstance.seatHelper) {
        window.glbImporterInstance.seatHelper.visible = false;
    }
    if (typeof window.glbImporterInstance !== 'undefined' && window.glbImporterInstance.transformControl) {
        window.glbImporterInstance.transformControl.detach();
    }
    document.body.classList.add('play-mode-active');
    if (typeof updateViewportSize === 'function') {
        updateViewportSize();
        requestAnimationFrame(updateViewportSize);
        setTimeout(updateViewportSize, 60);
        setTimeout(updateViewportSize, 200);
    }
    const btnPlay = document.getElementById('btn-play-mode');
    if (btnPlay) {
        btnPlay.classList.add('playing');
        const txt = document.getElementById('txt-play-mode');
        if (txt) txt.innerText = 'Stop Demo';
    }

    const statsHud = document.getElementById('fox-stats-hud');
    if (statsHud) statsHud.style.display = 'none';

    if (typeof CombatHUD !== 'undefined' && CombatHUD.onPlayModeStart) {
        CombatHUD.onPlayModeStart();
    }

    // Pastikan di awal Play Mode: Full HP, Full Stamina & semua Stats maksimal
    if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.reset) {
        PlayerHealthState.reset(100);
    }
    if (typeof FoxStaminaState !== 'undefined' && FoxStaminaState.reset) {
        FoxStaminaState.reset();
    }
    if (wolfCharacter) {
        wolfCharacter.isDead = false;
        wolfCharacter.isTakingHit = false;
        wolfCharacter.isBlocking = false;
        wolfCharacter.isBlockHeld = false;
        wolfCharacter.blockDrainPool = 0;
    }

    const activeBanner = document.getElementById('active-mode-banner');
    if (activeBanner) activeBanner.style.display = 'none';

    if (typeof foxSoundFX !== 'undefined' && foxSoundFX.init) {
        foxSoundFX.init();
    }

    if (typeof showMobileControls === 'function') {
        showMobileControls();
    }

    if (window.isItemBoxSpawnerActive && window.itemBoxManagerInstance) {
        window.itemBoxManagerInstance.toggleSpawnerMode(false);
    }

    if (window.itemBoxManagerInstance) {
        window.itemBoxManagerInstance.init();
        window.itemBoxManagerInstance.resetForPlay();
    }
    if (window.PandoraUltimate) PandoraUltimate.resetForPlay();
    if (window.PandoraGearWheel) PandoraGearWheel.close(false);
    if (window.PandoraDraggableProps) PandoraDraggableProps.restoreStudioPositions();
    if (window.PandoraFishing) PandoraFishing.reset();
    if (window.PandoraFishCook) PandoraFishCook.preload();
    if (window.PandoraDodge) {
        PandoraDodge.stop(wolfCharacter);
        PandoraDodge.load();
    }
    if (window.PandoraRockSeat) PandoraRockSeat.reset(wolfCharacter);
    if (window.PandoraPadMoves) PandoraPadMoves.stop(wolfCharacter, true);
    if (window.PandoraPebbleThrow) PandoraPebbleThrow.cancel(wolfCharacter);
    if (window.PandoraCrashFall) PandoraCrashFall.cancel(wolfCharacter);
    if (window.PandoraFishBag && PandoraFishBag.isOpen) PandoraFishBag.close();

    if (window.plasmaWeaponInstance && typeof window.plasmaWeaponInstance.prewarm === 'function') {
        window.plasmaWeaponInstance.prewarm(renderer, scene, camera);
    }

    if (typeof FoxAIManager !== 'undefined' && FoxAIManager) {
        if (typeof FoxAIManager.syncSpawnedFoxes === 'function') FoxAIManager.syncSpawnedFoxes();
        if (typeof FoxAIManager.resetAll === 'function') FoxAIManager.resetAll();
    }

    if (typeof spawnedFoxesList !== 'undefined' && Array.isArray(spawnedFoxesList)) {
        spawnedFoxesList.forEach(fox => {
            if (fox) {
                fox.visible = true;
                if (fox.root) fox.root.visible = true;
                if (typeof fox.maxHealth === 'number') fox.health = fox.maxHealth;
            }
        });
    }
}

function stopPlayMode() {
    if (window.PandoraRockSeat) PandoraRockSeat.reset(wolfCharacter);
    if (window.PandoraBackflip) PandoraBackflip.stop(wolfCharacter);
    if (window.PandoraDodge) PandoraDodge.stop(wolfCharacter);
    if (window.PandoraPadMoves) PandoraPadMoves.stop(wolfCharacter, true);
    if (window.PandoraPebbleThrow) PandoraPebbleThrow.cancel(wolfCharacter);
    if (window.PandoraCrashFall) PandoraCrashFall.cancel(wolfCharacter);
    if (window.PandoraFishBag && PandoraFishBag.isOpen) PandoraFishBag.close();
    const transitioning = !!(window.PandoraStageFlow && PandoraStageFlow.isTransitioning);
    // Game hasil generate tidak punya mode editor untuk dituju
    if (window.PANDORA_RUNTIME && !transitioning) return;
    // Sesi Play Demo berakhir (bukan pindah stage / bangkit): aturan build dilepas sebelum pickup,
    // energi, dan stage Studio dipulihkan di bawah
    if (!transitioning && window.PandoraGameSession) PandoraGameSession.onDemoEnded();

    isPlayMode = false;
    // Editor kembali ke bayangan realtime penuh (scene bisa diubah)
    if (window.PandoraBakedShadow) PandoraBakedShadow.disable();
    if (!window.PANDORA_RUNTIME && !transitioning && typeof unbakeTrees === 'function') unbakeTrees();
    keys.w = false;
    keys.a = false;
    keys.s = false;
    keys.d = false;
    keys.shift = false;
    keys.space = false;

    if (typeof hideMobileControls === 'function') {
        hideMobileControls();
    }

    isLeftButtonHeld = false;
    leftButtonIsDrag = false;
    if (wolfCharacter) {
        wolfCharacter.isFlyingPunch = false;
        wolfCharacter.isFlyingKick = false;
        wolfCharacter.isPunching = false;
        wolfCharacter.isKicking = false;
        wolfCharacter.isTakingHit = false;
        if (typeof wolfCharacter.resetAnimation === 'function') {
            wolfCharacter.resetAnimation();
        }
        wolfCharacter.root.visible = false;
    }

    if (window.itemBoxManagerInstance && window.itemBoxManagerInstance.isInitialized) {
        window.itemBoxManagerInstance.resetForPlay();
    }
    if (window.PandoraUltimate) PandoraUltimate.resetForPlay();
    if (window.PandoraGearWheel) PandoraGearWheel.close(false);
    if (window.PandoraDraggableProps) PandoraDraggableProps.restoreStudioPositions();
    if (window.PandoraFishing) PandoraFishing.reset();
    if (window.PandoraFishCook) PandoraFishCook.clear();
    if (typeof ItemSystem !== 'undefined') {
        ItemSystem.reset();
    }

    if (typeof PlayerSpawnManager !== 'undefined') {
        PlayerSpawnManager.updateVisibility(false);
    }

    if (typeof FoxAIManager !== 'undefined') {
        if (typeof FoxAIManager.resetAll === 'function') FoxAIManager.resetAll();
        if (FoxAIManager.crosshairContainer) FoxAIManager.crosshairContainer.style.display = 'none';
        if (FoxAIManager.targetBox) FoxAIManager.targetBox.style.display = 'none';
        if (FoxAIManager.playerWarningBanner) FoxAIManager.playerWarningBanner.classList.remove('visible');
    }

    const statsHud = document.getElementById('fox-stats-hud');
    if (statsHud) statsHud.style.display = 'none';

    if (typeof CombatHUD !== 'undefined' && CombatHUD.onPlayModeStop) {
        CombatHUD.onPlayModeStop();
    }

    const btnPlay = document.getElementById('btn-play-mode');
    if (btnPlay) {
        btnPlay.classList.remove('playing');
        const txt = document.getElementById('txt-play-mode');
        if (txt) txt.innerText = 'Demo Map';
    }

    // Kembalikan batasan OrbitControls editor studio agar kamera bisa up-down bebas seperti semula
    controls.enableZoom = true;
    controls.enablePan = (typeof savedEditorCamera.enablePan === 'boolean') ? savedEditorCamera.enablePan : true;
    controls.enableDamping = (typeof savedEditorCamera.enableDamping === 'boolean') ? savedEditorCamera.enableDamping : true;
    controls.minPolarAngle = (typeof savedEditorCamera.minPolarAngle === 'number') ? savedEditorCamera.minPolarAngle : 0;
    controls.maxPolarAngle = (typeof savedEditorCamera.maxPolarAngle === 'number') ? savedEditorCamera.maxPolarAngle : (Math.PI / 2 - 0.04);
    controls.minDistance = (typeof savedEditorCamera.minDistance === 'number') ? savedEditorCamera.minDistance : 1.0;
    controls.maxDistance = (typeof savedEditorCamera.maxDistance === 'number') ? savedEditorCamera.maxDistance : 160.0;
    if (savedEditorCamera.mouseButtons) {
        controls.mouseButtons = { ...savedEditorCamera.mouseButtons };
    } else {
        controls.mouseButtons = {
            LEFT: THREE.MOUSE.ROTATE,
            MIDDLE: THREE.MOUSE.DOLLY,
            RIGHT: THREE.MOUSE.PAN
        };
    }

    controls.enableRotate = true;
    // Kamera eksplorasi menggeser gambar & melebarkan FOV: editor memakai kamera normal lagi
    if (camera.view && camera.view.enabled) camera.clearViewOffset();
    if (typeof BASE_CAM_FOV !== 'undefined' && camera.fov !== BASE_CAM_FOV) { camera.fov = BASE_CAM_FOV; camera.updateProjectionMatrix(); }
    camera.position.copy(savedEditorCamera.position);
    controls.target.copy(savedEditorCamera.target);
    controls.update();

    const sidebarLeft = document.getElementById('sidebar-left');
    const sidebarRight = document.getElementById('sidebar-right');
    if (sidebarLeft && !wasLeftSidebarCollapsed) sidebarLeft.classList.remove('collapsed');
    if (sidebarRight && !wasRightSidebarCollapsed) sidebarRight.classList.remove('collapsed');
    if (typeof updateSidebarCSSVariables === 'function') {
        updateSidebarCSSVariables();
    }

    // Kembalikan panel timeline jika sebelumnya terbuka
    if (wasCinematicBottomOpen) {
        const bottomPanel = document.getElementById('cinematic-bottom-panel');
        if (bottomPanel) bottomPanel.classList.add('visible');
    }

    // Kembalikan tampilan penanda cinematic camera & actor ke kondisi editor
    if (typeof CinematicManager !== 'undefined') {
        if (CinematicManager.pathGroup && !CinematicManager.isPlaying) CinematicManager.pathGroup.visible = true;
        if (CinematicManager.previewMarker && !CinematicManager.isPlaying) CinematicManager.previewMarker.visible = true;
        if (CinematicManager.foxes && CinematicManager.isFoxEnabled && !CinematicManager.isPlaying) {
            CinematicManager.foxes.forEach(f => {
                if (f && f.pathGroup) f.pathGroup.visible = true;
                if (f && f.model && f.model.root) f.model.root.visible = true;
            });
        }
    }

    controls.enabled = true;
    if (controls.touches) {
        controls.touches.ONE = THREE.TOUCH.ROTATE;
        controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
    }
    if (window.plasmaWeaponInstance && typeof window.plasmaWeaponInstance.clearMissiles === 'function') {
        window.plasmaWeaponInstance.clearMissiles();
    }
    document.body.classList.remove('play-mode-active');
    if (typeof window.glbImporterInstance !== 'undefined') {
        const gi = window.glbImporterInstance;
        if (gi.setSelection && gi.selection) gi.setSelection(gi.selectedRecords(), gi.importedObjectsList[gi.selectedIndex]);
        else if (gi.selectedIndex >= 0) gi.selectObject(gi.selectedIndex);
        if (gi.boxHelpers) gi.boxHelpers.forEach(h => { h.visible = true; });
        if (gi.updateSeatHelper) gi.updateSeatHelper();
    }
    if (typeof updateViewportSize === 'function') updateViewportSize();
    if (typeof updateActiveModeHUD === 'function') {
        updateActiveModeHUD();
    }
    if (window.PandoraStageFlow) {
        if (!PandoraStageFlow.isTransitioning && typeof exitMobileGameView === 'function') exitMobileGameView();
        PandoraStageFlow.onPlayStopped();
    }
}

// Fungsi Reusable Switch Karakter Spesies Rubah
function switchFoxSpecies(speciesKey) {
    if (!speciesKey) return;
    let posX = 0, posY = 0, posZ = 0, rotY = 0;
    if (wolfCharacter && wolfCharacter.root) {
        posX = wolfCharacter.root.position.x;
        posY = wolfCharacter.root.position.y;
        posZ = wolfCharacter.root.position.z;
        rotY = wolfCharacter.root.rotation.y;
        scene.remove(wolfCharacter.root);
    } else {
        posX = controls.target.x || 0;
        posZ = controls.target.z || 0;
        posY = typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(posX, posZ) : 0;
    }

    currentFoxSpeciesKey = speciesKey;
    wolfCharacter = createWolfCharacterModel(speciesKey);
    wolfCharacter.root.position.set(posX, posY, posZ);
    wolfCharacter.root.rotation.y = rotY;
    wolfCharacter.root.visible = isPlayMode || (typeof CinematicManager !== 'undefined' && CinematicManager.isFoxEnabled);
    scene.add(wolfCharacter.root);

    window.wolfCharacter = wolfCharacter;
    window.currentFoxSpeciesKey = speciesKey;

    wolfCharacter.root.traverse(child => {
        child.visible = true;
        if (child.isMesh) child.frustumCulled = false;
    });

    if (wolfCharacter) {
        wolfCharacter.isDead = false;
        wolfCharacter.isTakingHit = false;
        wolfCharacter.isBlocking = false;
        wolfCharacter.isBlockHeld = false;
        wolfCharacter.blockDrainPool = 0;
        wolfCharacter.isPunching = false;
        wolfCharacter.isKicking = false;
        wolfCharacter.isFlyingPunch = false;
        wolfCharacter.isFlyingKick = false;
        wolfCharacter.isJumping = false;
    }

    // Refresh bone cache Hitbox System untuk karakter baru
    if (window.PandoraHitboxSystem && typeof window.PandoraHitboxSystem.ensureBoneCache === 'function') {
        window.PandoraHitboxSystem.ensureBoneCache(wolfCharacter);
    }

    // Auto-Pasang 3D Attachment (Pedang, Perisai, Sayap, dll) sesuai konfigurasi karakter
    if (window.PandoraAttachmentSystem && typeof window.PandoraAttachmentSystem.applyAttachmentsToCharacter === 'function') {
        window.PandoraAttachmentSystem.applyAttachmentsToCharacter(wolfCharacter, speciesKey);
    }

    // Sinkronisasi dropdown Player Spawn Inspector jika ada
    const selPlayerHero = document.getElementById('select-player-hero-folder');
    if (selPlayerHero && selPlayerHero.value !== speciesKey) {
        selPlayerHero.value = speciesKey;
    }

    if (typeof ItemSystem !== 'undefined') {
        ItemSystem.onFoxSpeciesChanged(wolfCharacter);
    }

    // Sinkronkan pemilih karakter di toolbar
    const selPlayCharacter = document.getElementById('select-play-character');
    if (selPlayCharacter && selPlayCharacter.value !== speciesKey) {
        selPlayCharacter.value = speciesKey;
    }

    // Update stats info dan reset stamina untuk spesies baru
    if (typeof updateFoxStatsDisplay === 'function') {
        updateFoxStatsDisplay(speciesKey);
    }

    // Beri Toast konfirmasi pergantian karakter
    if (typeof PandoraToast !== 'undefined' && PandoraToast.show) {
        const meta = (window.PandoraHeroRegistry && typeof window.PandoraHeroRegistry.getCharacterMeta === 'function')
            ? window.PandoraHeroRegistry.getCharacterMeta(speciesKey)
            : null;
        const charName = meta ? ((meta.badge || '⚔️') + ' ' + meta.name) : speciesKey;
        PandoraToast.show('🦊 Karakter berganti ke: ' + charName, 'info');
    }
}

function togglePlayMode() {
    if (isPlayMode) {
        stopPlayMode();
    } else {
        startPlayMode();
    }
}

const btnPlayFullDemo = document.getElementById('btn-play-full-demo');
if (btnPlayFullDemo) {
    btnPlayFullDemo.addEventListener('click', () => {
        if (isPlayMode) {
            if (window.PandoraGameSession) PandoraGameSession.exitDemo();
            else stopPlayMode();
            return;
        }
        if (typeof enterMobileGameView === 'function') enterMobileGameView();
        if (window.PandoraGameSession && PandoraGameSession.startFullDemo) PandoraGameSession.startFullDemo();
        else if (window.PandoraGameSession) PandoraGameSession.startDemo();
        else startPlayMode();
    });
}

const btnPlayMode = document.getElementById('btn-play-mode');
if (btnPlayMode) {
    btnPlayMode.addEventListener('click', () => {
        if (isPlayMode) {
            if (window.PandoraGameSession) PandoraGameSession.exitDemo();
            else stopPlayMode();
            return;
        }
        // Fullscreen ponsel harus diminta langsung dari klik
        if (typeof enterMobileGameView === 'function') enterMobileGameView();
        // Alur yang sama dengan tombol "Mulai" di build: tunggu semua model siap di balik layar pemuatan
        if (window.PandoraGameSession) PandoraGameSession.startDemo();
        else startPlayMode();
    });
}

const btnToggleBattle = document.getElementById('btn-toggle-battle-mode');
if (btnToggleBattle) {
    btnToggleBattle.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof FoxAIManager !== 'undefined') {
            FoxAIManager.isBattleModeActive = !FoxAIManager.isBattleModeActive;
            btnToggleBattle.classList.toggle('active', FoxAIManager.isBattleModeActive);
            if (typeof PandoraToast !== 'undefined') {
                PandoraToast.show(FoxAIManager.isBattleModeActive ? '⚔️ AI Plasma Battle Mode: AKTIF!' : '🕊️ AI Plasma Battle Mode: NONAKTIF', 'info');
            }
        }
    });
}

// Pemilih karakter di toolbar hanya mengganti karakter; Play Demo tetap satu-satunya pemicu Play Mode.
// startPlayMode membaca #select-player-hero-folder, jadi nilainya diteruskan ke sana.
const selectPlayCharacter = document.getElementById('select-play-character');
if (selectPlayCharacter) {
    selectPlayCharacter.addEventListener('change', () => {
        const selPlayerHero = document.getElementById('select-player-hero-folder');
        if (!selPlayerHero || selPlayerHero.value === selectPlayCharacter.value) return;
        selPlayerHero.value = selectPlayCharacter.value;
        selPlayerHero.dispatchEvent(new Event('change', { bubbles: true }));
    });
}

// Shortcut Keyboard saat Demo Mode:
// Tekan angka 1-9 untuk berganti karakter secara dinamis dari PandoraHeroRegistry.characters
window.addEventListener('keydown', (e) => {
    if (!isPlayMode) return;
    if (e.key === 'Escape') {
        // Sama seperti build: Esc membuka menu jeda (Pengaturan + Keluar dari Demo / Lanjutkan)
        if (window.PandoraGameSession) PandoraGameSession.openPause();
        else stopPlayMode();
        return;
    }
    // Build: karakter ditentukan per stage, ganti karakter dengan angka tidak tersedia
    if (window.PandoraGameSession && PandoraGameSession.rulesActive()) return;
    // Abaikan jika fokus sedang berada pada form input/textarea
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) {
        return;
    }
    const num = parseInt(e.key, 10);
    // tombol 1 milik pancing (keluarkan / simpan joran) selama sistem memancing ada
    if (num === 1 && window.PandoraFishing) return;
    if (!isNaN(num) && num >= 1 && num <= 9) {
        const chars = (window.PandoraHeroRegistry && Array.isArray(window.PandoraHeroRegistry.characters))
            ? window.PandoraHeroRegistry.characters
            : null;
        if (chars && chars[num - 1]) {
            e.preventDefault();
            switchFoxSpecies(chars[num - 1].id);
        }
    }
});
