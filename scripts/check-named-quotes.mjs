import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('../', import.meta.url).pathname;
const pages = join(root, 'src/pages');

// Existing satirical reviews on this page are outside this guard's remit. Keep
// exact name + text fingerprints: an edit or a fifth review needs a source review.
const legacy = new Set([
  '6742a0cc3dd84d28dcf38abb89fb9c97ac53ebd25f93c50710a62d081ae9d639',
  'aeec006c25f911fe606fd15aad52a68ec388208f2a052d4a6147fe62d046b488',
  '217439a7d6d3e605cd3ffe8a619e778fab100baf66bea9230a90c8ec6a006b7a',
  '269c35f91930c29e3d5c8849f33a8600cc8efd8266bde9bd4ee3a33882f05ef5',
]);

const fingerprint = (name, quote) => createHash('sha256').update(`${name}\n${quote}`).digest('hex');
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  return entry.isDirectory() ? files(path) : entry.name.endsWith('.astro') ? [path] : [];
});

function candidates(source) {
  const found = [];
  // A named review object in a page is a testimonial, regardless of its wording.
  const object = /\b(?:name|author)\s*:\s*['"`]([А-ЯЁ][^'"`\n]{2,})['"`][\s\S]{0,500}?\b(?:text|quote|reviewBody)\s*:\s*['"`]([^'"`\n]{15,})['"`]/g;
  for (const match of source.matchAll(object)) {
    if (/^[А-ЯЁ][а-яё]+(?:\s+(?:[А-ЯЁ][а-яё]+|[А-ЯЁ]\.))?$/.test(match[1])) {
      found.push({ index: match.index, name: match[1], quote: match[2] });
    }
  }
  // The common prose form: «testimonial» — Firstname [Surname].
  const inline = /«([^»\n]{40,})»\s*[—–-]\s*([А-ЯЁ][а-яё]+(?:\s+[А-ЯЁ][а-яё]+|,\s*(?:мама|папа|родитель)[^\n<]{0,30}))(?=[\s,.<]|$)/g;
  for (const match of source.matchAll(inline)) {
    if (match[1].includes('?') || match[1].includes('？')) continue;
    found.push({ index: match.index, name: match[2], quote: match[1] });
  }
  return found;
}

let failed = 0;
for (const file of files(pages)) {
  const source = readFileSync(file, 'utf8');
  for (const candidate of candidates(source)) {
    if (relative(root, file) === 'src/pages/tarif-trevozhniy-roditel.astro' &&
        legacy.has(fingerprint(candidate.name, candidate.quote))) continue;
    const line = source.slice(0, candidate.index).split('\n').length;
    console.error(`${relative(root, file)}:${line}: именная цитата «${candidate.quote.slice(0, 55)}…» — ${candidate.name}. Используйте проверенный источник src/data/reviews.ts; не пишите отзыв в странице.`);
    failed++;
  }
}
if (failed) process.exitCode = 1;
else console.log('Именных цитат вне разрешённых источников в src/pages не найдено');
