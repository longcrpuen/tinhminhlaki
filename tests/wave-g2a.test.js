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
const worker = require(path.join(ROOT_DIR, 'js/worker.js'));
const { settingsModule } = require(path.join(ROOT_DIR, 'js/modules/settings.js'));
const { studyModule } = require(path.join(ROOT_DIR, 'js/modules/study.js'));
const { bankModule } = require(path.join(ROOT_DIR, 'js/modules/bank.js'));
const { richTextModule } = require(path.join(ROOT_DIR, 'js/modules/rich-text.js'));

const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] wave-g2a.test.js: ${tracker.getCount()}`);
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
  const spanChild = { textContent: '' };
  const el = {
    tagName: tag.toUpperCase(),
    id,
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    title: '',
    textContent: '',
    innerHTML: '',
    dataset: {},
    style: {
      setProperty(k, v) { this[k] = v; },
      removeProperty(k) { delete this[k]; }
    },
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
    querySelector(sel) { return sel === 'span' ? spanChild : null; },
    querySelectorAll() { return []; },
    remove() {},
    focus() {},
    _spanChild: spanChild
  };
  return el;
}

test('[Wave G2a-1] SM-2 Ease Hell fix (rep=0 untouched, rep>=1 calibrated deltas, 1.3 floor, worker parity)', () => {
  assert.strictEqual(SRS.LEECH_THRESHOLD, 6, '[G2a-1-1] SRS.LEECH_THRESHOLD === 6');
  assert.strictEqual(SRS.LAPSE_INTERVAL_RATIO, 0.25, '[G2a-1-2] SRS.LAPSE_INTERVAL_RATIO === 0.25');

  const fixedNow = new Date(2026, 11, 14, 15, 0, 0, 0).getTime();
  const opts = { fuzz: false, now: fixedNow };

  // rep === 0: no EF change on Again, Hard, Good, Easy
  const learning = { repetition: 0, interval: 0, easeFactor: 2.5, state: 'new' };
  assert.strictEqual(SRS.calculateNext(learning, 1, opts).easeFactor, 2.5, '[G2a-1-3] rep=0 Again preserves EF');
  assert.strictEqual(SRS.calculateNext(learning, 2, opts).easeFactor, 2.5, '[G2a-1-4] rep=0 Hard preserves EF');
  assert.strictEqual(SRS.calculateNext(learning, 3, opts).easeFactor, 2.5, '[G2a-1-5] rep=0 Good preserves EF');
  assert.strictEqual(SRS.calculateNext(learning, 4, opts).easeFactor, 2.5, '[G2a-1-6] rep=0 Easy preserves EF');

  // rep >= 1: calibrated deltas (-0.20, -0.15, 0/+0.05 recovery, +0.15) and 1.3 floor
  const grad1 = { repetition: 1, interval: 1, easeFactor: 2.5, state: 'review' };
  assert.strictEqual(SRS.calculateNext(grad1, 1, opts).easeFactor, 2.3, '[G2a-1-7] rep>=1 Again drops EF by 0.20');
  assert.strictEqual(SRS.calculateNext(grad1, 2, opts).easeFactor, 2.35, '[G2a-1-8] rep>=1 Hard drops EF by 0.15');
  assert.strictEqual(SRS.calculateNext(grad1, 3, opts).easeFactor, 2.5, '[G2a-1-9] rep=1 Good keeps EF unchanged');
  assert.strictEqual(SRS.calculateNext(grad1, 4, opts).easeFactor, 2.65, '[G2a-1-10] rep>=1 Easy boosts EF by +0.15');

  const lowEf = { repetition: 2, interval: 5, easeFactor: 1.35, state: 'review' };
  assert.strictEqual(SRS.calculateNext(lowEf, 1, opts).easeFactor, 1.3, '[G2a-1-11] Again clamps EF at 1.3 floor');
  assert.strictEqual(SRS.calculateNext(lowEf, 2, opts).easeFactor, 1.3, '[G2a-1-12] Hard clamps EF at 1.3 floor');
  assert.strictEqual(SRS.calculateNext(lowEf, 3, opts).easeFactor, 1.4, '[G2a-1-13] rep>=2 Good recovers EF by +0.05');

  // Worker parity
  for (const sample of [learning, grad1, lowEf]) {
    for (const r of [1, 2, 3, 4]) {
      assert.deepStrictEqual(
        worker.calculateSRS(sample, r, opts),
        SRS.calculateNext(sample, r, opts),
        `[G2a-1-14] worker parity for rep=${sample.repetition}, rating=${r}`
      );
    }
  }
});

test('[Wave G2a-2] Lapse retention (60d -> 15d), Leech threshold (6), and metadata preservation', () => {
  const fixedNow = new Date(2026, 11, 14, 15, 0, 0, 0).getTime();
  const opts = { fuzz: false, now: fixedNow };

  // 60d mastered card rated Again -> lapses=1, lapseInterval=15, < 10 phút -> Good -> 15 ngày
  const mastered60 = {
    repetition: 6,
    interval: 60,
    easeFactor: 2.5,
    state: 'mastered',
    suspended: false,
    buriedUntil: 0
  };
  const lapsed = SRS.calculateNext(mastered60, 1, opts);
  assert.strictEqual(lapsed.lapses, 1, '[G2a-2-1] Lapse increments lapses to 1');
  assert.strictEqual(lapsed.lapseInterval, 15, '[G2a-2-2] 60d card lapseInterval = 60 * 0.25 = 15');
  assert.strictEqual(lapsed.repetition, 0, '[G2a-2-3] Lapse resets rep to 0');
  assert.strictEqual(lapsed.interval, 0, '[G2a-2-4] Lapse sets interval to 0');
  assert.strictEqual(lapsed.state, 'learning', '[G2a-2-5] Lapse sets state=learning');
  assert.strictEqual(lapsed.isLeech, false, '[G2a-2-6] 1 lapse is not a leech');
  assert.strictEqual(SRS.getIntervalPreview(mastered60, 1), '< 10 phút', '[G2a-2-7] Again preview is < 10 phút');
  assert.strictEqual(SRS.getIntervalPreview(lapsed, 3), '15 ngày', '[G2a-2-8] Relearning Good preview shows 15 ngày');

  // Repeated Again during relearning must not double-count lapses or wipe lapseInterval
  const reAgain = SRS.calculateNext(lapsed, 1, opts);
  assert.strictEqual(reAgain.lapses, 1, '[G2a-2-9] Repeated Again in relearning preserves lapses=1');
  assert.strictEqual(reAgain.lapseInterval, 15, '[G2a-2-10] Repeated Again preserves lapseInterval=15');

  // Graduate out of relearning on Good -> 15d
  const reGood = SRS.calculateNext(reAgain, 3, opts);
  assert.strictEqual(reGood.interval, 15, '[G2a-2-11] Relearning Good graduates to 15 days');
  assert.strictEqual(reGood.repetition, 1, '[G2a-2-12] Relearning Good sets rep=1');
  assert.strictEqual(reGood.lapseInterval, 0, '[G2a-2-13] Graduation clears lapseInterval');
  assert.strictEqual(reGood.state, 'review', '[G2a-2-14] 15d card state=review');

  // Graduate out of relearning on Easy -> max(4, round(15 * 1.3)) = 20
  const reEasy = SRS.calculateNext(lapsed, 4, opts);
  assert.strictEqual(reEasy.interval, 20, '[G2a-2-15] Relearning Easy graduates to round(15*1.3)=20');

  // Short graduated card (interval < 7) gets lapseInterval=1
  const shortLapse = SRS.calculateNext({ repetition: 1, interval: 4, easeFactor: 2.5, state: 'review' }, 1, opts);
  assert.strictEqual(shortLapse.lapseInterval, 1, '[G2a-2-16] Short card (<7d) sets lapseInterval=1');

  // Leech threshold at 6 lapses + metadata preservation
  const fifthLapseCard = {
    repetition: 2,
    interval: 12,
    easeFactor: 2.0,
    state: 'review',
    lapses: 5,
    isLeech: false,
    suspended: true,
    buriedUntil: 1234567890
  };
  const sixthLapse = SRS.calculateNext(fifthLapseCard, 1, opts);
  assert.strictEqual(sixthLapse.lapses, 6, '[G2a-2-17] 6th lapse reaches threshold 6');
  assert.strictEqual(sixthLapse.isLeech, true, '[G2a-2-18] lapses >= 6 sets isLeech=true');
  assert.strictEqual(sixthLapse.suspended, true, '[G2a-2-19] Preserves suspended flag');
  assert.strictEqual(sixthLapse.buriedUntil, 1234567890, '[G2a-2-20] Preserves buriedUntil');
});

test('[Wave G2a-3] DB toggleSuspend/buryCard/unburyCard & getDueCards/getMistakeCards/getSprintCards exclusions', async () => {
  const { inst, committed } = createTransactionalIdb();
  const prevSRS = global.SRS;
  global.SRS = SRS;

  try {
    const now = Date.now();
    await inst.saveCardsBatch([
      {
        id: 'c_normal',
        deckId: 'd1',
        topic: 'T1',
        question: 'Normal due',
        srs: { repetition: 1, interval: 1, easeFactor: 2.5, dueDate: now - 1000, state: 'review' },
        stats: { reviewsCount: 3, correctCount: 1, incorrectCount: 2, lastReviewed: now - 5000 }
      },
      {
        id: 'c_legacy_new',
        deckId: 'd1',
        topic: 'T1',
        question: 'Legacy card without new fields',
        srs: { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: null, state: 'new' }
      },
      {
        id: 'c_to_suspend',
        deckId: 'd1',
        topic: 'T2',
        question: 'Will suspend',
        srs: { repetition: 2, interval: 5, easeFactor: 2.4, dueDate: now - 1000, state: 'review', buriedUntil: now + 60000 },
        stats: { reviewsCount: 4, correctCount: 0, incorrectCount: 4, lastReviewed: now - 1000 }
      },
      {
        id: 'c_to_bury',
        deckId: 'd1',
        topic: 'T3',
        question: 'Will bury',
        srs: { repetition: 2, interval: 5, easeFactor: 2.4, dueDate: now - 1000, state: 'review' },
        stats: { reviewsCount: 2, correctCount: 1, incorrectCount: 1, lastReviewed: now - 2000 }
      }
    ]);

    // Suspend -> excluded from due, mistakes, sprint
    const suspendedTrue = await inst.toggleSuspend('c_to_suspend');
    assert.strictEqual(suspendedTrue, true, '[G2a-3-1] toggleSuspend returns true');
    assert.strictEqual(committed.cards.get('c_to_suspend').srs.suspended, true, '[G2a-3-2] Persisted suspended=true');

    // Bury -> sets next 04:00 rollover > now
    const buriedUntil = await inst.buryCard('c_to_bury');
    assert(buriedUntil > now, '[G2a-3-3] buryCard sets buriedUntil in the future (next 04:00)');
    assert.strictEqual(SRS.isCardHiddenFromDue(committed.cards.get('c_to_bury').srs, now), true, '[G2a-3-4] Active buried card is hidden');
    assert.strictEqual(SRS.isCardHiddenFromDue(committed.cards.get('c_to_bury').srs, buriedUntil), false, '[G2a-3-5] Card becomes visible once now >= buriedUntil');

    const dueIds = (await inst.getDueCards('d1')).map((c) => c.id).sort();
    assert.deepStrictEqual(dueIds, ['c_legacy_new', 'c_normal'], '[G2a-3-6] getDueCards excludes suspended and buried cards');

    const mistakeIds = (await inst.getMistakeCards('d1')).map((c) => c.id);
    assert(!mistakeIds.includes('c_to_suspend'), '[G2a-3-7] getMistakeCards excludes suspended cards');

    const sprintIds = (await inst.getSprintCards(10, 'd1')).map((c) => c.id);
    assert(!sprintIds.includes('c_to_suspend'), '[G2a-3-8] getSprintCards excludes suspended cards');

    // Auto-reappearance when now >= buriedUntil (simulated via past buriedUntil)
    const buriedCard = await inst.getCard('c_to_bury');
    buriedCard.srs.buriedUntil = now - 1;
    await inst.saveCard(buriedCard);
    const dueAfterRollover = (await inst.getDueCards('d1')).map((c) => c.id).sort();
    assert.deepStrictEqual(dueAfterRollover, ['c_legacy_new', 'c_normal', 'c_to_bury'], '[G2a-3-9] Expired buried card auto-reappears in getDueCards');

    // Explicit unburyCard clears buriedUntil
    await inst.buryCard('c_to_bury');
    await inst.unburyCard('c_to_bury');
    assert.strictEqual(committed.cards.get('c_to_bury').srs.buriedUntil, 0, '[G2a-3-10] unburyCard resets buriedUntil=0');

    // Unsuspend also clears buriedUntil
    const suspendedFalse = await inst.toggleSuspend('c_to_suspend');
    assert.strictEqual(suspendedFalse, false, '[G2a-3-11] Second toggleSuspend unsuspends');
    assert.strictEqual(committed.cards.get('c_to_suspend').srs.buriedUntil, 0, '[G2a-3-12] Unsuspending clears buriedUntil');

    const dbSrc = readProjectFile('js/db.js');
    assert(dbSrc.includes('const DB_VERSION = 3;'), '[G2a-3-13] DB_VERSION remains 3');
  } finally {
    global.SRS = prevSRS;
  }
});

test('[Wave G2a-4] 5-step Undo stack (cap=5, LIFO restore, button count) & Study Bury/Suspend actions', async () => {
  const prevDoc = global.document;
  const prevDb = global.db;
  const prevLS = global.localStorage;
  const prevSRS = global.SRS;
  const prevSounds = global.sounds;

  try {
    global.localStorage = createMockLocalStorage();
    global.SRS = SRS;
    global.sounds = { playCorrect() {}, playIncorrect() {}, playFlip() {}, playFanfare() {} };

    const { inst, committed } = createTransactionalIdb();
    global.db = inst;

    const quizUndoBtn = makeMockEl('button', 'btn-quiz-undo');
    const fcUndoBtn = makeMockEl('button', 'btn-flashcard-undo');
    const counterEl = makeMockEl('span', 'study-counter');
    const completeModalEl = makeMockEl('div', 'modal-session-complete');
    const els = new Map([
      ['btn-quiz-undo', quizUndoBtn],
      ['btn-flashcard-undo', fcUndoBtn],
      ['study-counter', counterEl],
      ['modal-session-complete', completeModalEl]
    ]);
    global.document = {
      body: makeMockEl('body'),
      getElementById: (id) => els.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => []
    };

    const cards = [];
    for (let i = 0; i < 6; i++) {
      cards.push({
        id: `c_stack_${i}`,
        deckId: 'd1',
        subjectId: 'subj_1',
        question: `Q${i}?`,
        options: ['A. 1', 'B. 2'],
        answerIndex: 1,
        srs: { repetition: 1, interval: 2, easeFactor: 2.5, dueDate: Date.now() - 1000, state: 'review' },
        stats: { reviewsCount: 1, correctCount: 1, incorrectCount: 0 }
      });
    }
    await inst.saveCardsBatch(cards);

    const toasts = [];
    const studyHarness = {
      ...settingsModule,
      ...studyModule,
      showToast(msg, type) { toasts.push({ msg, type }); },
      markDbDirty() {},
      saveActiveSessionState() {},
      renderActiveStudyCard() {},
      completeSession() {
        this._completedCalled = (this._completedCalled || 0) + 1;
        completeModalEl.classList.add('show');
      },
      _syncCramBadgeUI() {},
      _syncQuizGuessOverrideUI() {},
      _setOptionStatusIcon() {},
      clearPerQuestionTimer() {},
      getOptionLetterMap: () => ({}),
      remapExplanationLetters: (t) => t,
      formatRichText: (t) => t,
      _escapeHtml: (t) => String(t ?? '')
    };

    studyHarness.activeSession = {
      mode: 'free',
      subjectId: 'subj_1',
      cards: cards.map((c) => ({ ...c, srs: { ...c.srs }, stats: { ...c.stats } })),
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      userAnswers: {},
      answeredList: [],
      _undoStack: [],
      lastActionSnapshot: null
    };

    const optList = [{ text: '1', isCorrect: false }, { text: '2', isCorrect: true }];
    for (let i = 0; i < 6; i++) {
      studyHarness.activeSession.currentIndex = i;
      await studyHarness.handleQuizAnswer(1, 1, studyHarness.activeSession.cards[i], optList);
    }

    assert.strictEqual(studyHarness.activeSession._undoStack.length, 5, '[G2a-4-1] Undo stack capped at 5 after 6 actions');
    assert.strictEqual(studyHarness.activeSession._undoStack[0].cardId, 'c_stack_1', '[G2a-4-2] Oldest entry (c_stack_0) dropped');
    assert.strictEqual(studyHarness.activeSession.lastActionSnapshot.cardId, 'c_stack_5', '[G2a-4-3] lastActionSnapshot tracks top of stack');
    assert.strictEqual(quizUndoBtn._spanChild.textContent, 'Hoàn tác (5)', '[G2a-4-4] Undo button label shows Hoàn tác (5)');
    assert.strictEqual(fcUndoBtn._spanChild.textContent, 'Hoàn tác (5)', '[G2a-4-5] Flashcard undo button syncs count');
    assert.strictEqual(committed.logs.size, 6, '[G2a-4-6] 6 logs persisted before undo');

    // Undo all 5 steps in LIFO order
    for (let expectedIdx = 5; expectedIdx >= 1; expectedIdx--) {
      const ok = await studyHarness.undoLastStudyAction();
      assert.strictEqual(ok, true, `[G2a-4-7-${expectedIdx}] Undo succeeds for index ${expectedIdx}`);
      assert.strictEqual(studyHarness.activeSession.currentIndex, expectedIdx, `[G2a-4-8-${expectedIdx}] Restores currentIndex=${expectedIdx}`);
      assert.strictEqual(studyHarness.activeSession.userAnswers[expectedIdx], undefined, `[G2a-4-9-${expectedIdx}] Clears userAnswers[${expectedIdx}]`);
      assert.strictEqual(committed.cards.get(`c_stack_${expectedIdx}`).srs.repetition, 1, `[G2a-4-10-${expectedIdx}] Restores card SRS in DB`);
    }

    assert.strictEqual(committed.logs.size, 1, '[G2a-4-11] Only oldest dropped action log remains');
    assert.strictEqual(quizUndoBtn.hidden, true, '[G2a-4-12] Undo button hides when stack is empty');
    assert.strictEqual(await studyHarness.undoLastStudyAction(), false, '[G2a-4-13] 6th undo returns false');

    // Bury & Suspend actions in active study session
    studyHarness.activeSession = {
      mode: 'srs',
      subjectId: 'subj_1',
      cards: [
        { ...cards[0], srs: { ...cards[0].srs } },
        { ...cards[1], srs: { ...cards[1].srs } }
      ],
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      userAnswers: {},
      answeredList: [],
      _undoStack: [],
      lastActionSnapshot: null
    };

    await studyHarness.buryCurrentCard();
    assert.strictEqual(studyHarness.activeSession.cards.length, 1, '[G2a-4-14] buryCurrentCard removes card from session queue');
    assert.strictEqual(studyHarness.activeSession.cards[0].id, 'c_stack_1', '[G2a-4-15] Advances to next card');
    assert.strictEqual(toasts.at(-1)?.msg, 'Đã gác thẻ sang ngày mai', '[G2a-4-16] Bury toast shown');
    assert(committed.cards.get('c_stack_0').srs.buriedUntil > Date.now(), '[G2a-4-17] Bury persisted in DB');
    assert.strictEqual(studyHarness.activeSession._undoStack.length, 1, '[G2a-4-17b] Bury pushes snapshot onto _undoStack');
    assert.strictEqual(studyHarness.activeSession._undoStack[0].actionType, 'bury', '[G2a-4-17c] Bury snapshot records actionType=bury');
    assert.strictEqual(quizUndoBtn.hidden, false, '[G2a-4-17d] Undo button visible after bury');

    await studyHarness.suspendCurrentCard();
    assert.strictEqual(studyHarness.activeSession.cards.length, 0, '[G2a-4-18] suspendCurrentCard removes last card');
    assert.strictEqual(studyHarness._completedCalled, 1, '[G2a-4-19] Completes session when last card is suspended');
    assert.strictEqual(toasts.at(-1)?.msg, 'Đã tạm ẩn thẻ khỏi lịch ôn', '[G2a-4-20] Suspend toast shown');
    assert.strictEqual(committed.cards.get('c_stack_1').srs.suspended, true, '[G2a-4-21] Suspend persisted in DB');
    assert.strictEqual(studyHarness.activeSession._undoStack.length, 2, '[G2a-4-22] Suspend pushes snapshot onto _undoStack');
    assert.strictEqual(studyHarness.activeSession.lastActionSnapshot.actionType, 'suspend', '[G2a-4-23] Suspend snapshot records actionType=suspend');
    assert.strictEqual(completeModalEl.classList.contains('show'), true, '[G2a-4-24] Session complete modal shown after last card suspended');

    // Undo suspend -> closes session complete modal, re-inserts card at removedIndex, rolls back DB
    const undoSuspOk = await studyHarness.undoLastStudyAction();
    assert.strictEqual(undoSuspOk, true, '[G2a-4-25] Undo suspend succeeds');
    assert.strictEqual(completeModalEl.classList.contains('show'), false, '[G2a-4-26] Undo suspend closes session complete modal');
    assert.deepStrictEqual(studyHarness.activeSession.cards.map((c) => c.id), ['c_stack_1'], '[G2a-4-27] Undo suspend re-inserts card at removedIndex');
    assert.strictEqual(studyHarness.activeSession.currentIndex, 0, '[G2a-4-28] Undo suspend restores currentIndex');
    assert.strictEqual(Boolean(committed.cards.get('c_stack_1').srs.suspended), false, '[G2a-4-29] Undo suspend persists SRS rollback to DB');
    assert.strictEqual(toasts.at(-1)?.msg, 'Đã hoàn tác tạm ẩn thẻ', '[G2a-4-30] Undo suspend toast shown');

    // Undo bury -> re-inserts c_stack_0 at index 0 before c_stack_1, rolls back buriedUntil in DB
    const undoBuryOk = await studyHarness.undoLastStudyAction();
    assert.strictEqual(undoBuryOk, true, '[G2a-4-31] Undo bury succeeds');
    assert.deepStrictEqual(studyHarness.activeSession.cards.map((c) => c.id), ['c_stack_0', 'c_stack_1'], '[G2a-4-32] Undo bury re-inserts card at removedIndex=0');
    assert.strictEqual(studyHarness.activeSession.currentIndex, 0, '[G2a-4-33] Undo bury restores currentIndex=0');
    assert.strictEqual(committed.cards.get('c_stack_0').srs.buriedUntil, undefined, '[G2a-4-34] Undo bury persists buriedUntil rollback to DB');
    assert.strictEqual(toasts.at(-1)?.msg, 'Đã hoàn tác gác thẻ', '[G2a-4-35] Undo bury toast shown');
    assert.strictEqual(quizUndoBtn.hidden, true, '[G2a-4-36] Undo button hides once stack is drained');
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
    global.localStorage = prevLS;
    global.SRS = prevSRS;
    global.sounds = prevSounds;
  }
});

test('[Wave G2a-5] Bank Leech/Suspended filters, badge rendering, 1-click suspend, SW v4.24.0 & CSS hygiene', async () => {
  const prevDoc = global.document;
  const prevDb = global.db;
  const prevSRS = global.SRS;

  try {
    global.SRS = SRS;
    const { inst, committed } = createTransactionalIdb();
    global.db = inst;

    const leechCard = {
      id: 'c_leech',
      deckId: 'd1',
      question: 'Hard leech question?',
      options: ['A. 1', 'B. 2'],
      answerIndex: 0,
      srs: { repetition: 0, interval: 0, easeFactor: 1.4, lapses: 6, isLeech: true, suspended: false, state: 'learning' }
    };
    const suspCard = {
      id: 'c_susp',
      deckId: 'd1',
      question: 'Suspended question?',
      options: ['A. 1', 'B. 2'],
      answerIndex: 1,
      srs: { repetition: 2, interval: 10, easeFactor: 2.5, lapses: 1, isLeech: false, suspended: true, state: 'review' }
    };
    await inst.saveCardsBatch([leechCard, suspCard]);

    const toasts = [];
    const bankHarness = {
      ...richTextModule,
      ...bankModule,
      bankFilters: {
        search: '', deckId: '', topic: '', difficulty: '', source: '',
        bookmarkOnly: false, flagOnly: false, reviewOnly: false,
        leechOnly: false, suspendedOnly: false, cramPreset: false
      },
      currentFilteredBankCards: [leechCard, suspCard],
      showToast(msg) { toasts.push(msg); },
      markDbDirty() {},
      getCorrectOptionIndex: (c) => c.answerIndex || 0,
      getCardReviewReasons: () => [],
      isCardNeedsReview: () => false,
      normalizeDifficulty: () => 'medium',
      getMonoSvg: (n) => `<svg data-icon="${n}"></svg>`,
      renderCardImagesHtml: () => '',
      renderMissingImageBadgeHtml: () => '',
      isWideMatrixOrTableOption: () => false,
      getCardRawOptionAt: (c, i) => c.options[i],
      cleanOptionText: (t, i) => ({ letter: String.fromCharCode(65 + i), cleanText: String(t).replace(/^[A-D]\.\s*/, '') })
    };

    const leechHtml = bankHarness.renderQuestionBankCardItem(leechCard, { d1: 'Deck 1' }, () => false, () => false);
    assert(leechHtml.includes('badge-leech') && leechHtml.includes('Hay quên ×6'), '[G2a-5-1] Renders Hay quên ×6 badge for leech card');
    assert(leechHtml.includes('data-action="toggle-bank-card-suspend"') && leechHtml.includes('>Tạm ẩn<'), '[G2a-5-2] Renders Tạm ẩn button');

    const suspHtml = bankHarness.renderQuestionBankCardItem(suspCard, { d1: 'Deck 1' }, () => false, () => false);
    assert(suspHtml.includes('badge-suspended') && suspHtml.includes('Tạm ẩn'), '[G2a-5-3] Renders Tạm ẩn badge for suspended card');
    assert(suspHtml.includes('is-suspended') && suspHtml.includes('>Hiện lại<'), '[G2a-5-4] Suspended card shows Hiện lại button');

    // DOM-less mock for toggleBankCardSuspend & quick-filter pills
    const srcLabel = makeMockEl('span', 'bank-source-dropdown-label');
    const bankListEl = makeMockEl('div', 'bank-cards-list');
    const leechCountEl = makeMockEl('span', 'bank-leech-count');
    const suspCountEl = makeMockEl('span', 'bank-suspended-count');
    suspCountEl.textContent = '1';
    const bookmarkPillBtn = makeMockEl('button', 'bank-filter-bookmark');
    const flagPillBtn = makeMockEl('button', 'bank-filter-flag');
    const leechPillBtn = makeMockEl('button', 'bank-filter-leech');
    const suspPillBtn = makeMockEl('button', 'bank-filter-suspended');
    bankListEl.appendChild = () => {};
    bankListEl.insertBefore = () => {};
    const els = new Map([
      ['bank-source-dropdown-label', srcLabel],
      ['bank-cards-list', bankListEl],
      ['bank-leech-count', leechCountEl],
      ['bank-suspended-count', suspCountEl],
      ['bank-filter-bookmark', bookmarkPillBtn],
      ['bank-filter-flag', flagPillBtn],
      ['bank-filter-leech', leechPillBtn],
      ['bank-filter-suspended', suspPillBtn]
    ]);
    global.document = {
      documentElement: { getAttribute: () => 'default' },
      body: makeMockEl('body'),
      getElementById: (id) => els.get(id) || null,
      createElement: (tag) => ({ ...makeMockEl(tag), children: [] }),
      createDocumentFragment: () => ({ children: [], appendChild(c) { this.children.push(c); return c; } }),
      querySelector: () => null,
      querySelectorAll: () => []
    };

    const nextSusp = await bankHarness.toggleBankCardSuspend('c_leech');
    assert.strictEqual(nextSusp, true, '[G2a-5-5] toggleBankCardSuspend suspends card');
    assert.strictEqual(committed.cards.get('c_leech').srs.suspended, true, '[G2a-5-6] DB reflects suspended=true');
    assert.strictEqual(String(suspCountEl.textContent), '2', '[G2a-5-6b] Live suspended pill count increments on suspend');

    // Filter via quick-filter pills ('leech' and 'suspended')
    bankHarness.closeAllCyberDropdowns = () => {};
    bankHarness.getAllDecksCached = async () => [{ id: 'd1', name: 'Deck 1', subjectId: 'subj_unassigned' }];
    bankHarness.renderBankSubjectQuickbar = () => {};
    bankHarness.renderEmptyState = () => '';
    bankHarness.observeUnrevealedItems = () => {};
    bankHarness.refreshMath = () => {};
    await bankHarness.toggleBankFilter('leech');
    assert.deepStrictEqual(bankHarness.currentFilteredBankCards.map((c) => c.id), ['c_leech'], '[G2a-5-7] Bank leech pill returns only leech cards');
    assert.strictEqual(String(leechCountEl.textContent), '1', '[G2a-5-7b] bank-leech-count reflects live count');
    assert.strictEqual(leechPillBtn.classList.contains('active'), true, '[G2a-5-7c] Leech pill toggles active state');

    await bankHarness.toggleBankFilter('leech');
    await bankHarness.toggleBankFilter('suspended');
    assert.deepStrictEqual(bankHarness.currentFilteredBankCards.map((c) => c.id).sort(), ['c_leech', 'c_susp'], '[G2a-5-8] Bank suspended pill returns suspended cards');
    assert.strictEqual(String(suspCountEl.textContent), '2', '[G2a-5-8b] bank-suspended-count reflects live count');
    assert.strictEqual(suspPillBtn.classList.contains('active'), true, '[G2a-5-8c] Suspended pill toggles active state');

    await bankHarness.toggleBankFilter('bookmark');
    assert.strictEqual(bookmarkPillBtn.classList.contains('active'), true, '[G2a-5-8g] Bookmark pill toggles active');
    assert.strictEqual(bookmarkPillBtn.classList.contains('btn-primary'), false, '[G2a-5-8h] Bookmark pill omits btn-primary');
    assert.strictEqual(bookmarkPillBtn.getAttribute('aria-pressed'), 'true', '[G2a-5-8i] Bookmark pill sets aria-pressed=true');

    await bankHarness.toggleBankFilter('flag');
    assert.strictEqual(flagPillBtn.classList.contains('active'), true, '[G2a-5-8j] Flag pill toggles active');
    assert.strictEqual(flagPillBtn.classList.contains('btn-primary'), false, '[G2a-5-8k] Flag pill omits btn-primary');
    assert.strictEqual(flagPillBtn.getAttribute('aria-pressed'), 'true', '[G2a-5-8l] Flag pill sets aria-pressed=true');

    await bankHarness.resetBankFilters();
    assert.strictEqual(bankHarness.bankFilters.leechOnly, false, '[G2a-5-8d] resetBankFilters clears leechOnly');
    assert.strictEqual(bankHarness.bankFilters.suspendedOnly, false, '[G2a-5-8e] resetBankFilters clears suspendedOnly');
    assert.strictEqual(suspPillBtn.classList.contains('active'), false, '[G2a-5-8f] resetBankFilters removes active class on suspended pill');
    assert.strictEqual(bookmarkPillBtn.classList.contains('active'), false, '[G2a-5-8m] resetBankFilters removes active class on bookmark pill');
    assert.strictEqual(bookmarkPillBtn.getAttribute('aria-pressed'), 'false', '[G2a-5-8n] resetBankFilters resets bookmark aria-pressed=false');
    assert.strictEqual(flagPillBtn.classList.contains('active'), false, '[G2a-5-8o] resetBankFilters removes active class on flag pill');
    assert.strictEqual(flagPillBtn.getAttribute('aria-pressed'), 'false', '[G2a-5-8p] resetBankFilters resets flag aria-pressed=false');

    // Static checks: sw.js version, HTML options/buttons, CSS no !important on new rules, zero runtime deps
    const swPath = path.join(ROOT_DIR, 'sw.js');
    delete require.cache[require.resolve(swPath)];
    const { CACHE_VERSION_PREFIX } = require(swPath);
    assert.match(CACHE_VERSION_PREFIX, /^tinhminhlakey-v4\.(2[4-9]|[3-9][0-9])\.[0-9]+$/, '[G2a-5-9] sw.js is tinhminhlakey-v4.24.0 or newer');

    const indexHtml = readProjectFile('index.html');
    assert(
      !indexHtml.includes('data-source="leech"') &&
      !indexHtml.includes('data-source="suspended"') &&
      !indexHtml.includes('<option value="leech">') &&
      !indexHtml.includes('<option value="suspended">'),
      '[G2a-5-10] #bank-source-filter and dropdown exclude leech & suspended'
    );
    assert(
      indexHtml.includes('id="bank-filter-leech"') &&
      indexHtml.includes('id="bank-leech-count"') &&
      indexHtml.includes('id="bank-filter-suspended"') &&
      indexHtml.includes('id="bank-suspended-count"'),
      '[G2a-5-10b] index.html includes Hay quên & Tạm ẩn quick-filter pills with live count spans'
    );
    assert(indexHtml.includes('id="btn-card-bury"') && indexHtml.includes('id="btn-card-suspend"'), '[G2a-5-11] index.html includes quiz bury/suspend buttons');
    assert(indexHtml.includes('id="btn-flashcard-bury"') && indexHtml.includes('id="btn-flashcard-suspend"'), '[G2a-5-12] index.html includes flashcard bury/suspend buttons');

    const styleCss = readProjectFile('css/style.css');
    const leechRuleIdx = styleCss.indexOf('.badge-leech');
    const suspendedRuleIdx = styleCss.indexOf('.btn-card-action.btn-card-suspend.active-suspend');
    assert(leechRuleIdx !== -1 && suspendedRuleIdx !== -1, '[G2a-5-13] style.css defines Leech & Suspend styles');
    assert(!styleCss.slice(leechRuleIdx, suspendedRuleIdx + 120).includes('!important'), '[G2a-5-14] New Wave G2a CSS rules use zero !important');

    const pkg = JSON.parse(readProjectFile('package.json'));
    assert(!pkg.dependencies, '[G2a-5-15] package.json retains zero runtime dependencies');
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
    global.SRS = prevSRS;
  }
});
