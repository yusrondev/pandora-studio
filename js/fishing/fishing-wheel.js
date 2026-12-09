/* =========================================================
   PERLENGKAPAN PANCING (pengganti roda lingkaran L1):
   - Roda SVG lingkaran dirombak total dan digabung ke layar Perlengkapan/Inventory terpadu
     (PandoraFishBag tab 'gear' dengan pratinjau karakter 3D, joran terpasang, dan pamer ikan).
   - File ini tetap menyediakan utilitas bersama:
     * PandoraRodThumbs: render thumbnail 3D joran dari model PandoraFishingGear
     * gearWheelRodIcon / GEAR_WHEEL_ICONS: ikon vektor cadangan
     * PandoraGearWheel: jembatan API (tombol E, tombol perkakas HUD, tahan layar mobile, pelambatan waktu)
   ========================================================= */
const GEAR_WHEEL_TIMESCALE = 0.06;
const GEAR_WHEEL_RECOVER = 0.25;

// Online: dunia milik bersama tidak boleh melambat karena satu pemain membuka inventory.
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

// ---------- Gambar joran 3D (Perlengkapan & Toko) ----------
// Model joran yang sama dengan yang dipegang karakter dirender sekali per jenis ke gambar transparan.
const PandoraRodThumbs = {
    cache: {},
    S: 512,
    view: { cy: 0.42, half: 0.17, hemi: 0.55, key: 1.1, rim: 0.7 },

    get(id) {
        if (id in this.cache) return this.cache[id];
        let url = null;
        try { url = this.render(id); } catch (e) { console.warn('[RodThumb] gagal', id, e); url = null; }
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
        for (let y = 0; y < S; y++) img.data.set(buf.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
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

// ---------- Jembatan Perlengkapan (menggantikan roda lingkaran) ----------
const PandoraGearWheel = {
    recover: 0,

    get isOpen() {
        return !!(window.PandoraFishBag && PandoraFishBag.isOpen && PandoraFishBag.tab === 'gear');
    },

    canOpen() {
        if (window.PandoraFishBag && PandoraFishBag.canOpen) return PandoraFishBag.canOpen();
        return false;
    },

    open() {
        if (!window.PandoraFishBag) return;
        if (PandoraFishBag.isOpen) {
            PandoraFishBag.setTab('gear');
        } else {
            PandoraFishBag.open('gear');
        }
        if (PandoraFishBag.isOpen && navigator.vibrate) navigator.vibrate(10);
    },

    close() {
        if (window.PandoraFishBag && PandoraFishBag.isOpen) PandoraFishBag.close();
    },

    toggle() {
        if (!window.PandoraFishBag) return;
        if (PandoraFishBag.isOpen && PandoraFishBag.tab === 'gear') PandoraFishBag.close();
        else this.open();
    },

    // Inventory tidak lagi memperlambat waktu: dunia & karakter tetap berjalan normal (juga bagi pemain lain).
    // holdsTime() hanya dipakai untuk menutup inventory otomatis saat keluar Play Mode / sinematik.
    update(realDt) {
        if (window.PandoraFishBag) PandoraFishBag.holdsTime();
        if (this.recover > 0) {
            this.recover = Math.max(0, this.recover - realDt);
            const k = THREE.MathUtils.smootherstep(1 - this.recover / GEAR_WHEEL_RECOVER, 0, 1);
            window.PandoraTimeScale = THREE.MathUtils.lerp(gearWheelSlowScale(), 1, k);
        }
    },

    onKeyDown(event) {
        if (typeof isPlayMode === 'undefined' || !isPlayMode) return;
        if (pandoraIsTyping(event)) return;
        if (event.code === 'KeyE' && !event.repeat) {
            event.preventDefault();
            event.stopImmediatePropagation();
            this.toggle();
        }
    }
};

// ---------- Mobile: tahan tengah layar membuka layar Perlengkapan ----------
const GEAR_HOLD_MS = 420;
const GEAR_HOLD_SLOP = 14;
const PandoraGearHold = {
    pending: null,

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
        if (window.PandoraFishBag && PandoraFishBag.isOpen) return;
        if (this.pending || e.touches.length > 1) { this.cancelPending(); return; }
        const t = e.changedTouches[0];
        if (!t || !this.inCenter(t.clientX, t.clientY)) return;
        if (!e.target || e.target.tagName !== 'CANVAS') return;
        if (window.activeJoystickTouchId === t.identifier) return;
        const p = { id: t.identifier, x: t.clientX, y: t.clientY };
        p.timer = setTimeout(() => this.fire(p), GEAR_HOLD_MS);
        this.pending = p;
    },

    fire(p) {
        if (this.pending !== p) return;
        this.pending = null;
        try { activeCameraTouches.delete(p.id); if (activeCameraTouches.size === 0) isInteractingWithCamera = false; } catch (_) {}
        PandoraGearWheel.open();
    },

    find(e, id) {
        for (let i = 0; i < e.changedTouches.length; i++) if (e.changedTouches[i].identifier === id) return e.changedTouches[i];
        return null;
    },

    onMove(e) {
        if (!this.pending) return;
        const t = this.find(e, this.pending.id);
        if (t && Math.hypot(t.clientX - this.pending.x, t.clientY - this.pending.y) > GEAR_HOLD_SLOP) this.cancelPending();
    },

    onEnd(e) {
        if (this.pending && this.find(e, this.pending.id)) this.cancelPending();
    }
};

window.addEventListener('touchstart', (e) => PandoraGearHold.onStart(e), { capture: true, passive: true });
window.addEventListener('touchmove', (e) => PandoraGearHold.onMove(e), { capture: true, passive: true });
window.addEventListener('touchend', (e) => PandoraGearHold.onEnd(e), { capture: true, passive: true });
window.addEventListener('touchcancel', (e) => PandoraGearHold.onEnd(e), { capture: true, passive: true });
window.PandoraGearHold = PandoraGearHold;

window.PandoraGearWheel = PandoraGearWheel;
window.addEventListener('keydown', (e) => PandoraGearWheel.onKeyDown(e), true);
