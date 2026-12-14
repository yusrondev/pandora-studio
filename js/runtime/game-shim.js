/* Pengganti tipis fungsi editor yang masih dipanggil kode gameplay. */
function saveState() {}
function updateEditorUI() {}
// PandoraToast tetap kosong: isinya juga memuat pesan editor/pengembang yang tidak boleh
// muncul ke pemain. Pesan untuk pemain dikirim lewat PandoraNotice.
const PandoraToast = { show() {} };
window.PandoraNotice = {
    box: null,
    show(message, type = 'info', duration = 3800) {
        if (!message || !document.body) return;
        if (!this.box || !this.box.isConnected) {
            this.box = document.createElement('div');
            this.box.id = 'pandora-notice';
            this.box.setAttribute('role', 'status');
            document.body.appendChild(this.box);
        }
        // pesan yang sama tidak ditumpuk, cukup diperpanjang; paling banyak tiga sekaligus
        let item = Array.from(this.box.children).find(node => node.textContent === message);
        if (!item) {
            item = document.createElement('div');
            item.textContent = message;
            this.box.appendChild(item);
            while (this.box.children.length > 3) this.box.firstChild.remove();
        }
        item.className = 'pn-' + type;
        clearTimeout(item.hideTimer);
        item.hideTimer = setTimeout(() => item.remove(), duration);
    }
};
