// 帯や題の行に置く、文字の小さなボタン（字と、前に置く絵。IconButton の文字の物）。押せない間は薄く出す
import type { ComponentProps } from "react"
import styles from "./BarButton.module.css"

export function BarButton({ className, ...rest }: ComponentProps<"button">) {
  return <button type="button" className={className ? `${styles.bar} ${className}` : styles.bar} {...rest} />
}
