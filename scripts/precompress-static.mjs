#!/usr/bin/env node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import zlib from 'node:zlib';

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.svg', '.xml', '.txt', '.md', '.json']);
const MIN_BYTES = 256;

async function* walkCompressible(dir) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err && err.code === 'ENOENT') return;
    throw err;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '_pagefind' || entry.name === 'lenta-smeny-5' || entry.name === 'videos' || entry.name === 'vizitka') continue;
      yield* walkCompressible(full);
    } else if (entry.isFile()) {
      if (entry.name.endsWith('.br') || entry.name.endsWith('.gz')) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (COMPRESSIBLE_EXTS.has(ext)) yield full;
    }
  }
}

async function compressBatch(files) {
  let count = 0, rawBytes = 0, brBytes = 0, gzBytes = 0;
  for (const file of files) {
    const raw = await fs.readFile(file);
    if (raw.byteLength < MIN_BYTES) continue;

    const br = zlib.brotliCompressSync(raw, {
      params: {
        [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
        [zlib.constants.BROTLI_PARAM_QUALITY]: 10,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.byteLength,
      },
    });
    const gz = zlib.gzipSync(raw, { level: 9 });

    let wrote = false;
    if (br.byteLength < raw.byteLength) {
      await fs.writeFile(`${file}.br`, br);
      brBytes += br.byteLength;
      wrote = true;
    } else {
      await fs.rm(`${file}.br`, { force: true });
      brBytes += raw.byteLength;
    }
    if (gz.byteLength < raw.byteLength) {
      await fs.writeFile(`${file}.gz`, gz);
      gzBytes += gz.byteLength;
      wrote = true;
    } else {
      await fs.rm(`${file}.gz`, { force: true });
      gzBytes += raw.byteLength;
    }
    if (wrote) {
      count++;
      rawBytes += raw.byteLength;
    }
  }
  return { count, rawBytes, brBytes, gzBytes };
}

if (!isMainThread && parentPort && workerData?.__precompressWorker) {
  compressBatch(workerData.files)
    .then((result) => parentPort.postMessage(result))
    .catch((err) => { console.error(err); process.exit(1); });
}

async function runWorkersPool(buckets) {
  const selfPath = fileURLToPath(import.meta.url);
  const workers = [];
  const tasks = [];
  try {
    for (const files of buckets) {
      const worker = new Worker(selfPath, { workerData: { __precompressWorker: true, files } });
      workers.push(worker);
      const task = new Promise((resolve, reject) => {
        let result = null;
        let settled = false;
        const fail = (err) => { if (settled) return; settled = true; reject(err); };
        worker.on('message', (msg) => { result = msg; });
        worker.once('error', fail);
        worker.once('exit', (code) => {
          if (settled) return;
          if (code === 0 && result !== null) { settled = true; resolve(result); }
          else fail(new Error(`precompress-static worker exited with code ${code}`));
        });
      });
      task.catch(() => {});
      tasks.push(task);
    }
    return await Promise.all(tasks);
  } catch (err) {
    await Promise.allSettled(workers.map((w) => w.terminate()));
    await Promise.allSettled(tasks);
    throw err;
  }
}

export async function precompressClientDir(clientDir) {
  const started = Date.now();
  const allFiles = [];
  for await (const file of walkCompressible(clientDir)) allFiles.push(file);
  allFiles.sort();

  const cpuCount = typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length;
  const requested = Number(process.env.PRECOMPRESS_WORKERS || 0);
  const maxWorkers = requested > 0 ? requested : Math.min(Math.max(1, cpuCount), 12);
  const workerCount = allFiles.length < 8 ? 1 : Math.min(maxWorkers, allFiles.length);

  let results;
  if (workerCount <= 1) results = [await compressBatch(allFiles)];
  else {
    const buckets = Array.from({ length: workerCount }, () => []);
    for (let i = 0; i < allFiles.length; i++) buckets[i % workerCount].push(allFiles[i]);
    results = await runWorkersPool(buckets);
  }

  let count = 0, rawBytes = 0, brBytes = 0, gzBytes = 0;
  for (const r of results) {
    count += r.count; rawBytes += r.rawBytes; brBytes += r.brBytes; gzBytes += r.gzBytes;
  }
  return { count, rawBytes, brBytes, gzBytes, workerCount, secs: ((Date.now() - started) / 1000).toFixed(1) };
}

if (isMainThread && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.env.SKIP_COMPRESS === '1' || process.env.PRECOMPRESS_STATIC === '0') {
    console.log('precompress-static: skipped by env');
    process.exit(0);
  }
  const clientDir = path.resolve(process.argv[2] || 'dist/client');
  const res = await precompressClientDir(clientDir);
  console.log(
    `precompress-static: ${res.count} файлов — ${(res.rawBytes / 1024 / 1024).toFixed(2)} MiB → ` +
    `br ${(res.brBytes / 1024 / 1024).toFixed(2)} MiB / gz ${(res.gzBytes / 1024 / 1024).toFixed(2)} MiB ` +
    `за ${res.secs}с (${res.workerCount} потоков)`,
  );
}
