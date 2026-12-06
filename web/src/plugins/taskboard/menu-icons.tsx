// チケットの右クリックのメニューの行の絵: ボードの表示・ストーリーマップの表示
import type { ReactNode } from "react"

const icon = (paths: ReactNode) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {paths}
  </svg>
)

export const MENU_ROW_ICONS = {
  board: icon(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M15 4v16" />
    </>,
  ),
  map: icon(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18M8 13h3M13 13h3M8 16h3" />
    </>,
  ),
}
