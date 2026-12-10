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
      if (this.hands.includes('left') && this.hands.includes('right')) this.hands.unshift('both');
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
      this.events = clipEvents(this.score.events, this.section);
      const groups = new Map();
      for (const event of this.events.filter(event => this.hand === 'both' || event.hand === this.hand)) {
        let group = groups.get(event.startBeat);
        if (!group) { group = { ...event, midi: [], durations: {} }; groups.set(event.startBeat, group); }
        for (const midi of event.midi) group.durations[midi] = Math.max(group.durations[midi] || 0, event.durationBeats);
        group.midi = Object.keys(group.durations).map(Number).sort((a, b) => a - b);
        group.durationBeats = Math.max(...Object.values(group.durations));
        group.target = Math.max(...group.midi);
      }
      this.sequence = [...groups.values()];
      this.index = 0;
      this.correct = 0;
      this.wrong = 0;
      this.passes = 0;
      this.mode = 'practice';
      this.resetNotes();
    }
    resetNotes() {
      this.holds = new Map();
      this.done = this.sequence.map((event, index) => new Set(index < this.index ? event.midi : []));
      this.beat = this.sequence[this.index]?.startBeat ?? this.section.endBeat;
      this.lastTime = null;
    }
    waiting(index) { return this.sequence[index].midi.filter(midi => !this.done[index].has(midi) && ![...this.holds.values()].some(hold => hold.index === index && hold.midi === midi)); }
    get due() {
      const waiting = this.sequence.map((event, index) => index).filter(index => this.waiting(index).length);
      return waiting.filter(index => this.sequence[index].startBeat <= this.beat + 1e-9 || (!this.holds.size && index === waiting[0]));
    }
    get targets() { return [...new Set(this.due.flatMap(index => this.waiting(index)))].filter(midi => !this.holds.has(midi)); }
    get current() {
      const index = this.due[0] ?? this.index;
      const event = this.sequence[index];
      return event ? { ...event, target: Math.max(...(this.waiting(index).length ? this.waiting(index) : event.midi)) } : null;
    }
    get hold() { return this.holds.values().next().value || null; }
    get complete() { return this.sequence.length > 0 && this.index === this.sequence.length; }
    hit(midi, now = 0, bpm = 60) {
      if (this.mode !== 'practice' || !this.current) return { accepted: false };
      this.updateHold(now, bpm);
      if (this.holds.has(midi)) return { accepted: false };
      const index = this.due.find(index => this.waiting(index).includes(midi));
      if (index === undefined) { this.wrong++; return { accepted: true, correct: false, completed: false }; }
      if (!this.holds.size) this.beat = Math.max(this.beat, this.sequence[index].startBeat);
      if (this.holdGuide) {
        this.holds.set(midi, { midi, index, beats: 0, duration: this.sequence[index].durations[midi] });
        this.lastTime = now;
        return { accepted: true, correct: true, holding: true };
      }
      return this.advance(index, midi);
    }
    updateHold(now, bpm) {
      if (!this.hold) return null;
      const beats = Math.max(0, now - this.lastTime) * bpm / 60000;
      this.beat += beats;
      this.lastTime = now;
      const notes = [...this.holds.values()].map(hold => {
        hold.beats += beats;
        return { midi: hold.midi, progress: Math.min(1, hold.beats / hold.duration), remaining: Math.max(0, hold.duration - hold.beats) * 60 / bpm };
      });
      return { ...notes[0], notes };
    }
    release(midi, now, bpm, cancelled = false) {
      const hold = this.holds.get(midi);
      if (!hold) return { accepted: false };
      const state = this.updateHold(now, bpm).notes.find(note => note.midi === midi);
      this.holds.delete(midi);
      if (cancelled) return { accepted: false };
      if (state.progress < 1 - 1e-9) {
        this.wrong++;
        return { accepted: true, correct: false, early: true };
      }
      return this.advance(hold.index, midi);
    }
    cancelHold() { this.holds?.clear(); this.lastTime = null; this.beat = this.sequence?.[this.index]?.startBeat ?? this.section.endBeat; }
    advance(index, midi) {
      this.done[index].add(midi);
      this.correct++;
      while (this.sequence[this.index] && this.done[this.index].size === this.sequence[this.index].midi.length) this.index++;
      const completed = this.complete;
      if (completed) {
        this.passes++;
        if (this.loop) { this.index = 0; this.resetNotes(); }
      }
      return { accepted: true, correct: true, completed, looped: completed && this.loop };
    }
    move(delta) {
      this.cancelHold();
      this.mode = 'practice';
      this.index = Math.max(0, Math.min(this.sequence.length, this.index + delta));
      this.resetNotes();
    }
    snapshot() {
      return { practiceVersion: 2, sectionId: this.section.id, hand: this.hand, index: this.index, correct: this.correct, wrong: this.wrong, passes: this.passes, partial: this.done.flatMap((notes, index) => index >= this.index && notes.size ? [{ index, midi: [...notes] }] : []) };
    }
    restore(saved) {
      if (!saved || saved.practiceVersion !== 2 || !this.song.sections.some(s => s.id === saved.sectionId) || !this.hands.includes(saved.hand)) return false;
      this.hand = saved.hand;
      this.selectSection(saved.sectionId);
      for (const key of ['index', 'correct', 'wrong', 'passes']) {
        if (!Number.isSafeInteger(saved[key]) || saved[key] < 0) return false;
      }
      this.index = Math.min(saved.index, this.sequence.length);
      this.correct = saved.correct;
      this.wrong = saved.wrong;
      this.passes = saved.passes;
      this.resetNotes();
      if (saved.partial !== undefined) {
        if (!Array.isArray(saved.partial) || saved.partial.some(item => !item || !Number.isSafeInteger(item.index) || item.index < this.index || !this.sequence[item.index] || !Array.isArray(item.midi) || item.midi.some(midi => !this.sequence[item.index].midi.includes(midi)))) return false;
        for (const item of saved.partial) this.done[item.index] = new Set(item.midi);
      }
      return true;
    }
  }
  const api = { LessonEngine, clipEvents };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else scope.PianoLessonCore = api;
})(globalThis);
