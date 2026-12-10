/* Fox procedural sound controller */
class FoxSoundController {
    constructor() {
        this.ctx = null;
        this.initialized = false;
        this.muted = false;
    }
    init() {
        if (this.initialized) return;
        try {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            this.ctx = new AudioContext();
            this.initialized = true;
        } catch (e) {
            console.warn("AudioContext not supported");
        }
    }
    // posisi pemain lokal untuk suara rekaman 3D
    playerPos() {
        const w = window.wolfCharacter;
        return w && w.root ? w.root.position : null;
    }
    // bank suara rekaman (assets/sfx) bila sampelnya ada; sintesis di bawah hanya cadangan
    sfx() { return window.PandoraSFX || null; }
    inMenu() { const S = this.sfx(); return !!(S && S.isInMenu && S.isInMenu()); }
    playJump() {
        if (this.inMenu()) return;
        const S = this.sfx();
        if (S && (S.play('jump', { pos: this.playerPos(), ref: 4 }) | S.footstep(this.playerPos(), 1.3))) return;
        if (this.muted || !this.ctx) return;
        this.init();
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        const filter = this.ctx.createBiquadFilter();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(380, now + 0.18);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(900, now);
        gain.gain.setValueAtTime(0.25, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.24);
    }
    playLand(opt) {
        if (this.inMenu()) return;
        const S = this.sfx();
        if (S) {
            if (opt && opt.breath) { if (S.play('player_breath', { vol: 0.8 })) return; }
            else if (S.land(this.playerPos(), 1)) return;
        }
        if (this.muted || !this.ctx) return;
        this.init();
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const now = this.ctx.currentTime;
        const bufferSize = this.ctx.sampleRate * 0.12;
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.3));
        }
        const noise = this.ctx.createBufferSource();
        noise.buffer = buffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(260, now);
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.35, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.12);
        noise.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        noise.start(now);
    }
    playHowl() {
        if (this.inMenu() || this.muted || !this.ctx) return;
        this.init();
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        const filter = this.ctx.createBiquadFilter();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(280, now);
        osc.frequency.exponentialRampToValueAtTime(560, now + 0.45);
        osc.frequency.exponentialRampToValueAtTime(510, now + 1.2);
        osc.frequency.exponentialRampToValueAtTime(220, now + 2.3);
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(600, now);
        filter.Q.setValueAtTime(2.5, now);
        gain.gain.setValueAtTime(0.01, now);
        gain.gain.exponentialRampToValueAtTime(0.35, now + 0.3);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 2.4);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 2.45);
    }
    // opt.cycle: ketukan berirama lama dari fisika; diabaikan bila langkah rekaman aktif (langkah dari kontak telapak kaki)
    playFootstep(opt) {
        if (this.inMenu()) return;
        const S = this.sfx();
        if (S && S.stepsReady()) {
            if (!(opt && opt.cycle)) S.footstep(this.playerPos(), 1.2);
            return;
        }
        if (this.muted || !this.ctx) return;
        this.init();
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(85, now);
        osc.frequency.exponentialRampToValueAtTime(35, now + 0.05);
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.06);
    }
    playSplash(opt) {
        if (this.inMenu()) return;
        const S = this.sfx();
        if (S && S.play((opt && opt.small) ? 'water_splash_small' : 'water_splash', { pos: (opt && opt.pos) || this.playerPos(), vol: (opt && opt.vol) || 1, ref: 6 })) return;
        if (this.muted || !this.ctx) return;
        this.init();
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const now = this.ctx.currentTime;
        // 1. Water impact noise burst
        const bufferSize = Math.floor(this.ctx.sampleRate * 0.28);
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
        }
        const noise = this.ctx.createBufferSource();
        noise.buffer = buffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(800, now);
        filter.frequency.exponentialRampToValueAtTime(320, now + 0.25);
        filter.Q.setValueAtTime(1.8, now);
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.42, now);
        gain.gain.exponentialRampToValueAtTime(0.01, now + 0.26);
        noise.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        noise.start(now);

        // 2. Bubble pop tone
        const osc = this.ctx.createOscillator();
        const oscGain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(260, now);
        osc.frequency.exponentialRampToValueAtTime(680, now + 0.08);
        oscGain.gain.setValueAtTime(0.18, now);
        oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.connect(oscGain);
        oscGain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.14);
    }
    // gemerisik semak dimatikan (dianggap mengganggu); tetap ada agar pemanggil lama aman
    playBushRustle() {}
}
const foxSoundFX = new FoxSoundController();
