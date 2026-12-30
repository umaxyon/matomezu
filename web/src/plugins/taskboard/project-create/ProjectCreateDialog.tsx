// プロジェクトを作るダイアログ: プロジェクト作成ステッパー（段はスロット new-project-steps）。作る前は［キャンセル］でやめられ、作ったあとは段が完了まで閉じさせない
import type { DialogProps } from "../../../plugin-api/ui"
import { useMessages } from "../../../plugin-api/ui"
import { ActionButton, Dialog } from "../../base/ui"
import { kit } from "../kit"
import { NEW_PROJECT_STEPS } from "."
import styles from "./ProjectCreate.module.css"
import { ProjectStepper } from "./ProjectStepper"

export function ProjectCreateDialog({ onClose }: DialogProps) {
  const t = useMessages(kit)
  return (
    <Dialog title={t("Make a project")} width={360} maxWidth={720} headless onClose={onClose}>
      <h2 className={styles.dialogTitle}>{t("Make a project")}</h2>
      <ProjectStepper
        steps={NEW_PROJECT_STEPS}
        stepProps={{}}
        make={{ hold: () => false, buttons: () => <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton> }}
        doneButtons={
          <ActionButton primary onClick={onClose}>
            {t("Close")}
          </ActionButton>
        }
      />
    </Dialog>
  )
}
