/**
 * Editor Jubah Kain (hit-tool.html, mode Attachment)
 * - "+ Jubah Kain" menambah attachment type 'cape' (bawaan: kain usang + sobek alami)
 * - Bahan: Kain Usang (prosedural: tenun, jahitan, tambalan, noda, lumpur) / Polos, Acak Pola,
 *   Keusangan & Kotor
 * - Kanvas: Kuas melukis di atas kain, Potong membuat lubang/sobekan yang ikut memisahkan kain
 * - Slider fisika kain & uji angin. Semua tersimpan di att.cape lewat tombol Simpan biasa.
 * Kanvas bekerja langsung pada lapisan milik kain (cloth.layers, js/character/cloth-fabric.js).
 */
(function () {
    'use strict';

    // only: jenis yang memakai slider ini ('cape' | 'scarf'); scarfLabel/scarfMin/scarfMax: khusus syal.
    // Syal = cangkang kain yang mengikuti kulit (tanpa fisika kain bebas): hanya slider bentuk & gerak angin.
    const SLIDERS = [
        { key: 'offsetUp', label: 'Tinggi Kerah', scarfLabel: 'Tinggi di Leher', min: -0.1, scarfMin: 0, max: 0.2, step: 0.005 },
        { key: 'width', label: 'Menutup Bahu', scarfLabel: 'Lebar ke Bahu', min: 0.5, scarfMin: 0, max: 2, scarfMax: 1, step: 0.01 },
        { key: 'flare', label: 'Melebar ke Bawah', min: 0, max: 1.5, step: 0.01, only: ['cape'] },
        { key: 'length', label: 'Panjang', scarfLabel: 'Panjang Turun', min: 0.1, scarfMin: 0.03, max: 2, scarfMax: 0.3, step: 0.005 },
        { key: 'frontDrop', label: 'Juntai Depan', min: 0, max: 0.3, step: 0.005, only: ['scarf'] },
        { key: 'backDrop', label: 'Juntai Belakang (berkibar)', min: 0, max: 1.2, step: 0.01, only: ['scarf'] },
        { key: 'sideDrop', label: 'Turun di Lengan', min: 0, max: 0.25, step: 0.005, only: ['scarf'] },
        { key: 'slack', label: 'Volume Lipatan', min: 0, max: 1, step: 0.01, only: ['scarf'] },
        { key: 'thickness', label: 'Tebal Kain', min: 0.003, max: 0.03, step: 0.001, only: ['scarf'] },
        { key: 'collar', label: 'Kerah Melingkar ke Depan', min: -0.05, max: 0.1, step: 0.005, only: ['cape'] },
        { key: 'offsetBack', label: 'Jarak dari Punggung', min: -0.1, max: 0.2, step: 0.005, only: ['cape'] },
        { key: 'hold', label: 'Menempel di Bahu & Punggung', min: 0, max: 0.6, step: 0.01, only: ['cape'] },
        { key: 'wind', label: 'Pengaruh Angin', scarfLabel: 'Gerak Angin & Ayunan', min: 0, max: 3, step: 0.05 },
        { key: 'stiffness', label: 'Kekakuan', min: 0, max: 1, step: 0.01, only: ['cape'] },
        { key: 'gravity', label: 'Berat Kain (ringan = mudah berkibar)', min: 0.5, max: 3, step: 0.05, only: ['cape'] },
        { key: 'damping', label: 'Redaman', min: 0, max: 0.15, step: 0.005, only: ['cape'] },
        { key: 'bodyRadius', label: 'Tebal Badan (Tabrakan)', min: 0.5, max: 2, step: 0.05, only: ['cape'] },
        { key: 'rows', label: 'Kehalusan Kain', min: 6, max: 40, step: 1, only: ['cape'] }
    ];

    /** 'cape' | 'scarf' */
    function clothKind(att) {
        return att && att.type === 'scarf' ? 'scarf' : 'cape';
    }
    const FABRIC_SLIDERS = [
        { key: 'wear', label: 'Keusangan (sobek, lubang, tambalan)', min: 0, max: 1, step: 0.01 },
        { key: 'dirt', label: 'Kotor & Lumpur', min: 0, max: 1, step: 0.01 }
    ];

    let currentAtt = null;
    let currentWrapper = null;
    let tool = 'brush';
    let painting = false;
    let lastPt = null;
    let view = null;
    let viewCtx = null;
    let pushTimer = 0;
    const sliderRows = [];

    const $ = (id) => document.getElementById(id);
    const bridge = () => window.PandoraHitToolBridge;
    const cloth = () => (currentWrapper && currentWrapper.userData.cloth) || null;

    function redrawView() {
        const c = cloth();
        if (!view || !c) return;
        viewCtx.clearRect(0, 0, view.width, view.height);
        viewCtx.drawImage(c.layers.out, 0, 0, view.width, view.height);
    }

    function applyParams() {
        const c = cloth();
        if (c && currentAtt) c.setParams(currentAtt.cape);
        redrawView();
        markButtons();
    }

    function commitLayers() {
        const c = cloth();
        if (!c || !currentAtt) return;
        const L = c.layers;
        currentAtt.cape.texture = L.paintHasContent ? L.paint.toDataURL('image/png') : null;
        currentAtt.cape.cuts = L.cutsHasContent ? L.cuts.toDataURL('image/png') : null;
    }

    function canvasPoint(e) {
        const r = view.getBoundingClientRect();
        return { x: (e.clientX - r.left) / r.width * view.width, y: (e.clientY - r.top) / r.height * view.height };
    }

    function strokeTo(pt) {
        const c = cloth();
        if (!c) return;
        const L = c.layers;
        const cutting = tool === 'erase';
        const ctx = cutting ? L.cutsCtx : L.paintCtx;
        const size = parseFloat($('cape-brush-size').value) || 16;
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = cutting ? 1 : (parseFloat($('cape-brush-alpha').value) || 60) / 100;
        ctx.strokeStyle = cutting ? '#000' : $('cape-brush-color').value;
        ctx.lineWidth = size;
        ctx.lineCap = ctx.lineJoin = 'round';
        ctx.beginPath();
        const from = lastPt || pt;
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(pt.x + 0.01, pt.y);
        ctx.stroke();
        ctx.restore();
        if (cutting) L.cutsHasContent = true; else L.paintHasContent = true;
        lastPt = pt;
        // Kain di viewport ikut berubah saat melukis (dibatasi ±30 fps)
        const now = performance.now();
        if (now - pushTimer > 33) {
            pushTimer = now;
            L.compose(true);
            c.onLayersChanged(false);
        }
    }

    function bindPaint() {
        view = $('cape-paint-canvas');
        viewCtx = view.getContext('2d');
        view.addEventListener('pointerdown', (e) => {
            if (!currentAtt || !cloth()) return;
            painting = true;
            lastPt = null;
            view.setPointerCapture(e.pointerId);
            strokeTo(canvasPoint(e));
        });
        view.addEventListener('pointermove', (e) => { if (painting) strokeTo(canvasPoint(e)); });
        const end = () => {
            if (!painting) return;
            painting = false;
            lastPt = null;
            const c = cloth();
            if (c) c.recompose(); // termasuk hitung ulang robekan untuk fisika
            commitLayers();
        };
        view.addEventListener('pointerup', end);
        view.addEventListener('pointercancel', end);

        document.querySelectorAll('[data-cape-tool]').forEach(btn => {
            btn.addEventListener('click', () => {
                tool = btn.dataset.capeTool;
                document.querySelectorAll('[data-cape-tool]').forEach(b => b.classList.toggle('active', b === btn));
            });
        });
        $('cape-brush-size').addEventListener('input', () => { $('lbl-cape-brush').innerText = $('cape-brush-size').value; });
        $('cape-brush-alpha').addEventListener('input', () => { $('lbl-cape-brush-alpha').innerText = $('cape-brush-alpha').value + '%'; });

        $('cape-base-color').addEventListener('input', () => {
            if (!currentAtt) return;
            currentAtt.cape.color = $('cape-base-color').value;
            // Kain prosedural / polos langsung ikut warna baru (lukisan pengguna tetap di atasnya)
            if (currentAtt.cape.fabric) applyParams();
        });
        $('btn-cape-fill').addEventListener('click', () => {
            if (!currentAtt) return;
            currentAtt.cape.color = $('cape-base-color').value;
            if (!currentAtt.cape.fabric) currentAtt.cape.fabric = 'plain';
            currentAtt.cape.texture = null;
            currentAtt.cape.cuts = null;
            const c = cloth();
            if (c) c.layers.clearUserLayers();
            applyParams();
        });
        document.querySelectorAll('[data-cape-fabric]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (!currentAtt) return;
                const cape = currentAtt.cape;
                if (!cape.fabric && cape.texture) {
                    // Lukisan penuh mode lama menutupi kain baru: dibuang saat ganti bahan
                    cape.texture = null;
                    const c = cloth();
                    if (c) { c.layers.paintCtx.clearRect(0, 0, c.layers.paint.width, c.layers.paint.height); c.layers.paintHasContent = false; }
                }
                cape.fabric = btn.dataset.capeFabric;
                if (cape.fabric === 'worn' && !(cape.seed > 1)) cape.seed = Math.floor(Math.random() * 100000);
                applyParams();
            });
        });
        $('btn-cape-reseed').addEventListener('click', () => {
            if (!currentAtt) return;
            currentAtt.cape.seed = Math.floor(Math.random() * 100000);
            applyParams();
        });
        document.querySelectorAll('[data-cape-shape]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (!currentAtt) return;
                const cape = currentAtt.cape;
                cape.shape = btn.dataset.capeShape;
                // Sobek alami butuh grid cukup rapat agar tiap rumbai punya kolom sendiri
                if (cape.shape === 'shredded' && (cape.cols || 12) < 16) { cape.cols = 18; cape.rows = Math.max(cape.rows || 16, 24); }
                applyParams();
                sliderRows.forEach(r => r._sync(cape, clothKind(currentAtt)));
            });
        });
    }

    function markButtons() {
        if (!currentAtt) return;
        const cape = currentAtt.cape;
        const shape = cape.shape || 'straight';
        const fabric = cape.fabric || (cape.texture ? '' : 'plain');
        document.querySelectorAll('[data-cape-shape]').forEach(b => { b.style.borderColor = b.dataset.capeShape === shape ? '#38bdf8' : ''; });
        document.querySelectorAll('[data-cape-fabric]').forEach(b => { b.style.borderColor = b.dataset.capeFabric === fabric ? '#38bdf8' : ''; });
        $('cape-fabric-sliders').style.display = cape.fabric === 'worn' || shape === 'shredded' ? '' : 'none';
    }

    function fmt(v, step) {
        return step >= 1 ? String(Math.round(v)) : Number(v).toFixed(step < 0.01 ? 3 : 2);
    }

    function buildSliderSet(host, defs) {
        host.innerHTML = '';
        defs.forEach(def => {
            const row = document.createElement('div');
            row.className = 'ht-cape-slider';
            row.innerHTML = `<div class="ht-control-label"><span data-label>${def.label}</span><span data-val></span></div>
                <input type="range" min="${def.min}" max="${def.max}" step="${def.step}">`;
            const input = row.querySelector('input');
            const lbl = row.querySelector('[data-val]');
            let timer = 0;
            input.addEventListener('input', () => {
                if (!currentAtt) return;
                const v = parseFloat(input.value);
                currentAtt.cape[def.key] = v;
                if (def.key === 'rows') currentAtt.cape.cols = Math.max(4, Math.round(v * (currentAtt.type === 'scarf' ? 2 : 0.75)));
                lbl.innerText = fmt(v, def.step);
                // Tekstur prosedural cukup berat: tunggu slider berhenti sebentar
                clearTimeout(timer);
                timer = setTimeout(applyParams, def.key === 'wear' || def.key === 'dirt' ? 120 : 0);
            });
            row._sync = (cape, kind) => {
                const scarf = kind !== 'cape';
                row.style.display = def.only && def.only.indexOf(kind) < 0 ? 'none' : '';
                row.querySelector('[data-label]').innerText = (scarf && def.scarfLabel) || def.label;
                input.min = scarf && def.scarfMin !== undefined ? def.scarfMin : def.min;
                input.max = scarf && def.scarfMax !== undefined ? def.scarfMax : def.max;
                const v = cape[def.key] !== undefined && cape[def.key] !== null ? cape[def.key] : window.PandoraCloth.DEFAULTS[def.key];
                input.value = v;
                lbl.innerText = fmt(v, def.step);
            };
            host.appendChild(row);
            sliderRows.push(row);
        });
    }

    function buildSliders() {
        buildSliderSet($('cape-sliders'), SLIDERS);
        buildSliderSet($('cape-fabric-sliders'), FABRIC_SLIDERS);

        $('chk-cape-collide').addEventListener('change', () => {
            if (!currentAtt) return;
            currentAtt.cape.collide = $('chk-cape-collide').checked;
            applyParams();
        });

        const C = window.PandoraCloth;
        const wind = $('cape-test-wind'), dir = $('cape-test-dir');
        const applyTest = () => {
            C.windOverride = parseFloat(wind.value);
            C.windAngle = parseFloat(dir.value);
            $('lbl-cape-test-wind').innerText = Number(wind.value).toFixed(1);
            $('lbl-cape-test-dir').innerText = dir.value + '°';
        };
        wind.addEventListener('input', applyTest);
        dir.addEventListener('input', applyTest);
        applyTest();
    }

    const PandoraCapeEditor = {
        /** Dipanggil hit-tool.js setiap inspector attachment disinkronkan. */
        sync(att, wrapper) {
            const isCape = !!(att && (att.type === 'cape' || att.type === 'scarf'));
            $('section-att-cape').style.display = isCape ? 'block' : 'none';
            $('section-att-cape-physics').style.display = isCape ? 'block' : 'none';
            // Jubah otomatis mengikuti garis bahu: gizmo, socket & transform manual disembunyikan
            const bar = document.querySelector('#section-att-inspector .ht-gizmo-bar');
            if (bar) bar.style.display = isCape ? 'none' : '';
            ['select-att-bone', 'num-att-pos-x', 'num-att-rot-x', 'num-att-scale-x'].forEach(id => {
                const row = $(id) && $(id).closest('.ht-control-row');
                if (row) row.style.display = isCape ? 'none' : '';
            });
            const resetRow = $('btn-att-reset-pos') && $('btn-att-reset-pos').parentElement;
            if (resetRow) resetRow.style.display = isCape ? 'none' : '';
            if (!isCape) { currentAtt = null; currentWrapper = null; return; }

            // Lengkapi field yang belum ada tanpa menimpa nilai tersimpan (fabric dibiarkan null untuk jubah lama)
            const D = window.PandoraCloth.DEFAULTS;
            att.cape = att.cape || {};
            Object.keys(D).forEach(k => { if (att.cape[k] === undefined) att.cape[k] = D[k]; });
            currentAtt = att;
            currentWrapper = wrapper;
            $('cape-base-color').value = att.cape.color || '#2c2a2b';
            $('chk-cape-collide').checked = att.cape.collide !== false;
            // Syal menempel di kulit (tidak ada tabrakan kain bebas): pilihan tabrakan disembunyikan
            const collideRow = $('chk-cape-collide').closest('label') || $('chk-cape-collide').parentElement;
            if (collideRow) collideRow.style.display = att.type === 'scarf' ? 'none' : '';
            sliderRows.forEach(r => r._sync(att.cape, clothKind(att)));
            markButtons();
            redrawView();
        }
    };
    window.PandoraCapeEditor = PandoraCapeEditor;

    function init() {
        if (!$('section-att-cape') || !window.PandoraCloth) return;
        bindPaint();
        buildSliders();
        // Gambar yang dimuat async (lukisan / potongan tersimpan) ikut tampil di kanvas
        window.PandoraCloth.onLayersChanged = (c) => { if (c === cloth()) redrawView(); };
        $('btn-add-cape').addEventListener('click', () => {
            const B = bridge();
            if (!B) return;
            const att = window.PandoraCloth.createAttachment('Spine2');
            B.addAttachment(att);
            B.toast('Jubah ditambahkan. Atur bahan & sobekan di panel kanan, lalu Simpan.', '#a855f7');
        });
        $('btn-add-scarf').addEventListener('click', () => {
            const B = bridge();
            if (!B) return;
            B.addAttachment(window.PandoraCloth.createScarfAttachment());
            B.toast('Syal leher ditambahkan. Atur lipatan & juntai di panel kanan, lalu Simpan.', '#a855f7');
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
