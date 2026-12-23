// 色のスタンド: id が anchor の物のそばに立ち、色の見本 swatches の代表色・「なし」・好きな色（ColorPicker）を並べる。children は色の行の上に並べる。
// 代表色と「なし」は押すとすぐ塗って閉じる。好きな色は、選んでいる間はここに持ち、外を押すと塗って閉じ（値のテキストForm に打ってまだ決めていない色も、決めてから塗る）、Esc は塗らずに閉じる。
// 塗る（onPaint）・閉じる（onClose）は使う側が行い、塗るときは onPaint のあとに onClose を呼ぶ
import { type ReactNode, useEffect, useRef, useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { ColorPicker, NO_COLOR } from "../dialog-host/ColorPicker"
import { kit } from "../kit"
import { Stand } from "../stand/ui"
import { onPressAnywhere } from "../utils/iframes"
import styles from "./ColorStand.module.css"
import type { Swatches } from "./parts"

type Color = string | typeof NO_COLOR

export function ColorStand({
  anchor,
  label,
  swatches,
  value,
  disabled,
  onPaint,
  onClose,
  children,
}: {
  anchor: string
  label: string
  swatches: Swatches
  value: Color // 今の色（代表色の名前か #rrggbb。NO_COLOR は「なし」）
  disabled?: boolean
  onPaint: (color: Color) => void
  onClose: () => void
  children?: ReactNode
}) {
  const t = useMessages(kit)
  const [picked, setPicked] = useState<{ color: Color } | null>(null) // 好きな色で選んでいる色（閉じるときに塗る）
  const pickedNow = useRef(picked) // 描き直す前でも読める picked
  const typed = useRef(false) // 値のテキストForm に打って、まだ決めていない
  const ref = useRef<HTMLDivElement>(null)

  const choose = (color: Color) => {
    onPaint(color)
    onClose()
  }
  const now = useRef({ leave: () => {}, cancel: () => {} }) // 外を押したとき・Esc のときにすること（いつも今の色と使う側の関数で）
  now.current = {
    leave: () => {
      // 値のテキストForm は焦点が外れると決まるが、外の押しは焦点が外れるより先に届く。打った字があれば先に外す
      const at = document.activeElement
      if (typed.current && at instanceof HTMLElement && ref.current?.contains(at)) at.blur()
      const p = pickedNow.current
      if (p && p.color !== value) choose(p.color)
      else onClose()
    },
    cancel: onClose,
  }

  useEffect(() => {
    const stopPress = onPressAnywhere(e => {
      if (e.target instanceof Node && ref.current?.contains(e.target)) return
      now.current.leave()
    })
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") now.current.cancel()
    }
    window.addEventListener("keydown", key)
    return () => {
      stopPress()
      window.removeEventListener("keydown", key)
    }
  }, [])

  return (
    <Stand anchor={anchor} label={label}>
      <div
        ref={ref}
        className={styles.panel}
        onInput={() => {
          typed.current = true
        }}
      >
        {children}
        <div className={styles.row}>
          {swatches.palette.map(s => (
            <button
              key={s.name}
              type="button"
              className={styles.swatch}
              style={{ background: s.hex }}
              aria-label={s.label}
              aria-pressed={value === s.name}
              disabled={disabled}
              onClick={() => choose(s.name)}
            />
          ))}
          <button
            type="button"
            className={styles.none}
            style={{ background: swatches.none }}
            aria-label={t("None")}
            aria-pressed={value === NO_COLOR}
            disabled={disabled}
            onClick={() => choose(NO_COLOR)}
          />
          <ColorPicker
            label={t("Any color")}
            value={picked ? picked.color : value}
            palette={swatches.palette}
            none={swatches.none}
            disabled={disabled}
            onChange={color => {
              typed.current = false
              pickedNow.current = { color }
              setPicked({ color })
            }}
          />
        </div>
      </div>
    </Stand>
  )
}
