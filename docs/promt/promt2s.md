# ĐẶC TẢ YÊU CẦU ĐỢT 2S (`docs/promt/promt2s.md`)
> **Nhánh thực hiện**: `fix/audit-p2-polish` (tách từ `main`)  
> **Nguồn kiểm toán**: `.impeccable/audit/2026-11-26T15-22-06Z__project.md`  
> **Phạm vi**: `index.html`, `js/app.js`, `js/lofi-music.js`, `css/style.css`, `PRODUCT.md`, `tests/test-runner.js`, `docs/promt/promt2s.md`, `docs/progress/progress2s.md`

---

## Mục Tiêu Tổng Quan
Triển khai **Wave 2s** hoàn thiện các hạng mục A11y (`[P1-4]`), UX Polish (`[P2-5]`, `[P2-4]`, `[P2-6]`, `[P3-1]`) và vệ sinh mã nguồn an toàn (`[P2-2]`, `[P3-2]`, `[P3-4]`), **không đại phẫu `@layer` hay xóa hàng loạt `!important`** nhằm bảo toàn 100% layout Mobile Wave 2q và toàn bộ 1,586 tests hiện có.

---

## Danh Sách Hạng Mục & Giải Pháp Kỹ Thuật

### 1. Điều Hướng Bàn Phím & Sidebar ARIA (`[P1-4]` — `index.html`, `js/app.js`, `css/style.css`)
- Gắn `role="button" tabindex="0"` cho:
  - 7 thẻ `.study-mode-card` ở Dashboard (`index.html`).
  - 10 thẻ `.bg-thumb` ở Settings (`index.html`).
  - Thẻ `#active-flashcard` (kèm `aria-label="Lật thẻ flashcard để xem đáp án"`).
  - Các header nhóm môn học `.subject-group-header` trong `renderDecks()` (kèm `aria-expanded` và `aria-controls="subject-body-..."`, cập nhật đồng bộ trong `toggleSubjectCollapse()`).
- Bổ sung bộ xử lý bàn phím ủy quyền `App._handleRoleButtonKey(e)` trong `setupEventListeners()` (`Enter` kích hoạt ở `keydown`, `Space` chặn cuộn trang ở `keydown` và kích hoạt ở `keyup`, bỏ qua nút con bên trong và tránh lật thẻ 2 lần trên `#active-flashcard`).
- Gỡ `onclick` trùng lặp khỏi 7 `<li class="nav-item">` về `<button>` con (chặn double-fire trong `setupEventListeners()`), đồng thời đồng bộ `aria-current="page"` trên cả sidebar và `#mobile-bottom-nav` trong `index.html` và `App.navigateTo()`.

### 2. Thống Nhất Empty State & Chống Bấm Đúp (`[P2-5]` — `js/app.js`, `index.html`, `css/style.css`)
- Tạo helper `App.renderEmptyState({ icon, title, desc, actions, compact, extraClass })` dùng chung class `.empty-state` chuẩn cho cả 5 màn hình: **Dashboard**, **Decks**, **Bank**, **Stats** (recent logs, topic weakness, subject performance) và **Bulk Reassign**.
- Riêng màn hình **Bank** khi lọc không ra câu hỏi hiển thị nút **"Đặt lại bộ lọc"** 1-click (`#btn-bank-reset-filters`) gọi `App.resetBankFilters()`.
- Tạo helper `App.withButtonLoading(btn, asyncFn, loadingText)` bật `disabled`, `aria-busy="true"`, class `.is-loading` + spinner và chặn gọi lặp trong lúc đang xử lý, bảo vệ cho: Lưu Import AI (`processImport`), Phân tích/Lưu LMS (`parseLmsInput`, `saveLmsImport`), và Xuất/Nhập Backup JSON (`exportBackup`, `handleBackupFileChosen`).

### 3. Cỡ Chữ Tối Thiểu, Dropdown, Icon Monochrome & Polish Thẩm Mỹ (`[P2-2]`, `[P2-4]`, `[P2-6]`, `[P3-1]`, `[P3-2]`, `[P3-4]`)
- **`[P2-6]`**: Nâng cỡ chữ tối thiểu `.ascii-popover-sub` và `#energy-wave-badge-text` / `#energy-wave-mode-badge` lên `>= 0.75rem` (`12px`); nâng nút đóng `#session-restore-banner .icon-btn` lên `36px`.
- **`[P2-6]`**: Sửa lỗi cắt `.cyber-dropdown-menu` bên trong `.modal-body` có `contain: layout paint` và `#settings-lofi-section` bằng `.has-open-dropdown` / `:has(.cyber-dropdown.open)` (`overflow: visible !important; contain: none !important; transform: none !important;`), đồng bộ trong `App._openCyberDropdown()` và `LofiMusicPlayer`.
- **`[P2-4]`**: Mở rộng `App.getMonoSvg()` với `image`, `chevron-right`, `chevron-down`, `chevron-up`, `refresh`, `tree`, `gargantua`, `blackhole`, `cat`; thay toàn bộ emoji rời rạc (`🖼️`, `►`/`▼`, `🌲`/`🕳️`/`🪐`/`🐱`) trong nút chọn ảnh, collapse môn học, Topbar ASCII popover và Settings ASCII pills bằng hệ icon SVG monochrome thống nhất.
- **`[P2-2]`, `[P3-1]`, `[P3-2]`, `[P3-4]`**: Dọn sạch 8 chuỗi class Tailwind mồ côi khỏi `index.html` kèm CSS thay thế tương đương; đổi `'SF Mono'` / `'SFMono-Regular'` sang `var(--font-mono)`; làm phẳng lồng hộp Settings trên Desktop giống Mobile Wave 2q; bỏ viền trái 4px méo trên `.quiz-explanation-box`; cập nhật `PRODUCT.md` lên đúng thực tế 4 theme + Wave 2r + Wave 2s.

---

## Tiêu Chuẩn Nghiệm Thu
1. Toàn bộ 1,586 tests cũ + **Test Suite 50** mới pass 100% (`node tests/test-runner.js`).
2. `node scripts/build.js` kiểm tra cú pháp JS và đóng gói `dist/` thành công 100%.
3. Chạy lại `impeccable detect` xác nhận các hạng mục mục tiêu (cỡ chữ nhỏ, side-tab, font hệ thống, icon/clipping) giảm rõ rệt so với mốc kiểm toán ban đầu.
4. Toàn bộ công việc nằm trên nhánh `fix/audit-p2-polish` (chưa merge vào `main`).
