/**
 * Mode challenge room (PandoraChallenge).
 *
 * Host memilih aturan di lobby (js/runtime/title-screen.js): Free Roam (tanpa aturan) atau challenge
 * dengan timer. Server (runtime/multiplayer/server.js) yang menjadi wasit: menghitung skor dari tiap
 * tangkapan, menghentikan waktu, dan mengumumkan peringkat. Modul ini hanya menampilkan:
 * - bar challenge di atas layar: mode, sasaran, sisa waktu, 3 teratas & posisi pemain sendiri
 * - papan peringkat saat challenge selesai
 */
(function () {
    'use strict';

    const Net = window.PandoraNet;

    const ICON = {
        free: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 15c2.2 0 2.2-1.6 4.5-1.6S9.8 15 12 15s2.3-1.6 4.5-1.6S18.8 15 21 15"/><path d="M3 19c2.2 0 2.2-1.6 4.5-1.6S9.8 19 12 19s2.3-1.6 4.5-1.6S18.8 19 21 19"/><path d="M12 11V3l6 3.5-6 3"/></svg>',
        target: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/></svg>',
        most: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8c3-3 8-3 11 0-3 3-8 3-11 0zM14 8l3-2.2v4.4z"/><path d="M5 16c3-3 8-3 11 0-3 3-8 3-11 0zM16 16l3-2.2v4.4z"/></svg>',
        heavy: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7a3 3 0 1 1 6 0"/><path d="M6.5 8h11l2.5 12H4z"/></svg>',
        clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9.5 2.5h5"/></svg>',
        crown: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 10H5z"/></svg>'
    };

    const MODES = {
        free: { name: 'Free Roam', goal: 'Bebas memancing, tanpa aturan & tanpa waktu' },
        target: { name: 'Buru Ikan', goal: 'Pertama yang menangkap ikan sasaran menang' },
        most: { name: 'Terbanyak', goal: 'Tangkapan terbanyak saat waktu habis menang' },
        heavy: { name: 'Terberat', goal: 'Ikan terberat (satu ekor) saat waktu habis menang' }
    };
    const MINUTES = [3, 5, 10, 15];

    const species = () => (typeof FISH_SPECIES_INFO !== 'undefined' ? FISH_SPECIES_INFO : {});
    const fishName = sp => (species()[sp] && species()[sp].name) || sp || 'Ikan';
    const fishShort = sp => fishName(sp).replace(/^Ikan /, '');
    const kgText = g => { const kg = (+g || 0) / 1000; return typeof fishBagKg === 'function' ? fishBagKg(kg) : (kg >= 1 ? kg.toFixed(2) + ' kg' : Math.round(kg * 1000) + ' g'); };
    const mono = n => String(n || '?').trim().charAt(0).toUpperCase() || '?';
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const fmtTime = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

    function ruleLabel(rule) {
        const r = rule || { mode: 'free' };
        if (!r.mode || r.mode === 'free') return 'Free Roam';
        const m = MODES[r.mode] || MODES.most;
        return (r.mode === 'target' ? 'Buru ' + fishShort(r.sp) : m.name) + ' · ' + r.min + ' mnt';
    }
    function goalText(ch) {
        if (!ch) return '';
        if (ch.mode === 'target') return 'Tangkap ' + fishName(ch.sp) + ' lebih dulu';
        return ch.mode === 'heavy' ? 'Ikan terberat menang' : 'Tangkapan terbanyak menang';
    }
    // skor utama per mode (ditampilkan di HUD & papan peringkat)
    function scoreText(ch, p) {
        if (ch.mode === 'heavy') return p.best ? kgText(p.best) : '-';
        return p.n + ' ekor';
    }
    function subText(ch, p) {
        if (ch.mode === 'heavy') return p.bestSp ? fishShort(p.bestSp) + ' · ' + p.n + ' ekor' : p.n + ' ekor';
        return p.n ? 'total ' + kgText(p.g) + (p.best ? ' · terberat ' + kgText(p.best) : '') : 'belum ada tangkapan';
    }

    const Challenge = {
        MODES, MINUTES, ICON, ruleLabel, fishName, fishShort,
        ch: null,          // keadaan challenge terakhir dari server (null = free roam)
        endsAt: 0,
        hud: null,
        board: null,
        _tick: 0,
        _shownEnd: '',     // papan akhir tampil sekali per challenge
        last: null,        // hasil challenge terakhir (dibuka lagi dari menu jeda)

        isActive() { return !!(this.ch && !this.ch.done); },

        // ---------- data dari server ----------
        apply(ch, fromRoom) {
            if (!ch || !ch.mode || ch.mode === 'free') { this.stop(); return; }
            const fresh = !this.ch || this.ch.mode !== ch.mode || this.ch.sp !== ch.sp || (this.ch.done && !ch.done);
            this.ch = Object.assign({}, this.ch || {}, ch);
            if (typeof ch.left === 'number') this.endsAt = performance.now() + ch.left;
            if (ch.done) { this.onEnd(this.ch, fromRoom); return; }
            this.showHud(fresh);
        },
        stop() {
            this.ch = null;
            clearInterval(this._tick); this._tick = 0;
            if (this.hud) { this.hud.remove(); this.hud = null; }
            document.body.classList.remove('chl-on');
            this.closeBoard();
        },

        // ---------- bar challenge di atas layar ----------
        showHud(fresh) {
            const ch = this.ch;
            if (!ch) return;
            if (!this.hud) {
                const h = el('div', 'chl-hud');
                h.innerHTML = '<div class="chl-bar"><i class="chl-ico"></i><div class="chl-txt"><b></b><span></span></div><div class="chl-time"><i></i><b>0:00</b></div></div><ol class="chl-top"></ol>';
                document.body.appendChild(h);
                this.hud = h;
                requestAnimationFrame(() => h.classList.add('in'));
            }
            const h = this.hud;
            h.className = 'chl-hud in m-' + ch.mode;
            h.querySelector('.chl-ico').innerHTML = ICON[ch.mode] || ICON.most;
            h.querySelector('.chl-time i').innerHTML = ICON.clock;
            h.querySelector('.chl-txt b').textContent = ch.mode === 'target' ? 'Buru ' + fishShort(ch.sp) : MODES[ch.mode].name;
            h.querySelector('.chl-txt span').textContent = goalText(ch);
            this.renderTop();
            this.placeBagBtn();
            if (fresh) { h.classList.remove('pop'); void h.offsetWidth; h.classList.add('pop'); }
            if (!this._tick) this._tick = setInterval(() => this.tick(), 250);
            this.tick();
        },
        renderTop() {
            const h = this.hud, ch = this.ch;
            if (!h || !ch) return;
            const list = h.querySelector('.chl-top');
            list.replaceChildren();
            const rank = ch.rank || [];
            const meIdx = rank.findIndex(p => p.id === Net.myId);
            const rows = rank.slice(0, 3);
            if (meIdx >= 3) rows.push(rank[meIdx]);
            rows.forEach(p => {
                const i = rank.indexOf(p);
                const li = el('li', (p.id === Net.myId ? 'me ' : '') + (i < 3 ? 'r' + (i + 1) : ''));
                li.append(el('em', null, String(i + 1)), el('span', null, p.name), el('b', null, ch.mode === 'target' ? p.n + ' ekor' : scoreText(ch, p)));
                list.appendChild(li);
            });
        },
        // HP: tombol tas (#btn-ultimate) ada di tengah atas, tepat di tempat bar challenge. Selama bar tampil
        // tombol itu digeser ke kanan bar (posisi kanan bar disimpan di --chl-right)
        placeBagBtn() {
            const bar = this.hud && this.hud.querySelector('.chl-bar');
            document.body.classList.toggle('chl-on', !!bar);
            if (!bar) return;
            const r = bar.getBoundingClientRect();
            if (r.width) document.body.style.setProperty('--chl-right', Math.round(r.right) + 'px');
        },
        tick() {
            if (!this.hud || !this.ch) return;
            if (!this._placed || this._placed++ > 8) { this._placed = 1; this.placeBagBtn(); }   // ±2 dtk sekali: ukuran layar / nama berubah
            const left = this.endsAt - performance.now();
            const t = this.hud.querySelector('.chl-time');
            t.querySelector('b').textContent = fmtTime(left);
            t.classList.toggle('low', left < 30000);
        },

        // tangkapan baru dari server: skor & urutan diperbarui, kilatan pada baris pemain yang menangkap
        onScore(msg) {
            if (!this.ch || this.ch.done) return;
            this.ch.rank = msg.rank || this.ch.rank;
            if (typeof msg.left === 'number') this.endsAt = performance.now() + msg.left;
            this.renderTop();
            if (this.hud) {
                const rows = this.hud.querySelectorAll('.chl-top li');
                const rank = this.ch.rank || [];
                rows.forEach(li => {
                    const name = li.querySelector('span').textContent;
                    const p = rank.find(x => x.name === name);
                    if (p && p.id === msg.by) { li.classList.remove('flash'); void li.offsetWidth; li.classList.add('flash'); }
                });
            }
        },

        // ---------- selesai: papan peringkat ----------
        onEnd(ch, fromRoom) {
            clearInterval(this._tick); this._tick = 0;
            if (this.hud) {
                const t = this.hud.querySelector('.chl-time b');
                if (t) t.textContent = 'Selesai';
                const hud = this.hud;
                this.hud = null;
                document.body.classList.remove('chl-on');
                hud.classList.add('out');
                setTimeout(() => hud.remove(), 400);
            }
            this.last = ch;
            // server membawa semua kembali ke lobby setelah 'back' ms (papan menghitung mundur)
            if (typeof ch.back === 'number' && !fromRoom) this.backAt = performance.now() + ch.back;
            const key = (Net.match || 0) + ':' + ch.mode + ':' + ch.sp;
            if (this._shownEnd === key) return;
            this._shownEnd = key;
            // masuk lagi ke room setelah challenge selesai: papan tidak dibuka otomatis (bisa dari menu jeda)
            if (!fromRoom) this.openBoard(ch);
        },

        openBoard(ch) {
            ch = ch || this.last;
            if (!ch) return;
            this.closeBoard();
            const rank = ch.rank || [];
            const win = rank.find(p => p.id === ch.winner) || null;
            const meIdx = rank.findIndex(p => p.id === Net.myId);

            const root = el('div', 'chl-board');
            const card = el('div', 'chl-card m-' + ch.mode);
            card.setAttribute('role', 'dialog');
            card.setAttribute('aria-label', 'Hasil challenge');
            root.appendChild(card);

            const head = el('div', 'chl-head');
            const kicker = el('div', 'chl-kicker');
            kicker.insertAdjacentHTML('beforeend', ICON[ch.mode] || '');
            kicker.appendChild(el('span', null, (ch.mode === 'target' ? 'Buru ' + fishShort(ch.sp) : MODES[ch.mode].name) + ' · Challenge selesai'));
            head.appendChild(kicker);
            const title = el('h2', 'chl-title');
            if (win) {
                const crown = el('i', 'chl-crown');
                crown.innerHTML = ICON.crown;
                title.append(crown, el('span', null, win.id === Net.myId ? 'Kamu Menang!' : win.name + ' Menang!'));
            } else title.textContent = 'Tidak Ada Pemenang';
            head.appendChild(title);
            const reason = ch.reason === 'target' && win ? win.name + ' menangkap ' + fishName(ch.sp) + ' lebih dulu'
                : ch.reason === 'host' ? 'Challenge diakhiri host'
                : win ? 'Waktu habis · ' + (ch.mode === 'heavy' ? 'ikan terberat ' + kgText(win.best) : win.n + ' ekor tertangkap')
                : ch.mode === 'target' ? 'Waktu habis, belum ada yang menangkap ' + fishName(ch.sp) : 'Waktu habis, belum ada tangkapan';
            head.appendChild(el('p', 'chl-reason', reason));
            card.appendChild(head);

            const list = el('ol', 'chl-rank');
            rank.forEach((p, i) => {
                const li = el('li', 'chl-row' + (i < 3 ? ' r' + (i + 1) : '') + (p.id === Net.myId ? ' me' : '') + (p.id === ch.winner ? ' win' : ''));
                li.style.setProperty('--d', (0.08 + i * 0.06).toFixed(2) + 's');
                li.append(el('em', 'chl-pos', String(i + 1)), el('i', 'chl-ava', mono(p.name)));
                const who = el('div', 'chl-who');
                who.append(el('b', null, p.name + (p.id === Net.myId ? ' (kamu)' : '')), el('small', null, subText(ch, p)));
                li.appendChild(who);
                li.appendChild(el('strong', 'chl-score', ch.mode === 'target' ? (p.id === ch.winner ? fishShort(ch.sp) : p.n + ' ekor') : scoreText(ch, p)));
                list.appendChild(li);
            });
            if (!rank.length) list.appendChild(el('li', 'chl-empty', 'Belum ada pemain tercatat.'));
            card.appendChild(list);

            const foot = el('div', 'chl-foot');
            if (meIdx >= 0) foot.appendChild(el('span', 'chl-mine', 'Peringkatmu #' + (meIdx + 1) + ' dari ' + rank.length));
            // hitung mundur kembali ke lobby (server yang memindahkan semua pemain)
            const back = el('div', 'chl-back');
            back.append(el('span'), el('i', 'chl-back-bar'));
            foot.appendChild(back);
            const acts = el('div', 'chl-acts');
            const host = Net.isHost && Net.isHost();
            if (host && Net.inGame) {
                const now = el('button', 'chl-btn ghost chl-now', 'Ke Lobby Sekarang');
                now.type = 'button';
                now.addEventListener('click', () => Net.endGame());
                acts.appendChild(now);
            }
            const go = el('button', 'chl-btn', 'Tutup');
            go.type = 'button';
            go.addEventListener('click', () => this.closeBoard());
            acts.appendChild(go);
            foot.appendChild(acts);
            card.appendChild(foot);
            this._back = back;

            root.addEventListener('pointerdown', e => { if (e.target === root) this.closeBoard(); });
            document.body.appendChild(root);
            this.board = root;
            this.bindBoard();
            requestAnimationFrame(() => root.classList.add('in'));
            if (window.PandoraFishing && PandoraFishing.sound) { try { PandoraFishing.sound(win && win.id === Net.myId ? 'catch' : 'whoosh', 0.8); } catch (e) { /* abaikan */ } }
        },
        // Esc menutup papan (fase capture: di lobby Esc tidak ikut menekan "Keluar Room") + hitung mundur berjalan
        bindBoard() {
            if (!this._onKey) {
                this._onKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeBoard(); } };
                window.addEventListener('keydown', this._onKey, true);
            }
            clearInterval(this._backTick);
            this._backTick = setInterval(() => this.tickBack(), 200);
            this.tickBack();
        },
        // teks & bar hitung mundur di papan; setelah sampai di lobby berganti jadi keterangan saja
        tickBack() {
            const b = this._back;
            if (!b || !b.isConnected) { clearInterval(this._backTick); this._backTick = 0; return; }
            const span = b.querySelector('span'), bar = b.querySelector('.chl-back-bar');
            if (!Net.inGame) {
                span.textContent = 'Kembali di lobby · siap untuk challenge berikutnya';
                b.classList.add('done');
                bar.style.transform = 'scaleX(0)';
                const now = this.board && this.board.querySelector('.chl-now');
                if (now) now.remove();
                clearInterval(this._backTick); this._backTick = 0;
                return;
            }
            const left = Math.max(0, (this.backAt || 0) - performance.now());
            if (!this.backAt) { span.textContent = 'Hasil challenge'; bar.style.transform = 'scaleX(0)'; return; }
            span.textContent = left > 0 ? 'Kembali ke lobby dalam ' + Math.ceil(left / 1000) + ' dtk' : 'Kembali ke lobby...';
            bar.style.transform = 'scaleX(' + (left / 10000).toFixed(3) + ')';
        },
        closeBoard() {
            clearInterval(this._backTick); this._backTick = 0;
            if (this._onKey) { window.removeEventListener('keydown', this._onKey, true); this._onKey = null; }
            if (!this.board) return;
            const b = this.board;
            this.board = null;
            b.classList.remove('in');
            setTimeout(() => b.remove(), 260);
        }
    };

    window.PandoraChallenge = Challenge;
    if (!Net) return;

    Net.on('start', info => { Challenge._shownEnd = ''; Challenge.last = null; Challenge.closeBoard(); Challenge.apply(info && info.ch); });
    Net.on('ch', msg => Challenge.onScore(msg));
    Net.on('ch-end', msg => Challenge.apply(Object.assign({}, msg, { done: true })));
    // masuk lagi ke permainan yang sedang berjalan: keadaan challenge ikut snapshot room
    Net.on('room', r => {
        if (!Net.inGame || !r) return;
        if (r.ch && !Challenge.ch) Challenge.apply(r.ch, true);
        else if (!r.ch && Challenge.ch && !r.started) Challenge.stop();
    });
    // kembali ke lobby: bar challenge dibuang, papan peringkat yang sedang terbuka tetap tampil di atas lobby
    Net.on('end', () => {
        const board = Challenge.board;
        Challenge.board = null;
        Challenge.stop();
        Challenge.backAt = 0;
        if (board) { Challenge.board = board; Challenge.bindBoard(); }
    });
    ['closed', 'left-room'].forEach(t => Net.on(t, () => { Challenge.stop(); Challenge.backAt = 0; }));
})();
