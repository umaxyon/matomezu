// リリースノートのアイコン（24 の四角の固定色。罫線の紙）。行の頭の半券は base の WorkRecordStubIcon

export const ReleaseNotesIcon = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
    <path d="M5 2h14a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" fill="#5B8C6E" />
    <path d="M7 7h10M7 11h10M7 15h6" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
)
