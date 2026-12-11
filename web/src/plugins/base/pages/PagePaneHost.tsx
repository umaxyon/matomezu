// ページのタイプが足すペイン（PageSettingsPaneProps を受けるコンポーネント）を、そのページについて描く。
// 認可ステップが page-update を止めていれば（ロックなど）disabled にし、ページのフィールドを書けるかを書かずに確かめる関数を refused に渡す。
// タイプの設定のダイアログと、タイプが自分のダイアログでペインを見せるとき（ツリーの根の編集のダイアログなど）に使う
import type { ComponentType } from "react"
import type { Page } from "../../../core/schema/book"
import type { PageSettingsPaneProps } from "../../../ui/plugin"
import { NO_PERMISSION, useAllowed, useTryPerform } from "../../../ui/view-hooks"
import { useRefusalText } from "../dialog-host/refusal-hooks"
import { PAGE_UPDATE } from "./page-update"

export interface PagePaneHostProps {
  page: Page
  pane: ComponentType<PageSettingsPaneProps>
}

export function PagePaneHost({ page, pane: Pane }: PagePaneHostProps) {
  const tryPerform = useTryPerform()
  const refusalText = useRefusalText()
  const update = useAllowed(PAGE_UPDATE.id, { page: page.id })
  return (
    <Pane
      page={page}
      disabled={!update.ok && update.permission !== NO_PERMISSION}
      refused={fields => refusalText(tryPerform(PAGE_UPDATE.id, { fields }, { page: page.id }), "probe")}
    />
  )
}
