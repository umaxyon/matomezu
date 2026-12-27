// ワークフローの画面。図と、選んだ場面の編集を並べ、保存の前に確かめる。
import { useState } from "react"
import { useCommand, useMessages } from "../../plugin-api/ui"
import { BarButton, Confirm } from "../base/ui"
import { kit } from "./kit"
import { SceneEditor } from "./SceneEditor"
import { useModels } from "./use-workflow"
import { useWorkflowEdit } from "./use-workflow-edit"
import styles from "./Workflow.module.css"
import { WorkflowMap } from "./WorkflowMap"

export function WorkflowButton({ project }: { project: string }) {
  const open = useCommand("@matomezu/taskboard:workflow-show")
  const t = useMessages(kit)
  return <BarButton onClick={() => open.run({ project })}>{t("Workflow")}</BarButton>
}

export function Workflow({
  project,
  registerLeave,
  onSaving,
}: {
  project: string
  registerLeave: (leave: (go: () => void) => void) => () => void
  onSaving: (saving: boolean) => void
}) {
  const t = useMessages(kit)
  const models = useModels()
  const { shared, edit, put, save, ...editor } = useWorkflowEdit(project, registerLeave, onSaving)
  const { local, now, allowed, saving, leave } = editor
  const [confirming, setConfirming] = useState(false)
  return (
    <div className={styles.screen} aria-busy={saving}>
      <WorkflowMap {...{ project, local, shared, edit, now, allowed, saving, put, leave }} />
      {confirming && (
        <Confirm
          message={t("Save workflow")}
          detail={[t("Save timing"), t("Next read"), t("Sent requests")]}
          ok={t("Save")}
          cancel={t("Cancel")}
          onCancel={() => setConfirming(false)}
          onOk={() => {
            setConfirming(false)
            void save()
          }}
        />
      )}
      {edit && <SceneEditor {...editor} models={models} onSave={() => setConfirming(true)} />}
    </div>
  )
}
