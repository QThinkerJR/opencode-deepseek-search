// Desktop half of the plugin: a DeepSeek tab in a session's side region, plus a
// command that opens it.
//
// It reaches the server half only through the shared RPC contract, so the
// numbers and the switch match the TUI sidebar. The host loads it from the
// prebuilt CommonJS bundle `gui-experimental.cjs` (see vite.config.ts).

import {
  Command,
  MenuItem,
  Panel,
  Plugin,
  type PanelTab,
  type SessionPanelMenuItem,
} from "@opencode/plugin/gui"
import { createSignal } from "solid-js"
import { t } from "../i18n/index.ts"
import { DeepSeekRpc, readModeResult, readResetResult, readStatus, type ResetPeriod, type SearchStatus } from "../rpc.ts"
import { DeepSeekPanel } from "./panel.tsx"

// `Panel.list` must return the same tab object while it is unchanged: a new
// object renders the tab label again.
const TAB: PanelTab = { id: "main", title: "DeepSeek" }

const ERROR_MAX = 80

export default Plugin.define({
  setup(ctx) {
    const rpc = ctx.client.rpc(DeepSeekRpc)
    const [status, setStatus] = createSignal<SearchStatus | undefined>()
    const [error, setError] = createSignal<string | undefined>()
    const [busy, setBusy] = createSignal(false)

    // The desktop side has no forced locale: the server resolves the language
    // and carries it in `status`, so every label follows that signal.
    const language = () => status()?.language ?? "en"

    const describeError = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, ERROR_MAX)

    // `status` takes a required first argument: plain JSON Schema degrades the
    // input type to `unknown`, and the host validates the payload against the
    // method's object schema, so an omitted input is rejected as invalid.
    //
    // `force` asks the server to re-probe the account balance instead of serving
    // the cache; only the panel's refresh button spends that request. The
    // `changed` event sends `{}` exactly — an older server rejects unknown input
    // properties, so a stray `force: false` would break it.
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
    }

    async function applyMode(next: "deepseek" | "native") {
      setBusy(true)
      try {
        const result = readModeResult(await rpc.setMode({ mode: next }))
        if (!result) ctx.toast.show({ title: "DeepSeek", description: t(language(), "toast.modeMalformed"), variant: "error" })
        else if (!result.ok) ctx.toast.show({ title: "DeepSeek", description: result.message, variant: "error" })
      } catch (e) {
        ctx.toast.show({ title: "DeepSeek", description: describeError(e), variant: "error" })
      } finally {
        await refresh()
        setBusy(false)
      }
    }

    // Mirrors `applyMode`: same busy gate, defensive result read and fallback
    // refresh, so a lost `changed` event still updates the panel.
    async function resetUsage(period: ResetPeriod) {
      setBusy(true)
      try {
        const result = readResetResult(await rpc.resetUsage({ period }))
        if (!result) ctx.toast.show({ title: "DeepSeek", description: t(language(), "toast.resetMalformed"), variant: "error" })
        else if (!result.ok) ctx.toast.show({ title: "DeepSeek", description: result.message, variant: "error" })
        else ctx.toast.show({ title: "DeepSeek", description: result.message })
      } catch (e) {
        ctx.toast.show({ title: "DeepSeek", description: describeError(e), variant: "error" })
      } finally {
        await refresh()
        setBusy(false)
      }
    }

    // Mirrors the TUI card: no status or a stale error rereads (a retry is a
    // user action, so it also re-probes the balance), otherwise switch. A
    // missing key still allows releasing the takeover (the shared model hides
    // the button only where there is genuinely nothing to do).
    function toggle() {
      const current = status()
      if (!current || error()) {
        void refresh(true)
        return
      }
      void applyMode(current.mode === "deepseek" ? "native" : "deepseek")
    }

    ctx.add(Panel, {
      id: "main",
      region: "side",
      mobile: { title: "DeepSeek", order: 50, kind: "menu", icon: "globe" },
      list: (input) => (input.open.includes(TAB.id) ? [TAB] : []),
      render: () => (
        <DeepSeekPanel
          status={status()}
          error={error()}
          busy={busy()}
          onToggle={toggle}
          onRefresh={(force) => void refresh(force)}
          onReset={(period) => void resetUsage(period)}
        />
      ),
    })

    // One entry point, used by both the palette command and the side panel's
    // launcher item.
    const openPanel = () => {
      const session = ctx.sessions.current()
      if (!session) {
        ctx.toast.show({ title: "DeepSeek", description: t(language(), "toast.openSessionFirst") })
        return
      }
      ctx.layout.open(`${ctx.id}:main`, session)
    }

    // A factory, because the palette label has to follow the language that
    // arrives with the status signal.
    ctx.add(Command, (): Command => ({
      id: "open",
      title: t(language(), "command.open"),
      section: "session",
      run: openPanel,
    }))

    // The new-tab launcher and the + menu list `session.panel` items, not panel
    // tabs, so without this the panel is reachable only by typing the command.
    // The item hides itself while its tab is already open.
    ctx.add(MenuItem, (): SessionPanelMenuItem => {
      const session = ctx.sessions.current()
      const opened = session !== undefined && ctx.layout.stored(session).includes("main")
      return {
        menu: "session.panel",
        id: "open",
        title: "DeepSeek",
        description: t(language(), "menu.description"),
        icon: "globe",
        order: 60,
        opened,
        run: openPanel,
      }
    })

    // The `changed` event is the primary refresh path; a panel that mounts
    // later renders the latest signals, and its refresh button rereads.
    const off = rpc.events.on("changed", () => void refresh())
    void refresh()

    return off
  },
})
