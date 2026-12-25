export const modalsModule = {
  _modalFocusStack: [],
  _modalTrapBound: false,
  _resolveConfirmDialog: null,
  _portaledDropdownMenus: null,
  _activePortalDropdownWrap: null,
  _portalRepositionRafId: null,
  _portalRepositionPending: null,

  ensureModalMounted(modalId) {
    if (!modalId || typeof document === 'undefined') return null;
    let modalEl = document.getElementById(modalId);
    if (modalEl) {
      this._wireMountedModal(modalEl);
      return modalEl;
    }
    const tpl = document.getElementById(`tpl-${modalId}`);
    if (!tpl) return null;
    const frag = tpl.content
      ? tpl.content.cloneNode(true)
      : (typeof this.createSafeFragment === 'function' ? this.createSafeFragment(tpl.innerHTML || '') : null);
    if (!frag) return null;
    const anchor = document.getElementById('modal-confirm-dialog');
    const parent = (anchor && anchor.parentNode) || document.body;
    if (!parent) return null;
    if (anchor && anchor.parentNode === parent) {
      parent.insertBefore(frag, anchor);
    } else {
      parent.appendChild(frag);
    }
    modalEl = document.getElementById(modalId);
    if (modalEl) {
      this._wireMountedModal(modalEl);
    }
    return modalEl;
  },

  _wireMountedModal(modalEl) {
    if (!modalEl) return;
    if (modalEl.dataset && modalEl.dataset.wired === '1') return;
    if (modalEl.dataset) modalEl.dataset.wired = '1';
    if (typeof this.initNumberSteppers === 'function') {
      this.initNumberSteppers(modalEl);
    }
    if (modalEl.id === 'modal-edit-card' && typeof this.initCardEditImagePaste === 'function') {
      this.initCardEditImagePaste();
    }
  },

  _getModalCyberDropdownMenu(wrap) {
    if (!wrap) return null;
    if (wrap._portaledCyberMenu) return wrap._portaledCyberMenu;
    return typeof wrap.querySelector === 'function' ? wrap.querySelector('.cyber-dropdown-menu') : null;
  },

  _resetModalCyberDropdownMenu(target) {
    if (!target) return;
    const isMenu = Boolean(
      target._portalOriginWrap ||
      (target.classList && typeof target.classList.contains === 'function' && target.classList.contains('cyber-dropdown-menu'))
    );
    const wrap = isMenu ? (target._portalOriginWrap || null) : target;
    const menu = isMenu ? target : this._getModalCyberDropdownMenu(wrap);

    if (wrap) {
      if (wrap.classList && typeof wrap.classList.remove === 'function') {
        wrap.classList.remove('modal-fixed-dd', 'dropup');
      }
      delete wrap._portaledCyberMenu;
      if (this._activePortalDropdownWrap === wrap) {
        this._activePortalDropdownWrap = null;
        this._cancelPortalDropdownReposition();
      }
    }

    if (!menu) return;

    if (menu.classList && typeof menu.classList.remove === 'function') {
      menu.classList.remove('cyber-dropdown-menu-portal', 'open', 'dropup');
    }

    const originParent = menu._portalOriginParent || wrap;
    const nextSibling = menu._portalNextSibling || null;
    if (originParent && menu.parentNode !== originParent && menu.parentElement !== originParent) {
      if (nextSibling && (nextSibling.parentNode === originParent || nextSibling.parentElement === originParent) && typeof originParent.insertBefore === 'function') {
        originParent.insertBefore(menu, nextSibling);
      } else if (typeof originParent.appendChild === 'function') {
        originParent.appendChild(menu);
      }
    }
    delete menu._portalOriginWrap;
    delete menu._portalOriginParent;
    delete menu._portalNextSibling;
    delete menu._portalMetrics;
    if (this._portaledDropdownMenus instanceof Set) {
      this._portaledDropdownMenus.delete(menu);
    }

    if (!menu.style) return;
    if (typeof menu.style.removeProperty === 'function') {
      menu.style.removeProperty('top');
      menu.style.removeProperty('bottom');
      menu.style.removeProperty('left');
      menu.style.removeProperty('right');
      menu.style.removeProperty('max-height');
      menu.style.removeProperty('max-width');
      menu.style.removeProperty('animation');
    } else {
      menu.style.top = '';
      menu.style.bottom = '';
      menu.style.left = '';
      menu.style.right = '';
      menu.style.maxHeight = '';
      menu.style.maxWidth = '';
      menu.style.animation = '';
    }
    menu.style.width = '100%';
    menu.style.minWidth = '100%';
  },

  _cancelPortalDropdownReposition() {
    if (this._portalRepositionRafId !== null && this._portalRepositionRafId !== undefined) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(this._portalRepositionRafId);
      }
      this._portalRepositionRafId = null;
    }
    this._portalRepositionPending = null;
  },

  _schedulePortalDropdownReposition(wrap = null, { scrollContainer = null, forceMeasure = false } = {}) {
    const targetWrap = wrap || this._activePortalDropdownWrap;
    if (!targetWrap || !targetWrap.classList || !targetWrap.classList.contains('open')) {
      if (!targetWrap || targetWrap === this._activePortalDropdownWrap) {
        this._activePortalDropdownWrap = null;
        this._cancelPortalDropdownReposition();
      }
      return false;
    }
    const prev = this._portalRepositionPending;
    this._portalRepositionPending = {
      wrap: targetWrap,
      scrollContainer: scrollContainer || (prev && prev.wrap === targetWrap ? prev.scrollContainer : null),
      forceMeasure: Boolean(forceMeasure || (prev && prev.wrap === targetWrap && prev.forceMeasure))
    };

    const flush = () => {
      this._portalRepositionRafId = null;
      const pending = this._portalRepositionPending;
      this._portalRepositionPending = null;
      if (!pending || !pending.wrap || !pending.wrap.classList || !pending.wrap.classList.contains('open')) {
        return;
      }
      const openWrap = pending.wrap;
      const trigger = typeof openWrap.querySelector === 'function' ? openWrap.querySelector('.cyber-dropdown-trigger') : null;
      if (!trigger || typeof trigger.getBoundingClientRect !== 'function') return;

      // Single read phase: trigger rect (and scroll container rect if scrolling inside modal-body)
      const trigRect = trigger.getBoundingClientRect();
      const sc = pending.scrollContainer;
      if (sc && typeof sc.getBoundingClientRect === 'function') {
        const bodyRect = sc.getBoundingClientRect();
        if (trigRect.bottom <= bodyRect.top + 4 || trigRect.top >= bodyRect.bottom - 4) {
          if (typeof this.closeAllCyberDropdowns === 'function') this.closeAllCyberDropdowns();
          this._resetModalCyberDropdownMenu(openWrap);
          return;
        }
      }
      this._positionModalCyberDropdown(openWrap, {
        forceMeasure: pending.forceMeasure,
        triggerRect: trigRect
      });
    };

    if (typeof requestAnimationFrame === 'function') {
      if (this._portalRepositionRafId === null || this._portalRepositionRafId === undefined) {
        this._portalRepositionRafId = requestAnimationFrame(flush);
      }
    } else {
      flush();
    }
    return true;
  },

  _resetAllModalCyberDropdownMenus() {
    this._activePortalDropdownWrap = null;
    this._cancelPortalDropdownReposition();
    if (this._portaledDropdownMenus instanceof Set && this._portaledDropdownMenus.size > 0) {
      Array.from(this._portaledDropdownMenus).forEach((menu) => {
        this._resetModalCyberDropdownMenu(menu);
      });
    }
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
    document.querySelectorAll('body > .cyber-dropdown-menu, .cyber-dropdown-menu.cyber-dropdown-menu-portal').forEach((menu) => {
      if (menu._portalOriginWrap || menu._portalOriginParent) {
        this._resetModalCyberDropdownMenu(menu);
      } else if (typeof menu.remove === 'function') {
        menu.remove();
      }
    });
    document.querySelectorAll('.cyber-dropdown.modal-fixed-dd').forEach((wrap) => {
      this._resetModalCyberDropdownMenu(wrap);
    });
  },

  _isPortalDropdownWrap(wrap) {
    if (!wrap) return false;
    if (typeof wrap.closest === 'function' && wrap.closest('.modal-box')) return true;
    return Boolean(
      wrap.dataset?.portalDropdown === 'true' ||
      (wrap.classList && typeof wrap.classList.contains === 'function' && wrap.classList.contains('portal-dropdown'))
    );
  },

  _positionModalCyberDropdown(wrap, { forceMeasure = false, triggerRect = null } = {}) {
    if (!wrap || !wrap.classList || !wrap.classList.contains('open')) return;
    if (!this._isPortalDropdownWrap(wrap)) return;
    const trigger = typeof wrap.querySelector === 'function' ? wrap.querySelector('.cyber-dropdown-trigger') : null;
    const menu = this._getModalCyberDropdownMenu(wrap);
    if (!trigger || !menu || !menu.style || typeof trigger.getBoundingClientRect !== 'function' || typeof menu.getBoundingClientRect !== 'function') {
      return;
    }

    const trigRect = triggerRect || trigger.getBoundingClientRect();
    if (!trigRect || (trigRect.width <= 0 && trigRect.height <= 0)) return;

    const bodyEl = typeof document !== 'undefined' ? document.body : null;
    let newlyPortaled = false;
    if (bodyEl && typeof bodyEl.appendChild === 'function' && menu.parentNode !== bodyEl && menu.parentElement !== bodyEl) {
      menu._portalOriginWrap = wrap;
      menu._portalOriginParent = menu.parentNode || menu.parentElement || wrap;
      menu._portalNextSibling = menu.nextSibling || null;
      bodyEl.appendChild(menu);
      newlyPortaled = true;
    } else if (!menu._portalOriginWrap) {
      menu._portalOriginWrap = wrap;
      menu._portalOriginParent = menu.parentNode || menu.parentElement || wrap;
    }
    wrap._portaledCyberMenu = menu;
    this._activePortalDropdownWrap = wrap;
    if (!(this._portaledDropdownMenus instanceof Set)) {
      this._portaledDropdownMenus = new Set();
    }
    this._portaledDropdownMenus.add(menu);

    const vw = (typeof window !== 'undefined' && window.innerWidth) ? window.innerWidth : 1024;
    const vh = (typeof window !== 'undefined' && window.innerHeight) ? window.innerHeight : 768;
    const isPortaledToBody = Boolean(bodyEl && (menu.parentNode === bodyEl || menu.parentElement === bodyEl));
    const childCount = typeof menu.childElementCount === 'number'
      ? menu.childElementCount
      : (menu.children ? menu.children.length : 0);
    const contentLen = typeof menu.innerHTML === 'string' ? menu.innerHTML.length : 0;

    const cached = menu._portalMetrics;
    const needsMeasure = Boolean(
      forceMeasure ||
      newlyPortaled ||
      !cached ||
      cached.vw !== vw ||
      cached.vh !== vh ||
      cached.isPortaledToBody !== isPortaledToBody ||
      cached.childCount !== childCount ||
      cached.contentLen !== contentLen ||
      Math.abs(cached.trigWidth - trigRect.width) > 0.5
    );

    let naturalHeight;
    let menuWidth;
    let originLeft;
    let originTop;

    if (needsMeasure) {
      wrap.classList.add('modal-fixed-dd');
      if (menu.classList && typeof menu.classList.add === 'function') {
        menu.classList.add('cyber-dropdown-menu-portal', 'open');
      }
      menu.style.animation = 'none';
      menu.style.maxHeight = '280px';
      menu.style.width = `${trigRect.width}px`;
      menu.style.minWidth = `${trigRect.width}px`;
      menu.style.maxWidth = `${Math.max(trigRect.width, Math.min(340, vw - 16))}px`;
      menu.style.top = '0px';
      menu.style.bottom = 'auto';
      menu.style.left = '0px';
      menu.style.right = 'auto';

      const cbRect = menu.getBoundingClientRect();
      naturalHeight = cbRect.height || menu.scrollHeight || 180;
      menuWidth = cbRect.width || trigRect.width;
      originLeft = isPortaledToBody ? 0 : (cbRect.left || 0);
      originTop = isPortaledToBody ? 0 : (cbRect.top || 0);
      menu._portalMetrics = {
        naturalHeight,
        menuWidth,
        originLeft,
        originTop,
        vw,
        vh,
        trigWidth: trigRect.width,
        childCount,
        contentLen,
        isPortaledToBody
      };
    } else {
      naturalHeight = cached.naturalHeight;
      menuWidth = cached.menuWidth;
      originLeft = cached.originLeft;
      originTop = cached.originTop;
    }

    const spaceBelow = vh - trigRect.bottom - 12;
    const spaceAbove = trigRect.top - 12;
    const shouldDropUp = spaceBelow < naturalHeight && spaceAbove > spaceBelow;

    let targetTop;
    let maxH;
    if (shouldDropUp) {
      if (!wrap.classList.contains('dropup')) wrap.classList.add('dropup');
      if (menu.classList && !menu.classList.contains('dropup')) menu.classList.add('dropup');
      maxH = Math.min(280, Math.max(96, spaceAbove - 6));
      const finalH = Math.min(naturalHeight, maxH);
      targetTop = Math.max(8, trigRect.top - 6 - finalH);
    } else {
      if (wrap.classList.contains('dropup')) wrap.classList.remove('dropup');
      if (menu.classList && menu.classList.contains('dropup')) menu.classList.remove('dropup');
      maxH = Math.min(280, Math.max(96, spaceBelow - 6));
      targetTop = trigRect.bottom + 6;
    }

    let targetLeft = wrap.classList.contains('align-right')
      ? (trigRect.right - menuWidth)
      : trigRect.left;
    targetLeft = Math.max(8, Math.min(vw - menuWidth - 8, targetLeft));

    menu.style.maxHeight = `${maxH}px`;
    menu.style.left = `${targetLeft - originLeft}px`;
    menu.style.top = `${targetTop - originTop}px`;
  },

  _toggleModalCyberDropdownById(wrapId, e) {
    if (this._inModalDropdownToggle) return;
    this._inModalDropdownToggle = true;
    try {
      const wrap = typeof wrapId === 'string'
        ? (typeof document !== 'undefined' && typeof document.getElementById === 'function' ? document.getElementById(wrapId) : null)
        : wrapId;
      this._resetAllModalCyberDropdownMenus();
      this._toggleCyberDropdownById(wrapId, e);
      if (wrap && wrap.classList && wrap.classList.contains('open')) {
        this._positionModalCyberDropdown(wrap);
      } else if (wrap) {
        this._resetModalCyberDropdownMenu(wrap);
      }
    } finally {
      this._inModalDropdownToggle = false;
    }
  },

  _getModalFocusableElements(modalEl) {
    if (!modalEl || typeof modalEl.querySelectorAll !== 'function') return [];
    const selector = 'button:not([disabled]):not([tabindex="-1"]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const candidates = Array.from(modalEl.querySelectorAll(selector));
    return candidates.filter((node) => {
      if (!node || node.disabled) return false;
      if (node.classList && node.classList.contains('is-hidden')) return false;
      if (node.style && (node.style.display === 'none' || node.style.visibility === 'hidden')) return false;
      if (typeof node.closest === 'function') {
        const hiddenAncestor = node.closest('[hidden], .is-hidden, [style*="display: none"], [style*="display:none"]');
        if (hiddenAncestor && hiddenAncestor !== modalEl) return false;
      }
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        try {
          const cs = window.getComputedStyle(node);
          if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
        } catch (_) {}
      }
      return true;
    });
  },

  _handleModalFocusTrap(e) {
    if (!e || e.key !== 'Tab') return;
    let activeModal = null;
    if (Array.isArray(this._modalFocusStack)) {
      for (let i = this._modalFocusStack.length - 1; i >= 0; i--) {
        const entry = this._modalFocusStack[i];
        if (entry && entry.modal && entry.modal.classList && entry.modal.classList.contains('show')) {
          activeModal = entry.modal;
          break;
        }
      }
    }
    if (!activeModal && typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
      const openModals = Array.from(document.querySelectorAll('.modal-overlay.show, .modal-overlay.active'));
      if (openModals.length > 0) activeModal = openModals[openModals.length - 1];
    }
    if (!activeModal) return;

    const focusables = this._getModalFocusableElements(activeModal);
    if (focusables.length === 0) {
      e.preventDefault();
      const box = (typeof activeModal.querySelector === 'function' && activeModal.querySelector('.modal-box, .lightbox-content')) || activeModal;
      if (box && typeof box.focus === 'function') {
        try { box.focus({ preventScroll: true }); } catch (_) { box.focus(); }
      }
      return;
    }

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const openModalDd = typeof activeModal.querySelector === 'function' ? activeModal.querySelector('.cyber-dropdown.open') : null;
    const openPortaledMenu = openModalDd ? openModalDd._portaledCyberMenu : null;
    const isInside = activeEl && (
      (typeof activeModal.contains === 'function' ? activeModal.contains(activeEl) : focusables.includes(activeEl)) ||
      Boolean(openPortaledMenu && typeof openPortaledMenu.contains === 'function' && openPortaledMenu.contains(activeEl))
    );

    if (e.shiftKey) {
      if (!isInside || activeEl === first) {
        e.preventDefault();
        if (typeof last.focus === 'function') {
          try { last.focus({ preventScroll: true }); } catch (_) { last.focus(); }
        }
      }
    } else if (!isInside || activeEl === last) {
      e.preventDefault();
      if (typeof first.focus === 'function') {
        try { first.focus({ preventScroll: true }); } catch (_) { first.focus(); }
      }
    }
  },

  _showModal(modal) {
    const el = typeof modal === 'string'
      ? (this.ensureModalMounted(modal) || document.getElementById(modal))
      : modal;
    if (!el) return;
    el.style.removeProperty('display');
    el.style.removeProperty('opacity');
    el.style.removeProperty('visibility');
    el.style.removeProperty('pointer-events');
    if (typeof el.getAttribute === 'function' && typeof el.setAttribute === 'function') {
      if (!el.getAttribute('role')) el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
    }

    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const isTriggerInside = activeEl && typeof el.contains === 'function' && el.contains(activeEl);
    const trigger = (activeEl && activeEl !== document.body && !isTriggerInside) ? activeEl : null;

    if (!Array.isArray(this._modalFocusStack)) this._modalFocusStack = [];
    this._modalFocusStack = this._modalFocusStack.filter(item => item && item.modal !== el);
    this._modalFocusStack.push({ modal: el, trigger });

    if (!this._modalTrapBound && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      this._modalTrapBound = true;
      document.addEventListener('keydown', (e) => this._handleModalFocusTrap(e));
    }

    el.classList.add('show', 'active');
    document.body.classList.add('modal-open');

    const focusables = this._getModalFocusableElements(el);
    const fallbackTarget = (typeof el.querySelector === 'function' && el.querySelector('.modal-box, .lightbox-content')) || el;
    const target = focusables.length > 0 ? focusables[0] : fallbackTarget;
    if (target && typeof target.focus === 'function') {
      try { target.focus({ preventScroll: true }); } catch (_) { try { target.focus(); } catch (__) {} }
    }
  },

  _releaseSetupModalCache(modalId) {
    switch (modalId) {
      case 'modal-exam-setup':
        this._examModalCache = null;
        break;
      case 'modal-free-setup':
        this._freeModalCache = null;
        break;
      case 'modal-blind-setup':
        this._blindModalCache = null;
        break;
      case 'modal-sprint-setup':
        this._sprintModalCache = null;
        break;
      case 'modal-duplicate-scanner':
        if (typeof this._releaseDedupModalCache === 'function') {
          this._releaseDedupModalCache();
        } else {
          this._dedupModalCache = null;
        }
        break;
      default:
        break;
    }
  },

  _releaseAllSetupModalCaches() {
    this._examModalCache = null;
    this._freeModalCache = null;
    this._blindModalCache = null;
    this._sprintModalCache = null;
    if (typeof this._releaseDedupModalCache === 'function') {
      this._releaseDedupModalCache();
    } else {
      this._dedupModalCache = null;
    }
  },

  _closeModal(modal) {
    if (!modal) {
      this.closeAllModals();
      return;
    }
    const el = typeof modal === 'string' ? document.getElementById(modal) : modal;
    let restoreTrigger = null;
    if (el) {
      if (typeof el.querySelectorAll === 'function' && el.querySelectorAll('.cyber-dropdown.open').length > 0 && typeof this.closeAllCyberDropdowns === 'function') {
        this.closeAllCyberDropdowns();
      }
      this._resetAllModalCyberDropdownMenus();
      el.classList.remove('show', 'active');
      el.style.removeProperty('display');
      el.style.removeProperty('opacity');
      el.style.removeProperty('visibility');
      el.style.removeProperty('pointer-events');
      if (Array.isArray(this._modalFocusStack)) {
        const idx = this._modalFocusStack.findIndex(item => item && item.modal === el);
        if (idx !== -1) {
          restoreTrigger = this._modalFocusStack[idx].trigger || null;
          this._modalFocusStack.splice(idx, 1);
        }
      }
    }
    if (document.querySelectorAll('.modal-overlay.show').length === 0) {
      document.body.classList.remove('modal-open');
    }
    if (restoreTrigger && typeof restoreTrigger.focus === 'function' && restoreTrigger.isConnected !== false) {
      try { restoreTrigger.focus({ preventScroll: true }); } catch (_) { try { restoreTrigger.focus(); } catch (__) {} }
    }
    if (el && el.id === 'modal-edit-card' && this._stagedEditMediaIds instanceof Set && this._stagedEditMediaIds.size > 0 && typeof this.cleanupStagedEditMedia === 'function') {
      this.cleanupStagedEditMedia();
    }
    if (el && el.id) {
      this._releaseSetupModalCache(el.id);
    }
  },

  closeAllModals() {
    if (typeof this._resolveConfirmDialog === 'function') {
      const resolver = this._resolveConfirmDialog;
      this._resolveConfirmDialog = null;
      resolver(false);
    }
    const stack = Array.isArray(this._modalFocusStack) ? this._modalFocusStack : [];
    const bottomTrigger = stack.length > 0 ? (stack[0].trigger || null) : null;
    this._modalFocusStack = [];

    const wasCompletionOpen = document.getElementById('modal-session-complete')?.classList.contains('show');
    if (typeof this.closeAllCyberDropdowns === 'function') {
      this.closeAllCyberDropdowns();
    }
    this._resetAllModalCyberDropdownMenus();
    document.querySelectorAll('.modal-overlay').forEach(m => {
      m.classList.remove('show', 'active');
      m.style.removeProperty('display');
      m.style.removeProperty('opacity');
      m.style.removeProperty('visibility');
      m.style.removeProperty('pointer-events');
    });
    document.body.classList.remove('modal-open');
    this._releaseAllSetupModalCaches();
    if (this._stagedEditMediaIds instanceof Set && this._stagedEditMediaIds.size > 0 && typeof this.cleanupStagedEditMedia === 'function') {
      this.cleanupStagedEditMedia();
    }
    this._batteryAnimToken = (this._batteryAnimToken || 0) + 1;
    if (this._batteryCountTimer) {
      clearInterval(this._batteryCountTimer);
      this._batteryCountTimer = null;
    }
    if (this._batterySegTimer) {
      clearInterval(this._batterySegTimer);
      this._batterySegTimer = null;
    }
    const resultContainer = document.getElementById('result-battery-container');
    if (resultContainer) {
      resultContainer.classList.remove('charged', 'overcharged');
      const segments = resultContainer.querySelectorAll('.pixel-battery-segment');
      segments.forEach(s => s.classList.remove('active', 'high', 'next-charging', 'unstable-pulse', 'reverse-wave'));
    }
    const modalBox = document.querySelector('#modal-session-complete .modal-box');
    if (modalBox) {
      modalBox.classList.remove('overcharged-pulse');
    }
    this._isCompletingSession = false;

    if (wasCompletionOpen && this.currentView === 'study') {
      this.navigateTo('decks');
    } else if (bottomTrigger && typeof bottomTrigger.focus === 'function' && bottomTrigger.isConnected !== false) {
      try { bottomTrigger.focus({ preventScroll: true }); } catch (_) { try { bottomTrigger.focus(); } catch (__) {} }
    }
  },

  openConfirmDialog({
    title = 'Xác nhận thao tác',
    message = '',
    confirmText = 'Xác nhận',
    cancelText = 'Hủy',
    danger = false,
    copyText = null,
    hideCancel = false
  } = {}) {
    if (typeof this._resolveConfirmDialog === 'function') {
      const prevResolve = this._resolveConfirmDialog;
      this._resolveConfirmDialog = null;
      prevResolve(false);
    }

    let modal = document.getElementById('modal-confirm-dialog');
    if (!modal && typeof document !== 'undefined' && document.body) {
      modal = document.createElement('div');
      modal.id = 'modal-confirm-dialog';
      modal.className = 'modal-overlay modal-confirm-stack';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'confirm-dialog-title');
      modal.innerHTML = `
        <div class="modal-box confirm-dialog-box modal-box--md" tabindex="-1">
          <div class="modal-header modal-header--compact">
            <h3 id="confirm-dialog-title" class="modal-title modal-title--compact">Xác nhận thao tác</h3>
            <button type="button" id="btn-confirm-dialog-close" class="icon-btn" aria-label="Đóng hộp thoại xác nhận">✕</button>
          </div>
          <div class="modal-body modal-body--compact">
            <p id="confirm-dialog-message" class="modal-message-copy"></p>
            <textarea id="confirm-dialog-copy-area" class="form-control u-mt-12px u-ff-font-mono u-fs-0-82rem is-hidden" rows="6" readonly></textarea>
          </div>
          <div class="modal-footer modal-footer--end">
            <button type="button" id="btn-confirm-dialog-cancel" class="btn btn-secondary">Hủy</button>
            <button type="button" id="btn-confirm-dialog-ok" class="btn btn-primary">Xác nhận</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    if (!modal) return Promise.resolve(false);

    const titleEl = document.getElementById('confirm-dialog-title');
    const msgEl = document.getElementById('confirm-dialog-message');
    const copyArea = document.getElementById('confirm-dialog-copy-area');
    const okBtn = document.getElementById('btn-confirm-dialog-ok');
    const cancelBtn = document.getElementById('btn-confirm-dialog-cancel');
    const closeBtn = document.getElementById('btn-confirm-dialog-close');

    if (titleEl) titleEl.textContent = title;
    if (msgEl) msgEl.textContent = message;
    if (copyArea) {
      if (copyText !== null && copyText !== undefined) {
        copyArea.value = String(copyText);
        copyArea.style.display = 'block';
      } else {
        copyArea.value = '';
        copyArea.style.display = 'none';
      }
    }
    if (okBtn) {
      okBtn.textContent = confirmText;
      okBtn.classList.toggle('btn-danger-solid', Boolean(danger));
    }
    if (cancelBtn) {
      cancelBtn.textContent = cancelText;
      cancelBtn.style.display = hideCancel ? 'none' : '';
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        this._resolveConfirmDialog = null;
        this._closeModal(modal);
        resolve(Boolean(result));
      };
      this._resolveConfirmDialog = finish;

      if (okBtn) okBtn.onclick = () => finish(true);
      if (cancelBtn) cancelBtn.onclick = () => finish(false);
      if (closeBtn) closeBtn.onclick = () => finish(false);

      this._showModal(modal);
      if (copyArea && copyText !== null && copyText !== undefined && typeof copyArea.select === 'function') {
        try { copyArea.focus(); copyArea.select(); } catch (_) {}
      }
    });
  },

  getMonoSvg(key, customClass = 'mono-icon') {
    const k = (key || '').toLowerCase().trim();
    const svgs = {
      book: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>`,
      math: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.17 21.17A2 2 0 0 1 19.76 22H4a2 2 0 0 1-2-2V4.24a2 2 0 0 1 .83-1.63L21.17 21.17z"></path><line x1="2" y1="12" x2="6" y2="12"></line><line x1="2" y1="17" x2="11" y2="17"></line></svg>`,
      flask: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2v7.31L4.65 19.01A2 2 0 0 0 6.38 22h11.24a2 2 0 0 0 1.73-2.99L14 9.31V2"></path><line x1="8.5" y1="2" x2="15.5" y2="2"></line><line x1="7" y1="16" x2="17" y2="16"></line></svg>`,
      dna: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 15 6-6"></path><path d="m9 22 3-3"></path><path d="m2 9 3-3"></path><path d="m15 2 3 3"></path><path d="m15 9 6 6"></path><path d="M7 12a5 5 0 0 1 5-5"></path><path d="M12 17a5 5 0 0 1 5-5"></path></svg>`,
      code: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"></polyline><polyline points="8 6 2 12 8 18"></polyline></svg>`,
      globe: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>`,
      landmark: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="22" x2="21" y2="22"></line><line x1="6" y1="18" x2="6" y2="11"></line><line x1="10" y1="18" x2="10" y2="11"></line><line x1="14" y1="18" x2="14" y2="11"></line><line x1="18" y1="18" x2="18" y2="11"></line><polygon points="12 2 20 7 4 7 12 2"></polygon></svg>`,
      scale: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 16l3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1z"></path><path d="M2 16l3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1z"></path><path d="M7 21h10"></path><path d="M12 3v18"></path><path d="M3 7h18"></path></svg>`,
      palette: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.563-2.512 5.563-5.563C22 6.5 17.5 2 12 2z"></path><circle cx="7.5" cy="11.5" r=".75" fill="currentColor"></circle><circle cx="10.5" cy="7.5" r=".75" fill="currentColor"></circle><circle cx="14.5" cy="7.5" r=".75" fill="currentColor"></circle><circle cx="16.5" cy="11.5" r=".75" fill="currentColor"></circle></svg>`,
      music: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>`,
      brain: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 4.44-5.04z"></path><path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-4.44-5.04z"></path></svg>`,
      pulse: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>`,
      chart: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line></svg>`,
      rocket: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"></path><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"></path><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"></path><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"></path></svg>`,
      zap: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>`,
      flame: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 3z"></path></svg>`,
      bulb: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="9" y1="18" x2="15" y2="18"></line><line x1="10" y1="22" x2="14" y2="22"></line><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"></path></svg>`,
      target: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><circle cx="12" cy="12" r="6"></circle><circle cx="12" cy="12" r="2"></circle></svg>`,
      trophy: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"></path><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"></path><path d="M4 22h16"></path><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"></path><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"></path><path d="M18 2H6v7a6 6 0 0 0 12 0V2z"></path></svg>`,
      star: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>`,
      folder: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>`,
      flower: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22v-8"></path><path d="M9 14c-3 0-5-2-5-5 4 0 5 3 5 5z"></path><path d="M15 11c3 0 5-2 5-5-4 0-5 3-5 5z"></path></svg>`,
      plus: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>`,
      tag: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>`,
      settings: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>`,
      trash: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`,
      edit: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"></path></svg>`,
      search: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>`,
      cards: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="16" height="14" rx="2" ry="2"></rect><path d="M6 3h12a2 2 0 0 1 2 2v12"></path></svg>`,
      copy: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect></svg>`,
      eye: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`,
      shuffle: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"></polyline><line x1="4" y1="20" x2="21" y2="3"></line><polyline points="21 16 21 21 16 21"></polyline><line x1="15" y1="15" x2="21" y2="21"></line><line x1="4" y1="4" x2="9" y2="9"></line></svg>`,
      flag: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg>`,
      check: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`,
      warning: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`,
      'alert-circle': `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`,
      'x-circle': `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`,
      info: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>`,
      crosshair: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="22" y1="12" x2="18" y2="12"></line><line x1="6" y1="12" x2="2" y2="12"></line><line x1="12" y1="6" x2="12" y2="2"></line><line x1="12" y1="22" x2="12" y2="18"></line></svg>`,
      clock: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>`,
      calendar: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>`,
      numeric: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="9" x2="20" y2="9"></line><line x1="4" y1="15" x2="20" y2="15"></line><line x1="10" y1="3" x2="8" y2="21"></line><line x1="16" y1="3" x2="14" y2="21"></line></svg>`,
      arrowLeft: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>`,
      arrowRight: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>`,
      ban: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line></svg>`,
      inbox: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"></polyline><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path></svg>`,
      image: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>`,
      'chevron-right': `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>`,
      'chevron-down': `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>`,
      'chevron-up': `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"></polyline></svg>`,
      refresh: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"></path><polyline points="21 3 21 9 15 9"></polyline></svg>`,
      tree: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 6 10 10 10 5 17 19 17 14 10 18 10 12 2"></polygon><line x1="12" y1="17" x2="12" y2="22"></line></svg>`,
      gargantua: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4" fill="currentColor"></circle><ellipse cx="12" cy="12" rx="10" ry="3.8" transform="rotate(-18 12 12)"></ellipse></svg>`,
      blackhole: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4" fill="currentColor"></circle><ellipse cx="12" cy="12" rx="10" ry="3.8" transform="rotate(-18 12 12)"></ellipse></svg>`,
      cat: `<svg class="${customClass}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9V4l4 3h6l4-3v5a7 7 0 0 1-14 0Z"></path><circle cx="9.5" cy="12" r=".75" fill="currentColor"></circle><circle cx="14.5" cy="12" r=".75" fill="currentColor"></circle></svg>`
    };
    return svgs[k] || svgs.book;
  },

  renderEmptyState({ icon = 'inbox', title = '', desc = '', actions = [], compact = false, extraClass = '' } = {}) {
    const classes = ['empty-state'];
    if (compact) classes.push('empty-state--compact');
    if (extraClass) classes.push(extraClass);
    const actionsHtml = Array.isArray(actions) && actions.length > 0
      ? `<div class="empty-state-actions">${actions.map(a => {
          const variant = a.variant || 'primary';
          const idAttr = a.id ? ` id="${this._escapeHtml(a.id)}"` : '';
          let actionAttrs = '';
          if (a.action) {
            actionAttrs += ` data-action="${this._escapeHtml(a.action)}"`;
            if (a.attrs && typeof a.attrs === 'object') {
              for (const [k, v] of Object.entries(a.attrs)) {
                if (v !== undefined && v !== null) {
                  actionAttrs += ` ${this._escapeHtml(k)}="${this._escapeHtml(String(v))}"`;
                }
              }
            }
          } else if (a.onclick) {
            const raw = String(a.onclick);
            if (raw.includes('resetBankFilters')) {
              actionAttrs = ' data-action="reset-bank-filters"';
            } else if (raw.includes('filterDashboardDecks')) {
              const m = raw.match(/filterDashboardDecks\(['"]([^'"]*)['"]\)/);
              actionAttrs = ` data-action="filter-dashboard-decks" data-subject-id="${this._escapeHtml(m ? m[1] : 'all')}"`;
            } else {
              const navMatch = raw.match(/navigateTo\(['"]([^'"]+)['"](?:,\s*\{\s*subjectId:\s*['"]([^'"]*)['"]\s*\})?\)/);
              if (navMatch) {
                actionAttrs = ` data-action="navigate" data-view="${this._escapeHtml(navMatch[1])}"`;
                if (navMatch[2]) actionAttrs += ` data-subject-id="${this._escapeHtml(navMatch[2])}"`;
              }
            }
          }
          return `<button type="button"${idAttr} class="btn btn-${variant}"${actionAttrs}>${this._escapeHtml(a.label || '')}</button>`;
        }).join('')}</div>`
      : '';
    return `
      <div class="${classes.join(' ')}">
        <div class="empty-state-icon" aria-hidden="true">${this.getMonoSvg(icon, 'mono-icon')}</div>
        ${title ? `<h3 class="empty-state-title">${this._escapeHtml(title)}</h3>` : ''}
        ${desc ? `<p class="empty-state-desc">${this._escapeHtml(desc)}</p>` : ''}
        ${actionsHtml}
      </div>
    `;
  },

  async withButtonLoading(btn, asyncFn, loadingText = 'Đang xử lý...') {
    const el = typeof btn === 'string' ? document.querySelector(btn) : btn;
    if (!el) return await asyncFn();
    if (el.dataset?.loading === 'true' || el.disabled || (typeof el.getAttribute === 'function' && el.getAttribute('aria-busy') === 'true')) {
      return undefined;
    }
    const prevHtml = el.innerHTML;
    if (el.dataset) el.dataset.loading = 'true';
    el.disabled = true;
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-busy', 'true');
    if (el.classList && typeof el.classList.add === 'function') el.classList.add('is-loading');
    el.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span><span>${this._escapeHtml(loadingText)}</span>`;
    try {
      return await asyncFn();
    } finally {
      el.innerHTML = prevHtml;
      el.disabled = false;
      if (typeof el.removeAttribute === 'function') el.removeAttribute('aria-busy');
      if (el.dataset) delete el.dataset.loading;
      if (el.classList && typeof el.classList.remove === 'function') el.classList.remove('is-loading');
    }
  },

  _handleRoleButtonKey(e) {
    if (!e || !e.target || typeof e.target.closest !== 'function') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const isInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable;
    if (isInput) return;
    const roleBtn = e.target.closest('[role="button"][tabindex="0"]');
    if (!roleBtn) return;
    if (e.target !== roleBtn && e.target.closest('button, a, input, textarea, select')) return;

    const isEnter = e.key === 'Enter';
    const isSpace = e.key === ' ' || e.code === 'Space';
    if (e.type === 'keydown') {
      if (isEnter) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof e.stopPropagation === 'function') e.stopPropagation();
        if (typeof roleBtn.click === 'function') roleBtn.click();
      } else if (isSpace) {
        if (typeof e.preventDefault === 'function') e.preventDefault();
        if (typeof e.stopPropagation === 'function') e.stopPropagation();
      }
    } else if (e.type === 'keyup' && isSpace) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
      if (typeof roleBtn.click === 'function') roleBtn.click();
    }
  },

  renderSubjectIcon(iconOrKey, customClass = 'mono-icon') {
    if (!iconOrKey) return this.getMonoSvg('book', customClass);
    const str = String(iconOrKey).trim();
    const knownKeys = ['book', 'math', 'flask', 'dna', 'code', 'globe', 'landmark', 'scale', 'palette', 'music', 'brain', 'pulse', 'chart', 'rocket', 'zap', 'flame', 'bulb', 'target', 'trophy', 'star', 'folder', 'flower', 'plus', 'tag', 'settings', 'trash', 'edit', 'search', 'cards', 'copy', 'eye', 'shuffle', 'inbox'];
    if (knownKeys.includes(str.toLowerCase())) {
      return this.getMonoSvg(str, customClass);
    }
    const emojiMap = {
      '\u{1F4DA}': 'book', '\u{1F4D6}': 'book', '\u{1F4D5}': 'book',
      '\u{1F4D0}': 'math', '\u{1F4CF}': 'math', '\u{1F522}': 'math',
      '\u{1F9EA}': 'flask', '\u{2697}': 'flask',
      '\u{1F9EC}': 'dna', '\u{1F52C}': 'dna',
      '\u{1F4BB}': 'code', '\u{1F5A5}': 'code', '\u{2328}': 'code',
      '\u{1F310}': 'globe', '\u{1F30D}': 'globe', '\u{1F30E}': 'globe', '\u{1F30F}': 'globe',
      '\u{1F3DB}': 'landmark',
      '\u{2696}': 'scale',
      '\u{1F3A8}': 'palette',
      '\u{1F3B5}': 'music', '\u{1F3B6}': 'music',
      '\u{1F9E0}': 'brain',
      '\u{1FA7A}': 'pulse', '\u{2764}': 'pulse',
      '\u{1F4CA}': 'chart', '\u{1F4C8}': 'chart', '\u{1F4C9}': 'chart', '\u{1F4B0}': 'chart',
      '\u{1F680}': 'rocket',
      '\u{26A1}': 'zap',
      '\u{1F525}': 'flame',
      '\u{1F4A1}': 'bulb',
      '\u{1F3AF}': 'target',
      '\u{1F3C6}': 'trophy', '\u{1F947}': 'trophy',
      '\u{1F31F}': 'star', '\u{2B50}': 'star', '\u{2728}': 'star',
      '\u{1F4C1}': 'folder', '\u{1F4C2}': 'folder',
      '\u{1F940}': 'flower', '\u{1F338}': 'flower', '\u{1F339}': 'flower', '\u{1F331}': 'flower', '\u{1F33F}': 'flower',
      '\u{2795}': 'plus',
      '\u{1F3F7}': 'tag',
      '\u{2699}': 'settings',
      '\u{1F5D1}': 'trash',
      '\u{270F}': 'edit',
      '\u{1F50D}': 'search',
      '\u{1F3B4}': 'cards',
      '\u{1F4CB}': 'copy',
      '\u{1F441}': 'eye',
      '\u{1F500}': 'shuffle',
      '\u{1F4E5}': 'inbox'
    };
    for (const [em, key] of Object.entries(emojiMap)) {
      if (str.includes(em)) {
        return this.getMonoSvg(key, customClass);
      }
    }
    return this.getMonoSvg('book', customClass);
  },

  // --- TOAST NOTIFICATIONS ---
  showToast(message, type = 'info') {
    const options = (arguments.length >= 3 && arguments[2] && typeof arguments[2] === 'object') ? arguments[2] : {};
    let container = document.getElementById('app-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'app-toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    if (typeof container.setAttribute === 'function') {
      container.setAttribute('role', 'status');
      container.setAttribute('aria-live', 'polite');
      container.setAttribute('aria-atomic', 'false');
    }

    const normalizedType = (type === 'danger' || type === 'error')
      ? 'error'
      : (type === 'success' || type === 'warning' ? type : 'info');

    const hasAction = Boolean(options.actionLabel && typeof options.onAction === 'function');
    const cleanMessage = String(message || '').replace(/\p{Extended_Pictographic}/gu, '').trim();
    const duration = Number(options.duration) > 0 ? Number(options.duration) : (hasAction ? 7500 : (normalizedType === 'info' ? 2400 : 3200));

    // Same message already on screen: refresh it and restart its timer instead of stacking a duplicate
    const toastKey = `${normalizedType}|${cleanMessage}`;
    const existing = hasAction ? null : Array.from(container.children || []).find(t => t._toastKey === toastKey);
    if (existing) {
      existing.style.opacity = '';
      existing.style.transform = '';
      existing.style.transition = '';
      clearTimeout(existing._hideTimer);
      clearTimeout(existing._removeTimer);
      existing._hideTimer = setTimeout(existing._dismiss, duration);
      return;
    }

    const toast = document.createElement('div');
    toast._toastKey = toastKey;
    toast.className = `toast toast-${normalizedType}${hasAction ? ' toast-has-action' : ''}`;

    let iconSvg = this.getMonoSvg('info', 'mono-icon');
    if (normalizedType === 'success') iconSvg = this.getMonoSvg('check', 'mono-icon');
    if (normalizedType === 'warning') iconSvg = this.getMonoSvg('warning', 'mono-icon');
    if (normalizedType === 'error') iconSvg = this.getMonoSvg('alert-circle', 'mono-icon');

    toast.innerHTML = `<span class="toast-icon" aria-hidden="true">${iconSvg}</span><span class="toast-message">${this._escapeHtml(cleanMessage)}</span>`;

    toast._dismiss = () => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      toast.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
      toast._removeTimer = setTimeout(() => toast.remove(), 300);
    };
    toast._hideTimer = setTimeout(toast._dismiss, duration);

    if (hasAction) {
      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = 'toast-action-btn';
      actionBtn.textContent = String(options.actionLabel);
      const handleAction = () => {
        clearTimeout(toast._hideTimer);
        toast.remove();
        options.onAction();
      };
      if (typeof actionBtn.addEventListener === 'function') {
        actionBtn.addEventListener('click', handleAction);
      } else {
        actionBtn.onclick = handleAction;
      }
      toast.appendChild(actionBtn);
    }

    container.appendChild(toast);
  },

  showDuplicateSubjectsModal(dupGroups) {
    if (!dupGroups || dupGroups.length === 0) return;
    let modal = this.ensureModalMounted('modal-suggest-merge-subjects') || document.getElementById('modal-suggest-merge-subjects');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal-suggest-merge-subjects';
      modal.className = 'modal-overlay';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'modal-suggest-merge-subjects-title');
      modal.innerHTML = `
        <div class="modal-box modal-box--lg-compact" tabindex="-1">
          <div class="modal-header modal-header--compact">
            <h3 id="modal-suggest-merge-subjects-title" class="modal-title modal-title--compact">Gợi ý gộp môn học trùng tên</h3>
            <button type="button" class="icon-btn modal-close" aria-label="Đóng" data-action="close-modal" data-modal-id="modal-suggest-merge-subjects">✕</button>
          </div>
          <div class="modal-body modal-body--compact">
            <p id="suggest-merge-subjects-msg" class="modal-message-copy"></p>
          </div>
          <div class="modal-footer modal-footer--end">
            <button type="button" class="btn btn-secondary" data-action="close-modal" data-modal-id="modal-suggest-merge-subjects">Để riêng</button>
            <button type="button" id="btn-execute-merge-duplicate-subjects" class="btn btn-primary">Gộp ngay các môn trùng tên</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    const msgEl = document.getElementById('suggest-merge-subjects-msg');
    if (msgEl) {
      const names = dupGroups.map(g => `"${this._escapeHtml(g.name)}"`).join(', ');
      msgEl.innerHTML = `Phát hiện <b>${dupGroups.length} nhóm môn học có tên viết giống hệt nhau</b> sau khi gộp dữ liệu Backup: <b>${names}</b>.<br><br>Bạn có muốn tự động gộp các môn trùng tên này lại để các bộ thẻ nằm chung trong 1 môn học duy nhất không?`;
    }

    const execBtn = document.getElementById('btn-execute-merge-duplicate-subjects');
    if (execBtn) {
      execBtn.onclick = async () => {
        this._closeModal(modal);
        const count = await db.mergeDuplicateSubjectGroups(dupGroups);
        await Promise.all([
          this.renderDashboard(),
          this.renderDecks(),
          this.renderQuestionBank(),
          this.renderStatsView()
        ]);
        this.showToast(`Đã gộp thành công ${count} môn học trùng tên!`, 'success');
      };
    }

    this._showModal(modal);
  },

  // --- SUBJECT EMOJI & COLOR PRESETS ---
  SUBJECT_ICON_PRESETS: [
    { key: 'book', name: 'Sách giáo trình' },
    { key: 'math', name: 'Toán học & Hình học' },
    { key: 'flask', name: 'Hóa học & Thí nghiệm' },
    { key: 'dna', name: 'Sinh học & Y khoa' },
    { key: 'code', name: 'Công nghệ & Lập trình' },
    { key: 'globe', name: 'Địa lý & Quốc tế' },
    { key: 'landmark', name: 'Lịch sử & Xã hội' },
    { key: 'scale', name: 'Pháp luật & Triết học' },
    { key: 'palette', name: 'Nghệ thuật & Thiết kế' },
    { key: 'music', name: 'Âm nhạc & Nghệ thuật' },
    { key: 'brain', name: 'Tư duy & Tâm lý' },
    { key: 'pulse', name: 'Sức khỏe & Y tế' },
    { key: 'chart', name: 'Kinh tế & Thống kê' },
    { key: 'rocket', name: 'Vũ trụ & Đột phá' },
    { key: 'zap', name: 'Năng lượng & Điện tử' },
    { key: 'flame', name: 'Nhiệt huyết & Động lực' },
    { key: 'bulb', name: 'Ý tưởng & Sáng tạo' },
    { key: 'target', name: 'Mục tiêu & Trọng tâm' },
    { key: 'trophy', name: 'Thành tích & Khen thưởng' },
    { key: 'star', name: 'Ngôi sao & Xuất sắc' }
  ],
  SUBJECT_EMOJI_PRESETS: [],
  SUBJECT_COLOR_PRESETS: [],
  _createSubjectContext: '',

  renderSubjectPickerControls(mode) {
    const grid = document.getElementById(`${mode}-subject-icon-grid`) || document.getElementById(`${mode}-subject-emoji-grid`);
    const iconInput = document.getElementById(`${mode}-subject-icon`);
    const currentIcon = iconInput ? (iconInput.value || 'book') : 'book';

    if (grid) {
      grid.innerHTML = this.SUBJECT_ICON_PRESETS.map(preset => {
        const isActive = preset.key === currentIcon;
        return `<button type="button" class="btn btn-secondary subject-icon-btn emoji-preset-btn ${isActive ? 'active selected' : ''}" data-icon-key="${this._escapeHtml(preset.key)}" data-emoji="${this._escapeHtml(preset.key)}" data-prefix="${this._escapeHtml(mode)}" data-action="select-subject-icon" aria-pressed="${isActive ? 'true' : 'false'}" aria-label="Chọn biểu tượng ${preset.name}" title="${this._escapeHtml(preset.name)}">${this.getMonoSvg(preset.key)}</button>`;
      }).join('');
    }
  },

  selectSubjectIcon(mode, iconKey, clickedBtn) {
    const iconInput = document.getElementById(`${mode}-subject-icon`);
    if (iconInput) iconInput.value = iconKey;
    const gridId = `${mode}-subject-icon-grid`;
    const altGridId = `${mode}-subject-emoji-grid`;
    const modalId = `modal-${mode}-subject`;
    const container = document.getElementById(gridId) || document.getElementById(altGridId) || document.getElementById(modalId);
    if (container) {
      const allIconBtns = container.querySelectorAll('.emoji-preset-btn, .subject-icon-btn, [data-icon-key], [data-emoji]');
      allIconBtns.forEach((btn) => {
        const btnVal = btn.getAttribute('data-icon-key') || btn.getAttribute('data-emoji') || btn.dataset.icon || '';
        const isMatch = clickedBtn ? (btn === clickedBtn) : (btnVal === String(iconKey));
        btn.classList.toggle('active', isMatch);
        btn.classList.toggle('selected', isMatch);
        btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
      });
    }
  },

  selectSubjectEmoji(mode, iconKey, clickedBtn) {
    this.selectSubjectIcon(mode, iconKey, clickedBtn);
  },

  selectSubjectColor(mode, hexColor) {
    const colorInput = document.getElementById(`${mode}-subject-color`);
    if (colorInput) colorInput.value = hexColor;
  },

  updateSubjectModalPreview() {
    // Kept as no-op for backward compatibility
  },

  openCreateSubjectModal(fromContext = '') {
    this._createSubjectContext = fromContext;
    this.closeAllCyberDropdowns();
    this.ensureModalMounted('modal-create-subject');
    const nameInput = document.getElementById('create-subject-name');
    const iconInput = document.getElementById('create-subject-icon');
    const colorInput = document.getElementById('create-subject-color');
    if (nameInput) nameInput.value = '';
    if (iconInput) iconInput.value = 'book';
    if (colorInput) colorInput.value = '#a855f7';
    this.renderSubjectPickerControls('create');
    const modal = document.getElementById('modal-create-subject');
    if (modal) this._showModal(modal);
  },

  async saveCreateSubject() {
    const name = document.getElementById('create-subject-name')?.value?.trim();
    const icon = document.getElementById('create-subject-icon')?.value?.trim() || 'book';
    const color = document.getElementById('create-subject-color')?.value || '#8b5cf6';

    if (!name) {
      this.showToast('Vui lòng nhập tên môn học.', 'warning');
      return;
    }

    const existing = await db.findSubjectByName(name);
    if (existing) {
      this.showToast(`Môn học "${name}" đã tồn tại!`, 'warning');
      return;
    }

    const created = await db.saveSubject({ name, icon, color, order: 100 });
    this.setLastUsedSubject(created.id);
    this.showToast(`Đã tạo môn học "${created.name}" thành công!`, 'success');

    const modal = document.getElementById('modal-create-subject');
    if (modal) this._closeModal(modal);

    const ctx = this._createSubjectContext;
    this._createSubjectContext = '';

    if (ctx === 'import') {
      await this.setupImportView({ subjectId: created.id });
    } else if (ctx === 'lms') {
      await this.setupImportLmsView({ subjectId: created.id });
    } else if (ctx === 'edit-card') {
      await this.openAddCardModal();
      await this.selectEditCardSubject(created.id, created.name);
    } else if (ctx === 'bank') {
      this.currentBankSubjectId = created.id;
      await this.renderQuestionBank();
    } else {
      await this.renderDecks();
    }
  },

  async openManageSubjectModal(subjectId) {
    this.closeAllCyberDropdowns();
    const subject = await db.getSubject(subjectId);
    if (!subject) return;
    this.ensureModalMounted('modal-manage-subject');

    document.getElementById('manage-subject-id').value = subject.id;
    document.getElementById('manage-subject-name').value = subject.name;
    document.getElementById('manage-subject-icon').value = subject.icon || 'book';
    document.getElementById('manage-subject-color').value = subject.color || '#a855f7';
    this.renderSubjectPickerControls('manage');

    const titleEl = document.getElementById('manage-subject-modal-title');
    if (titleEl) titleEl.textContent = `Quản Lý Môn: ${subject.name}`;

    const subjects = await db.getAllSubjects();
    const otherSubjects = subjects.filter(s => s.id !== subject.id);
    const targetOptions = [
      ...otherSubjects,
      ...(subject.id !== 'subj_unassigned' ? [{ id: 'subj_unassigned', name: 'Chưa phân loại', icon: 'folder' }] : [])
    ];

    const mergeSelect = document.getElementById('manage-subject-merge-target');
    const mergeMenu = document.getElementById('manage-subject-merge-dropdown-menu');
    const mergeLabel = document.getElementById('manage-subject-merge-dropdown-label');
    const mergeIcon = document.getElementById('manage-subject-merge-dropdown-icon');

    if (targetOptions.length > 0) {
      const firstTarget = targetOptions[0];
      if (mergeSelect) {
        mergeSelect.innerHTML = targetOptions.map(s => `<option value="${this._escapeHtml(s.id)}">${this._escapeHtml(s.name)}</option>`).join('');
        mergeSelect.value = firstTarget.id;
      }
      if (mergeMenu) {
        mergeMenu.innerHTML = targetOptions.map((s, idx) => `
          <button type="button" class="cyber-dropdown-item ${idx === 0 ? 'active' : ''}" role="option" aria-selected="${idx === 0}" data-action="select-manage-merge" data-subject-id="${this._escapeHtml(s.id)}" data-label="${this._escapeHtml(s.name)}" data-icon="${this._escapeHtml(s.icon || 'book')}" data-target-subj-id="${this._escapeHtml(s.id)}" data-target-subj-name="${this._escapeHtml(s.name)}">
            <span class="cyber-dropdown-item-label">
              ${this.renderSubjectIcon(s.icon)}
              <span>${this._escapeHtml(s.name)}</span>
            </span>
          </button>
        `).join('');
      }
      if (mergeLabel) mergeLabel.textContent = firstTarget.name;
      if (mergeIcon) mergeIcon.innerHTML = this.renderSubjectIcon(firstTarget.icon);
    } else {
      if (mergeSelect) {
        mergeSelect.innerHTML = '<option value="">(Không có môn khác để gộp)</option>';
        mergeSelect.value = '';
      }
      if (mergeMenu) {
        mergeMenu.innerHTML = '<div class="cyber-dropdown-empty">Không có môn khác để gộp</div>';
      }
      if (mergeLabel) mergeLabel.textContent = 'Không có môn khác để gộp';
      if (mergeIcon) mergeIcon.innerHTML = this.getMonoSvg('info');
    }

    const decks = await db.getDecksBySubject(subject.id);
    const deleteReassignWrap = document.getElementById('manage-subject-delete-reassign-wrap')
      || document.getElementById('manage-subject-delete-dropdown-wrap');
    const deleteSelect = document.getElementById('manage-subject-delete-target');
    const deleteMenu = document.getElementById('manage-subject-delete-dropdown-menu');
    const deleteLabel = document.getElementById('manage-subject-delete-dropdown-label');
    const deleteIcon = document.getElementById('manage-subject-delete-dropdown-icon');

    if (decks.length > 0) {
      if (deleteReassignWrap) deleteReassignWrap.style.display = 'flex';
      if (targetOptions.length > 0) {
        const firstTarget = targetOptions[0];
        if (deleteSelect) {
          deleteSelect.innerHTML = targetOptions.map(s => `<option value="${this._escapeHtml(s.id)}">${this._escapeHtml(s.name)}</option>`).join('');
          deleteSelect.value = firstTarget.id;
        }
        if (deleteMenu) {
          deleteMenu.innerHTML = targetOptions.map((s, idx) => `
            <button type="button" class="cyber-dropdown-item ${idx === 0 ? 'active' : ''}" role="option" aria-selected="${idx === 0}" data-action="select-manage-delete" data-subject-id="${this._escapeHtml(s.id)}" data-label="${this._escapeHtml(s.name)}" data-icon="${this._escapeHtml(s.icon || 'book')}" data-target-subj-id="${this._escapeHtml(s.id)}" data-target-subj-name="${this._escapeHtml(s.name)}">
              <span class="cyber-dropdown-item-label">
                ${this.renderSubjectIcon(s.icon)}
                <span>${this._escapeHtml(s.name)}</span>
              </span>
            </button>
          `).join('');
        }
        if (deleteLabel) deleteLabel.textContent = firstTarget.name;
        if (deleteIcon) deleteIcon.innerHTML = this.renderSubjectIcon(firstTarget.icon);
      } else {
        if (deleteSelect) {
          deleteSelect.innerHTML = '<option value="">(Không có môn khác)</option>';
          deleteSelect.value = '';
        }
        if (deleteMenu) {
          deleteMenu.innerHTML = '<div class="cyber-dropdown-empty">Không có môn khác</div>';
        }
        if (deleteLabel) deleteLabel.textContent = 'Không có môn khác';
        if (deleteIcon) deleteIcon.innerHTML = this.getMonoSvg('info');
      }
    } else {
      if (deleteReassignWrap) deleteReassignWrap.style.display = 'none';
      if (deleteSelect) {
        deleteSelect.innerHTML = '';
        deleteSelect.value = '';
      }
    }

    const modal = document.getElementById('modal-manage-subject');
    if (modal) this._showModal(modal);
  },

  toggleManageSubjectMergeDropdown(e) {
    this._toggleModalCyberDropdownById('manage-subject-merge-dropdown-wrap', e);
  },

  selectManageSubjectMergeTarget(subjectId, labelText, iconText) {
    const select = document.getElementById('manage-subject-merge-target');
    if (select) select.value = subjectId;
    const label = document.getElementById('manage-subject-merge-dropdown-label');
    if (label) label.textContent = labelText;
    const icon = document.getElementById('manage-subject-merge-dropdown-icon');
    if (icon) icon.innerHTML = this.renderSubjectIcon(iconText || 'book');
    const menu = document.getElementById('manage-subject-merge-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const itemId = item.dataset.targetSubjId ?? item.dataset.subjectId ?? '';
        const isActive = itemId === subjectId;
        item.classList.toggle('active', isActive);
        item.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
    }
    this.closeAllCyberDropdowns();
    this._resetAllModalCyberDropdownMenus();
  },

  toggleManageSubjectDeleteDropdown(e) {
    this._toggleModalCyberDropdownById('manage-subject-delete-dropdown-wrap', e);
  },

  selectManageSubjectDeleteTarget(subjectId, labelText, iconText) {
    const select = document.getElementById('manage-subject-delete-target');
    if (select) select.value = subjectId;
    const label = document.getElementById('manage-subject-delete-dropdown-label');
    if (label) label.textContent = labelText;
    const icon = document.getElementById('manage-subject-delete-dropdown-icon');
    if (icon) icon.innerHTML = this.renderSubjectIcon(iconText || 'book');
    const menu = document.getElementById('manage-subject-delete-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const itemId = item.dataset.targetSubjId ?? item.dataset.subjectId ?? '';
        const isActive = itemId === subjectId;
        item.classList.toggle('active', isActive);
        item.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
    }
    this.closeAllCyberDropdowns();
    this._resetAllModalCyberDropdownMenus();
  },

  async saveManageSubject() {
    const id = document.getElementById('manage-subject-id')?.value;
    const name = document.getElementById('manage-subject-name')?.value?.trim();
    const icon = document.getElementById('manage-subject-icon')?.value?.trim() || 'book';
    const color = document.getElementById('manage-subject-color')?.value || '#8b5cf6';

    if (!id || !name) {
      this.showToast('Vui lòng nhập tên môn học.', 'warning');
      return;
    }

    const subject = await db.getSubject(id);
    if (!subject) return;

    subject.name = name;
    subject.icon = icon;
    subject.color = color;

    await db.saveSubject(subject);
    this.showToast(`Đã cập nhật môn học "${name}"!`, 'success');

    const modal = document.getElementById('modal-manage-subject');
    if (modal) this._closeModal(modal);

    await this.renderDecks();
    if (this.currentView === 'bank') await this.renderQuestionBank();
  },

  async mergeCurrentSubject() {
    const currentId = document.getElementById('manage-subject-id')?.value;
    const targetId = document.getElementById('manage-subject-merge-target')?.value;

    if (!currentId || !targetId) {
      this.showToast('Vui lòng chọn môn học đích để gộp.', 'warning');
      return;
    }

    const currentSubj = await db.getSubject(currentId);
    const targetSubj = (await db.getSubject(targetId)) || (targetId === 'subj_unassigned' ? await db.ensureDefaultSubject() : null);
    if (!currentSubj || !targetSubj) return;

    const confirmed = await this.openConfirmDialog({
      title: 'Xác nhận gộp môn học',
      message: `Bạn có chắc chắn muốn gộp môn "${currentSubj.name}" vào môn "${targetSubj.name}"? Toàn bộ bộ thẻ sẽ được chuyển sang "${targetSubj.name}".`,
      confirmText: 'Gộp môn',
      cancelText: 'Hủy'
    });
    if (!confirmed) {
      return;
    }

    await db.mergeSubjects(currentId, targetId);
    this.showToast(`Đã gộp thành công vào môn "${targetSubj.name}"!`, 'success');

    const modal = document.getElementById('modal-manage-subject');
    if (modal) this._closeModal(modal);

    if (this.currentBankSubjectId === currentId) {
      this.currentBankSubjectId = targetId;
    }
    this.setLastUsedSubject(targetId);

    await this.renderDecks();
    if (this.currentView === 'bank') await this.renderQuestionBank();
  },

  async confirmDeleteCurrentSubject() {
    const currentId = document.getElementById('manage-subject-id')?.value;
    if (!currentId) return;

    if (currentId === 'subj_unassigned') {
      this.showToast('Không thể xóa môn mặc định "Chưa phân loại".', 'warning');
      return;
    }

    const currentSubj = await db.getSubject(currentId);
    if (!currentSubj) return;
    const decks = await db.getDecksBySubject(currentId);
    let targetId = null;

    if (decks.length > 0) {
      targetId = document.getElementById('manage-subject-delete-target')?.value;
      if (!targetId) {
        this.showToast('Môn học này vẫn còn bộ thẻ. Bạn phải chọn một môn để chuyển toàn bộ thẻ sang trước khi xóa!', 'warning');
        return;
      }
      const targetSubj = (await db.getSubject(targetId)) || (targetId === 'subj_unassigned' ? await db.ensureDefaultSubject() : null);
      const targetName = targetSubj ? targetSubj.name : 'Chưa phân loại';
      const confirmed = await this.openConfirmDialog({
        title: 'Xác nhận xóa môn học',
        message: `Môn "${currentSubj.name}" đang có ${decks.length} bộ thẻ. Xóa môn này sẽ chuyển toàn bộ thẻ sang "${targetName}". Bạn có chắc chắn không?`,
        confirmText: 'Xóa môn học',
        cancelText: 'Hủy',
        danger: true
      });
      if (!confirmed) {
        return;
      }
    } else {
      const confirmed = await this.openConfirmDialog({
        title: 'Xác nhận xóa môn học',
        message: `Bạn có chắc chắn muốn xóa môn "${currentSubj.name}"?`,
        confirmText: 'Xóa môn học',
        cancelText: 'Hủy',
        danger: true
      });
      if (!confirmed) {
        return;
      }
    }

    await db.deleteSubject(currentId, targetId);
    this.showToast(`Đã xóa môn "${currentSubj.name}".`, 'info');

    const modal = document.getElementById('modal-manage-subject');
    if (modal) this._closeModal(modal);

    if (this.currentBankSubjectId === currentId) {
      this.currentBankSubjectId = targetId || '__all__';
    }

    await this.renderDecks();
    if (this.currentView === 'bank') await this.renderQuestionBank();
    if (this.currentView === 'dashboard') await this.renderDashboard();
    if (this.currentView === 'stats') await this.renderStatsView();
  },

  async openBulkReassignModal() {
    this.closeAllCyberDropdowns();
    this.ensureModalMounted('modal-bulk-reassign-decks');
    const subjects = await db.getAllSubjects();
    const hasUnassigned = subjects.some(s => s.id === 'subj_unassigned');
    const reassignOptions = [
      ...subjects,
      ...(!hasUnassigned ? [{ id: 'subj_unassigned', name: 'Chưa phân loại', icon: 'folder' }] : [])
    ];
    const targetSelect = document.getElementById('bulk-reassign-target-subject');
    const menu = document.getElementById('bulk-reassign-subject-dropdown-menu');
    const label = document.getElementById('bulk-reassign-subject-dropdown-label');
    const icon = document.getElementById('bulk-reassign-subject-dropdown-icon');

    const lastUsedSubjectId = this.getLastUsedSubjectId();
    const defaultSubject = reassignOptions.find(s => s.id === lastUsedSubjectId) || reassignOptions[0];

    if (targetSelect) {
      targetSelect.innerHTML = reassignOptions.map(s => `<option value="${this._escapeHtml(s.id)}">${this._escapeHtml(s.name)}</option>`).join('');
      targetSelect.value = defaultSubject.id;
    }

    if (menu) {
      menu.innerHTML = reassignOptions.map((s) => {
        const isActive = s.id === defaultSubject.id;
        return `
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" role="option" aria-selected="${isActive}" data-action="select-bulk-subject" data-subject-id="${this._escapeHtml(s.id)}" data-label="${this._escapeHtml(s.name)}" data-icon="${this._escapeHtml(s.icon || 'book')}" data-target-subj-id="${this._escapeHtml(s.id)}" data-target-subj-name="${this._escapeHtml(s.name)}">
            <span class="cyber-dropdown-item-label">
              ${this.renderSubjectIcon(s.icon)}
              <span>${this._escapeHtml(s.name)}</span>
            </span>
          </button>
        `;
      }).join('');
    }

    if (label) label.textContent = defaultSubject.name;
    if (icon) icon.innerHTML = this.renderSubjectIcon(defaultSubject.icon);

    const decks = await db.getAllDecks();
    const subjectsMap = {};
    subjects.forEach(s => { subjectsMap[s.id] = s; });

    const listEl = document.getElementById('bulk-reassign-deck-list');
    if (listEl) {
      if (decks.length === 0) {
        listEl.innerHTML = this.renderEmptyState({
          icon: 'inbox',
          title: 'Chưa có bộ thẻ nào',
          desc: 'Tạo ít nhất một bộ thẻ trước khi gán lại môn học hàng loạt.',
          compact: true
        });
      } else {
        let html = '';
        decks.forEach(d => {
          const s = subjectsMap[d.subjectId] || subjectsMap['subj_unassigned'] || { name: 'Chưa phân loại', icon: 'folder', color: '#8b5cf6' };
          const safeDeckIdAttr = this._escapeHtml(d.id);
          html += `
            <label class="bulk-deck-row" data-deck-id="${safeDeckIdAttr}">
              <input type="checkbox" class="bulk-deck-checkbox cyber-checkbox" value="${safeDeckIdAttr}" data-change-action="bulk-deck-checkbox" aria-label="${this._escapeHtml(d.name)}">
              <span class="bulk-deck-title">${this._escapeHtml(d.name)}</span>
              <span class="subject-badge subject-badge--end"><span class="subject-badge-icon">${this.renderSubjectIcon(s.icon)}</span> <span>${this._escapeHtml(s.name)}</span></span>
            </label>
          `;
        });
        listEl.innerHTML = html;
      }
    }

    this.updateBulkReassignCount();

    const modal = document.getElementById('modal-bulk-reassign-decks');
    if (modal) this._showModal(modal);
  },

  toggleBulkReassignSubjectDropdown(e) {
    this._toggleModalCyberDropdownById('bulk-reassign-subject-dropdown-wrap', e);
  },

  selectBulkReassignSubject(subjectId, labelText, iconText) {
    const select = document.getElementById('bulk-reassign-target-subject');
    if (select) select.value = subjectId;
    const label = document.getElementById('bulk-reassign-subject-dropdown-label');
    if (label) label.textContent = labelText;
    const icon = document.getElementById('bulk-reassign-subject-dropdown-icon');
    if (icon) icon.innerHTML = this.renderSubjectIcon(iconText || 'book');
    const menu = document.getElementById('bulk-reassign-subject-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const itemId = item.dataset.targetSubjId ?? item.dataset.subjectId ?? '';
        const isActive = itemId === subjectId;
        item.classList.toggle('active', isActive);
        item.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
    }
    this.closeAllCyberDropdowns();
    this._resetAllModalCyberDropdownMenus();
  },

  onBulkDeckCheckboxChange(inputEl) {
    if (!inputEl) return;
    const row = inputEl.closest('.bulk-deck-row');
    if (row) {
      row.classList.toggle('selected', !!inputEl.checked);
    }
    this.updateBulkReassignCount();
  },

  updateBulkReassignCount() {
    const checkboxes = document.querySelectorAll('.bulk-deck-checkbox');
    const checked = document.querySelectorAll('.bulk-deck-checkbox:checked');
    const countEl = document.getElementById('bulk-reassign-count');
    if (countEl) {
      countEl.textContent = `Đã chọn ${checked.length}/${checkboxes.length} bộ thẻ`;
    }
    const btn = document.getElementById('bulk-reassign-select-all-btn');
    if (btn) {
      btn.textContent = (checkboxes.length > 0 && checked.length === checkboxes.length) ? 'Bỏ chọn tất cả' : 'Chọn tất cả';
    }
  },

  toggleSelectAllBulkDecks() {
    const checkboxes = document.querySelectorAll('.bulk-deck-checkbox');
    if (checkboxes.length === 0) return;
    const allChecked = Array.from(checkboxes).every(cb => cb.checked);
    const newStatus = !allChecked;
    checkboxes.forEach(cb => {
      cb.checked = newStatus;
      const row = cb.closest('.bulk-deck-row');
      if (row) row.classList.toggle('selected', newStatus);
    });
    this.updateBulkReassignCount();
  },

  async applyBulkReassignDecks() {
    const targetId = document.getElementById('bulk-reassign-target-subject')?.value;
    if (!targetId) {
      this.showToast('Vui lòng chọn môn học đích.', 'warning');
      return;
    }

    const checked = Array.from(document.querySelectorAll('.bulk-deck-checkbox:checked')).map(cb => cb.value);
    if (checked.length === 0) {
      this.showToast('Vui lòng chọn ít nhất 1 bộ thẻ để chuyển môn.', 'warning');
      return;
    }

    const targetSubj = await db.getSubject(targetId);
    const count = await db.reassignDecksSubject(checked, targetId);

    this.showToast(`Đã chuyển thành công ${count} bộ thẻ sang môn "${targetSubj.name}"!`, 'success');

    const modal = document.getElementById('modal-bulk-reassign-decks');
    if (modal) this._closeModal(modal);

    await this.renderDecks();
    if (this.currentView === 'bank') await this.renderQuestionBank();
  },

  // --- QUICK EDIT CARD MODAL ---
  openEditCurrentCardModal() {
    if (!this.activeSession) return;
    const card = this.activeSession.cards[this.activeSession.currentIndex];
    if (card) this.openEditCardModal(card);
  },

  async openEditCardById(cardId) {
    const card = await db.getCard(cardId);
    if (card) this.openEditCardModal(card);
  },

  async openAddCardModal(deckId = null) {
    this.ensureModalMounted('modal-edit-card');
    const subjects = await db.getAllSubjects();
    let currentSubjectId = this.lastUsedSubjectId;
    if (deckId) {
      const d = await db.getDeck(deckId);
      if (d && d.subjectId) currentSubjectId = d.subjectId;
    }
    if (!currentSubjectId || !subjects.some(s => s.id === currentSubjectId)) {
      currentSubjectId = subjects[0]?.id || 'subj_unassigned';
    }

    const curSubj = subjects.find(s => s.id === currentSubjectId) || subjects[0];
    const subjSelect = document.getElementById('edit-card-subject-select');
    if (subjSelect) {
      subjSelect.innerHTML = subjects.map(s => `<option value="${this._escapeHtml(s.id)}" ${s.id === currentSubjectId ? 'selected' : ''}>${this._escapeHtml(s.icon || 'book')} ${this._escapeHtml(s.name)}</option>`).join('');
      subjSelect.value = currentSubjectId;
    }

    const subjMenu = document.getElementById('edit-card-subject-dropdown-menu');
    const subjLabel = document.getElementById('edit-card-subject-dropdown-label');
    if (subjLabel) {
      subjLabel.textContent = curSubj ? `${this._escapeHtml(curSubj.name)}` : 'Chọn môn học...';
    }
    const subjIcon = document.getElementById('edit-card-subject-dropdown-icon');
    if (subjIcon && curSubj) {
      subjIcon.innerHTML = this.renderSubjectIcon(curSubj.icon);
    }
    if (subjMenu) {
      let menuHtml = '';
      subjects.forEach(s => {
        const isActive = s.id === currentSubjectId;
        menuHtml += `
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" data-action="select-edit-subject" data-subject-id="${this._escapeHtml(s.id)}" data-label="${this._escapeHtml(s.name)}">
            <span>${this.renderSubjectIcon(s.icon)} ${this._escapeHtml(s.name)}</span>
          </button>
        `;
      });
      menuHtml += `
        <div class="cyber-dropdown-divider"></div>
        <button type="button" class="cyber-dropdown-item cyber-dropdown-item--accent" data-action="open-create-subject" data-context="edit-card">
          <span>${this.getMonoSvg('plus')} Tạo môn mới...</span>
        </button>
      `;
      subjMenu.innerHTML = menuHtml;
    }

    const subjGroup = document.getElementById('edit-card-subject-group');
    if (subjGroup) subjGroup.style.display = 'block';

    const group = document.getElementById('edit-card-deck-group');
    if (group) group.style.display = 'block';

    await this._refreshEditCardDecksDropdown(currentSubjectId, deckId);

    const title = document.querySelector('#modal-edit-card .modal-title');
    if (title) title.textContent = 'Thêm Câu Hỏi Mới';

    document.getElementById('edit-card-id').value = '';
    document.getElementById('edit-card-topic').value = '';
    this.selectEditCardDifficulty('medium');
    this.selectEditCardType('multiple_choice');
    document.getElementById('edit-card-question').value = '';

    this._editCardOptionSlots = this._buildEditCardOptionSlots(null);
    this._syncEditCardOptionSlotsUI(this._editCardOptionSlots, 'multiple_choice');

    this._editCardOptionSlots.forEach((slot) => {
      const optEl = document.getElementById(`edit-card-opt-${slot.key}`);
      if (optEl) optEl.value = '';
      const cb = document.getElementById(`edit-card-multi-${slot.key}`);
      if (cb) cb.checked = false;
    });
    const ansInput = document.getElementById('edit-card-correct-answer');
    if (ansInput) ansInput.value = '';

    this.selectEditCardCorrect('a');
    document.getElementById('edit-card-explanation').value = '';

    this.setEditCardQuestionImages([]);
    this._editCardOptionSlots.forEach((slot) => this.setEditCardImage(slot.key, null));

    const previewBox = document.getElementById('edit-card-preview-box');
    if (previewBox) previewBox.style.display = 'none';

    const delBtn = document.getElementById('btn-edit-card-delete');
    if (delBtn) {
      delBtn.style.display = 'none';
      delBtn.dataset.cardId = '';
    }

    const modal = document.getElementById('modal-edit-card');
    if (modal) {
      this._showModal(modal);
      const modalBody = typeof modal.querySelector === 'function' ? modal.querySelector('.modal-body') : null;
      if (modalBody) modalBody.scrollTop = 0;
    }
  },

  _buildEditCardOptionSlots(card) {
    const defaultKeys = ['a', 'b', 'c', 'd'];
    if (!card || typeof card !== 'object') {
      return defaultKeys.map(key => ({ key, label: key.toUpperCase() }));
    }
    const rawOpts = Array.isArray(card.rawOptions) ? card.rawOptions : [];
    const displayOpts = Array.isArray(card.options) ? card.options : [];
    const count = Math.max(rawOpts.length, displayOpts.length);
    if (count === 0) {
      return defaultKeys.map(key => ({ key, label: key.toUpperCase() }));
    }

    const used = new Set();
    const slots = [];
    for (let i = 0; i < count; i++) {
      const ro = rawOpts[i];
      const dOpt = displayOpts[i];
      const rawId = (ro && typeof ro === 'object' && ro.id !== undefined && ro.id !== null)
        ? String(ro.id).trim().toLowerCase()
        : ((dOpt && typeof dOpt === 'object' && dOpt.id !== undefined && dOpt.id !== null)
            ? String(dOpt.id).trim().toLowerCase()
            : '');
      let key = (rawId && /^[a-z0-9_-]+$/.test(rawId) && !used.has(rawId))
        ? rawId
        : String.fromCharCode(97 + i);
      let fallbackCode = 97 + i;
      while (used.has(key)) {
        fallbackCode++;
        key = fallbackCode <= 122 ? String.fromCharCode(fallbackCode) : `opt${fallbackCode}`;
      }
      used.add(key);
      slots.push({ key, label: key.toUpperCase() });
    }

    const isSparse = slots.some((s, idx) => s.key !== String.fromCharCode(97 + idx));
    if (!isSparse && slots.length < 4) {
      for (const dk of defaultKeys) {
        if (!used.has(dk)) {
          used.add(dk);
          slots.push({ key: dk, label: dk.toUpperCase() });
        }
        if (slots.length >= 4) break;
      }
    }
    return slots;
  },

  _renderEditCardOptionRowHtml(slot, isMulti = false) {
    const key = this._escapeHtml(slot.key);
    const label = this._escapeHtml(slot.label || slot.key.toUpperCase());
    return `
      <div class="edit-card-opt-row u-d-flex u-flex-column u-gap-4px" data-opt-slot="${key}">
        <div class="u-d-flex u-items-center u-gap-8px">
          <label class="edit-card-multi-check${isMulti ? '' : ' is-hidden'}"><input type="checkbox" id="edit-card-multi-${key}" data-opt="${key}" aria-label="Đáp án ${label} đúng"><span>Đúng</span></label>
          <span class="u-fw-700 u-w-24px">${label}:</span>
          <input type="text" id="edit-card-opt-${key}" class="form-control" placeholder="Đáp án ${label} (LaTeX $...$, dán Ctrl+V ảnh)">
        </div>
        <div id="edit-card-img-zone-${key}" class="card-image-upload-zone card-image-upload-zone-opt" tabindex="0">
          <input class="is-hidden" type="file" id="edit-card-img-file-${key}" accept="image/*" data-change-action="card-image-file" data-key="${key}">
          <div id="edit-card-img-preview-${key}" class="card-image-preview-slot is-hidden">
            <img alt="Ảnh đáp án ${label}" class="card-image-preview-thumb" role="button" tabindex="0" aria-label="Phóng to ảnh" data-action="open-lightbox-self" title="Bấm để phóng to">
            <button type="button" class="btn-remove-card-image" data-action="clear-edit-opt-image" data-key="${key}">✕ Xóa ảnh</button>
          </div>
          <div id="edit-card-img-prompt-${key}" class="card-image-prompt-slot">
            <button type="button" class="btn btn-secondary u-p-2px-8px u-fs-0-74rem" data-action="trigger-click" data-target="edit-card-img-file-${key}"><svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg> Chọn ảnh ${label}</button>
            <span class="u-fs-0-72rem u-c-text-muted">hoặc bấm ô rồi nhấn Ctrl+V dán ảnh</span>
          </div>
        </div>
      </div>
    `;
  },

  _syncEditCardOptionSlotsUI(slots, cardType = 'multiple_choice') {
    if (typeof document === 'undefined' || !Array.isArray(slots) || slots.length === 0) return;
    const keysSig = slots.map(s => s.key).join(',');
    const isStandardABCD = keysSig === 'a,b,c,d';
    const isMulti = cardType === 'multi_select';

    const listEl = document.getElementById('edit-card-options-list');
    if (listEl) {
      const prevSig = listEl.dataset?.slotsSig || 'a,b,c,d';
      const missingAny = slots.some(s => !document.getElementById(`edit-card-opt-${s.key}`));
      if (prevSig !== keysSig || missingAny) {
        listEl.innerHTML = slots.map(s => this._renderEditCardOptionRowHtml(s, isMulti)).join('');
        if (listEl.dataset) listEl.dataset.slotsSig = keysSig;
      }
    }

    const menuEl = document.getElementById('edit-card-correct-dropdown-menu');
    const selectEl = document.getElementById('edit-card-correct');
    const prevCorrectSig = (menuEl?.dataset?.slotsSig) || 'a,b,c,d';
    const needsCorrectRebuild = prevCorrectSig !== keysSig || !isStandardABCD;
    if (needsCorrectRebuild) {
      if (menuEl) {
        menuEl.innerHTML = slots.map((s, idx) => `
          <button type="button" class="cyber-dropdown-item${idx === 0 ? ' active' : ''}" data-action="select-edit-correct" data-opt="${this._escapeHtml(s.key)}">
            <span>Đáp án ${this._escapeHtml(s.label)}</span>
          </button>
        `).join('');
        if (menuEl.dataset) menuEl.dataset.slotsSig = keysSig;
      }
      if (selectEl) {
        selectEl.innerHTML = slots.map(s => `<option value="${this._escapeHtml(s.key)}">${this._escapeHtml(s.label)}</option>`).join('');
      }
    }
  },

  openEditCardModal(card) {
    this.ensureModalMounted('modal-edit-card');
    const subjGroup = document.getElementById('edit-card-subject-group');
    if (subjGroup) subjGroup.style.display = 'none';
    const group = document.getElementById('edit-card-deck-group');
    if (group) group.style.display = 'none';

    const title = document.querySelector('#modal-edit-card .modal-title');
    if (title) title.textContent = 'Sửa Nhanh Nội Dung Câu Hỏi';

    const cardType = typeof this.getCardType === 'function' ? this.getCardType(card) : (card.type || 'multiple_choice');
    const slots = this._buildEditCardOptionSlots(card);
    this._editCardOptionSlots = slots;
    this._syncEditCardOptionSlotsUI(slots, cardType);

    document.getElementById('edit-card-id').value = card.id;
    document.getElementById('edit-card-topic').value = card.topic || card.tag || '';
    this.selectEditCardDifficulty(card.difficulty || 'medium');
    document.getElementById('edit-card-question').value = card.question || '';
    this.selectEditCardType(cardType);

    const existingCount = Math.max(
      Array.isArray(card.rawOptions) ? card.rawOptions.length : 0,
      Array.isArray(card.options) ? card.options.length : 0
    );
    slots.forEach((slot, i) => {
      const el = document.getElementById(`edit-card-opt-${slot.key}`);
      if (el) {
        if (i < existingCount) {
          const rawText = this.getCardRawOptionAt(card, i);
          const { cleanText } = this.cleanOptionText(rawText, i);
          el.value = cleanText;
        } else {
          el.value = '';
        }
      }
    });

    const ansIdx = this.getCorrectOptionIndex(card);
    const curCorrect = (ansIdx >= 0 && slots[ansIdx]) ? slots[ansIdx].key : (slots[0]?.key || 'a');
    this.selectEditCardCorrect(curCorrect);

    const multiCorrectSet = new Set(
      typeof this.getCorrectOptionIndices === 'function'
        ? this.getCorrectOptionIndices(card)
        : (ansIdx >= 0 ? [ansIdx] : [])
    );
    slots.forEach((slot, i) => {
      const cb = document.getElementById(`edit-card-multi-${slot.key}`);
      if (cb) cb.checked = cardType === 'multi_select' && multiCorrectSet.has(i);
    });

    const ansInput = document.getElementById('edit-card-correct-answer');
    if (ansInput) {
      ansInput.value = (cardType === 'numeric' || cardType === 'short_text')
        ? String(card.correct_answer ?? '')
        : '';
    }
    this.updateEditCardClozePreview();

    document.getElementById('edit-card-explanation').value = card.explanation || '';

    this.setEditCardQuestionImages(this.getCardImages(card));
    slots.forEach((slot, i) => {
      const rawOpt = card.rawOptions && card.rawOptions[i];
      const optImg = (rawOpt && rawOpt.image) || (card.options && card.options[i] && card.options[i].image) || null;
      this.setEditCardImage(slot.key, optImg);
    });

    const previewBox = document.getElementById('edit-card-preview-box');
    if (previewBox) previewBox.style.display = 'none';

    const delBtn = document.getElementById('btn-edit-card-delete');
    if (delBtn) {
      delBtn.style.display = 'inline-flex';
      delBtn.dataset.cardId = card.id || '';
    }

    const modal = document.getElementById('modal-edit-card');
    if (modal) {
      this._showModal(modal);
      const modalBody = typeof modal.querySelector === 'function' ? modal.querySelector('.modal-body') : null;
      if (modalBody) modalBody.scrollTop = 0;
    }
  },

  toggleEditCardSubjectDropdown(e) {
    this._toggleModalCyberDropdownById('edit-card-subject-dropdown-wrap', e);
  },

  onEditCardSubjectChange(event) {
    const sel = event?.target || document.getElementById('edit-card-subject-select');
    const val = sel?.value || '';
    const label = sel?.selectedOptions?.[0]?.textContent || '';
    return this.selectEditCardSubject(val, label);
  },

  async selectEditCardSubject(subjectId, subjectLabelText) {
    const select = document.getElementById('edit-card-subject-select');
    if (select) select.value = subjectId;
    const subjects = await db.getAllSubjects();
    const curSubj = subjects.find(s => s.id === subjectId);
    const cleanLabel = curSubj ? curSubj.name : (subjectLabelText ? subjectLabelText.replace(/^(brain|code|math|ruler|flask|dna|globe|landmark|scale|palette|music|pulse|chart|rocket|zap|flame|bulb|target|trophy|star|book|folder)\s+/i, '').trim() : '');
    const label = document.getElementById('edit-card-subject-dropdown-label');
    if (label) label.textContent = cleanLabel || subjectLabelText;
    const iconEl = document.getElementById('edit-card-subject-dropdown-icon');
    if (iconEl && curSubj) {
      iconEl.innerHTML = this.renderSubjectIcon(curSubj.icon);
    }
    const menu = document.getElementById('edit-card-subject-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', item.dataset.subjectId === subjectId);
      });
    }
    this.setLastUsedSubject(subjectId);
    this.closeAllCyberDropdowns();
    this._resetAllModalCyberDropdownMenus();
    await this._refreshEditCardDecksDropdown(subjectId);
  },

  async _refreshEditCardDecksDropdown(subjectId, targetDeckId = null) {
    const decks = await db.getDecksBySubject(subjectId);
    const select = document.getElementById('edit-card-deck-select');
    if (select) {
      if (decks.length > 0) {
        select.innerHTML = decks.map(d => `<option value="${this._escapeHtml(d.id)}">${this._escapeHtml(d.name)}</option>`).join('');
        if (targetDeckId) {
          select.value = targetDeckId;
        } else {
          select.value = decks[0].id;
        }
      } else {
        select.innerHTML = '<option value="__new__">+ Tự động tạo bộ thẻ mới</option>';
        select.value = '__new__';
      }
    }

    const selectedDeckId = select ? select.value : (targetDeckId || decks[0]?.id || '__new__');
    const deckMenu = document.getElementById('edit-card-deck-dropdown-menu');
    const deckLabel = document.getElementById('edit-card-deck-dropdown-label');
    if (deckMenu) {
      if (decks.length > 0) {
        let menuHtml = '';
        decks.forEach(d => {
          const isActive = d.id === selectedDeckId;
          menuHtml += `
            <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" data-action="select-edit-deck" data-deck-id="${this._escapeHtml(d.id)}" data-label="${this._escapeHtml(d.name)}">
              <span>${this._escapeHtml(d.name)}</span>
            </button>
          `;
        });
        deckMenu.innerHTML = menuHtml;
        const currentDeckObj = decks.find(d => d.id === selectedDeckId) || decks[0];
        if (deckLabel) deckLabel.textContent = currentDeckObj ? currentDeckObj.name : 'Chọn bộ thẻ...';
      } else {
        deckMenu.innerHTML = `
          <button type="button" class="cyber-dropdown-item active" data-action="select-edit-deck" data-deck-id="__new__" data-label="+ Tự động tạo bộ thẻ mới">
            <span>+ Tự động tạo bộ thẻ mới</span>
          </button>
        `;
        if (deckLabel) deckLabel.textContent = '+ Tự động tạo bộ thẻ mới';
      }
    }
  },

  toggleEditCardDeckDropdown(e) {
    this._toggleModalCyberDropdownById('edit-card-deck-dropdown-wrap', e);
  },

  selectEditCardDeck(deckId, deckName) {
    const select = document.getElementById('edit-card-deck-select');
    if (select) select.value = deckId;
    const label = document.getElementById('edit-card-deck-dropdown-label');
    if (label) label.textContent = deckName;
    const menu = document.getElementById('edit-card-deck-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', item.dataset.deckId === deckId);
      });
    }
    this.closeAllCyberDropdowns();
    this._resetAllModalCyberDropdownMenus();
  },

  toggleEditCardDiffDropdown(e) {
    this._toggleModalCyberDropdownById('edit-card-diff-dropdown-wrap', e);
  },

  selectEditCardDifficulty(diff) {
    const diffMap = {
      easy: 'Dễ (Easy)',
      medium: 'Vừa (Medium)',
      hard: 'Khó (Hard)'
    };
    const select = document.getElementById('edit-card-difficulty');
    if (select) select.value = diff;
    const label = document.getElementById('edit-card-diff-dropdown-label');
    if (label) label.textContent = diffMap[diff] || diffMap.medium;
    const menu = document.getElementById('edit-card-diff-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', item.dataset.diff === diff);
      });
    }
    this.closeAllCyberDropdowns();
    this._resetAllModalCyberDropdownMenus();
  },

  toggleEditCardTypeDropdown(e) {
    this._toggleModalCyberDropdownById('edit-card-type-dropdown-wrap', e);
  },

  selectEditCardType(cardType) {
    const typeLabelMap = {
      multiple_choice: 'Trắc nghiệm',
      multi_select: 'Chọn nhiều',
      numeric: 'Điền số',
      short_text: 'Điền ngắn',
      cloze: 'Cloze'
    };
    const normalized = Object.prototype.hasOwnProperty.call(typeLabelMap, cardType) ? cardType : 'multiple_choice';
    const select = document.getElementById('edit-card-type');
    if (select) select.value = normalized;
    const label = document.getElementById('edit-card-type-dropdown-label');
    if (label) label.textContent = typeLabelMap[normalized];
    const menu = document.getElementById('edit-card-type-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', item.dataset.type === normalized);
      });
    }

    const isOptionType = normalized === 'multiple_choice' || normalized === 'multi_select';
    const isInputAnsType = normalized === 'numeric' || normalized === 'short_text';
    const optionsSection = document.getElementById('edit-card-options-section');
    const singleCorrectSection = document.getElementById('edit-card-correct-single-section');
    const answerSection = document.getElementById('edit-card-answer-section');
    const clozeHelper = document.getElementById('edit-card-cloze-helper');
    const multiChecks = document.querySelectorAll('.edit-card-multi-check');

    if (optionsSection) optionsSection.classList.toggle('is-hidden', !isOptionType);
    if (singleCorrectSection) singleCorrectSection.classList.toggle('is-hidden', normalized !== 'multiple_choice');
    if (answerSection) answerSection.classList.toggle('is-hidden', !isInputAnsType);
    if (clozeHelper) clozeHelper.classList.toggle('is-hidden', normalized !== 'cloze');
    multiChecks.forEach(el => el.classList.toggle('is-hidden', normalized !== 'multi_select'));

    if (isInputAnsType) {
      const ansLabel = document.getElementById('edit-card-answer-label');
      const ansInput = document.getElementById('edit-card-correct-answer');
      const ansHint = document.getElementById('edit-card-answer-hint');
      if (ansLabel) ansLabel.textContent = normalized === 'numeric' ? 'Đáp án số đúng:' : 'Đáp án ngắn đúng:';
      if (ansInput) {
        ansInput.placeholder = normalized === 'numeric'
          ? 'Ví dụ: 3.14 hoặc 12,5 hoặc 3/4'
          : 'Ví dụ: TCP|Transmission Control Protocol';
      }
      if (ansHint) {
        ansHint.textContent = normalized === 'numeric'
          ? 'Hỗ trợ số thập phân, phân số (3/4) và phần trăm (25%).'
          : 'Ngăn cách nhiều đáp án đồng nghĩa bằng dấu | (không phân biệt hoa thường).';
      }
    }
    if (normalized === 'cloze') {
      this.updateEditCardClozePreview();
    }

    this.closeAllCyberDropdowns?.();
    this._resetAllModalCyberDropdownMenus?.();
  },

  updateEditCardClozePreview() {
    const qEl = document.getElementById('edit-card-question');
    const detectedEl = document.getElementById('edit-card-cloze-detected');
    if (!qEl || !detectedEl) return;
    const blanks = typeof this.extractClozeBlanks === 'function' ? this.extractClozeBlanks(qEl.value || '') : [];
    if (blanks.length === 0) {
      detectedEl.textContent = 'Chưa phát hiện chỗ trống {{c1::...}} trong nội dung câu hỏi.';
    } else {
      const summary = blanks.map((b, i) => `c${i + 1}: "${b.answer}"${b.hint ? ` (${b.hint})` : ''}`).join(' • ');
      detectedEl.textContent = `Đã nhận diện ${blanks.length} chỗ trống: ${summary}`;
    }
  },

  insertEditCardClozeTag() {
    const qEl = document.getElementById('edit-card-question');
    if (!qEl) return;
    const val = qEl.value || '';
    const existingCount = typeof this.extractClozeBlanks === 'function' ? this.extractClozeBlanks(val).length : 0;
    const nextNum = existingCount + 1;
    const start = typeof qEl.selectionStart === 'number' ? qEl.selectionStart : val.length;
    const end = typeof qEl.selectionEnd === 'number' ? qEl.selectionEnd : val.length;
    const selected = val.slice(start, end).trim();
    const tag = `{{c${nextNum}::${selected || 'đáp án'}}}`;
    qEl.value = val.slice(0, start) + tag + val.slice(end);
    const cursorPos = start + tag.length;
    if (typeof qEl.setSelectionRange === 'function') {
      qEl.focus();
      qEl.setSelectionRange(cursorPos, cursorPos);
    }
    this.updateEditCardClozePreview();
  },

  toggleEditCardCorrectDropdown(e) {
    this._toggleModalCyberDropdownById('edit-card-correct-dropdown-wrap', e);
  },

  selectEditCardCorrect(ans) {
    const lower = (ans || 'a').toLowerCase();
    const select = document.getElementById('edit-card-correct');
    if (select) select.value = lower;
    const label = document.getElementById('edit-card-correct-dropdown-label');
    if (label) label.textContent = `Đáp án ${lower.toUpperCase()}`;
    const menu = document.getElementById('edit-card-correct-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        item.classList.toggle('active', item.dataset.opt === lower);
      });
    }
    this.closeAllCyberDropdowns();
    this._resetAllModalCyberDropdownMenus();
  },

  toggleEditCardPreview() {
    const previewBox = document.getElementById('edit-card-preview-box');
    const previewContent = document.getElementById('edit-card-preview-content');
    if (!previewBox || !previewContent) return;

    if (previewBox.style.display === 'block') {
      previewBox.style.display = 'none';
      return;
    }

    const cardType = document.getElementById('edit-card-type')?.value || 'multiple_choice';
    const q = document.getElementById('edit-card-question').value;
    const exp = document.getElementById('edit-card-explanation').value;
    const correct = (document.getElementById('edit-card-correct')?.value || 'a').toUpperCase();
    const ansInputVal = document.getElementById('edit-card-correct-answer')?.value || '';
    const slots = (Array.isArray(this._editCardOptionSlots) && this._editCardOptionSlots.length >= 2)
      ? this._editCardOptionSlots
      : ['a', 'b', 'c', 'd'].map(k => ({ key: k, label: k.toUpperCase() }));

    const qImgs = this.getCardImages({ images: this._editCardImages?.question });

    const questionPreview = (cardType === 'cloze' && typeof this.formatClozeQuestion === 'function')
      ? this.formatClozeQuestion(q, { mode: 'revealed' })
      : this.formatRichText(q);

    let answerPreviewHtml = '';
    if (cardType === 'numeric' || cardType === 'short_text') {
      answerPreviewHtml = `
        <div class="edit-preview-heading">Đáp án đúng:</div>
        <div class="edit-preview-options">${this.formatRichText(ansInputVal)}</div>
      `;
    } else if (cardType === 'cloze') {
      const blanks = typeof this.extractClozeBlanks === 'function' ? this.extractClozeBlanks(q) : [];
      answerPreviewHtml = `
        <div class="edit-preview-heading">Chỗ trống Cloze (${blanks.length}):</div>
        <div class="edit-preview-options">${blanks.map((bl, idx) => `<div><b>c${idx + 1}:</b> ${this.formatRichText(bl.answer)}</div>`).join('') || '<i>Chưa có chỗ trống</i>'}</div>
      `;
    } else {
      const isMulti = cardType === 'multi_select';
      const isRight = (letterKey) => isMulti
        ? Boolean(document.getElementById(`edit-card-multi-${letterKey}`)?.checked)
        : correct === letterKey.toUpperCase();
      const rowsHtml = slots.map((slot, idx) => {
        const val = document.getElementById(`edit-card-opt-${slot.key}`)?.value || '';
        const img = this._editCardImages?.[slot.key] || null;
        if (idx >= 2 && !val && !img) return '';
        return `<div><b>${this._escapeHtml(slot.label)}:</b> ${this.formatRichText(val)} ${isRight(slot.key) ? '✓' : ''} ${img ? this.renderCardImageHtml(img, `Ảnh ${slot.label}`, true) : ''}</div>`;
      }).join('');
      answerPreviewHtml = `
        <div class="edit-preview-heading">Các lựa chọn:</div>
        <div class="edit-preview-options">
          ${rowsHtml}
        </div>
      `;
    }

    const previewHtml = `
      <div class="edit-preview-heading">Câu hỏi:</div>
      <div class="edit-preview-question">
        ${questionPreview}
        ${qImgs.length ? this.renderCardImagesHtml(qImgs, 'Ảnh câu hỏi', true) : ''}
      </div>
      ${answerPreviewHtml}
      <div class="edit-preview-heading">Giải thích:</div>
      <div>${this.formatRichText(exp)}</div>
    `;
    if (typeof this.setSafeHtml === 'function') this.setSafeHtml(previewContent, previewHtml);
    else previewContent.innerHTML = previewHtml;

    previewBox.style.display = 'block';
    if (typeof this.hydrateMediaImages === 'function') {
      this.hydrateMediaImages(previewContent);
    }
    this.renderMath(previewContent);
  },

  async saveCardEdit() {
    const cardId = document.getElementById('edit-card-id').value;
    const cardType = document.getElementById('edit-card-type')?.value || 'multiple_choice';

    const topic = document.getElementById('edit-card-topic').value.trim() || 'Chung';
    const difficulty = document.getElementById('edit-card-difficulty').value;
    const question = document.getElementById('edit-card-question').value.trim();

    const slots = (Array.isArray(this._editCardOptionSlots) && this._editCardOptionSlots.length >= 2)
      ? this._editCardOptionSlots
      : ['a', 'b', 'c', 'd'].map(k => ({ key: k, label: k.toUpperCase() }));
    const slotEntries = slots.map((slot) => ({
      key: slot.key,
      label: slot.label || slot.key.toUpperCase(),
      text: document.getElementById(`edit-card-opt-${slot.key}`)?.value?.trim() || '',
      image: this._editCardImages?.[slot.key] || null
    }));

    const questionImages = this.getCardImages({ images: this._editCardImages?.question });
    const explanation = document.getElementById('edit-card-explanation').value.trim();

    if (!question) {
      this.showToast('Vui lòng nhập nội dung câu hỏi.', 'warning');
      return;
    }

    let keptSlots = [];
    let formattedOpts = [];
    let rawOpts = [];
    let optTextsForImgCheck = [];
    let answerIndex = -1;
    let chosenId = null;
    let correctIdsUpper = null;
    let correctAnswer = null;
    let clozeAnswers = null;
    let hasDuplicateOptions = false;

    if (cardType === 'numeric' || cardType === 'short_text') {
      const rawAns = document.getElementById('edit-card-correct-answer')?.value?.trim() || '';
      if (!rawAns) {
        this.showToast(cardType === 'numeric' ? 'Vui lòng nhập đáp án số đúng.' : 'Vui lòng nhập đáp án ngắn đúng.', 'warning');
        return;
      }
      correctAnswer = rawAns;
    } else if (cardType === 'cloze') {
      const blanks = typeof this.extractClozeBlanks === 'function' ? this.extractClozeBlanks(question) : [];
      if (blanks.length === 0) {
        this.showToast('Câu hỏi Cloze cần ít nhất 1 chỗ trống dạng {{c1::đáp án}}.', 'warning');
        return;
      }
      clozeAnswers = blanks.map(b => b.answer);
      correctAnswer = clozeAnswers.length === 1 ? clozeAnswers[0] : clozeAnswers.join(' ; ');
    } else {
      keptSlots = slotEntries.filter((entry, idx) => idx < 2 || Boolean(entry.text || entry.image));
      const options = keptSlots.map(entry => entry.text);

      if (options.length < 2) {
        this.showToast('Cần ít nhất 2 lựa chọn A và B.', 'warning');
        return;
      }

      const cleanOpts = options.map((t, idx) => this.cleanOptionText(t, idx).cleanText);
      optTextsForImgCheck = cleanOpts;
      formattedOpts = cleanOpts.map((t, idx) => {
        const letter = keptSlots[idx].key.toUpperCase();
        return t ? `${letter}. ${t}` : `${letter}.`;
      });

      if (cardType === 'multi_select') {
        const checkedIndices = [];
        for (let i = 0; i < keptSlots.length; i++) {
          if (document.getElementById(`edit-card-multi-${keptSlots[i].key}`)?.checked) {
            checkedIndices.push(i);
          }
        }
        if (checkedIndices.length === 0) {
          this.showToast('Chọn nhiều cần đánh dấu ít nhất 1 đáp án đúng.', 'warning');
          return;
        }
        const checkedSet = new Set(checkedIndices);
        answerIndex = checkedIndices[0];
        chosenId = keptSlots[answerIndex].key;
        correctIdsUpper = checkedIndices.map(i => keptSlots[i].key.toUpperCase());
        rawOpts = cleanOpts.map((t, idx) => {
          const optImage = keptSlots[idx].image;
          const entry = { id: keptSlots[idx].key, text: t, isCorrect: checkedSet.has(idx) };
          if (optImage) entry.image = optImage;
          return entry;
        });
      } else {
        const correctLetter = (document.getElementById('edit-card-correct')?.value || '').trim().toLowerCase();
        const foundIdx = keptSlots.findIndex(entry => entry.key === correctLetter);
        answerIndex = foundIdx !== -1 ? foundIdx : 0;
        chosenId = keptSlots[answerIndex]?.key || 'a';
        rawOpts = cleanOpts.map((t, idx) => {
          const optImage = keptSlots[idx].image;
          const entry = { id: keptSlots[idx].key, text: t };
          if (optImage) entry.image = optImage;
          return entry;
        });
      }

      const seenCleanOpts = new Set();
      for (let i = 0; i < cleanOpts.length; i++) {
        const normOpt = String(cleanOpts[i] || '').replace(/\s+/g, ' ').trim().toLowerCase();
        if (normOpt) {
          if (seenCleanOpts.has(normOpt)) {
            hasDuplicateOptions = true;
            break;
          }
          seenCleanOpts.add(normOpt);
        }
      }
    }

    try {
      if (cardId) {
        const updates = {
          type: cardType,
          topic,
          tag: topic,
          difficulty,
          question,
          images: questionImages,
          options: formattedOpts,
          rawOptions: rawOpts,
          answerIndex,
          correct_option_id: chosenId,
          correctOptionId: chosenId,
          correct_option_ids: correctIdsUpper,
          correctOptionIds: correctIdsUpper ? [...correctIdsUpper] : null,
          correct_answer: correctAnswer,
          cloze_answers: clozeAnswers,
          explanation,
          hasDuplicateOptions,
          needsReview: false,
          needs_review: false,
          reviewReason: '',
          reviewWarning: '',
          ...(this._hasMissingImageTag(question) || optTextsForImgCheck.some(t => this._hasMissingImageTag(t)) ? { ignoreMissingImage: false } : {})
        };

        const savedCard = await db.updateCardContent(cardId, updates);
        if (savedCard && typeof savedCard === 'object') {
          savedCard.type = cardType;
          savedCard.correct_option_ids = correctIdsUpper;
          savedCard.correctOptionIds = correctIdsUpper ? [...correctIdsUpper] : null;
          savedCard.correct_answer = correctAnswer;
          savedCard.cloze_answers = clozeAnswers ? [...clozeAnswers] : null;
          if (typeof db.saveCard === 'function') {
            await db.saveCard(savedCard);
          }
        }

        if (this.activeSession && Array.isArray(this.activeSession.cards)) {
          const idx = this.activeSession.cards.findIndex(c => c.id === cardId);
          if (idx !== -1) {
            const sessionCard = this.activeSession.cards[idx];
            Object.assign(sessionCard, savedCard || updates);
            if (typeof db._attachCardImageGetter === 'function') {
              db._attachCardImageGetter(sessionCard);
            }
            const existingShuffled = this.activeSession.cardShuffledOptions?.[idx];
            if (Array.isArray(existingShuffled)) {
              if ((cardType === 'multiple_choice' || cardType === 'multi_select') && existingShuffled.length === formattedOpts.length) {
                const correctSet = new Set(
                  cardType === 'multi_select'
                    ? (rawOpts.map((ro, i) => (ro.isCorrect ? i : -1)).filter(i => i !== -1))
                    : [answerIndex]
                );
                existingShuffled.forEach((optObj) => {
                  const origIdx = optObj.originalIdx;
                  if (origIdx >= 0 && origIdx < formattedOpts.length) {
                    optObj.id = keptSlots[origIdx]?.key || String.fromCharCode(97 + origIdx);
                    optObj.text = formattedOpts[origIdx];
                    optObj.image = rawOpts[origIdx]?.image || null;
                    optObj.isCorrect = correctSet.has(origIdx);
                  }
                });
              } else {
                delete this.activeSession.cardShuffledOptions[idx];
              }
            }
            const answeredState = this.activeSession.userAnswers?.[idx];
            if (answeredState && cardType === 'multiple_choice') {
              const updatedShuffled = this.activeSession.cardShuffledOptions?.[idx];
              const newCorrectDisplayIdx = Array.isArray(updatedShuffled)
                ? updatedShuffled.findIndex(o => o.isCorrect)
                : answerIndex;
              const resolvedCorrectIdx = newCorrectDisplayIdx >= 0 ? newCorrectDisplayIdx : 0;
              const wasCorrect = Boolean(answeredState.isCorrect);
              const nowCorrect = answeredState.selectedIdx === resolvedCorrectIdx;
              answeredState.correctIdx = resolvedCorrectIdx;
              answeredState.isCorrect = nowCorrect;
              if (wasCorrect !== nowCorrect) {
                if (nowCorrect) {
                  this.activeSession.correctCount = (this.activeSession.correctCount || 0) + 1;
                  this.activeSession.incorrectCount = Math.max(0, (this.activeSession.incorrectCount || 0) - 1);
                } else {
                  this.activeSession.correctCount = Math.max(0, (this.activeSession.correctCount || 0) - 1);
                  this.activeSession.incorrectCount = (this.activeSession.incorrectCount || 0) + 1;
                }
              }
            }
            if (this.currentView === 'study') {
              this.renderActiveStudyCard();
            }
          }
        }

        this.showToast('Đã lưu chỉnh sửa câu hỏi thành công!', 'success');
      } else {
        const targetSubjectId = document.getElementById('edit-card-subject-select')?.value || this.lastUsedSubjectId || (await db.ensureDefaultSubject()).id;
        this.setLastUsedSubject(targetSubjectId);

        let targetDeckId = document.getElementById('edit-card-deck-select')?.value;
        if (!targetDeckId || targetDeckId === '__new__') {
          const decks = await db.getDecksBySubject(targetSubjectId);
          if (decks.length > 0) {
            targetDeckId = decks[0].id;
          } else {
            const newDeck = await db.saveDeck({ name: 'Bộ thẻ mặc định', description: 'Tự động tạo khi thêm câu hỏi', subjectId: targetSubjectId });
            targetDeckId = newDeck.id;
          }
        }

        const newCard = {
          id: db.generateUniqueCardId(),
          deckId: targetDeckId,
          subjectId: targetSubjectId,
          type: cardType,
          question,
          images: questionImages,
          options: formattedOpts,
          rawOptions: rawOpts,
          answerIndex,
          correct_option_id: chosenId,
          correctOptionId: chosenId,
          ...(correctIdsUpper ? { correct_option_ids: correctIdsUpper, correctOptionIds: [...correctIdsUpper] } : {}),
          ...(correctAnswer !== null ? { correct_answer: correctAnswer } : {}),
          ...(clozeAnswers ? { cloze_answers: clozeAnswers } : {}),
          explanation,
          topic,
          tag: topic,
          difficulty,
          source: 'manual',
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

        await db.saveCard(newCard, { forceNew: true });

        if (this.activeSession && this.activeSession.deckId === targetDeckId) {
          this.activeSession.cards = [...(this.activeSession.cards || []), newCard];
        }

        this.showToast('Đã thêm câu hỏi mới vào bộ thẻ thành công!', 'success');
        if (typeof Confetti !== 'undefined' && Confetti && typeof Confetti.fire === 'function') {
          Confetti.fire({ count: 40, duration: 2000 });
        }
      }

      if (this.currentView === 'bank') {
        await this.renderQuestionBank();
      } else {
        if (this._viewRendered) this._viewRendered.bank = false;
        if (this.currentView === 'decks') {
          await this.renderDecks();
        }
      }
      await this.updateGlobalStats();

      if (this._stagedEditMediaIds instanceof Set && this._stagedEditMediaIds.size > 0) {
        const keptRefs = new Set([...questionImages, ...keptSlots.map(s => s.image)].filter(Boolean));
        const hasDiscarded = Array.from(this._stagedEditMediaIds).some((id) => !keptRefs.has(`media:${id}`));
        this._stagedEditMediaIds.clear();
        if (hasDiscarded && typeof db.gcOrphanedMedia === 'function') {
          await db.gcOrphanedMedia();
        }
      }
      const modal = document.getElementById('modal-edit-card');
      if (modal) this._closeModal(modal);
    } catch (err) {
      console.error('[saveCardEdit] Lỗi khi lưu câu hỏi:', err);
      const isQuota = Boolean(
        err && (
          err.name === 'QuotaExceededError' ||
          err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
          err.code === 22 ||
          err.code === 1014 ||
          /quota/i.test(String(err.name || '')) ||
          /quota/i.test(String(err.message || ''))
        )
      );
      if (isQuota) {
        this.showToast('Bộ nhớ trình duyệt đã đầy (QuotaExceededError). Vui lòng xóa bớt ảnh/bộ thẻ cũ hoặc xuất sao lưu trước khi lưu thêm!', 'danger');
      } else {
        this.showToast('Không thể lưu câu hỏi: ' + (err?.message || 'Lỗi không xác định'), 'danger');
      }
    }
  },

  _renderModalSubjectDropdown({
    menuId,
    selectId,
    iconId,
    labelId,
    action,
    subjects = [],
    selectedSubjectId = 'all',
    countsBySubject = null,
    totalCount = null,
    allLabel = 'Tất cả môn học'
  } = {}) {
    if (typeof document === 'undefined') return;
    const menuEl = menuId ? document.getElementById(menuId) : null;
    const selectEl = selectId ? document.getElementById(selectId) : null;
    const iconEl = iconId ? document.getElementById(iconId) : null;
    const labelEl = labelId ? document.getElementById(labelId) : null;

    const list = Array.isArray(subjects) ? subjects : [];
    const selectedId = selectedSubjectId || 'all';
    const matchedSubj = selectedId === 'all' ? null : list.find(s => String(s.id) === String(selectedId));
    const esc = (v) => (typeof this._escapeHtml === 'function' ? this._escapeHtml(v) : String(v ?? ''));
    const globeSvg = typeof this.getMonoSvg === 'function' ? this.getMonoSvg('globe') : '';
    const renderIcon = (ic) => (typeof this.renderSubjectIcon === 'function' ? this.renderSubjectIcon(ic) : '');
    const escapedAction = esc(action || '');
    const escapedAllLabel = esc(allLabel);

    if (menuEl) {
      const isAllActive = selectedId === 'all';
      const allCountHtml = totalCount !== null && totalCount !== undefined
        ? `<span class="pill-count-label">(${totalCount})</span>`
        : '';
      const allBtn = `
        <button type="button" class="cyber-dropdown-item${isAllActive ? ' active' : ''}" data-action="${escapedAction}" data-subject-id="all" data-label="${escapedAllLabel}">
          <span>${globeSvg} ${escapedAllLabel}</span>${allCountHtml}
        </button>
      `;
      const subjBtns = list.map((s) => {
        const isActive = String(s.id) === String(selectedId);
        const countHtml = countsBySubject
          ? `<span class="pill-count-label">(${(typeof countsBySubject.get === 'function' ? countsBySubject.get(s.id) : countsBySubject[s.id]) ?? 0})</span>`
          : '';
        return `
          <button type="button" class="cyber-dropdown-item${isActive ? ' active' : ''}" data-action="${escapedAction}" data-subject-id="${esc(s.id)}" data-label="${esc(s.name)}">
            <span>${renderIcon(s.icon)} ${esc(s.name)}</span>${countHtml}
          </button>
        `;
      }).join('');
      menuEl.innerHTML = allBtn + subjBtns;
    }

    if (selectEl) {
      selectEl.innerHTML = `<option value="all">${escapedAllLabel}</option>` +
        list.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
      selectEl.value = selectedId;
    }

    if (iconEl) {
      iconEl.innerHTML = selectedId === 'all'
        ? globeSvg
        : renderIcon(matchedSubj?.icon);
    }

    if (labelEl) {
      labelEl.textContent = selectedId === 'all'
        ? allLabel
        : (matchedSubj?.name || allLabel);
    }
  }
};
