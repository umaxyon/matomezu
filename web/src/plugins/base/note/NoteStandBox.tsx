// AI に伝えるスタンドの箱（新しく書く伝言と付けた伝言で使う）
import { type KeyboardEvent, useCallback, useEffect, useRef } from "react"
import type { Anchor } from "../../../core/annotation"
import { useResetPluginState } from "../../../ui/plugin-state-hooks"
import { kit } from "../kit"
import { Stand } from "../stand/anchors"
import { onPressAnywhere } from "../utils/iframes"
import { CUTOUT_MARK } from "../utils/layer"
import { inTextAssist } from "../utils/text-assist-area"
import styles from "./NoteStand.module.css"
import { NOTE_STAND } from "./note-stand"

// スタンドの箱: Esc で書きかけを捨てて閉じ、外を押すと、書きかけが無ければ（written が偽）閉じる（ツアーの幕と、入力補助パネルの中は外に数えない）
export function NoteStandBox({
  anchor,
  written,
  label,
  landmark,
  children,
}: {
  anchor: Anchor
  written: boolean
  label: string
  landmark?: (el: HTMLDivElement | null) => void // 箱に付けるランドマークの ref
  children: React.ReactNode
}) {
  const reset = useResetPluginState(kit, NOTE_STAND)
  const ref = useRef<HTMLDivElement>(null)
  const writtenRef = useRef(written)
  writtenRef.current = written
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const at = e.target as Node
      if (at instanceof Element && (inTextAssist(at) || at.closest(`[${CUTOUT_MARK}]`))) return // 幕はスタンドを見せるだけ
      if (!writtenRef.current && ref.current && !ref.current.contains(at)) reset()
    }
    return onPressAnywhere(onPointerDown)
  }, [reset])
  const attach = useCallback(
    (el: HTMLDivElement | null) => {
      ref.current = el
      landmark?.(el)
    },
    [landmark],
  )
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return
    e.stopPropagation()
    reset()
  }
  return (
    <Stand anchor={anchor} side="right" label={label}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Esc で閉じるだけ（書くのと押すのは中のテキストFormとボタン） */}
      <div
        ref={attach}
        className={styles.stand}
        onKeyDown={onKeyDown}
        onClickCapture={e => {
          // Safari でも送り先や「読んだら消す」を押したあとに Escape がスタンドに届くようにする
          const input = e.target
          if (input instanceof HTMLInputElement && (input.type === "radio" || input.type === "checkbox")) {
            input.focus({ preventScroll: true })
          }
        }}
      >
        {children}
      </div>
    </Stand>
  )
}
