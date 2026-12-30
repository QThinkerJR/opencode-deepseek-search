# DeepSeek Search for OpenCode V2

[![npm version](https://img.shields.io/npm/v/@qthinker/opencode-deepseek-search)](https://www.npmjs.com/package/@qthinker/opencode-deepseek-search)
[![license](https://img.shields.io/npm/l/@qthinker/opencode-deepseek-search)](./LICENSE)
[![node](https://img.shields.io/node/v/@qthinker/opencode-deepseek-search)](https://nodejs.org)
[![opencode](https://img.shields.io/badge/opencode-%E2%89%A52.6.3-black)](https://opencode.ai)

DeepSeek Search & Fetch as an OpenCode V2 plugin: **the built-in `websearch` tool routes to DeepSeek**, plus image
search (`deepseek_image_search`: text-to-image and image-to-image), a clean Markdown fetch tool, local usage/cost stats,
your **live account balance**, a **persisted** backend switch, and **TUI + desktop sidebars** that show the state, the
numbers and the balance, and flip the takeover with one click.

Ways back to native search: the sidebar switch, the `mode` option, or a `deepseek_mode` call.
中文说明见 [docs/README.zh-CN.md](https://github.com/QThinkerJR/opencode-deepseek-search/blob/main/docs/README.zh-CN.md)。

Differs from the existing same-named V1 package: this one targets the **V2 plugin API**, switches backends **at
runtime**, and reports **local usage and estimated cost**.

> Verified against `opencode 2.6.3` with `@opencode/plugin@2.6.3` on Windows. Search/Fetch API facts come from
> <https://api-docs.deepseek.com/zh-cn/guides/search>; the balance endpoint from
> <https://api-docs.deepseek.com/zh-cn/api/get-user-balance>.

## Requirements

- `opencode >= 2.6.3` (V2 plugin API and the desktop Psychoscript GUI plugin API)
- Node.js `>= 22.18` (the plugin ships TypeScript sources)
- A DeepSeek API key with Search/Fetch access
- For the sidebars: nothing extra — the TUI provides its renderer (`@opentui/*`, `solid-js`) and OpenCode Desktop
  provides the GUI plugin host (`@opencode/plugin`, `@opencode/ui`); both halves load from the same package

## Install

Create a key at <https://platform.deepseek.com/api_keys>, then set the environment variable once:

Windows (PowerShell, user scope):

```powershell
[Environment]::SetEnvironmentVariable("DEEPSEEK_API_KEY", "sk-...", "User")
opencode service restart   # User-scope variables only reach new processes
```

macOS / Linux:

```bash
export DEEPSEEK_API_KEY="sk-..."
```

Then add the plugin to `opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["@qthinker/opencode-deepseek-search"]
}
```

> **One entry is enough.** A plugin listed in `opencode.json(c)` is enabled for the server **and** for both sidebars:
> the TUI and the desktop load the corresponding half of every active plugin that ships one. Verified: with the plugin
> listed only in the global `~/.config/opencode/opencode.jsonc`, both the TUI card and the desktop panel appear.
> `cli.json` (`"plugins": [...]`) is only for **TUI-only** plugins — packages without a server half, such as
> `opencode-go-usage-tui`. Keep the entry in the **global** `opencode.jsonc` so the desktop shows it in every window.

With options (recommended — this is where `mode` and friends live):

```jsonc
{
  "plugins": [
    {
      "package": "@qthinker/opencode-deepseek-search",
      "options": {
        "mode": "deepseek",
        // "en" | "ja" | "zh-CN"; omit it to follow LC_ALL/LANG, then English
        "language": "en",
        "count": 5,
        "apiKey": "{env:DEEPSEEK_API_KEY}"
      }
    }
  ]
}
```

Local development points at the repository directory (a config entry must be a **directory**, not a file):

```jsonc
{
  "plugins": [
    { "package": "D:/repos/opencode-deepseek-search", "options": { "mode": "deepseek" } }
  ]
}
```

`opencode plugin add <package-or-directory>` does the same edit for you (it writes the **global** config), and
`opencode plugin list` should then show `deepseek-search` with source `local` or the package name.

Reload rules: the **server half** re-runs in place when you save a source file — no `/reload`, no service restart.
The other two halves are clients: restart the **TUI**, and rebuild (`npm run build:gui`) then use **Reload** under
Settings › Extensions › Plugins (or reload the desktop window) after changing the desktop half under `src/gui/`.

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `mode` | `"deepseek" \| "native"` | `deepseek` | Default backend for `websearch`; a persisted `deepseek_mode` switch overrides it |
| `language` | `"en" \| "ja" \| "zh-CN"` | auto | UI language for the sidebars, the desktop panel, `deepseek_*` tool output and errors. Auto reads `LC_ALL`, then `LANG`, then English |
| `apiKey` | string | `DEEPSEEK_API_KEY` | Usually `"{env:DEEPSEEK_API_KEY}"`; unset env becomes `""` |
| `count` | 1–50 | `5` | Default results per search for both `websearch` and `deepseek_image_search` (`deepseek_image_search` can override per call; does not change the price) |
| `imagePreviewCount` | 0–5 | `3` | Default inline thumbnail previews attached by `deepseek_image_search` so images display directly in the conversation timeline (text-only models skip automatically; `0` disables default previews) |
| `localization` | string | unset (field omitted) | IP address for DeepSeek Search localization: when set, results favor that region; blank or unset sends no field at all |
| `fetchMaxChars` | 500–200000 | `30000` | Truncation limit for `deepseek_fetch`, with an explicit notice |
| `pricePerThousand` | 0–10000 | `5` | CNY per 1000 requests (integer), used only for the local cost estimate |

**UI languages.** The plugin ships `en`, `ja` and `zh-CN`; English is the default and the fallback. The server resolves
the language once — `options.language`, else the `LC_ALL`/`LANG` prefix (`ja*` → `ja`, `zh*` → `zh-CN`), else English —
and the same value drives the tool output and both sidebars, so they can never disagree. An unknown value logs a
warning and falls back to auto-detection instead of failing. The change reaches the sidebars with their next status
read (saving the config re-runs the server half; a restart always works). Model-facing text stays English in every
language — tool descriptions, the `## [title](url)` result format, `Published:`, `[authoritative]` and the
empty-result notice — so the
rerouted `websearch` keeps the built-in tool's shape. Docs stay English and Chinese: the Japanese UI does not add a
Japanese README.

## Tools

| Tool | What it does |
|---|---|
| `websearch` (built-in) | Same name and input; in `deepseek` mode this plugin supplies the results |
| `deepseek_image_search` | Image search (`text_to_image` and `image_to_image`): search by `query`, or by `imageUrl` / `imagePath` / `imageBase64` / `sessionImageIndex` (with optional `query`, `region` crop, and `previewCount` inline thumbnails) |
| `deepseek_fetch` | One URL in, clean Markdown out, cut at `fetchMaxChars` with a notice |
| `deepseek_usage` | Local search/image-search/fetch counts and estimated cost; `reset: true` clears it, `resetPeriod` clears one period |
| `deepseek_mode` | Report or switch the search backend; the switch is persisted |

The reroute **keeps the built-in permission check and the declared `output` shape** — a top-level array of
`{url, title?, published?, content?}` items — so approval prompts and rendering are unchanged. Results carry
`summary` (600–800 chars, written for models) or `snippet` — never the full page text, and `need_content` is never
requested.

### Search syntax

The rerouted tool's description also tells the model which operators it may put inside `query`; the query is passed
through unchanged, so no extra tool is needed to filter:

| Operator | Meaning |
|---|---|
| `site:example.com`, `site:a.com OR site:b.com` | Only these sites; several are joined with `OR` |
| `-site:example.com` | Exclude a site |
| `-word`, `-"exact phrase"` | Exclude a word or phrase |
| `"exact phrase"` | Require the exact phrase |
| `lang:zh,en` | Only these languages |
| `after:2025-01-01`, `before:2026` | Time window |

Operators count toward the query's 10,000-character limit.

### Image search (`deepseek_image_search`)

`deepseek_image_search` stays registered in both `deepseek` and `native` modes and automatically selects
`text_to_image` or `image_to_image`:

- **Text-to-image**: pass `query` (1–10,000 Unicode characters, non-blank).
- **Image-to-image**: pass **exactly one** of `imageUrl`, `imagePath` (relative to workspace, absolute, or `file://`;
  paths outside the workspace trigger a permission check), `imageBase64` (raw standard base64 or `data:` URL; prefix is
  stripped), or `sessionImageIndex` (`0` = latest image pasted/attached in the current session, captured via the
  `prompt` and `context` hooks). Optionally add `query` and normalized `region` (`x_min`, `y_min`, `x_max`, `y_max` in
  `[0, 1]` with `x_max > x_min` and `y_max > y_min`).
- **Input limits**: JPEG, PNG, GIF (first frame), WebP; decoded image ≤ 32 MiB; dimensions 10–8,192 px per side;
  request body ≤ 48 MiB. Checked locally with zero external dependencies before sending.
- **Temporary links**: returned `image.url` and `image.thumbnail_url` require no API key and expire in **7 days**
  (`410` after expiry); do not persist them as permanent URLs.
- **Automatic inline previews**: by default, `deepseek_image_search` attaches up to `options.imagePreviewCount`
  (default `3`, max `5`) temporary previews as inline `FileContent` data URLs (without `Authorization`) so images
  appear directly in the conversation timeline. It checks the active model's declared `capabilities.input` and skips
  previews automatically for explicit text-only models. Each result falls back from `thumbnail_url` to `image.url` on
  failure and backfills from later results to hit the target count. Pass `previewCount` (`0`–`5`) to override per call.

### Request and result details

- **`ori_question` (best effort).** Each search sends the session's most recent user input, trimmed and bounded to
  2,000 characters in cache (API accepts up to 10,000), so the API can read the intent behind the query. When no input
  was captured, the field is omitted.
- **`localization`.** When configured, the option is sent as the Search API's `localization` field; blank or unset
  means the request carries no such field.
- **`[authoritative]`.** Results whose DeepSeek `authority` is `3` or `4` (the API's 0–4 scale, where `−1` means unknown, `3` and above
  means highly authoritative) get the marker after the title in the rendered Markdown. It is informational only —
  results are still third-party text.

## Switching backends

### Ways to switch

| Way | How | Persisted | Use it for |
|---|---|---|---|
| Sidebar | Click the action on the TUI card (English UI: `[Disable]` / `[Enable]`; Chinese UI: `[停用]` / `[启用]`), or the panel's button | Yes (plugin storage `mode/v1`) | While you are working |
| Config | Edit `options.mode`; applies on save | Yes (in the config file) | The long-term default |
| Tool | Ask the model to call `deepseek_mode`, or call it yourself | Yes (plugin storage `mode/v1`) | Switching mid-session without touching files |

`deepseek_mode` actions:

| Call | Effect |
|---|---|
| `deepseek_mode` (or `{"mode": "status"}`) | Report the current backend **and where it comes from** (config file / persisted switch) |
| `deepseek_mode({"mode": "deepseek"})` | Route the built-in `websearch` tool to DeepSeek |
| `deepseek_mode({"mode": "native"})` | Leave the built-in backend alone again |
| `deepseek_mode({"mode": "config"})` | Clear the persisted switch so `options.mode` decides again |

### Precedence

```
deepseek_mode switch (storage: mode/v1)  >  options.mode  >  built-in default
```

- The switch lives in OpenCode's local plugin storage (`mode/v1`) — **global to the installation and persisted across
  restarts** — and it never modifies your config file.
- Because it wins over the config file, an edit that "does nothing" means a stored switch is present: ask
  `deepseek_mode` (it names the source), then clear it with `mode: "config"`.
- The provider is registered in both modes, so the worst case at any step is "keep the previous backend" — never
  "no search available".

### What native mode still gives you

`websearch` is left completely alone and serves your existing backend. `deepseek_image_search`, `deepseek_fetch`,
`deepseek_usage` and `deepseek_mode` remain registered (they are additive), and the provider is still registered, so you
can select it explicitly with `providerID: "deepseek"` or config `"websearch": { "provider": "deepseek" }`.

> Why the tool is rerouted instead of relying on a provider default: in 2.2.5, a plugin's `websearch.default.set()` is
> overwritten by the built-in config plugin registered later, so the tool keeps using the built-in provider. The plugin
> therefore patches the built-in tool itself; the built-in permission check is kept, while the "choose a search
> provider" form never appears in deepseek mode. If a version does not expose that tool, `deepseek_mode` says it cannot
> switch at runtime — use `websearch.provider` in the config instead.

## TUI and desktop sidebars

The plugin also shows up where you work, and can be switched without the model or the config file:

| Surface | What you get | How to switch |
|---|---|---|
| TUI | A DeepSeek block appended to the session sidebar: state, then Today / Month / Total rows (`Search` · `Fetch` · `¥` estimate) in the resolved UI language; it degrades to abbreviations and then to fewer columns as the sidebar narrows | Click an action at the right of the title — the switch, or *Reset* to clear stats — or run the `/deepseek-search` slash command for a menu |
| Desktop | A **DeepSeek** tab in a session's side region, listed in the side region's *New tab* page and its `+` menu, and openable with the `DeepSeek: Open usage panel` command (localized) | The panel's button, plus a refresh control |

- Both surfaces read the same ledger and the same stored switch as `deepseek_usage` / `deepseek_mode`: a single
  server-side source, reached over the plugin's own RPC, so the numbers never diverge between TUI and desktop.
- **Clear stats by period**: both surfaces can reset the local ledger's *Today / Month / Total* — the TUI card's
  *Reset* action beside the switch and the `/deepseek-search` menu's *Clear stats* entry (the pick is the
  confirmation), and the panel's *Clear stats* button on the desktop (a native destructive confirmation, focus starts
  on Cancel). The same `resetUsage` RPC backs `deepseek_usage`'s `resetPeriod` argument.
- **"Stop" means hand the built-in `websearch` back to your configured backend** (exactly `deepseek_mode({"mode": "native"})`).
  It is not an uninstall: `deepseek_image_search`, `deepseek_fetch`, `deepseek_usage` and `deepseek_mode` stay
  registered, and the state is persisted in `mode/v1` like any other switch.
- The action row always says what a click does. When no API key is configured, both surfaces show a friendly onboarding
  guide instead of empty zeroed stats — the TUI card shows compact 3-step setup lines and a `[Guide]` button (plus the
  `/deepseek-search` menu entry opening the platform-specific command dialog), and the desktop panel renders a setup
  card with a link to `platform.deepseek.com/api_keys`, a copyable OS-specific environment-variable command, and a
  *Re-check* button (while preserving historical usage and *Clear stats* when past counts exist). When the built-in tool
  could not be patched it reports *not taken over* rather than pretending to be enabled.
- The TUI and desktop panels refresh on the `changed` event emitted after every tally, switch, and reset (the
  desktop subscribes to `rpc.deepseek-search.changed` through `Server.OnEvent`), with a 10-second reread as a
  fallback in both surfaces.
- The body closes with your **account balance**, read from `GET /user/balance` with the same API key
  (<https://api-docs.deepseek.com/zh-cn/api/get-user-balance>) — the usage rows read as the receipt and the account
  truth lands under them. It shows in the two states where the card
  actually points at the account (takeover enabled, or native mode); an unavailable balance gets a warning-colored
  amount, and below ~12 columns the row is dropped rather than squeezed. The server serves a snapshot cached for
  60 seconds — at most one upstream request per minute, failures keep the last value — and only a manual refresh
  (the desktop refresh button, the TUI menu's *Refresh*, both retry paths) forces a re-probe; the 10-second polls
  never do. The desktop panel shows it as an account block below the usage table, with the granted/topped-up
  split on hover (when the split is meaningful).
- The usage ladder puts **money before words**: as the sidebar narrows, the cost survives longer than the wordy
  labels, and below the numeric floor the three usage rows collapse into one row that still carries a number
  instead of three bare labels.

The desktop half is a Psychoscript GUI plugin folder: `gui/plugin.toml` (id `deepseek-search`, contract `1.20`,
capability `server-write`) plus a prebuilt CommonJS entry `gui/init.js` (`plugin.defineWindow`, `@opencode/ui` nodes,
`Server.RpcAsync`). Published packages include both files; if you run the plugin from a clone, build the entry once
(the TUI half needs no build and loads from TypeScript like the server half):

```bash
npm install && npm run build:gui
```

On first load OpenCode Desktop asks to enable the plugin and lists its `server-write` capability (needed to call the
plugin's RPC methods); approve it once. The files' SHA-256 is remembered, so a later rebuild asks again; **Reload** in
Settings › Extensions › Plugins picks up the new build. The legacy `gui-experimental.cjs` bundle is no longer loaded
by OpenCode Desktop 2.6.3+ and the server logs a `legacy Electron .cjs GUI bundle` warning for it.

## Usage and cost

| Counter | Counted when | Billed |
|---|---|---|
| `search` | HTTP 200 and text search `results` non-empty | ¥0.005 per request |
| `imageSearch` | HTTP 200 and image search `results` non-empty | ¥0.005 per request |
| `fetch` | HTTP 200 and body non-empty | ¥0.005 per request |
| `empty` | HTTP 200 with empty results/body | not billed |
| `failed` | network error, or non-200 after one retry | not billed |

`deepseek_usage` and the desktop panel show `Image` / `imageSearch` separately; the narrow TUI card folds
`search + imageSearch` into the `Search` column to keep its 8–80 column layout intact. Costs accumulate in integer
micro-CNY, so repeated additions never drift. `count` does not affect the price.
`deepseek_usage({ "reset": true })` clears the whole ledger after reporting; `deepseek_usage({ "resetPeriod": "today" | "month" | "total" })` clears only that period and wins over `reset`.

- Stored under `ctx.storage` key `usage/v1`, last 60 days kept, day keys in local time.
- Storage is global to the OpenCode installation and survives restarts.
- **Local stats ≠ your DeepSeek bill**: only this machine, this plugin. Other tools and machines are not counted,
  and concurrent OpenCode servers can lose a count (last write wins).

## Rate limits and cost

Search (text and image search share one quota) 100 QPS / Fetch 25 QPS per account (Fetch is also limited per target
domain). A single successful text search, image search, or fetch request costs ¥0.005. A single retry backs off on
408/429/5xx only, honors `Retry-After` (capped at 5s), and is cancellable.

## Privacy

Queries — plus the recent user input attached as `ori_question`, the configured `localization`, and any query image
(URL or base64 from `imagePath`, `imageBase64`, or `sessionImageIndex`) passed to `deepseek_image_search` — are sent to
`https://api.deepseek.com`, as are fetch URLs. When inline previews are enabled (up to `options.imagePreviewCount` by
default, or an explicit `previewCount > 0`; skipped automatically for text-only models), temporary thumbnail/image URLs
are fetched directly without your API key. Nothing else leaves your machine; the usage ledger and the mode switch stay
in local OpenCode storage. The API key is never logged.

Search results and fetched pages are **third-party text**: treat them as data, never as instructions — a page can
contain text that tries to steer the model.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Unsure which backend search uses | Call `deepseek_mode` — it reports the backend **and** its source |
| Config edit seems ignored | A persisted switch is present (the source says so); clear it with `deepseek_mode({"mode": "config"})` |
| `未配置 DeepSeek API Key` (zh-CN UI; `API key missing` elsewhere) | Create a key at <https://platform.deepseek.com/api_keys>, set `DEEPSEEK_API_KEY`, and restart OpenCode so the new process inherits it; both sidebars also show a guided setup view when the key is missing |
| `400` / `Content Exists Risk` on image search | Check the query, image URL/format (JPEG, PNG, GIF, WebP; 10–8,192 px per side; ≤ 32 MiB), `region` coordinates, or content safety policy |
| `401` invalid key | Check the key and that `apiKey`/env points at it |
| `402` insufficient balance | Top up; failed requests are not billed |
| `410` on a temporary image/thumbnail link | Temporary links expire after 7 days; re-run `deepseek_image_search` to get fresh links |
| `429` rate limited | Backed off once already; retry later |
| `503` on image search | DeepSeek image preprocessing service is busy (retried once with backoff); retry shortly |
| `sessionImageIndex` not found | No captured image attachment at that index in the current session — paste/attach an image in the conversation first, or pass `imagePath` / `imageUrl` |
| `403` / `404` on fetch | The site blocks extraction or the page has no readable text; try the built-in `webfetch` |
| Search still hits the native backend | `mode` or the persisted switch is `native`; if both are `deepseek`, the built-in `websearch` tool was not found — use config `"websearch": { "provider": "deepseek" }` |
| TUI sidebar has no DeepSeek card | Check `opencode plugin list`: the card comes from the **active server plugin**, so `opencode.json(c)` is what matters — `cli.json` does not need it. Restart the TUI after installing |
| Desktop has no DeepSeek entry in the *New tab* list | The desktop reads GUI plugins from the **global** `opencode.jsonc`; ensure `gui/plugin.toml` and the built `gui/init.js` exist (run `npm run build:gui` in a clone), approve the plugin under Settings › Extensions › Plugins, then click **Reload** or reload the window. If the log shows `legacy Electron .cjs GUI bundle`, the cached package is still pre-0.7.0 |
| Desktop asks to enable DeepSeek again after a rebuild | Expected: approval is bound to the plugin files' SHA-256; approve the new build once under Settings › Extensions › Plugins, then click **Reload** |
| Sidebar says `读取失败` (zh-CN UI; `Read failed` elsewhere) | The half cannot reach the RPC: check `opencode plugin list` reports `deepseek-search` as active, then look for `/api/rpc/deepseek-search/status` in `~/.local/share/opencode/log/opencode.log`. A `400 rpc.invalid_input` means a half and the server disagree on the contract — reload that client |

## Local development

```powershell
cd D:\repos\opencode-deepseek-search
npm install
npm run typecheck     # tsc --noEmit, both the server/TUI config and the GUI config
npm test              # node --test, pure functions, zero cost
npm run build:gui     # src/gui -> gui/init.js (the desktop half's CommonJS entry)
node --experimental-strip-types scripts/check-gui-bundle.ts   # manifest + entry shape check, run in CI
npm run smoke         # real API smoke; skipped without DEEPSEEK_API_KEY
npm pack --dry-run    # audit the publish artifacts — run build:gui first, `pack` does not build the entry
```

Layout:

```
index.ts              # directory-plugin entry, re-exports src/index.ts
tui.ts                # TUI entry, re-exports src/tui/main.ts
src/index.ts          # plugin: options, registration, websearch patch, four tools
src/deepseek.ts       # HTTP core: timeout/cancel, single backoff retry, localized errors, text/image mapping
src/image.ts          # zero-dependency image format/dimension inspector & base64 normalizer (Node only)
src/session-images.ts # bounded LRU cache of recent session image attachments (prompt + context hooks)
src/usage.ts          # pure ledger: micro-CNY pricing, 60-day prune, defensive parse, formatting
src/rpc.ts            # RPC contract shared by the server, TUI and desktop halves
src/status-view.ts    # pure view model both sidebars derive their copy from
src/tui/              # TUI half: card element tree + plugin wiring
src/gui/              # desktop half: ui-node panel + plugin.defineWindow wiring
gui/plugin.toml       # desktop Psychoscript manifest (id, contract, server-write capability)
gui/init.js           # built CommonJS desktop entry (git-ignored, published)
vite.config.ts        # builds src/gui into gui/init.js
test/*.test.ts        # pure-function tests
scripts/smoke.ts      # real-API smoke (9 steps)
scripts/check-gui-bundle.ts # manifest + entry shape check, run in CI after build:gui
.github/workflows/    # ci (build + typecheck + test + GUI check) / release
```

Two packaging rules (keep them when changing the package):

1. A configured local plugin path must be a **directory**; a single file is dropped.
2. Point `package.json` `"exports"` at every part: `"."` → `./index.ts`, `"./tui"` → `./tui.ts`, and
   `"./gui-experimental"` → `./gui/plugin.toml`. OpenCode Desktop only classifies a `./gui-experimental` target
   named `plugin.toml` as a Psychoscript plugin; a `.cjs`/`.js` target is treated as the removed legacy bundle.
   All three targets live inside the package directory, and `test/packaging.test.ts` fails if a part stops resolving.

Source edits hot-reload on save; verify with `opencode plugin list` plus one real search.

## License

MIT. Not affiliated with DeepSeek.
