// ノートのページのアイコン（24 の四角の固定色。罫線の紙に鉛筆の先）
export const NoteIcon = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
    <path d="M5 2h14a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" fill="#7A6A4F" />
    <path d="M7 7h10M7 11h10M7 15h5" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M14 18l4-4 1.5 1.5-4 4H14z" fill="#fff" />
  </svg>
)
