// Cùng một giao diện dùng được với server local hoặc host tĩnh dưới một subpath.
(function (scope) {
  const base = new URL('./', document.baseURI);
  const scripts = new Map();
  let mode = 'unknown';
  let initialization;
  const url = relative => new URL(String(relative).replace(/^\/+/, ''), base).href;
  const fileUrl = relative => url(String(relative).split('/').filter(Boolean).map(encodeURIComponent).join('/'));

  async function request(relative, options = {}) {
    const response = await fetch(url(relative), { ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });
    let data;
    try { data = await response.json(); }
    catch { throw new Error('Server không trả về dữ liệu hợp lệ.'); }
    if (!response.ok) throw new Error(data.error || 'Yêu cầu không thành công.');
    return data;
  }

  function ready() {
    if (initialization) return initialization;
    initialization = (async () => {
      if (location.protocol !== 'file:' && !/(^|\.)github\.io$/i.test(location.hostname)) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2500);
        try {
          const response = await fetch(url('api/status'), { signal: controller.signal });
          if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
            const status = await response.json();
            if (status.cli && 'available' in status.cli) { mode = 'local'; return { mode, cli: status.cli }; }
          }
        } catch {} finally { clearTimeout(timer); }
      }
      mode = 'static';
      return { mode };
    })();
    return initialization;
  }

  function loadScript(relative) {
    const src = url(relative);
    if (scripts.has(src)) return scripts.get(src);
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const failed = () => { clearTimeout(timer); script.remove(); scripts.delete(src); reject(new Error(`Không tải được dữ liệu: ${relative}`)); };
      const timer = setTimeout(failed, 15000);
      script.src = src;
      script.onload = () => { clearTimeout(timer); resolve(); };
      script.onerror = failed;
      document.head.appendChild(script);
    });
    scripts.set(src, promise);
    return promise;
  }

  async function entries() {
    await loadScript('songs/catalog.js');
    if (!Array.isArray(scope.PianoSongCatalog)) throw new Error('Danh sách bài chưa hợp lệ.');
    return scope.PianoSongCatalog;
  }
  async function metadata(entry) {
    await loadScript(entry.directory + entry.songFile);
    const song = scope.PianoSongs?.[entry.id]?.song;
    if (!song || song.id !== entry.id) throw new Error(`Thiếu thông tin bài ${entry.id}.`);
    return song;
  }
  async function listSongs() {
    await ready();
    if (mode === 'local') return request('api/songs');
    const results = await Promise.allSettled((await entries()).map(async entry => ({ ...entry, song: await metadata(entry) })));
    return {
      songs: results.filter(result => result.status === 'fulfilled').map(result => result.value),
      errors: results.filter(result => result.status === 'rejected').map(result => ({ message: result.reason.message })),
    };
  }
  async function getSong(id) {
    await ready();
    if (mode === 'local') return request(`api/songs/${encodeURIComponent(id)}`);
    const entry = (await entries()).find(entry => entry.id === id);
    if (!entry) throw new Error('Không tìm thấy bài trong thư viện.');
    const [song] = await Promise.all([metadata(entry), loadScript(entry.directory + entry.scoreFile)]);
    const score = scope.PianoSongs?.[id]?.score;
    if (!score || score.songId !== id || !Array.isArray(score.events)) throw new Error('Dữ liệu nốt của bài chưa hợp lệ.');
    return { entry, song, score };
  }

  scope.PianoSite = Object.freeze({ ready, url, fileUrl, request, listSongs, getSong, get isStatic() { return mode === 'static'; } });
})(globalThis);
