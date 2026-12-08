export const examModule = {
  _getExamAvailableCards() {
    const cache = this._examModalCache;
    if (!cache) return null;
    if (typeof this._resolveScopedCards === 'function') {
      return this._resolveScopedCards({
        allCards: cache.allCards || [],
        decks: cache.decks || [],
        subjectId: this.selectedExamSubjectId || 'all',
        scopeMode: this.examScopeMode || 'subject',
        selectedDeckIds: this.selectedExamDeckIds,
        lockedDeckId: this.examScopeMode !== 'decks' ? this.currentDeckIdForExam : null
      });
    }
    return cache.allCards || [];
  },

  _syncExamCountUI() {
    const scopedCards = this._getExamAvailableCards();
    const available = Array.isArray(scopedCards) ? scopedCards.length : (this.currentExamAvailableCount || 0);
    this.currentExamAvailableCount = available;

    const availEl = document.getElementById('exam-available-count');
    if (availEl) availEl.textContent = `Khả dụng: ${available} câu hỏi`;

    const allNumEl = document.getElementById('exam-all-count-num');
    if (allNumEl) allNumEl.textContent = String(available);

    const optAll = document.getElementById('exam-count-option-all');
    if (optAll && optAll.dataset) {
      optAll.dataset.label = 'Tất cả (' + available + ' câu)';
    }

    const maxAllowed = Math.max(1, available);
    const customInput = document.getElementById('exam-custom-count-input');
    if (customInput) {
      customInput.min = '1';
      customInput.max = String(maxAllowed);
      const parsed = parseInt(customInput.value, 10);
      const clamped = Number.isFinite(parsed)
        ? Math.max(1, Math.min(maxAllowed, parsed))
        : Math.min(maxAllowed, 10);
      customInput.value = String(clamped);
      this.syncNumberStepper?.(customInput);
    }

    const maxHint = document.getElementById('exam-custom-count-max-hint');
    if (maxHint) maxHint.textContent = `Tối đa ${available} câu`;

    if (this.selectedExamCountMode === 'all') {
      const labelEl = document.getElementById('exam-count-dropdown-label');
      if (labelEl) labelEl.textContent = `Tất cả (${available} câu)`;
    }

    this._syncStartButtonState?.('btn-exam-start', available);
  },

  async openExamModal(deckId = null) {
    this.currentDeckIdForExam = deckId;
    this.selectedExamCountMode = '10';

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
    this.selectedExamSubjectId = targetDeck?.subjectId || 'all';
    this.examScopeMode = deckId ? 'decks' : 'subject';
    this.selectedExamDeckIds = deckId ? new Set([String(deckId)]) : new Set();

    const countsBySubject = typeof this._buildSubjectCardCounts === 'function'
      ? this._buildSubjectCardCounts(allCards, decks)
      : new Map();
    this._examModalCache = { subjects, decks, allCards, countsBySubject };

    if (typeof this._renderModalSubjectDropdown === 'function') {
      this._renderModalSubjectDropdown({
        menuId: 'exam-subject-dropdown-menu',
        selectId: 'exam-subject-select',
        iconId: 'exam-subject-dropdown-icon',
        labelId: 'exam-subject-dropdown-label',
        action: 'select-exam-subject',
        subjects,
        selectedSubjectId: this.selectedExamSubjectId,
        countsBySubject,
        totalCount: allCards.length
      });
    }

    this._syncScopeToggleButtons?.('exam-scope-toggle', this.examScopeMode);
    const deckPickerWrap = document.getElementById('exam-deck-picker-wrap');
    if (deckPickerWrap) deckPickerWrap.hidden = (this.examScopeMode !== 'decks');
    this._renderModalDeckChips?.({
      containerId: 'exam-deck-chips',
      decks,
      allCards,
      subjectId: this.selectedExamSubjectId,
      selectedDeckIds: this.selectedExamDeckIds,
      action: 'toggle-exam-deck',
      toggleAllBtnId: 'btn-exam-toggle-all-decks'
    });

    const select = document.getElementById('exam-question-count');
    if (select) select.value = '10';

    const labelEl = document.getElementById('exam-count-dropdown-label');
    if (labelEl) labelEl.textContent = '10 câu (Tiêu chuẩn)';

    const menu = document.getElementById('exam-count-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', String(item.dataset.val) === '10');
      });
    }

    const customRow = document.getElementById('exam-custom-count-row');
    if (customRow) customRow.hidden = true;

    this._syncExamCountUI();

    const modal = document.getElementById('modal-exam-setup');
    if (modal) this._showModal(modal);
    if (typeof this.initNumberSteppers === 'function') this.initNumberSteppers(modal);
  },

  toggleExamSubjectDropdown(e) {
    if (typeof this._toggleModalCyberDropdownById === 'function') {
      this._toggleModalCyberDropdownById('exam-subject-dropdown-wrap', e);
    } else {
      this._toggleCyberDropdownById('exam-subject-dropdown-wrap', e);
    }
  },

  selectExamSubject(subjectId, label) {
    const targetSubj = subjectId || 'all';
    this.selectedExamSubjectId = targetSubj;

    const select = document.getElementById('exam-subject-select');
    if (select) select.value = targetSubj;

    const cache = this._examModalCache || {};
    const matchedSubj = (cache.subjects || []).find(s => String(s.id) === String(targetSubj));

    const iconEl = document.getElementById('exam-subject-dropdown-icon');
    if (iconEl) {
      iconEl.innerHTML = targetSubj === 'all'
        ? (typeof this.getMonoSvg === 'function' ? this.getMonoSvg('globe') : '')
        : (typeof this.renderSubjectIcon === 'function' ? this.renderSubjectIcon(matchedSubj?.icon) : '');
    }

    const labelEl = document.getElementById('exam-subject-dropdown-label');
    if (labelEl) {
      labelEl.textContent = label || matchedSubj?.name || (targetSubj === 'all' ? 'Tất cả môn học' : 'Chưa phân loại');
    }

    const menu = document.getElementById('exam-subject-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const isActive = item.dataset.subjectId === targetSubj;
        item.classList.toggle('active', isActive);
        item.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
    }

    if (!(this.selectedExamDeckIds instanceof Set)) this.selectedExamDeckIds = new Set();
    this._renderModalDeckChips?.({
      containerId: 'exam-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: targetSubj,
      selectedDeckIds: this.selectedExamDeckIds,
      action: 'toggle-exam-deck',
      toggleAllBtnId: 'btn-exam-toggle-all-decks'
    });

    this._syncExamCountUI();
    this.closeAllCyberDropdowns();
  },

  setExamScope(scope) {
    const nextScope = scope === 'decks' ? 'decks' : 'subject';
    this.examScopeMode = nextScope;
    this._syncScopeToggleButtons?.('exam-scope-toggle', nextScope);
    const wrap = document.getElementById('exam-deck-picker-wrap');
    if (wrap) wrap.hidden = (nextScope !== 'decks');
    const cache = this._examModalCache || {};
    if (!(this.selectedExamDeckIds instanceof Set)) this.selectedExamDeckIds = new Set();
    this._renderModalDeckChips?.({
      containerId: 'exam-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: this.selectedExamSubjectId || 'all',
      selectedDeckIds: this.selectedExamDeckIds,
      action: 'toggle-exam-deck',
      toggleAllBtnId: 'btn-exam-toggle-all-decks'
    });
    this._syncExamCountUI();
  },

  toggleExamDeck(deckId) {
    if (!deckId) return;
    if (!(this.selectedExamDeckIds instanceof Set)) this.selectedExamDeckIds = new Set();
    const key = String(deckId);
    if (this.selectedExamDeckIds.has(key)) {
      this.selectedExamDeckIds.delete(key);
    } else {
      this.selectedExamDeckIds.add(key);
    }
    const cache = this._examModalCache || {};
    this._renderModalDeckChips?.({
      containerId: 'exam-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: this.selectedExamSubjectId || 'all',
      selectedDeckIds: this.selectedExamDeckIds,
      action: 'toggle-exam-deck',
      toggleAllBtnId: 'btn-exam-toggle-all-decks'
    });
    this._syncExamCountUI();
  },

  toggleAllExamDecks() {
    const cache = this._examModalCache || {};
    const scopedDecks = typeof this._getDecksForSubject === 'function'
      ? this._getDecksForSubject(cache.decks || [], this.selectedExamSubjectId || 'all')
      : (cache.decks || []);
    if (!(this.selectedExamDeckIds instanceof Set)) this.selectedExamDeckIds = new Set();
    const allSelected = scopedDecks.length > 0 && scopedDecks.every(d => this.selectedExamDeckIds.has(String(d.id)));
    if (allSelected) {
      scopedDecks.forEach(d => this.selectedExamDeckIds.delete(String(d.id)));
    } else {
      scopedDecks.forEach(d => this.selectedExamDeckIds.add(String(d.id)));
    }
    this._renderModalDeckChips?.({
      containerId: 'exam-deck-chips',
      decks: cache.decks || [],
      allCards: cache.allCards || [],
      subjectId: this.selectedExamSubjectId || 'all',
      selectedDeckIds: this.selectedExamDeckIds,
      action: 'toggle-exam-deck',
      toggleAllBtnId: 'btn-exam-toggle-all-decks'
    });
    this._syncExamCountUI();
  },

  toggleExamCountDropdown(e) {
    if (typeof this._toggleModalCyberDropdownById === 'function') {
      this._toggleModalCyberDropdownById('exam-count-dropdown-wrap', e);
    } else {
      this._toggleCyberDropdownById('exam-count-dropdown-wrap', e);
    }
  },

  selectExamQuestionCount(val, label) {
    const modeVal = String(val);
    this.selectedExamCountMode = modeVal;

    const select = document.getElementById('exam-question-count');
    if (select) select.value = modeVal;

    const available = this.currentExamAvailableCount || 0;
    const labelEl = document.getElementById('exam-count-dropdown-label');
    if (labelEl) {
      if (modeVal === 'all') {
        labelEl.textContent = `Tất cả (${available} câu)`;
      } else if (modeVal === 'custom') {
        labelEl.textContent = 'Tùy chỉnh số câu...';
      } else {
        labelEl.textContent = label || `${modeVal} câu`;
      }
    }

    const menu = document.getElementById('exam-count-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', String(item.dataset.val) === modeVal);
      });
    }

    const customRow = document.getElementById('exam-custom-count-row');
    if (customRow) customRow.hidden = (modeVal !== 'custom');

    if (modeVal === 'custom') {
      const customInput = document.getElementById('exam-custom-count-input');
      if (customInput) {
        const maxAllowed = Math.max(1, available || 1);
        const parsed = parseInt(customInput.value, 10);
        const clamped = Number.isFinite(parsed)
          ? Math.max(1, Math.min(maxAllowed, parsed))
          : Math.min(maxAllowed, 10);
        customInput.min = '1';
        customInput.max = String(maxAllowed);
        customInput.value = String(clamped);
        this.syncNumberStepper?.(customInput);
        customInput.focus?.();
      }
    }

    this.closeAllCyberDropdowns();
  },

  toggleExamTimeDropdown(e) {
    if (typeof this._toggleModalCyberDropdownById === 'function') {
      this._toggleModalCyberDropdownById('exam-time-dropdown-wrap', e);
    } else {
      this._toggleCyberDropdownById('exam-time-dropdown-wrap', e);
    }
  },

  selectExamTimeLimit(val, label) {
    const select = document.getElementById('exam-time-limit');
    if (select) select.value = String(val);
    const labelEl = document.getElementById('exam-time-dropdown-label');
    if (labelEl) labelEl.textContent = label;
    const menu = document.getElementById('exam-time-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', Number(item.dataset.val) === Number(val));
      });
    }
    this.closeAllCyberDropdowns();
  },

  async startExamFromModal() {
    const rawMode = document.getElementById('exam-question-count')?.value || this.selectedExamCountMode || '10';
    const minutes = parseInt(document.getElementById('exam-time-limit')?.value || '10', 10) || 10;
    const timerEnabled = document.getElementById('exam-timer-enabled')?.checked ?? true;

    let all = this._getExamAvailableCards();
    if (!Array.isArray(all)) {
      all = this.currentDeckIdForExam
        ? await db.getCardsByDeck(this.currentDeckIdForExam)
        : await db.getAllCards();
    } else {
      all = all.slice();
    }

    if (!all || all.length === 0) {
      this.showToast('Không có câu hỏi khả dụng! Hãy chọn môn học hoặc ít nhất 1 bộ thẻ có câu hỏi.', 'warning');
      return;
    }

    const modal = document.getElementById('modal-exam-setup');
    if (modal) this._closeModal(modal);

    let count;
    if (rawMode === 'all') {
      count = all.length;
    } else if (rawMode === 'custom') {
      const parsed = parseInt(document.getElementById('exam-custom-count-input')?.value || '', 10);
      count = Number.isFinite(parsed)
        ? Math.max(1, Math.min(all.length, parsed))
        : Math.min(all.length, 10);
    } else {
      const parsed = parseInt(rawMode, 10);
      count = Number.isFinite(parsed) && parsed > 0
        ? Math.min(all.length, parsed)
        : Math.min(all.length, 10);
    }

    this._shuffleArray(all);
    const examCards = all.slice(0, count);

    this.clearPerQuestionTimer();
    const quizOptions = document.getElementById('quiz-options-container');
    if (quizOptions) quizOptions.innerHTML = '';
    const expBox = document.getElementById('quiz-explanation-box');
    if (expBox) expBox.classList.remove('show');
    const fastNext = document.getElementById('btn-quiz-fast-next');
    if (fastNext) {
      fastNext.classList.remove('show');
      fastNext.style.display = 'none';
    }
    const cardNext = document.getElementById('btn-quiz-card-next');
    if (cardNext) {
      cardNext.classList.remove('show');
      cardNext.style.display = 'none';
    }
    const nextBtn = document.getElementById('btn-quiz-next');
    if (nextBtn) {
      nextBtn.classList.remove('show');
      nextBtn.style.display = 'none';
    }
    this.clearActiveSessionState();

    const examDisplayMode = document.querySelector('input[name="exam-display-mode"]:checked')?.value || 'single';
    const examListEl = document.getElementById('exam-all-questions-list');
    if (examListEl) examListEl.innerHTML = '';
    const examPaletteEl = document.getElementById('exam-palette-bar');
    if (examPaletteEl) examPaletteEl.innerHTML = '';

    this.activeSession = {
      mode: 'exam',
      displayMode: examDisplayMode,
      cards: examCards,
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      timeLimitMinutes: minutes,
      timerEnabled: timerEnabled,
      timeRemainingSec: timerEnabled ? minutes * 60 : null,
      userAnswers: {},
      answeredList: [],
      submitted: false
    };

    this.navigateTo('exam');
    this.initExamSession();
  },

  startExam(...args) {
    return this.startExamFromModal(...args);
  },

  initExamSession() {
    const session = this.activeSession;
    if (!session) return;

    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const mainEl = document.querySelector('.app-main');
    if (mainEl) mainEl.scrollTop = 0;

    if (this.examTimerInterval) {
      clearInterval(this.examTimerInterval);
      this.examTimerInterval = null;
    }

    const timerDisplay = document.getElementById('exam-timer-display');

    if (!session.timerEnabled) {
      if (timerDisplay) timerDisplay.textContent = 'Không giới hạn';
    } else {
      this.examTimerInterval = setInterval(() => {
        if (session.submitted) {
          clearInterval(this.examTimerInterval);
          this.examTimerInterval = null;
          return;
        }
        session.timeRemainingSec--;
        if (session.timeRemainingSec <= 0) {
          clearInterval(this.examTimerInterval);
          this.examTimerInterval = null;
          this.submitExam();
          return;
        }
        const m = Math.floor(session.timeRemainingSec / 60).toString().padStart(2, '0');
        const s = (session.timeRemainingSec % 60).toString().padStart(2, '0');
        if (timerDisplay) timerDisplay.textContent = `${m}:${s}`;
      }, 1000);
    }

    this.renderExamQuestion();
  },

  renderExamQuestion() {
    const session = this.activeSession;
    if (!session) return;

    if (session.displayMode === 'all') {
      this.renderExamAllQuestions();
      return;
    }

    const singleWrap = document.getElementById('exam-single-card-wrap');
    const allWrap = document.getElementById('exam-all-questions-wrap');
    const submitHeaderBtn = document.getElementById('btn-exam-header-submit');
    if (singleWrap) singleWrap.style.display = 'block';
    if (allWrap) allWrap.style.display = 'none';
    if (submitHeaderBtn) submitHeaderBtn.style.display = 'none';

    const card = session.cards[session.currentIndex];
    const total = session.cards.length;
    const current = session.currentIndex + 1;

    document.getElementById('exam-q-counter').textContent = `Câu ${current} / ${total}`;
    const examQText = document.getElementById('exam-q-text');
    if (examQText) examQText.innerHTML = this.formatRichText(card.question);

    const examImgWrap = document.getElementById('exam-q-image-wrap');
    if (examImgWrap) {
      const qImgs = this.getCardImages(card);
      if (qImgs.length > 0) {
        examImgWrap.innerHTML = this.renderCardImagesHtml(qImgs, 'Hình câu hỏi', false);
        examImgWrap.style.display = 'block';
        if (typeof this.hydrateMediaImages === 'function') {
          this.hydrateMediaImages(examImgWrap);
        }
      } else {
        const badgeHtml = this.renderMissingImageBadgeHtml(card);
        if (badgeHtml) {
          examImgWrap.innerHTML = badgeHtml;
          examImgWrap.style.display = 'block';
        } else {
          examImgWrap.innerHTML = '';
          examImgWrap.style.display = 'none';
        }
      }
    }

    const optContainer = document.getElementById('exam-options-container');
    const numericContainer = document.getElementById('exam-numeric-container');
    const numericInput = document.getElementById('exam-numeric-input');

    if (card.type === 'numeric') {
      if (optContainer) optContainer.style.display = 'none';
      if (numericContainer) numericContainer.style.display = 'block';
      if (numericInput) {
        numericInput.value = session.userAnswers[session.currentIndex] !== undefined ? session.userAnswers[session.currentIndex] : '';
        numericInput.focus();
      }
    } else {
      if (numericContainer) numericContainer.style.display = 'none';
      if (optContainer) {
        optContainer.style.removeProperty('display');
        optContainer.classList.remove('layout-single-column');
        optContainer.innerHTML = '';
      }

      session.cardShuffledOptions = session.cardShuffledOptions || {};
      let shuffledList = session.cardShuffledOptions[session.currentIndex];
      if (!shuffledList) {
        const correctIdx = this.getCorrectOptionIndex(card);
        shuffledList = (card.options || []).map((text, idx) => {
          const rawOpt = card.rawOptions && card.rawOptions[idx];
          const optImg = (rawOpt && rawOpt.image) || (typeof text === 'object' && text !== null ? text.image : null) || null;
          return {
            text: typeof text === 'string' ? text : (text?.text || ''),
            image: optImg,
            origIdx: idx,
            isCorrect: idx === correctIdx
          };
        });
        this._shuffleArray(shuffledList);
        session.cardShuffledOptions[session.currentIndex] = shuffledList;
      }

      shuffledList.forEach((opt, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'quiz-option-btn';
        if (session.userAnswers[session.currentIndex] === idx) {
          btn.classList.add('selected');
          btn.classList.add('exam-option-selected');
        }

        const { letter, cleanText } = this.cleanOptionText(opt.text, idx);
        const optImg = opt.image || (card.rawOptions && card.rawOptions[opt.origIdx]?.image) || null;
        const optImgHtml = optImg ? this.renderCardImageHtml(optImg, 'Đáp án ' + letter, true) : '';

        btn.innerHTML = `
          <span class="quiz-option-letter select-none">${letter}.</span>
          <div class="quiz-option-content">
            ${cleanText ? `<div class="quiz-option-text">${this.formatRichText(cleanText)}</div>` : ''}
            ${optImgHtml}
          </div>
        `;
        btn.onclick = () => {
          session.userAnswers[session.currentIndex] = idx;
          this.renderExamQuestion();
        };
        if (optContainer) optContainer.appendChild(btn);
      });
      if (optContainer && typeof this.hydrateMediaImages === 'function') {
        this.hydrateMediaImages(optContainer);
      }
    }

    if (optContainer) {
      const hasWideOption = (card.options || []).some(opt => this.isWideMatrixOrTableOption(opt));
      optContainer.dataset.hasWideOption = hasWideOption ? '1' : '0';
      this.adaptOptionsLayout(optContainer, card.options);
    }

    const prevBtn = document.getElementById('btn-exam-prev');
    if (prevBtn) prevBtn.disabled = session.currentIndex === 0;
    const nextBtn = document.getElementById('btn-exam-next');
    if (nextBtn) {
      nextBtn.textContent = session.currentIndex === total - 1 ? 'Nộp bài' : 'Câu sau';
    }
  },

  renderExamAllQuestions() {
    const session = this.activeSession;
    if (!session) return;

    const singleWrap = document.getElementById('exam-single-card-wrap');
    const allWrap = document.getElementById('exam-all-questions-wrap');
    const submitHeaderBtn = document.getElementById('btn-exam-header-submit');
    if (singleWrap) singleWrap.style.display = 'none';
    if (allWrap) allWrap.style.display = 'block';
    if (submitHeaderBtn) submitHeaderBtn.style.display = 'inline-flex';

    const total = session.cards.length;
    const answeredCount = Object.keys(session.userAnswers).filter(k => session.userAnswers[k] !== undefined && session.userAnswers[k] !== '').length;
    const counterEl = document.getElementById('exam-q-counter');
    if (counterEl) counterEl.textContent = `Đã làm: ${answeredCount} / ${total}`;

    const palette = document.getElementById('exam-palette-bar');
    if (palette) {
      palette.innerHTML = session.cards.map((c, idx) => {
        const isAnswered = session.userAnswers[idx] !== undefined && session.userAnswers[idx] !== '';
        return `
          <button type="button" class="exam-palette-btn ${isAnswered ? 'answered' : ''}" id="exam-palette-btn-${idx}" data-action="exam-scroll-q" data-qidx="${idx}">
            ${idx + 1}
          </button>
        `;
      }).join('');
    }

    const listEl = document.getElementById('exam-all-questions-list');
    if (listEl && listEl.children.length === 0) {
      let html = '';
      session.cardShuffledOptions = session.cardShuffledOptions || {};

      session.cards.forEach((card, idx) => {
        const userAns = session.userAnswers[idx];
        const qImgs = this.getCardImages(card);
        html += `
          <div class="quiz-card exam-lms-item" id="exam-q-item-${idx}" style="margin-bottom: 20px;">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px;">
              <span style="font-weight: 700; font-size: 0.95rem; color: var(--primary);">Câu ${idx + 1} / ${total}</span>
              <span id="exam-status-badge-${idx}" class="subject-badge" style="font-size: 0.75rem; ${userAns !== undefined && userAns !== '' ? '' : 'display: none;'}">Đã trả lời</span>
            </div>
            <h3 class="quiz-question-text" style="font-size: 1.05rem; margin-bottom: 16px;">
              ${this.formatRichText(card.question)}
            </h3>
            ${qImgs.length > 0 ? this.renderCardImagesHtml(qImgs, 'Hình câu hỏi', false) : this.renderMissingImageBadgeHtml(card)}
        `;

        if (card.type === 'numeric') {
          html += `
            <div class="numeric-input-card">
              <label class="numeric-label">Nhập đáp án số:</label>
              <div class="numeric-input-row">
                <input type="text" inputmode="decimal" class="numeric-input exam-lms-numeric-input" data-card-idx="${idx}" placeholder="Ví dụ: 3.14 hoặc 12,5" value="${userAns !== undefined ? this._escapeHtml(String(userAns)) : ''}">
              </div>
            </div>
          `;
        } else {
          let shuffledList = session.cardShuffledOptions[idx];
          if (!shuffledList) {
            const correctIdx = this.getCorrectOptionIndex(card);
            shuffledList = (card.options || []).map((text, origIdx) => {
              const rawOpt = card.rawOptions && card.rawOptions[origIdx];
              const optImg = (rawOpt && rawOpt.image) || (typeof text === 'object' && text !== null ? text.image : null) || null;
              return {
                text: typeof text === 'string' ? text : (text?.text || ''),
                image: optImg,
                origIdx: origIdx,
                isCorrect: origIdx === correctIdx
              };
            });
            this._shuffleArray(shuffledList);
            session.cardShuffledOptions[idx] = shuffledList;
          }

          const hasWideOption = (card.options || []).some(opt => this.isWideMatrixOrTableOption(opt));
          const singleColClass = hasWideOption ? ' layout-single-column quiz-options--single-col' : '';
          html += `<div class="quiz-options-list${singleColClass}" id="exam-lms-options-${idx}">`;
          shuffledList.forEach((opt, optIdx) => {
            const isSelected = userAns === optIdx;
            const { letter, cleanText } = this.cleanOptionText(opt.text, optIdx);
            const optImg = opt.image || (card.rawOptions && card.rawOptions[opt.origIdx]?.image) || null;
            const optImgHtml = optImg ? this.renderCardImageHtml(optImg, 'Đáp án ' + letter, true) : '';
            html += `
              <button type="button" class="quiz-option-btn exam-lms-opt-btn ${isSelected ? 'selected exam-option-selected' : ''}" data-card-idx="${idx}" data-opt-idx="${optIdx}">
                <span class="quiz-option-letter select-none">${letter}.</span>
                <div class="quiz-option-content">
                  ${cleanText ? `<div class="quiz-option-text">${this.formatRichText(cleanText)}</div>` : ''}
                  ${optImgHtml}
                </div>
              </button>
            `;
          });
          html += `</div>`;
        }

        html += `</div>`;
      });

      listEl.innerHTML = html;
      if (typeof this.hydrateMediaImages === 'function') {
        this.hydrateMediaImages(listEl);
      }

      listEl.querySelectorAll('.exam-lms-opt-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const cardIdx = parseInt(btn.getAttribute('data-card-idx'), 10);
          const optIdx = parseInt(btn.getAttribute('data-opt-idx'), 10);
          session.userAnswers[cardIdx] = optIdx;

          const optsBox = document.getElementById(`exam-lms-options-${cardIdx}`);
          if (optsBox) {
            optsBox.querySelectorAll('.exam-lms-opt-btn').forEach(b => {
              const isMatch = b === btn;
              b.classList.toggle('selected', isMatch);
              b.classList.toggle('exam-option-selected', isMatch);
            });
          }

          const paletteBtn = document.getElementById(`exam-palette-btn-${cardIdx}`);
          if (paletteBtn) paletteBtn.classList.add('answered');

          const statusBadge = document.getElementById(`exam-status-badge-${cardIdx}`);
          if (statusBadge) statusBadge.style.display = 'inline-flex';

          const newAnsweredCount = Object.keys(session.userAnswers).filter(k => session.userAnswers[k] !== undefined && session.userAnswers[k] !== '').length;
          if (counterEl) counterEl.textContent = `Đã làm: ${newAnsweredCount} / ${total}`;
        });
      });

      listEl.querySelectorAll('.exam-lms-numeric-input').forEach(input => {
        input.addEventListener('input', (e) => {
          const cardIdx = parseInt(input.getAttribute('data-card-idx'), 10);
          const val = e.target.value.trim();
          session.userAnswers[cardIdx] = val;

          const paletteBtn = document.getElementById(`exam-palette-btn-${cardIdx}`);
          if (paletteBtn) paletteBtn.classList.toggle('answered', val !== '');

          const statusBadge = document.getElementById(`exam-status-badge-${cardIdx}`);
          if (statusBadge) statusBadge.style.display = val !== '' ? 'inline-flex' : 'none';

          const newAnsweredCount = Object.keys(session.userAnswers).filter(k => session.userAnswers[k] !== undefined && session.userAnswers[k] !== '').length;
          if (counterEl) counterEl.textContent = `Đã làm: ${newAnsweredCount} / ${total}`;
        });
      });
    }
  },

  onExamNumericInput(event) {
    if (this.activeSession) {
      this.activeSession.userAnswers[this.activeSession.currentIndex] = event.target.value.trim();
    }
  },

  examPrevQuestion() {
    if (this.activeSession && !this.activeSession.submitted && this.activeSession.currentIndex > 0) {
      this.activeSession.currentIndex--;
      this.renderExamQuestion();
    }
  },

  examNextQuestion() {
    const session = this.activeSession;
    if (!session || session.submitted) return;
    if (session.currentIndex >= session.cards.length - 1) {
      this.submitExam();
    } else {
      session.currentIndex++;
      this.renderExamQuestion();
    }
  },

  async submitExam() {
    if (this.examTimerInterval) {
      clearInterval(this.examTimerInterval);
      this.examTimerInterval = null;
    }
    const session = this.activeSession;
    if (!session || session.submitted) return;
    session.submitted = true;
    session.answeredList = [];

    let correct = 0;
    session.cards.forEach((card, idx) => {
      const ans = session.userAnswers[idx];
      let isCorrect = false;

      if (card.type === 'numeric') {
        isCorrect = this.compareNumericAnswer(ans, card.correct_answer);
      } else {
        const shuffledList = session.cardShuffledOptions?.[idx];
        if (shuffledList && ans !== undefined) {
          isCorrect = Boolean(shuffledList[ans]?.isCorrect);
        } else {
          isCorrect = ans === this.getCorrectOptionIndex(card);
        }
      }

      if (isCorrect) correct++;
      session.answeredList.push({
        card,
        userAns: ans,
        isCorrect
      });
    });

    session.correctCount = correct;
    session.incorrectCount = session.cards.length - correct;
    this.completeSession();
  }
};
