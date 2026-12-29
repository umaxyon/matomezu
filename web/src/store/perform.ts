// アクションの実行: アクションを画面の状態で行って常駐へ送る（画面が中身を持たない行を読む物は、先に行わずに送る）。Actions の perform・performById・runBulk・performConfirmed・tryPerform。
// インスタンスごとに 1 つ作る（createMatomezuInstance）。組み直しで差し替わる機能台帳は、呼ぶたびに getter から読む

import { withAnnotations } from "../core/annotation"
import { entersLibraryHistory, filled, laterThan, localDateOf, performBulk } from "../core/bulk"
import type { ActionId, MessageKey } from "../core/catalog"
import type { ActionContext, ActionOn } from "../core/def/action"
import type { Library } from "../core/folders"
import { withChanges } from "../core/folders-changes"
import type { RecordAt } from "../core/held-records"
import { changesByCause, irreversibleRowsIn, rowChangesOf } from "../core/history"
import type { Lang } from "../core/i18n/i18n"
import type { Refused } from "../core/perform-refusals"
import { performIn } from "../core/perform-world"
import { withRecordAnnotations } from "../core/record-annotation"
import { withCounters, withRecords } from "../core/records"
import type { Settings } from "../core/settings"
import { followLibraryIn } from "../core/window"
import {
  type Actions,
  type BulkStep,
  type Finished,
  type HostRefused,
  NO_DENIED_BY,
  NO_ON,
  NO_REFUSAL_KIND,
  PANE_TEXT_NOT_KEPT,
  type Performed,
  SENT_TO_HOST,
} from "./actions"
import type { Defs } from "./commands"
import type { createHistorySteps } from "./history-steps"
import type { StoreOptions } from "./options"
import type { BooksAndTrash, DoneAction, HostAnswer, MatomezuState } from "./state"
import type { UnseenChanges } from "./unseen"
import { worldOf } from "./world"

// ホストの断り a を、呼び手に返す形にする
const hostRefused = (a: { reason: string; kind?: string; message?: string; permission?: string }): HostRefused => ({
  ok: false,
  reason: a.reason,
  kind: a.kind ?? NO_REFUSAL_KIND,
  ...(a.message === undefined ? {} : { message: a.message as MessageKey }), // 常駐の engine が、この窓と同じカタログで添えた鍵
  permission: a.permission ?? NO_DENIED_BY,
  by: "host",
})

// 画面で先に行わなかったアクションの答え（confirmed で、行った結果か断りを受ける）
interface AnsweredLater {
  ok: true
  result: typeof SENT_TO_HOST
  next: Partial<MatomezuState>
  confirmed: Promise<Finished<ActionId> | HostRefused>
}

export function createPerform(deps: {
  getState: () => MatomezuState
  commit: (next: Partial<MatomezuState>) => void // 状態の差分を入れる（開けなくなったダイアログなどを閉じる。store.ts）
  defs: () => Defs
  langNow: (settings: Settings) => Lang // 設定 settings のときの言語
  booksAndTrashOf: (tables: Library) => BooksAndTrash // インスタンスに 1 つの物を渡す（前に組んだブックを覚えている）
  newId: () => string
  localOnly: () => boolean // 行ったアクションを常駐に送らず窓の中に溜めるか
  withRecordsOf: Actions["withRecordsOf"]
  keepRecords: (records: readonly RecordAt[], dropped: () => void) => void // レコードを、窓の中だけの書き込みを捨てるまで持つ（捨てたら dropped を呼ぶ）
  history: Pick<
    ReturnType<typeof createHistorySteps>,
    "openStep" | "opened" | "record" | "recordLibrary" | "joinBulk" | "sendAlone"
  >
  dropOverwritten: UnseenChanges["dropOverwritten"]
  countSent: (answer: Promise<unknown>) => void // 先に行わずに送ったアクションの答えを、待つ物に数える
  runWaiting: () => void // クリップボードのイベントを待たせているコマンドを、先に行う
  warn: (message: MessageKey) => void // トーストで知らせる（同じ文が出ていれば出さない）
  options: Pick<StoreOptions, "now" | "observe" | "paneHost">
}): Pick<Actions, "perform" | "performById" | "runBulk" | "performConfirmed" | "tryPerform"> {
  const { getState, commit, defs, langNow, booksAndTrashOf, newId, localOnly } = deps
  const { dropOverwritten, countSent, runWaiting, warn, options } = deps
  const { openStep, opened, record, recordLibrary, joinBulk, sendAlone } = deps.history
  const catalog = () => defs().catalog.core
  // この窓が決める時点（ctx.now）。時計が後ろへ戻っても、前に決めた時点より後にする（laterThan）
  const readClock = options.now ?? (() => new Date().toISOString())
  let lastNow: string | undefined
  const clock = () => {
    const read = readClock()
    lastNow = lastNow === undefined ? read : laterThan(lastNow, read)
    return lastNow
  }
  // 時点と日付は、時計を 1 回読んだ同じ時点から決める（日付の変わり目でずれない）
  const ctx = (): Omit<ActionContext, "naming"> => {
    const now = clock()
    const { lang, windowOnly } = getState()
    const inWindowOnly = windowOnly ? { inWindowOnly: true as const } : {}
    const { controlCenter, actor } = defs()
    return { catalog: catalog(), controlCenter, lang, newId, now, today: localDateOf(now), actor, ...inWindowOnly }
  }
  // アクションを行い、入れる状態の差分を返す（入れるのは呼んだ側。ほかの変更と一度に入れられるように）。
  // answered は、常駐の断りを呼び手が答えで受けて知らせるか（performConfirmed）
  const run = (
    id: string,
    args: unknown,
    on: ActionOn | undefined,
    answered: boolean,
  ):
    | { ok: true; result: unknown; next: Partial<MatomezuState>; answer: Promise<HostAnswer> | undefined }
    | AnsweredLater
    | Refused
    | { ok: false; reason: "no-book" | "no-record" } => {
    const { books, pages, folders, window, annotations, staleBuild } = getState()
    // データの形が違うか、データがリストアされた常駐につながったら、読み込み直すまでアクションを行わない（前のデータの上で書くことになる）
    if (
      staleBuild &&
      (staleBuild.from.dataVersion !== staleBuild.to.dataVersion || staleBuild.from.restored !== staleBuild.to.restored)
    )
      return { ok: false, reason: "refused", kind: "stale-build", detail: "the screen is of an older build; reload it" }
    if (pressRefused()) return { ok: false, reason: "refused", detail: "the user has not pressed since the AI used it" }
    // 同じアクションバルクで前に送った物があれば、これも先に行わない（画面の状態に、送った物の変更がまだ無いため）
    if (openStep()?.sentFrom !== undefined) return sendAhead(id, args, on, answered)
    const ids: string[] = []
    const c = ctx()
    const done = performIn(worldOf(getState()), id, args, on, {
      ...c,
      newId: () => {
        const made = c.newId()
        ids.push(made)
        return made
      },
    })
    // 画面が中身を持っていない行を読むなら、先に行わずに常駐へ送る
    if (!done.ok) {
      if (done.reason !== "needs-rows") return done
      return localOnly() && done.records?.length
        ? performLater(id, args, on, done.records)
        : sendAhead(id, args, on, answered)
    }
    const sent: DoneAction = { action: id, args, ...(on ? { on } : {}), ids, lang: c.lang, now: c.now, today: c.today }
    const answer = catalog().actions.get(id)?.bulk === "alone" ? sendAlone(sent, answered) : joinBulk(sent, answered)
    const next: Partial<MatomezuState> = {}
    // 書き込んだあとのレコード（道具を比べるときに読ませる）
    const recordsNow = done.records ? withRecords(getState().records, done.records) : getState().records
    if (done.changes) {
      const tables = withChanges({ pages, folders }, done.changes)
      // アクションが自分で変えた分（フォローステップがバックヤードの中に行った分は画面の履歴に入れず、それが上書きした、まだ見ていない変更は捨てる。unseen.ts の addForeign と同じ）
      const own = done.actionChanges ?? done.changes
      const both = booksAndTrashOf(tables)
      next.pages = tables.pages
      next.folders = tables.folders
      next.books = both.books
      next.trash = both.trash
      const target = catalog().actions.get(id)?.target
      // 戻せないタイプの物を作る・変える・消す変わりは、画面の履歴に入れない
      const irreversible = irreversibleRowsIn(catalog(), rowChangesOf({ pages, folders }, done.changes)).length > 0
      if (irreversible) opened().irreversible = true
      if (target === "library" || target === "settings") {
        next.window = followLibraryIn(window, catalog(), { books: both.books, ...tables }, recordsNow, {
          books,
          pages,
          folders,
        })
        // 画面の履歴に入れないアクション（戻す・やり直す・ゴミ箱から消すなど）と、戻せないタイプの物を作る・消す変わりが消した物は、
        // その前の値を画面の履歴の段に残さないので捨てる。
        // 設定が対象のアクションが変える書庫（言語を初めて選んで付けた番号）も、常駐が書庫を整えるときと同じく、画面の履歴に入れない
        if (target === "settings" || !entersLibraryHistory(catalog().actions.get(id)) || irreversible)
          dropOverwritten({ pages, folders }, tables)
        else {
          recordLibrary({ pages, folders }, own)
          if (done.actionChanges) dropOverwritten(withChanges({ pages, folders }, own), tables)
        }
      } else {
        // ブックかページが対象のアクションが変えるのは、開けるブック 1 冊か、ブックの外のページ 1 枚（と、指す先を消されて参照エントリが外れたほかのブック。
        // その分は、消した側の画面の履歴の段に寄せる。changesByCause）
        const mine = withChanges({ pages, folders }, own)
        const caused = changesByCause({ pages, folders }, mine, own)
        const recorded = catalog().actions.get(id)?.history !== false && !irreversible
        if (recorded) {
          for (const [outermost, c] of Object.entries(caused)) record(outermost, { pages, folders }, own, c.also)
          if (done.actionChanges) dropOverwritten(mine, tables)
        }
        // 画面の履歴に入れないアクション（ロックの掛け外しなど）が上書きした物は、その前の値を画面の履歴の段に残さないので捨てる
        else if (Object.keys(changesByCause({ pages, folders }, tables, done.changes)).length > 0)
          dropOverwritten({ pages, folders }, tables)
        // 変わったブック（参照エントリを同じ書き込みで外したほかのブックも）・ブックの外のページと、参照エントリが指す先に、全部のステージを合わせる
        next.window = followLibraryIn(window, catalog(), { books: both.books, ...tables }, recordsNow, {
          books,
          pages,
          folders,
        })
      }
    }
    if (done.settings) {
      next.settings = done.settings
      next.lang = langNow(done.settings)
    }
    if (done.annotations) next.annotations = withAnnotations(annotations, done.annotations)
    if (done.recordAnnotations)
      next.recordAnnotations = withRecordAnnotations(getState().recordAnnotations, done.recordAnnotations)
    if (done.bookAnnotations) next.bookAnnotations = withAnnotations(getState().bookAnnotations, done.bookAnnotations)
    if (done.records) next.records = recordsNow
    if (done.counters) next.counters = withCounters(getState().counters, done.counters)
    return { ok: true, result: done.result, next, answer }
  }
  // 内蔵ブラウザの窓で、常駐に通らないと分かっているアクションか。行ってから断られると、テキストForm が書いた文を手放すので、行う前に断る。
  // 利用者が押した物なら、もう一度押すようトーストで知らせ、AI が字を入れたかもしれないので閉じるテキストForm の物なら、そうと知らせる（まだ誰も押していなければ、窓が自分で行った物なので知らせない）
  const pressRefused = () => {
    const press = localOnly() ? "taken" : (options.paneHost?.press() ?? "taken")
    if (press === "undone") warn(PANE_TEXT_NOT_KEPT)
    if (press === "stale")
      warn(
        options.paneHost?.sending() === "lost"
          ? "An edit could not be saved"
          : "This was not sent. Click the screen once, then try again",
      )
    return press !== "taken"
  }
  // 常駐へ送れない窓で、中身を持っていないレコード records を読むアクションを、全部届いてから窓の中で行う。
  // 行い直すたびに読むので、レコードは、窓の中だけの書き込みを捨てるまで持つ
  const performLater = (
    id: string,
    args: unknown,
    on: ActionOn | undefined,
    records: readonly RecordAt[],
  ): AnsweredLater => {
    const confirmed = new Promise<Finished<ActionId> | HostRefused>((resolve, reject) => {
      // 待つ間に窓の中だけの書き込みを捨てたら、行わない（本物として常駐へ送らない）
      let dropped = false
      deps.keepRecords(records, () => {
        dropped = true
        resolve(hostRefused({ reason: "not-saved" }))
      })
      deps.withRecordsOf(records, () => {
        if (dropped) return
        try {
          const done = run(id, args, on, true)
          if (!done.ok) return resolve(done)
          commit(done.next)
          resolve("confirmed" in done ? done.confirmed : { ok: true, result: done.result as never })
        } catch (e) {
          reject(e)
        }
      })
    })
    countSent(confirmed)
    return { ok: true, result: SENT_TO_HOST, next: {}, confirmed }
  }
  // アクションを画面で先に行わずに常駐へ送る（状態は変えず、id は常駐が振る）。答えは、常駐が行った結果か断り。ホストが無ければ断る
  const sendAhead = (
    id: string,
    args: unknown,
    on: ActionOn | undefined,
    answered: boolean,
  ): AnsweredLater | Refused => {
    if (!options.observe || localOnly())
      return { ok: false, reason: "refused", detail: "this window does not send actions to the host" }
    const c = ctx()
    const sent: DoneAction = {
      action: id,
      args,
      ...(on ? { on } : {}),
      ids: [],
      lang: c.lang,
      now: c.now,
      today: c.today,
      notAhead: true,
    }
    const alone = catalog().actions.get(id)?.bulk === "alone"
    const bulk = alone ? undefined : opened()
    const at = bulk ? bulk.done.length : 0
    // 画面に出していないので、断りは呼び手が答え（confirmed）で受ける。先に行った物と混じったバルクは、画面の変更が戻るので、列が知らせる（history-steps.ts の sendBulk）
    const answer = alone ? sendAlone(sent, true) : joinBulk(sent, answered)
    if (bulk && bulk.sentFrom === undefined) bulk.sentFrom = at
    // 常駐が行えたと答えても、そのアクションの結果が載らなければ、行った結果を知れないので書けなかったと同じに答える
    const confirmed = (answer ?? Promise.resolve<HostAnswer>({ ok: false, reason: "not-saved" })).then(
      (a): Finished<ActionId> | HostRefused => {
        if (!a.ok) return hostRefused(a)
        if (a.results === undefined || at >= a.results.length) return hostRefused({ reason: "not-saved" })
        return { ok: true, result: a.results[at] as never }
      },
    )
    countSent(confirmed)
    return { ok: true, result: SENT_TO_HOST, next: {}, confirmed }
  }
  // runBulk のアクション 1 つの、アクションと引数と宛先（宛先の要らない物は持たない）
  const stepOf = (s: BulkStep) => ({ action: s.action, args: s.args, ...(s.on === NO_ON ? {} : { on: s.on }) })
  const performById: Actions["performById"] = (id, args, on) => {
    runWaiting()
    const done = run(id, args, on, false)
    if (!done.ok) return done
    commit(done.next)
    if ("confirmed" in done) return { ok: true, result: SENT_TO_HOST, confirmed: done.confirmed }
    return { ok: true, result: done.result }
  }
  return {
    perform: (id, ...[args, on]) => performById(id, args, on) as Performed<typeof id>,
    performById,
    runBulk: steps => {
      runWaiting()
      // 先に今の状態で並び全体を確かめる（断られたら何も行わない）。画面が中身を持っていない行を読むなら、確かめられないので断る。
      // 同じアクションバルクで先に送った物があれば、画面の状態にその変更がまだ無く確かめられないので、これも断る
      if (openStep()?.sentFrom !== undefined) return { ok: false, reason: "no-book", at: 0 }
      const c = ctx()
      const tried = performBulk(
        worldOf(getState()),
        steps.map(s => ({ ...stepOf(s), fill: s.fill, newId: c.newId, now: c.now, today: c.today })),
        c,
      )
      if (!tried.ok) return tried.reason === "needs-rows" ? { ok: false, reason: "no-book", at: tried.at } : tried
      // 通るので、1 つずつ行って入れる（同じ同期の流れなので、常駐へは 1 つのアクションバルクで送る）。fill は行った結果で当てる
      const results: unknown[] = []
      for (const [i, s] of steps.entries()) {
        const resolved = filled(stepOf(s).args, stepOf(s).on, s.fill, results)
        if ("refused" in resolved) return { ok: false, reason: "refused", detail: resolved.refused, at: i }
        const done = run(s.action, resolved.args, resolved.on, false)
        if (!done.ok) return { ...done, at: i }
        commit(done.next)
        results.push(done.result)
      }
      return { ok: true, results }
    },
    performConfirmed: async (id, ...[args, on]) => {
      const done = run(id, args, on, true)
      if (!done.ok) return done
      commit(done.next)
      if ("confirmed" in done) return (await done.confirmed) as Finished<typeof id> | HostRefused
      const a = await done.answer
      if (a && !a.ok) return hostRefused(a)
      return { ok: true, result: done.result } as Finished<typeof id>
    },
    tryPerform: (id, ...[args, on]) => {
      const done = performIn(worldOf(getState()), id, args, on, ctx())
      if (!done.ok && done.reason === "needs-rows") return { ok: false, reason: "needs-rows" }
      return (done.ok ? { ok: true, result: done.result } : done) as Finished<typeof id>
    },
  }
}
