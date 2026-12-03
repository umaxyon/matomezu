// 道具のアイコンを開いているか: 窓に 1 つだけ持つ（右クリックのメニューと同じ。片方を開くともう片方を閉じる）。
// 開いた所（ステージか、ステージを並べないスクリーン）と、出す所と、ステージで開いたときに開いていたページを持つ。
// 開いた所が無くなった・道具の組を使わなくなった・開いていたページが替わった（印刷プレビューにしたときも）なら、store が閉じる
import type { CoreCatalog } from "../core/core-catalog"
import type { Point } from "../core/geom"
import { NO_PAGE, previewing, shownPageId } from "../core/stage"
import { stageIn } from "../core/window"
import { NO_STAGE, type OpenedPlace, openedAt } from "./dialogs"
import type { MatomezuState } from "./state"
import { toolSetAt } from "./tools-at"

export interface OpenedPicker extends OpenedPlace {
  at: Point | null // 出す所の画面の座標（null なら画面が決める）
  page: string // ステージで開いたときに、そのステージが開いていたページの id（スクリーンで開いたなら NO_PAGE）
}

type PickerState = Pick<MatomezuState, "window" | "pluginValues">

// 開いた所 place の、ページ（ステージなら今開いているページの id。ページを開いていない・印刷プレビューの間は undefined。スクリーンなら NO_PAGE）
function pageAt(state: PickerState, place: OpenedPlace): string | undefined {
  if (place.stage === NO_STAGE) return NO_PAGE
  const stage = stageIn(state.window, place.stage)
  if (!stage || previewing(stage)) return undefined
  const page = shownPageId(stage.opened)
  return page === NO_PAGE ? undefined : page
}

// 開いた所 place で、出す所 at に開く道具のアイコン（道具の組を使わない所や、ステージでページを開いていなければ null）
export function pickerOpenedAt(
  catalog: CoreCatalog,
  state: PickerState,
  place: OpenedPlace,
  at: Point | null,
): OpenedPicker | null {
  const page = pageAt(state, place)
  return page !== undefined && toolSetAt(catalog, state, openedAt(place)) !== null ? { ...place, at, page } : null
}

// 状態 state で、開いている道具のアイコン picker がまだ開いていられるか
export function pickerStays(catalog: CoreCatalog, state: PickerState, picker: OpenedPicker): boolean {
  return pageAt(state, picker) === picker.page && toolSetAt(catalog, state, openedAt(picker)) !== null
}
