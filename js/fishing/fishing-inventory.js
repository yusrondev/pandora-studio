/* =========================================================
   TAS IKAN (inventory hasil pancingan)
   - Tiap tangkapan disimpan sebagai item: jenis, panjang, berat, waktu. Kapasitas terbatas.
   - Tab "Tas": grid slot + panel detail (lepas ikan kembali ke air).
   - Tab "Koleksi": 14 jenis ikan, yang belum pernah didapat tampil sebagai siluet.
   - Gambar ikan di slot di-render dari mesh ikan 3D yang sama dengan di danau (sekali per jenis, lalu disimpan).
   Buka: tombol I atau irisan "Tas" di roda L1. Tab "Toko": jual ikan & beli joran.
   ========================================================= */
const FISH_BAG_CAPACITY = 30;
const FISH_RARITY_ORDER = ['Umum', 'Sedang', 'Jarang', 'Langka', 'Epik', 'Legendaris'];

// ---------- Gambar ikan (thumbnail) ----------
const PandoraFishThumbs = {
    cache: {},
    W: 384,
    H: 192,

    get(species) {
        if (this.cache[species]) return this.cache[species];
        let url = null;
        try { url = this.render3D(species); } catch (e) { url = null; }
        if (!url) url = this.svgFallback(species);
        this.cache[species] = url;
        return url;
    },

    // render mesh ikan Terra Paint ke render target, baca pikselnya, kecilkan 2x (antialias manual)
    render3D(species) {
        const TP = window.TerraPaint;
        if (!TP || !TP.fishSpecies || !TP.fishGeometry || !TP.fishMaterial || typeof renderer === 'undefined') return null;
        const k = TP.fishSpecies.findIndex(p => p.n === species);
        const src = k >= 0 ? TP.fishGeometry(k) : null;
        if (!src) return null;
        const geo = src.clone();
        const ph = new THREE.InstancedBufferAttribute(new Float32Array([0, -0.6, 0, 0]), 4); // amplitudo kibasan 0: badan lurus
        geo.setAttribute('aPh', ph);
        const mesh = new THREE.InstancedMesh(geo, TP.fishMaterial, 1);
        mesh.setMatrixAt(0, new THREE.Matrix4());
        mesh.frustumCulled = false;
        geo.computeBoundingBox();
        const bb = geo.boundingBox, cz = (bb.min.z + bb.max.z) / 2, cy = (bb.min.y + bb.max.y) / 2;
        mesh.position.set(0, -cy, -cz);
        const sc = new THREE.Scene();
        sc.add(mesh);
        sc.add(new THREE.HemisphereLight(0xe4ecf2, 0x3b3428, 0.95));
        const key = new THREE.DirectionalLight(0xfff4e2, 1.7);
        key.position.set(-2, 4, 2.5);
        sc.add(key);
        const rim = new THREE.DirectionalLight(0x9fc4dc, 0.7);
        rim.position.set(2, 1, -3);
        sc.add(rim);
        const W = this.W, H = this.H, asp = W / H;
        const len = bb.max.z - bb.min.z, hgt = bb.max.y - bb.min.y;
        const half = Math.max(len * 0.54, hgt * asp * 0.56);
        const cam = new THREE.OrthographicCamera(-half, half, half / asp, -half / asp, 0.1, 20);
        // dari sisi kiri ikan, sedikit dari atas: kepala (+z) menghadap kanan
        cam.position.set(-6, 1.3, 0.9);
        cam.lookAt(0, 0, 0);
        const rt = new THREE.WebGLRenderTarget(W, H);
        rt.texture.encoding = THREE.sRGBEncoding;
        const prevRT = renderer.getRenderTarget();
        const prevCol = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha();
        const prevShadow = renderer.shadowMap.autoUpdate;
        renderer.shadowMap.autoUpdate = false;
        renderer.setRenderTarget(rt);
        renderer.setClearColor(0x000000, 0);
        renderer.clear();
        renderer.render(sc, cam);
        const buf = new Uint8Array(W * H * 4);
        renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
        renderer.setRenderTarget(prevRT);
        renderer.setClearColor(prevCol, prevA);
        renderer.shadowMap.autoUpdate = prevShadow;
        rt.dispose();
        geo.dispose();
        let any = false;
        for (let i = 3; i < buf.length; i += 16) if (buf[i] > 8) { any = true; break; }
        if (!any) return null;
        const big = document.createElement('canvas');
        big.width = W; big.height = H;
        const bctx = big.getContext('2d');
        const img = bctx.createImageData(W, H);
        for (let y = 0; y < H; y++) img.data.set(buf.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4); // balik sumbu Y
        bctx.putImageData(img, 0, 0);
        const out = document.createElement('canvas');
        out.width = W / 2; out.height = H / 2;
        const octx = out.getContext('2d');
        octx.imageSmoothingQuality = 'high';
        octx.drawImage(big, 0, 0, W / 2, H / 2);
        return out.toDataURL('image/png');
    },

    // cadangan bila Terra Paint tidak ada: siluet ikan diwarnai sesuai jenis
    svgFallback(species) {
        const info = FISH_SPECIES_INFO[species] || FISH_SPECIES_INFO.Mas;
        const c = '#' + info.color.toString(16).padStart(6, '0');
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 48"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="#e8e2d2"/></linearGradient></defs>` +
            `<path d="M8 24c10-13 34-16 56-8l14-9-3 17 3 17-14-9c-22 8-46 5-56-8z" fill="url(#g)" stroke="#000" stroke-opacity=".35"/><circle cx="58" cy="21" r="2.2" fill="#111"/></svg>`;
        return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
    }
};

// ---------- Tas ----------
const PandoraFishBag = {
    isOpen: false,
    el: null,
    tab: 'bag',
    sort: 'new',
    sel: 0,
    armed: '',         // aksi yang sudah ditekan sekali dan menunggu konfirmasi ('release' / 'sell')
    ui: null,

    get creel() { return window.PandoraFishing ? PandoraFishing.creel : { items: [], best: {}, count: 0 }; },
    items() { return this.creel.items || (this.creel.items = []); },

    // dipanggil dari PandoraFishing saat ikan diangkat; kembalikan apakah masuk tas
    add(species, cm, kg) {
        const items = this.items();
        const c = this.creel;
        c.seen = c.seen || {};
        c.seen[species] = (c.seen[species] || 0) + 1;
        if (items.length >= FISH_BAG_CAPACITY) return false;
        items.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), sp: species, cm, kg, t: Date.now() });
        this.newIds = (this.newIds || 0) + 1;
        return true;
    },

    // ---------- Bangun ----------
    build() {
        if (this.el) return;
        const el = document.createElement('div');
        el.id = 'fish-bag';
        el.innerHTML = `
            <div class="fb-backdrop"></div>
            <div class="fb-panel">
                <div class="fb-head">
                    <div class="fb-tabs">
                        <button type="button" class="fb-tab" data-tab="bag">Tas</button>
                        <button type="button" class="fb-tab" data-tab="dex">Koleksi</button>
                        <button type="button" class="fb-tab" data-tab="shop">Toko</button>
                    </div>
                    <div class="fb-meta"><span class="fb-cap"></span><span class="fb-sum"></span></div>
                    <div class="fb-coins" title="Koin"><i class="fb-coin"></i><b>0</b><em class="fb-gain"></em></div>
                    <button type="button" class="fb-sort"></button>
                    <button type="button" class="fb-x" aria-label="Tutup"><kbd>Esc</kbd></button>
                </div>
                <div class="fb-body">
                    <div class="fb-grid-wrap"><div class="fb-grid"></div><div class="fb-empty">Tas masih kosong.<br>Lempar kail dan tangkap ikan pertamamu.</div></div>
                    <div class="fb-detail">
                        <div class="fb-pic"><img alt=""><svg class="fb-rodpic" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"></svg></div>
                        <div class="fb-rar"></div>
                        <div class="fb-name"></div>
                        <div class="fb-rows"></div>
                        <div class="fb-acts"></div>
                    </div>
                </div>
                <div class="fb-foot"></div>
            </div>`;
        document.body.appendChild(el);
        this.el = el;
        const q = (s) => el.querySelector(s);
        this.ui = {
            tabs: Array.from(el.querySelectorAll('.fb-tab')), cap: q('.fb-cap'), sum: q('.fb-sum'), sortBtn: q('.fb-sort'),
            grid: q('.fb-grid'), empty: q('.fb-empty'), detail: q('.fb-detail'), pic: q('.fb-pic img'), rar: q('.fb-rar'),
            name: q('.fb-name'), rows: q('.fb-rows'), acts: q('.fb-acts'), foot: q('.fb-foot'),
            rodPic: q('.fb-rodpic'), coins: q('.fb-coins b'), gain: q('.fb-gain'), coinsBox: q('.fb-coins')
        };
        el.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            const t = e.target;
            if (t.closest('.fb-backdrop') || t.closest('.fb-x')) { e.preventDefault(); this.close(); return; }
            const tab = t.closest('.fb-tab');
            if (tab) { this.setTab(tab.dataset.tab); return; }
            if (t.closest('.fb-sort')) { this.cycleSort(); return; }
            const act = t.closest('.fb-act');
            if (act) { if (!act.disabled) this.action(act.dataset.act); return; }
            const slot = t.closest('.fb-slot');
            if (slot && slot.dataset.i != null) { this.select(+slot.dataset.i); }
        });
        // jangan sampai sentuhan/klik tembus ke kontrol game di bawahnya
        ['click', 'mousedown', 'mouseup', 'contextmenu', 'touchstart', 'touchend', 'wheel'].forEach((t) => {
            el.addEventListener(t, (e) => {
                e.stopPropagation();
                if (t === 'contextmenu') e.preventDefault();
            }, { passive: t !== 'contextmenu' });
        });
    },

    // ---------- Buka / tutup ----------
    canOpen() {
        if (typeof isPlayMode === 'undefined' || !isPlayMode || !window.wolfCharacter) return false;
        if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) return false;
        if (window.PandoraGamePaused || (window.PandoraStageFlow && PandoraStageFlow.isTransitioning)) return false;
        if (typeof CinematicPlayer !== 'undefined' && CinematicPlayer.active) return false;
        if (window.PandoraFishing && ['fight', 'land', 'trophy', 'strike', 'cast'].includes(PandoraFishing.state)) return false;
        return true;
    },

    open(tab, focusId) {
        if (this.isOpen || !this.canOpen()) return;
        if (window.PandoraGearWheel && PandoraGearWheel.isOpen) PandoraGearWheel.close();
        if (window.PandoraFishing) PandoraFishing.buildHud(); // memuat data tas dari penyimpanan
        this.build();
        this.isOpen = true;
        this.armed = '';
        this.tab = tab || 'bag';
        this.sel = 0;
        if (this.tab === 'shop' && focusId) this.sel = Math.max(0, this.rodIds().indexOf(focusId));
        this.newIds = 0;
        window.PandoraUltimateCasting = true;
        document.body.classList.add('fish-bag-open');
        this.el.classList.add('open');
        this.render();
        if (window.PandoraFishing) PandoraFishing.sound('tick', 0.6);
    },

    close() {
        if (!this.isOpen) return;
        this.isOpen = false;
        // ditutup saat jari menyentuh: klik susulan dari jari yang sama tidak boleh mengenai tombol di bawahnya (jeda)
        window.PandoraOverlayClosedAt = performance.now();
        this.el.classList.remove('open');
        document.body.classList.remove('fish-bag-open');
        window.PandoraUltimateCasting = false;
        if (window.PandoraFishing) PandoraFishing.saveCreel();
    },

    toggle(tab) { if (this.isOpen) this.close(); else this.open(tab); },

    // gambar joran 3D (js/fishing/fishing-wheel.js), null bila belum bisa dirender
    rodThumb(id) { return window.PandoraRodThumbs ? PandoraRodThumbs.get(id) : null; },

    rodIds() { return typeof FISHING_ROD_TYPES !== 'undefined' ? Object.keys(FISHING_ROD_TYPES) : []; },
    coins() { return (this.creel.coins || 0); },

    // dipanggil roda L1 tiap frame: selama tas terbuka waktu game melambat seperti roda
    holdsTime() {
        if (!this.isOpen) return false;
        if (typeof isPlayMode === 'undefined' || !isPlayMode || (typeof CinematicPlayer !== 'undefined' && CinematicPlayer.active)) { this.close(); return false; }
        return true;
    },

    setTab(tab) {
        if (tab === this.tab) return;
        this.tab = tab;
        this.sel = 0;
        this.armed = '';
        this.render();
        if (window.PandoraFishing) PandoraFishing.sound('tick', 0.5);
    },

    cycleSort() {
        const order = ['new', 'heavy', 'rare'];
        this.sort = order[(order.indexOf(this.sort) + 1) % order.length];
        this.sel = 0;
        this.armed = '';
        this.render();
    },

    select(i) {
        if (i === this.sel) return;
        this.sel = i;
        this.armed = '';
        this.renderSelection();
        if (window.PandoraFishing) PandoraFishing.sound('tick', 0.4);
    },

    // ---------- Data tampilan ----------
    sortedItems() {
        const list = this.items().slice();
        const rank = (it) => FISH_RARITY_ORDER.indexOf((FISH_SPECIES_INFO[it.sp] || {}).rarity);
        if (this.sort === 'heavy') list.sort((a, b) => b.kg - a.kg);
        else if (this.sort === 'rare') list.sort((a, b) => rank(b) - rank(a) || b.kg - a.kg);
        else list.sort((a, b) => b.t - a.t);
        return list;
    },

    speciesList() {
        return Object.keys(FISH_SPECIES_INFO).sort((a, b) =>
            FISH_RARITY_ORDER.indexOf(FISH_SPECIES_INFO[a].rarity) - FISH_RARITY_ORDER.indexOf(FISH_SPECIES_INFO[b].rarity));
    },

    entries() {
        if (this.tab === 'bag') return this.sortedItems().map(it => ({ kind: 'item', sp: it.sp, it }));
        if (this.tab === 'shop') return this.rodIds().map(id => ({ kind: 'rod', id, t: FISHING_ROD_TYPES[id] }));
        const seen = this.creel.seen || {};
        return this.speciesList().map(sp => ({ kind: 'dex', sp, known: !!(seen[sp] || this.creel.best[sp]) }));
    },

    // ---------- Gambar ----------
    render() {
        const ui = this.ui;
        ui.tabs.forEach(b => b.classList.toggle('on', b.dataset.tab === this.tab));
        const items = this.items();
        const seen = this.creel.seen || {};
        const known = Object.keys(FISH_SPECIES_INFO).filter(sp => seen[sp] || this.creel.best[sp]).length;
        const total = items.reduce((s, it) => s + it.kg, 0);
        if (this.tab === 'bag') {
            ui.cap.innerHTML = `<b>${items.length}</b>/${FISH_BAG_CAPACITY}`;
            ui.cap.classList.toggle('full', items.length >= FISH_BAG_CAPACITY);
            ui.sum.textContent = fishBagKg(total);
            ui.sortBtn.style.display = '';
            ui.sortBtn.innerHTML = `<i>Urut</i>${{ new: 'Terbaru', heavy: 'Terberat', rare: 'Kelangkaan' }[this.sort]}`;
        } else if (this.tab === 'shop') {
            const F = window.PandoraFishing;
            const ids = this.rodIds();
            ui.cap.innerHTML = `<b>${ids.filter(id => !F || F.ownsRod(id)).length}</b>/${ids.length}`;
            ui.cap.classList.remove('full');
            ui.sum.textContent = 'joran dimiliki';
            ui.sortBtn.style.display = 'none';
        } else {
            ui.cap.innerHTML = `<b>${known}</b>/${Object.keys(FISH_SPECIES_INFO).length}`;
            ui.cap.classList.remove('full');
            ui.sum.textContent = 'jenis ditemukan';
            ui.sortBtn.style.display = 'none';
        }
        ui.coins.textContent = this.coins().toLocaleString('id-ID');
        const list = this.entries();
        this.list = list;
        let html = '';
        const F = window.PandoraFishing;
        const shownId = this.creel.show;
        list.forEach((e, i) => {
            if (e.kind === 'rod') {
                const owned = !F || F.ownsRod(e.id);
                const using = F && F.equipped && F.rodId === e.id;
                html += `<div class="fb-slot rod${owned ? ' owned' : ' locked'}${using ? ' using' : ''}" data-i="${i}" style="--rc:${e.t.look.icon}">${this.rodThumb(e.id) ? `<img class="fb-rodimg" src="${this.rodThumb(e.id)}" alt="">` : `<svg class="fb-rodico" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${typeof gearWheelRodIcon === 'function' ? gearWheelRodIcon(e.t) : ''}</svg>`}<span class="fb-w">${owned ? (using ? 'Dipakai' : 'Dimiliki') : fishCoinTxt(e.t.price || 0)}</span></div>`;
                return;
            }
            const info = FISH_SPECIES_INFO[e.sp];
            const r = info.rarity.toLowerCase();
            if (e.kind === 'item') {
                html += `<div class="fb-slot r-${r}${e.it.id === shownId ? ' shown' : ''}" data-i="${i}"><img src="${PandoraFishThumbs.get(e.sp)}" alt=""><span class="fb-w">${fishBagKg(e.it.kg)}</span></div>`;
            } else {
                html += `<div class="fb-slot r-${r}${e.known ? '' : ' unknown'}" data-i="${i}"><img src="${PandoraFishThumbs.get(e.sp)}" alt=""><span class="fb-w">${e.known ? info.name.replace(/^Ikan /, '') : '???'}</span></div>`;
            }
        });
        // slot kosong sisa kapasitas: memberi kesan tas berisi petak
        if (this.tab === 'bag') {
            const pad = Math.max(0, Math.min(FISH_BAG_CAPACITY, Math.ceil(Math.max(list.length, 12) / 6) * 6) - list.length);
            for (let i = 0; i < pad; i++) html += '<div class="fb-slot empty"></div>';
        }
        ui.grid.innerHTML = html;
        ui.empty.style.display = this.tab === 'bag' && !list.length ? '' : 'none';
        this.slotEls = Array.from(ui.grid.querySelectorAll('.fb-slot[data-i]'));
        const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        ui.foot.innerHTML = touch
            ? '<span>Ketuk ikan untuk melihat</span><span>Ketuk luar untuk menutup</span>'
            : `<span><kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> Pilih</span><span><kbd>Tab</kbd> ${{ bag: 'Koleksi', dex: 'Toko', shop: 'Tas' }[this.tab]}</span>` +
              (this.tab === 'bag' ? '<span><kbd>R</kbd> Urutkan</span><span><kbd>P</kbd> Pamerkan</span><span><kbd>J</kbd> Jual</span><span><kbd>X</kbd> Lepas</span>' : '') +
              (this.tab === 'shop' ? '<span><kbd>Enter</kbd> Beli / Pakai</span>' : '') + '<span><kbd>I</kbd> Tutup</span>';
        this.sel = Math.min(this.sel, Math.max(0, list.length - 1));
        this.renderSelection();
    },

    renderSelection() {
        const ui = this.ui;
        this.slotEls.forEach((s, i) => s.classList.toggle('sel', i === this.sel));
        const e = this.list[this.sel];
        ui.detail.classList.toggle('none', !e);
        if (!e) { ui.acts.innerHTML = ''; return; }
        if (e.kind === 'rod') { this.renderRod(e); return; }
        ui.detail.style.removeProperty('--rc');
        const info = FISH_SPECIES_INFO[e.sp];
        const best = this.creel.best[e.sp] || 0;
        ui.pic.src = PandoraFishThumbs.get(e.sp);
        ui.detail.className = 'fb-detail r-' + info.rarity.toLowerCase() + (e.kind === 'dex' && !e.known ? ' unknown' : '');
        ui.rar.textContent = info.rarity;
        let rows = [];
        if (e.kind === 'item') {
            ui.name.textContent = info.name;
            const rec = Math.abs(e.it.kg - best) < 1e-6;
            const F = window.PandoraFishing;
            const price = F ? F.fishPrice(e.it) : 0;
            const shown = this.creel.show === e.it.id;
            rows = [['Panjang', e.it.cm + ' cm'], ['Berat', fishBagKg(e.it.kg) + (rec ? ' <s>Rekor</s>' : '')], ['Harga jual', fishCoinTxt(price)], ['Ditangkap', fishBagAgo(e.it.t)]];
            this.setActs([
                { act: 'show', key: 'P', label: shown ? 'Sembunyikan' : 'Pamerkan', cls: shown ? 'on' : '' },
                { act: 'sell', key: 'J', label: this.armed === 'sell' ? 'Yakin jual?' : 'Jual · ' + fishCoinTxt(price), cls: 'gold' + (this.armed === 'sell' ? ' armed' : '') },
                { act: 'release', key: 'X', label: this.armed === 'release' ? 'Yakin lepas?' : 'Lepas ke air', cls: this.armed === 'release' ? 'armed' : '' }
            ]);
        } else {
            ui.name.textContent = e.known ? info.name : '???';
            const n = (this.creel.seen || {})[e.sp] || 0;
            rows = e.known
                ? [['Rekor', best ? fishBagKg(best) : '-'], ['Ditangkap', n + ' kali'], ['Ukuran', Math.round(info.size[0] * 100) + '–' + Math.round(info.size[1] * 100) + ' cm']]
                : [['Status', 'Belum ditemukan'], ['Petunjuk', fishBagHint(info.rarity)]];
            this.setActs([]);
        }
        ui.rows.innerHTML = rows.map(([k, v]) => `<div><em>${k}</em><b>${v}</b></div>`).join('');
        const sl = this.slotEls[this.sel];
        if (sl && sl.scrollIntoView) sl.scrollIntoView({ block: 'nearest' });
    },

    setActs(list) {
        this.ui.acts.innerHTML = list.map(a => `<button type="button" class="fb-act ${a.cls || ''}" data-act="${a.act}"${a.off ? ' disabled' : ''}>${a.key ? `<kbd>${a.key}</kbd> ` : ''}${a.label}</button>`).join('');
    },

    // detail joran di tab Toko
    renderRod(e) {
        const ui = this.ui, t = e.t, F = window.PandoraFishing;
        const owned = !F || F.ownsRod(e.id);
        const using = F && F.equipped && F.rodId === e.id;
        const thumb = this.rodThumb(e.id);
        ui.detail.className = 'fb-detail rod' + (thumb ? ' rod-3d' : '') + (owned ? '' : ' rod-locked');
        if (thumb) ui.pic.src = thumb;
        ui.detail.style.setProperty('--rc', t.look.icon);
        ui.rodPic.innerHTML = typeof gearWheelRodIcon === 'function' ? gearWheelRodIcon(t) : '';
        ui.rar.textContent = owned ? 'Dimiliki' : 'Toko';
        ui.name.textContent = t.name;
        const bait = typeof FISHING_TACKLE_TYPES !== 'undefined' ? FISHING_TACKLE_TYPES[t.tackle] : null;
        const bar = (v) => { const n = Math.max(1, Math.round(v * 10)); let h = ''; for (let j = 0; j < 10; j++) h += `<i${j < n ? ' class="on"' : ''}></i>`; return `<span class="fb-bar">${h}</span>`; };
        const st = typeof fishingRodStats === 'function' ? fishingRodStats(t) : [];
        const rows = [['Umpan', bait ? bait.short : '-']].concat(st.slice(0, 3).map(([k, v]) => [k, bar(v)]));
        if (!owned) rows.push(['Harga', fishCoinTxt(t.price || 0)]);
        ui.rows.innerHTML = rows.map(([k, v]) => `<div><em>${k}</em><b>${v}</b></div>`).join('');
        if (owned) this.setActs([{ act: 'use', key: 'Enter', label: using ? 'Sedang dipakai' : 'Pakai joran', off: using }]);
        else {
            const enough = this.coins() >= (t.price || 0);
            this.setActs([{ act: 'buy', key: 'Enter', label: enough ? 'Beli · ' + fishCoinTxt(t.price || 0) : 'Koin kurang · ' + fishCoinTxt(t.price || 0), cls: 'gold', off: !enough }]);
        }
        const sl = this.slotEls[this.sel];
        if (sl && sl.scrollIntoView) sl.scrollIntoView({ block: 'nearest' });
    },

    // tombol aksi. Lepas / jual ikan Epik ke atas perlu ditekan dua kali supaya tidak salah buang
    action(act) {
        const e = this.list && this.list[this.sel];
        const F = window.PandoraFishing;
        if (!e) return;
        if (e.kind === 'rod') {
            if (!F) return;
            if (act === 'buy' || (act === 'enter' && !F.ownsRod(e.id))) {
                if (!F.buyRod(e.id)) { F.sound('thud', 0.8); return; }
                this.flashCoins(-(e.t.price || 0));
                this.render();
            } else if (act === 'use' || act === 'enter') {
                if (F.equipped && F.rodId === e.id) return;
                this.close();
                F.equip(e.id);
            }
            return;
        }
        if (e.kind !== 'item') return;
        const info = FISH_SPECIES_INFO[e.sp];
        if (act === 'show') {
            if (F) F.setShown(this.creel.show === e.it.id ? null : e.it.id);
            this.armed = '';
            if (F) F.sound('tick', 0.7);
            this.render();
            return;
        }
        if (act !== 'sell' && act !== 'release') return;
        const precious = FISH_RARITY_ORDER.indexOf(info.rarity) >= 3;
        if (precious && this.armed !== act) { this.armed = act; this.renderSelection(); return; }
        this.armed = '';
        if (act === 'sell') {
            const got = F ? F.sellItem(e.it) : 0;
            if (got) this.flashCoins(got);
        } else {
            const items = this.items();
            const idx = items.indexOf(e.it);
            if (idx >= 0) items.splice(idx, 1);
            if (this.creel.show === e.it.id) this.creel.show = null;
            if (F) {
                F.saveCreel();
                F.sound('plop', 0.7);
            }
        }
        this.render();
    },

    // angka koin berdenyut, "+45" melayang sebentar
    flashCoins(delta) {
        const ui = this.ui;
        if (!ui) return;
        ui.gain.textContent = (delta > 0 ? '+' : '') + delta.toLocaleString('id-ID');
        ui.gain.classList.toggle('neg', delta < 0);
        ui.coinsBox.classList.remove('bump');
        void ui.coinsBox.offsetWidth;
        ui.coinsBox.classList.add('bump');
    },

    // ---------- Keyboard ----------
    onKeyDown(event) {
        if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
        const k = event.code;
        if (!this.isOpen) {
            if (k === 'KeyI' && !event.repeat && !(window.PandoraGearWheel && PandoraGearWheel.isOpen)) {
                const tgt = event.target;
                if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable)) return;
                event.preventDefault();
                this.open();
            }
            return;
        }
        // tas terbuka: semua tombol ditahan di sini supaya karakter tidak bergerak / memancing
        event.stopImmediatePropagation();
        event.preventDefault();
        if (event.repeat && /^Key[WASD]$/.test(k)) return;
        const n = this.list ? this.list.length : 0;
        const cols = this.columns();
        if (k === 'Escape' || k === 'KeyI') this.close();
        else if (k === 'Tab') this.setTab({ bag: 'dex', dex: 'shop', shop: 'bag' }[this.tab]);
        else if (k === 'KeyR' && this.tab === 'bag') this.cycleSort();
        else if (k === 'KeyX' || k === 'Delete' || k === 'Backspace') this.action('release');
        else if (k === 'KeyJ') this.action('sell');
        else if (k === 'KeyP') this.action('show');
        else if (k === 'Enter' || k === 'KeyB') this.action(this.tab === 'shop' ? 'enter' : '');
        else if (!n) return;
        else if (k === 'ArrowRight' || k === 'KeyD') this.select(Math.min(n - 1, this.sel + 1));
        else if (k === 'ArrowLeft' || k === 'KeyA') this.select(Math.max(0, this.sel - 1));
        else if (k === 'ArrowDown' || k === 'KeyS') this.select(Math.min(n - 1, this.sel + cols));
        else if (k === 'ArrowUp' || k === 'KeyW') this.select(Math.max(0, this.sel - cols));
    },

    columns() {
        const g = this.ui && this.ui.grid;
        if (!g) return 6;
        const cs = getComputedStyle(g).gridTemplateColumns;
        return Math.max(1, cs.split(' ').length);
    }
};

function fishCoinTxt(n) { return Math.round(n).toLocaleString('id-ID') + ' koin'; }
function fishBagKg(kg) { return kg >= 1 ? kg.toFixed(2) + ' kg' : Math.round(kg * 1000) + ' g'; }
function fishBagAgo(t) {
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return 'Barusan';
    if (s < 3600) return Math.floor(s / 60) + ' mnt lalu';
    if (s < 86400) return Math.floor(s / 3600) + ' jam lalu';
    return Math.floor(s / 86400) + ' hari lalu';
}
function fishBagHint(r) {
    return { Umum: 'Banyak di air dangkal', Sedang: 'Suka dasar berlumpur', Jarang: 'Butuh kesabaran', Langka: 'Jarang menyambar umpan', Epik: 'Pemangsa kuat, senar harus kuat', Legendaris: 'Hanya sedikit yang pernah melihatnya' }[r] || '';
}

window.PandoraFishBag = PandoraFishBag;
window.PandoraFishThumbs = PandoraFishThumbs;
window.addEventListener('keydown', (e) => PandoraFishBag.onKeyDown(e), true);
