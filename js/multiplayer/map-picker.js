/* =========================================================
   PEMILIHAN MAP (layar utama + lobby room)
   Overlay layar penuh: pratinjau besar map terpilih (screenshot dari Studio bila ada, atau
   peta top-down otomatis yang dimiringkan), nama & ukuran map, lalu deretan kartu map di bawah.
   Dipakai solo (Pilih Map -> Mulai) dan host multiplayer (pilihan map langsung dikirim ke room).
   ========================================================= */
(function () {
    const el = (tag, cls, text) => {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
    };

    function sizeClass(size) {
        if (!size) return '';
        return size < 100 ? 'Kecil' : size < 200 ? 'Sedang' : 'Besar';
    }
    function sizeText(size) {
        return size ? Math.round(size) + ' × ' + Math.round(size) + ' m' : 'Ukuran —';
    }
    function areaText(size) {
        if (!size) return '';
        const ha = (size * size) / 10000;
        return ha >= 100 ? (ha / 100).toFixed(1).replace('.', ',') + ' km²' : ha.toFixed(ha < 10 ? 1 : 0).replace('.', ',') + ' ha';
    }

    let current = null;   // picker yang sedang terbuka

    // opts: { maps:[{id,name,size,preview}], selected, title, confirmLabel, canStart():{ok,note}, onPick(id), onStart(id), onClose() }
    function open(opts) {
        if (current) current.close(true);
        const maps = (opts.maps || []).filter(m => m && m.id);
        if (!maps.length) return null;
        let idx = Math.max(0, maps.findIndex(m => m.id === opts.selected));
        const info = new Map();   // id -> { url, stats } hasil PandoraMapPreview

        const root = el('div', 'mpk');
        root.setAttribute('role', 'dialog');
        const bg = el('div', 'mpk-bg');
        const fog = el('div', 'mpk-fog');
        fog.append(el('i', 'f1'), el('i', 'f2'));

        // ---------- atas ----------
        const top = el('header', 'mpk-top');
        const back = el('button', 'mpk-back');
        back.type = 'button';
        back.append(el('span', 'mpk-back-arr', '‹'), el('span', null, 'Kembali'));
        const heading = el('div', 'mpk-heading');
        if (opts.kicker) heading.append(el('small', null, opts.kicker));
        heading.append(el('h1', null, opts.title || 'Pilih Map'));
        const counter = el('div', 'mpk-counter');
        top.append(back, heading, counter);

        // ---------- pratinjau besar ----------
        const hero = el('section', 'mpk-hero');
        const art = el('div', 'mpk-art');
        const frame = el('div', 'mpk-frame');
        frame.append(el('i', 'c tl'), el('i', 'c tr'), el('i', 'c bl'), el('i', 'c br'));
        const infoBox = el('div', 'mpk-info');
        const kicker = el('small', 'mpk-kicker', 'Map');
        const name = el('h2', 'mpk-name');
        const facts = el('div', 'mpk-facts');
        const stats = el('div', 'mpk-stats');
        infoBox.append(kicker, name, facts, stats);
        const prev = el('button', 'mpk-nav prev', '‹');
        const next = el('button', 'mpk-nav next', '›');
        prev.type = next.type = 'button';
        prev.setAttribute('aria-label', 'Map sebelumnya');
        next.setAttribute('aria-label', 'Map berikutnya');
        hero.append(art, frame, infoBox);
        if (maps.length > 1) hero.append(prev, next);

        // ---------- deretan kartu ----------
        const rail = el('div', 'mpk-rail');
        const cards = maps.map((m, i) => {
            const card = el('button', 'mpk-card');
            card.type = 'button';
            const thumb = el('div', 'mpk-thumb');
            const meta = el('div', 'mpk-card-meta');
            meta.append(el('b', null, m.name || m.id), el('span', null, sizeText(m.size)));
            card.append(thumb, meta, el('i', 'mpk-card-num', String(i + 1).padStart(2, '0')));
            card.addEventListener('click', () => select(i));
            rail.appendChild(card);
            return { card, thumb, meta };
        });

        // ---------- bawah ----------
        const foot = el('footer', 'mpk-foot');
        const note = el('span', 'mpk-note');
        const go = el('button', 'mpk-go');
        go.type = 'button';
        go.appendChild(el('span', null, opts.confirmLabel || 'Mulai'));
        foot.append(note, go);

        root.append(bg, fog, top, hero, rail, foot);
        document.body.appendChild(root);
        requestAnimationFrame(() => root.classList.add('in'));

        function thumbUrl(m) {
            if (m.preview) return m.preview;
            const got = info.get(m.id);
            return got && got.url ? got.url : '';
        }
        function paintCard(i) {
            const m = maps[i];
            const url = thumbUrl(m);
            const c = cards[i];
            c.thumb.style.backgroundImage = url ? 'url("' + url + '")' : '';
            c.thumb.classList.toggle('topdown', !m.preview && !!url);
            const size = m.size || (info.get(m.id) && info.get(m.id).stats && info.get(m.id).stats.size);
            c.meta.lastChild.textContent = sizeText(size);
        }

        function paintHero() {
            const m = maps[idx];
            const got = info.get(m.id);
            const st = got && got.stats ? got.stats : {};
            const size = m.size || st.size || 0;
            counter.textContent = String(idx + 1).padStart(2, '0') + ' / ' + String(maps.length).padStart(2, '0');
            name.textContent = m.name || m.id;
            facts.replaceChildren();
            const chip = (label, value, cls) => {
                const c = el('span', 'mpk-fact' + (cls ? ' ' + cls : ''));
                c.append(el('small', null, label), el('b', null, value));
                facts.appendChild(c);
            };
            chip('Ukuran', sizeText(size), 'big');
            if (size) chip('Luas', areaText(size));
            if (size) chip('Skala', sizeClass(size));
            stats.replaceChildren();
            const stat = (label, n) => { if (n) stats.appendChild(el('span', null, n + ' ' + label)); };
            stat('pohon', st.trees);
            stat('musuh', st.enemies);
            stat('boss', st.bosses);
            stat('portal', st.portals);
            if (st.weather) stats.appendChild(el('span', null, 'Cuaca ' + st.weather));

            // gambar: screenshot = sinematik (ken burns), top-down = dimiringkan seperti meja peta
            const url = thumbUrl(m);
            const layer = el('div', 'mpk-shot' + (m.preview ? ' photo' : ' topdown') + (url ? '' : ' empty'));
            if (url) layer.style.backgroundImage = 'url("' + url + '")';
            else layer.appendChild(el('span', 'mpk-shot-wait'));
            const old = Array.from(art.children);
            art.appendChild(layer);
            requestAnimationFrame(() => {
                layer.classList.add('on');
                old.forEach(o => { o.classList.remove('on'); setTimeout(() => o.remove(), 700); });
            });
            bg.style.backgroundImage = url ? 'url("' + url + '")' : '';
            hero.classList.remove('swap');
            void hero.offsetWidth;
            hero.classList.add('swap');
            cards.forEach((c, i) => c.card.classList.toggle('on', i === idx));
            const on = cards[idx].card;
            if (rail.scrollWidth > rail.clientWidth + 2) {
                const target = on.offsetLeft - (rail.clientWidth - on.offsetWidth) / 2;
                rail.scrollTo({ left: Math.max(0, target), behavior: 'smooth' });
            }
            refresh();
        }

        function ensureInfo(i) {
            const m = maps[i];
            if (!m || info.has(m.id) || !window.PandoraMapPreview) return;
            if (m.preview && m.size) return;           // semuanya sudah diketahui, tidak perlu mengunduh map
            info.set(m.id, null);
            PandoraMapPreview.get(m.id).then(res => {
                info.set(m.id, res || {});
                if (!root.isConnected) return;
                paintCard(i);
                if (i === idx) paintHero();
            });
        }

        function select(i) {
            const n = maps.length;
            const ni = ((i % n) + n) % n;
            if (ni === idx && root.classList.contains('ready')) return;
            idx = ni;
            root.classList.add('ready');
            ensureInfo(idx);
            paintHero();
            if (opts.onPick) opts.onPick(maps[idx].id);
        }

        function refresh() {
            const r = opts.canStart ? (opts.canStart(maps[idx].id) || { ok: true }) : { ok: true };
            go.disabled = !r.ok;
            note.textContent = r.note || '';
            if (r.label) go.firstChild.textContent = r.label;
        }

        function close(silent) {
            if (!root.isConnected) return;
            window.removeEventListener('keydown', onKey, true);
            root.classList.remove('in');
            root.classList.add('out');
            setTimeout(() => root.remove(), 380);
            if (current === api) current = null;
            if (!silent && opts.onClose) opts.onClose();
        }

        function confirm() {
            if (go.disabled) return;
            const id = maps[idx].id;
            close(true);
            if (opts.onStart) opts.onStart(id);
        }

        function onKey(e) {
            const k = e.key;
            if (k === 'ArrowLeft' || k === 'a' || k === 'A') select(idx - 1);
            else if (k === 'ArrowRight' || k === 'd' || k === 'D') select(idx + 1);
            else if (k === 'Enter' || k === ' ') confirm();
            else if (k === 'Escape') close();
            else return;
            e.preventDefault();
            e.stopImmediatePropagation();
        }
        window.addEventListener('keydown', onKey, true);
        back.addEventListener('click', () => close());
        prev.addEventListener('click', () => select(idx - 1));
        next.addEventListener('click', () => select(idx + 1));
        go.addEventListener('click', confirm);

        // geser horizontal di pratinjau besar = ganti map (ponsel)
        let sx = null;
        hero.addEventListener('pointerdown', e => { if (!e.target.closest('button')) sx = e.clientX; });
        hero.addEventListener('pointerup', e => {
            if (sx == null) return;
            const dx = e.clientX - sx;
            sx = null;
            if (Math.abs(dx) > 50) select(idx + (dx < 0 ? 1 : -1));
        });

        maps.forEach((m, i) => paintCard(i));
        // thumbnail top-down dibuat satu per satu (tiap map bisa puluhan MB)
        (async () => {
            for (let i = 0; i < maps.length; i++) {
                if (!root.isConnected) return;
                if (maps[i].preview) continue;
                ensureInfo(i);
                const m = maps[i];
                if (window.PandoraMapPreview) await PandoraMapPreview.get(m.id).catch(() => null);
            }
        })();
        select(idx);

        const api = { close, refresh, el: root, selected: () => maps[idx].id };
        current = api;
        return api;
    }

    window.PandoraMapPicker = { open, isOpen: () => !!current, current: () => current, sizeText };
})();
