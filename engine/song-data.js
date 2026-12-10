const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function readScript(file, variable) {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(file, 'utf8'), context, { timeout: 1000 });
  return JSON.parse(JSON.stringify(context[variable]));
}

function atomicJson(file, value) {
  const temporary = `${file}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(temporary, file);
}

function writeData(file, expression, value) {
  fs.writeFileSync(file, `${expression} = ${JSON.stringify(value, null, 2)};\n`, 'utf8');
}

function catalog(root) {
  const file = path.join(root, 'songs/catalog.js');
  return fs.existsSync(file) ? readScript(file, 'PianoSongCatalog') : [];
}

function inside(root, relative) {
  if (typeof relative !== 'string' || path.isAbsolute(relative)) throw new Error('Đường dẫn tài nguyên không hợp lệ.');
  const resolved = path.resolve(root, relative);
  if (!resolved.startsWith(path.resolve(root) + path.sep)) throw new Error('Tài nguyên nằm ngoài thư mục bài.');
  return resolved;
}

function validateResult(result, output) {
  const { song, score } = result;
  if (!song || !score || typeof song.title !== 'string' || !song.title.trim()) throw new Error('Thiếu thông tin bài hoặc dữ liệu nốt.');
  if (song.artist != null && typeof song.artist !== 'string') throw new Error('Thông tin nghệ sĩ không hợp lệ.');
  if (song.variant != null && typeof song.variant !== 'string') throw new Error('Thông tin biến thể không hợp lệ.');
  if (song.review && (!['needs-review', 'reviewed'].includes(song.review.status) || !Array.isArray(song.review.notes) || song.review.notes.some(note => typeof note !== 'string'))) throw new Error('Ghi chú đối chiếu không hợp lệ.');
  if (song.audio != null && (typeof song.audio !== 'object' || Array.isArray(song.audio))) throw new Error('Danh sách âm thanh không hợp lệ.');
  if (!Number.isFinite(song.defaultBpm) || song.defaultBpm <= 0) throw new Error('BPM không hợp lệ.');
  if (!Number.isFinite(score.durationBeats) || score.durationBeats <= 0) throw new Error('Độ dài bài không hợp lệ.');
  if (!Array.isArray(score.events) || !score.events.length) throw new Error('Bài chưa có sự kiện nốt.');
  for (const event of score.events) {
    if (!Number.isFinite(event.startBeat) || event.startBeat < 0 || !Number.isFinite(event.durationBeats) || event.durationBeats <= 0 || event.startBeat + event.durationBeats > score.durationBeats + 0.00001) throw new Error('Thời điểm hoặc trường độ nốt không hợp lệ.');
    if (!Array.isArray(event.midi) || !event.midi.length || event.midi.some(n => !Number.isInteger(n) || n < 0 || n > 127)) throw new Error('Cao độ MIDI không hợp lệ.');
    if (!['left', 'right', 'unspecified'].includes(event.hand)) throw new Error('Thiếu thông tin tay của nốt.');
    if (event.measure != null && (!Number.isInteger(event.measure) || event.measure < 1)) throw new Error('Số ô nhịp không hợp lệ.');
  }
  const sections = song.sections;
  if (!Array.isArray(sections) || !sections.length || !sections.some(s => s.id === 'all')) throw new Error('Thiếu danh sách đoạn hoặc đoạn all.');
  if (new Set(sections.map(s => s.id)).size !== sections.length) throw new Error('Mã đoạn bị trùng.');
  for (const section of sections) {
    if (typeof section.id !== 'string' || !section.id || typeof section.label !== 'string' || !section.label || !Number.isFinite(section.startBeat) || !Number.isFinite(section.endBeat) || section.startBeat < 0 || section.endBeat <= section.startBeat || section.endBeat > score.durationBeats + 0.00001) throw new Error('Phạm vi đoạn luyện không hợp lệ.');
  }
  for (const track of Object.values(song.audio || {})) {
    const file = inside(output, track.file);
    if (!track.file.replaceAll('\\', '/').startsWith('audio/') || !fs.statSync(file).isFile() || !fs.statSync(file).size) throw new Error('Thiếu file âm thanh được khai báo.');
    if (!Number.isFinite(track.originalBpm) || track.originalBpm <= 0 || !Number.isFinite(track.startBeat) || track.startBeat < 0 || !Number.isFinite(track.startSeconds) || track.startSeconds < 0) throw new Error('Thiếu mốc đồng bộ âm thanh.');
  }
  return result;
}

function publish(root, job, output) {
  const result = validateResult(JSON.parse(fs.readFileSync(path.join(output, 'result.json'), 'utf8')), output);
  const target = path.join(root, 'songs', job.songId);
  if (fs.existsSync(target)) throw new Error('Thư mục bài đích đã tồn tại; giữ nguyên dữ liệu hiện có.');
  const { song, score } = result;
  song.id = job.songId;
  song.schemaVersion = score.schemaVersion = 1;
  song.songSlug = job.slug;
  song.durationBeats = score.durationBeats;
  song.scoreFile = 'score.js';
  song.keyboard = { minMidi: 36, maxMidi: 96 };
  const pitches = score.events.flatMap(e => e.midi);
  song.noteRange = pitches.reduce((range, midi) => ({ minMidi: Math.min(range.minMidi, midi), maxMidi: Math.max(range.maxMidi, midi) }), { minMidi: 127, maxMidi: 0 });
  song.practice ||= { hand: score.events.some(e => e.hand === 'right') ? 'right' : 'unspecified', noteSelection: 'highest', timeLimit: false };
  song.audio ||= {};
  song.artist ||= job.artist;
  song.variant ||= job.variant || 'Nhập bằng Codex';
  song.source = { directory: 'src/', files: job.files.map(f => `src/${f.storedName}`), status: 'available', queueId: job.id };
  song.review ||= { status: 'needs-review', notes: [] };
  if (song.noteRange.minMidi < 36 || song.noteRange.maxMidi > 96) {
    song.review.status = 'needs-review';
    song.review.notes.push('Có nốt ngoài phạm vi bàn phím 61 phím C2–C7. Dữ liệu giữ nguyên cao độ gốc.');
  }
  score.songId = job.songId;
  score.timeUnit = 'quarter-note-beats';
  score.events.sort((a, b) => a.startBeat - b.startBeat);
  const temporary = path.join(root, 'songs', `.staging_${job.songId}`);
  fs.mkdirSync(path.join(temporary, 'src'), { recursive: true });
  for (const file of job.files) fs.copyFileSync(path.join(root, 'engine', 'queue', job.id, 'files', file.storedName), path.join(temporary, 'src', file.storedName));
  for (const track of Object.values(song.audio)) {
    const relative = track.file;
    const destination = inside(temporary, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(inside(output, relative), destination);
  }
  const prefix = `globalThis.PianoSongs ??= Object.create(null);\nglobalThis.PianoSongs[${JSON.stringify(job.songId)}] ??= {};\n`;
  writeData(path.join(temporary, 'song.js'), prefix + `globalThis.PianoSongs[${JSON.stringify(job.songId)}].song`, song);
  writeData(path.join(temporary, 'score.js'), prefix + `globalThis.PianoSongs[${JSON.stringify(job.songId)}].score`, score);
  const entries = catalog(root);
  entries.push({ id: job.songId, title: song.title, artist: song.artist, variant: song.variant, directory: `songs/${job.songId}/`, songFile: 'song.js', scoreFile: 'score.js' });
  fs.renameSync(temporary, target);
  try {
    const file = path.join(root, 'songs/catalog.js');
    writeData(`${file}.tmp`, 'globalThis.PianoSongCatalog', entries);
    fs.renameSync(`${file}.tmp`, file);
  } catch (error) {
    fs.renameSync(target, temporary);
    throw error;
  }
  return { songId: job.songId, title: song.title, eventCount: score.events.length, review: song.review };
}

module.exports = { atomicJson, catalog, readScript, validateResult, publish, inside };
