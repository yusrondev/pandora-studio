/* =========================================================
   RODA PILIHAN L1 (gaya roda senjata): tangan kosong + empat jenis joran. Tiap joran membawa umpannya
   sendiri dan punya spesifikasi & warna berbeda (FISHING_ROD_TYPES), jadi pemain cukup memilih joran.
   L1 / E membuka roda, waktu melambat, layar meredup. Mouse: arahkan lalu klik (atau tahan E,
   arahkan, lepas). Sentuh: ketuk irisan untuk melihat, ketuk lagi untuk memakai.
   Jurus (Bunshin, Rage, Ghosting) sengaja tidak ada: game difokuskan ke memancing dulu.
   ========================================================= */
const GEAR_WHEEL_TIMESCALE = 0.06;
const GEAR_WHEEL_RECOVER = 0.25;
// Online: dunia milik bersama tidak boleh melambat karena satu pemain membuka roda / tas. Waktu lambat di host
// memperlambat simulasi & siaran ikan ke semua joiner (terlihat membeku) dan senar/kail pemain itu melayang.
function gearWheelSlowScale() {
    return window.PandoraNet && PandoraNet.inGame ? 1 : GEAR_WHEEL_TIMESCALE;
}
// sedang mengetik (chat, nama, kode): tombol huruf milik kolom teks, bukan aksi game
function pandoraIsTyping(e) {
    const t = (e && e.target) || document.activeElement;
    return !!(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable));
}
window.pandoraIsTyping = pandoraIsTyping;

const GEAR_WHEEL_ICONS = {
    bag: '<path d="M10 19h28l-3 21H13z" /><path d="M17 19c0-6 3-10 7-10s7 4 7 10" /><path d="M16 27c4-3 9-3 13 0l4-3-1 4 1 4-4-3c-4 3-9 3-13 0z" fill="currentColor" stroke="none" />',
    hand: '<path d="M17 27V14a2.6 2.6 0 015.2 0v9M22.2 23V10.5a2.6 2.6 0 015.2 0V23M27.4 23V12.5a2.6 2.6 0 015.2 0V24M32.6 24.5v-7a2.6 2.6 0 015.2 0V30c0 7.5-5.2 12.5-12.4 12.5h-1.2c-4.6 0-7.6-2.6-9.6-6.4l-4.2-8.2a2.7 2.7 0 014.7-2.6L17 27" />'
};
// ikon joran: batang berwarna sesuai joran, tebal mengikuti kekuatannya, reel & senar dengan warna teks
function gearWheelRodIcon(t) {
    const w = (1.8 + t.strength * 1.5).toFixed(1);
    const nodes = t.look.nodes ? `<path d="M15.5 31l2.6 2.4M21.5 24.2l2.6 2.4M27.5 17.4l2.6 2.4M33.5 10.6l2.6 2.4" stroke="#3b2c1a" stroke-width="1.6" />` : '';
    return `<path d="M9 40L39 6" stroke="${t.look.icon}" stroke-width="${w}" />${nodes}` +
        `<path d="M9 40l3.6-4.1" stroke-width="${(+w + 1.6).toFixed(1)}" />` +
        `<circle cx="15" cy="35.5" r="3.4" /><path d="M15 35.5l-3.2 3" />` +
        `<path d="M39 6v20" stroke-width="1.3" stroke-dasharray="2 2.4" /><path d="M39 26c-1.8 0-2.4 2-2.4 4.2s1 4.8 2.4 4.8 2.4-2.6 2.4-4.8S40.8 26 39 26z" fill="currentColor" stroke="none" />`;
}

// ---------- Gambar joran 3D (roda L1 & Toko) ----------
// Model joran yang sama dengan yang dipegang karakter dirender sekali per jenis ke gambar transparan,
// di-zoom ke gagang, reel & pangkal batang (ujung batang keluar bingkai ke kanan atas) supaya detailnya terlihat.
const PandoraRodThumbs = {
    cache: {},
    S: 512,
    // bingkai & cahaya: titik tengah di batang (y lokal), setengah lebar bingkai (m), kekuatan lampu
    view: { cy: 0.42, half: 0.17, hemi: 0.55, key: 1.1, rim: 0.7 },

    get(id) {
        if (id in this.cache) return this.cache[id];
        let url = null;
        try { url = this.render(id); } catch (e) { console.warn('[RodThumb] gagal', id, e); url = null; }
        // gagal (renderer belum siap): jangan disimpan, coba lagi lain kali
        if (url) this.cache[id] = url;
        return url;
    },

    render(id) {
        if (typeof renderer === 'undefined' || !window.PandoraFishingGear || !FISHING_ROD_TYPES[id]) return null;
        const rod = PandoraFishingGear.buildRod(id);
        const g = rod.group;
        // joran miring 45° (pangkal kiri bawah -> ujung kanan atas), reel menggantung ke bawah & sedikit ke kamera
        const yImg = new THREE.Vector3(1, 1, 0).normalize();
        const c = 0.9, s = 0.44;
        const zImg = new THREE.Vector3(-0.7071 * c, 0.7071 * c, -s).normalize();
        const xImg = new THREE.Vector3().crossVectors(yImg, zImg).normalize();
        zImg.crossVectors(xImg, yImg).normalize();
        g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xImg, yImg, zImg));
        g.updateMatrixWorld(true);
        // bingkai: dari tutup pangkal sampai sedikit lewat ikatan pertama batang
        const V = this.view;
        const center = new THREE.Vector3(0, V.cy, -0.03).applyMatrix4(g.matrixWorld);
        const half = V.half;
        const sc = new THREE.Scene();
        sc.add(g);
        sc.add(new THREE.HemisphereLight(0xfff1dc, 0x3a2a1a, V.hemi));
        const key = new THREE.DirectionalLight(0xfff0d8, V.key);
        key.position.set(-1.5, 2.5, 3);
        sc.add(key);
        const rim = new THREE.DirectionalLight(0xa8d8e0, V.rim);
        rim.position.set(2, -0.5, -2.5);
        sc.add(rim);
        const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.01, 20);
        cam.position.copy(center).add(new THREE.Vector3(0, 0, 4));
        cam.lookAt(center);
        const S = this.S;
        const rt = new THREE.WebGLRenderTarget(S, S, { samples: 4 });
        rt.texture.encoding = THREE.sRGBEncoding;
        const prevRT = renderer.getRenderTarget();
        const prevCol = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha();
        const prevShadow = renderer.shadowMap.autoUpdate;
        renderer.shadowMap.autoUpdate = false;
        renderer.setRenderTarget(rt);
        renderer.setClearColor(0x000000, 0);
        renderer.clear();
        renderer.render(sc, cam);
        const buf = new Uint8Array(S * S * 4);
        renderer.readRenderTargetPixels(rt, 0, 0, S, S, buf);
        renderer.setRenderTarget(prevRT);
        renderer.setClearColor(prevCol, prevA);
        renderer.shadowMap.autoUpdate = prevShadow;
        rt.dispose();
        rod.dispose();
        let any = false;
        for (let i = 3; i < buf.length; i += 32) if (buf[i] > 8) { any = true; break; }
        if (!any) return null;
        const big = document.createElement('canvas');
        big.width = S; big.height = S;
        const bctx = big.getContext('2d');
        const img = bctx.createImageData(S, S);
        for (let y = 0; y < S; y++) img.data.set(buf.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4); // balik sumbu Y
        bctx.putImageData(img, 0, 0);
        const out = document.createElement('canvas');
        out.width = S / 2; out.height = S / 2;
        const octx = out.getContext('2d');
        octx.imageSmoothingQuality = 'high';
        octx.drawImage(big, 0, 0, S / 2, S / 2);
        return out.toDataURL('image/png');
    }
};
window.PandoraRodThumbs = PandoraRodThumbs;

const PandoraGearWheel = {
    isOpen: false,
    hover: 0,
    el: null,
    openedAt: 0,
    keyHeld: false,
    movedByPointer: false,
    recover: 0,
    lastPointerType: 'mouse',

    slots: [
        { id: 'hand', kind: 'hand', label: 'Tangan', title: 'Tangan Kosong', desc: 'Simpan joran dan berjalan bebas dengan tangan kosong.' },
        { id: 'bambu', kind: 'rod', label: 'Bambu' },
        { id: 'karbon', kind: 'rod', label: 'Karbon' },
        { id: 'fiber', kind: 'rod', label: 'Fiber' },
        { id: 'ultralight', kind: 'rod', label: 'Ultralight' }
    ],

    // ---------- Bangun ----------
    build() {
        if (this.el) return;
        const n = this.slots.length;
        const C = 260, R0 = 112, R1 = 236, RR = 226, GAP = 1.1;
        const toXY = (r, deg) => {
            const a = THREE.MathUtils.degToRad(deg);
            return [C + Math.cos(a) * r, C + Math.sin(a) * r];
        };
        let wedges = '';
        this.slots.forEach((slot, i) => {
            const mid = -90 + i * (360 / n);
            const a0 = mid - 180 / n + GAP, a1 = mid + 180 / n - GAP;
            const [x0, y0] = toXY(R1, a0), [x1, y1] = toXY(R1, a1), [x2, y2] = toXY(R0, a1), [x3, y3] = toXY(R0, a0);
            const d = `M${x0.toFixed(1)} ${y0.toFixed(1)}A${R1} ${R1} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}A${R0} ${R0} 0 0 0 ${x3.toFixed(1)} ${y3.toFixed(1)}Z`;
            // pita tepi luar: menyala saat irisan dipilih
            const [r0x, r0y] = toXY(RR, a0), [r1x, r1y] = toXY(RR, a1);
            const rim = `M${x0.toFixed(1)} ${y0.toFixed(1)}A${R1} ${R1} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}L${r1x.toFixed(1)} ${r1y.toFixed(1)}A${RR} ${RR} 0 0 0 ${r0x.toFixed(1)} ${r0y.toFixed(1)}Z`;
            const [ix, iy] = toXY((R0 + R1) / 2 + 4, mid);
            // joran: gambar model 3D (zoom ke gagang & reel); ikon garis hanya cadangan bila render gagal
            const rodImg = slot.kind === 'rod' ? PandoraRodThumbs.get(slot.id) : null;
            const ico = rodImg
                ? `<image class="gw-ico gw-rodimg" href="${rodImg}" x="${(ix - 42).toFixed(1)}" y="${(iy - 62).toFixed(1)}" width="84" height="84" />`
                : `<g class="gw-ico" transform="translate(${(ix - 20).toFixed(1)} ${(iy - 28).toFixed(1)}) scale(0.84)" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${slot.kind === 'rod' ? gearWheelRodIcon(FISHING_ROD_TYPES[slot.id]) : GEAR_WHEEL_ICONS[slot.id]}</g>`;
            wedges += `<g class="gw-wedge gw-${slot.kind}" data-i="${i}">
                <path class="gw-shape" d="${d}" />
                <path class="gw-rim" d="${rim}" />
                ${ico}
                <text class="gw-lab" x="${ix.toFixed(1)}" y="${(iy + 28).toFixed(1)}">${slot.label}</text>
            </g>`;
        });
        const el = document.createElement('div');
        el.id = 'gear-wheel';
        el.innerHTML = `
            <div class="gw-backdrop"></div>
            <div class="gw-stage">
            <div class="gw-wrap">
                <svg class="gw-svg" viewBox="0 0 520 520" aria-hidden="true">
                    <defs>
                        <radialGradient id="gwHover" cx="50%" cy="50%" r="50%">
                            <stop offset="45%" stop-color="rgba(255,181,97,0.05)" />
                            <stop offset="100%" stop-color="rgba(255,181,97,0.34)" />
                        </radialGradient>
                    </defs>
                    <circle class="gw-ring" cx="260" cy="260" r="244" />
                    <circle class="gw-ring in" cx="260" cy="260" r="104" />
                    ${wedges}
                </svg>
                <div class="gw-center">
                    <div class="gw-kicker"></div>
                    <div class="gw-name"></div>
                    <button type="button" class="gw-use">Pakai</button>
                </div>
            </div>
            <div class="gw-detail">
                <div class="gw-dpic"><img alt=""></div>
                <div class="gw-dhead"><span class="gw-dname"></span></div>
                <div class="gw-desc"></div>
                <div class="gw-stats"></div>
            </div>
            </div>
            <div class="gw-help"></div>`;
        document.body.appendChild(el);
        this.el = el;
        this.svg = el.querySelector('.gw-svg');
        this.wedgeEls = Array.from(el.querySelectorAll('.gw-wedge'));
        const q = (s) => el.querySelector(s);
        this.ui = { kicker: q('.gw-kicker'), name: q('.gw-name'), desc: q('.gw-desc'), stats: q('.gw-stats'), use: q('.gw-use'), help: q('.gw-help'), dname: q('.gw-dname'), dpic: q('.gw-dpic'), dimg: q('.gw-dpic img') };
        this.bindEvents();
        this.resize();
        window.addEventListener('resize', () => this.resize());
    },

    resize() {
        if (!this.el) return;
        // layar lebar: panel keterangan di samping roda; layar tegak: di bawahnya
        const wide = window.innerWidth >= window.innerHeight * 1.05;
        const size = wide
            ? Math.min(window.innerWidth - 330, window.innerHeight * 0.84, 560)
            : Math.min(window.innerWidth * 0.94, window.innerHeight * 0.6, 560);
        this.el.style.setProperty('--gw', Math.round(Math.max(240, size)) + 'px');
        this.el.classList.toggle('gw-wide', wide);
        this.el.classList.toggle('gw-compact', size < 400);
    },

    bindEvents() {
        const el = this.el;
        el.addEventListener('pointermove', (e) => {
            this.lastPointerType = e.pointerType || 'mouse';
            if (e.pointerType !== 'mouse') return;
            const i = this.slotAt(e.clientX, e.clientY);
            if (i >= 0 && i !== this.hover) {
                this.hover = i;
                this.movedByPointer = true;
                this.render();
                if (window.PandoraFishing) PandoraFishing.sound('tick', 0.6);
            }
        });
        el.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.lastPointerType = e.pointerType || 'mouse';
            if (e.target.closest('.gw-use')) { this.confirm(); return; }
            const i = this.slotAt(e.clientX, e.clientY);
            if (i < 0) {
                // ketuk di luar roda: tutup tanpa mengganti apa pun
                if (!e.target.closest('.gw-center')) this.close();
                return;
            }
            if (e.pointerType === 'mouse' || i === this.hover) {
                this.hover = i;
                this.confirm();
            } else {
                this.hover = i;
                this.render();
            }
        });
        // touchstart dicegah: tanpa ini ketukan yang menutup roda menjadi "klik hantu" pada tombol di bawahnya
        ['click', 'mousedown', 'mouseup', 'contextmenu', 'touchstart', 'touchend'].forEach((t) => {
            el.addEventListener(t, (e) => {
                e.stopPropagation();
                if (t === 'contextmenu' || t === 'touchstart' || t === 'touchend') e.preventDefault();
            }, { passive: false });
        });
    },

    slotAt(cx, cy) {
        const r = this.svg.getBoundingClientRect();
        const s = r.width / 520;
        const dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
        const d = Math.hypot(dx, dy) / s;
        if (d < 116 * 0.92 || d > 290) return -1;
        let deg = THREE.MathUtils.radToDeg(Math.atan2(dy, dx)) + 90;
        deg = (deg + 360 + 180 / this.slots.length) % 360;
        return Math.floor(deg / (360 / this.slots.length));
    },

    // ---------- Buka / tutup ----------
    canOpen() {
        if (typeof isPlayMode === 'undefined' || !isPlayMode || !window.wolfCharacter) return false;
        if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) return false;
        if (window.PandoraGamePaused || (window.PandoraStageFlow && PandoraStageFlow.isTransitioning)) return false;
        if (typeof CinematicPlayer !== 'undefined' && CinematicPlayer.active) return false;
        if (window.PandoraDodge && PandoraDodge.isBusy(wolfCharacter)) return false;
        // saat ikan sedang ditarik / disorot roda tidak dibuka
        if (window.PandoraFishing && ['fight', 'land', 'trophy', 'strike', 'cast'].includes(PandoraFishing.state)) return false;
        return true;
    },

    toggle() {
        if (this.isOpen) this.close();
        else this.open();
    },

    open() {
        if (this.isOpen || !this.canOpen()) return;
        this.build();
        this.isOpen = true;
        this.openedAt = performance.now();
        this.movedByPointer = false;
        this.recover = 0;
        // irisan awal = joran yang sedang dipegang, atau tangan kosong
        const F = window.PandoraFishing;
        this.hover = F && F.equipped ? Math.max(0, this.slots.findIndex(s => s.id === F.rodId)) : 0;
        if (window.PandoraBackflip) PandoraBackflip.stop(wolfCharacter);
        window.PandoraUltimateCasting = true;
        window.PandoraTimeScale = gearWheelSlowScale();
        document.body.classList.add('gear-wheel-open');
        this.el.classList.add('open');
        const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
        this.ui.help.innerHTML = touch
            ? '<span>Geser + lepas untuk ganti</span><span>Ketuk 2x untuk memakai</span><span>Ketuk luar untuk batal</span>'
            : '<span><kbd>←</kbd><kbd>→</kbd> Pilih</span><span><kbd>Klik</kbd> Pakai</span><span><kbd>I</kbd> Tas</span><span><kbd>Esc</kbd> Batal</span>';
        this.render();
        if (navigator.vibrate) navigator.vibrate(10);
    },

    close() {
        if (!this.isOpen) return;
        this.isOpen = false;
        this.keyHeld = false;
        window.PandoraOverlayClosedAt = performance.now();
        this.el.classList.remove('open', 'gw-quick');
        document.body.classList.remove('gear-wheel-open');
        window.PandoraUltimateCasting = false;
        // waktu kembali normal secara halus
        this.recover = GEAR_WHEEL_RECOVER;
    },

    update(realDt) {
        // tas ikan terbuka: waktu ditahan lambat seperti roda, lalu pulih halus saat ditutup
        if (window.PandoraFishBag && PandoraFishBag.holdsTime()) {
            window.PandoraTimeScale = gearWheelSlowScale();
            this.recover = GEAR_WHEEL_RECOVER;
            return;
        }
        if (this.isOpen) {
            if (!this.canStayOpen()) { this.close(); return; }
            window.PandoraTimeScale = gearWheelSlowScale();
        } else if (this.recover > 0) {
            this.recover = Math.max(0, this.recover - realDt);
            const k = THREE.MathUtils.smootherstep(1 - this.recover / GEAR_WHEEL_RECOVER, 0, 1);
            window.PandoraTimeScale = THREE.MathUtils.lerp(gearWheelSlowScale(), 1, k);
        }
    },

    canStayOpen() {
        if (typeof isPlayMode === 'undefined' || !isPlayMode) return false;
        if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) return false;
        if (typeof CinematicPlayer !== 'undefined' && CinematicPlayer.active) return false;
        return true;
    },

    // ---------- Pilihan ----------
    confirm() {
        const slot = this.slots[this.hover];
        const F = window.PandoraFishing;
        if (F) {
            if (slot.kind === 'hand') F.unequip(false);
            else if (slot.kind === 'rod' && !F.ownsRod(slot.id)) {
                // joran belum dibeli: buka Toko langsung pada joran itu
                this.close();
                if (window.PandoraFishBag) PandoraFishBag.open('shop', slot.id);
                return;
            } else if (slot.kind === 'rod') F.equip(slot.id);
        }
        this.close();
        if (slot.kind === 'bag' && window.PandoraFishBag) PandoraFishBag.open();
    },

    isEquipped(slot) {
        const F = window.PandoraFishing;
        if (slot.kind === 'bag') return false;
        if (!F) return slot.kind === 'hand';
        if (slot.kind === 'hand') return !F.equipped;
        return F.equipped && F.rodId === slot.id;
    },

    // ---------- Gambar isi ----------
    render() {
        if (!this.el) return;
        const F0 = window.PandoraFishing;
        this.wedgeEls.forEach((w, i) => {
            const sl = this.slots[i];
            w.classList.toggle('hover', i === this.hover);
            w.classList.toggle('equipped', this.isEquipped(sl));
            w.classList.toggle('locked', !!(F0 && sl.kind === 'rod' && !F0.ownsRod(sl.id)));
        });
        const slot = this.slots[this.hover];
        const ui = this.ui;
        let title = slot.title || slot.label, kicker = '', desc = slot.desc || '', stats = null;
        if (slot.kind === 'rod') {
            const t = FISHING_ROD_TYPES[slot.id];
            title = t.name;
            desc = t.desc;
            stats = fishingRodStats(t);
            const bait = FISHING_TACKLE_TYPES[t.tackle];
            const owned = !window.PandoraFishing || PandoraFishing.ownsRod(slot.id);
            kicker = owned ? 'Umpan ' + (bait ? bait.short.toLowerCase() : '-')
                : 'Terkunci · ' + (t.price || 0) + ' koin';
            if (!owned) desc = t.desc + ' Beli di Toko (tas) dengan koin hasil menjual ikan.';
        } else if (slot.kind === 'bag') {
            const n = window.PandoraFishing ? (PandoraFishing.creel.items || []).length : 0;
            kicker = n + ' / ' + FISH_BAG_CAPACITY + ' ekor';
        } else {
            kicker = 'Simpan joran';
        }
        // pratinjau joran 3D di panel keterangan
        const rodPic = slot.kind === 'rod' ? PandoraRodThumbs.get(slot.id) : null;
        ui.dpic.style.display = rodPic ? '' : 'none';
        if (rodPic && ui.dimg.getAttribute('src') !== rodPic) ui.dimg.src = rodPic;
        ui.dpic.classList.toggle('locked', !!(slot.kind === 'rod' && F0 && !F0.ownsRod(slot.id)));
        ui.kicker.textContent = kicker;
        ui.name.textContent = slot.label;
        ui.dname.textContent = title;
        ui.desc.textContent = desc;
        ui.stats.innerHTML = '';
        if (stats) {
            // bar bersegmen 10 petak seperti statistik senjata di game
            stats.forEach(([label, v]) => {
                const row = document.createElement('div');
                row.className = 'gw-stat';
                const n = Math.max(1, Math.round(v * 10));
                let seg = '';
                for (let j = 0; j < 10; j++) seg += `<i${j < n ? ' class="on"' : ''}></i>`;
                row.innerHTML = `<em></em><span>${seg}</span>`;
                row.querySelector('em').textContent = label;
                ui.stats.appendChild(row);
            });
        }
        ui.use.style.display = this.lastPointerType !== 'mouse' ? '' : 'none';
        ui.use.textContent = slot.kind === 'rod' && window.PandoraFishing && !PandoraFishing.ownsRod(slot.id) ? 'Ke Toko' : 'Pakai';
    },

    // ---------- Keyboard ----------
    onKeyDown(event) {
        if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
        if (!this.isOpen && pandoraIsTyping(event)) return;
        if (event.code === 'KeyE') {
            event.preventDefault();
            if (event.repeat) return;
            if (!this.isOpen) {
                this.open();
                this.keyHeld = this.isOpen;
            } else {
                this.confirm();
            }
            return;
        }
        if (!this.isOpen) return;
        const k = event.code;
        const handled = ['Escape', 'Enter', 'Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyQ'];
        // tombol roda tidak boleh sampai ke kontrol gerak (Space jadi lompat setelah roda tertutup)
        if (handled.includes(k)) event.stopImmediatePropagation();
        // tombol gerak yang sedang ditahan (lari) berulang otomatis: abaikan supaya pilihan tidak berputar sendiri
        if (event.repeat && /^Key[WASD]$/.test(k)) return;
        if (k === 'Escape') {
            event.preventDefault();
            this.close();
        } else if (k === 'Enter' || k === 'Space') {
            event.preventDefault();
            this.confirm();
        } else if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'KeyA' || k === 'KeyD' || k === 'ArrowUp' || k === 'ArrowDown') {
            event.preventDefault();
            const step = (k === 'ArrowRight' || k === 'KeyD' || k === 'ArrowDown') ? 1 : -1;
            this.hover = (this.hover + step + this.slots.length) % this.slots.length;
            this.render();
        }
    },

    onKeyUp(event) {
        if (event.code !== 'KeyE' || !this.keyHeld || pandoraIsTyping(event)) return;
        this.keyHeld = false;
        // tahan E, arahkan mouse, lepas E = pakai (seperti roda senjata)
        if (this.isOpen && this.movedByPointer && performance.now() - this.openedAt > 260) this.confirm();
    }
};

// ---------- Mobile: tahan tengah layar = roda cepat ----------
// Tahan jari di tengah layar -> roda terbuka, geser ke irisan, lepas = langsung ganti.
// Lepas tanpa menggeser ke irisan: roda tetap terbuka untuk dipilih dengan ketukan.
const GEAR_HOLD_MS = 380;      // lama tahan sebelum roda muncul
const GEAR_HOLD_SLOP = 14;     // jari bergeser lebih jauh dari ini = geser kamera, bukan tahan
const GEAR_HOLD_ARM = 22;      // jarak geser minimal setelah roda muncul sebelum irisan dipilih
const PandoraGearHold = {
    pending: null, // { id, x, y, timer }
    active: null,  // { id, x, y, armed, picked }

    inCenter(x, y) {
        const w = window.innerWidth, h = window.innerHeight;
        return x > w * 0.28 && x < w * 0.72 && y > h * 0.22 && y < h * 0.78;
    },

    cancelPending() {
        if (this.pending) clearTimeout(this.pending.timer);
        this.pending = null;
    },

    onStart(e) {
        if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
        if (PandoraGearWheel.isOpen || this.active) return;
        // hanya satu jari baru di tengah layar (bukan joystick / tombol HUD)
        if (this.pending || e.touches.length > 2) { this.cancelPending(); return; }
        const t = e.changedTouches[0];
        if (!t || !this.inCenter(t.clientX, t.clientY)) return;
        if (!e.target || e.target.tagName !== 'CANVAS') return;
        if (window.activeJoystickTouchId === t.identifier) return;
        if (document.body.classList.contains('fish-bag-open')) return;
        const p = { id: t.identifier, x: t.clientX, y: t.clientY };
        p.timer = setTimeout(() => this.fire(p), GEAR_HOLD_MS);
        this.pending = p;
    },

    fire(p) {
        if (this.pending !== p) return;
        this.pending = null;
        PandoraGearWheel.open();
        if (!PandoraGearWheel.isOpen) return;
        // jari ini sekarang milik roda: jangan ikut memutar kamera
        try { activeCameraTouches.delete(p.id); if (activeCameraTouches.size === 0) isInteractingWithCamera = false; } catch (_) {}
        this.active = { id: p.id, x: p.x, y: p.y, armed: false, picked: false };
        // roda cepat: hanya lingkaran, tanpa panel keterangan & stats
        PandoraGearWheel.el.classList.add('gw-holding', 'gw-quick');
    },

    find(e, id) {
        for (let i = 0; i < e.changedTouches.length; i++) if (e.changedTouches[i].identifier === id) return e.changedTouches[i];
        return null;
    },

    onMove(e) {
        if (this.pending) {
            const t = this.find(e, this.pending.id);
            if (t && Math.hypot(t.clientX - this.pending.x, t.clientY - this.pending.y) > GEAR_HOLD_SLOP) this.cancelPending();
        }
        const a = this.active;
        if (!a) return;
        const t = this.find(e, a.id);
        if (!t) return;
        if (e.cancelable) e.preventDefault();
        if (!PandoraGearWheel.isOpen) { this.active = null; return; }
        if (!a.armed && Math.hypot(t.clientX - a.x, t.clientY - a.y) > GEAR_HOLD_ARM) a.armed = true;
        if (!a.armed) return;
        const W = PandoraGearWheel;
        const i = W.slotAt(t.clientX, t.clientY);
        a.picked = i >= 0;
        if (i >= 0 && i !== W.hover) {
            W.hover = i;
            W.lastPointerType = 'touch';
            W.render();
            if (window.PandoraFishing) PandoraFishing.sound('tick', 0.6);
            if (navigator.vibrate) navigator.vibrate(6);
        }
    },

    onEnd(e) {
        if (this.pending && this.find(e, this.pending.id)) this.cancelPending();
        const a = this.active;
        if (!a || !this.find(e, a.id)) return;
        this.active = null;
        const W = PandoraGearWheel;
        if (W.el) W.el.classList.remove('gw-holding');
        if (e.cancelable) e.preventDefault();
        if (!W.isOpen) return;
        if (a.picked) W.confirm();
        else if (a.armed) W.close(); // digeser ke tengah lagi = batal
        // tidak digeser sama sekali: roda tetap terbuka untuk mode ketuk
    }
};
window.addEventListener('touchstart', (e) => PandoraGearHold.onStart(e), { capture: true, passive: true });
window.addEventListener('touchmove', (e) => PandoraGearHold.onMove(e), { capture: true, passive: false });
window.addEventListener('touchend', (e) => PandoraGearHold.onEnd(e), { capture: true, passive: false });
window.addEventListener('touchcancel', (e) => PandoraGearHold.onEnd(e), { capture: true, passive: false });
window.PandoraGearHold = PandoraGearHold;

window.PandoraGearWheel = PandoraGearWheel;
window.addEventListener('keydown', (e) => PandoraGearWheel.onKeyDown(e), true);
window.addEventListener('keyup', (e) => PandoraGearWheel.onKeyUp(e), true);
