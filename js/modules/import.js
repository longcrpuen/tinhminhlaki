import { CSVAnkiParser } from '../csv-parser.js';

export const importModule = {
  _lmsParsedQuestions: [],
  _importMode: 'ai',
  _csvLastResult: null,
  _csvCustomMapping: null,
  _csvHasHeaderOverridden: false,
  _csvFileName: '',
  _csvReadSeq: 0,

  async setupImportView(params = {}) {
    const subjects = await db.getAllSubjects();
    let currentSubjectId = params.subjectId || this.lastUsedSubjectId;
    if (!currentSubjectId || !subjects.some(s => s.id === currentSubjectId)) {
      if (params.deckId) {
        const d = await db.getDeck(params.deckId);
        if (d && d.subjectId) currentSubjectId = d.subjectId;
      }
    }
    if (!currentSubjectId || !subjects.some(s => s.id === currentSubjectId)) {
      currentSubjectId = subjects[0]?.id || 'subj_unassigned';
    }

    const curSubjObj = subjects.find(s => s.id === currentSubjectId) || subjects[0];
    const subjSelect = document.getElementById('import-subject-select');
    if (subjSelect) {
      subjSelect.innerHTML = subjects.map(s => `<option value="${this._escapeHtml(s.id)}" ${s.id === currentSubjectId ? 'selected' : ''}>${this._escapeHtml(s.icon || 'book')} ${this._escapeHtml(s.name)}</option>`).join('');
      subjSelect.value = currentSubjectId;
    }

    const subjLabel = document.getElementById('import-subject-dropdown-label');
    if (subjLabel) {
      subjLabel.textContent = curSubjObj ? `${this._escapeHtml(curSubjObj.name)}` : 'Chọn môn học...';
    }
    const subjIcon = document.getElementById('import-subject-dropdown-icon');
    if (subjIcon && curSubjObj) {
      subjIcon.innerHTML = this.renderSubjectIcon(curSubjObj.icon);
    }

    const subjMenu = document.getElementById('import-subject-dropdown-menu');
    if (subjMenu) {
      let menuHtml = '';
      subjects.forEach(s => {
        const isActive = s.id === currentSubjectId;
        menuHtml += `
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" data-action="select-import-subject" data-subject-id="${this._escapeHtml(s.id)}" data-label="${this._escapeHtml(s.name)}">
            <span>${this.renderSubjectIcon(s.icon)} ${this._escapeHtml(s.name)}</span>
          </button>
        `;
      });
      menuHtml += `
        <div class="cyber-dropdown-divider"></div>
        <button type="button" class="cyber-dropdown-item cyber-dropdown-item--accent" data-action="open-create-subject" data-context="import">
          <span>${this.getMonoSvg('plus')} Tạo môn mới...</span>
        </button>
      `;
      subjMenu.innerHTML = menuHtml;
    }

    await this._refreshImportDecksDropdown(currentSubjectId, params.deckId || '__new__');
    this.setImportMode(params.mode === 'csv' ? 'csv' : (this._importMode || 'ai'));
  },

  toggleImportSubjectDropdown(e) {
    this._toggleCyberDropdownById('import-subject-dropdown-wrap', e);
  },

  onImportSubjectChange(event) {
    const sel = event?.target || document.getElementById('import-subject-select');
    const val = sel?.value || '';
    const label = sel?.selectedOptions?.[0]?.textContent || '';
    return this.selectImportSubject(val, label);
  },

  async selectImportSubject(subjectId, subjectLabelText) {
    const subjSelect = document.getElementById('import-subject-select');
    if (subjSelect) subjSelect.value = subjectId;
    const subjects = await db.getAllSubjects();
    const curSubj = subjects.find(s => s.id === subjectId);
    const cleanLabel = curSubj ? curSubj.name : (subjectLabelText ? subjectLabelText.replace(/^(brain|code|math|ruler|flask|dna|globe|landmark|scale|palette|music|pulse|chart|rocket|zap|flame|bulb|target|trophy|star|book|folder)\s+/i, '').trim() : '');
    const label = document.getElementById('import-subject-dropdown-label');
    if (label) label.textContent = cleanLabel || subjectLabelText;
    const iconEl = document.getElementById('import-subject-dropdown-icon');
    if (iconEl && curSubj) {
      iconEl.innerHTML = this.renderSubjectIcon(curSubj.icon);
    }
    const menu = document.getElementById('import-subject-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', item.dataset.subjectId === subjectId);
      });
    }
    this.setLastUsedSubject(subjectId);
    this.closeAllCyberDropdowns();
    await this._refreshImportDecksDropdown(subjectId, '__new__');
  },

  async _refreshImportDecksDropdown(subjectId, selectedDeckId = '__new__') {
    const decks = await db.getDecksBySubject(subjectId);
    const select = document.getElementById('import-deck-select');
    if (select) {
      let html = '<option value="__new__">+ Tạo bộ thẻ mới</option>';
      decks.forEach(d => {
        const isSelected = selectedDeckId === d.id ? 'selected' : '';
        html += `<option value="${this._escapeHtml(d.id)}" ${isSelected}>${this._escapeHtml(d.name)}</option>`;
      });
      select.innerHTML = html;
      select.value = selectedDeckId;
      this.toggleNewDeckFields();
    }

    const curDeckId = select ? select.value : selectedDeckId;
    const importMenu = document.getElementById('import-deck-dropdown-menu');
    const importLabel = document.getElementById('import-deck-dropdown-label');
    if (importMenu) {
      let menuHtml = `
        <button type="button" class="cyber-dropdown-item ${curDeckId === '__new__' ? 'active' : ''}" data-action="select-import-deck" data-deck-id="__new__" data-label="+ Tạo bộ thẻ mới">
          <span>+ Tạo bộ thẻ mới</span>
        </button>
      `;
      decks.forEach(d => {
        const isActive = d.id === curDeckId;
        menuHtml += `
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" data-action="select-import-deck" data-deck-id="${this._escapeHtml(d.id)}" data-label="${this._escapeHtml(d.name)}">
            <span>${this._escapeHtml(d.name)}</span>
          </button>
        `;
      });
      importMenu.innerHTML = menuHtml;
      const curDeckObj = decks.find(d => d.id === curDeckId);
      if (importLabel) importLabel.textContent = curDeckObj ? curDeckObj.name : '+ Tạo bộ thẻ mới';
    }
  },

  toggleImportDeckDropdown(e) {
    this._toggleCyberDropdownById('import-deck-dropdown-wrap', e);
  },

  selectImportDeck(deckId, deckName) {
    const select = document.getElementById('import-deck-select');
    if (select) {
      select.value = deckId;
      this.toggleNewDeckFields();
    }
    const label = document.getElementById('import-deck-dropdown-label');
    if (label) label.textContent = deckName;
    const menu = document.getElementById('import-deck-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', item.dataset.deckId === deckId);
      });
    }
    this.closeAllCyberDropdowns();
  },

  toggleNewDeckFields() {
    const select = document.getElementById('import-deck-select');
    const newFields = document.getElementById('new-deck-fields');
    if (select && newFields) {
      newFields.style.display = select.value === '__new__' ? 'block' : 'none';
    }
  },

  async _syncImportDeckSelector(deckSelectId, targetSubjectId, targetDeckId) {
    if (!targetDeckId || targetDeckId === '__new__') return;
    if (deckSelectId === 'lms-deck-select') {
      if (typeof this._refreshLmsDecksDropdown === 'function') {
        await this._refreshLmsDecksDropdown(targetSubjectId, targetDeckId);
      }
    } else if (deckSelectId === 'import-deck-select') {
      if (typeof this._refreshImportDecksDropdown === 'function') {
        await this._refreshImportDecksDropdown(targetSubjectId, targetDeckId);
      }
    }
  },

  async _resolveImportTargetDeck({
    targetDeckId,
    targetSubjectId,
    inputName = '',
    inputDesc = '',
    fallbackName = 'Bộ thẻ mới',
    fallbackDesc = '',
    cardCount = 0,
    deckSelectId = '',
    nameInputId = '',
    deferCreate = false
  } = {}) {
    if (targetDeckId && targetDeckId !== '__new__') {
      let resolvedSubjectId = targetSubjectId;
      if (typeof db.getDeck === 'function') {
        const existing = await db.getDeck(targetDeckId);
        if (!existing) {
          throw new Error('Không tìm thấy bộ thẻ đích đã chọn. Vui lòng chọn lại bộ thẻ.');
        }
        resolvedSubjectId = existing.subjectId || 'subj_unassigned';
      }
      return {
        deckId: targetDeckId,
        subjectId: resolvedSubjectId,
        cancelled: false,
        merged: false,
        created: false,
        pendingDeck: null
      };
    }

    const deckName = String(inputName ?? '').trim() || String(fallbackName ?? '').trim() || 'Bộ thẻ mới';
    const deckDesc = String(inputDesc ?? '').trim() || String(fallbackDesc ?? '').trim() || '';
    const normName = deckName.trim().replace(/\s+/g, ' ').toLowerCase();
    const targetSubjKey = String(targetSubjectId || 'subj_unassigned');

    const allDecks = await db.getAllDecks();
    const existingDeck = (allDecks || []).find((d) =>
      String(d.subjectId || 'subj_unassigned') === targetSubjKey
      && String(d.name || '').trim().replace(/\s+/g, ' ').toLowerCase() === normName
    );

    if (existingDeck) {
      let existingCount = 0;
      if (typeof db.getCardsByDeck === 'function') {
        const existingCards = await db.getCardsByDeck(existingDeck.id);
        existingCount = Array.isArray(existingCards) ? existingCards.length : 0;
      } else if (typeof db.getAllCards === 'function') {
        const allCards = await db.getAllCards();
        existingCount = (allCards || []).filter((c) => String(c.deckId) === String(existingDeck.id)).length;
      }

      const confirmFn = typeof this.showConfirm === 'function'
        ? this.showConfirm.bind(this)
        : (typeof this.openConfirmDialog === 'function' ? this.openConfirmDialog.bind(this) : null);

      const shouldMerge = confirmFn
        ? await confirmFn({
            title: 'Bộ thẻ đã tồn tại',
            message: `Bộ thẻ "${existingDeck.name}" đã có trong môn này (${existingCount} câu). Bạn muốn gộp thêm ${cardCount} câu mới vào bộ đó hay quay lại đổi tên khác?`,
            confirmText: 'Gộp vào bộ này',
            cancelText: 'Đổi tên khác'
          })
        : false;

      if (shouldMerge) {
        return {
          deckId: existingDeck.id,
          subjectId: existingDeck.subjectId || targetSubjectId || 'subj_unassigned',
          cancelled: false,
          merged: true,
          created: false,
          pendingDeck: null
        };
      }

      const nameInput = nameInputId && typeof document !== 'undefined' ? document.getElementById(nameInputId) : null;
      if (nameInput) {
        if (typeof nameInput.focus === 'function') nameInput.focus();
        if (typeof nameInput.select === 'function') nameInput.select();
      }
      if (typeof this.showToast === 'function') {
        this.showToast('Vui lòng đổi tên bộ thẻ khác trước khi nhập.', 'warning');
      }
      return { deckId: null, subjectId: targetSubjectId, cancelled: true, merged: false, created: false, pendingDeck: null };
    }

    if (deferCreate) {
      const now = Date.now();
      const pendingDeck = {
        id: 'deck_' + now + '_' + Math.random().toString(36).substring(2, 7),
        name: deckName,
        description: deckDesc,
        subjectId: targetSubjectId || 'subj_unassigned',
        createdAt: now,
        updatedAt: now
      };
      return {
        deckId: pendingDeck.id,
        subjectId: pendingDeck.subjectId,
        cancelled: false,
        merged: false,
        created: true,
        pendingDeck
      };
    }

    const newDeck = await db.saveDeck({ name: deckName, description: deckDesc, subjectId: targetSubjectId });
    return {
      deckId: newDeck.id,
      subjectId: newDeck.subjectId || targetSubjectId || 'subj_unassigned',
      cancelled: false,
      merged: false,
      created: true,
      pendingDeck: null
    };
  },

  async _commitImportRecords({ pendingSubject = null, pendingDeck = null, cardsToSave = [] } = {}) {
    if (typeof db.commitImportBatch === 'function') {
      return db.commitImportBatch({
        subject: pendingSubject,
        deck: pendingDeck,
        cards: cardsToSave,
        forceNew: true
      });
    }

    // Compensating rollback fallback for lightweight DB mocks without commitImportBatch
    let createdSubject = null;
    let createdDeck = null;
    try {
      if (pendingSubject && typeof db.saveSubject === 'function') {
        createdSubject = await db.saveSubject({ ...pendingSubject });
      }
      if (pendingDeck && typeof db.saveDeck === 'function') {
        createdDeck = await db.saveDeck({ ...pendingDeck }, { skipCardSync: true });
      }
      await db.saveCardsBatch(cardsToSave, { forceNew: true });
      return { subject: createdSubject, deck: createdDeck, cards: cardsToSave };
    } catch (err) {
      if (createdDeck && typeof db.deleteDeck === 'function') {
        try { await db.deleteDeck(createdDeck.id); } catch (_) {}
      }
      if (createdSubject && typeof db.deleteSubject === 'function') {
        try { await db.deleteSubject(createdSubject.id); } catch (_) {}
      }
      throw err;
    }
  },

  pasteSampleData() {
    const sample = `{
  "quiz_title": "Chương 3: Đạo hàm",
  "total_questions": 1,
  "questions": [
    {
      "id": "q1",
      "topic": "Đạo hàm",
      "difficulty": "medium",
      "question": "Đạo hàm của $f(x) = x^2$ là gì?",
      "image": "",
      "options": [
        { "id": "a", "text": "$2x$", "image": "" },
        { "id": "b", "text": "$x^2$", "image": "" },
        { "id": "c", "text": "$2$", "image": "" },
        { "id": "d", "text": "$x$", "image": "" }
      ],
      "correct_option_id": "a",
      "explanation": "Áp dụng quy tắc đạo hàm lũy thừa $\\\\frac{d}{dx}x^n = nx^{n-1}$ với $n = 2$, ta có $(x^2)' = 2x$. Phương án $x^2$ sai do giữ nguyên hàm gốc; phương án $2$ sai do nhầm sang đạo hàm cấp hai; phương án $x$ sai do thiếu hệ số nhân $2$."
    }
  ]
}`;
    const textarea = document.getElementById('import-raw-input');
    if (textarea) {
      textarea.value = sample;
      this.showToast('Đã dán dữ liệu mẫu chuẩn mục 3!', 'info');
    }
  },

  // ==========================================
  // M3E CONNECTED PILL STEPPER (.m3e-stepper)
  // ==========================================
  _getStepperMeta(input) {
    const rawMin = input.getAttribute ? input.getAttribute('min') : input.min;
    const rawMax = input.getAttribute ? input.getAttribute('max') : input.max;
    const rawStep = input.getAttribute ? input.getAttribute('step') : input.step;
    const min = (rawMin !== null && rawMin !== '' && Number.isFinite(Number(rawMin))) ? Number(rawMin) : -Infinity;
    const max = (rawMax !== null && rawMax !== '' && Number.isFinite(Number(rawMax))) ? Number(rawMax) : Infinity;
    const stepNum = Number(rawStep);
    const step = (rawStep !== null && rawStep !== '' && Number.isFinite(stepNum) && stepNum > 0) ? stepNum : 1;
    const stepStr = String(step);
    const decimals = stepStr.includes('.') ? stepStr.split('.')[1].length : 0;
    return { min, max, step, decimals };
  },

  _roundStepperValue(val, decimals) {
    if (!Number.isFinite(val)) return val;
    if (decimals <= 0) return Math.round(val);
    const factor = Math.pow(10, decimals);
    return Math.round(val * factor) / factor;
  },

  _isAutoCountStepperInput(input) {
    return Boolean(
      input &&
      ((input.dataset && input.dataset.allowAuto === '1') ||
        (typeof input.getAttribute === 'function' && input.getAttribute('data-allow-auto') === '1'))
    );
  },

  syncNumberStepper(input) {
    if (!input) return;
    const stepper = input.closest ? input.closest('.m3e-stepper') : null;
    if (!stepper) return;
    const decBtn = stepper.querySelector('.m3e-stepper-dec');
    const incBtn = stepper.querySelector('.m3e-stepper-inc');
    const { min, max } = this._getStepperMeta(input);
    const rawTrimmed = String(input.value ?? '').trim();
    const current = Number(rawTrimmed);
    const hasNum = rawTrimmed !== '' && Number.isFinite(current);
    const allowAuto = this._isAutoCountStepperInput(input);
    const isAuto = allowAuto && (rawTrimmed === '' || (hasNum && current <= 0));
    if (decBtn) decBtn.disabled = input.disabled || isAuto || (hasNum && current <= min);
    if (incBtn) incBtn.disabled = input.disabled || (!isAuto && hasNum && current >= max);
    if (input.id === 'import-prompt-count' && typeof document !== 'undefined' && typeof document.getElementById === 'function') {
      const autoBtn = document.getElementById('import-prompt-auto-btn');
      if (autoBtn) {
        if (typeof autoBtn.setAttribute === 'function') {
          autoBtn.setAttribute('aria-pressed', isAuto ? 'true' : 'false');
        }
        if (autoBtn.classList && typeof autoBtn.classList.toggle === 'function') {
          autoBtn.classList.toggle('btn-primary', isAuto);
          autoBtn.classList.toggle('btn-secondary', !isAuto);
        }
      }
    }
  },

  initNumberSteppers(root = document) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    const steppers = root.querySelectorAll('.m3e-stepper');
    steppers.forEach((stepper) => {
      const input = stepper.querySelector('.m3e-stepper-input');
      const decBtn = stepper.querySelector('.m3e-stepper-dec');
      const incBtn = stepper.querySelector('.m3e-stepper-inc');
      if (!input) return;

      if (stepper.dataset && stepper.dataset.stepperInit === '1') {
        this.syncNumberStepper(input);
        return;
      }
      if (stepper.dataset) stepper.dataset.stepperInit = '1';

      const applyDelta = (delta) => {
        if (input.disabled || input.readOnly) return;
        const { min, max, step, decimals } = this._getStepperMeta(input);
        const allowAuto = this._isAutoCountStepperInput(input);
        const rawTrimmed = String(input.value ?? '').trim();
        const rawVal = Number(rawTrimmed);
        const isAuto = allowAuto && (rawTrimmed === '' || (Number.isFinite(rawVal) && rawVal <= 0));
        const fallback = Number.isFinite(Number(input.defaultValue)) && input.defaultValue !== ''
          ? Number(input.defaultValue)
          : (Number.isFinite(min) ? min : 0);
        const current = isAuto ? 0 : ((rawTrimmed !== '' && Number.isFinite(rawVal)) ? rawVal : fallback);
        const next = this._roundStepperValue(Math.min(max, Math.max(min, current + delta * step)), decimals);
        const nextStr = String(next);
        const changed = input.value !== nextStr;
        input.value = nextStr;
        this.syncNumberStepper(input);
        if (changed && typeof input.dispatchEvent === 'function' && typeof Event === 'function') {
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
      };

      const clampDirectInput = () => {
        const { min, max, decimals } = this._getStepperMeta(input);
        const allowAuto = this._isAutoCountStepperInput(input);
        const rawTrimmed = String(input.value ?? '').trim();
        const rawVal = Number(rawTrimmed);
        if (allowAuto) {
          if (rawTrimmed === '' || (Number.isFinite(rawVal) && rawVal === 0)) {
            this.syncNumberStepper(input);
            return;
          }
          if (Number.isFinite(rawVal) && rawVal < 0) {
            input.value = '';
            this.syncNumberStepper(input);
            return;
          }
        }
        const fallback = Number.isFinite(Number(input.defaultValue)) && input.defaultValue !== ''
          ? Number(input.defaultValue)
          : (Number.isFinite(min) ? min : 0);
        const base = (rawTrimmed !== '' && Number.isFinite(rawVal)) ? rawVal : fallback;
        const clamped = this._roundStepperValue(Math.min(max, Math.max(min, base)), decimals);
        const clampedStr = String(clamped);
        if (input.value !== clampedStr) {
          input.value = clampedStr;
        }
        this.syncNumberStepper(input);
      };

      if (decBtn) decBtn.addEventListener('click', () => applyDelta(-1));
      if (incBtn) incBtn.addEventListener('click', () => applyDelta(1));
      input.addEventListener('input', () => this.syncNumberStepper(input));
      input.addEventListener('change', clampDirectInput);
      input.addEventListener('blur', clampDirectInput);

      this.syncNumberStepper(input);
    });
  },

  togglePromptAutoMode() {
    const input = document.getElementById('import-prompt-count');
    if (!input) return;
    const autoBtn = document.getElementById('import-prompt-auto-btn');
    const rawTrimmed = String(input.value ?? '').trim();
    const currentlyAuto = (autoBtn?.getAttribute('aria-pressed') === 'true') || rawTrimmed === '' || (Number.isFinite(Number(rawTrimmed)) && Number(rawTrimmed) <= 0);
    input.value = currentlyAuto ? (input.defaultValue || '10') : '';
    this.syncNumberStepper(input);
  },

  copyAIPrompt() {
    const topic = document.getElementById('import-new-deck-name')?.value?.trim() || '';
    const countEl = document.getElementById('import-prompt-count');
    const autoBtn = document.getElementById('import-prompt-auto-btn');
    const rawCountStr = String(countEl?.value ?? '').trim();
    const parsedCount = parseInt(rawCountStr, 10);
    const isAuto = Boolean(
      (autoBtn && autoBtn.getAttribute('aria-pressed') === 'true') ||
      (countEl && (rawCountStr === '' || (Number.isFinite(parsedCount) && parsedCount <= 0)))
    );
    const count = isAuto ? 'auto' : (Number.isFinite(parsedCount) && parsedCount >= 1 ? Math.min(parsedCount, 200) : 10);
    const rawDiff = document.getElementById('import-prompt-difficulty')?.value || 'medium';
    const difficulty = ['easy', 'medium', 'hard'].includes(rawDiff) ? rawDiff : 'medium';
    const promptText = AIParser.generateAIPromptTemplate({ topic, count, difficulty });
    const toastCountLabel = isAuto ? 'Tự động theo tài liệu' : `${count} câu`;
    navigator.clipboard.writeText(promptText)
      .then(() => {
        this.showToast(`Đã sao chép Prompt AI chuẩn (${toastCountLabel}) vào clipboard! Dán vào ChatGPT / Gemini / Claude kèm tài liệu của bạn.`, 'success');
      })
      .catch(() => {
        this.openConfirmDialog({
          title: 'Sao chép Prompt AI thủ công',
          message: 'Trình duyệt chặn truy cập clipboard tự động. Hãy sao chép nội dung dưới đây:',
          copyText: promptText,
          confirmText: 'Đóng',
          hideCancel: true
        });
      });
  },

  async processImport() {
    const rawInput = document.getElementById('import-raw-input')?.value;
    if (!rawInput || !rawInput.trim()) {
      this.showToast('Vui lòng dán dữ liệu câu hỏi từ AI vào ô!', 'warning');
      return;
    }

    const submitBtn = document.getElementById('btn-import-submit') || document.querySelector('.btn-import-submit');
    return this.withButtonLoading(submitBtn, async () => {
      const alertBox = document.getElementById('import-validation-alert');

      try {
        let parsed = null;
        const canUseWorker = (typeof PERF_CONFIG === 'undefined' || PERF_CONFIG.USE_WEB_WORKER) && typeof this.callWorker === 'function';
        if (canUseWorker) {
          try {
            const workerPromise = this.callWorker('PARSE_AI_JSON', { rawInput }, [], 15000);
            const workerRes = workerPromise ? await workerPromise : null;
            if (workerRes && Array.isArray(workerRes.cards)) {
              parsed = workerRes;
            }
          } catch (workerErr) {
            console.warn('[WebWorker] AI JSON parse error, falling back:', workerErr);
          }
        }
        if (!parsed) {
          parsed = AIParser.parse(rawInput);
        }

        const alertItems = [];
        if (parsed.missingCount && parsed.missingCount > 0) {
          alertItems.push(`<li><b>Thiếu số câu yêu cầu:</b> AI khai báo ${parsed.expectedCount} câu nhưng chỉ bóc tách được ${parsed.cards.length} câu hợp lệ (thiếu ${parsed.missingCount} câu). Hãy kiểm tra lại phản hồi AI để bổ sung phần còn thiếu.</li>`);
        }
        if (parsed.errors && parsed.errors.length > 0) {
          parsed.errors.forEach(e => {
            alertItems.push(`<li><b>Câu ${this._escapeHtml(e.index)} (${this._escapeHtml(e.id)}):</b> ${this._escapeHtml(e.message)}</li>`);
          });
        }

        if (alertItems.length > 0) {
          if (alertBox) {
            const titleText = parsed.errors && parsed.errors.length > 0
              ? `Phát hiện ${parsed.errors.length} câu hỏi sai định dạng${parsed.missingCount > 0 ? ` và thiếu ${parsed.missingCount} câu` : ''}:`
              : `Cảnh báo thiếu ${parsed.missingCount} câu so với khai báo (${parsed.cards.length}/${parsed.expectedCount}):`;
            alertBox.innerHTML = `
              <div class="validation-alert-box">
                <div class="validation-alert-title">
                  ${titleText}
                </div>
                <ul class="validation-alert-list">
                  ${alertItems.join('')}
                </ul>
              </div>
            `;
            alertBox.style.display = 'block';
          }
        } else if (alertBox) {
          alertBox.style.display = 'none';
          alertBox.innerHTML = '';
        }

        if (parsed.cards.length === 0) {
          this.showToast('Không có câu hỏi hợp lệ nào để lưu! Vui lòng kiểm tra lỗi bên dưới.', 'danger');
          return;
        }

        const appendMode = Boolean(document.getElementById('import-append-mode')?.checked);
        const select = document.getElementById('import-deck-select');
        let targetDeckId = select ? select.value : '__new__';
        if (appendMode && (!targetDeckId || targetDeckId === '__new__')) {
          const activeDeckCandidate = this.activeSession?.deckId || this.currentDeckId || '';
          if (activeDeckCandidate && typeof db.getDeck === 'function') {
            const existingActive = await db.getDeck(activeDeckCandidate);
            if (existingActive) {
              targetDeckId = existingActive.id;
            }
          }
        }
        const isExistingDeckSelection = Boolean(targetDeckId && targetDeckId !== '__new__');

        let targetSubjectId = document.getElementById('import-subject-select')?.value || this.lastUsedSubjectId;
        let pendingSubject = null;

        if (!isExistingDeckSelection) {
          if (parsed.subject && typeof parsed.subject === 'string' && parsed.subject.trim()) {
            const subjectName = parsed.subject.trim();
            const found = typeof db.findSubjectByName === 'function' ? await db.findSubjectByName(subjectName) : null;
            if (found) {
              targetSubjectId = found.id;
            } else {
              const now = Date.now();
              pendingSubject = {
                id: 'subj_' + now + '_' + Math.random().toString(36).substring(2, 7),
                name: subjectName,
                color: '#8b5cf6',
                icon: '📚',
                order: 100,
                createdAt: now,
                updatedAt: now
              };
              targetSubjectId = pendingSubject.id;
            }
          }
          if (!targetSubjectId) {
            const def = await db.ensureDefaultSubject();
            targetSubjectId = def.id;
          }
        }

        const resolvedDeck = await this._resolveImportTargetDeck({
          targetDeckId,
          targetSubjectId,
          inputName: document.getElementById('import-new-deck-name')?.value,
          inputDesc: document.getElementById('import-new-deck-desc')?.value,
          fallbackName: parsed.deckName || 'Bộ thẻ mới',
          fallbackDesc: parsed.description || '',
          cardCount: parsed.cards.length,
          deckSelectId: 'import-deck-select',
          nameInputId: 'import-new-deck-name',
          deferCreate: true
        });
        if (resolvedDeck.cancelled) return;
        targetDeckId = resolvedDeck.deckId;
        targetSubjectId = resolvedDeck.subjectId || targetSubjectId || 'subj_unassigned';

        let cardsToSave = parsed.cards.map(c => ({
          ...c,
          id: db.generateUniqueCardId(),
          deckId: targetDeckId,
          subjectId: targetSubjectId,
          source: c.source || 'ai'
        }));

        let addedCount = cardsToSave.length;
        let duplicateCount = 0;

        if (appendMode) {
          let existingCards = [];
          if (!resolvedDeck.created) {
            if (typeof db.getCardsByDeck === 'function') {
              existingCards = (await db.getCardsByDeck(targetDeckId)) || [];
            } else if (typeof db.getAllCards === 'function') {
              const allCards = await db.getAllCards();
              existingCards = (allCards || []).filter((c) => String(c.deckId) === String(targetDeckId));
            }
          }
          const mergeFn = typeof AIParser?.mergeQuestionBanks === 'function'
            ? AIParser.mergeQuestionBanks
            : (typeof globalThis.mergeQuestionBanks === 'function' ? globalThis.mergeQuestionBanks : null);
          if (mergeFn) {
            const mergeRes = mergeFn(existingCards, cardsToSave);
            addedCount = mergeRes.addedCount;
            duplicateCount = mergeRes.duplicateCount;
            cardsToSave = mergeRes.merged.slice(existingCards.length);
          }
        }

        const isSalvaged = Boolean(parsed.salvaged);
        const salvagedSkipped = (Number(parsed.skippedCount) || 0) + (Array.isArray(parsed.errors) ? parsed.errors.length : 0);

        if (cardsToSave.length === 0) {
          const dupMsg = `Đã thêm 0 câu mới (lọc bỏ ${duplicateCount} câu trùng)`;
          const msg = isSalvaged
            ? `Đã tự cứu ${parsed.cards.length} câu hợp lệ (bỏ qua ${salvagedSkipped} câu lỗi/cắt ngang) — ${dupMsg}`
            : dupMsg;
          this.showToast(msg, 'info');
          document.getElementById('import-raw-input').value = '';
          return;
        }

        if (typeof db.createSnapshot === 'function') {
          await db.createSnapshot('before_import_' + targetDeckId);
        }
        await this._commitImportRecords({
          pendingSubject,
          pendingDeck: resolvedDeck.pendingDeck,
          cardsToSave
        });
        this.setLastUsedSubject?.(targetSubjectId);
        this.markDbDirty?.();
        await this._syncImportDeckSelector('import-deck-select', targetSubjectId, targetDeckId);

        if (this.activeSession && this.activeSession.deckId === targetDeckId) {
          this.activeSession.cards = [...(this.activeSession.cards || []), ...cardsToSave];
        }

        const reviewSummary = this.countNeedsReviewCards(cardsToSave);
        if (reviewSummary.total > 0) {
          let prefix = parsed.mergedBlockCount > 1
            ? `Đã gộp ${parsed.mergedBlockCount} khối và nhập ${cardsToSave.length} câu`
            : `Đã nhập ${cardsToSave.length} câu`;
          if (isSalvaged && appendMode && duplicateCount > 0) {
            prefix = `Đã tự cứu ${parsed.cards.length} câu hợp lệ (bỏ qua ${salvagedSkipped} câu lỗi/cắt ngang) — Đã thêm ${addedCount} câu mới (lọc bỏ ${duplicateCount} câu trùng)`;
          } else if (isSalvaged) {
            prefix = `Đã tự cứu ${parsed.cards.length} câu hợp lệ (bỏ qua ${salvagedSkipped} câu lỗi/cắt ngang)`;
          } else if (appendMode && duplicateCount > 0) {
            prefix = `Đã thêm ${addedCount} câu mới (lọc bỏ ${duplicateCount} câu trùng)`;
          } else if (parsed.errors && parsed.errors.length > 0) {
            prefix = `Đã nhập ${cardsToSave.length} câu (bỏ qua ${parsed.errors.length} lỗi)`;
          } else if (parsed.missingCount > 0) {
            prefix = `Đã nhập ${cardsToSave.length}/${parsed.expectedCount} câu (thiếu ${parsed.missingCount} câu)`;
          }
          const suffix = reviewSummary.missingImageCount > 0
            ? ` — có ${reviewSummary.total} câu cần kiểm tra / thêm ảnh`
            : ` — có ${reviewSummary.total} câu cần kiểm tra`;
          this.showToast(`${prefix}${suffix}`, 'warning', {
            duration: 8000,
            actionLabel: 'Xem ngay',
            onAction: () => this.openBankNeedsReview(targetSubjectId)
          });
        } else {
          let msg = parsed.mergedBlockCount > 1
            ? `Đã tự động gộp ${parsed.mergedBlockCount} khối JSON và lưu thành công ${cardsToSave.length} câu hỏi!`
            : `Đã lưu thành công ${cardsToSave.length} câu hỏi vào bộ thẻ!`;
          let toastType = parsed.missingCount > 0 ? 'warning' : 'success';
          if (isSalvaged && appendMode && duplicateCount > 0) {
            msg = `Đã tự cứu ${parsed.cards.length} câu hợp lệ (bỏ qua ${salvagedSkipped} câu lỗi/cắt ngang) — Đã thêm ${addedCount} câu mới (lọc bỏ ${duplicateCount} câu trùng)`;
            toastType = 'warning';
          } else if (isSalvaged) {
            msg = `Đã tự cứu ${parsed.cards.length} câu hợp lệ (bỏ qua ${salvagedSkipped} câu lỗi/cắt ngang)`;
            toastType = 'warning';
          } else if (appendMode && duplicateCount > 0) {
            msg = `Đã thêm ${addedCount} câu mới (lọc bỏ ${duplicateCount} câu trùng)`;
            toastType = 'success';
          } else if (parsed.errors && parsed.errors.length > 0) {
            msg = `Đã lưu ${cardsToSave.length} câu hợp lệ (Bỏ qua ${parsed.errors.length} câu bị lỗi).`;
          } else if (parsed.missingCount > 0) {
            msg = `Đã lưu ${cardsToSave.length}/${parsed.expectedCount} câu (AI xuất thiếu ${parsed.missingCount} câu).`;
          }
          this.showToast(msg, toastType);
        }
        Confetti.fire({ count: 60, duration: 2500 });

        document.getElementById('import-raw-input').value = '';
        await this.updateGlobalStats();
        this.navigateTo('decks');
      } catch (err) {
        console.error(err);
        if (alertBox) {
          alertBox.innerHTML = `
            <div class="validation-alert-box">
              <div class="validation-alert-title">Lỗi dữ liệu:</div>
              <p class="import-error-desc">${this._escapeHtml(err.message)}</p>
            </div>
          `;
          alertBox.style.display = 'block';
        }
        this.showToast(err.message, 'danger');
      }
    }, 'Đang lưu...');
  },

  // --- CSV / TSV / ANKI (.TXT) IMPORTER CONTROLLER ---
  setImportMode(mode = 'ai') {
    const nextMode = mode === 'csv' ? 'csv' : 'ai';
    this._importMode = nextMode;
    if (typeof document === 'undefined') return nextMode;

    const aiBtn = document.getElementById('btn-import-mode-ai');
    const csvBtn = document.getElementById('btn-import-mode-csv');
    const promptCard = document.getElementById('import-ai-prompt-card');
    const aiPanel = document.getElementById('import-ai-panel');
    const csvPanel = document.getElementById('import-csv-panel');

    if (aiBtn) {
      aiBtn.classList.toggle('active', nextMode === 'ai');
      aiBtn.setAttribute('aria-selected', nextMode === 'ai' ? 'true' : 'false');
    }
    if (csvBtn) {
      csvBtn.classList.toggle('active', nextMode === 'csv');
      csvBtn.setAttribute('aria-selected', nextMode === 'csv' ? 'true' : 'false');
    }
    if (promptCard) promptCard.classList.toggle('is-hidden', nextMode !== 'ai');
    if (aiPanel) aiPanel.classList.toggle('is-hidden', nextMode !== 'ai');
    if (csvPanel) csvPanel.classList.toggle('is-hidden', nextMode !== 'csv');

    if (nextMode === 'csv') {
      this._bindCsvDropzone();
    }
    return nextMode;
  },

  _bindCsvDropzone() {
    if (typeof document === 'undefined') return;
    const zone = document.getElementById('import-csv-dropzone');
    if (!zone || zone.dataset?.bound === '1') return;
    if (zone.dataset) zone.dataset.bound = '1';

    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      zone.classList.add('drag-over');
    });
    zone.addEventListener('dragleave', () => {
      zone.classList.remove('drag-over');
    });
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('drag-over');
      const file = e.dataTransfer?.files?.[0];
      if (file) this._loadCsvFile(file);
    });
  },

  pasteCsvSampleData() {
    const sample = [
      '#separator:tab',
      '#html:true',
      'Question\tOption A\tOption B\tOption C\tOption D\tAnswer\tExplanation\tTags\tType',
      'Thủ đô của <b>Việt Nam</b> là gì?\tTP.HCM\tHà Nội\tĐà Nẵng\tHuế\tB\tHà Nội là thủ đô từ năm 1945.\tĐịa lý\tmcq',
      'Những ngôn ngữ nào chạy trực tiếp trên trình duyệt?\tHTML\tCSS\tJavaScript\tPython\tA, B, C\tTrình duyệt phân giải HTML, CSS và thực thi JS.\tWeb\tmulti_select',
      '{{c1::H2O}} là công thức hóa học của {{c2::nước|water}}.\t\t\t\t\t\tPhân tử gồm 2 Hidro và 1 Oxi.\tHóa học\tcloze',
      'Từ khóa khai báo hằng số trong JS?\t\t\t\t\tconst\tDùng const cho biến không gán lại.\tJavaScript\tshort_text'
    ].join('\n');

    const rawEl = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('import-csv-raw'));
    this._csvReadSeq = (this._csvReadSeq || 0) + 1;
    if (rawEl) rawEl.value = sample;
    this._csvCustomMapping = null;
    this._csvHasHeaderOverridden = false;
    this.parseCsvPreview();
    if (typeof this.showToast === 'function') {
      this.showToast('Đã dán dữ liệu mẫu CSV / Anki (.txt)!', 'info');
    }
  },

  handleCsvFileChosen(e) {
    const file = e?.target?.files?.[0];
    if (file) {
      this._loadCsvFile(file);
    }
  },

  async _loadCsvFile(file) {
    if (!file) return;
    const reqSeq = (this._csvReadSeq = (this._csvReadSeq || 0) + 1);
    try {
      const text = typeof file.text === 'function'
        ? await file.text()
        : await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(reader.error || new Error('Không đọc được tệp'));
            reader.readAsText(file);
          });
      if (reqSeq !== this._csvReadSeq) return null;
      this._csvFileName = file.name || 'imported.csv';
      const badge = document.getElementById('import-csv-filename');
      if (badge) {
        badge.textContent = this._csvFileName;
        badge.classList.remove('is-hidden');
      }
      const rawEl = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('import-csv-raw'));
      if (rawEl) rawEl.value = text;
      this._csvCustomMapping = null;
      this._csvHasHeaderOverridden = false;
      return this.parseCsvPreview();
    } catch (err) {
      if (reqSeq !== this._csvReadSeq) return null;
      if (typeof this.showToast === 'function') {
        this.showToast(`Lỗi đọc tệp CSV/Anki: ${err?.message || err}`, 'danger');
      }
      return null;
    }
  },

  onCsvRawInput() {
    this._csvReadSeq = (this._csvReadSeq || 0) + 1;
    const rawEl = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('import-csv-raw'));
    if (!rawEl || !rawEl.value.trim()) {
      this._csvCustomMapping = null;
      this._csvHasHeaderOverridden = false;
    }
    this.parseCsvPreview();
  },

  onCsvOptionsChange() {
    this._csvHasHeaderOverridden = true;
    this._csvCustomMapping = null;
    this.parseCsvPreview();
  },

  onCsvMappingChange(selectEl) {
    if (!selectEl || !selectEl.dataset?.role) return;
    const role = selectEl.dataset.role;
    const base = { ...(this._csvLastResult?.mapping || {}), ...(this._csvCustomMapping || {}) };
    const val = selectEl.value;
    if (val === '' || val === '-1') {
      base[role] = -1;
    } else {
      const idx = parseInt(val, 10);
      if (Number.isInteger(idx) && idx >= 0) base[role] = idx;
    }
    this._csvCustomMapping = base;
    this.parseCsvPreview();
  },

  _getCsvTypeLabel(type) {
    if (type === 'multiple_choice') return { cls: 'is-mcq', label: 'MCQ' };
    if (type === 'multi_select') return { cls: 'is-multi', label: 'Multi' };
    if (type === 'cloze') return { cls: 'is-cloze', label: 'Cloze' };
    if (type === 'numeric') return { cls: 'is-numeric', label: 'Số' };
    return { cls: 'is-short', label: 'Điền ngắn' };
  },

  parseCsvPreview() {
    if (typeof document === 'undefined') return null;
    const rawEl = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('import-csv-raw'));
    const delimEl = /** @type {HTMLSelectElement | null} */ (document.getElementById('import-csv-delimiter'));
    const hasHeaderEl = /** @type {HTMLInputElement | null} */ (document.getElementById('import-csv-has-header'));
    const mappingWrap = document.getElementById('import-csv-mapping-wrap');
    const mappingGrid = document.getElementById('import-csv-mapping-grid');
    const previewWrap = document.getElementById('import-csv-preview-wrap');
    const summaryEl = document.getElementById('import-csv-summary');
    const errorsEl = document.getElementById('import-csv-errors');
    const tbodyEl = document.getElementById('import-csv-preview-tbody');
    const submitBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('btn-import-csv-submit'));

    const rawText = rawEl?.value || '';
    if (!rawText.trim()) {
      this._csvLastResult = null;
      if (mappingWrap) mappingWrap.classList.add('is-hidden');
      if (previewWrap) previewWrap.classList.add('is-hidden');
      if (submitBtn) submitBtn.disabled = true;
      return null;
    }

    const parseOpts = {
      delimiter: delimEl?.value || 'auto',
      hasHeader: this._csvHasHeaderOverridden && hasHeaderEl ? hasHeaderEl.checked : undefined,
      mapping: this._csvCustomMapping || undefined
    };
    const result = CSVAnkiParser.parseToCards(rawText, parseOpts);
    this._csvLastResult = result;

    if (hasHeaderEl && !this._csvHasHeaderOverridden) {
      hasHeaderEl.checked = Boolean(result.hasHeader);
    }

    // Populate compact column mapping selects
    if (mappingWrap && mappingGrid && result.headers.length > 0) {
      const roles = [
        ['question', 'Câu hỏi'],
        ['answer', 'Đáp án'],
        ['optionA', 'Lựa chọn A'],
        ['optionB', 'Lựa chọn B'],
        ['optionC', 'Lựa chọn C'],
        ['optionD', 'Lựa chọn D'],
        ['explanation', 'Giải thích'],
        ['tags', 'Chủ đề / Tag'],
        ['cardType', 'Loại thẻ']
      ];
      mappingGrid.innerHTML = roles.map(([role, label]) => {
        const activeCol = Number.isInteger(result.mapping[role]) ? result.mapping[role] : -1;
        const optsHtml = ['<option value="-1">— Không dùng —</option>']
          .concat(result.headers.map((h, i) => `<option value="${i}" ${activeCol === i ? 'selected' : ''}>${i + 1}. ${this._escapeHtml(h)}</option>`))
          .join('');
        return `
          <div class="csv-map-item">
            <label class="csv-map-label" for="csv-map-${role}">${label}</label>
            <select id="csv-map-${role}" class="form-control csv-map-select" data-role="${role}" data-change-action="csv-mapping-change">${optsHtml}</select>
          </div>
        `;
      }).join('');
      mappingWrap.classList.remove('is-hidden');
    } else if (mappingWrap) {
      mappingWrap.classList.add('is-hidden');
    }

    // Summary pill & type breakdown
    if (summaryEl) {
      const counts = { multiple_choice: 0, multi_select: 0, cloze: 0, short_text: 0, numeric: 0 };
      result.cards.forEach((c) => {
        if (counts[c.type] !== undefined) counts[c.type]++;
      });
      const breakdown = [
        counts.multiple_choice ? `MCQ: ${counts.multiple_choice}` : '',
        counts.multi_select ? `Multi: ${counts.multi_select}` : '',
        counts.cloze ? `Cloze: ${counts.cloze}` : '',
        counts.short_text ? `Điền ngắn: ${counts.short_text}` : '',
        counts.numeric ? `Số: ${counts.numeric}` : ''
      ].filter(Boolean).map(t => `<span class="csv-breakdown-chip">${t}</span>`).join('');
      summaryEl.innerHTML = `<span class="csv-summary-pill">Tổng ${result.cards.length} thẻ hợp lệ · ${result.errors.length} lỗi</span>${breakdown}`;
    }

    if (errorsEl) {
      if (result.errors.length > 0) {
        const shownErrors = result.errors.slice(0, 10).map(err => `<li>${this._escapeHtml(err.message)}</li>`).join('');
        errorsEl.innerHTML = `<div class="validation-alert-box"><div class="validation-alert-title">Phát hiện ${result.errors.length} dòng lỗi:</div><ul class="validation-alert-list">${shownErrors}</ul></div>`;
        errorsEl.classList.remove('is-hidden');
      } else {
        errorsEl.innerHTML = '';
        errorsEl.classList.add('is-hidden');
      }
    }

    if (tbodyEl) {
      const truncate = (s, max = 72) => {
        const clean = String(s || '').replace(/\s+/g, ' ').trim();
        return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
      };
      tbodyEl.innerHTML = result.previewRows.map((card, idx) => {
        const badge = this._getCsvTypeLabel(card.type);
        let ansPreview = '';
        if (card.type === 'cloze') {
          ansPreview = Array.isArray(card.cloze_answers) ? card.cloze_answers.join(' | ') : (card.correct_answer || '');
        } else if (card.type === 'multi_select') {
          ansPreview = (card.correct_option_ids || []).join(', ');
        } else if (card.type === 'multiple_choice') {
          ansPreview = card.options?.[card.answerIndex] || card.correct_option_id || '';
        } else {
          ansPreview = card.correct_answer || '';
        }
        return `
          <tr>
            <td>${idx + 1}</td>
            <td><span class="csv-type-badge ${badge.cls}">${badge.label}</span></td>
            <td>${this._escapeHtml(truncate(card.question))}</td>
            <td>${this._escapeHtml(truncate(ansPreview, 48))}</td>
          </tr>
        `;
      }).join('');
    }

    if (previewWrap) previewWrap.classList.remove('is-hidden');
    if (submitBtn) submitBtn.disabled = result.cards.length === 0;
    return result;
  },

  async processCsvImport() {
    const result = this._csvLastResult || this.parseCsvPreview();
    if (!result || !Array.isArray(result.cards) || result.cards.length === 0) {
      if (typeof this.showToast === 'function') {
        this.showToast('Không có thẻ CSV / Anki hợp lệ để nhập!', 'warning');
      }
      return;
    }

    const submitBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('btn-import-csv-submit'));
    let importSucceeded = false;
    await this.withButtonLoading(submitBtn, async () => {
      try {
        const select = /** @type {HTMLSelectElement | null} */ (document.getElementById('import-deck-select'));
        let targetDeckId = select ? select.value : '__new__';
        const isExistingDeckSelection = Boolean(targetDeckId && targetDeckId !== '__new__');
        let targetSubjectId = /** @type {HTMLSelectElement | null} */ (document.getElementById('import-subject-select'))?.value || this.lastUsedSubjectId;

        if (!isExistingDeckSelection && !targetSubjectId) {
          const def = await db.ensureDefaultSubject();
          targetSubjectId = def.id;
        }

        const fallbackName = result.meta?.deck || (this._csvFileName ? this._csvFileName.replace(/\.(csv|tsv|txt)$/i, '') : 'Bộ thẻ CSV mới');
        const resolvedDeck = await this._resolveImportTargetDeck({
          targetDeckId,
          targetSubjectId,
          inputName: /** @type {HTMLInputElement | null} */ (document.getElementById('import-new-deck-name'))?.value,
          inputDesc: /** @type {HTMLInputElement | null} */ (document.getElementById('import-new-deck-desc'))?.value,
          fallbackName,
          fallbackDesc: '',
          cardCount: result.cards.length,
          deckSelectId: 'import-deck-select',
          nameInputId: 'import-new-deck-name',
          deferCreate: true
        });
        if (resolvedDeck.cancelled) return;
        targetDeckId = resolvedDeck.deckId;
        targetSubjectId = resolvedDeck.subjectId || targetSubjectId || 'subj_unassigned';

        const cardsToSave = result.cards.map(c => ({
          ...c,
          id: db.generateUniqueCardId(),
          deckId: targetDeckId,
          subjectId: targetSubjectId,
          source: c.source || 'csv'
        }));

        if (typeof db.createSnapshot === 'function') {
          await db.createSnapshot('before_csv_import_' + targetDeckId);
        }
        await this._commitImportRecords({
          pendingDeck: resolvedDeck.pendingDeck,
          cardsToSave
        });
        this.setLastUsedSubject?.(targetSubjectId);
        await this._syncImportDeckSelector('import-deck-select', targetSubjectId, targetDeckId);
        if (typeof this.markDbDirty === 'function') this.markDbDirty();
        this._csvReadSeq = (this._csvReadSeq || 0) + 1;

        if (this.activeSession && this.activeSession.deckId === targetDeckId) {
          this.activeSession.cards = [...(this.activeSession.cards || []), ...cardsToSave];
        }

        const rawEl = /** @type {HTMLTextAreaElement | null} */ (document.getElementById('import-csv-raw'));
        const fileEl = /** @type {HTMLInputElement | null} */ (document.getElementById('import-csv-file'));
        const fileBadge = document.getElementById('import-csv-filename');
        const mappingWrap = document.getElementById('import-csv-mapping-wrap');
        const previewWrap = document.getElementById('import-csv-preview-wrap');
        if (rawEl) rawEl.value = '';
        if (fileEl) fileEl.value = '';
        if (fileBadge) { fileBadge.textContent = ''; fileBadge.classList.add('is-hidden'); }
        if (mappingWrap) mappingWrap.classList.add('is-hidden');
        if (previewWrap) previewWrap.classList.add('is-hidden');
        this._csvLastResult = null;
        this._csvCustomMapping = null;
        this._csvHasHeaderOverridden = false;
        this._csvFileName = '';
        importSucceeded = true;

        await this.updateGlobalStats();
        if (typeof Confetti !== 'undefined' && typeof Confetti.fire === 'function') {
          Confetti.fire({ count: 60, duration: 2500 });
        }
        this.showToast(`Đã nhập thành công ${cardsToSave.length} thẻ từ CSV / Anki!`, 'success');
        this.navigateTo('decks');
      } catch (err) {
        console.error(err);
        if (typeof this.showToast === 'function') {
          this.showToast(err?.message || 'Lỗi khi nhập thẻ CSV / Anki', 'danger');
        }
      }
    }, 'Đang nhập...');
    if (importSucceeded && submitBtn) {
      submitBtn.disabled = true;
    }
  },

  // --- LMS / MOODLE RAW IMPORT CONTROLLER ---
  async setupImportLmsView(params = {}) {
    const subjects = await db.getAllSubjects();
    let currentSubjectId = params.subjectId || this.lastUsedSubjectId;
    if (!currentSubjectId || !subjects.some(s => s.id === currentSubjectId)) {
      if (params.deckId) {
        const d = await db.getDeck(params.deckId);
        if (d && d.subjectId) currentSubjectId = d.subjectId;
      }
    }
    if (!currentSubjectId || !subjects.some(s => s.id === currentSubjectId)) {
      currentSubjectId = subjects[0]?.id || 'subj_unassigned';
    }

    const curSubjObj = subjects.find(s => s.id === currentSubjectId) || subjects[0];
    const subjSelect = document.getElementById('lms-subject-select');
    if (subjSelect) {
      subjSelect.innerHTML = subjects.map(s => `<option value="${this._escapeHtml(s.id)}" ${s.id === currentSubjectId ? 'selected' : ''}>${this._escapeHtml(s.icon || 'book')} ${this._escapeHtml(s.name)}</option>`).join('');
      subjSelect.value = currentSubjectId;
    }

    const subjMenu = document.getElementById('lms-subject-dropdown-menu');
    const subjLabel = document.getElementById('lms-subject-dropdown-label');
    if (subjLabel) {
      subjLabel.textContent = curSubjObj ? `${this._escapeHtml(curSubjObj.name)}` : 'Chọn môn học...';
    }
    const subjIcon = document.getElementById('lms-subject-dropdown-icon');
    if (subjIcon && curSubjObj) {
      subjIcon.innerHTML = this.renderSubjectIcon(curSubjObj.icon);
    }
    if (subjMenu) {
      let menuHtml = '';
      subjects.forEach(s => {
        const isActive = s.id === currentSubjectId;
        menuHtml += `
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" data-action="select-lms-subject" data-subject-id="${this._escapeHtml(s.id)}" data-label="${this._escapeHtml(s.name)}">
            <span>${this.renderSubjectIcon(s.icon)} ${this._escapeHtml(s.name)}</span>
          </button>
        `;
      });
      menuHtml += `
        <div class="cyber-dropdown-divider"></div>
        <button type="button" class="cyber-dropdown-item cyber-dropdown-item--accent" data-action="open-create-subject" data-context="lms">
          <span>${this.getMonoSvg('plus')} Tạo môn mới...</span>
        </button>
      `;
      subjMenu.innerHTML = menuHtml;
    }

    await this._refreshLmsDecksDropdown(currentSubjectId, params.deckId || '__new__');
  },

  toggleLmsSubjectDropdown(e) {
    this._toggleCyberDropdownById('lms-subject-dropdown-wrap', e);
  },

  onLmsSubjectChange(event) {
    const sel = event?.target || document.getElementById('lms-subject-select');
    const val = sel?.value || '';
    const label = sel?.selectedOptions?.[0]?.textContent || '';
    return this.selectLmsSubject(val, label);
  },

  async selectLmsSubject(subjectId, subjectLabelText) {
    const select = document.getElementById('lms-subject-select');
    if (select) select.value = subjectId;
    const subjects = await db.getAllSubjects();
    const curSubj = subjects.find(s => s.id === subjectId);
    const cleanLabel = curSubj ? curSubj.name : (subjectLabelText ? subjectLabelText.replace(/^(brain|code|math|ruler|flask|dna|globe|landmark|scale|palette|music|pulse|chart|rocket|zap|flame|bulb|target|trophy|star|book|folder)\s+/i, '').trim() : '');
    const label = document.getElementById('lms-subject-dropdown-label');
    if (label) label.textContent = cleanLabel || subjectLabelText;
    const iconEl = document.getElementById('lms-subject-dropdown-icon');
    if (iconEl && curSubj) {
      iconEl.innerHTML = this.renderSubjectIcon(curSubj.icon);
    }
    const menu = document.getElementById('lms-subject-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', item.dataset.subjectId === subjectId);
      });
    }
    this.setLastUsedSubject(subjectId);
    this.closeAllCyberDropdowns();
    await this._refreshLmsDecksDropdown(subjectId, '__new__');
  },

  async _refreshLmsDecksDropdown(subjectId, selectedDeckId = '__new__') {
    const decks = await db.getDecksBySubject(subjectId);
    const select = document.getElementById('lms-deck-select');
    if (select) {
      let html = '<option value="__new__">+ Tạo bộ thẻ mới</option>';
      decks.forEach(d => {
        const isSelected = selectedDeckId === d.id ? 'selected' : '';
        html += `<option value="${this._escapeHtml(d.id)}" ${isSelected}>${this._escapeHtml(d.name)}</option>`;
      });
      select.innerHTML = html;
      select.value = selectedDeckId;
      this.toggleLmsNewDeckFields();
    }

    const curDeckId = select ? select.value : selectedDeckId;
    const lmsMenu = document.getElementById('lms-deck-dropdown-menu');
    const lmsLabel = document.getElementById('lms-deck-dropdown-label');
    if (lmsMenu) {
      let menuHtml = `
        <button type="button" class="cyber-dropdown-item ${curDeckId === '__new__' ? 'active' : ''}" data-action="select-lms-deck" data-deck-id="__new__" data-label="+ Tạo bộ thẻ mới">
          <span>+ Tạo bộ thẻ mới</span>
        </button>
      `;
      decks.forEach(d => {
        const isActive = d.id === curDeckId;
        menuHtml += `
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" data-action="select-lms-deck" data-deck-id="${this._escapeHtml(d.id)}" data-label="${this._escapeHtml(d.name)}">
            <span>${this._escapeHtml(d.name)}</span>
          </button>
        `;
      });
      lmsMenu.innerHTML = menuHtml;
      const curDeckObj = decks.find(d => d.id === curDeckId);
      if (lmsLabel) lmsLabel.textContent = curDeckObj ? curDeckObj.name : '+ Tạo bộ thẻ mới';
    }
  },

  toggleLmsDeckDropdown(e) {
    this._toggleCyberDropdownById('lms-deck-dropdown-wrap', e);
  },

  selectLmsDeck(deckId, deckName) {
    const select = document.getElementById('lms-deck-select');
    if (select) {
      select.value = deckId;
      this.toggleLmsNewDeckFields();
    }
    const label = document.getElementById('lms-deck-dropdown-label');
    if (label) label.textContent = deckName;
    const menu = document.getElementById('lms-deck-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', item.dataset.deckId === deckId);
      });
    }
    this.closeAllCyberDropdowns();
  },

  toggleLmsNewDeckFields() {
    const select = document.getElementById('lms-deck-select');
    const newFields = document.getElementById('lms-new-deck-fields');
    if (select && newFields) {
      newFields.style.display = select.value === '__new__' ? 'block' : 'none';
    }
  },

  pasteLmsSampleData() {
    const sample = `Câu hỏi 1
Hoàn thành
Đạt điểm 1,00 trên 1,00
Không gắn cờĐặt cờ
Đoạn văn câu hỏi
Câu 39 Để thực hiện thắng lợi mục tiêu đưa Việt Nam trở thành một nước công nghiệp theo hướng hiện đại, xây dựng giai cấp công nhân Việt Nam trong thời kỳ mới cần thực hiện giải pháp chủ yếu nào?
Select one:

a.
Đào tạo, bồi dưỡng, nâng cao trình đọ mọi mặt của công nhân, không ngừng chuyên môn hóa giai cấp công nhân.

b.
Nâng cao nhận thức kiên định quan điểm giai cấp công nhân là giai cấp lãnh đạo cách mạng thông qua đội tiên phong là Đảng Cộng sản Việt Nam.

c.
Xây dựng giai cấp công nhân lớn mạnh gắn với xây dựng và phát huy sức mạnh liên minh giai cấp nông dân và đội ngũ tri thức và doanh nhân.

d.
Thực hiện chiến lược xây dựng giai cấp công nhân lớn mạnh, gắn kết chặt với chiến lược phát triển kinh tế - xã hội, công nghiệp hóa đất nước, hội nhập quốc tế.
Câu hỏi 2
Hoàn thành
Đạt điểm 0,00 trên 1,00
Đặt cờ
Đoạn văn câu hỏi
Câu 27 Đâu là điều kiện khách quan quy định sứ mệnh lịch sử của giai cấp công nhân?
Select one:

a.
Sự liên minh giai cấp giữa giai cấp công nhân với giai cấp nông dân và các tầng lớp lao động khác do giai cấp công nhân thông qua đội tiên phong của nó là Đảng Cộng sản lãnh đạo.

b.
Sự phát triển của bản thân giai cấp công nhân cả về số lượng và chất lượng.

c.
Đảng Cộng sản là nhân tố quan trọng để giai cấp công nhân thực hiện thắng lợi sứ mệnh lịch sử của mình.

d.
Do địa vị chính trị - xã hội của giai cấp công nhân quy định`;

    const textarea = document.getElementById('lms-raw-input');
    if (textarea) {
      textarea.value = sample;
      this.clearLmsPreview({ silent: true });
      this.showToast('Đã dán dữ liệu mẫu LMS (Moodle)! Bấm "Phân tích & Tách câu hỏi" để thử.', 'info');
    }
  },

  onLmsRawInput() {
    if ((this._lmsParsedQuestions && this._lmsParsedQuestions.length > 0) || typeof document !== 'undefined') {
      this.clearLmsPreview({ silent: true });
    }
  },

  async parseLmsInput() {
    const rawInput = document.getElementById('lms-raw-input')?.value;
    this.clearLmsPreview({ silent: true });
    if (!rawInput || !rawInput.trim()) {
      this.showToast('Vui lòng dán nội dung copy từ LMS vào ô trước khi phân tích!', 'warning');
      return;
    }

    const parseBtn = document.getElementById('btn-lms-parse');
    return this.withButtonLoading(parseBtn, async () => {
      let questions = null;
      if (typeof PERF_CONFIG !== 'undefined' && PERF_CONFIG.USE_WEB_WORKER) {
        try {
          const workerRes = await this.callWorker('PARSE_LMS', { rawText: rawInput });
          if (Array.isArray(workerRes) && workerRes.length > 0) {
            questions = workerRes;
          }
        } catch (err) {
          console.warn('[WebWorker] LMS parse error, falling back:', err);
        }
      }

      if (!questions) {
        const parser = typeof LMSParser !== 'undefined' ? LMSParser : (typeof window !== 'undefined' ? (window.LMSParser || null) : null);
        if (!parser) {
          this.clearLmsPreview({ silent: true });
          this.showToast('Module LMSParser chưa sẵn sàng!', 'danger');
          return;
        }
        try {
          const parsed = parser.parse(rawInput);
          questions = Array.isArray(parsed) ? parsed : (parsed?.questions || []);
        } catch (err) {
          this.clearLmsPreview({ silent: true });
          this.showToast(`Lỗi phân tích dữ liệu LMS: ${err?.message || err}`, 'danger');
          return;
        }
      }

      if (!questions || questions.length === 0) {
        this.clearLmsPreview({ silent: true });
        this.showToast('Không tìm thấy câu hỏi nào trong dữ liệu dán vào. Vui lòng kiểm tra lại định dạng.', 'warning');
        return;
      }

      this._lmsParsedQuestions = questions;

      const countEl = document.getElementById('lms-preview-count');
      if (countEl) countEl.textContent = String(questions.length);

      const batchPanel = document.getElementById('lms-batch-panel');
      if (batchPanel) {
        batchPanel.classList?.remove('is-hidden');
        if (batchPanel.style) batchPanel.style.display = 'block';
      }

      const previewContainer = document.getElementById('lms-preview-container');
      if (previewContainer) {
        previewContainer.classList?.remove('is-hidden');
        if (previewContainer.style) previewContainer.style.display = 'block';
      }

      const saveBtn = document.getElementById('btn-lms-save');
      if (saveBtn) saveBtn.disabled = false;

      this.renderLmsPreview();
      this.showToast(`Đã bóc tách thành công ${questions.length} câu hỏi từ LMS!`, 'success');
    }, 'Đang phân tích...');
  },

  renderLmsPreview() {
    const listEl = document.getElementById('lms-preview-list');
    if (!listEl) return;
    listEl.innerHTML = '';

    const questions = this._lmsParsedQuestions;
    if (!questions || questions.length === 0) {
      listEl.innerHTML = '<p class="lms-empty-msg">Không có câu hỏi nào trong danh sách xem trước.</p>';
      return;
    }

    const defaultLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];

    questions.forEach((q, idx) => {
      const isNeedsReview = Boolean(q.needs_review || q.needsReview);
      const cardEl = document.createElement('div');
      cardEl.className = `lms-preview-card ${isNeedsReview ? 'needs-review' : ''}`;
      cardEl.dataset.index = idx;

      const qType = q.type || 'multiple_choice';
      const warningText = q.reviewWarning || q.reviewReason || (isNeedsReview ? 'Cần kiểm tra lại' : '');
      const reviewBadge = isNeedsReview
        ? `<span class="badge-review-flag" title="${this._escapeHtml(warningText)}">Cần kiểm tra (${this._escapeHtml(warningText)})</span>`
        : '';

      let optionsHtml = '';
      if (qType === 'multiple_choice' || qType === 'multi_select') {
        const isMulti = qType === 'multi_select';
        const multiSet = new Set(
          (Array.isArray(q.correct_option_ids) ? q.correct_option_ids : (Array.isArray(q.correctOptionIds) ? q.correctOptionIds : []))
            .map(id => String(id).trim().toLowerCase())
        );
        optionsHtml = `
          <div class="lms-options-group">
            ${(q.options || []).map((opt, optIdx) => {
              const optId = String(opt.id || defaultLetters[optIdx].toLowerCase()).toLowerCase();
              const safeOptIdAttr = this._escapeHtml(optId);
              const isCorrect = isMulti ? multiSet.has(optId) : (q.correct_option_id === optId);
              const letterLabel = this._escapeHtml(defaultLetters[optIdx] || optId.toUpperCase());
              const controlHtml = isMulti
                ? `<input type="checkbox" class="lms-option-checkbox" name="lms_correct_${idx}_${safeOptIdAttr}" value="${safeOptIdAttr}" ${isCorrect ? 'checked' : ''} data-change-action="lms-checkbox-change" data-idx="${idx}" data-opt-id="${safeOptIdAttr}">`
                : `<input type="radio" class="lms-option-radio" name="lms_correct_${idx}" value="${safeOptIdAttr}" ${isCorrect ? 'checked' : ''} data-change-action="lms-radio-change" data-idx="${idx}" data-opt-id="${safeOptIdAttr}">`;
              return `
                <label class="lms-option-row ${isCorrect ? 'is-correct' : ''}">
                  ${controlHtml}
                  <span class="lms-option-letter">${letterLabel}.</span>
                  <input type="text" class="lms-option-text-input" value="${this._escapeHtml(opt.text || '')}" placeholder="Nội dung phương án ${letterLabel}" data-input-action="lms-opt-text" data-idx="${idx}" data-opt-id="${safeOptIdAttr}">
                </label>
              `;
            }).join('')}
          </div>
        `;
      } else if (qType === 'cloze') {
        const blanks = typeof this.extractClozeBlanks === 'function' ? this.extractClozeBlanks(q.question || '') : [];
        const hintText = blanks.length > 0
          ? `Đã nhận diện ${blanks.length} chỗ trống: ${blanks.map((b, i) => `c${i + 1}: "${b.answer}"`).join(' | ')}`
          : 'Dùng cú pháp {{c1::đáp án}} hoặc {{c1::đáp án::gợi ý}} trong câu hỏi.';
        optionsHtml = `
          <div class="lms-cloze-hint-row">
            <span class="lms-numeric-label">Cloze:</span>
            <span class="edit-card-helper-hint">${this._escapeHtml(hintText)}</span>
          </div>
        `;
      } else {
        const isShort = qType === 'short_text';
        optionsHtml = `
          <div class="lms-numeric-row">
            <span class="lms-numeric-label">${isShort ? 'Đáp án ngắn:' : 'Đáp án số:'}</span>
            <input type="text" class="lms-numeric-input" value="${this._escapeHtml(q.correct_answer !== null && q.correct_answer !== undefined ? String(q.correct_answer) : '')}" placeholder="${isShort ? 'Nhập đáp án (nhiều đáp án cách bởi |)' : 'Nhập số đúng (ví dụ: 3.14 hoặc 12,5)'}" data-input-action="lms-numeric-answer" data-idx="${idx}">
          </div>
        `;
      }

      const curDiff = q.difficulty || '';
      const diffLabelMap = {
        '': 'Độ khó (Tùy chọn)',
        'easy': 'Dễ (Easy)',
        'medium': 'Trung bình (Medium)',
        'hard': 'Khó (Hard)'
      };
      const typeLabelMap = {
        multiple_choice: 'Trắc nghiệm',
        multi_select: 'Chọn nhiều',
        numeric: 'Điền số',
        short_text: 'Điền ngắn',
        cloze: 'Cloze'
      };
      const typeLabel = typeLabelMap[qType] || 'Trắc nghiệm';
      const typeIcon = typeLabel;

      cardEl.innerHTML = `
        <div class="lms-preview-card-header">
          <div class="lms-card-badges">
            <span class="lms-card-index-label">Câu ${idx + 1}</span>
            <span class="source-badge source-badge-lms">Nguồn: LMS</span>
            ${reviewBadge}
          </div>
          <div class="lms-card-actions">
            <div class="cyber-dropdown lms-type-cyber-dropdown" id="lms-type-dropdown-${idx}">
              <button type="button" class="cyber-dropdown-trigger lms-type-dropdown-trigger" data-action="toggle-lms-card-type-dd" data-idx="${idx}">
                <span class="cyber-dropdown-icon">${typeIcon}</span>
                <span class="cyber-dropdown-label" id="lms-type-label-${idx}">${typeLabel}</span>
                <svg class="cyber-dropdown-chevron" viewBox="0 0 20 20" fill="currentColor">
                  <path fill-rule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clip-rule="evenodd" />
                </svg>
              </button>
              <div class="cyber-dropdown-menu" id="lms-type-menu-${idx}">
                <button type="button" class="cyber-dropdown-item ${qType === 'multiple_choice' ? 'active' : ''}" data-action="select-lms-card-type" data-idx="${idx}" data-type="multiple_choice">
                  <span>Trắc nghiệm</span>
                </button>
                <button type="button" class="cyber-dropdown-item ${qType === 'multi_select' ? 'active' : ''}" data-action="select-lms-card-type" data-idx="${idx}" data-type="multi_select">
                  <span>Chọn nhiều</span>
                </button>
                <button type="button" class="cyber-dropdown-item ${qType === 'numeric' ? 'active' : ''}" data-action="select-lms-card-type" data-idx="${idx}" data-type="numeric">
                  <span>Điền số</span>
                </button>
                <button type="button" class="cyber-dropdown-item ${qType === 'short_text' ? 'active' : ''}" data-action="select-lms-card-type" data-idx="${idx}" data-type="short_text">
                  <span>Điền ngắn</span>
                </button>
                <button type="button" class="cyber-dropdown-item ${qType === 'cloze' ? 'active' : ''}" data-action="select-lms-card-type" data-idx="${idx}" data-type="cloze">
                  <span>Cloze</span>
                </button>
              </div>
            </div>
            <select class="lms-type-select is-hidden" data-change-action="lms-type-change" data-idx="${idx}">
              <option value="multiple_choice" ${qType === 'multiple_choice' ? 'selected' : ''}>Trắc nghiệm</option>
              <option value="multi_select" ${qType === 'multi_select' ? 'selected' : ''}>Chọn nhiều</option>
              <option value="numeric" ${qType === 'numeric' ? 'selected' : ''}>Điền số</option>
              <option value="short_text" ${qType === 'short_text' ? 'selected' : ''}>Điền ngắn</option>
              <option value="cloze" ${qType === 'cloze' ? 'selected' : ''}>Cloze</option>
            </select>
            <button type="button" class="lms-card-delete-btn" title="Xóa câu hỏi này" data-action="delete-lms-card" data-idx="${idx}">
              Xóa
            </button>
          </div>
        </div>

        <textarea class="lms-question-edit-box" rows="2" placeholder="Nội dung câu hỏi..." data-input-action="lms-question-change" data-idx="${idx}">${this._escapeHtml(q.question || '')}</textarea>

        ${optionsHtml}

        <div class="lms-meta-row">
          <input type="text" class="form-control lms-compact-input" placeholder="Chủ đề (Topic)" value="${this._escapeHtml(q.topic || '')}" data-input-action="lms-topic-change" data-idx="${idx}">
          
          <div class="cyber-dropdown lms-diff-cyber-dropdown" id="lms-diff-dropdown-${idx}">
            <button type="button" class="cyber-dropdown-trigger lms-diff-dropdown-trigger" data-action="toggle-lms-card-diff-dd" data-idx="${idx}">
              <span class="cyber-dropdown-icon"><svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg></span>
              <span class="cyber-dropdown-label" id="lms-diff-label-${idx}">${diffLabelMap[curDiff] || 'Độ khó (Tùy chọn)'}</span>
              <svg class="cyber-dropdown-chevron" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clip-rule="evenodd" />
              </svg>
            </button>
            <div class="cyber-dropdown-menu" id="lms-diff-menu-${idx}">
              <button type="button" class="cyber-dropdown-item ${!curDiff ? 'active' : ''}" data-action="select-lms-card-diff" data-idx="${idx}" data-diff="">
                <span>Độ khó (Tùy chọn)</span>
              </button>
              <button type="button" class="cyber-dropdown-item ${curDiff === 'easy' ? 'active' : ''}" data-action="select-lms-card-diff" data-idx="${idx}" data-diff="easy">
                <span>Dễ (Easy)</span>
              </button>
              <button type="button" class="cyber-dropdown-item ${curDiff === 'medium' ? 'active' : ''}" data-action="select-lms-card-diff" data-idx="${idx}" data-diff="medium">
                <span>Trung bình (Medium)</span>
              </button>
              <button type="button" class="cyber-dropdown-item ${curDiff === 'hard' ? 'active' : ''}" data-action="select-lms-card-diff" data-idx="${idx}" data-diff="hard">
                <span>Khó (Hard)</span>
              </button>
            </div>
          </div>
          <select class="form-control lms-difficulty-select is-hidden" data-change-action="lms-diff-change" data-idx="${idx}">
            <option value="" ${!q.difficulty ? 'selected' : ''}>Độ khó (Tùy chọn)</option>
            <option value="easy" ${q.difficulty === 'easy' ? 'selected' : ''}>Dễ (Easy)</option>
            <option value="medium" ${q.difficulty === 'medium' ? 'selected' : ''}>Trung bình (Medium)</option>
            <option value="hard" ${q.difficulty === 'hard' ? 'selected' : ''}>Khó (Hard)</option>
          </select>
          <input type="text" class="form-control lms-compact-input" placeholder="Giải thích chi tiết (tùy chọn)" value="${this._escapeHtml(q.explanation || '')}" data-input-action="lms-explanation-change" data-idx="${idx}">
        </div>
      `;

      listEl.appendChild(cardEl);
    });

    this.renderMath(listEl);
  },

  onLmsDifficultyChange(cardIdx, val) {
    if (this._lmsParsedQuestions[cardIdx]) {
      this._lmsParsedQuestions[cardIdx].difficulty = val || null;
    }
  },

  toggleLmsCardTypeDropdown(e, idx) {
    this._toggleCyberDropdownById(`lms-type-dropdown-${idx}`, e);
  },

  selectLmsCardType(idx, newType) {
    this.closeAllCyberDropdowns();
    const select = document.querySelectorAll('.lms-type-select')[idx];
    if (select) select.value = newType;
    this.onLmsTypeChange(idx, newType);
  },

  toggleLmsCardDiffDropdown(e, idx) {
    this._toggleCyberDropdownById(`lms-diff-dropdown-${idx}`, e);
  },

  selectLmsCardDifficulty(idx, val) {
    this.closeAllCyberDropdowns();
    this.onLmsDifficultyChange(idx, val);
    const select = document.querySelectorAll('.lms-difficulty-select')[idx];
    if (select) select.value = val;

    const diffMap = {
      '': 'Độ khó (Tùy chọn)',
      'easy': 'Dễ (Easy)',
      'medium': 'Trung bình (Medium)',
      'hard': 'Khó (Hard)'
    };

    const labelEl = document.getElementById(`lms-diff-label-${idx}`);
    if (labelEl) labelEl.textContent = diffMap[val] || diffMap[''];

    const wrap = document.getElementById(`lms-diff-dropdown-${idx}`);
    if (wrap) {
      const iconEl = wrap.querySelector('.cyber-dropdown-icon');
      if (iconEl) iconEl.innerHTML = '<svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>';
      wrap.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', (item.dataset.diff ?? '') === String(val ?? ''));
      });
    }
  },

  onLmsQuestionChange(idx, val) {
    if (this._lmsParsedQuestions[idx]) {
      this._lmsParsedQuestions[idx].question = val;
    }
  },

  onLmsTypeChange(idx, newType) {
    const q = this._lmsParsedQuestions?.[idx];
    if (!q) return;
    q.type = newType;
    if ((newType === 'multiple_choice' || newType === 'multi_select') && (!q.options || q.options.length === 0)) {
      q.options = [
        { id: 'a', text: '' },
        { id: 'b', text: '' },
        { id: 'c', text: '' },
        { id: 'd', text: '' }
      ];
      q.correct_option_id = 'a';
      if (newType === 'multi_select') {
        q.correct_option_ids = ['A'];
        q.correctOptionIds = ['A'];
      }
    } else if (newType === 'multi_select' && (!Array.isArray(q.correct_option_ids) || q.correct_option_ids.length === 0) && q.correct_option_id) {
      const upper = String(q.correct_option_id).trim().toUpperCase();
      q.correct_option_ids = [upper];
      q.correctOptionIds = [upper];
    }
    this.renderLmsPreview();
  },

  onLmsCheckboxChange(cardIdx, optId, checked) {
    const q = this._lmsParsedQuestions?.[cardIdx];
    if (!q) return;
    const upper = String(optId || '').trim().toUpperCase();
    const cur = Array.isArray(q.correct_option_ids) ? q.correct_option_ids.map(x => String(x).trim().toUpperCase()) : [];
    const set = new Set(cur);
    if (checked) set.add(upper);
    else set.delete(upper);
    const nextUpper = Array.from(set).sort();
    q.correct_option_ids = nextUpper;
    q.correctOptionIds = [...nextUpper];
    const letters = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const firstLower = nextUpper[0] ? nextUpper[0].toLowerCase() : null;
    q.correct_option_id = firstLower;
    q.correctOptionId = firstLower;
    q.answerIndex = firstLower ? letters.indexOf(firstLower) : -1;
    if (Array.isArray(q.options)) {
      q.options.forEach((o) => {
        if (o && typeof o === 'object') {
          o.isCorrect = set.has(String(o.id || '').trim().toUpperCase());
        }
      });
    }
    this.renderLmsPreview();
  },

  onLmsRadioChange(cardIdx, optId) {
    if (this._lmsParsedQuestions[cardIdx]) {
      this._lmsParsedQuestions[cardIdx].correct_option_id = optId;
      const letters = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
      this._lmsParsedQuestions[cardIdx].answerIndex = letters.indexOf(optId);
      this.renderLmsPreview();
    }
  },

  onLmsOptionTextChange(cardIdx, optId, val) {
    if (this._lmsParsedQuestions[cardIdx]) {
      const opt = (this._lmsParsedQuestions[cardIdx].options || []).find(o => o.id === optId);
      if (opt) opt.text = val;
    }
  },

  onLmsNumericAnswerChange(cardIdx, val) {
    if (this._lmsParsedQuestions[cardIdx]) {
      this._lmsParsedQuestions[cardIdx].correct_answer = val;
    }
  },

  onLmsTopicChange(cardIdx, val) {
    if (this._lmsParsedQuestions[cardIdx]) {
      this._lmsParsedQuestions[cardIdx].topic = val;
    }
  },

  onLmsExplanationChange(cardIdx, val) {
    if (this._lmsParsedQuestions[cardIdx]) {
      this._lmsParsedQuestions[cardIdx].explanation = val;
    }
  },

  deleteLmsPreviewCard(idx) {
    if (this._lmsParsedQuestions) {
      this._lmsParsedQuestions.splice(idx, 1);
      const countEl = document.getElementById('lms-preview-count');
      if (countEl) countEl.textContent = this._lmsParsedQuestions.length;
      this.renderLmsPreview();
      this.showToast('Đã xóa câu hỏi khỏi danh sách xem trước.', 'info');
    }
  },

  applyBatchAnswers() {
    const seq = document.getElementById('lms-batch-answers')?.value;
    if (!seq || !seq.trim()) {
      this.showToast('Vui lòng nhập chuỗi đáp án (ví dụ: b, a, c, d, a)!', 'warning');
      return;
    }

    const parser = typeof LMSParser !== 'undefined' ? LMSParser : (window.LMSParser || null);
    if (!parser) {
      this.showToast('Module LMSParser chưa sẵn sàng!', 'danger');
      return;
    }

    const count = parser.applyBatchAnswers(this._lmsParsedQuestions, seq);
    this.renderLmsPreview();
    this.showToast(`Đã tự động gán đáp án cho ${count} câu hỏi trắc nghiệm!`, 'success');
  },

  clearLmsPreview(options = {}) {
    this._lmsParsedQuestions = [];
    if (typeof document !== 'undefined') {
      const listEl = document.getElementById('lms-preview-list');
      if (listEl) listEl.innerHTML = '';
      const previewContainer = document.getElementById('lms-preview-container');
      if (previewContainer) {
        previewContainer.classList?.add('is-hidden');
        if (previewContainer.style) previewContainer.style.display = 'none';
      }
      const batchPanel = document.getElementById('lms-batch-panel');
      if (batchPanel) {
        batchPanel.classList?.add('is-hidden');
        if (batchPanel.style) batchPanel.style.display = 'none';
      }
      const countEl = document.getElementById('lms-preview-count');
      if (countEl) countEl.textContent = '0';
      const saveBtn = document.getElementById('btn-lms-save');
      if (saveBtn) saveBtn.disabled = true;
    }
    if (!options?.silent && typeof this.showToast === 'function') {
      this.showToast('Đã xóa dữ liệu xem trước.', 'info');
    }
  },

  async saveLmsImport() {
    const questions = this._lmsParsedQuestions;
    if (!questions || questions.length === 0) {
      this.showToast('Chưa có câu hỏi nào để lưu! Vui lòng dán dữ liệu và phân tích trước.', 'warning');
      return;
    }

    const saveBtn = document.getElementById('btn-lms-save');
    return this.withButtonLoading(saveBtn, async () => {
      try {
        let targetDeckId = document.getElementById('lms-deck-select')?.value;
        const isExistingDeckSelection = Boolean(targetDeckId && targetDeckId !== '__new__');
        let targetSubjectId = document.getElementById('lms-subject-select')?.value || this.lastUsedSubjectId;
        if (!isExistingDeckSelection && !targetSubjectId) {
          targetSubjectId = (await db.ensureDefaultSubject()).id;
        }
        const batchTopic = document.getElementById('lms-batch-topic')?.value?.trim() || '';

        const resolvedDeck = await this._resolveImportTargetDeck({
          targetDeckId,
          targetSubjectId,
          inputName: document.getElementById('lms-new-deck-name')?.value,
          inputDesc: document.getElementById('lms-new-deck-desc')?.value,
          fallbackName: batchTopic ? `LMS: ${batchTopic}` : 'Bộ câu hỏi LMS',
          fallbackDesc: 'Nhập từ LMS Moodle',
          cardCount: questions.length,
          deckSelectId: 'lms-deck-select',
          nameInputId: 'lms-new-deck-name',
          deferCreate: true
        });
        if (resolvedDeck.cancelled) return;
        targetDeckId = resolvedDeck.deckId;
        targetSubjectId = resolvedDeck.subjectId || targetSubjectId || 'subj_unassigned';

        const defaultLetters = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
        const cardsToSave = questions.map((q) => {
          const qType = q.type || 'multiple_choice';
          const isInputType = qType === 'numeric' || qType === 'short_text' || qType === 'cloze';
          const isMulti = qType === 'multi_select';
          const multiUpperSet = new Set(
            (Array.isArray(q.correct_option_ids) ? q.correct_option_ids : (Array.isArray(q.correctOptionIds) ? q.correctOptionIds : []))
              .map(id => String(id).trim().toUpperCase())
          );

          const rawOptions = (!isInputType && q.options) ? q.options.map((o, optIdx) => {
            const optId = String(o.id || defaultLetters[optIdx] || `${optIdx + 1}`).toLowerCase();
            const entry = {
              id: optId,
              text: o.text || (typeof o === 'string' ? o : '')
            };
            if (isMulti) {
              entry.isCorrect = multiUpperSet.has(optId.toUpperCase());
            }
            return entry;
          }) : [];

          const optStrings = rawOptions.map(o => o.text);
          let needsReview = Boolean(q.needs_review || q.needsReview);
          let reviewReason = q.reviewReason || q.reviewWarning || '';
          let reviewWarning = q.reviewWarning || '';

          let chosenId = null;
          let ansIdx = -1;
          let correctIdsUpper = null;

          if (!isInputType) {
            if (isMulti) {
              correctIdsUpper = rawOptions
                .filter(o => o.isCorrect)
                .map(o => o.id.toUpperCase());
              if (correctIdsUpper.length === 0) {
                needsReview = true;
                if (!reviewWarning) reviewWarning = 'Chưa xác định đáp án đúng';
                if (!reviewReason) reviewReason = reviewWarning;
              } else {
                chosenId = correctIdsUpper[0].toLowerCase();
                ansIdx = rawOptions.findIndex(o => o.id === chosenId);
              }
            } else {
              const rawChosen = q.correct_option_id ?? q.correctOptionId ?? null;
              const normChosen = rawChosen !== null && rawChosen !== undefined ? String(rawChosen).trim().toLowerCase() : '';
              const matchedIdx = normChosen ? rawOptions.findIndex(o => o.id === normChosen) : -1;
              if (matchedIdx !== -1) {
                chosenId = rawOptions[matchedIdx].id;
                ansIdx = matchedIdx;
              } else {
                chosenId = null;
                ansIdx = -1;
                needsReview = true;
                if (!reviewWarning) reviewWarning = 'Chưa xác định đáp án đúng';
                if (!reviewReason) reviewReason = reviewWarning;
              }
            }
          }

          if (needsReview) {
            if (!reviewWarning) reviewWarning = 'Cần kiểm tra';
            if (!reviewReason) reviewReason = reviewWarning;
          }

          let clozeAnswers = null;
          let correctAnswer = null;
          if (qType === 'cloze') {
            const blanks = typeof this.extractClozeBlanks === 'function' ? this.extractClozeBlanks(q.question || '') : [];
            clozeAnswers = blanks.length > 0
              ? blanks.map(b => b.answer)
              : (Array.isArray(q.cloze_answers) ? q.cloze_answers.slice() : []);
            correctAnswer = clozeAnswers.length === 1 ? clozeAnswers[0] : clozeAnswers.join(' ; ');
          } else if (qType === 'numeric' || qType === 'short_text') {
            correctAnswer = (q.correct_answer !== undefined && q.correct_answer !== null) ? String(q.correct_answer).trim() : '';
          }

          return {
            id: db.generateUniqueCardId(),
            deckId: targetDeckId,
            subjectId: targetSubjectId,
            type: qType,
            question: q.question,
            options: isInputType ? [] : optStrings,
            rawOptions: isInputType ? [] : rawOptions,
            correct_option_id: isInputType ? null : chosenId,
            correctOptionId: isInputType ? null : chosenId,
            ...(isMulti ? { correct_option_ids: correctIdsUpper, correctOptionIds: [...correctIdsUpper] } : {}),
            correct_answer: correctAnswer,
            ...(clozeAnswers ? { cloze_answers: clozeAnswers } : {}),
            answerIndex: isInputType ? -1 : ansIdx,
            explanation: q.explanation || '',
            topic: q.topic || batchTopic || 'LMS',
            tag: q.topic || batchTopic || 'LMS',
            tags: ['Nguồn: LMS', ...(q.topic ? [q.topic] : []), ...(batchTopic ? [batchTopic] : [])],
            difficulty: q.difficulty || 'medium',
            source: 'lms',
            needsReview: needsReview,
            needs_review: needsReview,
            reviewReason: reviewReason,
            reviewWarning: reviewWarning,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            srs: {
              repetition: 0,
              interval: 0,
              easeFactor: 2.5,
              dueDate: Date.now(),
              state: 'new'
            },
            stats: {
              reviewsCount: 0,
              correctCount: 0,
              incorrectCount: 0,
              lastReviewed: null
            }
          };
        });

        if (typeof db.createSnapshot === 'function') {
          await db.createSnapshot('before_lms_import_' + targetDeckId);
        }
        await this._commitImportRecords({
          pendingDeck: resolvedDeck.pendingDeck,
          cardsToSave
        });
        this.setLastUsedSubject?.(targetSubjectId);
        this.markDbDirty?.();
        await this._syncImportDeckSelector('lms-deck-select', targetSubjectId, targetDeckId);

        if (this.activeSession && this.activeSession.deckId === targetDeckId) {
          this.activeSession.cards = [...(this.activeSession.cards || []), ...cardsToSave];
        }

        const reviewSummary = this.countNeedsReviewCards(cardsToSave);
        if (reviewSummary.total > 0) {
          const suffix = reviewSummary.missingImageCount > 0 ? 'cần kiểm tra / thêm ảnh' : 'cần kiểm tra';
          this.showToast(`Đã nhập ${cardsToSave.length} câu từ LMS — có ${reviewSummary.total} câu ${suffix}`, 'warning', {
            duration: 8000,
            actionLabel: 'Lọc ngay',
            onAction: () => this.openBankNeedsReview(targetSubjectId)
          });
        } else {
          this.showToast(`Đã lưu thành công ${cardsToSave.length} câu hỏi từ LMS vào kho thẻ!`, 'success');
        }
        if (typeof Confetti !== 'undefined' && typeof Confetti.fire === 'function') {
          Confetti.fire({ count: 60, duration: 2500 });
        }

        const rawInput = document.getElementById('lms-raw-input');
        if (rawInput) rawInput.value = '';
        this.clearLmsPreview({ silent: true });

        await this.updateGlobalStats();
        this.navigateTo('bank');
      } catch (err) {
        console.error(err);
        if (typeof this.showToast === 'function') {
          this.showToast(err?.message || 'Lỗi khi lưu câu hỏi LMS', 'danger');
        }
      }
    }, 'Đang lưu...');
  },

  // --- BACKUP & RESTORE ---
  slugifyFilenamePart(str) {
    const raw = String(str || '').trim();
    if (!raw) return 'export';
    const noDiacritics = raw
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'd')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const slug = noDiacritics
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48)
      .replace(/-+$/g, '');
    return slug || 'export';
  },

  buildBackupFilename({ scope = 'all', label = '', date = new Date() } = {}) {
    const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const dateStamp = `${yyyy}${mm}${dd}`;
    if (scope === 'subject') {
      return `tinhminhlakey-subject-${this.slugifyFilenamePart(label)}-${dateStamp}.json`;
    }
    if (scope === 'deck') {
      return `tinhminhlakey-deck-${this.slugifyFilenamePart(label)}-${dateStamp}.json`;
    }
    return `tinhminhlakey-backup-all-${dateStamp}.json`;
  },

  async exportBackup() {
    const exportBtn = document.getElementById('btn-backup-export');
    return this.withButtonLoading(exportBtn, async () => {
      try {
        const scope = this._exportScope || document.getElementById('setting-export-scope')?.value || 'all';
        const subjectId = this._exportSubjectId || document.getElementById('setting-export-subject')?.value || '';
        const deckId = this._exportDeckId || document.getElementById('setting-export-deck')?.value || '';

        if (scope === 'subject' && (!subjectId || subjectId === 'all')) {
          this.showToast('Vui lòng chọn môn học cần xuất JSON.', 'warning');
          return;
        }
        if (scope === 'deck' && !deckId) {
          this.showToast('Vui lòng chọn bộ thẻ cần xuất JSON.', 'warning');
          return;
        }

        const data = typeof db.exportSelective === 'function'
          ? await db.exportSelective({ scope, subjectId, deckId })
          : await db.exportAll();
        const label = scope === 'subject'
          ? (data.exportSubjectName || data.subjects?.[0]?.name || 'subject')
          : scope === 'deck'
          ? (data.exportDeckName || data.decks?.[0]?.name || 'deck')
          : 'all';
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = this.buildBackupFilename({ scope, label, date: new Date() });
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.showToast(`Đã xuất JSON (${data.decks.length} bộ thẻ, ${data.cards.length} câu hỏi) thành công!`, 'success');
      } catch (err) {
        this.showToast('Lỗi xuất dữ liệu: ' + err.message, 'error');
      }
    }, 'Đang xuất...');
  },

  triggerImportBackup(mode = 'merge') {
    const input = document.getElementById('backup-file-input');
    if (input) {
      input.dataset.mode = mode;
      input.click();
    }
  },

  async handleBackupFileChosen(e) {
    const file = e.target.files[0];
    if (!file) return;
    const mode = e.target.dataset.mode || 'merge';
    const triggerBtn = document.getElementById(
      mode === 'replace' ? 'btn-backup-import-replace' : 'btn-backup-import-merge'
    );

    try {
      await this.withButtonLoading(triggerBtn, async () => {
        try {
          const text = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (event) => resolve(event.target.result);
            reader.onerror = () => reject(new Error('Không thể đọc file backup.'));
            reader.readAsText(file);
          });
          const json = JSON.parse(text);
          let rollbackSnapshotId;
          if (mode === 'replace') {
            db.validateBackup(json, mode, { requireFullBackup: true });
            const legacyNote = json.review_logs === undefined ? ' File này không chứa lịch sử ôn tập. Bạn có thể lấy lại lịch sử hiện tại từ điểm khôi phục.' : '';
            const ok = await this.openConfirmDialog?.({
              title: 'Ghi đè toàn bộ thư viện?',
              message: `Bản sao lưu chứa ${json.decks.length} bộ thẻ và ${json.cards.length} câu hỏi. Một điểm khôi phục sẽ được lưu trước khi ghi đè.${legacyNote}`,
              confirmText: 'Ghi đè ngay',
              cancelText: 'Hủy',
              danger: true
            });
            if (!ok) return;

            let snapshot;
            try {
              snapshot = await db.createSnapshot('before_backup_replace', { includeHistory: true });
            } catch (err) {
              this.showToast(`Không thể tạo điểm khôi phục. Đã hủy ghi đè. ${err.message}`, 'error');
              return;
            }
            if (typeof snapshot?.id !== 'string' || !snapshot.id || !Number.isFinite(snapshot.timestamp)
              || !Array.isArray(snapshot.decks) || !Array.isArray(snapshot.cards)) {
              this.showToast('Không thể tạo điểm khôi phục. Đã hủy ghi đè.', 'error');
              return;
            }
            rollbackSnapshotId = snapshot.id;
          }
          const res = await db.importAll(json, mode, { rollbackSnapshotId, requireFullBackup: mode === 'replace' });
          if (typeof this.markDbDirty === 'function') this.markDbDirty();
          await this.syncRollbackSnapshotsUI?.();
          this.showToast(`Khôi phục thành công ${res.decksCount} bộ thẻ và ${res.cardsCount} câu hỏi!`, 'success');
          this.updateGlobalStats();
          this.renderDashboard();
          if (typeof this.refreshSelectiveExportControls === 'function') {
            this.refreshSelectiveExportControls();
          }

          const dupGroups = await db.findDuplicateSubjectGroups();
          if (dupGroups && dupGroups.length > 0) {
            this.showDuplicateSubjectsModal(dupGroups);
          }
        } catch (err) {
          this.showToast('Lỗi đọc file backup: ' + err.message, 'error');
        }
      }, 'Đang khôi phục...');
    } finally {
      e.target.value = '';
    }
  }
};
