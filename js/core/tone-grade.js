/* =========================================================
   MODE TONE SINEMATIK (color grading layar penuh)
   Gaya "Wukong": warna diredam, hijau digeser ke zaitun/keemasan, bayangan teal pekat,
   sorotan amber, kontras filmik, vignette gelap, dan grain film halus.
   Dihitung di GPU pada gambar akhir, jadi semua objek ikut (termasuk rumput, langit, air
   yang memakai shader sendiri). Saat efek layar PC aktif (post-fx.js), grading digabung ke
   pass komposit di sana; selain itu satu pass tambahan dipakai di sini.
   Disimpan per map: environment.tone = { preset, intensity }.
   ========================================================= */
const TONE_PRESETS = {
    off: { label: 'Normal' },
    // Terra Paint "Hutan sunyi" (kiblat kanvas kosong): warna tidak digeser, hanya vignette radial
    // seperti #vig di Terra Paint: elips di (50%, 45%), bening sampai 45%, lalu rgba(4,8,4,.62) di tepi.
    terra_forest: {
        label: 'Terra · Hutan Sunyi',
        mode: 1, vignette: 0.62,
        exposure: 1, wb: [1, 1, 1], sat: 1, contrast: 1, pivot: 0.5, black: 0,
        shadow: [0, 0, 0], highlight: [0, 0, 0], olive: 0, grain: 0
    },
    // Preset Terra Paint lain: tanpa grading & tanpa vignette (di Terra Paint hanya Hutan sunyi yang memakai vignette).
    // Memilihnya dari menu Tone juga memasang langit, matahari, kabut & debu preset itu (TONE_SKY).
    terra_day: { label: 'Terra · Siang', mode: 1, vignette: 0, exposure: 1, wb: [1, 1, 1], sat: 1, contrast: 1, pivot: 0.5, black: 0, shadow: [0, 0, 0], highlight: [0, 0, 0], olive: 0, grain: 0 },
    terra_dusk: { label: 'Terra · Senja Berdebu', mode: 1, vignette: 0, exposure: 1, wb: [1, 1, 1], sat: 1, contrast: 1, pivot: 0.5, black: 0, shadow: [0, 0, 0], highlight: [0, 0, 0], olive: 0, grain: 0 },
    terra_mist: { label: 'Terra · Pagi Berkabut', mode: 1, vignette: 0, exposure: 1, wb: [1, 1, 1], sat: 1, contrast: 1, pivot: 0.5, black: 0, shadow: [0, 0, 0], highlight: [0, 0, 0], olive: 0, grain: 0 },
    wukong: { // Hutan berkabut: hijau zaitun redup, bayangan teal, sorotan emas pucat
        label: 'Wukong · Hutan Kabut',
        exposure: 0.96, wb: [1.02, 1.0, 0.94], sat: 0.62, contrast: 1.24, pivot: 0.42, black: 0.035,
        shadow: [-0.012, 0.012, 0.022], highlight: [0.055, 0.032, -0.02], olive: 0.65,
        vignette: 0.5, grain: 0.045
    },
    wukong_gold: { // Punggung bukit senja: debu keemasan, kontras hangat
        label: 'Wukong · Senja Emas',
        exposure: 1.0, wb: [1.09, 1.0, 0.84], sat: 0.74, contrast: 1.2, pivot: 0.45, black: 0.03,
        shadow: [0.008, -0.004, 0.02], highlight: [0.075, 0.04, -0.035], olive: 0.8,
        vignette: 0.46, grain: 0.04
    },
    wukong_cold: { // Gua / salju: dingin, pucat, bayangan biru kehijauan
        label: 'Wukong · Gua Dingin',
        exposure: 0.94, wb: [0.92, 0.98, 1.07], sat: 0.52, contrast: 1.18, pivot: 0.4, black: 0.04,
        shadow: [-0.015, 0.008, 0.03], highlight: [0.02, 0.03, 0.04], olive: 0.4,
        vignette: 0.52, grain: 0.05
    },
    wukong_ink: { // Lukisan tinta: hampir monokrom, kertas hangat, hitam tinta pekat
        label: 'Wukong · Lukisan Tinta',
        exposure: 0.98, wb: [1.04, 1.0, 0.9], sat: 0.14, contrast: 1.36, pivot: 0.46, black: 0.05,
        shadow: [-0.005, 0.0, 0.01], highlight: [0.06, 0.045, 0.01], olive: 0.0,
        vignette: 0.6, grain: 0.06
    }
};

// Tone Terra = paket lengkap Terra Paint: tone ini + preset langit (matahari, kabut, cahaya, awan, debu) yang sepasang
const TONE_SKY = { terra_forest: 'forest', terra_day: 'terra_day', terra_dusk: 'terra_dusk', terra_mist: 'terra_mist' };

// Fungsi GLSL dipakai bersama oleh pass di file ini dan komposit post-fx.js
const TONE_GRADE_GLSL = `
    uniform float uToneAmount;
    uniform vec4 uToneA;   // exposure, saturasi, kontras, pivot
    uniform vec4 uToneB;   // hitam, hijau->zaitun, vignette, grain
    uniform vec3 uToneWB;
    uniform vec3 uToneShadow;
    uniform vec3 uToneHigh;
    uniform float uToneTime;
    uniform float uToneAspect;
    float toneHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    // mask: alpha gambar (1 = dunia, 0 = langit & awan). Grading warna & grain hanya di dunia,
    // vignette (efek lensa) di seluruh layar.
    uniform float uToneMode;
    vec3 toneGrade(vec3 src, vec2 uv, float mask) {
        if (uToneAmount <= 0.001) return src;
        if (uToneMode > 0.5) {
            // Vignette CSS radial-gradient(ellipse farthest-corner at 50% 45%): jarak ternormalisasi 1 di sudut terjauh
            vec2 q = vec2((uv.x - 0.5) / 0.5, (uv.y - 0.55) / 0.55);
            float a = clamp((length(q) * 0.70710678 - 0.45) / 0.55, 0.0, 1.0) * uToneB.z;
            return mix(src, mix(src, vec3(0.0157, 0.0314, 0.0157), a), uToneAmount);
        }
        vec3 c = src * uToneA.x * uToneWB;
        // Hijau terang digeser ke zaitun / keemasan dan diredam (dedaunan khas Wukong)
        float gDom = clamp(c.g - max(c.r, c.b), 0.0, 1.0);
        float l0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(c, vec3(l0 * 1.08, l0 * 1.0, l0 * 0.62), clamp(gDom * 3.0, 0.0, 1.0) * uToneB.y * 0.75);
        // Saturasi
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, uToneA.y);
        // Split toning: bayangan & sorotan diberi warna berbeda
        float lw = clamp(l, 0.0, 1.0);
        c += uToneShadow * (1.0 - lw) * (1.0 - lw) * 2.0 + uToneHigh * lw * lw * 2.0;
        // Kontras filmik di sekitar pivot, ujung dilembutkan (tanpa terpotong keras)
        c = (c - uToneA.w) * uToneA.z + uToneA.w;
        c = c / (1.0 + max(c - 0.82, 0.0) * 1.6);
        // Hitam pekat
        c = max(c - uToneB.x, 0.0) / (1.0 - uToneB.x);
        // Grain film halus, paling terlihat di nada tengah
        float n = toneHash(uv * vec2(1931.7, 1373.3) + fract(uToneTime * 7.31) * 113.0) - 0.5;
        c += n * uToneB.w * (0.35 + 0.65 * (1.0 - abs(lw * 2.0 - 1.0)));
        c = mix(src, clamp(c, 0.0, 1.0), clamp(mask, 0.0, 1.0));
        // Vignette oval gelap (seluruh layar)
        vec2 d = (uv - 0.5) * vec2(uToneAspect, 1.0) / max(uToneAspect, 1.0) * 2.0;
        float v = smoothstep(0.35, 1.45, length(d));
        c *= 1.0 - v * v * uToneB.z;
        return mix(src, c, uToneAmount);
    }
`;

const PandoraTone = {
    preset: 'off',
    intensity: 1,
    target: null,
    quad: null,
    uniforms: {
        uToneAmount: { value: 0 },
        uToneMode: { value: 0 },
        uToneA: { value: new THREE.Vector4(1, 1, 1, 0.45) },
        uToneB: { value: new THREE.Vector4(0, 0, 0, 0) },
        uToneWB: { value: new THREE.Vector3(1, 1, 1) },
        uToneShadow: { value: new THREE.Vector3() },
        uToneHigh: { value: new THREE.Vector3() },
        uToneTime: { value: 0 },
        uToneAspect: { value: 1 }
    },

    active() {
        const P = TONE_PRESETS[this.preset];
        if (P && P.mode === 1 && !(P.vignette > 0)) return false; // tanpa efek: lewati pass grading
        return this.preset !== 'off' && this.intensity > 0.001 && !!P;
    },

    set(preset, intensity) {
        if (preset !== undefined) this.preset = TONE_PRESETS[preset] ? preset : 'off';
        if (intensity !== undefined && Number.isFinite(+intensity)) this.intensity = Math.max(0, Math.min(1, +intensity));
        const P = TONE_PRESETS[this.preset], u = this.uniforms;
        if (P && P.label && this.preset !== 'off') {
            u.uToneA.value.set(P.exposure, P.sat, P.contrast, P.pivot);
            u.uToneB.value.set(P.black, P.olive, P.vignette, P.grain);
            u.uToneWB.value.set(P.wb[0], P.wb[1], P.wb[2]);
            u.uToneShadow.value.set(P.shadow[0], P.shadow[1], P.shadow[2]);
            u.uToneHigh.value.set(P.highlight[0], P.highlight[1], P.highlight[2]);
            u.uToneMode.value = P.mode || 0;
        }
        u.uToneAmount.value = this.active() ? this.intensity : 0;
        this.syncUI();
    },

    serialize() {
        return { preset: this.preset, intensity: Math.round(this.intensity * 100) / 100 };
    },

    load(data) {
        if (data && typeof data === 'object') this.set(data.preset || 'off', data.intensity !== undefined ? data.intensity : 1);
        else this.set('off', 1); // map lama: tanpa tone
    },

    // Dipanggil tiap frame sebelum render (waktu grain & rasio layar)
    tick(delta) {
        this.uniforms.uToneTime.value = (this.uniforms.uToneTime.value + delta) % 1000;
        const el = renderer.domElement;
        this.uniforms.uToneAspect.value = (el.width || 1) / (el.height || 1);
    },

    ensureTarget(width, height) {
        if (this.target && this.target.width === width && this.target.height === height) return;
        if (this.target) this.target.dispose();
        // Encoding sama dengan layar (seperti post-fx.js) agar shader dunia tidak dikompilasi ulang
        const options = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, encoding: renderer.outputEncoding };
        const msaa = renderer.capabilities.isWebGL2 && renderer.getContext().getContextAttributes().antialias && THREE.WebGLMultisampleRenderTarget;
        if (msaa) {
            this.target = new THREE.WebGLMultisampleRenderTarget(width, height, options);
            this.target.samples = 4;
        } else {
            this.target = new THREE.WebGLRenderTarget(width, height, options);
        }
    },

    getQuad() {
        if (this.quad) return this.quad;
        const material = new THREE.ShaderMaterial({
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
            uniforms: Object.assign({ tColor: { value: null } }, this.uniforms, window.PandoraMotionBlur ? PandoraMotionBlur.uniforms : {}),
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
            fragmentShader: `
                uniform sampler2D tColor;
                varying vec2 vUv;
                ${typeof MOTION_BLUR_GLSL !== 'undefined' ? MOTION_BLUR_GLSL : 'vec4 sampleMotionBlur(sampler2D t, vec2 uv) { return texture2D(t, uv); }'}
                ${TONE_GRADE_GLSL}
                void main() { vec4 t = sampleMotionBlur(tColor, vUv); gl_FragColor = vec4(toneGrade(t.rgb, vUv, t.a), 1.0); }
            `
        });
        const quadScene = new THREE.Scene();
        const mesh = new THREE.Mesh(new THREE.PlaneBufferGeometry(2, 2), material);
        mesh.frustumCulled = false;
        quadScene.add(mesh);
        this.quad = { scene: quadScene, camera: new THREE.Camera(), material };
        return this.quad;
    },

    // Render scene ke target lalu grading ke layar (jalur tanpa efek layar PC)
    render() {
        const size = renderer.getDrawingBufferSize(new THREE.Vector2());
        const width = Math.max(1, size.x);
        const height = Math.max(1, size.y);
        this.ensureTarget(width, height);
        const quad = this.getQuad();
        renderSceneTo(this.target);
        if (window.PandoraMotionBlur) PandoraMotionBlur.renderMask(width, height);
        renderer.setRenderTarget(null);
        quad.material.uniforms.tColor.value = this.target.texture;
        renderer.render(quad.scene, quad.camera);
    },

    syncUI() {
        const sel = document.getElementById('select-tone-preset');
        if (sel && sel.value !== this.preset) sel.value = this.preset;
        const sl = document.getElementById('slider-tone-intensity');
        if (sl && Math.abs(parseFloat(sl.value) - this.intensity) > 0.001) sl.value = this.intensity;
        if (sl) sl.disabled = this.preset === 'off';
    },

    initUI() {
        const sel = document.getElementById('select-tone-preset');
        if (!sel) return;
        sel.innerHTML = Object.keys(TONE_PRESETS).map(k => `<option value="${k}">${TONE_PRESETS[k].label}</option>`).join('');
        sel.addEventListener('change', () => {
            this.set(sel.value);
            // Tone Terra dipilih dari menu: pasang juga langit & cahaya pasangannya (keduanya ikut tersimpan per map)
            const sky = TONE_SKY[sel.value];
            if (sky && typeof applySkyPreset === 'function') {
                const ss = document.getElementById('select-sky-preset');
                if (ss) ss.value = sky;
                applySkyPreset(sky);
            }
        });
        const sl = document.getElementById('slider-tone-intensity');
        if (sl) sl.addEventListener('input', () => this.set(undefined, parseFloat(sl.value)));
        this.syncUI();
    }
};
window.PandoraTone = PandoraTone;
PandoraTone.initUI();
PandoraTone.set('off', 1);
