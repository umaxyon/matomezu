// 右プレスメニューのコマンドのアイコン: 真ん中の点（ポインタの所）を囲んで並ぶ 4 つの丸
import { icon } from "../utils/icon"
import { TOOL_PICKER } from "."

const AROUND = icon(
  <>
    <circle cx="12" cy="12" r="1.5" />
    <circle cx="12" cy="4.5" r="2.5" />
    <circle cx="19.5" cy="12" r="2.5" />
    <circle cx="12" cy="19.5" r="2.5" />
    <circle cx="4.5" cy="12" r="2.5" />
  </>,
)

export const TOOL_PICKER_ICONS = {
  [TOOL_PICKER.id]: AROUND,
}
