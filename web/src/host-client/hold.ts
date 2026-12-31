// 中身を持つステージエントリとレコードを常駐に名乗る手順（POST /api/hold）: 1 つずつ送り、答えが来たら最新の組を送る。
// 名乗れなかったら、名乗っている間のまま RETRY_MS 待ち、そのときのつながりで名乗り直す（切れていれば、次の hello で名乗る）。
// 答えを確かめた状態に当てるのと、名乗っている間に常駐が中身ごと知らせたページを覚えるのは confirmed-state.ts（held・asking）。
// 窓のインスタンスとつなぐ（connect）たびに作る

import type { z } from "zod"
import type { RecordAt } from "../core/held-records"
import type { Net } from "./net"
import { RETRY_MS } from "./send-queue"
import { HOLD_ANSWER } from "./server-schemas"

// 中身を持つ物の名乗りの答えがこれより長く来なければ、常駐のログに書く
const HOLD_SLOW_MS = 5_000

export type HoldAnswer = z.infer<typeof HOLD_ANSWER>

// 名乗り 1 回。entries は、前に名乗ったままなら省く（常駐は変えず、答えに pages も無い）
type Held = { entries?: readonly string[]; records: readonly RecordAt[] }

export function createHolding(
  net: Net,
  deps: {
    client: () => string // 常駐が振った、今のつながりの窓の id（つながっていなければ空）
    link: () => number // 今のつながりの番号（つなぎ直すたびに増える。窓の id は、常駐を起動し直すと前と同じ物になることがある）
    entries: () => readonly string[] // 窓が中身を持つステージエントリ
    records: () => readonly RecordAt[] // 窓が中身を持つレコード（常駐に在る物だけ）
    paused: () => boolean // ステージエントリを名乗り直さない間か（窓の中だけの書き込みの間。窓の中だけで作った物の id を常駐に渡さない）
    online: () => boolean
    logLine: (line: string) => void
    // 名乗りを送ったとき（true）と、答えを当て終えたか名乗れなかったとき（false）
    asking: (on: boolean) => void
    // 名乗りの答えを当てる。current は、答えを待つ間に窓が持つ物を変えなかったか
    applied: (asked: Held, answer: HoldAnswer, current: boolean) => void
  },
): { tell: () => void; stop: () => void } {
  // 答えを受けた名乗り（entries と records は、比べるための字。entries は、つながり link で名乗り終えていなければ null）
  let heldAs: { link: number; entries: string | null; records: string } | null = null
  let holding = false
  let stopRetry = () => {} // 名乗り直すまでの待ちを止める
  const tell = () => {
    const client = deps.client()
    if (holding || !client) return
    const link = deps.link()
    const before = heldAs?.link === link ? heldAs : { entries: null, records: "[]" }
    const records = deps.records()
    const entries = deps.paused() ? undefined : deps.entries()
    const now = { entries: entries && JSON.stringify(entries), records: JSON.stringify(records) }
    const changed = now.entries !== undefined && now.entries !== before.entries
    if (!changed && now.records === before.records) return
    const asked: Held = changed && entries ? { entries, records } : { records }
    const count = `${asked.entries?.length ?? 0} entries and ${records.length} records`
    holding = true
    deps.asking(true)
    const as = client
    // 答えが HOLD_SLOW_MS 来なければ、常駐のログに書く（答えないまま残ると、つなぎ直しても名乗り直さず、開いた物の中身が出ない）
    const stopWaiting = net.later(
      () => deps.logLine(`no answer in ${HOLD_SLOW_MS}ms to holding ${count} as ${as}`),
      HOLD_SLOW_MS,
    )
    const settled = () => {
      stopWaiting()
      holding = false
      deps.asking(false)
      tell()
    }
    // 名乗れなかった訳を常駐のログに書いて、少し待って名乗り直す（待つ間につなぎ直したら、新しいつながりで名乗る）
    const refused = (why: string) => {
      stopWaiting()
      deps.asking(false)
      deps.logLine(`could not hold ${count} as ${as}: ${why}; asking again in ${RETRY_MS}ms`)
      stopRetry = net.later(() => {
        holding = false
        if (deps.online()) tell()
      }, RETRY_MS)
    }
    void net
      .fetch("api/hold", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client: as, ...asked }),
      })
      .then(async res => {
        if (!res.ok) return refused(`status ${res.status}`)
        const answer = HOLD_ANSWER.parse(await res.json())
        // 答えの前につなぎ直した: 新しいつながりで名乗り直す
        if (link !== deps.link()) return settled()
        const current =
          JSON.stringify(deps.records()) === now.records &&
          (asked.entries === undefined || JSON.stringify(deps.entries()) === now.entries)
        deps.applied(asked, answer, current)
        // 待つ間に持つ物を変えたら、ステージエントリも次に名乗り直す（手放した中身を、その答えで戻す）
        const told = asked.entries === undefined ? before.entries : (now.entries ?? null)
        heldAs = { link, entries: current ? told : null, records: now.records }
        settled()
      })
      .catch(e => refused(e instanceof Error ? e.message : String(e)))
  }
  return { tell, stop: () => stopRetry() }
}
