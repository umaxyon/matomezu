// プロジェクト用語集のページのアイコン（24 の四角の固定色。開いた本）
export const GlossaryIcon = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
    <path d="M2 4.5C5 3.5 8.5 3.5 12 5.5v15c-3.5-2-7-2-10-1z" fill="#3F6E8C" />
    <path d="M22 4.5c-3-1-6.5-1-10 1v15c3.5-2 7-2 10-1z" fill="#5A8FB0" />
    <path
      d="M5 8.5h4M5 11.5h4M5 14.5h3M15 8.5h4M15 11.5h4M15 14.5h3"
      stroke="#fff"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
  </svg>
)

// 用語の道具のアイコン（24 の四角の中に描く線。大学帽）
export const TERM_TOOL_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M2 9.5L12 5l10 4.5L12 14z" />
    <path d="M6 11.5v4.5c0 1.6 2.7 3 6 3s6-1.4 6-3v-4.5" />
    <path d="M22 9.5v5.5" />
  </svg>
)
