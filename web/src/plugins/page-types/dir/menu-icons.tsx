// 構成図の行の右クリックのメニューの行の絵: 昇順・降順で並べる
import type { ReactNode } from "react"

const icon = (paths: ReactNode) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {paths}
  </svg>
)

export const MENU_ROW_ICONS = {
  sortAsc: icon(<path d="M7 4v16M3 8l4-4 4 4M14 8h7M14 13h5M14 18h3" />),
  sortDesc: icon(<path d="M7 20V4M3 16l4 4 4-4M14 6h3M14 11h5M14 16h7" />),
}
