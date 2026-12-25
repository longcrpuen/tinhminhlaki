export const NEW_CARDS_PER_DAY_KEY = 'tinhminh_new_cards_per_day';
export const NEW_CARDS_PER_DAY_DEFAULT = 30;
export const NEW_CARDS_PER_DAY_PRESETS = [20, 30, 50, 100, 0];
export const SRS_ALGORITHM_KEY = 'tinhminh_srs_algorithm';
export const SRS_ALGORITHM_DEFAULT = 'sm2';
export const NEW_STUDIED_TODAY_KEY = 'tinhminh_new_studied_today';
export const LAST_BACKUP_TS_KEY = 'tinhminh_last_backup_ts';
export const BACKUP_REMINDER_SNOOZE_KEY = 'tinhminh_backup_reminder_snooze_until';
export const FIRST_SEEN_TS_KEY = 'tinhminh_first_seen_ts';
export const BACKUP_REMINDER_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
export const BACKUP_REMINDER_SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;
export const BACKUP_REMINDER_MIN_CARDS = 20;
export const BACKUP_REMINDER_MIN_REVIEWS = 20;

export function shouldShowBackupReminder({
  totalCards = 0,
  totalReviews = 0,
  lastBackupTs = 0,
  firstSeenTs = 0,
  snoozeUntil = 0,
  now = Date.now()
} = {}) {
  const safeNow = Number.isFinite(Number(now)) && Number(now) > 0 ? Number(now) : Date.now();
  const cards = Number.isFinite(Number(totalCards)) ? Number(totalCards) : 0;
  const reviews = Number.isFinite(Number(totalReviews)) ? Number(totalReviews) : 0;
  const lastBackup = Number.isFinite(Number(lastBackupTs)) && Number(lastBackupTs) > 0 ? Number(lastBackupTs) : 0;
  const snooze = Number.isFinite(Number(snoozeUntil)) && Number(snoozeUntil) > 0 ? Number(snoozeUntil) : 0;
  const firstSeen = Number.isFinite(Number(firstSeenTs)) && Number(firstSeenTs) > 0 ? Number(firstSeenTs) : safeNow;

  if (cards < BACKUP_REMINDER_MIN_CARDS) return false;
  if (snooze > 0 && safeNow < snooze) return false;
  if (lastBackup > 0) {
    return (safeNow - lastBackup) >= BACKUP_REMINDER_INTERVAL_MS;
  }
  return reviews >= BACKUP_REMINDER_MIN_REVIEWS || (safeNow - firstSeen) >= BACKUP_REMINDER_INTERVAL_MS;
}

export const settingsModule = {
  _perfTierListenersBound: false,
  _autoFpsListenersBound: false,
  _fpsAutoDowngraded: false,
  _fpsMonitor: null,
  _lastAutoFps: null,

  applyPerfTier(modeOverride) {
    if (typeof document === 'undefined' || !document.body || !document.body.classList) return 'full';
    const pref = (typeof PERF_CONFIG !== 'undefined' && typeof PERF_CONFIG.getPerfTierPreference === 'function')
      ? PERF_CONFIG.getPerfTierPreference()
      : 'auto';
    if (modeOverride === 'full' || modeOverride === 'lite' || (!modeOverride && (pref === 'full' || pref === 'lite'))) {
      this._fpsAutoDowngraded = false;
      this._fpsMonitor?.stop();
    }
    const detectArg = typeof modeOverride === 'string'
      ? { mode: modeOverride, fpsDowngraded: this._fpsAutoDowngraded }
      : (modeOverride && typeof modeOverride === 'object')
        ? { ...modeOverride, fpsDowngraded: modeOverride.fpsDowngraded ?? this._fpsAutoDowngraded }
        : { fpsDowngraded: this._fpsAutoDowngraded };

    const resolved = (typeof PERF_CONFIG !== 'undefined' && typeof PERF_CONFIG.detectPerfTier === 'function')
      ? PERF_CONFIG.detectPerfTier(detectArg)
      : 'full';
    if (resolved === 'lite') {
      document.body.classList.add('perf-lite');
      document.body.classList.add('disable-backdrop-blur');
      this._fpsMonitor?.stop();
    } else {
      document.body.classList.remove('perf-lite');
      document.body.classList.remove('disable-backdrop-blur');
    }
    if (document.body.dataset) {
      document.body.dataset.perfTier = resolved;
    }
    if (typeof this.syncPerfTierUI === 'function') {
      this.syncPerfTierUI(resolved);
    }
    if (typeof this.syncAnimSpeedUI === 'function') {
      this.syncAnimSpeedUI();
    }
    return resolved;
  },

  setPerfTier(mode = 'auto') {
    const normalized = (mode === 'lite' || mode === 'full') ? mode : 'auto';
    this._fpsAutoDowngraded = false;
    this._lastAutoFps = null;
    if (typeof PERF_CONFIG !== 'undefined' && typeof PERF_CONFIG.setPerfTierPreference === 'function') {
      PERF_CONFIG.setPerfTierPreference(normalized);
    } else {
      try {
        if (typeof localStorage !== 'undefined' && localStorage) {
          localStorage.setItem('tinhminh_perf_tier', normalized);
        }
      } catch (_) {}
    }
    if (normalized === 'auto') {
      this._fpsMonitor?.reset();
    } else {
      this._fpsMonitor?.stop();
    }
    return this.applyPerfTier();
  },

  setupAutoFpsMonitor() {
    if (this._autoFpsListenersBound || typeof window === 'undefined') return;
    if (typeof PERF_CONFIG === 'undefined' || typeof PERF_CONFIG.createAutoFpsMonitor !== 'function') return;
    this._autoFpsListenersBound = true;

    this._fpsMonitor = PERF_CONFIG.createAutoFpsMonitor({
      getMode: () => PERF_CONFIG.getPerfTierPreference(),
      onDowngrade: ({ fps }) => {
        if (PERF_CONFIG.getPerfTierPreference() !== 'auto') return;
        this._fpsAutoDowngraded = true;
        this._lastAutoFps = fps;
        this.applyPerfTier();
      }
    });

    const onInteraction = () => {
      if (this._fpsAutoDowngraded) return;
      if (PERF_CONFIG.getPerfTierPreference() !== 'auto') return;
      if (typeof document !== 'undefined' && document.body?.classList?.contains('perf-lite')) return;
      this._fpsMonitor?.notifyInteraction();
    };

    if (typeof window.addEventListener === 'function') {
      ['scroll', 'wheel', 'touchmove', 'pointerdown', 'keydown'].forEach((evt) => {
        window.addEventListener(evt, onInteraction, { passive: true });
      });
    }
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this._fpsMonitor?.stop();
      });
    }
  },

  setupPerfTierListeners() {
    if (!this._perfTierListenersBound && typeof window !== 'undefined') {
      this._perfTierListenersBound = true;
      if (typeof window.addEventListener === 'function') {
        window.addEventListener('storage', (e) => {
          if (!e || !e.key || e.key === 'tinhminh_perf_tier') {
            this.applyPerfTier();
          }
        });
      }
      const mm = typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
      if (mm && typeof mm.addEventListener === 'function') {
        mm.addEventListener('change', () => this.applyPerfTier());
      }
    }
    this.setupAutoFpsMonitor();
  },

  syncPerfTierUI(resolvedTier) {
    if (typeof document === 'undefined') return;
    let pref = 'auto';
    if (typeof PERF_CONFIG !== 'undefined' && typeof PERF_CONFIG.getPerfTierPreference === 'function') {
      pref = PERF_CONFIG.getPerfTierPreference();
    } else {
      try {
        const raw = typeof localStorage !== 'undefined' && localStorage ? localStorage.getItem('tinhminh_perf_tier') : null;
        if (raw === 'lite' || raw === 'full' || raw === 'auto') pref = raw;
      } catch (_) {}
    }
    const resolved = resolvedTier || document.body?.dataset?.perfTier || (document.body?.classList?.contains('perf-lite') ? 'lite' : 'full');

    document.querySelectorAll('.perf-tier-btn[data-tier]').forEach((btn) => {
      const isActive = btn.dataset?.tier === pref;
      btn.classList?.toggle('active', isActive);
      if (typeof btn.setAttribute === 'function') {
        btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
      }
    });

    const badge = document.getElementById('perf-tier-resolved-badge');
    if (badge) {
      if (pref === 'auto' && resolved === 'lite' && this._fpsAutoDowngraded) {
        badge.textContent = 'Đang áp dụng: Siêu mượt (Tự động hạ do FPS thấp)';
      } else {
        badge.textContent = resolved === 'lite'
          ? 'Đang áp dụng: Siêu mượt (Lite)'
          : 'Đang áp dụng: Đầy đủ (Full)';
      }
      badge.classList?.toggle('is-lite', resolved === 'lite');
    }
  },

  _exportScope: 'all',
  _exportSubjectId: '',
  _exportDeckId: '',

  renderSettingsView() {
    const resolved = this.applyPerfTier();
    this.syncPerfTierUI(resolved);
    const activeTheme = (typeof document !== 'undefined' && document.documentElement?.getAttribute?.('data-theme')) || 'violet-rose';
    if (typeof this.syncThemeCardsUI === 'function') {
      this.syncThemeCardsUI(activeTheme);
    }
    if (typeof this.syncAsciiSceneUI === 'function') {
      this.syncAsciiSceneUI();
    }
    if (typeof this.syncAnimSpeedUI === 'function') {
      this.syncAnimSpeedUI();
    }
    if (typeof this.syncNewCardsPerDayUI === 'function') {
      this.syncNewCardsPerDayUI();
    }
    if (typeof this.syncSrsAlgorithmUI === 'function') {
      this.syncSrsAlgorithmUI();
    }
    if (typeof this.syncTtsSettingsUI === 'function') {
      this.syncTtsSettingsUI();
    }
    if (typeof this.refreshSelectiveExportControls === 'function') {
      this.refreshSelectiveExportControls();
    }
    if (typeof this.syncLegacyDbCleanupUI === 'function') {
      Promise.resolve(this.syncLegacyDbCleanupUI()).catch(() => {});
    }
    this.syncRollbackSnapshotsUI?.();
  },

  shouldShowBackupReminder(params) {
    return shouldShowBackupReminder(params);
  },

  _getLocalDateKey(nowInput = new Date()) {
    if (typeof db !== 'undefined' && db && typeof db._formatLocalDateKey === 'function') {
      return db._formatLocalDateKey(nowInput);
    }
    const d = nowInput instanceof Date ? nowInput : new Date(nowInput);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  },

  getNewCardsPerDayLimit() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const raw = localStorage.getItem(NEW_CARDS_PER_DAY_KEY);
        if (raw !== null && raw !== '') {
          const parsed = Number(raw);
          if (Number.isInteger(parsed) && parsed >= 0) {
            return parsed;
          }
        }
      }
    } catch (_) {}
    return NEW_CARDS_PER_DAY_DEFAULT;
  },

  setNewCardsPerDayLimit(val, options = {}) {
    const parsed = Number(val);
    const normalized = (Number.isInteger(parsed) && parsed >= 0) ? parsed : NEW_CARDS_PER_DAY_DEFAULT;
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(NEW_CARDS_PER_DAY_KEY, String(normalized));
      }
    } catch (_) {}
    this.syncNewCardsPerDayUI(normalized);
    if (this._viewRendered && typeof this._viewRendered === 'object') {
      this._viewRendered.dashboard = false;
    }
    if (typeof this.updateGlobalStats === 'function') {
      Promise.resolve(this.updateGlobalStats()).catch(() => {});
    }
    if (!options?.silent && typeof this.showToast === 'function') {
      const msg = normalized === 0
        ? 'Đã đặt giới hạn thẻ mới mỗi ngày: Không giới hạn'
        : `Đã đặt giới hạn thẻ mới mỗi ngày: ${normalized} thẻ`;
      this.showToast(msg, 'info');
    }
    return normalized;
  },

  _readNewStudiedRecord(nowInput = new Date()) {
    const todayKey = this._getLocalDateKey(nowInput);
    const empty = { date: todayKey, count: 0, bySubject: {} };
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const raw = localStorage.getItem(NEW_STUDIED_TODAY_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.date === todayKey) {
            const count = Number.isInteger(parsed.count) && parsed.count >= 0 ? parsed.count : 0;
            const bySubject = {};
            if (parsed.bySubject && typeof parsed.bySubject === 'object' && !Array.isArray(parsed.bySubject)) {
              for (const [k, v] of Object.entries(parsed.bySubject)) {
                if (k && Number.isInteger(v) && v >= 0) bySubject[k] = v;
              }
            }
            return { date: todayKey, count, bySubject };
          }
        }
      }
    } catch (_) {}
    return empty;
  },

  getNewCardsStudiedToday(nowInput = new Date(), subjectId = null) {
    const record = this._readNewStudiedRecord(nowInput);
    const normalizedSubj = (subjectId && subjectId !== 'all') ? String(subjectId) : null;
    if (normalizedSubj) {
      return record.bySubject[normalizedSubj] || 0;
    }
    return record.count;
  },

  incrementNewCardsStudiedToday(nowInput = new Date(), subjectId = null) {
    const record = this._readNewStudiedRecord(nowInput);
    record.count += 1;
    const normalizedSubj = (subjectId && subjectId !== 'all') ? String(subjectId) : null;
    if (normalizedSubj) {
      record.bySubject[normalizedSubj] = (record.bySubject[normalizedSubj] || 0) + 1;
    }
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(NEW_STUDIED_TODAY_KEY, JSON.stringify(record));
      }
    } catch (_) {}
    if (typeof document !== 'undefined') {
      this.syncNewCardsPerDayUI();
    }
    return normalizedSubj ? record.bySubject[normalizedSubj] : record.count;
  },

  decrementNewCardsStudiedToday(nowInput = new Date(), subjectId = null) {
    const record = this._readNewStudiedRecord(nowInput);
    record.count = Math.max(0, record.count - 1);
    const normalizedSubj = (subjectId && subjectId !== 'all') ? String(subjectId) : null;
    if (normalizedSubj) {
      record.bySubject[normalizedSubj] = Math.max(0, (record.bySubject[normalizedSubj] || 0) - 1);
    }
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(NEW_STUDIED_TODAY_KEY, JSON.stringify(record));
      }
    } catch (_) {}
    if (typeof document !== 'undefined') {
      this.syncNewCardsPerDayUI();
    }
    return normalizedSubj ? record.bySubject[normalizedSubj] : record.count;
  },

  getDueCardsCapOptions(nowInput = new Date(), subjectId = null) {
    const limit = this.getNewCardsPerDayLimit();
    const normalizedSubj = (subjectId && subjectId !== 'all') ? String(subjectId) : null;
    return {
      newCardLimit: limit,
      newStudiedToday: limit > 0 ? this.getNewCardsStudiedToday(nowInput, normalizedSubj) : 0
    };
  },

  syncNewCardsPerDayUI(limitOverride) {
    if (typeof document === 'undefined') return;
    const parsedOverride = limitOverride !== undefined ? Number(limitOverride) : NaN;
    const limit = (Number.isInteger(parsedOverride) && parsedOverride >= 0)
      ? parsedOverride
      : this.getNewCardsPerDayLimit();
    const studied = this.getNewCardsStudiedToday();

    if (typeof document.querySelectorAll === 'function') {
      document.querySelectorAll('.new-cards-limit-btn[data-limit]').forEach((btn) => {
        const btnLimit = Number(btn.dataset?.limit);
        const isActive = btnLimit === limit;
        btn.classList?.toggle('active', isActive);
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
        }
      });
    }

    const badge = document.getElementById('new-cards-limit-badge');
    if (badge) {
      badge.textContent = limit > 0
        ? `Hôm nay: ${studied} / ${limit}`
        : `Không giới hạn (Hôm nay: ${studied})`;
    }
  },

  async initSrsAlgorithm() {
    let stored = null;
    if (typeof db !== 'undefined' && db && typeof db.getMeta === 'function') {
      try {
        stored = await db.getMeta('srsAlgorithm', null);
      } catch (_) {}
    }
    if (stored !== 'fsrs' && stored !== 'sm2') {
      try {
        if (typeof localStorage !== 'undefined' && localStorage) {
          stored = localStorage.getItem(SRS_ALGORITHM_KEY);
        }
      } catch (_) {}
    }
    const mode = stored === 'fsrs' ? 'fsrs' : SRS_ALGORITHM_DEFAULT;
    if (typeof SRS !== 'undefined' && SRS && typeof SRS.setAlgorithm === 'function') {
      SRS.setAlgorithm(mode);
    }
    if (typeof this.syncSrsAlgorithmUI === 'function') {
      this.syncSrsAlgorithmUI(mode);
    }
    return mode;
  },

  getSrsAlgorithm() {
    if (typeof SRS !== 'undefined' && SRS && typeof SRS.getAlgorithm === 'function') {
      return SRS.getAlgorithm();
    }
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const raw = localStorage.getItem(SRS_ALGORITHM_KEY);
        if (raw === 'fsrs' || raw === 'sm2') return raw;
      }
    } catch (_) {}
    return SRS_ALGORITHM_DEFAULT;
  },

  setSrsAlgorithm(mode, options = {}) {
    const normalized = mode === 'fsrs' ? 'fsrs' : 'sm2';
    if (typeof SRS !== 'undefined' && SRS && typeof SRS.setAlgorithm === 'function') {
      SRS.setAlgorithm(normalized);
    } else {
      try {
        if (typeof localStorage !== 'undefined' && localStorage) {
          localStorage.setItem(SRS_ALGORITHM_KEY, normalized);
        }
      } catch (_) {}
    }
    if (typeof db !== 'undefined' && db && typeof db.setMeta === 'function') {
      Promise.resolve(db.setMeta('srsAlgorithm', normalized)).catch(() => {});
    }
    this.syncSrsAlgorithmUI(normalized);
    if (this._viewRendered && typeof this._viewRendered === 'object') {
      this._viewRendered.stats = false;
    }
    if (!options?.silent && typeof this.showToast === 'function') {
      const msg = normalized === 'fsrs'
        ? 'Đã chuyển thuật toán lặp lại sang FSRS-5 (Thích ứng)'
        : 'Đã chuyển thuật toán lặp lại sang SM-2 (Chuẩn)';
      this.showToast(msg, 'info');
    }
    return normalized;
  },

  syncSrsAlgorithmUI(modeOverride) {
    if (typeof document === 'undefined') return;
    const mode = (modeOverride === 'fsrs' || modeOverride === 'sm2')
      ? modeOverride
      : this.getSrsAlgorithm();

    if (typeof document.querySelectorAll === 'function') {
      document.querySelectorAll('.srs-algo-btn[data-algorithm]').forEach((btn) => {
        const isActive = btn.dataset?.algorithm === mode;
        btn.classList?.toggle('active', isActive);
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
        }
      });
    }

    const badge = document.getElementById('srs-algorithm-badge');
    if (badge) {
      badge.textContent = mode === 'fsrs' ? 'Đang dùng: FSRS-5' : 'Đang dùng: SM-2';
    }
  },

  _readStorageTs(key) {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        const raw = localStorage.getItem(key);
        if (raw !== null && raw !== '') {
          const parsed = Number(raw);
          if (Number.isFinite(parsed) && parsed > 0) return parsed;
        }
      }
    } catch (_) {}
    return 0;
  },

  getLastBackupTimestamp() {
    return this._readStorageTs(LAST_BACKUP_TS_KEY);
  },

  getBackupReminderSnoozeUntil() {
    return this._readStorageTs(BACKUP_REMINDER_SNOOZE_KEY);
  },

  ensureFirstSeenTimestamp(now = Date.now()) {
    const existing = this._readStorageTs(FIRST_SEEN_TS_KEY);
    if (existing > 0) return existing;
    const safeNow = Number.isFinite(Number(now)) && Number(now) > 0 ? Number(now) : Date.now();
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(FIRST_SEEN_TS_KEY, String(safeNow));
      }
    } catch (_) {}
    return safeNow;
  },

  hideBackupReminderBanner() {
    if (typeof document === 'undefined') return;
    const banner = document.getElementById('backup-reminder-banner');
    if (banner) banner.hidden = true;
  },

  recordBackupExported(now = Date.now()) {
    const safeNow = Number.isFinite(Number(now)) && Number(now) > 0 ? Number(now) : Date.now();
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(LAST_BACKUP_TS_KEY, String(safeNow));
      }
    } catch (_) {}
    this.hideBackupReminderBanner();
    return safeNow;
  },

  snoozeBackupReminder(now = Date.now()) {
    const safeNow = Number.isFinite(Number(now)) && Number(now) > 0 ? Number(now) : Date.now();
    const until = safeNow + BACKUP_REMINDER_SNOOZE_MS;
    try {
      if (typeof localStorage !== 'undefined' && localStorage) {
        localStorage.setItem(BACKUP_REMINDER_SNOOZE_KEY, String(until));
      }
    } catch (_) {}
    this.hideBackupReminderBanner();
    if (typeof this.showToast === 'function') {
      this.showToast('Đã tạm ẩn nhắc sao lưu trong 3 ngày.', 'info');
    }
    return until;
  },

  updateBackupReminderBanner({ totalCards = 0, totalReviews = 0, now = Date.now() } = {}) {
    const safeNow = Number.isFinite(Number(now)) && Number(now) > 0 ? Number(now) : Date.now();
    const firstSeenTs = this.ensureFirstSeenTimestamp(safeNow);
    const lastBackupTs = this.getLastBackupTimestamp();
    const snoozeUntil = this.getBackupReminderSnoozeUntil();
    const visible = shouldShowBackupReminder({
      totalCards,
      totalReviews,
      lastBackupTs,
      firstSeenTs,
      snoozeUntil,
      now: safeNow
    });

    if (typeof document !== 'undefined') {
      const banner = document.getElementById('backup-reminder-banner');
      if (banner) {
        banner.hidden = !visible;
        if (visible) {
          const textEl = document.getElementById('backup-reminder-text');
          if (textEl) {
            textEl.textContent = lastBackupTs > 0
              ? 'Đã hơn 7 ngày chưa sao lưu — tải file backup để tránh mất dữ liệu trình duyệt.'
              : 'Bạn chưa sao lưu dữ liệu — tải file backup để tránh mất dữ liệu trình duyệt.';
          }
        }
      }
    }
    return visible;
  },

  async handleBackupExportClick({ forceFull = false } = {}) {
    const prevScope = this._exportScope;
    const prevShowToast = this.showToast;
    const scopeEl = typeof document !== 'undefined' ? document.getElementById('setting-export-scope') : null;
    const effectiveScope = forceFull ? 'all' : (this._exportScope || scopeEl?.value || 'all');
    if (forceFull) {
      this._exportScope = 'all';
    }

    const beforeTs = this.getLastBackupTimestamp();
    let exportSucceeded = false;
    let exportFailed = false;

    if (typeof prevShowToast === 'function') {
      this.showToast = (msg, type, ...rest) => {
        if (type === 'success') exportSucceeded = true;
        if (type === 'error') exportFailed = true;
        return prevShowToast.call(this, msg, type, ...rest);
      };
    }

    const runExport = async () => {
      if (typeof this.exportBackup === 'function') {
        return await this.exportBackup();
      }
      return undefined;
    };

    try {
      const bannerBtn = (forceFull && typeof document !== 'undefined')
        ? document.getElementById('btn-backup-reminder-export')
        : null;
      if (bannerBtn && typeof this.withButtonLoading === 'function') {
        await this.withButtonLoading(bannerBtn, runExport, 'Đang xuất...');
      } else {
        await runExport();
      }
    } finally {
      if (typeof prevShowToast === 'function') {
        this.showToast = prevShowToast;
      }
      if (forceFull) {
        this._exportScope = prevScope;
      }
    }

    if (effectiveScope === 'all' && !exportFailed && (exportSucceeded || this.getLastBackupTimestamp() > beforeTs)) {
      this.recordBackupExported();
    }
  },

  async refreshSelectiveExportControls() {
    if (typeof document === 'undefined' || typeof db === 'undefined') return;
    const scope = (this._exportScope === 'subject' || this._exportScope === 'deck') ? this._exportScope : 'all';
    this._exportScope = scope;

    const scopeLabels = {
      all: 'Toàn bộ thư viện',
      subject: 'Theo Môn học',
      deck: 'Theo Bộ thẻ'
    };
    const scopeSelect = document.getElementById('setting-export-scope');
    if (scopeSelect) scopeSelect.value = scope;
    const scopeLabelEl = document.getElementById('export-scope-dropdown-label');
    if (scopeLabelEl) scopeLabelEl.textContent = scopeLabels[scope];
    const scopeMenu = document.getElementById('export-scope-dropdown-menu');
    if (scopeMenu && typeof scopeMenu.querySelectorAll === 'function') {
      scopeMenu.querySelectorAll('.cyber-dropdown-item').forEach((item) => {
        const isActive = item.dataset?.scope === scope;
        item.classList?.toggle('active', isActive);
        item.setAttribute?.('aria-selected', isActive ? 'true' : 'false');
      });
    }

    const subjGroup = document.getElementById('export-subject-group');
    const deckGroup = document.getElementById('export-deck-group');
    if (subjGroup) subjGroup.style.display = scope === 'all' ? 'none' : 'block';
    if (deckGroup) deckGroup.style.display = scope === 'deck' ? 'block' : 'none';

    const [subjects, decks, cards] = await Promise.all([
      db.getAllSubjects(),
      db.getAllDecks(),
      db.getAllCards()
    ]);

    const subjMap = new Map(subjects.map((s) => [s.id, s]));
    const deckCardCounts = new Map();
    const subjCardCounts = new Map();
    for (const c of cards) {
      if (c.deckId) deckCardCounts.set(c.deckId, (deckCardCounts.get(c.deckId) || 0) + 1);
      const sid = c.subjectId || 'subj_unassigned';
      subjCardCounts.set(sid, (subjCardCounts.get(sid) || 0) + 1);
    }

    if (scope === 'subject') {
      if (!this._exportSubjectId || this._exportSubjectId === 'all' || !subjMap.has(this._exportSubjectId)) {
        this._exportSubjectId = subjects[0]?.id || 'subj_unassigned';
      }
    } else if (scope === 'deck') {
      if (!this._exportSubjectId || (this._exportSubjectId !== 'all' && !subjMap.has(this._exportSubjectId))) {
        this._exportSubjectId = 'all';
      }
    }

    const subjSelect = document.getElementById('setting-export-subject');
    const subjLabel = document.getElementById('export-subject-dropdown-label');
    const subjMenu = document.getElementById('export-subject-dropdown-menu');
    const subjIcon = document.getElementById('export-subject-dropdown-icon');

    if (subjSelect) {
      let optsHtml = scope === 'deck' ? '<option value="all">Tất cả môn học</option>' : '';
      optsHtml += subjects.map((s) => `<option value="${this._escapeHtml(s.id)}">${this._escapeHtml(s.name)}</option>`).join('');
      subjSelect.innerHTML = optsHtml;
      subjSelect.value = this._exportSubjectId || (scope === 'deck' ? 'all' : '');
    }

    const activeSubj = subjMap.get(this._exportSubjectId);
    if (subjLabel) {
      subjLabel.textContent = (scope === 'deck' && this._exportSubjectId === 'all')
        ? 'Tất cả môn học'
        : (activeSubj ? activeSubj.name : 'Chọn môn học...');
    }
    if (subjIcon) {
      subjIcon.innerHTML = (scope === 'deck' && this._exportSubjectId === 'all')
        ? this.getMonoSvg('globe')
        : this.renderSubjectIcon(activeSubj?.icon);
    }
    if (subjMenu) {
      let menuHtml = '';
      if (scope === 'deck') {
        const isAllSubj = this._exportSubjectId === 'all';
        menuHtml += `
          <button type="button" class="cyber-dropdown-item ${isAllSubj ? 'active' : ''}" role="option" aria-selected="${isAllSubj ? 'true' : 'false'}" data-action="select-export-subject" data-subject-id="all">
            <span>${this.getMonoSvg('globe')} Tất cả môn học</span>
            <span class="item-count">(${decks.length})</span>
          </button>
        `;
      }
      subjects.forEach((s) => {
        const isActive = s.id === this._exportSubjectId;
        const cnt = scope === 'deck'
          ? decks.filter((d) => (d.subjectId || 'subj_unassigned') === s.id).length
          : (subjCardCounts.get(s.id) || 0);
        const unitLabel = scope === 'deck' ? `${cnt} bộ` : `${cnt} câu`;
        menuHtml += `
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" role="option" aria-selected="${isActive ? 'true' : 'false'}" data-action="select-export-subject" data-subject-id="${this._escapeHtml(s.id)}">
            <span>${this.renderSubjectIcon(s.icon)} ${this._escapeHtml(s.name)}</span>
            <span class="item-count">(${unitLabel})</span>
          </button>
        `;
      });
      subjMenu.innerHTML = menuHtml;
    }

    const filteredDecks = (scope === 'deck' && this._exportSubjectId && this._exportSubjectId !== 'all')
      ? decks.filter((d) => (d.subjectId || 'subj_unassigned') === this._exportSubjectId)
      : decks;

    if (!this._exportDeckId || !filteredDecks.some((d) => d.id === this._exportDeckId)) {
      this._exportDeckId = filteredDecks[0]?.id || '';
    }

    const deckSelect = document.getElementById('setting-export-deck');
    const deckLabel = document.getElementById('export-deck-dropdown-label');
    const deckMenu = document.getElementById('export-deck-dropdown-menu');
    if (deckSelect) {
      deckSelect.innerHTML = filteredDecks.length > 0
        ? filteredDecks.map((d) => `<option value="${this._escapeHtml(d.id)}">${this._escapeHtml(d.name)}</option>`).join('')
        : '<option value="">Không có bộ thẻ nào</option>';
      deckSelect.value = this._exportDeckId || '';
    }
    const activeDeck = filteredDecks.find((d) => d.id === this._exportDeckId);
    if (deckLabel) {
      deckLabel.textContent = activeDeck
        ? `${activeDeck.name} (${deckCardCounts.get(activeDeck.id) || 0})`
        : 'Không có bộ thẻ nào';
    }
    if (deckMenu) {
      if (filteredDecks.length === 0) {
        deckMenu.innerHTML = '<div class="cyber-dropdown-empty">Chưa có bộ thẻ nào trong môn này.</div>';
      } else {
        deckMenu.innerHTML = filteredDecks.map((d) => {
          const isActive = d.id === this._exportDeckId;
          const cnt = deckCardCounts.get(d.id) || 0;
          return `
            <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" role="option" aria-selected="${isActive ? 'true' : 'false'}" data-action="select-export-deck" data-deck-id="${this._escapeHtml(d.id)}">
              <span>${this._escapeHtml(d.name)}</span>
              <span class="item-count">(${cnt} câu)</span>
            </button>
          `;
        }).join('');
      }
    }

    const summaryEl = document.getElementById('export-scope-summary');
    if (summaryEl) {
      if (scope === 'all') {
        summaryEl.textContent = `Sẽ xuất toàn bộ ${subjects.length} môn học, ${decks.length} bộ thẻ và ${cards.length} câu hỏi (kèm ảnh đính kèm).`;
      } else if (scope === 'subject') {
        const sDecks = decks.filter((d) => (d.subjectId || 'subj_unassigned') === this._exportSubjectId);
        const sDeckIds = new Set(sDecks.map((d) => d.id));
        const sCards = cards.filter((c) => (c.subjectId || 'subj_unassigned') === this._exportSubjectId || sDeckIds.has(c.deckId));
        summaryEl.textContent = activeSubj
          ? `Môn "${activeSubj.name}": ${sDecks.length} bộ thẻ, ${sCards.length} câu hỏi.`
          : 'Vui lòng chọn môn học để xuất.';
      } else {
        const dCount = activeDeck ? (deckCardCounts.get(activeDeck.id) || 0) : 0;
        summaryEl.textContent = activeDeck
          ? `Bộ thẻ "${activeDeck.name}": ${dCount} câu hỏi (tương thích hoàn toàn khi nhập lại).`
          : 'Không có bộ thẻ nào phù hợp để xuất.';
      }
    }
  },

  toggleExportScopeDropdown(e) {
    this._toggleModalCyberDropdownById('export-scope-dropdown-wrap', e);
  },

  selectExportScope(scope) {
    this._exportScope = (scope === 'subject' || scope === 'deck') ? scope : 'all';
    if (this._exportScope === 'subject' && (!this._exportSubjectId || this._exportSubjectId === 'all')) {
      this._exportSubjectId = '';
    }
    this.closeAllCyberDropdowns();
    if (typeof this._resetAllModalCyberDropdownMenus === 'function') this._resetAllModalCyberDropdownMenus();
    return this.refreshSelectiveExportControls();
  },

  toggleExportSubjectDropdown(e) {
    this._toggleModalCyberDropdownById('export-subject-dropdown-wrap', e);
  },

  selectExportSubject(subjectId) {
    this._exportSubjectId = subjectId || '';
    if (this._exportScope === 'deck') {
      this._exportDeckId = '';
    }
    this.closeAllCyberDropdowns();
    if (typeof this._resetAllModalCyberDropdownMenus === 'function') this._resetAllModalCyberDropdownMenus();
    return this.refreshSelectiveExportControls();
  },

  toggleExportDeckDropdown(e) {
    this._toggleModalCyberDropdownById('export-deck-dropdown-wrap', e);
  },

  selectExportDeck(deckId) {
    this._exportDeckId = deckId || '';
    this.closeAllCyberDropdowns();
    if (typeof this._resetAllModalCyberDropdownMenus === 'function') this._resetAllModalCyberDropdownMenus();
    return this.refreshSelectiveExportControls();
  },

  // --- 4-THEME SYSTEM (violet-rose, monochrome, white-orange, ascii) ---
  _asciiBgLoadPromise: null,
  _pendingAsciiPreset: null,

  _ensureAsciiBgLoaded() {
    if (typeof window !== 'undefined' && window.AsciiBg) {
      return Promise.resolve(window.AsciiBg);
    }
    if (this._asciiBgLoadPromise) {
      return this._asciiBgLoadPromise;
    }
    if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return Promise.resolve(null);
    }

    const existingScript = typeof document.querySelector === 'function'
      ? document.querySelector('script[data-ascii-bg-loader="true"], script[src="./js/ascii-bg.js"]')
      : null;

    this._asciiBgLoadPromise = new Promise((resolve) => {
      let settled = false;
      const finish = (api, clearPromise = false) => {
        if (settled) return;
        settled = true;
        if (clearPromise) this._asciiBgLoadPromise = null;
        resolve(api || null);
      };

      const scriptEl = existingScript || document.createElement('script');
      if (!existingScript) {
        scriptEl.src = './js/ascii-bg.js';
        scriptEl.async = true;
        if (scriptEl.dataset) scriptEl.dataset.asciiBgLoader = 'true';
        else if (typeof scriptEl.setAttribute === 'function') scriptEl.setAttribute('data-ascii-bg-loader', 'true');
      }

      const cleanupFailedScript = () => {
        if (typeof scriptEl.remove === 'function') {
          scriptEl.remove();
        } else if (scriptEl.parentNode && typeof scriptEl.parentNode.removeChild === 'function') {
          scriptEl.parentNode.removeChild(scriptEl);
        }
      };

      const onLoad = () => {
        const api = typeof window !== 'undefined' ? (window.AsciiBg || null) : null;
        if (!api) cleanupFailedScript();
        finish(api, !api);
      };
      const onError = () => {
        cleanupFailedScript();
        finish(null, true);
      };

      if (typeof scriptEl.addEventListener === 'function') {
        scriptEl.addEventListener('load', onLoad, { once: true });
        scriptEl.addEventListener('error', onError, { once: true });
      } else {
        scriptEl.onload = onLoad;
        scriptEl.onerror = onError;
      }

      if (!existingScript) {
        const host = document.head || document.body || document.documentElement;
        if (host && typeof host.appendChild === 'function') {
          host.appendChild(scriptEl);
        } else {
          finish(null, true);
          return;
        }
      }

      if (typeof window !== 'undefined' && window.AsciiBg) {
        finish(window.AsciiBg, false);
      }
    });

    return this._asciiBgLoadPromise;
  },

  async syncLegacyDbCleanupUI() {
    if (typeof document === 'undefined') return false;
    const btn = document.getElementById('btn-cleanup-legacy-db');
    if (!btn) return false;
    if (typeof db === 'undefined' || !db || typeof db.getDeletableLegacyDatabases !== 'function') {
      btn.hidden = true;
      return false;
    }
    try {
      const eligible = await db.getDeletableLegacyDatabases();
      btn.hidden = eligible.length === 0;
      if (!btn.hidden) btn.textContent = `Xóa dữ liệu bản cũ đã xác minh (${eligible.length})`;
      return !btn.hidden;
    } catch (_) {
      btn.hidden = true;
      return false;
    }
  },

  async handleCleanupLegacyDb() {
    if (typeof db === 'undefined' || !db || typeof db.deleteLegacyDatabases !== 'function') {
      this.showToast?.('Không thể truy cập trình quản lý cơ sở dữ liệu.', 'error');
      return false;
    }
    try {
      const eligible = await db.getDeletableLegacyDatabases();
      if (eligible.length === 0) {
        await this.syncLegacyDbCleanupUI();
        this.showToast?.('Chưa có cơ sở dữ liệu bản cũ đủ điều kiện xóa.', 'warning');
        return false;
      }
      const confirmed = await this.openConfirmDialog?.({
        title: 'Xóa dữ liệu bản cũ đã xác minh?',
        message: `Đã xác minh các cơ sở dữ liệu sau đã được chuyển dữ liệu hoặc không chứa dữ liệu: ${eligible.join(', ')}. Bạn có muốn xóa chúng để giải phóng bộ nhớ không?`,
        confirmText: 'Xóa dữ liệu cũ',
        cancelText: 'Hủy',
        danger: true
      });
      if (!confirmed) return false;
      const res = await db.deleteLegacyDatabases(eligible);
      await this.syncLegacyDbCleanupUI();
      if (res?.deleted) {
        this.showToast?.('Đã xóa dữ liệu bản cũ đã xác minh.', 'success');
        return true;
      }
      this.showToast?.(res?.error || 'Không thể xóa dữ liệu bản cũ.', 'warning');
    } catch (err) {
      this.showToast?.(`Không thể xóa dữ liệu bản cũ. ${err.message}`, 'warning');
    }
    return false;
  },

  async syncRollbackSnapshotsUI() {
    if (typeof document === 'undefined' || typeof db === 'undefined') return;
    const section = document.getElementById('rollback-snapshots');
    const actions = document.getElementById('rollback-snapshot-actions');
    if (!section || !actions) return;
    try {
      const snapshots = await db.getSnapshots();
      const buttons = (Array.isArray(snapshots) ? snapshots : []).filter(snapshot =>
        typeof snapshot?.id === 'string' && Number.isFinite(snapshot.timestamp)).map(snapshot => {
        const timestamp = new Date(snapshot.timestamp).toLocaleString('vi-VN');
        const count = snapshot.cardsCount ?? snapshot.cards?.length ?? 0;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-secondary';
        button.textContent = `Khôi phục ${timestamp} (${count} câu)`;
        button.addEventListener('click', () => this.handleRestoreRollbackSnapshot(snapshot, timestamp, count));
        return button;
      });
      actions.replaceChildren(...buttons);
      section.hidden = buttons.length === 0;
    } catch (_) {
      section.hidden = true;
    }
  },

  async handleRestoreRollbackSnapshot(snapshot, timestamp, count) {
    const legacyNote = snapshot.review_logs === undefined ? ' Điểm khôi phục này không chứa lịch sử ôn tập.' : '';
    const confirmed = await this.openConfirmDialog?.({
      title: 'Khôi phục thư viện từ điểm đã lưu?',
      message: `Thư viện hiện tại sẽ được thay bằng điểm khôi phục lúc ${timestamp}, gồm ${count} câu hỏi.${legacyNote}`,
      confirmText: 'Khôi phục',
      cancelText: 'Hủy',
      danger: true
    });
    if (!confirmed) return false;
    try {
      const result = await db.restoreSnapshot(snapshot.id);
      this.markDbDirty?.();
      this.showToast?.(`Đã khôi phục ${result.decksCount} bộ thẻ và ${result.cardsCount} câu hỏi.`, 'success');
      this.updateGlobalStats?.();
      this.refreshSelectiveExportControls?.();
      await this.syncRollbackSnapshotsUI();
      return true;
    } catch (err) {
      this.showToast?.(`Không thể khôi phục thư viện. ${err.message}`, 'error');
      await this.syncRollbackSnapshotsUI();
      return false;
    }
  },

  resolveThemeTransitionOrigin(originOrEvent) {
    const vw = (typeof window !== 'undefined' && Number.isFinite(window.innerWidth) && window.innerWidth > 0)
      ? window.innerWidth
      : 1280;
    const vh = (typeof window !== 'undefined' && Number.isFinite(window.innerHeight) && window.innerHeight > 0)
      ? window.innerHeight
      : 720;

    if (originOrEvent && Number.isFinite(originOrEvent.x) && Number.isFinite(originOrEvent.y)) {
      return { x: originOrEvent.x, y: originOrEvent.y };
    }

    const ev = (originOrEvent && originOrEvent.event) ? originOrEvent.event : originOrEvent;
    if (ev && Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY) && (ev.clientX !== 0 || ev.clientY !== 0)) {
      return { x: ev.clientX, y: ev.clientY };
    }

    const triggerEl = (originOrEvent && originOrEvent.triggerEl) ||
      (ev && ev.currentTarget && typeof ev.currentTarget.getBoundingClientRect === 'function' ? ev.currentTarget : null);
    if (triggerEl && typeof triggerEl.getBoundingClientRect === 'function') {
      const rect = triggerEl.getBoundingClientRect();
      if (rect && (rect.width > 0 || rect.height > 0)) {
        return {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2
        };
      }
    }

    return { x: vw / 2, y: vh / 2 };
  },

  shouldUseThemeViewTransition(currentTheme, nextTheme, options = {}) {
    if (options && options.animate === false) return false;
    if (!nextTheme || nextTheme === currentTheme) return false;
    if (typeof document === 'undefined' || typeof document.startViewTransition !== 'function') return false;
    if (document.hidden) return false;
    if (document.body && document.body.classList && document.body.classList.contains('perf-lite')) return false;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    }
    return true;
  },

  applyThemeCore(theme, { targetBg = null, seq = 0 } = {}) {
    const rootEl = typeof document !== 'undefined' ? document.documentElement : null;
    if (rootEl) {
      rootEl.classList.add('theme-switching');
      rootEl.setAttribute('data-theme', theme);
    }
    if (typeof document !== 'undefined' && document.body) {
      document.body.dataset.theme = theme;
    }
    const colorModeMap = {
      'violet-rose': 'purple-pink',
      'purple-pink': 'purple-pink',
      'monochrome': 'bw-dark',
      'bw-dark': 'bw-dark',
      'white-orange': 'white-orange',
      'ascii': 'ascii'
    };
    const colorMode = colorModeMap[theme] || theme;
    if (rootEl) rootEl.setAttribute('data-color-mode', colorMode);
    if (typeof document !== 'undefined' && document.body) {
      document.body.dataset.colorMode = colorMode;
    }
    if (typeof document !== 'undefined') {
      const csMeta = document.querySelector('meta[name="color-scheme"]');
      if (csMeta) csMeta.setAttribute('content', theme === 'white-orange' ? 'light' : 'dark');
      const tcMeta = document.querySelector('meta[name="theme-color"]');
      const themeColorMap = {
        'violet-rose': '#a78bfa',
        'monochrome': '#050505',
        'white-orange': '#fff7ed',
        'ascii': '#04130d'
      };
      if (tcMeta) tcMeta.setAttribute('content', themeColorMap[theme] || '#a78bfa');
    }

    if (targetBg) {
      this._bgReqSeq = (this._bgReqSeq || 0) + 1;
      if (typeof this._applyBackgroundLayerImmediate === 'function') {
        this._applyBackgroundLayerImmediate(targetBg, targetBg);
      }
      if (typeof this._mirrorBgToStorage === 'function') {
        this._mirrorBgToStorage(targetBg);
      }
    } else if (theme === 'ascii' && typeof this._syncBootBgAttr === 'function') {
      this._syncBootBgAttr('none');
    }

    if (theme === 'ascii') {
      if (typeof window !== 'undefined' && window.AsciiBg) {
        if (this._pendingAsciiPreset && typeof window.AsciiBg.selectPreset === 'function') {
          window.AsciiBg.selectPreset(this._pendingAsciiPreset);
          this._pendingAsciiPreset = null;
        }
        window.AsciiBg.start();
      } else if (typeof this._ensureAsciiBgLoaded === 'function') {
        this._ensureAsciiBgLoaded().then((api) => {
          const activeNow = typeof document !== 'undefined' && document.documentElement?.getAttribute?.('data-theme') === 'ascii';
          if (!api || !activeNow) return;
          if (this._pendingAsciiPreset && typeof api.selectPreset === 'function') {
            api.selectPreset(this._pendingAsciiPreset);
            this._pendingAsciiPreset = null;
          }
          if (typeof api.start === 'function') api.start();
          if (typeof this.syncAsciiSceneUI === 'function') this.syncAsciiSceneUI();
        }).catch(() => {});
      }
    } else if (typeof window !== 'undefined' && window.AsciiBg) {
      window.AsciiBg.stop();
    }

    this.syncThemeCardsUI(theme);
    this.syncAsciiSceneUI();
    this.updateHeroQuote();

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if ((!seq || seq === this._themeReqSeq) && typeof document !== 'undefined' && document.documentElement) {
            document.documentElement.classList.remove('theme-switching');
          }
        });
      });
    } else if (rootEl) {
      rootEl.classList.remove('theme-switching');
    }

    try {
      localStorage.setItem('tinhminh_theme', theme);
    } catch (e) {}
  },

  runThemeCircularReveal(currentTheme, nextTheme, applyCoreFn, originOrEvent, seq) {
    const rootEl = document.documentElement;
    if (this._activeViewTransition) {
      try {
        if (typeof this._activeViewTransition.skipTransition === 'function') {
          this._activeViewTransition.skipTransition();
        }
      } catch (_) {}
      this._activeViewTransition = null;
    }

    const { x, y } = this.resolveThemeTransitionOrigin(originOrEvent);
    const vw = (typeof window !== 'undefined' && Number.isFinite(window.innerWidth) && window.innerWidth > 0)
      ? window.innerWidth
      : 1280;
    const vh = (typeof window !== 'undefined' && Number.isFinite(window.innerHeight) && window.innerHeight > 0)
      ? window.innerHeight
      : 720;
    const endRadius = Math.hypot(Math.max(x, vw - x), Math.max(y, vh - y));
    const involvesAscii = currentTheme === 'ascii' || nextTheme === 'ascii';

    if (involvesAscii && typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.setTransitionPaused === 'function') {
      window.AsciiBg.setTransitionPaused(true);
    }

    rootEl.classList.add('theme-transitioning');
    this._activeThemeTransitionSeq = seq;

    let transition = null;
    try {
      transition = document.startViewTransition(() => {
        applyCoreFn();
      });
    } catch (_) {
      rootEl.classList.remove('theme-transitioning');
      if (involvesAscii && typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.setTransitionPaused === 'function') {
        window.AsciiBg.setTransitionPaused(false);
      }
      applyCoreFn();
      return null;
    }

    this._activeViewTransition = transition;

    if (transition && transition.ready && typeof transition.ready.then === 'function') {
      transition.ready
        .then(() => {
          if (this._activeThemeTransitionSeq !== seq) return;
          if (typeof rootEl.animate === 'function') {
            rootEl.animate(
              {
                clipPath: [
                  'circle(0px at ' + x + 'px ' + y + 'px)',
                  'circle(' + endRadius + 'px at ' + x + 'px ' + y + 'px)'
                ]
              },
              {
                duration: 460,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                pseudoElement: '::view-transition-new(root)'
              }
            );
          }
        })
        .catch(() => {});
    }

    if (transition && transition.finished) {
      Promise.resolve(transition.finished)
        .catch(() => {})
        .finally(() => {
          if (this._activeThemeTransitionSeq !== seq) return;
          rootEl.classList.remove('theme-transitioning');
          if (this._activeViewTransition === transition) {
            this._activeViewTransition = null;
          }
          if (involvesAscii && typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.setTransitionPaused === 'function') {
            window.AsciiBg.setTransitionPaused(false);
          }
        });
    } else {
      rootEl.classList.remove('theme-transitioning');
      this._activeViewTransition = null;
      if (involvesAscii && typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.setTransitionPaused === 'function') {
        window.AsciiBg.setTransitionPaused(false);
      }
    }

    return transition;
  },

  async setTheme(themeId, options = { syncDefaultBg: true }) {
    const seq = (this._themeReqSeq = (this._themeReqSeq || 0) + 1);
    const validThemes = ['violet-rose', 'monochrome', 'white-orange', 'ascii'];
    const theme = validThemes.includes(themeId) ? themeId : 'violet-rose';
    const rootEl = typeof document !== 'undefined' ? document.documentElement : null;
    const currentTheme = rootEl ? (rootEl.getAttribute('data-theme') || 'violet-rose') : 'violet-rose';

    const shouldSyncBg = Boolean(options && options.syncDefaultBg && theme !== 'ascii');
    let hasCustomOrNoneBg = false;
    if (shouldSyncBg && typeof db !== 'undefined' && db && typeof db.getMeta === 'function') {
      try {
        const savedBg = await db.getMeta('backgroundSrc', null);
        if (seq !== this._themeReqSeq) return;
        const normalizedSavedBg = typeof this._normalizeBgSrc === 'function' ? this._normalizeBgSrc(savedBg) : savedBg;
        const defaultWallpapers = ['./backgrounds/bg-2.webp', './backgrounds/bg-noir-mono.webp', './backgrounds/bg-white-orange.webp'];
        hasCustomOrNoneBg = Boolean(
          normalizedSavedBg && (
            normalizedSavedBg === 'none' ||
            normalizedSavedBg === 'custom_blob' ||
            (typeof normalizedSavedBg === 'string' && normalizedSavedBg.startsWith('data:image/')) ||
            !defaultWallpapers.includes(normalizedSavedBg)
          )
        );
      } catch (_) {}
    }
    const targetBg = (shouldSyncBg && !hasCustomOrNoneBg)
      ? (typeof this.getDefaultWallpaperForTheme === 'function'
        ? this.getDefaultWallpaperForTheme(theme)
        : (theme === 'monochrome' ? './backgrounds/bg-noir-mono.webp' : theme === 'white-orange' ? './backgrounds/bg-white-orange.webp' : './backgrounds/bg-2.webp'))
      : null;

    // Ensure wallpaper is pre-decoded in RAM BEFORE atomic theme swap so glass backdrop never flashes blurry -> clear
    if (targetBg && typeof this.preloadWallpaper === 'function') {
      const cached = this._preloadedWallpapers instanceof Map ? this._preloadedWallpapers.get(targetBg) : null;
      if (!cached || !cached.ready) {
        await this.preloadWallpaper(targetBg);
        if (seq !== this._themeReqSeq) return;
      }
    }

    if (theme === 'ascii' && typeof this._ensureAsciiBgLoaded === 'function') {
      await this._ensureAsciiBgLoaded();
      if (seq !== this._themeReqSeq) return;
    }

    const applyCore = () => this.applyThemeCore(theme, { targetBg, seq });
    if (this.shouldUseThemeViewTransition(currentTheme, theme, options)) {
      const originInput = options && (options.origin || (options.event || options.triggerEl ? { event: options.event, triggerEl: options.triggerEl } : null));
      this.runThemeCircularReveal(currentTheme, theme, applyCore, originInput, seq);
    } else {
      applyCore();
    }

    try {
      await db.setMeta('appTheme', theme);
      if (seq !== this._themeReqSeq) return;
      if (targetBg) {
        if (typeof this._mirrorBgToStorage === 'function') {
          this._mirrorBgToStorage(targetBg);
        }
        await db.setMeta('backgroundSrc', targetBg);
        await db.setMeta('customBackgroundBlob', null);
      }
    } catch (e) {}
  },

  // --- ASCII MULTI-SCENE SWITCHER CONTROLS ---
  setAsciiScenePreset(preset) {
    if (typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.selectPreset === 'function') {
      window.AsciiBg.selectPreset(preset);
      this._pendingAsciiPreset = null;
    } else {
      this._pendingAsciiPreset = preset;
    }
    const isAsciiTheme = typeof document !== 'undefined' && document.documentElement && document.documentElement.getAttribute('data-theme') === 'ascii';
    if (!isAsciiTheme && typeof this.setTheme === 'function') {
      if (typeof this.triggerThemeWaveTransition === 'function') {
        this.triggerThemeWaveTransition('ascii');
      }
      const themeRes = this.setTheme('ascii', { syncDefaultBg: false });
      this.syncAsciiSceneUI();
      if (themeRes && typeof themeRes.then === 'function') {
        return themeRes.then(() => {
          if (typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.selectPreset === 'function') {
            window.AsciiBg.selectPreset(preset);
            this._pendingAsciiPreset = null;
          }
          this.syncAsciiSceneUI();
        });
      }
      return;
    } else if (isAsciiTheme) {
      if (typeof window !== 'undefined' && window.AsciiBg) {
        if (typeof window.AsciiBg.start === 'function' && !window.AsciiBg._running) {
          window.AsciiBg.start();
        }
      } else if (typeof this._ensureAsciiBgLoaded === 'function') {
        return this._ensureAsciiBgLoaded().then((api) => {
          if (api && typeof api.selectPreset === 'function') {
            api.selectPreset(preset);
            this._pendingAsciiPreset = null;
          }
          if (api && typeof api.start === 'function' && !api._running) {
            api.start();
          }
          this.syncAsciiSceneUI();
        });
      }
    }
    this.syncAsciiSceneUI();
  },

  toggleAsciiSettingsBar() {
    const bar = document.getElementById('ascii-scene-settings-bar');
    if (!bar) return;
    if (bar.classList.contains('is-ascii-active')) return;
    const expanded = bar.classList.toggle('is-expanded');
    const toggleBtn = document.getElementById('ascii-scene-bar-toggle');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    }
    const statusEl = document.getElementById('ascii-scene-bar-status');
    if (statusEl) {
      statusEl.textContent = expanded ? 'Thu gọn ▴' : 'Chọn nhanh ▾';
    }
  },

  cycleAsciiScene() {
    const pickNext = (api) => {
      if (!api || typeof api.getState !== 'function') return;
      const state = api.getState();
      let nextPreset = 'slideshow';
      if (state.mode === 'slideshow') {
        nextPreset = 'tree';
      } else if (state.mode === 'single' && state.scene === 'tree') {
        nextPreset = 'gargantua';
      } else if (state.mode === 'single' && state.scene === 'gargantua') {
        nextPreset = 'cat';
      } else {
        nextPreset = 'slideshow';
      }
      return this.setAsciiScenePreset(nextPreset);
    };
    if (typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.getState === 'function') {
      return pickNext(window.AsciiBg);
    }
    if (typeof this._ensureAsciiBgLoaded === 'function') {
      return this._ensureAsciiBgLoaded().then((api) => pickNext(api));
    }
  },

  toggleAsciiScenePopover(event) {
    if (event) {
      if (typeof event.stopPropagation === 'function') event.stopPropagation();
      if (typeof event.preventDefault === 'function') event.preventDefault();
    }
    const popover = document.getElementById('ascii-scene-popover');
    if (!popover) return;
    const isShowing = !popover.classList.contains('is-hidden') && popover.style.display !== 'none';
    if (isShowing) {
      this.closeAsciiScenePopover();
    } else {
      this.openAsciiScenePopover();
    }
  },

  openAsciiScenePopover() {
    const popover = document.getElementById('ascii-scene-popover');
    const btn = document.getElementById('ascii-scene-cycle-btn');
    if (!popover) return;
    popover.classList.remove('is-hidden');
    popover.style.display = 'block';
    if (btn) {
      btn.classList.add('active');
      btn.setAttribute('aria-expanded', 'true');
    }
  },

  closeAsciiScenePopover() {
    const popover = document.getElementById('ascii-scene-popover');
    const btn = document.getElementById('ascii-scene-cycle-btn');
    if (!popover) return;
    popover.classList.add('is-hidden');
    popover.style.display = 'none';
    if (btn) {
      btn.classList.remove('active');
      btn.setAttribute('aria-expanded', 'false');
    }
  },

  selectAsciiSceneFromPopover(preset, event) {
    if (event) {
      if (typeof event.stopPropagation === 'function') event.stopPropagation();
      if (typeof event.preventDefault === 'function') event.preventDefault();
    }
    this.setAsciiScenePreset(preset);
    this.closeAsciiScenePopover();
  },

  syncAsciiSceneUI() {
    if (typeof document === 'undefined') return;
    const isAsciiActive = document.documentElement && document.documentElement.getAttribute('data-theme') === 'ascii';

    const settingsBar = document.getElementById('ascii-scene-settings-bar');
    if (settingsBar) {
      settingsBar.classList.toggle('is-ascii-active', Boolean(isAsciiActive));
      settingsBar.classList.toggle('is-ascii-inactive', !isAsciiActive);
      settingsBar.setAttribute('data-ascii-active', isAsciiActive ? 'true' : 'false');
      settingsBar.classList.remove('is-expanded');
    }

    const barToggle = document.getElementById('ascii-scene-bar-toggle');
    if (barToggle) {
      barToggle.setAttribute('aria-expanded', isAsciiActive ? 'true' : 'false');
    }
    const barStatus = document.getElementById('ascii-scene-bar-status');
    if (barStatus) {
      barStatus.textContent = isAsciiActive ? 'Đang bật' : 'Chọn nhanh ▾';
    }

    const quickCtrl = document.getElementById('ascii-scene-quick-ctrl');
    if (quickCtrl) {
      quickCtrl.style.display = isAsciiActive ? 'inline-flex' : 'none';
      if (!isAsciiActive) {
        this.closeAsciiScenePopover();
      }
    }

    if (typeof window === 'undefined' || !window.AsciiBg || typeof window.AsciiBg.getState !== 'function') return;
    const state = window.AsciiBg.getState();
    const curPreset = state.mode === 'slideshow' ? 'slideshow' : state.scene;

    const iconEl = document.getElementById('ascii-scene-cycle-icon');
    const labelEl = document.getElementById('ascii-scene-cycle-label');
    const btnEl = document.getElementById('ascii-scene-cycle-btn');
    if (iconEl) {
      if (curPreset === 'slideshow') {
        iconEl.innerHTML = this.getMonoSvg('refresh', 'mono-icon');
        if (labelEl) labelEl.textContent = 'Slideshow';
        if (btnEl) btnEl.title = 'Chế độ ASCII: Slideshow (Bấm để chọn hoạt ảnh)';
      } else if (curPreset === 'tree') {
        iconEl.innerHTML = this.getMonoSvg('tree', 'mono-icon');
        if (labelEl) labelEl.textContent = 'Cây thông';
        if (btnEl) btnEl.title = 'Chế độ ASCII: Cây thông Noel 3D (Bấm để chọn hoạt ảnh)';
      } else if (curPreset === 'cat') {
        iconEl.innerHTML = this.getMonoSvg('cat', 'mono-icon');
        if (labelEl) labelEl.textContent = 'Hiệp sĩ Mèo';
        if (btnEl) btnEl.title = 'Chế độ ASCII: Hiệp sĩ Mèo (Bấm để chọn hoạt ảnh)';
      } else {
        iconEl.innerHTML = this.getMonoSvg('gargantua', 'mono-icon');
        if (labelEl) labelEl.textContent = 'Hố đen';
        if (btnEl) btnEl.title = 'Chế độ ASCII: Hố đen Gargantua (Bấm để chọn hoạt ảnh)';
      }
    }

    document.querySelectorAll('.ascii-popover-item').forEach(item => {
      const p = item.getAttribute('data-ascii-preset');
      const isMatch = p === curPreset;
      item.classList.toggle('active', isMatch);
      item.setAttribute('aria-selected', isMatch ? 'true' : 'false');
    });

    document.querySelectorAll('.ascii-scene-pill-btn').forEach(btn => {
      const p = btn.getAttribute('data-ascii-preset');
      const isMatch = p === curPreset;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
    });
  },

  // --- M3E THEME CARDS & TOPBAR SWITCHER SYNC ---
  syncThemeCardsUI(themeKey) {
    if (typeof document === 'undefined') return;
    const validThemes = ['violet-rose', 'monochrome', 'white-orange', 'ascii'];
    const theme = validThemes.includes(themeKey) ? themeKey : 'violet-rose';

    document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
      const isActive = btn.getAttribute('data-theme-choice') === theme;
      btn.classList.toggle('active', isActive);
      if (btn.classList.contains('m3e-theme-card') || btn.getAttribute('role') === 'radio') {
        btn.setAttribute('aria-checked', isActive ? 'true' : 'false');
      } else {
        btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
      if (isActive && btn.classList.contains('theme-icon-btn')) {
        btn.classList.add('is-morphing');
        setTimeout(() => btn.classList.remove('is-morphing'), 360);
      }
    });
  },

  syncRangeSliderVisual(sliderEl) {
    if (!sliderEl) return;
    const min = parseFloat(sliderEl.min) || 0;
    const max = parseFloat(sliderEl.max) || 100;
    const val = parseFloat(sliderEl.value) || 0;
    const pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
    sliderEl.style.setProperty('--slider-pct', `${pct.toFixed(1)}%`);
  },

  triggerThemeWaveTransition(targetTheme) {
    if (typeof window !== 'undefined' && window.innerWidth <= 840) return;
    let ripple = document.getElementById('theme-wave-transition-overlay');
    if (!ripple) {
      ripple = document.createElement('div');
      ripple.id = 'theme-wave-transition-overlay';
      document.body.appendChild(ripple);
    }
    const glowColor =
      targetTheme === 'ascii'
        ? 'rgba(52, 211, 153, 0.30)'
        : targetTheme === 'white-orange'
        ? 'rgba(255, 148, 77, 0.32)'
        : targetTheme === 'monochrome'
        ? 'rgba(255, 255, 255, 0.22)'
        : 'rgba(192, 132, 252, 0.32)';
    ripple.style.setProperty('--wave-transition-color', glowColor);
    ripple.classList.remove('active');
    void ripple.offsetWidth;
    ripple.classList.add('active');
    clearTimeout(this._waveTransTimer);
    this._waveTransTimer = setTimeout(() => {
      ripple.classList.remove('active');
    }, 420);
  }
};
