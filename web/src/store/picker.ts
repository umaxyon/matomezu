// 右プレスメニューを開いているか: 窓に 1 つだけ持つ（右クリックのメニューと同じ。片方を開くともう片方を閉じる）。
// 開いた所（ステージか、ステージを並べないスクリーン）と、出す所と、開いたときに見せていた物を持つ。
// 開いた所が無くなった・道具の組を使わなくなった・見せていた物が替わった（ステージは開いていたページ。印刷プレビューにしたときも。スクリーンは道具を問うレコード）なら、store が閉じる
import type { CoreCatalog } from "../core/core-catalog"
import type { ToolsOn } from "../core/def/screen-def"
import type { Point } from "../core/geom"
import { NO_PAGE, previewing, shownPageId } from "../core/stage"
import { stageIn } from "../core/window"
import { NO_STAGE, type OpenedPlace, openedAt } from "./dialogs"
import type { MatomezuState } from "./state"
import { plainToolsAt, toolSetAt } from "./tools-at"

// 見せている物: ステージなら開いているページの id、スクリーンなら道具を問うレコード（問わなければ none）
type Shown = string | ToolsOn

export interface OpenedPicker extends OpenedPlace {
  at: Point | null // 出す所の画面の座標（null なら画面が決める）
  shown: Shown // 開いたときに見せていた物
}

type PickerState = Pick<MatomezuState, "window" | "pluginValues">

// 開いた所 place で見せている物（ステージなら今開いているページの id。ページを開いていない・印刷プレビューの間は undefined。
// スクリーンなら道具を問うレコード。道具を使わなければ undefined）
function shownAt(catalog: CoreCatalog, state: PickerState, place: OpenedPlace): Shown | undefined {
  if (place.stage === NO_STAGE) return plainToolsAt(catalog, state, place.screen)?.on
  const stage = stageIn(state.window, place.stage)
  if (!stage || previewing(stage)) return undefined
  const page = shownPageId(stage.opened)
  return page === NO_PAGE ? undefined : page
}

// 開いた所 place で、出す所 at に開く右プレスメニュー（道具の組を使わない所や、ステージでページを開いていなければ null）
export function pickerOpenedAt(
  catalog: CoreCatalog,
  state: PickerState,
  place: OpenedPlace,
  at: Point | null,
): OpenedPicker | null {
  const shown = shownAt(catalog, state, place)
  return shown !== undefined && toolSetAt(catalog, state, openedAt(place)) !== null ? { ...place, at, shown } : null
}

const sameShown = (a: Shown | undefined, b: Shown): boolean =>
  typeof a === "string" || typeof b === "string" ? a === b : a !== undefined && a.kind === b.kind && a.id === b.id

// 状態 state で、開いている右プレスメニュー picker がまだ開いていられるか
export function pickerStays(catalog: CoreCatalog, state: PickerState, picker: OpenedPicker): boolean {
  return (
    sameShown(shownAt(catalog, state, picker), picker.shown) && toolSetAt(catalog, state, openedAt(picker)) !== null
  )
}
