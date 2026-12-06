// 貼り付けの紙ばさみ: 貼り付けるコマンドのアイコン PASTE_ICON（base と、紙・スライドのプラグインの貼り付けが使う）
import { icon } from "./icon"

export const PASTE_ICON = icon(
  <>
    <rect x="8" y="2" width="8" height="4" rx="1" />
    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
  </>,
)
