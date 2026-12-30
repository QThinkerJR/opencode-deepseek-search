# Changelog

All notable changes to this package. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the version numbers follow [Semantic Versioning](https://semver.org/).

## [0.8.0] - 2026-12-30

### Added

- **Image search (`deepseek_image_search`)**: unified single tool supporting both `text_to_image` (pass `query`) and
  `image_to_image` (pass one of `imageUrl`, `imagePath`, `imageBase64`, or `sessionImageIndex`, plus optional `query`
  and normalized `region` crop coordinates in `[0, 1]`).
- **Zero-dependency image validation (`src/image.ts`)**: sniffs JPEG/PNG/GIF/WebP magic bytes, parses header dimensions
  (10–8,192 px per side), normalizes raw or `data:` base64 strings, and checks the 32 MiB image and 48 MiB request
  body limits before sending requests.
- **Session image attachment direct search (`src/session-images.ts`)**: bounded LRU cache fed by both `prompt` and
  `context` session hooks so `sessionImageIndex: 0` searches the most recent image pasted/attached in the session.
- **Automatic inline thumbnail previews**: `options.imagePreviewCount` (`0`–`5`, default `3`) and per-call
  `previewCount` (`0`–`5`) fetch temporary previews without sending `Authorization` and return them as `FileContent`
  data URLs so images display directly in the conversation timeline. Active models explicitly declared as text-only
  (`capabilities.input` without `image`) skip previews automatically; failed thumbnails fall back to `image.url` and
  backfill from subsequent results, with exact attached result indices noted in the Markdown output.
- **Separated `imageSearch` usage tracking (U1)**: ledger (`usage/v1`) and RPC `status.counts` (optional,
  backward-compatible) now track `imageSearch` separately; `deepseek_usage` and the desktop panel show it explicitly,
  while the narrow TUI card merges `search + imageSearch` into `Search` to preserve the 8–80 column layout.
- **Friendly missing-API-key onboarding**: when `DEEPSEEK_API_KEY` is absent, both sidebars enter a `warn` setup state
  instead of showing zeroed usage rows — the desktop panel renders a guided card with a link to
  `platform.deepseek.com/api_keys`, a copyable OS-specific command, and *Re-check*; the TUI card shows a compact
  3-step guide with a `[Guide]` button and `/deepseek-search` menu entry; `deepseek_mode` appends a setup note.

### Changed

- Aligned Search API limits with the latest official docs: `query` and `ori_question` limits raised from `128` to
  `10,000` Unicode code points (rejecting whitespace-only queries; session `ori_question` cache bounded to 2,000 chars).
- Extended `httpError` with `image_search`-specific localized messages for `400` (including `Content Exists Risk`),
  `413`, and `503` (retried once with backoff); image searches use a 60-second timeout.
- Updated `scripts/smoke.ts` with `text_to_image`, `image_to_image` (official URL + `region`), and local PNG header
  checks.

### Fixed

- Fixed desktop sidebar button text overflowing and colliding with sibling controls in narrow panels across all
  locales (`en`, `ja`, `zh-CN`): shortened verbose action labels (`panel.label.on`/`off`/`warn` and `guide.copyEnv`)
  and moved the full takeover/release descriptions into hover tooltips (`panel.help.on`/`off`/`warn`), set
  `shrink: false` on panel/guide/period buttons, and enabled `wrap: true` on the action and reset-period rows (plus
  the loading status text).

## [0.7.0] - 2026-12-18

### Fixed

- The desktop launcher no longer shows two DeepSeek entries in the `+` menu and New tab list: the panel's built-in
  launcher (`PanelSpec.launcher` defaults to `true`) already lists it, so the extra `session.panel` menu item was
  removed.

### Changed

- **Desktop side panel migrated to the OpenCode Desktop Psychoscript GUI plugin API**: the desktop half is now a
  `gui/plugin.toml` manifest (id `deepseek-search`, contract `1.20`, capability `server-write`) plus the built
  CommonJS entry `gui/init.js` using `plugin.defineWindow`, `@opencode/ui` nodes and `Server.RpcAsync`. OpenCode
  Desktop 2.6.3+ no longer loads the legacy `@opencode/plugin/gui` Solid bundle (`gui-experimental.cjs`); the server
  now logs a `legacy Electron .cjs GUI bundle` warning instead of showing the panel. Requires `opencode >= 2.6.3`.
- `package.json` now exports all plugin parts: `.` → `./index.ts`, `./tui` → `./tui.ts`,
  `./gui-experimental` → `./gui/plugin.toml`; published `files` include `gui/plugin.toml` and `gui/init.js`.
  Dev dependencies are aligned to `@opencode/plugin@2.6.3` / `@opencode/theme@2.6.3`.
- The desktop panel renders with semantic theme tokens and localized labels driven by the same server-resolved
  `status.language` as the TUI; RPC responses unwrap the `{ output }` envelope returned by `Server.RpcAsync`.
- The desktop panel subscribes to the server's `rpc.deepseek-search.changed` event through `Server.OnEvent` and
  keeps the 10-second poll as a missed-event fallback.

## [0.6.0] - 2026-12-08

### Changed

- Follows the OpenCode upgrade: the built-in `websearch` tool now declares a top-level result array, so the reroute
  projects to `{url, title?, published?, content?}` items and the plugin requires `opencode >= 2.4.5`.

### Fixed

- The rerouted `websearch` tool was rejected by the host with `Tool returned an invalid value for its output schema:
  Expected array`: it still returned the previous `{ provider, results }` envelope with `published` nested under
  `time`. The output now matches the built-in tool's array shape, omitting absent optionals instead of setting them
  to `undefined`.

## [0.5.0] - 2026-11-09

### Added

- **Reset usage stats by period**: `deepseek_usage` gained a `resetPeriod` argument (`"today" | "month" | "total"`,
  wins over `reset`), and both sidebars gained *Clear stats* entries — the TUI card's *Reset* action beside the switch
  plus the `/deepseek-search` menu entry (the pick is the confirmation), and a desktop panel button with a native
  destructive confirmation — backed by a new `resetUsage` RPC method that clears exactly the chosen period of the
  local ledger. Resets initiated through the tool now emit the `changed` event too, so the sidebars reflect a cleared
  ledger immediately instead of on their next poll.

### Changed

- The TUI slash command is renamed `/deepseek` → `/deepseek-search`, matching the plugin id, and its title now
  mentions stats reset (`DeepSeek: search takeover and stats reset`).

### Fixed

- The TUI slash command was unreachable from slash completion and the command palette: its keymap layer declared no
  `mode`, which binds it to the `base` input mode that the completion popup and the palette both switch away from,
  and it never declared `palette: true`. The layer now uses `mode: "global"` and the command shows in the palette.

## [0.4.0] - 2026-11-06

### Added

- **`localization` option**: an optional IP address sent as the Search API's `localization` field so results favor that
  region; blank or unset omits the field entirely.
- **Query operators in the rerouted tool's description**: the model is now told about `site:` (one site, or several
  joined with `OR`), `-site:`, `-word` / `-"exact phrase"`, `"exact phrase"`, `lang:zh,en` and
  `after:2025-01-01` / `before:2026`, so it can filter inside the query; operators count toward the 128-character
  query limit.
- **`ori_question` passthrough (best effort)**: each search sends the session's most recent user input, trimmed and cut
  to 128 characters, so the API can read the intent behind the query; when no input was captured the field is omitted.
- **`[authoritative]` markers**: results whose `authority` is `3` or `4` (the API's 0–4 scale, where `−1` means unknown) get the marker after the
  title in the rendered Markdown; the numeric scores themselves stay out of the result shape.

## [0.3.2] - 2026-11-04

### Added

- **Account balance in both sidebars**: the server probes `GET /user/balance`
  (<https://api-docs.deepseek.com/zh-cn/api/get-user-balance>) with the same API key and serves a
  cached snapshot through the `status` RPC as an optional `balance` field — 60s TTL, at most one upstream request
  per minute, failures keep the last snapshot, and the balance is absent until the first successful probe. The TUI
  card closes its body with the balance (warning-colored when the account cannot pay, dropped below ~12 columns
  instead of squeezed, shown only in the two states that point at the account); the desktop panel shows an account
  block below the usage table with the granted/topped-up split on hover (shown only when both components are
  non-zero). Manual refresh (the desktop refresh
  button, the TUI dialog's *Refresh*, both retry paths) forces a re-probe; the 10-second polls never do.
- **Sidebar display overhaul**: the usage ladders now put money before words (the cost survives to much narrower
  widths in every language, and the old words-only rungs that outranked a cheaper money row are gone), below the
  numeric floor the three usage rows collapse into one digit-carrying row instead of bare labels, the TUI body
  gained three text tiers plus a 2-column indent on wider sidebars, the state word goes bold when the glyph is
  dropped, and the desktop panel tightens its table typography (10px chunk gaps, trailing separators removed,
  letter-spacing on Latin labels only, a 12px glyph cell, money chunks that never wrap away from their digits).

### Removed

- `tools/switch-mode.ps1`, the terminal helper that rewrote `options.mode` in `opencode.jsonc`. The switch has lived in
  plugin storage (`mode/v1`) since the first release and `deepseek_mode` covers the terminal case, so the script only
  duplicated it — and on Windows PowerShell 5.1 its `Set-Content -Encoding UTF8` wrote a BOM, after which
  `opencode plugin add/update/remove` rejected the whole config as invalid.

## [0.3.0] - 2026-11-02

### Added

- **UI languages `en` / `ja` / `zh-CN`**: the server resolves the language once (`options.language` > `LC_ALL`/`LANG` >
  English) and carries it to both sidebars over RPC, so tool output, the TUI card, the desktop panel, commands, menus
  and dialogs always speak the same language. Every language owns its narrow-width ladder; the Japanese copy is new and
  the Chinese copy keeps the previous wording.
- `options.language` (`"en" | "ja" | "zh-CN"`, unset = auto). An unknown value logs a warning and falls back to
  auto-detection instead of blocking the plugin.

### Changed

- **The default UI language is now English.** To keep the previous Chinese interface, set `"language": "zh-CN"` in the
  plugin options; the sidebars pick it up on their next status read (a restart always works).
- Console diagnostics are English in every language, and the `deepseek_fetch` Markdown header follows the UI language
  instead of a hardcoded Chinese `来源:`.

## [0.2.1] - 2026-11-02

### Changed

- Release plumbing only: this version exists to validate the package's npm **Trusted Publishing** connection, so
  tag-triggered releases publish with provenance and no long-lived token. No functional change since 0.2.0.

## [0.2.0] - 2026-11-02

### Added

- **TUI sidebar card** (`sidebar.content`): takeover state, today / month / lifetime usage, and a one-click
  enable/disable at the right edge of the title. Everything degrades with the sidebar's *measured* width — full
  `Search` / `Fetch` words when they fit, abbreviations only when they do not, never a wrapped row. `/deepseek`
  opens the same actions as a menu, and the card also appears when the takeover is disabled.
- **Desktop side panel**: a DeepSeek tab in a session's side region, listed in the side region's *New tab* page and
  its `+` menu, plus the `DeepSeek: 打开统计面板` command. Ships as the prebuilt CommonJS `gui-experimental.cjs`
  bundle the desktop app requires.
- **RPC contract between the halves** (`status`, `setMode`, a `changed` event), so both sidebars read the same ledger
  and the same stored switch as the tools. There is no second source of truth.
- **`counts` in the `status` payload** (optional): structured today / month / lifetime counters, so each surface can
  lay the numbers out for its own width. Older clients keep working off the pre-formatted strings.
- **Packaging regression test**: `package.json` must stay free of `exports`, and the root entries (`index.ts`,
  `tui.ts`, `gui-experimental.cjs`) must keep resolving for both directory and installed-package resolution.

### Changed

- `peerDependencies["@opencode/plugin"]` is now `>=2.2.5`; `@opentui/core`, `@opentui/solid`, `solid-js` and
  `@opencode/theme` are declared as optional peers, because the host provides them.
- `npm run typecheck` covers the GUI project as well; `prepublishOnly` builds the GUI bundle; CI builds and checks
  the bundle before running the tests, and the release workflow does the same before publishing.
- Docs: which file enables which half (`opencode.json(c)` for server + desktop, `cli.json` for the TUI), the reload
  rules for each half, and troubleshooting entries for the three “nothing shows up” cases.

### Fixed

- The TUI card no longer wraps its usage rows in a narrow sidebar, and its action row can no longer be clipped.
- `status` RPC calls must send an empty object; an omitted input was rejected as `rpc.invalid_input` (400).
- The desktop panel now registers a `session.panel` menu item, so it appears in the side region's launcher instead of
  being reachable only from the command palette.
- Removed the UTF-8 BOM from `package.json`, which made Vite's JSON parse fail while building the GUI bundle.

## [0.1.1] - 2026-11-01

### Changed

- npm landing page uses the English README, plus badges; repository URLs aligned with the public repo.

## [0.1.0] - 2026-11-01

### Added

- First release: the built-in `websearch` tool routed to DeepSeek Search, `deepseek_fetch` (clean Markdown),
  `deepseek_usage` (local counts and estimated cost), `deepseek_mode` (persisted backend switch), and the
  `tools/switch-mode.ps1` helper.
