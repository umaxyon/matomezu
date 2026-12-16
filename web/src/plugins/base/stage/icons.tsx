// ステージのコマンドのアイコン（背景を編集と分割で開くは、ページタブの右クリックのメニューの行）
import { MENU_ROW_ICONS } from "../library/menu-icons"
import { icon } from "../utils/icon"
import { PAGE_OPEN_SPLIT, STAGE_SPLIT, STAGE_UNSPLIT } from "."
import { BACKGROUND_EDIT } from "./background"

const SPLIT = icon(
  <>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M12 5v14" />
  </>,
)

const BACKGROUND = icon(
  <>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 16l5-5 4 4 3-3 6 6" />
    <circle cx="15.5" cy="8.5" r="1.5" />
  </>,
)

export const STAGE_ICONS = {
  [STAGE_SPLIT.id]: SPLIT,
  [STAGE_UNSPLIT.id]: SPLIT,
  [BACKGROUND_EDIT.id]: BACKGROUND,
  [PAGE_OPEN_SPLIT.id]: MENU_ROW_ICONS.openSplit,
}
