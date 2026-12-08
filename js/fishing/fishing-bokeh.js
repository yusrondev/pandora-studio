/* Pandora Fishing — bokeh sorotan tangkapan: seluruh layar kabur, hanya ikan yang tajam.
   Dijalankan setelah frame selesai digambar (jalur render apa pun: post-fx, tone, biasa):
   1. salin layar ke tekstur,
   2. gambar siluet ikan saja ke topeng (layer khusus; lampu ikut layer itu supaya shader ikan sama persis,
      tanpa kompilasi ulang),
   3. kecilkan layar 1/4 tanpa ikan (ikan tidak ikut meluber jadi pendar di latar) lalu blur gaussian dua arah,
   4. gabungkan: piksel ikan dari layar asli, sisanya dari latar kabur yang sedikit diredupkan.
   Hanya hidup selama sorotan tangkapan (~beberapa detik). */
(function () {
    const LAYER = 12;
    const _size = new THREE.Vector2();
    const _pos = new THREE.Vector2();
    const _clear = new THREE.Color();

    const quadVS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

    const PandoraFishBokeh = {
        ok: true,
        frameTex: null, mask: null, a: null, b: null,
        w: 0, h: 0,
        lightSync: 0,

        makeQuad(fragmentShader, uniforms) {
            const material = new THREE.ShaderMaterial({ uniforms, vertexShader: quadVS, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false });
            const scene = new THREE.Scene();
            const mesh = new THREE.Mesh(new THREE.PlaneBufferGeometry(2, 2), material);
            mesh.frustumCulled = false;
            scene.add(mesh);
            return { scene, material };
        },

        build() {
            if (this.cam) return;
            this.cam = new THREE.Camera();
            // 1/4: latar tanpa ikan (warna dikali "bukan ikan", alfa = bobot) supaya ikan tidak ikut diblur ke sekitarnya
            this.prep = this.makeQuad(`uniform sampler2D tColor; uniform sampler2D tMask; uniform vec2 uTexel; varying vec2 vUv;
void main(){ vec4 s = vec4(0.);
 for (int i = 0; i < 4; i++) { vec2 o = vec2(float(i - (i / 2) * 2) - .5, float(i / 2) - .5) * uTexel * 2.;
  float w = 1. - texture2D(tMask, vUv + o).a; s += vec4(texture2D(tColor, vUv + o).rgb * w, w); }
 gl_FragColor = s * .25; }`, { tColor: { value: null }, tMask: { value: null }, uTexel: { value: new THREE.Vector2() } });
            // blur gaussian searah (dipakai mendatar lalu tegak), 13 ketukan
            this.blur = this.makeQuad(`uniform sampler2D tSrc; uniform vec2 uDir; varying vec2 vUv;
void main(){ vec4 s = vec4(0.); float tw = 0.;
 for (int i = -6; i <= 6; i++) { float f = float(i); float w = exp(-f*f/18.); s += texture2D(tSrc, vUv + uDir*f) * w; tw += w; }
 gl_FragColor = s / tw; }`, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } });
            // gabung ke layar: ikan tajam (tepi topeng dilembutkan 1 px), latar kabur + sedikit redup & vinyet
            this.comp = this.makeQuad(`uniform sampler2D tColor; uniform sampler2D tMask; uniform sampler2D tBlur; uniform vec2 uTexel; uniform float uAmt; varying vec2 vUv;
void main(){ vec3 sharp = texture2D(tColor, vUv).rgb;
 float m = texture2D(tMask, vUv).a * .4 + (texture2D(tMask, vUv + vec2(uTexel.x, 0.)).a + texture2D(tMask, vUv - vec2(uTexel.x, 0.)).a
  + texture2D(tMask, vUv + vec2(0., uTexel.y)).a + texture2D(tMask, vUv - vec2(0., uTexel.y)).a) * .15;
 vec4 b = texture2D(tBlur, vUv); vec3 bg = b.a > .002 ? b.rgb / b.a : sharp;
 vec2 d = vUv - .5; float vig = 1. - dot(d, d) * .55;
 bg = mix(vec3(dot(bg, vec3(.299, .587, .114))), bg, 1.1) * .9 * vig;
 gl_FragColor = vec4(mix(sharp, mix(sharp, bg, uAmt), 1. - m), 1.); }`,
            { tColor: { value: null }, tMask: { value: null }, tBlur: { value: null }, uTexel: { value: new THREE.Vector2() }, uAmt: { value: 0 } });
        },

        ensure(w, h) {
            if (this.frameTex && this.w === w && this.h === h) return;
            this.dispose();
            this.w = w; this.h = h;
            this.frameTex = new THREE.DataTexture(null, w, h, THREE.RGBFormat);
            this.frameTex.minFilter = this.frameTex.magFilter = THREE.LinearFilter;
            this.frameTex.generateMipmaps = false;
            // encoding sama dengan layar: shader ikan dipakai apa adanya, tanpa kompilasi ulang
            this.mask = new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, encoding: renderer.outputEncoding, stencilBuffer: false });
            const lw = Math.max(1, Math.round(w / 4)), lh = Math.max(1, Math.round(h / 4));
            const lo = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false };
            this.a = new THREE.WebGLRenderTarget(lw, lh, lo);
            this.b = new THREE.WebGLRenderTarget(lw, lh, lo);
        },

        dispose() {
            ['frameTex', 'mask', 'a', 'b'].forEach(k => { if (this[k]) { this[k].dispose(); this[k] = null; } });
        },

        // lampu scene ikut layer topeng (seperti air Terra Paint di layer 1): jumlah lampu sama = program shader sama
        syncLights() {
            if (this.lightSync++ % 60) return;
            scene.traverse(o => { if (o.isLight) o.layers.enable(LAYER); });
        },

        // Dipanggil render loop tepat setelah frame digambar ke layar
        renderPost() {
            const F = window.PandoraFishing;
            const cc = F && F.catchCam;
            const amt = cc ? cc.e || 0 : 0;
            if (!this.ok || amt <= 0.002) return;
            const fish = F.fishMesh;
            try {
                this.build();
                renderer.getDrawingBufferSize(_size);
                const w = Math.max(1, _size.x | 0), h = Math.max(1, _size.y | 0);
                this.ensure(w, h);
                renderer.setRenderTarget(null);
                renderer.copyFramebufferToTexture(_pos.set(0, 0), this.frameTex);

                // topeng siluet ikan
                const mask = camera.layers.mask, bg = scene.background, ac = renderer.autoClear, su = renderer.shadowMap.needsUpdate;
                const cA = renderer.getClearAlpha(); renderer.getClearColor(_clear);
                renderer.setRenderTarget(this.mask);
                renderer.setClearColor(0x000000, 0);
                renderer.clear(true, true, false);
                if (fish && fish.visible) {
                    fish.layers.enable(LAYER);
                    this.syncLights();
                    camera.layers.set(LAYER); scene.background = null; renderer.autoClear = false; renderer.shadowMap.needsUpdate = false;
                    try { renderer.render(scene, camera); }
                    finally { camera.layers.mask = mask; scene.background = bg; renderer.autoClear = ac; renderer.shadowMap.needsUpdate = su; }
                }
                renderer.setClearColor(_clear, cA);

                // latar 1/4 tanpa ikan, lalu blur dua kali dua arah (makin besar saat kamera makin dekat)
                const P = this.prep.material.uniforms;
                P.tColor.value = this.frameTex; P.tMask.value = this.mask.texture; P.uTexel.value.set(1 / w, 1 / h);
                renderer.setRenderTarget(this.a); renderer.render(this.prep.scene, this.cam);
                const B = this.blur.material.uniforms, lw = this.a.width, lh = this.a.height;
                const r = 0.6 + amt * 1.4;
                for (let it = 0; it < 2; it++) {
                    const s = r * (it ? 1.8 : 1);
                    B.tSrc.value = this.a.texture; B.uDir.value.set(s / lw, 0);
                    renderer.setRenderTarget(this.b); renderer.render(this.blur.scene, this.cam);
                    B.tSrc.value = this.b.texture; B.uDir.value.set(0, s / lh);
                    renderer.setRenderTarget(this.a); renderer.render(this.blur.scene, this.cam);
                }

                const C = this.comp.material.uniforms;
                C.tColor.value = this.frameTex; C.tMask.value = this.mask.texture; C.tBlur.value = this.a.texture;
                C.uTexel.value.set(1 / w, 1 / h); C.uAmt.value = amt;
                renderer.setRenderTarget(null);
                renderer.autoClear = false;
                try { renderer.render(this.comp.scene, this.cam); } finally { renderer.autoClear = ac; }
            } catch (e) {
                // GPU/perangkat tidak mendukung: kembali ke blur CSS lama
                console.warn('[FishBokeh] dimatikan:', e);
                this.ok = false;
                renderer.setRenderTarget(null);
            }
        }
    };
    window.PandoraFishBokeh = PandoraFishBokeh;
})();
