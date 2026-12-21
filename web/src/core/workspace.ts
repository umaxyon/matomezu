// 見ているもの。画面の見える領域をステージ（stage.ts）に分け、ステージごとにブックを開く（何も開かないステージもある）。
// 道具・キー・タブなどの操作の宛先は、カレントのステージ。
// ステージの並べ方は arrangement が持ち、ステージは自分の置き場所を知らない。
// ステージの id は、作るたびに番号を 1 つ進めて振り（窓が振る。window.ts）、閉じたステージの id も使い回さない（後から届く操作や履歴が、別のステージを指さないように）。
// 操作はデータを書き換えず、新しい値を返す（変わらないステージは同じものを使い回す）

import { type Actor, USER } from "./actor"
import type { ItemId, ToolId } from "./catalog"
import type { CoreCatalog } from "./core-catalog"
import { fail } from "./errors"
import type { Library } from "./folders"
import { unheldIn } from "./folders-books"
import { inTrash, NO_OUTERMOST, outermostOf, outsideBinderIn, outsidePageIn } from "./folders-tree"
import type { LibraryAndBooks } from "./library"
import type { ItemPage } from "./placed"
import { sourceOf } from "./record-source"
import type { Records } from "./records"
import type { BinderEntry, Book, BookMeta } from "./schema/book"
import {
  askedOutermostOf,
  type Editing,
  NO_PAGE,
  NO_PLACING,
  NOT_EDITING,
  NOTHING_OPENED,
  newStage,
  openedEntry,
  type Placing,
  type PrintRange,
  type Stage,
  type StageEditing,
  type StageMode,
  shownPageId,
  WHOLE_RANGE,
} from "./stage"
import { setEditing, stopPlacing, togglePlacing as togglePlacingOn } from "./stage-mode"
import {
  closeBook,
  followInto,
  followOutsideBinder,
  followOutsidePage,
  followReference,
  followBook as followStage,
  openBinder,
  openBook,
  openPage,
  openReference,
} from "./stage-open"
import {
  hasTool,
  NO_TOOL,
  placingTool,
  type Tools,
  type ToolWorld,
  toolDef,
  toolIn,
  toolSetOf,
  toolUsable,
  usableToolIn,
} from "./tools"

// 横に並べる。share は分割したときの左のステージの幅の割合（分割をやめても覚えていて、次に分割したときもその割合で分ける）
interface Arrangement {
  direction: "row"
  share: number
}

export const EVEN_SHARE = 0.5
export const MIN_SHARE = 0.15 // 片方のステージの幅の割合の下限

export interface Workspace {
  stages: Stage[]
  current: string // カレントのステージの id
  arrangement: Arrangement
}

// ステージの並びと、道具の組ごとの今の道具（core/tools.ts。無ければ、どの組もまだ替えていない）を持つ物（ステージを並べるスクリーン。core/window.ts の BookScreen）
export interface WithTools {
  stages: Workspace
  tools?: Tools
}

const NO_TOOLS: Tools = {}
export const toolsOf = (s: { tools?: Tools }): Tools => s.tools ?? NO_TOOLS

export const MAX_STAGES = 2

// ステージ 1 つ。ブックを渡せばそれを開き、無ければ何も開かない
export function newWorkspace(catalog: CoreCatalog, book: Book | null, stage = "s1"): Workspace {
  return {
    stages: [book ? openBook(catalog, newStage(stage), book) : newStage(stage)],
    current: stage,
    arrangement: { direction: "row", share: EVEN_SHARE },
  }
}

export function currentStage(ws: Workspace): Stage {
  const stage = ws.stages.find(s => s.id === ws.current)
  if (!stage) return fail("E105", { id: ws.current })
  return stage
}

// ステージ 1 つに操作をかける。変わらなければ同じ workspace を返す
export function mapStage(ws: Workspace, id: string, change: (s: Stage) => Stage): Workspace {
  let changed = false
  const stages = ws.stages.map(s => {
    if (s.id !== id) return s
    const next = change(s)
    if (next !== s) changed = true
    return next
  })
  return changed ? { ...ws, stages } : ws
}

// カレントのステージの右に、何も開いていないステージ id を足す（足せなければ同じ物を返す）
export function split(ws: Workspace, id: string): Workspace {
  if (ws.stages.length >= MAX_STAGES) return ws
  const cur = currentStage(ws)
  const added = newStage(id)
  const at = ws.stages.indexOf(cur) + 1
  return { ...ws, stages: [...ws.stages.slice(0, at), added, ...ws.stages.slice(at)] }
}

// カレントのステージだけを残す
export function unsplit(ws: Workspace): Workspace {
  if (ws.stages.length === 1) return ws
  return { ...ws, stages: [currentStage(ws)] }
}

// ステージを閉じる。最後の 1 つは閉じない。カレントを閉じたら、隣（無ければ左）がカレントになる
export function close(ws: Workspace, id: string): Workspace {
  const at = ws.stages.findIndex(s => s.id === id)
  if (ws.stages.length === 1 || at < 0) return ws
  const stages = ws.stages.filter(s => s.id !== id)
  const next = stages[at] ?? stages[at - 1]
  if (!next) return ws
  return { ...ws, stages, current: ws.current === id ? next.id : ws.current }
}

// 分けている境目を、並べた幅 width の左から x の所に動かす（割合は MIN_SHARE から 1 - MIN_SHARE に収める）
export function moveDivider(ws: Workspace, x: number, width: number): Workspace {
  if (width <= 0) return ws
  const share = Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, x / width))
  return share === ws.arrangement.share ? ws : { ...ws, arrangement: { ...ws.arrangement, share } }
}

// 分けている境目を真ん中に戻す
export function evenDivider(ws: Workspace): Workspace {
  return ws.arrangement.share === EVEN_SHARE ? ws : { ...ws, arrangement: { ...ws.arrangement, share: EVEN_SHARE } }
}

export function focus(ws: Workspace, id: string): Workspace {
  if (ws.current === id || !ws.stages.some(s => s.id === id)) return ws
  return { ...ws, current: id }
}

// ステージ stage の今の道具（道具を使わないステージは null）。tools は道具の組ごとの今の道具。覚えている道具を、開いている物（from のブックか、ブックの外のページ）のページでアクター actor が使えなければ、
// 組の回す順で次の使える道具（どれも使えなければ null）
export function toolOf(catalog: CoreCatalog, tools: Tools, stage: Stage, from: ToolWorld, actor: Actor): ToolId | null {
  const set = toolSetOf(catalog, stage)
  return set ? usableToolIn(catalog, tools, set, usableIn(catalog, stage, from, actor)) : null
}

// ステージでアクター actor が道具を使えるか（開いているブックかブックの外のページのページで、行うアクションのどれかを認可ステップが止めない）
export function usableIn(catalog: CoreCatalog, stage: Stage, from: ToolWorld, actor: Actor): (tool: string) => boolean {
  const on = askedOutermostOf(from, stage.opened) ?? null
  const page = shownPageId(stage.opened)
  const source = sourceOf(from.records)
  return tool => toolUsable(catalog, tool, on, page === NO_PAGE ? null : page, from, source, actor)
}

// ステージが使う道具の組の道具を替える。同じ組を使うステージは、全部その道具になる。組に無い道具には替えない。
// 道具を替えたら置くのはやめるので、その組を使うステージの置こうとしていたアイテムは、全部取り消す。道具が替わったときは、その場の編集も終える
export function setTool<S extends WithTools>(catalog: CoreCatalog, screen: S, id: string, tool: string): S {
  const ws = screen.stages
  const stage = ws.stages.find(s => s.id === id)
  const set = stage ? toolSetOf(catalog, stage) : null
  if (!set || !hasTool(catalog, set, tool)) return screen
  const tools = toolsOf(screen)
  const same = toolIn(catalog, tools, set) === tool
  const stages = ws.stages.map(s =>
    toolSetOf(catalog, s) !== set ? s : same ? stopPlacing(s) : setEditing(stopPlacing(s), NOT_EDITING),
  )
  if (same && stages.every((s, i) => s === ws.stages[i])) return screen
  return { ...screen, stages: { ...ws, stages }, tools: { ...tools, [set]: tool } }
}

// ステージでアイテムを置こうとする（同じアイテムと値なら取り消す）。props は置くときに渡す項目の値。置くのは置く道具（places）の仕事なので、そのステージの組の道具を置く道具にする。
// ほかのステージの置こうとしているアイテムはそのまま
export function togglePlacing<S extends WithTools>(
  catalog: CoreCatalog,
  screen: S,
  id: string,
  item: ItemId,
  props?: Placing["props"],
): S {
  const ws = mapStage(screen.stages, id, s => togglePlacingOn(s, item, props))
  const next = ws === screen.stages ? screen : { ...screen, stages: ws }
  const stage = ws.stages.find(s => s.id === id)
  const set = stage ? toolSetOf(catalog, stage) : null
  const places = set ? placingTool(catalog, set) : null
  const tools = toolsOf(next)
  if (!stage || stage.placing === NO_PLACING || !set || !places || toolIn(catalog, tools, set) === places) return next
  return { ...next, tools: { ...tools, [set]: places } }
}

// ステージに、開いているブックのページを開く
export function showPage(catalog: CoreCatalog, ws: Workspace, stage: string, book: BookMeta, page: string): Workspace {
  return mapStage(ws, stage, s => openPage(catalog, s, book, page))
}

// ステージに、開いているブックのバインダを開く（中の最初のページ。空ならバインダ）
export function showBinder(
  catalog: CoreCatalog,
  ws: Workspace,
  stage: string,
  book: BookMeta,
  binder: string,
): Workspace {
  return mapStage(ws, stage, s => openBinder(catalog, s, book, binder))
}

// ステージ stage で、開いているブック book の参照エントリ reference を開く（core/stage-open.ts の openReference。指す先は書庫 library で引く）
export function showReference(
  library: Library,
  ws: Workspace,
  stage: string,
  book: BookMeta,
  reference: string,
  chosen?: string,
): Workspace {
  return mapStage(ws, stage, s => openReference(library, s, book, reference, chosen))
}

// ステージ stage を、変わったブック book に合わせる（core/stage-open.ts の followBook。before は変わる前のブック）。
// 今の道具が替わった（認可ステップが今の道具を止め、組の次の使える道具になったときも）なら、その場の編集を終える。records は今のレコード
function followIn(
  catalog: CoreCatalog,
  tools: Tools,
  stage: Stage,
  book: Book,
  records: Records,
  before?: Book,
): Stage {
  const next = followStage(catalog, stage, book, before)
  if (next.editing === NOT_EDITING || !before || openedEntry(next.opened)?.id !== book.id) return next
  return editEndedOnToolChange(catalog, tools, stage, next, onlyBook(before, records), onlyBook(book, records))
}

// ブック book だけの、道具を比べるときの物（レコードは前と後で同じ今の物を読ませる）
const onlyBook = (book: Book, records: Records): ToolWorld => ({
  books: { [book.id]: book },
  pages: {},
  folders: {},
  records,
})

// ステージ stage を next に合わせたとき、今の道具が替わった（before と now で、使える道具が違う）なら、その場の編集を終えた next。
// その場の編集は利用者の窓だけが始める（ビジターの窓では行えるかの問いが止める）ので、道具は利用者として問う
function editEndedOnToolChange(
  catalog: CoreCatalog,
  tools: Tools,
  stage: Stage,
  next: Stage,
  before: ToolWorld,
  now: ToolWorld,
): Stage {
  if (next.editing === NOT_EDITING) return next
  const was = toolOf(catalog, tools, stage, before, USER)
  const is = toolOf(catalog, tools, next, now, USER)
  return was === is ? next : setEditing(next, NOT_EDITING)
}

// ブックが変わったとき、そのブックを開いている全部のステージを合わせる（followIn。tools はスクリーンの今の道具、before は変わる前のブック、records は今のレコード）
export function followBook(
  catalog: CoreCatalog,
  ws: Workspace,
  tools: Tools,
  book: Book,
  records: Records,
  before?: Book,
): Workspace {
  const stages = ws.stages.map(s => followIn(catalog, tools, s, book, records, before))
  return stages.every((s, i) => s === ws.stages[i]) ? ws : { ...ws, stages }
}

// followLibrary の答え: 開いていたブックが全部無くなり、ステージが 1 つも残らない
export const NO_STAGES_LEFT = "no-stages-left"

// 書庫が変わったとき（tools はスクリーンの今の道具。now は今の、ブックの一覧とページとフォルダの表。before は変わる前のそれら。records は今のレコード）: 開いていた物が無くなったステージは閉じ（1 つも残らなければ NO_STAGES_LEFT）、
// 残った物には合わせる。無くなったとするのは、ブックが一覧に無い・ブックの外のページやバインダが開ける物でなくなった（core/folders-tree.ts の outsidePageIn・outsideBinderIn）とき。
// 中身をまだ持っていないページがあるだけの物（ゴミ箱の外）は、無くなったとせず、中身が届くまでそのままにする。
// ただし、開いているページが一覧のブックの中か、ブックの外のバインダの中へ移されたなら、閉じずに、移った先のページとして開いた形にする。
// 参照エントリを開いているステージは、指す先が変わったことにも合わせる（core/stage-open.ts の followReference）
export function followLibrary(
  catalog: CoreCatalog,
  ws: Workspace,
  tools: Tools,
  now: LibraryAndBooks,
  records: Records,
  before?: LibraryAndBooks,
): Workspace | typeof NO_STAGES_LEFT {
  const { books } = now
  // 開いていたページ id を、中へ入れたブックか、ブックの外のバインダ（どちらへも移されていなければ undefined）
  const movedInto = (id: string | null): Book | BinderEntry | undefined => {
    const entry = id === null ? NO_OUTERMOST : outermostOf(now, id)
    if (entry === NO_OUTERMOST || entry.kind === "page") return undefined
    return entry.kind === "book" ? books[entry.id] : outsideBinderIn(now, entry.id)
  }
  // ステージが開いている物（何も開いていなければ "none"、無くなっていれば undefined）。開いていたページがよそへ移されていれば、移った先のブックかバインダ
  const held = (s: Stage): Book | ItemPage | BinderEntry | "none" | undefined => {
    if (s.opened === NOTHING_OPENED) return "none"
    const { kind, id } = s.opened.outermost
    if (unheldIn(now, id).length > 0 && !inTrash(now.folders, id)) return "none"
    if (kind === "book") return books[id]
    const here = kind === "page" ? outsidePageIn(now, id) : outsideBinderIn(now, id)
    const page = shownPageId(s.opened)
    return here ?? movedInto(page === NO_PAGE ? null : page)
  }
  const gone = ws.stages.filter(s => held(s) === undefined).map(s => s.id)
  if (gone.length === ws.stages.length) return NO_STAGES_LEFT
  const left = gone.reduce(close, ws)
  const stages = left.stages.map(s => {
    const has = held(s)
    if (has === undefined || has === "none") return s
    const at = openedEntry(s.opened)
    if ("kind" in has) {
      // ブックの外のページ・バインダも、今の道具が替わった（ロックされたなど）なら、その場の編集を終える
      const next =
        has.kind === "page"
          ? followOutsidePage(catalog, s, has)
          : at?.id === has.id
            ? followOutsideBinder(catalog, s, has, before && outsideBinderIn(before, has.id))
            : followInto(catalog, s, has)
      return before ? editEndedOnToolChange(catalog, tools, s, next, { ...before, records }, { ...now, records }) : next
    }
    if (at?.kind !== "book") return followInto(catalog, s, has)
    // 参照エントリを開いていれば、指す先の変わりにも合わせる
    return followReference(followIn(catalog, tools, s, has, records, before?.books[has.id]), has, now, before)
  })
  return stages.every((s, i) => s === left.stages[i]) ? left : { ...left, stages }
}

// 何も開いていないステージ 1 つにした並び（カレントのステージを残す）
export function emptied(ws: Workspace): Workspace {
  return { ...ws, stages: [closeBook(currentStage(ws))] }
}

// プラグインの見た目に見せるステージ（読むだけ）: 開いているもの・倍率・選んでいる物とその場の編集中か・置こうとしているアイテム・今の道具と、
// それがドラッグで紙をずらす道具か（pans。そのあいだ、ビューはアイテムを選んだり動かしたりしない）。
// 紙をずらす量（pan）は入れない（パンのたびに図を描き直さないため。読むのは matomezu/ui の useStagePan・useLatestPan）。
// 表示領域の大きさ・右プレスメニューなど、中の状態は見せない（matomezu/ui の useStage）
export type StageView = Pick<Stage, "opened" | "zoom" | "selection" | "placing" | "edits"> & {
  editing: Editing // その場の編集の名前（下書きは見せない）
  mode: StageMode["kind"] // 編集の間か、印刷プレビューの間か
  printRange: PrintRange // 印刷プレビューの印刷範囲（編集の間は WHOLE_RANGE）
  tool: ToolId | typeof NO_TOOL // 今の道具（ページのタイプが道具を使わない・使える道具が無ければ NO_TOOL）
  pans: boolean // 紙をずらす道具か（印刷プレビューの間は、いつもずらす）
}

export function stageView(
  catalog: CoreCatalog,
  stage: Pick<Stage, "opened" | "mode" | "zoom" | "selection" | "placing" | "edits"> & {
    editing: Editing | StageEditing
  },
  tool: ToolId | null,
): StageView {
  const { opened, zoom, selection, placing, edits } = stage
  const editing = typeof stage.editing === "string" ? stage.editing : stage.editing.name
  const mode = stage.mode.kind
  return {
    opened,
    mode,
    printRange: stage.mode.kind === "print-preview" ? stage.mode.range : WHOLE_RANGE,
    zoom,
    selection,
    editing,
    placing,
    edits,
    tool: tool ?? NO_TOOL,
    pans: mode === "print-preview" || (tool !== null && toolDef(catalog, tool).pans === true),
  }
}
