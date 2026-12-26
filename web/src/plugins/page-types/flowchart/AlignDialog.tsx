// 自動で整列の確認のダイアログ: 「レイアウトを自動で整えてもよいですか？」と聞き、実行でアクション page-align を行う。
// ページに合わせると変わる形（形の定義の adapt で変わる形）があるときだけ、それも合わせるかの切り替えを、変わる形の名前を並べて出す
// （最初はオフ。置いたときのままを保つ）。
// 断られたら、閉じずに理由を出す（認可ステップが止めたならそのステップの名前、ほかは紙に収まらない）
import { NO_PAGE } from "../../../plugin-api"
import {
  type DialogProps,
  NO_REFUSAL,
  useCoreCatalog,
  useMessages,
  usePageById,
  usePerform,
} from "../../../plugin-api/ui"
import { refusalMessage } from "../../base"
import { AlignDialogFrame } from "../../base/ui"
import { adaptedTitles, PAGE_ALIGN } from "./actions"
import { kit } from "./kit"

export function AlignDialog({ args, onClose }: DialogProps<{ page: string }>) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const found = usePageById(args.page)
  const page = found === NO_PAGE ? undefined : found
  const perform = usePerform()
  if (!page) return null
  const titles = [...new Set(adaptedTitles(catalog, page).map(k => t(k)))]
  const label = t("Fit {shapes} to the page and align", { shapes: titles.join(t("List separator")) })
  const run = (on: boolean) => {
    const done = perform(PAGE_ALIGN.id, on ? { adapt: true } : {}, { page: page.id })
    return done.ok ? NO_REFUSAL : t(refusalMessage(catalog, done, kit.message("Does not fit on the paper")))
  }
  return (
    <AlignDialogFrame
      title={t("Auto align")}
      question={t("Arrange the layout automatically?")}
      run={t("Run")}
      cancel={t("Cancel")}
      {...(titles.length > 0 ? { option: label } : {})}
      onRun={run}
      onClose={onClose}
    />
  )
}
