// コマンドの定義: 画面の入口。ボタン・メニュー・キーなどから id で呼ぶ。
// データを変えるのはアクションで、コマンドは store の操作（ステージ・ダイアログ・アクション）を呼ぶだけ

import { isVisitor } from "../../core/actor"
import type { Annotation } from "../../core/annotation"
import { NO_BOOK } from "../../core/book"
import type { BookAnnotationsOf, BookOn } from "../../core/book-annotation"
import type {
  ActionId,
  ActionTable,
  CommandExtras,
  CommandId,
  ContextMenuId,
  ContextMenuTable,
  MenuId,
  ToolId,
} from "../../core/catalog"
import type { Clipboard, ClipboardUse } from "../../core/clipboard"
import type { CoreCatalog } from "../../core/core-catalog"
import { ANY_PAGE_TYPE, type NO_CONTROL_CENTER } from "../../core/def/action"
import type { ArgsOfType, Where } from "../../core/def/permission-scope"
import type { NO_STATE, PluginStateDef, PluginStateRead, StateRead } from "../../core/def/plugin-state"
import type { NO_NAME } from "../../core/entry-titles"
import { fail } from "../../core/errors"
import type { Folders, PageMeta } from "../../core/folders"
import { outsideAsked } from "../../core/folders-tree"
import type { UnreadableItem } from "../../core/folders-unreadable"
import type { Point } from "../../core/geom"
import type { History } from "../../core/history"
import type { MessageKey } from "../../core/i18n/i18n"
import type { AskedOutermost } from "../../core/inspect"
import type { Books } from "../../core/library"
import type { ArgsOf } from "../../core/perform"
import type { ItemPage } from "../../core/placed"
import type { RecordAnnotationsOf, RecordOn } from "../../core/record-annotation"
import type { RecordReader } from "../../core/record-source"
import type { BinderEntry, Book } from "../../core/schema/book"
import type { Settings } from "../../core/settings"
import { editedPageId, NO_PAGE, NO_PAPER, NOTHING_OPENED, type Stage, shownPageId, toPaper } from "../../core/stage"
import type { NO_TOOL, NO_TOOL_SET } from "../../core/tools"
import type { StageListed, WindowState } from "../../core/window"
import type { StageView, Workspace } from "../../core/workspace"
import type { Actions, BoundPlaceActions, ProbeActions, WindowActions } from "../actions"
import type { NO_DIALOG, OpenedDialog } from "../dialogs"
import type { Defs } from "./index"

// コマンドの許可スコープ: "book" はページもアイテムも変えない、"opened-page" は開いているページ、"edited-page" はステージが直しているページ（editedPage）、
// "selection" はステージが直しているページの選んでいる物（形の中身やページのフィールドの中の物も含む）。
// { page } には、ページの id が入っている引数の名前を書く（右クリックしたページのように、引数が所を決めるとき）。
// { entry } にはエントリ（ページかバインダ）の id、{ creates } には作るページのタイプの id が入っている引数の名前を書く（アクションの許可スコープと同じ）。
// 言葉で言えなければ、呼ばれた場所の様子と引数（まだ無ければ undefined）から所を返す関数
type CommandScope<A = unknown> =
  | "book"
  | "opened-page"
  | "edited-page"
  | "selection"
  | { page: ArgsOfType<A, string> }
  | { entry: ArgsOfType<A, string> }
  | { creates: ArgsOfType<A, string> }
  | ((ctx: CommandContext, args: A | undefined) => Where)

// 表に並べたコマンドの許可スコープ（引数の形を問わない形。書くときの型は CommandScope<A>）
export type AnyCommandScope =
  | "book"
  | "opened-page"
  | "edited-page"
  | "selection"
  | { page: string }
  | { entry: string }
  | { creates: string }
  | ((ctx: CommandContext, args: never) => Where)

// 呼ばれた場所の様子 ctx と引数 args（まだ無ければ undefined）での、コマンドの許可スコープの所
export function commandScopeOf(
  scope: AnyCommandScope | undefined,
  ctx: CommandContext,
  args?: unknown,
): Where | undefined {
  if (scope === undefined) return undefined
  if (scope === "book") return {}
  if (typeof scope === "function") return scope(ctx, args as never)
  if (typeof scope === "object" && ("entry" in scope || "creates" in scope)) {
    const key = "entry" in scope ? scope.entry : scope.creates
    const value = typeof args === "object" && args !== null ? (args as Record<string, unknown>)[key] : undefined
    // 作るタイプがまだ無ければ、どれかのタイプを作るとして問う（エントリがまだ無ければ、分からない）
    if ("creates" in scope) return { creates: typeof value === "string" ? value : ANY_PAGE_TYPE }
    return typeof value === "string" ? { entries: [value] } : undefined
  }
  if (typeof scope === "object") {
    const page = typeof args === "object" && args !== null ? (args as Record<string, unknown>)[scope.page] : undefined
    // 引数がまだ無ければ、所は分からない（問う側が、開いているページで問う）
    return typeof page === "string" ? { page } : undefined
  }
  if (scope === "opened-page") {
    const page = shownPageId(ctx.stage.opened)
    return page === NO_PAGE ? {} : { page }
  }
  // 選んでいる物は、ステージが直しているページの物（バインダ背景を直している間は、バインダ背景のページの物）
  const page = editedPageId(ctx.stage, ctx.folders)
  const on = page === NO_PAGE ? {} : { page }
  return scope === "edited-page" ? on : { ...on, ids: ctx.stage.selection }
}

// 呼ばれた場所のスクリーン（コマンドの文脈が持つ形。ほかのスクリーンを名指さないよう、id は持たない）
export interface CalledScreen {
  def: string // スクリーンの定義の id
  props: unknown // 開くときに渡された値
  stages: boolean // ステージを並べるスクリーンか
}

// スクリーンから呼ぶコマンド（defineScreenCommand）が受け取る、呼ばれた場所の様子。ステージを持たないスクリーンからも呼べるように、ステージ・ブックを持たない
export interface ScreenCommandContext {
  catalog: CoreCatalog
  controlCenter: string | typeof NO_CONTROL_CENTER // インスタンスのコントロールセンターの定義の id（無ければ NO_CONTROL_CENTER）
  screen: CalledScreen // 呼ばれた場所のスクリーン（スクリーンの外から呼ばれたら、カレントスクリーン）
  arrangement: { id: string } // 窓のスクリーンアレンジメントの定義の id（値は並べるスクリーンを名指すので持たない）
  settings: Settings
  dialog: OpenedDialog | typeof NO_DIALOG // 開いているダイアログ（無ければ NO_DIALOG）
  contextMenuOpen: boolean // 右クリックのメニューを開いているか（右クリックされた物は、メニューの行が呼ぶ引数で受け取る: accepts と run）
  readonly [PICKER_OPEN]: boolean // 右プレスメニューを開いているか（窓に 1 つ。プラグイン API の文脈には出さない。base のコマンドが pickerOpenOf で読む）
  // 呼ばれた所（ステージか、ステージを並べないスクリーン）で使う道具の組と今の道具（道具を使わない所は NO_TOOL_SET と NO_TOOL。今の道具は、使える道具が無ければ NO_TOOL）
  toolSet: string | typeof NO_TOOL_SET
  tool: ToolId | typeof NO_TOOL
  toolUsable(tool: string): boolean // この窓が、呼ばれた所で道具 tool を使えるか（ステージなら開いている物のページで）
  libraryHistory: History // 書庫の履歴
  folders: Folders // 書庫のフォルダの表（書庫ホーム・ゴミ箱・フォルダ・ブック・バインダの行と並び。並びは隠しページを除く。読むだけ。ページの中身は pageOf で読む）
  pageTitle(page: string): string | typeof NO_NAME // ページ page の名前（名前の無いページ・表に無い物は NO_NAME）
  pageOf(page: string): ItemPage | typeof NO_PAGE // 開けるページ page の中身（読むだけ。ゴミ箱の中・表に無いページ・隠しページと、窓が中身を持たないページは NO_PAGE）
  pageMeta(page: string): PageMeta | typeof NO_PAGE // 開けるページ page のページメタ（窓が中身を持たないページも。ゴミ箱の中・表に無いページ・隠しページは NO_PAGE）
  // コマンドを持つプラグインが宣言したプラグイン状態 def の今の値（スクリーンごとの宣言は呼ばれた場所のスクリーンの値、ステージごとの宣言は呼ばれた場所のステージの値。
  // 無ければ、既定を持つ宣言は既定、持たない宣言は NO_STATE。ほかのプラグインの宣言は E125。変えるのは run が受け取る updatePluginState と resetPluginState）
  pluginState: PluginStateRead
  // コマンドの定義の readsSubjects に書いた種類のレコードを読む（ほかの種類は none と空）
  read: RecordReader
  // readsSubjects に書いた種類のレコード id のアノテーション（ほかの種類は空）
  recordAnnotations: RecordAnnotationsOf
  // ブックかブックの外のバインダ id のアノテーション
  bookAnnotations: BookAnnotationsOf
  // matomezuクリップ置き場（core/clipboard.ts）のうち、コマンドを持つプラグインの種類 kind の物の中身（無ければ NO_CLIP_DATA。置いた時と今で定義の版が違えば OTHER_VERSION。右クリックのメニューの貼り付けが読む）
  windowClip(kind: string): unknown
}

// CommandContext の book の、開いている物がブックでないとき（何も開いていないか、ブックの外のページ）の値（core/book.ts）
export { NO_BOOK }
// CommandContext の binder の、開いている物がブックの外のバインダでないときの値
export const NO_OUTSIDE_BINDER = "none"
// CommandContext の page の、ページを開いていないときの値は NO_PAGE（core/stage.ts）
export { NO_PAGE }

// ステージから呼ぶコマンド（defineCommand）が受け取る、呼ばれた場所の様子
export interface CommandContext extends ScreenCommandContext {
  stage: StageView // 呼ばれた場所のステージ（読むだけ。見た目の useStage と同じ）
  book: Book | typeof NO_BOOK // そのステージで開いているブック（並びは隠しページを除く。開いている物がブックでなければ NO_BOOK）
  outsideBinder: BinderEntry | typeof NO_OUTSIDE_BINDER // そのステージで開いているブックの外のバインダ（中のページごと。並びは隠しページを除く。開いている物がブックの外のバインダでなければ NO_OUTSIDE_BINDER）
  page: ItemPage | typeof NO_PAGE // そのステージで開いているページ（ブックの中でも外でも。ページを開いていなければ NO_PAGE）
  // そのステージが直しているページ: バインダ背景を直している間（背景編集モード）は開いているページのバインダのバインダ背景のページ、ほかは page。
  // 形を置く・動かすなど、直している並びの物を変えるコマンドはこれを使う
  editedPage: ItemPage | typeof NO_PAGE
  history: History // そのステージで開いているステージエントリ（ブックか、ブックの外のページ・バインダ）の、画面の履歴（何も開いていなければ空）
  annotations: readonly Annotation[] // 開いているページのアノテーション（読むだけ。ページを開いていなければ空）
  toPaper(p: Point): Point | typeof NO_PAPER // 表示領域の中の点（左上から）を、そのステージの今の紙の上の点に直す（紙が無ければ NO_PAPER）
}

// 開いているスクリーン 1 枚（id 付き。base のコマンドが screensOf で読む）
export interface OpenScreen extends CalledScreen {
  id: string // 開いた 1 枚ごとの id
  stageList: readonly StageListed[] // ステージの並び（左から。何かを開いているか付き。ステージを並べないスクリーンなら空）
  currentStage: string // カレントのステージの id（ステージを並べないスクリーンなら NO_STAGE）
}

// スクリーンから呼ぶコマンドの文脈ごとの、ほかのスクリーンを名指す物（呼ばれた場所のスクリーンの id・開いているスクリーンをカレントにした順に並べた物（最後がカレントスクリーン）・
// スクリーンアレンジメントの値）。プラグイン API の文脈のフィールドにはしない。base のコマンドが screensOf・arrangementValueIn で読む
export interface ScreenFrame {
  here: string
  screens: readonly OpenScreen[]
  arrangementValue: unknown
}
const frames = new WeakMap<ScreenCommandContext, ScreenFrame>()

// ctx に、ほかのスクリーンを名指す物 frame を結ぶ（ctx を返す）
export function withScreenFrame<C extends ScreenCommandContext>(ctx: C, frame: ScreenFrame): C {
  frames.set(ctx, frame)
  return ctx
}

// コマンドの文脈 ctx の、開いているスクリーンをカレントにした順に並べた物（最後がカレントスクリーン。withScreenFrame を通した文脈だけが持つ）
export const screensOf = (ctx: ScreenCommandContext): readonly OpenScreen[] => frames.get(ctx)?.screens ?? []

// コマンドの文脈 ctx の、スクリーンアレンジメントの値
export const arrangementValueIn = (ctx: ScreenCommandContext): unknown => frames.get(ctx)?.arrangementValue

// コマンドの文脈 ctx の、呼ばれた場所のスクリーンの id（store が、スクリーンごとのプラグイン状態の置き場に使う）
export const calledScreenIdOf = (ctx: ScreenCommandContext): string => frames.get(ctx)?.here ?? fail("E116")

// コマンドの文脈ごとの、読めない物のフォルダの直下の物（書庫の表 folders に入らず、プラグイン API にも出さない。base の書庫のコマンドが読む）
const unreadableItems = new WeakMap<ScreenCommandContext, readonly UnreadableItem[]>()

// ctx に、読めない物のフォルダの直下の物 items を結ぶ（ctx を返す）
export function withUnreadableItems<C extends ScreenCommandContext>(ctx: C, items: readonly UnreadableItem[]): C {
  unreadableItems.set(ctx, items)
  return ctx
}

// コマンドの文脈 ctx の、読めない物のフォルダの直下の物（並びの順。withUnreadableItems を通した文脈だけが持つ）
export const unreadableItemsIn = (ctx: ScreenCommandContext): readonly UnreadableItem[] =>
  unreadableItems.get(ctx) ?? NO_UNREADABLE_ITEMS
const NO_UNREADABLE_ITEMS: readonly UnreadableItem[] = []

// コマンドの文脈ごとの、配布元の登録が無いので書庫の表に入れなかった物の id（状態の catalogHidden。プラグイン API に出さない。base の書庫のコマンドが読む）
const catalogHidden = new WeakMap<ScreenCommandContext, readonly string[]>()

// ctx に、書庫の表に入れなかった物の id ids を結ぶ（ctx を返す）
export function withCatalogHidden<C extends ScreenCommandContext>(ctx: C, ids: readonly string[]): C {
  catalogHidden.set(ctx, ids)
  return ctx
}

// コマンドの文脈 ctx の、書庫の表に入れなかった物の id（withCatalogHidden を通した文脈だけが持つ）
export const catalogHiddenIn = (ctx: ScreenCommandContext): readonly string[] =>
  catalogHidden.get(ctx) ?? NOTHING_CATALOG_HIDDEN
const NOTHING_CATALOG_HIDDEN: readonly string[] = []

// コマンドの文脈ごとの、ステージの並びと道具（表示領域の大きさ・右プレスメニューなども持つので、プラグイン API の文脈のフィールドにはしない。base のコマンドが workspaceOf で読む）と、
// 開けるブックの一覧（base のコマンドが booksOf で読む）。
// これを読む workspaceOf・booksOf・calledStageOf は、使うのが base だけでも土台に置く（store の外に出さない workspaces を読むので、base からは書けない）
const workspaces = new WeakMap<CommandContext, { workspace: Workspace; stage: string; narrow: boolean; books: Books }>()

// ctx に、ステージの並び workspace から紙の上の点を求める toPaper を足した、コマンドの文脈（books は、開けるブックの一覧）
export function withWorkspace(
  ctx: Omit<CommandContext, "toPaper">,
  workspace: Workspace,
  stageId: string,
  books: Books,
  narrow: boolean,
): CommandContext {
  const full: CommandContext = {
    ...ctx,
    toPaper: p => {
      const stage = workspace.stages.find(s => s.id === stageId)
      return stage ? toPaper(stage, p) : NO_PAPER
    },
  }
  workspaces.set(full, { workspace, stage: stageId, books, narrow })
  return full
}

// コマンドの文脈 ctx の、ステージの並びと道具（withWorkspace が作った文脈だけが持つ。写した文脈は持たない）
export const narrowForStages = (ctx: CommandContext): boolean => workspaces.get(ctx)?.narrow ?? fail("E116")
export const workspaceOf = (ctx: CommandContext): Workspace => workspaces.get(ctx)?.workspace ?? fail("E116")

// 文脈 ctx のステージで開いている物のうち、アクションを使えるかを問う相手（core/stage.ts の askedOutermostOf と同じ分け方: ブックか、ブックでないステージエントリなら開いているページ 1 枚。
// どちらも開いていなければ undefined）
export function askedIn(ctx: CommandContext): AskedOutermost | undefined {
  if (ctx.book !== NO_BOOK) return { book: ctx.book }
  if (ctx.stage.opened === NOTHING_OPENED || ctx.stage.opened.outermost.kind === "book" || ctx.page === NO_PAGE)
    return undefined
  const asked = outsideAsked(ctx.folders, ctx.page)
  const binder = ctx.outsideBinder
  return binder === NO_OUTSIDE_BINDER ? asked : { ...asked, binder }
}

// コマンドの文脈 ctx の、開けるブックの一覧（プラグイン API の文脈には出さない。base のコマンドが、開いていないブックの名前を読む）
export const booksOf = (ctx: CommandContext): Books => workspaces.get(ctx)?.books ?? {}

// 文脈が持つ、右プレスメニューを開いているか（土台が書く。読むのは pickerOpenOf）
export const PICKER_OPEN = Symbol("picker-open")

// コマンドの文脈 ctx で、右プレスメニューを開いているか（窓に 1 つ。プラグイン API の文脈には出さない。base のコマンドが読む）
export const pickerOpenOf = (ctx: ScreenCommandContext): boolean => ctx[PICKER_OPEN]

// コマンドの文脈ごとの、呼ばれた所で右プレスメニューを開けるかを求める物（土台が結ぶ: store/commands/index.ts。判定は store/picker.ts）
const pickerOpenables = new WeakMap<ScreenCommandContext, () => boolean>()

// ctx に、呼ばれた所で右プレスメニューを開けるかを求める物 openable を結ぶ
export function withPickerOpenable(ctx: ScreenCommandContext, openable: () => boolean): void {
  pickerOpenables.set(ctx, openable)
}

// コマンドの文脈 ctx の、呼ばれた所で右プレスメニューを開けるか（道具の組を使うか、右プレスボタンのどれかが出ている。プラグイン API の文脈には出さない。base のコマンドが読む）
export const pickerOpenableOf = (ctx: ScreenCommandContext): boolean => pickerOpenables.get(ctx)?.() ?? false

// コマンドの文脈 ctx の、呼ばれたステージの中の状態（表示領域の大きさ・ずらす量など。プラグイン API の文脈には出さない。base のコマンドが読む）
export function calledStageOf(ctx: CommandContext): Stage | undefined {
  const held = workspaces.get(ctx)
  return held?.workspace.stages.find(s => s.id === held.stage)
}

// コマンドが受け取る store の操作: 窓の操作と、呼ばれた場所（ステージから呼ぶコマンドはそのステージ、スクリーンから呼ぶコマンドはそのスクリーン）に向けた操作に、
// そのコマンドを持つプラグインのプラグイン状態を変える操作を足したもの
export interface CommandActions extends WindowActions, BoundPlaceActions {
  // このコマンドを持つプラグインが宣言したプラグイン状態 def の値を、今の値から change が返す値にする（NO_STATE を返せば消す。ステージごとの宣言は呼ばれた場所のステージの値）。1 回のコマンドで何度書いても、store には 1 回で書く。画面の場所に入れる宣言の形に合わなければ E123。
  // at.screenDef を渡すと、スクリーンごとの宣言を、呼ばれた場所でなく、その定義の開いているスクリーン（複数なら最後にカレントにした 1 枚）の値に書く（開いていなければ何もしない。スクリーンごとの宣言でなければ E124）
  updatePluginState<S, D extends PluginStateDef<S>>(
    def: D & PluginStateDef<S>,
    change: (now: StateRead<D>) => D extends { default: unknown } ? S : S | typeof NO_STATE,
    at?: { screenDef: string },
  ): void
  // 同じく、def の値を消す（既定を持つ宣言は既定を、持たない宣言は NO_STATE を読むようになる）
  resetPluginState(def: PluginStateDef<unknown>): void
  // クリップボード（clipboard を名乗るコマンドは、 matomezuクリップ置き場に書き（write・keep）、クリップボードのイベントの中で呼ばれたときは OS のクリップボードも読み書きできる。 matomezuクリップ置き場は文脈の windowClip で読む。名乗らないコマンドは NO_CLIPBOARD）
  clipboard: Clipboard
  // 時間のかかる計算 run を、処理中の表示を画面が描けるようにしてから行う（計算の間は画面が固まるため）。文脈は、呼んだときの物 ctx でなく、
  // 行うときに同じ場所で作り直した物を run に渡す。その場所が無くなったか、コマンドを押せなくなっていれば行わない。クリップボードは、呼ぶ前に読む
  runHeavy<C extends ScreenCommandContext>(ctx: C, run: (ctx: C, actions: CommandActions) => void): void
}

// コマンドに渡した操作ごとの、store の素の操作（ほかのスクリーン・ステージを名指す操作も持つ。プラグイン API には出さない。base のコマンドが storeActionsOf で読む）
export const givenActions = new WeakMap<CommandActions, Actions>()

// コマンドが受け取った操作 a の、store の素の操作（store がコマンドに渡した操作だけが持つ）
export const storeActionsOf = (a: CommandActions): Actions => givenActions.get(a) ?? fail("E116")

// コマンドを持つプラグインの、スクリーンごとかステージごとの宣言 def の値を、呼ばれた場所でない場所 at（スクリーンごとの宣言ならスクリーンの id、ステージごとの宣言ならステージの id）で、
// 今の値から change が返す値にする（updatePluginState と同じく、1 回のコマンドの書き込みにまとめる）。窓の範囲の宣言なら E124
export type UpdatePluginStateAt = <S, D extends PluginStateDef<S>>(
  at: string,
  def: D & PluginStateDef<S>,
  change: (now: StateRead<D>) => D extends { default: unknown } ? S : S | typeof NO_STATE,
) => void
// コマンドに渡した操作ごとの、ほかのスクリーンの自分の宣言の値を変える操作（プラグイン API には出さない。base のコマンドが updatePluginStateAtOf で読む）
export const givenScreenWrites = new WeakMap<CommandActions, UpdatePluginStateAt>()

// コマンドが受け取った操作 a の、ほかのスクリーンの自分の宣言の値を変える操作（store がコマンドに渡した操作だけが持つ）
export const updatePluginStateAtOf = (a: CommandActions): UpdatePluginStateAt =>
  givenScreenWrites.get(a) ?? fail("E116")

// コマンドを持つプラグインの、スクリーンごとの宣言 def の値を、呼ばれた場所でないスクリーン screen で消す（resetPluginState と同じく、1 回のコマンドの書き込みにまとめる）。スクリーンごとの宣言でなければ E124
export type ResetPluginStateAt = (screen: string, def: PluginStateDef<unknown>) => void
// コマンドに渡した操作ごとの、ほかのスクリーンの自分の宣言の値を消す操作（プラグイン API には出さない。base のコマンドが resetPluginStateAtOf で読む）
export const givenScreenResets = new WeakMap<CommandActions, ResetPluginStateAt>()
// コマンドが受け取った操作 a の、ほかのスクリーンの自分の宣言の値を消す操作（store がコマンドに渡した操作だけが持つ）
export const resetPluginStateAtOf = (a: CommandActions): ResetPluginStateAt => givenScreenResets.get(a) ?? fail("E116")
// コマンドに渡した操作ごとの、窓の今の値を読む口（プラグイン API には出さない。base のコマンドが下の口で読む）
export const givenWindowReads = new WeakMap<CommandActions, () => WindowState>()

// コマンドが受け取った操作 a で、窓の今の値を読む口（操作で窓を変えた後の値も読める。store がコマンドに渡した操作だけが持つ）
export const windowNowOf = (a: CommandActions): (() => WindowState) => givenWindowReads.get(a) ?? fail("E116")

// コマンドに渡した操作ごとの、窓の機能台帳と行う人（画面の useInstance と同じ物。プラグイン API には出さない。base のコマンドが下の口で読む）
export const givenDefs = new WeakMap<CommandActions, Defs>()

// コマンドが受け取った操作 a の、窓の機能台帳と行う人（store がコマンドに渡した操作だけが持つ）
export const windowDefsOf = (a: CommandActions): Defs => givenDefs.get(a) ?? fail("E116")

// コマンドに渡した文脈ごとの、同じ場所でほかのコマンド id を引数 arg で今押せるかを問う口（プラグイン API には出さない。base のコマンドが下の口で読む）
export const givenEnabled = new WeakMap<ScreenCommandContext, (id: string, arg: unknown) => boolean>()

// コマンドに渡した文脈ごとの、窓の機能台帳と行う人（コマンドに渡した操作から読める物と同じ。accepts・when から読むため。プラグイン API には出さない。base のコマンドが下の口で読む）
export const givenContextDefs = new WeakMap<ScreenCommandContext, Defs>()

// コマンドが受け取った文脈 ctx の、窓の機能台帳と行う人（store がコマンドに渡した文脈だけが持つ）
export const contextDefsOf = (ctx: ScreenCommandContext): Defs => givenContextDefs.get(ctx) ?? fail("E116")

// コマンドが受け取った文脈 ctx の場所で、ほかのコマンドを今押せるかを問う口（store がコマンドに渡した文脈だけが持つ）
export const enabledHereOf = (ctx: ScreenCommandContext): ((id: string, arg: unknown) => boolean) =>
  givenEnabled.get(ctx) ?? fail("E116")

// コマンドが受け取った操作 a の、アクションを行わずに確かめる操作（store がコマンドに渡した操作だけが持つ。プラグイン API には出さない）
export const tryPerformOf = (a: CommandActions): ProbeActions["tryPerform"] => storeActionsOf(a).tryPerform

// コマンドの定義の、呼ぶ場所によらない所
interface CommandDefBase<A, Tt extends string> extends CommandExtras {
  id: string // 本当の id。名前は「対象-動き」（例: stage-split）
  title: Tt
  // 行うアクション。どれかが、許可スコープの所（ブック・ページ・アノテーションが対象でなければコントロールセンター）で使えなければ、土台はこのコマンドを出さない。
  // どれも認可ステップに止められるなら、土台はこのコマンドを押せなくする（どれか 1 つでも行えれば押せる。基本設定のダイアログのように、行えるアクションだけを選んで行うコマンドのため）
  performs?: readonly ActionId[]
  // ビジターの窓にも出すか（見え方を変えるだけのコマンドに書く）。書かなければ、ビジターの窓では出さず、キーからも呼べない
  shownToVisitors?: boolean
  // "waits" なら、常駐へ送ったアクション（画面で先に行わなかった物）の答えを待つ間に呼ばれたとき、土台が 1 つだけ並べ、送った物の答えが全部来てから行う
  // （元に戻すのように、送った物が入れる履歴を読むコマンドのため。押せるかは行う時に見る）。待つ間に続けて呼ばれた物は捨て、ほかのコマンドを行ったか
  // 利用者の操作が履歴に入ったら、並べた物も捨てる。書かなければ、待たずにその場で行う
  whileSent?: "waits"
  // 許可スコープ: 行うアクションが、呼ばれた場所のブックのどこを変えるか（認可ステップに渡す）。ブックかページが対象のアクションを行うなら必ず書く
  permissionScope?: CommandScope<A>
  // 追加プラグインが入れてほしいメニュー。動いている matomezu の画面が、既定の UI マッピングの末尾に足す（placeAdded）。引数と合うかは defineCommand の型（CommandPlace）が確かめる。
  // anchorMenu は、押した物にアンカーがあるときにどの右クリックのメニューにも足す項目（LayoutDef の anchorMenu）、
  // leadMenu は、kind が button のメニューを除くどの右クリックのメニューにも先頭に置く項目（LayoutDef の leadMenu）、
  // pickerMenu は、右プレスメニューに並べる右プレスボタン（LayoutDef の pickerMenu）
  place?: {
    menus?: readonly MenuId[]
    contextMenus?: readonly ContextMenuId[]
    anchorMenu?: boolean
    leadMenu?: boolean
    pickerMenu?: boolean
  }
  // いつも出す物: パーツポジション（利用者の UI マッピングの差分）で隠させない（ビルトインプラグインだけが書ける。ui/arrangement.ts）
  alwaysShown?: true
  // キーで呼ぶコマンドと分けたコマンド（右クリックのメニューから貼るコマンドなど）が、自分のキーとして表示するキーバインドのコマンド。
  // 自分のキーバインドが無ければ、そのコマンドのキーバインドを表示だけに出す（そのキーでこのコマンドは呼ばれない）。借り先がさらに借りるのは error
  keyLabelFrom?: CommandId
  // 文脈の read と recordAnnotations で読むレコードの種類（書かなければ、どの種類も読まない。スクリーンで呼ばれたときの定義 onScreen も同じ種類を読む）
  readsSubjects?(catalog: CoreCatalog): readonly string[]
}

// ステージから呼ぶコマンド（defineCommand）。呼ばれた場所のステージとブックを受け取る
export interface StageCommandDef<A = undefined, Tt extends string = MessageKey> extends CommandDefBase<A, Tt> {
  from?: "stage"
  // "runs" なら、行うアクションが認可ステップに止められても押せる（止められたアクションは perform が断るので、run はそれで何も変えずに終える。
  // 取り消しのように、行えなくても終えられるコマンドのため）。書かなければ、どれも止められると押せない。使えない（出さない）ことと印刷プレビューの間は変えない
  denied?: "runs"
  // クリップボードの使い方（core/clipboard.ts）。名乗れば、キーで呼んだときは、続くブラウザのクリップボードのイベントの中で行い、操作の clipboard で読み書きする。
  // copy・cut はメニューから呼んでも、ホストクライアントにイベントを起こしてもらって同じ道で行う（起こせなければ、イベントの外で行う）
  clipboard?: ClipboardUse
  when(ctx: CommandContext): boolean // 出すか
  enabled?(ctx: CommandContext): boolean // 押せるか。無ければ、出ていれば押せる
  active?(ctx: CommandContext): boolean // 押されている状態か（メニューのボタンの見た目・OS のメニューの印）。無ければ押されていない
  run(ctx: CommandContext, actions: CommandActions, args: A): void
  // 呼ぶ引数 args で出すか。押す前に呼ぶ引数が分かっている所（右クリックのメニューの行・キーなど）と押したときだけ土台が呼び、
  // when と両方が真なら出す（押したときに偽なら、押しても行わない）。押す前に引数が分からなければ呼ばない。無ければ、どの引数も受け付ける
  accepts?(ctx: CommandContext, args: A): boolean
  // スクリーンで呼ばれたときの定義（ステージでない所から呼ばれたら、土台は when・run などをこちらで問う。持てば、スクリーンから呼ぶコマンドとしても数え、
  // スクリーンから呼ぶコマンドの範囲のキーにも置ける）。行えるのは、ブック・ページ・ページの物のアノテーションが対象でないアクションと、レコードのアノテーションだけ
  onScreen?: OnScreen<A>
}

// ステージから呼ぶコマンドの、スクリーンで呼ばれたときの定義（id・題・行うアクション・読むレコードの種類などは、ステージの定義と同じ）
export type OnScreen<A> = Pick<ScreenCommandDef<A>, "when" | "enabled" | "active" | "run" | "accepts" | "performsWith">

// スクリーンから呼ぶコマンド（defineScreenCommand）。ステージを持たないスクリーンからも呼べる（ステージ・ブックは受け取らない。ブック・ページ・アノテーションが対象のアクションは行わない）
export interface ScreenCommandDef<A = undefined, Tt extends string = MessageKey> extends CommandDefBase<A, Tt> {
  from: "screen"
  clipboard?: ClipboardUse // クリップボードの使い方（StageCommandDef の clipboard と同じ）
  when(ctx: ScreenCommandContext): boolean
  enabled?(ctx: ScreenCommandContext): boolean
  active?(ctx: ScreenCommandContext): boolean
  run(ctx: ScreenCommandContext, actions: CommandActions, args: A): void
  accepts?(ctx: ScreenCommandContext, args: A): boolean // 呼ぶ引数で出すか（StageCommandDef の accepts と同じ）
  // 引数 args で押したら行うアクションと、その引数（performs の中の、書庫か利用者の設定が対象の物。何も行わないなら空）。引数がまだ分からないなら "unknown"。
  // 名乗れば、土台は押す前にその引数で問う（書庫が対象のアクションなら、許可スコープが引数から出すブックの認可ステップにも）。名乗ったアクションのどれかが止められれば押せない。
  // 名乗らないか "unknown" なら、コントロールセンターにだけ問う。押す前に引数が分からなければ、土台は呼ばない（コントロールセンターにだけ問う）
  performsWith?(ctx: ScreenCommandContext, args: A): readonly PerformedWith[] | typeof UNKNOWN_PERFORMED
}

// スクリーンから呼ぶコマンドが名乗れるアクション: 書庫か利用者の設定が対象のもの（Id の中の。ほかは、引数だけでは問う所が決まらない。レコードのアノテーションは on を添えて名乗る）
type NamedTarget<Id extends ActionId> = {
  [K in Id]: ActionTable[K] extends { target: "library" | "settings" } ? K : never
}[Id]
// アノテーションが対象のアクション（Id の中の）
type AnnotationTarget<Id extends ActionId> = {
  [K in Id]: ActionTable[K] extends { target: "annotations" } ? K : never
}[Id]
// スクリーンから呼ぶコマンドが名乗る、行うアクション 1 つとその引数（アノテーションが対象のアクションは、行うレコードかブックのアノテーション on も）
type PerformedWith<Id extends ActionId = ActionId> =
  | {
      [K in NamedTarget<Id>]: { action: K; args: ArgsOf<K> }
    }[NamedTarget<Id>]
  | {
      [K in AnnotationTarget<Id>]: { action: K; args: ArgsOf<K>; on: RecordOn | BookOn }
    }[AnnotationTarget<Id>]
// performsWith の、引数がまだ分からないときの答え
export const UNKNOWN_PERFORMED = "unknown"

export type CommandDef<A = undefined, Tt extends string = MessageKey> = StageCommandDef<A, Tt> | ScreenCommandDef<A, Tt>

// 入れてほしいメニュー: メニューは引数を取らないコマンドだけ、右クリックのメニューは受け取る物（右クリックされた物）を引数に取れるものだけ
// anchorMenu に置けるのは、引数を取らないものと、押した物のアンカーの id（文字列）を引数に取れるもの。leadMenu と pickerMenu に置けるのは、引数を取らないもの
export interface CommandPlace<A> {
  menus?: [A] extends [undefined] ? readonly MenuId[] : never
  leadMenu?: [A] extends [undefined] ? boolean : never
  pickerMenu?: [A] extends [undefined] ? boolean : never
  anchorMenu?: [A] extends [undefined] ? boolean : string extends A ? boolean : never
  contextMenus?: readonly {
    [M in ContextMenuId]: [A] extends [undefined] ? M : ContextMenuTable[M] extends A ? M : never
  }[ContextMenuId][]
}

// 行うアクション P に、対象が T のものがあるか。表に無いアクション（W003）は数えない
type Performs<P extends readonly ActionId[] | undefined, T extends string> = true extends {
  [I in keyof P]: [P[I]] extends [never]
    ? false
    : P[I] extends ActionId
      ? ActionTable[P[I]] extends { target: T }
        ? true
        : false
      : false
}[number & keyof P]
  ? true
  : false

// 行うアクション P にブックかページが対象のものがあれば、許可スコープを必ず書く（defineCommand の型が求める）。
// ページが対象のものがあれば、"book"（ページもアイテムも変えない）は書けない（どのページかを言わないので）
type CommandScopeRequired<P extends readonly ActionId[] | undefined, A = unknown> =
  Performs<P, "page"> extends true
    ? { permissionScope: Exclude<CommandScope<A>, "book"> }
    : Performs<P, "book"> extends true
      ? { permissionScope: CommandScope<A> }
      : { permissionScope?: CommandScope<A> }

// スクリーンから呼ぶコマンドが行えるアクションの並び: ブック・ページ・アノテーションが対象のものは書けない（defineScreenCommand の型が求める）
export type ScreenPerforms<P extends readonly ActionId[] | undefined> = {
  readonly [I in keyof P]: P[I] extends ActionId
    ? ActionTable[P[I]] extends { target: "book" | "page" | "annotations" }
      ? never
      : P[I]
    : P[I]
}

// スクリーンから呼ぶコマンドの performsWith が名乗れるのは、performs に書いたアクションのうち、書庫か利用者の設定が対象のものと、アノテーションが対象のもの（レコードを添えて）だけ
// （defineScreenCommand と、defineCommand の onScreen の型が求める。defineScreenCommand の performs には、アノテーションが対象のものは書けない）
export type ScreenPerformsWith<P extends readonly ActionId[] | undefined, A> = {
  performsWith?(
    ctx: ScreenCommandContext,
    args: A,
  ): readonly PerformedWith<P extends readonly ActionId[] ? P[number] : never>[] | typeof UNKNOWN_PERFORMED
}

// run の 3 つ目の引数の型から A を決め、id は書いた文字のまま残す（引数が無ければ A は undefined）。
// 型は書いた順に決まるので、run は when より前に書く（後ろに書くと、引数のあるコマンドが型の誤りになる）。
// 2 つ目の引数 onScreen は、スクリーンで呼ばれたときの定義（定義の onScreen に入れて返す。渡せば返す型が onScreen を持つので、スクリーンから呼ぶコマンドの範囲のキーにも置ける。
// performsWith が名乗れるのは、performs に書いたアクションだけ）。引数の数で呼び方を分ける（Parameters で読むのは onScreen の無い方なので後に書く）
export function defineCommand<
  const Id extends string,
  A = undefined,
  const P extends readonly ActionId[] | undefined = undefined,
>(
  def: StageCommandInput<Id, A, P>,
  onScreen: OnScreenInput<A, P>,
): StageCommandDef<A> & { id: Id; onScreen: OnScreen<A> }
export function defineCommand<
  const Id extends string,
  A = undefined,
  const P extends readonly ActionId[] | undefined = undefined,
>(def: StageCommandInput<Id, A, P>): StageCommandDef<A> & { id: Id; onScreen?: undefined }
export function defineCommand(def: object, onScreen?: object): object {
  return onScreen === undefined ? def : { ...def, onScreen }
}

// defineCommand に書く定義（Tt は題の型）
export type StageCommandInput<
  Id extends string,
  A,
  P extends readonly ActionId[] | undefined,
  Tt extends string = MessageKey,
> = Omit<StageCommandDef<A, Tt>, "permissionScope" | "onScreen"> & {
  id: Id
  performs?: P
  place?: CommandPlace<NoInfer<A>>
} & CommandScopeRequired<P, A>

// defineCommand に書く、スクリーンで呼ばれたときの定義
export type OnScreenInput<A, P extends readonly ActionId[] | undefined> = Omit<OnScreen<NoInfer<A>>, "performsWith"> &
  ScreenPerformsWith<P, NoInfer<A>>

// スクリーンから呼ぶコマンドを書く（from は付けて返す）。行えるのは、ブック・ページ・アノテーションが対象でないアクションだけ（許可スコープは書かない）
export function defineScreenCommand<
  const Id extends string,
  A = undefined,
  const P extends readonly ActionId[] | undefined = undefined,
>(
  def: Omit<ScreenCommandDef<A>, "permissionScope" | "from" | "performs" | "performsWith"> & {
    id: Id
    performs?: P & ScreenPerforms<P>
    place?: CommandPlace<NoInfer<A>>
  } & ScreenPerformsWith<P, A>,
): ScreenCommandDef<A> & { id: Id } {
  // performsWith が名乗るのは performs の中の物なので、どのアクションでもよい形に広げてよい（P のままでは、型が P を決めずに比べられない）
  return { ...def, from: "screen" } as ScreenCommandDef<A> & { id: Id }
}

// コマンドが受け取った文脈 ctx が、ビジターの窓の物か（store がコマンドに渡した文脈の参加者で見る。テストが組んだ文脈など、参加者を持たない文脈はビジターでない）
export const inVisitorWindow = (ctx: ScreenCommandContext): boolean => {
  const defs = givenContextDefs.get(ctx)
  return defs !== undefined && isVisitor(defs.actor)
}
