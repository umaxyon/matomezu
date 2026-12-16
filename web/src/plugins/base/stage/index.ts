// ステージのコマンド: 分割する・分割をやめる・閉じる・ページを隣のステージに開く

import { findPage, NO_PAGE } from "../../../core/book"
import { NO_STATE } from "../../../core/def/plugin-state"
import { openedEntry, type Stage, shownPageId } from "../../../core/stage"
import { SCREEN_REFUSED } from "../../../store/actions"
import {
  type CommandContext,
  calledScreenIdOf,
  calledStageOf,
  NO_BOOK,
  storeActionsOf,
  windowNowOf,
  workspaceOf,
} from "../../../store/commands/def"
import { NO_STAGE } from "../../../store/dialogs"
import { kit } from "../kit"
import { LIBRARY_SCREEN } from "../library/screen"
import { RIGHT_SIDE_PANEL_CLOSE } from "../right-side-panel"
import { applySplitFrom, openBesideStage } from "../window/apply-split"
import { shownWideStage, WIDE_STAGE } from "./states"

const isSplit = (ctx: CommandContext) => workspaceOf(ctx).stages.length > 1

// 画面を分割: 右に何も開いていないステージを足し、窓の下半分に書庫のスクリーンを出す（書庫で選んだ物が、足したステージに開く）。
// 窓が低ければ、分けて並べる窓の決まり（ScreensView）が、カレントスクリーンだけを窓いっぱいに見せる
export const STAGE_SPLIT = kit.defineCommand({
  id: "stage-split",
  shownToVisitors: true,
  title: "Split screen",
  run: (ctx, a) => {
    const store = storeActionsOf(a)
    const here = calledStageOf(ctx)
    if (!here || store.splitStage(here.id) === NO_STAGE) return
    const book = calledScreenIdOf(ctx)
    const library = store.openScreenId(LIBRARY_SCREEN.id, {})
    if (library === SCREEN_REFUSED) return
    applySplitFrom(store, { screens: [book, library], current: library })
  },
  when: ctx => !isSplit(ctx),
  active: isSplit,
})

export const STAGE_UNSPLIT = kit.defineCommand({
  id: "stage-unsplit",
  shownToVisitors: true,
  title: "Unsplit",
  run: (_ctx, a) => {
    a.unsplit()
    a.resetPluginState(WIDE_STAGE)
  },
  when: isSplit,
  active: isSplit, // 分割の切り替えのボタンで、分割していることを押されている見た目で示す
})

// 分けたステージのうち、呼ばれたステージだけを広げて見せる（もう一度で戻す）
export const STAGE_WIDEN = kit.defineCommand({
  id: "stage-widen",
  shownToVisitors: true,
  title: "Widen stage",
  run: (ctx, a) => {
    const here = calledStageOf(ctx)
    const other = workspaceOf(ctx).stages.find(st => st.id !== here?.id)
    if (!here || !other) return
    const stages = workspaceOf(ctx).stages.map(st => st.id)
    const widened = shownWideStage(stages, ctx.pluginState(WIDE_STAGE)) === here.id
    a.updatePluginState(WIDE_STAGE, () => (widened ? NO_STATE : { wide: here.id, hidden: other.id }))
    // 広げたステージをカレントにする（隠れた側にキーが効かないように）
    if (!widened) storeActionsOf(a).focusStage(here.id)
  },
  when: isSplit,
  active: ctx =>
    shownWideStage(
      workspaceOf(ctx).stages.map(st => st.id),
      ctx.pluginState(WIDE_STAGE),
    ) === calledStageOf(ctx)?.id,
})

export const STAGE_CLOSE = kit.defineCommand({
  id: "stage-close",
  shownToVisitors: true,
  title: "Close stage",
  run: (_ctx, a) => {
    a.closeStage()
    a.resetPluginState(WIDE_STAGE)
  },
  when: isSplit,
})

// ステージ stage に、ブック book のページ page を開いているか（参照エントリの指す先として見せているページは数えない）
const showsPage = (stage: Pick<Stage, "opened">, book: string, page: string): boolean =>
  openedEntry(stage.opened)?.id === book && shownPageId(stage.opened) === page

// ページ page を、呼ばれたステージの隣のステージに開く（呼ばれたステージのページは残す）。呼ばれたステージか隣のステージに開いているページには出さない。
// 隣のステージを隠している物（広げたステージ・右サイドパネル）は、開いたページが見えるように戻す
export const PAGE_OPEN_SPLIT = kit.defineCommand({
  id: "page-open-split",
  shownToVisitors: true,
  title: "Open split",
  run: (ctx, a, { page }: { page: string }) => {
    const here = calledStageOf(ctx)
    if (!here || ctx.book === NO_BOOK) return
    a.resetPluginState(WIDE_STAGE)
    a.command(RIGHT_SIDE_PANEL_CLOSE.id)
    openBesideStage(storeActionsOf(a), windowNowOf(a), here.id, ctx.book.id, page)
  },
  when: ctx => ctx.book !== NO_BOOK,
  accepts: (ctx, args) => {
    const book = ctx.book
    if (!args || book === NO_BOOK || findPage(book, args.page) === NO_PAGE) return false
    return !workspaceOf(ctx).stages.some(st => showsPage(st, book.id, args.page))
  },
})

export {
  BACKGROUND_EDIT,
  BACKGROUND_END,
  BACKGROUND_HIDE_CONTENT,
  BACKGROUND_TOGGLE,
  BINDER_BACKGROUND_LAY_SET,
} from "./background"
export { BINDER_BACKGROUND_LAID, binderBackgroundLaidOf } from "./binder-background"
export { type CONTENT_HIDDEN, type PRINT_AREAS_HIDDEN, STAGE_STATES, WIDE_STAGE } from "./states"
