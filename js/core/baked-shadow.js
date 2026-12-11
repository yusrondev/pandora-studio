/* =========================================================
   BAYANGAN PANGGANG (Baked Shadow)
   Bayangan semua benda diam (tanah, tebing, pohon, batu, bangunan, tanaman) dihitung SEKALI lalu disimpan
   sebagai tekstur. Saat bermain (Play Demo maupun game hasil Generate) tekstur itu hanya dibaca: tidak ada
   lagi pass bayangan untuk benda statis, tidak ada pemanggangan ulang saat pemain berjalan, dan bayangan
   tampil di seluruh map tanpa pudar jarak.

   Isi tekstur: peta kedalaman dari arah matahari yang menutupi SELURUH map (RG = kedalaman 16 bit).
   Karena menyimpan jarak penghalang pertama di sepanjang tiap sinar matahari (bukan sekadar gelap/terang),
   tekstur yang sama benar untuk tanah, rumput, batang & tajuk pohon berlapis, dan karakter yang lewat.
   Dipanggang per petak dunia: tiap petak memaksa detail penuh (tanaman TerraPaint, LOD tanah, batch impor)
   di sekitarnya, lalu hasil semua petak digabung dengan nilai kedalaman terdekat.

   Jalur ke shader: lampu "pembawa" ber-intensitas 0 (indeks bayangan ke-2) membawa tekstur & matriksnya lewat
   uniform bayangan bawaan three.js, jadi semua material (bawaan maupun ShaderMaterial yang memanggil
   getShadow) ikut tanpa disentuh satu per satu. Peta bayangan realtime matahari tetap ada, tetapi saat
   bake aktif isinya hanya karakter & benda bergerak (beberapa draw call).

   Kapan dipanggang:
     - Studio, saat map disimpan: hasilnya ikut tersimpan di JSON map (bakedShadow) dan terbawa ke build.
     - Play Demo: memakai hasil simpanan bila isi scene sama persis; bila map sudah diubah, dipanggang sekali di
       balik layar loading lalu disimpan di memori (Play Demo berikutnya tidak menghitung lagi).
     - Game rilis: hanya memuat hasil simpanan. Map lama tanpa data bake dipanggang sekali saat stage dimuat.
   ========================================================= */
(function () {
    const FORMAT_VERSION = 3;
    const MAX_TEXELS = 2048;          // sisi tekstur maksimum (2048^2 RGBA = 16 MB VRAM)
    const TARGET_TEXEL = 0.1;         // ukuran texel ideal di ruang matahari (m); map besar memakai texel lebih kasar
    const QUANT_STEP = 0.02;          // ketelitian kedalaman yang disimpan (m)
    const TILE_WORLD = 32;            // petak pemanggangan (m): detail penuh dipaksa di sekitar tiap petak
    const SUN_TOLERANCE = Math.cos(THREE.MathUtils.degToRad(0.75)); // arah matahari berubah > 0,75 derajat: bake tidak cocok

    // ---------------------------------------------------------
    // 1. Shader: getShadow membaca tekstur panggang
    // ---------------------------------------------------------
    const HELPERS = `
	#if NUM_DIR_LIGHT_SHADOWS > 1
	float pandoraBakedD( vec4 t ) { return dot( t.rg, vec2( 65280.0 / 65536.0, 255.0 / 65536.0 ) ); }
	vec3 pandoraBakedRow( sampler2D bakedMap, vec2 uv, vec2 inv, float z ) {
		return vec3(
			step( z, pandoraBakedD( texture2D( bakedMap, uv ) ) ),
			step( z, pandoraBakedD( texture2D( bakedMap, uv + vec2( inv.x, 0.0 ) ) ) ),
			step( z, pandoraBakedD( texture2D( bakedMap, uv + vec2( inv.x * 2.0, 0.0 ) ) ) ) );
	}
	// Kedalaman yang dikemas tidak boleh difilter GPU: 3x3 texel dibaca NEAREST, dibandingkan satu per satu, lalu
	// dicampur dengan bobot tenda (rata-rata dua PCF bilinear bergeser setengah texel: tepi lembut, tanpa tangga)
	float pandoraBakedShadow( sampler2D bakedMap, vec2 size, float bias, vec4 c ) {
		vec3 p = c.xyz / c.w;
		if ( p.x <= 0.0 || p.x >= 1.0 || p.y <= 0.0 || p.y >= 1.0 || p.z >= 1.0 ) return 1.0;
		float z = p.z - bias;
		vec2 f = p.xy * size - 1.0;
		vec2 i = floor( f );
		vec2 a = f - i;
		vec2 inv = 1.0 / size;
		vec2 uv = ( i + 0.5 ) * inv;
		vec3 wx = vec3( 1.0 - a.x, 1.0, a.x ) * 0.5;
		vec3 wy = vec3( 1.0 - a.y, 1.0, a.y ) * 0.5;
		return dot( pandoraBakedRow( bakedMap, uv, inv, z ), wx ) * wy.x
			+ dot( pandoraBakedRow( bakedMap, uv + vec2( 0.0, inv.y ), inv, z ), wx ) * wy.y
			+ dot( pandoraBakedRow( bakedMap, uv + vec2( 0.0, inv.y * 2.0 ), inv, z ), wx ) * wy.z;
	}
	// Peta realtime saat bake aktif hanya berisi karakter: 5 sampel cukup (bukan 17), dengan pudar jarak yang sama
	float pandoraDynamicShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
		shadowCoord.xyz /= shadowCoord.w;
		shadowCoord.z += shadowBias;
		if ( shadowCoord.x < 0.0 || shadowCoord.x > 1.0 || shadowCoord.y < 0.0 || shadowCoord.y > 1.0 || shadowCoord.z > 1.0 ) return 1.0;
		float shF;
		if ( uShFade.w > 0.0 ) shF = 1.0 - smoothstep( uShFade.z, uShFade.w, length( shadowCoord.xy - uShFade.xy ) );
		else { vec2 shE = min( shadowCoord.xy, 1.0 - shadowCoord.xy ); shF = smoothstep( 0.0, 0.14, min( shE.x, shE.y ) ); }
		if ( shF <= 0.0 ) return 1.0;
		vec2 o = vec2( max( shadowRadius, 1.0 ) * 0.75 ) / shadowMapSize;
		float s = ( texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z ) * 2.0
			+ texture2DCompare( shadowMap, shadowCoord.xy + vec2( -o.x, -o.y ), shadowCoord.z )
			+ texture2DCompare( shadowMap, shadowCoord.xy + vec2( o.x, -o.y ), shadowCoord.z )
			+ texture2DCompare( shadowMap, shadowCoord.xy + vec2( -o.x, o.y ), shadowCoord.z )
			+ texture2DCompare( shadowMap, shadowCoord.xy + vec2( o.x, o.y ), shadowCoord.z ) ) * ( 1.0 / 6.0 );
		return mix( 1.0, s, shF );
	}
	#endif
	`;
    const SIGNATURE = 'float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowBias, float shadowRadius, vec4 shadowCoord ) {';
    const EARLY = `
		#if NUM_DIR_LIGHT_SHADOWS > 1
		// Lampu pembawa (radius negatif) tidak menerangi apa pun: panggilannya sendiri tidak perlu menghitung
		if ( shadowRadius < 0.0 ) return 1.0;
		if ( directionalLightShadows[ 1 ].shadowBias > 0.0 ) {
			float pBaked = pandoraBakedShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowBias, vDirectionalShadowCoord[ 1 ] );
			if ( pBaked < 0.004 ) return 0.0;
			return pBaked * pandoraDynamicShadow( shadowMap, shadowMapSize, shadowBias, shadowRadius, shadowCoord );
		}
		#endif`;
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
    if (chunk.indexOf(SIGNATURE) < 0 || chunk.indexOf('uniform vec4 uShFade') < 0) {
        console.warn('[BakedShadow] shadowmap_pars_fragment tidak dikenali; bayangan panggang dimatikan');
    } else {
        THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replace(SIGNATURE, HELPERS + SIGNATURE + EARLY);
    }

    // ---------------------------------------------------------
    // 2. Lampu pembawa
    // ---------------------------------------------------------
    const emptyTexture = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat);
    emptyTexture.needsUpdate = true;
    const holder = new THREE.DirectionalLight(0xffffff, 0);
    holder.name = 'PandoraBakedShadowHolder';
    holder.castShadow = true;
    holder.shadow.autoUpdate = false;   // three.js tidak pernah menggambar peta ini
    holder.shadow.needsUpdate = false;
    holder.shadow.radius = -1;          // penanda untuk getShadow (lihat EARLY)
    holder.shadow.bias = 0;             // 0 = bake tidak aktif; > 0 = bias kedalaman peta panggang (ternormalisasi)
    holder.shadow.normalBias = 0.1;
    holder.shadow.mapSize.set(1, 1);
    holder.shadow.map = { texture: emptyTexture, dispose() {} };
    holder.position.set(0, 1, 0);
    // Harus sesudah sunLight di scene: urutan lampu menentukan indeks bayangan (matahari 0, pembawa 1)
    scene.add(holder);

    // ---------------------------------------------------------
    // 3. Utilitas
    // ---------------------------------------------------------
    const nextFrame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));

    function hashString(str) {
        let h1 = 0x811c9dc5, h2 = 0x01000193 ^ str.length;
        for (let i = 0; i < str.length; i++) {
            const c = str.charCodeAt(i);
            h1 = Math.imul(h1 ^ c, 16777619);
            h2 = Math.imul(h2 ^ c, 2246822519);
        }
        return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + str.length.toString(36);
    }

    function toBase64(u8) {
        let s = '';
        for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
        return btoa(s);
    }
    function fromBase64(b64) {
        const s = atob(b64), u8 = new Uint8Array(s.length);
        for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
        return u8;
    }
    // Kodek: kedalaman 16 bit dibulatkan ke langkah ~2 cm, diganti selisihnya dengan texel kiri (awal baris: texel
    // bawah) dalam bentuk zigzag, lalu disusun per bidang byte (byte tinggi semua texel dulu) sebelum zlib.
    // Area tanpa penghalang & lereng tanah jadi deretan angka kecil yang terkompres sangat baik.
    function quantShift(depthRange) {
        return Math.max(0, Math.min(6, Math.floor(Math.log2(QUANT_STEP / (depthRange / 65536)))));
    }
    function encodeDepth(depth, nx, q) {
        const N = depth.length;
        const out = new Uint8Array(N * 2);
        let prevRow = 0, prev = 0;
        for (let i = 0; i < N; i++) {
            const v = depth[i] >> q;
            if (i % nx === 0) { prev = prevRow; prevRow = v; }
            let d = (v - prev) & 0xFFFF;
            if (d >= 32768) d -= 65536;
            const z = d >= 0 ? d * 2 : -d * 2 - 1;
            out[i] = z >> 8;
            out[N + i] = z & 255;
            prev = v;
        }
        return out;
    }
    // Hasil: RGBA, kedalaman di RG (BA kosong)
    function decodeDepth(buf, nx, ny, q) {
        const N = nx * ny;
        const px = new Uint8Array(N * 4);
        const far = 0xFFFF >> q;
        let prevRow = 0, prev = 0;
        for (let i = 0; i < N; i++) {
            if (i % nx === 0) prev = prevRow;
            const z = (buf[i] << 8) | buf[N + i];
            const d = (z & 1) ? -((z + 1) >> 1) : (z >> 1);
            const v = (prev + d) & 0xFFFF;
            if (i % nx === 0) prevRow = v;
            prev = v;
            const h = v >= far ? 0xFFFF : v << q;
            px[i * 4] = h >> 8;
            px[i * 4 + 1] = h & 255;
        }
        return px;
    }
    // Kompres/urai di Web Worker milik fflate (thread lain) bila bisa; cadangannya versi sinkron
    function zlibAsync(data) {
        return new Promise((resolve, reject) => {
            if (typeof fflate === 'undefined') { reject(new Error('fflate tidak tersedia')); return; }
            try { fflate.zlib(data, { level: 9 }, (err, out) => err ? resolve(fflate.zlibSync(data, { level: 9 })) : resolve(out)); }
            catch (e) { resolve(fflate.zlibSync(data, { level: 9 })); }
        });
    }
    function unzlibAsync(data) {
        return new Promise((resolve, reject) => {
            if (typeof fflate === 'undefined') { reject(new Error('fflate tidak tersedia')); return; }
            try { fflate.unzlib(data, (err, out) => err ? resolve(fflate.unzlibSync(data)) : resolve(out)); }
            catch (e) { resolve(fflate.unzlibSync(data)); }
        });
    }

    // Bagian map yang menentukan bentuk bayangan statis (rumput, musuh, item, sinematik, kabut, cuaca tidak)
    const SIG_ENV_KEYS = ['canvasSize', 'sunAzimuth', 'sunElevation', 'skyPreset', 'rockTheme'];
    const SIG_KEYS = ['terra', 'trees', 'rockMoss', 'plateaus', 'dirt', 'roads', 'rocks', 'flowers', 'ferns', 'bushes', 'importedObjects', 'water', 'portals'];
    function signatureOf(mapData) {
        if (!mapData) return '';
        const env = mapData.environment || {};
        const parts = { env: SIG_ENV_KEYS.map(k => env[k]), h: mapData.terrain ? mapData.terrain.heights : null };
        SIG_KEYS.forEach((k) => { parts[k] = mapData[k] === undefined ? null : mapData[k]; });
        return 'v' + FORMAT_VERSION + ':' + hashString(JSON.stringify(parts));
    }

    // ---------------------------------------------------------
    // 4. Pemilahan benda diam / bergerak
    // ---------------------------------------------------------
    const staticGroups = () => [
        typeof rocksGroup !== 'undefined' ? rocksGroup : null,
        typeof treeBarkGroup !== 'undefined' ? treeBarkGroup : null,
        typeof treeLeafGroup !== 'undefined' ? treeLeafGroup : null,
        typeof grassChunksGroup !== 'undefined' ? grassChunksGroup : null,
        typeof ground !== 'undefined' ? ground : null,
        window.PandoraTerrainChunks ? PandoraTerrainChunks.group : null,
        typeof PandoraPlateaus !== 'undefined' ? PandoraPlateaus.group : null
    ];

    // Wadah objek GLB impor: isinya dipilah per objek (lihat movingPartsOf), bukan sebagai satu kesatuan
    function importedContainers() {
        const out = [];
        if (window.glbImporterInstance && glbImporterInstance.containerGroup) out.push(glbImporterInstance.containerGroup);
        if (window.PandoraImportedObjects && PandoraImportedObjects.group) out.push(PandoraImportedObjects.group);
        return out;
    }

    // Bagian GLB impor yang benar-benar bergerak. Animasi yang hanya mengubah warna/material, atau track yang
    // nilainya tetap, tidak mengubah bentuk bayangan: objeknya tetap dipanggang. Mesh ber-skin = seluruh objek.
    // Bagian yang hanya "berkedip" (skala ~0 <-> satu ukuran tetap, mis. lampu lalu lintas) tidak diberi bayangan
    // sama sekali: cahaya/sinyal tidak perlu membayangi, dan tidak menambah draw call bayangan tiap frame.
    const SHAPE_TRACK = /^(position|quaternion|scale|morphTargetInfluences)$/;
    const TINY_PART = 0.3; // diagonal kotak (m): bagian bergerak sekecil ini ikut dipanggang diam
    function trackMoves(track) {
        const v = track.values, vs = track.getValueSize ? track.getValueSize() : 1;
        for (let i = vs; i < v.length; i++) if (Math.abs(v[i] - v[i % vs]) > 1e-5) return true;
        return false;
    }
    function isBlinkScale(track) {
        const v = track.values, vs = track.getValueSize ? track.getValueSize() : 3;
        let on = null;
        for (let k = 0; k < v.length; k += vs) {
            let zero = true;
            for (let c = 0; c < vs; c++) if (Math.abs(v[k + c]) > 0.01) zero = false;
            if (zero) continue;
            if (!on) { on = v.slice(k, k + vs); continue; }
            for (let c = 0; c < vs; c++) if (Math.abs(v[k + c] - on[c]) > 1e-3) return false;
        }
        return true;
    }
    function movingPartsOf(item) {
        const anims = item.gltfAnimations || [];
        const key = (item.model ? item.model.uuid : '') + ':' + anims.length + ':' + !!item.mixer + ':' + !!item.isDraggable;
        if (item._shadowParts && item._shadowParts.key === key) return item._shadowParts;
        let skinned = false;
        item.root.traverse((o) => { if (o.isSkinnedMesh) skinned = true; });
        let parts = [], blink = [];
        if (skinned || item.isDraggable) parts = [item.root];
        else if (item.mixer && item.model) {
            const moving = new Set(), blinking = new Set();
            anims.forEach(clip => clip.tracks.forEach((track) => {
                const pb = THREE.PropertyBinding.parseTrackName(track.name);
                if (!SHAPE_TRACK.test(pb.propertyName) || !trackMoves(track)) return;
                const node = THREE.PropertyBinding.findNode(item.model, pb.nodeName);
                if (!node) return;
                if (pb.propertyName === 'scale' && isBlinkScale(track)) blinking.add(node);
                else moving.add(node);
            }));
            moving.forEach(n => blinking.delete(n));
            const top = set => [...set].filter((n) => { for (let q = n.parent; q; q = q.parent) if (moving.has(q) || blinking.has(q)) return false; return true; });
            parts = top(moving);
            blink = top(blinking);
            // Ukuran diukur pada skala nominal 1 supaya tidak bergantung pada keadaan animasi saat ini
            item.root.updateMatrixWorld(true);
            const box = new THREE.Box3(), size = new THREE.Vector3();
            const sizeOf = (n) => {
                const sc = n.scale.clone();
                n.scale.set(1, 1, 1);
                n.updateMatrixWorld(true);
                const d = box.setFromObject(n).getSize(size).length();
                n.scale.copy(sc);
                n.updateMatrixWorld(true);
                return d;
            };
            parts = parts.filter(n => sizeOf(n) > TINY_PART);
        }
        item._shadowParts = { key, parts, blink };
        return item._shadowParts;
    }
    function importedItems() {
        return Array.isArray(window.importedObjectsList) ? window.importedObjectsList.filter(item => item && item.root) : [];
    }

    // Akar benda bergerak yang dikenal (boleh bersarang di dalam grup statis)
    function knownDynamicRoots() {
        const out = [];
        const pc = window.wolfCharacter;
        if (pc && pc.root) out.push(pc.root);
        if (typeof spawnedFoxesList !== 'undefined' && Array.isArray(spawnedFoxesList)) {
            spawnedFoxesList.forEach((fox) => {
                if (!fox) return;
                const root = fox.root || (fox.model && fox.model.root);
                if (root) out.push(root);
            });
        }
        // Bagian GLB yang dianimasikan bergerak sendiri: bayangannya tetap realtime
        importedItems().forEach(item => movingPartsOf(item).parts.forEach(o => out.push(o)));
        return out;
    }

    const PandoraBakedShadow = {
        holder,
        active: false,      // tekstur bake terpasang untuk sesi bermain ini
        suspended: false,   // arah matahari berubah (mis. sinematik): sementara kembali ke bayangan realtime penuh
        baking: false,
        stageRecord: null,  // data bake dari JSON stage yang sedang dibuka
        cache: new Map(),   // Studio: tanda tangan scene -> data bake (Play Demo berikutnya tidak menghitung lagi)
        texture: null,
        matrix: holder.shadow.matrix,
        info: null,
        lastBakeMs: 0,
        _cls: new WeakMap(),
        _dynRoot: new THREE.Object3D(),
        _dynAt: -1e9,

        isActive() {
            return this.active && !this.suspended;
        },

        markDynamic(object) {
            if (object && object.userData) object.userData.dynamicShadow = true;
        },

        // ---------- pemilahan ----------
        classify(object, now) {
            if (object === holder || object.isLight || object.isCamera) return false;
            if (object.userData && object.userData.dynamicShadow) return true;
            const cached = this._cls.get(object);
            if (cached && cached.n === object.children.length && now - cached.t < 2000) return cached.v;
            let dynamic = false;
            object.traverse((o) => {
                if (!dynamic && (o.isSkinnedMesh || (o.userData && o.userData.dynamicShadow))) dynamic = true;
            });
            this._cls.set(object, { v: dynamic, n: object.children.length, t: now });
            return dynamic;
        },

        // Akar-akar benda bergerak, tanpa yang bersarang di akar lain
        dynamicRoots() {
            const now = performance.now();
            const statics = new Set(staticGroups().concat(importedContainers()).filter(Boolean));
            const roots = [];
            const children = scene.children;
            for (let i = 0; i < children.length; i++) {
                const ch = children[i];
                if (statics.has(ch)) continue;
                if (this.classify(ch, now)) roots.push(ch);
            }
            const inRoots = (o) => { for (let p = o; p; p = p.parent) if (roots.indexOf(p) >= 0) return true; return false; };
            knownDynamicRoots().forEach((r) => { if (r.parent && !inRoots(r)) roots.push(r); });
            return roots;
        },

        // Pass realtime mulai dari akar-akar ini (bukan dari scene), jadi induk yang disembunyikan harus dicek sendiri
        shownRoots() {
            return this.dynamicRoots().filter((r) => { for (let p = r; p; p = p.parent) if (!p.visible) return false; return true; });
        },

        // Scene pengganti untuk pass bayangan realtime: hanya berisi benda bergerak (anak-anaknya tetap milik scene)
        dynamicScene() {
            const now = performance.now();
            if (now - this._dynAt > 500) {
                this._dynAt = now;
                this._dynRoot.children = this.shownRoots();
            }
            return this._dynRoot;
        },

        // ---------- penerapan ----------
        sunDirection() {
            return typeof getSunDirection === 'function' ? getSunDirection(new THREE.Vector3()) : new THREE.Vector3(0, 1, 0);
        },

        // Dipanggil render loop tiap frame saat bermain: matahari bergeser = bake tidak berlaku sementara
        checkSun() {
            if (!this.active || !this.info) return;
            const s = this.info.sun, d = this.sunDirection();
            const off = d.x * s[0] + d.y * s[1] + d.z * s[2] < SUN_TOLERANCE;
            if (off === this.suspended) return;
            this.suspended = off;
            holder.shadow.bias = off ? 0 : this.info.bias;
            if (typeof ShadowCache !== 'undefined') ShadowCache.lightX = NaN;
            renderer.shadowMap.needsUpdate = true;
        },

        enable() {
            if (!this.texture || !this.info) return false;
            this.active = true;
            this.suspended = false;
            this._dynAt = -1e9;
            holder.shadow.bias = this.info.bias;
            this.checkSun();
            renderer.shadowMap.needsUpdate = true;
            return true;
        },

        disable() {
            this.active = false;
            this.suspended = false;
            holder.shadow.bias = 0;
            this._dynRoot.children = [];
            if (typeof ShadowCache !== 'undefined') ShadowCache.lightX = NaN;
            renderer.shadowMap.needsUpdate = true;
        },

        // JSON stage baru diterapkan ke scene (Studio maupun build): bake lama tidak berlaku lagi
        setStageRecord(record) {
            this.disable();
            this.stageRecord = record && record.v === FORMAT_VERSION && record.data ? record : null;
        },

        // Tekstur dari data simpanan (urai zlib di worker) lalu dipasang ke lampu pembawa
        async load(record) {
            const t0 = performance.now();
            const raw = await unzlibAsync(fromBase64(record.data));
            const { nx, ny } = record;
            if (raw.length !== nx * ny * 2) throw new Error('Ukuran data bake tidak cocok');
            this.install(decodeDepth(raw, nx, ny, record.q || 0), record);
            this.lastLoadMs = performance.now() - t0;
        },

        install(pixels, record) {
            const { nx, ny } = record;
            if (this.texture) this.texture.dispose();
            const tex = new THREE.DataTexture(pixels, nx, ny, THREE.RGBAFormat, THREE.UnsignedByteType);
            tex.minFilter = THREE.NearestFilter;
            tex.magFilter = THREE.NearestFilter;
            tex.generateMipmaps = false;
            tex.flipY = false;
            tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
            tex.name = 'PandoraBakedShadow';
            tex.needsUpdate = true;
            // Setelah terkirim ke GPU salinan RAM tidak diperlukan lagi
            tex.onUpdate = () => { tex.image.data = null; };
            this.texture = tex;
            holder.shadow.map.texture = tex;
            holder.shadow.mapSize.set(nx, ny);
            holder.shadow.normalBias = record.nb;
            holder.shadow.matrix.fromArray(record.m); // dunia -> (u, v, kedalaman) peta matahari panggang
            this.info = { sun: record.sun, bias: record.bias, nx, ny, texel: record.texel, size: record.size, sig: record.sig || '' };
        },

        // ---------- alur bermain ----------
        // Dipanggil prepareStage di balik layar loading (Play Demo, pindah stage, build, multiplayer)
        async prepareForPlay(onProgress) {
            try {
                let record = null;
                if (window.PANDORA_RUNTIME) {
                    record = this.stageRecord;
                } else {
                    const sig = this.currentSignature();
                    if (this.stageRecord && this.stageRecord.sig === sig) record = this.stageRecord;
                    else if (sig && this.cache.has(sig)) record = this.cache.get(sig);
                    if (!record) {
                        record = await this.bake(onProgress);
                        if (record && sig) { record.sig = sig; this.cache.set(sig, record); }
                    }
                }
                if (!record && window.PANDORA_RUNTIME) {
                    // Stage lama tanpa data bake: dipanggang sekali di sini, tidak lagi selama stage ini dimainkan
                    console.warn('[BakedShadow] Stage belum punya bayangan panggang; dipanggang saat loading. Simpan ulang stage di Studio.');
                    record = await this.bake(onProgress);
                    if (record) this.stageRecord = record;
                }
                if (!record) return false;
                if (this.loadedRecord !== record) {
                    await this.load(record);
                    this.loadedRecord = record;
                }
                return this.enable();
            } catch (err) {
                console.warn('[BakedShadow] Bayangan panggang gagal, memakai bayangan realtime:', err);
                this.disable();
                return false;
            }
        },

        // Studio: tanda tangan isi scene sekarang (sama dengan yang dihitung saat simpan)
        currentSignature() {
            if (typeof serializeMapData !== 'function') return '';
            // Sinematik tidak memengaruhi bayangan, dan menyerialnya punya efek samping (menyimpan keadaan scene aktif)
            const cm = typeof CinematicManager !== 'undefined' ? CinematicManager : null;
            const scenes = cm ? cm.scenes : null;
            if (cm) cm.scenes = [];
            try {
                return signatureOf(serializeMapData('', null));
            } catch (err) {
                console.warn('[BakedShadow] Tanda tangan scene gagal:', err);
                return '';
            } finally {
                if (cm) cm.scenes = scenes;
            }
        },

        // Studio, saat map disimpan: data bake ikut tersimpan di JSON map
        async bakeForSave(mapData, onProgress) {
            const sig = signatureOf(mapData);
            let record = null;
            if (this.stageRecord && this.stageRecord.sig === sig) record = this.stageRecord;
            else if (this.cache.has(sig)) record = this.cache.get(sig);
            else {
                record = await this.bake(onProgress);
                if (!record) return null;
                record.sig = sig;
                this.cache.set(sig, record);
            }
            this.stageRecord = record;
            return record;
        },

        // ---------------------------------------------------------
        // 5. Pemanggangan (GPU)
        // ---------------------------------------------------------
        async bake(onProgress) {
            if (this.baking) return null;
            if (typeof fflate === 'undefined') { console.warn('[BakedShadow] fflate tidak tersedia, bake dibatalkan'); return null; }
            const t0 = performance.now();
            this.baking = true;
            const restore = [];
            try {
                this.prepareSceneForBake(restore);
                const plan = this.planBake();
                const depth = await this.runBake(plan, onProgress);
                const D = plan.far - plan.near;
                const q = quantShift(D);
                const packed = await zlibAsync(encodeDepth(depth, plan.nx, q));
                this.lastBakeMs = performance.now() - t0;
                console.info(`[BakedShadow] ${plan.nx}x${plan.ny} texel ${plan.texel.toFixed(3)} m, ${plan.passes.length} pass, ${(this.lastBakeMs / 1000).toFixed(2)} s, ${(packed.length / 1024).toFixed(0)} KB`);
                return {
                    v: FORMAT_VERSION, nx: plan.nx, ny: plan.ny, q, texel: +plan.texel.toFixed(5), size: plan.size,
                    m: plan.matrix.elements.map(v => +v.toPrecision(10)),
                    // Bias: langkah kuantisasi + setengah texel; normal bias 1,5 texel cukup untuk lereng mana pun
                    bias: +((QUANT_STEP + plan.texel * 0.5) / D).toPrecision(6),
                    nb: +(plan.texel * 1.5).toFixed(4),
                    sun: plan.sun.toArray().map(v => +v.toFixed(6)),
                    data: toBase64(packed)
                };
            } catch (err) {
                console.warn('[BakedShadow] Bake gagal:', err);
                return null;
            } finally {
                for (let i = restore.length - 1; i >= 0; i--) { try { restore[i](); } catch (e) { console.warn('[BakedShadow] restore', e); } }
                this.baking = false;
                renderer.shadowMap.needsUpdate = true;
                if (typeof ShadowCache !== 'undefined') ShadowCache.lightX = NaN;
            }
        },

        // Semua LOD/streaming/culling yang bergantung kamera dipaksa ke detail penuh selama bake
        prepareSceneForBake(restore) {
            // Benda bergerak tidak ikut dipanggang
            const flags = [];
            const noCast = root => root.traverse((o) => {
                if (o.isMesh || o.isLine || o.isPoints) { flags.push([o, o.castShadow]); o.castShadow = false; }
            });
            this.dynamicRoots().forEach(noCast);
            importedItems().forEach(item => movingPartsOf(item).blink.forEach(noCast));
            restore.push(() => flags.forEach(([o, v]) => { o.castShadow = v; }));

            // Tajuk pohon (game rilis memangkas daun & bayangan pohon jauh tiap frame)
            if (typeof treeLeafGroup !== 'undefined') {
                const leaves = treeLeafGroup.children.map(m => [m, m.count, m.castShadow]);
                restore.push(() => leaves.forEach(([m, c, s]) => { m.count = c; m.castShadow = s; }));
            }
            const chunks = window.PandoraTerrainChunks;
            if (chunks && chunks.enabled) {
                chunks.update(camera);
                restore.push(() => chunks.chunks.forEach((ch) => { ch.level = -1; }));
            }
            const batcher = window.PandoraImportBatcher;
            if (batcher && batcher.files) restore.push(() => batcher.files.forEach((entry) => { entry.camPos = null; }));

            // TerraPaint: tanaman dibangun per petak (lihat runBake), bayangan tanaman selalu ikut
            if (window.TerraPaint && TerraPaint.ready) {
                TerraPaint.bakeMode = true;
                restore.push(() => {
                    TerraPaint.bakeMode = false;
                    TerraPaint.focusOverride = null;
                    TerraPaint.rebuildAllPlants(false);
                });
            }

            // Kamera bayangan matahari dipinjam per petak
            const sc = sunLight.shadow.camera;
            const saved = {
                l: sc.left, r: sc.right, t: sc.top, b: sc.bottom, n: sc.near, f: sc.far,
                size: sunLight.shadow.mapSize.clone(), pos: sunLight.position.clone(), tgt: sunLight.target.position.clone(),
                auto: renderer.shadowMap.autoUpdate
            };
            restore.push(() => {
                Object.assign(sc, { left: saved.l, right: saved.r, top: saved.t, bottom: saved.b, near: saved.n, far: saved.f });
                sc.updateProjectionMatrix();
                if (!sunLight.shadow.mapSize.equals(saved.size)) {
                    sunLight.shadow.mapSize.copy(saved.size);
                    if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
                }
                sunLight.position.copy(saved.pos);
                sunLight.target.position.copy(saved.tgt);
                sunLight.updateMatrixWorld();
                sunLight.target.updateMatrixWorld();
                renderer.shadowMap.autoUpdate = saved.auto;
            });
            renderer.shadowMap.autoUpdate = false;
        },

        // Dipanggil sebelum tiap petak: render loop tetap berjalan di sela petak (UI tidak beku) dan bisa
        // mengembalikan LOD ke jarak kamera
        forceFullDetail() {
            if (typeof treeLeafGroup !== 'undefined') {
                treeLeafGroup.children.forEach((m) => { if (m.userData.fullCount) m.count = m.userData.fullCount; m.castShadow = true; });
            }
            const chunks = window.PandoraTerrainChunks;
            if (chunks && chunks.enabled) chunks.chunks.forEach((ch) => { ch.mesh.geometry = chunks.geometryFor(ch, 0); });
            const batcher = window.PandoraImportBatcher;
            if (batcher && batcher.files) {
                const everywhere = { distanceTo: () => 0 };
                batcher.files.forEach((entry) => { if (entry.items) batcher.assign(entry, everywhere, null); });
            }
        },

        // Satu kamera ortografis matahari untuk seluruh map (matriks inilah yang disimpan); pemanggangan dibagi
        // per petak dunia, tiap petak digambar ke potongan-potongan grid texel yang sama
        planBake() {
            const S = typeof groundSize !== 'undefined' ? groundSize : 80;
            const [y0, y1] = this.heightRange();
            const sun = this.sunDirection();
            if (sun.y < 0.02) sun.y = 0.02; // matahari di cakrawala: bayangan tak terhingga panjang
            sun.normalize();
            const center = new THREE.Vector3(0, (y0 + y1) / 2, 0);
            const pos = center.clone().addScaledVector(sun, Math.hypot(S, S, y1 - y0) + 50);
            const view = new THREE.OrthographicCamera();
            view.position.copy(pos);
            view.lookAt(center);
            view.updateMatrixWorld();
            const inv = view.matrixWorldInverse;
            const corner = new THREE.Vector3();
            const boxRect = (xA, xB, zA, zB) => {
                const r = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
                for (let k = 0; k < 8; k++) {
                    corner.set(k & 1 ? xB : xA, k & 2 ? y1 : y0, k & 4 ? zB : zA).applyMatrix4(inv);
                    r.minX = Math.min(r.minX, corner.x); r.maxX = Math.max(r.maxX, corner.x);
                    r.minY = Math.min(r.minY, corner.y); r.maxY = Math.max(r.maxY, corner.y);
                    r.minZ = Math.min(r.minZ, corner.z); r.maxZ = Math.max(r.maxZ, corner.z);
                }
                return r;
            };
            const all = boxRect(-S / 2, S / 2, -S / 2, S / 2);
            const texel = Math.max(TARGET_TEXEL, (all.maxX - all.minX) / (MAX_TEXELS - 2), (all.maxY - all.minY) / (MAX_TEXELS - 2));
            const nx = Math.min(MAX_TEXELS, Math.ceil((all.maxX - all.minX) / texel) + 2);
            const ny = Math.min(MAX_TEXELS, Math.ceil((all.maxY - all.minY) / texel) + 2);
            const left = all.minX - texel, bottom = all.minY - texel;
            const near = -all.maxZ - 1, far = -all.minZ + 1;
            const proj = new THREE.OrthographicCamera(left, left + nx * texel, bottom + ny * texel, bottom, near, far);
            proj.updateProjectionMatrix();
            const matrix = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
                .multiply(proj.projectionMatrix).multiply(inv);

            // Petak dunia -> persegi texel yang dilalui sinar di atas petak itu
            const tilesN = Math.max(1, Math.ceil(S / TILE_WORLD)), tw = S / tilesN;
            const tiles = [];
            let maxW = 1, maxH = 1;
            for (let gz = 0; gz < tilesN; gz++) for (let gx = 0; gx < tilesN; gx++) {
                const xA = -S / 2 + gx * tw, zA = -S / 2 + gz * tw;
                const r = boxRect(xA, xA + tw, zA, zA + tw);
                const ix0 = Math.max(0, Math.floor((r.minX - left) / texel) - 1), ix1 = Math.min(nx, Math.ceil((r.maxX - left) / texel) + 1);
                const iy0 = Math.max(0, Math.floor((r.minY - bottom) / texel) - 1), iy1 = Math.min(ny, Math.ceil((r.maxY - bottom) / texel) + 1);
                tiles.push({ cx: xA + tw / 2, cz: zA + tw / 2, ix0, ix1, iy0, iy1 });
                maxW = Math.max(maxW, ix1 - ix0); maxH = Math.max(maxH, iy1 - iy0);
            }
            const maxTex = Math.min(4096, renderer.capabilities.maxTextureSize || 4096);
            const limit = (typeof PANDORA_IS_PHONE !== 'undefined' && PANDORA_IS_PHONE) ? Math.min(2048, maxTex) : maxTex;
            const CW = Math.min(limit, maxW), CH = Math.min(limit, maxH);
            const passes = [];
            tiles.forEach((t, ti) => {
                for (let iy = t.iy0; iy < t.iy1; iy += CH) for (let ix = t.ix0; ix < t.ix1; ix += CW) passes.push({ tile: ti, ix, iy });
            });
            return { size: S, y0, y1, sun, center, pos, texel, nx, ny, left, bottom, near, far, matrix, tiles, passes, CW, CH };
        },

        // Rentang tinggi scene: dasar tanah terendah sampai puncak benda tertinggi (instans ikut dihitung)
        heightRange() {
            let lo = Infinity, hi = -Infinity;
            const pos = typeof groundGeo !== 'undefined' ? groundGeo.attributes.position : null;
            if (pos) for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); if (y < lo) lo = y; if (y > hi) hi = y; }
            if (!isFinite(lo)) { lo = 0; hi = 0; }
            const terrainTop = hi;
            const box = new THREE.Box3(), m = new THREE.Matrix4(), v = new THREE.Vector3();
            const visit = (o) => {
                if (!o.visible) return;
                if ((o.isMesh) && o.castShadow && o.geometry) {
                    const g = o.geometry;
                    if (o.isInstancedMesh) {
                        if (!g.boundingSphere) g.computeBoundingSphere();
                        const r = g.boundingSphere ? g.boundingSphere.radius + Math.abs(g.boundingSphere.center.y) : 1;
                        const n = Math.min(o.count, 20000);
                        for (let i = 0; i < n; i++) {
                            o.getMatrixAt(i, m); m.premultiply(o.matrixWorld);
                            const e = m.elements, sy = Math.hypot(e[4], e[5], e[6]) || 1;
                            v.setFromMatrixPosition(m);
                            if (v.y + r * sy > hi) hi = v.y + r * sy;
                        }
                    } else {
                        if (!g.boundingBox) g.computeBoundingBox();
                        if (g.boundingBox) { box.copy(g.boundingBox).applyMatrix4(o.matrixWorld); if (box.max.y > hi) hi = box.max.y; }
                    }
                }
                for (let i = 0; i < o.children.length; i++) visit(o.children[i]);
            };
            const dyn = new Set(this.dynamicRoots());
            scene.updateMatrixWorld();
            scene.children.forEach((c) => { if (!dyn.has(c) && c !== holder) visit(c); });
            // Tanaman TerraPaint di luar jangkauan streaming belum punya instans: sisakan ruang untuk pohon tinggi
            hi = Math.max(hi, terrainTop + 30);
            hi = Math.min(hi, terrainTop + 400);
            return [lo - 2, hi + 2];
        },

        // Pass bayangan matahari tanpa menggambar scene utama: dipicu dari onBeforeRender sebuah mesh kosong,
        // sehingga state render three.js (lampu, program) sudah siap seperti pass bayangan biasa
        renderSunShadow() {
            if (!this._trigger) {
                const g = new THREE.BufferGeometry();
                g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
                const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
                mesh.frustumCulled = false;
                mesh.onBeforeRender = () => {
                    renderer.shadowMap.needsUpdate = true;
                    renderer.shadowMap.render([sunLight], scene, camera);
                };
                this._triggerScene = new THREE.Scene();
                this._triggerScene.add(mesh);
                this._trigger = mesh;
                this._tinyRT = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
            }
            const prev = renderer.getRenderTarget();
            renderer.setRenderTarget(this._tinyRT);
            renderer.render(this._triggerScene, camera);
            renderer.setRenderTarget(prev);
        },

        async runBake(plan, onProgress) {
            const { nx, ny, CW, CH, texel } = plan;
            const depth = new Uint16Array(nx * ny).fill(0xFFFF);
            const buf = new Uint8Array(CW * CH * 4);
            const sc = sunLight.shadow.camera;
            let tileShown = -1;
            for (let i = 0; i < plan.passes.length; i++) {
                const p = plan.passes[i];
                // Render loop tetap berjalan di sela pass (UI tidak beku): ia menggeser matahari mengikuti kamera dan
                // mengembalikan LOD ke jarak kamera, jadi semuanya dipasang ulang sebelum tiap pass
                if (sunLight.shadow.mapSize.x !== CW || sunLight.shadow.mapSize.y !== CH || !sunLight.shadow.map) {
                    sunLight.shadow.mapSize.set(CW, CH);
                    if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
                }
                sunLight.target.position.copy(plan.center);
                sunLight.position.copy(plan.pos);
                sunLight.updateMatrixWorld();
                sunLight.target.updateMatrixWorld();
                sc.near = plan.near; sc.far = plan.far;
                this.forceFullDetail();
                if (p.tile !== tileShown) {
                    tileShown = p.tile;
                    const t = plan.tiles[p.tile];
                    if (window.TerraPaint && TerraPaint.ready && TerraPaint.bakeMode) {
                        TerraPaint.focusOverride = new THREE.Vector3(t.cx, (plan.y0 + plan.y1) / 2, t.cz);
                        TerraPaint.rebuildAllPlants(false);
                    }
                }
                sc.left = plan.left + p.ix * texel; sc.right = sc.left + CW * texel;
                sc.bottom = plan.bottom + p.iy * texel; sc.top = sc.bottom + CH * texel;
                sc.updateProjectionMatrix();
                scene.updateMatrixWorld();
                this.renderSunShadow();
                renderer.readRenderTargetPixels(sunLight.shadow.map, 0, 0, CW, CH, buf);
                // Gabung: penghalang terdekat menang (packDepthToRGBA: A = 8 bit teratas, B = 8 bit berikutnya)
                const w = Math.min(CW, nx - p.ix), h = Math.min(CH, ny - p.iy);
                for (let y = 0; y < h; y++) {
                    let k = y * CW * 4, g = (p.iy + y) * nx + p.ix;
                    for (let x = 0; x < w; x++, k += 4, g++) {
                        const v = (buf[k + 3] << 8) | buf[k + 2];
                        if (v < depth[g]) depth[g] = v;
                    }
                }
                if (onProgress) onProgress((i + 1) / plan.passes.length);
                // Beri napas UI (bar progres, input) tiap beberapa pass
                if (i % 2 === 1) await nextFrame();
            }
            return depth;
        },

        // Diagnosa dari konsol
        stats() {
            return {
                active: this.active, suspended: this.suspended, texture: this.info ? this.info.nx + 'x' + this.info.ny : null,
                texel: this.info ? this.info.texel : null, lastBakeMs: Math.round(this.lastBakeMs), lastLoadMs: Math.round(this.lastLoadMs || 0),
                dynamicRoots: this._dynRoot.children.length, cached: this.cache.size, stageHasBake: !!this.stageRecord
            };
        },

        signatureOf
    };
    window.PandoraBakedShadow = PandoraBakedShadow;
})();
