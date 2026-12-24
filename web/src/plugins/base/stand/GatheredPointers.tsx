// 縁にまとめたマークポインタ: 囲むスクロール（リストの行の並び・レーンのカードの並びなど）の外に隠れた物を、縁ごとに 1 つにまとめ、
// 縁の真ん中に、向き・絵・隠れた物の数を出す。押すと、縁に一番近い物を見せる
import { useSyncExternalStore } from "react"
import { useMessages } from "../../../ui/i18n"
import { kit } from "../kit"
import { KEEP_INSIDE } from "../utils/keep-inside"
import type { StandEdge } from "./anchors"
import styles from "./GatheredPointers.module.css"
import type { Gathered } from "./gathered-pointers"
import { STAND_MARGIN } from "./stand-place"

export function GatheredPointers({ gathered }: { gathered: Gathered }) {
  const t = useMessages(kit)
  useSyncExternalStore(gathered.subscribe, gathered.snapshot)
  const all = gathered.all()
  if (all.length === 0) return null
  const buttons = all.map(({ first, count, icons }) => {
    const name = count === 1 ? first.label : t("Show the nearest of {n} hidden things", { n: count })
    return (
      <button
        key={first.at.key}
        type="button"
        className={styles.pointer}
        style={middleOf(first.at)}
        aria-label={name}
        title={name}
        onClick={first.show}
        data-edge={first.at.edge}
        data-mark-pointer
      >
        <svg className={styles.arrow} viewBox="0 0 10 10" aria-hidden="true">
          <path d="M1.5 7 L5 3 L8.5 7" />
        </svg>
        {icons.map(i => (
          <span key={i.look} className={styles.icon}>
            {i.icon}
          </span>
        ))}
        <span>{count}</span>
      </button>
    )
  })
  return (
    <div className={styles.all} {...KEEP_INSIDE}>
      {buttons}
    </div>
  )
}

// 縁の真ん中（縁とのすき間を空ける）
function middleOf({ edge, seen }: StandEdge): { left: number; top: number } {
  const x = seen.x + seen.w / 2
  const y = seen.y + seen.h / 2
  return {
    top: { left: x, top: seen.y + STAND_MARGIN },
    bottom: { left: x, top: seen.y + seen.h - STAND_MARGIN },
    left: { left: seen.x + STAND_MARGIN, top: y },
    right: { left: seen.x + seen.w - STAND_MARGIN, top: y },
  }[edge]
}
