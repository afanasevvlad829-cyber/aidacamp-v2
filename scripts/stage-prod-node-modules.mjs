#!/usr/bin/env node
/**
 * stage-prod-node-modules.mjs — собирает минимальный production-релиз
 * (./node_modules) для aidacamp.ru: все реальные SSR-импорты из dist/server/
 * (включая @astrojs/node, pg, sharp, @anthropic-ai/sdk, archiver, marked, turndown, zod, dayjs)
 * без сборочных гигантов (astro, vite, rolldown, playwright, tailwindcss, @iconify-json/bi).
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { init, parse } from 'es-module-lexer';

const BUILTINS = new Set(builtinModules.flatMap((m) => (m.startsWith('node:') ? [m, m.slice(5)] : [m, `node:${m}`])));
const EXCLUDED_RUNTIME_ROOTS = new Set(['astro', 'playwright', '@playwright/test', 'tailwindcss', '@tailwindcss/vite', '@iconify-json/bi']);
const EXPLICIT_RUNTIME_ROOTS = ['@astrojs/node'];
const EXPLICIT_ESM_SPECIFIERS = ['@astrojs/node/server.js'];

function pkgNameFromSpecifier(spec) {
  if (!spec || spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('node:') || spec.startsWith('astro:') || BUILTINS.has(spec)) {
    return null;
  }
  const parts = spec.split('/');
  return spec.startsWith('@') ? (parts.length >= 2 ? `${parts[0]}/${parts[1]}` : null) : parts[0];
}

function walkJsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJsFiles(full, out);
    else if (entry.name.endsWith('.mjs') || entry.name.endsWith('.js') || entry.name.endsWith('.cjs')) out.push(full);
  }
  return out;
}

const STRIP_COMMENTS_RE = /\/\*[\s\S]*?\*\/|(?<![:\\])\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g;
const CJS_REQUIRE_RE = /(?:^|[^\w.$])require\s*\(\s*(?:"([^"\\]+)"|'([^'\\]+)')\s*\)/g;

function extractStaticCjsRequires(code) {
  const out = [];
  const noComments = code.replace(STRIP_COMMENTS_RE, (m) => (m.startsWith('//') || m.startsWith('/*') ? ' ' : m));
  let m;
  CJS_REQUIRE_RE.lastIndex = 0;
  while ((m = CJS_REQUIRE_RE.exec(noComments))) {
    const spec = m[1] ?? m[2];
    if (spec) out.push(spec);
  }
  return out;
}

export async function collectServerBareImports(serverDir) {
  await Promise.resolve(init);
  const esmSpecifiers = new Set();
  const cjsSpecifiers = new Set();
  const specifiers = new Set();
  const packages = new Set();
  for (const file of walkJsFiles(serverDir)) {
    const code = fs.readFileSync(file, 'utf8');
    const [imports] = parse(code);
    for (const imp of imports) {
      const spec = imp.specifier ?? imp.n;
      if (!spec) continue;
      const pkg = pkgNameFromSpecifier(spec);
      if (pkg) {
        esmSpecifiers.add(spec);
        specifiers.add(spec);
        packages.add(pkg);
      }
    }
    for (const spec of extractStaticCjsRequires(code)) {
      const pkg = pkgNameFromSpecifier(spec);
      if (pkg) {
        cjsSpecifiers.add(spec);
        specifiers.add(spec);
        packages.add(pkg);
      }
    }
  }
  return { esmSpecifiers, cjsSpecifiers, specifiers, packages };
}

function resolvePackageDir(pkgName, fromNmDir, rootNmDir) {
  const local = path.join(fromNmDir, pkgName);
  if (fs.existsSync(path.join(local, 'package.json'))) return local;
  const root = path.join(rootNmDir, pkgName);
  if (fs.existsSync(path.join(root, 'package.json'))) return root;
  return null;
}

export function collectTransitiveRuntimePackages(rootNmDir, seedPackages) {
  const visited = new Set();
  const queue = [];

  for (const pkg of seedPackages) {
    const dir = resolvePackageDir(pkg, rootNmDir, rootNmDir);
    if (!dir) throw new Error(`Runtime package "${pkg}" not found in ${rootNmDir}`);
    queue.push(dir);
  }

  while (queue.length > 0) {
    const pkgDir = queue.pop();
    if (visited.has(pkgDir)) continue;
    visited.add(pkgDir);

    const pjPath = path.join(pkgDir, 'package.json');
    if (!fs.existsSync(pjPath)) continue;
    const pj = JSON.parse(fs.readFileSync(pjPath, 'utf8'));
    const nestedNm = path.join(pkgDir, 'node_modules');

    for (const dep of Object.keys(pj.dependencies || {})) {
      if (EXCLUDED_RUNTIME_ROOTS.has(dep)) continue;
      const resolved = resolvePackageDir(dep, nestedNm, rootNmDir);
      if (!resolved) throw new Error(`Required runtime dependency "${dep}" of "${pj.name}" not found`);
      queue.push(resolved);
    }
    for (const dep of Object.keys(pj.optionalDependencies || {})) {
      if (EXCLUDED_RUNTIME_ROOTS.has(dep)) continue;
      const resolved = resolvePackageDir(dep, nestedNm, rootNmDir);
      if (resolved) queue.push(resolved);
    }
  }
  return visited;
}

function copyTree(src, dst) {
  const st = fs.lstatSync(src);
  if (st.isSymbolicLink()) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.symlinkSync(fs.readlinkSync(src), dst);
    return;
  }
  if (st.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) copyTree(path.join(src, entry), path.join(dst, entry));
    return;
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

/**
 * @param {Iterable<string>} esmSpecs
 * @param {Iterable<string>} cjsSpecs
 * @param {string} stagedOutDir
 * @returns {{ esm: Record<string, string>, cjs: Record<string, string> }}
 */
export function verifyStagedSpecifiers(esmSpecs, cjsSpecs, stagedOutDir) {
  const absOut = fs.realpathSync(path.resolve(stagedOutDir));
  const stagedNmPrefix = path.join(absOut, 'node_modules') + path.sep;
  const esmList = [...new Set(esmSpecs)];
  const cjsList = [...new Set(cjsSpecs)];
  /** @type {{ esm: Record<string, string>, cjs: Record<string, string> }} */
  const resolved = { esm: {}, cjs: {} };

  if (esmList.length > 0) {
    const probePath = path.join(absOut, `.__stage_esm_probe_${process.pid}_${randomBytes(12).toString('hex')}.mjs`);
    const probeSrc = [
      'import fs from "node:fs";',
      'import { fileURLToPath } from "node:url";',
      'const specs = JSON.parse(process.argv[2]);',
      'const prefix = process.argv[3];',
      'const out = {};',
      'for (const spec of specs) {',
      '  const url = import.meta.resolve(spec);',
      '  if (!url.startsWith("file:")) throw new Error(`Non-file resolution for "${spec}": ${url}`);',
      '  const p = fs.realpathSync(fileURLToPath(url));',
      '  if (!p.startsWith(prefix)) throw new Error(`Specifier "${spec}" resolved outside staged node_modules: ${p}`);',
      '  out[spec] = p;',
      '}',
      'process.stdout.write(JSON.stringify(out));',
    ].join('\n');

    let probeCreated = false;
    try {
      const fd = fs.openSync(probePath, 'wx', 0o600);
      probeCreated = true;
      try { fs.writeFileSync(fd, probeSrc, 'utf8'); } finally { fs.closeSync(fd); }
      const stdout = execFileSync(process.execPath, [probePath, JSON.stringify(esmList), stagedNmPrefix], {
        cwd: absOut,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      resolved.esm = JSON.parse(stdout);
    } catch (err) {
      const detail = err?.stderr ? String(err.stderr).trim() : (err?.message ?? String(err));
      throw new Error(`Fail-closed ESM check failed inside ${stagedNmPrefix}: ${detail}`);
    } finally {
      if (probeCreated) fs.rmSync(probePath, { force: true });
    }
  }

  if (cjsList.length > 0) {
    const stagedReq = createRequire(path.join(absOut, 'package.json'));
    for (const spec of cjsList) {
      let resolvedPath;
      try { resolvedPath = fs.realpathSync(stagedReq.resolve(spec)); }
      catch (err) { throw new Error(`Fail-closed CJS check failed for "${spec}": ${err?.message ?? err}`); }
      if (!resolvedPath.startsWith(stagedNmPrefix)) {
        throw new Error(`Fail-closed CJS check failed: "${spec}" resolved outside ${stagedNmPrefix}: ${resolvedPath}`);
      }
      resolved.cjs[spec] = resolvedPath;
    }
  }
  return resolved;
}

export async function stageProdRelease({ projectDir, outDir }) {
  const absProject = path.resolve(projectDir);
  const absOut = path.resolve(outDir);
  const rootNm = path.join(absProject, 'node_modules');
  const serverDir = path.join(absProject, 'dist', 'server');

  if (!fs.existsSync(serverDir)) throw new Error(`dist/server not found in ${absProject}`);

  const { esmSpecifiers, cjsSpecifiers, specifiers, packages } = await collectServerBareImports(serverDir);
  for (const pkg of packages) {
    if (EXCLUDED_RUNTIME_ROOTS.has(pkg)) {
      throw new Error(`Unexpected build-only import "${pkg}" found in dist/server/`);
    }
  }

  const seeds = new Set([...EXPLICIT_RUNTIME_ROOTS, ...packages]);
  const pkgDirs = collectTransitiveRuntimePackages(rootNm, seeds);

  fs.rmSync(absOut, { recursive: true, force: true });
  fs.mkdirSync(path.join(absOut, 'node_modules'), { recursive: true });

  const copyPackageWithoutNestedNm = (srcDir, dstDir) => {
    fs.mkdirSync(dstDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir)) {
      if (entry === 'node_modules') continue;
      copyTree(path.join(srcDir, entry), path.join(dstDir, entry));
    }
  };

  for (const pkgDir of [...pkgDirs].sort()) {
    const rel = path.relative(rootNm, pkgDir);
    copyPackageWithoutNestedNm(pkgDir, path.join(absOut, 'node_modules', rel));
  }

  verifyStagedSpecifiers([...esmSpecifiers, ...EXPLICIT_ESM_SPECIFIERS], [...cjsSpecifiers], absOut);

  return { packagesCount: pkgDirs.size, discoveredPackages: [...packages].sort(), specifiersCount: specifiers.size };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let outDir = '';
  let projectDir = process.cwd();
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) outDir = args[++i];
    else if (args[i] === '--project' && args[i + 1]) projectDir = args[++i];
  }
  if (!outDir) {
    console.error('Usage: node scripts/stage-prod-node-modules.mjs --out <dir> [--project <dir>]');
    process.exit(2);
  }
  const info = await stageProdRelease({ projectDir, outDir });
  console.log(
    `stage-prod-node-modules: staged ${info.packagesCount} packages ` +
    `(discovered: ${info.discoveredPackages.join(', ')})`,
  );
}
