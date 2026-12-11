/* =========================================================
   KABUT MAP (opsi per map: Ikut Langit / Nyala / Mati)
   - Kabut ketinggian realistis: tebal di dekat tanah & lembah, menipis ke atas, ditambah sedikit
     kabut udara supaya kejauhan memudar ke warna cakrawala.
   - Ringan: hanya rumus di chunk fog bawaan three.js (beberapa operasi per piksel). Tanpa partikel,
     tanpa render pass, tanpa draw call tambahan. Semua material yang memakai fog bawaan ikut.
   - Dikodekan lewat THREE.Fog biasa: near = kerapatan di tanah, far < 0 = -(laju menipis per meter).
     Kabut linear biasa (far > 0) tetap bekerja seperti semula.
   - Harus dimuat sebelum material pertama dikompilasi (sesudah three.js / scene.js).
   ========================================================= */
(function () {
    const C = THREE.ShaderChunk;
    C.fog_pars_vertex = [
        '#ifdef USE_FOG',
        '\tvarying float fogDepth;',
        '\tvarying vec3 vFogRay;',
        '\tvarying float vFogCamY;',
        '#endif'
    ].join('\n');
    // Sinar kamera -> titik dalam ruang dunia & tinggi kamera, dari mvPosition + viewMatrix saja.
    // (uniform cameraPosition tidak diisi three r128 untuk Lambert / Basic / Points, jadi tidak dipakai.)
    C.fog_vertex = [
        '#ifdef USE_FOG',
        '\tfogDepth = - mvPosition.z;',
        '\tvFogRay = mvPosition.xyz * mat3( viewMatrix );',
        '\tvFogCamY = - dot( viewMatrix[ 3 ].xyz, viewMatrix[ 1 ].xyz );',   // y dari -R^T t
        '#endif'
    ].join('\n');
    C.fog_pars_fragment = [
        '#ifdef USE_FOG',
        '\tuniform vec3 fogColor;',
        '\tvarying float fogDepth;',
        '\tvarying vec3 vFogRay;',
        '\tvarying float vFogCamY;',
        '\t#ifdef FOG_EXP2',
        '\t\tuniform float fogDensity;',
        '\t#else',
        '\t\tuniform float fogNear;',
        '\t\tuniform float fogFar;',
        '\t#endif',
        '#endif'
    ].join('\n');
    C.fog_fragment = [
        '#ifdef USE_FOG',
        '\t#ifdef FOG_EXP2',
        '\t\tfloat fogFactor = 1.0 - exp( - fogDensity * fogDensity * fogDepth * fogDepth );',
        '\t#else',
        '\t\tfloat fogFactor;',
        '\t\tif ( fogFar < 0.0 ) {',
        // integral analitik kerapatan a*exp(-b*y) sepanjang sinar kamera -> titik
        '\t\t\tfloat fogB = - fogFar;',
        '\t\t\tvec3 fogR = vFogRay;',
        '\t\t\tfloat fogT = clamp( fogB * fogR.y, -20.0, 40.0 );',
        '\t\t\tfloat fogK = abs( fogT ) > 0.001 ? ( 1.0 - exp( - fogT ) ) / fogT : 1.0;',
        '\t\t\tfloat fogH = exp( - fogB * clamp( vFogCamY, -5.0, 400.0 ) ) * fogK;',
        '\t\t\tfogFactor = 1.0 - exp( - fogNear * length( fogR ) * ( 0.16 + 0.84 * fogH ) );',
        '\t\t} else {',
        '\t\t\tfogFactor = smoothstep( fogNear, fogFar, fogDepth );',
        '\t\t}',
        '\t#endif',
        '\tgl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );',
        '#endif'
    ].join('\n');

    const FALLOFF = 0.11;          // kabut menipis ~ separuh tiap 6 m ke atas
    const _c1 = new THREE.Color(), _c2 = new THREE.Color();

    const PandoraMapFog = {
        mode: 'auto',              // 'auto' = ikut preset langit (map lama), 'on', 'off'
        fog: new THREE.Fog(0xc8ccd0, 0.02, -FALLOFF),
        _lastKey: '',

        skyKey() {
            const sel = document.getElementById('select-sky-preset');
            return (sel && sel.value) || 'day';
        },
        preset() {
            try { return (typeof skyPresets !== 'undefined' && skyPresets[this.skyKey()]) || null; } catch (e) { return null; }
        },

        // warna kabut: antara warna kabut preset & cakrawala langit, sedikit lebih terang (kabut memantulkan cahaya)
        tune() {
            const p = this.preset();
            const f = this.fog;
            if (p) {
                _c1.setHex(p.fogColor != null ? p.fogColor : p.bottomColor);
                _c2.setHex(p.bottomColor != null ? p.bottomColor : p.fogColor);
                f.color.copy(_c1).lerp(_c2, 0.55);
            }
            // jarak pandang mengikuti ukuran map: map kecil tetap terlihat, map besar ujungnya memudar
            const gs = typeof groundSize !== 'undefined' ? groundSize : 80;
            const vis = THREE.MathUtils.clamp(gs * 0.55, 40, 150);
            f.near = 1.7 / vis;              // kerapatan di permukaan tanah
            f.far = -FALLOFF;
            f.density = f.near * 0.75;       // setara untuk shader yang memakai kabut jarak sendiri (semak, sinar matahari)
        },

        presetFog() {
            const p = this.preset();
            return p && p.fogDensity ? new THREE.FogExp2(p.fogColor, p.fogDensity) : null;
        },

        set(mode, silent) {
            const m = mode === 'on' || mode === 'off' ? mode : 'auto';
            const was = this.mode;
            this.mode = m;
            if (m === 'auto' && was !== 'auto' && typeof scene !== 'undefined') scene.fog = this.presetFog();
            this.apply();
            if (!silent) this.refreshUI();
        },

        apply() {
            if (typeof scene === 'undefined') return;
            if (this.mode === 'on') {
                this.tune();
                if (scene.fog !== this.fog) scene.fog = this.fog;
            } else if (this.mode === 'off') {
                if (scene.fog) scene.fog = null;
            } else if (scene.fog === this.fog) {
                scene.fog = this.presetFog();
            }
        },

        // dipanggil tiap frame: ringan (hanya membandingkan referensi), menimpa kabut preset langit bila perlu
        update() {
            if (this.mode === 'auto' || typeof scene === 'undefined') return;
            const key = this.skyKey();
            if (key !== this._lastKey) { this._lastKey = key; if (this.mode === 'on') this.tune(); }
            if (this.mode === 'on') {
                if (scene.fog !== this.fog) { this.tune(); scene.fog = this.fog; }
            } else if (scene.fog) {
                scene.fog = null;
            }
        },

        serialize() { return { mode: this.mode }; },
        load(cfg) { this.set(cfg && cfg.mode, false); },

        // pilihan di toolbar: 'auto' ditampilkan sesuai keadaan preset langit
        refreshUI() {
            const sel = document.getElementById('select-map-fog');
            if (sel) sel.value = this.mode;
        }
    };

    window.PandoraMapFog = PandoraMapFog;

    function bindUI() {
        const sel = document.getElementById('select-map-fog');
        if (sel && !sel._bound) {
            sel._bound = true;
            sel.addEventListener('change', () => PandoraMapFog.set(sel.value));
        }
        const sky = document.getElementById('select-sky-preset');
        if (sky && !sky._fogBound) {
            sky._fogBound = true;
            // ganti preset langit: preset menyetel kabutnya sendiri dulu, lalu pilihan map menimpanya
            sky.addEventListener('change', () => setTimeout(() => PandoraMapFog.apply(), 0));
        }
        PandoraMapFog.refreshUI();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindUI);
    else bindUI();

    function tick() {
        PandoraMapFog.update();
        requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
})();
