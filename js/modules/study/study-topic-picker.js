export const studyTopicPickerModule = {
  // --- TOPIC PICKER MODAL (MODE 5: ÔN THEO MÔN & CHƯƠNG) ---
  async openTopicPickerModal(deckId = null, preselectedSubjectId = null) {
    this.currentDeckIdForTopic = deckId || null;
    this.selectedSubjectForTopicPicker = preselectedSubjectId || 'all';
    this.currentSubjectIdForTopic = preselectedSubjectId || null;
    if (!this.selectedTopicsForReview) this.selectedTopicsForReview = new Set();
    this.selectedTopicsForReview.clear();
    this._topicPickerCache = null;

    const modal = this.ensureModalMounted?.('modal-topic-picker') || document.getElementById('modal-topic-picker');
    if (!modal) return;

    if (typeof modal.addEventListener === 'function' && !modal._topicCacheCleanupBound) {
      modal._topicCacheCleanupBound = true;
      modal.addEventListener('click', (ev) => {
        if (ev.target === modal || ev.target?.closest?.('.modal-close')) {
          this._topicPickerCache = null;
        }
      });
    }

    const modalBody = modal.querySelector('.modal-body');
    const modalFooter = modal.querySelector('.modal-footer');
    if (modalBody) {
      modalBody.innerHTML = `
        <div class="form-group topic-picker-section">
          <div class="topic-picker-header">
            <label class="form-label topic-picker-label">1. Chọn Môn học:</label>
            <button type="button" class="btn btn-secondary topic-picker-action-btn" id="btn-topic-study-whole-subject">
              Ôn toàn bộ môn đang chọn
            </button>
          </div>
          <div id="topic-picker-subjects" class="topic-picker-subjects-list"></div>
        </div>
        <div class="form-group topic-picker-section--compact">
          <div class="topic-picker-header">
            <label class="form-label topic-picker-label">2. Chọn Chương / Chủ đề cần ôn:</label>
            <button type="button" class="btn btn-secondary topic-picker-action-btn" id="btn-topic-toggle-all">
              Chọn tất cả
            </button>
          </div>
          <div id="topic-picker-chips" class="topic-chips-container topic-chips-container--scroll"></div>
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
        this._topicPickerCache = null;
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

  _sortTopicEntries(entries) {
    return [...entries].sort(([a], [b]) => {
      const aFallback = a.localeCompare('Chương chung', 'vi', { sensitivity: 'base' }) === 0;
      const bFallback = b.localeCompare('Chương chung', 'vi', { sensitivity: 'base' }) === 0;
      if (aFallback !== bFallback) return aFallback ? 1 : -1;
      return a.localeCompare(b, 'vi', { numeric: true, sensitivity: 'base' });
    });
  },

  async _getTopicPickerCache() {
    if (this._topicPickerCache) return this._topicPickerCache;
    const [allCards, allDecks, subjects] = await Promise.all([
      db.getAllCards(),
      db.getAllDecks(),
      db.getAllSubjects()
    ]);
    const deckToSubj = new Map();
    allDecks.forEach(d => deckToSubj.set(String(d.id), d.subjectId || 'subj_unassigned'));
    const getCardSubjectId = (c) => {
      if (c.subjectId && c.subjectId !== 'subj_unassigned') return c.subjectId;
      return deckToSubj.get(String(c.deckId)) || c.subjectId || 'subj_unassigned';
    };
    const subjectCounts = new Map();
    allCards.forEach(c => {
      const sid = getCardSubjectId(c);
      subjectCounts.set(sid, (subjectCounts.get(sid) || 0) + 1);
    });
    this._topicPickerCache = { allCards, allDecks, subjects, deckToSubj, getCardSubjectId, subjectCounts };
    return this._topicPickerCache;
  },

  async renderTopicPickerModalContent() {
    const subjContainer = document.getElementById('topic-picker-subjects');
    const chipsContainer = document.getElementById('topic-picker-chips');
    if (!chipsContainer) return;

    const { allCards, allDecks, subjects, getCardSubjectId, subjectCounts } = await this._getTopicPickerCache();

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
          <span class="subject-filter-pill topic-picker-pill--static active">
            ${this._escapeHtml(deckLabel)} (${filteredCards.length})
          </span>
          <button type="button" class="subject-filter-pill topic-picker-pill" id="btn-topic-clear-deck-scope">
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
        const existingPills = subjContainer.querySelectorAll('button[data-subj-id]');
        if (existingPills.length === subjects.length + 1) {
          const activeSubj = String(this.selectedSubjectForTopicPicker);
          existingPills.forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-subj-id') === activeSubj);
          });
        } else {
          const subjList = [
            { id: 'all', name: `Tất cả môn (${allCards.length})` },
            ...subjects.map(s => ({ id: s.id, name: `${s.name} (${subjectCounts.get(s.id) || 0})` }))
          ];
          subjContainer.innerHTML = subjList.map(s => `
            <button type="button" class="subject-filter-pill topic-picker-pill ${String(this.selectedSubjectForTopicPicker) === String(s.id) ? 'active' : ''}" data-subj-id="${this._escapeHtml(String(s.id))}">
              ${this._escapeHtml(s.name)}
            </button>
          `).join('');

          subjContainer.onclick = async (ev) => {
            const btn = ev.target?.closest?.('button[data-subj-id]');
            if (!btn || !subjContainer.contains(btn)) return;
            ev.stopPropagation();
            const nextSubj = btn.getAttribute('data-subj-id') || 'all';
            if (String(this.selectedSubjectForTopicPicker) === String(nextSubj)) return;
            this.selectedSubjectForTopicPicker = nextSubj;
            this.selectedTopicsForReview.clear();
            await this.renderTopicPickerModalContent();
          };
        }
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
      chipsContainer.innerHTML = `<p class="topic-picker-empty">${emptyMsg}</p>`;
      return;
    }

    const sortedTopics = this._sortTopicEntries(topicCounts.entries());

    if (this.selectedTopicsForReview.size === 0) {
      for (const [tName] of sortedTopics) {
        this.selectedTopicsForReview.add(tName);
      }
    }

    chipsContainer.innerHTML = sortedTopics.map(([tName, cnt]) => {
      const isSelected = this.selectedTopicsForReview.has(tName);
      return `
        <button type="button" class="topic-chip ${isSelected ? 'selected' : ''}" data-topic-val="${this._escapeHtml(tName)}">
          <span>${this._escapeHtml(tName)}</span>
          <span class="topic-chip-count">${cnt} câu</span>
        </button>
      `;
    }).join('');

    chipsContainer.onclick = (ev) => {
      const chip = ev.target?.closest?.('.topic-chip');
      if (!chip || !chipsContainer.contains(chip)) return;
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
    const modalEl = typeof document !== 'undefined' ? document.getElementById('modal-topic-picker') : null;
    const useCache = Boolean(this._topicPickerCache && modalEl?.classList?.contains('show'));
    const allCards = useCache ? this._topicPickerCache.allCards : await db.getAllCards();
    const allDecks = useCache ? this._topicPickerCache.allDecks : await db.getAllDecks();
    const deckToSubj = useCache ? this._topicPickerCache.deckToSubj : new Map(allDecks.map(d => [String(d.id), d.subjectId || 'subj_unassigned']));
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

    this._topicPickerCache = null;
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
  }
};
