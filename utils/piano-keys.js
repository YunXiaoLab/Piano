// Bàn phím 61 phím: C2 (MIDI 36) đến C7 (MIDI 96).
// Tần số tính theo chuẩn A4 = 440 Hz.
const PianoKeys = (() => {
  const vietnameseNames = ['Đô', 'Đô♯', 'Rê', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'Si♭', 'Si'];
  const noteNames = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
  const blackNotes = new Set([1, 3, 6, 8, 10]);

  const keys = Object.freeze(Array.from({ length: 61 }, (_, index) => {
    const midi = index + 36;
    const pitchClass = midi % 12;
    const octave = Math.floor(midi / 12) - 1;
    return Object.freeze({
      midi,
      note: `${noteNames[pitchClass]}${octave}`,
      name: `${vietnameseNames[pitchClass]}${octave}`,
      frequency: 440 * 2 ** ((midi - 69) / 12),
      isBlack: blackNotes.has(pitchClass),
    });
  }));

  const byMidi = Object.freeze(Object.fromEntries(keys.map(key => [key.midi, key])));
  const byNote = Object.freeze(Object.fromEntries(keys.map(key => [key.note, key])));

  return Object.freeze({ keys, byMidi, byNote });
})();
