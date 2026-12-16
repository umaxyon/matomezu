// 書庫とページタブの右クリックのメニューの行の絵: 開く・分割で開く・参照を置く
import { icon } from "../utils/icon"

export const MENU_ROW_ICONS = {
  open: icon(<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />),
  openSplit: icon(
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M12 4v16" />
    </>,
  ),
  reference: icon(
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  ),
}
