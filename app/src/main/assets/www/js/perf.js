/* Gambit Chess — adaptive rendering budget.

   Cheap Android phones can render the same DOM with the same colours, but
   blur filters, per-piece drop shadows and infinite box-shadow animations are
   disproportionately expensive there.  This module marks the document with
   `perf-low` only when the device is weak (or when a short real-frame probe
   proves it), so strong devices keep the full visual treatment. */
(function (global) {
  'use strict';

  const STORE_KEY = 'gambit_perf_low';
  const state = {
    low: false,
    source: 'default',
    cores: 0,
    memory: 0,
    measured: null,
    probeDone: false
  };
  const root = global.document && global.document.documentElement;

  function classify(cores, memory) {
    const c = Number(cores) || 8;
    const m = Number(memory) || 8;
    return { low: c <= 4 || m <= 3, cores: c, memory: m };
  }

  function storedLow() {
    try {
      return !!(global.localStorage && global.localStorage.getItem(STORE_KEY) === '1');
    } catch (e) {
      return false;
    }
  }

  function rememberLow() {
    try {
      if (global.localStorage) global.localStorage.setItem(STORE_KEY, '1');
    } catch (e) {}
  }

  function apply(low, source) {
    state.low = !!low;
    state.source = source || 'device';
    if (root) {
      root.classList.toggle('perf-low', state.low);
      root.dataset.perf = state.low ? 'low' : 'high';
    }
    return state;
  }

  function detect() {
    const nav = global.navigator || {};
    const verdict = classify(nav.hardwareConcurrency, nav.deviceMemory);
    state.cores = verdict.cores;
    state.memory = verdict.memory;
    if (verdict.low) return apply(true, 'device');
    if (storedLow()) return apply(true, 'stored');
    return apply(false, 'device');
  }

  // Measure real frames after a move.  A device that is merely idle can hit
  // 60 fps even when it struggles to paint a board, so this is called from the
  // game screen right after the piece animation starts, not during startup.
  function startFrameProbe(options) {
    if (state.low || state.probeDone) return false;
    if (!global.requestAnimationFrame) return false;
    if (global.document && global.document.hidden) return false;
    const opts = options || {};
    const duration = Math.max(400, Number(opts.duration) || 1000);
    const slowFrame = Math.max(22, Number(opts.slowFrame) || 30);
    const maxSlowRatio = Number(opts.maxSlowRatio) || 0.28;
    state.probeDone = true;
    state.measured = null;
    let start = 0;
    let last = 0;
    let frames = 0;
    let slow = 0;
    let total = 0;
    let guard = 0;
    const finish = () => {
      if (guard) {
        global.clearTimeout(guard);
        guard = 0;
      }
    };
    const step = (now) => {
      if (global.document && global.document.hidden) {
        finish();
        state.measured = { frames, slow, average: 0, aborted: true };
        state.probeDone = false;
        return;
      }
      if (!start) {
        start = now;
        last = now;
        global.requestAnimationFrame(step);
        return;
      }
      const dt = now - last;
      last = now;
      if (dt > 0 && dt < 250) {
        frames++;
        total += dt;
        if (dt > slowFrame) slow++;
      }
      if (now - start < duration) {
        global.requestAnimationFrame(step);
        return;
      }
      finish();
      const average = frames ? total / frames : 0;
      state.measured = { frames, slow, average: Math.round(average * 10) / 10 };
      if (frames < 8) {
        // The tab was throttled before we could judge it; try again on a
        // later move instead of leaving the probe permanently disabled.
        state.probeDone = false;
        return;
      }
      if (slow / frames > maxSlowRatio || average > slowFrame * 0.82) {
        apply(true, 'measured');
        rememberLow();
      }
    };
    // If requestAnimationFrame is throttled and never calls step at all, do
    // not let a single bad moment block every future probe.
    guard = global.setTimeout(() => {
      guard = 0;
      if (!state.measured) state.probeDone = false;
    }, duration + 2000);
    global.requestAnimationFrame(step);
    return true;
  }

  const api = { state, classify, detect, apply, startFrameProbe };
  global.GambitPerf = api;
  detect();
})(typeof window !== 'undefined' ? window : globalThis);
