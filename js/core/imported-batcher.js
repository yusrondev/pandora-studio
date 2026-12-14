/* =========================================================
   PENGGABUNG OBJEK 3D IMPOR (Studio dan game hasil generate)
   Ubin lantai 3D dan properti yang diulang adalah clone dengan geometri + material yang sama, tapi tanpa
   penggabungan setiap clone digambar sendiri: 1 draw call per mesh per objek (dan sekali lagi untuk
   bayangan). Ratusan ubin = ratusan sampai ribuan draw call.
   Di sini objek statis dengan file sama digambar sebagai InstancedMesh: per material dua mesh, detail
   penuh dan ringan (LOD). Setiap kamera bergeser beberapa meter, tiap salinan dipilah menurut jaraknya
   sendiri: dekat = penuh, jauh = ringan, terlalu jauh untuk ukurannya = tidak digambar.
   Objek aslinya tetap ada (fisika, seleksi, simpan map); hanya mesh-nya yang tidak digambar.
   Objek yang sedang dipilih, disembunyikan, atau beranimasi tidak digabung.
   Untuk map besar (kota): mesh satu aset yang memakai material sama digabung jadi satu geometri
   (gedung 10-20 mesh -> 3-5 draw call), ukuran area ikut ukuran map, dan objek kecil tidak
   digambar dari jarak sangat jauh (perabot jalan ratusan meter dari kamera tak terlihat).
   ========================================================= */
const IMPORT_BATCH_MIN_COPIES = 1;      // Objek tunggal pun digabung per material (lebih sedikit draw call)
const IMPORT_BATCH_REASSIGN = 6;        // Pilah ulang dekat/jauh setiap kamera bergeser sejauh ini (m)
// Jarak gambar maksimum menurut ukuran objek (m). Gedung (besar) selalu digambar.
function importBatchCullDistance(maxDim) {
    if (maxDim < 1.5) return 110;
    if (maxDim < 4) return 190;
    if (maxDim < 12) return 360;
    return Infinity;
}
const IMPORT_BATCH_LOD_DISTANCE = 45;   // Salinan lebih jauh dari ini (dari tepi objek) memakai geometri ringan
const IMPORT_BATCH_LOD_MIN_TRIS = 600;  // Mesh kecil tidak perlu LOD (palem & lampu jalan di kota tetap dapat LOD)
const IMPORT_BATCH_LOD_RATIO = 0.22;
// Saat memilah menurut pandangan kamera (cullsByView): dipilah ulang tiap kamera bergeser sejauh ini, dan
// kotak objek diberi cadangan untuk pergeseran itu serta putaran ~4 derajat sebelum hitungan berikutnya
const IMPORT_BATCH_VIEW_STEP = 2;
const IMPORT_BATCH_VIEW_MARGIN = IMPORT_BATCH_VIEW_STEP + 0.5;
const IMPORT_BATCH_VIEW_MARGIN_PER_METER = 0.09;

const PandoraImportBatcher = {
    enabled: true,
    group: null,
    files: new Map(),        // file -> { signature, items, parts: [{ near: InstancedMesh, far: InstancedMesh|null }], cull }
    lodCache: new Map(),     // geometry.uuid -> geometri LOD (atau null bila tidak perlu/tidak bisa)
    partCache: new Map(),    // file -> { parts (mesh digabung per material), maxDim }
    batchedItems: new Set(),
    checkTimer: 0,
    _box: new THREE.Box3(),
    _sphere: new THREE.Sphere(),
    _dir: new THREE.Vector3(),
    _pm: new THREE.Matrix4(),
    _frustum: new THREE.Frustum(),
    _v: new THREE.Vector3(),
    _viewBox: new THREE.Box3(),

    container() {
        if (!this.group) {
            this.group = new THREE.Group();
            this.group.name = 'ImportedBatches';
            this.group.matrixAutoUpdate = false;
            this.group.userData.noPick = true;
            scene.add(this.group);
        }
        return this.group;
    },

    // Objek terpilih (bisa banyak) tidak digabung, supaya bisa digeser tanpa menyusun ulang batch tiap frame
    selectedItem(list) {
        const importer = window.glbImporterInstance;
        if (!importer) return null;
        const set = new Set(importer.selection ? importer.selection : []);
        if (importer.selectedIndex >= 0 && list[importer.selectedIndex]) set.add(list[importer.selectedIndex]);
        return set.size ? set : null;
    },

    meshesOf(item) {
        if (!item._batchMeshes) {
            const meshes = [];
            let skinned = false;
            item.model.traverse((child) => {
                if (child.isSkinnedMesh) skinned = true;
                else if (child.isMesh && child.geometry && child.material && !child.isInstancedMesh) meshes.push(child);
            });
            item._batchMeshes = skinned ? null : meshes;
        }
        return item._batchMeshes;
    },

    eligible(item, selected) {
        if (!item || !item.root || !item.model || !item.file || (selected && selected.has(item))) return false;
        if (!item.root.visible || !item.root.parent) return false;
        if (item.mixer || (item.gltfAnimations && item.gltfAnimations.length > 0)) return false;
        if (item.isDraggable) return false;
        const meshes = this.meshesOf(item);
        return !!(meshes && meshes.length > 0);
    },

    // Sidik jari ringan per file: anggota + posisi/rotasi/skala. Berubah = susun ulang batch file itu.
    signature(items) {
        let h = items.length * 7919;
        for (let i = 0; i < items.length; i++) {
            const e = items[i].root.matrixWorld.elements;
            h = (h * 31 + Math.round(e[12] * 1000) + Math.round(e[13] * 1000) * 3 + Math.round(e[14] * 1000) * 7
                + Math.round(e[0] * 1e4) * 11 + Math.round(e[2] * 1e4) * 13 + Math.round(e[5] * 1e4) * 17) | 0;
            h = (h * 31 + (items[i].id ? items[i].id.length : 0) + i) | 0;
        }
        return h;
    },

    lodGeometry(geometry) {
        if (this.lodCache.has(geometry.uuid)) return this.lodCache.get(geometry.uuid);
        let lod = null;
        const simplifier = window.MeshoptSimplifier;
        const index = geometry.index;
        const pos = geometry.attributes.position;
        const tris = index ? index.count / 3 : 0;
        if (simplifier && simplifier.supported && index && pos && tris >= IMPORT_BATCH_LOD_MIN_TRIS) {
            try {
                const positions = new Float32Array(pos.count * 3);
                for (let i = 0; i < pos.count; i++) {
                    positions[i * 3] = pos.getX(i);
                    positions[i * 3 + 1] = pos.getY(i);
                    positions[i * 3 + 2] = pos.getZ(i);
                }
                const target = Math.floor(tris * IMPORT_BATCH_LOD_RATIO) * 3;
                const [result] = simplifier.simplify(new Uint32Array(index.array), positions, 3, target, 0.02, ['LockBorder']);
                if (result && result.length >= 3 && result.length < index.count * 0.8) {
                    lod = this.shareAttributes(geometry);
                    lod.setIndex(new THREE.BufferAttribute(pos.count > 65535 ? new Uint32Array(result) : new Uint16Array(result), 1));
                    lod.groups = [];   // Satu material untuk seluruh LOD
                }
            } catch (err) {
                console.warn('[ImportBatcher] LOD gagal dibuat:', err);
            }
        }
        // MeshoptSimplifier memuat WASM secara async: jangan simpan "tidak ada LOD" sebelum siap
        if (lod || (simplifier && simplifier.supported)) this.lodCache.set(geometry.uuid, lod);
        return lod;
    },

    // Geometri baru yang memakai atribut yang sama (buffer GPU tidak digandakan), dengan bola batas sendiri
    shareAttributes(geometry) {
        const g = new THREE.BufferGeometry();
        for (const key in geometry.attributes) g.setAttribute(key, geometry.attributes[key]);
        g.index = geometry.index;
        g.groups = geometry.groups.map(gr => Object.assign({}, gr));
        return g;
    },

    // part: { geometry, material, castShadow, receiveShadow, meshIndex } (meshIndex = -1: geometri gabungan dalam ruang model)
    makeInstanced(geometry, part, capacity) {
        const g = this.shareAttributes(geometry);
        const inst = new THREE.InstancedMesh(g, part.material, Math.max(1, capacity));
        inst.count = 0;
        inst.frustumCulled = false;   // salinan tersebar di seluruh map; jarak & LOD dipilah sendiri
        inst.castShadow = part.castShadow;
        inst.receiveShadow = part.receiveShadow;
        inst.matrixAutoUpdate = false;
        inst.userData.noPick = true;
        inst.userData.importBatch = true;
        inst.raycast = () => {};   // Seleksi & raycast tetap ke objek aslinya
        return inst;
    },

    disposeFile(entry) {
        (entry.parts || []).forEach((p) => {
            [p.near, p.far].forEach((inst) => {
                if (!inst) return;
                if (inst.parent) inst.parent.remove(inst);
                // Hanya buffer matriks instance yang dilepas. geometry.dispose() TIDAK dipanggil: atributnya
                // dipakai bersama objek asli, dan dispose akan menghapus buffer GPU milik objek asli juga.
                inst.dispose();
            });
        });
        entry.parts = [];
    },

    setHidden(item, hidden) {
        const meshes = this.meshesOf(item);
        if (!meshes) return;
        meshes.forEach((m) => { m.visible = !hidden; });
        if (hidden) this.batchedItems.add(item); else this.batchedItems.delete(item);
    },

    // Bagian gambar satu file: mesh bermaterial sama digabung (ruang model), mesh multi-material tetap sendiri
    partsOf(file, item) {
        if (this.partCache.has(file)) return this.partCache.get(file);
        const meshes = this.meshesOf(item);
        item.model.updateMatrixWorld(true);
        const inv = new THREE.Matrix4().copy(item.model.matrixWorld).invert();
        const groups = new Map(), parts = [];
        meshes.forEach((mesh, meshIndex) => {
            if (Array.isArray(mesh.material) || mesh.geometry.morphAttributes.position) {
                parts.push({ geometry: mesh.geometry, material: mesh.material, castShadow: mesh.castShadow, receiveShadow: mesh.receiveShadow, meshIndex });
                return;
            }
            const key = mesh.material.uuid;
            if (!groups.has(key)) groups.set(key, { material: mesh.material, castShadow: false, receiveShadow: false, list: [] });
            const gr = groups.get(key);
            gr.castShadow = gr.castShadow || mesh.castShadow;
            gr.receiveShadow = gr.receiveShadow || mesh.receiveShadow;
            gr.list.push(mesh);
        });
        groups.forEach((gr) => {
            if (gr.list.length === 1) {
                const mesh = gr.list[0];
                parts.push({ geometry: mesh.geometry, material: gr.material, castShadow: gr.castShadow, receiveShadow: gr.receiveShadow, meshIndex: meshes.indexOf(mesh) });
                return;
            }
            parts.push({ geometry: this.mergeInModelSpace(gr.list, inv), material: gr.material, castShadow: gr.castShadow, receiveShadow: gr.receiveShadow, meshIndex: -1 });
        });
        const box = new THREE.Box3().setFromObject(item.model), size = box.getSize(new THREE.Vector3());
        const result = { parts, maxDim: Math.max(size.x, size.y, size.z) };
        this.partCache.set(file, result);
        return result;
    },

    mergeInModelSpace(meshes, inv) {
        const m4 = new THREE.Matrix4(), geos = meshes.map((mesh) => {
            let g = mesh.geometry.clone();
            for (const key in g.attributes) {
                const a = g.attributes[key];
                if (a.isInterleavedBufferAttribute || !(a.array instanceof Float32Array)) {
                    // atribut terkuantisasi/interleaved (meshopt): baca lewat getX..getW yang sudah menormalkan nilai
                    const get = [a.getX, a.getY, a.getZ, a.getW], arr = new Float32Array(a.count * a.itemSize);
                    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) arr[i * a.itemSize + c] = get[c].call(a, i);
                    g.setAttribute(key, new THREE.BufferAttribute(arr, a.itemSize));
                }
            }
            g.applyMatrix4(m4.multiplyMatrices(inv, mesh.matrixWorld));
            return g;
        });
        const keys = ['position', 'normal', 'uv', 'color'].filter(k => geos.some(g => g.attributes[k]));
        let vtx = 0, idx = 0;
        geos.forEach((g) => { vtx += g.attributes.position.count; idx += g.index ? g.index.count : g.attributes.position.count; });
        const out = new THREE.BufferGeometry(), arrays = {};
        const sizes = { position: 3, normal: 3, uv: 2, color: 3 };
        keys.forEach((k) => { arrays[k] = new Float32Array(vtx * sizes[k]); if (k === 'color') arrays[k].fill(1); });
        const index = vtx > 65535 ? new Uint32Array(idx) : new Uint16Array(idx);
        let vo = 0, io = 0;
        geos.forEach((g) => {
            const n = g.attributes.position.count;
            keys.forEach((k) => {
                const a = g.attributes[k];
                if (!a) { if (k === 'normal') { g.computeVertexNormals(); arrays[k].set(g.attributes.normal.array.subarray(0, n * 3), vo * 3); } return; }
                const sz = sizes[k];
                for (let i = 0; i < n; i++) for (let c = 0; c < sz; c++) arrays[k][(vo + i) * sz + c] = c < a.itemSize ? a.array[i * a.itemSize + c] : 1;
            });
            if (g.index) for (let i = 0; i < g.index.count; i++) index[io++] = g.index.array[i] + vo;
            else for (let i = 0; i < n; i++) index[io++] = vo + i;
            vo += n;
            g.dispose();
        });
        keys.forEach(k => out.setAttribute(k, new THREE.BufferAttribute(arrays[k], sizes[k])));
        out.setIndex(new THREE.BufferAttribute(index, 1));
        out.computeBoundingSphere();
        return out;
    },

    buildFile(file, items, entry) {
        this.disposeFile(entry);
        const container = this.container();
        const info = this.partsOf(file, items[0]);
        const template = this.meshesOf(items[0]);
        entry.cull = importBatchCullDistance(info.maxDim);
        entry.radius = info.maxDim / 2;
        // Semua clone punya susunan mesh yang sama dengan objek pertama
        entry.items = items.filter(it => this.meshesOf(it).length === template.length);
        entry.items.forEach(it => it.root.updateMatrixWorld(true));
        entry.boxes = entry.items.map(it => this.worldBox(it, info.parts));
        entry.parts = info.parts.map((part) => {
            const near = this.makeInstanced(part.geometry, part, entry.items.length);
            container.add(near);
            const lod = Array.isArray(part.material) ? null : this.lodGeometry(part.geometry);
            let far = null;
            if (lod) {
                far = this.makeInstanced(lod, part, entry.items.length);
                far.geometry.groups = [];
                container.add(far);
            }
            return { part, near, far };
        });
        entry.camKey = null;
    },

    // Kotak batas satu salinan di dunia, dari geometri yang benar-benar digambar
    worldBox(item, parts) {
        const box = new THREE.Box3(), part = new THREE.Box3(), meshes = this.meshesOf(item);
        parts.forEach(({ geometry, meshIndex }) => {
            if (!geometry.boundingBox) geometry.computeBoundingBox();
            const matrix = meshIndex >= 0 ? meshes[meshIndex].matrixWorld : item.model.matrixWorld;
            box.union(part.copy(geometry.boundingBox).applyMatrix4(matrix));
        });
        return box;
    },

    // Di luar pandangan boleh dibuang di jarak berapa pun hanya bila tidak ada yang hilang karenanya: saat
    // bermain dengan bayangan panggang, objek impor tidak ikut pass bayangan realtime. Tanpa bake, objek di
    // belakang kamera masih menjatuhkan bayangan ke layar.
    cullsByView() {
        return typeof isPlayMode !== 'undefined' && isPlayMode &&
            !!(window.PandoraBakedShadow && PandoraBakedShadow.isActive());
    },

    // Untuk pass yang tidak memakai kamera utama (pantulan air, peta teduh hujan): semua salinan ikut digambar.
    // Pilahan kamera dipulihkan oleh update() berikutnya.
    showAll() {
        if (typeof camera === 'undefined') return;
        this.files.forEach((entry) => {
            if (!entry.items) return;
            this.assign(entry, camera.position, null);
            entry.camPos = null;
        });
    },

    // Pilah tiap salinan: penuh / ringan / tidak digambar, menurut jarak dan pandangan kamera
    assign(entry, cam, frustum) {
        const near = [], far = [], v = this._v, sph = this._sphere;
        const hasFar = entry.parts.some(p => p.far);
        const tight = !!frustum && this.cullsByView();
        entry.items.forEach((it, index) => {
            v.setFromMatrixPosition(it.root.matrixWorld);
            const d = Math.max(0, cam.distanceTo(v) - entry.radius);
            if (d > entry.cull) return;
            // di luar pandangan (dengan cadangan supaya tidak muncul tiba-tiba saat kamera berputar)
            if (tight) {
                const box = this._viewBox.copy(entry.boxes[index]);
                box.expandByScalar(IMPORT_BATCH_VIEW_MARGIN + box.distanceToPoint(cam) * IMPORT_BATCH_VIEW_MARGIN_PER_METER);
                if (!frustum.intersectsBox(box)) return;
            } else if (frustum && d > 40) {
                sph.center.copy(v); sph.radius = entry.radius * 1.15 + 6;
                if (!frustum.intersectsSphere(sph)) return;
            }
            (hasFar && d > IMPORT_BATCH_LOD_DISTANCE ? far : near).push(it);
        });
        entry.parts.forEach(({ part, near: nm, far: fm }) => {
            const write = (inst, list) => {
                for (let i = 0; i < list.length; i++) {
                    inst.setMatrixAt(i, part.meshIndex >= 0 ? this.meshesOf(list[i])[part.meshIndex].matrixWorld : list[i].model.matrixWorld);
                }
                inst.count = list.length;
                inst.visible = list.length > 0;
                inst.instanceMatrix.needsUpdate = true;
            };
            if (fm) { write(nm, near); write(fm, far); }
            else write(nm, near.concat(far));
        });
    },

    // Dipanggil tiap frame dari render loop
    update(dt) {
        const list = window.importedObjectsList;
        if (!this.enabled || !Array.isArray(list)) return;

        // Susunan batch diperiksa beberapa kali per detik
        this.checkTimer -= dt || 0;
        if (this.checkTimer <= 0) {
            this.checkTimer = 0.25;
            this.refresh(list);
        }

        const cam = typeof camera !== 'undefined' ? camera.position : null;
        if (!cam) return;
        // Pandangan kamera (diperbarui saat kamera berputar > ±4° atau bergeser)
        camera.updateMatrixWorld();
        const dir = camera.getWorldDirection(this._dir);
        const tight = this.cullsByView();
        const turned = !this._lastDir || this._lastDir.dot(dir) < 0.9975 || Math.abs(this._lastFov - camera.fov) > 0.5 ||
            Math.abs(this._lastAspect - camera.aspect) > 0.01 || tight !== this._lastTight;
        if (turned) {
            this._lastAspect = camera.aspect;
            this._lastTight = tight;
            (this._lastDir = this._lastDir || new THREE.Vector3()).copy(dir);
            this._lastFov = camera.fov;
            this._frustum.setFromProjectionMatrix(this._pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        }
        this.files.forEach((entry) => {
            if (!entry.items) return;
            if (!turned && entry.camPos && entry.camKey === entry.signature && entry.camPos.distanceTo(cam) < (tight ? IMPORT_BATCH_VIEW_STEP : IMPORT_BATCH_REASSIGN)) return;
            if (!turned) this._frustum.setFromProjectionMatrix(this._pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
            entry.camPos = (entry.camPos || new THREE.Vector3()).copy(cam);
            entry.camKey = entry.signature;
            this.assign(entry, cam, this._frustum);
        });
    },

    refresh(list) {
        const selected = this.selectedItem(list);
        const byFile = new Map();
        list.forEach((item) => {
            if (!this.eligible(item, selected)) return;
            if (!byFile.has(item.file)) byFile.set(item.file, []);
            byFile.get(item.file).push(item);
        });

        const keep = new Set();
        byFile.forEach((items, file) => {
            if (items.length < IMPORT_BATCH_MIN_COPIES) return;
            items.forEach(it => keep.add(it));
            let entry = this.files.get(file);
            if (!entry) {
                entry = { signature: null, parts: [], lodReady: false };
                this.files.set(file, entry);
            }
            const sig = this.signature(items);
            // LOD baru bisa dibuat setelah WASM simplifier siap: susun ulang sekali saat itu terjadi
            const lodReady = !!(window.MeshoptSimplifier && window.MeshoptSimplifier.supported && this.simplifierReady);
            if (sig !== entry.signature || lodReady !== entry.lodReady) {
                entry.signature = sig;
                entry.lodReady = lodReady;
                this.buildFile(file, items, entry);
            }
            items.forEach(it => { if (!this.batchedItems.has(it)) this.setHidden(it, true); });
        });

        // Objek yang keluar dari batch (dipilih, disembunyikan, dihapus, jumlahnya turun) digambar sendiri lagi
        Array.from(this.batchedItems).forEach((item) => {
            if (!keep.has(item)) this.setHidden(item, false);
        });
        this.files.forEach((entry, file) => {
            const items = byFile.get(file);
            if (!items || items.length < IMPORT_BATCH_MIN_COPIES) {
                this.disposeFile(entry);
                this.files.delete(file);
            }
        });
    },

    stats() {
        let drawCalls = 0, instances = 0;
        this.files.forEach(entry => (entry.parts || []).forEach((p) => {
            [p.near, p.far].forEach((m) => { if (m && m.visible && m.count) { drawCalls++; instances += m.count; } });
        }));
        return { files: this.files.size, drawCalls, instances, batchedObjects: this.batchedItems.size };
    }
};
window.PandoraImportBatcher = PandoraImportBatcher;

if (window.MeshoptSimplifier && window.MeshoptSimplifier.ready) {
    window.MeshoptSimplifier.ready.then(() => { PandoraImportBatcher.simplifierReady = true; }).catch(() => {});
}
