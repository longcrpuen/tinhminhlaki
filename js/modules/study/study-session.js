export const studySessionModule = {
  cramModeEnabled: false,
  _isCompletingSession: false,
  _nothingDueState: null,
  _batteryCountTimer: null,
  _batterySegTimer: null,
  _batteryAnimToken: 0,
  perQuestionTimerTimeout: null,
  _perQTimerRafId: null,
  _perQTimerToken: 0,
  _saveSessionTimer: null,

  exitStudySession(targetView = 'decks') {
    if (typeof this.stopSpeech === 'function') this.stopSpeech();
    if (this._perQTimerInterval) {
      clearInterval(this._perQTimerInterval);
      this._perQTimerInterval = null;
    }
    if (typeof this.clearPerQuestionTimer === 'function') {
      this.clearPerQuestionTimer();
    }
    if (document.body.classList.contains('focus-mode-active') || document.body.classList.contains('focus-mode')) {
      document.body.classList.remove('focus-mode-active', 'focus-mode');
      const focusBtn = document.getElementById('btn-focus-exit') || document.getElementById('btn-exit-focus');
      if (focusBtn) focusBtn.style.display = 'none';
    }
    this.closeAllModals();
    this._hideNothingDueState?.();
    this._syncStudyUndoButtonUI(null);
    this.navigateTo(targetView || 'decks');
  },

  async startSubjectSession(subjectId = null, mode = 'srs', options = {}) {
    const targetSubjId = subjectId || this.activeDeckSubjectFilter || 'all';
    let subjectName = 'Tất cả môn học';
    if (targetSubjId === 'subj_unassigned') subjectName = 'Chưa phân loại';
    else if (targetSubjId !== 'all') { const s = await db.getSubject(targetSubjId); if (s) subjectName = s.name; }
    const pickerModal = document.getElementById('modal-topic-picker');
    if (pickerModal) this._closeModal(pickerModal);
    const scopedSubjId = targetSubjId === 'all' ? null : targetSubjId;
    const capOpts = typeof this.getDueCardsCapOptions === 'function' ? this.getDueCardsCapOptions(new Date(), scopedSubjId) : {};
    let sessionCards;
    let title = `Ôn Tập Môn: ${subjectName}`;
    if (mode === 'srs') {
      sessionCards = await db.getDueCards(null, scopedSubjId, 15 * 60 * 1000, capOpts);
      if (!sessionCards || sessionCards.length === 0) {
        const scopeCards = targetSubjId === 'all' ? (typeof db.getAllCards === 'function' ? await db.getAllCards() : []) : await db.getCardsBySubject(targetSubjId);
        if (!scopeCards || scopeCards.length === 0) { this.showToast(`Môn "${subjectName}" hiện chưa có câu hỏi nào để ôn tập.`, 'warning'); return null; }
        return this._showNothingDueState({ deckId: null, subjectId: targetSubjId, scopeTitle: title, scopeCards, capOpts });
      }
    } else {
      sessionCards = targetSubjId === 'all' ? (typeof db.getAllCards === 'function' ? await db.getAllCards() : []) : await db.getCardsBySubject(targetSubjId);
      title = `Luyện Tập Môn: ${subjectName}`;
      if (!sessionCards || sessionCards.length === 0) { this.showToast(`Môn "${subjectName}" hiện chưa có câu hỏi nào để ôn tập.`, 'warning'); return null; }
    }
    const blindMode = mode === 'blind';
    const isCram = options.cramMode !== undefined ? Boolean(options.cramMode) : Boolean(this.cramModeEnabled);
    if (mode !== 'mistakes' && mode !== 'sprint') this._shuffleArray(sessionCards);
    this._hideNothingDueState();
    this.activeSession = {
      sessionId: this._createSessionId?.('sess') || `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`, mode, subjectId: targetSubjId, deckId: null, title, cards: sessionCards,
      currentIndex: 0, score: 0, correctCount: 0, incorrectCount: 0, blindMode, blindRevealed: false,
      srsIsolated: Boolean(options.srsIsolated || isCram), userAnswers: {}, answeredList: [], _undoStack: [],
      lastActionSnapshot: null, startTime: Date.now(), timerRemaining: null
    };
    this._initCramSessionMeta(this.activeSession, isCram);
    this._syncStudyUndoButtonUI(this.activeSession);
    this.saveActiveSessionState();
    this.navigateTo('study');
    return this.activeSession;
  },

  async startSession(deckId, mode = 'srs', options = {}) {
    if (mode === 'topic' && (!options || !Array.isArray(options.topics) || options.topics.length === 0)) {
      return this.openTopicPickerModal(deckId, options?.subjectId || null);
    }

    let cards = [];
    let title = 'Ôn Tập';
    let blindMode = options.blindMode || (mode === 'blind');
    let skipShuffle = false;

    if (mode === 'free') {
      if (deckId) {
        cards = await db.getCardsByDeck(deckId);
      } else if (options.subjectId) {
        cards = await db.getCardsBySubject(options.subjectId);
      } else {
        cards = await db.getAllCards();
      }
      const freeUnseenEl = typeof document !== 'undefined' ? document.getElementById('free-unseen-only-toggle') : null;
      const unseenOnly = options.unseenOnly !== undefined ? Boolean(options.unseenOnly) : Boolean(freeUnseenEl?.checked);
      if (unseenOnly) {
        const batchSize = options.batchSize !== undefined ? options.batchSize : (this._unseenBatchSizes?.free ?? '50');
        const filteredRes = this._applyUnseenBatchFilter(cards, { unseenOnly: true, batchSize });
        if (filteredRes.emptyUnseen) {
          this.showToast('Đã học hết câu mới trong phạm vi này', 'info');
          return null;
        }
        cards = filteredRes.cards;
        skipShuffle = true;
      }
      title = unseenOnly ? `1. Luyện Tập Tự Do (Câu chưa học • ${cards.length})` : '1. Luyện Tập Tự Do';
    } else if (mode === 'mistakes') {
      cards = await db.getMistakeCards(deckId, 50, options.subjectId);
      title = '2. Ôn Lại Câu Hay Sai';
      if (cards.length === 0) {
        this.showToast('Bạn chưa có câu trả lời sai nào! Hãy làm một bài luyện tập trước nhé.', 'info');
        cards = deckId ? await db.getCardsByDeck(deckId) : (options.subjectId ? await db.getCardsBySubject(options.subjectId) : await db.getAllCards());
      }
    } else if (mode === 'srs') {
      let resolvedSubjectId = (options.subjectId && options.subjectId !== 'all') ? options.subjectId : null;
      if (!resolvedSubjectId && deckId) {
        if (typeof db.getDeck === 'function') {
          const deckObj = await db.getDeck(deckId);
          resolvedSubjectId = deckObj?.subjectId || null;
        } else if (typeof db.getAllDecks === 'function') {
          const allDecks = await db.getAllDecks();
          const deckObj = (allDecks || []).find(d => d && d.id === deckId);
          resolvedSubjectId = deckObj?.subjectId || null;
        }
      }
      const capOpts = typeof this.getDueCardsCapOptions === 'function'
        ? this.getDueCardsCapOptions(new Date(), resolvedSubjectId)
        : {};
      cards = await db.getDueCards(deckId, options.subjectId, 15 * 60 * 1000, capOpts);
      if (!cards || cards.length === 0) {
        const scopeCards = deckId
          ? await db.getCardsByDeck(deckId)
          : (options.subjectId && options.subjectId !== 'all'
              ? await db.getCardsBySubject(options.subjectId)
              : await db.getAllCards());
        if (!scopeCards || scopeCards.length === 0) {
          this.showToast('Không tìm thấy câu hỏi phù hợp để bắt đầu!', 'warning');
          return null;
        }
        return this._showNothingDueState({
          deckId: deckId || null,
          subjectId: options.subjectId || resolvedSubjectId || 'all',
          scopeTitle: '3. Lặp Lại Ngắt Quãng (SM-2)',
          scopeCards,
          capOpts
        });
      }
      title = '3. Lặp Lại Ngắt Quãng (SM-2)';
    } else if (mode === 'topic') {
      const topics = options.topics || [];
      cards = await db.getCardsByTopics(topics, deckId, options.subjectId);
      if ((!cards || cards.length === 0) && options.subjectId) {
        cards = await db.getCardsBySubject(options.subjectId);
      }
      if (!cards || cards.length === 0) {
        cards = await db.getAllCards();
      }
      if (options.unseenOnly) {
        const batchSize = options.batchSize !== undefined ? options.batchSize : (this._unseenBatchSizes?.topic ?? '50');
        const filteredRes = this._applyUnseenBatchFilter(cards, { unseenOnly: true, batchSize });
        if (filteredRes.emptyUnseen) {
          this.showToast('Đã học hết câu mới trong phạm vi này', 'info');
          return null;
        }
        cards = filteredRes.cards;
        skipShuffle = true;
      }
      title = topics.length > 0 ? `5. Ôn Theo Chương: ${topics.join(', ')}` : '5. Ôn Theo Môn & Chương';
    } else if (mode === 'blind') {
      const subjectId = options.subjectId && options.subjectId !== 'all' ? options.subjectId : null;
      const deckIds = Array.isArray(options.deckIds) && options.deckIds.length > 0 ? options.deckIds.map(String) : null;
      if (deckId) {
        cards = await db.getCardsByDeck(deckId);
      } else if (deckIds) {
        const allCards = typeof db.getAllCards === 'function' ? await db.getAllCards() : [];
        const allDecks = typeof db.getAllDecks === 'function' ? await db.getAllDecks() : [];
        cards = this._resolveScopedCards({
          allCards,
          decks: allDecks,
          subjectId: subjectId || 'all',
          scopeMode: 'decks',
          selectedDeckIds: deckIds
        });
      } else if (subjectId) {
        cards = (typeof db.getAllCards === 'function')
          ? this._filterCardsBySubject(
              await db.getAllCards(),
              typeof db.getAllDecks === 'function' ? await db.getAllDecks() : [],
              subjectId
            )
          : await db.getCardsBySubject(subjectId);
      } else {
        cards = await db.getAllCards();
      }
      cards = Array.isArray(cards) ? cards.slice() : [];
      if (options.unseenOnly) {
        const batchSize = options.batchSize !== undefined ? options.batchSize : (options.count ?? this._unseenBatchSizes?.blind ?? '50');
        const filteredRes = this._applyUnseenBatchFilter(cards, { unseenOnly: true, batchSize });
        if (filteredRes.emptyUnseen) {
          this.showToast('Đã học hết câu mới trong phạm vi này', 'info');
          return null;
        }
        cards = filteredRes.cards;
      } else {
        this._shuffleArray(cards);
        if (options.count && options.count !== 'all') {
          const targetCount = Math.max(1, Math.min(cards.length, parseInt(options.count, 10) || cards.length));
          cards = cards.slice(0, targetCount);
        }
      }
      title = '6. Đoán Trước Khi Xem Đáp Án (Active Recall)';
      blindMode = true;
    } else if (mode === 'sprint') {
      const subjectId = options.subjectId && options.subjectId !== 'all' ? options.subjectId : null;
      const deckIds = Array.isArray(options.deckIds) && options.deckIds.length > 0 ? options.deckIds.map(String) : null;
      let pool;
      if (deckIds) {
        const allCards = typeof db.getAllCards === 'function' ? await db.getAllCards() : [];
        const allDecks = typeof db.getAllDecks === 'function' ? await db.getAllDecks() : [];
        pool = this._resolveScopedCards({
          allCards,
          decks: allDecks,
          subjectId: subjectId || 'all',
          scopeMode: 'decks',
          selectedDeckIds: deckIds
        });
      } else if (deckId) {
        pool = await db.getCardsByDeck(deckId);
      } else if (subjectId) {
        pool = (typeof db.getAllCards === 'function')
          ? this._filterCardsBySubject(
              await db.getAllCards(),
              typeof db.getAllDecks === 'function' ? await db.getAllDecks() : [],
              subjectId
            )
          : await db.getCardsBySubject(subjectId);
      } else {
        pool = await db.getAllCards();
      }
      pool = Array.isArray(pool) ? pool : [];
      const targetCount = options.count === 'all'
        ? pool.length
        : Math.max(1, Math.min(pool.length, parseInt(options.count, 10) || 15));

      if (pool.length > 0) {
        const sprintQueryCount = deckIds ? Math.max(pool.length, targetCount) : targetCount;
        const rawSprint = typeof db.getSprintCards === 'function'
          ? await db.getSprintCards(sprintQueryCount, deckId, subjectId)
          : pool.slice(0, targetCount);
        const allowedIds = new Set(pool.map(c => c.id));
        const seenIds = new Set();
        cards = [];
        for (const c of (rawSprint || [])) {
          if (c && allowedIds.has(c.id) && !seenIds.has(c.id)) {
            cards.push(c);
            seenIds.add(c.id);
            if (cards.length >= targetCount) break;
          }
        }
        if (cards.length < targetCount) {
          for (const c of pool) {
            if (!seenIds.has(c.id)) {
              cards.push(c);
              seenIds.add(c.id);
              if (cards.length >= targetCount) break;
            }
          }
        }
      }
      title = `7. Ôn Nước Rút (${cards.length} câu chủ đề yếu nhất)`;
    } else if (mode === 'flashcard') {
      cards = deckId ? await db.getCardsByDeck(deckId) : (options.subjectId ? await db.getCardsBySubject(options.subjectId) : await db.getAllCards());
      title = 'Thẻ Ghi Nhớ Flashcard';
    }

    if (!cards || cards.length === 0) {
      this.showToast('Không tìm thấy câu hỏi phù hợp để bắt đầu!', 'warning');
      return;
    }

    if (!skipShuffle && mode !== 'mistakes' && mode !== 'sprint' && mode !== 'blind') {
      this._shuffleArray(cards);
    }

    const isCram = options.cramMode !== undefined ? Boolean(options.cramMode) : Boolean(this.cramModeEnabled);
    this._hideNothingDueState();

    this.activeSession = {
      sessionId: this._createSessionId?.('sess') || `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      mode: mode,
      deckId: deckId,
      subjectId: options.subjectId || 'all',
      title: title,
      cards: cards,
      currentIndex: 0,
      score: 0,
      correctCount: 0,
      incorrectCount: 0,
      blindMode: blindMode,
      blindRevealed: false,
      srsIsolated: Boolean(options.srsIsolated || isCram),
      userAnswers: {},
      answeredList: [],
      _undoStack: [],
      lastActionSnapshot: null,
      startTime: Date.now()
    };
    this._initCramSessionMeta(this.activeSession, isCram);
    this._syncStudyUndoButtonUI(this.activeSession);

    this.navigateTo('study');
    return this.activeSession;
  },

  renderActiveStudyCard() {
    this._hideNothingDueState();
    const session = this.activeSession;
    if (!session || session.currentIndex >= session.cards.length) {
      this.completeSession();
      return;
    }

    const card = session.cards[session.currentIndex];
    const total = session.cards.length;
    const current = session.currentIndex + 1;

    if (!session.userAnswers?.[session.currentIndex]) {
      session.blindRevealed = false;
    }

    this.clearPerQuestionTimer();
    if (typeof this.stopSpeech === 'function') this.stopSpeech();
    this.updateStudyCardActionsUI(card);
    this._syncStudyUndoButtonUI(session);
    this.startPerQuestionTimer();

    const titleEl = document.getElementById('study-session-title');
    if (titleEl) titleEl.textContent = session.title;

    if (typeof this._syncCramBadgeUI === 'function') {
      this._syncCramBadgeUI(session);
    }

    const counterEl = document.getElementById('study-counter');
    if (counterEl) counterEl.textContent = `${current} / ${total}`;

    const canGoPrev = session.currentIndex > 0;
    session.maxReachedIndex = Math.max(session.maxReachedIndex || 0, session.currentIndex);

    ['btn-quiz-card-prev', 'btn-quiz-prev', 'btn-flashcard-prev'].forEach(btnId => {
      const el = document.getElementById(btnId);
      if (el) {
        if (canGoPrev) {
          el.style.setProperty('display', 'inline-flex', 'important');
          el.style.pointerEvents = 'auto';
          el.disabled = false;
        } else {
          el.style.setProperty('display', 'none', 'important');
        }
      }
    });

    const fcNextBtn = document.getElementById('btn-flashcard-next');
    if (fcNextBtn) {
      const canGoForward = session.currentIndex < (session.cards.length - 1);
      if (canGoForward) {
        fcNextBtn.style.setProperty('display', 'inline-flex', 'important');
        fcNextBtn.style.pointerEvents = 'auto';
      } else {
        fcNextBtn.style.setProperty('display', 'none', 'important');
      }
    }

    if (session.mode !== 'flashcard') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      const mainEl = document.querySelector('.app-main');
      if (mainEl) mainEl.scrollTop = 0;
    }

    const progressFill = document.getElementById('study-progress-fill');
    const ratio = total > 0 ? Math.max(0, Math.min(1, current / total)) : 0;
    const pctStr = `${(ratio * 100).toFixed(2)}%`;
    if (progressFill) {
      progressFill.style.setProperty('--study-progress-pct', pctStr);
      progressFill.style.setProperty('width', pctStr, 'important');
      progressFill.style.removeProperty('transform');
    }
    this.preloadNextCardMath(session);

    const blindBtn = document.getElementById('btn-toggle-blind');
    const blindLabel = document.getElementById('blind-status-label');
    if (blindBtn) {
      if (session.mode === 'flashcard') {
        blindBtn.style.display = 'none';
      } else {
        blindBtn.style.display = 'inline-flex';
        blindBtn.classList.toggle('active', session.blindMode);
        if (blindLabel) blindLabel.textContent = session.blindMode ? 'Bật' : 'Tắt';
      }
    }

    document.body.classList.toggle('flashcard-active', session.mode === 'flashcard');
    const quizArea = document.getElementById('study-quiz-area');
    const flashcardArea = document.getElementById('study-flashcard-area');
    const optionsContainer = document.getElementById('quiz-options-container');

    if (session.mode === 'flashcard') {
      if (quizArea) {
        quizArea.classList.add('hidden-mode');
        quizArea.style.setProperty('display', 'none', 'important');
      }
      if (optionsContainer) {
        optionsContainer.innerHTML = '';
      }
      if (flashcardArea) {
        flashcardArea.classList.remove('hidden-mode');
        flashcardArea.style.setProperty('display', 'flex', 'important');
      }
      this._renderFlashcardContent(card);
    } else {
      if (flashcardArea) {
        flashcardArea.classList.add('hidden-mode');
        flashcardArea.style.setProperty('display', 'none', 'important');
      }
      if (quizArea) {
        quizArea.classList.remove('hidden-mode');
        quizArea.style.setProperty('display', 'block', 'important');
      }
      this._renderQuizContent(card);
    }
  },

  completeSession() {
    if (this._isCompletingSession) return;
    this._isCompletingSession = true;

    this.clearPerQuestionTimer();
    if (typeof this.stopSpeech === 'function') this.stopSpeech();
    const session = this.activeSession;
    this.clearActiveSessionState(session?.sessionId || null);
    document.body.classList.remove('flashcard-active');
    if (!session) {
      this._isCompletingSession = false;
      return;
    }

    const isCram = Boolean(session.cramMode);
    const hasSrsRetry = !isCram && session.mode === 'srs' && Object.keys(session.srsRetryCounts || {}).length > 0 && Array.isArray(session.srsUniqueIds) && session.srsUniqueIds.length > 0;
    const hasFirstTryResults = Boolean(session.firstTryResults && typeof session.firstTryResults === 'object' && Object.keys(session.firstTryResults).length > 0);
    const hasRequeue = isCram || hasSrsRetry || (!isCram && session.mode !== 'flashcard' && Object.keys(session.quizOverrideRetryCounts || {}).length > 0);
    const useFirstTry = isCram || hasSrsRetry || (hasFirstTryResults && hasRequeue);
    const rawUniqueIds = useFirstTry
      ? (isCram && session.cramUniqueIds?.length ? session.cramUniqueIds
        : (session.mode === 'srs' && session.srsUniqueIds?.length ? session.srsUniqueIds
          : (session.cards || []).map(c => c?.id).filter(id => id !== undefined && id !== null)))
      : [];
    const uniqueIds = useFirstTry ? Array.from(new Set(rawUniqueIds.map(id => String(id)))) : [];
    const total = useFirstTry ? (uniqueIds.length || session.cards.length) : session.cards.length;
    const masteredIds = isCram ? session.cramMasteredIds : session.srsMasteredIds;
    const masteredCount = Array.isArray(masteredIds) ? masteredIds.length : Math.min(total, session.correctCount || 0);
    let correct = session.correctCount;
    if (useFirstTry) {
      if (hasFirstTryResults) {
        correct = uniqueIds.reduce((acc, idKey) => acc + (session.firstTryResults[idKey] === true ? 1 : 0), 0);
      } else if (hasSrsRetry || isCram) {
        const retryCounts = (isCram ? session.cramRetryCounts : session.srsRetryCounts) || {};
        const masteredSet = new Set(Array.isArray(masteredIds) ? masteredIds.map(id => String(id)) : []);
        correct = uniqueIds.reduce((acc, idKey) => acc + (masteredSet.has(idKey) && !(retryCounts[idKey] > 0) ? 1 : 0), 0);
      }
    }
    const pct = total > 0 ? Math.min(100, Math.round((correct / total) * 100)) : 0;

    sounds.playFanfare();

    const modal = this.ensureModalMounted?.('modal-session-complete') || document.getElementById('modal-session-complete');
    const ratioEl = document.getElementById('complete-correct-ratio');
    const msgEl = document.getElementById('complete-message');
    const resultFill = document.getElementById('result-battery-fill');
    const resultPct = document.getElementById('result-battery-pct');
    const resultBadge = document.getElementById('result-battery-badge');
    const resultContainer = document.getElementById('result-battery-container');
    const segContainer = document.getElementById('result-battery-segments');
    const segments = segContainer ? segContainer.querySelectorAll('.pixel-battery-segment') : [];
    const modalBox = modal ? modal.querySelector('.modal-box') : null;

    this._batteryAnimToken++;
    if (this._batteryCountTimer) { clearInterval(this._batteryCountTimer); this._batteryCountTimer = null; }
    if (this._batterySegTimer) { clearInterval(this._batterySegTimer); this._batterySegTimer = null; }

    segments.forEach(s => s.classList.remove('active', 'high', 'next-charging', 'unstable-pulse', 'reverse-wave'));
    if (resultContainer) resultContainer.classList.remove('charged', 'overcharged');
    if (modalBox) modalBox.classList.remove('overcharged-pulse');
    if (resultFill) { resultFill.style.width = '0%'; resultFill.style.height = '0%'; }
    if (resultPct) resultPct.textContent = '0%';
    if (resultBadge) resultBadge.style.display = 'none';
    if (ratioEl) {
      ratioEl.textContent = (isCram || hasSrsRetry)
        ? `${correct} / ${total} đúng lần đầu (đã thuộc ${masteredCount}/${total})`
        : `${correct} / ${total} câu đúng`;
    }

    let message = 'Bạn đã hoàn thành phiên ôn tập xuất sắc!';
    if (pct < 60) message = 'Hãy tiếp tục kiên trì! Ôn lại các câu sai để ghi nhớ sâu hơn nhé.';
    else if (pct === 100) message = 'Hoàn hảo 100%! Trí nhớ của bạn đang hoạt động tuyệt vời!';
    if (msgEl) msgEl.textContent = message;

    if (typeof this.hideExamReviewSection === 'function') this.hideExamReviewSection();
    if (session.mode === 'exam' && typeof this.syncExamCompleteActions === 'function') this.syncExamCompleteActions(session);
    this.syncSessionCompleteAIExportAction?.(session);

    document.body.classList.add('modal-open');
    if (modal) modal.classList.add('show');

    if ((!session._historyRecorded || session._historyNeedsUpsert) && typeof db !== 'undefined' && typeof db?.recordStudySession === 'function') {
      try {
        const isFc = session.mode === 'flashcard';
        const fcRatings = isFc ? Object.values(session.flashcardHistory || {}) : [];
        const fcTotal = fcRatings.length || ((session.correctCount || 0) + (session.incorrectCount || 0));
        const hasQuiz = !isFc && (
          Object.keys(session.userAnswers || {}).length > 0 ||
          (Array.isArray(session.answeredList) && session.answeredList.length > 0) ||
          ((session.correctCount || 0) + (session.incorrectCount || 0)) > 0 ||
          (Array.isArray(session.cramMasteredIds) && session.cramMasteredIds.length > 0) ||
          hasFirstTryResults
        );
        const recTotal = isFc ? fcTotal : (hasQuiz ? total : 0);
        if (recTotal >= 1) {
          const sid = this._ensureSessionId?.(session) || session.sessionId || null;
          const historyId = session._historyEntryId || sid || `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          session._historyEntryId = historyId;
          if (!session._historyEntryTs) session._historyEntryTs = Date.now();
          session._historyRecorded = true;
          session._historyNeedsUpsert = false;
          const recCorrect = isFc
            ? (fcRatings.length ? fcRatings.filter(r => Number(r) >= 3).length : Math.min(fcTotal, session.correctCount || 0))
            : Math.min(recTotal, Math.max(0, correct));
          const validModes = new Set(['srs', 'cram', 'sprint', 'topic', 'mistakes', 'flashcard', 'exam', 'bank']);
          const recMode = isCram ? 'cram' : (session.source === 'bank' ? 'bank' : (validModes.has(session.mode) ? session.mode : 'srs'));
          const durSec = Number.isFinite(session.startTime) ? Math.max(0, Math.round((Date.now() - session.startTime) / 1000)) : 0;
          Promise.resolve(db.recordStudySession({
            id: historyId,
            ts: session._historyEntryTs, mode: recMode, deckId: session.deckId || null,
            deckName: session.deckId ? (session.deckName || '') : (session.title || ''),
            subjectId: (session.subjectId && session.subjectId !== 'all') ? session.subjectId : null,
            correct: recCorrect, total: recTotal, durationSec: durSec
          })).then(() => this.markDbDirty?.()).catch(err => console.warn('[Study] Could not record session history:', err));
        }
      } catch (err) {
        console.warn('[Study] Session history recording failed:', err);
      }
    }

    this.animateCompletionBattery(correct, total, pct);
  },

  async animateCompletionBattery(correct, total, pct) {
    const animId = ++this._batteryAnimToken;
    const isCancelled = () => animId !== this._batteryAnimToken;

    const resultContainer = document.getElementById('result-battery-container');
    const segContainer = document.getElementById('result-battery-segments');
    const segments = segContainer ? segContainer.querySelectorAll('.pixel-battery-segment') : [];
    const resultPct = document.getElementById('result-battery-pct');
    const resultFill = document.getElementById('result-battery-fill');
    const resultBadge = document.getElementById('result-battery-badge');
    const modalBox = document.querySelector('#modal-session-complete .modal-box');

    const targetSegments = Math.round((pct / 100) * 10);

    await new Promise(r => setTimeout(r, 120));
    if (isCancelled()) return;

    if (resultPct) {
      let current = 0;
      const step = Math.max(1, Math.floor(pct / 18));
      this._batteryCountTimer = setInterval(() => {
        if (isCancelled()) {
          clearInterval(this._batteryCountTimer);
          this._batteryCountTimer = null;
          return;
        }
        current = Math.min(pct, current + step);
        resultPct.textContent = `${current}%`;
        if (current >= pct) {
          clearInterval(this._batteryCountTimer);
          this._batteryCountTimer = null;
        }
      }, 32);
    }
    if (resultFill) {
      resultFill.style.width = `${pct}%`;
    }

    for (let i = 0; i < targetSegments; i++) {
      if (isCancelled()) return;
      if (segments[i]) {
        segments[i].classList.add('active');
        if (i >= 7) segments[i].classList.add('high');
      }
      await new Promise(r => setTimeout(r, 65));
    }
    if (isCancelled()) return;

    if (resultPct) resultPct.textContent = `${pct}%`;

    if (pct < 100) {
      if (segments[targetSegments]) {
        segments[targetSegments].classList.add('next-charging');
      }
      return;
    }

    await new Promise(r => setTimeout(r, 90));
    if (isCancelled()) return;

    if (resultContainer) {
      resultContainer.classList.add('charged');
    }

    for (let i = segments.length - 1; i >= 0; i--) {
      if (isCancelled()) return;
      if (segments[i]) {
        segments[i].classList.add('reverse-wave');
      }
      await new Promise(r => setTimeout(r, 45));
      if (segments[i]) {
        segments[i].classList.remove('reverse-wave');
      }
    }
    if (isCancelled()) return;

    await new Promise(r => setTimeout(r, 60));
    if (isCancelled()) return;

    if (resultContainer) {
      resultContainer.classList.add('overcharged');
    }
    if (modalBox) {
      modalBox.classList.add('overcharged-pulse');
    }
    if (resultBadge) {
      resultBadge.textContent = 'OVERCHARGED 100%';
      resultBadge.style.display = 'inline-block';
    }

    sounds.playBatteryCharged();
  },

  toggleGlobalCramMode(enabled) {
    const nextVal = Boolean(enabled);
    this.cramModeEnabled = nextVal;
    ['study-cram-mode-toggle', 'sprint-cram-mode-toggle', 'blind-cram-mode-toggle', 'topic-cram-mode-toggle'].forEach((id) => {
      const el = typeof document !== 'undefined' ? document.getElementById(id) : null;
      if (el) el.checked = nextVal;
    });
  },

  _initCramSessionMeta(session, cramMode) {
    if (!session) return;
    const isCram = Boolean(cramMode);
    session.cramMode = isCram;
    if (isCram) {
      session.cramUniqueIds = Array.from(new Set((session.cards || []).map(c => c.id)));
      session.cramMasteredIds = [];
      session.cramRetryCounts = {};
      session.maxCramRetries = 5;
    }
  },

  _syncCramBadgeUI(session) {
    if (typeof document === 'undefined') return;
    const badge = document.getElementById('study-cram-badge');
    if (!badge) return;
    const isCram = Boolean(session && session.cramMode);
    badge.hidden = !isCram;
    if (isCram) {
      const textEl = document.getElementById('study-cram-badge-text');
      const totalUnique = Array.isArray(session.cramUniqueIds) && session.cramUniqueIds.length > 0
        ? session.cramUniqueIds.length
        : (session.cards || []).length;
      const mastered = Array.isArray(session.cramMasteredIds) ? session.cramMasteredIds.length : 0;
      if (textEl) textEl.textContent = `Ôn thi gấp • ${mastered}/${totalUnique}`;
    }
  },

  // --- SECTION 5: CARD ACTIONS & FOCUS MODE ---
  updateStudyCardActionsUI(card) {
    if (!card) return;
    const isBookmarked = Boolean(
      (typeof card.bookmarked === 'boolean' ? card.bookmarked : false) ||
      (typeof card.isBookmarked === 'boolean' ? card.isBookmarked : false) ||
      (typeof card.bookmarked === 'object' && card.bookmarked !== null ? (card.bookmarked.isBookmarked ?? card.bookmarked.bookmarked ?? false) : false)
    );
    const isFlagged = Boolean(
      (typeof card.flagged === 'boolean' ? card.flagged : false) ||
      (typeof card.isFlagged === 'boolean' ? card.isFlagged : false) ||
      (typeof card.flagged === 'object' && card.flagged !== null ? (card.flagged.isFlagged ?? card.flagged.flagged ?? false) : false)
    );

    const bookmarkBtns = [
      document.getElementById('btn-card-bookmark'),
      document.getElementById('btn-flashcard-bookmark')
    ].filter(Boolean);

    bookmarkBtns.forEach(btn => {
      btn.classList.toggle('active-bookmark', isBookmarked);
      btn.title = isBookmarked ? 'Bỏ lưu câu hỏi' : 'Lưu câu hỏi quan trọng';
      btn.innerHTML = isBookmarked ? this.getMonoSvg('star', 'mono-icon') : '<svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>';
    });

    const flagBtns = [
      document.getElementById('btn-card-flag'),
      document.getElementById('btn-flashcard-flag')
    ].filter(Boolean);

    flagBtns.forEach(btn => {
      btn.classList.toggle('active-flag', isFlagged);
      btn.title = isFlagged ? 'Bỏ cờ diễn đạt chưa rõ' : 'Đánh dấu diễn đạt chưa rõ';
      btn.innerHTML = this.getMonoSvg('flag', 'mono-icon');
    });
  },

  async toggleCurrentCardBookmark() {
    if (!this.activeSession) return;
    const card = this.activeSession.cards[this.activeSession.currentIndex];
    if (!card) return;
    const updated = await db.toggleBookmark(card.id);
    const nextState = Boolean(updated?.isBookmarked ?? updated?.bookmarked ?? false);
    card.bookmarked = nextState;
    card.isBookmarked = nextState;
    this.updateStudyCardActionsUI(card);
    this.showToast(nextState ? 'Đã lưu câu hỏi vào danh sách' : 'Đã bỏ lưu câu hỏi', 'info');
  },

  async toggleCurrentCardFlag() {
    if (!this.activeSession) return;
    const card = this.activeSession.cards[this.activeSession.currentIndex];
    if (!card) return;
    const updated = await db.toggleFlag(card.id);
    const nextState = Boolean(updated?.isFlagged ?? updated?.flagged ?? false);
    card.flagged = nextState;
    card.isFlagged = nextState;
    this.updateStudyCardActionsUI(card);
    this.showToast(nextState ? 'Đã gắn cờ "Diễn đạt chưa rõ"' : 'Đã bỏ gắn cờ', 'info');
  },

  _removeCurrentCardFromSession(cardId, { keepSnapshot = null, sessionId = null, cardIndex = null } = {}) {
    const session = this.activeSession;
    if (!session || !Array.isArray(session.cards)) return false;
    if (sessionId && session.sessionId && session.sessionId !== sessionId) return false;
    if (Number.isInteger(cardIndex) && session.cards[cardIndex]?.id !== cardId) {
      return false;
    }
    const curIdx = Number.isInteger(cardIndex) ? cardIndex : (session.currentIndex || 0);
    if (!session.cards[curIdx] || session.cards[curIdx].id !== cardId) return false;
    const shiftDown = (obj, at) => {
      if (!obj || typeof obj !== 'object') return obj;
      const next = {};
      for (const k of Object.keys(obj)) {
        const n = parseInt(k, 10);
        if (!Number.isNaN(n) && n !== at) next[n > at ? n - 1 : n] = obj[k];
      }
      return next;
    };
    for (let idx = session.cards.length - 1; idx >= curIdx; idx--) {
      if (idx === curIdx || session.cards[idx]?.id === cardId) {
        session.cards.splice(idx, 1);
        if (session.userAnswers) session.userAnswers = shiftDown(session.userAnswers, idx);
        if (session.cardShuffledOptions) session.cardShuffledOptions = shiftDown(session.cardShuffledOptions, idx);
        if (session.flashcardHistory) session.flashcardHistory = shiftDown(session.flashcardHistory, idx);
      }
    }
    if (Array.isArray(session._undoStack)) {
      session._undoStack = session._undoStack.filter((s) => s && (s === keepSnapshot || s.cardId !== cardId));
      session.lastActionSnapshot = session._undoStack.at(-1) || null;
    } else if (session.lastActionSnapshot?.cardId === cardId && session.lastActionSnapshot !== keepSnapshot) {
      session.lastActionSnapshot = null;
    }
    this._isSwitchingFlashcard = false;
    if (typeof document !== 'undefined') document.getElementById('active-flashcard')?.classList?.remove('flipped');
    this._syncStudyUndoButtonUI?.(session);
    this.saveActiveSessionState?.();
    this.markDbDirty?.();
    if (!session.cards.length || session.currentIndex >= session.cards.length) this.completeSession?.();
    else this.renderActiveStudyCard?.();
    return true;
  },

  async buryCurrentCard() {
    const session = this.activeSession, capturedIdx = session?.currentIndex, card = session?.cards?.[capturedIdx];
    if (!card) return false;
    const capturedSessionId = this._ensureSessionId?.(session) || session.sessionId || null;
    const persistPromise = Promise.resolve(db.buryCard(card.id)).then((buriedUntil) => { card.srs = { ...(card.srs || {}), buriedUntil }; });
    const snapshot = this._createCardRemovalUndoSnapshot?.(session, card, 'bury', persistPromise) || null;
    await persistPromise;
    if (this.activeSession !== session || (capturedSessionId && session.sessionId !== capturedSessionId)) return false;
    if (!this._removeCurrentCardFromSession(card.id, { keepSnapshot: snapshot, sessionId: capturedSessionId, cardIndex: capturedIdx })) return false;
    this.showToast?.('Đã gác thẻ sang ngày mai', 'info');
    return true;
  },

  async suspendCurrentCard() {
    const session = this.activeSession, capturedIdx = session?.currentIndex, card = session?.cards?.[capturedIdx];
    if (!card) return false;
    const capturedSessionId = this._ensureSessionId?.(session) || session.sessionId || null;
    const persistPromise = (card.srs?.suspended ? Promise.resolve(true) : Promise.resolve(db.toggleSuspend(card.id))).then(() => { card.srs = { ...(card.srs || {}), suspended: true }; });
    const snapshot = this._createCardRemovalUndoSnapshot?.(session, card, 'suspend', persistPromise) || null;
    await persistPromise;
    if (this.activeSession !== session || (capturedSessionId && session.sessionId !== capturedSessionId)) return false;
    if (!this._removeCurrentCardFromSession(card.id, { keepSnapshot: snapshot, sessionId: capturedSessionId, cardIndex: capturedIdx })) return false;
    this.showToast?.('Đã tạm ẩn thẻ khỏi lịch ôn', 'info');
    return true;
  },

  toggleFocusMode() {
    document.body.classList.toggle('focus-mode-active');
    const isFocus = document.body.classList.contains('focus-mode-active');
    const btn = document.getElementById('btn-card-focus');
    if (btn) btn.classList.toggle('active', isFocus);
    this.showToast(isFocus ? 'Đã bật Chế độ tập trung (ESC để thoát)' : 'Đã thoát Chế độ tập trung', 'info');
  },

  // --- PER-QUESTION COUNTDOWN TIMER ---
  async startPerQuestionTimer() {
    this.clearPerQuestionTimer();
    const token = this._perQTimerToken;

    const enabled = await db.getMeta('perQTimerEnabled', false);
    if (token !== this._perQTimerToken || !enabled) return;

    const rawSeconds = await db.getMeta('perQSeconds', 30);
    if (token !== this._perQTimerToken) return;
    const seconds = Math.max(1, Number(rawSeconds) || 30);

    const track = document.getElementById('per-q-timer-wrap');
    const bar = document.getElementById('per-q-timer-bar');
    if (!track || !bar) return;

    if (this._perQTimerRafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._perQTimerRafId);
      this._perQTimerRafId = null;
    }
    if (this.perQuestionTimerTimeout) {
      clearTimeout(this.perQuestionTimerTimeout);
      this.perQuestionTimerTimeout = null;
    }

    track.style.display = 'block';
    bar.style.transition = 'none';
    bar.style.width = '100%';
    bar.style.transformOrigin = '0% 50%';
    bar.style.transform = 'scaleX(1)';

    const startAnim = () => {
      if (token !== this._perQTimerToken) return;
      this._perQTimerRafId = null;
      bar.style.transition = `transform ${seconds}s linear`;
      bar.style.transform = 'scaleX(0)';
    };

    if (typeof requestAnimationFrame === 'function') {
      this._perQTimerRafId = requestAnimationFrame(() => {
        if (token !== this._perQTimerToken) return;
        this._perQTimerRafId = requestAnimationFrame(startAnim);
      });
    } else {
      startAnim();
    }

    this.perQuestionTimerTimeout = setTimeout(() => {
      if (token !== this._perQTimerToken) return;
      this.perQuestionTimerTimeout = null;
      if (typeof sounds !== 'undefined' && typeof sounds.playIncorrect === 'function') {
        sounds.playIncorrect();
      }
      this.showToast('Hết thời gian suy nghĩ cho câu hỏi này!', 'warning');
    }, seconds * 1000);
  },

  clearPerQuestionTimer() {
    this._perQTimerToken = (this._perQTimerToken || 0) + 1;
    if (this._perQTimerRafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._perQTimerRafId);
      this._perQTimerRafId = null;
    }
    if (this.perQuestionTimerTimeout) {
      clearTimeout(this.perQuestionTimerTimeout);
      this.perQuestionTimerTimeout = null;
    }
    const track = document.getElementById('per-q-timer-wrap');
    const bar = document.getElementById('per-q-timer-bar');
    if (track) track.style.display = 'none';
    if (bar) {
      bar.style.transition = 'none';
      bar.style.transform = 'scaleX(1)';
    }
  },

  // --- SESSION AUTO-SAVE & RESTORE ---
  saveActiveSessionState(immediate = false) {
    if (!this.activeSession) return;
    if (this._saveSessionTimer) {
      clearTimeout(this._saveSessionTimer);
      this._saveSessionTimer = null;
    }
    const doSave = () => {
      if (!this.activeSession) return;
      const s = this.activeSession;
      const sessionId = this._ensureSessionId?.(s) || s.sessionId || null;
      const state = {
        sessionId,
        mode: s.mode, deckId: s.deckId, subjectId: s.subjectId || null, title: s.title,
        cardIds: s.cards.map(c => c.id), currentIndex: s.currentIndex,
        score: s.score || 0, correctCount: s.correctCount || 0, incorrectCount: s.incorrectCount || 0,
        blindMode: s.blindMode, cramMode: Boolean(s.cramMode), srsIsolated: Boolean(s.srsIsolated),
        cramUniqueIds: Array.isArray(s.cramUniqueIds) ? s.cramUniqueIds : null,
        cramMasteredIds: Array.isArray(s.cramMasteredIds) ? s.cramMasteredIds : null,
        cramRetryCounts: s.cramRetryCounts || null,
        srsUniqueIds: Array.isArray(s.srsUniqueIds) ? s.srsUniqueIds : null,
        srsMasteredIds: Array.isArray(s.srsMasteredIds) ? s.srsMasteredIds : null,
        srsRetryCounts: s.srsRetryCounts || null,
        firstTryResults: (s.firstTryResults && typeof s.firstTryResults === 'object') ? { ...s.firstTryResults } : null,
        flashcardHistory: (s.flashcardHistory && typeof s.flashcardHistory === 'object') ? { ...s.flashcardHistory } : null,
        cardShuffledOptions: s.cardShuffledOptions || null,
        userAnswers: s.userAnswers || {}, startTime: s.startTime || Date.now(), savedAt: Date.now()
      };
      if (s.mode === 'exam') {
        state.startTime = s.startTime ?? Date.now();
        state.deadlineAt = Number.isFinite(s.deadlineAt) ? s.deadlineAt : null;
        state.displayMode = s.displayMode || 'single';
        state.examLayout = s.examLayout || s.displayMode || 'single';
        state.timerEnabled = Boolean(s.timerEnabled);
        state.timeLimitMinutes = s.timeLimitMinutes ?? null;
        state.timerRemaining = s.timeRemainingSec ?? null;
        state.flaggedIndices = s.flaggedIndices ? Array.from(s.flaggedIndices) : [];
      }
      if (typeof db !== 'undefined' && db && typeof db.setMeta === 'function') {
        return db.setMeta('activeSessionBackup', state);
      }
    };

    if (immediate) return doSave();
    this._saveSessionTimer = setTimeout(doSave, 150);
  },

  clearActiveSessionState(expectedSessionId = null) {
    if (this._saveSessionTimer) { clearTimeout(this._saveSessionTimer); this._saveSessionTimer = null; }
    const hide = () => { if (typeof document !== 'undefined') { const b = document.getElementById('session-restore-banner'); if (b) b.style.display = 'none'; } };
    if (typeof db === 'undefined' || !db || typeof db.setMeta !== 'function') { hide(); return; }
    if (expectedSessionId && typeof db.updateMeta === 'function') {
      return Promise.resolve(db.updateMeta('activeSessionBackup', (cur) => (cur?.sessionId && cur.sessionId !== expectedSessionId) ? cur : null)).then(hide);
    }
    if (expectedSessionId && typeof db.getMeta === 'function') {
      return Promise.resolve(db.getMeta('activeSessionBackup', null)).then((cur) => {
        if (cur?.sessionId && cur.sessionId !== expectedSessionId) return false;
        return Promise.resolve(db.setMeta('activeSessionBackup', null)).then(() => { hide(); return true; });
      });
    }
    hide();
    return db.setMeta('activeSessionBackup', null);
  },

  async resumeSavedSession() {
    let backup = await db.getMeta('activeSessionBackup', null);
    if (!backup || !backup.cardIds || backup.cardIds.length === 0) { this.clearActiveSessionState(); return; }
    const resolved = typeof this._remapBackupForSurvivingCards === 'function'
      ? await this._remapBackupForSurvivingCards(backup)
      : { cards: (await Promise.all(backup.cardIds.map(id => db.getCard(id)))).filter(Boolean), remappedBackup: backup };
    const { cards, remappedBackup } = resolved;
    if (cards.length === 0) {
      this.clearActiveSessionState(backup.sessionId || null);
      this.showToast('Không tìm thấy dữ liệu câu hỏi của phiên học cũ.', 'warning');
      return;
    }
    backup = remappedBackup;
    const sessionPrefix = backup.mode === 'exam' ? 'exam' : 'sess';
    const restoredSessionId = backup.sessionId || this._createSessionId?.(sessionPrefix) || `${sessionPrefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    if (backup.mode === 'exam') {
      const layout = backup.examLayout || backup.displayMode || 'single';
      const timerEnabled = Boolean(backup.timerEnabled);
      const timeLimitMinutes = backup.timeLimitMinutes || 10;
      const nowMs = Date.now();
      const restoredDeadlineAt = timerEnabled
        ? (Number.isFinite(backup.deadlineAt) ? backup.deadlineAt : nowMs + (Number.isFinite(backup.timerRemaining) ? Math.max(0, Math.floor(backup.timerRemaining)) : timeLimitMinutes * 60) * 1000)
        : null;
      const restoredTimer = timerEnabled ? Math.max(0, Math.ceil((restoredDeadlineAt - nowMs) / 1000)) : null;

      this.activeSession = {
        sessionId: restoredSessionId, mode: 'exam', title: backup.title || `Bài thi thử (${cards.length} câu)`,
        subjectId: backup.subjectId || 'all', deckId: backup.deckId || null, startTime: backup.startTime || nowMs,
        deadlineAt: restoredDeadlineAt, displayMode: layout, examLayout: layout, cards,
        currentIndex: Math.min(backup.currentIndex || 0, cards.length - 1),
        correctCount: backup.correctCount || 0, incorrectCount: backup.incorrectCount || 0,
        timeLimitMinutes, timerEnabled, timeRemainingSec: restoredTimer,
        userAnswers: backup.userAnswers || {}, cardShuffledOptions: backup.cardShuffledOptions || {},
        flaggedIndices: new Set(Array.isArray(backup.flaggedIndices) ? backup.flaggedIndices : []),
        answeredList: [], submitted: false, _isSubmitting: false, _submitRetryState: null
      };

      const examListEl = document.getElementById('exam-all-questions-list');
      if (examListEl) examListEl.innerHTML = '';
      const banner = document.getElementById('session-restore-banner');
      if (banner) banner.style.display = 'none';
      this.navigateTo('exam');
      if (typeof this.initExamSession === 'function') this.initExamSession();
      this.showToast('Đã khôi phục bài thi trước đó!', 'success');
      return;
    }

    this.activeSession = {
      sessionId: restoredSessionId, mode: backup.mode || 'srs', deckId: backup.deckId, subjectId: backup.subjectId || 'all',
      title: backup.title || 'Phiên học khôi phục', cards, currentIndex: Math.min(backup.currentIndex || 0, cards.length - 1),
      score: backup.score || 0, correctCount: backup.correctCount || 0, incorrectCount: backup.incorrectCount || 0,
      blindMode: !!backup.blindMode, cramMode: !!backup.cramMode, srsIsolated: Boolean(backup.srsIsolated || backup.cramMode),
      cramUniqueIds: Array.isArray(backup.cramUniqueIds) ? backup.cramUniqueIds : cards.map(c => c.id),
      cramMasteredIds: Array.isArray(backup.cramMasteredIds) ? backup.cramMasteredIds : [],
      cramRetryCounts: backup.cramRetryCounts || {}, maxCramRetries: 5,
      srsUniqueIds: Array.isArray(backup.srsUniqueIds) ? backup.srsUniqueIds : null,
      srsMasteredIds: Array.isArray(backup.srsMasteredIds) ? backup.srsMasteredIds : null,
      srsRetryCounts: backup.srsRetryCounts || null,
      firstTryResults: (backup.firstTryResults && typeof backup.firstTryResults === 'object') ? { ...backup.firstTryResults } : null,
      flashcardHistory: (backup.flashcardHistory && typeof backup.flashcardHistory === 'object') ? { ...backup.flashcardHistory } : {},
      cardShuffledOptions: backup.cardShuffledOptions || {}, userAnswers: backup.userAnswers || {},
      answeredList: [], _undoStack: [], lastActionSnapshot: null, startTime: backup.startTime || Date.now()
    };

    const banner = document.getElementById('session-restore-banner');
    if (banner) banner.style.display = 'none';
    this.navigateTo('study');
    this.showToast('Đã khôi phục phiên học trước đó!', 'success');
  },

  dismissSavedSession() {
    this.clearActiveSessionState();
    this.showToast('Đã bỏ qua phiên học trước đó.', 'info');
  },

  normalizeDifficulty(diff) {
    if (!diff) return 'medium';
    if (typeof diff === 'object' && diff !== null) {
      diff = diff.name || diff.level || diff.value || diff.label || 'medium';
    }
    const s = String(diff).trim().toLowerCase();
    if (s === 'easy' || s === 'dễ' || s === 'de' || s === '1') return 'easy';
    if (s === 'hard' || s === 'khó' || s === 'kho' || s === '3') return 'hard';
    if (s === 'medium' || s === 'vừa' || s === 'vua' || s === 'trung bình' || s === 'normal' || s === '2') return 'medium';
    return 'medium';
  },

  shuffleArray(array) {
    if (!array || !Array.isArray(array)) return [];
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  },

  _shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  },

  _getSessionAIExportItems(session = this.activeSession) {
    if (!session) return [];
    if (session.mode === 'exam' && typeof this._getExamReviewExportItems === 'function') {
      return this._getExamReviewExportItems(session, 'all');
    }

    const items = [];
    if (session.mode === 'flashcard') {
      (session.cards || []).forEach((card, idx) => {
        if (!card) return;
        const rating = session.flashcardHistory?.[idx];
        const isMissed = rating !== undefined && rating < 3;
        const isFlagged = Boolean(card.flagged || card.isFlagged);
        if (isMissed || isFlagged) {
          items.push({ card, isCorrect: !isMissed, flagged: isFlagged, isAnswered: false });
        }
      });
      return items;
    }

    const answeredList = Array.isArray(session.answeredList) ? session.answeredList : [];
    const seenIds = new Set();
    answeredList.forEach((entry) => {
      const card = entry?.card;
      if (!card) return;
      const isFlagged = Boolean(entry.flagged || entry.isFlagged || card.flagged || card.isFlagged);
      const isWrong = entry.isCorrect === false;
      if (!isWrong && !isFlagged) return;

      if (card.id !== undefined && card.id !== null) seenIds.add(String(card.id));
      const shuffledOptions = entry.shuffledOptions ||
        (Number.isInteger(entry.index) ? session.cardShuffledOptions?.[entry.index] : null) ||
        null;
      let explanation = card.explanation || '';
      if (explanation && shuffledOptions && Number.isInteger(entry.index) && typeof this.getOptionLetterMap === 'function' && typeof this.remapExplanationLetters === 'function') {
        explanation = this.remapExplanationLetters(explanation, this.getOptionLetterMap(card, entry.index));
      }
      const isAns = entry.selectedIdx !== undefined || (Array.isArray(entry.selectedIndices) && entry.selectedIndices.length > 0) || (entry.userVal !== undefined && String(entry.userVal).trim() !== '') || (Array.isArray(entry.userVals) && entry.userVals.some(v => String(v ?? '').trim() !== ''));
      items.push({ card, selectedIdx: entry.selectedIdx, selectedIndices: entry.selectedIndices, userVal: entry.userVal, userVals: entry.userVals, isAnswered: isAns, isCorrect: Boolean(entry.isCorrect), flagged: isFlagged, shuffledOptions, explanation });
    });

    (session.cards || []).forEach((card, idx) => {
      if (!card) return;
      const ans = session.userAnswers?.[idx];
      const isWrong = Boolean(ans && ans.isCorrect === false);
      const isFlagged = Boolean(card.flagged || card.isFlagged);
      if (!isWrong && !isFlagged) return;
      if (card.id !== undefined && card.id !== null && seenIds.has(String(card.id)) && !isWrong) return;
      if (card.id !== undefined && card.id !== null) seenIds.add(String(card.id));

      const shuffledOptions = session.cardShuffledOptions?.[idx] || null;
      let explanation = card.explanation || '';
      if (explanation && shuffledOptions && typeof this.getOptionLetterMap === 'function' && typeof this.remapExplanationLetters === 'function') {
        explanation = this.remapExplanationLetters(explanation, this.getOptionLetterMap(card, idx));
      }
      items.push({ card, selectedIdx: Number.isInteger(ans?.selectedIdx) ? ans.selectedIdx : undefined, selectedIndices: Array.isArray(ans?.selectedIndices) ? ans.selectedIndices : undefined, userVal: ans?.userVal, userVals: Array.isArray(ans?.userVals) ? ans.userVals : undefined, isAnswered: Boolean(ans), isCorrect: ans ? Boolean(ans.isCorrect) : true, flagged: isFlagged, shuffledOptions, explanation });
    });

    return items;
  },

  syncSessionCompleteAIExportAction(session = this.activeSession) {
    const items = this._getSessionAIExportItems(session);
    const btn = typeof document !== 'undefined' ? document.getElementById('btn-session-export-ai') : null;
    if (btn) btn.hidden = items.length === 0;
    return items.length;
  },

  async exportSessionForAI() {
    const session = this.activeSession;
    const items = this._getSessionAIExportItems(session);
    return this.exportCardsForAIReview(items, {
      title: session?.title || '',
      mode: session?.mode || 'study'
    });
  }
};
