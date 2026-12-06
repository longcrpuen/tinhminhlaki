# Tiến Độ Wave C3 (`docs/progress/progress_promC3.md`)

> **Nhánh**: `refactor/wave-c3-media-blob-tests` (tách từ `main` tại `d99593f`)  
> **Trạng thái**: Hoàn thành Stage 1–3 — Sẵn sàng kiểm tra thủ công trước khi merge vào `main`

---

## Checklist Theo Giai Đoạn

### Stage 0 — Khởi tạo & Baseline
- [x] Đổi nhánh làm việc sang `refactor/wave-c3-media-blob-tests` từ `main` (`d99593f`)
- [x] Lưu spec tại `docs/promt/promC3.md`
- [x] Khởi tạo `docs/progress/progress_promC3.md` với baseline metrics từ Wave C2

### Stage 1 — IndexedDB `media` Blob Store, Migration & Managed `ObjectURL` Lifecycle
- [x] Cập nhật `MindSparksSecurity` allowlist cho `media:<id>` (`^media:[a-zA-Z0-9_-]{1,128}$`) đồng bộ trên `js/db.js`, `js/parser.js`, `js/modules/rich-text.js`
- [x] Nâng cấp `DB_VERSION = 3` thêm store `media` (`keyPath: 'id'`), CRUD (`putMediaBlob`, `getMediaBlob`, `getMediaRecord`, `deleteMediaBlobs`), migration chống crash `migrateInlineCardImagesToMedia()`, `gcOrphanedMedia()` gắn vào `deleteCard`, `deleteDeck`, `updateCardContent`, `importAll('replace')`, `restoreSnapshot`, và `exportAll()` portable (`js/db.js`)
- [x] Triển khai LRU `ObjectURL` cache (`_mediaUrlCacheMax = 120`), deduplicated `hydrateMediaImages()`, direct-to-Blob upload/paste/drop (`persistCardImageFile()`), cleanup staged upload khi hủy edit (`cleanupStagedEditMedia()`), và async Lightbox race-guard (`_lightboxReqSeq`) (`js/modules/media.js`)
- [x] Kết nối hydration & revocation vào `js/app.js`, `js/modules/events.js`, `js/modules/bank.js`, `js/modules/study.js`, `js/modules/exam.js`, `js/modules/modals.js`, `js/modules/import.js`

### Stage 2 — Tách `tests/test-runner.js` thành Modular `node --test` Suites
- [x] Tạo `tests/helpers/test-env.js` (`readProjectFile`, `readAppBundleSource`, `loadLegacyGlobals`, `createAssertTracker`, `createTransactionalIdb`)
- [x] Tách toàn bộ `64` suite gốc (`1,938` assertions) sang `5` tệp `tests/*.test.js` (`parser`, `db`, `security-csp`, `ui-modules`, `css-pwa-build`) + bổ sung `3` bộ test Wave C3 (`79` assertions mới)
- [x] Thu gọn `tests/test-runner.js` (`38` dòng <= `80` dòng) & cập nhật `package.json` (`"test": "node --test tests/*.test.js"`)

### Stage 3 — Build/SW Sync, `ARCHITECTURE_GRAPH.md`, `/ponytail-review` & Kiểm Chứng
- [x] Bump `sw.js` `CACHE_VERSION_PREFIX` -> `mindsparks-v4.18.0` & xác minh `node scripts/build.js` (`122` files, `4.72 MB`, `65/65` `STATIC_ASSETS`, `27/27` JS pass `node --check`)
- [x] Cập nhật `ARCHITECTURE_GRAPH.md` một lần đồng bộ hoàn chỉnh kiến trúc Wave C1–C3
- [x] Chạy `/ponytail-review` trên `main..HEAD` và sửa triệt để 3 findings: hoãn mutate đối tượng `card` trong `saveCard`/`saveCardsBatch` tới sau khi transaction commit thành công (`js/db.js`), tái sử dụng `_transformCardImageSlots` & `_collectCardMediaIds` trong `exportAll` bỏ lặp code (`js/db.js`), và chạy `db.gcOrphanedMedia()` nếu người dùng xóa ảnh mới upload trước khi bấm Lưu (`js/modules/modals.js`)
- [x] Chạy đầy đủ `node --test tests/*.test.js`, `node tests/test-runner.js`, `node scripts/build.js`, `node scripts/smoke-test-prod.js`, và Headless Chrome CDP check trên `dist/` với `_headers` CSP

---

## So Sánh Metrics (Trước vs. Sau Wave C3)

| Chỉ số | Baseline Wave C2 (`d99593f`) | Sau Wave C3 | Thay đổi |
| :--- | :--- | :--- | :--- |
| **`tests/test-runner.js`** | `8,844` dòng (monolith) | **`38` dòng** (wrapper gọi `node --test`) | **`-8,806` dòng (`-99.57%`)** |
| **Modular `node --test` Suites** | `1` file (`64` suites, `1,938` assertions) | **`5` `tests/*.test.js` + `helpers/test-env.js`** (`67` suites, **`2,017` assertions**) | **`+3` Wave C3 suites (`+79` assertions)** |
| **IndexedDB `DB_VERSION`** | `2` (`subjects`, `decks`, `cards`, `logs`, `meta`) | **`3`** (+ `media` Blob store, migration & GC) | Chuyển ảnh thẻ sang `Blob` |
| **Service Worker Prefix** | `mindsparks-v4.17.0` (`65` `STATIC_ASSETS`) | **`mindsparks-v4.18.0`** (`65` `STATIC_ASSETS`) | Stamped `mindsparks-v4.18.0-5e88528e-202612061813` |
| **Tổng `!important` CSS** | `67` (`64` style + `3` theme) | **`67`** (`64` style + `3` theme) | Giữ nguyên ngưỡng `<= 67` |
| **`dist/` Bundle** | `122` files / `4.69 MB` | **`122` files / `4.72 MB`** (JS `925.8 -> 674.4 KB`, CSS `622.2 -> 490.8 KB`) | `27/27` JS pass `node --check` |

---

## Danh Sách Tệp Thay Đổi & Thêm Mới

- **Runtime & Storage**: `js/db.js`, `js/modules/media.js`, `js/modules/bank.js`, `js/modules/study.js`, `js/modules/exam.js`, `js/modules/import.js`, `js/modules/modals.js`, `js/modules/events.js`, `js/modules/rich-text.js`, `js/parser.js`, `js/app.js`, `sw.js`
- **Tests & Scripts**: `package.json`, `tests/test-runner.js` (`38` dòng), `tests/helpers/test-env.js`, `tests/parser.test.js`, `tests/db.test.js`, `tests/security-csp.test.js`, `tests/ui-modules.test.js`, `tests/css-pwa-build.test.js`
- **Docs**: `ARCHITECTURE_GRAPH.md`, `docs/promt/promC3.md`, `docs/progress/progress_promC3.md`

---

## Kết Quả Kiểm Chứng (Sau Lần Chỉnh Sửa Cuối Cùng)

1. **`node --test tests/*.test.js` & `npm test`**: **`67/67` tests PASS, `0` failures** (`2,017` assertions: `css-pwa-build` `383` + `db` `136` + `parser` `324` + `security-csp` `97` + `ui-modules` `1,077`).
2. **`node tests/test-runner.js`** (`38` dòng): **`67/67` tests PASS, `0` failures**, `TOTAL MODULAR ASSERTIONS: 2017 across 5 suites`.
3. **`node scripts/build.js`**: Thành công (`122` files, `4.72 MB`, `65/65` `STATIC_ASSETS` xác minh trong `dist/`, CSS `622.2 KB -> 490.8 KB` (`-21.1%`), JS `925.8 KB -> 674.4 KB` (`-27.2%`), `27/27` JS pass `node --check`, tổng `!important` = `67`).
4. **`node scripts/smoke-test-prod.js`** (trên `dist/`): **`18/18` passed, `0` failed**, `0` console errors.
5. **Headless Chrome CDP Verification (`1,861 ms` < `25s`)** trên `dist/` kèm exact `_headers` CSP:
   - Seed card base64 PNG/WebP vào IndexedDB -> reload app -> migration tự động chuyển toàn bộ ảnh sang `media` Blob store (`qBlobOk: true`, `optBlobOk: true`, `mediaCount: 2`, `hasInlineData: false`, `qRef: media:med_...`, `optRef: media:med_...`, `dbVersion: 3`).
   - Kiểm tra hiển thị `blob:` URL với `naturalWidth > 0` tại **Question Bank** (`32x24`), **Study Quiz** câu hỏi (`32x24`) & đáp án (`20x20`), và **Lightbox** (`32x24`), `0` `console.error`, `0` `pageerror`, `0` CSP violations.
   - `db.exportAll()` trả về `data:image/` portable -> `db.importAll(exported, 'replace')` tái tạo `media:<id>` & `2` Blobs -> `db.deleteDeck('deck_legacy_c3')` thu gom rác về `mediaCountAfterDelete === 0`.
