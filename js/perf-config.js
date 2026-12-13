/**
 * TinhMinhLaKey Performance Engine Configuration (Part B)
 * Central switches for all GPU & CPU optimizations.
 * Graceful fallback: toggling any flag false reverts seamlessly to standard main-thread logic.
 */
const PERF_TIER_STORAGE_KEY = 'tinhminh_perf_tier';

const PERF_CONFIG = {
  USE_WEB_WORKER: true,         // Offload LMS parser, SM-2, stats & bulk JSON to Web Worker
  KATEX_CACHE: true,            // LRU Map cache for KaTeX renderToString (up to 2000 items)
  CONTENT_VISIBILITY: true,     // content-visibility: auto + containment for offscreen bank cards
  COMPOSITOR_ONLY_ANIM: true,   // Restrict all animations to transform & opacity (GPU compositor)
  IDLE_PAUSE: true,             // Pause background animations & timers on 30s idle or hidden tab
  PERF_TIER_STORAGE_KEY,
  FPS_GOOD_THRESHOLD: 50,
  FPS_LOW_THRESHOLD: 40,
  FPS_LOW_CONSECUTIVE_WINDOWS: 2,
  FPS_WINDOW_MS: 800,
  FPS_INTERACTION_BURST_MS: 1000,
  FPS_MIN_SAMPLES_PER_WINDOW: 6,
  FPS_MAX_FRAME_DT_MS: 250,

  getPerfTierPreference(storage) {
    try {
      const store = storage ||
        (typeof localStorage !== 'undefined' ? localStorage : null) ||
        (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
      const raw = store && typeof store.getItem === 'function'
        ? store.getItem(PERF_TIER_STORAGE_KEY)
        : null;
      return (raw === 'lite' || raw === 'full' || raw === 'auto') ? raw : 'auto';
    } catch (_) {
      return 'auto';
    }
  },

  setPerfTierPreference(mode, storage) {
    const normalized = (mode === 'lite' || mode === 'full') ? mode : 'auto';
    try {
      const store = storage ||
        (typeof localStorage !== 'undefined' ? localStorage : null) ||
        (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
      if (store && typeof store.setItem === 'function') {
        store.setItem(PERF_TIER_STORAGE_KEY, normalized);
      }
    } catch (_) {}
    return normalized;
  },

  detectPerfTier(overrideOrEnv) {
    let mode;
    if (typeof overrideOrEnv === 'string') {
      mode = (overrideOrEnv === 'lite' || overrideOrEnv === 'full') ? overrideOrEnv : 'auto';
    } else if (overrideOrEnv && typeof overrideOrEnv === 'object' && typeof overrideOrEnv.mode === 'string') {
      mode = (overrideOrEnv.mode === 'lite' || overrideOrEnv.mode === 'full') ? overrideOrEnv.mode : 'auto';
    } else {
      mode = this.getPerfTierPreference(overrideOrEnv && overrideOrEnv.localStorage);
    }

    if (mode === 'lite' || mode === 'full') {
      return mode;
    }

    const defaultNav = typeof navigator !== 'undefined'
      ? navigator
      : (typeof window !== 'undefined' ? window.navigator : undefined);
    const nav = (overrideOrEnv && typeof overrideOrEnv === 'object')
      ? (overrideOrEnv.navigator || (
        ('hardwareConcurrency' in overrideOrEnv || 'deviceMemory' in overrideOrEnv || 'connection' in overrideOrEnv)
          ? overrideOrEnv
          : defaultNav
      ))
      : defaultNav;

    const mm = (overrideOrEnv && typeof overrideOrEnv === 'object' && typeof overrideOrEnv.matchMedia === 'function')
      ? overrideOrEnv.matchMedia
      : (typeof matchMedia === 'function'
        ? matchMedia
        : (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia.bind(window)
          : null));

    const cores = nav && Number(nav.hardwareConcurrency);
    const mem = nav && Number(nav.deviceMemory);
    let reducedMotion = Boolean(overrideOrEnv && typeof overrideOrEnv === 'object' && overrideOrEnv.reducedMotion === true);
    if (!reducedMotion && mm) {
      try {
        const mq = mm('(prefers-reduced-motion: reduce)');
        reducedMotion = Boolean(mq && mq.matches);
      } catch (_) {}
    }
    const saveData = Boolean(nav && nav.connection && nav.connection.saveData);
    const fpsDowngraded = Boolean(overrideOrEnv && typeof overrideOrEnv === 'object' && overrideOrEnv.fpsDowngraded === true);

    const isWeak = Boolean(
      (cores && cores <= 4) ||
      (mem && mem <= 4) ||
      reducedMotion ||
      saveData ||
      fpsDowngraded
    );
    return isWeak ? 'lite' : 'full';
  },

  createAutoFpsMonitor(options = {}) {
    const getMode = typeof options.getMode === 'function'
      ? options.getMode
      : () => this.getPerfTierPreference();
    const onDowngrade = typeof options.onDowngrade === 'function' ? options.onDowngrade : null;
    const raf = typeof options.requestAnimationFrame === 'function'
      ? options.requestAnimationFrame
      : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
    const caf = typeof options.cancelAnimationFrame === 'function'
      ? options.cancelAnimationFrame
      : (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
    const getNow = typeof options.now === 'function'
      ? options.now
      : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
    const isHidden = typeof options.isHidden === 'function'
      ? options.isHidden
      : () => (typeof document !== 'undefined' && Boolean(document.hidden));

    const windowMs = Number(options.windowMs) > 0 ? Number(options.windowMs) : this.FPS_WINDOW_MS;
    const interactionBurstMs = Number(options.interactionBurstMs) > 0 ? Number(options.interactionBurstMs) : this.FPS_INTERACTION_BURST_MS;
    const minSamplesPerWindow = Number(options.minSamplesPerWindow) > 0 ? Number(options.minSamplesPerWindow) : this.FPS_MIN_SAMPLES_PER_WINDOW;
    const maxFrameDtMs = Number(options.maxFrameDtMs) > 0 ? Number(options.maxFrameDtMs) : this.FPS_MAX_FRAME_DT_MS;
    const goodThreshold = Number(options.goodThreshold) > 0 ? Number(options.goodThreshold) : this.FPS_GOOD_THRESHOLD;
    const lowThreshold = Number(options.lowThreshold) > 0 ? Number(options.lowThreshold) : this.FPS_LOW_THRESHOLD;
    const consecutiveLowWindows = Number(options.consecutiveLowWindows) > 0 ? Number(options.consecutiveLowWindows) : this.FPS_LOW_CONSECUTIVE_WINDOWS;

    let rafId = null;
    let running = false;
    let lastInteractionMs = 0;
    let lastFrameMs = 0;
    let windowStartMs = 0;
    let frameCount = 0;
    let lowStreak = 0;
    let autoDowngraded = false;
    let lastAvgFps = null;

    const stop = () => {
      if (rafId !== null && caf) {
        try { caf(rafId); } catch (_) {}
      }
      rafId = null;
      running = false;
      lastFrameMs = 0;
      windowStartMs = 0;
      frameCount = 0;
    };

    const reset = () => {
      stop();
      lowStreak = 0;
      autoDowngraded = false;
      lastAvgFps = null;
    };

    const recordWindowFps = (avgFps) => {
      if (getMode() !== 'auto') {
        stop();
        lowStreak = 0;
        return { locked: true, downgraded: false, lowStreak: 0, avgFps: null };
      }
      const fps = Number(avgFps);
      if (!Number.isFinite(fps) || fps <= 0) {
        return { locked: false, downgraded: false, lowStreak, avgFps: null };
      }
      lastAvgFps = fps;
      if (fps < lowThreshold) {
        lowStreak += 1;
        if (lowStreak >= consecutiveLowWindows) {
          autoDowngraded = true;
          stop();
          if (onDowngrade) onDowngrade({ fps: Math.round(fps), lowStreak });
          return { locked: false, downgraded: true, lowStreak, avgFps: fps };
        }
        return { locked: false, downgraded: false, lowStreak, avgFps: fps };
      }
      // >= 50 FPS or deadband 40..49 FPS clears consecutive low-FPS streak
      if (fps >= goodThreshold || fps >= lowThreshold) {
        lowStreak = 0;
      }
      return { locked: false, downgraded: false, lowStreak: 0, avgFps: fps };
    };

    const tick = (ts) => {
      rafId = null;
      if (!running || autoDowngraded || getMode() !== 'auto' || isHidden()) {
        stop();
        return;
      }
      const curTs = typeof ts === 'number' ? ts : getNow();
      if ((curTs - lastInteractionMs) > interactionBurstMs) {
        stop();
        return;
      }
      if (!lastFrameMs) {
        lastFrameMs = curTs;
        windowStartMs = curTs;
        frameCount = 0;
      } else {
        const dt = curTs - lastFrameMs;
        lastFrameMs = curTs;
        if (dt > maxFrameDtMs) {
          // Ignore long tab-pause or focus-loss gaps
          windowStartMs = curTs;
          frameCount = 0;
        } else {
          frameCount += 1;
          const elapsed = curTs - windowStartMs;
          if (elapsed >= windowMs && frameCount >= minSamplesPerWindow) {
            const avgFps = (frameCount * 1000) / elapsed;
            windowStartMs = curTs;
            frameCount = 0;
            const res = recordWindowFps(avgFps);
            if (res.downgraded || res.locked) return;
          }
        }
      }
      if (running && !autoDowngraded && getMode() === 'auto' && !isHidden() && raf) {
        rafId = raf(tick);
      }
    };

    const notifyInteraction = (ts) => {
      if (autoDowngraded || getMode() !== 'auto' || isHidden() || !raf) {
        return false;
      }
      lastInteractionMs = typeof ts === 'number' ? ts : getNow();
      if (!running) {
        running = true;
        lastFrameMs = 0;
        windowStartMs = 0;
        frameCount = 0;
        rafId = raf(tick);
      }
      return true;
    };

    return {
      notifyInteraction,
      recordWindowFps,
      stop,
      reset,
      getState: () => ({
        running,
        lowStreak,
        autoDowngraded,
        lastAvgFps,
        mode: getMode()
      })
    };
  },
};

if (typeof window !== 'undefined') {
  window.PERF_CONFIG = PERF_CONFIG;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = PERF_CONFIG;
}
