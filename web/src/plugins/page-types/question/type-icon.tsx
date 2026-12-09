// クエスチョンのアイコン（スキンの強調色。吹き出しに ?）

export const QuestionIcon = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="var(--skin-accent)">
    <path d="M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-9l-5 4v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
    <path
      d="M9.5 8.2a2.5 2.5 0 1 1 3.6 2.3c-.7.3-1.1.9-1.1 1.6v.4"
      stroke="var(--skin-on-accent)"
      strokeWidth="1.8"
      strokeLinecap="round"
      fill="none"
    />
    <circle cx="12" cy="15" r="1.1" fill="var(--skin-on-accent)" />
  </svg>
)
