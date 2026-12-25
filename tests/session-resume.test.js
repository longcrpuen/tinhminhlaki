const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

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
    set display(v) { if (!v) map.delete('display'); else map.set('display', String(v)); }
  };
}

function makeEl(id = '') {
  return {
    id,
    hidden: false,
    disabled: false,
    textContent: '',
    innerHTML: '',
    style: makeStyle(),
    classList: makeClassList(),
    setAttribute() {},
    removeAttribute() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    focus() {}
  };
}

test('[Wave H2-3a] Flashcard resume preserves flashcardHistory, remaps deleted & repeated IDs, and keeps missed-card AI export accurate', async () => {
  const { App } = require(path.join(ROOT_DIR, 'js/app.js'));
  const { inst: dbInst, committed } = createTransactionalIdb();
  const prevDoc = global.document;
  const prevDb = global.db;
  const prevWin = global.window;
  const prevSounds = global.sounds;

  const els = new Map(['session-restore-banner', 'study-quiz-area', 'study-flashcard-area'].map((id) => [id, makeEl(id)]));
  try {
    global.sounds = { playCorrect() {}, playIncorrect() {}, playFlip() {}, playFanfare() {}, playBatteryCharged() {} };
    global.document = {
      body: { classList: makeClassList(), style: makeStyle() },
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => []
    };
    global.window = { scrollTo() {} };
    global.db = dbInst;

    await dbInst.saveDeck({ id: 'd_fc', name: 'FC', subjectId: 's1' });
    const c1 = { id: 'fc_1', deckId: 'd_fc', question: 'Q1', options: ['A. 1', 'B. 2'], answerIndex: 0, srs: { state: 'new', dueDate: null, repetition: 0, interval: 0, easeFactor: 2.5 }, stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0 } };
    const c2 = { id: 'fc_2', deckId: 'd_fc', question: 'Q2', options: ['A. 1', 'B. 2'], answerIndex: 0, srs: { state: 'new', dueDate: null, repetition: 0, interval: 0, easeFactor: 2.5 }, stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0 } };
    const c3 = { id: 'fc_3', deckId: 'd_fc', question: 'Q3', options: ['A. 1', 'B. 2'], answerIndex: 0, srs: { state: 'new', dueDate: null, repetition: 0, interval: 0, easeFactor: 2.5 }, stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0 } };
    await dbInst.saveCard(c1);
    await dbInst.saveCard(c2);
    await dbInst.saveCard(c3);

    const tab1 = Object.assign(Object.create(null), App, {
      currentView: 'study',
      navigateTo() {},
      renderActiveStudyCard() {},
      showToast() {},
      _syncStudyUndoButtonUI() {},
      _applyStudyAnswerPersistence: async () => {},
      clearPerQuestionTimer() {},
      stopSpeech() {}
    });

    tab1.activeSession = {
      sessionId: 'fc_sess_1',
      mode: 'flashcard',
      deckId: 'd_fc',
      subjectId: 's1',
      title: 'Flashcard Test',
      // Include repeated ID fc_1 to verify per-occurrence remapping
      cards: [{ ...c1 }, { ...c2 }, { ...c3 }, { ...c1 }],
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      flashcardHistory: {},
      userAnswers: {},
      answeredList: [],
      _undoStack: [],
      startTime: Date.now()
    };

    // Rate Q1 = 1 (missed), Q2 = 3 (good)
    tab1.rateFlashcard(1);
    tab1.rateFlashcard(3);
    await tab1.saveActiveSessionState(true);

    // Delete c2 before resume -> c3 moves to index 1, second fc_1 moves to index 2
    await dbInst.deleteCard('fc_2');

    const freshTab = Object.assign(Object.create(null), App, {
      navigateTo() {},
      showToast() {},
      renderActiveStudyCard() {},
      clearPerQuestionTimer() {},
      stopSpeech() {},
      animateCompletionBattery() {},
      markDbDirty() {},
      syncSessionCompleteAIExportAction() {}
    });
    await freshTab.resumeSavedSession();
    assert(freshTab.activeSession && freshTab.activeSession.mode === 'flashcard', 'Resumed flashcard session');
    assert.deepStrictEqual(freshTab.activeSession.cards.map((c) => c.id), ['fc_1', 'fc_3', 'fc_1'],
      'Surviving cards retain repeated occurrence order');
    assert.deepStrictEqual(freshTab.activeSession.flashcardHistory, { 0: 1 },
      'Deleted card rating removed and surviving rating preserved at remapped index 0');
    assert.strictEqual(freshTab.activeSession.correctCount, 0, 'correctCount recomputed after deleted card');
    assert.strictEqual(freshTab.activeSession.incorrectCount, 1, 'incorrectCount recomputed after deleted card');

    const exportItems = freshTab._getSessionAIExportItems(freshTab.activeSession);
    assert.strictEqual(exportItems.length, 1, 'Missed-card AI export contains exactly the 1 missed card occurrence');
    assert.strictEqual(exportItems[0].card.id, 'fc_1', 'Missed-card AI export points to fc_1');
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
    global.window = prevWin;
    global.sounds = prevSounds;
  }
});

test('[Wave H2-3b] Fake clock: 75s delayed exam timer, mid-exam reload, expiry racing pending submit, and explicit discard', async () => {
  const { App } = require(path.join(ROOT_DIR, 'js/app.js'));
  const { inst: dbInst, committed } = createTransactionalIdb();
  const prevDoc = global.document;
  const prevWin = global.window;
  const prevDb = global.db;
  const prevDateNow = Date.now;
  const prevSetInterval = global.setInterval;
  const prevClearInterval = global.clearInterval;

  let fakeNow = 1700000000000;
  let intervalCb = null;
  let intervalHandle = 1;
  const els = new Map(['exam-timer-display', 'exam-all-questions-list', 'session-restore-banner'].map((id) => [id, makeEl(id)]));

  try {
    Date.now = () => fakeNow;
    global.setInterval = (fn) => { intervalCb = fn; return intervalHandle++; };
    global.clearInterval = () => { intervalCb = null; };
    global.document = {
      body: { classList: makeClassList(), style: makeStyle() },
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => []
    };
    global.window = { scrollTo() {}, addEventListener() {}, removeEventListener() {} };
    global.db = dbInst;

    await dbInst.saveDeck({ id: 'd_t', name: 'Timer', subjectId: 's1' });
    const card = {
      id: 'ct_1', deckId: 'd_t', question: 'Timer Q', options: ['A. 1', 'B. 2'], answerIndex: 0,
      srs: { state: 'new', dueDate: null, repetition: 0, interval: 0, easeFactor: 2.5 },
      stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0 }
    };
    await dbInst.saveCard(card);

    let submitCount = 0;
    let resolveConfirm;
    const confirmPromise = new Promise((r) => { resolveConfirm = r; });

    const Harness = Object.assign(Object.create(null), App, {
      currentView: 'exam',
      navigateTo() {},
      renderExamQuestion() {},
      markDbDirty() {},
      showToast() {},
      completeSession() {},
      openConfirmDialog: () => confirmPromise
    });
    const origSubmit = Harness.submitExam.bind(Harness);
    Harness.submitExam = async (...args) => { submitCount++; return origSubmit(...args); };

    Harness.activeSession = {
      sessionId: 'exam_clock_1',
      mode: 'exam',
      title: 'Clock Exam',
      deckId: 'd_t',
      subjectId: 's1',
      startTime: fakeNow,
      deadlineAt: fakeNow + 120 * 1000,
      timerEnabled: true,
      timeLimitMinutes: 2,
      timeRemainingSec: 120,
      cards: [{ ...card }],
      currentIndex: 0,
      userAnswers: { 0: 0 },
      cardShuffledOptions: { 0: [{ text: 'A. 1', origIdx: 0, isCorrect: true }, { text: 'B. 2', origIdx: 1, isCorrect: false }] },
      flaggedIndices: new Set(),
      answeredList: [],
      submitted: false,
      _isSubmitting: false
    };

    Harness.initExamSession();
    // Simulate backgrounded tab jumping 75 seconds with a single callback tick
    fakeNow += 75 * 1000;
    intervalCb();
    assert.strictEqual(Harness.activeSession.timeRemainingSec, 45, 'Deadline timer jumps accurately from 120s to 45s after 75s');
    assert.strictEqual(els.get('exam-timer-display').textContent, '00:45', 'Display matches wall-clock remaining time');

    // Mid-exam reload after another 10s
    await Harness.saveActiveSessionState(true);
    fakeNow += 10 * 1000;
    Harness.activeSession = null;
    await Harness.resumeSavedSession();
    assert.strictEqual(Harness.activeSession.timeRemainingSec, 35, 'Mid-exam reload preserves deadline (35s left)');

    // Race expiry against pending submit confirmation
    const pendingConfirm = Harness.confirmSubmitExam();
    fakeNow += 40 * 1000;
    intervalCb(); // expires & calls submitExam immediately
    await new Promise((r) => setTimeout(r, 10));
    resolveConfirm(true);
    await pendingConfirm;
    assert.strictEqual(submitCount, 1, 'Expiry racing pending confirmation triggers exactly ONE completion');
    assert.strictEqual((await dbInst.getMeta('exam_history', []))[0].durationSec, 120, 'Duration capped accurately to exam limit (120s)');

    // Explicit discard ("Hủy bài thi") clears backup completely
    Harness.openConfirmDialog = async () => true;
    Harness.activeSession = {
      sessionId: 'exam_discard_1',
      mode: 'exam',
      timerEnabled: false,
      cards: [{ ...card }],
      currentIndex: 0,
      userAnswers: {},
      flaggedIndices: new Set(),
      submitted: false
    };
    await Harness.saveActiveSessionState(true);
    assert.strictEqual((await dbInst.getMeta('activeSessionBackup'))?.sessionId, 'exam_discard_1', 'Discard fixture backup saved');
    const discarded = await Harness.discardExamSession();
    assert.strictEqual(discarded, true, 'discardExamSession returns true when confirmed');
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(await dbInst.getMeta('activeSessionBackup', null), null, 'discardExamSession clears backup from DB');
    assert.strictEqual(Harness.activeSession, null, 'discardExamSession clears activeSession');
  } finally {
    Date.now = prevDateNow;
    global.setInterval = prevSetInterval;
    global.clearInterval = prevClearInterval;
    global.document = prevDoc;
    global.window = prevWin;
    global.db = prevDb;
  }
});

test('[Wave H2-3c] Cross-tab sessionId isolation, completion-screen Undo score upsert, and Bury/Suspend stale continuation guard', async () => {
  const { App } = require(path.join(ROOT_DIR, 'js/app.js'));
  const { inst: dbInst, committed } = createTransactionalIdb();
  const prevDoc = global.document;
  const prevDb = global.db;
  const prevSounds = global.sounds;

  try {
    global.sounds = { playCorrect() {}, playIncorrect() {}, playFlip() {}, playFanfare() {}, playBatteryCharged() {} };
    global.document = {
      body: { classList: makeClassList(), style: makeStyle() },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => []
    };
    global.db = dbInst;

    const Harness = Object.assign(Object.create(null), App, {
      showToast() {},
      markDbDirty() {},
      renderActiveStudyCard() {},
      _syncStudyUndoButtonUI() {},
      _syncQuizGuessOverrideUI() {},
      clearPerQuestionTimer() {},
      stopSpeech() {},
      animateCompletionBattery() {},
      syncSessionCompleteAIExportAction() {}
    });

    // 1. Cross-tab sessionId backup isolation
    await dbInst.setMeta('activeSessionBackup', { sessionId: 'tab_B_session', mode: 'srs', cardIds: ['c1'] });
    await Harness.clearActiveSessionState('tab_A_session');
    assert.strictEqual((await dbInst.getMeta('activeSessionBackup'))?.sessionId, 'tab_B_session',
      'Completing Tab A session does NOT clear Tab B recovery backup');
    await Harness.clearActiveSessionState('tab_B_session');
    assert.strictEqual(await dbInst.getMeta('activeSessionBackup', null), null,
      'Matching sessionId clears its own recovery backup');

    // 2. Completion-screen Undo upserts study_history entry with same stable sessionId
    await dbInst.saveDeck({ id: 'd_u', name: 'UndoUpsert', subjectId: 's1' });
    const fc = {
      id: 'fc_u1', deckId: 'd_u', question: 'Q?', options: ['A. 1', 'B. 2'], answerIndex: 0,
      srs: { state: 'new', dueDate: null, repetition: 0, interval: 0, easeFactor: 2.5 },
      stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0 }
    };
    await dbInst.saveCard(fc);

    Harness.activeSession = {
      sessionId: 'sess_upsert_1',
      mode: 'flashcard',
      deckId: 'd_u',
      subjectId: 's1',
      title: 'Upsert FC',
      cards: [{ ...fc }],
      currentIndex: 0,
      correctCount: 1,
      incorrectCount: 0,
      flashcardHistory: { 0: 3 },
      _undoStack: [],
      startTime: Date.now() - 5000
    };
    const snap = Harness._createStudyActionSnapshot(Harness.activeSession, Harness.activeSession.cards[0]);
    snap.prevCorrectCount = 0;
    snap.prevIncorrectCount = 0;
    snap.prevFlashcardRating = undefined;
    Harness.completeSession();
    await new Promise((r) => setTimeout(r, 20));
    const hist1 = await dbInst.getMeta('study_history', []);
    assert.strictEqual(hist1.length, 1, 'First completion creates 1 history entry');
    assert.strictEqual(hist1[0].correct, 1, 'First completion recorded correct=1');

    // Undo from completion screen and re-finalize with rating=1 (correct=0)
    await Harness.undoLastStudyAction();
    Harness.activeSession.correctCount = 0;
    Harness.activeSession.incorrectCount = 1;
    Harness.activeSession.flashcardHistory = { 0: 1 };
    Harness.completeSession();
    await new Promise((r) => setTimeout(r, 20));
    const hist2 = await dbInst.getMeta('study_history', []);
    assert.strictEqual(hist2.length, 1, 'Re-finalizing after completion-screen Undo upserts (no duplicate entry)');
    assert.strictEqual(hist2[0].correct, 0, 'Upserted history entry updates score to correct=0');

    // 3. Bury stale async continuation ignored after navigating away
    let resolveBury;
    const origBury = dbInst.buryCard.bind(dbInst);
    dbInst.buryCard = () => new Promise((r) => { resolveBury = r; });

    const sessionA = {
      sessionId: 'sess_bury_A',
      mode: 'srs',
      cards: [{ ...fc, id: 'c_bury_1' }, { ...fc, id: 'c_bury_2' }],
      currentIndex: 0,
      _undoStack: []
    };
    const sessionB = {
      sessionId: 'sess_bury_B',
      mode: 'srs',
      cards: [{ ...fc, id: 'c_bury_other' }],
      currentIndex: 0,
      _undoStack: []
    };
    Harness.activeSession = sessionA;
    const buryPromise = Harness.buryCurrentCard();
    // User switches to another session while bury DB call is pending
    Harness.activeSession = sessionB;
    resolveBury(Date.now() + 86400000);
    const buryOk = await buryPromise;
    assert.strictEqual(buryOk, false, 'Stale bury continuation returns false after navigation away');
    assert.deepStrictEqual(sessionB.cards.map((c) => c.id), ['c_bury_other'], 'New session B cards untouched');
    dbInst.buryCard = origBury;
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
    global.sounds = prevSounds;
  }
});
