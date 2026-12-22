// ストーリーの帯と最初のプロジェクトを作る案内にワークフローを置く
import { definePluginUi, defineWidget } from "../../plugin-api/ui"
import { defineMailActions } from "../base/ui"
import { WORKFLOW_PLUGIN } from "."
import { GitDialog, GitStep } from "./GitDialog"
import { kit } from "./kit"
import { FailureActions, WorkflowMailActions } from "./MailActions"
import { FAILURE, WORKFLOW_MAIL } from "./mail"
import { GIT_DIALOG, TRANSFER_DIALOG } from "./screen"
import { TransferDialog } from "./TransferDialog"
import { Workflow, WorkflowButton } from "./Workflow"

const RECEIVED = defineMailActions({
  id: kit.name("received-actions"),
  mail: WORKFLOW_MAIL.id,
  view: WorkflowMailActions,
})
const FAILED = defineMailActions({ id: kit.name("failure-actions"), mail: FAILURE.id, view: FailureActions })
const BUTTON = defineWidget({
  id: kit.name("story-map-button"),
  slots: ["@matomezu/taskboard:story-map-footer"],
  view: WorkflowButton,
})
const STEP = defineWidget({
  id: kit.name("welcome-step"),
  slots: ["@matomezu/taskboard:first-project-steps"],
  title: kit.message("Git"),
  view: GitStep,
})
const VIEW = defineWidget({ id: kit.name("workflow"), slots: ["@matomezu/taskboard:workflow-view"], view: Workflow })
export const WORKFLOW_UI = definePluginUi(WORKFLOW_PLUGIN, {
  widgets: [BUTTON, STEP, VIEW, RECEIVED, FAILED],
  dialogViews: { [GIT_DIALOG.id]: GitDialog, [TRANSFER_DIALOG.id]: TransferDialog },
})
declare module "../../core/catalog" {
  interface WidgetTable {
    "@matomezu/workflow:received-actions": typeof RECEIVED
    "@matomezu/workflow:failure-actions": typeof FAILED
    "@matomezu/workflow:story-map-button": typeof BUTTON
    "@matomezu/workflow:welcome-step": typeof STEP
    "@matomezu/workflow:workflow": typeof VIEW
  }
}
