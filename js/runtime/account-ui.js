/* =========================================================
   UI AKUN: layar masuk (Google / Tamu) dan panel profil
   - PandoraAccountUI.gate(host, opts)  : panel masuk, tampil sekali per buka game. Biasanya di splash
                                          (opts.inline, di bawah logo game), cadangannya di atas layar utama
   - PandoraAccountUI.openProfile()     : panel profil (foto, nama, statistik), bisa dari lobby & menu jeda
   Pilihan masuk sekaligus menjadi gestur pemain untuk fullscreen + landscape di ponsel.
   ========================================================= */
(function () {
    const el = (tag, cls, text) => {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
    };
    const toast = (m, t) => { const sink = window.PandoraNotice || (typeof PandoraToast !== 'undefined' ? PandoraToast : null); if (sink) sink.show(m, t || 'info'); };
    const mono = (s) => (String(s || '?').trim().charAt(0) || '?').toUpperCase();
    const fmt = (n) => Math.max(0, Math.floor(n || 0)).toLocaleString('id-ID');
    const isTouch = () => !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
    const goFull = () => { if (typeof enterMobileGameView === 'function') { try { enterMobileGameView(); } catch (_) {} } };

    const G_LOGO = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 2.9-2.2 5.4-4.7 7.1l7.6 5.9c4.4-4.1 6.9-10.1 6.9-17.5z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.6 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.2-13.5-10l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>';
    const COIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="#e9b949" stroke="#8a5a12" stroke-width="1.6"/><circle cx="12" cy="12" r="5.6" fill="none" stroke="#fff3c4" stroke-opacity=".55" stroke-width="1.2"/></svg>';
    const PEN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
    const X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

    // Avatar: foto Google bila ada, cadangan inisial
    function avatar(cls, user, name) {
        const box = el('i', cls);
        const letter = mono((user && user.username) || name);
        const url = user && user.avatar;
        if (url) {
            const img = new Image();
            img.alt = '';
            img.referrerPolicy = 'no-referrer';
            img.decoding = 'async';
            img.onerror = () => { img.remove(); box.textContent = letter; box.classList.remove('has-photo'); };
            img.src = url;
            box.classList.add('has-photo');
            box.appendChild(img);
        } else {
            box.textContent = letter;
        }
        return box;
    }

    // ---------- layar masuk ----------
    function gate(host, opts) {
        const A = window.PandoraAccount;
        opts = opts || {};
        const root = el('div', 'acc-gate' + (opts.inline ? ' acc-gate-inline' : ''));
        const panel = el('div', 'acc-gate-panel');
        root.appendChild(panel);
        host.appendChild(root);
        let closed = false;
        const close = () => {
            if (closed) return;
            closed = true;
            root.classList.add('out');
            setTimeout(() => root.remove(), 420);
            if (opts.onDone) opts.onDone();
        };
        const googleOk = !!(A && A.googleAvailable());
        if (googleOk) A.prepareGoogle().catch(() => {});

        const head = el('div', 'acc-gate-head');
        head.append(el('span', 'acc-gate-kicker', 'Selamat datang'), el('b', 'acc-gate-title', opts.gameName || 'Pandora'));
        const body = el('div', 'acc-gate-body');
        const note = el('p', 'acc-gate-note');
        if (!opts.inline) panel.appendChild(head);   // di splash, logo game sudah menjadi judulnya
        panel.append(body, note);

        const setBusy = (btn, busy, label) => {
            btn.disabled = busy;
            btn.classList.toggle('busy', busy);
            if (label) btn.querySelector('span').textContent = label;
        };
        const btn = (cls, label, icon) => {
            const b = el('button', 'acc-btn ' + cls);
            b.type = 'button';
            if (icon) b.insertAdjacentHTML('beforeend', icon);
            b.appendChild(el('span', null, label));
            return b;
        };

        // Selesai login Google: ponsel butuh satu ketukan lagi untuk fullscreen (popup Google bukan gestur halaman)
        const welcome = (user) => {
            body.replaceChildren();
            const who = el('div', 'acc-who');
            who.append(avatar('acc-ava', user), el('div', 'acc-who-text'));
            who.lastChild.append(el('small', null, 'Masuk sebagai'), el('b', null, user.username || 'Pemain'));
            const go = btn('primary', 'Lanjut');
            go.addEventListener('click', () => { goFull(); close(); });
            body.append(who, go);
            note.textContent = 'Koin, joran, dan umpan tersimpan di akunmu.';
            if (!isTouch()) close();
            else go.focus();
        };

        const choose = () => {
            body.replaceChildren();
            const remembered = A ? A.remembered() : {};
            const row = el('div', 'acc-choices');
            if (googleOk && remembered.session && remembered.user) {
                // kunjungan berikutnya: lanjut dengan akun tersimpan
                const u = remembered.user;
                const cont = btn('primary acc-continue', 'Lanjut sebagai ' + (u.username || 'Pemain'));
                cont.prepend(avatar('acc-ava sm', u));
                cont.addEventListener('click', async () => {
                    goFull();
                    setBusy(cont, true, 'Masuk…');
                    try {
                        const ok = await A.restore();
                        if (ok) { close(); return; }
                        toast('Sesi login berakhir. Masuk lagi dengan Google.', 'warning');
                        choose();
                    } catch (err) {
                        setBusy(cont, false, 'Lanjut sebagai ' + (u.username || 'Pemain'));
                        note.textContent = err.message + ' Kamu bisa main sebagai tamu.';
                        note.classList.add('bad');
                    }
                });
                const other = btn('ghost', 'Ganti akun');
                other.addEventListener('click', () => { A.logout(true); choose(); });
                row.append(cont, other);
                body.appendChild(row);
                note.textContent = '';
                return;
            }
            if (googleOk) {
                const g = btn('google', 'Masuk dengan Google', G_LOGO);
                g.addEventListener('click', async () => {
                    setBusy(g, true, 'Menunggu Google…');
                    note.classList.remove('bad');
                    try {
                        await A.prepareGoogle();
                        const user = await A.loginGoogle();
                        welcome(user);
                    } catch (err) {
                        setBusy(g, false, 'Masuk dengan Google');
                        note.textContent = err.message;
                        note.classList.add('bad');
                    }
                });
                row.appendChild(g);
            }
            const guest = btn(googleOk ? 'ghost' : 'primary', googleOk ? 'Main sebagai Tamu' : 'Mulai');
            guest.addEventListener('click', () => {
                if (A) A.playAsGuest();
                goFull();
                close();
            });
            row.appendChild(guest);
            body.appendChild(row);
            note.classList.remove('bad');
            note.textContent = googleOk ? 'Tamu: koin dan peralatan hilang saat keluar dari game.' : '';
        };
        choose();
        requestAnimationFrame(() => root.classList.add('in'));
        return { close, el: root };
    }

    // ---------- panel profil ----------
    let profileEl = null;
    let profileOff = null;
    function closeProfile() {
        if (!profileEl) return;
        const node = profileEl;
        profileEl = null;
        if (profileOff) { profileOff(); profileOff = null; }
        window.removeEventListener('keydown', onProfileKey, true);
        node.classList.remove('in');
        setTimeout(() => node.remove(), 220);
    }
    function onProfileKey(e) {
        if (e.key === 'Escape' && profileEl && !(e.target && e.target.tagName === 'INPUT')) { e.preventDefault(); e.stopPropagation(); closeProfile(); }
    }

    function stats() {
        const A = window.PandoraAccount;
        const F = window.PandoraFishing;
        const creel = (F && F.creel) || {};
        const w = A && A.isUser() ? A.wallet() : { coins: creel.coins, rods: creel.rods, baits: creel.baits, best: creel.best, seen: creel.seen, stats: { caught: creel.count } };
        const rodsAll = window.FISHING_ROD_TYPES ? Object.keys(FISHING_ROD_TYPES).length : 0;
        const baitsAll = (typeof FISHING_TACKLE_TYPES !== 'undefined') ? Object.keys(FISHING_TACKLE_TYPES).length : 0;
        const species = (typeof FISH_SPECIES_INFO !== 'undefined') ? FISH_SPECIES_INFO : {};
        const known = new Set(Object.keys(w.seen || {}).concat(Object.keys(w.best || {})));
        let bestSp = null, bestKg = 0;
        Object.keys(w.best || {}).forEach(sp => { const kg = +w.best[sp] || 0; if (kg > bestKg) { bestKg = kg; bestSp = sp; } });
        return {
            coins: w.coins || 0,
            rods: (w.rods || ['bambu']).length, rodsAll,
            baits: (w.baits || ['cacing']).length, baitsAll,
            caught: (w.stats && w.stats.caught) || 0,
            dex: known.size, dexAll: Object.keys(species).length,
            best: bestSp ? ((species[bestSp] && species[bestSp].name) || bestSp) + ' · ' + bestKg.toFixed(2).replace('.', ',') + ' kg' : '-'
        };
    }

    function openProfile() {
        const A = window.PandoraAccount;
        const Net = window.PandoraNet;
        if (profileEl) { closeProfile(); return; }
        const root = el('div', 'acc-profile');
        const card = el('div', 'acc-card');
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-label', 'Profil pemain');
        root.appendChild(card);
        document.body.appendChild(root);
        profileEl = root;
        root.addEventListener('pointerdown', (e) => { if (e.target === root) closeProfile(); });
        window.addEventListener('keydown', onProfileKey, true);

        const render = () => {
            if (profileEl !== root) return;
            card.replaceChildren();
            const user = A && A.isUser() ? A.user : null;
            const name = user ? user.username : ((Net && Net.playerName) || 'Pemain');

            const shut = el('button', 'acc-x');
            shut.type = 'button';
            shut.title = 'Tutup';
            shut.innerHTML = X;
            shut.addEventListener('click', closeProfile);

            // identitas
            const id = el('div', 'acc-id');
            id.appendChild(avatar('acc-ava lg', user, name));
            const txt = el('div', 'acc-id-text');
            const nameRow = el('div', 'acc-name-row');
            const nameEl = el('b', 'acc-name', name);
            const edit = el('button', 'acc-edit');
            edit.type = 'button';
            edit.title = 'Ganti nama';
            edit.innerHTML = PEN;
            edit.addEventListener('click', () => {
                const input = el('input', 'acc-name-input');
                input.value = name;
                input.maxLength = 18;
                input.spellcheck = false;
                input.autocomplete = 'off';
                const commit = () => {
                    const v = input.value.trim();
                    if (v.length >= 3 && v !== name) {
                        if (user) A.setUsername(v);
                        else if (Net) { Net.playerName = v; window.dispatchEvent(new CustomEvent('pandora:player-name')); }
                    } else if (v && v.length < 3) toast('Nama minimal 3 huruf.', 'warning');
                    setTimeout(render, user ? 350 : 0);
                };
                input.addEventListener('keydown', (e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') input.blur();
                    else if (e.key === 'Escape') { input.value = name; input.blur(); }
                });
                input.addEventListener('blur', commit, { once: true });
                nameRow.replaceChildren(input);
                input.focus();
                input.select();
            });
            nameRow.append(nameEl, edit);
            const tag = el('span', 'acc-tag ' + (user ? 'is-user' : 'is-guest'), user ? 'Akun Google' : 'Tamu');
            txt.append(nameRow, tag);
            if (user && user.email) txt.appendChild(el('small', 'acc-mail', user.email));
            if (user && user.since) txt.appendChild(el('small', 'acc-since', 'Bermain sejak ' + new Date(user.since).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })));
            id.appendChild(txt);

            // statistik
            const s = stats();
            const grid = el('div', 'acc-stats');
            const stat = (label, value, sub, cls) => {
                const c = el('div', 'acc-stat' + (cls ? ' ' + cls : ''));
                const v = el('b', null);
                if (cls === 'coin') v.insertAdjacentHTML('beforeend', COIN);
                v.appendChild(document.createTextNode(value));
                c.append(v, el('span', null, label));
                if (sub) c.appendChild(el('em', null, sub));
                grid.appendChild(c);
            };
            stat('Koin', fmt(s.coins), null, 'coin');
            stat('Joran', s.rods + (s.rodsAll ? '/' + s.rodsAll : ''));
            stat('Umpan', s.baits + (s.baitsAll ? '/' + s.baitsAll : ''));
            stat('Ikan ditangkap', fmt(s.caught));
            stat('Koleksi', s.dex + (s.dexAll ? '/' + s.dexAll : ''));
            stat('Rekor terberat', s.best, null, 'wide');

            // aksi
            const foot = el('div', 'acc-foot');
            if (user) {
                foot.appendChild(el('span', 'acc-foot-note', 'Progres tersimpan otomatis di server.'));
                const out = el('button', 'acc-btn ghost danger');
                out.type = 'button';
                out.appendChild(el('span', null, 'Keluar Akun'));
                out.addEventListener('click', () => {
                    if (Net && Net.inGame) { toast('Keluar akun dari layar utama, bukan saat bermain.', 'warning'); return; }
                    A.logout();
                    closeProfile();
                });
                foot.appendChild(out);
            } else if (A && A.googleAvailable()) {
                foot.appendChild(el('span', 'acc-foot-note', 'Masuk agar koin & peralatan tidak hilang.'));
                const g = el('button', 'acc-btn google');
                g.type = 'button';
                g.insertAdjacentHTML('beforeend', G_LOGO);
                g.appendChild(el('span', null, 'Masuk dengan Google'));
                A.prepareGoogle().catch(() => {});
                g.addEventListener('click', async () => {
                    g.disabled = true;
                    try { await A.prepareGoogle(); await A.loginGoogle(); toast('Berhasil masuk. Progres sekarang tersimpan.', 'success'); }
                    catch (err) { toast(err.message, 'error'); }
                    g.disabled = false;
                    render();
                });
                foot.appendChild(g);
            } else {
                foot.appendChild(el('span', 'acc-foot-note', 'Mode tamu: progres tidak disimpan.'));
            }
            card.append(shut, id, grid, foot);
        };
        render();
        profileOff = A ? A.onChange(render) : null;
        requestAnimationFrame(() => root.classList.add('in'));
    }

    // Kartu profil kecil (lobby kiri atas): foto, nama, koin
    function chip(onClick) {
        const A = window.PandoraAccount;
        const Net = window.PandoraNet;
        const user = A && A.isUser() ? A.user : null;
        const name = user ? user.username : ((Net && Net.playerName) || 'Pemain');
        const b = el('button', 'acc-chip');
        b.type = 'button';
        b.title = 'Profil';
        b.appendChild(avatar('acc-ava sm', user, name));
        const t = el('span', 'acc-chip-text');
        t.appendChild(el('b', null, name));
        const sub = el('small', null);
        if (user) {
            const coins = A.wallet().coins;
            sub.insertAdjacentHTML('beforeend', COIN);
            sub.appendChild(document.createTextNode(fmt(coins)));
        } else sub.textContent = 'Tamu';
        t.appendChild(sub);
        b.appendChild(t);
        b.addEventListener('click', onClick || openProfile);
        return b;
    }

    window.PandoraAccountUI = { gate, openProfile, closeProfile, chip, avatar, isProfileOpen: () => !!profileEl };
})();
