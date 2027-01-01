import http from 'node:http';
import { describe, expect, it } from 'vitest';
import { createGracefulShutdown } from './graceful-shutdown';

describe('createGracefulShutdown', () => {
  it('closes an idle server immediately with exit code 0', async () => {
    const server = http.createServer((_req, res) => res.end('ok'));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const codes: number[] = [];
    const started = Date.now();
    const shutdown = createGracefulShutdown(server, {
      forceTimeoutMs: 2000,
      exit: (code) => codes.push(code),
    });
    shutdown();
    shutdown();
    await new Promise((r) => setTimeout(r, 80));
    expect(codes).toEqual([0]);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('forces shutdown with exit code 1 when an in-flight request exceeds timeout', async () => {
    const held: { res: http.ServerResponse | null } = { res: null };
    const server = http.createServer((_req, res) => {
      held.res = res;
      res.writeHead(200);
      res.flushHeaders();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const req = http.get(`http://127.0.0.1:${port}/`);
    req.on('error', () => {});
    await new Promise((r) => setTimeout(r, 40));

    const codes: number[] = [];
    const shutdown = createGracefulShutdown(server, {
      forceTimeoutMs: 80,
      exit: (code) => codes.push(code),
    });
    shutdown();
    await new Promise((r) => setTimeout(r, 200));
    held.res?.destroy();
    req.destroy();
    expect(codes).toEqual([1]);
  });
});
