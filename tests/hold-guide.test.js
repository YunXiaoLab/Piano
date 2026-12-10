const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { LessonEngine } = require('../utils/lesson-engine');

function setup() {
  let time = 0, nextFrame = 0;
  const frames = new Map(), fields = new Map(), messages = [];
  const context = vm.createContext({
    performance: { now: () => time },
    requestAnimationFrame: callback => { frames.set(++nextFrame, callback); return nextFrame; },
    cancelAnimationFrame: id => frames.delete(id),
    PianoKeys: { byMidi: { 60: { name: 'Đô4' } } },
  });
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../client/lesson.js'), 'utf8'), context);
  const screen = Object.create(context.PianoLessonScreen.prototype);
  screen.engine = new LessonEngine(
    { sections: [{ id: 'all', startBeat: 0, endBeat: 2 }] },
    { events: [{ startBeat: 0, durationBeats: 1, midi: [60], hand: 'right' }, { startBeat: 1, durationBeats: 1, midi: [60], hand: 'right' }] },
  );
  screen.settings = { 'hold-guide': true, bpm: 60 };
  screen.active = true; screen.player = { state: 'idle' };
  const keyHold = { midi: null, progress: 0 };
  screen.keyboard = { flash() {}, setTargets() {}, setHoldNotes(notes) { keyHold.notes = notes; keyHold.midi = notes[0]?.midi ?? null; keyHold.progress = notes[0]?.progress ?? 0; } };
  screen.field = name => {
    if (!fields.has(name)) fields.set(name, { textContent: '', dataset: {}, style: { setProperty() {} } });
    return fields.get(name);
  };
  screen.text = (name, value) => { screen.field(name).textContent = value; };
  screen.feedback = message => messages.push(message);
  screen.save = () => {}; screen.render = () => screen.renderHold();
  const step = milliseconds => {
    time += milliseconds;
    const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach(callback => callback());
  };
  return { screen, step, fields, frames, messages, keyHold };
}

test('lesson screen paints hold progress, retries early release and requires re-press for repeated pitches', () => {
  const { screen, step, frames, messages, keyHold } = setup();
  screen.hit(60); step(500);
  assert.equal(keyHold.midi, 60); assert.equal(keyHold.progress, 0.5);
  assert.equal(screen.engine.index, 0);
  screen.release({ midi: 60, cancelled: false });
  assert.equal(screen.engine.wrong, 1); assert.match(messages.at(-1), /hơi sớm/);
  assert.equal(keyHold.midi, null);
  assert.equal(frames.size, 0);
  screen.hit(60); step(1000);
  assert.match(messages.at(-1), /Thả phím/);
  assert.equal(keyHold.progress, 1);
  assert.equal(screen.engine.index, 0);
  screen.release({ midi: 60, cancelled: false });
  assert.equal(screen.engine.index, 1); assert.equal(screen.engine.correct, 1);
  screen.hit(60); step(1000); screen.release({ midi: 60, cancelled: false });
  assert(screen.engine.complete); assert.equal(keyHold.midi, null);
});

test('interrupted holds stop animation and leave scores unchanged; disabling guide restores immediate hits', () => {
  const { screen, step, frames } = setup();
  screen.hit(60); step(200); screen.release({ midi: 60, cancelled: true });
  assert.equal(screen.engine.index, 0); assert.equal(screen.engine.wrong, 0); assert.equal(frames.size, 0);
  screen.hit(60); screen.cancelHold(); step(2000);
  assert.equal(screen.engine.hold, null); assert.equal(screen.engine.correct, 0);
  screen.settings['hold-guide'] = false; screen.hit(60);
  assert.equal(screen.engine.index, 1); assert.equal(screen.engine.correct, 1);
});

test('screen keeps multiple key fills and hints the next onset while bass is held', () => {
  const { screen, step, keyHold } = setup();
  screen.engine = new LessonEngine({ sections: [{ id: 'all', startBeat: 0, endBeat: 4 }] }, { events: [
    { startBeat: 0, durationBeats: 4, midi: [48], hand: 'left' },
    { startBeat: 0, durationBeats: 1, midi: [60], hand: 'right' },
    { startBeat: 1, durationBeats: 1, midi: [62], hand: 'right' },
  ] });
  screen.engine.setHand('both');
  screen.hit(48); screen.hit(60); step(500);
  assert.equal(keyHold.notes.length, 2);
  assert.equal(keyHold.notes.find(note => note.midi === 48).progress, 0.125);
  assert.equal(keyHold.notes.find(note => note.midi === 60).progress, 0.5);
  step(500); assert.deepEqual(screen.engine.targets, [62]);
  screen.release({ midi: 60, cancelled: false });
  assert.equal(keyHold.notes.length, 1); assert.equal(keyHold.midi, 48);
  screen.hit(62); step(1000); screen.release({ midi: 62, cancelled: false });
  assert.equal(screen.engine.correct, 2); assert.equal(keyHold.midi, 48);
  step(2000); screen.release({ midi: 48, cancelled: false });
  assert(screen.engine.complete); assert.equal(keyHold.midi, null);
});

test('hand changes survive the stop render resetting the select to its previous value', () => {
  const { screen } = setup();
  screen.engine = new LessonEngine({ sections: [{ id: 'all', startBeat: 0, endBeat: 4 }] }, { events: [
    { startBeat: 0, durationBeats: 2, midi: [48], hand: 'left' },
    { startBeat: 0, durationBeats: 1, midi: [60], hand: 'right' },
  ] });
  screen.engine.setHand('right');
  const input = { dataset: { setting: 'practice-hand' }, value: 'both' };
  screen.stop = () => { input.value = screen.engine.hand; };
  screen.handleSetting({ type: 'change', target: { closest: () => input } });
  assert.equal(screen.engine.hand, 'both'); assert.deepEqual(screen.engine.targets, [48, 60]);
});
