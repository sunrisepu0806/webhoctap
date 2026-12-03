# Hướng dẫn sử dụng Mác Ơi Cứu Em

Web chạy hoàn toàn trên trình duyệt: miễn phí, không cần đăng nhập, không cần máy chủ.

## Các file trong thư mục

| File | Dùng để |
|---|---|
| `index.html`, `style.css`, `app.js` | Giao diện và cách hoạt động của web (không cần sửa) |
| `mon-hoc.csv` | **Danh sách môn**: cột `TenMon` (tên hiện trên web) và `File` (file câu hỏi của môn) |
| `cau-hoi-pldc.csv` | Ngân hàng câu hỏi Pháp luật đại cương |
| `cau-hoi-triet.csv` | Ngân hàng câu hỏi Triết học Mác - Lênin |
| `cau-hoi-ktct.csv`, `cau-hoi-cnxhkh.csv`, `cau-hoi-lsd.csv`, `cau-hoi-tthcm.csv` | Ngân hàng câu hỏi Kinh tế chính trị, CNXHKH, Lịch sử Đảng, Tư tưởng Hồ Chí Minh |
| `tai-lieu.csv` | Danh sách trang **Tài liệu**: cột `Mon`, `Ten`, `MoTa`, `Link` |
| `de-thi.csv` | Danh sách **Đề thi các năm** (cùng các cột như trên) |

**Thêm tài liệu / đề thi:** mỗi tài liệu là một dòng. Nên để file trên Google Drive (thư mục **Mác Ơi Cứu Em - Tài liệu**, đã bật chia sẻ “Bất kỳ ai có đường liên kết”) cho web nhẹ: tải file vào thư mục đó, bấm *Chia sẻ → Sao chép đường liên kết*, dán vào cột `Link` rồi thêm `#.pdf` hoặc `#.docx` vào cuối link để web hiện đúng nhãn PDF/Word (ví dụ `https://drive.google.com/file/d/…/view?usp=sharing#.pdf`). Cũng có thể để file trong thư mục web (ví dụ `tai-lieu/de-cuong.pdf`). Web tự nhóm theo môn.

**Sửa lời chào / số tài khoản:** nằm trong `index.html`, phần `<!-- Thông báo chào mừng -->`.

**Thêm môn mới:** tạo file câu hỏi mới theo mẫu bên dưới (ví dụ `cau-hoi-ktct.csv`), rồi thêm một dòng vào `mon-hoc.csv`, ví dụ `Kinh tế chính trị,cau-hoi-ktct.csv`.

## Sửa câu hỏi bằng trang quản lý (dễ nhất)

Trang quản lý nằm ở địa chỉ ẩn `quan-ly-ed9b4a2b.html` (ví dụ `https://<ten-tai-khoan>.github.io/webhoctap/quan-ly-ed9b4a2b.html`). Web học không có nút nào dẫn tới, Google cũng không ghi nhận trang này. Vào phải đăng nhập bằng tài khoản và mật khẩu quản lý (mật khẩu không ghi trong file nào, chỉ lưu dạng mã băm).

**Kết nối GitHub (làm một lần):** sau khi đăng nhập, bấm **Kết nối GitHub**, điền tên tài khoản GitHub, tên repository và mã truy cập (cách lấy mã có ghi trong hộp đó). Mã được khoá bằng mật khẩu quản lý rồi cất thành file `admin-key.txt` trên repository, nên lần sau đăng nhập ở máy nào cũng tự kết nối. Không có mật khẩu thì file đó vô dụng.

1. Đăng nhập. Tick **Ghi nhớ đăng nhập** nếu là máy riêng (không tick thì đóng trình duyệt là tự đăng xuất).
2. Chọn **Môn**, gõ số câu hoặc vài chữ trong câu vào ô **Tìm câu** (không cần gõ dấu).
3. Bấm vào câu ở danh sách, sửa nội dung; bấm vòng tròn cạnh A/B/C/D để đổi **đáp án đúng**. Câu đã sửa có chấm cam.
4. Bấm **Lưu lên GitHub**, 1–2 phút sau web học cập nhật. (Hoặc **Tải file CSV về máy** để giữ một bản.)
5. Dùng xong trên máy lạ thì bấm **Đăng xuất**.

**Đổi mật khẩu:** nhờ Claude tạo mật khẩu mới (sửa phần `AUTH` trong `admin.js`), rồi đăng nhập và bấm **Đổi kết nối** để khoá lại mã GitHub bằng mật khẩu mới.

**Khi người học báo đáp án sai:** web đảo thứ tự phương án, nên chữ “B” họ thấy có thể khác chữ B trong file. Nhờ họ gửi nội dung câu hỏi và nội dung đáp án đúng, rồi tìm câu đó trong trang admin.

## 1. Sửa câu hỏi bằng Excel

Mở file câu hỏi của môn (ví dụ `cau-hoi-pldc.csv`) bằng Excel. Mỗi dòng là một câu hỏi, với các cột:

| Cột | Ý nghĩa | Bắt buộc |
|---|---|---|
| STT | Số thứ tự | Không |
| ChuDe | Chủ đề / chương, để lọc khi học | Không |
| CauHoi | Nội dung câu hỏi | **Có** |
| A, B, C, D | Các phương án (có thể thêm cột E, F; để trống C/D nếu câu chỉ có 2 phương án) | **Ít nhất A và B** |
| DapAn | Chữ cái của đáp án đúng: A, B, C hoặc D | **Có** |
| GiaiThich | Lời giải thích hiện ra sau khi trả lời | Không |

**Khi lưu:** chọn *File → Save As* → kiểu file **CSV UTF-8 (Comma delimited) (\*.csv)**, giữ nguyên tên file.
(Nếu lưu kiểu CSV thường, chữ tiếng Việt có thể bị lỗi.)

Web tự đọc được cả file dùng dấu phẩy `,` hoặc chấm phẩy `;`. Dòng nào thiếu đáp án hoặc đáp án sai cột sẽ bị bỏ qua, và web sẽ báo dòng đó trên trang chủ.

> Muốn thử nhanh một file khác (CSV hoặc .xlsx) mà không thay file chính: ở trang chủ mở mục **“Dùng file câu hỏi khác”** và chọn file. File đó chỉ dùng tạm trên máy bạn.

## 2. Hai chế độ học

- **Ôn luyện**: hiện đáp án và giải thích ngay sau mỗi câu. Câu trả lời sai sẽ quay lại sau vài câu, và phải trả lời **đúng 2 lần liên tiếp** mới tính là thuộc. Tiến độ “đã thuộc” lưu trong trình duyệt của máy đang dùng; bấm **Học lại từ đầu** để xoá.
- **Thi thử**: chọn số câu và số phút, đề được lấy ngẫu nhiên, thứ tự phương án cũng bị đảo. Nộp bài (hoặc hết giờ) mới biết điểm, có xem lại từng câu và nút **Ôn lại các câu sai**.

Phím tắt: bấm `1`–`4` (hoặc `A`–`D`) để chọn, `Enter` để sang câu tiếp.

## 3. Xem thử trên máy

Nhấp đúp `index.html` sẽ mở được web, nhưng trình duyệt **không cho tự đọc** các file `.csv`; khi đó dùng mục “Dùng file câu hỏi khác” để chọn file. Đưa lên GitHub Pages (bên dưới) thì web tự đọc file, không cần làm vậy.

## 4. Đưa web lên mạng miễn phí bằng GitHub Pages

1. Tạo tài khoản tại <https://github.com> (miễn phí).
2. Bấm **+** (góc trên phải) → **New repository**. Đặt tên, ví dụ `webhoctap`, chọn **Public**, bấm **Create repository**.
3. Trong trang repository vừa tạo, bấm **uploading an existing file** (hoặc *Add file → Upload files*).
4. Kéo thả các file `index.html`, `style.css`, `app.js`, `quan-ly-ed9b4a2b.html`, `admin.css`, `admin.js`, `mon-hoc.csv`, `tai-lieu.csv`, `de-thi.csv` và mọi file `cau-hoi-….csv` cùng thư mục `img/` (ảnh mã QR) vào (thư mục `tai-lieu/` không cần, vì tài liệu đã nằm trên Google Drive), rồi bấm **Commit changes**.
5. Vào **Settings → Pages**. Ở mục *Build and deployment*, chọn *Source: Deploy from a branch*, *Branch: `main`*, thư mục `/ (root)`, bấm **Save**.
6. Đợi 1–2 phút, tải lại trang Settings → Pages sẽ thấy địa chỉ web dạng
   `https://<ten-tai-khoan>.github.io/webhoctap/`. Gửi địa chỉ này cho người học.

**Cập nhật câu hỏi sau này:** sửa file câu hỏi trên máy → vào repository → *Add file → Upload files* → kéo file mới vào → **Commit changes**. Sau 1–2 phút web có câu hỏi mới (nếu chưa thấy, bấm Ctrl + F5).

Lưu ý: repository Public nghĩa là ai có đường dẫn đều xem được cả file câu hỏi và đáp án.

## 5. Khi có bộ câu hỏi thật

Đưa file câu hỏi (Word, Excel, PDF…) cho Claude trong thư mục này và nhờ chuyển sang đúng mẫu ở trên, rồi thêm môn vào `mon-hoc.csv`.
