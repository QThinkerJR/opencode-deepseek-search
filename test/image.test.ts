import assert from "node:assert/strict"
import { test } from "node:test"
import {
  MAX_IMAGE_BYTES,
  MAX_IMAGE_DIM,
  MIN_IMAGE_DIM,
  inspectImageBytes,
  mimeToExt,
  normalizeBase64,
  sniffImageMime,
} from "../src/image.ts"
import { SessionImageStore } from "../src/session-images.ts"

function makePng(width: number, height: number): Uint8Array {
  const buf = Buffer.alloc(24)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0)
  buf.writeUInt32BE(13, 8)
  buf.write("IHDR", 12, "ascii")
  buf.writeUInt32BE(width, 16)
  buf.writeUInt32BE(height, 20)
  return new Uint8Array(buf)
}

function makeGif(width: number, height: number, version = "GIF89a"): Uint8Array {
  const buf = Buffer.alloc(10)
  buf.write(version, 0, "ascii")
  buf.writeUInt16LE(width, 6)
  buf.writeUInt16LE(height, 8)
  return new Uint8Array(buf)
}

function makeJpeg(width: number, height: number, sofMarker = 0xc0): Uint8Array {
  // SOI + APP0 (length 4) + SOFn (length 11: 2 len + 1 precision + 2 h + 2 w + 1 comp + 3 compData)
  const buf = Buffer.alloc(2 + 2 + 4 + 2 + 11)
  let o = 0
  buf[o++] = 0xff
  buf[o++] = 0xd8
  // APP0 segment (skipped by parser)
  buf[o++] = 0xff
  buf[o++] = 0xe0
  buf.writeUInt16BE(4, o)
  o += 2
  o += 2
  // SOF marker
  buf[o++] = 0xff
  buf[o++] = sofMarker
  buf.writeUInt16BE(11, o)
  buf[o + 2] = 8
  buf.writeUInt16BE(height, o + 3)
  buf.writeUInt16BE(width, o + 5)
  buf[o + 7] = 1
  return new Uint8Array(buf)
}

function makeWebpHeader(chunkType: string, payload: Buffer): Uint8Array {
  const pad = payload.byteLength & 1
  const totalPayload = 4 + 8 + payload.byteLength + pad
  const buf = Buffer.alloc(8 + totalPayload)
  buf.write("RIFF", 0, "ascii")
  buf.writeUInt32LE(totalPayload, 4)
  buf.write("WEBP", 8, "ascii")
  buf.write(chunkType, 12, "ascii")
  buf.writeUInt32LE(payload.byteLength, 16)
  payload.copy(buf, 20)
  return new Uint8Array(buf)
}

function makeWebpVp8(width: number, height: number): Uint8Array {
  const payload = Buffer.alloc(10)
  payload[3] = 0x9d
  payload[4] = 0x01
  payload[5] = 0x2a
  payload.writeUInt16LE(width & 0x3fff, 6)
  payload.writeUInt16LE(height & 0x3fff, 8)
  return makeWebpHeader("VP8 ", payload)
}

function makeWebpVp8l(width: number, height: number): Uint8Array {
  const payload = Buffer.alloc(5)
  payload[0] = 0x2f
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14)
  payload.writeUInt32LE(bits >>> 0, 1)
  return makeWebpHeader("VP8L", payload)
}

function makeWebpVp8x(width: number, height: number): Uint8Array {
  const payload = Buffer.alloc(10)
  const w = width - 1
  const h = height - 1
  payload[4] = w & 0xff
  payload[5] = (w >> 8) & 0xff
  payload[6] = (w >> 16) & 0xff
  payload[7] = h & 0xff
  payload[8] = (h >> 8) & 0xff
  payload[9] = (h >> 16) & 0xff
  return makeWebpHeader("VP8X", payload)
}

test("sniffImageMime and inspectImageBytes support PNG, JPEG, GIF, and all WebP variants", () => {
  const cases = [
    { name: "PNG", bytes: makePng(320, 240), mime: "image/png", w: 320, h: 240 },
    { name: "GIF89a", bytes: makeGif(64, 32), mime: "image/gif", w: 64, h: 32 },
    { name: "GIF87a", bytes: makeGif(12, 15, "GIF87a"), mime: "image/gif", w: 12, h: 15 },
    { name: "JPEG SOF0", bytes: makeJpeg(800, 600, 0xc0), mime: "image/jpeg", w: 800, h: 600 },
    { name: "JPEG SOF2", bytes: makeJpeg(1024, 768, 0xc2), mime: "image/jpeg", w: 1024, h: 768 },
    { name: "WebP VP8", bytes: makeWebpVp8(512, 256), mime: "image/webp", w: 512, h: 256 },
    { name: "WebP VP8L", bytes: makeWebpVp8l(200, 150), mime: "image/webp", w: 200, h: 150 },
    { name: "WebP VP8X", bytes: makeWebpVp8x(1920, 1080), mime: "image/webp", w: 1920, h: 1080 },
  ] as const

  for (const c of cases) {
    assert.equal(sniffImageMime(c.bytes), c.mime, `${c.name} mime`)
    const result = inspectImageBytes(c.bytes)
    assert.equal(result.ok, true, `${c.name} should inspect ok`)
    if (result.ok) {
      assert.equal(result.info.mime, c.mime)
      assert.equal(result.info.width, c.w)
      assert.equal(result.info.height, c.h)
      assert.equal(result.info.bytes, c.bytes.byteLength)
    }
  }
  assert.equal(mimeToExt("image/jpeg"), "jpg")
  assert.equal(mimeToExt("image/png"), "png")
  assert.equal(mimeToExt("image/gif"), "gif")
  assert.equal(mimeToExt("image/webp"), "webp")
})

test("inspectImageBytes rejects empty, unsupported, corrupt, oversized, and out-of-range images", () => {
  assert.deepEqual(inspectImageBytes(new Uint8Array(0)), { ok: false, reason: "empty", bytes: 0 })

  const bmp = new Uint8Array(Buffer.from("BM00000000000000"))
  assert.equal(sniffImageMime(bmp), undefined)
  assert.equal(inspectImageBytes(bmp).ok, false)
  const bmpRes = inspectImageBytes(bmp)
  if (!bmpRes.ok) assert.equal(bmpRes.reason, "unsupported_format")

  const corruptPng = new Uint8Array(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]))
  const corruptRes = inspectImageBytes(corruptPng)
  assert.equal(corruptRes.ok, false)
  if (!corruptRes.ok) assert.equal(corruptRes.reason, "corrupt")

  const tooSmall = inspectImageBytes(makePng(MIN_IMAGE_DIM - 1, 100))
  assert.equal(tooSmall.ok, false)
  if (!tooSmall.ok) {
    assert.equal(tooSmall.reason, "dimensions_out_of_range")
    assert.equal(tooSmall.width, MIN_IMAGE_DIM - 1)
  }

  const tooLargeDim = inspectImageBytes(makePng(100, MAX_IMAGE_DIM + 1))
  assert.equal(tooLargeDim.ok, false)
  if (!tooLargeDim.ok) {
    assert.equal(tooLargeDim.reason, "dimensions_out_of_range")
    assert.equal(tooLargeDim.height, MAX_IMAGE_DIM + 1)
  }

  const fakeOversized = new Uint8Array(MAX_IMAGE_BYTES + 1)
  const oversizedRes = inspectImageBytes(fakeOversized)
  assert.equal(oversizedRes.ok, false)
  if (!oversizedRes.ok) assert.equal(oversizedRes.reason, "too_large")
})

test("normalizeBase64 strips data URL prefix, handles URL-safe base64, and validates input", () => {
  const png = makePng(20, 20)
  const b64 = Buffer.from(png).toString("base64")
  const raw = normalizeBase64(b64)
  assert.equal(raw.ok, true)
  if (raw.ok) {
    assert.equal(raw.base64, b64)
    assert.deepEqual(raw.bytes, png)
  }

  const dataUrl = normalizeBase64(`data:image/png;base64,\n${b64.slice(0, 10)} ${b64.slice(10)}`)
  assert.equal(dataUrl.ok, true)
  if (dataUrl.ok) {
    assert.equal(dataUrl.base64, b64)
    assert.equal(dataUrl.declaredMime, "image/png")
  }

  // URL-safe characters without padding normalize to canonical standard base64.
  const urlSafeBytes = Buffer.from([0xfb, 0xff, 0xfe, 0x01])
  const urlSafe = Buffer.from(urlSafeBytes).toString("base64url")
  const normSafe = normalizeBase64(urlSafe)
  assert.equal(normSafe.ok, true)
  if (normSafe.ok) {
    assert.equal(normSafe.base64, urlSafeBytes.toString("base64"))
  }

  // Length % 4 === 1 cannot represent whole bytes in base64; length % 4 === 3 ("abc") is valid unpadded.
  const badInputs = ["", "   ", "data:image/png,not-base64", "a", "abcde", "not*valid!base64"]
  for (const input of badInputs) {
    const res = normalizeBase64(input)
    assert.equal(res.ok, false, `expected failure for ${JSON.stringify(input)}`)
  }
})

test("SessionImageStore captures prompt files and context media parts newest-first with deduplication", () => {
  const store = new SessionImageStore({ sessionCap: 2, imagesPerSession: 3, maxTotalBytes: 100_000 })
  const pngA = makePng(16, 16)
  const pngB = makePng(24, 24)
  const b64A = Buffer.from(pngA).toString("base64")

  store.recordFromPromptFiles("s1", [
    { uri: `data:image/png;base64,${b64A}`, name: "a.png" },
    { uri: "media:abc123", name: "opaque.png" }, // ignored here; captured by context hook
    { uri: "https://example.com/b.jpg", name: "b.jpg" },
  ])
  assert.equal(store.count("s1"), 2)
  assert.equal(store.get("s1", 0)?.source.type, "url")
  assert.equal(store.get("s1", 1)?.source.type, "base64")

  // Context hook delivers materialized media part and duplicate of b.jpg.
  store.recordFromContextMessages("s1", [
    {
      role: "user",
      content: [
        { type: "text", text: "look at these" },
        {
          type: "media",
          filename: "c.png",
          media: {
            kind: "image",
            mediaType: "image/png",
            inline: () => ({ mediaType: "image/png", base64: Buffer.from(pngB).toString("base64") }),
          },
        },
        {
          type: "media",
          filename: "b.jpg",
          media: {
            kind: "image",
            mediaType: "image/jpeg",
            source: { type: "url", url: "https://example.com/b.jpg" },
          },
        },
      ],
    },
  ])
  assert.equal(store.count("s1"), 3)
  assert.equal(store.get("s1", 0)?.name, "b.jpg")
  assert.equal(store.get("s1", 1)?.name, "c.png")
  assert.equal(store.get("s1", 2)?.name, "a.png")

  // Session cap evicts the oldest session.
  store.recordFromPromptFiles("s2", [{ uri: "https://example.com/2.png" }])
  store.recordFromPromptFiles("s3", [{ uri: "https://example.com/3.png" }])
  assert.equal(store.count("s1"), 0)
  assert.equal(store.count("s2"), 1)
  assert.equal(store.count("s3"), 1)

  store.clear()
  assert.equal(store.count("s2"), 0)
  assert.equal(store.count("s3"), 0)
})
