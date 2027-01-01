import type http from 'node:http';
import type https from 'node:https';

export interface GracefulShutdownOptions {
  exit?: (code: number) => void;
  forceTimeoutMs?: number;
}

export function createGracefulShutdown(
  server: http.Server | https.Server,
  options: GracefulShutdownOptions = {},
): () => void {
  const exit = options.exit ?? ((code: number) => process.exit(code));
  const forceTimeoutMs = options.forceTimeoutMs ?? 5000;
  let shuttingDown = false;
  let exited = false;

  const exitOnce = (code: number) => {
    if (exited) return;
    exited = true;
    exit(code);
  };

  return () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const timer = setTimeout(() => {
      server.closeAllConnections?.();
      exitOnce(1);
    }, forceTimeoutMs);
    timer.unref();
    server.close(() => {
      clearTimeout(timer);
      exitOnce(0);
    });
    server.closeIdleConnections?.();
  };
}
