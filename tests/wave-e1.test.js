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
const { App } = require(path.join(ROOT_DIR, 'js/app.js'));
const {
  LIGHTBOX_MIN_SCALE,
  LIGHTBOX_MAX_SCALE,
  LIGHTBOX_TOGGLE_SCALE,
  LIGHTBOX_AUTOFIT_MAX_UP,
  LIGHTBOX_SMOOTH_TAU,
  computeLightboxAutoFit,
  clampLightboxPan,
  computeCursorAnchoredZoom
} = require(path.join(ROOT_DIR, 'js/modules/media.js'));
const {
  ARRIVE_EASING,
  WHEEL_GLIDE_TAU,
  WHEEL_NOTCH_PX,
  normalizeWheelGlideDelta,
  accumulateWheelGlide,
  stepWheelGlide
} = require(path.join(ROOT_DIR, 'js/modules/arrive.js'));

const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] wave-e1.test.js: ${tracker.getCount()}`);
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
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    focus() {},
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

test('[Wave E1-R1] SM-2 in-session requeue on AGAIN, 15m learn-ahead & GOOD EF recovery', async () => {
  // 1. SRS GOOD easeFactor recovery once rep >= 2, preserving EF >= 1.3 floor
  const lowEf = SRS.calculateNext({ repetition: 1, interval: 1, easeFactor: 1.3, state: 'review' }, 3);
  assert.strictEqual(lowEf.easeFactor, 1.3, '[E1-R1-1] GOOD with rep < 2 keeps EF at 1.3');
  assert.strictEqual(lowEf.repetition, 2, '[E1-R1-2] rep increments to 2');

  const recovered1 = SRS.calculateNext(lowEf, 3);
  assert.strictEqual(recovered1.easeFactor, 1.35, '[E1-R1-3] GOOD with rep >= 2 recovers EF by +0.05');
  const capped = SRS.calculateNext({ repetition: 5, interval: 20, easeFactor: 2.48, state: 'review' }, 3);
  assert.strictEqual(capped.easeFactor, 2.5, '[E1-R1-4] GOOD recovery caps EF at 2.5');
  const alreadyHigh = SRS.calculateNext({ repetition: 5, interval: 20, easeFactor: 2.7, state: 'mastered' }, 3);
  assert.strictEqual(alreadyHigh.easeFactor, 2.7, '[E1-R1-5] GOOD leaves EF >= 2.5 unchanged');

  const floorCheck = SRS.calculateNext({ repetition: 3, interval: 10, easeFactor: 1.3, state: 'review' }, 1);
  assert.strictEqual(floorCheck.easeFactor, 1.3, '[E1-R1-6] AGAIN preserves EF >= 1.3 floor');
  assert.strictEqual(floorCheck.state, 'learning', '[E1-R1-7] AGAIN transitions to learning state');

  // 2. db.getDueCards() 15-min learn-ahead window
  const { inst } = createTransactionalIdb();
  const now = Date.now();
  await inst.saveCardsBatch([
    { id: 'due_new', deckId: 'd1', question: 'New', srs: { state: 'new', dueDate: null } },
    { id: 'due_learn_10m', deckId: 'd1', question: 'Learn 10m', srs: { state: 'learning', dueDate: now + 10 * 60 * 1000 } },
    { id: 'due_learn_20m', deckId: 'd1', question: 'Learn 20m', srs: { state: 'learning', dueDate: now + 20 * 60 * 1000 } },
    { id: 'due_rev_future', deckId: 'd1', question: 'Review 10m', srs: { state: 'review', dueDate: now + 10 * 60 * 1000 } },
    { id: 'due_rev_past', deckId: 'd1', question: 'Review past', srs: { state: 'review', dueDate: now - 1000 } }
  ]);

  const dueIds = (await inst.getDueCards('d1')).map(c => c.id).sort();
  assert.deepStrictEqual(dueIds, ['due_learn_10m', 'due_new', 'due_rev_past'],
    '[E1-R1-8] getDueCards includes learning cards within 15m learnAheadMs while excluding >15m and future review cards');

  const dueZeroAhead = (await inst.getDueCards('d1', null, 0)).map(c => c.id).sort();
  assert.deepStrictEqual(dueZeroAhead, ['due_new', 'due_rev_past'],
    '[E1-R1-9] getDueCards respects explicit learnAheadMs = 0');

  // 3. In-session SM-2 requeue on AGAIN + index shifting + graduation on later GOOD
  const prevDoc = global.document;
  const prevDb = global.db;
  const prevSRS = global.SRS;
  const prevSounds = global.sounds;
  try {
    const counterEl = makeMockElement('span', 'study-counter');
    global.document = {
      body: makeMockElement('body'),
      getElementById: (id) => (id === 'study-counter' ? counterEl : null),
      querySelector: () => null,
      querySelectorAll: () => []
    };
    global.SRS = SRS;
    global.sounds = { playCorrect() {}, playIncorrect() {}, playFlip() {}, playFanfare() {} };
    const saved = [];
    global.db = {
      saveCard: async (c) => saved.push({ id: c.id, state: c.srs.state, rep: c.srs.repetition }),
      logReview: async () => {}
    };

    const toasts = [];
    const harness = Object.assign(Object.create(null), App, {
      clearPerQuestionTimer() {},
      saveActiveSessionState() {},
      showToast: (msg, type) => toasts.push({ msg, type })
    });

    const c1 = { id: 'c1', deckId: 'd1', question: 'Q1', options: ['A', 'B'], answerIndex: 0, srs: { repetition: 1, interval: 1, easeFactor: 2.5, state: 'review' }, stats: {} };
    const c2 = { id: 'c2', deckId: 'd1', question: 'Q2', options: ['A', 'B'], answerIndex: 0, srs: { repetition: 0, interval: 0, easeFactor: 2.5, state: 'new' }, stats: {} };
    const c3 = { id: 'c3', deckId: 'd1', question: 'Q3', options: ['A', 'B'], answerIndex: 0, srs: { repetition: 0, interval: 0, easeFactor: 2.5, state: 'new' }, stats: {} };
    const c4 = { id: 'c4', deckId: 'd1', question: 'Q4', options: ['A', 'B'], answerIndex: 0, srs: { repetition: 0, interval: 0, easeFactor: 2.5, state: 'new' }, stats: {} };

    harness.activeSession = {
      mode: 'srs',
      cramMode: false,
      cards: [c1, c2, c3, c4],
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      userAnswers: { 3: { selectedIdx: 0, isCorrect: true } },
      cardShuffledOptions: { 3: [{ text: 'A', isCorrect: true }] },
      flashcardHistory: { 3: 3 },
      answeredList: []
    };

    await harness.handleQuizAnswer(1, 0, c1, [{ isCorrect: true }, { isCorrect: false }]);
    assert.strictEqual(harness.activeSession.cards.length, 5, '[E1-R1-10] SM-2 AGAIN requeues missed card into active session');
    assert.strictEqual(harness.activeSession.cards[3].id, 'c1', '[E1-R1-11] Requeued card inserted at curIdx + 3');
    assert(harness.activeSession.userAnswers[4]?.isCorrect === true && harness.activeSession.userAnswers[3] === undefined,
      '[E1-R1-12] userAnswers indices >= insertAt shifted by +1');
    assert(harness.activeSession.cardShuffledOptions[4] && harness.activeSession.flashcardHistory[4] === 3,
      '[E1-R1-13] cardShuffledOptions & flashcardHistory indices >= insertAt shifted by +1');
    assert(toasts.some(t => t.msg.includes('Câu sai sẽ lặp lại')), '[E1-R1-14] Shows SM-2 requeue toast');

    // Answer requeued c1 correctly at index 3 -> graduates to review & session mastery
    harness.activeSession.currentIndex = 3;
    await harness.handleQuizAnswer(0, 0, c1, [{ isCorrect: true }, { isCorrect: false }]);
    assert.strictEqual(c1.srs.state, 'review', '[E1-R1-15] Correct recall on requeued card graduates card.srs.state to review');
    assert.strictEqual(c1.srs.repetition, 1, '[E1-R1-16] Graduated card repetition updates to 1');
    assert(harness.activeSession.srsMasteredIds.includes('c1'), '[E1-R1-17] Requeued card marked mastered in session');
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
    global.SRS = prevSRS;
    global.sounds = prevSounds;
  }
});

test('[Wave E1-R2] Exam stats/logs, Flagging, Confirm Submit, Review UI, Retry Wrong, Auto-Save & beforeunload', async () => {
  const prevDoc = global.document;
  const prevWin = global.window;
  const prevDb = global.db;
  const prevSounds = global.sounds;

  try {
    const els = new Map();
    const getOrCreate = (id, tag = 'div') => {
      if (!els.has(id)) els.set(id, makeMockElement(tag, id));
      return els.get(id);
    };
    ['exam-palette-bar', 'exam-single-card-wrap', 'exam-all-questions-wrap', 'btn-exam-header-submit',
      'exam-q-counter', 'exam-q-text', 'exam-q-image-wrap', 'exam-options-container', 'exam-numeric-container',
      'exam-numeric-input', 'btn-exam-prev', 'btn-exam-next', 'btn-exam-flag', 'btn-exam-flag-label',
      'exam-single-flag-hint', 'exam-timer-display', 'exam-all-questions-list', 'exam-review-section',
      'exam-review-list', 'exam-review-count-all', 'exam-review-count-wrong', 'exam-review-count-flagged',
      'btn-exam-retry-wrong', 'btn-exam-open-review', 'btn-exam-review-retry', 'exam-review-score', 'modal-session-complete', 'complete-correct-ratio', 'complete-message',
      'result-battery-fill', 'result-battery-pct', 'result-battery-badge', 'result-battery-container',
      'result-battery-segments', 'session-restore-banner'
    ].forEach(id => getOrCreate(id));

    const modalBox = makeMockElement('div');
    const reviewTabs = [
      Object.assign(makeMockElement('button'), { dataset: { filter: 'all' } }),
      Object.assign(makeMockElement('button'), { dataset: { filter: 'incorrect' } }),
      Object.assign(makeMockElement('button'), { dataset: { filter: 'flagged' } })
    ];
    els.get('exam-review-section').querySelectorAll = (sel) => (sel === '.exam-review-tab' ? reviewTabs : []);

    const winListeners = new Map();
    global.window = {
      scrollTo() {},
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, new Set());
        winListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        winListeners.get(type)?.delete(fn);
      }
    };

    global.document = {
      body: makeMockElement('body'),
      getElementById: (id) => els.get(id) || null,
      querySelector: (sel) => (sel === '#modal-session-complete .modal-box' ? modalBox : null),
      querySelectorAll: () => [],
      createElement: (tag) => makeMockElement(tag)
    };
    global.sounds = { playCorrect() {}, playIncorrect() {}, playFlip() {}, playFanfare() {} };

    const savedCards = [];
    const loggedReviews = [];
    const metaStore = new Map();
    const initialSrs = { repetition: 2, interval: 7, easeFactor: 2.5, dueDate: 1900000000000, state: 'review' };
    const ec1 = {
      id: 'ec1',
      deckId: 'd1',
      question: 'Tính $1+1$?',
      options: ['A. 2', 'B. 3'],
      answerIndex: 0,
      explanation: 'Vì $1+1=2$',
      srs: { ...initialSrs },
      stats: { reviewsCount: 1, correctCount: 1, incorrectCount: 0, lastReviewed: 100 }
    };
    const ec2 = {
      id: 'ec2',
      deckId: 'd1',
      type: 'numeric',
      question: 'Giá trị 1/2?',
      correct_answer: '0.5',
      explanation: '1/2 = 0.5',
      srs: { ...initialSrs },
      stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null }
    };
    const ec3 = {
      id: 'ec3',
      deckId: 'd1',
      question: 'Bỏ trống',
      options: ['A. 1', 'B. 2'],
      answerIndex: 0,
      srs: { ...initialSrs },
      stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0, lastReviewed: null }
    };
    const cardMap = new Map([['ec1', ec1], ['ec2', ec2], ['ec3', ec3]]);

    global.db = {
      getCard: async (id) => cardMap.get(id),
      saveCard: async (c) => savedCards.push(c.id),
      logReview: async (r) => loggedReviews.push(r),
      setMeta: async (k, v) => metaStore.set(k, v),
      getMeta: async (k, d) => (metaStore.has(k) ? metaStore.get(k) : d)
    };

    const confirmDialogs = [];
    let confirmReturn = false;
    let navTarget = null;

    const harness = Object.assign(Object.create(null), App, {
      currentView: 'exam',
      clearPerQuestionTimer() {},
      markDbDirty() {},
      animateCompletionBattery() {},
      showToast() {},
      navigateTo(v) { navTarget = v; this.currentView = v; },
      openConfirmDialog: async (opts) => {
        confirmDialogs.push(opts);
        return confirmReturn;
      }
    });

    try {
      harness.activeSession = {
      mode: 'exam',
      displayMode: 'single',
      examLayout: 'single',
      cards: [ec1, ec2, ec3],
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      timeLimitMinutes: 10,
      timerEnabled: true,
      timeRemainingSec: 325,
      userAnswers: { 0: 0, 1: '<script>99</script>' },
      cardShuffledOptions: {
        0: [{ text: 'A. 2', origIdx: 0, isCorrect: true }, { text: 'B. 3', origIdx: 1, isCorrect: false }]
      },
      flaggedIndices: new Set(),
      answeredList: [],
      submitted: false
    };

    harness.initExamSession();
    assert.strictEqual(winListeners.get('beforeunload')?.size, 1, '[E1-R2-1] beforeunload attached for active exam');

    // Toggle flag on q 1 & verify palette + single UI + auto-save
    harness.activeSession.currentIndex = 1;
    harness.toggleExamQuestionFlag(1);
    assert(harness._isExamQuestionFlagged(harness.activeSession, 1), '[E1-R2-2] Flag toggled on question 1');
    assert(els.get('btn-exam-flag').classList.contains('flagged'), '[E1-R2-3] Single-mode flag button reflects flagged state');

    harness._renderExamPalette(harness.activeSession);
    assert(els.get('exam-palette-bar').innerHTML.includes('exam-palette-btn answered flagged current'),
      '[E1-R2-4] Palette reflects answered + flagged + current classes');

    // Auto-save & restore Exam session
    harness.saveActiveSessionState(true);
    const savedBackup = metaStore.get('activeSessionBackup');
    assert(savedBackup && savedBackup.mode === 'exam' && savedBackup.timerRemaining === 325 &&
      Array.isArray(savedBackup.flaggedIndices) && savedBackup.flaggedIndices.includes(1) &&
      savedBackup.examLayout === 'single' && savedBackup.cardShuffledOptions[0]?.length === 2,
      '[E1-R2-5] saveActiveSessionState persists timerRemaining, flaggedIndices, examLayout & cardShuffledOptions');

    harness.activeSession = null;
    await harness.resumeSavedSession();
    assert(harness.activeSession && harness.activeSession.mode === 'exam' &&
      harness.activeSession.timeRemainingSec === 325 &&
      harness.activeSession.flaggedIndices.has(1) &&
      harness.activeSession.cardShuffledOptions[0]?.[0]?.isCorrect === true,
      '[E1-R2-6] resumeSavedSession restores Exam state cleanly');

    // Last question next button prompts confirmation and aborts on cancel
    harness.activeSession.currentIndex = 2;
    confirmReturn = false;
    await harness.examNextQuestion();
    assert(confirmDialogs.length === 1 && confirmDialogs[0].message.includes('1 câu chưa trả lời'),
      '[E1-R2-7] examNextQuestion prompts in-app confirm dialog with unanswered count');
    assert.strictEqual(harness.activeSession.submitted, false, '[E1-R2-8] Canceling confirm prevents blind submit');

    // Confirm submit -> persists stats + logs for answered cards ONLY, keeps card.srs untouched
    confirmReturn = true;
    await harness.examNextQuestion();
    assert.strictEqual(harness.activeSession.submitted, true, '[E1-R2-9] Confirmed submit completes exam');
    assert.strictEqual(winListeners.get('beforeunload')?.size || 0, 0, '[E1-R2-10] beforeunload detached on exam submit');
    assert.deepStrictEqual(savedCards.sort(), ['ec1', 'ec2'], '[E1-R2-11] Only answered cards saved via db.saveCard');
    assert.strictEqual(loggedReviews.length, 2, '[E1-R2-12] Only answered cards logged via db.logReview');
    assert(loggedReviews.every(r => r.mode === 'exam'), '[E1-R2-13] Review logs record mode: exam');
    assert.deepStrictEqual(ec1.srs, initialSrs, '[E1-R2-14] Exam submission does NOT mutate card.srs');
    assert.strictEqual(ec1.stats.correctCount, 2, '[E1-R2-15] ec1 correctCount incremented');
    assert.strictEqual(ec2.stats.incorrectCount, 1, '[E1-R2-16] ec2 incorrectCount incremented');

    // E1b-R1: compact score popup keeps review out of the modal; CTAs drive the full-screen review
    assert(els.get('exam-review-section').hidden === true && els.get('exam-review-list').innerHTML === '',
      '[E1b-R1-1] Score popup does not render the review list');
    assert(els.get('btn-exam-open-review').hidden === false, '[E1b-R1-2] "Xem lại bài làm" visible after exam submit');
    assert(els.get('btn-exam-retry-wrong').hidden === false, '[E1-R2-18] Ôn ngay các câu vừa sai button visible');

    harness.openExamReview();
    assert(harness.activeSession.reviewMode === true && els.get('exam-review-section').hidden === false,
      '[E1-R2-17] Full-screen exam review section shown in review mode');
    assert(els.get('exam-single-card-wrap').style.display === 'none', '[E1b-R1-3] Question wraps hidden in review mode');
    assert(els.get('exam-review-score').textContent === '1 / 3 đúng', '[E1b-R1-4] Review header shows score badge');
    const paletteHtml = els.get('exam-palette-bar').innerHTML;
    assert(paletteHtml.includes('exam-palette-btn correct"') && paletteHtml.includes('exam-palette-btn wrong flagged"'),
      '[E1b-R1-5] Palette colors correct/wrong and keeps flagged marker');

    const reviewHtml = els.get('exam-review-list').innerHTML;
    assert(!reviewHtml.includes('<script>') && reviewHtml.includes('&lt;script&gt;99&lt;/script&gt;'),
      '[E1-R2-19] User answer HTML-escaped in review list');
    assert(!/on[a-z]+\s*=/i.test(reviewHtml), '[E1-R2-20] Zero inline event handlers in review HTML');
    assert(reviewHtml.includes('exam-review-opt is-correct is-picked') && reviewHtml.includes('<span class="opt-status-icon" aria-hidden="true">✓</span>'),
      '[E1b-R2-1] Review options render ✓ as a dedicated trailing .opt-status-icon');
    assert(!/<div class="quiz-option-text">[^<]*[✓✕]/.test(reviewHtml), '[E1b-R2-2] ✓/✕ never concatenated inside option text');
    assert(reviewHtml.includes('Giải thích') && reviewHtml.includes('id="exam-review-item-2"'),
      '[E1b-R1-6] Full cards carry explanation box and jumpable ids');

    // Filter tabs work
    harness.setExamReviewFilter('incorrect');
    assert.strictEqual(els.get('exam-review-count-wrong').textContent, '2', '[E1-R2-21] Incorrect count includes missed + unanswered');
    assert(!els.get('exam-review-list').innerHTML.includes('Tính $1+1$'), '[E1-R2-22] Incorrect filter hides correct card');
    harness.setExamReviewFilter('flagged');
    assert(els.get('exam-review-list').innerHTML.includes('id="exam-review-item-1"') && !els.get('exam-review-list').innerHTML.includes('id="exam-review-item-0"'),
      '[E1b-R1-7] Flagged tab lists only flagged questions');
    harness.examJumpToQuestion(0);
    assert(els.get('exam-review-list').innerHTML.includes('id="exam-review-item-0"'),
      '[E1b-R1-8] Palette jump to a filtered-out question resets to the full list');

    // Ôn ngay các câu vừa sai launches study session with strictly missed cards
    harness.startRetryWrongFromExam();
    assert.strictEqual(navTarget, 'study', '[E1-R2-23] Retry wrong navigates to study view');
    assert.deepStrictEqual(harness.activeSession.cards.map(c => c.id), ['ec2', 'ec3'],
      '[E1-R2-24] Retry wrong launches strictly missed cards from answeredList');
    } finally {
      if (harness.examTimerInterval) {
        clearInterval(harness.examTimerInterval);
        harness.examTimerInterval = null;
      }
      harness._detachExamBeforeUnload?.();
    }
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.db = prevDb;
    global.sounds = prevSounds;
  }
});

test('[Wave E1-R4 & R5] Local streak, shuffled options restore, mistake graduation, balanced sprint, strict numeric & slim snapshot', async () => {
  const { inst, committed } = createTransactionalIdb();

  // 1. Local timezone updateStreak()
  const day1 = new Date(2026, 11, 10, 0, 15, 0); // 00:15 local time (previous UTC day in +07:00)
  const day2 = new Date(2026, 11, 11, 0, 15, 0);
  const s1 = await inst.updateStreak(day1);
  assert.strictEqual(s1.lastDate, '2026-12-10', '[E1-R4-1] updateStreak uses local YYYY-MM-DD key');
  const s2 = await inst.updateStreak(day2);
  assert.strictEqual(s2.count, 2, '[E1-R4-2] Consecutive local day increments streak');
  assert.strictEqual(s2.lastDate, '2026-12-11', '[E1-R4-3] Local next day updates lastDate');

  // 2. getMistakeCards() graduates mastered mistakes, falls back if none active
  await inst.saveCardsBatch([
    { id: 'm_active', deckId: 'd1', topic: 'A', stats: { incorrectCount: 2, correctCount: 1, lastReviewed: 100 }, srs: { repetition: 0, state: 'learning' } },
    { id: 'm_grad_ratio', deckId: 'd1', topic: 'A', stats: { incorrectCount: 1, correctCount: 3, lastReviewed: 200 }, srs: { repetition: 1, state: 'review' } },
    { id: 'm_grad_rep', deckId: 'd1', topic: 'A', stats: { incorrectCount: 2, correctCount: 2, lastReviewed: 300 }, srs: { repetition: 3, state: 'review' } }
  ]);
  const activeMistakes = await inst.getMistakeCards('d1');
  assert.deepStrictEqual(activeMistakes.map(c => c.id), ['m_active'],
    '[E1-R4-4] getMistakeCards graduates cards mastered by ratio or SRS repetition >= 3');

  // 3. getSprintCards() distributes proportionally across weak topics instead of draining 100% of topic A
  const sprintSeed = [];
  for (let i = 0; i < 6; i++) {
    sprintSeed.push({ id: `sp_a_${i}`, deckId: 'd2', topic: 'TopicA', stats: { reviewsCount: 5, correctCount: 0, incorrectCount: 5 } });
    sprintSeed.push({ id: `sp_b_${i}`, deckId: 'd2', topic: 'TopicB', stats: { reviewsCount: 5, correctCount: 1, incorrectCount: 4 } });
    sprintSeed.push({ id: `sp_c_${i}`, deckId: 'd2', topic: 'TopicC', stats: { reviewsCount: 5, correctCount: 4, incorrectCount: 1 } });
  }
  await inst.saveCardsBatch(sprintSeed);
  const sprintPicked = await inst.getSprintCards(6, 'd2');
  const pickedTopics = new Set(sprintPicked.map(c => c.topic));
  assert.strictEqual(sprintPicked.length, 6, '[E1-R4-5] getSprintCards returns requested count');
  assert(pickedTopics.has('TopicA') && pickedTopics.has('TopicB') && pickedTopics.has('TopicC'),
    '[E1-R4-6] getSprintCards balances across weak topics instead of draining 100% of TopicA');

  // 4. Hardened compareNumericAnswer()
  assert.strictEqual(App.compareNumericAnswer('1/2', '0.5'), true, '[E1-R4-7] Fraction 1/2 matches 0.5');
  assert.strictEqual(App.compareNumericAnswer('1/0', 'Infinity'), false, '[E1-R4-8] Division by zero rejected');
  assert.strictEqual(App.compareNumericAnswer('1/2/3', '0.167'), false, '[E1-R4-9] Chained fraction 1/2/3 rejected');
  assert.strictEqual(App.compareNumericAnswer('1,234.5', '1234.5'), true, '[E1-R4-10] Thousand separator 1,234.5 matches 1234.5');
  assert.strictEqual(App.compareNumericAnswer('3,14', '3.14'), true, '[E1-R4-11] Vietnamese decimal comma 3,14 matches 3.14');
  assert.strictEqual(App.compareNumericAnswer('50%', '0.5'), true, '[E1-R4-12] Percentage 50% matches 0.5');
  assert.strictEqual(App.compareNumericAnswer('0.5', '50%'), true, '[E1-R4-13] Decimal 0.5 matches 50%');
  assert.strictEqual(App.compareNumericAnswer('50%', '50%'), true, '[E1-R4-14] Percentage 50% matches 50%');
  assert.strictEqual(App.compareNumericAnswer('abc123', '123'), false, '[E1-R4-15] Prefix text abc123 rejected');
  assert.strictEqual(App.compareNumericAnswer('123abc', '123'), false, '[E1-R4-16] Trailing text 123abc rejected');
  assert.strictEqual(App.compareNumericAnswer('1,23.4', '123.4'), false, '[E1-R4-17] Malformed separator 1,23.4 rejected');

  // 5. cardShuffledOptions preserved across study saveActiveSessionState & resumeSavedSession
  const prevDb = global.db;
  const prevDoc = global.document;
  try {
    const meta = new Map();
    const restoreCard = { id: 'rc1', deckId: 'd1', question: 'Q', options: ['A', 'B'], answerIndex: 0 };
    global.db = {
      setMeta: async (k, v) => meta.set(k, v),
      getMeta: async (k, d) => (meta.has(k) ? meta.get(k) : d),
      getCard: async (id) => (id === 'rc1' ? restoreCard : null)
    };
    global.document = { getElementById: () => null };
    const stHarness = Object.assign(Object.create(null), App, { navigateTo() {}, showToast() {} });
    const shuffledSample = [{ text: 'B', isCorrect: false }, { text: 'A', isCorrect: true }];
    stHarness.activeSession = {
      mode: 'free',
      deckId: 'd1',
      title: 'Test',
      cards: [restoreCard],
      currentIndex: 0,
      userAnswers: { 0: { selectedIdx: 1, isCorrect: true } },
      cardShuffledOptions: { 0: shuffledSample }
    };
    stHarness.saveActiveSessionState(true);
    stHarness.activeSession = null;
    await stHarness.resumeSavedSession();
    assert.deepStrictEqual(stHarness.activeSession.cardShuffledOptions[0], shuffledSample,
      '[E1-R4-18] cardShuffledOptions restored intact across study session reload');
  } finally {
    global.db = prevDb;
    global.document = prevDoc;
  }

  // 6. Slim createSnapshot() max 2, zero Blob duplication & navigator.storage.persist guard in app.js
  const medA = await inst.putMediaBlob(new Blob(['imgA'], { type: 'image/png' }));
  const medB = await inst.putMediaBlob(new Blob(['imgB'], { type: 'image/png' }));
  await inst.saveCard({ id: 'snap_c1', deckId: 'd1', question: 'S1', images: [`media:${medA}`] });
  await inst.createSnapshot('s1');
  await inst.saveCard({ id: 'snap_c2', deckId: 'd1', question: 'S2', images: [`media:${medB}`] });
  await inst.createSnapshot('s2');
  await inst.deleteCard('snap_c1'); // medA still in s1 & s2 -> preserved
  assert.strictEqual(committed.media.has(medA), true, '[E1-R5-1] deleteCard preserves medA referenced by retained snapshot');
  await inst.createSnapshot('s3'); // caps at 2 (s3, s2) -> s1 evicted; s2 still has snap_c1? Wait: s2 was taken BEFORE deleteCard('snap_c1')!
  const snaps = await inst.getSnapshots();
  assert.strictEqual(snaps.length, 2, '[E1-R5-2] createSnapshot keeps at most 2 rolling snapshots');
  assert(snaps.every(s => !('media' in s) && Array.isArray(s.mediaIds)),
    '[E1-R5-3] Snapshots store mediaIds without duplicating media Blobs');

  // Force eviction of s2 (which still referenced medA) by taking 2 more snapshots without snap_c1
  await inst.createSnapshot('s4');
  await inst.createSnapshot('s5');
  assert.strictEqual(committed.media.has(medA), false,
    '[E1-R5-4] Evicting snapshots past max-2 cap allows gcOrphanedMedia to reclaim unreferenced medA');
  assert.strictEqual(committed.media.has(medB), true,
    '[E1-R5-5] Live media medB remains intact');

  const appSrc = readProjectFile('js/app.js');
  assert(appSrc.includes('navigator.storage') && appSrc.includes('navigator.storage.persist'),
    '[E1-R5-6] App.init requests navigator.storage.persist() best-effort');
});

test('[Wave E1-Constraints] CSS @layer, !important <= 67, zero magic z-index, zero ) :, zero native dialogs', () => {
  const styleCss = readProjectFile('css/style.css');
  const themeCss = readProjectFile('css/theme.css');
  const examJs = readProjectFile('js/modules/exam.js');
  const studyJs = readProjectFile('js/modules/study.js');
  const html = readProjectFile('index.html');

  const totalImportant = (themeCss.match(/!important/g) || []).length + (styleCss.match(/!important/g) || []).length;
  assert(totalImportant <= 67, `[E1-CSS-1] Total !important stays <= 67 (actual: ${totalImportant})`);
  assert(!/z-index\s*:\s*(?:999|[1-9]\d{3,})/.test(styleCss), '[E1-CSS-2] Zero z-index >= 999 in style.css');
  assert(!/transition\s*:[^;]*\ball\b/i.test(styleCss), '[E1-CSS-3] Zero transition: all in style.css');
  assert(!/\)\s+:[a-zA-Z]/.test(styleCss), '[E1-CSS-4] Zero minifier-unsafe ") :" descendant patterns');
  assert(!/\b(?:alert|confirm|prompt)\s*\(/.test(examJs) && !/\b(?:alert|confirm|prompt)\s*\(/.test(studyJs),
    '[E1-CSP-1] Zero native alert/confirm/prompt calls in exam.js and study.js');
  assert(!/\bonclick\s*=/i.test(html), '[E1-CSP-2] Zero inline onclick= handlers in index.html');
});

test('[Wave E1b-R3] Exam setup multi-deck selection sums cards across every selected deck', () => {
  const prevDoc = global.document;
  try {
    const els = new Map();
    const getEl = (id) => {
      if (!els.has(id)) els.set(id, makeMockElement('div', id));
      return els.get(id);
    };
    const chips = ['d1', 'd2'].map((id) => {
      const chip = makeMockElement('button');
      chip.dataset.deckId = id;
      chip.classList.add('selected');
      return chip;
    });
    getEl('exam-deck-chips').querySelectorAll = (sel) => (sel === '.modal-deck-chip' ? chips : []);
    global.document = { getElementById: getEl, querySelectorAll: () => [], querySelector: () => null };

    const mk = (deckId, n) => Array.from({ length: n }, (_, i) => ({ id: `${deckId}_${i}`, deckId }));
    const harness = Object.assign(Object.create(null), App, {
      closeAllCyberDropdowns() {},
      _examModalCache: {
        decks: [{ id: 'd1', name: 'A' }, { id: 'd2', name: 'B' }],
        allCards: [...mk('d1', 3), ...mk('d2', 5)]
      },
      examScopeMode: 'decks',
      selectedExamSubjectId: 'all',
      selectedExamDeckIds: new Set(['d1']), // stale: DOM already shows both chips selected
      selectedExamCountMode: '10'
    });

    harness._syncExamCountUI();
    assert.strictEqual(getEl('exam-available-count').textContent, 'Khả dụng: 8 câu hỏi',
      '[E1b-R3-1] Count follows the chips the user sees as selected (DOM/state in sync)');

    chips.forEach((c) => c.classList.remove('selected'));
    getEl('exam-deck-chips').querySelectorAll = () => [];
    harness.selectedExamDeckIds = new Set();
    harness.toggleExamDeck('d1');
    harness.toggleExamDeck('d2');
    assert.strictEqual(harness.currentExamAvailableCount, 8, '[E1b-R3-2] Toggling two decks sums both decks');
    harness.toggleExamDeck('d1');
    assert.strictEqual(harness.currentExamAvailableCount, 5, '[E1b-R3-3] Deselecting a deck subtracts only that deck');

    const css = readProjectFile('css/style.css');
    assert(/\.modal-deck-chips\s*\{[^}]*padding:\s*6px 8px 10px/.test(css),
      '[E1b-R3-4] Deck chip container pads so selected borders are never clipped');
  } finally {
    global.document = prevDoc;
  }
});

test('[Wave E1b-R2] Option rows: dedicated right-pinned status icon, KaTeX reset, no inline ✓/✕', () => {
  const bankJs = readProjectFile('js/modules/bank.js');
  const studyJs = readProjectFile('js/modules/study.js');
  const css = readProjectFile('css/style.css');

  assert(bankJs.includes('<span class="opt-status-icon" aria-hidden="true">✓</span>') && !/\$\{i === ansIdx \? '✓' : ''\}\s*\n\s*\$\{optImg/.test(bankJs),
    '[E1b-R2-3] Bank renders ✓ as trailing .opt-status-icon, not inline text');
  assert(studyJs.includes('class="opt-status-icon" aria-hidden="true"') && studyJs.includes("'✓' : (btn.classList.contains('incorrect') ? '✕'"),
    '[E1b-R2-4] Quiz study renders ✓/✕ in .opt-status-icon');
  assert(/\.opt-status-icon\s*\{[^}]*margin-left:\s*auto;[^}]*flex-shrink:\s*0/.test(css),
    '[E1b-R2-5] .opt-status-icon is pinned right');
  assert(/\.quiz-option-btn\s*\{[^}]*align-items:\s*center;\s*gap:\s*10px/.test(css),
    '[E1b-R2-6] Quiz/exam option rows are centered 3-part flex rows');
  assert(!/\.quiz-option-btn\.correct::after/.test(css), '[E1b-R2-7] Old absolute ::after ✓ removed');
  assert(/\.exam-review-opt \.katex-display\s*\{[^}]*margin:\s*0 !important/.test(css) && /\.katex-display > \.katex[^{]*\{[^}]*text-align:\s*left/.test(css),
    '[E1b-R2-8] KaTeX display math is flush-left with zero margin inside options');
});

test('[Wave E1b-R4] Image lightbox zooms, resets on close, and Escape closes only the lightbox', () => {
  const prevDoc = global.document;
  const prevWin = global.window;
  try {
    global.window = { location: { href: 'http://localhost/' } };
    const els = new Map();
    ['modal-lightbox', 'lightbox-zoom', 'lightbox-image', 'lightbox-prev', 'lightbox-next', 'lightbox-counter']
      .forEach((id) => els.set(id, makeMockElement('div', id)));
    global.document = { getElementById: (id) => els.get(id) || null, querySelectorAll: () => [], querySelector: () => null };
    const closed = [];
    const harness = Object.assign(Object.create(null), App, {
      sanitizeImageUrl: (s) => s,
      _showModal(m) { m.classList.add('show'); },
      _closeModal(m) { closed.push(m.id); m.classList.remove('show'); }
    });

    harness.openImageLightbox('https://example.com/a.png');
    assert(els.get('modal-lightbox').classList.contains('show') && !els.get('modal-lightbox').classList.contains('is-zoomed'),
      '[E1b-R4-1] Lightbox opens fit-to-screen');
    harness.toggleLightboxZoom();
    assert(els.get('modal-lightbox').classList.contains('is-zoomed') && els.get('lightbox-zoom').getAttribute('aria-pressed') === 'true',
      '[E1b-R4-2] Zoom toggle zooms in and reflects aria-pressed');
    harness.toggleLightboxZoom();
    assert(!els.get('modal-lightbox').classList.contains('is-zoomed'), '[E1b-R4-3] Second toggle returns to fit-to-screen');
    harness.toggleLightboxZoom();
    harness.closeImageLightbox();
    assert.deepStrictEqual(closed, ['modal-lightbox'], '[E1b-R4-4] Closing the lightbox closes only the lightbox modal');
    assert(!els.get('modal-lightbox').classList.contains('is-zoomed'), '[E1b-R4-5] Close resets zoom');

    const eventsJs = readProjectFile('js/modules/events.js');
    const iLight = eventsJs.indexOf("const lightboxModal = document.getElementById('modal-lightbox')");
    assert(iLight > 0 && iLight < eventsJs.indexOf("const completeModal = document.getElementById('modal-session-complete')") &&
      iLight < eventsJs.indexOf("const openModal = document.querySelector('.modal-overlay.show"),
      '[E1b-R4-6] Escape checks the lightbox before any underlying modal');
    const html = readProjectFile('index.html');
    assert(html.includes('data-action="toggle-lightbox-zoom"') && !/\bonclick\s*=/i.test(html),
      '[E1b-R4-7] Lightbox zoom is wired via data-action (no inline handlers)');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
  }
});

test('[Wave E1c-R1] Lightbox auto-fit, wheel zoom [1, 5], cursor-anchored pan, drag bounds & close guards', () => {
  assert.strictEqual(LIGHTBOX_MIN_SCALE, 1, '[E1c-R1-1] Min lightbox scale is 1');
  assert.strictEqual(LIGHTBOX_MAX_SCALE, 5, '[E1c-R1-2] Max lightbox scale is 5');
  assert.strictEqual(LIGHTBOX_TOGGLE_SCALE, 2.5, '[E1c-R1-3] Double-click toggle scale is 2.5');
  assert.strictEqual(LIGHTBOX_AUTOFIT_MAX_UP, 2.2, '[E1c-R1-4] Auto-fit upscales small diagrams up to 2.2x');
  assert.strictEqual(LIGHTBOX_SMOOTH_TAU, 0.06, '[E1c-R1-5] Lightbox exponential smoothing tau is 0.06s');

  const smallFit = computeLightboxAutoFit(350, 220, 1440, 900);
  assert.strictEqual(smallFit.ratio, 2.2, '[E1c-R1-6] Small 350x220 diagram upscales cleanly to 2.2x');
  assert.deepStrictEqual({ w: smallFit.width, h: smallFit.height }, { w: 770, h: 484 }, '[E1c-R1-7] Small diagram fits at 770x484');

  const largeFit = computeLightboxAutoFit(2400, 1600, 1280, 800);
  assert(largeFit.width <= 1280 * 0.86 + 1 && largeFit.height <= 800 * 0.82 + 1,
    '[E1c-R1-8] Large 2400x1600 image scales down to fit inside 86vw x 82vh');

  const anchored = computeCursorAnchoredZoom({
    scale: 1,
    tx: 0,
    ty: 0,
    nextScale: 2,
    clientX: 740,
    clientY: 450,
    centerX: 640,
    centerY: 400,
    baseWidth: 800,
    baseHeight: 600,
    stageWidth: 1280,
    stageHeight: 800
  });
  assert.strictEqual(anchored.scale, 2, '[E1c-R1-9] Target scale 2 applied');
  assert.strictEqual(anchored.tx, -100, '[E1c-R1-10] Cursor-anchored X offset preserves point under cursor');
  assert.strictEqual(anchored.ty, -50, '[E1c-R1-11] Cursor-anchored Y offset preserves point under cursor');

  const clampedMax = computeCursorAnchoredZoom({ scale: 4, tx: 0, ty: 0, nextScale: 9, clientX: 640, clientY: 400, centerX: 640, centerY: 400, baseWidth: 800, baseHeight: 600, stageWidth: 1280, stageHeight: 800 });
  assert.strictEqual(clampedMax.scale, 5, '[E1c-R1-12] Zoom clamps at max 5x');
  const clampedMin = computeCursorAnchoredZoom({ scale: 2, tx: 40, ty: -30, nextScale: 0.4, clientX: 640, clientY: 400, centerX: 640, centerY: 400, baseWidth: 800, baseHeight: 600, stageWidth: 1280, stageHeight: 800 });
  assert.deepStrictEqual(clampedMin, { scale: 1, tx: 0, ty: 0 }, '[E1c-R1-13] Zoom <= 1x clamps to 1x with zero pan');

  const panClamped = clampLightboxPan(99999, -99999, 2, 800, 600, 1280, 800);
  assert(panClamped.tx <= 400 && panClamped.ty >= -300, '[E1c-R1-14] Pan offsets clamp within image bounds');

  const prevDoc = global.document;
  const prevWin = global.window;
  const prevRaf = global.requestAnimationFrame;
  const prevCancelRaf = global.cancelAnimationFrame;
  try {
    global.requestAnimationFrame = undefined;
    global.cancelAnimationFrame = () => {};
    global.window = { innerWidth: 1280, innerHeight: 800, location: { href: 'http://localhost/' }, addEventListener() {} };

    const els = new Map();
    ['modal-lightbox', 'lightbox-zoom', 'lightbox-zoom-out', 'lightbox-zoom-pct', 'lightbox-zoom-reset', 'lightbox-image', 'lightbox-prev', 'lightbox-next', 'lightbox-counter']
      .forEach((id) => els.set(id, makeMockElement('div', id)));
    const stageEl = makeMockElement('div');
    stageEl.classList.add('lightbox-stage', 'lightbox-content');
    stageEl.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1280, height: 800 });
    els.get('modal-lightbox').querySelector = (sel) => (sel.includes('lightbox-stage') ? stageEl : null);
    els.get('lightbox-image').naturalWidth = 800;
    els.get('lightbox-image').naturalHeight = 600;
    els.get('lightbox-image').complete = true;

    global.document = {
      body: makeMockElement('body'),
      documentElement: makeMockElement('html'),
      getElementById: (id) => els.get(id) || null,
      querySelectorAll: () => [],
      querySelector: () => null
    };

    const closed = [];
    const harness = Object.assign(Object.create(null), App, {
      sanitizeImageUrl: (s) => s,
      _showModal(m) { m.classList.add('show'); },
      _closeModal(m) { closed.push(m.id); m.classList.remove('show'); }
    });

    harness.openImageLightbox('https://example.com/diagram.png');
    assert.strictEqual(els.get('lightbox-zoom-pct').textContent, '100%', '[E1c-R1-15] Toolbar starts at 100%');
    assert.strictEqual(els.get('lightbox-zoom-out').disabled, true, '[E1c-R1-16] Zoom-out disabled at 1x');

    // Wheel zoom in around center
    let prevented = false;
    harness.handleLightboxWheel({ deltaY: -300, deltaMode: 0, clientX: 640, clientY: 400, preventDefault() { prevented = true; }, stopPropagation() {} });
    assert(prevented && harness._lightboxViewport.targetScale > 1.5, '[E1c-R1-17] Wheel zoom prevents default scroll and scales smoothly');
    assert(els.get('modal-lightbox').classList.contains('is-zoomed'), '[E1c-R1-18] Modal gains .is-zoomed when scale > 1');

    // Pointer drag-pan + post-drag backdrop click suppression
    harness.handleLightboxPointerDown({ button: 0, pointerId: 1, clientX: 640, clientY: 400, target: els.get('lightbox-image'), preventDefault() {} });
    harness.handleLightboxPointerMove({ pointerId: 1, clientX: 700, clientY: 430 });
    assert.strictEqual(harness._lightboxViewport.tx, 60, '[E1c-R1-19] Pointer drag pans X offset');
    assert.strictEqual(harness._lightboxViewport.ty, 30, '[E1c-R1-20] Pointer drag pans Y offset');
    harness.handleLightboxPointerUp({ pointerId: 1 });
    assert(harness._shouldIgnoreLightboxBackdropClick(), '[E1c-R1-21] Ending a drag suppresses immediate backdrop close');

    harness.closeImageLightbox({ target: els.get('modal-lightbox') });
    assert.strictEqual(closed.length, 0, '[E1c-R1-22] Backdrop click immediately after drag does NOT close lightbox');

    harness._lightboxViewport.suppressBackdropClickUntil = 0;
    harness.closeImageLightbox({ target: els.get('modal-lightbox') });
    assert.deepStrictEqual(closed, ['modal-lightbox'], '[E1c-R1-23] Clean backdrop click closes lightbox');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.requestAnimationFrame = prevRaf;
    global.cancelAnimationFrame = prevCancelRaf;
  }
});

test('[Wave E1c-R2] Smooth Wheel Glide (wheel.rs + pace.rs): tau=0.06, exponential step, reversal cancel & smart bypass', () => {
  assert.strictEqual(WHEEL_GLIDE_TAU, 0.06, '[E1c-R2-1] WHEEL_GLIDE_TAU = 0.06s');
  assert.strictEqual(WHEEL_NOTCH_PX, 80, '[E1c-R2-2] WHEEL_NOTCH_PX = 80px');

  const step1 = stepWheelGlide(100, 0.016, 0.06);
  const expectedAlpha = 1 - Math.exp(-0.016 / 0.06);
  assert(Math.abs(step1.step - 100 * expectedAlpha) < 1e-9 && step1.done === false,
    '[E1c-R2-3] stepWheelGlide computes exact exponential step');
  const stopStep = stepWheelGlide(0.4, 0.016, 0.06);
  assert.deepStrictEqual(stopStep, { step: 0, remaining: 0, done: true },
    '[E1c-R2-4] stepWheelGlide stops cleanly below 0.5px epsilon');

  assert.strictEqual(accumulateWheelGlide(120, -80), -80,
    '[E1c-R2-5] Direction reversal resets prior pending delta immediately');
  assert.strictEqual(accumulateWheelGlide(100, 80), 180,
    '[E1c-R2-6] Same-direction wheel accumulates delta');

  assert.strictEqual(normalizeWheelGlideDelta({ deltaY: 120, deltaMode: 0, ctrlKey: true }), 0,
    '[E1c-R2-7] Ctrl+wheel bypasses Smooth Wheel Glide');
  assert.strictEqual(normalizeWheelGlideDelta({ deltaY: 120, deltaMode: 0, metaKey: true }), 0,
    '[E1c-R2-8] Cmd+wheel bypasses Smooth Wheel Glide');
  assert.strictEqual(normalizeWheelGlideDelta({ deltaX: 120, deltaY: 20, deltaMode: 0 }), 0,
    '[E1c-R2-9] Horizontal wheel bypasses Smooth Wheel Glide');
  assert.strictEqual(normalizeWheelGlideDelta({ deltaY: 18, deltaMode: 0 }), 0,
    '[E1c-R2-10] Fine touchpad delta < 40px passes natively');
  assert.strictEqual(normalizeWheelGlideDelta({ deltaY: 1, deltaMode: 1 }), 80,
    '[E1c-R2-11] Line mode scales by 80px notch');
  assert.strictEqual(normalizeWheelGlideDelta({ deltaY: 1, deltaMode: 2 }, 900), 720,
    '[E1c-R2-12] Page mode scales by 0.8 * viewportHeight');

  const prevDoc = global.document;
  const prevWin = global.window;
  const prevRaf = global.requestAnimationFrame;
  try {
    global.requestAnimationFrame = undefined;
    const htmlEl = makeMockElement('html');
    const bodyEl = makeMockElement('body');
    const lightboxEl = makeMockElement('div', 'modal-lightbox');
    const modalBodyEl = makeMockElement('div');
    modalBodyEl.nodeType = 1;
    modalBodyEl.style = { overflowY: 'auto' };
    modalBodyEl.scrollHeight = 1000;
    modalBodyEl.clientHeight = 400;
    modalBodyEl.scrollTop = 50;

    global.document = {
      documentElement: htmlEl,
      body: bodyEl,
      scrollingElement: htmlEl,
      getElementById: (id) => (id === 'modal-lightbox' ? lightboxEl : null)
    };
    let reducedMatches = false;
    global.window = {
      innerHeight: 800,
      matchMedia: () => ({ matches: reducedMatches }),
      getComputedStyle: (el) => (el === modalBodyEl ? { overflowY: 'auto', overscrollBehaviorY: 'contain' } : { overflowY: 'visible' })
    };

    const glideHarness = Object.assign(Object.create(null), App, {
      _wheelGlideState: { target: null, pending: 0, rafId: null, lastTime: 0 }
    });

    // Nearest scrollable ancestor receives glide
    let wheelPrevented = false;
    const handled = glideHarness._handleSmoothWheel({
      deltaY: 100,
      deltaMode: 0,
      target: modalBodyEl,
      preventDefault() { wheelPrevented = true; }
    });
    assert(handled && wheelPrevented && modalBodyEl.scrollTop === 130,
      '[E1c-R2-13] Smooth Wheel Glide resolves scrollable ancestor and updates scrollTop');

    // perf-lite bypass
    bodyEl.classList.add('perf-lite');
    assert.strictEqual(glideHarness._handleSmoothWheel({ deltaY: 100, deltaMode: 0, target: modalBodyEl }), false,
      '[E1c-R2-14] perf-lite disables Smooth Wheel Glide');
    bodyEl.classList.remove('perf-lite');

    // data-anim="off" bypass
    htmlEl.setAttribute('data-anim', 'off');
    assert.strictEqual(glideHarness._handleSmoothWheel({ deltaY: 100, deltaMode: 0, target: modalBodyEl }), false,
      '[E1c-R2-15] data-anim="off" disables Smooth Wheel Glide');
    htmlEl.removeAttribute('data-anim');

    // prefers-reduced-motion bypass
    reducedMatches = true;
    assert.strictEqual(glideHarness._handleSmoothWheel({ deltaY: 100, deltaMode: 0, target: modalBodyEl }), false,
      '[E1c-R2-16] prefers-reduced-motion disables Smooth Wheel Glide');
    reducedMatches = false;

    // Lightbox open bypass
    lightboxEl.classList.add('show');
    assert.strictEqual(glideHarness._handleSmoothWheel({ deltaY: 100, deltaMode: 0, target: modalBodyEl }), false,
      '[E1c-R2-17] Open Lightbox bypasses Smooth Wheel Glide');
    lightboxEl.classList.remove('show');

    // Zero-reflow rAF loop: no layout reads inside tick, virtualScrollTop tracks float & stops at boundary
    let rafQueue = [];
    let nextRafId = 1;
    let layoutReadsInRaf = 0;
    let inRafTick = false;
    let rootScrollToY = 0;
    global.requestAnimationFrame = (cb) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    };
    const rootScroller = makeMockElement('html');
    Object.defineProperties(rootScroller, {
      scrollHeight: { get() { if (inRafTick) layoutReadsInRaf++; return 1000; } },
      clientHeight: { get() { if (inRafTick) layoutReadsInRaf++; return 800; } },
      scrollTop: {
        get() { if (inRafTick) layoutReadsInRaf++; return rootScrollToY; },
        set(v) { rootScrollToY = v; }
      }
    });
    global.document.scrollingElement = rootScroller;
    global.document.documentElement = rootScroller;
    global.window.scrollTo = (_x, y) => { rootScrollToY = y; };
    Object.defineProperty(global.window, 'scrollY', {
      configurable: true,
      get() { if (inRafTick) layoutReadsInRaf++; return rootScrollToY; }
    });
    const origGetComputedStyle = global.window.getComputedStyle;
    global.window.getComputedStyle = (el) => {
      if (inRafTick) layoutReadsInRaf++;
      return origGetComputedStyle(el);
    };

    const rafHarness = Object.assign(Object.create(null), App, {
      _wheelGlideState: { target: null, isDoc: false, pending: 0, virtualScrollTop: 0, maxScroll: 0, rafId: null, lastTime: 0 }
    });
    // maxScroll = 200; send big delta (5 * 80 = 400) so virtualScrollTop hits 200 and stops cleanly
    const rafHandled = rafHarness._handleSmoothWheel({
      deltaY: 500,
      deltaMode: 0,
      target: rootScroller,
      preventDefault() {}
    });
    assert(rafHandled && rafQueue.length === 1, '[E1c-R2-18] Smooth Wheel Glide schedules rAF once');
    let ts = 16;
    while (rafQueue.length > 0 && ts < 2000) {
      const job = rafQueue.shift();
      inRafTick = true;
      job.cb(ts);
      inRafTick = false;
      ts += 16;
    }
    assert.strictEqual(layoutReadsInRaf, 0, '[E1c-R2-19] Zero layout/computed-style reads inside rAF glide loop');
    assert.strictEqual(rootScrollToY, 200, '[E1c-R2-20] Root glide clamps cleanly at maxScroll=200 via window.scrollTo');
    assert.strictEqual(rafHarness._wheelGlideState.rafId, null, '[E1c-R2-21] rAF loop stops immediately upon hitting maxScroll');
  } finally {
    global.document = prevDoc;
    global.window = prevWin;
    global.requestAnimationFrame = prevRaf;
  }
});

test('[Wave E1c-R3 & R4] Silky motion timing, #session-restore-banner zero-jump + 4-theme glass & rich-text.js .opt-status-icon parity', async () => {
  assert.strictEqual(ARRIVE_EASING, 'cubic-bezier(0.22, 1, 0.36, 1)', '[E1c-R3-1] arrive.js exports ease-out-quint curve');
  const styleCss = readProjectFile('css/style.css');
  const themeCss = readProjectFile('css/theme.css');

  assert(styleCss.includes('inset-inline: 0;') && styleCss.includes('margin-inline: auto;') && styleCss.includes('width: fit-content;'),
    '[E1c-R4-1] #session-restore-banner centers via inset-inline + margin-inline without transform offset');
  assert(!/\.restore-banner\s*\{[^}]*translateX\(-50%\)/.test(styleCss),
    '[E1c-R4-2] .restore-banner removes frame-0 translateX(-50%) jump');
  assert(styleCss.includes('@keyframes restoreBannerSlideUp'),
    '[E1c-R4-3] #session-restore-banner uses vertical-only restoreBannerSlideUp entrance');

  for (const themeName of ['violet-rose', 'monochrome', 'ascii', 'white-orange']) {
    assert(styleCss.includes(`[data-theme="${themeName}"] #session-restore-banner`),
      `[E1c-R4-4:${themeName}] #session-restore-banner styled for ${themeName}`);
    assert(styleCss.includes(`[data-theme="${themeName}"] #session-restore-banner .btn-primary`),
      `[E1c-R4-5:${themeName}] #session-restore-banner CTA pill styled for ${themeName}`);
  }
  const restoreCtaBlock = styleCss.slice(
    styleCss.indexOf('#session-restore-banner .btn-primary'),
    styleCss.indexOf('@layer perf')
  );
  assert(!restoreCtaBlock.includes('#c084fc') && !restoreCtaBlock.includes('#f472b6'),
    '[E1c-R4-6] #session-restore-banner CTA strips opaque pink-purple gradient');
  assert(restoreCtaBlock.includes('rgba(') && restoreCtaBlock.includes('inset 0 1px 0 rgba(255, 255, 255'),
    '[E1c-R4-7] #session-restore-banner CTA uses translucent Liquid Glass surface with specular highlight');

  assert(styleCss.includes('@keyframes arriveFadeIn') && styleCss.includes('animation-name: arriveFloatIn, arriveFadeIn;'),
    '[E1c-R3-2] Arrive cascade decouples ease-out-quint translate from smoothstep opacity fade');
  assert(styleCss.includes('calc(var(--arrive-duration, 280ms) * 0.5)') && styleCss.includes('translate3d(0, 10px, 0)'),
    '[E1c-R3-2b] Snappy 280ms arrive cascade uses 10px rise and 50% opacity reveal');
  assert(/\.modal-lightbox \.lightbox-img\s*\{[^}]*transition:\s*none;/.test(styleCss),
    '[E1c-R3-3] Lightbox image disables CSS transition so rAF never fights CSS');
  assert(styleCss.includes('.exam-review-item') && styleCss.includes('arriveFloatIn 380ms cubic-bezier(0.22, 1, 0.36, 1)'),
    '[E1c-R3-4] Exam review cards use silky ease-out-quint entrance');

  const totalImportant = (themeCss.match(/!important/g) || []).length + (styleCss.match(/!important/g) || []).length;
  assert(totalImportant <= 67, `[E1c-CSS-1] Total !important stays <= 67 (${totalImportant})`);
  assert(!/z-index\s*:\s*(?:999|[1-9]\d{3,})/.test(styleCss), '[E1c-CSS-2] Zero magic z-index >= 999');
  assert(!/transition\s*:[^;]*(?:\ball\b|box-shadow|backdrop-filter)/i.test(styleCss),
    '[E1c-CSS-3] Zero transition: all / box-shadow / backdrop-filter in style.css');
  assert(!/\)\s+:[a-zA-Z]/.test(styleCss), '[E1c-CSS-4] Zero minifier-unsafe ") :" descendant patterns');

  // Runtime parity check for rich-text.js dismissMissingImageWarning() .opt-status-icon
  const prevDoc = global.document;
  const prevDb = global.db;
  try {
    const appendedIcons = [];
    const optCells = [0, 1].map((idx) => {
      const textEl = makeMockElement('div');
      textEl.classList.add('quiz-option-text', 'bank-option-text');
      const cellEl = makeMockElement('div');
      cellEl.classList.add('bank-option-cell');
      textEl.closest = (sel) => (sel === '.bank-option-cell' ? cellEl : null);
      cellEl.querySelector = () => null;
      cellEl.appendChild = (node) => {
        appendedIcons.push({ idx, node });
        cellEl.children.push(node);
        return node;
      };
      return { textEl, cellEl };
    });
    const qEl = makeMockElement('div');
    const cardEl = makeMockElement('div', 'bank-item-rt1');
    cardEl.querySelectorAll = (sel) => (sel === '.bank-option-text' ? optCells.map(o => o.textEl) : []);
    cardEl.querySelector = (sel) => (sel === '.bank-question-text' ? qEl : null);

    global.document = {
      getElementById: (id) => (id === 'bank-item-rt1' ? cardEl : null),
      createElement: (tag) => makeMockElement(tag)
    };
    const sampleCard = {
      id: 'rt1',
      question: 'Câu hỏi [Cần hình minh họa]',
      options: ['A. Đúng', 'B. Sai'],
      answerIndex: 0,
      needsImage: true
    };
    global.db = {
      getCard: async () => sampleCard,
      updateCardContent: async (id, updates) => ({ ...sampleCard, ...updates })
    };
    const harness = Object.assign(Object.create(null), App, { showToast() {} });
    await harness.dismissMissingImageWarning('rt1');

    assert(!optCells[0].textEl.innerHTML.includes('✓'),
      '[E1c-R4-6] rich-text.js never appends inline ✓ inside .bank-option-text');
    assert(appendedIcons.length === 1 && appendedIcons[0].idx === 0 &&
      appendedIcons[0].node.className === 'opt-status-icon' && appendedIcons[0].node.textContent === '✓',
      '[E1c-R4-7] rich-text.js appends right-pinned .opt-status-icon on correct option cell');
  } finally {
    global.document = prevDoc;
    global.db = prevDb;
  }
});

test('[Wave R3] arriveModule.initSmoothWheelGlide attaches 0 non-passive wheel listeners by default', () => {
  const { arriveModule } = require(path.join(ROOT_DIR, 'js/modules/arrive.js'));
  const prevWin = global.window;
  const addedListeners = [];
  global.window = {
    addEventListener(type, fn, opts) {
      addedListeners.push({ type, opts });
    }
  };
  try {
    const attached = arriveModule.initSmoothWheelGlide();
    assert.strictEqual(attached, false, '[R3-Wheel-1] Default initSmoothWheelGlide returns false (native compositor scroll preserved)');
    assert.strictEqual(addedListeners.length, 0, '[R3-Wheel-2] Default initSmoothWheelGlide attaches 0 wheel listeners');
    const nonPassive = addedListeners.filter(l => l.type === 'wheel' && l.opts && l.opts.passive === false);
    assert.strictEqual(nonPassive.length, 0, '[R3-Wheel-3] Zero { passive: false } wheel listeners attached');
  } finally {
    global.window = prevWin;
  }
});
