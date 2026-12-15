const fs = require('fs');
const path = require('path');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  readProjectFile,
  createAssertTracker,
  createTransactionalIdb
} = require('./helpers/test-env');

const { QuizDatabase } = require(path.join(ROOT_DIR, 'js/db.js'));
const { studySessionModule } = require(path.join(ROOT_DIR, 'js/modules/study/study-session.js'));
const { examModule } = require(path.join(ROOT_DIR, 'js/modules/exam.js'));
const {
  statsModule,
  mergeTrendSessions,
  computeDeckPerformanceRows
} = require(path.join(ROOT_DIR, 'js/modules/stats.js'));

const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] wave-g5.test.js: ${tracker.getCount()}`);
});

function makeMockEl(tag = 'div', id = '') {
  const classes = new Set();
  const attrs = new Map();
  const children = [];
  const el = {
    tagName: tag.toUpperCase(),
    id,
    value: '',
    hidden: false,
    title: '',
    textContent: '',
    _innerHTML: '',
    get innerHTML() { return this._innerHTML; },
    set innerHTML(val) {
      this._innerHTML = String(val ?? '');
      if (this._innerHTML === '') children.length = 0;
    },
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
    querySelectorAll() { return []; },
    querySelector() { return null; },
    appendChild(child) { children.push(child); return child; },
    children
  };
  return el;
}

function createIdbBackedDb(seed = {}) {
  const env = createTransactionalIdb();
  for (const [k, v] of seed.subjects || []) env.committed.subjects.set(k, v);
  for (const [k, v] of seed.decks || []) env.committed.decks.set(k, v);
  for (const [k, v] of seed.cards || []) env.committed.cards.set(k, v);
  for (const [k, v] of seed.meta || []) env.committed.meta.set(k, v);
  return { inst: env.inst, committed: env.committed };
}

test('[Wave G5-1] DB study_history persistence: canonical shape, total<1 no-op, 100-cap, order & name lookup', async () => {
  const { inst } = createIdbBackedDb({
    subjects: [['s1', { id: 's1', name: 'Giải tích' }]],
    decks: [['d1', { id: 'd1', name: 'Đạo hàm cơ bản', subjectId: 's1' }]]
  });

  // Ignore total < 1
  assert.strictEqual(await inst.recordStudySession({ mode: 'srs', total: 0, correct: 0 }), null, '[G5-1-1a] total=0 ignored');
  assert.strictEqual(await inst.recordStudySession({ mode: 'srs', total: -3, correct: 1 }), null, '[G5-1-1b] negative total ignored');
  assert.deepStrictEqual(await inst.getStudyHistory(), [], '[G5-1-1c] No entries stored when ignored');

  // Auto-resolve deckName, subjectId, subjectName and clamp values
  const rec = await inst.recordStudySession({
    ts: 1700000001000,
    mode: 'srs',
    deckId: 'd1',
    correct: 99,
    total: 10,
    durationSec: 42.6
  });
  assert(rec && rec.id.startsWith('sess_'), '[G5-1-2a] Generates sess_ id');
  assert.strictEqual(rec.correct, 10, '[G5-1-2b] Clamps correct <= total');
  assert.strictEqual(rec.accuracyPct, 100, '[G5-1-2c] Computes accuracyPct 100');
  assert.strictEqual(rec.durationSec, 43, '[G5-1-2d] Rounds durationSec');
  assert.strictEqual(rec.deckName, 'Đạo hàm cơ bản', '[G5-1-2e] Resolves deckName from DB');
  assert.strictEqual(rec.subjectId, 's1', '[G5-1-2f] Resolves subjectId from deck');
  assert.strictEqual(rec.subjectName, 'Giải tích', '[G5-1-2g] Resolves subjectName from DB');

  // Cap at 100 entries, keeping newest first
  const writes = [];
  for (let i = 0; i < 110; i++) {
    writes.push(inst.recordStudySession({
      id: `sess_bulk_${i}`,
      ts: 1700000010000 + i * 1000,
      mode: i % 2 === 0 ? 'cram' : 'flashcard',
      deckId: 'd1',
      correct: i % 10,
      total: 10,
      durationSec: 20
    }));
  }
  await Promise.all(writes);
  const hist = await inst.getStudyHistory(100);
  assert.strictEqual(hist.length, 100, '[G5-1-3a] Caps study_history at 100 entries');
  assert.strictEqual(hist[0].id, 'sess_bulk_109', '[G5-1-3b] Newest entry is first');
  assert.strictEqual(hist[99].id, 'sess_bulk_10', '[G5-1-3c] Oldest entries beyond 100 are evicted');
});

test('[Wave G5-2] Study & Exam session recording: modes, flashcard ratings, _historyRecorded guard & exam parity', async () => {
  const prevDoc = global.document;
  const prevDb = global.db;
  const prevSounds = global.sounds;
  const prevSrs = global.SRS;

  try {
    const recorded = [];
    const metaStore = new Map();
    global.sounds = { playFanfare() {}, playBatteryCharged() {}, playCorrect() {}, playIncorrect() {} };
    global.SRS = { calculateNext: (s) => s || {} };
    global.db = {
      async getMeta(k, d) { return metaStore.has(k) ? metaStore.get(k) : d; },
      async setMeta(k, v) { metaStore.set(k, v); },
      async recordStudySession(entry) {
        recorded.push(entry);
        return { id: entry.id || `sess_${recorded.length}`, ...entry };
      }
    };

    const modalEl = makeMockEl('div', 'modal-session-complete');
    const els = {
      'modal-session-complete': modalEl,
      'complete-correct-ratio': makeMockEl('div', 'complete-correct-ratio'),
      'complete-message': makeMockEl('div', 'complete-message'),
      'result-battery-pct': makeMockEl('span', 'result-battery-pct')
    };
    global.document = {
      body: makeMockEl('body'),
      getElementById: (id) => els[id] || null,
      querySelector: () => null
    };

    const studyCtx = Object.assign(Object.create(null), studySessionModule, {
      clearPerQuestionTimer() {},
      clearActiveSessionState() {},
      animateCompletionBattery() {},
      ensureModalMounted: () => modalEl,
      markDbDirty() {}
    });

    // 1. Quiz SRS session records once & prevents double-record on re-entry
    studyCtx._isCompletingSession = false;
    studyCtx.activeSession = {
      mode: 'srs',
      deckId: 'd_math',
      deckName: 'Toán A1',
      subjectId: 's_math',
      title: 'Lặp Lại Ngắt Quãng (SM-2)',
      cards: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }, { id: 'c4' }],
      userAnswers: { 0: { isCorrect: true }, 1: { isCorrect: true }, 2: { isCorrect: false }, 3: { isCorrect: true } },
      correctCount: 3,
      incorrectCount: 1,
      startTime: Date.now() - 12000
    };
    studyCtx.completeSession();
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(recorded.length, 1, '[G5-2-1a] SRS completeSession records 1 session');
    assert.strictEqual(recorded[0].mode, 'srs', '[G5-2-1b] Records srs mode');
    assert.strictEqual(recorded[0].correct, 3, '[G5-2-1c] Records correct=3');
    assert.strictEqual(recorded[0].total, 4, '[G5-2-1d] Records total=4');
    assert.strictEqual(studyCtx.activeSession._historyRecorded, true, '[G5-2-1e] Stamps _historyRecorded=true');

    // Re-trigger completeSession on same session -> no double count
    studyCtx._isCompletingSession = false;
    studyCtx.completeSession();
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(recorded.length, 1, '[G5-2-2] _historyRecorded guard prevents duplicate record');

    // 2. Flashcard session: Good(3)/Easy(4) count as correct; Again(1)/Hard(2) count as incorrect
    studyCtx._isCompletingSession = false;
    studyCtx.activeSession = {
      mode: 'flashcard',
      deckId: 'd_eng',
      cards: [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }, { id: 'f4' }],
      flashcardHistory: { 0: 1, 1: 2, 2: 3, 3: 4 },
      correctCount: 2,
      incorrectCount: 2,
      startTime: Date.now() - 8000
    };
    studyCtx.completeSession();
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(recorded.length, 2, '[G5-2-3a] Flashcard completeSession records session');
    assert.strictEqual(recorded[1].mode, 'flashcard', '[G5-2-3b] Records flashcard mode');
    assert.strictEqual(recorded[1].correct, 2, '[G5-2-3c] Counts Good(3) + Easy(4) as 2 correct');
    assert.strictEqual(recorded[1].total, 4, '[G5-2-3d] Counts 4 rated flashcards');

    // 3. Flashcard session with 0 rated cards -> no-op
    studyCtx._isCompletingSession = false;
    studyCtx.activeSession = {
      mode: 'flashcard',
      deckId: 'd_eng',
      cards: [{ id: 'f1' }],
      flashcardHistory: {},
      correctCount: 0,
      incorrectCount: 0
    };
    studyCtx.completeSession();
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(recorded.length, 2, '[G5-2-4] 0 rated flashcards does not record');

    // 4. Exam submitExam records into exam_history AND study_history without double-counting in completeSession
    const examSession = {
      mode: 'exam',
      title: 'Thi thử: Toán A1',
      subjectId: 's_math',
      deckId: 'd_math',
      cards: [
        { id: 'e1', deckId: 'd_math', type: 'multiple_choice', options: ['A. 1', 'B. 2'], answerIndex: 0 },
        { id: 'e2', deckId: 'd_math', type: 'multiple_choice', options: ['A. 1', 'B. 2'], answerIndex: 1 }
      ],
      userAnswers: { 0: 0, 1: 0 },
      answeredList: [],
      startTime: Date.now() - 30000,
      submitted: false
    };
    const examCtx = Object.assign(Object.create(null), examModule, {
      activeSession: examSession,
      stopExamTimer() {},
      clearActiveSessionState() {},
      markDbDirty() {},
      getCardType: () => 'multiple_choice',
      getCorrectOptionIndex: (c) => c.answerIndex,
      completeSession() {
        studyCtx._isCompletingSession = false;
        studyCtx.activeSession = this.activeSession;
        studyCtx.completeSession();
      }
    });
    await examCtx.submitExam();
    await new Promise((r) => setTimeout(r, 10));
    const examHist = metaStore.get('exam_history') || [];
    assert.strictEqual(examHist.length, 1, '[G5-2-5a] submitExam saves 1 exam_history entry');
    assert.strictEqual(recorded.length, 3, '[G5-2-5b] submitExam records 1 study_history entry (no double count via completeSession)');
    assert.strictEqual(recorded[2].mode, 'exam', '[G5-2-5c] Exam study_history entry has mode=exam');
    assert.strictEqual(recorded[2].id, examHist[0].id, '[G5-2-5d] Shares id with exam_history entry for deduplication');
    assert.strictEqual(recorded[2].correct, 1, '[G5-2-5e] Exam correct=1');
    assert.strictEqual(recorded[2].total, 2, '[G5-2-5f] Exam total=2');
  } finally {
    if (prevDoc === undefined) delete global.document; else global.document = prevDoc;
    if (prevDb === undefined) delete global.db; else global.db = prevDb;
    if (prevSounds === undefined) delete global.sounds; else global.sounds = prevSounds;
    if (prevSrs === undefined) delete global.SRS; else global.SRS = prevSrs;
  }
});

test('[Wave G5-3] Backup exportAll & importAll (replace | merge) preserve and deduplicate study_history', async () => {
  const { inst: srcDb } = createIdbBackedDb({
    subjects: [['s1', { id: 's1', name: 'Vật lý', icon: '⚡', color: '#8b5cf6', order: 1 }]],
    decks: [['d1', { id: 'd1', name: 'Cơ học', subjectId: 's1' }]],
    cards: [['c1', { id: 'c1', deckId: 'd1', subjectId: 's1', question: 'F=?', options: ['A. ma', 'B. mv'], answerIndex: 0 }]]
  });
  await srcDb.recordStudySession({
    id: 'sess_keep_1',
    ts: 1700001000000,
    mode: 'srs',
    deckId: 'd1',
    deckName: 'Cơ học',
    subjectId: 's1',
    subjectName: 'Vật lý',
    correct: 4,
    total: 5,
    durationSec: 25
  });
  await srcDb.setMeta('exam_history', [{
    id: 'exam_keep_1',
    timestamp: 1700002000000,
    title: 'Thi thử: Cơ học',
    deckId: 'd1',
    subjectId: 's1',
    correct: 8,
    total: 10,
    scorePct: 80
  }]);

  const exported = await srcDb.exportAll();
  assert(Array.isArray(exported.study_history) && exported.study_history.length === 1, '[G5-3-1a] exportAll includes study_history');
  assert(Array.isArray(exported.exam_history) && exported.exam_history.length === 1, '[G5-3-1b] exportAll includes exam_history');

  // Replace import
  const { inst: dstReplace } = createIdbBackedDb({});
  await dstReplace.importAll(exported, 'replace');
  const repStudy = await dstReplace.getStudyHistory(100);
  const repExam = await dstReplace.getMeta('exam_history', []);
  assert.strictEqual(repStudy.length, 1, '[G5-3-2a] importAll(replace) restores study_history');
  assert.strictEqual(repStudy[0].id, 'sess_keep_1', '[G5-3-2b] Restored session id matches');
  assert.strictEqual(repExam.length, 1, '[G5-3-2c] importAll(replace) restores exam_history');

  // Merge import deduplicates identical id AND composite ts+mode+deckId, while preserving distinct sessions
  const { inst: dstMerge } = createIdbBackedDb({});
  await dstMerge.recordStudySession({
    id: 'sess_keep_1',
    ts: 1700001000000,
    mode: 'srs',
    deckId: 'd1',
    deckName: 'Cơ học',
    correct: 4,
    total: 5
  });
  await dstMerge.recordStudySession({
    id: 'sess_local_2',
    ts: 1700003000000,
    mode: 'cram',
    deckId: 'd1',
    deckName: 'Cơ học',
    correct: 5,
    total: 5
  });
  const extraExport = {
    ...exported,
    study_history: [
      ...exported.study_history,
      { id: 'sess_dup_composite', ts: 1700003000000, mode: 'cram', deckId: 'd1', correct: 5, total: 5 },
      { id: 'sess_new_3', ts: 1700004000000, mode: 'flashcard', deckId: 'd1', correct: 9, total: 10 }
    ]
  };
  await dstMerge.importAll(extraExport, 'merge');
  const mergedHist = await dstMerge.getStudyHistory(100);
  assert.strictEqual(mergedHist.length, 3, '[G5-3-3a] importAll(merge) deduplicates by id and composite key');
  assert.strictEqual(mergedHist[0].id, 'sess_new_3', '[G5-3-3b] Merged study_history sorted newest first');
});

test('[Wave G5-4] Trend session deduplication, tab toggle, deck filter, 5-recent list & XSS safety', () => {
  const prevDoc = global.document;
  try {
    const decks = [
      { id: 'd1', name: 'Giải tích 1' },
      { id: 'd2', name: 'Đại số <script>' }
    ];
    const studyHistory = [
      { id: 's1', ts: 1000, mode: 'srs', deckId: 'd1', deckName: 'Giải tích 1', correct: 6, total: 10, accuracyPct: 60 },
      { id: 'exam_1', ts: 2000, mode: 'exam', deckId: 'd1', deckName: 'Giải tích 1', correct: 8, total: 10, accuracyPct: 80 },
      { id: 's2', ts: 3000, mode: 'cram', deckId: 'd2', deckName: 'Đại số <script>', correct: 7, total: 10, accuracyPct: 70 },
      { id: 's3', ts: 4000, mode: 'flashcard', deckId: 'd1', deckName: 'Giải tích 1', correct: 9, total: 10, accuracyPct: 90 },
      { id: 's4', ts: 5000, mode: 'sprint', deckId: 'd2', deckName: 'Đại số <script>', correct: 10, total: 10, accuracyPct: 100 },
      { id: 's5', ts: 6000, mode: 'topic', deckId: 'd1', deckName: 'Giải tích 1', correct: 9, total: 10, accuracyPct: 90 }
    ];
    const examHistory = [
      // Duplicate of exam_1 (must be deduplicated)
      { id: 'exam_1', timestamp: 2000, title: 'Thi thử: Giải tích 1', deckId: 'd1', correct: 8, total: 10, scorePct: 80 },
      // Legacy pre-G5 exam (no matching entry in study_history -> must be included)
      { id: 'exam_legacy', timestamp: 500, title: 'Thi thử: Đề cũ', deckId: 'd2', correct: 5, total: 10, scorePct: 50 }
    ];

    const allRes = mergeTrendSessions(studyHistory, examHistory, { tab: 'all', deckId: 'all', decks });
    assert.strictEqual(allRes.totalMatched, 7, '[G5-4-1a] Merges 6 study + 1 legacy exam without double-counting exam_1');
    assert.strictEqual(allRes.deckOptions.length, 2, '[G5-4-1b] Exposes 2 unique deck filter options');
    assert.strictEqual(allRes.recent5.length, 5, '[G5-4-1c] Caps recent list to 5 rows');
    assert.strictEqual(allRes.recent5[0].id, 's5', '[G5-4-1d] Recent list ordered newest first');

    const examOnlyRes = mergeTrendSessions(studyHistory, examHistory, { tab: 'exam', deckId: 'all', decks });
    assert.strictEqual(examOnlyRes.totalMatched, 2, '[G5-4-2a] Chỉ Thi thử tab isolates 2 exam entries');
    assert.deepStrictEqual(examOnlyRes.points.map((p) => p.pct), [50, 80], '[G5-4-2b] Exam points sorted chronologically');

    const deck1Res = mergeTrendSessions(studyHistory, examHistory, { tab: 'all', deckId: 'd1', decks });
    assert.deepStrictEqual(deck1Res.points.map((p) => p.pct), [60, 80, 90, 90], '[G5-4-3] Isolating d1 shows attempt progression');

    // DOM render verification with zero inline style=
    const els = {
      'stats-exam-trend': makeMockEl('div', 'stats-exam-trend'),
      'stats-exam-trend-summary': makeMockEl('span', 'stats-exam-trend-summary'),
      'stats-trend-tab-all': makeMockEl('button', 'stats-trend-tab-all'),
      'stats-trend-tab-exam': makeMockEl('button', 'stats-trend-tab-exam'),
      'stats-trend-deck-filter': makeMockEl('select', 'stats-trend-deck-filter')
    };
    global.document = { getElementById: (id) => els[id] || null };

    const ctx = Object.assign(Object.create(null), statsModule, {
      _statsTrendCache: { examHistory, studyHistory, decks }
    });
    ctx.renderExamScoreTrend(examHistory, studyHistory, { decks });

    const trendHtml = els['stats-exam-trend'].innerHTML;
    assert.strictEqual(els['stats-trend-deck-filter'].hidden, false, '[G5-4-4a] Deck filter shown when >=2 decks');
    assert(!trendHtml.includes('<script>') && trendHtml.includes('&lt;script&gt;'), '[G5-4-4b] Escapes HTML in deck names');
    assert.strictEqual((trendHtml.match(/class="stats-recent-session-row"/g) || []).length, 5, '[G5-4-4c] Renders exactly 5 recent session rows');
    assert(!/\sstyle\s*=/i.test(trendHtml), '[G5-4-4d] Trend + recent sessions HTML emits zero inline style=');

    ctx.setStatsTrendTab('exam');
    assert.strictEqual(els['stats-trend-tab-exam'].getAttribute('aria-selected'), 'true', '[G5-4-5a] Switching tab updates aria-selected');
    assert.strictEqual((els['stats-exam-trend'].innerHTML.match(/class="exam-trend-dot"/g) || []).length, 2, '[G5-4-5b] Exam tab renders 2 exam dots');

    ctx.setStatsTrendTab('all');
    ctx.setStatsTrendDeckFilter('d1');
    assert.strictEqual((els['stats-exam-trend'].innerHTML.match(/class="exam-trend-dot"/g) || []).length, 4, '[G5-4-6] Deck filter isolates 4 dots for d1');
  } finally {
    if (prevDoc === undefined) delete global.document; else global.document = prevDoc;
  }
});

test('[Wave G5-5] computeDeckPerformanceRows & Per-Deck Breakdown tab rendering', () => {
  const prevDoc = global.document;
  try {
    const subjects = [{ id: 's1', name: 'Toán' }, { id: 's2', name: 'Lý' }];
    const decks = [
      { id: 'd1', name: 'Bộ Đã Ôn', subjectId: 's1' },
      { id: 'd2', name: 'Bộ Fallback Session', subjectId: 's2' },
      { id: 'd3', name: 'Bộ Chưa Học', subjectId: 's1' },
      { id: 'd_empty', name: 'Bộ Rỗng', subjectId: 's1' }
    ];
    const cards = [
      { id: 'c1', deckId: 'd1', srs: { state: 'review' }, stats: { reviewsCount: 3, correctCount: 2, incorrectCount: 1 } },
      { id: 'c2', deckId: 'd1', srs: { state: 'new' }, stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0 } },
      { id: 'c3', deckId: 'd2', srs: { state: 'new' }, stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0 } },
      { id: 'c4', deckId: 'd3', srs: { state: 'new' }, stats: { reviewsCount: 0, correctCount: 0, incorrectCount: 0 } }
    ];
    const studyHistory = [
      { id: 'h1', ts: 1000, mode: 'srs', deckId: 'd1', correct: 7, total: 10, accuracyPct: 70 },
      { id: 'h2', ts: 3000, mode: 'cram', deckId: 'd1', correct: 9, total: 10, accuracyPct: 90 },
      { id: 'h3', ts: 2000, mode: 'flashcard', deckId: 'd2', correct: 4, total: 5, accuracyPct: 80 }
    ];

    const rows = computeDeckPerformanceRows(decks, subjects, cards, studyHistory);
    assert.strictEqual(rows.length, 3, '[G5-5-1a] Excludes empty deck with 0 cards and 0 sessions');
    assert.strictEqual(rows[0].deckId, 'd1', '[G5-5-1b] Most recently practiced deck sorts first');
    assert.strictEqual(rows[0].completedSessions, 2, '[G5-5-1c] Counts 2 completed sessions for d1');
    assert.strictEqual(rows[0].studiedCards, 1, '[G5-5-1d] Counts 1 studied card out of 2');
    assert.strictEqual(rows[0].avgAccuracyPct, 67, '[G5-5-1e] Uses card-level accuracy 2/3 = 67%');
    assert.strictEqual(rows[0].latestSessionPct, 90, '[G5-5-1f] Extracts latest session pct (90%)');
    assert.strictEqual(rows[1].deckId, 'd2', '[G5-5-1g] d2 sorts second by latestSessionTs=2000');
    assert.strictEqual(rows[1].avgAccuracyPct, 80, '[G5-5-1h] Falls back to session average when card stats empty');
    assert.strictEqual(rows[2].completedSessions, 0, '[G5-5-1i] Handles 0-session deck cleanly');
    assert.strictEqual(rows[2].avgAccuracyPct, null, '[G5-5-1j] 0-session unstudied deck has null avgAccuracyPct');

    const listEl = makeMockEl('div', 'stats-deck-performance-list');
    const deckTab = makeMockEl('button', 'stats-breakdown-tab-deck');
    const subjTab = makeMockEl('button', 'stats-breakdown-tab-subject');
    const deckPanel = makeMockEl('div', 'stats-panel-deck');
    const subjPanel = makeMockEl('div', 'stats-panel-subject');
    global.document = {
      getElementById: (id) => ({
        'stats-deck-performance-list': listEl,
        'stats-breakdown-tab-deck': deckTab,
        'stats-breakdown-tab-subject': subjTab,
        'stats-panel-deck': deckPanel,
        'stats-panel-subject': subjPanel
      }[id] || null)
    };

    statsModule.renderDeckPerformanceList(decks, subjects, cards, studyHistory);
    assert(listEl.innerHTML.includes('2 lượt') && listEl.innerHTML.includes('Gần nhất: 90%'), '[G5-5-2a] Renders session count and latest pct');
    assert(listEl.innerHTML.includes('Chưa hoàn thành lượt nào'), '[G5-5-2b] Renders 0-session copy');
    assert(!/\sstyle\s*=/i.test(listEl.innerHTML), '[G5-5-2c] Deck performance HTML emits zero inline style=');

    const tabCtx = Object.assign(Object.create(null), statsModule);
    tabCtx.setStatsBreakdownTab('subject');
    assert.strictEqual(deckPanel.hidden, true, '[G5-5-3a] Switching to Theo Môn hides deck panel');
    assert.strictEqual(subjPanel.hidden, false, '[G5-5-3b] Switching to Theo Môn shows subject panel');
    tabCtx.setStatsBreakdownTab('deck');
    assert.strictEqual(deckPanel.hidden, false, '[G5-5-3c] Switching back to Theo Bộ thẻ shows deck panel');
  } finally {
    if (prevDoc === undefined) delete global.document; else global.document = prevDoc;
  }
});

test('[Wave G5-6] Static guardrails: bank label, SW v4.30.0, DB_VERSION=3, zero inline style & CSS caps', () => {
  const bankJs = readProjectFile('js/modules/bank.js');
  const statsJs = readProjectFile('js/modules/stats.js');
  const indexHtml = readProjectFile('index.html');
  const styleCss = readProjectFile('css/style.css');
  const themeCss = readProjectFile('css/theme.css');
  const dbJs = readProjectFile('js/db.js');

  assert(bankJs.includes("'Mọi chủ đề'") && !bankJs.includes('Chọn chủ đề / chương'), '[G5-6-1] bank.js resets topic label to Mọi chủ đề');
  const swPath = path.join(ROOT_DIR, 'sw.js');
  delete require.cache[require.resolve(swPath)];
  const { CACHE_VERSION_PREFIX } = require(swPath);
  assert.match(CACHE_VERSION_PREFIX, /^tinhminhlakey-v4\.(3[0-9]|[4-9][0-9])\.[0-9]+$/, '[G5-6-2] sw.js bumped to tinhminhlakey-v4.30.0 or newer');
  assert(/DB_VERSION\s*=\s*3\b/.test(dbJs), '[G5-6-3] DB_VERSION remains 3');
  assert(!/\sstyle\s*=/i.test(indexHtml), '[G5-6-4a] index.html has zero inline style=');
  assert(!/\sstyle\s*=\s*["'`]/i.test(statsJs), '[G5-6-4b] stats.js has zero inline style=');

  const importantCount = ((styleCss + themeCss).match(/!important/g) || []).length;
  assert(importantCount <= 67, `[G5-6-5] Total !important (${importantCount}) <= 67`);
  assert(!/\)\s+:/.test(styleCss), '[G5-6-6] Zero ) : descendant selectors in style.css');
  const outsideRootStyle = styleCss.replace(/:root\s*\{[\s\S]*?\}/g, '');
  assert(!/z-index\s*:\s*[0-9]{2,}/.test(outsideRootStyle), '[G5-6-7] Zero magic z-index >= 10 in style.css');
});
