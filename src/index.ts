// DeepSeek Search / Fetch plugin for OpenCode V2.
//
// Search: registers a `deepseek` websearch provider AND, in deepseek mode,
// patches the built-in `websearch` tool so the model keeps calling one tool
// with zero prompt changes. (`editor.default.set()` alone does not re-route
// the built-in tool on 2.2.5 — verified — so the tool is patched through
// `editor.update`; the provider registration stays as the fallback and as the
// target for `providerID: "deepseek"` / config `websearch.provider`.)
//
// Fetch: `deepseek_fetch` returns clean Markdown, truncated with a notice.
// Usage: `deepseek_usage` reports local counts and an estimated cost.
//
// Options: mode, apiKey, count, fetchMaxChars, pricePerThousand.

import { readFile, stat } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { Plugin } from "@opencode/plugin"
import type { Result as ToolResult, ToolContext } from "@opencode/plugin/promise/tool"
import type { RpcRegistration } from "@opencode/plugin/promise/rpc"
import {
  DEFAULT_IMAGE_PREVIEW_COUNT,
  MAX_PREVIEW_COUNT,
  deepseekBalance,
  deepseekFetch,
  deepseekImageSearch,
  deepseekSearch,
  fetchInlineThumbnails,
  formatImageSearchResults,
  formatSearchResults,
  missingKeyMessage,
  modelSupportsImageInput,
  resolvePreviewCount,
  sliceUnicode,
  validateImageRegion,
  validateQuery,
  validateUrl,
  type ImageRegion,
  type ImageSearchQueryImage,
  type ModelImageSupport,
  type SearchExtras,
  type SearchResult,
} from "./deepseek.ts"
import { MAX_IMAGE_BYTES, MAX_IMAGE_DIM, MIN_IMAGE_DIM, inspectImageBytes, normalizeBase64 } from "./image.ts"
import { resolveLanguage, t } from "./i18n/index.ts"
import { DeepSeekRpc, type BalanceRead, type ResetPeriod, type ResetResult, type ModeSwitchResult, type SearchStatus } from "./rpc.ts"
import { SessionImageStore } from "./session-images.ts"
import {
  USAGE_KEY,
  applyTally,
  dayKey,
  emptyDay,
  emptyLedger,
  formatUsage,
  formatYuan,
  parseLedger,
  resetLedger,
  sumDays,
  usageSummaryLines,
  type Tally,
  type UsageLedger,
} from "./usage.ts"

const PROVIDER_ID = "deepseek"
const SEARCH_TOOL = "websearch"
const IMAGE_SEARCH_TOOL = "deepseek_image_search"
const FETCH_TOOL = "deepseek_fetch"
const USAGE_TOOL = "deepseek_usage"
const MODE_TOOL = "deepseek_mode"
// Host storage is global to the installation and survives restarts, so the
// `deepseek_mode` switch outlives the process without touching the config file.
const MODE_KEY = "mode/v1"
// Cap cached user prompts per session to keep memory bounded while still giving
// the Search API generous intent context.
const ORI_CAPTURE_MAX_CHARS = 2_000

type Mode = "deepseek" | "native"
type ModeAction = "status" | Mode | "config"

const SEARCH_TOOL_DESCRIPTION =
  "Search the web using DeepSeek Search. Use this for current information beyond knowledge cutoff." +
  `\n\nThe current year is ${new Date().getFullYear()}. Use this year when searching for recent information or current events.` +
  "\n\nThe query supports search operators (they count toward the 10,000-character limit): " +
  "site:github.com limits results to a site (combine with OR, e.g. site:github.com OR site:npmjs.com); " +
  '-site:example.com excludes a site; bare word or -"quoted phrase" excludes matches; ' +
  '"exact phrase" matches exactly; lang:zh,en limits languages; ' +
  "after:2025-01-01 and before:2026 limit by publish date. Combine several operators in one query."

function imageSearchToolDescription(defaultPreviewCount: number): string {
  const defaultBehavior =
    defaultPreviewCount > 0
      ? `By default, up to ${defaultPreviewCount} inline thumbnail preview(s) are attached automatically for vision-capable models so images appear directly in the conversation timeline (text-only models skip previews automatically). `
      : "Inline thumbnail previews are disabled by default (options.imagePreviewCount = 0); pass `previewCount` (1–5) to attach previews for vision-capable models. "
  return (
    "Search for images using DeepSeek Image Search. Supports both text-to-image (pass `query`) and " +
    "image-to-image (pass exactly one of `imageUrl`, `imagePath`, `imageBase64`, or `sessionImageIndex`, " +
    "with optional `query` and `region` crop coordinates in [0, 1]). " +
    "Use `sessionImageIndex: 0` to search the most recent image pasted/attached in the current session. " +
    defaultBehavior +
    "Only pass `previewCount` (0–5) when overriding the default count or disabling previews. " +
    "When previews are attached, summarize the displayed images and source links directly without asking whether to download them. " +
    "Returned temporary image/thumbnail links expire in 7 days."
  )
}

// Pure parser: the caller decides how to surface an invalid value (tool error
// vs. RPC result), so the message can be localized at that call site.
function readModeAction(input: unknown): { action: ModeAction } | { invalid: string } {
  const raw = (input as { mode?: unknown } | undefined)?.mode
  if (raw === undefined || raw === null || raw === "") return { action: "status" }
  if (raw === "status" || raw === "deepseek" || raw === "native" || raw === "config") return { action: raw }
  return { invalid: String(raw) }
}


// ---------- defensive option readers (ctx.options values are untyped) ----------

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : undefined
}

function int(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === "number" ? v : Number.parseInt(String(v ?? ""), 10)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(n)))
}

function readEnvValue(name: string): string | undefined {
  // The plugin sandbox is not guaranteed to expose process; guard the access.
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  return str(proc?.env?.[name])
}

function readQuery(input: unknown): string {
  return typeof (input as { query?: unknown } | undefined)?.query === "string"
    ? (input as { query: string }).query.trim()
    : ""
}

function isOutsideWorkspace(workspaceDir: string, resolvedPath: string): boolean {
  const rel = path.relative(workspaceDir, resolvedPath)
  return rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)
}

function imageInspectErrorMessage(
  reason: "empty" | "unsupported_format" | "corrupt" | "too_large" | "dimensions_out_of_range",
  language: ReturnType<typeof resolveLanguage>["language"],
  width?: number,
  height?: number,
): string {
  switch (reason) {
    case "empty":
      return t(language, "error.validate.imageEmpty")
    case "unsupported_format":
      return t(language, "error.validate.imageFormat")
    case "corrupt":
      return t(language, "error.validate.imageCorrupt")
    case "too_large":
      return t(language, "error.validate.imageTooLarge", { maxMiB: Math.round(MAX_IMAGE_BYTES / (1024 * 1024)) })
    case "dimensions_out_of_range":
      return t(language, "error.validate.imageDimensions", {
        width: width ?? 0,
        height: height ?? 0,
        min: MIN_IMAGE_DIM,
        max: MAX_IMAGE_DIM,
      })
  }
}

// Search results are rendered by `formatSearchResults`; nothing else of the
// built-in tool's behaviour is duplicated here.

export default Plugin.define({
  id: "deepseek-search",
  async setup(ctx) {
    const opt = (ctx.options ?? {}) as Record<string, unknown>
    // Resolved once per setup: every tool output and the RPC status payload use
    // this single language, so surfaces can never disagree.
    const pick = resolveLanguage(opt.language, {
      LC_ALL: readEnvValue("LC_ALL"),
      LANG: readEnvValue("LANG"),
    })
    const language = pick.language
    if (pick.problem !== undefined)
      console.error(
        `[deepseek-search] invalid language option ${JSON.stringify(pick.problem)}; ` +
          `valid values: en / ja / zh-CN. Using ${language}.`,
      )
    const configMode: Mode = str(opt.mode) === "native" ? "native" : "deepseek"
    // Precedence: a persisted `deepseek_mode` switch wins over the config file
    // until it is cleared with `mode: "config"`.
    let overrideMode: Mode | undefined
    try {
      const stored = str(await ctx.storage.get(MODE_KEY))
      if (stored === "deepseek" || stored === "native") overrideMode = stored
    } catch {
      /* storage unavailable: fall back to the config file */
    }
    let mode: Mode = overrideMode ?? configMode
    // Order: options.apiKey (already {env:...}-substituted by the host) > DEEPSEEK_API_KEY.
    // The env fallback is what makes a bare `plugins: ["<package>"]` entry usable.
    const apiKey = str(opt.apiKey) ?? readEnvValue("DEEPSEEK_API_KEY") ?? ""
    const count = int(opt.count, 5, 1, 50)
    const imagePreviewCount = int(opt.imagePreviewCount, DEFAULT_IMAGE_PREVIEW_COUNT, 0, MAX_PREVIEW_COUNT)
    const fetchMaxChars = int(opt.fetchMaxChars, 30_000, 500, 200_000)
    const pricePerThousand = int(opt.pricePerThousand, 5, 0, 10_000)
    const localization = str(opt.localization)

    // ctx.storage offers no compare-and-swap, so every read-modify-write goes
    // through this single in-process chain. Stats must never break a search, so
    // the chain swallows failures.
    let chain: Promise<unknown> = Promise.resolve()
    const withLedger = <T>(fn: (ledger: UsageLedger) => Promise<T> | T): Promise<T> => {
      const run = chain.then(async () => fn(parseLedger(await ctx.storage.get(USAGE_KEY))))
      chain = run.catch(() => {})
      return run
    }
    // Filled in after the tool transforms are registered; `tally` can run before
    // that, so this stays optional. `changed` tells the sidebars to re-read `status`.
    let rpcRegistration: RpcRegistration<typeof DeepSeekRpc> | undefined
    // Nested `changed` events are cheap, but they are also not worth failing a
    // search or a mode switch over, so every caller ignores the outcome.
    const notifyChanged = (): void => {
      void rpcRegistration?.events.emit("changed", {}).catch(() => {})
    }
    const tally = (kind: Tally): void => {
      void withLedger(async (ledger) => {
        applyTally(ledger, kind, pricePerThousand)
        await ctx.storage.set(USAGE_KEY, ledger)
        notifyChanged()
        const today = ledger.days[dayKey()] ?? emptyDay()
        console.error(
          `[deepseek-search] usage: today search=${today.search} image=${today.imageSearch} fetch=${today.fetch} ${formatYuan(today.costMicro)}`,
        )
      }).catch(() => {})
    }

    // Best-effort capture of each session's most recent user prompt and attached
    // images. Prompts feed `ori_question`; images enable `sessionImageIndex` in
    // `deepseek_image_search`. Both maps are bounded in memory.
    const ORI_SESSION_CAP = 64
    const oriBySession = new Map<string, string>()
    const modelBySession = new Map<string, { providerID: string; id: string }>()
    const sessionImages = new SessionImageStore()
    let promptHook: { dispose: () => Promise<void> } | undefined
    let contextHook: { dispose: () => Promise<void> } | undefined
    try {
      promptHook = await ctx.session.hook("prompt", (p) => {
        const text = p.prompt?.text?.trim()
        if (text) {
          if (oriBySession.size >= ORI_SESSION_CAP && !oriBySession.has(p.sessionID)) {
            const oldest = oriBySession.keys().next().value
            if (oldest !== undefined) oriBySession.delete(oldest)
          }
          oriBySession.set(p.sessionID, sliceUnicode(text, ORI_CAPTURE_MAX_CHARS))
        }
        sessionImages.recordFromPromptFiles(p.sessionID, p.prompt?.files)
      })
    } catch (e) {
      console.error(
        `[deepseek-search] prompt hook unavailable; ori_question and prompt-hook image capture will be omitted ` +
          `(${e instanceof Error ? e.message : String(e)})`,
      )
    }
    try {
      contextHook = await ctx.session.hook("context", (c) => {
        if (c.model?.providerID && c.model?.id) {
          if (modelBySession.size >= ORI_SESSION_CAP && !modelBySession.has(c.sessionID)) {
            const oldest = modelBySession.keys().next().value
            if (oldest !== undefined) modelBySession.delete(oldest)
          }
          modelBySession.set(c.sessionID, { providerID: c.model.providerID, id: c.model.id })
        }
        sessionImages.recordFromContextMessages(c.sessionID, c.messages)
      })
    } catch (e) {
      console.error(
        `[deepseek-search] context hook unavailable; materialized media attachments will not be captured ` +
          `(${e instanceof Error ? e.message : String(e)})`,
      )
    }

    const MODEL_LIST_TTL_MS = 60_000
    let modelListCache: { data: ReadonlyArray<{ providerID: string; id: string; modelID: string; capabilities?: { input?: readonly string[] } }>; at: number } | undefined
    let modelListInFlight: Promise<ReadonlyArray<{ providerID: string; id: string; modelID: string; capabilities?: { input?: readonly string[] } }>> | undefined

    const loadModels = async () => {
      const now = Date.now()
      if (modelListCache && now - modelListCache.at < MODEL_LIST_TTL_MS) return modelListCache.data
      if (modelListInFlight) return modelListInFlight
      const pending = ctx.model
        .list()
        .then((res) => {
          const data = Array.isArray(res?.data) ? res.data : []
          modelListCache = { data, at: Date.now() }
          return data
        })
        .catch(() => modelListCache?.data ?? [])
        .finally(() => {
          modelListInFlight = undefined
        })
      modelListInFlight = pending
      return pending
    }

    const detectSessionImageSupport = async (sessionID: string): Promise<ModelImageSupport> => {
      let ref = modelBySession.get(sessionID)
      if (!ref) {
        try {
          const info = await ctx.session.get({ sessionID: sessionID as never })
          if (info?.model?.providerID && info?.model?.id) {
            ref = { providerID: info.model.providerID, id: info.model.id }
            modelBySession.set(sessionID, ref)
          }
        } catch {
          /* fall back to unknown */
        }
      }
      if (!ref) return "unknown"
      const models = await loadModels()
      const matched = models.find(
        (m) => m.providerID === ref.providerID && (m.id === ref.id || m.modelID === ref.id),
      )
      return matched ? modelSupportsImageInput(matched.capabilities?.input) : "unknown"
    }

    const resolveLocalImageBase64 = async (rawPath: string, context: ToolContext): Promise<string> => {
      let target = rawPath.trim()
      if (/^file:\/\//i.test(target)) {
        try {
          target = fileURLToPath(target)
        } catch (e) {
          throw new Error(
            t(language, "error.validate.imageReadFailed", {
              path: rawPath,
              message: e instanceof Error ? e.message : String(e),
            }),
          )
        }
      }
      const resolved = path.resolve(ctx.location.directory, target)
      if (isOutsideWorkspace(ctx.location.directory, resolved)) {
        await ctx.permission.assert({
          sessionID: context.sessionID,
          agent: context.agent,
          action: IMAGE_SEARCH_TOOL,
          resources: [resolved],
          save: ["*"],
          metadata: { imagePath: resolved },
          source: { type: "tool", messageID: context.messageID, id: context.id },
        })
      }
      let fileSize: number
      try {
        const info = await stat(resolved)
        if (!info.isFile()) {
          throw new Error("path is not a regular file")
        }
        fileSize = info.size
      } catch (e) {
        throw new Error(
          t(language, "error.validate.imageReadFailed", {
            path: rawPath,
            message: e instanceof Error ? e.message : String(e),
          }),
        )
      }
      if (fileSize === 0) throw new Error(t(language, "error.validate.imageEmpty"))
      if (fileSize > MAX_IMAGE_BYTES) {
        throw new Error(
          t(language, "error.validate.imageTooLarge", { maxMiB: Math.round(MAX_IMAGE_BYTES / (1024 * 1024)) }),
        )
      }
      let bytes: Buffer
      try {
        bytes = await readFile(resolved)
      } catch (e) {
        throw new Error(
          t(language, "error.validate.imageReadFailed", {
            path: rawPath,
            message: e instanceof Error ? e.message : String(e),
          }),
        )
      }
      const inspected = inspectImageBytes(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength))
      if (!inspected.ok) {
        throw new Error(imageInspectErrorMessage(inspected.reason, language, inspected.width, inspected.height))
      }
      return bytes.toString("base64")
    }

    const resolveBase64Image = (rawBase64: string): string => {
      const normalized = normalizeBase64(rawBase64)
      if (!normalized.ok) {
        if (normalized.reason === "empty") throw new Error(t(language, "error.validate.imageEmpty"))
        if (normalized.reason === "too_large") {
          throw new Error(
            t(language, "error.validate.imageTooLarge", { maxMiB: Math.round(MAX_IMAGE_BYTES / (1024 * 1024)) }),
          )
        }
        throw new Error(t(language, "error.validate.imageBase64Invalid"))
      }
      const inspected = inspectImageBytes(normalized.bytes)
      if (!inspected.ok) {
        throw new Error(imageInspectErrorMessage(inspected.reason, language, inspected.width, inspected.height))
      }
      return normalized.base64
    }

    const runSearch = async (
      query: string,
      signal: AbortSignal,
      extras?: SearchExtras,
    ): Promise<SearchResult[]> => {
      const problem = validateQuery(query, language)
      if (problem) throw new Error(problem)
      try {
        const results = await deepseekSearch(query, apiKey, count, language, signal, extras)
        tally(results.length > 0 ? "search" : "empty")
        return results
      } catch (e) {
        tally("failed")
        throw e
      }
    }

    // ---------- websearch provider (fallback + explicit selection) ----------
    await ctx.websearch.transform((editor) => {
      editor.add({
        id: PROVIDER_ID,
        name: "DeepSeek Search",
        execute: async (input, context) => {
          // This provider-fallback context carries no sessionID, so `ori_question`
          // is omitted here by design (see plan D2).
          return runSearch(input?.query ?? "", context.signal, { localization })
        },
      })
      if (mode === "deepseek") editor.default.set(PROVIDER_ID)
    })

    // ---------- built-in websearch: patch / restore ----------
    // `pristine` is refreshed on every state rebuild, before any patch, so a
    // restore always uses the host's current implementation (never a stale
    // closure captured from a previous rebuild).
    let pristine:
      | { execute: (input: unknown, context: ToolContext) => Promise<ToolResult>; description: string }
      | undefined
    let searchToolPatched = false

    const deepseekSearchExecute = async (input: unknown, context: ToolContext): Promise<ToolResult> => {
      const query = readQuery(input)
      const problem = validateQuery(query, language)
      if (problem) throw new Error(problem)
      await ctx.permission.assert({
        sessionID: context.sessionID,
        agent: context.agent,
        action: SEARCH_TOOL,
        resources: [query],
        save: ["*"],
        metadata: { query },
        source: { type: "tool", messageID: context.messageID, id: context.id },
      })
      // Mirror the built-in tool's progress update so long searches are not silent.
      await context.progress({ provider: PROVIDER_ID })
      const oriQuestion = oriBySession.get(context.sessionID)
      const results = await runSearch(query, context.signal, { oriQuestion, localization })
      return {
        // Project back to the built-in tool's declared output shape (2.4.5: a
        // top-level array with a flat `published`): internal quality fields
        // (authority/rerankScore) stay out of the tool output, and absent
        // optionals are omitted exactly like the host's own projection.
        output: results.map((r) => ({
          url: r.url,
          ...(r.title === undefined ? {} : { title: r.title }),
          ...(r.content === undefined ? {} : { content: r.content }),
          ...(r.time.published === undefined ? {} : { published: r.time.published }),
        })),
        // Rendered from the full objects: the [authoritative] marker needs authority.
        content: formatSearchResults(results),
        metadata: { provider: PROVIDER_ID },
      }
    }

    // Registers one more transform that repaints the built-in tool. Transforms
    // replay in registration order on every rebuild, so the newest switch wins.
    const applySearchMode = async (next: Mode): Promise<boolean> => {
      if (!pristine) return false
      await ctx.tool.transform((editor) => {
        editor.update(SEARCH_TOOL, (tool) => {
          if (next === "deepseek") {
            tool.description = SEARCH_TOOL_DESCRIPTION
            tool.execute = deepseekSearchExecute
          } else {
            tool.description = pristine!.description
            tool.execute = pristine!.execute
          }
        })
      })
      mode = next
      searchToolPatched = next === "deepseek"
      return true
    }

    const describeMode = (): string => {
      const source = overrideMode ? t(language, "mode.source.override") : t(language, "mode.source.config")
      const suffix =
        mode === "deepseek"
          ? searchToolPatched
            ? t(language, "mode.suffix.patched")
            : t(language, "mode.suffix.notPatched")
          : t(language, "mode.suffix.native")
      const report = t(language, "mode.report", { mode, source, suffix })
      return apiKey ? report : `${report}\n\n${t(language, "mode.missingKeyNote")}`
    }

    // Shared by the `deepseek_mode` tool and the RPC `setMode` method. The
    // returned strings are the tool's documented output, word for word.
    const switchMode = async (action: Exclude<ModeAction, "status">): Promise<string> => {
      if (!pristine) {
        return t(language, "mode.notFound", {
          tool: SEARCH_TOOL,
          mode: action === "config" ? configMode : action,
        })
      }
      if (action === "config") {
        await ctx.storage.remove(MODE_KEY)
        overrideMode = undefined
        await applySearchMode(configMode)
        notifyChanged()
        return `${describeMode()}\n\n${t(language, "mode.configCleared", { mode: configMode })}`
      }
      await ctx.storage.set(MODE_KEY, action)
      overrideMode = action
      await applySearchMode(action)
      notifyChanged()
      return `${describeMode()}\n\n${t(language, "mode.persisted", { mode: action })}`
    }

    // ---------- tools ----------
    await ctx.tool.transform((editor) => {
      const builtin = editor.get(SEARCH_TOOL)
      if (builtin) pristine = { execute: builtin.execute, description: builtin.description }

      // Patch the built-in tool (it is registered before plugins). In native
      // mode it is left untouched so the configured/built-in provider serves it.
      // The patch keeps the built-in permission check and the declared output
      // shape, so the tool behaves identically apart from the backend.
      if (mode === "deepseek" && builtin) {
        editor.update(SEARCH_TOOL, (tool) => {
          tool.description = SEARCH_TOOL_DESCRIPTION
          tool.execute = deepseekSearchExecute
        })
        searchToolPatched = true
      }

      // The built-in webfetch is deliberately NOT overridden: a losing override
      // would break fetching entirely, while `deepseek_fetch` next to it is safe.
      editor.add({
        name: IMAGE_SEARCH_TOOL,
        description: imageSearchToolDescription(imagePreviewCount),
        input: {
          type: "object",
          properties: {
            query: {
              type: "string",
              description: "Text query (1–10000 Unicode chars). Required for text-to-image; optional refinement for image-to-image.",
            },
            imageUrl: {
              type: "string",
              description: "Absolute http(s) URL of the query image for image-to-image search (mutually exclusive with other image sources).",
            },
            imagePath: {
              type: "string",
              description: "Local image path (relative to workspace or absolute) or file:// URI for image-to-image search.",
            },
            imageBase64: {
              type: "string",
              description: "Raw standard base64 or base64 data URL of the query image (JPEG/PNG/GIF/WebP, 10–8192 px, <=32 MiB).",
            },
            sessionImageIndex: {
              type: "integer",
              minimum: 0,
              description: "Index of a recent image attached in this session (0 = latest image).",
            },
            region: {
              type: "object",
              description: "Optional crop box in normalized [0, 1] coordinates (image-to-image only).",
              properties: {
                x_min: { type: "number", minimum: 0, maximum: 1 },
                y_min: { type: "number", minimum: 0, maximum: 1 },
                x_max: { type: "number", minimum: 0, maximum: 1 },
                y_max: { type: "number", minimum: 0, maximum: 1 },
              },
              additionalProperties: false,
            },
            count: {
              type: "integer",
              minimum: 1,
              maximum: 50,
              description: "Number of results to return (1–50; defaults to plugin options.count).",
            },
            previewCount: {
              type: "integer",
              minimum: 0,
              maximum: MAX_PREVIEW_COUNT,
              description:
                `Inline thumbnail previews to attach (0–${MAX_PREVIEW_COUNT}). ` +
                `Omit to use plugin default (${imagePreviewCount}) automatically for vision-capable models (0 for text-only models).`,
            },
          },
          additionalProperties: false,
        },
        execute: async (input, context) => {
          const raw = (input ?? {}) as Record<string, unknown>
          const rawCount = raw.count
          let reqCount = count
          if (rawCount !== undefined) {
            if (typeof rawCount !== "number" || !Number.isInteger(rawCount) || rawCount < 1 || rawCount > 50) {
              throw new Error(t(language, "error.validate.imageCount"))
            }
            reqCount = rawCount
          }

          const rawPreview = raw.previewCount
          let explicitPreview: number | undefined
          if (rawPreview !== undefined) {
            if (
              typeof rawPreview !== "number" ||
              !Number.isInteger(rawPreview) ||
              rawPreview < 0 ||
              rawPreview > MAX_PREVIEW_COUNT
            ) {
              throw new Error(t(language, "error.validate.previewCount"))
            }
            explicitPreview = rawPreview
          }

          const hasUrl = raw.imageUrl !== undefined && raw.imageUrl !== null && String(raw.imageUrl).trim() !== ""
          const hasPath = raw.imagePath !== undefined && raw.imagePath !== null && String(raw.imagePath).trim() !== ""
          const hasBase64 =
            raw.imageBase64 !== undefined && raw.imageBase64 !== null && String(raw.imageBase64).trim() !== ""
          const hasSessionImage = raw.sessionImageIndex !== undefined && raw.sessionImageIndex !== null
          const sourceCount = [hasUrl, hasPath, hasBase64, hasSessionImage].filter(Boolean).length
          if (sourceCount > 1) throw new Error(t(language, "error.validate.imageSourceConflict"))

          const rawQuery = typeof raw.query === "string" ? raw.query.trim() : undefined
          const hasQuery = rawQuery !== undefined && rawQuery.length > 0
          const hasRegion = raw.region !== undefined && raw.region !== null

          if (sourceCount === 0) {
            if (hasRegion) throw new Error(t(language, "error.validate.imageRegionWithoutImage"))
            if (!hasQuery) throw new Error(t(language, "error.validate.imageSearchInput"))
            const problem = validateQuery(rawQuery, language)
            if (problem) throw new Error(problem)
          } else if (raw.query !== undefined) {
            if (typeof raw.query !== "string") throw new Error(t(language, "error.validate.queryEmpty"))
            if (rawQuery && rawQuery.length > 0) {
              const problem = validateQuery(rawQuery, language)
              if (problem) throw new Error(problem)
            } else if (raw.query.length > 0) {
              throw new Error(t(language, "error.validate.queryEmpty"))
            }
          }

          let region: ImageRegion | undefined
          if (hasRegion) {
            const check = validateImageRegion(raw.region, language)
            if (!check.ok) throw new Error(check.error)
            region = check.region
          }

          let image: ImageSearchQueryImage | undefined
          let progressLabel = rawQuery ?? ""
          if (hasUrl) {
            const url = String(raw.imageUrl).trim()
            const problem = validateUrl(url, language, "image")
            if (problem) throw new Error(problem)
            image = { url, ...(region ? { region } : {}) }
            progressLabel = rawQuery ? `${rawQuery} (image URL)` : url
          } else if (hasPath) {
            const imagePath = String(raw.imagePath).trim()
            const base64 = await resolveLocalImageBase64(imagePath, context)
            image = { base64, ...(region ? { region } : {}) }
            progressLabel = rawQuery ? `${rawQuery} (${path.basename(imagePath)})` : path.basename(imagePath)
          } else if (hasBase64) {
            const base64 = resolveBase64Image(String(raw.imageBase64))
            image = { base64, ...(region ? { region } : {}) }
            progressLabel = rawQuery ? `${rawQuery} (base64 image)` : "base64 image"
          } else if (hasSessionImage) {
            const rawIndex = raw.sessionImageIndex
            if (typeof rawIndex !== "number" || !Number.isInteger(rawIndex) || rawIndex < 0) {
              throw new Error(t(language, "error.validate.sessionImageIndex"))
            }
            const entry = sessionImages.get(context.sessionID, rawIndex)
            if (!entry) {
              throw new Error(
                t(language, "error.validate.sessionImageMissing", {
                  index: rawIndex,
                  available: sessionImages.count(context.sessionID),
                }),
              )
            }
            if (entry.source.type === "url") {
              const problem = validateUrl(entry.source.url, language, "image")
              if (problem) throw new Error(problem)
              image = { url: entry.source.url, ...(region ? { region } : {}) }
            } else if (entry.source.type === "file") {
              const base64 = await resolveLocalImageBase64(entry.source.path, context)
              image = { base64, ...(region ? { region } : {}) }
            } else {
              const base64 = resolveBase64Image(entry.source.base64)
              image = { base64, ...(region ? { region } : {}) }
            }
            const labelName = entry.name ?? `session image #${rawIndex}`
            progressLabel = rawQuery ? `${rawQuery} (${labelName})` : labelName
          }

          const searchType = image ? "image_to_image" : "text_to_image"
          const oriQuestion = oriBySession.get(context.sessionID)
          try {
            await context.progress({ status: t(language, "progress.imageSearch", { label: progressLabel }) })
            const results = await deepseekImageSearch(
              {
                ...(hasQuery ? { query: rawQuery } : {}),
                ...(image ? { image } : {}),
                count: reqCount,
                extras: { oriQuestion, localization },
              },
              apiKey,
              language,
              context.signal,
            )
            tally(results.length > 0 ? "imageSearch" : "empty")
            const modelImageSupport: ModelImageSupport =
              explicitPreview === undefined && imagePreviewCount > 0 && results.length > 0
                ? await detectSessionImageSupport(context.sessionID)
                : "unknown"
            const previewPlan = resolvePreviewCount({
              explicit: explicitPreview,
              defaultCount: imagePreviewCount,
              modelImageSupport,
            })
            const thumbs =
              previewPlan.count > 0 && results.length > 0
                ? await fetchInlineThumbnails(results, previewPlan.count, context.signal)
                : []
            const markdown = formatImageSearchResults(results, {
              attachedIndices: thumbs.map((thumb) => thumb.index),
              skippedTextOnly: previewPlan.skippedTextOnly,
            })
            const metadata = {
              provider: PROVIDER_ID,
              type: searchType,
              count: results.length,
              previews: thumbs.length,
            }
            if (thumbs.length > 0) {
              return {
                content: [
                  { type: "text" as const, text: markdown },
                  ...thumbs.map((thumb) => ({
                    type: "file" as const,
                    uri: thumb.dataUrl,
                    mime: thumb.mime,
                    name: thumb.name,
                  })),
                ],
                metadata,
              }
            }
            return { content: markdown, metadata }
          } catch (e) {
            tally("failed")
            throw e instanceof Error ? e : new Error(String(e))
          }
        },
      })

      editor.add({
        name: FETCH_TOOL,
        description:
          "Fetch a web page and return clean Markdown using the DeepSeek Fetch API. " +
          "Use it when the builtin webfetch tool fails or returns noisy HTML. " +
          "Very long pages are truncated with an explicit notice.",
        input: {
          type: "object",
          properties: {
            url: {
              type: "string",
              description: "Absolute http(s) URL to fetch (no userinfo, at most 8192 characters)",
            },
          },
          required: ["url"],
          additionalProperties: false,
        },
        execute: async (input, context) => {
          const url = String((input as { url?: unknown } | undefined)?.url ?? "").trim()
          const problem = validateUrl(url, language)
          if (problem) throw new Error(problem)
          try {
            await context.progress({ status: t(language, "progress.fetch", { url }) })
            const result = await deepseekFetch(url, apiKey, fetchMaxChars, language, context.signal)
            tally(result.empty ? "empty" : "fetch")
            return {
              content: result.markdown,
              metadata: { url, backend: PROVIDER_ID, chars: result.chars, truncated: result.truncated },
            }
          } catch (e) {
            tally("failed")
            throw e instanceof Error ? e : new Error(String(e))
          }
        },
      })

      editor.add({
        name: USAGE_TOOL,
        description:
          "Report local DeepSeek Search/Fetch usage counts and estimated cost. " +
          "Use it when the user asks how many searches were made or how much they cost. " +
          "Pass reset=true to clear the local ledger after reporting, or resetPeriod " +
          '("today" | "month" | "total") to clear only that period (wins over reset).',
        input: {
          type: "object",
          properties: {
            reset: { type: "boolean", description: "Reset the local ledger after reporting" },
            resetPeriod: {
              type: "string",
              enum: ["today", "month", "total"],
              description: "Reset only this period after reporting (wins over reset)",
            },
          },
          additionalProperties: false,
        },
        execute: async (input) => {
          const reset = Boolean((input as { reset?: unknown } | undefined)?.reset)
          const rawPeriod = (input as { resetPeriod?: unknown } | undefined)?.resetPeriod
          const resetPeriod: ResetPeriod | undefined =
            rawPeriod === "today" || rawPeriod === "month" || rawPeriod === "total" ? rawPeriod : undefined
          const report = await withLedger(async (ledger) => {
            const text = formatUsage(ledger, pricePerThousand, mode, language)
            if (!resetPeriod && !reset) return text
            if (resetPeriod) {
              resetLedger(ledger, resetPeriod)
              await ctx.storage.set(USAGE_KEY, ledger)
            } else {
              await ctx.storage.set(USAGE_KEY, emptyLedger())
            }
            // `changed` documents "the ledger changed"; the legacy reset path
            // omitted this, leaving sidebars stale until their next poll.
            notifyChanged()
            return `${text}\n\n${t(language, "usage.reset")}`
          })
          return { content: report }
        },
      })

      editor.add({
        name: MODE_TOOL,
        description:
          "Show or change which backend serves the built-in websearch tool. " +
          'mode "deepseek" routes search to DeepSeek, "native" leaves the built-in backend alone, ' +
          '"config" clears the stored override so the config file decides again, ' +
          '"status" (default) only reports the current backend. ' +
          "A deepseek/native switch is stored locally and survives restarts.",
        input: {
          type: "object",
          properties: {
            mode: {
              type: "string",
              enum: ["status", "deepseek", "native", "config"],
              description: "status (default) | deepseek | native | config",
            },
          },
          additionalProperties: false,
        },
        execute: async (input) => {
          const parsed = readModeAction(input)
          if ("invalid" in parsed) throw new Error(t(language, "mode.invalid", { raw: parsed.invalid }))
          const action = parsed.action
          if (action === "status") return { content: describeMode() }
          return { content: await switchMode(action) }
        },
      })
    })

    // ---------- account balance cache ----------
    // The sidebars poll `status`, so the balance is cached for a minute: at most
    // one upstream probe per TTL, shared by every caller. Failures keep the last
    // good snapshot and back off instead of retrying on every poll.
    const BALANCE_TTL_MS = 60_000
    let balanceCache: { value: BalanceRead; at: number } | undefined
    let balanceInFlight: Promise<void> | undefined
    let lastBalanceAttemptAt = 0
    // Never rejects: the balance is decoration on `status`, not a feature that
    // may break it, so every failure is swallowed here.
    const refreshBalance = (force: boolean): Promise<void> => {
      if (!apiKey) return Promise.resolve()
      if (balanceInFlight) return balanceInFlight
      const startedAt = Date.now()
      if (!force) {
        if (balanceCache && startedAt - balanceCache.at < BALANCE_TTL_MS) return Promise.resolve()
        if (startedAt - lastBalanceAttemptAt < BALANCE_TTL_MS) return Promise.resolve()
      }
      lastBalanceAttemptAt = startedAt
      const run = (async (): Promise<void> => {
        try {
          const value = await deepseekBalance(apiKey, language)
          balanceCache = { value, at: Date.now() }
          notifyChanged()
        } catch {
          /* keep the previous snapshot */
        } finally {
          balanceInFlight = undefined
        }
      })()
      balanceInFlight = run
      return run
    }

    // ---------- RPC contract (TUI / desktop sidebars) ----------
    // Both sidebars read `status`, call `setMode` and may clear local stats via
    // `resetUsage`; nothing else crosses the process boundary, so the plugin's
    // state stays the single source of truth.
    rpcRegistration = await ctx.rpc.register(DeepSeekRpc, {
      // Reads through `withLedger` so it observes the same serialized chain.
      status: async (input: unknown): Promise<SearchStatus> => {
        // A manual refresh (the sidebar's refresh button) may ask for a fresh
        // probe; timer paths send `{}` so old servers still accept the input.
        const force = (input as { force?: unknown } | undefined)?.force === true
        // Kicked, not awaited: `status` must stay fast even when the probe hangs.
        void refreshBalance(force)
        return withLedger((ledger): SearchStatus => {
          const todayKey = dayKey()
          return {
            mode,
            source: overrideMode ? "override" : "config",
            patched: searchToolPatched,
            hasKey: Boolean(apiKey),
            pricePerThousand,
            language,
            ...usageSummaryLines(ledger, language, todayKey),
            // Same ledger read as the strings above, exposed as numbers so the
            // sidebars can lay them out for their own width.
            counts: {
              today: sumDays(ledger, (k) => k === todayKey),
              month: sumDays(ledger, (k) => k.startsWith(todayKey.slice(0, 7))),
              total: sumDays(ledger, () => true),
            },
            // Absent until the first successful probe; `fetchedAt` is stamped by
            // the cache, so clients can render staleness.
            balance: balanceCache ? { ...balanceCache.value, fetchedAt: balanceCache.at } : undefined,
          }
        })
      },
      // The input is plain JSON Schema, hence `unknown`: report, never throw.
      setMode: async (input: unknown): Promise<ModeSwitchResult> => {
        const parsed = readModeAction(input)
        if ("invalid" in parsed) {
          return { ok: false, mode, message: t(language, "mode.invalid", { raw: parsed.invalid }) }
        }
        const action = parsed.action
        if (action === "status") return { ok: false, mode, message: t(language, "mode.statusOnly") }
        const message = await switchMode(action)
        // `!pristine` means switchMode could not apply the change; its message says why.
        return { ok: Boolean(pristine), mode, message }
      },
      // The input is plain JSON Schema, hence `unknown`: report, never throw.
      resetUsage: async (input: unknown): Promise<ResetResult> => {
        const raw = (input as { period?: unknown } | undefined)?.period
        if (raw !== "today" && raw !== "month" && raw !== "total") {
          return { ok: false, period: String(raw), message: t(language, "reset.invalid", { raw: String(raw) }) }
        }
        const period: ResetPeriod = raw
        await withLedger(async (ledger) => {
          resetLedger(ledger, period)
          await ctx.storage.set(USAGE_KEY, ledger)
          notifyChanged()
          // One diagnostic line, mirroring the tally log: makes a vanished count traceable.
          console.error(`[deepseek-search] stats reset: period=${period}`)
        })
        return {
          ok: true,
          period,
          message: t(language, "reset.done", { scope: t(language, `usage.label.${period}`) }),
        }
      },
    })

    // Load marker for diagnostics; never logs the key itself.
    console.error(
      `[deepseek-search] loaded: mode=${mode} source=${overrideMode ? "override" : "config"} ` +
        `apiKey=${apiKey ? "present" : "MISSING"} count=${count} imagePreviewCount=${imagePreviewCount} ` +
        `searchTool=${searchToolPatched ? "deepseek" : "untouched"}` +
        ` localization=${localization ? "set" : "unset"}`,
    )
    if (!apiKey) console.error(`[deepseek-search] ${missingKeyMessage("en")}`)
    if (overrideMode && overrideMode !== configMode)
      console.error(
        `[deepseek-search] note: a persisted mode=${overrideMode} overrides the config file's ${configMode}; ` +
          `call deepseek_mode with "config" to clear it.`,
      )
    if (mode === "deepseek" && !searchToolPatched)
      console.error(
        `[deepseek-search] warning: built-in ${SEARCH_TOOL} tool not found; search still uses the built-in backend. ` +
          `Set "websearch": { "provider": "${PROVIDER_ID}" } in opencode.jsonc to force the route.`,
      )

    return async () => {
      await promptHook?.dispose()
      await contextHook?.dispose()
      modelBySession.clear()
      sessionImages.clear()
    }
  },
})
