// Zero-dependency image inspection and base64 normalization for DeepSeek Image Search.
//
// Server/Node only: never imported from `src/gui/`, because the desktop host
// sandbox provides no Node builtins.

export const MAX_IMAGE_BYTES = 32 * 1024 * 1024
export const MAX_REQUEST_BYTES = 48 * 1024 * 1024
export const MIN_IMAGE_DIM = 10
export const MAX_IMAGE_DIM = 8192

export const SUPPORTED_IMAGE_MIMES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const
export type SupportedImageMime = (typeof SUPPORTED_IMAGE_MIMES)[number]

export interface ImageInspection {
  readonly mime: SupportedImageMime
  readonly width: number
  readonly height: number
  readonly bytes: number
}

export type ImageInspectFailureReason =
  | "empty"
  | "unsupported_format"
  | "corrupt"
  | "too_large"
  | "dimensions_out_of_range"

export type ImageInspectResult =
  | { readonly ok: true; readonly info: ImageInspection }
  | {
      readonly ok: false
      readonly reason: ImageInspectFailureReason
      readonly bytes: number
      readonly mime?: SupportedImageMime
      readonly width?: number
      readonly height?: number
    }

export type NormalizeBase64Result =
  | { readonly ok: true; readonly base64: string; readonly bytes: Uint8Array; readonly declaredMime?: string }
  | { readonly ok: false; readonly reason: "empty" | "invalid_base64" | "too_large" }

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function ascii(bytes: Uint8Array, start: number, len: number): string {
  let out = ""
  for (let i = 0; i < len; i++) out += String.fromCharCode(bytes[start + i] ?? 0)
  return out
}

function makeView(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

/** Sniff JPEG / PNG / GIF / WebP strictly from magic bytes. */
export function sniffImageMime(bytes: Uint8Array): SupportedImageMime | undefined {
  if (bytes.byteLength >= 8) {
    let isPng = true
    for (let i = 0; i < PNG_SIG.length; i++) {
      if (bytes[i] !== PNG_SIG[i]) {
        isPng = false
        break
      }
    }
    if (isPng) return "image/png"
  }
  if (bytes.byteLength >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return "image/jpeg"
  }
  if (bytes.byteLength >= 6) {
    const head = ascii(bytes, 0, 6)
    if (head === "GIF87a" || head === "GIF89a") return "image/gif"
  }
  if (bytes.byteLength >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return "image/webp"
  }
  return undefined
}

function parsePngDimensions(bytes: Uint8Array): { width: number; height: number } | undefined {
  if (bytes.byteLength < 24 || ascii(bytes, 12, 4) !== "IHDR") return undefined
  const view = makeView(bytes)
  return {
    width: view.getUint32(16, false),
    height: view.getUint32(20, false),
  }
}

function parseGifDimensions(bytes: Uint8Array): { width: number; height: number } | undefined {
  if (bytes.byteLength < 10) return undefined
  const view = makeView(bytes)
  return {
    width: view.getUint16(6, true),
    height: view.getUint16(8, true),
  }
}

function parseWebpDimensions(bytes: Uint8Array): { width: number; height: number } | undefined {
  const view = makeView(bytes)
  let offset = 12
  while (offset + 8 <= bytes.byteLength) {
    const fourCC = ascii(bytes, offset, 4)
    const chunkSize = view.getUint32(offset + 4, true)
    const dataOffset = offset + 8
    if (dataOffset + chunkSize > bytes.byteLength) return undefined

    if (fourCC === "VP8X") {
      if (chunkSize < 10) return undefined
      const width = 1 + (bytes[dataOffset + 4] | (bytes[dataOffset + 5] << 8) | (bytes[dataOffset + 6] << 16))
      const height = 1 + (bytes[dataOffset + 7] | (bytes[dataOffset + 8] << 8) | (bytes[dataOffset + 9] << 16))
      return { width, height }
    }
    if (fourCC === "VP8L") {
      if (chunkSize < 5 || bytes[dataOffset] !== 0x2f) return undefined
      const bits = view.getUint32(dataOffset + 1, true)
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      }
    }
    if (fourCC === "VP8 ") {
      if (chunkSize < 10) return undefined
      if (bytes[dataOffset + 3] !== 0x9d || bytes[dataOffset + 4] !== 0x01 || bytes[dataOffset + 5] !== 0x2a) {
        return undefined
      }
      return {
        width: view.getUint16(dataOffset + 6, true) & 0x3fff,
        height: view.getUint16(dataOffset + 8, true) & 0x3fff,
      }
    }

    // RIFF chunks are padded to an even byte boundary.
    offset = dataOffset + chunkSize + (chunkSize & 1)
  }
  return undefined
}

function isJpegSofMarker(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
}

function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | undefined {
  const view = makeView(bytes)
  let pos = 2
  while (pos < bytes.byteLength) {
    if (bytes[pos] !== 0xff) return undefined
    // Skip any fill 0xFF bytes preceding the marker code.
    while (pos < bytes.byteLength && bytes[pos] === 0xff) pos++
    if (pos >= bytes.byteLength) return undefined
    const marker = bytes[pos]
    pos++
    // EOI or SOS: image header metadata has ended.
    if (marker === 0xd9 || marker === 0xda) return undefined
    // Standalone markers carry no length field.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue
    if (pos + 2 > bytes.byteLength) return undefined
    const segLen = view.getUint16(pos, false)
    if (segLen < 2 || pos + segLen > bytes.byteLength) return undefined
    if (isJpegSofMarker(marker)) {
      if (segLen < 7) return undefined
      return {
        height: view.getUint16(pos + 3, false),
        width: view.getUint16(pos + 5, false),
      }
    }
    pos += segLen
  }
  return undefined
}

/** Validate format, byte size and pixel dimensions of an image buffer. */
export function inspectImageBytes(bytes: Uint8Array): ImageInspectResult {
  const size = bytes.byteLength
  if (size === 0) return { ok: false, reason: "empty", bytes: size }
  if (size > MAX_IMAGE_BYTES) return { ok: false, reason: "too_large", bytes: size }
  const mime = sniffImageMime(bytes)
  if (!mime) return { ok: false, reason: "unsupported_format", bytes: size }

  let dims: { width: number; height: number } | undefined
  switch (mime) {
    case "image/png":
      dims = parsePngDimensions(bytes)
      break
    case "image/gif":
      dims = parseGifDimensions(bytes)
      break
    case "image/webp":
      dims = parseWebpDimensions(bytes)
      break
    case "image/jpeg":
      dims = parseJpegDimensions(bytes)
      break
  }
  if (!dims) return { ok: false, reason: "corrupt", bytes: size, mime }
  if (
    dims.width < MIN_IMAGE_DIM ||
    dims.width > MAX_IMAGE_DIM ||
    dims.height < MIN_IMAGE_DIM ||
    dims.height > MAX_IMAGE_DIM
  ) {
    return {
      ok: false,
      reason: "dimensions_out_of_range",
      bytes: size,
      mime,
      width: dims.width,
      height: dims.height,
    }
  }
  return { ok: true, info: { mime, width: dims.width, height: dims.height, bytes: size } }
}

/**
 * Normalize a raw or `data:`-prefixed base64 string into canonical standard
 * base64 with no prefix and no whitespace, guarding decoded size before
 * allocating the output buffer.
 */
export function normalizeBase64(raw: string): NormalizeBase64Result {
  let payload = raw.trim()
  let declaredMime: string | undefined
  if (payload.toLowerCase().startsWith("data:")) {
    const match = /^data:([^;,]*);base64,([\s\S]*)$/i.exec(payload)
    if (!match) return { ok: false, reason: "invalid_base64" }
    declaredMime = match[1]?.trim().toLowerCase() || undefined
    payload = match[2] ?? ""
  }
  const stripped = payload.replace(/\s+/g, "")
  if (stripped.length === 0) return { ok: false, reason: "empty" }

  // Convert URL-safe alphabet to standard base64 alphabet before validation.
  let canonical = stripped.replace(/-/g, "+").replace(/_/g, "/")
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(canonical)) {
    return { ok: false, reason: "invalid_base64" }
  }
  // Reject padding characters appearing before the tail (already enforced by regex)
  // and lengths that cannot represent whole bytes.
  const unpadded = canonical.replace(/=+$/, "")
  if (unpadded.length === 0) return { ok: false, reason: "empty" }
  const rem = unpadded.length % 4
  if (rem === 1) return { ok: false, reason: "invalid_base64" }
  if (rem === 2) canonical = `${unpadded}==`
  else if (rem === 3) canonical = `${unpadded}=`
  else canonical = unpadded

  const padding = canonical.endsWith("==") ? 2 : canonical.endsWith("=") ? 1 : 0
  const estimatedBytes = Math.floor((canonical.length * 3) / 4) - padding
  if (estimatedBytes > MAX_IMAGE_BYTES) return { ok: false, reason: "too_large" }

  const buf = Buffer.from(canonical, "base64")
  if (buf.byteLength === 0) return { ok: false, reason: "empty" }
  if (buf.byteLength > MAX_IMAGE_BYTES) return { ok: false, reason: "too_large" }

  return {
    ok: true,
    base64: canonical,
    bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
    ...(declaredMime ? { declaredMime } : {}),
  }
}

export function mimeToExt(mime: SupportedImageMime): string {
  switch (mime) {
    case "image/jpeg":
      return "jpg"
    case "image/png":
      return "png"
    case "image/gif":
      return "gif"
    case "image/webp":
      return "webp"
  }
}

export function estimateImageSearchBodyBytes(body: unknown): number {
  return Buffer.byteLength(JSON.stringify(body), "utf8")
}
