/* Pulse Wars AR — Procedural Web Audio Synthesizer */
(function () {
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.noiseBuf = null;
    }

    unlock() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this._buildNoise();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    _buildNoise() {
      const len = this.ctx.sampleRate * 1.2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }

    _ready() {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return false;
      return true;
    }

    playLaser(weaponId) {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.connect(gain);
      gain.connect(this.ctx.destination);

      if (weaponId === 'pulse') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(1180 + Math.random() * 140, t);
        osc.frequency.exponentialRampToValueAtTime(240, t + 0.085);
        gain.gain.setValueAtTime(0.11, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
        osc.start(t);
        osc.stop(t + 0.095);
      } else if (weaponId === 'rail') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(620, t);
        osc.frequency.exponentialRampToValueAtTime(95, t + 0.28);
        gain.gain.setValueAtTime(0.24, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.30);
        osc.start(t);
        osc.stop(t + 0.31);

        const hi = this.ctx.createOscillator();
        const hg = this.ctx.createGain();
        hi.type = 'sine';
        hi.frequency.setValueAtTime(2100, t);
        hi.frequency.exponentialRampToValueAtTime(520, t + 0.16);
        hg.gain.setValueAtTime(0.11, t);
        hg.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        hi.connect(hg); hg.connect(this.ctx.destination);
        hi.start(t); hi.stop(t + 0.19);
      } else if (weaponId === 'scatter') {
        // Punchy EMP shotgun thump + crack
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(280, t);
        osc.frequency.exponentialRampToValueAtTime(52, t + 0.19);
        gain.gain.setValueAtTime(0.24, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        osc.start(t); osc.stop(t + 0.21);
        if (this.noiseBuf) {
          const ns = this.ctx.createBufferSource();
          ns.buffer = this.noiseBuf;
          const nf = this.ctx.createBiquadFilter();
          nf.type = 'bandpass';
          nf.frequency.setValueAtTime(1400, t);
          nf.frequency.exponentialRampToValueAtTime(380, t + 0.14);
          const ng = this.ctx.createGain();
          ng.gain.setValueAtTime(0.2, t);
          ng.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
          ns.connect(nf); nf.connect(ng); ng.connect(this.ctx.destination);
          ns.start(t); ns.stop(t + 0.17);
        }
      } else {
        // Viper crisp laser zap
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(920 + Math.random() * 80, t);
        osc.frequency.exponentialRampToValueAtTime(175, t + 0.13);
        const filt = this.ctx.createBiquadFilter();
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(3400, t);
        filt.frequency.exponentialRampToValueAtTime(600, t + 0.13);
        osc.disconnect();
        osc.connect(filt); filt.connect(gain);
        gain.gain.setValueAtTime(0.15, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        osc.start(t);
        osc.stop(t + 0.145);
      }
    }

    playEnemyShot(distance = 12) {
      if (!this._ready()) return;
      const vol = Math.max(0.015, Math.min(0.09, 0.45 / (distance + 3)));
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(520 + Math.random() * 120, t);
      osc.frequency.exponentialRampToValueAtTime(140, t + 0.08);
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      osc.connect(gain); gain.connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.09);
    }

    playHit(crit = false) {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(crit ? 1560 : 980, t);
      osc.frequency.exponentialRampToValueAtTime(crit ? 2200 : 1240, t + 0.06);
      gain.gain.setValueAtTime(crit ? 0.18 : 0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.075);
      osc.connect(gain); gain.connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.08);
    }

    playTag() {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      [660, 880, 1320].forEach((f, i) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, t + i * 0.045);
        g.gain.setValueAtTime(0.14, t + i * 0.045);
        g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.045 + 0.16);
        osc.connect(g); g.connect(this.ctx.destination);
        osc.start(t + i * 0.045); osc.stop(t + i * 0.045 + 0.17);
      });
    }

    playHurt() {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(55, t + 0.15);
      g.gain.setValueAtTime(0.2, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
      osc.connect(g); g.connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.18);
    }

    playOverheat() {
      if (!this._ready() || !this.noiseBuf) return;
      const t = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(2200, t);
      filt.frequency.exponentialRampToValueAtTime(600, t + 0.55);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
      src.connect(filt); filt.connect(g); g.connect(this.ctx.destination);
      src.start(t); src.stop(t + 0.62);
    }

    playCooldown() {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1400, t);
      osc.frequency.exponentialRampToValueAtTime(420, t + 0.25);
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(g); g.connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.3);
      if (this.noiseBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const filt = this.ctx.createBiquadFilter();
        filt.type = 'highpass';
        filt.frequency.setValueAtTime(2800, t);
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.08, t);
        ng.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        src.connect(filt); filt.connect(ng); ng.connect(this.ctx.destination);
        src.start(t); src.stop(t + 0.26);
      }
    }

    playFlashbang() {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      if (this.noiseBuf) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.28, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        src.connect(g); g.connect(this.ctx.destination);
        src.start(t); src.stop(t + 0.3);
      }
      const ring = this.ctx.createOscillator();
      const rg = this.ctx.createGain();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(3200, t);
      rg.gain.setValueAtTime(0.06, t);
      rg.gain.exponentialRampToValueAtTime(0.0005, t + 0.7);
      ring.connect(rg); rg.connect(this.ctx.destination);
      ring.start(t); ring.stop(t + 0.72);
    }

    playMedkit(mega = false) {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      const notes = mega ? [523, 659, 784, 1046, 1318] : [523, 659, 784];
      notes.forEach((f, i) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t + i * 0.06);
        g.gain.setValueAtTime(0.15, t + i * 0.06);
        g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.06 + 0.28);
        osc.connect(g); g.connect(this.ctx.destination);
        osc.start(t + i * 0.06); osc.stop(t + i * 0.06 + 0.3);
      });
    }

    playShield() {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, t);
      osc.frequency.exponentialRampToValueAtTime(980, t + 0.24);
      g.gain.setValueAtTime(0.14, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.27);
      osc.connect(g); g.connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.28);
    }

    playBossSiren() {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      for (let i = 0; i < 2; i++) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        const st = t + i * 0.38;
        osc.frequency.setValueAtTime(220, st);
        osc.frequency.linearRampToValueAtTime(420, st + 0.18);
        osc.frequency.linearRampToValueAtTime(190, st + 0.36);
        const filt = this.ctx.createBiquadFilter();
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(900, st);
        g.gain.setValueAtTime(0.16, st);
        g.gain.exponentialRampToValueAtTime(0.001, st + 0.37);
        osc.connect(filt); filt.connect(g); g.connect(this.ctx.destination);
        osc.start(st); osc.stop(st + 0.38);
      }
    }

    playLoot() {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      [392, 523, 659, 784, 1046].forEach((f, i) => {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, t + i * 0.08);
        g.gain.setValueAtTime(0.14, t + i * 0.08);
        g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.08 + 0.38);
        osc.connect(g); g.connect(this.ctx.destination);
        osc.start(t + i * 0.08); osc.stop(t + i * 0.08 + 0.4);
      });
    }

    playClick() {
      if (!this._ready()) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(760, t);
      g.gain.setValueAtTime(0.07, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      osc.connect(g); g.connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.05);
    }
  }

  window.PW_AUDIO = new SoundEngine();
})();
