// watch が受けた会話のクリアを、その会話を出している画面（TUI かデスクトップ版のタブ）の 1 つに渡す。
// フォルダごとに別の RPC を使う。本文は画面の全部に放送せず、引き受けた 1 つだけが読む。
import { CLEAR_EVENT, type ClearData, MOVED_EVENT } from "./names"

// Offer は、クリアの知らせを画面の全部に出す
export type Offer = (event: typeof CLEAR_EVENT | typeof MOVED_EVENT, data: ClearData) => Promise<unknown>
type Reply = (session: string, result: "ready" | "failed") => void
type Pending = ClearData & {
  text: string
  offer: Offer
  state: "offered" | "claimed" | "moving"
  timer: ReturnType<typeof setTimeout>
}

// 端末が閉じたときも、常駐を切り替え待ちのままにしない。
const WAIT = 30_000

export const newClears = (reply: Reply) => {
  const routes = new Map<string, Offer>()
  const pending = new Map<string, Pending>()
  const finish = (p: Pending, failed: boolean) => {
    if (pending.get(p.sessionID) !== p) return
    clearTimeout(p.timer)
    pending.delete(p.sessionID)
    if (failed) reply(p.sessionID, "failed")
  }
  return {
    ready(sessionID: string, offer: Offer) {
      routes.set(sessionID, offer)
      setTimeout(() => {
        if (routes.get(sessionID) === offer) routes.delete(sessionID)
      }, WAIT).unref()
      reply(sessionID, "ready")
    },
    receive(line: string) {
      let row: { mode: string; session: string; text: string }
      try {
        row = JSON.parse(line)
      } catch {
        return
      }
      if (row?.mode !== "clear" || !row.session || !row.text) return
      const sessionID: string = row.session
      if (pending.has(sessionID)) return
      const offer = routes.get(sessionID)
      if (!offer) return reply(sessionID, "failed")
      routes.delete(sessionID)
      const data = { sessionID, request: crypto.randomUUID() }
      const timer = setTimeout(() => finish(p, true), WAIT)
      const p: Pending = { ...data, text: row.text, offer, state: "offered", timer }
      pending.set(sessionID, p)
      void offer(CLEAR_EVENT, data).catch(() => finish(p, true))
    },
    claim({ sessionID, request }: ClearData) {
      const p = pending.get(sessionID)
      if (!p || p.request !== request || p.state !== "offered") return ""
      p.state = "claimed"
      return p.text
    },
    failed({ sessionID, request }: ClearData) {
      const p = pending.get(sessionID)
      if (p?.request === request) finish(p, true)
    },
    // 新会話の最初のモデル呼び出しでだけ、対応する旧会話を --replaces に渡す。
    handoff(metadata: Record<string, unknown> | undefined, text: string) {
      if (typeof metadata?.from !== "string") return
      const p = pending.get(metadata.from)
      if (p?.state !== "claimed" || p.request !== metadata.request || p.text !== text) return
      // フックが参加を確かめるまでは、時間切れでも失敗を知らせる。
      p.state = "moving"
      return {
        from: p.sessionID,
        done: (held: boolean) => {
          finish(p, !held)
          if (held) void p.offer(MOVED_EVENT, { sessionID: p.sessionID, request: p.request }).catch(() => {})
        },
      }
    },
  }
}
