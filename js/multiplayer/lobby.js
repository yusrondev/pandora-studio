/* =========================================================
   LOBBY MULTIPLAYER + ALUR PERMAINAN ONLINE
   Layar 1 (Main Online): nama, buat room (host), gabung lewat kode, daftar room publik.
   Layar 2 (Room): kode room, pilih karakter, daftar pemain + status siap, chat,
   lalu host menekan "Mulai" dan semua pemain masuk ke stage yang sama.
   Dipakai Studio (tombol Online di toolbar) dan build (menu judul "Main Online").
   ========================================================= */
(function () {
    const Net = window.PandoraNet;
    const CHAT_KEEP = 60;

    const el = (tag, cls, text) => {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (text != null) node.textContent = text;
        return node;
    };

    function toast(message, type = 'info') {
        if (typeof PandoraToast !== 'undefined' && PandoraToast.show) PandoraToast.show(message, type);
        else console.log('[Multiplayer]', message);
    }

    function playableCharacters(stageId) {
        const reg = window.PandoraHeroRegistry;
        const list = reg && Array.isArray(reg.characters) ? reg.characters : [];
        const all = list.filter(c => c && c.id && !/^enemy/i.test(c.id) && !/^enemy/i.test(c.folder || ''));
        // Filter sesuai checklist karakter yang diizinkan pada map terpilih (jika ada)
        let allowed = null;
        const sid = stageId || (Net.room && Net.room.stage) || hostStageId();
        if (window.PANDORA_RUNTIME && window.PandoraRuntime && PandoraRuntime.project && Array.isArray(PandoraRuntime.project.stages)) {
            const st = PandoraRuntime.project.stages.find(s => s.id === sid) || PandoraRuntime.project.stages[0];
            if (st && Array.isArray(st.characters) && st.characters.length) allowed = st.characters;
            else if (st && st.player) allowed = [st.player];
        } else if (sid) {
            const known = (typeof PandoraLobby !== 'undefined' && Array.isArray(PandoraLobby.mapList))
                ? PandoraLobby.mapList.find(m => m.id === sid) : null;
            if (known && Array.isArray(known.playableCharacters) && known.playableCharacters.length) {
                allowed = known.playableCharacters;
            } else if (typeof currentActiveMapId !== 'undefined' && sid === currentActiveMapId
                && Array.isArray(window.currentStagePlayableCharacters) && window.currentStagePlayableCharacters.length) {
                allowed = window.currentStagePlayableCharacters;
            }
        }
        if (Array.isArray(allowed) && allowed.length) {
            const filtered = all.filter(c => allowed.includes(c.id));
            if (filtered.length) return filtered;
        }
        return all;
    }

    function characterMeta(id) {
        const reg = window.PandoraHeroRegistry;
        const list = reg && Array.isArray(reg.characters) ? reg.characters : [];
        return list.find(c => c && c.id === id) || { id, name: id };
    }

    // Monogram karakter (huruf awal nama) menggantikan emoji badge
    function monogram(meta) {
        const n = String((meta && (meta.name || meta.id)) || '?').trim();
        return (n[0] || '?').toUpperCase();
    }

    function signalLevel(rtt) {
        if (!rtt) return 0;
        return rtt < 80 ? 4 : rtt < 150 ? 3 : rtt < 260 ? 2 : 1;
    }

    // Stage yang dimainkan bersama: Studio memakai map yang sedang dibuka host, build memakai map pilihan home / stage awal
    function hostStageId() {
        if (window.PANDORA_RUNTIME) {
            const rt = window.PandoraRuntime;
            try {
                const chosen = localStorage.getItem('pandora_chosen_map');
                if (chosen && rt && Array.isArray(rt.playable) && rt.playable.some(s => s && s.id === chosen)) return chosen;
            } catch (_) {}
            return rt && rt.project ? (rt.project.startStageId || null) : null;
        }
        return (typeof currentActiveMapId !== 'undefined' && currentActiveMapId) ? currentActiveMapId : null;
    }

    const OPEN_MAP_LABEL = 'Map yang sedang dibuka tiap pemain';

    function stageLabel(stageId, stageName) {
        if (!stageId) return OPEN_MAP_LABEL;
        if (stageName) return stageName;
        const known = PandoraLobby.mapList.find(m => m.id === stageId);
        return known ? known.name : stageId;
    }

    // Daftar map yang bisa dipilih host: Studio dari folder maps/, build dari stage project
    async function fetchMapList() {
        if (window.PANDORA_RUNTIME) {
            const rt = window.PandoraRuntime;
            // pilihan map: stage awal + stage yang dicentang di panel Project (bukan stage yang hanya dicapai lewat portal)
            const stages = rt && Array.isArray(rt.playable) && rt.playable.length ? rt.playable
                : (rt && rt.project && Array.isArray(rt.project.stages) ? rt.project.stages : []);
            return stages.map(st => ({ id: st.id, name: st.name || st.id, size: st.size || 0, preview: st.preview || '', playableCharacters: st.characters || (st.player ? [st.player] : null) }));
        }
        if (typeof MapStorageAPI === 'undefined') return [];
        const maps = await MapStorageAPI.fetchMapsList();
        return (maps || []).filter(m => m && m.id).map(m => ({ id: m.id, name: m.name || m.id, size: m.mapSize || 0, preview: m.previewImage || '', playableCharacters: m.playableCharacters || (m.character ? [m.character] : null) }));
    }

    const PandoraLobby = {
        root: null,
        view: 'menu',
        chatLog: [],
        rooms: [],
        busy: false,
        errorText: '',
        privateRoom: false,
        playedOnce: false,
        mapList: [],
        chatOpen: false,
        chatUnread: 0,
        _stage: null,
        _bound: false,

        disposeStage() {
            if (this._stage) {
                this._stage.dispose();
                this._stage = null;
            }
        },

        // ---------- Buka / tutup ----------
        open() {
            this.bindNet();
            if (!this.root) this.build();
            this.root.classList.add('open');
            document.body.classList.add('mp-lobby-open');
            if (window.PandoraSFX && PandoraSFX.silence) PandoraSFX.silence(0.15);
            this.view = Net.room ? 'room' : 'menu';
            this.chatOpen = false;
            this.chatUnread = 0;
            this.render();
            fetchMapList().then(list => { this.mapList = list; this.render(); }).catch(() => {});
            if (this.view === 'menu') this.refreshRooms();
            // Daftar karakter bisa berubah setelah registry selesai sinkron
            if (window.PandoraHeroRegistry && PandoraHeroRegistry.sync) {
                PandoraHeroRegistry.sync().then(() => this.render()).catch(() => {});
            }
        },

        close() {
            this.disposeStage();
            if (!this.root) return;
            this.root.classList.remove('open');
            document.body.classList.remove('mp-lobby-open');
        },

        isOpen() {
            return !!(this.root && this.root.classList.contains('open'));
        },

        // Tombol kembali di layar pertama
        back() {
            if (Net.room) Net.leaveRoom();
            Net.disconnect();
            this.close();
            // Build: menu judul sudah hilang setelah pernah bermain, jadi kembali = muat ulang
            if (window.PANDORA_RUNTIME && this.playedOnce) location.reload();
        },

        // ---------- Jaringan ----------
        bindNet() {
            if (this._bound) return;
            this._bound = true;
            Net.on('status', () => this.render());
            Net.on('ping', () => this.renderPing());
            Net.on('rooms', rooms => { this.rooms = rooms; if (this.view === 'menu') this.renderRoomList(); });
            Net.on('room', () => {
                this.busy = false;
                this.errorText = '';
                if (this._picker) this._picker.refresh();
                if (!Net.inGame && this.isOpen()) {
                    this.view = 'room';
                    this.render();
                }
            });
            Net.on('error', msg => {
                this.busy = false;
                this.errorText = msg.message || 'Terjadi kesalahan.';
                this.render();
            });
            Net.on('joined', msg => this.pushChat(null, msg.name + ' bergabung'));
            Net.on('left', msg => {
                this.pushChat(null, msg.name + ' keluar');
                if (Net.inGame) toast((msg.name || 'Pemain') + ' keluar dari room', 'warning');
            });
            Net.on('chat', msg => {
                this.pushChat(msg.name, msg.text, msg.id === Net.myId);
                if (Net.inGame) PandoraMultiplayer.showChatBubble(msg.name, msg.text);
            });
            Net.on('closed', msg => this.onRoomClosed(msg.reason));
            Net.on('start', info => PandoraMultiplayer.startMatch(info));
            Net.on('end', () => PandoraMultiplayer.returnToLobby());
        },

        onRoomClosed(reason) {
            const text = reason === 'kicked' ? 'Kamu dikeluarkan dari room oleh host.'
                : reason === 'disconnect' ? 'Koneksi ke server multiplayer terputus.'
                : 'Host meninggalkan room. Room ditutup.';
            const wasInGame = Net.inGame;
            PandoraMultiplayer.leaveMatch();
            this.chatLog = [];
            this.errorText = text;
            this.view = 'menu';
            if (wasInGame) toast(text, 'warning');
            // layar utama (lobby hub) masih tampil: ia sendiri yang memberi tahu & menggambar ulang
            if (!wasInGame && !this.isOpen() && window.PandoraTitleScreen && PandoraTitleScreen.isHubActive && PandoraTitleScreen.isHubActive()) return;
            this.open();
        },

        pushChat(name, text, mine) {
            this.chatLog.push({ name, text, mine: !!mine });
            if (this.chatLog.length > CHAT_KEEP) this.chatLog.shift();
            if (this.view === 'room' && this.isOpen()) {
                if (!this.chatOpen && name && !mine) {
                    this.chatUnread = Math.min(99, this.chatUnread + 1);
                    const badge = this.root && this.root.querySelector('.mp-chat-badge');
                    if (badge) {
                        badge.textContent = String(this.chatUnread);
                        badge.hidden = false;
                    }
                }
                this.renderChat();
            }
        },

        async refreshRooms() {
            try {
                await Net.listRooms();
            } catch (err) {
                this.rooms = [];
                this.errorText = err.message;
                this.render();
            }
        },

        async createRoom() {
            const name = this.readName();
            if (!name) return;
            this.busy = true;
            this.errorText = '';
            this.render();
            const isPublic = !this.privateRoom;
            try {
                const stage = hostStageId();
                await Net.createRoom({ name, char: this.defaultChar(), stage, stageName: stage ? stageLabel(stage) : null, isPublic });
            } catch (err) {
                this.busy = false;
                this.errorText = err.message;
                this.render();
            }
        },

        async joinRoom(code) {
            const name = this.readName();
            if (!name) return;
            code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
            if (code.length < 4) {
                this.errorText = 'Masukkan kode room (5 huruf).';
                this.render();
                return;
            }
            this.busy = true;
            this.errorText = '';
            this.render();
            try {
                await Net.joinRoom(code, { name, char: this.defaultChar() });
            } catch (err) {
                this.busy = false;
                this.errorText = err.message;
                this.render();
            }
        },

        readName() {
            const input = this.root.querySelector('#mp-name');
            const name = (input ? input.value : Net.playerName).trim();
            if (!name) {
                this.errorText = 'Isi nama pemain terlebih dahulu.';
                this.render();
                const again = this.root.querySelector('#mp-name');
                if (again) again.focus();
                return '';
            }
            Net.playerName = name;
            return name;
        },

        defaultChar() {
            const chars = playableCharacters();
            try {
                const chosen = localStorage.getItem('pandora_chosen_char');
                if (chosen && chars.some(c => c.id === chosen)) return chosen;
            } catch (_) {}
            const pref = Net.preferredChar;
            if (pref && chars.some(c => c.id === pref)) return pref;
            const current = window.currentFoxSpeciesKey;
            if (current && chars.some(c => c.id === current)) return current;
            return chars.length ? chars[0].id : 'red';
        },

        pickStage(stageId) {
            const id = stageId || null;
            Net.updateLobby({ stage: id, stageName: id ? stageLabel(id) : null });
        },

        pickCharacter(id) {
            Net.preferredChar = id;
            try { localStorage.setItem('pandora_chosen_char', id); } catch (_) {}
            Net.updateLobby({ char: id, ready: false });
        },

        // ---------- Tampilan ----------
        build() {
            const root = el('div', 'mp-lobby');
            root.id = 'mp-lobby';
            root.addEventListener('keydown', e => {
                e.stopPropagation();
                if (e.key === 'Escape') {
                    if (this.chatOpen) { this.chatOpen = false; this.syncChatDrawer(); return; }
                    if (this.view === 'menu' && !(Net.room)) this.back();
                }
            });
            root.addEventListener('keyup', e => e.stopPropagation());
            const panel = el('div', 'mp-panel');
            root.appendChild(panel);
            document.body.appendChild(root);
            this.root = root;
            this.panel = panel;
        },

        syncChatDrawer() {
            if (!this.root) return;
            const drawer = this.root.querySelector('.mp-chat-drawer');
            const toggle = this.root.querySelector('.mp-chat-toggle');
            const badge = this.root.querySelector('.mp-chat-badge');
            if (drawer) drawer.classList.toggle('open', this.chatOpen);
            if (toggle) toggle.classList.toggle('active', this.chatOpen);
            if (this.chatOpen) {
                this.chatUnread = 0;
                if (badge) badge.hidden = true;
                this.renderChat();
                const inp = drawer && drawer.querySelector('#mp-chat-input');
                if (inp) setTimeout(() => inp.focus(), 40);
            }
        },

        render() {
            if (!this.root) return;
            const active = document.activeElement;
            const focused = active && this.root.contains(active) ? active.id : null;
            const focusedVal = (focused && active && 'value' in active) ? active.value : null;
            // Lepas sementara panggung 3D agar konteks WebGL & model karakter tidak hilang saat DOM disusun ulang
            if (this._stage && this._stage.el && this._stage.el.parentNode) {
                this._stage.el.parentNode.removeChild(this._stage.el);
            }
            const panel = this.panel;
            panel.innerHTML = '';
            panel.className = 'mp-panel mp-view-' + this.view;
            if (this.view === 'room' && Net.room) {
                this.renderRoom(panel);
            } else {
                this.disposeStage();
                this.renderMenu(panel);
            }
            if (focused) {
                const again = this.root.querySelector('#' + focused);
                if (again) {
                    if (focusedVal !== null && focused !== 'mp-chat-input' && again.value !== focusedVal) again.value = focusedVal;
                    again.focus();
                }
            }
        },

        // Indikator koneksi bergaya game: 4 bar sinyal + status singkat + ping
        statusBadge() {
            const online = Net.status === 'online';
            const lvl = online ? signalLevel(Net.rtt) : 0;
            const box = el('div', 'mp-net mp-net-' + Net.status);
            const bars = el('span', 'mp-signal s' + lvl);
            for (let i = 0; i < 4; i++) bars.appendChild(el('i'));
            box.appendChild(bars);
            box.appendChild(el('span', 'mp-net-label', online ? 'Online' : (Net.status === 'connecting' ? 'Menghubungkan' : 'Offline')));
            box.appendChild(el('b', 'mp-ping', online && Net.rtt ? Net.rtt + ' ms' : ''));
            return box;
        },

        renderPing() {
            if (!this.root) return;
            const ping = this.root.querySelector('.mp-ping');
            if (ping) ping.textContent = Net.rtt ? Net.rtt + ' ms' : '';
            const bars = this.root.querySelector('.mp-net .mp-signal');
            if (bars) bars.className = 'mp-signal s' + (Net.status === 'online' ? signalLevel(Net.rtt) : 0);
        },

        keyHint(key, label) {
            const hint = el('span', 'mp-hint');
            hint.append(el('kbd', null, key), el('span', null, label));
            return hint;
        },

        renderMenu(panel) {
            // Header ringkas: tombol kembali di kiri, judul di tengah-kiri, ping & server (Studio) di kanan
            const top = el('header', 'mp-top');
            const backBtn = el('button', 'mp-back');
            backBtn.type = 'button';
            backBtn.append(el('span', 'mp-back-arr', '‹'), el('span', null, 'Kembali'));
            backBtn.addEventListener('click', () => this.back());
            top.appendChild(backBtn);

            const titles = el('div', 'mp-titles');
            titles.appendChild(el('small', null, 'Multiplayer'));
            titles.appendChild(el('h1', null, 'Main Online'));
            top.appendChild(titles);

            const topRight = el('div', 'mp-top-right');
            if (!window.PANDORA_RUNTIME) {
                const server = el('details', 'mp-server');
                server.appendChild(el('summary', null, 'Server'));
                const serverRow = el('div', 'mp-code-row');
                const serverInput = el('input');
                serverInput.id = 'mp-server';
                serverInput.value = Net.serverUrl;
                serverInput.placeholder = Net.defaultServerUrl();
                const apply = el('button', 'mp-btn', 'Pakai');
                apply.type = 'button';
                apply.addEventListener('click', () => {
                    Net.disconnect();
                    Net.serverUrl = serverInput.value;
                    this.errorText = '';
                    this.render();
                    this.refreshRooms();
                });
                serverRow.append(serverInput, apply);
                server.appendChild(serverRow);
                topRight.appendChild(server);
            }
            topRight.appendChild(this.statusBadge());
            top.appendChild(topRight);
            panel.appendChild(top);

            if (this.errorText) panel.appendChild(el('div', 'mp-error', this.errorText));

            const grid = el('div', 'mp-menu-grid');

            // ----- kiri: identitas & aksi ringkas (1 kartu padat, tanpa gulir) -----
            const left = el('div', 'mp-menu-left');

            const nameBox = el('label', 'mp-field');
            nameBox.appendChild(el('span', 'mp-label', 'Nama Pemain'));
            const nameInput = el('input', 'mp-name-input');
            nameInput.id = 'mp-name';
            nameInput.maxLength = 18;
            nameInput.placeholder = 'Ketik namamu';
            nameInput.autocomplete = 'off';
            nameInput.spellcheck = false;
            nameInput.value = Net.playerName;
            nameInput.addEventListener('change', () => { Net.playerName = nameInput.value.trim(); });
            nameBox.appendChild(nameInput);
            left.appendChild(nameBox);

            // Buat Room: satu baris (toggle publik/privat + tombol Buat Room)
            const create = el('div', 'mp-block');
            create.appendChild(el('span', 'mp-label', 'Buat Room'));
            const createRow = el('div', 'mp-create-row');
            const vis = el('button', 'mp-vis' + (this.privateRoom ? ' priv' : ''));
            vis.type = 'button';
            vis.title = 'Ubah visibilitas room';
            vis.textContent = this.privateRoom ? 'Privat' : 'Publik';
            vis.addEventListener('click', () => { this.privateRoom = !this.privateRoom; this.render(); });
            const createBtn = el('button', 'mp-cta', this.busy ? 'Membuat…' : 'Buat Room');
            createBtn.type = 'button';
            createBtn.disabled = this.busy;
            createBtn.addEventListener('click', () => this.createRoom());
            createRow.append(vis, createBtn);
            create.appendChild(createRow);
            left.appendChild(create);

            // Gabung Kode: satu baris (input kode + tombol Gabung)
            const join = el('div', 'mp-block');
            join.appendChild(el('span', 'mp-label', 'Gabung Kode'));
            const codeRow = el('div', 'mp-code-row');
            const codeInput = el('input', 'mp-code-input');
            codeInput.id = 'mp-code';
            codeInput.maxLength = 5;
            codeInput.placeholder = 'KODE';
            codeInput.autocomplete = 'off';
            codeInput.spellcheck = false;
            codeInput.addEventListener('input', () => { codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
            codeInput.addEventListener('keydown', e => { if (e.key === 'Enter') this.joinRoom(codeInput.value); });
            const joinBtn = el('button', 'mp-btn', 'Gabung');
            joinBtn.type = 'button';
            joinBtn.disabled = this.busy;
            joinBtn.addEventListener('click', () => this.joinRoom(codeInput.value));
            codeRow.append(codeInput, joinBtn);
            join.appendChild(codeRow);
            left.appendChild(join);
            grid.appendChild(left);

            // ----- kanan: daftar room publik -----
            const browser = el('section', 'mp-browser');
            const bh = el('div', 'mp-browser-head');
            bh.appendChild(el('h2', null, 'Room Publik'));
            const refresh = el('button', 'mp-link', 'Muat ulang');
            refresh.type = 'button';
            refresh.addEventListener('click', () => this.refreshRooms());
            bh.appendChild(refresh);
            browser.appendChild(bh);
            const cols = el('div', 'mp-browser-cols');
            ['Room', 'Map', 'Pemain', 'Kode'].forEach(t => cols.appendChild(el('span', null, t)));
            browser.appendChild(cols);
            const list = el('div', 'mp-room-list');
            browser.appendChild(list);
            grid.appendChild(browser);
            panel.appendChild(grid);
            this.renderRoomList(list);
        },

        renderRoomList(container) {
            const list = container || (this.root && this.root.querySelector('.mp-room-list'));
            if (!list) return;
            list.innerHTML = '';
            if (Net.status !== 'online') {
                list.appendChild(el('div', 'mp-empty', Net.status === 'connecting' ? 'Menghubungkan ke server…' : 'Server tidak terhubung'));
                return;
            }
            if (!this.rooms.length) {
                list.appendChild(el('div', 'mp-empty', 'Belum ada room publik'));
                return;
            }
            this.rooms.forEach(room => {
                const row = el('button', 'mp-room-row');
                row.appendChild(el('b', null, room.name));
                row.appendChild(el('span', 'mp-room-map', room.stageName || OPEN_MAP_LABEL));
                const full = room.players >= room.max;
                row.appendChild(el('span', 'mp-room-count' + (full ? ' full' : ''), room.players + '/' + room.max));
                row.appendChild(el('code', null, room.code));
                row.disabled = full;
                row.addEventListener('click', () => this.joinRoom(room.code));
                list.appendChild(row);
            });
        },

        // ---------- Layar Room bergaya Lobby Squad PUBG (tanpa gulir, pratinjau 3D semua pemain) ----------
        renderRoom(panel) {
            const room = Net.room;
            const me = Net.me() || {};
            const isHost = Net.isHost();
            const chars = playableCharacters(room.stage);

            // Bila host mengganti map dan karakter pemain sekarang tidak masuk daftar map tersebut, geser otomatis ke karakter valid pertama
            if (!room.started && chars.length && me.char && !chars.some(c => c.id === me.char)) {
                this.pickCharacter(chars[0].id);
            }

            // ===== 1. TOP BAR =====
            const top = el('header', 'mp-top mp-room-top');
            const leave = el('button', 'mp-back');
            leave.type = 'button';
            leave.append(el('span', 'mp-back-arr', '‹'), el('span', null, 'Keluar'));
            leave.addEventListener('click', () => {
                Net.leaveRoom();
                this.chatLog = [];
                this.chatOpen = false;
                this.chatUnread = 0;
                this.view = 'menu';
                this.render();
                this.refreshRooms();
            });
            top.appendChild(leave);

            const roomId = el('div', 'mp-room-id');
            roomId.appendChild(el('h1', null, room.name));
            roomId.appendChild(el('small', null, (room.isPublic ? 'Publik' : 'Privat') + ' · ' + room.players.length + '/' + room.max));
            top.appendChild(roomId);

            const code = el('button', 'mp-room-code');
            code.type = 'button';
            code.title = 'Salin kode room';
            code.append(el('span', null, 'Kode'), el('b', null, room.code));
            code.addEventListener('click', () => {
                if (navigator.clipboard) navigator.clipboard.writeText(room.code).then(() => toast('Kode room disalin: ' + room.code, 'success')).catch(() => {});
            });
            top.appendChild(code);

            const topRight = el('div', 'mp-top-right');

            // Pilihan map ringkas di top bar (host bisa ganti, tamu melihat nama map)
            const mapPill = el('div', 'mp-map-pill');
            mapPill.appendChild(el('span', 'mp-map-pill-lbl', 'Map'));
            // map dipilih host lewat tombol "Pilih Map" di dock (layar Pilih Map)
            mapPill.appendChild(el('b', 'mp-map-pill-val', room.stage ? stageLabel(room.stage, room.stageName) : (window.PANDORA_RUNTIME ? 'Belum dipilih' : OPEN_MAP_LABEL)));
            topRight.appendChild(mapPill);

            // Tombol buka/tutup obrolan (drawer mengambang, tidak memakan tinggi layar)
            const chatToggle = el('button', 'mp-chat-toggle' + (this.chatOpen ? ' active' : ''));
            chatToggle.type = 'button';
            chatToggle.title = 'Obrolan room';
            chatToggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg><span>Chat</span>';
            const badge = el('em', 'mp-chat-badge', String(this.chatUnread || ''));
            badge.hidden = !this.chatUnread || this.chatOpen;
            chatToggle.appendChild(badge);
            chatToggle.addEventListener('click', () => {
                this.chatOpen = !this.chatOpen;
                this.syncChatDrawer();
            });
            topRight.appendChild(chatToggle);

            topRight.appendChild(this.statusBadge());
            top.appendChild(topRight);
            panel.appendChild(top);

            if (this.errorText) panel.appendChild(el('div', 'mp-error', this.errorText));

            // ===== 2. PANGGUNG 3D SQUAD (TENGAH, PENUH) =====
            const stageWrap = el('div', 'mp-squad-stage');
            panel.appendChild(stageWrap);

            // Urutkan: pemain sendiri di posisi pertama, lalu rekan satu room, lalu slot kosong hingga 4
            const ordered = [];
            const myPlayer = room.players.find(p => p.id === Net.myId);
            if (myPlayer) ordered.push(myPlayer);
            room.players.forEach(p => { if (p.id !== Net.myId) ordered.push(p); });

            const cycleMyChar = (dir) => {
                if (room.started || chars.length < 2) return;
                const idx = Math.max(0, chars.findIndex(c => c.id === me.char));
                const next = chars[(idx + dir + chars.length) % chars.length];
                if (next) this.pickCharacter(next.id);
            };

            const slots = ordered.map(p => {
                const isMe = p.id === Net.myId;
                const meta = characterMeta(p.char);
                const hostTag = p.id === room.hostId;
                return {
                    me: isMe,
                    char: p.char,
                    name: p.name + (isMe ? ' (Kamu)' : ''),
                    sub: meta.name || p.char || '-',
                    badge: hostTag ? 'Host' : (p.ready ? 'Siap' : 'Menunggu'),
                    badgeClass: hostTag ? 'host' : (p.ready ? 'ready' : 'wait'),
                    onPrev: (isMe && !room.started && chars.length > 1) ? () => cycleMyChar(-1) : null,
                    onNext: (isMe && !room.started && chars.length > 1) ? () => cycleMyChar(1) : null,
                    onKick: (isHost && !isMe) ? () => Net.kick(p.id) : null
                };
            });
            const minSlots = Math.min(room.max || 4, 4);
            while (slots.length < minSlots) {
                slots.push({ empty: true, name: 'Menunggu pemain' });
            }

            if (window.PandoraCharStage) {
                if (!this._stage) this._stage = PandoraCharStage.create({ draggable: true });
                this._stage.attach(stageWrap);
                this._stage.setSlots(slots);
            } else {
                const fb = el('div', 'mp-squad-fallback');
                slots.forEach(s => {
                    const card = el('div', 'mp-fb-card' + (s.me ? ' me' : '') + (s.empty ? ' empty' : ''));
                    card.appendChild(el('b', null, s.name));
                    if (s.sub) card.appendChild(el('small', null, s.sub));
                    if (s.badge) card.appendChild(el('span', 'mp-state ' + (s.badgeClass || ''), s.badge));
                    fb.appendChild(card);
                });
                stageWrap.appendChild(fb);
            }

            // ===== 3. DRAWER OBROLAN MENGAMBANG =====
            const drawer = el('aside', 'mp-chat-drawer' + (this.chatOpen ? ' open' : ''));
            const dHead = el('div', 'mp-chat-drawer-head');
            dHead.appendChild(el('h2', null, 'Obrolan Room'));
            const dClose = el('button', 'mp-chat-close', '✕');
            dClose.type = 'button';
            dClose.addEventListener('click', () => { this.chatOpen = false; this.syncChatDrawer(); });
            dHead.appendChild(dClose);
            const log = el('div', 'mp-chat-log');
            const chatRow = el('div', 'mp-chat-row');
            const chatInput = el('input');
            chatInput.id = 'mp-chat-input';
            chatInput.maxLength = 160;
            chatInput.placeholder = 'Tulis pesan…';
            const sendChat = () => {
                const text = chatInput.value.trim();
                if (!text) return;
                Net.chat(text);
                chatInput.value = '';
            };
            chatInput.addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); });
            const sendBtn = el('button', 'mp-btn mp-chat-send', 'Kirim');
            sendBtn.type = 'button';
            sendBtn.addEventListener('click', sendChat);
            chatRow.append(chatInput, sendBtn);
            drawer.append(dHead, log, chatRow);
            stageWrap.appendChild(drawer);
            this.renderChat(log);

            // ===== 4. DOCK BAWAH: PILIH KARAKTER + TOMBOL MULAI / SIAP =====
            const dock = el('footer', 'mp-room-dock');

            const strip = el('div', 'mp-char-strip');
            if (chars.length > 1) {
                chars.forEach(c => {
                    const btn = el('button', 'mp-char-pill' + (c.id === me.char ? ' selected' : ''));
                    btn.type = 'button';
                    btn.append(el('i', null, monogram(c)), el('span', null, c.name || c.id));
                    btn.disabled = room.started;
                    btn.addEventListener('click', () => this.pickCharacter(c.id));
                    strip.appendChild(btn);
                });
            } else if (chars.length === 1) {
                const only = chars[0];
                const badgeChar = el('div', 'mp-char-pill selected static');
                badgeChar.append(el('i', null, monogram(only)), el('span', null, only.name || only.id));
                strip.appendChild(badgeChar);
            }
            dock.appendChild(strip);

            const action = el('div', 'mp-dock-action');
            if (isHost) {
                const others = room.players.filter(p => p.id !== room.hostId);
                const waiting = others.filter(p => !p.ready).length;
                action.appendChild(el('span', 'mp-bar-note', others.length === 0 ? 'Bisa mulai sendiri' : (waiting ? waiting + ' belum ready' : 'Semua ready')));
                // Pemilihan map dilakukan di sini: tombol membuka layar Pilih Map, lalu Mulai dari sana
                const start = el('button', 'mp-cta', 'Pilih Map');
                start.type = 'button';
                start.disabled = room.started;
                start.addEventListener('click', () => this.openMapPicker());
                action.appendChild(start);
            } else {
                action.appendChild(el('span', 'mp-bar-note', me.ready ? 'Menunggu host…' : 'Siapkan karaktermu'));
                const ready = el('button', me.ready ? 'mp-cta ghost' : 'mp-cta', me.ready ? 'Batal Ready' : 'Ready');
                ready.type = 'button';
                ready.addEventListener('click', () => Net.updateLobby({ ready: !me.ready }));
                action.appendChild(ready);
            }
            dock.appendChild(action);
            panel.appendChild(dock);
        },

        // Layar Pilih Map untuk host di room (pilihan langsung dikirim ke pemain lain, Mulai saat semua ready)
        openMapPicker() {
            const room = Net.room;
            if (!room || !Net.isHost()) return;
            const maps = this.mapList.slice();
            if (!maps.length) { Net.startGame(room.stage); return; }
            if (!window.PandoraMapPicker) { Net.startGame(room.stage || maps[0].id); return; }
            if (this._stage && this._stage.pause) this._stage.pause();
            const picker = PandoraMapPicker.open({
                maps,
                selected: room.stage || hostStageId() || maps[0].id,
                kicker: 'Host · ' + room.players.length + ' pemain',
                title: 'Pilih Map',
                confirmLabel: 'Mulai Bersama',
                onPick: (id) => { if (Net.room && Net.room.stage !== id) this.pickStage(id); },
                canStart: () => {
                    const r = Net.room;
                    if (!r) return { ok: false };
                    const waiting = r.players.filter(p => p.id !== r.hostId && !p.ready).length;
                    return waiting ? { ok: false, note: waiting + ' pemain belum ready', label: 'Menunggu Ready' } : { ok: true, note: r.players.length > 1 ? 'Semua pemain ready' : 'Main sendiri di room', label: 'Mulai Bersama' };
                },
                onStart: (id) => {
                    this._picker = null;
                    if (Net.room && Net.room.stage !== id) this.pickStage(id);
                    Net.startGame(id);
                },
                onClose: () => { this._picker = null; if (this._stage && this._stage.resume) this._stage.resume(); }
            });
            this._picker = picker;
        },

        renderChat(container) {
            const log = container || (this.root && this.root.querySelector('.mp-chat-log'));
            if (!log) return;
            log.innerHTML = '';
            if (!this.chatLog.length) log.appendChild(el('div', 'mp-empty', 'Belum ada pesan'));
            this.chatLog.forEach(line => {
                const row = el('div', 'mp-chat-line' + (line.name ? '' : ' system') + (line.mine ? ' mine' : ''));
                if (line.name) row.appendChild(el('b', null, line.name + ': '));
                row.appendChild(el('span', null, line.text));
                log.appendChild(row);
            });
            log.scrollTop = log.scrollHeight;
        }
    };

    // =========================================================
    // ALUR PERMAINAN ONLINE
    // =========================================================
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

    const PandoraMultiplayer = {
        starting: false,
        _chatHud: null,
        _hudBound: false,

        // Karakter pilihan di lobby menimpa karakter bawaan stage (dibaca startPlayMode)
        characterOverride() {
            if (!Net.inGame) return null;
            const me = Net.me();
            return me ? me.char : (Net.myCharacter || null);
        },

        async loadCharacters(ids) {
            const Session = window.PandoraGameSession;
            for (const id of ids) {
                if (Session && Session.loadCharacterAssets) await Session.loadCharacterAssets(id);
            }
        },

        async startMatch(info) {
            if (this.starting) return;
            this.starting = true;
            const Session = window.PandoraGameSession;
            const me = (info.players || []).find(p => p.id === Net.myId) || Net.me() || {};
            Net.inGame = true;
            Net.myCharacter = me.char || 'red';
            if (window.PandoraFishing && PandoraFishing.resetProgress) PandoraFishing.resetProgress(); // koleksi & tas ikan kosong tiap mulai game
            PandoraLobby.playedOnce = true;
            PandoraLobby.close();
            const title = document.getElementById('game-title-screen');
            if (title) {
                if (typeof title._hubDispose === 'function') title._hubDispose();
                title.remove();
            }
            if (window.PandoraMapPicker && PandoraMapPicker.current && PandoraMapPicker.current()) PandoraMapPicker.current().close(true);
            if (typeof enterMobileGameView === 'function') { try { enterMobileGameView(); } catch (e) {} }

            let cover = document.getElementById('game-cover');
            if (!cover) {
                cover = document.createElement('div');
                cover.id = 'game-cover';
                cover.className = 'demo-cover';
                document.body.appendChild(cover);
            }
            cover.classList.remove('hide');
            const loading = Session.showLoadingView(cover);
            window.PandoraGamePaused = true;
            window.PandoraRenderHold = true;
            let ok = false;
            try {
                loading.phase(Session.LOAD_TEXT.character, 40);
                const ids = Array.from(new Set((info.players || []).map(p => p.char).concat([Net.myCharacter])));
                await this.loadCharacters(ids);
                loading.reach(40);

                loading.phase(Session.LOAD_TEXT.world, 60);
                if (window.PANDORA_RUNTIME) {
                    // Stage awal sudah disiapkan di balik menu judul; pemain dibangkitkan ulang dengan karakter pilihan
                    const rt = window.PandoraRuntime;
                    if (rt && rt.stagePrepared) await rt.stagePrepared;
                    const target = info.stage || (rt && rt.project && rt.project.startStageId);
                    if (target && window.currentStageId !== target) await PandoraStageFlow.enterStage(target);
                    else PandoraStageFlow.respawnInPlace();
                } else {
                    if (typeof isPlayMode !== 'undefined' && isPlayMode) {
                        PandoraStageFlow.isTransitioning = true;
                        stopPlayMode();
                        PandoraStageFlow.isTransitioning = false;
                    }
                    if (window.itemBoxManagerInstance && itemBoxManagerInstance.collectedKeys) itemBoxManagerInstance.collectedKeys.clear();
                    const mine = (typeof currentActiveMapId !== 'undefined') ? currentActiveMapId : null;
                    if (info.stage && info.stage !== mine) {
                        PandoraStageFlow.rememberStudioStage();
                        const entered = await PandoraStageFlow.enterStage(info.stage);
                        if (!entered) {
                            toast('Map host (' + info.stage + ') tidak ada di Studio ini, memakai map yang sedang dibuka.', 'warning');
                            startPlayMode();
                        }
                    } else {
                        // Paket posisi membawa stage pengirim: semua pemain harus memakai id yang sama
                        window.currentStageId = info.stage || mine || null;
                        startPlayMode();
                    }
                    Session.isDemo = true;
                    if (Session.applyGameTheme) Session.applyGameTheme(true);
                }
                loading.reach(60);

                loading.phase(Session.LOAD_TEXT.spawn, 98);
                await PandoraStageFlow.prepareStage(progress => loading.reach(60 + progress * 38));
                ok = true;
            } catch (err) {
                console.error('[Multiplayer] Gagal memulai permainan online:', err);
                toast('Gagal memulai permainan online: ' + err.message, 'error');
            } finally {
                window.PandoraGamePaused = false;
                window.PandoraRenderHold = false;
                this.starting = false;
            }

            if (!ok) {
                loading.dispose();
                cover.remove();
                this.leaveMatch();
                Net.leaveRoom();
                PandoraLobby.open();
                return;
            }
            loading.finish();
            await wait(200);
            Session.revealCover(cover);
            if (window.PANDORA_RUNTIME) Session.beginRuntime();
            else {
                Session.token++;
                Session.startDeathWatch();
                Session.bindPauseButton();
            }
            if (window.PandoraRemotePlayers) PandoraRemotePlayers.start();
            this.showHud();
            toast('Permainan online dimulai · Room ' + (Net.room ? Net.room.code : ''), 'success');
        },

        // Host menekan "Kembali ke Lobby": semua pemain kembali ke ruang tunggu tanpa memutus room
        returnToLobby() {
            if (!Net.inGame) return;
            this.endLocalGame();
            PandoraLobby.view = 'room';
            PandoraLobby.open();
        },

        // Room selesai bagi pemain ini (keluar, ditendang, host pergi, putus)
        leaveMatch() {
            if (!Net.inGame) return;
            this.endLocalGame();
        },

        // Studio: Play Demo dihentikan dari luar (tombol Stop Demo) saat bermain online.
        // Dipanggil dari dalam stopPlayMode, jadi tidak boleh memanggil exitDemo lagi.
        onDemoStopped() {
            if (!Net.inGame) return;
            Net.inGame = false;
            if (Net.room) Net.leaveRoom();
            if (window.PandoraRemotePlayers) PandoraRemotePlayers.stop();
            if (window.PandoraSFX && PandoraSFX.silence) PandoraSFX.silence(0.15);
            this.hideHud();
        },

        endLocalGame() {
            Net.inGame = false;
            if (window.PandoraRemotePlayers) PandoraRemotePlayers.stop();
            if (window.PandoraSFX && PandoraSFX.silence) PandoraSFX.silence(0.15);
            this.hideHud();
            if (typeof SettingsPanel !== 'undefined' && SettingsPanel.isOpen) {
                SettingsPanel.onClose = null;
                SettingsPanel.close();
            }
            if (window.PANDORA_RUNTIME) {
                // Build tidak punya mode editor: dunia dibekukan di balik lobby sampai permainan berikutnya
                window.PandoraGamePaused = true;
                if (window.PandoraGameSession) PandoraGameSession.stopDeathWatch();
            } else if (window.PandoraGameSession) {
                PandoraGameSession.exitDemo();
            }
        },

        // Pilihan menu jeda selama bermain online
        pauseActions() {
            const actions = [];
            if (Net.isHost()) actions.push({ label: 'Kembali ke Lobby', run: () => Net.endGame() });
            actions.push({
                label: 'Keluar Room', run: () => {
                    Net.leaveRoom();
                    this.leaveMatch();
                    PandoraLobby.chatLog = [];
                    PandoraLobby.view = 'menu';
                    PandoraLobby.open();
                }
            });
            actions.push({ label: 'Lanjutkan', primary: true, run: () => SettingsPanel.close() });
            return actions;
        },

        // ---------- HUD dalam permainan: party frame (kiri atas) + chat (kiri bawah, Enter) ----------
        showHud() {
            if (!this._chatHud) {
                const hud = el('div', 'mp-hud');
                hud.id = 'mp-hud';
                const roster = el('div', 'mp-party');
                const chat = el('div', 'mp-hchat');
                const feed = el('div', 'mp-hchat-feed');
                const input = el('input', 'mp-hchat-input');
                input.maxLength = 160;
                input.placeholder = 'Ketik pesan…';
                input.addEventListener('keydown', e => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                        const text = input.value.trim();
                        if (text) Net.chat(text);
                        input.value = '';
                        input.blur();
                    } else if (e.key === 'Escape') {
                        input.value = '';
                        input.blur();
                    }
                });
                input.addEventListener('keyup', e => e.stopPropagation());
                input.addEventListener('blur', () => hud.classList.remove('typing'));
                const inputRow = el('label', 'mp-hchat-row');
                inputRow.append(el('kbd', null, 'Enter'), input);
                chat.append(feed, inputRow);
                hud.append(roster, chat);
                document.body.appendChild(hud);
                this._chatHud = { hud, roster, feed, input, members: new Map() };
                Net.on('room', () => this.renderRoster());
                Net.on('ping', () => this.updateParty());
            }
            if (!this._hudBound) {
                this._hudBound = true;
                window.addEventListener('keydown', e => {
                    if (!Net.inGame || e.key !== 'Enter' || !this._chatHud) return;
                    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
                    if (typeof SettingsPanel !== 'undefined' && SettingsPanel.isOpen) return;
                    e.preventDefault();
                    // Lepas tombol gerak supaya karakter tidak terus berlari saat mengetik
                    if (typeof keys !== 'undefined') Object.keys(keys).forEach(k => { if (typeof keys[k] === 'boolean') keys[k] = false; });
                    this._chatHud.hud.classList.add('typing');
                    this._chatHud.input.focus();
                }, true);
            }
            this._chatHud.hud.classList.add('visible');
            this._chatHud.feed.innerHTML = '';
            this.renderRoster();
            clearInterval(this._partyTimer);
            this._partyTimer = setInterval(() => this.updateParty(), 200);
        },

        hideHud() {
            clearInterval(this._partyTimer);
            this._partyTimer = null;
            if (this._chatHud) this._chatHud.hud.classList.remove('visible', 'typing');
        },

        // Kekuatan sinyal dari ping: 4 bar seperti di game online, angka ms kecil di sampingnya
        signalLevel(rtt) {
            if (!rtt) return 0;
            return rtt < 80 ? 4 : rtt < 150 ? 3 : rtt < 260 ? 2 : 1;
        },

        renderRoster() {
            if (!this._chatHud || !Net.room) return;
            const H = this._chatHud;
            const party = H.roster;
            party.innerHTML = '';
            H.members.clear();

            const head = el('div', 'mp-party-head');
            const signal = el('span', 'mp-signal');
            for (let i = 0; i < 4; i++) signal.appendChild(el('i'));
            const code = el('b', 'mp-party-code', Net.room.code);
            const ms = el('span', 'mp-party-ms', '');
            head.append(signal, code, ms);
            party.appendChild(head);
            H.signal = signal;
            H.ms = ms;

            // Bar diri sendiri sudah ada di kiri bawah: party frame hanya berisi rekan
            const others = Net.room.players.filter(p => p.id !== Net.myId);
            party.classList.toggle('solo', others.length === 0);
            if (!others.length) party.appendChild(el('div', 'mp-party-empty', 'Menunggu rekan…'));
            others.forEach(p => {
                const row = el('div', 'mp-member' + (p.id === Net.room.hostId ? ' host' : ''));
                const body = el('div', 'mp-member-body');
                const name = el('div', 'mp-member-name');
                name.appendChild(el('span', null, p.name));
                const tag = el('em', 'mp-member-tag', '');
                name.appendChild(tag);
                const bar = el('div', 'mp-member-hp');
                const lag = el('i', 'lag');
                const fill = el('i', 'fill');
                bar.append(lag, fill);
                body.append(name, bar);
                row.append(body);
                party.appendChild(row);
                H.members.set(p.id, { row, fill, lag, tag, hp: -1 });
            });
            this.updateParty();
        },

        // Diperbarui ~5x/detik dari data pemain lain (HP, gugur, memancing, terputus) tanpa membangun ulang DOM
        updateParty() {
            const H = this._chatHud;
            if (!H || !Net.room) return;
            const lvl = Net.status === 'online' ? this.signalLevel(Net.rtt) : 0;
            if (H.signal) {
                H.signal.className = 'mp-signal s' + lvl;
                H.ms.textContent = Net.rtt ? Net.rtt + 'ms' : '';
            }
            const RP = window.PandoraRemotePlayers;
            const now = performance.now();
            H.members.forEach((m, id) => {
                const remote = RP && RP.players ? RP.players.get(id) : null;
                const hp = remote ? Math.max(0, Math.min(1, remote.hp)) : 1;
                const dead = !!(remote && remote.dead);
                const lost = !remote || now - remote.lastHeard > 6000;
                const fishing = !!(remote && remote.fishing && remote.fishing.data);
                if (m.hp !== hp) {
                    m.fill.style.width = (hp * 100).toFixed(1) + '%';
                    m.lag.style.width = (hp * 100).toFixed(1) + '%';
                    m.hp = hp;
                }
                m.row.classList.toggle('low', hp > 0 && hp <= 0.3);
                m.row.classList.toggle('dead', dead);
                m.row.classList.toggle('lost', lost && !dead);
                const tag = dead ? 'Gugur' : lost ? 'Terputus' : fishing ? 'Memancing' : '';
                if (m.tag.textContent !== tag) m.tag.textContent = tag;
            });
        },

        showChatBubble(name, text) {
            if (!this._chatHud) return;
            const line = el('div', 'mp-hchat-line');
            line.appendChild(el('b', null, name + ': '));
            line.appendChild(el('span', null, text));
            this._chatHud.feed.appendChild(line);
            while (this._chatHud.feed.children.length > 5) this._chatHud.feed.firstChild.remove();
            setTimeout(() => line.classList.add('fade'), 9000);
            setTimeout(() => line.remove(), 10000);
        }
    };

    window.PandoraLobby = PandoraLobby;
    window.PandoraMultiplayer = PandoraMultiplayer;

    // Tombol "Online" di toolbar Studio
    const btnOnline = document.getElementById('btn-open-multiplayer');
    if (btnOnline) {
        btnOnline.addEventListener('click', () => {
            if (typeof isPlayMode !== 'undefined' && isPlayMode && !Net.inGame) {
                toast('Hentikan Play Demo terlebih dahulu untuk bermain online.', 'warning');
                return;
            }
            PandoraLobby.open();
        });
    }

    // Menutup tab: beri tahu server supaya room segera diperbarui
    window.addEventListener('beforeunload', () => { if (Net.room) Net.leaveRoom(); });
})();
