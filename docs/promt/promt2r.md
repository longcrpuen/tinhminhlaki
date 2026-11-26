# ĐẶC TẢ YÊU CẦU ĐỢT 2R (`docs/promt/promt2r.md`)
> **Nhánh thực hiện**: `fix/audit-p0-p1` (tách từ `main`)  
> **Nguồn kiểm toán**: `.impeccable/audit/2026-11-26T15-22-06Z__project.md`  
> **Phạm vi**: `index.html`, `js/app.js`, `css/theme.css`, `css/style.css`, `tests/test-runner.js`, `docs/promt/promt2r.md`, `docs/progress/progress2r.md`

---

## Mục Tiêu Tổng Quan
Triển khai **Wave 2r** để khắc phục tận gốc các lỗi **P0 (Critical)** và **P1 (High)** về Accessibility, Độ tương phản WCAG AA trên cả 4 theme, Hiệu năng CSS và Integrity an toàn, **không đại phẫu `@layer` hay xóa hàng loạt `!important`** nhằm bảo toàn 100% layout Mobile Wave 2q và toàn bộ 1,558 tests hiện có.

---

## Danh Sách Lỗi P0/P1 & Giải Pháp Kỹ Thuật

### 1. Keyboard, Modal & Toast (`js/app.js`, `index.html`, `css/style.css`)
- **`[P0-1]` Flashcard keydown hijack (`js/app.js`)**: Bọc nhánh phím tắt Flashcard (`Space`, `1`–`4`) vào chung điều kiện `!isInput && !hasOpenModal` (và `!e.ctrlKey && !e.metaKey && !e.altKey`) để không cướp phím khi đang gõ hoặc khi modal đang mở.
- **`[P0-4]` Modal Dialog ARIA & Focus Trap (`index.html`, `js/app.js`)**: Gắn `role="dialog" aria-modal="true" aria-labelledby` cho toàn bộ 11 modal hiện có và modal dùng chung `#modal-confirm-dialog`; nâng cấp `_showModal()` / `_closeModal()` / `closeAllModals()` để giữ stack nút kích hoạt (`_modalFocusStack`), bẫy focus `Tab`/`Shift+Tab` (`_handleModalFocusTrap`), tự động focus vào modal khi mở và trả focus về trigger khi đóng.
- **`[P1-5]` Icon Buttons `aria-label` & `:focus-visible` (`index.html`, `js/app.js`, `css/style.css`)**: Bổ sung `aria-label` tiếng Việt rõ nghĩa cho toàn bộ 18 nút chỉ có icon trong `index.html` và các nút icon sinh động trong `js/app.js` (collapse môn học, bookmark/flag/edit ngân hàng, picker icon môn học); thêm rule `:focus-visible` toàn cục với viền focus rõ ràng.
- **`[P1-9]` Toast Live Region & Error Icon (`js/app.js`, `css/style.css`)**: Gắn `role="status" aria-live="polite" aria-atomic="false"` cho `#app-toast-container`, gắn class màu theo loại (`toast-success`, `toast-warning`, `toast-error`, `toast-info`), và thay icon toast lỗi từ `trash` sang `alert-circle`.
- **`[P1-7]` Thay thế toàn bộ 17 `alert()` / `confirm()` / `prompt()` native (`js/app.js`, `index.html`)**: Dùng `this.showToast(...)` cho thông báo/validate và xây dựng helper dùng chung `App.openConfirmDialog(...)` dựa trên modal Liquid Glass `#modal-confirm-dialog` cho xác nhận gộp/xóa môn và fallback sao chép Prompt AI.

### 2. Chuẩn Hóa Độ Tương Phản WCAG AA Trên Cả 4 Theme (`css/theme.css`, `css/style.css`)
- **`[P0-2]` Theme `ascii`**: Chuyển chữ trên nền xanh ngọc `#10b981` / `#34d399` (`--btn-primary-text`, nút active sidebar, bottom nav active, subject/icon pill active, dropdown active, exam palette active) sang `#04130d` (đạt >= 8:1). Nâng độ đục nền kính `ascii` lên `0.68–0.78` (hover `>= 0.56`) và bổ sung scrim tối nhẹ `.hero-heading-scrim` sau chữ Hero mà vẫn giữ hiệu ứng kính Liquid Glass.
- **`[P0-3]` Theme `white-orange`**: Đưa nền nút chính, `--text-accent`, `--accent`, và nút active exam palette sang cam cháy `#c2410c` (hover `#9a3412`) để chữ trắng đạt WCAG AA >= 5:1; đặt `#flashcard-answer-text` sang `#047857`.
- **`[P1-1 & P1-2]` Theme `monochrome` & Thành phần phụ**: Nâng `--text-muted` của `monochrome` lên `#a1a1aa`, đổi `--success-text` trên nền tối sang `#6ee7b7` (không dùng `#047857`), nâng `.ascii-popover-header` lên `#94a3b8`, `.sm2-stage-review .sm2-stage-num` lên `#818cf8` (và `#4338ca` ở `white-orange`), `.btn-danger:hover` lên `#be123c`, `.btn-remove-card-image:hover` lên `#dc2626`.

### 3. Tối Ưu Hiệu Năng & Dọn Lỗi Integrity An Toàn (`index.html`, `css/style.css`, `css/theme.css`, `js/app.js`)
- **`[P0-5]`**: Xóa 3 dòng `@import` trùng lặp đầu `css/style.css`, giữ nguyên thứ tự `<link>` trong `index.html` (`theme.css` -> `fonts.css` -> `katex.min.css` -> `style.css`).
- **`[P1-6 & P1-8]`**: Loại bỏ `transition` trên `backdrop-filter`, thay `transition: all` và `box-shadow` trong `transition` bằng `transform` / `opacity` / `border-color` / `background-color`; gỡ `will-change` tĩnh ở trạng thái nghỉ và reset `will-change: auto` sau `.is-revealed` / `.is-visible`; gộp `@media (prefers-reduced-motion: reduce)` thành 1 block duy nhất miễn trừ `#per-q-timer-bar`. Giữ nguyên hiệu ứng kính Liquid Glass `backdrop-filter`.
- **`[P2-3 & P2-7]`**: Xóa `src=""` rỗng trên 6 thẻ `<img>` trong `index.html` và dùng `removeAttribute('src')` trong `js/app.js`; đổi `<html lang="vi" data-theme="violet-rose">` kèm inline script chống nháy theme (FOUC) đọc `localStorage` trong `<head>`.

---

## Tiêu Chuẩn Nghiệm Thu
1. Toàn bộ 1,558 tests cũ + **Test Suite 49** mới pass 100% (`node tests/test-runner.js`).
2. `node scripts/build.js` kiểm tra cú pháp JS và đóng gói `dist/` thành công 100%.
3. Toàn bộ công việc nằm trên nhánh `fix/audit-p0-p1` (chưa merge vào `main`).
