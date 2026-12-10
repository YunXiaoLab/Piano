// Thông tin bài và cấu hình phiên bản.
globalThis.PianoSongs ??= Object.create(null);
globalThis.PianoSongs["song_bau_troi_moi_001"] ??= {};
globalThis.PianoSongs["song_bau_troi_moi_001"].song = {
  "schemaVersion": 1,
  "id": "song_bau_troi_moi_001",
  "songSlug": "bau_troi_moi",
  "title": "Bầu trời mới",
  "artist": "Da LAB ft. Minh Tốc & Lam",
  "variant": "Toàn bộ sheet · 38 ô nhịp",
  "defaultBpm": 91,
  "measureRange": [
    1,
    38
  ],
  "durationBeats": 152,
  "scoreFile": "score.js",
  "sections": [
    {
      "id": "all",
      "label": "Toàn bộ bản sheet (ô 1–38)",
      "startMeasure": 1,
      "endMeasure": 38,
      "startBeat": 0,
      "endBeat": 152
    },
    {
      "id": "intro",
      "label": "01 · Nhạc dạo (ô 1–5)",
      "startMeasure": 1,
      "endMeasure": 5,
      "startBeat": 0,
      "endBeat": 20
    },
    {
      "id": "verse",
      "label": "02 · Đoạn hát đầu (ô 6–13)",
      "startMeasure": 6,
      "endMeasure": 13,
      "startBeat": 20,
      "endBeat": 52
    },
    {
      "id": "part3",
      "label": "03 · Đoạn tiếp (ô 14–21)",
      "startMeasure": 14,
      "endMeasure": 21,
      "startBeat": 52,
      "endBeat": 84
    },
    {
      "id": "part4",
      "label": "04 · Đoạn tiếp (ô 22–27)",
      "startMeasure": 22,
      "endMeasure": 27,
      "startBeat": 84,
      "endBeat": 108
    },
    {
      "id": "part5",
      "label": "05 · Điệp đoạn (ô 28–35)",
      "startMeasure": 28,
      "endMeasure": 35,
      "startBeat": 108,
      "endBeat": 140
    },
    {
      "id": "outro",
      "label": "06 · Kết (ô 36–38)",
      "startMeasure": 36,
      "endMeasure": 38,
      "startBeat": 140,
      "endBeat": 152
    }
  ],
  "practice": {
    "hand": "unspecified",
    "noteSelection": "highest",
    "timeLimit": false
  },
  "keyboard": {
    "minMidi": 36,
    "maxMidi": 96
  },
  "noteRange": {
    "minMidi": 62,
    "maxMidi": 89
  },
  "audio": {
    "full": {
      "label": "Bản đầy đủ",
      "file": "audio/full.mp3",
      "originalBpm": 91,
      "startBeat": 0,
      "startSeconds": 0,
      "sha256": "7ebb7a39ddd8bd745ca755e828516c58b59726b29a1e848df5fff1ad421a6708"
    },
    "melody": {
      "label": "Chỉ giai điệu",
      "file": "audio/melody.mp3",
      "originalBpm": 91,
      "startBeat": 0,
      "startSeconds": 0,
      "sha256": "cff916b765de28f171c327d74778e42d4bf181e79592ee244dd0687f43b401b6"
    }
  },
  "source": {
    "directory": "src/",
    "files": [],
    "status": "missing",
    "importedFrom": "Piano_Bau_Troi_Moi_Full_Keyboard_Fixed.html",
    "originalBeatOrigin": 0
  },
  "review": {
    "status": "needs-review",
    "notes": [
      "Chuyển ký âm thủ công từ sheet PDF TruongCa được mô tả trong HTML gốc; chưa có file sheet trong src/.",
      "Dữ liệu full không phân biệt tay trái/tay phải; giữ nguyên các nốt đồng thời.",
      "Bản nghe giữ các nốt trong sheet, không phải toàn bộ bản phối phòng thu."
    ]
  }
};
