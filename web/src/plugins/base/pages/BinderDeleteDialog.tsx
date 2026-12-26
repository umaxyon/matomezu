// バインダを消す前に確かめるダイアログ: ページタブのバインダの右クリックのメニューから開く。消す（アクション binder-remove）と中のページごと消えるので、押す前に知らせる（戻せないタイプのバインダなら、元に戻せないとも添える）。断られたら開いたままにする

import { findBinder, NO_BINDER } from "../../../core/book"
import { NO_BOOK } from "../../../store/commands/def"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useCatalog } from "../../../ui/store-context"
import { useAllowedOn, useBook, usePerform } from "../../../ui/view-hooks"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useIrreversibleNote } from "../library/useIrreversibleNote"
import { EmojiText } from "../text/EmojiText"
import { BINDER_REMOVE } from "./binders"
import type { BinderSettingsArgs } from "./commands"

export function BinderDeleteDialog({ args, onClose }: DialogProps<BinderSettingsArgs>) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const book = useBook()
  const binder = book === NO_BOOK ? NO_BINDER : findBinder(book, args.binder)
  const type = binder !== NO_BINDER ? catalog.pageTypes.get(binder.pageType) : undefined
  const removable = useAllowedOn(
    BINDER_REMOVE.id,
    { binder: args.binder },
    book === NO_BOOK ? undefined : { book: book.id },
  ).ok
  const perform = usePerform()
  const irreversible = useIrreversibleNote(args.binder)
  if (binder === NO_BINDER || !type) return null
  return (
    <Dialog
      title={t("Delete {type}", { type: t(type.title) })}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton
            danger
            disabled={!removable}
            onClick={() => {
              if (perform(BINDER_REMOVE.id, { binder: binder.id }).ok) onClose()
            }}
          >
            {t("Delete")}
          </ActionButton>
        </>
      }
    >
      <p>
        <EmojiText text={binder.title} />: {t("The {type} and its pages will be deleted", { type: t(type.title) })}
      </p>
      {irreversible && <p>{irreversible}</p>}
    </Dialog>
  )
}
