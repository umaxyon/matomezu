// 複数の描画シェイプを選んだときのバーの「揃える」: 押すと、揃える先の切り替え（選んだ物か紙）と、揃える 6 つと同じ間隔で並べる 2 つのボタンが下に開く
// （見えている所に入らなければ、左右にずらすか上に開く。選ぶか外を押すと閉じる。揃える先は閉じても変わらない）。揃えるのはコマンド slide-align、並べるのは slide-distribute（3 つ以上選んだときだけ押せる）
import { type ReactNode, useRef, useState } from "react"
import type { MessageKey } from "../../../../plugin-api"
import { useCommand, useMessages } from "../../../../plugin-api/ui"
import { useOpenedInSight, useOpenUntilPressOutside } from "../../../base/ui"
import { ALIGN_TOS, ALIGNS, type Align, type AlignTo, DIRECTIONS, type Direction } from "../align"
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
const ALIGN_TO_LABELS: Record<AlignTo, MessageKey> = {
  items: kit.message("Align to items"),
  paper: kit.message("Align to paper"),
}
const DISTRIBUTE_LABELS: Record<Direction, MessageKey> = {
  horizontal: kit.message("Distribute horizontally"),
  vertical: kit.message("Distribute vertically"),
}

export function AlignMenu() {
  const t = useMessages(kit)
  const align = useCommand(SLIDE_ALIGN_SELECTED.id)
  const distribute = useCommand(SLIDE_DISTRIBUTE_SELECTED.id)
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useOpenUntilPressOutside(ref)
  const menu = useRef<HTMLDivElement>(null)
  const { x, above } = useOpenedInSight(ref, menu, open)
  const [to, setTo] = useState<AlignTo>("items")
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
        <div
          ref={menu}
          className={styles.menu}
          style={{ left: x }}
          data-above={above || undefined}
          role="menu"
          aria-label={t("Align")}
        >
          <fieldset className={styles.to} aria-label={t("Align to")}>
            <span>{t("Align to")}</span>
            {ALIGN_TOS.map(o => (
              <button
                key={o}
                type="button"
                className={styles.toChoice}
                aria-pressed={to === o}
                onClick={() => setTo(o)}
              >
                {t(ALIGN_TO_LABELS[o])}
              </button>
            ))}
          </fieldset>
          <div className={styles.choices}>
            {ALIGNS.map(a =>
              choice(a, ALIGN_LABELS[a], ALIGN_ICONS[a], align.enabled, () => align.run({ align: a, to })),
            )}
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
