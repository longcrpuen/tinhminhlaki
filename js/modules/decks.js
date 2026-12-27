const SUBJECT_REORDER_CHIP = '#decks-subject-quickbar .subject-jump-pill:not([data-subject-id="all"])';
const DECK_REORDER_HANDLE = '.deck-drag-handle';
const TOUCH_HOLD_MS = 235;
const FLIP_DURATION_MS = 180;
const FLIP_EASING = 'cubic-bezier(0.2, 0, 0, 1)';

function getReorderItem(trigger) {
  if (trigger.matches(SUBJECT_REORDER_CHIP)) return trigger;
  return trigger.closest('.deck-card');
}

function reorderSiblings(item) {
  if (!item?.parentElement) return [];
  const isSubject = item.matches('.subject-jump-pill');
  return Array.from(item.parentElement.children).filter(node => !node.classList.contains('reorder-floating-ghost')
    && (isSubject
      ? node.matches('.subject-jump-pill') && node.dataset.subjectId !== 'all'
      : node.matches('.deck-card')));
}

function moveReorderNode(item, before) {
  const parent = item?.parentElement;
  if (!parent || before === item || item.nextElementSibling === before) return;
  if (typeof parent.moveBefore === 'function') parent.moveBefore(item, before);
  else parent.insertBefore(item, before);
}

function createFloatingGhost(item, rect, isSubject) {
  const ghost = item.cloneNode(true);
  if (ghost.removeAttribute) ghost.removeAttribute('id');
  ghost.querySelectorAll?.('[id]').forEach(el => el.removeAttribute('id'));
  ghost.classList.remove(
    'is-reorder-placeholder', 'is-reorder-flipping', 'is-reorder-settling',
    'arrive-item', 'arrive-pending', 'is-arriving', 'deck-card-reveal',
    'scroll-reveal-item', 'scroll-reveal-bound', 'is-revealed'
  );
  ghost.classList.add('reorder-floating-ghost', isSubject ? 'reorder-floating-ghost--chip' : 'reorder-floating-ghost--card');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  ghost.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0) scale(1.03)`;
  return ghost;
}

function measureReorderSlots(parent, item, isSubject, scroller) {
  const scrollX = isSubject ? (scroller?.scrollLeft || 0) : (window.scrollX || 0);
  const scrollY = isSubject ? 0 : (window.scrollY || 0);
  const rawBounds = parent.getBoundingClientRect();
  const bounds = {
    left: rawBounds.left + (isSubject ? 0 : scrollX),
    right: rawBounds.right + (isSubject ? 0 : scrollX),
    top: rawBounds.top + scrollY,
    bottom: rawBounds.bottom + scrollY
  };
  const siblings = reorderSiblings(item);
  const slots = siblings.map(node => {
    const r = node.getBoundingClientRect();
    return {
      item: node,
      left: r.left + scrollX,
      right: r.right + scrollX,
      top: r.top + scrollY,
      bottom: r.bottom + scrollY,
      midX: (r.left + r.right) / 2 + scrollX,
      midY: (r.top + r.bottom) / 2 + scrollY
    };
  });
  return { bounds, slots };
}

function findLiveTargetIndex(drag) {
  const { slots, item, isSubject, x, y, scroller } = drag;
  if (!slots || slots.length < 2) return -1;
  const currentIndex = slots.findIndex(slot => slot.item === item);
  if (currentIndex === -1) return -1;
  const scrollX = isSubject ? (scroller?.scrollLeft || 0) : (window.scrollX || 0);
  const scrollY = isSubject ? 0 : (window.scrollY || 0);
  const localX = x + scrollX;
  const localY = y + scrollY;

  if (isSubject) {
    // 1D bar: require crossing a sibling's horizontal midpoint in the move direction to avoid unequal-width oscillation.
    let targetIndex = currentIndex;
    for (let i = currentIndex + 1; i < slots.length; i++) {
      if (localX > slots[i].midX) targetIndex = i;
      else break;
    }
    if (targetIndex === currentIndex) {
      for (let i = currentIndex - 1; i >= 0; i--) {
        if (localX < slots[i].midX) targetIndex = i;
        else break;
      }
    }
    return targetIndex;
  }

  // 2D grid: stay put while pointer remains inside the placeholder's own cell.
  const own = slots[currentIndex];
  if (localX >= own.left && localX <= own.right && localY >= own.top && localY <= own.bottom) {
    return currentIndex;
  }

  for (let i = 0; i < slots.length; i++) {
    if (i === currentIndex) continue;
    const s = slots[i];
    if (localX >= s.left && localX <= s.right && localY >= s.top && localY <= s.bottom) {
      const sameRow = Math.abs(s.midY - own.midY) < Math.min(s.bottom - s.top, own.bottom - own.top) * 0.5;
      if (sameRow) {
        if (i > currentIndex ? localX >= s.midX - (s.right - s.left) * 0.15 : localX <= s.midX + (s.right - s.left) * 0.15) {
          return i;
        }
      } else if (i > currentIndex ? localY >= s.midY - (s.bottom - s.top) * 0.2 : localY <= s.midY + (s.bottom - s.top) * 0.2) {
        return i;
      }
    }
  }

  // Trailing open space on the final grid row targets the last slot.
  const last = slots[slots.length - 1];
  if (localY >= last.top && localY <= last.bottom && localX > last.right && currentIndex !== slots.length - 1) {
    return slots.length - 1;
  }
  return currentIndex;
}

function clearFlipState(node) {
  if (!node) return;
  if (node._flipCleanupTimer) {
    clearTimeout(node._flipCleanupTimer);
    node._flipCleanupTimer = null;
  }
  node.classList.remove('is-reorder-flipping');
  node.style.removeProperty('transform');
  node.style.removeProperty('transition');
}

function animateFlipReorder(parent, item, before, isSubject, scroller, reduceMotion) {
  const siblings = reorderSiblings(item).filter(node => node !== item);
  const beforeRects = new Map();
  if (!reduceMotion) {
    for (const node of siblings) {
      beforeRects.set(node, node.getBoundingClientRect());
    }
  }

  moveReorderNode(item, before);

  // Clear in-flight transforms before reading clean target layout rects.
  for (const node of siblings) {
    if (node._flipCleanupTimer) {
      clearTimeout(node._flipCleanupTimer);
      node._flipCleanupTimer = null;
    }
    node.style.transition = 'none';
    node.style.removeProperty('transform');
  }

  const measured = measureReorderSlots(parent, item, isSubject, scroller);

  if (reduceMotion) {
    for (const node of siblings) clearFlipState(node);
    return measured;
  }

  const moved = [];
  for (const node of siblings) {
    const prev = beforeRects.get(node);
    if (!prev) {
      node.style.removeProperty('transition');
      continue;
    }
    const next = node.getBoundingClientRect();
    const dx = prev.left - next.left;
    const dy = prev.top - next.top;
    if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) {
      node.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      moved.push(node);
    } else {
      clearFlipState(node);
    }
  }

  if (moved.length > 0) {
    // Single reflow to commit inverted start positions before playing GPU-only transform transition.
    void parent.offsetWidth;
    for (const node of moved) {
      node.classList.add('is-reorder-flipping');
      node.style.transition = `transform ${FLIP_DURATION_MS}ms ${FLIP_EASING}`;
      node.style.transform = 'translate3d(0, 0, 0)';
      node._flipCleanupTimer = setTimeout(() => clearFlipState(node), FLIP_DURATION_MS + 40);
    }
  }

  return measured;
}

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
  _flushQueuedDecksForSubject: null,

  _settleReorderedGroup(groupEl) {
    if (!groupEl) return;
    if (groupEl.dataset) groupEl.dataset.arriveGroupState = 'arrived';
    if (this._arriveObserver && typeof this._arriveObserver.unobserve === 'function') {
      try { this._arriveObserver.unobserve(groupEl); } catch (_) {}
    }
    if (this._arriveGroupItemsMap && typeof this._arriveGroupItemsMap.delete === 'function') {
      this._arriveGroupItemsMap.delete(groupEl);
    }
    if (this._pendingArriveGroups instanceof Set) {
      this._pendingArriveGroups.delete(groupEl);
    }
    if (typeof this._clearArriveSettleTimer === 'function') {
      this._clearArriveSettleTimer(groupEl);
    }
    if (this._scrollObserver && typeof this._scrollObserver.unobserve === 'function') {
      try { this._scrollObserver.unobserve(groupEl); } catch (_) {}
    }
    if (groupEl.classList?.contains?.('scroll-reveal-item')) {
      groupEl.classList.add('is-revealed');
    }
    groupEl.classList?.remove?.('arrive-pending', 'is-arriving');
    groupEl.querySelectorAll?.('.arrive-pending, .is-arriving').forEach(el => {
      el.classList.remove('arrive-pending', 'is-arriving');
    });
  },

  _setupDeckReordering() {
    const view = document.getElementById('view-decks');
    if (!view) return;
    db.onOrderChange = () => this.markDbDirty();
    let drag = null;
    let suppressClick = null;

    const clearSuppressClick = () => {
      if (!suppressClick) return;
      clearTimeout(suppressClick.timer);
      suppressClick = null;
    };

    const armSuppressClick = (pointerId, trigger) => {
      clearSuppressClick();
      suppressClick = {
        pointerId,
        trigger,
        timer: setTimeout(clearSuppressClick, 0)
      };
    };

    const applyGhostTransform = () => {
      if (!drag?.ghost) return;
      const gx = drag.x - drag.grabOffsetX;
      const gy = drag.isSubject ? drag.initialTop : drag.y - drag.grabOffsetY;
      drag.ghost.style.transform = `translate3d(${gx}px, ${gy}px, 0) scale(1.03)`;
    };

    const movePlaceholderLive = targetIndex => {
      if (!drag) return;
      const { parent, item, isSubject, scroller, slots } = drag;
      const currentIndex = slots.findIndex(slot => slot.item === item);
      if (targetIndex === -1 || targetIndex === currentIndex) return;
      const targetNode = slots[targetIndex].item;
      const before = currentIndex < targetIndex ? targetNode.nextElementSibling : targetNode;
      const reduceMotion = Boolean(this.isArriveDisabled?.());
      const measured = animateFlipReorder(parent, item, before, isSubject, scroller, reduceMotion);
      drag.bounds = measured.bounds;
      drag.slots = measured.slots;
      drag.currentIndex = targetIndex;
      drag.moved = true;
    };

    const frame = now => {
      if (!drag) return;
      if (!view.classList.contains('active')) {
        finish();
        return;
      }
      drag.raf = null;
      const { isSubject, startX, x, y, scroller } = drag;
      if (drag.scrolling) {
        scroller.scrollLeft = drag.initialScroll + startX - x;
        return;
      }
      const { bounds, maxScroll } = drag;
      const scrollY = isSubject ? 0 : (window.scrollY || 0);
      const withinList = x >= bounds.left && x <= bounds.right
        && (y + scrollY) >= bounds.top && (y + scrollY) <= bounds.bottom;
      if (withinList) {
        const position = isSubject ? x : y;
        const startEdge = isSubject ? bounds.left : 0;
        const endEdge = isSubject ? bounds.right : drag.viewportHeight;
        const speed = Math.max(0, 36 - (endEdge - position)) - Math.max(0, 36 - (position - startEdge));
        const current = isSubject ? scroller.scrollLeft : scrollY;
        const elapsed = Math.min(now - (drag.previousFrame ?? now - 16), 32);
        const next = Math.round(Math.min(maxScroll, Math.max(0, current + speed * elapsed / 48)));
        if (next !== current && speed) {
          if (isSubject) scroller.scrollLeft = next;
          else window.scrollTo({ top: next, behavior: 'instant' });
          scheduleFrame();
        }
      }
      drag.previousFrame = now;
      applyGhostTransform();
      const targetIndex = findLiveTargetIndex(drag);
      if (targetIndex !== -1 && targetIndex !== drag.currentIndex) {
        movePlaceholderLive(targetIndex);
      }
    };
    const scheduleFrame = () => {
      if (drag && drag.raf === null) drag.raf = requestAnimationFrame(frame);
    };

    const activate = () => {
      if (!drag) return;
      if (!view.classList.contains('active')) {
        finish();
        return;
      }
      const { item, parent, pointerId, isSubject, scroller } = drag;
      const siblings = reorderSiblings(item);
      if (siblings.length < 2) return;
      const itemRect = item.getBoundingClientRect();
      const measured = measureReorderSlots(parent, item, isSubject, scroller);
      drag.bounds = measured.bounds;
      drag.slots = measured.slots;
      drag.initialIndex = siblings.indexOf(item);
      drag.currentIndex = drag.initialIndex;
      drag.originalNext = item.nextElementSibling;
      drag.grabOffsetX = drag.startX - itemRect.left;
      drag.grabOffsetY = drag.startY - itemRect.top;
      drag.initialTop = itemRect.top;
      drag.viewportHeight = window.innerHeight;
      drag.maxScroll = isSubject ? Math.max(0, scroller.scrollWidth - scroller.clientWidth)
        : Math.max(0, document.scrollingElement.scrollHeight - drag.viewportHeight);
      drag.active = true;

      // Capture on #view-decks (never moved or styled pointer-events:none) so live DOM reordering never drops capture.
      if (typeof view.setPointerCapture === 'function') {
        try { view.setPointerCapture(pointerId); } catch (_) {}
      }

      drag.ghost = createFloatingGhost(item, itemRect, isSubject);
      document.body.appendChild(drag.ghost);
      item.classList.add('is-reorder-placeholder');
      view.classList.add('is-reordering-active');
      applyGhostTransform();
      scheduleFrame();
    };

    const finish = (event, commit = false) => {
      if (!drag || (event && event.pointerId !== drag.pointerId)) return;
      const {
        item, parent, trigger, pointerId, active, scrolling, listeners, hold, raf,
        ghost, isSubject, scroller, originalNext, initialIndex, currentIndex, moved
      } = drag;
      if (commit && event) {
        drag.x = event.clientX;
        drag.y = event.clientY;
        if (scrolling) scroller.scrollLeft = drag.initialScroll + drag.startX - drag.x;
        else if (active && view.classList.contains('active')) {
          const finalIndex = findLiveTargetIndex(drag);
          if (finalIndex !== -1 && finalIndex !== drag.currentIndex) {
            movePlaceholderLive(finalIndex);
          }
        }
      }
      const finalCommittedIndex = drag.currentIndex;
      const shouldCommit = Boolean(commit && active && view.classList.contains('active') && finalCommittedIndex !== initialIndex);
      const shouldRevert = Boolean(!commit && active && moved && item.isConnected);
      drag = null;
      clearTimeout(hold);
      if (raf !== null) cancelAnimationFrame(raf);
      listeners.abort();
      if (active || scrolling) armSuppressClick(pointerId, trigger);
      if (!commit && typeof view.hasPointerCapture === 'function' && view.hasPointerCapture(pointerId)) {
        try { view.releasePointerCapture(pointerId); } catch (_) {}
      }
      if (ghost?.parentNode) ghost.remove();
      view.classList.remove('is-reordering-active');
      if (active) {
        item.classList.remove('is-reorder-placeholder');
        item.classList.add('is-reorder-settling');
        requestAnimationFrame(() => requestAnimationFrame(() => item.classList.remove('is-reorder-settling')));
        if (shouldRevert) {
          const reduceMotion = Boolean(this.isArriveDisabled?.());
          const safeOriginalNext = originalNext && originalNext.parentElement === parent ? originalNext : null;
          animateFlipReorder(parent, item, safeOriginalNext, isSubject, scroller, reduceMotion);
        }
      }
      if (shouldCommit) {
        this._persistLiveDeckReorder(item, trigger, originalNext, finalCommittedIndex);
      }
    };
    this._cancelDeckReorder = () => finish();

    window.addEventListener('pointerdown', () => clearSuppressClick(), { capture: true, passive: true });

    view.addEventListener('pointerdown', event => {
      clearSuppressClick();
      if (drag || this._savingDeckOrder || !event.isPrimary || event.button !== 0) return;
      const trigger = event.target.closest(`${SUBJECT_REORDER_CHIP}, ${DECK_REORDER_HANDLE}`);
      if (!trigger) return;
      const item = getReorderItem(trigger);
      if (!item?.parentElement) return;
      const isSubject = item === trigger;
      if (!isSubject && this._decksSearchQuery) return;
      const touchHold = isSubject && event.pointerType === 'touch';
      const parent = item.parentElement;
      const scroller = isSubject ? parent : null;
      const listeners = new AbortController();
      const options = { signal: listeners.signal };
      drag = {
        item, parent, trigger, isSubject, scroller, listeners, pointerId: event.pointerId,
        startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY,
        initialScroll: scroller?.scrollLeft || 0, raf: null, ghost: null, moved: false,
        initialIndex: -1, currentIndex: -1
      };
      if (touchHold) drag.hold = setTimeout(activate, TOUCH_HOLD_MS);
      window.addEventListener('pointermove', move => {
        if (!drag || move.pointerId !== drag.pointerId) return;
        drag.x = move.clientX;
        drag.y = move.clientY;
        if (!drag.active && !drag.scrolling) {
          const distance = Math.hypot(drag.x - drag.startX, drag.y - drag.startY);
          if (touchHold && distance >= 8) {
            clearTimeout(drag.hold);
            // Keep native vertical panning. The same horizontal gesture scrolls before the hold and reorders after it.
            drag.scrolling = true;
          } else if (!touchHold && distance >= 6) {
            activate();
          }
        }
        if (drag && (drag.active || drag.scrolling)) scheduleFrame();
      }, options);
      (scroller || window).addEventListener('scroll', () => {
        if (!drag?.active) return;
        scheduleFrame();
      }, { ...options, passive: true });
      window.addEventListener('pointerup', up => finish(up, true), options);
      window.addEventListener('pointercancel', cancel => finish(cancel), options);
      window.addEventListener('blur', () => finish(), options);
      window.addEventListener('resize', () => finish(), options);
      window.addEventListener('keydown', key => {
        if (key.key !== 'Escape') return;
        if (drag?.active) {
          key.preventDefault();
          key.stopImmediatePropagation();
        }
        finish();
      }, { ...options, capture: true });
    });

    view.addEventListener('click', event => {
      if (!suppressClick || event.pointerId !== suppressClick.pointerId || !event.detail) return;
      const clickTarget = event.target?.nodeType === 3 ? event.target.parentElement : event.target;
      const isTriggerClick = Boolean(
        clickTarget && (
          clickTarget === suppressClick.trigger ||
          suppressClick.trigger?.contains?.(clickTarget) ||
          clickTarget.closest?.(`${SUBJECT_REORDER_CHIP}, ${DECK_REORDER_HANDLE}`)
        )
      );
      clearSuppressClick();
      if (!isTriggerClick) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);

    view.addEventListener('keydown', event => {
      if (drag || this._savingDeckOrder) return;
      const trigger = event.target.closest(`${SUBJECT_REORDER_CHIP}, ${DECK_REORDER_HANDLE}`);
      if (!trigger) return;
      const item = getReorderItem(trigger);
      const isSubject = item === trigger;
      if (isSubject ? !event.shiftKey || !['ArrowLeft', 'ArrowRight'].includes(event.key) : this._decksSearchQuery) return;
      const delta = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
      if (!delta) return;
      const siblings = reorderSiblings(item);
      const target = siblings[siblings.indexOf(item) + delta];
      event.preventDefault();
      if (target) this._commitDeckReorder(item, target, trigger);
    });
  },

  async _persistLiveDeckReorder(item, trigger, originalNext, to) {
    if (this._savingDeckOrder || !item?.parentElement) return;
    const isSubject = item === trigger;
    const renderSeq = this._renderSeq.decks;
    const wasFocused = document.activeElement === trigger;
    const gridSubjectId = item.parentElement.dataset.subjectGrid;
    const ids = reorderSiblings(item).map(node => isSubject ? node.dataset.subjectId : node.dataset.deckId);
    this._savingDeckOrder = true;

    let movedGroup;
    let originalGroupNext;
    if (isSubject && this._selectedDecksSubjectId === 'all') {
      const container = document.getElementById('decks-list-container');
      const groups = new Map(Array.from(container.querySelectorAll('.subject-group'), group => [group.dataset.subjectId, group]));
      movedGroup = groups.get(item.dataset.subjectId);
      if (movedGroup) {
        originalGroupNext = movedGroup.nextElementSibling;
        const nextGroup = ids.slice(to + 1).map(id => groups.get(id)).find(Boolean);
        moveReorderNode(movedGroup, nextGroup || container.querySelector('.decks-lazy-sentinel'));
        this._settleReorderedGroup(movedGroup);
      }
    }
    if (wasFocused) trigger.focus({ preventScroll: true });
    try {
      if (isSubject) await db.updateSubjectsOrder(ids);
      else await db.updateDecksOrder(gridSubjectId, ids);
      if (this.currentView === 'decks' && this._renderSeq.decks === renderSeq) {
        this._viewRendered.decks = true;
        this._renderedViewRevision.decks = db.revision;
      }
    } catch (error) {
      if (item.isConnected) moveReorderNode(item, originalNext);
      if (movedGroup?.isConnected) moveReorderNode(movedGroup, originalGroupNext);
      if (wasFocused && trigger.isConnected) trigger.focus({ preventScroll: true });
      this.showToast('Không thể lưu thứ tự sắp xếp.', 'warning');
      console.warn('[Decks] Could not save order:', error);
    } finally {
      this._savingDeckOrder = false;
    }
  },

  async _commitDeckReorder(item, target, trigger) {
    const isSubject = item === trigger;
    const siblings = reorderSiblings(item);
    const from = siblings.indexOf(item);
    const to = siblings.indexOf(target);
    if (this._savingDeckOrder || from === to || to === -1) return;
    const originalNext = item.nextElementSibling;
    const before = from < to ? target.nextElementSibling : target;
    animateFlipReorder(item.parentElement, item, before, isSubject, isSubject ? item.parentElement : null, Boolean(this.isArriveDisabled?.()));
    return this._persistLiveDeckReorder(item, trigger, originalNext, to);
  },

  _addDeckReorderHandle(card) {
    if (this._decksSearchQuery) return;
    const actions = card.querySelector('.dashboard-deck-actions');
    if (!actions) return;
    const handleHtml = '<button type="button" class="deck-drag-handle" aria-label="Kéo để sắp xếp bộ thẻ" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight">⋮⋮</button>';
    const deleteBtn = actions.querySelector('.deck-delete-btn');
    if (deleteBtn) deleteBtn.insertAdjacentHTML('beforebegin', handleHtml);
    else actions.insertAdjacentHTML('beforeend', handleHtml);
  },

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
    this._cancelDeckReorder?.();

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
            <button type="button" class="subject-jump-pill ${isActive ? 'active' : ''}" data-action="filter-decks-subject" data-subject-id="${this._escapeHtml(s.id)}" aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight">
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
    this._flushQueuedDecksForSubject = null;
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

    const appendCardsToGrid = (sid, cardsHtml, { isInitial = false, localOffset = 0 } = {}) => {
      const grid = gridMap.get(sid) || container.querySelector(`.decks-grid[data-subject-grid="${this._escapeCssAttr(sid)}"]`);
      if (!grid || !cardsHtml.length) return localOffset;
      const tempWrap = document.createElement('div');
      tempWrap.innerHTML = cardsHtml.join('');
      const frag = document.createDocumentFragment();
      let idx = localOffset;
      Array.from(tempWrap.children).forEach((cardEl) => {
        this._addDeckReorderHandle(cardEl);
        const delayMs = isInitial ? Math.min(idx * 18, 90) : 0;
        idx++;
        cardEl.style.setProperty('--bank-float-delay', `${delayMs}ms`);
        if (isInitial && idx <= 9) {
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
      return idx;
    };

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
        globalLocalIdx = appendCardsToGrid(sid, cardsHtml, { isInitial, localOffset: globalLocalIdx });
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

    // Allow expanding a reordered/collapsed subject to flush any lazy-queued decks immediately without waiting for the bottom sentinel.
    this._flushQueuedDecksForSubject = (targetSubjectId) => {
      if (seq !== this._renderSeq.decks || renderedDeckIdx >= expandedDeckQueue.length) return 0;
      const matched = [];
      for (let i = expandedDeckQueue.length - 1; i >= renderedDeckIdx; i--) {
        if (expandedDeckQueue[i].subjectId === targetSubjectId) {
          matched.push(expandedDeckQueue[i].html);
          expandedDeckQueue.splice(i, 1);
        }
      }
      if (!matched.length) return 0;
      matched.reverse();
      appendCardsToGrid(targetSubjectId, matched, { isInitial: false });
      if (renderedDeckIdx >= expandedDeckQueue.length) {
        this._disconnectDecksObservers();
        this._resumeDecksInfiniteScroll = null;
        this._flushQueuedDecksForSubject = null;
        removeSentinel();
      }
      return matched.length;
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
    const body = document.getElementById(`subject-body-${subjectId}`)
      || document.querySelector?.(`#decks-list-container .subject-group[data-subject-id="${this._escapeCssAttr(subjectId)}"] .subject-group-body`);
    if (body) {
      const isCollapsed = this.collapsedSubjectIds.has(subjectId);
      const groupEl = body.closest?.('.subject-group') || body.parentElement;
      if (!isCollapsed && groupEl) {
        groupEl.classList?.remove('collapsed');
        this._settleReorderedGroup(groupEl);
      }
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
            this._addDeckReorderHandle(cardEl);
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
      if (!isCollapsed && typeof this._flushQueuedDecksForSubject === 'function') {
        this._flushQueuedDecksForSubject(subjectId);
      }
      const header = groupEl?.querySelector('.subject-group-header');
      if (header) header.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
      const btn = groupEl?.querySelector('.subject-collapse-btn');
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
