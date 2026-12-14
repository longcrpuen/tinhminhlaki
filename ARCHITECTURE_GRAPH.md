# TinhMinhLaKey — Bản Đồ Kiến Trúc Toàn Bộ Ứng Dụng (Architecture Graph)

> **Tài liệu tham chiếu chuẩn hóa kiến trúc ứng dụng TinhMinhLaKey (Đồng bộ Wave G1–G4b: `esbuild` Production Bundle, Modular `js/db/` + `js/modules/study/`, Single-Source SM-2 & FSRS-5 SRS, Strict CSP `style-src 'self'`, 13 Lazy-Mounted `<template>` Modals, 5 Card Types, CSV/TSV & Anki Import, Offline Web Speech TTS)**  
> Dùng làm bản đồ điều phối gốc cho toàn bộ các phiên bản nâng cấp, sửa đổi tính năng, tái cấu trúc UI/UX và bảo trì hệ thống.
>
> * **Cấu trúc tệp hoạt động cốt lõi:** `index.html` (`3,415` dòng, 8 view chính, 13 `<template>` modal + 2 modal trực tiếp `#modal-confirm-dialog` & `#modal-lightbox`), 3 tệp CSS (`css/theme.css`, `css/fonts.css`, `css/style.css` + 10 font `.woff2` tự host trong `fonts/`), lớp DB mô-đun (`js/db.js` + 5 mixin `js/db/db-*.js`), tầng UI ES Modules (`js/app.js` + 16 module trong `js/modules/*.js` + 6 submodule trong `js/modules/study/*.js`), 11 script lõi/nền (`js/boot.js`, `js/perf-config.js`, `js/srs.js`, `js/parser.js`, `js/csv-parser.js`, `js/worker.js`, `js/ascii-bg.js`, `js/lofi-music.js`, `js/audio.js`, `js/audio-config.js`, `js/confetti.js`), `sw.js` (`tinhminhlakey-v4.28.1`, `63` source `STATIC_ASSETS` -> `46` production `STATIC_ASSETS`), `server.js`, `quotes.js`, `manifest.json`, `_headers`, `wrangler.jsonc`, `package.json`, và 2 kịch bản build/smoke (`scripts/build.js`, `scripts/smoke-test-prod.js`).
> * **Đóng gói & Phụ thuộc:** `devDependencies` duy nhất là `esbuild` (`^0.28.2`) để tạo `dist/js/app.bundle.js` (ESM bundle gộp `js/app.js` + `js/modules/**` + `js/csv-parser.js` + `quotes.js`), gộp 6 tệp DB thành `dist/js/db.js`, và minify AST cho CSS/JS. Zero runtime framework/CDN dependency; KaTeX được tự host offline 100% tại `./lib/katex/`.
> * **Kiểm thử tự động:** `npm test` (`node --test --test-concurrency=1 tests/*.test.js`) — **21 tệp kiểm thử (`176/176` tests PASS, 0 failures)** + `npm run build` + `node scripts/smoke-test-prod.js`.

---

## PHẦN 1: SƠ ĐỒ KIẾN TRÚC TỔNG THỂ (Wave G1–G4b)

```mermaid
graph TD
    Root["App Shell & esbuild Production Pipeline<br/>(index.html | js/boot.js | dist/js/app.bundle.js & dist/js/db.js)"]

    Root --> B1["Branch 1: Global Shell, Strict CSP & 9-Layer CSS<br/>(style-src 'self', 0 inline style=, 9 @layer, 33 !important, 10 .woff2, 13 lazy modals)"]
    Root --> B2["Branch 2: #view-dashboard<br/>(Single-Pass O(N) Stats + O(1) lifetime_log_stats, 7-Day Heatmap, Quotes, Lofi Audio)"]
    Root --> B3["Branch 3: #view-decks<br/>(Subject Groups, Lazy Modals, Orphan Media GC, db.revision Cache Invalidation)"]
    Root --> B4["Branch 4: #view-bank<br/>(Progressive rAF Paint, 0ms Re-entry, Leech/Suspended/5-Type Filters, Off-thread KaTeX)"]
    Root --> B5["Branch 5: #view-study (Modular js/modules/study/)<br/>(6 Submodules + Barrel: 5 Card Types, SM-2 / FSRS-5, 5-Step Undo, Offline TTS)"]
    Root --> B6["Branch 6: #view-exam<br/>(Single & LMS All-Questions Mode, 5 Card Types, Score Trend SVG, Media Hydration)"]
    Root --> B7["Branch 7: #view-import & #view-import-lms<br/>(AI JSON/MD, Moodle LMS, RFC-4180 CSV/TSV & Anki js/csv-parser.js, 3-Way Dedup)"]
    Root --> B8["Branch 8: #view-stats & #view-settings<br/>(14-Day Forecast, True Retention, 365-Day Heatmap, 4 Themes, TTS VI-First Dropdown)"]
    Root --> B9["Branch 9: Modular Storage & Background Worker<br/>(js/db.js + 5 js/db/db-*.js Mixins v3, lifetime_log_stats, Media Blob GC, js/worker.js + js/srs.js)"]
```

### Danh Mục 9 Nhánh Kiến Trúc & Module Thực Tế

| Nhánh | Phạm vi / View ID | Thành phần & Trách nhiệm chính | Tệp tham chiếu chính |
| :--- | :--- | :--- | :--- |
| **Branch 1** | **App Shell, Strict CSP & 9-Layer CSS** | `index.html` nạp theme sớm qua `js/boot.js`; Strict CSP trong `_headers` (`script-src 'self'; style-src 'self'; font-src 'self' data:; img-src 'self' data: blob: https:; object-src 'none'; frame-ancestors 'none'`) với **0 inline `style=`**; 9 lớp `@layer reset, tokens, base, layout, components, views, themes, perf, utilities;` (`33` `!important` / ngân sách `<= 67`), `10` font `.woff2`, 13 `<template>` modal lazy-mount (`ensureModalMounted`) + 2 modal trực tiếp, và hệ thống motion `arrive.js`. | `index.html`, `_headers`, `css/theme.css`, `css/fonts.css`, `css/style.css`, `js/boot.js`, `js/app.js`, `js/modules/events.js`, `js/modules/modals.js`, `js/modules/arrive.js` |
| **Branch 2** | `#view-dashboard` | Thống kê $O(N)$ kết hợp bộ đếm $O(1)$ `lifetime_log_stats`, heatmap 7 ngày, Quote (`quotes.js`), 7 chế độ học, nhạc nền Lofi WebAudio + custom track. | `js/modules/dashboard.js`, `js/lofi-music.js`, `quotes.js` |
| **Branch 3** | `#view-decks` | Quản lý môn học/bộ thẻ, phân nhóm môn, bulk reassign, gợi ý gộp môn trùng tên, xóa bộ thẻ an toàn kích hoạt `db.gcOrphanedMedia()`. | `js/modules/decks.js`, `js/modules/modals.js` |
| **Branch 4** | `#view-bank` | Cache chữ ký `_bankLastRenderSig` (re-entry `0ms`), vẽ dần rAF, lọc đa chiều (Môn, Bộ thẻ, Chủ đề, Độ khó, Nguồn, Leech/Suspended, Needs-Review), 1-click suspend, prefetch KaTeX off-thread (`RENDER_KATEX_BATCH`) kèm CSP CSSOM hydration, hydrate ảnh `media:<id>`. | `js/modules/bank.js`, `js/modules/rich-text.js`, `js/worker.js`, `js/modules/worker-client.js` |
| **Branch 5** | `#view-study` | Tách thành barrel `js/modules/study.js` + 6 submodule: `study-session.js` (lifecycle 7 mode), `study-quiz.js` (chấm điểm 5 loại thẻ: `multiple_choice`, `multi_select`, `numeric`, `short_text`, `cloze`), `study-flashcard.js` (3D flip + SRS rating), `study-undo.js` (ngăn xếp Undo 5 bước LIFO + bury/suspend), `study-topic-picker.js` (Mode 5), `study-modals.js` (Mode 1/6/7 setup). Tích hợp TTS offline (`js/modules/tts.js`, phím `S`). | `js/modules/study.js`, `js/modules/study/study-*.js`, `js/srs.js`, `js/modules/tts.js`, `js/modules/rich-text.js` |
| **Branch 6** | `#view-exam` | Thi thử từng câu hoặc toàn bộ đề (LMS scroll + sticky palette), hỗ trợ đủ 5 loại thẻ, tách biệt hoàn toàn `card.srs` (chỉ cập nhật `card.stats` & `logReview`), biểu đồ SVG Exam Score Trend, hydrate ảnh `media:<id>`. | `js/modules/exam.js`, `js/modules/stats.js` |
| **Branch 7** | `#view-import` & `#view-import-lms` | Nhập AI JSON/Markdown (`js/parser.js`), Moodle LMS (`LMSParser`), và **CSV/TSV & Anki** (`js/csv-parser.js` — RFC-4180, UTF-8 BOM, chỉ thị `#separator`/`#html`/`#columns`/`#tags column`, tự nhận diện & ánh xạ cột, giữ nguyên ID cột thưa của MCQ). Bộ quét trùng lặp 3 nhánh (`exact`, `diff_answers`, `diff_options`) trong `js/modules/dedup.js`. | `js/modules/import.js`, `js/parser.js`, `js/csv-parser.js`, `js/modules/dedup.js`, `js/worker.js`, `js/modules/worker-client.js` |
| **Branch 8** | `#view-stats` & `#view-settings` | Heatmap 365 ngày theo `% dailyGoal`, dự báo 14 ngày (04:00 rollover), True Retention, Exam Score Trend; chọn thuật toán SRS (`SM-2` / `FSRS-5`), giới hạn thẻ mới/ngày, **TTS Offline Settings** (auto-read, tốc độ 0.8x–1.5x, `.cyber-dropdown` giọng đọc ưu tiên VI-first lọc chỉ VI/EN), 4 theme (`violet-rose`, `monochrome`, `white-orange`, `ascii`), Perf-Tier & Backup JSON chọn lọc. | `js/modules/stats.js`, `js/modules/settings.js`, `js/modules/tts.js`, `js/ascii-bg.js`, `js/perf-config.js` |
| **Branch 9** | **Modular IndexedDB v3, Single-Source SRS & Media Lifecycle** | `js/db.js` ghép 5 mixin `js/db/db-{migration,media,entities,queries,backup}.js` (`DB_VERSION = 3`: `subjects`, `decks`, `cards`, `logs`, `meta`, `media`), cache $O(1)$ `lifetime_log_stats`, tự phục hồi backup an toàn cho cả MCQ cột thưa (`rawOptions[].id`), `ObjectURL` LRU cache (`max = 120`) + orphan GC. `js/srs.js` (SM-2 cải tiến chống Ease Hell + FSRS-5 tùy chọn) là nguồn chân lý duy nhất cho cả main thread và `js/worker.js` (`importScripts('./srs.js')`). | `js/db.js`, `js/db/db-*.js`, `js/srs.js`, `js/worker.js`, `js/modules/media.js` |

---

## PHẦN 2: LUỒNG DỮ LIỆU, ĐÓNG GÓI `esbuild` & VÒNG ĐỜI MEDIA/SRS

```mermaid
sequenceDiagram
    autonumber
    actor User as Người dùng
    participant UI as UI Bundle (dist/js/app.bundle.js)
    participant TTS as tts.js (Web Speech Offline)
    participant Worker as js/worker.js (+ js/srs.js)
    participant DB as dist/js/db.js (5 Mixins, IDB v3)

    Note over UI,DB: Khởi động & Nạp ứng dụng (Strict CSP: style-src 'self')
    UI->>DB: init() mở v3 (subjects, decks, cards, logs, meta, media)
    DB->>DB: db-migration: migrateInlineCardImagesToMedia() + legacy DB migration
    DB->>DB: db-queries: đọc/khởi tạo O(1) meta['lifetime_log_stats']

    Note over User,Worker: Học tập 5 loại thẻ (MCQ, Multi-Select, Numeric, Short Text, Cloze)
    User->>UI: Trả lời thẻ / Lật Flashcard / Bấm phím S
    UI->>TTS: sanitizeTextForSpeech() -> chunk <= 280 -> speak (VI/EN)
    UI->>Worker: Tính lịch SRS (SM-2 hoặc FSRS-5 từ single-source js/srs.js)
    Worker-->>UI: SrsResult (interval, ease/stability, dueDate, leech)
    UI->>DB: Lưu card.srs + logReview() (cập nhật O(1) lifetime_log_stats)

    Note over User,DB: Nhập liệu (AI JSON / Moodle LMS / CSV-Anki) & Media GC
    User->>UI: Tải file .csv/.tsv/.txt hoặc dán JSON/LMS
    UI->>DB: importDeckWithCards / importAll (atomic + base64 -> media Blob)
    UI->>DB: deleteCard / deleteDeck / replace -> gcOrphanedMedia() + revokeObjectURL
```

---

## PHẦN 3: THÔNG SỐ MÃ NGUỒN, ĐÓNG GÓI & KIỂM THỬ (Sau Wave G4b)

### 1. Kích Thước & Cấu Trúc Tệp Cốt Lõi

| Nhóm / Tệp | Số Tệp | Dòng Code | Kích Thước | Vai Trò Cốt Lõi |
| :--- | ---: | ---: | ---: | :--- |
| `index.html` | 1 | 3,415 | 265.0 KB | 8 view chính, 13 `<template>` modal lazy-mount + 2 modal trực tiếp, zero inline `style=` |
| `css/style.css` | 1 | 3,637 | 434.0 KB | 9-layer `@layer` layout/components/views/perf/utilities (`30` `!important`) |
| `css/theme.css` | 1 | 2,215 | 116.6 KB | Token & biến thể 4 theme (`violet-rose`, `monochrome`, `white-orange`, `ascii`, `3` `!important`) |
| `css/fonts.css` + `fonts/*.woff2` | 11 | 114 | 328.9 KB | `@font-face` + 10 font `.woff2` tự host (Plus Jakarta Sans, Montserrat, Newsreader, Playfair Italic, JetBrains Mono — Latin & Vietnamese) |
| `js/db.js` + `js/db/db-*.js` | 6 | 4,202 | 163.1 KB | `TinhMinhLaKeyDB` v3 tách 5 mixin (`db-migration`, `db-media`, `db-entities`, `db-queries`, `db-backup`); đóng gói thành `dist/js/db.js` (`81.9 KB`) |
| `js/modules/study.js` + `js/modules/study/*.js` | 7 | 4,827 | 200.0 KB | Barrel + 6 submodule học tập (`study-undo`, `study-session`, `study-quiz`, `study-flashcard`, `study-topic-picker`, `study-modals`) |
| `js/modules/*.js` (ngoài `study/`) | 15 | 19,049 | 797.4 KB | `arrive`, `bank`, `dashboard`, `decks`, `dedup`, `events`, `exam`, `import`, `media`, `modals`, `rich-text`, `settings`, `stats`, `tts`, `worker-client` |
| `js/*.js` (gốc ngoài `db.js`) | 12 | 10,454 | 401.7 KB | `app.js`, `ascii-bg.js`, `audio-config.js`, `audio.js`, `boot.js`, `confetti.js`, `csv-parser.js`, `lofi-music.js`, `parser.js`, `perf-config.js`, `srs.js`, `worker.js` |
| `scripts/build.js` & `scripts/smoke-test-prod.js` | 2 | 980 | 37.6 KB | Đóng gói `esbuild` (`dist/js/app.bundle.js` ~`647 KB`, `dist/js/db.js` ~`82 KB`), minify CSS/JS, đóng dấu SHA-256 `dist/sw.js` (`46` precache), smoke test CDP `dist/` |
| `sw.js`, `_headers`, `server.js`, `quotes.js`, `manifest.json`, `wrangler.jsonc`, `package.json` | 7 | — | — | Service Worker `tinhminhlakey-v4.28.1` (`63` source `STATIC_ASSETS`), Strict CSP headers, dev server, PWA metadata |
| `tests/*.test.js` + `tests/helpers/` + `tests/test-runner.js` | 23 | 22,690 | 1,162.1 KB | 21 tệp kiểm thử mô-đun `node --test --test-concurrency=1` (`176/176` tests PASS) |

### 2. Kiến Trúc Bộ Kiểm Thử Mô-Đun (`npm test`)

| Nhóm Kiểm Thử | Các Tệp | Phạm Vi Bảo Vệ |
| :--- | :--- | :--- |
| **Core, Parser & DB** | `parser.test.js`, `db.test.js`, `brand-migration.test.js` | AI/LMS parser, 7 chế độ học, IndexedDB v3 `media` Blob / migration / GC / snapshot, di trú thương hiệu an toàn |
| **Security, CSP & Build** | `security-csp.test.js`, `css-pwa-build.test.js`, `ui-modules.test.js` | SW & server security, XSS allowlist, Strict CSP, 4-theme Liquid Glass, `@layer` CSS, ObjectURL LRU & UI modules |
| **Waves D–F (UI, Perf, UX)** | `wave-d2.test.js`, `wave-d3.test.js`, `wave-e1.test.js`, `wave-e2.test.js`, `wave-e3.test.js`, `wave-f1.test.js`, `wave-f2.test.js` | Layout, responsive, motion, accessibility, selective backup, theme & performance regressions |
| **Milestone G (G1–G4b)** | `wave-g1a.test.js`, `wave-g1b.test.js`, `wave-g1c.test.js`, `wave-g2a.test.js`, `wave-g2b.test.js`, `wave-g3.test.js`, `wave-g4a.test.js`, `wave-g4b.test.js` | `esbuild` bundle, 5 DB mixins + `lifetime_log_stats`, 6 study submodules, SM-2 Ease Hell + FSRS-5 + Undo/Leech/Forecast/Retention, Strict CSP (`style-src 'self'`) + 13 lazy `<template>` modals + 3-way Dedup, 5 card types, CSV/TSV & Anki parser, Offline TTS + VI-first `.cyber-dropdown` + sparse MCQ self-heal |

---

## PHẦN 4: QUY TẮC AN TOÀN CỐT LÕI (Milestone G Invariants)

1. **Strict CSP & Zero Inline Style**: `_headers` khóa `style-src 'self'` và `script-src 'self'`; `index.html` và toàn bộ `js/**/*.js` giữ `0` thuộc tính HTML `style=`. KaTeX áp dụng CSSOM hydration an toàn và bảng Markdown dùng lớp căn lề CSS.
2. **Đóng gói `esbuild` & Service Worker đồng nhất**: `npm run build` tạo `dist/js/app.bundle.js`, gộp 6 tệp DB vào `dist/js/db.js`, tự động viết lại `dist/sw.js` từ `63` `STATIC_ASSETS` nguồn sang `46` `STATIC_ASSETS` production kèm mã băm SHA-256 trên tiền tố `tinhminhlakey-v4.28.1` và kiểm chứng 100% tệp tồn tại trong `dist/`.
3. **Single-Source SRS & Cách ly Exam/Cram**: `js/srs.js` chứa cả SM-2 (chống Ease Hell, lapse retention, leech threshold) và FSRS-5 tùy chọn, được `js/worker.js` nạp trực tiếp qua `importScripts('./srs.js')`. Chế độ Exam và Cram chỉ cập nhật `card.stats` và `db.logReview()` (cập nhật $O(1)$ `lifetime_log_stats`) mà không chạm `card.srs`.
4. **An toàn dữ liệu 5 loại thẻ & Media Blob**: `TinhMinhSecurity` kiểm duyệt allowlist ảnh (`data:image/...`, `media:<safeId>`, `blob:` tạm thời, `./...`), LRU `ObjectURL` cache (`<= 120`) + `gcOrphanedMedia()`, và `db-backup.js` bảo toàn `rawOptions[].id` cho thẻ MCQ cột thưa khi tự phục hồi.
5. **Kỷ luật CSS `@layer`, 4 Theme & Offline-First**: Giữ nguyên thứ tự 9 `@layer`, `<= 67` `!important` (hiện tại `33`), `0` magic `z-index >= 999`, `0` bộ chọn `) :`, không gọi API/CDN bên ngoài (bao gồm TTS dùng hoàn toàn Web Speech API offline trên thiết bị).
