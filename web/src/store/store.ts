// 画面の状態の store（1 つ）。状態を変えるのは、ここの名前付きの操作と、ここから作るまだ見ていない変更（unseen.ts）だけ。
// 画面には読む口（state）と操作（actions）だけを渡し、setState は渡さない。計算は core の純粋な関数に任せる

import { createStore } from "zustand/vanilla"
import { isVisitor, USER } from "../core/actor"
import { addressOf, keepPlace, placeAt } from "../core/address"
import { restoreAllAnnotations, withAnnotations } from "../core/annotation"
import { NO_ASSET_URL, NO_PLUGIN_FILE_URL, pagesUsingAsset } from "../core/assets"
import { findReference } from "../core/book"
import { readLibrary } from "../core/book-read"
import { bulkActionOf, entersLibraryHistory, filled, laterThan, localDateOf, performBulk } from "../core/bulk"
import type { ActionId, CommandId, MessageKey } from "../core/catalog"
import type { CoreCatalog } from "../core/core-catalog"
import { type ActionContext, type ActionOn, NO_CONTROL_CENTER } from "../core/def/action"
import { type PluginStateDef, stateRead, storedOf } from "../core/def/plugin-state"
import { fail, matomezuError, type Problem, problem } from "../core/errors"
import { homeOver, isHeld } from "../core/folders"
import { holdsContents, recordsOf } from "../core/folders-books"
import { settledOn, withChanges } from "../core/folders-changes"
import { openableBookMetaIn, outsideBinderMetaIn, outsidePageMetaIn } from "../core/folders-tree"
import { outsideUnreadable, rawBooksOf } from "../core/folders-unreadable"
import { deepFreeze } from "../core/freeze"
import { heldEntriesIn } from "../core/held"
import { changesByCause, irreversibleRowsIn, rowChangesOf } from "../core/history"
import { detectLang, type Lang } from "../core/i18n/i18n"
import { openablePage, openablePageMeta } from "../core/library"
import type { Refused } from "../core/perform-refusals"
import { performIn } from "../core/perform-world"
import type { ItemPage } from "../core/placed"
import { restoreRecordAnnotationsChanges, withRecordAnnotations } from "../core/record-annotation"
import { restoreCounters, restoreRecords, withCounters, withRecords } from "../core/records"
import { sameData } from "../core/same"
import { keyChangesOf, langOf, restoreSettings, type Settings } from "../core/settings"
import { NO_PAGE, NOTHING_OPENED, openedBookMeta, openedEntry, shownPageId } from "../core/stage"
import {
  closePrintPreview,
  endBackground,
  openPrintPreview,
  previewEditing,
  select,
  setEditing,
  setPreviewArea,
  startBackground,
  stopPlacing,
} from "../core/stage-mode"
import { openBook, openOutsideBinder, openOutsidePage } from "../core/stage-open"
import { panBy, resetView, resize, setArea, setReferenceArea, setStart, zoomTo } from "../core/stage-viewport"
import { NO_UNFINISHED, type UnfinishedOn, unfinishedKey } from "../core/unfinished"
import { NO_WIDE_SEARCH_HITS } from "../core/wide-search"
import {
  closeScreen,
  currentStageOf,
  followLibraryIn,
  issueStage,
  latestScreenOf,
  makeCurrent,
  mapBookScreenOfStage,
  mapScreen,
  mapScreenOfStage,
  markedTransient,
  NO_SCREEN_DEF,
  type OpenedScreen,
  openScreen,
  screenOfStage,
  setArrangement,
  shownBook,
  shownOutsideBinder,
  shownOutsidePage,
  stageIn,
  stagesDefOf,
  type WindowState,
  withinLimits,
  withScreenProps,
} from "../core/window"
import {
  close,
  evenDivider,
  focus,
  MAX_STAGES,
  mapStage,
  moveDivider,
  showBinder,
  showPage,
  showReference,
  split,
  togglePlacing,
  unsplit,
  type Workspace,
} from "../core/workspace"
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
  type Performed,
  SCREEN_REFUSED,
  SENT_TO_HOST,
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
import { createHistorySteps } from "./history-steps"
import { findKey, type KeyTable, keyScopes, keyTable, keyTargetOf } from "./keys"
import { type OpenedPicker, pickerOpenedAt, pickerStays } from "./picker"
import { assemble, type Plugin } from "./plugin"
import {
  keptOutside,
  ownedPluginState,
  type PluginPlace,
  type PluginValues,
  placedOf,
  placeOf,
  pluginPlaceById,
  pluginValueOf,
  pushingIds,
  readPlaced,
  withPluginValueIn,
} from "./plugin-state"
import {
  booksAndTrashMaker,
  type DoneAction,
  type DoneBulk,
  type HostAnswer,
  initialState,
  type LibraryLoaded,
  type LibraryRows,
  type MatomezuInstance,
  type MatomezuState,
  type ReadonlyStore,
  type StoreOptions,
} from "./state"
import { setToolAt } from "./tools-at"
import { createUnseenChanges } from "./unseen"
import { worldOf } from "./world"

// 場所 at（スクリーンの id か、ステージの id）のスクリーン
const screenAt = (win: WindowState, at: string): OpenedScreen | undefined =>
  win.screens.find(s => s.id === at) ?? screenOfStage(win, at)

// ホストの断り a を、呼び手に返す形にする
const hostRefused = (a: { reason: string; kind?: string; message?: string; permission?: string }): HostRefused => ({
  ok: false,
  reason: a.reason,
  kind: a.kind ?? NO_REFUSAL_KIND,
  ...(a.message === undefined ? {} : { message: a.message as MessageKey }), // 常駐の engine が、この窓と同じカタログで添えた鍵
  permission: a.permission ?? NO_DENIED_BY,
  by: "host",
})

function startLang(catalog: CoreCatalog, lang: Lang | readonly string[] = []): Lang {
  return detectLang(typeof lang === "string" ? [lang] : lang, [...catalog.languages.keys()])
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
  const loadRows = (): LibraryLoaded => {
    const host = rows.unreadableBooks ?? []
    const read = readLibrary(catalog, rows.pages, rows.folders, {
      unreadable: new Set(host.map(w => w.params.book ?? "")),
      metaRows: true,
    })
    return {
      library: read.library,
      warnings: [...host, ...read.warnings],
      partial: read.partial,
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
  const observe: StoreOptions["observe"] = visitorWindow
    ? bulk => {
        localBulks.push(bulk)
        return undefined
      }
    : options.observe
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
  // 中身を持ったら行う事（ステージの id ごと。entry は頼んだときにそのステージが開いていた物）。窓か表が替わるたびに確かめる
  const heldWaits = new Map<string, { entry: string; run: () => void }>()
  const runHeldWaits = () => {
    for (const [stage, wait] of [...heldWaits]) {
      const entry = openedEntry(stageIn(getState().window, stage)?.opened)?.id
      if (entry !== wait.entry) heldWaits.delete(stage)
      else if (holdsContents(getState(), entry)) {
        heldWaits.delete(stage)
        wait.run()
      }
    }
  }
  // 一時に中身を頼んで、全部持ったら行う事（entries は頼んだステージエントリ。行う前に askedContents から外す）
  let askedWaits: { entries: readonly string[]; run: (pageOf: (page: string) => ItemPage | typeof NO_PAGE) => void }[] =
    []
  const heldPageOf = (page: string) => openablePage(getState(), page)?.page ?? NO_PAGE
  const runAskedWaits = () => {
    const ready = askedWaits.filter(w => w.entries.every(id => holdsContents(getState(), id)))
    if (ready.length === 0) return
    askedWaits = askedWaits.filter(w => !ready.includes(w))
    releaseAsked(ready.flatMap(w => w.entries))
    // 1 つが投げても、残りは行う（投げた物は、表を変えた呼び手を止めないように、あとで投げ直す）
    for (const w of ready) {
      try {
        w.run(heldPageOf)
      } catch (e) {
        queueMicrotask(() => {
          throw e
        })
      }
    }
  }
  // 頼んだ数だけ並べた askedContents から、entries を 1 つずつ外す
  const releaseAsked = (entries: readonly string[]) => {
    const left = [...getState().askedContents]
    for (const id of entries) {
      const at = left.indexOf(id)
      if (at >= 0) left.splice(at, 1)
    }
    setState({ askedContents: left })
  }
  state.subscribe((now, was) => {
    const tables = now.pages !== was.pages || now.folders !== was.folders
    if (heldWaits.size > 0 && (now.window !== was.window || tables)) runHeldWaits()
    if (askedWaits.length > 0 && tables) runAskedWaits()
  })
  // 窓が中身を持つステージエントリ（core/held.ts）。窓と表と機能台帳が替わったときだけ決め直す
  let heldWas: { key: readonly unknown[]; entries: readonly string[] } | undefined
  const heldEntries = (): readonly string[] => {
    const now = getState()
    const key = [catalog, now.window, now.pages, now.folders, now.books, now.askedContents]
    if (!heldWas || key.some((k, i) => k !== heldWas?.key[i])) {
      const opened = heldEntriesIn(catalog, now, now.window)
      const asked = [...new Set(now.askedContents)].filter(id => !opened.includes(id))
      heldWas = { key, entries: asked.length === 0 ? opened : [...opened, ...asked] }
    }
    return heldWas.entries
  }
  // 時点と日付は、時計を 1 回読んだ同じ時点から決める（日付の変わり目でずれない）
  const ctx = (): Omit<ActionContext, "naming"> => {
    const now = clock()
    return { catalog, controlCenter, lang: getState().lang, newId, now, today: localDateOf(now), actor }
  }
  // キーバインドの表（利用者の変更が変わったときだけ作り直す）
  let keyCache: { settings: Settings; table: KeyTable } | null = null
  const keysFor = (settings: Settings): KeyTable => {
    if (keyCache?.settings !== settings)
      keyCache = { settings, table: keyTable([...defs.catalog.store.keys.values()], keyChangesOf(catalog, settings)) }
    return keyCache.table
  }
  // いちばん最近カレントにしたブックスクリーンのステージの並びに操作をかける
  const withWorkspace = (change: (ws: Workspace) => Workspace) => withWindow(win => mapScreen(win, change))
  // ステージ stage を並べているブックスクリーンのステージの並びに操作をかける（どのブックスクリーンのステージでも届く）
  const withStageScreen = (stage: string, change: (ws: Workspace) => Workspace) =>
    withWindow(win => mapScreenOfStage(win, stage, change))
  const withWindow = (change: (win: WindowState) => WindowState) => {
    const { window: win } = getState()
    const next = change(win)
    if (next !== win) commit({ window: next })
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
    visitorWindow,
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
    if (staleBuild && staleBuild.from.dataVersion !== staleBuild.to.dataVersion)
      return { ok: false, reason: "refused", kind: "stale-build", detail: "the screen is of an older build; reload it" }
    // 同じアクションバルクで前に送った物があれば、これも先に行わない（画面の世界に、送った物の変更がまだ無いため）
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
    if (!observe || visitorWindow)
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
      // 先に今の世界で並び全体を確かめる（断られたら何も行わない）。画面が中身を持っていない行を読むなら、確かめられないので断る。
      // 同じアクションバルクで先に送った物があれば、画面の世界にその変更がまだ無く確かめられないので、これも断る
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
    openScreenId: (def, props) => {
      const fits = catalog.screens.get(def)?.props.safeParse(props)
      if (!fits?.success || !screenHere(def)) return SCREEN_REFUSED
      const before = getState().window
      const { win, id } = openScreen(before, catalog, def, fits.data)
      commit({ window: withinLimits(win, catalog, before) })
      return id
    },
    openScreen: (def, props) => actions.openScreenId(def, props) !== SCREEN_REFUSED,
    openTransientStage: () => {
      const def = stagesDefOf(catalog)
      if (def !== NO_SCREEN_DEF && !screenHere(def)) return NO_STAGE
      const opened = openScreen(getState().window, catalog, def, {})
      const win = markedTransient(opened.win, catalog, opened.id, true)
      commit({ window: win })
      return currentStageOf(win.screens.find(s => s.id === opened.id) ?? {})
    },
    keepTransientScreen: at => {
      const screen = screenAt(getState().window, at)
      if (screen?.transient) withWindow(win => markedTransient(win, catalog, screen.id, false))
    },
    closeTransientScreen: at => {
      const screen = screenAt(getState().window, at)
      if (!screen?.transient) return
      withWindow(win => closeScreen(win, catalog, screen.id))
      actions.keepTransientScreen(screen.id)
    },
    showScreen: def => {
      const id = latestScreenOf(getState().window, def)
      if (id === null) return false
      actions.makeScreenCurrent(id)
      return true
    },
    receivePastedFiles,
    receivePastedClip,
    showBookStage: (bookId, page) => {
      const book = openableBookMetaIn(getState(), bookId)
      if (!book) return NO_STAGE
      const { win, stage } = shownBook(getState().window, catalog, book)
      if (win !== getState().window) commit({ window: win })
      if (page !== undefined && findReference(book, page)) actions.openReference(stage, page)
      else if (page !== undefined) actions.openPage(stage, page)
      return stage
    },
    showOutsidePageStage: id => {
      const { pages, folders, window } = getState()
      const page = outsidePageMetaIn({ pages, folders }, id)
      if (!page) return NO_STAGE
      const { win, stage } = shownOutsidePage(window, catalog, page)
      if (win !== window) commit({ window: win })
      return stage
    },
    openOutsidePage: (stage, id) => {
      const { pages, folders } = getState()
      const page = outsidePageMetaIn({ pages, folders }, id)
      if (!page || !inWindow(stage)) return NO_STAGE
      withWindow(win =>
        makeCurrent(
          mapScreenOfStage(win, stage, ws => mapStage(focus(ws, stage), stage, s => openOutsidePage(catalog, s, page))),
          screenOfStage(win, stage)?.id ?? "",
        ),
      )
      return stage
    },
    showOutsideBinderStage: (id, page) => {
      const { pages, folders, window } = getState()
      const binder = outsideBinderMetaIn({ pages, folders }, id)
      if (!binder) return NO_STAGE
      const { win, stage } = shownOutsideBinder(window, catalog, binder, page)
      if (win !== window) commit({ window: win })
      return stage
    },
    openOutsideBinder: (stage, id, page) => {
      const { pages, folders } = getState()
      const binder = outsideBinderMetaIn({ pages, folders }, id)
      if (!binder || !inWindow(stage)) return NO_STAGE
      withWindow(win =>
        makeCurrent(
          mapScreenOfStage(win, stage, ws =>
            mapStage(focus(ws, stage), stage, s => openOutsideBinder(catalog, s, binder, page)),
          ),
          screenOfStage(win, stage)?.id ?? "",
        ),
      )
      return stage
    },
    openToStage: (to, stage) => {
      if (to.to === "binder")
        return stage === NO_STAGE
          ? actions.showOutsideBinderStage(to.binder, to.page)
          : actions.openOutsideBinder(stage, to.binder, to.page)
      if (to.to === "page")
        return stage === NO_STAGE ? actions.showOutsidePageStage(to.page) : actions.openOutsidePage(stage, to.page)
      const at = stage === NO_STAGE ? actions.showBookStage(to.book, to.page) : stage
      if (at === NO_STAGE) return NO_STAGE
      if (stage !== NO_STAGE) {
        actions.openBook(at, to.book)
        if (to.page !== undefined) actions.openPage(at, to.page)
      }
      if (to.binder !== undefined) actions.openBinder(at, to.binder)
      if (to.reference !== undefined) actions.openReference(at, to.reference)
      return at
    },
    whenContentsHeld: (stage, run) => {
      const entry = openedEntry(stageIn(getState().window, stage)?.opened)?.id
      if (entry === undefined) return
      if (holdsContents(getState(), entry)) {
        heldWaits.delete(stage)
        run()
        return
      }
      heldWaits.set(stage, { entry, run })
    },
    withContentsOf: (entries, run) => {
      if (entries.every(id => holdsContents(getState(), id))) return run(heldPageOf)
      askedWaits.push({ entries, run })
      setState({ askedContents: [...getState().askedContents, ...entries] })
    },
    holdContents: entries => {
      setState({ askedContents: [...getState().askedContents, ...entries] })
      let held = true
      return () => {
        if (held) releaseAsked(entries)
        held = false
      }
    },
    showBook: (bookId, page) => actions.showBookStage(bookId, page) !== NO_STAGE,
    setScreenProps: (at, props) => {
      const screen = screenAt(getState().window, at)
      const fits = screen && catalog.screens.get(screen.def)?.props.safeParse(props)
      if (!screen || !fits?.success) return false
      withWindow(win => withScreenProps(win, screen.id, fits.data))
      return true
    },
    makeScreenCurrent: id => withWindow(win => makeCurrent(win, id)),
    setScreenArrangement: (def, value) =>
      withWindow(win => withinLimits(setArrangement(win, catalog, def, value), catalog)),
    replaceHistory: () => setState({ historyReplaces: getState().historyReplaces + 1 }),
    closeScreen: at => {
      const screen = screenAt(getState().window, at)
      if (screen) withWindow(win => closeScreen(win, catalog, screen.id))
    },
    showStage: id =>
      withWindow(win =>
        makeCurrent(
          mapScreenOfStage(win, id, ws => focus(ws, id)),
          screenOfStage(win, id)?.id ?? "",
        ),
      ),
    // 無いステージ（閉じたステージなど）への分割は、カレントへの分割にしない
    splitStage: stage => {
      let added = NO_STAGE
      withWindow(win => {
        const ws = screenOfStage(win, stage)?.stages
        if (!ws) return win
        const focused = focus(ws, stage)
        if (focused.stages.length >= MAX_STAGES) return mapScreenOfStage(win, stage, () => focused)
        const { win: issued, id } = issueStage(win)
        added = id
        return mapScreenOfStage(issued, stage, () => split(focused, id))
      })
      return added
    },
    split: stage => {
      actions.splitStage(stage)
    },
    unsplit: stage => withStageScreen(stage, ws => unsplit(focus(ws, stage))),
    moveDivider: (x, width) => withWorkspace(ws => moveDivider(ws, x, width)),
    evenDivider: () => withWorkspace(evenDivider),
    closeStage: id => withStageScreen(id, ws => close(ws, id)),
    focusStage: id => withStageScreen(id, ws => focus(ws, id)),
    openBook: (stage, bookId) => {
      const book = openableBookMetaIn(getState(), bookId)
      // ブックを開くと、そのブックスクリーンをカレントスクリーンにする
      if (book && inWindow(stage))
        withWindow(win =>
          makeCurrent(
            mapScreenOfStage(win, stage, ws => mapStage(focus(ws, stage), stage, s => openBook(catalog, s, book))),
            screenOfStage(win, stage)?.id ?? "",
          ),
        )
    },
    openPage: (stage, page) => {
      const { window, pages, folders } = getState()
      const opened = stageIn(window, stage)?.opened
      const at = openedEntry(opened)
      // ブックの外のバインダを開いたステージでは、そのバインダの中のページへ替える
      if (at?.kind === "binder") {
        const binder = outsideBinderMetaIn({ pages, folders }, at.id)
        if (binder?.lineup.some(p => p.id === page)) actions.openOutsideBinder(stage, binder.id, page)
        return
      }
      // ブックの外のページ 1 枚を開いたステージでは、そのページを名指せば印刷プレビューを閉じる
      if (at?.kind === "page") {
        if (at.id === page) actions.closePrintPreview(stage)
        return
      }
      const book = openedBookMeta({ pages, folders }, opened)
      // ページを開くと、そのブックスクリーンをカレントスクリーンにする
      if (book && inWindow(stage))
        withWindow(win =>
          makeCurrent(
            mapScreenOfStage(win, stage, ws => showPage(catalog, focus(ws, stage), stage, book, page)),
            screenOfStage(win, stage)?.id ?? "",
          ),
        )
    },
    openReference: (stage, reference, chosen) => {
      const book = openedBookMeta(getState(), stageIn(getState().window, stage)?.opened)
      // 参照エントリを開くと、そのブックスクリーンをカレントスクリーンにする
      if (book && inWindow(stage))
        withWindow(win =>
          makeCurrent(
            mapScreenOfStage(win, stage, ws => showReference(focus(ws, stage), stage, book, reference, chosen)),
            screenOfStage(win, stage)?.id ?? "",
          ),
        )
    },
    openBinder: (stage, binder) => {
      const book = openedBookMeta(getState(), stageIn(getState().window, stage)?.opened)
      // バインダを開くと、そのブックスクリーンをカレントスクリーンにする
      if (book && inWindow(stage))
        withWindow(win =>
          makeCurrent(
            mapScreenOfStage(win, stage, ws => showBinder(catalog, focus(ws, stage), stage, book, binder)),
            screenOfStage(win, stage)?.id ?? "",
          ),
        )
    },
    openPageById: (stage, page) => {
      const at = openablePageMeta(getState(), page)
      if (!at) return
      const { kind, id } = at.outermost
      if (openedEntry(stageIn(getState().window, stage)?.opened)?.id === id) actions.openPage(stage, page)
      else
        actions.openToStage(
          kind === "book"
            ? { to: "book", book: id, page }
            : kind === "binder"
              ? { to: "binder", binder: id, page }
              : { to: "page", page },
          stage,
        )
    },
    resizeStage: (id, view) => withStageScreen(id, ws => mapStage(ws, id, s => resize(s, view))),
    setStageArea: (id, area, origin) => withStageScreen(id, ws => mapStage(ws, id, s => setArea(s, area, origin))),
    setStageStart: (id, start) => withStageScreen(id, ws => mapStage(ws, id, s => setStart(s, start))),
    panStageBy: (id, dx, dy) => withStageScreen(id, ws => mapStage(ws, id, s => panBy(s, dx, dy))),
    zoomStage: (id, zoom, at) => withStageScreen(id, ws => mapStage(ws, id, s => zoomTo(s, zoom, at))),
    resetStageView: id => withStageScreen(id, ws => mapStage(ws, id, resetView)),
    openPrintPreview: id => withStageScreen(id, ws => mapStage(ws, id, openPrintPreview)),
    closePrintPreview: id => withStageScreen(id, ws => mapStage(ws, id, closePrintPreview)),
    startBackground: id => withStageScreen(id, ws => mapStage(ws, id, s => startBackground(catalog, s))),
    endBackground: id => withStageScreen(id, ws => mapStage(ws, id, endBackground)),
    requestPrint: () => setState({ printRequests: getState().printRequests + 1 }),
    requestBack: () => {
      if (getState().canGoBack) setState({ backRequests: getState().backRequests + 1 })
    },
    setPreviewArea: (id, area) => withStageScreen(id, ws => mapStage(ws, id, s => setPreviewArea(s, area))),
    setReferenceArea: (id, area) => withStageScreen(id, ws => mapStage(ws, id, s => setReferenceArea(s, area))),
    setTool: (at, tool) => withWindow(win => setToolAt(catalog, { ...getState(), window: win }, at, tool)),
    // ビジターの窓では置こうとしない（置けないので）
    togglePlacing: (id, item, props) => {
      if (visitorWindow) return
      withWindow(win => mapBookScreenOfStage(win, id, s => togglePlacing(catalog, s, id, item, props)))
    },
    stopPlacing: id => withStageScreen(id, ws => mapStage(ws, id, s => stopPlacing(s))),
    select: (id, ids) => withStageScreen(id, ws => mapStage(ws, id, s => select(s, ids))),
    setEditing: (id, editing) => withStageScreen(id, ws => mapStage(ws, id, s => setEditing(s, editing))),
    previewEditing: (id, draft) => withStageScreen(id, ws => mapStage(ws, id, s => previewEditing(s, draft))),
    // 右プレスメニューを開けたら、右クリックのメニューを閉じる（同時に開かない）
    openPicker: (id, at) => {
      const place = placeOpenedFrom(id)
      const picker =
        place && pickerOpenedAt(defs.catalog.core, getState(), place, at, pickerButtonShown(defs, getState()))
      if (picker) commit({ picker, ...(getState().contextMenu ? { contextMenu: null } : {}) })
    },
    closePicker: () => {
      if (getState().picker) setState({ picker: null })
    },
    continueStep,
    moveHistory,
    dropHistory,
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
      // 確かめた世界の表（中身の同じページ・フォルダは、今の値に寄せる。組んだブックも同じ値のままになる）
      let tables = settledOn(found.library, now)
      // よその変更を、まだ見ていない変更に足す（確かめた世界の表から比べる）
      addForeign(change, tables)
      let settings = restoreSettings(world.settings)
      let annotations = restoreAllAnnotations(world.annotations)
      let recordAnnotations =
        world.recordAnnotations === undefined
          ? getState().recordAnnotations
          : withRecordAnnotations({}, restoreRecordAnnotationsChanges(world.recordAnnotations))
      let bookAnnotations =
        world.bookAnnotations === undefined ? getState().bookAnnotations : restoreAllAnnotations(world.bookAnnotations)
      let records = world.records === undefined ? getState().records : restoreRecords(world.records)
      let counters = world.counters === undefined ? getState().counters : restoreCounters(world.counters)
      const refusedLocal = new Set<DoneBulk>()
      for (const bulk of [...localBulks, ...replay]) {
        // 読み直した世界の上で行い直して投げるアクションバルクは、断られたものと同じに落とし、あとの行い直しを続ける。
        // ここでは知らせない（送る列には残り、常駐が断れば、その答えで列が知らせる。常駐が行えば、次の世界に戻ってくる）。
        // 画面が中身を持っていない行を読むアクション（先に行わずに送った物）で止まったら、その手前までを行い直す（手前は画面で先に行った物）
        const again = (steps: readonly DoneAction[]) => {
          try {
            return performBulk(
              worldOf({ ...tables, settings, annotations, recordAnnotations, bookAnnotations, records, counters }),
              steps.map(done => bulkActionOf(done, newId, done.now, done.lang)),
              { catalog, controlCenter, lang: steps[0]?.lang ?? getState().lang, actor },
            )
          } catch {
            return null
          }
        }
        const whole = again(bulk)
        const next =
          whole && !whole.ok && whole.reason === "needs-rows" && whole.at > 0 ? again(bulk.slice(0, whole.at)) : whole
        if (!next?.ok) {
          refusedLocal.add(bulk)
          continue
        }
        if (next.changes) tables = settledOn(withChanges(tables, next.changes), now)
        if (next.settings) settings = next.settings
        if (next.records) records = withRecords(records, next.records)
        counters = withCounters(counters, next.counters)
        annotations = withAnnotations(annotations, next.annotations)
        recordAnnotations = withRecordAnnotations(recordAnnotations, next.recordAnnotations)
        bookAnnotations = withAnnotations(bookAnnotations, next.bookAnnotations)
      }
      if (refusedLocal.size > 0) localBulks = localBulks.filter(b => !refusedLocal.has(b))
      const { books, trash } = booksAndTrashOf(tables)
      if (sameData(settings, now.settings)) settings = now.settings
      if (sameData(annotations, now.annotations)) annotations = now.annotations
      if (sameData(recordAnnotations, now.recordAnnotations)) recordAnnotations = now.recordAnnotations
      if (sameData(bookAnnotations, now.bookAnnotations)) bookAnnotations = now.bookAnnotations
      if (sameData(records, now.records)) records = now.records
      if (sameData(counters, now.counters)) counters = now.counters
      const unreadable = sameData(found.warnings, now.unreadable) ? now.unreadable : found.warnings
      const partial = sameData(found.partial, now.partial) ? now.partial : found.partial
      const unreadableFolder = sameData(found.unreadableFolder, now.unreadableFolder)
        ? now.unreadableFolder
        : found.unreadableFolder
      // ホストが知らせた値は、無いか変わっていなければ今の値のまま
      const kept = <T>(next: T | undefined, current: T): T =>
        next === undefined || sameData(next, current) ? current : next
      const touched = kept(world.touched, now.touched)
      const participantCalls = kept(world.participantCalls, now.participantCalls)
      const participantReady = kept(world.participantReady, now.participantReady)
      const participantLive = kept(world.participantLive, now.participantLive)
      commit({
        ...(touched === now.touched ? {} : { touched }),
        ...(participantCalls === now.participantCalls ? {} : { participantCalls }),
        ...(participantReady === now.participantReady ? {} : { participantReady }),
        ...(participantLive === now.participantLive ? {} : { participantLive }),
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
        ...(unreadableFolder === now.unreadableFolder ? {} : { unreadableFolder }),
      })
      checkSeen()
    },
    checkSeen,
    heldEntries,
    clipboardEvent,
    search: query => options.search?.(query) ?? Promise.resolve(NO_WIDE_SEARCH_HITS),
    copyText: async text => {
      if (!options.copyText) fail("E404")
      await options.copyText(text)
    },
    downloadText: (name, text) => {
      if (!options.downloadText) fail("E431")
      options.downloadText(name, text)
    },
    putAsset: async bytes => {
      if (!options.assetsHost) fail("E416")
      return await options.assetsHost.put(bytes)
    },
    assetUrl: id => options.assetsHost?.url(id) ?? NO_ASSET_URL,
    pluginFileUrl: (plugin, path) => options.pluginFilesHost?.url(plugin, path) ?? NO_PLUGIN_FILE_URL,
    readPluginFile: (plugin, path) =>
      options.pluginFilesHost?.read?.(plugin, path) ?? Promise.reject(matomezuError(problem("E423", { plugin, path }))),
    assetType: async id => await options.assetsHost?.type?.(id).catch(() => undefined),
    assetPages: async asset => {
      // 引けなくても、窓が持つページから探す（同じ物を見落とせば、新しいページを作るだけ）
      const found = await options.assetsHost?.pages?.(asset).catch(() => undefined)
      return found ?? pagesUsingAsset(catalog, Object.values(getState().pages).filter(isHeld), asset)
    },
    command: options.command ?? "matomezu",
    purgeUnreadable: async id => {
      if (!options.unreadableHost) fail("E406")
      return await options.unreadableHost.purge(id)
    },
    movedIfOff: async ids => {
      if (!options.unreadableHost) fail("E406")
      return await options.unreadableHost.movedIfOff(ids)
    },
    uninstallPlugin: async id => {
      if (!options.uninstallHost) fail("E426")
      return await options.uninstallHost.uninstall(id)
    },
    ifUninstalled: async id => {
      if (!options.uninstallHost) fail("E426")
      return await options.uninstallHost.ifUninstalled(id)
    },
    pageUsers: async ids => {
      if (!options.pageUsers) fail("E418")
      return await options.pageUsers(ids)
    },
    setWindowTitle: title => options.setWindowTitle?.(title),
    windowTitle: () => options.windowTitle?.() ?? "",
    openInNewTab: url => options.openInNewTab?.(url),
    fontsCss: options.fontsCss ?? "",
    ...(options.startupError ? { startupError: options.startupError } : {}),
    ...(options.drawRequest ? { drawRequest: options.drawRequest } : {}),
    log: (text, ...more) => (options.log ? options.log(text, ...more) : console.error(text, ...more)),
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
      const placed = defs.catalog.store.pluginStates
      // 場所の値で、画面の場所に入れる宣言の値を丸ごと置き換える（形に合わない値・宣言の無い id・入れない宣言の id は落とし、入れない宣言の値は残す。空になったステージの組は持たない）
      const stages: Record<string, Readonly<Record<string, unknown>>> = {}
      for (const screen of win.screens) {
        const places = address.screens.find(x => x.id === screen.id)?.stages?.places
        screen.stages?.stages.forEach((st, i) => {
          const next = {
            ...keptOutside(placed, "stage", now.pluginValues.stages[st.id]),
            ...readPlaced(
              placed,
              "stage",
              places ? places[i]?.states : placedOf(placed, "stage", now.pluginValues.stages[st.id]),
            ),
          }
          if (Object.keys(next).length > 0) stages[st.id] = next
        })
      }
      // スクリーンごとの宣言の値も同じ（場所に無いスクリーンの値は、今のまま）
      const screens: Record<string, Readonly<Record<string, unknown>>> = {}
      for (const screen of win.screens) {
        const place = address.screens.find(x => x.id === screen.id)
        const next = {
          ...keptOutside(placed, "screen", now.pluginValues.screens[screen.id]),
          ...readPlaced(
            placed,
            "screen",
            place ? place.states : placedOf(placed, "screen", now.pluginValues.screens[screen.id]),
          ),
        }
        if (Object.keys(next).length > 0) screens[screen.id] = next
      }
      const pluginValues: PluginValues = {
        window: {
          ...keptOutside(placed, "window", now.pluginValues.window),
          ...readPlaced(placed, "window", address.window),
        },
        stages,
        screens,
      }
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
    answerMessage: async (id, answer) => {
      if (!options.messageHost) fail("E414")
      await options.messageHost.answer(id, answer)
    },
    askHosts: async request => {
      if (!options.hostsHost) fail("E412")
      await options.hostsHost.ask(request)
    },
    browserCode: async () => {
      if (!options.browsersHost) fail("E421")
      return await options.browsersHost.code()
    },
    browsersInUse: async () => {
      if (!options.browsersHost) fail("E421")
      return await options.browsersHost.list()
    },
    revokeBrowser: async id => {
      if (!options.browsersHost) fail("E421")
      return await options.browsersHost.revoke(id)
    },
    redeemCode: async code => (options.redeemCode ? await options.redeemCode(code) : false),
    canRedeemCode: () => options.redeemCode !== undefined,
    checkUpdate: async () => {
      if (!options.updateHost) fail("E409")
      await options.updateHost.check()
    },
    runUpdate: async () => {
      if (!options.updateHost) fail("E409")
      return await options.updateHost.run()
    },
    updateLog: async () => {
      if (!options.updateHost) fail("E409")
      return await options.updateHost.log()
    },
    reloadWindow: () => options.reloadWindow?.(),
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

// インスタンスのステージ stage で開いているブックとページの id（何も開いていない・無いステージなら null）。テストが、開いた物を確かめるのに使う
export const openedIn = (
  instance: Pick<MatomezuInstance, "state">,
  stage = "s1",
): { book: string; page: string | null } | null => {
  const opened = stageIn(instance.state.getState().window, stage)?.opened
  if (opened === undefined || opened === NOTHING_OPENED) return null
  const page = shownPageId(opened)
  return { book: opened.outermost.id, page: page === NO_PAGE ? null : page }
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
