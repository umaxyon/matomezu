// 画面の履歴の段とアクションバルク: 同じ同期の処理の中で行ったアクションを、開いている画面の履歴の段に集め、処理が終わったら閉じて、アクションバルクを observe に送り、画面の履歴の段を画面の履歴に入れる。
// インスタンスごとに 1 つ作る（createMatomezuInstance）。組み直しで差し替わる機能台帳は、呼ぶたびに getter から読む

import type { CoreCatalog } from "../core/core-catalog"
import type { Folder, Library, PageRow, TableChanges } from "../core/folders"
import {
  HISTORY_LIMIT,
  type History,
  type HistoryStep,
  insertStep,
  irreversibleRowsIn,
  LIBRARY_HISTORY,
  NO_HISTORY,
  putBackStep,
  type RowChange,
  rowChangesOf,
} from "../core/history"
import { sameData } from "../core/same"
import type { StoreOptions } from "./options"
import { type DoneAction, type ForeignLibraryRows, type HostAnswer, librarySidesOf, type MatomezuState } from "./state"

// 開いている画面の履歴の段と、そのアクションバルク（同じ区切りなので 1 つで持つ）。step は閉じて画面の履歴に入れた段、refused はホストがアクションバルクを断ったこと。
// continued は続けた画面の履歴の段（continueStep）で、prior は続ける前の画面の履歴の段（断られたらこの段に戻す。続ける前に通っていた変更は元に戻せるまま残す）。
// outermosts が空なら、画面の履歴に入れる変更が無い（アクションバルクだけ）。done は行ったアクションの並び、answer はホストの答え（settle で返す）
interface OpenStep {
  seq: number
  done: DoneAction[]
  after: (() => void)[] // このアクションバルクを送った後ろで送る、自分だけのアクションバルク（bulk: "alone"）
  answer?: Promise<HostAnswer>
  settle?: (a: HostAnswer) => void
  outermosts: string[]
  also: string[] // 画面の履歴の段を入れる履歴には入れず、戻す・やり直すときに一緒に置き直すステージエントリ（HistoryStep の also）
  pages: Record<string, RowChange<PageRow>>
  folders: Record<string, RowChange<Folder>>
  // 書庫が対象のアクションが変えたページとフォルダ（書庫の履歴に、別の書庫の履歴の段として入れる）と、閉じて入れたその書庫の履歴の段
  library?: { pages: Record<string, RowChange<PageRow>>; folders: Record<string, RowChange<Folder>> }
  libraryStep?: HistoryStep
  continued?: true
  prior?: HistoryStep
  step?: HistoryStep
  // このアクションバルク（戻す・やり直す）を行って動かした画面の履歴の段と、動かす前に在った側（ホストが断ったら、その側へ戻す）
  moved?: { step: HistoryStep; from: "undo" | "redo" }
  refused?: true
  irreversible?: true // 戻せないタイプの物を変えたアクションがあった（このアクションバルクは、画面の履歴の段にしない）
  // 画面で先に行わずに常駐へ送った最初のアクションの番号（done の中の位置。それより後ろのアクションも先に行わずに送る）
  sentFrom?: number
  answered?: true // 断られたら呼び手が答えを受けて知らせる（observe の answered）
}

// 書庫の履歴の戻せる側に書庫の履歴の段を置く所: 最後か、始めた順の位置（答えを待つ間に入れたほかの書庫の履歴の段より前）
const atEnd = (now: History, step: HistoryStep) => [...now.undo, step].slice(-HISTORY_LIMIT)
const inStartOrder = (now: History, step: HistoryStep) => insertStep(now, step).undo

export function createHistorySteps(deps: {
  getState: () => MatomezuState
  setState: (next: Partial<MatomezuState>) => void
  catalog: () => CoreCatalog
  observe: StoreOptions["observe"] // 閉じたアクションバルクを送る所（ビジターの窓と窓の中だけの書き込みの間は、窓の中に溜める）
  nextSeq: () => number // 画面の履歴の段に、この窓で始めた順の番号を振る（HistoryStep.seq）
  dropHeld: () => void // 答えを待つ間に並べたコマンドを捨てる（利用者の操作が画面の履歴に入ったとき）
  localOnly: () => boolean // 行ったアクションを窓の中だけで行っているか（ビジターの窓と、窓の中だけの書き込みの間。画面の履歴に入れない）
}) {
  const { getState, setState, catalog, observe, nextSeq, dropHeld, localOnly } = deps
  // 開いている画面の履歴の段: 同じ処理（同期の 1 回の流れ。コマンド・ダイアログの確定・ドラッグの離しなど）の中で行ったアクションを 1 つの画面の履歴の段にまとめ、処理が終わったら
  // 画面の履歴に入れる（入れた画面の履歴の段が変えたステージエントリの、やり直せる画面の履歴の段は消す）。コマンドを行う前にも入れる（戻すコマンドが、すぐ前の操作を見られるように）
  let open: OpenStep | null = null
  // ステージエントリごとの、最後に画面の履歴に入れた画面の履歴の段（元に戻す・やり直すで動かしたら消す。continueStep で続けられるのはこれだけ）
  let lastPut: Record<string, HistoryStep> = {}
  const closeStep = () => {
    if (!open) return
    const was = open
    open = null
    sendBulk(was)
    for (const send of was.after) send()
    putStep(was)
  }
  // 閉じたアクションバルクを observe に渡し、答えを待っている所に返す（断られたら画面の履歴の段を捨てる）
  const sendBulk = (was: OpenStep) => {
    if (was.done.length === 0) return
    // 先に行わずに送った物だけのバルクは、断られても画面が変わらないので、呼び手の答えに任せる。先に行った物が混じれば、画面の変更が戻るので、performConfirmed の呼び手がいなければ列が知らせる（perform の答えの confirmed を受けて自分でも知らせる呼び手がいるかは、分からない）
    const answer = observe?.(was.done, was.answered === true || was.sentFrom === 0)
    if (!answer) {
      was.settle?.({ ok: true })
      return
    }
    void answer.then(a => {
      if (
        a.ok &&
        was.sentFrom !== undefined &&
        a.library &&
        !was.irreversible &&
        irreversibleRowsIn(catalog(), librarySidesOf(a.library)).length === 0
      )
        putSentLibraryStep(was, a.library)
      was.settle?.(a)
      if (!a.ok) dropRefused(was)
    })
  }
  // 同じ画面の履歴の段の中で足して無くした物は、前も後も無いので持たない
  const keptRows = <T>(rows: Record<string, RowChange<T>>) =>
    Object.fromEntries(Object.entries(rows).filter(([, r]) => r.before !== "none" || r.after !== "none"))
  // 閉じた画面の履歴の段のうち、書庫が対象のアクションが変えた分を、書庫の履歴に入れる（入れる前にホストが断ったなら入れない）。
  // 先に行わずに送ったアクションを持つバルクは、常駐の答えを待って入れる（putSentLibraryStep。画面が持っていない行の前の値を、常駐からもらう）
  const putLibraryStep = (was: OpenStep) => {
    if (!was.library || was.refused || was.irreversible || was.sentFrom !== undefined) return
    putLibrary(was, { pages: keptRows(was.library.pages), folders: keptRows(was.library.folders) }, atEnd)
  }
  // 先に行わずに送ったアクションを持つバルクの、書庫の履歴に入る分（常駐が書く前と後。バルクの全部のアクションの分）を、書庫の履歴に、始めた順の位置で入れる
  // （答えを待つ間に入れたほかの書庫の履歴の段より前に）
  const putSentLibraryStep = (was: OpenStep, rows: ForeignLibraryRows) => {
    const sides = librarySidesOf(rows)
    putLibrary(was, { pages: keptRows(sides.pages), folders: keptRows(sides.folders) }, inStartOrder)
  }
  // 書庫の履歴の段を入れる（place が戻せる側のどこに置くか決める）。やり直せる書庫の履歴の段は消す
  const putLibrary = (
    was: OpenStep,
    rows: Pick<HistoryStep, "pages" | "folders">,
    place: (now: History, step: HistoryStep) => readonly HistoryStep[],
  ) => {
    const step: HistoryStep = { seq: was.seq, by: "user", outermosts: [LIBRARY_HISTORY], also: [], ...rows }
    if ([...Object.values(step.pages), ...Object.values(step.folders)].every(r => sameData(r.before, r.after))) return
    was.libraryStep = step
    const history = { ...getState().history }
    history[LIBRARY_HISTORY] = { undo: place(history[LIBRARY_HISTORY] ?? NO_HISTORY, step), redo: [] }
    setState({ history })
    // 答えを待っていた操作の書庫の履歴の段（始めた順の位置に入る）は、並べたコマンドが押された時に待っていた物なので、捨てない
    if (place === atEnd) dropHeld()
  }
  // 閉じた画面の履歴の段を画面の履歴に入れる
  const putStep = (was: OpenStep) => {
    if (localOnly()) return
    putLibraryStep(was)
    if (was.outermosts.length === 0 && !was.continued) return
    // 戻せないタイプの物を変えたアクションバルクは、画面の履歴の段ごと入れない（続けた画面の履歴の段なら、続ける前の画面の履歴の段に戻す）
    if (was.irreversible) {
      if (was.prior) putBack(was.prior)
      return
    }
    const { seq, continued } = was
    const kept = keptRows
    const also = was.also.filter(id => !was.outermosts.includes(id))
    const step: HistoryStep = {
      seq,
      by: "user",
      outermosts: was.outermosts,
      also,
      pages: kept(was.pages),
      folders: kept(was.folders),
    }
    // 入れる前にホストが断ったなら入れない（続けた画面の履歴の段なら、続ける前の画面の履歴の段に戻す）
    if (was.refused) {
      if (was.prior) putBack(was.prior)
      return
    }
    // 続けた画面の履歴の段で何も変わらなかった（足した物を書かずに消したなど）なら入れない
    if (
      continued &&
      [...Object.values(step.pages), ...Object.values(step.folders)].every(r => sameData(r.before, r.after))
    )
      return
    was.step = step
    const history = { ...getState().history }
    for (const id of step.outermosts)
      history[id] = { undo: [...(history[id] ?? NO_HISTORY).undo, step].slice(-HISTORY_LIMIT), redo: [] }
    setState({ history })
    lastPut = { ...lastPut, ...Object.fromEntries(step.outermosts.map(id => [id, step])) }
    dropHeld()
  }
  // 続ける前の画面の履歴の段 prior を、画面の履歴の最後に戻す（続けた画面の履歴の段が断られたとき）
  const putBack = (prior: HistoryStep) => {
    const history = { ...getState().history }
    for (const id of prior.outermosts)
      history[id] = { undo: [...(history[id] ?? NO_HISTORY).undo, prior].slice(-HISTORY_LIMIT), redo: [] }
    setState({ history })
    lastPut = { ...lastPut, ...Object.fromEntries(prior.outermosts.map(id => [id, prior])) }
  }
  // ステージエントリ outermost の物を、表 was から changes のとおりに変えたことを、開いている画面の履歴の段に足す（同じ物を続けて変えたら、最初の前と最後の後を持つ）
  const record = (outermost: string, was: Library, changes: TableChanges, also: readonly string[] = []): OpenStep => {
    const into = opened()
    if (!into.outermosts.includes(outermost)) into.outermosts.push(outermost)
    for (const id of also) if (!into.also.includes(id)) into.also.push(id)
    const rows = rowChangesOf(was, changes)
    for (const [id, r] of Object.entries(rows.pages))
      into.pages[id] = { before: into.pages[id]?.before ?? r.before, after: r.after }
    for (const [id, r] of Object.entries(rows.folders))
      into.folders[id] = { before: into.folders[id]?.before ?? r.before, after: r.after }
    return into
  }
  // 書庫が対象のアクションが、表 was を changes のとおりに変えたことを、開いている画面の履歴の段の、書庫の分に足す
  const recordLibrary = (was: Library, changes: TableChanges) => {
    const into = opened()
    const mine = into.library ?? { pages: {}, folders: {} }
    into.library = mine
    const rows = rowChangesOf(was, changes)
    for (const [id, r] of Object.entries(rows.pages))
      mine.pages[id] = { before: mine.pages[id]?.before ?? r.before, after: r.after }
    for (const [id, r] of Object.entries(rows.folders))
      mine.folders[id] = { before: mine.folders[id]?.before ?? r.before, after: r.after }
  }
  // 行ったアクション sent を、開いているアクションバルクに足し、そのアクションバルクへのホストの答えを返す（answered は observe の answered）
  const joinBulk = (sent: DoneAction, answered: boolean): Promise<HostAnswer> | undefined => {
    const bulk = opened()
    bulk.done.push(sent)
    if (answered) bulk.answered = true
    if (observe && !bulk.answer)
      bulk.answer = new Promise<HostAnswer>(settle => {
        bulk.settle = settle
      })
    return bulk.answer
  }
  // bulk: "alone" のアクション sent を、自分だけのアクションバルクで送り、ホストの答えを返す（answered は observe の answered。開いているアクションバルクがあれば、それを送った後ろに回す。
  // 同じ処理の中で前に行ったアクションが作った物を、このアクションが変えることがあるため）。種類が対象のアクションだけなので、画面の履歴の段は無い
  const sendAlone = (sent: DoneAction, answered: boolean): Promise<HostAnswer> | undefined => {
    if (!observe) return undefined
    const behind = open
    if (!behind) return observe([sent], answered)
    return new Promise<HostAnswer>(settle => {
      behind.after.push(() => {
        const answer = observe?.([sent], answered)
        if (answer) void answer.then(settle)
        else settle({ ok: true })
      })
    })
  }
  // 開いている画面の履歴の段とアクションバルク（無ければ開き、同期の流れが終わったら閉じる）
  const opened = (): OpenStep => {
    if (!open) {
      open = { seq: nextSeq(), done: [], after: [], outermosts: [], also: [], pages: {}, folders: {} }
      queueMicrotask(closeStep)
    }
    return open
  }
  // ホストが断ったアクションを入れた画面の履歴の段 at を捨てる（その段は、断られた変更を戻そうとして、その間のほかの変更を消してしまうため。
  // 同じ段のほかのアクションの変更も、元に戻すで戻せなくなる。ただし続けた画面の履歴の段なら、続ける前の画面の履歴の段は戻し、その変更は元に戻せるまま残す）
  const dropRefused = (at: OpenStep) => {
    at.refused = true
    if (at.moved) {
      const { step: moved, from } = at.moved
      const history = { ...getState().history }
      for (const id of moved.outermosts) history[id] = putBackStep(history[id] ?? NO_HISTORY, moved, from)
      setState({ history })
    }
    const inLibrary = at.libraryStep
    if (inLibrary) {
      const was = getState().history[LIBRARY_HISTORY] ?? NO_HISTORY
      setState({
        history: {
          ...getState().history,
          [LIBRARY_HISTORY]: {
            undo: was.undo.filter(s => s !== inLibrary),
            redo: was.redo.filter(s => s !== inLibrary),
          },
        },
      })
    }
    const step = at.step
    if (!step) return
    const history = { ...getState().history }
    for (const id of step.outermosts) {
      const was = history[id] ?? NO_HISTORY
      history[id] = { undo: was.undo.filter(s => s !== step), redo: was.redo.filter(s => s !== step) }
    }
    lastPut = Object.fromEntries(Object.entries(lastPut).filter(([, s]) => s !== step))
    setState({ history })
    if (at.prior) putBack(at.prior)
  }
  const continueStep = (outermost: string) => {
    closeStep()
    const { history } = getState()
    const step = history[outermost]?.undo.at(-1)
    if (!step || step !== lastPut[outermost]) return
    const next = { ...history }
    for (const id of step.outermosts) {
      const was = next[id] ?? NO_HISTORY
      next[id] = { ...was, undo: was.undo.filter(s => s !== step) }
    }
    setState({ history: next })
    open = {
      seq: step.seq,
      done: [],
      after: [],
      outermosts: [...step.outermosts],
      also: [...step.also],
      pages: { ...step.pages },
      folders: { ...step.folders },
      continued: true,
      prior: step,
    }
    queueMicrotask(closeStep)
  }
  const moveHistory = (outermost: string, from: "undo" | "redo") => {
    const bulk = open
    closeStep()
    const to = from === "undo" ? "redo" : "undo"
    const { history } = getState()
    const step = (history[outermost] ?? NO_HISTORY)[from].at(-1)
    if (!step) return
    if (bulk) bulk.moved = { step, from }
    lastPut = Object.fromEntries(Object.entries(lastPut).filter(([id]) => !step.outermosts.includes(id)))
    const next = { ...history }
    for (const id of step.outermosts) {
      const was = next[id] ?? NO_HISTORY
      next[id] = { ...was, [from]: was[from].filter(s => s !== step), [to]: [...was[to], step] } as History
    }
    setState({ history: next })
  }
  // moveHistory と同じく、先に開いている画面の履歴の段を閉じて画面の履歴に入れ（同じ処理の中で行ったアクションの画面の履歴の段も、最後の画面の履歴の段として捨てられるように）、
  // 画面の履歴の段が触ったブックの最後に入れた画面の履歴の段を忘れる（元に戻す・やり直すのあとは、continueStep で前の画面の履歴の段に足さない）
  const dropHistory = (outermost: string, from: "undo" | "redo") => {
    closeStep()
    const { history } = getState()
    const step = (history[outermost] ?? NO_HISTORY)[from].at(-1)
    if (!step) return
    lastPut = Object.fromEntries(Object.entries(lastPut).filter(([id]) => !step.outermosts.includes(id)))
    const next = { ...history }
    for (const id of step.outermosts) {
      const was = next[id] ?? NO_HISTORY
      next[id] = { ...was, [from]: was[from].filter(s => s !== step) } as History
    }
    setState({ history: next })
  }
  return {
    openStep: () => open, // 開いている画面の履歴の段（無ければ null）
    opened,
    closeStep,
    record,
    recordLibrary,
    joinBulk,
    sendAlone,
    continueStep,
    moveHistory,
    dropHistory,
  }
}
