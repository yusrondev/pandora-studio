/* ===================================================================
   PANDORA 3D GLB ASSET IMPORTER & BLENDER-STYLE DESKTOP INSPECTOR
   Features:
   - Desktop DCC aesthetic (Blender Outliner, Property panels, matte theme)
   - Asset Duplication (Shift+D) with Blender .001 numbering
   - Draggable horizontal number scrubbers on XYZ, Rotation, and Scale
   - Unconstrained Y height (bisa menembus canvas/tanah ke nilai minus)
   - 3D Viewport TransformControls Gizmo (Translate, Rotate, Scale)
   - Dynamic Auto-Collision physics for character play mode
   - Viewport drag & drop and 3D direct-click selection
   =================================================================== */

class GLBImporterManager {
    constructor() {
        this.importedObjectsList = [];
        window.importedObjectsList = this.importedObjectsList;
        this.containerGroup = new THREE.Group();
        this.containerGroup.name = 'GLBImportedObjectsContainer';
        this.selectedIndex = -1;
        this.isInitialized = false;
        this.gltfLoader = null;
        this.transformControl = null;
        this.currentGizmoMode = 'translate';
        this.isDraggingGizmo = false;
        this.raycaster = new THREE.Raycaster();
        this.mousePos = new THREE.Vector2();
        // Multi-seleksi: kumpulan record terpilih; selectedIndex = objek aktif (panel properti)
        this.selection = new Set();
        this.pivot = new THREE.Object3D();
        this.pivot.name = 'GLBSelectionPivot';
        this.boxHelpers = new Map();
        this._drag = null;
        // Mode geser: 'snap' = Tempel (sisi objek menempel ke objek lain tanpa celah), 'free' = Bebas
        this.snapMode = (() => { try { return localStorage.getItem('pandora_snap_mode') || 'snap'; } catch (e) { return 'snap'; } })();
        this.snapDistance = 0.35;   // jarak tarik (m)
        this._altHeld = false;
        this._snapBoxes = null;
    }

    init() {
        if (this.isInitialized) return;
        if (typeof scene === 'undefined' || typeof camera === 'undefined' || typeof renderer === 'undefined') return;

        if (!this.containerGroup.parent) {
            scene.add(this.containerGroup);
        }

        this.gltfLoader = this.setupGLTFLoader();

        // Initialize Three.js TransformControls Gizmo for 3D Viewport
        if (typeof THREE.TransformControls !== 'undefined') {
            this.transformControl = new THREE.TransformControls(camera, renderer.domElement);
            this.transformControl.size = 0.85;
            this.transformControl.setMode(this.currentGizmoMode);

            this.transformControl.addEventListener('dragging-changed', (event) => {
                this.isDraggingGizmo = event.value;
                if (typeof controls !== 'undefined') {
                    controls.enabled = !event.value;
                }
            });

            // Undo sebelum objek digeser; untuk banyak objek simpan posisi relatif terhadap pivot
            this.transformControl.addEventListener('mouseDown', () => {
                if (typeof saveState === 'function') saveState();
                this.prepareSnap();
                const recs = this.selectedRecords();
                if (recs.length > 1) {
                    this.pivot.updateMatrixWorld(true);
                    const inv = new THREE.Matrix4().copy(this.pivot.matrixWorld).invert();
                    this._drag = recs.map(r => { r.root.updateMatrixWorld(true); return { r, rel: inv.clone().multiply(r.root.matrixWorld) }; });
                }
            });
            this.transformControl.addEventListener('mouseUp', () => {
                this._drag = null;
                this._snapBoxes = null;
                this.selectedRecords().forEach(r => { r._meshCollider = null; });
                this.updateHelpers();
            });

            this.transformControl.addEventListener('change', () => {
                if (this._drag) this.applyGroupTransform();
                if (this.isDraggingGizmo && this._snapBoxes) this.applySnap();
                if (!this._drag && this.selectedIndex >= 0 && this.importedObjectsList[this.selectedIndex]) {
                    this.syncUIFromTransform(this.selectedIndex);
                }
                if (this.boxHelpers.size) this.boxHelpers.forEach(h => h.update());
            });

            scene.add(this.transformControl);
        }

        this.bindEvents();
        this.renderUI();
        this.isInitialized = true;
    }

    bindEvents() {
        // 1. File Input Picker
        const fileInput = document.getElementById('input-import-glb');
        if (fileInput) {
            fileInput.onchange = (e) => {
                if (e.target.files && e.target.files.length > 0) {
                    this.importFile(e.target.files[0]);
                    fileInput.value = '';
                }
            };
        }

        // 2. Drag & Drop onto 3D Viewport Container
        const viewport = document.getElementById('viewport-container') || document.body;
        if (viewport) {
            viewport.addEventListener('dragover', (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
            });

            viewport.addEventListener('drop', (e) => {
                e.preventDefault();
                const libFile = e.dataTransfer && e.dataTransfer.getData('application/x-pandora-asset');
                if (libFile) {
                    const point = this.groundPointAt(e.clientX, e.clientY);
                    this.addFromLibrary(libFile, e.dataTransfer.getData('text/plain'), point);
                    return;
                }
                if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    const file = e.dataTransfer.files[0];
                    const ext = file.name.split('.').pop().toLowerCase();
                    if (ext === 'glb' || ext === 'gltf') {
                        this.importFile(file);
                    }
                }
            });

            // 3a. Shift/Ctrl + klik = tambah/kurangi pilihan, Shift/Ctrl + seret = kotak seleksi.
            // Fase capture: mendahului OrbitControls sehingga kamera tidak ikut berputar/geser.
            viewport.addEventListener('pointerdown', (e) => {
                if (e.button !== 0 || !(e.shiftKey || e.ctrlKey || e.metaKey)) return;
                if (e.target !== renderer.domElement) return;
                if (!this.canPickInViewport()) return;
                if (this.transformControl && this.transformControl.axis) return;   // sedang di atas gizmo
                e.stopPropagation();
                e.preventDefault();
                this.startMarquee(e);
            }, true);
            // 3b. Klik (tanpa seret) di area kosong = batal pilih, seperti editor profesional
            viewport.addEventListener('pointerdown', (e) => {
                if (e.button !== 0 || e.target !== renderer.domElement) return;
                this._clickStart = { x: e.clientX, y: e.clientY, gizmo: !!(this.transformControl && this.transformControl.axis) };
            });
            viewport.addEventListener('pointerup', (e) => {
                const st = this._clickStart; this._clickStart = null;
                if (!st || e.button !== 0 || st.gizmo || Math.hypot(e.clientX - st.x, e.clientY - st.y) > 4) return;
                if (!this.canPickInViewport() || this.selection.size === 0) return;
                if (this.pickAt(e.clientX, e.clientY) === -1) this.selectObject(-1);
            });

            // 3. Click to Select Asset directly in 3D Viewport
            viewport.addEventListener('pointerdown', (e) => {
                if (e.button !== 0) return; // Klik kiri saja
                if (typeof isPlayMode !== 'undefined' && isPlayMode) return;
                if (this.isDraggingGizmo) return;

                // Jangan intercept jika kuas terrain/pohon sedang aktif
                const isAnyBrushActive = (
                    (typeof selectTerrainMode !== 'undefined' && selectTerrainMode.value !== 'none') ||
                    (typeof selectRoadBrush !== 'undefined' && selectRoadBrush.value !== 'none') ||
                    (typeof selectTreeMode !== 'undefined' && selectTreeMode.value !== 'none')
                );
                if (isAnyBrushActive || (window.isSpawnerToolActive && window.isSpawnerToolActive())) return;

                const rect = renderer.domElement.getBoundingClientRect();
                this.mousePos.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
                this.mousePos.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

                this.raycaster.setFromCamera(this.mousePos, camera);
                const intersects = this.raycaster.intersectObjects(this.containerGroup.children, true);

                if (intersects.length > 0) {
                    const hit = intersects[0].object;
                    const hitIdx = this.findAssetIndexFromChild(hit);
                    if (hitIdx !== -1) {
                        this.selectObject(hitIdx);
                    }
                }
            });
        }

        window.addEventListener('keydown', (e) => { if (e.key === 'Alt') this._altHeld = true; });
        window.addEventListener('keyup', (e) => { if (e.key === 'Alt') this._altHeld = false; });
        window.addEventListener('blur', () => { this._altHeld = false; });

        // 4. Desktop Blender-style Hotkeys
        window.addEventListener('keydown', (e) => {
            if (typeof isPlayMode !== 'undefined' && isPlayMode) return;
            const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

            const key = e.key.toLowerCase();
            // Ctrl+D / Shift+D: duplikat semua objek terpilih
            if (key === 'd' && (e.shiftKey || e.ctrlKey || e.metaKey)) {
                if (this.selection.size) { e.preventDefault(); this.duplicateSelection(); }
                return;
            }
            // Ctrl+A: pilih semua objek impor
            if (key === 'a' && (e.ctrlKey || e.metaKey) && !e.shiftKey) {
                if (this.importedObjectsList.length && this.canPickInViewport()) {
                    e.preventDefault();
                    this.setSelection(this.importedObjectsList.slice());
                }
                return;
            }
            if (e.ctrlKey || e.metaKey || e.altKey) return;   // Ctrl+S, Ctrl+Z, dll. milik pintasan lain
            if (key === 'm') {
                e.preventDefault();
                this.setSnapMode(this.snapMode === 'snap' ? 'free' : 'snap');
                return;
            }

            if (this.selectedIndex < 0 && !this.selection.size) return;

            if (e.key === 'Delete' || key === 'x') {
                e.preventDefault();
                this.deleteSelection();
                return;
            }

            // Transform mode shortcuts: G/W for Move, R/E for Rotate, S for Scale
            if (e.key === 'g' || e.key === 'G' || e.key === 'w' || e.key === 'W') {
                this.setGizmoMode('translate');
            } else if (e.key === 'r' || e.key === 'R' || e.key === 'e' || e.key === 'E') {
                this.setGizmoMode('rotate');
            } else if (e.key === 's' || e.key === 'S') {
                this.setGizmoMode('scale');
            } else if (e.key === 'f' || e.key === 'F') {
                this.focusObject(this.selectedIndex);
            } else if (e.key === 'Delete' || e.key === 'x' || e.key === 'X') {
                this.deleteObject(this.selectedIndex);
            } else if (e.key === 'Escape') {
                this.selectObject(-1);
            }
        });
    }

    findAssetIndexFromChild(childObj) {
        let current = childObj;
        while (current && current.parent && current.parent !== this.containerGroup) {
            current = current.parent;
        }
        for (let i = 0; i < this.importedObjectsList.length; i++) {
            if (this.importedObjectsList[i].root === current) return i;
        }
        return -1;
    }

    setupGLTFLoader() {
        if (typeof THREE.GLTFLoader === 'undefined') return null;
        const loader = new THREE.GLTFLoader();
        if (typeof THREE.DRACOLoader !== 'undefined') {
            const dracoLoader = new THREE.DRACOLoader();
            dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.4.3/');
            loader.setDRACOLoader(dracoLoader);
            this.dracoLoader = dracoLoader;
        }
        return loader;
    }

    importFile(file) {
        if (!file) return;

        if (!this.gltfLoader) {
            this.gltfLoader = this.setupGLTFLoader();
            if (!this.gltfLoader) {
                alert('THREE.GLTFLoader belum terpasang di runtime.');
                return;
            }
        } else if (!this.dracoLoader && typeof THREE.DRACOLoader !== 'undefined') {
            const dracoLoader = new THREE.DRACOLoader();
            dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.4.3/');
            this.gltfLoader.setDRACOLoader(dracoLoader);
            this.dracoLoader = dracoLoader;
        }

        const reader = new FileReader();
        reader.onload = (e) => this.processImport(e.target.result, file.name);
        reader.readAsArrayBuffer(file);
    }

    parseBuffer(arrayBuffer) {
        return new Promise((resolve, reject) => this.gltfLoader.parse(arrayBuffer, '', resolve, reject));
    }

    // Parse -> dialog opsi (kompres ya/tidak) -> kompres -> simpan ke project -> masuk scene
    async processImport(rawBuffer, fileName) {
        if (window.MeshoptDecoder) {
            await window.MeshoptDecoder.ready;
            this.gltfLoader.setMeshoptDecoder(window.MeshoptDecoder);
        }
        let gltf;
        try {
            gltf = await this.parseBuffer(rawBuffer);
        } catch (error) {
            console.error('[GLBImporter] Gagal mem-parse file GLB:', error);
            alert('Gagal memproses file 3D GLB. Pastikan file valid.');
            return;
        }

        const mc = window.PandoraModelCompress;
        let finalBuffer = rawBuffer;
        if (mc) {
            const opts = await mc.askOptions(fileName, rawBuffer.byteLength, mc.analyze(gltf.scene, gltf.animations));
            if (!opts) return; // dibatalkan
            if (opts.compress) {
                const dlg = mc.progress('Kompres Model 3D');
                try {
                    const res = await mc.compress(gltf.scene, gltf.animations, opts, (v, t) => dlg.update(v, t));
                    if (res.buffer && res.buffer.byteLength < rawBuffer.byteLength) {
                        finalBuffer = res.buffer;
                        // Scene di memori sudah sama dengan hasil kompres, tidak perlu parse ulang
                        console.info(`[GLBImporter] ${fileName}: ${mc.fmtBytes(rawBuffer.byteLength)} -> ${mc.fmtBytes(finalBuffer.byteLength)}, segitiga ${res.triangles.before} -> ${res.triangles.after}`);
                    } else {
                        // Hasil tidak lebih kecil atau export gagal: pakai file asli, scene dikembalikan dari file asli
                        dlg.update(0.85, 'File asli sudah ringkas, memakai file asli');
                        gltf = await this.parseBuffer(rawBuffer);
                    }
                } catch (err) {
                    console.warn('[GLBImporter] Kompres gagal, memakai file asli:', err);
                    gltf = await this.parseBuffer(rawBuffer);
                }
                dlg.update(0.9, 'Menyimpan ke project');
                this.lastCompress = { before: rawBuffer.byteLength, after: finalBuffer.byteLength };
                const storedFile = await this.storeModelFile(finalBuffer, fileName);
                dlg.close();
                this.finishImport(gltf, fileName, storedFile);
                return;
            }
        }
        const storedFile = await this.storeModelFile(finalBuffer, fileName);
        this.finishImport(gltf, fileName, storedFile);
    }

    finishImport(gltf, fileName, storedFile) {
        if (storedFile && window.PandoraAssetLibrary) PandoraAssetLibrary.refresh();
        this.handleLoadedGLTF(gltf, fileName, storedFile);
        if (this.lastCompress && window.PandoraAssetLibrary) {
            const mc = window.PandoraModelCompress;
            PandoraAssetLibrary.toast(`Dikompres: ${mc.fmtBytes(this.lastCompress.before)} → ${mc.fmtBytes(this.lastCompress.after)}`);
        }
        this.lastCompress = null;
    }

    // Tanpa file di project, objek hanya hidup sampai halaman ditutup dan tidak bisa ikut ke build
    async storeModelFile(arrayBuffer, originalName = '') {
        try {
            return await window.PandoraModelUpload.upload(arrayBuffer, null, originalName);
        } catch (err) {
            console.error('[GLBImporter] Gagal menyimpan file model:', err);
            alert('File 3D gagal disimpan ke project, jadi tidak akan tersimpan bersama map: ' + err.message);
            return null;
        }
    }

    handleLoadedGLTF(gltf, fileName, storedFile = null) {
        const model = gltf.scene;
        if (!model) return;
        if (window.PandoraCityRuntime) PandoraCityRuntime.prepare(model);
        if (window.PandoraChinaRuntime) PandoraChinaRuntime.prepare(model);

        model.traverse((child) => {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
                if (child.material) {
                    child.material.side = THREE.DoubleSide;
                }
            }
        });

        const rootGroup = new THREE.Group();
        const cleanName = fileName.replace(/\.[^/.]+$/, "");
        rootGroup.name = `GLB_${cleanName}_${Date.now()}`;

        // Compute Bounding Box & Center Pivot at bottom
        const bbox = new THREE.Box3().setFromObject(model);
        const size = bbox.getSize(new THREE.Vector3());
        const center = bbox.getCenter(new THREE.Vector3());

        // Center model so bottom rests on Y=0
        model.position.set(-center.x, -bbox.min.y, -center.z);
        rootGroup.add(model);

        // Auto-scale normalized (kecuali aset berskala asli dari City Kit)
        const maxDim = Math.max(size.x, size.y, size.z);
        const flags = window.PandoraImportedObjects ? PandoraImportedObjects.assetFlags(model) : {};
        let defaultScale = 1.0;
        if (flags.realScale) {
            defaultScale = 1.0;
        } else if (maxDim > 8.0) {
            defaultScale = 3.5 / maxDim;
        } else if (maxDim < 0.25) {
            defaultScale = 1.2 / maxDim;
        }
        rootGroup.scale.setScalar(defaultScale);

        // Position at Camera Focus Point on terrain
        const targetX = (typeof controls !== 'undefined' && controls.target) ? controls.target.x : 0;
        const targetZ = (typeof controls !== 'undefined' && controls.target) ? controls.target.z : 0;
        const groundY = (typeof getTerrainHeightFast === 'function') ? getTerrainHeightFast(targetX, targetZ) : 0;
        rootGroup.position.set(targetX, groundY, targetZ);

        this.containerGroup.add(rootGroup);

        const colRadius = Math.max(size.x, size.z) * defaultScale * 0.55;
        const colHeight = size.y * defaultScale;

        let mixer = null;
        if (gltf.animations && gltf.animations.length > 0) {
            mixer = new THREE.AnimationMixer(model);
            gltf.animations.forEach((clip) => {
                mixer.clipAction(clip).play();
            });
        }

        const assetRecord = {
            id: `glb_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            name: cleanName,
            file: storedFile,
            root: rootGroup,
            model: model,
            baseSize: { x: size.x, y: size.y, z: size.z },
            scale: defaultScale,
            rotY: 0,
            hasCollision: !flags.noCollision,
            isSittable: false,
            isDraggable: false,
            seatYawOffset: 0,
            collisionRadius: Math.max(0.35, colRadius),
            collisionHeight: Math.max(0.6, colHeight),
            gltfAnimations: gltf.animations || [],
            mixer: mixer
        };

        this.importedObjectsList.push(assetRecord);
        window.importedObjectsList = this.importedObjectsList;
        if (storedFile && window.PandoraImportedObjects) {
            PandoraImportedObjects.restoreMissing(cleanName, assetRecord, { scene: model.clone(true), animations: gltf.animations || [] });
        }
        this.selectObject(this.importedObjectsList.indexOf(assetRecord));
    }

    // Asset Library: pakai file yang sudah ada di project tanpa upload ulang.
    // point (opsional) = titik di tanah tempat asset dijatuhkan dari Asset Browser.
    async addFromLibrary(file, name, point = null) {
        if (!file || !window.PandoraImportedObjects) return null;
        let loaded;
        try {
            loaded = await PandoraImportedObjects.loadModel(file);
        } catch (err) {
            console.error('[GLBImporter] Gagal memuat asset library:', err);
            if (typeof PandoraToast !== 'undefined') PandoraToast.show('Gagal memuat asset: ' + name, 'error');
            return null;
        }
        const baseName = String(name || 'Asset').replace(/\.\d{3}$/, '');
        const taken = this.importedObjectsList.filter(item => item.name.replace(/\.\d{3}$/, '') === baseName).length;
        const finalName = taken > 0 ? `${baseName}.${String(taken).padStart(3, '0')}` : baseName;

        const record = PandoraImportedObjects.createRecord(loaded.scene, loaded.animations, finalName, file);
        const flags = PandoraImportedObjects.assetFlags(loaded.scene);
        const maxDim = Math.max(record.baseSize.x, record.baseSize.y, record.baseSize.z);
        let scaleVal = 1.0;
        // Aset City Kit sudah berskala meter asli: jangan dikecilkan/dibesarkan otomatis
        if (!flags.realScale) {
            if (maxDim > 8.0) scaleVal = 3.5 / maxDim;
            else if (maxDim > 0 && maxDim < 0.25) scaleVal = 1.2 / maxDim;
        }

        const tx = point ? point.x : ((typeof controls !== 'undefined' && controls.target) ? controls.target.x : 0);
        const tz = point ? point.z : ((typeof controls !== 'undefined' && controls.target) ? controls.target.z : 0);
        const ty = point ? point.y : ((typeof getTerrainHeightFast === 'function') ? getTerrainHeightFast(tx, tz) : 0);
        PandoraImportedObjects.placeRecord(record, { posX: tx, posY: ty, posZ: tz, rotY: 0, scale: scaleVal, hasCollision: !flags.noCollision });

        this.containerGroup.add(record.root);
        this.importedObjectsList.push(record);
        window.importedObjectsList = this.importedObjectsList;
        this.selectObject(this.importedObjectsList.length - 1);
        return record;
    }

    // Titik di tanah di bawah kursor (untuk drop dari Asset Browser)
    groundPointAt(clientX, clientY) {
        const rect = renderer.domElement.getBoundingClientRect();
        this.mousePos.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        this.mousePos.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.mousePos, camera);
        if (typeof ground !== 'undefined' && ground) {
            const hit = this.raycaster.intersectObject(ground)[0];
            if (hit) return hit.point;
        }
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
        const p = new THREE.Vector3();
        return this.raycaster.ray.intersectPlane(plane, p) ? p : null;
    }

    /* ===================================================================
       DUPLICATION FEATURE (Blender Shift+D)
       Clones hierarchy, deep clones materials, keeps collision settings,
       increments name (e.g. tree.001), offsets position, and auto-selects.
       =================================================================== */
    duplicateObject(idx) {
        if (idx < 0 || idx >= this.importedObjectsList.length) return null;
        const source = this.importedObjectsList[idx];
        if (!source || !source.root || !source.model) return null;

        // 1. Deep clone the model hierarchy
        const clonedModel = source.model.clone(true);
        clonedModel.traverse((child) => {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
                if (child.material) {
                    if (Array.isArray(child.material)) {
                        child.material = child.material.map(m => m.clone());
                    } else {
                        child.material = child.material.clone();
                    }
                    child.material.side = THREE.DoubleSide;
                }
            }
        });

        // 2. Compute Blender-style increment name: "Model.001", "Model.002", etc.
        const baseName = source.name.replace(/\.\d{3}$/, '');
        let maxIdx = 0;
        this.importedObjectsList.forEach(item => {
            if (item.name.startsWith(baseName)) {
                const match = item.name.match(/\.(\d{3})$/);
                if (match) {
                    const n = parseInt(match[1], 10);
                    if (n > maxIdx) maxIdx = n;
                } else if (item.name === baseName && maxIdx === 0) {
                    maxIdx = 0;
                }
            }
        });
        const nextNum = String(maxIdx + 1).padStart(3, '0');
        const newName = `${baseName}.${nextNum}`;

        // 3. Create Root Group and position slightly offset (+1.5m X & Z)
        const newRoot = new THREE.Group();
        newRoot.name = `GLB_${newName}_${Date.now()}`;
        newRoot.add(clonedModel);

        newRoot.scale.copy(source.root.scale);
        newRoot.rotation.copy(source.root.rotation);

        const offsetX = 1.5;
        const offsetZ = 1.5;
        const targetX = source.root.position.x + offsetX;
        const targetZ = source.root.position.z + offsetZ;
        // Keep source Y height (even if sub-surface / negative)
        newRoot.position.set(targetX, source.root.position.y, targetZ);

        this.containerGroup.add(newRoot);

        // 4. Clone AnimationMixer if animations exist
        let mixer = null;
        if (source.gltfAnimations && source.gltfAnimations.length > 0) {
            mixer = new THREE.AnimationMixer(clonedModel);
            source.gltfAnimations.forEach((clip) => {
                mixer.clipAction(clip).play();
            });
        }

        const newRecord = {
            id: `glb_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            name: newName,
            file: source.file,
            root: newRoot,
            model: clonedModel,
            baseSize: { ...source.baseSize },
            scale: source.scale,
            rotY: source.rotY,
            hasCollision: source.hasCollision,
            isSittable: !!source.isSittable,
            isDraggable: !!source.isDraggable,
            seatYawOffset: source.seatYawOffset || 0,
            collisionRadius: source.collisionRadius,
            collisionHeight: source.collisionHeight,
            gltfAnimations: source.gltfAnimations || [],
            mixer: mixer
        };

        this.importedObjectsList.push(newRecord);
        window.importedObjectsList = this.importedObjectsList;

        // Auto-select duplicate and set to Translate mode
        const newIdx = this.importedObjectsList.length - 1;
        this.selectObject(newIdx);
        this.setGizmoMode('translate');

        return newRecord;
    }

    /* ===================================================================
       MODE TEMPEL (SNAP): saat digeser, sisi kotak objek terpilih ditarik ke sisi objek lain
       yang berjarak < snapDistance -> lantai, dinding, pagar menempel rapat tanpa celah.
       Juga meratakan tepi (min-min / max-max) dan menumpuk (dasar ke puncak) pada sumbu Y.
       =================================================================== */
    setSnapMode(mode) {
        this.snapMode = mode === 'free' ? 'free' : 'snap';
        try { localStorage.setItem('pandora_snap_mode', this.snapMode); } catch (e) { }
        this.renderUI();
    }

    snapActive() {
        return (this.snapMode === 'snap') !== !!this._altHeld;
    }

    prepareSnap() {
        this._snapBoxes = null;
        if (this.currentGizmoMode !== 'translate') return;
        const sel = this.selection;
        const boxes = [];
        this.importedObjectsList.forEach(r => {
            if (sel.has(r) || !r.root || !r.root.visible || !r.root.parent) return;
            r.root.updateMatrixWorld(true);
            const b = new THREE.Box3().setFromObject(r.root);
            if (!b.isEmpty()) boxes.push(b);
        });
        this._snapBoxes = boxes;
    }

    selectionBox() {
        const box = new THREE.Box3();
        this.selectedRecords().forEach(r => { r.root.updateMatrixWorld(true); box.union(new THREE.Box3().setFromObject(r.root)); });
        return box;
    }

    applySnap() {
        if (!this.snapActive() || this.currentGizmoMode !== 'translate' || !this._snapBoxes || !this._snapBoxes.length) return;
        const axisName = (this.transformControl && this.transformControl.axis) || '';
        const axes = ['x', 'y', 'z'].filter(a => axisName.indexOf(a.toUpperCase()) >= 0);
        if (!axes.length) return;
        const S = this.selectionBox();
        if (S.isEmpty()) return;
        const thr = this.snapDistance;
        const near = S.clone().expandByScalar(thr * 1.5);
        const gap = (B, a) => Math.max(B.min[a] - S.max[a], S.min[a] - B.max[a]);   // <0 = bertumpuk
        const delta = new THREE.Vector3();
        axes.forEach(a => {
            const others = ['x', 'y', 'z'].filter(b => b !== a);
            let best = thr, d = 0;
            const tryD = (v) => { if (Math.abs(v) < best) { best = Math.abs(v); d = v; } };
            this._snapBoxes.forEach(B => {
                if (!B.intersectsBox(near)) return;
                // Sisi ke sisi: hanya bila kedua kotak saling berhadapan (bertumpuk di dua sumbu lain)
                if (others.every(b => gap(B, b) < -0.01)) {
                    tryD(B.max[a] - S.min[a]);
                    tryD(B.min[a] - S.max[a]);
                }
                // Ratakan tepi: bila kotak bersebelahan / berdekatan di sumbu lain
                if (others.every(b => gap(B, b) <= thr)) {
                    tryD(B.min[a] - S.min[a]);
                    tryD(B.max[a] - S.max[a]);
                }
            });
            delta[a] = d;
        });
        if (delta.lengthSq() < 1e-10) return;
        if (this._drag) {
            this.pivot.position.add(delta);
            this.applyGroupTransform();
        } else {
            const rec = this.importedObjectsList[this.selectedIndex];
            if (rec) rec.root.position.add(delta);
        }
        this._snapFlash = performance.now();
    }

    /* ===================================================================
       MULTI-SELEKSI
       =================================================================== */
    canPickInViewport() {
        if (typeof isPlayMode !== 'undefined' && isPlayMode) return false;
        const brush = (
            (typeof selectTerrainMode !== 'undefined' && selectTerrainMode.value !== 'none') ||
            (typeof selectRoadBrush !== 'undefined' && selectRoadBrush.value !== 'none') ||
            (typeof selectTreeMode !== 'undefined' && selectTreeMode.value !== 'none')
        );
        return !brush && !(window.isSpawnerToolActive && window.isSpawnerToolActive());
    }

    pickAt(clientX, clientY) {
        const rect = renderer.domElement.getBoundingClientRect();
        this.mousePos.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        this.mousePos.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.mousePos, camera);
        const hits = this.raycaster.intersectObjects(this.containerGroup.children, true);
        for (const h of hits) {
            const idx = this.findAssetIndexFromChild(h.object);
            if (idx !== -1) return idx;
        }
        return -1;
    }

    selectedRecords() {
        return this.importedObjectsList.filter(r => this.selection.has(r));
    }

    isSelected(idx) {
        return this.selection.has(this.importedObjectsList[idx]);
    }

    // records = daftar record terpilih; active = record untuk panel properti (default: terakhir)
    setSelection(records, active) {
        records = records.filter(Boolean);
        this.selection = new Set(records);
        const act = active && this.selection.has(active) ? active : records[records.length - 1];
        this.selectedIndex = act ? this.importedObjectsList.indexOf(act) : -1;
        this.updateAttach();
        this.updateHelpers();
        this.renderUI();
    }

    // additive = Shift/Ctrl: tambah bila belum terpilih, lepas bila sudah
    selectObject(idx, additive = false) {
        const rec = this.importedObjectsList[idx];
        if (!additive) { this.setSelection(rec ? [rec] : [], rec); return; }
        if (!rec) return;
        const recs = this.selectedRecords();
        if (this.selection.has(rec)) this.setSelection(recs.filter(r => r !== rec));
        else this.setSelection(recs.concat([rec]), rec);
    }

    onRowClick(e, idx) {
        if (e && e.shiftKey && this.selectedIndex >= 0) {
            // Shift di outliner: pilih rentang dari objek aktif
            const a = Math.min(this.selectedIndex, idx), b = Math.max(this.selectedIndex, idx);
            const range = this.importedObjectsList.slice(a, b + 1);
            const set = new Set(this.selectedRecords().concat(range));
            this.setSelection([...set], this.importedObjectsList[idx]);
        } else {
            this.selectObject(idx, !!(e && (e.ctrlKey || e.metaKey)));
        }
    }

    updateAttach() {
        if (!this.transformControl) return;
        const recs = this.selectedRecords();
        if (recs.length === 0) { this.transformControl.detach(); return; }
        if (recs.length === 1) {
            this.transformControl.attach(recs[0].root);
        } else {
            // Pivot di tengah-bawah kelompok
            const c = new THREE.Vector3();
            let minY = Infinity;
            recs.forEach(r => { c.add(r.root.position); minY = Math.min(minY, r.root.position.y); });
            c.divideScalar(recs.length);
            if (!this.pivot.parent) scene.add(this.pivot);
            this.pivot.position.set(c.x, minY, c.z);
            this.pivot.quaternion.identity();
            this.pivot.scale.set(1, 1, 1);
            this.pivot.updateMatrixWorld(true);
            this.transformControl.attach(this.pivot);
        }
        this.transformControl.setMode(this.currentGizmoMode);
    }

    applyGroupTransform() {
        const p = this.pivot;
        if (this.currentGizmoMode === 'scale') {
            // Objek impor hanya berskala seragam: ikut sumbu yang paling banyak berubah
            const v = [p.scale.x, p.scale.y, p.scale.z].reduce((m, x) => Math.abs(x - 1) > Math.abs(m - 1) ? x : m, 1);
            p.scale.setScalar(Math.max(0.02, v));
        }
        p.updateMatrixWorld(true);
        const parentInv = new THREE.Matrix4().copy(this.containerGroup.matrixWorld).invert();
        const m = new THREE.Matrix4();
        this._drag.forEach(({ r, rel }) => {
            m.multiplyMatrices(p.matrixWorld, rel).premultiply(parentInv);
            m.decompose(r.root.position, r.root.quaternion, r.root.scale);
            const s = Math.max(0.02, (r.root.scale.x + r.root.scale.y + r.root.scale.z) / 3);
            r.root.scale.setScalar(s);
            const idx = this.importedObjectsList.indexOf(r);
            if (idx >= 0) this.syncUIFromTransform(idx);
        });
    }

    updateHelpers() {
        const want = this.selection.size > 1 ? this.selectedRecords() : [];
        this.boxHelpers.forEach((h, r) => {
            if (!want.includes(r)) { if (h.parent) h.parent.remove(h); h.geometry.dispose(); this.boxHelpers.delete(r); }
        });
        want.forEach(r => {
            let h = this.boxHelpers.get(r);
            if (!h) {
                h = new THREE.BoxHelper(r.root, 0xffa040);
                h.userData.noWeather = true;
                h.raycast = () => {};
                scene.add(h);
                this.boxHelpers.set(r, h);
            }
            h.update();
        });
        this.updateSeatHelper();
    }

    // Pratinjau visual titik duduk & arah hadap di viewport Studio saat objek Sittable dipilih
    updateSeatHelper() {
        const play = typeof isPlayMode !== 'undefined' && isPlayMode;
        const item = (!play && this.selection.size <= 1 && this.selectedIndex >= 0)
            ? this.importedObjectsList[this.selectedIndex] : null;
        const RS = window.PandoraRockSeat;
        const info = (item && item.isSittable && RS && RS.analyzeObjectSeat) ? RS.analyzeObjectSeat(item) : null;
        if (!info) {
            if (this.seatHelper) this.seatHelper.visible = false;
            return;
        }
        if (!this.seatHelper) {
            const g = new THREE.Group();
            g.name = 'SeatPreviewHelper';
            g.userData.noWeather = true;
            const ringGeo = new THREE.RingGeometry(0.14, 0.19, 32);
            ringGeo.rotateX(-Math.PI / 2);
            const mat = new THREE.MeshBasicMaterial({ color: 0x38d8ff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthTest: false });
            const ring = new THREE.Mesh(ringGeo, mat);
            ring.renderOrder = 999;
            ring.raycast = () => {};
            const dotGeo = new THREE.CircleGeometry(0.055, 20);
            dotGeo.rotateX(-Math.PI / 2);
            const dot = new THREE.Mesh(dotGeo, mat);
            dot.renderOrder = 999;
            dot.raycast = () => {};
            // Panah arah hadap duduk (+Z lokal grup)
            const shaftGeo = new THREE.PlaneGeometry(0.045, 0.34);
            shaftGeo.rotateX(-Math.PI / 2);
            shaftGeo.translate(0, 0, 0.22);
            const shaft = new THREE.Mesh(shaftGeo, mat);
            shaft.renderOrder = 999;
            shaft.raycast = () => {};
            const headGeo = new THREE.BufferGeometry();
            headGeo.setAttribute('position', new THREE.Float32BufferAttribute([
                0, 0, 0.50,
                -0.11, 0, 0.34,
                0.11, 0, 0.34
            ], 3));
            const head = new THREE.Mesh(headGeo, mat);
            head.renderOrder = 999;
            head.raycast = () => {};
            const arrow = new THREE.Group();
            arrow.add(shaft, head);
            g.add(ring, dot, arrow);
            g.userData.arrow = arrow;
            scene.add(g);
            this.seatHelper = g;
        }
        const sc = info.scale || 1;
        const along = info.hasBackrest
            ? Math.max(info.backrestWall + 0.13, Math.min(info.frontCoord - 0.14, info.frontCoord - 0.32))
            : 0;
        const side = (info.minSide + info.maxSide) * 0.5;
        const pos = new THREE.Vector3(
            (info.seatCX + info.localFx * along + info.localRx * side) / sc,
            (info.seatLocalY + 0.015) / sc,
            (info.seatCZ + info.localFz * along + info.localRz * side) / sc
        ).applyMatrix4(item.root.matrixWorld);
        this.seatHelper.position.copy(pos);
        this.seatHelper.rotation.set(0, info.worldYaw, 0);
        this.seatHelper.userData.arrow.visible = !!info.hasBackrest;
        this.seatHelper.visible = true;
    }

    // Kotak seleksi (Shift/Ctrl + seret). Tanpa seret = klik tambah/kurangi satu objek. Alt + seret = kurangi.
    startMarquee(e) {
        const host = renderer.domElement.parentElement || document.body;
        const hostRect = host.getBoundingClientRect();
        const x0 = e.clientX, y0 = e.clientY;
        const remove = e.altKey;
        let box = null;
        const onMove = (ev) => {
            if (!box && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
            if (!box) {
                box = document.createElement('div');
                box.className = 'gi-marquee';
                box.style.cssText = 'position:absolute;z-index:50;pointer-events:none;border:1px solid #ffa040;background:rgba(255,160,64,0.12);';
                if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
                host.appendChild(box);
            }
            const l = Math.min(x0, ev.clientX) - hostRect.left, t = Math.min(y0, ev.clientY) - hostRect.top;
            box.style.left = l + 'px'; box.style.top = t + 'px';
            box.style.width = Math.abs(ev.clientX - x0) + 'px'; box.style.height = Math.abs(ev.clientY - y0) + 'px';
        };
        const onUp = (ev) => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            if (!box) {
                const idx = this.pickAt(ev.clientX, ev.clientY);
                if (idx !== -1) this.selectObject(idx, true);
                return;
            }
            box.remove();
            const rect = renderer.domElement.getBoundingClientRect();
            const L = Math.min(x0, ev.clientX), R = Math.max(x0, ev.clientX), T = Math.min(y0, ev.clientY), B = Math.max(y0, ev.clientY);
            const bb = new THREE.Box3(), v = new THREE.Vector3();
            const inside = this.importedObjectsList.filter(r => {
                if (!r.root || !r.root.visible) return false;
                bb.setFromObject(r.root);
                bb.getCenter(v).project(camera);
                if (v.z < -1 || v.z > 1) return false;
                const sx = rect.left + (v.x + 1) / 2 * rect.width, sy = rect.top + (1 - v.y) / 2 * rect.height;
                return sx >= L && sx <= R && sy >= T && sy <= B;
            });
            const cur = this.selectedRecords();
            if (remove) this.setSelection(cur.filter(r => !inside.includes(r)));
            else this.setSelection([...new Set(cur.concat(inside))]);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
    }

    nextCopyName(name) {
        const baseName = name.replace(/\.\d{3}$/, '');
        let maxIdx = 0;
        this.importedObjectsList.forEach(item => {
            if (item.name.replace(/\.\d{3}$/, '') !== baseName) return;
            const match = item.name.match(/\.(\d{3})$/);
            if (match) maxIdx = Math.max(maxIdx, parseInt(match[1], 10));
        });
        return `${baseName}.${String(maxIdx + 1).padStart(3, '0')}`;
    }

    // Duplikat semua objek terpilih (geser 1.5 m), lalu salinan menjadi pilihan baru
    async duplicateSelection() {
        const recs = this.selectedRecords();
        if (!recs.length || this._duplicating) return;
        this._duplicating = true;
        if (typeof saveState === 'function') saveState();
        const out = [];
        try {
            for (const src of recs) {
                let rec = null;
                if (src.file && window.PandoraImportedObjects) {
                    const loaded = await PandoraImportedObjects.loadModel(src.file);
                    rec = PandoraImportedObjects.createRecord(loaded.scene, loaded.animations, this.nextCopyName(src.name), src.file);
                    PandoraImportedObjects.placeRecord(rec, {
                        posX: src.root.position.x + 1.5, posY: src.root.position.y, posZ: src.root.position.z + 1.5,
                        rotX: src.root.rotation.x, rotY: src.rotY || 0, rotZ: src.root.rotation.z,
                        scale: src.scale || 1, hasCollision: src.hasCollision,
                        isSittable: !!src.isSittable, isDraggable: !!src.isDraggable, seatYawOffset: src.seatYawOffset || 0
                    });
                    rec.root.quaternion.copy(src.root.quaternion);
                    this.containerGroup.add(rec.root);
                    this.importedObjectsList.push(rec);
                } else {
                    rec = this.duplicateObject(this.importedObjectsList.indexOf(src));
                }
                if (rec) out.push(rec);
            }
        } catch (err) {
            console.error('[GLBImporter] Gagal menduplikat:', err);
        }
        this._duplicating = false;
        window.importedObjectsList = this.importedObjectsList;
        this.currentGizmoMode = 'translate';
        this.setSelection(out);
    }

    deleteSelection() {
        const recs = this.selectedRecords();
        if (!recs.length) return;
        if (typeof saveState === 'function') saveState();
        this.selection.clear();
        recs.forEach(r => { const i = this.importedObjectsList.indexOf(r); if (i >= 0) this.deleteObject(i, true); });
        this.setSelection([]);
    }

    groundSelection() {
        const recs = this.selectedRecords();
        if (!recs.length) return;
        if (typeof saveState === 'function') saveState();
        recs.forEach(r => this.groundToTerrain(this.importedObjectsList.indexOf(r)));
        this.updateAttach();
        this.updateHelpers();
    }

    // Undo/redo (history.js): ingat record + transform; objek terhapus dikembalikan utuh
    captureImported() {
        return this.importedObjectsList.map(r => ({
            r, p: r.root.position.clone(), q: r.root.quaternion.clone(), s: r.root.scale.x,
            rotY: r.rotY, scale: r.scale, hasCollision: r.hasCollision,
            isSittable: !!r.isSittable, isDraggable: !!r.isDraggable, seatYawOffset: r.seatYawOffset || 0
        }));
    }

    restoreImported(snap) {
        if (!Array.isArray(snap)) return;
        const keep = new Set(snap.map(e => e.r));
        this.importedObjectsList.forEach(r => { if (!keep.has(r) && r.root.parent) r.root.parent.remove(r.root); });
        this.importedObjectsList.length = 0;
        snap.forEach(e => {
            const r = e.r;
            if (!r.root.parent) this.containerGroup.add(r.root);
            r.root.position.copy(e.p);
            r.root.quaternion.copy(e.q);
            r.root.scale.setScalar(e.s);
            r.rotY = e.rotY; r.scale = e.scale; r.hasCollision = e.hasCollision;
            r.isSittable = !!e.isSittable; r.isDraggable = !!e.isDraggable; r.seatYawOffset = e.seatYawOffset || 0;
            r._meshCollider = null;
            r._seatInfo = null;
            this.importedObjectsList.push(r);
        });
        window.importedObjectsList = this.importedObjectsList;
        this.setSelection(this.selectedRecords());
    }

    setGizmoMode(mode) {
        this.currentGizmoMode = mode;
        if (this.transformControl) {
            this.transformControl.setMode(mode);
        }
        this.renderUI();
    }

    setPosition(idx, axis, value) {
        const item = this.importedObjectsList[idx];
        if (!item || !item.root) return;
        const numVal = parseFloat(value);
        if (isNaN(numVal)) return;

        item.root.position[axis] = numVal;
        this.syncUIFromTransform(idx);
    }

    groundToTerrain(idx) {
        const item = this.importedObjectsList[idx];
        if (!item || !item.root) return;
        const px = item.root.position.x;
        const pz = item.root.position.z;
        const gy = (typeof getTerrainHeightFast === 'function') ? getTerrainHeightFast(px, pz) : 0;
        item.root.position.y = Math.round(gy * 100) / 100;
        this.syncUIFromTransform(idx);
    }

    focusObject(idx) {
        const item = this.importedObjectsList[idx];
        if (!item || !item.root) return;
        if (typeof controls !== 'undefined' && controls.target) {
            controls.target.copy(item.root.position);
            if (typeof camera !== 'undefined') {
                const offset = new THREE.Vector3(3.5, 2.5, 3.5);
                camera.position.copy(item.root.position).add(offset);
                camera.lookAt(item.root.position);
            }
        }
    }

    setCollision(idx, enabled) {
        if (!this.importedObjectsList[idx]) return;
        this.importedObjectsList[idx].hasCollision = enabled;
        this.renderUI();
    }

    setSittable(idx, enabled) {
        const item = this.importedObjectsList[idx];
        if (!item) return;
        if (typeof saveState === 'function') saveState();
        item.isSittable = !!enabled;
        item._seatInfo = null;
        this.updateSeatHelper();
        this.renderUI();
    }

    setDraggable(idx, enabled) {
        const item = this.importedObjectsList[idx];
        if (!item) return;
        if (typeof saveState === 'function') saveState();
        item.isDraggable = !!enabled;
        if (item.isDraggable && !item.hasCollision) item.hasCollision = true;
        item._dragVelX = 0;
        item._dragVelZ = 0;
        item._dragBaseYOff = null;
        this.renderUI();
    }

    setSeatYawOffset(idx, deg) {
        const item = this.importedObjectsList[idx];
        if (!item) return;
        if (typeof saveState === 'function') saveState();
        item.seatYawOffset = ((deg % 360) + 360) % 360;
        item._seatInfo = null;
        this.updateSeatHelper();
        this.renderUI();
    }

    setScale(idx, scaleVal) {
        const item = this.importedObjectsList[idx];
        if (!item) return;
        scaleVal = Math.max(0.02, scaleVal);
        item.scale = scaleVal;
        item.root.scale.setScalar(scaleVal);
        item.collisionRadius = Math.max(0.35, Math.max(item.baseSize.x, item.baseSize.z) * scaleVal * 0.55);
        item.collisionHeight = Math.max(0.6, item.baseSize.y * scaleVal);
        item._seatInfo = null;
        if (item.isSittable) this.updateSeatHelper();
        this.syncUIFromTransform(idx);
    }

    setRotationY(idx, rotDeg) {
        const item = this.importedObjectsList[idx];
        if (!item) return;
        item.rotY = rotDeg;
        item.root.rotation.y = THREE.MathUtils.degToRad(rotDeg);
        this.syncUIFromTransform(idx);
    }

    deleteObject(idx, batch = false) {
        const item = this.importedObjectsList[idx];
        if (!item) return;
        if (!batch && typeof saveState === 'function') saveState();
        this.selection.delete(item);

        if (this.transformControl && this.selectedIndex === idx) {
            this.transformControl.detach();
        }

        if (item.root && item.root.parent) {
            item.root.parent.remove(item.root);
        }

        // Geometri & material dipakai bersama salinan lain (clone) dan dibutuhkan undo: tidak di-dispose

        this.importedObjectsList.splice(idx, 1);
        window.importedObjectsList = this.importedObjectsList;

        if (batch) return;
        this.setSelection(this.selectedRecords());
    }

    syncUIFromTransform(idx) {
        const item = this.importedObjectsList[idx];
        if (!item || !item.root) return;

        const px = item.root.position.x;
        const py = item.root.position.y;
        const pz = item.root.position.z;
        const scaleVal = item.root.scale.x;
        const rotYDeg = (THREE.MathUtils.radToDeg(item.root.rotation.y) % 360 + 360) % 360;

        item.scale = scaleVal;
        item.rotY = rotYDeg;
        item.collisionRadius = Math.max(0.35, Math.max(item.baseSize.x, item.baseSize.z) * scaleVal * 0.55);
        item.collisionHeight = Math.max(0.6, item.baseSize.y * scaleVal);
        item._seatInfo = null;
        if (item.isSittable) this.updateSeatHelper();

        const inX = document.getElementById(`in-glb-x-${idx}`);
        const inY = document.getElementById(`in-glb-y-${idx}`);
        const inZ = document.getElementById(`in-glb-z-${idx}`);
        const inRot = document.getElementById(`in-glb-rot-${idx}`);
        const inScale = document.getElementById(`in-glb-scale-${idx}`);

        if (inX && document.activeElement !== inX) inX.value = px.toFixed(2);
        if (inY && document.activeElement !== inY) inY.value = py.toFixed(2);
        if (inZ && document.activeElement !== inZ) inZ.value = pz.toFixed(2);
        if (inRot && document.activeElement !== inRot) inRot.value = Math.round(rotYDeg) + '°';
        if (inScale && document.activeElement !== inScale) inScale.value = scaleVal.toFixed(2);
    }

    /* ===================================================================
       DESKTOP BLENDER UI RENDERING
       High-density, Outliner collection list, unified Location XYZ scrubbers,
       Blender toolbar, and interactive mouse scrub events.
       =================================================================== */
    renderUI() {
        const countBadge = document.getElementById('val-glb-count');
        if (countBadge) {
            countBadge.innerText = this.importedObjectsList.length;
        }

        const container = document.getElementById('glb-objects-container');
        if (!container) return;

        const ICON = {
            move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
            rotate: '<path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5"/>',
            scale: '<path d="M4 20V10h10v10zM14 10l6-6M15 4h5v5"/>',
            dup: '<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M16 8V4H4v12h4"/>',
            ground: '<path d="M12 3v11M8 10l4 4 4-4M4 19h16"/>',
            focus: '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
            trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
            mesh: '<path d="M12 4l8 15H4z"/>',
            solid: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
            seat: '<path d="M7 4v9h10M7 13v7M17 13v7M5 9h3M16 9h3"/>',
            drag: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
            magnet: '<path d="M6 4v8a6 6 0 0 0 12 0V4"/><path d="M6 8h4M14 8h4M10 4v8a2 2 0 0 0 4 0V4"/>',
            free: '<path d="M5 12h14M12 5v14"/><circle cx="12" cy="12" r="2.5"/>'
        };
        const ico = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</svg>`;
        const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const sel = this.selectedIndex;
        const hasSel = sel >= 0 && !!this.importedObjectsList[sel];
        const mode = (m, icon, title) => `<button type="button" class="gi-tool${this.currentGizmoMode === m ? ' active' : ''}" onclick="window.glbImporterInstance.setGizmoMode('${m}')" title="${title}">${ico(icon)}</button>`;
        // Tombol aksi tetap tampil (disabled) supaya tata letak tidak bergeser saat seleksi berubah
        const nSel = this.selection.size;
        const act = (icon, fn, title) => `<button type="button" class="gi-tool" ${hasSel || nSel ? `onclick="window.glbImporterInstance.${fn}(${sel})"` : 'disabled'} title="${title}">${ico(icon)}</button>`;

        let html = '<div class="gi">';

        // 1. Outliner objek di scene + alat transform
        html += `
            <div class="gi-panel">
                <div class="gi-panel-head"><span>Objek di Scene</span><span class="gi-dim">${this.importedObjectsList.length}</span></div>
                <div class="gi-toolbar">
                    <div class="gi-tools">
                        ${mode('translate', 'move', 'Geser (G)')}
                        ${mode('rotate', 'rotate', 'Putar (R)')}
                        ${mode('scale', 'scale', 'Skala (S)')}
                    </div>
                    <div class="gi-tools gi-snap">
                        <button type="button" class="gi-tool gi-tool-text${this.snapMode === 'snap' ? ' active' : ''}" onclick="window.glbImporterInstance.setSnapMode('snap')" title="Tempel: sisi objek menempel rapat ke objek lain saat digeser (M). Tahan Alt untuk geser bebas sementara.">${ico('magnet')}<span>Tempel</span></button>
                        <button type="button" class="gi-tool gi-tool-text${this.snapMode === 'free' ? ' active' : ''}" onclick="window.glbImporterInstance.setSnapMode('free')" title="Bebas: geser tanpa menempel (M). Tahan Alt untuk menempel sementara.">${ico('free')}<span>Bebas</span></button>
                    </div>
                    <div class="gi-tools">
                        ${act('dup', 'duplicateSelection', 'Duplikat pilihan (Ctrl+D)')}
                        ${act('ground', 'groundSelection', 'Turunkan pilihan ke tanah')}
                        ${act('focus', 'focusObject', 'Fokus kamera (F)')}
                        ${act('trash', 'deleteSelection', 'Hapus pilihan (Del)')}
                    </div>
                </div>
                <div class="gi-hint">Shift/Ctrl+klik: tambah pilihan · Shift+seret: kotak seleksi · Ctrl+A: semua · Ctrl+D: duplikat · M: Tempel/Bebas (Alt saat menggeser = sebaliknya)</div>
                <div class="gi-outliner">`;

        if (this.importedObjectsList.length === 0) {
            html += `<div class="gi-empty">Belum ada objek. Klik ganda asset di Library atau seret ke viewport.</div>`;
        } else {
            this.importedObjectsList.forEach((item, idx) => {
                html += `
                    <div class="gi-row${idx === sel ? ' selected' : this.selection.has(item) ? ' selected multi' : ''}" onclick="window.glbImporterInstance.onRowClick(event, ${idx})">
                        <span class="gi-row-icon">${ico('mesh')}</span>
                        <span class="gi-row-name">${esc(item.name)}</span>
                        <button type="button" class="gi-row-toggle${item.isDraggable ? ' on' : ''}" onclick="event.stopPropagation(); window.glbImporterInstance.setDraggable(${idx}, ${!item.isDraggable})" title="${item.isDraggable ? 'Draggable aktif: objek bisa didorong & digeser player (sync online)' : 'Jadikan bisa didorong/digeser player (Draggable)'}">${ico('drag')}</button>
                        <button type="button" class="gi-row-toggle${item.isSittable ? ' on' : ''}" onclick="event.stopPropagation(); window.glbImporterInstance.setSittable(${idx}, ${!item.isSittable})" title="${item.isSittable ? 'Sittable aktif: karakter bisa duduk di objek ini' : 'Jadikan bisa diduduki (Sittable)'}">${ico('seat')}</button>
                        <button type="button" class="gi-row-toggle${item.hasCollision ? ' on' : ''}" onclick="event.stopPropagation(); window.glbImporterInstance.setCollision(${idx}, ${!item.hasCollision})" title="${item.hasCollision ? 'Collision aktif: karakter tertahan objek ini' : 'Collision mati: bisa ditembus'}">${ico('solid')}</button>
                    </div>`;
            });
        }
        html += `</div></div>`;

        // 2. Properti objek terpilih
        if (nSel > 1) {
            html += `
                <div class="gi-panel">
                    <div class="gi-panel-head"><span>Transform</span><span class="gi-dim">${nSel} objek dipilih</span></div>
                    <div class="gi-empty">Gizmo menggeser, memutar, dan menskala semua objek terpilih bersamaan di sekitar titik tengahnya.</div>
                </div>`;
        } else if (hasSel) {
            const item = this.importedObjectsList[sel];
            const p = item.root.position;
            const field = (axis, id, value, title, pos) => `<div class="gi-field ${pos}" data-axis="${axis}" data-idx="${sel}" title="${title}"><input type="text" class="gi-input" id="${id}" value="${value}"></div>`;
            html += `
                <div class="gi-panel">
                    <div class="gi-panel-head"><span>Transform</span><span class="gi-dim gi-ellipsis">${esc(item.name)}</span></div>
                    <div class="gi-props">
                        <span class="gi-label">Location X</span>${field('x', `in-glb-x-${sel}`, p.x.toFixed(2), 'Seret untuk ubah, klik untuk ketik', 'top')}
                        <span class="gi-label">Y</span>${field('y', `in-glb-y-${sel}`, p.y.toFixed(2), 'Ketinggian (boleh minus)', 'mid')}
                        <span class="gi-label">Z</span>${field('z', `in-glb-z-${sel}`, p.z.toFixed(2), 'Seret untuk ubah, klik untuk ketik', 'bot')}
                        <span class="gi-gap"></span>
                        <span class="gi-label">Rotation Y</span>${field('rot', `in-glb-rot-${sel}`, Math.round(item.rotY) + '°', 'Putaran sumbu Y', 'solo')}
                        <span class="gi-gap"></span>
                        <span class="gi-label">Scale</span>${field('scale', `in-glb-scale-${sel}`, item.scale.toFixed(2), 'Skala seragam', 'solo')}
                    </div>
                </div>
                <div class="gi-panel">
                    <div class="gi-panel-head"><span>Collision &amp; Interaksi</span></div>
                    <label class="gi-check">
                        <input type="checkbox" ${item.hasCollision ? 'checked' : ''} onchange="window.glbImporterInstance.setCollision(${sel}, this.checked)">
                        <span>Rigid Collision Body</span>
                    </label>
                    <label class="gi-check">
                        <input type="checkbox" ${item.isDraggable ? 'checked' : ''} onchange="window.glbImporterInstance.setDraggable(${sel}, this.checked)">
                        <span>Draggable (Bisa Digeser Dorongan Player)</span>
                    </label>
                    <label class="gi-check">
                        <input type="checkbox" ${item.isSittable ? 'checked' : ''} onchange="window.glbImporterInstance.setSittable(${sel}, this.checked)">
                        <span>Sittable (Bisa Diduduki)</span>
                    </label>
                    ${(() => {
                        if (!item.isSittable) return '';
                        const info = (window.PandoraRockSeat && PandoraRockSeat.analyzeObjectSeat) ? PandoraRockSeat.analyzeObjectSeat(item) : null;
                        const hTxt = info ? `Tinggi dudukan ~${Math.round(info.seatHeight * 100)} cm` : 'Menganalisis bentuk...';
                        const dirTxt = info ? (info.hasBackrest ? (item.seatYawOffset ? `Hadap manual (+${item.seatYawOffset}°)` : 'Sandaran terdeteksi (otomatis)') : 'Tanpa sandaran (hadap bebas)') : '';
                        const cur = item.seatYawOffset || 0;
                        const btn = (deg, lbl) => `<button type="button" class="gi-tool gi-tool-text${cur === deg ? ' active' : ''}" onclick="window.glbImporterInstance.setSeatYawOffset(${sel}, ${deg})">${lbl}</button>`;
                        return `
                            <div class="gi-hint">${hTxt}${dirTxt ? ' · ' + dirTxt : ''}</div>
                            <div class="gi-toolbar" style="border-top:1px solid #262626;border-bottom:none;">
                                <div class="gi-tools" style="width:100%;">
                                    ${btn(0, 'Auto')}
                                    ${btn(90, '+90°')}
                                    ${btn(180, '180°')}
                                    ${btn(270, '-90°')}
                                </div>
                            </div>`;
                    })()}
                </div>`;
        }

        html += '</div>';
        container.innerHTML = html;

        // Attach interactive scrubber behavior
        this.bindScrubberEvents(container);
    }

    /* ===================================================================
       BLENDER DRAGGABLE NUMBER SCRUBBER LOGIC
       Click-and-drag horizontally to scrub values with precision.
       Single click to focus and type directly.
       =================================================================== */
    bindScrubberEvents(container) {
        const fields = container.querySelectorAll('.gi-field');
        fields.forEach((field) => {
            const axis = field.dataset.axis;
            const idx = parseInt(field.dataset.idx, 10);
            const input = field.querySelector('.gi-input');
            if (!input) return;

            // Handle typing and commit on change/Enter
            const commitInput = () => {
                let textVal = input.value.replace(/[^0-9.-]/g, '');
                let numVal = parseFloat(textVal);
                if (isNaN(numVal)) return;

                if (axis === 'rot') {
                    numVal = ((numVal % 360) + 360) % 360;
                    this.setRotationY(idx, numVal);
                } else if (axis === 'scale') {
                    numVal = Math.max(0.02, numVal);
                    this.setScale(idx, numVal);
                } else {
                    this.setPosition(idx, axis, numVal);
                }
            };

            input.addEventListener('change', commitInput);
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    commitInput();
                    input.blur();
                }
            });

            // Handle horizontal mouse drag scrubbing
            field.addEventListener('pointerdown', (e) => {
                // If input is already focused, let user edit text naturally
                if (document.activeElement === input) return;
                // Jangan biarkan input langsung fokus: fokus hanya saat klik tanpa seret (lihat onPointerUp)
                e.preventDefault();

                let isScrubbing = false;
                const startX = e.clientX;
                let startVal = parseFloat(input.value.replace(/[^0-9.-]/g, '')) || 0;

                const onPointerMove = (moveEvt) => {
                    const deltaX = moveEvt.clientX - startX;
                    if (Math.abs(deltaX) > 2) {
                        isScrubbing = true;
                        document.body.style.cursor = 'ew-resize';
                        field.classList.add('focus');

                        let step = 0.04;
                        if (axis === 'rot') step = 0.75;
                        else if (axis === 'scale') step = 0.015;

                        if (moveEvt.shiftKey) step *= 0.15; // Fine precision
                        if (moveEvt.ctrlKey) step *= 4.0;   // Fast snapping

                        let currentVal = startVal + deltaX * step;
                        if (axis === 'rot') {
                            currentVal = ((currentVal % 360) + 360) % 360;
                            this.setRotationY(idx, currentVal);
                            input.value = Math.round(currentVal) + '°';
                        } else if (axis === 'scale') {
                            currentVal = Math.max(0.02, currentVal);
                            this.setScale(idx, currentVal);
                            input.value = currentVal.toFixed(2);
                        } else {
                            this.setPosition(idx, axis, currentVal);
                            input.value = currentVal.toFixed(2);
                        }
                    }
                };

                const onPointerUp = () => {
                    window.removeEventListener('pointermove', onPointerMove);
                    window.removeEventListener('pointerup', onPointerUp);
                    document.body.style.cursor = '';
                    field.classList.remove('focus');

                    // If user only clicked without dragging, focus input for typing
                    if (!isScrubbing) {
                        input.focus();
                        input.select();
                    }
                };

                window.addEventListener('pointermove', onPointerMove);
                window.addEventListener('pointerup', onPointerUp);
            });
        });
    }

    update(dt, elapsedTime) {
        if (!this.importedObjectsList || this.importedObjectsList.length === 0) return;
        for (let i = 0; i < this.importedObjectsList.length; i++) {
            const item = this.importedObjectsList[i];
            if (item && item.mixer) {
                item.mixer.update(dt);
            }
        }
    }
}

// Global instance
window.glbImporterInstance = new GLBImporterManager();

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => window.glbImporterInstance.init());
} else {
    window.glbImporterInstance.init();
}
