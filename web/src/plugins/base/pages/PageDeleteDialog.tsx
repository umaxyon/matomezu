// ページを消す前に確かめるダイアログ: ページ一覧の右クリックのメニューから開く。確定すると page-remove でページを中身ごと消す。断られたら開いたままにする
import { NO_PAGE } from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useAllowed, usePageById, usePerform } from "../../../ui/view-hooks"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { EmojiText } from "../text/EmojiText"
import { PAGE_REMOVE } from "./page-remove"

export function PageDeleteDialog({ args, onClose }: DialogProps<{ page: string }>) {
  const t = useMessages(kit)
  const page = usePageById(args.page)
  const removable = useAllowed(PAGE_REMOVE.id, { page: args.page }).ok
  const perform = usePerform()
  if (page === NO_PAGE) return null
  return (
    <Dialog
      title={t("Delete page")}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton
            danger
            disabled={!removable}
            onClick={() => {
              if (perform(PAGE_REMOVE.id, { page: page.id }).ok) onClose()
            }}
          >
            {t("Delete")}
          </ActionButton>
        </>
      }
    >
      <p>
        <EmojiText text={page.title} />: {t("The page and its contents will be deleted")}
      </p>
    </Dialog>
  )
}
