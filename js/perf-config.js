/**
 * MindSparks Performance Engine Configuration (Part B)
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

    const isWeak = Boolean(
      (cores && cores <= 4) ||
      (mem && mem <= 4) ||
      reducedMotion ||
      saveData
    );
    return isWeak ? 'lite' : 'full';
  },
};

if (typeof window !== 'undefined') {
  window.PERF_CONFIG = PERF_CONFIG;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = PERF_CONFIG;
}
