import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Match protected raw-text blocks and full HTML tags (with quoted attrs) before stripping comments,
// so `<!-- ... -->` inside attribute values or script/style/pre/textarea/code is never altered.
const TOKEN_RE = /<(script|style|pre|textarea|code)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1>|<[a-zA-Z/?](?:[^>"']|"[^"]*"|'[^']*')*>|<!DOCTYPE\b[^>]*>|<!--([\s\S]*?)-->/gi;

export function stripHtmlComments(html) {
  return html.replace(TOKEN_RE, (match, _rawTag, commentBody) => {
    if (commentBody !== undefined) {
      // Preserve IE conditional comments if any ever exist.
      if (commentBody.startsWith('[if') || commentBody.startsWith('<![endif')) return match;
      return '';
    }
    return match;
  });
}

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

export function compressHtmlDir(rootDir = resolve('dist/client')) {
  const files = walkHtml(rootDir);
  let updated = 0;
  let savedBytes = 0;
  for (const file of files) {
    const before = readFileSync(file, 'utf8');
    const after = stripHtmlComments(before);
    if (after !== before) {
      savedBytes += Buffer.byteLength(before, 'utf8') - Buffer.byteLength(after, 'utf8');
      writeFileSync(file, after);
      updated++;
    }
  }
  return { pages: updated, total: files.length, savedBytes };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const res = compressHtmlDir();
  console.log(
    `compress-html: stripped comments on ${res.pages}/${res.total} pages (-${(res.savedBytes / 1024 / 1024).toFixed(2)} MB)`,
  );
}
