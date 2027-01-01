import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SYMBOL_RE = /<symbol\s+id="(ai:[^"]+)"([^>]*)>([\s\S]*?)<\/symbol>/g;
const USE_TAG_RE = /<use\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const USE_HREF_RE = /(\s)(?:xlink:)?href\s*=\s*(?:"#(ai:[^"]+)"|'#(ai:[^']+)'|#(ai:[^\s>"']+))/gi;
const DANGLING_HREF_RE = /href\s*=\s*(?:"#(ai:[^"]+)"|'#(ai:[^']+)'|#(ai:[^\s>"']+))/gi;
const DEFAULT_MIN_PAGES = 20;

function walkHtml(dir, out = []) {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, item.name);
    if (item.isDirectory()) {
      if (item.name === '_astro') continue;
      walkHtml(full, out);
    } else if (item.name.endsWith('.html')) {
      out.push(full);
    }
  }
  return out;
}

export function extractSvgSprite(rootDir = resolve('dist/client'), { minPages = DEFAULT_MIN_PAGES } = {}) {
  const htmlFiles = walkHtml(rootDir).sort();
  const symbols = new Map();
  const pageCounts = new Map();
  const pageHtml = new Map();

  for (const file of htmlFiles) {
    const html = readFileSync(file, 'utf8');
    if (!html.includes('id="ai:')) continue;
    const seenOnPage = new Set();
    for (const m of html.matchAll(SYMBOL_RE)) {
      const [, id, attrs, body] = m;
      if (!symbols.has(id)) {
        symbols.set(id, `<symbol id="${id}"${attrs}>${body}</symbol>`);
      }
      if (!seenOnPage.has(id)) {
        seenOnPage.add(id);
        pageCounts.set(id, (pageCounts.get(id) ?? 0) + 1);
      }
    }
    if (seenOnPage.size > 0) pageHtml.set(file, html);
  }

  const sharedIds = new Set(
    [...pageCounts.entries()]
      .filter(([, count]) => count >= minPages)
      .map(([id]) => id),
  );

  if (sharedIds.size === 0) {
    return { symbols: 0, pages: 0, savedBytes: 0, spriteBytes: 0, spritePath: null };
  }

  const orderedSymbols = [...sharedIds]
    .sort((a, b) => a.localeCompare(b))
    .map((id) => symbols.get(id))
    .join('');
  const spriteContent = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><defs>${orderedSymbols}</defs></svg>`;
  const spriteHash = createHash('sha256').update(spriteContent).digest('hex').slice(0, 8);
  const spriteRel = `/_astro/icons-sprite.${spriteHash}.svg`;
  const spriteDir = join(rootDir, '_astro');
  mkdirSync(spriteDir, { recursive: true });
  writeFileSync(join(spriteDir, `icons-sprite.${spriteHash}.svg`), spriteContent);

  let savedBytes = 0;
  let updatedPages = 0;

  for (const [file, html] of pageHtml) {
    const stripped = html
      .replace(SYMBOL_RE, (full, id) => (sharedIds.has(id) ? '' : full))
      .replace(USE_TAG_RE, (_tag, attrs) => {
        const nextAttrs = attrs.replace(USE_HREF_RE, (hrefFull, ws, dblId, sglId, bareId) => {
          const id = dblId ?? sglId ?? bareId;
          return sharedIds.has(id) ? `${ws}href="${spriteRel}#${id}"` : hrefFull;
        });
        return `<use${nextAttrs}>`;
      });

    // Fail closed: ensure no local #ai:... reference to an extracted symbol survives.
    for (const m of stripped.matchAll(DANGLING_HREF_RE)) {
      const id = m[1] ?? m[2] ?? m[3];
      if (sharedIds.has(id)) {
        throw new Error(`extract-svg-sprite: dangling local reference #${id} in ${file}`);
      }
    }

    if (stripped !== html) {
      savedBytes += Buffer.byteLength(html, 'utf8') - Buffer.byteLength(stripped, 'utf8');
      writeFileSync(file, stripped);
      updatedPages++;
    }
  }

  return {
    symbols: sharedIds.size,
    pages: updatedPages,
    savedBytes,
    spriteBytes: Buffer.byteLength(spriteContent, 'utf8'),
    spritePath: spriteRel,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const res = extractSvgSprite();
  if (res.symbols === 0) {
    console.log('extract-svg-sprite: no shared astro-icon symbols found');
  } else {
    console.log(
      `extract-svg-sprite: ${res.symbols} shared symbols (minPages>=${DEFAULT_MIN_PAGES}) → ${res.spritePath} (${(res.spriteBytes / 1024).toFixed(1)} KB), ` +
      `updated ${res.pages} pages (-${(res.savedBytes / 1024 / 1024).toFixed(2)} MB HTML)`,
    );
  }
}
