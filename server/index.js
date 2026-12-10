const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { SongQueue } = require('./queue');
const { catalog, readScript } = require('./song-data');

const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mid': 'audio/midi', '.midi': 'audio/midi' };
const send = (res, value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
async function body(req) {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (Buffer.byteLength(text) > 512 * 1024) throw new Error('Yêu cầu quá lớn.');
  }
  return JSON.parse(text || '{}');
}

function serveFile(req, res, file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, { error: 'Không tìm thấy file.' }, 404);
  const size = fs.statSync(file).size;
  let start = 0, end = size - 1;
  const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
  if (range) { start = Number(range[1]); end = range[2] ? Math.min(Number(range[2]), end) : end; }
  if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return; }
  const headers = { 'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  const stream = fs.createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

function createApp(root, options = {}) {
  const queue = new SongQueue(root, options);
  const clients = new Set();
  const broadcast = data => {
    for (const response of clients) {
      if (response.writableLength > 1024 * 1024) { response.destroy(); clients.delete(response); }
      else response.write(`data: ${JSON.stringify(data)}\n\n`);
    }
  };
  queue.on('update', broadcast);
  const heartbeat = setInterval(() => { for (const response of clients) response.write(': heartbeat\n\n'); }, 15000);
  heartbeat.unref();
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const route = decodeURIComponent(url.pathname);
      const parts = route.split('/').filter(Boolean);
      if (route === '/api/status' && req.method === 'GET') return send(res, { cli: queue.health, activeJobId: queue.active?.job.id || null });
      if (route === '/api/events' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        res.write(`data: ${JSON.stringify({ type: 'snapshot', jobs: queue.list(), health: queue.health })}\n\n`);
        clients.add(res); req.on('close', () => clients.delete(res)); return;
      }
      if (route === '/api/queue' && req.method === 'GET') return send(res, queue.list());
      if (route === '/api/queue' && req.method === 'POST') return send(res, queue.create(await body(req)), 201);
      if (route === '/api/queue/start' && req.method === 'POST') {
        const jobs = queue.list().reverse().filter(job => job.status === 'queued');
        for (const job of jobs) queue.start(job.id);
        return send(res, { scheduled: jobs.length });
      }
      if (parts[0] === 'api' && parts[1] === 'queue' && parts[2]) {
        const job = queue.get(parts[2]);
        if (parts.length === 3 && req.method === 'GET') return send(res, { job, logs: queue.logs(job.id) });
        if (parts[3] === 'finish' && req.method === 'POST') return send(res, queue.finish(job.id));
        if (parts[3] === 'start' && req.method === 'POST') return send(res, queue.start(job.id));
        if (parts[3] === 'cancel' && req.method === 'POST') return send(res, queue.cancel(job.id));
        if (parts[3] === 'files' && /^\d+$/.test(parts[4])) {
          const file = job.files[Number(parts[4])];
          if (!file) throw new Error('File không tồn tại trong bản ghi.');
          const destination = path.join(queue.directory, job.id, 'files', file.storedName);
          if (req.method === 'GET' && file.uploaded) return serveFile(req, res, destination);
          if (req.method === 'PUT') {
            if (job.status !== 'uploading' || file.receiving) throw new Error('Không thể tải file ở trạng thái hiện tại.');
            file.receiving = true;
            let size = 0;
            try {
              await pipeline(req, new Transform({ transform(chunk, encoding, callback) {
                size += chunk.length;
                callback(size > file.size ? new Error('Dung lượng file vượt khai báo.') : null, chunk);
              } }), fs.createWriteStream(`${destination}.part`));
              if (size !== file.size) throw new Error('File tải lên chưa đầy đủ.');
              if (job.status !== 'uploading') throw new Error('Tác vụ đã được hủy.');
              fs.renameSync(`${destination}.part`, destination);
              file.uploaded = true;
              queue.log(job, 'info', `Đã nhận ${file.name} (${Math.round(size / 1024)} KB).`, 'upload');
            } finally { delete file.receiving; queue.save(job); }
            return send(res, { uploaded: true });
          }
        }
      }
      if (route === '/api/songs' && req.method === 'GET') {
        const songs = [], errors = [];
        for (const entry of catalog(root)) {
          try {
            const library = readScript(path.join(root, entry.directory, entry.songFile), 'PianoSongs');
            songs.push({ ...entry, song: library[entry.id].song });
          } catch (error) { errors.push({ id: entry.id, message: error.message }); }
        }
        return send(res, { songs, errors });
      }
      if (parts[0] === 'api' && parts[1] === 'songs' && parts[2] && req.method === 'GET') {
        const entry = catalog(root).find(entry => entry.id === parts[2]);
        if (!entry) return send(res, { error: 'Không tìm thấy bài.' }, 404);
        const song = readScript(path.join(root, entry.directory, entry.songFile), 'PianoSongs')[entry.id].song;
        const score = readScript(path.join(root, entry.directory, entry.scoreFile), 'PianoSongs')[entry.id].score;
        return send(res, { entry, song, score });
      }
      if (route.startsWith('/api/')) return send(res, { error: 'API không tồn tại.' }, 404);
      if (!['GET', 'HEAD'].includes(req.method)) return send(res, { error: 'Phương thức không hỗ trợ.' }, 405);
      const relative = route === '/' ? 'index.html' : route.replace(/^\//, '');
      if (!/^(index\.html|client\/|presentation\/|utils\/|songs\/|assets\/|Piano_[^/]+\.html)/.test(relative)) return send(res, { error: 'Không tìm thấy file.' }, 404);
      const file = path.resolve(root, relative);
      if (!file.startsWith(path.resolve(root) + path.sep)) return send(res, { error: 'Đường dẫn không hợp lệ.' }, 400);
      serveFile(req, res, file);
    } catch (error) {
      if (!res.headersSent) send(res, { error: error.message }, error.status || 400);
      else res.destroy();
    }
  });
  server.requestTimeout = 0;
  server.on('close', () => { clearInterval(heartbeat); queue.close(); for (const res of clients) res.end(); });
  const close = () => { clearInterval(heartbeat); queue.close(); for (const res of clients) res.end(); server.close(); server.closeIdleConnections(); };
  return { server, queue, close };
}

if (require.main === module) {
  const root = path.resolve(__dirname, '..');
  const app = createApp(root);
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  app.server.listen(port, host, () => {
    const bound = app.server.address();
    const wildcard = bound.address === '0.0.0.0' || bound.address === '::';
    const localHost = wildcard ? '127.0.0.1' : bound.address.includes(':') ? `[${bound.address}]` : bound.address;
    console.log(`Đang lắng nghe: ${bound.address}:${bound.port}`);
    console.log(`Trên máy này: http://${localHost}:${bound.port}`);
    if (wildcard) {
      let found = false;
      try {
        const seen = new Set();
        for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
          for (const address of addresses || []) {
            if (!['IPv4', 4].includes(address.family) || address.internal || address.address.startsWith('169.254.') || seen.has(address.address)) continue;
            seen.add(address.address); found = true;
            console.log(`Điện thoại cùng mạng (${name}): http://${address.address}:${bound.port}`);
          }
        }
      } catch {}
      if (!found) console.log(`Điện thoại: dùng IPv4 Wi-Fi/Ethernet trong ipconfig, mở http://<IPv4>:${bound.port}`);
    }
    console.log(`Hàng chờ: ${app.queue.directory}`);
    app.queue.checkCli();
  });
  app.server.on('error', error => { console.error(error.message); process.exitCode = 1; app.close(); });
  process.once('SIGINT', app.close);
  process.once('SIGTERM', app.close);
}

module.exports = { createApp };
