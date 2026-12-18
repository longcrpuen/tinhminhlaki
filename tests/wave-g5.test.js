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
const { studyUndoModule } = require(path.join(ROOT_DIR, 'js/modules/study/study-undo.js'));
const { studyTopicPickerModule } = require(path.join(ROOT_DIR, 'js/modules/study/study-topic-picker.js'));
const { examModule } = require(path.join(ROOT_DIR, 'js/modules/exam.js'));
const { importModule } = require(path.join(ROOT_DIR, 'js/modules/import.js'));
const {
  statsModule,
  mergeTrendSessions,
  computeDeckPerformanceRows
} = require(path.join(ROOT_DIR, 'js/modules/stats.js'));
const { eventsModule } = require(path.join(ROOT_DIR, 'js/modules/events.js'));
const { richTextModule } = require(path.join(ROOT_DIR, 'js/modules/rich-text.js'));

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
    const ddLabelEl = makeMockEl('span', 'stats-trend-deck-dropdown-label');
    ddLabelEl.textContent = 'Tất cả bộ thẻ';
    const ddMenuEl = makeMockEl('div', 'stats-trend-deck-dropdown-menu');
    const ddWrapEl = makeMockEl('div', 'stats-trend-deck-dropdown-wrap');
    ddWrapEl.hidden = true;
    const els = {
      'stats-exam-trend': makeMockEl('div', 'stats-exam-trend'),
      'stats-exam-trend-summary': makeMockEl('span', 'stats-exam-trend-summary'),
      'stats-trend-tab-all': makeMockEl('button', 'stats-trend-tab-all'),
      'stats-trend-tab-exam': makeMockEl('button', 'stats-trend-tab-exam'),
      'stats-trend-deck-filter': makeMockEl('select', 'stats-trend-deck-filter'),
      'stats-trend-deck-dropdown-wrap': ddWrapEl,
      'stats-trend-deck-dropdown-label': ddLabelEl,
      'stats-trend-deck-dropdown-menu': ddMenuEl
    };
    global.document = {
      getElementById: (id) => els[id] || null,
      querySelectorAll: () => []
    };

    const ctx = Object.assign(Object.create(null), statsModule, {
      _statsTrendCache: { examHistory, studyHistory, decks }
    });
    ctx.renderExamScoreTrend(examHistory, studyHistory, { decks });

    const trendHtml = els['stats-exam-trend'].innerHTML;
    assert.strictEqual(els['stats-trend-deck-filter'].hidden, false, '[G5-4-4a] Deck filter shown when >=2 decks');
    assert.strictEqual(ddWrapEl.hidden, false, '[G5-4-4a2] Custom deck dropdown wrapper shown when >=2 decks');
    assert(ddMenuEl.innerHTML.includes('data-action="select-stats-trend-deck"') && ddMenuEl.innerHTML.includes('data-deck-id="d1"') && ddMenuEl.innerHTML.includes('&lt;script&gt;'), '[G5-4-4a3] Custom deck dropdown populates escaped deck items');
    assert.strictEqual(ddLabelEl.textContent, 'Tất cả bộ thẻ', '[G5-4-4a4] Custom deck dropdown label defaults to Tất cả bộ thẻ');
    assert(!trendHtml.includes('<script>') && trendHtml.includes('&lt;script&gt;'), '[G5-4-4b] Escapes HTML in deck names');
    assert.strictEqual((trendHtml.match(/class="stats-recent-session-row"/g) || []).length, 5, '[G5-4-4c] Renders exactly 5 recent session rows');
    assert(!/\sstyle\s*=/i.test(trendHtml), '[G5-4-4d] Trend + recent sessions HTML emits zero inline style=');

    ctx.setStatsTrendTab('exam');
    assert.strictEqual(els['stats-trend-tab-exam'].getAttribute('aria-selected'), 'true', '[G5-4-5a] Switching tab updates aria-selected');
    assert.strictEqual((els['stats-exam-trend'].innerHTML.match(/class="exam-trend-dot"/g) || []).length, 2, '[G5-4-5b] Exam tab renders 2 exam dots');

    // Legacy exam-only render hides both <select> and custom dropdown wrapper & closes open menu
    ddWrapEl.classList.add('open');
    ctx.renderExamScoreTrend(examHistory);
    assert.strictEqual(els['stats-trend-deck-filter'].hidden, true, '[G5-4-5c] Deck filter select hidden when <2 decks');
    assert.strictEqual(ddWrapEl.hidden, true, '[G5-4-5d] Custom deck dropdown wrapper hidden when <2 decks');
    assert.strictEqual(ddWrapEl.classList.contains('open'), false, '[G5-4-5e] Custom deck dropdown closes when hidden');

    ctx.renderExamScoreTrend(examHistory, studyHistory, { decks });
    ctx.setStatsTrendTab('all');
    ctx.setStatsTrendDeckFilter('d1');
    assert.strictEqual((els['stats-exam-trend'].innerHTML.match(/class="exam-trend-dot"/g) || []).length, 4, '[G5-4-6] Deck filter isolates 4 dots for d1');
    assert.strictEqual(ddLabelEl.textContent, 'Giải tích 1', '[G5-4-6b] Custom deck dropdown label syncs to active deck name');

    // Events module selection updates #stats-trend-deck-filter.value and #import-csv-delimiter.value
    const csvDelimSelect = makeMockEl('select', 'import-csv-delimiter');
    csvDelimSelect.value = 'auto';
    const csvDelimLabel = makeMockEl('span', 'import-csv-delimiter-dropdown-label');
    csvDelimLabel.textContent = 'Tự động';
    els['import-csv-delimiter'] = csvDelimSelect;
    els['import-csv-delimiter-dropdown-label'] = csvDelimLabel;

    let csvChangeCount = 0;
    let closeCount = 0;
    const evCtx = Object.assign(Object.create(null), statsModule, eventsModule, {
      _statsTrendCache: { examHistory, studyHistory, decks },
      _statsTrendTab: 'all',
      closeAllCyberDropdowns() { closeCount++; },
      onCsvOptionsChange() { csvChangeCount++; }
    });
    evCtx._selectStatsTrendDeck('d2');
    assert.strictEqual(els['stats-trend-deck-filter'].value, 'd2', '[G5-4-7a] Selecting deck item updates #stats-trend-deck-filter.value');
    assert.strictEqual(ddLabelEl.textContent, 'Đại số <script>', '[G5-4-7b] Selecting deck item updates label textContent');
    evCtx._selectImportCsvDelimiter('\t');
    assert.strictEqual(csvDelimSelect.value, '\t', '[G5-4-7c] Selecting tab delimiter updates #import-csv-delimiter.value cleanly');
    assert.strictEqual(csvDelimLabel.textContent, 'Tab (Anki/TSV)', '[G5-4-7d] Selecting tab delimiter updates dropdown label');
    assert.strictEqual(csvChangeCount, 1, '[G5-4-7e] Selecting CSV delimiter triggers onCsvOptionsChange');
    assert.strictEqual(closeCount, 2, '[G5-4-7f] Both dropdown selections close open cyber-dropdown menus');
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

  const selectTags = indexHtml.match(/<select\b[^>]*>/gi) || [];
  assert(selectTags.length >= 30, `[G5-6-8a] Expected all <select> tags in index.html (${selectTags.length})`);
  const exposedSelects = selectTags.filter((tag) => !/\bclass\s*=\s*["'][^"']*\bis-hidden\b[^"']*["']/i.test(tag));
  assert.deepStrictEqual(exposedSelects, [], `[G5-6-8b] Zero exposed native <select> elements in index.html (found: ${exposedSelects.join(', ')})`);
});

test('[Wave G5-7] First-Try Accuracy for SM-2 (SRS) and Cram, plus Undo and Guess-Override parity', async () => {
  const prevDoc = global.document;
  const prevDb = global.db;
  const prevSounds = global.sounds;
  const prevSrs = global.SRS;

  try {
    const recorded = [];
    const batteryCalls = [];
    const metaStore = new Map();
    const cardsMap = new Map([
      ['s_c1', { id: 's_c1', deckId: 'd1', srs: { state: 'new', repetition: 0 } }],
      ['s_c2', { id: 's_c2', deckId: 'd1', srs: { state: 'new', repetition: 0 } }]
    ]);
    global.sounds = { playFanfare() {}, playBatteryCharged() {}, playCorrect() {}, playIncorrect() {} };
    global.SRS = {
      calculateNext(srs, rating) {
        const prev = srs || { repetition: 0, interval: 0, easeFactor: 2.5, state: 'new' };
        return {
          ...prev,
          repetition: rating === 1 ? 0 : (prev.repetition || 0) + 1,
          state: rating === 1 ? 'learning' : 'review'
        };
      }
    };
    global.db = {
      async saveCard() {},
      async logReview(entry) { return { id: `log_${Date.now()}`, ...entry }; },
      async deleteLog() {},
      async getMeta(k, d) { return metaStore.has(k) ? metaStore.get(k) : d; },
      async setMeta(k, v) { metaStore.set(k, v); },
      async getCard(id) { return cardsMap.get(id) || null; },
      async recordStudySession(entry) {
        recorded.push(entry);
        return { id: `sess_${recorded.length}`, ...entry };
      }
    };

    const modalEl = makeMockEl('div', 'modal-session-complete');
    const ratioEl = makeMockEl('div', 'complete-correct-ratio');
    const msgEl = makeMockEl('div', 'complete-message');
    const els = {
      'modal-session-complete': modalEl,
      'complete-correct-ratio': ratioEl,
      'complete-message': msgEl,
      'result-battery-pct': makeMockEl('span', 'result-battery-pct')
    };
    global.document = {
      body: makeMockEl('body'),
      getElementById: (id) => els[id] || null,
      querySelector: () => null,
      querySelectorAll: () => []
    };

    const makeStudyCtx = () => Object.assign(Object.create(null), studySessionModule, studyUndoModule, {
      clearPerQuestionTimer() {},
      clearActiveSessionState() {},
      animateCompletionBattery(correct, total, pct) {
        batteryCalls.push({ correct, total, pct });
      },
      ensureModalMounted: () => modalEl,
      markDbDirty() {},
      saveActiveSessionState() {},
      renderActiveStudyCard() {},
      showToast() {},
      navigateTo() {},
      _syncCramBadgeUI() {},
      _syncStudyUndoButtonUI() {},
      _syncQuizGuessOverrideUI() {},
      _clonePlain(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
    });

    // (a) SRS session with 3 cards: 1 fails first try, re-queues, succeeds on retry -> records 2/3 (67%)
    const srsCtx = makeStudyCtx();
    const sCards = [
      { id: 's_c1', deckId: 'd1', srs: { state: 'new', repetition: 0 } },
      { id: 's_c2', deckId: 'd1', srs: { state: 'new', repetition: 0 } },
      { id: 's_c3', deckId: 'd1', srs: { state: 'new', repetition: 0 } }
    ];
    srsCtx._isCompletingSession = false;
    srsCtx.activeSession = {
      mode: 'srs',
      cramMode: false,
      deckId: 'd1',
      cards: [...sCards],
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      userAnswers: {},
      answeredList: [],
      startTime: Date.now() - 10000
    };
    await srsCtx._applyStudyAnswerPersistence(srsCtx.activeSession, sCards[0], { isCorrect: false, rating: 1, mode: 'srs' });
    srsCtx.activeSession.incorrectCount++;
    srsCtx.activeSession.currentIndex = 1;
    await srsCtx._applyStudyAnswerPersistence(srsCtx.activeSession, sCards[1], { isCorrect: true, rating: 3, mode: 'srs' });
    srsCtx.activeSession.correctCount++;
    srsCtx.activeSession.currentIndex = 2;
    await srsCtx._applyStudyAnswerPersistence(srsCtx.activeSession, sCards[2], { isCorrect: true, rating: 3, mode: 'srs' });
    srsCtx.activeSession.correctCount++;
    // Re-queued s_c1 at index 3 succeeds on retry
    srsCtx.activeSession.currentIndex = 3;
    await srsCtx._applyStudyAnswerPersistence(srsCtx.activeSession, sCards[0], { isCorrect: true, rating: 3, mode: 'srs' });
    srsCtx.activeSession.correctCount++;

    assert.strictEqual(srsCtx.activeSession.firstTryResults.s_c1, false, '[G5-7a-1] Retry success does not overwrite first-try false');
    assert.strictEqual(srsCtx.activeSession.srsMasteredIds.length, 3, '[G5-7a-2] All 3 cards mastered in-session');
    srsCtx.completeSession();
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(recorded[0].correct, 2, '[G5-7a-3] SRS session records first-try correct=2');
    assert.strictEqual(recorded[0].total, 3, '[G5-7a-4] SRS session records total=3');
    assert.deepStrictEqual(batteryCalls[0], { correct: 2, total: 3, pct: 67 }, '[G5-7a-5] Battery animates 67% first-try accuracy');
    assert.strictEqual(ratioEl.textContent, '2 / 3 đúng lần đầu (đã thuộc 3/3)', '[G5-7a-6] Modal ratio shows first-try and mastered counts');

    // (b) Cram session with 2 cards: 1 fails first try then is mastered on retry -> records 1/2 (50%)
    const cramCtx = makeStudyCtx();
    const cCards = [
      { id: 'cr_1', deckId: 'd2', srs: { state: 'review', repetition: 2 } },
      { id: 'cr_2', deckId: 'd2', srs: { state: 'review', repetition: 2 } }
    ];
    cramCtx._isCompletingSession = false;
    cramCtx.activeSession = {
      mode: 'free',
      cramMode: true,
      deckId: 'd2',
      cards: [...cCards],
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      userAnswers: {},
      answeredList: [],
      startTime: Date.now() - 8000
    };
    await cramCtx._applyStudyAnswerPersistence(cramCtx.activeSession, cCards[0], { isCorrect: false, rating: 1, mode: 'cram' });
    cramCtx.activeSession.incorrectCount++;
    cramCtx.activeSession.currentIndex = 1;
    await cramCtx._applyStudyAnswerPersistence(cramCtx.activeSession, cCards[1], { isCorrect: true, rating: 3, mode: 'cram' });
    cramCtx.activeSession.correctCount++;
    cramCtx.activeSession.currentIndex = 2;
    await cramCtx._applyStudyAnswerPersistence(cramCtx.activeSession, cCards[0], { isCorrect: true, rating: 3, mode: 'cram' });
    cramCtx.activeSession.correctCount++;

    assert.strictEqual(cramCtx.activeSession.firstTryResults.cr_1, false, '[G5-7b-1] Cram retry success keeps firstTryResults.cr_1=false');
    cramCtx.completeSession();
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(recorded[1].correct, 1, '[G5-7b-2] Cram session records first-try correct=1');
    assert.strictEqual(recorded[1].total, 2, '[G5-7b-3] Cram session records total=2');
    assert.deepStrictEqual(batteryCalls[1], { correct: 1, total: 2, pct: 50 }, '[G5-7b-4] Battery animates 50% first-try accuracy');
    assert.strictEqual(ratioEl.textContent, '1 / 2 đúng lần đầu (đã thuộc 2/2)', '[G5-7b-5] Cram modal ratio shows first-try and mastered counts');

    // (c) Undo on a first-try answer removes firstTryResults entry so re-answering correctly counts as first-try correct
    const undoCtx = makeStudyCtx();
    const uCard = { id: 'u_1', deckId: 'd1', srs: { state: 'new', repetition: 0 }, stats: {} };
    undoCtx.activeSession = {
      mode: 'srs',
      cramMode: false,
      cards: [uCard],
      currentIndex: 0,
      correctCount: 0,
      incorrectCount: 0,
      userAnswers: {},
      answeredList: []
    };
    const snap1 = undoCtx._createStudyActionSnapshot(undoCtx.activeSession, uCard);
    await undoCtx._applyStudyAnswerPersistence(undoCtx.activeSession, uCard, { isCorrect: false, rating: 1, mode: 'srs', snapshot: snap1 });
    assert.strictEqual(undoCtx.activeSession.firstTryResults.u_1, false, '[G5-7c-1] Initial wrong answer records firstTryResults.u_1=false');
    await undoCtx.undoLastStudyAction();
    assert.strictEqual(Object.prototype.hasOwnProperty.call(undoCtx.activeSession.firstTryResults, 'u_1'), false, '[G5-7c-2] Undo removes firstTryResults.u_1');
    const snap2 = undoCtx._createStudyActionSnapshot(undoCtx.activeSession, uCard);
    await undoCtx._applyStudyAnswerPersistence(undoCtx.activeSession, uCard, { isCorrect: true, rating: 3, mode: 'srs', snapshot: snap2 });
    assert.strictEqual(undoCtx.activeSession.firstTryResults.u_1, true, '[G5-7c-3] Re-answering correctly after undo records firstTryResults.u_1=true');

    // (d) Guess-override on a first-try correct card flips its firstTryResults entry to false
    const ovCtx = makeStudyCtx();
    const ovCard = { id: 'ov_1', deckId: 'd1', srs: { state: 'new', repetition: 0 }, stats: {} };
    ovCtx.activeSession = {
      mode: 'srs',
      cramMode: false,
      cards: [ovCard],
      currentIndex: 0,
      correctCount: 1,
      incorrectCount: 0,
      userAnswers: { 0: { isCorrect: true } },
      answeredList: [0]
    };
    const ovSnap = ovCtx._createStudyActionSnapshot(ovCtx.activeSession, ovCard);
    await ovCtx._applyStudyAnswerPersistence(ovCtx.activeSession, ovCard, { isCorrect: true, rating: 3, mode: 'srs', snapshot: ovSnap });
    assert.strictEqual(ovCtx.activeSession.firstTryResults.ov_1, true, '[G5-7d-1] Initial correct answer records firstTryResults.ov_1=true');
    const didOverride = await ovCtx.overrideQuizAnswerRating(1);
    assert.strictEqual(didOverride, true, '[G5-7d-2] overrideQuizAnswerRating(1) succeeds');
    assert.strictEqual(ovCtx.activeSession.firstTryResults.ov_1, false, '[G5-7d-3] Guess-override flips firstTryResults.ov_1 to false');

    // (e) saveActiveSessionState & resumeSavedSession preserve firstTryResults across reload
    const persistCtx = Object.assign(Object.create(null), studySessionModule, {
      showToast() {},
      navigateTo() {}
    });
    persistCtx.activeSession = {
      mode: 'srs',
      deckId: 'd1',
      cards: [cardsMap.get('s_c1'), cardsMap.get('s_c2')],
      currentIndex: 1,
      srsUniqueIds: ['s_c1', 's_c2'],
      srsMasteredIds: ['s_c2'],
      srsRetryCounts: { s_c1: 1 },
      firstTryResults: { s_c1: false, s_c2: true },
      userAnswers: {},
      startTime: Date.now()
    };
    persistCtx.saveActiveSessionState(true);
    persistCtx.activeSession = null;
    await persistCtx.resumeSavedSession();
    assert.deepStrictEqual(
      persistCtx.activeSession.firstTryResults,
      { s_c1: false, s_c2: true },
      '[G5-7e] saveActiveSessionState + resumeSavedSession round-trips firstTryResults'
    );
  } finally {
    if (prevDoc === undefined) delete global.document; else global.document = prevDoc;
    if (prevDb === undefined) delete global.db; else global.db = prevDb;
    if (prevSounds === undefined) delete global.sounds; else global.sounds = prevSounds;
    if (prevSrs === undefined) delete global.SRS; else global.SRS = prevSrs;
  }
});

test('[v4.30.4-1] Natural Vietnamese topic sorting & modal DB read cache', async () => {
  const prevDb = global.db;
  try {
    const unsorted = [
      ['Chương 10', 4],
      ['Chương chung', 9],
      ['Chương 2', 3],
      ['Chương 1', 5],
      ['Chương 9', 2]
    ];
    const sortedNames = studyTopicPickerModule._sortTopicEntries(unsorted).map(([name]) => name);
    assert.deepStrictEqual(
      sortedNames,
      ['Chương 1', 'Chương 2', 'Chương 9', 'Chương 10', 'Chương chung'],
      '[v4.30.4-1a] Natural Vietnamese numeric sort places Chương 1..2..9..10 in order with Chương chung last'
    );

    let dbCalls = 0;
    global.db = {
      async getAllCards() { dbCalls++; return [{ id: 'c1', deckId: 'd1', topic: 'Chương 1' }]; },
      async getAllDecks() { dbCalls++; return [{ id: 'd1', subjectId: 's1', name: 'Deck 1' }]; },
      async getAllSubjects() { dbCalls++; return [{ id: 's1', name: 'Môn 1' }]; }
    };
    const pickerCtx = Object.assign(Object.create(null), studyTopicPickerModule);
    const c1 = await pickerCtx._getTopicPickerCache();
    const c2 = await pickerCtx._getTopicPickerCache();
    assert.strictEqual(c1, c2, '[v4.30.4-1b] _getTopicPickerCache reuses cached snapshot while modal is open');
    assert.strictEqual(dbCalls, 3, '[v4.30.4-1c] IndexedDB queried once (3 stores) instead of every click');
    pickerCtx._topicPickerCache = null;
    await pickerCtx._getTopicPickerCache();
    assert.strictEqual(dbCalls, 6, '[v4.30.4-1d] Clearing _topicPickerCache triggers fresh DB read on next open');
  } finally {
    if (prevDb === undefined) delete global.db; else global.db = prevDb;
  }
});

test('[v4.30.4-2] smartShuffleOptions: letter-reference lock, catch-all pin, and anti-false-positive guard', () => {
  const mkOpts = (texts) => texts.map((text, idx) => ({ id: String.fromCharCode(97 + idx), text, originalIdx: idx, isCorrect: idx === 0 }));
  const textsOf = (arr) => arr.map((o) => o.text);

  // Rule A: Letter-referenced options must NEVER shuffle
  const lockedCases = [
    ['Phương án 1', 'Phương án 2', 'Phương án 3', 'Cả A và B đều đúng'],
    ['First option', 'Second option', 'Third option', 'Both A and B'],
    ['Ý thứ nhất', 'Ý thứ hai', 'Ý thứ ba', 'Đáp án A, B và C đều đúng'],
    ['Alpha', 'Beta', 'Gamma', 'A, B, and C'],
    ['Lựa chọn 1', 'Lựa chọn 2', 'Lựa chọn 3', 'Ngoại trừ A'],
    ['Choice 1', 'Choice 2', 'Choice 3', 'All except A'],
    ['Mục 1', 'Mục 2', 'Mục 3', 'A & B']
  ];
  for (const list of lockedCases) {
    const input = mkOpts(list);
    for (let trial = 0; trial < 20; trial++) {
      assert.deepStrictEqual(
        textsOf(examModule.smartShuffleOptions(input)),
        list,
        `[v4.30.4-2a] Rule A preserves exact order for "${list[3]}"`
      );
    }
  }

  // Rule B: Catch-all options must stay pinned at the bottom while others shuffle
  const catchAllCases = [
    ['Đáp án 1', 'Đáp án 2', 'Đáp án 3', 'Tất cả đều đúng'],
    ['Option 1', 'Option 2', 'Option 3', 'All of the above'],
    ['Lựa chọn 1', 'Lựa chọn 2', 'Lựa chọn 3', 'Không có đáp án nào đúng'],
    ['Ý 1', 'Ý 2', 'Ý 3', 'Cả 3 đều sai']
  ];
  for (const list of catchAllCases) {
    const input = mkOpts(list);
    let prefixShuffled = false;
    for (let trial = 0; trial < 40; trial++) {
      const out = textsOf(examModule.smartShuffleOptions(input));
      assert.strictEqual(out[out.length - 1], list[list.length - 1], `[v4.30.4-2b] Rule B pins "${list[3]}" to last slot`);
      if (out.slice(0, 3).join('|') !== list.slice(0, 3).join('|')) prefixShuffled = true;
    }
    assert(prefixShuffled, `[v4.30.4-2c] Rule B shuffles non-catch-all options for "${list[3]}"`);
  }

  // Rule C + Anti-false-positive guard: ordinary text with single letters MUST still shuffle
  const normalOpts = mkOpts([
    'Ngôn ngữ C và C++',
    'Declare a variable in memory',
    'Vitamin B12 deficiency',
    'Earn grade A except a penguin'
  ]);
  let normalShuffled = false;
  for (let trial = 0; trial < 40; trial++) {
    const out = textsOf(examModule.smartShuffleOptions(normalOpts));
    if (out.join('|') !== textsOf(normalOpts).join('|')) {
      normalShuffled = true;
      break;
    }
  }
  assert(normalShuffled, '[v4.30.4-2d] Anti-false-positive guard allows normal shuffle for "Ngôn ngữ C", "C++", "a variable", "vitamin B12", "grade A", "except a penguin"');
});

test('[v4.30.4-3] _resolveImportTargetDeck: duplicate deck guard across same/different subjects', async () => {
  const prevDb = global.db;
  const prevDoc = global.document;
  try {
    const decks = [
      { id: 'deck_1', name: 'Giải Tích 1', subjectId: 'subj_math' }
    ];
    const cardsByDeck = { deck_1: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }] };
    const savedDecks = [];
    global.db = {
      async getAllDecks() { return decks.slice(); },
      async getCardsByDeck(id) { return cardsByDeck[id] || []; },
      async saveDeck(d) {
        const created = { id: `deck_new_${savedDecks.length + 1}`, ...d };
        savedDecks.push(created);
        decks.push(created);
        return created;
      }
    };

    let focused = false;
    let selected = false;
    const mockNameInput = {
      value: '  giải   tích 1 ',
      focus() { focused = true; },
      select() { selected = true; }
    };
    global.document = {
      getElementById: (id) => (id === 'import-new-deck-name' ? mockNameInput : null)
    };

    const confirmCalls = [];
    const toasts = [];
    let confirmAnswer = true;
    const importCtx = Object.assign(Object.create(null), importModule, {
      async showConfirm(opts) {
        confirmCalls.push(opts);
        return confirmAnswer;
      },
      showToast(msg, type) {
        toasts.push({ msg, type });
      }
    });

    // (a) Same subject, case + whitespace duplicate -> Confirm merges into existing deck
    confirmAnswer = true;
    const mergedRes = await importCtx._resolveImportTargetDeck({
      targetDeckId: '__new__',
      targetSubjectId: 'subj_math',
      inputName: '  giải   tích 1 ',
      cardCount: 12,
      deckSelectId: 'import-deck-select',
      nameInputId: 'import-new-deck-name'
    });
    assert.strictEqual(confirmCalls.length, 1, '[v4.30.4-3a-1] Duplicate in same subject prompts showConfirm');
    assert.strictEqual(confirmCalls[0].title, 'Bộ thẻ đã tồn tại', '[v4.30.4-3a-2] Confirm dialog title matches spec');
    assert(confirmCalls[0].message.includes('(3 câu)') && confirmCalls[0].message.includes('12 câu mới'), '[v4.30.4-3a-3] Confirm message includes existing and new card counts');
    assert.strictEqual(confirmCalls[0].confirmText, 'Gộp vào bộ này', '[v4.30.4-3a-4] Confirm button text matches spec');
    assert.strictEqual(confirmCalls[0].cancelText, 'Đổi tên khác', '[v4.30.4-3a-5] Cancel button text matches spec');
    assert.strictEqual(mergedRes.deckId, 'deck_1', '[v4.30.4-3a-6] Confirm merges into existingDeck.id');
    assert.strictEqual(mergedRes.cancelled, false, '[v4.30.4-3a-7] Confirm returns cancelled=false');
    assert.strictEqual(savedDecks.length, 0, '[v4.30.4-3a-8] Confirm does not create a duplicate deck');

    // (b) Same subject duplicate -> Cancel aborts cleanly, keeps input intact, focuses & selects name input
    confirmAnswer = false;
    const cancelRes = await importCtx._resolveImportTargetDeck({
      targetDeckId: '__new__',
      targetSubjectId: 'subj_math',
      inputName: 'GIẢI TÍCH 1',
      cardCount: 5,
      deckSelectId: 'import-deck-select',
      nameInputId: 'import-new-deck-name'
    });
    assert.strictEqual(cancelRes.cancelled, true, '[v4.30.4-3b-1] Cancel returns { cancelled: true }');
    assert.strictEqual(focused && selected, true, '[v4.30.4-3b-2] Cancel focuses and selects deck name input');
    assert.strictEqual(mockNameInput.value, '  giải   tích 1 ', '[v4.30.4-3b-3] Cancel preserves input value');
    assert(toasts.some((t) => t.type === 'warning' && t.msg.includes('đổi tên bộ thẻ')), '[v4.30.4-3b-4] Cancel shows warning toast');

    // (c) Same deck name in a DIFFERENT subject -> allowed without collision or confirm prompt
    const prevConfirmCount = confirmCalls.length;
    const diffSubjRes = await importCtx._resolveImportTargetDeck({
      targetDeckId: '__new__',
      targetSubjectId: 'subj_physics',
      inputName: 'Giải Tích 1',
      cardCount: 8,
      deckSelectId: 'import-deck-select',
      nameInputId: 'import-new-deck-name'
    });
    assert.strictEqual(confirmCalls.length, prevConfirmCount, '[v4.30.4-3c-1] Different subject does NOT trigger false collision');
    assert.strictEqual(diffSubjRes.cancelled, false, '[v4.30.4-3c-2] Different subject succeeds cleanly');
    assert.strictEqual(savedDecks.length, 1, '[v4.30.4-3c-3] Different subject creates a new deck');
    assert.strictEqual(diffSubjRes.deckId, savedDecks[0].id, '[v4.30.4-3c-4] Returns newly created deck ID');
  } finally {
    if (prevDb === undefined) delete global.db; else global.db = prevDb;
    if (prevDoc === undefined) delete global.document; else global.document = prevDoc;
  }
});

test('[v4.30.4-4] formatRichText renders safe inline HTTPS images and rejects unsafe/code-wrapped URLs', () => {
  const ctx = Object.assign(Object.create(null), richTextModule);

  // (a) Bracketed HTTPS image URL (onthiez course asset)
  const bracketUrl = 'https://onthiez.com/public/images/course/487/lesson/1792059542_image.png';
  const bracketOut = ctx.formatRichText(`Quan sát hình: [${bracketUrl}]`);
  assert(
    bracketOut.includes('<img class="rich-inline-img"') &&
    bracketOut.includes(`src="${bracketUrl}"`) &&
    bracketOut.includes('alt="Hình minh họa"') &&
    bracketOut.includes('loading="lazy"') &&
    bracketOut.includes('decoding="async"') &&
    bracketOut.includes('referrerpolicy="no-referrer"'),
    '[v4.30.4-4a] Bracketed HTTPS PNG renders safe <img class="rich-inline-img" ... referrerpolicy="no-referrer">'
  );

  // (b) Markdown image syntax & query-string .webp with escaped alt & src
  const mdOut = ctx.formatRichText('![Sơ đồ "A&B" <x>](https://example.com/a.webp?v=2&mode=dark)');
  assert(
    mdOut.includes('<img class="rich-inline-img"') &&
    mdOut.includes('src="https://example.com/a.webp?v=2&amp;mode=dark"') &&
    mdOut.includes('alt="Sơ đồ &quot;A&amp;B&quot; &lt;x&gt;"') &&
    mdOut.includes('referrerpolicy="no-referrer"'),
    '[v4.30.4-4b-1] Markdown HTTPS webp renders <img> with escaped alt and src'
  );

  const webpBracketOut = ctx.formatRichText('[https://example.com/a.webp?v=2]');
  assert(
    webpBracketOut.includes('<img class="rich-inline-img"') &&
    webpBracketOut.includes('src="https://example.com/a.webp?v=2"') &&
    webpBracketOut.includes('alt="Hình minh họa"'),
    '[v4.30.4-4b-2] Bracketed HTTPS webp with query renders <img>'
  );

  const emptyAltOut = ctx.formatRichText('![   ](https://example.com/b.jpg)');
  assert(
    emptyAltOut.includes('src="https://example.com/b.jpg"') &&
    emptyAltOut.includes('alt="Hình minh họa"'),
    '[v4.30.4-4b-3] Blank markdown alt falls back to default alt'
  );

  // (c) Rejects http://, .svg, javascript:, data:, quote/paren injection, and ignores code blocks/inline code
  const rejectedInputs = [
    '[http://example.com/a.png]',
    '![alt](http://example.com/a.png)',
    '[https://example.com/a.svg]',
    '![alt](https://example.com/a.svg?v=1)',
    '[javascript:alert(1)]',
    '![alt](javascript:alert(1))',
    '[data:image/png;base64,AAAA]',
    '[https://example.com/a.png"onerror="alert(1)]',
    '![alt](https://example.com/a.png"onerror="alert(1))',
    '[https://example.com/a.png?a=1;b=2]',
    '[https://example.com/a(1).png]'
  ];
  for (const payload of rejectedInputs) {
    const out = ctx.formatRichText(payload);
    assert(!out.includes('<img'), `[v4.30.4-4c] Rejects unsafe/unsupported inline image payload: ${payload}`);
  }

  const inlineCodeOut = ctx.formatRichText('`[https://example.com/a.png]`');
  assert(
    !inlineCodeOut.includes('<img') &&
    inlineCodeOut.includes('<code class="inline-code">[https://example.com/a.png]</code>'),
    '[v4.30.4-4c-code1] Leaves bracketed URL inside inline code untouched'
  );

  const fencedCodeOut = ctx.formatRichText('```text\n[https://example.com/a.png]\n```');
  assert(
    !fencedCodeOut.includes('<img') &&
    fencedCodeOut.includes('<pre class="code-block"') &&
    fencedCodeOut.includes('[https://example.com/a.png]'),
    '[v4.30.4-4c-code2] Leaves bracketed URL inside fenced code block untouched'
  );

  // (d) Existing card.image allowlist remains strict
  assert.strictEqual(ctx.sanitizeImageUrl('https://evil.com/track.png'), '', '[v4.30.4-4d-1] sanitizeImageUrl still blocks external URLs');
  assert.strictEqual(ctx.isAllowedImageUrl('https://evil.com/track.png'), false, '[v4.30.4-4d-2] isAllowedImageUrl still blocks external URLs');
});

test('[v4.30.5-1] sw.js bypasses cross-origin fetch requests so external HTTPS images load directly', () => {
  const vm = require('node:vm');
  const swSrc = readProjectFile('sw.js');
  const listeners = new Map();
  const mockSelf = {
    location: { origin: 'https://tinhminhlakey.example', href: 'https://tinhminhlakey.example/' },
    addEventListener(type, fn) { listeners.set(type, fn); }
  };
  vm.runInNewContext(swSrc, {
    self: mockSelf,
    URL,
    caches: { match: async () => undefined, open: async () => ({ put: async () => {} }) },
    fetch: () => { throw new Error('SW must not fetch cross-origin requests'); },
    Response: { error: () => ({ ok: false }) }
  });

  const fetchHandler = listeners.get('fetch');
  assert(typeof fetchHandler === 'function', '[v4.30.5-1a] sw.js registers a fetch handler');

  let respondWithCalled = false;
  fetchHandler({
    request: { method: 'GET', url: 'https://onthiez.com/public/images/course/487/lesson/1792059542_image.png', mode: 'no-cors' },
    respondWith() { respondWithCalled = true; },
    waitUntil() {}
  });
  assert.strictEqual(respondWithCalled, false, '[v4.30.5-1b] Cross-origin GET bypasses event.respondWith');
  assert(/if\s*\(\s*!isSameOrigin\s*\)\s*\{\s*return;\s*\}/.test(swSrc), '[v4.30.5-1c] sw.js returns early on !isSameOrigin inside fetch handler');
});
