// 順に進めるダイアログの 1 つ分の中身: 見出し title（無くてもよい）・中身・右下に並べるボタン buttons。
// 置いた所の高さがあれば伸びて、ボタンを下の端にそろえる（進めてもボタンの所が動かない）。
// hold なら、描いている間ダイアログを閉じさせない（store の holdDialog。利用者が決めるまで先へ進めない所で渡し、先へ進めない間は外す）
import { type ReactNode, useEffect } from "react"
import { useActions } from "../../../ui/view-hooks"
import styles from "./DialogStep.module.css"

export function DialogStep({
  title,
  center = false,
  hold,
  buttons,
  children,
}: {
  title?: string
  center?: boolean // 見出しを真ん中に置く
  hold: boolean
  buttons: ReactNode
  children?: ReactNode
}) {
  const { holdDialog } = useActions()
  useEffect(() => (hold ? holdDialog() : undefined), [hold, holdDialog])
  return (
    <div className={styles.step}>
      {title !== undefined && (
        <h3 className={styles.title} data-center={center}>
          {title}
        </h3>
      )}
      {children}
      <div className={styles.buttons}>{buttons}</div>
    </div>
  )
}
