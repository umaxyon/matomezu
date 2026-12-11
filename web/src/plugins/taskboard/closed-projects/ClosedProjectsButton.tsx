// 書庫のゴミ箱の帯（base のスロット trash-tools）に置く［閉じたプロジェクト（N）］。押すと閉じたプロジェクトの一覧のダイアログを開く。
// プロジェクトを消せない窓（ビジターの窓など）には出さない
import { PROBE_ARG, useActions, useAllowedOn, useMessages, useRecords } from "../../../plugin-api/ui"
import { ActionButton } from "../../base/ui"
import { kit } from "../kit"
import { PROJECT, PROJECT_REMOVE } from "../project"
import { CLOSED_PROJECTS_DIALOG } from "./dialog"

export function ClosedProjectsButton() {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const closed = useRecords(PROJECT.id, { where: [{ key: "closed", eq: 1 }] })
  const removing = useAllowedOn(PROJECT_REMOVE.id, {}, { record: PROBE_ARG })
  if (!removing.ok && removing.hidden) return null
  return (
    <ActionButton onClick={() => openDialog(CLOSED_PROJECTS_DIALOG.id)}>
      {t("Closed projects ({count})", { count: `${closed.length}` })}
    </ActionButton>
  )
}
