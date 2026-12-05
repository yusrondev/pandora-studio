/**
 * PANDORA 3D - CHARACTER ATTACHMENT & SOCKET SYSTEM
 * Sistem penyisipan dan penempelan model 3D eksternal (.GLB / .GLTF / .FBX)
 * ke tulang (Bone Socket) tiap karakter. Terintegrasi penuh antara Character Manager
 * di Hit Tool Studio (T-Pose & 3D Gizmo XYZ) dan Gameplay / Demo Mode.
 */

(function () {
    'use strict';

    function getRootPrefix() {
        if (typeof window === 'undefined') return '';
        const path = window.location.pathname;
        if (path.includes('/hit-tool.html') || path.includes('/index.html')) {
            return '';
        }
        return '';
    }

    // Cache model 3D yang telah dimuat agar hemat memori & cepat di-clone
    const _modelCache = new Map();
    let _gltfLoader = null;
    let _fbxLoader = null;
    let _meshoptPromise = null;

    function ensureMeshoptDecoder() {
        const getDecoder = () => (typeof window !== 'undefined' && window.MeshoptDecoder) || (typeof MeshoptDecoder !== 'undefined' ? MeshoptDecoder : null);
        const dec = getDecoder();
        if (dec) {
            if (dec.ready && typeof dec.ready.then === 'function') {
                return dec.ready.then(() => dec);
            }
            return Promise.resolve(dec);
        }
        if (_meshoptPromise) return _meshoptPromise;

        _meshoptPromise = new Promise((resolve) => {
            const script = document.createElement('script');
            script.src = window.PANDORA_VENDOR_PATH ? (window.PANDORA_VENDOR_PATH + 'meshopt_decoder.js') : 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/libs/meshopt_decoder.js';
            script.onload = () => {
                const loadedDec = getDecoder();
                if (loadedDec && loadedDec.ready && typeof loadedDec.ready.then === 'function') {
                    loadedDec.ready.then(() => resolve(loadedDec)).catch(() => resolve(loadedDec));
                } else {
                    resolve(loadedDec);
                }
            };
            script.onerror = () => {
                console.warn('[AttachmentSystem] Gagal memuat meshopt_decoder.js');
                resolve(null);
            };
            document.head.appendChild(script);
        });
        return _meshoptPromise;
    }

    // Model hasil generator AI bisa berisi jutaan segitiga dan digambar beberapa kali per frame.
    // Diperkecil saat dimuat supaya aksesori tidak menghabiskan GPU.
    const ATTACHMENT_MAX_TRIANGLES = 15000;
    const ATTACHMENT_SHADOW_MAX_TRIANGLES = 8000;
    const BODY_CLIP_MAX = 2;          // Attachment "Potong tembus" per karakter
    const BODY_CLIP_FLOOR = 0.12;     // Bagian bawah attachment (pinggiran topi) yang tidak ikut memotong

    function geometryTriangles(geometry) {
        if (!geometry) return 0;
        return (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;
    }

    function simplifyHeavyGeometry(mesh) {
        const simplifier = window.MeshoptSimplifier;
        const geometry = mesh.geometry;
        if (!simplifier || !simplifier.supported || !geometry || !geometry.index || geometryTriangles(geometry) <= ATTACHMENT_MAX_TRIANGLES) return;

        const position = geometry.attributes.position;
        const positions = new Float32Array(position.count * 3);
        for (let i = 0; i < position.count; i++) {
            positions[i * 3] = position.getX(i);
            positions[i * 3 + 1] = position.getY(i);
            positions[i * 3 + 2] = position.getZ(i);
        }
        const before = geometryTriangles(geometry);
        const indices = new Uint32Array(geometry.index.array);
        const [result] = simplifier.simplify(indices, positions, 3, ATTACHMENT_MAX_TRIANGLES * 3, 0.05, ['LockBorder']);
        let finalIndices = result;
        if (finalIndices.length / 3 > ATTACHMENT_MAX_TRIANGLES * 1.5 && simplifier.simplifySloppy) {
            finalIndices = simplifier.simplifySloppy(finalIndices, positions, 3, ATTACHMENT_MAX_TRIANGLES * 3, 0.2)[0];
        }
        geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(finalIndices), 1));
        console.log('[AttachmentSystem] Model disederhanakan: ' + before + ' -> ' + (finalIndices.length / 3) + ' segitiga');
    }

    // Model berat tidak ikut digambar ke peta bayangan; sebagai gantinya bentuk sederhananya
    // (beberapa ratus segitiga) yang memberi bayangan, tidak terlihat di layar.
    const ATTACHMENT_SHADOW_PROXY_TRIANGLES = 1500;
    let _shadowProxyMaterial = null;
    function addShadowProxy(mesh) {
        const simplifier = window.MeshoptSimplifier;
        const geometry = mesh.geometry;
        if (!simplifier || !simplifier.supported || !geometry || !geometry.index) return false;
        const position = geometry.attributes.position;
        const positions = new Float32Array(position.count * 3);
        for (let i = 0; i < position.count; i++) {
            positions[i * 3] = position.getX(i);
            positions[i * 3 + 1] = position.getY(i);
            positions[i * 3 + 2] = position.getZ(i);
        }
        const source = new Uint32Array(geometry.index.array);
        const target = ATTACHMENT_SHADOW_PROXY_TRIANGLES * 3;
        // Bayangan tidak butuh detail: kesalahan bentuk sampai 8% ukuran model masih tidak terlihat
        let indices = simplifier.simplifySloppy
            ? simplifier.simplifySloppy(source, positions, 3, target, 0.02)[0]
            : simplifier.simplify(source, positions, 3, target, 0.08)[0];
        if (!indices || indices.length < 3 || indices.length / 3 > ATTACHMENT_SHADOW_MAX_TRIANGLES) return false;
        const proxyGeometry = new THREE.BufferGeometry();
        proxyGeometry.setAttribute('position', position);
        proxyGeometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
        if (!_shadowProxyMaterial) {
            _shadowProxyMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
        }
        const proxy = new THREE.Mesh(proxyGeometry, _shadowProxyMaterial);
        proxy.name = 'shadowProxy';
        proxy.userData.isShadowProxy = true;
        proxy.castShadow = true;
        proxy.receiveShadow = false;
        proxy.frustumCulled = false;
        mesh.add(proxy);
        return true;
    }

    async function getGLTFLoader() {
        if (window.MeshoptSimplifier && window.MeshoptSimplifier.ready) await window.MeshoptSimplifier.ready;
        if (!_gltfLoader && typeof THREE !== 'undefined' && THREE.GLTFLoader) {
            _gltfLoader = new THREE.GLTFLoader();
            if (window.PandoraKTX2) PandoraKTX2.attach(_gltfLoader);
        }
        if (!_gltfLoader) return null;

        // Pasang MeshoptDecoder jika model GLB menggunakan ekstensi kompresi meshopt
        const decoder = await ensureMeshoptDecoder();
        if (decoder && typeof _gltfLoader.setMeshoptDecoder === 'function') {
            _gltfLoader.setMeshoptDecoder(decoder);
        }

        // Pasang DRACOLoader jika tersedia
        if (typeof THREE.DRACOLoader !== 'undefined' && !_gltfLoader.dracoLoader) {
            const draco = new THREE.DRACOLoader();
            draco.setDecoderPath(window.PANDORA_VENDOR_PATH ? (window.PANDORA_VENDOR_PATH + 'draco/') : 'https://www.gstatic.com/draco/versioned/decoders/1.4.3/');
            _gltfLoader.setDRACOLoader(draco);
        }

        return _gltfLoader;
    }

    function getFBXLoader() {
        if (!_fbxLoader && typeof THREE !== 'undefined' && THREE.FBXLoader) {
            _fbxLoader = new THREE.FBXLoader();
        }
        return _fbxLoader;
    }

    const PandoraAttachmentSystem = {
        // Socket Bones yang didukung untuk penempelan model 3D
        socketBones: [
            { key: 'RightArm', label: 'Lengan Atas Kanan (Right Arm) - Pauldron / Pelindung Bahu' },
            { key: 'RightForeArm', label: 'Lengan Bawah Kanan (Right ForeArm) - Bracer / Pelindung Lengan' },
            { key: 'RightShoulder', label: 'Bahu Kanan (Right Shoulder)' },
            { key: 'RightHand', label: 'Tangan Kanan (Right Hand) - Senjata Utama / Pedang / Pistol' },
            { key: 'LeftArm', label: 'Lengan Atas Kiri (Left Arm) - Pauldron / Pelindung Bahu' },
            { key: 'LeftForeArm', label: 'Lengan Bawah Kiri (Left ForeArm) - Bracer / Perisai Tangan' },
            { key: 'LeftShoulder', label: 'Bahu Kiri (Left Shoulder)' },
            { key: 'LeftHand', label: 'Tangan Kiri (Left Hand) - Perisai / Senjata Kedua' },
            { key: 'Head', label: 'Kepala (Head) - Helm / Topi / Kacamata / Tanduk' },
            { key: 'Spine2', label: 'Punggung Atas (Spine2) - Sayap / Jubah / Tas / Sarung Pedang' },
            { key: 'Spine1', label: 'Dada (Spine1) - Armor Dada / Kalung' },
            { key: 'Hips', label: 'Pinggang (Hips) - Sabuk / Sarung Pistol / Ekor' },
            { key: 'RightUpLeg', label: 'Paha Kanan (Right Leg)' },
            { key: 'LeftUpLeg', label: 'Paha Kiri (Left Leg)' },
            { key: 'RightLeg', label: 'Betis Kanan (Right Calf)' },
            { key: 'LeftLeg', label: 'Betis Kiri (Left Calf)' },
            { key: 'RightFoot', label: 'Kaki Kanan (Right Foot) - Sepatu / Efek Kaki' },
            { key: 'LeftFoot', label: 'Kaki Kiri (Left Foot) - Sepatu / Efek Kaki' }
        ],

        // Konfigurasi Tersimpan (Per Karakter)
        config: {
            version: 1,
            characters: {}
        },
        isLoaded: false,
        isLoading: false,
        _loadPromise: null,

        normalizeCharKey(rawKey) {
            if (!rawKey) return 'red';
            const s = String(rawKey).trim().toLowerCase();
            if (s === 'hero' || s === 'red-fox') return 'red';
            if (s === 'enemy-foxtree') return 'foxtree';
            return s;
        },

        /**
         * Membersihkan seluruh model cache 3D di memori RAM Three.js
         */
        clearCache() {
            _modelCache.clear();
            this.isLoaded = false;
            this._loadPromise = null;
            this.isLoading = false;
            console.log('[AttachmentSystem] Model cache & RAM 3D attachment telah dikosongkan.');
        },

        async loadConfig(forceReload = false) {
            if (this._loadPromise && !forceReload) return this._loadPromise;

            this.isLoading = true;
            this._loadPromise = (async () => {
                const prefix = getRootPrefix();
                let loadedData = null;

                // 1. Coba panggil api/attachments.php
                try {
                    const res = await fetch(prefix + 'api/attachments.php?t=' + Date.now(), { cache: 'no-store' });
                    if (res.ok) {
                        const json = await res.json();
                        if (json && typeof json === 'object') {
                            loadedData = json;
                        }
                    }
                } catch (eApi) {}

                // 2. Fallback ke config/attachments.json
                if (!loadedData) {
                    try {
                        const resFallback = await fetch(prefix + 'config/attachments.json?t=' + Date.now(), { cache: 'no-store' });
                        if (resFallback.ok) {
                            const jsonFallback = await resFallback.json();
                            if (jsonFallback && typeof jsonFallback === 'object') {
                                loadedData = jsonFallback;
                            }
                        }
                    } catch (eFallback) {}
                }

                // 3. Fallback ke localStorage
                if (!loadedData && typeof localStorage !== 'undefined') {
                    try {
                        const localStr = localStorage.getItem('pandora_attachments_config');
                        if (localStr) {
                            loadedData = JSON.parse(localStr);
                        }
                    } catch (eLocal) {}
                }

                if (loadedData) {
                    this.config.version = loadedData.version || 1;
                    this.config.characters = loadedData.characters || {};
                } else if (!this.config.characters) {
                    this.config.characters = {};
                }

                this.isLoaded = true;
                this.isLoading = false;
                return this.config;
            })();

            return this._loadPromise;
        },

        getCharacterAttachments(charKey) {
            const key = this.normalizeCharKey(charKey);
            if (!this.config.characters[key]) {
                this.config.characters[key] = [];
            }
            return this.config.characters[key];
        },

        saveCharacterAttachments(charKey, attachmentsArray) {
            const key = this.normalizeCharKey(charKey);
            // Bersihkan properti non-serializable (seperti arrayBuffer di RAM) sebelum disimpan
            const cleanArray = (Array.isArray(attachmentsArray) ? attachmentsArray : []).map(att => {
                const copy = Object.assign({}, att);
                delete copy.arrayBuffer;
                return copy;
            });
            this.config.characters[key] = cleanArray;
            return this.persistConfig();
        },

        async persistConfig() {
            // Bersihkan semua arrayBuffer dari semua karakter sebelum disimpan ke storage/server
            const cleanConfig = JSON.parse(JSON.stringify(this.config));
            if (cleanConfig.characters && typeof cleanConfig.characters === 'object') {
                Object.keys(cleanConfig.characters).forEach(cKey => {
                    if (Array.isArray(cleanConfig.characters[cKey])) {
                        cleanConfig.characters[cKey].forEach(att => {
                            if (att && typeof att === 'object') {
                                delete att.arrayBuffer;
                            }
                        });
                    }
                });
            }

            if (typeof localStorage !== 'undefined') {
                try {
                    localStorage.setItem('pandora_attachments_config', JSON.stringify(cleanConfig));
                } catch (e) {}
            }

            const prefix = getRootPrefix();
            try {
                const res = await fetch(prefix + 'api/attachments.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(cleanConfig)
                });
                if (res.ok) {
                    return true;
                }
            } catch (ePost) {}
            return false;
        },

        /**
         * Upload file 3D (.glb, .gltf, .fbx) ke server via api/upload-attachment.php
         * @param {File} file
         * @returns {Promise<Object>} { success, fileUrl, fileName, fileType, fileSize }
         */
        async upload3DFile(file) {
            if (!file) throw new Error('File tidak valid.');
            const prefix = getRootPrefix();
            const formData = new FormData();
            formData.append('file', file);

            const res = await fetch(prefix + 'api/upload-attachment.php', {
                method: 'POST',
                body: formData
            });

            if (!res.ok) {
                const errJson = await res.json().catch(() => ({}));
                throw new Error(errJson.error || ('Upload gagal dengan HTTP status ' + res.status));
            }

            return await res.json();
        },

        /**
         * Mengambil daftar seluruh file 3D yang pernah diupload ke server (assets/attachments/)
         * @returns {Promise<Array>}
         */
        async fetchUploadedFiles() {
            const prefix = getRootPrefix();
            try {
                const res = await fetch(prefix + 'api/upload-attachment.php?t=' + Date.now(), { cache: 'no-store' });
                if (res.ok) {
                    const data = await res.json();
                    if (data && data.success && Array.isArray(data.files)) {
                        return data.files;
                    }
                }
            } catch (err) {
                console.warn('[AttachmentSystem] Gagal fetch uploaded files:', err);
            }
            return [];
        },

        /**
         * Menghapus file berkas 3D dari direktori project (assets/attachments/)
         * @param {string} fileUrl
         * @returns {Promise<Object>}
         */
        async deleteUploadedFile(fileUrl) {
            if (!fileUrl) throw new Error('URL file tidak valid.');
            const prefix = getRootPrefix();
            const res = await fetch(prefix + 'api/upload-attachment.php', {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ file: fileUrl })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                throw new Error(data.error || ('Gagal menghapus file dengan status ' + res.status));
            }
            // Hapus dari cache Three.js jika ada
            if (_modelCache.has(fileUrl)) {
                _modelCache.delete(fileUrl);
            }
            return data;
        },

        /**
         * Parsing file 3D dari ArrayBuffer secara langsung di memori client
         * @param {ArrayBuffer} arrayBuffer
         * @param {string} fileType 'glb' | 'gltf' | 'fbx'
         * @returns {Promise<THREE.Object3D>}
         */
        async parse3DArrayBuffer(arrayBuffer, fileType) {
            const type = (fileType || 'glb').toLowerCase();
            if (type === 'glb' || type === 'gltf') {
                const loader = await getGLTFLoader();
                if (!loader) throw new Error('GLTFLoader tidak tersedia di Three.js');
                return new Promise((resolve, reject) => {
                    loader.parse(
                        arrayBuffer,
                        '',
                        (gltf) => {
                            const sceneObj = gltf.scene || gltf.scenes[0];
                            this.prepareLoaded3DObject(sceneObj);
                            resolve(sceneObj);
                        },
                        (err) => reject(err)
                    );
                });
            } else if (type === 'fbx') {
                const loader = getFBXLoader();
                if (!loader) throw new Error('FBXLoader tidak tersedia di Three.js');
                const fbxObj = loader.parse(arrayBuffer, '');
                this.prepareLoaded3DObject(fbxObj);
                return fbxObj;
            } else {
                throw new Error('Tipe file 3D tidak didukung: ' + type);
            }
        },

        /**
         * Load file 3D dari URL / path file
         * @param {string} fileUrl
         * @param {string} fileType 'glb' | 'fbx'
         * @returns {Promise<THREE.Object3D>}
         */
        // Jumlah model yang masih dimuat. Mengurai dan menyederhanakan model menghentikan frame,
        // jadi layar pemuatan stage menunggu sampai angka ini nol.
        pendingModelLoads: 0,

        load3DModelFromUrl(fileUrl, fileType) {
            this.pendingModelLoads++;
            return this.loadModelFile(fileUrl, fileType).finally(() => { this.pendingModelLoads--; });
        },

        async loadModelFile(fileUrl, fileType) {
            const cacheKey = (fileUrl || '').trim();
            if (_modelCache.has(cacheKey)) {
                const cached = _modelCache.get(cacheKey);
                return cached.clone(true);
            }

            const ext = (fileType || fileUrl.split('.').pop() || 'glb').toLowerCase();
            const prefix = getRootPrefix();
            const fullUrl = (fileUrl.startsWith('http') || fileUrl.startsWith('/')) ? fileUrl : (prefix + fileUrl);

            // Build game: file aslinya terenkripsi, jadi loader menerima isi yang sudah dibuka
            const openedBuffer = window.PandoraVault ? await window.PandoraAssetCache.getAssetBuffer(fullUrl) : null;

            if (ext === 'glb' || ext === 'gltf') {
                const loader = await getGLTFLoader();
                if (!loader) throw new Error('GLTFLoader tidak tersedia');
                if (openedBuffer) {
                    return new Promise((resolve, reject) => {
                        loader.parse(openedBuffer, '', (gltf) => {
                            const sceneObj = gltf.scene || gltf.scenes[0];
                            this.prepareLoaded3DObject(sceneObj);
                            _modelCache.set(cacheKey, sceneObj);
                            resolve(sceneObj.clone(true));
                        }, reject);
                    });
                }
                return new Promise((resolve, reject) => {
                    loader.load(
                        fullUrl,
                        (gltf) => {
                            const sceneObj = gltf.scene || gltf.scenes[0];
                            this.prepareLoaded3DObject(sceneObj);
                            _modelCache.set(cacheKey, sceneObj);
                            resolve(sceneObj.clone(true));
                        },
                        undefined,
                        (err) => reject(err)
                    );
                });
            } else if (ext === 'fbx') {
                const loader = getFBXLoader();
                if (!loader) throw new Error('FBXLoader tidak tersedia');
                if (openedBuffer) {
                    const fbxObj = loader.parse(openedBuffer, '');
                    this.prepareLoaded3DObject(fbxObj);
                    _modelCache.set(cacheKey, fbxObj);
                    return fbxObj.clone(true);
                }
                return new Promise((resolve, reject) => {
                    loader.load(
                        fullUrl,
                        (fbxObj) => {
                            this.prepareLoaded3DObject(fbxObj);
                            _modelCache.set(cacheKey, fbxObj);
                            resolve(fbxObj.clone(true));
                        },
                        undefined,
                        (err) => reject(err)
                    );
                });
            } else {
                throw new Error('Ekstensi file tidak didukung: ' + ext);
            }
        },

        /**
         * Normalisasi properti rendering model 3D (shadows, frustum, dll)
         */
        prepareLoaded3DObject(obj) {
            if (!obj) return;
            const meshes = [];
            obj.traverse((child) => { if (child.isMesh && !child.userData.isShadowProxy) meshes.push(child); });
            meshes.forEach((child) => {
                if (child.isMesh) {
                    simplifyHeavyGeometry(child);
                    child.castShadow = geometryTriangles(child.geometry) <= ATTACHMENT_SHADOW_MAX_TRIANGLES;
                    if (!child.castShadow && !child.isSkinnedMesh && !child.children.some(c => c.userData.isShadowProxy)) addShadowProxy(child);
                    child.receiveShadow = true;
                    child.frustumCulled = false;
                    if (child.material) {
                        const mats = Array.isArray(child.material) ? child.material : [child.material];
                        mats.forEach(m => {
                            m.side = THREE.DoubleSide;
                            if (m.map) m.map.encoding = THREE.sRGBEncoding;
                            if (m.emissive) m.emissive.set(0x000000);
                        });
                    }
                }
            });
        },

        /**
         * Membuat Mesh Wrapper 3D untuk sebuah Attachment kustom
         * @param {Object} att Data attachment dari config
         * @returns {THREE.Group}
         */
        /**
         * Potong tembus: bagian tubuh karakter di dalam lebar attachment dan di atas tepi bawahnya
         * tidak digambar, misalnya telinga yang menembus topi. Dihitung di shader, jadi tetap
         * mengikuti animasi. Maksimal BODY_CLIP_MAX attachment per karakter.
         */
        enableBodyClip(wrapper, attempt = 0) {
            const visual = wrapper.userData.visualObject;
            if (!visual) return;
            // Karakter pemilik: leluhur teratas sebelum scene
            let root = wrapper;
            while (root.parent && !root.parent.isScene) root = root.parent;
            const skinned = [];
            root.traverse((child) => {
                if (!child.isSkinnedMesh) return;
                let socketAncestor = false;
                for (let p = child.parent; p; p = p.parent) if (p.userData && p.userData.isAttachmentSocket) socketAncestor = true;
                if (!socketAncestor) skinned.push(child);
            });
            if (skinned.length === 0) {
                // Attachment belum terpasang ke tulang karakter: coba lagi sebentar lagi
                if (attempt < 30) setTimeout(() => this.enableBodyClip(wrapper, attempt + 1), 100);
                return;
            }

            // Kotak attachment di ruang lokalnya sendiri, supaya kemiringan topi ikut terhitung
            visual.updateMatrixWorld(true);
            const inverse = new THREE.Matrix4().copy(visual.matrixWorld).invert();
            const box = new THREE.Box3();
            const part = new THREE.Box3();
            const relative = new THREE.Matrix4();
            visual.traverse((child) => {
                if (!child.isMesh || !child.geometry) return;
                if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
                relative.multiplyMatrices(inverse, child.matrixWorld);
                box.union(part.copy(child.geometry.boundingBox).applyMatrix4(relative));
            });
            if (box.isEmpty()) return;

            const state = root.userData.bodyClip || (root.userData.bodyClip = this.createBodyClipState());
            state.clips = state.clips.filter(clip => clip.wrapper !== wrapper && this.isClipAlive(clip, root));
            if (state.clips.length >= BODY_CLIP_MAX) return;
            state.clips.push({ wrapper, visual, min: box.min.clone(), max: box.max.clone() });
            skinned.forEach(mesh => this.patchBodyClipMesh(mesh, state));
        },

        createBodyClipState() {
            const matrices = [], mins = [], maxs = [];
            for (let i = 0; i < BODY_CLIP_MAX; i++) {
                matrices.push(new THREE.Matrix4());
                mins.push(new THREE.Vector3());
                maxs.push(new THREE.Vector3());
            }
            return {
                clips: [],
                uniforms: {
                    uBodyClipCount: { value: 0 },
                    uBodyClipMatrix: { value: matrices },
                    uBodyClipMin: { value: mins },
                    uBodyClipMax: { value: maxs }
                }
            };
        },

        // Attachment yang sudah dilepas, disembunyikan, atau dipindah ke karakter lain tidak lagi memotong
        isClipAlive(clip, root) {
            for (let p = clip.wrapper; p; p = p.parent) {
                if (!p.visible) return false;
                if (p === root) return true;
            }
            return false;
        },

        patchBodyClipMesh(mesh, state) {
            if (mesh.userData.bodyClipPatched) {
                mesh.userData.bodyClipState = state;
                return;
            }
            mesh.userData.bodyClipPatched = true;
            mesh.userData.bodyClipState = state;
            const patch = (material) => this.makeBodyClipMaterial(material, state);
            mesh.material = Array.isArray(mesh.material) ? mesh.material.map(patch) : patch(mesh.material);
            // Bayangan memakai material kedalaman sendiri, jadi ikut dipotong juga
            const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
            depth.skinning = true;
            mesh.customDepthMaterial = this.makeBodyClipMaterial(depth, state);
            // Lapisan efek (scan pickup, siluet tembus tembok) yang sudah dibuat ikut dipotong
            if (mesh.parent) mesh.parent.children.forEach((twin) => {
                if (twin !== mesh && twin.userData.isEagleVisionTwin && twin.geometry === mesh.geometry && twin.skeleton === mesh.skeleton) {
                    twin.userData.bodyClipState = state;
                    twin.material = patch(twin.material);
                }
            });
            const previousBeforeRender = mesh.onBeforeRender;
            mesh.onBeforeRender = (...args) => {
                if (previousBeforeRender) previousBeforeRender.apply(mesh, args);
                this.updateBodyClip(mesh.userData.bodyClipState, mesh);
            };
        },

        /**
         * Material efek lain (ghost, scan, siluet) untuk tubuh yang dipotong. Dipakai oleh sistem lain
         * saat membuat lapisan/menukar material tubuh; tanpa potongan, material aslinya dikembalikan.
         */
        bodyClipMaterial(mesh, material) {
            const state = mesh && mesh.userData && mesh.userData.bodyClipState;
            if (!state || !material) return material;
            return this.makeBodyClipMaterial(material, state);
        },

        makeBodyClipMaterial(material, state) {
            if (material.userData && material.userData.bodyClipSource) return material;
            if (!state.materials) state.materials = new Map();
            const cached = state.materials.get(material);
            if (cached) return cached;
            // Material bisa dipakai karakter lain, jadi tiap karakter memakai salinannya sendiri
            const copy = material.clone();
            copy.userData = Object.assign({}, material.userData, { bodyClipSource: material });
            if (material.isShaderMaterial) {
                // Uniform efek (warna, waktu, alpha) tetap dibagi dengan material aslinya
                copy.uniforms = Object.assign({}, material.uniforms, state.uniforms);
            }
            const previous = material.onBeforeCompile;
            copy.onBeforeCompile = (shader, renderer) => {
                if (previous) previous.call(copy, shader, renderer);
                Object.assign(shader.uniforms, state.uniforms);
                if (shader.vertexShader.indexOf('#include <skinning_vertex>') < 0) return;
                shader.vertexShader = 'varying vec3 vBodyClipWorld;\n' + shader.vertexShader
                    .replace('#include <skinning_vertex>', '#include <skinning_vertex>\nvBodyClipWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
                shader.fragmentShader = `varying vec3 vBodyClipWorld;
                    uniform int uBodyClipCount;
                    uniform mat4 uBodyClipMatrix[${BODY_CLIP_MAX}];
                    uniform vec3 uBodyClipMin[${BODY_CLIP_MAX}];
                    uniform vec3 uBodyClipMax[${BODY_CLIP_MAX}];
                    ` + shader.fragmentShader.replace(/void\s+main\s*\(\s*\)\s*\{/, `void main() {
                        for (int i = 0; i < ${BODY_CLIP_MAX}; i++) {
                            if (i >= uBodyClipCount) break;
                            vec3 p = (uBodyClipMatrix[i] * vec4(vBodyClipWorld, 1.0)).xyz;
                            vec3 lo = uBodyClipMin[i];
                            vec3 hi = uBodyClipMax[i];
                            // Dari sedikit di atas tepi bawah attachment ke atas, di dalam lebarnya
                            float floorY = lo.y + (hi.y - lo.y) * ${BODY_CLIP_FLOOR.toFixed(2)};
                            if (p.x > lo.x && p.x < hi.x && p.z > lo.z && p.z < hi.z && p.y > floorY) discard;
                        }`);
            };
            copy.customProgramCacheKey = () => (material.customProgramCacheKey ? material.customProgramCacheKey() : '') + '|bodyClip';
            state.materials.set(material, copy);
            return copy;
        },

        // Matriks attachment diperbarui tiap frame, karena topi bergerak bersama kepala
        updateBodyClip(state, mesh) {
            if (!state) return;
            let root = mesh;
            while (root.parent && !root.parent.isScene) root = root.parent;
            state.clips = state.clips.filter(clip => this.isClipAlive(clip, root));
            const u = state.uniforms;
            u.uBodyClipCount.value = state.clips.length;
            state.clips.forEach((clip, i) => {
                u.uBodyClipMatrix.value[i].copy(clip.visual.matrixWorld).invert();
                u.uBodyClipMin.value[i].copy(clip.min);
                u.uBodyClipMax.value[i].copy(clip.max);
            });
        },

        createAttachmentMesh(att) {
            const wrapper = new THREE.Group();
            wrapper.name = 'SocketWrapper_' + (att.id || 'unnamed');
            wrapper.userData.isAttachmentSocket = true;
            wrapper.userData.attachmentId = att.id;
            wrapper.userData.bone = att.bone || '';
            // Kendi penampung roh musuh bos (soul-absorb.js): hanya satu per karakter
            wrapper.userData.isSoulJar = !!att.soulJar;

            // Terapkan Transform Lokal (Posisi, Rotasi Euler dlm derajat, Skala)
            const p = att.position || [0, 0, 0];
            wrapper.position.set(Number(p[0]) || 0, Number(p[1]) || 0, Number(p[2]) || 0);

            const r = att.rotation || [0, 0, 0];
            wrapper.rotation.set(
                THREE.MathUtils.degToRad(Number(r[0]) || 0),
                THREE.MathUtils.degToRad(Number(r[1]) || 0),
                THREE.MathUtils.degToRad(Number(r[2]) || 0)
            );

            const s = att.scale || [1, 1, 1];
            wrapper.scale.set(Number(s[0]) || 1, Number(s[1]) || 1, Number(s[2]) || 1);
            wrapper.visible = (att.visible !== false) && (att.enabled !== false);

            // Jubah kain (simulasi realtime, js/character/cloth-cape.js): tidak memuat file 3D
            if (att.type === 'cape' || att.type === 'scarf') {
                if (window.PandoraCloth) window.PandoraCloth.createCape(wrapper, att);
                else console.warn('[AttachmentSystem] cloth-cape.js belum dimuat; jubah dilewati.');
                return wrapper;
            }

            // Placeholder ringan saat model sedang dimuat — HANYA dibuat di editor T-Pose (hit-tool.html)
            // Di demo mode (index.html), jangan pernah tampilkan kubus wireframe apapun di tubuh karakter
            const isEditorMode = (typeof document !== 'undefined' &&
                document.getElementById('tab-mode-attachment') !== null);
            let placeholderMesh = null;
            let placeholderGeo = null;
            let placeholderMat = null;

            if (isEditorMode) {
                placeholderGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
                placeholderMat = new THREE.MeshBasicMaterial({
                    color: 0x38bdf8,
                    wireframe: true,
                    transparent: true,
                    opacity: 0.45
                });
                placeholderMesh = new THREE.Mesh(placeholderGeo, placeholderMat);
                placeholderMesh.name = 'AttachmentLoadingPlaceholder';
                wrapper.add(placeholderMesh);
            }

            // Handler ketika model 3D berhasil di-load
            const onModelReady = (loadedModel) => {
                if (placeholderMesh && placeholderMesh.parent) {
                    placeholderMesh.parent.remove(placeholderMesh);
                }
                if (placeholderGeo) placeholderGeo.dispose();
                if (placeholderMat) placeholderMat.dispose();
                loadedModel.name = 'Custom3D_' + (att.name || 'Model');
                wrapper.add(loadedModel);
                wrapper.userData.visualObject = loadedModel;
                wrapper.userData.isModelLoaded = true;
                wrapper.updateMatrixWorld(true);
                if (att.clipBody) this.enableBodyClip(wrapper);
            };

            const onModelError = (err) => {
                console.warn('[AttachmentSystem] Gagal memuat model 3D:', att.name || att.fileUrl, err);
                if (isEditorMode && placeholderMesh) {
                    if (placeholderMesh.material) {
                        placeholderMesh.material.color.setHex(0xef4444);
                        placeholderMesh.material.opacity = 0.8;
                    }
                    placeholderMesh.visible = true;
                } else if (placeholderMesh) {
                    placeholderMesh.visible = false;
                    if (placeholderMesh.parent) placeholderMesh.parent.remove(placeholderMesh);
                }
            };

            // arrayBuffer dari JSON akan tersimpan sebagai [] (array kosong) bukan ArrayBuffer asli.
            // Hanya parse jika benar-benar merupakan ArrayBuffer yang valid.
            const hasValidBuffer = att.arrayBuffer &&
                att.arrayBuffer instanceof ArrayBuffer &&
                att.arrayBuffer.byteLength > 0;

            if (hasValidBuffer) {
                // 1. Buffer 3D sudah ada di memori (baru di-drop ke editor di sesi ini)
                this.parse3DArrayBuffer(att.arrayBuffer, att.fileType)
                    .then(onModelReady)
                    .catch(onModelError);
            } else if (att.fileUrl) {
                // 2. Muat dari URL / path file di server
                this.load3DModelFromUrl(att.fileUrl, att.fileType)
                    .then(onModelReady)
                    .catch(onModelError);
            } else {
                // Tidak ada sumber (file belum diunggah). Di Studio/game tidak ada placeholder sama sekali.
                if (placeholderMesh) placeholderMesh.visible = false;
            }

            return wrapper;
        },

        /**
         * Mencari tulang Mixamo / Rig pada karakter dengan resolusi nama toleran
         */
        resolveBone(characterInstance, targetKey) {
            if (!characterInstance || !targetKey) return null;
            if (window.PandoraHitboxSystem && typeof window.PandoraHitboxSystem.resolveBone === 'function') {
                const b = window.PandoraHitboxSystem.resolveBone(characterInstance, targetKey);
                if (b && b.isBone) return b;
            }

            const model = characterInstance.modelMesh || characterInstance.meshContainer || characterInstance.root;
            if (!model) return null;

            let found = null;
            const normTarget = targetKey.toLowerCase();

            // Prioritas 1: Pencocokan persis setelah menghapus prefix mixamorig: atau mixamorig_
            model.traverse(child => {
                if (found) return;
                if (child.isBone) {
                    const clean = child.name.replace(/^mixamorig[:_]?/i, '').toLowerCase();
                    if (clean === normTarget || child.name.toLowerCase() === normTarget) {
                        found = child;
                    }
                }
            });
            if (found) return found;

            // Prioritas 2: Suffix match (misal diakhiri dengan rightarm)
            model.traverse(child => {
                if (found) return;
                if (child.isBone) {
                    const clean = child.name.replace(/^mixamorig[:_]?/i, '').toLowerCase();
                    if (clean.endsWith(normTarget)) {
                        found = child;
                    }
                }
            });
            if (found) return found;

            // Prioritas 3: Termasuk kata target
            model.traverse(child => {
                if (found) return;
                if (child.isBone) {
                    const clean = child.name.replace(/^mixamorig[:_]?/i, '').toLowerCase();
                    if (clean.includes(normTarget)) {
                        found = child;
                    }
                }
            });

            return found;
        },

        /**
         * Pasang seluruh objek 3D attachment ke karakter (dipanggil saat Play / Demo Mode)
         */
        applyAttachmentsToCharacter(characterInstance, charKey) {
            if (!characterInstance) return;
            const key = this.normalizeCharKey(charKey || characterInstance.speciesKey || characterInstance.charKey);

            // Bersihkan socket attachment lama jika sudah pernah dipasang
            if (characterInstance._attachedSockets && Array.isArray(characterInstance._attachedSockets)) {
                characterInstance._attachedSockets.forEach(sock => {
                    if (sock && sock.parent) {
                        sock.parent.remove(sock);
                    }
                });
            }
            characterInstance._attachedSockets = [];

            const attachments = this.getCharacterAttachments(key);
            if (!Array.isArray(attachments) || attachments.length === 0) return;

            attachments.forEach(att => {
                if (att.enabled === false) return;
                // Satu attachment rusak tidak boleh menggagalkan pembuatan karakter: dulu galat di sini
                // membuat karakter tidak pernah masuk scene, sehingga Play Demo berjalan tanpa karakter.
                try {
                    const bone = this.resolveBone(characterInstance, att.bone || 'RightHand');
                    const meshWrapper = this.createAttachmentMesh(att);
                    if (bone) {
                        bone.add(meshWrapper);
                        characterInstance._attachedSockets.push(meshWrapper);
                    } else if (characterInstance.root) {
                        characterInstance.root.add(meshWrapper);
                        characterInstance._attachedSockets.push(meshWrapper);
                    }
                } catch (err) {
                    console.warn('[AttachmentSystem] Attachment dilewati:', att.name || att.id, err);
                }
            });
        }
    };

    window.PandoraAttachmentSystem = PandoraAttachmentSystem;
    // Segera jalankan pemuatan konfigurasi di background
    PandoraAttachmentSystem.loadConfig();
})();
