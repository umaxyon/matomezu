// 自動で整列の確認のダイアログ: 「レイアウトを自動で整えてもよいですか？」と聞き、実行でアクション page-align を行う。
// ページに端を固定した線があるときだけ、それも外すかの切り替えを出す（最初はオフ。固定は形についていくので残す）。
// 断られたら、閉じずに理由を出す（認可ステップが止めたならそのステップの名前、ほかは紙に収まらない）
import { useState } from "react"
import { type MessageKey, NO_PAGE } from "../../../plugin-api"
import { type DialogProps, useCoreCatalog, useMessages, usePageById, usePerform } from "../../../plugin-api/ui"
import { refusalMessage, unpinPage } from "../../base"
import { RunDialog, rowClass, Switch } from "../../base/ui"
import { PAGE_ALIGN } from "./actions"
import { kit } from "./kit"

export function AlignDialog({ args, onClose }: DialogProps<{ page: string }>) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const found = usePageById(args.page)
  const page = found === NO_PAGE ? undefined : found
  const perform = usePerform()
  const [unpinEnds, setUnpinEnds] = useState(false)
  const [refused, setRefused] = useState<MessageKey | null>(null) // 断られたわけの文言
  if (!page) return null
  const pinned = unpinPage(catalog, page) !== unpinPage(catalog, page, false)
  const label = t("Unpin the ends of lines")
  const run = () => {
    const done = perform(PAGE_ALIGN.id, unpinEnds && pinned ? { unpinEnds: true } : {}, { page: page.id })
    if (done.ok) onClose()
    else setRefused(refusalMessage(catalog, done, kit.message("Does not fit on the paper")))
  }
  return (
    <RunDialog
      title={t("Auto align")}
      question={t("Arrange the layout automatically?")}
      run={t("Run")}
      cancel={t("Cancel")}
      problem={refused && t(refused)}
      onRun={run}
      onClose={onClose}
    >
      {pinned && (
        <div className={rowClass}>
          <span>{label}</span>
          <Switch label={label} checked={unpinEnds} onChange={setUnpinEnds} />
        </div>
      )}
    </RunDialog>
  )
}
