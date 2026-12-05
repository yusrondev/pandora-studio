/* ===================================================================
   ASSET LIBRARY (Asset Browser ala Blender)
   Daftar model GLB yang sudah tersimpan di assets/imported/ sehingga bisa
   dipakai ulang di map mana pun tanpa upload ulang.
   - Grid / list, cari, filter dipakai / tidak dipakai
   - Klik pilih, klik ganda tambah ke scene, seret ke viewport untuk meletakkan
   - Thumbnail dibuat sekali di Studio lalu disimpan ke assets/imported/thumbs/
   =================================================================== */
const PandoraAssetLibrary = {
    assets: [],
    selected: null,
    query: '',
    filter: 'all',
    view: 'grid',
    loading: false,
    loaded: false,
    thumbBusy: false,
    thumbFailed: new Set(),
    thumbRenderer: null,
    root: null,

    init() {
        this.root = document.getElementById('asset-library-root');
        if (!this.root) return;
        try {
            this.view = localStorage.getItem('pandora.assetlib.view') === 'list' ? 'list' : 'grid';
        } catch (err) { /* storage opsional */ }
        this.render();

        // Muat daftar saat tab dibuka pertama kali
        const acc = document.getElementById('accordion-glb-importer');
        if (acc) {
            const check = () => { if (!acc.classList.contains('collapsed') && !this.loaded) this.refresh(); };
            new MutationObserver(check).observe(acc, { attributes: true, attributeFilter: ['class'] });
            check();
        }
        document.addEventListener('pointerdown', (e) => {
            if (this.menu && !this.menu.contains(e.target)) this.closeMenu();
        });
        window.addEventListener('blur', () => this.closeMenu());
    },

    open() {
        const acc = document.getElementById('accordion-glb-importer');
        if (acc) acc.classList.remove('collapsed');
        if (!this.loaded) this.refresh();
    },

    isVisible() {
        const acc = document.getElementById('accordion-glb-importer');
        return !!acc && !acc.classList.contains('collapsed');
    },

    async refresh() {
        this.loading = true;
        this.render();
        try {
            const res = await fetch('api/asset-library.php', { cache: 'no-store' });
            const json = await res.json();
            if (!json.success) throw new Error(json.error);
            this.assets = json.assets || [];
            this.loaded = true;
            if (this.selected && !this.assets.some(a => a.file === this.selected)) this.selected = null;
        } catch (err) {
            console.error('[AssetLibrary] Gagal memuat daftar asset:', err);
            this.toast('Gagal memuat Asset Library: ' + err.message, 'error');
        }
        this.loading = false;
        this.render();
        this.generateMissingThumbs();
    },

    async post(body) {
        const res = await fetch('api/asset-library.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        const json = await res.json();
        if (!json.success) throw new Error(json.error || 'Gagal');
        return json;
    },

    // PandoraToast dimatikan di Studio, jadi pesan tampil di status bar panel
    toast(msg, type = 'info') {
        this.notice = { msg, type };
        clearTimeout(this.noticeTimer);
        this.noticeTimer = setTimeout(() => { this.notice = null; this.renderStatus(); }, 4500);
        this.renderStatus();
    },

    renderStatus() {
        const el = this.root && this.root.querySelector('.al-status');
        if (!el) return;
        if (this.notice) {
            el.className = 'al-status al-status-' + this.notice.type;
            el.innerHTML = `<span>${this.esc(this.notice.msg)}</span>`;
            return;
        }
        const totalSize = this.assets.reduce((s, a) => s + a.size, 0);
        el.className = 'al-status';
        el.innerHTML = `<span>${this.visibleAssets().length} / ${this.assets.length} asset</span><span>${this.fmtSize(totalSize)}</span>`;
    },

    get(file) {
        return this.assets.find(a => a.file === file) || null;
    },

    visibleAssets() {
        const q = this.query.trim().toLowerCase();
        return this.assets.filter((a) => {
            if (q && !a.name.toLowerCase().includes(q)) return false;
            if (this.filter === 'used' && a.maps.length === 0) return false;
            if (this.filter === 'unused' && a.maps.length > 0) return false;
            if (this.filter === 'city' && !/^CV /.test(a.name)) return false;
            if (this.filter === 'china' && !/^CN /.test(a.name)) return false;
            return true;
        });
    },

    // Map yang sedang terbuka (dari dropdown map tersimpan)
    currentMapId() {
        const sel = document.getElementById('select-saved-maps');
        return sel ? sel.value : '';
    },

    /* ---------------- AKSI ---------------- */
    addToScene(file, point = null) {
        const asset = this.get(file);
        if (!asset || !window.glbImporterInstance) return;
        window.glbImporterInstance.addFromLibrary(asset.file, asset.name, point)
            .then(rec => this.toast(rec ? `"${asset.name}" ditambahkan ke scene` : 'Gagal memuat asset', rec ? 'info' : 'error'));
    },

    async rename(file, name) {
        const asset = this.get(file);
        name = String(name || '').trim();
        if (!asset || !name || name === asset.name) { this.render(); return; }
        try {
            const json = await this.post({ action: 'rename', file: asset.file, name });
            asset.name = json.name;
            this.assets.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
        } catch (err) {
            this.toast('Gagal mengganti nama: ' + err.message, 'error');
        }
        this.render();
    },

    async remove(file) {
        const asset = this.get(file);
        if (!asset) return;
        if (asset.maps.length > 0) {
            this.toast('Masih dipakai di: ' + asset.maps.map(m => m.name).join(', '), 'warning');
            return;
        }
        if (!confirm(`Hapus "${asset.name}" dari library?\nFile model akan dihapus dari project.`)) return;
        try {
            await this.post({ action: 'delete', file: asset.file });
            this.assets = this.assets.filter(a => a !== asset);
            if (this.selected === file) this.selected = null;
            this.render();
        } catch (err) {
            this.toast('Gagal menghapus: ' + err.message, 'error');
        }
    },

    async regenerateThumb(file) {
        const asset = this.get(file);
        if (!asset) return;
        this.thumbFailed.delete(file);
        asset.thumb = null;
        this.render();
        await this.makeThumb(asset);
        this.render();
    },

    /* ---------------- THUMBNAIL ---------------- */
    async generateMissingThumbs() {
        if (this.thumbBusy) return;
        this.thumbBusy = true;
        try {
            for (;;) {
                if (!this.isVisible()) break;
                const next = this.assets.find(a => !a.thumb && !this.thumbFailed.has(a.file));
                if (!next) break;
                await this.makeThumb(next);
                this.updateTile(next);
                await new Promise(r => setTimeout(r, 30));
            }
        } finally {
            this.thumbBusy = false;
        }
    },

    getThumbRenderer() {
        if (this.thumbRenderer) return this.thumbRenderer;
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
        renderer.setPixelRatio(1);
        renderer.setSize(192, 192, false);
        renderer.outputEncoding = THREE.sRGBEncoding;
        renderer.setClearColor(0x000000, 0);
        const scene = new THREE.Scene();
        scene.add(new THREE.HemisphereLight(0xffffff, 0x3a3a3a, 1.1));
        const key = new THREE.DirectionalLight(0xffffff, 1.3);
        key.position.set(4, 6, 5);
        scene.add(key);
        const rim = new THREE.DirectionalLight(0xbfd4ff, 0.5);
        rim.position.set(-5, 3, -4);
        scene.add(rim);
        const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 5000);
        this.thumbRenderer = { renderer, scene, camera };
        return this.thumbRenderer;
    },

    async makeThumb(asset) {
        const lib = window.PandoraImportedObjects;
        if (!lib) return;
        // Model yang sudah dipakai di scene: pakai ulang hasil parse-nya, jangan di-dispose
        const shared = lib.models.has(asset.file);
        let model;
        try {
            if (shared) {
                model = (await lib.loadModel(asset.file)).scene.clone(true);
            } else {
                if (window.MeshoptDecoder && window.MeshoptDecoder.ready) await window.MeshoptDecoder.ready;
                const buffer = window.PandoraAssetCache
                    ? await PandoraAssetCache.getAssetBuffer(asset.file)
                    : await (await fetch(asset.file)).arrayBuffer();
                const gltf = await new Promise((resolve, reject) => lib.getLoader().parse(buffer, '', resolve, reject));
                model = gltf.scene;
            }
        } catch (err) {
            console.warn('[AssetLibrary] Thumbnail gagal untuk ' + asset.name, err);
            this.thumbFailed.add(asset.file);
            return;
        }

        const { renderer, scene, camera } = this.getThumbRenderer();
        const pivot = new THREE.Group();
        pivot.add(model);
        const box = new THREE.Box3().setFromObject(model);
        const center = box.getCenter(new THREE.Vector3());
        model.position.sub(center);
        const sphere = box.getBoundingSphere(new THREE.Sphere());
        const radius = Math.max(sphere.radius, 0.001);
        const dist = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.02;
        camera.position.set(1, 0.75, 1.15).normalize().multiplyScalar(dist);
        camera.near = dist / 100;
        camera.far = dist * 10;
        camera.updateProjectionMatrix();
        camera.lookAt(0, 0, 0);

        scene.add(pivot);
        renderer.render(scene, camera);
        const png = renderer.domElement.toDataURL('image/png');
        scene.remove(pivot);

        if (!shared) {
            model.traverse((child) => {
                if (!child.isMesh) return;
                if (child.geometry) child.geometry.dispose();
                const mats = Array.isArray(child.material) ? child.material : [child.material];
                mats.forEach((m) => {
                    if (!m) return;
                    Object.values(m).forEach(v => { if (v && v.isTexture) v.dispose(); });
                    m.dispose();
                });
            });
        }

        try {
            const json = await this.post({ action: 'thumb', file: asset.file, png });
            asset.thumb = json.thumb;
        } catch (err) {
            // Tetap tampilkan di sesi ini walau tidak tersimpan
            asset.thumb = png;
            console.warn('[AssetLibrary] Thumbnail tidak tersimpan:', err);
        }
    },

    /* ---------------- RENDER ---------------- */
    esc(s) {
        return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    fmtSize(bytes) {
        if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
        return Math.max(1, Math.round(bytes / 1024)) + ' KB';
    },

    fmtDate(ts) {
        if (!ts) return '-';
        const d = new Date(ts * 1000);
        return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
    },

    ICONS: {
        search: '<path d="M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15zM21 21l-5.2-5.2"/>',
        grid: '<rect x="4" y="4" width="6.5" height="6.5"/><rect x="13.5" y="4" width="6.5" height="6.5"/><rect x="4" y="13.5" width="6.5" height="6.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5"/>',
        list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
        refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
        mesh: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
        add: '<path d="M12 5v14M5 12h14"/>',
        trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
        import: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'
    },

    icon(name) {
        return `<svg class="al-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${this.ICONS[name]}</svg>`;
    },

    thumbHtml(asset) {
        if (asset.thumb) return `<img src="${this.esc(asset.thumb)}" alt="" draggable="false">`;
        const failed = this.thumbFailed.has(asset.file);
        return `<span class="al-thumb-empty${failed ? '' : ' pending'}">${this.icon('mesh')}</span>`;
    },

    render() {
        if (!this.root) return;
        const list = this.visibleAssets();
        const mapId = this.currentMapId();
        const seg = (val, label) => `<button type="button" class="al-seg-btn${this.filter === val ? ' active' : ''}" data-filter="${val}">${label}</button>`;

        let body;
        if (this.loading && !this.loaded) {
            body = '<div class="al-empty">Memuat library...</div>';
        } else if (this.assets.length === 0) {
            body = `<div class="al-empty">Library masih kosong.<br>Klik <b>Import</b> atau seret file .glb ke viewport.</div>`;
        } else if (list.length === 0) {
            body = '<div class="al-empty">Tidak ada asset yang cocok.</div>';
        } else if (this.view === 'grid') {
            body = '<div class="al-grid">' + list.map(a => `
                <div class="al-tile${a.file === this.selected ? ' selected' : ''}" data-file="${this.esc(a.file)}" draggable="true" title="${this.esc(a.name)}">
                    <div class="al-thumb">${this.thumbHtml(a)}${a.maps.some(m => m.id === mapId) ? '<span class="al-dot" title="Dipakai di map ini"></span>' : ''}</div>
                    <div class="al-tile-name">${this.esc(a.name)}</div>
                </div>`).join('') + '</div>';
        } else {
            body = '<div class="al-list">' + list.map(a => `
                <div class="al-row${a.file === this.selected ? ' selected' : ''}" data-file="${this.esc(a.file)}" draggable="true">
                    <span class="al-row-thumb">${this.thumbHtml(a)}</span>
                    <span class="al-row-name">${this.esc(a.name)}</span>
                    <span class="al-row-meta">${a.maps.length ? a.maps.length + ' map' : '-'}</span>
                    <span class="al-row-meta">${this.fmtSize(a.size)}</span>
                </div>`).join('') + '</div>';
        }

        this.root.innerHTML = `
            <div class="al-header">
                <button type="button" class="al-btn al-btn-primary al-import" data-act="import" title="Import file .glb / .gltf: tersimpan ke Library dan langsung masuk scene">${this.icon('import')}Import</button>
                <label class="al-search">${this.icon('search')}<input type="text" id="al-search" placeholder="Cari asset" value="${this.esc(this.query)}" spellcheck="false"></label>
                <button type="button" class="al-seg-btn al-icon-btn al-solo" data-act="refresh" title="Muat ulang library">${this.icon('refresh')}</button>
                <a class="al-seg-btn al-solo" href="city-kit.html" title="City Kit: ekspor semua elemen kota Costa Vista ke Library" style="text-decoration:none;display:inline-flex;align-items:center;padding:0 8px;font-size:11px">Kit</a>
                <a class="al-seg-btn al-solo" href="china-kit.html" title="China Kit: kuil, pagoda, paifang, tembok kota, ornamen China kuno ke Library" style="text-decoration:none;display:inline-flex;align-items:center;padding:0 8px;font-size:11px">CN</a>
            </div>
            <div class="al-header">
                <div class="al-seg al-filter">${seg('all', 'Semua')}${seg('used', 'Dipakai')}${seg('unused', 'Belum')}${seg('city', 'Kota')}${seg('china', 'China')}</div>
                <div class="al-seg">
                    <button type="button" class="al-seg-btn al-icon-btn${this.view === 'grid' ? ' active' : ''}" data-view="grid" title="Thumbnail">${this.icon('grid')}</button>
                    <button type="button" class="al-seg-btn al-icon-btn${this.view === 'list' ? ' active' : ''}" data-view="list" title="Daftar">${this.icon('list')}</button>
                </div>
            </div>
            <div class="al-browser" title="Klik ganda atau seret ke viewport untuk menambahkan ke map">${body}</div>
            <div class="al-status"></div>
            ${this.detailsHtml()}
        `;
        this.renderStatus();
        this.bind();
    },

    // Detail ringkas asset terpilih: nama, info satu baris, aksi. Info lengkap ada di tooltip.
    detailsHtml() {
        const a = this.get(this.selected);
        if (!a) return '';
        const usedIn = a.maps.length ? a.maps.map(m => `${m.name} (${m.count}×)`).join(', ') : 'Belum dipakai';
        const tip = `${a.format} · ${this.fmtSize(a.size)} · ditambahkan ${this.fmtDate(a.added)}
${a.file}
Dipakai di: ${usedIn}`;
        return `
            <div class="al-selected" title="${this.esc(tip)}">
                <input type="text" id="al-name" value="${this.esc(a.name)}" spellcheck="false" title="Ganti nama (Enter)">
                <div class="al-meta">${this.fmtSize(a.size)} · ${a.maps.length ? 'dipakai di ' + a.maps.length + ' tempat' : 'belum dipakai'}</div>
                <div class="al-actions">
                    <button type="button" class="al-btn al-btn-primary" data-act="add">${this.icon('add')}Tambah ke Scene</button>
                    <button type="button" class="al-btn al-btn-icon" data-act="delete" title="${a.maps.length ? 'Masih dipakai: ' + this.esc(usedIn) : 'Hapus dari library'}" ${a.maps.length ? 'disabled' : ''}>${this.icon('trash')}</button>
                </div>
            </div>
        `;
    },

    // Ganti thumbnail satu tile tanpa render ulang (fokus input tetap)
    updateTile(asset) {
        if (!this.root) return;
        const sel = `[data-file="${CSS.escape(asset.file)}"]`;
        this.root.querySelectorAll(sel).forEach((el) => {
            const holder = el.querySelector('.al-thumb, .al-row-thumb');
            if (!holder) return;
            const dot = holder.querySelector('.al-dot');
            holder.innerHTML = this.thumbHtml(asset);
            if (dot) holder.appendChild(dot);
        });
    },

    bind() {
        const root = this.root;
        const search = root.querySelector('#al-search');
        if (search) {
            search.oninput = () => {
                this.query = search.value;
                const pos = search.selectionStart;
                this.render();
                const next = this.root.querySelector('#al-search');
                next.focus();
                next.setSelectionRange(pos, pos);
            };
            search.onkeydown = (e) => { if (e.key === 'Escape') { search.value = ''; search.oninput(); } e.stopPropagation(); };
        }
        root.querySelectorAll('[data-view]').forEach(btn => btn.onclick = () => {
            this.view = btn.dataset.view;
            try { localStorage.setItem('pandora.assetlib.view', this.view); } catch (err) { /* opsional */ }
            this.render();
        });
        root.querySelectorAll('[data-filter]').forEach(btn => btn.onclick = () => { this.filter = btn.dataset.filter; this.render(); });
        root.querySelectorAll('[data-act]').forEach(btn => btn.onclick = () => {
            const act = btn.dataset.act;
            if (act === 'refresh') this.refresh();
            else if (act === 'import') { const input = document.getElementById('input-import-glb'); if (input) input.click(); }
            else if (act === 'add') this.addToScene(this.selected);
            else if (act === 'delete') this.remove(this.selected);
        });

        const nameInput = root.querySelector('#al-name');
        if (nameInput) {
            const file = this.selected;
            nameInput.onkeydown = (e) => {
                e.stopPropagation();
                if (e.key === 'Enter') nameInput.blur();
                if (e.key === 'Escape') { nameInput.value = this.get(file).name; nameInput.blur(); }
            };
            nameInput.onchange = () => this.rename(file, nameInput.value);
        }

        root.querySelectorAll('.al-tile, .al-row').forEach((el) => {
            const file = el.dataset.file;
            el.onclick = () => { if (this.selected !== file) { this.selected = file; this.render(); } };
            el.ondblclick = () => this.addToScene(file);
            el.oncontextmenu = (e) => {
                e.preventDefault();
                if (this.selected !== file) { this.selected = file; this.render(); }
                this.openMenu(file, e.clientX, e.clientY);
            };
            el.ondragstart = (e) => {
                const a = this.get(file);
                e.dataTransfer.effectAllowed = 'copy';
                e.dataTransfer.setData('application/x-pandora-asset', file);
                e.dataTransfer.setData('text/plain', a ? a.name : '');
                const img = el.querySelector('img');
                if (img) e.dataTransfer.setDragImage(img, 24, 24);
            };
        });
    },

    /* ---------------- MENU KONTEKS ---------------- */
    openMenu(file, x, y) {
        this.closeMenu();
        const a = this.get(file);
        if (!a) return;
        const used = a.maps.length > 0;
        const menu = document.createElement('div');
        menu.className = 'al-menu';
        menu.innerHTML = `
            <div class="al-menu-title">${this.esc(a.name)}</div>
            <button type="button" data-m="add">Tambah ke Scene<kbd>Klik ganda</kbd></button>
            <button type="button" data-m="rename">Ganti Nama</button>
            <button type="button" data-m="thumb">Buat Ulang Thumbnail</button>
            <button type="button" data-m="copy">Salin Path File</button>
            <div class="al-menu-sep"></div>
            <button type="button" data-m="delete" ${used ? 'disabled' : ''}>Hapus dari Library</button>
        `;
        document.body.appendChild(menu);
        const r = menu.getBoundingClientRect();
        menu.style.left = Math.min(x, window.innerWidth - r.width - 4) + 'px';
        menu.style.top = Math.min(y, window.innerHeight - r.height - 4) + 'px';
        menu.querySelectorAll('[data-m]').forEach(btn => btn.onclick = () => {
            this.closeMenu();
            const m = btn.dataset.m;
            if (m === 'add') this.addToScene(file);
            else if (m === 'rename') { const inp = this.root.querySelector('#al-name'); if (inp) { inp.focus(); inp.select(); } }
            else if (m === 'thumb') this.regenerateThumb(file);
            else if (m === 'copy') { if (navigator.clipboard) navigator.clipboard.writeText(file); this.toast('Path disalin'); }
            else if (m === 'delete') this.remove(file);
        });
        this.menu = menu;
    },

    closeMenu() {
        if (this.menu) { this.menu.remove(); this.menu = null; }
    }
};
window.PandoraAssetLibrary = PandoraAssetLibrary;

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => PandoraAssetLibrary.init());
} else {
    PandoraAssetLibrary.init();
}
