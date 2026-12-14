// 控えのダイアログ: サブミットした問い（アンサー控え）を、写したページと答えで、読むだけに見せる（チケットスクリーンの右の枠と同じ並び。AskedAnswers）。
// クエスチョン郵便の、作業の開き方の無い問いのボタンが開く。控えが無くなっていれば閉じる

import { useEffect, useMemo } from "react"
import { NO_BOOK } from "../../../store/commands/def"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useMatomezuState } from "../../../ui/store-context"
import { useSettings } from "../../../ui/view-hooks"
import { Dialog } from "../dialog-host/Dialog"
import { kit } from "../kit"
import { dateTimeText } from "../utils/shown-time"
import { AskedAnswers } from "./AskedAnswers"
import styles from "./ReceiptDialog.module.css"
import { ANSWER_RECEIPT, askedPages } from "./receipt"

export function ReceiptDialog({ args, onClose }: DialogProps<{ receipt: string }>) {
  const { lang } = useSettings()
  const t = useMessages(kit)
  const record = useMatomezuState(s => s.records[ANSWER_RECEIPT.id]?.[args.receipt])
  const receipt = useMemo(() => ANSWER_RECEIPT.record.safeParse(record).data, [record])
  const gone = receipt === undefined
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])
  if (receipt === undefined) return null
  return (
    <Dialog title={t("“{title}”", { title: receipt.title })} width={560} onClose={onClose}>
      <p className={styles.meta}>
        <time>{dateTimeText(receipt.submittedAt, lang)}</time> {t("Submitted")}
      </p>
      <AskedAnswers pages={askedPages(receipt, NO_BOOK)} answers={receipt.answers} />
    </Dialog>
  )
}
