/* =========================================================
   GERAKAN TOMBOL PAD SAAT TANGAN KOSONG
   Bila hero aktif punya hero/<folder>/square.fbx, triangle.fbx, atau circle.fbx, tombol kotak /
   segitiga / lingkaran memutar klip itu (sekali jalan) selama tangan kosong: tidak memegang joran
   maupun senjata. Hero tanpa file tersebut tetap memakai pukul / tendang / dodge seperti biasa.

   - File didaftarkan otomatis oleh api/heroes.php sebagai klip ekstra bernama square/triangle/circle.
   - Keyboard: klik kiri = kotak, klik kanan = segitiga, Q = lingkaran (sama seperti pemetaan serangan).
   - Klip menimpa animasi lain lewat castAction (seperti dodge), lalu berbaur kembali ke idle.
   - Menekan arah gerak atau melompat membatalkan gerakan; tombol yang sama ditekan lagi = ulang dari awal.
   ========================================================= */
const PAD_MOVE_KEYS = ['square', 'triangle', 'circle'];
const PAD_MOVE_BLEND_OUT = 0.22;    // Detik terakhir klip berbaur kembali ke idle

const PandoraPadMoves = {
    active: null,        // Nama klip yang sedang diputar
    time: 0,

    character() {
        return (typeof wolfCharacter !== 'undefined' && wolfCharacter) ? wolfCharacter : window.wolfCharacter;
    },

    // Tangan kosong = tidak memegang joran dan tidak memegang senjata/item
    isEmptyHand() {
        if (window.PandoraFishing && PandoraFishing.equipped) return false;
        if (typeof ItemSystem !== 'undefined' && ItemSystem.equippedItem) return false;
        return true;
    },

    // Hero aktif punya klip untuk tombol ini dan sedang tangan kosong
    handles(key) {
        const c = this.character();
        return !!(c && c.actions && c.actions[key] && this.isEmptyHand());
    },

    canStart(c) {
        if (typeof isPlayMode === 'undefined' || !isPlayMode) return false;
        if (!c || !c.root || !c.mixer || c.isDead || c.isJumping || c.isTakingHit) return false;
        if (typeof PlayerHealthState !== 'undefined' && PlayerHealthState.isDead) return false;
        if (window.PandoraUltimateCasting || window.PandoraGamePaused || window.PandoraFishingBusy) return false;
        if (typeof CinematicPlayer !== 'undefined' && CinematicPlayer.active) return false;
        if (window.PandoraBackflip && PandoraBackflip.active) return false;
        if (window.PandoraDodge && PandoraDodge.isBusy(c)) return false;
        // Pose lain yang sedang menimpa (jutsu, rage) tidak boleh dipotong
        const own = this.active && c.castAction === c.actions[this.active];
        return !(c.castAction && !own && c.castTarget);
    },

    // Dipanggil dari tombol. true = tombol ditangani di sini (aksi bawaan tidak dijalankan).
    request(key) {
        if (!this.handles(key)) return false;
        const c = this.character();
        if (!this.canStart(c)) return true; // Tetap ditelan: tangan kosong tidak memukul dengan klip pengganti
        this.start(c, key);
        return true;
    },

    start(c, key) {
        if (this.active && this.active !== key) this.stop(c, true);
        if (c.isPunching && typeof c.cancelPunch === 'function') c.cancelPunch();
        if (c.isKicking && typeof c.cancelKick === 'function') c.cancelKick();
        if (c.isBlocking && typeof c.stopBlock === 'function') c.stopBlock();

        const action = c.actions[key];
        action.reset();
        if (typeof action.stopFading === 'function') action.stopFading();
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        action.timeScale = 1;
        action.enabled = true;
        action.play();

        c.castAction = action;
        c.castTarget = 1;
        c.castWeight = Math.max(c.castWeight || 0, 0.35);
        c.idleTimer = 0;
        c.activeIdleKey = null;
        c.idleCycleTimer = 0;

        this.active = key;
        this.time = 0;
    },

    // hard = lepas seketika (ganti klip / reset); selain itu berbaur keluar
    stop(c, hard = false) {
        const key = this.active;
        this.active = null;
        if (!c || !key || !c.actions) return;
        const action = c.actions[key];
        if (c.castAction !== action) return;
        c.castTarget = 0;
        if (hard) {
            c.castWeight = 0;
            action.stop();
            c.castAction = null;
        }
    },

    // Dipanggil tiap frame dari fisika pemain. moving = ada input arah / lompat.
    update(dt, c, moving) {
        if (!this.active) return;
        const action = c && c.actions ? c.actions[this.active] : null;
        if (!action || c.castAction !== action || c.isDead || c.isTakingHit || !this.isEmptyHand()) {
            this.stop(c, !action || c.castAction !== action);
            return;
        }
        if (moving) {
            this.stop(c);
            return;
        }
        this.time += dt;
        if (this.time >= action.getClip().duration - PAD_MOVE_BLEND_OUT) this.stop(c);
    }
};
window.PandoraPadMoves = PandoraPadMoves;
