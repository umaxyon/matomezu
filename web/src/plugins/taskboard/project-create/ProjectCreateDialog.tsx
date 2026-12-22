// プロジェクトを作るダイアログ: プロジェクトを作る入力（useProjectCreate）と［キャンセル］［作る］。作れたら閉じる
import type { DialogProps } from "../../../plugin-api/ui"
import { useActions, useMessages, useUiCatalog } from "../../../plugin-api/ui"
import { ActionButton, Dialog } from "../../base/ui"
import { kit } from "../kit"
import { useProjectCreate } from "./useProjectCreate"

export function ProjectCreateDialog({ onClose }: DialogProps) {
  const t = useMessages(kit)
  const { openDialog } = useActions()
  const { dialogViews } = useUiCatalog()
  const create = useProjectCreate(({ project }) => {
    onClose()
    const git = "@matomezu/workflow:git"
    if (dialogViews.has(git)) openDialog(git, { project, creating: true })
  })
  return (
    <Dialog
      title={t("Make a project")}
      width={420}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={create.form} primary disabled={!create.ready}>
            {t("Make")}
          </ActionButton>
        </>
      }
    >
      {create.view}
    </Dialog>
  )
}
