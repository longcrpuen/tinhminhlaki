export const studyQuizModule = {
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
      const qHtml = this.formatRichText(card.question);
      if (typeof this.setSafeHtml === 'function') this.setSafeHtml(qTextEl, qHtml);
      else qTextEl.innerHTML = qHtml;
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
        veil.classList.add('hidden-mode', 'is-hidden');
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
          veil.classList.remove('hidden-mode', 'is-hidden');
        }
        if (optionsContainer) {
          optionsContainer.innerHTML = '';
          optionsContainer.style.setProperty('display', 'none', 'important');
          optionsContainer.classList.add('hidden-mode');
        }
      } else {
        if (veil) {
          veil.style.setProperty('display', 'none', 'important');
          veil.classList.add('hidden-mode', 'is-hidden');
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
        const expHtml = this.formatRichText(exp);
        if (typeof this.setSafeHtml === 'function') this.setSafeHtml(expText, expHtml);
        else expText.innerHTML = expHtml;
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

      const btnHtml = `
        <span class="quiz-option-letter select-none">${displayLetter}.</span>
        <div class="quiz-option-content">
          ${cleanText ? `<div class="quiz-option-text">${this.formatRichText(cleanText)}</div>` : ''}
          ${optImgHtml}
        </div>
        <span class="opt-status-icon" aria-hidden="true"></span>
      `;
      if (typeof this.setSafeHtml === 'function') this.setSafeHtml(btn, btnHtml);
      else btn.innerHTML = btnHtml;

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
      veil.classList.add('hidden-mode', 'is-hidden');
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
          veil.classList.remove('hidden-mode', 'is-hidden');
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
          veil.classList.add('hidden-mode', 'is-hidden');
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
      const expHtml = this.formatRichText(exp);
      if (typeof this.setSafeHtml === 'function') this.setSafeHtml(expText, expHtml);
      else expText.innerHTML = expHtml;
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
      const expHtml = this.formatRichText(exp);
      if (typeof this.setSafeHtml === 'function') this.setSafeHtml(expText, expHtml);
      else expText.innerHTML = expHtml;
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

  // Right-pinned ✓/✕ lives in its own span so it never lands on an orphan line under $$...$$ math.
  _setOptionStatusIcon(btn) {
    const icon = btn.querySelector?.('.opt-status-icon');
    if (!icon) return;
    icon.textContent = btn.classList.contains('correct') ? '✓' : (btn.classList.contains('incorrect') ? '✕' : '');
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
  }
};
