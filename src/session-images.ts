// In-memory LRU cache of recent user-attached images per session.
//
// Populated from both the `prompt` hook (raw data/file/http URIs) and the
// `context` hook (materialized Media.Asset parts, which also cover `media:`
// blobs that the prompt hook cannot read directly). Server/Node only.

import { createHash } from "node:crypto"
import { fileURLToPath } from "node:url"
import { MAX_IMAGE_BYTES, normalizeBase64 } from "./image.ts"

export type SessionImageSource =
  | { readonly type: "base64"; readonly base64: string; readonly mime?: string }
  | { readonly type: "url"; readonly url: string }
  | { readonly type: "file"; readonly path: string }

export interface SessionImageEntry {
  readonly source: SessionImageSource
  readonly name?: string
  readonly bytesEstimate: number
  readonly fingerprint: string
}

export interface SessionImageStoreOptions {
  readonly sessionCap?: number
  readonly imagesPerSession?: number
  readonly maxTotalBytes?: number
}

const DEFAULT_SESSION_CAP = 64
const DEFAULT_IMAGES_PER_SESSION = 6
const DEFAULT_MAX_TOTAL_BYTES = 64 * 1024 * 1024

function hashFingerprint(prefix: string, content: string | Uint8Array): string {
  const hash = createHash("sha256")
  hash.update(prefix)
  hash.update(":")
  hash.update(content)
  return hash.digest("hex")
}

function estimateBase64Bytes(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding)
}

function tryFileUrlToPath(uri: string): string | undefined {
  try {
    return fileURLToPath(uri)
  } catch {
    return undefined
  }
}

function isHttpUrl(uri: string): boolean {
  return /^https?:\/\//i.test(uri)
}

function isFileUrl(uri: string): boolean {
  return /^file:\/\//i.test(uri)
}

function isDataImageUrl(uri: string): boolean {
  return /^data:image\//i.test(uri)
}

function entryFromPromptFile(raw: unknown): SessionImageEntry | undefined {
  if (typeof raw !== "object" || raw === null) return undefined
  const file = raw as {
    uri?: unknown
    source?: { type?: unknown; uri?: unknown }
    name?: unknown
  }
  const primaryUri = typeof file.uri === "string" ? file.uri.trim() : ""
  const fallbackUri =
    file.source && file.source.type === "uri" && typeof file.source.uri === "string" ? file.source.uri.trim() : ""
  const uri = primaryUri || fallbackUri
  if (!uri) return undefined
  const name = typeof file.name === "string" && file.name.trim().length > 0 ? file.name.trim() : undefined

  if (isDataImageUrl(uri)) {
    const norm = normalizeBase64(uri)
    if (!norm.ok) return undefined
    const mime = norm.declaredMime?.startsWith("image/") ? norm.declaredMime : undefined
    return {
      source: { type: "base64", base64: norm.base64, ...(mime ? { mime } : {}) },
      ...(name ? { name } : {}),
      bytesEstimate: norm.bytes.byteLength,
      fingerprint: hashFingerprint("b64", norm.base64),
    }
  }
  if (isFileUrl(uri)) {
    const filePath = tryFileUrlToPath(uri)
    if (!filePath) return undefined
    return {
      source: { type: "file", path: filePath },
      ...(name ? { name } : {}),
      bytesEstimate: 0,
      fingerprint: hashFingerprint("file", filePath),
    }
  }
  if (isHttpUrl(uri)) {
    return {
      source: { type: "url", url: uri },
      ...(name ? { name } : {}),
      bytesEstimate: 0,
      fingerprint: hashFingerprint("url", uri),
    }
  }
  // `media:<sha256>` and other opaque server URIs are handled via the context hook.
  return undefined
}

function entryFromMediaPart(raw: unknown): SessionImageEntry | undefined {
  if (typeof raw !== "object" || raw === null) return undefined
  const part = raw as {
    type?: unknown
    filename?: unknown
    media?: {
      kind?: unknown
      mediaType?: unknown
      inline?: () => { mediaType?: unknown; base64?: unknown } | undefined
      source?: { type?: unknown; data?: unknown; url?: unknown; mediaType?: unknown }
    }
  }
  if (part.type !== "media" || !part.media || typeof part.media !== "object") return undefined
  const media = part.media
  const mediaType = typeof media.mediaType === "string" ? media.mediaType.toLowerCase() : ""
  const isImage = media.kind === "image" || mediaType.startsWith("image/")
  if (!isImage) return undefined

  const name = typeof part.filename === "string" && part.filename.trim().length > 0 ? part.filename.trim() : undefined

  if (typeof media.inline === "function") {
    const inline = media.inline()
    if (inline && typeof inline.base64 === "string" && inline.base64.length > 0) {
      const norm = normalizeBase64(inline.base64)
      if (!norm.ok) return undefined
      const mime =
        typeof inline.mediaType === "string" && inline.mediaType.trim().length > 0
          ? inline.mediaType.trim().toLowerCase()
          : mediaType || undefined
      return {
        source: { type: "base64", base64: norm.base64, ...(mime ? { mime } : {}) },
        ...(name ? { name } : {}),
        bytesEstimate: norm.bytes.byteLength,
        fingerprint: hashFingerprint("b64", norm.base64),
      }
    }
  }

  const source = media.source
  if (!source || typeof source !== "object") return undefined
  const sourceMime =
    typeof source.mediaType === "string" && source.mediaType.trim().length > 0
      ? source.mediaType.trim().toLowerCase()
      : mediaType || undefined

  if (source.type === "base64" && typeof source.data === "string") {
    const norm = normalizeBase64(source.data)
    if (!norm.ok) return undefined
    return {
      source: { type: "base64", base64: norm.base64, ...(sourceMime ? { mime: sourceMime } : {}) },
      ...(name ? { name } : {}),
      bytesEstimate: norm.bytes.byteLength,
      fingerprint: hashFingerprint("b64", norm.base64),
    }
  }
  if (source.type === "bytes" && source.data instanceof Uint8Array) {
    if (source.data.byteLength === 0 || source.data.byteLength > MAX_IMAGE_BYTES) return undefined
    const base64 = Buffer.from(source.data.buffer, source.data.byteOffset, source.data.byteLength).toString("base64")
    return {
      source: { type: "base64", base64, ...(sourceMime ? { mime: sourceMime } : {}) },
      ...(name ? { name } : {}),
      bytesEstimate: source.data.byteLength,
      fingerprint: hashFingerprint("b64", base64),
    }
  }
  if (source.type === "url" && typeof source.url === "string") {
    const url = source.url.trim()
    if (isHttpUrl(url)) {
      return {
        source: { type: "url", url },
        ...(name ? { name } : {}),
        bytesEstimate: 0,
        fingerprint: hashFingerprint("url", url),
      }
    }
    if (isFileUrl(url)) {
      const filePath = tryFileUrlToPath(url)
      if (!filePath) return undefined
      return {
        source: { type: "file", path: filePath },
        ...(name ? { name } : {}),
        bytesEstimate: 0,
        fingerprint: hashFingerprint("file", filePath),
      }
    }
  }
  return undefined
}

function dedupeAndCap(entries: readonly SessionImageEntry[], cap: number): SessionImageEntry[] {
  const seen = new Set<string>()
  const out: SessionImageEntry[] = []
  for (const entry of entries) {
    if (seen.has(entry.fingerprint)) continue
    seen.add(entry.fingerprint)
    out.push(entry)
    if (out.length >= cap) break
  }
  return out
}

function sumBytes(entries: readonly SessionImageEntry[]): number {
  let total = 0
  for (const entry of entries) total += entry.bytesEstimate > 0 ? entry.bytesEstimate : entry.source.type === "base64" ? estimateBase64Bytes(entry.source.base64) : 0
  return total
}

export class SessionImageStore {
  private readonly sessionCap: number
  private readonly imagesPerSession: number
  private readonly maxTotalBytes: number
  // Map insertion order doubles as LRU order: oldest session sits at the front.
  private readonly bySession = new Map<string, SessionImageEntry[]>()
  private totalBytes = 0

  constructor(options: SessionImageStoreOptions = {}) {
    this.sessionCap = options.sessionCap ?? DEFAULT_SESSION_CAP
    this.imagesPerSession = options.imagesPerSession ?? DEFAULT_IMAGES_PER_SESSION
    this.maxTotalBytes = options.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES
  }

  /** Record raw attachments from the `prompt` hook (newest image becomes index 0). */
  recordFromPromptFiles(sessionID: string, files: readonly unknown[] | undefined): void {
    if (!sessionID || !Array.isArray(files) || files.length === 0) return
    const fresh: SessionImageEntry[] = []
    for (let i = files.length - 1; i >= 0; i--) {
      const entry = entryFromPromptFile(files[i])
      if (entry) fresh.push(entry)
    }
    if (fresh.length === 0) return
    const existing = this.bySession.get(sessionID) ?? []
    this.put(sessionID, dedupeAndCap([...fresh, ...existing], this.imagesPerSession))
  }

  /** Record materialized image parts from the `context` hook (index 0 = newest). */
  recordFromContextMessages(sessionID: string, messages: readonly unknown[] | undefined): void {
    if (!sessionID || !Array.isArray(messages) || messages.length === 0) return
    const chronological: SessionImageEntry[] = []
    for (const msg of messages) {
      if (typeof msg !== "object" || msg === null) continue
      const record = msg as { role?: unknown; content?: unknown }
      if (record.role !== "user" || !Array.isArray(record.content)) continue
      for (const part of record.content) {
        const entry = entryFromMediaPart(part)
        if (entry) chronological.push(entry)
      }
    }
    if (chronological.length === 0) return
    const newestFirst = chronological.reverse()
    const existing = this.bySession.get(sessionID) ?? []
    // Context-hook entries take precedence over earlier prompt-hook entries on collisions.
    this.put(sessionID, dedupeAndCap([...newestFirst, ...existing], this.imagesPerSession))
  }

  get(sessionID: string, index: number): SessionImageEntry | undefined {
    const entries = this.bySession.get(sessionID)
    if (!entries || !Number.isInteger(index) || index < 0 || index >= entries.length) return undefined
    return entries[index]
  }

  count(sessionID: string): number {
    return this.bySession.get(sessionID)?.length ?? 0
  }

  clear(): void {
    this.bySession.clear()
    this.totalBytes = 0
  }

  private put(sessionID: string, next: SessionImageEntry[]): void {
    const prev = this.bySession.get(sessionID)
    if (prev) {
      this.totalBytes -= sumBytes(prev)
      this.bySession.delete(sessionID)
    }
    this.bySession.set(sessionID, next)
    this.totalBytes += sumBytes(next)
    this.evict()
  }

  private evict(): void {
    while (this.bySession.size > this.sessionCap || (this.totalBytes > this.maxTotalBytes && this.bySession.size > 0)) {
      const oldestKey = this.bySession.keys().next().value
      if (oldestKey === undefined) break
      const removed = this.bySession.get(oldestKey)
      this.bySession.delete(oldestKey)
      if (removed) this.totalBytes -= sumBytes(removed)
      if (this.totalBytes < 0) this.totalBytes = 0
    }
  }
}
