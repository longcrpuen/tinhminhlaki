const fs = require('fs');
const path = require('path');
const { test, after } = require('node:test');
const {
  ROOT_DIR,
  loadLegacyGlobals,
  createAssertTracker,
  createTransactionalIdb
} = require('./helpers/test-env');

const { SRS } = loadLegacyGlobals();
const worker = require(path.join(ROOT_DIR, 'js/worker.js'));
const { QuizDatabase } = require(path.join(ROOT_DIR, 'js/db.js'));
const {
  NEW_CARDS_PER_DAY_KEY,
  NEW_STUDIED_TODAY_KEY,
  settingsModule
} = require(path.join(ROOT_DIR, 'js/modules/settings.js'));
const { dashboardModule } = require(path.join(ROOT_DIR, 'js/modules/dashboard.js'));
const { decksModule } = require(path.join(ROOT_DIR, 'js/modules/decks.js'));
const { statsModule } = require(path.join(ROOT_DIR, 'js/modules/stats.js'));
const { studyModule } = require(path.join(ROOT_DIR, 'js/modules/study.js'));

const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] wave-f1.test.js: ${tracker.getCount()}`);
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

function makeMockElement(tag = 'div', id = '') {
  const classes = new Set();
  const attrs = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    id,
    textContent: '',
    innerHTML: '',
    style: {},
    dataset: {},
    classList: {
      add(...cls) { cls.forEach(c => classes.add(c)); },
      remove(...cls) { cls.forEach(c => classes.delete(c)); },
      contains(c) { return classes.has(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c); return true;
        }
        if (force) classes.add(c); else classes.delete(c);
        return Boolean(force);
      }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    querySelectorAll() { return []; }
  };
  return el;
}

function createCursorLogDb(initialLogs = []) {
  const logs = initialLogs.slice();
  const inst = new QuizDatabase();
  const makeCursorReq = (items) => {
    const req = { result: null, onsuccess: null, onerror: null };
    let idx = 0;
    const step = () => {
      queueMicrotask(() => {
        if (idx < items.length) {
          const current = items[idx++];
          req.result = {
            value: current,
            continue: () => step()
          };
        } else {
          req.result = null;
        }
        if (typeof req.onsuccess === 'function') {
          req.onsuccess({ target: req });
        }
      });
    };
    step();
    return req;
  };

  inst._tx = (storeName) => ({
    onerror: null,
    objectStore(name) {
      if (name !== 'logs' && storeName !== 'logs') {
        throw new Error(`Unexpected store: ${name}`);
      }
      return {
        openCursor() {
          return makeCursorReq(logs);
        },
        index(field) {
          if (field !== 'timestamp') throw new Error(`Unexpected index: ${field}`);
          return {
            openCursor(range, direction = 'next') {
              let filtered = logs.slice();
              if (range && typeof range.lower === 'number') {
                filtered = filtered.filter((item) => item && item.timestamp >= range.lower);
              }
              filtered.sort((a, b) => direction === 'prev'
                ? (b.timestamp || 0) - (a.timestamp || 0)
                : (a.timestamp || 0) - (b.timestamp || 0));
              return makeCursorReq(filtered);
            }
          };
        }
      };
    }
  });
  inst.init = async () => ({});
  return inst;
}

test('[Wave F1-1] SM-2 Again/Hard/Good/Easy for rep=0,1,2,5 & js/srs.js vs js/worker.js exact parity', () => {
  const fixedNow = new Date(2026, 11, 14, 14, 30, 0, 0).getTime();
  const opts = { fuzz: false, now: fixedNow };

  // rep = 0 (new card)
  const newCard = { repetition: 0, interval: 0, easeFactor: 2.5, state: 'new' };
  const r0Again = SRS.calculateNext(newCard, 1, opts);
  assert.strictEqual(r0Again.repetition, 0, '[F1-1-1] rep=0 Again keeps rep=0');
  assert.strictEqual(r0Again.interval, 0, '[F1-1-2] rep=0 Again interval=0');
  assert.strictEqual(r0Again.dueDate, fixedNow + 10 * 60 * 1000, '[F1-1-3] rep=0 Again due in 10m');
  assert.strictEqual(r0Again.state, 'learning', '[F1-1-4] rep=0 Again state=learning');

  const r0Hard = SRS.calculateNext(newCard, 2, opts);
  assert.strictEqual(r0Hard.repetition, 0, '[F1-1-5] rep=0 Hard keeps rep=0');
  assert.strictEqual(r0Hard.interval, 0.5, '[F1-1-6] rep=0 Hard interval=0.5 (12h)');
  assert.strictEqual(r0Hard.dueDate, fixedNow + 12 * 60 * 60 * 1000, '[F1-1-7] rep=0 Hard due in 12h');
  assert.strictEqual(r0Hard.state, 'learning', '[F1-1-8] rep=0 Hard state=learning');

  const r0Good = SRS.calculateNext(newCard, 3, opts);
  assert.strictEqual(r0Good.repetition, 1, '[F1-1-9] rep=0 Good rep=1');
  assert.strictEqual(r0Good.interval, 1, '[F1-1-10] rep=0 Good interval=1');
  assert.strictEqual(r0Good.state, 'review', '[F1-1-11] rep=0 Good state=review');

  const r0Easy = SRS.calculateNext(newCard, 4, opts);
  assert.strictEqual(r0Easy.repetition, 1, '[F1-1-12] rep=0 Easy rep=1');
  assert.strictEqual(r0Easy.interval, 4, '[F1-1-13] rep=0 Easy interval=4');
  assert.strictEqual(r0Easy.state, 'review', '[F1-1-14] rep=0 Easy state=review');
  assert.strictEqual(r0Easy.easeFactor, 2.5, '[F1-1-15] rep=0 Easy leaves EF unchanged during learning');

  // rep = 1 (learned card)
  const rep1Card = { repetition: 1, interval: 1, easeFactor: 2.5, state: 'review' };
  const r1Hard = SRS.calculateNext(rep1Card, 2, opts);
  assert.strictEqual(r1Hard.repetition, 1, '[F1-1-16] rep=1 Hard does NOT reset repetition');
  assert.strictEqual(r1Hard.interval, 2, '[F1-1-17] rep=1 Hard interval = max(1+1, round(1.2)) = 2');
  assert.strictEqual(r1Hard.easeFactor, 2.35, '[F1-1-18] rep=1 Hard applies calibrated -0.15 EF adjustment');
  assert.strictEqual(r1Hard.state, 'review', '[F1-1-19] rep=1 Hard state=review');

  const r1Good = SRS.calculateNext(rep1Card, 3, opts);
  assert.strictEqual(r1Good.repetition, 2, '[F1-1-20] rep=1 Good rep=2');
  assert.strictEqual(r1Good.interval, 3, '[F1-1-21] rep=1 Good interval=3');

  const r1Easy = SRS.calculateNext(rep1Card, 4, opts);
  assert.strictEqual(r1Easy.repetition, 2, '[F1-1-22] rep=1 Easy rep=2');
  assert.strictEqual(r1Easy.interval, 6, '[F1-1-23] rep=1 Easy interval=6');

  // rep = 2 (with EF recovery check)
  const rep2LowEf = { repetition: 2, interval: 3, easeFactor: 1.3, state: 'review' };
  const r2Good = SRS.calculateNext(rep2LowEf, 3, opts);
  assert.strictEqual(r2Good.repetition, 3, '[F1-1-24] rep=2 Good rep=3');
  assert.strictEqual(r2Good.easeFactor, 1.35, '[F1-1-25] rep=2 Good recovers EF by +0.05');
  assert.strictEqual(r2Good.interval, 4, '[F1-1-26] rep=2 Good interval = max(4, round(3*1.35)) = 4');

  const r2Hard = SRS.calculateNext(rep2LowEf, 2, opts);
  assert.strictEqual(r2Hard.repetition, 2, '[F1-1-27] rep=2 Hard keeps rep=2');
  assert.strictEqual(r2Hard.easeFactor, 1.3, '[F1-1-28] rep=2 Hard respects EF 1.3 floor');
  assert.strictEqual(r2Hard.interval, 4, '[F1-1-29] rep=2 Hard interval=4');

  // rep = 5 (mastered card)
  const rep5Card = { repetition: 5, interval: 20, easeFactor: 2.5, state: 'review' };
  const r5Hard = SRS.calculateNext(rep5Card, 2, opts);
  assert.strictEqual(r5Hard.repetition, 5, '[F1-1-30] rep=5 Hard keeps rep=5');
  assert.strictEqual(r5Hard.interval, 24, '[F1-1-31] rep=5 Hard interval = round(20*1.2) = 24');
  assert.strictEqual(r5Hard.state, 'mastered', '[F1-1-32] rep=5 Hard >=21d transitions to mastered');

  const r5Good = SRS.calculateNext(rep5Card, 3, opts);
  assert.strictEqual(r5Good.repetition, 6, '[F1-1-33] rep=5 Good rep=6');
  assert.strictEqual(r5Good.interval, 50, '[F1-1-34] rep=5 Good interval = round(20*2.5) = 50');
  assert.strictEqual(r5Good.state, 'mastered', '[F1-1-35] rep=5 Good state=mastered');

  const r5Easy = SRS.calculateNext(rep5Card, 4, opts);
  assert.strictEqual(r5Easy.repetition, 6, '[F1-1-36] rep=5 Easy rep=6');
  assert.strictEqual(r5Easy.interval, 69, '[F1-1-37] rep=5 Easy interval = round(20*2.65*1.3) = 69');
  assert.strictEqual(r5Easy.state, 'mastered', '[F1-1-38] rep=5 Easy state=mastered');

  const r5Again = SRS.calculateNext(rep5Card, 1, opts);
  assert.strictEqual(r5Again.repetition, 0, '[F1-1-39] rep=5 Again resets rep=0');
  assert.strictEqual(r5Again.interval, 0, '[F1-1-40] rep=5 Again resets interval=0');
  assert.strictEqual(r5Again.state, 'learning', '[F1-1-41] rep=5 Again sets learning');

  // Exact parity between js/srs.js and js/worker.js across all (rep, rating) pairs
  const samples = [newCard, rep1Card, rep2LowEf, rep5Card];
  for (const sample of samples) {
    for (const rating of [1, 2, 3, 4]) {
      const srsRes = SRS.calculateNext(sample, rating, opts);
      const workerRes = worker.calculateSRS(sample, rating, opts);
      assert.deepStrictEqual(
        workerRes,
        srsRes,
        `[F1-1-parity] worker.calculateSRS matches SRS.calculateNext (rep=${sample.repetition}, rating=${rating})`
      );
    }
  }

  // Fuzz stays within ±5% and >= 7 for interval >= 7
  const origRandom = Math.random;
  try {
    Math.random = () => 0;
    const minFuzz = SRS.calculateNext({ repetition: 5, interval: 40, easeFactor: 2.5, state: 'mastered' }, 3, { now: fixedNow });
    assert.strictEqual(minFuzz.interval, 95, '[F1-1-42] Fuzz lower bound on 100d is 95 (-5%)');
    Math.random = () => 0.9999;
    const maxFuzz = SRS.calculateNext({ repetition: 5, interval: 40, easeFactor: 2.5, state: 'mastered' }, 3, { now: fixedNow });
    assert.strictEqual(maxFuzz.interval, 105, '[F1-1-43] Fuzz upper bound on 100d is 105 (+5%)');
    Math.random = () => 0;
    const floorFuzz = SRS.calculateNext({ repetition: 2, interval: 6, easeFactor: 1.3, state: 'review' }, 2, { now: fixedNow });
    assert(floorFuzz.interval >= 7, '[F1-1-44] Fuzz never lowers interval below 7');
  } finally {
    Math.random = origRandom;
  }
});

test('[Wave F1-2] 04:00 AM local rollover edge cases & getIntervalPreview formatting', () => {
  // 01:00 local -> study day started yesterday 04:00, +1 day = SAME calendar date at 04:00
  const at0100 = new Date(2026, 11, 14, 1, 0, 0, 0).getTime();
  const due0100 = SRS.computeRolloverDueDate(at0100, 1);
  assert.strictEqual(
    due0100,
    new Date(2026, 11, 14, 4, 0, 0, 0).getTime(),
    '[F1-2-1] 01:00 + 1d anchors to same day 04:00:00.000'
  );
  assert.strictEqual(worker.computeRolloverDueDate(at0100, 1), due0100, '[F1-2-2] Worker rollover matches at 01:00');

  // 04:00 local -> study day started today 04:00, +1 day = tomorrow 04:00
  const at0400 = new Date(2026, 11, 14, 4, 0, 0, 0).getTime();
  const due0400 = SRS.computeRolloverDueDate(at0400, 1);
  assert.strictEqual(
    due0400,
    new Date(2026, 11, 15, 4, 0, 0, 0).getTime(),
    '[F1-2-3] 04:00 + 1d anchors to next day 04:00:00.000'
  );

  // 23:30 local -> study day started today 04:00, +1 day = tomorrow 04:00
  const at2330 = new Date(2026, 11, 14, 23, 30, 0, 0).getTime();
  const due2330 = SRS.computeRolloverDueDate(at2330, 1);
  assert.strictEqual(
    due2330,
    new Date(2026, 11, 15, 4, 0, 0, 0).getTime(),
    '[F1-2-4] 23:30 + 1d anchors to next day 04:00:00.000'
  );

  // Interval preview labels (deterministic, fuzz: false)
  const newCard = { repetition: 0, interval: 0, easeFactor: 2.5, state: 'new' };
  assert.strictEqual(SRS.getIntervalPreview(newCard, 1), '< 10 phút', '[F1-2-5] Preview Again -> < 10 phút');
  assert.strictEqual(SRS.getIntervalPreview(newCard, 2), '12 giờ', '[F1-2-6] Preview Hard (new) -> 12 giờ');
  assert.strictEqual(SRS.getIntervalPreview(newCard, 3), '1 ngày', '[F1-2-7] Preview Good (new) -> 1 ngày');
  assert.strictEqual(SRS.getIntervalPreview(newCard, 4), '4 ngày', '[F1-2-8] Preview Easy (new) -> 4 ngày');

  const monthCard = { repetition: 4, interval: 25, easeFactor: 2.5, state: 'mastered' };
  assert.strictEqual(SRS.getIntervalPreview(monthCard, 3), '2 tháng', '[F1-2-9] Preview 63d -> 2 tháng');

  const twelveMonthCard = { repetition: 6, interval: 140, easeFactor: 2.5, state: 'mastered' };
  assert.strictEqual(SRS.getIntervalPreview(twelveMonthCard, 3), '12 tháng', '[F1-2-10] Preview 350d -> 12 tháng');

  const exactYearCard = { repetition: 6, interval: 146, easeFactor: 2.5, state: 'mastered' };
  assert.strictEqual(SRS.getIntervalPreview(exactYearCard, 3), '1 năm', '[F1-2-11] Preview 365d -> 1 năm (strips .0)');

  const onePointFiveYearCard = { repetition: 7, interval: 219, easeFactor: 2.5, state: 'mastered' };
  assert.strictEqual(SRS.getIntervalPreview(onePointFiveYearCard, 3), '1.5 năm', '[F1-2-12] Preview 548d -> 1.5 năm');

  const twoYearCard = { repetition: 8, interval: 292, easeFactor: 2.5, state: 'mastered' };
  assert.strictEqual(SRS.getIntervalPreview(twoYearCard, 3), '2 năm', '[F1-2-13] Preview 730d -> 2 năm (strips .0)');

  // Determinism under varying Math.random
  const origRandom = Math.random;
  try {
    Math.random = () => 0;
    const p1 = SRS.getIntervalPreview(monthCard, 3);
    Math.random = () => 0.999;
    const p2 = SRS.getIntervalPreview(monthCard, 3);
    assert.strictEqual(p1, p2, '[F1-2-14] getIntervalPreview disables fuzz for deterministic labels');
  } finally {
    Math.random = origRandom;
  }
});

test('[Wave F1-3] db.getDueCards() priority sorting: learning (soonest) -> review (most overdue) -> capped new', async () => {
  const { inst } = createTransactionalIdb();
  const now = Date.now();
  await inst.saveCardsBatch([
    { id: 'new_1', deckId: 'd1', srs: { state: 'new', dueDate: null } },
    { id: 'new_2', deckId: 'd1', srs: { state: 'new', dueDate: null } },
    { id: 'new_3', deckId: 'd1', srs: { state: 'new', dueDate: null } },
    { id: 'rev_recent', deckId: 'd1', srs: { state: 'review', dueDate: now - 1000 } },
    { id: 'rev_oldest', deckId: 'd1', srs: { state: 'review', dueDate: now - 90000 } },
    { id: 'rev_mid', deckId: 'd1', srs: { state: 'mastered', dueDate: now - 30000 } },
    { id: 'rev_future', deckId: 'd1', srs: { state: 'review', dueDate: now + 60000 } },
    { id: 'learn_later', deckId: 'd1', srs: { state: 'learning', dueDate: now + 10 * 60 * 1000 } },
    { id: 'learn_overdue', deckId: 'd1', srs: { state: 'learning', dueDate: now - 5000 } },
    { id: 'learn_soon', deckId: 'd1', srs: { state: 'learning', dueDate: now + 2 * 60 * 1000 } },
    { id: 'learn_too_far', deckId: 'd1', srs: { state: 'learning', dueDate: now + 25 * 60 * 1000 } }
  ]);

  const queue = await inst.getDueCards('d1', null, 15 * 60 * 1000, { newCardLimit: 2, newStudiedToday: 0 });
  assert.deepStrictEqual(
    queue.map(c => c.id),
    ['learn_overdue', 'learn_soon', 'learn_later', 'rev_oldest', 'rev_mid', 'rev_recent', 'new_1', 'new_2'],
    '[F1-3-1] Queue orders learning soonest-first, then review most-overdue-first, then capped new'
  );
});

test('[Wave F1-4] getLogsSince(), getAllLogStats(), heatmap & statsModule handle >2,000 logs without truncation', async () => {
  const prevIDBKeyRange = global.IDBKeyRange;
  const prevDb = global.db;
  const prevDoc = global.document;
  const prevPerf = global.PERF_CONFIG;

  try {
    global.IDBKeyRange = { lowerBound: (lower) => ({ lower }) };
    const now = new Date();
    const todayNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0).getTime();
    const dayMs = 24 * 60 * 60 * 1000;

    // 2,200 logs within the past 365 days + 300 logs from 400 days ago = 2,500 lifetime logs
    const logs = [];
    for (let i = 0; i < 2200; i++) {
      const daysAgo = i % 300;
      logs.push({
        id: i + 1,
        timestamp: todayNoon - daysAgo * dayMs - (i % 1000),
        isCorrect: i % 4 !== 0 // 75% correct -> 1,650 correct
      });
    }
    for (let i = 0; i < 300; i++) {
      logs.push({
        id: 2201 + i,
        timestamp: todayNoon - (400 + (i % 30)) * dayMs,
        isCorrect: true // 300 correct -> total 1,950 / 2,500 = 78%
      });
    }

    const logDb = createCursorLogDb(logs);
    const oneYearAgoTs = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 365, 0, 0, 0, 0).getTime();

    const yearLogs = await logDb.getLogsSince(oneYearAgoTs);
    assert.strictEqual(yearLogs.length, 2200, '[F1-4-1] getLogsSince returns all 2,200 logs in past year (no 2k cap)');
    assert(yearLogs[0].timestamp >= yearLogs[yearLogs.length - 1].timestamp, '[F1-4-2] getLogsSince returns newest-first');

    const allStats = await logDb.getAllLogStats();
    assert.deepStrictEqual(
      allStats,
      { totalReviews: 2500, correctReviews: 1950 },
      '[F1-4-3] getAllLogStats counts all 2,500 lifetime logs via cursor'
    );

    const heatmap = await logDb.getContributionHeatmapData(365);
    const heatmapTotal = heatmap.reduce((sum, d) => sum + d.count, 0);
    assert.strictEqual(heatmapTotal, 2200, '[F1-4-4] getContributionHeatmapData sums all 2,200 logs in 365d window');

    // worker.computeStatsData respects allLogStats for lifetime totals
    const workerStats = worker.computeStatsData([], yearLogs, allStats);
    assert.strictEqual(workerStats.totalReviews, 2500, '[F1-4-5] worker.computeStatsData uses lifetime totalReviews');
    assert.strictEqual(workerStats.accPct, 78, '[F1-4-6] worker.computeStatsData computes lifetime accPct (78%)');

    // statsModule.renderStatsView updates DOM with lifetime totalReviews & accPct
    const elTotal = makeMockElement('span', 'stat-total-reviews');
    const elAcc = makeMockElement('span', 'stat-acc-pct');
    const elStreak = makeMockElement('span', 'stat-view-streak');
    global.document = {
      getElementById: (id) => {
        if (id === 'stat-total-reviews') return elTotal;
        if (id === 'stat-acc-pct') return elAcc;
        if (id === 'stat-view-streak') return elStreak;
        return null;
      }
    };
    global.PERF_CONFIG = { USE_WEB_WORKER: false };
    global.db = {
      revision: 1,
      getAllCards: async () => [],
      getLogsSince: (ts) => logDb.getLogsSince(ts),
      getAllLogStats: () => logDb.getAllLogStats(),
      getMeta: async () => ({ count: 5, history: [] }),
      getAllSubjects: async () => [],
      getAllDecks: async () => []
    };

    const statsHarness = Object.assign(Object.create(null), statsModule, {
      _escapeHtml: (s) => String(s),
      computeStatsData: (cards, l) => worker.computeStatsData(cards, l), // simulates 2-arg fallback
      renderContributionHeatmap: async () => {},
      renderSubjectPerformanceTable: async () => {},
      renderTopicPerformanceTable: async () => {},
      observeUnrevealedItems: () => {}
    });
    await statsHarness.renderStatsView();
    assert.strictEqual(elTotal.textContent, 2500, '[F1-4-7] renderStatsView displays full 2,500 lifetime reviews');
    assert.strictEqual(elAcc.textContent, '78%', '[F1-4-8] renderStatsView displays full 78% lifetime accuracy');
  } finally {
    global.IDBKeyRange = prevIDBKeyRange;
    global.db = prevDb;
    global.document = prevDoc;
    global.PERF_CONFIG = prevPerf;
  }
});

test('[Wave F1-5] Dashboard local-date >200 todayReviews, deck stat.due parity & per-subject newStudiedToday isolation', async () => {
  const prevLS = global.localStorage;
  const prevDoc = global.document;
  const prevDb = global.db;
  const prevSRS = global.SRS;
  const prevSounds = global.sounds;

  try {
    const ls = createMockLocalStorage();
    global.localStorage = ls;
    global.SRS = SRS;
    global.sounds = { playCorrect() {}, playIncorrect() {}, playFlip() {}, playFanfare() {} };

    // 1. Per-subject newStudiedToday & backward compatibility with legacy { date, count }
    const day = new Date(2026, 11, 14, 10, 0, 0);
    const dayKey = '2026-12-14';
    const settingsHarness = Object.assign(Object.create(null), settingsModule, {
      syncNewCardsPerDayUI() {},
      updateGlobalStats: async () => {}
    });

    ls.setItem(NEW_STUDIED_TODAY_KEY, JSON.stringify({ date: dayKey, count: 4 }));
    assert.strictEqual(settingsHarness.getNewCardsStudiedToday(day), 4, '[F1-5-1] Legacy schema reads global count');
    assert.strictEqual(settingsHarness.getNewCardsStudiedToday(day, 'subj_a'), 0, '[F1-5-2] Legacy schema returns 0 for subject');

    ls.removeItem(NEW_STUDIED_TODAY_KEY);
    settingsHarness.setNewCardsPerDayLimit(2, { silent: true });
    assert.strictEqual(settingsHarness.incrementNewCardsStudiedToday(day, 'subj_a'), 1, '[F1-5-3] Increments subj_a to 1');
    assert.strictEqual(settingsHarness.incrementNewCardsStudiedToday(day, 'subj_a'), 2, '[F1-5-4] Increments subj_a to 2');
    assert.strictEqual(settingsHarness.getNewCardsStudiedToday(day, 'subj_a'), 2, '[F1-5-5] subj_a quota is 2');
    assert.strictEqual(settingsHarness.getNewCardsStudiedToday(day, 'subj_b'), 0, '[F1-5-6] subj_b remains isolated at 0');
    assert.strictEqual(settingsHarness.getNewCardsStudiedToday(day), 2, '[F1-5-7] Global count equals 2');
    assert.deepStrictEqual(
      settingsHarness.getDueCardsCapOptions(day, 'subj_a'),
      { newCardLimit: 2, newStudiedToday: 2 },
      '[F1-5-8] getDueCardsCapOptions returns subj_a studied count'
    );
    assert.deepStrictEqual(
      settingsHarness.getDueCardsCapOptions(day, 'subj_b'),
      { newCardLimit: 2, newStudiedToday: 0 },
      '[F1-5-9] getDueCardsCapOptions returns subj_b studied count (0)'
    );

    // 2. Dashboard local-date todayReviews (>200/day, early local morning 01:00) & deck stat.due parity
    const now = new Date();
    const todayEarlyLocal = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 1, 0, 0, 0).getTime();
    const todayLogs = Array.from({ length: 250 }, (_, idx) => ({
      id: idx + 1,
      timestamp: todayEarlyLocal + idx * 1000,
      isCorrect: true
    }));

    const nowTs = Date.now();
    // Subject A already finished 2/2 new cards today; Subject B has 0/2 studied today
    ls.setItem(NEW_STUDIED_TODAY_KEY, JSON.stringify({
      date: settingsHarness._getLocalDateKey(now),
      count: 2,
      bySubject: { subj_a: 2 }
    }));

    const decks = [
      { id: 'd_a', name: 'Deck A', subjectId: 'subj_a' },
      { id: 'd_b', name: 'Deck B', subjectId: 'subj_b' }
    ];
    const cards = [
      // Deck A: 1 learning within 15m + 1 overdue review + 3 new (quota exhausted -> expect 2 due!)
      { id: 'a_learn', deckId: 'd_a', subjectId: 'subj_a', srs: { state: 'learning', dueDate: nowTs + 5 * 60 * 1000 } },
      { id: 'a_rev', deckId: 'd_a', subjectId: 'subj_a', srs: { state: 'review', dueDate: nowTs - 1000 } },
      { id: 'a_new1', deckId: 'd_a', subjectId: 'subj_a', srs: { state: 'new', dueDate: null } },
      { id: 'a_new2', deckId: 'd_a', subjectId: 'subj_a', srs: { state: 'new', dueDate: null } },
      { id: 'a_new3', deckId: 'd_a', subjectId: 'subj_a', srs: { state: 'new', dueDate: null } },
      // Deck B: 0 review + 5 new (quota 2 remaining -> expect 2 due!)
      { id: 'b_new1', deckId: 'd_b', subjectId: 'subj_b', srs: { state: 'new', dueDate: null } },
      { id: 'b_new2', deckId: 'd_b', subjectId: 'subj_b', srs: { state: 'new', dueDate: null } },
      { id: 'b_new3', deckId: 'd_b', subjectId: 'subj_b', srs: { state: 'new', dueDate: null } },
      { id: 'b_new4', deckId: 'd_b', subjectId: 'subj_b', srs: { state: 'new', dueDate: null } },
      { id: 'b_new5', deckId: 'd_b', subjectId: 'subj_b', srs: { state: 'new', dueDate: null } }
    ];

    const radialCount = makeMockElement('span', 'daily-radial-count');
    const deckGrid = makeMockElement('div', 'dashboard-decks-grid');
    const miniHeatmap = makeMockElement('div', 'mini-heatmap-days');
    global.document = {
      body: makeMockElement('body'),
      getElementById: (id) => {
        if (id === 'daily-radial-count') return radialCount;
        if (id === 'dashboard-decks-grid') return deckGrid;
        if (id === 'mini-heatmap-days') return miniHeatmap;
        return null;
      },
      querySelector: () => null,
      querySelectorAll: () => []
    };

    const getDueCalls = [];
    global.db = {
      revision: 1,
      _formatLocalDateKey: (input) => {
        const d = input instanceof Date ? input : new Date(input);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      },
      getAllSubjects: async () => [
        { id: 'subj_a', name: 'Subject A', icon: 'book' },
        { id: 'subj_b', name: 'Subject B', icon: 'book' }
      ],
      getSubject: async (id) => ({ id, name: id }),
      getAllDecks: async () => decks,
      getDeck: async (id) => decks.find(d => d.id === id) || null,
      getAllCards: async () => cards,
      getCardsByDeck: async (id) => cards.filter(c => c.deckId === id),
      getCardsBySubject: async (id) => cards.filter(c => c.subjectId === id),
      getMeta: async (_k, def) => def,
      getLogsSince: async () => todayLogs,
      saveCard: async () => {},
      logReview: async () => {},
      getDueCards: async (deckId, subjectId, learnAheadMs, options) => {
        getDueCalls.push({ deckId, subjectId, learnAheadMs, options });
        return [];
      }
    };

    const renderedDecks = [];
    const appHarness = Object.assign(
      Object.create(null),
      settingsModule,
      dashboardModule,
      studyModule,
      {
        _renderSeq: { dashboard: 0, decks: 0, bank: 0, stats: 0 },
        _viewRendered: {},
        _renderedViewRevision: {},
        _escapeHtml: (s) => String(s),
        renderSubjectIcon: () => '',
        getMonoSvg: () => '',
        updateHeroQuote() {},
        observeUnrevealedItems() {},
        saveActiveSessionState() {},
        navigateTo() {},
        showToast() {},
        _initCramSessionMeta() {},
        _shuffleArray(arr) { return arr; },
        _createDeckCardHtml(deck, total, due) {
          renderedDecks.push({ id: deck.id, total, due });
          return '';
        }
      }
    );

    await appHarness.renderDashboard();
    assert.strictEqual(radialCount.textContent, '250 / 20 câu', '[F1-5-10] Dashboard counts all 250 local-today reviews (no 200 cap, local tz)');
    assert.deepStrictEqual(
      renderedDecks,
      [
        { id: 'd_a', total: 5, due: 2 },
        { id: 'd_b', total: 5, due: 2 }
      ],
      '[F1-5-11] Deck badges match getDueCards semantics (learning+review+subject-capped new)'
    );

    // 3. study.js passes subjectId to getDueCardsCapOptions and incrementNewCardsStudiedToday
    getDueCalls.length = 0;
    await appHarness.startSession('d_a', 'srs');
    await appHarness.startSession('d_b', 'srs');
    await appHarness.startSubjectSession('subj_b', 'srs');
    assert.strictEqual(getDueCalls[0].options.newStudiedToday, 2, '[F1-5-12] startSession(d_a) uses subj_a quota (2)');
    assert.strictEqual(getDueCalls[1].options.newStudiedToday, 0, '[F1-5-13] startSession(d_b) uses subj_b quota (0)');
    assert.strictEqual(getDueCalls[2].options.newStudiedToday, 0, '[F1-5-14] startSubjectSession(subj_b) uses subj_b quota (0)');

    const bCard = { id: 'b_new1', deckId: 'd_b', subjectId: 'subj_b', srs: { state: 'new', dueDate: null }, stats: {} };
    await appHarness._applyStudyAnswerPersistence(
      { mode: 'srs', cramMode: false, subjectId: 'subj_b', cards: [bCard], currentIndex: 0 },
      bCard,
      { isCorrect: true, rating: 3, mode: 'srs', awaitDb: true }
    );
    assert.strictEqual(appHarness.getNewCardsStudiedToday(now, 'subj_b'), 1, '[F1-5-15] Answering new card increments subj_b to 1');
    assert.strictEqual(appHarness.getNewCardsStudiedToday(now, 'subj_a'), 2, '[F1-5-16] Answering subj_b card leaves subj_a unchanged at 2');
  } finally {
    global.localStorage = prevLS;
    global.document = prevDoc;
    global.db = prevDb;
    global.SRS = prevSRS;
    global.sounds = prevSounds;
  }
});

test('[Wave F1-6] KaTeX fonts trimmed to WOFF2-only, katex.min.css cleaned, SW bumped to v4.19.0 & DB_VERSION=3', () => {
  const fontsDir = path.join(ROOT_DIR, 'lib', 'katex', 'fonts');
  const fontFiles = fs.readdirSync(fontsDir);
  assert.strictEqual(fontFiles.length, 20, '[F1-6-1] lib/katex/fonts/ keeps all 20 .woff2 files');
  assert(fontFiles.every(f => f.endsWith('.woff2')), '[F1-6-2] Zero .ttf or .woff files remain in lib/katex/fonts/');

  const katexCss = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'katex', 'katex.min.css'), 'utf8');
  assert(!katexCss.includes('.ttf'), '[F1-6-3] katex.min.css has zero .ttf references');
  assert(!katexCss.includes('.woff)'), '[F1-6-4] katex.min.css has zero .woff) references');
  assert.strictEqual((katexCss.match(/\.woff2\)/g) || []).length, 20, '[F1-6-5] katex.min.css keeps all 20 .woff2 font sources');

  const swExports = require(path.join(ROOT_DIR, 'sw.js'));
  assert(
    /^tinhminhlakey-v4\.(19|[2-9][0-9])\.[0-9]+$/.test(swExports.CACHE_VERSION_PREFIX),
    '[F1-6-6] sw.js CACHE_VERSION_PREFIX is tinhminhlakey-v4.19.0 or newer'
  );
  assert(
    swExports.STATIC_ASSETS.every(a => !a.endsWith('.ttf') && !a.endsWith('.woff')),
    '[F1-6-7] sw.js STATIC_ASSETS has zero .ttf or .woff references'
  );

  const dbSource = fs.readFileSync(path.join(ROOT_DIR, 'js', 'db.js'), 'utf8');
  assert(dbSource.includes('const DB_VERSION = 3;'), '[F1-6-8] DB_VERSION remains untouched at 3');
});

test('[Wave F1-7] Split dueNonNew/newCount summaries, Decks & Dashboard daily new-card cap parity, and hidden-card exclusion', async () => {
  const prevLS = global.localStorage;
  const prevDoc = global.document;
  const prevDb = global.db;
  const prevSRS = global.SRS;
  const prevRAF = global.requestAnimationFrame;
  const prevCancelRAF = global.cancelAnimationFrame;

  try {
    const ls = createMockLocalStorage();
    global.localStorage = ls;
    global.SRS = SRS;
    global.requestAnimationFrame = (cb) => { cb(); return 1; };
    global.cancelAnimationFrame = () => {};

    // (a) Verify getSubjectSummaries() splits dueNonNew & newCount, honors 15m learn-ahead, and excludes suspended/buried
    const { inst } = createTransactionalIdb();
    const now = Date.now();
    await inst.saveSubject({ id: 'subj_a', name: 'Môn A', icon: 'book', color: '#8b5cf6', order: 1 });
    await inst.saveDeck({ id: 'd_mix', name: 'Mixed Deck', subjectId: 'subj_a' });

    const mixCards = Array.from({ length: 45 }, (_, idx) => ({
      id: `mix_new_${idx}`,
      deckId: 'd_mix',
      subjectId: 'subj_a',
      question: `New ${idx}`,
      srs: { state: 'new', dueDate: null }
    }));
    mixCards.push(
      { id: 'mix_learn_due', deckId: 'd_mix', subjectId: 'subj_a', question: 'Learn due', srs: { state: 'learning', dueDate: now + 5 * 60 * 1000 } },
      { id: 'mix_learn_later', deckId: 'd_mix', subjectId: 'subj_a', question: 'Learn later', srs: { state: 'learning', dueDate: now + 20 * 60 * 1000 } },
      { id: 'mix_rev_due', deckId: 'd_mix', subjectId: 'subj_a', question: 'Rev due', srs: { state: 'review', dueDate: now - 1000 } },
      { id: 'mix_rev_later', deckId: 'd_mix', subjectId: 'subj_a', question: 'Rev later', srs: { state: 'review', dueDate: now + 60 * 60 * 1000 } },
      { id: 'mix_susp', deckId: 'd_mix', subjectId: 'subj_a', question: 'Suspended', srs: { state: 'new', dueDate: null, suspended: true } },
      { id: 'mix_buried', deckId: 'd_mix', subjectId: 'subj_a', question: 'Buried', srs: { state: 'review', dueDate: now - 1000, buriedUntil: now + 60 * 60 * 1000 } }
    );
    await inst.saveCardsBatch(mixCards);
    inst.invalidateSubjectCache();

    const summaries = await inst.getSubjectSummaries();
    const subjA = summaries.find(s => s.id === 'subj_a');
    assert(subjA, '[F1-7-1] Subject A summary exists');
    assert.strictEqual(subjA.dueNonNew, 2, '[F1-7-2] Subject dueNonNew includes 15m learn-ahead + overdue review, excludes buried/future');
    assert.strictEqual(subjA.newCount, 45, '[F1-7-3] Subject newCount counts non-hidden new cards (45)');
    assert.strictEqual(subjA.dueCards, 47, '[F1-7-4] Subject dueCards preserves uncapped total (47)');
    assert.strictEqual(subjA.decks[0].count, 51, '[F1-7-5] Deck count includes all 51 cards');
    assert.strictEqual(subjA.decks[0].dueNonNew, 2, '[F1-7-6] Deck dueNonNew equals 2');
    assert.strictEqual(subjA.decks[0].newCount, 45, '[F1-7-7] Deck newCount equals 45');
    assert.strictEqual(subjA.decks[0].due, 47, '[F1-7-8] Deck raw due matches uncapped getDueCards (47)');

    const uncappedDue = await inst.getDueCards('d_mix', null, 15 * 60 * 1000, {});
    assert.strictEqual(uncappedDue.length, 47, '[F1-7-9] Uncapped getDueCards returns 47 cards');

    // (b) 25/30 new cards studied today + deck with 45 new cards + 2 hidden cards -> Decks, Dashboard & getDueCards all compute 5
    const { inst: capDb } = createTransactionalIdb();
    await capDb.saveSubject({ id: 'subj_cap', name: 'Giải Tích', icon: 'book', color: '#8b5cf6', order: 1 });
    await capDb.saveDeck({ id: 'd_cap', name: '45 New Deck', subjectId: 'subj_cap' });
    const capCards = Array.from({ length: 45 }, (_, idx) => ({
      id: `cap_new_${idx}`,
      deckId: 'd_cap',
      subjectId: 'subj_cap',
      question: `Cap New ${idx}`,
      srs: { state: 'new', dueDate: null }
    }));
    capCards.push(
      { id: 'cap_susp_new', deckId: 'd_cap', subjectId: 'subj_cap', question: 'Susp new', srs: { state: 'new', dueDate: null, suspended: true } },
      { id: 'cap_buried_rev', deckId: 'd_cap', subjectId: 'subj_cap', question: 'Buried rev', srs: { state: 'review', dueDate: now - 1000, buriedUntil: now + 60 * 60 * 1000 } }
    );
    await capDb.saveCardsBatch(capCards);
    capDb.invalidateSubjectCache();
    capDb.getLogsSince = async () => [];

    const nowDate = new Date();
    const localKey = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;
    ls.setItem(NEW_CARDS_PER_DAY_KEY, '30');
    ls.setItem(NEW_STUDIED_TODAY_KEY, JSON.stringify({
      date: localKey,
      count: 25,
      bySubject: { subj_cap: 25 }
    }));

    global.db = capDb;

    const createDomNode = (id = '') => {
      const classes = new Set();
      const attrs = new Map();
      const node = {
        id,
        innerHTML: '',
        textContent: '',
        style: { display: '', setProperty() {} },
        children: [],
        classList: {
          add(...cls) { cls.forEach(c => classes.add(c)); },
          remove(...cls) { cls.forEach(c => classes.delete(c)); },
          contains(c) { return classes.has(c); },
          toggle(c, force) {
            if (force === undefined) {
              if (classes.has(c)) { classes.delete(c); return false; }
              classes.add(c); return true;
            }
            if (force) classes.add(c); else classes.delete(c);
            return Boolean(force);
          }
        },
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
        appendChild(child) {
          if (child && child.__isFrag) {
            node.children.push(...child.children);
          } else {
            node.children.push(child);
          }
          return child;
        },
        querySelector() { return null; },
        querySelectorAll(sel) {
          if (sel === '.decks-grid[data-subject-grid]') {
            const matches = [];
            const re = /data-subject-grid="([^"]+)"/g;
            let m;
            while ((m = re.exec(node.innerHTML)) !== null) {
              const gridNode = createDomNode();
              gridNode.setAttribute('data-subject-grid', m[1]);
              matches.push(gridNode);
            }
            return matches;
          }
          return [];
        }
      };
      return node;
    };

    const decksContainer = createDomNode('decks-list-container');
    const decksQuickbar = createDomNode('decks-subject-quickbar');
    const collapsedBody = createDomNode('subject-body-subj_cap');
    const collapsedGrid = createDomNode();
    collapsedBody.querySelector = (sel) => (sel === '.decks-grid' ? collapsedGrid : null);
    const dashDeckGrid = createDomNode('dashboard-decks-grid');
    const elDueToday = createDomNode('stat-due-today');
    const globalDueBadge = createDomNode();

    global.document = {
      activeElement: null,
      body: createDomNode('body'),
      getElementById(id) {
        if (id === 'decks-list-container') return decksContainer;
        if (id === 'decks-subject-quickbar') return decksQuickbar;
        if (id === 'subject-body-subj_cap') return collapsedBody;
        if (id === 'dashboard-decks-grid') return dashDeckGrid;
        if (id === 'stat-due-today') return elDueToday;
        return null;
      },
      querySelector: () => null,
      querySelectorAll: (sel) => (sel === '.due-count-badge' ? [globalDueBadge] : []),
      createElement() {
        const div = createDomNode();
        Object.defineProperty(div, 'innerHTML', {
          get() { return this._html || ''; },
          set(val) {
            this._html = val;
            this.children = val ? [createDomNode()] : [];
          }
        });
        return div;
      },
      createDocumentFragment() {
        return { __isFrag: true, children: [], appendChild(c) { this.children.push(c); } };
      }
    };

    const deckRenderCalls = [];
    const dashRenderCalls = [];
    const harness = Object.assign(
      Object.create(null),
      settingsModule,
      dashboardModule,
      decksModule,
      {
        currentView: 'decks',
        collapsedSubjectIds: new Set(),
        _selectedDecksSubjectId: 'all',
        _decksSearchQuery: '',
        _viewRendered: { dashboard: false, decks: false, bank: false, stats: false },
        _renderedViewRevision: { dashboard: 0, decks: 0, bank: 0, stats: 0 },
        _renderSeq: { dashboard: 0, decks: 0, bank: 0, stats: 0 },
        _escapeHtml: (s) => String(s ?? ''),
        renderSubjectIcon: () => '',
        getMonoSvg: () => '',
        updateHeroQuote() {},
        observeUnrevealedItems() {},
        observeArriveGroups() {},
        syncNewCardsPerDayUI() {},
        _createDeckCardHtml(deck, total, due, subj, opts) {
          if (opts && opts.showDelete) {
            deckRenderCalls.push({ id: deck.id, total, due });
          } else {
            dashRenderCalls.push({ id: deck.id, total, due });
          }
          return `<div class="deck-card" data-due="${due}"></div>`;
        }
      }
    );

    const capOpts = harness.getDueCardsCapOptions(nowDate, 'subj_cap');
    const dueDeckSession = await capDb.getDueCards('d_cap', undefined, 15 * 60 * 1000, capOpts);
    const dueSubjSession = await capDb.getDueCards(null, 'subj_cap', 15 * 60 * 1000, capOpts);
    assert.strictEqual(dueDeckSession.length, 5, '[F1-7-10] startSession(deck) gets 5 due cards with 25/30 quota');
    assert.strictEqual(dueSubjSession.length, 5, '[F1-7-11] startSubjectSession(subj_cap) gets 5 due cards with 25/30 quota');

    // Expanded Decks view
    await harness.renderDecks();
    assert(decksContainer.innerHTML.includes('5 cần ôn'), '[F1-7-12] Decks subject header displays capped "5 cần ôn"');
    assert.deepStrictEqual(deckRenderCalls, [{ id: 'd_cap', total: 47, due: 5 }], '[F1-7-13] Expanded deck card displays 5 due');

    // Collapsed Decks view + lazy expand
    deckRenderCalls.length = 0;
    harness.collapsedSubjectIds.add('subj_cap');
    await harness.renderDecks();
    assert(decksContainer.innerHTML.includes('5 cần ôn'), '[F1-7-14] Collapsed subject header still displays capped "5 cần ôn"');
    assert.strictEqual(deckRenderCalls.length, 0, '[F1-7-15] Collapsed deck card deferred until expand');
    harness.toggleSubjectCollapse('subj_cap');
    assert.deepStrictEqual(deckRenderCalls, [{ id: 'd_cap', total: 47, due: 5 }], '[F1-7-16] Lazy-expanded collapsed deck card displays 5 due');

    // Dashboard view + fallback hidden-card exclusion
    await harness.renderDashboard();
    assert.deepStrictEqual(dashRenderCalls, [{ id: 'd_cap', total: 47, due: 5 }], '[F1-7-17] Dashboard deck card displays 5 due');
    assert.strictEqual(elDueToday.textContent, 5, '[F1-7-18] Dashboard stat-due-today displays 5');

    // Verify Dashboard fallback count also excludes suspended/buried when getDueCards is absent
    const origGetDueCards = capDb.getDueCards;
    capDb.getDueCards = undefined;
    dashRenderCalls.length = 0;
    ls.setItem(NEW_CARDS_PER_DAY_KEY, '0'); // unlimited -> 45 non-hidden new cards (suspended/buried still excluded)
    await harness.renderDashboard();
    assert.strictEqual(elDueToday.textContent, 45, '[F1-7-19] Dashboard fallback excludes suspended & buried cards (45 not 47)');
    assert.deepStrictEqual(dashRenderCalls, [{ id: 'd_cap', total: 47, due: 45 }], '[F1-7-20] Dashboard deck badge excludes suspended & buried cards');
    capDb.getDueCards = origGetDueCards;

    // Changing setting-new-cards-limit invalidates both _viewRendered.dashboard and _viewRendered.decks
    harness._viewRendered.dashboard = true;
    harness._viewRendered.decks = true;
    harness.setNewCardsPerDayLimit(50, { silent: true });
    assert.strictEqual(harness._viewRendered.dashboard, false, '[F1-7-21] setNewCardsPerDayLimit invalidates dashboard view cache');
    assert.strictEqual(harness._viewRendered.decks, false, '[F1-7-22] setNewCardsPerDayLimit invalidates decks view cache');
  } finally {
    global.localStorage = prevLS;
    global.document = prevDoc;
    global.db = prevDb;
    global.SRS = prevSRS;
    global.requestAnimationFrame = prevRAF;
    global.cancelAnimationFrame = prevCancelRAF;
  }
});
