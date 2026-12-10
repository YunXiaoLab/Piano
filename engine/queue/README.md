# Hàng chờ nhập bài

Mỗi lần thêm bài trên giao diện tạo một thư mục bên trong `engine/queue/`:

```text
q_<mã_số>/
  job.json                  Thông tin bài, danh sách file và trạng thái
  files/                    Các file nguồn đã tải hoàn tất
  events.jsonl              Lịch sử hoạt động, được gửi trực tiếp lên giao diện
  attempt_1/
    prompt.txt              Yêu cầu đã truyền cho Codex
    command.json            Executable và các đối số đã dùng
    codex.jsonl             Sự kiện thô từ stdout của CLI
    stderr.log              Thông báo của CLI
    output/
      result.json           Dữ liệu do Codex tạo, chờ server kiểm tra
      audio/                Âm thanh do Codex tạo, nếu có
```

Trạng thái bình thường: `uploading → queued → scheduled → running → validating → completed`. Các trạng thái khác: `failed`, `cancelled`, `interrupted`.

- Upload hoàn tất mới chuyển sang `queued`; chỉ bấm sinh mới chạy CLI.
- Mỗi lần sinh lại tạo `attempt_2`, `attempt_3`…; giữ log và nguồn cũ.
- Dữ liệu chỉ được thêm vào catalog sau khi qua kiểm tra cấu trúc, nốt, thời lượng và file audio khai báo.
- PDF, ảnh hoặc MIDI gốc được sao chép vào `songs/<id>/src/` khi xuất bản thành công; bản gốc trong hàng chờ được giữ lại.
- Làm mới trang sẽ lấy lại trạng thái và tối đa 300 dòng hoạt động gần nhất. Log đầy đủ vẫn ở đĩa.
- Khi server khởi động lại, tác vụ đang chạy được đánh dấu gián đoạn; tác vụ đã lên lịch trở về hàng chờ, không tự chạy AI lại.
