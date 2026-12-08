import assert from 'node:assert/strict';
import test from 'node:test';
import {Worker as Thread} from 'node:worker_threads';
import {analyzeInWorker} from '../../static/worker-engine.js';

let starts = 0;
globalThis.Worker = class Worker {
  constructor(url) {
    starts++;
    this.thread = new Thread(new URL('./wasm-worker-host.cjs', import.meta.url), {workerData:url.href});
    this.thread.on('message', data => this.onmessage?.({data}));
    this.thread.on('error', error => { console.error(error); this.onerror?.(error); });
    this.thread.unref();
  }
  postMessage(value) { this.thread.postMessage(value); }
  terminate() { this.thread.terminate(); }
};
const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
test('WASM MultiPV, WDL, search statistics and cache', async () => {
  const cfg = {depth:6,multiPV:2};
  const updates = [];
  const answer = await analyzeInWorker(start, cfg, {onProgress: line => updates.push(line)});
  assert.ok(updates.some(line => line.depth < cfg.depth && line.rank === 1));
  assert.match(answer.engineName, /Stockfish/);
  assert.equal(answer.lines.length, 2);
  for (const line of answer.lines) {
    assert.equal(line.depth, 6);
    assert.ok(line.nodes > 0);
    assert.equal(line.wdl.reduce((a,b) => a+b, 0), 1000);
    assert.match(line.uci, /^[a-h][1-8][a-h][1-8]/);
  }
  const launched = starts;
  assert.deepEqual(await analyzeInWorker(start, cfg), answer);
  assert.equal(starts, launched);
});
test('Fool’s mate from a history: White-oriented mate and WDL', async () => {
  const launched=starts;
  const {turn, lines} = await analyzeInWorker(start, {depth:5,multiPV:1}, {moves:['f2f3','e7e5','g2g4']});
  assert.equal(starts,launched);
  assert.equal(turn, 'b');
  assert.equal(lines[0].uci, 'd8h4');
  assert.equal(lines[0].mate, -1);
  assert.deepEqual(lines[0].wdl, [0,0,1000]);
});
test('cancellation is isolated from later searches', async () => {
  const controller = new AbortController();
  const cancelled = analyzeInWorker(start,{depth:25},{signal:controller.signal});
  setTimeout(() => controller.abort(), 80);
  await assert.rejects(cancelled, {name:'AbortError'});
  const next = await analyzeInWorker(start, {depth:4,multiPV:1});
  assert.equal(next.lines[0].depth,4);
});
test('invalid move text cannot enter UCI commands', async () => {
  await assert.rejects(analyzeInWorker(start, {}, {moves:['e2e4\nquit']}));
});
test('execution or loading failure rejects the request', async () => {
  const RealWorker = globalThis.Worker;
  try {
    // Occupy the warm worker so the simultaneous request exercises startup failure.
    const controller=new AbortController();
    const active=analyzeInWorker(start,{depth:24},{signal:controller.signal});
    controller.abort();
    await assert.rejects(active,{name:'AbortError'});
    globalThis.Worker = class {
      postMessage() { queueMicrotask(() => this.onerror(new Error('WASM load failed'))); }
      terminate() {}
    };
    await assert.rejects(analyzeInWorker(start, {depth:3}), /загрузки/);
  } finally {
    globalThis.Worker = RealWorker;
  }
});
