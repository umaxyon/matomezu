// 試験の進行係（根に置くウィジェット。何も描かない）: 始めた窓が、AI に項目を 1 つずつ頼み、利用者の代わりに答え、終わったら片付ける。
// ほかの窓は、進める窓が居なくなった試験を中断にして片付ける
import { useEffect, useRef } from "react"
import { type BulkStep, NO_BOOK, NO_PAGE, NO_STATE, pagesIn } from "../../plugin-api"
import {
  useActions,
  useBookById,
  usePluginState,
  useRecordedCalls,
  useRecordReader,
  useRecords,
  useSetPluginState,
  useTendedRecords,
  useTendRecords,
} from "../../plugin-api/ui"
import { NO_OCCUPANT } from "../base"
import { useRecordAnnotationsOf, useWindowOnlyWrites, useWorkroomRows } from "../base/ui"
import type { ArgsOfTrialEnd } from "./actions"
import { refusalsOf } from "./grade"
import { kit } from "./kit"
import { type NextMove, nextMove, openSheetsOf, type TrialSight } from "./next-move"
import { RUNNING } from "./running"
import { answerSteps, cleanupSteps, moveSteps, prepareSteps, READ_BY_STEPS, roomRecordsOf, TICKET } from "./steps"
import { TRIAL, type Trial } from "./trial"

const CHECK_MS = 1000 // 様子を見直す間隔
const RETRY_MS = 10_000 // 同じ手をもう 1 度行うまでの間
const TRIES_MAX = 3 // 同じ手を行う回数（超えたら、試験を続けられない）
const UNTENDED_MS = 15_000 // 進める窓が居ないまま待つ時間（窓のつなぎ直しでは終えない）

export function TrialRunner() {
  const windowOnly = useWindowOnlyWrites()
  const running = usePluginState(kit, RUNNING)
  const trials = useRecords(TRIAL.id, { where: [] })
  if (windowOnly) return null
  return trials.map(trial =>
    running !== NO_STATE && running.trial === trial.id ? (
      <Running key={trial.id} trial={trial} />
    ) : (
      <Untended key={trial.id} trial={trial} />
    ),
  )
}

// 試験を始める: 用意をまとめて行い、この窓が進める試験にする（断られたら、何も作らない）
export function useStartTrial(): (
  given: Parameters<typeof prepareSteps>[0],
) => ReturnType<ReturnType<typeof useActions>["runBulk"]> {
  const { runBulk } = useActions()
  const setRunning = useSetPluginState(kit, RUNNING)
  return given => {
    const done = runBulk(prepareSteps(given))
    const started = done.ok ? (done.results.at(-1) as { trial?: string } | undefined)?.trial : undefined
    if (started !== undefined) setRunning({ trial: started })
    return done
  }
}

// 試験を終える（interrupted があれば、点を付けずに）。片付けられなければ false。only なら、片付けずに試験だけを終える
export function useEndTrial(trial: Trial): (interrupted?: ArgsOfTrialEnd["interrupted"], only?: "only") => boolean {
  const { runBulk } = useActions()
  const read = useRecordReader(READ_BY_STEPS)
  const calls = useRecordedCalls(trial.id)
  const clears = useOccupantOf(trial)?.refreshModes.includes("clear") ?? false
  return (interrupted, only) => {
    const steps = cleanupSteps(trial, read, {
      refusals: refusalsOf(trial.progress, calls),
      ...(interrupted === undefined ? {} : { interrupted }),
      ...(clears ? { clear: true as const } : {}),
    })
    return runBulk(only ? steps.slice(-1) : steps).ok
  }
}

// 試験を受けている参加者の、参加者リストの行（始めたときのワークルームに居なければ undefined）
const useOccupantOf = (trial: Trial) =>
  useWorkroomRows().find(
    r => r.room.id === trial.workroom && r.participant !== NO_OCCUPANT && r.participant.id === trial.participant,
  )

// 決まった間隔で、最後に描いたときの check を行う
function useEverySecond(check: () => void) {
  const last = useRef(check)
  useEffect(() => {
    last.current = check
  })
  useEffect(() => {
    const timer = setInterval(() => last.current(), CHECK_MS)
    return () => clearInterval(timer)
  }, [])
}

function Untended({ trial }: { trial: Trial }) {
  const tended = useTendedRecords().includes(trial.id)
  const end = useEndTrial(trial)
  const since = useRef(Date.now())
  useEverySecond(() => {
    if (tended) since.current = Date.now()
    if (Date.now() - since.current < UNTENDED_MS) return
    since.current = Date.now()
    end("window-closed")
  })
  return null
}

function Running({ trial }: { trial: Trial }) {
  useTendRecords([trial.id])
  const { runBulk, withContentsOf, holdContents } = useActions()
  const read = useRecordReader(READ_BY_STEPS)
  const calls = useRecordedCalls(trial.id)
  const notes = useRecordAnnotationsOf(TICKET, trial.ticket, "@matomezu/base:note")
  const occupant = useOccupantOf(trial)
  const end = useEndTrial(trial)
  const made = roomRecordsOf(trial, read)
  const sheet = openSheetsOf(trial, made)[0]
  const asked = sheet?.book
  const book = useBookById(asked ?? "")
  // 問いのブックは開いていないので、答えるまで中身を持つ
  useEffect(() => (asked === undefined ? undefined : holdContents([asked])), [asked, holdContents])
  const tried = useRef({ move: "", at: 0, times: 0 })

  const sight = (): TrialSight => ({
    ...made,
    now: Date.now(),
    here: occupant !== undefined,
    blocked:
      occupant !== undefined &&
      (occupant.askingPermission || occupant.stalled || occupant.wake === "lost" || occupant.wake === "ended"),
    notes: notes.map(n => n.props as { readAt?: string }),
    calls,
  })
  const run = (steps: readonly BulkStep[]) => {
    runBulk(steps)
  }
  const act = (move: Exclude<NextMove, { kind: "wait" }>) => {
    if (move.kind === "end") end(move.interrupted)
    else if (move.kind !== "answer") run(moveSteps(trial, move))
    else if (sheet && book !== NO_BOOK)
      withContentsOf([book.id], pageOf =>
        run(
          answerSteps(
            sheet,
            pagesIn(book, sheet.binder)
              .map(p => pageOf(p.id))
              .filter(p => p !== NO_PAGE),
          ),
        ),
      )
  }
  useEverySecond(() => {
    const move = nextMove(trial, sight())
    if (move.kind === "wait" || (move.kind === "answer" && book === NO_BOOK)) return // 問いのブックが届くのを待つ
    const key = JSON.stringify(move)
    const same = tried.current.move === key
    if (same && Date.now() - tried.current.at < RETRY_MS) return
    const times = same ? tried.current.times + 1 : 1
    tried.current = { move: key, at: Date.now(), times }
    if (times <= TRIES_MAX) act(move)
    // 同じ手が通らない: 片付けて終える。片付けも通らなければ、試験だけを終える
    else if (move.kind === "end" || !end("environment"))
      end(move.kind === "end" ? move.interrupted : "environment", "only")
  })
  return null
}
