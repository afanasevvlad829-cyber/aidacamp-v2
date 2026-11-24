import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchWithTimeout = vi.fn();
vi.mock('../lib/fetchWithTimeout', () => ({ fetchWithTimeout: (...args: unknown[]) => fetchWithTimeout(...args) }));

const { GET } = await import('../pages/api/shift-roster');

beforeEach(() => {
  fetchWithTimeout.mockReset();
  vi.stubEnv('ALFACRM_HOSTNAME', 'crm.test');
  vi.stubEnv('ALFACRM_EMAIL', 'test@example.com');
  vi.stubEnv('ALFACRM_API_KEY', 'test-key');
});

afterEach(() => vi.unstubAllEnvs());

describe('GET /api/shift-roster — возраст при импорте', () => {
  it('оставляет возраст неизвестным при пустом dob, даже если заполнен b_date', async () => {
    const responses = [
      { token: 'test-token' },
      { items: [
        { id: 1, name: 'Ребёнок 1', dob: '', b_date: '01.01.2015' },
        { id: 2, name: 'Ребёнок 2', b_date: '01.01.2014' },
        { id: 3, name: 'Ребёнок 3', dob: '01.01.2016', b_date: '01.01.2014' },
      ] },
      { items: [] },
    ];
    fetchWithTimeout.mockImplementation(async () => ({ json: async () => responses.shift() }));

    const response = await GET({ url: new URL('https://aidacamp.ru/api/shift-roster?shift=1') } as never);
    const body = await response.json();

    expect(body.ok).toBe(true);
    expect(body.kids).toHaveLength(3);
    expect(body.kids[0].age).toBeNull();
    expect(body.kids[1].age).toBeNull();
    expect(body.kids[2].age).toEqual(expect.any(Number));
  });
});
