// Guards the desktop plugin folder the host loads as the plugin's
// `./gui-experimental` export: `gui/plugin.toml` plus the prebuilt CommonJS
// `gui/init.js`. The bundle is never `require`d here: it expects the desktop
// plugin VM's host modules.
import { readFileSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("..", import.meta.url))
const manifestFile = path.join(root, "gui", "plugin.toml")
const entryFile = path.join(root, "gui", "init.js")
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8").replace(/^\uFEFF/, "")) as {
  version?: unknown
}

let failures = 0
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`)
}

let manifest = ""
try {
  manifest = readFileSync(manifestFile, "utf8")
} catch {
  manifest = ""
}
check("plugin.toml exists", manifest.length > 0, manifestFile)
check("manifest id is deepseek-search", /^\s*id\s*=\s*"deepseek-search"\s*$/m.test(manifest))
check("manifest version matches package.json", manifest.includes(`version = "${String(pkg.version)}"`))
check("manifest targets contract 1.x", /^\s*contract\s*=\s*"1\.\d+"\s*$/m.test(manifest))
check("manifest requests server-write", /^\s*capabilities\s*=\s*\[[^\]]*"server-write"[^\]]*\]/m.test(manifest))

let bytes = 0
try {
  bytes = statSync(entryFile).size
} catch {
  bytes = 0
}
check("gui/init.js exists", bytes > 0, entryFile)
if (bytes === 0) {
  console.log("FAIL no desktop entry to inspect; run `npm run build:gui` first")
  process.exit(1)
}

const source = readFileSync(entryFile, "utf8")

check("entry is non-empty", bytes > 0, `${bytes} bytes`)
check("entry is CommonJS with a default plugin export", /module\.exports\s*=/.test(source))
check("entry requires @opencode/plugin", source.includes('require("@opencode/plugin")'))
check("entry requires @opencode/ui", source.includes('require("@opencode/ui")'))
check("entry has no ESM import/export syntax", !/^\s*(?:import|export)\s/m.test(source))
check("entry has no dynamic import()", !/\bimport\s*\(/.test(source))
check("entry bundles no Solid runtime", !/solid-js|@opencode\/plugin\/gui/.test(source))
check("entry adds no duplicate session.panel menu item", !source.includes("session.panel"))

if (failures > 0) {
  console.log(`FAIL ${failures} check(s) failed`)
  process.exit(1)
}
console.log(`ok   desktop plugin folder verified (${bytes} bytes)`)
