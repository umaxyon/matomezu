// ステージのコマンドのアイコン（背景を編集は、ページタブの右クリックのメニューの行）
import { icon } from "../utils/icon"
import { STAGE_SPLIT, STAGE_UNSPLIT } from "."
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
}
