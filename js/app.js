/**
 * MindSparks Application Controller (ES Module Shell)
 * Composes domain modules and manages startup, navigation & visibility lifecycle.
 */
import { QUOTES } from '../quotes.js';
import { eventsModule } from './modules/events.js';
import { richTextModule } from './modules/rich-text.js';
import { mediaModule } from './modules/media.js';
import { workerClientModule } from './modules/worker-client.js';
import { modalsModule } from './modules/modals.js';
import { dashboardModule } from './modules/dashboard.js';
import { decksModule } from './modules/decks.js';
import { bankModule } from './modules/bank.js';
import { studyModule } from './modules/study.js';
import { examModule, formatCardsForAIReview } from './modules/exam.js';
import { importModule } from './modules/import.js';
import { statsModule } from './modules/stats.js';
import { settingsModule } from './modules/settings.js';
import { dedupModule } from './modules/dedup.js';
import { arriveModule } from './modules/arrive.js';

if (typeof window !== 'undefined') {
  if (typeof window.QUOTE_CASE_MODE === 'undefined') {
    window.QUOTE_CASE_MODE = 'sentence';
  }
  window.QUOTES = QUOTES;
}

const App = {
  currentView: 'dashboard',
  currentDeck: null,
  activeSession: null,
  examTimerInterval: null,
  deferredInstallPrompt: null,
  _sidebarLabelsDetached: false,
  _detachedSidebarNodes: [],
  _sidebarTransitionTimer: null,
  currentBankSubjectId: '',
  lastUsedSubjectId: null,
  collapsedSubjectIds: new Set(),
  _viewRendered: { dashboard: false, decks: false, bank: false, stats: false },
  _renderedViewRevision: { dashboard: 0, decks: 0, bank: 0, stats: 0 },
  _renderSeq: { dashboard: 0, decks: 0, bank: 0, stats: 0 },
  _bgReqSeq: 0,
  _themeReqSeq: 0,
  _decksSearchDebounceTimer: null,
  _dbDirty: true,
  _scrollObserver: null,
  _navHydrateRafId: null,

  markDbDirty() {
    this._dbDirty = true;
    this._viewRendered = { dashboard: false, decks: false, bank: false, stats: false };
    this._renderedViewRevision = { dashboard: 0, decks: 0, bank: 0, stats: 0 };
    if (typeof db !== 'undefined' && db && typeof db.invalidateSubjectCache === 'function') {
      db.invalidateSubjectCache();
    }
  },

  setLastUsedSubject(subjectId) {
    if (!subjectId) return;
    this.lastUsedSubjectId = subjectId;
    try { localStorage.setItem('last_used_subject_id', subjectId); } catch (_) {}
  },

  getLastUsedSubjectId() {
    if (this.lastUsedSubjectId) return this.lastUsedSubjectId;
    try { return localStorage.getItem('last_used_subject_id'); } catch (_) { return null; }
  },

  async init() {
    try {
      this.setupEventListeners();
    } catch (listenerErr) {
      console.error('[App.init] Lỗi khi gắn event listener:', listenerErr);
    }

    try {
      if (typeof db !== 'undefined' && db) {
        db.onMediaRevoke = (payload) => {
          if (payload && payload.clearAll) {
            this.revokeAllMediaUrls();
          } else if (payload && Array.isArray(payload.ids)) {
            this.revokeMediaUrls(payload.ids);
          }
        };
      }
      await db.init();
      try {
        if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
          Promise.resolve(navigator.storage.persist()).catch(() => {});
        }
      } catch (_) {}
    } catch (dbErr) {
      console.error('[App.init] Lỗi khi khởi tạo database:', dbErr);
    }

    try {
      this.initHeroGlassMatrix();
      this.initLiquidGlassLensFilter();
      this.initScrollRevealObserver();
    } catch (fxErr) {
      console.warn('[App.init] Lỗi hiệu ứng đồ họa ban đầu:', fxErr);
    }

    try {
      const notice = await db.getMeta('migration_notice', null);
      if (notice && !notice.shown) {
        this.showToast(notice.message, 'success');
        notice.shown = true;
        await db.setMeta('migration_notice', notice);
      }
    } catch (_) {}

    try {
      this.lastUsedSubjectId = localStorage.getItem('last_used_subject_id') || null;
    } catch (_) {}

    try {
      const dbTheme = await db.getMeta('appTheme', null);
      const savedTheme = dbTheme || (function() {
        try { return localStorage.getItem('mindsparks_theme'); } catch (_) { return null; }
      })() || 'violet-rose';
      await this.setTheme(savedTheme, { syncDefaultBg: false, animate: false });
    } catch (themeErr) {
      console.error('[App.init] Lỗi khi nạp theme:', themeErr);
    }

    try {
      let savedBg = await db.getMeta('backgroundSrc', null);
      if (savedBg === null || savedBg === undefined || savedBg === '') {
        savedBg = './backgrounds/bg-2.webp';
        const activeTheme = document.documentElement.getAttribute('data-theme') || 'violet-rose';
        if (activeTheme !== 'violet-rose' && typeof this.getDefaultWallpaperForTheme === 'function') {
          savedBg = this.getDefaultWallpaperForTheme(activeTheme);
        }
        if (activeTheme !== 'ascii' && savedBg && savedBg !== 'none') {
          if (typeof this._applyBackgroundLayerImmediate === 'function') {
            this._applyBackgroundLayerImmediate(savedBg, savedBg);
          }
          if (typeof this._mirrorBgToStorage === 'function') this._mirrorBgToStorage(savedBg);
          await db.setMeta('backgroundSrc', savedBg);
          await this.setBackground(savedBg, true);
        }
      } else if (savedBg === 'none') {
        if (typeof this._mirrorBgToStorage === 'function') this._mirrorBgToStorage('none');
        await this.setBackground('none', true);
      } else if (savedBg === 'custom_blob') {
        if (typeof this._mirrorBgToStorage === 'function') this._mirrorBgToStorage('custom_blob');
        const blob = await db.getMeta('customBackgroundBlob', null);
        await this.setBackground(blob instanceof Blob ? blob : 'none', true);
      } else if (typeof savedBg === 'string' && savedBg.startsWith('data:image/')) {
        if (this.isAllowedImageUrl(savedBg, { allowBlob: false })) {
          try {
            const res = await fetch(savedBg);
            await this.setBackground(await res.blob(), false);
          } catch (_) {
            await this.setBackground('none', true);
          }
        } else {
          await this.setBackground('none', true);
        }
      } else if (savedBg && savedBg !== 'none') {
        if (typeof savedBg === 'string' && savedBg.startsWith('./backgrounds/') && /\.(jpg|jpeg|png)$/i.test(savedBg)) {
          savedBg = savedBg.replace(/\.(jpg|jpeg|png)$/i, '.webp');
        }
        if (typeof this._mirrorBgToStorage === 'function') this._mirrorBgToStorage(savedBg);
        await this.setBackground(savedBg, true);
      }
    } catch (bgLoadErr) {
      console.error('[App.init] Lỗi khi nạp hình nền:', bgLoadErr);
      if (typeof this._applyBackgroundLayerImmediate === 'function' && document.documentElement.getAttribute('data-theme') !== 'ascii') {
        const layer = document.getElementById('bg-layer');
        if (layer && !layer.classList.contains('active')) {
          const activeTheme = document.documentElement.getAttribute('data-theme') || 'violet-rose';
          const fallbackBg = typeof this.getDefaultWallpaperForTheme === 'function'
            ? this.getDefaultWallpaperForTheme(activeTheme)
            : './backgrounds/bg-2.webp';
          if (fallbackBg && fallbackBg !== 'none') {
            this._applyBackgroundLayerImmediate(fallbackBg, fallbackBg);
          }
        }
      }
    }

    try {
      const soundEnabled = await db.getMeta('soundEnabled', true);
      sounds.setEnabled(soundEnabled);
      const soundToggle = document.getElementById('setting-sound');
      if (soundToggle) soundToggle.checked = soundEnabled;

      const tabSoundEnabled = await db.getMeta('tabSoundEnabled', true);
      sounds.setTabSoundEnabled(tabSoundEnabled);
      const tabSoundToggle = document.getElementById('setting-tab-sound');
      if (tabSoundToggle) tabSoundToggle.checked = tabSoundEnabled;

      const dailyGoal = await db.getMeta('dailyGoal', 20);
      const goalInput = document.getElementById('setting-daily-goal');
      if (goalInput) {
        goalInput.value = dailyGoal;
        this.syncNumberStepper(goalInput);
      }

      const perQTimer = await db.getMeta('perQTimerEnabled', false);
      const perQSec = await db.getMeta('perQSeconds', 30);
      const perQToggle = document.getElementById('setting-per-q-timer');
      const perQInput = document.getElementById('setting-per-q-seconds');
      if (perQToggle) perQToggle.checked = perQTimer;
      if (perQInput) {
        perQInput.value = perQSec;
        this.syncNumberStepper(perQInput);
      }

      const sidebarCollapsed = await db.getMeta('sidebarCollapsed', false);
      if (sidebarCollapsed) {
        const sidebar = document.getElementById('app-sidebar');
        const main = document.querySelector('.app-main');
        if (sidebar) sidebar.classList.add('collapsed');
        if (main) main.classList.add('sidebar-collapsed');
        this._detachSidebarLabels();
      }

      const savedSession = await db.getMeta('activeSessionBackup', null);
      if (savedSession && savedSession.cardIds && savedSession.cardIds.length > 0) {
        const banner = document.getElementById('session-restore-banner');
        if (banner) banner.style.display = 'flex';
      }
    } catch (settingsErr) {
      console.error('[App.init] Lỗi khi nạp cài đặt:', settingsErr);
    }

    try {
      this.setupPWA();
    } catch (pwaErr) {
      console.warn('[App.init] Lỗi setup PWA:', pwaErr);
    }

    try {
      if (typeof PERF_CONFIG !== 'undefined') {
        if (PERF_CONFIG.COMPOSITOR_ONLY_ANIM) document.body.classList.add('perf-compositor-anim');
        if (PERF_CONFIG.CONTENT_VISIBILITY === false) document.body.classList.add('no-content-visibility');
      }
      this.applyPerfTier();
      if (typeof this.initAnimSpeed === 'function') this.initAnimSpeed();
      this.setupPerfTierListeners();
      this.initWorker();
      this.setupIdleAndVisibilityListeners();
    } catch (perfErr) {
      console.warn('[App.init] Lỗi setup Perf Engine:', perfErr);
    }

    try {
      if (this._renderedViewRevision) {
        this._renderedViewRevision = { dashboard: 0, decks: 0, bank: 0, stats: 0 };
      }
      this.updateHeroQuote();
      await this.updateGlobalStats();
      await this.renderDashboard();
      if (typeof this.preloadDefaultThemeWallpapers === 'function') {
        this.preloadDefaultThemeWallpapers();
      }
      if (this.currentView === 'bank') {
        await this.renderQuestionBank();
      } else if (this.currentView === 'decks') {
        await this.renderDecks();
      } else if (this.currentView === 'stats') {
        await this.renderStatsView();
      }
      if (typeof this.observeArriveGroups === 'function') {
        const bootView = document.getElementById(`view-${this.currentView}`);
        if (bootView) this.observeArriveGroups(bootView);
      }
    } catch (renderErr) {
      console.error('[App.init] Lỗi render Dashboard:', renderErr);
    }

    if (typeof window !== 'undefined' && window.LofiPlayer && typeof window.LofiPlayer.updateUI === 'function') {
      try { window.LofiPlayer.updateUI(); } catch (e) { console.warn('Lofi updateUI failed:', e); }
    }
  },

  setupIdleAndVisibilityListeners() {
    if (typeof window === 'undefined') return;
    let idleTimeout = null;
    let lastIdleResetMs = 0;
    const syncAsciiVisibilityOnly = () => {
      if (typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.syncVisibility === 'function') {
        window.AsciiBg.syncVisibility();
      }
    };
    const resetIdle = () => {
      const wasIdle = document.body.classList.contains('app-idle');
      if (wasIdle) document.body.classList.remove('app-idle');
      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      if (!wasIdle && idleTimeout !== null && (now - lastIdleResetMs) < 2000) return;
      lastIdleResetMs = now;
      clearTimeout(idleTimeout);
      if (typeof PERF_CONFIG !== 'undefined' && PERF_CONFIG.IDLE_PAUSE) {
        idleTimeout = setTimeout(() => {
          if (document.documentElement && document.documentElement.getAttribute('data-theme') !== 'ascii') {
            document.body.classList.add('app-idle');
          }
        }, 30000);
      }
    };

    ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(evt => {
      window.addEventListener(evt, resetIdle, { passive: true });
    });
    resetIdle();

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        document.body.classList.add('app-hidden');
      } else {
        document.body.classList.remove('app-hidden');
        resetIdle();
      }
      syncAsciiVisibilityOnly();
    });
  },

  navigateTo(viewName, params = {}) {
    const isSameView = this.currentView === viewName;
    if (this.currentView === 'study' && viewName !== 'study') {
      this.clearPerQuestionTimer();
      this.closeAllModals();
      if (document.body.classList.contains('focus-mode-active') || document.body.classList.contains('focus-mode')) {
        document.body.classList.remove('focus-mode-active', 'focus-mode');
        const focusBtn = document.getElementById('btn-focus-exit') || document.getElementById('btn-exit-focus');
        if (focusBtn) focusBtn.style.display = 'none';
      }
    }
    if (this.currentView === 'exam' && viewName !== 'exam') {
      if (this.examTimerInterval) { clearInterval(this.examTimerInterval); this.examTimerInterval = null; }
      this._detachExamBeforeUnload?.();
      this.closeAllModals();
    }
    if (this.currentView === 'bank' && viewName !== 'bank') {
      this._disconnectBankObservers();
    }
    if (this.currentView === 'decks' && viewName !== 'decks') {
      if (typeof this._disconnectDecksObservers === 'function') this._disconnectDecksObservers();
    }

    this.currentView = viewName;
    document.body.classList.remove('modal-open', 'flashcard-active');
    document.body.classList.toggle('quiz-active', viewName === 'study' || viewName === 'exam');
    this._isCompletingSession = false;
    if (this._batteryCountTimer) { clearInterval(this._batteryCountTimer); this._batteryCountTimer = null; }
    if (this._batterySegTimer) { clearInterval(this._batterySegTimer); this._batterySegTimer = null; }

    if (!isSameView) {
      if (!window.matchMedia || !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        if (typeof sounds !== 'undefined' && sounds.playTabWhoosh) sounds.playTabWhoosh();
      }
    }

    document.querySelectorAll('.nav-item').forEach(item => {
      const isActive = item.dataset.view === viewName;
      item.classList.toggle('active', isActive);
      const navBtn = item.querySelector('button');
      if (navBtn) isActive ? navBtn.setAttribute('aria-current', 'page') : navBtn.removeAttribute('aria-current');
    });
    document.querySelectorAll('.bottom-nav-item').forEach(item => {
      const isActive = item.dataset.view === viewName;
      item.classList.toggle('active', isActive);
      isActive ? item.setAttribute('aria-current', 'page') : item.removeAttribute('aria-current');
    });

    document.querySelectorAll('.view-section').forEach(sec => sec.classList.remove('active'));
    const targetSection = document.getElementById(`view-${viewName}`);
    if (targetSection) {
      targetSection.classList.add('active');
      targetSection.style.removeProperty('display');
    }

    const studySec = document.getElementById('view-study');
    const examSec = document.getElementById('view-exam');
    if (viewName === 'exam') {
      if (studySec) { studySec.classList.remove('active'); studySec.style.setProperty('display', 'none', 'important'); }
    } else if (viewName === 'study') {
      if (examSec) { examSec.classList.remove('active'); examSec.style.setProperty('display', 'none', 'important'); }
    } else {
      if (studySec) studySec.style.setProperty('display', 'none', 'important');
      if (examSec) examSec.style.setProperty('display', 'none', 'important');
    }

    const viewTitles = {
      dashboard: 'Ôn Tập Cá Nhân', decks: 'Thư viện thẻ', bank: 'Ngân hàng câu hỏi',
      import: 'Dán câu hỏi AI', 'import-lms': 'Nhập từ LMS', stats: 'Thống kê', settings: 'Cài đặt & Sao lưu'
    };
    const titleEl = document.querySelector('.topbar-title');
    if (titleEl && viewTitles[viewName]) titleEl.textContent = viewTitles[viewName];

    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const mainEl = document.querySelector('.app-main');
    if (mainEl) mainEl.scrollTop = 0;

    if (this._navHydrateRafId !== null && this._navHydrateRafId !== undefined && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._navHydrateRafId);
      this._navHydrateRafId = null;
    }
    if (this.currentView !== viewName) return;
    if (!isSameView && targetSection && typeof this.arrivePage === 'function') {
      this.arrivePage(targetSection);
    }

    const scheduleColdHydration = (fn) => {
      const run = () => Promise.resolve(fn()).then(() => {
        if (this.currentView === viewName && targetSection && typeof this.observeArriveGroups === 'function') {
          this.observeArriveGroups(targetSection);
        }
      });
      if (typeof requestAnimationFrame === 'function') {
        this._navHydrateRafId = requestAnimationFrame(() => {
          this._navHydrateRafId = null;
          if (this.currentView !== viewName) return;
          run();
        });
      } else {
        run();
      }
    };

    const curRev = (typeof db !== 'undefined' && db.revision) ? db.revision : 1;
    if (viewName === 'dashboard') {
      if (!this._viewRendered.dashboard || this._renderedViewRevision?.dashboard !== curRev) this.renderDashboard();
    } else if (viewName === 'decks') {
      if (!this._viewRendered.decks || this._renderedViewRevision?.decks !== curRev) scheduleColdHydration(() => this.renderDecks());
      else if (typeof this._resumeDecksInfiniteScroll === 'function') this._resumeDecksInfiniteScroll();
    } else if (viewName === 'bank') {
      if (!this._viewRendered.bank || this._renderedViewRevision?.bank !== curRev) scheduleColdHydration(() => this.renderQuestionBank());
      else if (typeof this._resumeBankInfiniteScroll === 'function') this._resumeBankInfiniteScroll();
    } else if (viewName === 'import') {
      this.setupImportView(params);
    } else if (viewName === 'import-lms') {
      this.setupImportLmsView(params);
    } else if (viewName === 'stats') {
      if (!this._viewRendered.stats || this._renderedViewRevision?.stats !== curRev) scheduleColdHydration(() => this.renderStatsView());
    } else if (viewName === 'settings') {
      this.renderSettingsView();
    } else if (viewName === 'study') {
      if (this.activeSession?.cards?.length > 0) this.renderActiveStudyCard();
    }
  }
};

Object.assign(App, eventsModule, richTextModule, mediaModule, workerClientModule, modalsModule, dashboardModule, decksModule, bankModule, studyModule, examModule, importModule, statsModule, settingsModule, dedupModule, arriveModule);

(function (root) {
  if (!root) return;
  const existing = root.MindSparksSecurity || {};
  if (typeof existing.sanitizeImageUrl === 'function') {
    existing._coreSanitizeImageUrl = existing._coreSanitizeImageUrl || existing.sanitizeImageUrl;
  } else {
    existing.sanitizeImageUrl = (u, opts) => App.sanitizeImageUrl(u, opts);
    existing.isAllowedImageUrl = (u, opts) => App.isAllowedImageUrl(u, opts);
  }
  root.MindSparksSecurity = existing;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));

export const formatRichText = (t) => App.formatRichText(t);
export const remapExplanationLetters = (t, m) => App.remapExplanationLetters(t, m);
export const isWideMatrixOrTableOption = (t) => App.isWideMatrixOrTableOption(t);
export const getCardImages = (c, opts) => App.getCardImages(c, opts);
export const sanitizeImageUrl = (u, opts) => App.sanitizeImageUrl(u, opts);
export const isAllowedImageUrl = (u, opts) => App.isAllowedImageUrl(u, opts);
export const isQuestionMissingImage = (c) => App.isQuestionMissingImage(c);
export const getCardReviewReasons = (c) => App.getCardReviewReasons(c);
export const isCardNeedsReview = (c) => App.isCardNeedsReview(c);
export const countNeedsReviewCards = (cards) => App.countNeedsReviewCards(cards);
export const renderMissingImageBadgeHtml = (c) => App.renderMissingImageBadgeHtml(c);
export { formatCardsForAIReview };
const _globalBindings = {
  formatRichText, remapExplanationLetters, isWideMatrixOrTableOption, getCardImages,
  sanitizeImageUrl, isAllowedImageUrl, isQuestionMissingImage, getCardReviewReasons,
  isCardNeedsReview, countNeedsReviewCards, renderMissingImageBadgeHtml, formatCardsForAIReview
};
if (typeof window !== 'undefined') Object.assign(window, { App }, _globalBindings);
if (typeof global !== 'undefined') Object.assign(global, _globalBindings);

export { App };
export default App;

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if (document.readyState === 'interactive' || document.readyState === 'complete') {
    App.init();
  } else if (typeof window.addEventListener === 'function') {
    window.addEventListener('DOMContentLoaded', () => App.init());
  }
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) document.body.classList.add('tab-hidden');
    else document.body.classList.remove('tab-hidden');
  });
}
