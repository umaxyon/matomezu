// 書庫の右クリックのメニューの、画像の行の絵: 画像を取り込む
import type { ReactNode } from "react"

const icon = (paths: ReactNode) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {paths}
  </svg>
)

export const MENU_ROW_ICONS = {
  import: icon(<path d="M12 3v12M7 10l5 5 5-5M4 17v3h16v-3" />),
}
