// データの行の右クリックのメニューの行の絵: 上・下に行を足す
import type { ReactNode } from "react"

const icon = (paths: ReactNode) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {paths}
  </svg>
)

export const MENU_ROW_ICONS = {
  addAbove: icon(<path d="M4 15h16M4 20h16M12 3v8M8 7h8" />),
  addBelow: icon(<path d="M4 4h16M4 9h16M12 13v8M8 17h8" />),
}
