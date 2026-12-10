// Rebuild the static data after editing transcription.json; no server or Codex needed.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const id = 'song_som_nhu_vay_004';
const transcription = JSON.parse(fs.readFileSync(path.join(__dirname, 'transcription.json'), 'utf8'));
const sourceFiles = Array.from({ length: 14 }, (_, index) => `src/page_${String(index + 1).padStart(2, '0')}.png`);
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, file))).digest('hex');
const round = value => Math.round(value * 1e9) / 1e9;
const duration = text => text.includes('/') ? text.split('/').map(Number).reduce((a, b) => a / b) : Number(text);
const pitch = text => {
  const match = /^([A-G])([b#]?)(\d)$/.exec(text);
  if (!match) throw new Error(`Invalid pitch ${text}`);
  return (Number(match[3]) + 1) * 12 + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[match[1]] + ({ b: -1, '#': 1 }[match[2]] || 0);
};
const notes = [], systems = [], unresolvedTies = [];
let beat = 0;

function readVoice(text, hand, start, system) {
  let cursor = start;
  for (const token of text.split(/\s+/)) {
    const [names, length] = token.split(':');
    const beats = duration(length);
    if (!Number.isFinite(beats) || beats <= 0) throw new Error(`Invalid duration ${token}`);
    if (names !== 'r') for (const name of names.split('+')) {
      const tied = name.startsWith('~');
      const originalMidi = pitch(name.replace(/^~/, ''));
      // Fold only the low bass below C2 up one octave for the app's 61 keys.
      const midi = originalMidi < 36 ? originalMidi + 12 : originalMidi;
      if (midi < 36 || midi > 96) throw new Error(`Unplayable pitch ${name}`);
      const previous = notes.findLast(note => note.hand === hand && note.originalMidi === originalMidi && Math.abs(note.startBeat + note.durationBeats - cursor) < 1e-7);
      if (tied && previous) previous.durationBeats = round(previous.durationBeats + beats);
      else {
        if (tied) unresolvedTies.push({ image: system.image, system: system.system, hand, pitch: name.slice(1), startBeat: round(cursor) });
        notes.push({ startBeat: round(cursor), durationBeats: beats, midi, originalMidi, hand });
      }
    }
    cursor = round(cursor + beats);
  }
  return cursor;
}

for (const [image, row, length, right, left, extra = []] of transcription.systems) {
  const system = { image, system: row, file: sourceFiles[image - 1], startBeat: beat, endBeat: round(beat + length) };
  systems.push(system);
  for (const [hand, start, text] of [['right', 0, right], ['left', 0, left], ...extra]) {
    const end = readVoice(text, hand, beat + start, system);
    if (end > system.endBeat + 1e-7) throw new Error(`Voice exceeds image ${image}, system ${row}: ${end - beat} > ${length}`);
  }
  beat = system.endBeat;
}

// Chords at the same onset use one practice target. With the existing score
// schema, inner voices share the longest duration; this simplification is disclosed.
const groups = new Map();
for (const note of notes) {
  const key = `${note.hand}:${note.startBeat}`;
  let event = groups.get(key);
  if (!event) groups.set(key, event = { startBeat: note.startBeat, durationBeats: 0, midi: [], hand: note.hand });
  event.durationBeats = Math.max(event.durationBeats, note.durationBeats);
  if (!event.midi.includes(note.midi)) event.midi.push(note.midi);
}
const events = [...groups.values()].sort((a, b) => a.startBeat - b.startBeat || a.hand.localeCompare(b.hand));
for (const event of events) event.midi.sort((a, b) => a - b);
const sections = [{ id: 'all', label: 'Toàn bài · 14 ảnh', startBeat: 0, endBeat: beat }];
for (let image = 1; image <= 14; image++) {
  const rows = systems.filter(system => system.image === image);
  sections.push({ id: `image_${String(image).padStart(2, '0')}`, label: `Đoạn ${image} · Ảnh ${String(image).padStart(2, '0')}`, startBeat: rows[0].startBeat, endBeat: rows.at(-1).endBeat });
}
const audio = {};
for (const [hand, label] of [['both', 'Hai tay'], ['right', 'Tay phải'], ['left', 'Tay trái']]) {
  const file = `audio/${hand}.mp3`;
  if (fs.existsSync(path.join(__dirname, file))) audio[hand] = { label, file, originalBpm: 80, startBeat: 0, startSeconds: 0, sha256: digest(file), kind: 'rendered-practice' };
}
const pitches = events.flatMap(event => event.midi);
const song = {
  schemaVersion: 1, id, songSlug: 'som_nhu_vay', title: 'Sớm như vậy', artist: 'buitruonglinh',
  variant: 'Bản luyện 61 phím · chép từ 14 ảnh', defaultBpm: 80,
  measureRange: null, durationBeats: beat, scoreFile: 'score.js', sections,
  practice: { hand: 'right', noteSelection: 'highest', timeLimit: false },
  keyboard: { minMidi: 36, maxMidi: 96 },
  noteRange: { minMidi: Math.min(...pitches), maxMidi: Math.max(...pitches) }, audio,
  source: {
    directory: 'src/', files: sourceFiles, status: 'available',
    importedFrom: 'engine/queue/Somnhuvay/1.png … 14.png',
    sha256: Object.fromEntries(sourceFiles.map(file => [file, digest(file)])),
    imageOrder: 'numeric-filename', systems,
  },
  arrangement: { lowBass: 'transpose-below-C2-up-one-octave', chordDuration: 'longest-voice' },
  review: {
    status: 'needs-review',
    notes: [
      'Bản chép luyện tập từ 14 ảnh PNG người dùng cung cấp, theo thứ tự 1.png đến 14.png. Chưa đối chiếu với bản thu hoặc một bản MIDI gốc.',
      'Ảnh không ghi tempo hay số ô nhịp. 80 BPM là tốc độ luyện chọn tạm; các đoạn được đặt tên theo ảnh, không gán số ô nhịp gốc.',
      'Một số ảnh có ô nhịp đầu/cuối không đủ 4 phách. Trường độ, các bè chồng nhau và dấu nối qua ranh giới ảnh còn cần đối chiếu; không coi đây là bản chép đã duyệt.',
      'Để luyện trên 61 phím C2–C7, các nốt trầm dưới C2 được nâng một quãng tám. Các nốt khác giữ cao độ đã đọc.',
      'Các nốt cùng tay cùng thời điểm gộp thành hợp âm và dùng trường độ dài nhất. Phần luyện nhắc nốt cao nhất của hợp âm; chưa mô phỏng riêng trường độ từng bè.',
      'Âm thanh nghe mẫu được dựng từ dữ liệu luyện ở 80 BPM, không phải bản thu chính thức.',
      ...(unresolvedTies.length ? [`Có ${unresolvedTies.length} dấu nối chưa ghép được vào nốt trước; vị trí nằm trong transcription-review.json.`] : []),
    ],
  },
};
const score = { schemaVersion: 1, songId: id, timeUnit: 'quarter-note-beats', durationBeats: beat, events };
const prefix = `globalThis.PianoSongs ??= Object.create(null);\nglobalThis.PianoSongs[${JSON.stringify(id)}] ??= {};\n`;
for (const [key, value] of Object.entries({ song, score })) fs.writeFileSync(path.join(__dirname, `${key}.js`), prefix + `globalThis.PianoSongs[${JSON.stringify(id)}].${key} = ${JSON.stringify(value, null, 2)};\n`, 'utf8');
fs.writeFileSync(path.join(__dirname, 'transcription-review.json'), JSON.stringify({ unresolvedTies, lowBassNotesRaised: notes.filter(note => note.originalMidi < 36).length, originalNoteRange: { minMidi: Math.min(...notes.map(note => note.originalMidi)), maxMidi: Math.max(...notes.map(note => note.originalMidi)) } }, null, 2) + '\n');
console.log(JSON.stringify({ id, events: events.length, durationBeats: beat, sources: sourceFiles.length, unresolvedTies: unresolvedTies.length, audio: Object.keys(audio) }));
