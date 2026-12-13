// 装飾のボックス: スロット rich-bar に置いたボタン（base は太字と、文字の色の丸・色なし）と、入力補助パネルを開くボタンを並べる。
// ボタンは、入力Form target（RichInput）の選んだ範囲に装飾を付ける（もう付いていれば外す。範囲が無ければ、次に書く字に付ける。edit.ts）。
// 押しても入力Form から焦点を外さない（その場の編集は焦点が外れると終わるため）。色の丸は効いている色（ステージが開いているページのテーマの色と、利用者の上書き）。
// plate が false なら板を描かずボタンだけを並べる（ほかのバーの中に入れるとき）
import { type CSSProperties, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react"
import { useMessages } from "../../../ui/i18n"
import { defineWidget } from "../../../ui/layout"
import { Slot } from "../../../ui/Slot"
import { useCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { BarPlate } from "../utils/BarPlate"
import { TextAssistButtons } from "./assist"
import { RICH_BAR } from "./assist-slots"
import type { Decoration } from "./edit"
import { MARKER_BACKGROUND } from "./marker"
import styles from "./RichBar.module.css"
import type { RichInputHandle } from "./RichInput"
import { bindAssistArea } from "./text-target"
import { useTextColors } from "./use-text-colors"

// スロット rich-bar に置いたボタンが受け取る物: 入力Form の選んだ範囲に装飾 d を付ける関数
export interface RichBarProps {
  decorate: (d: Decoration) => void
}

export function RichBar({
  target,
  className,
  style,
  plate = true,
}: {
  target: RefObject<RichInputHandle | null>
  className?: string
  style?: CSSProperties
  plate?: boolean
}) {
  const t = useMessages(kit)
  // 補助を開け閉めする入力Form のキー（入力Form が描かれてから読む）
  const [fieldKey, setFieldKey] = useState<string | null>(null)
  useEffect(() => {
    const key = target.current?.textTarget?.key ?? null
    if (key !== fieldKey) setFieldKey(key)
  })
  // 帯はその入力Form の補助と名乗る（押して焦点が移っても、入力Form を離れたと扱わない）
  const [isVisible, setIsVisible] = useState(true)
  const bar = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const targetEl = target.current?.element
    if (!targetEl) return

    const io = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          setIsVisible(entry.isIntersecting)
        }
      },
      {
        threshold: 0,
      },
    )

    io.observe(targetEl)

    const unbind = bar.current && fieldKey ? bindAssistArea(bar.current, fieldKey) : undefined
    return () => {
      io.disconnect()
      unbind?.()
    }
  }, [target.current?.element, fieldKey])
  // 押しても焦点を移さない
  const keep = (e: { preventDefault(): void; stopPropagation(): void }) => {
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <BarPlate
      ref={bar}
      plate={plate}
      className={className}
      style={style}
      role="toolbar"
      aria-label={t("Text decoration")}
      onPointerDown={keep}
      onMouseDown={keep}
    >
      <Slot name={RICH_BAR} props={{ decorate: d => target.current?.decorate(d) }} />
      {fieldKey === null || !isVisible ? null : (
        <TextAssistButtons fieldKey={fieldKey} lead={<span className={styles.gap} />} />
      )}
    </BarPlate>
  )
}

// 太字のボタン
export const RICH_BAR_BOLD = defineWidget({
  id: kit.name("rich-bar-bold"),
  slots: [RICH_BAR],
  view: ({ decorate }: RichBarProps) => {
    const t = useMessages(kit)
    return (
      <button
        type="button"
        className={styles.toggle}
        title={t("Bold")}
        aria-label={t("Bold")}
        onClick={() => decorate({ bold: true })}
      >
        B
      </button>
    )
  },
})

// マーカーのボタン（字の下半分に帯を引いた A）
export const RICH_BAR_MARKER = defineWidget({
  id: kit.name("rich-bar-marker"),
  slots: [RICH_BAR],
  view: ({ decorate }: RichBarProps) => {
    const t = useMessages(kit)
    return (
      <button
        type="button"
        className={styles.toggle}
        title={t("Marker")}
        aria-label={t("Marker")}
        onClick={() => decorate({ marker: true })}
      >
        <span style={{ backgroundImage: MARKER_BACKGROUND }}>A</span>
      </button>
    )
  },
})

// 文字の色の丸と色なし（前に区切り）
export const RICH_BAR_COLORS = defineWidget({
  id: kit.name("rich-bar-colors"),
  slots: [RICH_BAR],
  view: ({ decorate }: RichBarProps) => {
    const t = useMessages(kit)
    const catalog = useCatalog().core
    const colors = useTextColors()
    return (
      <>
        <span className={styles.gap} />
        {[...catalog.textColors.values()].map(c => (
          <button
            key={c.id}
            type="button"
            className={styles.dot}
            title={t(c.title)}
            aria-label={t(c.title)}
            style={{ background: colors?.get(c.id) ?? c.color }}
            onClick={() => decorate({ color: c.id })}
          />
        ))}
        <button
          type="button"
          className={`${styles.dot} ${styles.none}`}
          title={t("No color")}
          aria-label={t("No color")}
          onClick={() => decorate({ color: null })}
        />
      </>
    )
  },
})
