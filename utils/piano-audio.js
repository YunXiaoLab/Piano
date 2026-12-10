// Bộ phát âm dùng chung. Nạp piano-keys.js trước file này.
// Tổng hợp âm có họa âm và độ ngân; không cần tải mẫu âm từ mạng.
globalThis.PianoAudio = (() => {
  let context;
  let output;
  let volume = 0.85;
  const voices = new Set();

  async function ready() {
    if (!context) {
      context = new (window.AudioContext || window.webkitAudioContext)();
      const compressor = context.createDynamicsCompressor();
      output = context.createGain();
      output.gain.value = volume * 0.7;
      output.connect(compressor);
      compressor.connect(context.destination);
    }
    if (context.state !== 'running') await context.resume();
  }

  function start(midi, options = {}) {
    if (!Number.isInteger(midi) || midi < 0 || midi > 127) throw new RangeError('Cao độ MIDI không hợp lệ.');
    const key = PianoKeys.byMidi[midi] || { frequency: 440 * 2 ** ((midi - 69) / 12) };
    if (!context || context.state !== 'running') throw new Error('Gọi PianoAudio.ready() trước khi phát.');
    const now = context.currentTime;
    const envelope = context.createGain();
    envelope.connect(output);
    const decay = Math.max(0.6, 2.8 * (220 / key.frequency) ** 0.3);
    envelope.gain.setValueAtTime(0, now);
    envelope.gain.linearRampToValueAtTime(0.24, now + 0.008);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + decay * 3);
    const oscillators = [];
    let ended = 0;
    for (const [index, amplitude] of [1, 0.34, 0.15, 0.07, 0.035, 0.015].entries()) {
      if (key.frequency * (index + 1) >= context.sampleRate / 2) break;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = key.frequency * (index + 1);
      gain.gain.setValueAtTime(amplitude, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + decay * 3 / (1 + index * 0.5));
      oscillator.connect(gain);
      gain.connect(envelope);
      oscillator.start(now);
      oscillator.stop(now + decay * 3 + 0.05);
      oscillators.push(oscillator);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
        if (++ended === oscillators.length) {
          envelope.disconnect();
          voices.delete(voice);
        }
      };
    }
    let released = false;
    const voice = {
      get finished() { return ended === oscillators.length; },
      release() {
        if (released || voice.finished) return;
        released = true;
        const time = context.currentTime;
        envelope.gain.cancelAndHoldAtTime(time);
        envelope.gain.setTargetAtTime(0, time, 0.075);
        oscillators.forEach(oscillator => oscillator.stop(time + 0.45));
      },
    };
    if (Number.isFinite(options.durationSeconds)) {
      const releaseTime = now + Math.max(0.025, options.durationSeconds);
      if (releaseTime < now + decay * 3) {
        envelope.gain.cancelAndHoldAtTime(releaseTime);
        envelope.gain.setTargetAtTime(0, releaseTime, 0.075);
        oscillators.forEach(oscillator => oscillator.stop(releaseTime + 0.45));
      }
    }
    voices.add(voice);
    return voice;
  }

  function stopAll() {
    voices.forEach(voice => voice.release());
  }

  function setVolume(value) {
    volume = Math.max(0, Math.min(1, value));
    if (output) output.gain.setTargetAtTime(volume * 0.7, context.currentTime, 0.025);
  }

  return Object.freeze({ ready, start, stopAll, setVolume });
})();
