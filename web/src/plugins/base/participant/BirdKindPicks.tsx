// 鳥の種類を選ぶ並び（顔の丸い絵を押して選ぶ）。参加を受け入れるダイアログと、鳥のシェイプのダイアログが使う。
// 並びは機能台帳に入った順で、決まった高さを超えると中で動かす。palette は絵に塗る配色（無ければそれぞれの元の配色）
import { useId } from "react"
import { useMessages, useT } from "../../../ui/i18n"
import { useCatalog } from "../../../ui/store-context"
import { type Bird, birdsOf } from "../birds"
import { kit } from "../kit"
import { BirdFaceView } from "./BirdFaceView"
import styles from "./Participant.module.css"
import { Pick } from "./Pick"

const FACE = 48 // 顔の絵の一辺（px）

export function BirdKindPicks({
  bird,
  palette,
  onPick,
}: {
  bird: Bird
  palette: string | undefined
  onPick: (bird: Bird) => void
}) {
  const t = useMessages(kit)
  const titleOf = useT() // 鳥の種類の名前は、値を足したプラグインの文言の鍵
  const kinds = birdsOf(useCatalog().core)
  const group = useId()
  return (
    <fieldset className={`${styles.picks} ${styles.birdPicks}`} aria-label={t("Bird")}>
      {kinds.map(({ id, title }) => (
        <Pick key={id} title={titleOf(title)} checked={id === bird} onPick={() => onPick(id)} group={group}>
          <BirdFaceView bird={id} {...(palette ? { palette } : {})} size={FACE} />
        </Pick>
      ))}
    </fieldset>
  )
}
