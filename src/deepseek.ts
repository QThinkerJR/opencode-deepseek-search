// DeepSeek Search / Fetch HTTP core.
//
// Responsibilities: request shaping, retry policy, response mapping and
// user-facing error messages (rendered through the i18n tables). No plugin
// context and no storage here, so every mapper below is unit-testable without
// network access.

import { t } from "./i18n/index.ts"
import {
  MAX_REQUEST_BYTES,
  estimateImageSearchBodyBytes,
  mimeToExt,
  sniffImageMime,
  type SupportedImageMime,
} from "./image.ts"
import type { BalanceRead, Language } from "./rpc.ts"

export const API_BASE = "https://api.deepseek.com"
export const SEARCH_PATH = "/v1/tools/search"
export const FETCH_PATH = "/v1/tools/fetch"
// Account balance endpoint, per the official docs:
// https://api-docs.deepseek.com/zh-cn/api/get-user-balance
export const BALANCE_PATH = "/user/balance"

export const SEARCH_TIMEOUT_MS = 15_000
export const IMAGE_SEARCH_TIMEOUT_MS = 60_000
export const THUMBNAIL_TIMEOUT_MS = 8_000
export const MAX_THUMBNAIL_BYTES = 4 * 1024 * 1024
export const DEFAULT_IMAGE_PREVIEW_COUNT = 3
export const MAX_PREVIEW_COUNT = 5
export const FETCH_TIMEOUT_MS = 30_000
export const BALANCE_TIMEOUT_MS = 10_000
const RETRY_DELAY_MS = 1_000
const RETRY_DELAY_MAX_MS = 5_000
export const MAX_QUERY_CHARS = 10_000
export const MAX_ORI_CHARS = 10_000
export const MAX_URL_CHARS = 8192

export type RequestKind = "search" | "image_search" | "fetch" | "balance"
export type ImageSearchType = "text_to_image" | "image_to_image"
export type ModelImageSupport = "yes" | "no" | "unknown"

/** Classify a model's declared input modalities for inline image previews. */
export function modelSupportsImageInput(inputModalities: readonly string[] | undefined): ModelImageSupport {
  if (!Array.isArray(inputModalities) || inputModalities.length === 0) return "unknown"
  for (const item of inputModalities) {
    if (typeof item !== "string") continue
    const normalized = item.trim().toLowerCase()
    if (normalized === "image" || normalized.startsWith("image/")) return "yes"
  }
  return "no"
}

/** Decide how many inline previews to attach for the current image search call. */
export function resolvePreviewCount(input: {
  explicit?: number
  defaultCount: number
  modelImageSupport: ModelImageSupport
}): { count: number; skippedTextOnly: boolean } {
  if (input.explicit !== undefined) return { count: input.explicit, skippedTextOnly: false }
  if (input.defaultCount <= 0) return { count: 0, skippedTextOnly: false }
  if (input.modelImageSupport === "no") return { count: 0, skippedTextOnly: true }
  return { count: input.defaultCount, skippedTextOnly: false }
}

// Optional request hints forwarded verbatim to the Search API. They are omitted
// from the body when unset, so the documented API defaults still apply.
export interface SearchExtras {
  oriQuestion?: string
  localization?: string
}

export interface ImageRegion {
  x_min?: number
  y_min?: number
  x_max?: number
  y_max?: number
}

export interface ImageSearchQueryImage {
  url?: string
  base64?: string
  region?: ImageRegion
}

export interface ImageSearchBodyInput {
  query?: string
  image?: ImageSearchQueryImage
  count: number
  extras?: SearchExtras
}

export interface ImageSearchAsset {
  originUrl?: string
  imageAlt: string
  url: string | null
  thumbnailUrl: string | null
}

export interface ImageSearchResult {
  url: string
  title?: string
  content?: string
  siteName?: string
  time: { published?: number }
  image: ImageSearchAsset
  // Internal quality signals: only formatImageSearchResults consumes them.
  authority?: number
  rerankScore?: number
}

export interface InlineThumbnail {
  dataUrl: string
  mime: SupportedImageMime
  name: string
  index: number
}

// Docs: back off and retry on 408/429/5xx only; other 4xx must not be retried.
const RETRYABLE = new Set([408, 429, 500, 502, 503, 504])

/** Count Unicode code points (matches the Search API's query length rule). */
export function unicodeLength(text: string): number {
  let count = 0
  for (const _ of text) count++
  return count
}

/** Truncate to at most `max` Unicode code points without splitting surrogate pairs. */
export function sliceUnicode(text: string, max: number): string {
  if (max <= 0) return ""
  let count = 0
  let end = 0
  for (const char of text) {
    if (count >= max) return text.slice(0, end)
    end += char.length
    count++
  }
  return text
}

export interface SearchResult {
  url: string
  title?: string
  content?: string
  time: { published?: number }
  // Internal quality signals: only formatSearchResults consumes them. They are
  // stripped from the tool output before it leaves the plugin.
  authority?: number
  rerankScore?: number
}

export interface FetchResult {
  markdown: string
  chars: number
  empty: boolean
  truncated: boolean
}

export function missingKeyMessage(language: Language): string {
  return t(language, "error.missingKey")
}

// ---------- abort plumbing: combine the caller signal with a timeout ----------

function mergeAbort(signal: AbortSignal | undefined, timeoutMs: number) {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  const onAbort = () => ctrl.abort()
  if (signal) {
    if (signal.aborted) ctrl.abort()
    else signal.addEventListener("abort", onAbort, { once: true })
  }
  return {
    signal: ctrl.signal,
    dispose: () => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", onAbort)
    },
  }
}

function abortErr(): Error {
  return Object.assign(new Error("Aborted"), { name: "AbortError" })
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortErr())
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    function onAbort() {
      clearTimeout(timer)
      reject(abortErr())
    }
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

// ---------- error mapping ----------

function upstreamMessage(body: string, language: Language): string {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: unknown } }
    const message = parsed?.error?.message
    if (typeof message !== "string" || !message.trim()) return ""
    // The provider text is kept verbatim; only the separator is localized.
    const separator = language === "en" ? ": " : "："
    return `${separator}${message.trim()}`
  } catch {
    return ""
  }
}

function normalizeRequestKind(kindOrIsFetch: RequestKind | boolean): RequestKind {
  if (typeof kindOrIsFetch === "boolean") return kindOrIsFetch ? "fetch" : "search"
  return kindOrIsFetch
}

export function httpError(
  status: number,
  body: string,
  kindOrIsFetch: RequestKind | boolean,
  language: Language,
): Error {
  const kind = normalizeRequestKind(kindOrIsFetch)
  const upstream = upstreamMessage(body, language)
  const hint = kind === "fetch" ? t(language, "error.http.fetchHint") : ""
  const params = { upstream, hint, status }
  switch (status) {
    case 400:
      return new Error(t(language, kind === "image_search" ? "error.http.400.image" : "error.http.400", params))
    case 401:
      return new Error(t(language, "error.http.401", params))
    case 402:
      return new Error(t(language, "error.http.402", params))
    case 403:
      return new Error(t(language, "error.http.403", params))
    case 404:
      return new Error(t(language, "error.http.404", params))
    case 408:
      return new Error(t(language, "error.http.408", params))
    case 413:
      return new Error(t(language, kind === "image_search" ? "error.http.413.image" : "error.http.413", params))
    case 429:
      return new Error(t(language, "error.http.429", params))
    case 503:
      if (kind === "image_search") return new Error(t(language, "error.http.503.image", params))
      return new Error(t(language, "error.http.5xx", params))
    default:
      if (status >= 500) return new Error(t(language, "error.http.5xx", params))
      return new Error(t(language, "error.http.other", params))
  }
}

function retryAfterMs(headers: Headers): number {
  const raw = Number.parseInt(headers.get("retry-after") ?? "", 10)
  if (Number.isFinite(raw)) return Math.min(RETRY_DELAY_MAX_MS, Math.max(0, raw * 1000))
  return RETRY_DELAY_MS
}

// ---------- shared HTTP core: timeout, signal passthrough, single retry ----------

async function requestJson(
  method: "POST" | "GET",
  path: string,
  body: unknown,
  apiKey: string,
  timeoutMs: number,
  language: Language,
  kind: RequestKind,
  signal?: AbortSignal,
): Promise<unknown> {
  if (!apiKey) throw new Error(missingKeyMessage(language))
  for (let attempt = 1; ; attempt++) {
    const merged = mergeAbort(signal, timeoutMs)
    try {
      // GET reads a resource, so it sends no body and no content-type header.
      const headers: Record<string, string> =
        method === "POST"
          ? { "content-type": "application/json", authorization: `Bearer ${apiKey}` }
          : { authorization: `Bearer ${apiKey}` }
      const res = await fetch(`${API_BASE}${path}`, {
        method,
        headers,
        body: method === "POST" ? JSON.stringify(body) : undefined,
        signal: merged.signal,
      })
      if (res.ok) {
        const text = await res.text()
        try {
          return JSON.parse(text) as unknown
        } catch {
          throw new Error(t(language, "error.parse", { status: res.status }))
        }
      }
      const text = await res.text().catch(() => "")
      if (attempt < 2 && RETRYABLE.has(res.status)) {
        await sleep(retryAfterMs(res.headers), signal)
        continue
      }
      throw httpError(res.status, text, kind, language)
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") {
        throw new Error(
          signal?.aborted
            ? t(language, "error.aborted")
            : t(language, "error.timeout", { seconds: Math.round(timeoutMs / 1000) }),
        )
      }
      // fetch() rejects with TypeError on DNS/TLS/proxy failures.
      if (e instanceof TypeError) {
        throw new Error(t(language, "error.network", { base: API_BASE, message: e.message }))
      }
      throw e
    } finally {
      merged.dispose()
    }
  }
}

export function postJson(
  path: string,
  body: unknown,
  apiKey: string,
  timeoutMs: number,
  language: Language,
  signal?: AbortSignal,
  kind: RequestKind = path === FETCH_PATH ? "fetch" : "search",
): Promise<unknown> {
  return requestJson("POST", path, body, apiKey, timeoutMs, language, kind, signal)
}

export function getJson(
  path: string,
  apiKey: string,
  timeoutMs: number,
  language: Language,
  signal?: AbortSignal,
  kind: RequestKind = "balance",
): Promise<unknown> {
  return requestJson("GET", path, undefined, apiKey, timeoutMs, language, kind, signal)
}

// ---------- DeepSeek Search -> WebSearch.Result[] ----------

interface SearchRow {
  url?: unknown
  title?: unknown
  snippet?: unknown
  summary?: unknown
  date?: unknown
  authority?: unknown
  rerank_score?: unknown
}

export function mapSearchResults(data: unknown): SearchResult[] {
  const rows = (data as { results?: unknown })?.results
  if (!Array.isArray(rows)) return []
  const out: SearchResult[] = []
  for (const row of rows) {
    const r = (row ?? {}) as SearchRow
    if (typeof r.url !== "string" || r.url.length === 0) continue
    // `summary` (600-800 chars) is written for models; `content` is full page
    // text and must never enter search results (context safety).
    const content =
      typeof r.summary === "string" && r.summary.length > 0
        ? r.summary
        : typeof r.snippet === "string" && r.snippet.length > 0
          ? r.snippet
          : undefined
    const published = typeof r.date === "string" ? Date.parse(r.date) : Number.NaN
    const result: SearchResult = {
      url: r.url,
      title: typeof r.title === "string" && r.title.length > 0 ? r.title : undefined,
      content,
      time: Number.isFinite(published) ? { published } : {},
    }
    // `authority` is an integer in -1..4 (-1 means unknown) and `rerank_score`
    // a finite number in 0..3. Anything else is dropped, and absent keys stay
    // absent so the output object keeps its exact shape.
    if (
      typeof r.authority === "number" &&
      Number.isInteger(r.authority) &&
      r.authority >= -1 &&
      r.authority <= 4
    ) {
      result.authority = r.authority
    }
    if (
      typeof r.rerank_score === "number" &&
      Number.isFinite(r.rerank_score) &&
      r.rerank_score >= 0 &&
      r.rerank_score <= 3
    ) {
      result.rerankScore = r.rerank_score
    }
    out.push(result)
  }
  return out
}

export function buildSearchBody(
  query: string,
  count: number,
  extras?: SearchExtras,
): { query: string; count: number; ori_question?: string; localization?: string } {
  // need_content stays false: full page text must never enter search results.
  // ori_question/localization are omitted entirely when unset or blank, so the
  // request keeps the documented API defaults.
  const ori = extras?.oriQuestion?.trim()
  const localization = extras?.localization?.trim()
  return {
    query,
    count,
    ...(ori ? { ori_question: sliceUnicode(ori, MAX_ORI_CHARS) } : {}),
    ...(localization ? { localization } : {}),
  }
}

export async function deepseekSearch(
  query: string,
  apiKey: string,
  count: number,
  language: Language,
  signal?: AbortSignal,
  extras?: SearchExtras,
): Promise<SearchResult[]> {
  const data = await postJson(
    SEARCH_PATH,
    buildSearchBody(query, count, extras),
    apiKey,
    SEARCH_TIMEOUT_MS,
    language,
    signal,
    "search",
  )
  return mapSearchResults(data)
}

// ---------- DeepSeek Image Search -> ImageSearchResult[] ----------

function parseAuthority(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= -1 && value <= 4 ? value : undefined
}

function parseRerankScore(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 3 ? value : undefined
}

function isRegionCoord(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1
}

export function validateImageRegion(
  raw: unknown,
  language: Language,
): { ok: true; region: ImageRegion } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: t(language, "error.validate.imageRegionInvalid") }
  }
  const obj = raw as Record<string, unknown>
  const keys = ["x_min", "y_min", "x_max", "y_max"] as const
  const region: ImageRegion = {}
  for (const key of keys) {
    const val = obj[key]
    if (val === undefined) continue
    if (!isRegionCoord(val)) return { ok: false, error: t(language, "error.validate.imageRegionInvalid") }
    region[key] = val
  }
  const xMin = region.x_min ?? 0
  const yMin = region.y_min ?? 0
  const xMax = region.x_max ?? 1
  const yMax = region.y_max ?? 1
  if (!(xMax > xMin) || !(yMax > yMin)) {
    return { ok: false, error: t(language, "error.validate.imageRegionInvalid") }
  }
  return { ok: true, region }
}

export function buildImageSearchBody(input: ImageSearchBodyInput): Record<string, unknown> {
  const ori = input.extras?.oriQuestion?.trim()
  const localization = input.extras?.localization?.trim()
  const query = input.query?.trim()
  const extras = {
    ...(ori ? { ori_question: sliceUnicode(ori, MAX_ORI_CHARS) } : {}),
    ...(localization ? { localization } : {}),
  }

  if (input.image) {
    const image: Record<string, unknown> = {}
    if (input.image.url !== undefined) image.url = input.image.url
    else if (input.image.base64 !== undefined) image.base64 = input.image.base64
    if (input.image.region && Object.keys(input.image.region).length > 0) {
      image.region = input.image.region
    }
    return {
      type: "image_to_image" satisfies ImageSearchType,
      image,
      ...(query ? { query } : {}),
      count: input.count,
      ...extras,
    }
  }

  // `text_to_image` rejects any `image` field with HTTP 400; never include it.
  return {
    type: "text_to_image" satisfies ImageSearchType,
    query: query ?? "",
    count: input.count,
    ...extras,
  }
}

interface ImageSearchRow extends SearchRow {
  site_name?: unknown
  image?: unknown
}

export function mapImageSearchResults(data: unknown): ImageSearchResult[] {
  const rows = (data as { results?: unknown })?.results
  if (!Array.isArray(rows)) return []
  const out: ImageSearchResult[] = []
  for (const row of rows) {
    const r = (row ?? {}) as ImageSearchRow
    if (typeof r.url !== "string" || r.url.length === 0) continue
    // Never read `content` (an interleaved text/image page array for image search).
    const content =
      typeof r.summary === "string" && r.summary.length > 0
        ? r.summary
        : typeof r.snippet === "string" && r.snippet.length > 0
          ? r.snippet
          : undefined
    const published = typeof r.date === "string" ? Date.parse(r.date) : Number.NaN
    const imgRaw = (typeof r.image === "object" && r.image !== null ? r.image : {}) as Record<string, unknown>
    const originUrl =
      typeof imgRaw.originurl === "string" && imgRaw.originurl.length > 0 ? imgRaw.originurl : undefined
    const image: ImageSearchAsset = {
      ...(originUrl ? { originUrl } : {}),
      imageAlt: typeof imgRaw.image_alt === "string" ? imgRaw.image_alt : "",
      url: typeof imgRaw.url === "string" && imgRaw.url.length > 0 ? imgRaw.url : null,
      thumbnailUrl: typeof imgRaw.thumbnail_url === "string" && imgRaw.thumbnail_url.length > 0 ? imgRaw.thumbnail_url : null,
    }
    const result: ImageSearchResult = {
      url: r.url,
      title: typeof r.title === "string" && r.title.length > 0 ? r.title : undefined,
      content,
      siteName: typeof r.site_name === "string" && r.site_name.length > 0 ? r.site_name : undefined,
      time: Number.isFinite(published) ? { published } : {},
      image,
    }
    const authority = parseAuthority(r.authority)
    if (authority !== undefined) result.authority = authority
    const rerankScore = parseRerankScore(r.rerank_score)
    if (rerankScore !== undefined) result.rerankScore = rerankScore
    out.push(result)
  }
  return out
}

export async function deepseekImageSearch(
  input: ImageSearchBodyInput,
  apiKey: string,
  language: Language,
  signal?: AbortSignal,
): Promise<ImageSearchResult[]> {
  const body = buildImageSearchBody(input)
  if (estimateImageSearchBodyBytes(body) > MAX_REQUEST_BYTES) {
    throw new Error(t(language, "error.validate.requestTooLarge"))
  }
  const data = await postJson(
    SEARCH_PATH,
    body,
    apiKey,
    IMAGE_SEARCH_TIMEOUT_MS,
    language,
    signal,
    "image_search",
  )
  return mapImageSearchResults(data)
}

export const NO_IMAGE_RESULTS = "No image search results found. Please try a different query or image."

export function formatImageSearchResults(
  results: readonly ImageSearchResult[],
  options?: { attachedIndices?: readonly number[]; attachedThumbnails?: number; skippedTextOnly?: boolean },
): string {
  if (results.length === 0) return NO_IMAGE_RESULTS
  const blocks = results.map((result, index) => {
    const title = result.title ?? result.url
    const authoritative = result.authority !== undefined && result.authority >= 3 ? " [authoritative]" : ""
    const lines = [`## ${index + 1}. [${title}](${result.url})${authoritative}`]
    const meta: string[] = []
    if (result.siteName) meta.push(`Site: ${result.siteName}`)
    if (result.time.published) meta.push(`Published: ${new Date(result.time.published).toISOString()}`)
    if (meta.length > 0) lines.push(meta.join(" · "))
    if (result.image.url) lines.push(`Image (7d temp link): ${result.image.url}`)
    if (result.image.thumbnailUrl) lines.push(`Thumbnail (7d temp link): ${result.image.thumbnailUrl}`)
    if (result.image.originUrl) lines.push(`Origin: ${result.image.originUrl}`)
    if (result.image.imageAlt) lines.push(`Alt: ${result.image.imageAlt}`)
    if (result.content) {
      lines.push("")
      lines.push(result.content)
    }
    return lines.join("\n")
  })
  const notes = ["Note: Temporary image/thumbnail links expire in 7 days (do not persist as permanent URLs)."]
  if (options?.attachedIndices && options.attachedIndices.length > 0) {
    const labels = options.attachedIndices.map((idx) => `#${idx + 1}`).join(", ")
    notes.push(`Attached inline preview(s) for result ${labels}.`)
  } else if (options?.attachedThumbnails && options.attachedThumbnails > 0) {
    notes.push(`Attached inline thumbnail preview(s) for the first ${options.attachedThumbnails} available result(s).`)
  }
  if (options?.skippedTextOnly) {
    notes.push(
      "Inline image previews were skipped automatically because the active model does not declare image input support (pass previewCount explicitly to override).",
    )
  }
  return `${blocks.join("\n\n")}\n\n---\n${notes.join("\n")}`
}

async function readBytesWithLimit(res: Response, maxBytes: number): Promise<Uint8Array | undefined> {
  const contentLength = Number.parseInt(res.headers.get("content-length") ?? "", 10)
  if (Number.isFinite(contentLength) && contentLength > maxBytes) return undefined
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer())
    return buf.byteLength > 0 && buf.byteLength <= maxBytes ? buf : undefined
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        return undefined
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  if (total === 0) return undefined
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

async function fetchOneThumbnail(
  url: string,
  index: number,
  signal?: AbortSignal,
): Promise<InlineThumbnail | undefined> {
  const merged = mergeAbort(signal, THUMBNAIL_TIMEOUT_MS)
  try {
    // Temporary image links require no API key and must never receive Authorization.
    const res = await fetch(url, { method: "GET", signal: merged.signal })
    if (!res.ok) return undefined
    const bytes = await readBytesWithLimit(res, MAX_THUMBNAIL_BYTES)
    if (!bytes) return undefined
    const mime = sniffImageMime(bytes)
    if (!mime) return undefined
    const base64 = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64")
    return {
      dataUrl: `data:${mime};base64,${base64}`,
      mime,
      name: `result-${index + 1}.${mimeToExt(mime)}`,
      index,
    }
  } catch {
    return undefined
  } finally {
    merged.dispose()
  }
}

async function fetchResultThumbnail(
  result: ImageSearchResult,
  index: number,
  signal?: AbortSignal,
): Promise<InlineThumbnail | undefined> {
  const candidates: string[] = []
  for (const url of [result.image.thumbnailUrl, result.image.url]) {
    if (url && /^https?:\/\//i.test(url) && !candidates.includes(url)) candidates.push(url)
  }
  for (const url of candidates) {
    if (signal?.aborted) return undefined
    const thumb = await fetchOneThumbnail(url, index, signal)
    if (thumb) return thumb
  }
  return undefined
}

/**
 * Download up to `limit` (capped at MAX_PREVIEW_COUNT) temporary previews as
 * inline data URLs, falling back from `thumbnailUrl` to `url` per result and
 * advancing through later results until the target count is met.
 */
export async function fetchInlineThumbnails(
  results: readonly ImageSearchResult[],
  limit: number,
  signal?: AbortSignal,
): Promise<InlineThumbnail[]> {
  const capped = Math.min(MAX_PREVIEW_COUNT, Math.max(0, Math.trunc(limit)))
  if (capped === 0 || results.length === 0) return []
  const collected: InlineThumbnail[] = []
  let cursor = 0
  while (collected.length < capped && cursor < results.length && !signal?.aborted) {
    const need = capped - collected.length
    const batch: Array<{ result: ImageSearchResult; index: number }> = []
    while (cursor < results.length && batch.length < need) {
      const item = results[cursor]
      if (item && (item.image.thumbnailUrl || item.image.url)) {
        batch.push({ result: item, index: cursor })
      }
      cursor++
    }
    if (batch.length === 0) break
    const settled = await Promise.allSettled(
      batch.map((target) => fetchResultThumbnail(target.result, target.index, signal)),
    )
    for (const outcome of settled) {
      if (outcome.status === "fulfilled" && outcome.value) collected.push(outcome.value)
    }
  }
  return collected.sort((a, b) => a.index - b.index)
}

// ---------- DeepSeek Fetch -> Markdown with truncation ----------

export function mapFetchResponse(
  data: unknown,
  url: string,
  maxChars: number,
  language: Language,
): FetchResult {
  const title = typeof (data as { title?: unknown })?.title === "string" ? (data as { title: string }).title : ""
  const raw = typeof (data as { content?: unknown })?.content === "string" ? (data as { content: string }).content : ""
  const truncated = raw.length > maxChars
  let body = truncated ? raw.slice(0, maxChars) : raw
  if (truncated) {
    body += `\n\n${t(language, "error.fetch.truncated", { raw: raw.length, max: maxChars })}`
  }
  return {
    markdown: `# ${title || url}\n${t(language, "fetch.source", { url })}\n\n${body}`,
    chars: raw.length,
    empty: raw.length === 0,
    truncated,
  }
}

export function validateUrl(url: string, language: Language, kind: "fetch" | "image" = "fetch"): string | undefined {
  if (!/^https?:\/\//i.test(url)) {
    return t(language, kind === "image" ? "error.validate.imageUrlScheme" : "error.validate.urlScheme", { url })
  }
  if (url.length > MAX_URL_CHARS)
    return t(language, "error.validate.urlLong", { length: url.length, max: MAX_URL_CHARS })
  try {
    const parsed = new URL(url)
    if (!parsed.host) return t(language, "error.validate.urlHost", { url })
    if (parsed.username || parsed.password) return t(language, "error.validate.urlUserinfo")
  } catch {
    return t(language, "error.validate.urlParse", { url })
  }
  return undefined
}

export async function deepseekFetch(
  url: string,
  apiKey: string,
  maxChars: number,
  language: Language,
  signal?: AbortSignal,
): Promise<FetchResult> {
  const data = await postJson(FETCH_PATH, { url }, apiKey, FETCH_TIMEOUT_MS, language, signal, "fetch")
  return mapFetchResponse(data, url, maxChars, language)
}

// ---------- DeepSeek Balance -> BalanceRead ----------

interface BalanceInfo {
  currency?: unknown
  total_balance?: unknown
  granted_balance?: unknown
  topped_up_balance?: unknown
}

function balanceText(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined
}

// `/user/balance` lists one entry per currency. The plugin bills in CNY, so that
// entry wins when present; anything else is accepted only as a fallback.
export function mapBalance(data: unknown): BalanceRead | undefined {
  if (typeof data !== "object" || data === null) return undefined
  const raw = data as { is_available?: unknown; balance_infos?: unknown }
  const isAvailable = raw.is_available
  if (typeof isAvailable !== "boolean") return undefined
  const infos = raw.balance_infos
  if (!Array.isArray(infos) || infos.length === 0) return undefined
  const rows = infos as Array<BalanceInfo | null | undefined>
  const entry = rows.find((row) => row?.currency === "CNY") ?? rows[0]
  const currency = entry?.currency
  if (currency !== "CNY" && currency !== "USD") return undefined
  const totalBalance = balanceText(entry?.total_balance)
  const grantedBalance = balanceText(entry?.granted_balance)
  const toppedUpBalance = balanceText(entry?.topped_up_balance)
  if (!totalBalance || !grantedBalance || !toppedUpBalance) return undefined
  return { isAvailable, currency, totalBalance, grantedBalance, toppedUpBalance }
}

export async function deepseekBalance(
  apiKey: string,
  language: Language,
  signal?: AbortSignal,
): Promise<BalanceRead> {
  const data = await getJson(BALANCE_PATH, apiKey, BALANCE_TIMEOUT_MS, language, signal)
  const balance = mapBalance(data)
  // No localizable message on purpose: the balance cache swallows this error, so
  // it is a diagnostic string rather than user-facing copy.
  if (!balance) throw new Error("DeepSeek balance response is missing required fields")
  return balance
}

export function validateQuery(query: string, language: Language): string | undefined {
  if (query.trim().length === 0) return t(language, "error.validate.queryEmpty")
  const length = unicodeLength(query)
  if (length > MAX_QUERY_CHARS)
    return t(language, "error.validate.queryLong", { length, max: MAX_QUERY_CHARS })
  return undefined
}

// Rendered exactly like the built-in websearch tool: one `## [title](url)` block
// per result, `summary` as the body, no JSON wrapper.
export const NO_RESULTS = "No search results found. Please try a different query."

export function formatSearchResults(results: readonly SearchResult[]): string {
  if (results.length === 0) return NO_RESULTS
  return results
    .map((result) => {
      const title = result.title ?? result.url
      const authoritative = result.authority !== undefined && result.authority >= 3 ? " [authoritative]" : ""
      const published = result.time.published
        ? `\nPublished: ${new Date(result.time.published).toISOString()}`
        : ""
      return `## [${title}](${result.url})${authoritative}${published}${result.content ? `\n\n${result.content}` : ""}`
    })
    .join("\n\n")
}
