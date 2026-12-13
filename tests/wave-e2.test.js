const path = require('path');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  readProjectFile,
  loadLegacyGlobals,
  createAssertTracker
} = require('./helpers/test-env');

const { SRS } = loadLegacyGlobals();
const { App, formatCardsForAIReview } = require(path.join(ROOT_DIR, 'js/app.js'));

const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] wave-e2.test.js: ${tracker.getCount()}`);
});

function makeMockElement(tag = 'div', id = '') {
  const attrs = {};
  const classSet = new Set();
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id,
    dataset: {},
    style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
    hidden: false,
    disabled: false,
    isContentEditable: false,
    value: '',
    textContent: '',
    _innerHTML: '',
    children: [],
    classList: {
      add(...cls) { cls.forEach(c => classSet.add(c)); },
      remove(...cls) { cls.forEach(c => classSet.delete(c)); },
      toggle(c, force) {
        if (force === undefined) {
          if (classSet.has(c)) { classSet.delete(c); return false; }
          classSet.add(c); return true;
        }
        if (force) classSet.add(c); else classSet.delete(c);
        return Boolean(force);
      },
      contains(c) { return classSet.has(c); }
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      const list = listeners.get(ev.type) || [];
      list.slice().forEach(fn => fn(ev));
    },
    click() {
      if (this.disabled) return;
      if (typeof this.onclick === 'function') this.onclick();
      this.dispatchEvent({ type: 'click', target: this, preventDefault() {}, stopPropagation() {} });
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    remove() {},
    closest() { return null; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    focus() {},
    select() {},
    setSelectionRange() {},
    scrollIntoView() {}
  };
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._innerHTML; },
    set(val) {
      this._innerHTML = String(val || '');
      if (!this._innerHTML) this.children = [];
    }
  });
  return el;
}

function makeKeyboardEnv(initialEls = {}) {
  const els = new Map(Object.entries(initialEls));
  const getEl = (id, tag = 'div') => {
    if (!els.has(id)) els.set(id, makeMockElement(tag, id));
    return els.get(id);
  };
  const docListeners = new Map();
  const winListeners = new Map();
  const queryMap = new Map();

  const documentMock = {
    body: makeMockElement('body'),
    activeElement: null,
    getElementById: (id) => els.get(id) || null,
    querySelector: (sel) => queryMap.get(sel) || null,
    querySelectorAll: () => [],
    createElement: (tag) => makeMockElement(tag),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    }
  };
  const windowMock = {
    scrollY: 0,
    scrollTo() {},
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    removeEventListener() {}
  };

  const dispatchWindowKey = (opts = {}) => {
    let prevented = false;
    let stopped = false;
    const ev = {
      key: opts.key ?? '',
      code: opts.code ?? '',
      ctrlKey: Boolean(opts.ctrlKey),
      metaKey: Boolean(opts.metaKey),
      altKey: Boolean(opts.altKey),
      repeat: Boolean(opts.repeat),
      target: opts.target ?? documentMock.body,
      preventDefault() { prevented = true; },
      stopPropagation() { stopped = true; }
    };
    (winListeners.get('keydown') || []).forEach(fn => fn(ev));
    return { prevented, stopped, ev };
  };

  const dispatchDocKey = (opts = {}) => {
    let prevented = false;
    let stopped = false;
    const ev = {
      key: opts.key ?? '',
      code: opts.code ?? '',
      ctrlKey: Boolean(opts.ctrlKey),
      metaKey: Boolean(opts.metaKey),
      altKey: Boolean(opts.altKey),
      repeat: Boolean(opts.repeat),
      target: opts.target ?? documentMock.body,
      preventDefault() { prevented = true; },
      stopPropagation() { stopped = true; }
    };
    (docListeners.get('keydown') || []).forEach(fn => fn(ev));
    return { prevented, stopped, ev };
  };

  return { els, getEl, queryMap, documentMock, windowMock, dispatchWindowKey, dispatchDocKey };
}

test('[Wave E2-1] Study / Quiz keyboard shortcuts & strict suppression guards', async () => {
  const prevDoc = global.document;
  const prevWin = global.window;
  const prevDb = global.db;
  const prevSRS = global.SRS;
  const prevSounds = global.sounds;

  try {
    const env = makeKeyboardEnv({
      'quiz-options-container': makeMockElement('div', 'quiz-options-container'),
      'quiz-numeric-input': makeMockElement('input', 'quiz-numeric-input'),
      'btn-quiz-next': makeMockElement('button', 'btn-quiz-next'),
      'btn-card-bookmark': makeMockElement('button', 'btn-card-bookmark'),
      'modal-lightbox': makeMockElement('div', 'modal-lightbox')
    });
    env.els.get('quiz-numeric-input').dataset.keydownAction = 'quiz-numeric-enter';

    global.document = env.documentMock;
    global.window = env.windowMock;
    global.SRS = SRS;
    global.sounds = { playCorrect() {}, playIncorrect() {}, playFlip() {}, playFanfare() {} };

    const bookmarkedIds = [];
    global.db = {
      saveCard: async () => {},
      logReview: async () => {},
      toggleBookmark: async (id) => {
        bookmarkedIds.push(id);
        return { isBookmarked: bookmarkedIds.length % 2 === 1 };
      }
    };

    const calls = {
      nextStudy: 0,
      prevStudy: 0,
      flipFlashcard: 0,
      rated: [],
      nextFlashcard: 0,
      lightboxNav: [],
      lightboxZoom: [],
      lightboxClose: 0,
      numericSubmit: 0
    };

    const harness = Object.assign(Object.create(null), App, {
      _listenersInitialized: false,
      _delegatedBound: false,
      currentView: 'study',
      initNumberSteppers() {},
      clearPerQuestionTimer() {},
      saveActiveSessionState() {},
      showToast() {},
      updateStudyCardActionsUI() {},
      renderActiveStudyCard() {},
      nextStudyQuestion() { calls.nextStudy++; },
      prevStudyQuestion() { calls.prevStudy++; },
      flipFlashcard() { calls.flipFlashcard++; },
      rateFlashcard(r) { calls.rated.push(r); },
      nextFlashcardReview() { calls.nextFlashcard++; },
      navigateLightbox(dir) { calls.lightboxNav.push(dir); },
      zoomLightboxBy(delta) { calls.lightboxZoom.push(delta); },
      closeImageLightbox() { calls.lightboxClose++; },
      submitNumericAnswer() {
        calls.numericSubmit++;
        env.documentMock.activeElement = env.els.get('btn-quiz-next');
      }
    });
    harness.setupEventListeners();

    const makeCards = (count) => Array.from({ length: count }, (_, i) => ({
      id: `sq_${i}`,
      deckId: 'd1',
      question: `Q${i}`,
      options: ['A. Opt0', 'B. Opt1', 'C. Opt2', 'D. Opt3'],
      answerIndex: 0,
      stats: {}
    }));

    const mountQuizButtons = (card, shuffled) => {
      const container = env.els.get('quiz-options-container');
      const btns = shuffled.map((opt, idx) => {
        const b = makeMockElement('button');
        b.classList.add('quiz-option-btn');
        b.dataset.index = String(idx);
        b.onclick = () => harness.handleQuizAnswer(idx, opt, card, shuffled);
        return b;
      });
      container.querySelectorAll = (sel) => (sel === '.quiz-option-btn' ? btns : []);
      return btns;
    };

    // 1. Key '2' selects option index 1 via rendered button click
    const cards = makeCards(4);
    const shuffled0 = [
      { text: 'Opt0', isCorrect: true },
      { text: 'Opt1', isCorrect: false },
      { text: 'Opt2', isCorrect: false },
      { text: 'Opt3', isCorrect: false }
    ];
    mountQuizButtons(cards[0], shuffled0);
    harness.activeSession = {
      mode: 'free',
      cards,
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      blindMode: false,
      blindRevealed: false,
      userAnswers: {},
      cardShuffledOptions: { 0: shuffled0 },
      answeredList: []
    };

    const rKey2 = env.dispatchWindowKey({ key: '2' });
    await new Promise(r => setTimeout(r, 0));
    assert(rKey2.prevented === true, '[E2-1-1] Key 2 prevents default on unanswered quiz card');
    assert.strictEqual(harness.activeSession.userAnswers[0]?.selectedIdx, 1,
      '[E2-1-2] Key 2 selects option index 1 and updates userAnswers');
    assert.strictEqual(harness.activeSession.answeredList.length, 1,
      '[E2-1-3] Key 2 syncs answeredList');

    // Pressing '3' on already-answered card is ignored
    env.dispatchWindowKey({ key: '3' });
    assert.strictEqual(harness.activeSession.userAnswers[0]?.selectedIdx, 1,
      '[E2-1-4] Key 3 does not overwrite already-answered quiz card');

    // Space & Enter advance to next question once answered
    const rSpaceNext = env.dispatchWindowKey({ key: ' ', code: 'Space' });
    assert(rSpaceNext.prevented && calls.nextStudy === 1,
      '[E2-1-5] Space calls nextStudyQuestion() with preventDefault() when answered');
    const rEnterNext = env.dispatchWindowKey({ key: 'Enter' });
    assert(rEnterNext.prevented && calls.nextStudy === 2,
      '[E2-1-6] Enter calls nextStudyQuestion() when answered');

    // 'b' / 'B' on answered card toggles bookmark
    const rBookmark = env.dispatchWindowKey({ key: 'B' });
    await new Promise(r => setTimeout(r, 0));
    assert(rBookmark.prevented && bookmarkedIds.length === 1 && bookmarkedIds[0] === 'sq_0',
      '[E2-1-7] B toggles bookmark on answered study card via toggleCurrentCardBookmark()');

    // 2. Keys A-D (including 'b' as option 1) on unanswered quiz card
    for (const [k, expectedIdx] of [['a', 0], ['b', 1], ['C', 2], ['D', 3]]) {
      const idx = expectedIdx;
      const c = { id: `ad_${idx}`, deckId: 'd1', question: 'AD', options: ['0', '1', '2', '3'], answerIndex: 0, stats: {} };
      const sh = c.options.map((t, i) => ({ text: t, isCorrect: i === 0 }));
      mountQuizButtons(c, sh);
      harness.activeSession = {
        mode: 'free',
        cards: [c],
        currentIndex: 0,
        correctCount: 0,
        incorrectCount: 0,
        blindMode: false,
        blindRevealed: false,
        userAnswers: {},
        cardShuffledOptions: { 0: sh },
        answeredList: []
      };
      const res = env.dispatchWindowKey({ key: k });
      await new Promise(r => setTimeout(r, 0));
      assert(res.prevented && harness.activeSession.userAnswers[0]?.selectedIdx === expectedIdx,
        `[E2-1-8-${k}] Key "${k}" selects option index ${expectedIdx}`);
    }

    // 3. Blind Mode veil blocks 1-4 / A-D, Space/Enter reveals options, and 'b' bookmarks while veiled
    const blindCard = makeCards(1)[0];
    harness.activeSession = {
      mode: 'blind',
      cards: [blindCard],
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      blindMode: true,
      blindRevealed: false,
      userAnswers: {},
      answeredList: []
    };
    let revealCount = 0;
    harness.revealBlindOptions = () => {
      revealCount++;
      harness.activeSession.blindRevealed = true;
    };
    env.dispatchWindowKey({ key: '1' });
    assert.strictEqual(harness.activeSession.userAnswers[0], undefined,
      '[E2-1-9] Key 1 ignored while Blind Mode veil is active');
    env.dispatchWindowKey({ key: 'b' });
    await new Promise(r => setTimeout(r, 0));
    assert.strictEqual(bookmarkedIds.length, 2,
      '[E2-1-10] Key b toggles bookmark while Blind Mode veil hides options');
    const rBlindSpace = env.dispatchWindowKey({ key: ' ', code: 'Space' });
    assert(rBlindSpace.prevented && revealCount === 1 && harness.activeSession.blindRevealed === true,
      '[E2-1-11] Space reveals Blind Mode options with preventDefault()');
    harness.activeSession.blindRevealed = false;
    const rBlindEnter = env.dispatchWindowKey({ key: 'Enter' });
    assert(rBlindEnter.prevented && revealCount === 2,
      '[E2-1-12] Enter also reveals Blind Mode options');

    // 4. Strict suppression checks: INPUT/TEXTAREA/SELECT/contentEditable, modal, dropdown, lightbox, modifiers
    harness.activeSession = {
      mode: 'free',
      cards: makeCards(2),
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      blindMode: false,
      blindRevealed: false,
      userAnswers: {},
      answeredList: []
    };
    mountQuizButtons(harness.activeSession.cards[0], [
      { text: '0', isCorrect: true },
      { text: '1', isCorrect: false }
    ]);

    for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) {
      env.dispatchWindowKey({ key: '1', target: makeMockElement(tag) });
      assert.strictEqual(harness.activeSession.userAnswers[0], undefined,
        `[E2-1-13-${tag}] Shortcut suppressed when target is ${tag}`);
    }
    const editableEl = makeMockElement('div');
    editableEl.isContentEditable = true;
    env.dispatchWindowKey({ key: '1', target: editableEl });
    assert.strictEqual(harness.activeSession.userAnswers[0], undefined,
      '[E2-1-14] Shortcut suppressed inside contentEditable');

    env.queryMap.set('.modal-overlay.show, .modal-overlay.active', makeMockElement('div'));
    env.dispatchWindowKey({ key: '1' });
    assert.strictEqual(harness.activeSession.userAnswers[0], undefined,
      '[E2-1-15] Shortcut suppressed when modal is open');
    env.queryMap.delete('.modal-overlay.show, .modal-overlay.active');

    env.queryMap.set('.cyber-dropdown.open', makeMockElement('div'));
    env.dispatchWindowKey({ key: '1' });
    assert.strictEqual(harness.activeSession.userAnswers[0], undefined,
      '[E2-1-16] Shortcut suppressed when .cyber-dropdown.open is open');
    env.queryMap.delete('.cyber-dropdown.open');

    env.els.get('modal-lightbox').classList.add('show');
    env.dispatchWindowKey({ key: '1' });
    env.dispatchWindowKey({ key: 'ArrowLeft' });
    env.dispatchWindowKey({ key: '+' });
    assert(harness.activeSession.userAnswers[0] === undefined &&
      calls.prevStudy === 0 &&
      calls.lightboxNav[0] === -1 &&
      calls.lightboxZoom[0] === 0.5,
      '[E2-1-17] Active lightbox preserves +/-/ArrowLeft and blocks quiz shortcuts');
    env.els.get('modal-lightbox').classList.remove('show');

    env.dispatchWindowKey({ key: '1', ctrlKey: true });
    env.dispatchWindowKey({ key: '1', metaKey: true });
    env.dispatchWindowKey({ key: '1', altKey: true });
    assert.strictEqual(harness.activeSession.userAnswers[0], undefined,
      '[E2-1-18] Shortcuts suppressed when Ctrl/Meta/Alt modifier is held');

    // 5. Numeric Enter submits numeric answer without triggering window Enter next
    const numCard = { id: 'num1', deckId: 'd1', type: 'numeric', question: '1+1?', correct_answer: '2', stats: {} };
    harness.activeSession = {
      mode: 'free',
      cards: [numCard, makeCards(1)[0]],
      currentIndex: 0,
      userAnswers: {},
      answeredList: []
    };
    const numInput = env.els.get('quiz-numeric-input');
    env.documentMock.activeElement = numInput;
    env.dispatchDocKey({ key: 'Enter', target: numInput });
    const beforeWinNext = calls.nextStudy;
    env.dispatchWindowKey({ key: 'Enter', target: numInput });
    assert(calls.numericSubmit === 1 && calls.nextStudy === beforeWinNext,
      '[E2-1-19] quiz-numeric-enter submits numeric answer without immediately advancing card');
    env.documentMock.activeElement = null;

    // 6. Flashcard shortcuts & ArrowLeft/ArrowRight regression check
    harness.activeSession = {
      mode: 'flashcard',
      cards: makeCards(2),
      currentIndex: 0,
      flashcardHistory: {}
    };
    env.dispatchWindowKey({ key: ' ', code: 'Space' });
    env.dispatchWindowKey({ key: '3' });
    env.dispatchWindowKey({ key: 'ArrowLeft' });
    env.dispatchWindowKey({ key: 'ArrowRight' });
    assert(calls.flipFlashcard === 1 && calls.rated[0] === 3 && calls.prevStudy === 1 && calls.nextFlashcard === 1,
      '[E2-1-20] Flashcard Space/1-4 and ArrowLeft/ArrowRight shortcuts remain intact');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.db = prevDb;
    global.SRS = prevSRS;
    global.sounds = prevSounds;
  }
});

test('[Wave E2-2] Exam Mode keyboard shortcuts & displayMode=all / reviewMode suppression', async () => {
  const prevDoc = global.document;
  const prevWin = global.window;

  try {
    const env = makeKeyboardEnv({
      'modal-lightbox': makeMockElement('div', 'modal-lightbox')
    });
    global.document = env.documentMock;
    global.window = env.windowMock;

    let autoSaved = 0;
    let renderedExam = 0;
    let confirmCalls = 0;
    const harness = Object.assign(Object.create(null), App, {
      _listenersInitialized: false,
      _delegatedBound: false,
      currentView: 'exam',
      initNumberSteppers() {},
      saveActiveSessionState() { autoSaved++; },
      renderExamQuestion() { renderedExam++; },
      _syncExamFlagButtonUI() {},
      confirmSubmitExam() { confirmCalls++; }
    });
    harness.setupEventListeners();

    const examCards = [
      { id: 'ex1', question: 'Q1', options: ['A', 'B', 'C', 'D'], answerIndex: 0 },
      { id: 'ex2', question: 'Q2', options: ['A', 'B', 'C', 'D'], answerIndex: 1 },
      { id: 'ex3', type: 'numeric', question: 'Q3', correct_answer: '5' }
    ];

    harness.activeSession = {
      mode: 'exam',
      displayMode: 'single',
      submitted: false,
      reviewMode: false,
      cards: examCards,
      currentIndex: 0,
      userAnswers: {},
      flaggedIndices: new Set(),
      cardShuffledOptions: {
        0: [
          { text: 'A', origIdx: 0, isCorrect: true },
          { text: 'B', origIdx: 1, isCorrect: false },
          { text: 'C', origIdx: 2, isCorrect: false },
          { text: 'D', origIdx: 3, isCorrect: false }
        ]
      }
    };

    // 1-4 / A-D select exam option and sync userAnswers + auto-save
    const r3 = env.dispatchWindowKey({ key: '3' });
    assert(r3.prevented && harness.activeSession.userAnswers[0] === 2 && autoSaved === 1 && renderedExam === 1,
      '[E2-2-1] Key 3 selects exam option index 2 and triggers auto-save + re-render');
    const rB = env.dispatchWindowKey({ key: 'b' });
    assert(rB.prevented && harness.activeSession.userAnswers[0] === 1,
      '[E2-2-2] Key b switches selected exam option to index 1');

    // F toggles flag on currentIndex
    const rFlag = env.dispatchWindowKey({ key: 'f' });
    assert(rFlag.prevented && harness.activeSession.flaggedIndices.has(0),
      '[E2-2-3] Key f flags current exam question');
    env.dispatchWindowKey({ key: 'F' });
    assert(!harness.activeSession.flaggedIndices.has(0),
      '[E2-2-4] Key F unflags current exam question');

    // Enter & ArrowRight advance, ArrowLeft goes back
    const rEnter = env.dispatchWindowKey({ key: 'Enter' });
    assert(rEnter.prevented && harness.activeSession.currentIndex === 1,
      '[E2-2-5] Enter advances to next exam question before last index');
    const rLeft = env.dispatchWindowKey({ key: 'ArrowLeft' });
    assert(rLeft.prevented && harness.activeSession.currentIndex === 0,
      '[E2-2-6] ArrowLeft navigates back in exam');
    env.dispatchWindowKey({ key: 'ArrowRight' });
    assert.strictEqual(harness.activeSession.currentIndex, 1,
      '[E2-2-7] ArrowRight advances in exam');

    // Numeric exam card ignores 1-4 / A-D
    env.dispatchWindowKey({ key: 'ArrowRight' });
    assert.strictEqual(harness.activeSession.currentIndex, 2, '[E2-2-8] Reached last numeric exam question');
    env.dispatchWindowKey({ key: '1' });
    assert.strictEqual(harness.activeSession.userAnswers[2], undefined,
      '[E2-2-9] Key 1 ignored on numeric exam card');

    // Last question: Enter and ArrowRight do NOT trigger confirmSubmitExam()
    const rLastEnter = env.dispatchWindowKey({ key: 'Enter' });
    const rLastRight = env.dispatchWindowKey({ key: 'ArrowRight' });
    assert(rLastEnter.prevented && rLastRight.prevented && confirmCalls === 0 && !harness.activeSession.submitted,
      '[E2-2-10] Enter and ArrowRight on last exam question never auto-trigger confirmSubmitExam()');

    // Suppression in displayMode === 'all'
    harness.activeSession.currentIndex = 0;
    harness.activeSession.displayMode = 'all';
    harness.activeSession.userAnswers = {};
    env.dispatchWindowKey({ key: '1' });
    env.dispatchWindowKey({ key: 'f' });
    env.dispatchWindowKey({ key: 'Enter' });
    assert(harness.activeSession.userAnswers[0] === undefined &&
      !harness.activeSession.flaggedIndices.has(0) &&
      harness.activeSession.currentIndex === 0,
      '[E2-2-11] displayMode=all suppresses 1-4, f, and Enter exam shortcuts');

    // Suppression in reviewMode === true
    harness.activeSession.displayMode = 'single';
    harness.activeSession.reviewMode = true;
    env.dispatchWindowKey({ key: '2' });
    env.dispatchWindowKey({ key: 'f' });
    assert(harness.activeSession.userAnswers[0] === undefined && !harness.activeSession.flaggedIndices.has(0),
      '[E2-2-12] reviewMode=true suppresses exam answer/flag shortcuts');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
  }
});

test('[Wave E2-3] formatCardsForAIReview(), clipboard fallback & Exam Review / Session Complete visibility', async () => {
  const prevDoc = global.document;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const setNavigator = (val) => {
    Object.defineProperty(globalThis, 'navigator', {
      value: val,
      configurable: true,
      writable: true
    });
  };

  try {
    // 1. Pure formatter tests
    assert.strictEqual(formatCardsForAIReview([]), '', '[E2-3-1] Empty list returns empty string');

    const latexCard = {
      id: 'c_latex',
      question: 'Tính $\\int_0^1 x^2\\,dx$ và xét $$E = mc^2$$.',
      options: ['A. $\\frac{1}{3}$', 'B. $\\frac{1}{2}$', 'C. $1$', 'D. $0$'],
      answerIndex: 0,
      explanation: 'Áp dụng nguyên hàm $x^3/3$.'
    };
    const numericCard = {
      id: 'c_num',
      type: 'numeric',
      question: 'Giá trị của $\\sqrt{16}$ là?',
      correct_answer: '4'
    };

    const md = formatCardsForAIReview([
      { card: latexCard, selectedIdx: 1, isCorrect: false, flagged: false },
      { card: numericCard, userVal: '', isAnswered: false, isCorrect: false, flagged: true },
      // Duplicate c_latex that adds Flagged status -> should deduplicate and combine badges
      { card: latexCard, isCorrect: true, flagged: true }
    ], { title: 'Giải tích 1', mode: 'exam' });

    assert(md.includes('Giải tích 1') && md.includes('Thi thử') && md.includes('Tổng số: 2 câu'),
      '[E2-3-2] Formatter includes title, mode label, and deduplicated total count');
    assert(md.includes('$\\int_0^1 x^2\\,dx$') && md.includes('$$E = mc^2$$'),
      '[E2-3-3] Formatter preserves inline and display LaTeX untouched');
    assert(md.includes('### Câu 1 [Sai • Đánh dấu]'),
      '[E2-3-4] Deduplicates by card.id while preserving order and merging Sai + Đánh dấu badges');
    assert(md.includes('- **A.** $\\frac{1}{3}$') && md.includes('- **Bạn chọn:** B. $\\frac{1}{2}$') && md.includes('- **Đáp án đúng:** A. $\\frac{1}{3}$'),
      '[E2-3-5] Formats A-D choices without double prefix, chosen answer, and correct answer');
    assert(md.includes('- **Giải thích sẵn có:** Áp dụng nguyên hàm $x^3/3$.'),
      '[E2-3-6] Includes existing explanation when present');
    assert(md.includes('- **Dạng câu hỏi:** Trả lời số') && md.includes('- **Bạn trả lời:** Chưa trả lời') && md.includes('- **Đáp án đúng:** 4'),
      '[E2-3-7] Formats numeric cards and unanswered label cleanly');

    // 2. Clipboard primary + fallback copy & toast feedback
    let copiedViaNav = '';
    setNavigator({
      clipboard: {
        writeText: async (txt) => { copiedViaNav = txt; }
      }
    });
    const toasts = [];
    const harness = Object.assign(Object.create(null), App, {
      showToast: (msg, type) => toasts.push({ msg, type })
    });

    const resZero = await harness.exportCardsForAIReview([]);
    assert(resZero.copied === false && resZero.count === 0 && toasts[0].type === 'info',
      '[E2-3-8] Exporting 0 cards shows informative toast without clipboard write');

    const resNav = await harness.exportCardsForAIReview([
      { card: latexCard, selectedIdx: 1, isCorrect: false }
    ], { mode: 'free' });
    assert(resNav.copied === true && copiedViaNav === resNav.text && toasts[1].msg === 'Đã sao chép 1 câu cho AI giải thích',
      '[E2-3-9] Primary navigator.clipboard.writeText succeeds and shows toast with count');

    // Fallback hidden textarea + execCommand('copy') when navigator.clipboard rejects
    let fallbackAppended = null;
    let execCalled = false;
    setNavigator({
      clipboard: {
        writeText: async () => { throw new Error('Denied'); }
      }
    });
    global.document = {
      body: {
        appendChild(el) { fallbackAppended = el; }
      },
      createElement: (tag) => makeMockElement(tag),
      execCommand: (cmd) => { execCalled = cmd === 'copy'; return true; }
    };
    const resFallback = await harness.exportCardsForAIReview([
      { card: latexCard, selectedIdx: 1, isCorrect: false },
      { card: numericCard, isCorrect: false, flagged: true }
    ], { mode: 'exam' });
    assert(resFallback.copied === true && execCalled === true && fallbackAppended?.value === resFallback.text,
      '[E2-3-10] Falls back to hidden textarea + execCommand(copy) when navigator.clipboard fails');

    // 3. Exam Review tab sync & Session Complete button visibility
    const els = new Map();
    const getOrCreate = (id, tag = 'div') => {
      if (!els.has(id)) els.set(id, makeMockElement(tag, id));
      return els.get(id);
    };
    ['exam-review-section', 'exam-review-list', 'exam-review-count-all', 'exam-review-count-wrong',
      'exam-review-count-flagged', 'exam-review-score', 'btn-exam-review-retry',
      'btn-exam-review-export-ai', 'btn-session-export-ai'
    ].forEach(id => getOrCreate(id));
    els.get('exam-review-section').querySelectorAll = () => [];
    global.document = {
      body: makeMockElement('body'),
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: (tag) => makeMockElement(tag)
    };
    setNavigator({ clipboard: { writeText: async (t) => { copiedViaNav = t; } } });

    const cOk = { id: 'ok1', question: 'PassedQuestion?', options: ['A. 1', 'B. 2'], answerIndex: 0 };
    const cWrong = { id: 'w1', question: 'Wrong?', options: ['A. 1', 'B. 2'], answerIndex: 0 };
    const cFlagOk = { id: 'f1', question: 'FlagOK?', options: ['A. 1', 'B. 2'], answerIndex: 0 };

    harness.activeSession = {
      mode: 'exam',
      title: 'Đề mẫu',
      cards: [cOk, cWrong, cFlagOk],
      cardShuffledOptions: {
        1: [{ text: 'B. 2', origIdx: 1, isCorrect: false }, { text: 'A. 1', origIdx: 0, isCorrect: true }]
      },
      answeredList: [
        { index: 0, card: cOk, userAns: 0, isAnswered: true, isCorrect: true, flagged: false },
        { index: 1, card: cWrong, userAns: 0, isAnswered: true, isCorrect: false, flagged: false },
        { index: 2, card: cFlagOk, userAns: 0, isAnswered: true, isCorrect: true, flagged: true }
      ]
    };

    harness.renderExamReviewSection(harness.activeSession, 'all');
    assert.strictEqual(els.get('btn-exam-review-export-ai').hidden, false,
      '[E2-3-11] #btn-exam-review-export-ai visible when all tab has missed/flagged items');
    const expAll = await harness.exportExamReviewForAI();
    assert(expAll.count === 2 && expAll.text.includes('Wrong?') && expAll.text.includes('FlagOK?') && !expAll.text.includes('PassedQuestion?'),
      '[E2-3-12] all tab exports combined wrong + flagged items only');
    assert(expAll.text.includes('- **A.** 2') && expAll.text.includes('- **B.** 1') && expAll.text.includes('- **Đáp án đúng:** B. 1'),
      '[E2-3-13] Exam export uses remapped shuffled A-D option order');

    harness.renderExamReviewSection(harness.activeSession, 'incorrect');
    const expWrong = await harness.exportExamReviewForAI();
    assert(expWrong.count === 1 && expWrong.text.includes('Wrong?') && !expWrong.text.includes('FlagOK?'),
      '[E2-3-14] incorrect tab exports only wrong items');

    harness.renderExamReviewSection(harness.activeSession, 'flagged');
    const expFlagged = await harness.exportExamReviewForAI();
    assert(expFlagged.count === 1 && expFlagged.text.includes('FlagOK?') && !expFlagged.text.includes('Wrong?'),
      '[E2-3-15] flagged tab exports only flagged items');

    // 0 qualifying items hides button
    harness.activeSession.answeredList = [
      { index: 0, card: cOk, userAns: 0, isAnswered: true, isCorrect: true, flagged: false }
    ];
    harness.renderExamReviewSection(harness.activeSession, 'all');
    assert.strictEqual(els.get('btn-exam-review-export-ai').hidden, true,
      '[E2-3-16] #btn-exam-review-export-ai hidden when 0 cards qualify');

    // Session Complete modal button visibility in Study mode
    harness.activeSession = {
      mode: 'free',
      cards: [cOk],
      answeredList: [{ index: 0, card: cOk, selectedIdx: 0, isCorrect: true }]
    };
    harness.syncSessionCompleteAIExportAction(harness.activeSession);
    assert.strictEqual(els.get('btn-session-export-ai').hidden, true,
      '[E2-3-17] #btn-session-export-ai hidden when 0 missed/flagged cards in study session');

    harness.activeSession = {
      mode: 'free',
      cards: [cOk, cWrong],
      answeredList: [
        { index: 0, card: cOk, selectedIdx: 0, isCorrect: true },
        { index: 1, card: cWrong, selectedIdx: 1, isCorrect: false }
      ]
    };
    harness.syncSessionCompleteAIExportAction(harness.activeSession);
    assert.strictEqual(els.get('btn-session-export-ai').hidden, false,
      '[E2-3-18] #btn-session-export-ai visible when study session has >= 1 missed/flagged card');
  } finally {
    global.document = prevDoc;
    if (prevNavDesc) {
      Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    } else {
      delete globalThis.navigator;
    }
  }
});

test('[Wave E2-4] Markup & CSS constraint guards', () => {
  const html = readProjectFile('index.html');
  const styleCss = readProjectFile('css/style.css');
  const themeCss = readProjectFile('css/theme.css');

  assert(html.includes('id="btn-exam-review-export-ai"') && html.includes('data-action="exam-review-export-ai"'),
    '[E2-4-1] index.html wires #btn-exam-review-export-ai');
  assert(html.includes('id="btn-session-export-ai"') && html.includes('data-action="session-export-ai"'),
    '[E2-4-2] index.html wires #btn-session-export-ai');
  assert(!/\bonclick\s*=/i.test(html), '[E2-4-3] Zero inline onclick= in index.html');

  const totalImportant = (themeCss.match(/!important/g) || []).length + (styleCss.match(/!important/g) || []).length;
  assert(totalImportant <= 67, `[E2-4-4] Total !important <= 67 (actual: ${totalImportant})`);
  assert(!/z-index\s*:\s*(?:999|[1-9]\d{3,})/.test(styleCss), '[E2-4-5] Zero magic z-index >= 999');
  assert(!/\)\s+:[a-zA-Z]/.test(styleCss), '[E2-4-6] Zero minifier-unsafe ") :" patterns');
  assert(!/transition\s*:[^;]*\b(?:all|box-shadow|backdrop-filter)\b/i.test(styleCss),
    '[E2-4-7] Zero transition: all/box-shadow/backdrop-filter in style.css');
});
