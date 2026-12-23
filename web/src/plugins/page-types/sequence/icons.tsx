// シーケンス図のアイコン: ページのタイプ（matomezu のアイコンと同じ、24 の四角の固定色）・編集の道具（鉛筆）・ライフラインの絵（24 の四角の中に、字の色の線で描く）
import type { ReactNode } from "react"
import { DRAW_ALT, DRAW_LOOP, DRAW_OPT } from "./frame-draw"
import { ICON_CLOUD, ICON_DATABASE, ICON_PERSON, ICON_SCREEN, ICON_SERVER } from "./lifeline-icon"
import { EDIT_TOOL } from "./tools"

export const SequenceIcon = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5.5 8v14M18.5 8v14" fill="none" stroke="#4A7FC1" strokeWidth="1.6" strokeDasharray="2 2.6" />
    <rect x="1" y="2" width="9" height="6" rx="1.4" fill="#4A7FC1" />
    <rect x="14" y="2" width="9" height="6" rx="1.4" fill="#4A7FC1" />
    <path
      d="M6 12h11M14.5 9.8l2.5 2.2-2.5 2.2M18 18H7M9.5 15.8L7 18l2.5 2.2"
      fill="none"
      stroke="#4A7FC1"
      strokeWidth="1.8"
    />
  </svg>
)

export const SEQUENCE_TOOL_ICONS = {
  [EDIT_TOOL.id]: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 20l1-5L15.5 4.5a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3L9 19z" />
      <path d="M13.5 6.5l4 4" />
    </svg>
  ),
}

const drawn = (children: ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
)

export const LIFELINE_ICON_VIEWS = {
  [ICON_PERSON.id]: drawn(
    <>
      <circle cx="12" cy="7.5" r="4" />
      <path d="M4 21c0-4.5 3.5-7 8-7s8 2.5 8 7" />
    </>,
  ),
  [ICON_SCREEN.id]: drawn(
    <>
      <rect x="2.5" y="4" width="19" height="13" rx="1.5" />
      <path d="M12 17v3.5M8 20.5h8" />
    </>,
  ),
  [ICON_SERVER.id]: drawn(
    <>
      <rect x="3.5" y="3.5" width="17" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="17" height="7" rx="1.5" />
      <path d="M7.5 7h.01M7.5 17h.01M12 7h5M12 17h5" />
    </>,
  ),
  [ICON_DATABASE.id]: drawn(
    <>
      <ellipse cx="12" cy="5.5" rx="7.5" ry="2.8" />
      <path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8" />
    </>,
  ),
  [ICON_CLOUD.id]: drawn(<path d="M7 19a4.5 4.5 0 0 1-.6-8.96 6 6 0 0 1 11.5 1.26A3.9 3.9 0 0 1 17.5 19z" />),
}

// フッタメニューの、囲みの種類のボタンの絵（ツールボックスの絵と同じ大きさと線の太さ）
const framed = (children: ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    width="20"
    height="20"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="3" y="4" width="18" height="16" rx="2" />
    {children}
  </svg>
)
export const FRAME_ICONS = {
  [DRAW_LOOP.id]: framed(<path d="M8.8 10.2a3.8 3.8 0 1 1-.4 3.2M8.5 7.6v2.8h2.8" />),
  [DRAW_OPT.id]: framed(<path d="M9.8 9.8a2.2 2.2 0 1 1 3.3 1.9c-.7.4-1.1.8-1.1 1.6M12 16.2h.01" />),
  [DRAW_ALT.id]: framed(<path d="M3 12h18" strokeDasharray="2.6 2.6" />),
}
