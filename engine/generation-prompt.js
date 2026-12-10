const path = require('node:path');

module.exports = function generationPrompt(root, job, output) {
  return `Bạn là người chuyển phổ nhạc thành dữ liệu cho ứng dụng học piano local.
Thực hiện tác vụ đến khi có dữ liệu hợp lệ. Viết thông báo tiến trình bằng tiếng Việt khi bắt đầu đọc nguồn, chuyển nốt, tạo âm thanh và tự kiểm tra.
Chỉ ghi file trong thư mục output được chỉ định. Không sửa ứng dụng, catalog, nguồn gốc hoặc thư mục songs. Không gọi dịch vụ trả phí bổ sung, không gửi email, không tự chạy Codex khác.

YÊU CẦU NGƯỜI DÙNG
Tên: ${JSON.stringify(job.title)}
Nghệ sĩ: ${JSON.stringify(job.artist)}
Biến thể: ${JSON.stringify(job.variant)}
Ghi chú: ${JSON.stringify(job.notes)}

NGUỒN
${job.files.map(f => '- ' + path.join(root, 'engine', 'queue', job.id, 'files', f.storedName)).join('\n')}
Đọc các file từ đĩa. Ảnh PNG/JPG/WebP cũng được đính kèm nếu có. PDF: kiểm tra công cụ Python hiện có (ví dụ PyMuPDF), render trang thành ảnh trong output rồi dùng công cụ xem ảnh; không suy đoán nốt chỉ từ tên file. Nếu thiếu trình render, có thể cài PyMuPDF vào output/.tools bằng pip --target, hoặc dùng công cụ local khác; nếu không thể cài, báo lỗi rõ ràng. MIDI: ưu tiên đọc sự kiện, tempo map, duration và track bằng công cụ local; nếu cần có thể viết parser MIDI bằng Python stdlib. MusicXML: đọc ký âm trực tiếp, bao gồm hợp âm, dấu lặng, nối và chuyển giọng. File âm thanh chỉ là nguồn bổ trợ, không tự cho rằng đã chuyển đúng toàn bộ nốt khi không có khả năng phân tích.
Nếu nhiều nguồn mâu thuẫn, nêu rõ cách chọn trong review.notes. Không bịa dữ liệu để hoàn thành. Nếu không đọc được nguồn, báo rõ lý do và không tạo result.json giả.

THAM KHẢO ĐỊNH DẠNG (chỉ đọc)
${path.join(root, 'songs', 'README.md')}
${path.join(root, 'songs', 'song_em_toi_003', 'song.js')}
${path.join(root, 'songs', 'song_em_toi_003', 'score.js')}

ĐẦU RA
Thư mục: ${output}
Ghi ${path.join(output, 'result.json')} dưới dạng JSON thuần, với hai đối tượng song và score. Server sẽ tự gán id ${job.songId}, sao chép nguồn vào src/, tạo JS đăng ký dữ liệu và cập nhật catalog sau khi kiểm tra.
song gồm: title, artist, variant, defaultBpm, measureRange (hoặc null), sections, practice, audio, review.
sections chứa id, label, startBeat, endBeat (exclusive), startMeasure, endMeasure; bắt buộc có id all phủ toàn bài.
practice: {hand: "right"|"left"|"unspecified", noteSelection: "highest", timeLimit: false}.
score gồm: durationBeats > 0, events là mảng không rỗng sắp xếp theo startBeat.
Mỗi event: {startBeat: số >= 0, durationBeats: số > 0, midi: mảng cao độ MIDI nguyên 0–127, measure: số ô nhịp hoặc null, hand: "right"|"left"|"unspecified", lyric?: chuỗi}.
Mốc phách 0 là đầu phiên bản, giữ khoảng nghỉ và toàn bộ độ dài, hợp âm, tay trái/phải khi nguồn cho phép. Với nhiều tempo, dữ liệu phách phải được tính qua tempo map, không lấy giây nhân một BPM duy nhất. Nốt ngoài phạm vi 61 phím C2–C7 cần ghi chú, không tự đổi cao độ để vừa bàn phím.
Nếu đủ công cụ, tạo MP3 hoặc WAV piano trong output/audio/, khai báo song.audio (both/right/left/full/melody theo file thực sự có). Mỗi track: {label, file: "audio/ten_file.wav", originalBpm, startBeat: 0, startSeconds: 0}. Bản nghe tổng hợp ở tempo cố định theo defaultBpm để đồng bộ. Có thể dùng ffmpeg, bộ mẫu ${path.join(root, 'assets', 'piano', 'bank.mp3')} với manifest bank.js (chỉ MIDI60–89), SoundFont local nếu có, hoặc bộ tổng hợp local; không tải thứ ngoài khi không cần thiết. Nếu chưa tạo được âm thanh, audio: {} và ghi chú; bộ phát app có thể dùng nốt tổng hợp.
review: {status: "needs-review" hoặc "reviewed", notes: mảng chuỗi}. Dùng needs-review nếu còn phần chưa đối chiếu; nêu vị trí khó đọc, nhịp điệu chưa chắc chắn và nguồn được dùng. Không khẳng định reviewed khi chỉ đoán.
Cuối cùng tự kiểm tra tổng thời lượng, tất cả trường bắt buộc, tồn tại của file audio, các đoạn và nốt không vượt durationBeats; báo tóm tắt ngắn bằng tiếng Việt.`;
};
