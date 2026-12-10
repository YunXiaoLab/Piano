const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { catalog } = require('../engine/song-data');
const catalogIds = () => catalog(path.resolve(__dirname, '..')).map(entry => entry.id).sort();

async function staticSite(t, options = {}) {
  const root = path.resolve(__dirname, '..');
  const requests = [], scripts = [];
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    requests.push(pathname);
    if (!pathname.startsWith('/Piano/')) { res.writeHead(404); res.end(); return; }
    const relative = decodeURIComponent(pathname.slice('/Piano/'.length));
    if (options.local && relative.startsWith('api/')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(relative === 'api/status' ? { cli: { available: true, message: 'fixture' } } : relative === 'api/songs' ? { songs: [], errors: [] } : { song: { id: 'local' }, score: { events: [] }, entry: {} }));
      return;
    }
    const file = path.resolve(root, relative);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('Not Found'); return; }
    res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}/Piano/`;
  let context;
  const document = {
    baseURI: base + 'index.html#practice/song_em_toi_003',
    createElement: () => ({ remove() {} }),
    head: { appendChild(script) {
      scripts.push(script.src);
      Promise.resolve().then(async () => {
        const response = await fetch(script.src);
        if (!response.ok) throw new Error('Missing script');
        vm.runInContext(await response.text(), context, { filename: script.src });
        script.onload();
      }).catch(() => script.onerror());
    } },
  };
  context = vm.createContext({ document, location: { protocol: 'https:', hostname: options.hostname || 'yunxiaolab.github.io' }, URL, AbortController, setTimeout, clearTimeout, fetch });
  vm.runInContext(fs.readFileSync(path.join(root, 'client/site.js'), 'utf8'), context);
  return { site: context.PianoSite, requests, scripts, base, context };
}

test('GitHub Pages loads real catalog/metadata/notes below /Piano/ without backend calls', async t => {
  const { site, requests, scripts, base } = await staticSite(t);
  assert.equal((await site.ready()).mode, 'static'); assert.equal(requests.length, 0);
  const library = await site.listSongs(); assert.deepEqual(Array.from(library.songs, song => song.id).sort(), catalogIds()); assert.equal(library.errors.length, 0);
  assert(!scripts.some(src => src.endsWith('/score.js')), 'Only load scores when selecting a song');
  let count = 0;
  for (const entry of library.songs) {
    const data = await site.getSong(entry.id); if (['song_bau_troi_moi_001', 'song_bau_troi_moi_002', 'song_em_toi_003'].includes(entry.id)) count += data.score.events.length;
    assert.equal(data.song.id, entry.id); assert.equal(data.score.songId, entry.id);
    const firstAudio = Object.values(data.song.audio)[0];
    const response = await fetch(site.fileUrl(entry.directory + firstAudio.file));
    assert.equal(response.status, 200); assert(Buffer.from(await response.arrayBuffer()).subarray(0, 3).equals(Buffer.from('ID3')));
  }
  assert.equal(count, 620);
  for (const component of ['song-info', 'section-selector', 'practice-status', 'practice-settings', 'playback-controls', 'keyboard']) {
    const response = await fetch(site.url(`client/presentation/${component}.html`)); assert.equal(response.status, 200);
  }
  assert(requests.every(request => request.startsWith('/Piano/')));
  assert(!requests.some(request => request.includes('/api/')));
  assert(site.fileUrl('songs/example/src/page 01 #.png').startsWith(base));
  assert(site.fileUrl('songs/example/src/page 01 #.png').endsWith('page%2001%20%23.png'));
});

test('static script loads are deduplicated, including concurrent song requests', async t => {
  const { site, scripts } = await staticSite(t);
  await Promise.all([site.getSong('song_em_toi_003'), site.getSong('song_em_toi_003'), site.listSongs()]);
  assert.equal(scripts.filter(src => src.endsWith('/songs/catalog.js')).length, 1);
  assert.equal(scripts.filter(src => src.endsWith('/song_em_toi_003/song.js')).length, 1);
  assert.equal(scripts.filter(src => src.endsWith('/song_em_toi_003/score.js')).length, 1);
  await assert.rejects(site.getSong('missing'), /Không tìm thấy/);
});

test('a custom static domain falls back once when the local API is absent', async t => {
  const { site, requests } = await staticSite(t, { hostname: 'piano.example.test' });
  await Promise.all([site.ready(), site.ready()]);
  assert(site.isStatic);
  assert.deepEqual(Array.from((await site.listSongs()).songs, song => song.id).sort(), catalogIds());
  assert.equal(requests.filter(request => request.includes('/api/')).length, 1);
});

test('local server mode retains API-based library and generation capabilities', async t => {
  const { site, scripts, requests } = await staticSite(t, { hostname: '127.0.0.1', local: true });
  assert.equal((await site.ready()).mode, 'local'); assert.equal(site.isStatic, false);
  assert.equal((await site.listSongs()).songs.length, 0);
  assert.equal((await site.getSong('local')).song.id, 'local');
  assert.equal(scripts.length, 0);
  assert(requests.includes('/Piano/api/songs/local'));
});

test('Som nhu vay opens with all fourteen PNG sheets and playable data on GitHub Pages', async t => {
  const { site, requests } = await staticSite(t);
  const { song, score, entry } = await site.getSong('song_som_nhu_vay_004');
  assert.equal(song.title, 'Sớm như vậy');
  assert.equal(song.source.files.length, 14);
  assert(score.events.some(event => event.hand === 'left'));
  assert(score.events.some(event => event.hand === 'right'));
  for (const file of song.source.files) {
    const response = await fetch(site.fileUrl(entry.directory + file));
    assert.equal(response.status, 200);
    assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  }
  assert(!requests.some(request => request.includes('/api/')));
});

test('the static app bootstrap opens the library and never connects the Codex queue', async t => {
  const { context, requests } = await staticSite(t);
  class Element {
    constructor() { this.dataset = {}; this.value = ''; this.hidden = true; this.innerHTML = ''; this.events = {}; this.attributes = {}; const names = new Set(); this.classList = { add: name => names.add(name), remove: name => names.delete(name), toggle: (name, active) => active ? names.add(name) : names.delete(name), contains: name => names.has(name) }; }
    addEventListener(name, callback) { this.events[name] = callback; }
    setAttribute(name, value) { this.attributes[name] = value; }
    removeAttribute(name) { delete this.attributes[name]; }
    querySelectorAll() { return []; }
    focus() {}
  }
  const html = fs.readFileSync(path.resolve(__dirname, '../index.html'), 'utf8');
  const elements = Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(match => [match[1], new Element()]));
  elements['library-filter'].value = 'all';
  const navigation = ['library', 'practice', 'import', 'queue'].map(view => { const button = new Element(); button.dataset.view = view; return button; });
  const bottom = new Element();
  context.document.body = new Element(); context.document.body.dataset.view = 'library';
  context.document.getElementById = id => elements[id];
  context.document.querySelectorAll = selector => selector === 'nav [data-view]' ? navigation : selector === '[data-local-only]' ? navigation.slice(2) : [];
  context.document.querySelector = () => bottom;
  context.window = { addEventListener() {}, scrollTo() {} };
  context.location.hash = '';
  context.history = { pushState() {}, replaceState() {} };
  context.setInterval = () => 0;
  context.PianoPracticeStore = { all: () => ({}) };
  context.PianoLessonScreen = class {};
  context.EventSource = class { constructor() { throw new Error('Static site must not connect to queue'); } };
  vm.runInContext(fs.readFileSync(path.resolve(__dirname, '../client/app.js'), 'utf8'), context);
  const deadline = Date.now() + 3000;
  while (!elements['library-grid'].innerHTML.includes('song_em_toi_003')) {
    if (Date.now() > deadline) throw new Error('Library failed to render: ' + elements['connection-warning'].textContent);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert(context.document.body.classList.contains('static-site'));
  assert.equal(elements.workbench.hidden, true);
  assert.equal(elements['library-view'].hidden, false);
  assert.equal(navigation[2].hidden, true); assert.equal(navigation[3].hidden, true);
  assert.match(elements['cli-state'].textContent, /Học đàn trực tuyến/);
  assert(!requests.some(request => request.includes('/api/')));
});
