// 届いた試験を進めるウィジェットの部品（何も描かない）: 始められる AI なら始め、始められなければ訳を返し、返した結果が届いたと分かるまで返し直す（決めるのは arrived-move.ts）。
// どの窓でも動く。先に行った窓の書き込みだけが通り、ほかは常駐が断る
import { useRef } from "react"
import { useActions, useRecords } from "../../plugin-api/ui"
import { useWorkroomRows } from "../base/ui"
import { arrivedMove } from "./arrived-move"
import { useEverySecond, useStartTrial } from "./hooks"
import { ALLOW, type ArrivedTrial } from "./request"
import { ARRIVED_RETURN } from "./request-actions"
import { TRIAL } from "./trial"
import { candidatesOf } from "./venue"

const SPREAD_MS = 2_000 // 窓どうしで重ならないためにずらす幅
const RETRY_MS = 10_000 // 次の手を行うまでの間

export function Arrived({ arrived }: { arrived: ArrivedTrial }) {
  const { perform } = useActions()
  const start = useStartTrial()
  const chosen = candidatesOf(useWorkroomRows()).find(c => c.room.name === arrived.target)
  const trials = useRecords(TRIAL.id, { where: [] })
  const allowed = useRecords(ALLOW.id, { where: [] }).some(a => a.id === arrived.pairedHost)
  const nextAt = useRef(Date.now() + Math.random() * SPREAD_MS)
  const since = useRef(Date.now())
  const starts = useRef(0)

  useEverySecond(() => {
    const now = Date.now()
    if (now < nextAt.current) return
    const move = arrivedMove(arrived, {
      now,
      since: since.current,
      allowed,
      chosen,
      onTrial: trials.some(x => x.participant === chosen?.participant),
      starts: starts.current,
    })
    if (move.kind === "wait") return
    nextAt.current = now + RETRY_MS
    if (move.kind === "return") {
      perform(ARRIVED_RETURN.id, move.why === undefined ? {} : { why: move.why }, { record: arrived.id })
      return
    }
    starts.current += 1
    const { workflow } = arrived
    start(move.chosen, {
      ...(workflow ? { workflow: workflow.tried, settings: workflow.settings } : {}),
      origin: { kind: "arrived", id: arrived.id },
    })
  })
  return null
}
