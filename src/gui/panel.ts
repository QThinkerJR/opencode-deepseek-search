// Desktop side-panel content: the same view model and copy as the TUI card
// (status-view.ts), built with the desktop declarative UI nodes instead of DOM.
import { t, type Key } from "../i18n/index.ts"
import type { BalanceStatus, Language, ResetPeriod, SearchStatus } from "../rpc.ts"
import { CURRENCY_SYMBOL, hasRecordedUsage, sidebarRows, type SidebarRows } from "../status-view.ts"
import { ui } from "./host.ts"

const API_KEYS_URL = "https://platform.deepseek.com/api_keys"

export interface PanelSnapshot {
  readonly status: SearchStatus | undefined
  readonly error: string | undefined
  readonly busy: boolean
  readonly resetOpen: boolean
  readonly language: Language
  readonly envCommand: string
  readonly onOpenKeys: () => void
  readonly onCopyEnv: () => void
  readonly onToggle: () => void
  /**
   * `force` re-probes the server's balance cache; only a user action (the
   * refresh button) may set it. The 10s poll timer calls it bare, so the
   * automatic path keeps sending `{}` and never bypasses the server TTL.
   */
  readonly onRefresh: (force?: boolean) => void
  readonly onResetToggle: () => void
  readonly onReset: (period: ResetPeriod) => void
  readonly onResetCancel: () => void
}

type Tone = SidebarRows["tone"]

/** Text-presentation symbols, never emoji. */
const GLYPH: Readonly<Record<Tone, string>> = { on: "●", off: "○", warn: "◐", error: "!", idle: "…" }

/** Semantic desktop tokens per state; the host resolves them for the theme. */
const TONE_COLOR: Readonly<Record<Tone, Color>> = {
  on: "status-success",
  off: "text-weak",
  warn: "status-warning",
  error: "status-danger",
  idle: "text-weak",
}

const LABEL_KEY: Readonly<Record<Tone, Key>> = {
  on: "panel.label.on", off: "panel.label.off",
  warn: "panel.label.warn", error: "panel.label.error", idle: "panel.label.idle",
}

const HELP_KEY: Readonly<Partial<Record<Tone, Key>>> = {
  on: "panel.help.on",
  off: "panel.help.off",
  warn: "panel.help.warn",
}

const ICON: Readonly<Record<Tone, IconName>> = {
  on: "arrow-undo-down", off: "globe", warn: "arrow-undo-down", error: "refresh", idle: "refresh",
}

/**
 * The period buttons carry the usage rows' localized scope labels, not full
 * "clear {scope}" phrases: the trigger and the danger dialog name the action,
 * and three complete phrases plus a cancel button cannot stay on one line in a
 * narrow panel in every language.
 */
const SCOPE_KEY: Readonly<Record<ResetPeriod, Key>> = {
  today: "usage.label.today",
  month: "usage.label.month",
  total: "usage.label.total",
}

const RESET_PERIODS: readonly ResetPeriod[] = ["today", "month", "total"]

/** The takeover switch sets the row's emphasis, and the reset trigger copies it. */
function actionVariant(tone: Tone): "contrast" | "neutral" {
  return tone === "off" || tone === "error" ? "contrast" : "neutral"
}

/** The product name is chrome; the state after ` · ` is the message. */
function headlineItems(title: string, accent: Color): UiRichItem[] {
  const at = title.indexOf(" · ")
  if (at < 0) return [{ text: title, color: accent }]
  return [
    { text: title.slice(0, at), color: "text-weak" },
    { text: " · ", color: "text-weak" },
    { text: title.slice(at + 3), color: accent },
  ]
}

/** `Today Search 3 · Fetch 5 · …` → its label and ` · ` chunks, so values wrap as whole stats. */
function splitLine(line: string): { readonly label: string; readonly chunks: readonly string[] } {
  const at = line.indexOf(" ")
  return at < 0 ? { label: line, chunks: [] } : { label: line.slice(0, at), chunks: line.slice(at + 1).split(" · ") }
}

/** The fix-it row: the env var name is an identifier, so give it the mono font. */
function helpItems(action: string): UiRichItem[] {
  const key = "DEEPSEEK_API_KEY"
  const at = action.indexOf(key)
  if (at < 0) return [action]
  return [action.slice(0, at), { text: key, mono: true }, action.slice(at + key.length)]
}

/**
 * The balance tooltip carries the granted/topped-up split, because those are the
 * two numbers behind the total. It is skipped when only one component is
 * non-zero: there it would just restate the total. The currency code rides
 * along only for USD, whose `$` needs no introduction.
 */
function balanceTip(balance: BalanceStatus, language: Language): string | undefined {
  const hasGranted = Number.parseFloat(balance.grantedBalance) > 0
  const hasTopped = Number.parseFloat(balance.toppedUpBalance) > 0
  if (!hasGranted || !hasTopped) return undefined
  const text = t(language, "balance.breakdown", { granted: balance.grantedBalance, topped: balance.toppedUpBalance })
  return balance.currency === "USD" ? `${text} (USD)` : text
}

/** Render `text` with code-font highlights for known config identifiers. */
function highlightIdentifiers(text: string): UiRichItem[] {
  const re = /(DEEPSEEK_API_KEY|options\.apiKey|opencode\.jsonc)/g
  const items: UiRichItem[] = []
  let last = 0
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) items.push(text.slice(last, match.index))
    items.push({ text: match[0], mono: true, color: "text-base" })
    last = match.index + match[0].length
  }
  if (last < text.length) items.push(text.slice(last))
  return items
}

function renderMissingKeyGuide(props: PanelSnapshot): UiNode {
  const language = props.language
  const step2Text = t(language, "guide.step2", { env: "DEEPSEEK_API_KEY", option: "options.apiKey" })
  return ui.frame(
    { fill: "surface-1", border: "border-weak", radius: 8, pad: 12, mt: 14, gap: 8 },
    [
      ui.text(t(language, "guide.title"), { size: 13, weight: 600, color: "text-strong", wrap: true }),
      ui.text(t(language, "guide.summary"), { size: 12, color: "text-weak", wrap: true }),
      ui.col({ gap: 6, mt: 2 }, [
        ui.rich(
          [
            t(language, "guide.step1"),
            {
              text: "platform.deepseek.com/api_keys",
              color: "text-interactive",
              underline: true,
              href: API_KEYS_URL,
            },
          ],
          { size: 12, color: "text-weak", wrap: true, onLink: () => props.onOpenKeys() },
        ),
        ui.rich(highlightIdentifiers(step2Text), { size: 12, color: "text-weak", wrap: true }),
        ui.frame(
          { fill: "bg-weak", border: "border-weak", radius: 6, px: 8, py: 6, scrollX: true },
          [ui.text(props.envCommand, { size: 11, mono: true, color: "text-base", wrap: true })],
        ),
        ui.text(t(language, "guide.step3"), { size: 12, color: "text-weak", wrap: true }),
      ]),
      ui.row({ gap: 8, wrap: true, align: "center", mt: 4 }, [
        ui.button({
          text: t(language, "guide.openKeys"),
          variant: "contrast",
          size: "small",
          shrink: false,
          onPress: () => props.onOpenKeys(),
        }),
        ui.button({
          text: t(language, "guide.copyEnv"),
          variant: "neutral",
          size: "small",
          shrink: false,
          onPress: () => props.onCopyEnv(),
        }),
        ui.button({
          text: t(language, "guide.recheck"),
          icon: "refresh",
          variant: "neutral",
          size: "small",
          shrink: false,
          disabled: props.busy,
          loading: props.busy,
          onPress: () => props.onRefresh(true),
        }),
      ]),
    ],
  )
}

function renderUsageTable(lines: readonly string[], language: Language, balance: BalanceStatus | undefined): UiNode[] {
  const nodes: UiNode[] = []
  nodes.push(ui.divider({ color: "border-weak", mt: 16 }))
  for (const line of lines) {
    const parts = splitLine(line)
    const label = parts.label
    const labelNode = ui.text(label, {
      size: 11,
      color: "text-weak",
      tracking: /^[\x20-\x7E]+$/.test(label) ? 0.8 : undefined,
      shrink: false,
    })
    if (parts.chunks.length === 0) {
      nodes.push(ui.row({ align: "center", py: 10 }, [labelNode]))
    } else {
      const chunks = ui.row(
        { gap: 10, wrap: true, justify: "end", align: "center", grow: 1, minW: 0 },
        parts.chunks.map((chunk) => {
          // A money chunk must never wrap apart from its digits, and it is
          // the only chunk that reads at full weight.
          const money = /^[¥$]/.test(chunk)
          return ui.text(chunk, {
            size: 13,
            mono: true,
            tabular: true,
            weight: money ? 500 : 400,
            color: money ? "text-strong" : "text-weak",
            wrap: true,
          })
        }),
      )
      nodes.push(ui.row({ gap: 12, align: "center", justify: "between", py: 10 }, [labelNode, chunks]))
    }
    nodes.push(ui.divider({ color: "border-weak" }))
  }

  if (balance !== undefined) {
    const label = t(language, "balance.label")
    const tip = balanceTip(balance, language)
    const amount = ui.text(`${CURRENCY_SYMBOL[balance.currency] ?? ""}${balance.totalBalance}`, {
      size: 14,
      mono: true,
      tabular: true,
      weight: 500,
      color: balance.isAvailable ? "text-strong" : "status-warning",
    })
    nodes.push(
      ui.row({ gap: 12, align: "center", justify: "between", pt: 10, pb: 4 }, [
        ui.text(label, {
          size: 11,
          color: "text-weak",
          tracking: /^[\x20-\x7E]+$/.test(label) ? 0.8 : undefined,
          shrink: false,
        }),
        tip !== undefined ? ui.tooltip({ side: "bottom" }, [amount, ui.text(tip)]) : amount,
      ]),
    )
    nodes.push(ui.divider({ color: "border-weak" }))
  }
  return nodes
}

export function renderPanel(props: PanelSnapshot): UiNode {
  const language = props.language
  const rows = sidebarRows({ status: props.status, error: props.error, maxColumns: Infinity, language })
  const tone = rows.tone
  const ink = TONE_COLOR[tone]

  const missingKey = props.status !== undefined && !props.status.hasKey
  const showUsage = props.status !== undefined && (!missingKey || hasRecordedUsage(props.status))

  /**
   * The account block mirrors the view model's own emit condition (enabled or
   * native mode with a key), so the usage table stops before the balance row.
   */
  const account = props.status?.balance
  const balance =
    !missingKey && account !== undefined && (tone === "on" || tone === "off") ? account : undefined

  const children: UiNode[] = []

  children.push(
    ui.row({ gap: 8, align: "start" }, [
      ui.text(GLYPH[tone], { size: 12, weight: 600, color: ink, w: 12, textAlign: "center", shrink: false }),
      ui.rich(headlineItems(rows.title, ink), { size: 13, weight: 600, grow: 1, minW: 0, wrap: true }),
      ui.tooltip({ side: "bottom" }, [
        ui.iconButton({
          icon: "refresh",
          label: t(language, "panel.tooltip.refresh"),
          size: "small",
          onPress: () => props.onRefresh(true),
        }),
        ui.text(t(language, "panel.tooltip.refresh")),
      ]),
    ]),
  )

  if (props.status === undefined) {
    if (rows.lines.length > 0) {
      children.push(ui.text(rows.lines[0] ?? "", { size: 12, color: "text-weak", mt: 14, wrap: true }))
    } else {
      children.push(
        ui.row({ gap: 8, align: "center", mt: 14 }, [
          ui.loader({ size: 16 }),
          ui.text(t(language, "panel.loading"), { size: 12, color: "text-weak", wrap: true, grow: 1, minW: 0 }),
        ]),
      )
    }
  } else if (missingKey) {
    children.push(renderMissingKeyGuide(props))
    if (showUsage) {
      children.push(...renderUsageTable(rows.lines, language, undefined))
    }
  } else {
    const lines = balance !== undefined ? rows.lines.slice(0, -1) : rows.lines
    children.push(...renderUsageTable(lines, language, balance))
  }

  if (!missingKey && !rows.clickable) {
    children.push(ui.rich(helpItems(rows.action), { size: 12, color: "text-weak", mt: 16, wrap: true }))
  }

  const actions: UiNode[] = []
  if (!missingKey && rows.clickable && tone !== "idle") {
    const helpKey = HELP_KEY[tone]
    actions.push(
      ui.button({
        text: t(language, LABEL_KEY[tone]),
        icon: ICON[tone],
        variant: actionVariant(tone),
        help: helpKey !== undefined ? t(language, helpKey) : undefined,
        helpSide: "bottom",
        disabled: props.busy,
        loading: props.busy,
        shrink: false,
        onPress: () => props.onToggle(),
      }),
    )
  }
  if (tone !== "idle" && (!missingKey || showUsage)) {
    actions.push(
      ui.button({
        text: t(language, "panel.reset"),
        icon: "trash",
        variant: missingKey ? "neutral" : actionVariant(tone),
        disabled: props.busy,
        shrink: false,
        onPress: () => props.onResetToggle(),
      }),
    )
  }
  if (actions.length > 0) {
    children.push(ui.row({ gap: 8, wrap: true, align: "center", mt: 18 }, actions))
  }

  if (props.resetOpen && tone !== "idle" && (!missingKey || showUsage)) {
    const resetButtons: UiNode[] = RESET_PERIODS.map((period) =>
      ui.button({
        text: t(language, SCOPE_KEY[period]),
        variant: "neutral",
        size: "small",
        grow: 1,
        shrink: false,
        disabled: props.busy,
        onPress: () => props.onReset(period),
      }),
    )
    resetButtons.push(
      ui.tooltip({ side: "top" }, [
        ui.iconButton({
          icon: "close",
          label: t(language, "panel.resetCancel"),
          size: "small",
          shrink: false,
          onPress: () => props.onResetCancel(),
        }),
        ui.text(t(language, "panel.resetCancel")),
      ]),
    )
    children.push(
      ui.row(
        { gap: 6, wrap: true, align: "center", mt: 8, role: "group", label: t(language, "panel.reset") },
        resetButtons,
      ),
    )
  }

  return ui.col(
    {
      w: "full",
      h: "full",
      px: 16,
      pt: 16,
      pb: 24,
      scrollY: true,
      gap: 0,
      role: "region",
      label: "DeepSeek",
    },
    children,
  )
}
