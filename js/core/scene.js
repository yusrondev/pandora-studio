/* Scene, camera, renderer, lighting */
// ==========================================
// 1. SCENE, CAMERA, RENDERER & LIGHTING
// ==========================================
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xb8ecff);

// Fog dinonaktifkan total (scene.fog = null)
scene.fog = null;

// Uniform cuaca bersama (js/environment/weather.js). Objek yang sama dipasang di shader tanah, rumput,
// daun, air, dan material objek/karakter, jadi perubahan cuaca hanya mengubah angka tanpa kompilasi ulang.
const WEATHER_UNIFORMS = {
    uSnowCover: { value: 0 },    // 0..1 salju menumpuk di permukaan menghadap atas
    uWetness: { value: 0 },      // 0..1 permukaan basah (lebih gelap, lebih licin)
    uPuddles: { value: 0 },      // 0..1 genangan di tanah datar
    uRainAmount: { value: 0 },   // 0..1 hujan sedang turun (riak di air & genangan)
    uWeatherTime: { value: 0 },
    // Riak langkah di genangan: x, z, waktu mulai, kekuatan (weather.js mengisi secara bergiliran)
    uPuddleRipples: { value: Array.from({ length: 12 }, () => new THREE.Vector4(0, 0, -999, 0)) },
    // Peta oklusi hujan dari atas (weather.js): permukaan pertama yang terkena hujan. Putih = tanpa penghalang.
    uRainOcc: { value: (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat); t.needsUpdate = true; return t; })() },
    uRainOccOrigin: { value: new THREE.Vector3(0, -1e4, 0) },
    uRainOccSize: { value: 56 },
    uRainOccRange: { value: 159.5 }
};
window.WEATHER_UNIFORMS = WEATHER_UNIFORMS;

const viewportContainer = document.getElementById('viewport-container') || document.body;
const initW = viewportContainer.clientWidth || window.innerWidth;
const initH = viewportContainer.clientHeight || window.innerHeight;

const camera = new THREE.PerspectiveCamera(45, initW / initH, 0.1, 1000);
camera.position.set(0, 16, 32);

const isMobileDevice = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || ('ontouchstart' in window && window.innerWidth <= 1024);
const startGraphics = PandoraSettings.preset();
const maxDPR = startGraphics.maxDpr;
const initialDPR = Math.min(window.devicePixelRatio || 1, maxDPR);

const renderer = new THREE.WebGLRenderer({ antialias: startGraphics.antialias, powerPreference: startGraphics.gpu });
renderer.setSize(initW, initH);
renderer.setPixelRatio(initialDPR);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMappingExposure = 1.0;
// "Shadow distance fade" seperti engine native: bayangan memudar menurut jarak dari pemain (diukur di ruang
// cahaya), bukan dari tepi kotak peta bayangan. Kotak itu bergeser bertahap mengikuti pemain; karena pudarnya
// berpusat di pemain, pergeseran kotak tidak pernah terlihat dan bayangan muncul perlahan saat didekati.
// PANDORA_SHADOW_FADE = (uv pemain x, y, mulai pudar, habis) dalam satuan UV peta bayangan; w = 0: pakai pudar tepi kotak.
// Nilainya objek biasa (bukan Vector4) supaya UniformsUtils.clone membagi satu referensi ke semua material bawaan.
const PANDORA_SHADOW_FADE = { x: 0.5, y: 0.5, z: 0, w: 0 };
window.PANDORA_SHADOW_FADE = PANDORA_SHADOW_FADE;
for (const key in THREE.ShaderLib) { const lib = THREE.ShaderLib[key]; if (lib && lib.uniforms) lib.uniforms.uShFade = { value: PANDORA_SHADOW_FADE }; }
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment
    .replace('#ifdef USE_SHADOWMAP', '#ifdef USE_SHADOWMAP\n\tuniform vec4 uShFade;')
    .replace(
        /return shadow;(\s*\}\s*vec2 cubeToUV)/,
        '{ float shF; if (uShFade.w > 0.0) shF = 1.0 - smoothstep(uShFade.z, uShFade.w, length(shadowCoord.xy - uShFade.xy)); else { vec2 shE = min(shadowCoord.xy, 1.0 - shadowCoord.xy); shF = smoothstep(0.0, 0.14, min(shE.x, shE.y)); } shadow = mix(1.0, shadow, shF); }\n\t\treturn shadow;$1');

// Perbaikan bug three.js r128: defaultnormal_vertex lupa mengalikan objectTangent dengan instanceMatrix pada InstancedMesh.
// Objek 3D impor yang membawa atribut TANGENT + normalMap (mis. jembatan) lalu digabung PandoraImportBatcher menjadi
// InstancedMesh mengalami vNormal || vTangent -> cross = 0 -> normalize(0) = NaN -> glitch hitam (makin melebar saat lari/motion blur).
THREE.ShaderChunk.defaultnormal_vertex = THREE.ShaderChunk.defaultnormal_vertex.replace(
    'vec3 transformedTangent = ( modelViewMatrix * vec4( objectTangent, 0.0 ) ).xyz;',
    'vec3 transformedTangent = objectTangent;\n\t#ifdef USE_INSTANCING\n\t\ttransformedTangent = m * transformedTangent;\n\t#endif\n\ttransformedTangent = ( modelViewMatrix * vec4( transformedTangent, 0.0 ) ).xyz;'
);
const _safeVertTangentSrc = 'vTangent = normalize( transformedTangent );\n\t\tvBitangent = normalize( cross( vNormal, vTangent ) * tangent.w );';
const _safeVertTangentRep = 'float _tLenSq = dot( transformedTangent, transformedTangent );\n\t\tvTangent = _tLenSq > 1e-10 ? transformedTangent * inversesqrt( _tLenSq ) : vec3( 1.0, 0.0, 0.0 );\n\t\tvec3 _rawBi = cross( vNormal, vTangent ) * tangent.w;\n\t\tfloat _biLenSq = dot( _rawBi, _rawBi );\n\t\tvBitangent = _biLenSq > 1e-10 ? _rawBi * inversesqrt( _biLenSq ) : vec3( 0.0, 1.0, 0.0 );';
['meshphysical_vert', 'normal_vert'].forEach((k) => {
    if (THREE.ShaderChunk[k]) THREE.ShaderChunk[k] = THREE.ShaderChunk[k].replace(_safeVertTangentSrc, _safeVertTangentRep);
});
['standard', 'physical', 'normal'].forEach((k) => {
    if (THREE.ShaderLib[k] && THREE.ShaderLib[k].vertexShader) {
        THREE.ShaderLib[k].vertexShader = THREE.ShaderLib[k].vertexShader.replace(_safeVertTangentSrc, _safeVertTangentRep);
    }
});
THREE.ShaderChunk.normal_fragment_begin = THREE.ShaderChunk.normal_fragment_begin.replace(
    'vec3 tangent = normalize( vTangent );\n\t\tvec3 bitangent = normalize( vBitangent );',
    'float _ftSq = dot( vTangent, vTangent );\n\t\tvec3 tangent = _ftSq > 1e-10 ? vTangent * inversesqrt( _ftSq ) : vec3( 1.0, 0.0, 0.0 );\n\t\tfloat _fbSq = dot( vBitangent, vBitangent );\n\t\tvec3 bitangent = _fbSq > 1e-10 ? vBitangent * inversesqrt( _fbSq ) : vec3( 0.0, 1.0, 0.0 );'
);

renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
// Peta bayangan diperbarui berkala oleh render loop, bukan setiap render
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;

viewportContainer.appendChild(renderer.domElement);

// Global Mouse Coordinate Transformer: akurat terhadap bounding box viewport canvas
function updateMouseCoords(e, mouseObj) {
    if (!mouseObj) return;
    const clientX = (e && typeof e.clientX === 'number') ? e.clientX : 0;
    const clientY = (e && typeof e.clientY === 'number') ? e.clientY : 0;
    if (!renderer || !renderer.domElement) {
        mouseObj.x = (clientX / window.innerWidth) * 2 - 1;
        mouseObj.y = -(clientY / window.innerHeight) * 2 + 1;
        return mouseObj;
    }
    const rect = renderer.domElement.getBoundingClientRect();
    const w = rect.width || window.innerWidth;
    const h = rect.height || window.innerHeight;
    mouseObj.x = ((clientX - rect.left) / w) * 2 - 1;
    mouseObj.y = -((clientY - rect.top) / h) * 2 + 1;
    return mouseObj;
}
window.updateMouseCoords = updateMouseCoords;

const controls = new THREE.OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 0, 0);
controls.maxPolarAngle = Math.PI / 2 - 0.04; // Proteksi: cegah kamera menembus bawah tanah ke ruang hampa gelap
controls.minDistance = 1.0;
controls.maxDistance = 160.0;


const sunLight = new THREE.DirectionalLight(0xfff8ee, 1.45);
sunLight.position.set(-25, 12, 25);
sunLight.castShadow = true;
sunLight.shadow.mapSize.width = startGraphics.shadowSize;
sunLight.shadow.mapSize.height = startGraphics.shadowSize;
sunLight.shadow.camera.near = 0.5;
sunLight.shadow.camera.far = 120;

const shadowExtent = 45;
sunLight.shadow.camera.left = -shadowExtent;
sunLight.shadow.camera.right = shadowExtent;
sunLight.shadow.camera.top = shadowExtent;
sunLight.shadow.camera.bottom = -shadowExtent;
sunLight.shadow.bias = 0.00005;
sunLight.shadow.normalBias = 0.07;

scene.add(sunLight);

// Pencahayaan seimbang khas Mixamo: Hemisphere Light (langit netral lembut + tanah gelap berbobot)
const hemiLight = new THREE.HemisphereLight(0xedf4fc, 0x33333e, 0.65);
hemiLight.position.set(0, 25, 0);
scene.add(hemiLight);

const ambientLight = new THREE.AmbientLight(0xffffff, 0.20);
scene.add(ambientLight);

const foliageMaterialsList = [];
