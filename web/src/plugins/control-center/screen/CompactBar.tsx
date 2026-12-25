// 上の帯。しおりと両端のボタンを除いた実幅に入る分だけ入口を並べる。
import { useRef } from "react"
import { useMessages } from "../../../plugin-api/ui"
import { useResize } from "../../base/ui"
import { kit } from "../kit"
import styles from "./Screen.module.css"
import { AreaButtons } from "./UserPanel"

export function CompactBar({
  menu,
  people,
  hasPanel,
  onMenu,
  onPeople,
  setCount,
}: {
  menu: boolean
  people: boolean
  hasPanel: boolean
  onMenu: () => void
  onPeople: () => void
  setCount: (count: number) => void
}) {
  const t = useMessages(kit)
  const space = useRef<HTMLDivElement>(null)
  useResize(space, ({ w }) => setCount(Math.floor(w / 42)))
  return (
    <div className={styles.bar}>
      <button type="button" aria-label={t("Menu")} aria-expanded={menu} onClick={onMenu}>
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="M2 4H18M2 10H18M2 16H18" />
        </svg>
      </button>
      <div ref={space} className={styles.space}>
        {hasPanel && <AreaButtons top start={0} />}
      </div>
      <button
        className={styles.people}
        type="button"
        aria-label={t("Participants")}
        aria-pressed={people}
        onClick={onPeople}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="8" cy="6" r="3.3" />
          <path d="M1 17Q2 9 13 13L14 17 M14 3Q19 6 14 9M16 12Q19 13 19 17" />
        </svg>
        <span>{t("Participants")}</span>
      </button>
    </div>
  )
}
