/* =========================================================
   KOMPRESI MODEL 3D SAAT IMPORT (panel Asset 3D)
   - Dialog opsi ala "Import glTF" Blender: info model + checkbox Kompres
   - Tekstur diperkecil (512/1024/2048 px, JPEG kecuali yang butuh alfa)
   - Poligon dikurangi dengan MeshoptSimplifier bila melebihi batas
   - Animasi, skinning, dan morph target tetap dipertahankan
   Berbeda dari Stone Floor Brush yang membuang skin/morph karena ubin selalu statis.
   ========================================================= */
const PandoraModelCompress = {
    STORE_KEY: 'pandora.import.compress',

    loadPrefs() {
        const def = { maxTexture: 1024, maxTriangles: 50000 };
        try {
            return Object.assign(def, JSON.parse(localStorage.getItem(this.STORE_KEY) || '{}'));
        } catch (err) {
            return def;
        }
    },

    savePrefs(prefs) {
        try { localStorage.setItem(this.STORE_KEY, JSON.stringify(prefs)); } catch (err) { /* opsional */ }
    },

    fmtBytes(bytes) {
        if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
        return Math.max(1, Math.round(bytes / 1024)) + ' KB';
    },

    fmtCount(n) {
        return n >= 1000000 ? (n / 1000000).toFixed(1) + ' jt' : n >= 1000 ? Math.round(n / 1000) + 'rb' : String(n);
    },

    textureSlots: ['map', 'alphaMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'bumpMap', 'lightMap'],

    // Ringkasan isi model untuk ditampilkan di dialog
    analyze(scene, animations) {
        let triangles = 0;
        let meshes = 0;
        let skinned = false;
        const textures = new Set();
        scene.traverse((child) => {
            if (!child.isMesh || !child.geometry) return;
            meshes++;
            if (child.isSkinnedMesh) skinned = true;
            const geo = child.geometry;
            triangles += Math.floor((geo.index ? geo.index.count : (geo.attributes.position ? geo.attributes.position.count : 0)) / 3);
            (Array.isArray(child.material) ? child.material : [child.material]).forEach((mat) => {
                if (!mat) return;
                this.textureSlots.forEach(slot => { if (mat[slot] && mat[slot].image) textures.add(mat[slot]); });
            });
        });
        let maxTex = 0;
        textures.forEach((t) => { maxTex = Math.max(maxTex, t.image.width || 0, t.image.height || 0); });
        return { triangles, meshes, textures: textures.size, maxTex, animations: (animations || []).length, skinned };
    },

    /* ---------------- DIALOG OPSI ---------------- */
    // Resolve { compress, maxTexture, maxTriangles } atau null bila dibatalkan
    askOptions(fileName, fileBytes, info) {
        const prefs = this.loadPrefs();
        const heavy = fileBytes > 1.5 * 1048576 || info.triangles > prefs.maxTriangles || info.maxTex > prefs.maxTexture;
        const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const opt = (val, cur, label) => `<option value="${val}"${Number(cur) === val ? ' selected' : ''}>${label}</option>`;

        return new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.className = 'generate-overlay';
            overlay.innerHTML = `
                <div class="generate-dialog mc-dialog" role="dialog" aria-modal="true">
                    <div class="generate-dialog-title">Import Model 3D</div>
                    <div class="generate-dialog-body mc-body">
                        <div class="mc-file" title="${esc(fileName)}">${esc(fileName)}</div>
                        <div class="mc-info">
                            <span>Ukuran</span><b>${this.fmtBytes(fileBytes)}</b>
                            <span>Segitiga</span><b class="${info.triangles > prefs.maxTriangles ? 'mc-warn' : ''}">${info.triangles.toLocaleString('id-ID')}</b>
                            <span>Tekstur</span><b class="${info.maxTex > prefs.maxTexture ? 'mc-warn' : ''}">${info.textures ? `${info.textures} × maks ${info.maxTex}px` : 'Tidak ada'}</b>
                            <span>Animasi</span><b>${info.animations ? info.animations + ' klip' + (info.skinned ? ', rig' : '') : 'Tidak ada'}</b>
                        </div>
                        <label class="mc-check">
                            <input type="checkbox" id="mc-compress" ${heavy ? 'checked' : ''}>
                            <span>Kompres model</span>
                            <em>${heavy ? 'Disarankan: model ini berat' : 'Model sudah cukup ringan'}</em>
                        </label>
                        <div class="mc-opts" id="mc-opts">
                            <span>Tekstur maks</span>
                            <select id="mc-tex">${opt(512, prefs.maxTexture, '512 px')}${opt(1024, prefs.maxTexture, '1024 px')}${opt(2048, prefs.maxTexture, '2048 px')}</select>
                            <span>Segitiga maks</span>
                            <select id="mc-tris">${opt(10000, prefs.maxTriangles, '10.000')}${opt(25000, prefs.maxTriangles, '25.000')}${opt(50000, prefs.maxTriangles, '50.000')}${opt(100000, prefs.maxTriangles, '100.000')}</select>
                        </div>
                        <div class="mc-note">Kompres membuat game lebih ringan. Matikan bila detail model harus utuh.</div>
                    </div>
                    <div class="generate-dialog-actions mc-actions">
                        <button type="button" class="al-btn" data-mc="cancel">Batal</button>
                        <button type="button" class="al-btn al-btn-primary mc-ok" data-mc="ok">Import</button>
                    </div>
                </div>`;
            document.body.appendChild(overlay);

            const chk = overlay.querySelector('#mc-compress');
            const opts = overlay.querySelector('#mc-opts');
            const sync = () => opts.classList.toggle('mc-disabled', !chk.checked);
            chk.onchange = sync;
            sync();

            const done = (ok) => {
                document.removeEventListener('keydown', onKey, true);
                if (!ok) { overlay.remove(); resolve(null); return; }
                const result = {
                    compress: chk.checked,
                    maxTexture: Number(overlay.querySelector('#mc-tex').value),
                    maxTriangles: Number(overlay.querySelector('#mc-tris').value)
                };
                // Centang Kompres tidak diingat: tiap model ditentukan dari beratnya sendiri
                this.savePrefs({ maxTexture: result.maxTexture, maxTriangles: result.maxTriangles });
                overlay.remove();
                resolve(result);
            };
            const onKey = (e) => {
                if (e.key === 'Escape') { e.stopPropagation(); done(false); }
                else if (e.key === 'Enter' && e.target.tagName !== 'SELECT') { e.stopPropagation(); done(true); }
            };
            document.addEventListener('keydown', onKey, true);
            overlay.querySelector('[data-mc="cancel"]').onclick = () => done(false);
            overlay.querySelector('[data-mc="ok"]').onclick = () => done(true);
            overlay.querySelector('.mc-ok').focus();
        });
    },

    // Dialog progres sederhana (gaya bar proses Blender yang sudah ada)
    progress(title) {
        const overlay = document.createElement('div');
        overlay.className = 'generate-overlay';
        overlay.innerHTML = `
            <div class="generate-dialog mc-dialog" role="dialog" aria-modal="true">
                <div class="generate-dialog-title">${title}</div>
                <div class="generate-dialog-body">
                    <div class="generate-bar"><i></i><b></b><span>0%</span></div>
                    <div class="generate-label"></div>
                </div>
            </div>`;
        document.body.appendChild(overlay);
        const fill = overlay.querySelector('.generate-bar i');
        const pct = overlay.querySelector('.generate-bar span');
        const label = overlay.querySelector('.generate-label');
        return {
            update(v, text) {
                const p = Math.round(Math.min(1, Math.max(0, v)) * 100);
                fill.style.width = p + '%';
                pct.textContent = p + '%';
                if (text) label.textContent = text;
            },
            close() { overlay.remove(); }
        };
    },

    /* ---------------- KOMPRESI ---------------- */
    async downscaleTexture(texture, maxDim, keepAlpha, isNormal) {
        const img = texture.image;
        const w = img.width || img.naturalWidth || 0;
        const h = img.height || img.naturalHeight || 0;
        if (!w || !h) return false;
        // GLTFExporter menulis JPEG untuk RGBFormat (jauh lebih kecil dari PNG)
        if (!keepAlpha) texture.format = THREE.RGBFormat;
        if (w <= maxDim && h <= maxDim) return !keepAlpha;

        const scale = maxDim / Math.max(w, h);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(16, Math.round(w * scale));
        canvas.height = Math.max(16, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return false;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const url = canvas.toDataURL(keepAlpha ? 'image/png' : 'image/jpeg', isNormal ? 0.95 : 0.85);
        const out = new Image();
        await new Promise((resolve) => { out.onload = resolve; out.onerror = resolve; out.src = url; });
        texture.image = out;
        texture.needsUpdate = true;
        return true;
    },

    // Atribut terkuantisasi/interleaved (meshopt, KHR_mesh_quantization) jadi Float32 biasa agar bisa di-export
    toFloat32(attr) {
        if (!attr) return attr;
        const interleaved = !!attr.isInterleavedBufferAttribute;
        const src = interleaved ? attr.data.array : attr.array;
        if (!src || (!interleaved && src instanceof Float32Array)) return attr;
        // skinIndex tetap bilangan bulat
        if (!attr.normalized && !interleaved && (src instanceof Uint8Array || src instanceof Uint16Array)) return attr;
        const size = attr.itemSize;
        const stride = interleaved ? attr.data.stride : size;
        const offset = interleaved ? attr.offset : 0;
        const out = new Float32Array(attr.count * size);
        let denom = 1;
        if (attr.normalized) {
            if (src instanceof Int8Array) denom = 127;
            else if (src instanceof Uint8Array) denom = 255;
            else if (src instanceof Int16Array) denom = 32767;
            else if (src instanceof Uint16Array) denom = 65535;
        }
        for (let i = 0; i < attr.count; i++) {
            for (let c = 0; c < size; c++) {
                const v = src[i * stride + offset + c] / denom;
                out[i * size + c] = attr.normalized ? Math.max(-1, v) : v;
            }
        }
        return new THREE.BufferAttribute(out, size, false);
    },

    // Buang vertex yang tidak lagi dirujuk index (semua atribut ikut dipetakan ulang, termasuk skin)
    compactVertices(geo) {
        const index = geo.index.array;
        const count = geo.attributes.position.count;
        const remap = new Int32Array(count).fill(-1);
        let used = 0;
        for (let i = 0; i < index.length; i++) if (remap[index[i]] === -1) remap[index[i]] = used++;
        if (used === count) return;
        for (const key in geo.attributes) {
            const attr = geo.attributes[key];
            const size = attr.itemSize;
            const out = new attr.array.constructor(used * size);
            for (let v = 0; v < count; v++) {
                const nv = remap[v];
                if (nv < 0) continue;
                for (let c = 0; c < size; c++) out[nv * size + c] = attr.array[v * size + c];
            }
            geo.setAttribute(key, new THREE.BufferAttribute(out, size, attr.normalized));
        }
        const newIndex = used > 65535 ? new Uint32Array(index.length) : new Uint16Array(index.length);
        for (let i = 0; i < index.length; i++) newIndex[i] = remap[index[i]];
        geo.setIndex(new THREE.BufferAttribute(newIndex, 1));
        geo.computeBoundingBox();
        geo.computeBoundingSphere();
    },

    async optimizeGeometry(scene, maxTriangles) {
        const simplifier = window.MeshoptSimplifier;
        if (simplifier && simplifier.ready) { try { await simplifier.ready; } catch (err) { /* lanjut tanpa decimation */ } }
        const keep = ['position', 'normal', 'uv', 'uv2', 'color', 'skinIndex', 'skinWeight'];

        const meshes = [];
        let total = 0;
        scene.traverse((child) => {
            if (!child.isMesh || !child.geometry || !child.geometry.attributes.position) return;
            const geo = child.geometry;
            const tris = Math.floor((geo.index ? geo.index.count : geo.attributes.position.count) / 3);
            meshes.push({ child, tris });
            total += tris;
        });
        // Batas berlaku untuk seluruh model: tiap mesh mendapat jatah sebanding ukurannya
        const ratio = total > maxTriangles ? maxTriangles / total : 1;
        let after = 0;

        meshes.forEach(({ child, tris }) => {
            const geo = child.geometry;
            for (const key in geo.attributes) {
                if (!keep.includes(key)) geo.deleteAttribute(key);
                else geo.setAttribute(key, this.toFloat32(geo.attributes[key]));
            }
            if (!geo.attributes.normal) geo.computeVertexNormals();
            if (!geo.index) {
                const n = geo.attributes.position.count;
                const idx = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
                for (let i = 0; i < n; i++) idx[i] = i;
                geo.setIndex(new THREE.BufferAttribute(idx, 1));
            }
            const hasMorph = geo.morphAttributes && Object.keys(geo.morphAttributes).some(k => geo.morphAttributes[k].length);
            const target = Math.max(64, Math.floor(tris * ratio));
            if (ratio < 1 && !hasMorph && simplifier && simplifier.supported && tris > target) {
                try {
                    const pos = geo.attributes.position;
                    const positions = new Float32Array(pos.count * 3);
                    for (let i = 0; i < pos.count; i++) {
                        positions[i * 3] = pos.getX(i);
                        positions[i * 3 + 1] = pos.getY(i);
                        positions[i * 3 + 2] = pos.getZ(i);
                    }
                    const indices = new Uint32Array(geo.index.array);
                    let [result] = simplifier.simplify(indices, positions, 3, target * 3, 0.05, ['LockBorder']);
                    if ((!result || result.length / 3 > target * 1.5) && simplifier.simplifySloppy) {
                        result = simplifier.simplifySloppy(indices, positions, 3, target * 3, 0.15)[0];
                    }
                    if (result && result.length >= 3) {
                        geo.setIndex(new THREE.BufferAttribute(new Uint32Array(result), 1));
                        geo.clearGroups();
                    }
                } catch (err) {
                    console.warn('[ModelCompress] Gagal mengurangi poligon:', err);
                }
            }
            if (!hasMorph) this.compactVertices(geo);
            after += Math.floor(geo.index.count / 3);
        });
        return { before: total, after };
    },

    exportGLB(scene, animations, maxTexture) {
        if (typeof THREE.GLTFExporter === 'undefined') return Promise.resolve(null);
        return new Promise((resolve) => {
            try {
                // three r128: parse(input, onDone, options)
                new THREE.GLTFExporter().parse(scene, (result) => {
                    resolve(result instanceof ArrayBuffer ? result : null);
                }, { binary: true, animations: animations || [], truncateDrawRange: true, onlyVisible: false, maxTextureSize: maxTexture });
            } catch (err) {
                console.warn('[ModelCompress] Export GLB gagal:', err);
                resolve(null);
            }
        });
    },

    // Mengubah scene di tempat, lalu mengembalikan GLB baru. Bila hasilnya tidak lebih kecil, buffer = null.
    async compress(scene, animations, opts, onProgress = () => {}) {
        const textures = [];
        const seen = new Set();
        scene.traverse((child) => {
            if (!child.isMesh || !child.material) return;
            (Array.isArray(child.material) ? child.material : [child.material]).forEach((mat) => {
                if (!mat) return;
                const alpha = !!(mat.transparent || mat.alphaTest > 0);
                this.textureSlots.forEach((slot) => {
                    const tex = mat[slot];
                    if (!tex || !tex.image || seen.has(tex)) return;
                    seen.add(tex);
                    textures.push({ tex, alpha: slot === 'map' ? alpha : slot === 'alphaMap', normal: slot === 'normalMap' });
                });
            });
        });
        for (let i = 0; i < textures.length; i++) {
            onProgress(0.05 + 0.45 * (i / Math.max(1, textures.length)), `Mengecilkan tekstur ${i + 1}/${textures.length}`);
            try {
                await this.downscaleTexture(textures[i].tex, opts.maxTexture, textures[i].alpha, textures[i].normal);
            } catch (err) {
                console.warn('[ModelCompress] Tekstur dilewati:', err);
            }
        }
        onProgress(0.55, 'Mengurangi poligon');
        await new Promise(r => setTimeout(r, 0));
        const geo = await this.optimizeGeometry(scene, opts.maxTriangles);
        onProgress(0.75, 'Menyusun file GLB');
        await new Promise(r => setTimeout(r, 0));
        const buffer = await this.exportGLB(scene, animations, opts.maxTexture);
        return { buffer, triangles: geo, textures: textures.length };
    }
};
window.PandoraModelCompress = PandoraModelCompress;
