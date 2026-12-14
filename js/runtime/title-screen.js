/* =========================================================
   LAYAR UTAMA (LOBBY HUB) BUILD GAME & PLAY DEMO PENUH
   Bergaya lobby squad: karakter 3D berdiri di tengah dengan pose sedikit menyamping di antara kabut,
   rekan satu room di kiri-kanannya, daftar Pemain Online (cari, gabung, undang) di kanan, dan dock
   bawah berisi pilihan karakter + tombol utama:
     - solo / host  : "Pilih Map"  -> layar pemilihan map (PandoraMapPicker) -> Mulai
     - tamu di room : "Ready" / "Batal Ready"
   Logo game tidak lagi tampil di sini; logo tampil di splash setelah logo studio (lihat game-session.js).
   ========================================================= */
(function () {
    // Layar utama mulai muncul saat splash mulai memudar (crossfade, tanpa jeda gelap)
    function revealAfterSplash(screen) {
        // aset lobby masih dimuat di balik logo: jangan masuk lobby dulu
        const pre = window.PandoraSplashPreload;
        if (pre && pre.pending()) {
            screen.classList.add('title-wait');
            pre.ready.then(() => { if (screen.isConnected) { screen.classList.remove('title-wait'); revealAfterSplash(screen); } });
            return;
        }
        const splash = document.getElementById('game-splash');
        const fading = () => {
            try {
                if (!splash || !splash.isConnected) return true;
                if (parseFloat(getComputedStyle(splash).opacity) <= 0.98) return true;
                const own = typeof splash.getAnimations === 'function' ? splash.getAnimations() : [];
                return own.some(a => a.playState === 'finished' || (a.effect && a.effect.getComputedTiming && a.effect.getComputedTiming().progress > 0));
            } catch (_) { return false; }
        };
        if (fading()) {
            screen.classList.add('title-in');
            if (splash && splash.isConnected) {
                splash.addEventListener('animationend', (e) => { if (e.target === splash) splash.remove(); }, { once: true });
                setTimeout(() => { if (splash.isConnected) splash.remove(); }, 900);
            }
            return;
        }
        screen.classList.add('title-wait');
        const go = () => {
            if (!screen.classList.contains('title-wait')) return;
            screen.classList.remove('title-wait');
            screen.classList.add('title-in');
        };
        splash.addEventListener('animationstart', (e) => { if (e.target === splash) go(); });
        splash.addEventListener('animationend', (e) => { if (e.target === splash) { go(); splash.remove(); } });
        // cadangan bila event terlewat: hitung sisa waktu sampai splash mulai memudar
        let waitMs = 5200;
        try {
            const anim = splash.getAnimations && splash.getAnimations()[0];
            if (anim && anim.effect && anim.effect.getComputedTiming) {
                const t = anim.effect.getComputedTiming();
                const delay = (anim.effect.getTiming && anim.effect.getTiming().delay) || 0;
                if (typeof anim.currentTime === 'number') waitMs = Math.max(40, Math.min(6000, delay - anim.currentTime + 40));
                else if (t.endTime > 0) waitMs = Math.min(6000, t.endTime);
            }
        } catch (_) {}
        setTimeout(go, waitMs);
        setTimeout(() => { if (splash.isConnected) splash.remove(); }, waitMs + 900);
    }

    const el = (tag, cls, text) => {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text != null) node.textContent = text;
        return node;
    };
    const store = {
        get(key) { try { return localStorage.getItem(key) || ''; } catch (_) { return ''; } },
        set(key, value) { try { localStorage.setItem(key, value); } catch (_) {} }
    };
    const toast = (msg, type) => {
        const sink = window.PandoraNotice || (typeof PandoraToast !== 'undefined' ? PandoraToast : null);
        if (sink) sink.show(msg, type || 'info');
    };
    const mono = (s) => (String(s || '?').trim().charAt(0) || '?').toUpperCase();
    const signalLevel = (rtt) => !rtt ? 0 : rtt < 80 ? 4 : rtt < 150 ? 3 : rtt < 260 ? 2 : 1;
    const SVG_GEAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.4 13a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.4zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg>';
    const SVG_SEARCH = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>';
    const SVG_USERS = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.6c2.6.1 4.5 1.8 5 4.6"/></svg>';

    // ---------- partikel debu melayang di cahaya (canvas kecil, 30 fps) ----------
    function startMotes(canvas) {
        const ctx = canvas.getContext('2d');
        const motes = [];
        let w = 0, h = 0, raf = 0, last = 0, stopped = false;
        const resize = () => {
            const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
            w = canvas.clientWidth; h = canvas.clientHeight;
            canvas.width = Math.max(1, w * dpr); canvas.height = Math.max(1, h * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        const spawn = (any) => ({
            x: Math.random() * w, y: any ? Math.random() * h : h + 10,
            r: 0.6 + Math.random() * 1.8, vy: -(4 + Math.random() * 12), vx: (Math.random() - 0.5) * 6,
            a: 0.15 + Math.random() * 0.45, ph: Math.random() * 6.28, warm: Math.random() < 0.7
        });
        resize();
        for (let i = 0; i < 46; i++) motes.push(spawn(true));
        const tick = (t) => {
            if (stopped) return;
            raf = requestAnimationFrame(tick);
            if (!canvas.isConnected) { stopped = true; cancelAnimationFrame(raf); return; }
            if (t - last < 33 || document.hidden) return;
            const dt = Math.min(0.1, (t - last) / 1000);
            last = t;
            if (canvas.clientWidth !== w || canvas.clientHeight !== h) resize();
            ctx.clearRect(0, 0, w, h);
            for (let i = 0; i < motes.length; i++) {
                const m = motes[i];
                m.ph += dt;
                m.x += (m.vx + Math.sin(m.ph * 0.8) * 5) * dt;
                m.y += m.vy * dt;
                if (m.y < -10 || m.x < -10 || m.x > w + 10) motes[i] = spawn(false);
                const flick = 0.6 + Math.sin(m.ph * 2.2) * 0.4;
                ctx.fillStyle = m.warm ? 'rgba(255, 196, 120,' + (m.a * flick).toFixed(3) + ')' : 'rgba(160, 226, 216,' + (m.a * flick * 0.8).toFixed(3) + ')';
                ctx.beginPath();
                ctx.arc(m.x, m.y, m.r, 0, 6.283);
                ctx.fill();
            }
        };
        raf = requestAnimationFrame(tick);
        return {
            stop() { stopped = true; cancelAnimationFrame(raf); },
            pause() { stopped = true; cancelAnimationFrame(raf); },
            resume() { if (!stopped) return; stopped = false; last = 0; raf = requestAnimationFrame(tick); }
        };
    }

    // project: { name, titleTheme, titleBackground... }; stages = pilihan map [{id,name,player,characters,size,preview}]
    // onStart(stageId, charId) = mulai solo; opts.onExit = kembali ke Studio (Play Demo penuh)
    let lastShow = null;
    function show(project, stages, onStart, opts) {
        lastShow = { project, stages, onStart, opts };
        const Net = window.PandoraNet || null;
        const Lobby = window.PandoraLobby || null;
        const wood = project.titleTheme === 'wood';
        const screen = el('div', 'title-hub lobby-hub');
        screen.id = 'game-title-screen';
        if (wood) screen.classList.add('title-wood');
        document.body.classList.toggle('theme-wood', wood);
        if (window.PandoraTitleBackdrop) PandoraTitleBackdrop.apply(screen, project);
        if (Lobby && Lobby.bindNet) Lobby.bindNet();   // event 'start' / 'end' / 'closed' room tetap ditangani lobby

        // ---------- data ----------
        const list = Array.isArray(stages) ? stages : [];
        const charNameOf = (id) => {
            if (project && project.characterNames && project.characterNames[id]) return project.characterNames[id];
            const reg = window.PandoraHeroRegistry;
            const found = reg && Array.isArray(reg.characters) ? reg.characters.find(c => c && c.id === id) : null;
            return (found && found.name) ? found.name : (id ? id.charAt(0).toUpperCase() + id.slice(1) : '?');
        };
        const stageById = (id) => list.find(s => s && s.id === id) || null;
        const stageChars = (st) => {
            if (!st) return [];
            const raw = Array.isArray(st.characters) && st.characters.length ? st.characters : (st.player ? [st.player] : []);
            return raw.filter(Boolean);
        };
        // tanpa map terpilih: semua karakter yang bisa dimainkan di salah satu map
        const allChars = () => {
            const ids = [];
            list.forEach(st => stageChars(st).forEach(id => { if (!ids.includes(id)) ids.push(id); }));
            return ids.map(id => ({ id, name: charNameOf(id) }));
        };
        const room = () => (Net && Net.room) || null;
        const inRoom = () => !!room();
        const isHost = () => !!(Net && Net.isHost && Net.isHost());
        const charsNow = () => {
            const r = room();
            const st = r && r.stage ? stageById(r.stage) : null;
            const ids = st ? stageChars(st) : null;
            return ids && ids.length ? ids.map(id => ({ id, name: charNameOf(id) })) : allChars();
        };
        let myChar = store.get('pandora_chosen_char') || (Net && Net.preferredChar) || '';
        const validChar = () => {
            const chars = charsNow();
            if (!chars.length) return null;
            if (!chars.some(c => c.id === myChar)) myChar = chars[0].id;
            return myChar;
        };
        validChar();
        const playerName = () => {
            let n = Net ? Net.playerName : store.get('pandora_player_name');
            if (!n) {
                n = 'Pemancing' + Math.floor(100 + Math.random() * 900);
                if (Net) Net.playerName = n; else store.set('pandora_player_name', n);
            }
            return n;
        };
        playerName();

        // ---------- kerangka ----------
        const bg = el('div', 'hub-bg');
        bg.append(el('i', 'hub-glow'));
        const fogBack = el('div', 'hub-fog back');
        fogBack.append(el('i', 'f1'), el('i', 'f2'), el('i', 'f3'));
        const motesCanvas = el('canvas', 'hub-motes');
        const stageHost = el('div', 'hub-stage');
        const fogFront = el('div', 'hub-fog front');
        fogFront.append(el('i', 'f1'), el('i', 'f2'));
        const vignette = el('div', 'hub-vignette');

        const top = el('header', 'hub-top');
        const side = el('aside', 'hub-side');
        const dock = el('footer', 'hub-dock');
        const invites = el('div', 'hub-invites');
        screen.append(bg, fogBack, stageHost, motesCanvas, fogFront, vignette, top, side, dock, invites);

        let cs = null;
        let motes = null;
        let picker = null;
        let disposed = false;
        let sideTab = 'players';
        let query = '';
        // Baris yang sudah pernah tampil tidak dianimasikan lagi saat daftar digambar ulang
        // (mis. pemain lain ganti karakter): animasi masuk hanya untuk pemain / room yang baru muncul
        const seenRows = new Set();
        const rowAnim = (row, key) => { if (seenRows.has(key)) row.classList.add('settled'); else seenRows.add(key); };
        // Isi daftar online yang benar-benar tampil; paket 'online' karena ganti karakter tidak mengubahnya
        let onlineSig = '';
        const onlineSignature = () => (Net && Net.online ? Net.online.map(p => [p.id, p.name, p.status, p.room].join('|')).join(';') : '');
        let pendingInvite = null;
        let sideOpen = false;
        const unsub = [];

        // ---------- mulai / keluar ----------
        const dispose = () => {
            if (disposed) return;
            disposed = true;
            unsub.forEach(fn => { try { fn(); } catch (_) {} });
            window.removeEventListener('keydown', onKey, true);
            if (picker) { picker.close(true); picker = null; }
            if (cs) { cs.dispose(); cs = null; }
            if (motes) motes.stop();
        };
        screen._hubDispose = dispose;
        const exitToStudio = () => {
            if (!opts || typeof opts.onExit !== 'function') return;
            if (Net && Net.room) Net.leaveRoom();
            dispose();
            screen.remove();
            opts.onExit();
        };
        const startSolo = (stageId) => {
            const st = stageById(stageId) || list[0] || null;
            let charId = myChar;
            const allowed = stageChars(st);
            if (st && allowed.length && !allowed.includes(charId)) {
                charId = st.player || allowed[0];
                toast('Karakter pilihanmu tidak tersedia di ' + (st.name || st.id) + '.', 'warning');
            }
            if (charId) store.set('pandora_chosen_char', charId);
            if (st) store.set('pandora_chosen_map', st.id);
            if (Net && Net.room) Net.leaveRoom();
            if (typeof enterMobileGameView === 'function') enterMobileGameView();
            dispose();
            screen.classList.add('title-out');
            setTimeout(() => screen.remove(), 260);
            if (window.PandoraFishing && PandoraFishing.resetProgress) PandoraFishing.resetProgress(); // koleksi & tas ikan kosong tiap mulai game
            onStart(st ? st.id : null, charId || (st && st.player) || null);
        };
        const openSettings = () => {
            if (typeof SettingsPanel === 'undefined') return;
            SettingsPanel.actions = [];
            SettingsPanel.onClose = null;
            SettingsPanel.open();
        };

        // ---------- jaringan ----------
        const online = () => Net && Net.status === 'online';
        let helloTimer = 0;
        const sayHello = () => {
            if (!Net) return;
            clearTimeout(helloTimer);
            helloTimer = setTimeout(() => {
                Net.hello({ name: playerName(), char: myChar }).catch(() => renderSide());
            }, 120);
        };
        const reconnect = () => {
            if (!Net) return;
            Net.hello({ name: playerName(), char: myChar }).then(() => {
                if (sideTab === 'rooms') Net.listRooms().catch(() => {});
            }).catch(() => renderSide());
            renderTop();
            renderSide();
        };
        const ensureRoom = async (isPublic) => {
            if (inRoom()) return true;
            const firstStage = store.get('pandora_chosen_map');
            const st = stageById(firstStage);
            await Net.createRoom({ name: playerName(), char: myChar, stage: st ? st.id : null, stageName: st ? (st.name || st.id) : null, isPublic: !!isPublic });
            return true;
        };
        const inviteTo = async (p) => {
            if (!Net) return;
            try {
                if (!inRoom()) {
                    pendingInvite = p.id;
                    await ensureRoom(false);
                } else {
                    Net.invite(p.id);
                }
            } catch (err) { toast(err.message || 'Gagal membuat room', 'error'); }
        };
        const joinCode = async (code) => {
            code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
            if (code.length < 4) return;
            try { await Net.joinRoom(code, { name: playerName(), char: myChar }); }
            catch (err) { toast(err.message || 'Gagal bergabung', 'error'); }
        };
        const leaveRoom = () => {
            if (!Net || !Net.room) return;
            Net.leaveRoom();
            if (Lobby) Lobby.chatLog = [];
            validChar();
            renderAll();
        };

        if (Net) {
            unsub.push(Net.on('status', () => {
                if (online() && !Net.present) sayHello();
                renderTop(); renderSide(); renderDock();
            }));
            unsub.push(Net.on('ping', () => renderPing()));
            unsub.push(Net.on('online', () => {
                const sig = onlineSignature();
                if (sig === onlineSig) return;
                onlineSig = sig;
                renderSide();
            }));
            unsub.push(Net.on('rooms', (rooms) => { publicRooms = rooms || []; if (sideTab === 'rooms') renderSide(); }));
            unsub.push(Net.on('room', () => {
                if (pendingInvite) { Net.invite(pendingInvite); pendingInvite = null; }
                const r = room();
                const me = Net.me && Net.me();
                // map dari host membatasi karakter: geser otomatis ke karakter valid
                const before = myChar;
                validChar();
                if (r && !r.started && me && me.char !== myChar) Net.updateLobby({ char: myChar, ready: false });
                else if (before !== myChar) store.set('pandora_chosen_char', myChar);
                renderAll();
                if (picker) picker.refresh();
            }));
            unsub.push(Net.on('left-room', () => renderAll()));
            unsub.push(Net.on('closed', (msg) => {
                toast(Lobby ? Lobby.closedText(msg && msg.reason) : 'Room ditutup.', 'warning');
                if (picker && !isHost()) { picker.close(true); picker = null; }
                renderAll();
            }));
            unsub.push(Net.on('error', (msg) => { pendingInvite = null; if (msg && msg.message) toast(msg.message, 'error'); renderDock(); }));
            unsub.push(Net.on('invite', (msg) => showInvite(msg)));
            unsub.push(Net.on('invited', (msg) => toast('Undangan terkirim ke ' + (msg.name || 'pemain'), 'success')));
            unsub.push(Net.on('declined', (msg) => toast((msg.name || 'Pemain') + ' menolak undangan', 'info')));
            unsub.push(Net.on('joined', (msg) => toast((msg.name || 'Pemain') + (msg.back ? ' tersambung lagi' : ' bergabung'), 'success')));
        }
        let publicRooms = [];
        // nama pemain diganti dari panel Pengaturan
        const onName = () => {
            if (Net && Net.room) Net.updateLobby({ name: playerName() });
            sayHello();
            renderStage();
        };
        window.addEventListener('pandora:player-name', onName);
        unsub.push(() => window.removeEventListener('pandora:player-name', onName));

        // ---------- atas: identitas, room, sinyal, pengaturan ----------
        function renderTop() {
            top.replaceChildren();
            const left = el('div', 'hub-top-left');
            if (window.PandoraAccountUI) left.appendChild(PandoraAccountUI.chip());
            if (opts && typeof opts.onExit === 'function') {
                const exitBtn = el('button', 'hub-icon-btn hub-exit');
                exitBtn.type = 'button';
                exitBtn.title = 'Kembali ke Pandora Studio';
                exitBtn.innerHTML = '<span>‹</span>Editor';
                exitBtn.addEventListener('click', exitToStudio);
                left.appendChild(exitBtn);
            }
            top.appendChild(left);

            const mid = el('nav', 'hub-tabs');
            const r = room();
            if (r) {
                const code = el('button', 'hub-code');
                code.type = 'button';
                code.title = 'Salin kode room';
                code.append(el('small', null, r.isPublic ? 'Room publik' : 'Room privat'), el('b', null, r.code));
                code.addEventListener('click', () => {
                    if (navigator.clipboard) navigator.clipboard.writeText(r.code).then(() => toast('Kode room disalin: ' + r.code, 'success')).catch(() => {});
                });
                mid.appendChild(code);
            }
            top.appendChild(mid);

            const right = el('div', 'hub-top-right');
            const people = el('button', 'hub-icon-btn hub-people');
            people.type = 'button';
            people.title = 'Pemain online';
            people.innerHTML = SVG_USERS;
            const cnt = el('em', null, Net && Net.online && Net.online.length ? String(Net.online.length) : '');
            people.appendChild(cnt);
            people.addEventListener('click', () => { sideOpen = !sideOpen; screen.classList.toggle('side-open', sideOpen); });
            right.appendChild(people);
            const net = el('div', 'hub-net ' + (Net ? 'is-' + Net.status : 'is-offline'));
            const bars = el('span', 'mp-signal s' + (online() ? signalLevel(Net.rtt) : 0));
            for (let i = 0; i < 4; i++) bars.appendChild(el('i'));
            net.append(bars, el('span', 'hub-net-label', online() ? 'Online' : (Net && Net.status === 'connecting' ? 'Menghubungkan' : 'Offline')), el('b', 'hub-ping', online() && Net.rtt ? Net.rtt + ' ms' : ''));
            right.appendChild(net);
            const gear = el('button', 'hub-icon-btn title-gear');
            gear.type = 'button';
            gear.title = 'Pengaturan';
            gear.setAttribute('aria-label', 'Pengaturan');
            gear.innerHTML = SVG_GEAR;
            gear.addEventListener('click', openSettings);
            right.appendChild(gear);
            top.appendChild(right);
        }
        function renderPing() {
            const ping = top.querySelector('.hub-ping');
            if (ping) ping.textContent = online() && Net.rtt ? Net.rtt + ' ms' : '';
            const bars = top.querySelector('.hub-net .mp-signal');
            if (bars) bars.className = 'mp-signal s' + (online() ? signalLevel(Net.rtt) : 0);
        }
        // ---------- panggung karakter 3D ----------
        const focusOnline = () => {
            sideTab = 'players';
            sideOpen = true;
            screen.classList.add('side-open');
            renderSide();
            const s = side.querySelector('.hub-search input');
            if (s) setTimeout(() => s.focus(), 60);
        };
        function renderStage() {
            const r = room();
            const chars = charsNow();
            const many = chars.length > 1 && !(r && r.started);
            const slots = [];
            const meSlot = {
                me: true, char: myChar, name: playerName(),
                onPrev: many ? () => cycleChar(-1) : null,
                onNext: many ? () => cycleChar(1) : null
            };
            if (r) {
                const meP = r.players.find(p => p.id === Net.myId);
                if (meP) {
                    meSlot.badge = meP.id === r.hostId ? 'Host' : (meP.ready ? 'Ready' : 'Belum siap');
                    meSlot.badgeClass = meP.id === r.hostId ? 'host' : (meP.ready ? 'ready' : 'wait');
                }
                slots.push(meSlot);
                r.players.forEach(p => {
                    if (p.id === Net.myId) return;
                    const host = p.id === r.hostId;
                    slots.push({
                        char: p.char, name: p.name,
                        badge: host ? 'Host' : (p.ready ? 'Ready' : 'Belum siap'),
                        badgeClass: host ? 'host' : (p.ready ? 'ready' : 'wait'),
                        onKick: isHost() ? () => Net.kick(p.id) : null
                    });
                });
            } else {
                slots.push(meSlot);
            }
            // tombol + selalu ada di posisi berikutnya selama room belum penuh (minimal 3 posisi saat sendiri)
            const max = (r && r.max) || 8;
            const full = slots.length >= max;
            const want = full ? slots.length : Math.max(3, slots.length + 1);
            while (slots.length < want) slots.push({ empty: true, name: '', onInvite: focusOnline });
            stageHost.classList.toggle('empty', !myChar);
            if (window.PandoraCharStage) {
                if (!cs) {
                    cs = PandoraCharStage.create({ draggable: true, formation: 'hero', viewH: 2.95, feetAt: 0.11, heroYaw: 0 });
                    cs.attach(stageHost);
                }
                cs.setSlots(slots);
            } else {
                stageHost.replaceChildren(el('div', 'th-mono-big', mono(charNameOf(myChar))));
            }
        }
        const pickChar = (id) => {
            if (!id || id === myChar) return;
            const r = room();
            if (r && r.started) return;
            myChar = id;
            store.set('pandora_chosen_char', id);
            if (Net) Net.preferredChar = id;
            if (r) Net.updateLobby({ char: id, ready: false });
            else if (online()) sayHello();
            renderStage();
        };
        const cycleChar = (d) => {
            const chars = charsNow();
            if (chars.length < 2) return;
            const i = Math.max(0, chars.findIndex(c => c.id === myChar));
            pickChar(chars[(i + d + chars.length) % chars.length].id);
        };

        // ---------- panel kanan: Pemain Online / Room Publik ----------
        function statusText(p) {
            if (p.status === 'playing') return 'Sedang bermain';
            if (p.status === 'room') return 'Di room · ' + (p.roomPlayers || 1) + ' pemain';
            return 'Di lobby';
        }
        function renderSide() {
            const focused = document.activeElement && side.contains(document.activeElement) && document.activeElement.tagName === 'INPUT';
            const caret = focused ? document.activeElement.selectionStart : null;
            side.replaceChildren();
            const r = room();

            // kartu party: hanya tampil saat sudah masuk room/party (tidak tampil saat solo)
            if (r) {
                const party = el('section', 'hub-party');
                const ph = el('div', 'hub-party-head');
                ph.append(el('small', null, isHost() ? 'Party kamu · Host' : 'Party'));
                ph.appendChild(el('b', null, r.players.length + ' / ' + (r.max || 8)));
                party.appendChild(ph);
                const stName = r.stage ? ((stageById(r.stage) || {}).name || r.stageName || r.stage) : 'Belum dipilih';
                const line = el('div', 'hub-party-map');
                line.append(el('span', null, 'Map'), el('b', null, stName));
                party.appendChild(line);
                if (isHost()) {
                    const vis = el('button', 'hub-chip-btn', r.isPublic ? 'Publik' : 'Privat');
                    vis.type = 'button';
                    vis.title = 'Ubah visibilitas room';
                    vis.addEventListener('click', () => Net.updateLobby({ isPublic: !r.isPublic }));
                    line.appendChild(vis);
                }
                side.appendChild(party);
            }

            // tab
            const tabs = el('div', 'hub-side-tabs');
            const mkTab = (id, label, count) => {
                const b = el('button', 'hub-side-tab' + (sideTab === id ? ' on' : ''));
                b.type = 'button';
                b.appendChild(el('span', null, label));
                if (count != null) b.appendChild(el('em', null, String(count)));
                b.addEventListener('click', () => {
                    sideTab = id;
                    if (id === 'rooms' && online()) Net.listRooms().catch(() => {});
                    renderSide();
                });
                tabs.appendChild(b);
            };
            mkTab('players', 'Pemain Online', online() ? (Net.online || []).length : null);
            mkTab('rooms', 'Room Publik', null);
            side.appendChild(tabs);

            // cari / ketik kode
            const search = el('label', 'hub-search');
            search.innerHTML = SVG_SEARCH;
            const input = el('input');
            input.id = 'hub-search-input';
            input.placeholder = sideTab === 'players' ? 'Cari nama atau ketik kode room' : 'Cari room atau ketik kode';
            input.value = query;
            input.autocomplete = 'off';
            input.spellcheck = false;
            input.maxLength = 24;
            input.addEventListener('input', () => { query = input.value; renderList(); });
            input.addEventListener('keydown', (e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                    const code = query.trim().toUpperCase();
                    if (/^[A-Z0-9]{5}$/.test(code) && !(r && r.code === code)) joinCode(code);
                    else { const first = listBox.querySelector('.hub-row .hub-row-act:not([disabled])'); if (first) first.click(); }
                } else if (e.key === 'Escape') { input.blur(); }
            });
            search.appendChild(input);
            side.appendChild(search);

            const listBox = el('div', 'hub-list');
            side.appendChild(listBox);
            function renderList() {
                listBox.replaceChildren();
                const q = query.trim().toLowerCase();
                const code = query.trim().toUpperCase();
                if (/^[A-Z0-9]{5}$/.test(code) && !(r && r.code === code)) {
                    const row = el('div', 'hub-row hub-row-code');
                    rowAnim(row, 'code:' + code);
                    row.append(el('i', 'hub-avatar code', '#'));
                    const t = el('div', 'hub-row-text');
                    t.append(el('b', null, 'Room ' + code), el('small', null, 'Gabung lewat kode'));
                    row.appendChild(t);
                    const act = el('button', 'hub-row-act join', 'Gabung');
                    act.type = 'button';
                    act.addEventListener('click', () => joinCode(code));
                    row.appendChild(act);
                    listBox.appendChild(row);
                }
                if (!Net) { listBox.appendChild(el('div', 'hub-empty', 'Multiplayer tidak tersedia')); return; }
                if (!online()) {
                    const box = el('div', 'hub-empty');
                    box.appendChild(el('span', null, Net.status === 'connecting' ? 'Menghubungkan ke server…' : 'Server multiplayer tidak terhubung'));
                    if (Net.status !== 'connecting') {
                        const retry = el('button', 'hub-chip-btn', 'Hubungkan ulang');
                        retry.type = 'button';
                        retry.addEventListener('click', reconnect);
                        box.appendChild(retry);
                    }
                    listBox.appendChild(box);
                    return;
                }
                if (sideTab === 'players') {
                    const players = (Net.online || []).filter(p => !q || String(p.name || '').toLowerCase().includes(q));
                    // urutkan: yang di lobby (bisa diundang) dulu, lalu nama
                    players.sort((a, b) => (a.status === 'lobby' ? 0 : 1) - (b.status === 'lobby' ? 0 : 1) || String(a.name).localeCompare(String(b.name)));
                    if (!players.length) listBox.appendChild(el('div', 'hub-empty', q ? 'Tidak ada pemain bernama "' + query.trim() + '"' : 'Belum ada pemain lain yang online'));
                    players.forEach(p => {
                        const row = el('div', 'hub-row st-' + p.status);
                        rowAnim(row, 'p:' + p.id);
                        const av = p.av && window.PandoraAccountUI ? PandoraAccountUI.avatar('hub-avatar', { avatar: p.av, username: p.name }) : el('i', 'hub-avatar', mono(p.name));
                        av.appendChild(el('u', 'dot'));
                        row.appendChild(av);
                        const t = el('div', 'hub-row-text');
                        t.append(el('b', null, p.name || 'Pemain'), el('small', null, statusText(p)));
                        row.appendChild(t);
                        const sameRoom = r && p.room === r.code;
                        let act;
                        if (sameRoom) {
                            act = el('button', 'hub-row-act', 'Di party');
                            act.disabled = true;
                        } else if (p.status === 'playing') {
                            act = el('button', 'hub-row-act', 'Bermain');
                            act.disabled = true;
                        } else if (p.status === 'room' && !r && p.room) {
                            act = el('button', 'hub-row-act join', 'Gabung');
                            act.addEventListener('click', () => joinCode(p.room));
                        } else {
                            act = el('button', 'hub-row-act invite');
                            act.append(el('span', 'plus', '+'), el('span', null, 'Undang'));
                            act.title = 'Tambahkan ke room';
                            act.disabled = !!(r && r.started);
                            act.addEventListener('click', () => { act.disabled = true; inviteTo(p); setTimeout(() => { if (act.isConnected) act.disabled = false; }, 1500); });
                        }
                        act.type = 'button';
                        row.appendChild(act);
                        listBox.appendChild(row);
                    });
                } else {
                    const rooms = publicRooms.filter(x => !q || String(x.name).toLowerCase().includes(q) || String(x.code).toLowerCase().includes(q));
                    if (!r) {
                        const mk = el('button', 'hub-create', '+ Buat Room Publik');
                        mk.type = 'button';
                        mk.addEventListener('click', () => ensureRoom(true).catch(err => toast(err.message, 'error')));
                        listBox.appendChild(mk);
                    }
                    if (!rooms.length) listBox.appendChild(el('div', 'hub-empty', 'Belum ada room publik'));
                    rooms.forEach(x => {
                        const row = el('div', 'hub-row');
                        rowAnim(row, 'r:' + x.code);
                        row.appendChild(el('i', 'hub-avatar code', mono(x.name)));
                        const t = el('div', 'hub-row-text');
                        t.append(el('b', null, x.name), el('small', null, (x.stageName || 'Map belum dipilih') + ' · ' + x.players + '/' + x.max));
                        row.appendChild(t);
                        const act = el('button', 'hub-row-act join', r && r.code === x.code ? 'Di sini' : 'Gabung');
                        act.type = 'button';
                        act.disabled = !!(r && r.code === x.code) || x.players >= x.max;
                        act.addEventListener('click', () => joinCode(x.code));
                        row.appendChild(act);
                        listBox.appendChild(row);
                    });
                }
            }
            renderList();
            if (focused) {
                input.focus();
                if (caret != null) try { input.setSelectionRange(caret, caret); } catch (_) {}
            }
            const cnt = top.querySelector('.hub-people em');
            if (cnt) cnt.textContent = online() && Net.online && Net.online.length ? String(Net.online.length) : '';
        }

        // ---------- dock bawah: keluar room, karakter, tombol utama ----------
        function renderDock() {
            dock.replaceChildren();
            const r = room();
            const left = el('div', 'hub-dock-left');
            if (r) {
                const leave = el('button', 'hub-leave');
                leave.type = 'button';
                leave.append(el('kbd', null, 'Esc'), el('span', null, 'Keluar Room'));
                leave.addEventListener('click', leaveRoom);
                left.appendChild(leave);
            }
            dock.appendChild(left);
            dock.appendChild(el('div', 'hub-dock-mid'));

            const right = el('div', 'hub-dock-right');
            const note = el('span', 'hub-note');
            const main = el('button', 'hub-primary');
            main.type = 'button';
            const label = el('span');
            main.appendChild(label);
            if (!r || isHost()) {
                label.textContent = 'Pilih Map';
                main.appendChild(el('i', 'hub-primary-arr', '›'));
                if (r) {
                    const others = r.players.filter(p => p.id !== r.hostId);
                    const waiting = others.filter(p => !p.ready).length;
                    note.textContent = others.length === 0 ? 'Menunggu pemain lain' : (waiting ? waiting + ' pemain belum ready' : 'Semua pemain ready');
                    note.classList.toggle('ok', others.length > 0 && !waiting);
                } else {
                    note.textContent = '';
                }
                main.addEventListener('click', openPicker);
                main.disabled = !list.length || !!(r && r.started);
            } else {
                const me = Net.me() || {};
                label.textContent = me.ready ? 'Batal Ready' : 'Ready';
                main.classList.toggle('ghost', !!me.ready);
                const stName = r.stage ? ((stageById(r.stage) || {}).name || r.stageName || r.stage) : null;
                note.textContent = me.ready ? (stName ? 'Map: ' + stName + ' · menunggu host' : 'Menunggu host memilih map') : (stName ? 'Map: ' + stName : 'Siapkan karaktermu');
                main.addEventListener('click', () => Net.updateLobby({ ready: !me.ready }));
                main.disabled = !!r.started;
            }
            right.append(note, main);
            dock.appendChild(right);
        }

        // ---------- pemilihan map ----------
        function openPicker() {
            if (!window.PandoraMapPicker || !list.length) {
                if (!inRoom()) startSolo(list[0] ? list[0].id : null);
                return;
            }
            const r = room();
            const host = !!r && isHost();
            const maps = list.map(st => ({ id: st.id, name: st.name || st.id, size: st.size || 0, preview: st.preview || '' }));
            const selected = (r && r.stage) || store.get('pandora_chosen_map') || (maps[0] && maps[0].id);
            if (cs && cs.pause) cs.pause();
            if (motes) motes.pause();
            screen.classList.add('picking');
            picker = PandoraMapPicker.open({
                maps,
                selected,
                kicker: host ? 'Host · ' + r.players.length + ' pemain' : '',
                title: 'Pilih Map',
                confirmLabel: host ? 'Mulai Bersama' : 'Mulai',
                onPick: (id) => {
                    store.set('pandora_chosen_map', id);
                    const rr = room();
                    if (rr && isHost() && rr.stage !== id) {
                        const st = stageById(id);
                        Net.updateLobby({ stage: id, stageName: st ? (st.name || st.id) : id });
                    }
                },
                canStart: () => {
                    const rr = room();
                    if (!rr) return { ok: true, note: '' };
                    if (!isHost()) return { ok: false, note: 'Hanya host yang memilih map' };
                    const others = rr.players.filter(p => p.id !== rr.hostId);
                    const waiting = others.filter(p => !p.ready).length;
                    if (waiting) return { ok: false, note: waiting + ' pemain belum ready', label: 'Menunggu Ready' };
                    return { ok: true, note: rr.players.length > 1 ? 'Semua pemain ready' : 'Main sendiri di room', label: 'Mulai Bersama' };
                },
                onStart: (id) => {
                    picker = null;
                    screen.classList.remove('picking');
                    const rr = room();
                    if (rr && isHost()) {
                        const st = stageById(id);
                        if (rr.stage !== id) Net.updateLobby({ stage: id, stageName: st ? (st.name || st.id) : id });
                        Net.startGame(id);
                        resumeScene();
                    } else if (!rr) {
                        startSolo(id);
                    }
                },
                onClose: () => {
                    picker = null;
                    screen.classList.remove('picking');
                    resumeScene();
                    renderAll();
                }
            });
            if (!picker) resumeScene();
        }
        function resumeScene() {
            if (disposed) return;
            if (cs && cs.resume) cs.resume();
            if (motes) motes.resume();
        }

        // ---------- undangan masuk ----------
        const inviteCards = new Map();   // pengirim|room -> { card, refresh }
        function showInvite(msg) {
            if (!msg || !msg.code) return;
            if (room() && room().code === msg.code) return;
            // Undangan ulang dari orang & room yang sama: perbarui kartu yang ada, jangan menumpuk
            const key = (msg.fromId || msg.from || '') + '|' + msg.code;
            const existing = inviteCards.get(key);
            if (existing && existing.card.isConnected) { existing.refresh(msg); return; }
            const card = el('div', 'hub-invite');
            const head = el('div', 'hub-invite-head');
            head.append(el('i', 'hub-avatar', mono(msg.from)), el('div', 'hub-invite-text'));
            head.lastChild.append(el('b', null, (msg.from || 'Pemain') + ' mengajakmu'), el('small', null, (msg.roomName || 'Room') + ' · ' + (msg.players || 1) + '/' + (msg.max || 8) + (msg.stageName ? ' · ' + msg.stageName : '')));
            const acts = el('div', 'hub-invite-acts');
            const no = el('button', 'hub-chip-btn', 'Tolak');
            const yes = el('button', 'hub-chip-btn primary', 'Gabung');
            no.type = yes.type = 'button';
            const bar = el('i', 'hub-invite-bar');
            acts.append(no, yes);
            card.append(head, acts, bar);
            invites.appendChild(card);
            requestAnimationFrame(() => card.classList.add('in'));
            const gone = () => {
                if (inviteCards.get(key) && inviteCards.get(key).card === card) inviteCards.delete(key);
                card.classList.remove('in'); setTimeout(() => card.remove(), 300); clearTimeout(timer);
            };
            let timer = setTimeout(gone, 25000);
            inviteCards.set(key, {
                card,
                refresh(m) {
                    head.lastChild.lastChild.textContent = (m.roomName || 'Room') + ' · ' + (m.players || 1) + '/' + (m.max || 8) + (m.stageName ? ' · ' + m.stageName : '');
                    clearTimeout(timer);
                    timer = setTimeout(gone, 25000);
                    // ulangi bilah waktu & beri denyut kecil sebagai tanda undangan diulang
                    bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = '';
                    card.classList.remove('nudge'); void card.offsetWidth; card.classList.add('nudge');
                }
            });
            no.addEventListener('click', () => { Net.decline(msg.fromId); gone(); });
            yes.addEventListener('click', () => {
                gone();
                if (room()) Net.leaveRoom();
                joinCode(msg.code);
            });
        }

        function renderAll() {
            if (disposed) return;
            validChar();
            renderTop();
            renderStage();
            renderSide();
            renderDock();
        }

        // ---------- keyboard ----------
        function onKey(e) {
            if (!screen.isConnected) { dispose(); return; }
            if (screen.classList.contains('title-wait') || screen.classList.contains('gate-on') || picker) return;
            if (window.PandoraAccountUI && PandoraAccountUI.isProfileOpen()) return;
            if ((Lobby && Lobby.isOpen && Lobby.isOpen()) || (typeof SettingsPanel !== 'undefined' && SettingsPanel.isOpen)) return;
            const t = e.target;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
            const k = e.key;
            if (k === 'ArrowLeft' || k === 'a' || k === 'A') cycleChar(-1);
            else if (k === 'ArrowRight' || k === 'd' || k === 'D') cycleChar(1);
            else if (k === 'Enter') { const b = dock.querySelector('.hub-primary'); if (b && !b.disabled) b.click(); }
            else if (k === '/' || k === 'f' || k === 'F') focusOnline();
            else if (k === 'Escape') {
                if (sideOpen) { sideOpen = false; screen.classList.remove('side-open'); }
                else if (inRoom()) leaveRoom();
                else if (opts && typeof opts.onExit === 'function') exitToStudio();
                else return;
            } else return;
            e.preventDefault();
            e.stopImmediatePropagation();
        }
        window.addEventListener('keydown', onKey, true);
        // ketuk area kosong menutup laci pemain (layar potret)
        stageHost.addEventListener('pointerdown', () => { if (sideOpen) { sideOpen = false; screen.classList.remove('side-open'); } });

        // ---------- akun ----------
        // Layar masuk (Google / Tamu) tampil sekali per buka game, di atas layar utama.
        // Studio tanpa Client ID langsung sebagai tamu agar uji coba tidak bertambah satu klik.
        const Acc = window.PandoraAccount || null;
        if (Acc && !Acc.mode && !Acc.googleAvailable() && !window.PANDORA_RUNTIME) Acc.playAsGuest();
        // sedang melanjutkan permainan sebelumnya: layar masuk tidak ditampilkan (resume.js yang memulihkan akun)
        const splashPre = window.PandoraSplashPreload;
        if (splashPre && splashPre.gating()) {
            // pilihan masuk sedang tampil di splash: kenalkan ulang pemain setelah lobby dibuka
            splashPre.ready.then(() => {
                if (!screen.isConnected) return;
                renderAll();
                if (online()) sayHello();
            });
        } else if (Acc && !Acc.mode && window.PandoraAccountUI && !(window.PandoraResume && PandoraResume.pending)) {
            screen.classList.add('gate-on');
            PandoraAccountUI.gate(screen, {
                gameName: project.name,
                onDone: () => {
                    screen.classList.remove('gate-on');
                    renderAll();
                    if (online()) sayHello();
                }
            });
        }
        if (Acc) {
            const offAcc = Acc.onChange(() => { renderTop(); renderStage(); });
            unsub.push(offAcc);
        }

        document.body.appendChild(screen);
        renderAll();
        motes = startMotes(motesCanvas);
        revealAfterSplash(screen);
        // sambung ke server multiplayer di latar: daftar pemain online langsung terisi
        if (Net) {
            if (online() && Net.present) Net.who();
            else reconnect();
        }
        return screen;
    }

    window.PandoraTitleScreen = {
        show,
        // Kembali ke lobby hub setelah bermain (mis. host menekan "Kembali ke Lobby"): tanpa splash,
        // room tetap utuh sehingga pemain langsung melihat party-nya.
        reopen() {
            const old = document.getElementById('game-title-screen');
            if (old && old.classList.contains('lobby-hub') && old.isConnected) return old;
            if (old) { if (typeof old._hubDispose === 'function') old._hubDispose(); old.remove(); }
            if (!window.PANDORA_RUNTIME && window.PandoraGameSession && PandoraGameSession.startFullDemo) {
                // Studio: tunggu Play Demo benar-benar berhenti, lalu buka layar utama lagi
                const go = (tries) => {
                    const playing = (typeof isPlayMode !== 'undefined' && isPlayMode) || PandoraGameSession.isStarting;
                    if (playing && tries > 0) { setTimeout(() => go(tries - 1), 60); return; }
                    PandoraGameSession.startFullDemo({ skipSplash: true });
                };
                go(40);
                return null;
            }
            if (!lastShow) return null;
            return show(lastShow.project, lastShow.stages, lastShow.onStart, lastShow.opts);
        },
        isHubActive() {
            const s = document.getElementById('game-title-screen');
            return !!(s && s.classList.contains('lobby-hub') && s.isConnected);
        }
    };
})();
