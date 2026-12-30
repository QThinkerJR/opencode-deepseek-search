// Real-API smoke test. Skipped automatically when DEEPSEEK_API_KEY is absent.
//
//   node --experimental-strip-types scripts/smoke.ts

import {
  deepseekBalance,
  deepseekFetch,
  deepseekImageSearch,
  deepseekSearch,
  validateUrl,
} from "../src/deepseek.ts"
import { inspectImageBytes } from "../src/image.ts"

const key = process.env.DEEPSEEK_API_KEY?.trim()

if (!key) {
  console.log("SKIP: DEEPSEEK_API_KEY is not set. Smoke test needs a real key.")
  process.exit(0)
}

let failures = 0
const step = async (name: string, run: () => Promise<string>) => {
  const started = Date.now()
  try {
    console.log(`ok   ${name} (${Date.now() - started}ms): ${await run()}`)
  } catch (error) {
    failures++
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

await step("search returns results honouring count", async () => {
  const results = await deepseekSearch("DeepSeek 官方文档", key, 3, "en")
  if (results.length === 0) throw new Error("empty results")
  if (results.length > 3) throw new Error(`count=3 returned ${results.length} results`)
  const first = results[0]
  if (!first?.url) throw new Error("first result has no url")
  // `content` is the model-oriented summary (never full page text), so it is
  // bounded but not tiny.
  if (first.content !== undefined && first.content.length > 4000) throw new Error("search content looks like page text")
  return `${results.length} results, first: ${first.url}`
})

await step("search with a nonsense query still returns a well-formed array", async () => {
  const results = await deepseekSearch("zzzz-no-such-topic-opencode-deepseek-smoke", key, 3, "en")
  if (!Array.isArray(results)) throw new Error("not an array")
  return `${results.length} results`
})

await step("fetch returns markdown", async () => {
  const result = await deepseekFetch("https://example.com", key, 5000, "en")
  if (result.empty) throw new Error("empty content")
  if (!result.markdown.includes("https://example.com")) throw new Error("markdown missing source url")
  return `${result.chars} chars`
})

await step("fetch truncates long pages", async () => {
  const result = await deepseekFetch("https://example.com", key, 20, "en")
  if (!result.truncated) throw new Error("expected truncation at 20 chars")
  if (!result.markdown.includes("[DeepSeek Fetch truncated]")) throw new Error("missing truncation notice")
  return "truncation notice present"
})

await step("invalid url is rejected before the request", async () => {
  if (validateUrl("ftp://example.com", "en") === undefined) throw new Error("ftp url accepted")
  return "rejected"
})

await step("balance returns account info", async () => {
  const balance = await deepseekBalance(key, "en")
  if (typeof balance.totalBalance !== "string" || balance.totalBalance.length === 0)
    throw new Error("totalBalance is not a non-empty string")
  if (balance.currency !== "CNY" && balance.currency !== "USD")
    throw new Error(`unexpected currency ${balance.currency}`)
  return `${balance.isAvailable ? "available" : "unavailable"} ${balance.totalBalance} ${balance.currency}`
})

await step("image search text_to_image returns structured image results", async () => {
  const results = await deepseekImageSearch({ query: "DeepSeek logo", count: 2 }, key, "en")
  if (results.length === 0) throw new Error("empty image results")
  if (results.length > 2) throw new Error(`count=2 returned ${results.length} results`)
  const first = results[0]
  if (!first?.url) throw new Error("first image result missing source page url")
  if (!first.image.url && !first.image.thumbnailUrl && !first.image.originUrl)
    throw new Error("first image result missing all image urls")
  return `${results.length} results, first alt="${first.image.imageAlt}"`
})

await step("image search image_to_image accepts official URL and region crop", async () => {
  const results = await deepseekImageSearch(
    {
      image: {
        url: "https://api-docs.deepseek.com/img/chatbot_response_blocks_cn.webp",
        region: { x_min: 0.15, y_min: 0.1, x_max: 0.85, y_max: 0.9 },
      },
      query: "interface diagram",
      count: 2,
    },
    key,
    "en",
  )
  if (!Array.isArray(results)) throw new Error("not an array")
  return `${results.length} results`
})

await step("local image header inspector validates minimal 16x16 PNG bytes", async () => {
  const png = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00,
    0x10, 0x00, 0x00, 0x00, 0x10, 0x08, 0x02, 0x00, 0x00, 0x00,
  ])
  const check = inspectImageBytes(new Uint8Array(png))
  if (!check.ok || check.info.mime !== "image/png" || check.info.width !== 16 || check.info.height !== 16)
    throw new Error(`unexpected inspection result: ${JSON.stringify(check)}`)
  return `${check.info.mime} ${check.info.width}x${check.info.height}`
})

console.log(failures === 0 ? "SMOKE OK" : `SMOKE FAILED (${failures})`)
process.exit(failures === 0 ? 0 : 1)
