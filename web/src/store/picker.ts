// 右プレスメニューを開いているか: 窓に 1 つだけ持つ（右クリックのメニューと同じ。片方を開くともう片方を閉じる）。
// 開いた所（ステージか、ステージを並べないスクリーン）と、出す所と、開いたときに見せていた物を持つ。
// 開けるのは、道具の組を使う所か、右プレスボタン（ui が書く UI マッピングの pickerMenu。パーツポジションを重ねたあと）のどれかが出ている所。
// 開いた所が無くなった・開けなくなった・見せていた物が替わった（ステージは開いていたページ。印刷プレビューにしたときも。スクリーンは道具を問うレコード）なら、store が閉じる
import type { CommandId } from "../core/catalog"
import type { CoreCatalog } from "../core/core-catalog"
import type { ToolsOn } from "../core/def/screen-def"
import type { Point } from "../core/geom"
import { previewing, shownPageId } from "../core/stage"
import { stageIn } from "../core/window"
import { NO_STAGE, type OpenedPlace, openedAt } from "./dialogs"
import type { MatomezuState } from "./state"
import { plainToolsAt, toolSetAt } from "./tools-at"

// 見せている物の、印刷プレビューのステージの値と、道具を使わないスクリーンの値と、開いた所が無いときの値
const PREVIEWING = "previewing"
const WITHOUT_TOOLS = "without-tools"
const NO_PLACE = "no-place"

// 見せている物: ステージなら開いているページの id（開いていなければ NO_PAGE）か PREVIEWING、スクリーンなら道具を問うレコード（問わなければ none）か WITHOUT_TOOLS
type Shown = string | ToolsOn

export interface OpenedPicker extends OpenedPlace {
  at: Point | null // 出す所の画面の座標（null なら画面が決める）
  shown: Shown // 開いたときに見せていた物
}

type PickerState = Pick<MatomezuState, "window" | "pluginValues" | "pickerMenu">

// 右プレスボタンのコマンド command が、開いた所 at で出ているか（store がコマンドの when で答える）
export type PickerButtonShown = (at: string, command: CommandId) => boolean

// 開いた所 at で、右プレスメニューに道具を並べる道具の組（道具を使わない所と、印刷プレビューのステージは null。右プレスボタンだけを並べる）
export function pickerToolSetAt(
  catalog: CoreCatalog,
  state: Pick<PickerState, "window" | "pluginValues">,
  at: string,
): string | null {
  const stage = stageIn(state.window, at)
  return stage && previewing(stage) ? null : toolSetAt(catalog, state, at)
}

// 開いた所 at で、右プレスメニューを開けるか（道具を並べるか、右プレスボタンのどれかが出ている）
export function pickerOpenable(
  catalog: CoreCatalog,
  state: PickerState,
  at: string,
  shown: PickerButtonShown,
): boolean {
  return pickerToolSetAt(catalog, state, at) !== null || state.pickerMenu.some(command => shown(at, command))
}

// 開いた所 place で見せている物
function shownAt(catalog: CoreCatalog, state: PickerState, place: OpenedPlace): Shown {
  if (place.stage === NO_STAGE) {
    if (!state.window.screens.some(s => s.id === place.screen)) return NO_PLACE
    return plainToolsAt(catalog, state, place.screen)?.on ?? WITHOUT_TOOLS
  }
  const stage = stageIn(state.window, place.stage)
  if (!stage) return NO_PLACE
  return previewing(stage) ? PREVIEWING : shownPageId(stage.opened)
}

// 開いた所 place で、出す所 at に開く右プレスメニュー（開いた所が無いか、開けなければ null）
export function pickerOpenedAt(
  catalog: CoreCatalog,
  state: PickerState,
  place: OpenedPlace,
  at: Point | null,
  buttonShown: PickerButtonShown,
): OpenedPicker | null {
  const shown = shownAt(catalog, state, place)
  return shown !== NO_PLACE && pickerOpenable(catalog, state, openedAt(place), buttonShown)
    ? { ...place, at, shown }
    : null
}

const sameShown = (a: Shown, b: Shown): boolean =>
  typeof a === "string" || typeof b === "string" ? a === b : a.kind === b.kind && a.id === b.id

// 状態 state で、開いている右プレスメニュー picker がまだ開いていられるか
export function pickerStays(
  catalog: CoreCatalog,
  state: PickerState,
  picker: OpenedPicker,
  buttonShown: PickerButtonShown,
): boolean {
  const shown = shownAt(catalog, state, picker)
  return (
    shown !== NO_PLACE &&
    sameShown(shown, picker.shown) &&
    pickerOpenable(catalog, state, openedAt(picker), buttonShown)
  )
}
