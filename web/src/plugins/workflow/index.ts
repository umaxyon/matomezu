// ワークフローの設定とモデルの履歴、プロジェクトから開く画面
import { defineBuiltin } from "../../plugin-api/builtin"
import { ASSIGNMENT, SNAPSHOT } from "./assignment"
import { READ } from "./instructions"
import { kit } from "./kit"
import { MODELS, REMEMBER } from "./models"
import { CLOSE_AFTER_OK } from "./permission"
import { EDITS, GIT_DIALOG, TRANSFER_DIALOG } from "./screen"
import { SAVE, WORKFLOW } from "./settings"
import { DISTRIBUTED, IMPORT } from "./transfer"
export const WORKFLOW_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Workflow",
    description: "Workflow description",
    subjects: [WORKFLOW, MODELS, ASSIGNMENT],
    enums: [DISTRIBUTED],
    actions: [SAVE, READ, IMPORT],
    followSteps: [REMEMBER, SNAPSHOT],
    permissions: [CLOSE_AFTER_OK],
    pluginStates: [EDITS],
    dialogs: [GIT_DIALOG, TRANSFER_DIALOG],
  }),
)
declare module "../../core/catalog" {
  interface SubjectTable {
    "@matomezu/workflow:assignment": typeof ASSIGNMENT
    "@matomezu/workflow:workflow": typeof WORKFLOW
    "@matomezu/workflow:models": typeof MODELS
  }
  interface EnumTable {
    "@matomezu/workflow:settings": typeof DISTRIBUTED
  }
  interface ActionTable {
    "@matomezu/workflow:import": typeof IMPORT
    "@matomezu/workflow:read": typeof READ
    "@matomezu/workflow:save": typeof SAVE
  }
  interface PluginStateTable {
    "@matomezu/workflow:edits": typeof EDITS
  }
  interface PermissionTable {
    "@matomezu/workflow:close-after-ok": typeof CLOSE_AFTER_OK
  }
  interface DialogTable {
    "@matomezu/workflow:transfer": typeof TRANSFER_DIALOG
    "@matomezu/workflow:git": typeof GIT_DIALOG
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
