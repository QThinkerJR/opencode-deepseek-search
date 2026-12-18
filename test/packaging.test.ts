import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { Host } from "@opencode/plugin/host"

const root = fileURLToPath(new URL("..", import.meta.url))

test("package.json exports every plugin part", () => {
  // Strip a BOM defensively: hand-edited manifests sometimes keep one, and JSON.parse rejects it.
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8").replace(/^\uFEFF/, "")) as Record<
    string,
    unknown
  >
  assert.deepEqual(pkg.exports, {
    ".": "./index.ts",
    "./tui": "./tui.ts",
    "./gui-experimental": "./gui/plugin.toml",
  })
})

test("desktop manifest stays in sync with package metadata", () => {
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8").replace(/^\uFEFF/, "")) as Record<
    string,
    unknown
  >
  const manifest = readFileSync(path.join(root, "gui", "plugin.toml"), "utf8")
  assert.match(manifest, /^\s*id\s*=\s*"deepseek-search"\s*$/m)
  assert.ok(manifest.includes(`version = "${String(pkg.version)}"`))
  assert.match(manifest, /^\s*contract\s*=\s*"1\.\d+"\s*$/m)
  assert.match(manifest, /^\s*capabilities\s*=\s*\[[^\]]*"server-write"[^\]]*\]/m)
})

// The resolved entrypoint is a file: URL, so normalise it before comparing; basename keeps this separator-agnostic.
test("server entry resolves to the repository root index.ts", () => {
  const entry = Host.resolve({ directory: root })
  assert.ok(entry.server, "server entry did not resolve")
  assert.equal(path.basename(fileURLToPath(entry.server)), "index.ts")
})

test("tui entry resolves to the repository root tui.ts", () => {
  const entry = Host.resolve({ directory: root })
  assert.ok(entry.tui, "tui entry did not resolve")
  assert.equal(path.basename(fileURLToPath(entry.tui)), "tui.ts")
})

test("gui entry resolves to the Psychoscript plugin.toml manifest", () => {
  const entry = Host.resolve({ directory: root })
  assert.ok(entry.gui, "gui entry did not resolve")
  assert.equal(entry.gui.format, "psychoscript")
  assert.equal(path.basename(fileURLToPath(entry.gui.manifest)), "plugin.toml")
  assert.equal(path.basename(path.dirname(fileURLToPath(entry.gui.manifest))), "gui")
})
