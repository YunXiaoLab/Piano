const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadScripts(window = {}) {
  const context = vm.createContext({
    window,
    document: { addEventListener() {} },
    localStorage: { getItem() { return null; } },
  });
  window.addEventListener = () => {};
  const root = path.resolve(__dirname, '..');
  // Dùng các script thật theo thứ tự trên index, không tiêm bộ âm thanh giả vào player.
  for (const file of ['utils/piano-keys.js', 'utils/piano-audio.js', 'utils/song-player.js', 'client/lesson.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  return context;
}

test('classic scripts expose the audio utility used by the player and lesson screen', () => {
  const context = loadScripts();
  assert.equal(typeof context.PianoAudio?.setVolume, 'function');
  const player = new context.PianoSongPlayer();
  assert.equal(player.audio, context.PianoAudio);
  assert.doesNotThrow(() => player.setVolume(0.5));
  const screen = new context.PianoLessonScreen({ root: { addEventListener() {} } });
  assert.equal(screen.player.audio, context.PianoAudio);
  assert.doesNotThrow(() => screen.player.setVolume(0.85));
});

test('volume can be configured before AudioContext exists and changed after initialization', async () => {
  const gains = [];
  class AudioContext {
    constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; }
    createGain() {
      const gain = { gain: { value: 0, setTargetAtTime(value) { this.value = value; } }, connect() {} };
      gains.push(gain); return gain;
    }
    createDynamicsCompressor() { return { connect() {} }; }
    async resume() { this.state = 'running'; }
  }
  const context = loadScripts({ AudioContext });
  const player = new context.PianoSongPlayer();
  player.setVolume(0.4);
  assert.equal(gains.length, 0, 'Loading the page must not open AudioContext');
  await player.audio.ready();
  assert(Math.abs(gains[0].gain.value - 0.28) < 1e-9);
  player.setVolume(0.2);
  assert(Math.abs(gains[0].gain.value - 0.14) < 1e-9);
});
