/* =========================================================
   PENGAMAN KELUAR SAAT BERMAIN
   Selama permainan berjalan, tombol Back (termasuk gestur kembali di ponsel) dan muat ulang lewat
   keyboard (F5 / Ctrl+R / Cmd+R) tidak langsung keluar: muncul dialog konfirmasi bergaya menu jeda.
   - Back       : entri riwayat "penjaga" disisipkan; saat Back ditekan satu entri terpakai.
                  Layar sentuh memakai beberapa lapis dan hanya memasangnya saat ada sentuhan: Chrome
                  melewati entri yang dibuat di popstate tanpa sentuhan, jadi Back kedua akan lolos.
                  Lapisan habis bila Back ditekan beruntun tanpa menyentuh layar sama sekali.
                  Layar sentuh: Back = tombol Esc, jadi membuka panel Pengaturan (Back lagi menutupnya).
                  Desktop: dialog keluar; "Keluar" baru benar-benar kembali.
                  Di tab browser yang sedang fullscreen, gestur Back dipakai browser untuk keluar dari
                  fullscreen dan tidak sampai ke halaman; hanya aplikasi terpasang (PWA) / APK yang bisa.
   - F5 / Ctrl+R: dicegat, dialog yang sama ("Muat ulang").
   - Tombol muat ulang / tutup tab browser: browser hanya mengizinkan dialog bawaannya (beforeunload),
     teksnya tidak bisa diubah, jadi di situ dipakai dialog browser.
   ========================================================= */
(function () {
    const TOUCH_LAYERS = 6;   // cukup untuk tiga kali buka-tutup panel tanpa menyentuh layar

    const LeaveGuard = {
        el: null,
        isOpen: false,
        armed: false,       // entri riwayat penjaga sudah dipasang
        bypass: false,      // sedang keluar dengan sengaja: jangan dicegat lagi
        mode: 'back',

        online() { return !!(window.PandoraNet && PandoraNet.inGame && PandoraNet.room); },

        touch() { return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); },
        depth() { return (history.state && history.state.pandoraGuard) || 0; },

        // "Sedang bermain": mode main aktif dan layar judul / pemuatan sudah tidak tampil
        active() {
            if (this.bypass) return false;
            if (!document.body || !document.body.classList.contains('play-mode-active')) return false;
            if (typeof isPlayMode !== 'undefined' && !isPlayMode) return false;
            if (document.getElementById('game-title-screen')) return false;
            return true;
        },

        build() {
            if (this.el) return;
            const el = document.createElement('div');
            el.id = 'leave-guard';
            el.setAttribute('role', 'alertdialog');
            el.setAttribute('aria-modal', 'true');
            el.innerHTML =
                '<div class="lg-card">' +
                    '<div class="lg-head"><span class="lg-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h4a2 2 0 012 2v12a2 2 0 01-2 2h-4"/><path d="M10 16l-4-4 4-4"/><path d="M6 12h10"/></svg></span><b class="lg-title"></b></div>' +
                    '<p class="lg-text"></p>' +
                    '<div class="lg-btns">' +
                        '<button type="button" class="lg-btn lg-leave"></button>' +
                        '<button type="button" class="lg-btn lg-stay primary">Tetap Main</button>' +
                    '</div>' +
                '</div>';
            document.body.appendChild(el);
            this.el = el;
            this.titleEl = el.querySelector('.lg-title');
            this.textEl = el.querySelector('.lg-text');
            this.leaveBtn = el.querySelector('.lg-leave');
            // klik & sentuhan di dialog tidak boleh sampai ke kontrol permainan
            ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend'].forEach(ev =>
                el.addEventListener(ev, (e) => e.stopPropagation()));
            el.addEventListener('contextmenu', (e) => e.preventDefault());
            el.querySelector('.lg-stay').addEventListener('click', () => this.close());
            this.leaveBtn.addEventListener('click', () => this.confirm());
            el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
        },

        open(mode) {
            this.build();
            this.mode = mode;
            const on = this.online();
            this.titleEl.textContent = mode === 'reload' ? 'Muat ulang permainan?' : 'Keluar dari permainan?';
            this.textEl.textContent = on
                ? 'Kamu akan keluar dari room. Teman-temanmu tetap bermain, dan kamu harus bergabung lagi lewat kode room.'
                : 'Permainan saat ini akan berakhir dan kembali ke awal.';
            this.leaveBtn.textContent = mode === 'reload' ? 'Muat Ulang' : 'Keluar';
            if (this.isOpen) return;
            this.isOpen = true;
            document.body.classList.add('leave-guard-open');
            // tombol gerak yang tertahan dilepas supaya karakter tidak terus berjalan di balik dialog
            if (window.keys) Object.keys(window.keys).forEach(k => { if (typeof window.keys[k] === 'boolean') window.keys[k] = false; });
            if (window.PandoraWorldMap && PandoraWorldMap.isOpen) PandoraWorldMap.close();
            setTimeout(() => { const b = this.el.querySelector('.lg-stay'); if (b && this.isOpen) b.focus({ preventScroll: true }); }, 30);
        },

        close() {
            if (!this.isOpen) return;
            this.isOpen = false;
            document.body.classList.remove('leave-guard-open');
            window.PandoraOverlayClosedAt = performance.now();
        },

        confirm() {
            const mode = this.mode;
            this.close();
            this.bypass = true;
            if (mode === 'reload') { location.reload(); return; }
            // penjaga sudah dipasang lagi saat Back ditekan: mundur 2 = halaman sebelum game.
            // Bila tidak ada halaman sebelumnya, kembali ke awal game (muat ulang).
            const before = location.href;
            history.go(-2);
            setTimeout(() => { if (location.href === before && document.visibilityState === 'visible') location.reload(); }, 400);
        },

        // Pasang entri riwayat penjaga. Chrome mengabaikan entri tanpa interaksi pengguna, jadi dipanggil
        // dari gestur (pointerup / touchend / keydown) saat permainan aktif. Sentuhan baru dihitung sebagai
        // interaksi saat jari diangkat, bukan saat menempel.
        arm() {
            if (!this.active()) return;
            const want = this.touch() ? TOUCH_LAYERS : 1;
            try {
                for (let d = this.depth(); d < want; d++) history.pushState({ pandoraGuard: d + 1 }, '', location.href);
                this.armed = true;
            } catch (_) { /* riwayat tidak bisa diubah (mis. iframe sandbox) */ }
        },

        onPopState() {
            if (!this.armed) return;
            if (this.touch()) {
                // di luar permainan (mis. layar judul): lepas sisa lapisan supaya Back berikutnya benar-benar kembali
                if (this.bypass || !this.active()) { if (this.depth()) history.back(); return; }
                if (this.isOpen) this.close();
                else this.pressEscape();
                return;
            }
            this.armed = false;           // entri penjaga baru saja terpakai
            if (this.bypass || !this.active()) return;
            // tetap di halaman: pasang penjaga lagi, lalu tanyakan
            try { history.pushState({ pandoraGuard: 1 }, '', location.href); this.armed = true; } catch (_) {}
            if (this.isOpen) this.close(); // Back kedua saat dialog terbuka = batal (seperti tombol kembali di game)
            else this.open('back');
        },

        // Back di HP = Esc: menutup yang sedang terbuka (panel, peta, tas), selain itu membuka Pengaturan
        pressEscape() {
            const focused = document.activeElement;
            if (focused && focused.tagName === 'INPUT') focused.blur();
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
        },

        // Dipanggil wrapper APK saat aplikasi ditinggalkan: hanya membuka menu jeda, tidak pernah menutupnya
        pause() {
            if (window.SettingsPanel && SettingsPanel.isOpen) return;
            this.pressEscape();
        },

        onKeyDown(e) {
            const k = e.key;
            const reload = k === 'F5' || ((e.ctrlKey || e.metaKey) && (k === 'r' || k === 'R'));
            if (this.isOpen) {
                if (k === 'Escape') this.close();
                else if (reload) this.confirm();   // tekan F5 lagi = setuju muat ulang
                if (k !== 'Tab' && k !== 'F12') e.preventDefault();
                e.stopImmediatePropagation();
                return;
            }
            if (reload && this.active()) {
                e.preventDefault();
                e.stopImmediatePropagation();
                this.open('reload');
                return;
            }
            if (e.isTrusted) this.arm();   // Esc buatan dari Back bukan interaksi pengguna
        }
    };
    window.PandoraLeaveGuard = LeaveGuard;

    window.addEventListener('keydown', (e) => LeaveGuard.onKeyDown(e), true);
    ['pointerup', 'touchend', 'click'].forEach(ev => window.addEventListener(ev, () => LeaveGuard.arm(), true));
    window.addEventListener('popstate', () => LeaveGuard.onPopState());
    // tombol muat ulang / tutup tab / ketik alamat lain: hanya dialog bawaan browser yang diizinkan
    window.addEventListener('beforeunload', (e) => {
        if (!LeaveGuard.active()) return;
        e.preventDefault();
        e.returnValue = '';
        return '';
    });
})();
