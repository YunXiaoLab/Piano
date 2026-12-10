(function (scope) {
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const urlFor = value => PianoSite.fileUrl(value);
  const noteName = midi => PianoKeys.byMidi[midi]?.name || `MIDI ${midi}`;
  const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  const handNames = { right: 'Tay phải', left: 'Tay trái', unspecified: 'Giai điệu' };

  class PianoLessonScreen {
    constructor(options) {
      this.root = options.root;
      this.onChooseSong = options.onChooseSong;
      this.onFreePiano = options.onFreePiano || (() => this.freeStandalone());
      this.onSaved = options.onSaved || (() => {});
      this.onTitle = options.onTitle || (() => {});
      this.active = false;
      this.loadToken = 0;
      this.settings = { volume: 85, loop: false, hints: true, 'hold-guide': true, 'note-labels': true, rallentando: false, bpm: 80 };
      try { const saved = JSON.parse(localStorage.getItem('piano.settings.v1') || '{}'); for (const name of ['volume', 'loop', 'hints', 'hold-guide', 'note-labels']) if (typeof saved[name] === typeof this.settings[name]) this.settings[name] = saved[name]; } catch {}
      this.player = new PianoSongPlayer({ onUpdate: state => this.paintPlayback(state), onNotice: message => this.feedback(message), onError: error => { this.stop(); this.error(`Không phát được âm thanh: ${error.message}`); } });
      this.root.addEventListener('click', event => this.handleClick(event));
      this.root.addEventListener('input', event => this.handleSetting(event));
      this.root.addEventListener('change', event => { if (event.target.matches('select[data-setting], input[type="checkbox"][data-setting]')) this.handleSetting(event); });
      this.root.addEventListener('piano:press', event => this.hit(event.detail.midi));
      this.root.addEventListener('piano:release', event => this.release(event.detail));
      this.root.addEventListener('piano:error', event => this.error(event.detail.message));
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.player.state === 'playing') { this.player.pause(); this.feedback('Đã tạm dừng khi chuyển tab. Bấm Tiếp tục để nghe tiếp.'); }
        if (document.hidden) { this.cancelHold(); this.render(); this.save(); }
      });
      window.addEventListener('pagehide', () => this.save());
    }
    component(name) { return this.root.querySelector(`[data-component="${name}"]`); }
    field(name) { return this.root.querySelector(`[data-field="${name}"]`); }
    setting(name) { return this.root.querySelector(`[data-setting="${name}"]`); }
    action(name) { return this.root.querySelector(`[data-action="${name}"]`); }
    text(name, value) { const element = this.field(name); if (element) element.textContent = value; }
    error(message) { const box = this.root.querySelector('#lesson-error'); box.hidden = !message; box.textContent = message || ''; }
    feedback(message) { this.text('feedback', message); }
    async mount() {
      if (this.mountPromise) return this.mountPromise;
      this.mountPromise = (async () => {
        const names = ['song-info', 'section-selector', 'playback-controls', 'practice-status', 'practice-settings', 'keyboard'];
        const parts = await Promise.all(names.map(async name => {
          const response = await fetch(PianoSite.url(`client/presentation/${name}.html`));
          if (!response.ok) throw new Error(`Không tải được component ${name}.`);
          const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
          const node = doc.querySelector(name === 'keyboard' ? '[data-piano]' : `[data-component="${name}"]`);
          if (!node) throw new Error(`Component ${name} chưa hợp lệ.`);
          return { name, node: document.importNode(node, true) };
        }));
        for (const { name, node } of parts) this.root.querySelector(`[data-slot="${name}"]`).replaceChildren(node);
        this.keyboard = PianoKeyboard.mount(this.root.querySelector('[data-piano]'));
        this.player.setVolume(this.settings.volume / 100);
        this.applySettings();
      })().catch(error => { this.mountPromise = null; throw error; });
      return this.mountPromise;
    }
    show() { this.active = true; if (this.keyboard) this.render(); }
    hide() { this.cancelHold(); this.active = false; this.save(); this.player.stop(); PianoAudio.stopAll(); if (this.engine) this.engine.mode = 'practice'; this.keyboard?.setEnabled(false); this.keyboard?.setPlaying([]); this.preview = null; if (this.keyboard) this.render(); }
    async load(id) {
      this.cancelHold(); this.keyboard?.releaseAll();
      if (this.song?.id === id && this.engine) {
        ++this.loadToken; this.player.stop(); this.preview = null; this.engine.mode = 'practice';
        this.root.querySelector('#lesson-loading').hidden = true;
        this.root.querySelector('#lesson-empty').hidden = true;
        this.root.querySelector('#lesson-content').hidden = false;
        this.error(''); this.show(); this.onTitle(this.song.title); return;
      }
      const token = ++this.loadToken;
      this.save(); this.player.stop(); this.keyboard?.setEnabled(false);
      this.root.querySelector('#lesson-loading').hidden = false;
      this.root.querySelector('#lesson-empty').hidden = true;
      this.root.querySelector('#lesson-content').hidden = true;
      this.error('');
      try {
        const [data] = await Promise.all([PianoSite.getSong(id), this.mount()]);
        if (token !== this.loadToken) return;
        this.song = data.song; this.score = data.score; this.entry = data.entry; this.freeMode = false;
        this.engine = new PianoLessonCore.LessonEngine(data.song, data.score);
        this.practiced = false; this.preview = null;
        const saved = PianoPracticeStore.read(id);
        const restored = this.engine.restore(saved);
        this.settings.bpm = restored && Number.isFinite(saved.settings?.bpm) ? saved.settings.bpm : data.song.defaultBpm;
        this.settings.rallentando = !!data.song.playback?.rallentando?.enabledByDefault;
        this.engine.loop = this.settings.loop;
        this.populate(); this.applySettings(); this.render(); this.renderSources();
        this.feedback(restored ? 'Đã khôi phục vị trí luyện gần nhất. Nhấn phím vàng để tiếp tục.' : 'Nhấn phím vàng để luyện từng nốt, hoặc chọn nghe mẫu.');
        this.onTitle(this.song.title);
        this.root.querySelector('#lesson-content').hidden = false;
        this.render();
      } catch (error) {
        if (token === this.loadToken) { this.song = null; this.engine = null; this.error(error.message); this.root.querySelector('#lesson-empty').hidden = false; }
      } finally { if (token === this.loadToken) this.root.querySelector('#lesson-loading').hidden = true; }
    }
    populate() {
      this.text('title', this.song.title);
      this.text('artist', this.song.artist || 'Chưa có thông tin nghệ sĩ');
      this.text('measure-range', this.song.measureRange?.join('–') || 'Chưa xác định');
      this.text('original-bpm', this.song.defaultBpm);
      this.text('description', this.song.variant || ''); this.field('description').hidden = !this.song.variant;
      const section = this.setting('section');
      section.innerHTML = this.song.sections.map(item => `<option value="${escape(item.id)}">${escape(item.label)}</option>`).join('');
      section.disabled = false;
      const hand = this.setting('practice-hand');
      hand.innerHTML = this.engine.hands.map(item => `<option value="${item}">${handNames[item]}</option>`).join('');
      hand.disabled = this.engine.hands.length < 2;
      this.component('section-selector').hidden = false;
      for (const name of ['listen-both', 'listen-right', 'listen-left', 'listen-melody', 'practice']) this.action(name).hidden = false;
      this.action('listen-both').textContent = this.engine.hands.includes('left') ? '▶ Nghe hai tay' : '▶ Nghe bản đầy đủ';
      this.action('listen-right').hidden = !this.engine.hands.includes('right') && !this.song.audio?.right;
      this.action('listen-left').hidden = !this.engine.hands.includes('left') && !this.song.audio?.left;
      this.action('listen-melody').hidden = !this.song.audio?.melody;
      this.setting('rallentando').closest('label').hidden = !this.song.playback?.rallentando;
      this.root.querySelector('#lesson-source').hidden = false;
      this.setting('bpm').min = Math.min(35, this.song.defaultBpm);
      this.setting('bpm').max = Math.max(180, this.song.defaultBpm * 2);
    }
    applySettings() {
      for (const [name, value] of Object.entries(this.settings)) {
        const input = this.setting(name); if (!input) continue;
        if (input.type === 'checkbox') input.checked = value; else input.value = value;
      }
      this.text('bpm', this.settings.bpm); this.text('volume', this.settings.volume);
      this.keyboard?.setLabels(this.settings['note-labels']);
      this.setting('bpm').disabled = !this.engine;
      this.setting('loop').disabled = !this.engine;
      this.setting('hints').disabled = !this.engine;
      this.setting('hold-guide').disabled = !this.engine;
    }
    async freeStandalone() {
      this.cancelHold();
      this.save(); const token = ++this.loadToken; this.player.stop(); this.keyboard?.setEnabled(false);
      this.root.querySelector('#lesson-loading').hidden = false; this.error('');
      try {
        await this.mount();
        if (token !== this.loadToken) return;
        this.song = null; this.engine = null; this.entry = null; this.preview = null; this.freeMode = true;
        this.text('title', 'Piano tự do'); this.text('artist', '61 phím · Đô2–Đô7');
        this.text('measure-range', '—'); this.text('original-bpm', '—');
        this.field('description').hidden = true;
        this.component('section-selector').hidden = true;
        for (const name of ['listen-both', 'listen-right', 'listen-left', 'listen-melody', 'practice']) this.action(name).hidden = true;
        this.setting('rallentando').closest('label').hidden = true;
        this.root.querySelector('#lesson-source').hidden = true;
        this.root.querySelector('#lesson-content').hidden = false;
        this.root.querySelector('#lesson-empty').hidden = true;
        this.applySettings(); this.render(); this.feedback('Chạm phím đàn hoặc dùng bàn phím máy tính để chơi.'); this.onTitle('Piano tự do');
      } catch (error) { if (token === this.loadToken) this.error(error.message); }
      finally { if (token === this.loadToken) this.root.querySelector('#lesson-loading').hidden = true; }
    }
    async handleClick(event) {
      const lessonAction = event.target.closest('[data-lesson-action]')?.dataset.lessonAction;
      if (lessonAction === 'choose-song') { this.onChooseSong(); return; }
      if (lessonAction === 'free-standalone') { this.onFreePiano(); return; }
      const action = event.target.closest('[data-action]')?.dataset.action;
      if (!action) return;
      this.error('');
      if (action.startsWith('listen-')) { this.listen(action.replace('listen-', '')); return; }
      if (action === 'pause') { if (this.player.state === 'paused') await this.player.resume(); else this.player.pause(); return; }
      if (action === 'stop') { this.stop(); this.feedback('Đã dừng. Bạn có thể tiếp tục luyện từng nốt.'); return; }
      if (action === 'test-audio') {
        this.stop();
        try { await PianoAudio.ready(); PianoAudio.start(72, { durationSeconds: 0.65 }); this.feedback('Đang thử tiếng Đô5.'); } catch (error) { this.error(error.message); }
        return;
      }
      if (action === 'free-play') { this.stop(); if (this.engine) this.engine.mode = 'free'; this.render(); this.feedback('Chơi tự do. Bấm Luyện từng nốt để trở lại bài.'); return; }
      if (!this.engine) return;
      this.stop(); this.practiced = true;
      if (action === 'practice' || action === 'restart' || action === 'repeat-practice') this.engine.reset();
      if (action === 'previous-note') this.engine.move(-1);
      if (action === 'next-note') this.engine.move(1);
      if (action === 'next-section') {
        const index = this.song.sections.findIndex(section => section.id === this.engine.section.id);
        if (this.song.sections[index + 1]) this.engine.selectSection(this.song.sections[index + 1].id);
      }
      this.engine.loop = this.settings.loop;
      this.render(); this.feedback('Nhấn phím vàng để tiếp tục luyện.'); this.save();
    }
    handleSetting(event) {
      const input = event.target.closest('[data-setting]');
      if (!input || (event.type === 'input' && (input.tagName === 'SELECT' || input.type === 'checkbox'))) return;
      const name = input.dataset.setting;
      if (name === 'section' || name === 'practice-hand') {
        if (!this.engine) return;
        this.stop(); this.practiced = true;
        if (name === 'section') this.engine.selectSection(input.value); else this.engine.setHand(input.value);
        this.engine.loop = this.settings.loop;
        this.render(); this.feedback('Đã đổi đoạn hoặc tay luyện. Nhấn phím vàng để bắt đầu.'); this.save(); return;
      }
      if (name === 'seek') { const section = this.engine?.section; if (section) this.player.seek(section.startBeat + Number(input.value) / 1000 * (section.endBeat - section.startBeat)); return; }
      if (!(name in this.settings)) return;
      if (name === 'bpm' && this.engine?.hold) this.engine.updateHold(performance.now(), this.settings.bpm);
      this.settings[name] = input.type === 'checkbox' ? input.checked : Number(input.value);
      if (name === 'hold-guide') { this.cancelHold(); this.keyboard.releaseAll(); this.render(); }
      if (name === 'volume') { this.player.setVolume(this.settings.volume / 100); this.text('volume', this.settings.volume); }
      if (name === 'bpm') { this.player.setTempo(this.settings.bpm); this.text('bpm', this.settings.bpm); }
      if (name === 'loop') { this.player.loop = this.settings.loop; if (this.engine) this.engine.loop = this.settings.loop; }
      if (name === 'rallentando') { this.player.rallentando = this.settings.rallentando; if (['playing', 'paused'].includes(this.player.state)) this.player.emit(); }
      if (name === 'note-labels') this.keyboard.setLabels(this.settings['note-labels']);
      if (name === 'hints') this.render();
      try { localStorage.setItem('piano.settings.v1', JSON.stringify(this.settings)); } catch {}
      this.save();
    }
    stop() {
      this.cancelHold();
      this.player.stop(); this.keyboard?.releaseAll(); this.preview = null; this.upcomingKey = null;
      if (this.engine) this.engine.mode = 'practice';
      this.keyboard?.setPlaying([]); this.render();
    }
    hit(midi) {
      if (!this.engine || this.engine.mode === 'free') { this.feedback(noteName(midi)); return; }
      this.engine.holdGuide = this.settings['hold-guide'];
      const result = this.engine.hit(midi, performance.now());
      if (result.holding) {
        this.practiced = true;
        this.feedback(`Giữ ${noteName(midi)} đến khi thanh đầy rồi thả phím.`);
        this.renderHold(); this.animateHold(); return;
      }
      this.applyHitResult(midi, result);
    }
    release({ midi, cancelled }) {
      if (!this.engine?.hold || this.engine.hold.midi !== midi) return;
      const result = this.engine.release(midi, performance.now(), this.settings.bpm, cancelled);
      cancelAnimationFrame(this.holdFrame);
      if (cancelled) { this.render(); this.feedback('Đã ngắt giữ nốt. Nhấn lại để luyện tiếp.'); return; }
      this.applyHitResult(midi, result);
    }
    cancelHold() {
      cancelAnimationFrame(this.holdFrame);
      this.engine?.cancelHold();
    }
    animateHold() {
      cancelAnimationFrame(this.holdFrame);
      if (!this.engine?.hold || !this.active) return;
      const state = this.engine.updateHold(performance.now(), this.settings.bpm);
      this.field('hold-progress').value = state.progress * 100;
      this.field('hold-guide').style.setProperty('--hold-progress', state.progress);
      this.field('hold-guide').dataset.holdState = state.progress >= 1 ? 'ready' : 'holding';
      const instruction = state.progress >= 1 ? 'Thả phím · Đã giữ đủ!' : `Đang giữ · Còn ${state.remaining.toFixed(1)} giây`;
      // Chỉ thông báo bằng trình đọc màn hình khi trạng thái thay đổi.
      const label = this.field('hold-instruction');
      if (state.progress >= 1) { if (label.textContent !== instruction) label.textContent = instruction; }
      else if (label.textContent !== 'Đang giữ · Chờ thanh đầy') label.textContent = 'Đang giữ · Chờ thanh đầy';
      this.text('hold-countdown', instruction);
      if (state.progress < 1) this.holdFrame = requestAnimationFrame(() => this.animateHold());
    }
    renderHold() {
      const visible = this.engine?.mode === 'practice' && this.settings['hold-guide'] && this.engine.current && !['loading', 'playing', 'paused'].includes(this.player.state);
      this.field('hold-guide').hidden = !visible;
      if (!visible) return;
      const events = this.engine.sequence.slice(this.engine.index, this.engine.index + 6);
      this.field('hold-tiles').innerHTML = events.map((event, index) => `<div class="song-hold-tile" ${index === 0 ? 'aria-current="step"' : ''}><b>${escape(noteName(event.target))}</b><span class="song-hold-track" style="height:${Math.min(160, Math.max(16, event.durationBeats * 32))}px"><span></span></span><small>${escape(event.durationBeats)} phách</small></div>`).join('');
      if (!this.engine.hold) {
        this.field('hold-guide').dataset.holdState = 'idle';
        this.field('hold-progress').value = 0;
        this.field('hold-guide').style.setProperty('--hold-progress', 0);
        this.text('hold-instruction', `Nhấn và giữ ${noteName(events[0].target)} · ${(events[0].durationBeats * 60 / this.settings.bpm).toFixed(1)} giây`);
        this.text('hold-countdown', '');
      }
    }
    applyHitResult(midi, result) {
      if (!result.accepted) return;
      this.practiced = true;
      this.render(); this.keyboard.flash(midi, result.correct);
      this.feedback(result.looped ? 'Hoàn thành một lượt. Tiếp tục lặp đoạn!' : result.completed ? 'Hoàn thành đoạn! Bạn có thể luyện lại hoặc chọn đoạn tiếp.' : result.correct ? 'Đúng rồi, tiếp tục nào.' : `Chưa đúng. Nốt cần đánh: ${noteName(this.engine.current.target)}.`);
      this.save();
      if (result.early) this.feedback('Thả phím hơi sớm. Giữ lại nốt này đến khi thanh đầy nhé.');
    }
    render() {
      if (!this.keyboard) return;
      const engine = this.engine;
      const free = !engine || engine.mode === 'free';
      const listening = ['loading', 'playing', 'paused'].includes(this.player.state);
      this.renderHold();
      this.keyboard.setEnabled(this.active && !listening);
      if (listening) { this.renderControls(); return; }
      this.keyboard.setPlaying([]);
      const current = free ? null : engine.current;
      this.keyboard.setTargets(this.settings.hints && current ? [current.target] : []);
      this.text('mode', free ? 'CHƠI TỰ DO' : `${handNames[engine.hand]} · Luyện từng nốt`);
      this.text('current-note', free ? 'Chơi tự do' : engine.complete ? 'Hoàn thành!' : current ? noteName(current.target) : 'Đoạn không có nốt');
      this.text('measure', current?.measure ?? '—');
      this.text('lyric', current?.lyric || ''); this.field('lyric').hidden = !current?.lyric;
      this.text('note-index', free ? 0 : engine.index); this.text('note-total', free ? 0 : engine.sequence.length);
      this.field('progress').value = free ? 0 : engine.index / Math.max(1, engine.sequence.length) * 100;
      this.text('correct', engine?.correct || 0); this.text('wrong', engine?.wrong || 0); this.text('passes', engine?.passes || 0);
      if (engine) { this.setting('section').value = engine.section.id; this.setting('practice-hand').value = engine.hand; }
      this.renderUpcoming(free ? [] : engine.sequence.slice(engine.index, engine.index + 8));
      this.renderCompletion(); this.renderControls();
    }
    renderUpcoming(events) {
      this.field('upcoming').innerHTML = events.map((event, index) => `<li ${index === 0 ? 'aria-current="step"' : ''}><b>${escape(noteName(event.target ?? Math.max(...event.midi)))}</b><small>${escape(event.durationBeats)} phách</small></li>`).join('');
    }
    renderControls() {
      const busy = ['loading', 'playing', 'paused'].includes(this.player.state);
      const listenGroup = this.root.querySelector('[data-control-group="listen"]');
      if (listenGroup) listenGroup.hidden = !this.engine;
      this.component('playback-controls').classList.toggle('song-free-controls', !this.engine);
      for (const name of ['listen-both', 'listen-right', 'listen-left', 'practice', 'listen-melody']) this.action(name).disabled = !this.engine || this.player.state === 'loading';
      this.action('stop').disabled = !busy && this.engine?.mode !== 'free';
      this.action('pause').hidden = !['playing', 'paused'].includes(this.player.state);
      this.action('pause').textContent = this.player.state === 'paused' ? 'Tiếp tục ▶' : 'Tạm dừng Ⅱ';
      this.action('free-play').setAttribute('aria-pressed', String(!this.engine || this.engine.mode === 'free'));
      for (const name of ['previous-note', 'next-note', 'restart']) this.action(name).disabled = !this.engine || busy || this.engine.mode === 'free' || !this.engine.sequence.length;
      if (this.engine && !busy) { this.action('previous-note').disabled ||= this.engine.index === 0; this.action('next-note').disabled ||= this.engine.index >= this.engine.sequence.length; }
      this.field('seek-control').hidden = !busy;
      if (!busy) this.field('audio-status').hidden = true;
    }
    renderCompletion() {
      const block = this.field('completion'); if (!block) return;
      block.hidden = !this.engine?.complete || this.engine.mode !== 'practice';
      if (!block.hidden) {
        const total = this.engine.correct + this.engine.wrong;
        this.text('accuracy', total ? `${Math.round(this.engine.correct / total * 100)}%` : '—');
        this.action('next-section').disabled = this.song.sections.findIndex(s => s.id === this.engine.section.id) >= this.song.sections.length - 1;
      }
    }
    async listen(kind) {
      if (!this.engine) return;
      this.cancelHold();
      this.player.stop(); this.upcomingKey = null; this.engine.mode = 'listen'; this.keyboard.releaseAll(); this.keyboard.setTargets([]);
      const events = this.engine.events.filter(event => !['left', 'right'].includes(kind) || event.hand === kind);
      const tracks = this.song.audio || {};
      const track = kind === 'both' ? tracks.both || tracks.full : tracks[kind];
      const playbackEvents = kind === 'melody' ? events.map(event => ({ ...event, midi: [Math.max(...event.midi)] })) : events;
      this.feedback('Đang chuẩn bị âm thanh…');
      this.text('audio-status', track ? 'Nghe bản mẫu của bài.' : 'Phát từ dữ liệu nốt · âm thanh tổng hợp trên máy.'); this.field('audio-status').hidden = false;
      await this.player.play({ song: this.song, section: this.engine.section, events: playbackEvents, track, url: track ? urlFor(this.entry.directory + track.file) : null, bpm: this.settings.bpm, volume: this.settings.volume / 100, loop: this.settings.loop, rallentando: this.settings.rallentando });
    }
    paintPlayback(state) {
      if (!this.keyboard || !this.engine) return;
      this.renderHold();
      if (state.state === 'ended') {
        this.engine.mode = 'practice'; this.preview = null; this.render(); this.feedback('Đã nghe xong. Tiếp tục luyện ở vị trí trước khi nghe.'); return;
      }
      this.preview = state;
      if (state.state === 'playing' && state.source === 'synth') this.text('audio-status', 'Đang phát từ dữ liệu nốt · âm thanh tổng hợp trên máy.');
      this.keyboard.setEnabled(false); this.keyboard.setTargets([]);
      const active = state.active;
      this.keyboard.setPlaying(state.state === 'playing' ? active.flatMap(event => event.midi) : []);
      const lead = active.find(event => event.hand === this.engine.hand) || active[0];
      const note = lead ? Math.max(...lead.midi) : null;
      if (note != null) this.keyboard.focusNote(note);
      let index = this.engine.sequence.findIndex(event => event.startBeat + event.durationBeats > state.beat);
      if (index < 0) index = this.engine.sequence.length;
      this.text('mode', state.state === 'paused' ? 'TẠM DỪNG' : state.state === 'loading' ? 'ĐANG TẢI ÂM THANH' : 'ĐANG NGHE MẪU');
      this.text('current-note', note == null ? 'Nghỉ' : noteName(note));
      this.text('measure', lead?.measure ?? '—');
      this.text('lyric', lead?.lyric || ''); this.field('lyric').hidden = !lead?.lyric;
      this.text('note-index', index); this.text('note-total', this.engine.sequence.length);
      this.field('progress').value = state.progress * 100;
      this.setting('seek').value = Math.round(state.progress * 1000);
      const duration = this.player.secondsBetween(this.engine.section.startBeat, this.engine.section.endBeat);
      this.text('playback-time', `${clock(this.player.secondsBetween(this.engine.section.startBeat, state.beat))} / ${clock(duration)}`);
      const upcomingKey = `${index}:${this.engine.hand}`;
      if (this.upcomingKey !== upcomingKey) { this.upcomingKey = upcomingKey; this.renderUpcoming(this.engine.sequence.slice(index, index + 8)); }
      this.field('completion').hidden = true;
      this.renderControls();
    }
    save() {
      if (!this.engine || !this.practiced) return;
      const saved = PianoPracticeStore.save(this.song.id, { ...this.engine.snapshot(), total: this.engine.sequence.length, settings: this.settings });
      document.getElementById('lesson-session').textContent = saved ? 'Đã lưu vị trí luyện trên trình duyệt này' : 'Chưa lưu được vị trí; phiên luyện vẫn tiếp tục';
      this.onSaved();
    }
    renderSources() {
      const files = this.song.source?.files || [];
      const host = this.root.querySelector('#lesson-source-content');
      host.innerHTML = `<div class="source-tabs">${files.map((file, index) => /\.(pdf|png|jpe?g|webp)$/i.test(file) ? `<button type="button" data-sheet-index="${index}">${escape(file.split('/').pop())}</button>` : `<a href="${urlFor(this.entry.directory + file)}" target="_blank" rel="noopener">↗ ${escape(file.split('/').pop())}</a>`).join('')}</div><div data-sheet-view></div>${!files.length ? '<p>Phiên bản này chưa có PDF hoặc ảnh phổ nhạc gốc.</p>' : ''}<div class="source-review"><h3>${this.song.review?.status === 'reviewed' ? 'Đã đối chiếu' : 'Ghi chú cần đối chiếu'}</h3><ul>${(this.song.review?.notes || []).map(note => `<li>${escape(note)}</li>`).join('')}</ul></div>${this.song.noteRange?.minMidi < 36 || this.song.noteRange?.maxMidi > 96 ? '<div class="source-warning">Bài có nốt ngoài C2–C7. Âm thanh giữ nguyên cao độ; bàn phím 61 phím chỉ hiển thị các nốt trong phạm vi.</div>' : ''}`;
      host.onclick = event => {
        const button = event.target.closest('[data-sheet-index]'); if (!button) return;
        const file = files[Number(button.dataset.sheetIndex)];
        host.querySelectorAll('[data-sheet-index]').forEach(item => item.classList.toggle('active', item === button));
        const src = urlFor(this.entry.directory + file);
        host.querySelector('[data-sheet-view]').innerHTML = /\.pdf$/i.test(file) ? `<iframe class="sheet-preview" src="${src}" title="Phổ nhạc PDF" loading="lazy"></iframe><p><a href="${src}" target="_blank" rel="noopener">Mở PDF trong tab mới ↗</a></p>` : `<a href="${src}" target="_blank" rel="noopener"><img class="sheet-image" src="${src}" alt="Phổ nhạc ${escape(this.song.title)}" loading="lazy"></a>`;
      };
    }
  }
  scope.PianoLessonScreen = PianoLessonScreen;
})(globalThis);
