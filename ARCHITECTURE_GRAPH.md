# TinhMinhLaKey — Bản Đồ Kiến Trúc Toàn Bộ Ứng Dụng (Architecture Graph)

> **Tài liệu tham chiếu chuẩn hóa kiến trúc ứng dụng TinhMinhLaKey (Đồng bộ Wave C1–C3: ES Modules, 9-Layer `@layer` CSS + Self-Hosted WOFF2 Fonts, IndexedDB v3 `media` Blob Store + Managed `ObjectURL` Lifecycle, Modular `node --test` Suites)**  
> Dùng làm bản đồ điều phối gốc cho toàn bộ các phiên bản nâng cấp, sửa đổi tính năng, tái cấu trúc UI/UX và bảo trì hệ thống.
>
> * **Cấu trúc tệp hoạt động cốt lõi:** `index.html`, 3 tệp CSS (`css/theme.css`, `css/fonts.css`, `css/style.css` + 8 font `.woff2` tự host trong `fonts/`), 16 tệp JS lõi/module (`js/app.js` + 15 ES modules trong `js/modules/*.js`), 11 script/cấu hình nền (`js/boot.js`, `js/db.js`, `js/parser.js`, `js/srs.js`, `js/ascii-bg.js`, `js/lofi-music.js`, `js/audio.js`, `js/audio-config.js`, `js/confetti.js`, `js/perf-config.js`, `js/worker.js`), `sw.js` (`mindsparks-v4.18.0`), `server.js`, `quotes.js`, `manifest.json`, `_headers`, `wrangler.jsonc`, `package.json`, 2 kịch bản build/smoke (`scripts/build.js`, `scripts/smoke-test-prod.js`), và bộ kiểm thử mô-đun `node --test` (`tests/helpers/test-env.js`, 6 tệp `tests/*.test.js`, trình chạy tương thích `tests/test-runner.js` — 38 dòng).
> * **Phụ thuộc npm:** Duy nhất `katex` (`^0.18.7`) trong `package.json` (zero UI/test framework dependency), đóng gói offline hoàn toàn tại `./lib/katex/`.
> * **Kiểm thử tự động:** `node --test tests/*.test.js` & `node tests/test-runner.js` — **67/67 suites PASS** (`2,017` assertions: `1,938` baseline + `79` Wave C3 assertions, 0 failures).

---

## PHẦN 1: SƠ ĐỒ KIẾN TRÚC TỔNG THỂ (Wave C1–C3)

```mermaid
graph TD
    Root["App Shell<br/>(index.html | js/boot.js | js/app.js + 13 ES modules)"]

    Root --> B1["Branch 1: Global Shell, Strict CSP & 9-Layer CSS<br/>(@layer reset..utilities, 67 !important, 8 self-hosted .woff2, Perf-Tier UI)"]
    Root --> B2["Branch 2: #view-dashboard<br/>(Single-Pass O(N) Dashboard Aggregation, Mini Heatmap 7 Days, Hero Quote, Lofi Bar)"]
    Root --> B3["Branch 3: #view-decks<br/>(Subject Groups, Deck Delete Liquid Glass Modal, db.revision Cache Invalidation)"]
    Root --> B4["Branch 4: #view-bank<br/>(4-card Progressive rAF First Paint, _bankLastRenderSig 0ms Re-entry, Hidden _searchBlob, Lazy Scroll)"]
    Root --> B5["Branch 5: #view-study<br/>(Quiz / Flashcard / Blind Mode, KaTeX LRU Cache, Hydrated media:<id> ObjectURLs)"]
    Root --> B6["Branch 6: #view-exam<br/>(Single & All-Questions LMS Mode, Sticky Palette, Hydrated media:<id> Images)"]
    Root --> B7["Branch 7: #view-import & #view-import-lms<br/>(AI JSON Self-Healing Parser, Moodle LMS Parser, Backup Export/Import Portable Roundtrip)"]
    Root --> B8["Branch 8: #view-stats & #view-settings<br/>(365-day Heatmap, Perf-Tier Controls, 4 Themes + Idle RAM Wallpaper Preload)"]
    Root --> B9["Branch 9: Storage & Media Lifecycle<br/>(js/db.js MindSparksQuizDB v3: media Blob Store + Crash-Safe Migration + Orphan GC + js/modules/media.js LRU ObjectURL Cache)"]
```

### Danh Mục 9 Nhánh Kiến Trúc & Module Thực Tế

| Nhánh | Phạm vi / View ID | Thành phần & Trách nhiệm chính | Tệp tham chiếu chính |
| :--- | :--- | :--- | :--- |
| **Branch 1** | **App Shell, Strict CSP & 9-Layer CSS** | `index.html` nạp theme sớm qua `js/boot.js`, CSP nghiêm ngặt (`script-src 'self'`, `font-src 'self' data:`, `img-src 'self' data: blob: https:`), 9 lớp `@layer reset, tokens, base, layout, components, views, themes, perf, utilities;` với chỉ `67` `!important`, `8` font `.woff2`, hệ thống chuyển động GPU `arrive.js` (`560ms` quint + `smoothstep`, stagger `MAX_SEQ = 14`, `< 16ms` instant tab switch) | `index.html`, `_headers`, `css/theme.css`, `css/fonts.css`, `css/style.css`, `js/boot.js`, `js/app.js`, `js/modules/events.js`, `js/modules/arrive.js` |
| **Branch 2** | `#view-dashboard` | Gom nhóm thống kê $O(N)$, heatmap 7 ngày, Quote ngẫu nhiên (`./quotes.js`), 7 chế độ học, trình phát nhạc Lofi WebAudio | `js/modules/dashboard.js`, `js/lofi-music.js`, `quotes.js` |
| **Branch 3** | `#view-decks` | Quản lý môn học/bộ thẻ, `.decks-grid` với `align-items: start` & `.deck-desc` 2 dòng, xóa bộ thẻ an toàn kích hoạt `db.gcOrphanedMedia()` | `js/modules/decks.js`, `js/modules/modals.js` |
| **Branch 4** | `#view-bank` | Cache chữ ký `_bankLastRenderSig` (re-entry `0ms`), vẽ tức thì `4` thẻ đầu + chèn theo lát thời gian `<= 4ms` (`1-2` thẻ/rAF), prefetch KaTeX off-thread (`RENDER_KATEX_BATCH`, `rootMargin: 1400px`) hủy batch cũ bằng `_bankRenderGen`, `content-visibility: auto; contain-intrinsic-size: auto 280px`, lọc 4 chiều & hydrate ảnh `media:<id>` | `js/modules/bank.js`, `js/modules/rich-text.js`, `js/worker.js`, `js/modules/worker-client.js` |
| **Branch 5** | `#view-study` | Quiz, Flashcard 3D, Blind Mode, SM-2 SRS (`js/srs.js`), KaTeX LRU cache (`_msFullLatexCache`), điều hướng câu trước/sau và hydrate ảnh câu hỏi/đáp án từ `media:<id>` | `js/modules/study.js`, `js/srs.js`, `js/modules/rich-text.js` |
| **Branch 6** | `#view-exam` | Thi thử từng câu hoặc toàn bộ đề (LMS scroll + palette bar), chấm điểm & hydrate ảnh `media:<id>` | `js/modules/exam.js` |
| **Branch 7** | `#view-import` & `#view-import-lms` | Parser JSON/Markdown AI & Moodle LMS (`js/parser.js`), Web Worker xử lý nền (`js/worker.js` + `js/modules/worker-client.js`), Export JSON portable (giải mã `media:<id>` -> `data:image/...`) & Import atomic (`merge` / `replace`) | `js/modules/import.js`, `js/parser.js`, `js/worker.js`, `js/modules/worker-client.js` |
| **Branch 8** | `#view-stats` & `#view-settings` | Thống kê heatmap 365 ngày, 4 theme (`violet-rose`, `monochrome`, `white-orange`, `ascii`), idle preloading hình nền (`requestIdleCallback` + `img.decode()`), điều khiển Perf-Tier & Energy Wave `_waveLUT` | `js/modules/stats.js`, `js/modules/settings.js`, `js/ascii-bg.js`, `js/perf-config.js` |
| **Branch 9** | **IndexedDB v3 `media` Blob Store & Managed `ObjectURL` Lifecycle** | Store `media` (`keyPath: 'id'`), migration tự động chống crash từ base64 sang `Blob` + `media:<id>`, `MindSparksSecurity` allowlist (`^media:[a-zA-Z0-9_-]{1,128}$`), LRU `ObjectURL` cache (`max = 120`) kèm `URL.revokeObjectURL()`, Lightbox race-guard (`_lightboxReqSeq`), GC mồ côi khi xóa thẻ/bộ thẻ/cập nhật/replace/hủy edit, và snapshot bảo toàn Blob | `js/db.js`, `js/modules/media.js`, `js/modules/modals.js`, `js/parser.js`, `js/modules/rich-text.js` |

---

## PHẦN 2: LUỒNG LƯU TRỮ & VÒNG ĐỜI MEDIA BLOB (Wave C3)

```mermaid
sequenceDiagram
    autonumber
    actor User as Người dùng
    participant UI as UI Modules (bank/study/exam/modals)
    participant Media as media.js (ObjectURL LRU Cache)
    participant DB as db.js (MindSparksQuizDB v3)

    Note over DB: Khởi động: Migration tự động & An toàn
    DB->>DB: init() mở v3 (tạo store 'media')
    DB->>DB: migrateInlineCardImagesToMedia() theo lô 20 thẻ trong tx ['media','cards']
    DB->>DB: Chuyển data:image/* -> Blob trong 'media', lưu 'media:<id>' lên card

    Note over User,DB: Tải ảnh mới / Dán ảnh vào câu hỏi hoặc đáp án
    User->>Media: Chọn / Dán / Thả ảnh
    Media->>Media: compressImageToWebPBlob() nén trực tiếp sang Blob
    Media->>DB: putMediaBlob(blob) -> trả về med_<id>
    Media->>Media: Cache ObjectURL (LRU <= 120), gán media:<id> vào form sửa thẻ

    Note over UI,DB: Hiển thị & Phóng to Lightbox (Zero Broken Icons)
    UI->>Media: renderCardImageHtml('media:<id>')
    alt Đã có trong _mediaUrlCache
        Media-->>UI: Trả về <img src="blob:..." data-media-ref="media:<id>">
    else Chưa có trong cache
        Media-->>UI: Trả về <img class="card-media-pending" data-media-ref="media:<id>">
        UI->>Media: hydrateMediaImages(container) (dedup in-flight reads)
        Media->>DB: getMediaBlob(id) -> URL.createObjectURL(blob) -> gán img.src
    end

    Note over DB,Media: Xóa, Export/Import & Thu gom rác (GC)
    User->>DB: deleteCard / deleteDeck / updateCardContent / importAll('replace')
    DB->>DB: gcOrphanedMedia() xóa Blob không còn card tham chiếu
    DB->>Media: onMediaRevoke -> revokeMediaUrls / revokeAllMediaUrls (URL.revokeObjectURL)
```

---

## PHẦN 3: THÔNG SỐ MÃ NGUỒN, ĐÓNG GÓI & KIỂM THỬ (Sau Wave C3)

### 1. Kích Thước Các Tệp Cốt Lõi

| Nhóm / Tệp | Dòng Code | Kích Thước | Vai Trò Cốt Lõi |
| :--- | ---: | ---: | :--- |
| `css/style.css` | 12,822 | 405.3 KB | 9-layer `@layer` layout/components/views/perf/utilities, 64 `!important` |
| `css/theme.css` | 4,609 | 212.6 KB | Token & biến thể 4 theme (`violet-rose`, `monochrome`, `white-orange`, `ascii`), 3 `!important` |
| `css/fonts.css` | 96 | 4.3 KB | Khai báo `@font-face` cho 8 tệp `.woff2` tự host trong `fonts/` |
| `index.html` | 2,567 | 194.6 KB | 8 view chính, 12 hộp thoại ARIA, script type="module" `js/app.js` |
| `js/db.js` | 3,309 | 118.7 KB | IndexedDB `MindSparksQuizDB` v3 (`subjects`, `decks`, `cards`, `logs`, `meta`, `media`), migration, orphan GC, atomic snapshots |
| `js/ascii-bg.js` | 3,274 | 123.2 KB | Engine nền ASCII 3D (`Uint32Array` + Glyph Atlas zero-GC) |
| `js/parser.js` | 2,180 | 100.3 KB | AI JSON & Moodle LMS parser + `MindSparksSecurity` allowlist (`media:<id>` supported) |
| `js/app.js` + 15 `js/modules/*.js` | 12,297+ | 497.8+ KB | Shell điều phối + 15 module ES (`study`, `modals`, `import`, `events`, `bank`, `media`, `rich-text`, `settings`, `exam`, `stats`, `dashboard`, `decks`, `worker-client`, `dedup`, `arrive`) |
| `js/lofi-music.js`, `js/audio.js`, `js/worker.js`, `js/srs.js`, `js/confetti.js`, `js/perf-config.js`, `js/audio-config.js`, `js/boot.js` | 1,809 | 56.4 KB | Audio/Lofi WebAudio, Web Worker nền, SM-2 SRS, Confetti, Perf Config, Early Boot |
| `sw.js`, `server.js`, `quotes.js`, `manifest.json`, `_headers`, `wrangler.jsonc`, `package.json` | 420 | 14.6 KB | Service Worker `mindsparks-v4.18.0` (67 `STATIC_ASSETS`), static dev server, PWA metadata & CSP headers |
| `scripts/build.js` & `scripts/smoke-test-prod.js` | 1,063 | 36.2 KB | Minifier CSS/JS thuần Node (`node --check`), SHA-256 SW stamp, kiểm tra `STATIC_ASSETS` & smoke test CDP trên `dist/` |
| `tests/*.test.js`, `tests/helpers/test-env.js`, `tests/test-runner.js` | 9,492 | 510.0 KB | 5 suite `node --test` (`parser`, `db`, `security-csp`, `ui-modules`, `css-pwa-build`), helper dùng chung, và runner tương thích 38 dòng |

### 2. Kiến Trúc Bộ Kiểm Thử Mô-Đun (`node --test`)

| Tệp Kiểm Thử | Phạm Vi | Số Suite (`test()`) |
| :--- | :--- | ---: |
| `tests/parser.test.js` | SRS SM-2, AI JSON/Markdown/Code-Fence, LaTeX Escape, Needs-Review, LMS Moodle parser | 16 |
| `tests/db.test.js` | 7 Study Modes, Migration v2, Multi-Image, DB Atomicity B2, Wave C3 `media` Blob CRUD / Migration / GC / Snapshot / Export-Import | 6 |
| `tests/security-csp.test.js` | Service Worker & Server Security (Wave A), XSS & Allowlist Lockdown (Wave B1), Shared Browser Globals, Wave C3 `media:<id>` & CSP | 4 |
| `tests/ui-modules.test.js` | Bank, Study/Blind/Flashcard, Modals, Rich-Text/KaTeX, ASCII 3D, Accessibility, Wave C1 Modules, Wave C3 ObjectURL LRU & Hydration | 25 |
| `tests/css-pwa-build.test.js` | PWA/KaTeX Offline, Responsive Layout, 4-Theme Glass, Wave B4/B5 Perf, Wave C2 `@layer` CSS & Build Minification | 16 |
| `tests/test-runner.js` | Compatibility wrapper (`38` dòng) gọi `node --test tests/*.test.js` và tổng hợp tổng số assertions | Entry |

---

## PHẦN 4: QUY TẮC AN TOÀN CỐT LÕI (Wave C1–C3 Invariants)

1. **Khởi tạo & Di trú không mất dữ liệu**: `App.init()` luôn gắn `setupEventListeners()` và `db.onMediaRevoke` trước `await db.init()`; `db.init()` nâng cấp lên v3 giữ nguyên toàn bộ store cũ và chạy `migrateInlineCardImagesToMedia()` theo lô nguyên tử.
2. **Allowlist ảnh tập trung (`MindSparksSecurity`)**: Chỉ cho phép `data:image/(webp|png|jpeg|jpg|gif);base64,...`, `media:<safeId>` (`^media:[a-zA-Z0-9_-]{1,128}$`), `blob:` (khi `allowBlob !== false`, cấm trong persistent storage/parser), và đường dẫn tương đối an toàn `./...`; chặn tuyệt đối `http(s)://`, `javascript:`, `data:image/svg+xml`, path traversal `..`.
3. **Vòng đời `ObjectURL` khép kín**: Không bao giờ gán `src="media:..."` trực tiếp lên thẻ `<img>`; luôn dùng `data-media-ref` + `hydrateMediaImages()` với LRU cache giới hạn `120` URL và thu hồi ngay qua `URL.revokeObjectURL()` khi eviction, xóa thẻ/bộ thẻ hoặc `importAll('replace')`.
4. **Tính tương thích Backup & Snapshot**: `db.exportAll()` luôn giải mã `media:<id>` về `data:` URL portable trên bản sao mà không sửa thẻ đang lưu; `db.importAll()` tự động chuyển base64 về `media` Blobs nguyên tử; `createSnapshot()`/`restoreSnapshot()` sao lưu và khôi phục kèm `Blob` trong `media`.
5. **Kỷ luật CSS `@layer` & GPU**: Giữ tổng `!important` `<= 67` (chỉ cho KaTeX unlayered overrides, `prefers-reduced-motion` và `.hidden`/`[hidden]`), blur `<= 16px`, zero blur trên scrollable cards, và `STATIC_ASSETS` khớp 100% trong `dist/`.
