const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Element {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase(); this.children = []; this.style = { setProperty(name, value) { this[name] = value; } }; this.dataset = {}; this.events = {}; this.attributes = {};
    this.scrollWidth = 1440; this.clientWidth = 600; this.scrollLeft = 0; this.offsetLeft = 0; this.offsetWidth = 40;
    const classes = new Set();
    this.classList = { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); }, contains: name => classes.has(name), add: (...names) => names.forEach(name => classes.add(name)), remove: (...names) => names.forEach(name => classes.delete(name)) };
  }
  append(...children) { this.children.push(...children); }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, callback) { (this.events[name] ||= []).push(callback); }
  dispatchEvent(event) { for (const callback of this.events[event.type] || []) callback(event); }
  setPointerCapture() {}
  closest(selector) { return selector === '[hidden]' && this.hidden ? this : null; }
  querySelector(tag) { for (const child of this.children) { if (child.tagName.toLowerCase() === tag) return child; const match = child.querySelector(tag); if (match) return match; } return null; }
}

function setup() {
  const parts = Object.fromEntries(['keys', 'viewport', 'scroll', 'status', 'octave-down', 'octave-up', 'computer-range', 'focus-target'].map(name => [`[data-${name}]`, new Element()]));
  const root = new Element(); root.querySelector = selector => parts[selector];
  const doc = new Element(), win = new Element(), played = [], released = [], timers = [], resizers = [];
  doc.querySelectorAll = () => [root]; doc.createElement = tag => new Element(tag);
  class CustomEvent { constructor(type, options) { this.type = type; Object.assign(this, options); } }
  const context = vm.createContext({ console, document: doc, window: win, CustomEvent, setTimeout: callback => timers.push(callback), ResizeObserver: class { constructor(callback) { this.callback = callback; resizers.push(callback); } observe() { this.callback(); } }, PianoAudio: { ready: async () => {}, start(midi) { played.push(midi); return { release: () => released.push(midi) }; } } });
  const rootPath = path.resolve(__dirname, '..');
  vm.runInContext(fs.readFileSync(path.join(rootPath, 'utils/piano-keys.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(rootPath, 'client/presentation/keyboard.js'), 'utf8'), context);
  const api = context.PianoKeyboard.mount(root);
  const send = (name, code, extra = {}) => doc.dispatchEvent({ type: name, code, target: new Element(), preventDefault() {}, ...extra });
  return { root, parts, doc, win, played, released, api, send, timers, resizers, context, keys: parts['[data-keys]'].children };
}
const settled = () => new Promise(resolve => setImmediate(resolve));

test('listening fills every sounding key by duration and clears when stopped', () => {
  const { api, keys } = setup();
  const events = [{ startBeat: 2, durationBeats: 2, midi: [60, 64] }, { startBeat: 2.5, durationBeats: 1, midi: [61] }];
  api.setPlaying([60, 64, 61]); api.setPlaybackProgress(events, 3);
  assert(keys[24].classList.contains('playback-hold'));
  assert.equal(keys[24].style['--key-hold-progress'], 0.5);
  assert.equal(keys[28].style['--key-hold-progress'], 0.5);
  assert.equal(keys[25].style['--key-hold-progress'], 0.5);
  api.setPlaying([]); api.setPlaybackProgress(events, 3);
  assert(keys[24].classList.contains('playback-hold'));
  assert.equal(keys[24].style['--key-hold-progress'], 0.5);
  api.setPlaying([60, 64]); api.setPlaybackProgress([events[0]], 3.5);
  assert(!keys[25].classList.contains('playback-hold'));
  assert.equal(keys[24].style['--key-hold-progress'], 0.75);
  api.setPlaying([]);
  assert(keys.every(key => !key.classList.contains('playback-hold')));
});

test('hold effect fills the actual white or black key and clears on release or cancellation', () => {
  const { api, keys } = setup();
  api.setHoldProgress(60, 0.5);
  assert(keys[24].classList.contains('holding'));
  assert.equal(keys[24].style['--key-hold-progress'], 0.5);
  assert(!keys[24].classList.contains('hold-ready'));
  api.setHoldProgress(60, 1);
  assert(keys[24].classList.contains('hold-ready'));
  api.setHoldProgress(61, 0.25);
  assert(!keys[24].classList.contains('holding'));
  assert(!keys[24].classList.contains('hold-ready'));
  assert(keys[25].classList.contains('holding'));
  assert.equal(keys[25].style['--key-hold-progress'], 0.25);
  api.setHoldProgress(null);
  assert(!keys[25].classList.contains('holding'));
  assert.equal(keys[25].style['--key-hold-progress'], 0);
});

test('multiple held pitches retain independent fills when one key is released', () => {
  const { api, keys } = setup();
  api.setTargets([60, 61, 64]);
  api.setHoldNotes([{ midi: 60, progress: 0.25 }, { midi: 61, progress: 1 }, { midi: 64, progress: 0.5 }]);
  assert.equal(keys[24].style['--key-hold-progress'], 0.25);
  assert(keys[25].classList.contains('hold-ready'));
  assert.equal(keys[28].style['--key-hold-progress'], 0.5);
  api.setHoldNotes([{ midi: 60, progress: 0.75 }, { midi: 64, progress: 1 }]);
  assert(!keys[25].classList.contains('holding'));
  assert(keys[24].classList.contains('holding'));
  assert.equal(keys[24].style['--key-hold-progress'], 0.75);
  assert(keys[28].classList.contains('hold-ready'));
  api.setHoldNotes([]); assert(keys.every(key => !key.classList.contains('holding')));
});

test('a chord spanning an octave boundary keeps all pitches in the computer key range', async () => {
  const { api, send, played } = setup();
  api.setTargets([71, 84]);
  send('keydown', 'KeyD'); send('keydown', 'Quote');
  await settled(); assert.deepEqual(played, [71, 84]);
});

test('release events wait for the last input holding a pitch and distinguish interruptions', () => {
  const { root, keys, send, api } = setup();
  const releases = []; root.addEventListener('piano:release', event => releases.push(event.detail));
  send('keydown', 'KeyA');
  keys[24].dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, preventDefault() {} });
  send('keyup', 'KeyA'); assert.equal(releases.length, 0);
  keys[24].dispatchEvent({ type: 'pointerup', pointerId: 1 });
  assert.equal(releases.length, 1); assert.equal(releases[0].midi, 60); assert.equal(releases[0].cancelled, false);
  send('keydown', 'KeyA'); api.releaseAll();
  assert.equal(releases.length, 2); assert.equal(releases[1].cancelled, true);
  send('keyup', 'KeyA'); assert.equal(releases.length, 2);
});

test('61-key component is mounted once; mouse, touch and computer keys share note events', async () => {
  const { root, api, context, keys, send, played, released } = setup();
  assert.equal(context.PianoKeyboard.mount(root), api); assert.equal(keys.length, 61);
  assert.equal(keys.filter(key => key.className.endsWith('--black')).length, 25);
  const hits = []; root.addEventListener('piano:press', event => hits.push(event.detail.midi));
  send('keydown', 'KeyA'); send('keydown', 'KeyW'); send('keydown', 'KeyA', { repeat: true });
  const pointer = keys[31]; pointer.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 9, preventDefault() {} });
  await settled(); assert.deepEqual(played, [60, 61, 67]); assert.deepEqual(hits, [60, 61, 67]);
  send('keyup', 'KeyA'); send('keyup', 'KeyW'); pointer.dispatchEvent({ type: 'pointercancel', pointerId: 9 });
  assert.equal(released.length, 3); assert(keys.every(key => !key.classList.contains('active')));
});

test('hidden or disabled keyboard stays silent; editable fields keep typing; range slider retains shortcuts', async () => {
  const { root, api, parts, send, played } = setup();
  root.hidden = true; send('keydown', 'KeyA'); root.hidden = false;
  api.setEnabled(false); send('keydown', 'KeyA'); api.setEnabled(true);
  send('keydown', 'KeyA', { target: { closest: () => new Element('input') } });
  send('keydown', 'KeyA', { ctrlKey: true });
  send('keydown', 'KeyA', { target: { closest: () => parts['[data-scroll]'] } });
  await settled(); assert.deepEqual(played, [60]); api.releaseAll();
});

test('target focus switches computer octave through C7; scroll, labels and grading API stay in sync', async () => {
  const { api, keys, send, played, parts, timers, root } = setup();
  api.focusNote(93); send('keydown', 'KeyK'); await settled(); assert.equal(played[0], 96); send('keyup', 'KeyK');
  api.setTargets([93]); assert(keys[93 - 36].classList.contains('target'));
  api.setPlaying([60, 64]); assert(keys[24].classList.contains('playing'));
  api.setLabels(false); assert(root.classList.contains('piano--hide-labels'));
  api.flash(60, false); assert(keys[24].classList.contains('wrong')); timers.forEach(callback => callback()); assert(!keys[24].classList.contains('wrong'));
  parts['[data-scroll]'].value = '500'; parts['[data-scroll]'].dispatchEvent({ type: 'input' }); assert.equal(parts['[data-viewport]'].scrollLeft, 420);
  parts['[data-viewport]'].scrollLeft = 840; parts['[data-viewport]'].dispatchEvent({ type: 'scroll' }); assert.equal(parts['[data-scroll]'].value, '1000');
});

function mobileGeometry(state, width = 320) {
  let white = 0;
  for (const key of state.keys) {
    const black = key.className.endsWith('--black');
    key.offsetWidth = 48 * (black ? 0.62 : 1);
    key.offsetLeft = black ? white * 48 - 48 * 0.31 : white++ * 48;
  }
  const viewport = state.parts['[data-viewport]'];
  viewport.clientWidth = width; viewport.scrollWidth = 36 * 48; viewport.scrollLeft = 0;
  return viewport;
}
function centered(state, midi) {
  const viewport = state.parts['[data-viewport]'];
  const key = state.keys[midi - 36];
  return Math.max(0, Math.min(viewport.scrollWidth - viewport.clientWidth, key.offsetLeft + key.offsetWidth / 2 - viewport.clientWidth / 2));
}

test('phone hints center distant notes, keep adjacent notes steady and clamp both keyboard ends', () => {
  const state = setup(); const viewport = mobileGeometry(state);
  state.api.setTargets([60]); assert.equal(viewport.scrollLeft, centered(state, 60));
  const initial = viewport.scrollLeft;
  state.api.setTargets([61]); assert.equal(viewport.scrollLeft, initial, 'Nearby black key should not make the keyboard jump');
  state.api.setTargets([93]); assert.equal(viewport.scrollLeft, centered(state, 93));
  assert.equal(Number(state.parts['[data-scroll]'].value), viewport.scrollLeft / (viewport.scrollWidth - viewport.clientWidth) * 1000);
  state.api.setTargets([36]); assert.equal(viewport.scrollLeft, 0);
  state.api.setTargets([96]); assert.equal(viewport.scrollLeft, viewport.scrollWidth - viewport.clientWidth);
  const last = state.keys[60]; assert(last.offsetLeft + last.offsetWidth <= viewport.scrollLeft + viewport.clientWidth);
});

test('automatic following waits until all held fingers are released', () => {
  const state = setup(); const viewport = mobileGeometry(state);
  state.api.setTargets([60]); const initial = viewport.scrollLeft;
  for (const [index, pointerId] of [[24, 1], [26, 2]]) state.keys[index].dispatchEvent({ type: 'pointerdown', button: 0, pointerId, preventDefault() {} });
  state.api.setTargets([93]); assert.equal(viewport.scrollLeft, initial);
  state.keys[24].dispatchEvent({ type: 'pointerup', pointerId: 1 }); assert.equal(viewport.scrollLeft, initial);
  state.keys[26].dispatchEvent({ type: 'pointerup', pointerId: 2 }); assert.equal(viewport.scrollLeft, centered(state, 93));
});

test('hidden mount, rotation and return-to-hint use the current viewport; disabling hints stops following', () => {
  const state = setup(); const viewport = mobileGeometry(state, 0);
  state.api.setTargets([93]); assert.equal(viewport.scrollLeft, 0);
  viewport.clientWidth = 320; state.resizers.forEach(resize => resize()); assert.equal(viewport.scrollLeft, centered(state, 93));
  viewport.clientWidth = 700; state.resizers.forEach(resize => resize()); assert.equal(viewport.scrollLeft, centered(state, 93));
  viewport.scrollLeft = 0;
  const control = state.parts['[data-focus-target]']; assert.equal(control.hidden, false);
  control.dispatchEvent({ type: 'click' }); assert.equal(viewport.scrollLeft, centered(state, 93));
  state.api.setTargets([]); assert.equal(control.hidden, true);
  viewport.scrollLeft = 400; state.resizers.forEach(resize => resize()); assert.equal(viewport.scrollLeft, 400);
});

test('native swipe cancellation releases its note without snapping over a manual pan', () => {
  const state = setup(); const viewport = mobileGeometry(state);
  state.api.setTargets([60]);
  state.keys[24].dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, preventDefault() {} });
  state.api.setTargets([93]); viewport.scrollLeft = 600;
  state.keys[24].dispatchEvent({ type: 'pointercancel', pointerId: 1 });
  assert.equal(viewport.scrollLeft, 600); assert(!state.keys[24].classList.contains('active'));
});
