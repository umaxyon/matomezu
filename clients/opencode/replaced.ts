// 置き換えた会話: TUI の /new と /clear は、前の会話を残したまま空の画面へ移り、次の発言で新しい会話を作る（前の会話は opencode のサーバーに残る）。
// TUI のプラグイン（tui.ts）が、会話を離れた（left）と、離れたあとに開いた会話（arrived）を、RPC のメソッドでサーバーのプラグインに渡す。
// サーバーのプラグインは、新しい会話の最初のターンで、それが置き換えた前の会話を matomezu opencode hook prompt --replaces で渡す（matomezu が参加者を移す）。
// TUI は会話を作るとすぐその画面へ移り、発言を送るのはそのあとなので、arrived はふつう最初のターンより先に届く。
// 離れた TUI があるのにまだ届いていなければ、少しだけ待つ（ARRIVAL_WAIT）。どの TUI からかは TUI ごとの id で分ける
import type { ArrivedData, LeftData } from "./names"

// ARRIVAL_WAIT は、会話を離れた TUI があるとき、新しい会話の最初のターンが、その TUI が開いた会話を知らせるのを待つ長さ
const ARRIVAL_WAIT = 1500

// LEFT_KEEP は、会話を離れた TUI を覚えておく長さ（離れたまま閉じた TUI のために、最初のターンを待たせ続けない）
const LEFT_KEEP = 10 * 60_000

type Left = { from: string; at: number }
type Waiter = (from: string) => void

// Replaced は、サーバーのプロセスに 1 つの、離れた会話の控え（フォルダごとの setup が同じ物を使う）
export type Replaced = {
  left: Map<string, Left> // TUI の id → 離れた会話
  arrivals: Map<string, string> // 離れたあとに開いた会話 → 離れた会話
  waiters: Map<string, Waiter[]> // 開いた会話を待っている最初のターン
}

export const newReplaced = (): Replaced => ({ left: new Map(), arrivals: new Map(), waiters: new Map() })

// onLeft は、TUI d.tui が会話 d.from を離れて空の画面へ移った
export const onLeft = (r: Replaced, d: LeftData, now = Date.now()) => {
  r.left.set(d.tui, { from: d.from, at: now })
}

// onArrived は、TUI d.tui が会話を離れたあと、会話 d.sessionID を開いた（新しく作った会話か、ほかの会話に切り替えたか）
export const onArrived = (r: Replaced, d: ArrivedData) => {
  r.left.delete(d.tui)
  r.arrivals.set(d.sessionID, d.from)
  for (const w of r.waiters.get(d.sessionID) ?? []) w(d.from)
  r.waiters.delete(d.sessionID)
}

// replacesOf は、新しい会話 sessionID（まだモデルを呼んでいない、親の無い会話。そうかは呼ぶ側が見る）が置き換えた前の会話（無ければ undefined）。
// 届いていなければ、離れた TUI があるときだけ、wait ミリ秒まで待つ
export const replacesOf = async (r: Replaced, sessionID: string, wait = ARRIVAL_WAIT, now = Date.now()) => {
  const known = r.arrivals.get(sessionID)
  if (known !== undefined) {
    r.arrivals.delete(sessionID)
    return known
  }
  for (const [tui, l] of r.left) if (now - l.at > LEFT_KEEP) r.left.delete(tui)
  if (r.left.size === 0) return undefined
  return new Promise<string | undefined>(resolve => {
    const done: Waiter = from => {
      clearTimeout(timer)
      r.arrivals.delete(sessionID)
      resolve(from)
    }
    const timer = setTimeout(() => {
      const rest = (r.waiters.get(sessionID) ?? []).filter(w => w !== done)
      if (rest.length > 0) r.waiters.set(sessionID, rest)
      else r.waiters.delete(sessionID)
      resolve(undefined)
    }, wait)
    r.waiters.set(sessionID, [...(r.waiters.get(sessionID) ?? []), done])
  })
}
