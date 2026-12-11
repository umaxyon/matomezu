// ツリーの根の編集のダイアログ（根をダブルクリック・F2 で開く）: 根のキャプション・本文・本文を紙に描くかを、base の PagePaneHost で TreeRootFields に描く。
// どれも変えたらすぐ書くので、見出しの行には閉じるボタンだけを置く。認可ステップが page-update を止めていれば（ロックなど）どれも押せない
import { NO_PAGE } from "../../../plugin-api"
import { type DialogProps, NO_PERMISSION, useAllowed, useMessages, usePageById } from "../../../plugin-api/ui"
import { ActionButton, Dialog, Fields, PagePaneHost } from "../../base/ui"
import { kit } from "./kit"
import { TreeRootFields } from "./TreeRootFields"
import { PAGE_UPDATE } from "./write"

export function RootEditDialog({ args, onClose }: DialogProps<{ page: string }>) {
  const t = useMessages(kit)
  const page = usePageById(args.page)
  const update = useAllowed(PAGE_UPDATE, { page: args.page })
  if (page === NO_PAGE) return null
  return (
    <Dialog
      title={t("Edit root")}
      width={ROOT_EDIT_WIDTH}
      onClose={onClose}
      actions={<ActionButton onClick={onClose}>{t("Close")}</ActionButton>}
    >
      <Fields disabled={!update.ok && update.permission !== NO_PERMISSION}>
        <PagePaneHost page={page} pane={TreeRootFields} />
      </Fields>
    </Dialog>
  )
}

// ダイアログの幅（px）
const ROOT_EDIT_WIDTH = 420
