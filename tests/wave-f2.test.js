const fs = require('fs');
const path = require('path');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  readProjectFile,
  loadLegacyGlobals,
  createAssertTracker,
  createTransactionalIdb
} = require('./helpers/test-env');

const { SRS } = loadLegacyGlobals();
const { QuizDatabase } = require(path.join(ROOT_DIR, 'js/db.js'));
const { settingsModule, NEW_STUDIED_TODAY_KEY } = require(path.join(ROOT_DIR, 'js/modules/settings.js'));
const { studyModule } = require(path.join(ROOT_DIR, 'js/modules/study.js'));
const { examModule, formatCardsForAIReview } = require(path.join(ROOT_DIR, 'js/modules/exam.js'));
const { bankModule } = require(path.join(ROOT_DIR, 'js/modules/bank.js'));
const { eventsModule } = require(path.join(ROOT_DIR, 'js/modules/events.js'));
const { modalsModule } = require(path.join(ROOT_DIR, 'js/modules/modals.js'));

const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] wave-f2.test.js: ${tracker.getCount()}`);
});

function createMockLocalStorage() {
  const store = new Map();
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); }
  };
}

function makeMockEl(tag = 'div', id = '') {
  const classes = new Set();
  const attrs = new Map();
  const children = [];
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id,
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    textContent: '',
    innerHTML: '',
    dataset: {},
    style: {
      setProperty(k, v) { this[k] = v; },
      removeProperty(k) { delete this[k]; }
    },
    children,
    classList: {
      add(...xs) { xs.forEach((x) => classes.add(x)); },
      remove(...xs) { xs.forEach((x) => classes.delete(x)); },
      contains(x) { return classes.has(x); },
      toggle(x, force) {
        const next = force !== undefined ? Boolean(force) : !classes.has(x);
        if (next) classes.add(x); else classes.delete(x);
        return next;
      }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    appendChild(child) { children.push(child); return child; },
    remove() {},
    focus() {},
    select() {},
    setSelectionRange() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(evt, fn) {
      if (!listeners.has(evt)) listeners.set(evt, []);
      listeners.get(evt).push(fn);
    },
    emit(evt, payload = {}) {
      (listeners.get(evt) || []).forEach((fn) => fn(payload));
    }
  };
  return el;
}

test('[Wave F2-1] 1-step Undo in Flashcard and Quiz (log ID, deleteLog, decrementNewCardsStudiedToday, Ctrl+Z)', async () => {
  const prevDoc = global.document;
  const prevWin = global.window;
  const prevDb = global.db;
  const prevLS = global.localStorage;
  const prevSRS = global.SRS;
  const prevSounds = global.sounds;

  try {
    const ls = createMockLocalStorage();
    global.localStorage = ls;
    global.SRS = SRS;
    global.sounds = { playCorrect() {}, playIncorrect() {}, playFlip() {}, playFanfare() {} };

    const { inst, committed } = createTransactionalIdb();
    const initialSrs = { repetition: 0, interval: 0, easeFactor: 2.5, state: 'new', dueDate: null };
    const initialStats = { reviewsCount: 0, correctCount: 0, incorrectCount: 0 };
    const card1 = {
      id: 'c_undo_1',
      deckId: 'd_1',
      subjectId: 'subj_math',
      question: '1+1?',
      options: ['A. 1', 'B. 2'],
      answerIndex: 1,
      srs: { ...initialSrs },
      stats: { ...initialStats }
    };
    const card2 = {
      id: 'c_undo_2',
      deckId: 'd_1',
      subjectId: 'subj_math',
      question: '2+2?',
      options: ['A. 3', 'B. 4'],
      answerIndex: 1,
      srs: { ...initialSrs },
      stats: { ...initialStats }
    };
    await inst.saveCardsBatch([card1, card2]);

    // 1. db.logReview returns entry with id, db.deleteLog removes single entry and bumps revision
    const revBeforeLog = inst.revision;
    const logEntry = await inst.logReview({ deckId: 'd_1', cardId: 'c_undo_1', rating: 3, isCorrect: true, mode: 'flashcard' });
    assert(logEntry && logEntry.id !== undefined && logEntry.id !== null, '[F2-1-1] logReview attaches inserted id to entry');
    assert.strictEqual(committed.logs.size, 1, '[F2-1-2] logs store has 1 entry');
    const delRes = await inst.deleteLog(logEntry.id);
    assert.strictEqual(delRes, true, '[F2-1-3] deleteLog returns true');
    assert.strictEqual(committed.logs.size, 0, '[F2-1-4] deleteLog removes log entry');
    assert(inst.revision > revBeforeLog + 1, '[F2-1-5] deleteLog bumps db.revision');

    // 2. decrementNewCardsStudiedToday clamps at 0 globally and per-subject
    const day = new Date(2026, 11, 14, 12, 0, 0);
    const settingsHarness = Object.assign(Object.create(null), settingsModule, {
      syncNewCardsPerDayUI() {}
    });
    assert.strictEqual(settingsHarness.decrementNewCardsStudiedToday(day, 'subj_math'), 0, '[F2-1-6] decrement clamps at 0 when empty');
    settingsHarness.incrementNewCardsStudiedToday(day, 'subj_math');
    settingsHarness.incrementNewCardsStudiedToday(day, 'subj_math');
    assert.strictEqual(settingsHarness.decrementNewCardsStudiedToday(day, 'subj_math'), 1, '[F2-1-7] decrement reduces subj_math from 2 to 1');
    assert.strictEqual(settingsHarness.getNewCardsStudiedToday(day), 1, '[F2-1-8] global count also reduced to 1');
    assert.strictEqual(settingsHarness.decrementNewCardsStudiedToday(day, 'subj_math'), 0, '[F2-1-9] decrement reduces subj_math to 0');
    assert.strictEqual(settingsHarness.decrementNewCardsStudiedToday(day, 'subj_math'), 0, '[F2-1-10] decrement stays clamped at 0');

    // 3. Flashcard rateFlashcard + undoLastStudyAction
    const quizUndoBtn = makeMockEl('button', 'btn-quiz-undo');
    const fcUndoBtn = makeMockEl('button', 'btn-flashcard-undo');
    const els = new Map([
      ['btn-quiz-undo', quizUndoBtn],
      ['btn-flashcard-undo', fcUndoBtn],
      ['active-flashcard', makeMockEl('div', 'active-flashcard')],
      ['study-counter', makeMockEl('span', 'study-counter')],
      ['study-progress-fill', makeMockEl('div', 'study-progress-fill')],
      ['quiz-guess-override-bar', makeMockEl('div', 'quiz-guess-override-bar')]
    ]);
    const docListeners = {};
    const winListeners = {};
    global.document = {
      activeElement: null,
      body: makeMockEl('body'),
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener(evt, fn) { docListeners[evt] = fn; }
    };
    global.window = {
      scrollTo() {},
      addEventListener(evt, fn) { winListeners[evt] = fn; }
    };
    global.db = inst;

    const toasts = [];
    const studyHarness = Object.assign(
      Object.create(null),
      settingsModule,
      studyModule,
      eventsModule,
      {
        currentView: 'study',
        _renderSeq: { dashboard: 0, decks: 0, bank: 0, stats: 0 },
        _viewRendered: {},
        _renderedViewRevision: {},
        _escapeHtml: (s) => String(s ?? ''),
        formatRichText: (s) => String(s ?? ''),
        getCardImages: () => [],
        renderMissingImageBadgeHtml: () => '',
        clearPerQuestionTimer() {},
        startPerQuestionTimer() {},
        updateStudyCardActionsUI() {},
        preloadNextCardMath() {},
        syncNewCardsPerDayUI() {},
        saveActiveSessionState() {},
        markDbDirty() {},
        showToast(msg, type) { toasts.push({ msg, type }); },
        renderActiveStudyCard() {}
      }
    );

    studyHarness.activeSession = {
      mode: 'flashcard',
      subjectId: 'subj_math',
      cards: [card1, card2],
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      flashcardHistory: {},
      userAnswers: {},
      answeredList: []
    };

    studyHarness.rateFlashcard(3);
    assert.strictEqual(studyHarness.activeSession.currentIndex, 1, '[F2-1-11] rateFlashcard advances currentIndex to 1');
    assert.strictEqual(studyHarness.activeSession.correctCount, 1, '[F2-1-12] rateFlashcard increments correctCount');
    assert.strictEqual(els.get('btn-flashcard-undo').hidden, false, '[F2-1-13] Flashcard Undo button becomes visible after rating');
    assert.strictEqual(els.get('btn-flashcard-undo').disabled, false, '[F2-1-14] Flashcard Undo button is enabled after rating');
    assert.strictEqual(els.get('btn-quiz-undo').hidden, false, '[F2-1-14b] Quiz Undo button syncs visibility with snapshot');

    const undoneFc = await studyHarness.undoLastStudyAction();
    assert.strictEqual(undoneFc, true, '[F2-1-15] undoLastStudyAction returns true for flashcard');
    assert.strictEqual(studyHarness.activeSession.currentIndex, 0, '[F2-1-16] Undo restores currentIndex to 0');
    assert.strictEqual(studyHarness.activeSession.correctCount, 0, '[F2-1-17] Undo restores correctCount to 0');
    assert.strictEqual(studyHarness.activeSession.flashcardHistory[0], undefined, '[F2-1-18] Undo clears flashcardHistory[0]');
    assert.deepStrictEqual(card1.srs, initialSrs, '[F2-1-19] Undo restores card.srs to pre-answer snapshot');
    assert.deepStrictEqual(card1.stats, initialStats, '[F2-1-20] Undo restores card.stats to pre-answer snapshot');
    assert.deepStrictEqual(committed.cards.get('c_undo_1').srs, initialSrs, '[F2-1-21] Undo persists restored SRS to DB');
    assert.strictEqual(committed.logs.size, 0, '[F2-1-22] Undo deletes review log from DB');
    assert.strictEqual(studyHarness.getNewCardsStudiedToday(new Date(), 'subj_math'), 0, '[F2-1-23] Undo decrements newStudiedToday back to 0');
    assert.strictEqual(els.get('btn-flashcard-undo').hidden, true, '[F2-1-24] Flashcard Undo button hides after 1-step undo');
    assert.strictEqual(els.get('btn-quiz-undo').hidden, true, '[F2-1-24b] Quiz Undo button hides after 1-step undo');
    assert.strictEqual(toasts.at(-1)?.msg, 'Đã hoàn tác câu vừa chấm', '[F2-1-25] Undo shows expected toast');
    assert.strictEqual(await studyHarness.undoLastStudyAction(), false, '[F2-1-26] Second undo is strictly a no-op');

    // 4. Quiz handleQuizAnswer + Ctrl+Z shortcut (ignoring inputs)
    studyHarness.activeSession = {
      mode: 'srs',
      subjectId: 'subj_math',
      cards: [card1, card2],
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      userAnswers: {},
      answeredList: []
    };
    const optList = [
      { text: '1', isCorrect: false },
      { text: '2', isCorrect: true }
    ];
    await studyHarness.handleQuizAnswer(1, 1, card1, optList);
    assert.strictEqual(committed.logs.size, 1, '[F2-1-27] Quiz answer wrote 1 log');
    assert.strictEqual(studyHarness.getNewCardsStudiedToday(new Date(), 'subj_math'), 1, '[F2-1-28] Quiz answer incremented newStudiedToday to 1');
    assert.strictEqual(els.get('btn-quiz-undo').hidden, false, '[F2-1-28b] Quiz Undo button becomes visible after handleQuizAnswer');
    assert.strictEqual(els.get('btn-quiz-undo').disabled, false, '[F2-1-28c] Quiz Undo button is enabled after handleQuizAnswer');

    // Setup keyboard listener and test input guard vs Ctrl+Z
    studyHarness.initScrollTopButton = () => {};
    studyHarness.initNumberSteppers = () => {};
    studyHarness.initSpotlightHover = () => {};
    studyHarness.initCardEditImagePaste = () => {};
    studyHarness.setupEventListeners();

    let preventedInput = false;
    winListeners.keydown({
      key: 'z',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      target: { tagName: 'INPUT' },
      preventDefault() { preventedInput = true; }
    });
    assert.strictEqual(preventedInput, false, '[F2-1-29] Ctrl+Z ignores active INPUT element');
    assert(studyHarness.activeSession.lastActionSnapshot !== null, '[F2-1-30] Snapshot intact when Ctrl+Z ignored inside input');

    let preventedCtrlZ = false;
    winListeners.keydown({
      key: 'z',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      target: { tagName: 'BODY' },
      preventDefault() { preventedCtrlZ = true; }
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.strictEqual(preventedCtrlZ, true, '[F2-1-31] Ctrl+Z prevents default and triggers undo');
    assert.strictEqual(studyHarness.activeSession.userAnswers[0], undefined, '[F2-1-32] Ctrl+Z clears Quiz userAnswers[0]');
    assert.strictEqual(studyHarness.activeSession.answeredList.length, 0, '[F2-1-33] Ctrl+Z clears Quiz answeredList');
    assert.deepStrictEqual(committed.cards.get('c_undo_1').srs, initialSrs, '[F2-1-34] Ctrl+Z restores Quiz card SRS in DB');
    assert.strictEqual(committed.logs.size, 0, '[F2-1-35] Ctrl+Z deletes Quiz log from DB');
    assert.strictEqual(studyHarness.getNewCardsStudiedToday(new Date(), 'subj_math'), 0, '[F2-1-36] Ctrl+Z decrements newStudiedToday');
    assert.strictEqual(els.get('btn-quiz-undo').hidden, true, '[F2-1-37] Quiz Undo button hides after Ctrl+Z undo');
    assert.strictEqual(toasts.at(-1)?.msg, 'Đã hoàn tác câu vừa chấm', '[F2-1-38] Ctrl+Z shows undo toast');

    // 5. Numeric Quiz submitNumericAnswer + Cmd+Z / Undo button visibility & new session reset
    const numericCard = {
      id: 'c_undo_num',
      deckId: 'd_1',
      subjectId: 'subj_math',
      type: 'numeric',
      question: '5*5?',
      correct_answer: '25',
      srs: { ...initialSrs },
      stats: { ...initialStats }
    };
    await inst.saveCard(numericCard);
    const numInput = makeMockEl('input', 'quiz-numeric-input');
    numInput.value = '25';
    els.set('quiz-numeric-input', numInput);
    studyHarness.activeSession = {
      mode: 'free',
      subjectId: 'subj_math',
      cards: [numericCard],
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      userAnswers: {},
      answeredList: []
    };
    await studyHarness.submitNumericAnswer();
    assert.strictEqual(els.get('btn-quiz-undo').hidden, false, '[F2-1-39] Quiz Undo button becomes visible after submitNumericAnswer');
    assert.strictEqual(els.get('btn-quiz-undo').disabled, false, '[F2-1-40] Quiz Undo button is enabled after submitNumericAnswer');
    let preventedCmdZ = false;
    winListeners.keydown({
      key: 'Z',
      code: 'KeyZ',
      ctrlKey: false,
      metaKey: true,
      altKey: false,
      shiftKey: false,
      target: { tagName: 'BODY' },
      preventDefault() { preventedCmdZ = true; }
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.strictEqual(preventedCmdZ, true, '[F2-1-41] Cmd+Z triggers undo after numeric answer');
    assert.strictEqual(els.get('btn-quiz-undo').hidden, true, '[F2-1-42] Quiz Undo button hides after numeric Cmd+Z undo');
    assert.strictEqual(toasts.at(-1)?.msg, 'Đã hoàn tác câu vừa chấm', '[F2-1-43] Numeric Cmd+Z shows undo toast');
    assert.strictEqual(committed.logs.size, 0, '[F2-1-44] Numeric Cmd+Z deletes log from DB');

    // Starting a new session hides both Undo buttons even if previously visible
    els.get('btn-quiz-undo').hidden = false;
    els.get('btn-quiz-undo').disabled = false;
    els.get('btn-flashcard-undo').hidden = false;
    els.get('btn-flashcard-undo').disabled = false;
    studyHarness.navigateTo = () => {};
    await studyHarness.startSession(null, 'free');
    assert.strictEqual(els.get('btn-quiz-undo').hidden, true, '[F2-1-45] Starting new session hides Quiz Undo button');
    assert.strictEqual(els.get('btn-quiz-undo').disabled, true, '[F2-1-46] Starting new session disables Quiz Undo button');
    assert.strictEqual(els.get('btn-flashcard-undo').hidden, true, '[F2-1-46b] Starting new session hides Flashcard Undo button');

    // Static CSS & HTML contract: flat non-sticky study header, fixed toast container, relocated Undo buttons, single-row quiz meta header & filled active bookmark/flag icons
    const styleCss = readProjectFile('css/style.css');
    const indexHtml = readProjectFile('index.html');
    assert(styleCss.includes('.toast-container, #app-toast-container { position: fixed;'), '[F2-1-47] Toast container keeps fixed positioning in css/style.css');
    assert(!styleCss.includes('#view-study .quiz-header-bar { position: sticky;'), '[F2-1-48] Reverted sticky dark-box regression on #view-study .quiz-header-bar');
    assert(styleCss.includes('body.quiz-active, body.flashcard-active { height: auto; min-height: 100%; max-height: none; overflow-x: clip; overflow-y: auto; }'), '[F2-1-48b] Restored body.quiz-active overflow-y: auto');
    const studyHeaderMatch = indexHtml.match(/<section id="view-study"[\s\S]*?<div class="quiz-header-bar">([\s\S]*?)<\/div>\s*\r?\n\s*<!-- Per-Question/);
    assert(studyHeaderMatch && !studyHeaderMatch[1].includes('btn-study-undo'), '[F2-1-49] Study top .quiz-header-bar no longer contains #btn-study-undo');
    const quizFooterMatch = indexHtml.match(/<div class="quiz-footer-actions[^"]*">([\s\S]*?)<\/div>/);
    assert(quizFooterMatch && quizFooterMatch[1].includes('id="btn-quiz-undo"') && quizFooterMatch[1].includes('data-action="undo-study-action"'), '[F2-1-50] Quiz Undo button relocated into .quiz-footer-actions');
    const fcNavMatch = indexHtml.match(/<div class="card-nav-actions-group">([\s\S]*?)<\/div>/);
    assert(fcNavMatch && fcNavMatch[1].includes('id="btn-flashcard-undo"') && fcNavMatch[1].includes('data-action="undo-study-action"'), '[F2-1-51] Flashcard Undo button relocated into Flashcard nav control row');
    const quizAreaMatch = indexHtml.match(/<div id="study-quiz-area">([\s\S]*?)<!-- MODE B:/);
    assert(quizAreaMatch && !quizAreaMatch[1].includes('card-actions-toolbar'), '[F2-1-52] Removed redundant .card-actions-toolbar inside #study-quiz-area');
    const quizMetaHeaderMatch = indexHtml.match(/<div class="quiz-card-meta-header">([\s\S]*?)<h3 id="quiz-card-question"/);
    assert(
      quizMetaHeaderMatch &&
      quizMetaHeaderMatch[1].includes('id="quiz-card-tag"') &&
      quizMetaHeaderMatch[1].includes('class="card-utility-actions-group"') &&
      quizMetaHeaderMatch[1].includes('id="btn-card-bookmark"') &&
      quizMetaHeaderMatch[1].includes('id="btn-card-flag"') &&
      quizMetaHeaderMatch[1].includes('id="btn-card-edit"') &&
      quizMetaHeaderMatch[1].includes('id="btn-card-focus"') &&
      quizMetaHeaderMatch[1].includes('id="btn-quiz-card-next"'),
      '[F2-1-53] Merged .quiz-card-meta-header holds tags on left and utility actions + next button on right'
    );
    assert(
      styleCss.includes('.btn-card-action.active-bookmark, .btn-card-action.active-bookmark:hover { background: #f59e0b; color: #ffffff;') &&
      styleCss.includes('.btn-card-action.active-flag, .btn-card-action.active-flag:hover { background: #ef4444; color: #ffffff;'),
      '[F2-1-54] Active bookmark and flag buttons use solid #f59e0b/#ef4444 background with white text on rest and hover'
    );
    assert(styleCss.includes('.btn-card-action.active-bookmark svg, .btn-card-action.active-flag svg { fill: currentColor; stroke: currentColor; }'), '[F2-1-55] Active bookmark and flag SVGs are filled and stroked with currentColor');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.db = prevDb;
    global.localStorage = prevLS;
    global.SRS = prevSRS;
    global.sounds = prevSounds;
  }
});

test('[Wave F2-2] Quiz "Đoán bừa trúng" Hard/Again override from prevSrs, double-click lock, Cram guard & F flag shortcut', async () => {
  const prevDoc = global.document;
  const prevWin = global.window;
  const prevDb = global.db;
  const prevLS = global.localStorage;
  const prevSRS = global.SRS;
  const prevSounds = global.sounds;

  try {
    global.localStorage = createMockLocalStorage();
    global.SRS = SRS;
    global.sounds = { playCorrect() {}, playIncorrect() {}, playFlip() {}, playFanfare() {} };

    const { inst, committed } = createTransactionalIdb();
    const prevSrsA = { repetition: 2, interval: 6, easeFactor: 2.5, state: 'review', dueDate: Date.now() - 1000 };
    const cardA = {
      id: 'c_ov_a',
      deckId: 'd1',
      subjectId: 's1',
      question: 'Q A?',
      options: ['A. 1', 'B. 2'],
      answerIndex: 0,
      srs: { ...prevSrsA },
      stats: { reviewsCount: 2, correctCount: 2, incorrectCount: 0 }
    };
    const cardB = {
      id: 'c_ov_b',
      deckId: 'd1',
      subjectId: 's1',
      question: 'Q B?',
      options: ['A. 1', 'B. 2'],
      answerIndex: 0,
      srs: { ...prevSrsA },
      stats: { reviewsCount: 2, correctCount: 2, incorrectCount: 0 }
    };
    const cardC = {
      id: 'c_ov_c',
      deckId: 'd1',
      subjectId: 's1',
      question: 'Q C?',
      options: ['A. 1', 'B. 2'],
      answerIndex: 0,
      srs: { ...prevSrsA },
      stats: { reviewsCount: 2, correctCount: 2, incorrectCount: 0 }
    };
    await inst.saveCardsBatch([cardA, cardB, cardC]);
    global.db = inst;

    const overrideBar = makeMockEl('div', 'quiz-guess-override-bar');
    const btnHard = makeMockEl('button', 'btn-quiz-override-hard');
    const btnAgain = makeMockEl('button', 'btn-quiz-override-again');
    const els = new Map([
      ['quiz-guess-override-bar', overrideBar],
      ['btn-quiz-override-hard', btnHard],
      ['btn-quiz-override-again', btnAgain],
      ['study-counter', makeMockEl('span', 'study-counter')]
    ]);
    const winListeners = {};
    global.document = {
      activeElement: null,
      body: makeMockEl('body'),
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {}
    };
    global.window = {
      scrollTo() {},
      addEventListener(evt, fn) { winListeners[evt] = fn; }
    };

    const origRandom = Math.random;
    Math.random = () => 0.5;
    try {
      const toasts = [];
      let flagCalls = 0;
      const studyHarness = Object.assign(Object.create(null), settingsModule, studyModule, eventsModule, {
        currentView: 'study',
        _escapeHtml: (s) => String(s ?? ''),
        formatRichText: (s) => String(s ?? ''),
        clearPerQuestionTimer() {},
        saveActiveSessionState() {},
        markDbDirty() {},
        showToast(msg, type) { toasts.push({ msg, type }); },
        toggleCurrentCardFlag() { flagCalls++; }
      });

      // 1. Answer cardA correctly -> override Hard (2) matches SRS.calculateNext(prevSrsA, 2)
      const nowBefore = Date.now();
      const origDateNow = Date.now;
      Date.now = () => nowBefore;
      try {
        studyHarness.activeSession = {
          mode: 'srs',
          cramMode: false,
          cards: [cardA, cardB, cardC],
          currentIndex: 0,
          correctCount: 0,
          incorrectCount: 0,
          userAnswers: {},
          answeredList: []
        };
        const expectedHard = SRS.calculateNext(prevSrsA, 2, { fuzz: false, now: nowBefore });
        const doubleStepHard = SRS.calculateNext(SRS.calculateNext(prevSrsA, 3, { fuzz: false, now: nowBefore }), 2, { fuzz: false, now: nowBefore });

        await studyHarness.handleQuizAnswer(0, 0, cardA, [{ text: '1', isCorrect: true }, { text: '2', isCorrect: false }]);
        assert.strictEqual(overrideBar.hidden, false, '[F2-2-1] Override bar is shown after correct Quiz answer');
        assert.strictEqual(btnHard.disabled, false, '[F2-2-2] Hard override button starts enabled');

        const okHard = await studyHarness.overrideQuizAnswerRating(2);
        assert.strictEqual(okHard, true, '[F2-2-3] overrideQuizAnswerRating(2) succeeds');
        assert.deepStrictEqual(cardA.srs, expectedHard, '[F2-2-4] Hard override computes directly from prevSrs');
        assert.notDeepStrictEqual(cardA.srs, doubleStepHard, '[F2-2-5] Hard override does NOT double-step on top of GOOD');
        assert.deepStrictEqual(committed.cards.get('c_ov_a').srs, expectedHard, '[F2-2-6] Hard override persisted to DB');
        assert.strictEqual(btnHard.disabled, true, '[F2-2-7] Hard override button disables after click');
        assert.strictEqual(btnAgain.disabled, true, '[F2-2-8] Again override button disables after click');
        assert.strictEqual(btnHard.classList.contains('active'), true, '[F2-2-9] Hard override button gets active class');
        assert.strictEqual(await studyHarness.overrideQuizAnswerRating(1), false, '[F2-2-10] Second override attempt is blocked');

        // 2. Answer cardB correctly -> override Again (1) resets from prevSrs and requeues cardB
        studyHarness.activeSession = {
          mode: 'free',
          cramMode: false,
          cards: [cardB, cardC],
          currentIndex: 0,
          correctCount: 0,
          incorrectCount: 0,
          userAnswers: {},
          answeredList: []
        };
        const expectedAgain = SRS.calculateNext(prevSrsA, 1, { fuzz: false, now: nowBefore });
        await studyHarness.handleQuizAnswer(0, 0, cardB, [{ text: '1', isCorrect: true }, { text: '2', isCorrect: false }]);
        const okAgain = await studyHarness.overrideQuizAnswerRating(1);
        assert.strictEqual(okAgain, true, '[F2-2-11] overrideQuizAnswerRating(1) succeeds');
        assert.deepStrictEqual(cardB.srs, expectedAgain, '[F2-2-12] Again override computes from prevSrs');
        assert.strictEqual(studyHarness.activeSession.cards.length, 3, '[F2-2-13] Again override requeues card in current session');
        assert.strictEqual(studyHarness.activeSession.cards[2].id, 'c_ov_b', '[F2-2-14] Requeued card appears later in session queue');
      } finally {
        Date.now = origDateNow;
      }

      // 3. Cram Mode suppresses override bar and refuses overrideQuizAnswerRating
      studyHarness.activeSession = {
        mode: 'free',
        cramMode: true,
        cards: [cardC],
        currentIndex: 0,
        correctCount: 0,
        incorrectCount: 0,
        userAnswers: {},
        answeredList: []
      };
      await studyHarness.handleQuizAnswer(0, 0, cardC, [{ text: '1', isCorrect: true }, { text: '2', isCorrect: false }]);
      assert.strictEqual(overrideBar.hidden, true, '[F2-2-15] Override bar remains hidden in Cram Mode');
      assert.strictEqual(await studyHarness.overrideQuizAnswerRating(2), false, '[F2-2-16] Override refused in Cram Mode');

      // 4. F shortcut toggles Flag in Quiz Mode (while ignoring inputs)
      studyHarness.initScrollTopButton = () => {};
      studyHarness.initNumberSteppers = () => {};
      studyHarness.initSpotlightHover = () => {};
      studyHarness.initCardEditImagePaste = () => {};
      studyHarness.setupEventListeners();

      winListeners.keydown({
        key: 'f',
        repeat: false,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target: { tagName: 'TEXTAREA' },
        preventDefault() {}
      });
      assert.strictEqual(flagCalls, 0, '[F2-2-17] F shortcut ignores active TEXTAREA');

      let preventedF = false;
      winListeners.keydown({
        key: 'f',
        repeat: false,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        target: { tagName: 'BODY' },
        preventDefault() { preventedF = true; }
      });
      assert.strictEqual(preventedF, true, '[F2-2-18] F shortcut prevents default in Quiz Mode');
      assert.strictEqual(flagCalls, 1, '[F2-2-19] F shortcut calls toggleCurrentCardFlag in Quiz Mode');
    } finally {
      Math.random = origRandom;
    }
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.db = prevDb;
    global.localStorage = prevLS;
    global.SRS = prevSRS;
    global.sounds = prevSounds;
  }
});

test('[Wave F2-3] Unseen-first batch filtering, 30/50/100/all slicing & 0-unseen guard in Modes 1, 5, 6', async () => {
  const prevDoc = global.document;
  const prevDb = global.db;

  try {
    const unseenCards = Array.from({ length: 65 }, (_, i) => ({
      id: `unseen_${i}`,
      deckId: 'd1',
      subjectId: 's1',
      topic: 'Algebra',
      srs: { state: 'new', dueDate: null },
      stats: { reviewsCount: 0 }
    }));
    const seenCards = Array.from({ length: 15 }, (_, i) => ({
      id: `seen_${i}`,
      deckId: 'd1',
      subjectId: 's1',
      topic: 'Algebra',
      srs: { state: 'review', dueDate: Date.now() + 86400000 },
      stats: { reviewsCount: 3 }
    }));
    const allMixed = [...seenCards, ...unseenCards];

    global.db = {
      getAllCards: async () => allMixed,
      getCardsByDeck: async () => allMixed,
      getCardsBySubject: async () => allMixed,
      getCardsByTopics: async () => allMixed,
      getAllDecks: async () => [{ id: 'd1', name: 'Deck 1', subjectId: 's1' }]
    };

    const freeToggle = makeMockEl('input', 'free-unseen-only-toggle');
    const topicToggle = makeMockEl('input', 'topic-unseen-only-toggle');
    const blindToggle = makeMockEl('input', 'blind-unseen-only-toggle');
    const els = new Map([
      ['free-unseen-only-toggle', freeToggle],
      ['topic-unseen-only-toggle', topicToggle],
      ['blind-unseen-only-toggle', blindToggle]
    ]);
    global.document = {
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => []
    };

    const toasts = [];
    const studyHarness = Object.assign(Object.create(null), studyModule, {
      activeSession: null,
      cramModeEnabled: false,
      _renderModalSubjectDropdown: modalsModule._renderModalSubjectDropdown,
      _initCramSessionMeta() {},
      navigateTo() {},
      _closeModal() {},
      showToast(msg, type) { toasts.push({ msg, type }); }
    });

    assert.strictEqual(studyHarness.isCardUnseen(unseenCards[0]), true, '[F2-3-1] Detects unseen card');
    assert.strictEqual(studyHarness.isCardUnseen(seenCards[0]), false, '[F2-3-2] Excludes seen card');

    // Mode 1 (free): unseenOnly with default batchSize=50
    freeToggle.checked = true;
    await studyHarness.startSession(null, 'free');
    assert.strictEqual(studyHarness.activeSession.cards.length, 50, '[F2-3-3] Mode 1 slices unseen cards to default batch size 50');
    assert(studyHarness.activeSession.cards.every((c) => studyHarness.isCardUnseen(c)), '[F2-3-4] Mode 1 contains only unseen cards');

    // Mode 1 with batchSize=30 and batchSize='all'
    await studyHarness.startSession(null, 'free', { unseenOnly: true, batchSize: 30 });
    assert.strictEqual(studyHarness.activeSession.cards.length, 30, '[F2-3-5] Mode 1 slices unseen cards to 30');
    await studyHarness.startSession(null, 'free', { unseenOnly: true, batchSize: 'all' });
    assert.strictEqual(studyHarness.activeSession.cards.length, 65, '[F2-3-6] Mode 1 batchSize=all keeps all 65 unseen cards');

    // Mode 5 (topic): unseenOnly slicing
    studyHarness.selectedSubjectForTopicPicker = 's1';
    studyHarness.currentDeckIdForTopic = null;
    studyHarness.selectedTopicsForReview = new Set(['Algebra']);
    await studyHarness.startTopicReview({ unseenOnly: true, batchSize: 30 });
    assert.strictEqual(studyHarness.activeSession.cards.length, 30, '[F2-3-7] Mode 5 slices unseen topic cards to 30');
    assert(studyHarness.activeSession.cards.every((c) => studyHarness.isCardUnseen(c)), '[F2-3-8] Mode 5 includes only unseen cards');

    // Mode 6 (blind): unseenOnly slicing
    await studyHarness.startBlindMode({ subjectId: 's1', unseenOnly: true, batchSize: 100 });
    assert.strictEqual(studyHarness.activeSession.cards.length, 65, '[F2-3-9] Mode 6 returns all 65 unseen cards when batchSize=100');
    assert(studyHarness.activeSession.cards.every((c) => studyHarness.isCardUnseen(c)), '[F2-3-10] Mode 6 includes only unseen cards');

    // 0-unseen guard across Modes 1, 5, 6
    global.db.getAllCards = async () => seenCards;
    global.db.getCardsByDeck = async () => seenCards;
    global.db.getCardsBySubject = async () => seenCards;
    global.db.getCardsByTopics = async () => seenCards;

    studyHarness.activeSession = null;
    await studyHarness.startSession(null, 'free', { unseenOnly: true, batchSize: 50 });
    assert.strictEqual(studyHarness.activeSession, null, '[F2-3-11] Mode 1 refuses empty session when 0 unseen cards');
    assert.strictEqual(toasts.at(-1)?.msg, 'Đã học hết câu mới trong phạm vi này', '[F2-3-12] Mode 1 shows 0-unseen toast');

    await studyHarness.startTopicReview({ unseenOnly: true, batchSize: 50 });
    assert.strictEqual(studyHarness.activeSession, null, '[F2-3-13] Mode 5 refuses empty session when 0 unseen cards');
    assert.strictEqual(toasts.at(-1)?.msg, 'Đã học hết câu mới trong phạm vi này', '[F2-3-14] Mode 5 shows 0-unseen toast');

    await studyHarness.startBlindMode({ subjectId: 's1', unseenOnly: true, batchSize: 50 });
    assert.strictEqual(studyHarness.activeSession, null, '[F2-3-15] Mode 6 refuses empty session when 0 unseen cards');
    assert.strictEqual(toasts.at(-1)?.msg, 'Đã học hết câu mới trong phạm vi này', '[F2-3-16] Mode 6 shows 0-unseen toast');

    // Mode 1 & Mode 6 launch popup modal contract + clean Dashboard mode cards
    const indexHtml = readProjectFile('index.html');
    const modesGridMatch = indexHtml.match(/<div class="study-modes-grid" id="study-modes-grid">([\s\S]*?)<!-- Section 2:/);
    assert(modesGridMatch, '[F2-3-17] Found #study-modes-grid section in index.html');
    assert(!modesGridMatch[1].includes('unseen-batch-group'), '[F2-3-18] Dashboard mode cards have zero exposed inline unseen-batch controls');
    assert(modesGridMatch[1].includes('id="btn-mode-free"') && modesGridMatch[1].includes('data-action="open-free-modal"'), '[F2-3-19] Mode 1 card triggers open-free-modal launch popup');
    assert(modesGridMatch[1].includes('id="btn-mode-blind"') && modesGridMatch[1].includes('data-action="open-blind-modal"'), '[F2-3-20] Mode 6 card triggers open-blind-modal launch popup');
    assert(
      indexHtml.includes('id="modal-free-setup"') &&
      indexHtml.includes('id="free-subject-select"') &&
      indexHtml.includes('id="free-deck-select"') &&
      indexHtml.includes('Tất cả môn') &&
      indexHtml.includes('Tất cả bộ thẻ') &&
      indexHtml.includes('id="free-unseen-only-toggle"') &&
      indexHtml.includes('id="btn-free-start"'),
      '[F2-3-21] Mode 1 launch popup modal contains Subject/Deck selectors, unseen toggle, batch selector, and start button'
    );
    assert(indexHtml.includes('id="modal-blind-setup"') && indexHtml.includes('id="blind-unseen-only-toggle"') && indexHtml.includes('id="btn-blind-start"'), '[F2-3-22] Mode 6 launch popup modal contains unseen toggle, batch selector, and start button');

    // Behavioral flow: openFreeModal -> Subject & Deck filtering -> dynamic count -> startFreeFromModal
    const multiSubjects = [
      { id: 's1', name: 'Toán học', icon: 'math' },
      { id: 's2', name: 'Vật lý', icon: 'zap' }
    ];
    const multiDecks = [
      { id: 'd1', name: 'Đại số', subjectId: 's1' },
      { id: 'd2', name: 'Giải tích', subjectId: 's1' },
      { id: 'd3', name: 'Cơ học', subjectId: 's2' }
    ];
    const s2Unseen = Array.from({ length: 12 }, (_, i) => ({
      id: `s2_u_${i}`,
      deckId: 'd3',
      subjectId: 's2',
      srs: { state: 'new', dueDate: null },
      stats: { reviewsCount: 0 }
    }));
    const s2Seen = Array.from({ length: 8 }, (_, i) => ({
      id: `s2_s_${i}`,
      deckId: 'd3',
      subjectId: 's2',
      srs: { state: 'review', dueDate: Date.now() + 86400000 },
      stats: { reviewsCount: 2 }
    }));
    const combinedCards = [...allMixed, ...s2Unseen, ...s2Seen];
    global.db.getAllSubjects = async () => multiSubjects;
    global.db.getAllDecks = async () => multiDecks;
    global.db.getAllCards = async () => combinedCards;
    global.db.getCardsBySubject = async (subjId) => combinedCards.filter((c) => c.subjectId === subjId);
    global.db.getCardsByDeck = async (dId) => combinedCards.filter((c) => c.deckId === dId);

    const freeModalEl = makeMockEl('div', 'modal-free-setup');
    const freeAvailEl = makeMockEl('div', 'free-available-count');
    const freeStartBtn = makeMockEl('button', 'btn-free-start');
    const freeSubjSelect = makeMockEl('select', 'free-subject-select');
    const freeSubjMenu = makeMockEl('div', 'free-subject-dropdown-menu');
    const freeSubjLabel = makeMockEl('span', 'free-subject-dropdown-label');
    const freeDeckSelect = makeMockEl('select', 'free-deck-select');
    const freeDeckMenu = makeMockEl('div', 'free-deck-dropdown-menu');
    const freeDeckLabel = makeMockEl('span', 'free-deck-dropdown-label');
    els.set('modal-free-setup', freeModalEl);
    els.set('free-available-count', freeAvailEl);
    els.set('btn-free-start', freeStartBtn);
    els.set('free-subject-select', freeSubjSelect);
    els.set('free-subject-dropdown-menu', freeSubjMenu);
    els.set('free-subject-dropdown-label', freeSubjLabel);
    els.set('free-deck-select', freeDeckSelect);
    els.set('free-deck-dropdown-menu', freeDeckMenu);
    els.set('free-deck-dropdown-label', freeDeckLabel);
    let shownModal = null;
    let closedModal = null;
    studyHarness._showModal = (m) => { shownModal = m; };
    studyHarness._closeModal = (m) => { closedModal = m; };

    await studyHarness.openFreeModal();
    assert.strictEqual(shownModal, freeModalEl, '[F2-3-23] openFreeModal opens #modal-free-setup');
    assert.strictEqual(freeToggle.checked, false, '[F2-3-24] openFreeModal resets unseen toggle to false');
    assert.strictEqual(studyHarness._unseenBatchSizes.free, '50', '[F2-3-25] openFreeModal defaults batch size to 50');
    assert.strictEqual(freeSubjSelect.value, 'all', '[F2-3-25b] openFreeModal defaults Subject to all');
    assert.strictEqual(freeSubjLabel.textContent, 'Tất cả môn', '[F2-3-25c] openFreeModal defaults Subject label to Tất cả môn');
    assert.strictEqual(freeDeckSelect.value, 'all', '[F2-3-25d] openFreeModal defaults Deck to all');
    assert.strictEqual(freeDeckLabel.textContent, 'Tất cả bộ thẻ', '[F2-3-25e] openFreeModal defaults Deck label to Tất cả bộ thẻ');
    assert(freeAvailEl.textContent.includes('100') && freeAvailEl.textContent.includes('77'), '[F2-3-26] openFreeModal displays total (100) and unseen (77) counts');

    // Selecting Subject s2 filters Deck list to only Cơ học (d3) and updates count to 20 total / 12 unseen
    studyHarness.selectFreeSubject('s2', 'Vật lý');
    assert.strictEqual(freeSubjSelect.value, 's2', '[F2-3-26b] selectFreeSubject updates Subject select value');
    assert(freeDeckMenu.innerHTML.includes('Cơ học') && !freeDeckMenu.innerHTML.includes('Đại số'), '[F2-3-26c] Deck selector filters strictly by selected Subject');
    assert(freeAvailEl.textContent.includes('20') && freeAvailEl.textContent.includes('12'), '[F2-3-26d] #free-available-count updates dynamically on Subject change');

    // Toggling Chỉ câu chưa học updates #free-available-count dynamically
    freeToggle.checked = true;
    studyHarness.syncUnseenBatchControlsUI('free');
    assert(freeAvailEl.textContent.includes('12 câu chưa học'), '[F2-3-26e] #free-available-count updates dynamically when unseen toggle changes');

    // Selecting Deck d3 + starting passes deckId='d3' & subjectId='s2'
    studyHarness.selectFreeDeck('d3', 'Cơ học');
    assert.strictEqual(freeDeckSelect.value, 'd3', '[F2-3-26f] selectFreeDeck updates Deck select value');
    studyHarness.setUnseenBatchSize('free', '30');
    await studyHarness.startFreeFromModal();
    assert.strictEqual(closedModal, freeModalEl, '[F2-3-27] startFreeFromModal closes modal after starting session');
    assert.strictEqual(studyHarness.activeSession.deckId, 'd3', '[F2-3-27b] startFreeFromModal passes selected deckId');
    assert.strictEqual(studyHarness.activeSession.subjectId, 's2', '[F2-3-27c] startFreeFromModal passes selected subjectId');
    assert.strictEqual(studyHarness.activeSession.cards.length, 12, '[F2-3-28] startFreeFromModal respects Deck + unseen filter (12 unseen in d3)');
    assert(studyHarness.activeSession.cards.every((c) => studyHarness.isCardUnseen(c) && c.deckId === 'd3'), '[F2-3-29] startFreeFromModal session contains only unseen cards from selected deck');

    // Starting with Subject s1 + All decks passes deckId=null, subjectId='s1', batchSize=30
    studyHarness.selectFreeSubject('s1', 'Toán học');
    freeToggle.checked = true;
    studyHarness.setUnseenBatchSize('free', '30');
    await studyHarness.startFreeFromModal();
    assert.strictEqual(studyHarness.activeSession.deckId, null, '[F2-3-30] Subject-only selection passes deckId=null');
    assert.strictEqual(studyHarness.activeSession.subjectId, 's1', '[F2-3-31] Subject-only selection passes subjectId=s1');
    assert.strictEqual(studyHarness.activeSession.cards.length, 30, '[F2-3-32] Subject-only unseen batch slices to 30');
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
  }
});

test('[Wave F2-4] Exam topicBreakdown weakest-first sorting, exam_history 50-cap, review strip & history panel', async () => {
  const prevDoc = global.document;
  const prevDb = global.db;

  try {
    const { inst, committed } = createTransactionalIdb();
    global.db = inst;

    const breakdownEl = makeMockEl('div', 'exam-review-topic-breakdown');
    const reviewSection = makeMockEl('section', 'exam-review-section');
    reviewSection.querySelectorAll = () => [];
    const historyDetails = makeMockEl('details', 'exam-history-details');
    const historyList = makeMockEl('div', 'exam-history-list');
    const historyBadge = makeMockEl('span', 'exam-history-count-badge');
    const els = new Map([
      ['exam-review-section', reviewSection],
      ['exam-review-topic-breakdown', breakdownEl],
      ['exam-review-list', makeMockEl('div', 'exam-review-list')],
      ['exam-review-count-all', makeMockEl('span', 'exam-review-count-all')],
      ['exam-review-count-wrong', makeMockEl('span', 'exam-review-count-wrong')],
      ['exam-review-count-flagged', makeMockEl('span', 'exam-review-count-flagged')],
      ['exam-review-score', makeMockEl('span', 'exam-review-score')],
      ['exam-history-details', historyDetails],
      ['exam-history-list', historyList],
      ['exam-history-count-badge', historyBadge]
    ]);

    global.document = {
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => []
    };

    const examHarness = Object.assign(Object.create(null), examModule, {
      currentView: 'exam',
      _escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
      formatRichText: (s) => String(s ?? ''),
      getCardImages: () => [],
      renderMissingImageBadgeHtml: () => '',
      getOptionLetterMap: () => ({}),
      remapExplanationLetters: (s) => s,
      getCorrectOptionIndex: (c) => c.answerIndex ?? 0,
      cleanOptionText: (t, i) => ({ letter: String.fromCharCode(65 + i), cleanText: String(t) }),
      _renderExamPalette() {},
      completeSession() {},
      markDbDirty() {}
    });

    // Seed 50 prior history entries to test 50-entry cap
    const seedHistory = Array.from({ length: 50 }, (_, idx) => ({
      id: `old_${idx}`,
      timestamp: 1700000000000 + idx * 1000,
      title: `Attempt ${idx}`,
      total: 10,
      correct: 8,
      scorePct: 80,
      durationSec: 120,
      topicBreakdown: []
    }));
    await inst.setMeta('exam_history', seedHistory);

    const cards = [
      { id: 'e1', deckId: 'd1', topic: 'Optics', options: ['A. 1', 'B. 2'], answerIndex: 0 },
      { id: 'e2', deckId: 'd1', topic: 'Optics', options: ['A. 1', 'B. 2'], answerIndex: 0 },
      { id: 'e3', deckId: 'd1', topic: 'Optics', options: ['A. 1', 'B. 2'], answerIndex: 0 },
      { id: 'e4', deckId: 'd1', topic: 'Optics', options: ['A. 1', 'B. 2'], answerIndex: 0 }, // Optics: 1/4 = 25%
      { id: 'e5', deckId: 'd1', topic: 'Mechanics', options: ['A. 1', 'B. 2'], answerIndex: 0 },
      { id: 'e6', deckId: 'd1', topic: 'Mechanics', options: ['A. 1', 'B. 2'], answerIndex: 0 }, // Mechanics: 1/2 = 50%
      { id: 'e7', deckId: 'd1', topic: 'Thermo', options: ['A. 1', 'B. 2'], answerIndex: 0 } // Thermo: 1/1 = 100%
    ];
    await inst.saveCardsBatch(cards);

    examHarness.activeSession = {
      mode: 'exam',
      title: 'Thi thử Vật Lý',
      subjectId: 'subj_phys',
      deckId: 'd1',
      startTime: Date.now() - 95000,
      timerEnabled: false,
      cards,
      userAnswers: { 0: 0, 1: 1, 2: 1, 3: 1, 4: 0, 5: 1, 6: 0 },
      flaggedIndices: new Set([1]),
      answeredList: [],
      submitted: false
    };

    await examHarness.submitExam();

    // Verify topicBreakdown sorted weakest-first
    assert.deepStrictEqual(
      examHarness.activeSession.topicBreakdown,
      [
        { topic: 'Optics', total: 4, correct: 1, wrong: 3, pct: 25 },
        { topic: 'Mechanics', total: 2, correct: 1, wrong: 1, pct: 50 },
        { topic: 'Thermo', total: 1, correct: 1, wrong: 0, pct: 100 }
      ],
      '[F2-4-1] topicBreakdown sorts weakest-first (pct asc, wrong desc)'
    );

    // Verify exam_history capped at 50 with newest entry retained
    const savedHistory = committed.meta.get('exam_history')?.value || [];
    assert.strictEqual(savedHistory.length, 50, '[F2-4-2] exam_history is capped at 50 entries');
    assert.strictEqual(savedHistory[0].id, 'old_1', '[F2-4-3] Oldest entry (old_0) was evicted');
    const newest = savedHistory[49];
    assert.strictEqual(newest.title, 'Thi thử Vật Lý', '[F2-4-4] Newest entry saved at tail');
    assert.strictEqual(newest.correct, 3, '[F2-4-5] Newest entry stores correct count');
    assert.strictEqual(newest.total, 7, '[F2-4-6] Newest entry stores total count');

    // Verify openExamReview renders topic breakdown strip
    examHarness.renderExamReviewSection(examHarness.activeSession, 'all');
    assert.strictEqual(breakdownEl.hidden, false, '[F2-4-7] Review topic breakdown strip is visible');
    assert(
      breakdownEl.innerHTML.includes('Phân tích theo chương') &&
      breakdownEl.innerHTML.includes('Optics') &&
      breakdownEl.innerHTML.includes('1/4 (25%)') &&
      breakdownEl.innerHTML.includes('is-weak') &&
      breakdownEl.innerHTML.includes('is-medium') &&
      breakdownEl.innerHTML.includes('is-strong'),
      '[F2-4-8] Topic breakdown strip renders color-coded topic accuracy chips'
    );

    // Verify renderExamHistoryPanel shows latest 10 attempts
    const renderedHistory = await examHarness.renderExamHistoryPanel();
    assert.strictEqual(renderedHistory.length, 10, '[F2-4-9] History panel renders latest 10 attempts');
    assert.strictEqual(historyDetails.hidden, false, '[F2-4-10] History collapsible is unhidden');
    assert.strictEqual(historyBadge.textContent, '10', '[F2-4-11] History count badge shows 10');
    assert(historyList.innerHTML.includes('Thi thử Vật Lý'), '[F2-4-12] History list renders latest attempt title');
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
  }
});

test('[Wave F2-5] Question Bank 1-click "Export AI" formats filtered cards and copies with fallback', async () => {
  const prevDoc = global.document;
  const prevNav = global.navigator;

  try {
    const subjLabelEl = makeMockEl('span', 'bank-subject-dropdown-label');
    subjLabelEl.textContent = 'Toán Cao Cấp';
    const els = new Map([
      ['bank-subject-dropdown-label', subjLabelEl],
      ['bank-deck-dropdown-label', makeMockEl('span', 'bank-deck-dropdown-label')]
    ]);
    global.document = {
      getElementById: (id) => els.get(id) || null,
      createElement: (tag) => makeMockEl(tag),
      body: makeMockEl('body'),
      execCommand: () => false
    };

    let clipboardText = '';
    Object.defineProperty(global, 'navigator', {
      configurable: true,
      value: {
        clipboard: {
          writeText: async (txt) => {
            clipboardText = txt;
          }
        }
      }
    });

    const filteredCards = [
      {
        id: 'b1',
        question: 'Đạo hàm của $x^2$ là gì?',
        options: ['A. $x$', 'B. $2x$', 'C. $x^2$', 'D. $2$'],
        correct_option_id: 'b',
        explanation: 'Áp dụng công thức lũy thừa.'
      },
      {
        id: 'b2',
        question: 'Tích phân của $2x$ là gì?',
        options: ['A. $x^2 + C$', 'B. $2x^2$'],
        answerIndex: 0
      }
    ];

    const toasts = [];
    const bankHarness = Object.assign(Object.create(null), bankModule, {
      formatCardsForAIReview: (items, opts) => formatCardsForAIReview(items, opts),
      copyTextToClipboard: examModule.copyTextToClipboard,
      currentFilteredBankCards: filteredCards,
      bankFilters: { topic: 'Giải tích', difficulty: '', source: '', search: '' },
      showToast(msg, type) { toasts.push({ msg, type }); }
    });

    const res = await bankHarness.exportFilteredBankForAI();
    assert.strictEqual(res.copied, true, '[F2-5-1] exportFilteredBankForAI copies successfully');
    assert.strictEqual(res.count, 2, '[F2-5-2] Reports exact filtered count 2');
    assert(clipboardText.includes('Đạo hàm của $x^2$') && clipboardText.includes('Ngân hàng câu hỏi (đã lọc)'), '[F2-5-3] Clipboard text formatted with bank-filter mode');
    assert.strictEqual(toasts.at(-1)?.msg, 'Đã copy 2 câu hỏi để dán cho AI', '[F2-5-4] Shows exact toast message');

    // Empty filter result warns without copying
    bankHarness.currentFilteredBankCards = [];
    const emptyRes = await bankHarness.exportFilteredBankForAI();
    assert.strictEqual(emptyRes.copied, false, '[F2-5-5] Empty filter does not copy');
    assert.strictEqual(emptyRes.count, 0, '[F2-5-6] Empty filter returns count 0');
    assert.strictEqual(toasts.at(-1)?.type, 'warning', '[F2-5-7] Empty filter shows warning toast');
  } finally {
    global.document = prevDoc;
    if (prevNav === undefined) delete global.navigator;
    else Object.defineProperty(global, 'navigator', { configurable: true, value: prevNav });
  }
});

test('[Wave F2-6] Lazy ascii-bg.js loading, SW v4.20.0, safe legacy DB check & sentinel-guarded deletion, CSS hygiene', async () => {
  const prevDoc = global.document;
  const prevWin = global.window;
  const prevDb = global.db;
  const prevLS = global.localStorage;
  const prevIdb = global.indexedDB;

  try {
    // 1. Static checks: index.html omits ascii-bg.js, sw.js precaches it and bumps to v4.20.0, DB_VERSION=3, no `) :`
    const indexHtml = readProjectFile('index.html');
    const swExports = require(path.join(ROOT_DIR, 'sw.js'));
    const dbSrc = readProjectFile('js/db.js');
    const styleCss = readProjectFile('css/style.css');

    assert(!/<script[^>]+src=["']\.\/js\/ascii-bg\.js["']/i.test(indexHtml), '[F2-6-1] index.html does not statically include ./js/ascii-bg.js');
    assert(!swExports.STATIC_ASSETS.includes('./js/ascii-bg.js'), '[F2-6-2] sw.js excludes ./js/ascii-bg.js from initial STATIC_ASSETS precache (cached on first load)');
    assert(/^tinhminhlakey-v4\.[2-9][0-9]\.[0-9]+$/.test(swExports.CACHE_VERSION_PREFIX), '[F2-6-3] sw.js CACHE_VERSION_PREFIX is tinhminhlakey-v4.20.0 or newer');
    assert(dbSrc.includes('const DB_VERSION = 3;'), '[F2-6-4] DB_VERSION remains untouched at 3');
    assert(!/\)\s+:/.test(styleCss), '[F2-6-5] css/style.css introduces zero `) :` descendant selectors');

    // 2. Lazy loader never fires for non-ASCII themes and memoizes for ascii theme
    global.localStorage = createMockLocalStorage();
    const injectedScripts = [];
    const headMock = {
      appendChild(el) {
        injectedScripts.push(el);
        queueMicrotask(() => {
          global.window.AsciiBg = {
            _started: 0,
            _stopped: 0,
            _preset: 'slideshow',
            start() { this._started++; this._running = true; },
            stop() { this._stopped++; this._running = false; },
            selectPreset(p) { this._preset = p; },
            getState() { return { mode: 'single', scene: this._preset }; }
          };
          el.emit('load');
        });
        return el;
      }
    };
    const rootAttrs = { 'data-theme': 'white-orange' };
    global.document = {
      hidden: false,
      head: headMock,
      documentElement: {
        classList: { add() {}, remove() {}, contains: () => false },
        setAttribute(k, v) { rootAttrs[k] = String(v); },
        getAttribute(k) { return rootAttrs[k] || null; }
      },
      body: { dataset: {}, classList: { contains: () => false } },
      createElement: (tag) => makeMockEl(tag),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => []
    };
    global.window = {
      matchMedia: () => ({ matches: false })
    };
    global.db = {
      getMeta: async () => null,
      setMeta: async () => {}
    };

    const settingsHarness = Object.assign(Object.create(null), settingsModule, {
      syncThemeCardsUI() {},
      syncAsciiSceneUI() {},
      updateHeroQuote() {},
      preloadWallpaper: async () => {}
    });

    await settingsHarness.setTheme('white-orange', { syncDefaultBg: false, animate: false });
    await settingsHarness.setTheme('monochrome', { syncDefaultBg: false, animate: false });
    await settingsHarness.setTheme('violet-rose', { syncDefaultBg: false, animate: false });
    assert.strictEqual(injectedScripts.length, 0, '[F2-6-6] Non-ASCII themes never load ascii-bg.js');

    await settingsHarness.setTheme('ascii', { syncDefaultBg: false, animate: false });
    assert.strictEqual(injectedScripts.length, 1, '[F2-6-7] Switching to ascii theme dynamically injects ascii-bg.js once');
    assert.strictEqual(global.window.AsciiBg._started, 1, '[F2-6-8] AsciiBg.start() runs once loaded');

    // Second call uses memoized window.AsciiBg without injecting a duplicate <script>
    await settingsHarness.setTheme('ascii', { syncDefaultBg: false, animate: false });
    assert.strictEqual(injectedScripts.length, 1, '[F2-6-9] Repeated ascii theme calls never inject duplicate script');

    // 3. checkLegacyDbExists() probes without creating empty DBs & deleteLegacyDatabases() requires sentinel
    let upgradedAborted = 0;
    const deleteCalls = [];
    const legacyNames = new Set(['MindSparksQuizDB', 'MindSparksLofiDB']);
    global.indexedDB = {
      open() {
        const req = { result: null, onupgradeneeded: null, onsuccess: null, onerror: null };
        queueMicrotask(() => {
          const tx = { abort() { upgradedAborted++; } };
          req.transaction = tx;
          if (typeof req.onupgradeneeded === 'function') req.onupgradeneeded({ target: req });
          req.error = new Error('AbortError');
          if (typeof req.onerror === 'function') req.onerror({ target: req });
        });
        return req;
      },
      deleteDatabase(name) {
        deleteCalls.push(name);
        legacyNames.delete(name);
        const req = { onsuccess: null, onerror: null, onblocked: null };
        queueMicrotask(() => { if (typeof req.onsuccess === 'function') req.onsuccess(); });
        return req;
      }
    };

    const { inst, committed } = createTransactionalIdb();
    const existsFalse = await inst.checkLegacyDbExists();
    assert.strictEqual(existsFalse, false, '[F2-6-10] checkLegacyDbExists returns false when absent');
    assert.strictEqual(upgradedAborted, 2, '[F2-6-11] Fallback probe aborts upgrade transactions so no empty DBs are created');

    global.indexedDB.databases = async () => [...legacyNames].map(name => ({ name }));
    assert.strictEqual(await inst.checkLegacyDbExists(), true, '[F2-6-12] checkLegacyDbExists detects MindSparksQuizDB via databases()');

    // Without sentinel: MUST refuse deletion
    const refused = await inst.deleteLegacyDatabases();
    assert.strictEqual(refused.deleted, false, '[F2-6-13] Refuses deletion without legacy_db_migrated_v1 sentinel');
    assert.strictEqual(refused.status, 'refused_missing_sentinel', '[F2-6-14] Reports refused_missing_sentinel status');
    assert.strictEqual(deleteCalls.length, 0, '[F2-6-15] Never calls deleteDatabase without sentinel');

    // A quiz migration marker covers only the quiz database.
    committed.meta.set('legacy_db_migrated_v1', {
      key: 'legacy_db_migrated_v1',
      value: { status: 'migrated', migratedAt: Date.now() }
    });
    global.localStorage.setItem('tinhminh_lofi_db_migrated', 'skipped_non_empty');
    const deleted = await inst.deleteLegacyDatabases();
    assert.strictEqual(deleted.deleted, true, '[F2-6-16] Deletes legacy DBs once sentinel is verified');
    assert.deepStrictEqual(deleteCalls, ['MindSparksQuizDB'], '[F2-6-17] A verified quiz marker cannot authorize audio cleanup');

    // Settings can offer independent audio cleanup after its migration is verified.
    global.localStorage.setItem('tinhminh_lofi_db_migrated', 'migrated');
    const cleanupBtn = makeMockEl('button', 'btn-cleanup-legacy-db');
    cleanupBtn.hidden = true;
    global.document.getElementById = (id) => (id === 'btn-cleanup-legacy-db' ? cleanupBtn : null);
    global.db = inst;
    const cleanupToasts = [];
    const cleanupHarness = Object.assign(Object.create(null), settingsModule, {
      openConfirmDialog: async () => true,
      showToast(msg, type) { cleanupToasts.push({ msg, type }); }
    });
    assert.strictEqual(await cleanupHarness.syncLegacyDbCleanupUI(), true, '[F2-6-18] syncLegacyDbCleanupUI shows button when sentinel & legacy DB exist');
    assert.strictEqual(cleanupBtn.hidden, false, '[F2-6-19] Cleanup button is unhidden');
    assert.strictEqual(await cleanupHarness.handleCleanupLegacyDb(), true, '[F2-6-20] handleCleanupLegacyDb deletes after confirmation');
    assert.strictEqual(cleanupBtn.hidden, true, '[F2-6-21] Cleanup button hides after deletion');
    assert.strictEqual(cleanupToasts.at(-1)?.type, 'success', '[F2-6-22] Cleanup shows success toast');
    assert.deepStrictEqual(deleteCalls, ['MindSparksQuizDB', 'MindSparksLofiDB'], '[F2-6-23] Audio cleanup uses its own migration marker');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.db = prevDb;
    global.localStorage = prevLS;
    global.indexedDB = prevIdb;
  }
});
