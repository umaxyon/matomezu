// ページタブの右クリックのメニューの行の絵: 背景を編集
import { icon } from "../utils/icon"

export const MENU_ROW_ICONS = {
  background: icon(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 16l5-5 4 4 3-3 6 6" />
      <circle cx="15.5" cy="8.5" r="1.5" />
    </>,
  ),
}
