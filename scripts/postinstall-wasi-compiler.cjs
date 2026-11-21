// Astro 7  @astrojs/compiler-binding-linux-x64-*  CPU（ AVX2，
//  Xeon E5 v2） SIGILL。npm ci  linux  binding，
// compiler-binding  wasm32-wasi （）。
// macOS/Windows  binding ，。
const { execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const scope = path.join(__dirname, "..", "node_modules", "@astrojs");
if (!fs.existsSync(scope)) process.exit(0);

for (const name of fs.readdirSync(scope)) {
  if (name.startsWith("compiler-binding-linux-")) {
    fs.rmSync(path.join(scope, name), { recursive: true, force: true });
  }
}

const wasi = path.join(scope, "compiler-binding-wasm32-wasi");
if (!fs.existsSync(path.join(wasi, "astro.wasi.cjs"))) {
  const tmp = path.join(__dirname, "..", ".tmp-wasi");
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  execSync("npm pack @astrojs/compiler-binding-wasm32-wasi@0.5.3 --pack-destination .tmp-wasi", {
    stdio: "inherit",
    cwd: path.join(__dirname, ".."),
  });
  const tgz = fs.readdirSync(tmp).find((f) => f.endsWith(".tgz"));
  fs.mkdirSync(wasi, { recursive: true });
  execSync(`tar -xzf "${path.join(tmp, tgz)}" -C "${wasi}" --strip-components=1`);
  fs.rmSync(tmp, { recursive: true, force: true });
}
