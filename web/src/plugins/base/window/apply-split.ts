// ブックスクリーンの上下の分割と、分割する前後のステージを扱う
import { openedEntry, type Stage, shownPageId } from "../../../core/stage"
import { screenOfStage, type WindowState } from "../../../core/window"
import type { Actions } from "../../../store/actions"
import { NO_STAGE } from "../../../store/dialogs"
import { ONE_SCREEN } from "./one-screen"
import { bookSplitWay, planOpen, SPLIT_ROWS, type SplitPlan, shownSplit } from "./split"

// ステージ stage と同じブックスクリーンに並べた、もう片方のステージの id（並べていなければ undefined）
export function otherStageOf(win: Pick<WindowState, "screens">, stage: string): string | undefined {
  return screenOfStage(win, stage)?.stages.stages.find(st => st.id !== stage)?.id
}

// ステージ stage に、ブック book のページ page を開いているか（参照エントリの指す先として見せているページは数えない）
export const showsPage = (stage: Pick<Stage, "opened">, book: string, page: string): boolean =>
  openedEntry(stage.opened)?.id === book && shownPageId(stage.opened) === page

// openBesideStage と同じに開き、左右が見える形に戻す（reveal は、広げたステージと右サイドパネルを戻す）。隣のステージが隠れて（hidden）いて、
// そこにもう page を開いていれば、開き直さずに見せるだけにする（ずらした量と倍率を残す）
export function openBesideShown(o: {
  actions: Pick<Actions, "splitStage" | "openToStage">
  readWindow: () => WindowState
  stage: string
  book: string
  page: string | undefined
  hidden: boolean
  reveal: () => void
}): void {
  o.reveal()
  const { book, page } = o
  const stages = screenOfStage(o.readWindow(), o.stage)?.stages.stages ?? []
  if (o.hidden && page !== undefined && stages.some(st => st.id !== o.stage && showsPage(st, book, page))) return
  openBesideStage(o.actions, o.readWindow, o.stage, book, page)
}

// ブック book（page を名指せばそのページ）を、ステージ stage の隣のステージに開く（分けていなければ右にステージを足し、もう分けていれば隣のステージを替える）
function openBesideStage(
  actions: Pick<Actions, "splitStage" | "openToStage">,
  readWindow: () => WindowState,
  stage: string,
  book: string,
  page: string | undefined,
): void {
  const added = actions.splitStage(stage)
  const beside = added !== NO_STAGE ? added : (otherStageOf(readWindow(), stage) ?? NO_STAGE)
  if (beside !== NO_STAGE) actions.openToStage({ to: "book", book, ...(page === undefined ? {} : { page }) }, beside)
}

// 並びの変わり plan を行う: 閉じると決めた物を閉じ、カレントスクリーンにする物をカレントにしてから、並べ方を替える
// （並べ方を替えたときに土台が窓の上限で閉じる物を、カレントにする物を見えている物として決めるため）
export function applySplitFrom(
  actions: Pick<Actions, "closeScreen" | "setScreenArrangement" | "makeScreenCurrent">,
  plan: SplitPlan,
): void {
  for (const id of plan.closing ?? []) actions.closeScreen(id)
  if (plan.current !== undefined) actions.makeScreenCurrent(plan.current)
  if (plan.screens.length >= 2) actions.setScreenArrangement(SPLIT_ROWS.id, { screens: plan.screens })
  else actions.setScreenArrangement(ONE_SCREEN.id)
}

// ブック book（page を名指せばそのページ）を窓に出し、出したブックスクリーンを、スクリーン here を起点に上下に分けた並びに入れる（max 枚まで。入れ方は bookSplitWay）。
// 窓が低い（tall でない）ときは、分けずに窓いっぱいに出す。出したブックスクリーンがもう並びに在れば、並べ直さずに flash で光らせる。
// 上下に分けて開く「分割で開く」の、フック（useScreenSplit）とコマンドが通るただ 1 つの道。readWindow は窓の今の値（出した後の値も）を読む
export function showBookSplit(o: {
  actions: Pick<Actions, "showBook" | "showBookStage" | "closeScreen" | "setScreenArrangement" | "makeScreenCurrent">
  readWindow: () => WindowState
  here: string
  keepHere: boolean
  max: number
  tall: boolean
  flash: (screen: string) => void
  book: string
  page: string | undefined
}): void {
  if (!o.tall) {
    o.actions.showBook(o.book, o.page)
    return
  }
  // 出したブックスクリーンがカレントになると、並びに入る前は「分けて見せていない」と読めるので、並びは出す前の物を使う
  const was = o.readWindow()
  const before = shownSplit(was.screens, was.order, { id: was.arrangement, value: was.arrangementValue })
  const how = bookSplitWay(before.includes(o.here), before.indexOf(o.here), o.keepHere)
  const stage = o.actions.showBookStage(o.book, o.page)
  if (stage === NO_STAGE) return
  // 出すときに上限を超えたブックスクリーンが閉じることがあるので、出したあとの窓に残っている物だけにする
  const win = o.readWindow()
  const added = screenOfStage(win, stage)?.id
  if (added === undefined) return
  const now = before.filter(id => win.screens.some(s => s.id === id))
  if (now.includes(added)) {
    o.flash(added)
    return
  }
  applySplitFrom(o.actions, planOpen(now, o.here, added, how, o.max))
}
