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
  NEW_CARDS_PER_DAY_KEY,
  NEW_CARDS_PER_DAY_DEFAULT,
  NEW_STUDIED_TODAY_KEY,
  LAST_BACKUP_TS_KEY,
  BACKUP_REMINDER_SNOOZE_KEY,
  FIRST_SEEN_TS_KEY,
  BACKUP_REMINDER_INTERVAL_MS,
  BACKUP_REMINDER_SNOOZE_MS,
  shouldShowBackupReminder
} = require(path.join(ROOT_DIR, 'js/modules/settings.js'));

const tracker = createAssertTracker();
const { assert } = tracker;

after(() => {
  console.log(`[ASSERTION_COUNT] wave-e3.test.js: ${tracker.getCount()}`);
});

function createMockLocalStorage(initial = {}) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [String(k), String(v)]));
  return {
    getItem(k) {
      return store.has(String(k)) ? store.get(String(k)) : null;
    },
    setItem(k, v) {
      store.set(String(k), String(v));
    },
    removeItem(k) {
      store.delete(String(k));
    },
    clear() {
      store.clear();
    }
  };
}

function makeMockElement(tag = 'div', id = '') {
  const attrs = {};
  const classSet = new Set();
  return {
    tagName: tag.toUpperCase(),
    id,
    dataset: {},
    style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    innerHTML: '',
    children: [],
    classList: {
      add(...cls) { cls.forEach((c) => classSet.add(c)); },
      remove(...cls) { cls.forEach((c) => classSet.delete(c)); },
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
    querySelectorAll() { return []; },
    querySelector() { return null; },
    appendChild(child) { this.children.push(child); return child; },
    click() {},
    remove() {},
    focus() {},
    scrollIntoView() {}
  };
}

test('[Wave E3-1] db.getDueCards() caps only new cards while preserving all due learning/review cards', async () => {
  const { inst } = createTransactionalIdb();
  const now = Date.now();
  await inst.saveCardsBatch([
    { id: 'new_1', deckId: 'd1', question: 'N1', srs: { state: 'new', dueDate: null } },
    { id: 'new_2', deckId: 'd1', question: 'N2' },
    { id: 'new_3', deckId: 'd1', question: 'N3', srs: { state: 'new', dueDate: now - 1000 } },
    { id: 'new_4', deckId: 'd1', question: 'N4', srs: { state: 'new', dueDate: null } },
    { id: 'new_5', deckId: 'd1', question: 'N5', srs: { state: 'new', dueDate: null } },
    { id: 'learn_ahead', deckId: 'd1', question: 'L1', srs: { state: 'learning', dueDate: now + 5 * 60 * 1000 } },
    { id: 'learn_late', deckId: 'd1', question: 'L2', srs: { state: 'learning', dueDate: now + 30 * 60 * 1000 } },
    { id: 'rev_due_1', deckId: 'd1', question: 'R1', srs: { state: 'review', dueDate: now - 5000 } },
    { id: 'rev_due_2', deckId: 'd1', question: 'R2', srs: { state: 'lapsed', dueDate: now - 2000 } },
    { id: 'rev_future', deckId: 'd1', question: 'R3', srs: { state: 'review', dueDate: now + 60 * 60 * 1000 } }
  ]);

  // Backward-compatible unlimited modes: omitted, 0, null, Infinity, negative
  const baseline = await inst.getDueCards('d1');
  assert.strictEqual(baseline.length, 8, '[E3-1-1] Omitted options returns all 3 due reviews/learning + all 5 new cards');
  assert.strictEqual((await inst.getDueCards('d1', null, 15 * 60 * 1000, { newCardLimit: 0 })).length, 8,
    '[E3-1-2] newCardLimit=0 acts as unlimited');
  assert.strictEqual((await inst.getDueCards('d1', null, 15 * 60 * 1000, { newCardLimit: null })).length, 8,
    '[E3-1-3] newCardLimit=null acts as unlimited');
  assert.strictEqual((await inst.getDueCards('d1', null, 15 * 60 * 1000, { newCardLimit: Infinity })).length, 8,
    '[E3-1-4] newCardLimit=Infinity acts as unlimited');
  assert.strictEqual((await inst.getDueCards('d1', null, 15 * 60 * 1000, { newCardLimit: -5 })).length, 8,
    '[E3-1-5] Negative newCardLimit acts as unlimited');

  // Positive cap=2 returns all 3 due reviews/learning first + 2 new cards
  const capped2 = await inst.getDueCards('d1', null, 15 * 60 * 1000, { newCardLimit: 2 });
  assert.strictEqual(capped2.length, 5, '[E3-1-6] newCardLimit=2 returns 3 due + 2 new = 5 cards');
  assert.deepStrictEqual(
    capped2.slice(0, 3).map((c) => c.id),
    ['learn_ahead', 'rev_due_1', 'rev_due_2'],
    '[E3-1-7] Due learning/review cards appear first and are never dropped'
  );
  assert.deepStrictEqual(capped2.slice(3).map((c) => c.id), ['new_1', 'new_2'],
    '[E3-1-8] Caps new cards to 2');

  // Subtracts newStudiedToday
  const cappedWithStudied = await inst.getDueCards('d1', null, 15 * 60 * 1000, {
    newCardLimit: 3,
    newStudiedToday: 2
  });
  assert.strictEqual(cappedWithStudied.length, 4, '[E3-1-9] Subtracts newStudiedToday (3 - 2 = 1 new card + 3 due)');
  assert.deepStrictEqual(cappedWithStudied.map((c) => c.id), ['learn_ahead', 'rev_due_1', 'rev_due_2', 'new_1'],
    '[E3-1-10] Includes exact remaining new quota after due cards');

  // When newStudiedToday >= newCardLimit, 0 new cards are returned, all due reviews remain
  const exhausted = await inst.getDueCards('d1', null, 15 * 60 * 1000, {
    newCardLimit: 3,
    newStudiedToday: 5
  });
  assert.deepStrictEqual(exhausted.map((c) => c.id), ['learn_ahead', 'rev_due_1', 'rev_due_2'],
    '[E3-1-11] Exhausted daily new quota excludes new cards while keeping all due reviews');
});

test('[Wave E3-2] Daily new-card cap setting, local-date counter, study/dashboard integration & Cram isolation', async () => {
  const prevLS = global.localStorage;
  const prevDoc = global.document;
  const prevDb = global.db;
  const prevSRS = global.SRS;
  const prevSounds = global.sounds;

  try {
    const ls = createMockLocalStorage();
    global.localStorage = ls;
    const badgeEl = makeMockElement('span', 'new-cards-limit-badge');
    const btns = [20, 30, 50, 100, 0].map((lim) => {
      const b = makeMockElement('button');
      b.classList.add('new-cards-limit-btn');
      b.dataset.limit = String(lim);
      return b;
    });

    global.document = {
      body: makeMockElement('body'),
      getElementById: (id) => (id === 'new-cards-limit-badge' ? badgeEl : null),
      querySelector: () => null,
      querySelectorAll: (sel) => (sel === '.new-cards-limit-btn[data-limit]' ? btns : [])
    };
    global.SRS = SRS;
    global.sounds = { playCorrect() {}, playIncorrect() {}, playFlip() {}, playFanfare() {} };

    const getDueCalls = [];
    global.db = {
      revision: 1,
      _formatLocalDateKey(input) {
        const d = input instanceof Date ? input : new Date(input);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      },
      getAllSubjects: async () => [{ id: 's1', name: 'Subj' }],
      getSubject: async () => ({ id: 's1', name: 'Subj' }),
      getAllDecks: async () => [{ id: 'd1', name: 'Deck', subjectId: 's1' }],
      getAllCards: async () => [],
      getCardsByDeck: async () => [],
      getCardsBySubject: async () => [],
      getMeta: async (_k, def) => def,
      getRecentLogs: async () => [],
      saveCard: async () => {},
      logReview: async () => {},
      getDueCards: async (deckId, subjectId, learnAheadMs, options) => {
        getDueCalls.push({ deckId, subjectId, learnAheadMs, options });
        return [];
      }
    };

    const harness = Object.assign(Object.create(null), App, {
      _viewRendered: { dashboard: true },
      _renderedViewRevision: { dashboard: 1 },
      _renderSeq: { dashboard: 0, decks: 0, bank: 0, stats: 0 },
      clearPerQuestionTimer() {},
      saveActiveSessionState() {},
      observeUnrevealedItems() {},
      updateHeroQuote() {},
      navigateTo() {},
      showToast() {}
    });

    // 1. Default limit & presets
    assert.strictEqual(harness.getNewCardsPerDayLimit(), NEW_CARDS_PER_DAY_DEFAULT,
      '[E3-2-1] Default newCardsPerDay limit is 30 when unset');
    harness.setNewCardsPerDayLimit(50, { silent: true });
    assert.strictEqual(ls.getItem(NEW_CARDS_PER_DAY_KEY), '50', '[E3-2-2] Persists limit in localStorage');
    assert.strictEqual(harness.getNewCardsPerDayLimit(), 50, '[E3-2-3] Reads back updated limit');
    assert(btns[2].classList.contains('active') && btns[2].getAttribute('aria-checked') === 'true',
      '[E3-2-4] Syncs active class and aria-checked on preset buttons');
    harness.setNewCardsPerDayLimit(0, { silent: true });
    assert.strictEqual(harness.getNewCardsPerDayLimit(), 0, '[E3-2-5] Supports 0 (unlimited) preset');
    assert(badgeEl.textContent.includes('Không giới hạn'), '[E3-2-6] Badge displays Không giới hạn when limit=0');
    harness.setNewCardsPerDayLimit('bad-input', { silent: true });
    assert.strictEqual(harness.getNewCardsPerDayLimit(), 30, '[E3-2-7] Invalid input falls back to default 30');

    // 2. Local date tracking & midnight reset
    const day1 = new Date(2026, 11, 14, 10, 0, 0);
    const day2 = new Date(2026, 11, 15, 0, 5, 0);
    assert.strictEqual(harness.getNewCardsStudiedToday(day1), 0, '[E3-2-8] Studied count starts at 0');
    assert.strictEqual(harness.incrementNewCardsStudiedToday(day1), 1, '[E3-2-9] Increments today count to 1');
    assert.strictEqual(harness.incrementNewCardsStudiedToday(day1), 2, '[E3-2-10] Increments today count to 2');
    assert.strictEqual(harness.getNewCardsStudiedToday(day2), 0, '[E3-2-11] Resets count automatically on new local date');

    // 3. Only first SRS review in Study/Flashcard increments counter (not requeue, not Cram)
    ls.removeItem(NEW_STUDIED_TODAY_KEY);
    const newCard = { id: 'nc1', deckId: 'd1', subjectId: 's1', question: 'Q', options: ['A', 'B'], answerIndex: 0, srs: { state: 'new', dueDate: null }, stats: {} };
    const cramNewCard = { id: 'nc2', deckId: 'd1', subjectId: 's1', question: 'Q2', options: ['A', 'B'], answerIndex: 0, srs: { state: 'new', dueDate: null }, stats: {} };

    // Cram mode must NOT increment new-studied-today or mutate card.srs
    await harness._applyStudyAnswerPersistence(
      { mode: 'srs', cramMode: true, cards: [cramNewCard], currentIndex: 0 },
      cramNewCard,
      { isCorrect: true, rating: 3, mode: 'cram', awaitDb: true }
    );
    assert.strictEqual(harness.getNewCardsStudiedToday(), 0,
      '[E3-2-12] Cram mode does not increment newStudiedToday');
    assert.strictEqual(cramNewCard.srs.state, 'new', '[E3-2-13] Cram mode preserves card.srs isolation');

    // First Study answer on newCard (AGAIN) introduces the new card once
    await harness._applyStudyAnswerPersistence(
      { mode: 'srs', cramMode: false, cards: [newCard], currentIndex: 0 },
      newCard,
      { isCorrect: false, rating: 1, mode: 'srs', awaitDb: true }
    );
    assert.strictEqual(harness.getNewCardsStudiedToday(), 1,
      '[E3-2-14] First SRS review on new card increments newStudiedToday to 1');
    // Second answer on the same requeued card (now state='learning', dueDate set) does NOT double-count
    await harness._applyStudyAnswerPersistence(
      { mode: 'srs', cramMode: false, cards: [newCard], currentIndex: 0 },
      newCard,
      { isCorrect: true, rating: 3, mode: 'srs', awaitDb: true }
    );
    assert.strictEqual(harness.getNewCardsStudiedToday(), 1,
      '[E3-2-15] Requeued card graduation does not double-increment newStudiedToday');

    // 4. Dashboard & Study pass { newCardLimit, newStudiedToday } to db.getDueCards()
    harness.setNewCardsPerDayLimit(20, { silent: true });
    await Promise.resolve();
    getDueCalls.length = 0;
    await harness.renderDashboard();
    await harness.startSession('d1', 'srs');
    await harness.startSubjectSession('s1', 'srs');
    assert.strictEqual(getDueCalls.length, 3, '[E3-2-16] Dashboard and both SRS session starters call db.getDueCards');
    getDueCalls.forEach((call, idx) => {
      assert.strictEqual(call.options?.newCardLimit, 20, `[E3-2-17-${idx}] Passes newCardLimit=20`);
      assert.strictEqual(call.options?.newStudiedToday, 1, `[E3-2-18-${idx}] Passes newStudiedToday=1`);
    });
  } finally {
    global.localStorage = prevLS;
    global.document = prevDoc;
    global.db = prevDb;
    global.SRS = prevSRS;
    global.sounds = prevSounds;
  }
});

test('[Wave E3-3] shouldShowBackupReminder() edge cases, export timestamp & 3-day snooze', async () => {
  const dayMs = 24 * 60 * 60 * 1000;
  const now = 1797184800000;

  // 1. Pure eligibility helper edge cases
  assert.strictEqual(
    shouldShowBackupReminder({ totalCards: 19, totalReviews: 50, lastBackupTs: 0, firstSeenTs: now - 30 * dayMs, snoozeUntil: 0, now }),
    false,
    '[E3-3-1] Returns false when totalCards < 20'
  );
  assert.strictEqual(
    shouldShowBackupReminder({ totalCards: 25, totalReviews: 50, lastBackupTs: 0, firstSeenTs: now - 30 * dayMs, snoozeUntil: now + 1000, now }),
    false,
    '[E3-3-2] Returns false while snoozeUntil is in the future'
  );
  assert.strictEqual(
    shouldShowBackupReminder({ totalCards: 25, totalReviews: 50, lastBackupTs: 0, firstSeenTs: now - 30 * dayMs, snoozeUntil: now, now }),
    true,
    '[E3-3-3] Returns true once snoozeUntil expires'
  );
  assert.strictEqual(
    shouldShowBackupReminder({ totalCards: 40, totalReviews: 100, lastBackupTs: now - (7 * dayMs - 1000), firstSeenTs: now - 30 * dayMs, snoozeUntil: 0, now }),
    false,
    '[E3-3-4] Returns false when backed up < 7 days ago even with >= 20 reviews'
  );
  assert.strictEqual(
    shouldShowBackupReminder({ totalCards: 40, totalReviews: 0, lastBackupTs: now - BACKUP_REMINDER_INTERVAL_MS, firstSeenTs: now - 30 * dayMs, snoozeUntil: 0, now }),
    true,
    '[E3-3-5] Returns true when backed up >= 7 days ago'
  );
  assert.strictEqual(
    shouldShowBackupReminder({ totalCards: 20, totalReviews: 19, lastBackupTs: 0, firstSeenTs: now - 2 * dayMs, snoozeUntil: 0, now }),
    false,
    '[E3-3-6] Never backed up with < 20 reviews and < 7 days returns false'
  );
  assert.strictEqual(
    shouldShowBackupReminder({ totalCards: 20, totalReviews: 20, lastBackupTs: 0, firstSeenTs: now - 1000, snoozeUntil: 0, now }),
    true,
    '[E3-3-7] Never backed up with >= 20 reviews returns true'
  );
  assert.strictEqual(
    shouldShowBackupReminder({ totalCards: 20, totalReviews: 0, lastBackupTs: 0, firstSeenTs: now - 7 * dayMs, snoozeUntil: 0, now }),
    true,
    '[E3-3-8] Never backed up with >= 7 days since firstSeenTs returns true'
  );

  // 2. Integration: db.exportAll() vs partial export, banner hide, and 3-day snooze
  const prevLS = global.localStorage;
  const prevDoc = global.document;
  const prevUrl = global.URL;
  const prevBlob = global.Blob;
  const prevDb = global.db;

  try {
    const ls = createMockLocalStorage();
    global.localStorage = ls;
    const banner = makeMockElement('div', 'backup-reminder-banner');
    banner.hidden = true;
    const bannerText = makeMockElement('span', 'backup-reminder-text');
    const exportBtn = makeMockElement('button', 'btn-backup-reminder-export');

    global.document = {
      body: {
        appendChild() {},
        removeChild() {}
      },
      getElementById(id) {
        if (id === 'backup-reminder-banner') return banner;
        if (id === 'backup-reminder-text') return bannerText;
        if (id === 'btn-backup-reminder-export') return exportBtn;
        return null;
      },
      createElement: (tag) => makeMockElement(tag),
      querySelectorAll: () => []
    };
    global.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL() {} };
    global.Blob = class MockBlob {
      constructor(parts) { this.parts = parts; }
    };

    const { inst } = createTransactionalIdb();
    await inst.saveSubject({ id: 's1', name: 'Math' });
    await inst.saveDeck({ id: 'd1', name: 'Deck 1', subjectId: 's1' });
    await inst.saveCard({ id: 'c1', deckId: 'd1', subjectId: 's1', question: 'Q', options: ['A', 'B'], answerIndex: 0 });
    global.db = inst;

    // Partial deck export must NOT set LAST_BACKUP_TS_KEY
    await inst.exportSelective({ scope: 'deck', deckId: 'd1' });
    assert.strictEqual(ls.getItem(LAST_BACKUP_TS_KEY), null,
      '[E3-3-9] Partial deck export does not update tinhminh_last_backup_ts');

    // Full export sets LAST_BACKUP_TS_KEY
    await inst.exportAll();
    const exportedTs = Number(ls.getItem(LAST_BACKUP_TS_KEY));
    assert(Number.isFinite(exportedTs) && exportedTs > 0,
      '[E3-3-10] Full db.exportAll() updates tinhminh_last_backup_ts');

    // Show banner when eligible, then snooze hides for 3 days
    ls.removeItem(LAST_BACKUP_TS_KEY);
    ls.setItem(FIRST_SEEN_TS_KEY, String(now - 10 * dayMs));
    const harness = Object.assign(Object.create(null), App, {
      _exportScope: 'all',
      showToast() {}
    });

    const shown = harness.updateBackupReminderBanner({ totalCards: 30, totalReviews: 25, now });
    assert(shown === true && banner.hidden === false,
      '[E3-3-11] updateBackupReminderBanner reveals #backup-reminder-banner when eligible');

    const snoozeUntil = harness.snoozeBackupReminder(now);
    assert.strictEqual(snoozeUntil, now + BACKUP_REMINDER_SNOOZE_MS,
      '[E3-3-12] snoozeBackupReminder sets 3-day snooze timestamp');
    assert.strictEqual(ls.getItem(BACKUP_REMINDER_SNOOZE_KEY), String(now + BACKUP_REMINDER_SNOOZE_MS),
      '[E3-3-13] Persists snooze timestamp in localStorage');
    assert.strictEqual(banner.hidden, true,
      '[E3-3-14] Snoozing immediately hides #backup-reminder-banner');
    assert.strictEqual(
      harness.updateBackupReminderBanner({ totalCards: 30, totalReviews: 25, now: now + dayMs }),
      false,
      '[E3-3-15] Reminder remains hidden during 3-day snooze window'
    );

    // Re-show after snooze expires, then export from banner hides & sets timestamp
    ls.removeItem(BACKUP_REMINDER_SNOOZE_KEY);
    harness.updateBackupReminderBanner({ totalCards: 30, totalReviews: 25, now });
    assert.strictEqual(banner.hidden, false, '[E3-3-16] Banner visible again before banner export');
    await harness.handleBackupExportClick({ forceFull: true });
    assert.strictEqual(banner.hidden, true, '[E3-3-17] Full backup export hides #backup-reminder-banner');
    assert(Number(ls.getItem(LAST_BACKUP_TS_KEY)) > 0,
      '[E3-3-18] Full backup export updates tinhminh_last_backup_ts');
  } finally {
    global.localStorage = prevLS;
    global.document = prevDoc;
    global.URL = prevUrl;
    global.Blob = prevBlob;
    global.db = prevDb;
  }
});

test('[Wave E3-4] Markup & CSS constraint guards', () => {
  const html = readProjectFile('index.html');
  const styleCss = readProjectFile('css/style.css');
  const themeCss = readProjectFile('css/theme.css');

  assert(
    html.includes('id="backup-reminder-banner"') &&
    html.includes('role="status"') &&
    html.includes('data-action="backup-reminder-export"') &&
    html.includes('data-action="backup-reminder-snooze"'),
    '[E3-4-1] index.html includes #backup-reminder-banner with export & snooze actions'
  );
  assert(/<div[^>]+id="backup-reminder-banner"[^>]+hidden\b/.test(html),
    '[E3-4-2] #backup-reminder-banner is hidden by default via hidden attribute');
  assert(
    html.includes('id="setting-new-cards-limit"') &&
    [20, 30, 50, 100, 0].every((lim) => html.includes(`data-limit="${lim}"`)),
    '[E3-4-3] index.html includes #setting-new-cards-limit with 20, 30, 50, 100, and 0 presets'
  );
  assert(!/\bonclick\s*=/i.test(html), '[E3-4-4] Zero inline onclick= in index.html');

  const totalImportant = (themeCss.match(/!important/g) || []).length + (styleCss.match(/!important/g) || []).length;
  assert(totalImportant <= 67, `[E3-4-5] Total !important <= 67 (actual: ${totalImportant})`);
  assert(!/z-index\s*:\s*(?:999|[1-9]\d{3,})/.test(styleCss), '[E3-4-6] Zero magic z-index >= 999');
  assert(!/\)\s+:[a-zA-Z]/.test(styleCss), '[E3-4-7] Zero minifier-unsafe ") :" patterns');
  assert(!/transition\s*:[^;]*\b(?:all|box-shadow|backdrop-filter)\b/i.test(styleCss),
    '[E3-4-8] Zero transition: all/box-shadow/backdrop-filter in style.css');
  assert(
    styleCss.includes('@layer reset, tokens, base, layout, components, views, themes, perf, utilities;'),
    '[E3-4-9] All 9 @layers intact in style.css'
  );
});
