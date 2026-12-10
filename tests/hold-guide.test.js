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
  screen.keyboard = { flash() {} };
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
  return { screen, step, fields, frames, messages };
}

test('lesson screen paints hold progress, retries early release and requires re-press for repeated pitches', () => {
  const { screen, step, fields, frames, messages } = setup();
  screen.hit(60); step(500);
  assert.equal(fields.get('hold-progress').value, 50);
  assert.equal(fields.get('hold-guide').dataset.holdState, 'holding');
  assert.equal(screen.engine.index, 0);
  screen.release({ midi: 60, cancelled: false });
  assert.equal(screen.engine.wrong, 1); assert.match(messages.at(-1), /hơi sớm/);
  assert.equal(fields.get('hold-guide').dataset.holdState, 'idle');
  assert.equal(frames.size, 0);
  screen.hit(60); step(1000);
  assert.match(fields.get('hold-instruction').textContent, /Thả phím/);
  assert.equal(fields.get('hold-guide').dataset.holdState, 'ready');
  assert.equal(screen.engine.index, 0);
  screen.release({ midi: 60, cancelled: false });
  assert.equal(screen.engine.index, 1); assert.equal(screen.engine.correct, 1);
  screen.hit(60); step(1000); screen.release({ midi: 60, cancelled: false });
  assert(screen.engine.complete); assert.equal(fields.get('hold-guide').hidden, true);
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
