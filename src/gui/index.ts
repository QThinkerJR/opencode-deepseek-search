// Desktop half of the plugin: a DeepSeek tab in a session's side region, plus a
// command that opens it.
//
// The host loads it as plain CommonJS from `gui/plugin.toml` (see
// vite.config.ts). It reaches the server half only through the shared RPC
// contract, so the numbers and the switch match the TUI sidebar.
import { t, type Key } from "../i18n/index.ts"
import {
  DEEPSEEK_RPC_ID as RPC_ID,
  readModeResult,
  readResetResult,
  readStatus,
  type Language,
  type ResetPeriod,
  type SearchStatus,
} from "../rpc.ts"
import { plugin } from "./host.ts"
import { renderPanel } from "./panel.ts"

const ERROR_MAX = 80
const API_KEYS_URL = "https://platform.deepseek.com/api_keys"

const SCOPE_KEY: Readonly<Record<ResetPeriod, Key>> = {
  today: "usage.label.today",
  month: "usage.label.month",
  total: "usage.label.total",
}

export default plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const Layout = ctx.GetService("Layout")
  const Toast = ctx.GetService("Toast")
  const Dialog = ctx.GetService("Dialog")
  const System = ctx.GetService("System")
  const App = ctx.GetService("App")

  const envCommand =
    App.Platform === "windows"
      ? '[Environment]::SetEnvironmentVariable("DEEPSEEK_API_KEY", "sk-...", "User")'
      : 'export DEEPSEEK_API_KEY="sk-..."'

  const changed = ctx.CreateSignal()
  let status: SearchStatus | undefined
  let error: string | undefined
  let busy = false
  let resetOpen = false
  let registeredLanguage: Language | undefined
  let command: Contribution | undefined

  const language = (): Language => status?.language ?? "en"
  const describeError = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, ERROR_MAX)
  const notify = () => changed.Fire()

  function toastError(description: string): void {
    Toast.Error("DeepSeek", description)
  }

  async function call(method: "status" | "setMode" | "resetUsage", input: unknown): Promise<unknown> {
    const res = await Server.RpcAsync(RPC_ID, method, input)
    if (!res.ok) {
      const body = res.json
      const bodyMessage =
        body !== null && typeof body === "object" && typeof (body as { message?: unknown }).message === "string"
          ? (body as { message: string }).message
          : ""
      const detail = res.error ?? (bodyMessage.length > 0 ? bodyMessage : res.text)
      throw new Error(detail !== undefined && detail.length > 0 ? detail : `RPC ${method} failed (HTTP ${res.status})`)
    }
    // RPC HTTP responses wrap the method's return value as `{ output }` (and
    // some hosts nest the envelope under `data`); the read helpers expect the
    // method's own output shape.
    const body = res.json
    if (body !== null && typeof body === "object") {
      const record = body as Record<string, unknown>
      if ("output" in record) return record.output
      const data = record.data
      if (data !== null && typeof data === "object" && "output" in (data as Record<string, unknown>)) {
        return (data as Record<string, unknown>).output
      }
    }
    return body
  }

  function trackLanguage(): void {
    const next = language()
    if (registeredLanguage === next) return
    command?.Withdraw()
    registeredLanguage = next
    // The command palette title is a fixed string per registration, so it
    // follows the language resolved in `status`.
    command = ctx.AddCommand({
      id: "open",
      title: t(next, "command.open"),
      section: "session",
      requiresSession: true,
      run: () => {
        Layout.OpenPanel("main")
      },
    })
  }

  async function refresh(force = false): Promise<void> {
    try {
      const next = readStatus(await call("status", force ? { force: true } : {}))
      if (next) {
        status = next
        error = undefined
      } else {
        error = t(language(), "toast.statusMalformed")
      }
    } catch (e) {
      error = describeError(e)
    }
    trackLanguage()
    notify()
  }

  async function applyMode(next: "deepseek" | "native"): Promise<void> {
    busy = true
    notify()
    try {
      const result = readModeResult(await call("setMode", { mode: next }))
      if (!result) toastError(t(language(), "toast.modeMalformed"))
      else if (!result.ok) toastError(result.message)
    } catch (e) {
      toastError(describeError(e))
    } finally {
      await refresh()
      busy = false
      notify()
    }
  }

  async function resetUsage(period: ResetPeriod): Promise<void> {
    busy = true
    notify()
    try {
      const result = readResetResult(await call("resetUsage", { period }))
      if (!result) toastError(t(language(), "toast.resetMalformed"))
      else if (!result.ok) toastError(result.message)
      else Toast.Show({ title: "DeepSeek", description: result.message })
    } catch (e) {
      toastError(describeError(e))
    } finally {
      await refresh()
      busy = false
      notify()
    }
  }

  async function confirmReset(period: ResetPeriod): Promise<void> {
    try {
      const confirmed = await Dialog.ConfirmAsync({
        title: t(language(), "panel.resetTitle", { scope: t(language(), SCOPE_KEY[period]) }),
        body: t(language(), "panel.resetDesc"),
        confirmLabel: t(language(), "panel.resetConfirm"),
        cancelLabel: t(language(), "panel.resetCancel"),
        destructive: true,
      })
      if (confirmed) void resetUsage(period)
    } finally {
      // Every outcome dismisses the inline row, a cancelled dialog included.
      resetOpen = false
      notify()
    }
  }

  // Mirrors the TUI card: no status or a stale error rereads (a retry is a user
  // action, so it also re-probes the balance), otherwise switch.
  function toggle(): void {
    if (!status || error) {
      void refresh(true)
      return
    }
    void applyMode(status.mode === "deepseek" ? "native" : "deepseek")
  }

  trackLanguage()

  // `AddPanel` with the default `launcher: true` already lists the panel in the
  // `+` menu and the New tab view; adding a `session.panel` MenuItem as well
  // would show a second, duplicate DeepSeek entry.
  ctx.AddPanel({
    id: "main",
    title: "DeepSeek",
    icon: "globe",
    order: 50,
    mobile: { title: "DeepSeek", order: 50, kind: "menu", icon: "globe" },
    onFocus: () => {
      void refresh()
    },
    render: (view) =>
      view.Memo("deepseek-panel", changed.Version(), () =>
        renderPanel({
          status,
          error,
          busy,
          resetOpen,
          language: language(),
          envCommand,
          onOpenKeys: () => {
            System.OpenExternal(API_KEYS_URL)
          },
          onCopyEnv: () => {
            System.CopyText(envCommand)
            Toast.Show({ title: "DeepSeek", description: t(language(), "guide.copied") })
          },
          onToggle: toggle,
          onRefresh: (force) => {
            void refresh(force)
          },
          onResetToggle: () => {
            resetOpen = !resetOpen
            notify()
          },
          onReset: (period) => {
            void confirmReset(period)
          },
          onResetCancel: () => {
            if (!resetOpen) return
            resetOpen = false
            notify()
          },
        }),
      ),
  })

  // Server events arrive over the window's active-server event stream; RPC
  // events are typed `rpc.<rpcId>.<event>`. The connection closes with the
  // plugin half, and the timer below covers any event missed while
  // disconnected.
  Server.OnEvent(`rpc.${RPC_ID}.changed`).Connect(() => {
    void refresh()
  })

  // Fallback reread while the window is open: the same safety net as the TUI
  // sidebar when a `changed` event is missed.
  const timer = setInterval(() => {
    void refresh()
  }, 10_000)
  ctx.Disposing.Connect(() => clearInterval(timer))

  void refresh()
})
