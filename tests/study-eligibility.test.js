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
    contains(c) { return set.has(c); },
    toArray() { return Array.from(set); }
  };
}

function makeStyle() {
  const map = new Map();
  return {
    setProperty(k, v) { map.set(k, String(v)); },
    removeProperty(k) { map.delete(k); },
    getPropertyValue(k) { return map.get(k) || ''; },
    get display() { return map.get('display') || ''; },
    set display(v) { if (v === '' || v === null || v === undefined) map.delete('display'); else map.set('display', String(v)); },
    get width() { return map.get('width') || ''; },
    set width(v) { map.set('width', String(v)); }
  };
}

function makeEl(id = '', initialHidden = false) {
  return {
    id,
    hidden: initialHidden,
    disabled: false,
    textContent: '',
    innerHTML: '',
    title: '',
    dataset: {},
    style: makeStyle(),
    classList: makeClassList(initialHidden ? ['is-hidden'] : []),
    setAttribute() {},
    removeAttribute() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild() {},
    focus() {}
  };
}

function setupMockDom() {
  const ids = [
    'study-session-title',
    'study-counter',
    'study-progress-fill',
    'btn-toggle-blind',
    'study-cram-badge',
    'study-cram-badge-text',
    'study-quiz-area',
    'study-flashcard-area',
    'study-nothing-due-state',
    'study-nothing-due-title',
    'study-nothing-due-desc',
    'study-nothing-due-meta',
    'btn-nothing-due-practice',
    'btn-nothing-due-back',
    'btn-quiz-undo',
    'btn-flashcard-undo',
    'quiz-options-container',
    'session-restore-banner'
  ];
  const els = new Map(ids.map((id) => [id, makeEl(id, id === 'study-nothing-due-state')]));
  const doc = {
    body: { classList: makeClassList(), style: makeStyle() },
    documentElement: { setAttribute() {}, classList: makeClassList() },
    activeElement: null,
    getElementById: (id) => els.get(id) || null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
  const win = { scrollTo() {}, matchMedia: () => ({ matches: true }) };
  return { els, doc, win };
}

function createMemoryLocalStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
    _store: store
  };
}

test('[Wave H2-1] startSession & startSubjectSession show nothing-due state without falling back to full pool or writing scheduler/counters', async () => {
  const { App } = require(path.join(ROOT_DIR, 'js/app.js'));
  const { inst: dbInst, committed } = createTransactionalIdb();
  const { els, doc, win } = setupMockDom();
  const prevDoc = global.document;
  const prevWin = global.window;
  const prevDb = global.db;
  const prevLS = global.localStorage;
  const fakeLS = createMemoryLocalStorage();

  const now = Date.now();
  const tomorrow = now + 24 * 60 * 60 * 1000;

  try {
    global.document = doc;
    global.window = win;
    global.db = dbInst;
    global.localStorage = fakeLS;

    await dbInst.saveSubject({ id: 'subj_math', name: 'Toán' });
    await dbInst.saveDeck({ id: 'deck_1', name: 'Đại số', subjectId: 'subj_math' });

    const cards = [
      {
        id: 'c_cap_new',
        deckId: 'deck_1',
        subjectId: 'subj_math',
        question: 'Thẻ mới bị chặn bởi cap',
        options: ['A. 1', 'B. 2'],
        answerIndex: 0,
        srs: { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: null, state: 'new' },
        stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null }
      },
      {
        id: 'c_future',
        deckId: 'deck_1',
        subjectId: 'subj_math',
        question: 'Thẻ đến hạn tương lai',
        options: ['A. 1', 'B. 2'],
        answerIndex: 0,
        srs: { repetition: 2, interval: 3, easeFactor: 2.5, dueDate: tomorrow, state: 'review' },
        stats: { reviewsCount: 2, correctCount: 2, incorrectCount: 0, lastReviewed: now - 3600000 }
      },
      {
        id: 'c_buried',
        deckId: 'deck_1',
        subjectId: 'subj_math',
        question: 'Thẻ đang gác sang mai',
        options: ['A. 1', 'B. 2'],
        answerIndex: 0,
        srs: { repetition: 1, interval: 1, easeFactor: 2.5, dueDate: now - 1000, state: 'review', buriedUntil: tomorrow },
        stats: { reviewsCount: 1, correctCount: 1, incorrectCount: 0, lastReviewed: now - 3600000 }
      },
      {
        id: 'c_suspended',
        deckId: 'deck_1',
        subjectId: 'subj_math',
        question: 'Thẻ đang tạm ẩn',
        options: ['A. 1', 'B. 2'],
        answerIndex: 0,
        srs: { repetition: 1, interval: 1, easeFactor: 2.5, dueDate: now - 1000, state: 'review', suspended: true },
        stats: { reviewsCount: 1, correctCount: 1, incorrectCount: 0, lastReviewed: now - 3600000 }
      }
    ];
    for (const c of cards) await dbInst.saveCard(c);

    const beforeSrsJson = JSON.stringify(cards.map((c) => committed.cards.get(c.id).srs));
    const saveCardSpy = dbInst.saveCard.bind(dbInst);
    let cardWrites = 0;
    let logWrites = 0;
    dbInst.saveCard = async (...args) => { cardWrites++; return saveCardSpy(...args); };
    const logSpy = dbInst.logReview.bind(dbInst);
    dbInst.logReview = async (...args) => { logWrites++; return logSpy(...args); };

    const toasts = [];
    const Harness = Object.assign(Object.create(null), App, {
      currentView: 'dashboard',
      activeSession: null,
      cramModeEnabled: false,
      showToast(msg, type) { toasts.push({ msg, type }); },
      renderActiveStudyCard() {}
    });

    // Enforce daily new-card cap = 1 and already studied = 1 today for subj_math
    const todayKey = Harness._getLocalDateKey ? Harness._getLocalDateKey(new Date()) : (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    })();
    fakeLS.setItem('tinhminh_new_cards_per_day', '1');
    fakeLS.setItem('tinhminh_new_studied_today', JSON.stringify({ date: todayKey, count: 1, bySubject: { subj_math: 1 } }));
    const counterBefore = fakeLS.getItem('tinhminh_new_studied_today');

    const resDeck = await Harness.startSession('deck_1', 'srs');
    assert.strictEqual(resDeck?.nothingDue, true, 'startSession returns nothingDue state');
    assert.strictEqual(resDeck.reason, 'daily_cap', 'Identifies daily_cap reason');
    assert.strictEqual(Harness.activeSession, null, 'Does NOT fall back into an SRS activeSession');
    assert.strictEqual(els.get('study-nothing-due-state').hidden, false, 'Nothing-due UI panel becomes visible');
    assert.strictEqual(els.get('btn-nothing-due-practice').hidden, false, 'Optional Practice launch button visible');
    assert.strictEqual(cardWrites, 0, 'Zero card writes on nothing-due deck start');
    assert.strictEqual(logWrites, 0, 'Zero log writes on nothing-due deck start');
    assert.strictEqual(fakeLS.getItem('tinhminh_new_studied_today'), counterBefore, 'Daily new-card counter untouched');

    const resSubj = await Harness.startSubjectSession('subj_math', 'srs');
    assert.strictEqual(resSubj?.nothingDue, true, 'startSubjectSession returns nothingDue state');
    assert.strictEqual(Harness.activeSession, null, 'startSubjectSession does NOT fall back to full subject pool');
    assert.strictEqual(cardWrites, 0, 'Zero card writes on nothing-due subject start');
    assert.strictEqual(logWrites, 0, 'Zero log writes on nothing-due subject start');
    assert.strictEqual(fakeLS.getItem('tinhminh_new_studied_today'), counterBefore, 'Daily new-card counter untouched after subject start');

    // Buried / suspended only case (remove cap & new card & future card)
    await dbInst.deleteCard('c_cap_new');
    await dbInst.deleteCard('c_future');
    const resHidden = await Harness.startSession('deck_1', 'srs');
    assert.strictEqual(resHidden?.nothingDue, true, 'Buried/suspended only still returns nothingDue');
    assert.strictEqual(resHidden.reason, 'buried_suspended', 'Identifies buried_suspended reason');
    assert.strictEqual(Harness.activeSession, null, 'Still no SRS fallback');

    // Optional practice from nothing-due launches isolated non-SRS session
    const practiceSession = await Harness.startPracticeFromNothingDue();
    assert(practiceSession && practiceSession.cramMode === true && practiceSession.srsIsolated === true,
      'Optional Practice launches isolated non-SRS cram session');
    const targetCard = practiceSession.cards[0];
    const srsSnapshot = JSON.stringify(targetCard.srs);
    await Harness._applyStudyAnswerPersistence(practiceSession, targetCard, {
      isCorrect: true,
      rating: 3,
      mode: 'free',
      awaitDb: true
    });
    assert.strictEqual(JSON.stringify(committed.cards.get(targetCard.id).srs), srsSnapshot,
      'Optional Practice keeps SRS schedule untouched');
    assert.strictEqual(fakeLS.getItem('tinhminh_new_studied_today'), counterBefore,
      'Optional Practice leaves daily new-card counter untouched');

    // Re-add due learning card within 15-min learn-ahead window -> positive control
    const learningCard = {
      id: 'c_learning_due',
      deckId: 'deck_1',
      subjectId: 'subj_math',
      question: 'Thẻ learning trong cửa sổ 15 phút',
      options: ['A. 1', 'B. 2'],
      answerIndex: 0,
      srs: { repetition: 0, interval: 0, easeFactor: 2.5, dueDate: now + 10 * 60 * 1000, state: 'learning' },
      stats: { reviewsCount: 1, correctCount: 0, incorrectCount: 1, lastReviewed: now - 60000 }
    };
    await dbInst.saveCard(learningCard);
    const activeSrs = await Harness.startSession('deck_1', 'srs');
    assert(activeSrs && activeSrs.mode === 'srs' && activeSrs.cards.length === 1 && activeSrs.cards[0].id === 'c_learning_due',
      'Positive control: due learning card within 15-min window starts SRS session');
    assert.strictEqual(els.get('study-nothing-due-state').hidden, true, 'Nothing-due panel hidden when SRS session starts');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.db = prevDb;
    global.localStorage = prevLS;
  }
});
