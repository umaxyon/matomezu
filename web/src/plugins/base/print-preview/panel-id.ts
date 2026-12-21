// 印刷プレビューの右サイドパネルの中身（ウィジェット print-preview-panel）の id。開くコマンドと中身の両方が読む
import { type PrintRange, WHOLE_RANGE } from "../../../core/stage"
import { kit } from "../kit"

export const PRINT_PREVIEW_PANEL_ID = kit.name("print-preview-panel")

// 印刷の前のチェックの右サイドパネルの中身（ウィジェット print-check-panel）の id
export const PRINT_CHECK_PANEL_ID = kit.name("print-check-panel")

// ステージエントリ entry の印刷範囲 range の、印刷の前のチェックの右サイドパネルを開くときの中身（右サイドパネルの開いている物）。
// subject は、全部ならステージエントリの id、そうでなければ範囲の id を「,」でつないだ物（id は「,」を含まない）
export const printCheckOpen = (entry: string, range: PrintRange = WHOLE_RANGE) => ({
  widget: PRINT_CHECK_PANEL_ID,
  subject: range === WHOLE_RANGE ? entry : range.join(","),
})

// 印刷の前のチェックの右サイドパネルの subject から、ステージエントリ entry の印刷範囲
export const checkedRangeOf = (subject: string, entry: string): PrintRange =>
  subject === entry ? WHOLE_RANGE : subject.split(",")
