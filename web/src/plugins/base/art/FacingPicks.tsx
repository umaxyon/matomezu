// 向きを選ぶ並び: 向きごとの絵を押して選ぶ（シェイプのダイアログの部品）
import { type ReactNode, useId } from "react"
import { useMessages } from "../../../ui/i18n"
import { kit } from "../kit"
import { Pick } from "../participant/Pick"
import type { Facing } from "../utils/facing"
import styles from "./FacingPicks.module.css"

const TITLES = {
  front: kit.message("Facing front"),
  left: kit.message("Facing left"),
  right: kit.message("Facing right"),
} as const satisfies Record<Facing, string>

// facings の向きを並べ、選んでいる向き value を示す。draw は向きの絵
export function FacingPicks<F extends Facing>({
  facings,
  value,
  onPick,
  draw,
}: {
  facings: readonly F[]
  value: F
  onPick: (facing: F) => void
  draw: (facing: F) => ReactNode
}) {
  const t = useMessages(kit)
  const group = useId()
  return (
    <fieldset className={styles.picks} aria-label={t("Facing")}>
      {facings.map(f => (
        <Pick key={f} title={t(TITLES[f])} checked={f === value} onPick={() => onPick(f)} group={group}>
          {draw(f)}
        </Pick>
      ))}
    </fieldset>
  )
}
