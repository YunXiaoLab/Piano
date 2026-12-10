const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Worker } = require('node:worker_threads');
const { createApp } = require('../engine');
const { SongQueue } = require('../engine/queue');
const { atomicJson, catalog } = require('../engine/song-data');

const fixture = path.join(__dirname, 'fixtures/codex-fixture.cjs');
async function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'piano-import-test-'));
  // Cùng fixture stdin/stdout chạy trong worker để kiểm thử được cả môi trường chặn spawn.
  const spawnFixture = (command, args) => {
    const worker = new Worker(fixture, { stdin: true, stdout: true, stderr: true, argv: args });
    worker.on('exit', code => worker.emit('close', code));
    worker.kill = () => worker.terminate();
    return worker;
  };
  const app = createApp(root, { command: process.execPath, commandArgs: [fixture], spawnProcess: spawnFixture });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => { app.close(); await until(() => !app.queue.active); fs.rmSync(root, { recursive: true, force: true }); });
  const request = async (route, method = 'GET', data) => {
    const response = await fetch(base + route, { method, body: data === undefined ? undefined : JSON.stringify(data), headers: { 'Content-Type': 'application/json' } });
    return { status: response.status, value: await response.json() };
  };
  async function upload(notes = '') {
    const source = Buffer.from('MThd fixture source');
    const created = await request('/api/queue', 'POST', { title: 'Bài đàn mới', files: [{ name: 'phổ nhạc.mid', size: source.length }], notes });
    assert.equal(created.status, 201);
    const id = created.value.id;
    const response = await fetch(base + `/api/queue/${id}/files/0`, { method: 'PUT', body: source });
    assert.equal(response.status, 200);
    const queued = await request(`/api/queue/${id}/finish`, 'POST');
    assert.equal(queued.value.status, 'queued');
    return queued.value;
  }
  return { app, root, base, request, upload };
}
async function until(condition, timeout = 10000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeout) throw new Error('Hết thời gian chờ điều kiện kiểm thử.');
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}

test('upload → manual start → JSONL progress → validation → library; survives reload', async t => {
  const { app, root, base, request, upload } = await setup(t);
  const job = await upload();
  assert.equal(app.queue.active, null, 'Upload must not auto-start Codex');
  const received = [];
  const controller = new AbortController();
  const events = await fetch(base + '/api/events', { signal: controller.signal });
  const reader = events.body.getReader();
  const consume = (async () => { try { while (true) { const chunk = await reader.read(); if (chunk.done) break; received.push(Buffer.from(chunk.value).toString()); } } catch {} })();
  try {
    const start = await request(`/api/queue/${job.id}/start`, 'POST'); assert.equal(start.status, 200);
    await until(() => app.queue.get(job.id).status === 'completed');
    const saved = app.queue.get(job.id);
    assert.equal(saved.result.eventCount, 1);
    assert.deepEqual(fs.readFileSync(path.join(root, 'songs', saved.songId, 'src', saved.files[0].storedName)), Buffer.from('MThd fixture source'));
    assert.equal(catalog(root).length, 1);
    const song = await request(`/api/songs/${saved.songId}`); assert.equal(song.value.score.events[0].midi.length, 3);
    const history = (await request(`/api/queue/${job.id}`)).value.logs;
    assert(history.some(event => event.message === 'Đã chuyển nốt và đối chiếu nguồn.'));
    const snapshot = await request('/api/queue'); assert.equal(snapshot.value[0].status, 'completed');
    await until(() => received.join('').includes('completed'));
    assert(received.join('').includes('read-source-fixture'));
    const command = JSON.parse(fs.readFileSync(path.join(root, 'engine', 'queue', job.id, 'attempt_1', 'command.json')));
    assert(command.args.includes('--json')); assert(command.args.includes('workspace-write'));
    assert(!command.args.includes('--dangerously-bypass-approvals-and-sandbox'));
    const reloaded = new SongQueue(root); assert.equal(reloaded.get(job.id).status, 'completed');
  } finally { controller.abort(); await consume; }
});

test('single worker processes scheduled jobs in FIFO order', async t => {
  const { app, request, upload } = await setup(t);
  const first = await upload(); const second = await upload();
  const order = [];
  app.queue.on('update', event => { if (event.type === 'job' && event.job.status === 'running') order.push(event.job.id); });
  const response = await request('/api/queue/start', 'POST'); assert.equal(response.value.scheduled, 2);
  await until(() => [first, second].every(job => app.queue.get(job.id).status === 'completed'));
  assert.deepEqual(order, [first.id, second.id]);
});

test('failed CLI jobs retain sources, support retry; invalid output is not published', async t => {
  const { app, root, request, upload } = await setup(t);
  const job = await upload('FIXTURE_FAILURE');
  await request(`/api/queue/${job.id}/start`, 'POST');
  await until(() => app.queue.get(job.id).status === 'failed');
  assert.match(app.queue.get(job.id).error, /Lỗi đọc phổ nhạc/);
  assert.equal(catalog(root).length, 0);
  app.queue.get(job.id).notes = '';
  await request(`/api/queue/${job.id}/start`, 'POST');
  await until(() => app.queue.get(job.id).status === 'completed');
  assert.equal(app.queue.get(job.id).attempt, 2);
  const invalid = await upload('FIXTURE_INVALID');
  await request(`/api/queue/${invalid.id}/start`, 'POST');
  await until(() => app.queue.get(invalid.id).status === 'failed');
  assert.match(app.queue.get(invalid.id).error, /trường độ/);
  assert.equal(catalog(root).length, 1);
});

test('cancellation stops worker and does not publish; interrupted jobs can be recovered', async t => {
  const { app, root, request, upload } = await setup(t);
  const job = await upload('FIXTURE_CANCEL');
  await request(`/api/queue/${job.id}/start`, 'POST');
  await until(() => app.queue.active?.child);
  await request(`/api/queue/${job.id}/cancel`, 'POST');
  await until(() => !app.queue.active);
  assert.equal(app.queue.get(job.id).status, 'cancelled');
  assert.equal(catalog(root).length, 0);
  const value = { ...app.queue.get(job.id), status: 'running' };
  atomicJson(path.join(root, 'engine', 'queue', job.id, 'job.json'), value);
  const restarted = new SongQueue(root);
  assert.equal(restarted.get(job.id).status, 'interrupted');
  assert.match(restarted.get(job.id).error, /Server đã dừng/);
});

test('incomplete uploads and unsupported input cannot enter generation', async t => {
  const { request } = await setup(t);
  const bad = await request('/api/queue', 'POST', { title: 'Bài lỗi', files: [{ name: 'test.exe', size: 10 }] });
  assert.equal(bad.status, 400);
  const job = (await request('/api/queue', 'POST', { title: 'Chưa tải xong', files: [{ name: 'sheet.pdf', size: 10 }] })).value;
  assert.equal((await request(`/api/queue/${job.id}/finish`, 'POST')).status, 400);
  assert.equal((await request(`/api/queue/${job.id}/start`, 'POST')).status, 400);
});

test('unavailable executable is reported as a failed job, not a completed import', async t => {
  const { app, root, request, upload } = await setup(t);
  const { EventEmitter } = require('node:events');
  const { PassThrough } = require('node:stream');
  app.queue.spawnProcess = () => {
    const child = new EventEmitter();
    child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    setImmediate(() => { child.emit('error', new Error('spawn codex ENOENT')); child.emit('close', -1); });
    return child;
  };
  const job = await upload();
  await request(`/api/queue/${job.id}/start`, 'POST');
  await until(() => app.queue.get(job.id).status === 'failed');
  assert.match(app.queue.get(job.id).error, /ENOENT/);
  assert.equal(catalog(root).length, 0);
});
