/* Gambit Chess — tiny synthesized sound engine (no audio assets). */
(function (global) {
  'use strict';
  class Sound {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.volume = 0.5;
    }
    ensure() {
      if (!this.enabled) return null;
      if (!this.ctx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (!AC) return null;
        try { this.ctx = new AC(); } catch (e) { return null; }
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }
    _tone(freq, dur, type, gain, when, slideTo) {
      const ctx = this.ensure();
      if (!ctx) return;
      const t = ctx.currentTime + (when || 0);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime((gain == null ? .15 : gain) * this.volume, t + .006);
      g.gain.exponentialRampToValueAtTime(.0001, t + dur);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(t); osc.stop(t + dur + .02);
    }
    _noise(dur, gain, when, filterFreq) {
      const ctx = this.ensure();
      if (!ctx) return;
      const t = ctx.currentTime + (when || 0);
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = filterFreq || 1100;
      const g = ctx.createGain();
      g.gain.value = gain == null ? .1 : gain * this.volume;
      src.connect(filter); filter.connect(g); g.connect(ctx.destination);
      src.start(t);
    }
    move() { this._noise(.06, .28, 0, 1400); this._tone(170, .075, 'sine', .12); }
    capture() { this._noise(.09, .5, 0, 700); this._tone(90, .12, 'sine', .2, 0, 60); }
    castle() { this._noise(.06, .25, 0, 1300); this._noise(.06, .22, .08, 1100); }
    check() { this._tone(880, .1, 'triangle', .1); this._tone(1174, .14, 'triangle', .1, .09); }
    promote() { this._tone(523, .12, 'sine', .12); this._tone(659, .12, 'sine', .12, .08); this._tone(784, .18, 'sine', .12, .16); }
    win() { [523, 659, 784, 1046].forEach((f, i) => this._tone(f, .25, 'sine', .11, i * .09)); }
    lose() { [330, 294, 247].forEach((f, i) => this._tone(f, .3, 'triangle', .08, i * .1)); }
    draw() { this._tone(440, .16, 'sine', .08); this._tone(392, .24, 'sine', .08, .12); }
    solved() { [659, 784, 988, 1319].forEach((f, i) => this._tone(f, .16, 'sine', .09, i * .06)); }
    wrong() { this._tone(220, .12, 'sawtooth', .06, 0, 170); }
    click() { this._tone(700, .035, 'sine', .025); }
    lowTime() { this._tone(1000, .06, 'square', .04); }
  }
  global.GambitSound = new Sound();
})(window);
