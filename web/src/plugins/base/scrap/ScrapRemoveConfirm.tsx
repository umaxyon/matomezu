// スクラップをスクラップトレイから消す確かめ（スクラップルックの「スクラップを消す」と、書庫のツリー・書庫の検索の行の Delete が出す）。
// 消すと onDone、やめると onCancel（置いたスクラップは変わらない）
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useCatalog } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { Confirm } from "../dialog-host/Confirm"
import { kit } from "../kit"
import { refusalMessage } from "../utils/refusal"
import { SCRAP_REMOVE } from "./scrap"

export function ScrapRemoveConfirm({
  record,
  onDone,
  onCancel,
}: {
  record: string
  onDone: () => void
  onCancel: () => void
}) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const { perform, showToast } = useActions()
  const remove = () => {
    const done = perform(SCRAP_REMOVE.id, {}, { record })
    if (!done.ok) {
      showToast({ kind: "warn", message: refusalMessage(catalog, done, kit.message("Remove a scrap")) })
      onCancel()
    } else onDone()
  }
  return (
    <Confirm
      message={t("Remove this scrap from the tray?")}
      ok={t("Remove a scrap")}
      cancel={t("Cancel")}
      onOk={remove}
      onCancel={onCancel}
    />
  )
}

// 書庫の行の Delete が開くダイアログ: スクラップのレコード record を消す確かめだけを出す
export function ScrapRemoveDialog({ args, onClose }: DialogProps<{ record: string }>) {
  return <ScrapRemoveConfirm record={args.record} onDone={onClose} onCancel={onClose} />
}
