# ĐẶC TẢ YÊU CẦU ĐỢT 2T (`docs/promt/promt2t.md`)
> **Nhánh thực hiện**: `fix/audit-final-polish` (tách từ `main`)  
> **Nguồn kiểm toán**: Tiếp nối Wave 2s từ báo cáo `/impeccable audit`  
> **Phạm vi**: `css/style.css`, `css/theme.css`, `index.html`, `js/app.js`, `js/perf-config.js`, `tests/test-runner.js`, `docs/promt/promt2t.md`, `docs/progress/progress2t.md`

---

## Mục Tiêu Tổng Quan
Thực hiện **Wave 2t** xử lý gọn 5 điểm polish cuối cùng từ báo cáo `/impeccable audit`, giữ nguyên kiến trúc CSS hiện hành (**không đại phẫu `@layer` hay xóa hàng loạt `!important`**) nhằm bảo toàn toàn bộ giao diện Desktop/Mobile và các test đã nghiệm thu.

---

## Danh Sách Hạng Mục & Giải Pháp Kỹ Thuật

### 1. Focus Ring P1 cho Range Slider (`css/style.css`, `css/theme.css`)
- Gỡ `outline: none !important` đang đè mất vòng focus trên thanh kéo ở `css/style.css` (`#theme-energy-slider`, `#view-settings input[type="range"]`, v.v.) và `css/theme.css` (`.lofi-volume-slider`, `#view-settings input[type="range"]`).
- Bổ sung rule `:focus-visible` có độ ưu tiên tương ứng ở cuối `css/style.css` để đảm bảo mọi `input[type="range"]:focus-visible` (bao gồm `#theme-energy-slider`, `#lofi-volume-slider`, `#setting-lofi-volume` và các slider trong `#view-settings`) luôn hiển thị rõ `outline` và `box-shadow: var(--focus-ring, ...)` khi điều hướng bằng bàn phím.

### 2. Mở Lightbox Phóng To Ảnh Bằng Bàn Phím (`index.html`, `js/app.js`)
- Gắn `role="button" tabindex="0" aria-label="Phóng to ảnh"` cho 5 ảnh `.card-image-preview-thumb` trong modal sửa câu hỏi (`index.html`) và ảnh preview động trong `App.renderCardImageHtml()` (`js/app.js`).
- Cập nhật `App._handleRoleButtonKey(e)` gọi thêm `stopPropagation()` khi kích hoạt `Enter` (`keydown`) / `Space` (`keyup`) để ảnh đặt trong `<button class="quiz-option-btn">` mở Lightbox chính xác mà không kích hoạt nhầm nút đáp án bao ngoài.

### 3. Đồng Bộ Nút Đóng Modal Desktop Lên `40px` (`index.html`, `css/style.css`)
- Gỡ inline `style="width: 32px; height: 32px;"` khỏi 7 nút `.icon-btn.modal-close` trong `index.html`.
- Bổ sung kích thước chuẩn `.modal-header .modal-close` `40x40px` ngoài `@media` trong `css/style.css` để đồng nhất target size `40x40px` trên cả Desktop và Mobile.

### 4. Tinh Chỉnh `prefers-reduced-motion` & Dọn Code Thừa (`css/style.css`, `js/perf-config.js`)
- Trong block `@media (prefers-reduced-motion: reduce)` duy nhất của `css/style.css`, miễn trừ thêm `.btn-spinner` (giữ nhịp xoay chậm `1.5s` rõ trạng thái loading) và giữ nguyên chuyển tiếp `opacity` / `border-color` ngắn (`120ms`) cho các thành phần tương tác thay vì cắt cứng `0.01ms !important` trên mọi thuộc tính.
- Bỏ `transition: filter 0.3s ease !important;` trên `.energy-wave-svg` (`css/style.css`) và xóa cờ `PRE_BLURRED_BG` không sử dụng trong `js/perf-config.js`.

### 5. Kiểm Chứng, Tài Liệu & Phát Hành
- Bổ sung **Test Suite 51** trong `tests/test-runner.js` kiểm tra toàn bộ 4 hạng mục kỹ thuật trên.
- Tạo cặp tài liệu **Wave 2t** (`docs/promt/promt2t.md` và `docs/progress/progress2t.md`).
- Chạy `node tests/test-runner.js` và `node scripts/build.js` đạt 100%, commit trên nhánh `fix/audit-final-polish`, merge thẳng vào `main` và push lên GitHub.
