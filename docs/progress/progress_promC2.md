# Tiến Độ Wave C2 (`docs/progress/progress_promC2.md`)

> **Nhánh**: `refactor/wave-c2-css-layer-assets` (tách từ `main`)  
> **Trạng thái**: Hoàn thành Stage 1–3 — Sẵn sàng kiểm tra thủ công trước khi merge vào `main`

---

## Checklist Theo Giai Đoạn

### Stage 0 — Khởi tạo & Baseline Audit
- [x] Tạo nhánh `refactor/wave-c2-css-layer-assets` từ `main`
- [x] Lưu spec tại `docs/promt/promC2.md` và khởi tạo `docs/progress/progress_promC2.md`
- [x] Ghi nhận baseline metrics trước khi refactor

### Stage 1 — CSS Audit & `@layer` Architecture Rebuild (`css/theme.css`, `css/style.css`)
- [x] Chụp snapshot `getComputedStyle()` trên Headless Chrome trước refactor (`before-styles.json`)
- [x] Khai báo `@layer reset, tokens, base, layout, components, views, themes, perf, utilities;`
- [x] Tái cấu trúc toàn bộ `css/theme.css` và `css/style.css` vào các `@layer` tương ứng
- [x] Loại bỏ >= 95% `!important` (`5,198 -> 67`, giảm `98.71%`) và ghi chú toàn bộ `!important` còn giữ lại bên dưới
- [x] Xóa `152` dead classes & `6` dead IDs (`365` phantom selector parts) trong khi giữ nguyên 100% active/dynamic classes, `:hover` translucency, `bankCardReveal`, và GPU constraints (`<= 16px` blur, zero blur trên scrollable items)
- [x] Đối chiếu computed styles sau refactor (`after-styles.json`) trên 4 theme, `perf-lite`, và mobile `375x667` (`0` diffs trên `ascii` và `mobile-375`; khắc phục triệt để lỗi specificity `body.perf-lite`)

### Stage 2 — Zero-Latency Offline Theme Switching & Center-Glass Transition Fix
- [x] Cập nhật `sw.js` (`mindsparks-v4.17.0`) sang pure Cache-First cho `isStaticMediaOrFont` (tránh `ERR_CONNECTION_REFUSED` khi offline) và precache toàn bộ hình nền mặc định (`bg-2.webp`, `bg-noir-mono.webp`, `bg-white-orange.webp`)
- [x] Thêm deduplicated idle RAM preloading (`new Image()` + `decode()` qua `requestIdleCallback`) trong `js/modules/media.js` & gọi sau `renderDashboard()` trong `js/app.js`
- [x] Khắc phục triệt để lỗi nháy "blurry -> suddenly clear" ở center glass bằng đồng bộ wallpaper readiness + atomic `data-theme`/`#bg-layer` swap trong `js/modules/settings.js`, loại bỏ `theme-switching-lock` blur-strip trên mobile và bỏ `opacity` fade 400ms trên `#bg-layer`

### Stage 3 — Self-Hosted WOFF2 Fonts, Build Minification, Tests & Review
- [x] Tải & tự host `8` file `.woff2` (Vietnamese + Latin subsets, `294,204` bytes) trong `fonts/`, cập nhật `css/fonts.css`, `css/theme.css`, `css/style.css`, `index.html`, `js/boot.js`, `sw.js`, `_headers` CSP (`font-src 'self' data:`), xóa 3 file `.ttf` cũ (`lib/fonts/*.ttf`)
- [x] Bổ sung deterministic JS & CSS minification (`minifyCss`, `minifyJs`) vào `scripts/build.js` kèm `node --check` trên mọi file JS trong `dist/` và `require.main === module` guard
- [x] Cập nhật `tests/test-runner.js` với bộ test hồi quy Wave C2 (`[Wave C2-1]`–`[Wave C2-19]`) và đồng bộ hóa các assertion CSS chuỗi cũ đã deduplicate
- [x] Chạy `/ponytail-review` trên toàn bộ diff và khắc phục findings (`seq === this._themeReqSeq` guard cho double-rAF trong `js/modules/settings.js`, xóa helper thừa `emitSpaceIfNeeded`/`lastCh` trong `scripts/build.js`, bổ sung `@layer` header vào `css/fonts.css`, dọn `36` dòng rule Focus Mode trùng/mâu thuẫn ở `@layer layout`/`components`)
- [x] Khắc phục triệt để 4 lỗi hồi quy hậu kiểm toán Wave C2 tại gốc rễ:
  1. **Nút `Thoát` Focus Mode (`#btn-focus-exit`)**: đặt mặc định `display: none` ở `@layer components` + khóa `body:not(.focus-mode-active):not(.focus-mode) #btn-focus-exit { display: none }` và chuyển toàn bộ rule `body.focus-mode-active` / `body.focus-mode` lên `@layer views`.
  2. **Layout & Header trên cả 7 view (`1280x900` & `375x667`)**: sửa thứ tự base rule đứng trước `@media` trong cùng `@layer` (`reset`, `base`, `layout`, `components`, `views`) cho `.app-main`, `.content-wrapper`, `.app-topbar`, `.bank-header-wrap`, `.study-modes-grid`, `.streak-chip`, và dùng `min-width: 100%` (CSS Sizing L3) để thắng inline `max-width` mà không tốn `!important`.
  3. **Scroll FPS & Zero-Blur Cards**: mở rộng `@layer perf` trong `css/style.css` và `css/theme.css` ép `backdrop-filter: none; filter: none; will-change: auto` cho `.bank-card-item`, `.deck-card`, `.study-mode-card`, `.mode-card` (kèm `:hover`/`::before`/`::after`) và giữ nguyên `contain: layout style` chuẩn Wave B5.
  4. **Khoảng cách chữ tiếng Việt**: gỡ bỏ `font-size-adjust: from-font;` khỏi `css/style.css`, tinh chỉnh `letter-spacing: -0.01em; word-spacing: 0.05em;` và xác minh nhị phân toàn bộ `8` file `fonts/*.woff2` khớp SHA-256 gốc Google Fonts.
- [x] Khắc phục 4 lỗi polish UI & hiệu năng chuyển tab hậu Wave C2 tại gốc rễ:
  1. **Loại bỏ khựng/đóng băng khi mở Ngân hàng câu hỏi (`js/modules/bank.js`)**: Thêm cache chữ ký render `_bankLastRenderSig` (DB revision + subject + filter/search/sort + theme + perf-lite) để quay lại `#view-bank` tức thì `0ms` (`0` DB query, `0` DOM rebuild) khi dữ liệu không đổi; khi cần render mới, vẽ header/bộ lọc + `4` thẻ đầu tiên ngay lập tức (`<16ms`) rồi bơm tiếp `12` thẻ còn lại của `INITIAL_BATCH = 16` theo các chunk `4` thẻ qua `requestAnimationFrame` (có token `_renderSeq.bank` + `cancelAnimationFrame` hủy chunk cũ khi lọc nhanh, đồng thời trì hoãn `getBoundingClientRect()` trong `_resumeBankInfiniteScroll` sang `rAF` tránh layout flush cưỡng bức).
  2. **Sửa lỗi thẻ Bộ câu hỏi trống bị kéo dãn (`css/style.css`)**: Bổ sung `align-items: start;` cho `.decks-grid` và clamp `.deck-desc` chuẩn 2 dòng (`display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;`, bỏ `flex: 1;`) trong `@layer components` (`0` `!important` mới).
  3. **Sửa màu đáp án đúng ở theme Monochrome Đen Trắng (`css/theme.css`)**: Đổi toàn bộ trạng thái đáp án đúng trong `@layer themes` riêng cho Monochrome (`monochrome` / `bw` / `bw-dark`) sang phong cách Noir tương phản cao (`border: rgba(255, 255, 255, 0.72)`, nền `rgba(255, 255, 255, 0.10)`, chữ & dấu `✓` trắng tinh `#ffffff`, bỏ hoàn toàn glow xanh lục `#10b981` / `#6ee7b7`) mà vẫn giữ nguyên màu xanh ngọc trên `violet-rose`, `white-orange` và `ascii`.
  4. **Sửa tiêu đề `#view-decks` bị sát/cắt lề trái ở màn hình desktop trung bình (`css/style.css`)**: Thêm rule `@media (min-width: 841px) and (max-width: 1280px)` trong `@layer views` với `padding-left: 8px; box-sizing: border-box;` cho `#view-decks` và `flex-wrap: wrap; gap: 12px 16px;` cho `.section-title-wrap`, đảm bảo khoảng cách `headerRect.left >= sidebarRect.right + 12` (`+28px` tại `900x900`, `1024x900`, `1280x900`).
- [x] Xác minh đầy đủ `node tests/test-runner.js` (`1938/1938`), `node scripts/build.js` (`67` `!important`, `65/65` `STATIC_ASSETS`), `node scripts/smoke-test-prod.js` (`18/18`), và Headless Chrome CDP (`5.03s`, `16/16` checks trên `dist/` với `701` câu hỏi KaTeX/bảng)

---

## So Sánh Metrics (Trước vs. Sau Wave C2)

| Chỉ số | Trước (Wave C1 `30a26d7`) | Sau (Wave C2) | Thay đổi |
| :--- | :--- | :--- | :--- |
| **`css/style.css` lines / bytes** | `15,613` dòng / `494,505` B | `12,801` dòng / `401,832` B | `-2,812` dòng (`-18.01%`) |
| **`css/theme.css` lines / bytes** | `3,789` dòng / `152,253` B | `4,541` dòng / `210,050` B | Tổ chức lại theo `@layer` |
| **Tổng CSS (`style` + `theme`)** | `19,402` dòng / `646,758` B | `17,342` dòng / `611,882` B | `-2,060` dòng / `-34,876` B |
| **Tổng `!important`** | `5,198` (`4,485` style + `713` theme) | `67` (`64` style + `3` theme + `0` fonts) | **`-98.71%`** |
| **Dead `.ttf` trong `lib/fonts/`** | `3` files (`447,972` B ≈ `437.47 KB`) | `0` files (`0` B) | Đã xóa 100% |
| **Self-hosted `.woff2` (`fonts/`)** | `0` (`Google Fonts` external) | `8` files (`294,204` B ≈ `287.31 KB`) | `100%` Offline Vietnamese + Latin |
| **`dist/` Minification (CSS)** | Chưa minify | `605.7 KB -> 490.8 KB` (3 files) | **`-19.0%`** |
| **`dist/` Minification (JS)** | Chưa minify | `886.6 KB -> 645.5 KB` (27 files) | **`-27.2%`** (`node --check` 100%) |
| **`dist/` Bundle tổng thể** | `117` files / `5.19 MB` | `122` files / `4.69 MB` | **`-0.50 MB` (`-9.63%`)** |
| **`STATIC_ASSETS` trong `sw.js`** | `60` entries | `65` entries (gồm `8` `.woff2` + `3` theme `.webp`) | Xác minh tồn tại `65/65` trong `dist/` |

---

## Kiểm Kê Toàn Bộ `67` `!important` Còn Giữ Lại

1. **Unlayered Third-Party KaTeX Overrides (`50` declarations = `3` trong `css/theme.css` + `47` trong `css/style.css`)**:
   - `./lib/katex/katex.min.css` được nạp ngoài `@layer`, nên các rule ghi đè màu công thức theo theme (`#flashcard-answer-text .katex`, `.quiz-option-btn.correct .katex`, `[data-theme="white-orange"] .katex`), sizing/line-wrapping và hiding helper phải giữ `!important`:
   - `css/theme.css` (`3`): `L1934` (`font-size: 1.26em`), `L2021` (`color: #10b981`), `L3902` (`color: #047857`).
   - `css/style.css` (`47`): `L2540-2541` (2), `L4059` (1), `L4062` (1), `L6719-6736` (11), `L7049-7050` (2), `L7982-8073` (25), `L11297` (1), `L11557` (1), `L11618` (1), `L11920` (1), `L12054` (1).
2. **Accessibility `@media (prefers-reduced-motion: reduce)` (`16` declarations trong `css/style.css`)**:
   - `L12534-12568`: Đảm bảo người dùng bật Reduced Motion luôn tắt animation/transition/transform bất kể layer/specificity của component hay theme.
3. **Utility Visibility Invariant (`1` declaration trong `css/style.css`)**:
   - `L12577`: `[hidden], .hidden { display: none !important; }` trong `@layer utilities`.

---

## Danh Sách File Thay Đổi Chính
- `css/theme.css`, `css/style.css`, `css/fonts.css`: Kiến trúc 9 `@layer`, loại 98.71% `!important`, xóa dead/phantom classes, tự host 8 `.woff2` (`font-display: swap`), bỏ `theme-switching-lock` & `#bg-layer` opacity fade, giữ nguyên GPU blur cap `<= 16px` & hover translucency.
- `sw.js`: Bump `mindsparks-v4.17.0`, thay `3` `.ttf` bằng `8` `.woff2`, xác nhận `3` theme wallpapers trong `STATIC_ASSETS`, bổ sung pure Cache-First cho `isStaticMediaOrFont`.
- `js/modules/media.js`, `js/modules/settings.js`, `js/app.js`, `js/boot.js`: Deduplicated idle RAM wallpaper preloading (`requestIdleCallback` + `img.decode()`), đồng bộ pre-decode trước khi swap `data-theme`/`#bg-layer` với `seq === this._themeReqSeq` guard, gỡ `activateGoogleFonts`.
- `index.html`, `_headers`: Gỡ bỏ toàn bộ link Google Fonts, thêm `<link rel="preload" as="font" ...>` cho `Plus Jakarta Sans` `.woff2`, thắt chặt CSP `font-src 'self' data:`.
- `fonts/*.woff2` (thêm mới 8 file), `lib/fonts/*.ttf` (đã xóa 3 file).
- `scripts/build.js`: Thêm `minifyCss`, `minifyJs`, sao chép & kiểm chứng `fonts/*.woff2`, `node --check` trên toàn bộ JS ở `dist/`, và `require.main === module` guard.
- `tests/test-runner.js`: Bổ sung `19` Wave C2 assertions (`[Wave C2-1]`–`[Wave C2-19]`) và cập nhật 12 chuỗi CSS cũ đã deduplicate.
- `docs/promt/promC2.md`, `docs/progress/progress_promC2.md`: Lưu spec & cập nhật tiến độ.

---

## Kết Quả Kiểm Chứng (Sau Lần Chỉnh Sửa Cuối Cùng)
1. **`node scripts/build.js`**: Thành công (`122 files`, `4.69 MB`, `65/65 STATIC_ASSETS` xác minh trong `dist/`, tổng `!important` giữ nguyên `67` (`64` style + `3` theme), CSS `605.7 KB -> 490.8 KB` (`-19.0%`), JS `886.6 KB -> 645.5 KB` (`-27.2%`), `27/27` file JS pass `node --check`).
2. **`node tests/test-runner.js`**: **`1938 passed, 0 failed`** (gồm `[Wave C2-20]`–`[Wave C2-24]` kiểm thử progressive render 4-card + re-entry cache + stale chunk cancellation, `.decks-grid`/`align-items: start`/2-line `.deck-desc`, Monochrome Noir `.correct`, và medium-viewport `#view-decks`).
3. **`node scripts/smoke-test-prod.js`** (trên `dist/`): **`18 passed, 0 failed`**, `0` console errors.
4. **Headless Chrome CDP (`5.03s`) trên `dist/` (`701` câu hỏi KaTeX/bảng)**:
   - `#view-bank`: mở lần đầu không khóa luồng (`syncNavMs: 13.2ms < 16ms`, `chunkSizes: [4, 4, 4, 4]` -> `16` thẻ), quay lại từ tab khác giữ nguyên DOM node (`sameDomAfterNav: true`, `sameDomAfterDirect: true`, `directReenterMs: 0.1ms`).
   - `#view-decks`: `headerLeft: 286 >= sidebarRight: 258 + 12` (`gap: +28px`, `noHorizontalOverflow: true`) tại cả `900x900`, `1024x900`, và `1280x900`; `.decks-grid` tính toán `alignItems === 'start'`, thẻ không mô tả giữ gọn (`289px`) không bị kéo theo thẻ mô tả dài (`347px`/`352px`), `.deck-desc` clamp 2 dòng (`39px`, `webkitLineClamp: '2'`, `overflow: 'hidden'`).
   - Theme Monochrome (`data-theme="monochrome"`): `.bank-option-cell.correct`, `.bank-opt-item.correct`, và `.quiz-option-btn.correct` + `::after` hiển thị chuẩn Noir (`rgba(255, 255, 255, 0.1)`, `rgba(255, 255, 255, 0.72)`, `#ffffff`, `0` sắc xanh lá/teal), trong khi `violet-rose`, `white-orange`, và `ascii` vẫn giữ nguyên xanh ngọc.
   - `consoleErrors: 0` (`16/16` checks passed).
