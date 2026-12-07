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

    function playableCharacters() {
        const reg = window.PandoraHeroRegistry;
        const list = reg && Array.isArray(reg.characters) ? reg.characters : [];
        return list.filter(c => c && c.id && !/^enemy/i.test(c.id) && !/^enemy/i.test(c.folder || ''));
    }

    function characterMeta(id) {
        return playableCharacters().find(c => c.id === id) || { id, name: id, badge: '⚔️' };
    }

    // Stage yang dimainkan bersama: Studio memakai map yang sedang dibuka host, build memakai stage awal project
    function hostStageId() {
        if (window.PANDORA_RUNTIME) {
            const rt = window.PandoraRuntime;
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
            const stages = rt && rt.project && Array.isArray(rt.project.stages) ? rt.project.stages : [];
            return stages.map(st => ({ id: st.id, name: st.name || st.id }));
        }
        if (typeof MapStorageAPI === 'undefined') return [];
        const maps = await MapStorageAPI.fetchMapsList();
        return (maps || []).filter(m => m && m.id).map(m => ({ id: m.id, name: m.name || m.id }));
    }

    const PandoraLobby = {
        root: null,
        view: 'menu',
        chatLog: [],
        rooms: [],
        busy: false,
        errorText: '',
        playedOnce: false,
        mapList: [],
        _bound: false,

        // ---------- Buka / tutup ----------
        open() {
            this.bindNet();
            if (!this.root) this.build();
            this.root.classList.add('open');
            document.body.classList.add('mp-lobby-open');
            this.view = Net.room ? 'room' : 'menu';
            this.render();
            fetchMapList().then(list => { this.mapList = list; this.render(); }).catch(() => {});
            if (this.view === 'menu') this.refreshRooms();
            // Daftar karakter bisa berubah setelah registry selesai sinkron
            if (window.PandoraHeroRegistry && PandoraHeroRegistry.sync) {
                PandoraHeroRegistry.sync().then(() => this.render()).catch(() => {});
            }
        },

        close() {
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
            this.open();
        },

        pushChat(name, text, mine) {
            this.chatLog.push({ name, text, mine: !!mine });
            if (this.chatLog.length > CHAT_KEEP) this.chatLog.shift();
            if (this.view === 'room' && this.isOpen()) this.renderChat();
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
            const isPublic = !(this.root.querySelector('#mp-private') || {}).checked;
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
            Net.updateLobby({ char: id, ready: false });
        },

        // ---------- Tampilan ----------
        build() {
            const root = el('div', 'mp-lobby');
            root.id = 'mp-lobby';
            root.addEventListener('keydown', e => e.stopPropagation());
            root.addEventListener('keyup', e => e.stopPropagation());
            if (window.PandoraGameSession && PandoraGameSession.addFallingLeaves) PandoraGameSession.addFallingLeaves(root);
            const panel = el('div', 'mp-panel');
            root.appendChild(panel);
            document.body.appendChild(root);
            this.root = root;
            this.panel = panel;
        },

        render() {
            if (!this.root) return;
            const focused = document.activeElement && this.root.contains(document.activeElement) ? document.activeElement.id : null;
            const panel = this.panel;
            panel.innerHTML = '';
            panel.className = 'mp-panel mp-view-' + this.view;
            if (this.view === 'room' && Net.room) this.renderRoom(panel);
            else this.renderMenu(panel);
            if (focused) {
                const again = this.root.querySelector('#' + focused);
                if (again) again.focus();
            }
        },

        statusBadge() {
            const badge = el('div', 'mp-status mp-status-' + Net.status);
            badge.appendChild(el('i'));
            const label = Net.status === 'online' ? 'Terhubung' : (Net.status === 'connecting' ? 'Menghubungkan…' : 'Belum terhubung');
            badge.appendChild(el('span', null, label));
            const ping = el('b', 'mp-ping', Net.status === 'online' && Net.rtt ? Net.rtt + ' ms' : '');
            badge.appendChild(ping);
            return badge;
        },

        renderPing() {
            if (!this.root) return;
            const ping = this.root.querySelector('.mp-ping');
            if (ping) ping.textContent = Net.rtt ? Net.rtt + ' ms' : '';
        },

        renderMenu(panel) {
            const head = el('div', 'mp-head');
            head.append(el('h1', null, 'Main Online'), this.statusBadge());
            panel.appendChild(head);

            const nameRow = el('label', 'mp-field');
            nameRow.appendChild(el('span', null, 'Nama pemain'));
            const nameInput = el('input');
            nameInput.id = 'mp-name';
            nameInput.maxLength = 18;
            nameInput.placeholder = 'Nama kamu';
            nameInput.value = Net.playerName;
            nameInput.addEventListener('change', () => { Net.playerName = nameInput.value.trim(); });
            nameRow.appendChild(nameInput);
            panel.appendChild(nameRow);

            const cols = el('div', 'mp-cols');

            // Host
            const host = el('section', 'mp-card');
            host.appendChild(el('h2', null, 'Jadi Host'));
            host.appendChild(el('p', 'mp-muted', 'Buat room baru. Kamu menentukan kapan permainan dimulai, teman bergabung lewat kode room.'));
            if (!window.PANDORA_RUNTIME) {
                host.appendChild(el('p', 'mp-note', 'Stage awal: ' + stageLabel(hostStageId()) + ' (bisa diganti di room)'));
            }
            const priv = el('label', 'mp-check');
            const privInput = el('input');
            privInput.type = 'checkbox';
            privInput.id = 'mp-private';
            priv.append(privInput, el('span', null, 'Room privat (tidak tampil di daftar)'));
            host.appendChild(priv);
            const createBtn = el('button', 'mp-btn mp-primary', this.busy ? 'Membuat…' : 'Buat Room');
            createBtn.disabled = this.busy;
            createBtn.addEventListener('click', () => this.createRoom());
            host.appendChild(createBtn);
            cols.appendChild(host);

            // Join
            const join = el('section', 'mp-card');
            join.appendChild(el('h2', null, 'Gabung Room'));
            const codeRow = el('div', 'mp-code-row');
            const codeInput = el('input', 'mp-code-input');
            codeInput.id = 'mp-code';
            codeInput.maxLength = 5;
            codeInput.placeholder = 'KODE';
            codeInput.autocomplete = 'off';
            codeInput.spellcheck = false;
            codeInput.addEventListener('input', () => { codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
            codeInput.addEventListener('keydown', e => { if (e.key === 'Enter') this.joinRoom(codeInput.value); });
            const joinBtn = el('button', 'mp-btn mp-primary', 'Gabung');
            joinBtn.disabled = this.busy;
            joinBtn.addEventListener('click', () => this.joinRoom(codeInput.value));
            codeRow.append(codeInput, joinBtn);
            join.appendChild(codeRow);

            const listHead = el('div', 'mp-list-head');
            listHead.appendChild(el('span', null, 'Room publik'));
            const refresh = el('button', 'mp-link', 'Muat ulang');
            refresh.addEventListener('click', () => this.refreshRooms());
            listHead.appendChild(refresh);
            join.appendChild(listHead);
            const list = el('div', 'mp-room-list');
            join.appendChild(list);
            cols.appendChild(join);
            panel.appendChild(cols);
            this.renderRoomList(list);

            if (this.errorText) panel.appendChild(el('div', 'mp-error', this.errorText));

            // Server
            const server = el('details', 'mp-server');
            server.appendChild(el('summary', null, 'Server: ' + Net.serverUrl));
            const serverRow = el('div', 'mp-code-row');
            const serverInput = el('input');
            serverInput.id = 'mp-server';
            serverInput.value = Net.serverUrl;
            serverInput.placeholder = Net.defaultServerUrl();
            const apply = el('button', 'mp-btn', 'Pakai');
            apply.addEventListener('click', () => {
                Net.disconnect();
                Net.serverUrl = serverInput.value;
                this.errorText = '';
                this.render();
                this.refreshRooms();
            });
            serverRow.append(serverInput, apply);
            server.appendChild(serverRow);
            server.appendChild(el('p', 'mp-muted', 'Jalankan relay dengan: node runtime/multiplayer/server.js (port 8787). Di VPS, relay tersedia di /mp.'));
            panel.appendChild(server);

            const foot = el('div', 'mp-foot');
            const backBtn = el('button', 'mp-btn', 'Kembali');
            backBtn.addEventListener('click', () => this.back());
            foot.appendChild(backBtn);
            panel.appendChild(foot);
        },

        renderRoomList(container) {
            const list = container || (this.root && this.root.querySelector('.mp-room-list'));
            if (!list) return;
            list.innerHTML = '';
            if (Net.status !== 'online') {
                list.appendChild(el('div', 'mp-empty', Net.status === 'connecting' ? 'Menghubungkan ke server…' : 'Server belum terhubung.'));
                return;
            }
            if (!this.rooms.length) {
                list.appendChild(el('div', 'mp-empty', 'Belum ada room publik. Buat room atau masukkan kode.'));
                return;
            }
            this.rooms.forEach(room => {
                const row = el('button', 'mp-room-row');
                const label = el('div', 'mp-room-row-name');
                label.appendChild(el('b', null, room.name));
                label.appendChild(el('small', null, room.stageName || OPEN_MAP_LABEL));
                row.appendChild(label);
                row.appendChild(el('span', null, room.players + '/' + room.max));
                row.appendChild(el('code', null, room.code));
                row.addEventListener('click', () => this.joinRoom(room.code));
                list.appendChild(row);
            });
        },

        renderRoom(panel) {
            const room = Net.room;
            const me = Net.me() || {};
            const isHost = Net.isHost();

            const head = el('div', 'mp-head');
            const title = el('div', 'mp-room-title');
            title.appendChild(el('h1', null, room.name));
            title.appendChild(el('p', 'mp-muted', (room.isPublic ? 'Room publik' : 'Room privat') + ' · ' + room.players.length + '/' + room.max + ' pemain · Map: ' + stageLabel(room.stage, room.stageName)));
            head.appendChild(title);
            const code = el('button', 'mp-room-code');
            code.title = 'Salin kode room';
            code.appendChild(el('span', null, 'KODE ROOM'));
            code.appendChild(el('b', null, room.code));
            code.addEventListener('click', () => {
                if (navigator.clipboard) navigator.clipboard.writeText(room.code).then(() => toast('Kode room disalin: ' + room.code, 'success')).catch(() => {});
            });
            head.appendChild(code);
            head.appendChild(this.statusBadge());
            panel.appendChild(head);

            const body = el('div', 'mp-room-body');
            const left = el('div', 'mp-left');
            left.appendChild(this.renderMapCard(room, isHost));

            // Pilih karakter
            const charCard = el('section', 'mp-card mp-chars');
            charCard.appendChild(el('h2', null, 'Pilih Karakter'));
            const grid = el('div', 'mp-char-grid');
            const chars = playableCharacters();
            chars.forEach(c => {
                const btn = el('button', 'mp-char' + (c.id === me.char ? ' selected' : ''));
                btn.appendChild(el('span', 'mp-char-badge', c.badge || '⚔️'));
                btn.appendChild(el('b', null, c.name || c.id));
                const takenBy = room.players.filter(p => p.id !== Net.myId && p.char === c.id).map(p => p.name);
                if (takenBy.length) btn.appendChild(el('small', null, 'Dipakai ' + takenBy.join(', ')));
                btn.disabled = room.started;
                btn.addEventListener('click', () => this.pickCharacter(c.id));
                grid.appendChild(btn);
            });
            if (!chars.length) grid.appendChild(el('div', 'mp-empty', 'Belum ada karakter yang bisa dimainkan.'));
            charCard.appendChild(grid);
            const selected = characterMeta(me.char);
            charCard.appendChild(el('div', 'mp-char-picked', 'Karakter kamu: ' + (selected.badge || '') + ' ' + (selected.name || me.char || '-')));
            left.appendChild(charCard);
            body.appendChild(left);

            // Pemain + chat
            const side = el('div', 'mp-side');
            const playersCard = el('section', 'mp-card');
            playersCard.appendChild(el('h2', null, 'Pemain'));
            const list = el('div', 'mp-players');
            room.players.forEach(p => {
                const row = el('div', 'mp-player' + (p.id === Net.myId ? ' me' : ''));
                const meta = characterMeta(p.char);
                row.appendChild(el('span', 'mp-player-badge', meta.badge || '⚔️'));
                const info = el('div', 'mp-player-info');
                info.appendChild(el('b', null, p.name + (p.id === Net.myId ? ' (kamu)' : '')));
                info.appendChild(el('small', null, meta.name || p.char));
                row.appendChild(info);
                const hostTag = p.id === room.hostId;
                const state = el('span', 'mp-tag ' + (hostTag ? 'host' : (p.ready ? 'ready' : 'wait')), hostTag ? 'Host' : (p.ready ? 'Siap' : 'Menunggu'));
                row.appendChild(state);
                if (isHost && p.id !== Net.myId) {
                    const kick = el('button', 'mp-kick', '×');
                    kick.title = 'Keluarkan ' + p.name;
                    kick.addEventListener('click', () => Net.kick(p.id));
                    row.appendChild(kick);
                }
                list.appendChild(row);
            });
            for (let i = room.players.length; i < Math.min(room.max, 4); i++) {
                list.appendChild(el('div', 'mp-player empty', 'Slot kosong'));
            }
            playersCard.appendChild(list);
            side.appendChild(playersCard);

            const chatCard = el('section', 'mp-card mp-chat');
            const log = el('div', 'mp-chat-log');
            chatCard.appendChild(log);
            const chatRow = el('div', 'mp-code-row');
            const chatInput = el('input');
            chatInput.id = 'mp-chat-input';
            chatInput.maxLength = 160;
            chatInput.placeholder = 'Ketik pesan…';
            const sendChat = () => {
                const text = chatInput.value.trim();
                if (!text) return;
                Net.chat(text);
                chatInput.value = '';
            };
            chatInput.addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); });
            const sendBtn = el('button', 'mp-btn', 'Kirim');
            sendBtn.addEventListener('click', sendChat);
            chatRow.append(chatInput, sendBtn);
            chatCard.appendChild(chatRow);
            side.appendChild(chatCard);
            body.appendChild(side);
            panel.appendChild(body);
            this.renderChat(log);

            if (this.errorText) panel.appendChild(el('div', 'mp-error', this.errorText));

            const foot = el('div', 'mp-foot');
            const leave = el('button', 'mp-btn', 'Keluar Room');
            leave.addEventListener('click', () => {
                Net.leaveRoom();
                this.chatLog = [];
                this.view = 'menu';
                this.render();
                this.refreshRooms();
            });
            foot.appendChild(leave);
            const spacer = el('div', 'mp-spacer');
            foot.appendChild(spacer);
            if (isHost) {
                const others = room.players.filter(p => p.id !== room.hostId);
                const waiting = others.filter(p => !p.ready).length;
                foot.appendChild(el('span', 'mp-muted', others.length === 0 ? 'Menunggu pemain lain… (bisa mulai sendiri)' : (waiting ? waiting + ' pemain belum siap' : 'Semua pemain siap')));
                const start = el('button', 'mp-btn mp-primary', 'Mulai Permainan');
                start.disabled = waiting > 0 || room.started;
                start.addEventListener('click', () => Net.startGame(room.stage));
                foot.appendChild(start);
            } else {
                foot.appendChild(el('span', 'mp-muted', me.ready ? 'Menunggu host memulai…' : 'Pilih karakter lalu tekan Siap'));
                const ready = el('button', 'mp-btn ' + (me.ready ? '' : 'mp-primary'), me.ready ? 'Batal Siap' : 'Siap');
                ready.addEventListener('click', () => Net.updateLobby({ ready: !me.ready }));
                foot.appendChild(ready);
            }
            panel.appendChild(foot);
        },

        // Kartu map: preview top-down + info. Host memilih map, joiner melihat pilihan host.
        renderMapCard(room, isHost) {
            const card = el('section', 'mp-card mp-map');
            const frame = el('div', 'mp-map-frame');
            const info = el('div', 'mp-map-info');
            card.append(frame, info);

            info.appendChild(el('h2', null, 'Map'));
            if (isHost) {
                const select = el('select', 'mp-map-select');
                select.id = 'mp-map-select';
                select.disabled = room.started;
                if (!window.PANDORA_RUNTIME) {
                    const open = el('option', null, OPEN_MAP_LABEL);
                    open.value = '';
                    select.appendChild(open);
                }
                const list = this.mapList.slice();
                if (room.stage && !list.some(m => m.id === room.stage)) list.unshift({ id: room.stage, name: stageLabel(room.stage, room.stageName) });
                list.forEach(m => {
                    const opt = el('option', null, m.name);
                    opt.value = m.id;
                    select.appendChild(opt);
                });
                select.value = room.stage || '';
                select.addEventListener('change', () => this.pickStage(select.value));
                info.appendChild(select);
            } else {
                info.appendChild(el('div', 'mp-map-name', stageLabel(room.stage, room.stageName)));
                info.appendChild(el('p', 'mp-muted', 'Dipilih oleh host'));
            }

            if (!room.stage) {
                frame.appendChild(el('div', 'mp-map-empty', 'Tiap pemain memakai map yang sedang dibuka di Studio-nya'));
                return card;
            }
            const preview = window.PandoraMapPreview;
            const ready = preview ? preview.peek(room.stage) : null;
            if (ready === undefined) {
                frame.appendChild(el('div', 'mp-map-empty loading', 'Menggambar preview…'));
                const stageId = room.stage;
                preview.get(stageId).then(() => {
                    if (Net.room && Net.room.stage === stageId && this.view === 'room' && this.isOpen()) this.render();
                });
                return card;
            }
            if (!ready) {
                frame.appendChild(el('div', 'mp-map-empty', 'Preview tidak tersedia: map ini tidak ada di perangkatmu'));
                return card;
            }
            const img = el('img');
            img.src = ready.url;
            img.alt = 'Preview ' + ready.stats.name;
            frame.appendChild(img);

            const st = ready.stats;
            const facts = el('div', 'mp-map-facts');
            const fact = (label, value) => {
                const row = el('div');
                row.append(el('span', null, label), el('b', null, value));
                facts.appendChild(row);
            };
            fact('Ukuran', Math.round(st.size) + ' × ' + Math.round(st.size) + ' m');
            fact('Musuh', st.enemies + (st.bosses ? ' + ' + st.bosses + ' boss' : ''));
            fact('Pohon', String(st.trees));
            fact('Pickup', String(st.items));
            if (st.portals) fact('Portal', String(st.portals));
            fact('Langit', (st.sky === 'night' ? 'Malam' : st.sky === 'sunset' ? 'Senja' : 'Siang') + (st.weather ? ' · ' + st.weather : ''));
            info.appendChild(facts);

            const legend = el('div', 'mp-map-legend');
            [['spawn', 'Spawn'], ['enemy', 'Musuh'], ['boss', 'Boss'], ['portal', 'Portal'], ['item', 'Pickup']].forEach(([cls, label]) => {
                const item = el('span');
                item.append(el('i', 'lg-' + cls), document.createTextNode(label));
                legend.appendChild(item);
            });
            info.appendChild(legend);
            return card;
        },

        renderChat(container) {
            const log = container || (this.root && this.root.querySelector('.mp-chat-log'));
            if (!log) return;
            log.innerHTML = '';
            if (!this.chatLog.length) log.appendChild(el('div', 'mp-empty', 'Belum ada pesan.'));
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
            PandoraLobby.playedOnce = true;
            PandoraLobby.close();
            const title = document.getElementById('game-title-screen');
            if (title) title.remove();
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
                loading.phase('Memuat karakter', 40);
                const ids = Array.from(new Set((info.players || []).map(p => p.char).concat([Net.myCharacter])));
                await this.loadCharacters(ids);
                loading.reach(40);

                loading.phase('Membangun dunia', 60);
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
                }
                loading.reach(60);

                loading.phase('Membangkitkan petarung', 98);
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
            this.hideHud();
        },

        endLocalGame() {
            Net.inGame = false;
            if (window.PandoraRemotePlayers) PandoraRemotePlayers.stop();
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

        // ---------- HUD dalam permainan: daftar pemain + chat (Enter) ----------
        showHud() {
            if (!this._chatHud) {
                const hud = el('div', 'mp-hud');
                hud.id = 'mp-hud';
                const roster = el('div', 'mp-hud-roster');
                const feed = el('div', 'mp-hud-feed');
                const input = el('input', 'mp-hud-input');
                input.maxLength = 160;
                input.placeholder = 'Chat… (Enter kirim, Esc batal)';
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
                hud.append(roster, feed, input);
                document.body.appendChild(hud);
                this._chatHud = { hud, roster, feed, input };
                Net.on('room', () => this.renderRoster());
                Net.on('ping', () => this.renderRoster());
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
        },

        hideHud() {
            if (this._chatHud) this._chatHud.hud.classList.remove('visible', 'typing');
        },

        renderRoster() {
            if (!this._chatHud || !Net.room) return;
            const roster = this._chatHud.roster;
            roster.innerHTML = '';
            const head = el('div', 'mp-hud-head');
            head.appendChild(el('b', null, 'Room ' + Net.room.code));
            head.appendChild(el('span', null, Net.rtt ? Net.rtt + ' ms' : ''));
            roster.appendChild(head);
            Net.room.players.forEach(p => {
                const row = el('div', 'mp-hud-player' + (p.id === Net.myId ? ' me' : ''));
                row.appendChild(el('span', null, (characterMeta(p.char).badge || '') + ' ' + p.name));
                if (p.id === Net.room.hostId) row.appendChild(el('i', null, 'host'));
                roster.appendChild(row);
            });
        },

        showChatBubble(name, text) {
            if (!this._chatHud) return;
            const line = el('div', 'mp-hud-line');
            line.appendChild(el('b', null, name + ': '));
            line.appendChild(el('span', null, text));
            this._chatHud.feed.appendChild(line);
            while (this._chatHud.feed.children.length > 6) this._chatHud.feed.firstChild.remove();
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
