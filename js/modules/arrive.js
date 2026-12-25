/**
 * TinhMinhLaKey GPU Motion Cascade (Ported from grapedjuice/ytm-rs src/ui/arrive.rs)
 * Pure CSS compositor (transform + opacity) with calibrated quint + smoothstep stops,
 * MAX_SEQ = 8 sibling stagger cap, single shared IntersectionObserver, and speed control.
 */
export const ARRIVE_DURATION_MS = 280;
export const ARRIVE_STEP_MS = 20;
export const ARRIVE_MAX_SEQ = 8;
export const ARRIVE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const ARRIVE_SPEED_STORAGE_KEY = 'tinhminh_anim_speed';

export const WHEEL_GLIDE_TAU = 0.06;
export const WHEEL_NOTCH_PX = 80;
export const WHEEL_FINE_DELTA_THRESHOLD = 40;
export const WHEEL_STOP_EPSILON = 0.5;

/**
 * Normalize a wheel event's vertical delta into smooth px (wheel.rs parity).
 * Returns 0 to bypass ctrl/meta zoom, horizontal scrolls, or fine touchpad deltas.
 */
export function normalizeWheelGlideDelta(e, viewportHeight = 800) {
  if (!e || e.defaultPrevented || e.ctrlKey || e.metaKey) return 0;
  const dx = Number(e.deltaX) || 0;
  const dy = Number(e.deltaY) || 0;
  if (dy === 0 || Math.abs(dx) > Math.abs(dy)) return 0;
  if (e.deltaMode === 1) return dy * WHEEL_NOTCH_PX;
  if (e.deltaMode === 2) return dy * (Number(viewportHeight) > 0 ? Number(viewportHeight) : 800) * 0.8;
  if (Math.abs(dy) < WHEEL_FINE_DELTA_THRESHOLD) return 0;
  return (dy / 100) * WHEEL_NOTCH_PX;
}

/** Accumulate pending wheel delta, cancelling immediately on direction reversal. */
export function accumulateWheelGlide(pending, delta) {
  const p = Number(pending) || 0;
  const d = Number(delta) || 0;
  if (d === 0) return p;
  if (p !== 0 && p * d < 0) return d;
  return p + d;
}

/** Compute one frame-rate-independent exponential glide step (pace.rs / wheel.rs). */
export function stepWheelGlide(pending, dtSec, tau = WHEEL_GLIDE_TAU) {
  const p = Number(pending) || 0;
  if (Math.abs(p) < WHEEL_STOP_EPSILON) {
    return { step: 0, remaining: 0, done: true };
  }
  const safeTau = Number(tau) > 0 ? Number(tau) : WHEEL_GLIDE_TAU;
  const dt = Math.min(Math.max(Number(dtSec) || 0.001, 0.001), 0.05);
  const alpha = 1 - Math.exp(-dt / safeTau);
  const step = p * alpha;
  const remaining = p - step;
  if (Math.abs(remaining) < WHEEL_STOP_EPSILON) {
    return { step: p, remaining: 0, done: true };
  }
  return { step, remaining, done: false };
}

export const ARRIVE_SPEED_PRESETS = {
  off: { scale: 0, durationMs: 0, stepMs: 0, label: 'Tắt' },
  '1x': { scale: 1, durationMs: 280, stepMs: 20, label: 'Bình thường (1x)' },
  '2x': { scale: 2, durationMs: 140, stepMs: 10, label: 'Nhanh (2x)' },
  '4x': { scale: 4, durationMs: 70, stepMs: 5, label: 'Siêu nhanh (4x)' }
};

export function normalizeAnimSpeed(val) {
  const s = String(val || '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(ARRIVE_SPEED_PRESETS, s) ? s : '1x';
}

export function computeArriveDelayMs(seq, speed = '1x') {
  const normalized = normalizeAnimSpeed(speed);
  const preset = ARRIVE_SPEED_PRESETS[normalized];
  const clampedSeq = Math.min(Math.max(0, Math.floor(Number(seq) || 0)), ARRIVE_MAX_SEQ);
  return clampedSeq * preset.stepMs;
}

export function isArriveDisabled(env = {}) {
  const doc = env.document || (typeof document !== 'undefined' ? document : null);
  const win = env.window || (typeof window !== 'undefined' ? window : null);

  if (doc && doc.documentElement && typeof doc.documentElement.getAttribute === 'function') {
    if (doc.documentElement.getAttribute('data-anim') === 'off') return true;
  }
  if (doc && doc.body && doc.body.classList && typeof doc.body.classList.contains === 'function') {
    if (doc.body.classList.contains('perf-lite')) return true;
  }
  const mm = env.matchMedia || (win && typeof win.matchMedia === 'function' ? win.matchMedia.bind(win) : null);
  if (mm) {
    try {
      const mq = mm('(prefers-reduced-motion: reduce)');
      if (mq && mq.matches) return true;
    } catch (_) {}
  }
  return false;
}

export const arriveModule = {
  _animSpeed: '1x',
  _arriveObserver: null,
  _arriveRafId: null,
  _arriveStorageBound: false,
  _arriveGroupItemsMap: new WeakMap(),
  _pendingArriveGroups: new Set(),
  _arriveSettleTimers: new Map(),
  _wheelGlideBound: false,
  _wheelGlideState: { target: null, isDoc: false, pending: 0, virtualScrollTop: 0, maxScroll: 0, rafId: null, lastTime: 0 },

  isArriveDisabled() {
    return isArriveDisabled();
  },

  getAnimSpeed() {
    if (this._animSpeed && Object.prototype.hasOwnProperty.call(ARRIVE_SPEED_PRESETS, this._animSpeed)) {
      return this._animSpeed;
    }
    try {
      const saved = typeof localStorage !== 'undefined' && localStorage
        ? localStorage.getItem(ARRIVE_SPEED_STORAGE_KEY)
        : null;
      this._animSpeed = normalizeAnimSpeed(saved);
    } catch (_) {
      this._animSpeed = '1x';
    }
    return this._animSpeed;
  },

  setAnimSpeed(speed = '1x', { persist = true } = {}) {
    const normalized = normalizeAnimSpeed(speed);
    const preset = ARRIVE_SPEED_PRESETS[normalized];
    this._animSpeed = normalized;

    if (persist) {
      try {
        if (typeof localStorage !== 'undefined' && localStorage) {
          localStorage.setItem(ARRIVE_SPEED_STORAGE_KEY, normalized);
        }
      } catch (_) {}
    }

    if (typeof document !== 'undefined' && document.documentElement) {
      const rootEl = document.documentElement;
      if (typeof rootEl.setAttribute === 'function') {
        rootEl.setAttribute('data-anim', normalized);
      }
      if (rootEl.style && typeof rootEl.style.setProperty === 'function') {
        rootEl.style.setProperty('--arrive-duration', `${preset.durationMs}ms`);
        rootEl.style.setProperty('--arrive-step', `${preset.stepMs}ms`);
      }
    }

    if (normalized === 'off' && typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
      document.querySelectorAll('.arrive-item.arrive-pending, .arrive-item.is-arriving').forEach((el) => {
        el.classList?.remove('arrive-pending', 'is-arriving');
      });
    }
    if (normalized === 'off' && typeof this.cancelWheelGlide === 'function') {
      this.cancelWheelGlide();
    }

    this.syncAnimSpeedUI(normalized);
    return normalized;
  },

  initAnimSpeed() {
    let saved = null;
    try {
      saved = typeof localStorage !== 'undefined' && localStorage
        ? localStorage.getItem(ARRIVE_SPEED_STORAGE_KEY)
        : null;
    } catch (_) {}
    const resolved = this.setAnimSpeed(saved || '1x', { persist: false });

    if (!this._arriveStorageBound && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      this._arriveStorageBound = true;
      window.addEventListener('storage', (e) => {
        if (!e || !e.key || e.key === ARRIVE_SPEED_STORAGE_KEY) {
          this.setAnimSpeed(e?.newValue || '1x', { persist: false });
        }
      });
    }
    return resolved;
  },

  syncAnimSpeedUI(speed) {
    if (typeof document === 'undefined') return;
    const normalized = normalizeAnimSpeed(speed || this.getAnimSpeed());
    const preset = ARRIVE_SPEED_PRESETS[normalized];

    if (typeof document.querySelectorAll === 'function') {
      document.querySelectorAll('.anim-speed-btn[data-speed]').forEach((btn) => {
        const isActive = btn.dataset?.speed === normalized;
        btn.classList?.toggle('active', isActive);
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
        }
      });
    }

    const badge = document.getElementById('anim-speed-resolved-badge');
    if (badge) {
      const isPerfLite = Boolean(document.body?.classList?.contains?.('perf-lite'));
      badge.textContent = isPerfLite
        ? 'Đang tắt (Chế độ Siêu mượt)'
        : preset.label;
      badge.classList?.toggle('is-lite', normalized === 'off' || isPerfLite);
    }
  },

  _collectArriveGroups(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return [];
    const groups = [];
    const seenGroups = new Set();

    const addGroup = (groupEl, items) => {
      if (!groupEl || seenGroups.has(groupEl)) return;
      const validItems = (Array.isArray(items) ? items : Array.from(items || [])).filter(Boolean);
      if (validItems.length === 0) return;
      seenGroups.add(groupEl);
      groups.push({ groupEl, items: validItems });
    };

    container.querySelectorAll('[data-arrive-group]').forEach((grp) => {
      const items = grp.querySelectorAll('[data-arrive-item]');
      addGroup(grp, items.length > 0 ? items : [grp]);
    });

    const viewId = container.id || '';
    if (viewId === 'view-dashboard') {
      const hero = container.querySelector('.hero-card, .editorial-hero-stage');
      if (hero) addGroup(hero, [hero]);
      const statsGrid = container.querySelector('.stats-grid');
      if (statsGrid && (!hero || typeof hero.contains !== 'function' || !hero.contains(statsGrid))) {
        addGroup(statsGrid, statsGrid.querySelectorAll('.stat-card'));
      }
      const modesGrid = container.querySelector('.study-modes-grid');
      if (modesGrid) addGroup(modesGrid, modesGrid.querySelectorAll('.study-mode-card, .mode-card'));
      const dashDecks = container.querySelector('#dashboard-decks-grid');
      if (dashDecks) addGroup(dashDecks, dashDecks.querySelectorAll('.deck-card'));
    } else if (viewId === 'view-decks') {
      const header = container.querySelector('.section-title-wrap');
      if (header) addGroup(header, [header]);
      const quickbar = container.querySelector('#decks-subject-quickbar');
      if (quickbar && quickbar.style?.display !== 'none') addGroup(quickbar, [quickbar]);
      let deckArriveCount = 0;
      container.querySelectorAll('.subject-group').forEach((grp) => {
        const items = [];
        const grpHead = grp.querySelector('.subject-group-header');
        if (grpHead) items.push(grpHead);
        grp.querySelectorAll('.deck-card').forEach((card) => {
          if (deckArriveCount <= ARRIVE_MAX_SEQ) {
            items.push(card);
            deckArriveCount++;
          }
        });
        addGroup(grp, items.length > 0 ? items : [grp]);
      });
    } else if (viewId === 'decks-list-container') {
      let deckArriveCount = 0;
      container.querySelectorAll('.subject-group').forEach((grp) => {
        const items = [];
        const grpHead = grp.querySelector('.subject-group-header');
        if (grpHead) items.push(grpHead);
        grp.querySelectorAll('.deck-card').forEach((card) => {
          if (deckArriveCount <= ARRIVE_MAX_SEQ) {
            items.push(card);
            deckArriveCount++;
          }
        });
        addGroup(grp, items.length > 0 ? items : [grp]);
      });
    } else if (viewId === 'view-bank') {
      const header = container.querySelector('.bank-header-wrap');
      if (header) addGroup(header, [header]);
      const filterBar = container.querySelector('.bank-filter-bar');
      if (filterBar) addGroup(filterBar, [filterBar]);
      const list = container.querySelector('#bank-cards-list');
      if (list) {
        const initialCards = Array.from(list.querySelectorAll('.bank-card-item')).slice(0, ARRIVE_MAX_SEQ + 1);
        if (initialCards.length > 0) addGroup(list, initialCards);
      }
    } else if (viewId === 'bank-cards-list') {
      const initialCards = Array.from(container.querySelectorAll('.bank-card-item')).slice(0, ARRIVE_MAX_SEQ + 1);
      if (initialCards.length > 0) addGroup(container, initialCards);
    } else if (viewId === 'view-stats') {
      const statsGrid = container.querySelector('.stats-grid');
      if (statsGrid) addGroup(statsGrid, statsGrid.querySelectorAll('.stat-card'));
      const sm2Card = container.querySelector('.sm2-distribution-card');
      if (sm2Card) addGroup(sm2Card, [sm2Card]);
      const heatmap = container.querySelector('.heatmap-card');
      if (heatmap) addGroup(heatmap, [heatmap]);
      container.querySelectorAll('.quiz-card').forEach((card) => addGroup(card, [card]));
    } else if (viewId === 'view-settings') {
      container.querySelectorAll('.quiz-card').forEach((card) => addGroup(card, [card]));
    } else if (viewId === 'view-import' || viewId === 'view-import-lms') {
      container.querySelectorAll('.quiz-card, .lms-config-card').forEach((card) => addGroup(card, [card]));
    } else if (viewId === 'view-exam') {
      const reviewSection = container.querySelector('#exam-review-section');
      if (reviewSection && !reviewSection.hidden) {
        const reviewItems = Array.from(reviewSection.querySelectorAll('.exam-review-item')).slice(0, ARRIVE_MAX_SEQ + 1);
        if (reviewItems.length > 0) addGroup(reviewSection, reviewItems);
      }
    }

    return groups;
  },

  _clearArriveSettleTimer(groupEl) {
    if (!groupEl || !(this._arriveSettleTimers instanceof Map)) return;
    const prevTimer = this._arriveSettleTimers.get(groupEl);
    if (prevTimer !== undefined) {
      clearTimeout(prevTimer);
      this._arriveSettleTimers.delete(groupEl);
    }
  },

  unobserveArriveContainer(container) {
    if (!container) return 0;
    let removed = 0;
    if (this._arriveGroupItemsMap && typeof this._arriveGroupItemsMap.delete === 'function') {
      this._arriveGroupItemsMap.delete(container);
    }
    this._clearArriveSettleTimer(container);
    if (this._arriveObserver && typeof this._arriveObserver.unobserve === 'function') {
      try { this._arriveObserver.unobserve(container); } catch (_) {}
    }
    if (this._pendingArriveGroups instanceof Set && this._pendingArriveGroups.size > 0) {
      for (const grp of Array.from(this._pendingArriveGroups)) {
        const inside = grp === container ||
          grp?.isConnected === false ||
          (typeof container.contains === 'function' && grp && container.contains(grp));
        if (!inside) continue;
        if (this._arriveObserver && typeof this._arriveObserver.unobserve === 'function') {
          try { this._arriveObserver.unobserve(grp); } catch (_) {}
        }
        this._arriveGroupItemsMap?.delete(grp);
        this._clearArriveSettleTimer(grp);
        this._pendingArriveGroups.delete(grp);
        removed++;
      }
    }
    if (this._arriveSettleTimers instanceof Map && this._arriveSettleTimers.size > 0) {
      for (const [grp, timerId] of Array.from(this._arriveSettleTimers.entries())) {
        const inside = grp === container ||
          grp?.isConnected === false ||
          (typeof container.contains === 'function' && grp && container.contains(grp));
        if (!inside) continue;
        clearTimeout(timerId);
        this._arriveSettleTimers.delete(grp);
      }
    }
    return removed;
  },

  _triggerArriveGroup(groupEl, items) {
    if (!groupEl) return;
    if (groupEl.dataset) groupEl.dataset.arriveGroupState = 'arrived';
    if (this._arriveObserver && typeof this._arriveObserver.unobserve === 'function') {
      try { this._arriveObserver.unobserve(groupEl); } catch (_) {}
    }
    if (this._arriveGroupItemsMap && typeof this._arriveGroupItemsMap.delete === 'function') {
      this._arriveGroupItemsMap.delete(groupEl);
    }
    if (this._pendingArriveGroups instanceof Set) {
      this._pendingArriveGroups.delete(groupEl);
    }
    this._clearArriveSettleTimer(groupEl);

    if (groupEl.classList?.contains?.('scroll-reveal-item')) {
      groupEl.classList.add('is-revealed');
    }
    const list = Array.isArray(items) ? items.slice() : [];
    if (this.isArriveDisabled()) {
      for (let i = 0; i < list.length; i++) {
        list[i].classList?.remove('arrive-pending', 'is-arriving');
        if (list[i].classList?.contains?.('scroll-reveal-item')) {
          list[i].classList.add('is-revealed');
        }
      }
      return;
    }

    let maxSeq = 0;
    for (let idx = 0; idx < list.length; idx++) {
      const item = list[idx];
      if (!item) continue;
      const seq = Math.min(idx, ARRIVE_MAX_SEQ);
      if (seq > maxSeq) maxSeq = seq;
      if (item.style && typeof item.style.setProperty === 'function') {
        item.style.setProperty('--arrive-seq', String(seq));
      }
      if (item.classList) {
        item.classList.remove('arrive-pending');
        if (item.classList.contains('scroll-reveal-item')) {
          item.classList.add('is-revealed');
        }
        item.classList.add('arrive-item', 'is-arriving');
      }
    }

    // Clear .is-arriving after entrance motion completes so content-visibility: auto resumes
    if (list.length > 0 && typeof setTimeout === 'function') {
      const preset = ARRIVE_SPEED_PRESETS[normalizeAnimSpeed(this.getAnimSpeed?.())] || ARRIVE_SPEED_PRESETS['1x'];
      const settleMs = Math.max(0, preset.durationMs + maxSeq * preset.stepMs + 40);
      if (!(this._arriveSettleTimers instanceof Map)) this._arriveSettleTimers = new Map();
      const timerId = setTimeout(() => {
        this._arriveSettleTimers?.delete(groupEl);
        for (let i = 0; i < list.length; i++) {
          list[i]?.classList?.remove('is-arriving');
        }
        list.length = 0;
      }, settleMs);
      this._arriveSettleTimers.set(groupEl, timerId);
    }
  },

  observeArriveGroups(container) {
    if (!container) return 0;
    const groups = this._collectArriveGroups(container);
    if (groups.length === 0) return 0;

    // Initial boot view already painted above-the-fold Hero & stats at opacity: 1;
    // avoid re-hiding them into opacity: 0 via arriveFloatIn backwards fill.
    const isBootSettled = Boolean(container.classList && typeof container.classList.contains === 'function' && container.classList.contains('boot-settled'));
    if (isBootSettled) {
      for (let i = 0; i < groups.length; i++) {
        const { groupEl, items } = groups[i];
        const isHeroOrHeroChild = Boolean(
          groupEl.classList?.contains?.('hero-card') ||
          groupEl.classList?.contains?.('editorial-hero-stage') ||
          groupEl.classList?.contains?.('stats-grid')
        );
        const hasPendingItem = items.some((it) => it && it.classList && it.classList.contains('arrive-pending'));
        if (isHeroOrHeroChild && !hasPendingItem) {
          if (groupEl.dataset) groupEl.dataset.arriveGroupState = 'arrived';
          for (let j = 0; j < items.length; j++) {
            items[j]?.classList?.remove('arrive-pending', 'is-arriving');
          }
        }
      }
    }

    const disabled = this.isArriveDisabled();
    if (disabled || typeof IntersectionObserver === 'undefined') {
      let triggered = 0;
      for (let i = 0; i < groups.length; i++) {
        const { groupEl, items } = groups[i];
        if (groupEl.dataset?.arriveGroupState === 'arrived') continue;
        this._triggerArriveGroup(groupEl, items);
        triggered++;
      }
      return triggered;
    }

    if (!this._arriveObserver) {
      this._arriveObserver = new IntersectionObserver((entries) => {
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          if (!entry || !entry.isIntersecting) continue;
          const grp = entry.target;
          if (!grp || grp.dataset?.arriveGroupState === 'arrived') {
            try { this._arriveObserver?.unobserve(grp); } catch (_) {}
            continue;
          }
          const items = this._arriveGroupItemsMap.get(grp) || [grp];
          this._triggerArriveGroup(grp, items);
        }
      }, { root: null, rootMargin: '0px 0px -24px 0px', threshold: 0.01 });
    }

    if (!(this._pendingArriveGroups instanceof Set)) {
      this._pendingArriveGroups = new Set();
    }
    let observed = 0;
    for (let i = 0; i < groups.length; i++) {
      const { groupEl, items } = groups[i];
      if (groupEl.dataset?.arriveGroupState === 'arrived') continue;
      this._arriveGroupItemsMap.set(groupEl, items);
      this._pendingArriveGroups.add(groupEl);
      if (groupEl.dataset) groupEl.dataset.arriveGroupState = 'pending';
      this._arriveObserver.observe(groupEl);
      observed++;
    }
    return observed;
  },

  arrivePage(viewOrName) {
    if (typeof document === 'undefined') return 0;
    const viewEl = typeof viewOrName === 'string'
      ? document.getElementById(`view-${viewOrName}`)
      : viewOrName;
    if (!viewEl) return 0;
    if (viewEl.classList && typeof viewEl.classList.remove === 'function') {
      viewEl.classList.remove('boot-settled');
    }

    if (this._arriveRafId !== null && this._arriveRafId !== undefined && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._arriveRafId);
      this._arriveRafId = null;
    }
    this.unobserveArriveContainer(viewEl);

    const groups = this._collectArriveGroups(viewEl);
    const disabled = this.isArriveDisabled();
    for (let i = 0; i < groups.length; i++) {
      const { groupEl, items } = groups[i];
      if (groupEl.dataset) {
        delete groupEl.dataset.arriveGroupState;
      }
      if (this._arriveObserver && typeof this._arriveObserver.unobserve === 'function') {
        try { this._arriveObserver.unobserve(groupEl); } catch (_) {}
      }
      for (let j = 0; j < items.length; j++) {
        const it = items[j];
        if (!it || !it.classList) continue;
        it.classList.remove('is-arriving');
        if (!disabled) {
          it.classList.add('arrive-item', 'arrive-pending');
        } else {
          it.classList.remove('arrive-pending');
        }
      }
    }

    if (typeof viewEl.querySelectorAll === 'function') {
      viewEl.querySelectorAll('.arrive-item.is-arriving').forEach((el) => el.classList.remove('is-arriving'));
    }

    if (disabled) {
      for (let i = 0; i < groups.length; i++) {
        if (groups[i].groupEl.dataset) groups[i].groupEl.dataset.arriveGroupState = 'arrived';
      }
      return 0;
    }

    if (typeof requestAnimationFrame === 'function') {
      this._arriveRafId = requestAnimationFrame(() => {
        this._arriveRafId = null;
        this.observeArriveGroups(viewEl);
      });
      return groups.length;
    }
    return this.observeArriveGroups(viewEl);
  },

  _isWheelGlideLightboxOpen() {
    if (typeof document === 'undefined') return false;
    const modal = document.getElementById('modal-lightbox');
    return Boolean(modal && modal.classList && (modal.classList.contains('show') || modal.classList.contains('active')));
  },

  _getWheelScrollMetrics(el, isDocumentScroller = false) {
    if (!el) return null;
    const win = typeof window !== 'undefined' ? window : null;
    const clientH = isDocumentScroller
      ? ((win && Number(win.innerHeight)) || Number(el.clientHeight) || 0)
      : (Number(el.clientHeight) || 0);
    const scrollH = Number(el.scrollHeight) || 0;
    const maxScroll = Math.max(0, scrollH - clientH);
    const currentTop = isDocumentScroller
      ? (win && typeof win.scrollY === 'number' ? win.scrollY : (Number(el.scrollTop) || 0))
      : (Number(el.scrollTop) || 0);
    return { maxScroll, currentTop };
  },

  _canWheelScrollDirection(metrics, delta) {
    if (!metrics || metrics.maxScroll <= 1) return false;
    if (delta < 0) return metrics.currentTop > 0.5;
    if (delta > 0) return metrics.currentTop < metrics.maxScroll - 0.5;
    return false;
  },

  _resolveWheelScrollTarget(startEl, delta) {
    if (typeof document === 'undefined') return null;
    const win = typeof window !== 'undefined' ? window : null;
    const docScroller = document.scrollingElement || document.documentElement || document.body;
    let el = startEl && startEl.nodeType === 1 ? startEl : null;
    while (el && el !== document.body && el !== document.documentElement) {
      const cs = win && typeof win.getComputedStyle === 'function' ? win.getComputedStyle(el) : null;
      const oy = cs ? cs.overflowY : (el.style?.overflowY || '');
      const ob = cs ? (cs.overscrollBehaviorY || cs.overscrollBehavior || '') : '';
      if (oy === 'auto' || oy === 'scroll' || oy === 'overlay') {
        const metrics = this._getWheelScrollMetrics(el, false);
        if (this._canWheelScrollDirection(metrics, delta)) {
          return { target: el, isDoc: false, maxScroll: metrics.maxScroll, currentTop: metrics.currentTop };
        }
        if (metrics && metrics.maxScroll > 1 && (ob === 'contain' || ob === 'none')) return null;
      }
      el = el.parentElement;
    }
    if (docScroller) {
      const docMetrics = this._getWheelScrollMetrics(docScroller, true);
      if (this._canWheelScrollDirection(docMetrics, delta)) {
        return { target: docScroller, isDoc: true, maxScroll: docMetrics.maxScroll, currentTop: docMetrics.currentTop };
      }
    }
    return null;
  },

  cancelWheelGlide() {
    const state = this._wheelGlideState || (this._wheelGlideState = {
      target: null, isDoc: false, pending: 0, virtualScrollTop: 0, maxScroll: 0, rafId: null, lastTime: 0
    });
    if (state.rafId !== null && state.rafId !== undefined && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(state.rafId);
    }
    state.rafId = null;
    state.pending = 0;
    state.target = null;
    state.isDoc = false;
    state.virtualScrollTop = 0;
    state.maxScroll = 0;
    state.lastTime = 0;
  },

  _writeWheelScrollTop(target, isDoc, nextTop) {
    const win = typeof window !== 'undefined' ? window : null;
    if (isDoc && win && typeof win.scrollTo === 'function') {
      win.scrollTo(0, nextTop);
      return;
    }
    target.scrollTop = nextTop;
  },

  _handleSmoothWheel(e) {
    if (this.isArriveDisabled() || this._isWheelGlideLightboxOpen()) {
      this.cancelWheelGlide();
      return false;
    }
    const vh = (typeof window !== 'undefined' && Number(window.innerHeight)) ? Number(window.innerHeight) : 800;
    const delta = normalizeWheelGlideDelta(e, vh);
    if (!delta) return false;

    const resolved = this._resolveWheelScrollTarget(e?.target, delta);
    if (!resolved) return false;
    const { target, isDoc, maxScroll, currentTop } = resolved;

    e.preventDefault?.();

    const state = this._wheelGlideState || (this._wheelGlideState = {
      target: null, isDoc: false, pending: 0, virtualScrollTop: 0, maxScroll: 0, rafId: null, lastTime: 0
    });
    const sameActiveTarget = state.target === target && state.rafId !== null && state.rafId !== undefined;
    if (state.target && state.target !== target) {
      this.cancelWheelGlide();
    }
    state.target = target;
    state.isDoc = isDoc;
    state.maxScroll = maxScroll;
    state.virtualScrollTop = sameActiveTarget
      ? Math.min(Math.max(0, state.virtualScrollTop), maxScroll)
      : Math.min(Math.max(0, currentTop), maxScroll);
    state.pending = accumulateWheelGlide(state.pending, delta);

    if (typeof requestAnimationFrame !== 'function') {
      const nextTop = Math.min(Math.max(state.virtualScrollTop + state.pending, 0), state.maxScroll);
      state.virtualScrollTop = nextTop;
      this._writeWheelScrollTop(target, isDoc, nextTop);
      state.pending = 0;
      return true;
    }

    if (state.rafId === null || state.rafId === undefined) {
      const tick = (ts) => {
        state.rafId = null;
        if (this.isArriveDisabled() || this._isWheelGlideLightboxOpen() || !state.target) {
          this.cancelWheelGlide();
          return;
        }
        const now = Number.isFinite(ts)
          ? ts
          : ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now());
        const dt = state.lastTime ? Math.max((now - state.lastTime) / 1000, 0.001) : (1 / 60);
        state.lastTime = now;

        const { step, remaining, done } = stepWheelGlide(state.pending, dt, WHEEL_GLIDE_TAU);
        let hitBoundary = false;
        if (step !== 0) {
          const nextTop = Math.min(Math.max(state.virtualScrollTop + step, 0), state.maxScroll);
          state.virtualScrollTop = nextTop;
          this._writeWheelScrollTop(state.target, state.isDoc, nextTop);
          hitBoundary = (step < 0 && nextTop <= 0) || (step > 0 && nextTop >= state.maxScroll);
        }
        state.pending = remaining;
        if (done || hitBoundary || Math.abs(state.pending) < WHEEL_STOP_EPSILON) {
          this.cancelWheelGlide();
          return;
        }
        state.rafId = requestAnimationFrame(tick);
      };
      state.rafId = requestAnimationFrame(tick);
    }
    return true;
  },

  initSmoothWheelGlide(options = {}) {
    if (!options || options.enableWheelHijack !== true) return false;
    if (this._wheelGlideBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return false;
    this._wheelGlideBound = true;
    window.addEventListener('wheel', (e) => this._handleSmoothWheel(e), { passive: false });
    window.addEventListener('pointerdown', () => this.cancelWheelGlide(), { passive: true });
    window.addEventListener('touchstart', () => this.cancelWheelGlide(), { passive: true });
    window.addEventListener('keydown', (e) => {
      if (e && ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) {
        this.cancelWheelGlide();
      }
    }, { passive: true });
    return true;
  }
};
