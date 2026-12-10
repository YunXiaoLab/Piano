const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { readScript, catalog, validateResult } = require('../engine/song-data');

const root = path.resolve(__dirname, '..');
const id = 'song_som_nhu_vay_004';
const directory = path.join(root, 'songs', id);
const data = key => readScript(path.join(directory, `${key}.js`), 'PianoSongs')[id][key];
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('Som nhu vay has a unique catalog entry, complete source coverage, and valid playable sections', () => {
  const entries = catalog(root).filter(entry => entry.id === id);
  assert.equal(entries.length, 1);
  const song = data('song'), score = data('score');
  assert.equal(entries[0].title, song.title);
  validateResult({ song, score }, directory);
  assert.equal(song.title, 'Sớm như vậy');
  assert.equal(song.review.status, 'needs-review');
  assert.equal(song.measureRange, null);
  assert.equal(song.sections.length, 15);
  assert.equal(song.source.systems.length, 51);
  assert.equal(score.durationBeats, 276.5);
  assert.equal(score.events.length, 1042);
  assert.deepEqual([...new Set(score.events.map(event => event.hand))].sort(), ['left', 'right']);
  assert(score.events.every(event => event.midi.every(midi => midi >= 36 && midi <= 96)));
  assert(score.events.every((event, index) => !index || event.startBeat >= score.events[index - 1].startBeat));
  for (let image = 1; image <= 14; image++) {
    const section = song.sections[image];
    assert.equal(section.startBeat, song.sections[image - 1].id === 'all' ? 0 : song.sections[image - 1].endBeat);
    for (const hand of ['left', 'right']) assert(score.events.some(event => event.hand === hand && event.startBeat >= section.startBeat && event.startBeat < section.endBeat));
  }
  assert.equal(song.sections.at(-1).endBeat, score.durationBeats);
});

test('the opening preserves the Bb tie and the ending sustains the final bass chord', () => {
  const score = data('score');
  const right = score.events.filter(event => event.hand === 'right');
  assert.deepEqual(right.slice(0, 5).map(event => [event.startBeat, event.midi, event.durationBeats]), [
    [0, [70], 0.5], [0.5, [60], 0.25], [0.75, [62], 0.25], [1, [65], 0.25], [1.25, [70], 1.25],
  ]);
  assert(!right.some(event => event.startBeat === 2 && event.midi.includes(70)), 'A tied Bb must not require another key press');
  const bassEnd = score.events.filter(event => event.hand === 'left').at(-1);
  assert.deepEqual(bassEnd.midi, [51, 58]);
  assert.equal(bassEnd.durationBeats, 4);
  assert.equal(bassEnd.startBeat + bassEnd.durationBeats, score.durationBeats);
});

test('PNG and MP3 checksums match the published metadata and source images stay in numeric order', () => {
  const song = data('song');
  assert.equal(song.source.files.length, 14);
  for (let index = 0; index < 14; index++) {
    const file = `src/page_${String(index + 1).padStart(2, '0')}.png`;
    assert.equal(song.source.files[index], file);
    assert.equal(digest(path.join(directory, file)), song.source.sha256[file]);
    assert.equal(fs.readFileSync(path.join(directory, file)).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  }
  assert.deepEqual(Object.keys(song.audio).sort(), ['both', 'left', 'right']);
  for (const track of Object.values(song.audio)) {
    assert.equal(digest(path.join(directory, track.file)), track.sha256);
    assert.equal(track.originalBpm, song.defaultBpm);
    assert.equal(track.startBeat, 0);
    assert.equal(track.startSeconds, 0);
    assert.equal(track.kind, 'rendered-practice');
  }
});
