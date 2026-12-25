export const studyQuizModule = {
  _renderQuizContent(card) {
    const cardType = this.getCardType(card);
    const tagEl = document.getElementById('quiz-card-tag');
    const diff = this.normalizeDifficulty(card.difficulty);
    const diffLabel = diff === 'easy' ? 'Dễ' : diff === 'hard' ? 'Khó' : 'Trung bình';
    const typeBadge = typeof this.getCardTypeBadgeHtml === 'function' ? this.getCardTypeBadgeHtml(card) : '';
    if (tagEl) {
      tagEl.innerHTML = `
        <span class="topic-badge">${this._escapeHtml(card.topic || card.tag || 'Chung')}</span>
        <span class="difficulty-badge difficulty-${diff}">● ${diffLabel}</span>
        ${typeBadge}
      `;
    }

    const answeredState = this.activeSession?.userAnswers?.[this.activeSession.currentIndex];
    const isAnswered = Boolean(answeredState);

    const qTextEl = document.getElementById('quiz-card-question');
    if (qTextEl) {
      const qHtml = (cardType === 'cloze' && typeof this.formatClozeQuestion === 'function')
        ? this.formatClozeQuestion(card.question, {
            mode: isAnswered ? 'revealed' : 'masked',
            userAnswers: answeredState?.userVals,
            results: answeredState?.perBlank
          })
        : this.formatRichText(card.question);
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

    const veil = document.getElementById('quiz-blind-veil');
    const optionsContainer = document.getElementById('quiz-options-container');
    const numericContainer = document.getElementById('quiz-numeric-container');
    const multiSubmitWrap = document.getElementById('quiz-multi-submit-wrap');
    const isInputType = card.type === 'numeric' || cardType === 'short_text' || cardType === 'cloze';

    if (isInputType) {
      if (veil) {
        veil.style.setProperty('display', 'none', 'important');
        veil.classList.add('hidden-mode', 'is-hidden');
      }
      if (optionsContainer) {
        optionsContainer.innerHTML = '';
        optionsContainer.style.setProperty('display', 'none', 'important');
        optionsContainer.classList.add('hidden-mode');
      }
      if (multiSubmitWrap) multiSubmitWrap.classList.add('is-hidden');
      if (numericContainer) {
        numericContainer.classList.remove('is-hidden');
        numericContainer.style.display = 'block';
        const labelEl = document.getElementById('quiz-numeric-label');
        const clozeInputsEl = document.getElementById('quiz-cloze-inputs');
        const numInput = document.getElementById('quiz-numeric-input');
        const submitBtn = document.getElementById('btn-quiz-numeric-submit');
        const feedbackEl = document.getElementById('quiz-numeric-feedback');
        const expectedBlanks = cardType === 'cloze' ? this._getClozeExpectedBlanks(card) : [];
        const isMultiBlankCloze = cardType === 'cloze' && expectedBlanks.length >= 2;
        const clozeMeta = cardType === 'cloze' && typeof this.extractClozeBlanks === 'function'
          ? this.extractClozeBlanks(card.question || '')
          : [];

        if (labelEl) {
          labelEl.textContent = cardType === 'numeric'
            ? 'Nhập đáp án số:'
            : (cardType === 'short_text'
              ? 'Nhập câu trả lời ngắn:'
              : (isMultiBlankCloze ? 'Điền các chỗ trống theo thứ tự:' : 'Điền từ / cụm từ còn thiếu:'));
        }

        if (isMultiBlankCloze && clozeInputsEl) {
          if (numInput) numInput.classList.add('is-hidden');
          clozeInputsEl.classList.remove('is-hidden');
          const curVals = Array.isArray(answeredState?.userVals) ? answeredState.userVals : [];
          const fieldsHtml = expectedBlanks.map((_, bIdx) => {
            const hint = clozeMeta[bIdx]?.hint || '';
            const ph = hint ? `Gợi ý: ${hint}` : `Nhập đáp án chỗ trống ${bIdx + 1}...`;
            const valAttr = isAnswered ? this._escapeHtml(String(curVals[bIdx] ?? '')) : '';
            return `
              <div class="quiz-cloze-field">
                <label class="quiz-cloze-label" for="quiz-cloze-input-${bIdx}">Chỗ trống ${bIdx + 1}:</label>
                <input type="text" id="quiz-cloze-input-${bIdx}" class="numeric-input quiz-cloze-input" data-cloze-idx="${bIdx}" data-keydown-action="quiz-numeric-enter" placeholder="${this._escapeHtml(ph)}" value="${valAttr}" autocomplete="off"${isAnswered ? ' disabled' : ''}>
              </div>
            `;
          }).join('');
          if (typeof this.setSafeHtml === 'function') this.setSafeHtml(clozeInputsEl, fieldsHtml);
          else clozeInputsEl.innerHTML = fieldsHtml;
          if (!isAnswered) {
            const firstCloze = clozeInputsEl.querySelector?.('.quiz-cloze-input');
            if (firstCloze && typeof firstCloze.focus === 'function') firstCloze.focus();
          }
        } else {
          if (clozeInputsEl) {
            clozeInputsEl.classList.add('is-hidden');
            clozeInputsEl.innerHTML = '';
          }
          if (numInput) {
            numInput.classList.remove('is-hidden');
            numInput.inputMode = cardType === 'numeric' ? 'decimal' : 'text';
            const firstHint = clozeMeta[0]?.hint || '';
            numInput.placeholder = cardType === 'numeric'
              ? 'Ví dụ: 3.14 hoặc 12,5'
              : (cardType === 'cloze'
                ? (firstHint ? `Gợi ý: ${firstHint}` : 'Nhập từ / cụm từ còn thiếu...')
                : 'Nhập câu trả lời ngắn...');
          }
        }

        if (isAnswered) {
          if (numInput && !isMultiBlankCloze) {
            numInput.value = answeredState.userVal !== undefined ? answeredState.userVal : '';
            numInput.disabled = true;
          }
          if (submitBtn) submitBtn.disabled = true;
          const expectedDisplay = cardType === 'cloze'
            ? expectedBlanks.map(b => this._formatAcceptedAnswerDisplay(b)).join(' | ')
            : this._formatAcceptedAnswerDisplay(card.correct_answer);
          const shownUser = Array.isArray(answeredState.userVals)
            ? answeredState.userVals.map(v => String(v ?? '').trim() || '∅').join(' | ')
            : (answeredState.userVal || '');
          this._renderNumericFeedback(feedbackEl, answeredState.isCorrect, shownUser, expectedDisplay);
        } else {
          if (numInput && !isMultiBlankCloze) {
            numInput.value = '';
            numInput.disabled = false;
            numInput.focus();
          }
          if (submitBtn) submitBtn.disabled = false;
          if (feedbackEl) {
            feedbackEl.classList.add('is-hidden');
            feedbackEl.style.display = 'none';
            feedbackEl.innerHTML = '';
          }
        }
      }
    } else {
      if (numericContainer) {
        numericContainer.classList.add('is-hidden');
        numericContainer.style.display = 'none';
      }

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
        if (multiSubmitWrap) multiSubmitWrap.classList.add('is-hidden');
      } else {
        if (veil) {
          veil.style.setProperty('display', 'none', 'important');
          veil.classList.add('hidden-mode', 'is-hidden');
        }
        this._renderOptionsBlock(card, answeredState);
      }
    }

    const isBlindUnrevealed = Boolean(this.activeSession?.blindMode) && !isAnswered && !this.activeSession?.blindRevealed;
    if (isAnswered) {
      this._showQuizAnsweredControls(card, false);
      this._syncQuizGuessOverrideUI(this.activeSession);
    } else {
      const expBox = document.getElementById('quiz-explanation-box');
      const fastNextBtn = document.getElementById('btn-quiz-fast-next');
      const cardNextBtn = document.getElementById('btn-quiz-card-next');
      const footerActions = document.querySelector('.quiz-footer-actions');
      const nextBtn = document.getElementById('btn-quiz-next');
      this._syncQuizGuessOverrideUI(this.activeSession);
      if (expBox) {
        expBox.classList.remove('show');
        if (isBlindUnrevealed) expBox.style.setProperty('display', 'none', 'important');
        else expBox.style.removeProperty('display');
      }
      if (fastNextBtn) { fastNextBtn.classList.remove('show'); fastNextBtn.style.display = 'none'; }
      if (cardNextBtn) { cardNextBtn.classList.remove('show'); cardNextBtn.style.display = 'none'; }
      if (footerActions) {
        const showFooter = ((this.activeSession?.currentIndex || 0) > 0 || Boolean(this.activeSession?.lastActionSnapshot)) && !isBlindUnrevealed;
        footerActions.classList.toggle('show', showFooter);
        if (isBlindUnrevealed && !showFooter) footerActions.style.setProperty('display', 'none', 'important');
        else footerActions.style.removeProperty('display');
      }
      if (nextBtn) {
        nextBtn.classList.remove('show');
        nextBtn.style.visibility = 'hidden';
        nextBtn.style.opacity = '0';
        nextBtn.style.pointerEvents = 'none';
        nextBtn.style.display = 'none';
      }
    }

    if (
      !isAnswered &&
      this.currentView === 'study' &&
      typeof this.getTtsAutoRead === 'function' &&
      this.getTtsAutoRead() &&
      typeof this.speakText === 'function'
    ) {
      this.speakText(card.question || '', { maskCloze: true, buttonId: 'btn-card-tts' });
    }
  },

  getCorrectOptionIndex(card) {
    if (typeof globalThis !== 'undefined' && globalThis.TinhMinhOptionResolver?.resolveCanonicalCorrectIndex) {
      return globalThis.TinhMinhOptionResolver.resolveCanonicalCorrectIndex(card);
    }
    const cardType = String(card?.type || '').trim().toLowerCase();
    if (!card || cardType === 'numeric' || cardType === 'short_text' || cardType === 'cloze') return -1;
    const opts = card.options || card.rawOptions || [];
    const rawId = card.correct_option_id ?? card.correctOptionId ?? null;
    if (rawId !== null && rawId !== undefined && String(rawId).trim() !== '') {
      const targetId = String(rawId).trim().toLowerCase();
      const byRawId = Array.isArray(card.rawOptions) ? card.rawOptions.findIndex((ro, idx) => idx < opts.length && ro && typeof ro === 'object' && ro.id !== undefined && String(ro.id).trim().toLowerCase() === targetId) : -1;
      if (byRawId !== -1) return byRawId;
      const byObjId = opts.findIndex((o) => typeof o === 'object' && o !== null && o.id !== undefined && String(o.id).trim().toLowerCase() === targetId);
      if (byObjId !== -1) return byObjId;
      if (/^[a-z]$/.test(targetId) && targetId.charCodeAt(0) - 97 < opts.length) return targetId.charCodeAt(0) - 97;
    }
    return (typeof card.answerIndex === 'number' && card.answerIndex >= 0 && card.answerIndex < opts.length) ? card.answerIndex : 0;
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

    const prefixMatch = text.match(/^(?:[A-Ga-g])[\.\)\:]\s+(.*)$/s);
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
    const cardType = this.getCardType(card);
    const isMulti = cardType === 'multi_select';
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
      session.pendingMultiSelect = session.pendingMultiSelect || {};
    }

    let shuffledList;
    if (session && session.cardShuffledOptions?.[session.currentIndex]) {
      shuffledList = session.cardShuffledOptions[session.currentIndex];
    } else {
      const originalOptions = card.options || [];
      const correctIndices = this.getCorrectOptionIndices(card);
      const correctSet = new Set(correctIndices);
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
          isCorrect: correctSet.has(idx)
        };
      });

      shuffledList = typeof this.smartShuffleOptions === 'function' ? this.smartShuffleOptions(prepared) : this.shuffleArray(prepared);
      if (session) {
        session.cardShuffledOptions[session.currentIndex] = shuffledList;
      }
    }

    const defaultLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const isAnswered = Boolean(answeredState);
    const pendingSet = new Set(
      isMulti && !isAnswered && Array.isArray(session?.pendingMultiSelect?.[session.currentIndex])
        ? session.pendingMultiSelect[session.currentIndex]
        : []
    );
    const answeredPickedSet = new Set(
      isMulti && isAnswered && Array.isArray(answeredState?.selectedIndices)
        ? answeredState.selectedIndices
        : []
    );

    const multiSubmitWrap = document.getElementById('quiz-multi-submit-wrap');
    const multiSubmitBtn = document.getElementById('btn-quiz-multi-submit');
    if (multiSubmitWrap) {
      if (isMulti && !isAnswered) {
        multiSubmitWrap.classList.remove('is-hidden');
        if (multiSubmitBtn) multiSubmitBtn.disabled = pendingSet.size === 0;
      } else {
        multiSubmitWrap.classList.add('is-hidden');
      }
    }

    shuffledList.forEach((optObj, displayIdx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = isMulti ? 'quiz-option-btn quiz-option-btn--multi' : 'quiz-option-btn';
      btn.dataset.index = displayIdx;
      if (isMulti) {
        btn.setAttribute('role', 'checkbox');
        const checkedNow = isAnswered ? answeredPickedSet.has(displayIdx) : pendingSet.has(displayIdx);
        btn.setAttribute('aria-checked', checkedNow ? 'true' : 'false');
      }

      const { letter, cleanText } = this.cleanOptionText(optObj.text, displayIdx);
      const displayLetter = defaultLetters[displayIdx] || letter;
      const optImgHtml = optObj.image ? this.renderCardImageHtml(optObj.image, 'Đáp án ' + displayLetter, true) : '';
      const checkboxHtml = isMulti ? '<span class="quiz-option-checkbox" aria-hidden="true"></span>' : '';

      const btnHtml = `
        ${checkboxHtml}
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
        if (isMulti) {
          const picked = answeredPickedSet.has(displayIdx);
          if (picked) btn.classList.add('selected');
          if (picked && optObj.isCorrect) {
            btn.classList.add('correct');
          } else if (!picked && optObj.isCorrect) {
            btn.classList.add('missed-correct');
          } else if (picked && !optObj.isCorrect) {
            btn.classList.add('incorrect');
          }
        } else {
          if (optObj.isCorrect) {
            btn.classList.add('correct');
          } else if (displayIdx === answeredState.selectedIdx && !answeredState.isCorrect) {
            btn.classList.add('incorrect');
          }
        }
        this._setOptionStatusIcon(btn);
      } else if (isMulti) {
        if (pendingSet.has(displayIdx)) btn.classList.add('selected');
        btn.onclick = () => this.toggleMultiSelectOption(displayIdx);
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

  toggleMultiSelectOption(displayIdx) {
    const session = this.activeSession;
    if (!session) return false;
    const card = session.cards?.[session.currentIndex];
    if (!card || this.getCardType(card) !== 'multi_select') return false;
    if (session.userAnswers?.[session.currentIndex] !== undefined) return false;
    if (!Number.isInteger(displayIdx) || displayIdx < 0) return false;

    session.pendingMultiSelect = session.pendingMultiSelect || {};
    const cur = Array.isArray(session.pendingMultiSelect[session.currentIndex])
      ? session.pendingMultiSelect[session.currentIndex]
      : [];
    const set = new Set(cur);
    if (set.has(displayIdx)) set.delete(displayIdx);
    else set.add(displayIdx);
    const nextArr = Array.from(set).sort((a, b) => a - b);
    session.pendingMultiSelect[session.currentIndex] = nextArr;

    const optionsContainer = typeof document !== 'undefined' ? document.getElementById('quiz-options-container') : null;
    if (optionsContainer && typeof optionsContainer.querySelectorAll === 'function') {
      optionsContainer.querySelectorAll('.quiz-option-btn--multi').forEach((btn) => {
        const idx = parseInt(btn.dataset.index, 10);
        const active = set.has(idx);
        btn.classList.toggle('selected', active);
        btn.setAttribute('aria-checked', active ? 'true' : 'false');
      });
    }
    const submitBtn = typeof document !== 'undefined' ? document.getElementById('btn-quiz-multi-submit') : null;
    if (submitBtn) submitBtn.disabled = nextArr.length === 0;
    return true;
  },

  async submitMultiSelectAnswer() {
    const session = this.activeSession;
    if (!session) return false;
    const card = session.cards?.[session.currentIndex];
    if (!card || this.getCardType(card) !== 'multi_select') return false;
    if (!session.userAnswers) session.userAnswers = {};
    if (session.userAnswers[session.currentIndex] !== undefined) return false;

    const selectedIndices = Array.from(
      new Set((session.pendingMultiSelect?.[session.currentIndex] || []).filter(Number.isInteger))
    ).sort((a, b) => a - b);
    if (selectedIndices.length === 0) {
      this.showToast?.('Vui lòng chọn ít nhất một đáp án!', 'warning');
      return false;
    }

    const snapshot = this._createStudyActionSnapshot(session, card);
    session.lastActionSnapshot = snapshot;

    const answerIndexAtSubmit = session.currentIndex;
    const shuffledList = session.cardShuffledOptions?.[answerIndexAtSubmit];
    let correctIndices;
    if (Array.isArray(shuffledList) && shuffledList.length > 0) {
      correctIndices = shuffledList
        .map((o, idx) => (o && o.isCorrect ? idx : -1))
        .filter(idx => idx !== -1);
    } else {
      correctIndices = this.getCorrectOptionIndices(card);
    }

    const isCorrect = this.compareMultiSelectAnswer(selectedIndices, correctIndices);
    session.userAnswers[answerIndexAtSubmit] = {
      type: 'multi_select',
      selectedIndices,
      correctIndices,
      isCorrect
    };
    if (session.pendingMultiSelect) {
      delete session.pendingMultiSelect[answerIndexAtSubmit];
    }

    this.clearPerQuestionTimer();

    if (isCorrect) {
      sounds.playCorrect();
      session.correctCount++;
    } else {
      sounds.playIncorrect();
      session.incorrectCount++;
    }

    const selectedSet = new Set(selectedIndices);
    const correctSet = new Set(correctIndices);
    const optionBtns = typeof document !== 'undefined' ? document.querySelectorAll('.quiz-option-btn') : [];
    optionBtns.forEach((btn) => {
      btn.disabled = true;
      const idx = parseInt(btn.dataset.index, 10);
      const picked = selectedSet.has(idx);
      const shouldSelect = correctSet.has(idx);
      btn.classList.remove('correct', 'incorrect', 'missed-correct');
      if (picked && shouldSelect) {
        btn.classList.add('correct');
      } else if (!picked && shouldSelect) {
        btn.classList.add('missed-correct');
      } else if (picked && !shouldSelect) {
        btn.classList.add('incorrect');
      }
      this._setOptionStatusIcon(btn);
    });

    const multiSubmitWrap = typeof document !== 'undefined' ? document.getElementById('quiz-multi-submit-wrap') : null;
    if (multiSubmitWrap) multiSubmitWrap.classList.add('is-hidden');

    if (!Array.isArray(session.answeredList)) session.answeredList = [];
    session.answeredList.push({
      index: answerIndexAtSubmit,
      card,
      selectedIndices,
      isCorrect,
      shuffledOptions: Array.isArray(shuffledList) ? shuffledList : null
    });

    await this._finalizeQuizAnswerUI(session, card, { isCorrect, snapshot, scrollNext: false });
    if (this.activeSession === session && !snapshot._cancelled) this.saveActiveSessionState();
    return true;
  },

  _renderNumericFeedback(feedbackEl, isCorrect, shownUser, expectedDisplay) {
    if (!feedbackEl) return;
    feedbackEl.classList.remove('is-hidden');
    feedbackEl.style.display = 'block';
    feedbackEl.className = `numeric-feedback ${isCorrect ? 'correct' : 'incorrect'}`;
    const html = isCorrect
      ? `Chính xác! Đáp án đúng: <b>${this._escapeHtml(expectedDisplay)}</b>`
      : `Chưa chính xác. Bạn nhập: <i>${this._escapeHtml(shownUser)}</i>. Đáp án đúng: <b>${this._escapeHtml(expectedDisplay)}</b>`;
    if (typeof this.setSafeHtml === 'function') this.setSafeHtml(feedbackEl, html);
    else feedbackEl.innerHTML = html;
  },

  _showQuizAnsweredControls(card, scrollNext = false) {
    const expBox = document.getElementById('quiz-explanation-box');
    const expText = document.getElementById('quiz-explanation-text');
    const footerActions = document.querySelector('.quiz-footer-actions');
    if (expBox) expBox.style.removeProperty('display');
    if (footerActions) { footerActions.style.removeProperty('display'); footerActions.classList.add('show'); }
    if (expBox && expText) {
      const exp = this.remapExplanationLetters(card.explanation || 'Không có giải thích thêm.', this.getOptionLetterMap(card));
      const expHtml = this.formatRichText(exp);
      if (typeof this.setSafeHtml === 'function') this.setSafeHtml(expText, expHtml);
      else expText.innerHTML = expHtml;
      expBox.classList.add('show');
    }
    const fastNextBtn = document.getElementById('btn-quiz-fast-next');
    if (fastNextBtn) { fastNextBtn.classList.add('show'); fastNextBtn.style.display = 'inline-flex'; }
    const cardNextBtn = document.getElementById('btn-quiz-card-next');
    if (cardNextBtn) { cardNextBtn.classList.add('show'); cardNextBtn.style.display = 'inline-flex'; cardNextBtn.style.pointerEvents = 'auto'; cardNextBtn.style.visibility = 'visible'; }
    const nextBtn = document.getElementById('btn-quiz-next');
    if (nextBtn) {
      nextBtn.classList.add('show');
      nextBtn.style.visibility = 'visible'; nextBtn.style.opacity = '1'; nextBtn.style.pointerEvents = 'auto'; nextBtn.style.display = 'inline-flex';
      nextBtn.focus({ preventScroll: true });
      if (scrollNext) setTimeout(() => { if (typeof nextBtn.scrollIntoView === 'function') nextBtn.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 50);
    }
  },

  async _finalizeQuizAnswerUI(session, card, { isCorrect, snapshot, scrollNext = true }) {
    this._showQuizAnsweredControls(card, scrollNext);
    this._syncStudyUndoButtonUI(session);
    this._syncQuizGuessOverrideUI(session);
    await this._applyStudyAnswerPersistence(session, card, {
      isCorrect,
      rating: isCorrect ? 3 : 1,
      mode: session.mode,
      awaitDb: true,
      snapshot
    });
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

    const cardType = this.getCardType(card);
    const expectedBlanks = cardType === 'cloze' ? this._getClozeExpectedBlanks(card) : [];
    const isMultiBlankCloze = cardType === 'cloze' && expectedBlanks.length >= 2;
    const inputEl = document.getElementById('quiz-numeric-input');
    const clozeInputs = isMultiBlankCloze
      ? Array.from(document.querySelectorAll('#quiz-cloze-inputs .quiz-cloze-input'))
      : [];

    let userVal = '';
    let userVals = null;
    if (isMultiBlankCloze && clozeInputs.length > 0) {
      userVals = clozeInputs.map(el => (el.value || '').trim());
      if (userVals.every(v => !v)) {
        this.showToast('Vui lòng điền ít nhất một chỗ trống!', 'warning');
        if (clozeInputs[0]) clozeInputs[0].focus();
        return;
      }
      userVal = userVals.join(' | ');
    } else {
      userVal = inputEl ? inputEl.value.trim() : '';
      if (!userVal) {
        this.showToast(
          cardType === 'numeric'
            ? 'Vui lòng nhập một giá trị số!'
            : (cardType === 'cloze' ? 'Vui lòng điền đáp án còn thiếu!' : 'Vui lòng nhập câu trả lời!'),
          'warning'
        );
        if (inputEl) inputEl.focus();
        return;
      }
      if (cardType === 'cloze') userVals = [userVal];
    }

    const snapshot = this._createStudyActionSnapshot(session, card);
    session.lastActionSnapshot = snapshot;

    let isCorrect = false;
    let perBlank = null;
    if (cardType === 'cloze') {
      const evalRes = this._evaluateClozeAnswers(userVals, expectedBlanks);
      isCorrect = evalRes.isCorrect;
      perBlank = evalRes.perBlank;
    } else if (cardType === 'short_text') {
      isCorrect = this.compareTextAnswer(userVal, card.correct_answer);
    } else {
      isCorrect = this.compareNumericAnswer(userVal, card.correct_answer);
    }

    const expectedDisplay = cardType === 'cloze'
      ? expectedBlanks.map(b => this._formatAcceptedAnswerDisplay(b)).join(' | ')
      : this._formatAcceptedAnswerDisplay(card.correct_answer);

    const answerIndexAtSubmit = session.currentIndex;
    session.userAnswers[answerIndexAtSubmit] = {
      type: cardType,
      userVal: userVal,
      ...(userVals ? { userVals } : {}),
      ...(perBlank ? { perBlank } : {}),
      correctVal: expectedDisplay,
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

    if (isMultiBlankCloze) {
      clozeInputs.forEach(el => { el.disabled = true; });
    } else if (inputEl) {
      inputEl.disabled = true;
    }
    const submitBtn = document.getElementById('btn-quiz-numeric-submit');
    if (submitBtn) submitBtn.disabled = true;

    if (cardType === 'cloze' && typeof this.formatClozeQuestion === 'function') {
      const qTextEl = document.getElementById('quiz-card-question');
      if (qTextEl) {
        const revealedHtml = this.formatClozeQuestion(card.question, {
          mode: 'revealed',
          userAnswers: userVals,
          results: perBlank
        });
        if (typeof this.setSafeHtml === 'function') this.setSafeHtml(qTextEl, revealedHtml);
        else qTextEl.innerHTML = revealedHtml;
      }
    }

    this._renderNumericFeedback(document.getElementById('quiz-numeric-feedback'), isCorrect, userVal, expectedDisplay);

    if (!Array.isArray(session.answeredList)) session.answeredList = [];
    session.answeredList.push({
      index: answerIndexAtSubmit,
      card: card,
      userVal: userVal,
      ...(userVals ? { userVals } : {}),
      isCorrect: isCorrect
    });

    await this._finalizeQuizAnswerUI(session, card, { isCorrect, snapshot, scrollNext: true });
    if (this.activeSession === session && !snapshot._cancelled) this.saveActiveSessionState();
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

    const answerIndexAtSubmit = session.currentIndex;
    const shuffledOptsAtSubmit = Array.isArray(optList) ? optList : (session.cardShuffledOptions?.[answerIndexAtSubmit] || null);
    session.userAnswers[answerIndexAtSubmit] = {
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

    if (!Array.isArray(session.answeredList)) session.answeredList = [];
    session.answeredList.push({
      index: answerIndexAtSubmit,
      card: card,
      selectedIdx: selectedIdx,
      isCorrect: isCorrect,
      shuffledOptions: shuffledOptsAtSubmit
    });

    await this._finalizeQuizAnswerUI(session, card, { isCorrect, snapshot, scrollNext: true });
    if (this.activeSession === session && !snapshot._cancelled) this.saveActiveSessionState();
  },

  nextStudyQuestion() {
    if (typeof this.stopSpeech === 'function') this.stopSpeech();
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
    if (typeof this.stopSpeech === 'function') this.stopSpeech();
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

  // Right-pinned ✓/✕/! lives in its own span so it never lands on an orphan line under $$...$$ math.
  _setOptionStatusIcon(btn) {
    const icon = btn.querySelector?.('.opt-status-icon');
    if (!icon) return;
    icon.textContent = btn.classList.contains('correct') ? '✓' : (btn.classList.contains('incorrect') ? '✕' : (btn.classList.contains('missed-correct') ? '!' : ''));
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
    const cardType = this.getCardType(card);
    if (!card || cardType === 'numeric' || cardType === 'short_text' || cardType === 'cloze') return false;
    const isAnswered = session.userAnswers?.[session.currentIndex] !== undefined;
    return Boolean(session.blindMode) && !isAnswered && !session.blindRevealed;
  },

  selectStudyQuizOptionByIndex(optIdx) {
    const session = this.activeSession;
    if (!session || session.mode === 'flashcard') return false;
    const card = session.cards?.[session.currentIndex];
    const cardType = this.getCardType(card);
    if (!card || cardType === 'numeric' || cardType === 'short_text' || cardType === 'cloze') return false;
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

    if (cardType === 'multi_select') {
      const shuffledList = session.cardShuffledOptions?.[session.currentIndex];
      const count = Array.isArray(shuffledList) && shuffledList.length > 0
        ? shuffledList.length
        : (card.options || card.rawOptions || []).length;
      if (optIdx >= count) return false;
      return this.toggleMultiSelectOption(optIdx);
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
