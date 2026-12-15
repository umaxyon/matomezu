// フッタメニューのボタン 1 つ: アイコンと、乗せると上に出る名前の吹き出し（コマンド command に効いているキーがあれば添える）。
// 吹き出しは左端をそろえる（窓の右の端に置く物は align を end にする）
import type { ReactNode, Ref } from "react"
import type { CommandId } from "../../../core/catalog"
import styles from "./FooterMenuButtons.module.css"
import { Tip } from "./Tip"

export function FooterMenuButton({
  label,
  command,
  align = "start",
  pressed,
  disabled,
  onClick,
  children,
  ...rest
}: {
  label: string
  command?: CommandId
  align?: "end" | "start"
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
  ref?: Ref<HTMLButtonElement>
  "data-scrap-tray-opener"?: boolean
}) {
  return (
    <Tip text={label} side="above" align={align} whole {...(command ? { command } : {})}>
      <button
        type="button"
        className={styles.item}
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        {...rest}
      >
        {children}
      </button>
    </Tip>
  )
}
