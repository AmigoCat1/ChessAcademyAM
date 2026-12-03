// Execute the unchanged browser-worker entry point in an isolated JS/WebAssembly realm.
// File-backed fetch replaces HTTP. The UCI parser, browser glue and WASM are real.
const {parentPort, workerData} = require('node:worker_threads');
const {readFile} = require('node:fs/promises');
const {fileURLToPath} = require('node:url');
const {runInNewContext} = require('node:vm');
const {performance} = require('node:perf_hooks');

(async () => {
  const url = new URL(workerData);
  const context = {
    console, performance, WebAssembly, URL, Blob, TextDecoder, TextEncoder, Response, Headers,
    ReadableStream, Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array,
    Float32Array, Float64Array, BigInt64Array, BigUint64Array, ArrayBuffer, setTimeout, clearTimeout,
    location:url, WorkerGlobalScope:class {}, onmessage:null, close:() => parentPort.close(),
    postMessage:line => parentPort.postMessage(line), fetch:async path => {
      // The build resolves the default WASM via location.origin + pathname.
      const file = String(path).replace(/^null/, '');
      const absolute = file.startsWith('file:') ? fileURLToPath(file) : file;
      const bytes = await readFile(absolute);
      return new Response(bytes, {headers:{'Content-Type':'application/wasm'}});
    }
  };
  context.self = context;
  context.importScripts = () => { throw new Error('Unexpected importScripts'); };
  runInNewContext(await readFile(url, 'utf8'), context, {filename: fileURLToPath(url)});
  parentPort.on('message', data => context.onmessage({data}));
})().catch(error => { throw error; });
