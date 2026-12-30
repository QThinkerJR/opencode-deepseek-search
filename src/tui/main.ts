// TUI half of the plugin: renders the DeepSeek status card in the session
// sidebar and toggles the search takeover through the shared RPC contract.
//
// No JSX and no build step: the card is a hand-written element tree built from
// `@opentui/solid`'s `createElement` / `setProp` / `insert`, so this file loads
// through Node's type stripping like the server half.

import { Plugin } from "@opencode/plugin/tui"
import { createElement, insert, setProp, type JSX } from "@opentui/solid"
import type { Renderable } from "@opentui/core"
import { createSignal } from "solid-js"
import {
  DeepSeekRpc,
  readModeResult,
  readResetResult,
  readStatus,
  type Language,
  type SearchStatus,
} from "../rpc.ts"
import { t } from "../i18n/index.ts"
import { hasRecordedUsage } from "../status-view.ts"
import { sidebarCard } from "./card.ts"

const REFRESH_MS = 10_000
const ERROR_MAX = 80
const API_KEYS_URL = "https://platform.deepseek.com/api_keys"
const CONFIG_SNIPPET = '"apiKey": "{env:DEEPSEEK_API_KEY}"'

function envSetupCommand(): string {
  const proc = (globalThis as { process?: { platform?: string } }).process
  if (proc?.platform === "win32") {
    return '[Environment]::SetEnvironmentVariable("DEEPSEEK_API_KEY", "sk-...", "User")'
  }
  return 'export DEEPSEEK_API_KEY="sk-..."'
}

export default Plugin.define({
  // Must match the server plugin id: slot keys and the RPC id derive from it.
  id: "deepseek-search",
  async setup(ctx) {
    const rpc = ctx.client.rpc(DeepSeekRpc)
    const [status, setStatus] = createSignal<SearchStatus | undefined>()
    const [error, setError] = createSignal<string | undefined>()

    const describeError = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, ERROR_MAX)

    // One language for every string this half renders. Before the first status
    // arrives there is nothing to read it from, so the first frame is English;
    // the reactive card and the host-re-run keymap factory pick up the real one
    // as soon as the server reports it.
    const language = (): Language => status()?.language ?? "en"

    // `status` takes a required first argument: plain JSON Schema degrades the
    // input type to `unknown`, and the host validates the payload against the
    // method's object schema, so an omitted input is rejected as invalid.
    //
    // `force` asks the server to re-probe the account balance instead of serving
    // the cache; only a user action may spend that request. The timer and the
    // `changed` event therefore send `{}` exactly — an older server rejects
    // unknown input properties, so a stray `force: false` would break it.
    async function refresh(force = false) {
      try {
        const next = readStatus(await rpc.status(force ? { force: true } : {}))
        if (next) {
          setStatus(next)
          setError(undefined)
        } else {
          setError(t(language(), "toast.statusMalformed"))
        }
      } catch (e) {
        setError(describeError(e))
      }
      ctx.renderer.requestRender()
    }

    async function applyMode(mode: "deepseek" | "native") {
      try {
        const result = readModeResult(await rpc.setMode({ mode }))
        if (!result) ctx.ui.toast.show({ message: t(language(), "toast.modeMalformed"), variant: "error" })
        else if (!result.ok) ctx.ui.toast.show({ message: result.message, variant: "error" })
      } catch (e) {
        ctx.ui.toast.show({ message: describeError(e), variant: "error" })
      } finally {
        // The `changed` event and the timer also refresh; doing it here keeps
        // the card correct even if event delivery is unavailable.
        await refresh()
      }
    }

    // Second-level picker for the reset entry. Picking a period in a menu is
    // already an explicit confirmation, so it clears immediately with no extra
    // prompt.
    async function resetStats() {
      const period = await ctx.ui.dialog.select<"today" | "month" | "total">({
        title: t(language(), "dialog.reset"),
        options: [
          {
            title: t(language(), "dialog.resetScope", { scope: t(language(), "usage.label.today") }),
            value: "today",
          },
          {
            title: t(language(), "dialog.resetScope", { scope: t(language(), "usage.label.month") }),
            value: "month",
          },
          {
            title: t(language(), "dialog.resetScope", { scope: t(language(), "usage.label.total") }),
            value: "total",
          },
        ],
      })
      // Esc / cancel: no period chosen, so nothing is cleared.
      if (period === undefined) return
      try {
        const result = readResetResult(await rpc.resetUsage({ period }))
        if (!result) ctx.ui.toast.show({ message: t(language(), "toast.resetMalformed"), variant: "error" })
        else if (!result.ok) ctx.ui.toast.show({ message: result.message, variant: "error" })
        else ctx.ui.toast.show({ message: result.message })
      } catch (e) {
        ctx.ui.toast.show({ message: describeError(e), variant: "error" })
      } finally {
        // Same double safety as applyMode: `changed` and the timer also refresh.
        await refresh()
      }
    }

    async function openKeyGuide() {
      await ctx.ui.dialog.alert({
        title: t(language(), "guide.title"),
        message: t(language(), "guide.dialogBody", {
          url: API_KEYS_URL,
          cmd: envSetupCommand(),
          configSnippet: CONFIG_SNIPPET,
        }),
      })
    }

    // The card labels the action it can really perform: switching the takeover
    // when a status is known, opening the setup guide when the key is missing,
    // or retrying the read when status failed. A retry is a user action, so it
    // refreshes the cached balance snapshot as well.
    function toggle() {
      const current = status()
      if (!current || error()) {
        void refresh(true)
        return
      }
      if (!current.hasKey) {
        void openKeyGuide()
        return
      }
      void applyMode(current.mode === "deepseek" ? "native" : "deepseek")
    }

    // Mouse row on the card is the primary switch; this menu is the fallback
    // entry point that always works (keymap command + `/deepseek-search` slash).
    async function openMenu() {
      const current = status()
      if (current && !current.hasKey) {
        const options: Array<{ title: string; value: "guide" | "refresh" | "reset"; description: string }> = [
          { title: t(language(), "dialog.guide"), value: "guide", description: t(language(), "dialog.guideDesc") },
          { title: t(language(), "dialog.refresh"), value: "refresh", description: t(language(), "dialog.refreshDesc") },
        ]
        if (hasRecordedUsage(current)) {
          options.push({
            title: t(language(), "dialog.reset"),
            value: "reset",
            description: t(language(), "dialog.resetDesc"),
          })
        }
        const choice = await ctx.ui.dialog.select<"guide" | "refresh" | "reset">({
          title: t(language(), "dialog.title"),
          options,
        })
        if (choice === "guide") await openKeyGuide()
        else if (choice === "refresh") await refresh(true)
        else if (choice === "reset") await resetStats()
        return
      }
      const choice = await ctx.ui.dialog.select<"deepseek" | "native" | "refresh" | "reset">({
        title: t(language(), "dialog.title"),
        options: [
          { title: t(language(), "dialog.enable"), value: "deepseek", description: t(language(), "dialog.enableDesc") },
          { title: t(language(), "dialog.disable"), value: "native", description: t(language(), "dialog.disableDesc") },
          { title: t(language(), "dialog.refresh"), value: "refresh", description: t(language(), "dialog.refreshDesc") },
          { title: t(language(), "dialog.reset"), value: "reset", description: t(language(), "dialog.resetDesc") },
        ],
        current: current?.mode,
      })
      if (choice === undefined) return
      // The dialog's refresh is an explicit "show me now", so it bypasses the
      // server's balance cache; enabling/disabling refreshes through applyMode.
      if (choice === "refresh") await refresh(true)
      else if (choice === "reset") await resetStats()
      else await applyMode(choice)
    }

    // The host calls `render` each time it mounts this slot, so it builds a
    // fresh root and lets `insert` own the reactive child that repaints the card
    // when the signals change. A root created once in setup cannot be mounted
    // by a second render call (the published plugins build per call too).
    // The sidebar's real column count decides whether the card can show the
    // wordy usage rows; the host only reports it after layout, so the first
    // render falls back to the model's own budget and this repaints on resize.
    const [width, setWidth] = createSignal(0)
    const disposeSlot = ctx.ui.slot({
      append: "sidebar.content",
      render: () => {
        // `createElement` is typed as the base class; the laid-out node is a
        // Renderable, whose `width` is what the card needs. One cast here.
        const root = createElement("box") as unknown as Renderable
        setProp(root, "width", "100%")
        setProp(root, "flexDirection", "column")
        setProp(root, "onSizeChange", () => setWidth(root.width))
        insert(root, () =>
          sidebarCard({
            status: status(),
            error: error(),
            language: language(),
            theme: ctx.theme,
            onToggle: toggle,
            onReset: () => void resetStats(),
            maxColumns: width(),
          }),
        )
        // `render` is declared to return JSX.Element while the tree here is a
        // hand-built renderable: cast once, at the single boundary.
        return root as unknown as JSX.Element
      },
    })

    ctx.keymap.layer(() => ({
      // `mode: "global"` is the documented shape for slash/palette commands: a
      // layer without a mode is bound to the "base" input mode, and the slash
      // popup and the palette each switch to their own mode, excluding base
      // commands from exactly those lists.
      mode: "global",
      commands: [
        {
          id: "deepseek-search.toggle",
          title: t(language(), "command.toggle"),
          slash: { name: "deepseek-search" },
          palette: true,
          run: () => void openMenu(),
        },
      ],
    }))

    // `changed` is the primary refresh path; the timer is the fallback because
    // cross-half event delivery cannot be verified inside this repository.
    const off = rpc.events.on("changed", () => void refresh())
    const timer = setInterval(() => void refresh(), REFRESH_MS)
    void refresh()

    return () => {
      disposeSlot()
      off()
      clearInterval(timer)
    }
  },
})
