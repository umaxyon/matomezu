// スタンドに立つバー: アンカーのそばに立つ（倍率では大きさを変えない）、絵のボタンを並べたバーの板（BarPlate）。
// room はアンカーの上に立ったとき、belowRoom は下に立ったときに、アンカーとの間に余分に空ける画面の px（間に別のつまみが入るときなど。空けた所はポインタを通す）。板に付ける属性（data-* など）は残りの props で渡す。
// 並べるボタンは StandBarButton（押した印は aria-pressed か aria-checked）、区切りは StandBarDivider。
// StandBarChoice は今の値の絵を出し、押すと選べる物が下に開く（見えている所に入らなければ、左右にずらすか上に開く。選ぶか外を押すと閉じる。今の値を選んでも何もしない）
import { type ComponentProps, type ReactNode, useRef } from "react"
import type { MessageKey } from "../../../core/i18n/i18n"
import { BarPlate } from "../utils/BarPlate"
import { useOpenUntilPressOutside } from "../utils/open-until-press-outside"
import { Stand, useStandFacing } from "./anchors"
import styles from "./StandBar.module.css"
import { useOpenedInSight } from "./use-opened-in-sight"

type StandBarProps = Pick<ComponentProps<typeof Stand>, "anchor" | "side" | "align"> & {
  label: string
  room?: number
  belowRoom?: number
  children: ReactNode
} & Omit<ComponentProps<"div">, "children" | "role">

export function StandBar({
  anchor,
  side = "above",
  align,
  label,
  room = 0,
  belowRoom = 0,
  className,
  ...rest
}: StandBarProps) {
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
      <Roomed above={room} below={belowRoom}>
        {plate}
      </Roomed>
    </Stand>
  )
}

// 立った側のアンカーとの間を空ける。どちらの側でも高さは同じにする（側で高さが変わると、入る側の見立てが変わって上下を行き来する）
function Roomed({ above, below, children }: { above: number; below: number; children: ReactNode }) {
  const facing = useStandFacing()
  const room = Math.max(above, below)
  const isBelow = facing !== null && facing.anchor.y + facing.anchor.h / 2 < facing.size.h / 2
  const near = isBelow ? below : above
  const [paddingTop, paddingBottom] = isBelow ? [near, room - near] : [room - near, near]
  return (
    <div className={styles.room} style={{ paddingTop, paddingBottom }}>
      {children}
    </div>
  )
}

export function StandBarButton({ className, ...rest }: ComponentProps<"button">) {
  return <button type="button" className={className ? `${styles.button} ${className}` : styles.button} {...rest} />
}

export function StandBarDivider() {
  return <span className={styles.divider} aria-hidden="true" />
}

// 選べる物の見え方（名前は訳した文字）
export interface StandBarChoiceLook {
  label: string
  icon: ReactNode
}

// 名前が文言の鍵の見え方 look の、名前を t で訳した見え方（StandBarChoice に渡す）
export const choiceLooks = <V extends string>(
  t: (key: MessageKey) => string,
  look: Readonly<Record<V, { label: MessageKey; icon: ReactNode }>>,
): Record<V, StandBarChoiceLook> =>
  Object.fromEntries(
    Object.entries<{ label: MessageKey; icon: ReactNode }>(look).map(([v, l]) => [v, { ...l, label: t(l.label) }]),
  ) as Record<V, StandBarChoiceLook>

// 今の値 value の絵を出し、押すと選べる物 options（絵と名前の行）を下に開く。選んだ物が今の値と違えば onChoose（allowReselect なら同じ値でも呼ぶ）
export function StandBarChoice<V extends string>({
  label,
  value,
  options,
  look,
  allowReselect = false,
  disabled,
  onChoose,
}: {
  label: string
  value: V
  options: readonly V[]
  look: Readonly<Record<V, StandBarChoiceLook>>
  disabled: boolean
  allowReselect?: boolean
  onChoose(v: V): void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useOpenUntilPressOutside(ref)
  const menu = useRef<HTMLDivElement>(null)
  const { x, above } = useOpenedInSight(ref, menu, open)
  return (
    <div ref={ref} className={styles.choice}>
      <StandBarButton
        className={styles.opener}
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        {look[value].icon}
        <span className={styles.caret}>▾</span>
      </StandBarButton>
      {open && (
        <div
          ref={menu}
          className={styles.menu}
          style={{ left: x }}
          data-above={above || undefined}
          role="menu"
          aria-label={label}
        >
          {options.map(v => (
            <button
              key={v}
              type="button"
              role="menuitemradio"
              aria-checked={v === value}
              className={styles.menuItem}
              onClick={() => {
                setOpen(false)
                if (v !== value || allowReselect) onChoose(v)
              }}
            >
              {look[v].icon}
              {look[v].label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
