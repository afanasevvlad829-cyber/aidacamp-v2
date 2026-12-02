import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { canonicalTrailingSlashLocation } from '../server/canonical-static';

let clientDir = '';

function writePage(relativePath: string): void {
  const dir = path.join(clientDir, relativePath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), '<html></html>');
}

beforeAll(() => {
  clientDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aidacamp-canonical-static-'));
  writePage('ceny');
  writePage('ai-lager');
  writePage('api/status');
  fs.writeFileSync(path.join(clientDir, 'robots.txt'), 'User-agent: *\n');
});

afterAll(() => {
  fs.rmSync(clientDir, { recursive: true, force: true });
});

describe('canonical trailing slash для prerendered HTML', () => {
  it('GET без слэша → один slash-Location с неизменным query', () => {
    expect(canonicalTrailingSlashLocation('/ceny?utm_source=a%20b&x=1', clientDir, 'GET')).toBe('/ceny/?utm_source=a%20b&x=1');
  });

  it('HEAD без слэша → тот же redirect', () => {
    expect(canonicalTrailingSlashLocation('/ai-lager?x=1', clientDir, 'HEAD')).toBe('/ai-lager/?x=1');
  });

  it('slash-вариант не редиректится', () => {
    expect(canonicalTrailingSlashLocation('/ceny/?x=1', clientDir, 'GET')).toBeNull();
  });

  it('POST не редиректится', () => {
    expect(canonicalTrailingSlashLocation('/ceny?x=1', clientDir, 'POST')).toBeNull();
  });

  it('файл с расширением не редиректится', () => {
    expect(canonicalTrailingSlashLocation('/robots.txt', clientDir, 'GET')).toBeNull();
  });

  it('/api/* не редиректится даже при наличии prerendered index.html', () => {
    expect(canonicalTrailingSlashLocation('/api/status?x=1', clientDir, 'GET')).toBeNull();
  });

  it('неизвестный адрес без prerendered index.html не редиректится', () => {
    expect(canonicalTrailingSlashLocation('/definitely-unknown?x=1', clientDir, 'GET')).toBeNull();
  });

  it('.well-known не редиректится', () => {
    expect(canonicalTrailingSlashLocation('/.well-known/security.txt', clientDir, 'GET')).toBeNull();
  });
});
