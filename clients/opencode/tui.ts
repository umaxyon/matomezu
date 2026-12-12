// opencode の TUI のプラグイン（V2）: TUI のプロセスの中で動く。
// - サーバーのプラグイン（index.ts）が RPC の知らせで渡す、利用者に見せる文を、その会話を開いている TUI にだけトーストで出す（ほかの会話を開いている TUI には出さない）
// - 置き換えた会話: /new と /clear は、会話を離れて空の画面へ移る。離れた会話と、そのあと開いた会話を、RPC のメソッドでサーバーのプラグインに渡す（replaced.ts）
// - 出ていない会話: 出している会話を、変わったときと SHOWN_EVERY ごとに、RPC のメソッドでサーバーのプラグインに渡す（offscreen.ts。閉じた・落ちた TUI は渡さなくなる）
import {
  ARRIVED_METHOD,
  type ArrivedData,
  LEFT_METHOD,
  type LeftData,
  MESSAGE_EVENT,
  type MessageData,
  RPC_ID,
  SHOWN_METHOD,
} from "./names"
import { SHOWN_EVERY } from "./offscreen"

// Route は、TUI が今出している画面（空の画面は、次の発言で会話を作るフォルダを持つ）
export type Route = { type: string; sessionID?: string; location?: { directory?: string } }

// TUI のプラグインの setup が受け取る物のうち、使う所
type Api = {
  client: {
    event: { subscribe(input: { signal: AbortSignal }): AsyncIterable<{ type: string; data?: unknown }> }
    rpc: {
      call(input: { rpcID: string; method: string; location?: { directory: string }; input: unknown }): Promise<unknown>
    }
  }
  ui: {
    router: { current(): Route }
    toast: { show(input: { message: string }): void }
  }
}

const TYPE = `rpc.${RPC_ID}.${MESSAGE_EVENT}`

// ROUTE_POLL は、TUI の画面の移りを見る間隔
const ROUTE_POLL = 150

// Moves は、画面の移りから、サーバーのプラグインに渡す物
type Moves = { left(d: LeftData, directory?: string): void; arrived(d: ArrivedData, directory?: string): void }

// watchRoutes は、TUI の画面の移りを見て、会話を離れて空の画面へ移った（left）と、離れたあとに会話を開いた（arrived）を moves に渡す関数を返す（画面を読むたびに呼ぶ）。
// 会話から会話へ直に移ったときは、どちらも渡さない
export const watchRoutes = (tui: string, moves: Moves) => {
  let shown: string | undefined // 今出している会話
  let left: { from: string; directory?: string } | undefined // 離れた会話（空の画面にいる間）
  return (route: Route) => {
    if (route.type === "home") {
      if (shown !== undefined) {
        left = { from: shown, directory: route.location?.directory }
        moves.left({ tui, from: shown }, left.directory)
      }
      shown = undefined
      return
    }
    if (route.type !== "session" || route.sessionID === undefined || route.sessionID === shown) return
    if (left !== undefined && left.from !== route.sessionID) {
      moves.arrived({ tui, sessionID: route.sessionID, from: left.from }, left.directory)
    }
    left = undefined
    shown = route.sessionID
  }
}

// watchShown は、TUI の画面を読むたびに呼ぶ関数を返す: 会話を出していれば、その会話が前に渡した物と違うか、前に渡してから SHOWN_EVERY を過ぎたら shown に渡す
export const watchShown = (shown: (sessionID: string) => void) => {
  let last: { sessionID: string; at: number } | undefined
  return (route: Route, now = Date.now()) => {
    if (route.type !== "session" || route.sessionID === undefined) return
    if (last?.sessionID === route.sessionID && now - last.at < SHOWN_EVERY) return
    last = { sessionID: route.sessionID, at: now }
    shown(route.sessionID)
  }
}

export default {
  id: "matomezu",
  async setup(api: Api) {
    const stop = new AbortController()
    void (async () => {
      for await (const event of api.client.event.subscribe({ signal: stop.signal })) {
        if (event.type !== TYPE) continue
        const data = event.data as MessageData
        const here = api.ui.router.current()
        if (here.type === "session" && here.sessionID === data.sessionID) api.ui.toast.show({ message: data.message })
      }
    })().catch(() => {})
    // サーバーのプラグインが無いフォルダ（matomezu が見つからない）では断られるので、捨てる
    const send = (method: string, input: unknown, directory?: string) =>
      void api.client.rpc
        .call({ rpcID: RPC_ID, method, input, ...(directory ? { location: { directory } } : {}) })
        .catch(() => {})
    const seen = watchRoutes(crypto.randomUUID(), {
      left: (d, directory) => send(LEFT_METHOD, d, directory),
      arrived: (d, directory) => send(ARRIVED_METHOD, d, directory),
    })
    const shown = watchShown(sessionID => send(SHOWN_METHOD, { sessionID }))
    const timer = setInterval(() => {
      const route = api.ui.router.current()
      seen(route)
      shown(route)
    }, ROUTE_POLL)
    return () => {
      clearInterval(timer)
      stop.abort()
    }
  },
}
