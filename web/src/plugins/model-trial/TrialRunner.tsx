// 試験を進めるウィジェット（根に置く。何も描かない）: 始めた窓が、AI に項目を 1 つずつ頼み、利用者の代わりに答え、終わったら片付ける。
// ほかの窓は、進める窓が居なくなった試験を中断にして片付ける。片付けられずに残った試験用プロジェクトも片付ける
import { useEffect, useRef } from "react"
import { type BulkStep, NO_BOOK, NO_PAGE, NO_STATE, pagesIn } from "../../plugin-api"
import {
  useActions,
  useBookById,
  usePluginState,
  useRecordedCalls,
  useRecordReader,
  useRecords,
  useTendedRecords,
  useTendRecords,
  useUpdatePluginState,
} from "../../plugin-api/ui"
import { NO_CONTEXT_USE, NO_EFFORT, NO_MODEL, NO_OCCUPANT } from "../base"
import { useRecordAnnotationsOf, useWindowOnlyWrites, useWorkroomRows } from "../base/ui"
import type { ArgsOfTrialEnd } from "./actions"
import { refusalsOf } from "./grade"
import { kit } from "./kit"
import { type NextMove, nextMove, openSheetsOf, type TrialSight } from "./next-move"
import { isShown, NOTHING_RUN, RUNNING } from "./running"
import {
  answerSteps,
  cleanupSteps,
  leftoverSteps,
  moveSteps,
  prepareSteps,
  READ_BY_STEPS,
  reportSteps,
  roomRecordsOf,
  urgeSteps,
  workflowAnswerSteps,
} from "./steps"
import { PROJECT, TICKET, TRIAL, type Trial } from "./trial"
import { receivedOf } from "./workflow-part"

const CHECK_MS = 1000 // 様子を見直す間隔
const RETRY_MS = 10_000 // 同じ手をもう 1 度行うまでの間
const TRIES_MAX = 3 // 同じ手を行う回数（超えたら、試験を続けられない）
const UNTENDED_MS = 15_000 // 進める窓が居ないまま待つ時間（窓のつなぎ直しでは終えない）
const SPREAD_MS = 5_000 // 待つ時間を窓ごとにずらす幅

export function TrialRunner() {
  const windowOnly = useWindowOnlyWrites()
  const running = usePluginState(kit, RUNNING)
  const trials = useRecords(TRIAL.id, { where: [] })
  const projects = useRecords(PROJECT, { where: [] })
  // 試験ごとの最後に行った手と、試験とプロジェクトごとの片付けた回数。常駐が断って戻り、ウィジェットを作り直しても、数え続ける
  const tries = useRef(new Map<string, Tried>())
  const cleanUps = useRef<CleanUps>(new Map())
  if (windowOnly) return null
  const mine = running === NO_STATE ? [] : running.trials
  return (
    <>
      {trials.map(trial =>
        mine.includes(trial.id) ? (
          <Running key={trial.id} trial={trial} tries={tries.current} />
        ) : (
          <Untended key={trial.id} trial={trial} cleanUps={cleanUps.current} />
        ),
      )}
      {projects
        .filter(p => p.trial && !trials.some(t => t.project === p.id))
        .map(p => (
          <Leftover key={p.id} project={p.id} cleanUps={cleanUps.current} />
        ))}
    </>
  )
}

// 試験を始める: 用意をまとめて行い、この窓が進める試験にする（断られたら、何も作らない）
export function useStartTrial(): (
  given: Parameters<typeof prepareSteps>[0],
) => ReturnType<ReturnType<typeof useActions>["runBulk"]> {
  const { runBulk } = useActions()
  const updateRunning = useUpdatePluginState(kit, RUNNING)
  return given => {
    const done = runBulk(prepareSteps(given))
    const started = done.ok ? (done.results.at(-1) as { trial?: string } | undefined)?.trial : undefined
    if (started !== undefined)
      updateRunning(now => ({ trials: [...(now === NO_STATE ? [] : now.trials), started], unscored: [] }))
    return done
  }
}

type Interrupted = ArgsOfTrialEnd["interrupted"]

// 試験を終える手（interrupted があれば、点を付けずに）。どちらも、できなければ false
export function useEndTrial(trial: Trial): {
  finish: (interrupted?: Interrupted) => boolean // 片付けて終える
  drop: (interrupted?: Interrupted) => boolean // 片付けずに試験だけを終える（残った試験用プロジェクトは Leftover が片付ける）
} {
  const { runBulk } = useActions()
  const read = useRecordReader(READ_BY_STEPS)
  const calls = useRecordedCalls(trial.id)
  const clears = useOccupantOf(trial)?.refreshModes.includes("clear") ?? false
  const steps = (interrupted: Interrupted) =>
    cleanupSteps(trial, read, {
      refusals: refusalsOf(trial.progress, calls),
      ...(interrupted === undefined ? {} : { interrupted }),
      ...(trial.workflow ? { received: receivedOf(calls, trial.workflow.steps.nudges) } : {}),
      ...(clears ? { clear: true as const } : {}),
    })
  return {
    finish: interrupted => runBulk(steps(interrupted)).ok,
    drop: interrupted => runBulk(steps(interrupted).slice(-1)).ok,
  }
}

// この窓が進める試験を終える手（useEndTrial と同じ）。点を付けずに終えたら、訳を次に試験を始めるまで残す
function useEndUnscored(trial: Trial): ReturnType<typeof useEndTrial> {
  const { finish, drop } = useEndTrial(trial)
  const updateRunning = useUpdatePluginState(kit, RUNNING)
  // ワークルームごと消えて終わることもあるので、最後に見えていた名前を使う
  const seenName = useWorkroomRows().find(r => r.room.id === trial.workroom)?.room.name
  const name = useRef(seenName ?? "")
  useEffect(() => {
    if (seenName !== undefined) name.current = seenName
  }, [seenName])
  const noting = (end: (interrupted?: Interrupted) => boolean) => (interrupted?: Interrupted) => {
    const ended = end(interrupted)
    if (ended && isShown(interrupted)) {
      const unscored = { trial: trial.id, name: name.current, project: trial.workflow?.project, interrupted }
      updateRunning(now => {
        const kept = now === NO_STATE ? NOTHING_RUN : now
        return { ...kept, unscored: [...kept.unscored.filter(u => u.trial !== trial.id), unscored] }
      })
    }
    return ended
  }
  return { finish: noting(finish), drop: noting(drop) }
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

// 片付ける窓の居ない物を、時間 UNTENDED_MS（と、窓どうしで重ならないための少しの差）が過ぎるごとに片付ける。kept の間は待つ
type CleanUps = Map<string, number> // 試験かプロジェクトの id → 片付けた回数
function useCleanUp(id: string, cleanUps: CleanUps, kept: boolean, cleanUp: (times: number) => void) {
  const since = useRef(Date.now())
  const wait = useRef(UNTENDED_MS + Math.random() * SPREAD_MS)
  useEverySecond(() => {
    if (kept) since.current = Date.now()
    if (Date.now() - since.current < wait.current) return
    since.current = Date.now()
    const times = (cleanUps.get(id) ?? 0) + 1
    cleanUps.set(id, times)
    cleanUp(times)
  })
}

function Untended({ trial, cleanUps }: { trial: Trial; cleanUps: CleanUps }) {
  const { finish, drop } = useEndTrial(trial)
  useCleanUp(trial.id, cleanUps, useTendedRecords().includes(trial.id), times => {
    if (times <= TRIES_MAX) finish("window-closed")
    else drop("window-closed")
  })
  return null
}

// どの試験からも指されない試験用プロジェクト（片付けが通らずに試験だけを終えた残り）。ボードに出ず、利用者は消せないので、窓が片付ける
function Leftover({ project, cleanUps }: { project: string; cleanUps: CleanUps }) {
  const { runBulk } = useActions()
  const read = useRecordReader(READ_BY_STEPS)
  useCleanUp(project, cleanUps, false, times => {
    if (times <= TRIES_MAX) runBulk(leftoverSteps(project, read))
  })
  return null
}

interface Tried {
  move: string
  at: number
  times: number
}

function Running({ trial, tries }: { trial: Trial; tries: Map<string, Tried> }) {
  useTendRecords([trial.id])
  const { runBulk, withContentsOf, holdContents } = useActions()
  const read = useRecordReader(READ_BY_STEPS)
  const calls = useRecordedCalls(trial.id)
  const notes = useRecordAnnotationsOf(TICKET, trial.ticket, "@matomezu/base:note")
  const occupant = useOccupantOf(trial)
  const { finish, drop } = useEndUnscored(trial)
  const made = roomRecordsOf(trial, read)
  const sheet = openSheetsOf(trial, made)[0]
  const asked = sheet?.book
  const book = useBookById(asked ?? "")
  // 問いのブックは開いていないので、答えるまで中身を持つ
  useEffect(() => (asked === undefined ? undefined : holdContents([asked])), [asked, holdContents])

  // 最後の呼び出しが窓に届いた時点（呼び出しの時点は常駐の時計なので、窓の時計で数え直す）
  const quietSince = useRef(Date.now())
  const lastCall = calls.at(-1)?.seq
  // biome-ignore lint/correctness/useExhaustiveDependencies: 呼び出しが届くたびに、時点を付け直す
  useEffect(() => {
    quietSince.current = Date.now()
  }, [lastCall])

  // 会話の量は返答のたびに変わり、AI のプログラムが API を呼べずに出す断りの文では変わらない
  const contextUsed =
    occupant === undefined || occupant.contextUse === NO_CONTEXT_USE ? undefined : occupant.contextUse.used
  const usedAtStart = useRef(contextUsed)
  const replied = useRef(false)
  useEffect(() => {
    if (contextUsed === undefined) return
    if (usedAtStart.current === undefined) usedAtStart.current = contextUsed
    else if (contextUsed !== usedAtStart.current) replied.current = true
  }, [contextUsed])

  const sight = (): TrialSight => ({
    ...made,
    quietSince: quietSince.current,
    now: Date.now(),
    here: occupant !== undefined,
    running:
      occupant === undefined || occupant.model === NO_MODEL || occupant.model === ""
        ? trial
        : { model: occupant.model, ...(occupant.effort === NO_EFFORT ? {} : { effort: occupant.effort }) },
    blocked:
      occupant !== undefined &&
      (occupant.askingPermission ||
        occupant.toolDenied ||
        occupant.stalled ||
        occupant.wake === "lost" ||
        occupant.wake === "ended"),
    notes: notes.map(n => n.props as { readAt?: string }),
    calls,
    replied: replied.current,
  })
  const run = (steps: readonly BulkStep[]) => {
    runBulk(steps)
  }
  const act = (move: Exclude<NextMove, { kind: "wait" }>) => {
    if (move.kind === "end") finish(move.interrupted)
    else if (move.kind === "urge") run(urgeSteps(trial, sight()))
    else if (move.kind === "report") run(reportSteps(trial, read, sight().running))
    else if (move.kind !== "answer") run(moveSteps(trial, move, sight()))
    else if (sheet && book !== NO_BOOK)
      withContentsOf([book.id], pageOf => {
        const pages = pagesIn(book, sheet.binder)
          .map(p => pageOf(p.id))
          .filter(p => p !== NO_PAGE)
        run(trial.workflow ? workflowAnswerSteps(trial, sheet, pages, sight().running) : answerSteps(sheet, pages))
      })
  }
  useEverySecond(() => {
    const move = nextMove(trial, sight())
    if (move.kind === "wait" || (move.kind === "answer" && book === NO_BOOK)) return // 問いのブックが届くのを待つ
    const key = JSON.stringify(move)
    const last = tries.get(trial.id)
    const same = last?.move === key
    if (same && Date.now() - last.at < RETRY_MS) return
    const times = same ? last.times + 1 : 1
    tries.set(trial.id, { move: key, at: Date.now(), times })
    if (times <= TRIES_MAX) act(move)
    // 同じ手が通らない: 片付けて終える。片付けも通らなければ（常駐だけが断るときは finish では分からないので、回数でも見て）、試験だけを終える
    else if (move.kind === "end" || times > 2 * TRIES_MAX || !finish("environment"))
      drop(move.kind === "end" ? move.interrupted : "environment")
  })
  return null
}
