// matomezu のアイコン（24 の四角の固定色）: 文書の上に < / >

export const HtmlIcon = ({ size = 16 }: { size?: number }) => (
  <svg
    viewBox="0 0 24 24"
    width={size}
    height={size}
    aria-hidden="true"
    fill="#C9783D"
    stroke="#C9783D"
    strokeWidth=".5"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="1" y="4" width="22" height="16" rx="2.5" />
    <path d="M8 9l-3 3 3 3m8-6l3 3-3 3m-3-7l-2 8" stroke="#fff" fill="none" strokeWidth="1.8" />
  </svg>
)
