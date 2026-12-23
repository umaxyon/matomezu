// ワークフローの試験のダイアログの定義: 渡したプロジェクトの文を試す
import { kit } from "./kit"

export interface WorkflowTrialArgs {
  readonly project: string
}

export const WORKFLOW_TRIAL_DIALOG = kit.defineDialogWith<WorkflowTrialArgs>()({
  id: "workflow-trial",
  title: "Workflow trial",
  content: a => ({ kind: "@matomezu/taskboard:project", id: a.project }),
})
