/**
 * prune-inline-css.mjs — Astro-интеграция: вырезает из встроенного <style> каждой
 * страницы неиспользуемые CSS-правила, @keyframes и CSS-переменные через PurgeCSS
 * (параллельный пул worker_threads, до 12 потоков). Выключить: PRUNE_CSS=0.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { PurgeCSS } from 'purgecss';

const EXCLUDE = [/metodichki\//, /demo\//, /ask\//, /dashboard\//, /staff\//];

export const SAFELIST_STANDARD = ['pixel-art'];
export const SAFELIST_PATTERNS = [/^sfx-/, /^egg-/];
export const SAFELIST_KEYFRAMES = [
  /^ac-/,
  /^block/,
  /^d(?:flip|lock|shake|sq|tap|zoom)$/,
  /^age-btn-pulse$/,
  /^auFloat$/,
  /^blink$/,
  /^btn-spin$/,
  /^cur$/,
  /^dialog-in$/,
  /^fadeUp$/,
  /^flowH$/,
  /^sfx/,
  /^egg/,
  /^hb-/,
  /^hero/,
  /^hf-/,
  /^lp/,
  /^nj-/,
  /^pulse-/,
  /^shk-/,
  /^smena-/,
  /^stars/,
  /^liq-/,
  /^sym/,
  /^kenburns$/,
  /^shimmer$/,
  /^spin$/,
  /^springIn$/,
  /^scaleIn$/,
  /^wiggle$/,
  /^modal-in$/,
  /^tile-in$/,
  /^lbIn$/,
  /^pop$/,
  /^glow$/,
  /^td$/,
  /^up$/,
];
export const SAFELIST_VARIABLE_PATTERNS = [/^--ac-/, /^--bar-/, /^--border/, /^--brand-/, /^--card/, /^--chip-/, /^--color-/, /^--font-/, /^--sfx-/, /^--site-/, /^--egg-/];

function extractor(content) {
  const a = content.match(/[^<>"'`\s]*[^<>"'`\s:]/g) || [];
  const b = content.match(/[A-Za-z0-9_-]+/g) || [];
  return a.concat(b);
}

const STYLE_RE = /<style\b[^>]*>([\s\S]*?)<\/style>/g;
const HTML_ATTR_RE =
  /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const STRIP_HTML_TOKEN_RE =
  /<style\b((?:"[^"]*"|'[^']*'|[^>"'])*)>[\s\S]*?<\/style\s*>|<script\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/script\s*>|<!--[\s\S]*?-->|<[a-zA-Z!/?](?:"[^"]*"|'[^']*'|[^>"'])*>/gi;
const MIN_STYLE = 8000;

function isNonClassScript(attrs) {
  HTML_ATTR_RE.lastIndex = 0;
  let m;
  while ((m = HTML_ATTR_RE.exec(attrs))) {
    if (m[1].toLowerCase() === 'type') {
      const raw = (m[2] ?? m[3] ?? m[4] ?? '').split(';')[0].trim().toLowerCase();
      return raw === 'application/ld+json' || raw === 'importmap';
    }
  }
  return false;
}

export function stripNonClassContent(html) {
  return html.replace(STRIP_HTML_TOKEN_RE, (full, styleAttrs, scriptAttrs) => {
    if (styleAttrs !== undefined) return '';
    if (scriptAttrs !== undefined) return isNonClassScript(scriptAttrs) ? '' : full;
    if (full.startsWith('<!--')) return '';
    return full;
  });
}

export function collectExternalCssVars(text) {
  const vars = new Set();
  for (const m of text.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)/g)) vars.add(m[1]);
  for (const m of text.matchAll(/setProperty\(\s*["'](--[A-Za-z0-9_-]+)["']/g)) vars.add(m[1]);
  return [...vars];
}

export async function pruneHtmlStyles(html, jsText = '') {
  const blocks = [];
  const smallStyles = [];
  for (const m of html.matchAll(STYLE_RE)) {
    if (m[1].length >= MIN_STYLE) blocks.push({ full: m[0], css: m[1] });
    else smallStyles.push(m[1]);
  }
  if (!blocks.length) {
    return { html, touched: false, before: 0, after: 0, warnings: [] };
  }

  const contentHtml = stripNonClassContent(html);
  const externalVars = collectExternalCssVars(
    contentHtml + '\n' + jsText + '\n' + smallStyles.join('\n'),
  );
  const safelistVariables = [...externalVars, ...SAFELIST_VARIABLE_PATTERNS];

  let before = 0;
  let after = 0;
  let outHtml = html;
  const warnings = [];

  for (const b of blocks) {
    const hadLayer = b.css.includes('@layer');
    const res = await new PurgeCSS().purge({
      content: [{ raw: contentHtml + '\n' + jsText, extension: 'html' }],
      css: [{ raw: b.css }],
      extractors: [{ extractor, extensions: ['html'] }],
      fontFace: false,
      keyframes: true,
      variables: true,
      safelist: {
        standard: SAFELIST_STANDARD,
        greedy: SAFELIST_PATTERNS,
        keyframes: SAFELIST_KEYFRAMES,
        variables: safelistVariables,
      },
    });
    const next = res[0]?.css;
    if (!next || next.length < b.css.length * 0.03 || (hadLayer && !next.includes('@layer'))) {
      warnings.push('результат подозрительный, CSS не тронут');
      continue;
    }
    before += b.css.length;
    after += next.length;
    outHtml = outHtml.replace(b.full, () => b.full.replace(b.css, () => next));
  }

  return { html: outHtml, touched: outHtml !== html, before, after, warnings };
}

async function* walkHtml(dir) {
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
      if (entry.name === '_pagefind' || entry.name === '_astro') continue;
      yield* walkHtml(full);
    } else if (entry.name.endsWith('.html')) yield full;
  }
}

async function processBatch(files, root) {
  const jsCache = new Map();
  async function loadJs(abs) {
    if (jsCache.has(abs)) return jsCache.get(abs);
    let text = '';
    try { text = await fs.readFile(abs, 'utf8'); } catch { /* нет файла */ }
    const entry = { text, deps: [] };
    jsCache.set(abs, entry);
    const re = /(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+\.js)["']/g;
    let m;
    while ((m = re.exec(text))) entry.deps.push(path.resolve(path.dirname(abs), m[1]));
    return entry;
  }
  async function closureText(entries) {
    const seen = new Set();
    const out = [];
    const stack = [...entries];
    while (stack.length) {
      const abs = stack.pop();
      if (seen.has(abs)) continue;
      seen.add(abs);
      const e = await loadJs(abs);
      out.push(e.text);
      stack.push(...e.deps);
    }
    return out.join('\n');
  }

  let pages = 0, pruned = 0, failed = 0, before = 0, after = 0;
  const warnings = [];

  for (const file of files) {
    const html = await fs.readFile(file, 'utf8');
    let hasLarge = false;
    for (const m of html.matchAll(STYLE_RE)) {
      if (m[1].length >= MIN_STYLE) { hasLarge = true; break; }
    }
    if (!hasLarge) continue;
    pages++;

    try {
      const stripped = html.replace(STYLE_RE, '');
      const scriptSrcs = [...stripped.matchAll(/<script\b[^>]*\bsrc=["']?([^"'\s>]+)/g)]
        .map((m) => m[1])
        .filter((s) => s.startsWith('/') && s.endsWith('.js'))
        .map((s) => path.join(root, decodeURIComponent(s)));
      const jsText = await closureText(scriptSrcs);

      const res = await pruneHtmlStyles(html, jsText);
      before += res.before;
      after += res.after;
      for (const w of res.warnings) warnings.push(`${path.relative(root, file)}: ${w}`);
      if (res.touched) {
        await fs.writeFile(file, res.html);
        pruned++;
      }
    } catch (e) {
      failed++;
      warnings.push(`${path.relative(root, file)}: не удалось сократить CSS (${e.message}) — оставлен как есть`);
    }
  }

  return { pages, pruned, failed, before, after, warnings };
}

if (!isMainThread && parentPort && workerData?.__pruneInlineCssWorker) {
  processBatch(workerData.files, workerData.root)
    .then((result) => parentPort.postMessage(result))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

async function runWorkersPool(buckets, root) {
  const selfPath = fileURLToPath(import.meta.url);
  const workers = [];
  const tasks = [];

  try {
    for (const files of buckets) {
      const worker = new Worker(selfPath, {
        workerData: { __pruneInlineCssWorker: true, files, root },
      });
      workers.push(worker);

      const task = new Promise((resolve, reject) => {
        let result = null;
        let settled = false;
        const fail = (err) => {
          if (settled) return;
          settled = true;
          reject(err);
        };
        worker.on('message', (msg) => { result = msg; });
        worker.once('error', fail);
        worker.once('exit', (code) => {
          if (settled) return;
          if (code === 0 && result !== null) {
            settled = true;
            resolve(result);
          } else {
            fail(new Error(`prune-inline-css worker exited with code ${code}${result === null ? ' without result' : ''}`));
          }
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

export default function pruneInlineCss() {
  return {
    name: 'prune-inline-css',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        if (process.env.SKIP_COMPRESS === '1') {
          logger.info('SKIP_COMPRESS=1 — сокращение CSS пропущено');
          return;
        }
        if (process.env.PRUNE_CSS === '0') {
          logger.info('PRUNE_CSS=0 — сокращение CSS выключено');
          return;
        }

        const root = new URL('./', dir).pathname;
        const started = Date.now();
        const allFiles = [];
        for await (const file of walkHtml(root)) {
          if (!EXCLUDE.some((re) => re.test(file))) allFiles.push(file);
        }
        allFiles.sort();

        const cpuCount = typeof os.availableParallelism === 'function'
          ? os.availableParallelism()
          : os.cpus().length;
        const requested = Number(process.env.PRUNE_CSS_WORKERS || 0);
        const maxWorkers = requested > 0 ? requested : Math.min(Math.max(1, cpuCount), 12);
        const workerCount = allFiles.length < 8 ? 1 : Math.min(maxWorkers, allFiles.length);

        let results;
        if (workerCount <= 1) {
          results = [await processBatch(allFiles, root)];
        } else {
          const buckets = Array.from({ length: workerCount }, () => []);
          for (let i = 0; i < allFiles.length; i++) buckets[i % workerCount].push(allFiles[i]);
          results = await runWorkersPool(buckets, root);
        }

        let pages = 0, pruned = 0, failed = 0, before = 0, after = 0;
        for (const r of results) {
          pages += r.pages;
          pruned += r.pruned;
          failed += r.failed;
          before += r.before;
          after += r.after;
          for (const w of r.warnings) logger.warn(w);
        }

        const secs = ((Date.now() - started) / 1000).toFixed(1);
        logger.info(
          `CSS: ${pruned}/${pages} страниц сокращено${failed ? `, ${failed} с ошибкой` : ''} — ` +
          `${(before / 1024 / 1024).toFixed(1)} MB → ${(after / 1024 / 1024).toFixed(1)} MB за ${secs}с (${workerCount} потоков)`,
        );
      },
    },
  };
}
