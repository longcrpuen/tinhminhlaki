export const studyModalsModule = {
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
          <span>${globeSvg} Tất cả môn</span><span class="pill-count-label">(${allCards.length})</span>
        </button>
      `;
      const subjBtns = subjects.map((s) => {
        const isActive = String(s.id) === String(selectedId);
        const count = typeof countsBySubject.get === 'function' ? (countsBySubject.get(s.id) ?? 0) : (countsBySubject[s.id] ?? 0);
        const iconHtml = typeof this.renderSubjectIcon === 'function' ? this.renderSubjectIcon(s.icon) : '';
        return `
          <button type="button" class="cyber-dropdown-item${isActive ? ' active' : ''}" data-action="select-free-subject" data-subject-id="${esc(s.id)}" data-label="${esc(s.name)}">
            <span>${iconHtml} ${esc(s.name)}</span><span class="pill-count-label">(${count})</span>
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
          <span>Tất cả bộ thẻ</span><span class="pill-count-label">(${scopeTotal})</span>
        </button>
      `;
      const deckBtns = filteredDecks.map((d) => {
        const isActive = String(d.id) === String(selectedDeckId);
        const count = countByDeck.get(String(d.id)) || 0;
        return `
          <button type="button" class="cyber-dropdown-item${isActive ? ' active' : ''}" data-action="select-free-deck" data-deck-id="${esc(d.id)}" data-label="${esc(d.name)}">
            <span>${esc(d.name)}</span><span class="pill-count-label">(${count})</span>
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
    this.ensureModalMounted?.('modal-free-setup');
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

  // --- BLIND RECALL MODAL (MODE 6) ---
  async openBlindModal(deckId = null) {
    if (deckId) {
      return this.startBlindMode({ deckId });
    }
    this.ensureModalMounted?.('modal-blind-setup');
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

  // --- SPRINT CRAM MODAL (MODE 7) ---
  async openSprintModal(deckId = null) {
    this.ensureModalMounted?.('modal-sprint-setup');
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
  }
};
