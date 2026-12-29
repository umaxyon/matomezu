import type { ReactNode } from "react"
import { StoneView } from "./StoneView"
import styles from "./ui.module.css"

// Picture of the card for choosing the game: the real board's cells and discs drawn small in a fixed layout (4 in the middle of 4×4)
const PICTURE = ".....21..12....."

export function ReversiPictureView() {
  const cells: ReactNode[] = []
  for (let i = 0; i < 16; i++) {
    const c = PICTURE[i]
    cells.push(
      <span key={i} className={styles.cell}>
        {c === "1" || c === "2" ? <StoneView side={c === "1" ? 1 : 2} look={{ name: "" }} size={11} /> : null}
      </span>,
    )
  }
  return (
    <div className={styles.board} style={{ gridTemplateColumns: "repeat(4, 14px)", gridAutoRows: "14px" }} aria-hidden>
      {cells}
    </div>
  )
}
