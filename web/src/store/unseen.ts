// まだ見ていない変更（AI とほかの窓の変更のうち、この窓でまだ見えていない物）を持ち、ブックと書庫を見張って、見えたら画面の履歴に差し込む。
// インスタンスごとに 1 つ作る（createMatomezuInstance）。組み直しで差し替わる機能台帳は、呼ぶたびに getter から読む

import type { CoreCatalog } from "../core/core-catalog"
import { type PluginStateRead, stateRead } from "../core/def/plugin-state"
import { isHeld, isOpenRole, type Library, type TableChanges } from "../core/folders"
import { holdsContents, libraryOf } from "../core/folders-books"
import { rowChanges } from "../core/folders-changes"
import { withRowsPatched } from "../core/folders-restore"
import { NO_OUTERMOST, outermostOf } from "../core/folders-tree"
import {
  changeSeen,
  changesByCause,
  foldersNear,
  HISTORY_LIMIT,
  type HistoryStep,
  insertStep,
  irreversibleRowsIn,
  LIBRARY_HISTORY,
  NO_HISTORY,
  type RowChange,
  rowChangesOf,
  type SeenTest,
} from "../core/history"
import type { Books } from "../core/library"
import { splitId } from "../core/names"
import { type Patch, patchOf, undoneIn } from "../core/patch"
import { readerOf, sourceOf } from "../core/record-source"
import { sameData } from "../core/same"
import {
  NO_PAGE,
  NO_PAGE_TYPE,
  NO_PAPER,
  openedEntry,
  type Stage,
  shownPageId,
  shownType,
  toPaper,
} from "../core/stage"
import { shownBookScreens, shownScreens } from "../core/window"
import type { StoreOptions } from "./options"
import type { StoreCatalog } from "./plugin"
import { ownedPluginState, pluginValueOf } from "./plugin-state"
import type { ForeignChange, ForeignLibraryRows, LostValue, MatomezuState } from "./state"
import { librarySidesOf } from "./state"
import { stateWithoutHiddenOf } from "./without-hidden"

// まだ見ていない変更を持つ所。checkSeen は見えた物を画面の履歴に差し込み、dropOverwritten はこの窓の利用者の、画面の履歴に入れない変更が
// 消した物を捨て、addForeign はよその変更を足し、reset は持っている物を全部捨てる
export interface UnseenChanges {
  checkSeen(): void
  dropOverwritten(was: Library, now: Library): void
  addForeign(change: ForeignChange | undefined, tables: Library): void
  reset(): void
}

// まだ見ていない変更を持つ所を作る。catalog と storeCatalog は、組み直しのあとの機能台帳を返す getter
export function createUnseenChanges(deps: {
  getState: () => MatomezuState
  setState: (next: Partial<MatomezuState>) => void
  catalog: () => CoreCatalog
  storeCatalog: () => StoreCatalog
  nextSeq: () => number // 画面の履歴の段に、この窓で始めた順の番号を振る（HistoryStep.seq）
  options: Pick<StoreOptions, "visible" | "aiEditTicket">
}): UnseenChanges {
  const { getState, setState, nextSeq, options } = deps
  // まだ見ていない、AI とほかの窓の変更（古い順。ステージエントリごとに 1 つの画面の履歴の段で、見えたらそのステージエントリの画面の履歴に入る）。act は常駐が 1 回の perform に振った印。
  // step の、ページとフォルダの行の前と後から、見えたか・消えたかを決める。outermost は変えたステージエントリの id、
  // places は変えた・足した・無くしたページとフォルダの id（常駐に、見えた・消えたと知らせる範囲）
  type Unseen = {
    step: HistoryStep
    act: string
    outermost: string
    places: readonly string[]
  }
  let unseen: Unseen[] = []
  // 確かめた状態の、最後に知っているブック（よその変更の前の値）
  let known: Books = {}
  // ステージ st で物が見えているかの答え（プレゼンテーションの seen と、ステージの表示領域の紙の上の四角から。プレゼンテーションが答えなければ undefined。
  // 印刷プレビューの間と、表示領域を測るまでは、どの物も見えていない）
  const seenTestOf = (st: Stage): SeenTest | undefined => {
    const catalog = deps.catalog()
    const opened = st.opened
    const type = shownType(opened)
    const def =
      type === NO_PAGE_TYPE ? undefined : catalog.presentations.get(catalog.pageTypes.get(type)?.presentation ?? "")
    if (!def?.seen) return undefined
    const a = st.view ? toPaper(st, { x: 0, y: 0 }) : NO_PAPER
    const b = st.view ? toPaper(st, { x: st.view.w, y: st.view.h }) : NO_PAPER
    const shown =
      st.mode.kind === "edit" && a !== NO_PAPER && b !== NO_PAPER
        ? { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }
        : null
    return (page, item) => !!shown && !!def.seen?.(deps.catalog(), page, item, shown)
  }
  // 見えているブックスクリーンのステージで見えたか
  const seenIn = (u: Unseen) =>
    shownBookScreens(deps.catalog(), getState().window)
      .flatMap(s => s.stages.stages)
      .some(st => {
        const page = shownPageId(st.opened)
        return (
          openedEntry(st.opened)?.id === u.outermost &&
          changeSeen(u.step, page === NO_PAGE ? null : page, seenTestOf(st))
        )
      })
  // 中身を持っていない間に AI が変えたステージエントリ（古い順。画面の履歴には入れず、開いて見えたら、常駐に見えたとだけ知らせる）。
  // outermost は変えたステージエントリの id、places は変えたページの id
  type UnseenUnheld = { act: string; outermost: string; places: readonly string[] }
  let unseenUnheld: UnseenUnheld[] = []
  // 見えているブックスクリーンのステージのどれかが outermost を開いていて、その中身を持っているか
  const openedNow = (outermost: string) =>
    holdsContents(getState(), outermost) &&
    shownBookScreens(deps.catalog(), getState().window)
      .flatMap(s => s.stages.stages)
      .some(st => openedEntry(st.opened)?.id === outermost)
  const checkSeenUnheld = () => {
    if (unseenUnheld.length === 0 || options.visible?.() === false) return
    const now = unseenUnheld.filter(u => openedNow(u.outermost))
    unseenUnheld = unseenUnheld.filter(u => !now.includes(u))
    for (const { act, places } of now) options.aiEditTicket?.({ act, places, outcome: "seen" })
  }
  // まだ見ていない変更のうち、どこかのステージで見えた物を、そのステージエントリの画面の履歴に届いた順の位置で差し込む（窓が見えていない間は差し込まない）
  const checkSeen = () => {
    checkSeenInLibrary()
    checkSeenUnheld()
    if (unseen.length === 0 || options.visible?.() === false) return
    const now = unseen.filter(seenIn)
    if (now.length === 0) return
    unseen = unseen.filter(u => !now.includes(u))
    const history = { ...getState().history }
    for (const { step, act, outermost, places } of now) {
      history[outermost] = insertStep(history[outermost] ?? NO_HISTORY, step)
      if (step.by === "ai") options.aiEditTicket?.({ act, places, outcome: "seen" })
    }
    setState({ history })
  }
  // まだ見ていない、AI とほかの窓の書庫の変更（古い順。1 回の変更で 1 つの画面の履歴の段で、見えたら書庫の履歴に入る）。near はその変更の近くのフォルダ
  // （foldersNear が出す。どれかを、見えているスクリーンの書庫アピアランスが見せたら見えた）、places は常駐に見えた・消えたと知らせる範囲（変えたページと、ブック・バインダ）
  type UnseenInLibrary = { step: HistoryStep; act: string; near: readonly string[]; places: readonly string[] }
  let unseenInLibrary: UnseenInLibrary[] = []
  // 確かめた状態の、最後に知っている表（よその変更の前の値）
  let knownTables: Library = { pages: {}, folders: {} }
  // 最後に知っている表に、よその変更のうち書庫の履歴に入るアクションの分 rows だけを行った表と、その分が変えたページとフォルダの id
  // （知らせの前と後の違いを、最後に知っている行に当てる。同じ物をほかのアクションも変えていても、その分は入らない）
  const afterLibraryActions = (rows: ForeignLibraryRows) => {
    const sides = librarySidesOf(rows)
    const patches = patchesOfSides(sides)
    return {
      tables: withRowsPatched(knownTables, patches),
      rows: { pages: Object.keys(patches.pages), folders: Object.keys(patches.folders) },
    }
  }
  // 見えているスクリーンが、今見せているフォルダ: スクリーンの定義が今見せていると答えた書庫アピアランス（libraryAppearances に並べた物だけ）に、見せているフォルダを聞く。
  // どちらも、聞かれたスクリーンの、持ち主のプラグイン状態だけを読む（書庫アピアランスは、readsSubjects に書いた種類のレコードも読む）
  const foldersShownNow = (): ReadonlySet<string> => {
    const catalog = deps.catalog()
    // 書庫アピアランス（プラグイン）に渡すフォルダの表は、並びから隠しページを除いた物（without-hidden.ts）
    const { window: win, pluginValues, folders, records } = stateWithoutHiddenOf(getState())
    const shown = new Set<string>()
    const readFor =
      (owner: string | null, screen: string): PluginStateRead =>
      def =>
        stateRead(def, pluginValueOf(pluginValues, screen, ownedPluginState(owner ?? "", def)))
    for (const id of shownScreens(catalog, win)) {
      const def = catalog.screens.get(win.screens.find(s => s.id === id)?.def ?? "")
      const named = def?.libraryAppearances ?? []
      if (!def || named.length === 0) continue
      const now = def.shownLibraryAppearances?.(readFor(splitId(def.id).owner, id)) ?? named
      for (const appearance of now) {
        const display = (named as readonly string[]).includes(appearance)
          ? deps.storeCatalog().libraryAppearances.get(appearance)
          : undefined
        const reads = display?.readsSubjects?.(catalog) ?? []
        for (const folder of display?.shownFolders(
          folders,
          readFor(splitId(display.id).owner, id),
          readerOf(catalog, sourceOf(records), reads),
          catalog,
        ) ?? [])
          shown.add(folder)
      }
    }
    return shown
  }
  // まだ見ていない書庫の変更のうち、近くのフォルダを、見えているスクリーンの書庫アピアランスが見せている物を、書庫の履歴に届いた順の位置で差し込む（窓が見えていない間は差し込まない）
  const checkSeenInLibrary = () => {
    if (unseenInLibrary.length === 0 || options.visible?.() === false) return
    const shown = foldersShownNow()
    const now = unseenInLibrary.filter(u => u.near.some(id => shown.has(id)))
    if (now.length === 0) return
    unseenInLibrary = unseenInLibrary.filter(u => !now.includes(u))
    let history = getState().history[LIBRARY_HISTORY] ?? NO_HISTORY
    for (const { step, act, places } of now) {
      history = insertStep(history, step)
      if (step.by === "ai" && places.length > 0) options.aiEditTicket?.({ act, places, outcome: "seen" })
    }
    setState({ history: { ...getState().history, [LIBRARY_HISTORY]: history } })
  }
  // よその変更 change のうち、書庫の履歴に入るアクションが変えたページとフォルダ rows を、まだ見ていない書庫の変更に足す（HISTORY_LIMIT まで。古い物から捨てる）
  const addUnseenInLibrary = (
    change: { by: "ai" | "window"; act: string },
    rows: { pages: readonly string[]; folders: readonly string[] },
    was: Library,
    to: Library,
  ) => {
    const of = <T>(ids: readonly string[], before: Readonly<Record<string, T>>, after: Readonly<Record<string, T>>) =>
      Object.fromEntries(
        ids
          .map(id => [id, { before: before[id] ?? "none", after: after[id] ?? "none" }] as const)
          .filter(([, r]) => !sameData(r.before, r.after)),
      ) as Record<string, RowChange<T>>
    const step: HistoryStep = {
      seq: nextSeq(),
      by: change.by,
      outermosts: [LIBRARY_HISTORY],
      also: [],
      pages: of(rows.pages, was.pages, to.pages),
      folders: of(rows.folders, was.folders, to.folders),
    }
    // 何も変えていない書庫の履歴の段と、戻せないタイプの物を作る・変える・消す書庫の履歴の段は入れない
    if (Object.keys(step.pages).length + Object.keys(step.folders).length === 0) return
    if (irreversibleRowsIn(deps.catalog(), step).length > 0) return
    // 常駐が AI 編集チケットに入れるのは、変えたページと、ブック・バインダ（書庫ホーム・ゴミ箱・フォルダは入れない）
    const ticketed = (id: string) => !isOpenRole((to.folders[id] ?? was.folders[id])?.folderRole ?? "folder")
    const places = [...Object.keys(step.pages), ...Object.keys(step.folders).filter(ticketed)]
    const near = foldersNear(step, was.folders, to.folders)
    unseenInLibrary = [...unseenInLibrary, { step, act: change.act, near, places }].slice(-HISTORY_LIMIT)
  }
  // まだ見ていない変更の書庫の履歴の段 step が書いた値のうち、表が was から now になって消えた所と値（行ごと。無ければ空）。
  // 書庫の履歴の段が足した行は、行が残っていれば、書いたフィールドごとに比べる（ロックなど、ほかのフィールドが変わっただけなら消えていない）。行が無くなったら、足した行まるごと 1 つ
  const lostIn = (step: HistoryStep, was: Library, now: Library): LostValue[] => {
    const of = <T extends object>(
      rows: Readonly<Record<string, RowChange<T>>>,
      before: Readonly<Record<string, T>>,
      after: Readonly<Record<string, T>>,
    ) =>
      Object.entries(rows).flatMap(([entry, r]): LostValue[] => {
        const added = r.before === "none" && r.after !== "none" ? r.after : undefined
        if (added && !Object.hasOwn(after, entry))
          return Object.hasOwn(before, entry) ? [{ entry, at: "", value: added }] : []
        const made = added
          ? ({ fields: Object.fromEntries(Object.entries(added).map(([k, set]) => [k, { set }])) } satisfies Patch)
          : patchOf(r.before === "none" ? undefined : r.before, r.after === "none" ? undefined : r.after)
        return made ? undoneIn(made, before[entry], after[entry]).map(l => ({ entry, ...l })) : []
      })
    return [...of(step.pages, was.pages, now.pages), ...of(step.folders, was.folders, now.folders)]
  }
  // この窓の利用者の、画面の履歴に入れない変更（表を was から now にした。ロックの掛け外し・完全に消す・ゴミ箱を空にする・置き直しなど）が、
  // まだ見ていない変更が書いた値を消したら、それを捨てる（あとで見えても差し込まない。AI の物は、消えた所と値を、その物のステージエントリごとに知らせる）。
  // 画面の履歴に入れる操作が上書きした物は捨てない（その画面の履歴の段の前に値が残り、見えたら差し込まれ、戻せば戻る）
  const dropOverwritten = (was: Library, now: Library) => {
    unseen = unseen.filter(u => {
      const lost = lostIn(u.step, was, now)
      if (lost.length > 0 && u.step.by === "ai")
        options.aiEditTicket?.({ entry: u.outermost, act: u.act, places: u.places, outcome: "lost", lost })
      return lost.length === 0
    })
    // 物 id のステージエントリの id（無ければ undefined）
    const entryOf = (id: string) => {
      const o = outermostOf(was, id)
      return o === NO_OUTERMOST ? undefined : o.id
    }
    unseenInLibrary = unseenInLibrary.filter(u => {
      const lost = lostIn(u.step, was, now)
      if (lost.length === 0) return true
      // AI の物は、書庫の履歴の段ごと捨てるので、変えたページとフォルダ places のステージエントリごとに、消えたと知らせる（消えた所と値は、そのステージエントリの分だけ。
      // 消えたのがその外の並びだけなら、値は空）
      if (u.step.by === "ai")
        for (const entry of new Set(u.places.flatMap(id => entryOf(id) ?? []))) {
          const places = u.places.filter(id => entryOf(id) === entry)
          const values = lost.filter(l => entryOf(l.entry) === entry)
          options.aiEditTicket?.({ entry, act: u.act, places, outcome: "lost", lost: values })
        }
      return false
    })
  }
  // 表 tables の、rows に在る行を、表 was の行に rows の前と後の違いだけを当てた値にした表（無ければ消す。中身を持たない行にも、書庫の分と同じく違いだけを当てる）
  const withRowsAt = (tables: Library, was: Library, rows: Pick<HistoryStep, "pages" | "folders">): Library => {
    const patched = withRowsPatched(was, patchesOfSides(rows))
    const at = <T>(table: Readonly<Record<string, T>>, own: Readonly<Record<string, T>>, ids: readonly string[]) => {
      const out: Record<string, T> = { ...table }
      for (const id of ids)
        if (id in own) out[id] = own[id] as T
        else delete out[id]
      return out
    }
    return {
      pages: at(tables.pages, patched.pages, Object.keys(rows.pages)),
      folders: at(tables.folders, patched.folders, Object.keys(rows.folders)),
    }
  }
  // よその変更 change が、ステージエントリ outermost の行を、表 was から changes のとおりに変えたことを、まだ見ていない変更に足す（ステージエントリごとに HISTORY_LIMIT まで。古い物から捨てる）。
  // also は、changes に行を寄せたほかのブック（changesByCause）
  const addUnseen = (
    change: { by: "ai" | "window"; act: string },
    outermost: string,
    was: Library,
    changes: TableChanges,
    also: readonly string[],
  ) => {
    const mine = unseen.filter(u => u.outermost === outermost)
    const over = mine.length >= HISTORY_LIMIT ? mine[0] : undefined
    const step: HistoryStep = {
      seq: nextSeq(),
      by: change.by,
      outermosts: [outermost],
      also,
      ...rowChangesOf(was, changes),
    }
    // 戻せないタイプの物を作る・変える・消す画面の履歴の段は入れない（その画面の履歴の段ごと。一部の行だけ外すと、並びの参照だけが残る）
    if (irreversibleRowsIn(deps.catalog(), step).length > 0) return
    const places = [...Object.keys(changes.pages), ...Object.keys(changes.folders)]
    unseen = [...unseen.filter(u => u !== over), { step, act: change.act, outermost, places }]
  }
  // 表 tables で、ステージエントリ id が、まだ見ていない変更を溜める物として在るか: 開けるブック（ゴミ箱の外の、読めるブック）か、ブックでないステージエントリの行
  const heldIn = (tables: Library, books: Books, id: string): boolean =>
    tables.folders[id]?.folderRole === "book" ? books[id] !== undefined : id in tables.pages || id in tables.folders
  // よその変更 change（by が host なら、画面の履歴に入れない）を、確かめた状態の表 tables と最後に知っている表から比べて、まだ見ていない変更に足し、
  // tables を最後に知っている表にする
  const addForeign = (change: ForeignChange | undefined, tables: Library) => {
    const catalog = deps.catalog()
    const library = libraryOf(tables)
    const by = change?.by === "host" ? undefined : change?.by
    const recorded = change && by && change.actions.some(a => catalog.actions.get(a)?.history !== false)
    // よその変更のうち、書庫の履歴に入るアクションの分は、まだ見ていない書庫の変更に足す。ステージエントリごとのまだ見ていない変更は、その分だけを行った後の表から比べる
    // （書庫の分を、ステージエントリの画面の履歴に入れない）
    const split = change?.library && by ? afterLibraryActions(change.library) : undefined
    if (change && by && split) addUnseenInLibrary({ by, act: change.act }, split.rows, knownTables, split.tables)
    const before = split?.tables ?? knownTables
    const books = split ? libraryOf(split.tables) : known
    // フォローステップがバックヤードの中で変えた物は、アクションが自分で変えた分だけを、まだ見ていない変更にする（応じた分は画面の履歴に入れない）。
    // 応じた分が上書きした、まだ見ていない変更は捨てる（この窓の利用者の、画面の履歴に入れない変更と同じ）
    const actionRows = change?.actionRows ? librarySidesOf(change.actionRows) : undefined
    const upTo = actionRows ? withRowsAt(tables, before, actionRows) : tables
    if (actionRows) dropOverwritten(upTo, tables)
    const own = actionRows ? rowChanges(before, upTo) : rowChanges(before, tables)
    // アクションが自分では変えなかった物（AI 編集チケットも、それを待たない）
    const followOnly = new Set(
      Object.entries(actionRows?.pages ?? {}).flatMap(([id, r]) => (sameData(r.before, r.after) ? [id] : [])),
    )
    // よその変更が変えたステージエントリごとに（前にも後にも在る物だけ）、まだ見ていない変更に足す
    if (change && by && recorded)
      for (const [outermost, c] of Object.entries(changesByCause(before, upTo, own)))
        if (heldIn(before, books, outermost) && heldIn(tables, library, outermost))
          addUnseen({ by, act: change.act }, outermost, before, c.changes, c.also)
    if (change && by === "ai" && recorded)
      addUnseenUnheld(
        change.act,
        (change.pages ?? []).filter(id => !followOnly.has(id)),
        tables,
      )
    known = library
    knownTables = tables
  }
  // AI の変更が変えたページ pages のうち、中身を持っていないステージエントリの物を、開いて見えたら知らせる物に足す
  const addUnseenUnheld = (act: string, pages: readonly string[], tables: Library) => {
    const places = new Map<string, string[]>()
    for (const id of pages) {
      const row = tables.pages[id]
      const outer = row && !isHeld(row) ? outermostOf(tables, id) : NO_OUTERMOST
      if (outer === NO_OUTERMOST) continue
      places.set(outer.id, [...(places.get(outer.id) ?? []), id])
    }
    for (const [outermost, ids] of places) unseenUnheld = [...unseenUnheld, { act, outermost, places: ids }]
  }
  const reset = () => {
    unseenUnheld = []
    unseen = []
    unseenInLibrary = []
    known = {}
    knownTables = { pages: {}, folders: {} }
  }
  return { checkSeen, dropOverwritten, addForeign, reset }
}

// ページとフォルダごとの前と後 rows の、行ごとの違い（違わない行は持たない）
function patchesOfSides(rows: Pick<HistoryStep, "pages" | "folders">) {
  const side = <T>(v: T | "none") => (v === "none" ? undefined : v)
  const patchesOf = <T>(changed: Readonly<Record<string, RowChange<T>>>) =>
    Object.fromEntries(
      Object.entries(changed).flatMap(([id, r]) => {
        const p = patchOf(side(r.before), side(r.after))
        return p ? [[id, p] as const] : []
      }),
    )
  return { pages: patchesOf(rows.pages), folders: patchesOf(rows.folders) }
}
