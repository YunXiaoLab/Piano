// Quy tắc luyện tập độc lập với DOM và bộ phát âm thanh.
(function (scope) {
  function clipEvents(events, section) {
    return events.filter(event => event.startBeat < section.endBeat && event.startBeat + event.durationBeats > section.startBeat).map(event => {
      const startBeat = Math.max(event.startBeat, section.startBeat);
      return { ...event, midi: [...event.midi], startBeat, durationBeats: Math.min(event.startBeat + event.durationBeats, section.endBeat) - startBeat, measure: event.measure == null ? null : Math.max(event.measure, section.startMeasure || event.measure) };
    }).sort((a, b) => a.startBeat - b.startBeat);
  }

  class LessonEngine {
    constructor(song, score) {
      this.song = song;
      this.score = score;
      this.hands = [...new Set(score.events.map(event => event.hand))];
      this.hand = this.hands.includes(song.practice?.hand) ? song.practice.hand : this.hands[0];
      this.loop = false;
      this.holdGuide = false;
      this.selectSection(song.sections[0].id);
    }
    selectSection(id) {
      const section = this.song.sections.find(section => section.id === id);
      if (!section) throw new Error('Đoạn luyện không tồn tại.');
      this.section = section;
      this.reset();
    }
    setHand(hand) {
      if (!this.hands.includes(hand)) throw new Error('Bài không có dữ liệu của tay đã chọn.');
      this.hand = hand;
      this.reset();
    }
    reset() {
      this.cancelHold();
      this.events = clipEvents(this.score.events, this.section);
      this.sequence = this.events.filter(event => event.hand === this.hand).map(event => ({ ...event, target: Math.max(...event.midi) }));
      this.index = 0;
      this.correct = 0;
      this.wrong = 0;
      this.passes = 0;
      this.mode = 'practice';
    }
    get current() { return this.sequence[this.index] || null; }
    get complete() { return this.sequence.length > 0 && this.index === this.sequence.length; }
    hit(midi, now = 0) {
      if (this.mode !== 'practice' || !this.current) return { accepted: false };
      if (this.hold) return { accepted: false };
      const correct = midi === this.current.target;
      if (!correct) { this.wrong++; return { accepted: true, correct: false, completed: false }; }
      if (this.holdGuide) {
        this.hold = { midi, beats: 0, lastTime: now, duration: this.current.durationBeats };
        return { accepted: true, correct: true, holding: true };
      }
      return this.advance();
    }
    updateHold(now, bpm) {
      if (!this.hold) return null;
      this.hold.beats += Math.max(0, now - this.hold.lastTime) * bpm / 60000;
      this.hold.lastTime = now;
      return { progress: Math.min(1, this.hold.beats / this.hold.duration), remaining: Math.max(0, this.hold.duration - this.hold.beats) * 60 / bpm };
    }
    release(midi, now, bpm, cancelled = false) {
      if (!this.hold || this.hold.midi !== midi) return { accepted: false };
      const state = this.updateHold(now, bpm);
      this.cancelHold();
      if (cancelled) return { accepted: false };
      if (state.progress < 1 - 1e-9) {
        this.wrong++;
        return { accepted: true, correct: false, early: true };
      }
      return this.advance();
    }
    cancelHold() { this.hold = null; }
    advance() {
      this.correct++;
      this.index++;
      const completed = this.complete;
      if (completed) {
        this.passes++;
        if (this.loop) this.index = 0;
      }
      return { accepted: true, correct: true, completed, looped: completed && this.loop };
    }
    move(delta) {
      this.cancelHold();
      this.mode = 'practice';
      this.index = Math.max(0, Math.min(this.sequence.length, this.index + delta));
    }
    snapshot() {
      return { sectionId: this.section.id, hand: this.hand, index: this.index, correct: this.correct, wrong: this.wrong, passes: this.passes };
    }
    restore(saved) {
      if (!saved || !this.song.sections.some(s => s.id === saved.sectionId) || !this.hands.includes(saved.hand)) return false;
      this.hand = saved.hand;
      this.selectSection(saved.sectionId);
      for (const key of ['index', 'correct', 'wrong', 'passes']) {
        if (!Number.isSafeInteger(saved[key]) || saved[key] < 0) return false;
      }
      this.index = Math.min(saved.index, this.sequence.length);
      this.correct = saved.correct;
      this.wrong = saved.wrong;
      this.passes = saved.passes;
      return true;
    }
  }
  const api = { LessonEngine, clipEvents };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else scope.PianoLessonCore = api;
})(globalThis);
