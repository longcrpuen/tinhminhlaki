export const settingsModule = {
  _perfTierListenersBound: false,
  _sliderAnimRafId: null,
  _waveDomCache: null,
  _lastWaveAppliedZone: null,
  _waveLUT: (() => {
    const steps = 160;
    const width = 800;
    const u = new Float32Array(steps + 1);
    const x = new Float32Array(steps + 1);
    const baseEnv = new Float32Array(steps + 1);
    for (let i = 0; i <= steps; i++) {
      const ui = i / steps;
      u[i] = ui;
      x[i] = ui * width;
      baseEnv[i] = Math.pow(Math.sin(Math.PI * ui), 0.65);
    }
    return { u, x, baseEnv, steps, width };
  })(),

  applyPerfTier(modeOverride) {
    if (typeof document === 'undefined' || !document.body || !document.body.classList) return 'full';
    const resolved = (typeof PERF_CONFIG !== 'undefined' && typeof PERF_CONFIG.detectPerfTier === 'function')
      ? PERF_CONFIG.detectPerfTier(modeOverride)
      : 'full';
    if (resolved === 'lite') {
      document.body.classList.add('perf-lite');
      document.body.classList.add('disable-backdrop-blur');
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
    if (typeof PERF_CONFIG !== 'undefined' && typeof PERF_CONFIG.setPerfTierPreference === 'function') {
      PERF_CONFIG.setPerfTierPreference(normalized);
    } else {
      try {
        if (typeof localStorage !== 'undefined' && localStorage) {
          localStorage.setItem('tinhminh_perf_tier', normalized);
        }
      } catch (_) {}
    }
    return this.applyPerfTier();
  },

  setupPerfTierListeners() {
    if (this._perfTierListenersBound || typeof window === 'undefined') return;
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
      badge.textContent = resolved === 'lite'
        ? 'Đang áp dụng: Siêu mượt (Lite)'
        : 'Đang áp dụng: Đầy đủ (Full)';
      badge.classList?.toggle('is-lite', resolved === 'lite');
    }
  },

  _exportScope: 'all',
  _exportSubjectId: '',
  _exportDeckId: '',

  renderSettingsView() {
    const resolved = this.applyPerfTier();
    this.syncPerfTierUI(resolved);
    if (typeof this.syncAnimSpeedUI === 'function') {
      this.syncAnimSpeedUI();
    }
    if (typeof this.refreshSelectiveExportControls === 'function') {
      this.refreshSelectiveExportControls();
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
        deckMenu.innerHTML = '<div style="padding: 10px 12px; font-size: 0.85rem; color: var(--text-muted);">Chưa có bộ thẻ nào trong môn này.</div>';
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
  async setTheme(themeId, options = { syncDefaultBg: true }) {
    const seq = (this._themeReqSeq = (this._themeReqSeq || 0) + 1);
    const validThemes = ['violet-rose', 'monochrome', 'white-orange', 'ascii'];
    const theme = validThemes.includes(themeId) ? themeId : 'violet-rose';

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

    if (typeof window !== 'undefined' && window.AsciiBg) {
      if (theme === 'ascii') {
        window.AsciiBg.start();
      } else {
        window.AsciiBg.stop();
      }
    }

    const themeBtns = document.querySelectorAll('[data-theme-choice]');
    themeBtns.forEach(btn => {
      const isActive = btn.getAttribute('data-theme-choice') === theme;
      btn.classList.toggle('active', isActive);
      if (isActive) {
        btn.classList.add('is-morphing');
        setTimeout(() => btn.classList.remove('is-morphing'), 340);
      }
    });

    this.syncThemeEnergyChamber(theme, options);
    this.syncAsciiSceneUI();
    this.updateHeroQuote();

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (seq === this._themeReqSeq && typeof document !== 'undefined' && document.documentElement) {
            document.documentElement.classList.remove('theme-switching');
          }
        });
      });
    } else if (rootEl) {
      rootEl.classList.remove('theme-switching');
    }

    try {
      localStorage.setItem('mindsparks_theme', theme);
    } catch (e) {}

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
          }
          this.syncAsciiSceneUI();
        });
      }
      return;
    } else if (isAsciiTheme && typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.start === 'function' && !window.AsciiBg._running) {
      window.AsciiBg.start();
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
    if (typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.getState === 'function') {
      const state = window.AsciiBg.getState();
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
      this.setAsciiScenePreset(nextPreset);
    }
  },

  toggleAsciiScenePopover(event) {
    if (event) {
      if (typeof event.stopPropagation === 'function') event.stopPropagation();
      if (typeof event.preventDefault === 'function') event.preventDefault();
    }
    const popover = document.getElementById('ascii-scene-popover');
    if (!popover) return;
    const isShowing = popover.style.display !== 'none';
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

  // --- INTERACTIVE RESONANCE ENERGY WAVE TUNER ---
  syncRangeSliderVisual(sliderEl) {
    if (!sliderEl) return;
    const min = parseFloat(sliderEl.min) || 0;
    const max = parseFloat(sliderEl.max) || 100;
    const val = parseFloat(sliderEl.value) || 0;
    const pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
    sliderEl.style.setProperty('--slider-pct', `${pct.toFixed(1)}%`);
  },

  _resolveEnergyThemeFromVal(val) {
    const n = Math.max(0, Math.min(100, parseFloat(val) || 0));
    if (n < 25) return 'violet-rose';
    if (n < 50) return 'monochrome';
    if (n < 75) return 'white-orange';
    return 'ascii';
  },

  _getEnergyMilestoneForTheme(theme) {
    if (theme === 'ascii') return 87.5;
    if (theme === 'white-orange') return 62.5;
    if (theme === 'monochrome' || theme === 'bw-dark') return 37.5;
    return 12.5;
  },

  syncThemeEnergyChamber(themeKey, options = {}) {
    const theme = (themeKey === 'ascii') ? 'ascii'
                : (themeKey === 'purple-pink' || themeKey === 'violet-rose' || themeKey === 'dark') ? 'violet-rose'
                : (themeKey === 'monochrome' || themeKey === 'bw-dark') ? 'monochrome'
                : 'white-orange';

    this._lastEnergyZone = theme;

    const slider = document.getElementById('theme-energy-slider');
    let sliderVal = this._getEnergyMilestoneForTheme(theme);

    if (!options || !options.fromEnergySlider) {
      try {
        const savedVal = localStorage.getItem('tinhminhlakey_energy_slider_val');
        if (savedVal !== null) {
          const parsed = parseFloat(savedVal);
          if (!Number.isNaN(parsed) && this._resolveEnergyThemeFromVal(parsed) === theme) {
            sliderVal = parsed;
          }
        }
      } catch (_) {}
      if (slider) slider.value = String(sliderVal);
    } else if (slider) {
      const parsedCur = parseFloat(slider.value);
      if (!Number.isNaN(parsedCur)) sliderVal = parsedCur;
    }

    if (slider) {
      this.syncRangeSliderVisual(slider);
    }

    const forcedZone = theme === 'violet-rose' ? 'purple-pink' : theme;
    this._updateEnergyWaveVisuals(sliderVal, forcedZone);
  },

  _getWaveDomCache() {
    if (this._waveDomCache && (this._waveDomCache.svgEl?.isConnected || this._waveDomCache.slider?.isConnected)) {
      return this._waveDomCache;
    }
    this._lastWaveAppliedZone = null;
    this._waveDomCache = {
      corePath: document.getElementById('wave-primary-core') || document.getElementById('energy-wave-main-path'),
      glowPath: document.getElementById('wave-primary-glow'),
      harm1Path: document.getElementById('wave-harmonic-1') || document.getElementById('energy-wave-harmonic-path'),
      harm2Path: document.getElementById('wave-harmonic-2'),
      areaPriPath: document.getElementById('wave-area-primary') || document.getElementById('energy-wave-bg-path'),
      areaSecPath: document.getElementById('wave-area-secondary'),
      legacyMain: document.getElementById('energy-wave-main-path'),
      legacyHarm: document.getElementById('energy-wave-harmonic-path'),
      legacyBg: document.getElementById('energy-wave-bg-path'),
      cursorBeam: document.getElementById('wave-cursor-beam'),
      cursorHalo: document.getElementById('wave-cursor-halo'),
      cursorOrb: document.getElementById('wave-cursor-orb'),
      gate1: document.getElementById('phase-gate-1'),
      gate2: document.getElementById('phase-gate-2'),
      gate3: document.getElementById('phase-gate-3'),
      badgeEl: document.getElementById('energy-wave-mode-badge'),
      badgeTextEl: document.getElementById('energy-wave-badge-text'),
      stop1: document.getElementById('ew-stop-1'),
      stop2: document.getElementById('ew-stop-2'),
      stop3: document.getElementById('ew-stop-3'),
      areaTop: document.getElementById('ew-area-top'),
      areaMid: document.getElementById('ew-area-mid'),
      areaBot: document.getElementById('ew-area-bot'),
      titleEl: document.querySelector('.energy-wave-title') || document.getElementById('energy-wave-mode-title'),
      subtitleEl: document.querySelector('.theme-subtitle') || document.getElementById('theme-subtitle'),
      pillEl: document.querySelector('.energy-level-pill') || document.getElementById('energy-wave-mode-badge'),
      liveDot: document.querySelector('.theme-live-dot'),
      svgEl: document.getElementById('energy-wave-svg'),
      slider: document.getElementById('theme-energy-slider'),
      nodeBtns: Array.from(document.querySelectorAll('.energy-node-btn'))
    };
    return this._waveDomCache;
  },

  onThemeEnergySliderInput(rawVal) {
    if (this._sliderAnimRafId) {
      cancelAnimationFrame(this._sliderAnimRafId);
      this._sliderAnimRafId = null;
    }
    const val = parseFloat(rawVal) || 0;
    const dom = this._getWaveDomCache();
    if (dom.slider) {
      this.syncRangeSliderVisual(dom.slider);
    }

    this._pendingWaveVal = val;
    if (!this._waveRafPending) {
      this._waveRafPending = true;
      requestAnimationFrame(() => {
        this._waveRafPending = false;
        if (this._pendingWaveVal !== undefined) {
          this._updateEnergyWaveVisuals(this._pendingWaveVal);
        }
      });
    }

    const targetTheme = this._resolveEnergyThemeFromVal(val);
    if (!this._lastEnergyZone) {
      let cur = document.documentElement.getAttribute('data-theme') || 'violet-rose';
      if (cur === 'dark' || cur === 'purple-pink') cur = 'violet-rose';
      this._lastEnergyZone = cur;
    }

    if (targetTheme !== this._lastEnergyZone) {
      this._lastEnergyZone = targetTheme;
      this.triggerThemeWaveTransition(targetTheme);
      this.setTheme(targetTheme, { fromEnergySlider: true, syncDefaultBg: targetTheme !== 'ascii' });
    }
  },

  onThemeEnergySliderCommit(rawVal) {
    const val = parseFloat(rawVal) || 0;
    try {
      localStorage.setItem('tinhminhlakey_energy_slider_val', String(val));
    } catch (_) {}
    const targetTheme = this._resolveEnergyThemeFromVal(val);
    if (targetTheme !== this._lastEnergyZone) {
      this._lastEnergyZone = targetTheme;
      this.triggerThemeWaveTransition(targetTheme);
      this.setTheme(targetTheme, { fromEnergySlider: true, syncDefaultBg: targetTheme !== 'ascii' });
    }
    this._updateEnergyWaveVisuals(val);
  },

  selectThemeViaEnergyWave(themeName) {
    if (this._sliderAnimRafId) {
      cancelAnimationFrame(this._sliderAnimRafId);
      this._sliderAnimRafId = null;
    }
    const normTheme = (themeName === 'purple-pink' || themeName === 'violet-rose') ? 'violet-rose' : themeName;
    const targetVal = this._getEnergyMilestoneForTheme(normTheme);
    const forcedZone = normTheme === 'violet-rose' ? 'purple-pink' : normTheme;
    const slider = document.getElementById('theme-energy-slider');
    const startVal = slider ? parseFloat(slider.value) || 0 : targetVal;
    this._lastEnergyZone = normTheme;
    try {
      localStorage.setItem('tinhminhlakey_energy_slider_val', String(targetVal));
    } catch (_) {}
    this.triggerThemeWaveTransition(normTheme);
    this.setTheme(normTheme, { fromEnergySlider: true, syncDefaultBg: normTheme !== 'ascii' });

    const duration = 320;
    const startTime = performance.now();
    const animateSlider = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = t >= 1 ? targetVal : (startVal + (targetVal - startVal) * eased);
      if (slider) {
        slider.value = String(cur);
        this.syncRangeSliderVisual(slider);
      }
      this._updateEnergyWaveVisuals(cur, forcedZone);
      if (t < 1) {
        this._sliderAnimRafId = requestAnimationFrame(animateSlider);
      } else {
        this._sliderAnimRafId = null;
      }
    };
    this._sliderAnimRafId = requestAnimationFrame(animateSlider);
  },

  _updateEnergyWaveVisuals(val, forcedTheme = null) {
    const pct = Math.max(0, Math.min(100, parseFloat(val) || 0));
    const t = pct / 100;
    const cycles = 2.2 + t * 3.8;
    void cycles;

    const lut = this._waveLUT;
    const width = lut.width;
    const baseY = 82;
    const maxAmp = 32;
    const steps = lut.steps;
    const f = 2.4 + t * 4.2;
    const phase = t * Math.PI * 6;

    if (!this._wavePathBufPrimary || this._wavePathBufPrimary.length !== steps + 1) {
      this._wavePathBufPrimary = new Array(steps + 1);
      this._wavePathBufHarm1 = new Array(steps + 1);
      this._wavePathBufHarm2 = new Array(steps + 1);
    }
    const bufPrimary = this._wavePathBufPrimary;
    const bufHarm1 = this._wavePathBufHarm1;
    const bufHarm2 = this._wavePathBufHarm2;

    const uArr = lut.u;
    const xArr = lut.x;
    const envArr = lut.baseEnv;

    for (let i = 0; i <= steps; i++) {
      const u = uArr[i];
      const x = xArr[i];
      const diff = u - t;
      const envelope = envArr[i] * (0.42 + 0.58 * Math.exp(-(diff * diff) / 0.045));

      const y1 = baseY - Math.sin(2 * Math.PI * f * u - phase) * (maxAmp * envelope);
      const y2 = baseY - Math.sin(2 * Math.PI * f * 1.18 * u - phase + 2.094) * (maxAmp * 0.68 * envelope);
      const y3 = baseY - Math.sin(2 * Math.PI * f * 0.82 * u - phase - 1.57) * (maxAmp * 0.45 * envelope);

      const cmd = i === 0 ? 'M' : 'L';
      const xStr = x.toFixed(1);
      bufPrimary[i] = `${cmd} ${xStr} ${y1.toFixed(1)}`;
      bufHarm1[i] = `${cmd} ${xStr} ${y2.toFixed(1)}`;
      bufHarm2[i] = `${cmd} ${xStr} ${y3.toFixed(1)}`;
    }

    const dPrimary = bufPrimary.join(' ');
    const dHarm1 = bufHarm1.join(' ');
    const dHarm2 = bufHarm2.join(' ');
    const dAreaPrimary = `${dPrimary} L ${width} 135 L 0 135 Z`;
    const dAreaSecondary = `${dHarm1} L ${width} 135 L 0 135 Z`;

    const dom = this._getWaveDomCache();

    if (dom.corePath) dom.corePath.setAttribute('d', dPrimary);
    if (dom.glowPath) dom.glowPath.setAttribute('d', dPrimary);
    if (dom.harm1Path) dom.harm1Path.setAttribute('d', dHarm1);
    if (dom.harm2Path) dom.harm2Path.setAttribute('d', dHarm2);
    if (dom.areaPriPath) dom.areaPriPath.setAttribute('d', dAreaPrimary);
    if (dom.areaSecPath) dom.areaSecPath.setAttribute('d', dAreaSecondary);
    if (dom.legacyMain) dom.legacyMain.setAttribute('d', dPrimary);
    if (dom.legacyHarm) dom.legacyHarm.setAttribute('d', dHarm1);
    if (dom.legacyBg) dom.legacyBg.setAttribute('d', dAreaPrimary);

    const xc = t * width;
    const clampedT = Math.max(0.001, Math.min(0.999, t));
    const envC = Math.pow(Math.sin(Math.PI * clampedT), 0.65);
    const yc = baseY - Math.sin(2 * Math.PI * f * t - phase) * (maxAmp * envC);
    const xcStr = xc.toFixed(1);
    const ycStr = yc.toFixed(1);

    if (dom.cursorBeam) {
      dom.cursorBeam.setAttribute('x1', xcStr);
      dom.cursorBeam.setAttribute('y1', ycStr);
      dom.cursorBeam.setAttribute('x2', xcStr);
      dom.cursorBeam.setAttribute('y2', '135');
    }
    if (dom.cursorHalo) {
      dom.cursorHalo.setAttribute('cx', xcStr);
      dom.cursorHalo.setAttribute('cy', ycStr);
    }
    if (dom.cursorOrb) {
      dom.cursorOrb.setAttribute('cx', xcStr);
      dom.cursorOrb.setAttribute('cy', ycStr);
    }

    const numericVal = pct;
    if (dom.gate1) {
      dom.gate1.classList.toggle('active', numericVal >= 25);
      dom.gate1.classList.toggle('is-passed', numericVal >= 25);
    }
    if (dom.gate2) {
      dom.gate2.classList.toggle('active', numericVal >= 50);
      dom.gate2.classList.toggle('is-passed', numericVal >= 50);
    }
    if (dom.gate3) {
      dom.gate3.classList.toggle('active', numericVal >= 75);
      dom.gate3.classList.toggle('is-passed', numericVal >= 75);
    }

    const energyLabel = `Năng lượng • ${Math.round(pct)}%`;
    if (dom.badgeTextEl) {
      dom.badgeTextEl.textContent = energyLabel;
    } else if (dom.pillEl) {
      dom.pillEl.textContent = energyLabel;
    }

    if (dom.slider) {
      const pctStr = `${pct.toFixed(1)}%`;
      dom.slider.style.setProperty('--slider-pct', pctStr);
      dom.slider.style.setProperty('--energy-clip-pct', pctStr);
    }

    const normalizedForced = forcedTheme === 'violet-rose' ? 'purple-pink' : forcedTheme;
    const activeZone = normalizedForced
      || (pct < 25 ? 'purple-pink' : (pct < 50 ? 'monochrome' : (pct < 75 ? 'white-orange' : 'ascii')));
    if (activeZone !== this._lastWaveAppliedZone) {
      this._lastWaveAppliedZone = activeZone;
      let themeName = '';
      let themeSubtitle = '';
      let dotColor = '#ec4899';
      let glowColor = 'rgba(168, 85, 247, 0.55)';

      if (activeZone === 'ascii') {
        themeName = 'ASCII 3D (Terminal Matrix)';
        themeSubtitle = 'Hoạt ảnh ASCII 3D & kính khói trong suốt';
        dotColor = '#34d399';
        if (dom.stop1) dom.stop1.setAttribute('stop-color', '#34d399');
        if (dom.stop2) dom.stop2.setAttribute('stop-color', '#10b981');
        if (dom.stop3) dom.stop3.setAttribute('stop-color', '#fbbf24');
        if (dom.areaTop) dom.areaTop.setAttribute('stop-color', '#34d399');
        if (dom.areaMid) dom.areaMid.setAttribute('stop-color', 'rgba(16, 185, 129, 0.22)');
        if (dom.areaBot) dom.areaBot.setAttribute('stop-color', '#052e16');
        glowColor = 'rgba(52, 211, 153, 0.65)';
      } else if (activeZone === 'purple-pink') {
        themeName = 'Tím Hồng (Cyber Violet)';
        themeSubtitle = 'Kính tím khói mộng mơ';
        dotColor = '#ec4899';
        if (dom.stop1) dom.stop1.setAttribute('stop-color', '#8b5cf6');
        if (dom.stop2) dom.stop2.setAttribute('stop-color', '#ec4899');
        if (dom.stop3) dom.stop3.setAttribute('stop-color', '#f472b6');
        if (dom.areaTop) dom.areaTop.setAttribute('stop-color', '#d946ef');
        if (dom.areaMid) dom.areaMid.setAttribute('stop-color', 'rgba(126, 34, 206, 0.20)');
        if (dom.areaBot) dom.areaBot.setAttribute('stop-color', '#100b1c');
        glowColor = 'rgba(192, 132, 252, 0.65)';
      } else if (activeZone === 'monochrome') {
        themeName = 'Trắng Đen (Monochrome Laser)';
        themeSubtitle = 'Tối giản đơn sắc công nghệ';
        dotColor = '#ffffff';
        if (dom.stop1) dom.stop1.setAttribute('stop-color', '#ffffff');
        if (dom.stop2) dom.stop2.setAttribute('stop-color', '#e4e4e7');
        if (dom.stop3) dom.stop3.setAttribute('stop-color', '#a1a1aa');
        if (dom.areaTop) dom.areaTop.setAttribute('stop-color', '#ffffff');
        if (dom.areaMid) dom.areaMid.setAttribute('stop-color', 'rgba(161, 161, 170, 0.12)');
        if (dom.areaBot) dom.areaBot.setAttribute('stop-color', '#09090b');
        glowColor = 'rgba(255, 255, 255, 0.55)';
      } else {
        themeName = 'Trắng Cam (Solar Amber)';
        themeSubtitle = 'Ấm áp tràn đầy năng lượng';
        dotColor = '#f97316';
        if (dom.stop1) dom.stop1.setAttribute('stop-color', '#f97316');
        if (dom.stop2) dom.stop2.setAttribute('stop-color', '#fb923c');
        if (dom.stop3) dom.stop3.setAttribute('stop-color', '#ea580c');
        if (dom.areaTop) dom.areaTop.setAttribute('stop-color', '#f97316');
        if (dom.areaMid) dom.areaMid.setAttribute('stop-color', 'rgba(251, 146, 60, 0.20)');
        if (dom.areaBot) dom.areaBot.setAttribute('stop-color', '#fff7ed');
        glowColor = 'rgba(249, 115, 22, 0.75)';
      }

      if (dom.titleEl) dom.titleEl.textContent = themeName;
      if (dom.subtitleEl) dom.subtitleEl.textContent = themeSubtitle;
      if (dom.liveDot) dom.liveDot.style.backgroundColor = dotColor;
      if (dom.svgEl) dom.svgEl.style.filter = `drop-shadow(0 4px 18px ${glowColor})`;

      for (let idx = 0; idx < dom.nodeBtns.length; idx++) {
        const btn = dom.nodeBtns[idx];
        btn.classList.toggle('active', btn.getAttribute('data-theme-opt') === activeZone);
      }
    }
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
