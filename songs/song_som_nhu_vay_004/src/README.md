# Phổ nhạc Sớm như vậy

14 ảnh PNG do người dùng cung cấp tại `engine/queue/Somnhuvay/`, sao chép nguyên vẹn theo thứ tự số:

- `1.png` → `page_01.png`, …, `14.png` → `page_14.png`.
- SHA-256 từng ảnh nằm trong `song.js` → `source.sha256`.
- Ảnh không chứa tên người chuyển soạn, tempo hoặc số ô nhịp. Không suy đoán các thông tin này.

Đây là bản chép **cần đối chiếu**, dùng để luyện trên bàn phím 61 phím. Chưa xác nhận độ chính xác với bản MIDI hoặc bản thu gốc. Giữ các ô nhịp thiếu đầu/cuối theo ảnh; trường độ và dấu nối ở các bè chồng còn cần kiểm tra. Các đoạn luyện mang số ảnh, không phải tên đoạn hoặc số ô nhịp của bản gốc.

Các nốt trầm dưới C2 nâng một quãng tám để vừa bàn phím. Các nốt cùng tay cùng lúc dùng trường độ dài nhất của hợp âm; chưa biểu diễn riêng trường độ từng bè. 80 BPM là tốc độ luyện chọn tạm. Các MP3 là âm thanh dựng từ bản chép này, không phải bản thu chính thức.

`../transcription.json` chứa bản chép có thể sửa: mỗi dòng gồm số ảnh, hệ khuông, độ dài phách, bè phải, bè trái và các bè bổ sung. Dấu `+` là hợp âm, `~` là nối từ nốt trước, `r` là lặng, số sau `:` là trường độ phách đen. Cao độ ghi tường minh cả dấu hóa. `../transcription-review.json` liệt kê dấu nối chưa ghép được và phạm vi cao độ nguồn.

Sau khi sửa nốt, chạy từ gốc dự án:

```sh
node songs/song_som_nhu_vay_004/build.cjs
```

Lệnh tạo lại `song.js` và `score.js`. Nếu thay đổi nốt hoặc trường độ, dựng lại MP3 bằng Python có NumPy và ffmpeg trong PATH rồi chạy lại lệnh để cập nhật hash:

```sh
python songs/song_som_nhu_vay_004/render-audio.py
node songs/song_som_nhu_vay_004/build.cjs
```

Các công cụ này chỉ dùng để dựng dữ liệu; ứng dụng vẫn chạy bằng các file tĩnh đã tạo.
