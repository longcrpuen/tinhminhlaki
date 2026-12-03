# ĐẶC TẢ YÊU CẦU ĐỢT 2U (`docs/promt/promt2u.md`)
> **Nhánh thực hiện**: `feat/m3e-number-stepper` (tách từ `main`)  
> **Mục tiêu**: Nâng cấp các ô nhập số `<input type="number">` từ giao diện spinbutton mặc định sang component **Connected Pill Stepper** chuẩn **Material 3 Expressive**, đồng bộ **Liquid Glass** trên cả 4 theme (`violet-rose`, `monochrome`, `white-orange`, `ascii`).  
> **Phạm vi**: `index.html`, `css/theme.css`, `css/style.css`, `js/app.js`, `tests/test-runner.js`, `docs/promt/promt2u.md`, `docs/progress/progress2u.md`

---

## Mục Tiêu Tổng Quan
Thay thế toàn bộ `<input type="number">` cấu hình số lượng (`#import-prompt-count` ở màn Import AI, `#setting-daily-goal` và `#setting-per-q-seconds` ở Settings; Exam Setup hiện dùng `.cyber-dropdown` nên không có ô số dạng spinner) thành cụm **Connected Pill Stepper** (`.m3e-stepper`), vừa bấm `-/+` với chuyển động spring M3 Expressive, vừa gõ số trực tiếp, giữ nguyên 100% ID và contract listener cũ.

---

## Yêu Cầu Kỹ Thuật Chi Tiết

### 1. Cấu trúc HTML & Bảo Toàn ID Gốc (`index.html`)
- Bọc 3 `<input type="number">` hiện có (`#import-prompt-count`, `#setting-daily-goal`, `#setting-per-q-seconds`) vào `.m3e-stepper`, giữ nguyên `id`, `min`, `max`, `step`, `value`:
  + Nút giảm `-`: `<button type="button" class="m3e-stepper-btn m3e-stepper-dec" aria-label="Giảm">` chứa icon SVG đơn sắc nét `2px` kích thước `18x18px`.
  + Ô nhập giữa: `<input type="number" inputmode="numeric" class="m3e-stepper-input">` cho phép bấm `-/+` và gõ số trực tiếp.
  + Nút tăng `+`: `<button type="button" class="m3e-stepper-btn m3e-stepper-inc" aria-label="Tăng">` chứa icon SVG đơn sắc nét `2px` kích thước `18x18px`.

### 2. Hình Học, Ẩn Spinbutton & Typography (`css/style.css`, `css/theme.css`)
- Tắt hoàn toàn spinbutton gốc (`::-webkit-inner-spin-button`, `::-webkit-outer-spin-button` với `-webkit-appearance: none; margin: 0;`, và `-moz-appearance: textfield;`), bỏ viền xám mặc định và miễn trừ `.m3e-stepper-input` khỏi rule input bo `16px` có viền ở `css/theme.css`.
- Bố cục ngang `display: inline-flex; align-items: center; gap: 2px;`, chiều cao `40px` trên desktop (`48px` trên mobile/touch `<= 768px`).
- Nút `-`: `40x40px` (`48x48px` trên mobile), `border-radius: 20px 4px 4px 20px` (`24px 4px 4px 24px` trên mobile).
- Ô số giữa: `min-width: 44px; width: 52px; height: 40px;` (`48px` trên mobile), `border-radius: 4px`, `font-size: 16px` (chống auto-zoom iOS), `font-weight: 600`, `text-align: center`, `font-variant-numeric: tabular-nums`.
- Nút `+`: `40x40px` (`48x48px` trên mobile), `border-radius: 4px 20px 20px 4px` (`4px 24px 24px 4px` trên mobile).

### 3. Màu Sắc Tonal Elevation Cho 4 Theme (`css/theme.css`, `css/style.css`)
- Định nghĩa bộ token `--stepper-btn-bg`, `--stepper-btn-text`, `--stepper-btn-hover-bg`, `--stepper-btn-hover-text`, `--stepper-btn-active-bg`, `--stepper-input-bg`, `--stepper-input-text` cho cả 4 theme (`violet-rose`, `monochrome`, `white-orange`, `ascii`), đảm bảo tương phản WCAG AA `>= 4.5:1`.
- Không viền cứng, không đổ bóng thừa; trạng thái `:disabled` (`opacity: 0.38; pointer-events: none;`) bỏ hiệu ứng hover/morph; giữ rõ vòng `:focus-visible` trên cả 2 nút và ô nhập số.

### 4. Chuyển Động Expressive Spring & Logic JS (`css/style.css`, `js/app.js`)
- Áp dụng curve Spatial Fast (`360ms linear(...)`) cho `border-radius` kết hợp `150ms ease` cho `background-color` / `color`.
- Khi nhấn (`:active:not(:disabled)`): nút `-` morph góc ngoài từ `20px` xuống `8px` (`8px 4px 4px 8px`), nút `+` morph tương ứng (`4px 8px 8px 4px`), tôn trọng `@media (prefers-reduced-motion: reduce)` trong block hợp nhất duy nhất.
- Trong `js/app.js`: bổ sung `App.initNumberSteppers()` và `App.syncNumberStepper()` dùng chung cho mọi `.m3e-stepper` — tăng/giảm theo `step`, kẹp `[min, max]`, tự dispatch `input`/`change`, đồng bộ thuộc tính `disabled` cho nút `-/+` khi bấm, khi gõ trực tiếp hoặc khi nạp giá trị cài đặt từ IndexedDB.

### 5. Kiểm Chứng & Tài Liệu
- Bổ sung **Test Suite 52** trong `tests/test-runner.js`.
- Tạo `docs/promt/promt2u.md` và `docs/progress/progress2u.md`.
- Chạy `node tests/test-runner.js` và `node scripts/build.js` đạt 100%, commit trên nhánh `feat/m3e-number-stepper` (chưa merge vào `main`).
