const assert = require('node:assert/strict');
const test = require('node:test');
const { createTransactionalIdb } = require('./helpers/test-env.js');

const makeBackup = (name = 'new') => ({
  exportScope: 'all',
  subjects: [{ id: `subj_${name}`, name }],
  decks: [{ id: `deck_${name}`, name, subjectId: `subj_${name}` }],
  cards: [{ id: `card_${name}`, deckId: `deck_${name}`, question: `Question ${name}` }]
});

function mockGlobal(t, key, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else delete globalThis[key];
  });
}

async function setupSettings(t, inst, confirmed = true) {
  const { importModule } = await import('../js/modules/import.js');
  const { settingsModule } = await import('../js/modules/settings.js');
  const restoreSection = { hidden: true };
  const restoreActions = { replaceChildren(...buttons) { this.buttons = buttons; } };
  mockGlobal(t, 'db', inst);
  mockGlobal(t, 'document', {
    getElementById(id) {
      return { 'rollback-snapshots': restoreSection, 'rollback-snapshot-actions': restoreActions }[id] ?? null;
    },
    createElement() {
      return { addEventListener(event, fn) { this[event] = fn; } };
    }
  });
  mockGlobal(t, 'FileReader', class {
    readAsText(json) { this.onload({ target: { result: JSON.stringify(json) } }); }
  });
  const toasts = [];
  const app = {
    ...settingsModule,
    ...importModule,
    withButtonLoading: async (_button, action) => action(),
    openConfirmDialog: async () => confirmed,
    showToast: (message, kind) => toasts.push({ message, kind }),
    updateGlobalStats() {},
    renderDashboard() {},
    refreshSelectiveExportControls() {}
  };
  return {
    app, restoreSection, restoreActions, toasts,
    replace: json => app.handleBackupFileChosen({ target: { files: [json], dataset: { mode: 'replace' } } })
  };
}

test('Settings Replace retains snapshot question and option bytes despite an incoming media ID collision', async t => {
  const { inst, committed } = createTransactionalIdb();
  const old = makeBackup('original');
  const originalQuestion = [1, 3, 5, 7];
  const originalOption = [2, 4, 6, 8];
  const bytesToUrl = bytes => `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
  old.cards[0].images = ['media:question'];
  old.cards[0].rawOptions = [{ id: 'a', text: 'Answer', image: 'media:option' }];
  old.media = [
    { id: 'question', dataUrl: bytesToUrl(originalQuestion) },
    { id: 'option', dataUrl: bytesToUrl(originalOption) }
  ];
  await inst.importAll(old, 'replace');
  await inst.logReview({ cardId: 'card_original', deckId: 'deck_original', isCorrect: true });
  const originalLogs = Array.from(committed.logs.values());
  const { replace, restoreSection, restoreActions, toasts, app } = await setupSettings(t, inst);
  const incoming = makeBackup();
  incoming.cards[0].image = 'media:question';
  incoming.media = [{ id: 'question', dataUrl: bytesToUrl([9, 10]) }];
  const readBytes = async reference => Array.from(new Uint8Array(await (await inst.getMediaBlob(reference)).arrayBuffer()));

  await replace(incoming);
  assert.equal(toasts.at(-1).kind, 'success');
  assert.deepEqual(Array.from(committed.cards.keys()), ['card_new']);
  assert.deepEqual(await readBytes(committed.cards.get('card_new').images[0]), [9, 10]);
  const [snapshot] = await inst.getSnapshots();
  assert.equal('media' in snapshot, false);
  assert.deepEqual(snapshot.mediaIds.sort(), ['option', 'question']);
  assert.equal(restoreSection.hidden, false);
  assert.match(restoreActions.buttons[0].textContent, /\(1 câu\)/);
  app.openConfirmDialog = async () => false;
  await restoreActions.buttons[0].click();
  assert.deepEqual(Array.from(committed.cards.keys()), ['card_new']);
  app.openConfirmDialog = async () => true;
  assert.equal(await restoreActions.buttons[0].click(), true);

  const restored = committed.cards.get('card_original');
  assert.deepEqual(await readBytes(restored.images[0]), originalQuestion);
  assert.deepEqual(await readBytes(restored.rawOptions[0].image), originalOption);
  assert.deepEqual(Array.from(committed.logs.values()), originalLogs);
});

test('Settings Replace performs zero writes on cancellation, invalid backups and failed snapshots', async t => {
  const { inst, committed } = createTransactionalIdb();
  await inst.importAll(makeBackup('original'), 'replace');
  const before = structuredClone(committed);
  const { app, replace, toasts } = await setupSettings(t, inst);
  const snapshot = t.mock.method(inst, 'createSnapshot');
  const tx = t.mock.method(inst, '_tx');
  app.openConfirmDialog = async () => false;
  await replace(makeBackup());
  app.openConfirmDialog = async () => true;

  const invalidBackups = [
    { ...makeBackup(), cards: [null] },
    { ...makeBackup(), cards: [{ ...makeBackup().cards[0], question: 123 }] },
    { ...makeBackup(), cards: [{ ...makeBackup().cards[0], deckId: 'missing' }] },
    { ...makeBackup(), review_logs: [null] },
    { ...makeBackup(), exportScope: 'deck' },
    { ...makeBackup(), exportScope: 'subject' }
  ];
  for (const invalid of invalidBackups) {
    await replace(invalid);
    assert.equal(toasts.at(-1).kind, 'error');
  }
  assert.equal(snapshot.mock.calls.length, 0);
  for (const fail of [async () => null, async () => ({}), async () => { throw new Error('QuotaExceededError'); }]) {
    snapshot.mock.mockImplementation(fail);
    await replace(makeBackup());
    assert.match(toasts.at(-1).message, /Đã hủy ghi đè/);
  }
  assert.equal(tx.mock.calls.length, 0);
  assert.deepEqual(committed, before);
});

test('Merge rolls back entities and images together if a card write fails, then commits on retry', async () => {
  const { inst, committed, setFailCardPutAt } = createTransactionalIdb();
  await inst.importAll(makeBackup('original'), 'replace');
  const before = structuredClone(committed);
  const merge = makeBackup();
  merge.cards[0].image = 'data:image/png;base64,AQID';
  merge.cards.push({ ...merge.cards[0], id: 'card_second' });
  setFailCardPutAt(2);
  await assert.rejects(inst.importAll(merge), { name: 'QuotaExceededError' });
  assert.deepEqual(committed, before);

  setFailCardPutAt(-1);
  assert.deepEqual(await inst.importAll(merge), { subjectsCount: 1, decksCount: 1, cardsCount: 2 });
  assert.deepEqual(Array.from(committed.cards.keys()), ['card_original', 'card_new', 'card_second']);
  assert.equal(committed.media.size, 1);
});

test('Full export and Replace preserve review logs and recompute lifetime stats', async () => {
  const { inst } = createTransactionalIdb();
  await inst.importAll(makeBackup(), 'replace');
  await inst.logReview({ cardId: 'card_new', deckId: 'deck_new', rating: 3, isCorrect: true });
  await inst.logReview({ cardId: 'card_deleted', deckId: 'deck_deleted', rating: 1, isCorrect: false });
  await inst.logReview({ cardId: 'card_new', rating: 1, isCorrect: false });
  const full = await inst.exportSelective({ scope: 'all' });
  assert.equal(full.review_logs.length, 3);
  const scoped = await inst.exportSelective({ scope: 'deck', deckId: 'deck_new' });
  assert.equal('review_logs' in scoped, false);

  const { inst: destination, committed } = createTransactionalIdb();
  await destination.logReview({ cardId: 'stale_card', isCorrect: false });
  await destination.getAllLogStats();
  await destination.importAll(JSON.parse(JSON.stringify(full)), 'replace');
  assert.deepEqual(Array.from(committed.logs.values()), full.review_logs);
  assert.deepEqual(await destination.getAllLogStats(), { totalReviews: 3, correctReviews: 1 });

  const older = { ...full };
  delete older.review_logs;
  await destination.importAll(older, 'replace');
  assert.deepEqual(await destination.getAllLogStats(), { totalReviews: 0, correctReviews: 0 });
});

test('Legacy cleanup checks quiz and audio markers independently in Settings and at deletion', async t => {
  const { settingsModule } = await import('../js/modules/settings.js');
  const { inst } = createTransactionalIdb();
  const existing = new Set(['MindSparksQuizDB', 'MindSparksLofiDB']);
  let audioStatus = 'skipped_non_empty';
  const deletes = [];
  const button = {};
  mockGlobal(t, 'db', inst);
  mockGlobal(t, 'document', { getElementById: () => button });
  mockGlobal(t, 'localStorage', { getItem: key => key === 'tinhminh_lofi_db_migrated' ? audioStatus : null });
  mockGlobal(t, 'indexedDB', {
    databases: async () => Array.from(existing, name => ({ name })),
    deleteDatabase(name) {
      deletes.push(name);
      existing.delete(name);
      const request = {};
      queueMicrotask(() => request.onsuccess());
      return request;
    }
  });
  const confirmations = [];
  const app = {
    ...settingsModule,
    openConfirmDialog: async payload => { confirmations.push(payload.message); return true; }
  };

  await inst.setMeta('legacy_db_migrated_v1', { status: 'skipped_non_empty' });
  assert.equal(await app.syncLegacyDbCleanupUI(), false);
  assert.equal(button.hidden, true);
  assert.equal((await inst.deleteLegacyDatabases()).deleted, false);
  assert.deepEqual(deletes, []);

  audioStatus = 'migrated';
  assert.deepEqual(await inst.getDeletableLegacyDatabases(), ['MindSparksLofiDB']);
  assert.equal(await app.syncLegacyDbCleanupUI(), true);
  assert.equal(await app.handleCleanupLegacyDb(), true);
  assert.deepEqual(deletes, ['MindSparksLofiDB']);
  assert.match(confirmations[0], /MindSparksLofiDB/);
  assert.doesNotMatch(confirmations[0], /MindSparksQuizDB/);

  await inst.setMeta('legacy_db_migrated_v1', { status: 'verified_empty' });
  assert.deepEqual(await inst.getDeletableLegacyDatabases(), ['MindSparksQuizDB']);
  assert.equal((await inst.deleteLegacyDatabases()).deleted, true);
  assert.deepEqual(deletes, ['MindSparksLofiDB', 'MindSparksQuizDB']);
});

test('Editor images commit with their card and media GC uses fresh cross-tab references', async t => {
  const { inst, committed, setFailCardPutAt } = createTransactionalIdb();
  const { QuizDatabase } = require('../js/db.js');
  const { mediaModule } = await import('../js/modules/media.js');
  const sweeper = new QuizDatabase();
  sweeper.db = inst.db;
  t.mock.method(sweeper, 'init', async () => sweeper.db);
  mockGlobal(t, 'db', inst);
  const bytes = new Uint8Array([2, 3, 5, 7]);
  const blob = new Blob([bytes], { type: 'image/png' });
  const editor = { ...mediaModule, compressImageToWebPBlob: async () => blob };
  await inst.saveDeck({ id: 'deck_media', name: 'Media', subjectId: 'subj_unassigned' });
  assert.deepEqual(await sweeper.getAllCards(), []);
  const draft = await editor.persistCardImageFile(blob);
  assert.equal(committed.media.size, 0);
  assert.equal((await sweeper.gcOrphanedMedia()).deletedCount, 0);
  const card = { id: 'card_media', deckId: 'deck_media', question: 'Photo?', images: [draft] };
  setFailCardPutAt(1);
  await assert.rejects(inst.saveCard(card), /quota/i);
  assert.equal(committed.cards.size, 0);
  assert.equal(committed.media.size, 0);
  setFailCardPutAt(-1);
  await inst.saveCard(card);
  await inst.putMediaBlob(blob, 'media_orphan');
  await inst.putMediaBlob(blob, 'media_snapshot');
  await inst.setMeta('db_snapshots', [{ mediaIds: ['media_snapshot'] }]);
  assert.deepEqual(await sweeper.getAllCards(), []);
  const gcTx = t.mock.method(sweeper, '_tx');
  assert.deepEqual((await sweeper.gcOrphanedMedia()).deletedIds, ['media_orphan']);
  assert.deepEqual(gcTx.mock.calls.map(call => call.arguments), [[['cards', 'meta', 'media'], 'readwrite']]);
  assert.deepEqual(new Uint8Array(await (await inst.getMediaBlob(card.images[0])).arrayBuffer()), bytes);
  assert.ok(await inst.getMediaBlob('media_snapshot'));
});
