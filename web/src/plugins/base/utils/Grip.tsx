// 行の左の、つまんでドラッグする所（useGripDrag の gripProps を付ける）

import type { Ref } from "react"
import styles from "./Grip.module.css"
import { LineIcon } from "./icon"
import type { GripProps } from "./useGripDrag"

// つまみの絵（2 列 3 段の点）
const GripIcon = () => (
  <LineIcon size={14} stroke={0}>
    {[9, 15].flatMap(x => [6, 12, 18].map(y => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" fill="currentColor" />))}
  </LineIcon>
)

export function Grip(props: GripProps & { ref?: Ref<HTMLSpanElement> | undefined }) {
  return (
    <span className={styles.grip} aria-hidden="true" {...props}>
      <GripIcon />
    </span>
  )
}
