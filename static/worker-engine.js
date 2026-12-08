// Each active search owns its worker. Keep one completed worker warm between moves.
let idleWorker, idleTimer;
function releaseWorker(worker){
  if(idleWorker)idleWorker.terminate();
  clearTimeout(idleTimer);
  idleWorker=worker;
  worker.onmessage=null;
  worker.onerror=worker.onmessageerror=()=>{if(idleWorker===worker)idleWorker=null; worker.terminate()};
  idleTimer=setTimeout(()=>{if(idleWorker===worker){idleWorker=null;worker.terminate()}},30000);
  idleTimer.unref?.();
}
const engineUrl = new URL('./stockfish/stockfish-19-lite-single.js', import.meta.url);
const cache = new Map();
const maxCached = 96;
const uciMove = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const bound = (value, fallback, min, max) =>
  Number.isFinite(Number(value)) ? Math.max(min, Math.min(max, Math.trunc(Number(value)))) : fallback;

function parseInfo(message, turn) {
  if (!message.startsWith('info depth ') || /\b(lowerbound|upperbound)\b/.test(message)) return null;
  const fields = message.split(/\s+/);
  const index = fields.indexOf('pv');
  const value = (key) => {
    const i = fields.indexOf(key);
    return i < 0 ? null : Number(fields[i + 1]);
  };
  const score = fields.indexOf('score');
  if (index < 0 || score < 0 || !uciMove.test(fields[index + 1])) return null;
  const pvUci = fields.slice(index + 1);
  const cpType = fields[score + 1];
  const oriented = Number(fields[score + 2]) * (turn === 'w' ? 1 : -1);
  const wdlIndex = fields.indexOf('wdl');
  let wdl = wdlIndex >= 0 ? fields.slice(wdlIndex + 1, wdlIndex + 4).map(Number) : null;
  if (wdl && turn === 'b') wdl.reverse();
  return {
    rank: value('multipv') || 1, depth: value('depth'), nodes: value('nodes'), nps: value('nps'),
    cp: cpType === 'cp' ? oriented : null, mate: cpType === 'mate' ? oriented : null,
    wdl, uci: pvUci[0], pvUci, pv: pvUci,
  };
}

/** fen is a library-validated root FEN; moves optionally preserve repetition history. */
export async function analyzeInWorker(fen, settings = {}, { signal, moves = [], onProgress } = {}) {
  const aborted = () => new DOMException('Анализ отменён.', 'AbortError');
  if (signal?.aborted) throw aborted();
  if (typeof fen !== 'string' || /[\r\n]/.test(fen) || !/^[wb]$/.test(fen.split(' ')[1]) ||
      !Array.isArray(moves) || !moves.every((m) => uciMove.test(m))) {
    throw new Error('Передайте проверенную позицию и легальные ходы UCI.');
  }
  const turn = moves.length % 2 ? (fen.split(' ')[1] === 'w' ? 'b' : 'w') : fen.split(' ')[1];
  const depth = bound(settings.depth, 12, 1, 26);
  const time = bound(settings.timeMs, 0, 0, 120000);
  const nodes = bound(settings.nodes, 0, 0, 100000000);
  const multiPV = bound(settings.multiPV ?? settings.multipv, 3, 1, 5);
  const hash = bound(settings.hashMB, 32, 1, 128);
  const search = ['go', 'depth', depth];
  if (time) search.push('movetime', time);
  if (nodes) search.push('nodes', nodes);
  const key = JSON.stringify([fen, moves, search, multiPV, hash]);
  if (cache.has(key)) return structuredClone(cache.get(key));
  return new Promise((resolve, reject) => {
    const worker = idleWorker || new Worker(engineUrl);
    idleWorker=null;
    clearTimeout(idleTimer);
    const depths = new Map();
    let name = 'Stockfish Lite WASM';
    let timer;
    const finish = (error, data) => {
      clearTimeout(timer);
      if(error)worker.terminate();
      else releaseWorker(worker);
      signal?.removeEventListener('abort', stop);
      if (error) reject(error);
      else resolve(data);
    };
    const stop = () => finish(aborted());
    worker.onerror = () => finish(new Error('Ошибка загрузки или выполнения Stockfish WASM.'));
    worker.onmessageerror = () => finish(new Error('Ошибка сообщения Web Worker.'));
    worker.onmessage = ({data}) => {
      if (typeof data !== 'string') return;
      if (data.startsWith('id name ')) name = data.slice(8);
      if (data === 'uciok') {
        worker.postMessage('setoption name Hash value ' + hash);
        worker.postMessage('setoption name MultiPV value ' + multiPV);
        worker.postMessage('setoption name UCI_ShowWDL value true');
        worker.postMessage('isready');
      } else if (data === 'readyok') {
        clearTimeout(timer);
        worker.postMessage('position fen ' + fen + (moves.length ? ' moves ' + moves.join(' ') : ''));
        worker.postMessage(search.join(' '));
      } else if (data.startsWith('bestmove ')) {
        const order = [...depths.keys()].sort((a, b) => b - a);
        // MultiPV can stop in the middle of reporting a depth. Keep one coherent iteration.
        const most = Math.max(0, ...[...depths.values()].map(lines => lines.size));
        const latest = order.find(d => depths.get(d).size === most);
        const lines = latest == null ? [] : [...depths.get(latest).values()].sort((a,b) => a.rank - b.rank);
        if (lines.length === 0 && !/bestmove (?:0000|\(none\))/.test(data)) {
          finish(new Error('Движок не успел оценить ни одного варианта. Увеличьте лимит поиска.'));
          return;
        }
        const result = { fen, moves: [...moves], turn, engineName: name, lines };
        if (cache.size >= maxCached) cache.delete(cache.keys().next().value);
        cache.set(key, structuredClone(result));
        finish(null, result);
      } else {
        const line = parseInfo(data, turn);
        if (line) {
          if (line.rank === 1) onProgress?.(line);
          if (!depths.has(line.depth)) depths.set(line.depth, new Map());
          depths.get(line.depth).set(line.rank, line);
        }
      }
    };
    signal?.addEventListener('abort', stop, {once:true});
    timer = setTimeout(() => finish(new Error('Stockfish не подтвердил готовность.')), 30000);
    worker.postMessage('uci');
  });
}
