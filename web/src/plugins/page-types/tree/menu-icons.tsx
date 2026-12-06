// 節の右クリックのメニューの行の絵: 節の色・節の大きさ
import type { ReactNode } from "react"

const icon = (paths: ReactNode) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {paths}
  </svg>
)

export const MENU_ROW_ICONS = {
  color: icon(<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" />),
  size: icon(<path d="M4 9V4h5M20 15v5h-5M4 4l7 7M20 20l-7-7" />),
}
