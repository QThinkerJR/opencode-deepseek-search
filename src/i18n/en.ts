// English copy: the source language and the fallback for every key.
//
// Every other locale is typed against `Key` (the keys of this table), so a
// missing translation is a compile error rather than a silent English string.
// Templates interpolate `{name}` through `format()` in ./index.ts; a brace group
// that is not a known parameter (e.g. `{env:DEEPSEEK_API_KEY}`) is left alone.

export const en = {
  // ---------- sidebar states: full wording, then the short form used when the
  // row cannot hold the full one ----------
  "state.loading": "Loading…",
  "state.loadingShort": "Loading…",
  "state.failed": "Read failed",
  "state.failedShort": "Failed",
  "state.enabled": "Enabled",
  "state.enabledShort": "On",
  "state.disabled": "Disabled",
  "state.disabledShort": "Off",
  "state.unpatched": "websearch not taken over",
  "state.unpatchedShort": "Not taken over",
  "state.missingKey": "API key missing",
  "state.missingKeyShort": "No API key",

  // ---------- the clickable action on the card ----------
  "action.disable": "Disable",
  "action.enable": "Enable",
  "action.release": "Release",
  "action.retry": "Retry",
  "action.reset": "Reset",
  "action.guide": "Guide",

  // ---------- desktop panel ----------
  "panel.tooltip.refresh": "Refresh usage",
  "panel.loading": "Reading usage…",
  "panel.label.on": "Disable",
  "panel.label.off": "Enable",
  "panel.label.warn": "Release",
  "panel.label.error": "Retry",
  "panel.label.idle": "Retry",
  "panel.help.on": "Release built-in websearch to native search",
  "panel.help.off": "Take over built-in websearch with DeepSeek",
  "panel.help.warn": "Release built-in websearch to native search",
  "panel.reset": "Clear stats",
  "panel.resetTitle": "Clear {scope} stats?",
  "panel.resetDesc": "Local stats on this machine only. This cannot be undone.",
  "panel.resetConfirm": "Clear",
  "panel.resetCancel": "Cancel",

  // ---------- host chrome: commands, menus, toasts, dialogs ----------
  "command.open": "DeepSeek: Open usage panel",
  "command.toggle": "DeepSeek: search takeover and stats reset",
  "toast.openSessionFirst": "Open a session first",
  "toast.statusMalformed": "Status payload has the wrong shape",
  "toast.modeMalformed": "Mode switch result has the wrong shape",
  "toast.resetMalformed": "Unexpected reset response.",
  "dialog.title": "DeepSeek search",
  "dialog.enable": "Enable",
  "dialog.enableDesc": "Take over the built-in websearch",
  "dialog.disable": "Disable",
  "dialog.disableDesc": "Return the built-in websearch to the host",
  "dialog.refresh": "Refresh",
  "dialog.refreshDesc": "Re-read status and usage",
  "dialog.guide": "API key setup guide",
  "dialog.guideDesc": "How to configure DEEPSEEK_API_KEY",
  "dialog.reset": "Clear stats",
  "dialog.resetDesc": "Clear local usage stats by period",
  "dialog.resetScope": "Clear {scope}",

  // ---------- deepseek_mode output ----------
  "mode.report": "Current search backend: {mode} (source: {source}){suffix}",
  "mode.source.override": "deepseek_mode switch, persisted",
  "mode.source.config": "config file options.mode",
  "mode.suffix.patched": " · built-in websearch is served by DeepSeek",
  "mode.suffix.notPatched": " · built-in websearch was not found, so nothing is taken over",
  "mode.suffix.native": " · built-in websearch stays native",
  "mode.notFound":
    "Built-in {tool} tool not found; it cannot be switched at runtime. " +
    'Set options.mode to "{mode}" in the config file instead.',
  "mode.configCleared": "Persisted switch cleared; back to the config file ({mode}).",
  "mode.persisted":
    "Persisted: still {mode} after restarting OpenCode. " +
    'To return to the config file, call deepseek_mode with mode: "config".',
  "mode.statusOnly": "status only reports the current mode; it does not switch.",
  "mode.invalid": "mode must be status / deepseek / native / config, got: {raw}",
  "mode.missingKeyNote":
    "DEEPSEEK_API_KEY is not configured yet, so DeepSeek search/fetch calls will fail until you add a key. " +
    "Get one at https://platform.deepseek.com/api_keys, set DEEPSEEK_API_KEY (or options.apiKey), and restart OpenCode.",

  // ---------- missing API key onboarding guide ----------
  "guide.title": "DeepSeek API Key Setup",
  "guide.summary": "Add your API key to enable web search, image search, and clean Markdown fetch.",
  "guide.step1": "1. Create an API key at ",
  "guide.step2": "2. Set the {env} environment variable (or write {option} in opencode.jsonc):",
  "guide.step3": "3. Restart OpenCode, then click Re-check.",
  "guide.openKeys": "Get API Key",
  "guide.copyEnv": "Copy command",
  "guide.recheck": "Re-check",
  "guide.copied": "Copied environment variable command to clipboard.",
  "guide.dialogBody":
    "1. Create an API key: {url}\n" +
    "2. Set the environment variable:\n" +
    "   {cmd}\n" +
    "   Or configure plugin options in opencode.jsonc:\n" +
    "   {configSnippet}\n" +
    "3. Restart OpenCode so the new process picks up the key.",

  // ---------- tool progress / bookkeeping ----------
  "progress.fetch": "DeepSeek Fetch: fetching {url}",
  "progress.imageSearch": "DeepSeek Image Search: {label}",
  "fetch.source": "Source: {url}",
  "usage.reset": "Local stats cleared.",
  "reset.done": "Cleared {scope} stats.",
  "reset.invalid": "Unknown reset period: {raw}.",

  // ---------- deepseek_usage report ----------
  "usage.report.title":
    "DeepSeek usage (local counts, estimated per successful request; current mode {mode}; ¥{price}/1000 requests)",
  "usage.report.line":
    "{label}: searches {search} · images {image} · fetches {fetch} · empty/failed {skipped} (empty {empty} / failed {failed}) · est. {cost}",
  "usage.report.note":
    "Note: empty and failed requests are not billed; DeepSeek's account-side bill is authoritative, and these counts exclude other machines or tools.",
  "usage.label.today": "Today",
  "usage.label.month": "Month",
  "usage.label.total": "Total",
  "usage.summary.line": "Search {search} · Image {image} · Fetch {fetch} · empty/failed {skipped} · {cost}",

  // ---------- account balance (the card row and the desktop tooltip) ----------
  "balance.label": "Balance",
  "balance.breakdown": "Granted {granted} · Topped up {topped}",

  // ---------- errors ----------
  "error.missingKey":
    "DeepSeek API key is not configured. Get one at https://platform.deepseek.com/api_keys, then set DEEPSEEK_API_KEY " +
    '(Windows PowerShell: [Environment]::SetEnvironmentVariable("DEEPSEEK_API_KEY","sk-...","User"); ' +
    'macOS/Linux: export DEEPSEEK_API_KEY="sk-..."), ' +
    'or write "apiKey": "{env:DEEPSEEK_API_KEY}" in plugin options, and restart OpenCode.',
  "error.http.400":
    "Invalid DeepSeek request parameters (400){upstream}. Queries must be 1–10000 characters; " +
    "Fetch URLs must be valid absolute http(s) URLs.",
  "error.http.400.image":
    "Invalid DeepSeek image search request (400){upstream}. Check the query, image URL/format (JPEG, PNG, GIF, WebP; 10–8192 px; ≤32 MiB), region coordinates, or content safety policy.",
  "error.http.401":
    "Invalid DeepSeek API key (401){upstream}. Check the DEEPSEEK_API_KEY environment variable or options.apiKey.",
  "error.http.402": "Insufficient DeepSeek account balance (402); failed requests are not billed. Top up and try again.",
  "error.http.403": "DeepSeek Fetch was blocked by the target site's security policy (403){upstream}.{hint}",
  "error.http.404": "DeepSeek could not extract the page body (404){upstream}. Check that the link is reachable.{hint}",
  "error.http.408": "DeepSeek request timed out (408); one backoff retry also failed. Try again later.",
  "error.http.413": "DeepSeek request body too large (413). Shorten the input.",
  "error.http.413.image":
    "DeepSeek image search request body too large (413). Keep images ≤32 MiB and the request body ≤48 MiB.",
  "error.http.429":
    "DeepSeek rate limit hit (429; account limits: Search 100 QPS / Fetch 25 QPS); " +
    "one backoff retry also failed. Try again later.",
  "error.http.503.image":
    "DeepSeek image preprocessing service is busy (503); one backoff retry also failed. Try again shortly.",
  "error.http.5xx":
    "DeepSeek server error ({status}); one backoff retry also failed. " +
    'You can set options.mode to "native" to use native search for now.',
  "error.http.other": "DeepSeek request failed (HTTP {status}){upstream}",
  "error.http.fetchHint": " You can use the built-in webfetch tool for this page.",
  "error.parse": "DeepSeek returned an unparseable response (HTTP {status}). Try again later.",
  "error.aborted": "DeepSeek request cancelled.",
  "error.timeout": "DeepSeek request timed out ({seconds}s). Try again.",
  "error.network": "Cannot reach {base} (network error: {message}). Check your network or proxy settings.",
  "error.validate.queryEmpty": "Empty query: DeepSeek Search needs a non-empty query (1–10000 characters).",
  "error.validate.queryLong": "Query too long ({length} characters, limit {max}); shorten it and retry.",
  "error.validate.imageSearchInput":
    "Provide either a query (text-to-image) or one image source: imageUrl, imagePath, imageBase64, or sessionImageIndex.",
  "error.validate.imageSourceConflict":
    "Only one image source may be provided: choose one of imageUrl, imagePath, imageBase64, or sessionImageIndex.",
  "error.validate.imageRegionWithoutImage":
    "region is only valid for image-to-image search; provide an image source alongside it.",
  "error.validate.imageRegionInvalid":
    "Invalid region: x_min, y_min, x_max, y_max must be finite numbers in [0, 1] with x_max > x_min and y_max > y_min.",
  "error.validate.imageCount": "count must be an integer between 1 and 50.",
  "error.validate.previewCount": "previewCount must be an integer between 0 and 5.",
  "error.validate.imageUrlScheme": 'Invalid image URL: "{url}". DeepSeek Image Search only supports absolute http/https URLs.',
  "error.validate.imageBase64Invalid": "Invalid base64 image data. Provide standard base64 or a base64 data URL.",
  "error.validate.imageEmpty": "Image data is empty.",
  "error.validate.imageFormat": "Unsupported image format. DeepSeek Image Search supports JPEG, PNG, GIF, and WebP only.",
  "error.validate.imageCorrupt": "Cannot read image header dimensions. Verify that the image file is intact.",
  "error.validate.imageTooLarge": "Image exceeds the {maxMiB} MiB limit. Resize or compress it and retry.",
  "error.validate.imageDimensions":
    "Image dimensions ({width}×{height} px) are outside the supported range ({min}–{max} px per side).",
  "error.validate.imageReadFailed": 'Failed to read local image "{path}": {message}.',
  "error.validate.sessionImageIndex": "sessionImageIndex must be a non-negative integer (0 = latest image).",
  "error.validate.sessionImageMissing":
    "Session image attachment #{index} was not found ({available} available). Paste/attach an image in the conversation first, or pass imagePath/imageUrl.",
  "error.validate.requestTooLarge": "Image search request body exceeds the 48 MiB limit.",
  "error.validate.urlScheme": 'Invalid URL: "{url}". DeepSeek Fetch only supports absolute http/https URLs.',
  "error.validate.urlLong": "URL too long ({length} > {max} characters).",
  "error.validate.urlHost": 'URL has no host: "{url}".',
  "error.validate.urlUserinfo": "URL must not contain a username/password (userinfo).",
  "error.validate.urlParse": 'Cannot parse URL: "{url}".',
  "error.fetch.truncated":
    "[DeepSeek Fetch truncated] The page is {raw} characters; the limit is {max}, so only the first {max} characters are kept.",
} as const

export type Key = keyof typeof en
/** One locale's complete table: every key, no extras. */
export type Messages = Record<Key, string>

/**
 * Usage-row ladder, richest first. Each entry is a complete row, so nothing is
 * ever left dangling and no number is ever cut from its unit. `{label}` is the
 * localized period label; `Search`/`Fetch` stay English in every language.
 *
 * Order is by what the row is worth, then by width, so it runs strictly
 * descending (36/33/25/17/11 columns for a typical fixture). The amount
 * outranks the words and the counters: the old ladder kept a wider words-only
 * row and hid the cost until 36 columns, which is the number this card exists
 * for, so those two rungs are gone. The amount-only row (which carries no count
 * at all) is composed in `status-view.ts` and tried just before the last rung —
 * an amount is worth more than a lone counter, but the ladder itself only holds
 * rows that carry counts.
 */
export const enUsageForms: readonly string[] = [
  "{label}  Search {search}  Fetch {fetch}  {cost}",
  "{label} Search {search} Fetch {fetch} {cost}",
  "{label}  {search}S  {fetch}F  {cost}",
  "{label}  {search}S  {fetch}F",
  "{label} {search}S",
]

/**
 * Balance-row ladder, verbose first: the terminal takes the compact form when
 * the verbose one does not fit, a surface with an unbounded budget (the desktop)
 * always reads the first. `{amount}` already carries the currency symbol — the
 * view model composes it, because only it knows the currency code.
 */
export const enBalanceForms: readonly string[] = ["Balance {amount}", "Bal. {amount}"]

/** Missing-key hint ladder, richest first. The env var name is always present. */
export const enHintForms: readonly string[] = [
  "Set DEEPSEEK_API_KEY and restart",
  "Set DEEPSEEK_API_KEY",
  "Set API KEY",
  "Set KEY",
]

/** Three-row empty-state onboarding ladder for the terminal sidebar. */
export const enEmptyKeyGuideLines: readonly (readonly string[])[] = [
  ["1. Set DEEPSEEK_API_KEY", "Set DEEPSEEK_API_KEY", "Set API KEY", "Set KEY"],
  ["2. platform.deepseek.com/api_keys", "2. platform.deepseek.com", "platform.deepseek.com", "deepseek.com", "Get Key"],
  ["3. Restart OpenCode", "Restart OpenCode", "Restart"],
]
