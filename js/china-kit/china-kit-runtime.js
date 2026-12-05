/* ===================================================================
   CHINA KIT - RUNTIME (Studio & game)
   Aset "CN ..." dibuat dari tekstur prosedural yang sama (china-kit-tex.js), tetapi tiap GLB
   membawa salinannya sendiri. Saat dimuat, tekstur dengan kunci material yang sama (extras
   material: cn.key) dipakai bersama, jadi memori GPU tidak berlipat ganda untuk tiap aset
   yang berbeda di satu map (penting untuk ponsel).
   =================================================================== */
(function () {
    'use strict';
    const SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap'];
    const shared = new Map();

    // Daun/kelopak dua sisi: normal sisi belakang tidak dibalik (tajuk diterangi sebagai volume).
    // Menumpuk di atas tambalan goyang angin dari city-kit-runtime bila ada.
    function patchFoliage(m) {
        m.userData.cnFoliagePatched = true;
        const prev = m.onBeforeCompile;
        m.onBeforeCompile = function (sh, r) {
            if (prev && prev !== THREE.Material.prototype.onBeforeCompile) prev.call(this, sh, r);
            sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
                '#include <normal_fragment_begin>\n#ifdef DOUBLE_SIDED\nnormal *= faceDirection;\n#endif\n');
        };
        m.needsUpdate = true;
    }

    const Runtime = {
        prepare(root) {
            if (!root) return;
            root.traverse((o) => {
                if (!o.material) return;
                [].concat(o.material).forEach((m) => {
                    const key = m && m.userData && m.userData.cn && m.userData.cn.key;
                    if (!key) return;
                    if (m.userData.cn.foliage && !m.userData.cnFoliagePatched) patchFoliage(m);
                    const s = shared.get(key);
                    if (!s) {
                        const rec = {};
                        SLOTS.forEach(slot => { rec[slot] = m[slot] || null; });
                        shared.set(key, rec);
                        return;
                    }
                    SLOTS.forEach((slot) => {
                        const t = m[slot];
                        if (!t || !s[slot] || t === s[slot]) return;
                        t.dispose();
                        m[slot] = s[slot];
                    });
                    m.needsUpdate = true;
                });
            });
        }
    };
    window.PandoraChinaRuntime = Runtime;
})();
