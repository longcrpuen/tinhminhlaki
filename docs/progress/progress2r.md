# TIẾN ĐỘ THỰC HIỆN ĐỢT 2R (`docs/progress/progress2r.md`)
> **Nhánh**: `fix/audit-p0-p1` (tách từ `main`, chưa merge vào `main`)  
> **Thời điểm hoàn thành**: 2026-11-26  
> **Trạng thái**: Hoàn tất 100% mục tiêu Wave 2r (Sửa tận gốc P0/P1 về Keyboard/Modal/Toast, WCAG AA 4 Theme, Hiệu năng & Integrity an toàn)

---

## 1. Kết Quả Thực Hiện Theo Nhóm Hạng Mục

| Hạng mục | Trạng thái | Chi tiết sửa lỗi tận gốc |
| :--- | :---: | :--- |
| **`[P0-1]` Flashcard Keyboard Shortcut Guard** | Hoàn thành | Bọc nhánh phím tắt Flashcard (`Space`, `1`–`4`) trong `js/app.js` vào chung điều kiện `!isInput && !hasOpenModal` (cùng `!e.ctrlKey && !e.metaKey && !e.altKey`), chặn triệt để việc cướp phím khi người dùng đang gõ trong input hoặc khi bất kỳ modal nào đang mở. |
| **`[P0-4]` Modal Dialog ARIA & Focus Trap** | Hoàn thành | Gắn `role="dialog"`, `aria-modal="true"`, `aria-labelledby` cho toàn bộ 11 modal hiện có và `#modal-confirm-dialog` trong `index.html` (kèm `tabindex="-1"` cho `.modal-box`/`.lightbox-content`). Nâng cấp `_showModal()`, `_closeModal()`, `closeAllModals()` trong `js/app.js` với `_modalFocusStack`, `_getModalFocusableElements()`, và `_handleModalFocusTrap()` hỗ trợ bẫy focus `Tab`/`Shift+Tab`, tự động focus vào modal khi mở và khôi phục focus về phần tử kích hoạt khi đóng. |
| **`[P1-5]` Icon `aria-label` & `:focus-visible`** | Hoàn thành | Bổ sung `aria-label` tiếng Việt cho toàn bộ 18 nút chỉ có icon trong `index.html` (nút đóng modal, Lofi bar, card actions, lightbox, restore banner) và các nút icon sinh động trong `js/app.js` (`.subject-collapse-btn`, các nút bookmark/flag/edit ở Bank, preset icon môn học). Bổ sung rule `:focus-visible` toàn cục trong `css/style.css` (`outline: 2px solid var(--accent)`, `box-shadow: var(--focus-ring)`). |
| **`[P1-9]` Toast Live Region & Error Icon** | Hoàn thành | Gắn `role="status"`, `aria-live="polite"`, `aria-atomic="false"` cho `#app-toast-container`; chuẩn hóa class `toast-success`, `toast-warning`, `toast-error`, `toast-info` kèm viền/màu icon riêng theo trạng thái (hỗ trợ cả dark themes và `white-orange`); đổi icon toast lỗi từ `trash` sang `alert-circle`. |
| **`[P1-7]` Thay Thế Toàn Bộ 17 `alert`/`confirm`/`prompt`** | Hoàn thành | Xây dựng helper `App.openConfirmDialog(...)` dùng chung modal Liquid Glass `#modal-confirm-dialog` (hỗ trợ tiêu đề, thông điệp, nút nguy hiểm, textarea sao chép fallback, ESC/backdrop chỉ đóng dialog xác nhận mà không đóng modal cha bên dưới). Thay toàn bộ 16 lệnh `alert`/`confirm`/`window.prompt` gốc bằng `this.showToast(...)` và `await this.openConfirmDialog(...)` (giữ nguyên `deferredInstallPrompt.prompt()` của PWA). |
| **`[P0-2]` Theme `ascii` WCAG AA & Smoked Glass** | Hoàn thành | Đổi màu chữ trên nền xanh ngọc `#10b981` / `#34d399` sang `#04130d` (đạt >= 8:1) ở `--btn-primary-text`, `--dropdown-item-active-text`, `--subject-pill-active-text`, active sidebar, active bottom nav (portrait & landscape), active subject/icon pill, và `.exam-palette-btn.answered/.active`. Nâng độ đục nền kính `ascii` lên `0.68–0.78` (hover `>= 0.56`) và thêm scrim tối `.hero-heading-scrim` sau chữ Hero mà vẫn giữ hiệu ứng kính Liquid Glass. |
| **`[P0-3]` Theme `white-orange` WCAG AA** | Hoàn thành | Đưa nền nút chính, `--accent`, `--text-accent`, `--dropdown-item-active-bg`, `--subject-pill-active-bg`, và `.exam-palette-btn.answered/.active` sang cam cháy `#c2410c` (hover `#9a3412`) để chữ trắng đạt WCAG AA >= 5:1; đặt `#flashcard-answer-text` và `.katex` bên trong sang `#047857`. |
| **`[P1-1 & P1-2]` `monochrome` & Thành Phần Phụ** | Hoàn thành | Nâng `--text-muted` của `monochrome` từ `#737373` lên `#a1a1aa`, sửa `--success-text` từ `#047857` sang `#6ee7b7`; nâng `.ascii-popover-header` lên `#94a3b8`, `.sm2-stage-review .sm2-stage-num` lên `#818cf8` (`#4338ca` trên `white-orange`), `.btn-danger:hover` lên `#be123c`, `.btn-remove-card-image:hover` lên `#dc2626`. |
| **`[P0-5]` Gỡ `@import` Trùng Lặp** | Hoàn thành | Xóa 3 dòng `@import` trùng lặp đầu `css/style.css` (`theme.css`, `fonts.css`, `katex.min.css`), giữ nguyên thứ tự nạp `<link>` trong `index.html`. |
| **`[P1-6 & P1-8]` Hiệu Năng CSS & Reduced Motion** | Hoàn thành | Loại bỏ `transition` trên `backdrop-filter`, thay toàn bộ `transition: all` và `box-shadow` trong `transition` trên `css/style.css` & `css/theme.css` bằng `transform`/`opacity`/`border-color`/`background-color`; gỡ `will-change` tĩnh ở trạng thái nghỉ và đặt `will-change: auto` sau `.is-revealed`/`.is-visible`; gộp `@media (prefers-reduced-motion: reduce)` thành 1 block duy nhất miễn trừ `#per-q-timer-bar` / `.per-q-timer-fill`, giữ nguyên `backdrop-filter` Liquid Glass. |
| **`[P2-3 & P2-7]` Empty `<img>` & Anti-FOUC Boot** | Hoàn thành | Xóa `src=""` rỗng trên 6 thẻ `<img>` trong `index.html` và chuyển `js/app.js` sang `removeAttribute('src')`; đổi `<html lang="vi" data-theme="violet-rose">` kèm inline script ngắn trong `<head>` đọc `localStorage.getItem('mindsparks_theme')` để chống nháy theme khi tải trang. |

---

## 2. Kết Quả Kiểm Thử & Đóng Gói

### 2.1. Kiểm thử tự động (`node tests/test-runner.js`)
- Tổng số test case: **1,586 passed, 0 failed** (1,558 tests cũ bảo toàn 100% + **28 assertions mới** trong **Test Suite 49**).
- **Test Suite 49** kiểm chứng đầy đủ:
  + Behavioral test bằng VM sandbox cho `_showModal()`, `_handleModalFocusTrap()` (`Tab` / `Shift+Tab` wrap), và `_closeModal()` trả focus về trigger.
  + Kiểm tra toàn bộ 12 modal dialog ARIA, 0 icon-only button thiếu `aria-label`, 0 native `alert/confirm/window.prompt`, toast `role="status"`/`aria-live="polite"`/`alert-circle`.
  + Kiểm tra token & contrast của `ascii`, `white-orange`, `monochrome` và các thành phần phụ.
  + Kiểm tra 0 `@import`, 0 `transition: all`, 0 `transition` trên `backdrop-filter`/`box-shadow`, 1 block `prefers-reduced-motion` miễn trừ `#per-q-timer-bar`, 0 `<img src="">`, và anti-FOUC boot script.

### 2.2. Đóng gói sản phẩm (`node scripts/build.js`)
- Xác thực cú pháp toàn bộ 14 core JS files (`node --check`): **100% Passed**.
- Đóng gói hoàn chỉnh **101 files** (`4.92 MB`) vào `dist/`, sẵn sàng PWA Offline.

---

## 3. Các Tệp Tin Đã Chỉnh Sửa & Bổ Sung
1. `index.html`: Anti-FOUC `<script>`, `data-theme="violet-rose"`, Dialog ARIA cho 11 modal + `#modal-confirm-dialog`, `aria-label` cho 18 nút icon, gỡ `src=""` trên 6 `<img>`.
2. `js/app.js`: Focus trap & khôi phục focus cho modal, guard `!isInput && !hasOpenModal` cho phím tắt Flashcard, `App.openConfirmDialog(...)` thay 16 native dialog, toast `role="status"`/`aria-live="polite"`/`toast-*`/`alert-circle`, `aria-label` nút động, `removeAttribute('src')`.
3. `css/theme.css`: Chuẩn hóa contrast `ascii`, `white-orange`, `monochrome`; dọn transition `backdrop-filter`/`box-shadow` và resting `will-change`.
4. `css/style.css`: Xóa `@import` trùng lặp, nâng contrast `.ascii-popover-header` / `.sm2-stage-review` / `.btn-danger:hover` / `ascii` / `white-orange`, tối ưu transition/will-change, bổ sung block `PHASE 2R` (`:focus-visible`, `.toast-*`, `#modal-confirm-dialog`, 1 block `prefers-reduced-motion` miễn trừ `#per-q-timer-bar`).
5. `tests/test-runner.js`: Bổ sung **Test Suite 49** (28 assertions).
6. `docs/promt/promt2r.md` & `docs/progress/progress2r.md`: Tài liệu đặc tả & tiến độ Wave 2r.
