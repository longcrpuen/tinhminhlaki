export const studyUndoModule = {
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

  _ensureUndoStack(session) {
    if (!session) return [];
    if (!Array.isArray(session._undoStack)) {
      session._undoStack = session.lastActionSnapshot ? [session.lastActionSnapshot] : [];
    }
    if (session._undoStack.length > 5) {
      session._undoStack.splice(0, session._undoStack.length - 5);
    }
    session.lastActionSnapshot = session._undoStack.length > 0
      ? session._undoStack[session._undoStack.length - 1]
      : null;
    return session._undoStack;
  },

  _pushStudyUndoSnapshot(session, snapshot) {
    if (!session || !snapshot) return [];
    const stack = this._ensureUndoStack(session);
    if (stack[stack.length - 1] !== snapshot) {
      stack.push(snapshot);
      while (stack.length > 5) {
        stack.shift();
      }
    }
    session.lastActionSnapshot = stack[stack.length - 1] || null;
    return stack;
  },

  _createStudyActionSnapshot(session, card) {
    const cardKey = String(card.id);
    const firstTryMap = session.firstTryResults && typeof session.firstTryResults === 'object' ? session.firstTryResults : null;
    const prevHasFirstTry = Boolean(firstTryMap && Object.prototype.hasOwnProperty.call(firstTryMap, cardKey));
    const prevFirstTryVal = prevHasFirstTry ? Boolean(firstTryMap[cardKey]) : undefined;
    const snapshot = {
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
      prevHasFirstTry,
      prevFirstTryVal,
      overriddenRating: null,
      _pendingPersistence: null
    };
    this._pushStudyUndoSnapshot(session, snapshot);
    return snapshot;
  },

  _createCardRemovalUndoSnapshot(session, card, actionType, pendingPersistence = null) {
    if (!session || !card) return null;
    const curIdx = session.currentIndex || 0;
    const snapshot = {
      actionType,
      cardId: card.id,
      card,
      removedIndex: curIdx,
      prevSrs: this._clonePlain(card.srs),
      prevCurrentIndex: curIdx,
      prevAnsweredState: {
        userAnswer: session.userAnswers?.[curIdx] !== undefined ? this._clonePlain(session.userAnswers[curIdx]) : undefined,
        flashcardRating: session.flashcardHistory?.[curIdx],
        shuffledOptions: session.cardShuffledOptions?.[curIdx] !== undefined ? this._clonePlain(session.cardShuffledOptions[curIdx]) : undefined
      },
      _pendingPersistence: pendingPersistence
    };
    this._pushStudyUndoSnapshot(session, snapshot);
    return snapshot;
  },

  _syncStudyUndoButtonUI(session = this.activeSession) {
    if (typeof document === 'undefined') return;
    const stack = session ? this._ensureUndoStack(session) : [];
    const count = stack.length;
    const hasSnapshot = count > 0;
    const labelText = count > 1 ? `Hoàn tác (${count})` : 'Hoàn tác';
    const titleText = count > 1
      ? `Hoàn tác (${count} bước khả dụng — Ctrl+Z)`
      : 'Hoàn tác câu vừa chấm (Ctrl+Z)';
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
      btn.title = titleText;
      if (typeof btn.setAttribute === 'function') {
        btn.setAttribute('aria-label', labelText);
      }
      const span = typeof btn.querySelector === 'function' ? btn.querySelector('span') : null;
      if (span) {
        span.textContent = labelText;
      }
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
    if (this._isUndoingStudyAction) return false;
    const session = this.activeSession;
    if (!session) return false;
    const stack = this._ensureUndoStack(session);
    const snap = stack.pop() || null;
    session.lastActionSnapshot = stack.length > 0 ? stack[stack.length - 1] : null;
    if (!snap) return false;

    this._isUndoingStudyAction = true;
    try {
      if (snap._pendingPersistence) {
        try {
          await snap._pendingPersistence;
        } catch (_) {}
      }

      if (snap.actionType === 'bury' || snap.actionType === 'suspend') {
        const card = snap.card || (session.cards || []).find((c) => c && c.id === snap.cardId) || null;
        if (card) {
          if (snap.prevSrs === undefined) delete card.srs;
          else card.srs = this._clonePlain(snap.prevSrs);

          if (typeof db !== 'undefined' && db && typeof db.saveCard === 'function') {
            await db.saveCard(card);
          }
        }

        session.cards = Array.isArray(session.cards) ? session.cards : [];
        const alreadyAt = card ? session.cards.findIndex((c) => c && c.id === snap.cardId) : -1;
        const insertIdx = Math.max(0, Math.min(snap.removedIndex ?? 0, session.cards.length));

        if (card && alreadyAt === -1) {
          session.cards.splice(insertIdx, 0, card);
          const shiftKeysUp = (obj) => {
            if (!obj || typeof obj !== 'object') return obj;
            const next = {};
            Object.keys(obj).forEach((k) => {
              const n = parseInt(k, 10);
              if (Number.isNaN(n)) return;
              next[n >= insertIdx ? n + 1 : n] = obj[k];
            });
            return next;
          };
          if (session.userAnswers) session.userAnswers = shiftKeysUp(session.userAnswers);
          if (session.cardShuffledOptions) session.cardShuffledOptions = shiftKeysUp(session.cardShuffledOptions);
          if (session.flashcardHistory) session.flashcardHistory = shiftKeysUp(session.flashcardHistory);

          if (snap.prevAnsweredState) {
            if (snap.prevAnsweredState.userAnswer !== undefined) {
              session.userAnswers = session.userAnswers || {};
              session.userAnswers[insertIdx] = this._clonePlain(snap.prevAnsweredState.userAnswer);
            }
            if (snap.prevAnsweredState.flashcardRating !== undefined) {
              session.flashcardHistory = session.flashcardHistory || {};
              session.flashcardHistory[insertIdx] = snap.prevAnsweredState.flashcardRating;
            }
            if (snap.prevAnsweredState.shuffledOptions !== undefined) {
              session.cardShuffledOptions = session.cardShuffledOptions || {};
              session.cardShuffledOptions[insertIdx] = this._clonePlain(snap.prevAnsweredState.shuffledOptions);
            }
          }
          session.currentIndex = insertIdx;
        } else if (alreadyAt !== -1) {
          session.currentIndex = alreadyAt;
        } else {
          session.currentIndex = Math.max(0, Math.min(snap.prevCurrentIndex ?? snap.removedIndex ?? 0, Math.max(0, session.cards.length - 1)));
        }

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
        this.showToast?.(
          snap.actionType === 'bury' ? 'Đã hoàn tác gác thẻ' : 'Đã hoàn tác tạm ẩn thẻ',
          'info'
        );
        return true;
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
      if (snap.prevHasFirstTry !== undefined) {
        const cardKey = String(snap.cardId);
        if (snap.prevHasFirstTry) {
          session.firstTryResults = (session.firstTryResults && typeof session.firstTryResults === 'object')
            ? session.firstTryResults
            : {};
          session.firstTryResults[cardKey] = Boolean(snap.prevFirstTryVal);
        } else if (session.firstTryResults && typeof session.firstTryResults === 'object') {
          delete session.firstTryResults[cardKey];
        }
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
    } finally {
      this._isUndoingStudyAction = false;
    }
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
      const retryCountBefore = session[retryKey]?.[card.id] || 0;
      if (!(retryCountBefore > 0)) {
        const cardKey = String(card.id);
        session.firstTryResults = (session.firstTryResults && typeof session.firstTryResults === 'object')
          ? session.firstTryResults
          : {};
        session.firstTryResults[cardKey] = false;
      }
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
    const cardKey = String(card.id);
    session.firstTryResults = (session.firstTryResults && typeof session.firstTryResults === 'object')
      ? session.firstTryResults
      : {};
    if (!Object.prototype.hasOwnProperty.call(session.firstTryResults, cardKey)) {
      session.firstTryResults[cardKey] = Boolean(isCorrect);
    }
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
              cramMode: true,
              prevState: (card.srs && card.srs.state) ? card.srs.state : 'new'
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

    const baseSrs = card.srs || {};
    const prevState = baseSrs.state || 'new';
    const wasNewCard = !baseSrs.dueDate || prevState === 'new';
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
            mode: mode || session.mode,
            prevState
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
  }
};
