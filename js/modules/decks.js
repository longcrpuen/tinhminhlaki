export const decksModule = {
  _selectedDecksSubjectId: 'all',
  _decksSearchQuery: '',
  _decksScrollObserver: null,
  _decksChunkRafId: null,
  _decksSentinelCheckRafId: null,
  _decksScrollFallbackHandler: null,
  _decksScrollFallbackMain: null,
  _resumeDecksInfiniteScroll: null,
  _pendingCollapsedSubjectDecks: null,

  _escapeCssAttr(val) {
    const str = String(val ?? '');
    return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(str)
      : str.replace(/["\\]/g, '\\$&');
  },

  _detachDecksScrollFallback() {
    if (!this._decksScrollFallbackHandler) return;
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('scroll', this._decksScrollFallbackHandler);
    }
    if (this._decksScrollFallbackMain && typeof this._decksScrollFallbackMain.removeEventListener === 'function') {
      this._decksScrollFallbackMain.removeEventListener('scroll', this._decksScrollFallbackHandler);
    }
    this._decksScrollFallbackHandler = null;
    this._decksScrollFallbackMain = null;
  },

  _disconnectDecksObservers() {
    if (this._decksChunkRafId !== null && this._decksChunkRafId !== undefined) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._decksChunkRafId);
      this._decksChunkRafId = null;
    }
    if (this._decksSentinelCheckRafId !== null && this._decksSentinelCheckRafId !== undefined) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._decksSentinelCheckRafId);
      this._decksSentinelCheckRafId = null;
    }
    if (this._decksScrollObserver) {
      this._decksScrollObserver.disconnect();
      this._decksScrollObserver = null;
    }
    this._detachDecksScrollFallback();
  },

  filterDecksBySubject(subjId) {
    if (this._selectedDecksSubjectId === subjId) {
      this._selectedDecksSubjectId = 'all';
    } else {
      this._selectedDecksSubjectId = subjId;
      if (subjId !== 'all' && this.collapsedSubjectIds) {
        this.collapsedSubjectIds.delete(subjId);
      }
    }
    this.renderDecks();
    if (typeof document !== 'undefined') {
      const quickbar = document.getElementById('decks-subject-quickbar');
      const rect = quickbar && typeof quickbar.getBoundingClientRect === 'function'
        ? quickbar.getBoundingClientRect()
        : null;
      if (rect && rect.top < 0) {
        const scroller = typeof quickbar.closest === 'function' ? quickbar.closest('.app-main') : null;
        if (scroller && scroller.scrollTop > 0) {
          if (typeof scroller.scrollTo === 'function') {
            scroller.scrollTo({ top: 0, behavior: 'smooth' });
          } else {
            scroller.scrollTop = 0;
          }
        } else if (typeof window !== 'undefined' && window.scrollY > 0) {
          if (typeof window.scrollTo === 'function') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          } else if (document.documentElement) {
            document.documentElement.scrollTop = 0;
          }
        }
      }
    }
  },

  _getRemainingNewForSubject(nowDate, subjectId) {
    if (typeof this.getDueCardsCapOptions !== 'function') return Infinity;
    const capOpts = this.getDueCardsCapOptions(nowDate, subjectId);
    const rawLimit = Number(capOpts?.newCardLimit);
    if (!Number.isInteger(rawLimit) || rawLimit <= 0) return Infinity;
    const studiedRaw = Number(capOpts?.newStudiedToday);
    const studiedToday = Number.isFinite(studiedRaw) && studiedRaw > 0 ? Math.floor(studiedRaw) : 0;
    return Math.max(0, rawLimit - studiedToday);
  },

  _computeCappedDueCount(dueNonNew, newCount, fallbackDue, remainingNew) {
    if (dueNonNew === undefined && newCount === undefined) {
      return fallbackDue || 0;
    }
    const rem = typeof remainingNew === 'number' ? remainingNew : Infinity;
    return (dueNonNew || 0) + Math.min(newCount || 0, rem);
  },

  onDecksSearchInput(query) {
    this._decksSearchQuery = (query || '').trim().toLowerCase();
    if (this._decksSearchDebounceTimer) {
      clearTimeout(this._decksSearchDebounceTimer);
    }
    this._decksSearchDebounceTimer = setTimeout(() => {
      this._decksSearchDebounceTimer = null;
      this.renderDecks();
    }, 150);
  },

  async renderDecks() {
    if (this._decksSearchDebounceTimer) {
      clearTimeout(this._decksSearchDebounceTimer);
      this._decksSearchDebounceTimer = null;
    }
    if (!this._renderSeq) this._renderSeq = { dashboard: 0, decks: 0, bank: 0, stats: 0 };
    const seq = ++this._renderSeq.decks;
    const startRev = (typeof db !== 'undefined' && db && db.revision) ? db.revision : 1;

    const activeEl = document.activeElement;
    const isSearchFocused = activeEl && (
      activeEl.id === 'deck-search-input' ||
      activeEl.id === 'decks-search-quick' ||
      activeEl.id === 'decks-filter-input' ||
      activeEl.classList.contains('quickbar-search-input') ||
      activeEl.classList.contains('deck-filter-input') ||
      (activeEl.tagName === 'INPUT' && activeEl.closest('#view-decks'))
    );
    const cursorStart = isSearchFocused ? activeEl.selectionStart : null;
    const cursorEnd = isSearchFocused ? activeEl.selectionEnd : null;
    const activeId = isSearchFocused ? activeEl.id : null;
    const activeVal = isSearchFocused ? activeEl.value : null;

    let summaries = await db.getSubjectSummaries();
    if (seq !== this._renderSeq.decks) return;
    const container = document.getElementById('decks-list-container');
    if (!container) return;

    const quickbar = document.getElementById('decks-subject-quickbar');
    if (quickbar) {
      if (summaries.length <= 1) {
        quickbar.innerHTML = '';
        quickbar.style.display = 'none';
      } else {
        quickbar.style.display = 'flex';
        const activeSubj = this._selectedDecksSubjectId || 'all';
        const totalAll = summaries.reduce((a, s) => a + (s.decks?.length || 0), 0);
        let pillsHtml = `
          <button type="button" class="subject-jump-pill ${activeSubj === 'all' ? 'active' : ''}" data-action="filter-decks-subject" data-subject-id="all">
            <span>Tất cả môn</span>
            <span class="jump-pill-badge">${totalAll}</span>
          </button>
        `;
        for (const s of summaries) {
          if (s.id === 'subj_unassigned' && (!s.decks || s.decks.length === 0)) continue;
          const isActive = activeSubj === s.id;
          pillsHtml += `
            <button type="button" class="subject-jump-pill ${isActive ? 'active' : ''}" data-action="filter-decks-subject" data-subject-id="${this._escapeHtml(s.id)}">
              <span class="mono-emoji">${this.renderSubjectIcon(s.icon)}</span>
              <span>${this._escapeHtml(s.name)}</span>
              <span class="jump-pill-badge">${s.decks?.length || 0}</span>
            </button>
          `;
        }

        const existingInput = quickbar.querySelector('#decks-search-quick');
        const scrollArea = quickbar.querySelector('.quickbar-scroll');

        if (existingInput && scrollArea) {
          scrollArea.innerHTML = pillsHtml;
          if (document.activeElement !== existingInput && existingInput.value !== (this._decksSearchQuery || '')) {
            existingInput.value = this._decksSearchQuery || '';
          }
        } else {
          quickbar.innerHTML = `
            <div class="quickbar-scroll">
              ${pillsHtml}
            </div>
            <div class="quickbar-search-wrap">
              <input type="text" id="decks-search-quick" class="quickbar-search-input" placeholder="Lọc nhanh môn / bộ thẻ..." value="${this._escapeHtml(this._decksSearchQuery || '')}" data-input-action="decks-search-input">
            </div>
          `;
        }
      }
    }

    if (this._selectedDecksSubjectId && this._selectedDecksSubjectId !== 'all') {
      summaries = summaries.filter(s => s.id === this._selectedDecksSubjectId);
    }
    if (this._decksSearchQuery) {
      const q = this._decksSearchQuery;
      summaries = summaries.filter(s => {
        const matchSubject = (s.name || '').toLowerCase().includes(q);
        const matchDecks = (s.decks || []).some(item => {
          const d = item?.deck || item;
          return (d?.name || '').toLowerCase().includes(q) || (d?.description || '').toLowerCase().includes(q);
        });
        return matchSubject || matchDecks;
      }).map(s => {
        const matchSubject = (s.name || '').toLowerCase().includes(q);
        const filteredDecks = (s.decks || []).filter(item => {
          const d = item?.deck || item;
          return matchSubject || (d?.name || '').toLowerCase().includes(q) || (d?.description || '').toLowerCase().includes(q);
        });
        return { ...s, decks: filteredDecks, decksCount: filteredDecks.length };
      });
    }

    const totalDecksCount = summaries.reduce((acc, s) => acc + (s.decks?.length || 0), 0);

    if (totalDecksCount === 0 && summaries.length <= 1) {
      this.unobserveArriveContainer?.(container);
      this.unobserveRevealsIn?.(container);
      container.innerHTML = this.renderEmptyState({
        icon: 'cards',
        title: 'Chưa có bộ thẻ nào',
        desc: 'Dán câu hỏi do AI tạo hoặc nhập từ LMS để bắt đầu học ngay.',
        actions: [
          { label: '+ Tạo hoặc Dán Thẻ Mới', action: 'navigate', attrs: { 'data-view': 'import' }, variant: 'primary' },
          { label: 'Môn học mới', action: 'open-create-subject', variant: 'secondary' }
        ]
      });
      if (seq === this._renderSeq.decks) {
        if (this._viewRendered) this._viewRendered.decks = true;
        if (this._renderedViewRevision) this._renderedViewRevision.decks = startRev;
      }
      return;
    }

    let html = '';
    const nowDate = new Date();
    const expandedDeckQueue = [];
    this._pendingCollapsedSubjectDecks = new Map();

    for (const s of summaries) {
      if (s.id === 'subj_unassigned' && s.decks.length === 0 && summaries.length > 1) {
        continue;
      }

      const isCollapsed = this.collapsedSubjectIds.has(s.id);
      const remainingNew = this._getRemainingNewForSubject(nowDate, s.id);
      const cappedSubjectDue = this._computeCappedDueCount(s.dueNonNew, s.newCount, s.dueCards, remainingNew);

      html += `
        <div class="subject-group" data-subject-id="${this._escapeHtml(s.id)}">
          <div class="subject-group-header" role="button" tabindex="0" aria-expanded="${!isCollapsed ? 'true' : 'false'}" aria-controls="subject-body-${this._escapeHtml(s.id)}" data-action="toggle-subject-collapse" data-subject-id="${this._escapeHtml(s.id)}">
            <div class="subject-group-title">
              <span class="subject-icon">${this.renderSubjectIcon(s.icon)}</span>
              <span class="subject-name">${this._escapeHtml(s.name)}</span>
              <span class="subject-badge">${s.decksCount} bộ thẻ</span>
              <span class="subject-badge">${s.totalCards} câu</span>
              <span class="subject-badge subject-badge--accent">${cappedSubjectDue} cần ôn</span>
            </div>
            <div class="subject-group-actions" data-stop-propagation="true">
              ${s.totalCards > 0 ? `
                <button class="btn btn-sm btn-primary" data-action="start-subject-session" data-subject-id="${this._escapeHtml(s.id)}" data-mode="srs" title="Ôn tập toàn bộ môn này">
                  ${this.getMonoSvg('target')} Ôn cả môn
                </button>
              ` : ''}
              <button class="btn btn-sm btn-secondary" data-action="open-manage-subject" data-subject-id="${this._escapeHtml(s.id)}" title="Chỉnh sửa hoặc xóa môn">
                ${this.getMonoSvg('settings')} Quản lý
              </button>
              <button type="button" class="icon-btn subject-collapse-btn subject-collapse-btn--sm" data-action="toggle-subject-collapse" data-subject-id="${this._escapeHtml(s.id)}" title="Thu gọn / Mở rộng" aria-label="${isCollapsed ? 'Mở rộng nhóm môn học' : 'Thu gọn nhóm môn học'}">
                ${this.getMonoSvg(isCollapsed ? 'chevron-right' : 'chevron-down', 'mono-icon')}
              </button>
            </div>
          </div>
          <div class="subject-group-body ${isCollapsed ? 'collapsed' : ''}" id="subject-body-${this._escapeHtml(s.id)}">
      `;

      if (s.decks.length === 0) {
        html += this.renderEmptyState({
          icon: 'folder',
          title: 'Chưa có bộ thẻ nào trong môn này',
          desc: 'Thêm bộ câu hỏi vào môn để bắt đầu ôn tập.',
          actions: [{ label: '+ Thêm bộ thẻ vào môn', action: 'navigate', attrs: { 'data-view': 'import', 'data-subject-id': s.id }, variant: 'secondary btn-sm' }],
          compact: true
        });
      } else {
        html += `<div class="decks-grid" data-subject-grid="${this._escapeHtml(s.id)}"></div>`;
        if (isCollapsed) {
          this._pendingCollapsedSubjectDecks.set(s.id, {
            rawSubj: s,
            remainingNew,
            items: s.decks.slice()
          });
        } else {
          for (const item of s.decks) {
            const cappedDue = this._computeCappedDueCount(item.dueNonNew, item.newCount, item.due, remainingNew);
            expandedDeckQueue.push({
              subjectId: s.id,
              html: this._createDeckCardHtml(item.deck, item.count, cappedDue, s, { showDelete: true })
            });
          }
        }
      }

      html += `
          </div>
        </div>
      `;
    }

    this._disconnectDecksObservers();
    this._resumeDecksInfiniteScroll = null;
    this.unobserveArriveContainer?.(container);
    this.unobserveRevealsIn?.(container);
    container.innerHTML = html;

    const DECK_BATCH_SIZE = 8;
    const DECK_PREFETCH_MARGIN = 1200;
    let renderedDeckIdx = 0;

    const gridMap = new Map();
    container.querySelectorAll('.decks-grid[data-subject-grid]').forEach((grid) => {
      const sid = grid.getAttribute('data-subject-grid');
      if (sid) gridMap.set(sid, grid);
    });

    const appendNextDeckBatch = (batchSize, isInitial = false) => {
      if (renderedDeckIdx >= expandedDeckQueue.length) return;
      const slice = expandedDeckQueue.slice(renderedDeckIdx, renderedDeckIdx + batchSize);
      renderedDeckIdx += slice.length;

      const bySubject = new Map();
      for (let i = 0; i < slice.length; i++) {
        const entry = slice[i];
        let bucket = bySubject.get(entry.subjectId);
        if (!bucket) {
          bucket = [];
          bySubject.set(entry.subjectId, bucket);
        }
        bucket.push(entry.html);
      }

      let globalLocalIdx = 0;
      bySubject.forEach((cardsHtml, sid) => {
        const grid = gridMap.get(sid) || container.querySelector(`.decks-grid[data-subject-grid="${this._escapeCssAttr(sid)}"]`);
        if (!grid) return;
        const tempWrap = document.createElement('div');
        tempWrap.innerHTML = cardsHtml.join('');
        const frag = document.createDocumentFragment();
        Array.from(tempWrap.children).forEach((cardEl) => {
          const delayMs = isInitial ? Math.min(globalLocalIdx * 18, 90) : 0;
          globalLocalIdx++;
          cardEl.style.setProperty('--bank-float-delay', `${delayMs}ms`);
          if (isInitial && globalLocalIdx <= 9) {
            cardEl.classList.add('arrive-item');
            if (typeof this.isArriveDisabled === 'function' && !this.isArriveDisabled()) {
              cardEl.classList.add('arrive-pending');
            }
          } else {
            cardEl.classList.add('deck-card-reveal');
            if (typeof cardEl.addEventListener === 'function') {
              cardEl.addEventListener('animationend', (e) => {
                if (e.animationName === 'bankCardReveal') cardEl.classList.remove('deck-card-reveal');
              }, { once: true });
            }
          }
          frag.appendChild(cardEl);
        });
        grid.appendChild(frag);
      });
    };

    appendNextDeckBatch(DECK_BATCH_SIZE, true);

    let sentinel = null;
    if (expandedDeckQueue.length > renderedDeckIdx) {
      sentinel = document.createElement('div');
      sentinel.className = 'decks-lazy-sentinel';
      sentinel.innerHTML = `
        <div class="bank-skeleton-card u-mt-12px">
          <div class="bank-skeleton-row short"></div>
          <div class="bank-skeleton-row long"></div>
        </div>
      `;
      container.appendChild(sentinel);
    }

    const removeSentinel = () => {
      if (sentinel && typeof sentinel.remove === 'function') {
        sentinel.remove();
      }
      sentinel = null;
    };

    if (sentinel) {
      if (typeof IntersectionObserver !== 'undefined') {
        let pumping = false;
        const isSentinelNearViewport = () => {
          if (!sentinel || !sentinel.isConnected || typeof sentinel.getBoundingClientRect !== 'function') return false;
          const rect = sentinel.getBoundingClientRect();
          const vpH = (typeof window !== 'undefined' && (window.innerHeight || document.documentElement?.clientHeight)) || 800;
          return rect.top <= vpH + DECK_PREFETCH_MARGIN;
        };

        let schedulePump = null;
        const checkSentinelNearAsync = () => {
          if (typeof requestAnimationFrame === 'function') {
            if (this._decksSentinelCheckRafId !== null && this._decksSentinelCheckRafId !== undefined && typeof cancelAnimationFrame === 'function') {
              cancelAnimationFrame(this._decksSentinelCheckRafId);
            }
            this._decksSentinelCheckRafId = requestAnimationFrame(() => {
              this._decksSentinelCheckRafId = null;
              if (seq !== this._renderSeq.decks || this.currentView !== 'decks') return;
              if (isSentinelNearViewport() && schedulePump) schedulePump();
            });
          } else if (isSentinelNearViewport() && schedulePump) {
            schedulePump();
          }
        };

        const attachDecksScrollFallback = () => {
          this._detachDecksScrollFallback();
          const onScrollFallback = () => {
            if (seq !== this._renderSeq.decks || this.currentView !== 'decks') return;
            if (this._decksSentinelCheckRafId !== null && this._decksSentinelCheckRafId !== undefined) return;
            checkSentinelNearAsync();
          };
          this._decksScrollFallbackHandler = onScrollFallback;
          this._decksScrollFallbackMain = typeof document !== 'undefined' && typeof document.querySelector === 'function'
            ? document.querySelector('.app-main')
            : null;
          if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener('scroll', onScrollFallback, { passive: true });
          }
          if (this._decksScrollFallbackMain && typeof this._decksScrollFallbackMain.addEventListener === 'function') {
            this._decksScrollFallbackMain.addEventListener('scroll', onScrollFallback, { passive: true });
          }
        };

        const pumpStep = () => {
          this._decksChunkRafId = null;
          pumping = false;
          if (seq !== this._renderSeq.decks || this.currentView !== 'decks') return;
          if (renderedDeckIdx >= expandedDeckQueue.length) return;

          appendNextDeckBatch(DECK_BATCH_SIZE, false);
          if (renderedDeckIdx >= expandedDeckQueue.length) {
            this._disconnectDecksObservers();
            this._resumeDecksInfiniteScroll = null;
            removeSentinel();
            return;
          }
          checkSentinelNearAsync();
        };

        schedulePump = () => {
          if (pumping || renderedDeckIdx >= expandedDeckQueue.length) return;
          pumping = true;
          if (typeof requestAnimationFrame === 'function') {
            this._decksChunkRafId = requestAnimationFrame(pumpStep);
          } else {
            pumpStep();
          }
        };

        const bindSentinelObserver = () => {
          if (!sentinel || !sentinel.isConnected || renderedDeckIdx >= expandedDeckQueue.length) return;
          if (this._decksScrollObserver) this._decksScrollObserver.disconnect();
          this._decksScrollObserver = new IntersectionObserver((entries) => {
            const entry = entries[0];
            if (!entry || !entry.isIntersecting) return;
            if (seq !== this._renderSeq.decks || this.currentView !== 'decks') return;
            schedulePump();
          }, { root: null, rootMargin: '1200px 0px', threshold: 0 });
          this._decksScrollObserver.observe(sentinel);
          attachDecksScrollFallback();
          if (this.currentView === 'decks') checkSentinelNearAsync();
        };

        this._resumeDecksInfiniteScroll = () => {
          if (renderedDeckIdx >= expandedDeckQueue.length || !sentinel || !sentinel.isConnected) {
            this._resumeDecksInfiniteScroll = null;
            return;
          }
          if (!this._decksScrollObserver) bindSentinelObserver();
          else checkSentinelNearAsync();
        };

        bindSentinelObserver();
      } else {
        appendNextDeckBatch(expandedDeckQueue.length - renderedDeckIdx, false);
        removeSentinel();
      }
    }

    this.observeUnrevealedItems(container);
    if (typeof this.observeArriveGroups === 'function') {
      this.observeArriveGroups(container);
    }

    if (isSearchFocused) {
      const newInput = (activeId && document.getElementById(activeId))
        || document.querySelector('#view-decks input[type="text"], #view-decks input[type="search"]');
      if (newInput) {
        if (activeVal !== null && newInput.value !== activeVal) {
          newInput.value = activeVal;
        }
        newInput.focus({ preventScroll: true });
        try {
          const len = newInput.value.length;
          newInput.setSelectionRange(cursorStart ?? len, cursorEnd ?? len);
        } catch (_) {}
      }
    }
    if (seq === this._renderSeq.decks) {
      if (this._viewRendered) this._viewRendered.decks = true;
      if (this._renderedViewRevision) this._renderedViewRevision.decks = startRev;
    }
  },

  async confirmDeleteDeck(deckId, event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (!deckId) return;
    const deck = await db.getDeck(deckId);
    if (!deck) {
      this.showToast('Không tìm thấy bộ thẻ cần xóa.', 'warning');
      return;
    }

    let modal = this.ensureModalMounted?.('modal-confirm-delete-deck') || document.getElementById('modal-confirm-delete-deck');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal-confirm-delete-deck';
      modal.className = 'modal-overlay';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'modal-confirm-delete-deck-title');
      modal.innerHTML = `
        <div class="modal-box modal-box--sm" tabindex="-1">
          <div class="modal-header modal-header--compact">
            <h3 id="modal-confirm-delete-deck-title" class="modal-title modal-title--compact">Xác nhận xóa bộ thẻ</h3>
            <button type="button" class="icon-btn modal-close" aria-label="Đóng" data-action="close-modal" data-modal-id="modal-confirm-delete-deck">✕</button>
          </div>
          <div class="modal-body modal-body--compact">
            <p id="confirm-delete-deck-msg" class="modal-message-copy"></p>
          </div>
          <div class="modal-footer modal-footer--end">
            <button type="button" class="btn btn-secondary" data-action="close-modal" data-modal-id="modal-confirm-delete-deck">Hủy</button>
            <button type="button" id="btn-execute-delete-deck" class="btn btn-primary">Xóa vĩnh viễn</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    const msgEl = document.getElementById('confirm-delete-deck-msg');
    if (msgEl) {
      msgEl.innerHTML = `Bạn có chắc chắn muốn xóa bộ câu hỏi <b>"${this._escapeHtml(deck.name)}"</b> và toàn bộ các câu hỏi bên trong không? Hành động này không thể hoàn tác.`;
    }

    const execBtn = document.getElementById('btn-execute-delete-deck');
    if (execBtn) {
      execBtn.onclick = async () => {
        this._closeModal(modal);
        await this.executeDeleteDeck(deckId, deck.name);
      };
    }

    this._showModal(modal);
  },

  async executeDeleteDeck(deckId, deckName = '') {
    await db.deleteDeck(deckId);
    db.revision = (db.revision || 1) + 1;
    db.invalidateSubjectCache();
    this.markDbDirty?.();
    if (this._renderedViewRevision) {
      this._renderedViewRevision = { dashboard: 0, decks: 0, bank: 0, stats: 0 };
    }
    document.querySelectorAll(`.deck-card[data-deck-id="${this._escapeCssAttr(deckId)}"]`).forEach(el => el.remove());
    await Promise.all([
      this.renderDecks(),
      this.renderDashboard(),
      this.updateGlobalStats()
    ]);
    this.showToast(`Đã xóa bộ thẻ "${deckName}" thành công.`, 'info');
  },

  toggleSubjectCollapse(subjectId) {
    if (this.collapsedSubjectIds.has(subjectId)) {
      this.collapsedSubjectIds.delete(subjectId);
    } else {
      this.collapsedSubjectIds.add(subjectId);
    }
    const body = document.getElementById(`subject-body-${subjectId}`);
    if (body) {
      const isCollapsed = this.collapsedSubjectIds.has(subjectId);
      body.style.display = isCollapsed ? 'none' : 'block';
      body.classList.toggle('collapsed', isCollapsed);
      if (!isCollapsed && this._pendingCollapsedSubjectDecks instanceof Map && this._pendingCollapsedSubjectDecks.has(subjectId)) {
        const pending = this._pendingCollapsedSubjectDecks.get(subjectId);
        this._pendingCollapsedSubjectDecks.delete(subjectId);
        const grid = body.querySelector('.decks-grid');
        if (grid && pending && Array.isArray(pending.items)) {
          const rem = typeof pending.remainingNew === 'number'
            ? pending.remainingNew
            : this._getRemainingNewForSubject(new Date(), subjectId);
          const tempWrap = document.createElement('div');
          tempWrap.innerHTML = pending.items.map((item) => {
            const cappedDue = this._computeCappedDueCount(item.dueNonNew, item.newCount, item.due, rem);
            return this._createDeckCardHtml(item.deck, item.count, cappedDue, pending.rawSubj, { showDelete: true });
          }).join('');
          const frag = document.createDocumentFragment();
          Array.from(tempWrap.children).forEach((cardEl, idx) => {
            cardEl.style.setProperty('--bank-float-delay', `${Math.min(idx * 18, 90)}ms`);
            cardEl.classList.add('deck-card-reveal');
            if (typeof cardEl.addEventListener === 'function') {
              cardEl.addEventListener('animationend', (e) => {
                if (e.animationName === 'bankCardReveal') cardEl.classList.remove('deck-card-reveal');
              }, { once: true });
            }
            frag.appendChild(cardEl);
          });
          grid.appendChild(frag);
        }
      }
      const header = body.parentElement?.querySelector('.subject-group-header');
      if (header) header.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
      const btn = body.parentElement?.querySelector('.subject-collapse-btn');
      if (btn) {
        btn.innerHTML = this.getMonoSvg(isCollapsed ? 'chevron-right' : 'chevron-down', 'mono-icon');
        btn.setAttribute('aria-label', isCollapsed ? 'Mở rộng nhóm môn học' : 'Thu gọn nhóm môn học');
      }
    }
  },

  async confirmResetDeckProgress(deckId) {
    if (!deckId) return;
    const deck = await db.getDeck(deckId);
    if (!deck) {
      this.showToast('Không tìm thấy bộ thẻ cần đặt lại.', 'warning');
      return;
    }
    if (typeof this.openConfirmDialog === 'function') {
      const ok = await this.openConfirmDialog({
        title: 'Đặt lại tiến trình học?',
        message: `Toàn bộ lịch ôn SRS của bộ thẻ "${deck.name}" sẽ được đưa về trạng thái Cần ôn (một snapshot tự động sẽ được lưu trước).`,
        confirmText: 'Đặt lại tiến trình',
        cancelText: 'Hủy',
        danger: true
      });
      if (!ok) return;
    }
    if (typeof db.createSnapshot === 'function') {
      await db.createSnapshot().catch(() => {});
    }
    const resetCount = await db.resetDeckProgress(deckId);
    if (typeof db !== 'undefined' && db && typeof db.invalidateSubjectCache === 'function') {
      db.invalidateSubjectCache();
      db.invalidateAllCaches();
    }
    this.markDbDirty();
    await this.updateGlobalStats();
    await this.renderDashboard();
    await this.renderDecks();
    this.showToast(`Đã đặt lại tiến trình học của "${deck.name}" (${resetCount} câu hỏi về trạng thái Cần ôn).`, 'success');
  }
};
