// 書庫のスクリーン（書庫の画面だけを見せる、ステージを並べないスクリーン）と、それを窓いっぱいに出すコマンド「書庫を開く」と、書庫のスクリーンを閉じる・広げる操作。
// 開く先は、置かれた所で決める（渡す値は無い）: ブックスクリーンと上下に並んでいれば、そのブックスクリーンの空のステージ（vacantStageBeside）、並んでいなければ新しいブックスクリーン。
// 書庫のスクリーンを閉じる・広げる道（帯のボタン・書庫のスクリーンの外の操作・「書庫を開く」・選んで開いたあと）は、どれもここの関数を通り、ステージを分けて足した空のステージを閉じる

import { z } from "zod"
import type { CommandId } from "../../../core/catalog"
import { NO_STATE } from "../../../core/def/plugin-state"
import { UNREADABLE_ID } from "../../../core/folders"
import { holdsNewReference } from "../../../core/references"
import { shownPageId } from "../../../core/stage"
import { type Actions, SCREEN_REFUSED } from "../../../store/actions"
import {
  arrangementValueIn,
  type CommandActions,
  type CommandContext,
  calledScreenIdOf,
  calledStageOf,
  catalogHiddenIn,
  contextDefsOf,
  inVisitorWindow,
  NO_BOOK,
  type OpenScreen,
  resetPluginStateAtOf,
  type ScreenCommandContext,
  screensOf,
  storeActionsOf,
  updatePluginStateAtOf,
} from "../../../store/commands/def"
import { NO_STAGE } from "../../../store/dialogs"
import { kit } from "../kit"
import { workdesksOf } from "../participant/workdesks"
import {
  BELOW_CALLER,
  closeInLowerRow,
  expandLowerRow,
  openBelowCaller,
  openInLowerRow,
  stageAboveLower,
} from "../window/lower-row"
import { splitOf } from "../window/split"
import { type Choosing, type ChoosingAttached, type ChoosingPage, choosingNow, stagesIn } from "./choosing"
import { entryPlaceOf, type LibraryPlace, NO_LIBRARY_PLACE } from "./open-target"
import { shownRowsOf } from "./shown-row-defs"
import { libraryShownFrom, libraryShownReadsOf } from "./shown-rows"
import {
  LIBRARY_APPEARANCE,
  LIBRARY_CHOOSING,
  LIBRARY_FOLDER,
  LIBRARY_LIST_KEPT,
  LIBRARY_PICKED,
  LIBRARY_QUERY,
} from "./state"
import { systemFolderIdOf } from "./system-folders"

export const LIBRARY_SCREEN = kit.defineScreen({
  shownToVisitors: true,
  id: "library-screen",
  title: "Library",
  props: z.strictObject({}),
  libraryAppearances: [LIBRARY_APPEARANCE.id],
  maxOpen: 1,
  splitRow: BELOW_CALLER, // 開くと、呼んだスクリーンの下の行に出す
  // 選ぶ道具と鳥ツール（道具の切り替えは置かない。鳥ツールは右プレスメニューから選ぶ）
  tools: kit.name("select-bird"),
})

// 書庫を開く: ブックスクリーンから呼べば、その下半分に書庫のスクリーンを出す（選ぶと、そのブックスクリーンのカレントのステージのブックを替える。
// 窓が低ければ、分けて並べる窓の決まりが書庫のスクリーンだけを窓いっぱいに見せる）。ほか（コントロールセンターなど）から呼べば、窓いっぱいに出す。開いていれば、新しく開かずにそれを使う
export const LIBRARY_OPEN = kit.defineScreenCommand({
  id: "library-open",
  shownToVisitors: true,
  title: "Open library",
  run: (ctx, a) => {
    openLibrary(ctx, a)
  },
  when: () => true,
})

// 書庫を開き、中身の一覧にフォルダ folder を出す（検索していればやめ、選んでいる行は外す）。開いた書庫のスクリーンの id を返す（出せなければ SCREEN_REFUSED）
function openLibraryAt(ctx: ScreenCommandContext, a: CommandActions, folder: string): string | typeof SCREEN_REFUSED {
  const library = openLibrary(ctx, a)
  if (library === SCREEN_REFUSED) return library
  updatePluginStateAtOf(a)(library, LIBRARY_FOLDER, () => folder)
  const reset = resetPluginStateAtOf(a)
  reset(library, LIBRARY_PICKED)
  reset(library, LIBRARY_QUERY)
  reset(library, LIBRARY_LIST_KEPT)
  return library
}

// 読めない物のフォルダを開く: 書庫を開き（書庫を開くと同じ所に出す）、中身の一覧に読めない物のフォルダを出す（ツリーに出す設定がオフでも開く。検索していればやめ、選んでいる行は外す）。
// 読めない物が移ったときの知らせのダイアログの［見る］が呼ぶ
export const LIBRARY_UNREADABLE_OPEN = kit.defineScreenCommand({
  id: "library-unreadable-open",
  title: "Open the unreadable folder",
  run: (ctx, a) => openLibraryAt(ctx, a, UNREADABLE_ID),
  when: () => true,
})

// 開いている物の置き場所を、書庫で開く: 書庫を開き（書庫を開くと同じ所に出す。ステージは開いたまま）、中身の一覧にその物の入っているフォルダ（ワーカーブックなら、
// それを映している作業机）を出して、その物の行を選ぶ（検索していればやめる）。引数 entry は開いている物（ブック・ブックの外のバインダ・ブックの外のページ）の id。
// ステージの下の行の、置き場所の表示が呼ぶ。書庫の上に置き場所の無い物（entryPlaceOf）には出さない
const placeArgs = z.strictObject({ entry: z.string().min(1) })
const placeOf = (ctx: ScreenCommandContext, args: unknown): LibraryPlace | typeof NO_LIBRARY_PLACE => {
  const parsed = placeArgs.safeParse(args)
  return parsed.success
    ? entryPlaceOf(ctx.folders, parsed.data.entry, () =>
        libraryShownFrom(
          ctx.catalog,
          workdesksOf(ctx.catalog, ctx.read, ctx.folders),
          shownRowsOf(ctx.catalog, ctx.read, catalogHiddenIn(ctx)),
          inVisitorWindow(ctx),
        ),
      )
    : NO_LIBRARY_PLACE
}

export const LIBRARY_PLACE_OPEN = kit.defineScreenCommand({
  id: "library-place-open",
  shownToVisitors: true,
  readsSubjects: libraryShownReadsOf,
  title: "Open the folder in the library",
  run: (ctx, a, args: z.infer<typeof placeArgs>) => {
    const place = placeOf(ctx, args)
    if (place === NO_LIBRARY_PLACE) return
    const library = openLibrary(ctx, a)
    if (library === SCREEN_REFUSED) return
    const write = updatePluginStateAtOf(a)
    write(library, LIBRARY_FOLDER, () => place.folder)
    write(library, LIBRARY_PICKED, () => place.picked)
    resetPluginStateAtOf(a)(library, LIBRARY_QUERY)
    resetPluginStateAtOf(a)(library, LIBRARY_LIST_KEPT)
  },
  when: () => true,
  accepts: (ctx, args) => placeOf(ctx, args) !== NO_LIBRARY_PLACE,
})

// システムフォルダを書庫で開く: 書庫を開き（書庫を開くと同じ所に出す）、中身の一覧に印 systemFolder のシステムフォルダを出す（検索していればやめ、選んでいる行は外す）。
// その印のシステムフォルダが書庫に無ければ受けない。フッタのスクラップトレイのボタンと、切り抜いたあとが呼ぶ
const systemFolderArgs = z.strictObject({ systemFolder: z.string().min(1) })
const systemFolderRowOf = (ctx: ScreenCommandContext, args: unknown): string | undefined => {
  const parsed = systemFolderArgs.safeParse(args)
  if (!parsed.success) return undefined
  return systemFolderIdOf(ctx.folders, parsed.data.systemFolder)
}

export const LIBRARY_SYSTEM_FOLDER_OPEN = kit.defineScreenCommand({
  id: "library-system-folder-open",
  title: "Open a system folder in the library",
  run: (ctx, a, args: z.infer<typeof systemFolderArgs>) => {
    const folder = systemFolderRowOf(ctx, args)
    if (folder !== undefined) openLibraryAt(ctx, a, folder)
  },
  when: () => true,
  accepts: (ctx, args) => systemFolderRowOf(ctx, args) !== undefined,
})

// 参照…（ページタブの＋のメニュー）: 書庫を開き（書庫を開くと同じ所に出す）、開いているブックに置く参照エントリの指す先を選び始める（検索していればやめ、選んでいる行は外す）。
// 選んで置くと、書庫のスクリーンを閉じて置いた参照エントリを開く（open-from.ts の placeChosen）
export const LIBRARY_REFERENCE_CHOOSE = kit.defineCommand({
  id: "library-reference-choose",
  title: "Reference…",
  run: (ctx, a) => {
    if (ctx.book === NO_BOOK || !holdsNewReference(ctx.folders, ctx.book.id)) return
    const book = ctx.book.id
    const library = openLibrary(ctx, a)
    if (library === SCREEN_REFUSED) return
    const write = updatePluginStateAtOf(a)
    write(library, LIBRARY_CHOOSING, () => ({ choose: "referred" as const, book }))
    const reset = resetPluginStateAtOf(a)
    reset(library, LIBRARY_PICKED)
    reset(library, LIBRARY_QUERY)
    reset(library, LIBRARY_LIST_KEPT)
  },
  when: ctx => ctx.book !== NO_BOOK && holdsNewReference(ctx.folders, ctx.book.id),
})

// ページを選んでコマンドに渡す（ステージから呼ぶ）: 書庫を開き、コマンド command の定義の choosesPage が名乗ったシステムフォルダを中身の一覧に出して、
// そのページのタイプのページを選び始める（帯と［取消］を出す）。選ぶと、呼んだステージから command を引数 args に chosen（選んだページの id）を足して呼ぶ（runChosen）。
// command が choosesPage を名乗っていない・名乗ったタイプが機能台帳に無い・名乗ったシステムフォルダが書庫に無い・呼ばれた所がステージでないときは受けない
const pageChooseArgs = z.strictObject({ command: z.string().min(1), args: z.record(z.string(), z.unknown()) })

// 引数 given で選び始める物と、中身の一覧に出すフォルダ（受けないなら undefined）
function pageChoosingOf(ctx: CommandContext, given: unknown): { choosing: ChoosingPage; folder: string } | undefined {
  const parsed = pageChooseArgs.safeParse(given)
  if (!parsed.success) return undefined
  const { command, args } = parsed.data
  const chooses = contextDefsOf(ctx).catalog.store.commands.get(command as CommandId)?.choosesPage
  const called = calledStageOf(ctx)
  const stage = called?.id
  if (
    chooses === undefined ||
    called === undefined ||
    stage === undefined ||
    !ctx.catalog.pageTypes.has(chooses.pageType) ||
    !ctx.catalog.systemFolders.has(chooses.systemFolder)
  )
    return undefined
  const folder = systemFolderIdOf(ctx.folders, chooses.systemFolder)
  return folder === undefined
    ? undefined
    : {
        choosing: {
          choose: "page",
          pageType: chooses.pageType,
          stage,
          opened: shownPageId(called.opened),
          command,
          args,
        },
        folder,
      }
}

export const LIBRARY_PAGE_CHOOSE = kit.defineCommand({
  id: "library-page-choose",
  title: "Choose a page",
  run: (ctx, a, args: z.infer<typeof pageChooseArgs>) => {
    const found = pageChoosingOf(ctx, args)
    if (found === undefined) return
    const library = openLibraryAt(ctx, a, found.folder)
    if (library !== SCREEN_REFUSED) updatePluginStateAtOf(a)(library, LIBRARY_CHOOSING, () => found.choosing)
  },
  when: () => true,
  accepts: (ctx, args) => pageChoosingOf(ctx, args) !== undefined,
})

// 添える物を選ぶ: 書庫のスクリーンを下の行に出し（コントロールセンターからでも）、写せるページ・バインダ・ブックを選び始める。
// 選ぶか取消すと、書庫のスクリーンを閉じ、選び始めたスクリーンでスクリーンのコマンド command を呼ぶ（endAttached）
export const LIBRARY_ATTACHED_CHOOSE = kit.defineScreenCommand({
  id: "library-attached-choose",
  title: "Choose what to attach from the library",
  run: (ctx, a, { command, args }: z.infer<typeof pageChooseArgs>) => {
    const library = openBelowCaller(ctx, a, LIBRARY_SCREEN.id)
    if (library === SCREEN_REFUSED) return
    updatePluginStateAtOf(a)(library, LIBRARY_CHOOSING, () => ({
      choose: "attached" as const,
      from: calledScreenIdOf(ctx),
      command,
      args,
    }))
    const reset = resetPluginStateAtOf(a)
    reset(library, LIBRARY_PICKED)
    reset(library, LIBRARY_QUERY)
    reset(library, LIBRARY_LIST_KEPT)
  },
  when: () => true,
  accepts: (_, args) => pageChooseArgs.safeParse(args).success,
})

// 添える物を選ぶのを終える（chosen は選んだ物。取消したなら渡さない）。書庫の画面から選び始めたか、選び始めたスクリーンがもう無ければ、
// 書庫を閉じずに、そこでコマンドを呼ぶ（コマンドの開くダイアログは、開いたスクリーンと一緒に閉じるため）
export function endAttached(
  ctx: ScreenCommandContext,
  a: CommandActions,
  { from, command, args }: ChoosingAttached,
  chosen?: string,
): void {
  a.resetPluginState(LIBRARY_CHOOSING)
  a.resetPluginState(LIBRARY_PICKED)
  const here = calledScreenIdOf(ctx)
  const back = from !== here && screensOf(ctx).some(s => s.id === from)
  const store = storeActionsOf(a)
  if (back) closeLibrary(store, screensOf(ctx), arrangementValueIn(ctx), here)
  // 呼ぶコマンドは選び始めた側が渡した物で、引数の形はそのコマンドの accepts が確かめる
  const run = store.command as (screen: string, id: CommandId, args: unknown) => boolean
  run(back ? from : here, command as CommandId, { ...args, ...(chosen === undefined ? {} : { chosen }) })
}

// 選ぶのをやめる（選んでいる間の帯の［取消］と、書庫の画面の中の Esc）。置く参照エントリの指す先を選んでいた（ページタブの＋から始めた）か、コマンドに渡すページを選んでいたなら、書庫のスクリーンも閉じる
export const LIBRARY_CHOOSE_CANCEL = kit.defineScreenCommand({
  id: "library-choose-cancel",
  title: "Cancel choosing",
  run: (ctx, a) => {
    const now = ctx.pluginState(LIBRARY_CHOOSING)
    if (now === NO_STATE) return
    if (now.choose === "attached") return endAttached(ctx, a, now)
    a.resetPluginState(LIBRARY_CHOOSING)
    if (now.choose !== "book" && ctx.screen.def === LIBRARY_SCREEN.id)
      closeLibrary(storeActionsOf(a), screensOf(ctx), arrangementValueIn(ctx), calledScreenIdOf(ctx))
  },
  when: ctx => {
    return choosingIn(ctx) !== undefined
  },
})

// 呼ばれた場所の書庫の画面で選んでいる物（選んでいない・続けられなければ undefined）
export function choosingIn(ctx: ScreenCommandContext): Choosing | undefined {
  const now = ctx.pluginState(LIBRARY_CHOOSING)
  return choosingNow(ctx.folders, stagesIn(screensOf(ctx)), now === NO_STATE ? undefined : now)
}

// コマンドに渡すページを選んでいる間 choosing に選んだページ page を、始めたステージからそのコマンドに渡して呼ぶ（引数に chosen を足す）。
// 呼べたら、選ぶのをやめて書庫のスクリーンを閉じる。呼べなければ（ステージが無い・コマンドが受けない）トーストで知らせ、選んでいるまま
export function runChosen(ctx: ScreenCommandContext, a: CommandActions, choosing: ChoosingPage, page: string): void {
  const store = storeActionsOf(a)
  // 呼ぶコマンドは choosesPage を名乗った物で、引数の形はそのコマンドの accepts が確かめる
  const command = store.command as (stage: string, id: CommandId, args: unknown) => boolean
  if (!command(choosing.stage, choosing.command as CommandId, { ...choosing.args, chosen: page })) {
    a.showToast({ kind: "warn", message: kit.message("Could not use the chosen page") })
    return
  }
  a.resetPluginState(LIBRARY_CHOOSING)
  a.resetPluginState(LIBRARY_PICKED)
  if (ctx.screen.def === LIBRARY_SCREEN.id)
    closeLibrary(store, screensOf(ctx), arrangementValueIn(ctx), calledScreenIdOf(ctx))
}

// 書庫のスクリーンを出して、その id を返す（出せなければ SCREEN_REFUSED）。開いていれば、新しく開かずにそれを使う
const openLibrary = (ctx: ScreenCommandContext, a: CommandActions): string | typeof SCREEN_REFUSED =>
  openInLowerRow(ctx, a, LIBRARY_SCREEN.id)

// 書庫のスクリーンを閉じる（帯の閉じるボタン・書庫のスクリーンの外の操作。書庫の画面の中で Esc。コントロールセンターの書庫の画面からは出さない）
export const LIBRARY_SCREEN_CLOSE = kit.defineScreenCommand({
  id: "library-screen-close",
  shownToVisitors: true,
  title: "Close library",
  run: (ctx, a) => closeLibrary(storeActionsOf(a), screensOf(ctx), arrangementValueIn(ctx), calledScreenIdOf(ctx)),
  when: ctx => ctx.screen.def === LIBRARY_SCREEN.id,
})

// ブックスクリーンと上下に並べている書庫のスクリーンを、窓いっぱいに広げる（帯の広げるボタン）
export const LIBRARY_SCREEN_EXPAND = kit.defineScreenCommand({
  id: "library-screen-expand",
  shownToVisitors: true,
  title: "Expand library",
  run: (ctx, a) => expandLibrary(storeActionsOf(a), screensOf(ctx), arrangementValueIn(ctx), calledScreenIdOf(ctx)),
  when: ctx => ctx.screen.def === LIBRARY_SCREEN.id,
})

type Arranged = Pick<OpenScreen, "id" | "stages" | "stageList" | "currentStage">

// ステージを分けている間の、何も開いていないステージの id（分けていなければ空。「画面を分割」で足して、まだ何も開いていない物）
const vacantOf = (s: Pick<OpenScreen, "stageList">): readonly string[] =>
  s.stageList.length >= 2 ? s.stageList.filter(st => !st.opened).map(st => st.id) : []

// 書庫のスクリーン library から開く先のステージ: 上下に並んでいるブックスクリーンの何も開いていないステージ（「画面を分割」で足した物）、無ければそのカレントのステージ。
// 並んでいなければ NO_STAGE（新しいブックスクリーンに開く）
export function stageBeside(
  screens: readonly Pick<Arranged, "id" | "stageList" | "currentStage">[],
  value: unknown,
  library: string,
): string {
  const rows = splitOf(screens, value)
  if (!rows.includes(library)) return NO_STAGE
  const vacant = vacantStageBeside(screens, value, library)
  return vacant !== NO_STAGE ? vacant : stageAboveLower(screens, value, library)
}

// 書庫のスクリーン library と上下に並んでいるブックスクリーンの、何も開いていないステージ（ステージを分けて足した物）。並んでいない・空のステージが無ければ NO_STAGE。
// 書庫のスクリーンはいつも並びの下に置くので、並びの中を探せば上のブックスクリーンの物になる。screens は開いているスクリーン、value はスクリーンアレンジメントの値
export function vacantStageBeside(
  screens: readonly Pick<Arranged, "id" | "stageList">[],
  value: unknown,
  library: string,
): string {
  const rows = splitOf(screens, value)
  if (!rows.includes(library)) return NO_STAGE
  for (const id of rows) {
    const screen = screens.find(s => s.id === id)
    const vacant = screen && vacantOf(screen)[0]
    if (vacant !== undefined) return vacant
  }
  return NO_STAGE
}

type Store = Pick<Actions, "closeStage" | "closeScreen" | "setScreenArrangement" | "makeScreenCurrent">

// 書庫のスクリーン library を閉じる: 空のステージを閉じ、並びから外す（並びが 1 枚になれば、残った物を窓いっぱいに見せる）
function closeLibrary(store: Store, screens: readonly Arranged[], value: unknown, library: string): void {
  const vacant = vacantStageBeside(screens, value, library)
  if (vacant !== NO_STAGE) store.closeStage(vacant)
  leaveLibrary(store, screens, value, library)
}

// 書庫のスクリーン library を閉じて並びから外す（ステージは閉じない。書庫のスクリーンから開いたあと、開いたステージを残して閉じるとき）
export const leaveLibrary = closeInLowerRow

// 書庫のスクリーン library を窓いっぱいに広げる（同じスクリーンのまま。空のステージは閉じ、並べていた物は開いたまま見えなくなる）
function expandLibrary(store: Store, screens: readonly Arranged[], value: unknown, library: string): void {
  const vacant = vacantStageBeside(screens, value, library)
  if (vacant !== NO_STAGE) store.closeStage(vacant)
  expandLowerRow(store, library)
}

// システムフォルダの下に映す行で、その持ち主が名乗ったコマンド command（開く・消す。shown-row-defs.ts）を、呼ばれたスクリーンから呼ぶ
export function runShownRowCommand(ctx: ScreenCommandContext, a: CommandActions, command: string, row: string): void {
  // 名乗りの id は実行時に決まるので、引数の形はそのコマンドが accepts で確かめる
  const call = storeActionsOf(a).command as (at: string, id: string, args: unknown) => boolean
  call(calledScreenIdOf(ctx), command, { record: row })
}
