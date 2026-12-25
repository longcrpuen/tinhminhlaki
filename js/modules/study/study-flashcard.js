export const studyFlashcardModule = {
  getCardType(card) {
    if (!card || typeof card !== 'object') return 'multiple_choice';
    const raw = String(card.type || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (raw === 'multi_select' || raw === 'multiselect' || raw === 'multiple_select') return 'multi_select';
    if (raw === 'short_text' || raw === 'shorttext') return 'short_text';
    if (raw === 'cloze' || raw === 'cloze_deletion' || raw === 'fill_in_blank') return 'cloze';
    if (raw === 'numeric' || raw === 'number') return 'numeric';
    return 'multiple_choice';
  },

  _getClozeExpectedBlanks(card) {
    if (!card || typeof card !== 'object') return [];
    if (Array.isArray(card.cloze_answers) && card.cloze_answers.length > 0) {
      return card.cloze_answers.map(a => String(a ?? '').trim()).filter(Boolean);
    }
    if (typeof this.extractClozeBlanks === 'function') {
      const blanks = this.extractClozeBlanks(card.question || '');
      if (blanks.length > 0) return blanks.map(b => b.answer);
    }
    if (card.correct_answer !== undefined && card.correct_answer !== null && String(card.correct_answer).trim()) {
      return [String(card.correct_answer).trim()];
    }
    return [];
  },

  _formatAcceptedAnswerDisplay(spec) {
    const raw = String(spec ?? '').trim();
    if (!raw || !raw.includes('|')) return raw;
    return raw.split('|').map(s => s.trim()).filter(Boolean).join(' / ');
  },

  normalizeTextAnswer(val) {
    if (val === undefined || val === null) return '';
    return String(val).normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  },

  compareTextAnswer(userVal, expectedSpec) {
    const normUser = this.normalizeTextAnswer(userVal);
    if (!normUser) return false;
    const candidates = Array.isArray(expectedSpec)
      ? expectedSpec.flatMap(item => String(item ?? '').split('|'))
      : String(expectedSpec ?? '').split('|');
    return candidates.some((cand) => {
      const normCand = this.normalizeTextAnswer(cand);
      return Boolean(normCand) && normCand === normUser;
    });
  },

  _evaluateClozeAnswers(userVals, expectedBlanks) {
    const blanks = Array.isArray(expectedBlanks)
      ? expectedBlanks.map(b => String(b ?? '').trim()).filter(Boolean)
      : (expectedBlanks ? [String(expectedBlanks).trim()] : []);
    if (blanks.length === 0) return { isCorrect: false, perBlank: [], expectedBlanks: [] };
    let vals;
    if (Array.isArray(userVals)) vals = userVals;
    else if (blanks.length > 1 && typeof userVals === 'string') vals = userVals.split(/[\r\n,;]+/).map(s => s.trim());
    else vals = [userVals];
    const perBlank = blanks.map((exp, idx) => this.compareTextAnswer(vals[idx] ?? '', exp));
    return { isCorrect: perBlank.every(Boolean), perBlank, expectedBlanks: blanks };
  },

  compareClozeAnswers(userVals, expectedBlanks) {
    return this._evaluateClozeAnswers(userVals, expectedBlanks).isCorrect;
  },

  compareMultiSelectAnswer(selectedIndices, correctIndices) {
    const sel = Array.from(new Set((Array.isArray(selectedIndices) ? selectedIndices : []).filter(Number.isInteger))).sort((a, b) => a - b);
    const cor = Array.from(new Set((Array.isArray(correctIndices) ? correctIndices : []).filter(Number.isInteger))).sort((a, b) => a - b);
    return sel.length > 0 && sel.length === cor.length && sel.every((val, i) => val === cor[i]);
  },

  getCorrectOptionIndices(card) {
    if (typeof globalThis !== 'undefined' && globalThis.TinhMinhOptionResolver?.resolveCanonicalCorrectIndices) {
      return globalThis.TinhMinhOptionResolver.resolveCanonicalCorrectIndices(card);
    }
    const idx = this.getCorrectOptionIndex(card);
    return idx >= 0 ? [idx] : [];
  },

  nextFlashcardReview(event) {
    if (typeof this.stopSpeech === 'function') this.stopSpeech();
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

  _flashcardFlipEndHandler: null,
  _flashcardFlipEndEl: null,
  _flashcardResetRafId: null,
  _flashcardSwitchRafId: null,

  _clearFlashcardFlipState(flashcard = null) {
    if (this._flashcardFlipEndEl && this._flashcardFlipEndHandler && typeof this._flashcardFlipEndEl.removeEventListener === 'function') {
      this._flashcardFlipEndEl.removeEventListener('transitionend', this._flashcardFlipEndHandler);
    }
    if (this._flashcardFlipEndEl && this._flashcardFlipEndEl.style) {
      this._flashcardFlipEndEl.style.willChange = 'auto';
    }
    this._flashcardFlipEndHandler = null;
    this._flashcardFlipEndEl = null;
    if (flashcard && flashcard.style) {
      flashcard.style.willChange = 'auto';
    }
    if (this._flashcardResetRafId !== null && this._flashcardResetRafId !== undefined) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._flashcardResetRafId);
      this._flashcardResetRafId = null;
    }
    if (this._flashcardSwitchRafId !== null && this._flashcardSwitchRafId !== undefined) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._flashcardSwitchRafId);
      this._flashcardSwitchRafId = null;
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
      this._clearFlashcardFlipState(flashcard);
      flashcard.style.transition = 'none';
      flashcard.classList.remove('flipped');
      if (typeof requestAnimationFrame === 'function') {
        this._flashcardResetRafId = requestAnimationFrame(() => {
          this._flashcardResetRafId = null;
          flashcard.style.transition = '';
        });
      } else {
        flashcard.style.transition = '';
      }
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
    const cardType = typeof this.getCardType === 'function' ? this.getCardType(card) : (card.type || 'multiple_choice');
    if (tagFront) {
      const typeBadge = typeof this.getCardTypeBadgeHtml === 'function'
        ? this.getCardTypeBadgeHtml(card)
        : (card.type === 'numeric' ? '<span class="topic-badge topic-badge--numeric">Điền số</span>' : '');
      tagFront.innerHTML = `
        <span class="topic-badge"><svg class="mono-icon mono-icon--13-gap" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>${this._escapeHtml(card.topic || card.tag || 'Chung')}</span>
        <span class="difficulty-badge difficulty-${diff}">● ${diffLabel}</span>
        ${typeBadge}
      `;
    }

    const qEl = document.getElementById('flashcard-question-text');
    if (qEl) {
      const qHtml = (cardType === 'cloze' && typeof this.formatClozeQuestion === 'function')
        ? this.formatClozeQuestion(card.question, { mode: 'masked' })
        : this.formatRichText(card.question);
      if (typeof this.setSafeHtml === 'function') this.setSafeHtml(qEl, qHtml);
      else qEl.innerHTML = qHtml;
    }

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

    let correctOptHtml = '';
    let correctOptImg = null;
    if (cardType === 'numeric') {
      correctOptHtml = this.formatRichText(card.correct_answer !== undefined ? card.correct_answer : '');
    } else if (cardType === 'short_text') {
      const synonyms = String(card.correct_answer ?? '')
        .split('|')
        .map(s => s.trim())
        .filter(Boolean);
      correctOptHtml = synonyms.length > 0
        ? `<div class="flashcard-short-answers">${synonyms.map(ans => `<span class="bank-answer-pill">${this.formatRichText(ans)}</span>`).join('')}</div>`
        : '';
    } else if (cardType === 'cloze') {
      correctOptHtml = typeof this.formatClozeQuestion === 'function'
        ? this.formatClozeQuestion(card.question, { mode: 'revealed' })
        : this.formatRichText(card.correct_answer || '');
    } else if (cardType === 'multi_select') {
      const indices = typeof this.getCorrectOptionIndices === 'function'
        ? this.getCorrectOptionIndices(card)
        : [this.getCorrectOptionIndex(card)].filter(i => i >= 0);
      const itemsHtml = indices.map((cIdx) => {
        const rawAns = this.getCardRawOptionAt(card, cIdx);
        const { letter, cleanText } = this.cleanOptionText(rawAns, cIdx);
        const rawOpt = card.rawOptions && card.rawOptions[cIdx];
        const img = (rawOpt && rawOpt.image) || (card.options && card.options[cIdx] && card.options[cIdx].image) || null;
        if (!correctOptImg && img) correctOptImg = img;
        const labelStr = cleanText ? `${letter}. ${cleanText}` : `${letter}.`;
        return `<div class="flashcard-multi-answer-item"><span class="flashcard-multi-check" aria-hidden="true">✓</span><span>${this.formatRichText(labelStr)}</span></div>`;
      }).join('');
      correctOptHtml = `<div class="flashcard-multi-answers">${itemsHtml}</div>`;
    } else {
      const cIdx = this.getCorrectOptionIndex(card);
      const rawAns = this.getCardRawOptionAt(card, cIdx);
      const { letter, cleanText } = this.cleanOptionText(rawAns, cIdx);
      const correctOpt = cleanText ? `${letter}. ${cleanText}` : `${letter}.`;
      correctOptHtml = this.formatRichText(correctOpt);
      const rawOpt = card.rawOptions && card.rawOptions[cIdx];
      correctOptImg = (rawOpt && rawOpt.image) || (card.options && card.options[cIdx] && card.options[cIdx].image) || null;
    }
    const ansEl = document.getElementById('flashcard-answer-text');
    if (ansEl) {
      if (typeof this.setSafeHtml === 'function') this.setSafeHtml(ansEl, correctOptHtml);
      else ansEl.innerHTML = correctOptHtml;
    }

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
      if (expEl) {
        const expHtml = this.formatRichText(card.explanation);
        if (typeof this.setSafeHtml === 'function') this.setSafeHtml(expEl, expHtml);
        else expEl.innerHTML = expHtml;
      }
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

    if (
      this.currentView === 'study' &&
      typeof this.getTtsAutoRead === 'function' &&
      this.getTtsAutoRead() &&
      typeof this.speakText === 'function'
    ) {
      this.speakText(card.question || '', { maskCloze: true, buttonId: 'btn-flashcard-tts-front' });
    }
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
    if (typeof this.stopSpeech === 'function') this.stopSpeech();
    const flashcard = document.getElementById('active-flashcard');
    if (!flashcard) return;

    this._clearFlashcardFlipState(flashcard);
    if (flashcard.style.transition === 'none') {
      flashcard.style.transition = '';
    }
    flashcard.style.willChange = 'transform';
    flashcard.classList.toggle('flipped');
    sounds.playFlip();

    const onFlipEnd = (e) => {
      if (e && e.target && e.target !== flashcard) return;
      this._clearFlashcardFlipState(flashcard);
    };
    this._flashcardFlipEndEl = flashcard;
    this._flashcardFlipEndHandler = onFlipEnd;
    flashcard.addEventListener('transitionend', onFlipEnd);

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
    if (typeof this.stopSpeech === 'function') this.stopSpeech();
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
      this._clearFlashcardFlipState(flashcardEl);
      flashcardEl.style.transition = 'none';
      flashcardEl.classList.remove('flipped', 'switching-out', 'switching-in-start');
      this.renderActiveStudyCard();
      this._clearFlashcardFlipState(flashcardEl);
      flashcardEl.style.transition = 'none';
      flashcardEl.style.transform = 'translate3d(26px, 0, 0) scale(0.985) rotateY(0deg)';
      if (typeof requestAnimationFrame === 'function') {
        this._flashcardSwitchRafId = requestAnimationFrame(() => {
          this._flashcardSwitchRafId = null;
          flashcardEl.style.transition = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)';
          flashcardEl.style.transform = '';
        });
      } else {
        flashcardEl.style.transition = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)';
        flashcardEl.style.transform = '';
      }
      this._isSwitchingFlashcard = false;
    } else {
      this.renderActiveStudyCard();
    }
  }
};
