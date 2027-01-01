import url from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const INTERNAL_PREFIXES = new Set(['/_', '/@', '/.', '//']);
const JUST_SLASHES = /^\/{2,}$/;
const WITH_FILE_EXT = /\/[^/]+\.\w+$/;

function isInternalPath(urlPath: string): boolean {
  const prefix = urlPath.slice(0, 2).replace(/\\/g, '/');
  return INTERNAL_PREFIXES.has(prefix) && !JUST_SLASHES.test(urlPath);
}

function resolveStaticPath(clientDir: string, urlPath: string): { filePath: string; isDirectory: boolean } {
  const filePath = path.join(clientDir, urlPath);
  const resolved = path.resolve(filePath);
  const resolvedClient = path.resolve(clientDir);
  if (resolved !== resolvedClient && !resolved.startsWith(resolvedClient + path.sep)) {
    return { filePath: resolved, isDirectory: false };
  }
  let isDirectory = false;
  try {
    isDirectory = fs.lstatSync(filePath).isDirectory();
  } catch {
    isDirectory = false;
  }
  return { filePath: resolved, isDirectory };
}

function hasIndexHtml(filePath: string): boolean {
  try {
    return fs.statSync(path.join(filePath, 'index.html')).isFile();
  } catch {
    return false;
  }
}

export function canonicalTrailingSlashLocation(requestUrl: string, clientDir: string, method = 'GET'): string | null {
  if (method !== 'GET' && method !== 'HEAD') return null;

  let fullUrl = requestUrl;
  const hashIndex = fullUrl.indexOf('#');
  if (hashIndex >= 0) fullUrl = fullUrl.slice(0, hashIndex);

  const queryIndex = fullUrl.indexOf('?');
  const urlPath = queryIndex >= 0 ? fullUrl.slice(0, queryIndex) : fullUrl;
  const urlQuery = queryIndex >= 0 ? fullUrl.slice(queryIndex + 1) : null;

  if (!urlPath.startsWith('/') || urlPath === '/' || urlPath.endsWith('/')) return null;
  if (urlPath === '/api' || urlPath.startsWith('/api/')) return null;
  if (isInternalPath(urlPath) || WITH_FILE_EXT.test(urlPath)) return null;

  let fsPath = urlPath;
  try {
    fsPath = decodeURI(fsPath);
  } catch {
    return null;
  }

  const { filePath, isDirectory } = resolveStaticPath(clientDir, fsPath);
  if (!isDirectory || !hasIndexHtml(filePath)) return null;

  return `${urlPath}/${urlQuery === null ? '' : `?${urlQuery}`}`;
}

function appendForwardSlash(value: string): string {
  return value.endsWith('/') ? value : `${value}/`;
}

export interface ClientDirOptions {
  client: string;
  server: string;
}

/**
 * Resolves the runtime client directory from @astrojs/node adapter options.
 * Supports both Astro 7.5+ portable relative paths (client: '../client', server: 'server')
 * and legacy absolute file:// URLs.
 */
export function resolveClientDir(adapterOptions: ClientDirOptions, entryModuleUrl: string): string {
  const isLegacyFileUrl =
    adapterOptions.client.startsWith('file:') && adapterOptions.server.startsWith('file:');

  const relativeClient = isLegacyFileUrl
    ? path.relative(
        url.fileURLToPath(new URL(adapterOptions.server)),
        url.fileURLToPath(new URL(adapterOptions.client)),
      )
    : adapterOptions.client;

  const serverFolder = (
    isLegacyFileUrl ? path.basename(adapterOptions.server) : adapterOptions.server
  ).replace(/\/+$/, '');

  let serverEntryFolderURL = path.dirname(entryModuleUrl);
  let previous = '';
  while (!serverEntryFolderURL.endsWith(`/${serverFolder}`)) {
    if (serverEntryFolderURL === previous) {
      throw new Error(`Could not find server directory "${serverFolder}" from "${entryModuleUrl}"`);
    }
    previous = serverEntryFolderURL;
    serverEntryFolderURL = path.dirname(serverEntryFolderURL);
  }

  const serverEntryURL = `${serverEntryFolderURL}/entry.mjs`;
  return url.fileURLToPath(new URL(appendForwardSlash(relativeClient), serverEntryURL));
}
