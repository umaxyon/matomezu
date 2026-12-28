// 画面の状態の store（1 つ）。状態を変えるのは、ここの名前付きの操作と、ここがインスタンスごとに作る部品（unseen・history-steps・held-contents・screen-actions）だけ。
// 画面には読む口（state）と操作（actions）だけを渡し、setState は渡さない。計算は core の純粋な関数に任せる

import { createStore } from "zustand/vanilla"
import { isVisitor, USER } from "../core/actor"
import { addressOf, keepPlace, placeAt } from "../core/address"
import { restoreAllAnnotations, withAnnotations } from "../core/annotation"
import { readLibrary } from "../core/book-read"
import { entersLibraryHistory, filled, laterThan, localDateOf, performBulk } from "../core/bulk"
import type { ActionId, CommandId, MessageKey } from "../core/catalog"
import type { CoreCatalog } from "../core/core-catalog"
import { type ActionContext, type ActionOn, NO_CONTROL_CENTER } from "../core/def/action"
import { type PluginStateDef, stateRead, storedOf } from "../core/def/plugin-state"
import { fail, matomezuError, type Problem, problem } from "../core/errors"
import { homeOver } from "../core/folders"
import { recordsOf } from "../core/folders-books"
import { settledOn, withChanges } from "../core/folders-changes"
import { outsideUnreadable, rawBooksOf } from "../core/folders-unreadable"
import { deepFreeze } from "../core/freeze"
import { changesByCause, irreversibleRowsIn, rowChangesOf } from "../core/history"
import { detectLang, type Lang } from "../core/i18n/i18n"
import type { Refused } from "../core/perform-refusals"
import { performIn } from "../core/perform-world"
import { restoreRecordAnnotationsChanges, withRecordAnnotations } from "../core/record-annotation"
import { restoreCounters, restoreRecords, withCounters, withRecords } from "../core/records"
import { sameData } from "../core/same"
import { keyChangesOf, langOf, restoreSettings, type Settings } from "../core/settings"
import { NO_UNFINISHED, type UnfinishedOn, unfinishedKey } from "../core/unfinished"
import { followLibraryIn, latestScreenOf, NO_SCREEN_DEF, screenOfStage, stageIn } from "../core/window"
import {
  type Actions,
  type BulkStep,
  boundActions,
  type Finished,
  type HostRefused,
  KEY_WAITS,
  NO_DENIED_BY,
  NO_ON,
  NO_REFUSAL_KIND,
  PANE_TEXT_NOT_KEPT,
  type Performed,
  SENT_TO_HOST,
  warnOnce,
  windowActionsOf,
} from "./actions"
import { createClipboardWait } from "./clipboard-wait"
import { called, commandOwner, type Defs, isEnabled, pickerButtonShown } from "./commands"
import {
  type CommandActions,
  calledScreenIdOf,
  givenActions,
  givenDefs,
  givenScreenResets,
  givenScreenWrites,
  givenWindowReads,
  type ResetPluginStateAt,
  type UpdatePluginStateAt,
} from "./commands/def"
import { NO_DIALOG_PREVIEW, NO_STAGE, type OpenedPlace } from "./dialogs"
import { createHeldContents } from "./held-contents"
import { createHistorySteps } from "./history-steps"
import { hostCallsOf } from "./host-calls"
import type { MatomezuInstance } from "./instance"
import { findKey, type KeyTable, keyScopes, keyTable, keyTargetOf } from "./keys"
import type { StoreOptions } from "./options"
import { type OpenedPicker, pickerStays } from "./picker"
import { assemble, type Plugin } from "./plugin"
import {
  locatedPluginValues,
  ownedPluginState,
  type PluginPlace,
  type PluginValues,
  placedOf,
  placeOf,
  pluginPlaceById,
  pluginValueOf,
  pushingIds,
  withPluginValueIn,
} from "./plugin-state"
import { type DataTables, dataOf, replayedOn } from "./replay-local"
import { screenActionsOf } from "./screen-actions"
import {
  booksAndTrashMaker,
  type DoneAction,
  type DoneBulk,
  type HostAnswer,
  initialState,
  type LibraryLoaded,
  type LibraryRows,
  type MatomezuState,
  type ReadonlyStore,
} from "./state"
import { createUnseenChanges } from "./unseen"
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

// 行 a と b が、同じ値の同じ並びか（中身は比べない）
const sameRows = (a: LibraryRows, b: LibraryRows): boolean =>
  a.unreadableBooks === b.unreadableBooks && sameItems(a.pages, b.pages) && sameItems(a.folders, b.folders)
const sameItems = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a === b || (a.length === b.length && a.every((v, i) => v === b[i]))

function startLang(catalog: CoreCatalog, lang: Lang | readonly string[] = []): Lang {
  return detectLang(typeof lang === "string" ? [lang] : lang, catalog.langTags)
}

export function createMatomezuInstance<const Ps extends readonly Plugin[]>(
  options: StoreOptions<Ps>,
): MatomezuInstance<Ps> {
  const { plugins } = options
  const added = options.added ?? []
  const actor = options.actor ?? USER
  let defs: Defs = { ...assemble(plugins, added, options.controlCenter ?? NO_CONTROL_CENTER, options.autoSkin), actor }
  let { controlCenter } = defs
  // 状態 state で、開いている右プレスメニュー picker がまだ開いていられるか
  const stays = (state: MatomezuState, picker: OpenedPicker): boolean =>
    pickerStays(defs.catalog.core, state, picker, pickerButtonShown(defs, state))
  let catalog = defs.catalog.core
  // 設定の言語の項目が選んでいないときの言語
  let fallback = startLang(catalog, options.lang)
  const booksAndTrashOf = booksAndTrashMaker()
  // 書きかけ置き場（鍵 → 書きかけ）。打つたびに描き直さないよう、store の値の外に持つ
  const unfinished = new Map((options.unfinished ?? []).map(u => [unfinishedKey(u), u]))
  // 最後に読んだ行（作ったときは残した行と books の行。知らせを受けたら、その行）。機能台帳を組み直したら読み直す
  let rows = startRows(options)
  // 行 rows を今の機能台帳で読んだ書庫（窓の書庫の表は、起動・知らせ・組み直しのどれも、常駐のエンジンと同じ readLibrary で読む）と、読めない物のフォルダの直下の物
  // 常駐が読めないと決めたブックは判じない。読めないブックは、その warning と、ほかを画面が判じて読めなかった物の和
  // 行も機能台帳も前に読んだときと同じなら、読み直さずに前に読んだ物を返す（知らせの多くは、ページとフォルダの行を変えない）
  let loaded: { rows: LibraryRows; catalog: CoreCatalog; library: LibraryLoaded } | undefined
  const loadRows = (): LibraryLoaded => {
    if (loaded && loaded.catalog === catalog && sameRows(loaded.rows, rows)) return loaded.library
    const library = readRows()
    loaded = { rows, catalog, library }
    return library
  }
  const readRows = (): LibraryLoaded => {
    const host = rows.unreadableBooks ?? []
    const read = readLibrary(catalog, rows.pages, rows.folders, {
      window: true,
      unreadable: new Set(host.map(w => w.params.book ?? "")),
      metaRows: true,
    })
    return {
      library: read.library,
      warnings: [...host, ...read.warnings],
      partial: read.partial,
      catalogHidden: read.catalogHidden,
      unreadableFolder: outsideUnreadable(rows.pages, rows.folders).unreadable,
    }
  }
  const savedSettings = restoreSettings(options.settings)
  const initial =
    options.initial ??
    initialState(booksAndTrashOf, catalog, loadRows(), savedSettings, langOf(catalog, savedSettings, fallback))
  // ビジターの窓は、行ったアクション（その窓の中だけで行えるアクション）を常駐に送らず、ここに溜めて、常駐から読み直すたびに行い直す（窓を閉じるまで。
  // 行い直しで断られた物は捨てる）。画面の履歴にも入れない（元に戻すを持たない）
  const visitorWindow = isVisitor(actor)
  // この窓に開くスクリーンの定義か（ビジターの窓は、定義に shownToVisitors を書いたスクリーンだけ）
  const screenHere = (def: string) => !visitorWindow || catalog.screens.get(def)?.shownToVisitors === true
  let localBulks: DoneBulk[] = []
  // 窓の中だけの書き込みの間（状態の windowOnly が true の間）に溜める物: その間に行ったアクションバルク bulks（常駐に送らず、読み直すたびに本物の上に行い直す）と、
  // それを除いた値 base（始めたときの値。常駐から読み直したら、読んだ物に送り途中の本物の書き込みとビジターの窓の物を行い直した値）。捨てたら base に戻す
  let windowWrites: { bulks: DoneBulk[]; base: DataTables } = { bulks: [], base: dataOf(initial) }
  // 行ったアクションを常駐に送らず窓の中に溜めるか（ビジターの窓と、窓の中だけの書き込みを始めている間）
  const localOnly = () => visitorWindow || getState().windowOnly
  const observe: StoreOptions["observe"] = (bulk, answered) => {
    if (getState().windowOnly) {
      windowWrites.bulks.push(bulk)
      setState({ windowOnlyDone: [...getState().windowOnlyDone, ...bulk.map(done => done.action)] })
      return undefined
    }
    if (visitorWindow) {
      localBulks.push(bulk)
      return undefined
    }
    return options.observe?.(bulk, answered)
  }
  const newId = options.newId ?? (() => crypto.randomUUID())
  // この窓が決める時点（ctx.now）。時計が後ろへ戻っても、前に決めた時点より後にする（laterThan）
  const readClock = options.now ?? (() => new Date().toISOString())
  let lastNow: string | undefined
  const clock = () => {
    const read = readClock()
    lastNow = lastNow === undefined ? read : laterThan(lastNow, read)
    return lastNow
  }
  // 画面の履歴の段に振る、この窓で始めた順の番号（HistoryStep.seq）
  let lastSeq = 0
  const nextSeq = () => ++lastSeq
  // 状態は書き換えさせない（前の状態と変わらない所を共有しているので、その場で書き換えると前の状態まで変わる）。入れるたびに変わった所を凍らせる
  const store = createStore<MatomezuState>()(() => deepFreeze(initial))
  store.subscribe(deepFreeze)
  // 外に渡す購読の口。1 回のコマンドの間（together）に何度書いても、購読には終えたあとに 1 回だけ知らせる（前の値は、始める前の値）。
  // 途中の、半分だけ変わった状態を画面やホストに知らせず、書くたびに画面中の物が計算し直さないため。読む値（getState）は、書いた分を重ねた今の値
  const listeners = new Set<(now: MatomezuState, was: MatomezuState) => void>()
  let before: MatomezuState | null = null // まとめている間だけ: 始める前の値
  store.subscribe((now, was) => {
    if (before === null) for (const l of listeners) l(now, was)
  })
  const together = (fn: () => boolean): boolean => {
    if (before !== null) return fn()
    const was = getState()
    before = was
    try {
      return fn()
    } finally {
      before = null
      const now = getState()
      if (now !== was) for (const l of listeners) l(now, was)
    }
  }
  const state: ReadonlyStore = {
    ...store,
    subscribe: l => {
      const listener = (now: MatomezuState, was: MatomezuState) => l(now, was)
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  // ステージで開いている物・書庫の表・プラグイン状態（書庫アピアランスが見せているフォルダの材料）が替わったら、まだ見ていない画面の履歴の段が見えたかを確かめ直す（下で作る checkSeen）
  state.subscribe((now, was) => {
    if (
      now.window !== was.window ||
      now.books !== was.books ||
      now.folders !== was.folders ||
      now.pluginValues !== was.pluginValues
    )
      checkSeen()
  })
  const { getState, setState } = store
  // 中身を持つ物を待つ所と、窓が中身を持つステージエントリ（held-contents.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const { heldEntries, actions: heldActions } = createHeldContents({
    catalog: () => catalog,
    getState,
    setState,
    subscribe: state.subscribe,
  })
  // 時点と日付は、時計を 1 回読んだ同じ時点から決める（日付の変わり目でずれない）
  const ctx = (): Omit<ActionContext, "naming"> => {
    const now = clock()
    const { lang, windowOnly } = getState()
    const inWindowOnly = windowOnly ? { inWindowOnly: true as const } : {}
    return { catalog, controlCenter, lang, newId, now, today: localDateOf(now), actor, ...inWindowOnly }
  }
  // キーバインドの表（利用者の変更が変わったときだけ作り直す）
  let keyCache: { settings: Settings; table: KeyTable } | null = null
  const keysFor = (settings: Settings): KeyTable => {
    if (keyCache?.settings !== settings)
      keyCache = { settings, table: keyTable([...defs.catalog.store.keys.values()], keyChangesOf(catalog, settings)) }
    return keyCache.table
  }
  // 画面の履歴の段とアクションバルク（history-steps.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const {
    openStep,
    opened,
    closeStep,
    record,
    recordLibrary,
    joinBulk,
    sendAlone,
    continueStep,
    moveHistory,
    dropHistory,
  } = createHistorySteps({
    getState,
    setState,
    catalog: () => catalog,
    observe,
    nextSeq,
    dropHeld: () => dropHeld(),
    localOnly,
  })
  // まだ見ていない、AI とほかの窓の変更（unseen.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const {
    checkSeen,
    dropOverwritten,
    addForeign,
    reset: resetUnseen,
  } = createUnseenChanges({
    getState,
    setState,
    catalog: () => catalog,
    storeCatalog: () => defs.catalog.store,
    nextSeq,
    options,
  })
  // アクションを行い、入れる状態の差分を返す（入れるのは呼んだ側。ほかの変更と一度に入れられるように）。
  // answered は、常駐の断りを呼び手が答えで受けて知らせるか（performConfirmed）
  const run = (
    id: string,
    args: unknown,
    on: ActionOn | undefined,
    answered: boolean,
  ):
    | { ok: true; result: unknown; next: Partial<MatomezuState>; answer: Promise<HostAnswer> | undefined }
    | {
        ok: true
        result: typeof SENT_TO_HOST
        next: Partial<MatomezuState>
        confirmed: Promise<Finished<ActionId> | HostRefused>
      }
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
    if (openStep()?.sentFrom !== undefined) return sendAhead(id, args, on)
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
    if (!done.ok) return done.reason === "needs-rows" ? sendAhead(id, args, on) : done
    const sent: DoneAction = { action: id, args, ...(on ? { on } : {}), ids, lang: c.lang, now: c.now, today: c.today }
    const answer = catalog.actions.get(id)?.bulk === "alone" ? sendAlone(sent, answered) : joinBulk(sent, answered)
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
      const target = catalog.actions.get(id)?.target
      // 戻せないタイプの物を作る・変える・消す変わりは、画面の履歴に入れない
      const irreversible = irreversibleRowsIn(catalog, rowChangesOf({ pages, folders }, done.changes)).length > 0
      if (irreversible) opened().irreversible = true
      if (target === "library" || target === "settings") {
        next.window = followLibraryIn(window, catalog, { books: both.books, ...tables }, recordsNow, {
          books,
          pages,
          folders,
        })
        // 画面の履歴に入れないアクション（戻す・やり直す・ゴミ箱から消すなど）と、戻せないタイプの物を作る・消す変わりが消した物は、
        // その前の値を画面の履歴の段に残さないので捨てる。
        // 設定が対象のアクションが変える書庫（言語を初めて選んで付けた番号）も、常駐が書庫を整えるときと同じく、画面の履歴に入れない
        if (target === "settings" || !entersLibraryHistory(catalog.actions.get(id)) || irreversible)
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
        const recorded = catalog.actions.get(id)?.history !== false && !irreversible
        if (recorded) {
          for (const [outermost, c] of Object.entries(caused)) record(outermost, { pages, folders }, own, c.also)
          if (done.actionChanges) dropOverwritten(mine, tables)
        }
        // 画面の履歴に入れないアクション（ロックの掛け外しなど）が上書きした物は、その前の値を画面の履歴の段に残さないので捨てる
        else if (Object.keys(changesByCause({ pages, folders }, tables, done.changes)).length > 0)
          dropOverwritten({ pages, folders }, tables)
        // 変わったブック（参照エントリを同じ書き込みで外したほかのブックも）・ブックの外のページと、参照エントリが指す先に、全部のステージを合わせる
        next.window = followLibraryIn(window, catalog, { books: both.books, ...tables }, recordsNow, {
          books,
          pages,
          folders,
        })
      }
    }
    if (done.settings) {
      next.settings = done.settings
      next.lang = langOf(catalog, done.settings, fallback)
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
    const warn = (message: MessageKey) => warnOnce(getState(), actions, message)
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
  // アクションを画面で先に行わずに常駐へ送る（状態は変えず、id は常駐が振る）。答えは、常駐が行った結果か断り。ホストが無ければ断る
  const sendAhead = (
    id: string,
    args: unknown,
    on: ActionOn | undefined,
  ):
    | {
        ok: true
        result: typeof SENT_TO_HOST
        next: Partial<MatomezuState>
        confirmed: Promise<Finished<ActionId> | HostRefused>
      }
    | Refused => {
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
    }
    const alone = catalog.actions.get(id)?.bulk === "alone"
    const bulk = alone ? undefined : opened()
    const at = bulk ? bulk.done.length : 0
    // 画面に出していないので、断りは呼び手が答え（confirmed）で受ける
    const answer = alone ? sendAlone(sent, true) : joinBulk(sent, true)
    if (bulk && bulk.sentFrom === undefined) bulk.sentFrom = at
    // 常駐が行えたと答えても、そのアクションの結果が載らなければ、行った結果を知れないので書けなかったと同じに答える
    const confirmed = (answer ?? Promise.resolve<HostAnswer>({ ok: false, reason: "not-saved" })).then(
      (a): Finished<ActionId> | HostRefused => {
        if (!a.ok) return hostRefused(a)
        if (a.results === undefined || at >= a.results.length) return hostRefused({ reason: "not-saved" })
        return { ok: true, result: a.results[at] as never }
      },
    )
    sentAwaiting++
    const answered = () => {
      sentAwaiting--
      // 答えを待っていた所（プラグインの whenRestored・whenPerformed など。この後ろに付いている）が済んでから、並べたコマンドを行う
      if (sentAwaiting === 0) queueMicrotask(runHeld)
    }
    void confirmed.then(answered, answered)
    return { ok: true, result: SENT_TO_HOST, next: {}, confirmed }
  }
  // 常駐へ送って、まだ答えの来ないアクションの数と、その間に呼ばれた whileSent: "waits" のコマンド（1 つだけ。答えが来るまでに続けて呼ばれた物は捨てる。
  // 連打した元に戻すが、答えが来たとたんにまとめて戻さないように）
  let sentAwaiting = 0
  let held: { stage: string; id: CommandId; args: unknown[] } | null = null
  // 並べたコマンドを捨てる（答えを待つ間にほかのコマンドを行ったか、利用者の操作が履歴に入ったとき。並べた元に戻すが、押した時に戻すはずだった物と違う物を戻さないように）
  const dropHeld = () => {
    held = null
  }
  // 答えを待つ物が無くなったら、並べたコマンドを行う
  const runHeld = () => {
    if (sentAwaiting > 0 || held === null) return
    const next = held
    held = null
    runCommand(next.stage, next.id, ...next.args)
  }
  // 状態の差分を入れる（何も変わらなければ知らせない）。開いたステージが無くなったダイアログと右クリックのメニューは閉じ、そのステージごとのプラグイン状態は消す。
  // 右プレスメニューは、どの差分でも、開けなくなった・見せていた物が替わったなら閉じる（右プレスボタンの when は何を読むか決まっていない）
  const commit = (next: Partial<MatomezuState>) => {
    if (Object.keys(next).length === 0) return
    const { dialog, contextMenu, picker } = getState()
    const stages = next.window?.screens.flatMap(s => s.stages?.stages ?? [])
    // 開いたステージ（ステージを持たずに開いたダイアログは、開いたスクリーン）が無くなったか
    const screensNow = next.window?.screens
    const gone = (opened: OpenedPlace | null) => {
      if (opened === null) return false
      if (opened.stage !== NO_STAGE) return stages !== undefined && !stages.some(s => s.id === opened.stage)
      return screensNow !== undefined && !screensNow.some(s => s.id === opened.screen)
    }
    const values = next.pluginValues ?? getState().pluginValues
    const kept = stages && Object.keys(values.stages).filter(id => stages.some(s => s.id === id))
    // 閉じたスクリーンのプラグイン状態も消す
    const opened = next.window?.screens
    const keptScreens = opened && Object.keys(values.screens).filter(id => opened.some(s => s.id === id))
    const fewer =
      (kept !== undefined && kept.length < Object.keys(values.stages).length) ||
      (keptScreens !== undefined && keptScreens.length < Object.keys(values.screens).length)
    setState({
      ...next,
      ...(gone(dialog) ? { dialog: null } : {}),
      ...(gone(contextMenu) ? { contextMenu: null } : {}),
      ...(picker && !("picker" in next) && !stays({ ...getState(), ...next }, picker) ? { picker: null } : {}),
      ...(fewer
        ? {
            pluginValues: {
              ...values,
              stages: kept ? Object.fromEntries(kept.map(id => [id, values.stages[id] ?? {}])) : values.stages,
              screens: keptScreens
                ? Object.fromEntries(keptScreens.map(id => [id, values.screens[id] ?? {}]))
                : values.screens,
            },
          }
        : {}),
    })
  }
  // 今の画面の場所（画面の場所に入れるプラグイン状態の値も）
  const addressNow = () => {
    const { window, pluginValues } = getState()
    const placed = defs.catalog.store.pluginStates
    return addressOf(
      window,
      stage => placedOf(placed, "stage", pluginValues.stages[stage]),
      placedOf(placed, "window", pluginValues.window),
      screen => placedOf(placed, "screen", pluginValues.screens[screen]),
    )
  }
  // ステージ stage が窓のどれかのブックスクリーンにあるか
  const inWindow = (stage: string) => stageIn(getState().window, stage) !== undefined
  // 場所 at（ステージか、ステージを持たないスクリーン）から開く、ダイアログ・右クリックのメニューの開いた場所: ステージからなら、そのステージと、それを並べているスクリーン。
  // スクリーンからなら、ステージは持たない。at が窓に無ければ undefined
  const placeOpenedFrom = (at: string): OpenedPlace | undefined => {
    const win = getState().window
    const screen = screenOfStage(win, at)?.id ?? win.screens.find(s => s.id === at)?.id
    return screen === undefined ? undefined : { stage: inWindow(at) ? at : NO_STAGE, screen }
  }
  let toasts = 0 // トーストの id の番号（出すたびに 1 つ進める）
  // クリップボードを使うコマンドが、続くブラウザのクリップボードのイベントを待つ所（clipboard-wait.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const {
    wait,
    runWaiting,
    clipboardUseOf,
    clipboardFor,
    clipboardEvent,
    copyInEvent,
    receivePastedFiles,
    receivePastedClip,
  } = createClipboardWait({
    storeCatalog: () => defs.catalog.store,
    coreCatalog: () => defs.catalog.core,
    runCommand: (stage, id, ...args) => runCommand(stage, id, ...args),
    setWindowClip: windowClip => setState({ windowClip }),
    options,
  })
  // プラグイン状態の宣言 id の値を value にした値の組 values（plugin-state.ts の withPluginValueIn。今の台帳の宣言と今の窓で決める）
  const withPluginValue = (values: PluginValues, id: string, at: PluginPlace, value: unknown): PluginValues =>
    withPluginValueIn(defs.catalog.store.pluginStates, getState().window, values, id, at, value)
  // プラグイン状態の値を next にする（右プレスメニューを開けなくなった・見せていた物が替わったなら閉じる: store/picker.ts）
  const writePluginValues = (next: PluginValues) => {
    const { picker } = getState()
    const closes = picker && !stays({ ...getState(), pluginValues: next }, picker)
    setState({ pluginValues: next, ...(closes ? { picker: null } : {}) })
  }
  const setPluginStates = (changes: readonly (readonly [id: string, at: PluginPlace, value: unknown])[]) => {
    const now = getState().pluginValues
    const next = changes.reduce((v, [id, at, value]) => withPluginValue(v, id, at, value), now)
    if (next !== now) writePluginValues(next)
  }
  const setPluginState = (id: string, at: PluginPlace, value: unknown) => setPluginStates([[id, at, value]])
  const setPluginStateById = (
    id: string,
    value: unknown,
    caller: { screen?: string; screenDef?: string; stage?: string; ifNow?: { value: unknown } },
  ): boolean => {
    const at = pluginPlaceById(defs.catalog.store.pluginStates, getState().window, id, value, caller)
    if (at === null) return false
    const def = defs.catalog.store.pluginStates.get(id)
    if (caller.ifNow !== undefined && def !== undefined) {
      const now = pluginValueOf(getState().pluginValues, at, def) ?? def.default
      if (!sameData(now, caller.ifNow.value)) return false
    }
    setPluginState(id, at, value)
    return true
  }
  // 行っている最中のコマンドの、まだ store に書いていないプラグイン状態を書く関数（外から内の順。run の中から command で呼んだコマンドは、外のコマンドの 1 回の中として行う。
  // 呼ぶ前に外の分を書き、内が外の書いた値を読めて、外が後から内の値を古い値で上書きしないようにする。知らせは together で 1 回）
  const runs: (() => void)[] = []
  // コマンドを行う（command の中身。クリップボードのイベントの中でも呼ぶ）
  const runCommand = (stage: string, id: CommandId, ...args: unknown[]): boolean =>
    together(() => {
      // continueStep で続けている画面の履歴の段は、このコマンドが行うアクションを足すまで閉じない。run の中から呼んだコマンドは、外のコマンドの画面の履歴の段に入れる
      if (runs.length === 0 && !openStep()?.continued) closeStep()
      const state = getState()
      const call = called(defs, state, stage, id)
      if (!call || !isEnabled(defs, state, stage, id, args[0])) return false
      const owner = commandOwner(id)
      // 1 回のコマンドで複数の値を書いても、store には 1 回で書く（途中の、片方だけ変わった状態を知らせない）。読む値は、書いた分を重ねたもの
      const pending: [string, PluginPlace, unknown][] = []
      const working = () =>
        pending.reduce((v, [id, st, value]) => withPluginValue(v, id, st, value), getState().pluginValues)
      // 呼ばれた場所の、宣言 stateDef の値を next にする（undefined なら消す）
      const writeHere = (
        stateDef: PluginStateDef<unknown>,
        next: (own: PluginStateDef<unknown>, at: PluginPlace) => unknown,
      ) => {
        const own = ownedPluginState(owner, stateDef)
        // スクリーンごとの宣言は、呼ばれた場所のスクリーンの値
        const at = placeOf(own.scope, { stage, screen: calledScreenIdOf(call.ctx) })
        const value = next(own, at)
        withPluginValue(working(), own.id, at, value) // 書く前に、範囲と形を確かめる
        pending.push([own.id, at, value])
      }
      const updatePluginState: CommandActions["updatePluginState"] = (stateDef, change, at) => {
        if (at === undefined)
          return writeHere(stateDef, (own, place) =>
            storedOf(change(stateRead(stateDef, pluginValueOf(working(), place, own)))),
          )
        const screen = latestScreenOf(getState().window, at.screenDef)
        if (screen !== null) updatePluginStateAt(screen, stateDef, change)
      }
      const resetPluginState = (stateDef: PluginStateDef<unknown>) => writeHere(stateDef, () => undefined)
      // ほかの場所 to（スクリーンごとの宣言ならスクリーン、ステージごとの宣言ならステージ）の宣言の値（base のコマンドだけが updatePluginStateAtOf で使う）
      const updatePluginStateAt: UpdatePluginStateAt = (to, stateDef, change) => {
        const own = ownedPluginState(owner, stateDef)
        // 渡した場所に書くのはスクリーンごとかステージごとの宣言だけ（窓の範囲の宣言を、渡した場所に書くと読み違えるため）
        if (own.scope === "window") fail("E124", { id: own.id, scope: own.scope, need: "use updatePluginState" })
        // 渡した id が宣言の範囲の場所（開いているスクリーンか、窓に在るステージ）でなければ、黙って書かずに落とす
        const win = getState().window
        const placed = own.scope === "screen" ? win.screens.some(s => s.id === to) : stageIn(win, to) !== undefined
        if (!placed) fail("E124", { id: own.id, scope: own.scope, need: `give an open ${own.scope}` })
        const at = to
        const next = storedOf(change(stateRead(stateDef, pluginValueOf(working(), at, own))))
        withPluginValue(working(), own.id, at, next)
        pending.push([own.id, at, next])
      }
      // ほかのスクリーン screen の、スクリーンごとの宣言の値を消す（base のコマンドだけが resetPluginStateAtOf で使う）
      const resetPluginStateAt: ResetPluginStateAt = (screen, stateDef) => {
        const own = ownedPluginState(owner, stateDef)
        if (own.scope !== "screen") fail("E124", { id: own.id, scope: own.scope, need: "use resetPluginState" })
        const at = placeOf(own.scope, { stage, screen })
        withPluginValue(working(), own.id, at, undefined)
        pending.push([own.id, at, undefined])
      }
      const run = call.def.run as (ctx: unknown, actions: CommandActions, args: never) => void
      // 呼ばれた場所（ステージか、スクリーン）に向けた操作
      const given: CommandActions = {
        ...windowActionsOf(actions),
        ...boundActions(actions, stage),
        updatePluginState,
        resetPluginState,
        clipboard: clipboardFor(stage, id, owner),
      }
      givenActions.set(given, actions)
      givenScreenWrites.set(given, updatePluginStateAt)
      givenScreenResets.set(given, resetPluginStateAt)
      givenWindowReads.set(given, () => getState().window)
      givenDefs.set(given, defs)
      const flush = () => {
        if (pending.length === 0) return
        const now = getState().pluginValues
        const next = working()
        pending.length = 0
        if (next !== now) writePluginValues(next)
      }
      runs.push(flush)
      try {
        run(call.ctx, given, args[0] as never)
      } finally {
        runs.pop()
      }
      flush()
      return true
    })
  // runBulk のアクション 1 つの、アクションと引数と宛先（宛先の要らない物は持たない）
  const stepOf = (s: BulkStep) => ({ action: s.action, args: s.args, ...(s.on === NO_ON ? {} : { on: s.on }) })
  // スクリーン・ステージ・見え方・道具を変える操作（screen-actions.ts。機能台帳は組み直しで差し替わるので、getter で渡す）
  const screenActions = screenActionsOf({
    defs: () => defs,
    getState,
    setState,
    commit,
    inWindow,
    placeOpenedFrom,
    screenHere,
    visitorWindow,
  })
  const actions: Actions = {
    perform: (id, ...[args, on]) => actions.performById(id, args, on) as Performed<typeof id>,
    performById: (id, args, on) => {
      runWaiting()
      const done = run(id, args, on, false)
      if (!done.ok) return done
      commit(done.next)
      if ("confirmed" in done) return { ok: true, result: SENT_TO_HOST, confirmed: done.confirmed }
      return { ok: true, result: done.result }
    },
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
    // 1 回のコマンドの書き込みは、購読に 1 回で知らせる（together）
    command: (stage, id, ...args) => {
      // run の中から呼んだコマンドは、外のコマンドの 1 回の中としてその場で行う（待たせた物を行ったり捨てたりしない）
      const outer = runs.at(-1)
      if (outer) {
        outer()
        return runCommand(stage, id, ...args)
      }
      runWaiting()
      // 送ったアクションの答えを待つなら、並べて行ったことにする（キーは次の範囲へ流さない）。押せるかは行う時に見る。もう並べていれば、捨てる
      if (sentAwaiting > 0 && defs.catalog.store.commands.get(id)?.whileSent === "waits") {
        if (!called(defs, getState(), stage, id)) return false
        held ??= { stage, id, args }
        return true
      }
      dropHeld()
      // メニューなどから呼んだ copy・cut: ブラウザに copy のイベントを起こしてもらい、その中で行う（起きなければ、イベントの外で下で行う）
      const ran = copyInEvent(stage, id, args, () => {
        const state = getState()
        return called(defs, state, stage, id) !== null && isEnabled(defs, state, stage, id, args[0])
      })
      if (ran !== undefined) return ran
      return runCommand(stage, id, ...args)
    },
    openDialog: (at, id, ...args) => {
      if (!defs.catalog.store.dialogs.has(id)) fail("E108", { id })
      const place = placeOpenedFrom(at)
      if (place) setState({ dialog: { id, ...place, args: args[0], submitted: 0, preview: NO_DIALOG_PREVIEW } })
    },
    closeDialog: () => {
      if (getState().dialog) setState({ dialog: null })
    },
    previewDialog: preview => {
      const { dialog } = getState()
      if (dialog && (dialog.preview !== NO_DIALOG_PREVIEW || preview !== NO_DIALOG_PREVIEW))
        setState({ dialog: { ...dialog, preview } })
    },
    submitDialog: () => {
      const { dialog } = getState()
      if (dialog) setState({ dialog: { ...dialog, submitted: dialog.submitted + 1 } })
    },
    pressKey: (key, scopes, reach) => {
      const { settings, staleBuild } = getState()
      if (staleBuild) return false // 読み込み直すのを待つ間は、どのキーも効かせない
      const table = keysFor(settings)
      const { stage, open, shown } = keyTargetOf(getState(), catalog)
      for (const scope of keyScopes(open, scopes, shown, reach)) {
        const hit = findKey(table, scope, key)
        if (!hit) continue
        const { command, args } = hit.binding
        const given = args === undefined ? [] : [args]
        // クリップボードを使うコマンドは、ブラウザがそのキーで同じ種類のクリップボードのイベントを起こすなら、行わずに待たせる（その場で使えなければ、次の範囲の同じキーを探す）。
        // イベントを起こさないキーに替えてあれば、下で、イベントの外でその場で行う
        const use = clipboardUseOf(command)
        const raised = options.clipboardEventOf?.(key)
        if (use !== undefined && raised !== undefined && (raised === "paste") === (use === "paste")) {
          const state = getState()
          if (
            !called(defs, state, stage, command as CommandId) ||
            !isEnabled(defs, state, stage, command as CommandId, given[0])
          )
            continue
          wait({ stage, id: command as CommandId, args: given, use })
          return KEY_WAITS
        }
        const call = actions.command as (stage: string, id: string, ...args: unknown[]) => boolean
        // その場で使えないコマンドなら、次の範囲の同じキーを探す
        if (call(stage, command, ...given)) return true
      }
      return false
    },
    // 右クリックのメニューと右プレスメニューは同時に開かない（開くと、右プレスメニューを閉じる）
    openContextMenu: (from, id, target, at, opens = "down") => {
      const place = placeOpenedFrom(from)
      if (!place) return
      commit({ contextMenu: { id, ...place, target, at, opens }, ...(getState().picker ? { picker: null } : {}) })
    },
    closeContextMenu: () => {
      if (getState().contextMenu) setState({ contextMenu: null })
    },
    showToast: toast => {
      const id = `toast-${++toasts}`
      setState({ toasts: [...getState().toasts, { ...toast, id }] })
      return id
    },
    dismissToast: id => {
      const { toasts: now } = getState()
      if (now.some(t => t.id === id)) setState({ toasts: now.filter(t => t.id !== id) })
    },
    tryPerform: (id, ...[args, on]) => {
      const done = performIn(worldOf(getState()), id, args, on, ctx())
      if (!done.ok && done.reason === "needs-rows") return { ok: false, reason: "needs-rows" }
      return (done.ok ? { ok: true, result: done.result } : done) as Finished<typeof id>
    },
    ...heldActions,
    ...screenActions,
    receivePastedFiles,
    receivePastedClip,
    continueStep,
    moveHistory,
    dropHistory,
  }
  // 読み直した・行い直した値 data を入れる（行い直した値と、ホストが知らせた値 also は、無いか変わっていなければ今の値のまま）
  const commitData = (
    data: DataTables,
    also: {
      warnings?: MatomezuState["unreadable"]
      partial?: MatomezuState["partial"]
      catalogHidden?: MatomezuState["catalogHidden"]
      unreadableFolder?: MatomezuState["unreadableFolder"]
      touched?: MatomezuState["touched"] | undefined
      participantCalls?: MatomezuState["participantCalls"] | undefined
      participantReady?: MatomezuState["participantReady"] | undefined
      participantLive?: MatomezuState["participantLive"] | undefined
      recordedCalls?: MatomezuState["recordedCalls"] | undefined
      tendedRecords?: MatomezuState["tendedRecords"] | undefined
    },
  ) => {
    const now = getState()
    const tables = { pages: data.pages, folders: data.folders }
    const { books, trash } = booksAndTrashOf(tables)
    const kept = <T>(next: T | undefined, current: T): T =>
      next === undefined || sameData(next, current) ? current : next
    const settings = kept(data.settings, now.settings)
    const annotations = kept(data.annotations, now.annotations)
    const recordAnnotations = kept(data.recordAnnotations, now.recordAnnotations)
    const bookAnnotations = kept(data.bookAnnotations, now.bookAnnotations)
    const records = kept(data.records, now.records)
    const counters = kept(data.counters, now.counters)
    const unreadable = kept(also.warnings, now.unreadable)
    const partial = kept(also.partial, now.partial)
    const catalogHidden = kept(also.catalogHidden, now.catalogHidden)
    const unreadableFolder = kept(also.unreadableFolder, now.unreadableFolder)
    const touched = kept(also.touched, now.touched)
    const participantCalls = kept(also.participantCalls, now.participantCalls)
    const participantReady = kept(also.participantReady, now.participantReady)
    const participantLive = kept(also.participantLive, now.participantLive)
    const recordedCalls = kept(also.recordedCalls, now.recordedCalls)
    const tendedRecords = kept(also.tendedRecords, now.tendedRecords)
    // 入れた値と、それで見えた変更の履歴を、1 回で知らせる
    together(() => {
      commit({
        ...(touched === now.touched ? {} : { touched }),
        ...(participantCalls === now.participantCalls ? {} : { participantCalls }),
        ...(participantReady === now.participantReady ? {} : { participantReady }),
        ...(participantLive === now.participantLive ? {} : { participantLive }),
        ...(recordedCalls === now.recordedCalls ? {} : { recordedCalls }),
        ...(tendedRecords === now.tendedRecords ? {} : { tendedRecords }),
        ...(tables.pages === now.pages ? {} : { pages: tables.pages }),
        ...(tables.folders === now.folders ? {} : { folders: tables.folders }),
        ...(trash === now.trash ? {} : { trash }),
        ...(books === now.books ? {} : { books }),
        ...(tables.pages === now.pages && tables.folders === now.folders
          ? {}
          : { window: followLibraryIn(now.window, catalog, { books, ...tables }, records, now) }),
        ...(settings === now.settings ? {} : { settings, lang: langOf(catalog, settings, fallback) }),
        ...(annotations === now.annotations ? {} : { annotations }),
        ...(recordAnnotations === now.recordAnnotations ? {} : { recordAnnotations }),
        ...(bookAnnotations === now.bookAnnotations ? {} : { bookAnnotations }),
        ...(records === now.records ? {} : { records }),
        ...(counters === now.counters ? {} : { counters }),
        ...(unreadable === now.unreadable ? {} : { unreadable }),
        ...(partial === now.partial ? {} : { partial }),
        ...(catalogHidden === now.catalogHidden ? {} : { catalogHidden }),
        ...(unreadableFolder === now.unreadableFolder ? {} : { unreadableFolder }),
      })
      checkSeen()
      return true
    })
  }
  const instance: MatomezuInstance<Ps> = {
    ...defs,
    actor,
    plugins: [...plugins, ...added] as readonly Plugin[] as Ps,
    added,
    state,
    actions,
    receive: (world, replay, change) => {
      rows = {
        pages: world.pages,
        folders: world.folders,
        ...(world.unreadableBooks ? { unreadableBooks: world.unreadableBooks } : {}),
      }
      const found = loadRows()
      const now = getState()
      // 知らせに無い物の今の値（窓の中だけの書き込みを始めていれば、それを除いた値）
      const was = getState().windowOnly ? windowWrites.base : now
      // 確かめた状態の表（中身の同じページ・フォルダは、今の値に寄せる。組んだブックも同じ値のままになる）
      const tables = settledOn(found.library, now)
      // よその変更を、まだ見ていない変更に足す（確かめた状態の表から比べる）
      addForeign(change, tables)
      const read: DataTables = {
        pages: tables.pages,
        folders: tables.folders,
        settings: restoreSettings(world.settings),
        annotations: restoreAllAnnotations(world.annotations),
        recordAnnotations:
          world.recordAnnotations === undefined
            ? was.recordAnnotations
            : withRecordAnnotations({}, restoreRecordAnnotationsChanges(world.recordAnnotations)),
        bookAnnotations:
          world.bookAnnotations === undefined ? was.bookAnnotations : restoreAllAnnotations(world.bookAnnotations),
        records: world.records === undefined ? was.records : restoreRecords(world.records),
        counters: world.counters === undefined ? was.counters : restoreCounters(world.counters),
      }
      // 読み直した状態の上で、送り途中の本物の書き込みを先に、ビジターの窓の物をその上に行い直す。投げるアクションバルクは、断られたものと同じに落とし、あとの行い直しを続ける。
      // 送り途中の物は、ここでは知らせない（送る列には残り、常駐が断れば、その答えで列が知らせる。常駐が行えば、次の状態に戻ってくる）。ビジターの窓の物で断られた物は捨てる
      const replayDeps = { catalog, controlCenter, lang: getState().lang, actor, newId }
      const real = replayedOn(read, [...replay, ...localBulks], now, replayDeps)
      if (real.refused.size > 0) localBulks = localBulks.filter(b => !real.refused.has(b))
      // 窓の中だけの書き込みは、その上に行い直す（断られた物も捨てずに持ち、次に読み直したときにまた行う）
      let data = real.data
      if (getState().windowOnly) {
        windowWrites.base = real.data
        data = replayedOn(real.data, windowWrites.bulks, now, { ...replayDeps, inWindowOnly: true }).data
      }
      commitData(data, {
        warnings: found.warnings,
        partial: found.partial,
        catalogHidden: found.catalogHidden,
        unreadableFolder: found.unreadableFolder,
        touched: world.touched,
        participantCalls: world.participantCalls,
        participantReady: world.participantReady,
        participantLive: world.participantLive,
        recordedCalls: world.recordedCalls,
        tendedRecords: world.tendedRecords,
      })
    },
    startWindowOnly: () => {
      if (getState().windowOnly) return
      // 開いているアクションバルクは、始める前の物なので本物として送る
      closeStep()
      windowWrites = { bulks: [], base: dataOf(getState()) }
      setState({ windowOnly: true, windowOnlyDone: [] })
    },
    dropWindowOnly: () => {
      if (!getState().windowOnly) return
      // 開いているアクションバルクは、始めてから行った物なので窓の中に溜めてから捨てる
      closeStep()
      const { base } = windowWrites
      windowWrites = { bulks: [], base }
      // 始めていない値と、捨てた値を、1 回で知らせる
      together(() => {
        setState({ windowOnly: false, windowOnlyDone: [] })
        // settledOn は、表が変わらなければ今の状態を丸ごと返すので、表だけを取る
        const { pages, folders } = settledOn(base, getState())
        commitData({ ...base, pages, folders }, {})
        return true
      })
    },
    windowOnly: () => getState().windowOnly,
    checkSeen,
    heldEntries,
    clipboardEvent,
    ...hostCallsOf(options, { catalog: () => catalog, pages: () => getState().pages }),
    ...(options.startupError ? { startupError: options.startupError } : {}),
    ...(options.drawRequest ? { drawRequest: options.drawRequest } : {}),
    ...(options.unreadableNotice ? { unreadableNotice: options.unreadableNotice } : {}),
    address: () => addressNow(),
    locate: named => {
      // この窓に開かないスクリーンは、画面の場所が名指しても開かない
      const shown = named.screens.filter(s => s.def === NO_SCREEN_DEF || screenHere(s.def))
      const address =
        shown.length === named.screens.length
          ? named
          : { ...named, screens: shown, order: named.order.filter(id => shown.some(s => s.id === id)) }
      const now = getState()
      if (sameData(addressNow(), address)) {
        const kept = keepPlace(now.window)
        if (kept !== now.window) commit({ window: kept })
        return
      }
      const win = placeAt(catalog, { pages: now.pages, folders: now.folders }, now.window, address)
      const pluginValues = locatedPluginValues(defs.catalog.store.pluginStates, win, address, now.pluginValues)
      commit({
        ...(win === now.window ? {} : { window: win }),
        ...(sameData(pluginValues, now.pluginValues) ? {} : { pluginValues }),
      })
    },
    setPluginState,
    setPluginStateById,
    setPluginStates,
    pushing: () => pushingIds(defs.catalog.store.pluginStates),
    setEditLock: (key, lock) => {
      const { [key]: now, ...rest } = getState().editLocks
      if (!lock) {
        if (now) setState({ editLocks: rest })
      } else if (!now || !sameData(now, lock)) setState({ editLocks: { ...rest, [key]: lock } })
    },
    setTending: (key, ids) => {
      const { [key]: now, ...rest } = getState().tending
      if (ids.length === 0) {
        if (now) setState({ tending: rest })
      } else if (!now || !sameData(now, ids)) setState({ tending: { ...rest, [key]: ids } })
    },
    startWindow: () => {
      const perform = actions.perform as (id: string, args: unknown) => unknown
      const opened = { lang: getState().lang }
      for (const a of catalog.actions.values()) {
        const args = a.runsAtWindowStart?.(opened, catalog)
        if (args != null) perform(a.id, args)
      }
    },
    setStaleBuild: staleBuild => setState({ staleBuild }),
    setUpdateStatus: updateStatus => setState({ updateStatus }),
    setHostStatus: hostStatus => setState({ hostStatus }),
    setAiPrograms: aiPrograms => setState({ aiPrograms }),
    setHostPeers: hostPeers => setState({ hostPeers }),
    setHostPlugins: hostPlugins => setState({ hostPlugins }),
    setPickerMenu: pickerMenu => {
      const now = getState()
      if (pickerMenu.length === now.pickerMenu.length && pickerMenu.every((c, i) => c === now.pickerMenu[i])) return
      const { picker } = now
      const closes = picker && !stays({ ...now, pickerMenu }, picker)
      setState({ pickerMenu, ...(closes ? { picker: null } : {}) })
    },
    addStoppedPlugins: plugins => {
      const { stoppedPlugins } = getState()
      if (plugins.every(p => stoppedPlugins.has(p))) return
      setState({ stoppedPlugins: new Set([...stoppedPlugins, ...plugins]) })
    },
    setPendingMessages: pendingMessages => setState({ pendingMessages }),
    setPermissionAsks: permissionAsks => setState({ permissionAsks }),
    setToolDenials: toolDenials => setState({ toolDenials }),
    unfinished: key => unfinished.get(key) ?? NO_UNFINISHED,
    holdUnfinished: u => {
      unfinished.set(unfinishedKey(u), u)
    },
    dropUnfinished: key => {
      unfinished.delete(key)
    },
    unfinishedToCarry: () => {
      const { pages, books, trash, records } = getState()
      const there = (on: UnfinishedOn | undefined) =>
        on === undefined ||
        ("page" in on && pages[on.page] !== undefined) ||
        ("book" in on && (books[on.book] !== undefined || trash[on.book] !== undefined)) ||
        ("record" in on && records[on.record.kind]?.[on.record.id] !== undefined)
      const owners = new Set(instance.plugins.map(p => p.id))
      return [...unfinished.values()].filter(u => owners.has(u.plugin) && there(u.on))
    },
    setOffline: offline => {
      if (getState().offline !== offline) setState({ offline })
    },
    setCanGoBack: can => {
      if (getState().canGoBack !== can) setState({ canGoBack: can })
    },
    setLastWindow: last => {
      if (getState().lastWindow !== last) setState({ lastWindow: last })
    },
    keys: () => keysFor(getState().settings),
    use: (more, check) => {
      const failed: Problem[] = []
      let used: Plugin[] = []
      let next = assemble(plugins, added, options.controlCenter ?? NO_CONTROL_CENTER, options.autoSkin)
      for (const p of more) {
        try {
          const tried = assemble(
            plugins,
            [...added, ...used, p],
            options.controlCenter ?? NO_CONTROL_CENTER,
            options.autoSkin,
          )
          check?.(plugins, [...added, ...used, p])
          used = [...used, p]
          next = tried
        } catch (error) {
          failed.push(problem("E318", { plugin: p.id, reason: error instanceof Error ? error.message : String(error) }))
        }
      }
      if (failed.length > 0) throw matomezuError(problem("E317", { count: failed.length }), failed)
      // 開いていたスクリーンは、組み直したあとに同じ場所へ当てはめ直す
      const at = addressNow()
      defs = { ...next, actor }
      controlCenter = next.controlCenter
      catalog = next.catalog.core
      keyCache = null
      fallback = startLang(catalog, options.lang)
      Object.assign(instance, next, { plugins: [...plugins, ...added, ...used], added: [...added, ...used] })
      resetUnseen()
      const { settings } = getState()
      setState(initialState(booksAndTrashOf, catalog, loadRows(), settings, langOf(catalog, settings, fallback)), true)
      instance.locate(at)
    },
  }
  return instance
}

// 作ったときに読む行: 残した行 saved と、books を分けた行（core/folders-books.ts の recordsOf）。
// 書庫ホームの行が無ければ（ホストの無い窓とテスト。常駐の置き場所はいつも持つ）、どのフォルダ（ゴミ箱も）にも持たれていないブックを並べた書庫ホームの行を足す
function startRows(options: Pick<StoreOptions, "saved" | "books">): LibraryRows {
  const made = (options.books ?? []).map(recordsOf)
  const pages = [...(options.saved?.pages ?? []), ...made.flatMap(r => r.pages)]
  const folders = [...(options.saved?.folders ?? []), ...made.flatMap(r => r.folders)]
  const told = options.saved?.unreadableBooks
  const unreadableBooks = told ? { unreadableBooks: told } : {}
  const roleOf = (f: unknown) => (f as { folderRole?: unknown } | null)?.folderRole
  if (folders.some(f => roleOf(f) === "home")) return { pages, folders, ...unreadableBooks }
  const held = new Set(
    folders.flatMap(f => {
      const lineup = (f as { lineup?: unknown } | null)?.lineup
      return Array.isArray(lineup) ? lineup.map(r => (r as { id?: unknown } | null)?.id) : []
    }),
  )
  const books = rawBooksOf(pages, folders).flatMap(b => {
    const id = (b as { id?: unknown } | null)?.id
    return typeof id === "string" && !held.has(id) ? [{ id }] : []
  })
  return { pages, folders: [...folders, homeOver(books)], ...unreadableBooks }
}
