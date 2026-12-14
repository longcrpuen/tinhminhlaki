export const studyModule = {
  cramModeEnabled: false,
  _isCompletingSession: false,
  _batteryCountTimer: null,
  _batterySegTimer: null,
  _batteryAnimToken: 0,
  perQuestionTimerTimeout: null,
  _perQTimerRafId: null,
  _perQTimerToken: 0,
  _saveSessionTimer: null,
  _unseenBatchSizes: { free: '50', topic: '50', blind: '50' },

  _clonePlain(val) {
    if (val === undefined || val === null) return val;
    return JSON.parse(JSON.stringify(val));
  },

  isCardUnseen(card) {
    return Boolean(card && (!card.srs?.dueDate || card.srs.state === 'new' || (card.stats?.reviewsCount || 0) === 0));
  },

  _applyUnseenBatchFilter(cards, { unseenOnly = false, batchSize = 50 } = {}) {
    const list = Array.isArray(cards) ? cards.slice() : [];
    if (!unseenOnly) return { cards: list, emptyUnseen: false };
    const unseen = list.filter((c) => this.isCardUnseen(c));
    if (unseen.length === 0) return { cards: [], emptyUnseen: true };
    this._shuffleArray(unseen);
    if (batchSize !== 'all' && batchSize !== null && batchSize !== undefined && batchSize !== '') {
      const limit = parseInt(batchSize, 10);
      if (Number.isFinite(limit) && limit > 0) {
        return { cards: unseen.slice(0, limit), emptyUnseen: false };
      }
    }
    return { cards: unseen, emptyUnseen: false };
  },

  setUnseenBatchSize(scope, size) {
    const targetScope = ['free', 'topic', 'blind'].includes(scope) ? scope : 'free';
    const valStr = String(size || '50');
    const normalized = ['30', '50', '100', 'all'].includes(valStr) ? valStr : '50';
    this._unseenBatchSizes = this._unseenBatchSizes || { free: '50', topic: '50', blind: '50' };
    this._unseenBatchSizes[targetScope] = normalized;
    this.syncUnseenBatchControlsUI(targetScope);
    return normalized;
  },

  syncUnseenBatchControlsUI(scope) {
    if (typeof document === 'undefined') return;
    const scopes = scope ? [scope] : ['free', 'topic', 'blind'];
    for (const sc of scopes) {
      const currentSize = this._unseenBatchSizes?.[sc] || '50';
      if (typeof document.querySelectorAll === 'function') {
        document.querySelectorAll(`.unseen-batch-pill[data-scope="${sc}"]`).forEach((btn) => {
          const isMatch = String(btn.dataset?.val || '') === String(currentSize);
          btn.classList?.toggle('active', isMatch);
          if (typeof btn.setAttribute === 'function') {
            btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
          }
        });
      }
      const toggleEl = document.getElementById(`${sc}-unseen-only-toggle`);
      const groupEl = typeof document.querySelector === 'function'
        ? document.querySelector(`.unseen-batch-group[data-scope="${sc}"]`)
        : null;
      if (groupEl && toggleEl) {
        groupEl.classList?.toggle('is-unseen-active', Boolean(toggleEl.checked));
      }
      if (sc === 'free' && this._freeModalCache) {
        this._syncFreeAvailableCountUI?.();
      }
    }
  },

  _createStudyActionSnapshot(session, card) {
    return {
      index: session.currentIndex,
      cardId: card.id,
      prevSrs: this._clonePlain(card.srs),
      prevStats: this._clonePlain(card.stats),
      logId: null,
      wasNewCard: !session.cramMode && (!card.srs?.dueDate || card.srs.state === 'new'),
      subjectId: card.subjectId || (session?.subjectId && session.subjectId !== 'all' ? session.subjectId : null),
      mode: session.mode,
      prevCorrectCount: session.correctCount || 0,
      prevIncorrectCount: session.incorrectCount || 0,
      prevFlashcardRating: session.flashcardHistory?.[session.currentIndex],
      prevQuizAnswer: session.userAnswers?.[session.currentIndex] !== undefined
        ? this._clonePlain(session.userAnswers[session.currentIndex])
        : undefined,
      requeuedAt: null,
      requeuedRetryKey: null,
      prevAnsweredListLength: Array.isArray(session.answeredList) ? session.answeredList.length : 0,
      prevCramMasteredLen: Array.isArray(session.cramMasteredIds) ? session.cramMasteredIds.length : null,
      prevSrsMasteredLen: Array.isArray(session.srsMasteredIds) ? session.srsMasteredIds.length : null,
      overriddenRating: null,
      _pendingPersistence: null
    };
  },

  _syncStudyUndoButtonUI(session = this.activeSession) {
    if (typeof document === 'undefined') return;
    const hasSnapshot = Boolean(session && session.lastActionSnapshot);
    const seen = new Set();
    const btns = [];
    ['btn-quiz-undo', 'btn-flashcard-undo'].forEach((id) => {
      const el = document.getElementById(id);
      if (el && !seen.has(el)) {
        seen.add(el);
        btns.push(el);
      }
    });
    if (typeof document.querySelectorAll === 'function') {
      document.querySelectorAll('.btn-study-undo').forEach((el) => {
        if (el && !seen.has(el)) {
          seen.add(el);
          btns.push(el);
        }
      });
    }
    btns.forEach((btn) => {
      btn.hidden = !hasSnapshot;
      btn.disabled = !hasSnapshot;
    });
  },

  _syncQuizGuessOverrideUI(session = this.activeSession) {
    if (typeof document === 'undefined') return;
    const bar = document.getElementById('quiz-guess-override-bar');
    if (!bar) return;
    const card = session?.cards?.[session.currentIndex];
    const answered = session?.userAnswers?.[session.currentIndex];
    const snap = session?.lastActionSnapshot;
    const canShow = Boolean(
      session &&
      session.mode !== 'flashcard' &&
      !session.cramMode &&
      answered &&
      answered.isCorrect === true &&
      snap &&
      card &&
      snap.index === session.currentIndex &&
      snap.cardId === card.id
    );
    bar.hidden = !canShow;
    if (!canShow) return;

    const overridden = snap.overriddenRating;
    const btnHard = document.getElementById('btn-quiz-override-hard');
    const btnAgain = document.getElementById('btn-quiz-override-again');
    [
      { el: btnHard, rating: 2 },
      { el: btnAgain, rating: 1 }
    ].forEach(({ el, rating }) => {
      if (!el) return;
      const isChosen = overridden === rating;
      el.disabled = overridden !== null;
      el.classList?.toggle('active', isChosen);
      if (typeof el.setAttribute === 'function') {
        el.setAttribute('aria-pressed', isChosen ? 'true' : 'false');
      }
    });
  },

  async undoLastStudyAction() {
    const session = this.activeSession;
    const snap = session?.lastActionSnapshot;
    if (!session || !snap) return false;

    session.lastActionSnapshot = null;
    if (snap._pendingPersistence) {
      try {
        await snap._pendingPersistence;
      } catch (_) {}
    }

    let card = session.cards?.[snap.index];
    if (!card || card.id !== snap.cardId) {
      card = (session.cards || []).find((c) => c && c.id === snap.cardId) || null;
    }

    if (card) {
      if (snap.prevSrs === undefined) delete card.srs;
      else card.srs = this._clonePlain(snap.prevSrs);

      if (snap.prevStats === undefined) delete card.stats;
      else card.stats = this._clonePlain(snap.prevStats);

      if (typeof db !== 'undefined' && db && typeof db.saveCard === 'function') {
        await db.saveCard(card);
      }
    }

    if (snap.logId !== null && snap.logId !== undefined && typeof db !== 'undefined' && db && typeof db.deleteLog === 'function') {
      await db.deleteLog(snap.logId);
    }

    if (snap.wasNewCard && typeof this.decrementNewCardsStudiedToday === 'function') {
      this.decrementNewCardsStudiedToday(new Date(), snap.subjectId);
    }

    if (Number.isInteger(snap.requeuedAt) && Array.isArray(session.cards)) {
      const targetAt = snap.requeuedAt;
      if (session.cards[targetAt] && session.cards[targetAt].id === snap.cardId) {
        session.cards.splice(targetAt, 1);
        const shiftKeysDown = (obj) => {
          if (!obj || typeof obj !== 'object') return obj;
          const next = {};
          Object.keys(obj).forEach((k) => {
            const n = parseInt(k, 10);
            if (Number.isNaN(n) || n === targetAt) return;
            next[n > targetAt ? n - 1 : n] = obj[k];
          });
          return next;
        };
        if (session.userAnswers) session.userAnswers = shiftKeysDown(session.userAnswers);
        if (session.cardShuffledOptions) session.cardShuffledOptions = shiftKeysDown(session.cardShuffledOptions);
        if (session.flashcardHistory) session.flashcardHistory = shiftKeysDown(session.flashcardHistory);
      }
      if (snap.requeuedRetryKey && session[snap.requeuedRetryKey] && session[snap.requeuedRetryKey][snap.cardId]) {
        const nextRetry = Math.max(0, (session[snap.requeuedRetryKey][snap.cardId] || 0) - 1);
        if (nextRetry === 0) delete session[snap.requeuedRetryKey][snap.cardId];
        else session[snap.requeuedRetryKey][snap.cardId] = nextRetry;
      }
    }

    session.correctCount = snap.prevCorrectCount;
    session.incorrectCount = snap.prevIncorrectCount;

    if (snap.mode === 'flashcard') {
      session.flashcardHistory = session.flashcardHistory || {};
      if (snap.prevFlashcardRating === undefined) {
        delete session.flashcardHistory[snap.index];
      } else {
        session.flashcardHistory[snap.index] = snap.prevFlashcardRating;
      }
    } else {
      session.userAnswers = session.userAnswers || {};
      if (snap.prevQuizAnswer === undefined) {
        delete session.userAnswers[snap.index];
      } else {
        session.userAnswers[snap.index] = this._clonePlain(snap.prevQuizAnswer);
      }
    }

    if (Array.isArray(session.answeredList) && Number.isInteger(snap.prevAnsweredListLength)) {
      session.answeredList.length = Math.min(session.answeredList.length, snap.prevAnsweredListLength);
    }
    if (Array.isArray(session.cramMasteredIds) && Number.isInteger(snap.prevCramMasteredLen)) {
      session.cramMasteredIds.length = Math.min(session.cramMasteredIds.length, snap.prevCramMasteredLen);
    }
    if (Array.isArray(session.srsMasteredIds) && Number.isInteger(snap.prevSrsMasteredLen)) {
      session.srsMasteredIds.length = Math.min(session.srsMasteredIds.length, snap.prevSrsMasteredLen);
    }

    session.currentIndex = Math.max(0, Math.min(snap.index, Math.max(0, (session.cards?.length || 1) - 1)));
    this._isSwitchingFlashcard = false;
    this._isCompletingSession = false;

    if (typeof document !== 'undefined') {
      const completeModal = document.getElementById('modal-session-complete');
      if (completeModal && completeModal.classList?.contains('show')) {
        if (typeof this._closeModal === 'function') this._closeModal(completeModal);
        else {
          completeModal.classList.remove('show');
          document.body?.classList?.remove('modal-open');
        }
      }
    }

    this._syncStudyUndoButtonUI(session);
    this._syncQuizGuessOverrideUI(session);
    this.saveActiveSessionState?.();
    this.markDbDirty?.();
    this.renderActiveStudyCard?.();
    this.showToast?.('Đã hoàn tác câu vừa chấm', 'info');
    return true;
  },

  async overrideQuizAnswerRating(overrideRating) {
    const ratingNum = Number(overrideRating);
    if (ratingNum !== 1 && ratingNum !== 2) return false;
    const session = this.activeSession;
    const snap = session?.lastActionSnapshot;
    if (!session || session.mode === 'flashcard' || session.cramMode || !snap || snap.index !== session.currentIndex) {
      return false;
    }
    if (snap.overriddenRating !== null) return false;
    const card = session.cards?.[session.currentIndex];
    if (!card || card.id !== snap.cardId) return false;

    snap.overriddenRating = ratingNum;
    if (snap._pendingPersistence) {
      try {
        await snap._pendingPersistence;
      } catch (_) {}
    }

    const baseSrs = snap.prevSrs || { repetition: 0, interval: 0, easeFactor: 2.5, state: 'new' };
    card.srs = SRS.calculateNext(baseSrs, ratingNum);

    if (ratingNum === 1) {
      if (Array.isArray(session.srsMasteredIds)) {
        session.srsMasteredIds = session.srsMasteredIds.filter((id) => id !== card.id);
      }
      const retryKey = session.mode === 'srs' ? 'srsRetryCounts' : 'quizOverrideRetryCounts';
      const requeued = this._requeueSessionCard(session, card, { retryKey, maxRetries: 5 });
      if (requeued) {
        const foundIdx = (session.cards || []).findIndex((c, idx) => idx > (session.currentIndex || 0) && c && c.id === card.id);
        if (foundIdx !== -1) {
          snap.requeuedAt = foundIdx;
          snap.requeuedRetryKey = retryKey;
        }
        const counterEl = typeof document !== 'undefined' ? document.getElementById('study-counter') : null;
        if (counterEl) counterEl.textContent = `${(session.currentIndex || 0) + 1} / ${(session.cards || []).length}`;
      }
    }

    if (typeof db !== 'undefined' && db && typeof db.saveCard === 'function') {
      await db.saveCard(card);
    }

    this._syncQuizGuessOverrideUI(session);
    this.saveActiveSessionState?.();
    this.markDbDirty?.();
    this.showToast?.(
      ratingNum === 2 ? 'Đã hạ xuống mức Khó (SM-2)' : 'Đã đặt Ôn lại — câu này sẽ lặp lại trong phiên',
      'info'
    );
    return true;
  },

  exitStudySession(targetView = 'decks') {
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
    this._syncStudyUndoButtonUI(null);
    this.navigateTo(targetView || 'decks');
  },

  async startSubjectSession(subjectId = null, mode = 'srs') {
    const targetSubjId = subjectId || this.activeDeckSubjectFilter || 'all';
    let subjectName = 'Tất cả môn học';
    if (targetSubjId === 'subj_unassigned') {
      subjectName = 'Chưa phân loại';
    } else if (targetSubjId !== 'all') {
      const subjObj = await db.getSubject(targetSubjId);
      if (subjObj) subjectName = subjObj.name;
    }

    const pickerModal = document.getElementById('modal-topic-picker');
    if (pickerModal) this._closeModal(pickerModal);

    const scopedSubjId = targetSubjId === 'all' ? null : targetSubjId;
    const capOpts = typeof this.getDueCardsCapOptions === 'function'
      ? this.getDueCardsCapOptions(new Date(), scopedSubjId)
      : {};
    let sessionCards = await db.getDueCards(null, scopedSubjId, 15 * 60 * 1000, capOpts);
    let title = `Ôn Tập Môn: ${subjectName}`;
    if (!sessionCards || sessionCards.length === 0) {
      sessionCards = await db.getCardsBySubject(targetSubjId);
      title = `Luyện Tập Môn: ${subjectName}`;
    }
    if (!sessionCards || sessionCards.length === 0) {
      this.showToast(`Môn "${subjectName}" hiện chưa có câu hỏi nào để ôn tập.`, 'warning');
      return;
    }

    const blindMode = mode === 'blind';
    const isCram = Boolean(this.cramModeEnabled);
    if (mode !== 'mistakes' && mode !== 'sprint') {
      this._shuffleArray(sessionCards);
    }
    this.activeSession = {
      mode: mode,
      subjectId: targetSubjId,
      deckId: null,
      title: title,
      cards: sessionCards,
      currentIndex: 0,
      score: 0,
      correctCount: 0,
      incorrectCount: 0,
      blindMode: blindMode,
      blindRevealed: false,
      userAnswers: {},
      answeredList: [],
      startTime: Date.now(),
      timerRemaining: null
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
      if (cards.length === 0) {
        cards = deckId ? await db.getCardsByDeck(deckId) : (options.subjectId ? await db.getCardsBySubject(options.subjectId) : await db.getAllCards());
        title = '3. Luyện Tập Tự Do (Không có câu đến hạn hôm nay)';
      } else {
        title = '3. Lặp Lại Ngắt Quãng (SM-2)';
      }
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

    this.activeSession = {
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
      userAnswers: {},
      answeredList: []
    };
    this._initCramSessionMeta(this.activeSession, isCram);
    this._syncStudyUndoButtonUI(this.activeSession);

    this.navigateTo('study');
    return this.activeSession;
  },

  renderActiveStudyCard() {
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

  _renderQuizContent(card) {
    const tagEl = document.getElementById('quiz-card-tag');
    const diff = this.normalizeDifficulty(card.difficulty);
    const diffLabel = diff === 'easy' ? 'Dễ' : diff === 'hard' ? 'Khó' : 'Trung bình';
    if (tagEl) {
      tagEl.innerHTML = `
        <span class="topic-badge">${this._escapeHtml(card.topic || card.tag || 'Chung')}</span>
        <span class="difficulty-badge difficulty-${diff}">● ${diffLabel}</span>
      `;
    }

    const qTextEl = document.getElementById('quiz-card-question');
    if (qTextEl) {
      qTextEl.innerHTML = this.formatRichText(card.question);
    }

    const qImgEl = document.getElementById('quiz-card-image');
    if (qImgEl) {
      const qImgs = this.getCardImages(card);
      if (qImgs.length > 0) {
        qImgEl.innerHTML = this.renderCardImagesHtml(qImgs, 'Hình câu hỏi', false);
        qImgEl.style.display = 'block';
        if (typeof this.hydrateMediaImages === 'function') {
          this.hydrateMediaImages(qImgEl);
        }
      } else {
        const badgeHtml = this.renderMissingImageBadgeHtml(card);
        if (badgeHtml) {
          qImgEl.innerHTML = badgeHtml;
          qImgEl.style.display = 'block';
        } else {
          qImgEl.innerHTML = '';
          qImgEl.style.display = 'none';
        }
      }
    }

    const answeredState = this.activeSession?.userAnswers?.[this.activeSession.currentIndex];
    const isAnswered = Boolean(answeredState);

    const veil = document.getElementById('quiz-blind-veil');
    const optionsContainer = document.getElementById('quiz-options-container');
    const numericContainer = document.getElementById('quiz-numeric-container');

    if (card.type === 'numeric') {
      if (veil) {
        veil.style.setProperty('display', 'none', 'important');
        veil.classList.add('hidden-mode');
      }
      if (optionsContainer) {
        optionsContainer.innerHTML = '';
        optionsContainer.style.setProperty('display', 'none', 'important');
        optionsContainer.classList.add('hidden-mode');
      }
      if (numericContainer) {
        numericContainer.style.display = 'block';
        const numInput = document.getElementById('quiz-numeric-input');
        const submitBtn = document.getElementById('btn-quiz-numeric-submit');
        const feedbackEl = document.getElementById('quiz-numeric-feedback');
        if (isAnswered) {
          if (numInput) {
            numInput.value = answeredState.userVal !== undefined ? answeredState.userVal : '';
            numInput.disabled = true;
          }
          if (submitBtn) submitBtn.disabled = true;
          if (feedbackEl) {
            feedbackEl.style.display = 'block';
            if (answeredState.isCorrect) {
              feedbackEl.className = 'numeric-feedback correct';
              feedbackEl.innerHTML = `Chính xác! Đáp án đúng: <b>${this._escapeHtml(card.correct_answer)}</b>`;
            } else {
              feedbackEl.className = 'numeric-feedback incorrect';
              feedbackEl.innerHTML = `Chưa chính xác. Bạn nhập: <i>${this._escapeHtml(answeredState.userVal || '')}</i>. Đáp án đúng: <b>${this._escapeHtml(card.correct_answer)}</b>`;
            }
          }
        } else {
          if (numInput) {
            numInput.value = '';
            numInput.disabled = false;
            numInput.focus();
          }
          if (submitBtn) submitBtn.disabled = false;
          if (feedbackEl) {
            feedbackEl.style.display = 'none';
            feedbackEl.innerHTML = '';
          }
        }
      }
    } else {
      if (numericContainer) numericContainer.style.display = 'none';

      const isBlindActive = Boolean(this.activeSession?.blindMode);
      const isRevealed = Boolean(this.activeSession?.blindRevealed);
      const showBlindPanel = isBlindActive && !isAnswered && !isRevealed;
      const quizCard = document.querySelector('#study-quiz-area .quiz-card');
      const quizArea = document.getElementById('study-quiz-area');
      if (quizCard) {
        quizCard.classList.toggle('blind-active', Boolean(showBlindPanel));
      }
      if (quizArea) {
        quizArea.classList.toggle('blind-active', Boolean(showBlindPanel));
      }
      document.body.classList.toggle('quiz-blind-active', Boolean(showBlindPanel));

      if (showBlindPanel) {
        if (veil) {
          veil.style.setProperty('display', 'block', 'important');
          veil.classList.remove('hidden-mode');
        }
        if (optionsContainer) {
          optionsContainer.innerHTML = '';
          optionsContainer.style.setProperty('display', 'none', 'important');
          optionsContainer.classList.add('hidden-mode');
        }
      } else {
        if (veil) {
          veil.style.setProperty('display', 'none', 'important');
          veil.classList.add('hidden-mode');
        }
        this._renderOptionsBlock(card, answeredState);
      }
    }

    const expBox = document.getElementById('quiz-explanation-box');
    const fastNextBtn = document.getElementById('btn-quiz-fast-next');
    const cardNextBtn = document.getElementById('btn-quiz-card-next');
    const footerActions = document.querySelector('.quiz-footer-actions');
    const nextBtn = document.getElementById('btn-quiz-next');

    const isBlindActive = Boolean(this.activeSession?.blindMode);
    const isRevealed = Boolean(this.activeSession?.blindRevealed);
    const isBlindUnrevealed = isBlindActive && !isAnswered && !isRevealed;

    if (isAnswered) {
      if (expBox) expBox.style.removeProperty('display');
      if (footerActions) footerActions.style.removeProperty('display');
      const expText = document.getElementById('quiz-explanation-text');
      if (expBox && expText) {
        const letterMap = this.getOptionLetterMap(card);
        const exp = this.remapExplanationLetters(card.explanation || 'Không có giải thích thêm.', letterMap);
        expText.innerHTML = this.formatRichText(exp);
        expBox.classList.add('show');
      }
      if (fastNextBtn) {
        fastNextBtn.classList.add('show');
        fastNextBtn.style.display = 'inline-flex';
      }
      if (cardNextBtn) {
        cardNextBtn.classList.add('show');
        cardNextBtn.style.display = 'inline-flex';
        cardNextBtn.style.pointerEvents = 'auto';
        cardNextBtn.style.visibility = 'visible';
      }
      if (footerActions) footerActions.classList.add('show');
      if (nextBtn) {
        nextBtn.classList.add('show');
        nextBtn.style.visibility = 'visible';
        nextBtn.style.opacity = '1';
        nextBtn.style.pointerEvents = 'auto';
        nextBtn.style.display = 'inline-flex';
        nextBtn.focus({ preventScroll: true });
      }
      this._syncQuizGuessOverrideUI(this.activeSession);
    } else {
      this._syncQuizGuessOverrideUI(this.activeSession);
      if (expBox) {
        expBox.classList.remove('show');
        if (isBlindUnrevealed) {
          expBox.style.setProperty('display', 'none', 'important');
        } else {
          expBox.style.removeProperty('display');
        }
      }

      if (fastNextBtn) {
        fastNextBtn.classList.remove('show');
        fastNextBtn.style.display = 'none';
      }

      if (cardNextBtn) {
        cardNextBtn.classList.remove('show');
        cardNextBtn.style.display = 'none';
      }

      if (footerActions) {
        const canGoPrev = (this.activeSession?.currentIndex || 0) > 0;
        const hasUndo = Boolean(this.activeSession?.lastActionSnapshot);
        if ((canGoPrev || hasUndo) && !isBlindUnrevealed) {
          footerActions.classList.add('show');
          footerActions.style.removeProperty('display');
        } else {
          footerActions.classList.remove('show');
          if (isBlindUnrevealed) {
            footerActions.style.setProperty('display', 'none', 'important');
          } else {
            footerActions.style.removeProperty('display');
          }
        }
      }

      if (nextBtn) {
        nextBtn.classList.remove('show');
        nextBtn.style.visibility = 'hidden';
        nextBtn.style.opacity = '0';
        nextBtn.style.pointerEvents = 'none';
        nextBtn.style.display = 'none';
      }
    }
  },

  getCorrectOptionIndex(card) {
    if (!card || card.type === 'numeric') return -1;
    const opts = card.options || card.rawOptions || [];
    const letters = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

    const rawId = card.correct_option_id ?? card.correctOptionId ?? null;
    if (rawId !== null && rawId !== undefined && String(rawId).trim() !== '') {
      const targetId = String(rawId).trim().toLowerCase();
      const byObjId = opts.findIndex((o, idx) => {
        if (typeof o === 'object' && o !== null && o.id !== undefined) {
          return String(o.id).trim().toLowerCase() === targetId;
        }
        return letters[idx] === targetId;
      });
      if (byObjId !== -1) return byObjId;

      const letterIdx = letters.indexOf(targetId);
      if (letterIdx !== -1 && letterIdx < opts.length) return letterIdx;
    }

    if (typeof card.answerIndex === 'number' && card.answerIndex >= 0 && card.answerIndex < opts.length) {
      return card.answerIndex;
    }

    return 0;
  },

  cleanOptionText(rawOpt, index = 0) {
    const defaultLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const fallbackLetter = defaultLetters[index] || String.fromCharCode(65 + index);

    if (rawOpt === null || rawOpt === undefined) {
      return { letter: fallbackLetter, cleanText: '' };
    }

    let text = '';
    if (typeof rawOpt === 'object') {
      text = String(rawOpt.text ?? rawOpt.content ?? rawOpt.value ?? '').trim();
    } else {
      text = String(rawOpt).trim();
    }

    const prefixMatch = text.match(/^(?:[A-Da-d])[\.\)\:]\s+(.*)$/s);
    if (prefixMatch && prefixMatch[1].trim().length > 0) {
      text = prefixMatch[1].trim();
    }

    return { letter: fallbackLetter, cleanText: text };
  },

  getCardRawOptionAt(card, idx = 0) {
    if (!card) return '';
    if (Array.isArray(card.rawOptions) && card.rawOptions[idx] !== undefined) {
      const ro = card.rawOptions[idx];
      const txt = (typeof ro === 'object' && ro !== null) ? String(ro.text ?? '').trim() : String(ro ?? '').trim();
      if (txt) return txt;
    }
    const opt = card.options?.[idx];
    return (typeof opt === 'object' && opt !== null) ? String(opt.text ?? '').trim() : String(opt ?? '').trim();
  },

  adaptOptionsLayout(container) {
    if (!container) return;
    if (typeof window !== 'undefined' && window.innerWidth < 640) return;

    const optionsData = arguments[1] || null;

    container.classList.remove('layout-single-column', 'quiz-options--single-col');
    container.querySelectorAll('.katex-scaled-down, .katex-scaled-down-1, .katex-scaled-down-2').forEach(el => {
      el.classList.remove('katex-scaled-down', 'katex-scaled-down-1', 'katex-scaled-down-2');
      el.style.removeProperty('font-size');
    });

    let hasWideOption = false;
    if (Array.isArray(optionsData)) {
      hasWideOption = optionsData.some(opt => this.isWideMatrixOrTableOption(opt));
    } else if (container.dataset && container.dataset.hasWideOption !== undefined) {
      hasWideOption = container.dataset.hasWideOption === '1';
    } else {
      hasWideOption = Boolean(container.querySelector('.md-table, table, .table-scroll'));
      if (!hasWideOption && typeof container.querySelectorAll === 'function') {
        const annotations = container.querySelectorAll('annotation[encoding="application/x-tex"]');
        for (let i = 0; i < annotations.length; i++) {
          if (this.isWideMatrixOrTableOption(annotations[i].textContent || '')) {
            hasWideOption = true;
            break;
          }
        }
      }
      if (!hasWideOption && typeof container.nodeType === 'undefined' && container.innerHTML) {
        if (this.isWideMatrixOrTableOption(container.innerHTML)) {
          hasWideOption = true;
        }
      }
    }

    if (hasWideOption) {
      container.classList.add('layout-single-column');
      container.classList.add('quiz-options--single-col');
    }
  },

  _renderOptionsBlock(card, answeredState) {
    const optionsContainer = document.getElementById('quiz-options-container');
    if (!optionsContainer) return;
    optionsContainer.innerHTML = '';
    optionsContainer.style.removeProperty('display');
    optionsContainer.classList.remove('hidden-mode');
    optionsContainer.classList.remove('layout-single-column', 'quiz-options--single-col');

    const hasWideOption = (card.options || []).some(opt => this.isWideMatrixOrTableOption(opt));
    optionsContainer.dataset.hasWideOption = hasWideOption ? '1' : '0';
    if (hasWideOption) {
      optionsContainer.classList.add('layout-single-column', 'quiz-options--single-col');
    }

    const session = this.activeSession;
    if (session) {
      session.cardShuffledOptions = session.cardShuffledOptions || {};
    }

    let shuffledList;
    if (session && session.cardShuffledOptions?.[session.currentIndex]) {
      shuffledList = session.cardShuffledOptions[session.currentIndex];
    } else {
      const originalOptions = card.options || [];
      const correctIdx = this.getCorrectOptionIndex(card);
      const letters = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

      const prepared = originalOptions.map((optItem, idx) => {
        const rawText = this.getCardRawOptionAt(card, idx);
        const optId = (typeof optItem === 'object' && optItem !== null && optItem.id)
          ? String(optItem.id).trim().toLowerCase()
          : letters[idx];
        const rawOpt = card.rawOptions && card.rawOptions[idx];
        const optImg = (rawOpt && rawOpt.image) || (typeof optItem === 'object' && optItem !== null ? optItem.image : null) || null;
        return {
          id: optId,
          text: rawText,
          image: optImg,
          originalIdx: idx,
          isCorrect: idx === correctIdx
        };
      });

      shuffledList = this.shuffleArray(prepared);
      if (session) {
        session.cardShuffledOptions[session.currentIndex] = shuffledList;
      }
    }

    const defaultLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const isAnswered = Boolean(answeredState);

    shuffledList.forEach((optObj, displayIdx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quiz-option-btn';
      btn.dataset.index = displayIdx;

      const { letter, cleanText } = this.cleanOptionText(optObj.text, displayIdx);
      const displayLetter = defaultLetters[displayIdx] || letter;
      const optImgHtml = optObj.image ? this.renderCardImageHtml(optObj.image, 'Đáp án ' + displayLetter, true) : '';

      btn.innerHTML = `
        <span class="quiz-option-letter select-none">${displayLetter}.</span>
        <div class="quiz-option-content">
          ${cleanText ? `<div class="quiz-option-text">${this.formatRichText(cleanText)}</div>` : ''}
          ${optImgHtml}
        </div>
        <span class="opt-status-icon" aria-hidden="true"></span>
      `;

      if (isAnswered) {
        btn.disabled = true;
        if (optObj.isCorrect) {
          btn.classList.add('correct');
        } else if (displayIdx === answeredState.selectedIdx && !answeredState.isCorrect) {
          btn.classList.add('incorrect');
        }
        this._setOptionStatusIcon(btn);
      } else {
        btn.onclick = () => this.handleQuizAnswer(displayIdx, optObj, card, shuffledList);
      }
      optionsContainer.appendChild(btn);
    });

    if (typeof this.hydrateMediaImages === 'function') {
      this.hydrateMediaImages(optionsContainer);
    }
    this.adaptOptionsLayout(optionsContainer, card.options);
  },

  revealBlindOptions() {
    if (!this.activeSession) return;
    this.activeSession.blindRevealed = true;

    const veil = document.getElementById('quiz-blind-veil');
    if (veil) {
      veil.style.setProperty('display', 'none', 'important');
      veil.classList.add('hidden-mode');
    }

    const quizCard = document.querySelector('#study-quiz-area .quiz-card');
    if (quizCard) {
      quizCard.classList.remove('blind-active');
    }
    const quizArea = document.getElementById('study-quiz-area');
    if (quizArea) {
      quizArea.classList.remove('blind-active');
    }
    document.body.classList.remove('quiz-blind-active');

    const expBox = document.getElementById('quiz-explanation-box');
    if (expBox) expBox.style.removeProperty('display');
    const footerActions = document.querySelector('.quiz-footer-actions');
    if (footerActions) footerActions.style.removeProperty('display');

    const card = this.activeSession.cards[this.activeSession.currentIndex];
    if (card) {
      const answeredState = this.activeSession.userAnswers?.[this.activeSession.currentIndex];
      this._renderOptionsBlock(card, answeredState);
    }

    sounds.playFlip();
  },

  toggleBlindMode() {
    if (!this.activeSession) return;
    this.activeSession.blindMode = !this.activeSession.blindMode;
    const isBlind = this.activeSession.blindMode;

    const blindBtn = document.getElementById('btn-toggle-blind');
    const blindLabel = document.getElementById('blind-status-label');
    if (blindBtn) {
      blindBtn.classList.toggle('active', isBlind);
      if (blindLabel) blindLabel.textContent = isBlind ? 'Bật' : 'Tắt';
    }

    this.saveActiveSessionState();

    const answeredState = this.activeSession.userAnswers?.[this.activeSession.currentIndex];
    if (answeredState) {
      return;
    }

    this.activeSession.blindRevealed = false;
    const card = this.activeSession.cards[this.activeSession.currentIndex];
    if (card) {
      const veil = document.getElementById('quiz-blind-veil');
      const optionsContainer = document.getElementById('quiz-options-container');
      const quizCard = document.querySelector('#study-quiz-area .quiz-card');
      const quizArea = document.getElementById('study-quiz-area');
      const expBox = document.getElementById('quiz-explanation-box');
      const footerActions = document.querySelector('.quiz-footer-actions');

      if (isBlind) {
        if (quizCard) quizCard.classList.add('blind-active');
        if (quizArea) quizArea.classList.add('blind-active');
        document.body.classList.add('quiz-blind-active');
        if (veil) {
          veil.style.setProperty('display', 'block', 'important');
          veil.classList.remove('hidden-mode');
        }
        if (optionsContainer) {
          optionsContainer.innerHTML = '';
          optionsContainer.style.setProperty('display', 'none', 'important');
          optionsContainer.classList.add('hidden-mode');
        }
        if (expBox) expBox.style.setProperty('display', 'none', 'important');
        if (footerActions) footerActions.style.setProperty('display', 'none', 'important');
      } else {
        if (quizCard) quizCard.classList.remove('blind-active');
        if (quizArea) quizArea.classList.remove('blind-active');
        document.body.classList.remove('quiz-blind-active');
        if (veil) {
          veil.style.setProperty('display', 'none', 'important');
          veil.classList.add('hidden-mode');
        }
        if (expBox) expBox.style.removeProperty('display');
        if (footerActions) footerActions.style.removeProperty('display');
        this._renderOptionsBlock(card, null);
      }
    }
  },

  async submitNumericAnswer() {
    const session = this.activeSession;
    if (!session) return;
    const card = session.cards[session.currentIndex];
    if (!card) return;

    if (!session.userAnswers) session.userAnswers = {};
    if (session.userAnswers[session.currentIndex] !== undefined) {
      return;
    }

    const inputEl = document.getElementById('quiz-numeric-input');
    const userVal = inputEl ? inputEl.value.trim() : '';
    if (!userVal) {
      this.showToast('Vui lòng nhập một giá trị số!', 'warning');
      if (inputEl) inputEl.focus();
      return;
    }

    const snapshot = this._createStudyActionSnapshot(session, card);
    session.lastActionSnapshot = snapshot;

    const isCorrect = this.compareNumericAnswer(userVal, card.correct_answer);

    session.userAnswers[session.currentIndex] = {
      type: 'numeric',
      userVal: userVal,
      correctVal: card.correct_answer,
      isCorrect: isCorrect
    };

    this.clearPerQuestionTimer();

    if (isCorrect) {
      sounds.playCorrect();
      session.correctCount++;
    } else {
      sounds.playIncorrect();
      session.incorrectCount++;
    }

    if (inputEl) inputEl.disabled = true;
    const submitBtn = document.getElementById('btn-quiz-numeric-submit');
    if (submitBtn) submitBtn.disabled = true;

    const feedbackEl = document.getElementById('quiz-numeric-feedback');
    if (feedbackEl) {
      feedbackEl.style.display = 'block';
      if (isCorrect) {
        feedbackEl.className = 'numeric-feedback correct';
        feedbackEl.innerHTML = `Chính xác! Đáp án đúng: <b>${this._escapeHtml(card.correct_answer)}</b>`;
      } else {
        feedbackEl.className = 'numeric-feedback incorrect';
        feedbackEl.innerHTML = `Chưa chính xác. Bạn nhập: <i>${this._escapeHtml(userVal)}</i>. Đáp án đúng: <b>${this._escapeHtml(card.correct_answer)}</b>`;
      }
    }

    const expBox = document.getElementById('quiz-explanation-box');
    const expText = document.getElementById('quiz-explanation-text');
    if (expBox && expText) {
      const letterMap = this.getOptionLetterMap(card);
      const exp = this.remapExplanationLetters(card.explanation || 'Không có giải thích thêm.', letterMap);
      expText.innerHTML = this.formatRichText(exp);
      expBox.classList.add('show');
    }

    const fastNextBtn = document.getElementById('btn-quiz-fast-next');
    if (fastNextBtn) {
      fastNextBtn.classList.add('show');
      fastNextBtn.style.display = 'inline-flex';
    }

    const cardNextBtn = document.getElementById('btn-quiz-card-next');
    if (cardNextBtn) {
      cardNextBtn.classList.add('show');
      cardNextBtn.style.display = 'inline-flex';
      cardNextBtn.style.pointerEvents = 'auto';
      cardNextBtn.style.visibility = 'visible';
    }

    const footerActions = document.querySelector('.quiz-footer-actions');
    if (footerActions) footerActions.classList.add('show');

    const nextBtn = document.getElementById('btn-quiz-next');
    if (nextBtn) {
      nextBtn.classList.add('show');
      nextBtn.style.visibility = 'visible';
      nextBtn.style.opacity = '1';
      nextBtn.style.pointerEvents = 'auto';
      nextBtn.style.display = 'inline-flex';
      nextBtn.focus({ preventScroll: true });
      setTimeout(() => {
        if (typeof nextBtn.scrollIntoView === 'function') {
          nextBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 50);
    }

    const rating = isCorrect ? 3 : 1;
    this._syncStudyUndoButtonUI(session);
    this._syncQuizGuessOverrideUI(session);
    await this._applyStudyAnswerPersistence(session, card, {
      isCorrect,
      rating,
      mode: session.mode,
      awaitDb: true,
      snapshot
    });

    if (!Array.isArray(session.answeredList)) session.answeredList = [];
    session.answeredList.push({
      index: session.currentIndex,
      card: card,
      userVal: userVal,
      isCorrect: isCorrect
    });

    this.saveActiveSessionState();
  },

  async handleQuizAnswer(selectedIdx, correctIdx, card, optList) {
    const session = this.activeSession;
    if (!session) return;
    if (!session.userAnswers) session.userAnswers = {};
    if (session.userAnswers[session.currentIndex] !== undefined) {
      return;
    }

    const snapshot = this._createStudyActionSnapshot(session, card);
    session.lastActionSnapshot = snapshot;

    let isCorrect = false;
    let actualCorrectDisplayIdx = correctIdx;

    if (optList && Array.isArray(optList)) {
      const chosen = optList[selectedIdx];
      isCorrect = Boolean(chosen?.isCorrect);
      const foundIdx = optList.findIndex(o => o.isCorrect);
      actualCorrectDisplayIdx = foundIdx !== -1 ? foundIdx : 0;
    } else {
      const targetNum = typeof correctIdx === 'number' ? correctIdx : this.getCorrectOptionIndex(card);
      isCorrect = selectedIdx === targetNum;
      actualCorrectDisplayIdx = targetNum;
    }

    session.userAnswers[session.currentIndex] = {
      selectedIdx: selectedIdx,
      correctIdx: actualCorrectDisplayIdx,
      isCorrect: isCorrect
    };

    this.clearPerQuestionTimer();

    if (isCorrect) {
      sounds.playCorrect();
      session.correctCount++;
    } else {
      sounds.playIncorrect();
      session.incorrectCount++;
    }

    const optionBtns = document.querySelectorAll('.quiz-option-btn');
    optionBtns.forEach(btn => {
      btn.disabled = true;
      const idx = parseInt(btn.dataset.index);
      if (idx === actualCorrectDisplayIdx) {
        btn.classList.add('correct');
      } else if (idx === selectedIdx && !isCorrect) {
        btn.classList.add('incorrect');
      }
      this._setOptionStatusIcon(btn);
    });

    const expBox = document.getElementById('quiz-explanation-box');
    const expText = document.getElementById('quiz-explanation-text');
    if (expBox && expText) {
      const letterMap = this.getOptionLetterMap(card);
      const exp = this.remapExplanationLetters(card.explanation || 'Không có giải thích thêm.', letterMap);
      expText.innerHTML = this.formatRichText(exp);
      expBox.classList.add('show');
    }

    const fastNextBtn = document.getElementById('btn-quiz-fast-next');
    if (fastNextBtn) {
      fastNextBtn.classList.add('show');
      fastNextBtn.style.display = 'inline-flex';
    }

    const cardNextBtn = document.getElementById('btn-quiz-card-next');
    if (cardNextBtn) {
      cardNextBtn.classList.add('show');
      cardNextBtn.style.display = 'inline-flex';
      cardNextBtn.style.pointerEvents = 'auto';
      cardNextBtn.style.visibility = 'visible';
    }

    const footerActions = document.querySelector('.quiz-footer-actions');
    if (footerActions) footerActions.classList.add('show');

    const nextBtn = document.getElementById('btn-quiz-next');
    if (nextBtn) {
      nextBtn.classList.add('show');
      nextBtn.style.visibility = 'visible';
      nextBtn.style.opacity = '1';
      nextBtn.style.pointerEvents = 'auto';
      nextBtn.style.display = 'inline-flex';
      nextBtn.focus({ preventScroll: true });
      setTimeout(() => {
        if (typeof nextBtn.scrollIntoView === 'function') {
          nextBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 50);
    }

    const rating = isCorrect ? 3 : 1;
    this._syncStudyUndoButtonUI(session);
    this._syncQuizGuessOverrideUI(session);
    await this._applyStudyAnswerPersistence(session, card, {
      isCorrect,
      rating,
      mode: session.mode,
      awaitDb: true,
      snapshot
    });

    if (!Array.isArray(session.answeredList)) session.answeredList = [];
    session.answeredList.push({
      index: session.currentIndex,
      card: card,
      selectedIdx: selectedIdx,
      isCorrect: isCorrect,
      shuffledOptions: Array.isArray(optList) ? optList : (session.cardShuffledOptions?.[session.currentIndex] || null)
    });

    this.saveActiveSessionState();
  },

  nextStudyQuestion() {
    const now = Date.now();
    if (this._lastNextClick && now - this._lastNextClick < 200) return;
    this._lastNextClick = now;

    if (this.activeSession) {
      this.activeSession.blindRevealed = false;
      this.activeSession.currentIndex++;
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      const mainEl = document.querySelector('.app-main');
      if (mainEl) mainEl.scrollTop = 0;
      const quizArea = document.getElementById('study-quiz-area');
      if (quizArea) {
        quizArea.scrollTop = 0;
        quizArea.classList.remove('blind-active');
      }
      const quizCard = document.querySelector('#study-quiz-area .quiz-card');
      if (quizCard) {
        quizCard.classList.remove('blind-active');
      }
      document.body.classList.remove('quiz-blind-active');
      const expBox = document.getElementById('quiz-explanation-box');
      if (expBox) expBox.style.removeProperty('display');
      const footerActions = document.querySelector('.quiz-footer-actions');
      if (footerActions) footerActions.style.removeProperty('display');

      this.renderActiveStudyCard();
    }
  },

  prevStudyQuestion(event) {
    if (event && typeof event.stopPropagation === 'function') {
      event.stopPropagation();
    }
    const now = Date.now();
    if (this._lastPrevClick && now - this._lastPrevClick < 150) return;
    this._lastPrevClick = now;

    const session = this.activeSession;
    if (!session || !Array.isArray(session.cards) || session.currentIndex <= 0) {
      return;
    }

    this.clearPerQuestionTimer();
    session.currentIndex = Math.max(0, session.currentIndex - 1);
    session.blindRevealed = true;

    const quizArea = document.getElementById('study-quiz-area');
    if (quizArea) {
      quizArea.scrollTop = 0;
      quizArea.classList.remove('blind-active');
    }
    const quizCard = document.querySelector('#study-quiz-area .quiz-card');
    if (quizCard) quizCard.classList.remove('blind-active');
    document.body.classList.remove('quiz-blind-active');

    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const mainEl = document.querySelector('.app-main');
    if (mainEl) mainEl.scrollTop = 0;

    this.renderActiveStudyCard();
  },

  nextFlashcardReview(event) {
    if (event && typeof event.stopPropagation === 'function') {
      event.stopPropagation();
    }
    const session = this.activeSession;
    if (!session || !Array.isArray(session.cards)) return;
    if (session.currentIndex < session.cards.length - 1) {
      session.currentIndex++;
      this.renderActiveStudyCard();
    }
  },

  _renderFlashcardContent(card) {
    const fastNextBtn = document.getElementById('btn-quiz-fast-next');
    if (fastNextBtn) {
      fastNextBtn.classList.remove('show');
      fastNextBtn.style.display = 'none';
    }
    const cardNextBtn = document.getElementById('btn-quiz-card-next');
    if (cardNextBtn) {
      cardNextBtn.classList.remove('show');
      cardNextBtn.style.display = 'none';
    }

    const flashcard = document.getElementById('active-flashcard');
    if (flashcard) {
      flashcard.style.transition = 'none';
      flashcard.classList.remove('flipped');
      void flashcard.offsetWidth;
      flashcard.style.transition = '';
    }
    const flashcardArea = document.getElementById('study-flashcard-area');
    if (flashcardArea) flashcardArea.classList.remove('card-flipped');
    const bottomActions = document.querySelector('.flashcard-bottom-actions');
    if (bottomActions) bottomActions.classList.remove('show');

    const revealBtn = document.getElementById('btn-flashcard-reveal');
    if (revealBtn) {
      revealBtn.style.display = 'none';
      revealBtn.style.setProperty('display', 'none', 'important');
    }

    const srsBar = document.getElementById('flashcard-srs-bar');
    if (srsBar) {
      srsBar.style.removeProperty('display');
      srsBar.style.display = '';
    }

    const tagFront = document.getElementById('flashcard-tag-front');
    const diff = this.normalizeDifficulty(card.difficulty);
    const diffLabel = diff === 'easy' ? 'Dễ' : diff === 'hard' ? 'Khó' : 'Trung bình';
    if (tagFront) {
      const typeBadge = card.type === 'numeric' ? '<span class="topic-badge" style="background: var(--accent-subtle-bg); color: var(--accent);">Điền số</span>' : '';
      tagFront.innerHTML = `
        <span class="topic-badge"><svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:13px;height:13px;margin-right:4px;"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>${this._escapeHtml(card.topic || card.tag || 'Chung')}</span>
        <span class="difficulty-badge difficulty-${diff}">● ${diffLabel}</span>
        ${typeBadge}
      `;
    }

    const qEl = document.getElementById('flashcard-question-text');
    if (qEl) qEl.innerHTML = this.formatRichText(card.question);

    const frontImgEl = document.getElementById('flashcard-front-image');
    if (frontImgEl) {
      const qImgs = this.getCardImages(card);
      if (qImgs.length > 0) {
        frontImgEl.innerHTML = this.renderCardImagesHtml(qImgs, 'Hình câu hỏi', true);
        frontImgEl.style.display = 'block';
        if (typeof this.hydrateMediaImages === 'function') {
          this.hydrateMediaImages(frontImgEl);
        }
      } else {
        const badgeHtml = this.renderMissingImageBadgeHtml(card);
        if (badgeHtml) {
          frontImgEl.innerHTML = badgeHtml;
          frontImgEl.style.display = 'block';
        } else {
          frontImgEl.innerHTML = '';
          frontImgEl.style.display = 'none';
        }
      }
    }

    let correctOpt;
    let correctOptImg = null;
    if (card.type === 'numeric') {
      correctOpt = (card.correct_answer !== undefined ? card.correct_answer : '');
    } else {
      const cIdx = this.getCorrectOptionIndex(card);
      const rawAns = this.getCardRawOptionAt(card, cIdx);
      const { letter, cleanText } = this.cleanOptionText(rawAns, cIdx);
      correctOpt = cleanText ? `${letter}. ${cleanText}` : `${letter}.`;
      const rawOpt = card.rawOptions && card.rawOptions[cIdx];
      correctOptImg = (rawOpt && rawOpt.image) || (card.options && card.options[cIdx] && card.options[cIdx].image) || null;
    }
    const ansEl = document.getElementById('flashcard-answer-text');
    if (ansEl) ansEl.innerHTML = this.formatRichText(correctOpt);

    const backImgEl = document.getElementById('flashcard-back-image');
    if (backImgEl) {
      if (correctOptImg) {
        backImgEl.innerHTML = this.renderCardImageHtml(correctOptImg, 'Hình đáp án đúng', true);
        backImgEl.style.display = 'block';
        if (typeof this.hydrateMediaImages === 'function') {
          this.hydrateMediaImages(backImgEl);
        }
      } else {
        backImgEl.innerHTML = '';
        backImgEl.style.display = 'none';
      }
    }

    const expWrap = document.getElementById('flashcard-explanation-wrap');
    const expEl = document.getElementById('flashcard-explanation-text');
    const expToggle = document.getElementById('btn-flashcard-exp-toggle');
    if (card.explanation && card.explanation.trim()) {
      if (expWrap) {
        expWrap.style.display = 'block';
        expWrap.classList.remove('is-collapsible');
        expWrap.classList.add('is-expanded');
      }
      if (expEl) expEl.innerHTML = this.formatRichText(card.explanation);
      if (expToggle) expToggle.style.display = 'none';
    } else {
      if (expWrap) {
        expWrap.style.display = 'none';
        expWrap.classList.remove('is-expanded', 'is-collapsible');
      }
      if (expEl) expEl.innerHTML = '';
      if (expToggle) expToggle.style.display = 'none';
    }

    const againPreview = document.getElementById('srs-preview-again');
    const hardPreview = document.getElementById('srs-preview-hard');
    const goodPreview = document.getElementById('srs-preview-good');
    const easyPreview = document.getElementById('srs-preview-easy');

    if (againPreview) againPreview.textContent = SRS.getIntervalPreview(card.srs, 1);
    if (hardPreview) hardPreview.textContent = SRS.getIntervalPreview(card.srs, 2);
    if (goodPreview) goodPreview.textContent = SRS.getIntervalPreview(card.srs, 3);
    if (easyPreview) easyPreview.textContent = SRS.getIntervalPreview(card.srs, 4);
  },

  toggleFlashcardExplanation() {
    const expWrap = document.getElementById('flashcard-explanation-wrap');
    const toggleBtn = document.getElementById('btn-flashcard-exp-toggle');
    if (!expWrap) return;
    const isExpanded = expWrap.classList.toggle('is-expanded');
    if (toggleBtn) {
      toggleBtn.textContent = isExpanded ? 'Thu gọn ▴' : 'Xem giải thích đầy đủ ▾';
    }
  },

  flipFlashcard() {
    const flashcard = document.getElementById('active-flashcard');
    if (!flashcard) return;

    flashcard.style.willChange = 'transform';
    flashcard.classList.toggle('flipped');
    sounds.playFlip();

    const onFlipEnd = () => {
      flashcard.style.willChange = 'auto';
      flashcard.removeEventListener('transitionend', onFlipEnd);
    };
    flashcard.addEventListener('transitionend', onFlipEnd, { once: true });

    const isFlipped = flashcard.classList.contains('flipped');
    const flashcardArea = document.getElementById('study-flashcard-area');
    const bottomActions = document.querySelector('.flashcard-bottom-actions');

    if (flashcardArea) {
      flashcardArea.classList.toggle('card-flipped', isFlipped);
    }
    if (bottomActions) {
      bottomActions.classList.toggle('show', isFlipped);
    }
  },

  rateFlashcard(rating) {
    if (this._isSwitchingFlashcard) return;
    this.clearPerQuestionTimer();
    const session = this.activeSession;
    if (!session) return;
    const card = session.cards[session.currentIndex];
    if (!card) return;

    const snapshot = this._createStudyActionSnapshot(session, card);
    session.lastActionSnapshot = snapshot;

    session.flashcardHistory = session.flashcardHistory || {};
    const prevRating = session.flashcardHistory[session.currentIndex];
    const isCorrect = rating >= 3;

    if (prevRating !== undefined) {
      const wasCorrect = prevRating >= 3;
      if (wasCorrect) session.correctCount = Math.max(0, session.correctCount - 1);
      else session.incorrectCount = Math.max(0, session.incorrectCount - 1);
    }
    session.flashcardHistory[session.currentIndex] = rating;

    if (isCorrect) {
      sounds.playCorrect();
      session.correctCount++;
    } else {
      sounds.playIncorrect();
      session.incorrectCount++;
    }

    this._syncStudyUndoButtonUI(session);
    this._applyStudyAnswerPersistence(session, card, {
      isCorrect,
      rating,
      mode: 'flashcard',
      awaitDb: false,
      snapshot
    });

    this.saveActiveSessionState();

    const flashcardEl = document.getElementById('active-flashcard');
    session.currentIndex++;

    if (flashcardEl && session.currentIndex < session.cards.length) {
      flashcardEl.style.transition = 'none';
      flashcardEl.classList.remove('flipped', 'switching-out', 'switching-in-start');
      this.renderActiveStudyCard();
      flashcardEl.style.transform = 'translate3d(26px, 0, 0) scale(0.985) rotateY(0deg)';
      void flashcardEl.offsetWidth;
      flashcardEl.style.transition = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)';
      flashcardEl.style.transform = '';
      this._isSwitchingFlashcard = false;
    } else {
      this.renderActiveStudyCard();
    }
  },

  completeSession() {
    if (this._isCompletingSession) return;
    this._isCompletingSession = true;

    this.clearPerQuestionTimer();
    this.clearActiveSessionState();
    document.body.classList.remove('flashcard-active');
    const session = this.activeSession;
    if (!session) {
      this._isCompletingSession = false;
      return;
    }

    const isCram = Boolean(session.cramMode);
    const hasSrsRetry = !isCram && session.mode === 'srs' &&
      session.srsRetryCounts && Object.keys(session.srsRetryCounts).length > 0 &&
      Array.isArray(session.srsUniqueIds) && session.srsUniqueIds.length > 0;
    const total = isCram
      ? (Array.isArray(session.cramUniqueIds) && session.cramUniqueIds.length > 0 ? session.cramUniqueIds.length : session.cards.length)
      : (hasSrsRetry ? session.srsUniqueIds.length : session.cards.length);
    const correct = isCram
      ? (Array.isArray(session.cramMasteredIds) ? session.cramMasteredIds.length : session.correctCount)
      : (hasSrsRetry && Array.isArray(session.srsMasteredIds) ? session.srsMasteredIds.length : session.correctCount);
    const pct = total > 0 ? Math.min(100, Math.round((correct / total) * 100)) : 0;

    sounds.playFanfare();

    const modal = document.getElementById('modal-session-complete');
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
    if (this._batteryCountTimer) {
      clearInterval(this._batteryCountTimer);
      this._batteryCountTimer = null;
    }
    if (this._batterySegTimer) {
      clearInterval(this._batterySegTimer);
      this._batterySegTimer = null;
    }

    segments.forEach(s => {
      s.classList.remove('active', 'high', 'next-charging', 'unstable-pulse', 'reverse-wave');
    });
    if (resultContainer) {
      resultContainer.classList.remove('charged', 'overcharged');
    }
    if (modalBox) {
      modalBox.classList.remove('overcharged-pulse');
    }
    if (resultFill) {
      resultFill.style.width = '0%';
      resultFill.style.height = '0%';
    }
    if (resultPct) resultPct.textContent = '0%';
    if (resultBadge) resultBadge.style.display = 'none';

    if (ratioEl) {
      ratioEl.textContent = isCram
        ? `${correct} / ${total} câu đã thuộc (Ôn thi gấp)`
        : `${correct} / ${total} câu đúng`;
    }

    let message = 'Bạn đã hoàn thành phiên ôn tập xuất sắc!';
    if (pct < 60) message = 'Hãy tiếp tục kiên trì! Ôn lại các câu sai để ghi nhớ sâu hơn nhé.';
    else if (pct === 100) message = 'Hoàn hảo 100%! Trí nhớ của bạn đang hoạt động tuyệt vời!';
    if (msgEl) msgEl.textContent = message;

    if (typeof this.hideExamReviewSection === 'function') this.hideExamReviewSection();
    if (session.mode === 'exam' && typeof this.syncExamCompleteActions === 'function') {
      this.syncExamCompleteActions(session);
    }
    this.syncSessionCompleteAIExportAction?.(session);

    document.body.classList.add('modal-open');
    if (modal) modal.classList.add('show');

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

  // --- TOPIC PICKER MODAL (MODE 5: ÔN THEO MÔN & CHƯƠNG) ---
  async openTopicPickerModal(deckId = null, preselectedSubjectId = null) {
    this.currentDeckIdForTopic = deckId || null;
    this.selectedSubjectForTopicPicker = preselectedSubjectId || 'all';
    this.currentSubjectIdForTopic = preselectedSubjectId || null;
    if (!this.selectedTopicsForReview) this.selectedTopicsForReview = new Set();
    this.selectedTopicsForReview.clear();

    const modal = document.getElementById('modal-topic-picker');
    if (!modal) return;

    const modalBody = modal.querySelector('.modal-body');
    const modalFooter = modal.querySelector('.modal-footer');
    if (modalBody) {
      modalBody.innerHTML = `
        <div class="form-group" style="margin-bottom: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 8px; flex-wrap: wrap;">
            <label class="form-label" style="margin: 0; font-weight: 700;">1. Chọn Môn học:</label>
            <button type="button" class="btn btn-secondary" id="btn-topic-study-whole-subject" style="padding: 6px 14px; font-size: 0.82rem;">
              Ôn toàn bộ môn đang chọn
            </button>
          </div>
          <div id="topic-picker-subjects" style="display: flex; flex-wrap: wrap; gap: 8px;"></div>
        </div>
        <div class="form-group" style="margin-bottom: 12px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 8px;">
            <label class="form-label" style="margin: 0; font-weight: 700;">2. Chọn Chương / Chủ đề cần ôn:</label>
            <button type="button" class="btn btn-secondary" id="btn-topic-toggle-all" style="padding: 6px 14px; font-size: 0.82rem;">
              Chọn tất cả
            </button>
          </div>
          <div id="topic-picker-chips" class="topic-chips-container" style="max-height: 280px; overflow-y: auto; padding: 10px; border-radius: 16px; border: 1px solid var(--input-box-border, rgba(255,255,255,0.15)); min-height: 72px; display: flex; flex-wrap: wrap; gap: 8px; align-content: flex-start;"></div>
        </div>
        <label class="cram-toggle-row" for="topic-cram-mode-toggle">
          <input type="checkbox" switch id="topic-cram-mode-toggle" class="cram-mode-switch" ${this.cramModeEnabled ? 'checked' : ''}>
          <span>Ôn thi gấp (lặp câu sai trong phiên, giữ nguyên lịch SM-2)</span>
        </label>
        <div class="unseen-batch-group" data-scope="topic">
          <label class="unseen-batch-toggle" for="topic-unseen-only-toggle">
            <input type="checkbox" switch role="switch" id="topic-unseen-only-toggle" class="cram-mode-switch" data-change-action="toggle-unseen-batch" data-scope="topic">
            <span>Chỉ câu chưa học</span>
          </label>
          <div class="unseen-batch-sizes" role="group" aria-label="Số câu mỗi lượt">
            <button type="button" class="unseen-batch-pill" data-action="select-unseen-batch" data-scope="topic" data-val="30" aria-pressed="false">30</button>
            <button type="button" class="unseen-batch-pill active" data-action="select-unseen-batch" data-scope="topic" data-val="50" aria-pressed="true">50</button>
            <button type="button" class="unseen-batch-pill" data-action="select-unseen-batch" data-scope="topic" data-val="100" aria-pressed="false">100</button>
            <button type="button" class="unseen-batch-pill" data-action="select-unseen-batch" data-scope="topic" data-val="all" aria-pressed="false">Tất cả</button>
          </div>
        </div>
      `;
    }
    if (modalFooter) {
      modalFooter.innerHTML = `
        <button type="button" class="btn btn-secondary modal-close">Hủy</button>
        <button type="button" class="btn btn-primary" id="btn-topic-start-now">Bắt đầu ôn tập</button>
      `;
    }

    this._unseenBatchSizes = this._unseenBatchSizes || { free: '50', topic: '50', blind: '50' };
    this._unseenBatchSizes.topic = '50';
    this.syncUnseenBatchControlsUI('topic');
    this._showModal(modal);
    await this.renderTopicPickerModalContent();

    const wholeSubjBtn = document.getElementById('btn-topic-study-whole-subject');
    if (wholeSubjBtn) {
      wholeSubjBtn.onclick = () => {
        this._closeModal(modal);
        this.startSubjectSession(this.selectedSubjectForTopicPicker || 'all', 'srs');
      };
    }
    const toggleAllBtn = document.getElementById('btn-topic-toggle-all');
    if (toggleAllBtn) {
      toggleAllBtn.onclick = () => this.toggleAllTopicsInPicker();
    }
    const startNowBtn = document.getElementById('btn-topic-start-now');
    if (startNowBtn) {
      startNowBtn.onclick = () => this.startTopicReview();
    }
  },

  async renderTopicPickerModalContent() {
    const subjContainer = document.getElementById('topic-picker-subjects');
    const chipsContainer = document.getElementById('topic-picker-chips');
    if (!chipsContainer) return;

    const allCards = await db.getAllCards();
    const allDecks = await db.getAllDecks();
    const subjects = await db.getAllSubjects();

    const deckToSubj = new Map();
    allDecks.forEach(d => deckToSubj.set(String(d.id), d.subjectId || 'subj_unassigned'));

    const getCardSubjectId = (c) => {
      if (c.subjectId && c.subjectId !== 'subj_unassigned') return c.subjectId;
      return deckToSubj.get(String(c.deckId)) || c.subjectId || 'subj_unassigned';
    };

    const wholeSubjBtn = document.getElementById('btn-topic-study-whole-subject');
    if (wholeSubjBtn) {
      wholeSubjBtn.style.display = this.currentDeckIdForTopic ? 'none' : '';
    }

    const filteredCards = this.currentDeckIdForTopic
      ? allCards.filter(c => String(c.deckId) === String(this.currentDeckIdForTopic))
      : (this.selectedSubjectForTopicPicker === 'all'
        ? allCards
        : allCards.filter(c => getCardSubjectId(c) === this.selectedSubjectForTopicPicker));

    if (subjContainer) {
      if (this.currentDeckIdForTopic) {
        const activeDeck = allDecks.find(d => String(d.id) === String(this.currentDeckIdForTopic));
        const deckLabel = activeDeck?.name || 'Bộ thẻ đã chọn';
        subjContainer.innerHTML = `
          <span class="subject-filter-pill active" style="padding: 6px 14px; border-radius: 999px;">
            ${this._escapeHtml(deckLabel)} (${filteredCards.length})
          </span>
          <button type="button" class="subject-filter-pill" id="btn-topic-clear-deck-scope" style="padding: 6px 14px; border-radius: 999px; cursor: pointer;">
            Xem tất cả môn
          </button>
        `;
        const clearDeckBtn = subjContainer.querySelector('#btn-topic-clear-deck-scope');
        if (clearDeckBtn) {
          clearDeckBtn.onclick = async (ev) => {
            ev.stopPropagation();
            this.currentDeckIdForTopic = null;
            this.selectedTopicsForReview.clear();
            await this.renderTopicPickerModalContent();
          };
        }
      } else {
        const subjList = [
          { id: 'all', name: `Tất cả môn (${allCards.length})` },
          ...subjects.map(s => {
            const cnt = allCards.filter(c => getCardSubjectId(c) === s.id).length;
            return { id: s.id, name: `${s.name} (${cnt})` };
          })
        ];
        subjContainer.innerHTML = subjList.map(s => `
          <button type="button" class="subject-filter-pill ${String(this.selectedSubjectForTopicPicker) === String(s.id) ? 'active' : ''}" data-subj-id="${this._escapeHtml(String(s.id))}" style="padding: 6px 14px; border-radius: 999px; cursor: pointer;">
            ${this._escapeHtml(s.name)}
          </button>
        `).join('');

        subjContainer.querySelectorAll('button[data-subj-id]').forEach(btn => {
          btn.onclick = async (ev) => {
            ev.stopPropagation();
            this.selectedSubjectForTopicPicker = btn.getAttribute('data-subj-id') || 'all';
            this.selectedTopicsForReview.clear();
            await this.renderTopicPickerModalContent();
          };
        });
      }
    }

    const topicCounts = new Map();
    filteredCards.forEach(c => {
      const tName = String(c.topic || c.tag || 'Chương chung').trim() || 'Chương chung';
      topicCounts.set(tName, (topicCounts.get(tName) || 0) + 1);
    });

    if (topicCounts.size === 0) {
      const emptyMsg = this.currentDeckIdForTopic
        ? 'Bộ thẻ này hiện chưa có câu hỏi nào.'
        : 'Môn học này hiện chưa có câu hỏi nào.';
      chipsContainer.innerHTML = `<p style="color: var(--text-secondary); margin: 8px 4px;">${emptyMsg}</p>`;
      return;
    }

    if (this.selectedTopicsForReview.size === 0) {
      for (const tName of topicCounts.keys()) {
        this.selectedTopicsForReview.add(tName);
      }
    }

    chipsContainer.innerHTML = Array.from(topicCounts.entries()).map(([tName, cnt]) => {
      const isSelected = this.selectedTopicsForReview.has(tName);
      return `
        <button type="button" class="topic-chip ${isSelected ? 'selected' : ''}" data-topic-val="${this._escapeHtml(tName)}">
          <span>${this._escapeHtml(tName)}</span>
          <span class="topic-chip-count">${cnt} câu</span>
        </button>
      `;
    }).join('');

    chipsContainer.querySelectorAll('.topic-chip').forEach(chip => {
      chip.onclick = (ev) => {
        ev.stopPropagation();
        const val = chip.getAttribute('data-topic-val');
        if (!val) return;
        if (this.selectedTopicsForReview.has(val)) {
          this.selectedTopicsForReview.delete(val);
          chip.classList.remove('selected');
        } else {
          this.selectedTopicsForReview.add(val);
          chip.classList.add('selected');
        }
      };
    });
  },

  toggleAllTopicsInPicker() {
    const chips = document.querySelectorAll('#topic-picker-chips .topic-chip');
    if (chips.length === 0) return;
    const allSelected = Array.from(chips).every(c => this.selectedTopicsForReview.has(c.getAttribute('data-topic-val')));
    chips.forEach(chip => {
      const val = chip.getAttribute('data-topic-val');
      if (!val) return;
      if (!allSelected) {
        this.selectedTopicsForReview.add(val);
        chip.classList.add('selected');
      } else {
        this.selectedTopicsForReview.delete(val);
        chip.classList.remove('selected');
      }
    });
  },

  async startTopicReview(options = {}) {
    const allCards = await db.getAllCards();
    const allDecks = await db.getAllDecks();
    const deckToSubj = new Map();
    allDecks.forEach(d => deckToSubj.set(String(d.id), d.subjectId || 'subj_unassigned'));
    const getCardSubjectId = (c) => {
      if (c.subjectId && c.subjectId !== 'subj_unassigned') return c.subjectId;
      return deckToSubj.get(String(c.deckId)) || c.subjectId || 'subj_unassigned';
    };

    let candidateCards = this.currentDeckIdForTopic
      ? allCards.filter(c => String(c.deckId) === String(this.currentDeckIdForTopic))
      : (this.selectedSubjectForTopicPicker === 'all'
        ? allCards
        : allCards.filter(c => getCardSubjectId(c) === this.selectedSubjectForTopicPicker));

    const selectedTopics = Array.from(this.selectedTopicsForReview || []);
    if (selectedTopics.length === 0) {
      this.showToast('Vui lòng chọn ít nhất 1 chương để ôn tập!', 'warning');
      return;
    }
    const topicSet = new Set(selectedTopics.map(t => t.trim().toLowerCase()));
    candidateCards = candidateCards.filter(c => {
      const ct = String(c.topic || c.tag || 'Chương chung').trim().toLowerCase() || 'chương chung';
      return topicSet.has(ct);
    });

    if (!candidateCards || candidateCards.length === 0) {
      this.showToast('Không có câu hỏi nào trong mục đã chọn!', 'warning');
      return;
    }

    const topicUnseenEl = typeof document !== 'undefined' ? document.getElementById('topic-unseen-only-toggle') : null;
    const unseenOnly = options?.unseenOnly !== undefined ? Boolean(options.unseenOnly) : Boolean(topicUnseenEl?.checked);
    const batchSize = options?.batchSize !== undefined ? options.batchSize : (this._unseenBatchSizes?.topic ?? '50');
    let sessionCards;
    if (unseenOnly) {
      const filteredRes = this._applyUnseenBatchFilter(candidateCards, { unseenOnly: true, batchSize });
      if (filteredRes.emptyUnseen) {
        this.showToast('Đã học hết câu mới trong phạm vi này', 'info');
        return;
      }
      sessionCards = filteredRes.cards;
    } else {
      sessionCards = [...candidateCards];
      this._shuffleArray(sessionCards);
    }

    const modal = document.getElementById('modal-topic-picker');
    if (modal) this._closeModal(modal);

    const activeDeck = this.currentDeckIdForTopic
      ? allDecks.find(d => String(d.id) === String(this.currentDeckIdForTopic))
      : null;
    const deckName = activeDeck?.name || 'Bộ thẻ';
    const sessionTitle = this.currentDeckIdForTopic
      ? (selectedTopics.length === 1
        ? `Theo Chương • ${deckName}: ${selectedTopics[0]} (${sessionCards.length} câu)`
        : `Theo Chương • ${deckName} (${selectedTopics.length} chương • ${sessionCards.length} câu)`)
      : `5. Ôn Theo Chương (${selectedTopics.length} chương • ${sessionCards.length} câu)`;

    const isTopicCram = Boolean(document.getElementById('topic-cram-mode-toggle')?.checked ?? this.cramModeEnabled);
    this.activeSession = {
      mode: 'topic',
      deckId: this.currentDeckIdForTopic || null,
      subjectId: this.selectedSubjectForTopicPicker || 'all',
      title: sessionTitle,
      cards: sessionCards,
      currentIndex: 0,
      score: 0,
      correctCount: 0,
      incorrectCount: 0,
      blindMode: false,
      blindRevealed: false,
      userAnswers: {},
      answeredList: []
    };
    this._initCramSessionMeta(this.activeSession, isTopicCram);
    this._syncStudyUndoButtonUI(this.activeSession);

    this.navigateTo('study');
    return this.activeSession;
  },

  startTopicSession() {
    this.startTopicReview();
  },

  _filterCardsBySubject(cards, decks, subjectId) {
    const list = Array.isArray(cards) ? cards : [];
    if (!subjectId || subjectId === 'all') return list.slice();
    const deckToSubj = new Map();
    (decks || []).forEach(d => deckToSubj.set(String(d.id), d.subjectId || 'subj_unassigned'));
    return list.filter(c => {
      const resolved = (c.subjectId && c.subjectId !== 'subj_unassigned')
        ? c.subjectId
        : (deckToSubj.get(String(c.deckId)) || c.subjectId || 'subj_unassigned');
      return resolved === subjectId;
    });
  },

  _buildSubjectCardCounts(cards, decks) {
    const deckToSubj = new Map();
    (decks || []).forEach(d => deckToSubj.set(String(d.id), d.subjectId || 'subj_unassigned'));
    const counts = new Map();
    (cards || []).forEach(c => {
      const resolved = (c.subjectId && c.subjectId !== 'subj_unassigned')
        ? c.subjectId
        : (deckToSubj.get(String(c.deckId)) || c.subjectId || 'subj_unassigned');
      counts.set(resolved, (counts.get(resolved) || 0) + 1);
    });
    return counts;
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

  _requeueSessionCard(session, card, { retryKey = 'cramRetryCounts', maxRetries = 5 } = {}) {
    if (!session || !card) return false;
    const cards = session.cards || [];
    const curIdx = session.currentIndex || 0;
    for (let i = curIdx + 1; i < cards.length; i++) {
      if (cards[i] && cards[i].id === card.id) return false;
    }
    session[retryKey] = session[retryKey] || {};
    const retries = session[retryKey][card.id] || 0;
    if (retries >= maxRetries) return false;
    session[retryKey][card.id] = retries + 1;

    const insertAt = Math.min(cards.length, curIdx + 3);
    cards.splice(insertAt, 0, card);

    if (session.userAnswers) {
      const nextAnswers = {};
      Object.keys(session.userAnswers).forEach((k) => {
        const n = parseInt(k, 10);
        if (Number.isNaN(n)) return;
        nextAnswers[n >= insertAt ? n + 1 : n] = session.userAnswers[k];
      });
      session.userAnswers = nextAnswers;
    }
    if (session.cardShuffledOptions) {
      const nextShuffled = {};
      Object.keys(session.cardShuffledOptions).forEach((k) => {
        const n = parseInt(k, 10);
        if (Number.isNaN(n)) return;
        nextShuffled[n >= insertAt ? n + 1 : n] = session.cardShuffledOptions[k];
      });
      session.cardShuffledOptions = nextShuffled;
    }
    if (session.flashcardHistory) {
      const nextHist = {};
      Object.keys(session.flashcardHistory).forEach((k) => {
        const n = parseInt(k, 10);
        if (Number.isNaN(n)) return;
        nextHist[n >= insertAt ? n + 1 : n] = session.flashcardHistory[k];
      });
      session.flashcardHistory = nextHist;
    }
    return true;
  },

  _requeueCramCard(session, card) {
    if (!session || !session.cramMode || !card) return false;
    const maxRetries = Number.isFinite(session.maxCramRetries) ? session.maxCramRetries : 5;
    return this._requeueSessionCard(session, card, { retryKey: 'cramRetryCounts', maxRetries });
  },

  async _applyStudyAnswerPersistence(session, card, { isCorrect, rating, mode, awaitDb = true, snapshot = null } = {}) {
    if (!session || !card) return;
    if (session.cramMode) {
      session.cramUniqueIds = Array.isArray(session.cramUniqueIds)
        ? session.cramUniqueIds
        : Array.from(new Set((session.cards || []).map(c => c.id)));
      if (!session.cramUniqueIds.includes(card.id)) session.cramUniqueIds.push(card.id);
      session.cramMasteredIds = Array.isArray(session.cramMasteredIds) ? session.cramMasteredIds : [];

      let requeued = false;
      if (isCorrect) {
        if (!session.cramMasteredIds.includes(card.id)) {
          session.cramMasteredIds.push(card.id);
        }
      } else {
        requeued = this._requeueCramCard(session, card);
        if (requeued && snapshot) {
          const foundIdx = (session.cards || []).findIndex((c, idx) => idx > (session.currentIndex || 0) && c && c.id === card.id);
          if (foundIdx !== -1) {
            snapshot.requeuedAt = foundIdx;
            snapshot.requeuedRetryKey = 'cramRetryCounts';
          }
        }
      }

      this._syncCramBadgeUI(session);
      const counterEl = typeof document !== 'undefined' ? document.getElementById('study-counter') : null;
      if (counterEl) counterEl.textContent = `${(session.currentIndex || 0) + 1} / ${(session.cards || []).length}`;
      if (requeued && typeof this.showToast === 'function') {
        this.showToast('Ôn thi gấp: Câu sai sẽ lặp lại sau vài câu nữa (giữ nguyên lịch SM-2).', 'info');
      }

      // Strict SM-2 isolation: update card.stats & log activity without mutating card.srs
      card.stats = card.stats || {};
      card.stats.reviewsCount = (card.stats.reviewsCount || 0) + 1;
      if (isCorrect) {
        card.stats.correctCount = (card.stats.correctCount || 0) + 1;
      } else {
        card.stats.incorrectCount = (card.stats.incorrectCount || 0) + 1;
      }
      card.stats.lastReviewed = Date.now();

      if (typeof db !== 'undefined' && db) {
        const tasks = [];
        if (typeof db.saveCard === 'function') tasks.push(db.saveCard(card));
        if (typeof db.logReview === 'function') {
          tasks.push(
            Promise.resolve(db.logReview({
              deckId: card.deckId,
              cardId: card.id,
              rating,
              isCorrect,
              mode: 'cram',
              cramMode: true
            })).then((entry) => {
              if (snapshot && entry && entry.id !== undefined && entry.id !== null) {
                snapshot.logId = entry.id;
              }
              return entry;
            })
          );
        }
        if (awaitDb) {
          await Promise.all(tasks);
        } else {
          const pending = Promise.all(tasks).catch(err => console.error('Background cram save error:', err));
          if (snapshot) snapshot._pendingPersistence = pending;
        }
      }
      return;
    }

    const wasNewCard = !card.srs?.dueDate || card.srs.state === 'new';
    const nextSrs = SRS.calculateNext(card.srs, rating);
    card.srs = nextSrs;
    if (wasNewCard && typeof this.incrementNewCardsStudiedToday === 'function') {
      const cardSubjectId = card.subjectId || (session?.subjectId && session.subjectId !== 'all' ? session.subjectId : null);
      this.incrementNewCardsStudiedToday(new Date(), cardSubjectId);
    }
    card.stats = card.stats || {};
    card.stats.reviewsCount = (card.stats.reviewsCount || 0) + 1;
    if (isCorrect) {
      card.stats.correctCount = (card.stats.correctCount || 0) + 1;
    } else {
      card.stats.incorrectCount = (card.stats.incorrectCount || 0) + 1;
    }
    card.stats.lastReviewed = Date.now();

    if (session.mode === 'srs') {
      session.srsUniqueIds = Array.isArray(session.srsUniqueIds)
        ? session.srsUniqueIds
        : Array.from(new Set((session.cards || []).map(c => c.id)));
      if (!session.srsUniqueIds.includes(card.id)) session.srsUniqueIds.push(card.id);
      session.srsMasteredIds = Array.isArray(session.srsMasteredIds) ? session.srsMasteredIds : [];
      session.srsRetryCounts = session.srsRetryCounts || {};

      if (rating === 1) {
        const srsRequeued = this._requeueSessionCard(session, card, { retryKey: 'srsRetryCounts', maxRetries: 5 });
        if (srsRequeued && snapshot) {
          const foundIdx = (session.cards || []).findIndex((c, idx) => idx > (session.currentIndex || 0) && c && c.id === card.id);
          if (foundIdx !== -1) {
            snapshot.requeuedAt = foundIdx;
            snapshot.requeuedRetryKey = 'srsRetryCounts';
          }
        }
        const counterEl = typeof document !== 'undefined' ? document.getElementById('study-counter') : null;
        if (counterEl) counterEl.textContent = `${(session.currentIndex || 0) + 1} / ${(session.cards || []).length}`;
        if (srsRequeued && typeof this.showToast === 'function') {
          this.showToast('Câu sai sẽ lặp lại sau vài câu nữa để bạn ghim kiến thức.', 'info');
        }
      } else if (isCorrect) {
        if (!session.srsMasteredIds.includes(card.id)) {
          session.srsMasteredIds.push(card.id);
        }
      }
    }

    if (typeof db !== 'undefined' && db) {
      const tasks = [];
      if (typeof db.saveCard === 'function') tasks.push(db.saveCard(card));
      if (typeof db.logReview === 'function') {
        tasks.push(
          Promise.resolve(db.logReview({
            deckId: card.deckId,
            cardId: card.id,
            rating,
            isCorrect,
            mode: mode || session.mode
          })).then((entry) => {
            if (snapshot && entry && entry.id !== undefined && entry.id !== null) {
              snapshot.logId = entry.id;
            }
            return entry;
          })
        );
      }
      if (awaitDb) {
        await Promise.all(tasks);
      } else {
        const pending = Promise.all(tasks).catch(err => console.error('Background SRS save error:', err));
        if (snapshot) snapshot._pendingPersistence = pending;
      }
    }
  },

  // Right-pinned ✓/✕ lives in its own span so it never lands on an orphan line under $$...$$ math.
  _setOptionStatusIcon(btn) {
    const icon = btn.querySelector?.('.opt-status-icon');
    if (!icon) return;
    icon.textContent = btn.classList.contains('correct') ? '✓' : (btn.classList.contains('incorrect') ? '✕' : '');
  },

  // Keep the chip `.selected` state (what the user sees) and the selection Set (what counts cards) identical.
  _reconcileDeckSelectionFromDom(containerId, selectedDeckIds) {
    if (!(selectedDeckIds instanceof Set) || typeof document === 'undefined') return;
    const container = document.getElementById(containerId);
    if (!container || typeof container.querySelectorAll !== 'function') return;
    container.querySelectorAll('.modal-deck-chip').forEach((chip) => {
      const id = chip.dataset?.deckId;
      if (!id) return;
      if (chip.classList.contains('selected')) selectedDeckIds.add(String(id));
      else selectedDeckIds.delete(String(id));
    });
  },

  _getDecksForSubject(decks = [], subjectId = 'all') {
    const list = Array.isArray(decks) ? decks : [];
    const targetSubj = subjectId || 'all';
    if (targetSubj === 'all' || targetSubj === '__all__') return list.slice();
    return list.filter(d => (d.subjectId || 'subj_unassigned') === targetSubj);
  },

  _resolveScopedCards({
    allCards = [],
    decks = [],
    subjectId = 'all',
    scopeMode = 'subject',
    selectedDeckIds = null,
    lockedDeckId = null
  } = {}) {
    const list = Array.isArray(allCards) ? allCards : [];
    const targetSubj = subjectId || 'all';
    if (scopeMode === 'decks') {
      const deckSet = selectedDeckIds instanceof Set
        ? selectedDeckIds
        : new Set(Array.isArray(selectedDeckIds) ? selectedDeckIds.map(String) : []);
      if (deckSet.size === 0) return [];
      const deckList = Array.isArray(decks) ? decks : [];
      let allowedDeckIds = deckSet;
      if (targetSubj !== 'all' && targetSubj !== '__all__' && deckList.length > 0) {
        const subjDeckIds = new Set(this._getDecksForSubject(deckList, targetSubj).map(d => String(d.id)));
        allowedDeckIds = new Set([...deckSet].filter(id => subjDeckIds.has(id)));
      }
      return list.filter(c => allowedDeckIds.has(String(c.deckId)));
    }
    if (lockedDeckId) {
      return list.filter(c => String(c.deckId) === String(lockedDeckId));
    }
    if (targetSubj !== 'all' && targetSubj !== '__all__') {
      return this._filterCardsBySubject(list, decks || [], targetSubj);
    }
    return list.slice();
  },

  _syncScopeToggleButtons(toggleContainerId, scopeMode) {
    if (typeof document === 'undefined') return;
    const wrap = document.getElementById(toggleContainerId);
    if (!wrap || typeof wrap.querySelectorAll !== 'function') return;
    wrap.querySelectorAll('.scope-mode-btn').forEach((btn) => {
      const isMatch = (btn.dataset?.scope || 'subject') === scopeMode;
      btn.classList.toggle('active', isMatch);
      if (typeof btn.setAttribute === 'function') {
        btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
      }
    });
  },

  _renderModalDeckChips({
    containerId,
    decks = [],
    allCards = [],
    subjectId = 'all',
    selectedDeckIds = new Set(),
    action = '',
    toggleAllBtnId = ''
  } = {}) {
    const scopedDecks = this._getDecksForSubject(decks, subjectId);
    const scopedIdSet = new Set(scopedDecks.map(d => String(d.id)));
    if (selectedDeckIds instanceof Set) {
      for (const id of Array.from(selectedDeckIds)) {
        if (!scopedIdSet.has(String(id))) selectedDeckIds.delete(id);
      }
    }

    const counts = new Map();
    (allCards || []).forEach((c) => {
      const did = String(c.deckId || '');
      counts.set(did, (counts.get(did) || 0) + 1);
    });

    const container = typeof document !== 'undefined' ? document.getElementById(containerId) : null;
    if (container) {
      if (scopedDecks.length === 0) {
        container.innerHTML = '<p class="modal-deck-empty">Môn học này chưa có bộ thẻ nào.</p>';
      } else {
        const escape = typeof this._escapeHtml === 'function' ? (s) => this._escapeHtml(s) : (s) => String(s || '');
        container.innerHTML = scopedDecks.map((d) => {
          const did = String(d.id);
          const isSel = selectedDeckIds instanceof Set && selectedDeckIds.has(did);
          const cnt = counts.get(did) || 0;
          return `
            <button type="button" class="topic-chip modal-deck-chip ${isSel ? 'selected' : ''}" role="checkbox" aria-checked="${isSel ? 'true' : 'false'}" data-action="${escape(action)}" data-deck-id="${escape(did)}">
              <span>${escape(d.name || 'Bộ thẻ')}</span>
              <span class="topic-chip-count">${cnt} câu</span>
            </button>
          `;
        }).join('');
      }
    }

    const toggleAllBtn = toggleAllBtnId && typeof document !== 'undefined' ? document.getElementById(toggleAllBtnId) : null;
    if (toggleAllBtn) {
      const allSel = scopedDecks.length > 0 && scopedDecks.every(d => selectedDeckIds instanceof Set && selectedDeckIds.has(String(d.id)));
      toggleAllBtn.textContent = allSel ? 'Bỏ chọn tất cả' : 'Chọn tất cả';
      toggleAllBtn.disabled = scopedDecks.length === 0;
    }
  },

  _syncStartButtonState(btnId, available) {
    if (typeof document === 'undefined' || !btnId) return;
    const btn = document.getElementById(btnId);
    if (!btn) return;
    const isEmpty = (available || 0) <= 0;
    btn.disabled = isEmpty;
    if (typeof btn.setAttribute === 'function') {
      btn.setAttribute('aria-disabled', isEmpty ? 'true' : 'false');
    }
  },

  _getSprintAvailableCards() {
    const cache = this._sprintModalCache || {};
    const cards = (this.currentDeckIdForSprint && this.sprintScopeMode !== 'decks')
      ? (cache.deckCards || cache.allCards || [])
      : (cache.allCards || []);
    return this._resolveScopedCards({
      allCards: cards,
      decks: cache.decks || [],
      subjectId: this.selectedSprintSubjectId || 'all',
      scopeMode: this.sprintScopeMode || 'subject',
      selectedDeckIds: this.selectedSprintDeckIds,
      lockedDeckId: this.currentDeckIdForSprint
    });
  },

  _getSprintAvailableCount(subjectId = null) {
    if (subjectId !== null && subjectId !== undefined && this.sprintScopeMode !== 'decks') {
      const cache = this._sprintModalCache || {};
      const cards = this.currentDeckIdForSprint
        ? (cache.deckCards || cache.allCards || [])
        : (cache.allCards || []);
      const targetSubj = subjectId || 'all';
      if (targetSubj === 'all') return cards.length;
      if (!this.currentDeckIdForSprint && cache.countsBySubject instanceof Map && cache.countsBySubject.has(targetSubj)) {
        return cache.countsBySubject.get(targetSubj) || 0;
      }
      return this._filterCardsBySubject(cards, cache.decks || [], targetSubj).length;
    }
    return this._getSprintAvailableCards().length;
  },

  _syncSprintCountUI() {
    this._reconcileDeckSelectionFromDom('sprint-deck-chips', this.selectedSprintDeckIds);
    const available = this._getSprintAvailableCount();
    const maxAllowed = Math.max(1, available);

    const availEl = document.getElementById('sprint-available-count');
    if (availEl) availEl.textContent = `Khả dụng: ${available} câu hỏi`;

    const allNumEl = document.getElementById('sprint-all-count-num');
    if (allNumEl) allNumEl.textContent = String(available);

    const optAll = document.getElementById('sprint-count-option-all');
    if (optAll && optAll.dataset) {
      optAll.dataset.label = 'Tất cả (' + available + ' câu)';
    }

    const customInput = document.getElementById('sprint-custom-count-input');
    if (customInput) {
      customInput.min = '1';
      customInput.max = String(maxAllowed);
      const parsed = parseInt(customInput.value, 10);
      const clamped = Number.isFinite(parsed)
        ? Math.max(1, Math.min(maxAllowed, parsed))
        : Math.min(maxAllowed, 15);
      customInput.value = String(clamped);
      this.syncNumberStepper?.(customInput);
    }

    const maxHint = document.getElementById('sprint-custom-count-max-hint');
    if (maxHint) maxHint.textContent = `Tối đa ${available} câu`;

    if (this.selectedSprintCountMode === 'all') {
      const labelEl = document.getElementById('sprint-count-dropdown-label');
      if (labelEl) labelEl.textContent = `Tất cả (${available} câu)`;
    }

    this._syncStartButtonState('btn-sprint-start', available);
  },

  _getBlindAvailableCards() {
    const cache = this._blindModalCache || {};
    return this._resolveScopedCards({
      allCards: cache.allCards || [],
      decks: cache.decks || [],
      subjectId: this.selectedBlindSubjectId || 'all',
      scopeMode: this.blindScopeMode || 'subject',
      selectedDeckIds: this.selectedBlindDeckIds
    });
  },

  _syncBlindCountUI() {
    this._reconcileDeckSelectionFromDom('blind-deck-chips', this.selectedBlindDeckIds);
    const available = this._getBlindAvailableCards().length;
    const maxAllowed = Math.max(1, available);

    const availEl = document.getElementById('blind-available-count');
    if (availEl) availEl.textContent = `Khả dụng: ${available} câu hỏi`;

    const allNumEl = document.getElementById('blind-all-count-num');
    if (allNumEl) allNumEl.textContent = String(available);

    const optAll = document.getElementById('blind-count-option-all');
    if (optAll && optAll.dataset) {
      optAll.dataset.label = 'Tất cả (' + available + ' câu)';
    }

    const customInput = document.getElementById('blind-custom-count-input');
    if (customInput) {
      customInput.min = '1';
      customInput.max = String(maxAllowed);
      const parsed = parseInt(customInput.value, 10);
      const clamped = Number.isFinite(parsed)
        ? Math.max(1, Math.min(maxAllowed, parsed))
        : Math.min(maxAllowed, 20);
      customInput.value = String(clamped);
      this.syncNumberStepper?.(customInput);
    }

    const maxHint = document.getElementById('blind-custom-count-max-hint');
    if (maxHint) maxHint.textContent = `Tối đa ${available} câu`;

    if ((this.selectedBlindCountMode || 'all') === 'all') {
      const labelEl = document.getElementById('blind-count-dropdown-label');
      if (labelEl) labelEl.textContent = `Tất cả (${available} câu)`;
    }

    this._syncStartButtonState('btn-blind-start', available);
  },

  // --- FREE PRACTICE LAUNCH MODAL (MODE 1) ---
  _getFreeModalFilteredCards() {
    const cache = this._freeModalCache || {};
    const allCards = Array.isArray(cache.allCards) ? cache.allCards : [];
    const decks = Array.isArray(cache.decks) ? cache.decks : [];
    const selectedDeck = this.selectedFreeDeckId || 'all';
    const selectedSubj = this.selectedFreeSubjectId || 'all';

    let filteredCards = allCards;
    if (selectedDeck && selectedDeck !== 'all') {
      filteredCards = allCards.filter((c) => String(c.deckId) === String(selectedDeck));
    } else if (selectedSubj && selectedSubj !== 'all') {
      const subjectDeckIds = new Set(
        decks
          .filter((d) => (d.subjectId || 'subj_unassigned') === selectedSubj)
          .map((d) => String(d.id))
      );
      filteredCards = allCards.filter((c) => {
        const cardSubj = c.subjectId || 'subj_unassigned';
        return cardSubj === selectedSubj || subjectDeckIds.has(String(c.deckId));
      });
    }
    const unseenCards = filteredCards.filter((c) => this.isCardUnseen(c));
    return { filteredCards, unseenCards };
  },

  _renderFreeSubjectDropdown() {
    if (typeof document === 'undefined') return;
    const cache = this._freeModalCache || {};
    const subjects = Array.isArray(cache.subjects) ? cache.subjects : [];
    const allCards = Array.isArray(cache.allCards) ? cache.allCards : [];
    const countsBySubject = cache.countsBySubject || new Map();
    const selectedId = this.selectedFreeSubjectId || 'all';
    const matchedSubj = selectedId === 'all' ? null : subjects.find((s) => String(s.id) === String(selectedId));
    const esc = (v) => (typeof this._escapeHtml === 'function' ? this._escapeHtml(v) : String(v ?? ''));
    const globeSvg = typeof this.getMonoSvg === 'function' ? this.getMonoSvg('globe') : '';

    const menuEl = document.getElementById('free-subject-dropdown-menu');
    if (menuEl) {
      const allBtn = `
        <button type="button" class="cyber-dropdown-item${selectedId === 'all' ? ' active' : ''}" data-action="select-free-subject" data-subject-id="all" data-label="Tất cả môn">
          <span>${globeSvg} Tất cả môn</span><span style="opacity:0.75;font-size:0.78rem;">(${allCards.length})</span>
        </button>
      `;
      const subjBtns = subjects.map((s) => {
        const isActive = String(s.id) === String(selectedId);
        const count = typeof countsBySubject.get === 'function' ? (countsBySubject.get(s.id) ?? 0) : (countsBySubject[s.id] ?? 0);
        const iconHtml = typeof this.renderSubjectIcon === 'function' ? this.renderSubjectIcon(s.icon) : '';
        return `
          <button type="button" class="cyber-dropdown-item${isActive ? ' active' : ''}" data-action="select-free-subject" data-subject-id="${esc(s.id)}" data-label="${esc(s.name)}">
            <span>${iconHtml} ${esc(s.name)}</span><span style="opacity:0.75;font-size:0.78rem;">(${count})</span>
          </button>
        `;
      }).join('');
      menuEl.innerHTML = allBtn + subjBtns;
    }

    const selectEl = document.getElementById('free-subject-select');
    if (selectEl) {
      selectEl.innerHTML = `<option value="all">Tất cả môn</option>` +
        subjects.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
      selectEl.value = selectedId;
    }

    const iconEl = document.getElementById('free-subject-dropdown-icon');
    if (iconEl) {
      iconEl.innerHTML = selectedId === 'all'
        ? globeSvg
        : (typeof this.renderSubjectIcon === 'function' ? this.renderSubjectIcon(matchedSubj?.icon) : '');
    }

    const labelEl = document.getElementById('free-subject-dropdown-label');
    if (labelEl) {
      labelEl.textContent = selectedId === 'all' ? 'Tất cả môn' : (matchedSubj?.name || 'Tất cả môn');
    }
  },

  _renderFreeDeckDropdown() {
    if (typeof document === 'undefined') return;
    const cache = this._freeModalCache || {};
    const decks = Array.isArray(cache.decks) ? cache.decks : [];
    const allCards = Array.isArray(cache.allCards) ? cache.allCards : [];
    const selectedSubj = this.selectedFreeSubjectId || 'all';
    const filteredDecks = selectedSubj === 'all'
      ? decks
      : decks.filter((d) => (d.subjectId || 'subj_unassigned') === selectedSubj);

    if (this.selectedFreeDeckId && this.selectedFreeDeckId !== 'all') {
      const stillExists = filteredDecks.some((d) => String(d.id) === String(this.selectedFreeDeckId));
      if (!stillExists) this.selectedFreeDeckId = 'all';
    }
    const selectedDeckId = this.selectedFreeDeckId || 'all';
    const matchedDeck = selectedDeckId === 'all'
      ? null
      : filteredDecks.find((d) => String(d.id) === String(selectedDeckId));

    const countByDeck = new Map();
    allCards.forEach((c) => {
      const key = String(c.deckId || '');
      countByDeck.set(key, (countByDeck.get(key) || 0) + 1);
    });
    const scopeTotal = selectedSubj === 'all'
      ? allCards.length
      : filteredDecks.reduce((sum, d) => sum + (countByDeck.get(String(d.id)) || 0), 0);

    const esc = (v) => (typeof this._escapeHtml === 'function' ? this._escapeHtml(v) : String(v ?? ''));
    const menuEl = document.getElementById('free-deck-dropdown-menu');
    if (menuEl) {
      const allBtn = `
        <button type="button" class="cyber-dropdown-item${selectedDeckId === 'all' ? ' active' : ''}" data-action="select-free-deck" data-deck-id="all" data-label="Tất cả bộ thẻ">
          <span>Tất cả bộ thẻ</span><span style="opacity:0.75;font-size:0.78rem;">(${scopeTotal})</span>
        </button>
      `;
      const deckBtns = filteredDecks.map((d) => {
        const isActive = String(d.id) === String(selectedDeckId);
        const count = countByDeck.get(String(d.id)) || 0;
        return `
          <button type="button" class="cyber-dropdown-item${isActive ? ' active' : ''}" data-action="select-free-deck" data-deck-id="${esc(d.id)}" data-label="${esc(d.name)}">
            <span>${esc(d.name)}</span><span style="opacity:0.75;font-size:0.78rem;">(${count})</span>
          </button>
        `;
      }).join('');
      menuEl.innerHTML = allBtn + deckBtns;
    }

    const selectEl = document.getElementById('free-deck-select');
    if (selectEl) {
      selectEl.innerHTML = `<option value="all">Tất cả bộ thẻ</option>` +
        filteredDecks.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('');
      selectEl.value = selectedDeckId;
    }

    const labelEl = document.getElementById('free-deck-dropdown-label');
    if (labelEl) {
      labelEl.textContent = selectedDeckId === 'all' ? 'Tất cả bộ thẻ' : (matchedDeck?.name || 'Tất cả bộ thẻ');
    }
  },

  _syncFreeAvailableCountUI() {
    if (typeof document === 'undefined') return;
    const { filteredCards, unseenCards } = this._getFreeModalFilteredCards();
    const freeUnseenToggle = document.getElementById('free-unseen-only-toggle');
    const unseenOnly = Boolean(freeUnseenToggle?.checked);

    const availEl = document.getElementById('free-available-count');
    if (availEl) {
      availEl.textContent = unseenOnly
        ? `Khả dụng: ${unseenCards.length} câu chưa học (trong ${filteredCards.length} câu hỏi)`
        : `Khả dụng: ${filteredCards.length} câu hỏi • Chưa học: ${unseenCards.length} câu`;
    }
    this._syncStartButtonState?.('btn-free-start', unseenOnly ? unseenCards.length : filteredCards.length);
  },

  toggleFreeSubjectDropdown(e) {
    if (typeof this._toggleModalCyberDropdownById === 'function') {
      this._toggleModalCyberDropdownById('free-subject-dropdown-wrap', e);
    } else if (typeof this._toggleCyberDropdownById === 'function') {
      this._toggleCyberDropdownById('free-subject-dropdown-wrap', e);
    }
  },

  selectFreeSubject(subjectId, label) {
    const targetSubj = subjectId || 'all';
    this.selectedFreeSubjectId = targetSubj;
    this.selectedFreeDeckId = 'all';
    this.currentDeckIdForFree = null;

    this._renderFreeSubjectDropdown();
    if (label && targetSubj !== 'all' && typeof document !== 'undefined') {
      const labelEl = document.getElementById('free-subject-dropdown-label');
      if (labelEl) labelEl.textContent = label;
    }
    this._renderFreeDeckDropdown();
    this._syncFreeAvailableCountUI();
    this.closeAllCyberDropdowns?.();
  },

  toggleFreeDeckDropdown(e) {
    if (typeof this._toggleModalCyberDropdownById === 'function') {
      this._toggleModalCyberDropdownById('free-deck-dropdown-wrap', e);
    } else if (typeof this._toggleCyberDropdownById === 'function') {
      this._toggleCyberDropdownById('free-deck-dropdown-wrap', e);
    }
  },

  selectFreeDeck(deckId, label) {
    const targetDeck = deckId || 'all';
    this.selectedFreeDeckId = targetDeck;
    this.currentDeckIdForFree = targetDeck === 'all' ? null : targetDeck;

    this._renderFreeDeckDropdown();
    if (label && targetDeck !== 'all' && typeof document !== 'undefined') {
      const labelEl = document.getElementById('free-deck-dropdown-label');
      if (labelEl) labelEl.textContent = label;
    }
    this._syncFreeAvailableCountUI();
    this.closeAllCyberDropdowns?.();
  },

  async openFreeModal(deckId = null) {
    let subjects = [];
    let decks = [];
    let allCards = [];
    if (typeof db !== 'undefined' && db) {
      [subjects, decks, allCards] = await Promise.all([
        typeof db.getAllSubjects === 'function' ? db.getAllSubjects() : [],
        typeof db.getAllDecks === 'function' ? db.getAllDecks() : [],
        typeof db.getAllCards === 'function'
          ? db.getAllCards()
          : (deckId && typeof db.getCardsByDeck === 'function' ? db.getCardsByDeck(deckId) : [])
      ]);
    }
    subjects = Array.isArray(subjects) ? subjects : [];
    decks = Array.isArray(decks) ? decks : [];
    allCards = Array.isArray(allCards) ? allCards : [];

    const countsBySubject = this._buildSubjectCardCounts(allCards, decks);
    this._freeModalCache = { subjects, decks, allCards, countsBySubject };

    if (deckId) {
      const matchedDeck = decks.find((d) => String(d.id) === String(deckId));
      this.selectedFreeSubjectId = matchedDeck ? (matchedDeck.subjectId || 'subj_unassigned') : 'all';
      this.selectedFreeDeckId = String(deckId);
      this.currentDeckIdForFree = String(deckId);
    } else {
      this.selectedFreeSubjectId = 'all';
      this.selectedFreeDeckId = 'all';
      this.currentDeckIdForFree = null;
    }

    const freeUnseenToggle = typeof document !== 'undefined' ? document.getElementById('free-unseen-only-toggle') : null;
    if (freeUnseenToggle) freeUnseenToggle.checked = false;
    this._unseenBatchSizes = this._unseenBatchSizes || { free: '50', topic: '50', blind: '50' };
    this._unseenBatchSizes.free = '50';

    this._renderFreeSubjectDropdown();
    this._renderFreeDeckDropdown();
    this.syncUnseenBatchControlsUI('free');
    this._syncFreeAvailableCountUI();

    const modal = typeof document !== 'undefined' ? document.getElementById('modal-free-setup') : null;
    if (modal && typeof this._showModal === 'function') this._showModal(modal);
  },

  async startFreeFromModal() {
    const freeUnseenEl = typeof document !== 'undefined' ? document.getElementById('free-unseen-only-toggle') : null;
    const unseenOnly = Boolean(freeUnseenEl?.checked);
    const batchSize = this._unseenBatchSizes?.free ?? '50';
    const subjSelectVal = typeof document !== 'undefined' ? document.getElementById('free-subject-select')?.value : '';
    const deckSelectVal = typeof document !== 'undefined' ? document.getElementById('free-deck-select')?.value : '';
    const rawSubj = this.selectedFreeSubjectId || subjSelectVal || 'all';
    const rawDeck = this.selectedFreeDeckId || this.currentDeckIdForFree || deckSelectVal || 'all';
    const deckId = rawDeck && rawDeck !== 'all' ? rawDeck : null;
    const subjectId = rawSubj && rawSubj !== 'all' ? rawSubj : null;

    const res = await this.startSession(deckId, 'free', { subjectId, unseenOnly, batchSize });
    if (res === null || res === undefined) return res;
    const modal = typeof document !== 'undefined' ? document.getElementById('modal-free-setup') : null;
    if (modal && typeof this._closeModal === 'function') this._closeModal(modal);
    return res;
  },

  // --- BLIND RECALL MODAL (MODE 6) ---
  async openBlindModal(deckId = null) {
    if (deckId) {
      return this.startBlindMode({ deckId });
    }
    let subjects = [];
    let decks = [];
    let allCards = [];
    if (typeof db !== 'undefined' && db) {
      [subjects, decks, allCards] = await Promise.all([
        typeof db.getAllSubjects === 'function' ? db.getAllSubjects() : [],
        typeof db.getAllDecks === 'function' ? db.getAllDecks() : [],
        typeof db.getAllCards === 'function' ? db.getAllCards() : []
      ]);
    }
    subjects = Array.isArray(subjects) ? subjects : [];
    decks = Array.isArray(decks) ? decks : [];
    allCards = Array.isArray(allCards) ? allCards : [];

    const countsBySubject = this._buildSubjectCardCounts(allCards, decks);
    this._blindModalCache = { subjects, decks, allCards, countsBySubject };
    this.selectedBlindSubjectId = 'all';
    this.blindScopeMode = 'subject';
    this.selectedBlindDeckIds = new Set();
    this.selectedBlindCountMode = 'all';

    this._renderModalSubjectDropdown?.({
      menuId: 'blind-subject-dropdown-menu',
      selectId: 'blind-subject-select',
      iconId: 'blind-subject-dropdown-icon',
      labelId: 'blind-subject-dropdown-label',
      action: 'select-blind-subject',
      subjects,
      selectedSubjectId: 'all',
      countsBySubject,
      totalCount: allCards.length
    });

    this._syncScopeToggleButtons('blind-scope-toggle', 'subject');
    const deckPickerWrap = document.getElementById('blind-deck-picker-wrap');
    if (deckPickerWrap) deckPickerWrap.hidden = true;
    this._renderModalDeckChips({
      containerId: 'blind-deck-chips',
      decks,
      allCards,
      subjectId: 'all',
      selectedDeckIds: this.selectedBlindDeckIds,
      action: 'toggle-blind-deck',
      toggleAllBtnId: 'btn-blind-toggle-all-decks'
    });

    const countSelect = document.getElementById('blind-card-count');
    if (countSelect) countSelect.value = 'all';
    const countMenu = document.getElementById('blind-count-dropdown-menu');
    if (countMenu) {
      countMenu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', String(item.dataset.val) === 'all');
      });
    }
    const customRow = document.getElementById('blind-custom-count-row');
    if (customRow) customRow.hidden = true;

    const cramToggle = document.getElementById('blind-cram-mode-toggle');
    if (cramToggle) cramToggle.checked = Boolean(this.cramModeEnabled);

    const blindUnseenToggle = document.getElementById('blind-unseen-only-toggle');
    if (blindUnseenToggle) blindUnseenToggle.checked = false;
    this._unseenBatchSizes = this._unseenBatchSizes || { free: '50', topic: '50', blind: '50' };
    this._unseenBatchSizes.blind = '50';
    this.syncUnseenBatchControlsUI('blind');

    this._syncBlindCountUI();

    const modal = document.getElementById('modal-blind-setup');
    if (modal) this._showModal(modal);
    if (typeof this.initNumberSteppers === 'function' && modal) this.initNumberSteppers(modal);
  },

  toggleBlindSubjectDropdown(e) {
    if (typeof this._toggleModalCyberDropdownById === 'function') {
      this._toggleModalCyberDropdownById('blind-subject-dropdown-wrap', e);
    } else {
      this._toggleCyberDropdownById('blind-subject-dropdown-wrap', e);
    }
  },

  selectBlindSubject(subjectId, label) {
    const targetSubj = subjectId || 'all';
    this.selectedBlindSubjectId = targetSubj;

    const select = document.getElementById('blind-subject-select');
    if (select) select.value = targetSubj;

    const cache = this._blindModalCache || {};
    const matchedSubj = (cache.subjects || []).find(s => String(s.id) === String(targetSubj));

    const iconEl = document.getElementById('blind-subject-dropdown-icon');
    if (iconEl) {
      iconEl.innerHTML = targetSubj === 'all'
        ? (typeof this.getMonoSvg === 'function' ? this.getMonoSvg('globe') : '')
        : (typeof this.renderSubjectIcon === 'function' ? this.renderSubjectIcon(matchedSubj?.icon) : '');
    }

    const labelEl = document.getElementById('blind-subject-dropdown-label');
    if (labelEl) {
      labelEl.textContent = label || matchedSubj?.name || (targetSubj === 'all' ? 'Tất cả môn học' : 'Chưa phân loại');
    }

    const menu = document.getElementById('blind-subject-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const isActive = item.dataset.subjectId === targetSubj;
        item.classList.toggle('active', isActive);
        item.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
    }

    if (!(this.selectedBlindDeckIds instanceof Set)) this.selectedBlindDeckIds = new Set();
    this._renderModalDeckChips({
      containerId: 'blind-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: targetSubj,
      selectedDeckIds: this.selectedBlindDeckIds,
      action: 'toggle-blind-deck',
      toggleAllBtnId: 'btn-blind-toggle-all-decks'
    });

    this._syncBlindCountUI();
    this.closeAllCyberDropdowns();
  },

  setBlindScope(scope) {
    const nextScope = scope === 'decks' ? 'decks' : 'subject';
    this.blindScopeMode = nextScope;
    this._syncScopeToggleButtons('blind-scope-toggle', nextScope);
    const wrap = document.getElementById('blind-deck-picker-wrap');
    if (wrap) wrap.hidden = (nextScope !== 'decks');
    const cache = this._blindModalCache || {};
    if (!(this.selectedBlindDeckIds instanceof Set)) this.selectedBlindDeckIds = new Set();
    this._renderModalDeckChips({
      containerId: 'blind-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: this.selectedBlindSubjectId || 'all',
      selectedDeckIds: this.selectedBlindDeckIds,
      action: 'toggle-blind-deck',
      toggleAllBtnId: 'btn-blind-toggle-all-decks'
    });
    this._syncBlindCountUI();
  },

  toggleBlindDeck(deckId) {
    if (!deckId) return;
    if (!(this.selectedBlindDeckIds instanceof Set)) this.selectedBlindDeckIds = new Set();
    const key = String(deckId);
    if (this.selectedBlindDeckIds.has(key)) {
      this.selectedBlindDeckIds.delete(key);
    } else {
      this.selectedBlindDeckIds.add(key);
    }
    const cache = this._blindModalCache || {};
    this._renderModalDeckChips({
      containerId: 'blind-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: this.selectedBlindSubjectId || 'all',
      selectedDeckIds: this.selectedBlindDeckIds,
      action: 'toggle-blind-deck',
      toggleAllBtnId: 'btn-blind-toggle-all-decks'
    });
    this._syncBlindCountUI();
  },

  toggleAllBlindDecks() {
    const cache = this._blindModalCache || {};
    const scopedDecks = this._getDecksForSubject(cache.decks || [], this.selectedBlindSubjectId || 'all');
    if (!(this.selectedBlindDeckIds instanceof Set)) this.selectedBlindDeckIds = new Set();
    const allSelected = scopedDecks.length > 0 && scopedDecks.every(d => this.selectedBlindDeckIds.has(String(d.id)));
    if (allSelected) {
      scopedDecks.forEach(d => this.selectedBlindDeckIds.delete(String(d.id)));
    } else {
      scopedDecks.forEach(d => this.selectedBlindDeckIds.add(String(d.id)));
    }
    this._renderModalDeckChips({
      containerId: 'blind-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: this.selectedBlindSubjectId || 'all',
      selectedDeckIds: this.selectedBlindDeckIds,
      action: 'toggle-blind-deck',
      toggleAllBtnId: 'btn-blind-toggle-all-decks'
    });
    this._syncBlindCountUI();
  },

  toggleBlindCountDropdown(e) {
    if (typeof this._toggleModalCyberDropdownById === 'function') {
      this._toggleModalCyberDropdownById('blind-count-dropdown-wrap', e);
    } else {
      this._toggleCyberDropdownById('blind-count-dropdown-wrap', e);
    }
  },

  selectBlindCardCount(val, label) {
    const modeVal = String(val);
    this.selectedBlindCountMode = modeVal;

    const select = document.getElementById('blind-card-count');
    if (select) select.value = modeVal;

    const menu = document.getElementById('blind-count-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', String(item.dataset.val) === modeVal);
      });
    }

    const available = this._getBlindAvailableCards().length;
    const labelEl = document.getElementById('blind-count-dropdown-label');
    if (labelEl) {
      if (modeVal === 'all') {
        labelEl.textContent = `Tất cả (${available} câu)`;
      } else if (modeVal === 'custom') {
        labelEl.textContent = 'Tùy chỉnh số câu...';
      } else {
        labelEl.textContent = label || `${modeVal} câu`;
      }
    }

    const customRow = document.getElementById('blind-custom-count-row');
    if (customRow) customRow.hidden = (modeVal !== 'custom');

    if (modeVal === 'custom') {
      const customInput = document.getElementById('blind-custom-count-input');
      if (customInput) {
        const maxAllowed = Math.max(1, available);
        const parsed = parseInt(customInput.value, 10);
        const clamped = Number.isFinite(parsed)
          ? Math.max(1, Math.min(maxAllowed, parsed))
          : Math.min(maxAllowed, 20);
        customInput.min = '1';
        customInput.max = String(maxAllowed);
        customInput.value = String(clamped);
        this.syncNumberStepper?.(customInput);
        customInput.focus?.();
      }
    }

    this.closeAllCyberDropdowns();
  },

  async startBlindMode(arg = {}) {
    let deckId = null;
    let subjectId = null;
    let deckIds = null;
    let count = 'all';
    if (typeof arg === 'string') {
      subjectId = arg;
    } else if (arg && typeof arg === 'object') {
      deckId = arg.deckId ?? null;
      subjectId = arg.subjectId ?? null;
      deckIds = Array.isArray(arg.deckIds) ? arg.deckIds : null;
      if (arg.count !== undefined) count = arg.count;
    }

    const fromModal = !deckId && (!arg || typeof arg !== 'object' || (arg.subjectId === undefined && arg.deckIds === undefined));
    if (fromModal) {
      subjectId = document.getElementById('blind-subject-select')?.value || this.selectedBlindSubjectId || 'all';
      if (this.blindScopeMode === 'decks') {
        deckIds = Array.from(this.selectedBlindDeckIds || []);
      }
      const available = this._getBlindAvailableCards().length;
      if (available <= 0) {
        this.showToast?.('Không có câu hỏi khả dụng! Hãy chọn môn học hoặc ít nhất 1 bộ thẻ có câu hỏi.', 'warning');
        return;
      }
      const rawMode = document.getElementById('blind-card-count')?.value || this.selectedBlindCountMode || 'all';
      if (rawMode === 'all') {
        count = 'all';
      } else if (rawMode === 'custom') {
        const parsed = parseInt(document.getElementById('blind-custom-count-input')?.value || '', 10);
        count = Number.isFinite(parsed) ? Math.max(1, Math.min(available, parsed)) : Math.min(available, 20);
      } else {
        const parsed = parseInt(rawMode, 10);
        count = Number.isFinite(parsed) && parsed > 0 ? Math.min(available, parsed) : 'all';
      }
    } else if (!deckId && !subjectId) {
      subjectId = document.getElementById('blind-subject-select')?.value || this.selectedBlindSubjectId || 'all';
    }
    if (!subjectId) subjectId = 'all';

    const cramToggle = document.getElementById('blind-cram-mode-toggle');
    const cramMode = cramToggle ? Boolean(cramToggle.checked) : Boolean(this.cramModeEnabled);

    const blindUnseenEl = typeof document !== 'undefined' ? document.getElementById('blind-unseen-only-toggle') : null;
    const unseenOnly = arg?.unseenOnly !== undefined ? Boolean(arg.unseenOnly) : Boolean(blindUnseenEl?.checked);
    const batchSize = arg?.batchSize !== undefined ? arg.batchSize : (this._unseenBatchSizes?.blind ?? '50');

    const res = await this.startSession(deckId, 'blind', { subjectId, deckIds, count, cramMode, unseenOnly, batchSize });
    if (res === null) return null;
    const modal = document.getElementById('modal-blind-setup');
    if (modal) this._closeModal(modal);
    return res;
  },

  // --- SPRINT CRAM MODAL (MODE 7) ---
  async openSprintModal(deckId = null) {
    this.currentDeckIdForSprint = deckId;
    this.selectedSprintCountMode = '15';

    let subjects = [];
    let decks = [];
    let allCards = [];
    if (typeof db !== 'undefined' && db) {
      const [sRes, dRes, cRes] = await Promise.all([
        typeof db.getAllSubjects === 'function' ? db.getAllSubjects() : [],
        typeof db.getAllDecks === 'function' ? db.getAllDecks() : [],
        (deckId && typeof db.getAllCards !== 'function')
          ? (typeof db.getCardsByDeck === 'function' ? db.getCardsByDeck(deckId) : [])
          : (typeof db.getAllCards === 'function' ? db.getAllCards() : [])
      ]);
      subjects = Array.isArray(sRes) ? sRes : [];
      decks = Array.isArray(dRes) ? dRes : [];
      allCards = Array.isArray(cRes) ? cRes : [];
      if (deckId && allCards.length === 0 && typeof db.getCardsByDeck === 'function') {
        const fallback = await db.getCardsByDeck(deckId);
        if (Array.isArray(fallback)) allCards = fallback;
      }
    }

    const targetDeck = deckId ? decks.find(d => String(d.id) === String(deckId)) : null;
    this.selectedSprintSubjectId = targetDeck?.subjectId || 'all';
    this.sprintScopeMode = deckId ? 'decks' : 'subject';
    this.selectedSprintDeckIds = deckId ? new Set([String(deckId)]) : new Set();

    const countsBySubject = this._buildSubjectCardCounts(allCards, decks);
    this._sprintModalCache = {
      subjects,
      decks,
      allCards,
      ...(deckId ? { deckCards: allCards.filter(c => String(c.deckId) === String(deckId)) } : {}),
      countsBySubject
    };

    if (typeof this._renderModalSubjectDropdown === 'function') {
      this._renderModalSubjectDropdown({
        menuId: 'sprint-subject-dropdown-menu',
        selectId: 'sprint-subject-select',
        iconId: 'sprint-subject-dropdown-icon',
        labelId: 'sprint-subject-dropdown-label',
        action: 'select-sprint-subject',
        subjects,
        selectedSubjectId: this.selectedSprintSubjectId,
        countsBySubject,
        totalCount: allCards.length
      });
    }

    this._syncScopeToggleButtons('sprint-scope-toggle', this.sprintScopeMode);
    const deckPickerWrap = document.getElementById('sprint-deck-picker-wrap');
    if (deckPickerWrap) deckPickerWrap.hidden = (this.sprintScopeMode !== 'decks');
    this._renderModalDeckChips({
      containerId: 'sprint-deck-chips',
      decks,
      allCards,
      subjectId: this.selectedSprintSubjectId,
      selectedDeckIds: this.selectedSprintDeckIds,
      action: 'toggle-sprint-deck',
      toggleAllBtnId: 'btn-sprint-toggle-all-decks'
    });

    const select = document.getElementById('sprint-card-count');
    if (select) select.value = '15';

    const labelEl = document.getElementById('sprint-count-dropdown-label');
    if (labelEl) labelEl.textContent = '15 câu (Tiêu chuẩn)';

    const menu = document.getElementById('sprint-count-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', String(item.dataset.val) === '15');
      });
    }

    const customRow = document.getElementById('sprint-custom-count-row');
    if (customRow) customRow.hidden = true;

    const cramToggle = document.getElementById('sprint-cram-mode-toggle');
    if (cramToggle) cramToggle.checked = Boolean(this.cramModeEnabled);

    this._syncSprintCountUI();

    const modal = document.getElementById('modal-sprint-setup');
    if (modal) this._showModal(modal);
    if (typeof this.initNumberSteppers === 'function') this.initNumberSteppers(modal);
  },

  toggleSprintSubjectDropdown(e) {
    if (typeof this._toggleModalCyberDropdownById === 'function') {
      this._toggleModalCyberDropdownById('sprint-subject-dropdown-wrap', e);
    } else {
      this._toggleCyberDropdownById('sprint-subject-dropdown-wrap', e);
    }
  },

  selectSprintSubject(subjectId, label) {
    const targetSubj = subjectId || 'all';
    this.selectedSprintSubjectId = targetSubj;

    const select = document.getElementById('sprint-subject-select');
    if (select) select.value = targetSubj;

    const cache = this._sprintModalCache || {};
    const matchedSubj = (cache.subjects || []).find(s => String(s.id) === String(targetSubj));

    const iconEl = document.getElementById('sprint-subject-dropdown-icon');
    if (iconEl) {
      iconEl.innerHTML = targetSubj === 'all'
        ? (typeof this.getMonoSvg === 'function' ? this.getMonoSvg('globe') : '')
        : (typeof this.renderSubjectIcon === 'function' ? this.renderSubjectIcon(matchedSubj?.icon) : '');
    }

    const labelEl = document.getElementById('sprint-subject-dropdown-label');
    if (labelEl) {
      labelEl.textContent = label || matchedSubj?.name || (targetSubj === 'all' ? 'Tất cả môn học' : 'Chưa phân loại');
    }

    const menu = document.getElementById('sprint-subject-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const isActive = item.dataset.subjectId === targetSubj;
        item.classList.toggle('active', isActive);
        item.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
    }

    if (!(this.selectedSprintDeckIds instanceof Set)) this.selectedSprintDeckIds = new Set();
    this._renderModalDeckChips({
      containerId: 'sprint-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: targetSubj,
      selectedDeckIds: this.selectedSprintDeckIds,
      action: 'toggle-sprint-deck',
      toggleAllBtnId: 'btn-sprint-toggle-all-decks'
    });

    this._syncSprintCountUI();
    this.closeAllCyberDropdowns();
  },

  setSprintScope(scope) {
    const nextScope = scope === 'decks' ? 'decks' : 'subject';
    this.sprintScopeMode = nextScope;
    this._syncScopeToggleButtons('sprint-scope-toggle', nextScope);
    const wrap = document.getElementById('sprint-deck-picker-wrap');
    if (wrap) wrap.hidden = (nextScope !== 'decks');
    const cache = this._sprintModalCache || {};
    if (!(this.selectedSprintDeckIds instanceof Set)) this.selectedSprintDeckIds = new Set();
    this._renderModalDeckChips({
      containerId: 'sprint-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: this.selectedSprintSubjectId || 'all',
      selectedDeckIds: this.selectedSprintDeckIds,
      action: 'toggle-sprint-deck',
      toggleAllBtnId: 'btn-sprint-toggle-all-decks'
    });
    this._syncSprintCountUI();
  },

  toggleSprintDeck(deckId) {
    if (!deckId) return;
    if (!(this.selectedSprintDeckIds instanceof Set)) this.selectedSprintDeckIds = new Set();
    const key = String(deckId);
    if (this.selectedSprintDeckIds.has(key)) {
      this.selectedSprintDeckIds.delete(key);
    } else {
      this.selectedSprintDeckIds.add(key);
    }
    const cache = this._sprintModalCache || {};
    this._renderModalDeckChips({
      containerId: 'sprint-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: this.selectedSprintSubjectId || 'all',
      selectedDeckIds: this.selectedSprintDeckIds,
      action: 'toggle-sprint-deck',
      toggleAllBtnId: 'btn-sprint-toggle-all-decks'
    });
    this._syncSprintCountUI();
  },

  toggleAllSprintDecks() {
    const cache = this._sprintModalCache || {};
    const scopedDecks = this._getDecksForSubject(cache.decks || [], this.selectedSprintSubjectId || 'all');
    if (!(this.selectedSprintDeckIds instanceof Set)) this.selectedSprintDeckIds = new Set();
    const allSelected = scopedDecks.length > 0 && scopedDecks.every(d => this.selectedSprintDeckIds.has(String(d.id)));
    if (allSelected) {
      scopedDecks.forEach(d => this.selectedSprintDeckIds.delete(String(d.id)));
    } else {
      scopedDecks.forEach(d => this.selectedSprintDeckIds.add(String(d.id)));
    }
    this._renderModalDeckChips({
      containerId: 'sprint-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: this.selectedSprintSubjectId || 'all',
      selectedDeckIds: this.selectedSprintDeckIds,
      action: 'toggle-sprint-deck',
      toggleAllBtnId: 'btn-sprint-toggle-all-decks'
    });
    this._syncSprintCountUI();
  },

  toggleSprintCountDropdown(e) {
    if (typeof this._toggleModalCyberDropdownById === 'function') {
      this._toggleModalCyberDropdownById('sprint-count-dropdown-wrap', e);
    } else {
      this._toggleCyberDropdownById('sprint-count-dropdown-wrap', e);
    }
  },

  selectSprintCardCount(val, label) {
    const modeVal = String(val);
    this.selectedSprintCountMode = modeVal;

    const select = document.getElementById('sprint-card-count');
    if (select) select.value = modeVal;

    const menu = document.getElementById('sprint-count-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', String(item.dataset.val) === modeVal);
      });
    }

    const available = this._getSprintAvailableCount();
    const labelEl = document.getElementById('sprint-count-dropdown-label');
    if (labelEl) {
      if (modeVal === 'all') {
        labelEl.textContent = `Tất cả (${available} câu)`;
      } else if (modeVal === 'custom') {
        labelEl.textContent = 'Tùy chỉnh số câu...';
      } else {
        labelEl.textContent = label || `${modeVal} câu`;
      }
    }

    const customRow = document.getElementById('sprint-custom-count-row');
    if (customRow) customRow.hidden = (modeVal !== 'custom');

    if (modeVal === 'custom') {
      const customInput = document.getElementById('sprint-custom-count-input');
      if (customInput) {
        const maxAllowed = Math.max(1, available);
        const parsed = parseInt(customInput.value, 10);
        const clamped = Number.isFinite(parsed)
          ? Math.max(1, Math.min(maxAllowed, parsed))
          : Math.min(maxAllowed, 15);
        customInput.min = '1';
        customInput.max = String(maxAllowed);
        customInput.value = String(clamped);
        this.syncNumberStepper?.(customInput);
        customInput.focus?.();
      }
    }

    this.closeAllCyberDropdowns();
  },

  async startSprintReview() {
    const subjectId = document.getElementById('sprint-subject-select')?.value || this.selectedSprintSubjectId || 'all';
    const rawMode = document.getElementById('sprint-card-count')?.value || this.selectedSprintCountMode || '15';
    const available = this._getSprintAvailableCount();

    if (available <= 0) {
      this.showToast?.('Không có câu hỏi khả dụng! Hãy chọn môn học hoặc ít nhất 1 bộ thẻ có câu hỏi.', 'warning');
      return;
    }

    let count;
    if (rawMode === 'all') {
      count = 'all';
    } else if (rawMode === 'custom') {
      const parsed = parseInt(document.getElementById('sprint-custom-count-input')?.value || '', 10);
      count = Number.isFinite(parsed) ? Math.max(1, Math.min(available, parsed)) : Math.min(available, 15);
    } else {
      const parsed = parseInt(rawMode, 10);
      count = Number.isFinite(parsed) && parsed > 0 ? Math.min(available, parsed) : Math.min(available, 15);
    }

    const deckIds = this.sprintScopeMode === 'decks'
      ? Array.from(this.selectedSprintDeckIds || [])
      : null;
    const cramToggle = document.getElementById('sprint-cram-mode-toggle');
    const cramMode = cramToggle ? Boolean(cramToggle.checked) : Boolean(this.cramModeEnabled);

    const modal = document.getElementById('modal-sprint-setup');
    if (modal) this._closeModal(modal);
    return this.startSession(this.sprintScopeMode === 'decks' ? null : this.currentDeckIdForSprint, 'sprint', { count, subjectId, deckIds, cramMode });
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
      const state = {
        mode: s.mode,
        deckId: s.deckId,
        subjectId: s.subjectId || null,
        title: s.title,
        cardIds: s.cards.map(c => c.id),
        currentIndex: s.currentIndex,
        score: s.score || 0,
        correctCount: s.correctCount || 0,
        incorrectCount: s.incorrectCount || 0,
        blindMode: s.blindMode,
        cramMode: Boolean(s.cramMode),
        cramUniqueIds: Array.isArray(s.cramUniqueIds) ? s.cramUniqueIds : null,
        cramMasteredIds: Array.isArray(s.cramMasteredIds) ? s.cramMasteredIds : null,
        cramRetryCounts: s.cramRetryCounts || null,
        srsUniqueIds: Array.isArray(s.srsUniqueIds) ? s.srsUniqueIds : null,
        srsMasteredIds: Array.isArray(s.srsMasteredIds) ? s.srsMasteredIds : null,
        srsRetryCounts: s.srsRetryCounts || null,
        cardShuffledOptions: s.cardShuffledOptions || null,
        userAnswers: s.userAnswers || {},
        savedAt: Date.now()
      };
      if (s.mode === 'exam') {
        state.startTime = s.startTime ?? Date.now();
        state.displayMode = s.displayMode || 'single';
        state.examLayout = s.examLayout || s.displayMode || 'single';
        state.timerEnabled = Boolean(s.timerEnabled);
        state.timeLimitMinutes = s.timeLimitMinutes ?? null;
        state.timerRemaining = s.timeRemainingSec ?? null;
        state.flaggedIndices = s.flaggedIndices ? Array.from(s.flaggedIndices) : [];
      }
      if (typeof db !== 'undefined' && db && typeof db.setMeta === 'function') {
        db.setMeta('activeSessionBackup', state);
      }
    };

    if (immediate) {
      doSave();
    } else {
      this._saveSessionTimer = setTimeout(doSave, 150);
    }
  },

  clearActiveSessionState() {
    if (this._saveSessionTimer) {
      clearTimeout(this._saveSessionTimer);
      this._saveSessionTimer = null;
    }
    if (typeof db !== 'undefined' && db && typeof db.setMeta === 'function') {
      db.setMeta('activeSessionBackup', null);
    }
    const banner = document.getElementById('session-restore-banner');
    if (banner) banner.style.display = 'none';
  },

  async resumeSavedSession() {
    const backup = await db.getMeta('activeSessionBackup', null);
    if (!backup || !backup.cardIds || backup.cardIds.length === 0) {
      this.clearActiveSessionState();
      return;
    }

    const cards = [];
    for (const id of backup.cardIds) {
      const c = await db.getCard(id);
      if (c) cards.push(c);
    }

    if (cards.length === 0) {
      this.clearActiveSessionState();
      this.showToast('Không tìm thấy dữ liệu câu hỏi của phiên học cũ.', 'warning');
      return;
    }

    if (backup.mode === 'exam') {
      const layout = backup.examLayout || backup.displayMode || 'single';
      const timerEnabled = Boolean(backup.timerEnabled);
      const timeLimitMinutes = backup.timeLimitMinutes || 10;
      const restoredTimer = timerEnabled
        ? (Number.isFinite(backup.timerRemaining) ? Math.max(1, Math.floor(backup.timerRemaining)) : timeLimitMinutes * 60)
        : null;

      this.activeSession = {
        mode: 'exam',
        title: backup.title || `Bài thi thử (${cards.length} câu)`,
        subjectId: backup.subjectId || 'all',
        deckId: backup.deckId || null,
        startTime: backup.startTime || Date.now(),
        displayMode: layout,
        examLayout: layout,
        cards: cards,
        currentIndex: Math.min(backup.currentIndex || 0, cards.length - 1),
        correctCount: backup.correctCount || 0,
        incorrectCount: backup.incorrectCount || 0,
        timeLimitMinutes: timeLimitMinutes,
        timerEnabled: timerEnabled,
        timeRemainingSec: restoredTimer,
        userAnswers: backup.userAnswers || {},
        cardShuffledOptions: backup.cardShuffledOptions || {},
        flaggedIndices: new Set(Array.isArray(backup.flaggedIndices) ? backup.flaggedIndices : []),
        answeredList: [],
        submitted: false
      };

      const examListEl = document.getElementById('exam-all-questions-list');
      if (examListEl) examListEl.innerHTML = '';
      const banner = document.getElementById('session-restore-banner');
      if (banner) banner.style.display = 'none';

      this.navigateTo('exam');
      if (typeof this.initExamSession === 'function') {
        this.initExamSession();
      }
      this.showToast('Đã khôi phục bài thi trước đó!', 'success');
      return;
    }

    this.activeSession = {
      mode: backup.mode || 'srs',
      deckId: backup.deckId,
      subjectId: backup.subjectId || 'all',
      title: backup.title || 'Phiên học khôi phục',
      cards: cards,
      currentIndex: Math.min(backup.currentIndex || 0, cards.length - 1),
      score: backup.score || 0,
      correctCount: backup.correctCount || 0,
      incorrectCount: backup.incorrectCount || 0,
      blindMode: !!backup.blindMode,
      cramMode: !!backup.cramMode,
      cramUniqueIds: Array.isArray(backup.cramUniqueIds) ? backup.cramUniqueIds : cards.map(c => c.id),
      cramMasteredIds: Array.isArray(backup.cramMasteredIds) ? backup.cramMasteredIds : [],
      cramRetryCounts: backup.cramRetryCounts || {},
      maxCramRetries: 5,
      srsUniqueIds: Array.isArray(backup.srsUniqueIds) ? backup.srsUniqueIds : null,
      srsMasteredIds: Array.isArray(backup.srsMasteredIds) ? backup.srsMasteredIds : null,
      srsRetryCounts: backup.srsRetryCounts || null,
      cardShuffledOptions: backup.cardShuffledOptions || {},
      userAnswers: backup.userAnswers || {},
      answeredList: []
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

  _parseStrictDecimal(rawStr) {
    const str = String(rawStr || '').trim();
    if (!str || /\s/.test(str)) return null;

    let normalized = str;
    const hasComma = str.includes(',');
    const hasDot = str.includes('.');

    if (hasComma && hasDot) {
      if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(str)) {
        normalized = str.replace(/,/g, '');
      } else if (/^[+-]?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(str)) {
        normalized = str.replace(/\./g, '').replace(',', '.');
      } else {
        return null;
      }
    } else if (hasComma) {
      if (/^[+-]?\d{1,3}(?:,\d{3}){2,}$/.test(str)) {
        normalized = str.replace(/,/g, '');
      } else if ((str.match(/,/g) || []).length === 1) {
        normalized = str.replace(',', '.');
      } else {
        return null;
      }
    } else if (hasDot) {
      if (/^[+-]?\d{1,3}(?:\.\d{3}){2,}$/.test(str)) {
        normalized = str.replace(/\./g, '');
      } else if ((str.match(/\./g) || []).length > 1) {
        return null;
      }
    }

    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(normalized)) {
      return null;
    }
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
  },

  _parseStrictNumericValue(val) {
    if (val === undefined || val === null || val === '') return null;
    if (typeof val === 'number') return Number.isFinite(val) ? val : null;

    let str = String(val).trim();
    if (!str) return null;

    let isPercent = false;
    if (str.endsWith('%')) {
      isPercent = true;
      str = str.slice(0, -1).trim();
      if (!str || str.includes('%')) return null;
    }

    let num = null;
    if (str.includes('/')) {
      const parts = str.split('/');
      if (parts.length !== 2) return null;
      const numerator = this._parseStrictDecimal(parts[0]);
      const denominator = this._parseStrictDecimal(parts[1]);
      if (numerator === null || denominator === null || denominator === 0) return null;
      num = numerator / denominator;
    } else {
      num = this._parseStrictDecimal(str);
    }

    if (num === null || !Number.isFinite(num)) return null;
    return isPercent ? (num / 100) : num;
  },

  compareNumericAnswer(userVal, correctVal) {
    if (userVal === undefined || userVal === null || userVal === '') return false;
    if (correctVal === undefined || correctVal === null || correctVal === '') return false;

    const userNum = this._parseStrictNumericValue(userVal);
    const correctNum = this._parseStrictNumericValue(correctVal);

    if (userNum === null || correctNum === null) return false;

    const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
    const userR3 = round3(userNum);
    const correctR3 = round3(correctNum);

    return Math.abs(userR3 - correctR3) < 0.0001;
  },

  isStudyBlindVeilActive() {
    const session = this.activeSession;
    if (!session || session.mode === 'flashcard') return false;
    const card = session.cards?.[session.currentIndex];
    if (!card || card.type === 'numeric') return false;
    const isAnswered = session.userAnswers?.[session.currentIndex] !== undefined;
    return Boolean(session.blindMode) && !isAnswered && !session.blindRevealed;
  },

  selectStudyQuizOptionByIndex(optIdx) {
    const session = this.activeSession;
    if (!session || session.mode === 'flashcard') return false;
    const card = session.cards?.[session.currentIndex];
    if (!card || card.type === 'numeric') return false;
    if (session.userAnswers?.[session.currentIndex] !== undefined) return false;
    if (this.isStudyBlindVeilActive()) return false;
    if (!Number.isInteger(optIdx) || optIdx < 0) return false;

    const optionsContainer = typeof document !== 'undefined' ? document.getElementById('quiz-options-container') : null;
    const optBtns = optionsContainer && typeof optionsContainer.querySelectorAll === 'function'
      ? Array.from(optionsContainer.querySelectorAll('.quiz-option-btn'))
      : [];

    if (optBtns.length > 0) {
      const targetBtn = optBtns[optIdx];
      if (!targetBtn || targetBtn.disabled) return false;
      if (typeof targetBtn.click === 'function') {
        targetBtn.click();
      } else if (typeof targetBtn.onclick === 'function') {
        targetBtn.onclick();
      } else {
        return false;
      }
      return true;
    }

    const shuffledList = session.cardShuffledOptions?.[session.currentIndex];
    if (Array.isArray(shuffledList) && shuffledList.length > 0) {
      if (optIdx >= shuffledList.length) return false;
      this.handleQuizAnswer(optIdx, shuffledList[optIdx], card, shuffledList);
      return true;
    }

    const rawOpts = card.options || card.rawOptions || [];
    if (optIdx >= rawOpts.length) return false;
    const correctIdx = typeof this.getCorrectOptionIndex === 'function' ? this.getCorrectOptionIndex(card) : 0;
    this.handleQuizAnswer(optIdx, correctIdx, card, null);
    return true;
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
      items.push({
        card,
        selectedIdx: entry.selectedIdx,
        userVal: entry.userVal,
        isAnswered: entry.selectedIdx !== undefined || (entry.userVal !== undefined && String(entry.userVal).trim() !== ''),
        isCorrect: Boolean(entry.isCorrect),
        flagged: isFlagged,
        shuffledOptions,
        explanation
      });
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
      items.push({
        card,
        selectedIdx: Number.isInteger(ans?.selectedIdx) ? ans.selectedIdx : undefined,
        userVal: ans?.userVal,
        isAnswered: Boolean(ans),
        isCorrect: ans ? Boolean(ans.isCorrect) : true,
        flagged: isFlagged,
        shuffledOptions,
        explanation
      });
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
