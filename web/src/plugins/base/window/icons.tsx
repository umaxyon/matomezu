// 窓のコマンドのアイコン: 巣箱（斜めから見た屋根と箱、正面の丸い入口、その下の止まり棒と支柱）と、スクリーンを閉じる（窓の枠に ×）
import { icon } from "../utils/icon"
import { BOOK_SCREEN_CLOSE, SCREEN_TOGGLE } from "."

const BIRDHOUSE = icon(
  <>
    <path d="m2 9 7-7 9 1 5 7-8-1-6-7M4 7v11l11 1 6-3v-6M15 9v10" />
    <circle cx="9.3" cy="11" r="2.2" />
    <path d="M7 15.5h4.5M11.5 18.7V23M9 23h5" />
  </>,
)

const SCREEN_CLOSE = icon(
  <>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 8h18M10 11.5l4 4M14 11.5l-4 4" />
  </>,
)

export const WINDOW_ICONS = {
  [SCREEN_TOGGLE.id]: BIRDHOUSE,
  [BOOK_SCREEN_CLOSE.id]: SCREEN_CLOSE,
}
