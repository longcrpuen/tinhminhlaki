/**
 * MindSparks Application Controller
 * Single Page Application Logic, PWA, SRS & Quiz Modes
 */

if (typeof window !== 'undefined' && typeof window.QUOTE_CASE_MODE === 'undefined') {
  window.QUOTE_CASE_MODE = 'sentence';
}

const App = {
  currentView: 'dashboard',
  currentDeck: null,
  activeSession: null,
  examTimerInterval: null,
  deferredInstallPrompt: null,
  _sidebarLabelsDetached: false,
  _detachedSidebarNodes: [],
  _sidebarTransitionTimer: null,
  currentBankSubjectId: '',
  lastUsedSubjectId: null,
  collapsedSubjectIds: new Set(),
  _viewRendered: { dashboard: false, decks: false, bank: false, stats: false },
  _renderedViewRevision: { dashboard: 0, decks: 0, bank: 0, stats: 0 },
  _renderSeq: { dashboard: 0, decks: 0, bank: 0, stats: 0 },
  _bgReqSeq: 0,
  _themeReqSeq: 0,
  _decksSearchDebounceTimer: null,
  _katexCache: new Map(),
  _dbDirty: true,
  _scrollObserver: null,

  markDbDirty() {
    this._dbDirty = true;
    this._viewRendered = { dashboard: false, decks: false, bank: false, stats: false };
    this._renderedViewRevision = { dashboard: 0, decks: 0, bank: 0, stats: 0 };
    if (typeof db !== 'undefined' && db && typeof db.invalidateSubjectCache === 'function') {
      db.invalidateSubjectCache();
    }
  },

  setLastUsedSubject(subjectId) {
    if (!subjectId) return;
    this.lastUsedSubjectId = subjectId;
    try {
      localStorage.setItem('last_used_subject_id', subjectId);
    } catch (_) {}
  },

  getLastUsedSubjectId() {
    if (this.lastUsedSubjectId) return this.lastUsedSubjectId;
    try {
      return localStorage.getItem('last_used_subject_id');
    } catch (_) {
      return null;
    }
  },

  _modalFocusStack: [],
  _modalTrapBound: false,
  _resolveConfirmDialog: null,

  _getModalFocusableElements(modalEl) {
    if (!modalEl || typeof modalEl.querySelectorAll !== 'function') return [];
    const selector = 'button:not([disabled]):not([tabindex="-1"]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const candidates = Array.from(modalEl.querySelectorAll(selector));
    return candidates.filter((node) => {
      if (!node || node.disabled) return false;
      if (node.style && (node.style.display === 'none' || node.style.visibility === 'hidden')) return false;
      if (typeof node.closest === 'function') {
        const hiddenAncestor = node.closest('[hidden], [style*="display: none"], [style*="display:none"]');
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
    const isInside = activeEl && (typeof activeModal.contains === 'function' ? activeModal.contains(activeEl) : focusables.includes(activeEl));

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
    const el = typeof modal === 'string' ? document.getElementById(modal) : modal;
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

  _closeModal(modal) {
    if (!modal) {
      this.closeAllModals();
      return;
    }
    const el = typeof modal === 'string' ? document.getElementById(modal) : modal;
    let restoreTrigger = null;
    if (el) {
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
    document.querySelectorAll('.modal-overlay').forEach(m => {
      m.classList.remove('show', 'active');
      m.style.removeProperty('display');
      m.style.removeProperty('opacity');
      m.style.removeProperty('visibility');
      m.style.removeProperty('pointer-events');
    });
    document.body.classList.remove('modal-open');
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
        <div class="modal-box confirm-dialog-box" tabindex="-1" style="max-width: 460px; padding: 24px;">
          <div class="modal-header" style="margin-bottom: 12px;">
            <h3 id="confirm-dialog-title" class="modal-title" style="font-size: 1.15rem; font-weight: 800;">Xác nhận thao tác</h3>
            <button type="button" id="btn-confirm-dialog-close" class="icon-btn" aria-label="Đóng hộp thoại xác nhận">✕</button>
          </div>
          <div class="modal-body" style="padding: 8px 0 20px 0;">
            <p id="confirm-dialog-message" style="font-size: 0.96rem; line-height: 1.6; color: var(--text-secondary);"></p>
            <textarea id="confirm-dialog-copy-area" class="form-control" rows="6" readonly style="display: none; margin-top: 12px; font-family: var(--font-mono); font-size: 0.82rem;"></textarea>
          </div>
          <div class="modal-footer" style="display: flex; justify-content: flex-end; gap: 10px;">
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
          const onclickAttr = a.onclick ? ` onclick="${a.onclick}"` : '';
          return `<button type="button"${idAttr} class="btn btn-${variant}"${onclickAttr}>${this._escapeHtml(a.label || '')}</button>`;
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


  initHeroGlassMatrix() {},

  // Bộ lọc Thấu kính Lồi (đã vô hiệu hóa vì không có rule CSS tham chiếu, giữ no-op để tương thích)
  initLiquidGlassLensFilter() {},

  initScrollRevealObserver() {
    if (typeof IntersectionObserver === 'undefined') return;
    if (!this._scrollObserver) {
      this._scrollObserver = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            const el = entry.target;
            el.classList.add('is-revealed');
            this._scrollObserver.unobserve(el);
          }
        });
      }, {
        root: null,
        rootMargin: '240px 0px 240px 0px',
        threshold: 0.01
      });
    }
    this.observeUnrevealedItems();
    this.initBlurCullingObserver();
  },

  initBlurCullingObserver() {
    // Phase 1l: Replaced with pure GPU Compositor CSS rules to prevent card frame dropouts
    if (typeof document !== 'undefined') {
      document.querySelectorAll('.blur-culled').forEach(el => el.classList.remove('blur-culled'));
    }
    return;
  },

  observeUnrevealedItems() {
    if (!this._scrollObserver) return;
    const selectors = '.study-mode-card, .deck-card, .subject-group, .stat-card, .lms-preview-card';
    document.querySelectorAll(selectors).forEach((el, idx) => {
      if (!el.classList.contains('scroll-reveal-bound')) {
        el.classList.add('scroll-reveal-bound', 'scroll-reveal-item');
        const colDelay = (idx % 3) * 30;
        el.style.setProperty('--reveal-delay', `${colDelay}ms`);
        this._scrollObserver.observe(el);
      }
    });
    this.initBlurCullingObserver();
  },

  // --- INITIALIZATION ---
  async init() {
    // 0. Setup Navigation & Events FIRST (Fault-Tolerant: interface remains interactive even if async DB/render fails)
    try {
      this.setupEventListeners();
    } catch (listenerErr) {
      console.error('[App.init] Lỗi khi gắn event listener:', listenerErr);
    }

    // 1. Setup DB
    try {
      await db.init();
    } catch (dbErr) {
      console.error('[App.init] Lỗi khi khởi tạo database:', dbErr);
    }

    try {
      this.initHeroGlassMatrix();
      this.initLiquidGlassLensFilter();
      this.initScrollRevealObserver();
    } catch (fxErr) {
      console.warn('[App.init] Lỗi hiệu ứng đồ họa ban đầu:', fxErr);
    }

    // Check migration notice (Section A)
    try {
      const notice = await db.getMeta('migration_notice', null);
      if (notice && !notice.shown) {
        this.showToast(notice.message, 'success');
        notice.shown = true;
        await db.setMeta('migration_notice', notice);
      }
    } catch (e) {}

    // Load last used subject
    try {
      this.lastUsedSubjectId = localStorage.getItem('last_used_subject_id') || null;
    } catch (e) {}

    // 2. Load User Preferences & Theme (Prompt 1c: 3 Themes violet-rose, monochrome, white-orange)
    try {
      const savedTheme = (await db.getMeta('appTheme', null)) || (function() {
        try { return localStorage.getItem('mindsparks_theme'); } catch(e) { return null; }
      })() || 'violet-rose';
      await this.setTheme(savedTheme, { syncDefaultBg: false });
    } catch (themeErr) {
      console.error('[App.init] Lỗi khi nạp theme:', themeErr);
    }

    // Load saved background with robust error handling (Stream 1 / Prompt 1v Item A6)
    try {
      let savedBg = await db.getMeta('backgroundSrc', null);
      if (savedBg === null || savedBg === undefined) {
        savedBg = './backgrounds/bg-2.webp';
        await db.setMeta('backgroundSrc', savedBg);
        await this.setBackground(savedBg, true);
      } else if (savedBg === 'custom_blob') {
        const blob = await db.getMeta('customBackgroundBlob', null);
        if (blob instanceof Blob) {
          await this.setBackground(blob, true);
        } else {
          await this.setBackground('none', true);
        }
      } else if (typeof savedBg === 'string' && savedBg.startsWith('data:image/')) {
        // Migration: convert legacy base64 dataURL to Blob in IndexedDB (only if allowed raster image)
        if (this.isAllowedImageUrl(savedBg, { allowBlob: false })) {
          try {
            const res = await fetch(savedBg);
            const blob = await res.blob();
            await this.setBackground(blob, false);
          } catch (e) {
            await this.setBackground('none', true);
          }
        } else {
          await this.setBackground('none', true);
        }
      } else if (savedBg && savedBg !== 'none') {
        if (typeof savedBg === 'string' && savedBg.startsWith('./backgrounds/') && /\.(jpg|jpeg|png)$/i.test(savedBg)) {
          savedBg = savedBg.replace(/\.(jpg|jpeg|png)$/i, '.webp');
        }
        await this.setBackground(savedBg, true);
      }
    } catch (bgLoadErr) {
      console.error('[App.init] Lỗi khi nạp hình nền:', bgLoadErr);
    }

    // 3. User settings
    try {
      const soundEnabled = await db.getMeta('soundEnabled', true);
      sounds.setEnabled(soundEnabled);
      const soundToggle = document.getElementById('setting-sound');
      if (soundToggle) soundToggle.checked = soundEnabled;

      const tabSoundEnabled = await db.getMeta('tabSoundEnabled', true);
      sounds.setTabSoundEnabled(tabSoundEnabled);
      const tabSoundToggle = document.getElementById('setting-tab-sound');
      if (tabSoundToggle) tabSoundToggle.checked = tabSoundEnabled;

      const dailyGoal = await db.getMeta('dailyGoal', 20);
      const goalInput = document.getElementById('setting-daily-goal');
      if (goalInput) {
        goalInput.value = dailyGoal;
        this.syncNumberStepper(goalInput);
      }

      const perQTimer = await db.getMeta('perQTimerEnabled', false);
      const perQSec = await db.getMeta('perQSeconds', 30);
      const perQToggle = document.getElementById('setting-per-q-timer');
      const perQInput = document.getElementById('setting-per-q-seconds');
      if (perQToggle) perQToggle.checked = perQTimer;
      if (perQInput) {
        perQInput.value = perQSec;
        this.syncNumberStepper(perQInput);
      }

      // Load collapsed sidebar state
      const sidebarCollapsed = await db.getMeta('sidebarCollapsed', false);
      if (sidebarCollapsed) {
        const sidebar = document.getElementById('app-sidebar');
        const main = document.querySelector('.app-main');
        if (sidebar) sidebar.classList.add('collapsed');
        if (main) main.classList.add('sidebar-collapsed');
        this._detachSidebarLabels();
      }

      // Check for saved session to restore (Section 5)
      const savedSession = await db.getMeta('activeSessionBackup', null);
      if (savedSession && savedSession.cardIds && savedSession.cardIds.length > 0) {
        const banner = document.getElementById('session-restore-banner');
        if (banner) banner.style.display = 'flex';
      }
    } catch (settingsErr) {
      console.error('[App.init] Lỗi khi nạp cài đặt:', settingsErr);
    }

    // 4. Setup PWA & Service Worker
    try {
      this.setupPWA();
    } catch (pwaErr) {
      console.warn('[App.init] Lỗi setup PWA:', pwaErr);
    }

    // Setup Performance Engine (Part B & Wave B5 Adaptive Tier)
    try {
      if (typeof PERF_CONFIG !== 'undefined') {
        if (PERF_CONFIG.COMPOSITOR_ONLY_ANIM) {
          document.body.classList.add('perf-compositor-anim');
        }
        if (PERF_CONFIG.CONTENT_VISIBILITY === false) {
          document.body.classList.add('no-content-visibility');
        }
      }
      this.applyPerfTier();
      this.setupPerfTierListeners();
      this.initWorker();
      this.setupIdleAndVisibilityListeners();
    } catch (perfErr) {
      console.warn('[App.init] Lỗi setup Perf Engine:', perfErr);
    }

    // 5. Initial Render (BẮT BUỘC LUÔN CHẠY)
    try {
      if (this._renderedViewRevision) {
        this._renderedViewRevision = { dashboard: 0, decks: 0, bank: 0, stats: 0 };
      }
      this.updateHeroQuote();
      await this.updateGlobalStats();
      await this.renderDashboard();
      if (this.currentView === 'bank') {
        await this.renderQuestionBank();
      } else if (this.currentView === 'decks') {
        await this.renderDecks();
      } else if (this.currentView === 'stats') {
        await this.renderStatsView();
      }
    } catch (renderErr) {
      console.error('[App.init] Lỗi render Dashboard:', renderErr);
    }

    if (typeof window !== 'undefined' && window.LofiPlayer && typeof window.LofiPlayer.updateUI === 'function') {
      try { window.LofiPlayer.updateUI(); } catch (e) { console.warn('Lofi updateUI failed:', e); }
    }
  },

  // --- PERFORMANCE ENGINE & WEB WORKER HELPERS (Part B) ---
  _perfTierListenersBound: false,
  _worker: null,
  _workerReqId: 0,
  _workerCallbacks: new Map(),

  applyPerfTier(modeOverride) {
    if (typeof document === 'undefined' || !document.body || !document.body.classList) return 'full';
    const resolved = (typeof PERF_CONFIG !== 'undefined' && typeof PERF_CONFIG.detectPerfTier === 'function')
      ? PERF_CONFIG.detectPerfTier(modeOverride)
      : 'full';
    if (resolved === 'lite') {
      document.body.classList.add('perf-lite');
      document.body.classList.add('disable-backdrop-blur');
    } else {
      document.body.classList.remove('perf-lite');
      document.body.classList.remove('disable-backdrop-blur');
    }
    if (document.body.dataset) {
      document.body.dataset.perfTier = resolved;
    }
    return resolved;
  },

  setPerfTier(mode = 'auto') {
    const normalized = (mode === 'lite' || mode === 'full') ? mode : 'auto';
    if (typeof PERF_CONFIG !== 'undefined' && typeof PERF_CONFIG.setPerfTierPreference === 'function') {
      PERF_CONFIG.setPerfTierPreference(normalized);
    } else {
      try {
        if (typeof localStorage !== 'undefined' && localStorage) {
          localStorage.setItem('tinhminh_perf_tier', normalized);
        }
      } catch (_) {}
    }
    return this.applyPerfTier();
  },

  setupPerfTierListeners() {
    if (this._perfTierListenersBound || typeof window === 'undefined') return;
    this._perfTierListenersBound = true;
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('storage', (e) => {
        if (!e || !e.key || e.key === 'tinhminh_perf_tier') {
          this.applyPerfTier();
        }
      });
    }
    const mm = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    if (mm && typeof mm.addEventListener === 'function') {
      mm.addEventListener('change', () => this.applyPerfTier());
    }
  },

  yieldToMain() {
    if (typeof scheduler !== 'undefined' && typeof scheduler.yield === 'function') {
      return scheduler.yield();
    }
    return new Promise(resolve => {
      if (typeof MessageChannel !== 'undefined') {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => resolve();
        channel.port2.postMessage(null);
      } else {
        setTimeout(resolve, 0);
      }
    });
  },

  initWorker() {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') return;
    if (typeof PERF_CONFIG !== 'undefined' && !PERF_CONFIG.USE_WEB_WORKER) return;
    if (this._worker) return;

    try {
      this._worker = new Worker('./js/worker.js');
      this._worker.onmessage = (e) => {
        const { id, success, result, error } = e.data || {};
        const cb = this._workerCallbacks.get(id);
        if (cb) {
          if (cb.timer) clearTimeout(cb.timer);
          this._workerCallbacks.delete(id);
          if (success) cb.resolve(result);
          else cb.reject(new Error(error || 'Worker task failed'));
        }
      };
      this._worker.onerror = (err) => {
        console.warn('[WebWorker] Background worker error, falling back to main thread:', err);
        const workerErr = new Error((err && err.message) || 'WebWorker error');
        for (const [, cb] of this._workerCallbacks.entries()) {
          if (cb.timer) clearTimeout(cb.timer);
          try { cb.reject(workerErr); } catch (_) {}
        }
        this._workerCallbacks.clear();
        try {
          if (this._worker && typeof this._worker.terminate === 'function') {
            this._worker.terminate();
          }
        } catch (_) {}
        this._worker = null;
      };
    } catch (err) {
      console.warn('[WebWorker] Could not initialize Web Worker:', err);
      this._worker = null;
    }
  },

  callWorker(action, payload, transferables = [], timeoutMs = 8000) {
    if (!this._worker && typeof PERF_CONFIG !== 'undefined' && PERF_CONFIG.USE_WEB_WORKER) {
      this.initWorker();
    }
    if (!this._worker) {
      return null;
    }

    const id = ++this._workerReqId;
    return new Promise((resolve, reject) => {
      const timer = timeoutMs > 0 ? setTimeout(() => {
        if (this._workerCallbacks.has(id)) {
          this._workerCallbacks.delete(id);
          reject(new Error(`Worker timeout (${action})`));
        }
      }, timeoutMs) : null;

      this._workerCallbacks.set(id, { resolve, reject, timer });
      try {
        this._worker.postMessage({ id, action, payload }, transferables);
      } catch (err) {
        if (timer) clearTimeout(timer);
        this._workerCallbacks.delete(id);
        reject(err);
      }
    });
  },

  setupIdleAndVisibilityListeners() {
    if (typeof window === 'undefined') return;
    let idleTimeout = null;
    let lastIdleResetMs = 0;
    const syncAsciiVisibilityOnly = () => {
      if (typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.syncVisibility === 'function') {
        window.AsciiBg.syncVisibility();
      }
    };
    const resetIdle = () => {
      const wasIdle = document.body.classList.contains('app-idle');
      if (wasIdle) {
        document.body.classList.remove('app-idle');
      }
      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      if (!wasIdle && idleTimeout !== null && (now - lastIdleResetMs) < 2000) {
        return;
      }
      lastIdleResetMs = now;
      clearTimeout(idleTimeout);
      if (typeof PERF_CONFIG !== 'undefined' && PERF_CONFIG.IDLE_PAUSE) {
        idleTimeout = setTimeout(() => {
          // Never pause ASCII background on mouse/keyboard idle — ASCII only pauses when document.hidden === true
          if (document.documentElement && document.documentElement.getAttribute('data-theme') !== 'ascii') {
            document.body.classList.add('app-idle');
          }
        }, 30000);
      }
    };

    ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(evt => {
      window.addEventListener(evt, resetIdle, { passive: true });
    });
    resetIdle();

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        document.body.classList.add('app-hidden');
      } else {
        document.body.classList.remove('app-hidden');
        resetIdle();
      }
      syncAsciiVisibilityOnly();
    });
  },

  preloadNextCardMath(session) {
    if (!session || !session.cards) return;
    const nextCard = session.cards[session.currentIndex + 1];
    if (!nextCard) return;

    const runPreload = () => {
      try {
        if (nextCard.question) this.renderLatexText(nextCard.question);
        if (Array.isArray(nextCard.options)) {
          nextCard.options.forEach(opt => {
            const txt = typeof opt === 'string' ? opt : (opt?.text || '');
            if (txt) this.renderLatexText(txt);
          });
        }
        if (nextCard.explanation) this.renderLatexText(nextCard.explanation);
      } catch (_) {}
    };

    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(runPreload, { timeout: 200 });
    } else {
      setTimeout(runPreload, 30);
    }
  },

  stripCitationArtifacts(text) {
    if (!text || (typeof text === 'string' && text.indexOf('[') === -1 && text.indexOf('【') === -1)) {
      return text || '';
    }
    if (typeof stripCitationArtifacts === 'function') {
      return stripCitationArtifacts(text);
    }
    if (typeof text !== 'string') return text || '';
    return text
      .replace(/\[\s*cite(?:_start|_end)?\s*(?::[^\]]*)?\]/gi, '')
      .replace(/【[^】]*】/g, '')
      .replace(/\s+([.,;:?!])/g, '$1')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  },

  // --- OPTION LAYOUT ADAPTATION & WIDE CONTENT DETECTOR ---
  isWideMatrixOrTableOption(text) {
    if (!text) return false;
    const str = typeof text === 'object' && text !== null ? String(text.text || '') : String(text);
    if (!str.trim()) return false;

    // 1. Chứa bảng HTML (<table class="md-table"> hoặc <table) hoặc Markdown Table -> Chuyển sang 1 cột
    if (str.includes('<table') || /\|[ \t]*:?-{2,}:?[ \t]*\|/.test(str)) {
      return true;
    }

    // 2. CHỈ chuyển sang 1 cột khi ma trận rộng có từ 3 cột trở lên
    // (tức bên trong \begin{...matrix} / \begin{array} có ít nhất 2 dấu '&' trên cùng một hàng)
    // Tuyệt đối KHÔNG dựa vào độ dài chuỗi LaTeX thô (vì \frac, \begin{cases} viết dài nhưng hiển thị rất gọn)
    // và KHÔNG gộp vectơ 1 cột hay hệ phương trình nhỏ \begin{cases} vào 1 cột.
    const matrixRegex = /\\begin\{(?:[a-zA-Z]*matrix|array)\}([\s\S]*?)\\end\{(?:[a-zA-Z]*matrix|array)\}/g;
    let mMatch;
    while ((mMatch = matrixRegex.exec(str)) !== null) {
      const matrixBody = mMatch[1];
      const rows = matrixBody.split(/\\\\|\\cr/);
      for (const row of rows) {
        const ampCount = (row.match(/(?<!\\)&/g) || []).length;
        if (ampCount >= 2) {
          return true;
        }
      }
    }

    return false;
  },

  // --- CENTRALIZED IMAGE URL ALLOWLIST & MISSING IMAGE DETECTOR ---
  sanitizeImageUrl(rawUrl, options = {}) {
    if (typeof globalThis !== 'undefined' && globalThis.MindSparksSecurity && typeof globalThis.MindSparksSecurity._coreSanitizeImageUrl === 'function') {
      return globalThis.MindSparksSecurity._coreSanitizeImageUrl(rawUrl, options);
    }
    if (typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed || /[\x00-\x20\x7f]/.test(trimmed)) return '';
    if (/^data:/i.test(trimmed)) {
      return /^data:image\/(?:webp|png|jpeg|jpg|gif);base64,[A-Za-z0-9+/=_-]+$/i.test(trimmed) ? trimmed : '';
    }
    const allowBlob = !options || options.allowBlob !== false;
    if (/^blob:/i.test(trimmed)) {
      if (!allowBlob || trimmed.includes('..') || /["'<>()\\`;]/.test(trimmed)) return '';
      const blobRest = trimmed.slice(5);
      if (!blobRest || /^(?:javascript|data|vbscript):/i.test(blobRest)) return '';
      return /^blob:[A-Za-z0-9._:/-]+$/.test(trimmed) ? trimmed : '';
    }
    if (trimmed.includes(':') || trimmed.startsWith('/') || trimmed.includes('\\') || /["'<>()`;]/.test(trimmed)) {
      return '';
    }
    if (!trimmed.startsWith('./') && trimmed.includes('/')) return '';
    let decoded = trimmed;
    try {
      decoded = decodeURIComponent(trimmed);
    } catch (_) {
      return '';
    }
    if (decoded.includes(':') || decoded.startsWith('/') || decoded.includes('\\') || /[\x00-\x1f\x7f"'<>()`;]/.test(decoded)) {
      return '';
    }
    if (!decoded.startsWith('./') && decoded.includes('/')) return '';
    const cleanPath = decoded.split(/[?#]/)[0];
    if (!cleanPath) return '';
    const segments = cleanPath.split('/');
    const startIdx = segments[0] === '.' ? 1 : 0;
    if (segments.length <= startIdx) return '';
    for (let i = startIdx; i < segments.length; i++) {
      const seg = segments[i];
      if (!seg || seg === '.' || seg === '..') return '';
    }
    return trimmed;
  },

  isAllowedImageUrl(rawUrl, options = {}) {
    return Boolean(this.sanitizeImageUrl(rawUrl, options));
  },

  getCardImages(card, options = {}) {
    if (!card || typeof card !== 'object') return [];
    const allowBlob = !options || options.allowBlob !== false;
    if (Array.isArray(card.images)) {
      const valid = card.images
        .map((src) => this.sanitizeImageUrl(src, { allowBlob }))
        .filter(Boolean);
      if (valid.length > 0) return valid;
    }
    const single = this.sanitizeImageUrl(card.image, { allowBlob });
    return single ? [single] : [];
  },

  _cardHasAnyImage(card) {
    if (!card) return false;
    if (this.getCardImages(card).length > 0) return true;
    const rawOpts = Array.isArray(card.rawOptions) ? card.rawOptions : [];
    for (let i = 0; i < rawOpts.length; i++) {
      const o = rawOpts[i];
      if (o && typeof o === 'object' && o.image && this.isAllowedImageUrl(o.image, { allowBlob: true })) return true;
    }
    const opts = Array.isArray(card.options) ? card.options : [];
    for (let i = 0; i < opts.length; i++) {
      const o = opts[i];
      if (o && typeof o === 'object' && o.image && this.isAllowedImageUrl(o.image, { allowBlob: true })) return true;
    }
    return false;
  },

  _getCardOptionTexts(card) {
    if (!card) return [];
    const texts = [];
    const collect = (arr) => {
      if (!Array.isArray(arr)) return;
      for (let i = 0; i < arr.length; i++) {
        const o = arr[i];
        if (typeof o === 'string') {
          if (o) texts.push(o);
        } else if (o && typeof o === 'object' && typeof o.text === 'string' && o.text) {
          texts.push(o.text);
        }
      }
    };
    collect(card.rawOptions);
    collect(card.options);
    return texts;
  },

  _hasMissingImageTag(text) {
    return /\[Cần hình minh họa[^\]]*\]/i.test(String(text || ''));
  },

  _stripMissingImageTag(text) {
    if (typeof text !== 'string' || !text) return text || '';
    return text
      .replace(/[ \t]*\[Cần hình minh họa[^\]]*\][ \t]*/gi, ' ')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  },

  isQuestionMissingImage(card) {
    if (!card) return false;
    if (this.getCardImages(card).length === 0 && !this._cardHasAnyImage(card)) {
      if (card.ignoreMissingImage) return false;

      const q = String(card.question || '');
      const optTexts = this._getCardOptionTexts(card);

      if (card.needsImage || card.missingImage) return true;

      // 1. Chứa tag rõ ràng ở câu hỏi hoặc đáp án ([Cần hình minh họa] hoặc [Cần hình minh họa: nguồn])
      if (this._hasMissingImageTag(q) || optTexts.some(t => this._hasMissingImageTag(t))) {
        return true;
      }
      if (!q) return false;

      // 2. Chứa các cụm từ chỉ hình minh họa / đồ thị
      if (/(?:hình vẽ minh họa|đồ thị bên|trên hình vẽ|hình bên|đồ thị dưới đây|hình dưới đây)/i.test(q)) {
        return true;
      }

      // 3. Chứa cụm từ bảng nhưng câu hỏi KHÔNG có bảng Markdown hoặc thẻ table
      if (/(?:bảng bên dưới|bảng dưới đây|bảng sau)/i.test(q)) {
        const hasTable = q.includes('<table') || /\|[ \t]*:?-{2,}:?[ \t]*\|/.test(q);
        if (!hasTable) return true;
      }
    }

    return false;
  },

  getCardReviewReasons(card) {
    if (!card) return [];
    const reasons = [];
    const addReason = (reason) => {
      const clean = String(reason || '').replace(/^⚠️\s*/, '').trim();
      if (clean && !reasons.includes(clean)) reasons.push(clean);
    };

    if (this.isQuestionMissingImage(card)) {
      addReason('Thiếu hình minh họa');
    }

    const q = String(card.question || '');
    if (Boolean(card.hasDuplicateOptions) || q.includes('[Cần kiểm tra: trùng đáp án]')) {
      addReason('Trùng đáp án');
    }

    if (Boolean(card.needsReview || card.needs_review)) {
      const explicitReason = String(card.reviewReason || card.reviewWarning || '').replace(/^⚠️\s*/, '').trim();
      if (explicitReason) {
        addReason(explicitReason);
      } else if (reasons.length === 0) {
        addReason('Cần kiểm tra lại');
      }
    }

    return reasons;
  },

  isCardNeedsReview(card) {
    return this.getCardReviewReasons(card).length > 0;
  },

  countNeedsReviewCards(cards) {
    const list = Array.isArray(cards) ? cards : [];
    let total = 0;
    let missingImageCount = 0;
    for (let i = 0; i < list.length; i++) {
      const card = list[i];
      if (this.isCardNeedsReview(card)) {
        total++;
        if (this.isQuestionMissingImage(card)) {
          missingImageCount++;
        }
      }
    }
    return {
      total,
      missingImageCount,
      otherCount: total - missingImageCount
    };
  },

  renderMissingImageBadgeHtml(card, options = {}) {
    let html = '';
    if (this.isQuestionMissingImage(card)) {
      const safeId = card && card.id
        ? this._escapeJsAttr(String(card.id))
        : '';
      const dismissBtnHtml = safeId && options.allowDismiss !== false
        ? `<button type="button" class="btn-dismiss-missing-image" onclick="event.stopPropagation(); App.dismissMissingImageWarning('${safeId}', this)" title="Gỡ cảnh báo nếu câu hỏi đã đủ dữ kiện, không cần ảnh">Không cần ảnh</button>`
        : '';
      html += `
        <div class="card-missing-image-badge" role="alert">
          <span class="missing-image-icon">⚠️</span>
          <span class="missing-image-text">Câu hỏi này cần hình minh họa gốc — bấm biểu tượng ✏️ <strong>Sửa thẻ</strong> để dán/tải ảnh lên</span>
          ${dismissBtnHtml}
        </div>
      `;
    }
    if (card && (card.hasDuplicateOptions || (card.question && card.question.includes('[Cần kiểm tra: trùng đáp án]')))) {
      html += `
        <div class="card-missing-image-badge card-duplicate-warning-badge" role="alert" style="margin-top: 6px;">
          <span class="missing-image-icon">⚠️</span>
          <span class="missing-image-text">Cần kiểm tra: Câu hỏi có phương án trùng lặp nội dung — bấm biểu tượng ✏️ <strong>Sửa thẻ</strong> để điều chỉnh</span>
        </div>
      `;
    }
    return html;
  },

  async dismissMissingImageWarning(cardId, btnEl = null) {
    if (!cardId) return null;
    const card = await db.getCard(cardId);
    if (!card) return null;

    const wasNeedsReview = this.isCardNeedsReview(card);
    const stripOptList = (list) => Array.isArray(list)
      ? list.map(opt => {
          if (typeof opt === 'string') return this._stripMissingImageTag(opt);
          if (opt && typeof opt === 'object') {
            return { ...opt, text: this._stripMissingImageTag(opt.text || '') };
          }
          return opt;
        })
      : list;

    const updates = {
      question: this._stripMissingImageTag(card.question || ''),
      rawOptions: stripOptList(card.rawOptions),
      options: stripOptList(card.options),
      needsImage: false,
      missingImage: false,
      ignoreMissingImage: true
    };
    if (/thiếu hình/i.test(String(card.reviewReason || card.reviewWarning || ''))) {
      updates.needsReview = false;
      updates.needs_review = false;
      updates.reviewReason = '';
      updates.reviewWarning = '';
    }

    const savedCard = await db.updateCardContent(cardId, updates);
    const updatedCard = savedCard || { ...card, ...updates };
    const stillNeedsReview = this.isCardNeedsReview(updatedCard);

    if (this.activeSession && Array.isArray(this.activeSession.cards)) {
      const idx = this.activeSession.cards.findIndex(c => c.id === cardId);
      if (idx !== -1) {
        Object.assign(this.activeSession.cards[idx], updates);
      }
    }

    if (Array.isArray(this.currentFilteredBankCards)) {
      const fIdx = this.currentFilteredBankCards.findIndex(c => c.id === cardId);
      if (fIdx !== -1) {
        if (this.bankFilters?.reviewOnly && !stillNeedsReview) {
          this.currentFilteredBankCards.splice(fIdx, 1);
        } else {
          Object.assign(this.currentFilteredBankCards[fIdx], updates);
        }
      }
    }

    if (typeof document !== 'undefined') {
      if (wasNeedsReview && !stillNeedsReview) {
        const rCountEl = document.getElementById('bank-count-review');
        if (rCountEl) {
          const curCount = parseInt(rCountEl.textContent, 10) || 0;
          const nextCount = Math.max(0, curCount - 1);
          rCountEl.textContent = String(nextCount);
          const rBtnEl = document.getElementById('bank-filter-review');
          if (rBtnEl && !this.bankFilters?.reviewOnly) {
            rBtnEl.classList.toggle('has-items', nextCount > 0);
          }
        }
      }

      const cardEl = document.getElementById(`bank-item-${cardId}`);
      if (cardEl) {
        if (this.bankFilters?.reviewOnly && !stillNeedsReview) {
          cardEl.remove();
          const listContainer = document.getElementById('bank-cards-list');
          if (listContainer && listContainer.querySelectorAll('.bank-card-item').length === 0) {
            await this.renderQuestionBank();
          }
        } else {
          cardEl.classList?.toggle('is-needs-review', stillNeedsReview);
          cardEl.querySelectorAll?.('.card-missing-image-badge:not(.card-duplicate-warning-badge)')?.forEach(el => el.remove());

          const flagBadge = cardEl.querySelector?.('.badge-review-flag');
          if (flagBadge) {
            if (!stillNeedsReview) {
              flagBadge.remove();
            } else {
              const reasons = this.getCardReviewReasons(updatedCard);
              flagBadge.title = reasons.join(' • ') || 'Cần kiểm tra lại';
            }
          }

          const qEl = cardEl.querySelector?.('.bank-question-text');
          if (qEl) {
            qEl.innerHTML = this.formatRichText(updatedCard.question);
          }

          const optCells = cardEl.querySelectorAll?.('.bank-option-text');
          if (optCells && optCells.length > 0) {
            const ansIdx = this.getCorrectOptionIndex(updatedCard);
            optCells.forEach((optTextEl, i) => {
              const rawText = this.getCardRawOptionAt(updatedCard, i);
              const { letter, cleanText } = this.cleanOptionText(rawText, i);
              const rawOpt = updatedCard.rawOptions && updatedCard.rawOptions[i];
              const opt = updatedCard.options && updatedCard.options[i];
              const optImg = (rawOpt && rawOpt.image) || (typeof opt === 'object' && opt !== null ? opt.image : null) || null;
              optTextEl.innerHTML = `${cleanText ? this.formatRichText(cleanText) : ''} ${i === ansIdx ? '✓' : ''}${optImg ? this.renderCardImageHtml(optImg, 'Hình đáp án ' + letter, true) : ''}`;
            });
          }
        }
      } else if (btnEl && typeof btnEl.closest === 'function') {
        const badgeEl = btnEl.closest('.card-missing-image-badge');
        if (badgeEl) badgeEl.remove();
      }
    }

    this.showToast('Đã gỡ cảnh báo thiếu hình minh họa', 'success');
    return updatedCard;
  },

  // --- REMAP EXPLANATION LETTERS ON SHUFFLE ---
  remapExplanationLetters(text, letterMap) {
    if (!text || !letterMap || typeof text !== 'string') return text || '';

    const normMap = {};
    const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    letters.forEach((L, idx) => {
      const l = L.toLowerCase();
      const mapped = letterMap[L] || letterMap[l] || letterMap[idx];
      if (mapped) {
        normMap[L] = String(mapped).toUpperCase();
        normMap[l] = String(mapped).toLowerCase();
      }
    });

    let hasChange = false;
    for (const [k, v] of Object.entries(normMap)) {
      if (k.toUpperCase() !== v.toUpperCase()) {
        hasChange = true;
        break;
      }
    }
    if (!hasChange) return text;

    // 1. Bảo vệ khối Code Blocks, Inline Code và LaTeX
    const nonce = this._makeRichTextNonce();
    const protectedBlocks = [];
    const protect = (match) => {
      const idx = protectedBlocks.length;
      protectedBlocks.push(match);
      return `@@@MS_${nonce}_EXP_PROTECTED_${idx}@@@`;
    };

    let str = text;
    // Fenced code blocks
    str = str.replace(/```[\s\S]*?```/g, protect);
    // Inline code
    str = str.replace(/`[^`\r\n]+`/g, protect);
    // Display math $$...$$ or \[...\]
    str = str.replace(/\$\$[\s\S]*?\$\$/g, protect);
    str = str.replace(/\\\[[\s\S]*?\\\]/g, protect);
    // Inline math $...$ or \(...\)
    str = str.replace(/\\\(.*?\\\)/g, protect);
    str = str.replace(/\$[^$\r\n]+?\$/g, protect);

    // 2. Remap các chữ cái A-G đứng sau từ khóa chỉ phương án
    // Keywords: phương án, đáp án, lựa chọn, loại trừ, loại bỏ, loại, chọn
    const groupRegex = /((?:^|[^\p{L}\p{N}_])(?:phương án|đáp án|lựa chọn|loại trừ|loại bỏ|loại|chọn)(?:\s+(?:các\s+)?(?:phương án|đáp án|lựa chọn|câu))?(?:\s*(?:là|gồm|đúng là|sai là|:))?\s+)(\(?[A-Ga-g]\)?(?:(?:[\s,;]+|[\s,;]+(?:và|hoặc|hay|and|or)[\s,;]+)\(?[A-Ga-g]\)?)*)(?=[^\p{L}\p{N}]|$)/giu;

    str = str.replace(groupRegex, (fullMatch, prefix, lettersList) => {
      const remappedLetters = lettersList.replace(/(?<!\p{L})([A-Ga-g])(?!\p{L})/gu, (m, letter) => {
        return normMap[letter] || letter;
      });
      return `${prefix}${remappedLetters}`;
    });

    // 3. Khôi phục lại các khối được bảo vệ
    protectedBlocks.forEach((block, idx) => {
      str = str.replace(`@@@MS_${nonce}_EXP_PROTECTED_${idx}@@@`, () => block);
    });

    return str;
  },

  getOptionLetterMap(card, cardIdx = null) {
    const session = this.activeSession;
    if (!session || !session.cardShuffledOptions) return null;
    const idx = (cardIdx !== null && cardIdx !== undefined) ? cardIdx : session.currentIndex;
    const shuffledList = session.cardShuffledOptions[idx];
    if (!shuffledList || !Array.isArray(shuffledList)) return null;

    const defaultLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const letterMap = {};

    shuffledList.forEach((item, displayIdx) => {
      const displayLetter = defaultLetters[displayIdx] || String.fromCharCode(65 + displayIdx);
      const origIdx = (item.originalIdx !== undefined) ? item.originalIdx : (item.origIdx !== undefined ? item.origIdx : displayIdx);
      const origLetter = defaultLetters[origIdx] || String.fromCharCode(65 + origIdx);

      letterMap[origLetter] = displayLetter;
      letterMap[origLetter.toLowerCase()] = displayLetter.toLowerCase();
      letterMap[origIdx] = displayLetter;
    });

    return letterMap;
  },

  // --- MARKDOWN TABLE PARSER & CELL RENDERER ---
  _renderMarkdownTable(tableStr) {
    if (!tableStr) return null;
    const lines = tableStr.trim().split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) return null;

    let delimIdx = -1;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)+[ \t]*\|?$/.test(line)) {
        delimIdx = i;
        break;
      }
    }

    if (delimIdx === -1) return null;

    const parseRow = (rowStr) => {
      let clean = rowStr.trim();
      if (clean.startsWith('|')) clean = clean.slice(1);
      if (clean.endsWith('|')) clean = clean.slice(0, -1);
      // Bảo vệ escaped pipe \|
      clean = clean.replace(/\\\|/g, '@@@ESCAPED_PIPE@@@');
      const cells = clean.split('|').map(c => c.replace(/@@@ESCAPED_PIPE@@@/g, '|').trim());
      return cells;
    };

    const delimCells = parseRow(lines[delimIdx]);
    const alignments = delimCells.map(c => {
      const left = c.startsWith(':');
      const right = c.endsWith(':');
      if (left && right) return 'center';
      if (right) return 'right';
      if (left) return 'left';
      return '';
    });

    const headers = delimIdx > 0 ? lines.slice(0, delimIdx).map(parseRow) : [];
    const bodyRows = lines.slice(delimIdx + 1).map(parseRow);

    let html = '<div class="table-scroll"><table class="md-table">';
    if (headers.length > 0) {
      html += '<thead>';
      headers.forEach(hRow => {
        html += '<tr>';
        hRow.forEach((cell, idx) => {
          const align = alignments[idx] ? ` style="text-align: ${alignments[idx]};"` : '';
          const content = this._renderTableCell(cell);
          html += `<th${align}>${content}</th>`;
        });
        html += '</tr>';
      });
      html += '</thead>';
    }

    if (bodyRows.length > 0) {
      html += '<tbody>';
      bodyRows.forEach(bRow => {
        if (bRow.length === 1 && !bRow[0]) return;
        html += '<tr>';
        bRow.forEach((cell, idx) => {
          const align = alignments[idx] ? ` style="text-align: ${alignments[idx]};"` : '';
          const content = this._renderTableCell(cell);
          html += `<td${align}>${content}</td>`;
        });
        html += '</tr>';
      });
      html += '</tbody>';
    }

    html += '</table></div>';
    return html;
  },

  _renderTableCell(cellText) {
    if (!cellText) return '';
    const nonce = this._makeRichTextNonce();
    // 1. Tokenize inline code `...`
    const inlineCodes = [];
    let str = cellText.replace(/`([^`\r\n]+)`/g, (match, inline) => {
      const idx = inlineCodes.length;
      inlineCodes.push(`<code class="inline-code">${this._escapeHtml(inline)}</code>`);
      return `@@@MS_${nonce}_INLINE_CODE_${idx}@@@`;
    });

    // 2. Render LaTeX & escape HTML
    let rendered = this.renderLatexText(str);

    // 3. Restore inline code (use callback so $& / $' patterns in code never corrupt output)
    inlineCodes.forEach((cHtml, idx) => {
      rendered = rendered.replace(`@@@MS_${nonce}_INLINE_CODE_${idx}@@@`, () => cHtml);
    });

    return rendered;
  },

  // --- HELPER: RENDER SINGLE MATH FORMULA VIA KATEX ---
  _renderMathCode(rawMathCode, isBlock) {
    let code = rawMathCode;
    code = code.replace(/\x09heta/g, '\\theta')
               .replace(/\x0crac/g, '\\frac')
               .replace(/\x08eta/g, '\\beta')
               .replace(/\x0dho/g, '\\rho')
               .replace(/\\frac\{/g, '\\dfrac{');

    code = code.replace(/@@@MS_ESCAPED_DOLLAR@@@/g, '\\$');
    code = code.replace(/(^|[^\\])%/g, '$1\\%');

    const hasKatex = (typeof katex !== 'undefined' && typeof katex.renderToString === 'function') ||
                     (typeof window !== 'undefined' && typeof window.katex !== 'undefined' && typeof window.katex.renderToString === 'function');
    const katexEngine = typeof katex !== 'undefined' && typeof katex.renderToString === 'function'
      ? katex
      : (typeof window !== 'undefined' ? window.katex : null);

    if (!hasKatex || !katexEngine) {
      return `<span class="katex-inline-wrap inline-block align-middle mx-1 font-mono">${this._escapeHtml(code)}</span>`;
    }

    try {
      const cacheKey = (isBlock ? 'B:' : 'I:') + code;
      let rendered = null;
      let cache = (typeof this !== 'undefined' && this && this._katexCache) || (typeof App !== 'undefined' && App && App._katexCache) || null;
      if (!cache) {
        try {
          if (typeof globalThis !== 'undefined') {
            if (!globalThis._msKatexCache) globalThis._msKatexCache = new Map();
            cache = globalThis._msKatexCache;
          }
        } catch (_) {}
      }

      if (cache && cache.has(cacheKey)) {
        rendered = cache.get(cacheKey);
      } else {
        rendered = katexEngine.renderToString(code, {
          displayMode: isBlock,
          throwOnError: false,
          maxSize: 50,
          maxExpand: 100,
          trust: false
        });
        if (cache) {
          if (cache.size >= 2500) {
            const firstKey = cache.keys().next().value;
            cache.delete(firstKey);
          }
          cache.set(cacheKey, rendered);
        }
      }

      if (isBlock) {
        return `<div class="katex-display-wrap overflow-x-auto">${rendered}</div>`;
      } else {
        return `<span class="katex-inline-wrap inline-block align-middle mx-1">${rendered}</span>`;
      }
    } catch (e) {
      console.warn('KaTeX render error:', e);
      return `<span class="katex-inline-wrap inline-block align-middle mx-1 font-mono">${this._escapeHtml(code)}</span>`;
    }
  },

  // --- RICH TEXT & MARKDOWN CODE & MIXED LATEX PARSER & RENDERER ---
  formatRichText(text) {
    if (text === null || text === undefined) return '';
    let str = this.stripCitationArtifacts(String(text));
    if (!str.trim()) return '';

    const nonce = this._makeRichTextNonce();
    const dollarToken = `@@@MS_${nonce}_DOLLAR@@@`;
    const tokenMap = new Map();
    const makeToken = (kind, html) => {
      const token = `@@@MS_${nonce}_${kind}_${tokenMap.size}@@@`;
      tokenMap.set(token, html);
      return token;
    };

    // 1. Bảo vệ ký hiệu đô-la tiền tệ đã escape \$ trước khi tokenize
    str = str.replace(/(?<!\\)\\\$/g, dollarToken);

    // 2. Tokenize fenced code blocks (```lang\n...``` hoặc ```...```)
    str = str.replace(/```([a-zA-Z0-9_\-]+)?\s*[\r\n]([\s\S]*?)```/g, (match, lang, code) => {
      const cleanCode = code.replace(/\r?\n$/, '').split(dollarToken).join('\\$');
      const safeCode = this._escapeHtml(cleanCode);
      const langAttr = lang ? ` data-lang="${this._escapeHtml(lang)}" class="language-${this._escapeHtml(lang)}"` : '';
      return `\n${makeToken('BLOCK', `<pre class="code-block"${langAttr}><code>${safeCode}</code></pre>`)}\n`;
    });

    // Fenced code block một dòng ```code```
    str = str.replace(/```([\s\S]*?)```/g, (match, code) => {
      const safeCode = this._escapeHtml(code.trim().split(dollarToken).join('\\$'));
      return `\n${makeToken('BLOCK', `<pre class="code-block"><code>${safeCode}</code></pre>`)}\n`;
    });

    // 3. Tokenize Markdown Tables
    const tableRegex = /((?:^[ \t]*\|?[^\r\n|]+\|[^\r\n]*\|?[ \t]*\r?\n)+^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)+[ \t]*\|?[ \t]*(?:\r?\n^[ \t]*\|?[^\r\n|]+\|[^\r\n]*\|?[ \t]*)*)/gm;
    str = str.replace(tableRegex, (match) => {
      const rawTable = match.split(dollarToken).join('\\$');
      const tableHtml = this._renderMarkdownTable(rawTable);
      if (!tableHtml) return match;
      return `\n${makeToken('BLOCK', tableHtml)}\n`;
    });

    // 4. Tokenize inline code `...`
    str = str.replace(/`([^`\r\n]+)`/g, (match, inline) => {
      const safeInline = this._escapeHtml(inline.split(dollarToken).join('\\$'));
      return makeToken('INLINE', `<code class="inline-code">${safeInline}</code>`);
    });

    // 5. Tokenize & Render KaTeX Math formulas (BẢO VỆ TUYỆT ĐỐI KHÔNG BỊ \n -> <br> LÀM HỎNG SVG PATHS)
    const mathRegex = /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^$\n]+?\$)/g;

    str = str.replace(mathRegex, (match) => {
      let isBlock = false;
      let code = match;
      if (code.startsWith('$$') && code.endsWith('$$')) {
        isBlock = true;
        code = code.slice(2, -2);
      } else if (code.startsWith('\\[') && code.endsWith('\\]')) {
        isBlock = true;
        code = code.slice(2, -2);
      } else if (code.startsWith('\\(') && code.endsWith('\\)')) {
        isBlock = false;
        code = code.slice(2, -2);
      } else if (code.startsWith('$') && code.endsWith('$')) {
        isBlock = false;
        code = code.slice(1, -1);
      }

      const cleanMathCode = code.split(dollarToken).join('\\$').trim();
      const renderedHtml = this._renderMathCode(cleanMathCode, isBlock);
      return isBlock ? `\n${makeToken('BLOCK', renderedHtml)}\n` : makeToken('INLINE', renderedHtml);
    });

    // 6. Xử lý Plain text: Escape HTML an toàn (chỉ giữ token khớp đúng nonce trong tokenMap)
    const tokenRegex = new RegExp(`(@@@MS_${nonce}_(?:BLOCK|INLINE)_\\d+@@@)`, 'g');
    const segments = str.split(tokenRegex);
    const escapedSegments = segments.map(seg => {
      if (tokenMap.has(seg)) {
        return seg;
      }
      return this._escapeHtml(seg).replace(/\*\*([^\*]+)\*\*/g, '<strong>$1</strong>');
    });
    let processed = escapedSegments.join('');

    // 7. Xử lý xuống dòng: Chuẩn hóa khoảng trống quanh các khối block rồi chuyển \r?\n thành <br>
    const blockWrapRe = new RegExp(`(?:\\r?\\n)*(@@@MS_${nonce}_BLOCK_\\d+@@@)(?:\\r?\\n)*`, 'g');
    processed = processed.replace(blockWrapRe, '\n$1\n');

    processed = processed.replace(/\r?\n/g, '<br>');

    // Loại bỏ các thẻ <br> thừa nằm liền kề trước hoặc sau các block vì block đã tự ngắt dòng
    const brBeforeBlockRe = new RegExp(`(?:<br\\s*\\/?>)+(@@@MS_${nonce}_BLOCK_\\d+@@@)`, 'gi');
    const brAfterBlockRe = new RegExp(`(@@@MS_${nonce}_BLOCK_\\d+@@@)(?:<br\\s*\\/?>)+`, 'gi');
    processed = processed.replace(brBeforeBlockRe, '$1');
    processed = processed.replace(brAfterBlockRe, '$1');

    // 8. Restore all protected tokens in reverse order using callback replacement
    const entries = Array.from(tokenMap.entries());
    for (let i = entries.length - 1; i >= 0; i--) {
      const [token, html] = entries[i];
      processed = processed.replace(token, () => html);
    }

    // 9. Restore escaped dollars
    processed = processed.split(dollarToken).join('$');

    return processed;
  },

  // --- ROBUST MIXED LATEX & TEXT PARSER & RENDERER ---
  renderLatexText(text) {
    if (text === null || text === undefined) return '';
    let str = this.stripCitationArtifacts(String(text));
    if (!str.trim()) return '';

    // Nếu văn bản có chứa code block, inline code hoặc bảng markdown thì ưu tiên xử lý qua formatRichText
    if (str.includes('```') || str.includes('`') || (str.includes('|') && /\|[ \t]*:?-{2,}:?[ \t]*\|/.test(str))) {
      return this.formatRichText(text);
    }

    // High-level full-string LRU cache (max 1500 entries)
    const rawCacheKey = str;
    if (typeof globalThis !== 'undefined') {
      if (!globalThis._msFullLatexCache) globalThis._msFullLatexCache = new Map();
      if (globalThis._msFullLatexCache.has(rawCacheKey)) {
        return globalThis._msFullLatexCache.get(rawCacheKey);
      }
    }

    // Bảo vệ ký hiệu đô-la tiền tệ đã escape \$ bằng per-call nonce
    const nonce = this._makeRichTextNonce();
    const dollarToken = `@@@MS_${nonce}_DOLLAR@@@`;
    str = str.replace(/(?<!\\)\\\$/g, dollarToken);

    // Fast-path non-math bypass
    if (str.indexOf('$') === -1 && str.indexOf('\\(') === -1 && str.indexOf('\\[') === -1) {
      if (str.indexOf('**') !== -1) {
        return this._escapeHtml(str).replace(/\*\*([^\*]+)\*\*/g, '<strong>$1</strong>').split(dollarToken).join('$');
      }
      return this._escapeHtml(str).split(dollarToken).join('$');
    }

    // Khôi phục các ký tự LaTeX bị JSON.parse nuốt biến thành ký tự điều khiển (Prompt 1i Mục 1.3)
    str = str.replace(/\x09heta/g, '\\theta')
             .replace(/\x0crac/g, '\\frac')
             .replace(/\x08eta/g, '\\beta')
             .replace(/\x0dho/g, '\\rho');

    // Regex distinguishes Block Math $$...$$ and \[...\], and Inline Math $...$ and \(...\)
    const mathRegex = /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^$\n]+?\$)/g;

    const parts = [];
    let lastIdx = 0;
    let match;

    while ((match = mathRegex.exec(str)) !== null) {
      if (match.index > lastIdx) {
        parts.push({ type: 'text', content: str.slice(lastIdx, match.index) });
      }
      parts.push({ type: 'math', raw: match[0] });
      lastIdx = mathRegex.lastIndex;
    }
    if (lastIdx < str.length) {
      parts.push({ type: 'text', content: str.slice(lastIdx) });
    }

    const cleanMath = (raw) => {
      let isBlock = false;
      let code = raw;
      if (code.startsWith('$$') && code.endsWith('$$')) {
        isBlock = true;
        code = code.slice(2, -2);
      } else if (code.startsWith('\\[') && code.endsWith('\\]')) {
        isBlock = true;
        code = code.slice(2, -2);
      } else if (code.startsWith('\\(') && code.endsWith('\\)')) {
        isBlock = false;
        code = code.slice(2, -2);
      } else if (code.startsWith('$') && code.endsWith('$')) {
        isBlock = false;
        code = code.slice(1, -1);
      }

      // Khôi phục ký tự LaTeX & tự động nâng \frac thành \dfrac để phân số to rõ
      code = code.replace(/\x09heta/g, '\\theta')
                 .replace(/\x0crac/g, '\\frac')
                 .replace(/\x08eta/g, '\\beta')
                 .replace(/\x0dho/g, '\\rho')
                 .replace(/\\frac\{/g, '\\dfrac{');

      // Khôi phục placeholder escaped dollar nếu có trong math
      code = code.split(dollarToken).join('\\$');

      // Step 3 Requirement: Auto-escape unescaped % into \% inside math formulas
      code = code.replace(/(^|[^\\])%/g, '$1\\%');

      return { code: code.trim(), isBlock };
    };

    const renderedParts = parts.map(p => {
      if (p.type === 'text') {
        return this._escapeHtml(p.content).replace(/\*\*([^\*]+)\*\*/g, '<strong>$1</strong>').split(dollarToken).join('$');
      } else {
        const { code, isBlock } = cleanMath(p.raw);
        return this._renderMathCode(code, isBlock);
      }
    }).join('');

    const finalHtml = renderedParts.split(dollarToken).join('$');

    if (typeof globalThis !== 'undefined' && globalThis._msFullLatexCache) {
      if (globalThis._msFullLatexCache.size >= 1500) {
        const firstKey = globalThis._msFullLatexCache.keys().next().value;
        globalThis._msFullLatexCache.delete(firstKey);
      }
      globalThis._msFullLatexCache.set(rawCacheKey, finalHtml);
    }
    return finalHtml;
  },

  // --- KATEX MATH RENDERING ---
  renderMath(container) {
    if (typeof renderMathInElement === 'function' && container) {
      try {
        renderMathInElement(container, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false }
          ],
          ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code"],
          throwOnError: false,
          maxSize: 50,
          maxExpand: 100,
          trust: false
        });
      } catch (err) {
        console.warn('KaTeX rendering error:', err);
      }
    }
  },

  // --- BACKGROUND MANAGER & BLOB STORAGE (Stream 1) ---
  _currentBgBlobUrl: null,

  // Helper: Resize and compress image on canvas before storing as Blob in IndexedDB (max 1920px, WebP with JPEG fallback)
  async _compressImageToBlob(file, maxDim = 1920, quality = 0.80) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);

      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        try {
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w > h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Không thể khởi tạo Canvas 2D context.');

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);

          // WebP export first, fallback to JPEG
          if (canvas.toBlob) {
            canvas.toBlob((blob) => {
              if (blob && blob.size > 0) {
                resolve(blob);
              } else {
                // Fallback to JPEG
                canvas.toBlob((jpegBlob) => {
                  if (jpegBlob && jpegBlob.size > 0) {
                    resolve(jpegBlob);
                  } else {
                    reject(new Error('Không thể tạo file ảnh Blob nén.'));
                  }
                }, 'image/jpeg', 0.82);
              }
            }, 'image/webp', quality);
          } else {
            // Older browser fallback: dataURL -> Blob
            const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
            fetch(dataUrl).then(res => res.blob()).then(resolve).catch(reject);
          }
        } catch (canvasErr) {
          reject(canvasErr);
        }
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Không thể đọc file ảnh qua đối tượng Image.'));
      };

      img.src = objectUrl;
    });
  },

  // --- WEBP IMAGE COMPRESSION & LIGHTBOX ENGINE (Prompt 2c) ---
  /**
   * Nén ảnh sang WebP data-URL (~25-60KB) với tỷ lệ giữ nguyên (width <= maxWidth)
   * Tối đa 880px cho câu hỏi, 640px cho đáp án
   * @param {File|Blob|string} fileOrBlob
   * @param {number} maxWidth
   * @param {number} quality
   * @returns {Promise<string>} data:image/webp;base64,...
   */
  async compressImageToWebP(fileOrBlob, maxWidth = 880, quality = 0.78) {
    if (!fileOrBlob) return null;

    if (typeof document === 'undefined') {
      return null;
    }

    return new Promise((resolve, reject) => {
      const renderToCanvas = (sourceObj, origWidth, origHeight, cleanupFn) => {
        try {
          let w = origWidth;
          let h = origHeight;
          if (w > maxWidth) {
            h = Math.round((h * maxWidth) / w);
            w = maxWidth;
          }

          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            if (cleanupFn) cleanupFn();
            return reject(new Error('Canvas 2D context không khả dụng'));
          }

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(sourceObj, 0, 0, w, h);

          let dataUrl = canvas.toDataURL('image/webp', quality);
          if (!dataUrl || !dataUrl.startsWith('data:image/webp')) {
            dataUrl = canvas.toDataURL('image/jpeg', quality);
          }
          if (cleanupFn) cleanupFn();
          resolve(dataUrl);
        } catch (err) {
          if (cleanupFn) cleanupFn();
          reject(err);
        }
      };

      if (typeof fileOrBlob === 'string') {
        const img = new Image();
        img.onload = () => renderToCanvas(img, img.naturalWidth || img.width, img.naturalHeight || img.height, null);
        img.onerror = () => reject(new Error('Không thể tải ảnh từ URL string'));
        img.src = fileOrBlob;
        return;
      }

      if (typeof createImageBitmap === 'function') {
        createImageBitmap(fileOrBlob).then(bitmap => {
          renderToCanvas(bitmap, bitmap.width, bitmap.height, () => {
            if (typeof bitmap.close === 'function') bitmap.close();
          });
        }).catch(() => {
          const objectUrl = URL.createObjectURL(fileOrBlob);
          const img = new Image();
          img.onload = () => renderToCanvas(img, img.naturalWidth || img.width, img.naturalHeight || img.height, () => URL.revokeObjectURL(objectUrl));
          img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Không thể tải ảnh qua Image fallback'));
          };
          img.src = objectUrl;
        });
      } else {
        const objectUrl = URL.createObjectURL(fileOrBlob);
        const img = new Image();
        img.onload = () => renderToCanvas(img, img.naturalWidth || img.width, img.naturalHeight || img.height, () => URL.revokeObjectURL(objectUrl));
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Không thể tải ảnh'));
        };
        img.src = objectUrl;
      }
    });
  },

  /**
   * Helper render HTML ảnh câu hỏi hoặc phương án lựa chọn (Lazy-load & Async)
   * @param {string} src
   * @param {string} alt
   * @param {boolean} compact
   * @returns {string} HTML string
   */
  renderCardImageHtml(src, alt = 'Hình minh họa', compact = false) {
    if (!src || typeof src !== 'string' || !src.trim()) return '';
    const cleanSrc = typeof this.sanitizeImageUrl === 'function'
      ? this.sanitizeImageUrl(src, { allowBlob: true })
      : (typeof sanitizeImageUrl === 'function' ? sanitizeImageUrl(src, { allowBlob: true }) : '');
    if (!cleanSrc) return '';
    const cleanAlt = this._escapeHtml(alt || 'Hình minh họa');
    const compactClass = compact ? ' card-media-compact' : '';
    return `<div class="card-media-wrap${compactClass}"><img src="${this._escapeHtml(cleanSrc)}" alt="${cleanAlt}" role="button" tabindex="0" aria-label="Phóng to ảnh" loading="lazy" decoding="async" onclick="event.stopPropagation(); App.openImageLightbox(this.src)" title="Bấm để phóng to"></div>`;
  },

  openImageLightbox(src) {
    const gallery = Array.isArray(arguments[1])
      ? arguments[1].map((s) => this.sanitizeImageUrl(s, { allowBlob: true })).filter(Boolean)
      : [];
    const requestedIdx = typeof arguments[2] === 'number' ? arguments[2] : -1;
    const cleanSrc = this.sanitizeImageUrl(src, { allowBlob: true });
    const images = gallery.length > 0 ? gallery : (cleanSrc ? [cleanSrc] : []);
    if (images.length === 0) return;
    if (typeof window !== 'undefined' && images.length === 1 && images[0] === window.location.href) return;

    let idx = requestedIdx;
    if (idx < 0 || idx >= images.length) {
      idx = cleanSrc ? images.indexOf(cleanSrc) : 0;
      if (idx < 0) idx = 0;
    }

    this._lightboxState = { images, index: idx };
    const modal = document.getElementById('modal-lightbox');
    if (modal) {
      this._updateLightboxView();
      this._showModal(modal);
    }
  },

  closeImageLightbox(e) {
    if (e && e.target && typeof e.target.closest === 'function' && e.target.closest('.lightbox-content') && !e.target.closest('.lightbox-close')) {
      return;
    }
    this._lightboxState = { images: [], index: 0 };
    const prevBtn = document.getElementById('lightbox-prev');
    const nextBtn = document.getElementById('lightbox-next');
    const counterEl = document.getElementById('lightbox-counter');
    if (prevBtn) prevBtn.style.display = 'none';
    if (nextBtn) nextBtn.style.display = 'none';
    if (counterEl) counterEl.style.display = 'none';
    const modal = document.getElementById('modal-lightbox');
    if (modal) {
      this._closeModal(modal);
      const img = document.getElementById('lightbox-image');
      if (img) img.removeAttribute('src');
    }
  },

  _lightboxState: { images: [], index: 0 },

  _updateLightboxView() {
    const state = this._lightboxState || { images: [], index: 0 };
    const images = Array.isArray(state.images) ? state.images : [];
    const total = images.length;
    if (total === 0) return;
    const idx = ((state.index % total) + total) % total;
    state.index = idx;

    const img = document.getElementById('lightbox-image');
    const safeLightboxSrc = this.sanitizeImageUrl(images[idx], { allowBlob: true });
    if (!safeLightboxSrc) return;
    if (img) {
      img.src = safeLightboxSrc;
      img.alt = total > 1 ? `Ảnh phóng to (${idx + 1}/${total})` : 'Ảnh phóng to';
    }
    const showNav = total >= 2;
    const prevBtn = document.getElementById('lightbox-prev');
    const nextBtn = document.getElementById('lightbox-next');
    const counterEl = document.getElementById('lightbox-counter');
    if (prevBtn) prevBtn.style.display = showNav ? 'flex' : 'none';
    if (nextBtn) nextBtn.style.display = showNav ? 'flex' : 'none';
    if (counterEl) {
      counterEl.style.display = showNav ? 'inline-flex' : 'none';
      if (showNav) counterEl.textContent = `${idx + 1} / ${total}`;
    }
  },

  navigateLightbox(delta) {
    const state = this._lightboxState;
    if (!state || !Array.isArray(state.images) || state.images.length < 2) return;
    const len = state.images.length;
    state.index = (state.index + delta + len) % len;
    this._updateLightboxView();
  },

  openImageLightboxFromEl(imgEl) {
    if (!imgEl) return;
    const container = typeof imgEl.closest === 'function'
      ? imgEl.closest('.card-media-gallery, .card-image-preview-list')
      : null;
    if (container && typeof container.querySelectorAll === 'function') {
      const imgs = Array.from(container.querySelectorAll('img'));
      const gallery = imgs
        .map((el) => (typeof el.getAttribute === 'function' ? el.getAttribute('data-src') || el.getAttribute('src') : '') || el.src || '')
        .map((s) => String(s).trim())
        .filter(Boolean);
      const idx = imgs.indexOf(imgEl);
      if (gallery.length > 0) {
        this.openImageLightbox(gallery[idx >= 0 ? idx : 0], gallery, idx >= 0 ? idx : 0);
        return;
      }
    }
    const src = (typeof imgEl.getAttribute === 'function' ? imgEl.getAttribute('src') : '') || imgEl.src || '';
    if (src) this.openImageLightbox(src);
  },

  renderCardImagesHtml(cardOrImages, alt = 'Hình minh họa', compact = false) {
    const images = Array.isArray(cardOrImages)
      ? cardOrImages.map((s) => this.sanitizeImageUrl(s, { allowBlob: true })).filter(Boolean)
      : this.getCardImages(cardOrImages, { allowBlob: true });
    if (images.length === 0) return '';
    if (images.length === 1) {
      return this.renderCardImageHtml(images[0], alt, compact);
    }
    const compactClass = compact ? ' card-media-compact' : '';
    const baseAlt = this._escapeHtml(alt || 'Hình minh họa');
    const itemsHtml = images.map((src, idx) => {
      const safeSrc = this._escapeHtml(src);
      const num = idx + 1;
      return `<div class="card-media-wrap card-media-gallery-item${compactClass}"><img src="${safeSrc}" alt="${baseAlt} ${num}" role="button" tabindex="0" aria-label="Phóng to ảnh ${num} / ${images.length}" loading="lazy" decoding="async" onclick="event.stopPropagation(); App.openImageLightboxFromEl(this)" title="Bấm để phóng to (${num}/${images.length})"><span class="card-media-index-badge" aria-hidden="true">${num}/${images.length}</span></div>`;
    }).join('');
    return `<div class="card-media-gallery${compactClass}" data-image-count="${images.length}">${itemsHtml}</div>`;
  },

  _editCardImages: { question: [], a: null, b: null, c: null, d: null },

  _ensureEditCardImagesState() {
    if (!this._editCardImages || typeof this._editCardImages !== 'object') {
      this._editCardImages = { question: [], a: null, b: null, c: null, d: null };
    }
    if (!Array.isArray(this._editCardImages.question)) {
      const single = this.sanitizeImageUrl(this._editCardImages.question, { allowBlob: true });
      this._editCardImages.question = single ? [single] : [];
    }
    return this._editCardImages;
  },

  setEditCardQuestionImages(images) {
    const state = this._ensureEditCardImagesState();
    const list = Array.isArray(images)
      ? images
      : (typeof images === 'string' && images.trim() ? [images] : []);
    state.question = list
      .map((src) => this.sanitizeImageUrl(src, { allowBlob: true }))
      .filter(Boolean);
    this.renderEditCardQuestionImages();
    return state.question;
  },

  addEditCardQuestionImage(dataUrl) {
    const state = this._ensureEditCardImagesState();
    const additions = Array.isArray(dataUrl) ? dataUrl : [dataUrl];
    for (let i = 0; i < additions.length; i++) {
      const clean = this.sanitizeImageUrl(additions[i], { allowBlob: true });
      if (clean) state.question.push(clean);
    }
    this.renderEditCardQuestionImages();
    return state.question;
  },

  removeEditCardQuestionImage(index) {
    const state = this._ensureEditCardImagesState();
    if (index >= 0 && index < state.question.length) {
      state.question.splice(index, 1);
    }
    this.renderEditCardQuestionImages();
    return state.question;
  },

  clearEditCardQuestionImages() {
    const state = this._ensureEditCardImagesState();
    state.question = [];
    this.renderEditCardQuestionImages();
    return state.question;
  },

  renderEditCardQuestionImages() {
    const state = this._ensureEditCardImagesState();
    const images = state.question
      .map((src) => this.sanitizeImageUrl(src, { allowBlob: true }))
      .filter(Boolean);
    state.question = images;
    if (typeof document === 'undefined') return;
    const previewList = document.getElementById('edit-card-img-preview-question');
    const promptSlot = document.getElementById('edit-card-img-prompt-question');
    const clearAllBtn = document.getElementById('btn-clear-all-question-images');

    if (previewList) {
      if (images.length > 0) {
        previewList.innerHTML = images.map((src, idx) => `
          <div class="card-image-preview-item" data-img-index="${idx}">
            <img src="${this._escapeHtml(src)}" alt="Ảnh câu hỏi ${idx + 1}" class="card-image-preview-thumb" role="button" tabindex="0" aria-label="Phóng to ảnh ${idx + 1}" onclick="App.openImageLightboxFromEl(this)" title="Bấm để phóng to (${idx + 1}/${images.length})">
            <span class="card-image-preview-idx" aria-hidden="true">${idx + 1}</span>
            <button type="button" class="btn-remove-card-image-item" onclick="event.stopPropagation(); App.removeEditCardQuestionImage(${idx})" title="Xóa ảnh ${idx + 1}" aria-label="Xóa ảnh ${idx + 1}">×</button>
          </div>
        `).join('');
        previewList.style.display = 'flex';
      } else {
        previewList.innerHTML = '';
        previewList.style.display = 'none';
      }
    }
    if (promptSlot) {
      promptSlot.style.display = 'flex';
    }
    if (clearAllBtn) {
      clearAllBtn.style.display = images.length >= 2 ? 'inline-flex' : 'none';
    }
  },

  setEditCardImage(key, dataUrl) {
    if (key === 'question') {
      return this.setEditCardQuestionImages(dataUrl);
    }
    const state = this._ensureEditCardImagesState();
    const safeUrl = dataUrl ? this.sanitizeImageUrl(dataUrl, { allowBlob: true }) : '';
    state[key] = safeUrl || null;

    if (typeof document === 'undefined') return;
    const previewSlot = document.getElementById(`edit-card-img-preview-${key}`);
    const promptSlot = document.getElementById(`edit-card-img-prompt-${key}`);
    if (previewSlot && promptSlot) {
      if (safeUrl) {
        const thumb = previewSlot.querySelector('.card-image-preview-thumb');
        if (thumb) thumb.src = safeUrl;
        previewSlot.style.display = 'flex';
        promptSlot.style.display = 'none';
      } else {
        const thumb = previewSlot.querySelector('.card-image-preview-thumb');
        if (thumb) thumb.removeAttribute('src');
        previewSlot.style.display = 'none';
        promptSlot.style.display = 'flex';
      }
    }
  },

  async onCardImageFileSelect(event, key) {
    const files = Array.from(event?.target?.files || []).filter(Boolean);
    if (files.length === 0) return;
    try {
      if (key === 'question') {
        let added = 0;
        for (const file of files) {
          const dataUrl = await this.compressImageToWebP(file, 880, 0.78);
          if (dataUrl) {
            this.addEditCardQuestionImage(dataUrl);
            added++;
          }
        }
        if (added > 0) {
          const total = this._editCardImages?.question?.length || added;
          this.showToast(`Đã thêm ${added} ảnh cho câu hỏi (hiện có ${total} ảnh)!`, 'success');
        }
      } else {
        const dataUrl = await this.compressImageToWebP(files[0], 640, 0.78);
        this.setEditCardImage(key, dataUrl);
        this.showToast(`Đã thêm ảnh cho đáp án ${key.toUpperCase()}!`, 'success');
      }
    } catch (err) {
      console.error('Lỗi khi nén ảnh:', err);
      this.showToast('Không thể xử lý file ảnh đã chọn.', 'error');
    } finally {
      if (event?.target) event.target.value = '';
    }
  },

  initCardEditImagePaste() {
    const keys = ['question', 'a', 'b', 'c', 'd'];
    keys.forEach(k => {
      const inputEl = k === 'question' ? document.getElementById('edit-card-question') : document.getElementById(`edit-card-opt-${k}`);
      const zoneEl = document.getElementById(`edit-card-img-zone-${k}`);

      const handlePaste = async (e) => {
        const items = e.clipboardData?.items;
        if (!items) return;
        const imageFiles = [];
        for (let i = 0; i < items.length; i++) {
          if (items[i].type && items[i].type.startsWith('image/')) {
            const file = items[i].getAsFile();
            if (file) imageFiles.push(file);
          }
        }
        if (imageFiles.length === 0) return;
        e.preventDefault();
        try {
          if (k === 'question') {
            let added = 0;
            for (const file of imageFiles) {
              const dataUrl = await this.compressImageToWebP(file, 880, 0.78);
              if (dataUrl) {
                this.addEditCardQuestionImage(dataUrl);
                added++;
              }
            }
            if (added > 0) {
              const total = this._editCardImages?.question?.length || added;
              this.showToast(`Đã dán ${added} ảnh cho câu hỏi (hiện có ${total} ảnh)!`, 'success');
            }
          } else {
            const dataUrl = await this.compressImageToWebP(imageFiles[0], 640, 0.78);
            this.setEditCardImage(k, dataUrl);
            this.showToast(`Đã dán ảnh cho đáp án ${k.toUpperCase()}!`, 'success');
          }
        } catch (err) {
          console.error('Lỗi dán ảnh:', err);
          this.showToast('Không thể dán ảnh từ clipboard.', 'error');
        }
      };

      if (inputEl) {
        inputEl.addEventListener('paste', handlePaste);
      }
      if (zoneEl) {
        zoneEl.addEventListener('paste', handlePaste);
        zoneEl.addEventListener('dragover', (e) => {
          e.preventDefault();
          zoneEl.classList.add('drag-over');
        });
        zoneEl.addEventListener('dragleave', () => {
          zoneEl.classList.remove('drag-over');
        });
        zoneEl.addEventListener('drop', async (e) => {
          e.preventDefault();
          zoneEl.classList.remove('drag-over');
          const files = Array.from(e.dataTransfer?.files || []).filter(f => f && f.type && f.type.startsWith('image/'));
          if (files.length === 0) return;
          try {
            if (k === 'question') {
              let added = 0;
              for (const file of files) {
                const dataUrl = await this.compressImageToWebP(file, 880, 0.78);
                if (dataUrl) {
                  this.addEditCardQuestionImage(dataUrl);
                  added++;
                }
              }
              if (added > 0) {
                const total = this._editCardImages?.question?.length || added;
                this.showToast(`Đã thêm ${added} ảnh cho câu hỏi (hiện có ${total} ảnh)!`, 'success');
              }
            } else {
              const dataUrl = await this.compressImageToWebP(files[0], 640, 0.78);
              this.setEditCardImage(k, dataUrl);
              this.showToast(`Đã thêm ảnh cho đáp án ${k.toUpperCase()}!`, 'success');
            }
          } catch (err) {
            console.error('Lỗi thả ảnh:', err);
            this.showToast('Không thể xử lý file ảnh thả vào.', 'error');
          }
        });
      }
    });
  },

  async setBackground(src, skipSave) {
    const seq = (this._bgReqSeq = (this._bgReqSeq || 0) + 1);
    try {
      if (typeof src === 'string' && src.startsWith('./backgrounds/') && /\.(jpg|jpeg|png)$/i.test(src)) {
        src = src.replace(/\.(jpg|jpeg|png)$/i, '.webp');
      }
      const layer = document.getElementById('bg-layer');

      if (!src || src === 'none') {
        if (this._currentBgBlobUrl && this._currentBgBlobUrl !== src) {
          URL.revokeObjectURL(this._currentBgBlobUrl);
          this._currentBgBlobUrl = null;
        }
        if (layer) {
          layer.style.backgroundImage = '';
          layer.classList.remove('active');
        }
        document.body.classList.remove('has-custom-bg');
        document.body.style.backgroundImage = '';

        if (!skipSave) {
          await db.setMeta('backgroundSrc', 'none');
          await db.setMeta('customBackgroundBlob', null);
          if (seq !== this._bgReqSeq) return;
        }
      } else if (src instanceof Blob) {
        if (this._currentBgBlobUrl) {
          URL.revokeObjectURL(this._currentBgBlobUrl);
          this._currentBgBlobUrl = null;
        }
        // Blob instance (uploaded custom wallpaper)
        this._currentBgBlobUrl = URL.createObjectURL(src);
        const urlVal = `url("${this._currentBgBlobUrl}")`;
        if (layer) {
          layer.style.backgroundImage = urlVal;
          layer.classList.add('active');
        }
        document.body.classList.add('has-custom-bg');

        if (!skipSave) {
          await db.setMeta('customBackgroundBlob', src);
          await db.setMeta('backgroundSrc', 'custom_blob');
          if (seq !== this._bgReqSeq) return;
        }
      } else {
        // Preset or URL string
        if (src === 'custom_blob') {
          const blob = await db.getMeta('customBackgroundBlob', null);
          if (seq !== this._bgReqSeq) return;
          if (blob instanceof Blob) {
            return this.setBackground(blob, true);
          } else {
            return this.setBackground('none', false);
          }
        }

        const cleanBgSrc = this.sanitizeImageUrl(src, { allowBlob: true });
        if (!cleanBgSrc) {
          return this.setBackground('none', skipSave);
        }

        // Pre-decode image before applying to prevent UI jank
        try {
          if (typeof Image !== 'undefined') {
            const preloader = new Image();
            preloader.src = cleanBgSrc;
            if (preloader.decode) {
              await preloader.decode();
            }
          }
        } catch (decodeErr) {
          // Continue if decode API unsupported or non-blocking error
        }
        if (seq !== this._bgReqSeq) return;

        if (this._currentBgBlobUrl && this._currentBgBlobUrl !== cleanBgSrc) {
          URL.revokeObjectURL(this._currentBgBlobUrl);
          this._currentBgBlobUrl = null;
        }

        const safeSrc = cleanBgSrc.replace(/[\r\n\f\0]/g, '').replace(/([\\"'()])/g, '\\$1');
        const urlVal = `url("${safeSrc}")`;
        if (layer) {
          layer.style.backgroundImage = urlVal;
          layer.classList.add('active');
        }
        document.body.classList.add('has-custom-bg');

        if (!skipSave) {
          await db.setMeta('backgroundSrc', cleanBgSrc);
          await db.setMeta('customBackgroundBlob', null);
          if (seq !== this._bgReqSeq) return;
        }
      }

      if (seq !== this._bgReqSeq) return;
      // Update picker thumb states
      document.querySelectorAll('.bg-thumb').forEach(thumb => {
        const thumbBg = thumb.dataset.bg;
        if (src instanceof Blob || src === 'custom_blob') {
          thumb.classList.remove('active');
        } else {
          thumb.classList.toggle('active', thumbBg === (src || 'none'));
        }
      });
    } catch (err) {
      console.error('[Background] Lỗi cài đặt hình nền:', err);
      throw err;
    }
  },

  async handleBgUpload(event) {
    let instantPreviewUrl = null;
    try {
      const file = event.target.files?.[0];
      if (!file) return;

      if (!file.type || !file.type.startsWith('image/')) {
        this.showToast('Vui lòng chọn file ảnh hợp lệ (jpg, png, webp...)', 'warning');
        return;
      }
      if (file.size > 25 * 1024 * 1024) {
        this.showToast('Ảnh quá lớn (tối đa 25MB)', 'warning');
        return;
      }

      this.showToast('Đang tối ưu hóa hình nền...', 'info');

      // 1. Instant preview using temporary ObjectURL
      instantPreviewUrl = URL.createObjectURL(file);
      const layer = document.getElementById('bg-layer');
      if (layer) {
        layer.style.backgroundImage = `url("${instantPreviewUrl}")`;
        layer.classList.add('active');
      }
      document.body.classList.add('has-custom-bg');

      // 2. Compress image via canvas to Blob (max 1920px, WebP with JPEG fallback)
      const compressedBlob = await this._compressImageToBlob(file, 1920, 0.80);

      // Clean up temporary preview before permanent Blob URL is created
      URL.revokeObjectURL(instantPreviewUrl);
      instantPreviewUrl = null;

      // 3. Save compressed Blob to DB and apply permanently
      await this.setBackground(compressedBlob, false);
      this.showToast('Đã lưu hình nền tùy chọn thành công!', 'success');

      // Reset file input so user can re-upload same file if desired
      event.target.value = '';
    } catch (err) {
      console.error('Lỗi tải ảnh nền:', err);
      this.showToast('Không thể lưu hình nền: ' + (err.message || 'Lỗi không xác định'), 'danger');
    } finally {
      if (instantPreviewUrl) {
        URL.revokeObjectURL(instantPreviewUrl);
        instantPreviewUrl = null;
      }
    }
  },

  // --- 4-THEME SYSTEM (violet-rose, monochrome, white-orange, ascii) ---
  async setTheme(themeId, options = { syncDefaultBg: true }) {
    const seq = (this._themeReqSeq = (this._themeReqSeq || 0) + 1);
    const validThemes = ['violet-rose', 'monochrome', 'white-orange', 'ascii'];
    const theme = validThemes.includes(themeId) ? themeId : 'violet-rose';

    // Bug 6 & Phase 1s: Disable heavy transitions during theme switch for 0ms instant transition & 60FPS lock
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.classList.add('theme-switching');
      document.documentElement.classList.add('theme-switching-lock');
      clearTimeout(this._themeLockTimer);
      this._themeLockTimer = setTimeout(() => {
        if (typeof document !== 'undefined' && document.documentElement) {
          document.documentElement.classList.remove('theme-switching-lock');
        }
      }, 360);
    }

    document.documentElement.setAttribute('data-theme', theme);
    document.body.dataset.theme = theme;
    const colorModeMap = {
      'violet-rose': 'purple-pink',
      'purple-pink': 'purple-pink',
      'monochrome': 'bw-dark',
      'bw-dark': 'bw-dark',
      'white-orange': 'white-orange',
      'ascii': 'ascii'
    };
    const colorMode = colorModeMap[theme] || theme;
    document.documentElement.setAttribute('data-color-mode', colorMode);
    document.body.dataset.colorMode = colorMode;

    if (typeof window !== 'undefined' && window.AsciiBg) {
      if (theme === 'ascii') {
        window.AsciiBg.start();
      } else {
        window.AsciiBg.stop();
      }
    }

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (typeof document !== 'undefined' && document.documentElement) {
            document.documentElement.classList.remove('theme-switching');
          }
        });
      });
    }

    try {
      localStorage.setItem('mindsparks_theme', theme);
    } catch (e) {}

    try {
      await db.setMeta('appTheme', theme);
    } catch (e) {}
    if (seq !== this._themeReqSeq) return;

    // Auto-sync default background for theme if requested (skip ascii to preserve user wallpaper)
    if (options && options.syncDefaultBg && theme !== 'ascii') {
      if (theme === 'monochrome') {
        await this.setBackground('./backgrounds/bg-noir-mono.webp');
      } else if (theme === 'white-orange') {
        await this.setBackground('./backgrounds/bg-white-orange.webp');
      } else {
        await this.setBackground('./backgrounds/bg-2.webp');
      }
      if (seq !== this._themeReqSeq) return;
    }

    // Update active state on all theme selector elements
    const themeBtns = document.querySelectorAll('[data-theme-choice]');
    themeBtns.forEach(btn => {
      const isActive = btn.getAttribute('data-theme-choice') === theme;
      btn.classList.toggle('active', isActive);
      if (isActive) {
        btn.classList.add('is-morphing');
        setTimeout(() => btn.classList.remove('is-morphing'), 340);
      }
    });

    // Sync Interactive Resonance Energy Wave Chamber (Phase 1n & 1o)
    this.syncThemeEnergyChamber(theme, options);
    this.syncAsciiSceneUI();

    // Re-render hero quote to apply responsive styles & weights
    this.updateHeroQuote();
  },

  // --- ASCII MULTI-SCENE SWITCHER CONTROLS ---
  setAsciiScenePreset(preset) {
    if (typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.selectPreset === 'function') {
      window.AsciiBg.selectPreset(preset);
    }
    const isAsciiTheme = typeof document !== 'undefined' && document.documentElement && document.documentElement.getAttribute('data-theme') === 'ascii';
    if (!isAsciiTheme && typeof this.setTheme === 'function') {
      if (typeof this.triggerThemeWaveTransition === 'function') {
        this.triggerThemeWaveTransition('ascii');
      }
      const themeRes = this.setTheme('ascii', { syncDefaultBg: false });
      this.syncAsciiSceneUI();
      if (themeRes && typeof themeRes.then === 'function') {
        return themeRes.then(() => {
          if (typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.selectPreset === 'function') {
            window.AsciiBg.selectPreset(preset);
          }
          this.syncAsciiSceneUI();
        });
      }
      return;
    } else if (isAsciiTheme && typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.start === 'function' && !window.AsciiBg._running) {
      window.AsciiBg.start();
    }
    this.syncAsciiSceneUI();
  },

  toggleAsciiSettingsBar() {
    const bar = document.getElementById('ascii-scene-settings-bar');
    if (!bar) return;
    if (bar.classList.contains('is-ascii-active')) return;
    const expanded = bar.classList.toggle('is-expanded');
    const toggleBtn = document.getElementById('ascii-scene-bar-toggle');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    }
    const statusEl = document.getElementById('ascii-scene-bar-status');
    if (statusEl) {
      statusEl.textContent = expanded ? 'Thu gọn ▴' : 'Chọn nhanh ▾';
    }
  },

  cycleAsciiScene() {
    if (typeof window !== 'undefined' && window.AsciiBg && typeof window.AsciiBg.getState === 'function') {
      const state = window.AsciiBg.getState();
      let nextPreset = 'slideshow';
      if (state.mode === 'slideshow') {
        nextPreset = 'tree';
      } else if (state.mode === 'single' && state.scene === 'tree') {
        nextPreset = 'gargantua';
      } else if (state.mode === 'single' && state.scene === 'gargantua') {
        nextPreset = 'cat';
      } else {
        nextPreset = 'slideshow';
      }
      this.setAsciiScenePreset(nextPreset);
    }
  },

  toggleAsciiScenePopover(event) {
    if (event) {
      if (typeof event.stopPropagation === 'function') event.stopPropagation();
      if (typeof event.preventDefault === 'function') event.preventDefault();
    }
    const popover = document.getElementById('ascii-scene-popover');
    if (!popover) return;
    const isShowing = popover.style.display !== 'none';
    if (isShowing) {
      this.closeAsciiScenePopover();
    } else {
      this.openAsciiScenePopover();
    }
  },

  openAsciiScenePopover() {
    const popover = document.getElementById('ascii-scene-popover');
    const btn = document.getElementById('ascii-scene-cycle-btn');
    if (!popover) return;
    popover.style.display = 'block';
    if (btn) {
      btn.classList.add('active');
      btn.setAttribute('aria-expanded', 'true');
    }
  },

  closeAsciiScenePopover() {
    const popover = document.getElementById('ascii-scene-popover');
    const btn = document.getElementById('ascii-scene-cycle-btn');
    if (!popover) return;
    popover.style.display = 'none';
    if (btn) {
      btn.classList.remove('active');
      btn.setAttribute('aria-expanded', 'false');
    }
  },

  selectAsciiSceneFromPopover(preset, event) {
    if (event) {
      if (typeof event.stopPropagation === 'function') event.stopPropagation();
      if (typeof event.preventDefault === 'function') event.preventDefault();
    }
    this.setAsciiScenePreset(preset);
    this.closeAsciiScenePopover();
  },

  syncAsciiSceneUI() {
    if (typeof document === 'undefined') return;
    const isAsciiActive = document.documentElement && document.documentElement.getAttribute('data-theme') === 'ascii';

    const settingsBar = document.getElementById('ascii-scene-settings-bar');
    if (settingsBar) {
      settingsBar.classList.toggle('is-ascii-active', Boolean(isAsciiActive));
      settingsBar.classList.toggle('is-ascii-inactive', !isAsciiActive);
      settingsBar.setAttribute('data-ascii-active', isAsciiActive ? 'true' : 'false');
      if (isAsciiActive) {
        settingsBar.classList.remove('is-expanded');
      } else {
        settingsBar.classList.remove('is-expanded');
      }
    }

    const barToggle = document.getElementById('ascii-scene-bar-toggle');
    if (barToggle) {
      barToggle.setAttribute('aria-expanded', isAsciiActive ? 'true' : 'false');
    }
    const barStatus = document.getElementById('ascii-scene-bar-status');
    if (barStatus) {
      barStatus.textContent = isAsciiActive ? 'Đang bật' : 'Chọn nhanh ▾';
    }

    const quickCtrl = document.getElementById('ascii-scene-quick-ctrl');
    if (quickCtrl) {
      quickCtrl.style.display = isAsciiActive ? 'inline-flex' : 'none';
      if (!isAsciiActive) {
        this.closeAsciiScenePopover();
      }
    }

    if (typeof window === 'undefined' || !window.AsciiBg || typeof window.AsciiBg.getState !== 'function') return;
    const state = window.AsciiBg.getState();
    const curPreset = state.mode === 'slideshow' ? 'slideshow' : state.scene;

    const iconEl = document.getElementById('ascii-scene-cycle-icon');
    const labelEl = document.getElementById('ascii-scene-cycle-label');
    const btnEl = document.getElementById('ascii-scene-cycle-btn');
    if (iconEl) {
      if (curPreset === 'slideshow') {
        iconEl.innerHTML = this.getMonoSvg('refresh', 'mono-icon');
        if (labelEl) labelEl.textContent = 'Slideshow';
        if (btnEl) btnEl.title = 'Chế độ ASCII: Slideshow (Bấm để chọn hoạt ảnh)';
      } else if (curPreset === 'tree') {
        iconEl.innerHTML = this.getMonoSvg('tree', 'mono-icon');
        if (labelEl) labelEl.textContent = 'Cây thông';
        if (btnEl) btnEl.title = 'Chế độ ASCII: Cây thông Noel 3D (Bấm để chọn hoạt ảnh)';
      } else if (curPreset === 'cat') {
        iconEl.innerHTML = this.getMonoSvg('cat', 'mono-icon');
        if (labelEl) labelEl.textContent = 'Hiệp sĩ Mèo';
        if (btnEl) btnEl.title = 'Chế độ ASCII: Hiệp sĩ Mèo (Bấm để chọn hoạt ảnh)';
      } else {
        iconEl.innerHTML = this.getMonoSvg('gargantua', 'mono-icon');
        if (labelEl) labelEl.textContent = 'Hố đen';
        if (btnEl) btnEl.title = 'Chế độ ASCII: Hố đen Gargantua (Bấm để chọn hoạt ảnh)';
      }
    }

    // Sync popover items active check
    document.querySelectorAll('.ascii-popover-item').forEach(item => {
      const p = item.getAttribute('data-ascii-preset');
      const isMatch = p === curPreset;
      item.classList.toggle('active', isMatch);
      item.setAttribute('aria-selected', isMatch ? 'true' : 'false');
    });

    // Sync Settings pill group
    document.querySelectorAll('.ascii-scene-pill-btn').forEach(btn => {
      const p = btn.getAttribute('data-ascii-preset');
      const isMatch = p === curPreset;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
    });
  },

  // --- INTERACTIVE RESONANCE ENERGY WAVE TUNER (PHASE 1O, 1N & 1S) ---
  syncRangeSliderVisual(sliderEl) {
    if (!sliderEl) return;
    const min = parseFloat(sliderEl.min) || 0;
    const max = parseFloat(sliderEl.max) || 100;
    const val = parseFloat(sliderEl.value) || 0;
    const pct = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
    sliderEl.style.setProperty('--slider-pct', `${pct.toFixed(1)}%`);
  },

  _resolveEnergyThemeFromVal(val) {
    const n = Math.max(0, Math.min(100, parseFloat(val) || 0));
    if (n < 25) return 'violet-rose';
    if (n < 50) return 'monochrome';
    if (n < 75) return 'white-orange';
    return 'ascii';
  },

  _getEnergyMilestoneForTheme(theme) {
    if (theme === 'ascii') return 87.5;
    if (theme === 'white-orange') return 62.5;
    if (theme === 'monochrome' || theme === 'bw-dark') return 37.5;
    return 12.5;
  },

  syncThemeEnergyChamber(themeKey, options = {}) {
    const theme = (themeKey === 'ascii') ? 'ascii'
                : (themeKey === 'purple-pink' || themeKey === 'violet-rose' || themeKey === 'dark') ? 'violet-rose'
                : (themeKey === 'monochrome' || themeKey === 'bw-dark') ? 'monochrome'
                : 'white-orange';

    this._lastEnergyZone = theme;

    const slider = document.getElementById('theme-energy-slider');
    let sliderVal = this._getEnergyMilestoneForTheme(theme);

    if (!options || !options.fromEnergySlider) {
      try {
        const savedVal = localStorage.getItem('tinhminhlakey_energy_slider_val');
        if (savedVal !== null) {
          const parsed = parseFloat(savedVal);
          if (!Number.isNaN(parsed) && this._resolveEnergyThemeFromVal(parsed) === theme) {
            sliderVal = parsed;
          }
        }
      } catch (_) {}
      if (slider) slider.value = String(sliderVal);
    } else if (slider) {
      const parsedCur = parseFloat(slider.value);
      if (!Number.isNaN(parsedCur)) sliderVal = parsedCur;
    }

    if (slider) {
      this.syncRangeSliderVisual(slider);
    }

    const forcedZone = theme === 'violet-rose' ? 'purple-pink' : theme;
    this._updateEnergyWaveVisuals(sliderVal, forcedZone);
  },

  _sliderAnimRafId: null,
  _waveDomCache: null,
  _lastWaveAppliedZone: null,

  _getWaveDomCache() {
    if (this._waveDomCache && (this._waveDomCache.svgEl?.isConnected || this._waveDomCache.slider?.isConnected)) {
      return this._waveDomCache;
    }
    this._lastWaveAppliedZone = null;
    this._waveDomCache = {
      corePath: document.getElementById('wave-primary-core') || document.getElementById('energy-wave-main-path'),
      glowPath: document.getElementById('wave-primary-glow'),
      harm1Path: document.getElementById('wave-harmonic-1') || document.getElementById('energy-wave-harmonic-path'),
      harm2Path: document.getElementById('wave-harmonic-2'),
      areaPriPath: document.getElementById('wave-area-primary') || document.getElementById('energy-wave-bg-path'),
      areaSecPath: document.getElementById('wave-area-secondary'),
      legacyMain: document.getElementById('energy-wave-main-path'),
      legacyHarm: document.getElementById('energy-wave-harmonic-path'),
      legacyBg: document.getElementById('energy-wave-bg-path'),
      cursorBeam: document.getElementById('wave-cursor-beam'),
      cursorHalo: document.getElementById('wave-cursor-halo'),
      cursorOrb: document.getElementById('wave-cursor-orb'),
      gate1: document.getElementById('phase-gate-1'),
      gate2: document.getElementById('phase-gate-2'),
      gate3: document.getElementById('phase-gate-3'),
      badgeEl: document.getElementById('energy-wave-mode-badge'),
      badgeTextEl: document.getElementById('energy-wave-badge-text'),
      stop1: document.getElementById('ew-stop-1'),
      stop2: document.getElementById('ew-stop-2'),
      stop3: document.getElementById('ew-stop-3'),
      areaTop: document.getElementById('ew-area-top'),
      areaMid: document.getElementById('ew-area-mid'),
      areaBot: document.getElementById('ew-area-bot'),
      titleEl: document.querySelector('.energy-wave-title') || document.getElementById('energy-wave-mode-title'),
      subtitleEl: document.querySelector('.theme-subtitle') || document.getElementById('theme-subtitle'),
      pillEl: document.querySelector('.energy-level-pill') || document.getElementById('energy-wave-mode-badge'),
      liveDot: document.querySelector('.theme-live-dot'),
      svgEl: document.getElementById('energy-wave-svg'),
      slider: document.getElementById('theme-energy-slider'),
      nodeBtns: Array.from(document.querySelectorAll('.energy-node-btn'))
    };
    return this._waveDomCache;
  },

  onThemeEnergySliderInput(rawVal) {
    if (this._sliderAnimRafId) {
      cancelAnimationFrame(this._sliderAnimRafId);
      this._sliderAnimRafId = null;
    }
    const val = parseFloat(rawVal) || 0;
    const dom = this._getWaveDomCache();
    if (dom.slider) {
      this.syncRangeSliderVisual(dom.slider);
    }

    this._pendingWaveVal = val;
    if (!this._waveRafPending) {
      this._waveRafPending = true;
      requestAnimationFrame(() => {
        this._waveRafPending = false;
        if (this._pendingWaveVal !== undefined) {
          this._updateEnergyWaveVisuals(this._pendingWaveVal);
        }
      });
    }

    // Xác định vùng năng lượng 4 mốc (Ngưỡng Crystal Phase Gates: 25%, 50%, 75%)
    const targetTheme = this._resolveEnergyThemeFromVal(val);
    if (!this._lastEnergyZone) {
      let cur = document.documentElement.getAttribute('data-theme') || 'violet-rose';
      if (cur === 'dark' || cur === 'purple-pink') cur = 'violet-rose';
      this._lastEnergyZone = cur;
    }

    // Chỉ khi kéo VƯỢT QUA NGƯỠNG sang vùng theme khác mới kích hoạt chuyển cảnh & đổi theme!
    if (targetTheme !== this._lastEnergyZone) {
      this._lastEnergyZone = targetTheme;
      this.triggerThemeWaveTransition(targetTheme);
      this.setTheme(targetTheme, { fromEnergySlider: true, syncDefaultBg: targetTheme !== 'ascii' });
    }
  },

  onThemeEnergySliderCommit(rawVal) {
    // Giữ nguyên vị trí con trượt tự nhiên nơi người dùng thả tay, lưu localStorage & đồng bộ mốc theme nếu chưa kích hoạt
    const val = parseFloat(rawVal) || 0;
    try {
      localStorage.setItem('tinhminhlakey_energy_slider_val', String(val));
    } catch (_) {}
    const targetTheme = this._resolveEnergyThemeFromVal(val);
    if (targetTheme !== this._lastEnergyZone) {
      this._lastEnergyZone = targetTheme;
      this.triggerThemeWaveTransition(targetTheme);
      this.setTheme(targetTheme, { fromEnergySlider: true, syncDefaultBg: targetTheme !== 'ascii' });
    }
    this._updateEnergyWaveVisuals(val);
  },

  selectThemeViaEnergyWave(themeName) {
    if (this._sliderAnimRafId) {
      cancelAnimationFrame(this._sliderAnimRafId);
      this._sliderAnimRafId = null;
    }
    const normTheme = (themeName === 'purple-pink' || themeName === 'violet-rose') ? 'violet-rose' : themeName;
    const targetVal = this._getEnergyMilestoneForTheme(normTheme);
    const forcedZone = normTheme === 'violet-rose' ? 'purple-pink' : normTheme;
    const slider = document.getElementById('theme-energy-slider');
    const startVal = slider ? parseFloat(slider.value) || 0 : targetVal;
    this._lastEnergyZone = normTheme;
    try {
      localStorage.setItem('tinhminhlakey_energy_slider_val', String(targetVal));
    } catch (_) {}
    this.triggerThemeWaveTransition(normTheme);
    this.setTheme(normTheme, { fromEnergySlider: true, syncDefaultBg: normTheme !== 'ascii' });

    // Hoạt ảnh lướt con trượt & biến đổi sóng mượt mà tới mốc đã chọn
    const duration = 320;
    const startTime = performance.now();
    const animateSlider = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = t >= 1 ? targetVal : (startVal + (targetVal - startVal) * eased);
      if (slider) {
        slider.value = String(cur);
        this.syncRangeSliderVisual(slider);
      }
      this._updateEnergyWaveVisuals(cur, forcedZone);
      if (t < 1) {
        this._sliderAnimRafId = requestAnimationFrame(animateSlider);
      } else {
        this._sliderAnimRafId = null;
      }
    };
    this._sliderAnimRafId = requestAnimationFrame(animateSlider);
  },

  _waveLUT: (() => {
    const steps = 160;
    const width = 800;
    const u = new Float32Array(steps + 1);
    const x = new Float32Array(steps + 1);
    const baseEnv = new Float32Array(steps + 1);
    for (let i = 0; i <= steps; i++) {
      const ui = i / steps;
      u[i] = ui;
      x[i] = ui * width;
      baseEnv[i] = Math.pow(Math.sin(Math.PI * ui), 0.65);
    }
    return { u, x, baseEnv, steps, width };
  })(),

  _updateEnergyWaveVisuals(val, forcedTheme = null) {
    const pct = Math.max(0, Math.min(100, parseFloat(val) || 0));
    const t = pct / 100; // 0.0 -> 1.0

    // cycles = 2.2 + t * 3.8 (Preserved continuous wave morphing equation)
    const cycles = 2.2 + t * 3.8;

    const lut = this._waveLUT;
    const width = lut.width;
    const baseY = 82; // Hạ thấp trục sóng xuống nửa dưới buồng kính để HUD nổi sáng ở trên
    const maxAmp = 32;
    const steps = lut.steps; // 160 điểm mẫu siêu mịn (step = 5px)
    const f = 2.4 + t * 4.2; // Tần số sóng tăng dần từ 2.4 đến 6.6 chu kỳ
    const phase = t * Math.PI * 6; // Pha dịch chuyển mượt theo tay kéo

    if (!this._wavePathBufPrimary || this._wavePathBufPrimary.length !== steps + 1) {
      this._wavePathBufPrimary = new Array(steps + 1);
      this._wavePathBufHarm1 = new Array(steps + 1);
      this._wavePathBufHarm2 = new Array(steps + 1);
    }
    const bufPrimary = this._wavePathBufPrimary;
    const bufHarm1 = this._wavePathBufHarm1;
    const bufHarm2 = this._wavePathBufHarm2;

    const uArr = lut.u;
    const xArr = lut.x;
    const envArr = lut.baseEnv;

    for (let i = 0; i <= steps; i++) {
      const u = uArr[i];
      const x = xArr[i];
      const diff = u - t;

      // Hàm bao hội tụ năng lượng Gauss (Cursor-Tracked Gaussian Wave Packet) with precomputed baseEnv
      const envelope = envArr[i] * (0.42 + 0.58 * Math.exp(-(diff * diff) / 0.045));

      // Lớp sóng chính (Primary Laser Wave)
      const y1 = baseY - Math.sin(2 * Math.PI * f * u - phase) * (maxAmp * envelope);
      // Lớp sóng hài giao thoa bậc 1 (Chromatic Harmonic 1)
      const y2 = baseY - Math.sin(2 * Math.PI * f * 1.18 * u - phase + 2.094) * (maxAmp * 0.68 * envelope);
      // Lớp sóng hài giao thoa bậc 2 (Chromatic Harmonic 2)
      const y3 = baseY - Math.sin(2 * Math.PI * f * 0.82 * u - phase - 1.57) * (maxAmp * 0.45 * envelope);

      const cmd = i === 0 ? 'M' : 'L';
      const xStr = x.toFixed(1);
      bufPrimary[i] = `${cmd} ${xStr} ${y1.toFixed(1)}`;
      bufHarm1[i] = `${cmd} ${xStr} ${y2.toFixed(1)}`;
      bufHarm2[i] = `${cmd} ${xStr} ${y3.toFixed(1)}`;
    }

    const dPrimary = bufPrimary.join(' ');
    const dHarm1 = bufHarm1.join(' ');
    const dHarm2 = bufHarm2.join(' ');
    const dAreaPrimary = `${dPrimary} L ${width} 135 L 0 135 Z`;
    const dAreaSecondary = `${dHarm1} L ${width} 135 L 0 135 Z`;

    const dom = this._getWaveDomCache();

    // Cập nhật các lớp đường cong SVG từ cache DOM
    if (dom.corePath) dom.corePath.setAttribute('d', dPrimary);
    if (dom.glowPath) dom.glowPath.setAttribute('d', dPrimary);
    if (dom.harm1Path) dom.harm1Path.setAttribute('d', dHarm1);
    if (dom.harm2Path) dom.harm2Path.setAttribute('d', dHarm2);
    if (dom.areaPriPath) dom.areaPriPath.setAttribute('d', dAreaPrimary);
    if (dom.areaSecPath) dom.areaSecPath.setAttribute('d', dAreaSecondary);
    if (dom.legacyMain) dom.legacyMain.setAttribute('d', dPrimary);
    if (dom.legacyHarm) dom.legacyHarm.setAttribute('d', dHarm1);
    if (dom.legacyBg) dom.legacyBg.setAttribute('d', dAreaPrimary);

    // Cập nhật Hạt Tâm Quang Năng trượt theo đỉnh sóng
    const xc = t * width;
    const clampedT = Math.max(0.001, Math.min(0.999, t));
    const envC = Math.pow(Math.sin(Math.PI * clampedT), 0.65);
    const yc = baseY - Math.sin(2 * Math.PI * f * t - phase) * (maxAmp * envC);
    const xcStr = xc.toFixed(1);
    const ycStr = yc.toFixed(1);

    if (dom.cursorBeam) {
      dom.cursorBeam.setAttribute('x1', xcStr);
      dom.cursorBeam.setAttribute('y1', ycStr);
      dom.cursorBeam.setAttribute('x2', xcStr);
      dom.cursorBeam.setAttribute('y2', '135');
    }
    if (dom.cursorHalo) {
      dom.cursorHalo.setAttribute('cx', xcStr);
      dom.cursorHalo.setAttribute('cy', ycStr);
    }
    if (dom.cursorOrb) {
      dom.cursorOrb.setAttribute('cx', xcStr);
      dom.cursorOrb.setAttribute('cy', ycStr);
    }

    // Cập nhật 3 Cổng Pha Tinh Thể (Crystal Phase Gates at 25%, 50% & 75%)
    const numericVal = pct;
    if (dom.gate1) {
      dom.gate1.classList.toggle('active', numericVal >= 25);
      dom.gate1.classList.toggle('is-passed', numericVal >= 25);
    }
    if (dom.gate2) {
      dom.gate2.classList.toggle('active', numericVal >= 50);
      dom.gate2.classList.toggle('is-passed', numericVal >= 50);
    }
    if (dom.gate3) {
      dom.gate3.classList.toggle('active', numericVal >= 75);
      dom.gate3.classList.toggle('is-passed', numericVal >= 75);
    }

    const energyLabel = `Năng lượng • ${Math.round(pct)}%`;
    if (dom.badgeTextEl) {
      dom.badgeTextEl.textContent = energyLabel;
    } else if (dom.pillEl) {
      dom.pillEl.textContent = energyLabel;
    }

    if (dom.slider) {
      const pctStr = `${pct.toFixed(1)}%`;
      dom.slider.style.setProperty('--slider-pct', pctStr);
      dom.slider.style.setProperty('--energy-clip-pct', pctStr);
    }

    const normalizedForced = forcedTheme === 'violet-rose' ? 'purple-pink' : forcedTheme;
    const activeZone = normalizedForced
      || (pct < 25 ? 'purple-pink' : (pct < 50 ? 'monochrome' : (pct < 75 ? 'white-orange' : 'ascii')));
    if (activeZone !== this._lastWaveAppliedZone) {
      this._lastWaveAppliedZone = activeZone;
      let themeName = '';
      let themeSubtitle = '';
      let dotColor = '#ec4899';
      let glowColor = 'rgba(168, 85, 247, 0.55)';

      if (activeZone === 'ascii') {
        themeName = 'ASCII 3D (Terminal Matrix)';
        themeSubtitle = 'Hoạt ảnh ASCII 3D & kính khói trong suốt';
        dotColor = '#34d399';
        if (dom.stop1) dom.stop1.setAttribute('stop-color', '#34d399');
        if (dom.stop2) dom.stop2.setAttribute('stop-color', '#10b981');
        if (dom.stop3) dom.stop3.setAttribute('stop-color', '#fbbf24');
        if (dom.areaTop) dom.areaTop.setAttribute('stop-color', '#34d399');
        if (dom.areaMid) dom.areaMid.setAttribute('stop-color', 'rgba(16, 185, 129, 0.22)');
        if (dom.areaBot) dom.areaBot.setAttribute('stop-color', '#052e16');
        glowColor = 'rgba(52, 211, 153, 0.65)';
      } else if (activeZone === 'purple-pink') {
        themeName = 'Tím Hồng (Cyber Violet)';
        themeSubtitle = 'Kính tím khói mộng mơ';
        dotColor = '#ec4899';
        if (dom.stop1) dom.stop1.setAttribute('stop-color', '#8b5cf6');
        if (dom.stop2) dom.stop2.setAttribute('stop-color', '#ec4899');
        if (dom.stop3) dom.stop3.setAttribute('stop-color', '#f472b6');
        if (dom.areaTop) dom.areaTop.setAttribute('stop-color', '#d946ef');
        if (dom.areaMid) dom.areaMid.setAttribute('stop-color', 'rgba(126, 34, 206, 0.20)');
        if (dom.areaBot) dom.areaBot.setAttribute('stop-color', '#100b1c');
        glowColor = 'rgba(192, 132, 252, 0.65)';
      } else if (activeZone === 'monochrome') {
        themeName = 'Trắng Đen (Monochrome Laser)';
        themeSubtitle = 'Tối giản đơn sắc công nghệ';
        dotColor = '#ffffff';
        if (dom.stop1) dom.stop1.setAttribute('stop-color', '#ffffff');
        if (dom.stop2) dom.stop2.setAttribute('stop-color', '#e4e4e7');
        if (dom.stop3) dom.stop3.setAttribute('stop-color', '#a1a1aa');
        if (dom.areaTop) dom.areaTop.setAttribute('stop-color', '#ffffff');
        if (dom.areaMid) dom.areaMid.setAttribute('stop-color', 'rgba(161, 161, 170, 0.12)');
        if (dom.areaBot) dom.areaBot.setAttribute('stop-color', '#09090b');
        glowColor = 'rgba(255, 255, 255, 0.55)';
      } else {
        themeName = 'Trắng Cam (Solar Amber)';
        themeSubtitle = 'Ấm áp tràn đầy năng lượng';
        dotColor = '#f97316';
        if (dom.stop1) dom.stop1.setAttribute('stop-color', '#f97316');
        if (dom.stop2) dom.stop2.setAttribute('stop-color', '#fb923c');
        if (dom.stop3) dom.stop3.setAttribute('stop-color', '#ea580c');
        if (dom.areaTop) dom.areaTop.setAttribute('stop-color', '#f97316');
        if (dom.areaMid) dom.areaMid.setAttribute('stop-color', 'rgba(251, 146, 60, 0.20)');
        if (dom.areaBot) dom.areaBot.setAttribute('stop-color', '#fff7ed');
        glowColor = 'rgba(249, 115, 22, 0.75)';
      }

      if (dom.titleEl) dom.titleEl.textContent = themeName;
      if (dom.subtitleEl) dom.subtitleEl.textContent = themeSubtitle;
      if (dom.liveDot) dom.liveDot.style.backgroundColor = dotColor;
      if (dom.svgEl) dom.svgEl.style.filter = `drop-shadow(0 4px 18px ${glowColor})`;

      for (let idx = 0; idx < dom.nodeBtns.length; idx++) {
        const btn = dom.nodeBtns[idx];
        btn.classList.toggle('active', btn.getAttribute('data-theme-opt') === activeZone);
      }
    }
  },

  triggerThemeWaveTransition(targetTheme) {
    if (typeof window !== 'undefined' && window.innerWidth <= 840) return;
    let ripple = document.getElementById('theme-wave-transition-overlay');
    if (!ripple) {
      ripple = document.createElement('div');
      ripple.id = 'theme-wave-transition-overlay';
      document.body.appendChild(ripple);
    }
    const glowColor =
      targetTheme === 'ascii'
        ? 'rgba(52, 211, 153, 0.30)'
        : targetTheme === 'white-orange'
        ? 'rgba(255, 148, 77, 0.32)'
        : targetTheme === 'monochrome'
        ? 'rgba(255, 255, 255, 0.22)'
        : 'rgba(192, 132, 252, 0.32)';
    ripple.style.setProperty('--wave-transition-color', glowColor);
    ripple.classList.remove('active');
    void ripple.offsetWidth; // Force reflow nhẹ để kích hoạt animation
    ripple.classList.add('active');
    clearTimeout(this._waveTransTimer);
    this._waveTransTimer = setTimeout(() => {
      ripple.classList.remove('active');
    }, 420);
  },

  // --- SIDEBAR DOM DETACH / RE-ATTACH LIFECYCLE ---
  _detachSidebarLabels() {
    if (this._sidebarLabelsDetached) return;
    this._detachedSidebarNodes = [];
    const sidebar = document.getElementById('app-sidebar');
    if (!sidebar) return;

    // 1. Detach brand title
    const brandTitle = sidebar.querySelector('.brand-title');
    if (brandTitle && brandTitle.parentNode) {
      this._detachedSidebarNodes.push({
        parent: brandTitle.parentNode,
        node: brandTitle,
        nextSibling: brandTitle.nextSibling
      });
      brandTitle.remove();
    }

    // 2. Detach nav item labels
    sidebar.querySelectorAll('.nav-item button').forEach(btn => {
      const label = btn.querySelector('.nav-label');
      if (label && label.parentNode) {
        this._detachedSidebarNodes.push({
          parent: label.parentNode,
          node: label,
          nextSibling: label.nextSibling
        });
        label.remove();
      }
    });

    // 3. Detach sidebar footer text & install button label if present
    const footerText = sidebar.querySelector('.sidebar-footer-text');
    if (footerText && footerText.parentNode) {
      this._detachedSidebarNodes.push({
        parent: footerText.parentNode,
        node: footerText,
        nextSibling: footerText.nextSibling
      });
      footerText.remove();
    }

    const installBtnLabel = sidebar.querySelector('#btn-pwa-install .nav-label');
    if (installBtnLabel && installBtnLabel.parentNode) {
      this._detachedSidebarNodes.push({
        parent: installBtnLabel.parentNode,
        node: installBtnLabel,
        nextSibling: installBtnLabel.nextSibling
      });
      installBtnLabel.remove();
    }

    this._sidebarLabelsDetached = true;
  },

  _attachSidebarLabels() {
    if (!this._sidebarLabelsDetached || !this._detachedSidebarNodes.length) return;
    for (const item of this._detachedSidebarNodes) {
      if (item.parent && item.node) {
        item.node.classList.add('sidebar-label-enter');
        if (item.nextSibling && item.nextSibling.parentNode === item.parent) {
          item.parent.insertBefore(item.node, item.nextSibling);
        } else {
          item.parent.appendChild(item.node);
        }
      }
    }
    this._detachedSidebarNodes = [];
    this._sidebarLabelsDetached = false;
  },

  // --- SIDEBAR COLLAPSE TOGGLE ---
  toggleSidebar() {
    const sidebar = document.getElementById('app-sidebar');
    const main = document.querySelector('.app-main');
    if (!sidebar) return;

    if (this._sidebarTransitionTimer) {
      clearTimeout(this._sidebarTransitionTimer);
      this._sidebarTransitionTimer = null;
    }

    const isCurrentlyCollapsed = sidebar.classList.contains('collapsed');

    if (!isCurrentlyCollapsed) {
      // --- COLLAPSING FLOW ---
      // 1. Trigger animated width reduction and text fade-out
      sidebar.classList.add('collapsing');
      sidebar.classList.add('collapsed');
      if (main) main.classList.add('sidebar-collapsed');

      // 2. Once animation completes (280ms), completely detach text nodes from DOM
      this._sidebarTransitionTimer = setTimeout(() => {
        this._detachSidebarLabels();
        sidebar.classList.remove('collapsing');
        this._sidebarTransitionTimer = null;
      }, 260);

      db.setMeta('sidebarCollapsed', true);
    } else {
      // --- EXPANDING FLOW ---
      // 1. Re-attach labels to DOM in enter state (opacity: 0)
      this._attachSidebarLabels();

      // 2. Expand width
      sidebar.classList.remove('collapsed');
      if (main) main.classList.remove('sidebar-collapsed');

      // 3. Trigger smooth fade-in
      requestAnimationFrame(() => {
        sidebar.querySelectorAll('.sidebar-label-enter').forEach(el => {
          el.classList.remove('sidebar-label-enter');
        });
      });

      db.setMeta('sidebarCollapsed', false);
    }
  },

  // --- STUDY SESSION EXIT (Prompt 1m Mục 9: 'decks' on button click, 'dashboard' on ESC) ---
  exitStudySession(targetView = 'decks') {
    if (this._perQTimerInterval) {
      clearInterval(this._perQTimerInterval);
      this._perQTimerInterval = null;
    }
    if (typeof this.clearPerQuestionTimer === 'function') {
      this.clearPerQuestionTimer();
    }
    if (document.body.classList.contains('focus-mode-active') || document.body.classList.contains('focus-mode')) {
      document.body.classList.remove('focus-mode-active', 'focus-mode');
      const focusBtn = document.getElementById('btn-focus-exit') || document.getElementById('btn-exit-focus');
      if (focusBtn) focusBtn.style.display = 'none';
    }
    this.closeAllModals();
    this.navigateTo(targetView || 'decks');
  },

  // --- NAVIGATION ---
  navigateTo(viewName, params = {}) {
    const isSameView = this.currentView === viewName;
    if (this.currentView === 'study' && viewName !== 'study') {
      this.clearPerQuestionTimer();
      this.closeAllModals();
      if (document.body.classList.contains('focus-mode-active') || document.body.classList.contains('focus-mode')) {
        document.body.classList.remove('focus-mode-active', 'focus-mode');
        const focusBtn = document.getElementById('btn-focus-exit') || document.getElementById('btn-exit-focus');
        if (focusBtn) focusBtn.style.display = 'none';
      }
    }
    if (this.currentView === 'exam' && viewName !== 'exam') {
      if (this.examTimerInterval) {
        clearInterval(this.examTimerInterval);
        this.examTimerInterval = null;
      }
      this.closeAllModals();
    }
    if (this.currentView === 'bank' && viewName !== 'bank') {
      this._disconnectBankObservers();
    }

    this.currentView = viewName;
    document.body.classList.remove('modal-open');
    document.body.classList.remove('flashcard-active');
    const isQuizActive = viewName === 'study' || viewName === 'exam';
    document.body.classList.toggle('quiz-active', isQuizActive);
    this._isCompletingSession = false;
    if (this._batteryCountTimer) {
      clearInterval(this._batteryCountTimer);
      this._batteryCountTimer = null;
    }
    if (this._batterySegTimer) {
      clearInterval(this._batterySegTimer);
      this._batterySegTimer = null;
    }

    // Play sound on tab switch without curtain delay
    if (!isSameView) {
      if (!window.matchMedia || !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        if (typeof sounds !== 'undefined' && sounds.playTabWhoosh) {
          sounds.playTabWhoosh();
        }
      }
    }

    // Update nav classes & aria-current="page" synchronously [P1-4]
    document.querySelectorAll('.nav-item').forEach(item => {
      const isActive = item.dataset.view === viewName;
      item.classList.toggle('active', isActive);
      const navBtn = item.querySelector('button');
      if (navBtn) {
        if (isActive) {
          navBtn.setAttribute('aria-current', 'page');
        } else {
          navBtn.removeAttribute('aria-current');
        }
      }
    });
    document.querySelectorAll('.bottom-nav-item').forEach(item => {
      const isActive = item.dataset.view === viewName;
      item.classList.toggle('active', isActive);
      if (isActive) {
        item.setAttribute('aria-current', 'page');
      } else {
        item.removeAttribute('aria-current');
      }
    });

    // Toggle view sections with strict mutual exclusivity
    document.querySelectorAll('.view-section').forEach(sec => {
      sec.classList.remove('active');
    });

    const targetSection = document.getElementById(`view-${viewName}`);
    if (targetSection) {
      targetSection.classList.add('active');
      targetSection.style.removeProperty('display');
    }

    // Strict mode isolation between study & exam
    if (viewName === 'exam') {
      const studySec = document.getElementById('view-study');
      if (studySec) {
        studySec.classList.remove('active');
        studySec.style.setProperty('display', 'none', 'important');
      }
    } else if (viewName === 'study') {
      const examSec = document.getElementById('view-exam');
      if (examSec) {
        examSec.classList.remove('active');
        examSec.style.setProperty('display', 'none', 'important');
      }
    } else {
      const studySec = document.getElementById('view-study');
      if (studySec) studySec.style.setProperty('display', 'none', 'important');
      const examSec = document.getElementById('view-exam');
      if (examSec) examSec.style.setProperty('display', 'none', 'important');
    }

    // Update topbar title for active view
    const viewTitles = {
      dashboard: 'Ôn Tập Cá Nhân',
      decks: 'Thư viện thẻ',
      bank: 'Ngân hàng câu hỏi',
      import: 'Dán câu hỏi AI',
      'import-lms': 'Nhập từ LMS',
      stats: 'Thống kê',
      settings: 'Cài đặt & Sao lưu'
    };
    const titleEl = document.querySelector('.topbar-title');
    if (titleEl && viewTitles[viewName]) {
      titleEl.textContent = viewTitles[viewName];
    }

    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const mainEl = document.querySelector('.app-main');
    if (mainEl) mainEl.scrollTop = 0;

    // View specific lifecycle (0ms transition, preserves DOM if data has not changed)
    const renderTargetView = () => {
      if (this.currentView !== viewName) return;
      const curRev = (typeof db !== 'undefined' && db.revision) ? db.revision : 1;
      if (viewName === 'dashboard') {
        const needsRender = !this._viewRendered.dashboard || (this._renderedViewRevision && this._renderedViewRevision.dashboard !== curRev);
        if (needsRender) {
          this.renderDashboard();
        }
      } else if (viewName === 'decks') {
        const needsRender = !this._viewRendered.decks || (this._renderedViewRevision && this._renderedViewRevision.decks !== curRev);
        if (needsRender) {
          this.renderDecks();
        }
      } else if (viewName === 'bank') {
        const needsRender = !this._viewRendered.bank || (this._renderedViewRevision && this._renderedViewRevision.bank !== curRev);
        if (needsRender) {
          this.renderQuestionBank();
        } else if (typeof this._resumeBankInfiniteScroll === 'function') {
          this._resumeBankInfiniteScroll();
        }
      } else if (viewName === 'import') {
        this.setupImportView(params);
      } else if (viewName === 'import-lms') {
        this.setupImportLmsView(params);
      } else if (viewName === 'stats') {
        const needsRender = !this._viewRendered.stats || (this._renderedViewRevision && this._renderedViewRevision.stats !== curRev);
        if (needsRender) {
          this.renderStatsView();
        }
      } else if (viewName === 'settings') {
        this.renderSettingsView();
      } else if (viewName === 'study') {
        if (this.activeSession && Array.isArray(this.activeSession.cards) && this.activeSession.cards.length > 0) {
          this.renderActiveStudyCard();
        }
      }
    };

    renderTargetView();
  },

  // --- PWA SETUP ---
  setupPWA() {
    if (this._pwaInitialized) return;
    this._pwaInitialized = true;

    // Register Service Worker in production only (avoid dev cache collisions on localhost)
    if ('serviceWorker' in navigator) {
      const isLocalhost = Boolean(
        location.hostname === 'localhost' ||
        location.hostname === '127.0.0.1' ||
        location.hostname === '[::1]' ||
        location.hostname.endsWith('.localhost')
      );

      if (isLocalhost) {
        // Cleanly unregister any active workers during localhost development so code edits take effect immediately
        navigator.serviceWorker.getRegistrations().then(registrations => {
          for (const reg of registrations) {
            reg.unregister();
          }
        }).catch(() => {});
      } else {
        const registerSW = () => {
          const hadController = Boolean(navigator.serviceWorker.controller);
          let refreshing = false;

          navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (!hadController || refreshing) return;
            refreshing = true;
            window.location.reload();
          });

          navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
            .then((reg) => {
              if (!reg) return;
              reg.addEventListener('updatefound', () => {
                const newWorker = reg.installing;
                if (!newWorker) return;
                newWorker.addEventListener('statechange', () => {
                  if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                    try {
                      newWorker.postMessage({ type: 'SKIP_WAITING' });
                    } catch (_) {}
                  }
                });
              });
            })
            .catch(err => console.warn('SW Registration failed:', err));
        };

        if (document.readyState === 'complete') {
          registerSW();
        } else {
          window.addEventListener('load', registerSW, { once: true });
        }
      }
    }

    // Handle install prompt
    const installBtn = document.getElementById('btn-pwa-install');
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e;
      if (installBtn) installBtn.style.display = 'inline-flex';
    });

    if (installBtn) {
      installBtn.addEventListener('click', async () => {
        if (this.deferredInstallPrompt) {
          try {
            await this.deferredInstallPrompt.prompt();
            const choiceResult = await this.deferredInstallPrompt.userChoice;
            if (choiceResult && choiceResult.outcome === 'accepted') {
              this.showToast('Đã cài đặt ứng dụng vào màn hình chính!', 'success');
            }
          } catch (pwaErr) {
            console.warn('[PWA] Prompt error:', pwaErr);
          }
          this.deferredInstallPrompt = null;
          installBtn.style.display = 'none';
        } else {
          this.showToast('Ứng dụng đã sẵn sàng chạy offline hoặc đã được cài đặt!', 'info');
        }
      });
    }

    window.addEventListener('appinstalled', () => {
      this.deferredInstallPrompt = null;
      if (installBtn) installBtn.style.display = 'none';
      this.showToast('TinhMinhLaKey đã được cài đặt thành công!', 'success');
    });

    // Online / Offline notifications
    window.addEventListener('online', () => this.showToast('Đã kết nối lại internet.', 'info'));
    window.addEventListener('offline', () => this.showToast('Đang ở chế độ Offline (Dữ liệu vẫn lưu bình thường).', 'warning'));
  },

  // --- EVENT LISTENERS ---
  setupEventListeners() {
    if (this._listenersInitialized) return;
    this._listenersInitialized = true;

    // Navigation clicks (skip elements that already carry inline onclick or wrap a button[onclick] to prevent double execution)
    document.querySelectorAll('[data-view]').forEach(btn => {
      if (btn.hasAttribute('onclick')) return;
      if (btn.classList && btn.classList.contains('nav-item') && btn.querySelector('button[onclick]')) return;
      btn.addEventListener('click', (e) => {
        const view = e.currentTarget.dataset.view;
        this.navigateTo(view);
      });
    });

    // Capture-phase listener for Mode 5: Ôn theo Môn & Chương (0ms instant response)
    document.addEventListener('click', (e) => {
      const modeCard = e.target.closest('.study-mode-card, .mode-card');
      if (modeCard) {
        const text = (modeCard.textContent || '').toLowerCase();
        const onclickAttr = modeCard.getAttribute('onclick') || '';
        if (
          text.includes('5.') ||
          text.includes('môn & chương') ||
          text.includes('môn / chương') ||
          text.includes('chủ đề/tag') ||
          onclickAttr.includes('Topic') ||
          onclickAttr.includes("'topic'")
        ) {
          e.preventDefault();
          e.stopPropagation();
          this.openTopicPickerModal();
        }
      }
    }, true);

    // Sound toggle in settings
    const soundToggle = document.getElementById('setting-sound');
    if (soundToggle) {
      soundToggle.addEventListener('change', (e) => {
        sounds.setEnabled(e.target.checked);
        db.setMeta('soundEnabled', e.target.checked);
        this.showToast(e.target.checked ? 'Đã bật âm thanh' : 'Đã tắt âm thanh', 'info');
      });
    }

    // Tab transition sound toggle in settings
    const tabSoundToggle = document.getElementById('setting-tab-sound');
    if (tabSoundToggle) {
      tabSoundToggle.addEventListener('change', (e) => {
        sounds.setTabSoundEnabled(e.target.checked);
        db.setMeta('tabSoundEnabled', e.target.checked);
        this.showToast(e.target.checked ? 'Đã bật âm thanh chuyển tab' : 'Đã tắt âm thanh chuyển tab', 'info');
      });
    }

    // M3E Connected Pill Stepper initialization (must run before settings listeners so clamping precedes save)
    this.initNumberSteppers();

    // Daily goal input
    const goalInput = document.getElementById('setting-daily-goal');
    if (goalInput) {
      goalInput.addEventListener('change', (e) => {
        const val = parseInt(e.target.value) || 20;
        db.setMeta('dailyGoal', val);
        this.updateGlobalStats();
      });
    }

    // Per-question timer settings (Section 5)
    const perQToggle = document.getElementById('setting-per-q-timer');
    if (perQToggle) {
      perQToggle.addEventListener('change', (e) => {
        db.setMeta('perQTimerEnabled', e.target.checked);
        this.showToast(e.target.checked ? 'Đã bật đếm ngược mỗi câu' : 'Đã tắt đếm ngược mỗi câu', 'info');
      });
    }

    const perQInput = document.getElementById('setting-per-q-seconds');
    if (perQInput) {
      perQInput.addEventListener('change', (e) => {
        const val = Math.max(5, parseInt(e.target.value) || 30);
        db.setMeta('perQSeconds', val);
      });
    }

    // Single capture-phase listener for all modal close buttons and overlay backdrop clicks
    document.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('.modal-close, [data-modal-close], [data-dismiss="modal"], .btn-cancel-modal');
      if (closeBtn) {
        const inlineOnClick = closeBtn.getAttribute('onclick') || '';
        if (inlineOnClick.includes("navigateTo('decks')") || inlineOnClick.includes('navigateTo("decks")')) {
          e.preventDefault();
          e.stopPropagation();
          this.closeAllModals();
          this.navigateTo('decks');
          return;
        }
        if (inlineOnClick.includes("navigateTo('stats')") || inlineOnClick.includes('navigateTo("stats")')) {
          e.preventDefault();
          e.stopPropagation();
          this.closeAllModals();
          this.navigateTo('stats');
          return;
        }

        // For regular modal close buttons without navigation onclick:
        e.preventDefault();
        e.stopPropagation();
        this.closeAllModals();
        return;
      }
      const overlay = e.target;
      if (overlay.classList && overlay.classList.contains('modal-overlay') && (overlay.classList.contains('show') || overlay.classList.contains('active'))) {
        e.preventDefault();
        e.stopPropagation();
        if (overlay.id === 'modal-confirm-dialog' && typeof this._resolveConfirmDialog === 'function') {
          this._resolveConfirmDialog(false);
          return;
        }
        const isCompletionModal = overlay.id === 'modal-session-complete';
        const isLightbox = overlay.id === 'modal-lightbox';
        if (isLightbox) {
          this.closeImageLightbox();
          return;
        }
        this.closeAllModals();
        if (isCompletionModal) {
          this.navigateTo('decks');
        }
      }
    }, true);

    // Global click listener to close Cyber Violet dropdown menus when clicking outside
    document.addEventListener('click', (e) => {
      let anyClosed = false;
      document.querySelectorAll('.cyber-dropdown.open').forEach(wrap => {
        if (!wrap.contains(e.target)) {
          wrap.classList.remove('open', 'dropup');
          const trigger = wrap.querySelector('.cyber-dropdown-trigger');
          if (trigger) trigger.setAttribute('aria-expanded', 'false');
          anyClosed = true;
        }
      });
      if (anyClosed || !document.querySelector('.cyber-dropdown.open')) {
        document.querySelectorAll('.has-open-dropdown').forEach(parent => {
          parent.classList.remove('has-open-dropdown');
        });
      }

      // Close ASCII scene popover when clicking outside
      const asciiPopover = document.getElementById('ascii-scene-popover');
      if (asciiPopover && asciiPopover.style.display !== 'none') {
        const quickCtrl = document.getElementById('ascii-scene-quick-ctrl');
        if (quickCtrl && !quickCtrl.contains(e.target)) {
          App.closeAsciiScenePopover();
        }
      }
    });

    // Keyboard activation for [role="button"][tabindex="0"] (Enter on keydown, Space on keyup) [P1-4]
    document.addEventListener('keydown', (e) => this._handleRoleButtonKey(e));
    document.addEventListener('keyup', (e) => this._handleRoleButtonKey(e));

    // Universal keyboard navigation for Cyber Violet dropdowns & ASCII Popover
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const asciiPopover = document.getElementById('ascii-scene-popover');
        if (asciiPopover && asciiPopover.style.display !== 'none') {
          App.closeAsciiScenePopover();
        }
      }

      const openWrap = document.querySelector('.cyber-dropdown.open');
      if (!openWrap) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        App.closeAllCyberDropdowns();
        const trigger = openWrap.querySelector('.cyber-dropdown-trigger');
        if (trigger) trigger.focus();
        return;
      }

      const items = Array.from(openWrap.querySelectorAll('.cyber-dropdown-item:not([disabled])'));
      if (items.length === 0) return;

      const activeElement = document.activeElement;
      let currentIndex = items.indexOf(activeElement);

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIndex = currentIndex < items.length - 1 ? currentIndex + 1 : 0;
        items[nextIndex].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIndex = currentIndex > 0 ? currentIndex - 1 : items.length - 1;
        items[prevIndex].focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        items[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        items[items.length - 1].focus();
      } else if (e.key === 'Enter') {
        if (currentIndex >= 0 && items[currentIndex]) {
          e.preventDefault();
          items[currentIndex].click();
          const trigger = openWrap.querySelector('.cyber-dropdown-trigger');
          if (trigger) trigger.focus();
        }
      }
    });

    // Card flip click & keyboard spacebar
    const flashcardCard = document.getElementById('active-flashcard');
    if (flashcardCard) {
      flashcardCard.onclick = () => this.flipFlashcard();
    }

    // Card top-right Next button click & tap listener
    const cardNextBtn = document.getElementById('btn-quiz-card-next');
    if (cardNextBtn) {
      cardNextBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.nextStudyQuestion();
      });
    }

    // Capture-phase event delegation for Deck Delete Button (Prompt 1q Mục 1)
    document.addEventListener('click', (e) => {
      const delBtn = e.target.closest('.deck-delete-btn');
      if (delBtn) {
        e.preventDefault();
        e.stopPropagation();
        const card = delBtn.closest('.deck-card');
        const deckId = card?.dataset?.deckId || delBtn.dataset?.deckId;
        if (deckId) {
          this.confirmDeleteDeck(deckId, e);
        }
      }
    }, true);

    // Event delegation for Study navigation buttons (Prompt 1r Mục 5)
    document.addEventListener('click', (e) => {
      const prevBtn = e.target.closest('#btn-quiz-card-prev, #btn-quiz-prev, #btn-flashcard-prev');
      if (prevBtn) {
        e.preventDefault();
        e.stopPropagation();
        this.prevStudyQuestion(e);
        return;
      }
      const fcNext = e.target.closest('#btn-flashcard-next');
      if (fcNext) {
        e.preventDefault();
        e.stopPropagation();
        this.nextFlashcardReview(e);
        return;
      }
    });

    window.addEventListener('keydown', (e) => {
      // Exit completion modal, Focus mode, or Study screen on ESC (Prompt 1m Mục 9 & Prompt 1r Mục 2)
      if (e.key === 'Escape') {
        const openWrap = document.querySelector('.cyber-dropdown.open');
        if (openWrap) {
          e.preventDefault();
          e.stopPropagation();
          App.closeAllCyberDropdowns();
          const trigger = openWrap.querySelector('.cyber-dropdown-trigger');
          if (trigger) trigger.focus();
          return;
        }
        const confirmModal = document.getElementById('modal-confirm-dialog');
        if (confirmModal && (confirmModal.classList.contains('show') || confirmModal.classList.contains('active')) && typeof this._resolveConfirmDialog === 'function') {
          e.preventDefault();
          e.stopPropagation();
          this._resolveConfirmDialog(false);
          return;
        }
        const completeModal = document.getElementById('modal-session-complete');
        if (completeModal && (completeModal.classList.contains('show') || completeModal.classList.contains('active'))) {
          e.preventDefault();
          e.stopPropagation();
          this.closeAllModals();
          this.navigateTo('decks');
          return;
        }
        const lightboxModal = document.getElementById('modal-lightbox');
        if (lightboxModal && (lightboxModal.classList.contains('show') || lightboxModal.classList.contains('active'))) {
          e.preventDefault();
          e.stopPropagation();
          this.closeImageLightbox();
          return;
        }
        const openModal = document.querySelector('.modal-overlay.show, .modal-overlay.active');
        if (openModal) {
          e.preventDefault();
          e.stopPropagation();
          this.closeAllModals();
          return;
        }
        if (document.body.classList.contains('focus-mode-active') || document.body.classList.contains('focus-mode')) {
          e.preventDefault();
          e.stopPropagation();
          this.toggleFocusMode();
          return;
        }
        if (this.currentView === 'study') {
          e.preventDefault();
          e.stopPropagation();
          this.exitStudySession('dashboard');
          return;
        }
      }

      // Lightbox keyboard navigation (must run before study-mode ArrowLeft/ArrowRight)
      const activeLightbox = document.getElementById('modal-lightbox');
      if (activeLightbox && (activeLightbox.classList.contains('show') || activeLightbox.classList.contains('active'))) {
        if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          e.stopPropagation();
          this.navigateLightbox(e.key === 'ArrowLeft' ? -1 : 1);
          return;
        }
      }

      // Keyboard navigation & Flashcard shortcuts (Guarded against inputs and open modals — Wave 2r P0-1)
      const isInput = e.target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable);
      const hasOpenModal = !!document.querySelector('.modal-overlay.show, .modal-overlay.active');
      if (!isInput && !hasOpenModal && this.currentView === 'study' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          this.prevStudyQuestion();
          return;
        }
        if (e.key === 'ArrowRight') {
          if (this.activeSession?.mode === 'flashcard') {
            const session = this.activeSession;
            const canGoForward = session.currentIndex < (session.cards.length - 1) ||
                                 (session.flashcardHistory && session.flashcardHistory[session.currentIndex] !== undefined);
            if (canGoForward) {
              e.preventDefault();
              this.nextFlashcardReview();
              return;
            }
          } else if (this.activeSession?.userAnswers?.[this.activeSession.currentIndex] !== undefined) {
            e.preventDefault();
            this.nextStudyQuestion();
            return;
          }
        }

        if (this.activeSession?.mode === 'flashcard') {
          if (e.code === 'Space') {
            const onCardRoleBtn = e.target && (e.target.id === 'active-flashcard' || (typeof e.target.closest === 'function' && e.target.closest('#active-flashcard')));
            if (!onCardRoleBtn) {
              e.preventDefault();
              this.flipFlashcard();
            }
          } else if (e.key === '1') {
            this.rateFlashcard(1);
          } else if (e.key === '2') {
            this.rateFlashcard(2);
          } else if (e.key === '3') {
            this.rateFlashcard(3);
          } else if (e.key === '4') {
            this.rateFlashcard(4);
          }
        }
      }
    });

    // Merged single passive scroll listener (cached topbar + debounced scroll pointer-freeze)
    let cachedTopbar = document.getElementById('app-topbar') || document.querySelector('.app-topbar');
    let isTopbarScrolled = false;
    let scrollTimer = null;
    let lastScrollTimerScheduleMs = 0;
    window.addEventListener('scroll', () => {
      if (!cachedTopbar || !cachedTopbar.isConnected) {
        cachedTopbar = document.getElementById('app-topbar') || document.querySelector('.app-topbar');
      }
      if (cachedTopbar) {
        const shouldScroll = window.scrollY > 8;
        if (shouldScroll !== isTopbarScrolled) {
          isTopbarScrolled = shouldScroll;
          cachedTopbar.classList.toggle('scrolled', shouldScroll);
        }
      }
      if (!document.body.classList.contains('is-scrolling')) {
        document.body.classList.add('is-scrolling');
      }
      const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      if (scrollTimer === null || (now - lastScrollTimerScheduleMs) >= 100) {
        lastScrollTimerScheduleMs = now;
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => {
          scrollTimer = null;
          document.body.classList.remove('is-scrolling');
        }, 280);
      }
    }, { passive: true });

    // Debounced adaptive options layout on resize (150ms)
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        const currentCardOpts = this.activeSession?.cards?.[this.activeSession.currentIndex]?.options || null;
        const studyOptions = document.getElementById('quiz-options-container');
        if (studyOptions && this.currentView === 'study') {
          this.adaptOptionsLayout(studyOptions, currentCardOpts);
        }
        const examOptions = document.getElementById('exam-options-container');
        if (examOptions && this.currentView === 'exam') {
          this.adaptOptionsLayout(examOptions, currentCardOpts);
        }
      }, 150);
    }, { passive: true });

    // Initialize desktop spotlight hover tracking (Stream 2)
    this.initSpotlightHover();

    // Initialize image paste handlers for card editing (Prompt 2c)
    this.initCardEditImagePaste();
  },

  // --- DYNAMIC SPOTLIGHT HOVER ENGINE (Stream 2 - Disabled in Phase 1l for 0% CPU & locked 144+ FPS) ---
  initSpotlightHover() {
    return;
    if (typeof window === 'undefined' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      return;
    }

    let activeTarget = null;
    let cachedRect = null;
    let rafId = null;
    let clientX = 0;
    let clientY = 0;

    const targetSelector = [
      '.deck-card',
      '.subject-group',
      '.stat-card',
      '.quiz-card',
      '.hero-card',
      '.glass-card',
      '.bank-card-item',
      '.study-mode-card',
      '.quiz-option-btn',
      '.btn-primary',
      '.btn-secondary',
      '.btn-brand',
      '.sidebar-nav-item',
      '.tab-item'
    ].join(', ');

    const invalidateRect = () => {
      cachedRect = null;
    };
    window.addEventListener('scroll', invalidateRect, { passive: true });
    window.addEventListener('resize', invalidateRect, { passive: true });

    const updateCoords = () => {
      rafId = null;
      if (!activeTarget) return;
      if (!cachedRect) {
        cachedRect = activeTarget.getBoundingClientRect();
      }
      const x = Math.round(clientX - cachedRect.left);
      const y = Math.round(clientY - cachedRect.top);
      activeTarget.style.setProperty('--mx', `${x}px`);
      activeTarget.style.setProperty('--my', `${y}px`);
    };

    document.addEventListener('pointermove', (e) => {
      const match = e.target.closest(targetSelector);
      if (!match) {
        if (activeTarget) {
          activeTarget = null;
          cachedRect = null;
        }
        return;
      }

      if (match !== activeTarget) {
        activeTarget = match;
        cachedRect = activeTarget.getBoundingClientRect();
      }

      clientX = e.clientX;
      clientY = e.clientY;

      if (!rafId) {
        rafId = requestAnimationFrame(updateCoords);
      }
    }, { passive: true });
  },

  // --- GLOBAL STATS & STREAK ---
  async updateGlobalStats(cachedStreak, cachedDueCount) {
    const streakData = (cachedStreak !== undefined && cachedStreak !== null)
      ? cachedStreak
      : await db.getMeta('streak', { count: 0 });
    const streakDisplay = document.getElementById('global-streak-count');
    if (streakDisplay) streakDisplay.textContent = streakData.count;

    const dueCount = (cachedDueCount !== undefined && cachedDueCount !== null)
      ? cachedDueCount
      : (await db.getDueCards()).length;
    const dueBadges = document.querySelectorAll('.due-count-badge');
    dueBadges.forEach(badge => {
      badge.textContent = dueCount;
      badge.style.display = dueCount > 0 ? 'inline-block' : 'none';
    });
  },

  // --- RANDOM QUOTE GENERATOR (ROUND 15) ---
  defaultQuotes: [
    "if the enemy can predict your next move then **dont move**",
    "khi bạn muốn từ bỏ hãy nhớ lại lý do vì sao bạn **bắt đầu**",
    "kỷ luật là cầu nối giữa **mục tiêu** và **thành tựu**",
    "học không phải để hơn người khác mà là để **hơn chính mình hôm qua**",
    "bước chậm không thành vấn đề miễn là bạn **không dừng lại**",
    "thành công không phải đích đến mà là **hành trình nỗ lực mỗi ngày**"
  ],

  updateHeroQuote() {
    const heroTitle = document.getElementById('hero-title') || document.querySelector('.hero-title');
    if (!heroTitle) return;

    let quotesList = (window.QUOTES && Array.isArray(window.QUOTES) && window.QUOTES.length > 0)
      ? window.QUOTES
      : this.defaultQuotes;

    if (!quotesList || !Array.isArray(quotesList) || quotesList.length === 0) {
      quotesList = ["if the enemy can predict your next move then **dont move**"];
    }

    let selectedQuote = quotesList[0];

    if (quotesList.length > 1) {
      let lastIdx = -1;
      try {
        const savedIdx = localStorage.getItem('mindsparks_last_quote_idx');
        if (savedIdx !== null && !isNaN(parseInt(savedIdx, 10))) {
          lastIdx = parseInt(savedIdx, 10);
        }
      } catch (e) {
        // Safe localStorage access
      }

      // Build available candidate pool excluding the previously displayed quote
      const availableIndices = [];
      for (let i = 0; i < quotesList.length; i++) {
        if (i !== lastIdx) {
          availableIndices.push(i);
        }
      }

      const pool = availableIndices.length > 0 ? availableIndices : quotesList.map((_, i) => i);
      const chosenIdx = pool[Math.floor(Math.random() * pool.length)];

      try {
        localStorage.setItem('mindsparks_last_quote_idx', String(chosenIdx));
      } catch (e) {}

      selectedQuote = quotesList[chosenIdx];
    }

    // Dynamic responsive font size clamp based on quote length
    const cleanLength = String(selectedQuote).replace(/\*\*/g, '').trim().length;
    let responsiveFontSize = 'clamp(2.5rem, 5.8vw, 4.4rem)';
    if (cleanLength <= 32) {
      responsiveFontSize = 'clamp(3.0rem, 7.0vw, 5.4rem)';
    } else if (cleanLength <= 60) {
      responsiveFontSize = 'clamp(2.6rem, 6.0vw, 4.6rem)';
    } else if (cleanLength <= 90) {
      responsiveFontSize = 'clamp(2.2rem, 4.8vw, 3.8rem)';
    } else {
      responsiveFontSize = 'clamp(1.85rem, 3.8vw, 3.0rem)';
    }
    heroTitle.style.fontSize = responsiveFontSize;

    // Parse **...** syntax into solid colored accent and main spans
    heroTitle.innerHTML = this.formatQuoteHtml(selectedQuote);
  },

  formatQuoteHtml(rawQuote) {
    if (!rawQuote || typeof rawQuote !== 'string') {
      rawQuote = 'TÔI **NGU** BẠN CŨNG THẾ';
    }

    const caseMode = (typeof window !== 'undefined' && window.QUOTE_CASE_MODE) ? window.QUOTE_CASE_MODE : 'sentence';
    let processed = rawQuote;
    if (caseMode === 'lowercase') {
      processed = processed.toLowerCase();
    } else if (caseMode === 'sentence') {
      const lower = processed.toLowerCase();
      let capitalized = false;
      processed = lower.replace(/\p{L}/u, match => {
        if (!capitalized) {
          capitalized = true;
          return match.toUpperCase();
        }
        return match;
      });
    }

    const parts = processed.split(/(\*\*[^*]+\*\*)/g);
    let html = '';

    parts.forEach(part => {
      if (!part) return;
      if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
        const accent = part.slice(2, -2);
        html += `<span class="hero-title-accent">${this._escapeHtml(accent)}</span>`;
      } else {
        html += `<span class="hero-title-main">${this._escapeHtml(part)}</span>`;
      }
    });

    return html || `<span class="hero-title-main">${this._escapeHtml(processed)}</span>`;
  },

  currentDashboardSubjectFilter: 'all',

  async filterDashboardDecks(subjectId) {
    this.currentDashboardSubjectFilter = subjectId || 'all';
    await this.renderDashboard();
  },

  // --- DASHBOARD VIEW ---
  async renderDashboard() {
    if (!this._renderSeq) this._renderSeq = { dashboard: 0, decks: 0, bank: 0, stats: 0 };
    const seq = ++this._renderSeq.dashboard;
    const startRev = (typeof db !== 'undefined' && db && db.revision) ? db.revision : 1;

    this.updateHeroQuote();

    // 1b Performance Overhaul: Parallelize IndexedDB queries
    const [subjects, decks, allCards, streakData, dailyGoal, logs] = await Promise.all([
      db.getAllSubjects(),
      db.getAllDecks(),
      db.getAllCards(),
      db.getMeta('streak', { count: 0 }),
      db.getMeta('dailyGoal', 20),
      db.getRecentLogs(200)
    ]);
    if (seq !== this._renderSeq.dashboard) return;

    const nowTs = Date.now();
    let dueCardsCount = 0;
    let masteredCount = 0;
    let nonLapsedCount = 0;
    let learnedCount = 0;
    const cardsByDeckMap = new Map(); // deckId -> { count: number, due: number }

    for (let i = 0; i < allCards.length; i++) {
      const c = allCards[i];
      const isDue = !c.srs?.dueDate || c.srs.dueDate <= nowTs;
      if (isDue) dueCardsCount++;
      if (c.srs?.state === 'mastered') masteredCount++;
      const reps = c.srs ? (c.srs.repetition ?? c.srs.repetitions ?? 0) : 0;
      if (reps > 0 || (c.stats && c.stats.reviewsCount > 0)) {
        learnedCount++;
        if (c.srs?.state !== 'learning' && c.srs?.state !== 'lapsed') {
          nonLapsedCount++;
        }
      }
      if (c.deckId) {
        let stat = cardsByDeckMap.get(c.deckId);
        if (!stat) {
          stat = { count: 0, due: 0 };
          cardsByDeckMap.set(c.deckId, stat);
        }
        stat.count++;
        if (isDue) stat.due++;
      }
    }
    await this.updateGlobalStats(streakData, dueCardsCount);
    if (seq !== this._renderSeq.dashboard) return;

    // Build subjects lookup map
    const subjectsMap = {};
    (subjects || []).forEach(s => { subjectsMap[s.id] = s; });

    // Single-pass Map for log counts by date (O(N) instead of O(7 * N))
    const todayStr = new Date().toISOString().slice(0, 10);
    const logsByDate = new Map();
    for (let i = 0; i < logs.length; i++) {
      const l = logs[i];
      if (l && l.timestamp) {
        const dateKey = new Date(l.timestamp).toISOString().slice(0, 10);
        logsByDate.set(dateKey, (logsByDate.get(dateKey) || 0) + 1);
      }
    }
    const todayReviews = logsByDate.get(todayStr) || 0;

    // Daily Goal Radial Progress & Battery Update
    const goalRatio = Math.min(1, Math.max(0, todayReviews / Math.max(1, dailyGoal)));
    const pctVal = Math.round(goalRatio * 100);

    const radialContainer = document.getElementById('dashboard-radial-container');
    const radialBar = document.getElementById('daily-radial-bar');
    const radialPct = document.getElementById('daily-radial-pct');
    const radialCount = document.getElementById('daily-radial-count');

    if (radialPct) radialPct.textContent = `${pctVal}%`;
    if (radialCount) radialCount.textContent = `${todayReviews} / ${dailyGoal} câu`;
    if (radialBar) {
      const circ = 251.32;
      const offset = circ * (1 - goalRatio);
      radialBar.style.strokeDashoffset = offset;
    }
    if (radialContainer) {
      if (pctVal >= 100) radialContainer.classList.add('goal-reached');
      else radialContainer.classList.remove('goal-reached');
    }

    // Update battery container for test suite compatibility & segmented blocks
    const batteryContainer = document.getElementById('dashboard-battery-container');
    const batteryPct = document.getElementById('dashboard-battery-pct');
    const batteryFill = document.getElementById('dashboard-battery-fill');
    const batterySub = document.getElementById('dashboard-battery-sub');
    if (batteryPct) batteryPct.textContent = `${pctVal}%`;
    if (batteryFill) batteryFill.style.width = `${pctVal}%`;
    if (batterySub) batterySub.textContent = `${todayReviews} / ${dailyGoal} câu`;
    if (batteryContainer) {
      if (pctVal >= 100) batteryContainer.classList.add('charged');
      else batteryContainer.classList.remove('charged');

      const activeSegs = Math.round((pctVal / 100) * 10);
      const segs = batteryContainer.querySelectorAll('.pixel-battery-segment');
      segs.forEach((s, idx) => {
        const isActive = (idx + 1) <= activeSegs;
        s.classList.toggle('active', isActive);
        s.classList.toggle('high', isActive && (idx + 1) >= 8);
      });
    }

    // SM-2 Memory Retention Radar
    let retentionPct = 96;
    if (learnedCount > 0) {
      retentionPct = Math.round((nonLapsedCount / learnedCount) * 100);
      retentionPct = Math.min(99, Math.max(75, retentionPct));
    }
    const elRetentionPct = document.getElementById('dashboard-retention-pct');
    const elRetentionFill = document.getElementById('dashboard-retention-fill');
    const elRetentionStatus = document.getElementById('dashboard-retention-status');
    if (elRetentionPct) elRetentionPct.textContent = `${retentionPct}%`;
    if (elRetentionFill) elRetentionFill.style.width = `${retentionPct}%`;
    if (elRetentionStatus) {
      if (retentionPct >= 90) elRetentionStatus.textContent = 'Tối ưu (Optimal)';
      else if (retentionPct >= 80) elRetentionStatus.textContent = 'Ổn định (Good)';
      else elRetentionStatus.textContent = 'Cần củng cố (Review Due)';
    }

    // Mini Heatmap 7 Ngày (Last 7 Days - O(1) lookups via logsByDate)
    const miniHeatmapEl = document.getElementById('mini-heatmap-days');
    if (miniHeatmapEl) {
      const dayNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
      const now = new Date();
      const dots = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(now.getDate() - i);
        const dateStr = d.toISOString().slice(0, 10);
        const isToday = (i === 0);
        const dayReviewCount = logsByDate.get(dateStr) || 0;
        const isActive = dayReviewCount > 0 || (isToday && todayReviews > 0);
        const dayLabel = dayNames[d.getDay()];
        const dotTitle = isToday ? `Hôm nay: ${todayReviews} câu` : `${dateStr}: ${dayReviewCount} câu`;
        dots.push(`<div class="mini-day-dot ${isActive ? 'active' : ''} ${isToday ? 'today' : ''}" title="${dotTitle}"><span class="day-dot-label">${dayLabel}</span></div>`);
      }
      miniHeatmapEl.innerHTML = dots.join('');
    }

    // Stats Grid
    const elTotalCards = document.getElementById('stat-total-cards');
    if (elTotalCards) elTotalCards.textContent = allCards.length;

    const elDueToday = document.getElementById('stat-due-today');
    if (elDueToday) elDueToday.textContent = dueCardsCount;

    const elMastered = document.getElementById('stat-mastered-cards');
    if (elMastered) elMastered.textContent = masteredCount;

    const elStreakDays = document.getElementById('stat-streak-days');
    if (elStreakDays) elStreakDays.textContent = `${streakData.count} ngày`;

    // Render Quick Subject Filters (Prompt 1b)
    const filterContainer = document.getElementById('dashboard-subject-filters');
    if (filterContainer && subjects.length > 0) {
      const currentFilter = this.currentDashboardSubjectFilter || 'all';
      let filterHtml = `
        <button type="button" class="dashboard-subject-pill ${currentFilter === 'all' ? 'active' : ''}" onclick="App.filterDashboardDecks('all')">
          <span>${this.getMonoSvg('globe')} Tất cả môn</span>
          <span style="opacity: 0.75; font-size: 0.75rem;">(${decks.length})</span>
        </button>
      `;

      // Count decks per subject
      const deckCountBySubj = {};
      decks.forEach(d => {
        const sId = d.subjectId || 'subj_unassigned';
        deckCountBySubj[sId] = (deckCountBySubj[sId] || 0) + 1;
      });

      subjects.forEach(s => {
        const count = deckCountBySubj[s.id] || 0;
        if (count > 0) {
          const isActive = currentFilter === s.id;
          filterHtml += `
            <button type="button" class="dashboard-subject-pill ${isActive ? 'active' : ''}" onclick="App.filterDashboardDecks('${this._escapeJsAttr(s.id)}')">
              <span>${this.renderSubjectIcon(s.icon)} ${this._escapeHtml(s.name)}</span>
              <span style="opacity: 0.75; font-size: 0.75rem;">(${count})</span>
            </button>
          `;
        }
      });
      filterContainer.innerHTML = filterHtml;
    }

    // Render Decks (filtered or top 6)
    const grid = document.getElementById('dashboard-decks-grid');
    if (grid) {
      if (decks.length === 0) {
        grid.innerHTML = this.renderEmptyState({
          icon: 'cards',
          title: 'Chưa có bộ câu hỏi nào',
          desc: 'Dán câu hỏi từ AI hoặc nhập từ LMS để bắt đầu ôn tập ngay.',
          actions: [{ label: '+ Dán câu hỏi từ AI ngay', onclick: "App.navigateTo('import')", variant: 'primary' }],
          extraClass: 'empty-state--grid-full'
        });
      } else {
        const currentFilter = this.currentDashboardSubjectFilter || 'all';
        const displayDecks = currentFilter === 'all'
          ? decks.slice(0, 6)
          : decks.filter(d => (d.subjectId || 'subj_unassigned') === currentFilter);

        if (displayDecks.length === 0) {
          grid.innerHTML = this.renderEmptyState({
            icon: 'folder',
            title: 'Chưa có bộ câu hỏi nào thuộc môn này',
            desc: 'Chuyển về tất cả môn hoặc thêm bộ câu hỏi mới vào môn này.',
            actions: [{ label: 'Xem tất cả môn', onclick: "App.filterDashboardDecks('all')", variant: 'secondary btn-sm' }],
            compact: true,
            extraClass: 'empty-state--grid-full'
          });
        } else {
          let html = '';
          for (const deck of displayDecks) {
            const stat = cardsByDeckMap.get(deck.id) || { count: 0, due: 0 };
            const subj = subjectsMap[deck.subjectId] || subjectsMap['subj_unassigned'] || { name: 'Chưa phân loại', icon: 'book', color: '#a855f7' };
            html += this._createDeckCardHtml(deck, stat.count, stat.due, subj);
          }
          grid.innerHTML = html;
        }
      }
    }
    this.observeUnrevealedItems();
    if (seq === this._renderSeq.dashboard) {
      if (this._viewRendered) this._viewRendered.dashboard = true;
      if (this._renderedViewRevision) this._renderedViewRevision.dashboard = startRev;
    }
  },

  _createDeckCardHtml(deck, totalCards, dueCards, subject = null, options = {}) {
    const subjName = subject?.name || 'Chưa phân loại';
    const hasDesc = deck.description && deck.description.trim() && deck.description.trim() !== 'Không có mô tả';
    const safeDeckIdAttr = this._escapeHtml(deck.id);
    const safeDeckIdJs = this._escapeJsAttr(deck.id);
    return `
      <div class="deck-card" data-deck-id="${safeDeckIdAttr}">
        <div>
          <div class="deck-header">
            <h3 class="deck-name">${this._escapeHtml(deck.name)}</h3>
            <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
              <span class="deck-subject-badge"><span class="deck-subject-icon">${this.renderSubjectIcon(subject?.icon)}</span> <span class="deck-subject-name">${this._escapeHtml(subjName)}</span></span>
              ${options.showDelete ? `
                <button class="icon-btn deck-delete-btn" title="Xóa bộ thẻ" onclick="event.stopPropagation(); App.confirmDeleteDeck('${safeDeckIdJs}', event)" aria-label="Xóa bộ thẻ">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
              ` : ''}
            </div>
          </div>
          ${hasDesc ? `<p class="deck-desc">${this._escapeHtml(deck.description)}</p>` : ''}
        </div>
        <div>
          <div class="deck-meta">
            <span><strong>${totalCards}</strong> câu hỏi</span>
            <span class="deck-meta-dot">•</span>
            <span class="${dueCards > 0 ? 'due-highlight' : ''}"><strong>${dueCards}</strong> cần ôn</span>
          </div>
          <div class="deck-actions">
            <button class="btn btn-primary btn-deck-study" onclick="App.startSession('${safeDeckIdJs}', 'srs')">
              Ôn tập
            </button>
            <button class="btn btn-secondary" onclick="App.startSession('${safeDeckIdJs}', 'flashcard')">
              Lật thẻ
            </button>
            <button class="btn btn-secondary" onclick="App.openExamModal('${safeDeckIdJs}')">
              Thi thử
            </button>
            <button class="btn btn-secondary" onclick="App.openAddCardModal('${safeDeckIdJs}')">
              Thêm câu
            </button>
            <button class="btn btn-secondary" title="Đặt lại tiến trình học về ban đầu" onclick="App.confirmResetDeckProgress('${safeDeckIdJs}')">
              Đặt lại
            </button>
          </div>
        </div>
      </div>
    `;
  },

  _selectedDecksSubjectId: 'all',
  _decksSearchQuery: '',

  filterDecksBySubject(subjId) {
    if (this._selectedDecksSubjectId === subjId) {
      this._selectedDecksSubjectId = 'all';
    } else {
      this._selectedDecksSubjectId = subjId;
      if (subjId !== 'all') {
        this.collapsedSubjectIds.delete(subjId);
      }
    }
    this.renderDecks();
    if (subjId !== 'all') {
      setTimeout(() => {
        const groupEl = Array.from(document.querySelectorAll('.subject-group'))
          .find(el => el.getAttribute('data-subject-id') === String(subjId));
        if (groupEl) groupEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 50);
    }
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

  // --- DECKS VIEW (GROUPED BY SUBJECT) ---
  async renderDecks() {
    if (this._decksSearchDebounceTimer) {
      clearTimeout(this._decksSearchDebounceTimer);
      this._decksSearchDebounceTimer = null;
    }
    if (!this._renderSeq) this._renderSeq = { dashboard: 0, decks: 0, bank: 0, stats: 0 };
    const seq = ++this._renderSeq.decks;
    const startRev = (typeof db !== 'undefined' && db && db.revision) ? db.revision : 1;

    // Prompt 1m Mục 7: Preserve search input focus & cursor range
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
          <button type="button" class="subject-jump-pill ${activeSubj === 'all' ? 'active' : ''}" onclick="App.filterDecksBySubject('all')">
            <span>Tất cả môn</span>
            <span class="jump-pill-badge">${totalAll}</span>
          </button>
        `;
        for (const s of summaries) {
          if (s.id === 'subj_unassigned' && (!s.decks || s.decks.length === 0)) continue;
          const isActive = activeSubj === s.id;
          pillsHtml += `
            <button type="button" class="subject-jump-pill ${isActive ? 'active' : ''}" onclick="App.filterDecksBySubject('${this._escapeJsAttr(s.id)}')">
              <span class="mono-emoji">${this.renderSubjectIcon(s.icon)}</span>
              <span>${this._escapeHtml(s.name)}</span>
              <span class="jump-pill-badge">${s.decks?.length || 0}</span>
            </button>
          `;
        }

        const existingInput = quickbar.querySelector('#decks-search-quick');
        const scrollArea = quickbar.querySelector('.quickbar-scroll');

        if (existingInput && scrollArea) {
          // Input is already in DOM: preserve it to never drop focus/keystrokes
          scrollArea.innerHTML = pillsHtml;
          if (document.activeElement !== existingInput && existingInput.value !== (this._decksSearchQuery || '')) {
            existingInput.value = this._decksSearchQuery || '';
          }
        } else {
          // Initial build of quickbar DOM
          quickbar.innerHTML = `
            <div class="quickbar-scroll">
              ${pillsHtml}
            </div>
            <div class="quickbar-search-wrap">
              <input type="text" id="decks-search-quick" class="quickbar-search-input" placeholder="Lọc nhanh môn / bộ thẻ..." value="${this._escapeHtml(this._decksSearchQuery || '')}" oninput="App.onDecksSearchInput(this.value)">
            </div>
          `;
        }
      }
    }

    // Apply quickbar filter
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
      container.innerHTML = this.renderEmptyState({
        icon: 'cards',
        title: 'Chưa có bộ thẻ nào',
        desc: 'Dán câu hỏi do AI tạo hoặc nhập từ LMS để bắt đầu học ngay.',
        actions: [
          { label: '+ Tạo hoặc Dán Thẻ Mới', onclick: "App.navigateTo('import')", variant: 'primary' },
          { label: 'Môn học mới', onclick: 'App.openCreateSubjectModal()', variant: 'secondary' }
        ]
      });
      if (seq === this._renderSeq.decks) {
        if (this._viewRendered) this._viewRendered.decks = true;
        if (this._renderedViewRevision) this._renderedViewRevision.decks = startRev;
      }
      return;
    }

    let html = '';
    for (const rawSubj of summaries) {
      // Don't render empty default unassigned group if user has no unassigned decks and other subjects exist
      if (rawSubj.id === 'subj_unassigned' && rawSubj.decks.length === 0 && summaries.length > 1) {
        continue;
      }

      const isCollapsed = this.collapsedSubjectIds.has(rawSubj.id);
      const safeSubjIdJs = this._escapeJsAttr(rawSubj.id);
      const s = { ...rawSubj, id: this._escapeHtml(rawSubj.id) };

      html += `
        <div class="subject-group" data-subject-id="${s.id}">
          <div class="subject-group-header" role="button" tabindex="0" aria-expanded="${!isCollapsed ? 'true' : 'false'}" aria-controls="subject-body-${s.id}" onclick="App.toggleSubjectCollapse('${safeSubjIdJs}')">
            <div class="subject-group-title">
              <span class="subject-icon">${this.renderSubjectIcon(s.icon)}</span>
              <span class="subject-name">${this._escapeHtml(s.name)}</span>
              <span class="subject-badge">${s.decksCount} bộ thẻ</span>
              <span class="subject-badge">${s.totalCards} câu</span>
              <span class="subject-badge" style="color: var(--accent); border-color: var(--accent-border);">${s.dueCards} cần ôn</span>
            </div>
            <div class="subject-group-actions" onclick="event.stopPropagation()">
              ${s.totalCards > 0 ? `
                <button class="btn btn-sm btn-primary" onclick="App.startSubjectSession('${safeSubjIdJs}', 'srs')" title="Ôn tập toàn bộ môn này">
                  ${this.getMonoSvg('target')} Ôn cả môn
                </button>
              ` : ''}
              <button class="btn btn-sm btn-secondary" onclick="App.openManageSubjectModal('${safeSubjIdJs}')" title="Chỉnh sửa hoặc xóa môn">
                ${this.getMonoSvg('settings')} Quản lý
              </button>
              <button type="button" class="icon-btn subject-collapse-btn" onclick="App.toggleSubjectCollapse('${safeSubjIdJs}')" title="Thu gọn / Mở rộng" aria-label="${isCollapsed ? 'Mở rộng nhóm môn học' : 'Thu gọn nhóm môn học'}" style="width: 28px; height: 28px;">
                ${this.getMonoSvg(isCollapsed ? 'chevron-right' : 'chevron-down', 'mono-icon')}
              </button>
            </div>
          </div>
          <div class="subject-group-body ${isCollapsed ? 'collapsed' : ''}" id="subject-body-${s.id}" style="${isCollapsed ? 'display: none;' : ''}">
      `;

      if (s.decks.length === 0) {
        html += this.renderEmptyState({
          icon: 'folder',
          title: 'Chưa có bộ thẻ nào trong môn này',
          desc: 'Thêm bộ câu hỏi vào môn để bắt đầu ôn tập.',
          actions: [{ label: '+ Thêm bộ thẻ vào môn', onclick: `App.navigateTo('import', { subjectId: '${safeSubjIdJs}' })`, variant: 'secondary btn-sm' }],
          compact: true
        });
      } else {
        html += '<div class="decks-grid">';
        for (const item of s.decks) {
          html += this._createDeckCardHtml(item.deck, item.count, item.due, rawSubj, { showDelete: true });
        }
        html += '</div>';
      }

      html += `
          </div>
        </div>
      `;
    }

    container.innerHTML = html;
    this.observeUnrevealedItems();

    // Prompt 1m Mục 7: Restore focus and selection range if search was focused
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

    // Tạo hoặc mở Modal xác nhận xóa chuẩn Liquid Glass (thay cho window.confirm bị chặn)
    let modal = document.getElementById('modal-confirm-delete-deck');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal-confirm-delete-deck';
      modal.className = 'modal-overlay';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'modal-confirm-delete-deck-title');
      modal.innerHTML = `
        <div class="modal-box" tabindex="-1" style="max-width: 440px; padding: 24px;">
          <div class="modal-header" style="margin-bottom: 12px;">
            <h3 id="modal-confirm-delete-deck-title" class="modal-title" style="font-size: 1.15rem; font-weight: 800;">Xác nhận xóa bộ thẻ</h3>
            <button type="button" class="icon-btn modal-close" aria-label="Đóng" onclick="App._closeModal(document.getElementById('modal-confirm-delete-deck'))">✕</button>
          </div>
          <div class="modal-body" style="padding: 8px 0 20px 0;">
            <p id="confirm-delete-deck-msg" style="font-size: 0.96rem; line-height: 1.6; color: var(--text-secondary);"></p>
          </div>
          <div class="modal-footer" style="display: flex; justify-content: flex-end; gap: 10px;">
            <button type="button" class="btn btn-secondary" onclick="App._closeModal(document.getElementById('modal-confirm-delete-deck'))">Hủy</button>
            <button type="button" id="btn-execute-delete-deck" class="btn btn-primary" style="background: #ef4444 !important; border-color: #ef4444 !important; color: #ffffff !important;">Xóa vĩnh viễn</button>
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
    if (this._renderedViewRevision) {
      this._renderedViewRevision = { dashboard: 0, decks: 0, bank: 0, stats: 0 };
    }
    // Xóa ngay thẻ trên DOM để phản hồi tức thì
    document.querySelectorAll(`.deck-card[data-deck-id="${deckId}"]`).forEach(el => el.remove());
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
      const header = body.parentElement?.querySelector('.subject-group-header');
      if (header) header.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
      const btn = body.parentElement?.querySelector('.subject-collapse-btn');
      if (btn) {
        btn.innerHTML = this.getMonoSvg(isCollapsed ? 'chevron-right' : 'chevron-down', 'mono-icon');
        btn.setAttribute('aria-label', isCollapsed ? 'Mở rộng nhóm môn học' : 'Thu gọn nhóm môn học');
      }
    }
  },

  async startSubjectSession(subjectId = null, mode = 'srs') {
    const targetSubjId = subjectId || this.activeDeckSubjectFilter || 'all';
    let subjectName = 'Tất cả môn học';
    if (targetSubjId === 'subj_unassigned') {
      subjectName = 'Chưa phân loại';
    } else if (targetSubjId !== 'all') {
      const subjObj = await db.getSubject(targetSubjId);
      if (subjObj) subjectName = subjObj.name;
    }

    const pickerModal = document.getElementById('modal-topic-picker');
    if (pickerModal) this._closeModal(pickerModal);

    let sessionCards = await db.getDueCards(null, targetSubjId === 'all' ? null : targetSubjId);
    let title = `Ôn Tập Môn: ${subjectName}`;
    if (!sessionCards || sessionCards.length === 0) {
      sessionCards = await db.getCardsBySubject(targetSubjId);
      title = `Luyện Tập Môn: ${subjectName}`;
    }
    if (!sessionCards || sessionCards.length === 0) {
      this.showToast(`Môn "${subjectName}" hiện chưa có câu hỏi nào để ôn tập.`, 'warning');
      return;
    }

    const blindMode = mode === 'blind';
    if (mode !== 'mistakes' && mode !== 'sprint') {
      this._shuffleArray(sessionCards);
    }
    this.activeSession = {
      mode: mode,
      subjectId: targetSubjId,
      deckId: null,
      title: title,
      cards: sessionCards,
      currentIndex: 0,
      score: 0,
      correctCount: 0,
      incorrectCount: 0,
      blindMode: blindMode,
      blindRevealed: false,
      userAnswers: {},
      answeredList: [],
      startTime: Date.now(),
      timerRemaining: null
    };

    this.saveActiveSessionState();
    this.navigateTo('study');
  },

  async startSession(deckId, mode = 'srs', options = {}) {
    // Nếu gọi mode 'topic' mà chưa truyền danh sách chương/chủ đề -> Mở ngay Modal Chọn Môn & Chương! (Prompt 1i Mục 1.1)
    if (mode === 'topic' && (!options || !Array.isArray(options.topics) || options.topics.length === 0)) {
      return this.openTopicPickerModal(deckId, options?.subjectId || null);
    }

    let cards = [];
    let title = 'Ôn Tập';
    let blindMode = options.blindMode || (mode === 'blind');

    if (mode === 'free') {
      // 1. Luyện tập tự do: Random toàn bộ câu hỏi
      if (deckId) {
        cards = await db.getCardsByDeck(deckId);
      } else if (options.subjectId) {
        cards = await db.getCardsBySubject(options.subjectId);
      } else {
        cards = await db.getAllCards();
      }
      title = '1. Luyện Tập Tự Do';
    } else if (mode === 'mistakes') {
      // 2. Ôn lại câu sai: Ưu tiên câu sai gần nhất hoặc sai nhiều lần
      cards = await db.getMistakeCards(deckId, 50, options.subjectId);
      title = '2. Ôn Lại Câu Hay Sai';
      if (cards.length === 0) {
        this.showToast('Bạn chưa có câu trả lời sai nào! Hãy làm một bài luyện tập trước nhé.', 'info');
        cards = deckId ? await db.getCardsByDeck(deckId) : (options.subjectId ? await db.getCardsBySubject(options.subjectId) : await db.getAllCards());
      }
    } else if (mode === 'srs') {
      // 3. Spaced Repetition SM-2: Thẻ đến hạn
      cards = await db.getDueCards(deckId, options.subjectId);
      if (cards.length === 0) {
        cards = deckId ? await db.getCardsByDeck(deckId) : (options.subjectId ? await db.getCardsBySubject(options.subjectId) : await db.getAllCards());
        title = '3. Luyện Tập Tự Do (Không có câu đến hạn hôm nay)';
      } else {
        title = '3. Lặp Lại Ngắt Quãng (SM-2)';
      }
    } else if (mode === 'topic') {
      // 5. Ôn theo Môn & Chương
      const topics = options.topics || [];
      cards = await db.getCardsByTopics(topics, deckId, options.subjectId);
      if ((!cards || cards.length === 0) && options.subjectId) {
        cards = await db.getCardsBySubject(options.subjectId);
      }
      if (!cards || cards.length === 0) {
        cards = await db.getAllCards();
      }
      title = topics.length > 0 ? `5. Ôn Theo Chương: ${topics.join(', ')}` : '5. Ôn Theo Môn & Chương';
    } else if (mode === 'blind') {
      // 6. Đoán trước khi xem đáp án: Ẩn các lựa chọn trước
      cards = deckId ? await db.getCardsByDeck(deckId) : (options.subjectId ? await db.getCardsBySubject(options.subjectId) : await db.getAllCards());
      title = '6. Đoán Trước Khi Xem Đáp Án (Active Recall)';
      blindMode = true;
    } else if (mode === 'sprint') {
      // 7. Ôn nước rút: Tự động gom N câu từ các chủ đề yếu nhất
      const count = options.count || 15;
      cards = await db.getSprintCards(count, deckId, options.subjectId);
      title = `7. Ôn Nước Rút (${cards.length} câu chủ đề yếu nhất)`;
    } else if (mode === 'flashcard') {
      cards = deckId ? await db.getCardsByDeck(deckId) : (options.subjectId ? await db.getCardsBySubject(options.subjectId) : await db.getAllCards());
      title = 'Thẻ Ghi Nhớ Flashcard';
    }

    if (!cards || cards.length === 0) {
      this.showToast('Không tìm thấy câu hỏi phù hợp để bắt đầu!', 'warning');
      return;
    }

    // Shuffle cards (except for mistakes mode which preserves mistake priority order)
    if (mode !== 'mistakes' && mode !== 'sprint') {
      this._shuffleArray(cards);
    }

    this.activeSession = {
      mode: mode,
      deckId: deckId,
      title: title,
      cards: cards,
      currentIndex: 0,
      score: 0,
      correctCount: 0,
      incorrectCount: 0,
      blindMode: blindMode,
      blindRevealed: false,
      userAnswers: {},
      answeredList: []
    };

    this.navigateTo('study');
  },

  renderActiveStudyCard() {
    const session = this.activeSession;
    if (!session || session.currentIndex >= session.cards.length) {
      this.completeSession();
      return;
    }

    const card = session.cards[session.currentIndex];
    const total = session.cards.length;
    const current = session.currentIndex + 1;

    // Reset blindRevealed for current card if not answered
    if (!session.userAnswers?.[session.currentIndex]) {
      session.blindRevealed = false;
    }

    // Clear previous timer and update action toolbar
    this.clearPerQuestionTimer();
    this.updateStudyCardActionsUI(card);
    this.startPerQuestionTimer();

    // Header info
    const titleEl = document.getElementById('study-session-title');
    if (titleEl) titleEl.textContent = session.title;

    const counterEl = document.getElementById('study-counter');
    if (counterEl) counterEl.textContent = `${current} / ${total}`;

    // Prev / Next button states (Prompt 1r Mục 5 & Prompt 1q Mục 6)
    const canGoPrev = session.currentIndex > 0;
    session.maxReachedIndex = Math.max(session.maxReachedIndex || 0, session.currentIndex);

    ['btn-quiz-card-prev', 'btn-quiz-prev', 'btn-flashcard-prev'].forEach(btnId => {
      const el = document.getElementById(btnId);
      if (el) {
        if (canGoPrev) {
          el.style.setProperty('display', 'inline-flex', 'important');
          el.style.pointerEvents = 'auto';
          el.disabled = false;
        } else {
          el.style.setProperty('display', 'none', 'important');
        }
      }
    });

    const fcNextBtn = document.getElementById('btn-flashcard-next');
    if (fcNextBtn) {
      const canGoForward = session.currentIndex < (session.cards.length - 1);
      if (canGoForward) {
        fcNextBtn.style.setProperty('display', 'inline-flex', 'important');
        fcNextBtn.style.pointerEvents = 'auto';
      } else {
        fcNextBtn.style.setProperty('display', 'none', 'important');
      }
    }

    // Auto reset scroll position to top (only for quiz mode, avoid disorienting user in flashcard mode)
    if (session.mode !== 'flashcard') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      const mainEl = document.querySelector('.app-main');
      if (mainEl) mainEl.scrollTop = 0;
    }

    // Study progress bar (Prompt 1s Item 4: current / total with !important and --study-progress-pct)
    const progressFill = document.getElementById('study-progress-fill');
    const ratio = total > 0 ? Math.max(0, Math.min(1, current / total)) : 0;
    const pctStr = `${(ratio * 100).toFixed(2)}%`;
    if (progressFill) {
      progressFill.style.setProperty('--study-progress-pct', pctStr);
      progressFill.style.setProperty('width', pctStr, 'important');
      progressFill.style.removeProperty('transform');
    }
    this.preloadNextCardMath(session);

    // Toggle Blind Recall Button state
    const blindBtn = document.getElementById('btn-toggle-blind');
    const blindLabel = document.getElementById('blind-status-label');
    if (blindBtn) {
      if (session.mode === 'flashcard') {
        blindBtn.style.display = 'none';
      } else {
        blindBtn.style.display = 'inline-flex';
        blindBtn.classList.toggle('active', session.blindMode);
        if (blindLabel) blindLabel.textContent = session.blindMode ? 'Bật' : 'Tắt';
      }
    }

    // Switch between Quiz UI and Flashcard UI with strict mutual exclusivity
    document.body.classList.toggle('flashcard-active', session.mode === 'flashcard');
    const quizArea = document.getElementById('study-quiz-area');
    const flashcardArea = document.getElementById('study-flashcard-area');
    const optionsContainer = document.getElementById('quiz-options-container');

    if (session.mode === 'flashcard') {
      if (quizArea) {
        quizArea.classList.add('hidden-mode');
        quizArea.style.setProperty('display', 'none', 'important');
      }
      if (optionsContainer) {
        // Unmount multiple-choice options completely so 0 option buttons exist in DOM
        optionsContainer.innerHTML = '';
      }
      if (flashcardArea) {
        flashcardArea.classList.remove('hidden-mode');
        flashcardArea.style.setProperty('display', 'flex', 'important');
      }
      this._renderFlashcardContent(card);
    } else {
      if (flashcardArea) {
        flashcardArea.classList.add('hidden-mode');
        flashcardArea.style.setProperty('display', 'none', 'important');
      }
      if (quizArea) {
        quizArea.classList.remove('hidden-mode');
        quizArea.style.setProperty('display', 'block', 'important');
      }
      this._renderQuizContent(card);
    }
  },

  // Multiple Choice Quiz Renderer
  _renderQuizContent(card) {
    const tagEl = document.getElementById('quiz-card-tag');
    const diff = this.normalizeDifficulty(card.difficulty);
    const diffLabel = diff === 'easy' ? 'Dễ' : diff === 'hard' ? 'Khó' : 'Trung bình';
    const cardRefCode = card.id ? `REF//MS-${card.id.toString().slice(-4).toUpperCase()}` : 'REF//MS-8X4';
    if (tagEl) {
      tagEl.innerHTML = `
        <span class="topic-badge">${this._escapeHtml(card.topic || card.tag || 'Chung')}</span>
        <span class="difficulty-badge difficulty-${diff}">● ${diffLabel}</span>
      `;
    }

    const qTextEl = document.getElementById('quiz-card-question');
    if (qTextEl) {
      qTextEl.innerHTML = this.formatRichText(card.question);
    }

    const qImgEl = document.getElementById('quiz-card-image');
    if (qImgEl) {
      const qImgs = this.getCardImages(card);
      if (qImgs.length > 0) {
        qImgEl.innerHTML = this.renderCardImagesHtml(qImgs, 'Hình câu hỏi', false);
        qImgEl.style.display = 'block';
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

    const answeredState = this.activeSession?.userAnswers?.[this.activeSession.currentIndex];
    const isAnswered = Boolean(answeredState);

    const veil = document.getElementById('quiz-blind-veil');
    const optionsContainer = document.getElementById('quiz-options-container');
    const numericContainer = document.getElementById('quiz-numeric-container');

    if (card.type === 'numeric') {
      if (veil) {
        veil.style.setProperty('display', 'none', 'important');
        veil.classList.add('hidden-mode');
      }
      if (optionsContainer) {
        optionsContainer.innerHTML = '';
        optionsContainer.style.setProperty('display', 'none', 'important');
        optionsContainer.classList.add('hidden-mode');
      }
      if (numericContainer) {
        numericContainer.style.display = 'block';
        const numInput = document.getElementById('quiz-numeric-input');
        const submitBtn = document.getElementById('btn-quiz-numeric-submit');
        const feedbackEl = document.getElementById('quiz-numeric-feedback');
        if (isAnswered) {
          if (numInput) {
            numInput.value = answeredState.userVal !== undefined ? answeredState.userVal : '';
            numInput.disabled = true;
          }
          if (submitBtn) submitBtn.disabled = true;
          if (feedbackEl) {
            feedbackEl.style.display = 'block';
            if (answeredState.isCorrect) {
              feedbackEl.className = 'numeric-feedback correct';
              feedbackEl.innerHTML = `Chính xác! Đáp án đúng: <b>${this._escapeHtml(card.correct_answer)}</b>`;
            } else {
              feedbackEl.className = 'numeric-feedback incorrect';
              feedbackEl.innerHTML = `Chưa chính xác. Bạn nhập: <i>${this._escapeHtml(answeredState.userVal || '')}</i>. Đáp án đúng: <b>${this._escapeHtml(card.correct_answer)}</b>`;
            }
          }
        } else {
          if (numInput) {
            numInput.value = '';
            numInput.disabled = false;
            numInput.focus();
          }
          if (submitBtn) submitBtn.disabled = false;
          if (feedbackEl) {
            feedbackEl.style.display = 'none';
            feedbackEl.innerHTML = '';
          }
        }
      }
    } else {
      if (numericContainer) numericContainer.style.display = 'none';

      // Conditional render: If blind mode is on, not answered, and user hasn't clicked reveal yet:
      // Only render panel Active Recall, completely unmount options block from DOM.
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
        // 1. Show Active Recall panel
        if (veil) {
          veil.style.setProperty('display', 'block', 'important');
          veil.classList.remove('hidden-mode');
        }
        // 2. Completely unmount / do not render options block into DOM
        if (optionsContainer) {
          optionsContainer.innerHTML = '';
          optionsContainer.style.setProperty('display', 'none', 'important');
          optionsContainer.classList.add('hidden-mode');
        }
      } else {
        // Hide Active Recall panel
        if (veil) {
          veil.style.setProperty('display', 'none', 'important');
          veil.classList.add('hidden-mode');
        }
        // Render options block into DOM
        this._renderOptionsBlock(card, answeredState);
      }
    }

    const expBox = document.getElementById('quiz-explanation-box');
    const fastNextBtn = document.getElementById('btn-quiz-fast-next');
    const cardNextBtn = document.getElementById('btn-quiz-card-next');
    const footerActions = document.querySelector('.quiz-footer-actions');
    const nextBtn = document.getElementById('btn-quiz-next');

    const isBlindActive = Boolean(this.activeSession?.blindMode);
    const isRevealed = Boolean(this.activeSession?.blindRevealed);
    const isBlindUnrevealed = isBlindActive && !isAnswered && !isRevealed;

    if (isAnswered) {
      if (expBox) expBox.style.removeProperty('display');
      if (footerActions) footerActions.style.removeProperty('display');
      const expText = document.getElementById('quiz-explanation-text');
      if (expBox && expText) {
        const letterMap = this.getOptionLetterMap(card);
        const exp = this.remapExplanationLetters(card.explanation || 'Không có giải thích thêm.', letterMap);
        expText.innerHTML = this.formatRichText(exp);
        expBox.classList.add('show');
      }
      if (fastNextBtn) {
        fastNextBtn.classList.add('show');
        fastNextBtn.style.display = 'inline-flex';
      }
      if (cardNextBtn) {
        cardNextBtn.classList.add('show');
        cardNextBtn.style.display = 'inline-flex';
        cardNextBtn.style.pointerEvents = 'auto';
        cardNextBtn.style.visibility = 'visible';
      }
      if (footerActions) footerActions.classList.add('show');
      if (nextBtn) {
        nextBtn.classList.add('show');
        nextBtn.style.visibility = 'visible';
        nextBtn.style.opacity = '1';
        nextBtn.style.pointerEvents = 'auto';
        nextBtn.style.display = 'inline-flex';
        nextBtn.focus({ preventScroll: true });
      }
    } else {
      // Hide explanation and next button without layout shift
      if (expBox) {
        expBox.classList.remove('show');
        if (isBlindUnrevealed) {
          expBox.style.setProperty('display', 'none', 'important');
        } else {
          expBox.style.removeProperty('display');
        }
      }

      if (fastNextBtn) {
        fastNextBtn.classList.remove('show');
        fastNextBtn.style.display = 'none';
      }

      if (cardNextBtn) {
        cardNextBtn.classList.remove('show');
        cardNextBtn.style.display = 'none';
      }

      if (footerActions) {
        const canGoPrev = (this.activeSession?.currentIndex || 0) > 0;
        if (canGoPrev && !isBlindUnrevealed) {
          footerActions.classList.add('show');
          footerActions.style.removeProperty('display');
        } else {
          footerActions.classList.remove('show');
          if (isBlindUnrevealed) {
            footerActions.style.setProperty('display', 'none', 'important');
          } else {
            footerActions.style.removeProperty('display');
          }
        }
      }

      if (nextBtn) {
        nextBtn.classList.remove('show');
        nextBtn.style.visibility = 'hidden';
        nextBtn.style.opacity = '0';
        nextBtn.style.pointerEvents = 'none';
        nextBtn.style.display = 'none';
      }
    }
  },

  // --- UNIFIED OPTION CLEANING & ADAPTIVE 2x2 LAYOUT ---
  // Single Source of Truth để xác định index đáp án đúng (0 = A, 1 = B, 2 = C, 3 = D)
  getCorrectOptionIndex(card) {
    if (!card || card.type === 'numeric') return -1;
    const opts = card.options || card.rawOptions || [];
    const letters = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

    const rawId = card.correct_option_id ?? card.correctOptionId ?? null;
    if (rawId !== null && rawId !== undefined && String(rawId).trim() !== '') {
      const targetId = String(rawId).trim().toLowerCase();
      const byObjId = opts.findIndex((o, idx) => {
        if (typeof o === 'object' && o !== null && o.id !== undefined) {
          return String(o.id).trim().toLowerCase() === targetId;
        }
        return letters[idx] === targetId;
      });
      if (byObjId !== -1) return byObjId;

      const letterIdx = letters.indexOf(targetId);
      if (letterIdx !== -1 && letterIdx < opts.length) return letterIdx;
    }

    if (typeof card.answerIndex === 'number' && card.answerIndex >= 0 && card.answerIndex < opts.length) {
      return card.answerIndex;
    }

    return 0;
  },

  // Normalize option text: strip leading "A. ", "B) ", "C: " ONLY when followed by whitespace
  // Never strip single-letter variables ("r – s", "r x s", "r U s") or functional dependency arrows ("A -> BC", "A-> B")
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

    // CHỈ bóc tiền tố nhãn trắc nghiệm nếu là chữ cái A-D theo sau bởi '.', ')' hoặc ':' VÀ khoảng trắng
    const prefixMatch = text.match(/^(?:[A-Da-d])[\.\)\:]\s+(.*)$/s);
    if (prefixMatch && prefixMatch[1].trim().length > 0) {
      text = prefixMatch[1].trim();
    }

    return { letter: fallbackLetter, cleanText: text };
  },

  // Lấy nội dung phương án thứ idx của card, ưu tiên lấy từ card.rawOptions (nếu sạch) để miễn nhiễm với lỗi cắt chuỗi cũ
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

    // Reset single-column class and scaled classes
    container.classList.remove('layout-single-column', 'quiz-options--single-col');
    container.querySelectorAll('.katex-scaled-down, .katex-scaled-down-1, .katex-scaled-down-2').forEach(el => {
      el.classList.remove('katex-scaled-down', 'katex-scaled-down-1', 'katex-scaled-down-2');
      el.style.removeProperty('font-size');
    });

    // CHỈ gán .quiz-options--single-col khi có ít nhất 1 đáp án chứa bảng Markdown hoặc ma trận rộng >= 3 cột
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
    }

    let shuffledList;
    if (session && session.cardShuffledOptions?.[session.currentIndex]) {
      shuffledList = session.cardShuffledOptions[session.currentIndex];
    } else {
      const originalOptions = card.options || [];
      const correctIdx = this.getCorrectOptionIndex(card);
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
          isCorrect: idx === correctIdx
        };
      });

      // Part C: Shuffle options randomly every time question is presented (Fisher-Yates)
      shuffledList = this.shuffleArray(prepared);
      if (session) {
        session.cardShuffledOptions[session.currentIndex] = shuffledList;
      }
    }

    const defaultLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const isAnswered = Boolean(answeredState);

    shuffledList.forEach((optObj, displayIdx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quiz-option-btn';
      btn.dataset.index = displayIdx;

      const { letter, cleanText } = this.cleanOptionText(optObj.text, displayIdx);
      const displayLetter = defaultLetters[displayIdx] || letter;
      const optImgHtml = optObj.image ? this.renderCardImageHtml(optObj.image, 'Đáp án ' + displayLetter, true) : '';

      btn.innerHTML = `
        <span class="quiz-option-letter select-none">${displayLetter}.</span>
        <div class="quiz-option-content">
          ${cleanText ? `<div class="quiz-option-text">${this.formatRichText(cleanText)}</div>` : ''}
          ${optImgHtml}
        </div>
      `;

      if (isAnswered) {
        btn.disabled = true;
        if (optObj.isCorrect) {
          btn.classList.add('correct');
        } else if (displayIdx === answeredState.selectedIdx && !answeredState.isCorrect) {
          btn.classList.add('incorrect');
        }
      } else {
        btn.onclick = () => this.handleQuizAnswer(displayIdx, optObj, card, shuffledList);
      }
      optionsContainer.appendChild(btn);
    });

    this.adaptOptionsLayout(optionsContainer, card.options);
  },

  revealBlindOptions() {
    if (!this.activeSession) return;
    this.activeSession.blindRevealed = true;

    const veil = document.getElementById('quiz-blind-veil');
    if (veil) {
      veil.style.setProperty('display', 'none', 'important');
      veil.classList.add('hidden-mode');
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

    // Check if current question is already answered
    const answeredState = this.activeSession.userAnswers?.[this.activeSession.currentIndex];
    if (answeredState) {
      // If already answered, do not veil or reset options! The answer state is preserved.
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
          veil.classList.remove('hidden-mode');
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
          veil.classList.add('hidden-mode');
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
      return; // Already answered, prevent duplicate submission
    }

    const inputEl = document.getElementById('quiz-numeric-input');
    const userVal = inputEl ? inputEl.value.trim() : '';
    if (!userVal) {
      this.showToast('Vui lòng nhập một giá trị số!', 'warning');
      if (inputEl) inputEl.focus();
      return;
    }

    const isCorrect = this.compareNumericAnswer(userVal, card.correct_answer);

    session.userAnswers[session.currentIndex] = {
      type: 'numeric',
      userVal: userVal,
      correctVal: card.correct_answer,
      isCorrect: isCorrect
    };

    this.clearPerQuestionTimer();

    // Play tactile sound
    if (isCorrect) {
      sounds.playCorrect();
      session.correctCount++;
    } else {
      sounds.playIncorrect();
      session.incorrectCount++;
    }

    if (inputEl) inputEl.disabled = true;
    const submitBtn = document.getElementById('btn-quiz-numeric-submit');
    if (submitBtn) submitBtn.disabled = true;

    const feedbackEl = document.getElementById('quiz-numeric-feedback');
    if (feedbackEl) {
      feedbackEl.style.display = 'block';
      if (isCorrect) {
        feedbackEl.className = 'numeric-feedback correct';
        feedbackEl.innerHTML = `Chính xác! Đáp án đúng: <b>${this._escapeHtml(card.correct_answer)}</b>`;
      } else {
        feedbackEl.className = 'numeric-feedback incorrect';
        feedbackEl.innerHTML = `Chưa chính xác. Bạn nhập: <i>${this._escapeHtml(userVal)}</i>. Đáp án đúng: <b>${this._escapeHtml(card.correct_answer)}</b>`;
      }
    }

    // Show explanation if present
    const expBox = document.getElementById('quiz-explanation-box');
    const expText = document.getElementById('quiz-explanation-text');
    if (expBox && expText) {
      const letterMap = this.getOptionLetterMap(card);
      const exp = this.remapExplanationLetters(card.explanation || 'Không có giải thích thêm.', letterMap);
      expText.innerHTML = this.formatRichText(exp);
      expBox.classList.add('show');
    }

    // Reveal Fast-Next button in top header
    const fastNextBtn = document.getElementById('btn-quiz-fast-next');
    if (fastNextBtn) {
      fastNextBtn.classList.add('show');
      fastNextBtn.style.display = 'inline-flex';
    }

    // Reveal card-top Next button (Mobile Item 8)
    const cardNextBtn = document.getElementById('btn-quiz-card-next');
    if (cardNextBtn) {
      cardNextBtn.classList.add('show');
      cardNextBtn.style.display = 'inline-flex';
      cardNextBtn.style.pointerEvents = 'auto';
      cardNextBtn.style.visibility = 'visible';
    }

    // Reveal Next button IMMEDIATELY so user can always continue
    const footerActions = document.querySelector('.quiz-footer-actions');
    if (footerActions) footerActions.classList.add('show');

    const nextBtn = document.getElementById('btn-quiz-next');
    if (nextBtn) {
      nextBtn.classList.add('show');
      nextBtn.style.visibility = 'visible';
      nextBtn.style.opacity = '1';
      nextBtn.style.pointerEvents = 'auto';
      nextBtn.style.display = 'inline-flex';
      nextBtn.focus({ preventScroll: true });
      setTimeout(() => {
        if (typeof nextBtn.scrollIntoView === 'function') {
          nextBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 50);
    }

    // Update SRS & Card Stats in DB
    const rating = isCorrect ? 3 : 1;
    const nextSrs = SRS.calculateNext(card.srs, rating);
    card.srs = nextSrs;
    card.stats.reviewsCount = (card.stats.reviewsCount || 0) + 1;
    if (isCorrect) {
      card.stats.correctCount = (card.stats.correctCount || 0) + 1;
    } else {
      card.stats.incorrectCount = (card.stats.incorrectCount || 0) + 1;
    }
    card.stats.lastReviewed = Date.now();

    await db.saveCard(card);
    await db.logReview({
      deckId: card.deckId,
      cardId: card.id,
      rating: rating,
      isCorrect: isCorrect,
      mode: session.mode
    });

    session.answeredList.push({
      card: card,
      userVal: userVal,
      isCorrect: isCorrect
    });

    this.saveActiveSessionState();
  },

  async handleQuizAnswer(selectedIdx, correctIdx, card, optList) {
    const session = this.activeSession;
    if (!session) return;
    if (!session.userAnswers) session.userAnswers = {};
    if (session.userAnswers[session.currentIndex] !== undefined) {
      return; // Already answered, prevent duplicate submission
    }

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

    session.userAnswers[session.currentIndex] = {
      selectedIdx: selectedIdx,
      correctIdx: actualCorrectDisplayIdx,
      isCorrect: isCorrect
    };

    this.clearPerQuestionTimer();

    // Play tactile sound
    if (isCorrect) {
      sounds.playCorrect();
      session.correctCount++;
    } else {
      sounds.playIncorrect();
      session.incorrectCount++;
    }

    // Highlight options
    const optionBtns = document.querySelectorAll('.quiz-option-btn');
    optionBtns.forEach(btn => {
      btn.disabled = true;
      const idx = parseInt(btn.dataset.index);
      if (idx === actualCorrectDisplayIdx) {
        btn.classList.add('correct');
      } else if (idx === selectedIdx && !isCorrect) {
        btn.classList.add('incorrect');
      }
    });

    // Show explanation if present
    const expBox = document.getElementById('quiz-explanation-box');
    const expText = document.getElementById('quiz-explanation-text');
    if (expBox && expText) {
      const letterMap = this.getOptionLetterMap(card);
      const exp = this.remapExplanationLetters(card.explanation || 'Không có giải thích thêm.', letterMap);
      expText.innerHTML = this.formatRichText(exp);
      expBox.classList.add('show');
    }

    // Reveal Fast-Next button in top header
    const fastNextBtn = document.getElementById('btn-quiz-fast-next');
    if (fastNextBtn) {
      fastNextBtn.classList.add('show');
      fastNextBtn.style.display = 'inline-flex';
    }

    // Reveal card-top Next button (Mobile Item 8)
    const cardNextBtn = document.getElementById('btn-quiz-card-next');
    if (cardNextBtn) {
      cardNextBtn.classList.add('show');
      cardNextBtn.style.display = 'inline-flex';
      cardNextBtn.style.pointerEvents = 'auto';
      cardNextBtn.style.visibility = 'visible';
    }

    // Reveal Next button IMMEDIATELY so user can always continue
    const footerActions = document.querySelector('.quiz-footer-actions');
    if (footerActions) footerActions.classList.add('show');

    const nextBtn = document.getElementById('btn-quiz-next');
    if (nextBtn) {
      nextBtn.classList.add('show');
      nextBtn.style.visibility = 'visible';
      nextBtn.style.opacity = '1';
      nextBtn.style.pointerEvents = 'auto';
      nextBtn.style.display = 'inline-flex';
      nextBtn.focus({ preventScroll: true });
      setTimeout(() => {
        if (typeof nextBtn.scrollIntoView === 'function') {
          nextBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 50);
    }

    // Update SRS & Card Stats in DB
    const rating = isCorrect ? 3 : 1;
    const nextSrs = SRS.calculateNext(card.srs, rating);
    card.srs = nextSrs;
    card.stats.reviewsCount = (card.stats.reviewsCount || 0) + 1;
    if (isCorrect) {
      card.stats.correctCount = (card.stats.correctCount || 0) + 1;
    } else {
      card.stats.incorrectCount = (card.stats.incorrectCount || 0) + 1;
    }
    card.stats.lastReviewed = Date.now();

    await db.saveCard(card);
    await db.logReview({
      deckId: card.deckId,
      cardId: card.id,
      rating: rating,
      isCorrect: isCorrect,
      mode: session.mode
    });

    session.answeredList.push({
      card: card,
      selectedIdx: selectedIdx,
      isCorrect: isCorrect
    });

    // Auto-save session progress (Section 5)
    this.saveActiveSessionState();
  },

  nextStudyQuestion() {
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
    session.currentIndex = Math.max(0, session.currentIndex - 1);
    session.blindRevealed = true; // Khi lùi lại câu đã qua thì mở luôn không che Blind Veil

    // Reset trạng thái blind-active khi chuyển câu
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

  // 3D Flashcard Renderer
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
      void flashcard.offsetWidth; // flush layout
      flashcard.style.transition = '';
    }
    const flashcardArea = document.getElementById('study-flashcard-area');
    if (flashcardArea) flashcardArea.classList.remove('card-flipped');
    const bottomActions = document.querySelector('.flashcard-bottom-actions');
    if (bottomActions) bottomActions.classList.remove('show');

    // Reset bottom action buttons (reveal button strictly hidden per Part C1)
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
      const typeBadge = card.type === 'numeric' ? '<span class="topic-badge" style="background: rgba(168, 85, 247, 0.2); color: #c084fc;">Điền số</span>' : '';
      tagFront.innerHTML = `
        <span class="topic-badge"><svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:13px;height:13px;margin-right:4px;"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>${this._escapeHtml(card.topic || card.tag || 'Chung')}</span>
        <span class="difficulty-badge difficulty-${diff}">● ${diffLabel}</span>
        ${typeBadge}
      `;
    }

    const qEl = document.getElementById('flashcard-question-text');
    if (qEl) qEl.innerHTML = this.formatRichText(card.question);

    const frontImgEl = document.getElementById('flashcard-front-image');
    if (frontImgEl) {
      const qImgs = this.getCardImages(card);
      if (qImgs.length > 0) {
        frontImgEl.innerHTML = this.renderCardImagesHtml(qImgs, 'Hình câu hỏi', true);
        frontImgEl.style.display = 'block';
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

    // Back content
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
    if (ansEl) ansEl.innerHTML = this.formatRichText(correctOpt);

    const backImgEl = document.getElementById('flashcard-back-image');
    if (backImgEl) {
      if (correctOptImg) {
        backImgEl.innerHTML = this.renderCardImageHtml(correctOptImg, 'Hình đáp án đúng', true);
        backImgEl.style.display = 'block';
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
      if (expEl) expEl.innerHTML = this.formatRichText(card.explanation);
      if (expToggle) expToggle.style.display = 'none';
    } else {
      if (expWrap) {
        expWrap.style.display = 'none';
        expWrap.classList.remove('is-expanded', 'is-collapsible');
      }
      if (expEl) expEl.innerHTML = '';
      if (expToggle) expToggle.style.display = 'none';
    }

    // SRS interval preview badges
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

    // Deduplicate score counting if card is reviewed again via Previous button (Prompt 1q Mục 6)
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

    const nextSrs = SRS.calculateNext(card.srs, rating);
    card.srs = nextSrs;
    card.stats = card.stats || {};
    card.stats.reviewsCount = (card.stats.reviewsCount || 0) + 1;
    if (isCorrect) {
      card.stats.correctCount = (card.stats.correctCount || 0) + 1;
    } else {
      card.stats.incorrectCount = (card.stats.incorrectCount || 0) + 1;
    }
    card.stats.lastReviewed = Date.now();

    Promise.all([
      db.saveCard(card),
      db.logReview({
        deckId: card.deckId,
        cardId: card.id,
        rating: rating,
        isCorrect: isCorrect,
        mode: 'flashcard'
      })
    ]).catch(err => console.error('Background SRS save error:', err));

    this.saveActiveSessionState();

    const flashcardEl = document.getElementById('active-flashcard');
    session.currentIndex++;

    if (flashcardEl && session.currentIndex < session.cards.length) {
      // 1. Tắt transition 3D ngay lập tức để đặt thẻ về mặt trước (0deg) ở 0ms mà KHÔNG quay lật ngược! (Prompt 1i Mục 1.5)
      flashcardEl.style.transition = 'none';
      flashcardEl.classList.remove('flipped', 'switching-out', 'switching-in-start');
      // 2. Nạp ngay nội dung câu hỏi mới vào mặt trước
      this.renderActiveStudyCard();
      // 3. Đặt vị trí trượt nhẹ từ bên phải (không làm biến mất thẻ!)
      flashcardEl.style.transform = 'translate3d(26px, 0, 0) scale(0.985) rotateY(0deg)';
      void flashcardEl.offsetWidth; // Force sync layout
      // 4. Bật lại transition để thẻ mới lướt êm vào vị trí chuẩn ngay tức thì
      flashcardEl.style.transition = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)';
      flashcardEl.style.transform = '';
      this._isSwitchingFlashcard = false;
    } else {
      this.renderActiveStudyCard();
    }
  },

  _isCompletingSession: false,
  _batteryCountTimer: null,
  _batterySegTimer: null,
  _batteryAnimToken: 0,

  // Completion Screen — Horizontal Segmented Pixel Battery Celebration (60 FPS Safe)
  completeSession() {
    if (this._isCompletingSession) return;
    this._isCompletingSession = true;

    this.clearPerQuestionTimer();
    this.clearActiveSessionState();
    document.body.classList.remove('flashcard-active');
    const session = this.activeSession;
    if (!session) {
      this._isCompletingSession = false;
      return;
    }

    const total = session.cards.length;
    const correct = session.correctCount;
    const pct = total > 0 ? Math.round((correct / total) * 100) : 0;

    // 1. Play celebratory fanfare audio
    sounds.playFanfare();

    // 2. Populate modal elements (dynamically bound to real quiz counts)
    const modal = document.getElementById('modal-session-complete');
    const ratioEl = document.getElementById('complete-correct-ratio');
    const msgEl = document.getElementById('complete-message');
    const resultFill = document.getElementById('result-battery-fill');
    const resultPct = document.getElementById('result-battery-pct');
    const resultBadge = document.getElementById('result-battery-badge');
    const resultContainer = document.getElementById('result-battery-container');
    const segContainer = document.getElementById('result-battery-segments');
    const segments = segContainer ? segContainer.querySelectorAll('.pixel-battery-segment') : [];
    const modalBox = modal ? modal.querySelector('.modal-box') : null;

    // Invalidate any previous running animation tokens and clear timers
    this._batteryAnimToken++;
    if (this._batteryCountTimer) {
      clearInterval(this._batteryCountTimer);
      this._batteryCountTimer = null;
    }
    if (this._batterySegTimer) {
      clearInterval(this._batterySegTimer);
      this._batterySegTimer = null;
    }

    // Reset battery segments and containers before running sequence
    segments.forEach(s => {
      s.classList.remove('active', 'high', 'next-charging', 'unstable-pulse', 'reverse-wave');
    });
    if (resultContainer) {
      resultContainer.classList.remove('charged', 'overcharged');
    }
    if (modalBox) {
      modalBox.classList.remove('overcharged-pulse');
    }
    if (resultFill) {
      resultFill.style.width = '0%';
      resultFill.style.height = '0%';
    }
    if (resultPct) resultPct.textContent = '0%';
    if (resultBadge) resultBadge.style.display = 'none';

    // Strictly dynamic binding — never hardcoded
    if (ratioEl) ratioEl.textContent = `${correct} / ${total} câu đúng`;

    let message = 'Bạn đã hoàn thành phiên ôn tập xuất sắc!';
    if (pct < 60) message = 'Hãy tiếp tục kiên trì! Ôn lại các câu sai để ghi nhớ sâu hơn nhé.';
    else if (pct === 100) message = 'Hoàn hảo 100%! Trí nhớ của bạn đang hoạt động tuyệt vời!';
    if (msgEl) msgEl.textContent = message;

    // Halt heavy background gradient animations while modal is open
    document.body.classList.add('modal-open');
    if (modal) modal.classList.add('show');

    // 3. Execute sequential 3-stage battery animation
    this.animateCompletionBattery(correct, total, pct);
  },

  // Sequential 3-Stage Battery Animation
  // Stage 1 (0 -> 100%): Purple charging with smooth block fade
  // Stage 2 (100% -> 0%): Instant neon green switch + reverse energy sweep
  // Stage 3 (Impact): Critical overcharged shake + celebration badge
  async animateCompletionBattery(correct, total, pct) {
    const animId = ++this._batteryAnimToken;
    const isCancelled = () => animId !== this._batteryAnimToken;

    const resultContainer = document.getElementById('result-battery-container');
    const segContainer = document.getElementById('result-battery-segments');
    const segments = segContainer ? segContainer.querySelectorAll('.pixel-battery-segment') : [];
    const resultPct = document.getElementById('result-battery-pct');
    const resultFill = document.getElementById('result-battery-fill');
    const resultBadge = document.getElementById('result-battery-badge');
    const modalBox = document.querySelector('#modal-session-complete .modal-box');

    const targetSegments = Math.round((pct / 100) * 10);

    // Initial small pause for modal smooth fade-in (120ms)
    await new Promise(r => setTimeout(r, 120));
    if (isCancelled()) return;

    // Smooth count-up percentage in parallel
    if (resultPct) {
      let current = 0;
      const step = Math.max(1, Math.floor(pct / 18));
      this._batteryCountTimer = setInterval(() => {
        if (isCancelled()) {
          clearInterval(this._batteryCountTimer);
          this._batteryCountTimer = null;
          return;
        }
        current = Math.min(pct, current + step);
        resultPct.textContent = `${current}%`;
        if (current >= pct) {
          clearInterval(this._batteryCountTimer);
          this._batteryCountTimer = null;
        }
      }, 32);
    }
    if (resultFill) {
      resultFill.style.width = `${pct}%`;
    }

    // --- GIAI ĐOẠN 1: NẠP ĐẦY TUẦN TỰ MÀU TÍM (0% -> PCT%) ---
    // Nạp từng khối từ trái sang phải với màu tím nguyên bản & hiệu ứng chuyển màu mượt mà (fade)
    for (let i = 0; i < targetSegments; i++) {
      if (isCancelled()) return;
      if (segments[i]) {
        segments[i].classList.add('active');
        if (i >= 7) segments[i].classList.add('high');
      }
      await new Promise(r => setTimeout(r, 65));
    }
    if (isCancelled()) return;

    // Đảm bảo số % cuối cùng hiển thị chính xác
    if (resultPct) resultPct.textContent = `${pct}%`;

    // --- XỬ LÝ ĐIỂM THÔNG THƯỜNG (< 100%) ---
    if (pct < 100) {
      // Kích hoạt breathing pulse ở block kế tiếp để khích lệ ôn tập tiếp
      if (segments[targetSegments]) {
        segments[targetSegments].classList.add('next-charging');
      }
      return;
    }

    // --- XỬ LÝ ĐIỂM TUYỆT ĐỐI (MAX 100% / PERFECT) ---
    // Dừng ngắn 90ms để người dùng cảm nhận mốc 100% màu tím đầy đủ
    await new Promise(r => setTimeout(r, 90));
    if (isCancelled()) return;

    // --- GIAI ĐOẠN 2: ĐẢO CHIỀU & ĐỔI MÀU (100% -> 0%) ---
    // 1. Đổi toàn bộ trạng thái thanh pin sang màu xanh neon rực rỡ
    if (resultContainer) {
      resultContainer.classList.add('charged');
    }

    // 2. Chạy xung quét ngược neon liên tục từ block 9 (100%) lùi về block 0 (0%)
    for (let i = segments.length - 1; i >= 0; i--) {
      if (isCancelled()) return;
      if (segments[i]) {
        segments[i].classList.add('reverse-wave');
      }
      await new Promise(r => setTimeout(r, 45));
      if (segments[i]) {
        segments[i].classList.remove('reverse-wave');
      }
    }
    if (isCancelled()) return;

    // Đợi 60ms cho luồng xung hoàn tất chạm mốc 0%
    await new Promise(r => setTimeout(r, 60));
    if (isCancelled()) return;

    // --- GIAI ĐOẠN 3: SHAKE / RUNG CHẤN (OVERCHARGED STATE) ---
    // Kích hoạt rung chấn cho thanh pin và hiệu ứng rung lan toả popup
    if (resultContainer) {
      resultContainer.classList.add('overcharged');
    }
    if (modalBox) {
      modalBox.classList.add('overcharged-pulse');
    }
    if (resultBadge) {
      resultBadge.textContent = 'OVERCHARGED 100%';
      resultBadge.style.display = 'inline-block';
    }

    // Âm thanh chiptune bùng nổ năng lượng
    sounds.playBatteryCharged();
  },

  // --- EXAM MODE (MODE 4) ---
  async openExamModal(deckId = null) {
    this.currentDeckIdForExam = deckId;
    const modal = document.getElementById('modal-exam-setup');
    if (modal) this._showModal(modal);
  },

  toggleExamCountDropdown(e) {
    this._toggleCyberDropdownById('exam-count-dropdown-wrap', e);
  },

  selectExamQuestionCount(val, label) {
    const select = document.getElementById('exam-question-count');
    if (select) select.value = String(val);
    const labelEl = document.getElementById('exam-count-dropdown-label');
    if (labelEl) labelEl.textContent = label;
    const menu = document.getElementById('exam-count-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const onclickAttr = item.getAttribute('onclick') || '';
        item.classList.toggle('active', onclickAttr.includes(`(${val},`));
      });
    }
    this.closeAllCyberDropdowns();
  },

  toggleExamTimeDropdown(e) {
    this._toggleCyberDropdownById('exam-time-dropdown-wrap', e);
  },

  selectExamTimeLimit(val, label) {
    const select = document.getElementById('exam-time-limit');
    if (select) select.value = String(val);
    const labelEl = document.getElementById('exam-time-dropdown-label');
    if (labelEl) labelEl.textContent = label;
    const menu = document.getElementById('exam-time-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const onclickAttr = item.getAttribute('onclick') || '';
        item.classList.toggle('active', onclickAttr.includes(`(${val},`));
      });
    }
    this.closeAllCyberDropdowns();
  },

  async startExamFromModal() {
    const count = parseInt(document.getElementById('exam-question-count')?.value || '10');
    const minutes = parseInt(document.getElementById('exam-time-limit')?.value || '10');
    const timerEnabled = document.getElementById('exam-timer-enabled')?.checked ?? true;
    const modal = document.getElementById('modal-exam-setup');
    if (modal) this._closeModal(modal);

    let all = this.currentDeckIdForExam 
      ? await db.getCardsByDeck(this.currentDeckIdForExam)
      : await db.getAllCards();

    if (all.length === 0) {
      this.showToast('Không có câu hỏi để bắt đầu bài thi!', 'warning');
      return;
    }

    this._shuffleArray(all);
    const examCards = all.slice(0, count);

    // Stop previous quiz timer & unmount/reset quiz components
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

  // --- TOPIC PICKER MODAL (MODE 5: ÔN THEO MÔN & CHƯƠNG) ---
  async openTopicPickerModal(deckId = null, preselectedSubjectId = null) {
    this.currentDeckIdForTopic = deckId || null;
    this.selectedSubjectForTopicPicker = preselectedSubjectId || 'all';
    this.currentSubjectIdForTopic = preselectedSubjectId || null;
    if (!this.selectedTopicsForReview) this.selectedTopicsForReview = new Set();
    this.selectedTopicsForReview.clear();

    const modal = document.getElementById('modal-topic-picker');
    if (!modal) return;

    // Bắt buộc tự tái tạo cấu trúc chuẩn bên trong #modal-topic-picker để không bao giờ bị thiếu phần tử!
    const modalBody = modal.querySelector('.modal-body');
    const modalFooter = modal.querySelector('.modal-footer');
    if (modalBody) {
      modalBody.innerHTML = `
        <div class="form-group" style="margin-bottom: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 8px; flex-wrap: wrap;">
            <label class="form-label" style="margin: 0; font-weight: 700;">1. Chọn Môn học:</label>
            <button type="button" class="btn btn-secondary" id="btn-topic-study-whole-subject" style="padding: 6px 14px; font-size: 0.82rem;">
              Ôn toàn bộ môn đang chọn
            </button>
          </div>
          <div id="topic-picker-subjects" style="display: flex; flex-wrap: wrap; gap: 8px;"></div>
        </div>
        <div class="form-group" style="margin-bottom: 0;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; gap: 8px;">
            <label class="form-label" style="margin: 0; font-weight: 700;">2. Chọn Chương / Chủ đề cần ôn:</label>
            <button type="button" class="btn btn-secondary" id="btn-topic-toggle-all" style="padding: 6px 14px; font-size: 0.82rem;">
              Chọn tất cả
            </button>
          </div>
          <div id="topic-picker-chips" class="topic-chips-container" style="max-height: 280px; overflow-y: auto; padding: 10px; border-radius: 16px; border: 1px solid var(--input-box-border, rgba(255,255,255,0.15)); min-height: 72px; display: flex; flex-wrap: wrap; gap: 8px; align-content: flex-start;"></div>
        </div>
      `;
    }
    if (modalFooter) {
      modalFooter.innerHTML = `
        <button type="button" class="btn btn-secondary modal-close">Hủy</button>
        <button type="button" class="btn btn-primary" id="btn-topic-start-now">Bắt đầu ôn tập</button>
      `;
    }

    this._showModal(modal);
    await this.renderTopicPickerModalContent();

    const wholeSubjBtn = document.getElementById('btn-topic-study-whole-subject');
    if (wholeSubjBtn) {
      wholeSubjBtn.onclick = () => {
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

  async renderTopicPickerModalContent() {
    const subjContainer = document.getElementById('topic-picker-subjects');
    const chipsContainer = document.getElementById('topic-picker-chips');
    if (!chipsContainer) return;

    const allCards = await db.getAllCards();
    const allDecks = await db.getAllDecks();
    const subjects = await db.getAllSubjects();

    // Map deckId -> subjectId
    const deckToSubj = new Map();
    allDecks.forEach(d => deckToSubj.set(String(d.id), d.subjectId || 'subj_unassigned'));

    const getCardSubjectId = (c) => {
      if (c.subjectId && c.subjectId !== 'subj_unassigned') return c.subjectId;
      return deckToSubj.get(String(c.deckId)) || c.subjectId || 'subj_unassigned';
    };

    if (subjContainer) {
      const subjList = [
        { id: 'all', name: `Tất cả môn (${allCards.length})` },
        ...subjects.map(s => {
          const cnt = allCards.filter(c => getCardSubjectId(c) === s.id).length;
          return { id: s.id, name: `${s.name} (${cnt})` };
        })
      ];
      subjContainer.innerHTML = subjList.map(s => `
        <button type="button" class="subject-filter-pill ${String(this.selectedSubjectForTopicPicker) === String(s.id) ? 'active' : ''}" data-subj-id="${this._escapeHtml(String(s.id))}" style="padding: 6px 14px; border-radius: 999px; cursor: pointer;">
          ${this._escapeHtml(s.name)}
        </button>
      `).join('');

      subjContainer.querySelectorAll('button[data-subj-id]').forEach(btn => {
        btn.onclick = async (ev) => {
          ev.stopPropagation();
          this.selectedSubjectForTopicPicker = btn.getAttribute('data-subj-id') || 'all';
          this.selectedTopicsForReview.clear();
          await this.renderTopicPickerModalContent();
        };
      });
    }

    // Lọc danh sách câu hỏi theo môn đang chọn
    const filteredCards = this.selectedSubjectForTopicPicker === 'all'
      ? allCards
      : allCards.filter(c => getCardSubjectId(c) === this.selectedSubjectForTopicPicker);

    // Gom nhóm theo Chương / Chủ đề
    const topicCounts = new Map();
    filteredCards.forEach(c => {
      const tName = String(c.topic || c.tag || 'Chương chung').trim() || 'Chương chung';
      topicCounts.set(tName, (topicCounts.get(tName) || 0) + 1);
    });

    if (topicCounts.size === 0) {
      chipsContainer.innerHTML = '<p style="color: var(--text-secondary); margin: 8px 4px;">Môn học này hiện chưa có câu hỏi nào.</p>';
      return;
    }

    // Mặc định nếu người dùng chưa chọn chương nào, tự động chọn tất cả các chương của môn đó để bấm "Bắt đầu ôn tập" là vào học ngay!
    if (this.selectedTopicsForReview.size === 0) {
      for (const tName of topicCounts.keys()) {
        this.selectedTopicsForReview.add(tName);
      }
    }

    chipsContainer.innerHTML = Array.from(topicCounts.entries()).map(([tName, cnt]) => {
      const isSelected = this.selectedTopicsForReview.has(tName);
      return `
        <button type="button" class="topic-chip ${isSelected ? 'selected' : ''}" data-topic-val="${this._escapeHtml(tName)}">
          <span>${this._escapeHtml(tName)}</span>
          <span class="topic-chip-count">${cnt} câu</span>
        </button>
      `;
    }).join('');

    chipsContainer.querySelectorAll('.topic-chip').forEach(chip => {
      chip.onclick = (ev) => {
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
    });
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

  async startTopicReview() {
    const allCards = await db.getAllCards();
    const allDecks = await db.getAllDecks();
    const deckToSubj = new Map();
    allDecks.forEach(d => deckToSubj.set(String(d.id), d.subjectId || 'subj_unassigned'));
    const getCardSubjectId = (c) => {
      if (c.subjectId && c.subjectId !== 'subj_unassigned') return c.subjectId;
      return deckToSubj.get(String(c.deckId)) || c.subjectId || 'subj_unassigned';
    };

    let candidateCards = this.selectedSubjectForTopicPicker === 'all'
      ? allCards
      : allCards.filter(c => getCardSubjectId(c) === this.selectedSubjectForTopicPicker);

    const selectedTopics = Array.from(this.selectedTopicsForReview || []);
    if (selectedTopics.length > 0) {
      const topicSet = new Set(selectedTopics.map(t => t.trim().toLowerCase()));
      const byTopic = candidateCards.filter(c => {
        const ct = String(c.topic || c.tag || 'Chương chung').trim().toLowerCase() || 'chương chung';
        return topicSet.has(ct);
      });
      if (byTopic.length > 0) candidateCards = byTopic;
    }

    if (!candidateCards || candidateCards.length === 0) {
      this.showToast('Không có câu hỏi nào trong mục đã chọn!', 'warning');
      return;
    }

    const modal = document.getElementById('modal-topic-picker');
    if (modal) this._closeModal(modal);

    const sessionCards = [...candidateCards];
    this._shuffleArray(sessionCards);

    this.activeSession = {
      mode: 'topic',
      deckId: this.currentDeckIdForTopic || null,
      subjectId: this.selectedSubjectForTopicPicker || 'all',
      title: selectedTopics.length > 0
        ? `5. Ôn Theo Chương (${selectedTopics.length} chương • ${sessionCards.length} câu)`
        : `5. Ôn Theo Môn (${sessionCards.length} câu)`,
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

    this.navigateTo('study');
  },

  startTopicSession() {
    this.startTopicReview();
  },

  // --- MỤC 13: KHÔI PHỤC TIẾN TRÌNH HỌC (RESET) CHO TỪNG BỘ THẺ ---
  async confirmResetDeckProgress(deckId) {
    if (!deckId) return;
    const deck = await db.getDeck(deckId);
    if (!deck) {
      this.showToast('Không tìm thấy bộ thẻ cần đặt lại.', 'warning');
      return;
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
  },

  // --- SPRINT CRAM MODAL (MODE 7) ---
  openSprintModal(deckId = null) {
    this.currentDeckIdForSprint = deckId;
    const modal = document.getElementById('modal-sprint-setup');
    if (modal) this._showModal(modal);
  },

  toggleSprintCountDropdown(e) {
    this._toggleCyberDropdownById('sprint-count-dropdown-wrap', e);
  },

  selectSprintCardCount(val, label) {
    const select = document.getElementById('sprint-card-count');
    if (select) select.value = String(val);
    const labelEl = document.getElementById('sprint-count-dropdown-label');
    if (labelEl) labelEl.textContent = label;
    const menu = document.getElementById('sprint-count-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const onclickAttr = item.getAttribute('onclick') || '';
        item.classList.toggle('active', onclickAttr.includes(`(${val},`));
      });
    }
    this.closeAllCyberDropdowns();
  },

  startSprintReview() {
    const count = parseInt(document.getElementById('sprint-card-count')?.value || '15');
    const modal = document.getElementById('modal-sprint-setup');
    if (modal) modal.classList.remove('show');
    this.startSession(this.currentDeckIdForSprint, 'sprint', { count });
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
    }

    if (optContainer) {
      const hasWideOption = (card.options || []).some(opt => this.isWideMatrixOrTableOption(opt));
      optContainer.dataset.hasWideOption = hasWideOption ? '1' : '0';
      this.adaptOptionsLayout(optContainer, card.options);
    }

    // Prev / Next button state
    document.getElementById('btn-exam-prev').disabled = session.currentIndex === 0;
    const nextBtn = document.getElementById('btn-exam-next');
    if (session.currentIndex === total - 1) {
      nextBtn.textContent = 'Nộp bài';
      nextBtn.onclick = () => this.submitExam();
    } else {
      nextBtn.textContent = 'Câu sau';
      nextBtn.onclick = () => {
        session.currentIndex++;
        this.renderExamQuestion();
      };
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

    // Render Question Palette
    const palette = document.getElementById('exam-palette-bar');
    if (palette) {
      palette.innerHTML = session.cards.map((c, idx) => {
        const isAnswered = session.userAnswers[idx] !== undefined && session.userAnswers[idx] !== '';
        return `
          <button type="button" class="exam-palette-btn ${isAnswered ? 'answered' : ''}" id="exam-palette-btn-${idx}" data-qidx="${idx}" onclick="document.getElementById('exam-q-item-${idx}')?.scrollIntoView({ behavior: 'smooth', block: 'center' })">
            ${idx + 1}
          </button>
        `;
      }).join('');
    }

    // Render questions list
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

      // Event listeners for option buttons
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

      // Event listeners for numeric inputs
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
    if (this.activeSession && this.activeSession.currentIndex > 0) {
      this.activeSession.currentIndex--;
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
  },

  // --- IMPORT & AI PASTE VIEW (SECTION A) ---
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
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" onclick="App.selectImportSubject('${this._escapeJsAttr(s.id)}', '${this._escapeJsAttr(s.name)}')">
            <span>${this.renderSubjectIcon(s.icon)} ${this._escapeHtml(s.name)}</span>
          </button>
        `;
      });
      menuHtml += `
        <div style="border-top: 1px solid var(--accent-soft); margin: 4px 0;"></div>
        <button type="button" class="cyber-dropdown-item" style="color: var(--accent-primary);" onclick="App.openCreateSubjectModal('import')">
          <span>${this.getMonoSvg('plus')} Tạo môn mới...</span>
        </button>
      `;
      subjMenu.innerHTML = menuHtml;
    }

    await this._refreshImportDecksDropdown(currentSubjectId, params.deckId || '__new__');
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
        const onclickAttr = item.getAttribute('onclick') || '';
        item.classList.toggle('active', onclickAttr.includes(`'${subjectId}'`));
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
        <button type="button" class="cyber-dropdown-item ${curDeckId === '__new__' ? 'active' : ''}" onclick="App.selectImportDeck('__new__', '+ Tạo bộ thẻ mới')">
          <span>+ Tạo bộ thẻ mới</span>
        </button>
      `;
      decks.forEach(d => {
        const isActive = d.id === curDeckId;
        menuHtml += `
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" onclick="App.selectImportDeck('${this._escapeJsAttr(d.id)}', '${this._escapeJsAttr(d.name)}')">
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
        const onclickAttr = item.getAttribute('onclick') || '';
        item.classList.toggle('active', onclickAttr.includes(`'${deckId}'`));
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
        const parsed = AIParser.parse(rawInput);

        // Handle validation warnings / errors & shortfall detection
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

        const select = document.getElementById('import-deck-select');
        let targetDeckId = select ? select.value : '__new__';

        let targetSubjectId = document.getElementById('import-subject-select')?.value || this.lastUsedSubjectId;
        if (parsed.subject && typeof parsed.subject === 'string' && parsed.subject.trim()) {
          const found = await db.findSubjectByName(parsed.subject.trim());
          if (found) {
            targetSubjectId = found.id;
          } else {
            const created = await db.saveSubject({ name: parsed.subject.trim(), order: 100 });
            targetSubjectId = created.id;
          }
        }
        if (!targetSubjectId) {
          const def = await db.ensureDefaultSubject();
          targetSubjectId = def.id;
        }
        this.setLastUsedSubject(targetSubjectId);

        if (targetDeckId === '__new__') {
          const inputName = document.getElementById('import-new-deck-name')?.value;
          const inputDesc = document.getElementById('import-new-deck-desc')?.value;
          const deckName = inputName?.trim() || parsed.deckName || 'Bộ thẻ mới';
          const deckDesc = inputDesc?.trim() || parsed.description || '';

          const newDeck = await db.saveDeck({ name: deckName, description: deckDesc, subjectId: targetSubjectId });
          targetDeckId = newDeck.id;
        }

        // Attach targetDeckId and guaranteed collision-proof unique ID to all cards
        const cardsToSave = parsed.cards.map(c => ({
          ...c,
          id: db.generateUniqueCardId(),
          deckId: targetDeckId,
          subjectId: targetSubjectId,
          source: c.source || 'ai'
        }));

        // Create snapshot backup before saving
        await db.createSnapshot('before_import_' + targetDeckId);

        await db.saveCardsBatch(cardsToSave, { forceNew: true });

        // Safely update in-memory active session if user is currently studying this deck
        if (this.activeSession && this.activeSession.deckId === targetDeckId) {
          this.activeSession.cards = [...(this.activeSession.cards || []), ...cardsToSave];
        }

        const reviewSummary = this.countNeedsReviewCards(cardsToSave);
        if (reviewSummary.total > 0) {
          let prefix = parsed.mergedBlockCount > 1
            ? `Đã gộp ${parsed.mergedBlockCount} khối và nhập ${cardsToSave.length} câu`
            : `Đã nhập ${cardsToSave.length} câu`;
          if (parsed.errors && parsed.errors.length > 0) {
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
          if (parsed.errors && parsed.errors.length > 0) {
            msg = `Đã lưu ${cardsToSave.length} câu hợp lệ (Bỏ qua ${parsed.errors.length} câu bị lỗi).`;
          } else if (parsed.missingCount > 0) {
            msg = `Đã lưu ${cardsToSave.length}/${parsed.expectedCount} câu (AI xuất thiếu ${parsed.missingCount} câu).`;
          }
          this.showToast(msg, parsed.missingCount > 0 ? 'warning' : 'success');
        }
        Confetti.fire({ count: 60, duration: 2500 });

        // Clear input
        document.getElementById('import-raw-input').value = '';
        await this.updateGlobalStats();
        this.navigateTo('decks');
      } catch (err) {
        console.error(err);
        if (alertBox) {
          alertBox.innerHTML = `
            <div class="validation-alert-box">
              <div class="validation-alert-title">Lỗi dữ liệu:</div>
              <p style="color: var(--text-secondary); font-size: 0.9rem;">${this._escapeHtml(err.message)}</p>
            </div>
          `;
          alertBox.style.display = 'block';
        }
        this.showToast(err.message, 'danger');
      }
    }, 'Đang lưu...');
  },

  // --- LMS / MOODLE RAW IMPORT CONTROLLER ---
  _lmsParsedQuestions: [],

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
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" onclick="App.selectLmsSubject('${this._escapeJsAttr(s.id)}', '${this._escapeJsAttr(s.name)}')">
            <span>${this.renderSubjectIcon(s.icon)} ${this._escapeHtml(s.name)}</span>
          </button>
        `;
      });
      menuHtml += `
        <div style="border-top: 1px solid var(--accent-soft); margin: 4px 0;"></div>
        <button type="button" class="cyber-dropdown-item" style="color: var(--accent-primary);" onclick="App.openCreateSubjectModal('lms')">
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
        const onclickAttr = item.getAttribute('onclick') || '';
        item.classList.toggle('active', onclickAttr.includes(`'${subjectId}'`));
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
        <button type="button" class="cyber-dropdown-item ${curDeckId === '__new__' ? 'active' : ''}" onclick="App.selectLmsDeck('__new__', '+ Tạo bộ thẻ mới')">
          <span>+ Tạo bộ thẻ mới</span>
        </button>
      `;
      decks.forEach(d => {
        const isActive = d.id === curDeckId;
        menuHtml += `
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" onclick="App.selectLmsDeck('${this._escapeJsAttr(d.id)}', '${this._escapeJsAttr(d.name)}')">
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
        const onclickAttr = item.getAttribute('onclick') || '';
        item.classList.toggle('active', onclickAttr.includes(`'${deckId}'`));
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
      this.showToast('Đã dán dữ liệu mẫu LMS (Moodle)! Bấm "Phân tích & Tách câu hỏi" để thử.', 'info');
    }
  },

  async parseLmsInput() {
    const rawInput = document.getElementById('lms-raw-input')?.value;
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
        const parser = typeof LMSParser !== 'undefined' ? LMSParser : (window.LMSParser || null);
        if (!parser) {
          this.showToast('Module LMSParser chưa sẵn sàng!', 'danger');
          return;
        }
        const parsed = parser.parse(rawInput);
        questions = Array.isArray(parsed) ? parsed : (parsed?.questions || []);
      }

      if (!questions || questions.length === 0) {
        this.showToast('Không tìm thấy câu hỏi nào trong dữ liệu dán vào. Vui lòng kiểm tra lại định dạng.', 'warning');
        return;
      }

      this._lmsParsedQuestions = questions;

      // Show panels
      const countEl = document.getElementById('lms-preview-count');
      if (countEl) countEl.textContent = questions.length;

      const batchPanel = document.getElementById('lms-batch-panel');
      if (batchPanel) batchPanel.style.display = 'block';

      const previewContainer = document.getElementById('lms-preview-container');
      if (previewContainer) previewContainer.style.display = 'block';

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
      listEl.innerHTML = '<p style="color: var(--text-muted); text-align: center; padding: 24px;">Không có câu hỏi nào trong danh sách xem trước.</p>';
      return;
    }

    const defaultLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];

    questions.forEach((q, idx) => {
      const isNeedsReview = Boolean(q.needs_review || q.needsReview);
      const cardEl = document.createElement('div');
      cardEl.className = `lms-preview-card ${isNeedsReview ? 'needs-review' : ''}`;
      cardEl.dataset.index = idx;

      const isNumeric = q.type === 'numeric';
      const warningText = q.reviewWarning || q.reviewReason || (isNeedsReview ? 'Cần kiểm tra lại' : '');
      const reviewBadge = isNeedsReview
        ? `<span class="badge-review-flag" title="${this._escapeHtml(warningText)}">Cần kiểm tra (${this._escapeHtml(warningText)})</span>`
        : '';

      let optionsHtml = '';
      if (!isNumeric) {
        optionsHtml = `
          <div class="lms-options-group">
            ${(q.options || []).map((opt, optIdx) => {
              const optId = String(opt.id || defaultLetters[optIdx].toLowerCase());
              const safeOptIdAttr = this._escapeHtml(optId);
              const safeOptIdJs = this._escapeJsAttr(optId);
              const isCorrect = q.correct_option_id === optId;
              const letterLabel = this._escapeHtml(defaultLetters[optIdx] || optId.toUpperCase());
              return `
                <label class="lms-option-row ${isCorrect ? 'is-correct' : ''}">
                  <input type="radio" class="lms-option-radio" name="lms_correct_${idx}" value="${safeOptIdAttr}" ${isCorrect ? 'checked' : ''} onchange="App.onLmsRadioChange(${idx}, '${safeOptIdJs}')">
                  <span class="lms-option-letter">${letterLabel}.</span>
                  <input type="text" class="lms-option-text-input" value="${this._escapeHtml(opt.text || '')}" placeholder="Nội dung phương án ${letterLabel}" oninput="App.onLmsOptionTextChange(${idx}, '${safeOptIdJs}', this.value)">
                </label>
              `;
            }).join('')}
          </div>
        `;
      } else {
        optionsHtml = `
          <div class="lms-numeric-row">
            <span style="font-size: 0.9rem; font-weight: 600; color: var(--accent);">Đáp án số:</span>
            <input type="text" class="lms-numeric-input" value="${this._escapeHtml(q.correct_answer !== null && q.correct_answer !== undefined ? String(q.correct_answer) : '')}" placeholder="Nhập số đúng (ví dụ: 3.14 hoặc 12,5)" oninput="App.onLmsNumericAnswerChange(${idx}, this.value)">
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
      const diffIconMap = {
        '': '',
        'easy': '●',
        'medium': '●',
        'hard': '●'
      };
      const typeLabel = isNumeric ? 'Điền số' : 'Trắc nghiệm';
      const typeIcon = isNumeric ? 'Điền số' : 'Trắc nghiệm';

      cardEl.innerHTML = `
        <div class="lms-preview-card-header">
          <div class="lms-card-badges">
            <span style="font-weight: 700; font-size: 0.95rem;">Câu ${idx + 1}</span>
            <span class="source-badge source-badge-lms">Nguồn: LMS</span>
            ${reviewBadge}
          </div>
          <div class="lms-card-actions">
            <!-- Cyber Violet Dropdown: Loại câu hỏi -->
            <div class="cyber-dropdown lms-type-cyber-dropdown" id="lms-type-dropdown-${idx}">
              <button type="button" class="cyber-dropdown-trigger lms-type-dropdown-trigger" onclick="App.toggleLmsCardTypeDropdown(event, ${idx})">
                <span class="cyber-dropdown-icon">${typeIcon}</span>
                <span class="cyber-dropdown-label" id="lms-type-label-${idx}">${typeLabel}</span>
                <svg class="cyber-dropdown-chevron" viewBox="0 0 20 20" fill="currentColor">
                  <path fill-rule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clip-rule="evenodd" />
                </svg>
              </button>
              <div class="cyber-dropdown-menu" id="lms-type-menu-${idx}">
                <button type="button" class="cyber-dropdown-item ${!isNumeric ? 'active' : ''}" onclick="App.selectLmsCardType(${idx}, 'multiple_choice')">
                  <span>Trắc nghiệm</span>
                </button>
                <button type="button" class="cyber-dropdown-item ${isNumeric ? 'active' : ''}" onclick="App.selectLmsCardType(${idx}, 'numeric')">
                  <span>Điền số</span>
                </button>
              </div>
            </div>
            <select class="lms-type-select" style="display: none;" onchange="App.onLmsTypeChange(${idx}, this.value)">
              <option value="multiple_choice" ${!isNumeric ? 'selected' : ''}>Trắc nghiệm</option>
              <option value="numeric" ${isNumeric ? 'selected' : ''}>Điền số</option>
            </select>
            <button type="button" class="lms-card-delete-btn" title="Xóa câu hỏi này" onclick="App.deleteLmsPreviewCard(${idx})">
              Xóa
            </button>
          </div>
        </div>

        <textarea class="lms-question-edit-box" rows="2" placeholder="Nội dung câu hỏi..." oninput="App.onLmsQuestionChange(${idx}, this.value)">${this._escapeHtml(q.question || '')}</textarea>

        ${optionsHtml}

        <div class="lms-meta-row">
          <input type="text" class="form-control" style="font-size: 0.85rem;" placeholder="Chủ đề (Topic)" value="${this._escapeHtml(q.topic || '')}" oninput="App.onLmsTopicChange(${idx}, this.value)">
          
          <!-- Cyber Violet Dropdown: Độ khó -->
          <div class="cyber-dropdown lms-diff-cyber-dropdown" id="lms-diff-dropdown-${idx}">
            <button type="button" class="cyber-dropdown-trigger lms-diff-dropdown-trigger" onclick="App.toggleLmsCardDiffDropdown(event, ${idx})">
              <span class="cyber-dropdown-icon"><svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg></span>
              <span class="cyber-dropdown-label" id="lms-diff-label-${idx}">${diffLabelMap[curDiff] || 'Độ khó (Tùy chọn)'}</span>
              <svg class="cyber-dropdown-chevron" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clip-rule="evenodd" />
              </svg>
            </button>
            <div class="cyber-dropdown-menu" id="lms-diff-menu-${idx}">
              <button type="button" class="cyber-dropdown-item ${!curDiff ? 'active' : ''}" onclick="App.selectLmsCardDifficulty(${idx}, '')">
                <span>Độ khó (Tùy chọn)</span>
              </button>
              <button type="button" class="cyber-dropdown-item ${curDiff === 'easy' ? 'active' : ''}" onclick="App.selectLmsCardDifficulty(${idx}, 'easy')">
                <span>Dễ (Easy)</span>
              </button>
              <button type="button" class="cyber-dropdown-item ${curDiff === 'medium' ? 'active' : ''}" onclick="App.selectLmsCardDifficulty(${idx}, 'medium')">
                <span>Trung bình (Medium)</span>
              </button>
              <button type="button" class="cyber-dropdown-item ${curDiff === 'hard' ? 'active' : ''}" onclick="App.selectLmsCardDifficulty(${idx}, 'hard')">
                <span>Khó (Hard)</span>
              </button>
            </div>
          </div>
          <select class="form-control lms-difficulty-select" style="display: none;" onchange="App.onLmsDifficultyChange(${idx}, this.value)">
            <option value="" ${!q.difficulty ? 'selected' : ''}>Độ khó (Tùy chọn)</option>
            <option value="easy" ${q.difficulty === 'easy' ? 'selected' : ''}>Dễ (Easy)</option>
            <option value="medium" ${q.difficulty === 'medium' ? 'selected' : ''}>Trung bình (Medium)</option>
            <option value="hard" ${q.difficulty === 'hard' ? 'selected' : ''}>Khó (Hard)</option>
          </select>
          <input type="text" class="form-control" style="font-size: 0.85rem;" placeholder="Giải thích chi tiết (tùy chọn)" value="${this._escapeHtml(q.explanation || '')}" oninput="App.onLmsExplanationChange(${idx}, this.value)">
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
    const diffIconMap = {
      '': '',
      'easy': '●',
      'medium': '●',
      'hard': '●'
    };

    const labelEl = document.getElementById(`lms-diff-label-${idx}`);
    if (labelEl) labelEl.textContent = diffMap[val] || diffMap[''];

    const wrap = document.getElementById(`lms-diff-dropdown-${idx}`);
    if (wrap) {
      const iconEl = wrap.querySelector('.cyber-dropdown-icon');
      if (iconEl) iconEl.innerHTML = '<svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>';
      wrap.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const onclickAttr = item.getAttribute('onclick') || '';
        item.classList.toggle('active', (val === '' && onclickAttr.includes("('')")) || (val && onclickAttr.includes(`'${val}'`)));
      });
    }
  },

  onLmsQuestionChange(idx, val) {
    if (this._lmsParsedQuestions[idx]) {
      this._lmsParsedQuestions[idx].question = val;
    }
  },

  onLmsTypeChange(idx, newType) {
    if (this._lmsParsedQuestions[idx]) {
      this._lmsParsedQuestions[idx].type = newType;
      if (newType === 'multiple_choice' && (!this._lmsParsedQuestions[idx].options || this._lmsParsedQuestions[idx].options.length === 0)) {
        this._lmsParsedQuestions[idx].options = [
          { id: 'a', text: '' },
          { id: 'b', text: '' },
          { id: 'c', text: '' },
          { id: 'd', text: '' }
        ];
        this._lmsParsedQuestions[idx].correct_option_id = 'a';
      }
      this.renderLmsPreview();
    }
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

  clearLmsPreview() {
    this._lmsParsedQuestions = [];
    const listEl = document.getElementById('lms-preview-list');
    if (listEl) listEl.innerHTML = '';
    const previewContainer = document.getElementById('lms-preview-container');
    if (previewContainer) previewContainer.style.display = 'none';
    const batchPanel = document.getElementById('lms-batch-panel');
    if (batchPanel) batchPanel.style.display = 'none';
    const countEl = document.getElementById('lms-preview-count');
    if (countEl) countEl.textContent = '0';
    this.showToast('Đã xóa dữ liệu xem trước.', 'info');
  },

  async saveLmsImport() {
    const questions = this._lmsParsedQuestions;
    if (!questions || questions.length === 0) {
      this.showToast('Chưa có câu hỏi nào để lưu! Vui lòng dán dữ liệu và phân tích trước.', 'warning');
      return;
    }

    const saveBtn = document.getElementById('btn-lms-save');
    return this.withButtonLoading(saveBtn, async () => {
      let targetDeckId = document.getElementById('lms-deck-select')?.value;
      const targetSubjectId = document.getElementById('lms-subject-select')?.value || this.lastUsedSubjectId || (await db.ensureDefaultSubject()).id;
      this.setLastUsedSubject(targetSubjectId);
      const batchTopic = document.getElementById('lms-batch-topic')?.value?.trim() || '';

      // Create new deck if needed
      if (!targetDeckId || targetDeckId === '__new__') {
        const inputName = document.getElementById('lms-new-deck-name')?.value;
        const inputDesc = document.getElementById('lms-new-deck-desc')?.value;
        const deckName = inputName?.trim() || (batchTopic ? `LMS: ${batchTopic}` : 'Bộ câu hỏi LMS');
        const deckDesc = inputDesc?.trim() || 'Nhập từ LMS Moodle';

        const newDeck = await db.saveDeck({ name: deckName, description: deckDesc, subjectId: targetSubjectId });
        targetDeckId = newDeck.id;
      }

      const defaultLetters = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
      const cardsToSave = questions.map((q, idx) => {
        const isNumeric = q.type === 'numeric';
        const rawOptions = (!isNumeric && q.options) ? q.options.map((o, optIdx) => ({
          id: o.id || defaultLetters[optIdx] || `${optIdx + 1}`,
          text: o.text || (typeof o === 'string' ? o : '')
        })) : [];

        const optStrings = rawOptions.map(o => o.text);
        const chosenId = q.correct_option_id || 'a';
        const ansIdx = rawOptions.findIndex(o => o.id === chosenId);

        return {
          id: db.generateUniqueCardId(),
          deckId: targetDeckId,
          subjectId: targetSubjectId,
          type: isNumeric ? 'numeric' : 'multiple_choice',
          question: q.question,
          options: isNumeric ? [] : optStrings,
          rawOptions: isNumeric ? [] : rawOptions,
          correct_option_id: isNumeric ? null : chosenId,
          correctOptionId: isNumeric ? null : chosenId,
          correct_answer: isNumeric ? (q.correct_answer !== undefined && q.correct_answer !== null ? String(q.correct_answer).trim() : '') : null,
          answerIndex: ansIdx !== -1 ? ansIdx : 0,
          explanation: q.explanation || '',
          topic: q.topic || batchTopic || 'LMS',
          tag: q.topic || batchTopic || 'LMS',
          tags: ['Nguồn: LMS', ...(q.topic ? [q.topic] : []), ...(batchTopic ? [batchTopic] : [])],
          difficulty: q.difficulty || 'medium',
          source: 'lms', // Explicit LMS source for Part A
          needsReview: Boolean(q.needs_review || q.needsReview),
          needs_review: Boolean(q.needs_review || q.needsReview),
          reviewReason: q.reviewReason || q.reviewWarning || (Boolean(q.needs_review || q.needsReview) ? 'Cần kiểm tra' : ''),
          reviewWarning: q.reviewWarning || (Boolean(q.needs_review || q.needsReview) ? 'Cần kiểm tra' : ''),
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

      // Create snapshot backup before saving
      await db.createSnapshot('before_lms_import_' + targetDeckId);
      await db.saveCardsBatch(cardsToSave, { forceNew: true });

      // Update active session if studying this deck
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
      Confetti.fire({ count: 60, duration: 2500 });

      // Clear preview & input
      const rawInput = document.getElementById('lms-raw-input');
      if (rawInput) rawInput.value = '';
      this.clearLmsPreview();

      await this.updateGlobalStats();
      this.navigateTo('bank');
    }, 'Đang lưu...');
  },

  // --- STATS VIEW ---
  async renderStatsView() {
    if (!this._renderSeq) this._renderSeq = { dashboard: 0, decks: 0, bank: 0, stats: 0 };
    const seq = ++this._renderSeq.stats;
    const startRev = (typeof db !== 'undefined' && db && db.revision) ? db.revision : 1;

    const [allCards, logs, streak, subjects, decks] = await Promise.all([
      db.getAllCards(),
      db.getRecentLogs(2000),
      db.getMeta('streak', { count: 0, history: [] }),
      db.getAllSubjects(),
      db.getAllDecks()
    ]);
    if (seq !== this._renderSeq.stats) return;

    // States breakdown & accuracy calculation
    let states = null;
    let accPct = 0;
    let totalReviews = logs.length;
    let statsWorkerRes = null;

    if (typeof PERF_CONFIG !== 'undefined' && PERF_CONFIG.USE_WEB_WORKER) {
      try {
        // Project lightweight payload without question/options/explanation/base64 image
        const lightCards = new Array(allCards.length);
        for (let i = 0; i < allCards.length; i++) {
          const c = allCards[i];
          lightCards[i] = {
            topic: c.topic,
            tag: c.tag,
            subjectId: c.subjectId,
            srs: c.srs ? { state: c.srs.state, dueDate: c.srs.dueDate } : null,
            stats: c.stats ? {
              reviewsCount: c.stats.reviewsCount || 0,
              correctCount: c.stats.correctCount || 0,
              incorrectCount: c.stats.incorrectCount || 0
            } : null
          };
        }
        const lightLogs = new Array(logs.length);
        for (let i = 0; i < logs.length; i++) {
          const l = logs[i];
          lightLogs[i] = { timestamp: l.timestamp, isCorrect: l.isCorrect };
        }
        statsWorkerRes = await this.callWorker('COMPUTE_STATS', { cards: lightCards, logs: lightLogs });
        if (seq !== this._renderSeq.stats) return;
        if (statsWorkerRes && statsWorkerRes.states) {
          states = statsWorkerRes.states;
          accPct = statsWorkerRes.accPct;
          totalReviews = statsWorkerRes.totalReviews;
        }
      } catch (err) {
        console.warn('[WebWorker] Stats worker error, falling back:', err);
      }
    }

    if (!states) {
      states = { new: 0, learning: 0, review: 0, mastered: 0 };
      allCards.forEach(c => {
        const s = c.srs?.state || 'new';
        states[s] = (states[s] || 0) + 1;
      });
      const correctReviews = logs.filter(l => l.isCorrect).length;
      accPct = totalReviews > 0 ? Math.round((correctReviews / totalReviews) * 100) : 0;
    }

    const totalBreakdown = (states.new || 0) + (states.learning || 0) + (states.review || 0) + (states.mastered || 0);
    const pctNew = totalBreakdown > 0 ? Math.round(((states.new || 0) / totalBreakdown) * 100) : 0;
    const pctLearning = totalBreakdown > 0 ? Math.round(((states.learning || 0) / totalBreakdown) * 100) : 0;
    const pctReview = totalBreakdown > 0 ? Math.round(((states.review || 0) / totalBreakdown) * 100) : 0;
    const pctMastered = totalBreakdown > 0 ? Math.max(0, 100 - pctNew - pctLearning - pctReview) : 0;

    const elNew = document.getElementById('stat-breakdown-new');
    const elLearning = document.getElementById('stat-breakdown-learning');
    const elReview = document.getElementById('stat-breakdown-review');
    const elMastered = document.getElementById('stat-breakdown-mastered');
    if (elNew) elNew.textContent = states.new;
    if (elLearning) elLearning.textContent = states.learning;
    if (elReview) elReview.textContent = states.review;
    if (elMastered) elMastered.textContent = states.mastered;

    const badgeNew = document.getElementById('stat-pct-new');
    const badgeLearning = document.getElementById('stat-pct-learning');
    const badgeReview = document.getElementById('stat-pct-review');
    const badgeMastered = document.getElementById('stat-pct-mastered');
    if (badgeNew) badgeNew.textContent = `${pctNew}%`;
    if (badgeLearning) badgeLearning.textContent = `${pctLearning}%`;
    if (badgeReview) badgeReview.textContent = `${pctReview}%`;
    if (badgeMastered) badgeMastered.textContent = `${pctMastered}%`;

    const barNew = document.getElementById('sm2-bar-new');
    const barLearning = document.getElementById('sm2-bar-learning');
    const barReview = document.getElementById('sm2-bar-review');
    const barMastered = document.getElementById('sm2-bar-mastered');
    if (barNew) barNew.style.width = `${pctNew}%`;
    if (barLearning) barLearning.style.width = `${pctLearning}%`;
    if (barReview) barReview.style.width = `${pctReview}%`;
    if (barMastered) barMastered.style.width = `${pctMastered}%`;

    const elAccPct = document.getElementById('stat-acc-pct');
    if (elAccPct) elAccPct.textContent = `${accPct}%`;
    const elTotalReviews = document.getElementById('stat-total-reviews');
    if (elTotalReviews) elTotalReviews.textContent = totalReviews;
    const elViewStreak = document.getElementById('stat-view-streak');
    if (elViewStreak) elViewStreak.textContent = `${streak.count} ngày`;

    // Render Recent Activity Logs
    const logList = document.getElementById('stats-recent-logs');
    if (logList) {
      if (logs.length === 0) {
        logList.innerHTML = this.renderEmptyState({
          icon: 'clock',
          title: 'Chưa có lịch sử học tập',
          desc: 'Hoàn thành phiên ôn tập đầu tiên để ghi nhận tiến độ.',
          actions: [{ label: 'Bắt đầu ôn tập', onclick: "App.navigateTo('dashboard')", variant: 'secondary btn-sm' }],
          compact: true
        });
      } else {
        let html = '';
        logs.slice(0, 15).forEach(l => {
          const d = new Date(l.timestamp).toLocaleDateString('vi-VN', {
            hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit'
          });
          const badge = l.isCorrect 
            ? '<span style="color: var(--success); font-weight: 700;">✓ Đúng</span>' 
            : '<span style="color: var(--danger); font-weight: 700;">✗ Sai</span>';
          html += `
            <div style="display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid var(--border-color); font-size: 0.9rem;">
              <span>${this._escapeHtml(d)} (${this._escapeHtml(l.mode || 'quiz')})</span>
              <span>${badge}</span>
            </div>
          `;
        });
        logList.innerHTML = html;
      }
    }

    await this.renderContributionHeatmap(statsWorkerRes?.heatmapMap || null);
    if (seq !== this._renderSeq.stats) return;
    await this.renderSubjectPerformanceTable(allCards, {
      subjects,
      decks,
      subjectStats: statsWorkerRes?.subjectStats || null
    });
    if (seq !== this._renderSeq.stats) return;
    await this.renderTopicPerformanceTable(allCards, statsWorkerRes?.topicStats || null);
    if (seq !== this._renderSeq.stats) return;
    this.observeUnrevealedItems();
    if (seq === this._renderSeq.stats) {
      if (this._viewRendered) this._viewRendered.stats = true;
      if (this._renderedViewRevision) this._renderedViewRevision.stats = startRev;
    }
  },

  // --- SECTION 5: CARD ACTIONS & FOCUS MODE ---
  updateStudyCardActionsUI(card) {
    if (!card) return;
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

    const bookmarkBtns = [
      document.getElementById('btn-card-bookmark'),
      document.getElementById('btn-flashcard-bookmark')
    ].filter(Boolean);

    bookmarkBtns.forEach(btn => {
      btn.classList.toggle('active-bookmark', isBookmarked);
      btn.title = isBookmarked ? 'Bỏ lưu câu hỏi' : 'Lưu câu hỏi quan trọng';
      btn.innerHTML = isBookmarked ? this.getMonoSvg('star', 'mono-icon') : '<svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>';
    });

    const flagBtns = [
      document.getElementById('btn-card-flag'),
      document.getElementById('btn-flashcard-flag')
    ].filter(Boolean);

    flagBtns.forEach(btn => {
      btn.classList.toggle('active-flag', isFlagged);
      btn.title = isFlagged ? 'Bỏ cờ diễn đạt chưa rõ' : 'Đánh dấu diễn đạt chưa rõ';
      btn.innerHTML = this.getMonoSvg('flag', 'mono-icon');
    });
  },

  async toggleCurrentCardBookmark() {
    if (!this.activeSession) return;
    const card = this.activeSession.cards[this.activeSession.currentIndex];
    if (!card) return;
    const updated = await db.toggleBookmark(card.id);
    const nextState = Boolean(updated?.isBookmarked ?? updated?.bookmarked ?? false);
    card.bookmarked = nextState;
    card.isBookmarked = nextState;
    this.updateStudyCardActionsUI(card);
    this.showToast(nextState ? 'Đã lưu câu hỏi vào danh sách' : 'Đã bỏ lưu câu hỏi', 'info');
  },

  async toggleCurrentCardFlag() {
    if (!this.activeSession) return;
    const card = this.activeSession.cards[this.activeSession.currentIndex];
    if (!card) return;
    const updated = await db.toggleFlag(card.id);
    const nextState = Boolean(updated?.isFlagged ?? updated?.flagged ?? false);
    card.flagged = nextState;
    card.isFlagged = nextState;
    this.updateStudyCardActionsUI(card);
    this.showToast(nextState ? 'Đã gắn cờ "Diễn đạt chưa rõ"' : 'Đã bỏ gắn cờ', 'info');
  },

  toggleFocusMode() {
    document.body.classList.toggle('focus-mode-active');
    const isFocus = document.body.classList.contains('focus-mode-active');
    const btn = document.getElementById('btn-card-focus');
    if (btn) btn.classList.toggle('active', isFocus);
    this.showToast(isFocus ? 'Đã bật Chế độ tập trung (ESC để thoát)' : 'Đã thoát Chế độ tập trung', 'info');
  },

  // --- PER-QUESTION COUNTDOWN TIMER ---
  perQuestionTimerTimeout: null,
  _perQTimerRafId: null,
  _perQTimerToken: 0,

  async startPerQuestionTimer() {
    this.clearPerQuestionTimer();
    const token = this._perQTimerToken;

    const enabled = await db.getMeta('perQTimerEnabled', false);
    if (token !== this._perQTimerToken || !enabled) return;

    const rawSeconds = await db.getMeta('perQSeconds', 30);
    if (token !== this._perQTimerToken) return;
    const seconds = Math.max(1, Number(rawSeconds) || 30);

    const track = document.getElementById('per-q-timer-wrap');
    const bar = document.getElementById('per-q-timer-bar');
    if (!track || !bar) return;

    if (this._perQTimerRafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._perQTimerRafId);
      this._perQTimerRafId = null;
    }
    if (this.perQuestionTimerTimeout) {
      clearTimeout(this.perQuestionTimerTimeout);
      this.perQuestionTimerTimeout = null;
    }

    track.style.display = 'block';
    bar.style.transition = 'none';
    bar.style.width = '100%';
    bar.style.transformOrigin = '0% 50%';
    bar.style.transform = 'scaleX(1)';

    const startAnim = () => {
      if (token !== this._perQTimerToken) return;
      this._perQTimerRafId = null;
      bar.style.transition = `transform ${seconds}s linear`;
      bar.style.transform = 'scaleX(0)';
    };

    if (typeof requestAnimationFrame === 'function') {
      this._perQTimerRafId = requestAnimationFrame(() => {
        if (token !== this._perQTimerToken) return;
        this._perQTimerRafId = requestAnimationFrame(startAnim);
      });
    } else {
      startAnim();
    }

    this.perQuestionTimerTimeout = setTimeout(() => {
      if (token !== this._perQTimerToken) return;
      this.perQuestionTimerTimeout = null;
      if (typeof sounds !== 'undefined' && typeof sounds.playIncorrect === 'function') {
        sounds.playIncorrect();
      }
      this.showToast('Hết thời gian suy nghĩ cho câu hỏi này!', 'warning');
    }, seconds * 1000);
  },

  clearPerQuestionTimer() {
    this._perQTimerToken = (this._perQTimerToken || 0) + 1;
    if (this._perQTimerRafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this._perQTimerRafId);
      this._perQTimerRafId = null;
    }
    if (this.perQuestionTimerTimeout) {
      clearTimeout(this.perQuestionTimerTimeout);
      this.perQuestionTimerTimeout = null;
    }
    const track = document.getElementById('per-q-timer-wrap');
    const bar = document.getElementById('per-q-timer-bar');
    if (track) track.style.display = 'none';
    if (bar) {
      bar.style.transition = 'none';
      bar.style.transform = 'scaleX(1)';
    }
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
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" onclick="App.selectEditCardSubject('${this._escapeJsAttr(s.id)}', '${this._escapeJsAttr(s.name)}')">
            <span>${this.renderSubjectIcon(s.icon)} ${this._escapeHtml(s.name)}</span>
          </button>
        `;
      });
      menuHtml += `
        <div style="border-top: 1px solid var(--accent-soft); margin: 4px 0;"></div>
        <button type="button" class="cyber-dropdown-item" style="color: var(--accent-primary);" onclick="App.openCreateSubjectModal('edit-card')">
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

    document.getElementById('edit-card-id').value = ''; // empty indicates new card
    document.getElementById('edit-card-topic').value = '';
    this.selectEditCardDifficulty('medium');
    document.getElementById('edit-card-question').value = '';

    document.getElementById('edit-card-opt-a').value = '';
    document.getElementById('edit-card-opt-b').value = '';
    document.getElementById('edit-card-opt-c').value = '';
    document.getElementById('edit-card-opt-d').value = '';

    this.selectEditCardCorrect('a');
    document.getElementById('edit-card-explanation').value = '';

    // Reset images for all fields
    this.setEditCardQuestionImages([]);
    ['a', 'b', 'c', 'd'].forEach(k => this.setEditCardImage(k, null));

    const previewBox = document.getElementById('edit-card-preview-box');
    if (previewBox) previewBox.style.display = 'none';

    const modal = document.getElementById('modal-edit-card');
    if (modal) this._showModal(modal);
  },

  openEditCardModal(card) {
    const subjGroup = document.getElementById('edit-card-subject-group');
    if (subjGroup) subjGroup.style.display = 'none'; // Keep card in its existing subject
    const group = document.getElementById('edit-card-deck-group');
    if (group) group.style.display = 'none'; // Keep card in its existing deck

    const title = document.querySelector('#modal-edit-card .modal-title');
    if (title) title.textContent = 'Sửa Nhanh Nội Dung Câu Hỏi';

    document.getElementById('edit-card-id').value = card.id;
    document.getElementById('edit-card-topic').value = card.topic || card.tag || '';
    this.selectEditCardDifficulty(card.difficulty || 'medium');
    document.getElementById('edit-card-question').value = card.question || '';

    ['a', 'b', 'c', 'd'].forEach((letterKey, i) => {
      const el = document.getElementById(`edit-card-opt-${letterKey}`);
      if (el) {
        const rawText = this.getCardRawOptionAt(card, i);
        const { cleanText } = this.cleanOptionText(rawText, i);
        el.value = cleanText;
      }
    });

    const letters = ['a', 'b', 'c', 'd'];
    const ansIdx = this.getCorrectOptionIndex(card);
    const curCorrect = letters[ansIdx] || 'a';
    this.selectEditCardCorrect(curCorrect);

    document.getElementById('edit-card-explanation').value = card.explanation || '';

    // Load question and option images into edit modal
    this.setEditCardQuestionImages(this.getCardImages(card));
    ['a', 'b', 'c', 'd'].forEach((letterKey, i) => {
      const rawOpt = card.rawOptions && card.rawOptions[i];
      const optImg = (rawOpt && rawOpt.image) || (card.options && card.options[i] && card.options[i].image) || null;
      this.setEditCardImage(letterKey, optImg);
    });

    const previewBox = document.getElementById('edit-card-preview-box');
    if (previewBox) previewBox.style.display = 'none';

    const modal = document.getElementById('modal-edit-card');
    if (modal) this._showModal(modal);
  },

  toggleEditCardSubjectDropdown(e) {
    this._toggleCyberDropdownById('edit-card-subject-dropdown-wrap', e);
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
        const onclickAttr = item.getAttribute('onclick') || '';
        item.classList.toggle('active', onclickAttr.includes(`'${subjectId}'`));
      });
    }
    this.setLastUsedSubject(subjectId);
    this.closeAllCyberDropdowns();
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
            <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" onclick="App.selectEditCardDeck('${this._escapeJsAttr(d.id)}', '${this._escapeJsAttr(d.name)}')">
              <span>${this._escapeHtml(d.name)}</span>
            </button>
          `;
        });
        deckMenu.innerHTML = menuHtml;
        const currentDeckObj = decks.find(d => d.id === selectedDeckId) || decks[0];
        if (deckLabel) deckLabel.textContent = currentDeckObj ? currentDeckObj.name : 'Chọn bộ thẻ...';
      } else {
        deckMenu.innerHTML = `
          <button type="button" class="cyber-dropdown-item active" onclick="App.selectEditCardDeck('__new__', '+ Tự động tạo bộ thẻ mới')">
            <span>+ Tự động tạo bộ thẻ mới</span>
          </button>
        `;
        if (deckLabel) deckLabel.textContent = '+ Tự động tạo bộ thẻ mới';
      }
    }
  },

  toggleEditCardDeckDropdown(e) {
    this._toggleCyberDropdownById('edit-card-deck-dropdown-wrap', e);
  },

  selectEditCardDeck(deckId, deckName) {
    const select = document.getElementById('edit-card-deck-select');
    if (select) select.value = deckId;
    const label = document.getElementById('edit-card-deck-dropdown-label');
    if (label) label.textContent = deckName;
    const menu = document.getElementById('edit-card-deck-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const onclickAttr = item.getAttribute('onclick') || '';
        item.classList.toggle('active', onclickAttr.includes(`'${deckId}'`));
      });
    }
    this.closeAllCyberDropdowns();
  },

  toggleEditCardDiffDropdown(e) {
    this._toggleCyberDropdownById('edit-card-diff-dropdown-wrap', e);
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
        const onclickAttr = item.getAttribute('onclick') || '';
        item.classList.toggle('active', onclickAttr.includes(`'${diff}'`));
      });
    }
    this.closeAllCyberDropdowns();
  },

  toggleEditCardCorrectDropdown(e) {
    this._toggleCyberDropdownById('edit-card-correct-dropdown-wrap', e);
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
        const onclickAttr = item.getAttribute('onclick') || '';
        item.classList.toggle('active', onclickAttr.includes(`'${lower}'`));
      });
    }
    this.closeAllCyberDropdowns();
  },

  toggleEditCardPreview() {
    const previewBox = document.getElementById('edit-card-preview-box');
    const previewContent = document.getElementById('edit-card-preview-content');
    if (!previewBox || !previewContent) return;

    if (previewBox.style.display === 'block') {
      previewBox.style.display = 'none';
      return;
    }

    const q = document.getElementById('edit-card-question').value;
    const a = document.getElementById('edit-card-opt-a').value;
    const b = document.getElementById('edit-card-opt-b').value;
    const c = document.getElementById('edit-card-opt-c').value;
    const d = document.getElementById('edit-card-opt-d').value;
    const exp = document.getElementById('edit-card-explanation').value;
    const correct = document.getElementById('edit-card-correct').value.toUpperCase();

    const qImgs = this.getCardImages({ images: this._editCardImages?.question });
    const aImg = this._editCardImages?.['a'];
    const bImg = this._editCardImages?.['b'];
    const cImg = this._editCardImages?.['c'];
    const dImg = this._editCardImages?.['d'];

    previewContent.innerHTML = `
      <div style="font-weight: 700; margin-bottom: 6px;">Câu hỏi:</div>
      <div style="margin-bottom: 12px; font-size: 1rem;">
        ${this._escapeHtml(q)}
        ${qImgs.length ? this.renderCardImagesHtml(qImgs, 'Ảnh câu hỏi', true) : ''}
      </div>
      <div style="font-weight: 700; margin-bottom: 6px;">Các lựa chọn:</div>
      <div style="display: flex; flex-direction: column; gap: 4px; margin-bottom: 12px;">
        <div><b>A:</b> ${this._escapeHtml(a)} ${correct === 'A' ? '✓' : ''} ${aImg ? this.renderCardImageHtml(aImg, 'Ảnh A', true) : ''}</div>
        <div><b>B:</b> ${this._escapeHtml(b)} ${correct === 'B' ? '✓' : ''} ${bImg ? this.renderCardImageHtml(bImg, 'Ảnh B', true) : ''}</div>
        ${c || cImg ? `<div><b>C:</b> ${this._escapeHtml(c)} ${correct === 'C' ? '✓' : ''} ${cImg ? this.renderCardImageHtml(cImg, 'Ảnh C', true) : ''}</div>` : ''}
        ${d || dImg ? `<div><b>D:</b> ${this._escapeHtml(d)} ${correct === 'D' ? '✓' : ''} ${dImg ? this.renderCardImageHtml(dImg, 'Ảnh D', true) : ''}</div>` : ''}
      </div>
      <div style="font-weight: 700; margin-bottom: 6px;">Giải thích:</div>
      <div>${this._escapeHtml(exp)}</div>
    `;

    previewBox.style.display = 'block';
    this.renderMath(previewContent);
  },

  async saveCardEdit() {
    const cardId = document.getElementById('edit-card-id').value;

    const topic = document.getElementById('edit-card-topic').value.trim() || 'Chung';
    const difficulty = document.getElementById('edit-card-difficulty').value;
    const question = document.getElementById('edit-card-question').value.trim();

    const optA = document.getElementById('edit-card-opt-a').value.trim();
    const optB = document.getElementById('edit-card-opt-b').value.trim();
    const optC = document.getElementById('edit-card-opt-c').value.trim();
    const optD = document.getElementById('edit-card-opt-d').value.trim();

    const questionImages = this.getCardImages({ images: this._editCardImages?.question });
    const questionImage = questionImages[0] || '';
    const imgA = this._editCardImages?.['a'] || null;
    const imgB = this._editCardImages?.['b'] || null;
    const imgC = this._editCardImages?.['c'] || null;
    const imgD = this._editCardImages?.['d'] || null;

    if (!question) {
      this.showToast('Vui lòng nhập nội dung câu hỏi.', 'warning');
      return;
    }

    const options = [optA, optB];
    if (optC || imgC) options.push(optC);
    if (optD || imgD) options.push(optD);

    if (options.length < 2) {
      this.showToast('Cần ít nhất 2 lựa chọn A và B.', 'warning');
      return;
    }

    const letterMap = { a: 0, b: 1, c: 2, d: 3 };
    const correctLetter = document.getElementById('edit-card-correct').value;
    let answerIndex = letterMap[correctLetter] ?? 0;
    if (answerIndex >= options.length) answerIndex = 0;

    const explanation = document.getElementById('edit-card-explanation').value.trim();

    const defaultLetters = ['a', 'b', 'c', 'd'];
    const cleanOpts = options.map((t, idx) => this.cleanOptionText(t, idx).cleanText);
    const formattedOpts = cleanOpts.map((t, idx) => {
      const letter = defaultLetters[idx].toUpperCase();
      return t ? `${letter}. ${t}` : `${letter}.`;
    });
    const rawOpts = cleanOpts.map((t, idx) => {
      const optImage = (idx === 0 ? imgA : (idx === 1 ? imgB : (idx === 2 ? imgC : imgD)));
      const entry = { id: defaultLetters[idx], text: t };
      if (optImage) entry.image = optImage;
      return entry;
    });
    const chosenId = defaultLetters[answerIndex] || 'a';
    const seenCleanOpts = new Set();
    let hasDuplicateOptions = false;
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

    try {
      if (cardId) {
        // 1. UPDATE EXISTING CARD
        const updates = {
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
          explanation,
          hasDuplicateOptions,
          needsReview: false,
          needs_review: false,
          reviewReason: '',
          reviewWarning: '',
          ...(this._hasMissingImageTag(question) || cleanOpts.some(t => this._hasMissingImageTag(t)) ? { ignoreMissingImage: false } : {})
        };

        const savedCard = await db.updateCardContent(cardId, updates);

        // Update in-memory session if card is currently active
        if (this.activeSession) {
          const idx = this.activeSession.cards.findIndex(c => c.id === cardId);
          if (idx !== -1) {
            Object.assign(this.activeSession.cards[idx], savedCard || updates);
            if (typeof db._attachCardImageGetter === 'function') {
              db._attachCardImageGetter(this.activeSession.cards[idx]);
            }
            if (this.currentView === 'study') {
              this.renderActiveStudyCard();
            }
          }
        }

        this.showToast('Đã lưu chỉnh sửa câu hỏi thành công!', 'success');
      } else {
        // 2. CREATE NEW CARD (ADD QUESTION WITHOUT OVERWRITING)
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
          question,
          images: questionImages,
          options: formattedOpts,
          rawOptions: rawOpts,
          answerIndex,
          correct_option_id: chosenId,
          correctOptionId: chosenId,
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

        // Append new question safely without data loss
        await db.saveCard(newCard, { forceNew: true });

        // Safe state update: append using spread operator to activeSession if currently studying this deck
        if (this.activeSession && this.activeSession.deckId === targetDeckId) {
          this.activeSession.cards = [...(this.activeSession.cards || []), newCard];
        }

        this.showToast('Đã thêm câu hỏi mới vào bộ thẻ thành công!', 'success');
        if (typeof Confetti !== 'undefined' && Confetti && typeof Confetti.fire === 'function') {
          Confetti.fire({ count: 40, duration: 2000 });
        }
      }

      // Refresh views to show the newly added / updated question immediately
      if (this.currentView === 'bank') {
        await this.renderQuestionBank();
      } else {
        if (this._viewRendered) this._viewRendered.bank = false;
        if (this.currentView === 'decks') {
          await this.renderDecks();
        }
      }
      await this.updateGlobalStats();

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

  // --- SESSION AUTO-SAVE & RESTORE ---
  _saveSessionTimer: null,
  saveActiveSessionState(immediate = false) {
    if (!this.activeSession) return;
    if (this._saveSessionTimer) {
      clearTimeout(this._saveSessionTimer);
      this._saveSessionTimer = null;
    }
    const doSave = () => {
      if (!this.activeSession) return;
      const s = this.activeSession;
      const state = {
        mode: s.mode,
        deckId: s.deckId,
        title: s.title,
        cardIds: s.cards.map(c => c.id),
        currentIndex: s.currentIndex,
        score: s.score || 0,
        correctCount: s.correctCount || 0,
        incorrectCount: s.incorrectCount || 0,
        blindMode: s.blindMode,
        userAnswers: s.userAnswers || {},
        savedAt: Date.now()
      };
      if (typeof db !== 'undefined' && db && typeof db.setMeta === 'function') {
        db.setMeta('activeSessionBackup', state);
      }
    };

    if (immediate) {
      doSave();
    } else {
      this._saveSessionTimer = setTimeout(doSave, 150);
    }
  },

  clearActiveSessionState() {
    if (this._saveSessionTimer) {
      clearTimeout(this._saveSessionTimer);
      this._saveSessionTimer = null;
    }
    if (typeof db !== 'undefined' && db && typeof db.setMeta === 'function') {
      db.setMeta('activeSessionBackup', null);
    }
    const banner = document.getElementById('session-restore-banner');
    if (banner) banner.style.display = 'none';
  },

  async resumeSavedSession() {
    const backup = await db.getMeta('activeSessionBackup', null);
    if (!backup || !backup.cardIds || backup.cardIds.length === 0) {
      this.clearActiveSessionState();
      return;
    }

    const cards = [];
    for (const id of backup.cardIds) {
      const c = await db.getCard(id);
      if (c) cards.push(c);
    }

    if (cards.length === 0) {
      this.clearActiveSessionState();
      this.showToast('Không tìm thấy dữ liệu câu hỏi của phiên học cũ.', 'warning');
      return;
    }

    this.activeSession = {
      mode: backup.mode || 'srs',
      deckId: backup.deckId,
      title: backup.title || 'Phiên học khôi phục',
      cards: cards,
      currentIndex: Math.min(backup.currentIndex || 0, cards.length - 1),
      score: backup.score || 0,
      correctCount: backup.correctCount || 0,
      incorrectCount: backup.incorrectCount || 0,
      blindMode: !!backup.blindMode,
      userAnswers: backup.userAnswers || {},
      answeredList: []
    };

    const banner = document.getElementById('session-restore-banner');
    if (banner) banner.style.display = 'none';

    this.navigateTo('study');
    this.showToast('Đã khôi phục phiên học trước đó!', 'success');
  },

  dismissSavedSession() {
    this.clearActiveSessionState();
    this.showToast('Đã bỏ qua phiên học trước đó.', 'info');
  },

  // --- CONTRIBUTION HEATMAP & TOPIC BREAKDOWN ---
  _formatLocalDateKey(d) {
    const dt = d instanceof Date ? d : new Date(d);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  },

  async renderContributionHeatmap(precomputedHeatmapMap = null) {
    const grid = document.getElementById('stats-heatmap-grid');
    if (!grid) return;

    const now = new Date();
    const todayStr = this._formatLocalDateKey(now);

    try {
      let data;
      if (precomputedHeatmapMap && typeof precomputedHeatmapMap === 'object') {
        data = [];
        for (let i = 364; i >= 0; i--) {
          const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
          const dateStr = this._formatLocalDateKey(d);
          const count = precomputedHeatmapMap[dateStr] || 0;
          let level = 0;
          if (count >= 10) level = 4;
          else if (count >= 6) level = 3;
          else if (count >= 3) level = 2;
          else if (count >= 1) level = 1;
          data.push({ date: dateStr, count, level });
        }
      } else {
        data = await db.getContributionHeatmapData(365);
      }
      grid.innerHTML = '';

      // Defensive guard against non-array data
      if (!Array.isArray(data)) {
        console.warn('[Heatmap] db.getContributionHeatmapData không trả về mảng:', data);
        if (data && typeof data === 'object') {
          data = Object.entries(data).map(([date, count]) => {
            const cnt = typeof count === 'number' ? count : (count?.count || 0);
            let level = 0;
            if (cnt >= 10) level = 4;
            else if (cnt >= 6) level = 3;
            else if (cnt >= 3) level = 2;
            else if (cnt >= 1) level = 1;
            return { date, count: cnt, level };
          });
        } else {
          data = [];
        }
      }

      // Calculate maximum streak
      let maxStreak = 0;
      let currentConsecutive = 0;
      data.forEach(d => {
        if (d.count > 0) {
          currentConsecutive++;
          if (currentConsecutive > maxStreak) maxStreak = currentConsecutive;
        } else {
          currentConsecutive = 0;
        }
      });
      const streakEl = document.getElementById('stats-max-streak');
      if (streakEl) streakEl.textContent = maxStreak;

      // DocumentFragment for batch DOM insert (perf: 1 reflow instead of 365)
      const fragment = document.createDocumentFragment();
      let todayCell = null;
      data.forEach(day => {
        const cell = document.createElement('div');
        cell.className = `heatmap-cell level-${day.level || 0}`;
        cell.title = `Ngày ${day.date}: ${day.count} lượt ôn tập`;
        if (day.date === todayStr) {
          cell.classList.add('today');
          todayCell = cell;
        }
        fragment.appendChild(cell);
      });
      grid.appendChild(fragment);

      // Auto-scroll to today (rightmost edge) once DOM is ready
      requestAnimationFrame(() => this.scrollHeatmapToToday(false));
    } catch (err) {
      console.error('[Heatmap] Lỗi khi render contribution heatmap:', err);
    }
  },

  // Scroll heatmap wrapper to show today's cell (rightmost, keeping at least 24px-32px safety right buffer)
  scrollHeatmapToToday(smooth = false) {
    const wrap = document.getElementById('heatmap-scroll-wrap');
    if (wrap) {
      // scroll to right edge; with padding-right: 32px on the wrap and grid, today cell naturally stays >= 24px-32px from right border
      const targetLeft = wrap.scrollWidth;
      if (smooth) {
        wrap.scrollTo({ left: targetLeft, behavior: 'smooth' });
      } else {
        wrap.scrollLeft = targetLeft;
      }
    }
  },

  async renderTopicPerformanceTable(cachedCards = null, precomputedTopicStats = null) {
    const tbody = document.getElementById('stats-topic-tbody');
    if (!tbody) return;

    let list;
    if (Array.isArray(precomputedTopicStats)) {
      list = [...precomputedTopicStats];
    } else {
      const allCards = cachedCards || await db.getAllCards();
      const topicsMap = {};

      allCards.forEach(c => {
        const topic = c.topic || c.tag || 'Chung';
        if (!topicsMap[topic]) {
          topicsMap[topic] = {
            topic,
            total: 0,
            reviewed: 0,
            correct: 0,
            incorrect: 0
          };
        }
        topicsMap[topic].total++;
        if (c.stats?.reviewsCount > 0) {
          topicsMap[topic].reviewed++;
        }
        topicsMap[topic].correct += (c.stats?.correctCount || 0);
        topicsMap[topic].incorrect += (c.stats?.incorrectCount || 0);
      });

      list = Object.values(topicsMap);
    }
    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5">${this.renderEmptyState({
        icon: 'chart',
        title: 'Chưa có chủ đề nào',
        desc: 'Thêm câu hỏi có chủ đề để phân tích điểm mạnh và điểm yếu.',
        compact: true
      })}</td></tr>`;
      return;
    }

    list.sort((a, b) => {
      const totA = a.correct + a.incorrect;
      const accA = totA > 0 ? (a.correct / totA) : 1;
      const totB = b.correct + b.incorrect;
      const accB = totB > 0 ? (b.correct / totB) : 1;
      return accA - accB;
    });

    let html = '';
    list.forEach(t => {
      const attempts = t.correct + t.incorrect;
      const acc = attempts > 0 ? Math.round((t.correct / attempts) * 100) : null;
      const accColor = acc === null ? 'var(--text-muted)' : acc >= 80 ? 'var(--success)' : acc >= 50 ? '#F59E0B' : 'var(--danger)';
      const accText = acc === null ? 'Chưa thi' : `${acc}%`;

      html += `
        <tr style="border-bottom: 1px solid var(--border-color);">
          <td style="padding: 10px 12px; font-weight: 600;">${this._escapeHtml(t.topic)}</td>
          <td style="padding: 10px 12px; text-align: center;">${t.total}</td>
          <td style="padding: 10px 12px; text-align: center;">${t.reviewed}</td>
          <td style="padding: 10px 12px; text-align: center; color: var(--success);">${t.correct}</td>
          <td style="padding: 10px 12px; text-align: center; font-weight: 700; color: ${accColor};">${accText}</td>
        </tr>
      `;
    });
    tbody.innerHTML = html;
  },

  // Helper to normalize any difficulty representation (English, Vietnamese, numeric, case-insensitive)
  normalizeDifficulty(diff) {
    if (!diff) return 'medium';
    if (typeof diff === 'object' && diff !== null) {
      diff = diff.name || diff.level || diff.value || diff.label || 'medium';
    }
    const s = String(diff).trim().toLowerCase();
    if (s === 'easy' || s === 'dễ' || s === 'de' || s === '1') return 'easy';
    if (s === 'hard' || s === 'khó' || s === 'kho' || s === '3') return 'hard';
    if (s === 'medium' || s === 'vừa' || s === 'vua' || s === 'trung bình' || s === 'normal' || s === '2') return 'medium';
    return 'medium';
  },

  // Part C: Fisher-Yates array shuffle helper
  shuffleArray(array) {
    if (!array || !Array.isArray(array)) return [];
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  },

  // Part B: Numeric answer comparison with 3-decimal rounding and comma/period support
  compareNumericAnswer(userVal, correctVal) {
    if (userVal === undefined || userVal === null || userVal === '') return false;
    if (correctVal === undefined || correctVal === null || correctVal === '') return false;

    const normalizeNum = (val) => {
      if (typeof val === 'number') return isNaN(val) ? null : val;
      const str = String(val).trim().replace(',', '.');
      const parsed = parseFloat(str);
      return isNaN(parsed) ? null : parsed;
    };

    const userNum = normalizeNum(userVal);
    const correctNum = normalizeNum(correctVal);

    if (userNum === null || correctNum === null) return false;

    const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
    const userR3 = round3(userNum);
    const correctR3 = round3(correctNum);

    return Math.abs(userR3 - correctR3) < 0.0001;
  },

  // --- UNIFIED QUESTION BANK CONTROLLER ---
  bankFilters: {
    search: '',
    deckId: '',
    topic: '',
    difficulty: '',
    source: '',
    bookmarkOnly: false,
    flagOnly: false,
    reviewOnly: false
  },
  currentFilteredBankCards: [],

  _resumeBankInfiniteScroll: null,

  _disconnectBankObservers() {
    if (this._bankScrollObserver) {
      this._bankScrollObserver.disconnect();
      this._bankScrollObserver = null;
    }
    if (this._bankCardRevealObserver) {
      this._bankCardRevealObserver.disconnect();
      this._bankCardRevealObserver = null;
    }
  },

  async renderQuestionBank() {
    if (!this._renderSeq) this._renderSeq = { dashboard: 0, decks: 0, bank: 0, stats: 0 };
    const seq = ++this._renderSeq.bank;

    const subjects = await db.getAllSubjects();
    if (seq !== this._renderSeq.bank) return;
    const startRev = (typeof db !== 'undefined' && db && db.revision) ? db.revision : 1;
    if (!this.currentBankSubjectId) {
      this.currentBankSubjectId = this.lastUsedSubjectId || subjects[0]?.id || '__all__';
    }
    const targetBankSubj = this.currentBankSubjectId;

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
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" onclick="App.selectBankSubject('${this._escapeJsAttr(s.id)}')">
            <span>${this.renderSubjectIcon(s.icon)} ${this._escapeHtml(s.name)}</span>
          </button>
        `;
      });
      menuHtml += `
        <div style="border-top: 1px solid var(--accent-soft); margin: 4px 0;"></div>
        <button type="button" class="cyber-dropdown-item ${this.currentBankSubjectId === '__all__' ? 'active' : ''}" onclick="App.selectBankSubject('__all__')">
          <span>${this.getMonoSvg('globe')} Tất cả môn</span>
        </button>
        <button type="button" class="cyber-dropdown-item" style="color: var(--accent-primary);" onclick="App.openCreateSubjectModal('bank')">
          <span>${this.getMonoSvg('plus')} Tạo môn mới...</span>
        </button>
      `;
      bankSubjMenu.innerHTML = menuHtml;
    }

    const decksMap = {};
    decks.forEach(d => { decksMap[d.id] = d.name; });

    // Count cards per deck (scoped to current subject)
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
        <button type="button" class="cyber-dropdown-item ${curDeckId === '' ? 'active' : ''}" onclick="App.selectBankDeck('')">
          <span>Mọi bộ thẻ</span>
          <span class="item-count">(${allCards.length})</span>
        </button>
      `;
      decks.forEach(d => {
        const isActive = curDeckId === d.id;
        const escapedDeckName = this._escapeHtml(d.name);
        const escapedDeckIdJs = this._escapeJsAttr(d.id);
        deckMenuHtml += `
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" title="${escapedDeckName}" onclick="App.selectBankDeck('${escapedDeckIdJs}')">
            <span>${escapedDeckName}</span>
            <span class="item-count">(${deckCounts[d.id] || 0})</span>
          </button>
        `;
      });
      deckMenu.innerHTML = deckMenuHtml;
    }

    const deckScopedCards = curDeckId ? allCards.filter(c => c.deckId === curDeckId) : allCards;

    // Safely extract unique string topics from deckScopedCards without placeholder or object leaks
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

    // Populate topic dropdown & horizontal chips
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

    // Populate Cyber Violet topic dropdown
    const topicMenu = document.getElementById('bank-topic-dropdown-menu');
    const topicLabel = document.getElementById('bank-topic-dropdown-label');
    if (topicLabel) {
      topicLabel.textContent = curTopic ? curTopic : 'Chọn chủ đề / chương';
    }
    if (topicMenu) {
      let menuHtml = `
        <button type="button" class="cyber-dropdown-item ${curTopic === '' ? 'active' : ''}" onclick="App.selectBankTopic('')">
          <span>Tất cả chủ đề</span>
          <span class="item-count">(${deckScopedCards.length})</span>
        </button>
      `;
      uniqueTopics.forEach(topName => {
        const isActive = curTopic === topName;
        const escapedTopic = this._escapeHtml(topName);
        const escapedTopicJs = this._escapeJsAttr(topName);
        menuHtml += `
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" title="${escapedTopic}" onclick="App.selectBankTopic('${escapedTopicJs}')">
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
        <button type="button" class="topic-filter-chip ${curTopic === '' ? 'active' : ''}" onclick="App.selectBankTopic('')">
          Tất cả (${deckScopedCards.length})
        </button>
      `;
      uniqueTopics.forEach(topName => {
        const isActive = curTopic === topName;
        const escapedTopic = this._escapeHtml(topName);
        const escapedTopicJs = this._escapeJsAttr(topName);
        chipsHtml += `
          <button type="button" class="topic-filter-chip ${isActive ? 'active' : ''}" onclick="App.selectBankTopic('${escapedTopicJs}')">
            ${escapedTopic} (${topicCounts[topName]})
          </button>
        `;
      });
      chipsContainer.innerHTML = chipsHtml;
    }

    // Count cards by normalized difficulty
    const diffCounts = { easy: 0, medium: 0, hard: 0 };
    deckScopedCards.forEach(c => {
      const d = this.normalizeDifficulty(c.difficulty);
      diffCounts[d] = (diffCounts[d] || 0) + 1;
    });

    // Populate / update difficulty dropdown with exact counts for manual verification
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

    // Populate / update Cyber Violet difficulty dropdown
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
      const items = diffMenu.querySelectorAll('.cyber-dropdown-item');
      items.forEach(it => {
        const onclickAttr = it.getAttribute('onclick') || '';
        const isMatch = (curDiff === '' && onclickAttr.includes("('')")) ||
                        (curDiff === 'easy' && onclickAttr.includes("('easy')")) ||
                        (curDiff === 'medium' && onclickAttr.includes("('medium')")) ||
                        (curDiff === 'hard' && onclickAttr.includes("('hard')"));
        it.classList.toggle('active', isMatch);
      });
    }

    // Helper predicates for clean boolean status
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

    // Update count labels (synced with selected deck)
    const bookmarkCount = deckScopedCards.filter(isCardBookmarked).length;
    const flagCount = deckScopedCards.filter(isCardFlagged).length;
    const reviewCount = deckScopedCards.filter(c => this.isCardNeedsReview(c)).length;
    const bCountEl = document.getElementById('bank-count-bookmark');
    const fCountEl = document.getElementById('bank-count-flag');
    const rCountEl = document.getElementById('bank-count-review');
    if (bCountEl) bCountEl.textContent = bookmarkCount;
    if (fCountEl) fCountEl.textContent = flagCount;
    if (rCountEl) rCountEl.textContent = reviewCount;

    const rBtnEl = document.getElementById('bank-filter-review');
    if (rBtnEl) {
      const isReviewActive = Boolean(this.bankFilters.reviewOnly);
      rBtnEl.classList.toggle('active', isReviewActive);
      rBtnEl.classList.toggle('btn-primary', isReviewActive);
      rBtnEl.classList.toggle('has-items', reviewCount > 0 && !isReviewActive);
      if (typeof rBtnEl.setAttribute === 'function') {
        rBtnEl.setAttribute('aria-pressed', isReviewActive ? 'true' : 'false');
      }
    }

    // Filter
    const q = this.bankFilters.search.toLowerCase().trim();
    const selectedTopic = this.bankFilters.topic;
    const selectedDiff = this.bankFilters.difficulty;
    const selectedSource = this.bankFilters.source;

    // Sync Cyber Violet source dropdown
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
        const onclickAttr = item.getAttribute('onclick') || '';
        item.classList.toggle('active', (!selectedSource && onclickAttr.includes("('')")) || (selectedSource && onclickAttr.includes(`'${selectedSource}'`)));
      });
    }

    const filtered = deckScopedCards.filter(c => {
      if (this.bankFilters.bookmarkOnly && !isCardBookmarked(c)) return false;
      if (this.bankFilters.flagOnly && !isCardFlagged(c)) return false;
      if (this.bankFilters.reviewOnly && !this.isCardNeedsReview(c)) return false;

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

    // Hủy observer cũ nếu đang tồn tại từ lần lọc trước (kể cả khi kết quả lọc rỗng)
    this._disconnectBankObservers();
    this._resumeBankInfiniteScroll = null;

    const listContainer = document.getElementById('bank-cards-list');
    if (!listContainer) return;

    if (filtered.length === 0) {
      listContainer.innerHTML = this.renderEmptyState({
        icon: 'search',
        title: 'Không tìm thấy câu hỏi nào phù hợp',
        desc: 'Hãy thử đặt lại bộ lọc hoặc thêm câu hỏi mới từ AI / LMS.',
        actions: [
          { id: 'btn-bank-reset-filters', label: 'Đặt lại bộ lọc', onclick: 'App.resetBankFilters()', variant: 'primary' },
          { label: '+ Thêm từ AI', onclick: "App.navigateTo('import')", variant: 'secondary' }
        ]
      });
      if (seq === this._renderSeq.bank) {
        if (this._viewRendered) this._viewRendered.bank = true;
        if (this._renderedViewRevision) this._renderedViewRevision.bank = startRev;
      }
      return;
    }

    const INITIAL_BATCH = 8;
    const SCROLL_BATCH = 8;
    let renderedCount = 0;

    const appendNextBankBatch = (batchSize, isInitial = false) => {
      if (renderedCount >= filtered.length) return;
      const slice = filtered.slice(renderedCount, renderedCount + batchSize);
      renderedCount += slice.length;

      const fragment = document.createDocumentFragment();
      const tempWrap = document.createElement('div');
      tempWrap.innerHTML = slice.map((card, idx) =>
        this._generateBankCardHtml(card, decksMap, isCardBookmarked, isCardFlagged, isInitial ? idx : idx % 4)
      ).join('');

      const newCards = Array.from(tempWrap.children);
      const initialRevealEls = [];
      newCards.forEach((cardEl, localIdx) => {
        if (isInitial) {
          const delayMs = Math.min(localIdx * 32, 180);
          cardEl.style.setProperty('--bank-float-delay', `${delayMs}ms`);
          cardEl.classList.add('bank-card-float-item');
          initialRevealEls.push(cardEl);
        } else {
          // Scroll-appended cards render immediately visible to prevent blank opacity=0 frames during fast scroll
          cardEl.classList.add('bank-card-float-item', 'is-visible');
        }
        fragment.appendChild(cardEl);
      });

      const sentinel = listContainer.querySelector('.bank-lazy-sentinel');
      if (sentinel) {
        listContainer.insertBefore(fragment, sentinel);
      } else {
        listContainer.appendChild(fragment);
      }

      if (initialRevealEls.length > 0) {
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            for (let i = 0; i < initialRevealEls.length; i++) {
              initialRevealEls[i].classList.add('is-visible');
            }
          });
        } else {
          for (let i = 0; i < initialRevealEls.length; i++) {
            initialRevealEls[i].classList.add('is-visible');
          }
        }
      }
    };

    // 1. Xóa danh sách cũ và render ngay 8 thẻ đầu tiên trong 1 thao tác DOM duy nhất (Zero Flicker)
    listContainer.innerHTML = '';
    appendNextBankBatch(INITIAL_BATCH, true);

    // 2. Nếu còn câu hỏi phía dưới, gắn khung Skeleton Shimmer tối ưu và nạp dần khi kéo xuống
    if (renderedCount < filtered.length) {
      const sentinel = document.createElement('div');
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

      if (typeof IntersectionObserver !== 'undefined') {
        let pumping = false;
        const isSentinelNearViewport = () => {
          if (!sentinel.isConnected) return false;
          if (typeof sentinel.getBoundingClientRect !== 'function') return false;
          const rect = sentinel.getBoundingClientRect();
          const vpH = (typeof window !== 'undefined' && (window.innerHeight || document.documentElement?.clientHeight)) || 800;
          return rect.top <= vpH + 360;
        };

        const pumpStep = () => {
          pumping = false;
          if (this.currentView !== 'bank' || this.currentFilteredBankCards !== filtered) return;
          if (renderedCount >= filtered.length) return;

          appendNextBankBatch(SCROLL_BATCH, false);
          if (renderedCount >= filtered.length) {
            if (this._bankScrollObserver) {
              this._bankScrollObserver.disconnect();
              this._bankScrollObserver = null;
            }
            this._resumeBankInfiniteScroll = null;
            sentinel.remove();
            return;
          }

          // IntersectionObserver is edge-triggered: keep pumping 1 batch/frame while sentinel stays within rootMargin
          if (isSentinelNearViewport()) {
            schedulePump();
          }
        };

        const schedulePump = () => {
          if (pumping || renderedCount >= filtered.length) return;
          pumping = true;
          if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(pumpStep);
          } else {
            pumpStep();
          }
        };

        const bindSentinelObserver = () => {
          if (!sentinel.isConnected || renderedCount >= filtered.length) return;
          if (this._bankScrollObserver) {
            this._bankScrollObserver.disconnect();
          }
          this._bankScrollObserver = new IntersectionObserver((entries) => {
            const entry = entries[0];
            if (!entry || !entry.isIntersecting) return;
            if (this.currentView !== 'bank' || this.currentFilteredBankCards !== filtered) return;
            schedulePump();
          }, { root: null, rootMargin: '360px 0px', threshold: 0 });
          this._bankScrollObserver.observe(sentinel);
          if (this.currentView === 'bank' && isSentinelNearViewport()) {
            schedulePump();
          }
        };

        this._resumeBankInfiniteScroll = () => {
          if (this.currentFilteredBankCards !== filtered || renderedCount >= filtered.length || !sentinel.isConnected) {
            this._resumeBankInfiniteScroll = null;
            return;
          }
          if (!this._bankScrollObserver) {
            bindSentinelObserver();
          } else if (isSentinelNearViewport()) {
            schedulePump();
          }
        };

        bindSentinelObserver();
      } else {
        // Fallback nếu môi trường test không có IntersectionObserver
        appendNextBankBatch(filtered.length - renderedCount, false);
        sentinel.remove();
      }
    }

    this.observeUnrevealedItems();
    if (seq === this._renderSeq.bank) {
      if (this._viewRendered) this._viewRendered.bank = true;
      if (this._renderedViewRevision) this._renderedViewRevision.bank = startRev;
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
      ? `<span class="badge-review-flag" title="${this._escapeHtml(reviewTooltip)}"><svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:12px;height:12px;" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>Cần kiểm tra</span>`
      : '';

    // Calculate days until SRS due
    let srsCountdown = '';
    if (card.srs?.dueDate) {
      const diffMs = card.srs.dueDate - Date.now();
      const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      if (diffDays <= 0) {
        srsCountdown = '<span style="color: #F59E0B; font-weight: 600;">Cần ôn hôm nay</span>';
      } else {
        srsCountdown = `<span style="color: var(--text-muted);">Còn ${diffDays} ngày nữa cần ôn</span>`;
      }
    }

    const rawDeckId = card.deckId ? String(card.deckId) : '';
    const isActiveDeck = Boolean(rawDeckId && this.bankFilters?.deckId === rawDeckId);
    const escapedDeckName = this._escapeHtml(deckName);
    const escapedDeckIdJs = this._escapeJsAttr(rawDeckId);
    const deckBadgeIcon = '<svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:13px;height:13px;" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>';
    const deckBadgeHtml = rawDeckId
      ? `<button type="button" class="bank-deck-badge${isActiveDeck ? ' is-active' : ''}" data-deck-id="${this._escapeHtml(rawDeckId)}" title="Lọc nhanh theo bộ thẻ: ${escapedDeckName}" aria-label="Lọc nhanh theo bộ thẻ ${escapedDeckName}" aria-pressed="${isActiveDeck ? 'true' : 'false'}" onclick="App.selectBankDeck('${escapedDeckIdJs}')">${deckBadgeIcon}<span>${escapedDeckName}</span></button>`
      : `<span class="bank-deck-badge is-static">${deckBadgeIcon}<span>${escapedDeckName}</span></span>`;

    const safeCardIdAttr = this._escapeHtml(card.id);
    const safeCardIdJs = this._escapeJsAttr(card.id);

    return `
      <div class="bank-card-item${isNeedsReview ? ' is-needs-review' : ''}" id="bank-item-${safeCardIdAttr}">
        <div class="bank-card-header">
          <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
            ${sourceBadge}
            ${reviewBadge}
            <span class="topic-badge"><svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:13px;height:13px;margin-right:4px;"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path><line x1="7" y1="7" x2="7.01" y2="7"></line></svg>${this._escapeHtml(displayTopic)}</span>
            <span class="difficulty-badge difficulty-${diff}">● ${diffLabel}</span>
            ${deckBadgeHtml}
            <span style="font-size: 0.78rem;">${srsCountdown}</span>
          </div>
          <div style="display: flex; gap: 6px;">
            <button type="button" class="btn-card-action ${isBookmarked ? 'active-bookmark' : ''}" title="${isBookmarked ? 'Bỏ lưu câu hỏi' : 'Lưu câu hỏi'}" aria-label="${isBookmarked ? 'Bỏ lưu câu hỏi' : 'Lưu câu hỏi'}" onclick="App.toggleBankCardBookmark('${safeCardIdJs}')">
              ${isBookmarked ? this.getMonoSvg('star', 'mono-icon') : '<svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>'}
            </button>
            <button type="button" class="btn-card-action ${isFlagged ? 'active-flag' : ''}" title="${isFlagged ? 'Bỏ cờ diễn đạt chưa rõ' : 'Gắn cờ diễn đạt chưa rõ'}" aria-label="${isFlagged ? 'Bỏ cờ diễn đạt chưa rõ' : 'Gắn cờ diễn đạt chưa rõ'}" onclick="App.toggleBankCardFlag('${safeCardIdJs}')">
              ${this.getMonoSvg('flag', 'mono-icon')}
            </button>
            <button type="button" class="btn-card-action" title="Sửa nhanh nội dung" aria-label="Sửa nhanh nội dung câu hỏi" onclick="App.openEditCardById('${safeCardIdJs}')">
              ${this.getMonoSvg('edit', 'mono-icon')}
            </button>
          </div>
        </div>

        <div class="bank-question-text" style="font-size: 1.05rem; font-weight: 700; margin-bottom: 12px; line-height: 1.55; display: block;">
          ${this.formatRichText(card.question)}
        </div>
        ${this.renderCardImagesHtml(card, 'Hình câu hỏi', true)}${this.renderMissingImageBadgeHtml(card)}

        ${card.type === 'numeric' ? `
          <div style="padding: 10px 14px; border-radius: var(--radius-sm); font-size: 0.9rem; background: rgba(168, 85, 247, 0.1); border: 1px solid rgba(168, 85, 247, 0.3); color: var(--accent); font-weight: 600; margin-bottom: 12px;">
            <b>Đáp án số chính xác:</b> ${this._escapeHtml(card.correct_answer !== null && card.correct_answer !== undefined ? String(card.correct_answer) : '')}
          </div>
        ` : (() => {
          const hasWideOpt = (card.options || []).some(opt => this.isWideMatrixOrTableOption(opt));
          return `
          <div class="bank-card-options-grid${hasWideOpt ? ' layout-single-column quiz-options--single-col' : ''}" data-has-wide-option="${hasWideOpt ? '1' : '0'}">
            ${(card.options || []).map((opt, i) => {
              const rawText = this.getCardRawOptionAt(card, i);
              const { letter, cleanText } = this.cleanOptionText(rawText, i);
              const rawOpt = card.rawOptions && card.rawOptions[i];
              const optImg = (rawOpt && rawOpt.image) || (typeof opt === 'object' && opt !== null ? opt.image : null) || null;
              return `
              <div class="bank-option-cell ${i === ansIdx ? 'correct is-correct' : ''}" style="padding: 8px 12px; border-radius: var(--radius-sm); font-size: 0.88rem; background: ${i === ansIdx ? 'var(--success-bg, rgba(16, 185, 129, 0.16))' : 'var(--bg-surface-elevated)'}; border: 1px solid ${i === ansIdx ? 'var(--success-border, #10b981)' : 'var(--border-color)'}; color: var(--text-primary); font-weight: ${i === ansIdx ? '600' : '400'}; min-width: 0; max-width: 100%; box-sizing: border-box; overflow: hidden; display: flex; align-items: flex-start; gap: 8px;">
                <span class="quiz-option-letter select-none">${letter}.</span>
                <div class="quiz-option-text bank-option-text" style="display: block; flex: 1 1 auto; min-width: 0; line-height: 1.55;">
                  ${cleanText ? this.formatRichText(cleanText) : ''} ${i === ansIdx ? '✓' : ''}
                  ${optImg ? this.renderCardImageHtml(optImg, 'Hình đáp án ' + letter, true) : ''}
                </div>
              </div>
            `;
            }).join('')}
          </div>
        `;
        })()}

        ${card.explanation ? `
          <div style="font-size: 0.85rem; color: var(--text-secondary); background: var(--bg-surface-elevated); padding: 10px 14px; border-radius: var(--radius-sm); border-left: 3px solid var(--accent);">
            <svg class="mono-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:14px;height:14px;margin-right:4px;vertical-align:-2px;"><line x1="9" y1="18" x2="15" y2="18"></line><line x1="10" y1="22" x2="14" y2="22"></line><path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14"></path></svg><b>Giải thích:</b> ${this.formatRichText(card.explanation)}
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

    // Gắn class nâng tầng Stacking Context cho toàn bộ chuỗi phần tử cha liên quan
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
        const onclickAttr = item.getAttribute('onclick') || '';
        item.classList.toggle('active', (src === '' && onclickAttr.includes("('')")) || (src && onclickAttr.includes(`'${src}'`)));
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

  _bankFilterDebounceTimer: null,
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

      this.bankFilters.search = searchInput?.value || '';
      if (deckSelect) this.bankFilters.deckId = deckSelect.value || '';
      this.bankFilters.topic = topicSelect?.value || '';
      this.bankFilters.difficulty = diffSelect?.value || '';
      this.bankFilters.source = sourceSelect?.value || '';

      this.renderQuestionBank();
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
      reviewOnly: false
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
    ['bank-filter-bookmark', 'bank-filter-flag', 'bank-filter-review'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) {
        btn.classList.remove('btn-primary', 'active');
        if (id === 'bank-filter-review' && typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-pressed', 'false');
        }
      }
    });
    this.renderQuestionBank();
  },

  toggleBankFilter(type) {
    if (type === 'bookmark') {
      this.bankFilters.bookmarkOnly = !this.bankFilters.bookmarkOnly;
      const btn = document.getElementById('bank-filter-bookmark');
      if (btn) btn.classList.toggle('btn-primary', this.bankFilters.bookmarkOnly);
    } else if (type === 'flag') {
      this.bankFilters.flagOnly = !this.bankFilters.flagOnly;
      const btn = document.getElementById('bank-filter-flag');
      if (btn) btn.classList.toggle('btn-primary', this.bankFilters.flagOnly);
    } else if (type === 'review') {
      this.bankFilters.reviewOnly = !this.bankFilters.reviewOnly;
      const btn = document.getElementById('bank-filter-review');
      if (btn) {
        btn.classList.toggle('active', this.bankFilters.reviewOnly);
        btn.classList.toggle('btn-primary', this.bankFilters.reviewOnly);
        if (typeof btn.setAttribute === 'function') {
          btn.setAttribute('aria-pressed', this.bankFilters.reviewOnly ? 'true' : 'false');
        }
      }
    }
    this.renderQuestionBank();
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
      reviewOnly: true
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
    ['bank-filter-bookmark', 'bank-filter-flag'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.classList.remove('btn-primary', 'active');
    });
    const reviewBtn = document.getElementById('bank-filter-review');
    if (reviewBtn) {
      reviewBtn.classList.add('active', 'btn-primary');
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

    // Targeted DOM update - zero full re-render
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
    // Update toolbar counter directly without scanning allCards
    // await this.renderQuestionBank();
    const bCountEl = document.getElementById('bank-count-bookmark');
    if (bCountEl) {
      const curCount = parseInt(bCountEl.textContent, 10) || 0;
      bCountEl.textContent = Math.max(0, curCount + (nextState ? 1 : -1));
    }
  },

  async toggleBankCardFlag(cardId) {
    const updated = await db.toggleFlag(cardId);
    const nextState = Boolean(updated?.isFlagged ?? updated?.flagged ?? false);
    this.showToast(nextState ? 'Đã gắn cờ "Diễn đạt chưa rõ"' : 'Đã bỏ gắn cờ', 'info');

    // Targeted DOM update - zero full re-render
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
    // Update toolbar counter directly without scanning allCards
    // await this.renderQuestionBank();
    const fCountEl = document.getElementById('bank-count-flag');
    if (fCountEl) {
      const curCount = parseInt(fCountEl.textContent, 10) || 0;
      fCountEl.textContent = Math.max(0, curCount + (nextState ? 1 : -1));
    }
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

  startSessionFromBank() {
    const cards = this.currentFilteredBankCards;
    if (!cards || cards.length === 0) {
      this.showToast('Không có câu hỏi nào trong danh sách lọc để luyện tập!', 'warning');
      return;
    }

    const sessionCards = [...cards];
    this._shuffleArray(sessionCards);
    this.activeSession = {
      mode: 'free',
      deckId: null,
      title: `Luyện Tập Ngân Hàng (${sessionCards.length} câu)`,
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

    this.navigateTo('study');
  },

  // --- SETTINGS & BACKUP ---
  renderSettingsView() {
    this.applyPerfTier();
  },

  async exportBackup() {
    const exportBtn = document.getElementById('btn-backup-export');
    return this.withButtonLoading(exportBtn, async () => {
      try {
        const data = await db.exportAll();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const dateStr = new Date().toISOString().slice(0, 10);
        a.href = url;
        a.download = `tinhminhlakey-backup-${dateStr}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.showToast('Đã tải xuống file backup JSON thành công!', 'success');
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
          const res = await db.importAll(json, mode);
          this.showToast(`Khôi phục thành công ${res.decksCount} bộ thẻ và ${res.cardsCount} câu hỏi!`, 'success');
          this.updateGlobalStats();
          this.renderDashboard();

          // Kiểm tra thông minh môn học trùng lặp khi gộp dữ liệu Backup (Prompt 1q Mục 3)
          const dupGroups = await db.findDuplicateSubjectGroups();
          if (dupGroups && dupGroups.length > 0) {
            this.showDuplicateSubjectsModal(dupGroups);
          }
        } catch (err) {
          this.showToast('Lỗi đọc file backup: ' + err.message, 'error');
        }
      }, 'Đang khôi phục...');
    } finally {
      e.target.value = ''; // Reset input
    }
  },

  showDuplicateSubjectsModal(dupGroups) {
    if (!dupGroups || dupGroups.length === 0) return;
    let modal = document.getElementById('modal-suggest-merge-subjects');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modal-suggest-merge-subjects';
      modal.className = 'modal-overlay';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'modal-suggest-merge-subjects-title');
      modal.innerHTML = `
        <div class="modal-box" tabindex="-1" style="max-width: 480px; padding: 24px;">
          <div class="modal-header" style="margin-bottom: 12px;">
            <h3 id="modal-suggest-merge-subjects-title" class="modal-title" style="font-size: 1.15rem; font-weight: 800;">Gợi ý gộp môn học trùng tên</h3>
            <button type="button" class="icon-btn modal-close" aria-label="Đóng" onclick="App._closeModal(document.getElementById('modal-suggest-merge-subjects'))">✕</button>
          </div>
          <div class="modal-body" style="padding: 8px 0 20px 0;">
            <p id="suggest-merge-subjects-msg" style="font-size: 0.96rem; line-height: 1.6; color: var(--text-secondary);"></p>
          </div>
          <div class="modal-footer" style="display: flex; justify-content: flex-end; gap: 10px;">
            <button type="button" class="btn btn-secondary" onclick="App._closeModal(document.getElementById('modal-suggest-merge-subjects'))">Để riêng</button>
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
    const toast = document.createElement('div');
    toast.className = `toast toast-${normalizedType}${hasAction ? ' toast-has-action' : ''}`;

    let iconSvg = this.getMonoSvg('info', 'mono-icon');
    if (normalizedType === 'success') iconSvg = this.getMonoSvg('check', 'mono-icon');
    if (normalizedType === 'warning') iconSvg = this.getMonoSvg('warning', 'mono-icon');
    if (normalizedType === 'error') iconSvg = this.getMonoSvg('alert-circle', 'mono-icon');

    // Clean any trailing emoji from message string
    const cleanMessage = String(message || '').replace(/\p{Extended_Pictographic}/gu, '').trim();

    toast.innerHTML = `<span class="toast-icon" aria-hidden="true" style="display:inline-flex; align-items:center;">${iconSvg}</span><span class="toast-message">${this._escapeHtml(cleanMessage)}</span>`;

    const duration = Number(options.duration) > 0 ? Number(options.duration) : (hasAction ? 7500 : 3200);
    const hideTimer = setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      toast.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, duration);

    if (hasAction) {
      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = 'toast-action-btn';
      actionBtn.textContent = String(options.actionLabel);
      const handleAction = () => {
        clearTimeout(hideTimer);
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

  // --- SUBJECT PERFORMANCE BREAKDOWN (A3) ---
  async renderSubjectPerformanceTable(cachedCards = null, precomputed = null) {
    const tbody = document.getElementById('stats-subject-tbody');
    if (!tbody) return;

    const subjects = (precomputed && Array.isArray(precomputed.subjects)) ? precomputed.subjects : await db.getAllSubjects();
    const decks = (precomputed && Array.isArray(precomputed.decks)) ? precomputed.decks : await db.getAllDecks();
    const preSubjectStats = precomputed && precomputed.subjectStats && typeof precomputed.subjectStats === 'object' ? precomputed.subjectStats : null;

    // Map cards and stats to subjects
    const subjectStatsMap = new Map();
    subjects.forEach(s => {
      const pre = preSubjectStats ? preSubjectStats[s.id] : null;
      subjectStatsMap.set(s.id, {
        subject: s,
        deckCount: 0,
        totalCards: pre ? (pre.totalCards || 0) : 0,
        dueCards: pre ? (pre.dueCards || 0) : 0,
        reviewsCount: pre ? (pre.reviewsCount || 0) : 0,
        correctCount: pre ? (pre.correctCount || 0) : 0,
        incorrectCount: pre ? (pre.incorrectCount || 0) : 0
      });
    });

    decks.forEach(d => {
      const sId = d.subjectId || 'subj_unassigned';
      const stat = subjectStatsMap.get(sId);
      if (stat) stat.deckCount++;
    });

    if (!preSubjectStats) {
      const allCards = cachedCards || await db.getAllCards();
      const now = Date.now();
      allCards.forEach(c => {
        const sId = c.subjectId || 'subj_unassigned';
        const stat = subjectStatsMap.get(sId);
        if (stat) {
          stat.totalCards++;
          if (!c.srs?.dueDate || c.srs.dueDate <= now) stat.dueCards++;
          if (c.stats) {
            stat.reviewsCount += (c.stats.reviewsCount || 0);
            stat.correctCount += (c.stats.correctCount || 0);
            stat.incorrectCount += (c.stats.incorrectCount || 0);
          }
        }
      });
    }

    let html = '';
    let count = 0;
    for (const [sId, stat] of subjectStatsMap) {
      if (stat.totalCards === 0 && stat.deckCount === 0 && sId === 'subj_unassigned' && subjects.length > 1) {
        continue;
      }
      count++;
      const attempts = stat.correctCount + stat.incorrectCount;
      const acc = attempts > 0 ? Math.round((stat.correctCount / attempts) * 100) : null;
      const accColor = acc === null ? 'var(--text-muted)' : acc >= 80 ? 'var(--success)' : acc >= 50 ? '#F59E0B' : 'var(--danger)';
      const accText = acc === null ? 'Chưa thi' : `${acc}%`;

      html += `
        <tr style="border-bottom: 1px solid var(--border-color);">
          <td style="padding: 10px 12px; font-weight: 600;">
            <span style="margin-right: 6px;">${this.renderSubjectIcon(stat.subject.icon)}</span>
            <span>${this._escapeHtml(stat.subject.name)}</span>
          </td>
          <td style="padding: 10px 12px; text-align: center;">${stat.deckCount}</td>
          <td style="padding: 10px 12px; text-align: center;">${stat.totalCards}</td>
          <td style="padding: 10px 12px; text-align: center; color: var(--accent-primary); font-weight: 600;">${stat.dueCards}</td>
          <td style="padding: 10px 12px; text-align: center; font-weight: 700; color: ${accColor};">${accText}</td>
          <td style="padding: 10px 12px; text-align: center;">
            ${stat.totalCards > 0 ? `
              <button class="btn btn-sm btn-primary" onclick="App.startSubjectSession('${this._escapeJsAttr(stat.subject.id)}', 'srs')" style="padding: 3px 10px; font-size: 0.78rem;">
                Ôn môn
              </button>
            ` : '-'}
          </td>
        </tr>
      `;
    }

    if (count === 0) {
      tbody.innerHTML = `<tr><td colspan="6">${this.renderEmptyState({
        icon: 'book',
        title: 'Chưa có môn học nào',
        desc: 'Tạo môn học và bắt đầu ôn tập để xem bảng phân tích.',
        compact: true
      })}</td></tr>`;
      return;
    }

    tbody.innerHTML = html;
  },

  
  // --- SUBJECT EMOJI & COLOR PRESETS (Prompt 1b) ---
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

  // --- SUBJECT MANAGEMENT CONTROLLERS (SECTION A) ---
  _createSubjectContext: '',

  
  renderSubjectPickerControls(mode) {
    const grid = document.getElementById(`${mode}-subject-icon-grid`) || document.getElementById(`${mode}-subject-emoji-grid`);
    const iconInput = document.getElementById(`${mode}-subject-icon`);
    const currentIcon = iconInput ? (iconInput.value || 'book') : 'book';

    if (grid) {
      grid.innerHTML = this.SUBJECT_ICON_PRESETS.map(preset => {
        const isActive = preset.key === currentIcon;
        return `<button type="button" class="btn btn-secondary subject-icon-btn emoji-preset-btn ${isActive ? 'active selected' : ''}" style="height: 44px; display: inline-flex; align-items: center; justify-content: center; border-radius: 12px;" data-icon-key="${this._escapeHtml(preset.key)}" data-emoji="${this._escapeHtml(preset.key)}" aria-pressed="${isActive ? 'true' : 'false'}" aria-label="Chọn biểu tượng ${preset.name}" onclick="App.selectSubjectIcon('${this._escapeJsAttr(mode)}', '${this._escapeJsAttr(preset.key)}', this)" title="${this._escapeHtml(preset.name)}">${this.getMonoSvg(preset.key)}</button>`;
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

  updateSubjectModalPreview(mode) {
    // Kept as no-op for backward compatibility
  },

  openCreateSubjectModal(fromContext = '') {
    this._createSubjectContext = fromContext;
    this.closeAllCyberDropdowns();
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

    // Populate merge target select & Cyber Violet dropdown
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
          <button type="button" class="cyber-dropdown-item ${idx === 0 ? 'active' : ''}" role="option" aria-selected="${idx === 0}" data-target-subj-id="${this._escapeHtml(s.id)}" data-target-subj-name="${this._escapeHtml(s.name)}">
            <span style="display: inline-flex; align-items: center; gap: 8px;">
              ${this.renderSubjectIcon(s.icon)}
              <span>${this._escapeHtml(s.name)}</span>
            </span>
          </button>
        `).join('');

        mergeMenu.querySelectorAll('.cyber-dropdown-item').forEach(btn => {
          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const targetId = btn.getAttribute('data-target-subj-id');
            const targetName = btn.getAttribute('data-target-subj-name');
            const targetSubj = targetOptions.find(s => s.id === targetId);
            if (mergeSelect) mergeSelect.value = targetId;
            if (mergeLabel) mergeLabel.textContent = targetName;
            if (mergeIcon && targetSubj) mergeIcon.innerHTML = this.renderSubjectIcon(targetSubj.icon);
            mergeMenu.querySelectorAll('.cyber-dropdown-item').forEach(b => {
              const isMatch = b === btn;
              b.classList.toggle('active', isMatch);
              b.setAttribute('aria-selected', isMatch ? 'true' : 'false');
            });
            this.closeAllCyberDropdowns();
          });
        });
      }
      if (mergeLabel) mergeLabel.textContent = firstTarget.name;
      if (mergeIcon) mergeIcon.innerHTML = this.renderSubjectIcon(firstTarget.icon);
    } else {
      if (mergeSelect) {
        mergeSelect.innerHTML = '<option value="">(Không có môn khác để gộp)</option>';
        mergeSelect.value = '';
      }
      if (mergeMenu) {
        mergeMenu.innerHTML = '<div style="padding: 10px; color: var(--text-muted); font-size: 0.85rem; text-align: center;">Không có môn khác để gộp</div>';
      }
      if (mergeLabel) mergeLabel.textContent = 'Không có môn khác để gộp';
      if (mergeIcon) mergeIcon.innerHTML = this.getMonoSvg('info');
    }

    // Check if subject has decks for deletion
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
            <button type="button" class="cyber-dropdown-item ${idx === 0 ? 'active' : ''}" role="option" aria-selected="${idx === 0}" data-target-subj-id="${this._escapeHtml(s.id)}" data-target-subj-name="${this._escapeHtml(s.name)}">
              <span style="display: inline-flex; align-items: center; gap: 8px;">
                ${this.renderSubjectIcon(s.icon)}
                <span>${this._escapeHtml(s.name)}</span>
              </span>
            </button>
          `).join('');

          deleteMenu.querySelectorAll('.cyber-dropdown-item').forEach(btn => {
            btn.addEventListener('click', (ev) => {
              ev.stopPropagation();
              const targetId = btn.getAttribute('data-target-subj-id');
              const targetName = btn.getAttribute('data-target-subj-name');
              const targetSubj = targetOptions.find(s => s.id === targetId);
              if (deleteSelect) deleteSelect.value = targetId;
              if (deleteLabel) deleteLabel.textContent = targetName;
              if (deleteIcon && targetSubj) deleteIcon.innerHTML = this.renderSubjectIcon(targetSubj.icon);
              deleteMenu.querySelectorAll('.cyber-dropdown-item').forEach(b => {
                const isMatch = b === btn;
                b.classList.toggle('active', isMatch);
                b.setAttribute('aria-selected', isMatch ? 'true' : 'false');
              });
              this.closeAllCyberDropdowns();
            });
          });
        }
        if (deleteLabel) deleteLabel.textContent = firstTarget.name;
        if (deleteIcon) deleteIcon.innerHTML = this.renderSubjectIcon(firstTarget.icon);
      } else {
        if (deleteSelect) {
          deleteSelect.innerHTML = '<option value="">(Không có môn khác)</option>';
          deleteSelect.value = '';
        }
        if (deleteMenu) {
          deleteMenu.innerHTML = '<div style="padding: 10px; color: var(--text-muted); font-size: 0.85rem; text-align: center;">Không có môn khác</div>';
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
    this._toggleCyberDropdownById('manage-subject-merge-dropdown-wrap', e);
  },

  selectManageSubjectMergeTarget(subjectId, labelText, iconText) {
    const select = document.getElementById('manage-subject-merge-target');
    if (select) select.value = subjectId;
    const label = document.getElementById('manage-subject-merge-dropdown-label');
    if (label) label.textContent = labelText;
    const icon = document.getElementById('manage-subject-merge-dropdown-icon');
    if (icon) icon.textContent = iconText || 'book';
    const menu = document.getElementById('manage-subject-merge-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const onclickAttr = item.getAttribute('onclick') || '';
        const isActive = onclickAttr.includes(`'${subjectId}'`);
        item.classList.toggle('active', isActive);
        item.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
    }
    this.closeAllCyberDropdowns();
  },

  toggleManageSubjectDeleteDropdown(e) {
    this._toggleCyberDropdownById('manage-subject-delete-dropdown-wrap', e);
  },

  selectManageSubjectDeleteTarget(subjectId, labelText, iconText) {
    const select = document.getElementById('manage-subject-delete-target');
    if (select) select.value = subjectId;
    const label = document.getElementById('manage-subject-delete-dropdown-label');
    if (label) label.textContent = labelText;
    const icon = document.getElementById('manage-subject-delete-dropdown-icon');
    if (icon) icon.textContent = iconText || 'book';
    const menu = document.getElementById('manage-subject-delete-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const onclickAttr = item.getAttribute('onclick') || '';
        const isActive = onclickAttr.includes(`'${subjectId}'`);
        item.classList.toggle('active', isActive);
        item.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
    }
    this.closeAllCyberDropdowns();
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
      menu.innerHTML = reassignOptions.map((s, idx) => {
        const isActive = s.id === defaultSubject.id;
        return `
          <button type="button" class="cyber-dropdown-item ${isActive ? 'active' : ''}" role="option" aria-selected="${isActive}" data-target-subj-id="${this._escapeHtml(s.id)}" data-target-subj-name="${this._escapeHtml(s.name)}">
            <span style="display: inline-flex; align-items: center; gap: 8px;">
              ${this.renderSubjectIcon(s.icon)}
              <span>${this._escapeHtml(s.name)}</span>
            </span>
          </button>
        `;
      }).join('');

      menu.querySelectorAll('.cyber-dropdown-item').forEach(btn => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const targetId = btn.getAttribute('data-target-subj-id');
          const targetName = btn.getAttribute('data-target-subj-name');
          const targetSubj = reassignOptions.find(s => s.id === targetId);
          if (targetSelect) targetSelect.value = targetId;
          if (label) label.textContent = targetName;
          if (icon && targetSubj) icon.innerHTML = this.renderSubjectIcon(targetSubj.icon);
          menu.querySelectorAll('.cyber-dropdown-item').forEach(b => {
            const isMatch = b === btn;
            b.classList.toggle('active', isMatch);
            b.setAttribute('aria-selected', isMatch ? 'true' : 'false');
          });
          this.closeAllCyberDropdowns();
        });
      });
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
              <input type="checkbox" class="bulk-deck-checkbox cyber-checkbox" value="${safeDeckIdAttr}" onchange="App.onBulkDeckCheckboxChange(this)" aria-label="${this._escapeHtml(d.name)}">
              <span class="bulk-deck-title">${this._escapeHtml(d.name)}</span>
              <span class="subject-badge" style="margin-left: auto; flex-shrink: 0;"><span class="subject-badge-icon">${this.renderSubjectIcon(s.icon)}</span> <span>${this._escapeHtml(s.name)}</span></span>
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
    this._toggleCyberDropdownById('bulk-reassign-subject-dropdown-wrap', e);
  },

  selectBulkReassignSubject(subjectId, labelText, iconText) {
    const select = document.getElementById('bulk-reassign-target-subject');
    if (select) select.value = subjectId;
    const label = document.getElementById('bulk-reassign-subject-dropdown-label');
    if (label) label.textContent = labelText;
    const icon = document.getElementById('bulk-reassign-subject-dropdown-icon');
    if (icon) icon.textContent = iconText || 'book';
    const menu = document.getElementById('bulk-reassign-subject-dropdown-menu');
    if (menu) {
      menu.querySelectorAll('.cyber-dropdown-item').forEach(item => {
        const onclickAttr = item.getAttribute('onclick') || '';
        const isActive = onclickAttr.includes(`'${subjectId}'`);
        item.classList.toggle('active', isActive);
        item.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
    }
    this.closeAllCyberDropdowns();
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

  // --- HELPERS ---
  _shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  },

  _makeRichTextNonce() {
    if (typeof crypto !== 'undefined') {
      if (typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID().replace(/-/g, '');
      }
      if (typeof crypto.getRandomValues === 'function') {
        const buf = new Uint32Array(4);
        crypto.getRandomValues(buf);
        return Array.from(buf, n => n.toString(16).padStart(8, '0')).join('');
      }
    }
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`.replace(/[^a-zA-Z0-9]/g, '');
  },

  _escapeHtml(str) {
    if (str === null || str === undefined || str === false) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  },

  _escapeJsAttr(str) {
    if (str === null || str === undefined || str === false) return '';
    const jsEscaped = String(str)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/"/g, '\\"')
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029')
      .replace(/</g, '\\x3c')
      .replace(/>/g, '\\x3e');
    return this._escapeHtml(jsEscaped);
  }
};

(function (root) {
  if (!root) return;
  const existing = root.MindSparksSecurity || {};
  if (typeof existing.sanitizeImageUrl === 'function') {
    existing._coreSanitizeImageUrl = existing._coreSanitizeImageUrl || existing.sanitizeImageUrl;
  } else {
    existing.sanitizeImageUrl = (u, opts) => App.sanitizeImageUrl(u, opts);
    existing.isAllowedImageUrl = (u, opts) => App.isAllowedImageUrl(u, opts);
  }
  root.MindSparksSecurity = existing;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));

if (typeof window !== 'undefined') {
  window.App = App;
  window.formatRichText = (t) => App.formatRichText(t);
  window.remapExplanationLetters = (t, m) => App.remapExplanationLetters(t, m);
  window.isWideMatrixOrTableOption = (t) => App.isWideMatrixOrTableOption(t);
  window.getCardImages = (c, opts) => App.getCardImages(c, opts);
  window.sanitizeImageUrl = (u, opts) => App.sanitizeImageUrl(u, opts);
  window.isAllowedImageUrl = (u, opts) => App.isAllowedImageUrl(u, opts);
  window.isQuestionMissingImage = (c) => App.isQuestionMissingImage(c);
  window.getCardReviewReasons = (c) => App.getCardReviewReasons(c);
  window.isCardNeedsReview = (c) => App.isCardNeedsReview(c);
  window.countNeedsReviewCards = (cards) => App.countNeedsReviewCards(cards);
  window.renderMissingImageBadgeHtml = (c) => App.renderMissingImageBadgeHtml(c);
}
if (typeof global !== 'undefined') {
  global.formatRichText = (t) => App.formatRichText(t);
  global.remapExplanationLetters = (t, m) => App.remapExplanationLetters(t, m);
  global.isWideMatrixOrTableOption = (t) => App.isWideMatrixOrTableOption(t);
  global.getCardImages = (c, opts) => App.getCardImages(c, opts);
  global.sanitizeImageUrl = (u, opts) => App.sanitizeImageUrl(u, opts);
  global.isAllowedImageUrl = (u, opts) => App.isAllowedImageUrl(u, opts);
  global.isQuestionMissingImage = (c) => App.isQuestionMissingImage(c);
  global.getCardReviewReasons = (c) => App.getCardReviewReasons(c);
  global.isCardNeedsReview = (c) => App.isCardNeedsReview(c);
  global.countNeedsReviewCards = (cards) => App.countNeedsReviewCards(cards);
  global.renderMissingImageBadgeHtml = (c) => App.renderMissingImageBadgeHtml(c);
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    App,
    formatRichText: (t) => App.formatRichText(t),
    remapExplanationLetters: (t, m) => App.remapExplanationLetters(t, m),
    isWideMatrixOrTableOption: (t) => App.isWideMatrixOrTableOption(t),
    getCardImages: (c, opts) => App.getCardImages(c, opts),
    sanitizeImageUrl: (u, opts) => App.sanitizeImageUrl(u, opts),
    isAllowedImageUrl: (u, opts) => App.isAllowedImageUrl(u, opts),
    isQuestionMissingImage: (c) => App.isQuestionMissingImage(c),
    getCardReviewReasons: (c) => App.getCardReviewReasons(c),
    isCardNeedsReview: (c) => App.isCardNeedsReview(c),
    countNeedsReviewCards: (cards) => App.countNeedsReviewCards(cards),
    renderMissingImageBadgeHtml: (c) => App.renderMissingImageBadgeHtml(c)
  };
}

// Start application when DOM is ready
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('DOMContentLoaded', () => App.init());
}

// Pause all animations when tab is hidden to save battery & CPU/GPU cycles
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      document.body.classList.add('tab-hidden');
    } else {
      document.body.classList.remove('tab-hidden');
    }
  });
}

