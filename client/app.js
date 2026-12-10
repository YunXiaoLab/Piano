(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const fileUrl = value => PianoSite.fileUrl(value);
  const statuses = { uploading: 'Đang tải nguồn', queued: 'Chờ sinh dữ liệu', scheduled: 'Đã lên lịch', running: 'Đang sinh dữ liệu', validating: 'Đang kiểm tra', completed: 'Hoàn tất', failed: 'Có lỗi', cancelled: 'Đã hủy', interrupted: 'Bị gián đoạn' };
  const busy = new Set(['scheduled', 'running', 'validating']);
  const jobs = new Map();
  const logs = new Map();
  let selectedId = null;
  let files = [];
  let uploading = false;
  let activeUpload = null;
  let library = [];
  let cli = { available: null };
  let toastTimer;
  const lesson = new PianoLessonScreen({
    root: $('practice-view'),
    onChooseSong: () => setView('library'),
    onFreePiano: () => openFreePiano(),
    onSaved: () => { if (document.body.dataset.view === 'library') renderLibrary(); },
    onTitle: title => { if (document.body.dataset.view === 'practice') { $('breadcrumb').textContent = title; document.title = `Piano Lab · ${title}`; } },
  });

  async function api(url, options = {}) {
    return PianoSite.request(url, options);
  }
  function toast(message, error = false) {
    clearTimeout(toastTimer);
    $('toast').textContent = message;
    $('toast').classList.toggle('error', error);
    $('toast').hidden = false;
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 5500);
  }
  function setView(view, updateUrl = true) {
    if (!['import', 'queue', 'library', 'practice'].includes(view)) view = 'library';
    if (PianoSite.isStatic && ['import', 'queue'].includes(view)) { view = 'library'; history.replaceState(null, '', '#library'); }
    if (document.body.dataset.view === 'practice' && view !== 'practice') lesson.hide();
    const previousView = document.body.dataset.view;
    document.body.dataset.view = view;
    const info = {
      import: ['Thêm nhạc', 'Thêm một bài nhạc mới', 'Đưa bản nhạc của bạn vào đây. Để Codex chuẩn bị phần còn lại.'],
      queue: ['Hàng chờ', 'Từng bước, thành bản nhạc', 'Theo dõi hoạt động thật từ Codex CLI. Tác vụ tiếp tục chạy khi bạn chuyển trang.'],
      library: ['Thư viện', 'Những bài nhạc của bạn', 'Mỗi phiên bản là một cách mới để bắt đầu luyện tập.'],
      practice: ['Học đàn', 'Chạm phím, tìm giai điệu', 'Nghe, luyện từng nốt và tiếp tục từ nơi bạn đã dừng.'],
    }[view];
    $('breadcrumb').textContent = info[0]; $('page-title').textContent = info[1]; $('page-description').textContent = info[2];
    document.title = `Piano Lab · ${info[0]}`;
    document.querySelectorAll('nav [data-view]').forEach(button => { const active = button.dataset.view === view; button.classList.toggle('active', active); if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current'); });
    $('library-view').hidden = view !== 'library';
    $('workbench').hidden = !['import', 'queue'].includes(view);
    $('practice-view').hidden = view !== 'practice';
    $('generate-all').hidden = !['import', 'queue'].includes(view);
    if (view === 'practice') lesson.show();
    if (view === 'library') loadLibrary();
    if (previousView !== view) { window.scrollTo(0, 0); $('page-title').tabIndex = -1; $('page-title').focus({ preventScroll: true }); }
    if (updateUrl) {
      const hash = view === 'practice' && lesson.song ? `#practice/${encodeURIComponent(lesson.song.id)}` : view === 'practice' && lesson.freeMode ? '#practice/free' : `#${view}`;
      if (location.hash !== hash) history.pushState(null, '', hash);
    }
  }
  async function startLesson(id, updateUrl = true) {
    stopPreview();
    if ($('song-dialog').open) $('song-dialog').close();
    setView('practice', updateUrl);
    await lesson.load(id);
    if (document.body.dataset.view === 'practice' && lesson.song?.id === id) history.replaceState(null, '', `#practice/${encodeURIComponent(id)}`);
  }
  async function openFreePiano(updateUrl = true) {
    setView('practice', updateUrl); await lesson.freeStandalone();
    if (document.body.dataset.view === 'practice') history.replaceState(null, '', '#practice/free');
  }
  function route() {
    const [view = 'library', id] = location.hash.slice(1).split('/');
    if (view === 'practice' && id === 'free') openFreePiano(false);
    else if (view === 'practice' && id) startLesson(decodeURIComponent(id), false);
    else setView(view || 'library', false);
  }
  window.addEventListener('popstate', route);
  document.querySelectorAll('nav [data-view]').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));

  const humanSize = size => size >= 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`;
  function addFiles(incoming) {
    if (uploading) return;
    const allowed = /\.(pdf|png|jpe?g|webp|mid|midi|xml|musicxml|mxl|mp3|wav|flac|m4a)$/i;
    for (const file of incoming) {
      if (!allowed.test(file.name)) { toast(`Định dạng chưa hỗ trợ: ${file.name}`, true); continue; }
      if (!file.size || file.size > 128 * 1024 * 1024) { toast(`File cần có dung lượng từ 1 byte đến 128 MB: ${file.name}`, true); continue; }
      if (files.some(item => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)) continue;
      if (files.length >= 50) { toast('Tối đa 50 file trong một lần thêm bài.', true); break; }
      files.push(file);
    }
    if (!$('song-title').value.trim() && files[0]) $('song-title').value = files[0].name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
    renderFiles();
  }
  function renderFiles() {
    $('selected-files').innerHTML = files.map((file, index) => `<li><span class="file-type">${escape(file.name.split('.').pop().toUpperCase())}</span><span class="file-name" title="${escape(file.name)}">${escape(file.name)}</span><span class="file-size">${humanSize(file.size)}</span><button class="remove-file" data-index="${index}" type="button" aria-label="Bỏ ${escape(file.name)}" ${uploading ? 'disabled' : ''}>×</button></li>`).join('');
  }
  $('dropzone').addEventListener('click', () => { if (!uploading) $('source-files').click(); });
  $('source-files').addEventListener('change', event => { addFiles(event.target.files); event.target.value = ''; });
  $('selected-files').addEventListener('click', event => {
    const button = event.target.closest('[data-index]');
    if (button && !uploading) { files.splice(Number(button.dataset.index), 1); renderFiles(); }
  });
  for (const name of ['dragenter', 'dragover']) $('dropzone').addEventListener(name, event => { event.preventDefault(); $('dropzone').classList.add('dragover'); });
  for (const name of ['dragleave', 'drop']) $('dropzone').addEventListener(name, event => { event.preventDefault(); $('dropzone').classList.remove('dragover'); });
  $('dropzone').addEventListener('drop', event => addFiles(event.dataTransfer.files));
  window.addEventListener('dragover', event => event.preventDefault());
  window.addEventListener('drop', event => event.preventDefault());

  function uploadFile(job, file, index, onProgress) {
    return new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open('PUT', PianoSite.url(`api/queue/${job.id}/files/${index}`));
      request.upload.onprogress = event => { if (event.lengthComputable) onProgress(event.loaded); };
      request.onabort = () => reject(new Error('Đã hủy tải file.'));
      request.onerror = () => reject(new Error('Mất kết nối trong lúc tải file.'));
      request.onloadend = () => { if (activeUpload?.request === request) activeUpload = null; };
      request.onload = () => {
        let data;
        try { data = JSON.parse(request.responseText); } catch { reject(new Error('Server trả về dữ liệu không hợp lệ.')); return; }
        if (request.status >= 400) reject(new Error(data.error)); else resolve();
      };
      activeUpload = { jobId: job.id, request };
      request.send(file);
    });
  }
  $('import-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (uploading) return;
    if (!files.length) { toast('Hãy chọn ít nhất một file nguồn.', true); $('dropzone').focus(); return; }
    if (files.reduce((sum, file) => sum + file.size, 0) > 512 * 1024 * 1024) { toast('Tổng dung lượng tối đa 512 MB mỗi bài.', true); return; }
    const values = Object.fromEntries(new FormData(event.target));
    const selected = [...files];
    let job;
    uploading = true;
    $('upload-button').disabled = true;
    $('dropzone').disabled = true;
    event.target.querySelectorAll('input, textarea').forEach(input => input.disabled = true);
    renderFiles();
    $('upload-status').hidden = false;
    $('upload-progress').value = 0; $('upload-percent').textContent = '0%';
    $('form-message').textContent = '';
    try {
      job = await api('/api/queue', { method: 'POST', body: JSON.stringify({ ...values, files: selected.map(file => ({ name: file.name, size: file.size })) }) });
      jobs.set(job.id, job); await selectJob(job.id);
      const total = selected.reduce((sum, file) => sum + file.size, 0);
      let completed = 0;
      for (let index = 0; index < selected.length; index++) {
        const file = selected[index];
        $('upload-label').textContent = `Đang tải ${index + 1}/${selected.length}: ${file.name}`;
        await uploadFile(job, file, index, loaded => {
          const percent = Math.round((completed + loaded) / total * 100);
          $('upload-progress').value = percent; $('upload-percent').textContent = `${percent}%`;
        });
        completed += file.size;
      }
      job = await api(`/api/queue/${job.id}/finish`, { method: 'POST' });
      jobs.set(job.id, job);
      $('import-form').reset(); files = [];
      $('form-message').className = 'form-message success';
      $('form-message').textContent = 'Đã thêm vào hàng chờ. Bấm “Sinh dữ liệu” ở bên phải để bắt đầu.';
      $('upload-progress').value = 100; $('upload-percent').textContent = '100%'; $('upload-label').textContent = 'Đã lưu toàn bộ file nguồn';
      toast('Đã thêm vào hàng chờ. File nguồn đã được lưu trên máy.');
    } catch (error) {
      $('form-message').className = 'form-message'; $('form-message').textContent = error.message;
      toast(error.message, true);
      if (job) api(`/api/queue/${job.id}/cancel`, { method: 'POST' }).catch(() => {});
    } finally {
      uploading = false;
      $('upload-button').disabled = false; $('dropzone').disabled = false;
      event.target.querySelectorAll('input, textarea').forEach(input => input.disabled = false);
      renderFiles(); renderQueue(); renderDetail();
    }
  });

  function renderQueue() {
    const list = [...jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const pending = list.filter(job => ['queued', 'scheduled', 'running', 'validating', 'uploading'].includes(job.status)).length;
    $('queue-count').textContent = pending;
    $('list-count').textContent = list.length;
    $('generate-all').disabled = !list.some(job => job.status === 'queued') || cli.available !== true;
    if (!list.length) return;
    $('queue-list').innerHTML = list.map(job => `<button type="button" class="queue-card ${job.id === selectedId ? 'selected' : ''}" data-job="${escape(job.id)}"><span class="queue-symbol">${job.status === 'completed' ? '✓' : '♫'}</span><span class="queue-info"><strong>${escape(job.title)}</strong><small>${job.files.length} file · ${escape(job.variant || job.artist || 'Phiên bản mới')}</small></span><span class="badge ${escape(job.status)}">${statuses[job.status] || job.status}</span></button>`).join('');
  }
  $('queue-list').addEventListener('click', event => { const button = event.target.closest('[data-job]'); if (button) selectJob(button.dataset.job); });
  async function selectJob(id) {
    selectedId = id;
    renderQueue(); renderDetail(); renderLogs();
    try {
      const data = await api(`/api/queue/${id}`);
      jobs.set(id, data.job);
      if (!logs.has(id)) logs.set(id, new Map());
      for (const entry of data.logs) logs.get(id).set(entry.sequence, entry);
      if (selectedId === id) { renderDetail(); renderLogs(); }
    } catch (error) { toast(error.message, true); }
  }
  function renderDetail() {
    const job = jobs.get(selectedId);
    $('detail-empty').hidden = !!job; $('job-detail').hidden = !job;
    if (!job) return;
    $('detail-title').textContent = job.title;
    $('detail-status').textContent = statuses[job.status] || job.status;
    $('detail-status').className = `badge ${job.status}`;
    $('detail-files').textContent = `${job.files.length} file nguồn · Lần chạy ${job.attempt}`;
    updateTime();
    const canStart = ['queued', 'failed', 'interrupted', 'cancelled'].includes(job.status) && job.files.every(file => file.uploaded);
    $('start-job').hidden = !canStart;
    $('start-job').disabled = cli.available !== true;
    $('start-job').firstChild.textContent = job.status === 'queued' ? 'Sinh dữ liệu ' : 'Sinh lại dữ liệu ';
    $('cancel-job').hidden = !['uploading', 'queued', 'scheduled', 'running'].includes(job.status);
    $('open-result').hidden = job.status !== 'completed';
    $('job-error').hidden = !job.error;
    $('job-error').textContent = job.error || '';
    const stage = { uploading: 0, queued: 1, scheduled: 1, running: 2, validating: 3, completed: 5 }[job.status] ?? -1;
    $('pipeline').querySelectorAll('li').forEach((element, index) => { element.classList.toggle('done', index < stage); element.classList.toggle('current', index === stage); });
    $('source-details').innerHTML = `<code>/engine/queue/${escape(job.id)}/</code><code>Đích: /songs/${escape(job.songId)}/</code>${job.files.map((file, index) => file.uploaded ? `<a href="/api/queue/${encodeURIComponent(job.id)}/files/${index}" target="_blank" rel="noopener">↗ ${escape(file.name)} <span class="file-size">${humanSize(file.size)}</span></a>` : `<p>${escape(file.name)} · chưa tải xong</p>`).join('')}`;
  }
  function updateTime() {
    const job = jobs.get(selectedId);
    if (!job) return;
    if (!job.startedAt) { $('detail-time').textContent = new Date(job.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }); return; }
    const seconds = Math.max(0, Math.floor(((job.finishedAt ? new Date(job.finishedAt) : new Date()) - new Date(job.startedAt)) / 1000));
    $('detail-time').textContent = `${busy.has(job.status) ? 'Đang chạy' : 'Thời gian'} · ${Math.floor(seconds / 60)}p ${seconds % 60}s`;
  }
  setInterval(updateTime, 1000);
  function renderLogs() {
    const entries = [...(logs.get(selectedId)?.values() || [])].sort((a, b) => a.sequence - b.sequence).slice(-300);
    const oldPosition = $('activity-log').scrollTop;
    const job = jobs.get(selectedId);
    $('activity-log').innerHTML = entries.length ? entries.map(entry => `<div class="log-line ${escape(entry.level)}"><time>${new Date(entry.time).toLocaleTimeString('vi-VN')}</time><span>${escape(entry.message)}</span></div>`).join('') : `<div class="log-placeholder">${job && busy.has(job.status) ? 'Đang chờ sự kiện từ Codex CLI…' : 'Nhật ký xử lý sẽ xuất hiện ở đây.'}</div>`;
    $('activity-log').scrollTop = $('auto-scroll').checked ? $('activity-log').scrollHeight : oldPosition;
  }
  $('auto-scroll').addEventListener('change', renderLogs);
  async function action(action, id = selectedId) {
    try {
      const job = await api(`/api/queue/${id}/${action}`, { method: 'POST' });
      jobs.set(job.id, job); renderQueue(); renderDetail();
      if (action === 'start') toast('Đã nhận yêu cầu. Bạn có thể theo dõi tiến trình ở khung hoạt động.');
    } catch (error) { toast(error.message, true); }
  }
  $('start-job').addEventListener('click', () => action('start'));
  $('cancel-job').addEventListener('click', () => action('cancel'));
  $('generate-all').addEventListener('click', async () => {
    $('generate-all').disabled = true;
    try { const result = await api('/api/queue/start', { method: 'POST' }); toast(`Đã lên lịch ${result.scheduled} bài. Các bài được xử lý lần lượt.`); }
    catch (error) { toast(error.message, true); }
    finally { renderQueue(); }
  });
  $('open-result').addEventListener('click', () => { const job = jobs.get(selectedId); setView('library'); openSong(job.songId); });
  $('free-piano').addEventListener('click', () => openFreePiano());

  function setHealth(health) {
    cli = health;
    $('cli-state').textContent = health.available ? `● ${health.message}` : health.available === false ? '● Codex chưa sẵn sàng' : 'Đang kiểm tra Codex CLI…';
    $('cli-state').className = `cli-state ${health.available ? 'ready' : health.available === false ? 'error' : ''}`;
    $('cli-state').title = health.message || '';
    if (health.available === false) { $('connection-warning').textContent = health.message; $('connection-warning').hidden = false; }
    renderQueue(); renderDetail();
  }
  function connectQueue() {
  const events = new EventSource(PianoSite.url('api/events'));
  events.onopen = () => {
    $('live-label').textContent = '● LIVE'; $('live-label').classList.remove('offline');
    if (cli.available !== false) $('connection-warning').hidden = true;
  };
  events.onerror = () => {
    $('live-label').textContent = '● ĐANG KẾT NỐI LẠI'; $('live-label').classList.add('offline');
    $('connection-warning').textContent = location.protocol === 'file:' ? 'Mở ứng dụng qua http://127.0.0.1:3000 sau khi chạy npm start để tải file và gọi Codex CLI.' : 'Mất kết nối với server local. Đang tự kết nối lại; tiến trình sẽ được đồng bộ khi có kết nối.';
    $('connection-warning').hidden = false;
  };
  events.onmessage = event => {
    const data = JSON.parse(event.data);
    if (data.type === 'snapshot') {
      jobs.clear(); for (const job of data.jobs) jobs.set(job.id, job);
      setHealth(data.health); renderQueue();
      if (jobs.size) selectJob(jobs.has(selectedId) ? selectedId : data.jobs[0].id);
    } else if (data.type === 'health') setHealth(data.health);
    else if (data.type === 'job') {
      const previous = jobs.get(data.job.id);
      jobs.set(data.job.id, data.job); renderQueue();
      if (data.job.status === 'cancelled' && activeUpload?.jobId === data.job.id) activeUpload.request.abort();
      if (!selectedId) selectJob(data.job.id);
      if (selectedId === data.job.id) renderDetail();
      if (data.job.status === 'completed' && previous?.status !== 'completed') { toast(`Đã thêm “${data.job.title}” vào thư viện.`); loadLibrary(); }
    } else if (data.type === 'log') {
      if (!logs.has(data.jobId)) logs.set(data.jobId, new Map());
      const entries = logs.get(data.jobId); entries.set(data.event.sequence, data.event);
      if (entries.size > 300) entries.delete(entries.keys().next().value);
      if (selectedId === data.jobId) renderLogs();
    }
  };
  }

  async function loadLibrary() {
    try {
      const data = await PianoSite.listSongs(); library = data.songs;
      $('library-count').textContent = library.length;
      renderLibrary();
      if (data.errors.length) toast(`${data.errors.length} bản ghi thư viện cần kiểm tra lại dữ liệu.`, true);
    } catch (error) { if (document.body.dataset.view === 'library') toast(error.message, true); }
  }
  function renderLibrary() {
    const query = $('library-search').value.toLocaleLowerCase('vi');
    const filter = $('library-filter').value;
    const progress = PianoPracticeStore.all();
    const results = library.filter(item => `${item.title} ${item.artist} ${item.variant}`.toLocaleLowerCase('vi').includes(query) && (filter !== 'recent' || progress[item.id]) && (filter !== 'review' || item.song.review?.status !== 'reviewed'));
    if (filter === 'recent') results.sort((a, b) => progress[b.id].updatedAt.localeCompare(progress[a.id].updatedAt));
    $('library-summary').textContent = `${results.length} phiên bản bài hát`;
    $('library-grid').innerHTML = results.map(item => {
      const saved = progress[item.id];
      const percent = saved?.total ? Math.min(100, Math.round(saved.index / saved.total * 100)) : 0;
      const resume = saved?.index > 0 && saved.index < saved.total;
      return `<article class="song-card"><div class="song-art" aria-hidden="true">♫</div><div class="song-card-copy"><h2>${escape(item.title)}</h2><p>${escape(item.artist || 'Chưa có nghệ sĩ')}</p><p class="variant">${escape(item.variant)}</p><p class="song-review-tag">${item.song.review?.status === 'reviewed' ? '✓ Đã đối chiếu' : '○ Có ghi chú cần đối chiếu'}</p>${saved ? `<div class="song-card-progress" aria-label="Tiến độ ${percent}%"><span style="width:${percent}%"></span></div><span class="song-card-last">${saved.index} / ${saved.total} nốt của đoạn gần nhất · ${new Date(saved.updatedAt).toLocaleDateString('vi-VN')}</span>` : ''}</div><div class="song-card-footer"><span>${escape(item.song.defaultBpm)} BPM</span><div class="song-card-actions"><button class="button secondary" type="button" data-song="${escape(item.id)}" aria-label="Chi tiết ${escape(item.title)}">Chi tiết</button><button class="button primary" type="button" data-learn="${escape(item.id)}">${resume ? 'Tiếp tục' : 'Luyện bài'} →</button></div></div></article>`;
    }).join('') || `<div class="empty-state"><strong>Chưa tìm thấy bài phù hợp.</strong><p>Thử đổi từ khóa hoặc bộ lọc.</p>${PianoSite.isStatic ? '' : '<button class="button primary library-empty-action" type="button" data-library-action="import">Thêm nhạc ＋</button>'}</div>`;
  }
  $('library-search').addEventListener('input', renderLibrary);
  $('library-filter').addEventListener('change', renderLibrary);
  $('library-grid').addEventListener('click', event => {
    const learn = event.target.closest('[data-learn]'); if (learn) { startLesson(learn.dataset.learn); return; }
    const button = event.target.closest('[data-song]'); if (button) openSong(button.dataset.song);
    if (event.target.closest('[data-library-action="import"]')) setView('import');
  });
  async function openSong(id) {
    try {
      const { song, score, entry } = await PianoSite.getSong(id);
      const tracks = Object.entries(song.audio || {});
      $('song-preview').innerHTML = `
        <div class="preview-intro"><h1>${escape(song.title)}</h1><p>${escape(song.artist)} · ${escape(song.variant)}</p></div>
        <div class="preview-stats"><span>${song.defaultBpm} BPM</span><span>${score.events.length} sự kiện nốt</span><span>${song.sections.length} đoạn luyện</span></div>
        <section class="preview-section"><h2>Nghe bản mẫu</h2>${tracks.map(([key, track]) => `<div class="preview-track"><p class="preview-track-label">${escape(track.label || key)}</p><audio controls preload="none" aria-label="Nghe ${escape(track.label || key)}" src="${fileUrl(entry.directory + track.file)}"></audio></div>`).join('') || '<p>Phiên bản này chưa có file nghe mẫu.</p>'}</section>
        <section class="preview-section"><h2>Ghi chú đối chiếu</h2><p>${song.review?.status === 'reviewed' ? 'Đã đối chiếu' : 'Cần đối chiếu với phổ nhạc'}</p>${song.review?.notes?.length ? `<ul>${song.review.notes.map(note => `<li class="review-note">${escape(note)}</li>`).join('')}</ul>` : '<p>Chưa có ghi chú bổ sung.</p>'}</section>
        <section class="preview-section"><h2>Phổ nhạc gốc</h2>${(song.source?.files || []).map(file => `<a class="preview-source" href="${fileUrl(entry.directory + file)}" target="_blank" rel="noopener">↗ ${escape(file.split('/').pop())}</a>`).join('') || '<p>Chưa có phổ nhạc gốc.</p>'}</section>`;
      const start = document.createElement('div'); start.className = 'preview-start';
      const button = document.createElement('button'); button.type = 'button'; button.className = 'button primary'; button.textContent = 'Vào trang học đàn →'; button.onclick = () => startLesson(song.id); start.append(button);
      $('song-preview').insertBefore(start, $('song-preview').querySelector('.preview-stats'));
      const sections = document.createElement('div'); sections.className = 'preview-sections';
      sections.innerHTML = song.sections.slice(0, 8).map(section => `<span>${escape(section.label)}</span>`).join('');
      start.after(sections);
      if (!$('song-dialog').open) $('song-dialog').showModal();
    } catch (error) { toast(error.message, true); }
  }
  function stopPreview() { $('song-preview').querySelectorAll('audio').forEach(audio => audio.pause()); }
  $('close-dialog').addEventListener('click', () => $('song-dialog').close());
  $('song-dialog').addEventListener('close', stopPreview);
  $('song-dialog').addEventListener('click', event => { if (event.target === $('song-dialog')) { const rect = event.target.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) event.target.close(); } });
  PianoSite.ready().then(runtime => {
    if (runtime.mode === 'static') {
      document.body.classList.add('static-site');
      $('cli-state').textContent = '● Học đàn trực tuyến';
      $('cli-state').className = 'cli-state ready';
      $('connection-warning').hidden = true;
      document.querySelector('.sidebar-bottom').innerHTML = '<span class="local-light"></span> Thư viện học đàn<small>Tiến trình lưu trên trình duyệt này.</small>';
    } else {
      document.querySelectorAll('[data-local-only]').forEach(element => { element.hidden = false; });
      setHealth(runtime.cli);
      connectQueue();
    }
    route();
    if (document.body.dataset.view !== 'library') loadLibrary();
  }).catch(error => { $('connection-warning').textContent = error.message; $('connection-warning').hidden = false; });
})();
