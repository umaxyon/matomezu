// インスタンスのコマンドを引き、呼ばれた場所の様子からコマンドを出すか・押せるかを決める操作

import { type Actor, isVisitor } from "../../core/actor"
import { lineupWithoutHiddenOf } from "../../core/book"
import type { CommandId, CommandTable } from "../../core/catalog"
import { clipVersionsOf, windowClipOf } from "../../core/clipboard"
import type { CoreCatalog } from "../../core/core-catalog"
import type { NO_CONTROL_CENTER } from "../../core/def/action"
import type { Where } from "../../core/def/permission-scope"
import { stateRead } from "../../core/def/plugin-state"
import { NO_NAME, namingOf, titleOf } from "../../core/entry-titles"
import { fail } from "../../core/errors"
import { pageIn } from "../../core/folders"
import { outsideBinderIn } from "../../core/folders-tree"
import { libraryWithoutHiddenOf } from "../../core/hidden-library"
import { LIBRARY_HISTORY, NO_HISTORY } from "../../core/history"
import { actionQuery, type Inspected, inspect, openedQuery, withoutPermissions } from "../../core/inspect"
import { openablePage, openablePageMeta } from "../../core/library"
import { splitId } from "../../core/names"
import { openedAnswer } from "../../core/perform-permit"
import { permittedIn } from "../../core/perform-world"
import { readerOf, SOURCE, sourceOf, type WithSource } from "../../core/record-source"
import { editedPageId, openedBook, openedEntry, shownPageId, stageBlocks } from "../../core/stage"
import { NO_TOOL, NO_TOOL_SET, screenActionsUsable } from "../../core/tools"
import {
  currentScreen,
  currentStageOf,
  type OpenedScreen,
  screenOfStage,
  stageIn,
  stageListOf,
  type WindowState,
  workspaceOf,
} from "../../core/window"
import { stageView } from "../../core/workspace"
import { NO_DIALOG } from "../dialogs"
import { type PickerButtonShown, pickerOpenable } from "../picker"
import type { Assembled } from "../plugin"
import { ownedPluginState, placeOf, pluginValueOf } from "../plugin-state"
import type { MatomezuState } from "../state"
import { plainToolsAt, toolAt, toolSetAt, toolUsableAt } from "../tools-at"
import { booksWithoutHiddenOf } from "../without-hidden"
import { worldOf } from "../world"
import {
  askedIn,
  type CalledScreen,
  type CommandContext,
  type CommandDef,
  calledScreenIdOf,
  commandScopeOf,
  givenContextDefs,
  givenEnabled,
  NO_BOOK,
  NO_OUTSIDE_BINDER,
  NO_PAGE,
  type OpenScreen,
  PICKER_OPEN,
  type ScreenCommandContext,
  type ScreenCommandDef,
  type ScreenFrame,
  type StageCommandDef,
  UNKNOWN_PERFORMED,
  withCatalogHidden,
  withPickerOpenable,
  withScreenFrame,
  withUnreadableItems,
  withWorkspace,
} from "./def"

export type { CommandId } from "../../core/catalog"

type ArgOf<Id extends CommandId> = CommandTable[Id] extends CommandDef<infer A> ? A : never
// コマンドを呼ぶときに渡す引数の並び（引数の無いコマンドには何も渡さない）
export type CommandArgs<Id extends CommandId> = [ArgOf<Id>] extends [undefined] ? [] : [ArgOf<Id>]

// インスタンスのコマンド。知らない id なら error（型に書き足したのに、そのプラグインをインスタンスに渡していないとき）
export function commandDef(defs: Defs, id: string): CommandDef<never> {
  return defs.catalog.store.commands.get(id) ?? fail("E107", { id })
}

// コマンドを持つプラグイン（id の頭。台帳アセンブルが、どのコマンドの id にも頭があると確かめている）
export const commandOwner = (command: string): string => splitId(command).owner ?? fail("E107", { id: command })

// 窓 win のスクリーンを、コマンドの文脈が持つ形にした物
const calledScreen = (s: OpenedScreen): CalledScreen => ({
  def: s.def,
  props: s.props,
  stages: s.stages !== undefined,
})
const openScreenOf = (s: OpenedScreen): OpenScreen => ({
  id: s.id,
  ...calledScreen(s),
  stageList: stageListOf(s),
  currentStage: currentStageOf(s),
})

// 窓 win の開いているスクリーン（カレントにした順。最後がカレントスクリーン）を、コマンドの文脈の screensOf の形で
const openScreensOf = (win: WindowState): readonly OpenScreen[] =>
  win.order.flatMap(id => win.screens.filter(s => s.id === id).map(openScreenOf))

const NO_SUBJECTS: readonly string[] = []
const NONE: readonly never[] = []

// ステージから呼ぶコマンド def の、スクリーンで呼ばれたときの定義（onScreen）を、スクリーンから呼ぶコマンドの定義の形にした物（定義ごとに 1 つ）
const screenSides = new WeakMap<StageCommandDef<never>, ScreenCommandDef<never>>()
function screenSideOf(def: StageCommandDef<never>): ScreenCommandDef<never> | undefined {
  const side = def.onScreen
  if (!side) return undefined
  let made = screenSides.get(def)
  if (!made) {
    const { onScreen: _, permissionScope: __, denied: ___, clipboard: ____, when: _____, ...common } = def
    made = { ...common, ...side, from: "screen" }
    screenSides.set(def, made)
  }
  return made
}

// コマンドを問う相手: 台帳アセンブルしたものと、この窓のアクター（インスタンス）
export type Defs = Assembled & { readonly actor: Actor }

// コマンド command を at（ステージの id か、開いているスクリーンの id。どちらでもなければ、スクリーンの外から呼んだ物としてカレントスクリーン）から
// 呼んだときの、スクリーンから呼ぶコマンドの文脈。reads は、コマンドの定義が readsSubjects に書いた、読むレコードの種類。プラグイン状態は、コマンドを持つプラグインの宣言だけを読める
export function screenCommandContext(
  catalog: CoreCatalog,
  controlCenter: string | typeof NO_CONTROL_CENTER,
  actor: Actor,
  state: MatomezuState,
  at: string,
  command: string,
  reads: readonly string[] = NO_SUBJECTS,
): ScreenCommandContext {
  const win = state.window
  const screen = screenOfStage(win, at) ?? win.screens.find(s => s.id === at) ?? currentScreen(win)
  const { settings, dialog, contextMenu } = state
  let tool: ScreenCommandContext["tool"] | undefined
  const ctx: ScreenCommandContext = {
    catalog,
    controlCenter,
    screen: calledScreen(screen),
    arrangement: { id: win.arrangement },
    settings,
    dialog: dialog ?? NO_DIALOG,
    contextMenuOpen: contextMenu !== null,
    [PICKER_OPEN]: state.picker !== null,
    toolSet: toolSetAt(catalog, state, at) ?? NO_TOOL_SET,
    // 今の道具は、読まれたときに 1 度だけ求める（使えるかを問うので、道具を読まないコマンドでは求めない）
    get tool() {
      tool ??= toolAt(catalog, controlCenter, state, at, actor) ?? NO_TOOL
      return tool
    },
    toolUsable: toolUsableAt(catalog, controlCenter, state, at, actor),
    libraryHistory: state.history[LIBRARY_HISTORY] ?? NO_HISTORY,
    // プラグインに渡す並びは、隠しページを除いた物（store/without-hidden.ts）
    folders: libraryWithoutHiddenOf(state).folders,
    pageTitle: page => titleOf(state, "page", page, namingOf(catalog, settings)) ?? NO_NAME,
    pageOf: page => openablePage(state, page)?.page ?? NO_PAGE,
    pageMeta: page => openablePageMeta(state, page)?.page ?? NO_PAGE,
    // スクリーンごとの宣言は呼ばれた場所のスクリーンの値、ステージごとの宣言は呼ばれた場所のステージの値
    pluginState: def =>
      stateRead(
        def,
        pluginValueOf(
          state.pluginValues,
          placeOf(def.scope, { stage: at, screen: screen.id }),
          ownedPluginState(commandOwner(command), def),
        ),
      ),
    read: readerOf(catalog, sourceOf(state.records), reads),
    recordAnnotations: (subject, id) =>
      reads.includes(subject) ? (state.recordAnnotations[subject]?.[id] ?? NONE) : NONE,
    bookAnnotations: id => state.bookAnnotations[id] ?? NONE,
    windowClip: kind => windowClipOf(state.windowClip, commandOwner(command), kind, clipVersionsOf(catalog)),
  }
  return withCatalogHidden(
    withUnreadableItems(withScreenFrame(ctx, frameOf(win, screen.id)), state.unreadableFolder),
    state.catalogHidden,
  )
}

// 窓 win の、コマンドの文脈に結ぶほかのスクリーンを名指す物（here は呼ばれた場所のスクリーンの id）
const frameOf = (win: WindowState, here: string): ScreenFrame => ({
  here,
  screens: openScreensOf(win),
  arrangementValue: win.arrangementValue,
})

const NO_ANNOTATIONS: readonly never[] = []

// コマンド command をステージ stageId から呼んだときの、ステージから呼ぶコマンドの文脈。ステージが無ければ null
export function commandContext(
  catalog: CoreCatalog,
  controlCenter: string | typeof NO_CONTROL_CENTER,
  actor: Actor,
  state: MatomezuState,
  stageId: string,
  command: string,
  reads?: readonly string[],
): CommandContext | null {
  const stage = stageIn(state.window, stageId)
  if (!stage) return null
  // プラグインに渡す並びは、隠しページを除いた物（store/without-hidden.ts）
  const book = openedBook(booksWithoutHiddenOf(state.books), stage.opened) ?? NO_BOOK
  const page = shownPageId(stage.opened)
  const entry = openedEntry(stage.opened)
  const workspace = workspaceOf(state.window, stageId)
  const screen = screenOfStage(state.window, stageId) ?? currentScreen(state.window)
  const called = screenCommandContext(catalog, controlCenter, actor, state, stageId, command, reads)
  const edited = editedPageId(stage, called.folders)
  return withCatalogHidden(
    withUnreadableItems(
      withScreenFrame(
        withWorkspace(
          {
            ...called,
            stage: stageView(catalog, stage, called.tool === NO_TOOL ? null : called.tool),
            book,
            outsideBinder: (entry?.kind === "binder" && shownOutsideBinder(state, entry.id)) || NO_OUTSIDE_BINDER,
            page: (page !== NO_PAGE && pageIn(state.pages, page)) || NO_PAGE,
            editedPage: (edited !== NO_PAGE && pageIn(state.pages, edited)) || NO_PAGE,
            history: (entry && state.history[entry.id]) || NO_HISTORY,
            annotations: (page !== NO_PAGE && state.annotations[page]) || NO_ANNOTATIONS,
          },
          workspace,
          stageId,
          booksWithoutHiddenOf(state.books),
          state.narrowForStages,
        ),
        frameOf(state.window, screen.id),
      ),
      state.unreadableFolder,
    ),
    state.catalogHidden,
  )
}

// 状態 state の、ブックの外のバインダ id の、見せる並び（隠しページを除く）の形（無ければ undefined）
function shownOutsideBinder(state: MatomezuState, id: string) {
  const binder = outsideBinderIn(state, id)
  return binder && lineupWithoutHiddenOf(binder)
}

// コマンド id を at から呼ぶときの、定義と文脈の組（ステージから呼ぶコマンドは、at がステージでなければ null）
type Called = (
  | { def: StageCommandDef<never>; ctx: CommandContext }
  | { def: ScreenCommandDef<never>; ctx: ScreenCommandContext }
) & { asked: Asked }
// 同じインスタンス・同じ状態で、同じ場所から同じコマンドを呼ぶときは、作った組を使い回す（状態は書き換えないので、状態が同じなら文脈も同じ。
// 出ているボタンごとに、出すか・押せるか・押されているかを問うたびに、文脈を一から作り直さないため）
const calledMade = new WeakMap<Defs, WeakMap<MatomezuState, Map<string, Called | null>>>()
export function called(defs: Defs, state: MatomezuState, at: string, id: CommandId | string): Called | null {
  let byState = calledMade.get(defs)
  if (!byState) {
    byState = new WeakMap()
    calledMade.set(defs, byState)
  }
  let made = byState.get(state)
  if (!made) {
    made = new Map()
    byState.set(state, made)
  }
  const key = `${at}\n${id}`
  const found = made.get(key)
  if (found !== undefined) return found
  const c = makeCalled(defs, state, at, id)
  made.set(key, c)
  return c
}

// この窓がコマンド id を呼べるか（ビジターの窓は、定義に shownToVisitors を書いたコマンドだけ）
export function callableHere(defs: Defs, id: CommandId | string): boolean {
  return !isVisitor(defs.actor) || commandDef(defs, id).shownToVisitors === true
}

// 呼ぶコマンドと文脈。文脈には、窓の機能台帳（givenContextDefs）と、同じ場所でほかのコマンドを今押せるかを問う口（givenEnabled）と、右プレスメニューを開けるかを求める物（withPickerOpenable）を添える
function makeCalled(defs: Defs, state: MatomezuState, at: string, id: CommandId | string): Called | null {
  const c = calledWithoutAsk(defs, state, at, id)
  if (!c) return c
  givenEnabled.set(c.ctx, (other, arg) => isEnabled(defs, state, at, other as CommandId, arg))
  givenContextDefs.set(c.ctx, defs)
  withPickerOpenable(c.ctx, pickerOpenableAsked(defs, state, at))
  return c
}

// 呼ばれた所 at で右プレスメニューを開けるかを、読まれたときに 1 度だけ求める物。右プレスボタンの when を問う途中で、同じ物をまた読んだら（右プレスボタンに
// 開くコマンド自身を並べたときなど）、開けないと答える
function pickerOpenableAsked(defs: Defs, state: MatomezuState, at: string): () => boolean {
  let answer: "asking" | boolean | null = null
  return () => {
    if (answer === "asking") return false
    if (answer === null) {
      answer = "asking"
      answer = pickerOpenableAt(defs, state, at)
    }
    return answer
  }
}

// 状態 state で、右プレスボタンのコマンドが開いた所で出ているか（コマンドの when）
export const pickerButtonShown =
  (defs: Defs, state: MatomezuState): PickerButtonShown =>
  (at, command) =>
    isShown(defs, state, at, command)

// 開いた所 at で出ている右プレスボタン（UI マッピングの pickerMenu の並びのうち、今出すコマンド）
export function pickerButtonsAt(defs: Defs, state: MatomezuState, at: string): CommandId[] {
  return state.pickerMenu.filter(command => isShown(defs, state, at, command))
}

// 開いた所 at で、右プレスメニューを開けるか（store/picker.ts）
export function pickerOpenableAt(defs: Defs, state: MatomezuState, at: string): boolean {
  return pickerOpenable(defs.catalog.core, state, at, pickerButtonShown(defs, state))
}

function calledWithoutAsk(defs: Defs, state: MatomezuState, at: string, id: CommandId | string): Called | null {
  if (!callableHere(defs, id)) return null
  const def = commandDef(defs, id)
  if (def.from === "screen")
    return {
      def,
      ctx: screenCommandContext(
        defs.catalog.core,
        defs.controlCenter,
        defs.actor,
        state,
        at,
        id,
        def.readsSubjects?.(defs.catalog.core),
      ),
      asked: askedOf(defs, state),
    }
  const ctx = commandContext(
    defs.catalog.core,
    defs.controlCenter,
    defs.actor,
    state,
    at,
    id,
    def.readsSubjects?.(defs.catalog.core),
  )
  if (ctx) return { def, ctx, asked: askedOf(defs, state) }
  // ステージでない所から呼ばれたら、スクリーンで呼ばれたときの定義で（無ければ呼べない）
  const side = screenSideOf(def)
  if (!side) return null
  return {
    def: side,
    ctx: screenCommandContext(
      defs.catalog.core,
      defs.controlCenter,
      defs.actor,
      state,
      at,
      id,
      def.readsSubjects?.(defs.catalog.core),
    ),
    asked: askedOf(defs, state),
  }
}

// 使えるかを問うときに渡す文脈: 機能台帳・コントロールセンター・この窓のアクターと、認可ステップが readsSubjects で読むレコードの読み口（行うときと同じ、今のレコード）
type Asked = { catalog: CoreCatalog; controlCenter: CommandContext["controlCenter"]; actor: Actor } & WithSource
const askedOf = (defs: Defs, state: MatomezuState): Asked => ({
  catalog: defs.catalog.core,
  controlCenter: defs.controlCenter,
  actor: defs.actor,
  [SOURCE]: sourceOf(state.records),
})

// 定義 def のメソッド（when・enabled・active）を、その文脈で呼ぶ（定義と文脈の組は called が作るので、種類は合っている）
const ask = (c: Called, method: "when" | "enabled" | "active"): boolean | undefined =>
  (c.def[method] as ((ctx: ScreenCommandContext) => boolean) | undefined)?.(c.ctx)

// コマンドが行うアクション（performs）を、どれも許可スコープの所（ブック・ページ・アノテーションが対象でなければコントロールセンター）で使えるか（認可ステップは見ない）
// answers は、同じ組・同じ引数で解いた答えを、出すかと押せるかで使い回す覚え（アクション → 答え）
// （スクリーンで呼ばれたときのアノテーションが対象のアクションは、行うレコードで問うので、ここでは問わない: permitted）
function performable(c: Called, arg?: unknown, answers?: Answers): boolean {
  const onStage = "stage" in c.ctx
  const on = onStage ? askedIn(c.ctx as CommandContext) : undefined
  const where = whereOf(c, arg)
  return (c.def.performs ?? []).every(
    action =>
      (!onStage && c.ctx.catalog.actions.get(action)?.target === "annotations") ||
      withoutPermissions(answerOf(c.asked, action, on, where, answers)).value === true,
  )
}

// 1 つのボタンを 1 つの状態で問う間の、アクションごとの openedAnswer の答え
type Answers = Map<string, Inspected<boolean>>

// アクション action の openedAnswer（answers があれば、解いた物を覚えて使い回す）
function answerOf(
  asked: Asked,
  action: string,
  on: ReturnType<typeof askedIn> | undefined,
  where: Where | undefined,
  answers?: Answers,
): Inspected<boolean> {
  const was = answers?.get(action)
  if (was) return was
  const made = openedAnswer(asked.catalog, action, on, where, asked)
  answers?.set(action, made)
  return made
}

// 使えるかを問う所: コマンドの許可スコープの所。書いていない・引数がまだ無くて分からないなら、開いているページ（ページのタイプで決まるアクションを、ブック全体として問わないように）
function whereOf(c: Called, arg?: unknown): Where | undefined {
  if (!("stage" in c.ctx)) return undefined
  const page = shownPageId(c.ctx.stage.opened)
  return commandScopeOf(c.def.permissionScope, c.ctx, arg) ?? (page === NO_PAGE ? undefined : { page })
}

// 呼ぶ引数: 押す前から分かっていれば、その 1 つ（undefined も分かっている値）。分からなければ空
type Given = readonly [] | readonly [arg: unknown]

// 定義 def の accepts を、分かっている引数で呼ぶ（引数が分からないか、accepts が無ければ、受け付ける）
const accepted = (c: Called, given: Given): boolean =>
  given.length === 0 ||
  ((c.def.accepts as ((ctx: ScreenCommandContext, args: unknown) => boolean) | undefined)?.(c.ctx, given[0]) ?? true)

// 出すか: 行うアクションが使え、when が出すとし、分かっている引数を accepts が受け付けるとき（given は、押す前から分かっている引数）
export function isShown(defs: Defs, state: MatomezuState, at: string, id: CommandId, ...given: Given): boolean {
  const c = called(defs, state, at, id)
  return c !== null && performable(c, given[0]) && ask(c, "when") === true && accepted(c, given)
}

// 行うアクションのどれかを、認可ステップと印刷プレビューの間のステージ（stageBlocks）が止めないか（行うアクションが無ければ止められない。denied: "runs" のコマンドは認可ステップを見ない）。
// ブック・ページ・アノテーションが対象のアクションは、今のブックの許可スコープの所で問う。
// 許可スコープを書いたコマンドが行う、一覧が対象のアクション（戻す・やり直すの置き直しなど）は、開いているブック（ブックの外のページを開いていれば、そのページ）のその所を変える物として扱う
// スクリーンから呼ぶコマンドが行うアクションと引数を名乗れば（performsWith）、その引数で行うときと同じに問い、名乗ったどれかが止められれば押せない
function permitted(c: Called, state: MatomezuState, given: Given, answers?: Answers): boolean {
  const arg = given[0]
  const actions = c.def.performs ?? []
  if (actions.length === 0) return true
  const asked = c.asked
  if (!("stage" in c.ctx)) {
    const ctx = c.ctx
    const named =
      (given.length === 1 && c.def.from === "screen" && c.def.performsWith?.(ctx, arg as never)) || UNKNOWN_PERFORMED
    if (named !== UNKNOWN_PERFORMED) {
      const world = worldOf(state)
      const as = { catalog: ctx.catalog, controlCenter: ctx.controlCenter, actor: asked.actor }
      return named.every(n => permittedIn(world, n.action, n.args, "on" in n ? n.on : undefined, as).ok)
    }
    // 引数が分からなければ、アノテーションが対象のアクションは、呼ばれたスクリーンが道具を使えるかを問うのと同じ所（定義の toolsOn の答え）で、
    // ほかはコントロールセンターで問う。道具を使わないスクリーンでは、アノテーションが対象のアクションは行えない
    const tools = plainToolsAt(ctx.catalog, state, calledScreenIdOf(ctx))
    return actions.some(action =>
      ctx.catalog.actions.get(action)?.target === "annotations"
        ? tools !== null &&
          screenActionsUsable(ctx.catalog, [action], tools.on, ctx.controlCenter, sourceOf(state.records), asked.actor)
        : inspect(ctx.catalog, actionQuery(ctx.catalog, action, undefined, asked.actor), asked).value === true,
    )
  }
  const ctx = c.ctx
  const where = whereOf(c, arg)
  const on = askedIn(ctx)
  const onOpened = (action: string): boolean =>
    c.def.permissionScope !== undefined && on !== undefined && ctx.catalog.actions.get(action)?.target === "library"
  const answer = (action: string): Inspected<boolean> =>
    on && onOpened(action)
      ? inspect(ctx.catalog, openedQuery(action, on, asked.actor, where), asked)
      : answerOf(asked, action, on, where, answers)
  const runs = c.def.from !== "screen" && c.def.denied === "runs" // 認可ステップに止められても押せる
  return actions.some(
    action =>
      !stageBlocks(ctx.catalog, ctx.stage.mode, action, onOpened(action) ? "opened-entry" : "target") &&
      (runs || answer(action).value === true),
  )
}

// 行うアクションが使え、そのどれかを認可ステップが止めないか（押せるかのうち、アクションの所だけ）
const allowed = (c: Called, state: MatomezuState, given: Given): boolean =>
  performable(c, given[0]) && permitted(c, state, given)

// 押せるか: 出していて、行うアクションのどれかを認可ステップが止めず、enabled が押せるとするとき
export function isEnabled(defs: Defs, state: MatomezuState, at: string, id: CommandId, ...given: Given): boolean {
  const c = called(defs, state, at, id)
  return (
    c !== null &&
    ask(c, "when") === true &&
    accepted(c, given) &&
    allowed(c, state, given) &&
    (ask(c, "enabled") ?? true)
  )
}

// 行うアクションを、開いているページのタイプなどの許可スコープの所で使えるか（認可ステップは見ない）
export function isPerformable(defs: Defs, state: MatomezuState, at: string, id: CommandId): boolean {
  const c = called(defs, state, at, id)
  return c !== null && performable(c)
}

// 行うアクションの所では押せるか（when・accepts・enabled は見ない）。押す前の状態を作るボタン（置こうとするボタンなど）が、その先のコマンドを押せる所かを問う
export function isPermitted(defs: Defs, state: MatomezuState, at: string, id: CommandId): boolean {
  const c = called(defs, state, at, id)
  return c !== null && allowed(c, state, [])
}

export function isActive(defs: Defs, state: MatomezuState, at: string, id: CommandId): boolean {
  const c = called(defs, state, at, id)
  return c !== null && (ask(c, "active") ?? false)
}

// 出すか・押せるか・押されているかを 1 度に問った答えの印（isShown・isEnabled・isActive と同じ答え。ボタンが 1 つの値で受け、変わったときだけ描き直す）
export const LOOK_SHOWN = 1
export const LOOK_ENABLED = 2
export const LOOK_ACTIVE = 4

// isShown・isEnabled・isActive を 1 度に問う（when・accepts・アクションの答えを 1 回ずつだけ解く）。答えは LOOK_* の和
export function commandLook(defs: Defs, state: MatomezuState, at: string, id: CommandId, ...given: Given): number {
  const c = called(defs, state, at, id)
  if (c === null) return 0
  const active = (ask(c, "active") ?? false) ? LOOK_ACTIVE : 0
  if (ask(c, "when") !== true || !accepted(c, given)) return active
  const answers: Answers = new Map()
  if (!performable(c, given[0], answers)) return active
  const enabled = permitted(c, state, given, answers) && (ask(c, "enabled") ?? true)
  return LOOK_SHOWN | (enabled ? LOOK_ENABLED : 0) | active
}
