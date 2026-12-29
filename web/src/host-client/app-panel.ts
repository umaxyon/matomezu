// 会話の横に置く画面。端末内の HTTP に接続せず、画面だけに渡された引換票で常駐と話す。
import { browserNet, type Events } from "./net"
import { appPaneTab, PANE_INPUT_HEADER } from "./pane"

interface PanelResult {
  state: string
  events?: { name: string; data: string }[]
  status?: number
  body?: string
}

// 画面の要求は順に送る。前の画面の答えを、戻った後の画面には使わない。
export async function enterAppPanel() {
  const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), v => v.toString(16).padStart(2, "0")).join("")
  const pane = appPaneTab(key)
  let mode = "",
    ticket = "",
    serial = 0,
    initialized = false,
    started = false,
    stopped = false,
    epoch = 0
  let source: { emit: (ev: PanelResult) => void; error: () => void } | undefined
  let resolveOpen: () => void = () => {}
  const opened = new Promise<void>(resolve => {
    resolveOpen = resolve
  })
  let chain = Promise.resolve()
  const pending = new Map<number, (data: PanelResult) => void>()
  const post = (msg: object) => window.parent.postMessage({ jsonrpc: "2.0", ...msg }, "*")
  const visible = () => mode === "fullscreen" && !stopped
  const conceal = () => {
    document.body.hidden = true
    pane.told({ live: false })
  }
  conceal()
  const stop = () => {
    stopped = true
    conceal()
    for (const resolve of pending.values()) resolve({ state: "refused" })
    pending.clear()
  }
  const send = (step: string, args: object = {}) => {
    const at = epoch
    const result = chain.then(
      () =>
        new Promise<PanelResult>(resolve => {
          if (stopped || at !== epoch) {
            resolve({ state: "refused" })
            return
          }
          const id = ++serial
          const timer = setTimeout(stop, 12000)
          pending.set(id, r => {
            clearTimeout(timer)
            resolve(r)
          })
          post({
            id,
            method: "tools/call",
            params: { name: "panel_exchange", arguments: { step, serial, key, mode, ...args } },
          })
        }),
    )
    chain = result.then(() => {})
    return result
  }
  const deliver = (r: PanelResult) => {
    if (r.state === "refused") stop()
    else if (r.state === "disconnected") source?.error()
    else if (visible()) source?.emit(r)
  }
  const connect = async () => {
    const current = source,
      at = epoch
    if (!visible() || !current) return
    const result = await send("events")
    if (current === source && at === epoch && visible()) {
      deliver(result)
    }
  }
  const sync = async (first = false, changing = false) => {
    const at = epoch
    const result = await send(first ? "exchange" : "sync", first ? { ticket } : {})
    if (at !== epoch || stopped) return
    if (result.state === "reveal" && mode === "inline")
      post({ id: -2, method: "ui/request-display-mode", params: { mode: "fullscreen" } })
    if (!changing && result.state === "reconnect" && visible() && source) {
      conceal()
      await connect()
      return
    }
    deliver(result)
    if (visible()) {
      if (first || !source) resolveOpen()
    }
  }
  const begin = async () => {
    if (!initialized || !ticket || started || !mode) return
    started = true
    await sync(true)
    ticket = ""
    async function poll() {
      if (stopped) return
      await sync()
      if (!stopped) setTimeout(poll, visible() ? 1500 : 3000)
    }
    if (!stopped) setTimeout(poll, 1500)
  }
  const change = async (next: string) => {
    if (mode === next) return
    mode = next
    epoch++
    conceal()
    if (!started) {
      await begin()
      return
    }
    const at = epoch
    await sync(false, true)
    if (at === epoch && visible()) await connect()
  }
  window.addEventListener("message", e => {
    if (e.source !== window.parent || e.data?.jsonrpc !== "2.0" || stopped) return
    const { id, method, params, result } = e.data
    if (id === -1 && result && !initialized) {
      initialized = true
      mode = result.hostContext?.displayMode ?? ""
      post({ method: "ui/notifications/initialized", params: {} })
      void begin()
    } else if (method === "ui/notifications/tool-result" && !started) {
      ticket = params?._meta?.ticket ?? ""
      void begin()
    } else if (method === "ui/notifications/host-context-changed" && params?.displayMode) {
      void change(params.displayMode)
    } else if (method === "ui/resource-teardown") {
      stop()
      post({ id, result: {} })
    } else if (pending.has(id)) {
      pending.get(id)?.(result?._meta?.panel ?? { state: "refused" })
      pending.delete(id)
    }
  })
  browserNet.onDataReady = () => {
    const at = epoch
    requestAnimationFrame(() => {
      if (visible() && epoch === at) document.body.hidden = false
    })
  }
  browserNet.events = (): Events => {
    const listeners = new Map<string, (data: string) => void>()
    let error = () => {}
    const current = {
      emit: (r: PanelResult) => {
        for (const ev of r.events ?? []) listeners.get(ev.name)?.(ev.data)
      },
      error: () => error(),
    }
    source = current
    void connect()
    return {
      on: (name, fn) => {
        listeners.set(name, fn)
      },
      onError: fn => {
        error = fn
      },
      close: () => {
        if (current === source) source = undefined
      },
    }
  }
  browserNet.fetch = async (path, init) => {
    if (!visible()) return new Response(null, { status: 403 })
    if (path === "api/pane/listen") return new Response("{}")
    const at = epoch
    const input = new Headers(init?.headers).get(PANE_INPUT_HEADER) ?? pane.input()
    const r = await send("request", {
      method: init?.method ?? "GET",
      path,
      input,
      body: typeof init?.body === "string" ? init.body : "",
    })
    if (at !== epoch || !visible() || !r.status) return new Response(null, { status: 403 })
    return new Response(r.body ?? null, { status: r.status })
  }
  browserNet.onLeave = () => {}
  browserNet.carried = () => undefined
  browserNet.importModule = () => Promise.reject()
  browserNet.addStyle = () => {}
  browserNet.reload = stop
  post({
    id: -1,
    method: "ui/initialize",
    params: {
      appInfo: { name: "matomezu", version: "1.0.0" },
      appCapabilities: { availableDisplayModes: ["fullscreen", "inline"] },
      protocolVersion: "2026-01-26",
    },
  })
  await opened
  return pane
}
