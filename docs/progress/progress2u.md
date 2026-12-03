# TIẾN ĐỘ THỰC HIỆN ĐỢT 2U (`docs/progress/progress2u.md`)
> **Nhánh**: `feat/m3e-number-stepper` (tách từ `main`, chờ duyệt trước khi merge)  
> **Thời điểm hoàn thành**: 2026-12-03  
> **Trạng thái**: Hoàn tất 100% mục tiêu Wave 2u (Material 3 Expressive Connected Pill Stepper)

---

## 1. Kết Quả Thực Hiện Theo Hạng Mục

| Hạng mục | Trạng thái | Chi tiết thực hiện |
| :--- | :---: | :--- |
| **1. Cấu Trúc HTML & Giữ Nguyên ID Gốc** | Hoàn thành | Bọc toàn bộ 3 ô `<input type="number">` trong `index.html` (`#import-prompt-count` ở Import AI; `#setting-daily-goal` và `#setting-per-q-seconds` ở Settings; Exam Setup dùng `.cyber-dropdown` nên không có spinner số) vào `.m3e-stepper` gồm `.m3e-stepper-dec` (`aria-label="Giảm"`), `.m3e-stepper-input` (`inputmode="numeric"`), và `.m3e-stepper-inc` (`aria-label="Tăng"`) với icon SVG `18x18px` nét `2px`. Bảo toàn nguyên vẹn `id`, `min`, `max`, `step="1"`, `value`. |
| **2. Hình Học, Ẩn Spinbutton & Typography** | Hoàn thành | Tắt hoàn toàn `::-webkit-inner-spin-button`, `::-webkit-outer-spin-button` (`-webkit-appearance: none; margin: 0;`) và `-moz-appearance: textfield;` trong `css/style.css`; miễn trừ `.m3e-stepper-input` khỏi rule input bo `16px` ở `css/theme.css` và override mobile `#import-prompt-count` ở `css/style.css`. Chuẩn kích thước `40px` desktop (`48px` mobile `<= 768px`), `gap: 2px`, bo góc ngoài `20px` (`24px` mobile) và góc nối `4px`, ô giữa `min-width: 44px; width: 52px; font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums`. |
| **3. Màu Sắc Tonal Elevation 4 Theme & A11y** | Hoàn thành | Định nghĩa bộ biến tonal `--stepper-btn-bg`, `--stepper-btn-text`, `--stepper-btn-hover-bg`, `--stepper-btn-hover-text`, `--stepper-btn-active-bg`, `--stepper-input-bg`, `--stepper-input-text` cho cả 4 theme (`violet-rose`, `monochrome`, `white-orange`, `ascii`) trong `css/theme.css`, không viền cứng / đổ bóng thừa, tương phản chữ/icon đạt WCAG AA `>= 4.5:1`. Trạng thái `:disabled` đặt `opacity: 0.38; pointer-events: none;`; giữ rõ `:focus-visible` với `--focus-ring` cho cả 2 nút và ô nhập số. |
| **4. Expressive Spring & Logic JS** | Hoàn thành | Áp dụng `transition: border-radius 360ms linear(...)` (Spatial Fast) và morph góc ngoài từ `20px` xuống `8px` khi `:active:not(:disabled)` (tắt morph trong block `@media (prefers-reduced-motion: reduce)` hợp nhất duy nhất). Viết `App.initNumberSteppers()` và `App.syncNumberStepper()` trong `js/app.js`: tăng/giảm theo `step` (kèm làm tròn tránh sai số dấu phẩy động), kẹp `[min, max]`, tự dispatch `input` và `change`, đồng thời đồng bộ `disabled` khi bấm, gõ trực tiếp hoặc nạp từ IndexedDB. |
| **5. Kiểm Chứng & Tài Liệu** | Hoàn thành | Bổ sung **Test Suite 52** (17 assertions, gồm unit/behavioral VM test) trong `tests/test-runner.js`, tạo `docs/promt/promt2u.md` và `docs/progress/progress2u.md`, chạy `node tests/test-runner.js` và `node scripts/build.js` pass 100%. |

---

## 2. Kết Quả Kiểm Thử & Đóng Gói

### 2.1. Kiểm thử tự động (`node tests/test-runner.js`)
- Tổng số test case: **1,641 passed, 0 failed** (1,624 tests cũ bảo toàn 100% + **17 assertions mới** trong **Test Suite 52**).
- **Test Suite 52** kiểm chứng:
  + Toàn bộ 3 ô số trong `index.html` được bọc trong `.m3e-stepper`, giữ nguyên `id`/`min`/`max`/`step`/`value`, có 2 nút `.m3e-stepper-dec` / `.m3e-stepper-inc` kèm SVG `18x18` nét `2px`.
  + Rule CSS trong `css/style.css` (`PHASE 2U`) tắt spinbutton gốc, đặt kích thước desktop `40px` / mobile `48px`, `16px` `tabular-nums`, trạng thái `:disabled` (`0.38`, `pointer-events: none`), `:focus-visible`, curve spring `360ms linear(...)`, morph `8px`, và tôn trọng `@media (prefers-reduced-motion: reduce)`.
  + Bộ biến tonal `--stepper-*` xuất hiện đủ trên cả 4 theme trong `css/theme.css` và miễn trừ `.m3e-stepper-input` khỏi viền input cũ.
  + Behavioral VM test cho `App.initNumberSteppers()` & `App.syncNumberStepper()`: bấm `-/+`, kẹp `[min, max]`, tự động `disabled` khi chạm biên, dispatch `input`/`change`, kẹp giá trị gõ trực tiếp vượt biên, và độ chính xác `step` thập phân.

### 2.2. Đóng gói sản phẩm (`node scripts/build.js`)
- Xác thực cú pháp toàn bộ core JS files (`node --check`): **100% Passed**.
- Đóng gói hoàn chỉnh **102 files** (`4.97 MB`) vào `dist/`, sẵn sàng PWA Offline.

---

## 3. Các Tệp Tin Đã Chỉnh Sửa & Bổ Sung
1. `index.html`: bọc `#import-prompt-count`, `#setting-daily-goal`, `#setting-per-q-seconds` trong `.m3e-stepper` với nút `-/+` SVG `18x18px`.
2. `css/theme.css`: bổ sung biến tonal `--stepper-*` cho cả 4 theme (`violet-rose`, `monochrome`, `white-orange`, `ascii`) và miễn trừ `.m3e-stepper-input` khỏi rule input bo `16px`.
3. `css/style.css`: bổ sung `PHASE 2U` cho `.m3e-stepper`, responsive `<= 768px` (`48px`), curve spring `360ms linear(...)`, `:active` morph `8px`, `:disabled`, `:focus-visible`, và tích hợp vào block `@media (prefers-reduced-motion: reduce)` duy nhất.
4. `js/app.js`: bổ sung `App.initNumberSteppers()`, `App.syncNumberStepper()`, `_getStepperMeta()`, `_roundStepperValue()`, và đồng bộ sau khi nạp cài đặt từ DB.
5. `tests/test-runner.js`: bổ sung **Test Suite 52** (17 assertions).
6. `docs/promt/promt2u.md` & `docs/progress/progress2u.md`: tài liệu đặc tả và tiến độ Wave 2u.
