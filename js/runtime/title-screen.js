/* =========================================================
   LAYAR JUDUL BUILD GAME
   Dua gaya: 'classic' (judul teks di kiri, menu bergaris) dan 'wood' (logo gambar di tengah,
   tombol papan kayu — dipakai Hookland). Gaya & logo diatur di config/project.json
   (titleTheme, titleLogo); ditampilkan setelah splash logo studio selesai memudar.
   ========================================================= */
(function () {
    function menuButton(label, run) {
        const btn = document.createElement('button');
        btn.type = 'button';
        const text = document.createElement('span');
        text.textContent = label;
        btn.appendChild(text);
        btn.addEventListener('click', run);
        return btn;
    }

    // Tampil tepat saat splash studio selesai (tanpa jeda gelap jika splash sudah berakhir sebelum boot selesai)
    function revealAfterSplash(screen) {
        const splash = document.getElementById('game-splash');
        const alreadyDone = !splash || !splash.isConnected || (() => {
            try {
                if (parseFloat(getComputedStyle(splash).opacity) <= 0.02) return true;
                if (typeof splash.getAnimations === 'function') {
                    const anims = splash.getAnimations();
                    if (anims.length && anims.every(a => a.playState === 'finished')) return true;
                }
            } catch (_) {}
            return false;
        })();
        if (alreadyDone) {
            if (splash && splash.isConnected) splash.remove();
            screen.classList.add('title-in');
            return;
        }
        screen.classList.add('title-wait');
        const done = () => {
            if (!screen.classList.contains('title-wait')) return;
            screen.classList.remove('title-wait');
            screen.classList.add('title-in');
            if (splash && splash.isConnected) splash.remove();
        };
        splash.addEventListener('animationend', (e) => { if (e.target === splash) done(); }, { once: true });
        // Hitung sisa durasi animasi sebenarnya agar tidak pernah menunggu 6 detik bila event terlewat
        let waitMs = 3100;
        try {
            if (typeof splash.getAnimations === 'function') {
                const anim = splash.getAnimations()[0];
                if (anim && anim.effect && anim.effect.getComputedTiming) {
                    const t = anim.effect.getComputedTiming();
                    if (t.endTime > 0 && typeof anim.currentTime === 'number') {
                        waitMs = Math.max(50, Math.min(3400, t.endTime - anim.currentTime + 80));
                    }
                }
            }
        } catch (_) {}
        setTimeout(done, waitMs);
    }

    // project: { name, titleTheme, titleLogo, titleBackground... }; stages = pilihan map; onStart(stageId)
    function show(project, stages, onStart) {
        const wood = project.titleTheme === 'wood';
        const screen = document.createElement('div');
        screen.id = 'game-title-screen';
        if (wood) screen.classList.add('title-wood');
        // lobby Main Online & panel Pengaturan ikut bertema kayu (css/theme-wood.css)
        document.body.classList.toggle('theme-wood', wood);
        if (window.PandoraTitleBackdrop) PandoraTitleBackdrop.apply(screen, project);

        let title;
        if (project.titleLogo) {
            title = document.createElement('h1');
            title.className = 'title-logo';
            const img = document.createElement('img');
            img.src = project.titleLogo;
            img.alt = project.name || '';
            img.draggable = false;
            title.appendChild(img);
        } else {
            title = document.createElement('h1');
            title.textContent = project.name;
        }
        const menu = document.createElement('div');
        menu.className = 'game-menu';
        const sub = document.createElement('div');
        sub.className = 'game-menu-sub';

        const start = (stageId, charId) => {
            if (charId) {
                try { localStorage.setItem('pandora_chosen_char', charId); } catch (_) {}
            }
            if (typeof enterMobileGameView === 'function') enterMobileGameView();
            screen.remove();
            if (window.PandoraFishing && PandoraFishing.resetProgress) PandoraFishing.resetProgress(); // koleksi & tas ikan kosong tiap mulai game
            onStart(stageId, charId || null);
        };
        const openOnline = () => {
            if (typeof enterMobileGameView === 'function') enterMobileGameView();
            if (window.PandoraLobby) PandoraLobby.open();
        };
        const openSettings = () => {
            if (typeof SettingsPanel === 'undefined') return;
            SettingsPanel.actions = [];
            SettingsPanel.onClose = null;
            SettingsPanel.open();
        };

        const charNameOf = (id) => {
            if (project && project.characterNames && project.characterNames[id]) return project.characterNames[id];
            const reg = window.PandoraHeroRegistry;
            const found = reg && Array.isArray(reg.characters) ? reg.characters.find(c => c && c.id === id) : null;
            return (found && found.name) ? found.name : (id ? id.charAt(0).toUpperCase() + id.slice(1) : '?');
        };
        const stageCharsOf = (st) => {
            if (!st) return [];
            const raw = Array.isArray(st.characters) && st.characters.length ? st.characters : (st.player ? [st.player] : []);
            return Array.from(new Set(raw.filter(Boolean))).map(id => ({ id, name: charNameOf(id) }));
        };

        let items = [], index = 0, onBack = null;
        const select = (i) => {
            if (!items.length) return;
            index = (i + items.length) % items.length;
            items.forEach((b, j) => b.classList.toggle('active', j === index));
        };
        const setMenu = (buttons, label, back, initialIdx = 0) => {
            menu.replaceChildren(...buttons);
            sub.textContent = label || '';
            sub.hidden = !label;
            onBack = back || null;
            items = buttons;
            items.forEach((b, i) => b.addEventListener('pointerenter', () => select(i)));
            select(initialIdx);
        };
        const charMenu = (st, backFn) => {
            const chars = stageCharsOf(st);
            if (chars.length <= 1) {
                start(st.id, chars[0] ? chars[0].id : st.player);
                return;
            }
            let saved = '';
            try { saved = localStorage.getItem('pandora_chosen_char') || ''; } catch (_) {}
            const prefIdx = Math.max(0, chars.findIndex(c => c.id === saved));
            const btns = chars.map((c) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'title-char-btn';
                const mono = document.createElement('i');
                mono.className = 'title-char-mono';
                mono.textContent = (c.name || c.id || '?').trim().charAt(0).toUpperCase();
                const span = document.createElement('span');
                span.textContent = c.name || c.id;
                btn.append(mono, span);
                btn.addEventListener('click', () => start(st.id, c.id));
                return btn;
            });
            const back = menuButton('Kembali', () => backFn());
            back.classList.add('game-menu-back');
            btns.push(back);
            setMenu(btns, 'Pilih karakter', backFn, prefIdx);
        };
        const pickStage = (st, backFn) => {
            if (!st) { start(null, null); return; }
            const chars = stageCharsOf(st);
            if (chars.length > 1) charMenu(st, backFn);
            else start(st.id, chars[0] ? chars[0].id : st.player);
        };
        const play = () => (stages.length > 1 ? mapMenu() : pickStage(stages[0], mainMenu));
        const mainMenu = () => setMenu(wood
            ? [menuButton('Main', play), menuButton('Multiplayer', openOnline)]
            : [menuButton('Mulai', play), menuButton('Main Online', openOnline), menuButton('Pengaturan', openSettings)]);
        // daftar map: stage awal + stage yang dicentang sebagai pilihan map di panel Project
        const mapMenu = () => {
            const back = menuButton('Kembali', () => mainMenu());
            back.classList.add('game-menu-back');
            setMenu(stages.map(st => menuButton(st.name || st.id, () => pickStage(st, mapMenu))).concat(back), 'Pilih map', mainMenu);
        };
        mainMenu();

        // Navigasi menu seperti game: panah/W-S memilih, Enter/Spasi menjalankan, Esc kembali, kursor ikut memilih
        const onKey = (e) => {
            if (!screen.isConnected) { window.removeEventListener('keydown', onKey, true); return; }
            if (screen.classList.contains('title-wait')) return;
            // panel lain (lobby, pengaturan) di atas menu: biarkan mereka yang menerima tombol
            if ((window.PandoraLobby && PandoraLobby.isOpen()) || (typeof SettingsPanel !== 'undefined' && SettingsPanel.isOpen)) return;
            const k = e.key;
            if (k === 'ArrowDown' || k === 's' || k === 'S') select(index + 1);
            else if (k === 'ArrowUp' || k === 'w' || k === 'W') select(index - 1);
            else if (k === 'Enter' || k === ' ') items[index].click();
            else if ((k === 'Escape' || k === 'Backspace') && onBack) onBack();
            else return;
            e.preventDefault();
            e.stopImmediatePropagation();
        };
        window.addEventListener('keydown', onKey, true);

        const hints = document.createElement('div');
        hints.className = 'game-menu-hints';
        hints.innerHTML = '<span><kbd>↑</kbd><kbd>↓</kbd>Pilih</span><span><kbd>Enter</kbd>Konfirmasi</span>';
        screen.append(title, sub, menu, hints);
        if (wood) {
            // pengaturan tetap bisa dibuka: tombol roda gigi kayu kecil di pojok
            const gear = document.createElement('button');
            gear.type = 'button';
            gear.className = 'title-gear';
            gear.title = 'Pengaturan';
            gear.setAttribute('aria-label', 'Pengaturan');
            gear.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.4 13a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.4zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg>';
            gear.addEventListener('click', openSettings);
            screen.appendChild(gear);
        }
        document.body.appendChild(screen);
        revealAfterSplash(screen);
        return screen;
    }

    window.PandoraTitleScreen = { show };
})();
