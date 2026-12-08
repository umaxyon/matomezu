// 複数の描画シェイプを選んだときのバーの「揃える」: 押すと、揃える 6 つと同じ間隔で並べる 2 つのボタンが下に開く（選ぶか外を押すと閉じる）。
// 揃えるのはコマンド slide-align、並べるのは slide-distribute（3 つ以上選んだときだけ押せる）
import { type ReactNode, useEffect, useRef, useState } from "react"
import type { MessageKey } from "../../../../plugin-api"
import { useCommand, useMessages } from "../../../../plugin-api/ui"
import { onPressAnywhere } from "../../../base/ui"
import { ALIGNS, type Align, DIRECTIONS, type Direction } from "../align"
import { SLIDE_ALIGN_SELECTED, SLIDE_DISTRIBUTE_SELECTED } from "../commands"
import { ALIGN_ICONS, DISTRIBUTE_ICONS } from "../icons"
import { kit } from "../kit"
import styles from "./AlignMenu.module.css"

const ALIGN_LABELS: Record<Align, MessageKey> = {
  left: kit.message("Align left"),
  center: kit.message("Align center"),
  right: kit.message("Align right"),
  top: kit.message("Align top"),
  middle: kit.message("Align middle"),
  bottom: kit.message("Align bottom"),
}
const DISTRIBUTE_LABELS: Record<Direction, MessageKey> = {
  horizontal: kit.message("Distribute horizontally"),
  vertical: kit.message("Distribute vertically"),
}

export function AlignMenu() {
  const t = useMessages(kit)
  const align = useCommand(SLIDE_ALIGN_SELECTED.id)
  const distribute = useCommand(SLIDE_DISTRIBUTE_SELECTED.id)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      if (!(e.target instanceof Node && ref.current?.contains(e.target))) setOpen(false)
    }
    return onPressAnywhere(down)
  }, [open])
  if (!align.shown) return null
  const choice = (key: string, label: MessageKey, icon: ReactNode, enabled: boolean, run: () => void) => (
    <button
      key={key}
      type="button"
      role="menuitem"
      className={styles.choice}
      data-align={key}
      disabled={!enabled}
      onClick={() => {
        setOpen(false)
        run()
      }}
    >
      {icon}
      <span>{t(label)}</span>
    </button>
  )
  return (
    <div ref={ref} className={styles.anchor}>
      <button
        type="button"
        className={styles.opener}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={!align.enabled}
        onClick={() => setOpen(!open)}
      >
        {ALIGN_ICONS.left}
        {t("Align")}
        <span className={styles.caret}>▾</span>
      </button>
      {open && (
        <div className={styles.menu} role="menu" aria-label={t("Align")}>
          <div className={styles.row}>
            {ALIGNS.map(a => choice(a, ALIGN_LABELS[a], ALIGN_ICONS[a], align.enabled, () => align.run({ align: a })))}
          </div>
          <div className={styles.row}>
            {DIRECTIONS.map(d =>
              choice(d, DISTRIBUTE_LABELS[d], DISTRIBUTE_ICONS[d], distribute.enabled, () =>
                distribute.run({ direction: d }),
              ),
            )}
          </div>
        </div>
      )}
    </div>
  )
}
