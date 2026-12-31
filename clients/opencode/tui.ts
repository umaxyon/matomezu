// opencode の TUI のプラグイン（V2）: TUI のプロセスの中で動く。
// - サーバーのプラグイン（index.ts）が RPC の知らせで渡す、利用者に見せる文を、その会話を開いている TUI にだけトーストで出す（ほかの会話を開いている TUI には出さない）
// - 置き換えた会話: /new と /clear は、会話を離れて空の画面へ移る。離れた会話と、そのあと開いた会話を、RPC のメソッドでサーバーのプラグインに渡す（replaced.ts）
// - 出ていない会話: 出している会話と、実行中の会話（ほかの会話へ移っても、ターンの途中の会話は寝かせない）を、変わったときと SHOWN_EVERY ごとに、
//   RPC のメソッドでサーバーのプラグインに渡す（offscreen.ts。閉じた・落ちた TUI は渡さなくなる）
// - サーバーのイベントは、つなぎが切れたら購読し直す（watchEvents）
// - 会話のクリア: 出している会話を、クリアを引き受けられる会話として同じ間隔で渡し（clearable.ts）、頼みを引き受けて新しい会話へ移る（clearShown）
import { setTimeout as sleep } from "node:timers/promises"
import {
  ARRIVED_METHOD,
  type ArrivedData,
  CLAIM_METHOD,
  CLEAR_EVENT,
  CLEARABLE_METHOD,
  type ClearData,
  EXECUTION_ENDED,
  FAILED_METHOD,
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

type ServerEvent = { type: string; data?: unknown }

// TUI のプラグインの setup が受け取る物のうち、使う所
type Api = {
  client: {
    session: {
      get(input: { sessionID: string }): Promise<{ location: { directory: string }; model?: unknown; agent?: string }>
      create(input: { location: { directory: string }; model?: unknown; agent?: string }): Promise<{ id: string }>
      synthetic(input: {
        sessionID: string
        text: string
        description: string
        metadata: Record<string, string>
        delivery: string
      }): Promise<unknown>
      active(): Promise<Record<string, unknown>>
    }
    event: { subscribe(input: { signal: AbortSignal }): AsyncIterable<ServerEvent> }
    rpc: {
      call(input: { rpcID: string; method: string; location?: { directory: string }; input: unknown }): Promise<unknown>
    }
  }
  ui: {
    router: { current(): Route; navigate(route: Route): unknown }
    toast: { show(input: { message: string }): void }
  }
}

const TYPE = `rpc.${RPC_ID}.${MESSAGE_EVENT}`

// ROUTE_POLL は、TUI の画面の移りを見る間隔
const ROUTE_POLL = 150

// RESUBSCRIBE_WAIT は、サーバーのイベントのつなぎが切れてから、購読し直すまでの間
const RESUBSCRIBE_WAIT = 1_000

// RUNNING_WAIT は、実行中の会話の読み取りを待つ上限（待つ間は、後のイベントを渡せない）
const RUNNING_WAIT = 3_000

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

// EXECUTION_STARTED は会話の実行が始まった知らせ、EXECUTION_ENDED は終わった知らせの種類（opencode のサーバーのイベント）
const EXECUTION_STARTED = "session.execution.started"

// watchRunning は、サーバーのイベントを受けるたびに呼ぶ関数を返す: 実行中の会話の集まり running を、実行の始まりと終わりで直す
export const watchRunning = (running: Set<string>) => (event: ServerEvent) => {
  const sessionID = (event.data as { sessionID?: unknown } | undefined)?.sessionID
  if (typeof sessionID !== "string") return
  if (event.type === EXECUTION_STARTED) running.add(sessionID)
  else if (EXECUTION_ENDED.has(event.type)) running.delete(sessionID)
}

// CONNECTED は、購読がサーバーにつながるたびに、初めに来るイベントの種類
const CONNECTED = "server.connected"

// watchEvents は、サーバーのイベントを、signal が止めるまで on に渡す。opencode v2.6.7 のクライアントは、つなぎが切れると購読を終わらせ、つなぎ直さないので、
// 間をおいて、そのときのクライアントで購読し直す。切れている間のイベントは来ないので、つながるたびに実行中の会話の集まり running を読み直す
// （読めなければ、前のまま使う。購読をやめると、読む口の無い opencode で何も受けられない）
export const watchEvents = async (
  api: {
    client: { session: Pick<Api["client"]["session"], "active">; event: Api["client"]["event"] }
  },
  running: Set<string>,
  on: (event: ServerEvent) => void,
  signal: AbortSignal,
  waits = { resubscribe: RESUBSCRIBE_WAIT, running: RUNNING_WAIT },
) => {
  const readRunning = async () => {
    const late = sleep(waits.running, undefined, { signal, ref: false })
    const active = await Promise.race([api.client.session.active(), late])
    if (active === undefined) return
    running.clear()
    for (const id of Object.keys(active)) running.add(id)
  }
  const ran = watchRunning(running)
  while (!signal.aborted) {
    try {
      for await (const event of api.client.event.subscribe({ signal })) {
        // 読んでいる間に来たイベントは購読が溜めているので、読んだ集まりのあとから当たる
        if (event.type === CONNECTED) await readRunning().catch(() => {})
        ran(event)
        on(event)
      }
    } catch {}
    await sleep(waits.resubscribe, undefined, { signal }).catch(() => {})
  }
}

// watchShown は、TUI の画面を読むたびに呼ぶ関数を返す: 出している会話と実行中の会話 running のそれぞれを、前に渡してから SHOWN_EVERY を過ぎたか、
// 初めてなら shown に渡す
export const watchShown = (shown: (sessionID: string) => void) => {
  const told = new Map<string, number>()
  return (route: Route, running: Iterable<string> = [], now = Date.now()) => {
    const ids = new Set(running)
    if (route.type === "session" && route.sessionID !== undefined) ids.add(route.sessionID)
    for (const [id] of told) if (!ids.has(id)) told.delete(id)
    for (const id of ids) {
      const at = told.get(id)
      if (at !== undefined && now - at < SHOWN_EVERY) continue
      told.set(id, now)
      shown(id)
    }
  }
}

// tellShown は、出しているか実行中の会話を、その会話のフォルダのサーバーのプラグインに知らせる。フォルダを渡さない RPC は、opencode がホームのフォルダの
// プラグインに届ける（使う matomezu が違うか、プラグインが無いことがある）
export const tellShown = async ({ client }: Pick<Api, "client">, sessionID: string) => {
  const { location } = await client.session.get({ sessionID })
  await client.rpc.call({ rpcID: RPC_ID, method: SHOWN_METHOD, location, input: { sessionID } })
}

// tellClearable は、クリアを引き受けられる会話（今出している会話）を、その会話のフォルダのサーバーのプラグインに知らせる
export const tellClearable = async ({ client }: Pick<Api, "client">, sessionID: string) => {
  const { location } = await client.session.get({ sessionID })
  await client.rpc.call({ rpcID: RPC_ID, method: CLEARABLE_METHOD, location, input: { sessions: [sessionID] } })
}

// clearShown は、表示中で止まっている会話だけを引き受ける。非同期の操作の間に利用者が移ったら追いかけない。
export const clearShown = async (api: Api, running: Set<string>, data: ClearData) => {
  const { sessionID, request } = data
  const { router } = api.ui
  const { session, rpc } = api.client
  const showing = (id: string) => {
    const here = router.current()
    return here.type === "session" && here.sessionID === id
  }
  const ready = () => showing(sessionID) && !running.has(sessionID)
  if (!ready()) return
  const { location, model, agent } = await session.get({ sessionID })
  if (!ready()) return
  // 頼みの控えを持つのは、会話のフォルダのプラグイン
  const call = (method: string) => rpc.call({ rpcID: RPC_ID, method, location, input: data })
  const {
    output: { text },
  } = (await call(CLAIM_METHOD)) as { output: { text: string } }
  if (!text) return
  let next: string | undefined
  try {
    if (!ready()) throw new Error("session changed")
    next = (await session.create({ location, model, agent })).id
    if (!ready()) throw new Error("session changed")
    await router.navigate({ type: "session", sessionID: next })
    if (!showing(next) || running.has(sessionID) || running.has(next)) throw new Error("session changed")
    await session.synthetic({
      sessionID: next,
      text,
      description: "matomezu",
      metadata: { matomezu: "wake", from: sessionID, request },
      delivery: "steer",
    })
  } catch {
    if (next && showing(next) && !running.has(next)) await router.navigate({ type: "session", sessionID })
    await call(FAILED_METHOD)
  }
}

export default {
  id: "matomezu",
  async setup(api: Api) {
    const stop = new AbortController()
    const running = new Set<string>()
    const on = (event: ServerEvent) => {
      if (event.type === `rpc.${RPC_ID}.${CLEAR_EVENT}`) {
        void clearShown(api, running, event.data as ClearData).catch(() => {})
        return
      }
      if (event.type !== TYPE) return
      const data = event.data as MessageData
      const here = api.ui.router.current()
      if (here.type === "session" && here.sessionID === data.sessionID) api.ui.toast.show({ message: data.message })
    }
    void watchEvents(api, running, on, stop.signal)
    // サーバーのプラグインが無いフォルダ（matomezu が見つからない）では断られるので、捨てる
    const send = (method: string, input: unknown, directory?: string) =>
      void api.client.rpc
        .call({ rpcID: RPC_ID, method, input, ...(directory ? { location: { directory } } : {}) })
        .catch(() => {})
    const seen = watchRoutes(crypto.randomUUID(), {
      left: (d, directory) => send(LEFT_METHOD, d, directory),
      arrived: (d, directory) => send(ARRIVED_METHOD, d, directory),
    })
    const shown = watchShown(sessionID => void tellShown(api, sessionID).catch(() => {}))
    const clearable = watchShown(sessionID => void tellClearable(api, sessionID).catch(() => {}))
    const timer = setInterval(() => {
      const route = api.ui.router.current()
      seen(route)
      shown(route, running)
      clearable(route)
    }, ROUTE_POLL)
    return () => {
      clearInterval(timer)
      stop.abort()
    }
  },
}
