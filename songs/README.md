# Dữ liệu bài đàn

Mỗi thư mục `song_<ten_bai>_<ma_so>` là một biến thể độc lập. Tên bài dùng chữ thường không dấu, nối bằng dấu gạch dưới. Mã số là chuỗi chữ số duy nhất trong catalog, giữ ổn định sau khi tạo bài. Nhiều biến thể cùng bài dùng chung `songSlug`.

```text
songs/
  catalog.js
  song_em_toi_003/
    src/                 Phổ nhạc gốc: PDF, PNG hoặc JPG
    song.js              Thông tin và cấu hình phiên bản
    score.js             Dữ liệu nốt đã chuẩn hóa
    audio/
      both.mp3
      right.mp3
      left.mp3
```

## Nạp dữ liệu

Các file JS chỉ đăng ký dữ liệu tĩnh, không tự phát nhạc hoặc tạo giao diện. Có thể nạp bằng thẻ `script` khi mở HTML trực tiếp qua `file://`, không cần `fetch` hay máy chủ. Sau khi nạp:

- `globalThis.PianoSongCatalog`: danh sách bài nhẹ cho trang điều hướng.
- `globalThis.PianoSongs[id].song`: thông tin phiên bản.
- `globalThis.PianoSongs[id].score`: dữ liệu nốt.

`song.js` và `score.js` có thể nạp theo bất kỳ thứ tự nào. Chỉ nạp dữ liệu của phiên bản được chọn. Mỗi mục catalog có `directory` tính từ thư mục gốc ứng dụng; `songFile`, `scoreFile` và các đường dẫn âm thanh trong `song.js` tính từ thư mục phiên bản.

Ví dụ tham chiếu từ `index.html` ở gốc dự án:

```html
<script src="songs/catalog.js"></script>
<script src="songs/song_em_toi_003/song.js"></script>
<script src="songs/song_em_toi_003/score.js"></script>
```

## song.js

| Trường | Ý nghĩa |
| --- | --- |
| `schemaVersion` | Phiên bản định dạng dữ liệu, hiện là 1 |
| `id`, `songSlug`, `title`, `artist`, `variant` | Định danh, nhóm bài, tiêu đề, nghệ sĩ và mô tả biến thể |
| `defaultBpm` | Tốc độ luyện mặc định |
| `measureRange` | `[ô đầu, ô cuối]`; `null` khi không biết |
| `durationBeats` | Độ dài toàn phiên bản, bao gồm các khoảng nghỉ |
| `sections` | Các đoạn có `id`, `label`, `startBeat`, `endBeat`, `startMeasure`, `endMeasure` |
| `practice` | Tay cần luyện và quy tắc chọn nốt; hiện `noteSelection: "highest"` |
| `keyboard`, `noteRange` | Phạm vi bàn phím 61 phím và phạm vi nốt thực tế của bài |
| `audio` | Những bản MP3 thực sự có, kèm đường dẫn và mốc đồng bộ |
| `source` | Thư mục `src/`, danh sách file, tình trạng nguồn và nguồn trích xuất |
| `review` | Trạng thái đối chiếu và các ghi chú chưa chắc chắn |
| `playback` | Tùy chọn riêng của bài, ví dụ chậm dần ở cuối; có thể không có |

`sections` bao gồm một đoạn `all`. Phạm vi phách tính theo `[startBeat, endBeat)`; phạm vi ô nhịp gồm cả ô đầu và ô cuối. Không suy ra độ dài đoạn từ nốt cuối vì đoạn có thể kết thúc bằng khoảng nghỉ. Một nốt có thể ngân qua ranh giới đoạn; bộ phát cần cắt khoảng phát theo đoạn đang chọn.

Trong `audio`, mỗi mục có `file`, `label`, `originalBpm`, `startBeat`, `startSeconds` và `sha256`. Hai trường mốc đồng bộ xác định phách nào ứng với giây nào của MP3. Khi bản thu có tempo cố định:

```text
audioSeconds = startSeconds + (beat - startBeat) * 60 / originalBpm
playbackRate = tempoLuyen / originalBpm
```

Không dùng công thức này cho bản thu có tempo thay đổi tự nhiên; trường hợp đó cần thêm các mốc đồng bộ. `originalBpm` của MP3 tách biệt với tốc độ luyện hiện tại. Tùy chọn chậm dần ở cuối của Em tôi mô tả lại công thức trong HTML gốc: hệ số tốc độ là `1 / (1 + 0.55 * tiến_độ_đoạn_chậm)`, từ phách 84 đến 108.

## score.js

Đối tượng gồm `schemaVersion`, `songId`, `timeUnit`, `durationBeats` và mảng `events` sắp xếp theo thời điểm bắt đầu:

```js
{
  startBeat: 0,
  durationBeats: 0.25,
  midi: [90],
  measure: 54,
  hand: "right"
}
```

- Thời gian tính bằng phách đen, bắt đầu từ 0 của phiên bản; giữ nguyên khoảng nghỉ đầu bài.
- `midi` là mảng số MIDI: một phần tử cho nốt đơn, nhiều phần tử cho hợp âm. C2–C7 tương ứng 36–96.
- `hand` là `right`, `left` hoặc `unspecified`. Không tự suy đoán tay khi nguồn không cung cấp.
- `measure` giữ số ô nhịp gốc trên sheet; dùng `null` nếu chưa xác định.
- `lyric` là lời gắn với sự kiện, chỉ có khi nguồn cung cấp.
- Không chuyển hợp âm thành nốt đơn trong dữ liệu gốc. Quy tắc luyện nốt cao nhất thuộc `song.practice`.

## Thêm bài qua giao diện

Chạy `npm start` ở thư mục gốc, mở `http://127.0.0.1:3000` và chọn **Thêm nhạc**. Tải PDF, ảnh, MIDI hoặc MusicXML, điền thông tin và bấm **Thêm vào hàng chờ**. Nguồn được lưu trong `/engine/queue`, chưa tạo thư mục bài ở bước này.

Bấm **Sinh dữ liệu** để gọi Codex CLI trên máy. Giao diện hiển thị log và các giai đoạn xử lý trực tiếp. Sau khi kiểm tra kết quả, server mới tạo subfolder bài, sao chép nguồn vào `src/`, ghi `song.js`, `score.js`, audio và cập nhật `catalog.js`. Xem hướng dẫn chạy và yêu cầu công cụ trong [README ứng dụng](../README.md).

## Quy ước khi thêm bài thủ công hoặc tạo dữ liệu bằng AI

1. Chọn mã số chưa có trong catalog, tạo thư mục phiên bản và `src/`.
2. Đặt phổ nhạc vào `src/`; đặt tên ảnh theo thứ tự trang như `page_01.png`, `page_02.png`. Giữ nguyên các file gốc.
3. AI đọc nguồn và tạo `song.js`, `score.js`; ghi những chỗ khó đọc vào `review.notes`, không tự xác nhận các nốt chưa rõ. Liệt kê đường dẫn tương đối như `src/sheet.pdf` trong `source.files`.
4. Kiểm tra nốt, hợp âm, tay chơi, trường độ, dấu lặng, số ô nhịp và các đoạn. Nếu chưa đối chiếu xong, dùng `review.status: "needs-review"`.
5. Tạo các bản nghe mẫu vào `audio/`, khai báo đúng loại âm thanh và mốc đồng bộ. Chỉ khai báo các file thực sự có; bài chưa có MP3 có thể dùng `audio: {}`.
6. Thêm mục vào `catalog.js`. Khi dùng giao diện, server thực hiện bước này sau khi dữ liệu do Codex tạo vượt qua kiểm tra. Các file dữ liệu tĩnh không tự chạy AI.

## Dữ liệu đã nhập từ HTML mẫu

| ID | Phiên bản | Số sự kiện | Độ dài phách |
| --- | --- | ---: | ---: |
| `song_bau_troi_moi_001` | Toàn bộ sheet, ô 1–38 | 185 | 152 |
| `song_bau_troi_moi_002` | Bản 46 nốt cũ | 46 | 29 |
| `song_em_toi_003` | Ô 54–80, hiệu chỉnh v3 | 389 | 108 |

Em tôi gồm 200 sự kiện tay phải và 189 sự kiện tay trái. Phách 212 của HTML gốc được đổi thành phách 0, giữ nguyên số ô nhịp 54–80. Bản đầy đủ Bầu trời mới giữ phách đầu có nốt ở vị trí 2. Bản 46 nốt cũ không có số ô nhịp xác định. BPM và các giới hạn chuyển soạn được ghi lại từ HTML mẫu, chưa được xác nhận lại bằng phổ nhạc gốc.

Ba biến thể nhập từ HTML mẫu chưa có PDF/PNG nguồn, vì vậy `source.files` của chúng đang rỗng và `source.status` là `missing`. File README trong từng `src/` chỉ hướng dẫn bổ sung, không phải phổ nhạc.

## Sớm như vậy · nguồn PNG

`song_som_nhu_vay_004` thêm bản luyện hai tay từ 14 ảnh người dùng cung cấp. Ảnh gốc giữ nguyên tại `src/page_01.png` đến `src/page_14.png`, kèm hash trong `song.js`. Bài có 1.042 sự kiện, 276,5 phách và 14 đoạn theo ảnh. Không gán số ô nhịp gốc vì ảnh không có thông tin đó.

Bản chép còn cần đối chiếu nhịp, cao độ và bè chồng; 80 BPM là tốc độ luyện chọn tạm. Nốt trầm dưới C2 nâng một quãng tám để vừa 61 phím. Âm thanh hai tay/tay phải/tay trái được dựng từ dữ liệu, không phải bản thu chính thức. Xem [ghi chú nguồn và cách sửa bản chép](song_som_nhu_vay_004/src/README.md).

Bộ mẫu tiếng đàn được trích riêng vào `assets/piano/bank.mp3`, với thông tin lấy mẫu trong `assets/piano/bank.js`. Bộ này chỉ phủ MIDI 60–89; `utils/piano-audio.js` hiện dùng âm tổng hợp và chưa kết nối với bộ mẫu. Các file HTML gốc được giữ để đối chiếu.
