const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { LessonEngine, clipEvents } = require('../utils/lesson-engine');
const { SongPlayer } = require('../utils/song-player');
const { readScript, catalog } = require('../engine/song-data');

const fixture = () => ({
  song: { id: 'fixture', defaultBpm: 60, sections: [{ id: 'all', label: 'All', startBeat: 0, endBeat: 4 }, { id: 'end', label: 'End', startBeat: 2, endBeat: 4, startMeasure: 2 }], practice: { hand: 'right' } },
  score: { durationBeats: 4, events: [
    { startBeat: 0, durationBeats: 3, midi: [67, 60, 64], hand: 'right', measure: 1 },
    { startBeat: 0, durationBeats: 2, midi: [48], hand: 'left', measure: 1 },
    { startBeat: 3, durationBeats: 1, midi: [69], hand: 'right', measure: 2 },
  ] },
});

test('practice selects highest chord note, waits after wrong hit and counts only earned passes', () => {
  const { song, score } = fixture(); const engine = new LessonEngine(song, score);
  assert.equal(engine.current.target, 67);
  assert.equal(engine.hit(60).correct, false); assert.equal(engine.index, 0); assert.equal(engine.wrong, 1);
  engine.hit(67); assert.equal(engine.current.target, 69);
  const result = engine.hit(69); assert.equal(result.completed, true); assert.equal(engine.passes, 1);
  assert.equal(engine.hit(69).accepted, false);
  engine.reset(); engine.move(2); assert(engine.complete); assert.equal(engine.passes, 0);
});

test('segments preserve notes tied across boundaries, clip durations and keep original score untouched', () => {
  const { song, score } = fixture(); const before = JSON.stringify(score);
  const events = clipEvents(score.events, song.sections[1]);
  assert.equal(events.length, 2);
  assert.equal(events[0].startBeat, 2); assert.equal(events[0].durationBeats, 1); assert.equal(events[0].measure, 2);
  assert.equal(JSON.stringify(score), before);
  const engine = new LessonEngine(song, score); engine.setHand('left'); engine.selectSection('end'); assert.equal(engine.sequence.length, 0);
});

test('hold guide waits for full duration and release, retries early releases and honors tempo changes', () => {
  const { song, score } = fixture(); const engine = new LessonEngine(song, score);
  engine.holdGuide = true;
  assert(engine.hit(67, 0).holding);
  assert.equal(engine.index, 0); assert.equal(engine.correct, 0);
  assert.equal(engine.hit(69, 200).accepted, false);
  assert.equal(engine.release(60, 500, 60).accepted, false);
  assert.equal(engine.updateHold(1000, 60).remaining, 2);
  assert(engine.release(67, 1500, 60).early);
  assert.equal(engine.wrong, 1); assert.equal(engine.index, 0);
  engine.hit(67, 2000);
  engine.updateHold(3000, 60); // One beat at 60 BPM, then two at 120 BPM.
  assert.equal(engine.updateHold(4000, 120).progress, 1);
  assert.equal(engine.index, 0, 'A repeated pitch still needs a release before advancing');
  assert(engine.release(67, 4000, 120).correct);
  assert.equal(engine.index, 1); assert.equal(engine.correct, 1);
  engine.hit(69, 5000);
  assert(engine.release(69, 5500, 120).completed);
  assert.equal(engine.passes, 1);
});

test('hold cancellation and clipped ties preserve progress without awarding or penalizing a note', () => {
  const { song, score } = fixture(); const engine = new LessonEngine(song, score);
  engine.holdGuide = true; engine.selectSection('end'); engine.loop = true;
  assert.equal(engine.current.durationBeats, 1);
  engine.hit(67, 0);
  assert.equal(engine.release(67, 4000, 60, true).accepted, false);
  assert.equal(engine.correct, 0); assert.equal(engine.wrong, 0); assert.equal(engine.index, 0);
  engine.hit(67, 5000); engine.move(0); assert.equal(engine.hold, null);
  engine.hit(67, 6000); assert(engine.release(67, 7000, 60).correct);
  engine.hit(69, 7000); assert(engine.release(69, 8000, 60).looped);
  assert.equal(engine.index, 0); assert.equal(engine.passes, 1);
  engine.hit(67, 8000); engine.setHand('left'); assert.equal(engine.hold, null);
});

test('looping, hand switching and restoring sessions keep stats and targets consistent', () => {
  const { song, score } = fixture(); const engine = new LessonEngine(song, score);
  engine.loop = true; engine.hit(67); const result = engine.hit(69);
  assert(result.looped); assert.equal(engine.index, 0); assert.equal(engine.passes, 1);
  engine.hit(67); const saved = engine.snapshot();
  const restored = new LessonEngine(song, score); assert(restored.restore(saved)); assert.equal(restored.current.target, 69); assert.equal(restored.correct, 3);
  restored.setHand('left'); assert.equal(restored.current.target, 48); assert.equal(restored.correct, 0);
  restored.mode = 'free'; assert.equal(restored.hit(48).accepted, false);
  assert.equal(restored.restore({ ...saved, hand: 'missing' }), false);
});

test('all imported variants have correct UTF-8 labels and playable sections on a 61-key keyboard', () => {
  const root = path.resolve(__dirname, '..'); const entries = catalog(root);
  assert.equal(entries.find(e => e.id === 'song_em_toi_003').title, 'Em tôi');
  assert.equal(entries.find(e => e.id === 'song_bau_troi_moi_001').title, 'Bầu trời mới');
  let originalTotal = 0;
  const originalIds = new Set(['song_bau_troi_moi_001', 'song_bau_troi_moi_002', 'song_em_toi_003']);
  for (const entry of entries) {
    const song = readScript(path.join(root, entry.directory, entry.songFile), 'PianoSongs')[entry.id].song;
    const score = readScript(path.join(root, entry.directory, entry.scoreFile), 'PianoSongs')[entry.id].score;
    const engine = new LessonEngine(song, score);
    for (const section of song.sections) {
      assert.equal(typeof section.label, 'string'); assert(!section.label.includes('?'));
      engine.selectSection(section.id);
      for (const event of engine.events) assert(event.startBeat >= section.startBeat && event.startBeat + event.durationBeats <= section.endBeat + 1e-9);
    }
    engine.selectSection('all');
    for (const hand of engine.hands) {
      engine.setHand(hand);
      while (engine.current) { assert(engine.current.target >= 36 && engine.current.target <= 96); engine.hit(engine.current.target); if (originalIds.has(entry.id)) originalTotal++; }
      assert.equal(engine.passes, 1);
    }
  }
  assert.equal(originalTotal, 620);
});

function transport(options = {}) {
  let time = 0, next = 0; const frames = new Map(); const notes = [], updates = [], notices = [], errors = [];
  const audio = { ready: async () => {}, setVolume() {}, start(midi, settings) { const voice = { finished: false, release() { this.finished = true; } }; notes.push({ midi, settings, voice }); return voice; } };
  const player = new SongPlayer({ audio, now: () => time, frame: callback => { frames.set(++next, callback); return next; }, cancelFrame: id => frames.delete(id), onUpdate: state => updates.push(state), onNotice: notice => notices.push(notice), onError: error => errors.push(error), ...options });
  const config = { song: {}, section: { startBeat: 0, endBeat: 4 }, events: [0, 1, 2].map((startBeat, index) => ({ startBeat, durationBeats: 1, midi: [60 + index], hand: 'right' })), bpm: 60, volume: 0.85, loop: false };
  const step = seconds => { time += seconds * 1000; const pending = [...frames.values()]; frames.clear(); for (const callback of pending) callback(); };
  return { player, notes, updates, notices, errors, config, step };
}

test('synth playback follows tempo, pauses/resumes, seeks without playing past notes, and completes', async () => {
  const { player, notes, config, step } = transport();
  await player.play(config); assert.equal(notes[0].midi, 60);
  step(0.5); assert.equal(player.beat, 0.5);
  player.pause(); step(10); assert.equal(player.beat, 0.5); assert(notes[0].voice.finished);
  await player.resume(); step(0.25); assert.equal(player.beat, 0.75);
  player.setTempo(120); step(0.125); assert.equal(player.beat, 1); assert.equal(notes.at(-1).midi, 61);
  player.seek(2.5); step(0.01); assert.equal(notes.at(-1).midi, 62);
  step(1); assert.equal(player.state, 'ended'); assert.equal(player.beat, 4);
});

test('synth loop restarts selected segment and rallentando uses metadata without changing original tempo', async () => {
  const { player, notes, config, step } = transport();
  config.loop = true; config.rallentando = true;
  config.song.playback = { rallentando: { startBeat: 2, endBeat: 4, finalTempoRatio: 0.5 } };
  await player.play(config);
  assert.equal(player.rate(2), 60); assert.equal(player.rate(4), 30);
  assert.equal(player.secondsBetween(0, 4), 5);
  step(10); assert.equal(player.state, 'playing'); assert.equal(player.beat, 0); assert.equal(notes.at(-1).midi, 60);
  player.stop(); assert.equal(player.state, 'idle'); assert(notes.every(note => note.voice.finished));
});

test('media decoding errors after playback starts stop transport with a visible error callback', async () => {
  const media = new Media(); const { player, config, errors } = transport({ mediaFactory: () => media });
  config.track = { startBeat: 0, startSeconds: 0, originalBpm: 60 }; config.url = '/sample.mp3';
  await player.play(config);
  media.dispatchEvent(new Event('error'));
  assert.equal(player.state, 'idle'); assert.equal(errors.length, 1);
});

class Media extends EventTarget {
  constructor() { super(); this.currentTime = 0; this.paused = true; this.ended = false; this.src = ''; }
  load() { if (this.src) queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata'))); }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  removeAttribute() { this.src = ''; }
}
test('MP3 playback maps score beats to audio seconds, applies tempo and seeks', async () => {
  const media = new Media(); const { player, notes, config, step } = transport({ mediaFactory: () => media });
  config.track = { startBeat: 10, startSeconds: 2, originalBpm: 60 }; config.section = { startBeat: 10, endBeat: 14 }; config.url = '/sample.mp3';
  await player.play(config); assert.equal(media.currentTime, 2); assert.equal(notes.length, 0);
  media.currentTime = 3; step(0.1); assert.equal(player.beat, 11);
  player.setTempo(120); step(0); assert.equal(media.playbackRate, 2);
  player.seek(13); assert.equal(media.currentTime, 5);
  player.pause(); assert.equal(media.paused, true); await player.resume(); assert.equal(media.paused, false);
  player.stop(); assert.equal(media.src, '');
});

test('failed media falls back to score synthesis; stopping a pending load prevents late playback', async () => {
  class BadMedia extends Media { load() { if (this.src) queueMicrotask(() => this.dispatchEvent(new Event('error'))); } }
  const first = transport({ mediaFactory: () => new BadMedia() });
  first.config.track = { startBeat: 0, startSeconds: 0, originalBpm: 60 }; first.config.url = '/missing.mp3';
  assert(await first.player.play(first.config)); assert.equal(first.notices.length, 1); assert.equal(first.notes[0].midi, 60); first.player.stop();
  class SlowMedia extends Media { load() {} }
  const second = transport({ mediaFactory: () => new SlowMedia() });
  second.config.track = first.config.track; second.config.url = '/slow.mp3';
  const pending = second.player.play(second.config);
  await Promise.resolve(); await Promise.resolve(); second.player.stop();
  assert.equal(await pending, false); assert.equal(second.player.state, 'idle'); assert.equal(second.notes.length, 0);
});
