/* =========================================================
   DEPLOY KE SERVER (Studio)
   Daftar hasil Generate Game (seperti file manager) + koneksi VPS + deploy satu klik.
   Koneksi memakai kunci SSH khusus Studio; password VPS hanya diketik pengguna di terminalnya
   sendiri saat memasang kunci (sekali). Backend: api/deploy.php
   ========================================================= */
(function () {
    const ICON = {
        deploy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 15v3a2 2 0 002 2h12a2 2 0 002-2v-3"/></svg>',
        close: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg>',
        folder: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 6.5A1.5 1.5 0 014.5 5h4.6l2 2h8.4A1.5 1.5 0 0121 8.5v9A1.5 1.5 0 0119.5 19h-15A1.5 1.5 0 013 17.5z"/></svg>',
        refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20 11a8 8 0 10-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
        copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="11" height="11" rx="1.5"/><path d="M5 15V5a1 1 0 011-1h10"/></svg>',
        server: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>'
    };
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const fmtDate = (iso) => {
        const d = new Date(iso);
        if (isNaN(d)) return '-';
        return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }) + ' ' + d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    };

    async function api(action, data) {
        const res = await fetch('api/deploy.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(Object.assign({ action }, data || {}))
        });
        let json = null;
        try { json = await res.json(); } catch (_) { throw new Error('Server Studio tidak menjawab dengan benar.'); }
        if (!json.success) throw new Error(json.error || 'Gagal.');
        return json;
    }

    const DeployPanel = {
        el: null,
        st: { builds: [], config: { host: '', user: 'ubuntu', port: 22 }, hasKey: false, publicKey: '', installCommand: '', lastDeploy: null, buildsRoot: '' },
        server: null,          // hasil tes koneksi
        conn: 'unknown',       // unknown | testing | ok | error
        connMsg: '',
        sel: null,
        busy: false,

        build() {
            if (this.el) return;
            const el = document.createElement('div');
            el.className = 'pandora-modal-overlay dp-overlay';
            el.innerHTML = `
            <div class="dp-card" role="dialog" aria-modal="true" aria-label="Deploy ke Server">
                <div class="pandora-modal-header">
                    <div class="pandora-modal-title"><span class="modal-icon">${ICON.deploy}</span>Deploy ke Server</div>
                    <button type="button" class="pandora-modal-close dp-close" title="Tutup">${ICON.close}</button>
                </div>
                <div class="dp-main">
                    <section class="dp-files">
                        <div class="dp-sec-hd"><span>Hasil Build</span><em class="dp-root"></em><button type="button" class="dp-icon-btn dp-refresh" title="Muat ulang daftar">${ICON.refresh}</button></div>
                        <div class="dp-list-head"><span></span><span>Nama</span><span>Dibuat</span><span>Ukuran</span></div>
                        <div class="dp-list"></div>
                    </section>
                    <section class="dp-server">
                        <div class="dp-sec-hd"><span>Server</span><i class="dp-pill"></i></div>
                        <div class="dp-fields">
                            <label class="dp-field dp-f-host"><span>Alamat IP / domain</span><input class="dp-in dp-host" placeholder="43.173.22.88" spellcheck="false" autocomplete="off"></label>
                            <label class="dp-field dp-f-user"><span>User</span><input class="dp-in dp-user" placeholder="ubuntu" spellcheck="false" autocomplete="off"></label>
                            <label class="dp-field dp-f-port"><span>Port</span><input class="dp-in dp-port" inputmode="numeric" placeholder="22"></label>
                        </div>
                        <div class="dp-row"><button type="button" class="btn-compact dp-test">Simpan &amp; Tes Koneksi</button><span class="dp-conn-msg"></span></div>
                        <div class="dp-setup" hidden>
                            <div class="dp-step"><b>1</b><div>Buat kunci SSH khusus Studio.<div class="dp-row"><button type="button" class="btn-compact dp-keygen">Buat Kunci</button></div></div></div>
                            <div class="dp-step"><b>2</b><div>Jalankan sekali di Terminal (Windows: PowerShell), lalu ketik password VPS saat diminta (password tidak lewat Studio):
                                <div class="dp-code"><code class="dp-cmd"></code><button type="button" class="dp-icon-btn dp-copy" title="Salin">${ICON.copy}</button></div></div></div>
                            <div class="dp-step"><b>3</b><div>Klik <b>Simpan &amp; Tes Koneksi</b>.</div></div>
                        </div>
                        <div class="dp-info" hidden></div>
                        <div class="dp-sec-hd dp-sub"><span>Game di server</span></div>
                        <div class="dp-remote"><div class="dp-empty">Tes koneksi untuk melihat isi server.</div></div>
                    </section>
                </div>
                <div class="dp-foot">
                    <div class="dp-opts">
                        <label class="dp-field"><span>Domain <i>(opsional)</i></span><input class="dp-in dp-domain" placeholder="kosongkan = lewat IP" spellcheck="false" autocomplete="off"></label>
                        <label class="dp-field"><span>Email HTTPS <i>(opsional, perlu domain)</i></span><input class="dp-in dp-email" placeholder="untuk sertifikat Let's Encrypt" spellcheck="false" autocomplete="off"></label>
                        <button type="button" class="dp-go" disabled><span class="dp-go-ico">${ICON.deploy}</span><span class="dp-go-txt">Pilih build</span></button>
                    </div>
                    <div class="dp-progress" hidden>
                        <div class="dp-bar"><i></i></div>
                        <div class="dp-plabel"><span class="dp-step-label"></span><span class="dp-pct"></span></div>
                        <details class="dp-logbox"><summary>Log server</summary><pre class="dp-log"></pre></details>
                        <div class="dp-result" hidden></div>
                    </div>
                </div>
            </div>`;
            document.body.appendChild(el);
            this.el = el;
            const q = (s) => el.querySelector(s);
            this.ui = {
                list: q('.dp-list'), root: q('.dp-root'), pill: q('.dp-pill'), host: q('.dp-host'), user: q('.dp-user'), port: q('.dp-port'),
                connMsg: q('.dp-conn-msg'), setup: q('.dp-setup'), cmd: q('.dp-cmd'), info: q('.dp-info'), remote: q('.dp-remote'),
                domain: q('.dp-domain'), email: q('.dp-email'), go: q('.dp-go'), goTxt: q('.dp-go-txt'), progress: q('.dp-progress'),
                bar: q('.dp-bar i'), stepLabel: q('.dp-step-label'), pct: q('.dp-pct'), log: q('.dp-log'), logbox: q('.dp-logbox'), result: q('.dp-result'),
                test: q('.dp-test'), keygen: q('.dp-keygen')
            };
            q('.dp-close').addEventListener('click', () => this.close());
            el.addEventListener('mousedown', (e) => { if (e.target === el && !this.busy) this.close(); });
            q('.dp-refresh').addEventListener('click', () => this.refresh());
            this.ui.test.addEventListener('click', () => this.saveAndTest());
            this.ui.keygen.addEventListener('click', () => this.keygen());
            q('.dp-copy').addEventListener('click', (e) => this.copy(this.ui.cmd.textContent, e.currentTarget));
            this.ui.go.addEventListener('click', () => this.deploy());
            this.ui.list.addEventListener('click', (e) => {
                const row = e.target.closest('.dp-item');
                if (!row || this.busy) return;
                this.sel = row.dataset.slug;
                this.renderList();
                this.renderGo();
            });
            [this.ui.host, this.ui.user, this.ui.port].forEach(inp => inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.saveAndTest(); }));
            el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.busy) this.close(); e.stopPropagation(); });
        },

        async open() {
            this.build();
            this.el.classList.add('active');
            await this.refresh();
            if (this.st.config.host && this.st.hasKey && this.conn === 'unknown') this.test();
        },
        close() {
            if (this.busy) return;
            this.el.classList.remove('active');
        },

        async refresh() {
            try {
                const r = await api('status');
                Object.assign(this.st, r);
                if (!this.sel || !this.st.builds.some(b => b.slug === this.sel)) this.sel = this.st.builds.length ? this.st.builds[0].slug : null;
                const c = this.st.config;
                if (document.activeElement !== this.ui.host) this.ui.host.value = c.host || '';
                if (document.activeElement !== this.ui.user) this.ui.user.value = c.user || 'ubuntu';
                if (document.activeElement !== this.ui.port) this.ui.port.value = c.port || 22;
            } catch (err) {
                this.connMsg = err.message; this.conn = 'error';
            }
            this.render();
        },

        render() { this.renderList(); this.renderServer(); this.renderGo(); },

        renderList() {
            const u = this.ui, live = new Set((this.server && this.server.games || []).map(g => g.slug));
            u.root.textContent = this.st.buildsRoot || '';
            u.root.title = this.st.buildsRoot || '';
            if (!this.st.builds.length) {
                u.list.innerHTML = '<div class="dp-empty">Belum ada hasil build. Klik <b>Generate Game</b> dulu.</div>';
                return;
            }
            u.list.innerHTML = this.st.builds.map(b => {
                const onServer = live.has(b.slug);
                const remote = onServer ? this.server.games.find(g => g.slug === b.slug) : null;
                const stale = remote && remote.generatedAt && remote.generatedAt !== b.generatedAt;
                return `<button type="button" class="dp-item${b.slug === this.sel ? ' on' : ''}" data-slug="${esc(b.slug)}">
                    <span class="dp-ico">${ICON.folder}</span>
                    <span class="dp-name"><span class="dp-nline"><b>${esc(b.name)}</b>${onServer ? `<i class="dp-badge${stale ? ' stale' : ''}" title="${stale ? 'Versi di server lebih lama dari build ini' : 'Versi ini sudah ada di server'}">${stale ? 'Server: versi lama' : 'Di server'}</i>` : ''}</span><em>${esc(b.slug)} · ${b.stageCount} stage · ${b.files} file</em></span>
                    <span class="dp-date">${esc(fmtDate(b.generatedAt))}</span>
                    <span class="dp-size">${b.sizeMB} MB</span>
                </button>`;
            }).join('');
        },

        renderServer() {
            const u = this.ui;
            const pill = { unknown: ['Belum dites', ''], testing: ['Menghubungkan…', 'wait'], ok: ['Terhubung', 'ok'], error: ['Tidak terhubung', 'bad'] }[this.conn];
            u.pill.textContent = pill[0];
            u.pill.className = 'dp-pill ' + pill[1];
            u.connMsg.textContent = this.connMsg;
            u.connMsg.className = 'dp-conn-msg' + (this.conn === 'error' ? ' bad' : '');
            u.test.disabled = this.conn === 'testing' || this.busy;
            // langkah pemasangan kunci tampil sampai koneksi berhasil
            u.setup.hidden = this.conn === 'ok';
            u.keygen.disabled = this.st.hasKey;
            u.keygen.textContent = this.st.hasKey ? 'Kunci sudah ada' : 'Buat Kunci';
            u.cmd.textContent = this.st.installCommand || (this.st.hasKey ? 'Simpan alamat server dulu.' : 'Buat kunci dulu.');
            const s = this.server;
            u.info.hidden = !s;
            if (s) {
                u.info.innerHTML = [
                    ['Sistem', s.os || '-'],
                    ['sudo', s.sudo ? 'tanpa password ✓' : '<b class="bad">butuh password ✗</b>'],
                    ['nginx', s.nginx || 'belum terpasang (otomatis saat deploy)'],
                    ['Node.js', s.node && s.node !== '-' ? s.node : 'belum terpasang (otomatis saat deploy)'],
                    ['Disk', s.disk || '-']
                ].map(([k, v]) => `<span>${k}</span><span>${v.includes('<b') ? v : esc(v)}</span>`).join('');
                u.remote.innerHTML = s.games.length ? s.games.map(g => `<div class="dp-rgame">
                        <span class="dp-ico">${ICON.server}</span>
                        <span class="dp-name"><b>${esc(g.name)}</b><em>${esc(g.slug)} · ${esc(fmtDate(g.generatedAt))}</em></span>
                        <i class="dp-badge ${g.enabled ? '' : 'off'}">${g.enabled ? (g.serverName && g.serverName !== '_' ? esc(g.serverName) : 'Aktif via IP') : 'Nonaktif'}</i>
                    </div>`).join('') : '<div class="dp-empty">Server masih kosong.</div>';
            }
        },

        renderGo() {
            const u = this.ui, b = this.st.builds.find(x => x.slug === this.sel);
            const ready = !!b && this.conn === 'ok' && this.server && this.server.sudo && !this.busy;
            u.go.disabled = !ready;
            u.goTxt.textContent = this.busy ? 'Sedang deploy…' : (b ? 'Deploy ' + b.name : 'Pilih build');
            u.go.title = !b ? 'Pilih build di daftar kiri' : (this.conn !== 'ok' ? 'Hubungkan server dulu' : (this.server && !this.server.sudo ? 'User server butuh sudo tanpa password' : ''));
            [u.domain, u.email].forEach(i => { i.disabled = this.busy; });
        },

        async saveAndTest() {
            if (this.busy) return;
            try {
                const r = await api('save', { host: this.ui.host.value.trim(), user: this.ui.user.value.trim() || 'ubuntu', port: parseInt(this.ui.port.value, 10) || 22 });
                this.st.config = r.config;
                this.st.installCommand = r.installCommand;
            } catch (err) {
                this.conn = 'error'; this.connMsg = err.message; this.render(); return;
            }
            if (!this.st.hasKey) { this.conn = 'error'; this.connMsg = 'Buat kunci SSH dulu (langkah 1).'; this.render(); return; }
            this.test();
        },

        async test() {
            this.conn = 'testing'; this.connMsg = ''; this.render();
            try {
                const r = await api('test');
                this.server = r.server;
                this.conn = 'ok';
                this.connMsg = r.server.sudo ? '' : 'User ini tidak bisa sudo tanpa password.';
            } catch (err) {
                this.server = null;
                this.conn = 'error';
                this.connMsg = err.message;
            }
            this.render();
        },

        async keygen() {
            try {
                const r = await api('keygen');
                this.st.hasKey = true;
                this.st.publicKey = r.publicKey;
                this.st.installCommand = r.installCommand;
                this.connMsg = '';
            } catch (err) { this.connMsg = err.message; this.conn = 'error'; }
            this.render();
        },

        copy(text, btn) {
            if (!text) return;
            const ok = () => { btn.classList.add('done'); setTimeout(() => btn.classList.remove('done'), 1200); };
            if (navigator.clipboard) navigator.clipboard.writeText(text).then(ok, () => {});
        },

        async deploy() {
            const b = this.st.builds.find(x => x.slug === this.sel);
            if (!b || this.busy) return;
            const u = this.ui;
            this.busy = true;
            this.renderGo(); this.renderServer();
            u.progress.hidden = false;
            u.result.hidden = true;
            u.log.textContent = '';
            u.logbox.open = false;
            this.setProgress(0, 'Memulai');
            let result = null;
            try {
                const res = await fetch('api/deploy.php', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ action: 'deploy', slug: b.slug, domain: u.domain.value.trim(), email: u.email.value.trim() })
                });
                const reader = res.body.getReader();
                const decoder = new TextDecoder();
                let pending = '';
                const handle = (line) => {
                    if (!line.trim()) return;
                    let d;
                    try { d = JSON.parse(line); } catch (_) { this.appendLog(line); return; }
                    if (d.progress !== undefined) this.setProgress(d.progress, d.label);
                    else if (d.log !== undefined) this.appendLog(d.log);
                    else result = d;
                };
                for (;;) {
                    const { value, done } = await reader.read();
                    if (done) break;
                    pending += decoder.decode(value, { stream: true });
                    const lines = pending.split('\n');
                    pending = lines.pop();
                    lines.forEach(handle);
                }
                handle(pending);
            } catch (err) {
                result = { success: false, error: err.message };
            }
            this.busy = false;
            u.result.hidden = false;
            if (result && result.success) {
                u.result.className = 'dp-result ' + (result.reachable ? 'ok' : 'warn');
                u.result.innerHTML = (result.reachable ? '✓ Game sudah online di ' : '⚠ Terpasang di ') +
                    `<a href="${esc(result.url)}" target="_blank" rel="noopener">${esc(result.url)}</a>` +
                    (result.note ? `<div>${esc(result.note)}</div>` : '');
            } else {
                u.result.className = 'dp-result bad';
                u.result.textContent = '✗ ' + ((result && result.error) || 'Deploy gagal.');
                u.logbox.open = true;
                this.ui.bar.parentElement.classList.add('bad');
            }
            await this.test();
            await this.refresh();
        },

        setProgress(v, label) {
            const p = Math.max(0, Math.min(1, v || 0));
            this.ui.bar.parentElement.classList.remove('bad');
            this.ui.bar.style.width = (p * 100).toFixed(1) + '%';
            this.ui.pct.textContent = Math.round(p * 100) + '%';
            if (label) this.ui.stepLabel.textContent = label;
        },
        appendLog(line) {
            const pre = this.ui.log;
            const stick = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 4;
            pre.textContent += line + '\n';
            if (pre.textContent.length > 60000) pre.textContent = pre.textContent.slice(-40000);
            if (stick) pre.scrollTop = pre.scrollHeight;
        }
    };
    window.DeployPanel = DeployPanel;

    const btn = document.getElementById('btn-open-deploy');
    if (btn) btn.addEventListener('click', () => DeployPanel.open());
})();
