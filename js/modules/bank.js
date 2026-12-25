export const bankModule = {
  bankFilters: {
    search: '',
    deckId: '',
    topic: '',
    difficulty: '',
    source: '',
    bookmarkOnly: false,
    flagOnly: false,
    reviewOnly: false,
    leechOnly: false,
    suspendedOnly: false,
    cramPreset: false
  },
  currentFilteredBankCards: [],
  _resumeBankInfiniteScroll: null,
  _bankFilterDebounceTimer: null,
  _bankLastRenderSig: null,
  _bankLastListEl: null,
  _bankScopeCache: null,
  _bankInitialBatchDone: false,
  _bankChunkRafId: null,
  _bankCommitRafId: null,
  _bankSentinelCheckRafId: null,
  _bankScrollFallbackHandler: null,
  _bankScrollFallbackMain: null,
  _bankPrefetchTimerId: null,
  _bankRenderGen: 0,

  _getBankRenderSignature(rev) {
    const f = this.bankFilters || {};
    const theme = (typeof document !== 'undefined' && document.documentElement && typeof document.documentElement.getAttribute === 'function')
      ? (document.documentElement.getAttribute('data-theme') || '')
      : '';
    const perf = (typeof document !== 'undefined' && document.body && document.body.classList && typeof document.body.classList.contains === 'function' && document.body.classList.contains('perf-lite'))
      ? 'lite'
      : 'full';
    return [
      rev,
      this.currentBankSubjectId || '',
      f.search || '',
      f.deckId || '',
      f.topic || '',
      f.difficulty || '',
      f.source || '',
      f.sort || '',
      f.bookmarkOnly ? '1' : '0',
      f.flagOnly ? '1' : '0',
      f.reviewOnly ? '1' : '0',
      f.leechOnly ? '1' : '0',
      f.suspendedOnly ? '1' : '0',
      f.cramPreset ? '1' : '0',
      theme,
      perf
    ].join('|');
  },

  _detachBankScrollFallback() {
    if (!this._bankScrollFallbackHandler) return;
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('scroll', this._bankScrollFallbackHandler);
    }
    if (this._bankScrollFallbackMain && typeof this._bankScrollFallbackMain.removeEventListener === 'function') {
      this._bankScrollFallbackMain.removeEventListener('scroll', this._bankScrollFallbackHandler);
    }
    this._bankScrollFallbackHandler = null;
    this._bankScrollFallbackMain = null;
  },

  _disconnectBankObservers() {
    this._bankRenderGen = (this._bankRenderGen || 0) + 1;
    if (this._bankChunkRafId !== null && this._bankChunkRafId !== undefined) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._bankChunkRafId);
      }
      this._bankChunkRafId = null;
    }
    if (this._bankCommitRafId !== null && this._bankCommitRafId !== undefined) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._bankCommitRafId);
      }
      this._bankCommitRafId = null;
    }
    if (this._bankSentinelCheckRafId !== null && this._bankSentinelCheckRafId !== undefined) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._bankSentinelCheckRafId);
      }
      this._bankSentinelCheckRafId = null;
    }
    if (this._bankScrollObserver) {
      this._bankScrollObserver.disconnect();
      this._bankScrollObserver = null;
    }
    if (this._bankCardRevealObserver) {
      this._bankCardRevealObserver.disconnect();
      this._bankCardRevealObserver = null;
    }
    if (this._bankPrefetchTimerId !== null && this._bankPrefetchTimerId !== undefined) {
      clearTimeout(this._bankPrefetchTimerId);
      this._bankPrefetchTimerId = null;
    }
    const prevListEl = this._bankLastListEl || (typeof document !== 'undefined' && typeof document.getElementById === 'function' ? document.getElementById('bank-cards-list') : null);
    if (prevListEl) {
      this.unobserveArriveContainer?.(prevListEl);
      this.unobserveRevealsIn?.(prevListEl);
    }
    this._detachBankScrollFallback();
  },

  async renderQuestionBank({ searchOnly = false } = {}) {
    const rawDbRev = (typeof db !== 'undefined' && db && Number.isFinite(db.revision)) ? db.revision : null;
    const preRev = rawDbRev !== null ? rawDbRev : 1;
    const preListEl = document.getElementById('bank-cards-list');
    const preSig = this.currentBankSubjectId ? this._getBankRenderSignature(preRev) : null;
    const hasPopulatedList = Boolean(
      preListEl &&
      preListEl === this._bankLastListEl &&
      ((preListEl.childElementCount || 0) > 0 || (preListEl.children && preListEl.children.length > 0))
    );
    if (preSig && this._bankInitialBatchDone && this._bankLastRenderSig === preSig && hasPopulatedList) {
      if (typeof this._resumeBankInfiniteScroll === 'function') {
        this._resumeBankInfiniteScroll();
      }
      return;
    }

    if (!this._renderSeq) this._renderSeq = { dashboard: 0, decks: 0, bank: 0, stats: 0 };
    const seq = ++this._renderSeq.bank;

    const isCardBookmarked = c => Boolean(
      (typeof c.bookmarked === 'boolean' ? c.bookmarked : false) ||
      (typeof c.isBookmarked === 'boolean' ? c.isBookmarked : false) ||
      (typeof c.bookmarked === 'object' && c.bookmarked !== null ? (c.bookmarked.isBookmarked ?? c.bookmarked.bookmarked ?? false) : false)
    );
    const isCardFlagged = c => Boolean(
      (typeof c.flagged === 'boolean' ? c.flagged : false) ||
      (typeof c.isFlagged === 'boolean' ? c.isFlagged : false) ||
      (typeof c.flagged === 'object' && c.flagged !== null ? (c.flagged.isFlagged ?? c.flagged.flagged ?? false) : false)
    );
    const leechThreshold = (typeof SRS !== 'undefined' && Number.isFinite(SRS.LEECH_THRESHOLD)) ? SRS.LEECH_THRESHOLD : 6;
    const isCardLeech = c => Boolean(c?.srs?.isLeech) || (c?.srs?.lapses || 0) >= leechThreshold;
    const isCardSuspended = c => Boolean(c?.srs?.suspended);

    const curDeckIdPre = this.bankFilters.deckId || '';
    const curTopicPre = this.bankFilters.topic || '';
    const curDiffPre = this.bankFilters.difficulty || '';
    const scopeCache = this._bankScopeCache;
    const canReuseScope = Boolean(
      scopeCache &&
      this.currentBankSubjectId &&
      scopeCache.listEl === preListEl &&
      scopeCache.rev === preRev &&
      scopeCache.subjectId === this.currentBankSubjectId &&
      scopeCache.deckId === curDeckIdPre &&
      (searchOnly || (rawDbRev !== null && scopeCache.topic === curTopicPre && scopeCache.difficulty === curDiffPre))
    );

    let startRev = preRev;
    let decksMap;
    let deckScopedCards;
    let reviewCount;

    if (canReuseScope) {
      decksMap = scopeCache.decksMap;
      deckScopedCards = scopeCache.deckScopedCards;
      reviewCount = scopeCache.reviewCount;
    } else {
      const subjects = await db.getAllSubjects();
      if (seq !== this._renderSeq.bank) return;
      startRev = (typeof db !== 'undefined' && db && Number.isFinite(db.revision)) ? db.revision : 1;
      if (!this.currentBankSubjectId) {
        this.currentBankSubjectId = this.lastUsedSubjectId || subjects[0]?.id || '__all__';
      }
      const targetBankSubj = this.currentBankSubjectId;
      const postSubjSig = this._getBankRenderSignature(startRev);
      if (this._bankInitialBatchDone && this._bankLastRenderSig === postSubjSig && hasPopulatedList) {
        if (typeof this._resumeBankInfiniteScroll === 'function') {
          this._resumeBankInfiniteScroll();
        }
        return;
      }

      const [allCards, decks] = await Promise.all([
        (targetBankSubj && targetBankSubj !== '__all__') ? db.getCardsBySubject(targetBankSubj) : db.getAllCards(),
        (targetBankSubj && targetBankSubj !== '__all__') ? db.getDecksBySubject(targetBankSubj) : db.getAllDecks()
      ]);
      if (seq !== this._renderSeq.bank) return;

      const curSubj = subjects.find(s => s.id === this.currentBankSubjectId);
      const bankSubjLabel = document.getElementById('bank-subject-dropdown-label');
      const bankSubjIcon = document.getElementById('bank-subject-dropdown-icon');
      if (bankSubjIcon) {
        bankSubjIcon.innerHTML = this.currentBankSubjectId === '__all__' ? this.getMonoSvg('globe') : this.renderSubjectIcon(curSubj?.icon);
      }
      if (bankSubjLabel) {
        if (this.currentBankSubjectId === '__all__') {
          bankSubjLabel.textContent = 'Tất cả môn';
        } else {
          bankSubjLabel.textContent = curSubj ? curSubj.name : 'Chọn môn học...';
        }
      }

      const bankSubjSelect = document.getElementById('bank-subject-filter');
      if (bankSubjSelect) {
        let html = '<option value="__all__">Tất cả môn</option>';
        subjects.forEach(s => {
          const isSel = this.currentBankSubjectId === s.id ? 'selected' : '';
          html += `<option value="${this._escapeHtml(s.id)}" ${isSel}>${this._escapeHtml(s.icon || 'book')} ${this._escapeHtml(s.name)}</option>`;
        });
        bankSubjSelect.innerHTML = html;
        bankSubjSelect.value = this.currentBankSubjectId;
      }

      const bankSubjMenu = document.getElementById('bank-subject-dropdown-menu');
      if (bankSubjMenu) {
        let menuHtml = '';
        subjects.forEach(s => {
          const isActive = s.id === this.currentBankSubjectId;
          menuHtml += `
            <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" data-action="select-bank-subject" data-subject-id="${this._escapeHtml(s.id)}">
              <span>${this.renderSubjectIcon(s.icon)} ${this._escapeHtml(s.name)}</span>
            </button>
          `;
        });
        menuHtml += `
          <div class="cyber-dropdown-divider"></div>
          <button type="button" class="cyber-dropdown-item ${this.currentBankSubjectId === '__all__' ? 'active' : ''}" data-action="select-bank-subject" data-subject-id="__all__">
            <span>${this.getMonoSvg('globe')} Tất cả môn</span>
          </button>
          <button type="button" class="cyber-dropdown-item cyber-dropdown-item--accent" data-action="open-create-subject" data-context="bank">
            <span>${this.getMonoSvg('plus')} Tạo môn mới...</span>
          </button>
        `;
        bankSubjMenu.innerHTML = menuHtml;
      }

      decksMap = {};
      decks.forEach(d => { decksMap[d.id] = d.name; });

      const deckCounts = {};
      allCards.forEach(c => {
        if (c.deckId) {
          deckCounts[c.deckId] = (deckCounts[c.deckId] || 0) + 1;
        }
      });

      if (this.bankFilters.deckId && !decksMap[this.bankFilters.deckId] && !deckCounts[this.bankFilters.deckId]) {
        this.bankFilters.deckId = '';
      }
      const curDeckId = this.bankFilters.deckId || '';

      const deckSelect = document.getElementById('bank-deck-filter');
      if (deckSelect) {
        deckSelect.innerHTML = `<option value="">Mọi bộ thẻ (${allCards.length})</option>`;
        decks.forEach(d => {
          const opt = document.createElement('option');
          opt.value = d.id;
          opt.textContent = `${d.name} (${deckCounts[d.id] || 0})`;
          if (d.id === curDeckId) opt.selected = true;
          deckSelect.appendChild(opt);
        });
        deckSelect.value = curDeckId;
      }

      const deckLabel = document.getElementById('bank-deck-dropdown-label');
      if (deckLabel) {
        deckLabel.textContent = (curDeckId && decksMap[curDeckId])
          ? `${decksMap[curDeckId]} (${deckCounts[curDeckId] || 0})`
          : 'Mọi bộ thẻ';
      }

      const deckMenu = document.getElementById('bank-deck-dropdown-menu');
      if (deckMenu) {
        let deckMenuHtml = `
          <button type="button" class="cyber-dropdown-item ${curDeckId === '' ? 'active' : ''}" data-action="select-bank-deck" data-deck-id="">
            <span>Mọi bộ thẻ</span>
            <span class="item-count">(${allCards.length})</span>
          </button>
        `;
        decks.forEach(d => {
          const isActive = curDeckId === d.id;
          const escapedDeckName = this._escapeHtml(d.name);
          const escapedDeckIdAttr = this._escapeHtml(d.id);
          deckMenuHtml += `
            <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" title="${escapedDeckName}" data-action="select-bank-deck" data-deck-id="${escapedDeckIdAttr}">
              <span>${escapedDeckName}</span>
              <span class="item-count">(${deckCounts[d.id] || 0})</span>
            </button>
          `;
        });
        deckMenu.innerHTML = deckMenuHtml;
      }

      deckScopedCards = curDeckId ? allCards.filter(c => c.deckId === curDeckId) : allCards;

      const topicCounts = {};
      deckScopedCards.forEach(c => {
        let t = c.topic || c.tag;
        if (typeof t === 'object' && t !== null) {
          t = t.name || t.title || t.topic || t.label || '';
        }
        const topicStr = (typeof t === 'string' && t.trim()) ? t.trim() : 'Chung';
        topicCounts[topicStr] = (topicCounts[topicStr] || 0) + 1;
      });

      const uniqueTopics = Object.keys(topicCounts).sort();

      const topicSelect = document.getElementById('bank-topic-filter');
      const curTopic = this.bankFilters.topic || '';
      if (topicSelect) {
        topicSelect.innerHTML = '<option value="">Tất cả chủ đề</option>';
        uniqueTopics.forEach(topName => {
          const opt = document.createElement('option');
          opt.value = topName;
          opt.textContent = `${topName} (${topicCounts[topName]})`;
          if (topName === curTopic) opt.selected = true;
          topicSelect.appendChild(opt);
        });
      }

      const topicMenu = document.getElementById('bank-topic-dropdown-menu');
      const topicLabel = document.getElementById('bank-topic-dropdown-label');
      if (topicLabel) {
        topicLabel.textContent = curTopic ? curTopic : 'Mọi chủ đề';
      }
      if (topicMenu) {
        let menuHtml = `
          <button type="button" class="cyber-dropdown-item ${curTopic === '' ? 'active' : ''}" data-action="select-bank-topic" data-topic="">
            <span>Tất cả chủ đề</span>
            <span class="item-count">(${deckScopedCards.length})</span>
          </button>
        `;
        uniqueTopics.forEach(topName => {
          const isActive = curTopic === topName;
          const escapedTopic = this._escapeHtml(topName);
          menuHtml += `
            <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" title="${escapedTopic}" data-action="select-bank-topic" data-topic="${escapedTopic}">
              <span>${escapedTopic}</span>
              <span class="item-count">(${topicCounts[topName]})</span>
            </button>
          `;
        });
        topicMenu.innerHTML = menuHtml;
      }

      const chipsContainer = document.getElementById('bank-topic-chips');
      if (chipsContainer) {
        let chipsHtml = `
          <button type="button" class="topic-filter-chip ${curTopic === '' ? 'active' : ''}" data-action="select-bank-topic" data-topic="">
            Tất cả (${deckScopedCards.length})
          </button>
        `;
        uniqueTopics.forEach(topName => {
          const isActive = curTopic === topName;
          const escapedTopic = this._escapeHtml(topName);
          chipsHtml += `
            <button type="button" class="topic-filter-chip ${isActive ? 'active' : ''}" data-action="select-bank-topic" data-topic="${escapedTopic}">
              ${escapedTopic} (${topicCounts[topName]})
            </button>
          `;
        });
        chipsContainer.innerHTML = chipsHtml;
      }

      const diffCounts = { easy: 0, medium: 0, hard: 0 };
      deckScopedCards.forEach(c => {
        const d = this.normalizeDifficulty(c.difficulty);
        diffCounts[d] = (diffCounts[d] || 0) + 1;
      });

      const diffSelect = document.getElementById('bank-difficulty-filter');
      const curDiff = this.bankFilters.difficulty || '';
      if (diffSelect) {
        diffSelect.innerHTML = `
          <option value="">Mọi độ khó (${deckScopedCards.length})</option>
          <option value="easy" ${curDiff === 'easy' ? 'selected' : ''}>Dễ (Easy) (${diffCounts.easy})</option>
          <option value="medium" ${curDiff === 'medium' ? 'selected' : ''}>Vừa (Medium) (${diffCounts.medium})</option>
          <option value="hard" ${curDiff === 'hard' ? 'selected' : ''}>Khó (Hard) (${diffCounts.hard})</option>
        `;
      }

      const diffLabel = document.getElementById('bank-diff-dropdown-label');
      if (diffLabel) {
        const diffMap = {
          '': 'Mọi độ khó',
          'easy': 'Dễ (Easy)',
          'medium': 'Vừa (Medium)',
          'hard': 'Khó (Hard)'
        };
        diffLabel.textContent = diffMap[curDiff] || 'Mọi độ khó';
      }
      const diffAllCount = document.getElementById('bank-diff-count-all');
      const diffEasyCount = document.getElementById('bank-diff-count-easy');
      const diffMedCount = document.getElementById('bank-diff-count-medium');
      const diffHardCount = document.getElementById('bank-diff-count-hard');
      if (diffAllCount) diffAllCount.textContent = `(${deckScopedCards.length})`;
      if (diffEasyCount) diffEasyCount.textContent = `(${diffCounts.easy})`;
      if (diffMedCount) diffMedCount.textContent = `(${diffCounts.medium})`;
      if (diffHardCount) diffHardCount.textContent = `(${diffCounts.hard})`;

      const diffMenu = document.getElementById('bank-diff-dropdown-menu');
      if (diffMenu) {
        diffMenu.querySelectorAll('.cyber-dropdown-item').forEach(it => {
          it.classList.toggle('active', (it.dataset.diff ?? '') === curDiff);
        });
      }

      const bookmarkCount = deckScopedCards.filter(isCardBookmarked).length;
      const flagCount = deckScopedCards.filter(isCardFlagged).length;
      reviewCount = deckScopedCards.filter(c => this.isCardNeedsReview(c)).length;
      const leechCount = deckScopedCards.filter(isCardLeech).length;
      const suspendedCount = deckScopedCards.filter(isCardSuspended).length;
      const cramPresetCount = allCards.filter(c => this.isCardInCramPreset(c)).length;
      const bCountEl = document.getElementById('bank-count-bookmark');
      const fCountEl = document.getElementById('bank-count-flag');
      const rCountEl = document.getElementById('bank-count-review');
      const lCountEl = document.getElementById('bank-leech-count');
      const sCountEl = document.getElementById('bank-suspended-count');
      const cpCountEl = document.getElementById('bank-count-cram-preset');
      if (bCountEl) bCountEl.textContent = bookmarkCount;
      if (fCountEl) fCountEl.textContent = flagCount;
      if (rCountEl) rCountEl.textContent = reviewCount;
      if (lCountEl) lCountEl.textContent = leechCount;
      if (sCountEl) sCountEl.textContent = suspendedCount;
      if (cpCountEl) cpCountEl.textContent = cramPresetCount;

      this._bankScopeCache = {
        rev: startRev,
        subjectId: this.currentBankSubjectId,
        deckId: curDeckId,
        topic: curTopic,
        difficulty: curDiff,
        listEl: preListEl,
        decksMap,
        deckScopedCards,
        reviewCount
      };
    }

    const bBtnEl = document.getElementById('bank-filter-bookmark');
    if (bBtnEl) {
      const isBookmarkActive = Boolean(this.bankFilters.bookmarkOnly);
      bBtnEl.classList.toggle('active', isBookmarkActive);
      bBtnEl.classList.remove('btn-primary');
      if (typeof bBtnEl.setAttribute === 'function') {
        bBtnEl.setAttribute('aria-pressed', String(isBookmarkActive));
      }
    }

    const fBtnEl = document.getElementById('bank-filter-flag');
    if (fBtnEl) {
      const isFlagActive = Boolean(this.bankFilters.flagOnly);
      fBtnEl.classList.toggle('active', isFlagActive);
      fBtnEl.classList.remove('btn-primary');
      if (typeof fBtnEl.setAttribute === 'function') {
        fBtnEl.setAttribute('aria-pressed', String(isFlagActive));
      }
    }

    const cpBtnEl = document.getElementById('bank-filter-cram-preset');
    if (cpBtnEl) {
      const isCpActive = Boolean(this.bankFilters.cramPreset);
      cpBtnEl.classList.toggle('active', isCpActive);
      cpBtnEl.classList.remove('btn-primary');
      if (typeof cpBtnEl.setAttribute === 'function') {
        cpBtnEl.setAttribute('aria-pressed', isCpActive ? 'true' : 'false');
      }
    }

    const rBtnEl = document.getElementById('bank-filter-review');
    if (rBtnEl) {
      const isReviewActive = Boolean(this.bankFilters.reviewOnly);
      rBtnEl.classList.toggle('active', isReviewActive);
      rBtnEl.classList.remove('btn-primary');
      rBtnEl.classList.toggle('has-items', reviewCount > 0 && !isReviewActive);
      if (typeof rBtnEl.setAttribute === 'function') {
        rBtnEl.setAttribute('aria-pressed', isReviewActive ? 'true' : 'false');
      }
    }

    const lBtnEl = document.getElementById('bank-filter-leech');
    if (lBtnEl) {
      const isLeechActive = Boolean(this.bankFilters.leechOnly);
      lBtnEl.classList.toggle('active', isLeechActive);
      lBtnEl.classList.remove('btn-primary');
      if (typeof lBtnEl.setAttribute === 'function') {
        lBtnEl.setAttribute('aria-pressed', isLeechActive ? 'true' : 'false');
      }
    }

    const sBtnEl = document.getElementById('bank-filter-suspended');
    if (sBtnEl) {
      const isSuspActive = Boolean(this.bankFilters.suspendedOnly);
      sBtnEl.classList.toggle('active', isSuspActive);
      sBtnEl.classList.remove('btn-primary');
      if (typeof sBtnEl.setAttribute === 'function') {
        sBtnEl.setAttribute('aria-pressed', isSuspActive ? 'true' : 'false');
      }
    }

    const q = this.bankFilters.search.toLowerCase().trim();
    const selectedTopic = this.bankFilters.topic;
    const selectedDiff = this.bankFilters.difficulty;
    const selectedSource = this.bankFilters.source;

    const srcLabel = document.getElementById('bank-source-dropdown-label');
    const srcMap = {
      '': 'Tất cả nguồn',
      'lms': 'Nguồn: LMS',
      'ai': 'Nguồn: AI',
      'manual': 'Nguồn: Thủ công'
    };
    if (srcLabel) srcLabel.textContent = srcMap[selectedSource || ''] || 'Tất cả nguồn';
    const srcMenu = document.getElementById('bank-source-dropdown-menu');
    if (srcMenu) {
      srcMenu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', (item.dataset.source ?? '') === (selectedSource || ''));
      });
    }

    const filtered = deckScopedCards.filter(c => {
      if (this.bankFilters.bookmarkOnly && !isCardBookmarked(c)) return false;
      if (this.bankFilters.flagOnly && !isCardFlagged(c)) return false;
      if (this.bankFilters.reviewOnly && !this.isCardNeedsReview(c)) return false;
      if (this.bankFilters.leechOnly && !isCardLeech(c)) return false;
      if (this.bankFilters.suspendedOnly && !isCardSuspended(c)) return false;
      if (this.bankFilters.cramPreset && !this.isCardInCramPreset(c)) return false;

      if (selectedSource) {
        const cSource = c.source || 'manual';
        if (selectedSource === 'manual') {
          if (c.source && c.source !== 'manual') return false;
        } else if (cSource !== selectedSource) {
          return false;
        }
      }

      if (selectedTopic) {
        let t = c.topic || c.tag;
        if (typeof t === 'object' && t !== null) {
          t = t.name || t.title || t.topic || t.label || '';
        }
        const cardTopicStr = (typeof t === 'string' && t.trim()) ? t.trim() : 'Chung';
        if (cardTopicStr !== selectedTopic) return false;
      }

      if (selectedDiff) {
        const normSelected = this.normalizeDifficulty(selectedDiff);
        const normCard = this.normalizeDifficulty(c.difficulty);
        if (normSelected !== normCard) return false;
      }

      if (q) {
        const blob = this._getCardSearchBlob(c);
        if (!blob.includes(q)) return false;
      }
      return true;
    });

    this.currentFilteredBankCards = filtered;

    this._disconnectBankObservers();
    let gen = ++this._bankRenderGen;
    this._resumeBankInfiniteScroll = null;
    this._bankInitialBatchDone = false;
    this._bankLastRenderSig = null;
    if (this._viewRendered) this._viewRendered.bank = false;

    const listContainer = document.getElementById('bank-cards-list');
    if (!listContainer) return;

    const finalRenderSig = this._getBankRenderSignature(startRev);
    this.unobserveArriveContainer?.(listContainer);
    this.unobserveRevealsIn?.(listContainer);
    if (listContainer.dataset) delete listContainer.dataset.arriveGroupState;

    if (filtered.length === 0) {
      listContainer.innerHTML = this.renderEmptyState({
        icon: 'search',
        title: 'Không tìm thấy câu hỏi nào phù hợp',
        desc: 'Hãy thử đặt lại bộ lọc hoặc thêm câu hỏi mới từ AI / LMS.',
        actions: [
          { id: 'btn-bank-reset-filters', label: 'Đặt lại bộ lọc', action: 'reset-bank-filters', variant: 'primary' },
          { label: '+ Thêm từ AI', action: 'navigate', attrs: { 'data-view': 'import' }, variant: 'secondary' }
        ]
      });
      if (seq === this._renderSeq.bank && gen === this._bankRenderGen) {
        this._bankLastRenderSig = finalRenderSig;
        this._bankLastListEl = listContainer;
        this._bankInitialBatchDone = true;
        if (this._viewRendered) this._viewRendered.bank = true;
        if (this._renderedViewRevision) this._renderedViewRevision.bank = startRev;
      }
      return;
    }

    const INITIAL_BATCH = 8;
    const FIRST_PAINT_CHUNK = 4;
    const PROGRESSIVE_CHUNK = 4;
    const BATCH_SIZE = 8;
    const PREFETCH_MARGIN = 1400;
    const FRAME_BUDGET_MS = 4;
    const SLICE_MAX_CARDS = 2;
    const initialTarget = Math.min(INITIAL_BATCH, filtered.length);
    let renderedCount = 0;

    const nowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function')
      ? performance.now()
      : Date.now();

    let sentinel = null;
    const appendCardSlice = (slice, isInitial = false, offset = 0) => {
      if (!slice || slice.length === 0) return;
      const fragment = document.createDocumentFragment();
      const safeHtml = slice.map((card, idx) =>
        this._generateBankCardHtml(card, decksMap, isCardBookmarked, isCardFlagged, isInitial ? (offset + idx) : idx % 4)
      ).join('');
      const safeFrag = typeof this.createSafeFragment === 'function' ? this.createSafeFragment(safeHtml) : null;
      let newCards;
      if (safeFrag) {
        newCards = Array.from(safeFrag.children);
      } else {
        const tempWrap = document.createElement('div');
        tempWrap.innerHTML = safeHtml;
        newCards = Array.from(tempWrap.children);
      }
      newCards.forEach((cardEl, localIdx) => {
        const delayMs = isInitial ? Math.min((offset + localIdx) * 18, 90) : 0;
        cardEl.style.setProperty('--bank-float-delay', `${delayMs}ms`);
        // Never hold cards at opacity: 0; mark visible immediately and let CSS animation reveal smoothly
        cardEl.classList.add('bank-card-float-item', 'is-visible');
        if ((offset + localIdx) < initialTarget) {
          cardEl.classList.add('arrive-item');
          if (typeof this.isArriveDisabled === 'function' && !this.isArriveDisabled()) {
            cardEl.classList.add('arrive-pending');
          }
        } else if (typeof cardEl.addEventListener === 'function') {
          cardEl.addEventListener('animationend', (e) => {
            if (e.animationName === 'bankCardReveal') cardEl.classList.remove('is-visible');
          }, { once: true });
        }
        fragment.appendChild(cardEl);
      });

      const sentinelEl = (sentinel && sentinel.parentNode === listContainer)
        ? sentinel
        : (typeof listContainer.querySelector === 'function' ? listContainer.querySelector('.bank-lazy-sentinel') : null);
      if (sentinelEl) {
        listContainer.insertBefore(fragment, sentinelEl);
      } else {
        listContainer.appendChild(fragment);
      }
      if (typeof this.hydrateMediaImages === 'function') {
        for (let i = 0; i < newCards.length; i++) {
          this.hydrateMediaImages(newCards[i]);
        }
      }
    };

    const appendNextBankBatch = (batchSize, isInitial = false) => {
      if (renderedCount >= filtered.length) return;
      const startOffset = renderedCount;
      const slice = filtered.slice(renderedCount, renderedCount + batchSize);
      renderedCount += slice.length;
      appendCardSlice(slice, isInitial, startOffset);
    };

    listContainer.innerHTML = '';
    appendNextBankBatch(FIRST_PAINT_CHUNK, true);

    if (filtered.length > INITIAL_BATCH) {
      sentinel = document.createElement('div');
      sentinel.className = 'bank-lazy-sentinel';
      sentinel.innerHTML = `
        <div class="bank-skeleton-card">
          <div class="bank-skeleton-row short"></div>
          <div class="bank-skeleton-row long"></div>
          <div class="bank-skeleton-grid">
            <div class="bank-skeleton-pill"></div>
            <div class="bank-skeleton-pill"></div>
            <div class="bank-skeleton-pill"></div>
            <div class="bank-skeleton-pill"></div>
          </div>
        </div>
      `;
      listContainer.appendChild(sentinel);
    }

    const removeSentinel = () => {
      if (sentinel && typeof sentinel.remove === 'function') {
        sentinel.remove();
      }
      sentinel = null;
    };

    const finalizeInitialBatch = () => {
      if (gen !== this._bankRenderGen || seq !== this._renderSeq.bank || this.currentFilteredBankCards !== filtered) return;

      if (sentinel) {
        if (renderedCount >= filtered.length) {
          removeSentinel();
        } else if (typeof IntersectionObserver !== 'undefined') {
          let prefetchedCount = renderedCount;
          let prefetchInFlight = false;
          let prefetchToken = 0;
          const commitQueue = [];

          // Warm prefetch of the next chunk off-thread before the user even reaches the sentinel
          if (this._worker && typeof this.prefetchBankCardsMath === 'function' && prefetchedCount < filtered.length) {
            const warmSlice = filtered.slice(prefetchedCount, prefetchedCount + BATCH_SIZE);
            if (warmSlice.length > 0) {
              Promise.resolve(this.prefetchBankCardsMath(warmSlice)).catch(() => null);
            }
          }

          const isSentinelNearViewport = () => {
            if (!sentinel || !sentinel.isConnected) return false;
            if (typeof sentinel.getBoundingClientRect !== 'function') return false;
            const rect = sentinel.getBoundingClientRect();
            const vpH = (typeof window !== 'undefined' && (window.innerHeight || document.documentElement?.clientHeight)) || 800;
            return rect.top <= vpH + PREFETCH_MARGIN;
          };

          let requestNextChunk = null;
          const checkSentinelNearAsync = () => {
            if (typeof requestAnimationFrame === 'function') {
              if (this._bankSentinelCheckRafId !== null && this._bankSentinelCheckRafId !== undefined && typeof cancelAnimationFrame === 'function') {
                cancelAnimationFrame(this._bankSentinelCheckRafId);
              }
              this._bankSentinelCheckRafId = requestAnimationFrame(() => {
                this._bankSentinelCheckRafId = null;
                if (gen !== this._bankRenderGen || seq !== this._renderSeq.bank || this.currentView !== 'bank' || this.currentFilteredBankCards !== filtered) return;
                if (isSentinelNearViewport() && requestNextChunk) requestNextChunk();
              });
            } else if (isSentinelNearViewport() && requestNextChunk) {
              requestNextChunk();
            }
          };

          const attachBankScrollFallback = () => {
            this._detachBankScrollFallback();
            const onScrollFallback = () => {
              if (gen !== this._bankRenderGen || seq !== this._renderSeq.bank || this.currentView !== 'bank' || this.currentFilteredBankCards !== filtered) return;
              if (this._bankSentinelCheckRafId !== null && this._bankSentinelCheckRafId !== undefined) return;
              checkSentinelNearAsync();
            };
            this._bankScrollFallbackHandler = onScrollFallback;
            this._bankScrollFallbackMain = typeof document !== 'undefined' && typeof document.querySelector === 'function'
              ? document.querySelector('.app-main')
              : null;
            if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
              window.addEventListener('scroll', onScrollFallback, { passive: true });
            }
            if (this._bankScrollFallbackMain && typeof this._bankScrollFallbackMain.addEventListener === 'function') {
              this._bankScrollFallbackMain.addEventListener('scroll', onScrollFallback, { passive: true });
            }
          };

          const scheduleCommitSlices = () => {
            if (this._bankCommitRafId !== null && this._bankCommitRafId !== undefined) return;
            if (commitQueue.length === 0) return;
            const runCommit = () => {
              this._bankCommitRafId = null;
              if (gen !== this._bankRenderGen || seq !== this._renderSeq.bank || this.currentView !== 'bank' || this.currentFilteredBankCards !== filtered) {
                commitQueue.length = 0;
                return;
              }
              const t0 = nowMs();
              let committed = 0;
              while (committed < SLICE_MAX_CARDS && commitQueue.length > 0) {
                if (committed > 0 && (nowMs() - t0) >= FRAME_BUDGET_MS) break;
                const card = commitQueue.shift();
                const startOffset = renderedCount;
                renderedCount += 1;
                appendCardSlice([card], false, startOffset);
                committed += 1;
              }
              if (commitQueue.length > 0) {
                scheduleCommitSlices();
              } else if (renderedCount >= filtered.length) {
                if (this._bankScrollObserver) {
                  this._bankScrollObserver.disconnect();
                  this._bankScrollObserver = null;
                }
                this._detachBankScrollFallback();
                this._resumeBankInfiniteScroll = null;
                removeSentinel();
              } else {
                checkSentinelNearAsync();
              }
            };
            if (typeof requestAnimationFrame === 'function') {
              this._bankCommitRafId = requestAnimationFrame(runCommit);
            } else {
              while (commitQueue.length > 0) runCommit();
            }
          };

          const PREFETCH_TIMEOUT_MS = 1500;
          requestNextChunk = () => {
            if (prefetchInFlight || prefetchedCount >= filtered.length) return;
            if (gen !== this._bankRenderGen || seq !== this._renderSeq.bank || this.currentView !== 'bank' || this.currentFilteredBankCards !== filtered) return;
            const nextSlice = filtered.slice(prefetchedCount, prefetchedCount + BATCH_SIZE);
            if (nextSlice.length === 0) return;
            prefetchedCount += nextSlice.length;
            prefetchInFlight = true;
            const myToken = ++prefetchToken;

            let settled = false;
            let timeoutId = null;
            const enqueueResolved = () => {
              if (settled || myToken !== prefetchToken) return;
              settled = true;
              if (timeoutId !== null) {
                clearTimeout(timeoutId);
                if (this._bankPrefetchTimerId === timeoutId) this._bankPrefetchTimerId = null;
                timeoutId = null;
              }
              prefetchInFlight = false;
              if (gen !== this._bankRenderGen || seq !== this._renderSeq.bank || this.currentView !== 'bank' || this.currentFilteredBankCards !== filtered) {
                prefetchedCount = renderedCount + commitQueue.length;
                return;
              }
              commitQueue.push(...nextSlice);
              scheduleCommitSlices();
            };

            if (typeof this.prefetchBankCardsMath === 'function') {
              let prefetchPromise;
              try {
                prefetchPromise = Promise.resolve(this.prefetchBankCardsMath(nextSlice));
              } catch (_) {
                prefetchPromise = Promise.resolve(null);
              }
              prefetchPromise.catch(() => null);
              const timeoutPromise = new Promise((resolve) => {
                timeoutId = setTimeout(() => {
                  if (this._bankPrefetchTimerId === timeoutId) this._bankPrefetchTimerId = null;
                  timeoutId = null;
                  resolve(null);
                }, PREFETCH_TIMEOUT_MS);
                this._bankPrefetchTimerId = timeoutId;
              });
              Promise.race([prefetchPromise, timeoutPromise]).then(enqueueResolved, enqueueResolved);
            } else {
              enqueueResolved();
            }
          };

          const bindSentinelObserver = () => {
            if (!sentinel || !sentinel.isConnected || prefetchedCount >= filtered.length) return;
            if (this._bankScrollObserver) {
              this._bankScrollObserver.disconnect();
            }
            this._bankScrollObserver = new IntersectionObserver((entries) => {
              const entry = entries[0];
              if (!entry || !entry.isIntersecting) return;
              if (gen !== this._bankRenderGen || seq !== this._renderSeq.bank || this.currentView !== 'bank' || this.currentFilteredBankCards !== filtered) return;
              requestNextChunk();
            }, { root: null, rootMargin: '1400px 0px', threshold: 0 });
            this._bankScrollObserver.observe(sentinel);
            attachBankScrollFallback();
            if (this.currentView === 'bank') {
              checkSentinelNearAsync();
            }
          };

          this._resumeBankInfiniteScroll = () => {
            if (this.currentFilteredBankCards !== filtered || renderedCount >= filtered.length || !sentinel || !sentinel.isConnected) {
              this._resumeBankInfiniteScroll = null;
              return;
            }
            gen = this._bankRenderGen;
            if (prefetchInFlight) {
              prefetchToken++;
              prefetchInFlight = false;
              prefetchedCount = renderedCount + commitQueue.length;
            }
            if (commitQueue.length > 0) {
              scheduleCommitSlices();
            }
            if (!this._bankScrollObserver) {
              bindSentinelObserver();
            } else {
              checkSentinelNearAsync();
            }
          };

          bindSentinelObserver();
        } else {
          appendNextBankBatch(filtered.length - renderedCount, false);
          removeSentinel();
        }
      }

      this.observeUnrevealedItems(listContainer);
      if (typeof this.observeArriveGroups === 'function') {
        this.observeArriveGroups(listContainer);
      }
      if (gen === this._bankRenderGen && seq === this._renderSeq.bank) {
        this._bankLastRenderSig = finalRenderSig;
        this._bankLastListEl = listContainer;
        this._bankInitialBatchDone = true;
        if (this._viewRendered) this._viewRendered.bank = true;
        if (this._renderedViewRevision) this._renderedViewRevision.bank = startRev;
      }
    };

    if (renderedCount < initialTarget) {
      const pumpInitialChunks = () => {
        this._bankChunkRafId = null;
        if (gen !== this._bankRenderGen || seq !== this._renderSeq.bank || this.currentFilteredBankCards !== filtered) return;
        const remaining = initialTarget - renderedCount;
        if (remaining > 0) {
          const t0 = nowMs();
          let committed = 0;
          const maxChunk = Math.min(PROGRESSIVE_CHUNK, remaining);
          while (committed < maxChunk && renderedCount < initialTarget) {
            if (committed > 0 && (nowMs() - t0) >= FRAME_BUDGET_MS) break;
            const card = filtered[renderedCount];
            const startOffset = renderedCount;
            renderedCount += 1;
            appendCardSlice([card], false, startOffset);
            committed += 1;
          }
        }
        if (renderedCount < initialTarget) {
          if (typeof requestAnimationFrame === 'function') {
            this._bankChunkRafId = requestAnimationFrame(pumpInitialChunks);
          } else {
            pumpInitialChunks();
          }
        } else {
          finalizeInitialBatch();
        }
      };

      if (typeof requestAnimationFrame === 'function') {
        this._bankChunkRafId = requestAnimationFrame(pumpInitialChunks);
      } else {
        pumpInitialChunks();
      }
    } else {
      finalizeInitialBatch();
    }
  },

  renderQuestionBankCardItem(card, decksMap, isCardBookmarked, isCardFlagged) {
    return this._generateBankCardHtml(card, decksMap, isCardBookmarked, isCardFlagged);
  },

  _generateBankCardHtml(card, decksMap, isCardBookmarked, isCardFlagged) {
    const deckName = decksMap[card.deckId] || 'Bộ thẻ';
    const diff = this.normalizeDifficulty(card.difficulty);
    const diffLabel = diff === 'easy' ? 'Dễ' : diff === 'hard' ? 'Khó' : 'Vừa';
    const ansIdx = this.getCorrectOptionIndex(card);

    let cardTopic = card.topic || card.tag;
    if (typeof cardTopic === 'object' && cardTopic !== null) {
      cardTopic = cardTopic.name || cardTopic.title || cardTopic.topic || 'Chung';
    }
    const displayTopic = (typeof cardTopic === 'string' && cardTopic.trim()) ? cardTopic.trim() : 'Chung';
    const isBookmarked = isCardBookmarked(card);
    const isFlagged = isCardFlagged(card);

    const sourceBadge = card.source === 'lms'
      ? '<span class="source-badge source-badge-lms">Nguồn: LMS</span>'
      : card.source === 'ai'
      ? '<span class="source-badge source-badge-ai">Nguồn: AI</span>'
      : '<span class="source-badge source-badge-manual">Nguồn: Thủ công</span>';

    const reviewReasons = this.getCardReviewReasons(card);
    const isNeedsReview = reviewReasons.length > 0;
    const reviewTooltip = reviewReasons.join(' • ') || 'Cần kiểm tra lại';
    const reviewBadge = isNeedsReview
      ? `<span class="badge-review-flag" title="${this._escapeHtml(reviewTooltip)}"><svg class="mono-icon mono-icon--12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>Cần kiểm tra</span>`
      : '';

    const leechThreshold = (typeof SRS !== 'undefined' && Number.isFinite(SRS.LEECH_THRESHOLD)) ? SRS.LEECH_THRESHOLD : 6;
    const lapsesCount = Number.isFinite(card.srs?.lapses) ? card.srs.lapses : 0;
    const isLeech = Boolean(card.srs?.isLeech) || lapsesCount >= leechThreshold;
    const isSuspended = Boolean(card.srs?.suspended);
    const leechBadge = isLeech
      ? `<span class="badge-leech" title="Thẻ hay quên (${lapsesCount || leechThreshold} lần quên)">Hay quên ×${lapsesCount || leechThreshold}</span>`
      : '';
    const suspendedBadge = isSuspended
      ? '<span class="badge-suspended" title="Thẻ đang tạm ẩn khỏi lịch ôn tập">Tạm ẩn</span>'
      : '';

    let srsCountdown = '';
    if (card.srs?.dueDate) {
      const diffMs = card.srs.dueDate - Date.now();
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      if (diffDays <= 0) {
        srsCountdown = '<span class="bank-srs-due">Cần ôn hôm nay</span>';
      } else {
        srsCountdown = `<span class="bank-srs-future">Còn ${diffDays} ngày nữa cần ôn</span>`;
      }
    }

    const rawDeckId = card.deckId ? String(card.deckId) : '';
    const isActiveDeck = Boolean(rawDeckId && this.bankFilters?.deckId === rawDeckId);
    const escapedDeckName = this._escapeHtml(deckName);
    const escapedDeckIdAttr = this._escapeHtml(rawDeckId);
    const deckBadgeIcon = '<svg class="mono-icon mono-icon--13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>';
    const deckBadgeHtml = rawDeckId
      ? `<button type="button" class="bank-deck-badge${isActiveDeck ? ' is-active' : ''}" data-action="select-bank-deck" data-deck-id="${escapedDeckIdAttr}" title="Lọc nhanh theo bộ thẻ: ${escapedDeckName}" aria-label="Lọc nhanh theo bộ thẻ ${escapedDeckName}" aria-pressed="${isActiveDeck ? 'true' : 'false'}">${deckBadgeIcon}<span>${escapedDeckName}</span></button>`
      : `<span class="bank-deck-badge is-static">${deckBadgeIcon}<span>${escapedDeckName}</span></span>`;

    const safeCardIdAttr = this._escapeHtml(card.id);
    const cardType = typeof this.getCardType === 'function' ? this.getCardType(card) : (card.type || 'multiple_choice');
    const typeBadge = typeof this.getCardTypeBadgeHtml === 'function'
      ? this.getCardTypeBadgeHtml(card)
      : (card.type === 'numeric' ? '<span class="topic-badge topic-badge--numeric">Điền số</span>' : '');
    const questionHtml = (cardType === 'cloze' && typeof this.formatClozeQuestion === 'function')
      ? this.formatClozeQuestion(card.question, { mode: 'bank' })
      : this.formatRichText(card.question);

    let answerSectionHtml = '';
    if (cardType === 'numeric') {
      answerSectionHtml = `
        <div class="bank-numeric-answer">
          <b>Đáp án số chính xác:</b> ${this._escapeHtml(card.correct_answer !== null && card.correct_answer !== undefined ? String(card.correct_answer) : '')}
        </div>
      `;
    } else if (cardType === 'short_text') {
      const synonyms = String(card.correct_answer ?? '')
        .split('|')
        .map(s => s.trim())
        .filter(Boolean);
      const pillsHtml = synonyms.length > 0
        ? synonyms.map(ans => `<span class="bank-answer-pill">${this.formatRichText(ans)}</span>`).join('')
        : '<span class="bank-answer-pill">—</span>';
      answerSectionHtml = `
        <div class="bank-short-text-answer">
          <b class="bank-answer-label">Đáp án chấp nhận:</b>
          <div class="bank-answer-pills">${pillsHtml}</div>
        </div>
      `;
    } else if (cardType === 'cloze') {
      const blanks = typeof this._getClozeExpectedBlanks === 'function'
        ? this._getClozeExpectedBlanks(card)
        : [];
      const pillsHtml = blanks.map((b, bIdx) => {
        const displayB = b.includes('|') ? b.split('|').map(s => s.trim()).filter(Boolean).join(' / ') : b;
        return `<span class="bank-answer-pill"><span class="bank-cloze-idx">c${bIdx + 1}:</span> ${this.formatRichText(displayB)}</span>`;
      }).join('');
      answerSectionHtml = blanks.length > 0 ? `
        <div class="bank-cloze-summary">
          <b class="bank-answer-label">Đáp án chỗ trống:</b>
          <div class="bank-answer-pills">${pillsHtml}</div>
        </div>
      ` : '';
    } else {
      const isMulti = cardType === 'multi_select';
      const correctSet = new Set(
        typeof this.getCorrectOptionIndices === 'function'
          ? this.getCorrectOptionIndices(card)
          : [ansIdx]
      );
      const hasWideOpt = (card.options || []).some(opt => this.isWideMatrixOrTableOption(opt));
      answerSectionHtml = `
        <div class="bank-card-options-grid${hasWideOpt ? ' layout-single-column quiz-options--single-col' : ''}" data-has-wide-option="${hasWideOpt ? '1' : '0'}">
          ${(card.options || []).map((opt, i) => {
            const rawText = this.getCardRawOptionAt(card, i);
            const { letter, cleanText } = this.cleanOptionText(rawText, i);
            const rawOpt = card.rawOptions && card.rawOptions[i];
            const optImg = (rawOpt && rawOpt.image) || (typeof opt === 'object' && opt !== null ? opt.image : null) || null;
            const isCorrect = correctSet.has(i);
            const multiCls = isMulti ? ' bank-option-cell--multi' : '';
            return `
            <div class="bank-option-cell bank-option-cell--card${multiCls} ${isCorrect ? 'correct is-correct' : ''}">
              ${isMulti ? `<span class="quiz-option-checkbox" aria-hidden="true"></span>` : ''}
              <span class="quiz-option-letter select-none">${letter}.</span>
              <div class="quiz-option-text bank-option-text bank-option-text--card">
                ${cleanText ? this.formatRichText(cleanText) : ''}
                ${optImg ? this.renderCardImageHtml(optImg, 'Hình đáp án ' + letter, true) : ''}
              </div>
              ${isCorrect ? '<span class="opt-status-icon" aria-hidden="true">✓</span>' : ''}
            </div>
          `;
          }).join('')}
        </div>
      `;
    }

    return `
      <div class="bank-card-item${isNeedsReview ? ' is-needs-review' : ''}${isSuspended ? ' is-suspended' : ''}" id="bank-item-${safeCardIdAttr}">
        <div class="bank-card-header">
          <div class="bank-card-badges-row">
            ${sourceBadge}
            ${typeBadge}
            ${reviewBadge}
            ${leechBadge}
            ${suspendedBadge}
            <span class="topic-badge"><svg class="mono-icon mono-icon--13-gap" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>${this._escapeHtml(displayTopic)}</span>
            <span class="difficulty-badge difficulty-${diff}">● ${diffLabel}</span>
            ${deckBadgeHtml}
            <span class="bank-srs-countdown">${srsCountdown}</span>
          </div>
          <div class="bank-card-actions-row">
            <button type="button" class="btn-card-action ${isBookmarked ? 'active-bookmark' : ''}" title="${isBookmarked ? 'Bỏ lưu câu hỏi' : 'Lưu câu hỏi'}" aria-label="${isBookmarked ? 'Bỏ lưu câu hỏi' : 'Lưu câu hỏi'}" data-action="toggle-bank-card-bookmark" data-card-id="${safeCardIdAttr}">
              ${isBookmarked ? this.getMonoSvg('star', 'mono-icon') : '<svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>'}
            </button>
            <button type="button" class="btn-card-action ${isFlagged ? 'active-flag' : ''}" title="${isFlagged ? 'Bỏ cờ diễn đạt chưa rõ' : 'Gắn cờ diễn đạt chưa rõ'}" aria-label="${isFlagged ? 'Bỏ cờ diễn đạt chưa rõ' : 'Gắn cờ diễn đạt chưa rõ'}" data-action="toggle-bank-card-flag" data-card-id="${safeCardIdAttr}">
              ${this.getMonoSvg('flag', 'mono-icon')}
            </button>
            <button type="button" class="btn-card-action btn-card-suspend${isSuspended ? ' active-suspend' : ''}" title="${isSuspended ? 'Hiện lại thẻ trong lịch ôn' : 'Tạm ẩn thẻ khỏi lịch ôn'}" aria-label="${isSuspended ? 'Hiện lại thẻ' : 'Tạm ẩn thẻ'}" aria-pressed="${isSuspended ? 'true' : 'false'}" data-action="toggle-bank-card-suspend" data-card-id="${safeCardIdAttr}">
              <span class="btn-suspend-label">${isSuspended ? 'Hiện lại' : 'Tạm ẩn'}</span>
            </button>
            <button type="button" class="btn-card-action" title="Sửa nhanh nội dung" aria-label="Sửa nhanh nội dung câu hỏi" data-action="open-edit-card" data-card-id="${safeCardIdAttr}">
              ${this.getMonoSvg('edit', 'mono-icon')}
            </button>
            <button type="button" class="btn-card-action btn-card-action-danger" title="Xóa câu hỏi" aria-label="Xóa câu hỏi này" data-action="confirm-delete-card" data-card-id="${safeCardIdAttr}">
              ${this.getMonoSvg('trash', 'mono-icon')}
            </button>
          </div>
        </div>

        <div class="bank-question-text bank-question-text--card">
          ${questionHtml}
        </div>
        ${this.renderCardImagesHtml(card, 'Hình câu hỏi', true)}${this.renderMissingImageBadgeHtml(card)}

        ${answerSectionHtml}

        ${card.explanation ? `
          <div class="bank-explanation-box">
            <svg class="mono-icon mono-icon--14-gap" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="9" y1="18" x2="15" y2="18"></line><line x1="10" y1="22" x2="14" y2="22"></line><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"></path></svg><b>Giải thích:</b> ${this.formatRichText(card.explanation)}
          </div>
        ` : ''}
      </div>
    `;
  },

  toggleBankSubjectDropdown(e) {
    this._toggleCyberDropdownById('bank-subject-dropdown-wrap', e);
  },

  onBankSubjectChange(event) {
    const val = event?.target?.value ?? document.getElementById('bank-subject-filter')?.value ?? '__all__';
    return this.selectBankSubject(val);
  },

  selectBankSubject(subjectId) {
    this.currentBankSubjectId = subjectId;
    if (subjectId !== '__all__') {
      this.setLastUsedSubject(subjectId);
    }
    this.bankFilters.deckId = '';
    this.bankFilters.topic = '';
    const deckSelect = document.getElementById('bank-deck-filter');
    if (deckSelect) deckSelect.value = '';
    const topicSelect = document.getElementById('bank-topic-filter');
    if (topicSelect) topicSelect.value = '';
    this.closeAllCyberDropdowns();
    return this.renderQuestionBank();
  },

  toggleBankDeckDropdown(e) {
    this._toggleCyberDropdownById('bank-deck-dropdown-wrap', e);
  },

  selectBankDeck(deckId) {
    this.bankFilters.deckId = deckId || '';
    const deckSelect = document.getElementById('bank-deck-filter');
    if (deckSelect) deckSelect.value = this.bankFilters.deckId;
    this.closeAllCyberDropdowns();
    return this.renderQuestionBank();
  },

  toggleBankTopicDropdown(e) {
    this._toggleCyberDropdownById('bank-topic-dropdown-wrap', e);
  },

  toggleBankDiffDropdown(e) {
    this._toggleCyberDropdownById('bank-diff-dropdown-wrap', e);
  },

  closeAllCyberDropdowns() {
    document.querySelectorAll('.cyber-dropdown.open').forEach(el => {
      el.classList.remove('open', 'dropup', 'align-right');
      const trigger = el.querySelector('.cyber-dropdown-trigger');
      if (trigger) trigger.setAttribute('aria-expanded', 'false');
    });
    document.querySelectorAll('.has-open-dropdown').forEach(parent => {
      parent.classList.remove('has-open-dropdown');
    });
  },

  _openCyberDropdown(wrap) {
    if (!wrap) return;
    this.closeAllCyberDropdowns();
    wrap.classList.remove('align-right');
    const trigger = wrap.querySelector('.cyber-dropdown-trigger');
    if (trigger) {
      trigger.setAttribute('aria-expanded', 'true');
      const rect = trigger.getBoundingClientRect();
      if (window.innerHeight - rect.bottom < 240 && rect.top > 240) {
        wrap.classList.add('dropup');
      } else {
        wrap.classList.remove('dropup');
      }
      const menu = wrap.querySelector('.cyber-dropdown-menu');
      let minMenuW = 230;
      if (menu && typeof getComputedStyle === 'function') {
        try {
          minMenuW = parseFloat(getComputedStyle(menu).minWidth) || 230;
        } catch (_) {}
      }
      const estimatedMenuWidth = Math.max(rect.width || 0, minMenuW);
      if (rect.left + estimatedMenuWidth > window.innerWidth - 12 && rect.right >= estimatedMenuWidth) {
        wrap.classList.add('align-right');
      } else {
        wrap.classList.remove('align-right');
      }
    }
    wrap.classList.add('open');

    const parentsToElevate = [
      wrap.closest('.form-group'),
      wrap.closest('.lms-config-grid'),
      wrap.closest('#new-deck-fields'),
      wrap.closest('#lms-new-deck-fields'),
      wrap.closest('.bank-filter-bar'),
      wrap.closest('.lms-meta-row'),
      wrap.closest('.lms-card-actions'),
      wrap.closest('.lms-preview-card'),
      wrap.closest('.quiz-card'),
      wrap.closest('.lms-config-card'),
      wrap.closest('.modal-body'),
      wrap.closest('.modal-box'),
      wrap.closest('.settings-card')
    ];
    parentsToElevate.forEach(p => {
      if (p) p.classList.add('has-open-dropdown');
    });
  },

  _toggleCyberDropdownById(wrapId, e) {
    if (e) e.stopPropagation();
    const wrap = typeof wrapId === 'string' ? document.getElementById(wrapId) : wrapId;
    if (!wrap) return;
    const wasOpen = wrap.classList.contains('open');
    this.closeAllCyberDropdowns();
    if (!wasOpen) {
      this._openCyberDropdown(wrap);
    }
  },

  toggleBankSourceDropdown(e) {
    this._toggleCyberDropdownById('bank-source-dropdown-wrap', e);
  },

  selectBankSource(src) {
    this.bankFilters.source = src || '';
    const srcSelect = document.getElementById('bank-source-filter');
    if (srcSelect) srcSelect.value = this.bankFilters.source;
    const label = document.getElementById('bank-source-dropdown-label');
    const srcMap = {
      '': 'Tất cả nguồn',
      'lms': 'Nguồn: LMS',
      'ai': 'Nguồn: AI',
      'manual': 'Nguồn: Thủ công'
    };
    if (label) label.textContent = srcMap[src] || 'Tất cả nguồn';
    const menu = document.getElementById('bank-source-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', (item.dataset.source ?? '') === (src || ''));
      });
    }
    this.closeAllCyberDropdowns();
    this.renderQuestionBank();
  },

  selectBankTopic(topicName) {
    this.bankFilters.topic = topicName || '';
    const topicSelect = document.getElementById('bank-topic-filter');
    if (topicSelect) topicSelect.value = this.bankFilters.topic;
    this.closeAllCyberDropdowns();
    this.renderQuestionBank();
  },

  selectBankDifficulty(diff) {
    this.bankFilters.difficulty = diff || '';
    const diffSelect = document.getElementById('bank-difficulty-filter');
    if (diffSelect) diffSelect.value = this.bankFilters.difficulty;
    this.closeAllCyberDropdowns();
    this.renderQuestionBank();
  },

  _getCardSearchBlob(card) {
    if (!card) return '';
    if (typeof card._searchBlob === 'string') return card._searchBlob;
    const parts = [
      card.question || '',
      card.correct_answer !== undefined && card.correct_answer !== null ? String(card.correct_answer) : '',
      card.explanation || '',
      (card.options || []).map(o => typeof o === 'object' ? (o?.text || '') : (o || '')).join(' '),
      typeof card.topic === 'string' ? card.topic : (card.tag || '')
    ];
    const blob = parts.join(' ').toLowerCase();
    try {
      Object.defineProperty(card, '_searchBlob', {
        value: blob,
        writable: true,
        enumerable: false,
        configurable: true
      });
    } catch (_) {
      card._searchBlob = blob;
    }
    return blob;
  },

  onBankFilterChange(immediate = false) {
    if (this._bankFilterDebounceTimer) {
      clearTimeout(this._bankFilterDebounceTimer);
      this._bankFilterDebounceTimer = null;
    }

    const applyFilter = () => {
      const searchInput = document.getElementById('bank-search-input');
      const deckSelect = document.getElementById('bank-deck-filter');
      const topicSelect = document.getElementById('bank-topic-filter');
      const diffSelect = document.getElementById('bank-difficulty-filter');
      const sourceSelect = document.getElementById('bank-source-filter');

      const prevDeckId = this.bankFilters.deckId || '';
      const prevTopic = this.bankFilters.topic || '';
      const prevDiff = this.bankFilters.difficulty || '';
      const prevSource = this.bankFilters.source || '';

      this.bankFilters.search = searchInput?.value || '';
      if (deckSelect) this.bankFilters.deckId = deckSelect.value || '';
      this.bankFilters.topic = topicSelect?.value || '';
      this.bankFilters.difficulty = diffSelect?.value || '';
      this.bankFilters.source = sourceSelect?.value || '';

      const searchOnly = (
        (this.bankFilters.deckId || '') === prevDeckId &&
        (this.bankFilters.topic || '') === prevTopic &&
        (this.bankFilters.difficulty || '') === prevDiff &&
        (this.bankFilters.source || '') === prevSource
      );
      this.renderQuestionBank({ searchOnly });
    };

    if (immediate) {
      applyFilter();
    } else {
      this._bankFilterDebounceTimer = setTimeout(applyFilter, 90);
    }
  },

  resetBankFilters() {
    this.currentBankSubjectId = '__all__';
    this.bankFilters = {
      search: '',
      deckId: '',
      topic: '',
      difficulty: '',
      source: '',
      bookmarkOnly: false,
      flagOnly: false,
      reviewOnly: false,
      leechOnly: false,
      suspendedOnly: false,
      cramPreset: false
    };
    const searchInput = document.getElementById('bank-search-input');
    if (searchInput) searchInput.value = '';
    const deckSelect = document.getElementById('bank-deck-filter');
    if (deckSelect) deckSelect.value = '';
    const topicSelect = document.getElementById('bank-topic-filter');
    if (topicSelect) topicSelect.value = '';
    const diffSelect = document.getElementById('bank-difficulty-filter');
    if (diffSelect) diffSelect.value = '';
    const sourceSelect = document.getElementById('bank-source-filter');
    if (sourceSelect) sourceSelect.value = '';
    ['bank-filter-bookmark', 'bank-filter-flag', 'bank-filter-review', 'bank-filter-leech', 'bank-filter-suspended', 'bank-filter-cram-preset'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) {
        btn.classList.remove('btn-primary', 'active');
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-pressed', 'false');
        }
      }
    });
    return this.renderQuestionBank();
  },

  isCardInCramPreset(card) {
    if (!card || typeof card !== 'object') return false;
    const isWrong = (card.stats?.incorrectCount || 0) > 0 ||
      ((card.srs?.repetition === 0) && (card.stats?.reviewsCount || 0) > 0);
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
    const isLearning = card.srs?.state === 'learning';
    return isWrong || isBookmarked || isFlagged || isLearning;
  },

  filterCrossDeckCramPresetCards(cards = [], decks = [], subjectId = '__all__') {
    const list = Array.isArray(cards) ? cards : [];
    const targetSubj = (!subjectId || subjectId === '__all__' || subjectId === 'all') ? null : subjectId;
    const scoped = targetSubj
      ? this._filterCardsBySubject(list, decks || [], targetSubj)
      : list;
    return scoped.filter(c => this.isCardInCramPreset(c));
  },

  toggleBankFilter(type) {
    if (type === 'cram-preset') {
      const next = !this.bankFilters.cramPreset;
      this.bankFilters.cramPreset = next;
      if (next) {
        this.bankFilters.deckId = '';
        this.bankFilters.bookmarkOnly = false;
        this.bankFilters.flagOnly = false;
        this.bankFilters.reviewOnly = false;
        this.bankFilters.leechOnly = false;
        this.bankFilters.suspendedOnly = false;
        const deckSelect = document.getElementById('bank-deck-filter');
        if (deckSelect) deckSelect.value = '';
        ['bank-filter-bookmark', 'bank-filter-flag', 'bank-filter-review', 'bank-filter-leech', 'bank-filter-suspended'].forEach(id => {
          const b = document.getElementById(id);
          if (b) {
            b.classList.remove('btn-primary', 'active');
            if (typeof b.setAttribute === 'function') {
              b.setAttribute('aria-pressed', 'false');
            }
          }
        });
      }
      const cpBtn = document.getElementById('bank-filter-cram-preset');
      if (cpBtn) {
        cpBtn.classList.toggle('active', next);
        cpBtn.classList.remove('btn-primary');
        if (typeof cpBtn.setAttribute === 'function') {
          cpBtn.setAttribute('aria-pressed', next ? 'true' : 'false');
        }
      }
      return this.renderQuestionBank();
    }

    this.bankFilters.cramPreset = false;
    const cpBtn = document.getElementById('bank-filter-cram-preset');
    if (cpBtn) {
      cpBtn.classList.remove('active', 'btn-primary');
      if (typeof cpBtn.setAttribute === 'function') cpBtn.setAttribute('aria-pressed', 'false');
    }

    if (type === 'bookmark') {
      this.bankFilters.bookmarkOnly = !this.bankFilters.bookmarkOnly;
      const btn = document.getElementById('bank-filter-bookmark');
      if (btn) {
        btn.classList.toggle('active', this.bankFilters.bookmarkOnly);
        btn.classList.remove('btn-primary');
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-pressed', String(this.bankFilters.bookmarkOnly));
        }
      }
    } else if (type === 'flag') {
      this.bankFilters.flagOnly = !this.bankFilters.flagOnly;
      const btn = document.getElementById('bank-filter-flag');
      if (btn) {
        btn.classList.toggle('active', this.bankFilters.flagOnly);
        btn.classList.remove('btn-primary');
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-pressed', String(this.bankFilters.flagOnly));
        }
      }
    } else if (type === 'review') {
      this.bankFilters.reviewOnly = !this.bankFilters.reviewOnly;
      const btn = document.getElementById('bank-filter-review');
      if (btn) {
        btn.classList.toggle('active', this.bankFilters.reviewOnly);
        btn.classList.remove('btn-primary');
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-pressed', this.bankFilters.reviewOnly ? 'true' : 'false');
        }
      }
    } else if (type === 'leech') {
      this.bankFilters.leechOnly = !this.bankFilters.leechOnly;
      const btn = document.getElementById('bank-filter-leech');
      if (btn) {
        btn.classList.toggle('active', this.bankFilters.leechOnly);
        btn.classList.remove('btn-primary');
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-pressed', this.bankFilters.leechOnly ? 'true' : 'false');
        }
      }
    } else if (type === 'suspended') {
      this.bankFilters.suspendedOnly = !this.bankFilters.suspendedOnly;
      const btn = document.getElementById('bank-filter-suspended');
      if (btn) {
        btn.classList.toggle('active', this.bankFilters.suspendedOnly);
        btn.classList.remove('btn-primary');
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-pressed', this.bankFilters.suspendedOnly ? 'true' : 'false');
        }
      }
    }
    return this.renderQuestionBank();
  },

  openBankNeedsReview(subjectId = null) {
    if (subjectId) {
      this.currentBankSubjectId = subjectId;
    }
    this.bankFilters = {
      search: '',
      deckId: '',
      topic: '',
      difficulty: '',
      source: '',
      bookmarkOnly: false,
      flagOnly: false,
      reviewOnly: true,
      leechOnly: false,
      suspendedOnly: false,
      cramPreset: false
    };
    const searchInput = document.getElementById('bank-search-input');
    if (searchInput) searchInput.value = '';
    const deckSelect = document.getElementById('bank-deck-filter');
    if (deckSelect) deckSelect.value = '';
    const topicSelect = document.getElementById('bank-topic-filter');
    if (topicSelect) topicSelect.value = '';
    const diffSelect = document.getElementById('bank-difficulty-filter');
    if (diffSelect) diffSelect.value = '';
    const sourceSelect = document.getElementById('bank-source-filter');
    if (sourceSelect) sourceSelect.value = '';
    ['bank-filter-bookmark', 'bank-filter-flag', 'bank-filter-leech', 'bank-filter-suspended', 'bank-filter-cram-preset'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) {
        btn.classList.remove('btn-primary', 'active');
        if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-pressed', 'false');
      }
    });
    const reviewBtn = document.getElementById('bank-filter-review');
    if (reviewBtn) {
      reviewBtn.classList.remove('btn-primary');
      reviewBtn.classList.add('active');
      if (typeof reviewBtn.setAttribute === 'function') {
        reviewBtn.setAttribute('aria-pressed', 'true');
      }
    }
    if (this._viewRendered) {
      this._viewRendered.bank = false;
    }
    if (this.currentView === 'bank') {
      this.renderQuestionBank();
    } else {
      this.navigateTo('bank');
    }
  },

  async toggleBankCardBookmark(cardId) {
    const updated = await db.toggleBookmark(cardId);
    const nextState = Boolean(updated?.isBookmarked ?? updated?.bookmarked ?? false);
    this.showToast(nextState ? 'Đã lưu câu hỏi' : 'Đã bỏ lưu câu hỏi', 'info');

    const cardEl = document.getElementById(`bank-item-${cardId}`);
    if (cardEl) {
      const btn = cardEl.querySelector('.btn-card-action:first-child');
      if (btn) {
        btn.classList.toggle('active-bookmark', nextState);
        btn.innerHTML = nextState ? this.getMonoSvg('star', 'mono-icon') : '<svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>';
        btn.title = nextState ? 'Bỏ lưu câu hỏi' : 'Lưu câu hỏi';
      }
      if (this.bankFilters.bookmarkOnly && !nextState) {
        cardEl.remove();
      }
    }
    const bCountEl = document.getElementById('bank-count-bookmark');
    if (bCountEl) {
      const curCount = parseInt(bCountEl.textContent, 10) || 0;
      bCountEl.textContent = Math.max(0, curCount + (nextState ? 1 : -1));
    }
    this._bankLastRenderSig = null;
  },

  async toggleBankCardFlag(cardId) {
    const updated = await db.toggleFlag(cardId);
    const nextState = Boolean(updated?.isFlagged ?? updated?.flagged ?? false);
    this.showToast(nextState ? 'Đã gắn cờ "Diễn đạt chưa rõ"' : 'Đã bỏ gắn cờ', 'info');

    const cardEl = document.getElementById(`bank-item-${cardId}`);
    if (cardEl) {
      const btn = cardEl.querySelector('.btn-card-action:nth-child(2)');
      if (btn) {
        btn.classList.toggle('active-flag', nextState);
        btn.innerHTML = this.getMonoSvg('flag', 'mono-icon');
        btn.title = nextState ? 'Bỏ cờ diễn đạt chưa rõ' : 'Gắn cờ diễn đạt chưa rõ';
      }
      if (this.bankFilters.flagOnly && !nextState) {
        cardEl.remove();
      }
    }
    const fCountEl = document.getElementById('bank-count-flag');
    if (fCountEl) {
      const curCount = parseInt(fCountEl.textContent, 10) || 0;
      fCountEl.textContent = Math.max(0, curCount + (nextState ? 1 : -1));
    }
    this._bankLastRenderSig = null;
  },

  async toggleBankCardSuspend(cardId) {
    const nextSuspended = await db.toggleSuspend(cardId);
    this.showToast?.(
      nextSuspended ? 'Đã tạm ẩn thẻ khỏi lịch ôn' : 'Đã hiện lại thẻ trong lịch ôn',
      'info'
    );
    const cardEl = typeof document !== 'undefined' ? document.getElementById(`bank-item-${cardId}`) : null;
    if (cardEl) {
      cardEl.classList?.toggle('is-suspended', nextSuspended);
      const btn = cardEl.querySelector?.('.btn-card-suspend');
      if (btn) {
        btn.classList?.toggle('active-suspend', nextSuspended);
        btn.title = nextSuspended ? 'Hiện lại thẻ trong lịch ôn' : 'Tạm ẩn thẻ khỏi lịch ôn';
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-label', nextSuspended ? 'Hiện lại thẻ' : 'Tạm ẩn thẻ');
          btn.setAttribute('aria-pressed', nextSuspended ? 'true' : 'false');
        }
        const lbl = btn.querySelector?.('.btn-suspend-label');
        if (lbl) lbl.textContent = nextSuspended ? 'Hiện lại' : 'Tạm ẩn';
      }
      const badgeHost = cardEl.querySelector?.('.bank-card-header > div');
      const existingBadge = cardEl.querySelector?.('.badge-suspended');
      if (nextSuspended && badgeHost && !existingBadge && typeof document.createElement === 'function') {
        const badge = document.createElement('span');
        badge.className = 'badge-suspended';
        badge.title = 'Thẻ đang tạm ẩn khỏi lịch ôn tập';
        badge.textContent = 'Tạm ẩn';
        badgeHost.appendChild(badge);
      } else if (!nextSuspended && existingBadge) {
        existingBadge.remove();
      }
      if (this.bankFilters?.suspendedOnly && !nextSuspended) {
        cardEl.remove();
      }
    }
    const suspCountEl = typeof document !== 'undefined' ? document.getElementById('bank-suspended-count') : null;
    if (suspCountEl) {
      const curCount = parseInt(suspCountEl.textContent, 10) || 0;
      suspCountEl.textContent = Math.max(0, curCount + (nextSuspended ? 1 : -1));
    }
    if (Array.isArray(this.currentFilteredBankCards)) {
      if (this.bankFilters?.suspendedOnly && !nextSuspended) {
        this.currentFilteredBankCards = this.currentFilteredBankCards.filter((c) => c && c.id !== cardId);
      } else {
        const target = this.currentFilteredBankCards.find((c) => c && c.id === cardId);
        if (target) target.srs = { ...(target.srs || {}), suspended: nextSuspended, ...(nextSuspended ? {} : { buriedUntil: 0 }) };
      }
    }
    this._bankLastRenderSig = null;
    this.markDbDirty?.();
    return nextSuspended;
  },

  async exportFilteredBankForAI() {
    const cards = Array.isArray(this.currentFilteredBankCards) ? this.currentFilteredBankCards : [];
    if (cards.length === 0) {
      this.showToast?.('Không có câu hỏi nào khớp bộ lọc hiện tại để Export AI.', 'warning');
      return { copied: false, count: 0, text: '' };
    }

    const parts = [];
    const subjLabel = typeof document !== 'undefined'
      ? document.getElementById('bank-subject-dropdown-label')?.textContent?.trim()
      : '';
    if (subjLabel && subjLabel !== 'Tất cả môn' && subjLabel !== 'Chọn Môn Học' && subjLabel !== 'Chọn môn học...') {
      parts.push(subjLabel);
    }
    const f = this.bankFilters || {};
    if (f.deckId && typeof document !== 'undefined') {
      const deckLabel = document.getElementById('bank-deck-dropdown-label')?.textContent?.trim();
      if (deckLabel && deckLabel !== 'Mọi bộ thẻ') parts.push(deckLabel);
    }
    if (f.topic) parts.push(`Chương: ${f.topic}`);
    if (f.difficulty) parts.push(`Độ khó: ${f.difficulty}`);
    if (f.source) {
      const srcLabelMap = { leech: 'Hay quên (Leech)', suspended: 'Đang tạm ẩn' };
      parts.push(srcLabelMap[f.source] || `Nguồn: ${f.source.toUpperCase()}`);
    }
    if (f.bookmarkOnly) parts.push('Bookmark');
    if (f.flagOnly) parts.push('Gắn cờ');
    if (f.reviewOnly) parts.push('Cần ôn');
    if (f.cramPreset) parts.push('Ôn gấp');
    if (f.search && f.search.trim()) parts.push(`"${f.search.trim()}"`);

    const title = parts.length > 0 ? `Ngân hàng câu hỏi (${parts.join(' • ')})` : 'Ngân hàng câu hỏi';
    const text = typeof this.formatCardsForAIReview === 'function'
      ? this.formatCardsForAIReview(cards, { title, mode: 'bank-filter' })
      : '';
    if (!text) {
      this.showToast?.('Không có câu hỏi hợp lệ để Export AI.', 'warning');
      return { copied: false, count: 0, text: '' };
    }

    const copied = typeof this.copyTextToClipboard === 'function'
      ? await this.copyTextToClipboard(text)
      : false;
    if (copied) {
      this.showToast?.(`Đã copy ${cards.length} câu hỏi để dán cho AI`, 'success');
    } else {
      this.showToast?.('Không thể sao chép tự động vào clipboard.', 'warning');
    }
    return { copied, count: cards.length, text };
  },

  async copyFlaggedAIPrompt() {
    const allCards = await db.getAllCards();
    const flagged = allCards.filter(c => c.flagged);

    if (flagged.length === 0) {
      this.showToast('Bạn chưa gắn cờ câu hỏi nào là "Diễn đạt chưa rõ"!', 'info');
      return;
    }

    const promptText = AIParser.generateFlaggedRewritePrompt(flagged);

    navigator.clipboard.writeText(promptText).then(() => {
      this.showToast(`Đã sao chép Prompt AI viết lại chuẩn hóa cho ${flagged.length} câu hỏi gắn cờ!`, 'success');
    }).catch(err => {
      this.showToast('Không thể sao chép: ' + err.message, 'error');
    });
  },

  async confirmDeleteCard(cardId, { fromModal = false } = {}) {
    if (!cardId) return false;
    const card = await db.getCard(cardId);
    if (!card) {
      this.showToast('Không tìm thấy câu hỏi cần xóa.', 'warning');
      return false;
    }

    const rawText = String(card.question || '').replace(/\s+/g, ' ').trim();
    const snippet = rawText.length > 90 ? `${rawText.slice(0, 87)}...` : (rawText || 'câu hỏi này');
    const confirmed = await this.openConfirmDialog({
      title: 'Xác nhận xóa câu hỏi',
      message: `Bạn có chắc chắn muốn xóa câu hỏi "${snippet}"? Hành động này không thể hoàn tác.`,
      confirmText: 'Xóa câu hỏi',
      cancelText: 'Hủy',
      danger: true
    });
    if (!confirmed) return false;

    await this.executeDeleteCard(cardId, { closeEditModal: fromModal });
    return true;
  },

  async executeDeleteCard(cardId, { closeEditModal = false } = {}) {
    const res = await db.deleteCard(cardId);

    const editModal = typeof document !== 'undefined' ? document.getElementById('modal-edit-card') : null;
    const editIdVal = typeof document !== 'undefined' ? document.getElementById('edit-card-id')?.value : '';
    if (closeEditModal || (editModal && editModal.classList?.contains('show') && editIdVal === cardId)) {
      if (this._stagedEditMediaIds instanceof Set) {
        this._stagedEditMediaIds.clear();
      }
      if (editModal) this._closeModal(editModal);
    }

    if (this.activeSession && Array.isArray(this.activeSession.cards)) {
      const removedIdx = this.activeSession.cards.findIndex(c => c.id === cardId);
      if (removedIdx !== -1) {
        this.activeSession.cards.splice(removedIdx, 1);

        const nextUserAnswers = {};
        if (this.activeSession.userAnswers) {
          Object.keys(this.activeSession.userAnswers).forEach((k) => {
            const idxNum = parseInt(k, 10);
            if (Number.isNaN(idxNum) || idxNum === removedIdx) return;
            nextUserAnswers[idxNum > removedIdx ? idxNum - 1 : idxNum] = this.activeSession.userAnswers[k];
          });
          this.activeSession.userAnswers = nextUserAnswers;
        }

        if (this.activeSession.cardShuffledOptions) {
          const nextShuffled = {};
          Object.keys(this.activeSession.cardShuffledOptions).forEach((k) => {
            const idxNum = parseInt(k, 10);
            if (Number.isNaN(idxNum) || idxNum === removedIdx) return;
            nextShuffled[idxNum > removedIdx ? idxNum - 1 : idxNum] = this.activeSession.cardShuffledOptions[k];
          });
          this.activeSession.cardShuffledOptions = nextShuffled;
        }

        if (this.activeSession.cards.length === 0) {
          this.activeSession = null;
          if (this.currentView === 'study' && typeof this.navigateTo === 'function') {
            this.navigateTo('decks');
          }
        } else {
          if ((this.activeSession.currentIndex || 0) >= this.activeSession.cards.length) {
            this.activeSession.currentIndex = this.activeSession.cards.length - 1;
          } else if (removedIdx < (this.activeSession.currentIndex || 0)) {
            this.activeSession.currentIndex = Math.max(0, this.activeSession.currentIndex - 1);
          }
          if (this.currentView === 'study' && typeof this.renderActiveStudyCard === 'function') {
            this.renderActiveStudyCard();
          }
        }
      }
    }

    if (typeof this.markDbDirty === 'function') this.markDbDirty();
    this._bankLastRenderSig = null;

    await this.updateGlobalStats();
    if (this.currentView === 'bank') {
      await this.renderQuestionBank();
    } else if (this.currentView === 'decks') {
      await this.renderDecks();
    } else if (this.currentView === 'dashboard') {
      await this.renderDashboard();
    }

    this.showToast('Đã xóa câu hỏi thành công.', 'info');
    return res;
  },

  startSessionFromBank({ cramMode = false } = {}) {
    const cards = this.currentFilteredBankCards;
    if (!cards || cards.length === 0) {
      this.showToast('Không có câu hỏi nào trong danh sách lọc để luyện tập!', 'warning');
      return;
    }

    const useCram = Boolean(cramMode || this.cramModeEnabled);
    const isPreset = Boolean(this.bankFilters?.cramPreset);
    const sessionCards = [...cards];
    this._shuffleArray(sessionCards);
    const title = useCram
      ? (isPreset
          ? `Ôn thi gấp: Sai + Bookmark + Đang học (${sessionCards.length} câu)`
          : `Ôn thi gấp Ngân Hàng (${sessionCards.length} câu)`)
      : (isPreset
          ? `Luyện Tập Nhanh: Sai + Bookmark + Đang học (${sessionCards.length} câu)`
          : `Luyện Tập Ngân Hàng (${sessionCards.length} câu)`);

    this.activeSession = {
      mode: 'free',
      source: 'bank',
      deckId: null,
      startTime: Date.now(),
      title,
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
    if (typeof this._initCramSessionMeta === 'function') {
      this._initCramSessionMeta(this.activeSession, useCram);
    }

    this.navigateTo('study');
  },

  async startCrossDeckPresetSession(subjectId = null, { cramMode = true } = {}) {
    const targetSubj = subjectId || this.currentBankSubjectId || '__all__';
    const [allCards, allDecks] = await Promise.all([
      db.getAllCards(),
      typeof db.getAllDecks === 'function' ? db.getAllDecks() : []
    ]);
    const pool = this.filterCrossDeckCramPresetCards(allCards, allDecks, targetSubj);
    if (!pool || pool.length === 0) {
      this.showToast('Không có câu hỏi Sai, Bookmark hoặc Đang học trong môn đã chọn!', 'info');
      return null;
    }
    const sessionCards = [...pool];
    this._shuffleArray(sessionCards);
    this.activeSession = {
      mode: 'free',
      source: 'bank',
      deckId: null,
      subjectId: targetSubj === '__all__' ? 'all' : targetSubj,
      startTime: Date.now(),
      title: `Ôn thi gấp: Sai + Bookmark + Đang học (${sessionCards.length} câu)`,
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
    if (typeof this._initCramSessionMeta === 'function') {
      this._initCramSessionMeta(this.activeSession, cramMode);
    }
    this.navigateTo('study');
    return this.activeSession;
  }
};
