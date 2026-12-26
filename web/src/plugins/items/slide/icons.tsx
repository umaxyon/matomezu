// 描画シェイプのアイコン（ツールボックスなどに出す）
export const TEXT_FRAME_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6 7h12M12 7v10M9 17h6" />
  </svg>
)
export const CALLOUT_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6 4h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-4 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="none" />
  </svg>
)
// 吹き出しの尾の先を紙に固定する（押しピン）
export const TAIL_PIN_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M9 4h6M10 4v6l-3 4h10l-3-4V4M12 14v6" fill="none" />
  </svg>
)
export const FREE_LINE_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 16c3-8 5 4 8-3s5 2 8-4" fill="none" />
  </svg>
)
export const CURVE_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 18c4-12 12-12 16 0" fill="none" />
    <circle cx="4" cy="18" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="20" cy="18" r="1.6" fill="currentColor" stroke="none" />
  </svg>
)
export const STRAIGHT_LINE_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M5 19L19 5" />
  </svg>
)
export const ELLIPSE_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <ellipse cx="12" cy="12" rx="8" ry="5.5" />
  </svg>
)
// 模様: 枠の中に点を並べた絵
export const PATTERN_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4" y="5" width="16" height="14" />
    <g stroke="none" fill="currentColor">
      <circle cx="8.5" cy="9.5" r="1.3" />
      <circle cx="15.5" cy="9.5" r="1.3" />
      <circle cx="12" cy="12" r="1.3" />
      <circle cx="8.5" cy="14.5" r="1.3" />
      <circle cx="15.5" cy="14.5" r="1.3" />
    </g>
  </svg>
)
export const RECTANGLE_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4" y="6.5" width="16" height="11" />
  </svg>
)

export const BLOCK_ARROW_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3 9.5h10V5.5l8 6.5-8 6.5v-4H3z" />
  </svg>
)

// 揃える・同じ間隔で並べるのアイコン（線は揃える所、四角は揃える物）
const alignIcon = (line: string, boxes: string) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={line} />
    <path d={boxes} />
  </svg>
)
export const ALIGN_ICONS = {
  left: alignIcon("M4 3v18", "M4 6h14v4H4zM4 14h8v4H4z"),
  center: alignIcon("M12 3v18", "M5 6h14v4H5zM8 14h8v4H8z"),
  right: alignIcon("M20 3v18", "M6 6h14v4H6zM12 14h8v4h-8z"),
  top: alignIcon("M3 4h18", "M6 4h4v14H6zM14 4h4v8h-4z"),
  middle: alignIcon("M3 12h18", "M6 5h4v14H6zM14 8h4v8h-4z"),
  bottom: alignIcon("M3 20h18", "M6 6h4v14H6zM14 12h4v8h-4z"),
} as const
export const DISTRIBUTE_ICONS = {
  horizontal: alignIcon("M3 20h2M10 20h4M19 20h2", "M3 6h3v10H3zM10 6h4v10h-4zM18 6h3v10h-3z"),
  vertical: alignIcon("M20 3v2M20 10v4M20 19v2", "M5 3h10v3H5zM5 10h10v4H5zM5 18h10v3H5z"),
} as const
// 文字の横の寄せ（横線 3 本を左・中央・右に寄せる）
const textAlignIcon = (x: (w: number) => number) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={`M${x(16)} 6h16M${x(10)} 11h10M${x(16)} 16h16`} />
  </svg>
)
export const TEXT_ALIGN_ICONS = {
  left: textAlignIcon(() => 4),
  center: textAlignIcon(w => 12 - w / 2),
  right: textAlignIcon(w => 20 - w),
} as const
// 文字の縦の位置（枠の中の上・真ん中・下に短い横線）
const textVAlignIcon = (y: number) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <path d={`M8 ${y}h8`} />
  </svg>
)
export const TEXT_VALIGN_ICONS = {
  top: textVAlignIcon(8),
  middle: textVAlignIcon(12),
  bottom: textVAlignIcon(16),
} as const
// バーのボタンと入力Form の絵（名前は aria-label と title で出す）。色の絵は、色を選ぶボタンが下に今の色の帯を足す
const LINE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const
export const LEVEL_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 19h16M7 12a5.5 5.5 0 0 1 10-1.5M17 6v4.5h-4.5" {...LINE} />
  </svg>
)
export const ANGLE_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 19h16M4 19L16 6M11 19a7 7 0 0 0-2-5" {...LINE} />
  </svg>
)
export const TEXT_COLOR_ICON = (
  <svg viewBox="0 0 24 20" aria-hidden="true">
    <path d="M6 18L12 3l6 15M8.5 12h7" {...LINE} />
  </svg>
)
export const FILL_ICON = (
  <svg viewBox="0 0 24 20" aria-hidden="true">
    <path d="M5 10l7-7 7 7-7 7zM5 10h14M21 12q1.5 2.5 0 4" {...LINE} />
  </svg>
)
export const OUTLINE_COLOR_ICON = (
  <svg viewBox="0 0 24 20" aria-hidden="true">
    <rect x="4" y="3" width="16" height="14" rx="2" {...LINE} />
  </svg>
)
export const LINE_COLOR_ICON = (
  <svg viewBox="0 0 24 20" aria-hidden="true">
    <path d="M4 17L20 3" {...LINE} />
  </svg>
)
export const WIDTH_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 5h16" fill="none" stroke="currentColor" strokeWidth="1.2" />
    <path d="M4 11h16" fill="none" stroke="currentColor" strokeWidth="2.4" />
    <path d="M4 18h16" fill="none" stroke="currentColor" strokeWidth="4" />
  </svg>
)
export const DASHED_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3 12h18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeDasharray="4 3" />
  </svg>
)
export const ARROW_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3 12h17M14 6l6 6-6 6" {...LINE} />
  </svg>
)
