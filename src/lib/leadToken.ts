/**
 * leadToken.ts — серверный одноразовый токен формы: HMAC(timestamp + nonce).
 *
 * GET /api/lead выдаёт issueLeadToken(), POST /api/lead проверяет через
 * verifyLeadToken(). Токен подписывает время выдачи — сервер видит реальное
 * время жизни формы (server_elapsed_sec) и не верит клиентскому session_ms,
 * а nonce отсекает повторную отправку тем же токеном (replay).
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const VERSION = 'v1';
const DEFAULT_TTL_SEC = 86400;
const FUTURE_SKEW_SEC = 5;
const NONCE_HEX_LEN = 16;
const REPLAY_MAX = 10000;

export type LeadTokenStatus = 'valid' | 'missing' | 'invalid' | 'expired' | 'replayed';

export interface LeadTokenResult {
  status: LeadTokenStatus;
  elapsedSec?: number;
}

let cachedSecret: Buffer | null = null;
function tokenSecret(): Buffer {
  if (cachedSecret) return cachedSecret;
  const seed = process.env.LEAD_TOKEN_SECRET
    || process.env.SMARTCAPTCHA_SERVER_KEY
    || process.env.AIDAPLUS_LEADS_WEBHOOK_SECRET
    || process.env.TELEGRAM_BOT_TOKEN;
  cachedSecret = seed
    ? createHash('sha256').update(`aidacamp-lead-token-v1:${seed}`).digest()
    : randomBytes(32);
  return cachedSecret;
}

function sign(payload: string): Buffer {
  return createHmac('sha256', tokenSecret()).update(payload).digest();
}

export function issueLeadToken(nowMs: number = Date.now()): string {
  const issuedAtSec = Math.floor(nowMs / 1000);
  const nonce = randomBytes(NONCE_HEX_LEN / 2).toString('hex');
  const payload = `${VERSION}.${issuedAtSec}.${nonce}`;
  return `${payload}.${sign(payload).toString('base64url')}`;
}

const defaultReplayStore = new Map<string, number>();

function rememberNonce(store: Map<string, number>, nonce: string, expiresAtSec: number, nowSec: number): boolean {
  if (store.has(nonce)) return false;
  if (store.size >= REPLAY_MAX) {
    for (const [n, exp] of store) if (exp <= nowSec) store.delete(n);
    while (store.size >= REPLAY_MAX) {
      const oldest = store.keys().next().value;
      if (oldest === undefined) break;
      store.delete(oldest);
    }
  }
  store.set(nonce, expiresAtSec);
  return true;
}

export function verifyLeadToken(
  token: string | undefined,
  opts?: { nowMs?: number; ttlSec?: number; replayStore?: Map<string, number> },
): LeadTokenResult {
  if (typeof token !== 'string' || !token) return { status: 'missing' };
  const nowSec = Math.floor((opts?.nowMs ?? Date.now()) / 1000);
  const ttl = opts?.ttlSec ?? DEFAULT_TTL_SEC;

  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== VERSION) return { status: 'invalid' };
  const issuedAtSec = Number(parts[1]);
  const nonce = parts[2];
  if (
    !Number.isInteger(issuedAtSec)
    || issuedAtSec <= 0
    || nonce.length !== NONCE_HEX_LEN
    || !/^[0-9a-f]+$/i.test(nonce)
  ) {
    return { status: 'invalid' };
  }

  const expected = sign(`${VERSION}.${parts[1]}.${nonce}`);
  const actual = Buffer.from(parts[3], 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return { status: 'invalid' };

  if (issuedAtSec - nowSec > FUTURE_SKEW_SEC) return { status: 'invalid' };
  const elapsed = nowSec - issuedAtSec;
  if (elapsed > ttl) return { status: 'expired' };

  const store = opts?.replayStore ?? defaultReplayStore;
  if (!rememberNonce(store, nonce, issuedAtSec + ttl, nowSec)) return { status: 'replayed' };

  return { status: 'valid', elapsedSec: Math.max(0, elapsed) };
}
