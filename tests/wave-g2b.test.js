const fs = require('fs');
const path = require('path');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  readProjectFile,
  loadLegacyGlobals,
  createAssertTracker
} = require('./helpers/test-env');

const { SRS } = loadLegacyGlobals();
const worker = require(path.join(ROOT_DIR, 'js/worker.js'));
const { statsModule } = require(path.join(ROOT_DIR, 'js/modules/stats.js'));
const { settingsModule } = require(path.join(ROOT_DIR, 'js/modules/settings.js'));
const { studyUndoModule } = require(path.join(ROOT_DIR, 'js/modules/study/study-undo.js'));

const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] wave-g2b.test.js: ${tracker.getCount()}`);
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
  const el = {
    tagName: tag.toUpperCase(),
    id,
    value: '',
    checked: false,
    disabled: false,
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
    get className() {
      return Array.from(classes).join(' ');
    },
    set className(val) {
      classes.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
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
    appendChild(child) {
      if (child && child._isFragment && Array.isArray(child.children)) {
        children.push(...child.children);
      } else {
        children.push(child);
      }
      return child;
    },
    children
  };
  return el;
}

test('[Wave G2b-1] FSRS-5 math invariants, SM-2 bootstrap, leech/rollover/fuzz, algorithm toggle & worker parity', async () => {
  const prevLocalStorage = global.localStorage;
  const prevDocument = global.document;
  const prevDb = global.db;
  const prevSrs = global.SRS;

  try {
    global.localStorage = createMockLocalStorage();
    global.SRS = SRS;

    // Default remains 'sm2'
    assert.strictEqual(SRS.getAlgorithm(), 'sm2', '[G2b-1-1] Default SRS algorithm is sm2');

    const fixedNow = new Date(2026, 11, 14, 15, 0, 0, 0).getTime();

    // Monotonic intervals across 4 ratings on: new card, same-day relearning, review card, and migrated SM-2 card
    const scenarios = [
      { label: 'new-card', srs: {} },
      { label: 'same-day-relearn', srs: { repetition: 0, interval: 0, fsrsStability: 0.40255, fsrsDifficulty: 7.1949, fsrsLastReview: fixedNow - 10 * 60 * 1000, state: 'learning' } },
      { label: 'review-card', srs: { repetition: 3, interval: 10, fsrsStability: 10, fsrsDifficulty: 5.5, fsrsLastReview: fixedNow - 10 * 86400000, state: 'review' } },
      { label: 'sm2-migrated', srs: { repetition: 3, interval: 12, easeFactor: 2.5, dueDate: fixedNow, state: 'review' } }
    ];

    for (const sc of scenarios) {
      const r1 = SRS.calculateNext(sc.srs, 1, { algorithm: 'fsrs', fuzz: false, now: fixedNow });
      const r2 = SRS.calculateNext(sc.srs, 2, { algorithm: 'fsrs', fuzz: false, now: fixedNow });
      const r3 = SRS.calculateNext(sc.srs, 3, { algorithm: 'fsrs', fuzz: false, now: fixedNow });
      const r4 = SRS.calculateNext(sc.srs, 4, { algorithm: 'fsrs', fuzz: false, now: fixedNow });

      assert.strictEqual(r1.interval, 0, `[G2b-1-2a] ${sc.label}: Again interval === 0`);
      assert.strictEqual(r1.state, 'learning', `[G2b-1-2b] ${sc.label}: Again state === learning`);
      assert(r1.interval < r2.interval, `[G2b-1-2c] ${sc.label}: Again < Hard (${r1.interval} < ${r2.interval})`);
      assert(r2.interval <= r3.interval, `[G2b-1-2d] ${sc.label}: Hard <= Good (${r2.interval} <= ${r3.interval})`);
      assert(r3.interval < r4.interval, `[G2b-1-2e] ${sc.label}: Good < Easy (${r3.interval} < ${r4.interval})`);
      assert(typeof r3.fsrsStability === 'number' && r3.fsrsStability > 0, `[G2b-1-2f] ${sc.label}: fsrsStability stored`);
      assert(r3.fsrsDifficulty >= 1 && r3.fsrsDifficulty <= 10, `[G2b-1-2g] ${sc.label}: fsrsDifficulty in [1,10]`);
      assert.strictEqual(r3.fsrsLastReview, fixedNow, `[G2b-1-2h] ${sc.label}: fsrsLastReview === now`);
    }

    // SM-2 -> FSRS-5 bootstrap preserves learned stability (>= prior interval on Good)
    const sm2Learned = { repetition: 4, interval: 15, easeFactor: 2.5, dueDate: fixedNow, state: 'review', lapses: 1 };
    const migratedGood = SRS.calculateNext(sm2Learned, 3, { algorithm: 'fsrs', fuzz: false, now: fixedNow });
    assert(migratedGood.interval >= 15, `[G2b-1-3] Migrated SM-2 card preserves stability (interval=${migratedGood.interval} >= 15)`);
    assert.strictEqual(migratedGood.state, 'mastered', '[G2b-1-3b] Migrated card interval >= 21 transitions to mastered');

    // Lapse & Leech at threshold 6, plus 04:00 rollover & buriedUntil/suspended preservation
    const preLeech = { repetition: 3, interval: 14, easeFactor: 2.5, fsrsStability: 14, fsrsDifficulty: 5, fsrsLastReview: fixedNow - 14 * 86400000, lapses: 5, state: 'review', suspended: false, buriedUntil: fixedNow + 5000 };
    const leeched = SRS.calculateNext(preLeech, 1, { algorithm: 'fsrs', fuzz: false, now: fixedNow });
    assert.strictEqual(leeched.lapses, 6, '[G2b-1-4a] FSRS lapse increments lapses to 6');
    assert.strictEqual(leeched.isLeech, true, '[G2b-1-4b] FSRS triggers isLeech at 6');
    assert.strictEqual(leeched.lapseInterval, 4, '[G2b-1-4c] FSRS keeps lapseInterval = round(14 * 0.25) = 4');
    assert.strictEqual(leeched.buriedUntil, fixedNow + 5000, '[G2b-1-4d] FSRS preserves buriedUntil');

    const dueDt = new Date(migratedGood.dueDate);
    assert.strictEqual(dueDt.getHours(), 4, '[G2b-1-5a] FSRS dueDate anchored to 04:00 local hour');
    assert.strictEqual(dueDt.getMinutes(), 0, '[G2b-1-5b] FSRS dueDate anchored to 04:00 minute');

    // Deterministic preview with fuzz: false
    SRS.setAlgorithm('fsrs');
    assert.strictEqual(SRS.getAlgorithm(), 'fsrs', '[G2b-1-6a] SRS.setAlgorithm switches to fsrs');
    const preview1 = SRS.getIntervalPreview({ repetition: 4, interval: 20, fsrsStability: 20, fsrsDifficulty: 5, state: 'review' }, 3);
    const preview2 = SRS.getIntervalPreview({ repetition: 4, interval: 20, fsrsStability: 20, fsrsDifficulty: 5, state: 'review' }, 3);
    assert.strictEqual(preview1, preview2, '[G2b-1-6b] getIntervalPreview is deterministic under FSRS-5');

    // Worker CALCULATE_SRS honors payload.algorithm
    const posted = [];
    global.self = {
      postMessage(msg) { posted.push(msg); }
    };
    const workerPath = path.join(ROOT_DIR, 'js/worker.js');
    delete require.cache[require.resolve(workerPath)];
    require(workerPath);
    global.self.onmessage({
      data: {
        id: 77,
        action: 'CALCULATE_SRS',
        payload: {
          currentSrs: sm2Learned,
          rating: 3,
          algorithm: 'fsrs',
          options: { fuzz: false, now: fixedNow }
        }
      }
    });
    assert.strictEqual(posted.length, 1, '[G2b-1-7a] Worker posts single CALCULATE_SRS response');
    assert.strictEqual(posted[0].success, true, '[G2b-1-7b] Worker CALCULATE_SRS succeeds');
    assert.deepStrictEqual(posted[0].result, migratedGood, '[G2b-1-7c] Worker CALCULATE_SRS matches SRS.calculateNext for FSRS-5');

    // Settings toggle persistence + SM-2 default restoration
    const sm2Btn = makeMockEl('button');
    sm2Btn.dataset.algorithm = 'sm2';
    const fsrsBtn = makeMockEl('button');
    fsrsBtn.dataset.algorithm = 'fsrs';
    const badgeEl = makeMockEl('span', 'srs-algorithm-badge');
    const savedMeta = new Map();
    global.db = {
      async setMeta(k, v) { savedMeta.set(k, v); }
    };
    global.document = {
      getElementById(id) { return id === 'srs-algorithm-badge' ? badgeEl : null; },
      querySelectorAll(sel) { return sel === '.srs-algo-btn[data-algorithm]' ? [sm2Btn, fsrsBtn] : []; }
    };
    const settingsCtx = { ...settingsModule, _viewRendered: { stats: true }, showToast() {} };
    settingsCtx.setSrsAlgorithm('fsrs', { silent: true });
    assert.strictEqual(SRS.getAlgorithm(), 'fsrs', '[G2b-1-8a] settingsModule.setSrsAlgorithm updates SRS');
    assert.strictEqual(savedMeta.get('srsAlgorithm'), 'fsrs', '[G2b-1-8b] settingsModule.setSrsAlgorithm persists db meta');
    assert.strictEqual(fsrsBtn.classList.contains('active'), true, '[G2b-1-8c] FSRS button becomes active');
    assert.strictEqual(sm2Btn.getAttribute('aria-checked'), 'false', '[G2b-1-8d] SM-2 button aria-checked=false');
    assert.strictEqual(badgeEl.textContent, 'Đang dùng: FSRS-5', '[G2b-1-8e] Badge reflects FSRS-5');
    assert.strictEqual(settingsCtx._viewRendered.stats, false, '[G2b-1-8f] Switching algorithm invalidates stats view');

    settingsCtx.setSrsAlgorithm('sm2', { silent: true });
    assert.strictEqual(SRS.getAlgorithm(), 'sm2', '[G2b-1-9] Switching back to SM-2 restores SM-2 behavior');
    const sm2Out = SRS.calculateNext({}, 3, { fuzz: false, now: fixedNow });
    assert.strictEqual(sm2Out.fsrsStability, undefined, '[G2b-1-9b] SM-2 output does not emit FSRS fields');
  } finally {
    SRS.setAlgorithm('sm2');
    delete global.self;
    if (prevLocalStorage === undefined) delete global.localStorage; else global.localStorage = prevLocalStorage;
    if (prevDocument === undefined) delete global.document; else global.document = prevDocument;
    if (prevDb === undefined) delete global.db; else global.db = prevDb;
    if (prevSrs === undefined) delete global.SRS; else global.SRS = prevSrs;
  }
});

test('[Wave G2b-2] 14-day Forecast bucketing across 04:00 rollover, exclusions & HTML bar chart rendering', () => {
  const prevDocument = global.document;
  try {
    // Test early morning (02:30) where study day started yesterday at 04:00
    const earlyMorningNow = new Date(2026, 11, 15, 2, 30, 0, 0).getTime();
    const todayRollover = new Date(2026, 11, 14, 4, 0, 0, 0).getTime();
    const tomorrowRollover = new Date(2026, 11, 15, 4, 0, 0, 0).getTime();
    const day3Rollover = new Date(2026, 11, 17, 4, 0, 0, 0).getTime();
    const day13Rollover = new Date(2026, 11, 27, 4, 0, 0, 0).getTime();
    const day14Rollover = new Date(2026, 11, 28, 4, 0, 0, 0).getTime();

    const cards = [
      { id: 'overdue', srs: { state: 'review', dueDate: todayRollover - 86400000 } },
      { id: 'due-tonight', srs: { state: 'learning', dueDate: earlyMorningNow + 30 * 60 * 1000 } },
      { id: 'due-day1', srs: { state: 'review', dueDate: tomorrowRollover } },
      { id: 'due-day3', srs: { state: 'mastered', dueDate: day3Rollover } },
      { id: 'due-day13', srs: { state: 'review', dueDate: day13Rollover } },
      { id: 'due-day14-out', srs: { state: 'review', dueDate: day14Rollover } },
      { id: 'suspended', srs: { state: 'review', dueDate: todayRollover, suspended: true } },
      { id: 'new-card', srs: { state: 'new', dueDate: todayRollover } }
    ];

    const workerRes = worker.computeStatsData(cards, [], null, earlyMorningNow);
    const modForecast = statsModule.computeReviewForecast(cards, earlyMorningNow);

    assert.strictEqual(workerRes.forecast.length, 14, '[G2b-2-1] Forecast has exactly 14 days');
    assert.deepStrictEqual(workerRes.forecast, modForecast, '[G2b-2-2] Worker and statsModule forecast are identical');
    assert.strictEqual(modForecast[0].label, 'Nay', '[G2b-2-3a] Day 0 label is Nay');
    assert.strictEqual(modForecast[0].count, 2, '[G2b-2-3b] Overdue + before 04:00 next day bucket into Day 0');
    assert.strictEqual(modForecast[0].overdue, 1, '[G2b-2-3c] Overdue counter tracks strictly <= now');
    assert.strictEqual(modForecast[1].count, 1, '[G2b-2-3d] Tomorrow 04:00 card lands in Day 1');
    assert.strictEqual(modForecast[3].count, 1, '[G2b-2-3e] Day 3 04:00 card lands in Day 3');
    assert.strictEqual(modForecast[13].count, 1, '[G2b-2-3f] Day 13 04:00 card lands in Day 13');
    const totalSum = modForecast.reduce((acc, d) => acc + d.count, 0);
    assert.strictEqual(totalSum, 5, '[G2b-2-4] Excluded suspended, new, and >= Day 14 cards');

    // Render populated vs empty forecast
    const chartEl = makeMockEl('div', 'stats-forecast-chart');
    const summaryEl = makeMockEl('span', 'stats-forecast-summary');
    global.document = {
      getElementById(id) {
        if (id === 'stats-forecast-chart') return chartEl;
        if (id === 'stats-forecast-summary') return summaryEl;
        return null;
      }
    };

    statsModule.renderReviewForecast(modForecast);
    assert.strictEqual(summaryEl.textContent, 'Tổng 14 ngày: 5 thẻ · Đỉnh: 2 thẻ', '[G2b-2-5a] Forecast summary shows total & peak');
    assert(chartEl.innerHTML.includes('forecast-bars') && chartEl.innerHTML.includes('is-today') && chartEl.innerHTML.includes('is-peak'), '[G2b-2-5b] Populated forecast renders pure HTML/CSS bars');

    statsModule.renderReviewForecast([]);
    assert.strictEqual(summaryEl.textContent, 'Tổng 14 ngày: 0 thẻ · Đỉnh: 0 thẻ', '[G2b-2-6a] Empty forecast summary shows 0');
    assert(chartEl.innerHTML.includes('Chưa có lịch ôn trong 14 ngày tới'), '[G2b-2-6b] Empty forecast renders graceful empty state');
  } finally {
    if (prevDocument === undefined) delete global.document; else global.document = prevDocument;
  }
});

test('[Wave G2b-3] True Retention exclusions, legacy fallback, null pct & study-undo prevState stamp', async () => {
  const prevDb = global.db;
  const prevSrs = global.SRS;

  try {
    // Verify computeTrueRetention with worker & statsModule parity
    const cards = [
      { id: 'c_rev', srs: { state: 'review' } },
      { id: 'c_mast', srs: { state: 'mastered' } },
      { id: 'c_learn', srs: { state: 'learning' } }
    ];

    const emptyRes = worker.computeStatsData(cards, [], null);
    assert.deepStrictEqual(emptyRes.trueRetention, { pct: null, total: 0, passed: 0 }, '[G2b-3-1] Returns pct: null when 0 eligible logs');

    const logs = [
      // Excluded: cramMode / mode: 'cram'
      { cardId: 'c_rev', rating: 1, isCorrect: false, cramMode: true, mode: 'cram', prevState: 'review', timestamp: 1000 },
      { cardId: 'c_rev', rating: 3, isCorrect: true, mode: 'cram', prevState: 'review', timestamp: 1100 },
      // Excluded: new & learning prevState
      { cardId: 'c_learn', rating: 1, isCorrect: false, prevState: 'new', timestamp: 1200 },
      { cardId: 'c_learn', rating: 3, isCorrect: true, prevState: 'learning', timestamp: 1300 },
      // Included via prevState: review (rating 3 pass, rating 1 fail)
      { cardId: 'c_learn', rating: 3, isCorrect: true, prevState: 'review', timestamp: 1400 },
      { cardId: 'c_rev', rating: 1, isCorrect: false, prevState: 'review', timestamp: 1500 },
      // Included via prevState: mastered (rating 2 Hard counts as pass in SRS retention)
      { cardId: 'c_mast', rating: 2, isCorrect: true, prevState: 'mastered', timestamp: 1600 },
      // Legacy log without prevState: falls back to current card state
      { cardId: 'c_mast', isCorrect: true, timestamp: 1700 },
      { cardId: 'c_learn', isCorrect: false, timestamp: 1800 }
    ];

    const workerTr = worker.computeStatsData(cards, logs, null).trueRetention;
    const modTr = statsModule.computeTrueRetention(cards, logs);
    assert.deepStrictEqual(workerTr, { pct: 75, total: 4, passed: 3 }, '[G2b-3-2a] Worker trueRetention excludes cram/new/learning and matches 3/4 = 75%');
    assert.deepStrictEqual(modTr, workerTr, '[G2b-3-2b] statsModule.computeTrueRetention matches worker');

    // Verify study-undo.js stamps prevState BEFORE card.srs is mutated
    const loggedPayloads = [];
    global.SRS = SRS;
    global.db = {
      async saveCard() {},
      async logReview(payload) {
        loggedPayloads.push(payload);
        return { id: loggedPayloads.length, ...payload };
      }
    };

    const card = {
      id: 'c_stamp',
      deckId: 'd_1',
      srs: { repetition: 2, interval: 4, easeFactor: 2.5, dueDate: Date.now() - 1000, state: 'review' },
      stats: {}
    };
    const session = { mode: 'quiz', cramMode: false, cards: [card], currentIndex: 0 };
    const ctx = {
      ...studyUndoModule,
      _syncCramBadgeUI() {},
      _requeueSessionCard() { return false; },
      showToast() {}
    };
    await ctx._applyStudyAnswerPersistence(session, card, { isCorrect: false, rating: 1, mode: 'quiz', awaitDb: true });
    assert.strictEqual(card.srs.state, 'learning', '[G2b-3-3a] After Again, card.srs.state mutates to learning');
    assert.strictEqual(loggedPayloads.length, 1, '[G2b-3-3b] logReview called once');
    assert.strictEqual(loggedPayloads[0].prevState, 'review', '[G2b-3-3c] logReview payload captures prevState=review prior to mutation');
  } finally {
    if (prevDb === undefined) delete global.db; else global.db = prevDb;
    if (prevSrs === undefined) delete global.SRS; else global.SRS = prevSrs;
  }
});

test('[Wave G2b-4] Dynamic % dailyGoal Heatmap thresholds and fallback DB recomputation', async () => {
  const prevDocument = global.document;
  const prevDb = global.db;
  const prevRaf = global.requestAnimationFrame;

  try {
    // Threshold checks for dailyGoal = 40
    assert.strictEqual(statsModule.computeHeatmapLevel(0, 40), 0, '[G2b-4-1a] goal=40, count=0 -> level 0');
    assert.strictEqual(statsModule.computeHeatmapLevel(9, 40), 1, '[G2b-4-1b] goal=40, count=9 -> level 1');
    assert.strictEqual(statsModule.computeHeatmapLevel(10, 40), 2, '[G2b-4-1c] goal=40, count=10 (25%) -> level 2');
    assert.strictEqual(statsModule.computeHeatmapLevel(23, 40), 2, '[G2b-4-1d] goal=40, count=23 -> level 2');
    assert.strictEqual(statsModule.computeHeatmapLevel(24, 40), 3, '[G2b-4-1e] goal=40, count=24 (60%) -> level 3');
    assert.strictEqual(statsModule.computeHeatmapLevel(40, 40), 4, '[G2b-4-1f] goal=40, count=40 (100%) -> level 4');
    assert.strictEqual(statsModule.computeHeatmapLevel(4, 2), 4, '[G2b-4-1g] goal clamped to min 4 -> count=4 is level 4');

    const gridEl = makeMockEl('div', 'stats-heatmap-grid');
    const goalLegendEl = makeMockEl('span', 'heatmap-goal-legend');
    const maxStreakEl = makeMockEl('span', 'stats-max-streak');
    global.requestAnimationFrame = () => {};
    global.document = {
      getElementById(id) {
        if (id === 'stats-heatmap-grid') return gridEl;
        if (id === 'heatmap-goal-legend') return goalLegendEl;
        if (id === 'stats-max-streak') return maxStreakEl;
        return null;
      },
      createDocumentFragment() {
        return { _isFragment: true, children: [], appendChild(c) { this.children.push(c); } };
      },
      createElement(tag) { return makeMockEl(tag); }
    };

    const todayKey = statsModule._formatLocalDateKey(new Date());
    const ctx = { ...statsModule, scrollHeatmapToToday() {} };

    // Precomputed map branch with dailyGoal = 40
    await ctx.renderContributionHeatmap({ [todayKey]: 10 }, 40);
    assert.strictEqual(goalLegendEl.textContent, 'Mục tiêu: 40 lượt/ngày', '[G2b-4-2a] Heatmap legend updates to active dailyGoal=40');
    const todayCell = gridEl.children.find((c) => c.classList.contains('today'));
    assert(todayCell && todayCell.classList.contains('level-2'), '[G2b-4-2b] Today cell with count=10 at goal=40 gets level-2');
    assert(todayCell.title.includes('10/40'), '[G2b-4-2c] Cell tooltip includes count/goal');

    // Fallback db.getContributionHeatmapData branch recomputes level against dailyGoal
    global.db = {
      async getContributionHeatmapData() {
        return [{ date: todayKey, count: 40, level: 1 }];
      }
    };
    await ctx.renderContributionHeatmap(null, 40);
    assert(gridEl.children[0].classList.contains('level-4'), '[G2b-4-3] Fallback DB array recomputes stale level to level-4 for count=40, goal=40');
  } finally {
    if (prevDocument === undefined) delete global.document; else global.document = prevDocument;
    if (prevDb === undefined) delete global.db; else global.db = prevDb;
    if (prevRaf === undefined) delete global.requestAnimationFrame; else global.requestAnimationFrame = prevRaf;
  }
});

test('[Wave G2b-5] Exam Score Trend SVG rendering, SW v4.25.0, DB_VERSION=3 & CSS/package hygiene', () => {
  const prevDocument = global.document;

  try {
    const trendEl = makeMockEl('div', 'stats-exam-trend');
    const summaryEl = makeMockEl('span', 'stats-exam-trend-summary');
    global.document = {
      getElementById(id) {
        if (id === 'stats-exam-trend') return trendEl;
        if (id === 'stats-exam-trend-summary') return summaryEl;
        return null;
      }
    };

    // Empty state (including malformed null/empty-string entries)
    statsModule.renderExamScoreTrend([{ title: 'Bad1', scorePct: null }, { title: 'Bad2', scorePct: '' }]);
    assert.strictEqual(summaryEl.textContent, 'Chưa có bài thi thử', '[G2b-5-1a] Empty/malformed exam history sets empty summary');
    assert(trendEl.innerHTML.includes('Chưa có dữ liệu thi thử'), '[G2b-5-1b] Empty exam history renders empty state');

    // Single exam
    statsModule.renderExamScoreTrend([{ title: 'Đề 1', scorePct: 80, correct: 8, total: 10, timestamp: 1700000000000 }]);
    assert.strictEqual(summaryEl.textContent, 'Trung bình: 80% · Cao nhất: 80% (1 bài)', '[G2b-5-2a] Single exam summary accurate');
    assert(trendEl.innerHTML.includes('<svg') && !trendEl.innerHTML.includes('<polyline'), '[G2b-5-2b] Single exam renders SVG dot without polyline');

    // 20 exams capped to latest 15
    const manyExams = Array.from({ length: 20 }, (_, i) => ({
      title: `Đề ${i + 1} <script>`,
      scorePct: i < 5 ? 20 : 60 + ((i - 5) * 2),
      correct: 10,
      total: 12,
      timestamp: 1700000000000 + i * 86400000
    }));
    statsModule.renderExamScoreTrend(manyExams);
    const dotCount = (trendEl.innerHTML.match(/class="exam-trend-dot"/g) || []).length;
    assert.strictEqual(dotCount, 15, '[G2b-5-3a] Exam trend caps rendering to latest 15 exams');
    assert(trendEl.innerHTML.includes('<polyline'), '[G2b-5-3b] Multi-exam trend renders polyline');
    assert(!trendEl.innerHTML.includes('<script>') && trendEl.innerHTML.includes('&lt;script&gt;'), '[G2b-5-3c] Exam title is HTML-escaped in SVG tooltip');

    // Static hygiene assertions
    const swPath = path.join(ROOT_DIR, 'sw.js');
    delete require.cache[require.resolve(swPath)];
    const { CACHE_VERSION_PREFIX } = require(swPath);
    assert.match(CACHE_VERSION_PREFIX, /^tinhminhlakey-v4\.(2[5-9]|[3-9][0-9])\.[0-9]+$/, '[G2b-5-4] sw.js is tinhminhlakey-v4.25.0 or newer');

    const pkg = JSON.parse(readProjectFile('package.json'));
    assert(!pkg.dependencies || Object.keys(pkg.dependencies).length === 0, '[G2b-5-5] Zero runtime dependencies in package.json');

    const dbSrc = readProjectFile('js/db.js') + '\n' + readProjectFile('js/db/db-migration.js');
    assert(/DB_VERSION\s*=\s*3\b/.test(dbSrc), '[G2b-5-6] DB_VERSION remains 3');

    const indexHtml = readProjectFile('index.html');
    assert(
      indexHtml.includes('id="stat-true-retention-pct"') &&
      indexHtml.includes('id="stats-forecast-chart"') &&
      indexHtml.includes('id="stats-exam-trend"') &&
      indexHtml.includes('id="heatmap-goal-legend"') &&
      indexHtml.includes('id="setting-srs-algorithm"'),
      '[G2b-5-7] index.html includes all Wave G2b analytics & SRS toggle elements'
    );

    const styleCss = readProjectFile('css/style.css');
    const g2bStart = styleCss.indexOf('/* 8. Wave G2b Deep Analytics');
    const g2bEnd = styleCss.indexOf('@layer perf', g2bStart);
    const g2bCssSlice = styleCss.slice(g2bStart, g2bEnd);
    assert(g2bStart !== -1 && g2bEnd > g2bStart && !g2bCssSlice.includes('!important'), '[G2b-5-8] Wave G2b CSS contains zero !important declarations');
  } finally {
    if (prevDocument === undefined) delete global.document; else global.document = prevDocument;
  }
});
