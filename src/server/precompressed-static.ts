import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

// Dynamic SSR / authenticated prefixes must always go directly to Astro SSR handler.
const SSR_BYPASS_PREFIXES = [
  '/api',
  '/portal',
  '/staff',
  '/admin',
  '/ask',
  '/dashboard',
  '/foto',
  '/r',
  '/p',
  '/smena-taymlayn',
  '/audit-portal',
];

const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const QVALUE_RE = /^q\s*=\s*(1(?:\.0{0,3})?|0(?:\.\d{0,3})?)$/i;

export type SupportedEncoding = 'br' | 'gzip';

interface ParsedAcceptEncoding {
  brQ: number | null;
  gzipQ: number | null;
  identityQ: number | null;
  starQ: number | null;
}

function parseAcceptEncoding(header: string | string[] | undefined): ParsedAcceptEncoding {
  let brQ: number | null = null;
  let gzipQ: number | null = null;
  let identityQ: number | null = null;
  let starQ: number | null = null;

  if (!header) return { brQ, gzipQ, identityQ, starQ };
  const raw = Array.isArray(header) ? header.join(',') : header;

  const mergeQ = (prev: number | null, next: number): number => {
    if (prev === 0 || next === 0) return 0;
    return prev === null ? next : Math.max(prev, next);
  };

  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const segments = trimmed.split(';').map((s) => s.trim());
    const token = segments[0].toLowerCase();
    if (!token) continue;

    let q = 1;
    let sawQ = false;
    let valid = true;
    for (let i = 1; i < segments.length; i++) {
      const seg = segments[i];
      if (!seg) {
        valid = false;
        break;
      }
      const m = QVALUE_RE.exec(seg);
      if (!m || sawQ) {
        valid = false;
        break;
      }
      sawQ = true;
      q = Number(m[1]);
    }
    if (!valid) continue;

    if (token === 'br') brQ = mergeQ(brQ, q);
    else if (token === 'gzip' || token === 'x-gzip') gzipQ = mergeQ(gzipQ, q);
    else if (token === 'identity') identityQ = mergeQ(identityQ, q);
    else if (token === '*') starQ = mergeQ(starQ, q);
  }
  return { brQ, gzipQ, identityQ, starQ };
}

export function isIdentityRejected(header: string | string[] | undefined): boolean {
  const { identityQ, starQ } = parseAcceptEncoding(header);
  if (identityQ !== null) return identityQ === 0;
  return starQ === 0;
}

export function selectAcceptedEncodings(header: string | string[] | undefined): SupportedEncoding[] {
  const { brQ, gzipQ, starQ } = parseAcceptEncoding(header);
  const effBr = brQ !== null ? brQ : (starQ ?? 0);
  const effGzip = gzipQ !== null ? gzipQ : (starQ ?? 0);
  const candidates: Array<{ enc: SupportedEncoding; q: number; rank: number }> = [];
  if (effBr > 0) candidates.push({ enc: 'br', q: effBr, rank: 2 });
  if (effGzip > 0) candidates.push({ enc: 'gzip', q: effGzip, rank: 1 });
  candidates.sort((a, b) => (b.q !== a.q ? b.q - a.q : b.rank - a.rank));
  return candidates.map((c) => c.enc);
}

function hasDotSegment(relPath: string): boolean {
  return relPath.split('/').some((seg) => seg.startsWith('.'));
}

function isSsrBypassPath(cleanUrl: string): boolean {
  for (const prefix of SSR_BYPASS_PREFIXES) {
    if (cleanUrl === prefix || cleanUrl.startsWith(`${prefix}/`)) return true;
  }
  return false;
}

interface ResolvedStaticFile {
  filePath: string;
  ext: string;
  isImmutableAsset: boolean;
}

function resolveCandidateFile(clientDir: string, requestUrl: string): ResolvedStaticFile | null {
  const cleanUrl = requestUrl.split('#')[0].split('?')[0];
  if (!cleanUrl.startsWith('/')) return null;
  if (isSsrBypassPath(cleanUrl)) return null;

  let decoded: string;
  try {
    decoded = decodeURI(cleanUrl);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  if (isSsrBypassPath(decoded)) return null;

  const rel = decoded.replace(/^\/+/, '');
  if (rel && hasDotSegment(rel)) return null;

  const resolvedClient = path.resolve(clientDir);
  const ext = path.extname(decoded).toLowerCase();

  let target: string;
  let effectiveExt: string;
  if (ext) {
    if (!(ext in MIME_BY_EXT)) return null;
    target = path.resolve(resolvedClient, rel);
    effectiveExt = ext;
  } else {
    target = path.resolve(resolvedClient, rel, 'index.html');
    effectiveExt = '.html';
  }

  if (target !== resolvedClient && !target.startsWith(resolvedClient + path.sep)) return null;
  const isImmutableAsset = decoded.startsWith('/_astro/');
  return { filePath: target, ext: effectiveExt, isImmutableAsset };
}

function etagMatches(ifNoneMatch: string | string[] | undefined, etag: string): boolean {
  if (!ifNoneMatch) return false;
  const raw = Array.isArray(ifNoneMatch) ? ifNoneMatch.join(',') : ifNoneMatch;
  if (raw.trim() === '*') return true;
  const stripWeak = (v: string) => v.trim().replace(/^W\//, '');
  const target = stripWeak(etag);
  return raw.split(',').some((tag) => stripWeak(tag) === target);
}

function hasPrecompressedVariant(filePath: string): boolean {
  return fs.existsSync(`${filePath}.br`) || fs.existsSync(`${filePath}.gz`);
}

export interface ServePrecompressedOptions {
  clientDir: string;
}

export function tryServePrecompressedStatic(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  opts: ServePrecompressedOptions,
): boolean {
  const method = req.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') return false;

  const resolved = resolveCandidateFile(opts.clientDir, req.url ?? '/');
  if (!resolved) return false;

  const acceptEnc = req.headers['accept-encoding'];
  if (req.headers.range) {
    const hasVariant = hasPrecompressedVariant(resolved.filePath);
    if (hasVariant) {
      res.setHeader('Vary', 'Accept-Encoding');
    }
    if (isIdentityRejected(acceptEnc) && (hasVariant || fs.existsSync(resolved.filePath))) {
      res.writeHead(406, {
        'Content-Type': 'text/plain; charset=utf-8',
        Vary: 'Accept-Encoding',
      });
      res.end(method === 'HEAD' ? undefined : 'Not Acceptable');
      return true;
    }
    return false;
  }

  const encodings = selectAcceptedEncodings(acceptEnc);
  let chosenPath: string | null = null;
  let chosenEncoding: SupportedEncoding | null = null;
  let chosenStat: fs.Stats | null = null;

  for (const enc of encodings) {
    const candidate = `${resolved.filePath}${enc === 'br' ? '.br' : '.gz'}`;
    try {
      const st = fs.statSync(candidate);
      if (st.isFile()) {
        chosenPath = candidate;
        chosenEncoding = enc;
        chosenStat = st;
        break;
      }
    } catch {
      // variant absent
    }
  }

  if (!chosenPath || !chosenEncoding || !chosenStat) {
    const hasVariant = hasPrecompressedVariant(resolved.filePath);
    if (hasVariant) {
      res.setHeader('Vary', 'Accept-Encoding');
    }
    if (isIdentityRejected(acceptEnc) && (hasVariant || fs.existsSync(resolved.filePath))) {
      res.writeHead(406, {
        'Content-Type': 'text/plain; charset=utf-8',
        Vary: 'Accept-Encoding',
      });
      res.end(method === 'HEAD' ? undefined : 'Not Acceptable');
      return true;
    }
    return false;
  }

  const etag = `"${chosenStat.size.toString(16)}-${Math.trunc(chosenStat.mtimeMs).toString(16)}-${chosenEncoding}"`;
  const headers: http.OutgoingHttpHeaders = {
    'Content-Type': MIME_BY_EXT[resolved.ext],
    'Content-Encoding': chosenEncoding,
    Vary: 'Accept-Encoding',
    ETag: etag,
    'Last-Modified': chosenStat.mtime.toUTCString(),
    'Cache-Control': resolved.isImmutableAsset ? IMMUTABLE_CACHE_CONTROL : 'no-cache',
  };

  if (etagMatches(req.headers['if-none-match'], etag)) {
    res.writeHead(304, headers);
    res.end();
    return true;
  }

  headers['Content-Length'] = String(chosenStat.size);
  res.writeHead(200, headers);
  if (method === 'HEAD') {
    res.end();
    return true;
  }

  const stream = fs.createReadStream(chosenPath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end();
    } else {
      res.destroy();
    }
  });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
  return true;
}
