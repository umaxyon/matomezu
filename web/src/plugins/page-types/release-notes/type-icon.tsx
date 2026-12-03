// リリースノートのアイコン（24 の四角の固定色。罫線の紙に半券）と、行の頭の半券（切り込みと点線のチケット。字の色）

export const ReleaseNotesIcon = ({ size = 16 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
    <path d="M5 2h14a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" fill="#5B8C6E" />
    <path d="M7 7h10M7 11h10M7 15h6" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
)

export const TicketStubIcon = () => (
  <svg
    viewBox="0 0 24 24"
    width="1em"
    height="1em"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
  >
    <path d="M3 7a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v2.5a2.5 2.5 0 0 0 0 5V17a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2.5a2.5 2.5 0 0 0 0-5z" />
    <path d="M15 6.5v1.5M15 11.2v1.6M15 16v1.5" strokeLinecap="round" />
  </svg>
)
