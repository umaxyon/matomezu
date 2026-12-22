// ストーリーの帯と最初のプロジェクトを作る案内にワークフローを置く
import { definePluginUi, defineWidget } from "../../plugin-api/ui"
import { WORKFLOW_PLUGIN } from "."
import { GitDialog, GitStep } from "./GitDialog"
import { kit } from "./kit"
import { GIT_DIALOG, TRANSFER_DIALOG } from "./screen"
import { TransferDialog } from "./TransferDialog"
import { Workflow, WorkflowButton } from "./Workflow"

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
  widgets: [BUTTON, STEP, VIEW],
  dialogViews: { [GIT_DIALOG.id]: GitDialog, [TRANSFER_DIALOG.id]: TransferDialog },
})
declare module "../../core/catalog" {
  interface WidgetTable {
    "@matomezu/workflow:story-map-button": typeof BUTTON
    "@matomezu/workflow:welcome-step": typeof STEP
    "@matomezu/workflow:workflow": typeof VIEW
  }
}
