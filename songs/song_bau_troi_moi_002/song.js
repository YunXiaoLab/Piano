// Thông tin bài và cấu hình phiên bản.
globalThis.PianoSongs ??= Object.create(null);
globalThis.PianoSongs["song_bau_troi_moi_002"] ??= {};
globalThis.PianoSongs["song_bau_troi_moi_002"].song = {
  "schemaVersion": 1,
  "id": "song_bau_troi_moi_002",
  "songSlug": "bau_troi_moi",
  "title": "Bầu trời mới",
  "artist": "Da LAB ft. Minh Tốc & Lam",
  "variant": "4 câu đầu · bản 46 nốt cũ",
  "defaultBpm": 91,
  "measureRange": null,
  "durationBeats": 29,
  "scoreFile": "score.js",
  "sections": [
    {
      "id": "all",
      "label": "Toàn bộ bản 46 nốt cũ",
      "startMeasure": null,
      "endMeasure": null,
      "startBeat": 0,
      "endBeat": 29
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
    "minMidi": 65,
    "maxMidi": 84
  },
  "audio": {
    "full": {
      "label": "Bản 46 nốt cũ",
      "file": "audio/full.mp3",
      "originalBpm": 91,
      "startBeat": 0,
      "startSeconds": 0,
      "sha256": "04b703d4b3b444ce9c36d7c0aeb6db023f98fe1e569c4a5ebbba449987090c2e"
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
      "Giữ nguyên chuỗi 46 nốt và lời của bản legacy trong HTML gốc.",
      "Ô nhịp m=0 trong nguồn là chưa xác định; chuẩn hóa thành null, không đánh số lại.",
      "BPM 91 lấy từ bộ phát HTML gốc; chưa đối chiếu phổ nhạc gốc."
    ]
  }
};
