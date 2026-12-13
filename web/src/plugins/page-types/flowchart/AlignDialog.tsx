// 自動で整列の確認のダイアログ: 「レイアウトを自動で整えてもよいですか？」と聞き、実行でアクション page-align を行う。
// ページに合わせると変わる形（形の定義の adapt で変わる形）があるときだけ、それも合わせるかの切り替えを、変わる形の名前を並べて出す
// （最初はオフ。置いたときのままを保つ）。
// 断られたら、閉じずに理由を出す（認可ステップが止めたならそのステップの名前、ほかは紙に収まらない）
import { useState } from "react"
import { type MessageKey, NO_PAGE } from "../../../plugin-api"
import { type DialogProps, useCoreCatalog, useMessages, usePageById, usePerform } from "../../../plugin-api/ui"
import { refusalMessage } from "../../base"
import { RunDialog, rowClass, Switch } from "../../base/ui"
import { adaptedTitles, PAGE_ALIGN } from "./actions"
import { kit } from "./kit"

export function AlignDialog({ args, onClose }: DialogProps<{ page: string }>) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const found = usePageById(args.page)
  const page = found === NO_PAGE ? undefined : found
  const perform = usePerform()
  const [adapt, setAdapt] = useState(false)
  const [refused, setRefused] = useState<MessageKey | null>(null) // 断られたわけの文言
  if (!page) return null
  const titles = [...new Set(adaptedTitles(catalog, page).map(k => t(k)))]
  const adaptable = titles.length > 0
  const label = t("Fit {shapes} to the page and align", { shapes: titles.join(t("List separator")) })
  const run = () => {
    const done = perform(PAGE_ALIGN.id, adapt && adaptable ? { adapt: true } : {}, { page: page.id })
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
      {adaptable && (
        <div className={rowClass}>
          <span>{label}</span>
          <Switch label={label} checked={adapt} onChange={setAdapt} />
        </div>
      )}
    </RunDialog>
  )
}
