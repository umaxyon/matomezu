// データの行の右クリックのメニューの行の絵: 上に行を足す（下に足すのは base の MENU_ICONS）
import type { ReactNode } from "react"

const icon = (paths: ReactNode) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {paths}
  </svg>
)

export const MENU_ROW_ICONS = {
  addAbove: icon(<path d="M4 15h16M4 20h16M12 3v8M8 7h8" />),
}
