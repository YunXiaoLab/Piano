# Piano Lab — ứng dụng local

## Host trên GitHub Pages

Phần thư viện, chi tiết bài, học đàn, nghe mẫu và piano tự do chạy được hoàn toàn bằng file tĩnh. Bản trên GitHub Pages tự đọc `songs/catalog.js`, `song.js`, `score.js` và file âm thanh; không gọi API local hay Codex. Mục thêm nhạc và hàng chờ chỉ hiện khi chạy server local. Tiến trình luyện vẫn được lưu trên trình duyệt.

Với repository `YunXiaoLab/Piano` và workflow `.github/workflows/static.yml` đang upload thư mục `.`:

1. Vào repository → **Settings → Pages**.
2. Trong **Build and deployment → Source**, chọn **GitHub Actions**.
3. Đưa các thay đổi lên `main`; workflow đã có sẽ tự chạy. Hoặc vào **Actions → Deploy static content to Pages → Run workflow** sau khi code mới đã lên GitHub.
4. Sau khi job deploy thành công, mở **https://yunxiaolab.github.io/Piano/**.

Không cần `npm start`, cài package hoặc build cho bản Pages. Workflow hiện có có thể giữ nguyên. Các đường dẫn frontend được tính tương đối với thư mục ứng dụng để hoạt động đúng dưới `/Piano/` hoặc domain riêng. Khi đổi catalog/nốt/audio, commit các file trong `songs/` rồi push lên `main` để deploy lại.

Có thể xem hướng dẫn chính thức tại [GitHub Pages với workflow tùy chỉnh](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

## Chạy ứng dụng

Cần Node.js 20 trở lên và Codex CLI đã đăng nhập trên máy. Không có dependency npm phải cài thêm.

```powershell
codex login status
npm start
```

Mở **http://127.0.0.1:3000**. Server chỉ lắng nghe trên máy local. Muốn đổi cổng: đặt biến `PORT` trước khi chạy. Nếu Codex không có trong PATH, đặt `CODEX_BIN` thành đường dẫn đầy đủ tới executable, ví dụ:

```powershell
$env:CODEX_BIN = 'C:\duong-dan\codex.exe'
npm start
```

Giao diện và dữ liệu chạy trên máy; tác vụ AI sử dụng kết nối và tài khoản của Codex CLI. Trình duyệt không cần nhập API key.

## Thêm nhạc

1. Mở **Thêm nhạc**, kéo thả hoặc chọn PDF, PNG/JPG/WebP, MIDI, MusicXML hoặc file âm thanh bổ trợ. Có thể thêm nhiều file cho cùng một phiên bản.
2. Điền tên, nghệ sĩ, phiên bản và yêu cầu chuyển soạn nếu có.
3. Bấm **Thêm vào hàng chờ**. Server lưu bản ghi và file vào `engine/queue/<id>/`; giao diện hiển thị tiến độ tải từng file rồi xác nhận đã thêm. Chưa gọi AI ở bước này.
4. Chọn bản ghi, bấm **Sinh dữ liệu**. Hoặc dùng **Sinh tất cả bài đang chờ** để xử lý lần lượt.
5. Theo dõi các mốc và log hoạt động trực tiếp. Không dùng phần trăm giả cho tiến trình AI. Có thể tắt tự cuộn để đọc log cũ, chuyển tab, đóng/mở lại trình duyệt mà không dừng worker.
6. Khi Codex trả kết quả, server kiểm tra dữ liệu, sao chép nguồn sang `songs/<id>/src/`, tạo `song.js`, `score.js`, sao chép audio nếu có và cập nhật catalog. Bài xuất hiện trong **Thư viện** để xem dữ liệu nguồn, nghe bản mẫu và đọc ghi chú đối chiếu.

File tối đa 128 MB, tối đa 50 file và tổng 512 MB mỗi bài. File được truyền dạng binary theo luồng; không chuyển base64 trong trình duyệt.

## Thư viện và trang học đàn

Ứng dụng mở ở **Thư viện**. Tìm theo tên bài/nghệ sĩ/phiên bản; lọc các bài đã luyện gần đây hoặc cần đối chiếu. Nút **Chi tiết** mở thông tin, bản nghe và ghi chú nguồn; **Luyện bài** mở trang học. Bài đã luyện có nút **Tiếp tục** và tiến độ của đoạn gần nhất. Nút **Piano tự do** mở đàn mà không cần chọn bài.

Trang học nạp các component riêng trong `client/presentation/`: thông tin bài, chọn đoạn/tay luyện, điều khiển nghe, cài đặt, trạng thái và bàn phím. Có thể chọn đoạn, luyện đầy đủ các phím của mỗi hợp âm theo tay đã chọn; chọn **Hai tay** khi bài có dữ liệu cả tay trái và tay phải, nghe toàn bài/riêng tay, tạm dừng, tiếp tục, kéo vị trí nghe và lặp đoạn. Tay nào chưa có dữ liệu sẽ không xuất hiện như một lựa chọn luyện.

Bản nghe sử dụng MP3/WAV khi có; nếu bài chưa có audio hoặc file không mở được, bộ phát dùng dữ liệu nốt tổng hợp trên máy. Nút chậm dần cuối bài chỉ xuất hiện khi phiên bản có cấu hình tương ứng. Âm thanh và bàn phím hiển thị đúng/sai, nốt cần đánh và nốt đang phát. Đổi trang dừng âm thanh; khi chuyển tab trình duyệt, bản nghe được tạm dừng.

Phím máy tính theo thứ tự bán cung: **A W S E D F T G Y H U J K O L P ; '**, mặc định C4–F5. Dùng **[ / ]** hoặc **−8 / +8** để chuyển quãng tám; khi bật gợi ý, bàn phím tự đưa nốt cần luyện vào vùng nhìn thấy và phạm vi phím máy tính. Chuột và cảm ứng hỗ trợ nhấn nhiều phím. Có thể tắt gợi ý, ẩn tên nốt hoặc kéo thanh ngang dưới đàn.

Điểm đúng/sai và vị trí luyện được lưu bằng localStorage trên trình duyệt. Bật **Nhắc giữ nốt** trong cài đặt luyện để xem vệt sáng lan trực tiếp từ đầu xuống cuối phím đàn đang giữ. Nhấn đúng nốt, giữ đến khi màu sáng phủ đầy phím và chữ **Thả** hiện ngay trên phím, rồi thả để sang nốt tiếp. Khi nghe mẫu, vệt sáng cũng tự lan trên từng phím đang phát theo trường độ; tạm dừng sẽ giữ nguyên vị trí hiệu ứng. Mỗi phím của hợp âm có tiến độ giữ riêng; các nốt cùng thời điểm được nhắc đồng thời. Có thể giữ nốt dài và đánh tiếp các nốt khác khi đến thời điểm của chúng. Thời gian tính theo trường độ và BPM hiện tại; thả sớm chỉ tính sai và nhắc lại phím đó, các phím khác vẫn tiếp tục. Chuyển tab, đổi đoạn hoặc ngắt thao tác sẽ hủy lần giữ đang dở mà không tính điểm. Tắt tùy chọn này để luyện cao độ mà không kiểm tra thời gian giữ. Tiến trình luyện hợp âm lưu cả những phím đã hoàn thành trong một cụm; phiên lưu cũ từ chế độ một phím sẽ bắt đầu lại để tránh bỏ sót nốt. Nốt ngân qua đầu/cuối đoạn được cắt đúng phạm vi phát và nhắc giữ; dữ liệu gốc không thay đổi. Trong phần nguồn, chọn file để xem PDF/ảnh trực tiếp hoặc mở nguồn ở tab mới. Các URL `#library`, `#import`, `#queue`, `#practice/<id>` và `#practice/free` hỗ trợ mở trực tiếp và nút quay lại của trình duyệt.

### Dùng trên điện thoại

Giao diện thu về một cột, tăng kích thước nút và ô nhập, đặt bàn phím ngay sau trạng thái luyện rồi mới đến cài đặt. Khi xoay ngang, phần đầu trang học được thu gọn. Chỉ vùng bàn phím, dãy nốt và nhật ký có thể cuộn riêng; trang không cần kéo ngang để xem các nút điều khiển.

Khi bật **Gợi ý phím**, đàn tự đưa nốt ở xa hoặc sát mép về vùng giữa. Các nốt gần nhau giữ nguyên vị trí để tránh giật đàn liên tục. Nếu đang giữ một hay nhiều phím, đàn chờ thả hết rồi mới dịch. Bàn phím cũng tính lại vị trí sau khi xoay điện thoại. Có thể vuốt ngang, kéo thanh dưới đàn hoặc bấm **Về nốt gợi ý** để quay lại sau khi xem phím khác. Tắt gợi ý sẽ dừng tự dịch trong chế độ luyện.

Để mở từ điện thoại cùng Wi-Fi với máy chạy ứng dụng:

```powershell
$env:HOST = '0.0.0.0'
npm start
```

Trên điện thoại, vào `http://<IP-máy-tính>:3000` thay cho `127.0.0.1`. Mặc định server vẫn chỉ lắng nghe trên `127.0.0.1` nếu không đặt `HOST`.

Mỗi lúc có một worker Codex. Các tác vụ đã bấm sinh sẽ chờ theo thứ tự thêm vào hàng chờ. Các lần chạy lại có thư mục output riêng, không dùng lại kết quả cũ. Nút **Hủy tác vụ** dừng cây tiến trình đang chạy và giữ lại nguồn, log. Nếu server dừng giữa chừng, tác vụ được đánh dấu gián đoạn khi khởi động lại để người dùng sinh lại.

## Công cụ đọc phổ nhạc

Ảnh được gửi trực tiếp cho Codex CLI cùng đường dẫn nguồn. MIDI và MusicXML được đọc bằng công cụ local. Để render PDF, nên có PyMuPDF:

```powershell
python -m pip install pymupdf
```

Prompt cũng hướng dẫn Codex kiểm tra công cụ hiện có và có thể cài trình render vào thư mục output của lần chạy nếu thiếu. Nếu môi trường không cho cài hoặc đọc nguồn thất bại, tác vụ báo lỗi thay vì tạo nốt giả. Chất lượng chuyển phổ cần đối chiếu; ghi chú của AI được giữ trong `review`. Audio không phải đầu ra bắt buộc: nếu chưa tạo được, bài vẫn có thể được nhập với `audio: {}`.

## Tổ chức mã

```text
index.html, client/       Giao diện tải file, hàng chờ, tiến trình và thư viện
engine/index.js          HTTP local, upload streaming, SSE, API và static files
engine/queue.js          Lưu job, worker Codex, retry, cancel và log
engine/generation-prompt.js  Hướng dẫn Codex tạo dữ liệu từ nguồn
engine/song-data.js      Kiểm tra dữ liệu và xuất bản vào thư viện
engine/queue/            Nguồn tải lên, trạng thái và log từng tác vụ
songs/                   Catalog và các phiên bản bài đàn
client/presentation/     Các component trang học đàn đã tách riêng
utils/                   Bàn phím và bộ phát tiếng dùng chung
```

Ứng dụng gọi `codex exec --json --sandbox workspace-write` với prompt qua stdin và theo dõi sự kiện JSONL. CLI dùng cấu hình model và đăng nhập sẵn có của người dùng. Tham khảo [tài liệu chế độ non-interactive của Codex](https://developers.openai.com/codex/noninteractive/).

## Kiểm thử

```powershell
npm test
```

Bộ kiểm thử nhập bài dùng fixture JSONL trong worker thread, không gọi AI thật hoặc tiêu thụ tài khoản. Kiểm tra upload, log SSE, xử lý tuần tự, retry, cancel, phục hồi trạng thái và không xuất bản dữ liệu sai. Bộ kiểm thử học đàn kiểm tra nốt hợp âm, cắt đoạn, luyện theo tay, lưu/khôi phục, phát nốt/MP3, đổi tempo, pause/resume, seek, loop và fallback khi audio lỗi. Trong môi trường chặn việc test runner tạo subprocess, dùng:

```powershell
node --test --test-isolation=none tests/*.test.js
```

File HTML mẫu gốc và ba phiên bản đã nhập được giữ nguyên để đối chiếu.
