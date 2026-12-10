'use strict';

// Trạng thái và truy vấn DOM được giới hạn trong component piano.
(function (scope) {
const instances = new WeakMap();
function mount(root) {
  if (instances.has(root)) return instances.get(root);
  const keyboard = root.querySelector('[data-keys]');
  const viewport = root.querySelector('[data-viewport]');
  const slider = root.querySelector('[data-scroll]');
  const status = root.querySelector('[data-status]');
  const down = root.querySelector('[data-octave-down]');
  const up = root.querySelector('[data-octave-up]');
  const range = root.querySelector('[data-computer-range]');
  const focusTarget = root.querySelector('[data-focus-target]');
  const held = new Map();
  const buttons = new Map();
  // Một hàng phím theo thứ tự bán cung, mặc định C4–F5.
  const codes = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon', 'Quote'];
  const labels = ['A', 'W', 'S', 'E', 'D', 'F', 'T', 'G', 'Y', 'H', 'U', 'J', 'K', 'O', 'L', 'P', ';', "'"];
  let baseMidi = 60;
  let whiteCount = 0;
  let enabled = true;
  let followMidi = null;
  let pendingFocus = false;
  let pendingForce = false;
  const displayNote = key => key.note.replace('#', '♯').replace('b', '♭');

  function showHeld() {
    const notes = [...new Set([...held.values()].map(item => item.key))];
    status.textContent = notes.map(displayNote).join(' · ');
    buttons.forEach((button, midi) => button.classList.toggle('active', notes.some(key => key.midi === midi)));
  }

  async function press(id, key) {
    if (!enabled || held.has(id)) return;
    const item = { key, voice: null };
    held.set(id, item);
    showHeld();
    root.dispatchEvent(new CustomEvent('piano:press', { bubbles: true, detail: { midi: key.midi } }));
    if (typeof id === 'string' && id.startsWith('computer-')) {
      const button = buttons.get(key.midi);
      if (button.offsetLeft < viewport.scrollLeft || button.offsetLeft + button.offsetWidth > viewport.scrollLeft + viewport.clientWidth) {
        viewport.scrollLeft = Math.max(0, button.offsetLeft - viewport.clientWidth / 2);
      }
    }
    try {
      await PianoAudio.ready();
      if (held.get(id) === item) item.voice = PianoAudio.start(key.midi);
    } catch (error) {
      release(id);
      status.textContent = 'Không bật được âm thanh. Hãy thử mở bằng Chrome hoặc Edge.';
      root.dispatchEvent(new CustomEvent('piano:error', { bubbles: true, detail: { message: status.textContent } }));
      console.error(error);
    }
  }

  function release(id, cancelled = false) {
    const item = held.get(id);
    if (!item) return;
    item.voice?.release();
    held.delete(id);
    showHeld();
    if (![...held.values()].some(other => other.key.midi === item.key.midi)) {
      root.dispatchEvent(new CustomEvent('piano:release', { bubbles: true, detail: { midi: item.key.midi, cancelled } }));
    }
    if (!held.size && cancelled) { pendingFocus = false; pendingForce = false; }
    // Không dịch các phím bên dưới ngón tay đang giữ.
    if (!held.size && pendingFocus && followMidi != null) focusNote(followMidi, pendingForce);
  }

  function releaseAll() {
    [...held.keys()].forEach(id => release(id, true));
  }

  function syncScroll() {
    const max = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    slider.disabled = max <= 0;
    slider.value = max > 0 ? String(viewport.scrollLeft / max * 1000) : '0';
  }

  function focusNote(midi, force = false) {
    const button = buttons.get(midi);
    if (!button) return;
    followMidi = midi;
    if (held.size || viewport.clientWidth <= 0) {
      pendingFocus = true; pendingForce ||= force; return;
    }
    force ||= pendingForce;
    pendingFocus = false; pendingForce = false;
    if (midi < baseMidi || midi >= baseMidi + codes.length) {
      baseMidi = Math.max(36, Math.min(84, Math.floor(midi / 12) * 12));
      updateMapping();
    }
    const width = viewport.clientWidth;
    const left = button.offsetLeft;
    const right = left + button.offsetWidth;
    const center = (left + right) / 2;
    const inset = Math.min(width * 0.22, Math.max(48, button.offsetWidth * 1.5));
    // Giữ nốt trong vùng giữa, để phím sát mép vẫn đủ chỗ chạm.
    if (force || left < viewport.scrollLeft || right > viewport.scrollLeft + width || center < viewport.scrollLeft + inset || center > viewport.scrollLeft + width - inset) {
      const max = Math.max(0, viewport.scrollWidth - width);
      viewport.scrollLeft = Math.max(0, Math.min(max, center - width / 2));
    }
    syncScroll();
  }

  function updateMapping() {
    buttons.forEach((button, midi) => {
      const index = midi - baseMidi;
      const shortcut = index >= 0 && index < codes.length ? labels[index] : '';
      button.querySelector('kbd').textContent = shortcut;
      button.title = `${PianoKeys.byMidi[midi].name}${shortcut ? ` · Phím ${shortcut}` : ''}`;
    });
    range.textContent = `${displayNote(PianoKeys.byMidi[baseMidi])}–${displayNote(PianoKeys.byMidi[Math.min(96, baseMidi + codes.length - 1)])}`;
    down.disabled = baseMidi === 36;
    up.disabled = baseMidi === 84;
  }

  function shiftOctave(delta) {
    releaseAll();
    baseMidi = Math.max(36, Math.min(84, baseMidi + delta * 12));
    updateMapping();
    viewport.scrollLeft = Math.max(0, buttons.get(baseMidi).offsetLeft - viewport.clientWidth / 4);
    syncScroll();
  }

  for (const key of PianoKeys.keys) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `piano__key piano__key--${key.isBlack ? 'black' : 'white'}`;
    button.dataset.midi = key.midi;
    button.setAttribute('aria-label', `${key.name} (${key.note})`);
    const label = document.createElement('span');
    const english = document.createElement('b');
    english.textContent = displayNote(key);
    const vietnamese = document.createElement('small');
    vietnamese.textContent = key.name;
    label.append(english, vietnamese, document.createElement('kbd'));
    const hold = document.createElement('span');
    hold.className = 'piano__hold';
    hold.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span');
    fill.className = 'piano__hold-fill';
    hold.append(fill);
    label.className = 'piano__key-label';
    button.append(hold, label);
    if (key.isBlack) button.style.left = `calc(100% / 36 * ${whiteCount} - 100% / 36 * .31)`;
    else whiteCount++;
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      press(event.pointerId, key);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, event => release(event.pointerId, type === 'pointercancel'));
    }
    button.addEventListener('keydown', event => {
      if (![' ', 'Enter'].includes(event.key)) return;
      event.preventDefault();
      if (!event.repeat) press(`focused-${key.midi}`, key);
    });
    button.addEventListener('keyup', event => {
      if ([' ', 'Enter'].includes(event.key)) {
        event.preventDefault();
        release(`focused-${key.midi}`);
      }
    });
    button.addEventListener('blur', () => release(`focused-${key.midi}`));
    buttons.set(key.midi, button);
    keyboard.append(button);
  }

  // Bỏ qua các ô nhập liệu của trang index khi người dùng đang gõ.
  document.addEventListener('keydown', event => {
    if (!enabled || root.closest('[hidden]')) return;
    const editing = event.target.closest('input, select, textarea, [contenteditable]:not([contenteditable="false"])');
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || (editing && editing !== slider)) return;
    if (event.code === 'BracketLeft' || event.code === 'BracketRight') {
      event.preventDefault();
      if (!event.repeat) shiftOctave(event.code === 'BracketLeft' ? -1 : 1);
      return;
    }
    const index = codes.indexOf(event.code);
    const key = PianoKeys.byMidi[baseMidi + index];
    if (index < 0 || !key) return;
    event.preventDefault();
    if (!event.repeat) press(`computer-${event.code}`, key);
  });
  document.addEventListener('keyup', event => release(`computer-${event.code}`));
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseAll();
  });
  down.addEventListener('click', () => shiftOctave(-1));
  up.addEventListener('click', () => shiftOctave(1));
  focusTarget?.addEventListener('click', () => { if (followMidi != null) focusNote(followMidi, true); });
  viewport.addEventListener('scroll', syncScroll);
  slider.addEventListener('input', () => {
    viewport.scrollLeft = Number(slider.value) / 1000 * Math.max(0, viewport.scrollWidth - viewport.clientWidth);
  });
  new ResizeObserver(() => {
    syncScroll();
    if (followMidi != null) focusNote(followMidi, true);
  }).observe(viewport);
  updateMapping();
  syncScroll();
  const api = {
    releaseAll,
    setHoldProgress(midi, progress = 0) {
      api.setHoldNotes(midi == null ? [] : [{ midi, progress }]);
    },
    setHoldNotes(notes) {
      const progress = new Map(notes.map(note => [note.midi, Math.max(0, Math.min(1, note.progress))]));
      buttons.forEach((button, midi) => {
        const wasHolding = button.classList.contains('holding');
        button.classList.toggle('holding', progress.has(midi));
        button.classList.toggle('hold-ready', progress.has(midi) && progress.get(midi) >= 1);
        if (progress.has(midi) || wasHolding) button.style.setProperty('--key-hold-progress', progress.get(midi) || 0);
      });
    },
    setEnabled(value) { enabled = value; if (!value) releaseAll(); root.setAttribute('aria-disabled', String(!value)); },
    setTargets(notes) {
      buttons.forEach((button, midi) => button.classList.toggle('target', notes.includes(midi)));
      const visible = notes.filter(midi => buttons.has(midi));
      const low = Math.min(...visible), high = Math.max(...visible);
      if (!held.size && visible.length > 1 && high - low < codes.length && (low < baseMidi || high >= baseMidi + codes.length)) {
        baseMidi = Math.max(36, Math.min(84, Math.min(low, Math.max(Math.floor(low / 12) * 12, high - codes.length + 1))));
        updateMapping();
      }
      const target = visible.length ? Math.round((low + high) / 2) : undefined;
      if (focusTarget) focusTarget.hidden = target === undefined;
      if (target === undefined) { followMidi = null; pendingFocus = false; pendingForce = false; }
      else focusNote(target);
    },
    setPlaying(notes) {
      buttons.forEach((button, midi) => {
        const playing = notes.includes(midi);
        button.classList.toggle('playing', playing);
        if (!playing) button.classList.remove('playback-hold');
      });
    },
    setPlaybackProgress(events, beat) {
      const progress = new Map();
      for (const event of events) {
        const value = Math.max(0, Math.min(1, (beat - event.startBeat) / event.durationBeats));
        for (const midi of event.midi) progress.set(midi, Math.max(progress.get(midi) || 0, value));
      }
      buttons.forEach((button, midi) => {
        button.classList.toggle('playback-hold', progress.has(midi));
        if (progress.has(midi)) button.style.setProperty('--key-hold-progress', progress.get(midi));
      });
    },
    setLabels(value) { root.classList.toggle('piano--hide-labels', !value); },
    focusNote,
    flash(midi, correct) {
      const button = buttons.get(midi);
      if (!button) return;
      button.classList.remove('correct', 'wrong');
      const name = correct ? 'correct' : 'wrong';
      button.classList.add(name);
      setTimeout(() => button.classList.remove(name), 220);
    },
  };
  instances.set(root, api);
  return api;
}
scope.PianoKeyboard = Object.freeze({ mount });
document.querySelectorAll('[data-piano]').forEach(mount);
})(globalThis);
