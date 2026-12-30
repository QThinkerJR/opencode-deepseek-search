// Pure view model for the sidebar card. No renderer, no runtime dependency:
// the card and the tests both derive their text from here.
import { format, pack, t } from "./i18n/index.ts"
import type { BalanceStatus, SearchStatus, UsageCounts, Language } from "./rpc.ts"

export interface SidebarInput {
  readonly status: SearchStatus | undefined
  /** The last read failure, if any; undefined while the first read is in flight. */
  readonly error?: string | undefined
  /**
   * Columns one row may occupy. Defaults to the narrow sidebar budget; a host
   * that has measured its width may pass it, and the desktop panel passes
   * `Infinity` because it has room for the verbose copy.
   */
  readonly maxColumns?: number
  /** Resolved by the server and carried in `status`; both sidebars read it there. */
  readonly language: Language
}

export interface SidebarRows {
  /** State headline, e.g. `已启用`; the full name only survives on wide surfaces. */
  readonly title: string
  /**
   * Whether the title row starts with the tone glyph. False only when even the
   * state alone cannot share the row with the action.
   */
  readonly glyph: boolean
  /**
   * Clickable label including its hit-area brackets, e.g. `[停用]`. A state
   * without an action carries its fix copy here instead, where the desktop
   * panel reads it; the terminal renders that copy as `hint`.
   */
  readonly action: string
  /**
   * Whether the action and the reset must take a row of their own under the
   * title. True only when the title row cannot hold the pair: shortening the
   * title is the worse trade, because the full wording is what the user asked
   * for.
   */
  readonly actionBelow: boolean
  /**
   * The second clickable label, brackets included, e.g. `[重置]`. It sits right
   * beside the primary action and shares its row, so clearing the ledger never
   * needs the menu. Undefined only where `action` is not a real action either
   * (the missing-key hint): a state whose click can change something always
   * offers both.
   */
  readonly resetAction: string | undefined
  /** Non-interactive fix row under the title; only states without an action have one. */
  readonly hint: string | undefined
  /** Whether clicks on `action` and `resetAction` really perform them (some states have none). */
  readonly clickable: boolean
  /**
   * Body rows: the three usage rows (or the single collapsed usage row when
   * not even the shortest fits), or the short error reason, then the optional
   * balance row last. A row starting with `!` is an unavailable balance; the
   * marker is a color directive for the renderer and never part of the copy.
   */
  readonly lines: readonly string[]
  /** Drives the state color in card.ts. */
  readonly tone: "on" | "off" | "warn" | "error" | "idle"
  /** Optional hint for specialized renderers such as empty-state onboarding. */
  readonly kind?: "missingKeyEmpty" | "missingKeyWithUsage"
}

// The product name in the headline: the user's wording, case included.
const NAME = "DeepSeek search/fetch"
// The narrowest headline that still identifies the card; used when the product
// name above would cost the row too much space.
const SHORT_NAME = "DeepSeek"
// The card renders a glyph and a space before the title.
const TITLE_GLYPH_COLUMNS = 2
// Minimum space between the title and the action pair so they never touch.
const TITLE_ACTION_GAP = 1
// Space between the two actions when they share a row; the model and the card
// both use it, so the drawn width matches the fitted width exactly.
export const ACTION_GAP = 1
// One card row of the narrowest surface, host padding already subtracted. Also
// the fallback budget before the host has reported a measured width.
export const DEFAULT_COLUMNS = 24

const PERIODS = ["today", "month", "total"] as const
type Period = (typeof PERIODS)[number]
const LABEL_KEY = {
  today: "usage.label.today",
  month: "usage.label.month",
  total: "usage.label.total",
} as const

type Counts = NonNullable<SearchStatus["counts"]>

/** Terminal columns of one code point; only CJK-style wide ranges matter here. */
function columns(char: string): number {
  const cp = char.codePointAt(0) ?? 0
  if (cp === 0) return 0
  if (
    (cp >= 0x1100 && cp <= 0x115f) || // Hangul Jamo
    (cp >= 0x2e80 && cp <= 0xa4cf) || // CJK radicals … Yi
    (cp >= 0xac00 && cp <= 0xd7a3) || // Hangul syllables
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK compatibility ideographs
    (cp >= 0xfe10 && cp <= 0xfe19) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) || // Fullwidth forms
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f300 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  ) {
    return 2
  }
  return 1
}

/** Terminal columns of a string: the measure every card row must fit. */
export function textColumns(text: string): number {
  let total = 0
  for (const char of text) total += columns(char)
  return total
}

/** Clip to the budget with a single ellipsis; used only as a last resort. */
function clip(text: string, maxColumns: number): string {
  if (maxColumns < 1) return ""
  if (textColumns(text) <= maxColumns) return text
  let out = ""
  let used = 0
  for (const char of text) {
    const width = columns(char)
    if (used + width > maxColumns - 1) return `${out}…`
    out += char
    used += width
  }
  return out
}

/** One short body line: collapse whitespace, then clip to the available columns. */
function shortMessage(message: string, maxColumns: number, language: Language): string {
  const text = message.replace(/\s+/g, " ").trim()
  return clip(text || t(language, "state.failed"), maxColumns)
}

/** Micro-currency as `¥0.015`: three decimals, trailing zeros trimmed to cents. */
function money(costMicro: number): string {
  const value = Number.isFinite(costMicro) && costMicro > 0 ? costMicro / 1_000_000 : 0
  let text = value.toFixed(3)
  // `0.040` → `0.04`, `0.015` unchanged; keep two decimals so amounts stay currency-shaped.
  while (text.endsWith("0") && text.length > 4) text = text.slice(0, -1)
  return `¥${text}`
}

interface UsageLayout {
  readonly search: number
  readonly fetch: number
  readonly cost: number
}

function totalSearchCount(row: UsageCounts): number {
  return row.search + (row.imageSearch ?? 0)
}

/** True when the ledger has recorded at least one call (or when an older server sends no counts). */
export function hasRecordedUsage(status: SearchStatus | undefined): boolean {
  if (!status) return false
  if (!status.counts) return true
  const total = status.counts.total
  return total.search + (total.imageSearch ?? 0) + total.fetch + total.empty + total.failed > 0
}

/**
 * Column widths shared by the three usage rows. Counting digits is enough:
 * every count is a non-negative integer, so its width is its digit count. The
 * amount is padded too, so all three rows end on the same column.
 */
function usageLayout(counts: Counts): UsageLayout {
  const rows = PERIODS.map((period) => counts[period])
  return {
    search: Math.max(...rows.map((row) => String(totalSearchCount(row)).length)),
    fetch: Math.max(...rows.map((row) => String(row.fetch).length)),
    cost: Math.max(...rows.map((row) => money(row.costMicro).length)),
  }
}

/**
 * One usage row, e.g. `今日  Search 0  Fetch 3  ¥0.015` when the surface is
 * wide, otherwise shorter forms down to the amount or the search count alone.
 * The ladder is per language: each locale owns the shapes that read well at its
 * widths, so no language is squeezed into another one's budget. Counts are
 * right-aligned in their shared width and every row picks the same form, so the
 * three rows read as a table. `undefined` means not even the shortest rung fits;
 * the caller then collapses the three rows instead of emitting blanks.
 */
function compactUsageRow(
  period: Period,
  counts: UsageCounts,
  layout: UsageLayout,
  maxColumns: number,
  language: Language,
): string | undefined {
  const label = t(language, LABEL_KEY[period])
  const search = String(totalSearchCount(counts)).padStart(layout.search, " ")
  const fetch = String(counts.fetch).padStart(layout.fetch, " ")
  const cost = money(counts.costMicro).padStart(layout.cost, " ")
  const params = { label, search, fetch, cost }
  const forms = pack(language).usageForms
  // Each candidate is a complete row, so nothing is ever left dangling and no
  // number is ever cut from its unit.
  for (const form of forms.slice(0, -1)) {
    const row = format(form, params)
    if (textColumns(row) <= maxColumns) return row
  }
  // The amount alone outranks the ladder's last rung, a lone search count: money
  // is what this card is for, and a single counter is not. The row is composed
  // here because it carries no count, so it is not a locale ladder entry — the
  // label still comes from the locale table.
  const amountRow = `${label} ${cost}`
  if (textColumns(amountRow) <= maxColumns) return amountRow
  const narrowest = forms[forms.length - 1]
  if (narrowest !== undefined) {
    const row = format(narrowest, params)
    if (textColumns(row) <= maxColumns) return row
  }
  return undefined
}

/**
 * Below the shortest rung no usage row can carry a number, so the three rows
 * become one that still does: the total cost first (the number this card is
 * opened for), then the total search count, then the bare amount, which fits
 * the card floor on its own. A label with no number behind it is a row of noise
 * and is never emitted.
 */
function collapseUsageRow(counts: UsageCounts, layout: UsageLayout, maxColumns: number, language: Language): string {
  const label = t(language, LABEL_KEY.total)
  const cost = money(counts.costMicro)
  const candidates = [
    `${label} ${cost.padStart(layout.cost, " ")}`,
    `${label} ${String(totalSearchCount(counts)).padStart(layout.search, " ")}S`,
    cost,
  ]
  for (const row of candidates) {
    if (textColumns(row) <= maxColumns) return row
  }
  // Nothing unclipped fits: only a clipped amount is left, and it still shows a
  // digit as far as the columns allow.
  return clip(cost, maxColumns)
}

function usageLines(status: SearchStatus, maxColumns: number, language: Language): readonly string[] {
  // The desktop panel lays the original verbose copy out as ` · ` chunks of its
  // own table; only the terminal needs the compact form.
  if (maxColumns === Number.POSITIVE_INFINITY) {
    return [
      `${t(language, "usage.label.today")} ${status.today}`,
      `${t(language, "usage.label.month")} ${status.month}`,
      `${t(language, "usage.label.total")} ${status.total}`,
    ]
  }
  const counts = status.counts
  if (counts) {
    const layout = usageLayout(counts)
    const rows: string[] = []
    for (const period of PERIODS) {
      const row = compactUsageRow(period, counts[period], layout, maxColumns, language)
      // All three rows share their padded widths, so they either all fit or none
      // does; the first miss is enough to collapse rather than half a table.
      if (row === undefined) return [collapseUsageRow(counts.total, layout, maxColumns, language)]
      rows.push(row)
    }
    return rows
  }
  return PERIODS.map((period) => legacyUsageRow(period, status[period], maxColumns, language))
}

// The server normalizes `currency` to one of these codes, so the symbol is a
// lookup rather than a formatting library. An unknown code contributes nothing
// instead of a wrong symbol. The desktop panel reuses it for its account block.
export const CURRENCY_SYMBOL: Readonly<Record<string, string>> = { CNY: "¥", USD: "$" }

/**
 * The account-balance row, or `undefined` when it does not fit. The amount is
 * the server's string verbatim (`110.00`), never re-rounded: DeepSeek's account
 * balance is authoritative and this row only mirrors it.
 *
 * `!` marks an unavailable balance and costs one column; it is the only marker,
 * so the renderer can turn it into a color and every other consumer keeps a
 * plain string. The row is never compressed into another one: below its width it
 * is dropped, because half an amount is worse than no amount.
 */
function balanceRow(balance: BalanceStatus, maxColumns: number, language: Language): string | undefined {
  const marker = balance.isAvailable ? "" : "!"
  const amount = `${CURRENCY_SYMBOL[balance.currency] ?? ""}${balance.totalBalance}`
  for (const form of pack(language).balanceForms) {
    const row = `${marker}${format(form, { amount })}`
    if (textColumns(row) <= maxColumns) return row
  }
  return undefined
}

/**
 * An older server only sends pre-formatted strings, and those are always the
 * Chinese ones this plugin used to send: the filter below is deliberately
 * Chinese-only and stays correct while the UI language changes. Keep the full
 * string when it fits, otherwise drop its trailing segments whole: the amount
 * and the diagnostic counters go first, then the fetch count.
 */
function legacyUsageRow(period: Period, text: string, maxColumns: number, language: Language): string {
  const label = t(language, LABEL_KEY[period])
  const full = `${label} ${text}`
  if (textColumns(full) <= maxColumns) return full
  const stats = text.split(" · ").filter((part) => !part.startsWith("¥") && !part.startsWith("空/失"))
  const candidates = [
    `${label} ${stats.join("  ")}`.trimEnd(),
    `${label} ${stats[0] ?? ""}`.trimEnd(),
    label,
  ]
  for (const row of candidates) {
    if (textColumns(row) <= maxColumns) return row
  }
  return clip(label, maxColumns)
}

/**
 * The clickable label, always bracketed: a bare two-character verb is an easy
 * target to miss. At pathological widths the verb is clipped but the brackets
 * stay, so the hit area never turns into plain text.
 */
function fitAction(verb: string, maxColumns: number): string {
  const label = `[${verb}]`
  if (maxColumns === Number.POSITIVE_INFINITY || textColumns(label) <= maxColumns) return label
  const inner = maxColumns - 2
  return inner >= 1 ? `[${clip(verb, inner)}]` : clip(label, maxColumns)
}

interface ActionPair {
  readonly action: string
  readonly resetAction: string
  /** Columns both labels occupy side by side, the gap between them included. */
  readonly columns: number
}

/**
 * The primary action and the reset as one row unit, fitted before the title
 * asks for its columns: that is what keeps the reset from ever being squeezed
 * out on its own. Both labels keep their wording while the pair fits; below
 * that the row is split into two bracketed hit areas, primary first because it
 * stays the everyday click. At four columns or fewer the reset has to
 * disappear, and a card that narrow can no longer show a state word either.
 */
function fitActions(primary: string, reset: string, maxColumns: number): ActionPair {
  const primaryLabel = `[${primary}]`
  const resetLabel = `[${reset}]`
  const pair = (action: string, resetAction: string): ActionPair => ({
    action,
    resetAction,
    columns: textColumns(action) + (resetAction === "" ? 0 : ACTION_GAP + textColumns(resetAction)),
  })
  if (maxColumns === Number.POSITIVE_INFINITY) return pair(primaryLabel, resetLabel)
  if (textColumns(primaryLabel) + ACTION_GAP + textColumns(resetLabel) <= maxColumns) {
    return pair(primaryLabel, resetLabel)
  }
  // Both halves keep a bracket floor, so each stays a target; the primary takes
  // the larger half when the split leaves one.
  const fair = Math.max(3, maxColumns - ACTION_GAP - 3)
  const action = fitAction(primary, Math.min(maxColumns, fair))
  const remaining = maxColumns - textColumns(action) - ACTION_GAP
  return pair(action, remaining >= 1 ? fitAction(reset, remaining) : "")
}

interface TitleFit {
  readonly title: string
  readonly glyph: boolean
  /** The pair takes its own row, right-aligned, instead of sharing this one. */
  readonly actionBelow: boolean
}

/**
 * The headline and where the action pair goes. The wording is the user's, so
 * it is only shortened once no placement can hold it: first the title and the
 * pair share a row (the preferred layout), then the pair moves to a row of its
 * own and the title keeps the full width, and only then do the product name
 * and the wordy state shrink. Within one wording the glyph is the first thing
 * to go, because it costs two columns and the state word is right beside it.
 *
 * `allowActionBelow` is false on a card whose body is already full: giving the
 * pair its own row would push the card past its height budget, so the title
 * shrinks instead — the actions always win, because they are the only controls.
 */
function fitTitle(
  state: string,
  shortState: string,
  maxColumns: number,
  actionColumns: number | undefined,
  allowActionBelow = true,
): TitleFit {
  const budget = (glyph: boolean, actionBelow: boolean): number => {
    if (maxColumns === Number.POSITIVE_INFINITY) return Number.POSITIVE_INFINITY
    const prefix = glyph ? TITLE_GLYPH_COLUMNS : 0
    const tail = actionColumns === undefined || actionBelow ? 0 : actionColumns + TITLE_ACTION_GAP
    return Math.max(0, maxColumns - prefix - tail)
  }
  const candidates = [
    `${NAME} · ${state}`,
    `${SHORT_NAME} · ${state}`,
    `${SHORT_NAME} · ${shortState}`,
    state,
    shortState,
  ]
  // Inline first, then the action below it; a wording is never traded for a
  // shorter one that happens to fit inline, because the wording is the point.
  const placements = actionColumns === undefined || !allowActionBelow ? [false] : [false, true]
  for (const candidate of candidates) {
    for (const actionBelow of placements) {
      for (const glyph of [true, false]) {
        if (textColumns(candidate) <= budget(glyph, actionBelow)) {
          return { title: candidate, glyph, actionBelow }
        }
      }
    }
  }
  // Nothing fits whole at a pathological width: clip the state and give the
  // action its own row so the hit area never disappears — unless the body has
  // already spent that row, in which case the clipped title shares the width.
  const actionBelow = allowActionBelow && actionColumns !== undefined
  return { title: clip(shortState, budget(false, actionBelow)), glyph: false, actionBelow }
}

/** The fix hint for a missing key; it gets its own row because no click can fix it. */
function fitHint(maxColumns: number, language: Language): string {
  const forms = pack(language).hintForms
  if (maxColumns === Number.POSITIVE_INFINITY) return forms[0] ?? ""
  for (const form of forms) {
    if (textColumns(form) <= maxColumns) return form
  }
  return clip(forms[forms.length - 1] ?? "", maxColumns)
}

interface ActionRows extends TitleFit {
  readonly action: string
  readonly resetAction: string
}

/**
 * Fit the pair first: the title can only use the columns it leaves over. The
 * pair can only eat the whole row when the body has spent the second header
 * row; even then the title keeps one column, because a card that opens with two
 * buttons no longer says whether the takeover is on.
 */
function actionRows(
  state: string,
  shortState: string,
  primary: string,
  reset: string,
  maxColumns: number,
  allowActionBelow = true,
): ActionRows {
  const pair = fitActions(primary, reset, maxColumns)
  const fit = fitTitle(state, shortState, maxColumns, pair.columns, allowActionBelow)
  if (fit.actionBelow || fit.title !== "") return { ...fit, action: pair.action, resetAction: pair.resetAction }
  const trimmed = fitActions(primary, reset, maxColumns - TITLE_ACTION_GAP - 1)
  return {
    ...fitTitle(state, shortState, maxColumns, trimmed.columns, allowActionBelow),
    action: trimmed.action,
    resetAction: trimmed.resetAction,
  }
}

/** Fit a single action button (used by the empty-state setup guide). */
function singleActionRows(
  state: string,
  shortState: string,
  primary: string,
  maxColumns: number,
  allowActionBelow = true,
): ActionRows {
  const action = fitAction(primary, maxColumns)
  const fit = fitTitle(state, shortState, maxColumns, textColumns(action), allowActionBelow)
  if (fit.actionBelow || fit.title !== "") return { ...fit, action, resetAction: "" }
  const trimmed = fitAction(primary, Math.max(1, maxColumns - TITLE_ACTION_GAP - 1))
  return {
    ...fitTitle(state, shortState, maxColumns, textColumns(trimmed), allowActionBelow),
    action: trimmed,
    resetAction: "",
  }
}

/** Fit the three onboarding lines for the empty-state missing-key card. */
function fitGuideLines(maxColumns: number, language: Language): readonly string[] {
  const ladders = pack(language).emptyKeyGuideLines
  if (maxColumns === Number.POSITIVE_INFINITY) return ladders.map((ladder) => ladder[0] ?? "")
  return ladders.map((ladder) => {
    for (const form of ladder) {
      if (textColumns(form) <= maxColumns) return form
    }
    return clip(ladder[ladder.length - 1] ?? "", maxColumns)
  })
}

export function sidebarRows(input: SidebarInput): SidebarRows {
  const { status, error, language } = input
  const maxColumns = input.maxColumns ?? DEFAULT_COLUMNS
  // Every state that offers a click offers both actions; only the empty-state
  // setup guide omits reset because there are no recorded counters to clear.
  const reset = t(language, "action.reset")
  const usage = status === undefined ? [] : usageLines(status, maxColumns, language)
  // Only the two states that really point at the account show it: an enabled
  // takeover or an explicit native mode with a configured key.
  const balance =
    status !== undefined &&
    status.hasKey &&
    ((status.patched && status.hasKey) || status.mode === "native") &&
    status.balance !== undefined
      ? balanceRow(status.balance, maxColumns, language)
      : undefined
  // The balance row closes the body: the three usage rows read as the receipt
  // (what this machine spent) and the account truth lands under them (what is
  // left to spend). It still costs one body row, so the header must keep the
  // action pair inline to stay within five rows.
  const lines = balance === undefined ? usage : [...usage, balance]
  const allowActionBelow = balance === undefined

  // No status yet: the body has no numbers to show, only the reason (or that
  // the first read is still in flight).
  if (status === undefined) {
    const retry = t(language, "action.retry")
    return error === undefined || error.trim() === ""
      ? {
          ...actionRows(t(language, "state.loading"), t(language, "state.loadingShort"), retry, reset, maxColumns),
          hint: undefined,
          clickable: true,
          lines,
          tone: "idle",
        }
      : {
          ...actionRows(t(language, "state.failed"), t(language, "state.failedShort"), retry, reset, maxColumns),
          hint: undefined,
          clickable: true,
          lines: [shortMessage(error, maxColumns, language)],
          tone: "error",
        }
  }

  // Always surface friendly API-key onboarding first, regardless of mode.
  if (!status.hasKey) {
    const guide = t(language, "action.guide")
    if (!hasRecordedUsage(status)) {
      const fitted = singleActionRows(
        t(language, "state.missingKey"),
        t(language, "state.missingKeyShort"),
        guide,
        maxColumns,
        true,
      )
      return {
        ...fitted,
        resetAction: undefined,
        hint: undefined,
        clickable: true,
        lines: fitGuideLines(maxColumns, language),
        tone: "warn",
        kind: "missingKeyEmpty",
      }
    }
    const hint = fitHint(maxColumns, language)
    // Title + hint + 3 usage rows already consume 5 rows, so keep actions inline.
    return {
      ...actionRows(
        t(language, "state.missingKey"),
        t(language, "state.missingKeyShort"),
        guide,
        reset,
        maxColumns,
        false,
      ),
      hint,
      clickable: true,
      lines: usage,
      tone: "warn",
      kind: "missingKeyWithUsage",
    }
  }

  if (status.patched && status.hasKey) {
    return {
      ...actionRows(
        t(language, "state.enabled"),
        t(language, "state.enabledShort"),
        t(language, "action.disable"),
        reset,
        maxColumns,
        allowActionBelow,
      ),
      hint: undefined,
      clickable: true,
      lines,
      tone: "on",
    }
  }
  if (!status.patched && status.mode === "deepseek") {
    // DeepSeek was requested but the built-in tool was not found: nothing is
    // actually taken over, so the only honest action is to release the mode.
    return {
      ...actionRows(
        t(language, "state.unpatched"),
        t(language, "state.unpatchedShort"),
        t(language, "action.release"),
        reset,
        maxColumns,
        allowActionBelow,
      ),
      hint: undefined,
      clickable: true,
      lines,
      tone: "warn",
    }
  }
  return {
    ...actionRows(
      t(language, "state.disabled"),
      t(language, "state.disabledShort"),
      t(language, "action.enable"),
      reset,
      maxColumns,
      allowActionBelow,
    ),
    hint: undefined,
    clickable: true,
    lines,
    tone: "off",
  }
}
