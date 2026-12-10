(function (scope) {
  class SongPlayer {
    constructor(options = {}) {
      this.audio = options.audio || scope.PianoAudio;
      this.mediaFactory = options.mediaFactory || (() => new Audio());
      this.now = options.now || (() => performance.now());
      this.frame = options.frame || (callback => requestAnimationFrame(callback));
      this.cancelFrame = options.cancelFrame || (id => cancelAnimationFrame(id));
      this.onUpdate = options.onUpdate || (() => {});
      this.onNotice = options.onNotice || (() => {});
      this.onError = options.onError || (() => {});
      this.state = 'idle';
      this.token = 0;
      this.voices = new Set();
      this.bpm = 80;
      this.volume = 0.85;
    }
    rate(beat = this.beat) {
      const ramp = this.config?.song.playback?.rallentando;
      if (!this.rallentando || !ramp || beat <= ramp.startBeat) return this.bpm;
      const progress = Math.max(0, Math.min(1, (beat - ramp.startBeat) / (ramp.endBeat - ramp.startBeat)));
      return this.bpm / (1 + (1 / ramp.finalTempoRatio - 1) * progress);
    }
    secondsBetween(start, end) {
      const ramp = this.config?.song.playback?.rallentando;
      if (!this.rallentando || !ramp) return (end - start) * 60 / this.bpm;
      const span = ramp.endBeat - ramp.startBeat;
      const factor = 1 / ramp.finalTempoRatio - 1;
      const integral = beat => {
        const offset = Math.max(0, beat - ramp.startBeat);
        const curved = Math.min(span, offset);
        return beat + factor * curved * curved / (2 * span) + factor * Math.max(0, offset - span);
      };
      return (integral(end) - integral(start)) * 60 / this.bpm;
    }
    async play(config) {
      this.stop();
      const token = this.token;
      this.config = config;
      this.events = config.events;
      this.beat = config.section.startBeat;
      this.bpm = config.bpm;
      this.volume = config.volume;
      this.loop = config.loop;
      this.rallentando = config.rallentando;
      this.state = 'loading'; this.emit();
      try {
        // Mở AudioContext từ thao tác người dùng, trước khi chờ tải MP3.
        await this.audio.ready();
        if (token !== this.token) return false;
        this.audio.setVolume(this.volume);
        if (config.track) {
          try { await this.loadMedia(config.track, config.url); }
          catch (error) {
            if (token !== this.token) return false;
            this.releaseMedia();
            this.onNotice('Không mở được bản nghe mẫu. Đang phát bằng dữ liệu nốt tổng hợp.');
          }
        }
        if (token !== this.token) return false;
        this.state = 'playing';
        this.lastTime = this.now();
        this.resetCursor();
        this.emit();
        this.tick();
        return true;
      } catch (error) {
        if (token !== this.token) return false;
        this.stop(); this.onError(error); return false;
      }
    }
    async loadMedia(track, url) {
      const media = this.mediaFactory();
      this.media = media;
      this.track = track;
      media.preload = 'auto'; media.volume = this.volume; media.preservesPitch = true;
      await new Promise((resolve, reject) => {
        const clean = () => { clearTimeout(timer); media.removeEventListener('loadedmetadata', loaded); media.removeEventListener('error', failed); this.cancelLoading = null; };
        const loaded = () => { clean(); resolve(); };
        const failed = () => { clean(); reject(new Error('Không đọc được file âm thanh.')); };
        const timer = setTimeout(failed, 12000);
        this.cancelLoading = () => { clean(); reject(new Error('Đã dừng tải âm thanh.')); };
        media.addEventListener('loadedmetadata', loaded);
        media.addEventListener('error', failed);
        media.src = url; media.load();
      });
      if (this.media !== media) return;
      this.mediaError = () => { if (this.media === media) this.fail(new Error('Bản nghe mẫu bị gián đoạn hoặc không đọc được.')); };
      media.addEventListener('error', this.mediaError);
      media.currentTime = this.toSeconds(this.beat);
      media.playbackRate = this.rate() / track.originalBpm;
      await media.play();
    }
    toSeconds(beat) { return this.track.startSeconds + (beat - this.track.startBeat) * 60 / this.track.originalBpm; }
    resetCursor() {
      this.cursor = this.events.findIndex(event => event.startBeat + event.durationBeats > this.beat + 0.00001);
      if (this.cursor < 0) this.cursor = this.events.length;
    }
    clearVoices() { for (const voice of this.voices) voice.release(); this.voices.clear(); }
    tick() {
      if (this.state !== 'playing') return;
      const now = this.now();
      if (this.media) {
        this.beat = this.track.startBeat + (this.media.currentTime - this.track.startSeconds) * this.track.originalBpm / 60;
        this.media.playbackRate = this.rate() / this.track.originalBpm;
      } else {
        this.beat += Math.max(0, now - this.lastTime) / 1000 * this.rate() / 60;
      }
      this.lastTime = now;
      const end = this.config.section.endBeat;
      if (this.beat >= end - 0.00001 || this.media?.ended) {
        this.clearVoices();
        if (this.loop) {
          this.beat = this.config.section.startBeat;
          if (this.media) { this.media.currentTime = this.toSeconds(this.beat); if (this.media.paused) this.media.play().catch(error => this.fail(error)); }
          this.resetCursor();
        } else {
          this.beat = end; this.media?.pause(); this.state = 'ended'; this.emit(); return;
        }
      }
      if (!this.media) {
        for (const voice of this.voices) if (voice.finished) this.voices.delete(voice);
        while (this.cursor < this.events.length && this.events[this.cursor].startBeat <= this.beat + 0.005) {
          const event = this.events[this.cursor++];
          const remaining = event.startBeat + event.durationBeats - this.beat;
          if (remaining > 0) for (const midi of event.midi) this.voices.add(this.audio.start(midi, { durationSeconds: remaining * 60 / this.rate() }));
        }
      }
      this.emit();
      this.frameId = this.frame(() => this.tick());
    }
    fail(error) { this.stop(); this.onError(error); }
    emit() {
      const section = this.config?.section;
      this.onUpdate({ state: this.state, beat: this.beat || 0, progress: section ? Math.max(0, Math.min(1, (this.beat - section.startBeat) / (section.endBeat - section.startBeat))) : 0, active: this.events?.filter(event => event.startBeat <= this.beat && event.startBeat + event.durationBeats > this.beat) || [], source: this.media ? 'media' : 'synth' });
    }
    pause() {
      if (this.state !== 'playing') return;
      this.state = 'paused'; this.media?.pause(); this.cancelFrame(this.frameId); this.clearVoices(); this.emit();
    }
    async resume() {
      if (this.state !== 'paused' || this.resuming) return;
      this.resuming = true;
      const token = this.token;
      try {
        await this.audio.ready();
        if (this.media) await this.media.play();
        if (token !== this.token) return;
        this.state = 'playing'; this.lastTime = this.now(); this.resetCursor(); this.tick();
      } catch (error) { if (token === this.token) this.fail(error); }
      finally { this.resuming = false; }
    }
    seek(beat) {
      if (!this.config) return;
      this.beat = Math.max(this.config.section.startBeat, Math.min(this.config.section.endBeat, beat));
      if (this.media) this.media.currentTime = this.toSeconds(this.beat);
      this.clearVoices(); this.resetCursor(); this.lastTime = this.now(); this.emit();
    }
    setTempo(bpm) { this.bpm = bpm; if (this.config && this.state !== 'idle') this.seek(this.beat); }
    setVolume(volume) { this.volume = volume; this.audio.setVolume(volume); if (this.media) this.media.volume = volume; }
    releaseMedia() {
      this.cancelLoading?.();
      if (this.media) { if (this.mediaError) this.media.removeEventListener('error', this.mediaError); this.media.pause(); this.media.removeAttribute('src'); this.media.load(); this.media = null; }
      this.mediaError = null;
    }
    stop() {
      this.token++;
      this.cancelFrame(this.frameId);
      this.clearVoices(); this.releaseMedia(); this.state = 'idle';
    }
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { SongPlayer };
  else scope.PianoSongPlayer = SongPlayer;
})(globalThis);
