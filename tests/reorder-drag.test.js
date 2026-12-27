const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createTransactionalIdb } = require('./helpers/test-env');

function createLibrary() {
  const library = createTransactionalIdb();
  const { subjects, decks } = library.committed;
  subjects.set('subj_a', { id: 'subj_a', name: 'A', order: 1 });
  subjects.set('subj_hidden', { id: 'subj_hidden', name: 'Hidden', order: 2 });
  subjects.set('subj_b', { id: 'subj_b', name: 'B', order: 3 });
  decks.set('deck_a1', { id: 'deck_a1', name: 'A1', subjectId: 'subj_a' });
  decks.set('deck_b1', { id: 'deck_b1', name: 'B1', subjectId: 'subj_b' });
  decks.set('deck_a2', { id: 'deck_a2', name: 'A2', subjectId: 'subj_a' });
  decks.set('deck_a3', { id: 'deck_a3', name: 'A3', subjectId: 'subj_a' });
  return library;
}

const ids = rows => rows.map(row => row.id);
const ranks = rows => Object.fromEntries(rows.map(row => [row.id, row.sortOrder]));

test('sortItemsByOrder puts finite ranks first and uses the legacy fallback for ties and missing ranks', () => {
  const { inst } = createLibrary();
  const rows = [
    { id: 'legacy-b', order: 2 }, { id: 'pinned-b', order: 4, sortOrder: 0 },
    { id: 'legacy-a', order: 1, sortOrder: '99' }, { id: 'pinned-a', order: 3, sortOrder: 0 },
    { id: 'legacy-c', order: 3, sortOrder: Infinity }, { id: 'first', sortOrder: -5 }
  ];
  assert.deepEqual(ids(inst.sortItemsByOrder(rows, (a, b) => a.order - b.order)),
    ['first', 'pinned-a', 'pinned-b', 'legacy-a', 'legacy-b', 'legacy-c']);
  assert.equal(rows[0].id, 'legacy-b');
});

test('subject and deck reorders commit once, refresh warm readers and broadcast via markDbDirty', async t => {
  const { inst, committed } = createLibrary();
  await inst.getSubjectSummaries();
  const tx = t.mock.method(inst, '_tx');
  const { App } = await import('../js/app.js');
  const messages = [];
  const app = { ...App, _tabId: 'reorder-tab', _syncChannel: { postMessage: msg => messages.push(msg) } };
  const dbGlobal = Object.getOwnPropertyDescriptor(globalThis, 'db');
  Object.defineProperty(globalThis, 'db', { value: inst, configurable: true });
  t.after(() => {
    if (dbGlobal) Object.defineProperty(globalThis, 'db', dbGlobal);
    else delete globalThis.db;
  });
  inst.onOrderChange = () => app.markDbDirty();

  await inst.updateSubjectsOrder(['subj_b', 'subj_a']);
  assert.deepEqual(tx.mock.calls.map(call => call.arguments), [['subjects', 'readwrite']]);
  assert.deepEqual(ranks([...committed.subjects.values()]), { subj_a: 2000, subj_hidden: 1000, subj_b: 0 });
  assert.deepEqual(ids(await inst.getAllSubjects()), ['subj_b', 'subj_hidden', 'subj_a']);
  assert.equal(tx.mock.callCount(), 1, 'ordered subjects should be served from the warm cache');
  assert.deepEqual(ids(await inst.getSubjectSummaries()), ['subj_b', 'subj_hidden', 'subj_a']);
  assert.equal(app._viewRendered.decks, false);
  assert.equal(messages.length, 1);

  tx.mock.resetCalls();
  await inst.updateDecksOrder('subj_a', ['deck_a2', 'deck_a1']);
  assert.deepEqual(tx.mock.calls.map(call => call.arguments), [['decks', 'readwrite']]);
  assert.deepEqual(ranks([...committed.decks.values()]), { deck_a1: 1000, deck_b1: undefined, deck_a2: 0, deck_a3: 2000 });
  assert.deepEqual(ids(await inst.getAllDecks()), ['deck_a2', 'deck_b1', 'deck_a1', 'deck_a3']);
  assert.equal(tx.mock.callCount(), 1, 'ordered decks should be served from the warm cache');
  assert.deepEqual(ids(await inst.getDecksBySubject('subj_a')), ['deck_a2', 'deck_a1', 'deck_a3']);
  assert.deepEqual(ids(await inst.getDecksBySubject('subj_b')), ['deck_b1']);
  const a = (await inst.getSubjectSummaries()).find(subject => subject.id === 'subj_a');
  assert.deepEqual(ids(a.decks.map(item => item.deck)), ['deck_a2', 'deck_a1', 'deck_a3']);
  assert.deepEqual(messages.map(({ type, senderId }) => [type, senderId]), [
    ['DB_DIRTY', 'reorder-tab'], ['DB_DIRTY', 'reorder-tab']
  ]);
});

test('invalid reorder IDs and a partial write failure leave persisted ranks, cache revision and broadcasts untouched', async t => {
  const { inst, committed } = createLibrary();
  const notify = t.mock.fn();
  inst.onOrderChange = notify;
  const revision = inst.revision;
  await assert.rejects(inst.updateSubjectsOrder(['all', 'subj_a']), /đã thay đổi/);
  await assert.rejects(inst.updateDecksOrder('subj_a', ['deck_b1', 'deck_a1']), /đã thay đổi/);

  const originalTx = inst._tx;
  let writes = 0;
  t.mock.method(inst, '_tx', (storeName, mode) => {
    const tx = originalTx(storeName, mode);
    const objectStore = tx.objectStore.bind(tx);
    tx.objectStore = name => {
      const store = objectStore(name);
      const put = store.put;
      store.put = row => {
        if (++writes === 2) throw new Error('simulated reorder write failure');
        return put(row);
      };
      return store;
    };
    return tx;
  });
  await assert.rejects(inst.updateSubjectsOrder(['subj_b', 'subj_a']), /simulated reorder write failure/);
  assert.equal(writes, 2);
  assert.ok([...committed.subjects.values(), ...committed.decks.values()].every(row => !('sortOrder' in row)));
  assert.equal(inst.revision, revision);
  assert.equal(notify.mock.callCount(), 0);
});

test('new and imported entities append after existing manual and legacy entries', async () => {
  const { inst } = createLibrary();
  await inst.updateSubjectsOrder(['subj_b', 'subj_a']);
  await inst.updateDecksOrder('subj_a', ['deck_a2', 'deck_a1']);
  await inst.saveSubject({ id: 'subj_new', name: 'New' });
  await inst.saveDeck({ id: 'deck_new', name: 'New', subjectId: 'subj_a' });
  await inst.commitImportBatch({
    deck: { id: 'deck_import', name: 'Import', subjectId: 'subj_a' },
    cards: [{ question: 'Imported?', options: ['Yes', 'No'], correct: 0 }]
  });
  assert.deepEqual(ids(await inst.getAllSubjects()), ['subj_b', 'subj_hidden', 'subj_a', 'subj_new']);
  assert.deepEqual(ids(await inst.getDecksBySubject('subj_a')), ['deck_a2', 'deck_a1', 'deck_a3', 'deck_new', 'deck_import']);
  assert.deepEqual(ids(await inst.getDecksBySubject('subj_b')), ['deck_b1']);
});

test('full and selective backup, Merge, Replace and snapshots preserve numeric ranks and support legacy backups', async () => {
  const { inst } = createLibrary();
  await inst.updateSubjectsOrder(['subj_b', 'subj_hidden', 'subj_a']);
  await inst.updateDecksOrder('subj_a', ['deck_a2', 'deck_a1']);
  const expectedSubjects = ranks(await inst.getAllSubjects());
  const expectedDecks = ranks(await inst.getAllDecks());
  const backup = JSON.parse(JSON.stringify(await inst.exportAll()));
  const selective = await inst.exportSelective({ scope: 'deck', deckId: 'deck_a2' });
  assert.equal(selective.subjects[0].sortOrder, expectedSubjects.subj_a);
  assert.equal(selective.decks[0].sortOrder, expectedDecks.deck_a2);

  const { inst: dest } = createTransactionalIdb();
  await dest.importAll(backup, 'replace');
  assert.deepEqual(ranks(await dest.getAllSubjects()), expectedSubjects);
  assert.deepEqual(ranks(await dest.getAllDecks()), expectedDecks);
  const snapshot = await dest.createSnapshot('before-legacy-import');

  const legacy = structuredClone(backup);
  for (const row of [...legacy.subjects, ...legacy.decks]) delete row.sortOrder;
  await dest.importAll(legacy, 'merge');
  assert.deepEqual(ranks(await dest.getAllSubjects()), expectedSubjects);
  assert.deepEqual(ranks(await dest.getAllDecks()), expectedDecks);
  await dest.importAll(legacy, 'replace');
  assert.ok((await dest.getAllSubjects()).every(row => !('sortOrder' in row)));
  assert.ok((await dest.getAllDecks()).every(row => !('sortOrder' in row)));
  await dest.restoreSnapshot(snapshot.id);
  assert.deepEqual(ranks(await dest.getAllSubjects()), expectedSubjects);
  assert.deepEqual(ranks(await dest.getAllDecks()), expectedDecks);

  await dest.importAll(legacy, 'replace');
  await dest.importAll(backup, 'merge');
  assert.deepEqual(ranks(await dest.getAllSubjects()), expectedSubjects);
  assert.deepEqual(ranks(await dest.getAllDecks()), expectedDecks);
});

test('renderDecks always places Tất cả môn before the ordered subject chips and groups', async t => {
  const { decksModule } = await import('../js/modules/decks.js');
  const { inst } = createLibrary();
  await inst.updateSubjectsOrder(['subj_b', 'subj_a', 'subj_hidden']);
  const quickbar = { style: {}, querySelector: () => null };
  const container = { querySelectorAll: () => [] };
  for (const [name, value] of Object.entries({
    db: { revision: inst.revision, getSubjectSummaries: async () => (await inst.getAllSubjects()).map(row => ({ ...row, decks: [] })) },
    document: { getElementById: id => id === 'decks-list-container' ? container : quickbar }
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
  const app = {
    ...decksModule, collapsedSubjectIds: new Set(), _escapeHtml: String, renderSubjectIcon: () => '',
    getMonoSvg: () => '', renderEmptyState: () => '', observeUnrevealedItems: () => {}
  };
  await app.renderDecks();
  const chips = [...quickbar.innerHTML.matchAll(/data-action="filter-decks-subject" data-subject-id="([^"]+)"/g)];
  const groups = [...container.innerHTML.matchAll(/class="subject-group" data-subject-id="([^"]+)"/g)];
  assert.deepEqual(chips.map(match => match[1]), ['all', 'subj_b', 'subj_a', 'subj_hidden']);
  assert.deepEqual(groups.map(match => match[1]), ['subj_b', 'subj_a', 'subj_hidden']);
  assert.match(quickbar.innerHTML, /<span>Tất cả môn<\/span>/);
});

test('toggleSubjectCollapse flushes lazy expandedDeckQueue decks and settles arrive/reveal without replay', async t => {
  const { decksModule } = await import('../js/modules/decks.js');
  const makeEl = (tag, attrs = {}) => {
    const classes = new Set((attrs.className || '').split(/\s+/).filter(Boolean));
    const el = {
      tagName: tag.toUpperCase(),
      id: attrs.id || '',
      dataset: { ...(attrs.dataset || {}) },
      style: {
        _map: {},
        setProperty(k, v) { this._map[k] = v; },
        removeProperty(k) { delete this._map[k]; }
      },
      children: [],
      parentElement: null,
      classList: {
        add: (...names) => names.forEach(n => classes.add(n)),
        remove: (...names) => names.forEach(n => classes.delete(n)),
        contains: n => classes.has(n),
        toggle: (n, force) => force === undefined ? (classes.has(n) ? (classes.delete(n), false) : (classes.add(n), true)) : (force ? (classes.add(n), true) : (classes.delete(n), false))
      },
      setAttribute(k, v) { this[`_attr_${k}`] = v; },
      getAttribute(k) { return k === 'data-subject-grid' ? this.dataset.subjectGrid : this[`_attr_${k}`]; },
      appendChild(child) {
        if (child && child._isFragment) {
          for (const c of child.children) this.appendChild(c);
          return child;
        }
        child.parentElement = this;
        this.children.push(child);
        return child;
      },
      remove() {
        if (!this.parentElement) return;
        const idx = this.parentElement.children.indexOf(this);
        if (idx >= 0) this.parentElement.children.splice(idx, 1);
        this.parentElement = null;
      },
      closest(sel) {
        if (sel === '.subject-group') return this.classList.contains('subject-group') ? this : this.parentElement?.closest?.(sel) || null;
        return null;
      },
      querySelector(sel) {
        if (sel === '.subject-group-header') return this._header || null;
        if (sel === '.subject-collapse-btn') return this._btn || null;
        if (sel === '.decks-grid') return this._grid || null;
        if (sel === '.dashboard-deck-actions') return null;
        return null;
      },
      querySelectorAll() { return []; },
      addEventListener() {}
    };
    return el;
  };

  // Build 10 decks across 2 subjects (> DECK_BATCH_SIZE=8 so subj_2's decks sit in expandedDeckQueue).
  const summaries = [
    {
      id: 'subj_1', name: 'One', icon: '📘', decksCount: 8, totalCards: 8, dueCards: 0,
      decks: Array.from({ length: 8 }, (_, i) => ({ deck: { id: `d1_${i}`, name: `D1-${i}`, subjectId: 'subj_1' }, count: 1, due: 0 }))
    },
    {
      id: 'subj_2', name: 'Two', icon: '📗', decksCount: 2, totalCards: 2, dueCards: 0,
      decks: [
        { deck: { id: 'd2_0', name: 'D2-0', subjectId: 'subj_2' }, count: 1, due: 0 },
        { deck: { id: 'd2_1', name: 'D2-1', subjectId: 'subj_2' }, count: 1, due: 0 }
      ]
    }
  ];

  const grid1 = makeEl('div', { className: 'decks-grid', dataset: { subjectGrid: 'subj_1' } });
  const grid2 = makeEl('div', { className: 'decks-grid', dataset: { subjectGrid: 'subj_2' } });
  const header2 = makeEl('div', { className: 'subject-group-header arrive-item arrive-pending' });
  const btn2 = makeEl('button', { className: 'subject-collapse-btn' });
  const body2 = makeEl('div', { id: 'subject-body-subj_2', className: 'subject-group-body' });
  body2._grid = grid2;
  const group2 = makeEl('div', { className: 'subject-group scroll-reveal-item', dataset: { subjectId: 'subj_2', arriveGroupState: 'pending' } });
  group2._header = header2;
  group2._btn = btn2;
  group2.appendChild(header2);
  group2.appendChild(body2);
  group2.querySelectorAll = sel => sel.includes('arrive-pending') ? [header2] : [];

  const container = makeEl('div', { id: 'decks-list-container' });
  container.querySelectorAll = sel => sel.includes('data-subject-grid') ? [grid1, grid2] : [];
  const quickbar = { style: {}, querySelector: () => null };

  const fakeDoc = {
    activeElement: null,
    getElementById: id => id === 'decks-list-container' ? container : id === 'decks-subject-quickbar' ? quickbar : id === 'subject-body-subj_2' ? body2 : null,
    createElement: tag => {
      const el = makeEl(tag);
      Object.defineProperty(el, 'innerHTML', {
        set(val) {
          this._html = val;
          this.children = [...String(val).matchAll(/data-deck-id="([^"]+)"/g)].map(m => makeEl('div', { className: 'deck-card', dataset: { deckId: m[1] } }));
        },
        get() { return this._html || ''; }
      });
      return el;
    },
    createDocumentFragment: () => ({ _isFragment: true, children: [], appendChild(c) { this.children.push(c); return c; } })
  };

  for (const [name, value] of Object.entries({
    db: { revision: 1, getSubjectSummaries: async () => summaries },
    document: fakeDoc,
    IntersectionObserver: undefined
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
  // Keep IntersectionObserver truthy with a no-op observer so DECK_BATCH_SIZE=8 leaves subj_2 in expandedDeckQueue.
  class FakeIO { observe() {} unobserve() {} disconnect() {} }
  const prevIO = Object.getOwnPropertyDescriptor(globalThis, 'IntersectionObserver');
  Object.defineProperty(globalThis, 'IntersectionObserver', { configurable: true, value: FakeIO });
  t.after(() => prevIO ? Object.defineProperty(globalThis, 'IntersectionObserver', prevIO) : delete globalThis.IntersectionObserver);

  const unobservedArrive = [];
  const unobservedScroll = [];
  const app = {
    ...decksModule,
    collapsedSubjectIds: new Set(),
    _escapeHtml: String,
    renderSubjectIcon: () => '',
    getMonoSvg: () => '<svg></svg>',
    renderEmptyState: () => '',
    _createDeckCardHtml: deck => `<div class="deck-card" data-deck-id="${deck.id}"></div>`,
    observeUnrevealedItems: () => {},
    _arriveObserver: { unobserve: el => unobservedArrive.push(el) },
    _scrollObserver: { unobserve: el => unobservedScroll.push(el) }
  };

  await app.renderDecks();
  assert.equal(grid1.children.length, 8);
  assert.equal(grid2.children.length, 0, 'subj_2 decks remain queued behind lazy sentinel initially');

  // Collapse subj_2 then expand it: queued decks must flush immediately and group must settle without arrive replay.
  app.toggleSubjectCollapse('subj_2');
  assert.equal(body2.style.display, 'none');
  app.toggleSubjectCollapse('subj_2');
  assert.equal(body2.style.display, 'block');
  assert.equal(body2.classList.contains('collapsed'), false);
  assert.deepEqual(grid2.children.map(c => c.dataset.deckId), ['d2_0', 'd2_1']);
  assert.equal(group2.dataset.arriveGroupState, 'arrived');
  assert.equal(group2.classList.contains('is-revealed'), true);
  assert.equal(header2.classList.contains('arrive-pending'), false);
  assert.ok(unobservedArrive.includes(group2));
  assert.ok(unobservedScroll.includes(group2));
});

test('reorder CSS enforces dashed placeholder, floating ghost tokens, zero backdrop-filter and zero magic z-index', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.match(css, /#view-decks \.is-reorder-placeholder\s*\{[^}]*border:\s*2px dashed var\(--accent\)/);
  assert.match(css, /#view-decks \.is-reorder-placeholder > \*\s*\{[^}]*visibility:\s*hidden/);
  assert.match(css, /#view-decks \.is-reorder-flipping\s*\{[^}]*transition:\s*transform 180ms cubic-bezier\(0\.2,\s*0,\s*0,\s*1\)/);
  assert.match(css, /\.reorder-floating-ghost\s*\{[^}]*z-index:\s*var\(--z-popover\)[^}]*backdrop-filter:\s*none/);
  assert.doesNotMatch(css, /\)\s+:/, 'CSS must not contain ) : descendant selectors');
});
