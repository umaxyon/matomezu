// スクラップボックスの枠線の色（ビューと、AI に見せる色の scrap-box.ts が読む）
import { colorPaint } from "../../base"

// 枠線を引かないときの値
export const NO_LINE = "none"

// 枠線の色（CSS の値。引かなければ null）: 無ければテーマの線の色、色ならその色
export const lineColor = (line: string | undefined): string | null =>
  line === undefined ? "var(--scrap-line)" : line === NO_LINE ? null : colorPaint(line).fill
