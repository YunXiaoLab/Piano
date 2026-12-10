const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { EventEmitter } = require('node:events');
const { atomicJson, publish } = require('./song-data');
const generationPrompt = require('./generation-prompt');

const allowed = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.mid', '.midi', '.xml', '.musicxml', '.mxl', '.mp3', '.wav', '.flac', '.m4a']);
const terminal = new Set(['completed', 'failed', 'cancelled', 'interrupted']);
const MAX_FILE = 128 * 1024 * 1024;
const MAX_TOTAL = 512 * 1024 * 1024;
const slugify = title => title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'bai_moi';

class SongQueue extends EventEmitter {
  constructor(root, options = {}) {
    super();
    this.root = root;
    this.directory = path.join(root, 'engine', 'queue');
    this.command = options.command || process.env.CODEX_BIN || 'codex';
    this.commandArgs = options.commandArgs || [];
    this.spawnProcess = options.spawnProcess || spawn;
    this.jobs = new Map();
    this.active = null;
    this.health = { available: null, message: 'Đang kiểm tra Codex CLI…' };
    fs.mkdirSync(this.directory, { recursive: true });
    fs.mkdirSync(path.join(root, 'songs'), { recursive: true });
    for (const entry of fs.readdirSync(this.directory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const file = path.join(this.directory, entry.name, 'job.json');
      if (!fs.existsSync(file)) continue;
      try {
        const job = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (job.id !== entry.name) continue;
        for (const file of job.files) delete file.receiving;
        job.logSequence = this.logs(job.id).at(-1)?.sequence || 0;
        if (['running', 'validating'].includes(job.status)) {
          job.status = 'interrupted';
          job.finishedAt = new Date().toISOString();
          job.error = 'Server đã dừng trong lần chạy trước. Bạn có thể sinh lại dữ liệu.';
          atomicJson(file, job);
        } else if (job.status === 'scheduled') {
          job.status = 'queued';
          atomicJson(file, job);
        }
        this.jobs.set(job.id, job);
      } catch (error) { console.error(`Không đọc được ${file}: ${error.message}`); }
    }
  }

  async checkCli() {
    try {
      const { stdout } = await promisify(execFile)(this.command, [...this.commandArgs, '--version'], { windowsHide: true, timeout: 8000 });
      this.health = { available: true, message: stdout.trim() || 'Codex CLI sẵn sàng' };
    } catch (error) {
      this.health = { available: false, message: `Không gọi được Codex CLI: ${error.message}. Chạy server từ terminal của bạn; kiểm tra PATH hoặc biến CODEX_BIN nếu không tìm thấy lệnh.` };
    }
    this.emit('update', { type: 'health', health: this.health });
    return this.health;
  }

  list() { return [...this.jobs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  get(id) { const job = this.jobs.get(id); if (!job) throw Object.assign(new Error('Không tìm thấy bản ghi hàng chờ.'), { status: 404 }); return job; }
  save(job) {
    job.updatedAt = new Date().toISOString();
    atomicJson(path.join(this.directory, job.id, 'job.json'), job);
    this.emit('update', { type: 'job', job });
  }
  log(job, level, message, kind = 'activity') {
    const event = { sequence: ++job.logSequence, time: new Date().toISOString(), level, kind, message: String(message).slice(0, 12000) };
    fs.appendFileSync(path.join(this.directory, job.id, 'events.jsonl'), JSON.stringify(event) + '\n');
    this.emit('update', { type: 'log', jobId: job.id, event });
  }
  logs(id) {
    const file = path.join(this.directory, id, 'events.jsonl');
    if (!fs.existsSync(file)) return [];
    const handle = fs.openSync(file, 'r');
    try {
      const size = fs.fstatSync(handle).size;
      const start = Math.max(0, size - 256 * 1024);
      const buffer = Buffer.alloc(size - start);
      fs.readSync(handle, buffer, 0, buffer.length, start);
      const lines = buffer.toString('utf8').split('\n');
      if (start > 0) lines.shift();
      return lines.filter(Boolean).flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } }).slice(-300);
    } finally { fs.closeSync(handle); }
  }

  create(input) {
    const title = String(input.title || '').trim().slice(0, 200);
    if (!title) throw new Error('Hãy nhập tên bài.');
    if (!Array.isArray(input.files) || !input.files.length || input.files.length > 50) throw new Error('Chọn từ 1 đến 50 file nguồn.');
    let total = 0;
    const files = input.files.map((file, index) => {
      const name = path.basename(String(file.name || '').replaceAll('\\', '/'));
      if (!allowed.has(path.extname(name).toLowerCase())) throw new Error(`Chưa hỗ trợ định dạng: ${name}`);
      if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > MAX_FILE) throw new Error(`File phải có dung lượng từ 1 byte đến 128 MB: ${name}`);
      total += file.size;
      return { name, size: file.size, storedName: `${String(index + 1).padStart(2, '0')}_${name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 160)}`, uploaded: false };
    });
    if (total > MAX_TOTAL) throw new Error('Tổng dung lượng tối đa 512 MB mỗi bài.');
    let number = Date.now();
    while (this.jobs.has(`q_${number}`)) number++;
    const id = `q_${number}`;
    const slug = slugify(title);
    const job = { id, songId: `song_${slug}_${number}`, slug, title, artist: String(input.artist || '').slice(0, 200), variant: String(input.variant || '').slice(0, 200), notes: String(input.notes || '').slice(0, 10000), files, status: 'uploading', createdAt: new Date().toISOString(), attempt: 0, logSequence: 0, error: null };
    fs.mkdirSync(path.join(this.directory, id, 'files'), { recursive: true });
    this.jobs.set(id, job);
    this.save(job);
    this.log(job, 'info', 'Đã tạo bản ghi. Đang nhận file nguồn.', 'upload');
    return job;
  }

  finish(id) {
    const job = this.get(id);
    if (job.status !== 'uploading' || !job.files.every(f => f.uploaded)) throw new Error('Chưa nhận đủ file nguồn.');
    job.status = 'queued';
    this.log(job, 'success', 'Đã thêm vào hàng chờ. Bấm “Sinh dữ liệu” để bắt đầu.', 'queued');
    this.save(job);
    return job;
  }

  start(id) {
    const job = this.get(id);
    if (!['queued', 'failed', 'interrupted', 'cancelled'].includes(job.status) || !job.files.every(f => f.uploaded)) throw new Error('Tác vụ chưa sẵn sàng hoặc đang chạy.');
    job.status = 'scheduled';
    job.error = null;
    this.log(job, 'info', this.active ? 'Đã lên lịch, chờ tác vụ hiện tại hoàn tất.' : 'Đã nhận yêu cầu sinh dữ liệu.', 'scheduled');
    this.save(job);
    setImmediate(() => this.pump());
    return job;
  }

  cancel(id) {
    const job = this.get(id);
    if (terminal.has(job.status)) return job;
    job.status = 'cancelled';
    job.finishedAt = new Date().toISOString();
    this.log(job, 'warning', 'Đã hủy tác vụ. File nguồn và log được giữ lại.', 'cancelled');
    this.save(job);
    if (this.active?.job.id === id && this.active.child) {
      const child = this.active.child;
      if (process.platform === 'win32' && child.pid) {
        execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, error => { if (error) child.kill(); });
      } else if (child.pid) {
        try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); }
      } else child.kill();
    }
    return job;
  }

  async pump() {
    if (this.active || this.closing) return;
    const job = this.list().reverse().find(job => job.status === 'scheduled');
    if (!job) return;
    this.active = { job, child: null };
    try { await this.run(job); }
    catch (error) {
      if (job.status !== 'cancelled') {
        job.status = 'failed';
        job.error = error.message;
        job.finishedAt = new Date().toISOString();
        this.log(job, 'error', error.message, 'failed');
        this.save(job);
      }
    } finally { this.active = null; setImmediate(() => this.pump()); }
  }

  async run(job) {
    job.status = 'running';
    job.startedAt = new Date().toISOString();
    job.finishedAt = null;
    job.attempt++;
    const attempt = path.join(this.directory, job.id, `attempt_${job.attempt}`);
    const output = path.join(attempt, 'output');
    fs.mkdirSync(output, { recursive: true });
    const prompt = generationPrompt(this.root, job, output);
    fs.writeFileSync(path.join(attempt, 'prompt.txt'), prompt, 'utf8');
    this.save(job);
    this.log(job, 'info', `Đang khởi chạy Codex CLI · lần ${job.attempt}.`, 'running');
    const args = [...this.commandArgs, 'exec', '--json', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-c', 'approval_policy="never"', '--cd', attempt];
    for (const file of job.files.filter(f => /\.(png|jpe?g|webp)$/i.test(f.name))) args.push('--image', path.join(this.directory, job.id, 'files', file.storedName));
    args.push('-');
    fs.writeFileSync(path.join(attempt, 'command.json'), JSON.stringify({ command: this.command, args }, null, 2));
    const raw = fs.createWriteStream(path.join(attempt, 'codex.jsonl'));
    const errors = fs.createWriteStream(path.join(attempt, 'stderr.log'));
    let stderr = '';
    let buffer = '';
    let failure = null;
    const parseLine = line => {
      if (!line.trim()) return;
      let event;
      try { event = JSON.parse(line); }
      catch { this.log(job, 'info', line); return; }
      if (event.type === 'thread.started') {
        job.threadId = event.thread_id;
        this.log(job, 'info', 'Codex đã kết nối. Đang đọc yêu cầu và nguồn.', 'connected');
      }
      if (event.type === 'turn.failed' || event.type === 'error') {
        failure = event.error?.message || event.message || 'Codex báo lỗi.';
        this.log(job, 'error', failure);
      }
      const item = event.item;
      if (item && ['item.started', 'item.updated', 'item.completed'].includes(event.type)) {
        if (item.type === 'command_execution') {
          if (event.type === 'item.started') this.log(job, 'info', item.command || 'Đang chạy công cụ local…', 'command');
          if (event.type === 'item.completed') this.log(job, item.exit_code ? 'warning' : 'info', [item.command, item.aggregated_output].filter(Boolean).join('\n').slice(-10000), 'command-result');
        } else if (item.type === 'file_change') {
          this.log(job, 'info', (item.changes || []).map(c => `${c.kind || 'write'}: ${c.path}`).join('\n') || 'Đang ghi dữ liệu…', 'files');
        } else if (item.text && event.type === 'item.completed') {
          this.log(job, 'info', item.text, item.type === 'agent_message' ? 'message' : 'activity');
        } else if (event.type === 'item.started') this.log(job, 'info', `Đang chạy ${item.type || 'công cụ'}…`, 'tool');
      }
      if (event.type === 'turn.completed') {
        job.usage = event.usage;
        this.log(job, 'info', 'Codex đã kết thúc lượt xử lý. Đang kiểm tra kết quả.', 'generated');
      }
    };
    const exitCode = await new Promise((resolve, reject) => {
      const child = this.spawnProcess(this.command, args, { cwd: attempt, windowsHide: true, shell: false, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
      this.active.child = child;
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', chunk => {
        raw.write(chunk);
        buffer += chunk.toString('utf8');
        const lines = buffer.split(/\r?\n/); buffer = lines.pop();
        for (const line of lines) parseLine(line);
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', chunk => {
        errors.write(chunk);
        stderr = (stderr + chunk).slice(-16000);
        this.log(job, 'info', chunk.trim(), 'cli');
      });
      child.stdin.on('error', () => {});
      child.once('error', reject);
      child.once('close', code => { if (buffer) parseLine(buffer); resolve(code); });
      child.stdin.end(prompt);
    }).finally(() => { raw.end(); errors.end(); });
    if (job.status === 'cancelled') return;
    if (exitCode !== 0 || failure) throw new Error(failure || `Codex kết thúc với mã ${exitCode}. ${stderr.slice(-2500)}`);
    job.status = 'validating';
    this.save(job);
    this.log(job, 'info', 'Đang kiểm tra nốt, đoạn luyện và file âm thanh trước khi thêm vào thư viện.', 'validating');
    job.result = publish(this.root, job, output);
    job.status = 'completed';
    job.finishedAt = new Date().toISOString();
    this.log(job, 'success', `Đã thêm “${job.result.title}” vào thư viện · ${job.result.eventCount} sự kiện nốt.`, 'completed');
    this.save(job);
  }

  close() {
    this.closing = true;
    if (this.active) this.cancel(this.active.job.id);
  }
}

module.exports = { SongQueue, MAX_FILE, allowed };
