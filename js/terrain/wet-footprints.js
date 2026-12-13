/* =====================================================================
   JEJAK KAKI BASAH
   Karakter yang baru keluar dari air meninggalkan bekas telapak basah (lebih gelap, sedikit mengilap)
   di tanah. Makin jauh dari air makin samar (kaki mengering), dan tiap bekas memudar sendiri.
   Berlaku untuk pemain sendiri & pemain online lain. Satu InstancedMesh, satu draw call.
   ===================================================================== */
(function () {
    const MAX = 160;          // bekas aktif paling banyak
    const LIFE = 16;          // detik sampai bekas hilang
    const FADE_IN = 0.25;     // detik muncul
    const STRIDE = 0.32;      // jarak minimal antar bekas satu kaki (m)
    const PLANT = 0.06;       // titik terendah kaki setinggi ini di atas tanah = menapak (m)
    const DRY_STEP = 0.86;    // kebasahan berkurang tiap langkah di darat
    const DRY_TIME = 0.035;   // ... dan seiring waktu (per detik)
    const MIN_WET = 0.08;

    let mesh = null, fadeAttr = null, nextSlot = 0, used = 0;
    const prints = [];        // { x, y, z, born, wet, slot }
    const tracks = new Map(); // instance -> { wet, feet: [{ x, z, has }] }
    const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
    const _n = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _s = new THREE.Vector3(), _p = new THREE.Vector3();
    const _qy = new THREE.Quaternion();

    // Telapak sepatu: tumit + telapak depan, tepi lembut (canvas, sekali saja)
    function soleTexture() {
        const W = 64, H = 128, cv = document.createElement('canvas');
        cv.width = W; cv.height = H;
        const c = cv.getContext('2d');
        c.filter = 'blur(2.5px)';
        c.fillStyle = '#fff';
        c.beginPath(); c.ellipse(W * 0.5, H * 0.3, W * 0.34, H * 0.24, 0.06, 0, Math.PI * 2); c.fill();   // telapak depan
        c.beginPath(); c.ellipse(W * 0.47, H * 0.76, W * 0.27, H * 0.17, 0, 0, Math.PI * 2); c.fill();    // tumit
        c.globalAlpha = 0.55;
        c.fillRect(W * 0.3, H * 0.45, W * 0.32, H * 0.2);                                                   // lengkung
        const t = new THREE.CanvasTexture(cv);
        t.minFilter = THREE.LinearMipmapLinearFilter;
        return t;
    }

    function build() {
        if (mesh || typeof scene === 'undefined') return !!mesh;
        const geo = new THREE.PlaneGeometry(1, 1);
        geo.rotateX(-Math.PI / 2);
        fadeAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
        fadeAttr.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('aFade', fadeAttr);
        const mat = new THREE.ShaderMaterial({
            uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uMap: { value: null } }]),
            vertexShader: `attribute float aFade; varying float vFade; varying vec2 vUv;
#include <fog_pars_vertex>
void main(){ vUv = uv; vFade = aFade;
 vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
 gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`,
            fragmentShader: `uniform sampler2D uMap; varying float vFade; varying vec2 vUv;
#include <fog_pars_fragment>
void main(){ float a = texture2D(uMap, vUv).r * vFade; if (a < 0.004) discard;
 // pasir/tanah basah: lebih gelap & sedikit kehijauan-coklat, bukan hitam pekat
 gl_FragColor = vec4(vec3(0.03, 0.024, 0.018), a * 0.72);
#include <fog_fragment>
}`,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide, // telapak kiri = cermin (skala x negatif)
            fog: true,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -8
        });
        mat.uniforms.uMap.value = soleTexture();
        mesh = new THREE.InstancedMesh(geo, mat, MAX);
        mesh.name = 'WetFootprints';
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.renderOrder = 8;
        mesh.raycast = () => {};
        mesh.userData.editorOnly = false;
        scene.add(mesh);
        return true;
    }

    function ground(x, z) {
        return typeof getTerrainHeightFast === 'function' ? getTerrainHeightFast(x, z) : 0;
    }
    function waterDepth(x, z) {
        const TP = window.TerraPaint;
        return TP && TP.waterDepthAt ? TP.waterDepthAt(x, z) : -1;
    }

    function addPrint(x, z, yaw, left, wet, scale) {
        const y = ground(x, z);
        // kemiringan tanah: bekas menempel mengikuti lereng
        const e = 0.25;
        _n.set(ground(x - e, z) - ground(x + e, z), 2 * e, ground(x, z - e) - ground(x, z + e)).normalize();
        _q.setFromUnitVectors(_up, _n);
        _qy.setFromAxisAngle(_up, yaw);
        _q.multiply(_qy);
        const sz = scale || 1;
        _s.set(0.13 * sz * (left ? -1 : 1), 1, 0.29 * sz);
        _p.set(x, y + 0.03, z); // di atas kerikil 3D (1-3 cm) agar tidak tertutup
        // slot bergilir: urutan slot = urutan umur, jadi saat penuh yang ditimpa selalu bekas paling lama
        const slot = nextSlot;
        nextSlot = (nextSlot + 1) % MAX;
        if (prints.length && prints[0].slot === slot) prints.shift();
        _m.compose(_p, _q, _s);
        mesh.setMatrixAt(slot, _m);
        prints.push({ slot, born: performance.now() / 1000, wet });
        used = Math.min(MAX, used + 1);
        mesh.count = used;
        mesh.instanceMatrix.needsUpdate = true;
    }

    // Karakter yang dilacak: pemain sendiri + pemain online lain (bentuk instance sama: root + model bertulang)
    function characters(out) {
        out.length = 0;
        if (window.wolfCharacter && wolfCharacter.root) out.push(wolfCharacter);
        const RP = window.PandoraRemotePlayers;
        if (RP && RP.players) RP.players.forEach(p => { if (p && p.instance && p.instance.root && p.instance.root.visible !== false) out.push(p.instance); });
        return out;
    }
    const _chars = [];
    const FOOT = ['LeftFoot', 'RightFoot'], TOE = ['LeftToeBase', 'RightToeBase'];

    function trackChar(ch, dt) {
        const H = window.PandoraHitboxSystem;
        const root = ch.root;
        let t = tracks.get(ch);
        if (!t) { t = { wet: 0, feet: [{ has: false }, { has: false }], bones: null, scale: 1 }; tracks.set(ch, t); }
        if (!t.bones || t.bonesOf !== (ch.modelMesh || ch.meshContainer)) {
            t.bonesOf = ch.modelMesh || ch.meshContainer;
            t.bones = H && H.resolveBone ? FOOT.map((n, i) => ({ foot: H.resolveBone(ch, n), toe: H.resolveBone(ch, TOE[i]) })) : null;
        }
        const rx = root.position.x, rz = root.position.z;
        const d = waterDepth(rx, rz);
        if (d > 0.04) { t.wet = 1; t.feet.forEach(f => { f.has = false; }); return; } // masih di air: belum ada bekas
        if (t.wet < MIN_WET) { t.wet = 0; return; }
        t.wet = Math.max(0, t.wet - dt * DRY_TIME);
        if (!t.bones) return;
        for (let i = 0; i < 2; i++) {
            const b = t.bones[i];
            if (!b || !b.foot) continue;
            b.foot.getWorldPosition(_v);
            const gy = ground(_v.x, _v.z);
            const f = t.feet[i];
            // tulang "Foot" = pergelangan (±10 cm di atas sol saat menapak); titik terendah kaki = jari bila ada
            let low = _v.y - gy - 0.09;
            if (b.toe) { b.toe.getWorldPosition(_v2); low = Math.min(low, _v2.y - ground(_v2.x, _v2.z)); }
            if (low > PLANT) continue;                       // kaki terangkat
            if (waterDepth(_v.x, _v.z) > 0.005) { f.has = false; continue; } // menapak di air: tidak berbekas
            if (f.has && Math.hypot(_v.x - f.x, _v.z - f.z) < STRIDE) continue;
            // arah telapak: tumit -> ujung kaki; tanpa tulang jari pakai arah hadap badan
            let yaw = root.rotation.y;
            if (b.toe) {
                const dx = _v2.x - _v.x, dz = _v2.z - _v.z;
                if (dx * dx + dz * dz > 1e-4) yaw = Math.atan2(dx, dz);
            }
            // pusat telapak sedikit di depan tulang pergelangan
            const cx = _v.x + Math.sin(yaw) * 0.07, cz = _v.z + Math.cos(yaw) * 0.07;
            addPrint(cx, cz, yaw, i === 0, t.wet, 1); // ukuran tetap: skala root model bertulang bukan ukuran badan (mis. 0,022)
            f.x = _v.x; f.z = _v.z; f.has = true;
            t.wet *= DRY_STEP;
        }
    }

    const PandoraWetFootprints = {
        update(dt) {
            if (typeof isPlayMode !== 'undefined' && !isPlayMode) { if (mesh && mesh.count) this.clear(); return; }
            if (!build()) return;
            const list = characters(_chars);
            for (let i = 0; i < list.length; i++) trackChar(list[i], Math.min(dt || 0.016, 0.1));
            // lupakan karakter yang sudah pergi
            if (tracks.size > list.length) tracks.forEach((_, ch) => { if (!list.includes(ch)) tracks.delete(ch); });
            // pudar: muncul cepat, bertahan, lalu mengering perlahan
            const now = performance.now() / 1000;
            while (prints.length && now - prints[0].born > LIFE) {
                const p = prints.shift();
                fadeAttr.array[p.slot] = 0;
            }
            for (let i = 0; i < prints.length; i++) {
                const p = prints[i], age = now - p.born;
                const k = Math.min(1, age / FADE_IN) * (1 - Math.max(0, (age - LIFE * 0.35) / (LIFE * 0.65)));
                fadeAttr.array[p.slot] = Math.max(0, k) * p.wet;
            }
            if (!prints.length) { mesh.count = 0; used = 0; nextSlot = 0; }
            fadeAttr.needsUpdate = true;
        },
        clear() {
            prints.length = 0;
            tracks.clear();
            used = 0; nextSlot = 0;
            if (mesh) { mesh.count = 0; fadeAttr.array.fill(0); fadeAttr.needsUpdate = true; }
        },
        count() { return prints.length; }
    };
    window.PandoraWetFootprints = PandoraWetFootprints;
})();
