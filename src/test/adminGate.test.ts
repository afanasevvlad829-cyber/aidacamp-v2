import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { onRequest } from '../middleware';
import { signSession } from '../lib/portalSession';

// Живёт в src/test/ (НЕ под src/pages/) — правило про Astro и .test.ts
// (см. feedback_astro_no_tests_under_pages).
//
// Контекст дыры (17.07.2026): /api/admin/* (portal-audit с execSync внутри,
// gallery-upload, hero-upload, gallery-delete) не гейтился вообще — аноним
// с прода получал 200. Фикс: middleware требует валидную portal_session
// с ролью 'admin'; без сессии → 401, с чужой ролью → 403.

const SECRET = 'test-secret-for-admin-gate';

function makeContext(path: string, cookie?: string, staffCookie?: string) {
  const url = new URL(`http://localhost${path}`);
  const locals: Record<string, unknown> = {};
  return {
    request: new Request(url),
    url,
    locals,
    cookies: {
      get: (name: string) => {
        if (name === 'portal_session' && cookie) return { value: cookie };
        if (name === 'staff_auth_2026' && staffCookie) return { value: staffCookie };
        return undefined;
      },
    },
  } as any;
}

const next = async () => new Response('ok', { status: 200 });

async function requestThroughGate(context: ReturnType<typeof makeContext>): Promise<Response> {
  const response = await onRequest(context, next);
  if (!response) throw new Error('Expected middleware response');
  return response;
}

let prevSecret: string | undefined;
beforeAll(() => {
  prevSecret = process.env.PORTAL_SESSION_SECRET;
  process.env.PORTAL_SESSION_SECRET = SECRET;
});
afterAll(() => {
  if (prevSecret === undefined) delete process.env.PORTAL_SESSION_SECRET;
  else process.env.PORTAL_SESSION_SECRET = prevSecret;
});

describe('гейт /api/admin/*', () => {
  it('аноним без cookie → 401 (раньше было 200 — дыра)', async () => {
    const res = await requestThroughGate(makeContext('/api/admin/portal-audit-progress'));
    expect(res.status).toBe(401);
  });

  it('cookie, подписанная чужим секретом → 401', async () => {
    const forged = signSession('admin', 'wrong-secret');
    const res = await requestThroughGate(makeContext('/api/admin/portal-audit', forged));
    expect(res.status).toBe(401);
  });

  it('валидная сессия, но роль не admin (student) → 403', async () => {
    // student-сессии не валидируются через portal_staff (без обращения к БД)
    const token = signSession('student', SECRET, Date.now(), 12345);
    const res = await requestThroughGate(makeContext('/api/admin/gallery-upload', token));
    expect(res.status).toBe(403);
  });

  it('валидная admin-сессия → запрос проходит к endpoint', async () => {
    const token = signSession('admin', SECRET); // без sub/sid — без обращения к БД
    const res = await requestThroughGate(makeContext('/api/admin/gallery-upload', token));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
  });
});

// Контекст дыры (27.08.2026, найдена архитектурным аудитом): тот же класс бага,
// что и в июле, но в трёх новых местах. /api/shift-roster отдавал ФИО/пол/возраст
// детей смены любому анониму (проверено на проде: HTTP 200), /api/foto/* — фото и
// распознанные лица, /admin/*.astro — админ-страницы по прямой ссылке.
// Причина — копипаста хелперов AlfaCRM без переноса модели доступа.
const STAFF_SECRET = 'test-staff-secret-for-roster-gate';

describe('гейт /api/shift-roster (персональные данные детей)', () => {
  let prevStaff: string | undefined;
  beforeAll(() => {
    prevStaff = process.env.STAFF_AUTH_SECRET;
    process.env.STAFF_AUTH_SECRET = STAFF_SECRET;
  });
  afterAll(() => {
    if (prevStaff === undefined) delete process.env.STAFF_AUTH_SECRET;
    else process.env.STAFF_AUTH_SECRET = prevStaff;
  });

  it('аноним без cookie → 401 (раньше было 200 с ФИО детей — дыра)', async () => {
    const res = await requestThroughGate(makeContext('/api/shift-roster?shift=1'));
    expect(res.status).toBe(401);
  });

  it('портальная сессия (любая роль) → проходит: контур /portal/rooms', async () => {
    const token = signSession('vozhaty', SECRET);
    const res = await requestThroughGate(makeContext('/api/shift-roster?shift=1', token));
    expect(res.status).toBe(200);
  });

  it('staff-кука → проходит: контур конструктора смены /staff/plan', async () => {
    const res = await requestThroughGate(makeContext('/api/shift-roster?shift=1', undefined, STAFF_SECRET));
    expect(res.status).toBe(200);
  });

  it('staff-кука с неверным значением → 401', async () => {
    const res = await requestThroughGate(makeContext('/api/shift-roster?shift=1', undefined, 'nope'));
    expect(res.status).toBe(401);
  });

  it('/api/ab-monitor-data — тот же гейт', async () => {
    const res = await requestThroughGate(makeContext('/api/ab-monitor-data?limit=30'));
    expect(res.status).toBe(401);
  });
});

describe('гейт страниц /admin/*', () => {
  it('аноним → 302 на логин (раньше страница открывалась любому)', async () => {
    const res = await requestThroughGate(makeContext('/admin/hero'));
    expect(res.status).toBe(302);
  });

  it('валидная сессия с ролью не admin → 403', async () => {
    const token = signSession('student', SECRET, Date.now(), 12345);
    const res = await requestThroughGate(makeContext('/admin/gallery', token));
    expect(res.status).toBe(403);
  });

  it('admin-сессия → страница отдаётся', async () => {
    const token = signSession('admin', SECRET);
    const res = await requestThroughGate(makeContext('/admin/ab-monitor', token));
    expect(res.status).toBe(200);
  });

  it('/admin/p-link — исключение: своя проверка ADMIN_KEY, гейт не вмешивается', async () => {
    const res = await requestThroughGate(makeContext('/admin/p-link'));
    expect(res.status).toBe(200);
  });
});

// ── Гейт альбомов смен (27.08.2026) ───────────────────────────────────────
// /api/foto/* отдавал фото и распознанные лица детей любому анониму. Доступ
// теперь даёт подписанная ссылка /foto/<id>?s=<token> → httpOnly-кука foto_s_<id>.
import { signShiftFoto } from '../lib/fotoLink';

function makeFotoContext(path: string, cookieHeader?: string) {
  const url = new URL(`http://localhost${path}`);
  const headers = new Headers();
  if (cookieHeader) headers.set('cookie', cookieHeader);
  const jar = new Map<string, string>();
  if (cookieHeader) {
    for (const part of cookieHeader.split(';')) {
      const [k, ...v] = part.trim().split('=');
      jar.set(k, v.join('='));
    }
  }
  return {
    request: new Request(url, { headers }),
    url,
    locals: {},
    cookies: { get: (name: string) => (jar.has(name) ? { value: jar.get(name)! } : undefined) },
  } as any;
}

async function requestFoto(context: ReturnType<typeof makeFotoContext>): Promise<Response> {
  const response = await onRequest(context, next);
  if (!response) throw new Error('Expected middleware response');
  return response;
}

describe('гейт /api/foto/* (фото и лица детей)', () => {
  let prevLead: string | undefined;
  beforeAll(() => { prevLead = process.env.LEAD_LINK_SECRET; process.env.LEAD_LINK_SECRET = 'test-foto-secret-mw'; });
  afterAll(() => { if (prevLead === undefined) delete process.env.LEAD_LINK_SECRET; else process.env.LEAD_LINK_SECRET = prevLead; });

  it('аноним → 401 (раньше было 200 с фото детей — дыра)', async () => {
    const res = await requestFoto(makeFotoContext('/api/foto/smena-1/people'));
    expect(res.status).toBe(401);
  });

  it('подписанная ссылка ?s= → проходит', async () => {
    const token = signShiftFoto('smena-1');
    const res = await requestFoto(makeFotoContext(`/api/foto/smena-1/people?s=${token}`));
    expect(res.status).toBe(200);
  });

  it('кука альбома → проходит', async () => {
    const res = await requestFoto(makeFotoContext('/api/foto/smena-1/zip', `foto_s_smena-1=${signShiftFoto('smena-1')}`));
    expect(res.status).toBe(200);
  });

  it('кука чужой смены не открывает альбом', async () => {
    const res = await requestFoto(makeFotoContext('/api/foto/smena-2/people', `foto_s_smena-1=${signShiftFoto('smena-1')}`));
    expect(res.status).toBe(401);
  });

  it('поддельный токен → 401', async () => {
    const res = await requestFoto(makeFotoContext('/api/foto/smena-1/days?s=deadbeef00'));
    expect(res.status).toBe(401);
  });

  it('/api/foto/image/<uuid> — любая валидная кука альбома (номера смены в пути нет)', async () => {
    const ok = await requestFoto(makeFotoContext('/api/foto/image/abc-uuid?kind=thumb', `foto_s_smena-1=${signShiftFoto('smena-1')}`));
    expect(ok.status).toBe(200);
    const anon = await requestFoto(makeFotoContext('/api/foto/image/abc-uuid?kind=thumb'));
    expect(anon.status).toBe(401);
  });
});
