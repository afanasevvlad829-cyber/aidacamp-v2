import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import url from 'node:url';
import { canonicalTrailingSlashLocation } from './canonical-static';

process.env.ASTRO_NODE_AUTOSTART = 'disabled';

const { handler, options } = await import('@astrojs/node/server.js');

type AdapterOptions = typeof options;

function appendForwardSlash(value: string): string {
  return value.endsWith('/') ? value : `${value}/`;
}

function resolveClientDir(adapterOptions: AdapterOptions): string {
  const clientURLRaw = new URL(adapterOptions.client);
  const serverURLRaw = new URL(adapterOptions.server);
  const relativeClient = path.relative(url.fileURLToPath(serverURLRaw), url.fileURLToPath(clientURLRaw));
  const serverFolder = path.basename(adapterOptions.server);

  let serverEntryFolderURL = path.dirname(import.meta.url);
  let previous = '';
  while (!serverEntryFolderURL.endsWith(serverFolder)) {
    if (serverEntryFolderURL === previous) {
      throw new Error(`Could not find server directory "${serverFolder}" from "${import.meta.url}"`);
    }
    previous = serverEntryFolderURL;
    serverEntryFolderURL = path.dirname(serverEntryFolderURL);
  }

  const serverEntryURL = `${serverEntryFolderURL}/entry.mjs`;
  return url.fileURLToPath(new URL(appendForwardSlash(relativeClient), serverEntryURL));
}

function hostOptions(host: string | boolean): string {
  if (typeof host === 'boolean') return host ? '0.0.0.0' : 'localhost';
  return host;
}

const clientDir = resolveClientDir(options);
const port = process.env.PORT ? Number(process.env.PORT) : options.port ?? 8080;
const host = process.env.HOST ?? hostOptions(options.host);

const listener: http.RequestListener = (req, res) => {
  try {
    decodeURI(req.url ?? '');
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request.');
    return;
  }

  const location = canonicalTrailingSlashLocation(req.url ?? '/', clientDir, req.method ?? 'GET');
  if (location) {
    res.statusCode = 301;
    res.setHeader('Location', location);
    res.end();
    return;
  }

  void handler(req, res);
};

const server = process.env.SERVER_CERT_PATH && process.env.SERVER_KEY_PATH
  ? https.createServer(
      {
        key: fs.readFileSync(process.env.SERVER_KEY_PATH),
        cert: fs.readFileSync(process.env.SERVER_CERT_PATH),
      },
      listener,
    )
  : http.createServer(listener);

server.on('error', (error) => {
  console.error(error);
  process.exitCode = 1;
});

server.listen(port, host, () => {
  const address = server.address();
  const shownPort = typeof address === 'object' && address ? address.port : port;
  console.log(`Server listening on ${process.env.SERVER_CERT_PATH ? 'https' : 'http'}://${host}:${shownPort}`);
});
