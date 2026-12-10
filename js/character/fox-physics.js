/* Low-Poly Fox Physics, Locomotion, 3D Collision, and Spring-Arm Camera Occlusion */

const keys = { w: false, a: false, s: false, d: false, shift: false, space: false, q: false };
window.keys = keys;

// ========================================================
// FIX ROTASI KAMERA SAAT SPRINT (SHIFT + DRAG MOUSE)
// OrbitControls bawaan Three.js mengubah LEFT CLICK menjadi PAN jika event.shiftKey == true.
// Saat enablePan = false di Play Mode, OrbitControls membatalkan rotasi mouse.
// ========================================================
try {
    const _origShiftGetter = Object.getOwnPropertyDescriptor(MouseEvent.prototype, 'shiftKey')?.get;
    if (_origShiftGetter) {
        Object.defineProperty(MouseEvent.prototype, 'shiftKey', {
            get() {
                // Di Play Mode, pointer / mouse event selalu mengabaikan shiftKey agar kamera bebas berputar saat sprint
                if (typeof isPlayMode !== 'undefined' && isPlayMode) {
                    return false;
                }
                return _origShiftGetter.call(this);
            },
            configurable: true
        });
    }
} catch (err) {
    console.warn('ShiftKey proxy fallback:', err);
}

function preventOrbitControlsShiftPan(e) {
    if (typeof isPlayMode !== 'undefined' && isPlayMode) {
        try {
            Object.defineProperty(e, 'shiftKey', {
                get: () => false,
                configurable: true
            });
        } catch (err) {}
    }
}
window.addEventListener('pointerdown', preventOrbitControlsShiftPan, { capture: true });
window.addEventListener('pointermove', preventOrbitControlsShiftPan, { capture: true });
window.addEventListener('mousedown', preventOrbitControlsShiftPan, { capture: true });
window.addEventListener('mousemove', preventOrbitControlsShiftPan, { capture: true });

window.addEventListener('keydown', (e) => {
    if (!isPlayMode) return;
    const k = e.key ? e.key.toLowerCase() : '';
    const code = e.code || '';
    if (k === 'w' || k === 'arrowup' || code === 'KeyW') keys.w = true;
    if (k === 's' || k === 'arrowdown' || code === 'KeyS') keys.s = true;
    if (k === 'a' || k === 'arrowleft' || code === 'KeyA') keys.a = true;
    if (k === 'd' || k === 'arrowright' || code === 'KeyD') keys.d = true;
    if (k === 'shift' || code === 'ShiftLeft' || code === 'ShiftRight') keys.shift = true;
    if (k === ' ' || code === 'Space') {
        e.preventDefault();
        // Menahan spasi tidak boleh memicu lompatan berulang
        if (!e.repeat) keys.space = true;
    }
    if (k === 'q' || code === 'KeyQ') {
        if (window.PandoraCrashFall && PandoraCrashFall.active) return;
        keys.q = true;
        // Q = tombol O: dodge sekali tekan, auto-repeat dari tombol yang ditahan diabaikan
        // Saat joran dipegang, Q = lempar / sentak / gulung (lihat js/fishing/fishing-system.js)
        // Tangan kosong + hero punya circle.fbx: Q memutar klip itu, bukan dodge
        if (!e.repeat && !(window.PandoraFishing && PandoraFishing.onCircleDown())) {
            if (window.PandoraPebbleThrow && PandoraPebbleThrow.onCircleDown()) { /* ambil / bidik kerikil */ }
            else if (window.PandoraDodge) PandoraDodge.request();
        }
    }
    if (k === 'c' || code === 'KeyC') {
        if (window.PandoraCrashFall && PandoraCrashFall.active) return;
        manualProne = !manualProne;
        if (!manualProne) foxIdleTimer = 0;
    }
    if (keys.w || keys.s || keys.a || keys.d || keys.space) {
        manualProne = false;
        foxIdleTimer = 0;
        if (typeof wolfCharacter !== 'undefined' && wolfCharacter) {
            if (wolfCharacter.isTakingHit) return; // Hit stun: tidak bisa membatalkan animasi hit dengan tombol gerak
            // Input terakhir = prioritas: hanya tombol gerak yang BARU ditekan (bukan auto-repeat / tombol
            // yang sudah ditahan sebelum klik kanan) yang membatalkan tendangan.
            const isMoveKey = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k) ||
                ['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(code);
            if (isMoveKey && !e.repeat) {
                if (wolfCharacter.isKicking && !wolfCharacter.isFlyingKick && typeof wolfCharacter.cancelKick === 'function') wolfCharacter.cancelKick();
                if (wolfCharacter.isPunching && !wolfCharacter.isFlyingPunch && typeof wolfCharacter.cancelPunch === 'function') wolfCharacter.cancelPunch();
            }
            wolfCharacter.idleTimer = 0.0;
            wolfCharacter.activeIdleKey = null;
            wolfCharacter.idleCycleTimer = 0.0;
        }
    }
});

window.addEventListener('keyup', (e) => {
    if (!isPlayMode) return;
    const k = e.key ? e.key.toLowerCase() : '';
    const code = e.code || '';
    if (k === 'w' || k === 'arrowup' || code === 'KeyW') keys.w = false;
    if (k === 's' || k === 'arrowdown' || code === 'KeyS') keys.s = false;
    if (k === 'a' || k === 'arrowleft' || code === 'KeyA') keys.a = false;
    if (k === 'd' || k === 'arrowright' || code === 'KeyD') keys.d = false;
    if (k === 'shift' || code === 'ShiftLeft' || code === 'ShiftRight') keys.shift = false;
    if (k === ' ' || code === 'Space') keys.space = false;
    if (k === 'q' || code === 'KeyQ') {
        keys.q = false;
        if (window.PandoraFishing) PandoraFishing.onCircleUp();
        if (window.PandoraPebbleThrow) PandoraPebbleThrow.onCircleUp();
    }

    // FIX BUG: Saat pemain melepas tombol gerak, reset idleTimer seketika ke 0.0
    // sehingga variasi idle lanjutan TIDAK AKAN PERNAH langsung muncul
    const anyMoveActive = keys.w || keys.s || keys.a || keys.d || keys.space;
    if (!anyMoveActive && typeof wolfCharacter !== 'undefined' && wolfCharacter) {
        wolfCharacter.idleTimer = 0.0;
        wolfCharacter.activeIdleKey = null;
        wolfCharacter.idleCycleTimer = 0.0;
    }
});

// User preferred camera distance (bisa di zoom in/out bebas oleh user)
// Jarak awal kamera: seluruh tubuh karakter terlihat dengan ruang di sekitarnya
const PLAY_CAMERA_START_DIST = 3.5;
const PLAY_CAMERA_START_PITCH = 6.0;
const PLAY_CAMERA_PITCH = 6.0;       // Sudut normal: setinggi bahu, hampir datar
// Kamera tengah (simetris, gaya action RPG seperti Wukong): karakter tepat di tengah layar.
// Isi > 0 untuk kamera bahu: gambarnya yang digeser (terhadap lebar layar), bukan posisi kamera,
// karena yaw kamera dihitung ulang dari posisi kamera tiap frame.
const PLAY_CAMERA_SHOULDER = 0.0;
// Kamera hanya digerakkan pemain. Bantuan otomatisnya kecil dan langsung mengalah saat kamera digeser.
const PLAY_CAMERA_MIN_PITCH = -12.0; // Bisa melihat ke atas, ke tajuk pohon dan langit
const PLAY_CAMERA_MAX_PITCH = 55.0;
const CAMERA_MOUSE_YAW = 0.0045;
const CAMERA_MOUSE_PITCH = 0.0035;
const CAMERA_STRAFE_ASSIST = 0.38;   // Radian/detik: kamera ikut sedikit saat berjalan ke samping
const CAMERA_ASSIST_DELAY = 1.2;     // Detik setelah kamera digeser sebelum bantuan aktif lagi
const CAMERA_BOSS_ASSIST = 1.6;      // Kecepatan menoleh pelan ke bos
const CAMERA_BOSS_ASSIST_ANGLE = 0.45; // Bos dalam sudut ini sudah terlihat, kamera tidak perlu menoleh
const CAMERA_BOSS_AIM_SMOOTH = 3.0;   // Arah ke bos dihaluskan, agar langkah kecil bos tidak menggoyang kamera
const CAMERA_BOSS_NEAR = 2.0;         // Di bawah jarak ini arah ke bos berubah terlalu cepat, bantuan dimatikan
const CAMERA_BOSS_FULL = 5.0;         // Bantuan penuh mulai jarak ini
const CAMERA_ATTACK_ASSIST = 2.2;    // Kecepatan menoleh pelan ke musuh yang diserang
const CAMERA_ATTACK_ASSIST_ANGLE = 0.7; // Musuh dalam sudut ini sudah cukup terlihat, kamera tidak perlu menoleh
let userPreferredDist = PLAY_CAMERA_START_DIST;
let currentCamDist = PLAY_CAMERA_START_DIST;
let isCameraOccluded = false;

// ========================================================
// AUTO ZOOM-OUT SAAT FOX TERTUTUP TERRAIN / RUMPUT
// Saat fox occluded oleh bukit/rumput, kamera otomatis
// mundur (zoom out) agar fox tetap terlihat di viewport.
// ========================================================
let _autoZoomOutActive = false;          // apakah kamera sedang mendekat karena fox tertutup
let _autoZoomOutDist = 0.0;             // jarak yang dikurangi saat fox tertutup
let _autoZoomOccludedTimer = 0.0;       // berapa lama fox sudah occluded (debounce)
const AUTO_ZOOM_TRIGGER_DELAY = 0.08;   // detik sebelum mulai mendekat (menghindari false positive)
const AUTO_ZOOM_MAX_EXTRA = 7.5;        // maksimum jarak yang dikurangi (meter)
const AUTO_ZOOM_MIN_DIST = 1.6;         // kamera tidak mendekat lebih dari ini
const AUTO_ZOOM_STEP_SPEED = 9.0;       // kecepatan mendekat (m/s)
const AUTO_ZOOM_RECOVER_SPEED = 3.0;    // kecepatan kembali ke jarak semula (m/s)
// Spring arm: benda padat di antara karakter dan kamera membuat kamera langsung maju ke depannya
const SPRING_ARM_PADDING = 0.35;        // Jarak aman kamera dari permukaan penghalang
const SPRING_ARM_MIN_DIST = 0.6;        // Penghalang yang sangat dekat tetap tidak boleh menelan kamera
const SPRING_ARM_IN_RATE = 22.0;        // Maju cepat saat tertutup
const SPRING_ARM_OUT_SPEED = 3.5;       // Kembali pelan (m/s) setelah bebas, supaya tidak tersentak
let _springArmDist = Infinity;
const _springArmRay = new THREE.Raycaster();
const _springArmDir = new THREE.Vector3();
const _springArmCandidates = [];

// Jarak bebas terdekat dari titik fokus ke arah kamera: batu, batang pohon, dataran, objek impor, dan bukit
function measureSpringArm(origin, dir, maxDist) {
    _springArmCandidates.length = 0;
    const near = (object) => object && object.visible !== false
        && Math.hypot(object.position.x - origin.x, object.position.z - origin.z) < maxDist + 6;
    if (typeof rocksList !== 'undefined') rocksList.forEach(rock => { if (near(rock)) _springArmCandidates.push(rock); });
    if (typeof treesList !== 'undefined') treesList.forEach(tree => {
        if (near(tree)) _springArmCandidates.push((tree.userData && tree.userData.trunkGroup) || tree);
    });
    if (window.PandoraPlateaus) PandoraPlateaus.meshes.forEach(mesh => _springArmCandidates.push(mesh));
    if (Array.isArray(window.importedObjectsList)) window.importedObjectsList.forEach(item => {
        if (item && item.root && item.hasCollision !== false && near(item.root)) _springArmCandidates.push(item.root);
    });
    let hit = maxDist;
    if (_springArmCandidates.length > 0) {
        _springArmRay.set(origin, dir);
        _springArmRay.near = 0.25;
        _springArmRay.far = maxDist;
        const hits = _springArmRay.intersectObjects(_springArmCandidates, true);
        if (hits.length > 0) hit = hits[0].distance;
    }
    // Bukit: titik pertama di sepanjang garis yang berada di bawah permukaan tanah
    if (typeof getTerrainHeightFast === 'function') {
        for (let s = 0.6; s < hit; s += 0.3) {
            const x = origin.x + dir.x * s, y = origin.y + dir.y * s, z = origin.z + dir.z * s;
            if (y < getTerrainHeightFast(x, z) + 0.15) {
                hit = s;
                break;
            }
        }
    }
    return hit;
}

// ========================================================
// SISTEM VISUAL EAGLE VISION OUTLINE & SILUET (ASSASSIN'S CREED)
// ========================================================
let eagleVisionMaterialSkinned = null;
let eagleVisionMaterialStatic = null;
const eagleVisionUniforms = {
    uColor: { value: new THREE.Color(0xff2238) },    // Assassin's Creed crimson-red base
    uRimColor: { value: new THREE.Color(0xffaa33) }, // Intense orange-amber edge glow
    uTime: { value: 0.0 },
    uAlpha: { value: 0.0 }
};
let eagleVisionMeshList = [];
let currentEagleVisionAlpha = 0.0;
let lastEagleVisionRoot = null;
const _occlusionRaycaster = new THREE.Raycaster();
const _occlusionRayDir = new THREE.Vector3();
let _occlusionTimer = 0;
let _cachedFoxOccluded = false;

// Raycaster & vector khusus untuk collision mesh fisik bebatuan
const _rockRaycaster = new THREE.Raycaster();
const _rockRayDir = new THREE.Vector3();
const _rockRayOrigin = new THREE.Vector3();
const _pWorld = new THREE.Vector3();
const _pLocal = new THREE.Vector3();
const _resolvedLocal = new THREE.Vector3();
const _resolvedWorld = new THREE.Vector3();
const _rockInvMatrix = new THREE.Matrix4();

function getOrCreateEagleVisionMaterial(isSkinned = false) {
    if (isSkinned) {
        if (!eagleVisionMaterialSkinned) {
            eagleVisionMaterialSkinned = new THREE.ShaderMaterial({
                uniforms: eagleVisionUniforms,
                vertexShader: `
                    #ifdef USE_SKINNING
                        #include <skinning_pars_vertex>
                    #endif
                    varying vec3 vNormal;
                    varying vec3 vViewPosition;
                    void main() {
                        vec3 transformed = vec3( position );
                        vec3 objectNormal = vec3( normal );
                        #ifdef USE_SKINNING
                            #include <skinbase_vertex>
                            #include <skinnormal_vertex>
                            #include <skinning_vertex>
                        #endif
                        // Ekspansi normal mikro untuk outline siluet luar yang presisi & tajam
                        vec3 expanded = transformed + objectNormal * 0.012;
                        vec4 mvPosition = modelViewMatrix * vec4(expanded, 1.0);
                        vNormal = normalize(normalMatrix * objectNormal);
                        vViewPosition = -mvPosition.xyz;
                        gl_Position = projectionMatrix * mvPosition;
                    }
                `,
                fragmentShader: `
                    uniform vec3 uColor;
                    uniform vec3 uRimColor;
                    uniform float uTime;
                    uniform float uAlpha;
                    varying vec3 vNormal;
                    varying vec3 vViewPosition;
                    void main() {
                        if (uAlpha <= 0.001) discard;
                        vec3 normal = normalize(vNormal);
                        vec3 viewDir = normalize(vViewPosition);
                        
                        // Fresnel rim highlight (Eagle Vision edge radiance khas Assassin's Creed)
                        float NdotV = max(0.0, dot(normal, viewDir));
                        float rim = 1.0 - NdotV;
                        float rimFactor = pow(rim, 2.0);

                        // Scanline / Holographic subtle pulse
                        float pulse = 0.88 + 0.12 * sin(uTime * 4.5);
                        
                        vec3 col = mix(uColor, uRimColor, rimFactor * 0.90) * pulse;
                        // Siluet dalam transparan elegan, tepi luar berpendar terang
                        float alpha = (0.42 + 0.58 * rimFactor) * uAlpha;
                        
                        gl_FragColor = vec4(col, alpha);
                    }
                `,
                transparent: true,
                depthTest: false,  // Tembus rintangan 3D (X-Ray Eagle Vision)
                depthWrite: false, // Tidak merusak z-buffer scene
                side: THREE.FrontSide,
                skinning: true
            });
        }
        return eagleVisionMaterialSkinned;
    } else {
        if (!eagleVisionMaterialStatic) {
            eagleVisionMaterialStatic = new THREE.ShaderMaterial({
                uniforms: eagleVisionUniforms,
                vertexShader: `
                    varying vec3 vNormal;
                    varying vec3 vViewPosition;
                    void main() {
                        vNormal = normalize(normalMatrix * normal);
                        // Ekspansi normal mikro untuk outline siluet luar yang presisi & tajam
                        vec3 expanded = position + normal * 0.012;
                        vec4 mvPosition = modelViewMatrix * vec4(expanded, 1.0);
                        vViewPosition = -mvPosition.xyz;
                        gl_Position = projectionMatrix * mvPosition;
                    }
                `,
                fragmentShader: `
                    uniform vec3 uColor;
                    uniform vec3 uRimColor;
                    uniform float uTime;
                    uniform float uAlpha;
                    varying vec3 vNormal;
                    varying vec3 vViewPosition;
                    void main() {
                        if (uAlpha <= 0.001) discard;
                        vec3 normal = normalize(vNormal);
                        vec3 viewDir = normalize(vViewPosition);
                        
                        float NdotV = max(0.0, dot(normal, viewDir));
                        float rim = 1.0 - NdotV;
                        float rimFactor = pow(rim, 2.0);

                        float pulse = 0.88 + 0.12 * sin(uTime * 4.5);
                        
                        vec3 col = mix(uColor, uRimColor, rimFactor * 0.90) * pulse;
                        float alpha = (0.42 + 0.58 * rimFactor) * uAlpha;
                        
                        gl_FragColor = vec4(col, alpha);
                    }
                `,
                transparent: true,
                depthTest: false,
                depthWrite: false,
                side: THREE.FrontSide,
                skinning: false
            });
        }
        return eagleVisionMaterialStatic;
    }
}

function ensureFoxEagleVisionSystem(wolfChar) {
    if (!wolfChar || !wolfChar.root) return;
    const root = wolfChar.root;

    const meshesToTwin = [];
    root.traverse((child) => {
        if (child.isMesh && !child.userData.isEagleVisionTwin && !child.userData.isShadowProxy) {
            meshesToTwin.push(child);
        }
    });

    // Jika mesh model karakter belum siap / masih di-load oleh asset manager, tunggu
    if (meshesToTwin.length === 0) return;

    // Jika sudah memiliki twin yang valid dan jumlahnya sesuai
    if (lastEagleVisionRoot === root && root.userData.hasEagleVisionTwins && eagleVisionMeshList.length === meshesToTwin.length) {
        return;
    }

    // Bersihkan twin lama jika ada
    for (let i = 0; i < eagleVisionMeshList.length; i++) {
        const oldTwin = eagleVisionMeshList[i];
        if (oldTwin && oldTwin.parent) {
            oldTwin.parent.remove(oldTwin);
        }
    }
    eagleVisionMeshList = [];

    const matSkinned = getOrCreateEagleVisionMaterial(true);
    const matStatic = getOrCreateEagleVisionMaterial(false);

    for (let i = 0; i < meshesToTwin.length; i++) {
        const origMesh = meshesToTwin[i];
        let twin;
        if (origMesh.isSkinnedMesh && origMesh.skeleton) {
            twin = new THREE.SkinnedMesh(origMesh.geometry, window.PandoraAttachmentSystem && PandoraAttachmentSystem.bodyClipMaterial ? PandoraAttachmentSystem.bodyClipMaterial(origMesh, matSkinned) : matSkinned);
            twin.bind(origMesh.skeleton, origMesh.bindMatrix);
            if (origMesh.bindMode) twin.bindMode = origMesh.bindMode;
            if (origMesh.bindMatrixInverse) twin.bindMatrixInverse.copy(origMesh.bindMatrixInverse);
        } else {
            twin = new THREE.Mesh(origMesh.geometry, matStatic);
        }
        twin.name = 'eagleVisionTwin_' + i;
        twin.userData.isEagleVisionTwin = true;
        twin.renderOrder = 999999;
        twin.castShadow = false;
        twin.receiveShadow = false;
        twin.frustumCulled = false;
        twin.position.copy(origMesh.position);
        twin.rotation.copy(origMesh.rotation);
        twin.scale.copy(origMesh.scale);
        twin.visible = false;
        origMesh.parent.add(twin);
        eagleVisionMeshList.push(twin);
    }

    root.userData.hasEagleVisionTwins = true;
    lastEagleVisionRoot = root;
}

function updateFoxEagleVisionVisibility(isOccluded, dt, elapsed) {
    const targetAlpha = isOccluded ? 1.0 : 0.0;
    const fadeRate = isOccluded ? 10.0 : 8.0;
    currentEagleVisionAlpha += (targetAlpha - currentEagleVisionAlpha) * Math.min(1.0, fadeRate * dt);

    eagleVisionUniforms.uAlpha.value = currentEagleVisionAlpha;
    eagleVisionUniforms.uTime.value = elapsed;

    const shouldShow = (currentEagleVisionAlpha > 0.01);
    for (let i = 0; i < eagleVisionMeshList.length; i++) {
        const twin = eagleVisionMeshList[i];
        if (twin && twin.visible !== shouldShow) {
            twin.visible = shouldShow;
        }
    }
}

// Deteksi saat user menahan / menggeser kamera secara manual (Multi-Touch & Mouse)
let isUserHoldingCamera = false;
let isUserMouseDown = false;
let isInteractingWithCamera = false;
let activeCameraTouches = new Map();
let lastPinchDistance = null;

// Persistent camera orbit angles (memastikan kamera tidak pernah terpental/jitter oleh ground clamp atau OrbitControls)
let camOrbitYaw = null;
let camOrbitPitch = THREE.MathUtils.degToRad(PLAY_CAMERA_PITCH);
let _cameraLookIdle = Infinity;
let _camMouseLastX = 0;
let _camMouseLastY = 0;

// Delta akumulasi rotasi kamera dari sentuhan layar mobile (Multitouch look)
let pendingCameraYawDelta = 0.0;
let pendingCameraPitchDelta = 0.0;

// Multi-Touch listener pada Canvas (Kamera bebas digerakkan bersamaan dengan Analog Joystick)
window.addEventListener('touchstart', (e) => {
    if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
        const touch = e.changedTouches[i];

        // 1. Abaikan touch joystick (baik via touchId maupun area kiri layar untuk analog)
        if (typeof window.activeJoystickTouchId !== 'undefined' && window.activeJoystickTouchId !== null && touch.identifier === window.activeJoystickTouchId) {
            continue;
        }

        const el = document.elementFromPoint(touch.clientX, touch.clientY);
        const inJoystick = el && el.closest && el.closest('#mobile-joystick-zone');
        // Dedikasi area kiri bawah layar (45% lebar layar) untuk kontrol joystick gerak, BUKAN kamera
        const inLeftMovementZone = (touch.clientX < window.innerWidth * 0.45 && touch.clientY > window.innerHeight * 0.30);
        const inActionBtn = el && el.closest && el.closest('.mobile-action-btn');
        const inToolbar = el && el.closest && el.closest('#top-toolbar');
        const inSpecies = el && el.closest && el.closest('#fox-species-bar');

        if (!inJoystick && !inLeftMovementZone && !inActionBtn && !inToolbar && !inSpecies) {
            activeCameraTouches.set(touch.identifier, { x: touch.clientX, y: touch.clientY });
            isInteractingWithCamera = true;
        }
    }

    if (activeCameraTouches.size >= 2) {
        const touches = Array.from(activeCameraTouches.values());
        lastPinchDistance = Math.hypot(touches[0].x - touches[1].x, touches[0].y - touches[1].y);
    } else {
        lastPinchDistance = null;
    }
}, { passive: true });

window.addEventListener('touchmove', (e) => {
    if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
    let cameraTouchMoved = false;

    // Geser kamera dengan jari kamera (bahkan saat jempol lain sedang menekan joystick atau action button)
    for (let i = 0; i < e.changedTouches.length; i++) {
        const touch = e.changedTouches[i];

        // Pastikan bukan touch joystick
        if (typeof window.activeJoystickTouchId !== 'undefined' && window.activeJoystickTouchId !== null && touch.identifier === window.activeJoystickTouchId) {
            activeCameraTouches.delete(touch.identifier);
            continue;
        }

        if (activeCameraTouches.has(touch.identifier)) {
            const prev = activeCameraTouches.get(touch.identifier);
            let dx = touch.clientX - prev.x;
            let dy = touch.clientY - prev.y;

            // Clamp lonjakan delta per-frame untuk mencegah kamera terpental akibat teleport touch
            dx = THREE.MathUtils.clamp(dx, -60, 60);
            dy = THREE.MathUtils.clamp(dy, -60, 60);

            // Sensitivitas usapan jempol kamera mobile (natural, halus, dan presisi)
            // Arah vertikal (Pitch) di-reverse (inverted Y-axis) sesuai preferensi kontrol
            const SENSITIVITY_YAW = 0.0050;
            const SENSITIVITY_PITCH = 0.0040;
            pendingCameraYawDelta -= dx * SENSITIVITY_YAW;
            pendingCameraPitchDelta += dy * SENSITIVITY_PITCH;

            activeCameraTouches.set(touch.identifier, { x: touch.clientX, y: touch.clientY });
            cameraTouchMoved = true;
        }
    }

    if (activeCameraTouches.size >= 2) {
        const touches = Array.from(activeCameraTouches.values());
        const currentPinch = Math.hypot(touches[0].x - touches[1].x, touches[0].y - touches[1].y);
        if (lastPinchDistance !== null && lastPinchDistance > 10 && currentPinch > 10) {
            const pinchRatio = currentPinch / lastPinchDistance;
            // Batasi perubahan zoom per-frame agar kamera tidak terpental
            const zoomDelta = THREE.MathUtils.clamp((1.0 - pinchRatio) * userPreferredDist * 1.2, -0.6, 0.6);
            userPreferredDist = THREE.MathUtils.clamp(userPreferredDist + zoomDelta, 3.0, 18.0);
        }
        lastPinchDistance = currentPinch;
    }

    if (cameraTouchMoved) {
        isInteractingWithCamera = true;
    }
}, { passive: true });

function removeCameraTouches(e) {
    if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
        activeCameraTouches.delete(e.changedTouches[i].identifier);
    }
    if (activeCameraTouches.size < 2) {
        lastPinchDistance = null;
    }
    if (activeCameraTouches.size === 0) {
        isInteractingWithCamera = false;
    }
}

window.addEventListener('touchend', removeCameraTouches, { passive: true });
window.addEventListener('touchcancel', removeCameraTouches, { passive: true });

// Mouse fallback untuk desktop (hanya dianggap menggeser kamera bila di-drag > 6px, agar klik serang Punch/Kick tidak mengunci kamera)
let _camMouseDownButton = -1;
let _camMouseDownX = 0;
let _camMouseDownY = 0;
window.addEventListener('pointerdown', (e) => {
    if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
    if (e.pointerType === 'mouse' && e.target && e.target.tagName === 'CANVAS') {
        _camMouseDownButton = e.button;
        _camMouseDownX = e.clientX || 0;
        _camMouseDownY = e.clientY || 0;
        _camMouseLastX = _camMouseDownX;
        _camMouseLastY = _camMouseDownY;
    }
}, { capture: true });

window.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse') {
        _camMouseDownButton = -1;
        if (isUserMouseDown) {
            isUserMouseDown = false;
            isInteractingWithCamera = false;
        }
    }
});

window.addEventListener('pointermove', (e) => {
    if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
    if (e.pointerType === 'mouse') {
        if (e.buttons === 1 && _camMouseDownButton === 0) {
            const movedDist = Math.hypot((e.clientX || 0) - _camMouseDownX, (e.clientY || 0) - _camMouseDownY);
            if (movedDist > 6) {
                isUserMouseDown = true;
                isInteractingWithCamera = true;
                pendingCameraYawDelta -= ((e.clientX || 0) - _camMouseLastX) * CAMERA_MOUSE_YAW;
                pendingCameraPitchDelta += ((e.clientY || 0) - _camMouseLastY) * CAMERA_MOUSE_PITCH;
                _camMouseLastX = e.clientX || 0;
                _camMouseLastY = e.clientY || 0;
            }
        } else if (e.buttons === 0 && isUserMouseDown) {
            isUserMouseDown = false;
            isInteractingWithCamera = false;
        }
    }
});

// Listener langsung ke OrbitControls
if (typeof controls !== 'undefined' && controls && controls.addEventListener) {
    controls.addEventListener('start', () => {
        if (typeof isPlayMode !== 'undefined' && isPlayMode) {
            isInteractingWithCamera = true;
        }
    });
    controls.addEventListener('end', () => {
        if (typeof isPlayMode !== 'undefined' && isPlayMode) {
            isInteractingWithCamera = false;
        }
    });
}

window.addEventListener('wheel', (e) => {
    if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
    userPreferredDist = THREE.MathUtils.clamp(userPreferredDist + e.deltaY * 0.005, 3.0, 18.0);
}, { passive: true });

let currentSpeed = 0;
// Saat menabrak dinding, sisa kecepatan inilah yang membuat karakter bergeser menyusuri permukaannya
const WALL_SLIDE_KEEP = 0.6;
const WALL_HEAD_ON_DOT = -0.92; // Hanya tabrakan yang nyaris tegak lurus yang menghentikan langkah
let currentTurnRate = 0;
let backwardHoldTimer = 0.0;
let huntBlend = 0;
let velocityY = 0;
let isGrounded = true;
let foxInWaterState = false;
let isFoxSwimmingDeep = false;
let gaitPhase = 0;
let landingSquash = 0;

let nextEarTwitchTime = 1.2;
let earTwitchL = { x: 0, y: 0, z: 0 };
let earTwitchR = { x: 0, y: 0, z: 0 };
let nextTailFlickTime = 2.2;
let tailFlickAmp = 0;
let footstepCycle = 0;
let _runCamPhase = 0;
let _runCamBob = 0;
const _runBobRight = new THREE.Vector3();
const _runBobUp = new THREE.Vector3();

// Perilaku Hidup Idle Rubah Alami: Melihat sekeliling waspada & menekuk 1 kaki acak
let idleLookTimer = 0;
let idleLookTargetYaw = 0;
let idleLookTargetPitch = 0;
let idleLookTargetRoll = 0;
let idleLookCurrentYaw = 0;
let idleLookCurrentPitch = 0;
let idleLookCurrentRoll = 0;

let idlePawTimer = 2.2;
let idlePawActiveLeg = null; // 'FL', 'FR', 'BL', 'BR'
let idlePawDuration = 2.0;
let idlePawElapsed = 0;

// Idle State & Progressive Transitions: IDLE (Stand) -> SIT -> PRONE
let foxIdleTimer = 0;
let foxState = 'IDLE'; // 'IDLE' | 'SIT' | 'PRONE'
let foxProneBlend = 0.0; // 0.0 = Berdiri/Jalan/Lari, 1.0 = Mengendap Penuh (Full Prone / Stalking)
let foxSitBlend = 0.0;   // 0.0 = Berdiri, 1.0 = Duduk Santai (SIT)
let manualProne = false;
const FOX_IDLE_SIT_THRESHOLD = 3.5;   // Detik diam melihat sekeliling sebelum duduk (SIT)
const FOX_IDLE_PRONE_THRESHOLD = 8.0; // Detik diam lanjutan sebelum tiarap mengendap (PRONE)
window.foxIdleTimer = foxIdleTimer;
window.foxState = foxState;
window.foxProneBlend = foxProneBlend;
window.foxSitBlend = foxSitBlend;

const gravity = -26;
const jumpPower = 9.6;
const JUMP_RUN_HEIGHT = 0.4; // Tambahan tinggi dari fisika; sebagian besar tinggi lompatan sudah ada di animasi
let jumpFlightGravity = 0;   // Gravitasi lompatan agar waktu di udara sama dengan fase udara klip

function updateLegArticulation(leg, phase, intensity, isFront, crouchAmount, isPivotOnly = false) {}
function updateDogPaddleLegFront(leg, phase, intensity, isSprint, dt) {}
function updateDogPaddleLegBack(leg, phase, intensity, isSprint, dt) {}

// Realistic Knockback Physics State
let playerKnockbackVel = new THREE.Vector3();
window.playerKnockbackVel = playerKnockbackVel;

function applyPlayerKnockback(impulseVec, verticalPop = 0) {
    if (!wolfCharacter || !wolfCharacter.root) return;
    // Saat sedang mengeksekusi Flying Punch / Flying Kick, jangan intervensi posisi/animasi dengan knockback
    if (wolfCharacter.isFlyingPunch || wolfCharacter.isFlyingKick) {
        const dmgVignette = document.getElementById('player-damage-vignette');
        if (dmgVignette) {
            dmgVignette.classList.add('active');
            setTimeout(() => {
                if (dmgVignette) dmgVignette.classList.remove('active');
            }, 320);
        }
        return;
    }
    if (!wolfCharacter || !wolfCharacter.root) return;
    playerKnockbackVel.add(impulseVec);
    velocityY = Math.max(velocityY, 0) + verticalPop;
    isGrounded = false;
    landingSquash = 0.12;

    // Screen hit damage flash (red vignette)
    const dmgVignette = document.getElementById('player-damage-vignette');
    if (dmgVignette) {
        dmgVignette.classList.add('active');
        setTimeout(() => {
            if (dmgVignette) dmgVignette.classList.remove('active');
        }, 320);
    }

    if (typeof foxSoundFX !== 'undefined' && foxSoundFX.playJump) {
        foxSoundFX.playJump();
    }
}
window.applyPlayerKnockback = applyPlayerKnockback;

/**
 * Mencari dan mengunci musuh terdekat untuk sistem Camera Auto-Lock & Camera-Relative Movement.
 * Memprioritaskan musuh terdekat dengan sisa HP paling rendah, dengan target-stickiness
 * agar kamera tidak glitch atau berpindah-pindah target saat sedang bertarung.
 */
function getCombatLockTarget(playerRoot, acquireRange = 9.5, releaseRange = 12.0) {
    if (!playerRoot) return null;
    const list = (typeof spawnedFoxesList !== 'undefined' && Array.isArray(spawnedFoxesList)) ? spawnedFoxesList : [];
    if (list.length === 0) {
        playerRoot._combatLockTarget = null;
        window.currentCombatLockTarget = null;
        return null;
    }

    const pPos = playerRoot.position;

    // TARGET STICKINESS: Jika musuh sebelumnya masih hidup dan dalam jarak toleransi (releaseRange),
    // pertahankan target agar kamera dan kontrol analog stabil tanpa jitter
    const prev = playerRoot._combatLockTarget || playerRoot._lockedAttackTarget;
    if (prev && prev.root && prev.root.visible) {
        const isDead = (prev.ai && prev.ai.isDead) || (prev.model && prev.model.isDead) || ((prev.health || 0) <= 0);
        if (!isDead) {
            const curDist = pPos.distanceTo(prev.root.position);
            if (curDist <= releaseRange) {
                playerRoot._combatLockTarget = prev;
                window.currentCombatLockTarget = prev;
                return prev;
            }
        }
    }

    let bestTarget = null;
    let bestScore = Infinity;

    const forwardX = Math.sin(playerRoot.rotation.y);
    const forwardZ = Math.cos(playerRoot.rotation.y);

    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item || !item.root || !item.root.visible) continue;
        const isDead = (item.ai && item.ai.isDead) || (item.model && item.model.isDead) || ((item.health || 0) <= 0);
        if (isDead) continue;

        const ePos = item.root.position;
        const dx = ePos.x - pPos.x;
        const dz = ePos.z - pPos.z;
        const distSq = dx * dx + dz * dz;

        if (distSq > acquireRange * acquireRange || distSq < 0.04) continue;

        const dist = Math.sqrt(distSq);
        const dot = (dx / dist) * forwardX + (dz / dist) * forwardZ;

        const curHp = (item.ai && typeof item.ai.health === 'number') ? item.ai.health : (item.health || 100);
        const maxHp = (item.ai && typeof item.ai.maxHealth === 'number') ? item.ai.maxHealth : (item.maxHealth || 100);
        const hpRatio = THREE.MathUtils.clamp(curHp / Math.max(1, maxHp), 0, 1);

        // FORMULA SKOR: Jarak terdekat + HP bar terkecil - bias arah hadapan
        const score = (dist * 1.0) + (hpRatio * 1.5) - (dot * 0.4);

        if (score < bestScore) {
            bestScore = score;
            bestTarget = item;
        }
    }

    playerRoot._combatLockTarget = bestTarget;
    window.currentCombatLockTarget = bestTarget;
    return bestTarget;
}
window.getCombatLockTarget = getCombatLockTarget;

// Kamera encounter: keluar sedikit lebih jauh dari radius masuk agar tidak bolak-balik di tepi area
const BOSS_ENCOUNTER_EXIT_MARGIN = 3.0;
const BOSS_FOCUS_MAX_OFFSET = 0.9;  // Fokus kamera tidak bergeser lebih jauh dari ini, player tetap di tengah frame
const COMBAT_CAM_RELEASE_RANGE = 12.0;
const COMBAT_CAM_MAX_DIST = 8.5;
const ENCOUNTER_BLEND_IN_TIME = 0.9;
const ENCOUNTER_BLEND_OUT_TIME = 1.2;

let _bossEncounter = null;
let _bossCamRef = null;
let _combatCamRef = null;
let _bossCamBlend = 0.0;
let _bossAimPos = null;
let _combatCamBlend = 0.0;

function isEnemyAlive(item) {
    if (!item || !item.root || !item.root.visible) return false;
    if ((item.ai && item.ai.isDead) || (item.model && item.model.isDead)) return false;
    const hp = (item.ai && typeof item.ai.health === 'number') ? item.ai.health : (item.health || 0);
    return hp > 0;
}

/**
 * Boss terdekat yang masih hidup dengan player di dalam radius areanya.
 * Satu sumber kebenaran untuk kamera dan bar HP boss.
 */
function findActiveBossEnemy(playerRoot) {
    if (!playerRoot) return null;
    const list = (typeof spawnedFoxesList !== 'undefined' && Array.isArray(spawnedFoxesList))
        ? spawnedFoxesList
        : ((typeof window !== 'undefined' && Array.isArray(window.spawnedFoxesList)) ? window.spawnedFoxesList : []);

    let nearest = null;
    let nearestDist = Infinity;
    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item || !item.isBoss || !isEnemyAlive(item)) continue;
        const dist = playerRoot.position.distanceTo(item.root.position);
        let radius = (item.detectionRadius !== undefined) ? item.detectionRadius : 18.0;
        if (item === _bossEncounter) radius += BOSS_ENCOUNTER_EXIT_MARGIN;
        if (dist <= radius && dist < nearestDist) {
            nearest = item;
            nearestDist = dist;
        }
    }
    _bossEncounter = nearest;
    return nearest;
}

// Bobot transisi 0..1 dengan easing, agar masuk/keluar encounter tidak pernah melompat
// Menoleh pelan ke sasaran. deadAngle: sudut sasaran yang sudah dianggap terlihat.
function turnCameraToward(targetPos, fromPos, rate, dt, deadAngle = 0) {
    const toX = targetPos.x - fromPos.x;
    const toZ = targetPos.z - fromPos.z;
    if (Math.hypot(toX, toZ) < 0.05) return;
    let diff = (Math.atan2(-toX, -toZ) - camOrbitYaw) % (Math.PI * 2);
    if (diff < -Math.PI) diff += Math.PI * 2;
    if (diff > Math.PI) diff -= Math.PI * 2;
    if (Math.abs(diff) <= deadAngle) return;
    camOrbitYaw += (diff - Math.sign(diff) * deadAngle) * (1 - Math.exp(-rate * dt));
}

// Fokus kamera hanya boleh ditarik maju-mundur ke arah musuh; tarikan ke samping menggeser layar kiri-kanan
function removeSidewaysPart(offset) {
    const yaw = (typeof camOrbitYaw === 'number') ? camOrbitYaw : 0;
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
    const side = offset.x * rightX + offset.z * rightZ;
    offset.x -= rightX * side;
    offset.z -= rightZ * side;
}

// ========================================================
// KAMERA EKSPLORASI (gaya Phantom Blade Zero) <-> KAMERA PERTARUNGAN
// Tanpa musuh di sekitar: kamera di atas bahu kanan, karakter di sepertiga kiri layar, titik fokus
// setinggi dada, kamera setinggi bahu & hampir datar, sedikit lebih dekat dan lebih lebar (pemandangan
// terlihat). Begitu ada bos / minion hidup di dekat pemain, kamera kembali ke kamera pertarungan
// (karakter di tengah) dengan transisi halus, dan sebaliknya.
// ========================================================
const EXPLORE_CAM_FOV = 50;            // derajat (kamera pertarungan: BASE_CAM_FOV)
const BASE_CAM_FOV = 45;
const EXPLORE_CAM_SHOULDER = 0.16;     // karakter di ~34% lebar layar dari kiri
// Framing diukur dari tinggi asli karakter, jadi sama persis untuk karakter mana pun:
const EXPLORE_CAM_BODY_FILL = 0.655;   // dari persamaan proyeksi: kepala tepat ~34% dari atas, kaki ~98% (pitch 4°, FOV 50°)
const EXPLORE_CAM_FOCUS = 0.758;       // tengah layar = 75.8% tinggi tubuh dari kaki (dada atas)
const COMBAT_CAM_FOCUS = 0.95;         // pertarungan: x skala karakter (seperti sebelumnya)
const EXPLORE_CAM_PITCH = 4.0;         // derajat: hampir datar, sedikit menunduk (kamera setinggi bahu)
const EXPLORE_CAM_PITCH_RETURN = 1.2;  // kembali ke sudut eksplorasi saat kamera tidak digeser pemain
const EXPLORE_ENEMY_NEAR = 15.0;       // musuh sedekat ini -> kamera pertarungan
const EXPLORE_ENEMY_FAR = 19.0;        // ...dan baru kembali eksplorasi setelah musuh sejauh ini (tidak berkedip)
const EXPLORE_BLEND_IN_TIME = 1.0;     // detik transisi ke kamera eksplorasi
const EXPLORE_BLEND_OUT_TIME = 0.8;    // detik transisi ke kamera pertarungan
let _exploreBlend = 1.0;
let _enemyNearCam = false;

/** Ada musuh (bos maupun minion) yang masih hidup di dekat pemain? */
function isAnyEnemyNear(playerRoot) {
    if (!playerRoot) return false;
    const list = (typeof spawnedFoxesList !== 'undefined' && Array.isArray(spawnedFoxesList))
        ? spawnedFoxesList
        : ((typeof window !== 'undefined' && Array.isArray(window.spawnedFoxesList)) ? window.spawnedFoxesList : []);
    const range = _enemyNearCam ? EXPLORE_ENEMY_FAR : EXPLORE_ENEMY_NEAR;
    const r2 = range * range;
    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item || !isEnemyAlive(item)) continue;
        const dx = item.root.position.x - playerRoot.position.x, dz = item.root.position.z - playerRoot.position.z;
        if (dx * dx + dz * dz <= r2) return true;
    }
    return false;
}
window.isAnyEnemyNear = isAnyEnemyNear;

/** Tinggi berdiri karakter (dunia), dari mesh tubuh pose ikat; disimpan per karakter. */
function characterStandHeight(playerRoot, fallbackScale) {
    const ud = playerRoot.userData;
    if (ud.__camStandHeight && ud.__camStandHeightAt > performance.now() - 5000) return ud.__camStandHeight;
    let h = 0;
    playerRoot.traverse(m => {
        if (!m.isSkinnedMesh || !m.geometry || (m.userData && (m.userData.isClothCape || m.userData.isEagleVisionTwin))) return;
        for (let p = m.parent; p; p = p.parent) if (p.userData && p.userData.isAttachmentSocket) return;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        const bb = m.geometry.boundingBox;
        _camScaleTmp.setFromMatrixScale(m.matrixWorld);
        h = Math.max(h, (bb.max.y - bb.min.y) * _camScaleTmp.y);
    });
    if (!(h > 0.2)) h = 0.93 * (fallbackScale || 1.85);
    ud.__camStandHeight = h;
    ud.__camStandHeightAt = performance.now();
    return h;
}
const _camScaleTmp = new THREE.Vector3();

// Skala badan untuk collision (kapsul objek 3D, pohon, sesama karakter). root.scale tidak bisa dipakai apa adanya:
// hero FBX bersatuan cm (Fisher, dll.) diskalakan ~0.02 sehingga kapsulnya hanya beberapa milimeter dan objek
// ber-Auto Collision bisa ditembus. Bila skala tidak cocok dengan tinggi badan sebenarnya, skala dihitung dari tinggi itu.
function characterBodyScale(root, fallbackScale) {
    const s = (root && root.scale && root.scale.x) || fallbackScale || 1.85;
    if (!root) return s;
    const standH = characterStandHeight(root, s);
    const fromScale = 0.93 * s; // tinggi badan yang diasumsikan skala ini (sama dengan cadangan characterStandHeight)
    return (fromScale < standH * 0.5 || fromScale > standH * 2) ? standH / 0.93 : s;
}
window.characterBodyScale = characterBodyScale;

function stepEncounterBlend(value, isActive, dt) {
    return isActive
        ? Math.min(1.0, value + dt / ENCOUNTER_BLEND_IN_TIME)
        : Math.max(0.0, value - dt / ENCOUNTER_BLEND_OUT_TIME);
}
window.findActiveBossEnemy = findActiveBossEnemy;

// Kamera saat pemain gugur: mendekat perlahan sambil naik menjadi hampir top-down
const DEATH_CAM_DURATION = 3.6;
const DEATH_CAM_DISTANCE = 4.2;
const DEATH_CAM_PITCH = THREE.MathUtils.degToRad(80);
const DEATH_CAM_YAW_DRIFT = 0.1;
let _deathCam = null;

function updateDeathCamera(dt, playerRoot) {
    if (!_deathCam) {
        // kamera gugur selalu di tengah, tanpa geser bahu / FOV eksplorasi
        if (camera.view && camera.view.enabled) camera.clearViewOffset();
        if (camera.fov !== BASE_CAM_FOV) { camera.fov = BASE_CAM_FOV; camera.updateProjectionMatrix(); }
        // Animasi jatuh menggeser tubuh menjauh dari root, jadi kamera mengikuti tulang pinggul
        let hips = null;
        playerRoot.traverse(child => {
            if (!hips && child.isBone && /hips/i.test(child.name)) hips = child;
        });
        const focus = playerRoot.position.clone();
        focus.y += 1.1;
        const ray = camera.position.clone().sub(focus);
        _deathCam = {
            t: 0,
            hips,
            focus,
            yaw: Math.atan2(ray.x, ray.z),
            startPitch: Math.atan2(ray.y, Math.max(0.05, Math.hypot(ray.x, ray.z))),
            startDist: ray.length()
        };
    }
    const cam = _deathCam;
    cam.t = Math.min(1, cam.t + dt / DEATH_CAM_DURATION);
    const ease = cam.t * cam.t * cam.t * (cam.t * (cam.t * 6 - 15) + 10);
    cam.yaw += DEATH_CAM_YAW_DRIFT * dt;

    const bodyPoint = cam.hips ? cam.hips.getWorldPosition(new THREE.Vector3()) : playerRoot.position;
    cam.focus.lerp(bodyPoint, 1 - Math.exp(-3 * dt));

    const pitch = THREE.MathUtils.lerp(cam.startPitch, DEATH_CAM_PITCH, ease);
    const dist = THREE.MathUtils.lerp(cam.startDist, DEATH_CAM_DISTANCE, ease);

    camera.position.set(
        cam.focus.x + Math.sin(cam.yaw) * Math.cos(pitch) * dist,
        cam.focus.y + Math.sin(pitch) * dist,
        cam.focus.z + Math.cos(cam.yaw) * Math.cos(pitch) * dist
    );
    controls.target.copy(cam.focus);
    camera.lookAt(controls.target);
}

function updateWolfPhysics(dt, elapsed) {
    if (!wolfCharacter) return;
    dt = Math.min(dt, 0.05);

    // Kematian Pemain: Tetap di animasi dead (frame terakhir), hentikan pergerakan
    const isPlayerDead = !!((typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) || (wolfCharacter && wolfCharacter.isDead));
    if (isPlayerDead) {
        currentSpeed = 0;
        currentTurnRate = 0;
        velocityY = 0;
        if (wolfCharacter.root) {
            const groundH = typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(wolfCharacter.root.position.x, wolfCharacter.root.position.z) : 0;
            wolfCharacter.root.position.y = groundH;
        }
        if (typeof wolfCharacter.updateAnimation === 'function') {
            wolfCharacter.updateAnimation(dt, 0);
        }
        if (wolfCharacter.root) updateDeathCamera(dt, wolfCharacter.root);
        return;
    }
    _deathCam = null;

    const {
        root: foxRoot,
        bodyTiltGroup,
        neckJoint,
        headJoint,
        earLJoint,
        earRJoint,
        tailBaseJoint,
        tailMidJoint,
        tailTipJoint,
        legFL,
        legFR,
        legBL,
        legBR,
        BASE_HIP_Y
    } = wolfCharacter;

    const foxScale = foxRoot.scale.x || 1.85;

    // Ambil konfigurasi stats spesifik spesies yang sedang aktif
    const stats = (typeof getCurrentFoxStats === 'function') ? getCurrentFoxStats() : {
        walkSpeed: 1.65,
        runSpeed: 6.5,
        reverseSpeed: 1.2,
        turnRate: 2.6,
        turnAccel: 8.5,
        jumpPower: 5.2
    };

    const analogFwd = (typeof mobileJoystickForward !== 'undefined') ? mobileJoystickForward : 0;
    const analogTurn = (typeof mobileJoystickTurn !== 'undefined') ? mobileJoystickTurn : 0;

    // Normalisasi input kontrol dari Virtual Joystick Mobile atau Keyboard WASD
    let inputX = 0;
    let inputY = 0;
    const hasJoy = (typeof mobileJoystickForward !== 'undefined' && typeof mobileJoystickTurn !== 'undefined');
    const joyMag = hasJoy ? Math.hypot(mobileJoystickTurn, mobileJoystickForward) : 0;

    if (hasJoy && joyMag > 0.05) {
        inputX = mobileJoystickTurn;
        inputY = mobileJoystickForward;
    } else {
        if (keys.w) inputY += 1.0;
        if (keys.s) inputY -= 1.0;
        if (keys.a) inputX -= 1.0;
        if (keys.d) inputX += 1.0;
    }

    let inputMag = Math.hypot(inputX, inputY);
    if (inputMag > 1.0) {
        inputX /= inputMag;
        inputY /= inputMag;
    }
    // Saat membidik/melempar kerikil atau sedang memancing: kunci gerak jalan karakter dari analog/WASD
    window._pebbleAimInput = { x: inputX, y: inputY };
    if (window.PandoraFishingBusy || (window.PandoraPebbleThrow && (PandoraPebbleThrow.state === 'aim' || PandoraPebbleThrow.state === 'throw'))) {
        inputX = 0;
        inputY = 0;
        inputMag = 0;
    }
    // Duduk di batu (js/character/rock-seat.js): input gerak dipakai untuk berdiri, bukan berjalan
    const seatActive = !!(window.PandoraRockSeat && PandoraRockSeat.active);
    const seatMove = inputMag, seatJump = !!keys.space;
    if (seatActive) {
        inputX = 0;
        inputY = 0;
        inputMag = 0;
        keys.space = false;
    }
    // Jatuh & bangun akibat menabrak objek saat berlari: kunci seluruh gerak & aksi (hanya rotasi kamera yang aktif)
    const crashFallActive = !!(window.PandoraCrashFall && PandoraCrashFall.active);
    if (crashFallActive) {
        inputX = 0;
        inputY = 0;
        inputMag = 0;
        keys.space = false;
        keys.shift = false;
    }
    window.currentFoxInputMag = inputMag;

    // Update Sistem Stamina:
    // Berkurang saat sprint aktif (input gerak + Shift / joystick cepat), bertambah saat santai/diam
    const isMovingActively = inputMag > 0.15;
    const isSprintingAllowed = (typeof FoxStaminaState !== 'undefined')
        ? FoxStaminaState.update(dt, keys.shift, isMovingActively)
        : keys.shift;

    const isHunting = isSprintingAllowed;
    huntBlend = THREE.MathUtils.lerp(huntBlend, isHunting ? 1.0 : 0.0, 7.0 * dt);

    const walkSpeed = stats.walkSpeed;
    const huntRunSpeed = stats.runSpeed;
    const reverseSpeed = stats.reverseSpeed || 1.35;
    const fastReverseSpeed = stats.fastReverseSpeed || (reverseSpeed * 2.3);

    // Deteksi interupsi aksi oleh pergerakan pemain
    const hasMoveInput = inputMag > 0.05;
    if (wolfCharacter) {
        // Joystick / Input baru: HANYA batalkan serangan darat biasa jika sudah melewati fase benturan.
        // Flying kick & flying punch dikunci 1x penuh sampai mendarat agar tidak pernah terpotong/glitch!
        if (wolfCharacter.isKicking && !wolfCharacter.isFlyingKick && hasMoveInput && !wolfCharacter._joyWasActive && wolfCharacter.kickTimer > 0.35) {
            if (typeof wolfCharacter.cancelKick === 'function') wolfCharacter.cancelKick();
        }
        if (wolfCharacter.isPunching && !wolfCharacter.isFlyingPunch && hasMoveInput && !wolfCharacter._joyWasActive && wolfCharacter.punchTimer > 0.30) {
            if (typeof wolfCharacter.cancelPunch === 'function') wolfCharacter.cancelPunch();
        }
        wolfCharacter._joyWasActive = !!hasMoveInput;

        if (!wolfCharacter.isKicking && !wolfCharacter.isPunching && (hasMoveInput || Math.abs(currentSpeed) > 0.02 || Math.abs(currentTurnRate) > 0.02)) {
            wolfCharacter.idleTimer = 0.0;
            wolfCharacter.activeIdleKey = null;
            wolfCharacter.idleCycleTimer = 0.0;
        }
    }

    // Kunci kontrol saat lompat biasa (di tempat atau sambil berjalan) atau saat combat/terkena hit/shield.
    // Hanya lompat sambil sprint yang tetap melaju.
    // Klip lompat dengan root motion sudah memajukan karakter sendiri, jadi laju sprint ikut dikunci.
    const isStationaryJumping = !!(wolfCharacter && wolfCharacter.isJumping && (wolfCharacter.isStationaryJump || wolfCharacter.activeJumpKey === 'jumpNormal' || wolfCharacter.jumpRootMotion));
    const isPlayerInCombat = !!(wolfCharacter && (wolfCharacter.isKicking || wolfCharacter.isPunching || wolfCharacter.isTakingHit || wolfCharacter.isBlocking));
    const backflipStep = PandoraBackflip.update(dt, wolfCharacter, _bossEncounter, inputX, inputY, isGrounded);
    let isMovementLocked = isPlayerInCombat || isStationaryJumping || !!window.PandoraUltimateCasting || !!window.PandoraFishingBusy || backflipStep !== null || seatActive || crashFallActive;

    // Vektor arah pandangan kamera pada bidang horizontal (XZ ground plane)
    let camFwd;
    if (camOrbitYaw !== null && typeof camOrbitYaw === 'number') {
        camFwd = new THREE.Vector3(-Math.sin(camOrbitYaw), 0, -Math.cos(camOrbitYaw));
    } else {
        camFwd = new THREE.Vector3().subVectors(controls.target, camera.position);
        camFwd.y = 0;
        if (camFwd.lengthSq() > 0.0001) {
            camFwd.normalize();
        } else {
            camFwd.set(0, 0, 1);
        }
    }
    // Vektor sisi kanan kamera (camFwd x UP): [-camFwd.z, 0, camFwd.x]
    const camRight = new THREE.Vector3(-camFwd.z, 0, camFwd.x);

    // Arah pergerakan dunia yang dihitung relatif terhadap sudut pandang (POV) kamera
    const moveWorldDir = new THREE.Vector3()
        .addScaledVector(camFwd, inputY)
        .addScaledVector(camRight, inputX);
    const moveDirLen = moveWorldDir.length();
    if (moveDirLen > 0.0001) {
        moveWorldDir.normalize();
    }

    // Dodge (O / Q): arah analog relatif kamera, netral = ke depan. Selama berguling gerak biasa dikunci
    // dan root dipindah mengikuti root motion klip.
    const dodgeDir = (inputMag > DODGE_INPUT_DEADZONE && moveDirLen > 0.0001) ? moveWorldDir : null;
    const dodgeStep = PandoraDodge.update(dt, wolfCharacter, dodgeDir, isGrounded);
    if (dodgeStep !== null) isMovementLocked = true;

    // Gerakan tombol pad (tangan kosong): batal saat pemain mulai bergerak atau melompat
    if (window.PandoraPadMoves) PandoraPadMoves.update(dt, wolfCharacter, inputMag > DODGE_INPUT_DEADZONE || !!keys.space);
    if (window.PandoraCrashFall) PandoraCrashFall.update(dt, wolfCharacter);

    // Auto-Lock target musuh terdekat untuk orientasi pertarungan & kamera
    const combatTarget = getCombatLockTarget(foxRoot, 9.5, 12.0);

    let targetSpeed = 0;
    let isMovingBackward = false;
    let targetFacingYaw = foxRoot.rotation.y;
    let moveDisplacement = new THREE.Vector3();

    backwardHoldTimer = 0.0;

    if (isMovementLocked) {
        targetSpeed = 0;
        currentSpeed = 0;
        currentTurnRate = 0;
    } else {
        // Kontrol analog bebas berbasis POV kamera (Camera-Relative):
        // Saat menekan tombol S / arah analog mundur, karakter langsung berputar balik menghadap arah lari
        if (inputMag > 0.05) {
            isMovingBackward = false;
            targetSpeed = inputMag * (isHunting ? huntRunSpeed : walkSpeed);
            targetFacingYaw = Math.atan2(moveWorldDir.x, moveWorldDir.z);

            let yawDiff = (targetFacingYaw - foxRoot.rotation.y) % (Math.PI * 2);
            if (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
            if (yawDiff > Math.PI) yawDiff -= Math.PI * 2;

            // Saat memutar balik tajam (seperti mundur / S), buat putaran langsung cepat dan responsif
            const turnRateMultiplier = (Math.abs(yawDiff) > Math.PI * 0.50) ? 14.0 : stats.turnAccel;
            foxRoot.rotation.y += yawDiff * Math.min(1.0, turnRateMultiplier * dt);
            currentTurnRate = THREE.MathUtils.lerp(currentTurnRate, yawDiff * 6.0, stats.turnAccel * dt);

            moveDisplacement.copy(moveWorldDir);
        } else {
            targetSpeed = 0;
            currentTurnRate = THREE.MathUtils.lerp(currentTurnRate, 0, stats.turnAccel * dt);
        }
    }

    // Hitung vektor arah maju (Hero model menghadap +Z secara lokal)
    const forward = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), foxRoot.rotation.y);

    if (isMovementLocked) {
        currentSpeed = 0;
    } else {
        currentSpeed = THREE.MathUtils.lerp(currentSpeed, targetSpeed, 8.0 * dt);
    }
    window.currentFoxSpeed = currentSpeed;

    const speedNorm = Math.min(1, Math.abs(currentSpeed) / walkSpeed);
    const turnNorm = Math.abs(currentTurnRate) / (stats.turnRate || 2.5);
    const moveActivity = Math.max(speedNorm, turnNorm * 0.95);

    // Update HUD indicator jika ada
    const hudSpeed = document.getElementById('play-stat-speed');
    const hudState = document.getElementById('play-stat-state');
    if (hudSpeed) hudSpeed.innerText = (Math.abs(currentSpeed) * 2.2).toFixed(1) + ' m/s';

    if (hudState) {
        if (wolfCharacter && wolfCharacter.isBlocking) {
            hudState.innerText = "BERTAHAN (SHIELD / BLOCK)";
            hudState.style.color = "#38bdf8";
        } else if (wolfCharacter && wolfCharacter.isPunching) {
            hudState.innerText = "PUKULAN (PUNCH)";
            hudState.style.color = "#f59e0b";
        } else if (wolfCharacter && wolfCharacter.isKicking) {
            hudState.innerText = "TENDANGAN (KICK)";
            hudState.style.color = "#f43f5e";
        } else if (wolfCharacter && wolfCharacter.isJumping && wolfCharacter.isStationaryJump) {
            hudState.innerText = "LOMPAT DI TEMPAT";
            hudState.style.color = "#8be9fd";
        } else if (foxInWaterState) {
            hudState.innerText = isFoxSwimmingDeep ? "BERENANG (DOG PADDLE)" : "MENYEBRANG AIR (WADING)";
            hudState.style.color = "#06b6d4";
        } else if (!isGrounded) {
            hudState.innerText = "MELOMPAT (AIR)";
            hudState.style.color = "#8be9fd";
        } else if (typeof FoxStaminaState !== 'undefined' && FoxStaminaState.isExhausted) {
            hudState.innerText = "LELAH (KEHABISAN STAMINA)";
            hudState.style.color = "#ff5555";
        } else if (huntBlend > 0.4 && moveActivity > 0.05) {
            hudState.innerText = "HUNT MODE (SPRINT)";
            hudState.style.color = "#ff6e6e";
        } else if (huntBlend > 0.4) {
            hudState.innerText = "HUNT MODE (SIAGA)";
            hudState.style.color = "#ffb86c";
        } else if (Math.abs(currentSpeed) < 0.5 && Math.abs(currentTurnRate) > 0.05) {
            hudState.innerText = "BELOK DI TEMPAT";
            hudState.style.color = "#bd93f9";
        } else if (moveActivity > 0.05) {
            hudState.innerText = "BERJALAN (PULIH)";
            hudState.style.color = "#50fa7b";
        } else if (typeof foxProneBlend !== 'undefined' && foxProneBlend > 0.35) {
            hudState.innerText = "MENGENDAP (PRONE)";
            hudState.style.color = "#c084fc";
        } else {
            hudState.innerText = "IDLE (PULIH CEPAT)";
            hudState.style.color = "#ffd27d";
        }
    }

    if (Math.abs(currentSpeed) > 0.01 && !isMovementLocked) {
        const moveStep = moveDisplacement.clone().multiplyScalar(Math.abs(currentSpeed) * dt);
        foxRoot.position.add(moveStep);
        camera.position.add(moveStep);

        // Footstep sound & fase goyangan kamera lari (1 langkah = PI, 1 siklus kiri-kanan = 2*PI)
        const stepRate = isHunting ? 14 : 9;
        footstepCycle += dt * stepRate;
        _runCamPhase += dt * (stepRate * 0.5);
        if (_runCamPhase > Math.PI * 200) _runCamPhase -= Math.PI * 200;
        if (footstepCycle > Math.PI) {
            footstepCycle = 0;
            if (isGrounded && typeof foxSoundFX !== 'undefined' && foxSoundFX.playFootstep) {
                foxSoundFX.playFootstep({ cycle: true });
            }
        }
    }

    if (backflipStep) {
        foxRoot.position.addScaledVector(PandoraBackflip.direction, backflipStep);
        camera.position.addScaledVector(PandoraBackflip.direction, backflipStep);
    }
    if (dodgeStep) {
        foxRoot.position.addScaledVector(PandoraDodge.direction, dodgeStep);
        camera.position.addScaledVector(PandoraDodge.direction, dodgeStep);
    }

    // Realistic Knockback horizontal displacement & friction
    if (playerKnockbackVel.lengthSq() > 0.001 && !isPlayerInCombat) {
        foxRoot.position.x += playerKnockbackVel.x * dt;
        foxRoot.position.z += playerKnockbackVel.z * dt;
        camera.position.x += playerKnockbackVel.x * dt;
        camera.position.z += playerKnockbackVel.z * dt;
        playerKnockbackVel.multiplyScalar(Math.exp(-5.5 * dt));
    }

    // ========================================================
    // 1. COLLISION ANATOMI LENGKAP RUBAH TERHADAP POHON & OBJEK 3D
    // ========================================================
    // Simpul anatomis proteksi dari ujung hidung/moncong sampai pangkal ekor
    const fwdX = forward.x;
    const fwdZ = forward.z;
    let groundH = (typeof getTerrainHeightFast === 'function') ? getTerrainHeightFast(foxRoot.position.x, foxRoot.position.z) : 0;

    // Simpul anatomis kapsul silindris bipedal humanoid hero (100% mengikuti postur tegak)
    const bodyScale = characterBodyScale(foxRoot, foxScale);
    const heroRadius = 0.38 * (bodyScale / 1.85);
    const foxCollisionNodes = [
        { offset: 0.00, radius: heroRadius } // Silinder terpusat di badan/pinggang hero
    ];

    // Akumulasi vektor dorongan tabrakan objek solid (pohon, objek 3D GLB, batu besar) untuk mendeteksi tabrakan saat berlari
    const preColSpeed = Math.abs(currentSpeed);
    let crashPushX = 0, crashPushZ = 0, crashObstTopY = -Infinity;

    if (typeof treesList !== 'undefined' && Array.isArray(treesList) && treesList.length > 0) {
        const foxPosX = foxRoot.position.x;
        const foxPosZ = foxRoot.position.z;
        for (let iter = 0; iter < 2; iter++) {
            for (let i = 0; i < treesList.length; i++) {
                const tree = treesList[i];
                if (!tree || !tree.visible) continue;

                // Broadphase: lewati pohon yang berjarak > 4m dari tubuh rubah
                const treeDx = foxPosX - tree.position.x;
                const treeDz = foxPosZ - tree.position.z;
                if (treeDx * treeDx + treeDz * treeDz > 16.0) continue;

                let baseRadius = 0.32;
                const tType = (tree.userData && tree.userData.type) ? tree.userData.type.toLowerCase() : '';
                if (tType.includes('birch')) baseRadius = 0.22;
                else if (tType.includes('pine')) baseRadius = 0.45;

                const trunkScale = (tree.userData && tree.userData.trunkGroup) ? tree.userData.trunkGroup.scale.x : 1.0;
                const trunkRadius = baseRadius * trunkScale;

                for (let n = 0; n < foxCollisionNodes.length; n++) {
                    const node = foxCollisionNodes[n];
                    const nodeX = foxRoot.position.x + fwdX * node.offset;
                    const nodeZ = foxRoot.position.z + fwdZ * node.offset;

                    const dx = nodeX - tree.position.x;
                    const dz = nodeZ - tree.position.z;
                    const distSq = dx * dx + dz * dz;
                    const minAllowedDist = trunkRadius + node.radius;

                    if (distSq < minAllowedDist * minAllowedDist) {
                        const dist = Math.sqrt(distSq);
                        if (dist > 0.0001) {
                            const pushDist = minAllowedDist - dist;
                            const px = (dx / dist) * pushDist;
                            const pz = (dz / dist) * pushDist;
                            foxRoot.position.x += px;
                            foxRoot.position.z += pz;
                            camera.position.x += px;
                            camera.position.z += pz;
                            crashPushX += px;
                            crashPushZ += pz;
                            crashObstTopY = Math.max(crashObstTopY, foxRoot.position.y + 4.0);
                        } else {
                            foxRoot.position.x += minAllowedDist;
                            camera.position.x += minAllowedDist;
                            crashPushX += minAllowedDist;
                            crashObstTopY = Math.max(crashObstTopY, foxRoot.position.y + 4.0);
                        }
                    }
                }
            }
        }
    }

    // ========================================================
    // 1A2. COLLISION TERRA PAINT: batang pohon (presisi bentuk batang) & garis collision buatan di editor
    // ========================================================
    if (window.TerraPaint && TerraPaint.collideCircle) {
        // posisi frame lalu (setelah semua gerak & collision) dipakai untuk uji sapuan garis collision
        const ud = foxRoot.userData;
        // radius dari tinggi badan sebenarnya: hero FBX bersatuan cm punya skala root ~0.02, sehingga heroRadius
        // hanya beberapa milimeter dan garis/batang praktis setipis kertas (mudah ditembus)
        const tpRadius = THREE.MathUtils.clamp(0.38 * characterStandHeight(foxRoot, foxScale) / 1.72, 0.22, 1.2);
        const tc = TerraPaint.collideCircle(foxRoot.position.x, foxRoot.position.z, foxRoot.position.y, tpRadius, ud.tpPrevX, ud.tpPrevZ);
        if (tc) {
            foxRoot.position.x += tc.dx; foxRoot.position.z += tc.dz;
            camera.position.x += tc.dx; camera.position.z += tc.dz;
            // Hanya pohon & batu non-tebing yang memicu jatuh (tebing cliff & garis batas CLINES tidak memicu jatuh)
            if (tc.crashDx || tc.crashDz) {
                crashPushX += tc.crashDx;
                crashPushZ += tc.crashDz;
                if (typeof tc.crashTopY === 'number' && isFinite(tc.crashTopY)) {
                    crashObstTopY = Math.max(crashObstTopY, tc.crashTopY);
                }
            }
        }
        ud.tpPrevX = foxRoot.position.x; ud.tpPrevZ = foxRoot.position.z;
    }

    // ========================================================
    // 1C. COLLISION ASSET 3D IMPORT (GLB / GLTF)
    // Menahan laju rubah jika Auto Collision = ON (solid AABB / cylinder anti-tembus)
    // ========================================================
    // ========================================================
    // 1C. COLLISION PRESISI MESH SEGITIGA ASSET 3D IMPORT (GLB / GLTF)
    // Mengikuti bentuk asli permukaan mesh 3D (lubang/gerbang/terowongan bisa dilewati!)
    // ========================================================
    let glbGroundSupportY = -999;
    const preGlbX = foxRoot.position.x, preGlbZ = foxRoot.position.z;
    let glbHitWallFlag = false;
    if (window.PandoraGLBCollision && Array.isArray(window.importedObjectsList) && window.importedObjectsList.length > 0) {
        const maxGlbStepUp = (huntBlend > 0.4) ? 0.90 : 0.65;
        const glbRes = window.PandoraGLBCollision.resolveCharacterCollision(
            foxRoot.position,
            bodyScale,
            maxGlbStepUp,
            velocityY,
            (typeof camera !== 'undefined' && camera) ? camera.position : null,
            Math.abs(currentSpeed) > 0.05,
            dt
        );
        if (glbRes && glbRes.supportY > glbGroundSupportY) {
            glbGroundSupportY = glbRes.supportY;
        }
        if (glbRes && glbRes.hitWall) {
            glbHitWallFlag = true;
            if (currentSpeed > 0.1) {
                currentSpeed = Math.max(currentSpeed * 0.65, targetSpeed * WALL_SLIDE_KEEP);
            }
        }
    } else if (Array.isArray(window.importedObjectsList) && window.importedObjectsList.length > 0) {
        const foxPosX = foxRoot.position.x;
        const foxPosZ = foxRoot.position.z;
        const foxPosY = foxRoot.position.y;

        for (let iter = 0; iter < 3; iter++) {
            for (let i = 0; i < window.importedObjectsList.length; i++) {
                const item = window.importedObjectsList[i];
                if (!item || item.hasCollision === false || !item.root || !item.root.visible) continue;

                const rootPos = item.root.position;

                // Hitung atau perbarui world bounding box objek 3D untuk akurasi dimensi tinggi & lebar
                if (!item._box3) item._box3 = new THREE.Box3();
                item._box3.setFromObject(item.root);
                const box = item._box3;

                if (!box.isEmpty()) {
                    const objTop = box.max.y;
                    const objBottom = box.min.y;

                    // Lewati jika rubah secara vertikal jauh di bawah atau di atas objek
                    if (foxPosY + 1.7 < objBottom || foxPosY > objTop + 0.35) continue;

                    // Jika rubah mendarat di atas permukaan atap objek tinggi dari atas
                    if (foxPosY >= objTop - 0.25 && velocityY <= 0) {
                        continue;
                    }

                    // Solid collision terhadap bounding box 3D
                    for (let n = 0; n < foxCollisionNodes.length; n++) {
                        const node = foxCollisionNodes[n];
                        const nodeX = foxRoot.position.x + fwdX * node.offset;
                        const nodeZ = foxRoot.position.z + fwdZ * node.offset;
                        const nodeR = node.radius;

                        const clampX = THREE.MathUtils.clamp(nodeX, box.min.x, box.max.x);
                        const clampZ = THREE.MathUtils.clamp(nodeZ, box.min.z, box.max.z);

                        const diffX = nodeX - clampX;
                        const diffZ = nodeZ - clampZ;
                        const distSq = diffX * diffX + diffZ * diffZ;

                        if (distSq < nodeR * nodeR) {
                            const dist = Math.sqrt(distSq);
                            let pushX = 0, pushZ = 0;

                            if (dist > 0.0001) {
                                const pushAmt = nodeR - dist;
                                pushX = (diffX / dist) * pushAmt;
                                pushZ = (diffZ / dist) * pushAmt;
                            } else {
                                // Karakter berada di dalam volume: dorong keluar ke sisi terdekat
                                const dMinX = nodeX - box.min.x;
                                const dMaxX = box.max.x - nodeX;
                                const dMinZ = nodeZ - box.min.z;
                                const dMaxZ = box.max.z - nodeZ;
                                const minD = Math.min(dMinX, dMaxX, dMinZ, dMaxZ);

                                if (minD === dMinX) pushX = -(dMinX + nodeR);
                                else if (minD === dMaxX) pushX = (dMaxX + nodeR);
                                else if (minD === dMinZ) pushZ = -(dMinZ + nodeR);
                                else pushZ = (dMaxZ + nodeR);
                            }

                            foxRoot.position.x += pushX;
                            foxRoot.position.z += pushZ;
                            camera.position.x += pushX;
                            camera.position.z += pushZ;

                            if (currentSpeed > 0.1) {
                                currentSpeed = Math.max(currentSpeed * 0.4, targetSpeed * WALL_SLIDE_KEEP);
                            }
                        }
                    }
                } else {
                    // Fallback silinder jika bounding box kosong
                    const colRadius = item.collisionRadius || 1.2;
                    const colHeight = item.collisionHeight || 2.5;

                    const dxObj = foxPosX - rootPos.x;
                    const dzObj = foxPosZ - rootPos.z;
                    const maxCheckDist = colRadius + 4.0;
                    if (dxObj * dxObj + dzObj * dzObj > maxCheckDist * maxCheckDist) continue;
                    if (foxPosY < rootPos.y - 0.5 || foxPosY > rootPos.y + colHeight + 0.5) continue;

                    for (let n = 0; n < foxCollisionNodes.length; n++) {
                        const node = foxCollisionNodes[n];
                        const nodeX = foxRoot.position.x + fwdX * node.offset;
                        const nodeZ = foxRoot.position.z + fwdZ * node.offset;

                        const dx = nodeX - rootPos.x;
                        const dz = nodeZ - rootPos.z;
                        const distSq = dx * dx + dz * dz;
                        const minAllowedDist = colRadius + node.radius;

                        if (distSq < minAllowedDist * minAllowedDist) {
                            const dist = Math.sqrt(distSq);
                            if (dist > 0.0001) {
                                const pushDist = minAllowedDist - dist;
                                foxRoot.position.x += (dx / dist) * pushDist;
                                foxRoot.position.z += (dz / dist) * pushDist;
                                camera.position.x += (dx / dist) * pushDist;
                                camera.position.z += (dz / dist) * pushDist;
                            } else {
                                foxRoot.position.x += minAllowedDist;
                                camera.position.x += minAllowedDist;
                            }
                        }
                    }
                }
            }
        }
    }

    // Catat dorongan horizontal & perkiraan tinggi puncak dari tabrakan objek 3D GLB (termasuk fallback AABB)
    {
        const gdx = foxRoot.position.x - preGlbX, gdz = foxRoot.position.z - preGlbZ;
        const gLen = Math.hypot(gdx, gdz);
        if (glbHitWallFlag || gLen > 0.008) {
            crashPushX += gdx;
            crashPushZ += gdz;
            // Ukur tinggi objek 3D di arah tabrakan untuk tahu apakah objek rendah (bisa tersandung jatuh ke depan) atau tinggi
            const probeX = foxRoot.position.x - (gLen > 1e-4 ? (gdx / gLen) * 0.45 : forward.x * 0.45);
            const probeZ = foxRoot.position.z - (gLen > 1e-4 ? (gdz / gLen) * 0.45 : forward.z * 0.45);
            let glbTop = -Infinity;
            if (window.PandoraGLBCollision && typeof PandoraGLBCollision.surfaceAt === 'function') {
                glbTop = PandoraGLBCollision.surfaceAt(probeX, probeZ, foxRoot.position.y + 3.5, foxRoot.position.y);
            }
            if (glbTop <= -900 && Array.isArray(window.importedObjectsList)) {
                for (let gi = 0; gi < window.importedObjectsList.length; gi++) {
                    const it = window.importedObjectsList[gi];
                    if (!it || !it._box3 || it._box3.isEmpty()) continue;
                    const b = it._box3;
                    if (probeX >= b.min.x - 0.6 && probeX <= b.max.x + 0.6 && probeZ >= b.min.z - 0.6 && probeZ <= b.max.z + 0.6) {
                        if (b.max.y > glbTop) glbTop = b.max.y;
                    }
                }
            }
            crashObstTopY = Math.max(crashObstTopY, glbTop > -900 ? glbTop : (foxRoot.position.y + 3.0));
        }
    }

    // Collision presisi (OBB) terhadap rak masak wood-cook.glb yang di-spawn pemain lokal maupun pemain lain
    if (window.PandoraFishCook && PandoraFishCook.resolveCollision) {
        PandoraFishCook.resolveCollision(foxRoot.position, 0.36 * (bodyScale / 1.85));
    }

    // ========================================================
    // 1D. COLLISION PRESISI PLAYER VS AI ENEMY (ANTI-TEMBUS)
    // Karakter pemain dan AI enemy saling menolak secara presisi (solid)
    // ========================================================
    if (Array.isArray(window.spawnedFoxesList) && window.spawnedFoxesList.length > 0) {
        // Jarak silinder tabrakan tubuh (memungkinkan pukulan rapat mengenai lawan): 0.425 m per karakter
        // berukuran standar, dikali skala tubuh masing-masing (skala hero x skala instance)
        const playerBodyR = 0.425 * (bodyScale / 1.85);
        const pPos = foxRoot.position;
        for (let i = 0; i < window.spawnedFoxesList.length; i++) {
            const enemy = window.spawnedFoxesList[i];
            if (!enemy || !enemy.root || !enemy.root.visible) continue;
            const minPlayerEnemyDist = playerBodyR + 0.425 * (characterBodyScale(enemy.root, 1.85) / 1.85);
            const ePos = enemy.root.position;
            const dx = pPos.x - ePos.x;
            const dz = pPos.z - ePos.z;
            const distSq = dx * dx + dz * dz;
            if (distSq < minPlayerEnemyDist * minPlayerEnemyDist && distSq > 0.0001) {
                const dist = Math.sqrt(distSq);
                const push = minPlayerEnemyDist - dist;
                pPos.x += (dx / dist) * (push * 0.55);
                pPos.z += (dz / dist) * (push * 0.55);
                ePos.x -= (dx / dist) * (push * 0.45);
                ePos.z -= (dz / dist) * (push * 0.45);
                if (typeof camera !== 'undefined' && camera && camera.position) {
                    camera.position.x += (dx / dist) * (push * 0.55);
                    camera.position.z += (dz / dist) * (push * 0.55);
                }
            }
        }
    }

    // ========================================================
    // 1B. COLLISION PRESISI BEBATUAN (ORIENTED LOCAL SPACE - ANTI TEMBUS)
    // Menggunakan transformasi matriks dunia lokal (_rockInvMatrix)
    // 100% memperhitungkan posisi, rotasi penuh X/Y/Z, dan skala asli setiap batu
    // ========================================================
    const activeRocks = (typeof rocksList !== 'undefined' && Array.isArray(rocksList) && rocksList.length > 0)
        ? rocksList
        : ((typeof rocksGroup !== 'undefined' && rocksGroup.children) ? rocksGroup.children : (window.rocksList || []));
    let rockGroundSupportY = -999;

    if (activeRocks.length > 0) {
        // Step-up height realistis berdasarkan fisik dan anatomi rubah:
        // Rubah adalah satwa lincah berkaki panjang yang mampu melompati & menaiki bebatuan 
        // hingga 0.70m saat berjalan santai, dan 0.95m saat berlari / berburu (sprint/hunt).
        const maxStepUp = (huntBlend > 0.4) ? 0.95 : 0.70;

        const curFoxX = foxRoot.position.x;
        const curFoxY = foxRoot.position.y;
        const curFoxZ = foxRoot.position.z;

        // Sampling arah langkah kaki rubah (maju / mundur)
        const moveDirSign = (currentSpeed < -0.1) ? -1 : 1;
        const stepProbeDist = 0.42 * foxScale;
        const probeStepX = curFoxX + fwdX * stepProbeDist * moveDirSign;
        const probeStepZ = curFoxZ + fwdZ * stepProbeDist * moveDirSign;

        // Simpul anatomis proteksi tubuh rubah 3D untuk tebing batu tinggi / boulder raksasa
        // Simpul anatomis kapsul silindris vertikal 100% mengikuti bentuk tubuh humanoid hero:
        // Dari pergelangan kaki, pinggul, dada/bahu, hingga kepala rubah
        const heroScaleFactor = foxScale / 1.85;
        const rockCollisionNodes = [
            { offset: 0.00, height: 0.35 * heroScaleFactor, radius: 0.32 * heroScaleFactor }, // Kaki & pergelangan
            { offset: 0.00, height: 0.85 * heroScaleFactor, radius: 0.36 * heroScaleFactor }, // Pinggul & sabuk kimono
            { offset: 0.00, height: 1.35 * heroScaleFactor, radius: 0.38 * heroScaleFactor }, // Dada & bahu
            { offset: 0.04 * heroScaleFactor, height: 1.70 * heroScaleFactor, radius: 0.28 * heroScaleFactor }  // Kepala & moncong rubah
        ];

        for (let r = 0; r < activeRocks.length; r++) {
            const rock = activeRocks[r];
            if (!rock || !rock.visible) continue;

            const rData = rock.userData || {};
            const cX = rData.centerX !== undefined ? rData.centerX : rock.position.x;
            const cZ = rData.centerZ !== undefined ? rData.centerZ : rock.position.z;
            const maxR = (rData.radiusMax || Math.max(rock.scale.x, rock.scale.z) * 1.5) + 2.0;

            const rdx = curFoxX - cX;
            const rdz = curFoxZ - cZ;
            if (rdx * rdx + rdz * rdz > maxR * maxR) continue;

            rock.updateMatrixWorld(true);
            _rockInvMatrix.copy(rock.matrixWorld).invert();

            // Puncak batu dan ketinggian relatif
            const rockTopY = (rData.topY !== undefined) ? rData.topY : (rock.position.y + rock.scale.y * 1.12);
            const heightAboveFox = rockTopY - curFoxY;
            const rockTotalHeight = rockTopY - groundH;

            // Bebatuan TINGGI (tidak boleh dilewati / didaki dari tanah)
            const isTallRock = (heightAboveFox > maxStepUp) || (rockTotalHeight > maxStepUp);

            // Helper untuk mengecek ketinggian permukaan atas batu di sembarang koordinat dunia (worldX, worldZ)
            function getRockTopSurfaceAt(wX, wZ) {
                _pWorld.set(wX, 0, wZ);
                _pLocal.copy(_pWorld).applyMatrix4(_rockInvMatrix);
                const rSq = _pLocal.x * _pLocal.x + _pLocal.z * _pLocal.z;
                if (rSq >= 1.15) return -999;
                const localY = Math.sqrt(Math.max(0, 1.15 - rSq));
                _resolvedLocal.set(_pLocal.x, localY, _pLocal.z);
                _resolvedWorld.copy(_resolvedLocal).applyMatrix4(rock.matrixWorld);
                return _resolvedWorld.y;
            }

            // 1. VERTICAL SURFACE SUPPORT & STEP-UP DETECTION
            let isStandingOnRock = false;
            let canStepUpThisRock = false;

            if (isTallRock) {
                // Untuk batu tinggi, rubah HANYA bisa berdiri jika posisinya sudah berada di atas puncaknya
                if (curFoxY >= rockTopY - 0.40) {
                    const surfaceHCenter = getRockTopSurfaceAt(curFoxX, curFoxZ);
                    if (surfaceHCenter > -900 && Math.abs(surfaceHCenter - curFoxY) <= 0.45) {
                        isStandingOnRock = true;
                        if (surfaceHCenter > rockGroundSupportY) {
                            rockGroundSupportY = surfaceHCenter;
                        }
                    }
                }
                // canStepUpThisRock selalu FALSE untuk bebatuan tinggi
            } else {
                // Untuk batu rendah / ceper (ketinggian <= maxStepUp)
                const surfaceHCenter = getRockTopSurfaceAt(curFoxX, curFoxZ);
                const surfaceHStep = getRockTopSurfaceAt(probeStepX, probeStepZ);

                if (surfaceHCenter > -900) {
                    const diffCenter = surfaceHCenter - curFoxY;
                    if (diffCenter <= maxStepUp && diffCenter >= -1.2) {
                        if (surfaceHCenter > rockGroundSupportY) {
                            rockGroundSupportY = surfaceHCenter;
                        }
                        isStandingOnRock = true;
                    }
                }

                if (surfaceHStep > -900) {
                    const diffStep = surfaceHStep - curFoxY;
                    if (diffStep > 0 && diffStep <= maxStepUp) {
                        canStepUpThisRock = true;
                        if (surfaceHStep > rockGroundSupportY) {
                            rockGroundSupportY = surfaceHStep;
                        }
                        // Bantu transisi halus step-up saat bergerak aktif
                        if (Math.abs(currentSpeed) > 0.05) {
                            foxRoot.position.y = THREE.MathUtils.lerp(foxRoot.position.y, surfaceHStep, Math.min(1.0, 14.0 * dt));
                        }
                    }
                }
            }

            // 2. HORIZONTAL SOLID COLLISION
            // Jika rubah TIDAK sedang berdiri di atas puncak batu, atau jika ini adalah batu tinggi:
            // WAJIB aktifkan tabrakan solid horizontal agar rubah TIDAK BISA MENEMBUS / MELEWATI!
            if (!isStandingOnRock) {
                if (isTallRock || (!canStepUpThisRock && heightAboveFox > maxStepUp)) {
                    for (let iter = 0; iter < 3; iter++) {
                        for (let n = 0; n < rockCollisionNodes.length; n++) {
                            const node = rockCollisionNodes[n];
                            const nodeX = foxRoot.position.x + fwdX * node.offset;
                            const nodeZ = foxRoot.position.z + fwdZ * node.offset;
                            const nodeY = foxRoot.position.y + node.height;

                            _pWorld.set(nodeX, nodeY, nodeZ);
                            _pLocal.copy(_pWorld).applyMatrix4(_rockInvMatrix);

                            const rLocal = Math.hypot(_pLocal.x, _pLocal.z);
                            let dirLocalX = 1, dirLocalZ = 0;
                            if (rLocal > 0.0001) {
                                dirLocalX = _pLocal.x / rLocal;
                                dirLocalZ = _pLocal.z / rLocal;
                            } else {
                                const oppWorld = forward.clone().negate();
                                const oppLocal = oppWorld.transformDirection(_rockInvMatrix);
                                const oppLen = Math.hypot(oppLocal.x, oppLocal.z) || 1;
                                dirLocalX = oppLocal.x / oppLen;
                                dirLocalZ = oppLocal.z / oppLen;
                            }

                            let rockMeshRadiusLocal = 0.90;
                            if (_pLocal.y > 0.25) {
                                const topRatio = THREE.MathUtils.clamp((_pLocal.y - 0.25) / 0.85, 0, 1);
                                rockMeshRadiusLocal = 0.90 * Math.sqrt(Math.max(0, 1.0 - topRatio * topRatio));
                            } else if (_pLocal.y < -0.80) {
                                const botRatio = THREE.MathUtils.clamp((-0.80 - _pLocal.y) / 0.50, 0, 1);
                                rockMeshRadiusLocal = 0.90 * (1.0 - botRatio * 0.15);
                            }

                            const scaleInDir = Math.hypot(rock.scale.x * dirLocalX, rock.scale.z * dirLocalZ);
                            const localNodeMargin = node.radius / Math.max(0.1, scaleInDir);
                            const minAllowedLocalR = rockMeshRadiusLocal + localNodeMargin;

                            if (rLocal < minAllowedLocalR && _pLocal.y >= -1.50 && _pLocal.y <= 1.25) {
                                _resolvedLocal.set(dirLocalX * minAllowedLocalR, _pLocal.y, dirLocalZ * minAllowedLocalR);
                                _resolvedWorld.copy(_resolvedLocal).applyMatrix4(rock.matrixWorld);

                                const pushVecX = _resolvedWorld.x - _pWorld.x;
                                const pushVecZ = _resolvedWorld.z - _pWorld.z;

                                foxRoot.position.x += pushVecX;
                                foxRoot.position.z += pushVecZ;
                                camera.position.x += pushVecX;
                                camera.position.z += pushVecZ;
                                const isCliffRock = rData.rockType === 'spawn_cliff' || /cliff|tebing/i.test(String(rData.rockType || rock.name || ''));
                                if (!isCliffRock) {
                                    crashPushX += pushVecX;
                                    crashPushZ += pushVecZ;
                                    crashObstTopY = Math.max(crashObstTopY, rockTopY);
                                }

                                const pushDist = Math.hypot(pushVecX, pushVecZ);
                                if (pushDist > 0.0001) {
                                    const normOutX = pushVecX / pushDist;
                                    const normOutZ = pushVecZ / pushDist;
                                    const inwardSpeed = forward.x * normOutX + forward.z * normOutZ;

                                    if (inwardSpeed < WALL_HEAD_ON_DOT) {
                                        currentSpeed = 0;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // Evaluasi tabrakan kepala-depan saat berlari kencang ke pohon / objek 3D / batu besar -> fall.fbx -> getting-up.fbx
    {
        const pushLen = Math.hypot(crashPushX, crashPushZ);
        if (pushLen > 0.012 && isGrounded && !isFoxSwimmingDeep && !window.isFoxShoulderInWater
            && !isMovementLocked && !PandoraDodge.active && !PandoraBackflip.active && !crashFallActive
            && huntBlend > 0.38 && preColSpeed >= walkSpeed * 1.85) {
            const nx = crashPushX / pushLen, nz = crashPushZ / pushLen;
            const mvLen = Math.hypot(moveDisplacement.x, moveDisplacement.z);
            const mx = mvLen > 1e-4 ? (moveDisplacement.x / mvLen) : forward.x;
            const mz = mvLen > 1e-4 ? (moveDisplacement.z / mvLen) : forward.z;
            const headOn = -(mx * nx + mz * nz);
            if (headOn > 0.42 && window.PandoraCrashFall && PandoraCrashFall.trigger(wolfCharacter, nx, nz, preColSpeed, mx, mz, crashObstTopY)) {
                currentSpeed = 0;
                targetSpeed = 0;
                huntBlend = 0;
                keys.space = false;
                keys.shift = false;
                if (PandoraCrashFall.pendingVaultVy > 0) {
                    velocityY = PandoraCrashFall.pendingVaultVy;
                    isGrounded = false;
                    PandoraCrashFall.pendingVaultVy = 0;
                }
            }
        }
    }

    // Batas tepi pulau/map (mencegah rubah jatuh ke ruang hampa)
    const mapHalf = (typeof groundSize !== 'undefined' ? groundSize : 80) / 2;
    foxRoot.position.x = THREE.MathUtils.clamp(foxRoot.position.x, -mapHalf + 1.2, mapHalf - 1.2);
    foxRoot.position.z = THREE.MathUtils.clamp(foxRoot.position.z, -mapHalf + 1.2, mapHalf - 1.2);
    PandoraPlateaus.pushOut(foxRoot, camera);

    // ========================================================
    // 2. TERRAIN HEIGHT, WATER INTERACTION (100% ocean.html) & LOMPATAN
    // ========================================================
    groundH = typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(foxRoot.position.x, foxRoot.position.z) : 0;
    const effectiveGroundH = Math.max(groundH, rockGroundSupportY, glbGroundSupportY);

    // Cek keberadaan air secara REALTIME (mendukung air TerraPaint maupun kuas air / laut water-manager)
    const TP = window.TerraPaint;
    const tpLevel = (TP && TP.ready && TP.waterLevelAt) ? TP.waterLevelAt(foxRoot.position.x, foxRoot.position.z) : NaN;
    const hasTpWater = tpLevel === tpLevel; // !Number.isNaN(tpLevel)
    const inLegacyWater = (typeof isWaterAtWorld === 'function') ? isWaterAtWorld(foxRoot.position.x, foxRoot.position.z) : false;
    const inWaterArea = hasTpWater || inLegacyWater;
    const baseWaterLevel = hasTpWater ? tpLevel : ((typeof getWaterCurrentLevel === 'function') ? getWaterCurrentLevel() : 0.0);
    const waveInfo = (!hasTpWater && typeof getWaterWaveHeightAndNormal === 'function')
        ? getWaterWaveHeightAndNormal(foxRoot.position.x, foxRoot.position.z, elapsed)
        : { y: 0, normal: new THREE.Vector3(0, 1, 0) };
    const waterSurfaceY = baseWaterLevel + waveInfo.y;
    // Kedalaman air aktual dari permukaan visual air ke dasar landscape/objek di bawah karakter
    const waterDepth = inWaterArea ? Math.max(0, waterSurfaceY - effectiveGroundH) : 0;
    const isWaterDeeperThanGround = inWaterArea && (waterDepth > 0.05);

    // Ukur tinggi pundak berdiri stabil (dalam meter dunia nyata); hanya diperbarui saat sedang tidak berenang
    // agar kemiringan tubuh di swimming.fbx tidak membuat garis pundak naik-turun / sendat-sendat
    const charStandH = (typeof characterStandHeight === 'function') ? characterStandHeight(foxRoot, foxScale) : 1.80;
    const hasSwimClip = !!(typeof wolfCharacter !== 'undefined' && wolfCharacter && wolfCharacter.actions && wolfCharacter.actions.swimming);
    if (hasSwimClip && !window.isFoxShoulderInWater && !isFoxSwimmingDeep && isGrounded &&
        window.PandoraHitboxSystem && PandoraHitboxSystem.resolveBone) {
        const rArm = PandoraHitboxSystem.resolveBone(wolfCharacter, 'RightArm');
        const lArm = PandoraHitboxSystem.resolveBone(wolfCharacter, 'LeftArm');
        if (rArm && lArm) {
            const relSh = (rArm.getWorldPosition(new THREE.Vector3()).y + lArm.getWorldPosition(new THREE.Vector3()).y) * 0.5 - foxRoot.position.y;
            if (relSh > charStandH * 0.52 && relSh < charStandH * 0.92) {
                wolfCharacter._standShoulderH = relSh;
            }
        }
    }
    const shoulderH = (wolfCharacter && wolfCharacter._standShoulderH) || (charStandH * 0.78);
    const halfBodySubmergeOffset = hasSwimClip ? Math.max(charStandH * 0.50, shoulderH - 0.06) : (charStandH * 0.52);
    const halfBodyFloatTargetY = waterSurfaceY - halfBodySubmergeOffset + Math.sin(elapsed * 1.8) * 0.015;
    // Realtime visual: air menyentuh area pundak (hysteresis bersih agar transisi halus tanpa kedip)
    const prevShoulderWater = !!window.isFoxShoulderInWater;
    const enterShoulder = isWaterDeeperThanGround && (waterDepth >= shoulderH - 0.14);
    const stayShoulder = isWaterDeeperThanGround && (waterDepth >= shoulderH - 0.26);
    window.isFoxShoulderInWater = hasSwimClip && (prevShoulderWater ? stayShoulder : enterShoulder);

    if (isWaterDeeperThanGround && foxRoot.position.y <= waterSurfaceY + 0.35) {
        // --- 100% OCEAN.HTML WATER EFFECT & DYNAMIC BUOYANCY PHYSICS ---
        const wasInWater = foxInWaterState;
        if (!wasInWater) {
            foxInWaterState = true;
            const plungeSpeed = Math.abs(velocityY);
            const splashPower = Math.min(2.5, Math.max(0.9, plungeSpeed * 0.28));
            if (typeof triggerWaterImpactRipple === 'function') {
                triggerWaterImpactRipple(foxRoot.position.x, foxRoot.position.z, splashPower * 1.3);
            }
            // Suara cebur hanya bila benar-benar jatuh ke air. Status masuk/keluar air sering berkedip saat
            // berjalan di tepi atau di dasar yang tidak rata: itu cukup diwakili suara langkah di air, bukan "batu dijatuhkan".
            if (typeof foxSoundFX !== 'undefined' && foxSoundFX.playSplash) {
                const nowS = performance.now() * 0.001;
                if (plungeSpeed > 3 && nowS - (window._foxSplashAt || -9) > 1.2) {
                    window._foxSplashAt = nowS;
                    if (plungeSpeed > 6) foxSoundFX.playSplash({ vol: Math.min(1, 0.45 + plungeSpeed * 0.06) });
                    else foxSoundFX.playSplash({ small: true, vol: 0.35 + plungeSpeed * 0.06 });
                }
            }
        }

        if (waterDepth < halfBodySubmergeOffset) {
            // === 1. AIR DANGKAL / GALIAN BELUM DALAM (SHALLOW / PARTIAL WADING) ===
            isFoxSwimmingDeep = false;
            // Rubah menapak di dasar tanah, kaki terendam sebanding dengan kedalaman galian
            if (foxRoot.position.y <= effectiveGroundH) {
                foxRoot.position.y = effectiveGroundH;
                velocityY = 0;
                isGrounded = true;
            } else {
                velocityY += gravity * dt;
                foxRoot.position.y += velocityY * dt;
                if (foxRoot.position.y <= effectiveGroundH) {
                    foxRoot.position.y = effectiveGroundH;
                    velocityY = 0;
                    isGrounded = true;
                }
            }

            // Lompatan dari air dangkal (Space key)
            if (keys.space && isGrounded) {
                const currentJumpPower = (stats && stats.jumpPower) ? stats.jumpPower : jumpPower;
                velocityY = currentJumpPower + 0.5;
                isGrounded = false;
                if (typeof triggerWaterImpactRipple === 'function') triggerWaterImpactRipple(foxRoot.position.x, foxRoot.position.z, 1.0);
                if (typeof foxSoundFX !== 'undefined' && foxSoundFX.playSplash) foxSoundFX.playSplash({ small: true, vol: 0.45 });
            }
        } else {
            // === 2. AIR DALAM (FLOATING HALUS DI GARIS PUNDAK) ===
            isFoxSwimmingDeep = true;
            // Redam sedikit laju gerak horizontal saat berenang
            currentSpeed = THREE.MathUtils.lerp(currentSpeed, currentSpeed * 0.88, Math.min(1.0, 3.0 * dt));
            // Apung teredam halus (tanpa pantulan/sendat)
            const targetY = Math.max(effectiveGroundH, halfBodyFloatTargetY);
            foxRoot.position.y += (targetY - foxRoot.position.y) * Math.min(1.0, 3.8 * dt);
            velocityY *= Math.exp(-dt * 8.0);
            isGrounded = (foxRoot.position.y <= effectiveGroundH + 0.02);
        }

        // Tilting dinamis mengikuti lereng gelombang
        if (bodyTiltGroup) {
            const waveTiltZ = -waveInfo.normal.x * 0.35;
            const waveTiltX = waveInfo.normal.z * 0.35;
            bodyTiltGroup.rotation.z = THREE.MathUtils.lerp(bodyTiltGroup.rotation.z, waveTiltZ, 0.16);
            bodyTiltGroup.rotation.x = THREE.MathUtils.lerp(bodyTiltGroup.rotation.x, waveTiltX, 0.16);
        }
    } else {
        // --- NORMAL TERRAIN & JUMP PHYSICS ---
        isFoxSwimmingDeep = false;
        window.isFoxShoulderInWater = false;
        if (foxInWaterState && foxRoot.position.y > waterSurfaceY + 0.35) {
            foxInWaterState = false;
        }

        // Jump diperbolehkan meskipun sedang memukul atau menendang (jump akan meng-cancel aksi tersebut)
        if (window.PandoraUltimateCasting || window.PandoraFishingBusy || PandoraBackflip.active || PandoraDodge.active || (window.PandoraCrashFall && PandoraCrashFall.active)) keys.space = false;
        if (keys.space && isGrounded && !(wolfCharacter && wolfCharacter.isJumping)) {
            const hasWalkRunInput = Boolean(keys.w || keys.s || (typeof mobileJoystickForward !== 'undefined' && Math.abs(mobileJoystickForward) > 0.18));
            const isSprinting = (huntBlend > 0.4 && Math.abs(currentSpeed) > 1.8);
            // Lompat tanpa berjalan / berlari -> lompat murni di tempat (stationary)
            const isStationary = !hasWalkRunInput && !isSprinting && (Math.abs(currentSpeed) < 0.4);

            let applyNow = true;
            if (wolfCharacter && typeof wolfCharacter.triggerJump === 'function') {
                applyNow = wolfCharacter.triggerJump(isSprinting, isStationary) !== false;
            }
            if (applyNow) {
                // Hilangkan lompatan paksa native Y code, biarkan dieksekusi oleh animasi jump-normal.fbx saja
                if (wolfCharacter && wolfCharacter.jumpImpulsePending) {
                    velocityY = 0; // Masih di tanah sampai kaki lepas di dalam klip
                } else if (isSprinting) {
                    velocityY = 6.8;
                    isGrounded = false;
                } else {
                    velocityY = 0;
                    isGrounded = true; // Tetap grounded, gerakan visual lompat dieksekusi penuh oleh animasi jump-normal.fbx
                }
                keys.space = false; // Reset keys.space agar jump berikutnya merespons input segar
                if (typeof foxSoundFX !== 'undefined' && foxSoundFX.playJump) foxSoundFX.playJump();
            }
        }

        // Tombol yang ditekan selagi melompat diabaikan, bukan disimpan untuk melompat lagi setelah mendarat
        if (keys.space && wolfCharacter && wolfCharacter.isJumping) keys.space = false;

        if (wolfCharacter && wolfCharacter.isJumping && wolfCharacter.jumpImpulsePending && wolfCharacter.jumpTimer >= wolfCharacter.jumpLiftoffAt) {
            wolfCharacter.jumpImpulsePending = false;
            const flight = wolfCharacter.jumpFlightTime;
            velocityY = 4 * JUMP_RUN_HEIGHT / flight;
            jumpFlightGravity = -8 * JUMP_RUN_HEIGHT / (flight * flight);
            isGrounded = false;
        }

        const wasGrounded = isGrounded;
        foxRoot.position.y += velocityY * dt;

        if (foxRoot.position.y <= effectiveGroundH) {
            foxRoot.position.y = effectiveGroundH;
            velocityY = 0;
            isGrounded = true;

            if (!wasGrounded) {
                if (velocityY < -3) landingSquash = 0.10;
                if (typeof foxSoundFX !== 'undefined' && foxSoundFX.playLand) foxSoundFX.playLand();
                // Klip lompat yang masih berjalan dibiarkan selesai (fase mendarat), lalu berakhir sendiri
                if (wolfCharacter && typeof wolfCharacter.onLanded === 'function' && !wolfCharacter.isJumping) {
                    wolfCharacter.onLanded();
                }
            }
        } else {
            velocityY += (jumpFlightGravity || gravity) * dt;
        }
        if (isGrounded) jumpFlightGravity = 0;
        // Jaminan absolut: kaki hero humanoid tidak pernah tembus ke bawah lantai/grid!
        if (foxRoot.position.y < effectiveGroundH) {
            foxRoot.position.y = effectiveGroundH;
            velocityY = Math.max(0, velocityY);
            isGrounded = true;
        }
        landingSquash = THREE.MathUtils.lerp(landingSquash, 0, Math.min(1.0, 9.0 * dt));
    }
    // Duduk di batu: tulang yang ditulis IK duduk frame lalu dipulihkan sebelum mixer berjalan
    if (window.PandoraRockSeat) PandoraRockSeat.preAnim(wolfCharacter);
    // Duduk di batu: posisi & arah badan dikendalikan sistem duduk (berjalan ke batu, turun, duduk, berdiri)
    if (seatActive) {
        const seatStep = PandoraRockSeat.physics(dt, wolfCharacter, seatMove, seatJump);
        if (seatStep) {
            foxRoot.position.copy(seatStep.pos);
            foxRoot.rotation.y = seatStep.yaw;
            velocityY = 0;
            isGrounded = true;
            currentSpeed = seatStep.speed;
            currentTurnRate = 0;
        }
    }
    const locomotionGrounded = isGrounded || (foxInWaterState && Math.abs(currentSpeed) > 0.1);
    updateWolfLocomotionAnimation(dt, elapsed, currentSpeed, currentTurnRate, huntBlend, locomotionGrounded, velocityY, isFoxSwimmingDeep);

    // ========================================================
    // 3. FREE ORBIT SPRING-ARM CAMERA DENGAN SMOOTH ANTI-OBSTACLE OCCLUSION & COMBAT AUTO-LOCK
    // ========================================================
    // Titik fokus kamera mengikuti dada/kepala Hero character atau midpoint antara Hero dan Enemy yang di-lock
    const activeBoss = findActiveBossEnemy(foxRoot);
    window.activeBossEncounter = activeBoss;
    if (!activeBoss) _bossAimPos = null;

    // Eksplorasi (tanpa musuh) <-> pertarungan, dengan transisi halus
    _enemyNearCam = !!activeBoss || !!window.currentCombatLockTarget || isAnyEnemyNear(foxRoot);
    _exploreBlend = _enemyNearCam
        ? Math.max(0.0, _exploreBlend - dt / EXPLORE_BLEND_OUT_TIME)
        : Math.min(1.0, _exploreBlend + dt / EXPLORE_BLEND_IN_TIME);
    const exploreWeight = THREE.MathUtils.smoothstep(_exploreBlend, 0, 1);
    window.cameraExploreWeight = exploreWeight;

    const standH = characterStandHeight(foxRoot, foxScale);
    const playerTargetPos = new THREE.Vector3(
        foxRoot.position.x,
        foxRoot.position.y + THREE.MathUtils.lerp(COMBAT_CAM_FOCUS * foxScale, EXPLORE_CAM_FOCUS * standH, exploreWeight),
        foxRoot.position.z
    );

    // Lock combat melepas target di luar jangkauan; target lama tidak boleh terus menarik kamera
    let combatLockTarget = window.currentCombatLockTarget || null;
    if (combatLockTarget && (!isEnemyAlive(combatLockTarget) || foxRoot.position.distanceTo(combatLockTarget.root.position) > COMBAT_CAM_RELEASE_RANGE)) {
        combatLockTarget = null;
        window.currentCombatLockTarget = null;
        foxRoot._combatLockTarget = null;
    }
    const activeCombatTarget = activeBoss || combatLockTarget;

    if (activeBoss) _bossCamRef = activeBoss;
    if (combatLockTarget) _combatCamRef = combatLockTarget;
    _bossCamBlend = stepEncounterBlend(_bossCamBlend, !!activeBoss, dt);
    _combatCamBlend = stepEncounterBlend(_combatCamBlend, !!combatLockTarget && !activeBoss, dt);
    const bossWeight = THREE.MathUtils.smoothstep(_bossCamBlend, 0, 1);
    const combatWeight = THREE.MathUtils.smoothstep(_combatCamBlend, 0, 1);

    const currentTargetPos = playerTargetPos.clone();
    if (bossWeight > 0 && _bossCamRef && _bossCamRef.root) {
        const bossScale = (_bossCamRef.baseScale || 1.85);
        const bossFocusOffset = new THREE.Vector3(
            _bossCamRef.root.position.x,
            _bossCamRef.root.position.y + 0.95 * bossScale,
            _bossCamRef.root.position.z
        ).sub(playerTargetPos).multiplyScalar(0.32).clampLength(0, BOSS_FOCUS_MAX_OFFSET);
        removeSidewaysPart(bossFocusOffset);
        currentTargetPos.addScaledVector(bossFocusOffset, bossWeight);
    }
    if (combatWeight > 0 && _combatCamRef && _combatCamRef.root) {
        const distToCombatTarget = foxRoot.position.distanceTo(_combatCamRef.root.position);
        // Framing dinamis cerdas: saat musuh menjauh, titik fokus kamera tetap berada di dekat player
        // (lerp factor 0.10 - 0.22) ditambah sedikit elevasi Y agar Fox Player tidak terdorong
        // ke tepi bawah layar dan tidak terhalang oleh rumput maupun HUD bottom bar!
        const enemyLerpWeight = THREE.MathUtils.clamp(1.5 / Math.max(2.0, distToCombatTarget), 0.10, 0.22);
        const combatFocusOffset = new THREE.Vector3(
            _combatCamRef.root.position.x,
            _combatCamRef.root.position.y + 0.95,
            _combatCamRef.root.position.z
        ).sub(playerTargetPos).multiplyScalar(enemyLerpWeight);
        combatFocusOffset.y += THREE.MathUtils.clamp((distToCombatTarget - 3.0) * 0.05, 0.0, 0.35);
        removeSidewaysPart(combatFocusOffset);
        currentTargetPos.addScaledVector(combatFocusOffset, combatWeight);
    }

    // Kamera bidik lempar kerikil: baru zoom & geser ke kanan karakter setelah sampai posisi menahan (frame 65)
    const aimingPebble = !!(window.PandoraPebbleThrow && PandoraPebbleThrow.state === 'aim' && PandoraPebbleThrow.aimReady);
    window._pebbleAimCamBlend = THREE.MathUtils.lerp(window._pebbleAimCamBlend || 0, aimingPebble ? 1 : 0, Math.min(1, dt * 8.5));
    const aimK = window._pebbleAimCamBlend;
    if (aimK > 0.001 && foxRoot) {
        const fYaw = foxRoot.rotation.y || 0;
        const rX = -Math.cos(fYaw);
        const rZ = Math.sin(fYaw);
        const fX = Math.sin(fYaw);
        const fZ = Math.cos(fYaw);
        currentTargetPos.x += (rX * 0.56 + fX * 0.25) * aimK;
        currentTargetPos.z += (rZ * 0.56 + fZ * 0.25) * aimK;
        currentTargetPos.y += 0.36 * aimK;
    }

    // Modern AAA spring-arm focus target lag:
    // Fokus kamera mengikuti rubah secara halus dengan sedikit lagging inersia natural
    const posLagSpeed = THREE.MathUtils.lerp(8.5, 12.0, Math.max(bossWeight, combatWeight, aimK));
    const posAlpha = 1.0 - Math.exp(-posLagSpeed * dt);
    controls.target.x = THREE.MathUtils.lerp(controls.target.x, currentTargetPos.x, posAlpha);
    controls.target.z = THREE.MathUtils.lerp(controls.target.z, currentTargetPos.z, posAlpha);
    controls.target.y = THREE.MathUtils.lerp(controls.target.y, currentTargetPos.y, 1.0 - Math.exp(-12.0 * dt));

    // Update status penahanan manual kamera (Multi-touch / Mouse drag)
    const isTouchingCamera = (activeCameraTouches.size > 0 || isUserMouseDown);
    const isCameraSwipeActive = (Math.abs(pendingCameraYawDelta) > 0.00001 || Math.abs(pendingCameraPitchDelta) > 0.00001);

    const isPlayerAttacking = !!(wolfCharacter && (wolfCharacter.isPunching || wolfCharacter.isKicking));

    if (isTouchingCamera || isCameraSwipeActive) {
        _cameraLookIdle = 0;
    } else {
        _cameraLookIdle += dt;
    }
    isUserHoldingCamera = _cameraLookIdle < CAMERA_ASSIST_DELAY;

    // Reset kamera langsung ke belakang player saat masuk Play Mode
    if (window._forceCameraBehindPlayer) {
        window._forceCameraBehindPlayer = false;
        camOrbitYaw = Math.atan2(-Math.sin(foxRoot.rotation.y), -Math.cos(foxRoot.rotation.y));
        camOrbitPitch = THREE.MathUtils.degToRad(PLAY_CAMERA_START_PITCH);
        currentCamDist = PLAY_CAMERA_START_DIST;
        userPreferredDist = PLAY_CAMERA_START_DIST;
        _cameraLookIdle = Infinity;
        isUserHoldingCamera = false;
        _bossEncounter = null;
        _bossCamBlend = 0.0;
        _combatCamBlend = 0.0;
        _enemyNearCam = isAnyEnemyNear(foxRoot);
        _exploreBlend = _enemyNearCam ? 0.0 : 1.0;
        camOrbitPitch = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(PLAY_CAMERA_START_PITCH, EXPLORE_CAM_PITCH, _exploreBlend));
    }

    // Inisialisasi camOrbitYaw & camOrbitPitch jika belum ada
    if (camOrbitYaw === null || typeof camOrbitYaw === 'undefined') {
        if (typeof window.camOrbitYaw !== 'undefined' && window.camOrbitYaw !== null) {
            camOrbitYaw = window.camOrbitYaw;
        } else {
            const camRay = camera.position.clone().sub(controls.target);
            const hDist = Math.hypot(camRay.x, camRay.z);
            camOrbitYaw = (hDist > 0.02) ? Math.atan2(camRay.x, camRay.z) : Math.atan2(-Math.sin(foxRoot.rotation.y), -Math.cos(foxRoot.rotation.y));
        }
    }
    if (typeof window.camOrbitPitch !== 'undefined' && window.camOrbitPitch !== null && camOrbitPitch === null) {
        camOrbitPitch = window.camOrbitPitch;
    }

    const MAX_ALLOWED_PITCH = THREE.MathUtils.degToRad(PLAY_CAMERA_MAX_PITCH);
    const MIN_ALLOWED_PITCH = THREE.MathUtils.degToRad(PLAY_CAMERA_MIN_PITCH);

    // Terapkan delta usapan kamera touch mobile (Multitouch kamera saat berjalan/berlari)
    if (pendingCameraYawDelta !== 0.0 || pendingCameraPitchDelta !== 0.0) {
        camOrbitYaw += pendingCameraYawDelta;
        camOrbitPitch += pendingCameraPitchDelta;
        pendingCameraYawDelta = 0.0;
        pendingCameraPitchDelta = 0.0;
    }

    camOrbitPitch = THREE.MathUtils.clamp(camOrbitPitch, MIN_ALLOWED_PITCH, MAX_ALLOWED_PITCH);

    // ========================================================
    // BANTUAN KAMERA, HANYA SAAT PEMAIN TIDAK SEDANG MENGGESER KAMERA
    // Karakter berbelok tidak memutar kamera, jadi arah analog selalu sama dengan arah di layar.
    // ========================================================
    // Selama dodge kamera tetap di sudut terakhirnya: tidak ada bantuan menoleh
    if (!isUserHoldingCamera && !PandoraDodge.active) {
        if (activeBoss) {
            if (!_bossAimPos) _bossAimPos = activeBoss.root.position.clone();
            _bossAimPos.lerp(activeBoss.root.position, 1 - Math.exp(-CAMERA_BOSS_AIM_SMOOTH * dt));
            const nearFade = THREE.MathUtils.smoothstep(foxRoot.position.distanceTo(_bossAimPos), CAMERA_BOSS_NEAR, CAMERA_BOSS_FULL);
            turnCameraToward(_bossAimPos, foxRoot.position, CAMERA_BOSS_ASSIST * bossWeight * nearFade, dt, CAMERA_BOSS_ASSIST_ANGLE);
        } else if (isPlayerAttacking && activeCombatTarget && activeCombatTarget.root) {
            turnCameraToward(activeCombatTarget.root.position, foxRoot.position, CAMERA_ATTACK_ASSIST, dt, CAMERA_ATTACK_ASSIST_ANGLE);
        } else if (Math.abs(inputX) > 0.2) {
            // Berjalan ke samping membuat kamera ikut menoleh sedikit, seperti game open world pada umumnya
            camOrbitYaw -= inputX * CAMERA_STRAFE_ASSIST * dt * Math.min(1, Math.abs(currentSpeed));
        }
    }

    // Eksplorasi: sudut naik-turun kamera pelan kembali setinggi bahu, tetapi HANYA saat karakter berjalan.
    // Saat diam, sudut yang diatur pemain dibiarkan apa adanya (tidak turun sendiri).
    const camMoveK = THREE.MathUtils.clamp((Math.abs(currentSpeed) - 0.15) / 0.6, 0, 1);
    if (!isUserHoldingCamera && !PandoraDodge.active && exploreWeight > 0.001 && camMoveK > 0) {
        const goal = THREE.MathUtils.degToRad(EXPLORE_CAM_PITCH);
        camOrbitPitch += (goal - camOrbitPitch) * Math.min(1, EXPLORE_CAM_PITCH_RETURN * dt) * exploreWeight * camMoveK;
    }

    // Saat membidik kerikil:
    // - Awalnya kamera sejajar di belakang punggung/bahu kanan karakter.
    // - Jika user menggeser kamera manual (swipe/drag), posisi kamera dibiarkan sesuai keinginan user.
    // - Jika user memutar hadap karakter dengan analog (termasuk putar penuh 360°), kamera kembali mengikuti
    //   punggung karakter secara mulus tanpa nyangkut di sudut tertentu (pitch tetap sesuai pilihan user).
    if (!aimingPebble) {
        window._pebbleAimCamManual = false;
        window._pebbleAimPitchManual = false;
    } else if (foxRoot) {
        const ai = window._pebbleAimInput;
        const steeringYaw = !!(ai && Math.abs(ai.x) > 0.08);
        if (isCameraSwipeActive) {
            window._pebbleAimCamManual = true;
            window._pebbleAimPitchManual = true;
        } else if (steeringYaw) {
            window._pebbleAimCamManual = false;
        }
        if (!window._pebbleAimCamManual) {
            const behindYaw = (foxRoot.rotation.y || 0) + Math.PI;
            const diffYaw = Math.atan2(Math.sin(behindYaw - camOrbitYaw), Math.cos(behindYaw - camOrbitYaw));
            camOrbitYaw = Math.atan2(Math.sin(camOrbitYaw + diffYaw * Math.min(1, dt * 8.5)), Math.cos(camOrbitYaw + diffYaw * Math.min(1, dt * 8.5)));
        }
        if (!window._pebbleAimPitchManual) {
            const aimGoalPitch = THREE.MathUtils.degToRad(22);
            camOrbitPitch += (aimGoalPitch - camOrbitPitch) * Math.min(1, dt * 5.0);
        }
    }

    // Saat hold pancing mau melempar (windup) dan user menekan panah kiri/kanan:
    // kamera ikut berputar mulus mengikuti arah lemparan pancing (mendukung putar penuh 360°).
    const fishingWindup = !!(window.PandoraFishing && PandoraFishing.state === 'windup');
    if (!fishingWindup) {
        window._fishingWindupCamFollow = false;
    } else if (foxRoot) {
        const pf = window.PandoraFishing;
        const st = typeof pf.steerInput === 'function' ? pf.steerInput() : 0;
        if (isCameraSwipeActive) {
            window._fishingWindupCamFollow = false;
        } else if (Math.abs(st) > 0.05) {
            window._fishingWindupCamFollow = true;
        }
        if (window._fishingWindupCamFollow) {
            const targetYaw = (window.PandoraRockSeat && PandoraRockSeat.active)
                ? (foxRoot.rotation.y || 0)
                : (pf.aimYaw != null ? pf.aimYaw : (foxRoot.rotation.y || 0));
            const behindYaw = targetYaw + Math.PI;
            const diffYaw = Math.atan2(Math.sin(behindYaw - camOrbitYaw), Math.cos(behindYaw - camOrbitYaw));
            camOrbitYaw = Math.atan2(
                Math.sin(camOrbitYaw + diffYaw * Math.min(1, dt * 8.5)),
                Math.cos(camOrbitYaw + diffYaw * Math.min(1, dt * 8.5))
            );
        }
    }

    window.camOrbitYaw = camOrbitYaw;
    window.camOrbitPitch = camOrbitPitch;

    const cosP = Math.cos(camOrbitPitch);
    const sinP = Math.sin(camOrbitPitch);
    const rayDir = new THREE.Vector3(Math.sin(camOrbitYaw) * cosP, sinP, Math.cos(camOrbitYaw) * cosP).normalize();
    const rayStart = controls.target;

    // ========================================================
    // 3A. PERHITUNGAN JARAK KAMERA & AUTO-ZOOM DI UJUNG MAP
    // Saat karakter fox berada dekat di ujung map, kamera otomatis zoom mendekat ke fox.
    // Begitu fox menjauh dari tepi map kembali normal lagi.
    // ========================================================
    const maxFoxExtent = mapHalf - 1.2;
    const distToEdgeX = Math.max(0, maxFoxExtent - Math.abs(foxRoot.position.x));
    const distToEdgeZ = Math.max(0, maxFoxExtent - Math.abs(foxRoot.position.z));
    const distToEdge = Math.min(distToEdgeX, distToEdgeZ);

    const edgeZoneRadius = 13.0; // Jarak mulai mendeteksi tepi map (13 meter)
    const edgeFactor = THREE.MathUtils.clamp(1.0 - (distToEdge / edgeZoneRadius), 0.0, 1.0);
    // Smoothstep easing agar transisi zoom terasa organik & sinematik
    const smoothEdge = edgeFactor * edgeFactor * (3.0 - 2.0 * edgeFactor);

    // Eksplorasi: jarak supaya tubuh mengisi EXPLORE_CAM_BODY_FILL tinggi layar (zoom pemain tetap berlaku)
    const exploreDist = standH / (EXPLORE_CAM_BODY_FILL * 2 * Math.tan(THREE.MathUtils.degToRad(EXPLORE_CAM_FOV) / 2))
        * (userPreferredDist / PLAY_CAMERA_START_DIST);
    const userTargetDist = THREE.MathUtils.lerp(THREE.MathUtils.clamp(userPreferredDist, 2.4, 18.0), Math.max(1.6, exploreDist), exploreWeight);
    // Jarak zoom mendekat saat di ujung map
    const edgeZoomDist = Math.min(userTargetDist, Math.max(4.2, userTargetDist * 0.75));
    let effectiveTargetDist = THREE.MathUtils.lerp(userTargetDist, edgeZoomDist, smoothEdge);

    // Encounter hanya menambah jarak di atas pilihan zoom user, tidak mengubah userPreferredDist,
    // sehingga begitu encounter berakhir kamera kembali tepat ke jarak semula.
    if (bossWeight > 0 && _bossCamRef && _bossCamRef.root) {
        const bossDistToPlayer = foxRoot.position.distanceTo(_bossCamRef.root.position);
        const bossFramingDist = THREE.MathUtils.clamp(3.8 + bossDistToPlayer * 0.22, 5.2, 7.2);
        effectiveTargetDist = THREE.MathUtils.lerp(effectiveTargetDist, Math.max(effectiveTargetDist, bossFramingDist), bossWeight);
    }
    if (combatWeight > 0 && _combatCamRef && _combatCamRef.root) {
        const distToEnemy = foxRoot.position.distanceTo(_combatCamRef.root.position);
        // Hero yang diperbesar butuh kamera lebih mundur agar tubuhnya tetap terbingkai
        const combatFramingDist = THREE.MathUtils.clamp(distToEnemy * 0.5 + 4.6, 5.4, COMBAT_CAM_MAX_DIST) * Math.max(1, foxScale / 1.85);
        effectiveTargetDist = THREE.MathUtils.lerp(effectiveTargetDist, Math.max(effectiveTargetDist, combatFramingDist), combatWeight);
    }

    // ========================================================
    // AUTO ZOOM-OUT SAAT FOX TERTUTUP TERRAIN / BUKIT / RUMPUT
    // Saat _cachedFoxOccluded aktif (terutama oleh terrain),
    // kamera mundur perlahan agar fox kembali terlihat.
    // Ketika fox sudah tidak terhalang, kamera recover zoom-in.
    // ========================================================
    {
        const isOccludedNow = typeof _cachedFoxOccluded !== 'undefined' && _cachedFoxOccluded;
        if (isOccludedNow) {
            _autoZoomOccludedTimer = Math.min(_autoZoomOccludedTimer + dt, AUTO_ZOOM_TRIGGER_DELAY + 0.05);
        } else {
            _autoZoomOccludedTimer = Math.max(_autoZoomOccludedTimer - dt * 1.5, 0.0);
        }

        const shouldZoomOut = _autoZoomOccludedTimer >= AUTO_ZOOM_TRIGGER_DELAY;

        if (shouldZoomOut) {
            // Mundur perlahan sampai fox terlihat atau sampai batas maksimum
            _autoZoomOutDist = Math.min(
                _autoZoomOutDist + AUTO_ZOOM_STEP_SPEED * dt,
                AUTO_ZOOM_MAX_EXTRA,
                Math.max(0, effectiveTargetDist - AUTO_ZOOM_MIN_DIST)
            );
            _autoZoomOutActive = true;
        } else {
            // Recover zoom-in perlahan saat fox sudah terlihat kembali
            _autoZoomOutDist = Math.max(
                _autoZoomOutDist - AUTO_ZOOM_RECOVER_SPEED * dt,
                0.0
            );
            if (_autoZoomOutDist <= 0.01) _autoZoomOutActive = false;
        }

        // Fox tertutup objek: kamera maju melewati penghalang, bukan mundur menjauh
        effectiveTargetDist = Math.max(AUTO_ZOOM_MIN_DIST, effectiveTargetDist - _autoZoomOutDist);
    }

    // Zoom kamera lebih dekat & fokus di atas pundak kanan saat membidik lempar kerikil
    if (aimK > 0.001) {
        effectiveTargetDist = THREE.MathUtils.lerp(effectiveTargetDist, Math.min(effectiveTargetDist, 1.55), aimK);
    }

    // Saat karakter tertutup kamera menyusul cepat; saat membidik lempar kerikil juga responsif
    const zoomLerpRate = _autoZoomOutActive ? 14.0 : (aimK > 0.01 ? 10.5 : 4.5);
    currentCamDist += (effectiveTargetDist - currentCamDist) * Math.min(1.0, zoomLerpRate * dt);

    // Spring arm: maju cepat ke depan benda padat yang menutupi, lalu kembali pelan setelah bebas
    {
        _springArmDir.copy(rayDir).normalize();
        const free = measureSpringArm(controls.target, _springArmDir, currentCamDist);
        const allowed = free < currentCamDist ? Math.max(SPRING_ARM_MIN_DIST, free - SPRING_ARM_PADDING) : currentCamDist;
        if (allowed < _springArmDist) _springArmDist += (allowed - _springArmDist) * Math.min(1, SPRING_ARM_IN_RATE * dt);
        else _springArmDist = Math.min(allowed, _springArmDist + SPRING_ARM_OUT_SPEED * dt);
        if (!isFinite(_springArmDist)) _springArmDist = allowed;
    }
    const actualCamDist = Math.min(currentCamDist, _springArmDist);
    camera.position.copy(controls.target).addScaledVector(rayDir, actualCamDist);

    // Hitung bobot getaran langkah lari (hanya aktif saat benar-benar berlari di darat/dangkal,
    // penuh saat kamera dekat, mengecil halus saat agak jauh, dan hilang total saat kamera terlalu wide)
    const absRunSpd = Math.abs(currentSpeed);
    const runSpdK = THREE.MathUtils.smoothstep(absRunSpd, walkSpeed * 1.15, huntRunSpeed * 0.72);
    const runDistFade = 1.0 - THREE.MathUtils.smoothstep(actualCamDist, 4.8, 8.5);
    const canRunBob = isGrounded && !isFoxSwimmingDeep && !window.isFoxShoulderInWater
        && !isMovementLocked && !PandoraDodge.active && !PandoraBackflip.active
        && !aimingPebble && !window.PandoraFishingBusy;
    const targetRunBob = canRunBob ? (runSpdK * THREE.MathUtils.clamp(huntBlend * 1.25, 0, 1) * runDistFade) : 0;
    const runBobRate = targetRunBob > _runCamBob ? 7.5 : 9.5;
    _runCamBob += (targetRunBob - _runCamBob) * Math.min(1, dt * runBobRate);
    if (_runCamBob < 0.0005 && targetRunBob === 0) _runCamBob = 0;

    // FOV: eksplorasi sedikit lebih lebar (pemandangan), lari menambah sedikit efek kecepatan (+1.6°), membidik kerikil agak zoom fokus
    const camFov = THREE.MathUtils.lerp(THREE.MathUtils.lerp(BASE_CAM_FOV, EXPLORE_CAM_FOV, exploreWeight) + _runCamBob * 1.6, 46, aimK);
    if (Math.abs(camera.fov - camFov) > 0.001) { camera.fov = camFov; camera.updateProjectionMatrix(); }
    // Kamera bahu: offset layar ringan melengkapi pergeseran fisik kamera ke sisi kanan bahu
    const camShoulder = THREE.MathUtils.lerp(PLAY_CAMERA_SHOULDER + EXPLORE_CAM_SHOULDER * exploreWeight, 0.10, aimK);
    if (Math.abs(camShoulder) > 0.0005) {
        camera.setViewOffset(camera.aspect, 1, camera.aspect * camShoulder, 0, camera.aspect, 1);
    } else if (camera.view && camera.view.enabled) {
        camera.clearViewOffset();
    }

    // Mencegah kamera menembus lantai tanah (ground floor clamp)
    let camGroundFloor = -Infinity;
    if (typeof getTerrainHeightFast === 'function') {
        camGroundFloor = getTerrainHeightFast(camera.position.x, camera.position.z) + 0.45;
        if (camera.position.y < camGroundFloor) {
            camera.position.y = camGroundFloor;
        }
    }

    camera.lookAt(controls.target);

    // Getaran & ayunan kamera natural mengikuti langkah kaki saat berlari (seperti POV orang berlari)
    if (_runCamBob > 0.001) {
        const stride2 = _runCamPhase * 2;
        const downStroke = Math.max(0, Math.cos(stride2));
        const impact = Math.pow(downStroke, 2.2);
        const bobY = (-Math.cos(stride2) * 0.044 - impact * 0.020 + Math.sin(_runCamPhase * 3.7) * 0.005) * _runCamBob;
        const swayX = (Math.sin(_runCamPhase) * 0.036 + Math.cos(_runCamPhase * 2.9) * 0.004) * _runCamBob;
        const rollZ = Math.sin(_runCamPhase) * 0.0115 * _runCamBob;
        const pitchX = (-impact * 0.0085 + Math.sin(stride2) * 0.003) * _runCamBob;

        _runBobRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
        _runBobUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
        camera.position.addScaledVector(_runBobRight, swayX);
        camera.position.addScaledVector(_runBobUp, bobY);
        if (camera.position.y < camGroundFloor) camera.position.y = camGroundFloor;
        camera.rotateX(pitchX);
        camera.rotateZ(rollZ);
    }

    PandoraHitFeedback.applyCameraShake();

    // ========================================================
    // 3B. SISTEM VISUAL EAGLE VISION OUTLINE & SILUET (ASSASSIN'S CREED)
    // Syarat Kemunculan: HANYA muncul jika Fox 100% tertutup (occluded) oleh objek 3D lain.
    // Dioptimalkan: Spatial pre-filtering koridor pandang, short-circuiting instan, dan throttling 25Hz
    // ========================================================
    ensureFoxEagleVisionSystem(wolfCharacter);

    _occlusionTimer -= dt;
    if (_occlusionTimer <= 0) {
        _occlusionTimer = 0.09; // Evaluasi ~11Hz (alpha siluet tetap berinterpolasi sangat mulus via lerp)

        const leftVec = new THREE.Vector3(-forward.z, 0, forward.x);
        const heroScaleFactor = foxScale / 1.85;
        // 9 titik sampel anatomis tubuh pahlawan (humanoid upright dari kepala s/d telapak kaki)
        const foxOcclusionPoints = [
            new THREE.Vector3(foxRoot.position.x, foxRoot.position.y + 1.55 * heroScaleFactor, foxRoot.position.z), // Kepala / Helm
            new THREE.Vector3(foxRoot.position.x + leftVec.x * (0.25 * heroScaleFactor), foxRoot.position.y + 1.25 * heroScaleFactor, foxRoot.position.z + leftVec.z * (0.25 * heroScaleFactor)), // Pundak Kiri
            new THREE.Vector3(foxRoot.position.x - leftVec.x * (0.25 * heroScaleFactor), foxRoot.position.y + 1.25 * heroScaleFactor, foxRoot.position.z - leftVec.z * (0.25 * heroScaleFactor)), // Pundak Kanan
            new THREE.Vector3(foxRoot.position.x + forward.x * (0.08 * heroScaleFactor), foxRoot.position.y + 1.10 * heroScaleFactor, foxRoot.position.z + forward.z * (0.08 * heroScaleFactor)), // Dada Depan
            new THREE.Vector3(foxRoot.position.x, foxRoot.position.y + 0.85 * heroScaleFactor, foxRoot.position.z), // Pinggul / Inti Tubuh
            new THREE.Vector3(foxRoot.position.x + leftVec.x * (0.18 * heroScaleFactor), foxRoot.position.y + 0.50 * heroScaleFactor, foxRoot.position.z + leftVec.z * (0.18 * heroScaleFactor)), // Lutut Kiri
            new THREE.Vector3(foxRoot.position.x - leftVec.x * (0.18 * heroScaleFactor), foxRoot.position.y + 0.50 * heroScaleFactor, foxRoot.position.z - leftVec.z * (0.18 * heroScaleFactor)), // Lutut Kanan
            new THREE.Vector3(foxRoot.position.x + leftVec.x * (0.15 * heroScaleFactor), foxRoot.position.y + 0.18 * heroScaleFactor, foxRoot.position.z + leftVec.z * (0.15 * heroScaleFactor)), // Kaki Kiri
            new THREE.Vector3(foxRoot.position.x - leftVec.x * (0.15 * heroScaleFactor), foxRoot.position.y + 0.18 * heroScaleFactor, foxRoot.position.z - leftVec.z * (0.15 * heroScaleFactor))  // Kaki Kanan
        ];

        const camPos = camera.position;
        const foxPos = foxRoot.position;

        // Vektor arah dari kamera ke rubah di bidang horizontal XZ
        const toFoxX = foxPos.x - camPos.x;
        const toFoxZ = foxPos.z - camPos.z;
        const distCamToFoxXZ = Math.hypot(toFoxX, toFoxZ);
        const invDistCamToFoxXZ = distCamToFoxXZ > 0.001 ? (1.0 / distCamToFoxXZ) : 0;
        const normDirX = toFoxX * invDistCamToFoxXZ;
        const normDirZ = toFoxZ * invDistCamToFoxXZ;

        const candidateRocks = [];
        if (activeRocks.length > 0) {
            for (let i = 0; i < activeRocks.length; i++) {
                const rock = activeRocks[i];
                if (!rock || !rock.visible) continue;
                const rx = (rock.userData && rock.userData.centerX !== undefined) ? rock.userData.centerX : rock.position.x;
                const rz = (rock.userData && rock.userData.centerZ !== undefined) ? rock.userData.centerZ : rock.position.z;

                const toObjX = rx - camPos.x;
                const toObjZ = rz - camPos.z;
                const proj = toObjX * normDirX + toObjZ * normDirZ;
                // Hanya periksa batuan yang berada di antara kamera dan rubah (bukan di samping / belakang rubah)
                if (proj < 0.5 || proj > distCamToFoxXZ - 0.7) continue;
                const perpSq = (toObjX * toObjX + toObjZ * toObjZ) - (proj * proj);
                if (perpSq > 16.0) continue; // Max 4m dari garis pandang

                candidateRocks.push(rock);
            }
        }

        const candidateTreeTrunks = [];
        const candidateTreeClusters = [];

        if (Array.isArray(treesList) && treesList.length > 0) {
            for (let i = 0; i < treesList.length; i++) {
                const tree = treesList[i];
                if (!tree || !tree.visible) continue;
                const tx = tree.position.x;
                const tz = tree.position.z;

                const toTreeX = tx - camPos.x;
                const toTreeZ = tz - camPos.z;
                const proj = toTreeX * normDirX + toTreeZ * normDirZ;

                if (proj < -1.0 || proj > distCamToFoxXZ + 3.0) continue;
                const perpSq = (toTreeX * toTreeX + toTreeZ * toTreeZ) - (proj * proj);
                if (perpSq > 24.0) continue; // Max ~4.8m ke samping garis pandang kamera

                // A. Batang Pohon (silinder batang fisik)
                if (proj > 0.5 && proj < distCamToFoxXZ - 0.7 && perpSq < 8.0) {
                    if (tree.userData && tree.userData.trunkGroup) {
                        candidateTreeTrunks.push(tree.userData.trunkGroup);
                    } else {
                        candidateTreeTrunks.push(tree);
                    }
                }

                // B. Tajuk Dedaunan Pohon (Foliage Clusters)
                const leafOffsetY = (tree.userData && tree.userData.leafMesh) ? tree.userData.leafMesh.position.y : 0;
                const ang = tree.rotation.y || 0;
                const cosA = Math.cos(ang);
                const sinA = Math.sin(ang);

                if (tree.userData && Array.isArray(tree.userData.clusters) && tree.userData.clusters.length > 0) {
                    const cls = tree.userData.clusters;
                    for (let c = 0; c < cls.length; c++) {
                        const cl = cls[c];
                        const cx = cl.center.x;
                        const cy = cl.center.y;
                        const cz = cl.center.z;
                        candidateTreeClusters.push({
                            x: tx + (cx * cosA - cz * sinA),
                            y: tree.position.y + leafOffsetY + cy,
                            z: tz + (cx * sinA + cz * cosA),
                            r: cl.radius * 1.05
                        });
                    }
                } else if (tree.userData && (tree.userData.isPine || tree.userData.typeCode === 'pine')) {
                    // Dedaunan pohon cemara (Pine) bertingkat
                    const pineTiers = [
                        { y: 2.3, r: 3.5 },
                        { y: 3.8, r: 2.9 },
                        { y: 5.3, r: 2.3 },
                        { y: 6.8, r: 1.6 },
                        { y: 8.3, r: 1.0 }
                    ];
                    for (let t = 0; t < pineTiers.length; t++) {
                        candidateTreeClusters.push({
                            x: tx,
                            y: tree.position.y + leafOffsetY + pineTiers[t].y,
                            z: tz,
                            r: pineTiers[t].r
                        });
                    }
                } else {
                    candidateTreeClusters.push({
                        x: tx,
                        y: tree.position.y + leafOffsetY + 3.0,
                        z: tz,
                        r: 1.9
                    });
                }
            }
        }

        let blockedPointsCount = 0;
        let centerTorsoBlocked = false;
        let headBlocked = false;

        for (let p = 0; p < foxOcclusionPoints.length; p++) {
            const pt = foxOcclusionPoints[p];
            const dx = pt.x - camPos.x;
            const dy = pt.y - camPos.y;
            const dz = pt.z - camPos.z;
            const rayDist = Math.hypot(dx, dy, dz);
            if (rayDist < 0.3) continue;

            const invDist = 1.0 / rayDist;
            const dirX = dx * invDist;
            const dirY = dy * invDist;
            const dirZ = dz * invDist;

            _occlusionRayDir.set(dirX, dirY, dirZ);
            _occlusionRaycaster.set(camPos, _occlusionRayDir);
            _occlusionRaycaster.near = 0.4;
            const maxRayDist = Math.max(0.4, rayDist - 0.45);
            _occlusionRaycaster.far = maxRayDist;

            let isPointBlocked = false;

            // 1. Uji Dedaunan Pohon Kandidat (Ray-Sphere Intersection)
            if (candidateTreeClusters.length > 0) {
                for (let cIdx = 0; cIdx < candidateTreeClusters.length; cIdx++) {
                    const cl = candidateTreeClusters[cIdx];
                    const ocX = camPos.x - cl.x;
                    const ocY = camPos.y - cl.y;
                    const ocZ = camPos.z - cl.z;
                    const b = ocX * dirX + ocY * dirY + ocZ * dirZ;
                    const c = (ocX * ocX + ocY * ocY + ocZ * ocZ) - (cl.r * cl.r);
                    if (c > 0.0 && b > 0.0) continue;
                    const discr = b * b - c;
                    if (discr >= 0.0) {
                        const sqrtD = Math.sqrt(discr);
                        const t0 = -b - sqrtD;
                        const t1 = -b + sqrtD;
                        const hitT = t0 > 0.4 ? t0 : t1;
                        if (hitT > 0.4 && hitT < maxRayDist) {
                            isPointBlocked = true;
                            break;
                        }
                    }
                }
            }

            // 2. Uji Bebatuan kandidat (hanya batuan di antara kamera dan rubah)
            if (!isPointBlocked && candidateRocks.length > 0) {
                const rockHits = _occlusionRaycaster.intersectObjects(candidateRocks, false);
                if (rockHits.length > 0) {
                    isPointBlocked = true;
                }
            }

            // 3. Uji Batang Pohon kandidat
            if (!isPointBlocked && candidateTreeTrunks.length > 0) {
                const trunkHits = _occlusionRaycaster.intersectObjects(candidateTreeTrunks, true);
                if (trunkHits.length > 0) {
                    isPointBlocked = true;
                }
            }

            // 4. Uji Bukit / Terrain di ANTARA Kamera dan Rubah
            // Toleransi 0.25m agar lereng sculpt tempat rubah berdiri tidak salah terdeteksi
            if (!isPointBlocked && typeof getTerrainHeightFast === 'function') {
                const stepSize = 0.5;
                const minStepDist = 0.8;
                const maxTerrainDist = Math.max(minStepDist, rayDist - 1.5);
                const numSteps = Math.floor((maxTerrainDist - minStepDist) / stepSize);

                for (let sIdx = 0; sIdx <= numSteps; sIdx++) {
                    const s = minStepDist + sIdx * stepSize;
                    const sx = camPos.x + dirX * s;
                    const sz = camPos.z + dirZ * s;
                    const terrainH = getTerrainHeightFast(sx, sz);
                    const rayH = camPos.y + dirY * s;
                    if (rayH < terrainH - 0.25) {
                        isPointBlocked = true;
                        break;
                    }
                }
            }

            if (isPointBlocked) {
                blockedPointsCount++;
                if (p === 4) centerTorsoBlocked = true;
                if (p === 1 || p === 2) headBlocked = true;
            }
        }

        // Rubah HANYA dianggap terhalang (Eagle Vision aktif) jika rubah benar-benar tertutup rintangan
        // (minimal 7 dari 9 titik tubuh terhalang DAN bagian tengah/kepala terhalang, atau >= 8 titik terhalang)
        _cachedFoxOccluded = (blockedPointsCount >= 7 && (centerTorsoBlocked || headBlocked)) || (blockedPointsCount >= 8);
    }

    isCameraOccluded = _cachedFoxOccluded;
    updateFoxEagleVisionVisibility(_cachedFoxOccluded, dt, elapsed);
}

// ========================================================
// 4. SISTEM KINEMATIKA & ARTIKULASI LOCOMOTION RUBAH (REUSABLE)
// Digunakan bersama oleh mode Play Gameplay dan Cinematic Camera Editor
// ========================================================
function updateWolfLocomotionAnimation(dt, elapsed, speed, turnRate, huntRatio = 0, grounded = true, vertVel = 0, isSwimming = false) {
    if (!wolfCharacter) return;

    // Lean / bank character slightly into turns for dynamic feel
    if (wolfCharacter.meshContainer) {
        const targetRoll = -turnRate * 0.025 * Math.min(1.0, Math.abs(speed) / 4.0);
        wolfCharacter.meshContainer.rotation.z = THREE.MathUtils.lerp(
            wolfCharacter.meshContainer.rotation.z,
            targetRoll,
            Math.min(1.0, 10.0 * dt)
        );
    }

    // Update Hero 3D Character animation states (Idle, Walk, Run)
    if (typeof wolfCharacter.updateAnimation === 'function') {
        const isSprinting = (huntRatio > 0.4);
        wolfCharacter.updateAnimation(dt, speed, isSprinting, grounded, turnRate);
    }
}
window.updateWolfLocomotionAnimation = updateWolfLocomotionAnimation;
window.updateLegArticulation = updateLegArticulation;

// ========================================================
// 5. SISTEM COLLISION MESH SEGITIGA PRESISI ASSET 3D IMPORT (GLB / GLTF)
// Memperhitungkan bentuk geometri 3D asli menggunakan Spatial Grid + Closest-Point Triangle:
// - Lubang, gerbang (Torii gate), terowongan, pintu, dan celah kosong dapat ditembus / dilewati dengan bebas!
// - Tiang, dinding, dan permukaan padat menahan karakter secara presisi mengikuti kontur asli 3D mesh.
// - Permukaan datar/landai (jembatan, tangga, pijakan) mendukung pijakan kaki (vertical support & step-up).
// ========================================================
(function () {
    const _invMat = new THREE.Matrix4();
    const _relMat = new THREE.Matrix4();
    const _vA = new THREE.Vector3();
    const _vB = new THREE.Vector3();
    const _vC = new THREE.Vector3();
    const _localFoot = new THREE.Vector3();
    const _localHead = new THREE.Vector3();
    const _closestPt = new THREE.Vector3();

    function closestPointOnTriangle(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz, out) {
        const abx = bx - ax, aby = by - ay, abz = bz - az;
        const acx = cx - ax, acy = cy - ay, acz = cz - az;
        const apx = px - ax, apy = py - ay, apz = pz - az;

        const d1 = abx * apx + aby * apy + abz * apz;
        const d2 = acx * apx + acy * apy + acz * apz;
        if (d1 <= 0.0 && d2 <= 0.0) {
            out.set(ax, ay, az);
            return out;
        }

        const bpx = px - bx, bpy = py - by, bpz = pz - bz;
        const d3 = abx * bpx + aby * bpy + abz * bpz;
        const d4 = acx * bpx + acy * bpy + acz * bpz;
        if (d3 >= 0.0 && d4 <= d3) {
            out.set(bx, by, bz);
            return out;
        }

        const vc = d1 * d4 - d3 * d2;
        if (vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0) {
            const v = d1 / (d1 - d3);
            out.set(ax + v * abx, ay + v * aby, az + v * abz);
            return out;
        }

        const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
        const d5 = abx * cpx + aby * cpy + abz * cpz;
        const d6 = acx * cpx + acy * cpy + acz * cpz;
        if (d6 >= 0.0 && d5 <= d6) {
            out.set(cx, cy, cz);
            return out;
        }

        const vb = d5 * d2 - d1 * d6;
        if (vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0) {
            const w = d2 / (d2 - d6);
            out.set(ax + w * acx, ay + w * acy, az + w * acz);
            return out;
        }

        const va = d3 * d6 - d5 * d4;
        if (va <= 0.0 && (d4 - d3) >= 0.0 && (d5 - d6) >= 0.0) {
            const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
            out.set(bx + w * (cx - bx), by + w * (cy - by), bz + w * (cz - bz));
            return out;
        }

        const denom = 1.0 / (va + vb + vc);
        const v = vb * denom;
        const w = vc * denom;
        out.set(
            ax + abx * v + acx * w,
            ay + aby * v + acy * w,
            az + abz * v + acz * w
        );
        return out;
    }

    const _sharedColliders = new Map();
    const _triPool = [];
    let _triPoolUsed = 0;

    function getOrBuildCollider(item) {
        if (!item || !item.root) return null;
        if (item._meshCollider) return item._meshCollider;

        item.root.updateMatrixWorld(true);
        _invMat.copy(item.root.matrixWorld).invert();

        // Hitung total segitiga untuk menentukan stride bila mesh sangat padat (> 35.000 segitiga)
        let rawTriCount = 0;
        const meshes = [];
        item.root.traverse((child) => {
            if (child.isMesh && child.geometry && child.geometry.attributes && child.geometry.attributes.position) {
                const pos = child.geometry.attributes.position;
                const idx = child.geometry.index;
                const count = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
                if (count > 0) {
                    rawTriCount += count;
                    meshes.push(child);
                }
            }
        });

        if (rawTriCount === 0) {
            item._meshCollider = { triCount: 0 };
            return item._meshCollider;
        }

        // Ubin/objek hasil clone memakai geometri yang sama: satu collider (ruang lokal root) dipakai bersama
        const shareKey = meshes.map(mesh => {
            mesh.updateMatrixWorld(true);
            _relMat.multiplyMatrices(_invMat, mesh.matrixWorld);
            return mesh.geometry.uuid + ':' + Array.from(_relMat.elements, v => Math.round(v * 1e4)).join(',');
        }).join('|');
        const shared = _sharedColliders.get(shareKey);
        if (shared) {
            item._meshCollider = shared;
            return shared;
        }

        // Semua segitiga dipakai sampai batas besar. Melewati segitiga (stride) membuat lubang di lantai,
        // tempat kaki tiba-tiba tembus ke tanah di bawahnya.
        const stride = rawTriCount > 250000 ? Math.ceil(rawTriCount / 250000) : 1;
        const tempVerts = [];
        const tempMinY = [];
        const tempMaxY = [];
        const tempSteep = [];

        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

        for (let m = 0; m < meshes.length; m++) {
            const mesh = meshes[m];
            mesh.updateMatrixWorld(true);
            _relMat.multiplyMatrices(_invMat, mesh.matrixWorld);

            const pos = mesh.geometry.attributes.position;
            const idx = mesh.geometry.index;
            const triTotal = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);

            for (let t = 0; t < triTotal; t += stride) {
                const i0 = idx ? idx.getX(t * 3) : (t * 3);
                const i1 = idx ? idx.getX(t * 3 + 1) : (t * 3 + 1);
                const i2 = idx ? idx.getX(t * 3 + 2) : (t * 3 + 2);

                _vA.fromBufferAttribute(pos, i0).applyMatrix4(_relMat);
                _vB.fromBufferAttribute(pos, i1).applyMatrix4(_relMat);
                _vC.fromBufferAttribute(pos, i2).applyMatrix4(_relMat);

                // Lewati segitiga degenerat (luas ~ 0)
                const abx = _vB.x - _vA.x, aby = _vB.y - _vA.y, abz = _vB.z - _vA.z;
                const acx = _vC.x - _vA.x, acy = _vC.y - _vA.y, acz = _vC.z - _vA.z;
                const cx = aby * acz - abz * acy;
                const cy = abz * acx - abx * acz;
                const cz = abx * acy - aby * acx;
                if (cx * cx + cy * cy + cz * cz < 1e-10) continue;

                const tMinX = Math.min(_vA.x, _vB.x, _vC.x);
                const tMaxX = Math.max(_vA.x, _vB.x, _vC.x);
                const tMinY = Math.min(_vA.y, _vB.y, _vC.y);
                const tMaxY = Math.max(_vA.y, _vB.y, _vC.y);
                const tMinZ = Math.min(_vA.z, _vB.z, _vC.z);
                const tMaxZ = Math.max(_vA.z, _vB.z, _vC.z);

                if (tMinX < minX) minX = tMinX;
                if (tMaxX > maxX) maxX = tMaxX;
                if (tMinY < minY) minY = tMinY;
                if (tMaxY > maxY) maxY = tMaxY;
                if (tMinZ < minZ) minZ = tMinZ;
                if (tMaxZ > maxZ) maxZ = tMaxZ;

                tempVerts.push(_vA.x, _vA.y, _vA.z, _vB.x, _vB.y, _vB.z, _vC.x, _vC.y, _vC.z);
                tempMinY.push(tMinY);
                tempMaxY.push(tMaxY);
                // Miring/tegak (dinding) vs datar (lantai/atap), sama dengan ambang 0.78 di loop dinding
                tempSteep.push(Math.abs(cy) / Math.sqrt(cx * cx + cy * cy + cz * cz) <= 0.78 ? 1 : 0);
            }
        }

        const triCount = tempMinY.length;
        if (triCount === 0) {
            item._meshCollider = { triCount: 0 };
            return item._meshCollider;
        }

        const verts = new Float32Array(tempVerts);
        const triMinY = new Float32Array(tempMinY);
        const triMaxY = new Float32Array(tempMaxY);
        const triSteep = new Uint8Array(tempSteep);

        // Bangun 2D Spatial Hash Grid (24 x 24) di ruang lokal XZ objek
        // Mesh padat dapat grid lebih rapat supaya query kecil di bawah kaki hanya membuka sedikit segitiga
        const gridCols = Math.max(24, Math.min(96, Math.round(Math.sqrt(triCount / 6))));
        const gridRows = gridCols;
        const pad = 0.01;
        minX -= pad; maxX += pad;
        minY -= pad; maxY += pad;
        minZ -= pad; maxZ += pad;

        const spanX = Math.max(0.001, maxX - minX);
        const spanZ = Math.max(0.001, maxZ - minZ);
        const cellBuckets = new Array(gridCols * gridRows);
        for (let c = 0; c < cellBuckets.length; c++) cellBuckets[c] = [];

        for (let t = 0; t < triCount; t++) {
            const base = t * 9;
            const ax = verts[base], az = verts[base + 2];
            const bx = verts[base + 3], bz = verts[base + 5];
            const cx = verts[base + 6], cz = verts[base + 8];

            const tMinX = Math.min(ax, bx, cx);
            const tMaxX = Math.max(ax, bx, cx);
            const tMinZ = Math.min(az, bz, cz);
            const tMaxZ = Math.max(az, bz, cz);

            const gx0 = Math.max(0, Math.min(gridCols - 1, Math.floor(((tMinX - minX) / spanX) * gridCols)));
            const gx1 = Math.max(0, Math.min(gridCols - 1, Math.floor(((tMaxX - minX) / spanX) * gridCols)));
            const gz0 = Math.max(0, Math.min(gridRows - 1, Math.floor(((tMinZ - minZ) / spanZ) * gridRows)));
            const gz1 = Math.max(0, Math.min(gridRows - 1, Math.floor(((tMaxZ - minZ) / spanZ) * gridRows)));

            for (let gz = gz0; gz <= gz1; gz++) {
                const rowOff = gz * gridCols;
                for (let gx = gx0; gx <= gx1; gx++) {
                    cellBuckets[rowOff + gx].push(t);
                }
            }
        }

        const cells = new Array(gridCols * gridRows);
        // Rentang Y tiap sel: query dinding (di atas mata kaki) melewati sel lantai rata tanpa membuka isinya
        const cellMinY = new Float32Array(gridCols * gridRows);
        const cellMaxY = new Float32Array(gridCols * gridRows);
        const cellSteepMaxY = new Float32Array(gridCols * gridRows);
        for (let c = 0; c < cellBuckets.length; c++) {
            const bucket = cellBuckets[c];
            cells[c] = bucket.length > 0 ? new Uint32Array(bucket) : null;
            let lo = Infinity, hi = -Infinity, steepHi = -Infinity;
            for (let k = 0; k < bucket.length; k++) {
                const t = bucket[k];
                if (triMinY[t] < lo) lo = triMinY[t];
                if (triMaxY[t] > hi) hi = triMaxY[t];
                if (triSteep[t] && triMaxY[t] > steepHi) steepHi = triMaxY[t];
            }
            cellMinY[c] = lo;
            cellMaxY[c] = hi;
            cellSteepMaxY[c] = steepHi;
        }

        item._meshCollider = {
            triCount,
            verts,
            triMinY,
            triMaxY,
            localBox: { minX, minY, minZ, maxX, maxY, maxZ, spanX, spanZ },
            gridCols,
            gridRows,
            cells,
            cellMinY,
            cellMaxY,
            cellSteepMaxY,
            triSteep,
            stamp: new Uint32Array(triCount),
            currentStamp: 1
        };
        if (_sharedColliders.size > 64) _sharedColliders.clear();
        _sharedColliders.set(shareKey, item._meshCollider);
        return item._meshCollider;
    }

    // flatMinWorldY (opsional, query dinding): segitiga DATAR di bawah tinggi ini dilewati sebelum ditransformasi,
    // karena loop dinding juga mengabaikannya (lantai/anak tangga yang masih bisa didaki). Hanya untuk objek tegak.
    // Broadphase (hitbox sederhana): kotak dunia (AABB) tiap objek dari kotak lokal collider-nya. Dihitung ulang
    // hanya bila matriks root berubah, jadi objek yang jauh dari kueri dilewati tanpa membalik matriks atau membuka
    // grid segitiga. Hanya matriks root yang diperbarui (collider disimpan di ruang lokal root), bukan seluruh
    // hierarki GLB seperti updateMatrixWorld(true) per kueri.
    const _wbCorner = new THREE.Vector3();
    const BROAD_PAD = 0.3;
    function syncCollider(item) {
        const root = item.root;
        root.updateWorldMatrix(true, false);
        const collider = getOrBuildCollider(item);
        if (!collider || collider.triCount === 0 || !collider.localBox) return null;
        const e = root.matrixWorld.elements;
        let wb = item._colWB;
        let same = !!wb && wb.collider === collider;
        if (same) for (let i = 0; i < 16; i++) if (wb.m[i] !== e[i]) { same = false; break; }
        if (!same) {
            if (!wb) wb = item._colWB = { m: new Float64Array(16), collider: null, minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
            wb.collider = collider;
            wb.m.set(e);
            const lb = collider.localBox;
            wb.minX = wb.minY = wb.minZ = Infinity;
            wb.maxX = wb.maxY = wb.maxZ = -Infinity;
            for (let k = 0; k < 8; k++) {
                _wbCorner.set(k & 1 ? lb.maxX : lb.minX, k & 2 ? lb.maxY : lb.minY, k & 4 ? lb.maxZ : lb.minZ).applyMatrix4(root.matrixWorld);
                if (_wbCorner.x < wb.minX) wb.minX = _wbCorner.x; if (_wbCorner.x > wb.maxX) wb.maxX = _wbCorner.x;
                if (_wbCorner.y < wb.minY) wb.minY = _wbCorner.y; if (_wbCorner.y > wb.maxY) wb.maxY = _wbCorner.y;
                if (_wbCorner.z < wb.minZ) wb.minZ = _wbCorner.z; if (_wbCorner.z > wb.maxZ) wb.maxZ = _wbCorner.z;
            }
        }
        return collider;
    }
    function nearItem(item, minX, maxX, minY, maxY, minZ, maxZ) {
        const b = item._colWB;
        return !(maxX < b.minX - BROAD_PAD || minX > b.maxX + BROAD_PAD || maxY < b.minY - BROAD_PAD || minY > b.maxY + BROAD_PAD
            || maxZ < b.minZ - BROAD_PAD || minZ > b.maxZ + BROAD_PAD);
    }

    function queryWorldTriangles(item, collider, worldMinX, worldMaxX, worldMinY, worldMaxY, worldMinZ, worldMaxZ, outTris, padY = 0.25, flatMinWorldY = null) {
        outTris.length = 0;
        _triPoolUsed = 0; // hasil query sebelumnya tidak dipakai lagi setelah query baru
        const matWorld = item.root.matrixWorld;
        const te = matWorld.elements;

        const sx = Math.hypot(te[0], te[1], te[2]) || 1;
        const sy = Math.hypot(te[4], te[5], te[6]) || 1;
        const sz = Math.hypot(te[8], te[9], te[10]) || 1;

        _invMat.copy(matWorld).invert();

        const cxWorld = (worldMinX + worldMaxX) * 0.5;
        const czWorld = (worldMinZ + worldMaxZ) * 0.5;
        const halfWorldXZ = Math.max(worldMaxX - worldMinX, worldMaxZ - worldMinZ) * 0.5;

        _localFoot.set(cxWorld, worldMinY, czWorld).applyMatrix4(_invMat);
        _localHead.set(cxWorld, worldMaxY, czWorld).applyMatrix4(_invMat);

        const localRadX = halfWorldXZ / sx;
        const localRadZ = halfWorldXZ / sz;
        const localPadY = padY / sy;

        const qMinX = Math.min(_localFoot.x, _localHead.x) - localRadX;
        const qMaxX = Math.max(_localFoot.x, _localHead.x) + localRadX;
        const qMinZ = Math.min(_localFoot.z, _localHead.z) - localRadZ;
        const qMaxZ = Math.max(_localFoot.z, _localHead.z) + localRadZ;
        const qMinY = Math.min(_localFoot.y, _localHead.y) - localPadY;
        const qMaxY = Math.max(_localFoot.y, _localHead.y) + localPadY;

        const lb = collider.localBox;
        if (qMaxX < lb.minX || qMinX > lb.maxX || qMaxZ < lb.minZ || qMinZ > lb.maxZ || qMaxY < lb.minY || qMinY > lb.maxY) {
            return outTris;
        }

        const { gridCols, gridRows, cells, cellMinY, cellMaxY, cellSteepMaxY, triSteep, verts, triMinY, triMaxY, stamp } = collider;
        // Objek tegak (hanya rotasi Y + skala): y lokal = (y dunia - posisi) / skala Y
        const upright = flatMinWorldY !== null && triSteep && Math.abs(te[5] / sy) > 0.999;
        const localFlatMin = upright ? (flatMinWorldY - te[13]) / sy : -Infinity;
        let curStamp = (collider.currentStamp + 1) | 0;
        if (curStamp >= 0x7fffffff) {
            stamp.fill(0);
            curStamp = 1;
        }
        collider.currentStamp = curStamp;

        const gx0 = Math.max(0, Math.min(gridCols - 1, Math.floor(((qMinX - lb.minX) / lb.spanX) * gridCols)));
        const gx1 = Math.max(0, Math.min(gridCols - 1, Math.floor(((qMaxX - lb.minX) / lb.spanX) * gridCols)));
        const gz0 = Math.max(0, Math.min(gridRows - 1, Math.floor(((qMinZ - lb.minZ) / lb.spanZ) * gridRows)));
        const gz1 = Math.max(0, Math.min(gridRows - 1, Math.floor(((qMaxZ - lb.minZ) / lb.spanZ) * gridRows)));

        const m00 = te[0], m01 = te[4], m02 = te[8], m03 = te[12];
        const m10 = te[1], m11 = te[5], m12 = te[9], m13 = te[13];
        const m20 = te[2], m21 = te[6], m22 = te[10], m23 = te[14];

        for (let gz = gz0; gz <= gz1; gz++) {
            const rowOff = gz * gridCols;
            for (let gx = gx0; gx <= gx1; gx++) {
                const bucket = cells[rowOff + gx];
                if (!bucket) continue;
                if (cellMinY && (cellMaxY[rowOff + gx] < qMinY || cellMinY[rowOff + gx] > qMaxY)) continue;
                if (upright && cellSteepMaxY[rowOff + gx] < qMinY && cellMaxY[rowOff + gx] < localFlatMin) continue;
                for (let k = 0; k < bucket.length; k++) {
                    const t = bucket[k];
                    if (stamp[t] === curStamp) continue;
                    stamp[t] = curStamp;

                    if (triMaxY[t] < qMinY || triMinY[t] > qMaxY) continue;
                    if (upright && !triSteep[t] && triMaxY[t] < localFlatMin) continue;

                    const base = t * 9;
                    const lax = verts[base], lay = verts[base + 1], laz = verts[base + 2];
                    const lbx = verts[base + 3], lby = verts[base + 4], lbz = verts[base + 5];
                    const lcx = verts[base + 6], lcy = verts[base + 7], lcz = verts[base + 8];

                    const ax = m00 * lax + m01 * lay + m02 * laz + m03;
                    const ay = m10 * lax + m11 * lay + m12 * laz + m13;
                    const az = m20 * lax + m21 * lay + m22 * laz + m23;

                    const bx = m00 * lbx + m01 * lby + m02 * lbz + m03;
                    const by = m10 * lbx + m11 * lby + m12 * lbz + m13;
                    const bz = m20 * lbx + m21 * lby + m22 * lbz + m23;

                    const cx = m00 * lcx + m01 * lcy + m02 * lcz + m03;
                    const cy = m10 * lcx + m11 * lcy + m12 * lcz + m13;
                    const cz = m20 * lcx + m21 * lcy + m22 * lcz + m23;

                    const wMinY = Math.min(ay, by, cy);
                    const wMaxY = Math.max(ay, by, cy);
                    if (wMaxY < worldMinY || wMinY > worldMaxY) continue;

                    const abx = bx - ax, aby = by - ay, abz = bz - az;
                    const acx = cx - ax, acy = cy - ay, acz = cz - az;
                    let nx = aby * acz - abz * acy;
                    let ny = abz * acx - abx * acz;
                    let nz = abx * acy - aby * acx;
                    const nLen = Math.hypot(nx, ny, nz);
                    if (nLen < 1e-8) continue;
                    nx /= nLen; ny /= nLen; nz /= nLen;

                    // Objek segitiga dipakai ulang dari pool: query di lantai padat bisa mengambil ribuan segitiga
                    // per frame, dan objek baru untuk masing-masing membuat GC tersendat.
                    let o = _triPool[_triPoolUsed];
                    if (!o) { o = {}; _triPool.push(o); }
                    _triPoolUsed++;
                    o.ax = ax; o.ay = ay; o.az = az;
                    o.bx = bx; o.by = by; o.bz = bz;
                    o.cx = cx; o.cy = cy; o.cz = cz;
                    o.wMinY = wMinY; o.wMaxY = wMaxY;
                    o.nx = nx; o.ny = ny; o.nz = nz;
                    outTris.push(o);
                }
            }
        }
        return outTris;
    }

    const _candidateTris = [];

    // Tinggi permukaan tertinggi tepat di (x, z) dalam rentang [minY, maxY]: proyeksi XZ + barycentric.
    // Dinding tegak (proyeksi XZ ~ nol) otomatis terlewati.
    function surfaceHeightUnder(tris, x, z, minY, maxY) {
        let best = -999;
        for (let t = 0; t < tris.length; t++) {
            const tri = tris[t];
            if (Math.abs(tri.ny) < 0.2) continue;
            if (tri.wMaxY < minY || tri.wMinY > maxY) continue;
            const v0x = tri.bx - tri.ax, v0z = tri.bz - tri.az;
            const v1x = tri.cx - tri.ax, v1z = tri.cz - tri.az;
            const den = v0x * v1z - v1x * v0z;
            if (Math.abs(den) < 1e-12) continue;
            const px = x - tri.ax, pz = z - tri.az;
            const u = (px * v1z - v1x * pz) / den;
            const v = (v0x * pz - px * v0z) / den;
            const eps = 1e-5;
            if (u < -eps || v < -eps || u + v > 1 + eps) continue;
            const h = tri.ay + u * (tri.by - tri.ay) + v * (tri.cy - tri.ay);
            if (h >= minY && h <= maxY && h > best) best = h;
        }
        return best;
    }

    window.PandoraGLBCollision = {
        prebuild: getOrBuildCollider,

        // Tinggi permukaan tertinggi objek 3D ber-collision di (x, z) di bawah maxY (untuk ikan jatuh, item, dsb.)
        surfaceAt(x, z, maxY = 999, minY = -999) {
            const list = window.importedObjectsList;
            if (!Array.isArray(list) || list.length === 0) return -999;
            let best = -999;
            const r = 0.03;
            for (let i = 0; i < list.length; i++) {
                const item = list[i];
                if (!item || item.hasCollision === false || !item.root || !item.root.visible) continue;
                const collider = syncCollider(item);
                if (!collider || !nearItem(item, x - r, x + r, minY, maxY, z - r, z + r)) continue;
                const tris = queryWorldTriangles(item, collider, x - r, x + r, minY, maxY, z - r, z + r, _candidateTris);
                if (!tris.length) continue;
                const h = surfaceHeightUnder(tris, x, z, minY, maxY);
                if (h > best) best = h;
            }
            return best;
        },

        resolveCharacterCollision(rootPos, charScale = 1.85, maxStepUp = 0.70, velocityY = 0, camPos = null, isMoving = false, dt = 0.016) {
            const list = window.importedObjectsList;
            if (!Array.isArray(list) || list.length === 0 || !rootPos) {
                return { supportY: -999, hitWall: false };
            }

            const scaleFactor = (charScale || 1.85) / 1.85;
            const charHeight = 1.70 * scaleFactor;
            const maxRadius = 0.35 * scaleFactor;

            const spheres = [
                { h: 0.42 * scaleFactor, r: 0.30 * scaleFactor },
                { h: 0.86 * scaleFactor, r: 0.34 * scaleFactor },
                { h: 1.28 * scaleFactor, r: 0.35 * scaleFactor },
                { h: 1.58 * scaleFactor, r: 0.27 * scaleFactor }
            ];

            let bestSupportY = -999;
            let hitWall = false;

            // 1. Pijakan: tinggi permukaan TEPAT di bawah telapak kaki (sinar vertikal ke segitiga), bukan titik
            //    tertinggi di sekitar kaki. Cara lama membuat kaki melayang di atas tonjolan/ukiran lantai dan
            //    kehilangan pijakan di segitiga miring (lalu tembus ke tanah di bawah lantai).
            //    Semua objek dicek di titik tengah dulu (kotak query sangat kecil, lantai padat tidak perlu dibuka
            //    seluruhnya). Cincin sampel hanya bila TIDAK ADA objek di bawah kaki (celah sambungan / tepi), supaya
            //    batu ubin tetangga yang lebih tinggi tidak ikut terambil di sambungan.
            const ringR = 0.14 * scaleFactor;
            const supMinY = rootPos.y - 0.45;
            const supMaxY = rootPos.y + maxStepUp + 0.05;
            for (let pass = 0; pass < 2 && bestSupportY < -900; pass++) {
                const r = pass === 0 ? 0.01 : ringR + 0.02;
                for (let i = 0; i < list.length; i++) {
                    const item = list[i];
                    if (!item || item.hasCollision === false || !item.root || !item.root.visible) continue;
                    const collider = syncCollider(item);
                    if (!collider || !nearItem(item, rootPos.x - r, rootPos.x + r, supMinY, supMaxY, rootPos.z - r, rootPos.z + r)) continue;
                    const supTris = queryWorldTriangles(
                        item, collider,
                        rootPos.x - r, rootPos.x + r, supMinY, supMaxY, rootPos.z - r, rootPos.z + r,
                        _candidateTris
                    );
                    if (supTris.length === 0) continue;
                    if (pass === 0) {
                        const h = surfaceHeightUnder(supTris, rootPos.x, rootPos.z, supMinY, supMaxY);
                        if (h > bestSupportY) bestSupportY = h;
                    } else {
                        for (let k = 0; k < 8; k++) {
                            const ang = k * Math.PI * 0.25;
                            const h = surfaceHeightUnder(supTris, rootPos.x + Math.cos(ang) * ringR, rootPos.z + Math.sin(ang) * ringR, supMinY, supMaxY);
                            if (h > bestSupportY) bestSupportY = h;
                        }
                    }
                }
            }

            for (let i = 0; i < list.length; i++) {
                const item = list[i];
                if (!item || item.hasCollision === false || !item.root || !item.root.visible) continue;

                const collider = syncCollider(item);
                if (!collider) continue;

                const effBaseY = Math.max(rootPos.y, bestSupportY > -900 ? bestSupportY : rootPos.y);

                // Dinding: hanya segitiga yang menjulang di atas mata kaki (loop di bawah melewati yang lebih rendah)
                const queryR = maxRadius + 0.35;
                if (!nearItem(item, rootPos.x - queryR, rootPos.x + queryR, effBaseY + 0.22 * scaleFactor, rootPos.y + charHeight + 0.20,
                    rootPos.z - queryR, rootPos.z + queryR)) continue;
                const tris = queryWorldTriangles(
                    item,
                    collider,
                    rootPos.x - queryR,
                    rootPos.x + queryR,
                    effBaseY + 0.22 * scaleFactor,
                    rootPos.y + charHeight + 0.20,
                    rootPos.z - queryR,
                    rootPos.z + queryR,
                    _candidateTris,
                    0,
                    effBaseY + maxStepUp
                );

                if (tris.length === 0) continue;

                // 2. Iterasi resolusi tabrakan dinding / tiang / lengkungan (3 iterasi agar licin di sudut)
                for (let iter = 0; iter < 3; iter++) {
                    for (let t = 0; t < tris.length; t++) {
                        const tri = tris[t];

                        // Abaikan segitiga lantai di bawah mata kaki atau permukaan landai yang bisa didaki
                        if (tri.wMaxY <= effBaseY + 0.24 * scaleFactor) continue;
                        if (Math.abs(tri.ny) > 0.78 && tri.wMaxY <= effBaseY + maxStepUp) continue;
                        // Abaikan segitiga atap/palang gerbang (seperti lintel Torii gate) yang berada di atas kepala karakter!
                        if (tri.wMinY >= rootPos.y + charHeight) continue;

                        for (let s = 0; s < spheres.length; s++) {
                            const sph = spheres[s];
                            const sy = rootPos.y + sph.h;
                            const sr = sph.r;

                            if (sy + sr < tri.wMinY || sy - sr > tri.wMaxY) continue;

                            closestPointOnTriangle(
                                rootPos.x, sy, rootPos.z,
                                tri.ax, tri.ay, tri.az,
                                tri.bx, tri.by, tri.bz,
                                tri.cx, tri.cy, tri.cz,
                                _closestPt
                            );

                            // Abaikan titik kontak yang sangat dekat dengan telapak kaki
                            if (_closestPt.y <= effBaseY + 0.20 * scaleFactor) continue;

                            const dy = sy - _closestPt.y;
                            if (Math.abs(dy) >= sr) continue;

                            const dx = rootPos.x - _closestPt.x;
                            const dz = rootPos.z - _closestPt.z;
                            const effR = Math.sqrt(Math.max(0, sr * sr - dy * dy));
                            const horizDistSq = dx * dx + dz * dz;

                            if (horizDistSq < effR * effR) {
                                const horizDist = Math.sqrt(horizDistSq);
                                const pushAmt = effR - horizDist;
                                let ux = 0, uz = 0;
                                if (horizDist > 0.0001) {
                                    ux = dx / horizDist;
                                    uz = dz / horizDist;
                                } else {
                                    const nLen = Math.hypot(tri.nx, tri.nz) || 1;
                                    ux = tri.nx / nLen;
                                    uz = tri.nz / nLen;
                                }

                                const pushX = ux * pushAmt;
                                const pushZ = uz * pushAmt;
                                rootPos.x += pushX;
                                rootPos.z += pushZ;
                                if (camPos) {
                                    camPos.x += pushX;
                                    camPos.z += pushZ;
                                }
                                hitWall = true;
                            }
                        }
                    }
                }
            }

            if (bestSupportY > rootPos.y && bestSupportY <= rootPos.y + maxStepUp && isMoving && dt > 0) {
                rootPos.y = THREE.MathUtils.lerp(rootPos.y, bestSupportY, Math.min(1.0, 14.0 * dt));
            }

            return { supportY: bestSupportY, hitWall };
        },

        checkSphereHit(point, radius = 0.35, candidates = null) {
            const list = candidates || window.importedObjectsList;
            if (!Array.isArray(list) || list.length === 0 || !point) return null;

            for (let i = 0; i < list.length; i++) {
                const item = list[i];
                if (!item || item.hasCollision === false || !item.root || !item.root.visible) continue;

                const collider = syncCollider(item);
                if (!collider || !nearItem(item, point.x - radius, point.x + radius, point.y - radius, point.y + radius, point.z - radius, point.z + radius)) continue;

                const tris = queryWorldTriangles(
                    item,
                    collider,
                    point.x - radius,
                    point.x + radius,
                    point.y - radius,
                    point.y + radius,
                    point.z - radius,
                    point.z + radius,
                    _candidateTris
                );

                for (let t = 0; t < tris.length; t++) {
                    const tri = tris[t];
                    closestPointOnTriangle(
                        point.x, point.y, point.z,
                        tri.ax, tri.ay, tri.az,
                        tri.bx, tri.by, tri.bz,
                        tri.cx, tri.cy, tri.cz,
                        _closestPt
                    );
                    const dx = point.x - _closestPt.x;
                    const dy = point.y - _closestPt.y;
                    const dz = point.z - _closestPt.z;
                    if (dx * dx + dy * dy + dz * dz <= radius * radius) {
                        return {
                            item,
                            point: _closestPt.clone(),
                            normal: new THREE.Vector3(tri.nx, tri.ny, tri.nz)
                        };
                    }
                }
            }
            return null;
        },

        raycastWalkwayObstacle(posA, posB, probeRadius = 0.35) {
            const list = window.importedObjectsList;
            if (!Array.isArray(list) || list.length === 0 || !posA || !posB) return null;

            const dxSeg = posB.x - posA.x;
            const dySeg = posB.y - posA.y;
            const dzSeg = posB.z - posA.z;
            const dist = Math.hypot(dxSeg, dzSeg);
            if (dist < 0.2) return null;

            // Broadphase: hanya objek yang kotaknya menyentuh kotak lintasan sampel (bukan semua objek x 13 sampel)
            const pr = probeRadius;
            const bMinX = Math.min(posA.x, posB.x) - pr, bMaxX = Math.max(posA.x, posB.x) + pr;
            const bMinY = Math.min(posA.y, posB.y) + 0.90 - pr, bMaxY = Math.max(posA.y, posB.y) + 0.90 + pr;
            const bMinZ = Math.min(posA.z, posB.z) - pr, bMaxZ = Math.max(posA.z, posB.z) + pr;
            const candidates = this._walkCandidates || (this._walkCandidates = []);
            candidates.length = 0;
            for (let i = 0; i < list.length; i++) {
                const item = list[i];
                if (!item || item.hasCollision === false || !item.root || !item.root.visible) continue;
                if (syncCollider(item) && nearItem(item, bMinX, bMaxX, bMinY, bMaxY, bMinZ, bMaxZ)) candidates.push(item);
            }
            if (candidates.length === 0) return null;

            const steps = Math.max(2, Math.min(14, Math.ceil(dist / 0.55)));
            const samplePt = new THREE.Vector3();

            for (let s = 1; s < steps; s++) {
                const alpha = s / steps;
                samplePt.set(
                    posA.x + dxSeg * alpha,
                    posA.y + dySeg * alpha + 0.90,
                    posA.z + dzSeg * alpha
                );
                const hit = this.checkSphereHit(samplePt, probeRadius, candidates);
                if (hit && Math.abs(hit.normal.y) < 0.75) {
                    return {
                        type: 'imported',
                        x: hit.point.x,
                        y: hit.point.y,
                        z: hit.point.z,
                        radius: 0.55,
                        proj: dist * alpha,
                        object: hit.item
                    };
                }
            }
            return null;
        }
    };
})();
