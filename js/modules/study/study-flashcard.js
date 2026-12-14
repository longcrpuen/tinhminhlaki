export const studyFlashcardModule = {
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
      const typeBadge = card.type === 'numeric' ? '<span class="topic-badge topic-badge--numeric">Điền số</span>' : '';
      tagFront.innerHTML = `
        <span class="topic-badge"><svg class="mono-icon mono-icon--13-gap" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>${this._escapeHtml(card.topic || card.tag || 'Chung')}</span>
        <span class="difficulty-badge difficulty-${diff}">● ${diffLabel}</span>
        ${typeBadge}
      `;
    }

    const qEl = document.getElementById('flashcard-question-text');
    if (qEl) {
      const qHtml = this.formatRichText(card.question);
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
    if (ansEl) {
      const ansHtml = this.formatRichText(correctOpt);
      if (typeof this.setSafeHtml === 'function') this.setSafeHtml(ansEl, ansHtml);
      else ansEl.innerHTML = ansHtml;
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
  }
};
