const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const { ROOT_DIR, loadLegacyGlobals, createTransactionalIdb } = require('./helpers/test-env.js');

loadLegacyGlobals();

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add(...cls) { cls.forEach((c) => c && set.add(c)); },
    remove(...cls) { cls.forEach((c) => set.delete(c)); },
    toggle(c, force) {
      if (force === undefined) force = !set.has(c);
      if (force) set.add(c);
      else set.delete(c);
      return force;
    },
    contains(c) { return set.has(c); }
  };
}

function makeStyle() {
  const map = new Map();
  return {
    setProperty(k, v) { map.set(k, String(v)); },
    removeProperty(k) { map.delete(k); },
    get display() { return map.get('display') || ''; },
    set display(v) { if (!v) map.delete('display'); else map.set('display', String(v)); },
    get width() { return map.get('width') || ''; },
    set width(v) { map.set('width', String(v)); }
  };
}

function makeEl(id = '') {
  return {
    id,
    value: '',
    checked: false,
    hidden: false,
    disabled: false,
    textContent: '',
    innerHTML: '',
    title: '',
    dataset: {},
    style: makeStyle(),
    classList: makeClassList(),
    setAttribute() {},
    removeAttribute() {},
    getAttribute() { return ''; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild() {},
    focus() {},
    scrollIntoView() {}
  };
}

function loadWorkerComputeStatsData() {
  const workerSrc = fs.readFileSync(path.join(ROOT_DIR, 'js/worker.js'), 'utf8');
  const ctx = {
    self: { addEventListener() {}, postMessage() {}, importScripts() {} },
    console,
    Date,
    Math,
    Set,
    Map,
    Array,
    Object,
    Number,
    String,
    Boolean,
    JSON,
    RegExp,
    Error,
    SRS: global.SRS
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(workerSrc, ctx, { filename: 'js/worker.js' });
  return ctx.computeStatsData;
}

test('[Wave H2-2a] submitExam inspects Promise.allSettled failures, preserves backup, and retries cleanly without duplicate attempts', async () => {
  const { App } = require(path.join(ROOT_DIR, 'js/app.js'));
  const { inst: dbInst, committed } = createTransactionalIdb();
  const prevDoc = global.document;
  const prevWin = global.window;
  const prevDb = global.db;

  const els = new Map(['session-restore-banner', 'modal-session-complete'].map((id) => [id, makeEl(id)]));
  const toasts = [];
  let completedCalls = 0;

  try {
    global.document = {
      body: { classList: makeClassList(), style: makeStyle() },
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => []
    };
    global.window = { scrollTo() {}, removeEventListener() {}, addEventListener() {} };
    global.db = dbInst;

    await dbInst.saveDeck({ id: 'd_exam', name: 'Đề 1', subjectId: 's1' });
    const card = {
      id: 'c_exam_1',
      deckId: 'd_exam',
      subjectId: 's1',
      question: '1 + 1 = ?',
      options: ['A. 2', 'B. 3'],
      answerIndex: 0,
      srs: { repetition: 2, interval: 5, easeFactor: 2.5, dueDate: Date.now() + 99999, state: 'review' },
      stats: { reviewsCount: 3, correctCount: 2, incorrectCount: 1, lastReviewed: 1000 }
    };
    await dbInst.saveCard(card);
    const originalSrs = JSON.stringify(committed.cards.get('c_exam_1').srs);

    let failCardDelta = true;
    let failLog = true;
    let failHistory = true;
    const origDelta = dbInst.recordCardStatsDelta.bind(dbInst);
    const origLog = dbInst.logReview.bind(dbInst);
    const origRecordSess = dbInst.recordStudySession.bind(dbInst);

    dbInst.recordCardStatsDelta = async (...args) => {
      if (failCardDelta) throw new Error('Simulated card write failure');
      return origDelta(...args);
    };
    dbInst.logReview = async (...args) => {
      if (failLog) throw new Error('Simulated log write failure');
      return origLog(...args);
    };
    dbInst.recordStudySession = async (...args) => {
      if (failHistory) throw new Error('Simulated history write failure');
      return origRecordSess(...args);
    };

    const Harness = Object.assign(Object.create(null), App, {
      currentView: 'exam',
      markDbDirty() {},
      clearPerQuestionTimer() {},
      showToast(msg, type) { toasts.push({ msg, type }); },
      completeSession() {
        completedCalls++;
        this.clearActiveSessionState(this.activeSession?.sessionId || null);
      }
    });

    Harness.activeSession = {
      sessionId: 'exam_retry_1',
      mode: 'exam',
      title: 'Thi thử Retry',
      deckId: 'd_exam',
      subjectId: 's1',
      startTime: Date.now() - 30000,
      timerEnabled: false,
      cards: [{ ...card, stats: { ...card.stats }, srs: { ...card.srs } }],
      currentIndex: 0,
      userAnswers: { 0: 0 },
      cardShuffledOptions: { 0: [{ text: 'A. 2', origIdx: 0, isCorrect: true }, { text: 'B. 3', origIdx: 1, isCorrect: false }] },
      flaggedIndices: new Set(),
      answeredList: [],
      submitted: false,
      _isSubmitting: false
    };

    // 1. Fail card write & log write
    const res1 = await Harness.submitExam();
    assert.strictEqual(res1.ok, false, 'Card failure returns ok:false');
    assert.strictEqual(res1.retryable, true, 'Card failure is retryable');
    assert.strictEqual(Harness.activeSession.submitted, false, 'Session stays unsubmitted on card failure');
    assert.strictEqual((await dbInst.getMeta('activeSessionBackup'))?.sessionId, 'exam_retry_1', 'Backup NOT cleared on card failure');
    assert.strictEqual(completedCalls, 0, 'completeSession NOT called on card failure');

    // 2. Card succeeds, log still fails
    failCardDelta = false;
    const res2 = await Harness.submitExam();
    assert.strictEqual(res2.ok, false, 'Log failure returns ok:false');
    assert.strictEqual(committed.cards.get('c_exam_1').stats.reviewsCount, 4, 'Card stats incremented once');

    // 3. Log succeeds, study_history still fails
    failLog = false;
    const res3 = await Harness.submitExam();
    assert.strictEqual(res3.ok, false, 'History failure returns ok:false');
    assert.strictEqual(committed.cards.get('c_exam_1').stats.reviewsCount, 4, 'Retry did NOT double-increment card stats');
    assert.strictEqual(committed.logs.size, 1, 'Retry did NOT duplicate review log');

    // 4. All succeed on final retry
    failHistory = false;
    const res4 = await Harness.submitExam();
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(res4.ok, true, 'Final retry succeeds');
    assert.strictEqual(completedCalls, 1, 'completeSession called once');
    assert.strictEqual(committed.cards.get('c_exam_1').stats.reviewsCount, 4, 'Final reviewsCount is exactly +1');
    assert.strictEqual(committed.cards.get('c_exam_1').stats.correctCount, 3, 'Final correctCount is exactly +1');
    assert.strictEqual(committed.logs.size, 1, 'Single review log recorded');
    assert.strictEqual((await dbInst.getMeta('exam_history', [])).length, 1, 'Single exam_history attempt recorded');
    assert.strictEqual((await dbInst.getMeta('study_history', [])).length, 1, 'Single study_history attempt recorded');
    assert.strictEqual(JSON.stringify(committed.cards.get('c_exam_1').srs), originalSrs, 'Exam keeps card.srs untouched');
    assert.strictEqual(await dbInst.getMeta('activeSessionBackup', null), null, 'Backup cleared only after full commit');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.db = prevDb;
  }
});

test('[Wave H2-2b] Cram & Exam apply stats deltas onto latest DB row and never resurrect deleted cards', async () => {
  const { App } = require(path.join(ROOT_DIR, 'js/app.js'));
  const { inst: dbInst, committed } = createTransactionalIdb();
  const prevDb = global.db;
  const prevDoc = global.document;

  try {
    global.db = dbInst;
    global.document = { body: { classList: makeClassList() }, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };

    await dbInst.saveDeck({ id: 'd_delta', name: 'Delta', subjectId: 's1' });
    const initialCard = {
      id: 'c_live',
      deckId: 'd_delta',
      question: 'Live card',
      options: ['A. 1', 'B. 2'],
      answerIndex: 0,
      srs: { repetition: 1, interval: 1, easeFactor: 2.5, dueDate: 10000, state: 'review' },
      stats: { reviewsCount: 1, correctCount: 1, incorrectCount: 0, lastReviewed: 1000 }
    };
    const deletedCard = {
      id: 'c_deleted',
      deckId: 'd_delta',
      question: 'Will be deleted',
      options: ['A. 1', 'B. 2'],
      answerIndex: 0,
      srs: { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: null, state: 'new' },
      stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null }
    };
    await dbInst.saveCard(initialCard);
    await dbInst.saveCard(deletedCard);

    // Another tab updates schedule and question text while session holds stale copy
    const newerInDb = await dbInst.getCard('c_live');
    newerInDb.question = 'Updated from Tab B';
    newerInDb.srs = { repetition: 5, interval: 21, easeFactor: 2.65, dueDate: 99999999, state: 'mastered' };
    newerInDb.stats = { reviewsCount: 10, correctCount: 8, incorrectCount: 2, lastReviewed: 5000 };
    await dbInst.saveCard(newerInDb);

    // Another tab deletes c_deleted
    await dbInst.deleteCard('c_deleted');

    const Harness = Object.assign(Object.create(null), App, {
      _syncCramBadgeUI() {},
      showToast() {}
    });
    const staleSession = {
      sessionId: 'cram_delta_1',
      mode: 'free',
      cramMode: true,
      cards: [{ ...initialCard }, { ...deletedCard }],
      currentIndex: 0,
      cramUniqueIds: ['c_live', 'c_deleted'],
      cramMasteredIds: [],
      cramRetryCounts: {}
    };

    await Harness._applyStudyAnswerPersistence(staleSession, staleSession.cards[0], {
      isCorrect: true,
      rating: 3,
      mode: 'cram',
      awaitDb: true
    });
    await Harness._applyStudyAnswerPersistence(staleSession, staleSession.cards[1], {
      isCorrect: true,
      rating: 3,
      mode: 'cram',
      awaitDb: true
    });

    const savedLive = committed.cards.get('c_live');
    assert.strictEqual(savedLive.question, 'Updated from Tab B', 'Preserves newer question edit from Tab B');
    assert.strictEqual(savedLive.srs.state, 'mastered', 'Preserves newer SRS schedule from Tab B');
    assert.strictEqual(savedLive.srs.interval, 21, 'Preserves newer SRS interval from Tab B');
    assert.strictEqual(savedLive.stats.reviewsCount, 11, 'Applies +1 delta onto latest reviewsCount (10 -> 11)');
    assert.strictEqual(savedLive.stats.correctCount, 9, 'Applies +1 delta onto latest correctCount (8 -> 9)');
    assert.strictEqual(committed.cards.has('c_deleted'), false, 'Deleted card is NOT resurrected');
  } finally {
    global.db = prevDb;
    global.document = prevDoc;
  }
});

test('[Wave H2-2c] Delayed quiz write raced with Undo leaves no late log and keeps original question association', async () => {
  const { App } = require(path.join(ROOT_DIR, 'js/app.js'));
  const prevDb = global.db;
  const prevDoc = global.document;

  const logs = new Map();
  const deferredLogResolvers = [];
  let logSeq = 0;

  try {
    global.db = {
      saveCard: async () => {},
      deleteLog: async (id) => { logs.delete(id); },
      logReview: (payload) => new Promise((resolve) => {
        const entry = { id: ++logSeq, ...payload };
        deferredLogResolvers.push(() => {
          logs.set(entry.id, entry);
          resolve(entry);
        });
      })
    };
    global.document = { body: { classList: makeClassList() }, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };

    const Harness = Object.assign(Object.create(null), App, {
      _syncStudyUndoButtonUI() {},
      _syncQuizGuessOverrideUI() {},
      saveActiveSessionState() {},
      markDbDirty() {},
      renderActiveStudyCard() {},
      showToast() {}
    });

    const card0 = {
      id: 'q0',
      deckId: 'd1',
      question: 'Q0',
      options: ['A. 1', 'B. 2'],
      answerIndex: 0,
      srs: { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: null, state: 'new' },
      stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null }
    };
    const card1 = { ...card0, id: 'q1', question: 'Q1' };

    Harness.activeSession = {
      sessionId: 'quiz_race_1',
      mode: 'srs',
      cards: [card0, card1],
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      userAnswers: {},
      answeredList: [],
      _undoStack: [],
      lastActionSnapshot: null
    };

    const snap = Harness._createStudyActionSnapshot(Harness.activeSession, card0);
    // Simulate real quiz mode (awaitDb: true) where logReview is delayed while Next + Undo race it
    const writePromise = Harness._applyStudyAnswerPersistence(Harness.activeSession, card0, {
      isCorrect: true,
      rating: 3,
      mode: 'srs',
      awaitDb: true,
      snapshot: snap
    });

    // User advances to Next and triggers Undo while logReview is still in flight
    Harness.activeSession.currentIndex = 1;
    const undoPromise = Harness.undoLastStudyAction();

    // Now the delayed logReview resolves
    deferredLogResolvers.shift()();
    await Promise.all([writePromise, undoPromise]);

    assert.strictEqual(logs.size, 0, 'Late logReview entry is deleted immediately after Undo');
    assert.strictEqual(Harness.activeSession.currentIndex, 0, 'Undo restores original question index 0');
    assert.strictEqual(card0.stats.reviewsCount, 0, 'Undo restores original card stats after awaiting in-flight quiz write');
  } finally {
    global.db = prevDb;
    global.document = prevDoc;
  }
});

test('[Wave H2-2d] computeTrueRetention (main thread + worker) excludes Exam logs while keeping SRS logs', async () => {
  const { App } = require(path.join(ROOT_DIR, 'js/app.js'));
  const computeStatsData = loadWorkerComputeStatsData();

  const cards = [
    { id: 'c1', srs: { state: 'review', repetition: 2, interval: 5, dueDate: Date.now() + 86400000 }, stats: { reviewsCount: 2, correctCount: 2, incorrectCount: 0 } },
    { id: 'c2', srs: { state: 'mastered', repetition: 4, interval: 25, dueDate: Date.now() + 86400000 }, stats: { reviewsCount: 2, correctCount: 0, incorrectCount: 2 } }
  ];
  const logs = [
    { id: 1, cardId: 'c1', mode: 'srs', prevState: 'review', rating: 3, isCorrect: true, timestamp: Date.now() },
    { id: 2, cardId: 'c2', mode: 'exam', prevState: 'mastered', rating: 1, isCorrect: false, timestamp: Date.now() },
    { id: 3, cardId: 'c2', mode: 'cram', cramMode: true, prevState: 'mastered', rating: 1, isCorrect: false, timestamp: Date.now() }
  ];

  const mainRes = App.computeTrueRetention(cards, logs);
  const workerRes = computeStatsData(cards, logs, { totalReviews: logs.length, correctReviews: 1 }).trueRetention;

  assert.deepStrictEqual(mainRes, { pct: 100, total: 1, passed: 1 }, 'Main thread excludes exam & cram logs from True Retention');
  assert.deepStrictEqual({ ...workerRes }, { pct: 100, total: 1, passed: 1 }, 'Worker excludes exam & cram logs from True Retention');
});

test('[Wave H2-2e] Sparse CSV (A, C, D) canonical grading, Quick Edit 5-choice (key E), and Dedup differing-image exclusion', async () => {
  const { App } = require(path.join(ROOT_DIR, 'js/app.js'));
  const { parseToCards, resolveCanonicalCorrectIndices } = await import('../js/csv-parser.js');
  const { findDuplicateClusters } = await import('../js/modules/dedup.js');
  const { inst: dbInst } = createTransactionalIdb();

  // 1. Sparse CSV (A, C, D) with correct keys A, C
  const csv = [
    'Question,Option A,Option B,Option C,Option D,Answer,Type',
    '"Chọn A và C","Đáp án A","","Đáp án C","Đáp án D","A, C","multi_select"'
  ].join('\n');
  const parsed = parseToCards(csv);
  assert.strictEqual(parsed.errors.length, 0, 'Sparse CSV parses without errors');
  const sparseCard = parsed.cards[0];
  assert.deepStrictEqual(sparseCard.rawOptions.map((o) => o.id), ['a', 'c', 'd'], 'Preserves canonical sparse IDs a, c, d');
  assert.deepStrictEqual(resolveCanonicalCorrectIndices(sparseCard), [0, 1], 'Shared resolver maps A, C -> indices [0, 1]');
  assert.deepStrictEqual(App.getCorrectOptionIndices(sparseCard), [0, 1], 'Study grading maps A, C -> indices [0, 1] (never A, D)');
  assert.strictEqual(dbInst.healCorruptedCardOptions(sparseCard), false, 'healCorruptedCardOptions preserves sparse A, C intact');
  assert.deepStrictEqual(sparseCard.correct_option_ids, ['A', 'C'], 'healCorruptedCardOptions keeps correct_option_ids ["A", "C"]');
  const aiExport = App.formatCardsForAIReview([{ card: sparseCard, isCorrect: false, isAnswered: false }]);
  assert(aiExport.includes('Đáp án C') && !aiExport.includes('Đáp án D ✔') && !aiExport.includes('Đáp án đúng: A, D'),
    'Exam AI export resolves sparse A, C correctly');

  // 2. Quick Edit 5-choice preservation (key E)
  const prevDoc = global.document;
  const prevDb = global.db;
  const modalEls = new Map();
  const getOrMake = (id) => {
    if (!modalEls.has(id)) modalEls.set(id, makeEl(id));
    return modalEls.get(id);
  };
  const baseModalIds = [
    'modal-edit-card', 'edit-card-subject-group', 'edit-card-deck-group',
    'edit-card-id', 'edit-card-topic', 'edit-card-difficulty', 'edit-card-question',
    'edit-card-type', 'edit-card-type-dropdown-label', 'edit-card-type-dropdown-menu',
    'edit-card-correct', 'edit-card-correct-dropdown-label', 'edit-card-correct-dropdown-menu',
    'edit-card-correct-answer', 'edit-card-explanation', 'edit-card-preview-box',
    'btn-edit-card-delete', 'edit-card-options-list', 'edit-card-options-section',
    'edit-card-correct-single-section', 'edit-card-answer-section', 'edit-card-cloze-helper'
  ];
  baseModalIds.forEach(getOrMake);
  ['a', 'b', 'c', 'd', 'e'].forEach((k) => {
    getOrMake(`edit-card-opt-${k}`);
    getOrMake(`edit-card-multi-${k}`);
  });
  let savedEdit = null;
  try {
    global.document = {
      body: { classList: makeClassList() },
      getElementById: (id) => modalEls.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => []
    };
    global.db = {
      updateCardContent: async (id, upd) => { savedEdit = { id, ...upd }; return { id, ...upd }; },
      saveCard: async (c) => { savedEdit = c; return c; },
      _attachCardImageGetter: () => {}
    };
    const editHarness = Object.assign(Object.create(null), App, {
      ensureModalMounted() {},
      setEditCardQuestionImages() {},
      setEditCardImage() {},
      closeAllCyberDropdowns() {},
      _resetAllModalCyberDropdownMenus() {},
      _showModal() {},
      _closeModal() {},
      updateGlobalStats: async () => {},
      showToast() {},
      _editCardImages: { question: [], a: null, b: null, c: null, d: null, e: null }
    });
    const fiveChoiceCard = {
      id: 'c_5_opt',
      type: 'multiple_choice',
      question: 'Chọn phương án đúng nhất (5 lựa chọn)',
      options: ['A. Một', 'B. Hai', 'C. Ba', 'D. Bốn', 'E. Năm'],
      rawOptions: [
        { id: 'a', text: 'Một' },
        { id: 'b', text: 'Hai' },
        { id: 'c', text: 'Ba' },
        { id: 'd', text: 'Bốn' },
        { id: 'e', text: 'Năm' }
      ],
      answerIndex: 4,
      correct_option_id: 'e',
      correctOptionId: 'e'
    };
    editHarness.openEditCardModal(fiveChoiceCard);
    assert.strictEqual(modalEls.get('edit-card-opt-e').value, 'Năm', 'openEditCardModal populates 5th choice E');
    assert.strictEqual(modalEls.get('edit-card-correct').value, 'e', 'openEditCardModal preserves correct key E');
    modalEls.get('edit-card-opt-e').value = 'Năm (đã sửa)';
    await editHarness.saveCardEdit();
    assert.strictEqual(savedEdit.options.length, 5, 'saveCardEdit preserves all 5 choices without truncating E');
    assert.strictEqual(savedEdit.answerIndex, 4, 'saveCardEdit preserves answerIndex 4 (E)');
    assert.strictEqual(savedEdit.correct_option_id, 'e', 'saveCardEdit preserves correct_option_id "e"');
    assert.strictEqual(savedEdit.rawOptions[4].text, 'Năm (đã sửa)', 'saveCardEdit persists edited choice E text');
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
  }

  // 3. Dedup differing question images exclusion
  const imgCard1 = {
    id: 'img_1',
    deckId: 'd1',
    question: 'Mạch điện sau có điện trở tương đương bao nhiêu?',
    images: ['media:circuit_a'],
    options: ['A. 1', 'B. 2'],
    answerIndex: 0
  };
  const imgCard2 = {
    id: 'img_2',
    deckId: 'd1',
    question: 'Mạch điện sau có điện trở tương đương bao nhiêu?',
    images: ['media:circuit_b'],
    options: ['A. 1', 'B. 2'],
    answerIndex: 0
  };
  const clusters = findDuplicateClusters([imgCard1, imgCard2], [{ id: 'd1', name: 'Đề 1', subjectId: 's1' }], [{ id: 's1', name: 'Vật lý' }]);
  assert.strictEqual(clusters.length, 1, 'Same stem forms reviewable cluster');
  assert.strictEqual(clusters[0].questionMediaMatch, false, 'Cluster marks differing question media');
  assert.notStrictEqual(clusters[0].clusterType, 'exact', 'Differing question images are NOT classified as exact duplicate');

  const dedupHarness = Object.assign(Object.create(null), App, {
    _dedupClusters: clusters,
    _dedupSelectedDeleteIds: new Set(),
    _syncAllDedupSelectionUI() {}
  });
  dedupHarness.dedupSelectRecommended();
  assert.strictEqual(dedupHarness._dedupSelectedDeleteIds.size, 0, 'dedupSelectRecommended never auto-selects differing-media cards');
});
