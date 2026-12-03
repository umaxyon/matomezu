// 道具のアイコンを開いているか: 窓に 1 つだけ持つ（右クリックのメニューと同じ。片方を開くともう片方を閉じる）。
// 開いた所（ステージか、ステージを並べないスクリーン）と、出す所と、開いたときに見せていた物を持つ。
// 開いた所が無くなった・道具の組を使わなくなった・見せていた物が替わった（ステージは開いていたページ。印刷プレビューにしたときも。スクリーンは道具を問うレコード）なら、store が閉じる
import type { CoreCatalog } from "../core/core-catalog"
import type { Point } from "../core/geom"
import { NO_PAGE, previewing, shownPageId } from "../core/stage"
import { NO_TOOLS_ON } from "../core/tools"
import { stageIn } from "../core/window"
import { NO_STAGE, type OpenedPlace, openedAt } from "./dialogs"
import type { MatomezuState } from "./state"
import { plainToolsAt, toolSetAt } from "./tools-at"

export interface OpenedPicker extends OpenedPlace {
  at: Point | null // 出す所の画面の座標（null なら画面が決める）
  shown: string // 開いたときに見せていた物（ステージなら開いていたページの id、スクリーンなら道具を問うレコードの種類と id。問わなければ NO_TOOLS_ON）
}

type PickerState = Pick<MatomezuState, "window" | "pluginValues">

// 開いた所 place で見せている物（ステージなら今開いているページの id。ページを開いていない・印刷プレビューの間は undefined。
// スクリーンなら道具を問うレコード。道具を使わなければ undefined）
function shownAt(catalog: CoreCatalog, state: PickerState, place: OpenedPlace): string | undefined {
  if (place.stage === NO_STAGE) {
    const on = plainToolsAt(catalog, state, place.screen)?.on
    return on === undefined || on === NO_TOOLS_ON ? on : `${on.kind}:${on.id}`
  }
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
  const shown = shownAt(catalog, state, place)
  return shown !== undefined && toolSetAt(catalog, state, openedAt(place)) !== null ? { ...place, at, shown } : null
}

// 状態 state で、開いている道具のアイコン picker がまだ開いていられるか
export function pickerStays(catalog: CoreCatalog, state: PickerState, picker: OpenedPicker): boolean {
  return shownAt(catalog, state, picker) === picker.shown && toolSetAt(catalog, state, openedAt(picker)) !== null
}
