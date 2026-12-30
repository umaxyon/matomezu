// ストーリーの帯と最初のプロジェクトを作る案内にワークフローを置く
import { definePluginUi, defineWidget } from "../../plugin-api/ui"
import { defineMailActions } from "../base/ui"
import { WORKFLOW_PLUGIN } from "."
import { GitDialog, GitStep } from "./GitDialog"
import { kit } from "./kit"
import { FailureActions, WorkflowMailActions } from "./MailActions"
import { FAILURE, WORKFLOW_MAIL } from "./mail"
import { GIT_DIALOG, TRANSFER_DIALOG, WORKFLOW_TOOLS } from "./screen"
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
  slots: ["@matomezu/taskboard:first-project-steps", "@matomezu/taskboard:new-project-steps"],
  title: kit.message("Git"),
  view: GitStep,
})
const VIEW = defineWidget({
  id: kit.name("workflow"),
  slots: ["@matomezu/taskboard:workflow-view"],
  opens: [WORKFLOW_TOOLS],
  view: Workflow,
})
export const WORKFLOW_UI = definePluginUi(WORKFLOW_PLUGIN, {
  widgets: [BUTTON, STEP, VIEW, RECEIVED, FAILED],
  dialogViews: { [GIT_DIALOG.id]: GitDialog, [TRANSFER_DIALOG.id]: TransferDialog },
})
declare module "../../core/catalog" {
  interface SlotTable {
    // ワークフローの画面の見出しの行の、書き出すの左に並べるボタン（そのプロジェクトの id と、保存の答えを待つ間で押せないか、入力中の文を確かめてから go を行う leave を受け取る）
    "@matomezu/workflow:workflow-tools": { project: string; disabled: boolean; leave: (go: () => void) => void }
  }
  interface WidgetTable {
    "@matomezu/workflow:received-actions": typeof RECEIVED
    "@matomezu/workflow:failure-actions": typeof FAILED
    "@matomezu/workflow:story-map-button": typeof BUTTON
    "@matomezu/workflow:welcome-step": typeof STEP
    "@matomezu/workflow:workflow": typeof VIEW
  }
}
