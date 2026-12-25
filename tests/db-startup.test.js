const assert = require('node:assert/strict');
const { test } = require('node:test');
const { QuizDatabase } = require('../js/db.js');
const { createTransactionalIdb, loadLegacyGlobals } = require('./helpers/test-env');

loadLegacyGlobals();

const sample = {
  quiz_title: 'Sample deck',
  questions: [{
    question: 'What is 1 + 1?',
    options: [{ id: 'a', text: '2' }, { id: 'b', text: '3' }],
    correct_option_id: 'a'
  }]
};

function startupFixture(t, { legacy = null } = {}) {
  const { inst, committed, setFailCardPutAt } = createTransactionalIdb();
  const connection = inst.db;
  connection.close = () => {};
  let created = false;
  const savedIndexedDB = global.indexedDB;
  t.after(() => { global.indexedDB = savedIndexedDB; });
  const factory = {
    async databases() {
      return legacy ? [{ name: QuizDatabase.LEGACY_DB_NAME, version: 3 }] : [];
    },
    open(name, version) {
      const request = {};
      if (name === QuizDatabase.LEGACY_DB_NAME) {
        assert.ok(legacy);
        queueMicrotask(() => request.onsuccess({ target: { result: legacy.db } }));
        return request;
      }
      assert.equal(name, 'TinhMinhLaKeyDB');
      assert.equal(version, 3);
      factory.scheduleOpen(request, () => {
        if (!created) {
          const stores = new Set();
          const newDatabase = {
            objectStoreNames: { contains: (name) => stores.has(name) },
            createObjectStore(name) {
              stores.add(name);
              return {
                createIndex() {},
                put(record) { committed[name].set(record.key, record); }
              };
            }
          };
          request.onupgradeneeded({ oldVersion: 0, target: { result: newDatabase } });
          created = true;
        }
        request.onsuccess({ target: { result: connection } });
      });
      return request;
    },
    scheduleOpen(request, open) { queueMicrotask(open); }
  };
  global.indexedDB = factory;

  const newClient = () => {
    const db = new QuizDatabase();
    db._loadSampleData = async () => sample;
    return db;
  };
  return { factory, newClient, connection, committed, setFailCardPutAt };
}

test('startup retries after indexedDB.open throws synchronously', async (t) => {
  const { factory, newClient, connection } = startupFixture(t);
  const db = newClient();
  const open = factory.open.bind(factory);
  let attempts = 0;
  factory.open = (...args) => {
    if (++attempts === 1) throw new Error('IndexedDB temporarily unavailable');
    return open(...args);
  };

  await assert.rejects(db.init(), /IndexedDB temporarily unavailable/);
  assert.equal(db.initPromise, null);
  assert.equal(db.db, null);
  assert.equal(await db.init(), connection);
  assert.equal(attempts, 2);
});

test('blocked startup stays pending and resolves when the connection is released', async (t) => {
  const { factory, newClient, connection } = startupFixture(t);
  const db = newClient();
  const blocked = Promise.withResolvers();
  let release;
  factory.scheduleOpen = (request, open) => {
    release = open;
    queueMicrotask(() => {
      request.onblocked();
      blocked.resolve();
    });
  };
  const warn = t.mock.method(console, 'warn', () => {});

  const ready = db.init();
  await blocked.promise;
  assert.equal(db.db, null);
  assert.equal(db.init(), ready);
  assert.equal(warn.mock.callCount(), 1);
  release();
  assert.equal(await ready, connection);
});

test('concurrent startup callers wait through migration and sample seeding', async (t) => {
  const { newClient, committed } = startupFixture(t);
  const db = newClient();
  const migrating = Promise.withResolvers();
  const resumeMigration = Promise.withResolvers();
  const seeding = Promise.withResolvers();
  const resumeSeeding = Promise.withResolvers();
  const migrate = db._migrateLegacyQuizDBIfNeeded;
  db._migrateLegacyQuizDBIfNeeded = async function (connection) {
    migrating.resolve();
    await resumeMigration.promise;
    return migrate.call(this, connection);
  };
  db._loadSampleData = async () => {
    seeding.resolve();
    await resumeSeeding.promise;
    return sample;
  };

  const first = db.init();
  await migrating.promise;
  const duringMigration = db.init();
  assert.equal(duringMigration, first);
  assert.equal(db.db, null);
  resumeMigration.resolve();
  await seeding.promise;
  const duringSeed = db.init();
  const read = db.getAllDecks();
  assert.equal(duringSeed, first);
  assert.equal(committed.decks.size, 0);
  assert.equal(db.db, null);
  resumeSeeding.resolve();

  await Promise.all([first, duringMigration, duringSeed]);
  const [deck] = await read;
  assert.equal(committed.decks.size, 1);
  assert.equal(committed.cards.size, 1);
  assert.equal([...committed.cards.values()][0].deckId, deck.id);
});

test('a failed legacy copy does not seed sample data and retries atomically', async (t) => {
  const legacy = createTransactionalIdb();
  legacy.inst.db.close = () => {};
  legacy.committed.decks.set('deck_original', { id: 'deck_original', name: 'Original' });
  for (const id of ['card_first', 'card_second']) {
    legacy.committed.cards.set(id, { id, deckId: 'deck_original', question: 'Original question' });
  }
  const { newClient, committed, setFailCardPutAt } = startupFixture(t, { legacy: legacy.inst });
  const db = newClient();
  const loadSample = t.mock.method(db, '_loadSampleData');
  setFailCardPutAt(2);

  await assert.rejects(db.init(), /Storage quota exceeded/);
  assert.equal(db.initPromise, null);
  assert.equal(committed.decks.size, 0);
  assert.equal(committed.cards.size, 0);
  assert.equal(committed.meta.has('legacy_db_migrated_v1'), false);
  assert.equal(loadSample.mock.callCount(), 0);
  assert.equal(legacy.committed.cards.size, 2);

  setFailCardPutAt(-1);
  await db.init();
  assert.deepEqual([...committed.decks.keys()], ['deck_original']);
  assert.deepEqual([...committed.cards.keys()], ['card_first', 'card_second']);
  assert.equal(committed.meta.get('legacy_db_migrated_v1').value.status, 'migrated');
  assert.equal(loadSample.mock.callCount(), 0);
});

test('sample seeding retries without leaving an empty or duplicate sample deck', async (t) => {
  const { newClient, committed, setFailCardPutAt } = startupFixture(t);
  const db = newClient();
  setFailCardPutAt(1);

  await assert.rejects(db.init(), /Storage quota exceeded/);
  assert.equal(committed.decks.size, 0);
  assert.equal(committed.cards.size, 0);
  assert.equal(committed.meta.get(QuizDatabase.SAMPLE_DECK_PENDING_KEY).value, true);

  setFailCardPutAt(-1);
  await db.init();
  assert.equal(committed.decks.size, 1);
  assert.equal(committed.cards.size, 1);
  assert.equal(committed.meta.has(QuizDatabase.SAMPLE_DECK_PENDING_KEY), false);
});

test('reloading a deliberately emptied library does not seed again', async (t) => {
  const { newClient, committed } = startupFixture(t);
  const first = newClient();
  await first.init();
  const [deck] = await first.getAllDecks();
  const [card] = await first.getAllCards();
  await first.deleteCard(card.id);
  const emptyDeckClient = newClient();
  const loadSample = t.mock.method(emptyDeckClient, '_loadSampleData');
  await emptyDeckClient.init();
  assert.deepEqual(await emptyDeckClient.getAllCards(), []);
  assert.deepEqual((await emptyDeckClient.getAllDecks()).map(item => item.id), [deck.id]);
  assert.equal(loadSample.mock.callCount(), 0);

  await emptyDeckClient.deleteDeck(deck.id);
  assert.equal(committed.cards.size, 0);
  assert.equal(committed.decks.size, 0);

  const reloaded = newClient();
  await reloaded.init();
  assert.deepEqual(await reloaded.getAllDecks(), []);
  assert.deepEqual(await reloaded.getAllCards(), []);
});
