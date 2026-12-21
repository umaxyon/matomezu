// 印刷プレビュー: ステージで開いたステージエントリ（ブック・ブックの外のバインダ・ブックの外のページ 1 枚。previewed.ts）の、印刷範囲のページの印刷区画を並べて、見るだけで見せる（ステージの見え方は core/stage.ts の StageMode）。
// 開くのはフッタメニューのボタン（コマンド print-preview-open。範囲は全部）と、ページのタブ・ページ一覧の右クリック（コマンド print-preview-of。範囲は名指した物だけ）。開くと右サイドパネルに印刷プレビューの設定を出し、右サイドパネルを閉じれば印刷プレビューも閉じる
// （閉じたときに戻す見え方は、ステージの印刷プレビューが持つ。右サイドパネルの戻しは使わない）。
// 設定（settings.ts）を変えるのはアクション print-preview-update だけで、印刷プレビューの間も行え、画面の履歴（Undo）には入れない

import { z } from "zod"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import { problem } from "../../../core/errors"
import type { Folder, Library, PageRow } from "../../../core/folders"
import { inTrash, NO_OUTERMOST, type Outermost, outermostOf } from "../../../core/folders-tree"
import { idInText } from "../../../core/id-in-text"
import type { ItemPage } from "../../../core/placed"
import { openedEntry, type PrintRange, WHOLE_RANGE } from "../../../core/stage"
import type { CommandActions, CommandContext } from "../../../store/commands/def"
import { calledStageOf } from "../../../store/commands/def"
import type { SettingReader } from "../book-settings"
import { outermostSettingsPatch, settingValue, withOutermostSettings } from "../book-settings"
import { kit } from "../kit"
import type { GrowSides, NO_GROW } from "../place/grow"
import { RIGHT_SIDE_PANEL_OPEN } from "../right-side-panel"
import { fitSideView, moveHere } from "../zoom"
import { hasCrossing } from "./entry-sheets"
import { printCheckOpen } from "./panel-id"
import { type PreviewedEntry, previewedIn } from "./previewed"
import { PRINT_READY_STATE } from "./print-state"
import { PRINT_PREVIEW_FLOW } from "./settings"

// 印刷区画を数える物: print は印刷プレビューと印刷に並べる並べ方、screen はステージに描く並べ方
export type SheetPurpose = "print" | "screen"

// ページの印刷区画: 紙の大きさで区切った columns 列 × rows 行と、何かが載っている印刷区画の鍵（作るのは filled.ts の printSheetsOf）
export interface PrintSheets {
  columns: number
  rows: number
  filled: ReadonlySet<string>
}

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // 印刷区画の境目をまたぐ形の扱い: ask なら、印刷プレビューを開く前に直してもらう（利用者が手で形を置くタイプ）。
    // 無ければ、またいだまま紙の境目で切れて刷る（並べ方が自動のタイプ）。印刷区画より大きい形は、どちらでも切れて刷る
    printCrossing?: "ask"
  }
  interface PresentationExtras {
    // false なら、このプレゼンテーションのページは刷らず、絵にも描かない（紙が効かない。paper: false と一緒に書く）。
    // そのタイプのページは、紙と向きの入力Form を出さず、紙と向きを受け付けるアクションが断る（ページの紙と向きの値は残す）
    drawn?: false
    // ページ page の印刷区画。並べ方を描くときに決めるプレゼンテーション（ツリーなど）が、ビューがステージに知らせる広さと同じ座標で返す。
    // setting はそのページで効いている設定の値、grow は増やす向き（可変ページでなければ NO_GROW）。purpose は数える物: print は印刷プレビューと
    // 印刷に並べる並べ方（改ページなど印刷のときだけの並べ直しのあと）、screen はステージに描く並べ方（何も載っていない印刷区画を暗くするのに使う）。
    // 無ければ、形の位置から決める（base の pageArea と filledSheets）
    printSheets?(
      catalog: CoreCatalog,
      page: ItemPage,
      on: { setting: SettingReader; grow: GrowSides | typeof NO_GROW; purpose: SheetPurpose },
    ): PrintSheets
  }
}

// drawn: false は paper: false のプレゼンテーションだけが書く（台帳アセンブルのときの確かめ。ビューとの食い違いは見た目の確かめ DRAWN_VIEW_CHECK）
export const DRAWN_CHECK: CatalogCheckDef = catalog =>
  [...catalog.presentations.values()]
    .filter(p => p.drawn === false && p.paper !== false)
    .map(p => problem("E162", { id: p.id }))

export {
  PRINT_PREVIEW_BACKGROUND,
  PRINT_PREVIEW_BOOK_NAME,
  PRINT_PREVIEW_FLOW,
  PRINT_PREVIEW_ORDER,
  PRINT_PREVIEW_PAGE_NAME,
  PRINT_PREVIEW_SETTING_CHECK,
  PRINT_PREVIEW_SHEET_NUMBERS,
} from "./settings"

const ARGS = z.strictObject({
  entry: z.string().min(1), // ステージエントリ（ブック・ブックの外のバインダ・ブックの外のページ 1 枚）の id
  settings: z.record(z.string(), z.unknown()), // 印刷プレビューの設定の項目（printPreview。形は機能台帳で決まるので AI には describeArgs で見せる）
})

// ステージエントリ entry の印刷プレビューの設定の項目を変える（渡した項目だけ。null は既定に戻す）。印刷プレビューの組に無い項目や形に合わない値は、どの項目かを添えて断る。
// ステージエントリでない物（フォルダ・ブックの中のページとバインダ・バインダの中のページ・ゴミ箱の中の物）は断る
export const PRINT_PREVIEW_UPDATE = kit.defineAction({
  id: "print-preview-update",
  history: false,
  visitorLocal: true,
  aiDescription:
    "Change the print preview settings (how the print preview arranges and labels the print areas) of a book, or of a page or a binder that is not in a book: entry is its id (not in the trash), settings the values keyed by the setting's id; the settings and their values are in args. Only what is given changes; null goes back to the default. Refused for a page or a binder in a book, and for a page in a binder (they have no print preview settings). The other settings of a book are changed by @matomezu/base:book-update (refused here). The user's undo does not take it back.",
  title: "Change print preview",
  target: "library",
  permissionScope: { entry: "entry", where: "settings" },
  args: ARGS,
  describeArgs: catalog =>
    z.strictObject({
      entry: z.string().min(1),
      settings: outermostSettingsPatch(catalog, "print-preview") ?? z.strictObject({}),
    }),
  run: (library, args, ctx) => {
    const entry = outermostOf(library, args.entry)
    if (entry === NO_OUTERMOST || entry.id !== args.entry || inTrash(library.folders, args.entry))
      return { declined: "entry is not a book, or a page or a binder that is not in a book" }
    const held = entry.kind === "page" ? library.pages[entry.id] : library.folders[entry.id]
    if (!held) return { declined: `the ${entry.kind} ${idInText(entry.id)} has no row in the library` }
    const next = withOutermostSettings(ctx.catalog, held, args.settings, "print-preview")
    if ("declined" in next) return next
    return { next: withOutermostRow(library, entry, next), result: null }
  },
})

// 印刷プレビューで、並べる向きと交わる辺（縦に並べるなら幅、横なら高さ）を表示領域に合わせる（開いたときもこの見え方。もうこの見え方なら押せない）
export const PRINT_PREVIEW_FIT = kit.defineCommand({
  id: "print-preview-fit",
  shownToVisitors: true,
  title: "Fit to width",
  run: (ctx, a) => {
    const stage = calledStageOf(ctx)
    if (stage) moveHere(a, stage, fitSideView(stage, sideOf(ctx)))
  },
  when: ctx => ctx.stage.mode === "print-preview",
  enabled: ctx => {
    const stage = calledStageOf(ctx)
    return stage !== undefined && fitSideView(stage, sideOf(ctx)) !== stage
  },
})

// 印刷プレビューで合わせる辺（縦に並べるなら幅、横に並べるなら高さ）
export function fitSide(catalog: CoreCatalog, previewed: PreviewedEntry | null): "width" | "height" {
  return previewed && settingValue(catalog, previewed.holder, PRINT_PREVIEW_FLOW) === "row" ? "height" : "width"
}
const sideOf = (ctx: CommandContext) => fitSide(ctx.catalog, previewedIn(ctx))

// 開いているステージエントリを、ステージ ctx.stage で、印刷範囲 range（言わなければ全部）の印刷プレビューで見せる。右サイドパネルは印刷プレビューのビューが開く。
// 印刷区画の境目をまたいだ形を直してもらうタイプで、範囲の中にまたいだ形があれば、印刷プレビューは開かず、それを知らせる右サイドパネルを開く
function openPreview(ctx: CommandContext, a: CommandActions, range: PrintRange = WHOLE_RANGE) {
  const previewed = previewedIn(ctx, range)
  if (previewed && openedEntry(calledStageOf(ctx)?.opened) && hasCrossing(ctx.catalog, previewed)) {
    a.command(RIGHT_SIDE_PANEL_OPEN.id, printCheckOpen(previewed.id, range))
    return
  }
  a.openPrintPreview(range)
}

// 開いているステージエントリを印刷プレビューで見せる（ステージエントリを開いて編集している間）

export const PRINT_PREVIEW_OPEN = kit.defineCommand({
  id: "print-preview-open",
  shownToVisitors: true,
  title: "Print preview",
  run: (ctx, a) => openPreview(ctx, a),
  when: ctx => previewedIn(ctx) !== null && ctx.stage.mode === "edit",
})

// ページのタブ・ページ一覧の右クリックで名指したバインダ・ページ・参照エントリ（呼ぶ引数）の id
type Named = { page: string } | { binder: string } | { reference: string }
const namedId = (named: Named): string =>
  "page" in named ? named.page : "binder" in named ? named.binder : named.reference

// 名指した物 named だけを印刷範囲にして、印刷プレビューを開く（ページのタブ・ページ一覧の右クリック）。印刷プレビューの間なら、印刷範囲だけを替える。
// 出すのは、開いているステージエントリの並びにある物（バインダの中のページも）を名指したときだけ
export const PRINT_PREVIEW_OF = kit.defineCommand({
  id: "print-preview-of",
  shownToVisitors: true,
  title: "Print preview",
  run: (ctx, a, named: Named) => {
    const range = [namedId(named)]
    if (ctx.stage.mode === "edit") openPreview(ctx, a, range)
    else a.setPrintRange(range)
  },
  when: ctx => previewedIn(ctx) !== null,
  accepts: (ctx, named: Named) => (previewedIn(ctx, [namedId(named)])?.lineup.length ?? 0) > 0,
})

// 印刷: 印刷プレビューの間は、並べた印刷区画を刷る（印刷ダイアログ。測っている途中と、並べる物が無い間は押せない）。
// 刷ってもブックは変えないので、ビジターの窓でも刷れる（出さないと Mod+P がブラウザのふつうの印刷に流れ、画面がそのまま刷られる）。
// 編集している間は、印刷プレビューを開く（すぐには刷らない）
export const PRINT = kit.defineCommand({
  id: "print",
  shownToVisitors: true,
  title: "Print",
  run: (ctx, a) => {
    if (ctx.stage.mode === "edit") openPreview(ctx, a)
    else if (ctx.pluginState(PRINT_READY_STATE)) a.requestPrint()
  },
  when: ctx => previewedIn(ctx) !== null,
  enabled: ctx => ctx.stage.mode === "edit" || ctx.pluginState(PRINT_READY_STATE) === true,
})

export const PRINT_KEYS = [kit.defineKey({ id: "print-mod-p", key: "Mod+P", command: PRINT.id, scope: "stage" })]
export { breakShift } from "./breaks"
export { printSheetsOf, sheetShapes, sheetsOfShape } from "./filled"
export { MEASURES_STATES, type PRINT_MEASURES } from "./measures-state"
export { PRINT_PREVIEW_STATES, type PRINT_READY_STATE } from "./print-state"

// ステージエントリ entry の行を row に替えた書庫
function withOutermostRow(library: Library, entry: Outermost, row: PageRow | Folder): Library {
  return entry.kind === "page"
    ? { pages: { ...library.pages, [entry.id]: row as PageRow }, folders: library.folders }
    : { pages: library.pages, folders: { ...library.folders, [entry.id]: row as Folder } }
}
