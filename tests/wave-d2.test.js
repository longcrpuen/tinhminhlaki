const fs = require('fs');
const path = require('path');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  loadLegacyGlobals,
  createAssertTracker,
  createTransactionalIdb
} = require('./helpers/test-env');

const { SRS, AIParser } = loadLegacyGlobals();
const { App } = require(path.join(ROOT_DIR, 'js/app.js'));
const {
  normalizeQuestionStem,
  formatDedupPlainText,
  scoreCardForKeep,
  analyzeClusterAnswers,
  findDuplicateClusters
} = require(path.join(ROOT_DIR, 'js/modules/dedup.js'));

const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] wave-d2.test.js: ${tracker.getCount()}`);
});

function makeMockClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    toggle: (c, f) => {
      if (f === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c);
        return true;
      }
      if (f) set.add(c);
      else set.delete(c);
      return Boolean(f);
    },
    contains: (c) => set.has(c)
  };
}

function makeMockEl(id = '') {
  return {
    id,
    value: '',
    textContent: '',
    innerHTML: '',
    min: '',
    max: '',
    hidden: false,
    disabled: false,
    checked: false,
    dataset: {},
    attrs: {},
    children: [],
    style: {
      setProperty() {},
      removeProperty(k) { delete this[k]; }
    },
    classList: makeMockClassList(),
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    closest() { return null; },
    appendChild(c) { this.children.push(c); },
    focus() {}
  };
}

test('[Wave D2-1] Mode 6, Mode 7 & Timed Exam Subject vs Specific Deck(s) filtering, dynamic counts & 0-card guard', async () => {
  const prevDoc = global.document;
  const prevDb = global.db;

  const subjects = [
    { id: 'subj_math', name: 'Toán học', icon: 'math' },
    { id: 'subj_phys', name: 'Vật lý', icon: 'atom' },
    { id: 'subj_empty', name: 'Môn trống', icon: 'book' }
  ];
  const decks = [
    { id: 'deck_m1', name: 'Giải tích 1', subjectId: 'subj_math' },
    { id: 'deck_m2', name: 'Đại số tuyến tính', subjectId: 'subj_math' },
    { id: 'deck_p1', name: 'Cơ học', subjectId: 'subj_phys' }
  ];
  const makeCard = (id, deckId, subjectId) => ({
    id,
    deckId,
    subjectId,
    question: `Câu hỏi ${id}`,
    options: ['A. 1', 'B. 2', 'C. 3', 'D. 4'],
    answerIndex: 0,
    topic: 'Chương 1',
    difficulty: 'medium',
    stats: { reviewsCount: 1, correctCount: 0, incorrectCount: 1 }
  });
  const allCards = [
    ...Array.from({ length: 12 }, (_, i) => makeCard(`m1_${i + 1}`, 'deck_m1', 'subj_math')),
    ...Array.from({ length: 8 }, (_, i) => makeCard(`m2_${i + 1}`, 'deck_m2', 'subj_math')),
    ...Array.from({ length: 5 }, (_, i) => makeCard(`p1_${i + 1}`, 'deck_p1', 'subj_phys'))
  ];

  const ids = [
    'modal-exam-setup', 'exam-subject-dropdown-menu', 'exam-subject-select', 'exam-subject-dropdown-icon',
    'exam-subject-dropdown-label', 'exam-scope-toggle', 'exam-deck-picker-wrap', 'exam-deck-chips',
    'btn-exam-toggle-all-decks', 'exam-available-count', 'exam-all-count-num', 'exam-count-option-all',
    'exam-custom-count-input', 'exam-custom-count-max-hint', 'exam-question-count', 'exam-count-dropdown-label',
    'exam-count-dropdown-menu', 'exam-custom-count-row', 'exam-time-limit', 'exam-timer-enabled', 'btn-exam-start',
    'modal-sprint-setup', 'sprint-subject-dropdown-menu', 'sprint-subject-select', 'sprint-subject-dropdown-icon',
    'sprint-subject-dropdown-label', 'sprint-scope-toggle', 'sprint-deck-picker-wrap', 'sprint-deck-chips',
    'btn-sprint-toggle-all-decks', 'sprint-available-count', 'sprint-all-count-num', 'sprint-count-option-all',
    'sprint-custom-count-input', 'sprint-custom-count-max-hint', 'sprint-card-count', 'sprint-count-dropdown-label',
    'sprint-count-dropdown-menu', 'sprint-custom-count-row', 'sprint-cram-mode-toggle', 'btn-sprint-start',
    'modal-blind-setup', 'blind-subject-dropdown-menu', 'blind-subject-select', 'blind-subject-dropdown-icon',
    'blind-subject-dropdown-label', 'blind-scope-toggle', 'blind-deck-picker-wrap', 'blind-deck-chips',
    'btn-blind-toggle-all-decks', 'blind-available-count', 'blind-all-count-num', 'blind-count-option-all',
    'blind-custom-count-input', 'blind-custom-count-max-hint', 'blind-card-count', 'blind-count-dropdown-label',
    'blind-count-dropdown-menu', 'blind-custom-count-row', 'blind-cram-mode-toggle', 'btn-blind-start',
    'quiz-options-container', 'quiz-explanation-box', 'btn-quiz-fast-next', 'btn-quiz-card-next', 'btn-quiz-next',
    'exam-all-questions-list', 'exam-palette-bar'
  ];
  const els = new Map(ids.map((id) => [id, makeMockEl(id)]));
  els.get('exam-timer-enabled').checked = true;

  const toasts = [];
  const closedModals = [];

  try {
    global.document = {
      activeElement: null,
      body: { classList: makeMockClassList() },
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {}
    };
    global.db = {
      getAllSubjects: async () => subjects,
      getAllDecks: async () => decks,
      getAllCards: async () => allCards,
      getCardsByDeck: async (did) => allCards.filter((c) => c.deckId === did),
      getCardsBySubject: async (sid) => allCards.filter((c) => c.subjectId === sid),
      getSprintCards: async (count, did, sid) => {
        const pool = did
          ? allCards.filter((c) => c.deckId === did)
          : (sid ? allCards.filter((c) => c.subjectId === sid) : allCards);
        return pool.slice(0, count);
      }
    };

    const Harness = Object.assign(Object.create(null), App, {
      _modalFocusStack: [],
      _modalTrapBound: true,
      _navigatedViews: [],
      navigateTo(v) { this._navigatedViews.push(v); },
      initExamSession() {},
      clearPerQuestionTimer() {},
      clearActiveSessionState() {},
      closeAllCyberDropdowns() {},
      initNumberSteppers() {},
      syncNumberStepper() {},
      _closeModal(m) { closedModals.push(m?.id || m); },
      showToast(msg, type) { toasts.push({ msg, type }); }
    });

    // 1. Timed Exam: Subject vs multi-deck chips + 0-card guard
    await Harness.openExamModal();
    assert.strictEqual(els.get('exam-all-count-num').textContent, '25', '[D2-Exam-1] Full library Exam shows 25 available cards');
    Harness.selectExamSubject('subj_math', 'Toán học');
    assert.strictEqual(els.get('exam-all-count-num').textContent, '20', '[D2-Exam-2] Selecting Toán học updates Exam count to 20');
    Harness.setExamScope('decks');
    assert.strictEqual(els.get('exam-deck-picker-wrap').hidden, false, '[D2-Exam-3] Deck picker reveals on specific decks scope');
    assert.strictEqual(els.get('exam-all-count-num').textContent, '0', '[D2-Exam-4] 0 selected decks yields 0 available cards');
    assert.strictEqual(els.get('btn-exam-start').disabled, true, '[D2-Exam-5] Start button disabled when 0 cards selected');
    await Harness.startExamFromModal();
    assert(toasts.some((t) => t.type === 'warning'), '[D2-Exam-6] Starting 0-card Exam shows warning toast and blocks launch');

    Harness.toggleExamDeck('deck_m1');
    assert.strictEqual(els.get('exam-all-count-num').textContent, '12', '[D2-Exam-7] Selecting deck_m1 updates count to 12');
    assert.strictEqual(els.get('btn-exam-start').disabled, false, '[D2-Exam-8] Start button re-enabled when deck_m1 selected');
    Harness.toggleExamDeck('deck_m2');
    assert.strictEqual(els.get('exam-all-count-num').textContent, '20', '[D2-Exam-9] Selecting deck_m1 + deck_m2 aggregates 20 cards');
    Harness.selectExamQuestionCount('custom', 'Tùy chỉnh');
    els.get('exam-custom-count-input').value = '15';
    await Harness.startExamFromModal();
    assert.strictEqual(Harness.activeSession.cards.length, 15, '[D2-Exam-10] Timed Exam multi-deck honors custom count 15');
    assert(Harness.activeSession.cards.every((c) => c.subjectId === 'subj_math'), '[D2-Exam-11] All Exam cards belong to selected subject decks');

    // 2. Mode 7 Sprint: multi-deck selection & 0-card guard
    await Harness.openSprintModal();
    Harness.selectSprintSubject('subj_empty', 'Môn trống');
    assert.strictEqual(els.get('btn-sprint-start').disabled, true, '[D2-Sprint-1] Empty subject disables Sprint start button');
    await Harness.startSprintReview();
    assert(toasts.length >= 2, '[D2-Sprint-2] Empty Sprint pool shows warning toast without closing modal');

    Harness.selectSprintSubject('subj_math', 'Toán học');
    Harness.setSprintScope('decks');
    Harness.toggleSprintDeck('deck_m2');
    assert.strictEqual(els.get('sprint-all-count-num').textContent, '8', '[D2-Sprint-3] Sprint deck_m2 updates count to 8');
    Harness.selectSprintCardCount('custom', 'Tùy chỉnh');
    assert.strictEqual(els.get('sprint-custom-count-input').max, '8', '[D2-Sprint-4] Sprint custom max clamps dynamically to 8');
    els.get('sprint-custom-count-input').value = '6';
    await Harness.startSprintReview();
    assert.strictEqual(Harness.activeSession.cards.length, 6, '[D2-Sprint-5] Sprint deck_m2 launches with 6 cards');
    assert(Harness.activeSession.cards.every((c) => c.deckId === 'deck_m2'), '[D2-Sprint-6] Every Sprint card belongs strictly to deck_m2');

    // 3. Mode 6 Blind: multi-deck selection, custom count, and single-deck direct launch preserved
    await Harness.openBlindModal();
    Harness.selectBlindSubject('subj_math', 'Toán học');
    Harness.setBlindScope('decks');
    assert.strictEqual(els.get('btn-blind-start').disabled, true, '[D2-Blind-1] Blind start disabled when 0 decks selected');
    Harness.toggleBlindDeck('deck_m1');
    assert.strictEqual(els.get('blind-all-count-num').textContent, '12', '[D2-Blind-2] Blind deck_m1 updates count to 12');
    Harness.selectBlindCardCount('custom', 'Tùy chỉnh');
    els.get('blind-custom-count-input').value = '7';
    await Harness.startBlindMode();
    assert.strictEqual(Harness.activeSession.blindMode, true, '[D2-Blind-3] Blind session activates blindMode');
    assert.strictEqual(Harness.activeSession.cards.length, 7, '[D2-Blind-4] Blind multi-deck respects custom count 7');
    assert(Harness.activeSession.cards.every((c) => c.deckId === 'deck_m1'), '[D2-Blind-5] Every Blind card belongs to deck_m1');

    await Harness.openBlindModal('deck_p1');
    assert.strictEqual(Harness.activeSession.cards.length, 5, '[D2-Blind-6] Direct single-deck launch preserved (5 cards of deck_p1)');
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
  }
});

test('[Wave D2-2] Cram Mode wrong-answer in-session re-queueing & strict SM-2 dueDate isolation', async () => {
  const prevDoc = global.document;
  const prevDb = global.db;
  const prevSRS = global.SRS;
  const prevSounds = global.sounds;

  const badgeEl = makeMockEl('study-cram-badge');
  const badgeTextEl = makeMockEl('study-cram-badge-text');
  const counterEl = makeMockEl('study-counter');
  const numericFeedbackEl = makeMockEl('quiz-numeric-feedback');
  const numericInputEl = makeMockEl('quiz-numeric-input');
  const els = new Map([
    ['study-cram-badge', badgeEl],
    ['study-cram-badge-text', badgeTextEl],
    ['study-counter', counterEl],
    ['quiz-numeric-feedback', numericFeedbackEl],
    ['quiz-numeric-input', numericInputEl]
  ]);

  const initialDue = 1900000000000;
  const makeSrsCard = (id, overrides = {}) => ({
    id,
    deckId: 'd1',
    question: `Question ${id}`,
    options: ['A. Đúng', 'B. Sai 1', 'C. Sai 2', 'D. Sai 3'],
    answerIndex: 0,
    srs: { repetition: 2, interval: 7, easeFactor: 2.5, dueDate: initialDue, state: 'review' },
    stats: { reviewsCount: 3, correctCount: 2, incorrectCount: 1, lastReviewed: 1000 },
    ...overrides
  });

  const c1 = makeSrsCard('c1');
  const c2 = makeSrsCard('c2');
  const c3 = makeSrsCard('c3', { type: 'numeric', correct_answer: '42', options: [] });
  const c4 = makeSrsCard('c4');

  const savedCards = [];
  const loggedReviews = [];

  try {
    global.SRS = SRS;
    global.sounds = { playCorrect() {}, playIncorrect() {}, playFlip() {}, playFanfare() {} };
    global.document = {
      body: { classList: makeMockClassList() },
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => []
    };
    global.db = {
      getCardsByDeck: async () => [c1, c2, c3, c4],
      saveCard: async (card) => { savedCards.push(card.id); },
      logReview: async (entry) => { loggedReviews.push(entry); },
      setMeta: async () => {}
    };

    const Harness = Object.assign(Object.create(null), App, {
      _shuffleArray(arr) { return arr; },
      navigateTo() {},
      clearPerQuestionTimer() {},
      saveActiveSessionState() {},
      showToast() {}
    });

    await Harness.startSession('d1', 'free', { cramMode: true });
    assert.strictEqual(Harness.activeSession.cramMode, true, '[D2-Cram-1] Session enters cramMode: true');
    Harness._syncCramBadgeUI(Harness.activeSession);
    assert.strictEqual(badgeEl.hidden, false, '[D2-Cram-2] Active Cram Mode badge is visible');

    // Answer c1 WRONG (selectedIdx = 1, correctIdx = 0)
    await Harness.handleQuizAnswer(1, 0, c1, [
      { isCorrect: true },
      { isCorrect: false },
      { isCorrect: false },
      { isCorrect: false }
    ]);
    assert.strictEqual(Harness.activeSession.cards.length, 5, '[D2-Cram-3] Wrong quiz answer re-queues c1 into the active session');
    assert.strictEqual(Harness.activeSession.cards[3].id, 'c1', '[D2-Cram-4] Re-queued card placed 3 positions ahead in queue');
    assert.strictEqual(c1.srs.dueDate, initialDue, '[D2-Cram-5] Strict SM-2 isolation: dueDate unchanged after wrong Cram answer');
    assert.strictEqual(c1.srs.interval, 7, '[D2-Cram-6] Strict SM-2 isolation: interval unchanged');
    assert.strictEqual(c1.srs.easeFactor, 2.5, '[D2-Cram-7] Strict SM-2 isolation: easeFactor unchanged');
    assert.strictEqual(c1.srs.state, 'review', '[D2-Cram-8] Strict SM-2 isolation: state unchanged');
    assert.strictEqual(savedCards.length, 1, '[D2-Cram-9] db.saveCard persists card.stats during Cram Mode');
    assert.strictEqual(c1.stats.incorrectCount, 2, '[D2-Cram-9b] Cram Mode increments card.stats.incorrectCount');

    // Move to c2 and answer RIGHT
    Harness.activeSession.currentIndex = 1;
    await Harness.handleQuizAnswer(0, 0, c2, [
      { isCorrect: true },
      { isCorrect: false }
    ]);
    assert(Harness.activeSession.cramMasteredIds.includes('c2'), '[D2-Cram-10] Correct answer marks c2 mastered in-session');
    assert.strictEqual(c2.srs.dueDate, initialDue, '[D2-Cram-11] Correct Cram answer still does NOT push SM-2 dueDate forward');

    // Numeric card c3 answered WRONG -> re-queued & SM-2 isolated
    Harness.activeSession.currentIndex = 2;
    numericInputEl.value = '99';
    await Harness.submitNumericAnswer();
    assert.strictEqual(c3.srs.dueDate, initialDue, '[D2-Cram-12] Numeric Cram answer preserves SM-2 dueDate');
    assert(Harness.activeSession.cards.slice(3).some((c) => c.id === 'c3'), '[D2-Cram-13] Wrong numeric Cram answer re-queues c3');

    // Anti-infinite loop check on repeated wrongs of c1
    for (let retry = 0; retry < 8; retry++) {
      const idx = Harness.activeSession.cards.findIndex((c, i) => i >= 3 && c.id === 'c1');
      if (idx === -1) break;
      Harness.activeSession.currentIndex = idx;
      delete Harness.activeSession.userAnswers[idx];
      await Harness.handleQuizAnswer(1, 0, c1, [{ isCorrect: true }, { isCorrect: false }]);
    }
    assert((Harness.activeSession.cramRetryCounts.c1 || 0) <= 5, '[D2-Cram-14] Anti-infinite-loop cap stops re-queueing at maxCramRetries (5)');
    assert.strictEqual(c1.srs.dueDate, initialDue, '[D2-Cram-15] Zero SM-2 dueDate mutations across entire Cram session');
    assert(loggedReviews.every((r) => r.cramMode === true && r.mode === 'cram'), '[D2-Cram-16] Review logs record cramMode: true without touching SM-2');
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
    global.SRS = prevSRS;
    global.sounds = prevSounds;
  }
});

test('[Wave D2-3] Cross-Deck Quick Filter Preset (Sai + Bookmark + Đang học) aggregation & direct launch', async () => {
  const prevDoc = global.document;
  const prevDb = global.db;

  const subjects = [
    { id: 's1', name: 'Giải tích', icon: 'math' },
    { id: 's2', name: 'Hóa học', icon: 'flask' }
  ];
  const decks = [
    { id: 'd1', name: 'Chương 1', subjectId: 's1' },
    { id: 'd2', name: 'Chương 2', subjectId: 's1' },
    { id: 'd3', name: 'Hóa đại cương', subjectId: 's2' }
  ];
  const cards = [
    { id: 'c_wrong', deckId: 'd1', subjectId: 's1', question: 'Q wrong', options: ['A', 'B'], answerIndex: 0, stats: { incorrectCount: 2, reviewsCount: 3 }, srs: { state: 'review', repetition: 1 } },
    { id: 'c_clean1', deckId: 'd1', subjectId: 's1', question: 'Q clean 1', options: ['A', 'B'], answerIndex: 0, stats: { incorrectCount: 0, reviewsCount: 4 }, srs: { state: 'mastered', repetition: 5 } },
    { id: 'c_bm', deckId: 'd2', subjectId: 's1', question: 'Q bookmarked', options: ['A', 'B'], answerIndex: 0, bookmarked: true, stats: { incorrectCount: 0 }, srs: { state: 'new' } },
    { id: 'c_learn', deckId: 'd2', subjectId: 's1', question: 'Q learning', options: ['A', 'B'], answerIndex: 0, stats: { incorrectCount: 0 }, srs: { state: 'learning', repetition: 0 } },
    { id: 'c_clean2', deckId: 'd2', subjectId: 's1', question: 'Q clean 2', options: ['A', 'B'], answerIndex: 0, stats: { incorrectCount: 0 }, srs: { state: 'new' } },
    { id: 'c_other_subj', deckId: 'd3', subjectId: 's2', question: 'Q other subject', options: ['A', 'B'], answerIndex: 0, bookmarked: true, stats: { incorrectCount: 3 }, srs: { state: 'learning' } }
  ];

  const presetCards = App.filterCrossDeckCramPresetCards(cards, decks, 's1');
  assert.deepStrictEqual(
    presetCards.map((c) => c.id).sort(),
    ['c_bm', 'c_learn', 'c_wrong'],
    '[D2-Preset-1] filterCrossDeckCramPresetCards aggregates Sai + Bookmark + Đang học across d1 & d2 for subject s1 only'
  );

  const cpCountEl = makeMockEl('bank-count-cram-preset');
  const cpBtnEl = makeMockEl('bank-filter-cram-preset');
  const listEl = makeMockEl('bank-cards-list');
  const els = new Map([
    ['bank-count-cram-preset', cpCountEl],
    ['bank-filter-cram-preset', cpBtnEl],
    ['bank-cards-list', listEl]
  ]);

  try {
    global.document = {
      documentElement: { getAttribute: () => 'violet-rose' },
      body: { classList: makeMockClassList() },
      createDocumentFragment: () => ({ children: [], appendChild(c) { this.children.push(c); } }),
      createElement: () => makeMockEl('div'),
      getElementById: (id) => els.get(id) || null,
      querySelectorAll: () => []
    };
    global.db = {
      revision: 1,
      getAllSubjects: async () => subjects,
      getDecksBySubject: async (sid) => decks.filter((d) => d.subjectId === sid),
      getCardsBySubject: async (sid) => cards.filter((c) => c.subjectId === sid),
      getAllDecks: async () => decks,
      getAllCards: async () => cards
    };

    const Harness = Object.assign(Object.create(null), App, {
      currentBankSubjectId: 's1',
      bankFilters: { ...App.bankFilters, deckId: 'd1', cramPreset: false },
      _renderSeq: { dashboard: 0, decks: 0, bank: 0, stats: 0 },
      _navigatedViews: [],
      navigateTo(v) { this._navigatedViews.push(v); },
      _generateBankCardHtml: (c) => `<div id="bank-item-${c.id}"></div>`,
      hydrateMediaImages() {},
      _shuffleArray(arr) { return arr; },
      showToast() {}
    });

    await Harness.toggleBankFilter('cram-preset');
    assert.strictEqual(Harness.bankFilters.cramPreset, true, '[D2-Preset-2] toggleBankFilter activates cramPreset');
    assert.strictEqual(Harness.bankFilters.deckId, '', '[D2-Preset-3] Activating cross-deck preset clears single-deck filter');
    assert.strictEqual(cpCountEl.textContent, 3, '[D2-Preset-4] Preset counter displays 3 across all decks in s1');
    assert.deepStrictEqual(
      Harness.currentFilteredBankCards.map((c) => c.id).sort(),
      ['c_bm', 'c_learn', 'c_wrong'],
      '[D2-Preset-5] Question Bank filters to exact 3 cross-deck preset cards'
    );

    Harness.startSessionFromBank({ cramMode: true });
    assert.strictEqual(Harness.activeSession.cramMode, true, '[D2-Preset-6] startSessionFromBank({ cramMode: true }) launches active Cram session');
    assert.strictEqual(Harness.activeSession.cards.length, 3, '[D2-Preset-7] Cram session contains all 3 cross-deck preset cards');
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
  }
});

test('[Wave D2-4] Cross-Deck Duplicate Scanner normalization, clustering, confirm deletion & Wave C3 media Blob integrity', async () => {
  // 1. Stem normalization preserves KaTeX math distinctions while stripping numbering & cosmetic punctuation
  const s1 = normalizeQuestionStem('Câu 12: Tính đạo hàm của $f(x) = x^2 + 1$?');
  const s2 = normalizeQuestionStem('12. Tính đạo hàm của $f(x)=x^2+1$');
  const s3 = normalizeQuestionStem('Câu 12: Tính đạo hàm của $f(x) = x^2 - 1$?');
  assert.strictEqual(s1, s2, '[D2-Dedup-1] Numbering, spacing around math operators, and punctuation normalize identically');
  assert.notStrictEqual(s1, s3, '[D2-Dedup-2] Distinct KaTeX math signs (+ vs -) never collapse together');

  // 2. Real transactional IDB test for shared vs orphaned Wave C3 media Blobs
  const { inst: db } = createTransactionalIdb({ includeMedia: true });
  await db.init();

  await db.saveSubject({ id: 'subj_math', name: 'Toán học', icon: 'math' });
  await db.saveSubject({ id: 'subj_phys', name: 'Vật lý', icon: 'atom' });
  await db.saveDeck({ id: 'd_keep', name: 'Bộ giữ lại', subjectId: 'subj_math' });
  await db.saveDeck({ id: 'd_dup', name: 'Bộ trùng', subjectId: 'subj_math' });
  await db.saveDeck({ id: 'd_other', name: 'Bộ Vật lý', subjectId: 'subj_phys' });

  await db.putMediaBlob({ size: 12, type: 'image/webp' }, 'med_shared');
  await db.putMediaBlob({ size: 15, type: 'image/webp' }, 'med_orphan');

  // Kept card has higher progress + bookmark + shared media
  await db.saveCard({
    id: 'card_keep',
    deckId: 'd_keep',
    subjectId: 'subj_math',
    question: 'Câu 1: Giá trị cực đại của $f(x) = -x^2 + 4$ là bao nhiêu?',
    options: ['A. 4', 'B. 2', 'C. 0', 'D. -4'],
    answerIndex: 0,
    image: 'media:med_shared',
    bookmarked: true,
    srs: { repetition: 3, interval: 10, easeFactor: 2.5, state: 'review' },
    stats: { reviewsCount: 5, correctCount: 5, incorrectCount: 0 }
  });

  // Duplicate in another deck shares med_shared AND owns med_orphan exclusively
  await db.saveCard({
    id: 'card_dup_1',
    deckId: 'd_dup',
    subjectId: 'subj_math',
    question: '1. Giá trị cực đại của $f(x)=-x^2+4$ là bao nhiêu',
    options: ['A. 4', 'B. 2', 'C. 0', 'D. -4'],
    answerIndex: 0,
    images: ['media:med_shared', 'media:med_orphan'],
    srs: { repetition: 0, interval: 0, easeFactor: 2.5, state: 'new' },
    stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0 }
  });

  // Non-duplicate in another subject
  await db.saveCard({
    id: 'card_phys_unique',
    deckId: 'd_other',
    subjectId: 'subj_phys',
    question: 'Định luật Newton thứ hai phát biểu như thế nào?',
    options: ['A. F=ma', 'B. F=mv', 'C. E=mc^2', 'D. p=mv'],
    answerIndex: 0
  });

  const allCards = await db.getAllCards();
  const allDecks = await db.getAllDecks();
  const allSubjects = await db.getAllSubjects();

  const clusters = findDuplicateClusters(allCards, allDecks, allSubjects, { scope: 'library' });
  assert.strictEqual(clusters.length, 1, '[D2-Dedup-3] findDuplicateClusters groups cross-deck duplicate into 1 cluster');
  assert.strictEqual(clusters[0].isCrossDeck, true, '[D2-Dedup-4] Cluster flagged as isCrossDeck: true');
  assert.strictEqual(clusters[0].recommendedKeepId, 'card_keep', '[D2-Dedup-5] Higher-progress/bookmarked card auto-recommended to keep');
  assert(scoreCardForKeep(allCards.find(c => c.id === 'card_keep')).score > scoreCardForKeep(allCards.find(c => c.id === 'card_dup_1')).score,
    '[D2-Dedup-6] scoreCardForKeep ranks progressed + bookmarked card strictly higher');

  // Execute safe delete via App.executeDedupDelete()
  const prevDoc = global.document;
  const prevDb = global.db;
  const confirmCalls = [];
  const toasts = [];
  const delBtn = makeMockEl('btn-dedup-delete-selected');
  const summaryEl = makeMockEl('dedup-summary-bar');
  const listEl = makeMockEl('dedup-clusters-list');
  const els = new Map([
    ['btn-dedup-delete-selected', delBtn],
    ['dedup-summary-bar', summaryEl],
    ['dedup-clusters-list', listEl]
  ]);

  try {
    global.db = db;
    global.document = {
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => []
    };

    const Harness = Object.assign(Object.create(null), App, {
      _dedupScope: 'library',
      _dedupSubjectId: 'all',
      _dedupModalCache: { subjects: allSubjects, decks: allDecks, allCards },
      _dedupClusters: clusters,
      _dedupSelectedDeleteIds: new Set(['card_dup_1']),
      currentView: 'bank',
      markDbDirty() {},
      async updateGlobalStats() {},
      async renderQuestionBank() {},
      async openConfirmDialog(cfg) { confirmCalls.push(cfg); return true; },
      showToast(msg, type) { toasts.push({ msg, type }); }
    });

    const result = await Harness.executeDedupDelete();
    assert.strictEqual(confirmCalls.length, 1, '[D2-Dedup-7] Cleanup routes through openConfirmDialog (zero window.confirm)');
    assert.strictEqual(result.deletedCount, 1, '[D2-Dedup-8] Deleted 1 duplicate card');
    assert.deepStrictEqual(result.deletedMediaIds, ['med_orphan'], '[D2-Dedup-9] Only orphaned med_orphan returned as deleted');

    const remainingCards = await db.getAllCards();
    assert.strictEqual(remainingCards.length, 2, '[D2-Dedup-10] Kept card and unrelated card remain intact in DB');
    assert(remainingCards.some((c) => c.id === 'card_keep'), '[D2-Dedup-11] card_keep preserved');

    const sharedBlob = await db.getMediaBlob('med_shared');
    const orphanBlob = await db.getMediaBlob('med_orphan');
    assert(Boolean(sharedBlob), '[D2-Dedup-12] Wave C3 shared media Blob med_shared remains intact for kept card');
    assert.strictEqual(orphanBlob, null, '[D2-Dedup-13] Wave C3 orphaned media Blob med_orphan is garbage-collected');
    assert(toasts.some((t) => t.type === 'success' && t.msg.includes('1')), '[D2-Dedup-14] Summary toast shown after cleanup');
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
  }
});

test('[Wave D2-5] js/parser.js AI prompt math derivation & distractor error diagnosis upgrade', () => {
  const fixedPrompt = AIParser.generateAIPromptTemplate({ topic: 'Giải tích 1', count: 15, difficulty: 'hard' });
  const autoPrompt = AIParser.generateAIPromptTemplate({ topic: 'Quy hoạch tuyến tính', count: 'auto', difficulty: 'medium' });
  const rewritePrompt = AIParser.generateFlaggedRewritePrompt([
    {
      id: 'q_math',
      topic: 'Chương 1',
      difficulty: 'hard',
      question: 'Tính $\\int_0^1 2x\\,dx$',
      rawOptions: [
        { id: 'a', text: '$1$' },
        { id: 'b', text: '$2$' },
        { id: 'c', text: '$0$' },
        { id: 'd', text: '$-1$' }
      ],
      answerIndex: 0,
      explanation: 'Nguyên hàm là $x^2$.'
    }
  ]);

  [fixedPrompt, autoPrompt].forEach((prompt, idx) => {
    const label = idx === 0 ? 'fixedPrompt' : 'autoPrompt';
    assert(
      prompt.includes('toán học, định lượng và tính toán') &&
      prompt.includes('từng bước biến đổi') &&
      prompt.includes('chẩn đoán nhanh nguyên nhân sai của từng phương án nhiễu') &&
      prompt.includes('sai dấu') &&
      prompt.includes('nhầm công thức') &&
      prompt.includes('thiếu hệ số') &&
      prompt.includes('sai điều kiện biên'),
      `[D2-Parser-1:${label}] generateAIPromptTemplate requires step-by-step math derivation and distractor error diagnosis`
    );
    assert(
      prompt.includes('câu hỏi lý thuyết/khái niệm đơn giản') && prompt.includes('1–2 câu'),
      `[D2-Parser-2:${label}] generateAIPromptTemplate keeps simple conceptual explanations concise`
    );
    const jsonMatch = prompt.match(/```json\s*\r?\n([\s\S]*?)\r?\n```/);
    assert(Boolean(jsonMatch && jsonMatch[1]), `[D2-Parser-3:${label}] Embedded JSON schema sample intact`);
    const parsed = AIParser.parse(jsonMatch[1]);
    assert.strictEqual(parsed.errors.length, 0, `[D2-Parser-4:${label}] Embedded JSON schema parses with 0 errors`);
  });

  assert(
    rewritePrompt.includes('toán học/định lượng/tính toán') &&
    rewritePrompt.includes('chẩn đoán lỗi sai từng phương án nhiễu') &&
    rewritePrompt.includes('sai dấu'),
    '[D2-Parser-5] generateFlaggedRewritePrompt also enforces math derivation & distractor diagnosis'
  );
});

test('[Wave D2-6] Duplicate Scanner answer-equivalence analysis, richness scoring, non-auto-select & side-by-side comparison UI', () => {
  // 1. scoreCardForKeep prefers cards with explanation and/or images
  const baseCard = {
    id: 'c_plain',
    deckId: 'd1',
    question: 'Tính đạo hàm của $f_1(x) = x^3 + 2x$ trên $\\mathbb{R}$',
    options: ['A. $3x^2 + 2$', 'B. $3x^2 - 2$', 'C. $x^2 + 2$', 'D. $3x$'],
    answerIndex: 0
  };
  const withExplanation = {
    ...baseCard,
    id: 'c_exp',
    explanation: 'Áp dụng công thức $(x^n)\' = n x^{n-1}$ ta được $f_1\'(x) = 3x^2 + 2$.'
  };
  const withImage = {
    ...baseCard,
    id: 'c_img',
    image: 'media:med_graph_1'
  };
  const withBoth = {
    ...baseCard,
    id: 'c_both',
    image: 'media:med_graph_1',
    explanation: 'Có hình minh họa và giải thích chi tiết.'
  };

  const sPlain = scoreCardForKeep(baseCard);
  const sExp = scoreCardForKeep(withExplanation);
  const sImg = scoreCardForKeep(withImage);
  const sBoth = scoreCardForKeep(withBoth);

  assert.strictEqual(sPlain.hasExplanation, false, '[D2-Polish-1] Plain card reports hasExplanation: false');
  assert.strictEqual(sPlain.hasImages, false, '[D2-Polish-2] Plain card reports hasImages: false');
  assert.strictEqual(sExp.hasExplanation, true, '[D2-Polish-3] Card with explanation reports hasExplanation: true');
  assert.strictEqual(sImg.hasImages, true, '[D2-Polish-4] Card with image reports hasImages: true');
  assert(sExp.score > sPlain.score, '[D2-Polish-5] scoreCardForKeep prefers card with explanation over plain copy');
  assert(sImg.score > sPlain.score, '[D2-Polish-6] scoreCardForKeep prefers card with image over plain copy');
  assert(sBoth.score > sImg.score && sBoth.score > sExp.score, '[D2-Polish-7] scoreCardForKeep ranks card with both image + explanation highest');

  // 2. analyzeClusterAnswers distinguishes matching answers vs differing choices/correct answers
  const sameChoicesVariant = {
    id: 'c_same_2',
    deckId: 'd2',
    question: 'Câu 2: Tính đạo hàm của $f_1(x)=x^3+2x$ trên $\\mathbb{R}$.',
    rawOptions: [
      { id: 'a', text: '$3x^2-2$' },
      { id: 'b', text: '$3x^2+2$' },
      { id: 'c', text: '$x^2+2$' },
      { id: 'd', text: '$3x$' }
    ],
    correct_option_id: 'b'
  };
  const diffChoiceCard = {
    id: 'c_diff_choice',
    deckId: 'd2',
    question: 'Tính giới hạn $\\lim_{x \\to 0} \\frac{\\sin x}{x}$',
    options: ['A. 1', 'B. 0', 'C. -1', 'D. 2'],
    answerIndex: 0
  };
  const diffChoiceCard2 = {
    id: 'c_diff_choice_2',
    deckId: 'd1',
    question: 'Câu 5. Tính giới hạn $\\lim_{x\\to 0} \\frac{\\sin x}{x}$?',
    options: ['A. 1', 'B. 0', 'C. 4', 'D. 2'],
    answerIndex: 0
  };
  const diffAnswerKey1 = {
    id: 'c_diff_key_1',
    deckId: 'd1',
    question: 'Giá trị của biểu thức $A = (-2)^3$ bằng bao nhiêu?',
    options: ['A. -8', 'B. 8', 'C. -6', 'D. 6'],
    answerIndex: 0
  };
  const diffAnswerKey2 = {
    id: 'c_diff_key_2',
    deckId: 'd2',
    question: 'Giá trị của biểu thức $A=(-2)^3$ bằng bao nhiêu',
    options: ['A. -8', 'B. 8', 'C. -6', 'D. 6'],
    answerIndex: 1
  };

  assert.strictEqual(analyzeClusterAnswers([withBoth, sameChoicesVariant]).answersMatch, true,
    '[D2-Polish-8] Equivalent options (normalized math spacing & shuffled order) + same correct text -> answersMatch: true');
  assert.strictEqual(analyzeClusterAnswers([diffChoiceCard, diffChoiceCard2]).answersMatch, false,
    '[D2-Polish-9] Same stem & correct answer but differing distractor (-1 vs 4) -> answersMatch: false');
  assert.strictEqual(analyzeClusterAnswers([diffAnswerKey1, diffAnswerKey2]).answersMatch, false,
    '[D2-Polish-10] Same stem & options (-8 vs 8) but differing correct answer -> answersMatch: false');
  assert.strictEqual(
    analyzeClusterAnswers([
      { id: 'n1', type: 'numeric', correct_answer: '-4.5' },
      { id: 'n2', type: 'numeric', correct_answer: '4.5' }
    ]).answersMatch,
    false,
    '[D2-Polish-11] Numeric cards with -4.5 vs 4.5 stay distinct (answersMatch: false)'
  );

  // 3. O(N) findDuplicateClusters: exact-first sorting (exact before diff_answers even if diff has more copies) + pre-indexed plain-text preview
  const decks = [
    { id: 'd1', name: 'Đề 1', subjectId: 's_math' },
    { id: 'd2', name: 'Đề 2', subjectId: 's_math' },
    { id: 'd3', name: 'Đề Cuối Kỳ', subjectId: 's_math' }
  ];
  const subjects = [{ id: 's_math', name: 'Giải tích', icon: 'math' }];

  // Exact cluster A (2 copies)
  const exactSmall1 = {
    id: 'c_exact_small_1',
    deckId: 'd1',
    question: 'Tính tích phân $\\int_0^1 x^2\\,dx$ trên đoạn $[0,1]$',
    options: ['A. $\\frac{1}{3}$', 'B. $\\frac{1}{2}$', 'C. $1$', 'D. $0$'],
    answerIndex: 0
  };
  const exactSmall2 = {
    id: 'c_exact_small_2',
    deckId: 'd2',
    question: 'Câu 9. Tính tích phân $\\int_0^1 x^2\\,dx$ trên đoạn $[0,1]$.',
    options: ['A. $\\frac{1}{3}$', 'B. $\\frac{1}{2}$', 'C. $1$', 'D. $0$'],
    answerIndex: 0
  };
  // Diff cluster with 3 copies (more copies than exactSmall, yet must sort AFTER all exact clusters!)
  const diffChoiceCard3 = {
    id: 'c_diff_choice_3',
    deckId: 'd3',
    question: 'Câu 6: Tính giới hạn $\\lim_{x\\to 0} \\frac{\\sin x}{x}$',
    options: ['A. 1', 'B. 0', 'C. 9', 'D. 2'],
    answerIndex: 0
  };

  const originalQuestionBeforeScan = withBoth.question;
  const allCards = [
    diffChoiceCard, diffChoiceCard2, diffChoiceCard3,
    exactSmall1, exactSmall2,
    baseCard, withBoth, sameChoicesVariant
  ];

  const clusters = findDuplicateClusters(allCards, decks, subjects, { scope: 'library' });
  assert.strictEqual(clusters.length, 3, '[D2-Polish-12] Produces 3 clusters (2 exact, 1 diff_options)');
  assert.strictEqual(clusters[0].clusterType, 'exact', '[D2-Polish-13a] Exact cluster with highest copy count (3) sorts #1');
  assert.strictEqual(clusters[0].cards.length, 3, '[D2-Polish-13b] Exact cluster #1 has 3 copies');
  assert.strictEqual(clusters[1].clusterType, 'exact', '[D2-Polish-13c] Smaller exact cluster (2 copies) still sorts ahead of 3-copy diff_options cluster');
  assert.strictEqual(clusters[2].clusterType, 'diff_options', '[D2-Polish-13d] diff_options cluster sorts after all exact clusters');

  const sameCluster = clusters[0];
  const exactSmallCluster = clusters[1];
  const diffCluster = clusters[2];
  assert(sameCluster.answersMatch === true, '[D2-Polish-13] Matching cluster flagged answersMatch: true');
  assert.strictEqual(sameCluster.recommendedKeepId, 'c_both', '[D2-Polish-14] Richer card (image + explanation) recommended to keep');
  assert(diffCluster.answersMatch === false, '[D2-Polish-15] Differing-choice cluster flagged answersMatch: false');

  // Verify formatDedupPlainText strips raw LaTeX delimiters/commands cleanly & never mutates card data
  assert.strictEqual(withBoth.question, originalQuestionBeforeScan, '[D2-Polish-15a] findDuplicateClusters never mutates card.question');
  assert(
    !sameCluster.previewText.includes('$') && !sameCluster.previewText.includes('\\mathbb') && sameCluster.previewText.includes('R'),
    '[D2-Polish-15b] Precomputed left-pane previewText strips $ and \\mathbb cleanly'
  );
  assert(
    !diffCluster.previewText.includes('$') && !diffCluster.previewText.includes('\\frac') && diffCluster.previewText.includes('sin x'),
    '[D2-Polish-15c] Precomputed left-pane previewText strips \\frac cleanly'
  );
  assert.strictEqual(
    formatDedupPlainText('Tính $\\frac{a}{b}$ trên $\\mathbb{R}$').includes('$'),
    false,
    '[D2-Polish-15d] formatDedupPlainText outputs clean plain text without $ delimiters'
  );

  const prevDoc = global.document;
  const summaryEl = makeMockEl('dedup-summary-bar');
  const listEl = makeMockEl('dedup-clusters-list');
  const detailEl = makeMockEl('dedup-detail-pane');
  detailEl.scrollTop = 0;
  const delBtn = makeMockEl('btn-dedup-delete-selected');
  const prevBtn = makeMockEl('btn-dedup-prev-cluster');
  const nextBtn = makeMockEl('btn-dedup-next-cluster');
  const navCounter = makeMockEl('dedup-nav-counter');
  const tabAllCount = makeMockEl('dedup-tab-count-all');
  const tabExactCount = makeMockEl('dedup-tab-count-exact');
  const tabDiffCount = makeMockEl('dedup-tab-count-diff');
  const tabDiffOptionsCount = makeMockEl('dedup-tab-count-diff-options');
  const tabsWrap = makeMockEl('dedup-filter-tabs');

  // Mock incremental DOM nodes for checkbox toggle verification (without full re-render)
  const mockStatusLabel = makeMockEl('status-lbl');
  mockStatusLabel.textContent = 'Đánh dấu xóa';
  const mockCompareCard = makeMockEl('card-c_plain');
  mockCompareCard.classList.add('is-selected-delete');
  mockCompareCard.querySelector = (sel) => (sel === '.dedup-compare-action-label' ? mockStatusLabel : null);
  const mockCheckbox = makeMockEl('cb-c_plain');
  mockCheckbox.checked = true;
  mockCheckbox.dataset = { cardId: 'c_plain' };
  mockCheckbox.closest = (sel) => (sel.includes('.dedup-compare-card') ? mockCompareCard : null);
  const mockLeftBadge = makeMockEl('badge-same-cluster');
  mockLeftBadge.textContent = 'Xóa 2/3';
  mockLeftBadge.classList.add('has-selected-delete');

  detailEl.querySelectorAll = (sel) => (sel.includes('c_plain') || sel === '.dedup-card-checkbox[data-card-id]' ? [mockCheckbox] : []);
  detailEl.querySelector = (sel) => (sel.includes('c_plain') ? mockCheckbox : null);
  listEl.querySelector = (sel) => (sel.includes(sameCluster.id) ? mockLeftBadge : null);

  const els = new Map([
    ['dedup-summary-bar', summaryEl],
    ['dedup-clusters-list', listEl],
    ['dedup-detail-pane', detailEl],
    ['btn-dedup-delete-selected', delBtn],
    ['btn-dedup-prev-cluster', prevBtn],
    ['btn-dedup-next-cluster', nextBtn],
    ['dedup-nav-counter', navCounter],
    ['dedup-tab-count-all', tabAllCount],
    ['dedup-tab-count-exact', tabExactCount],
    ['dedup-tab-count-diff', tabDiffCount],
    ['dedup-tab-count-diff-options', tabDiffOptionsCount],
    ['dedup-filter-tabs', tabsWrap]
  ]);
  const hydratedRoots = [];
  const renderedImgRefs = [];
  let richTextCalls = 0;

  try {
    global.document = {
      getElementById: (id) => els.get(id) || null,
      querySelector: (sel) => (sel.includes(sameCluster.id) ? mockLeftBadge : null),
      querySelectorAll: () => []
    };

    const Harness = Object.assign(Object.create(null), App, {
      _dedupScope: 'library',
      _dedupSubjectId: 'all',
      _dedupFilter: 'all',
      _dedupSearchQuery: '',
      _dedupActiveClusterId: null,
      _dedupModalCache: { subjects, decks, allCards },
      formatRichText(text) {
        richTextCalls++;
        return `<span class="katex-mock">${String(text || '').replace(/\$/g, '')}</span>`;
      },
      renderCardImageHtml(src, alt) {
        renderedImgRefs.push(src);
        return `<div class="card-media-wrap"><img data-media-ref="${src}" alt="${alt}"></div>`;
      },
      hydrateMediaImages(root) {
        hydratedRoots.push(root);
        return Promise.resolve(renderedImgRefs.length);
      }
    });

    Harness.runDuplicateScan();

    // Non-auto-selection of differing-answer duplicates
    assert(Harness._dedupSelectedDeleteIds.has('c_plain') && Harness._dedupSelectedDeleteIds.has('c_same_2'),
      '[D2-Polish-16] Matching-answer duplicates are auto-selected for deletion (keeping c_both)');
    assert(!Harness._dedupSelectedDeleteIds.has('c_both'),
      '[D2-Polish-17] Recommended richer keep card c_both is NOT selected for deletion');
    assert(!Harness._dedupSelectedDeleteIds.has('c_diff_choice') && !Harness._dedupSelectedDeleteIds.has('c_diff_choice_2'),
      '[D2-Polish-18] Differing-answer cluster cards are NOT auto-checked for deletion by default');

    // Tab counters & nav state
    assert.strictEqual(tabAllCount.textContent, '3', '[D2-Polish-19a] Tab Tất cả count is 3');
    assert.strictEqual(tabExactCount.textContent, '2', '[D2-Polish-19b] Tab Trùng hoàn toàn count is 2');
    assert.strictEqual(tabDiffCount.textContent, '0', '[D2-Polish-19c] Tab Khác đáp án count is 0');
    assert.strictEqual(tabDiffOptionsCount.textContent, '1', '[D2-Polish-19c2] Tab Khác bộ đáp án count is 1');
    assert.strictEqual(navCounter.textContent, '1 / 3', '[D2-Polish-19d] Footer nav counter displays 1 / 3');
    assert.strictEqual(prevBtn.disabled, true, '[D2-Polish-19e] Prev button disabled on first cluster');
    assert.strictEqual(nextBtn.disabled, false, '[D2-Polish-19f] Next button enabled when more clusters exist');

    // Left master pane has ZERO KaTeX and displays clean plain-text cluster items
    assert(!listEl.innerHTML.includes('katex-mock') && !listEl.innerHTML.includes('$') && !listEl.innerHTML.includes('\\frac'),
      '[D2-Polish-20] Left master pane renders ZERO KaTeX and zero raw LaTeX syntax');
    assert(listEl.innerHTML.includes('Trùng hoàn toàn') && listEl.innerHTML.includes('Khác bộ đáp án') && listEl.innerHTML.includes('Liên bộ thẻ'),
      '[D2-Polish-21] Left master pane displays Trùng hoàn toàn, Khác bộ đáp án, and Liên bộ thẻ tags');

    // Right detail pane renders ONLY the 1 currently selected cluster (sameCluster) with KaTeX & hydrated images
    assert(detailEl.innerHTML.includes('dedup-compare-grid') && detailEl.innerHTML.includes('katex-mock'),
      '[D2-Polish-22a] Right detail pane renders side-by-side dedup-compare-grid with KaTeX');
    assert(detailEl.innerHTML.includes('c_both') && !detailEl.innerHTML.includes('c_diff_choice') && !detailEl.innerHTML.includes('c_exact_small_1'),
      '[D2-Polish-22b] Right detail pane renders ONLY the single active cluster, never all clusters at once');
    assert(detailEl.innerHTML.includes('Có giải thích') && detailEl.innerHTML.includes('Có ảnh'),
      '[D2-Polish-22c] Right detail pane displays Có giải thích and Có ảnh in inline metadata');
    assert(
      detailEl.innerHTML.includes('dedup-card-meta-line') &&
      detailEl.innerHTML.includes('dedup-keep-badge') &&
      !detailEl.innerHTML.includes('bank-deck-badge') &&
      !detailEl.innerHTML.includes('subject-badge') &&
      !detailEl.innerHTML.includes('difficulty-badge') &&
      !detailEl.innerHTML.includes('dedup-answer-badge') &&
      !listEl.innerHTML.includes('dedup-answer-badge') &&
      listEl.innerHTML.includes('dedup-status-dot'),
      '[D2-Polish-22f] Neutral-first restraint: inline middot metadata + 6px status dot + single quiet keep tag, zero rainbow pill soup'
    );
    const styleCss = fs.readFileSync(path.join(ROOT_DIR, 'css/style.css'), 'utf8');
    const optContentRule = styleCss.match(/\.dedup-compare-option-content\s*\{[^}]*\}/);
    const delCardRule = styleCss.match(/\.dedup-compare-card\.is-selected-delete\s*\{[^}]*\}/);
    const correctOptRule = styleCss.match(/\.dedup-compare-option\.is-correct\s*\{[^}]*\}/);
    assert(
      optContentRule && optContentRule[0].includes('overflow-x: auto') && optContentRule[0].includes('overflow-y: hidden'),
      '[D2-Polish-22g] .dedup-compare-option-content sets overflow-x: auto + overflow-y: hidden to prevent phantom vertical mini-scrollbars'
    );
    assert(
      delCardRule && !delCardRule[0].includes('danger-bg') && delCardRule[0].includes('opacity: 0.82'),
      '[D2-Polish-22h] .dedup-compare-card.is-selected-delete removes pink/red full-card wash and uses 0.82 dimmed neutral surface'
    );
    assert(
      correctOptRule && correctOptRule[0].includes('var(--accent-subtle-bg)') && !correctOptRule[0].includes('success-bg'),
      '[D2-Polish-22i] .dedup-compare-option.is-correct uses theme-harmonious var(--accent-subtle-bg) instead of off-theme neon green'
    );
    assert(detailEl.innerHTML.includes('dedup-compare-option is-correct') && detailEl.innerHTML.includes('Chưa có giải thích'),
      '[D2-Polish-22d] Right detail pane renders highlighted correct option and empty explanation placeholder');
    assert(renderedImgRefs.includes('media:med_graph_1') && hydratedRoots.length === 1 && hydratedRoots[0] === detailEl,
      '[D2-Polish-22e] Right detail pane renders card images via renderCardImageHtml and calls hydrateMediaImages on detailEl only');

    // Incremental checkbox toggle: ZERO KaTeX re-render, ZERO scrollTop reset, updates card + left badge + footer CTA
    const richTextCallsBeforeToggle = richTextCalls;
    detailEl.scrollTop = 240;
    Harness.toggleDedupCardSelection('c_plain', false);
    assert.strictEqual(richTextCalls, richTextCallsBeforeToggle,
      '[D2-Polish-23a] Checkbox toggle triggers ZERO KaTeX / formatRichText re-renders');
    assert.strictEqual(detailEl.scrollTop, 240,
      '[D2-Polish-23b] Checkbox toggle preserves detail pane scrollTop without jumping');
    assert.strictEqual(mockCompareCard.classList.contains('is-selected-delete'), false,
      '[D2-Polish-23c] Checkbox toggle removes .is-selected-delete class in place');
    assert.strictEqual(mockStatusLabel.textContent, 'Giữ lại',
      '[D2-Polish-23d] Checkbox toggle updates card action label to Giữ lại');
    assert.strictEqual(mockLeftBadge.textContent, 'Xóa 1/3',
      '[D2-Polish-23e] Checkbox toggle updates left-pane cluster badge incrementally to Xóa 1/3');
    assert.strictEqual(delBtn.textContent, 'Xóa 2 câu đã chọn',
      '[D2-Polish-23f] Checkbox toggle updates footer delete CTA count');

    // dedupClearSelection & dedupSelectRecommended preserve zero-KaTeX incremental sync & skip diff_answers
    Harness.dedupClearSelection();
    assert.strictEqual(Harness._dedupSelectedDeleteIds.size, 0, '[D2-Polish-24a] Clear selection empties delete set');
    assert.strictEqual(richTextCalls, richTextCallsBeforeToggle, '[D2-Polish-24b] Clear selection does NOT re-run KaTeX');
    Harness.dedupSelectRecommended();
    assert(!Harness._dedupSelectedDeleteIds.has('c_diff_choice') && !Harness._dedupSelectedDeleteIds.has('c_diff_choice_2'),
      '[D2-Polish-24c] dedupSelectRecommended skips differing-answer clusters');
    assert.strictEqual(richTextCalls, richTextCallsBeforeToggle, '[D2-Polish-24d] dedupSelectRecommended does NOT re-run KaTeX');

    // Filter tabs (exact / diff_options / all)
    Harness.setDedupFilter('diff_options');
    assert.strictEqual(Harness._dedupFilteredClusters.length, 1, '[D2-Polish-25a] diff_options filter shows only 1 cluster');
    assert.strictEqual(Harness._dedupActiveClusterId, diffCluster.id, '[D2-Polish-25b] diff_options filter switches active detail to diff cluster');
    assert(detailEl.innerHTML.includes('c_diff_choice') && detailEl.innerHTML.includes('Khác bộ đáp án'),
      '[D2-Polish-25c] Detail pane updates to render the selected diff_options cluster');

    Harness.setDedupFilter('exact');
    assert.strictEqual(Harness._dedupFilteredClusters.length, 2, '[D2-Polish-25d] exact filter shows 2 exact clusters');
    assert.strictEqual(Harness._dedupActiveClusterId, sameCluster.id, '[D2-Polish-25e] exact filter selects first exact cluster');

    Harness.setDedupFilter('all');
    assert.strictEqual(Harness._dedupFilteredClusters.length, 3, '[D2-Polish-25f] all filter restores all 3 clusters');

    // Instant plain-text search filtering (accent-insensitive & deck name match)
    const callsBeforeSearchSameActive = richTextCalls;
    Harness.onDedupSearchInput('dao ham');
    assert.strictEqual(Harness._dedupFilteredClusters.length, 1, '[D2-Polish-26a] Accent-insensitive search "dao ham" matches derivative cluster');
    assert.strictEqual(Harness._dedupActiveClusterId, sameCluster.id, '[D2-Polish-26b] Active cluster stays on sameCluster');
    assert.strictEqual(richTextCalls, callsBeforeSearchSameActive,
      '[D2-Polish-26c] Search keeping the same active cluster runs ZERO KaTeX work');

    Harness.onDedupSearchInput('Đề Cuối Kỳ');
    assert.strictEqual(Harness._dedupFilteredClusters.length, 1, '[D2-Polish-26d] Search by deck name "Đề Cuối Kỳ" matches diffCluster');
    assert.strictEqual(Harness._dedupActiveClusterId, diffCluster.id, '[D2-Polish-26e] Active detail switches to matched cluster');

    // Footer Prev/Next navigation & GPU reveal class
    Harness.onDedupSearchInput('');
    Harness.selectDedupCluster(sameCluster.id);
    Harness.navigateDedupCluster(1);
    assert.strictEqual(Harness._dedupActiveClusterId, exactSmallCluster.id, '[D2-Polish-27a] navigateDedupCluster(+1) advances to cluster #2');
    assert.strictEqual(navCounter.textContent, '2 / 3', '[D2-Polish-27b] Nav counter updates to 2 / 3');
    assert(detailEl.innerHTML.includes('dedup-detail-stage is-animating'), '[D2-Polish-27c] Cluster switch applies GPU reveal animation class');
    Harness.navigateDedupCluster(-1);
    assert.strictEqual(Harness._dedupActiveClusterId, sameCluster.id, '[D2-Polish-27d] navigateDedupCluster(-1) returns to cluster #1');
  } finally {
    global.document = prevDoc;
  }
});
