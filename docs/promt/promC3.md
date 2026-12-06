# Wave C3 — IndexedDB `media` Blob Store, Modular `node --test` Suites & Architecture Sync

ROLE: Principal Frontend Storage & Test Architecture Engineer (Zero-Regression Final Wave).
BRANCH: `refactor/wave-c3-media-blob-tests` (from latest `main`).

## Scope & Architecture
1. Move card images from inline base64 strings inside IndexedDB card records into a dedicated IndexedDB `media` Blob object store with managed `ObjectURL` lifecycle and automatic legacy migration (preventing 4 GB mobile RAM OOM).
2. Split the ~8,800-line monolithic `tests/test-runner.js` into modular `node --test` suites under `tests/` while preserving 100% of existing `1,938+` assertions and keeping `node tests/test-runner.js` backward-compatible.
3. Sync `ARCHITECTURE_GRAPH.md` once at the end to reflect the completed Wave C1–C3 architecture.

## Requirements (3 Verified Stages)

### Stage 1 — IndexedDB `media` Blob Store, Automatic Migration & Managed `ObjectURL` Lifecycle
Target files: `js/db.js`, `js/modules/media.js`, `js/modules/bank.js`, `js/modules/study.js`, `js/modules/exam.js`, `js/modules/import.js`, `js/modules/modals.js`, `js/modules/events.js`, `js/modules/rich-text.js`, `js/parser.js`, `js/app.js`.
1. Audit every place card images (`card.images`, `card.image`, `card.explanationImages`, `rawOptions[].image`, `options[].image`) are created, compressed, validated (`globalThis.MindSparksSecurity`), stored, rendered, opened in lightbox, deleted, snapshotted, exported, or imported.
2. Upgrade IndexedDB schema in `js/db.js`:
   - Add dedicated `media` object store (`keyPath: 'id'`, storing `{ id, blob, mimeType, size, createdAt }`) without breaking existing `subjects`, `decks`, `cards`, `logs`, `meta` stores.
   - Implement idempotent, crash-safe background/startup migration (`db.migrateInlineCardImagesToMedia()`) converting existing inline `data:image/...` strings in stored cards into `Blob` entries in `media` and replacing them on the card record with compact `media:<id>` references.
   - Provide `db.putMediaBlob(blob, id?)`, `db.getMediaBlob(id)`, `db.deleteMediaBlobs(ids)`, and `db.gcOrphanedMedia()` wired cleanly into `deleteCard`, `deleteDeck`, `updateCardContent`, `importAll('replace')`, and `restoreSnapshot`.
3. Update `globalThis.MindSparksSecurity` image allowlist to explicitly permit valid `media:<id>` references (strict regex `^media:[a-zA-Z0-9_-]{1,128}$`, zero XSS risk).
4. Implement managed `ObjectURL` resolution & revocation in `js/modules/media.js`:
   - Compress & store card images directly as `Blob` via `db.putMediaBlob(...)`, storing only `media:<id>` on cards.
   - Resolve `media:<id>` asynchronously to cached `blob:` URLs with bounded LRU cache and `URL.revokeObjectURL()` cleanup on card deletion, `importAll('replace')`, or cache eviction.
   - Wire all rendering points (Bank, Study Quiz / Flashcard / Blind, Timed Exam, Card Edit modal, Lightbox) to hydrate `media:<id>` smoothly with zero broken icons or `blob:` leaks.
5. Preserve 100% Backup & Snapshot compatibility:
   - `db.exportAll()` resolves `media:<id>` blobs back to portable `data:` URLs without mutating stored cards.
   - `db.importAll()` imports both legacy base64 JSON backups (migrating inline images to `media` Blobs) and new backups atomically.
   - `db.createSnapshot()` / `db.restoreSnapshot()` preserve card images accurately without losing blobs.

### Stage 2 — Split `tests/test-runner.js` into Modular `node --test` Suites
Target files: `tests/helpers/test-env.js`, `tests/parser.test.js`, `tests/db.test.js`, `tests/security-csp.test.js`, `tests/ui-modules.test.js`, `tests/css-pwa-build.test.js`, `tests/test-runner.js`, `package.json`.
- Keep `tests/test-runner.js` <= 80 lines executing the modular `node --test` suite and exiting non-zero on failure.
- Ensure `npm test` runs `node --test tests/*.test.js` cleanly on Windows PowerShell 5.1.
- Preserve 100% of existing assertions (`>= 1,938` + new Wave C3 tests).

### Stage 3 — Build/SW Sync, `ARCHITECTURE_GRAPH.md` Update, `/ponytail-review` & Verification
- Bump `CACHE_VERSION_PREFIX` in `sw.js` to `mindsparks-v4.18.0` and verify `scripts/build.js` (`STATIC_ASSETS`, `node --check`, `<= 67` `!important`).
- Update `ARCHITECTURE_GRAPH.md` once for Wave C1–C3.
- Run `/ponytail-review` on `main..HEAD` and fix any P0/P1 findings.
- Run `node --test tests/*.test.js`, `node tests/test-runner.js`, `node scripts/build.js`, `node scripts/smoke-test-prod.js`, and fast (< 25s) Headless Chrome CDP check on `dist/`.
