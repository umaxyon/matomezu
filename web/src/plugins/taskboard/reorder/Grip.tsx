// 行の左の、つまんでドラッグする所（useGripDrag の gripProps を付ける）

import { GripIcon } from "../icons"
import styles from "./Grip.module.css"
import type { GripProps } from "./useGripDrag"

export function Grip(props: GripProps) {
  return (
    <span className={styles.grip} aria-hidden="true" {...props}>
      <GripIcon />
    </span>
  )
}
