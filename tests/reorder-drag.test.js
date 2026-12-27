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
