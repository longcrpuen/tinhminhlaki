# TIẾN ĐỘ THỰC HIỆN ĐỢT 2T (`docs/progress/progress2t.md`)
> **Nhánh**: `fix/audit-final-polish` (tách từ `main`, merge vào `main` sau nghiệm thu)  
> **Thời điểm hoàn thành**: 2026-11-29  
> **Trạng thái**: Hoàn tất 100% mục tiêu Wave 2t (5 điểm polish cuối từ báo cáo `/impeccable audit`)

---

## 1. Kết Quả Thực Hiện Theo Hạng Mục

| Hạng mục | Trạng thái | Chi tiết thực hiện |
| :--- | :---: | :--- |
| **1. Focus Ring P1 cho Range Slider** | Hoàn thành | Gỡ `outline: none !important` khỏi rule thanh kéo ở `css/theme.css` (`.lofi-volume-slider`, `#view-settings input[type="range"]`) và `css/style.css` (`#theme-energy-slider`, `#lofi-volume-slider`, `#setting-lofi-volume`, `#view-settings input[type="range"]`), đồng thời gỡ `outline: none` trên `.theme-energy-slider`. Bổ sung rule `:focus-visible` độ ưu tiên cao ở `PHASE 2T` (`css/style.css`) hiển thị `outline: 2px solid var(--accent) !important; outline-offset: 4px !important; box-shadow: var(--focus-ring, ...) !important;`. |
| **2. Mở Lightbox Phóng To Ảnh Bằng Bàn Phím** | Hoàn thành | Gắn `role="button" tabindex="0" aria-label="Phóng to ảnh"` cho cả 5 ảnh `.card-image-preview-thumb` trong modal sửa thẻ (`index.html`) và ảnh preview động trong `App.renderCardImageHtml()` (`js/app.js`). Cập nhật `App._handleRoleButtonKey(e)` gọi thêm `stopPropagation()` khi kích hoạt `Enter` (`keydown`) / `Space` (`keyup`) để ảnh nằm trong `<button class="quiz-option-btn">` mở Lightbox chính xác mà không kích hoạt nhầm đáp án. |
| **3. Đồng Bộ Nút Đóng Modal Desktop Lên `40px`** | Hoàn thành | Gỡ inline `style="width: 32px; height: 32px;"` khỏi toàn bộ 7 nút `.icon-btn.modal-close` trong `index.html`. Bổ sung `.modal-header .modal-close` `40x40px` (`min-width: 40px; min-height: 40px; flex-shrink: 0;`) ngoài `@media` trong `css/style.css` để thống nhất kích thước trên cả Desktop và Mobile. |
| **4. Tinh Chỉnh `prefers-reduced-motion` & Dọn Code Thừa** | Hoàn thành | Trong block `@media (prefers-reduced-motion: reduce)` duy nhất của `css/style.css`, miễn trừ thêm `:not(.btn-spinner)` (giữ xoay chậm `1.5s` rõ dấu hiệu đang xử lý) và giữ chuyển tiếp ngắn `120ms` cho `opacity` / `border-color` trên các thành phần tương tác. Gỡ `transition: filter 0.3s ease !important;` trên `.energy-wave-svg` (`css/style.css`) và xóa cờ `PRE_BLURRED_BG` không dùng trong `js/perf-config.js`. |
| **5. Kiểm Chứng & Tài Liệu** | Hoàn thành | Bổ sung **Test Suite 51** (11 assertions) trong `tests/test-runner.js`, tạo `docs/promt/promt2t.md` và `docs/progress/progress2t.md`, chạy `node tests/test-runner.js` và `node scripts/build.js` pass 100%. |

---

## 2. Kết Quả Kiểm Thử & Đóng Gói

### 2.1. Kiểm thử tự động (`node tests/test-runner.js`)
- Tổng số test case: **1,624 passed, 0 failed** (1,613 tests cũ bảo toàn 100% + **11 assertions mới** trong **Test Suite 51**).
- **Test Suite 51** kiểm chứng:
  + Gỡ `outline: none !important` trên range slider ở `css/theme.css` & `css/style.css`, và xác nhận rule `:focus-visible` với `--focus-ring` ở `PHASE 2T`.
  + 5 `.card-image-preview-thumb` trong `index.html`, output `App.renderCardImageHtml()`, và behavioral VM test cho `App._handleRoleButtonKey()` với `<img role="button">` trên `Enter`/`Space` + `stopPropagation()`.
  + Không còn inline `32px` trên `.modal-close` trong `index.html`, đồng bộ `40x40px` trong `css/style.css`.
  + Block `@media (prefers-reduced-motion: reduce)` miễn trừ `.btn-spinner` và giữ `120ms` cho `opacity`/`border-color`; `.energy-wave-svg` không còn `transition: filter`; `PERF_CONFIG` không còn `PRE_BLURRED_BG` trong khi 5 cờ hoạt động vẫn giữ nguyên.

### 2.2. Đóng gói sản phẩm (`node scripts/build.js`)
- Xác thực cú pháp toàn bộ core JS files (`node --check`): **100% Passed**.
- Đóng gói hoàn chỉnh **101 files** (`4.95 MB`) vào `dist/`, sẵn sàng PWA Offline.

---

## 3. Các Tệp Tin Đã Chỉnh Sửa & Bổ Sung
1. `css/theme.css`: gỡ `outline: none !important` ở rule range slider `.lofi-volume-slider` / `#view-settings input[type="range"]`.
2. `css/style.css`: gỡ `outline: none !important` và `outline: none` ở range slider; gỡ `transition: filter` trên `.energy-wave-svg`; tinh chỉnh `@media (prefers-reduced-motion: reduce)` (miễn trừ `.btn-spinner`, giữ `120ms` `opacity`/`border-color`); bổ sung `PHASE 2T` cho `input[type="range"]:focus-visible` và `.modal-header .modal-close` `40x40px`.
3. `index.html`: gắn `role="button" tabindex="0" aria-label="Phóng to ảnh"` cho 5 `.card-image-preview-thumb`; gỡ `style="width: 32px; height: 32px;"` khỏi 7 nút `.modal-close`.
4. `js/app.js`: bổ sung `role="button" tabindex="0" aria-label="Phóng to ảnh"` trong `renderCardImageHtml()` và gọi `stopPropagation()` trong `_handleRoleButtonKey()`.
5. `js/perf-config.js`: xóa cờ `PRE_BLURRED_BG` không sử dụng.
6. `tests/test-runner.js`: bổ sung **Test Suite 51** (11 assertions).
7. `docs/promt/promt2t.md` & `docs/progress/progress2t.md`: tài liệu đặc tả và tiến độ Wave 2t.
