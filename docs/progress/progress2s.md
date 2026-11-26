# TIẾN ĐỘ THỰC HIỆN ĐỢT 2S (`docs/progress/progress2s.md`)
> **Nhánh**: `fix/audit-p2-polish` (tách từ `main`, chưa merge vào `main`)  
> **Thời điểm hoàn thành**: 2026-11-26  
> **Trạng thái**: Hoàn tất 100% mục tiêu Wave 2s (A11y bàn phím `[P1-4]`, Empty State & Loading Guard `[P2-5]`, Monochrome SVG `[P2-4]`, Polish & Vệ sinh mã nguồn `[P2-2]`, `[P2-6]`, `[P3-1]`, `[P3-2]`, `[P3-4]`)

---

## 1. Kết Quả Thực Hiện Theo Nhóm Hạng Mục

| Hạng mục | Trạng thái | Chi tiết thực hiện |
| :--- | :---: | :--- |
| **`[P1-4]` Điều Hướng Bàn Phím & Sidebar ARIA** | Hoàn thành | Gắn `role="button" tabindex="0"` cho 7 `.study-mode-card`, 10 `.bg-thumb`, `#active-flashcard` (kèm `aria-label`) và `.subject-group-header` (kèm `aria-expanded`/`aria-controls`). Cài đặt `App._handleRoleButtonKey(e)` kích hoạt `Enter` ở `keydown`, `Space` chặn cuộn ở `keydown` và kích hoạt ở `keyup`, tránh trùng với nút con và tránh lật thẻ 2 lần. Gỡ `onclick` trên 7 `<li class="nav-item">` đưa vào `<button>` con (chặn double-fire ở `setupEventListeners()`) và đồng bộ `aria-current="page"` trên sidebar + `#mobile-bottom-nav`. |
| **`[P2-5]` Empty State Thống Nhất & Chống Bấm Đúp** | Hoàn thành | Xây dựng `App.renderEmptyState({ icon, title, desc, actions, compact, extraClass })` dùng `.empty-state` chuẩn trên cả 5 màn hình (Dashboard, Decks, Bank, Stats, Bulk Reassign); Bank có thêm nút **"Đặt lại bộ lọc"** 1-click (`#btn-bank-reset-filters`) gọi `App.resetBankFilters()`. Xây dựng `App.withButtonLoading(btn, asyncFn, loadingText)` bật `disabled`, `aria-busy="true"`, `.is-loading` + spinner cho Import AI (`processImport`), LMS (`parseLmsInput`, `saveLmsImport`) và Backup JSON (`exportBackup`, `handleBackupFileChosen`). |
| **`[P2-6]` Cỡ Chữ Tối Thiểu, Target Size & Dropdown Clipping** | Hoàn thành | Nâng `.ascii-popover-sub` và `#energy-wave-mode-badge` / `#energy-wave-badge-text` từ `0.68rem` lên `0.75rem` (`12px`); nâng nút đóng `#session-restore-banner .icon-btn` từ `28px` lên `36px`. Mở rộng `_openCyberDropdown()` nâng tầng `.modal-body` và cập nhật `LofiMusicPlayer` gắn `.has-open-dropdown` cho `#settings-lofi-section`, kết hợp CSS override `overflow: visible !important; contain: none !important; transform: none !important;` khi dropdown mở trong `.modal-body`. |
| **`[P2-4]` Hệ Icon Monochrome SVG Đồng Nhất** | Hoàn thành | Bổ sung `image`, `chevron-right`, `chevron-down`, `chevron-up`, `refresh`, `tree`, `gargantua`, `blackhole`, `cat` vào `App.getMonoSvg()`. Thay toàn bộ emoji rời rạc (`🖼️` ở 5 nút chọn ảnh modal sửa thẻ, `►`/`▼` ở `.subject-collapse-btn`, `↻`/`🌲`/`🕳️`/`🪐`/`🐱` ở Topbar popover, `syncAsciiSceneUI()` và Settings pills) bằng icon SVG đơn sắc đồng bộ (cùng một icon Gargantua ở cả Topbar và Settings). |
| **`[P2-2]` Dọn 8 Chuỗi Class Tailwind Mồ Côi** | Hoàn thành | Loại bỏ toàn bộ class Tailwind không tồn tại (`bg-gradient-to-r`, `from-primary`, `to-accent`, `space-y-2`, `leading-relaxed`, `active:scale-95`, `px-3.5`, `font-medium`, `shrink-0`, `whitespace-nowrap`, `p-4`, `mt-4`, `mb-3`, `text-xs`, `text-sm`, v.v.) trên 8 điểm trong `index.html`, thay bằng class CSS thuần `.quiz-card-meta-header` và `.quiz-card-tags` trong `css/style.css`. |
| **`[P3-1] & [P3-2]` Font Mono, Desktop Settings Phẳng & Explanation Box** | Hoàn thành | Thay `'SF Mono'` và `'SFMono-Regular'` trong `css/style.css` sang `var(--font-mono)`. Làm phẳng lồng hộp `.energy-slider-control-wrap` và `.ascii-scene-settings-bar` trong `#theme-energy-chamber` trên Desktop giống Mobile Wave 2q. Bỏ `border-left: 4px` lệch trên `.quiz-explanation-box` (cơ bản và theme `white-orange`), thay bằng viền đều bo góc hài hòa. |
| **`[P3-4]` Cập Nhật `PRODUCT.md`** | Hoàn thành | Cập nhật `PRODUCT.md` đúng thực tế **4 Theme** (Tím Hồng, Trắng Đen Noir, Trắng Cam Frosted Milky Liquid Glass, ASCII 3D với 4 hoạt ảnh) cùng tóm tắt Wave 2q, Wave 2r và Wave 2s. |

---

## 2. Kết Quả Kiểm Thử, Đóng Gói & Audit Detector

### 2.1. Kiểm thử tự động (`node tests/test-runner.js`)
- Tổng số test case: **1,613 passed, 0 failed** (1,586 tests cũ bảo toàn 100% + **27 assertions mới** trong **Test Suite 50**).
- **Test Suite 50** kiểm chứng đầy đủ:
  + `[P1-4]`: 7 `.study-mode-card`, 10 `.bg-thumb`, `#active-flashcard`, `.subject-group-header`, sidebar `<li class="nav-item">` / `<button>` & `aria-current="page"`, cùng behavioral VM test cho `_handleRoleButtonKey()` (`Enter` keydown, `Space` preventDefault + keyup, bỏ qua nested button).
  + `[P2-5]`: `renderEmptyState()` trên cả 5 màn hình, Bank `resetBankFilters()` 1-click, `withButtonLoading()` chặn double-click và khôi phục trạng thái trong `finally` ở Import AI, LMS và Backup JSON.
  + `[P2-6]`, `[P2-4]`, `[P2-2]`, `[P3-1]`, `[P3-2]`, `[P3-4]`: cỡ chữ `>= 0.75rem`, nút đóng `36px`, dropdown `.modal-body` & `#settings-lofi-section`, zero emoji/mũi tên text, zero Tailwind mồ côi, `var(--font-mono)`, `.quiz-explanation-box`, Desktop Settings phẳng và `PRODUCT.md`.

### 2.2. Đóng gói sản phẩm (`node scripts/build.js`)
- Xác thực cú pháp toàn bộ core JS files (`node --check`): **100% Passed**.
- Đóng gói hoàn chỉnh **101 files** (`4.95 MB`) vào `dist/`, sẵn sàng PWA Offline.

### 2.3. Đối chiếu `impeccable detect` (Core files: `index.html`, `css/style.css`, `css/theme.css`, `js/app.js`)
- Sau Wave 2r + Wave 2s, trên nhóm antipattern mục tiêu (không tính `design-system-*` tokens):
  + `undersized-ui-text`: `5` -> **`0`** (giảm 100%).
  + `side-tab`: `3` -> **`0`** (giảm 100%).
  + `design-system-font` (`SF Mono`): `2` -> **`0`** (giảm 100%).
  + `broken-image`: `6` (lỗi nhận diện `<img alt="...">` nạp `src` động sau khi Wave 2r đã xóa `src=""` rỗng theo P2-3).
  + `clipped-overflow-container`: `4` -> **`3`** (đã hết cảnh báo trên `#settings-lofi-section`; còn `div.app-container` và 2 `div.modal-box` ở trạng thái nghỉ đã được xử lý động khi mở bằng `:has(.cyber-dropdown.open)` / `.has-open-dropdown`).
  + Tổng cảnh báo ngoài `design-system-*` trên 4 file core còn **103** (trong đó 67 `dark-glow` và 11 `bounce-easing` thuộc thẩm mỹ Liquid Glass chủ đích, không đại phẫu ở đợt này).

---

## 3. Các Tệp Tin Đã Chỉnh Sửa & Bổ Sung
1. `index.html`: `role="button" tabindex="0"` cho 7 `.study-mode-card`, 10 `.bg-thumb`, `#active-flashcard`; gỡ `onclick` khỏi 7 `<li class="nav-item">` sang `<button>` con + `aria-current="page"`; dọn 8 chuỗi Tailwind mồ côi; đổi emoji sang SVG monochrome; nút đóng `#session-restore-banner` `36px`; thêm ID cho các nút Import AI & Backup JSON.
2. `js/app.js`: `App._handleRoleButtonKey()`, `App.renderEmptyState()`, `App.resetBankFilters()`, `App.withButtonLoading()`, bổ sung icon SVG vào `getMonoSvg()`, cập nhật `syncAsciiSceneUI()`, `navigateTo()` (`aria-current="page"`), `renderDashboard()`, `renderDecks()`, `toggleSubjectCollapse()`, `processImport()`, `parseLmsInput()`, `saveLmsImport()`, `renderStatsView()`, `renderTopicWeaknessTable()`, `renderQuestionBank()`, `_openCyberDropdown()`, `exportBackup()`, `handleBackupFileChosen()`, `renderSubjectPerformanceTable()`, `openBulkReassignModal()`.
3. `js/lofi-music.js`: đồng bộ class `.has-open-dropdown` trên `#settings-lofi-section` khi mở/đóng dropdown bài hát Lofi.
4. `css/style.css`: chuẩn hóa `.empty-state`, đổi `'SF Mono'`/`'SFMono-Regular'` sang `var(--font-mono)`, bỏ `border-left: 4px` ở `.quiz-explanation-box`, nâng cỡ chữ `>= 0.75rem`, bổ sung block `PHASE 2S` (native layout thay Tailwind, `.btn-spinner`, target size `36px`, chống cắt dropdown trong `.modal-body` & `#settings-lofi-section`, làm phẳng Settings trên Desktop, kích thước SVG monochrome).
5. `PRODUCT.md`: cập nhật đúng thực tế 4 Theme và Wave 2q/2r/2s.
6. `tests/test-runner.js`: bổ sung **Test Suite 50** (26 assertions).
7. `docs/promt/promt2s.md` & `docs/progress/progress2s.md`: tài liệu đặc tả và tiến độ Wave 2s.
