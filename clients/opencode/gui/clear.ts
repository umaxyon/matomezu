// デスクトップ版の会話のクリア: タブに開いている会話をサーバーのプラグイン（../index.ts）に知らせ、そのクリアの知らせを引き受けて新しい会話へ移す。
// 裏のタブの会話は裏のまま移し、利用者の見ている画面を変えない。前の会話のタブは、参加が移ってから閉じる。
// アプリはこのフォルダの中だけを読むので、../names.ts の名前をここにも書く（テストが同じかを見張る）
export const NAMES = {
  RPC_ID: "matomezu",
  CLEAR_EVENT: "clear",
  MOVED_EVENT: "moved",
  CLAIM_METHOD: "claimClear",
  FAILED_METHOD: "clearFailed",
  CLEARABLE_METHOD: "clearable",
}

type Tab = { id: string; server: string; sessionId?: string; active: boolean }
type Answer = { ok: boolean; json?: unknown }
type Where = { directory: string; server: string }
type ServerEvent = { data: unknown; serverId: string }
export type Services = {
  Server: {
    RequestAsync(method: "GET" | "POST", path: string, body: unknown, options: Where): Promise<Answer>
    RpcAsync(rpcId: string, method: string, input: unknown, options: Where): Promise<Answer>
    OnEvent(prefix: string, options: { server: string }): { Connect(fn: (event: ServerEvent) => void): unknown }
  }
  Sessions: { Get(id: string, server: string): { directory: string; busy: boolean; parentId?: string } | null }
  Tabs: {
    List(): Tab[]
    Open(spec: { sessionId: string; server: string; focus: boolean }): string | null
    Focus(id: string): void
    Close(id: string): void
    Changed: { Connect(fn: () => void): unknown }
  }
}
type ClearData = { sessionID: string; request: string }

// TELL_EVERY は、開いている会話を知らせ直す間隔（../offscreen.ts の SHOWN_EVERY と同じ）
const TELL_EVERY = 5_000

// ターンの終わりがアプリの表示に届くまで待つ間隔と回数
const IDLE_POLL = 100
const IDLE_TRIES = 50

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(() => resolve(), ms))

export const startClears = ({ Server, Sessions, Tabs }: Services) => {
  // 参加が移るのを待っている頼み
  const moving = new Set<string>()
  // clearable は、タブに開いていて、クリアを引き受けられる会話（親を持つ会話はサブエージェントの物）
  const clearable = (tab: Tab | undefined) => {
    if (!tab?.sessionId) return
    const session = Sessions.Get(tab.sessionId, tab.server)
    return session && !session.parentId ? session : undefined
  }
  const tabOf = (sessionID: string, server: string) =>
    Tabs.List().find(t => t.sessionId === sessionID && t.server === server)
  const rpc = (method: string, input: unknown, where: Where) => Server.RpcAsync(NAMES.RPC_ID, method, input, where)

  // tell は、引き受けられる会話を、サーバーとフォルダごとにまとめて知らせる。matomezu の無いフォルダでは断られるので、答えは見ない
  let told = ""
  const tell = (again: boolean) => {
    const groups = new Map<string, { where: Where; sessions: string[] }>()
    for (const tab of Tabs.List()) {
      const session = clearable(tab)
      if (!session || !tab.sessionId) continue
      const where = { directory: session.directory, server: tab.server }
      const key = JSON.stringify(where)
      const group = groups.get(key) ?? { where, sessions: [] }
      group.sessions.push(tab.sessionId)
      groups.set(key, group)
    }
    const now = JSON.stringify([...groups.values()])
    if (!again && now === told) return
    told = now
    for (const { where, sessions } of groups.values())
      void rpc(NAMES.CLEARABLE_METHOD, { sessions }, where).catch(() => {})
  }

  const move = async (data: ClearData, server: string) => {
    const { sessionID, request } = data
    const ready = () => {
      const session = clearable(tabOf(sessionID, server))
      return session && !session.busy ? session : undefined
    }
    let session = ready()
    for (let i = 0; !session && i < IDLE_TRIES && tabOf(sessionID, server); i++) {
      await wait(IDLE_POLL)
      session = ready()
    }
    if (!session) return
    const where = { directory: session.directory, server }
    const claimed = (await rpc(NAMES.CLAIM_METHOD, data, where)).json as { output?: { text?: string } } | undefined
    const text = claimed?.output?.text
    if (!text) return
    const ask = async (method: "GET" | "POST", path: string, body?: unknown) => {
      const answer = await Server.RequestAsync(method, path, body, where)
      if (!answer.ok) throw new Error(path)
      return answer.json
    }
    let opened: { tab: string; focused: boolean } | undefined
    try {
      const { location, model, agent } = (
        (await ask("GET", `/api/session/${sessionID}`)) as {
          data: { location: unknown; model?: unknown; agent?: string }
        }
      ).data
      const next = ((await ask("POST", "/api/session", { location, model, agent })) as { data: { id: string } }).data.id
      const old = tabOf(sessionID, server)
      if (!old || !ready()) throw new Error("session changed")
      const tab = Tabs.Open({ sessionId: next, server, focus: old.active })
      if (!tab) throw new Error("tab not opened")
      opened = { tab, focused: old.active }
      moving.add(request)
      await ask("POST", `/api/session/${next}/synthetic`, {
        text,
        description: "matomezu",
        metadata: { matomezu: "wake", from: sessionID, request },
        delivery: "steer",
      })
    } catch {
      moving.delete(request)
      if (opened) {
        const { tab, focused } = opened
        const old = tabOf(sessionID, server)
        // 利用者がほかのタブへ移っていれば、画面を戻さない
        if (focused && old && Tabs.List().some(t => t.id === tab && t.active)) Tabs.Focus(old.id)
        Tabs.Close(tab)
      }
      await rpc(NAMES.FAILED_METHOD, data, where)
    }
  }

  const all = { server: "*" }
  Server.OnEvent(`rpc.${NAMES.RPC_ID}.${NAMES.CLEAR_EVENT}`, all).Connect(event => {
    void move(event.data as ClearData, event.serverId).catch(() => {})
  })
  Server.OnEvent(`rpc.${NAMES.RPC_ID}.${NAMES.MOVED_EVENT}`, all).Connect(event => {
    const { sessionID, request } = event.data as ClearData
    if (!moving.delete(request)) return
    const old = tabOf(sessionID, event.serverId)
    // 移る間に利用者が前の会話で話し始めていれば、閉じない
    if (old && !Sessions.Get(sessionID, event.serverId)?.busy) Tabs.Close(old.id)
  })
  Tabs.Changed.Connect(() => tell(false))
  setInterval(() => tell(true), TELL_EVERY)
  tell(true)
}
