import assert from "node:assert/strict"
import { test } from "node:test"
import {
  DEFAULT_IMAGE_PREVIEW_COUNT,
  MAX_ORI_CHARS,
  MAX_PREVIEW_COUNT,
  MAX_QUERY_CHARS,
  MAX_URL_CHARS,
  NO_IMAGE_RESULTS,
  NO_RESULTS,
  buildImageSearchBody,
  buildSearchBody,
  fetchInlineThumbnails,
  formatImageSearchResults,
  formatSearchResults,
  httpError,
  mapBalance,
  mapFetchResponse,
  mapImageSearchResults,
  mapSearchResults,
  modelSupportsImageInput,
  resolvePreviewCount,
  validateImageRegion,
  validateQuery,
  validateUrl,
} from "../src/deepseek.ts"

test("mapSearchResults prefers summary and never exposes full page content", () => {
  const [first] = mapSearchResults({
    results: [
      {
        url: "https://example.com/a",
        title: "Title A",
        snippet: "short",
        summary: "long summary",
        content: "FULL PAGE TEXT THAT MUST NOT LEAK",
        date: "2026-06-01T00:00:00+00:00",
      },
    ],
  })
  assert.equal(first?.content, "long summary")
  assert.equal(first?.title, "Title A")
  assert.equal(first?.time.published, Date.parse("2026-06-01T00:00:00+00:00"))
})

test("mapSearchResults falls back to snippet, then to no content", () => {
  const [a, b] = mapSearchResults({
    results: [
      { url: "https://example.com/a", snippet: "short" },
      { url: "https://example.com/b", snippet: "", summary: "" },
    ],
  })
  assert.equal(a?.content, "short")
  assert.equal(b?.content, undefined)
})

test("mapSearchResults skips rows without a usable url and survives junk input", () => {
  assert.deepEqual(mapSearchResults({ results: [{ title: "no url" }, { url: "" }, null, 42] }), [])
  assert.deepEqual(mapSearchResults({}), [])
  assert.deepEqual(mapSearchResults(null), [])
  assert.deepEqual(mapSearchResults({ results: "nope" }), [])
})

test("mapSearchResults leaves time empty when the date is missing or invalid", () => {
  const [row] = mapSearchResults({ results: [{ url: "https://example.com/x", date: "not a date" }] })
  assert.deepEqual(row?.time, {})
})

test("buildSearchBody never asks for full page content", () => {
  assert.deepEqual(buildSearchBody("q", 5), { query: "q", count: 5 })
})

test("buildSearchBody forwards trimmed extras and caps ori_question", () => {
  assert.deepEqual(buildSearchBody("q", 5, { oriQuestion: " 用户的问题 ", localization: " 1.2.3.4 " }), {
    query: "q",
    count: 5,
    ori_question: "用户的问题",
    localization: "1.2.3.4",
  })
  assert.deepEqual(buildSearchBody("q", 5, { oriQuestion: "   ", localization: "" }), { query: "q", count: 5 })
  assert.deepEqual(buildSearchBody("q", 5, {}), { query: "q", count: 5 })
  const long = buildSearchBody("q", 5, { oriQuestion: "x".repeat(MAX_ORI_CHARS + 40) })
  assert.equal(long.ori_question?.length, MAX_ORI_CHARS)
})

test("buildSearchBody never asks for full page content even with extras", () => {
  const body = buildSearchBody("q", 5, { oriQuestion: "why", localization: "1.2.3.4" })
  assert.equal("need_content" in body, false)
})

test("mapSearchResults maps valid quality signals and ignores junk", () => {
  const [valid] = mapSearchResults({
    results: [{ url: "https://example.com/a", authority: 3, rerank_score: 2.4 }],
  })
  assert.equal(valid?.authority, 3)
  assert.equal(valid?.rerankScore, 2.4)

  // -1 means "unknown" but is still a valid, parseable value.
  const [unknown] = mapSearchResults({ results: [{ url: "https://example.com/b", authority: -1 }] })
  assert.equal(unknown?.authority, -1)

  const [junk] = mapSearchResults({
    results: [{ url: "https://example.com/c", authority: 9, rerank_score: "high" }],
  })
  assert.equal(junk?.authority, undefined)
  assert.equal(junk?.rerankScore, undefined)

  const [stringAuthority] = mapSearchResults({ results: [{ url: "https://example.com/d", authority: "3" }] })
  assert.equal(stringAuthority?.authority, undefined)

  const [floatAuthority] = mapSearchResults({ results: [{ url: "https://example.com/e", authority: 2.5 }] })
  assert.equal(floatAuthority?.authority, undefined)

  const [outOfRange] = mapSearchResults({ results: [{ url: "https://example.com/f", rerank_score: 4 }] })
  assert.equal(outOfRange?.rerankScore, undefined)

  const [plain] = mapSearchResults({ results: [{ url: "https://example.com/g" }] })
  assert.ok(plain)
  assert.equal("authority" in plain, false)
  assert.equal("rerankScore" in plain, false)
})

test("formatSearchResults marks authoritative results only", () => {
  assert.equal(
    formatSearchResults([{ url: "https://a", title: "A", content: "s", time: {}, authority: 3 }]),
    "## [A](https://a) [authoritative]\n\ns",
  )
  assert.equal(
    formatSearchResults([{ url: "https://a", title: "A", content: "s", time: {}, authority: 2 }]),
    "## [A](https://a)\n\ns",
  )
  assert.equal(
    formatSearchResults([{ url: "https://a", title: "A", content: "s", time: {}, authority: -1 }]),
    "## [A](https://a)\n\ns",
  )
})

test("mapFetchResponse assembles markdown and marks truncation", () => {
  const short = mapFetchResponse({ title: "Example", content: "hello" }, "https://example.com", 100, "zh-CN")
  assert.equal(short.markdown, "# Example\n来源: https://example.com\n\nhello")
  assert.equal(short.truncated, false)
  assert.equal(short.empty, false)
  assert.equal(short.chars, 5)

  const long = mapFetchResponse({ title: "", content: "x".repeat(50) }, "https://example.com", 10, "zh-CN")
  assert.equal(long.truncated, true)
  assert.equal(long.chars, 50)
  assert.match(long.markdown, /^# https:\/\/example\.com/)
  assert.match(long.markdown, /\[DeepSeek Fetch 截断提示\] 原文共 50 字符，超出上限 10/)
})

test("mapFetchResponse treats an empty body as empty", () => {
  const empty = mapFetchResponse({}, "https://example.com", 100, "zh-CN")
  assert.equal(empty.empty, true)
  assert.equal(empty.truncated, false)
})

test("validateUrl accepts normal http(s) urls", () => {
  assert.equal(validateUrl("https://example.com/a?b=1", "zh-CN"), undefined)
  assert.equal(validateUrl("http://localhost:3000", "zh-CN"), undefined)
})

test("validateUrl rejects non-http, userinfo, oversized and unparsable input", () => {
  assert.match(validateUrl("ftp://example.com", "zh-CN") ?? "", /仅支持 http\/https/)
  assert.match(validateUrl("example.com", "zh-CN") ?? "", /仅支持 http\/https/)
  assert.match(validateUrl("https://user:pass@example.com", "zh-CN") ?? "", /userinfo/)
  assert.match(validateUrl(`https://example.com/${"a".repeat(MAX_URL_CHARS)}`, "zh-CN") ?? "", /URL 过长/)
  assert.match(validateUrl("https://", "zh-CN") ?? "", /无法解析 URL/)
})

test("validateQuery enforces 1..10000 Unicode code points and rejects whitespace", () => {
  assert.equal(validateQuery("open source", "zh-CN"), undefined)
  assert.equal(validateQuery("🚀".repeat(MAX_QUERY_CHARS), "zh-CN"), undefined)
  assert.match(validateQuery("", "zh-CN") ?? "", /搜索词为空/)
  assert.match(validateQuery("   \t\n ", "zh-CN") ?? "", /搜索词为空/)
  assert.match(validateQuery("a".repeat(MAX_QUERY_CHARS + 1), "zh-CN") ?? "", /搜索词过长/)
  assert.match(validateQuery("🚀".repeat(MAX_QUERY_CHARS + 1), "zh-CN") ?? "", /搜索词过长/)
})

test("formatSearchResults matches the built-in tool rendering", () => {
  assert.equal(formatSearchResults([]), NO_RESULTS)
  const text = formatSearchResults([
    { url: "https://a.example", title: "A", content: "summary A", time: { published: 1_793_000_000_000 } },
    { url: "https://b.example", time: {} },
  ])
  assert.equal(
    text,
    "## [A](https://a.example)\nPublished: 2026-10-26T07:33:20.000Z\n\nsummary A\n\n## [https://b.example](https://b.example)",
  )
})

test("httpError maps billing-sensitive statuses to actionable Chinese messages", () => {
  assert.match(httpError(401, "", false, "zh-CN").message, /API Key 无效/)
  assert.match(httpError(402, "", false, "zh-CN").message, /余额不足/)
  assert.match(httpError(403, "", true, "zh-CN").message, /webfetch/)
  assert.match(httpError(404, "", true, "zh-CN").message, /无法提取/)
  assert.match(httpError(429, "", false, "zh-CN").message, /限速/)
  assert.match(httpError(500, "", false, "zh-CN").message, /服务端错误/)
})

test("httpError surfaces the upstream message when the body carries one", () => {
  const body = JSON.stringify({ error: { message: "'count' must be between 1 and 50" } })
  assert.match(httpError(400, body, false, "zh-CN").message, /'count' must be between 1 and 50/)
  // A non-JSON body must not break error construction.
  assert.match(httpError(400, "<html>oops</html>", false, "zh-CN").message, /请求参数无效/)
})

test("httpError localizes the copy and the upstream separator", () => {
  assert.match(httpError(401, "", false, "en").message, /DEEPSEEK_API_KEY/)
  assert.match(httpError(401, "", false, "en").message, /Invalid DeepSeek API key \(401\)/)
  assert.match(httpError(402, "", false, "ja").message, /残高が不足/)
  assert.match(httpError(403, "", true, "en").message, /webfetch/)
  // English keeps ": ", Chinese and Japanese keep the full-width colon.
  const body = JSON.stringify({ error: { message: "boom" } })
  assert.match(httpError(400, body, false, "en").message, /\(400\): boom/)
  assert.match(httpError(400, body, false, "zh-CN").message, /（400）：boom/)
  assert.match(httpError(400, body, false, "ja").message, /（400）：boom/)
})

test("validators render in English and Japanese", () => {
  assert.match(validateQuery("", "en") ?? "", /Empty query/)
  assert.match(validateUrl("ftp://example.com", "en") ?? "", /only supports absolute http\/https/)
  const ja = validateQuery("", "ja") ?? ""
  assert.ok(ja.length > 0)
  assert.notEqual(ja, validateQuery("", "zh-CN"))
  assert.match(validateUrl("https://user:pass@example.com", "ja") ?? "", /userinfo/)
})

test("mapFetchResponse localizes the truncation notice", () => {
  const en = mapFetchResponse({ content: "x".repeat(50) }, "https://example.com", 10, "en")
  assert.match(en.markdown, /\[DeepSeek Fetch truncated\]/)
  const ja = mapFetchResponse({ content: "x".repeat(50) }, "https://example.com", 10, "ja")
  assert.match(ja.markdown, /\[DeepSeek Fetch 切り詰め\]/)
})

test("mapBalance prefers the CNY entry over other currencies", () => {
  const balance = mapBalance({
    is_available: true,
    balance_infos: [
      { currency: "USD", total_balance: "15.00", granted_balance: "5.00", topped_up_balance: "10.00" },
      { currency: "CNY", total_balance: "110.00", granted_balance: "10.00", topped_up_balance: "100.00" },
    ],
  })
  assert.deepEqual(balance, {
    isAvailable: true,
    currency: "CNY",
    totalBalance: "110.00",
    grantedBalance: "10.00",
    toppedUpBalance: "100.00",
  })
})

test("mapBalance falls back to the first entry when no CNY entry exists", () => {
  const balance = mapBalance({
    is_available: false,
    balance_infos: [
      { currency: "USD", total_balance: "0.00", granted_balance: "0.00", topped_up_balance: "0.00" },
      { currency: "EUR", total_balance: "1.00", granted_balance: "1.00", topped_up_balance: "1.00" },
    ],
  })
  assert.equal(balance?.currency, "USD")
  assert.equal(balance?.isAvailable, false)
})

test("mapBalance returns undefined for a missing or non-boolean is_available", () => {
  const infos = [{ currency: "CNY", total_balance: "1", granted_balance: "1", topped_up_balance: "0" }]
  assert.equal(mapBalance({ balance_infos: infos }), undefined)
  assert.equal(mapBalance({ is_available: "true", balance_infos: infos }), undefined)
})

test("mapBalance returns undefined without a usable balance_infos list", () => {
  assert.equal(mapBalance({ is_available: true, balance_infos: [] }), undefined)
  assert.equal(mapBalance({ is_available: true, balance_infos: "CNY" }), undefined)
  assert.equal(mapBalance({ is_available: true }), undefined)
  assert.equal(mapBalance(null), undefined)
})

test("mapBalance returns undefined when a balance field is not a non-empty string", () => {
  const build = (total: unknown) => ({
    is_available: true,
    balance_infos: [{ currency: "CNY", total_balance: total, granted_balance: "1.00", topped_up_balance: "2.00" }],
  })
  assert.equal(mapBalance(build(110)), undefined)
  assert.equal(mapBalance(build("")), undefined)
  assert.equal(mapBalance(build(undefined)), undefined)
})

test("mapBalance returns undefined for an unsupported currency", () => {
  const balance = mapBalance({
    is_available: true,
    balance_infos: [{ currency: "EUR", total_balance: "1.00", granted_balance: "1.00", topped_up_balance: "0.00" }],
  })
  assert.equal(balance, undefined)
})

test("buildImageSearchBody builds text_to_image and image_to_image payloads accurately", () => {
  const t2i = buildImageSearchBody({ query: "DeepSeek poster", count: 5, extras: { localization: "1.2.3.4" } })
  assert.deepEqual(t2i, {
    type: "text_to_image",
    query: "DeepSeek poster",
    count: 5,
    localization: "1.2.3.4",
  })
  assert.equal("image" in t2i, false)
  assert.equal("need_content" in t2i, false)

  const i2iUrl = buildImageSearchBody({
    image: { url: "https://example.com/a.jpg", region: { x_min: 0.1, x_max: 0.9 } },
    query: "similar",
    count: 3,
    extras: { oriQuestion: "find similar" },
  })
  assert.deepEqual(i2iUrl, {
    type: "image_to_image",
    image: { url: "https://example.com/a.jpg", region: { x_min: 0.1, x_max: 0.9 } },
    query: "similar",
    count: 3,
    ori_question: "find similar",
  })

  const i2iBase64 = buildImageSearchBody({
    image: { base64: "AAAA" },
    query: "   ",
    count: 2,
  })
  assert.deepEqual(i2iBase64, {
    type: "image_to_image",
    image: { base64: "AAAA" },
    count: 2,
  })
  assert.equal("query" in i2iBase64, false)
})

test("validateImageRegion enforces [0, 1] bounds and ordering", () => {
  assert.deepEqual(validateImageRegion({ x_min: 0.1, y_min: 0.2, x_max: 0.8, y_max: 0.9 }, "en"), {
    ok: true,
    region: { x_min: 0.1, y_min: 0.2, x_max: 0.8, y_max: 0.9 },
  })
  assert.deepEqual(validateImageRegion({ x_min: 0.2 }, "en"), {
    ok: true,
    region: { x_min: 0.2 },
  })
  const invalidCases: unknown[] = [
    null,
    [],
    { x_min: -0.1 },
    { x_max: 1.1 },
    { x_min: 0.5, x_max: 0.5 },
    { y_min: 0.8, y_max: 0.2 },
    { x_min: "0.1" },
  ]
  for (const raw of invalidCases) {
    assert.equal(validateImageRegion(raw, "en").ok, false, `expected invalid for ${JSON.stringify(raw)}`)
  }
})

test("mapImageSearchResults handles nullable temp links, missing originurl, and drops content array", () => {
  const results = mapImageSearchResults({
    type: "text_to_image",
    results: [
      {
        url: "https://example.com/page",
        title: "Poster",
        snippet: "short",
        summary: "long summary",
        content: [{ type: "text", text: "SHOULD NOT LEAK" }],
        site_name: "Example",
        date: "2026-06-01T08:00:00+08:00",
        authority: 4,
        rerank_score: 2.1,
        image: {
          originurl: "https://img.example.com/p.png",
          image_alt: "alt text",
          url: "https://temp.deepseek.com/i/1",
          thumbnail_url: "https://temp.deepseek.com/t/1",
        },
      },
      {
        url: "https://example.com/page2",
        snippet: "fallback snippet",
        site_name: null,
        image: {
          image_alt: "",
          url: null,
          thumbnail_url: null,
        },
      },
    ],
  })
  assert.equal(results.length, 2)
  assert.equal(results[0]?.content, "long summary")
  assert.equal(results[0]?.siteName, "Example")
  assert.equal(results[0]?.authority, 4)
  assert.equal(results[0]?.image.originUrl, "https://img.example.com/p.png")
  assert.equal(results[0]?.image.imageAlt, "alt text")
  assert.equal(results[0]?.image.url, "https://temp.deepseek.com/i/1")
  assert.equal(results[0]?.image.thumbnailUrl, "https://temp.deepseek.com/t/1")

  assert.equal(results[1]?.content, "fallback snippet")
  assert.equal(results[1]?.siteName, undefined)
  assert.equal(results[1]?.image.originUrl, undefined)
  assert.equal(results[1]?.image.url, null)
  assert.equal(results[1]?.image.thumbnailUrl, null)
})

test("formatImageSearchResults renders structured markdown and expiry notice", () => {
  assert.equal(formatImageSearchResults([]), NO_IMAGE_RESULTS)
  const text = formatImageSearchResults(
    [
      {
        url: "https://example.com/page",
        title: "Poster",
        content: "Poster summary",
        siteName: "Example",
        time: { published: Date.parse("2026-06-01T00:00:00Z") },
        authority: 3,
        image: {
          originUrl: "https://img.example.com/p.png",
          imageAlt: "poster alt",
          url: "https://temp.example/full",
          thumbnailUrl: "https://temp.example/thumb",
        },
      },
    ],
    { attachedThumbnails: 1 },
  )
  assert.match(text, /## 1\. \[Poster\]\(https:\/\/example\.com\/page\) \[authoritative\]/)
  assert.match(text, /Site: Example/)
  assert.match(text, /Image \(7d temp link\): https:\/\/temp\.example\/full/)
  assert.match(text, /Thumbnail \(7d temp link\): https:\/\/temp\.example\/thumb/)
  assert.match(text, /Origin: https:\/\/img\.example\.com\/p\.png/)
  assert.match(text, /Alt: poster alt/)
  assert.match(text, /expire in 7 days/)
  assert.match(text, /Attached inline thumbnail preview\(s\) for the first 1/)

  const exact = formatImageSearchResults(
    [
      {
        url: "https://example.com/1",
        time: {},
        image: { imageAlt: "", url: null, thumbnailUrl: null },
      },
    ],
    { attachedIndices: [0, 2], skippedTextOnly: true },
  )
  assert.match(exact, /Attached inline preview\(s\) for result #1, #3\./)
  assert.match(exact, /skipped automatically because the active model does not declare image input support/)
})

test("modelSupportsImageInput and resolvePreviewCount protect text-only models while defaulting previews on", () => {
  assert.equal(DEFAULT_IMAGE_PREVIEW_COUNT, 3)
  assert.equal(MAX_PREVIEW_COUNT, 5)
  assert.equal(modelSupportsImageInput(["text", "image"]), "yes")
  assert.equal(modelSupportsImageInput(["image/png"]), "yes")
  assert.equal(modelSupportsImageInput(["text"]), "no")
  assert.equal(modelSupportsImageInput([]), "unknown")
  assert.equal(modelSupportsImageInput(undefined), "unknown")

  assert.deepEqual(resolvePreviewCount({ defaultCount: 3, modelImageSupport: "yes" }), {
    count: 3,
    skippedTextOnly: false,
  })
  assert.deepEqual(resolvePreviewCount({ defaultCount: 3, modelImageSupport: "unknown" }), {
    count: 3,
    skippedTextOnly: false,
  })
  assert.deepEqual(resolvePreviewCount({ defaultCount: 3, modelImageSupport: "no" }), {
    count: 0,
    skippedTextOnly: true,
  })
  assert.deepEqual(resolvePreviewCount({ explicit: 2, defaultCount: 3, modelImageSupport: "no" }), {
    count: 2,
    skippedTextOnly: false,
  })
  assert.deepEqual(resolvePreviewCount({ explicit: 0, defaultCount: 3, modelImageSupport: "yes" }), {
    count: 0,
    skippedTextOnly: false,
  })
  assert.deepEqual(resolvePreviewCount({ defaultCount: 0, modelImageSupport: "yes" }), {
    count: 0,
    skippedTextOnly: false,
  })
})

test("httpError maps image_search 400, 413, and 503 messages in all locales", () => {
  const riskBody = JSON.stringify({ error: { message: "Content Exists Risk" } })
  for (const lang of ["en", "zh-CN", "ja"] as const) {
    assert.match(httpError(400, riskBody, "image_search", lang).message, /Content Exists Risk/)
    assert.match(httpError(413, "", "image_search", lang).message, /48 MiB/)
    assert.match(httpError(503, "", "image_search", lang).message, /503/)
  }
})

test("fetchInlineThumbnails omits Authorization, falls back to full image URL, and backfills later results", async () => {
  const originalFetch = globalThis.fetch
  const pngBytes = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00,
    0x10, 0x00, 0x00, 0x00, 0x10,
  ])
  const seenAuth: Array<string | null> = []
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    seenAuth.push(headers.get("authorization"))
    const href = String(url)
    if (href.includes("thumb-1") || href.includes("full-1") || href.includes("thumb-2") || href.includes("full-2")) {
      return new Response("not found", { status: 404 })
    }
    if (href.includes("full-0") || href.includes("thumb-3")) {
      return new Response(pngBytes, { status: 200, headers: { "content-type": "application/octet-stream" } })
    }
    return new Response("not found", { status: 404 })
  }) as typeof fetch

  try {
    const thumbs = await fetchInlineThumbnails(
      [
        {
          // Thumbnail fails, falls back to image.url (full-0).
          url: "https://example.com/1",
          time: {},
          image: { imageAlt: "", url: "https://cdn.example/full-0", thumbnailUrl: "https://cdn.example/thumb-0" },
        },
        {
          // Both thumbnail and full URL fail -> backfilled from later results.
          url: "https://example.com/2",
          time: {},
          image: { imageAlt: "", url: "https://cdn.example/full-1", thumbnailUrl: "https://cdn.example/thumb-1" },
        },
        {
          url: "https://example.com/3",
          time: {},
          image: { imageAlt: "", url: "https://cdn.example/full-2", thumbnailUrl: "https://cdn.example/thumb-2" },
        },
        {
          url: "https://example.com/4",
          time: {},
          image: { imageAlt: "", url: null, thumbnailUrl: "https://cdn.example/thumb-3" },
        },
      ],
      2,
    )
    assert.equal(thumbs.length, 2)
    assert.deepEqual(
      thumbs.map((item) => item.index),
      [0, 3],
    )
    assert.equal(thumbs[0]?.mime, "image/png")
    assert.equal(thumbs[0]?.name, "result-1.png")
    assert.equal(thumbs[1]?.name, "result-4.png")
    assert.ok(thumbs[0]?.dataUrl.startsWith("data:image/png;base64,"))
    assert.ok(seenAuth.every((header) => header === null))
  } finally {
    globalThis.fetch = originalFetch
  }
})
