/* =========================================================
   OBJEK 3D IMPOR (Studio dan game hasil generate)
   Membuat objek GLB dari data stage. File modelnya ada di assets/imported/.
   ========================================================= */
const PandoraImportedObjects = {
    pending: 0,
    total: 0,
    currentName: '',
    generation: 0,
    missing: [],      // Studio: entri map lama yang filenya belum pernah tersimpan
    models: new Map(), // file -> { scene, animations }, dipakai ulang oleh objek yang sama
    group: null,
    loader: null,

    list() {
        if (!window.importedObjectsList) window.importedObjectsList = [];
        return window.importedObjectsList;
    },

    container() {
        if (window.glbImporterInstance && window.glbImporterInstance.containerGroup) return window.glbImporterInstance.containerGroup;
        if (!this.group) {
            this.group = new THREE.Group();
            this.group.name = 'ImportedObjects';
            scene.add(this.group);
        }
        return this.group;
    },

    getLoader() {
        if (this.loader) return this.loader;
        const loader = new THREE.GLTFLoader();
        if (THREE.DRACOLoader) {
            const draco = new THREE.DRACOLoader();
            draco.setDecoderPath(window.PANDORA_RUNTIME ? window.PANDORA_VENDOR_PATH + 'draco/' : 'https://www.gstatic.com/draco/versioned/decoders/1.4.3/');
            loader.setDRACOLoader(draco);
        }
        if (window.MeshoptDecoder && loader.setMeshoptDecoder) loader.setMeshoptDecoder(window.MeshoptDecoder);
        if (window.PandoraKTX2) PandoraKTX2.attach(loader);
        this.loader = loader;
        return loader;
    },

    loadModel(file) {
        if (!this.models.has(file)) {
            this.models.set(file, (async () => {
                if (window.MeshoptDecoder && window.MeshoptDecoder.ready) await window.MeshoptDecoder.ready;
                const buffer = window.PandoraAssetCache
                    ? await PandoraAssetCache.getAssetBuffer(file)
                    : await (await fetch(file)).arrayBuffer();
                const gltf = await new Promise((resolve, reject) => this.getLoader().parse(buffer, '', resolve, reject));
                // Aset City Kit: pasang kembali shader, goyangan angin, dan nyala malam asli artifact
                if (window.PandoraCityRuntime) PandoraCityRuntime.prepare(gltf.scene);
                // Aset China Kit: tekstur prosedural yang sama dipakai bersama antar aset
                if (window.PandoraChinaRuntime) PandoraChinaRuntime.prepare(gltf.scene);
                return { scene: gltf.scene, animations: gltf.animations || [] };
            })());
        }
        return this.models.get(file);
    },

    // Penanda dari extras glTF (userData): pandoraRealScale = skala meter asli, pandoraNoCollision = dekal datar
    assetFlags(model) {
        const flags = { realScale: false, noCollision: false };
        if (!model) return flags;
        model.traverse((o) => {
            const u = o.userData || {};
            if (u.pandoraRealScale) flags.realScale = true;
            if (u.pandoraNoCollision) flags.noCollision = true;
        });
        return flags;
    },

    // Rekaman objek yang dipakai fisika, AI, dan panel importer. Titik pivot di tengah bawah model.
    createRecord(model, animations, name, file) {
        const clone = model.clone(true);
        clone.traverse((child) => {
            if (child.isMesh) {
                child.castShadow = true;
                child.receiveShadow = true;
                if (child.material && !Array.isArray(child.material)) child.material.side = THREE.DoubleSide;
            }
        });
        const bbox = new THREE.Box3().setFromObject(clone);
        const size = bbox.getSize(new THREE.Vector3());
        const center = bbox.getCenter(new THREE.Vector3());
        // Relatif terhadap posisi sekarang, karena model sumber bisa sudah bergeser
        clone.position.x -= center.x;
        clone.position.y -= bbox.min.y;
        clone.position.z -= center.z;
        const root = new THREE.Group();
        root.name = `GLB_${name}_${Date.now()}`;
        root.add(clone);

        let mixer = null;
        if (animations.length > 0) {
            mixer = new THREE.AnimationMixer(clone);
            animations.forEach(clip => mixer.clipAction(clip).play());
        }
        return {
            id: `glb_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
            name, file, root,
            model: clone,
            baseSize: { x: size.x, y: size.y, z: size.z },
            scale: 1,
            rotY: 0,
            hasCollision: true,
            isSittable: false,
            isDraggable: false,
            seatYawOffset: 0,
            collisionRadius: 0.35,
            collisionHeight: 0.6,
            gltfAnimations: animations,
            mixer
        };
    },

    placeRecord(item, saved) {
        item.root.position.set(saved.posX, saved.posY, saved.posZ);
        item.root.rotation.set(saved.rotX || 0, THREE.MathUtils.degToRad(saved.rotY || 0), saved.rotZ || 0);
        item.rotY = saved.rotY || 0;
        item.scale = saved.scale || 1;
        item.root.scale.setScalar(item.scale);
        item.hasCollision = saved.hasCollision !== false;
        item.isSittable = !!saved.isSittable;
        item.isDraggable = !!saved.isDraggable;
        item.seatYawOffset = Number.isFinite(+saved.seatYawOffset) ? +saved.seatYawOffset : 0;
        item._dragVelX = 0;
        item._dragVelZ = 0;
        item._dragBaseYOff = null;
        item._netTarget = null;
        item._studioOrigPos = null;
        item.collisionRadius = Math.max(0.35, Math.max(item.baseSize.x, item.baseSize.z) * item.scale * 0.55);
        item.collisionHeight = Math.max(0.6, item.baseSize.y * item.scale);
        item._meshCollider = null;
        item._seatInfo = null;
    },

    // Dipanggil setiap data stage diterapkan. Objek yang sama hanya dipindah, tidak dimuat ulang (undo/redo).
    apply(savedList) {
        const entries = Array.isArray(savedList) ? savedList : [];
        const usable = entries.filter(saved => saved.file);
        this.missing = entries.filter(saved => !saved.file);

        const list = this.list();
        const sameObjects = list.length === usable.length && list.every((item, i) => item.file === usable[i].file && item.name === usable[i].name);
        if (sameObjects) {
            list.forEach((item, i) => this.placeRecord(item, usable[i]));
            this.refreshEditor();
            this.reportMissing();
            return;
        }

        const generation = ++this.generation;
        list.forEach(item => item.root.parent && item.root.parent.remove(item.root));
        list.length = 0;
        this.refreshEditor();
        this.reportMissing();

        this.pending = usable.length;
        this.total = usable.length;
        this.loadInOrder(usable, generation);
    },

    async loadInOrder(usable, generation) {
        for (const saved of usable) {
            if (generation !== this.generation) return;
            this.currentName = saved.name;
            // Beri kesempatan layar menggambar progres sebelum model berikutnya mengurai
            await new Promise(resolve => setTimeout(resolve, 0));
            try {
                const loaded = await this.loadModel(saved.file);
                if (generation !== this.generation) return;
                const item = this.createRecord(loaded.scene, loaded.animations, saved.name, saved.file);
                this.placeRecord(item, saved);
                this.container().add(item.root);
                this.list().push(item);
                this.refreshEditor();
            } catch (err) {
                console.error('[ImportedObjects] Gagal memuat ' + saved.file + ':', err);
            }
            if (generation === this.generation) this.pending--;
        }
    },

    refreshEditor() {
        const importer = window.glbImporterInstance;
        if (importer && importer.renderUI) {
            importer.selectedIndex = -1;
            if (importer.selection) importer.selection.clear();
            if (importer.updateHelpers) importer.updateHelpers();
            if (importer.transformControl) importer.transformControl.detach();
            importer.renderUI();
        }
    },

    reportMissing() {
        if (window.PANDORA_RUNTIME || this.missing.length === 0) return;
        const names = [...new Set(this.missing.map(saved => saved.name.replace(/\.\d{3}$/, '')))];
        if (typeof PandoraToast !== 'undefined' && PandoraToast.show) {
            PandoraToast.show('Impor ulang file GLB: ' + names.join(', ') + '. Posisinya akan dipulihkan otomatis.', 'warning');
        }
    },

    // Studio: file diimpor ulang, objek lama dengan nama sama kembali ke posisi tersimpannya
    restoreMissing(baseName, firstItem, loaded) {
        const matches = this.missing.filter(saved => saved.name.replace(/\.\d{3}$/, '') === baseName);
        if (matches.length === 0) return;
        this.missing = this.missing.filter(saved => !matches.includes(saved));
        this.placeRecord(firstItem, matches[0]);
        firstItem.name = matches[0].name;
        matches.slice(1).forEach((saved) => {
            const item = this.createRecord(loaded.scene, loaded.animations, saved.name, firstItem.file);
            this.placeRecord(item, saved);
            this.container().add(item.root);
            this.list().push(item);
        });
    },

    // Build game: importer Studio tidak ada, jadi animasi objek diputar dari sini
    update(dt) {
        if (window.glbImporterInstance) return;
        this.list().forEach((item) => {
            if (item.mixer) item.mixer.update(dt);
        });
    }
};
window.PandoraImportedObjects = PandoraImportedObjects;

/* =========================================================
   OBJEK 3D DRAGGABLE (BISA DIGESER DORONGAN PLAYER + SYNC ONLINE)
   - Pemain mendorong objek 3D yang memiliki opsi isDraggable = true
   - Objek meluncur halus mengikuti kontur tanah, tidak menembus batas map/rintangan keras
   - Posisi tersinkron real-time ke seluruh pemain online via PandoraNet ('prop_mv', 'prop_req', 'prop_sync')
   - Di Studio Play Demo: posisi awal disimpan lalu dikembalikan saat kembali ke Editor
   ========================================================= */
const PandoraDraggableProps = {
    _boundNet: false,
    _syncedMatch: false,

    bindNet() {
        if (this._boundNet) return;
        const Net = window.PandoraNet;
        if (!Net || typeof Net.on !== 'function') return;
        this._boundNet = true;
        Net.on('game-event', (msg) => {
            if (!msg || !msg.ev) return;
            const myStage = window.currentStageId || null;
            if (msg.st && myStage && msg.st !== myStage) return;
            const list = window.importedObjectsList;
            if (!Array.isArray(list)) return;

            if (msg.ev === 'prop_mv') {
                const item = list[msg.idx];
                if (!item || !item.isDraggable || !item.root) return;
                if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y) || !Number.isFinite(msg.z)) return;
                item._dragVelX = 0;
                item._dragVelZ = 0;
                item._netTarget = { x: msg.x, y: msg.y, z: msg.z, at: performance.now() };
            } else if (msg.ev === 'prop_req') {
                if (!Net.isHost || !Net.isHost() || !msg.id) return;
                const moved = [];
                for (let i = 0; i < list.length; i++) {
                    const it = list[i];
                    if (!it || !it.isDraggable || !it.root || !it._dragMoved) continue;
                    const p = it.root.position;
                    moved.push([i, +p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)]);
                }
                if (moved.length) Net.sendEvent('prop_sync', { list: moved, st: myStage }, msg.id);
            } else if (msg.ev === 'prop_sync' && Array.isArray(msg.list)) {
                for (let k = 0; k < msg.list.length; k++) {
                    const row = msg.list[k];
                    if (!Array.isArray(row) || row.length < 4) continue;
                    const item = list[row[0]];
                    if (!item || !item.isDraggable || !item.root) continue;
                    item._dragVelX = 0;
                    item._dragVelZ = 0;
                    item._dragMoved = true;
                    item._netTarget = null;
                    item.root.position.set(row[1], row[2], row[3]);
                    item.root.updateMatrixWorld(true);
                }
            }
        });
    },

    // Dipanggil oleh PandoraGLBCollision saat tubuh pemain menekan dinding objek draggable
    applyPush(item, dirX, dirZ, strength) {
        if (!item || !item.isDraggable || !item.root) return;
        const len = Math.hypot(dirX, dirZ);
        if (len < 1e-4) return;
        const nx = dirX / len, nz = dirZ / len;
        if (!window.PANDORA_RUNTIME && !item._studioOrigPos) {
            item._studioOrigPos = item.root.position.clone();
        }
        if (item._dragBaseYOff == null && typeof getTerrainHeightFast === 'function') {
            const gy = getTerrainHeightFast(item.root.position.x, item.root.position.z);
            item._dragBaseYOff = Number.isFinite(gy) ? (item.root.position.y - gy) : 0;
        }
        // Bobot mengikuti ukuran objek: objek kecil lebih ringan didorong, objek besar sedikit lebih berat
        const r = Math.max(0.4, item.collisionRadius || 0.8);
        const massFactor = Math.max(0.45, Math.min(1.15, 1.15 / Math.sqrt(r)));
        const maxSpd = 2.6 * massFactor;
        const spd = Math.min(maxSpd, Math.max(0.75, (strength || 1.6) * massFactor));
        item._dragVelX = (item._dragVelX || 0) * 0.45 + nx * spd * 0.55;
        item._dragVelZ = (item._dragVelZ || 0) * 0.45 + nz * spd * 0.55;
        const vLen = Math.hypot(item._dragVelX, item._dragVelZ);
        if (vLen > maxSpd) {
            item._dragVelX = (item._dragVelX / vLen) * maxSpd;
            item._dragVelZ = (item._dragVelZ / vLen) * maxSpd;
        }
        item._netTarget = null;
        item._dragLocalDirty = true;
    },

    _broadcast(idx, item, force) {
        const Net = window.PandoraNet;
        if (!Net || !Net.inGame || !Net.room || !Net.sendEvent) return;
        const now = performance.now();
        if (!force && item._dragSentAt && (now - item._dragSentAt) < 70) return;
        item._dragSentAt = now;
        const p = item.root.position;
        Net.sendEvent('prop_mv', {
            idx,
            x: +p.x.toFixed(3),
            y: +p.y.toFixed(3),
            z: +p.z.toFixed(3),
            st: window.currentStageId || null
        });
    },

    update(dt) {
        if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
        const list = window.importedObjectsList;
        if (!Array.isArray(list) || !list.length) return;
        this.bindNet();

        // Sekali per sesi online (non-host): minta posisi terbaru semua objek draggable dari host
        const Net = window.PandoraNet;
        if (Net && Net.inGame && Net.room && !this._syncedMatch) {
            this._syncedMatch = true;
            if (!Net.isHost() && Net.room.hostId) {
                Net.sendEvent('prop_req', { st: window.currentStageId || null }, Net.room.hostId);
            }
        } else if (!Net || !Net.inGame) {
            this._syncedMatch = false;
        }

        const safeDt = Math.min(0.05, Math.max(0.001, dt || 0.016));
        const damp = Math.exp(-8.5 * safeDt);
        const half = (typeof groundSize === 'number' && groundSize > 10) ? (groundSize * 0.5 - 1.5) : 95;
        const now = performance.now();

        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (!item || !item.isDraggable || !item.root || !item.root.visible) continue;
            const pos = item.root.position;

            // 1. Interpolasi posisi dari pemain online lain
            if (item._netTarget) {
                const t = item._netTarget;
                const k = 1 - Math.exp(-16 * safeDt);
                pos.x += (t.x - pos.x) * k;
                pos.y += (t.y - pos.y) * k;
                pos.z += (t.z - pos.z) * k;
                item._dragMoved = true;
                if (Math.hypot(t.x - pos.x, t.y - pos.y, t.z - pos.z) < 0.003 || (now - t.at) > 900) {
                    pos.set(t.x, t.y, t.z);
                    item._netTarget = null;
                }
                item.root.updateMatrixWorld(true);
                continue;
            }

            // 2. Integrasi kecepatan dorongan lokal + gesekan tanah
            let vx = item._dragVelX || 0;
            let vz = item._dragVelZ || 0;
            const speed = Math.hypot(vx, vz);
            if (speed < 0.01) {
                if (item._dragLocalDirty) {
                    item._dragVelX = 0;
                    item._dragVelZ = 0;
                    item._dragLocalDirty = false;
                    this._broadcast(i, item, true);
                }
                continue;
            }

            let nx = Math.max(-half, Math.min(half, pos.x + vx * safeDt));
            let nz = Math.max(-half, Math.min(half, pos.z + vz * safeDt));

            // Cegah objek draggable menembus objek 3D statis lain yang ber-collision
            const myR = Math.max(0.35, (item.collisionRadius || 0.6) * 0.72);
            for (let j = 0; j < list.length; j++) {
                if (j === i) continue;
                const other = list[j];
                if (!other || other.hasCollision === false || !other.root || !other.root.visible) continue;
                const op = other.root.position;
                if (Math.abs(op.y - pos.y) > Math.max(item.collisionHeight || 1.2, other.collisionHeight || 1.2) + 0.5) continue;
                const or = Math.max(0.35, (other.collisionRadius || 0.6) * 0.72);
                const minD = myR + or;
                const dx = nx - op.x, dz = nz - op.z;
                const dSq = dx * dx + dz * dz;
                if (dSq > 1e-6 && dSq < minD * minD) {
                    const d = Math.sqrt(dSq);
                    const push = minD - d;
                    nx += (dx / d) * push;
                    nz += (dz / d) * push;
                    // Jika objek lain juga draggable, teruskan sedikit dorongan (efek domino)
                    if (other.isDraggable) this.applyPush(other, -dx, -dz, speed * 0.65);
                }
            }

            // Ikuti ketinggian kontur tanah secara halus
            let ny = pos.y;
            if (typeof getTerrainHeightFast === 'function') {
                const gy = getTerrainHeightFast(nx, nz);
                if (Number.isFinite(gy)) {
                    const off = item._dragBaseYOff != null ? item._dragBaseYOff : 0;
                    ny = gy + off;
                }
            }

            pos.set(nx, ny, nz);
            item.root.updateMatrixWorld(true);
            item._dragMoved = true;
            item._dragVelX = vx * damp;
            item._dragVelZ = vz * damp;
            this._broadcast(i, item, false);
        }
    },

    // Kembalikan posisi semula saat Play Demo di Studio berakhir
    restoreStudioPositions() {
        this._syncedMatch = false;
        const list = window.importedObjectsList;
        if (!Array.isArray(list)) return;
        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (!item) continue;
            item._dragVelX = 0;
            item._dragVelZ = 0;
            item._dragLocalDirty = false;
            item._netTarget = null;
            item._dragMoved = false;
            if (!window.PANDORA_RUNTIME && item._studioOrigPos && item.root) {
                item.root.position.copy(item._studioOrigPos);
                item.root.updateMatrixWorld(true);
                item._studioOrigPos = null;
            }
        }
    }
};
window.PandoraDraggableProps = PandoraDraggableProps;
