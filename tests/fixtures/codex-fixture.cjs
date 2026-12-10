// Tiến trình local giả lập giao thức JSONL, chỉ dùng cho kiểm thử tích hợp.
const fs = require('node:fs');
const path = require('node:path');
if (process.argv.includes('--version')) { console.log('codex-fixture 1.0'); process.exit(0); }
let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => { prompt += chunk; });
process.stdin.on('end', async () => {
  const output = prompt.match(/^Thư mục: (.+)$/m)[1].trim();
  const event = value => process.stdout.write(JSON.stringify(value) + '\n');
  event({ type: 'thread.started', thread_id: 'fixture-thread' });
  event({ type: 'item.started', item: { type: 'command_execution', command: 'read-source-fixture' } });
  if (prompt.includes('FIXTURE_CANCEL')) { setTimeout(() => process.exit(0), 30000); return; }
  await new Promise(resolve => setTimeout(resolve, 150));
  if (prompt.includes('FIXTURE_FAILURE')) { event({ type: 'turn.failed', error: { message: 'Lỗi đọc phổ nhạc kiểm thử' } }); process.exitCode = 1; return; }
  const result = {
    song: { title: 'Bản nhạc kiểm thử', artist: 'Local fixture', defaultBpm: 80, sections: [{ id: 'all', label: 'Toàn bài', startBeat: 0, endBeat: 4 }], audio: {}, review: { status: 'needs-review', notes: ['Dữ liệu kiểm thử, không phải kết quả AI thật.'] } },
    score: { durationBeats: 4, events: [{ startBeat: 0, durationBeats: 1, midi: [60, 64, 67], measure: 1, hand: 'right' }] },
  };
  if (prompt.includes('FIXTURE_INVALID')) result.score.events[0].durationBeats = 10;
  fs.writeFileSync(path.join(output, 'result.json'), JSON.stringify(result));
  // Cắt giữa byte UTF-8 để kiểm tra bộ đọc không làm hỏng tiếng Việt.
  const encoded = Buffer.from(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Đã chuyển nốt và đối chiếu nguồn.' } }) + '\n');
  const split = encoded.indexOf(Buffer.from('Đ')) + 1;
  process.stdout.write(encoded.subarray(0, split));
  await new Promise(resolve => setTimeout(resolve, 15));
  process.stdout.write(encoded.subarray(split));
  event({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } });
});
