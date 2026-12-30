// 窓の中の点 at（押したマウスの位置や、押したリンクの左下）に、選ぶ物を縦に並べた小さな吹き出しを出す（本文の中のリンクのように、押す物を包めない所から出す）。
// 要素の左下を点にするのは belowOf（下に入らないときに上へ返す高さ above も付ける）。
// 点の下に入らないときは、above（無ければ点）の上に出す。右にはみ出すときは左へ寄せる
// 見た目はほかの吹き出しと同じ（スキンの bubble・枠・角丸・影）。窓の上に重ねて出し（開いたときに焦点がモーダルのダイアログの中にあれば、ダイアログの中に出す。ダイアログはいちばん上の層にあり、窓に出すと隠れるため）、選ぶか、外を押すか、Esc で閉じる（onClose）。開くと最初の物に焦点を移し、閉じると焦点を開く前の所へ戻す
import { type KeyboardEvent, type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react"
import { createPortal } from "react-dom"
import styles from "./ChoiceBubble.module.css"
import type { BubbleAt } from "./fit"
import { FLOATING_WINDOW } from "./floating"
import { onPressAnywhere } from "./iframes"
import { useCloseWhenScrolledOut } from "./scroll-clip"
import { usePlacedBubble } from "./use-placed-bubble"

export interface Choice {
  label: string
  onPick: () => void
}

// 要素 el の左下（窓の中の点）。下に入らないときは el の上に出す
export function belowOf(el: Element): BubbleAt {
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.bottom, above: r.top }
}

export function ChoiceBubble({
  at,
  choices,
  onClose,
}: {
  at: BubbleAt
  choices: readonly Choice[]
  onClose: () => void
}) {
  return (
    <Bubble at={at} onClose={onClose} role="menu">
      {choices.map(c => (
        <button
          key={c.label}
          type="button"
          role="menuitem"
          className={styles.choice}
          onClick={() => {
            onClose()
            c.onPick()
          }}
        >
          {c.label}
        </button>
      ))}
    </Bubble>
  )
}

// 窓の中の点 at に出す小さな吹き出し（ChoiceBubble の入れ物。中身は children）。外を押すか Esc で閉じる（onClose）。点の所の物がスクロールで隠れても閉じる。
// 開くと中の最初の押せるボタンに焦点を移し、閉じると焦点を開く前の所へ戻す
export function Bubble({
  at,
  onClose,
  role,
  label,
  children,
}: {
  at: BubbleAt
  onClose: () => void
  role: "menu" | "dialog"
  label?: string
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const placed = usePlacedBubble(box, at)
  const [host] = useState(() => document.activeElement?.closest("dialog[open]") ?? document.body)
  // 指す物: 開いたときに点の所にあった要素（belowOf の点は要素の左下なので、above があれば要素の縦の真ん中で引く）。スクロールで隠れたら閉じる
  const [pointed] = useState(() =>
    document.elementFromPoint(at.x + 1, at.above === undefined ? at.y : (at.above + at.y) / 2),
  )
  useCloseWhenScrolledOut(pointed, onClose)
  // 焦点を移すのは開いたときだけにする（置いた側が描き直して onClose が別の関数になっても、移し直さない）
  const close = useEffectEvent(onClose)
  useEffect(() => {
    const before = document.activeElement
    const here = box.current
    here?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus()
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close()
    }
    const stopPress = onPressAnywhere(outside)
    return () => {
      stopPress()
      // 焦点が吹き出しの中に残っていれば、開く前の所（押した行など）へ戻す
      const now = document.activeElement
      if (before instanceof HTMLElement && (now === null || now === document.body || here?.contains(now)))
        before.focus()
    }
  }, [])
  const props = {
    ref: box,
    className: styles.bubble,
    style: { left: placed.x, top: placed.y },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.stopPropagation()
      e.preventDefault()
      onClose()
    },
  }
  // role を値で渡すと、lint が役割に合う aria 属性かを確かめられないので、役割ごとに書く
  return createPortal(
    role === "menu" ? (
      <div {...props} role="menu">
        {children}
      </div>
    ) : (
      <div {...props} {...FLOATING_WINDOW} role="dialog" aria-label={label}>
        {children}
      </div>
    ),
    host,
  )
}
