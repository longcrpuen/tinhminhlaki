export const studyModule = {
  _isCompletingSession: false,
  _batteryCountTimer: null,
  _batterySegTimer: null,
  _batteryAnimToken: 0,
  perQuestionTimerTimeout: null,
  _perQTimerRafId: null,
  _perQTimerToken: 0,
  _saveSessionTimer: null,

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

    let sessionCards = await db.getDueCards(null, targetSubjId === 'all' ? null : targetSubjId);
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

    this.saveActiveSessionState();
    this.navigateTo('study');
  },

  async startSession(deckId, mode = 'srs', options = {}) {
    if (mode === 'topic' && (!options || !Array.isArray(options.topics) || options.topics.length === 0)) {
      return this.openTopicPickerModal(deckId, options?.subjectId || null);
    }

    let cards = [];
    let title = 'Ôn Tập';
    let blindMode = options.blindMode || (mode === 'blind');

    if (mode === 'free') {
      if (deckId) {
        cards = await db.getCardsByDeck(deckId);
      } else if (options.subjectId) {
        cards = await db.getCardsBySubject(options.subjectId);
      } else {
        cards = await db.getAllCards();
      }
      title = '1. Luyện Tập Tự Do';
    } else if (mode === 'mistakes') {
      cards = await db.getMistakeCards(deckId, 50, options.subjectId);
      title = '2. Ôn Lại Câu Hay Sai';
      if (cards.length === 0) {
        this.showToast('Bạn chưa có câu trả lời sai nào! Hãy làm một bài luyện tập trước nhé.', 'info');
        cards = deckId ? await db.getCardsByDeck(deckId) : (options.subjectId ? await db.getCardsBySubject(options.subjectId) : await db.getAllCards());
      }
    } else if (mode === 'srs') {
      cards = await db.getDueCards(deckId, options.subjectId);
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
      title = topics.length > 0 ? `5. Ôn Theo Chương: ${topics.join(', ')}` : '5. Ôn Theo Môn & Chương';
    } else if (mode === 'blind') {
      cards = deckId ? await db.getCardsByDeck(deckId) : (options.subjectId ? await db.getCardsBySubject(options.subjectId) : await db.getAllCards());
      title = '6. Đoán Trước Khi Xem Đáp Án (Active Recall)';
      blindMode = true;
    } else if (mode === 'sprint') {
      const count = options.count || 15;
      cards = await db.getSprintCards(count, deckId, options.subjectId);
      title = `7. Ôn Nước Rút (${cards.length} câu chủ đề yếu nhất)`;
    } else if (mode === 'flashcard') {
      cards = deckId ? await db.getCardsByDeck(deckId) : (options.subjectId ? await db.getCardsBySubject(options.subjectId) : await db.getAllCards());
      title = 'Thẻ Ghi Nhớ Flashcard';
    }

    if (!cards || cards.length === 0) {
      this.showToast('Không tìm thấy câu hỏi phù hợp để bắt đầu!', 'warning');
      return;
    }

    if (mode !== 'mistakes' && mode !== 'sprint') {
      this._shuffleArray(cards);
    }

    this.activeSession = {
      mode: mode,
      deckId: deckId,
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

    this.navigateTo('study');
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
    this.startPerQuestionTimer();

    const titleEl = document.getElementById('study-session-title');
    if (titleEl) titleEl.textContent = session.title;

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
    } else {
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
        if (canGoPrev && !isBlindUnrevealed) {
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
      `;

      if (isAnswered) {
        btn.disabled = true;
        if (optObj.isCorrect) {
          btn.classList.add('correct');
        } else if (displayIdx === answeredState.selectedIdx && !answeredState.isCorrect) {
          btn.classList.add('incorrect');
        }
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
    const nextSrs = SRS.calculateNext(card.srs, rating);
    card.srs = nextSrs;
    card.stats.reviewsCount = (card.stats.reviewsCount || 0) + 1;
    if (isCorrect) {
      card.stats.correctCount = (card.stats.correctCount || 0) + 1;
    } else {
      card.stats.incorrectCount = (card.stats.incorrectCount || 0) + 1;
    }
    card.stats.lastReviewed = Date.now();

    await db.saveCard(card);
    await db.logReview({
      deckId: card.deckId,
      cardId: card.id,
      rating: rating,
      isCorrect: isCorrect,
      mode: session.mode
    });

    session.answeredList.push({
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
    const nextSrs = SRS.calculateNext(card.srs, rating);
    card.srs = nextSrs;
    card.stats.reviewsCount = (card.stats.reviewsCount || 0) + 1;
    if (isCorrect) {
      card.stats.correctCount = (card.stats.correctCount || 0) + 1;
    } else {
      card.stats.incorrectCount = (card.stats.incorrectCount || 0) + 1;
    }
    card.stats.lastReviewed = Date.now();

    await db.saveCard(card);
    await db.logReview({
      deckId: card.deckId,
      cardId: card.id,
      rating: rating,
      isCorrect: isCorrect,
      mode: session.mode
    });

    session.answeredList.push({
      card: card,
      selectedIdx: selectedIdx,
      isCorrect: isCorrect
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
      const typeBadge = card.type === 'numeric' ? '<span class="topic-badge" style="background: rgba(168, 85, 247, 0.2); color: #c084fc;">Điền số</span>' : '';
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

    const nextSrs = SRS.calculateNext(card.srs, rating);
    card.srs = nextSrs;
    card.stats = card.stats || {};
    card.stats.reviewsCount = (card.stats.reviewsCount || 0) + 1;
    if (isCorrect) {
      card.stats.correctCount = (card.stats.correctCount || 0) + 1;
    } else {
      card.stats.incorrectCount = (card.stats.incorrectCount || 0) + 1;
    }
    card.stats.lastReviewed = Date.now();

    Promise.all([
      db.saveCard(card),
      db.logReview({
        deckId: card.deckId,
        cardId: card.id,
        rating: rating,
        isCorrect: isCorrect,
        mode: 'flashcard'
      })
    ]).catch(err => console.error('Background SRS save error:', err));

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

    const total = session.cards.length;
    const correct = session.correctCount;
    const pct = total > 0 ? Math.round((correct / total) * 100) : 0;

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

    if (ratioEl) ratioEl.textContent = `${correct} / ${total} câu đúng`;

    let message = 'Bạn đã hoàn thành phiên ôn tập xuất sắc!';
    if (pct < 60) message = 'Hãy tiếp tục kiên trì! Ôn lại các câu sai để ghi nhớ sâu hơn nhé.';
    else if (pct === 100) message = 'Hoàn hảo 100%! Trí nhớ của bạn đang hoạt động tuyệt vời!';
    if (msgEl) msgEl.textContent = message;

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
        <div class="form-group" style="margin-bottom: 0;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 8px;">
            <label class="form-label" style="margin: 0; font-weight: 700;">2. Chọn Chương / Chủ đề cần ôn:</label>
            <button type="button" class="btn btn-secondary" id="btn-topic-toggle-all" style="padding: 6px 14px; font-size: 0.82rem;">
              Chọn tất cả
            </button>
          </div>
          <div id="topic-picker-chips" class="topic-chips-container" style="max-height: 280px; overflow-y: auto; padding: 10px; border-radius: 16px; border: 1px solid var(--input-box-border, rgba(255,255,255,0.15)); min-height: 72px; display: flex; flex-wrap: wrap; gap: 8px; align-content: flex-start;"></div>
        </div>
      `;
    }
    if (modalFooter) {
      modalFooter.innerHTML = `
        <button type="button" class="btn btn-secondary modal-close">Hủy</button>
        <button type="button" class="btn btn-primary" id="btn-topic-start-now">Bắt đầu ôn tập</button>
      `;
    }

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

    if (subjContainer) {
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

    const filteredCards = this.selectedSubjectForTopicPicker === 'all'
      ? allCards
      : allCards.filter(c => getCardSubjectId(c) === this.selectedSubjectForTopicPicker);

    const topicCounts = new Map();
    filteredCards.forEach(c => {
      const tName = String(c.topic || c.tag || 'Chương chung').trim() || 'Chương chung';
      topicCounts.set(tName, (topicCounts.get(tName) || 0) + 1);
    });

    if (topicCounts.size === 0) {
      chipsContainer.innerHTML = '<p style="color: var(--text-secondary); margin: 8px 4px;">Môn học này hiện chưa có câu hỏi nào.</p>';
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

  async startTopicReview() {
    const allCards = await db.getAllCards();
    const allDecks = await db.getAllDecks();
    const deckToSubj = new Map();
    allDecks.forEach(d => deckToSubj.set(String(d.id), d.subjectId || 'subj_unassigned'));
    const getCardSubjectId = (c) => {
      if (c.subjectId && c.subjectId !== 'subj_unassigned') return c.subjectId;
      return deckToSubj.get(String(c.deckId)) || c.subjectId || 'subj_unassigned';
    };

    let candidateCards = this.selectedSubjectForTopicPicker === 'all'
      ? allCards
      : allCards.filter(c => getCardSubjectId(c) === this.selectedSubjectForTopicPicker);

    const selectedTopics = Array.from(this.selectedTopicsForReview || []);
    if (selectedTopics.length > 0) {
      const topicSet = new Set(selectedTopics.map(t => t.trim().toLowerCase()));
      const byTopic = candidateCards.filter(c => {
        const ct = String(c.topic || c.tag || 'Chương chung').trim().toLowerCase() || 'chương chung';
        return topicSet.has(ct);
      });
      if (byTopic.length > 0) candidateCards = byTopic;
    }

    if (!candidateCards || candidateCards.length === 0) {
      this.showToast('Không có câu hỏi nào trong mục đã chọn!', 'warning');
      return;
    }

    const modal = document.getElementById('modal-topic-picker');
    if (modal) this._closeModal(modal);

    const sessionCards = [...candidateCards];
    this._shuffleArray(sessionCards);

    this.activeSession = {
      mode: 'topic',
      deckId: this.currentDeckIdForTopic || null,
      subjectId: this.selectedSubjectForTopicPicker || 'all',
      title: selectedTopics.length > 0
        ? `5. Ôn Theo Chương (${selectedTopics.length} chương • ${sessionCards.length} câu)`
        : `5. Ôn Theo Môn (${sessionCards.length} câu)`,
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

    this.navigateTo('study');
  },

  startTopicSession() {
    this.startTopicReview();
  },

  // --- SPRINT CRAM MODAL (MODE 7) ---
  openSprintModal(deckId = null) {
    this.currentDeckIdForSprint = deckId;
    const modal = document.getElementById('modal-sprint-setup');
    if (modal) this._showModal(modal);
  },

  toggleSprintCountDropdown(e) {
    this._toggleCyberDropdownById('sprint-count-dropdown-wrap', e);
  },

  selectSprintCardCount(val, label) {
    const select = document.getElementById('sprint-card-count');
    if (select) select.value = String(val);
    const labelEl = document.getElementById('sprint-count-dropdown-label');
    if (labelEl) labelEl.textContent = label;
    const menu = document.getElementById('sprint-count-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', Number(item.dataset.val) === Number(val));
      });
    }
    this.closeAllCyberDropdowns();
  },

  startSprintReview() {
    const count = parseInt(document.getElementById('sprint-card-count')?.value || '15');
    const modal = document.getElementById('modal-sprint-setup');
    if (modal) this._closeModal(modal);
    this.startSession(this.currentDeckIdForSprint, 'sprint', { count });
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
        title: s.title,
        cardIds: s.cards.map(c => c.id),
        currentIndex: s.currentIndex,
        score: s.score || 0,
        correctCount: s.correctCount || 0,
        incorrectCount: s.incorrectCount || 0,
        blindMode: s.blindMode,
        userAnswers: s.userAnswers || {},
        savedAt: Date.now()
      };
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

    this.activeSession = {
      mode: backup.mode || 'srs',
      deckId: backup.deckId,
      title: backup.title || 'Phiên học khôi phục',
      cards: cards,
      currentIndex: Math.min(backup.currentIndex || 0, cards.length - 1),
      score: backup.score || 0,
      correctCount: backup.correctCount || 0,
      incorrectCount: backup.incorrectCount || 0,
      blindMode: !!backup.blindMode,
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

  compareNumericAnswer(userVal, correctVal) {
    if (userVal === undefined || userVal === null || userVal === '') return false;
    if (correctVal === undefined || correctVal === null || correctVal === '') return false;

    const normalizeNum = (val) => {
      if (typeof val === 'number') return isNaN(val) ? null : val;
      const str = String(val).trim().replace(',', '.');
      const parsed = parseFloat(str);
      return isNaN(parsed) ? null : parsed;
    };

    const userNum = normalizeNum(userVal);
    const correctNum = normalizeNum(correctVal);

    if (userNum === null || correctNum === null) return false;

    const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
    const userR3 = round3(userNum);
    const correctR3 = round3(correctNum);

    return Math.abs(userR3 - correctR3) < 0.0001;
  }
};
