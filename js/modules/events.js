export const eventsModule = {
  _delegatedBound: false,

  _toggleNamedCyberDropdown(wrapId, e) {
    if (typeof this._toggleCyberDropdownById === 'function') {
      this._toggleCyberDropdownById(wrapId, e);
    } else if (typeof document !== 'undefined') {
      if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
      const wrap = document.getElementById(wrapId);
      if (!wrap) return;
      const wasOpen = wrap.classList.contains('open');
      this.closeAllCyberDropdowns?.();
      if (!wasOpen) {
        wrap.classList.add('open');
        const trigger = wrap.querySelector?.('.cyber-dropdown-trigger');
        if (trigger) trigger.setAttribute('aria-expanded', 'true');
      }
    }
    if (typeof document !== 'undefined') {
      const wrap = document.getElementById(wrapId);
      if (wrap && wrap.classList.contains('open') && typeof wrap.closest === 'function') {
        const parent = wrap.closest('.stats-trend-controls, .csv-controls-row');
        if (parent) parent.classList.add('has-open-dropdown');
      }
    }
  },

  _syncImportCsvDelimiterDropdown(value = 'auto', triggerEl = null) {
    const val = value !== undefined && value !== null && value !== '' ? String(value) : 'auto';
    const delimLabels = {
      auto: 'Tự động',
      '\t': 'Tab (Anki/TSV)',
      ',': 'Phẩy (,)',
      ';': 'Chấm phẩy (;)'
    };
    const delimSelect = document.getElementById('import-csv-delimiter');
    if (delimSelect) delimSelect.value = val;
    const labelEl = document.getElementById('import-csv-delimiter-dropdown-label');
    if (labelEl) {
      const itemLabel = triggerEl?.querySelector?.('span')?.textContent?.trim();
      labelEl.textContent = itemLabel || delimLabels[val] || 'Tự động';
    }
    const menuEl = document.getElementById('import-csv-delimiter-dropdown-menu');
    if (menuEl && typeof menuEl.querySelectorAll === 'function') {
      menuEl.querySelectorAll('.cyber-dropdown-item').forEach((item) => {
        item.classList.toggle('active', (item.dataset?.value ?? '') === val);
      });
    }
  },

  _selectImportCsvDelimiter(value = 'auto', triggerEl = null) {
    this._syncImportCsvDelimiterDropdown(value, triggerEl);
    this.closeAllCyberDropdowns?.();
    if (typeof this.onCsvOptionsChange === 'function') this.onCsvOptionsChange();
  },

  _selectStatsTrendDeck(deckId = 'all', triggerEl = null) {
    const resolvedDeckId = deckId && deckId !== 'all' ? String(deckId) : 'all';
    const deckSelect = document.getElementById('stats-trend-deck-filter');
    if (deckSelect) deckSelect.value = resolvedDeckId;
    const labelEl = document.getElementById('stats-trend-deck-dropdown-label');
    if (labelEl) {
      const itemLabel = triggerEl?.querySelector?.('span')?.textContent?.trim();
      labelEl.textContent = itemLabel || (resolvedDeckId === 'all' ? 'Tất cả bộ thẻ' : resolvedDeckId);
    }
    const menuEl = document.getElementById('stats-trend-deck-dropdown-menu');
    if (menuEl && typeof menuEl.querySelectorAll === 'function') {
      menuEl.querySelectorAll('.cyber-dropdown-item').forEach((item) => {
        item.classList.toggle('active', (item.dataset?.deckId || 'all') === resolvedDeckId);
      });
    }
    this.closeAllCyberDropdowns?.();
    if (typeof this.setStatsTrendDeckFilter === 'function') {
      this.setStatsTrendDeckFilter(resolvedDeckId);
    }
  },

  setupDelegatedEvents() {
    if (this._delegatedBound || typeof document === 'undefined' || typeof document.addEventListener !== 'function') {
      return;
    }
    this._delegatedBound = true;

    const dispatchClickAction = (action, el, e) => {
      const ds = el.dataset || {};
      switch (action) {
        // Navigation & Shell Chrome
        case 'navigate': {
          const view = ds.view || 'dashboard';
          if (ds.subjectId) {
            this.navigateTo(view, { subjectId: ds.subjectId });
          } else {
            this.navigateTo(view);
          }
          break;
        }
        case 'toggle-focus-mode':
          this.toggleFocusMode();
          break;
        case 'toggle-sidebar':
          this.toggleSidebar();
          break;
        case 'set-theme':
          if (ds.theme) this.setTheme(ds.theme, { syncDefaultBg: true, event: e, triggerEl: el });
          break;
        case 'toggle-ascii-popover':
          this.toggleAsciiScenePopover(e);
          break;
        case 'select-ascii-popover':
          if (ds.preset) this.selectAsciiSceneFromPopover(ds.preset, e);
          break;
        case 'scroll-to':
          e.preventDefault();
          if (ds.target) {
            document.getElementById(ds.target)?.scrollIntoView({ behavior: 'smooth' });
          }
          break;
        case 'trigger-click':
          if (ds.target) {
            document.getElementById(ds.target)?.click();
          }
          break;
        case 'close-modal':
          if (ds.modalId) {
            this._closeModal(document.getElementById(ds.modalId));
          } else {
            this.closeAllModals();
          }
          break;
        case 'noop':
          break;

        // Lofi Player
        case 'lofi-toggle-play':
          if (window.LofiPlayer) window.LofiPlayer.togglePlay();
          break;
        case 'lofi-next-track':
          if (window.LofiPlayer) window.LofiPlayer.nextTrack();
          break;
        case 'lofi-trigger-upload':
          if (window.LofiPlayer) window.LofiPlayer.triggerUpload();
          break;
        case 'lofi-select-track':
          if (window.LofiPlayer && ds.idx !== undefined) {
            window.LofiPlayer.selectTrack(parseInt(ds.idx, 10), e);
          }
          break;

        // Dashboard & Decks
        case 'start-session':
          this.startSession(ds.deckId || null, ds.mode || 'free');
          break;
        case 'open-free-modal':
          this.openFreeModal(ds.deckId || null);
          break;
        case 'toggle-free-subject-dd':
          this.toggleFreeSubjectDropdown(e);
          break;
        case 'select-free-subject':
          this.selectFreeSubject(ds.subjectId ?? 'all', ds.label || '');
          break;
        case 'toggle-free-deck-dd':
          this.toggleFreeDeckDropdown(e);
          break;
        case 'select-free-deck':
          this.selectFreeDeck(ds.deckId ?? 'all', ds.label || '');
          break;
        case 'start-free-modal':
          this.startFreeFromModal();
          break;
        case 'open-exam-modal':
          this.openExamModal(ds.deckId || null);
          break;
        case 'open-topic-picker':
          this.openTopicPickerModal(ds.deckId || null, ds.subjectId || null);
          break;
        case 'open-sprint-modal':
          this.openSprintModal();
          break;
        case 'open-blind-modal':
          this.openBlindModal(ds.deckId || null);
          break;
        case 'open-create-subject':
          this.openCreateSubjectModal(ds.context || '');
          break;
        case 'open-bulk-reassign':
          this.openBulkReassignModal();
          break;
        case 'filter-dashboard-decks':
          this.filterDashboardDecks(ds.subjectId ?? 'all');
          break;
        case 'filter-decks-subject':
          this.filterDecksBySubject(ds.subjectId ?? 'all');
          break;
        case 'confirm-delete-deck':
          if (ds.deckId) this.confirmDeleteDeck(ds.deckId, e);
          break;
        case 'open-add-card':
          this.openAddCardModal(ds.deckId || null);
          break;
        case 'confirm-reset-deck':
          if (ds.deckId) this.confirmResetDeckProgress(ds.deckId);
          break;
        case 'start-subject-session':
          if (ds.subjectId) this.startSubjectSession(ds.subjectId, ds.mode || 'srs');
          break;
        case 'open-manage-subject':
          if (ds.subjectId) this.openManageSubjectModal(ds.subjectId);
          break;
        case 'toggle-subject-collapse':
          if (ds.subjectId) this.toggleSubjectCollapse(ds.subjectId);
          break;

        // Question Bank
        case 'export-bank-ai':
          this.exportFilteredBankForAI();
          break;
        case 'copy-flagged-prompt':
          this.copyFlaggedAIPrompt();
          break;
        case 'start-session-from-bank':
          this.startSessionFromBank();
          break;
        case 'start-cram-from-bank':
          this.startSessionFromBank({ cramMode: true });
          break;
        case 'open-duplicate-scanner':
          this.openDuplicateScannerModal();
          break;
        case 'toggle-dedup-scope-dd':
          this.toggleDedupScopeDropdown(e);
          break;
        case 'select-dedup-scope':
          this.selectDedupScope(ds.scope || 'library');
          break;
        case 'toggle-dedup-subject-dd':
          this.toggleDedupSubjectDropdown(e);
          break;
        case 'select-dedup-subject':
          this.selectDedupSubject(ds.subjectId ?? 'all', ds.label || '');
          break;
        case 'dedup-select-recommended':
          this.dedupSelectRecommended();
          break;
        case 'dedup-clear-selection':
          this.dedupClearSelection();
          break;
        case 'select-dedup-filter':
          this.setDedupFilter(ds.filter || 'all');
          break;
        case 'select-dedup-cluster':
          if (ds.clusterId) this.selectDedupCluster(ds.clusterId);
          break;
        case 'dedup-prev-cluster':
          this.navigateDedupCluster(-1);
          break;
        case 'dedup-next-cluster':
          this.navigateDedupCluster(1);
          break;
        case 'execute-dedup-delete':
          this.executeDedupDelete();
          break;
        case 'toggle-bank-subject-dd':
          this.toggleBankSubjectDropdown(e);
          break;
        case 'select-bank-subject':
          this.selectBankSubject(ds.subjectId ?? '');
          break;
        case 'toggle-bank-deck-dd':
          this.toggleBankDeckDropdown(e);
          break;
        case 'select-bank-deck':
          this.selectBankDeck(ds.deckId ?? '');
          break;
        case 'toggle-bank-topic-dd':
          this.toggleBankTopicDropdown(e);
          break;
        case 'select-bank-topic':
          this.selectBankTopic(ds.topic ?? '');
          break;
        case 'toggle-bank-diff-dd':
          this.toggleBankDiffDropdown(e);
          break;
        case 'select-bank-diff':
          this.selectBankDifficulty(ds.diff ?? '');
          break;
        case 'toggle-bank-source-dd':
          this.toggleBankSourceDropdown(e);
          break;
        case 'select-bank-source':
          this.selectBankSource(ds.source ?? '');
          break;
        case 'toggle-bank-filter':
          if (ds.filter) this.toggleBankFilter(ds.filter);
          break;
        case 'reset-bank-filters':
          this.resetBankFilters();
          break;
        case 'toggle-bank-card-bookmark':
          if (ds.cardId) this.toggleBankCardBookmark(ds.cardId);
          break;
        case 'toggle-bank-card-flag':
          if (ds.cardId) this.toggleBankCardFlag(ds.cardId);
          break;
        case 'toggle-bank-card-suspend':
          if (ds.cardId) this.toggleBankCardSuspend(ds.cardId);
          break;
        case 'open-edit-card':
          if (ds.cardId) this.openEditCardById(ds.cardId);
          break;
        case 'confirm-delete-card':
          if (ds.cardId) this.confirmDeleteCard(ds.cardId, { fromModal: false });
          break;
        case 'confirm-delete-card-from-modal': {
          const cid = ds.cardId || document.getElementById('edit-card-id')?.value;
          if (cid) this.confirmDeleteCard(cid, { fromModal: true });
          break;
        }
        case 'dismiss-missing-image':
          if (ds.cardId) this.dismissMissingImageWarning(ds.cardId, el);
          break;

        // Study & Flashcard
        case 'undo-study-action':
          this.undoLastStudyAction();
          break;
        case 'override-quiz-rating':
          if (ds.rating !== undefined) this.overrideQuizAnswerRating(parseInt(ds.rating, 10));
          break;
        case 'select-unseen-batch':
          if (ds.scope && ds.val !== undefined) this.setUnseenBatchSize(ds.scope, ds.val);
          break;
        case 'exit-study':
          this.exitStudySession(ds.targetView || 'decks');
          break;
        case 'start-nothing-due-practice':
          this.startPracticeFromNothingDue();
          break;
        case 'toggle-blind-mode':
          this.toggleBlindMode();
          break;
        case 'next-study-question':
          this.nextStudyQuestion(e);
          break;
        case 'prev-study-question':
          this.prevStudyQuestion(e);
          break;
        case 'next-flashcard-review':
          this.nextFlashcardReview(e);
          break;
        case 'toggle-current-bookmark':
          this.toggleCurrentCardBookmark();
          break;
        case 'toggle-current-flag':
          this.toggleCurrentCardFlag();
          break;
        case 'bury-current-card':
          this.buryCurrentCard();
          break;
        case 'suspend-current-card':
          this.suspendCurrentCard();
          break;
        case 'open-edit-current-card':
          this.openEditCurrentCardModal();
          break;
        case 'reveal-blind-options':
          this.revealBlindOptions();
          break;
        case 'submit-numeric-answer':
          this.submitNumericAnswer();
          break;
        case 'submit-multi-select-answer':
          this.submitMultiSelectAnswer();
          break;
        case 'tts-speak-quiz':
          if (typeof this.toggleSpeakCurrentCard === 'function') this.toggleSpeakCurrentCard('quiz');
          break;
        case 'tts-speak-flashcard-front':
          if (typeof this.toggleSpeakCurrentCard === 'function') this.toggleSpeakCurrentCard('front');
          break;
        case 'tts-speak-flashcard-back':
          if (typeof this.toggleSpeakCurrentCard === 'function') this.toggleSpeakCurrentCard('back');
          break;
        case 'flip-flashcard':
          this.flipFlashcard();
          break;
        case 'toggle-flashcard-explanation':
          this.toggleFlashcardExplanation();
          break;
        case 'rate-flashcard':
          if (ds.rating !== undefined) this.rateFlashcard(parseInt(ds.rating, 10));
          break;

        // Exam & Sprint & Session Restore
        case 'submit-exam':
          this.confirmSubmitExam();
          break;
        case 'exam-prev':
          this.examPrevQuestion();
          break;
        case 'exam-next':
          this.examNextQuestion();
          break;
        case 'exam-toggle-flag':
          this.toggleExamQuestionFlag(ds.qidx !== undefined ? parseInt(ds.qidx, 10) : undefined);
          break;
        case 'exam-review-filter':
          this.setExamReviewFilter(ds.filter || 'all');
          break;
        case 'exam-retry-wrong':
          this.startRetryWrongFromExam();
          break;
        case 'exam-review-export-ai':
          this.exportExamReviewForAI();
          break;
        case 'session-export-ai':
          this.exportSessionForAI();
          break;
        case 'exam-open-review':
          this.openExamReview();
          break;
        case 'exam-exit-review':
          this.exitExamReview();
          break;
        case 'exam-discard':
          this.discardExamSession();
          break;
        case 'exam-scroll-q':
          if (ds.qidx !== undefined) {
            this.examJumpToQuestion(parseInt(ds.qidx, 10));
          }
          break;
        case 'toggle-exam-count-dd':
          this.toggleExamCountDropdown(e);
          break;
        case 'toggle-exam-subject-dd':
          this.toggleExamSubjectDropdown(e);
          break;
        case 'select-exam-subject':
          this.selectExamSubject(ds.subjectId ?? 'all', ds.label || '');
          break;
        case 'set-exam-scope':
          this.setExamScope(ds.scope || 'subject');
          break;
        case 'toggle-exam-deck':
          if (ds.deckId) this.toggleExamDeck(ds.deckId);
          break;
        case 'toggle-all-exam-decks':
          this.toggleAllExamDecks();
          break;
        case 'select-exam-count':
          if (ds.val !== undefined) {
            const val = (ds.val === 'all' || ds.val === 'custom') ? ds.val : parseInt(ds.val, 10);
            this.selectExamQuestionCount(val, ds.label || '');
          }
          break;
        case 'toggle-exam-time-dd':
          this.toggleExamTimeDropdown(e);
          break;
        case 'select-exam-time':
          if (ds.val !== undefined) this.selectExamTimeLimit(parseInt(ds.val, 10), ds.label || '');
          break;
        case 'start-exam-modal':
          this.startExamFromModal();
          break;
        case 'toggle-sprint-subject-dd':
          this.toggleSprintSubjectDropdown(e);
          break;
        case 'select-sprint-subject':
          this.selectSprintSubject(ds.subjectId ?? 'all', ds.label || '');
          break;
        case 'set-sprint-scope':
          this.setSprintScope(ds.scope || 'subject');
          break;
        case 'toggle-sprint-deck':
          if (ds.deckId) this.toggleSprintDeck(ds.deckId);
          break;
        case 'toggle-all-sprint-decks':
          this.toggleAllSprintDecks();
          break;
        case 'toggle-sprint-count-dd':
          this.toggleSprintCountDropdown(e);
          break;
        case 'select-sprint-count':
          if (ds.val !== undefined) {
            const val = (ds.val === 'all' || ds.val === 'custom') ? ds.val : parseInt(ds.val, 10);
            this.selectSprintCardCount(val, ds.label || '');
          }
          break;
        case 'start-sprint-review':
          this.startSprintReview();
          break;
        case 'toggle-blind-subject-dd':
          this.toggleBlindSubjectDropdown(e);
          break;
        case 'select-blind-subject':
          this.selectBlindSubject(ds.subjectId ?? 'all', ds.label || '');
          break;
        case 'set-blind-scope':
          this.setBlindScope(ds.scope || 'subject');
          break;
        case 'toggle-blind-deck':
          if (ds.deckId) this.toggleBlindDeck(ds.deckId);
          break;
        case 'toggle-all-blind-decks':
          this.toggleAllBlindDecks();
          break;
        case 'toggle-blind-count-dd':
          this.toggleBlindCountDropdown(e);
          break;
        case 'select-blind-count':
          if (ds.val !== undefined) {
            const val = (ds.val === 'all' || ds.val === 'custom') ? ds.val : parseInt(ds.val, 10);
            this.selectBlindCardCount(val, ds.label || '');
          }
          break;
        case 'start-blind-review':
          this.startBlindMode();
          break;
        case 'resume-saved-session':
          this.resumeSavedSession();
          break;
        case 'dismiss-saved-session':
          this.dismissSavedSession();
          break;

        // AI Import & LMS Import
        case 'toggle-prompt-auto':
          this.togglePromptAutoMode();
          break;
        case 'copy-ai-prompt':
          this.copyAIPrompt();
          break;
        case 'toggle-import-subject-dd':
          this.toggleImportSubjectDropdown(e);
          break;
        case 'select-import-subject':
          this.selectImportSubject(ds.subjectId ?? '', ds.label ?? '');
          break;
        case 'toggle-import-deck-dd':
          this.toggleImportDeckDropdown(e);
          break;
        case 'select-import-deck':
          this.selectImportDeck(ds.deckId ?? '', ds.label ?? '');
          break;
        case 'paste-sample-data':
          this.pasteSampleData();
          break;
        case 'process-import':
          this.processImport();
          break;
        case 'set-import-mode':
          if (typeof this.setImportMode === 'function') this.setImportMode(ds.mode || 'ai');
          break;
        case 'toggle-import-csv-delimiter-dd':
          this._toggleNamedCyberDropdown('import-csv-delimiter-dropdown-wrap', e);
          break;
        case 'select-import-csv-delimiter':
          this._selectImportCsvDelimiter(ds.value !== undefined ? ds.value : 'auto', el);
          break;
        case 'paste-csv-sample':
          if (typeof this.pasteCsvSampleData === 'function') this.pasteCsvSampleData();
          break;
        case 'process-csv-import':
          if (typeof this.processCsvImport === 'function') this.processCsvImport();
          break;
        case 'toggle-lms-subject-dd':
          this.toggleLmsSubjectDropdown(e);
          break;
        case 'select-lms-subject':
          this.selectLmsSubject(ds.subjectId ?? '', ds.label ?? '');
          break;
        case 'toggle-lms-deck-dd':
          this.toggleLmsDeckDropdown(e);
          break;
        case 'select-lms-deck':
          this.selectLmsDeck(ds.deckId ?? '', ds.label ?? '');
          break;
        case 'paste-lms-sample':
          this.pasteLmsSampleData();
          break;
        case 'parse-lms-input':
          this.parseLmsInput();
          break;
        case 'apply-batch-answers':
          this.applyBatchAnswers();
          break;
        case 'clear-lms-preview':
          this.clearLmsPreview();
          break;
        case 'save-lms-import':
          this.saveLmsImport();
          break;
        case 'toggle-lms-card-type-dd':
          if (ds.idx !== undefined) this.toggleLmsCardTypeDropdown(e, parseInt(ds.idx, 10));
          break;
        case 'select-lms-card-type':
          if (ds.idx !== undefined) this.selectLmsCardType(parseInt(ds.idx, 10), ds.type || 'multiple_choice');
          break;
        case 'toggle-lms-card-diff-dd':
          if (ds.idx !== undefined) this.toggleLmsCardDiffDropdown(e, parseInt(ds.idx, 10));
          break;
        case 'select-lms-card-diff':
          if (ds.idx !== undefined) this.selectLmsCardDifficulty(parseInt(ds.idx, 10), ds.diff ?? '');
          break;
        case 'delete-lms-card':
          if (ds.idx !== undefined) this.deleteLmsPreviewCard(parseInt(ds.idx, 10));
          break;

        // Stats, Settings & Media
        case 'scroll-heatmap-today':
          this.scrollHeatmapToToday();
          break;
        case 'set-stats-trend-tab':
          if (typeof this.setStatsTrendTab === 'function') this.setStatsTrendTab(ds.tab || 'all');
          break;
        case 'toggle-stats-trend-deck-dd':
          this._toggleNamedCyberDropdown('stats-trend-deck-dropdown-wrap', e);
          break;
        case 'select-stats-trend-deck':
          this._selectStatsTrendDeck(ds.deckId || 'all', el);
          break;
        case 'set-stats-breakdown-tab':
          if (typeof this.setStatsBreakdownTab === 'function') this.setStatsBreakdownTab(ds.tab || 'deck');
          break;
        case 'toggle-ascii-bar':
          this.toggleAsciiSettingsBar();
          break;
        case 'set-ascii-preset':
          if (ds.preset) this.setAsciiScenePreset(ds.preset);
          break;
        case 'set-background':
          this.setBackground(ds.bg ?? 'none');
          break;
        case 'set-bg-from-input':
          if (ds.inputId) {
            const val = document.getElementById(ds.inputId)?.value ?? '';
            this.setBackground(val);
          }
          break;
        case 'set-perf-tier':
          this.setPerfTier(ds.tier || 'auto');
          break;
        case 'set-anim-speed':
          if (typeof this.setAnimSpeed === 'function') {
            this.setAnimSpeed(ds.speed || '1x');
          }
          break;
        case 'set-new-cards-limit':
          if (typeof this.setNewCardsPerDayLimit === 'function') {
            this.setNewCardsPerDayLimit(parseInt(ds.limit, 10));
          }
          break;
        case 'set-srs-algorithm':
          if (typeof this.setSrsAlgorithm === 'function') {
            this.setSrsAlgorithm(ds.algorithm || 'sm2');
          }
          break;
        case 'set-tts-rate':
          if (typeof this.setTtsRate === 'function' && ds.rate !== undefined) {
            this.setTtsRate(ds.rate);
          }
          break;
        case 'tts-test':
          if (typeof this.testTtsVoice === 'function') {
            this.testTtsVoice();
          }
          break;
        case 'toggle-tts-voice-dd':
          if (typeof this.toggleTtsVoiceDropdown === 'function') {
            this.toggleTtsVoiceDropdown(e);
          } else if (typeof this._toggleCyberDropdownById === 'function') {
            this._toggleCyberDropdownById('tts-voice-dropdown-wrap', e);
          }
          break;
        case 'select-tts-voice':
          if (typeof this.selectTtsVoice === 'function') {
            this.selectTtsVoice(ds.voiceUri || 'auto');
          } else if (typeof this.setTtsVoiceURI === 'function') {
            this.setTtsVoiceURI(ds.voiceUri || 'auto');
            this.closeAllCyberDropdowns?.();
          }
          break;
        case 'export-backup':
          if (typeof this.handleBackupExportClick === 'function') {
            this.handleBackupExportClick();
          } else {
            this.exportBackup();
          }
          break;
        case 'backup-reminder-export':
          if (typeof this.handleBackupExportClick === 'function') {
            this.handleBackupExportClick({ forceFull: true });
          } else {
            this.exportBackup();
          }
          break;
        case 'backup-reminder-snooze':
          if (typeof this.snoozeBackupReminder === 'function') {
            this.snoozeBackupReminder();
          }
          break;
        case 'toggle-export-scope-dd':
          this.toggleExportScopeDropdown(e);
          break;
        case 'select-export-scope':
          this.selectExportScope(ds.scope || 'all');
          break;
        case 'toggle-export-subject-dd':
          this.toggleExportSubjectDropdown(e);
          break;
        case 'select-export-subject':
          this.selectExportSubject(ds.subjectId ?? '');
          break;
        case 'toggle-export-deck-dd':
          this.toggleExportDeckDropdown(e);
          break;
        case 'select-export-deck':
          this.selectExportDeck(ds.deckId ?? '');
          break;
        case 'trigger-import-backup':
          this.triggerImportBackup(ds.mode || 'merge');
          break;
        case 'cleanup-legacy-db':
          this.handleCleanupLegacyDb();
          break;
        case 'open-lightbox-self': {
          const src = (typeof el.getAttribute === 'function'
            ? (el.getAttribute('data-media-ref') || el.getAttribute('src'))
            : '') || el.src || '';
          if (src) this.openImageLightbox(src);
          break;
        }
        case 'open-lightbox-el':
          this.openImageLightboxFromEl(el);
          break;
        case 'close-lightbox':
          this.closeImageLightbox(ds.passEvent === 'true' ? e : undefined);
          break;
        case 'navigate-lightbox':
          if (ds.delta !== undefined) this.navigateLightbox(parseInt(ds.delta, 10));
          break;
        case 'toggle-lightbox-zoom':
          this.toggleLightboxZoom();
          break;
        case 'lightbox-zoom-in':
          if (typeof this.zoomLightboxBy === 'function') this.zoomLightboxBy(0.5);
          break;
        case 'lightbox-zoom-out':
          if (typeof this.zoomLightboxBy === 'function') this.zoomLightboxBy(-0.5);
          break;
        case 'lightbox-zoom-reset':
          if (typeof this.resetLightboxZoom === 'function') this.resetLightboxZoom();
          break;

        // Edit Card & Subject Modals
        case 'toggle-edit-subject-dd':
          this.toggleEditCardSubjectDropdown(e);
          break;
        case 'select-edit-subject':
          this.selectEditCardSubject(ds.subjectId ?? '', ds.label ?? '');
          break;
        case 'toggle-edit-deck-dd':
          this.toggleEditCardDeckDropdown(e);
          break;
        case 'select-edit-deck':
          this.selectEditCardDeck(ds.deckId ?? '', ds.label ?? '');
          break;
        case 'toggle-edit-diff-dd':
          this.toggleEditCardDiffDropdown(e);
          break;
        case 'select-edit-diff':
          if (ds.diff) this.selectEditCardDifficulty(ds.diff);
          break;
        case 'toggle-edit-type-dd':
          this.toggleEditCardTypeDropdown(e);
          break;
        case 'select-edit-type':
          if (ds.type) this.selectEditCardType(ds.type);
          break;
        case 'insert-edit-cloze-tag':
          this.insertEditCardClozeTag();
          break;
        case 'toggle-edit-correct-dd':
          this.toggleEditCardCorrectDropdown(e);
          break;
        case 'select-edit-correct':
          if (ds.opt) this.selectEditCardCorrect(ds.opt);
          break;
        case 'clear-edit-q-images':
          this.clearEditCardQuestionImages();
          break;
        case 'remove-edit-q-image':
          if (ds.idx !== undefined) this.removeEditCardQuestionImage(parseInt(ds.idx, 10));
          break;
        case 'clear-edit-opt-image':
          if (ds.key) this.setEditCardImage(ds.key, null);
          break;
        case 'toggle-edit-preview':
          this.toggleEditCardPreview();
          break;
        case 'save-card-edit':
          this.saveCardEdit();
          break;
        case 'save-create-subject':
          this.saveCreateSubject();
          break;
        case 'save-manage-subject':
          this.saveManageSubject();
          break;
        case 'toggle-manage-merge-dd':
          this.toggleManageSubjectMergeDropdown(e);
          break;
        case 'select-manage-merge':
          this.selectManageSubjectMergeTarget(ds.subjectId ?? '', ds.label ?? '', ds.icon ?? '');
          break;
        case 'merge-current-subject':
          this.mergeCurrentSubject();
          break;
        case 'toggle-manage-delete-dd':
          this.toggleManageSubjectDeleteDropdown(e);
          break;
        case 'select-manage-delete':
          this.selectManageSubjectDeleteTarget(ds.subjectId ?? '', ds.label ?? '', ds.icon ?? '');
          break;
        case 'confirm-delete-subject':
          this.confirmDeleteCurrentSubject();
          break;
        case 'toggle-bulk-subject-dd':
          this.toggleBulkReassignSubjectDropdown(e);
          break;
        case 'select-bulk-subject':
          this.selectBulkReassignSubject(ds.subjectId ?? '', ds.label ?? '', ds.icon ?? '');
          break;
        case 'toggle-select-all-bulk':
          this.toggleSelectAllBulkDecks();
          break;
        case 'apply-bulk-reassign':
          this.applyBulkReassignDecks();
          break;
        case 'select-subject-icon': {
          const iconKey = ds.iconKey || ds.emoji || ds.icon || '';
          const prefix = ds.prefix || 'create';
          if (iconKey) this.selectSubjectIcon(prefix, iconKey, el);
          break;
        }
        default:
          break;
      }
    };

    document.addEventListener('click', (e) => {
      const rawTarget = e.target;
      const target = rawTarget && rawTarget.nodeType === 3 ? rawTarget.parentElement : rawTarget;
      if (!target || typeof target.closest !== 'function') return;

      const stopOnly = target.closest('[data-stop-propagation="true"]');
      const actionEl = target.closest('[data-action]');
      if (stopOnly && (!actionEl || (stopOnly !== actionEl && !stopOnly.contains(actionEl)))) {
        e.stopPropagation();
        return;
      }
      if (!actionEl) {
        // LMS import preview images carry no data-action; zoom them like every other card image.
        const previewImg = target.closest('.lms-preview-card img');
        if (previewImg) this.openImageLightboxFromEl(previewImg);
        return;
      }

      if (actionEl.dataset?.stopPropagation === 'true' || stopOnly) {
        e.stopPropagation();
      }
      dispatchClickAction(actionEl.dataset.action, actionEl, e);
      if (typeof document.querySelector === 'function') {
        const openModalDd = document.querySelector('.modal-box .cyber-dropdown.open, .cyber-dropdown.portal-dropdown.open');
        if (openModalDd) {
          if (typeof this._positionModalCyberDropdown === 'function') {
            this._positionModalCyberDropdown(openModalDd);
          }
        } else if (typeof this._resetAllModalCyberDropdownMenus === 'function') {
          this._resetAllModalCyberDropdownMenus();
        }
      }
    });

    // Keep fixed-tethered modal & portal dropdowns aligned on .modal-body/window scroll or viewport resize (coalesced via rAF)
    document.addEventListener('scroll', (e) => {
      const activeWrap = this._activePortalDropdownWrap;
      if (!activeWrap || !activeWrap.classList || !activeWrap.classList.contains('open')) return;
      const target = e.target;
      if (!target || !target.classList || !target.classList.contains('modal-body')) return;
      if (typeof target.contains === 'function' && !target.contains(activeWrap)) return;
      if (typeof this._schedulePortalDropdownReposition === 'function') {
        this._schedulePortalDropdownReposition(activeWrap, { scrollContainer: target, forceMeasure: false });
      }
    }, { capture: true, passive: true });

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('scroll', () => {
        const activeWrap = this._activePortalDropdownWrap;
        if (!activeWrap || !activeWrap.classList || !activeWrap.classList.contains('open')) return;
        if (!activeWrap.classList.contains('portal-dropdown')) return;
        if (typeof this._schedulePortalDropdownReposition === 'function') {
          this._schedulePortalDropdownReposition(activeWrap, { forceMeasure: false });
        }
      }, { passive: true });
      window.addEventListener('resize', () => {
        const activeWrap = this._activePortalDropdownWrap;
        if (!activeWrap || !activeWrap.classList || !activeWrap.classList.contains('open')) return;
        if (typeof this._schedulePortalDropdownReposition === 'function') {
          this._schedulePortalDropdownReposition(activeWrap, { forceMeasure: true });
        }
      }, { passive: true });
    }

    document.addEventListener('change', (e) => {
      const el = e.target;
      if (!el || !el.dataset || !el.dataset.changeAction) return;
      const ds = el.dataset;
      switch (ds.changeAction) {
        case 'lofi-files-upload':
          if (window.LofiPlayer) window.LofiPlayer.handleFilesUpload(e);
          break;
        case 'lofi-select-track-val':
          if (window.LofiPlayer) window.LofiPlayer.selectTrack(parseInt(el.value, 10));
          break;
        case 'bank-subject-change':
          this.onBankSubjectChange(e);
          break;
        case 'bank-filter-change':
          this.onBankFilterChange();
          break;
        case 'stats-trend-deck-change':
          if (typeof this.setStatsTrendDeckFilter === 'function') this.setStatsTrendDeckFilter(el.value || 'all');
          break;
        case 'import-subject-change':
          this.onImportSubjectChange(e);
          break;
        case 'csv-file-chosen':
          if (typeof this.handleCsvFileChosen === 'function') this.handleCsvFileChosen(e);
          break;
        case 'csv-options-change':
          if (el.id === 'import-csv-delimiter') {
            this._syncImportCsvDelimiterDropdown(el.value !== undefined ? el.value : 'auto');
          }
          if (typeof this.onCsvOptionsChange === 'function') this.onCsvOptionsChange();
          break;
        case 'csv-mapping-change':
          if (typeof this.onCsvMappingChange === 'function') this.onCsvMappingChange(el);
          break;
        case 'tts-autoread-change':
          if (typeof this.setTtsAutoRead === 'function') this.setTtsAutoRead(Boolean(el.checked));
          break;
        case 'tts-voice-change':
          if (typeof this.setTtsVoiceURI === 'function') this.setTtsVoiceURI(el.value || 'auto');
          break;
        case 'toggle-new-deck-fields':
          this.toggleNewDeckFields();
          break;
        case 'lms-subject-change':
          this.onLmsSubjectChange(e);
          break;
        case 'toggle-lms-new-deck-fields':
          this.toggleLmsNewDeckFields();
          break;
        case 'bg-upload':
          this.handleBgUpload(e);
          break;
        case 'backup-file-chosen':
          this.handleBackupFileChosen(e);
          break;
        case 'edit-subject-change':
          this.onEditCardSubjectChange(e);
          break;
        case 'card-image-file':
          if (ds.key) this.onCardImageFileSelect(e, ds.key);
          break;
        case 'lms-radio-change':
          if (ds.idx !== undefined && ds.optId !== undefined) {
            this.onLmsRadioChange(parseInt(ds.idx, 10), ds.optId);
          }
          break;
        case 'lms-checkbox-change':
          if (ds.idx !== undefined && ds.optId !== undefined) {
            this.onLmsCheckboxChange(parseInt(ds.idx, 10), ds.optId, el.checked);
          }
          break;
        case 'edit-type-change':
          this.selectEditCardType(el.value);
          break;
        case 'lms-type-change':
          if (ds.idx !== undefined) this.onLmsTypeChange(parseInt(ds.idx, 10), el.value);
          break;
        case 'lms-diff-change':
          if (ds.idx !== undefined) this.onLmsDifficultyChange(parseInt(ds.idx, 10), el.value);
          break;
        case 'bulk-deck-checkbox':
          this.onBulkDeckCheckboxChange(el);
          break;
        case 'toggle-global-cram-mode':
          this.toggleGlobalCramMode(el.checked);
          break;
        case 'toggle-unseen-batch':
          if (ds.scope) this.syncUnseenBatchControlsUI(ds.scope);
          break;
        case 'free-subject-change':
          this.selectFreeSubject(el.value || 'all');
          break;
        case 'free-deck-change':
          this.selectFreeDeck(el.value || 'all');
          break;
        case 'toggle-dedup-card':
          if (ds.cardId) this.toggleDedupCardSelection(ds.cardId, el.checked);
          break;
        default:
          break;
      }
    });

    document.addEventListener('input', (e) => {
      const el = e.target;
      if (!el || !el.dataset || !el.dataset.inputAction) return;
      const ds = el.dataset;
      switch (ds.inputAction) {
        case 'bank-filter-change':
          this.onBankFilterChange();
          break;
        case 'decks-search-input':
          this.onDecksSearchInput(el.value);
          break;
        case 'dedup-search-input':
          this.onDedupSearchInput(el.value);
          break;
        case 'exam-numeric-input':
          this.onExamNumericInput(e);
          break;
        case 'exam-cloze-input':
          this.onExamClozeInput(e);
          break;
        case 'edit-question-input':
          this.updateEditCardClozePreview();
          break;
        case 'csv-raw-input':
          if (typeof this.onCsvRawInput === 'function') this.onCsvRawInput();
          break;
        case 'lms-raw-input':
          if (typeof this.onLmsRawInput === 'function') this.onLmsRawInput();
          break;
        case 'lofi-volume-input':
          if (window.LofiPlayer) {
            window.LofiPlayer.setVolume(el.value / 100);
          }
          {
            const lbl = document.getElementById('lofi-volume-label');
            if (lbl) lbl.textContent = `${el.value}%`;
          }
          break;
        case 'lms-opt-text':
          if (ds.idx !== undefined && ds.optId !== undefined) {
            this.onLmsOptionTextChange(parseInt(ds.idx, 10), ds.optId, el.value);
          }
          break;
        case 'lms-numeric-answer':
          if (ds.idx !== undefined) this.onLmsNumericAnswerChange(parseInt(ds.idx, 10), el.value);
          break;
        case 'lms-question-change':
          if (ds.idx !== undefined) this.onLmsQuestionChange(parseInt(ds.idx, 10), el.value);
          break;
        case 'lms-topic-change':
          if (ds.idx !== undefined) this.onLmsTopicChange(parseInt(ds.idx, 10), el.value);
          break;
        case 'lms-explanation-change':
          if (ds.idx !== undefined) this.onLmsExplanationChange(parseInt(ds.idx, 10), el.value);
          break;
        default:
          break;
      }
    });

    document.addEventListener('keydown', (e) => {
      const el = e.target;
      if (!el || !el.dataset || !el.dataset.keydownAction) return;
      if (el.dataset.keydownAction === 'quiz-numeric-enter' && e.key === 'Enter') {
        if (el.classList && el.classList.contains('quiz-cloze-input')) {
          const idx = parseInt(el.dataset.clozeIdx || '0', 10);
          const allCloze = Array.from(document.querySelectorAll('#quiz-cloze-inputs .quiz-cloze-input'));
          const next = allCloze[idx + 1];
          if (next && !String(next.value || '').trim()) {
            e.preventDefault();
            next.focus();
            return;
          }
        }
        e.preventDefault();
        this.submitNumericAnswer();
      }
    });
  },

  setupEventListeners() {
    if (this._listenersInitialized) return;
    this._listenersInitialized = true;

    if (!this._modalDropdownUnified && typeof this._toggleCyberDropdownById === 'function') {
      this._modalDropdownUnified = true;
      const baseToggle = this._toggleCyberDropdownById;
      const baseCloseAll = this.closeAllCyberDropdowns;

      this.closeAllCyberDropdowns = function (...args) {
        if (typeof baseCloseAll === 'function') baseCloseAll.apply(this, args);
        if (typeof this._resetAllModalCyberDropdownMenus === 'function') {
          this._resetAllModalCyberDropdownMenus();
        }
      };

      this._toggleCyberDropdownById = function (wrapId, e) {
        const wrap = typeof wrapId === 'string'
          ? (typeof document !== 'undefined' && typeof document.getElementById === 'function' ? document.getElementById(wrapId) : null)
          : wrapId;
        if (!this._inModalDropdownToggle && wrap && typeof wrap.closest === 'function' && wrap.closest('.modal-box') && typeof this._toggleModalCyberDropdownById === 'function') {
          return this._toggleModalCyberDropdownById(wrapId, e);
        }
        return baseToggle.call(this, wrapId, e);
      };
    }

    this.setupDelegatedEvents();
    this._setupDeckReordering?.();
    this.initScrollTopButton();

    // Capture-phase listener for Mode 5: Ôn theo Môn & Chương (0ms instant response)
    document.addEventListener('click', (e) => {
      const modeCard = e.target.closest('.study-mode-card, .mode-card');
      if (modeCard) {
        const text = (modeCard.textContent || '').toLowerCase();
        const actionAttr = modeCard.dataset ? (modeCard.dataset.action || '') : '';
        if (
          actionAttr === 'open-topic-picker' ||
          text.includes('5.') ||
          text.includes('môn & chương') ||
          text.includes('môn / chương') ||
          text.includes('chủ đề/tag')
        ) {
          e.preventDefault();
          e.stopPropagation();
          this.openTopicPickerModal();
        }
      }
    }, true);

    // Sound toggle in settings
    const soundToggle = document.getElementById('setting-sound');
    if (soundToggle) {
      soundToggle.addEventListener('change', (e) => {
        sounds.setEnabled(e.target.checked);
        db.setMeta('soundEnabled', e.target.checked);
        this.showToast(e.target.checked ? 'Đã bật âm thanh' : 'Đã tắt âm thanh', 'info');
      });
    }

    // Tab transition sound toggle in settings
    const tabSoundToggle = document.getElementById('setting-tab-sound');
    if (tabSoundToggle) {
      tabSoundToggle.addEventListener('change', (e) => {
        sounds.setTabSoundEnabled(e.target.checked);
        db.setMeta('tabSoundEnabled', e.target.checked);
        this.showToast(e.target.checked ? 'Đã bật âm thanh chuyển tab' : 'Đã tắt âm thanh chuyển tab', 'info');
      });
    }

    // M3E Connected Pill Stepper initialization (must run before settings listeners so clamping precedes save)
    this.initNumberSteppers();

    // Daily goal input
    const goalInput = document.getElementById('setting-daily-goal');
    if (goalInput) {
      goalInput.addEventListener('change', (e) => {
        const val = parseInt(e.target.value) || 20;
        db.setMeta('dailyGoal', val);
        if (this._viewRendered && typeof this._viewRendered === 'object') {
          this._viewRendered.stats = false;
        }
        this.updateGlobalStats();
      });
    }

    // Per-question timer settings
    const perQToggle = document.getElementById('setting-per-q-timer');
    if (perQToggle) {
      perQToggle.addEventListener('change', (e) => {
        db.setMeta('perQTimerEnabled', e.target.checked);
        this.showToast(e.target.checked ? 'Đã bật đếm ngược mỗi câu' : 'Đã tắt đếm ngược mỗi câu', 'info');
      });
    }

    const perQInput = document.getElementById('setting-per-q-seconds');
    if (perQInput) {
      perQInput.addEventListener('change', (e) => {
        const val = Math.max(5, parseInt(e.target.value) || 30);
        db.setMeta('perQSeconds', val);
      });
    }

    // Single capture-phase listener for all modal close buttons and overlay backdrop clicks
    document.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('.modal-close, [data-modal-close], [data-dismiss="modal"], .btn-cancel-modal');
      if (closeBtn) {
        const closeAction = closeBtn.dataset ? closeBtn.dataset.action : '';
        const closeView = closeBtn.dataset ? closeBtn.dataset.view : '';
        if (closeAction === 'navigate' && closeView === 'decks') {
          e.preventDefault();
          e.stopPropagation();
          this.closeAllModals();
          this.navigateTo('decks');
          return;
        }
        if (closeAction === 'navigate' && closeView === 'stats') {
          e.preventDefault();
          e.stopPropagation();
          this.closeAllModals();
          this.navigateTo('stats');
          return;
        }

        e.preventDefault();
        e.stopPropagation();
        this.closeAllModals();
        return;
      }
      const overlay = e.target;
      if (overlay.classList && overlay.classList.contains('modal-overlay') && (overlay.classList.contains('show') || overlay.classList.contains('active'))) {
        e.preventDefault();
        e.stopPropagation();
        if (overlay.id === 'modal-confirm-dialog' && typeof this._resolveConfirmDialog === 'function') {
          this._resolveConfirmDialog(false);
          return;
        }
        const isCompletionModal = overlay.id === 'modal-session-complete';
        const isLightbox = overlay.id === 'modal-lightbox';
        if (isLightbox) {
          if (typeof this._shouldIgnoreLightboxBackdropClick === 'function' && this._shouldIgnoreLightboxBackdropClick()) {
            return;
          }
          this.closeImageLightbox(e);
          return;
        }
        this.closeAllModals();
        if (isCompletionModal) {
          this.navigateTo('decks');
        }
      }
    }, true);

    // Global click listener to close Cyber Violet dropdown menus when clicking outside
    document.addEventListener('click', (e) => {
      let anyClosed = false;
      document.querySelectorAll('.cyber-dropdown.open').forEach(wrap => {
        const portaledMenu = wrap._portaledCyberMenu;
        const clickedPortaledMenu = Boolean(
          portaledMenu && typeof portaledMenu.contains === 'function' && portaledMenu.contains(e.target)
        );
        if (!wrap.contains(e.target) && !clickedPortaledMenu) {
          wrap.classList.remove('open', 'dropup', 'align-right');
          if (typeof this._resetModalCyberDropdownMenu === 'function') {
            this._resetModalCyberDropdownMenu(wrap);
          }
          const trigger = wrap.querySelector('.cyber-dropdown-trigger');
          if (trigger) trigger.setAttribute('aria-expanded', 'false');
          anyClosed = true;
        }
      });
      if (anyClosed || !document.querySelector('.cyber-dropdown.open')) {
        document.querySelectorAll('.has-open-dropdown').forEach(parent => {
          parent.classList.remove('has-open-dropdown');
        });
      }

      const asciiPopover = document.getElementById('ascii-scene-popover');
      if (asciiPopover && !asciiPopover.classList.contains('is-hidden') && asciiPopover.style.display !== 'none') {
        const quickCtrl = document.getElementById('ascii-scene-quick-ctrl');
        if (quickCtrl && !quickCtrl.contains(e.target)) {
          this.closeAsciiScenePopover();
        }
      }
    });

    // Keyboard activation for [role="button"][tabindex="0"] (Enter on keydown, Space on keyup)
    document.addEventListener('keydown', (e) => this._handleRoleButtonKey(e));
    document.addEventListener('keyup', (e) => this._handleRoleButtonKey(e));

    // Universal keyboard navigation for Cyber Violet dropdowns & ASCII Popover
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const asciiPopover = document.getElementById('ascii-scene-popover');
        if (asciiPopover && !asciiPopover.classList.contains('is-hidden') && asciiPopover.style.display !== 'none') {
          this.closeAsciiScenePopover();
        }
      }

      const openWrap = document.querySelector('.cyber-dropdown.open');
      if (!openWrap) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeAllCyberDropdowns();
        if (typeof this._resetAllModalCyberDropdownMenus === 'function') {
          this._resetAllModalCyberDropdownMenus();
        }
        const trigger = openWrap.querySelector('.cyber-dropdown-trigger');
        if (trigger) trigger.focus();
        return;
      }

      const itemContainer = openWrap._portaledCyberMenu || openWrap;
      const items = typeof itemContainer.querySelectorAll === 'function'
        ? Array.from(itemContainer.querySelectorAll('.cyber-dropdown-item:not([disabled])'))
        : [];
      if (items.length === 0) return;

      const activeElement = document.activeElement;
      const currentIndex = items.indexOf(activeElement);

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIndex = currentIndex < items.length - 1 ? currentIndex + 1 : 0;
        items[nextIndex].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIndex = currentIndex > 0 ? currentIndex - 1 : items.length - 1;
        items[prevIndex].focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        items[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        items[items.length - 1].focus();
      } else if (e.key === 'Enter') {
        if (currentIndex >= 0 && items[currentIndex]) {
          e.preventDefault();
          items[currentIndex].click();
          const trigger = openWrap.querySelector('.cyber-dropdown-trigger');
          if (trigger) trigger.focus();
        }
      }
    });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const openWrap = document.querySelector('.cyber-dropdown.open');
        if (openWrap) {
          e.preventDefault();
          e.stopPropagation();
          this.closeAllCyberDropdowns();
          if (typeof this._resetAllModalCyberDropdownMenus === 'function') {
            this._resetAllModalCyberDropdownMenus();
          }
          const trigger = openWrap.querySelector('.cyber-dropdown-trigger');
          if (trigger) trigger.focus();
          return;
        }
        // Lightbox sits above every modal: Escape must close only it, never the Add/Edit modal underneath.
        const lightboxModal = document.getElementById('modal-lightbox');
        if (lightboxModal && (lightboxModal.classList.contains('show') || lightboxModal.classList.contains('active'))) {
          e.preventDefault();
          e.stopPropagation();
          this.closeImageLightbox();
          return;
        }
        const confirmModal = document.getElementById('modal-confirm-dialog');
        if (confirmModal && (confirmModal.classList.contains('show') || confirmModal.classList.contains('active')) && typeof this._resolveConfirmDialog === 'function') {
          e.preventDefault();
          e.stopPropagation();
          this._resolveConfirmDialog(false);
          return;
        }
        const completeModal = document.getElementById('modal-session-complete');
        if (completeModal && (completeModal.classList.contains('show') || completeModal.classList.contains('active'))) {
          e.preventDefault();
          e.stopPropagation();
          this.closeAllModals();
          this.navigateTo('decks');
          return;
        }
        const openModal = document.querySelector('.modal-overlay.show, .modal-overlay.active');
        if (openModal) {
          e.preventDefault();
          e.stopPropagation();
          this.closeAllModals();
          return;
        }
        if (document.body.classList.contains('focus-mode-active') || document.body.classList.contains('focus-mode')) {
          e.preventDefault();
          e.stopPropagation();
          this.toggleFocusMode();
          return;
        }
        if (this.currentView === 'study') {
          e.preventDefault();
          e.stopPropagation();
          this.exitStudySession('dashboard');
          return;
        }
      }

      const activeLightbox = document.getElementById('modal-lightbox');
      if (activeLightbox && (activeLightbox.classList.contains('show') || activeLightbox.classList.contains('active'))) {
        if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          e.stopPropagation();
          this.navigateLightbox(e.key === 'ArrowLeft' ? -1 : 1);
          return;
        }
        if (!e.ctrlKey && !e.metaKey && !e.altKey) {
          if (e.key === '+' || e.key === '=') {
            e.preventDefault();
            e.stopPropagation();
            if (typeof this.zoomLightboxBy === 'function') this.zoomLightboxBy(0.5);
            return;
          }
          if (e.key === '-' || e.key === '_') {
            e.preventDefault();
            e.stopPropagation();
            if (typeof this.zoomLightboxBy === 'function') this.zoomLightboxBy(-0.5);
            return;
          }
          if (e.key === '0') {
            e.preventDefault();
            e.stopPropagation();
            if (typeof this.resetLightboxZoom === 'function') this.resetLightboxZoom();
            return;
          }
        }
        return;
      }

      const dedupModal = document.getElementById('modal-duplicate-scanner');
      if (dedupModal && (dedupModal.classList.contains('show') || dedupModal.classList.contains('active'))) {
        const confirmModal = document.getElementById('modal-confirm-dialog');
        const confirmOpen = confirmModal && (confirmModal.classList.contains('show') || confirmModal.classList.contains('active'));
        const openDropdown = document.querySelector('.cyber-dropdown.open');
        const activeEl = document.activeElement;
        const activeTag = activeEl && activeEl.tagName ? activeEl.tagName.toUpperCase() : '';
        const inInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT' || Boolean(activeEl && activeEl.isContentEditable);
        if (!confirmOpen && !openDropdown && !inInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
            e.preventDefault();
            this.navigateDedupCluster(-1);
            return;
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
            e.preventDefault();
            this.navigateDedupCluster(1);
            return;
          }
        }
      }

      const isEditableEl = (el) => Boolean(
        el && (
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(String(el.tagName || '').toUpperCase()) ||
          el.isContentEditable
        )
      );
      const isInput = isEditableEl(e.target) || isEditableEl(typeof document !== 'undefined' ? document.activeElement : null);
      const openModalEl = document.querySelector('.modal-overlay.show, .modal-overlay.active');
      const hasOpenModal = !!openModalEl;
      const canUndoOverCompleteModal = Boolean(
        openModalEl &&
        openModalEl.id === 'modal-session-complete' &&
        document.querySelectorAll('.modal-overlay.show, .modal-overlay.active').length === 1
      );
      const hasOpenDropdown = !!document.querySelector('.cyber-dropdown.open');
      const noMod = !e.ctrlKey && !e.metaKey && !e.altKey;
      const keyLower = String(e.key || '').toLowerCase();
      const optionKeyMap = {
        '1': 0, '2': 1, '3': 2, '4': 3, '5': 4, '6': 5, '7': 6, '8': 7, '9': 8,
        a: 0, b: 1, c: 2, d: 3
      };

      if (!isInput && (!hasOpenModal || canUndoOverCompleteModal) && !hasOpenDropdown && this.currentView === 'study' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (keyLower === 'z' || e.code === 'KeyZ')) {
        if (this.activeSession?.lastActionSnapshot || this.activeSession?._undoStack?.length) {
          e.preventDefault();
          this.undoLastStudyAction();
          return;
        }
      }

      if (!isInput && !hasOpenModal && !hasOpenDropdown && noMod && this.currentView === 'study') {
        if (keyLower === 's' && !e.repeat) {
          e.preventDefault();
          if (typeof this.toggleSpeakCurrentCard === 'function') {
            this.toggleSpeakCurrentCard('auto');
          }
          return;
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          this.prevStudyQuestion();
          return;
        }
        if (e.key === 'ArrowRight') {
          if (this.activeSession?.mode === 'flashcard') {
            const session = this.activeSession;
            const canGoForward = session.currentIndex < (session.cards.length - 1) ||
                                 (session.flashcardHistory && session.flashcardHistory[session.currentIndex] !== undefined);
            if (canGoForward) {
              e.preventDefault();
              this.nextFlashcardReview();
              return;
            }
          } else if (this.activeSession?.userAnswers?.[this.activeSession.currentIndex] !== undefined) {
            e.preventDefault();
            this.nextStudyQuestion();
            return;
          }
        }

        if (this.activeSession?.mode === 'flashcard') {
          if (e.code === 'Space') {
            const onCardRoleBtn = e.target && (e.target.id === 'active-flashcard' || (typeof e.target.closest === 'function' && e.target.closest('#active-flashcard')));
            if (!onCardRoleBtn) {
              e.preventDefault();
              this.flipFlashcard();
            }
          } else if (e.key === '1') {
            this.rateFlashcard(1);
          } else if (e.key === '2') {
            this.rateFlashcard(2);
          } else if (e.key === '3') {
            this.rateFlashcard(3);
          } else if (e.key === '4') {
            this.rateFlashcard(4);
          }
        } else if (this.activeSession) {
          if (e.repeat) return;
          const isSpace = e.code === 'Space' || e.key === ' ';
          const isEnter = e.key === 'Enter';
          if (isSpace || isEnter) {
            if (this.isStudyBlindVeilActive?.()) {
              e.preventDefault();
              this.revealBlindOptions();
              return;
            }
            if (this.activeSession.userAnswers?.[this.activeSession.currentIndex] !== undefined) {
              e.preventDefault();
              this.nextStudyQuestion();
              return;
            }
            if (isEnter) {
              const curCard = this.activeSession.cards?.[this.activeSession.currentIndex];
              const curType = typeof this.getCardType === 'function' ? this.getCardType(curCard) : curCard?.type;
              if (curType === 'multi_select') {
                const pending = this.activeSession.pendingMultiSelect?.[this.activeSession.currentIndex];
                if (Array.isArray(pending) && pending.length > 0) {
                  e.preventDefault();
                  this.submitMultiSelectAnswer();
                  return;
                }
              }
            }
          } else if (Object.prototype.hasOwnProperty.call(optionKeyMap, keyLower)) {
            // On unanswered MCQ with visible options, A-D selects option 0-3; otherwise B toggles bookmark
            if (this.selectStudyQuizOptionByIndex?.(optionKeyMap[keyLower])) {
              e.preventDefault();
              return;
            }
            if (keyLower === 'b') {
              e.preventDefault();
              this.toggleCurrentCardBookmark();
              return;
            }
          } else if (keyLower === 'f') {
            e.preventDefault();
            this.toggleCurrentCardFlag();
            return;
          }
        }
      }

      if (!isInput && !hasOpenModal && !hasOpenDropdown && noMod && this.currentView === 'exam') {
        const session = this.activeSession;
        if (
          session &&
          session.mode === 'exam' &&
          !session.submitted &&
          !session.reviewMode &&
          session.displayMode !== 'all'
        ) {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            this.examPrevQuestion();
            return;
          }
          if (e.key === 'ArrowRight' || e.key === 'Enter') {
            if (e.key === 'Enter') {
              const rawTarget = e.target || document.activeElement;
              const targetEl = rawTarget?.closest ? (rawTarget.closest('button') || rawTarget) : rawTarget;
              const isSubmitFocused = Boolean(
                targetEl && (
                  targetEl.id === 'btn-exam-header-submit' ||
                  (targetEl.id === 'btn-exam-next' && session.currentIndex >= (session.cards?.length || 0) - 1) ||
                  targetEl.dataset?.action === 'submit-exam'
                )
              );
              if (isSubmitFocused) {
                return;
              }
            }
            e.preventDefault();
            if (session.currentIndex < (session.cards?.length || 0) - 1) {
              this.examNextQuestion();
            }
            return;
          }
          if (e.repeat) return;
          if (keyLower === 'f') {
            e.preventDefault();
            this.toggleExamQuestionFlag(session.currentIndex);
            return;
          }
          if (Object.prototype.hasOwnProperty.call(optionKeyMap, keyLower)) {
            if (this.selectExamOption?.(optionKeyMap[keyLower])) {
              e.preventDefault();
              return;
            }
          }
        }
      }
    });

    // Passive scroll listener (cached topbar .scrolled toggle; 0ms hover response)
    let cachedTopbar = document.getElementById('app-topbar') || document.querySelector('.app-topbar');
    let isTopbarScrolled = false;
    window.addEventListener('scroll', () => {
      if (!cachedTopbar || !cachedTopbar.isConnected) {
        cachedTopbar = document.getElementById('app-topbar') || document.querySelector('.app-topbar');
      }
      if (cachedTopbar) {
        const shouldScroll = window.scrollY > 8;
        if (shouldScroll !== isTopbarScrolled) {
          isTopbarScrolled = shouldScroll;
          cachedTopbar.classList.toggle('scrolled', shouldScroll);
        }
      }
    }, { passive: true });

    // Debounced adaptive options layout on resize (150ms)
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const currentCardOpts = this.activeSession?.cards?.[this.activeSession.currentIndex]?.options || null;
        const studyOptions = document.getElementById('quiz-options-container');
        if (studyOptions && this.currentView === 'study') {
          this.adaptOptionsLayout(studyOptions, currentCardOpts);
        }
        const examOptions = document.getElementById('exam-options-container');
        if (examOptions && this.currentView === 'exam') {
          this.adaptOptionsLayout(examOptions, currentCardOpts);
        }
      }, 150);
    }, { passive: true });

    this.initSpotlightHover();
    this.initCardEditImagePaste();
    if (typeof this.initLightboxInteractions === 'function') this.initLightboxInteractions();
  },

  _detachSidebarLabels() {
    if (this._sidebarLabelsDetached) return;
    this._detachedSidebarNodes = [];
    const sidebar = document.getElementById('app-sidebar');
    if (!sidebar) return;

    const brandTitle = sidebar.querySelector('.brand-title');
    if (brandTitle && brandTitle.parentNode) {
      this._detachedSidebarNodes.push({ parent: brandTitle.parentNode, node: brandTitle, nextSibling: brandTitle.nextSibling });
      brandTitle.remove();
    }
    sidebar.querySelectorAll('.nav-item button').forEach(btn => {
      const label = btn.querySelector('.nav-label');
      if (label && label.parentNode) {
        this._detachedSidebarNodes.push({ parent: label.parentNode, node: label, nextSibling: label.nextSibling });
        label.remove();
      }
    });
    const footerText = sidebar.querySelector('.sidebar-footer-text');
    if (footerText && footerText.parentNode) {
      this._detachedSidebarNodes.push({ parent: footerText.parentNode, node: footerText, nextSibling: footerText.nextSibling });
      footerText.remove();
    }
    const installBtnLabel = sidebar.querySelector('#btn-pwa-install .nav-label');
    if (installBtnLabel && installBtnLabel.parentNode) {
      this._detachedSidebarNodes.push({ parent: installBtnLabel.parentNode, node: installBtnLabel, nextSibling: installBtnLabel.nextSibling });
      installBtnLabel.remove();
    }
    this._sidebarLabelsDetached = true;
  },

  _attachSidebarLabels() {
    if (!this._sidebarLabelsDetached || !this._detachedSidebarNodes.length) return;
    for (const item of this._detachedSidebarNodes) {
      if (item.parent && item.node) {
        item.node.classList.add('sidebar-label-enter');
        if (item.nextSibling && item.nextSibling.parentNode === item.parent) {
          item.parent.insertBefore(item.node, item.nextSibling);
        } else {
          item.parent.appendChild(item.node);
        }
      }
    }
    this._detachedSidebarNodes = [];
    this._sidebarLabelsDetached = false;
  },

  toggleSidebar() {
    const sidebar = document.getElementById('app-sidebar');
    const main = document.querySelector('.app-main');
    if (!sidebar) return;

    if (this._sidebarTransitionTimer) {
      clearTimeout(this._sidebarTransitionTimer);
      this._sidebarTransitionTimer = null;
    }

    const isCurrentlyCollapsed = sidebar.classList.contains('collapsed');

    if (!isCurrentlyCollapsed) {
      sidebar.classList.add('collapsing');
      sidebar.classList.add('collapsed');
      if (main) main.classList.add('sidebar-collapsed');

      this._sidebarTransitionTimer = setTimeout(() => {
        this._detachSidebarLabels();
        sidebar.classList.remove('collapsing');
        this._sidebarTransitionTimer = null;
      }, 260);

      db.setMeta('sidebarCollapsed', true);
    } else {
      this._attachSidebarLabels();
      sidebar.classList.remove('collapsed');
      if (main) main.classList.remove('sidebar-collapsed');

      requestAnimationFrame(() => {
        sidebar.querySelectorAll('.sidebar-label-enter').forEach(el => {
          el.classList.remove('sidebar-label-enter');
        });
      });

      db.setMeta('sidebarCollapsed', false);
    }
  },

  setupPWA() {
    if (this._pwaInitialized) return;
    this._pwaInitialized = true;

    if ('serviceWorker' in navigator) {
      const isLocalhost = Boolean(
        location.hostname === 'localhost' ||
        location.hostname === '127.0.0.1' ||
        location.hostname === '[::1]' ||
        location.hostname.endsWith('.localhost')
      );

      if (isLocalhost) {
        navigator.serviceWorker.getRegistrations().then(registrations => {
          for (const reg of registrations) {
            reg.unregister();
          }
        }).catch(() => {});
      } else {
        const registerSW = () => {
          // Track initial controller state; skip automatic controllerchange reload
          // so active study or import sessions are never interrupted.
          const hadController = Boolean(navigator.serviceWorker.controller);

          navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
            .then((reg) => {
              if (!reg) return;
              reg.addEventListener('updatefound', () => {
                const newWorker = reg.installing;
                if (!newWorker) return;
                newWorker.addEventListener('statechange', () => {
                  if (newWorker.state === 'installed' && (hadController || navigator.serviceWorker.controller)) {
                    if (typeof this.showToast === 'function') {
                      this.showToast('Đã có phiên bản mới — tải lại trang để cập nhật', 'info');
                    }
                  }
                });
              });
            })
            .catch(err => console.warn('SW Registration failed:', err));
        };

        if (document.readyState === 'complete') {
          registerSW();
        } else {
          window.addEventListener('load', registerSW, { once: true });
        }
      }
    }

    const installBtn = document.getElementById('btn-pwa-install');
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e;
      if (installBtn) installBtn.style.display = 'inline-flex';
    });

    if (installBtn) {
      installBtn.addEventListener('click', async () => {
        if (this.deferredInstallPrompt) {
          try {
            await this.deferredInstallPrompt.prompt();
            const choiceResult = await this.deferredInstallPrompt.userChoice;
            if (choiceResult && choiceResult.outcome === 'accepted') {
              this.showToast('Đã cài đặt ứng dụng vào màn hình chính!', 'success');
            }
          } catch (pwaErr) {
            console.warn('[PWA] Prompt error:', pwaErr);
          }
          this.deferredInstallPrompt = null;
          installBtn.style.display = 'none';
        } else {
          this.showToast('Ứng dụng đã sẵn sàng chạy offline hoặc đã được cài đặt!', 'info');
        }
      });
    }

    window.addEventListener('appinstalled', () => {
      this.deferredInstallPrompt = null;
      if (installBtn) installBtn.style.display = 'none';
      this.showToast('TinhMinhLaKey đã được cài đặt thành công!', 'success');
    });

    window.addEventListener('online', () => this.showToast('Đã kết nối lại internet.', 'info'));
    window.addEventListener('offline', () => this.showToast('Đang ở chế độ Offline (Dữ liệu vẫn lưu bình thường).', 'warning'));
  },

  initHeroGlassMatrix() {},
  initLiquidGlassLensFilter() {},
  initSpotlightHover() {},

  initScrollTopButton() {
    if (this._scrollTopBound || typeof document === 'undefined') return;
    const btn = document.getElementById('btn-scroll-top');
    if (!btn) return;
    this._scrollTopBound = true;

    const appMain = typeof document.querySelector === 'function' ? document.querySelector('.app-main') : null;
    const getScrollOffset = () => {
      const winY = (typeof window !== 'undefined' ? (window.scrollY || window.pageYOffset || 0) : 0)
        || document.documentElement?.scrollTop || document.body?.scrollTop || 0;
      const mainY = appMain ? (appMain.scrollTop || 0) : 0;
      return Math.max(winY, mainY);
    };

    let rafId = null;
    const syncVisibility = () => {
      rafId = null;
      btn.classList.toggle('is-visible', getScrollOffset() > 420);
    };
    const onScroll = () => {
      if (rafId !== null) return;
      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(syncVisibility);
      } else {
        syncVisibility();
      }
    };

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('scroll', onScroll, { passive: true });
    }
    if (appMain && typeof appMain.addEventListener === 'function') {
      appMain.addEventListener('scroll', onScroll, { passive: true });
    }

    btn.addEventListener('click', () => {
      if (appMain) {
        if (typeof appMain.scrollTo === 'function') appMain.scrollTo({ top: 0, behavior: 'smooth' });
        else appMain.scrollTop = 0;
      }
      if (typeof window !== 'undefined') {
        if (typeof window.scrollTo === 'function') window.scrollTo({ top: 0, behavior: 'smooth' });
        else if (document.documentElement) document.documentElement.scrollTop = 0;
      }
    });

    syncVisibility();
  },

  initScrollRevealObserver() {
    if (typeof IntersectionObserver === 'undefined') return;
    if (!this._scrollObserver) {
      this._scrollObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            const el = entry.target;
            el.classList.add('is-revealed');
            this._scrollObserver.unobserve(el);
          }
        });
      }, { root: null, rootMargin: '240px 0px 240px 0px', threshold: 0.01 });
    }
    this.observeUnrevealedItems();
    this.initBlurCullingObserver();
  },

  initBlurCullingObserver() {
    if (typeof document !== 'undefined') {
      document.querySelectorAll('.blur-culled').forEach(el => el.classList.remove('blur-culled'));
    }
  },

  unobserveRevealsIn(root) {
    if (!this._scrollObserver || !root || typeof root.querySelectorAll !== 'function') return;
    root.querySelectorAll('.scroll-reveal-bound:not(.is-revealed)').forEach((el) => {
      try { this._scrollObserver.unobserve(el); } catch (_) {}
    });
  },

  observeUnrevealedItems(root = null) {
    if (!this._scrollObserver) return;
    const scope = (root && typeof root.querySelectorAll === 'function') ? root : document;
    if (!scope || typeof scope.querySelectorAll !== 'function') return;
    const selectors = '.study-mode-card, .deck-card, .subject-group, .stat-card, .lms-preview-card';
    scope.querySelectorAll(selectors).forEach((el, idx) => {
      if (!el.classList.contains('scroll-reveal-bound')) {
        el.classList.add('scroll-reveal-bound', 'scroll-reveal-item');
        el.style.setProperty('--reveal-delay', `${(idx % 3) * 30}ms`);
        this._scrollObserver.observe(el);
      }
    });
    this.initBlurCullingObserver();
  }
};
