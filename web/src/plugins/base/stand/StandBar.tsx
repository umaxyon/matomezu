// スタンドに立つバー: アンカーのそばに立つ（倍率では大きさを変えない）、絵のボタンを並べたバーの板（BarPlate）。
// room は、バーの下に空ける画面の px（下に別のつまみが入るときなど。空けた所はポインタを通す）。板に付ける属性（data-* など）は残りの props で渡す。
// 並べるボタンは StandBarButton（押した印は aria-pressed か aria-checked）、区切りは StandBarDivider
import type { ComponentProps, ReactNode } from "react"
import { BarPlate } from "../utils/BarPlate"
import { Stand } from "./anchors"
import styles from "./StandBar.module.css"

type StandBarProps = Pick<ComponentProps<typeof Stand>, "anchor" | "side" | "align"> & {
  label: string
  room?: number
  children: ReactNode
} & Omit<ComponentProps<"div">, "children" | "role">

export function StandBar({ anchor, side = "above", align, label, room = 0, className, ...rest }: StandBarProps) {
  const plate = (
    <BarPlate
      className={className ? `${styles.bar} ${className}` : styles.bar}
      role="toolbar"
      aria-label={label}
      {...rest}
    />
  )
  return (
    <Stand anchor={anchor} side={side} align={align} through label={label}>
      {room > 0 ? (
        <div className={styles.room} style={{ paddingBottom: room }}>
          {plate}
        </div>
      ) : (
        plate
      )}
    </Stand>
  )
}

export function StandBarButton({ className, ...rest }: ComponentProps<"button">) {
  return <button type="button" className={className ? `${styles.button} ${className}` : styles.button} {...rest} />
}

export function StandBarDivider() {
  return <span className={styles.divider} aria-hidden="true" />
}
