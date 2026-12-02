// 郵便を書く絵: 封筒の右下にペン（郵便箱の画面の［書く］と、参加者リストのほかのホストの行の、書くダイアログを開くボタン）
import { LineIcon } from "../utils/ui"

export const WriteMailIcon = ({ size = 14 }: { size?: number }) => (
  <LineIcon size={size}>
    <path d="M14 18H4.5A1.5 1.5 0 0 1 3 16.5v-9A1.5 1.5 0 0 1 4.5 6h15A1.5 1.5 0 0 1 21 7.5V12" />
    <path d="M3.5 7l8.5 6.5 8.5-6.5" />
    <path d="M17.5 21l4-4-1.5-1.5-4 4V21z" />
  </LineIcon>
)
