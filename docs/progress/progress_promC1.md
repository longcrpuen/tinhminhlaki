# Tiến Độ Wave C1 (`docs/progress/progress_promC1.md`)

> **Nhánh**: `refactor/wave-c1-es-modules` (tách từ `main`)  
> **Trạng thái**: Hoàn thành toàn bộ Stage 1–3 (Sẵn sàng review trước khi merge vào `main`)

---

## Checklist Theo Giai Đoạn

### Stage 1 — Module Architecture, Event Delegation & Boot Extraction
- [x] Tạo nhánh `refactor/wave-c1-es-modules` từ `main` & tạo `docs/promt/promC1.md`
- [x] Tách inline `<script>` sang `js/boot.js` (bao gồm theme FOUC + Google Fonts `media="all"` không inline `onload=`)
- [x] Tạo `js/modules/events.js` (centralized delegated router `click`, `change`, `input`, `keydown`)
- [x] Tạo `js/modules/rich-text.js`
- [x] Tạo `js/modules/media.js`
- [x] Tạo `js/modules/worker-client.js` (circuit-breaker + `computeStatsData` parity)
- [x] Tạo `js/modules/modals.js`

### Stage 2 — Domain View Modules, Bank Polish & Settings Perf-Tier UI
- [x] Tạo `js/modules/dashboard.js`
- [x] Tạo `js/modules/decks.js`
- [x] Tạo `js/modules/bank.js` (`INITIAL_BATCH = 16`, `BATCH_SIZE = 16`, `900px` prefetch)
- [x] Tạo `js/modules/study.js`
- [x] Tạo `js/modules/exam.js`
- [x] Tạo `js/modules/import.js`
- [x] Tạo `js/modules/stats.js`
- [x] Tạo `js/modules/settings.js` (Theme Wave + Perf-Tier UI sync)
- [x] Thu gọn `js/app.js` thành ES Module entry shell (`419` dòng, đạt mục tiêu `<= 450` dòng)
- [x] Bank Scroll-Reveal CSS (`bankCardReveal` `0.25 -> 1`) + Settings Perf-Tier UI (`auto` / `full` / `lite`)

### Stage 3 — Strict CSP `'self'`, Build/SW Sync, Full Verification & Review
- [x] Xóa 100% inline `on*=` trong `index.html`, `js/lofi-music.js` và toàn bộ JS templates
- [x] Siết `_headers` CSP `script-src 'self'` (bỏ `'unsafe-inline'`)
- [x] Đồng bộ `sw.js` `STATIC_ASSETS` (`mindsparks-v4.16.0`, 60 đường dẫn) & `scripts/build.js`
- [x] Cập nhật `tests/test-runner.js` + bổ sung Wave C1 test suite (`[Wave C1-1]` đến `[Wave C1-13]`)
- [x] Chẩn đoán & khắc phục race khởi động ES Module / IPv6 loopback trong `scripts/smoke-test-prod.js`; chạy `node tests/test-runner.js`, `node scripts/build.js`, `node scripts/smoke-test-prod.js`, và Headless Chrome CDP check trên `dist/`
- [x] Thực hiện `/ponytail-review` trên toàn bộ diff & xử lý triệt để toàn bộ P1/Lean findings (`examNextQuestion` chống chạy đúp & cướp focus modal, render icon SVG chuẩn cho dropdown gộp/xóa/chuyển môn, `_closeModal` cho Sprint modal, xóa hàm/biến trùng trong `js/app.js`)

---

## Files Changed (25 files)
- **Tạo mới (16 files)**:
  - `docs/promt/promC1.md`, `docs/progress/progress_promC1.md`
  - `js/boot.js` (37 dòng)
  - `js/modules/events.js`, `js/modules/rich-text.js`, `js/modules/media.js`, `js/modules/worker-client.js`, `js/modules/modals.js`, `js/modules/dashboard.js`, `js/modules/decks.js`, `js/modules/bank.js`, `js/modules/study.js`, `js/modules/exam.js`, `js/modules/import.js`, `js/modules/stats.js`, `js/modules/settings.js`
- **Cập nhật (9 files)**:
  - `_headers`, `css/style.css`, `index.html`, `js/app.js` (11,479+ dòng -> 419 dòng), `js/lofi-music.js`, `scripts/build.js`, `scripts/smoke-test-prod.js`, `sw.js`, `tests/test-runner.js`

## Metrics & Verification Results
- **Unit & Integration Tests (`node tests/test-runner.js`)**: `1912 passed, 0 failed` (0 inline `on*=`, 0 inline `<script>`, strict `script-src 'self'`, 0 global collisions, 13 ES modules + `boot.js` precached).
- **Production Build (`node scripts/build.js`)**: `117 files` (`5.19 MB`), 60/60 `STATIC_ASSETS` verified in `dist/`, syntax validated across all core & module JS files.
- **Production Smoke Test (`node scripts/smoke-test-prod.js`)**: `18 passed, 0 failed` (7 core tabs, Quiz session, Flashcard 3D flip + SRS rating, LMS Moodle sample & parse, Wallpaper IndexedDB reload persistence, Desktop 1280x900 & Mobile 375x667 breakpoints, 0 console errors).
- **Headless Chrome CDP Strict-CSP Verification (`dist/`, fresh profile, zero reload)**:
  - `0 console.error`, `0 pageerror`, `0 CSP violations` under HTTP `Content-Security-Policy: default-src 'self'; script-src 'self'; ...`.
  - Sample deck loaded (`10` cards), Dashboard `:hover` translucency (`--lg-card-hover-bg`, `backdrop-filter: none`), AI Import (`+36` cards) & LMS Import (`+2` cards) parsed & saved (`48` cards total), Question Bank scrolled smoothly `16 -> 48/48` (`0` stuck `.bank-lazy-sentinel`, `minObservedOpacity = 0.25 -> 1.0`), Settings Perf-Tier segmented control toggled `body.perf-lite` & `localStorage.tinhminh_perf_tier` (`lite` / `full` / `auto`).
