// ワークフローの設定とモデルの履歴、プロジェクトから開く画面
import { defineBuiltin } from "../../plugin-api/builtin"
import {
  ASSIGNMENT,
  DELIVERY_REVIEW,
  END_REVIEW,
  INITIAL_REVIEW,
  KEEP_REVIEW,
  REVIEW_ANSWERED,
  REVIEW_OPENED,
  SNAPSHOT,
} from "./assignment"
import { READ } from "./instructions"
import { kit } from "./kit"
import { FAILURE, RECEIVE, SEND, UNDELIVERED, WORKFLOW_MAIL } from "./mail"
import { MODELS, REMEMBER } from "./models"
import { CLOSE_AFTER_OK } from "./permission"
import { SAVE } from "./save"
import { EDITS, GIT_DIALOG, TRANSFER_DIALOG } from "./screen"
import { WORKFLOW } from "./settings"
import { ATTACHMENT, COPY, DISTRIBUTED, IMPORT } from "./transfer"
export const WORKFLOW_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Workflow",
    description: "Workflow description",
    subjects: [WORKFLOW, MODELS, ASSIGNMENT, DELIVERY_REVIEW, ATTACHMENT],
    enums: [DISTRIBUTED],
    mails: [WORKFLOW_MAIL, FAILURE],
    actions: [SAVE, READ, IMPORT, COPY, SEND, RECEIVE, UNDELIVERED],
    followSteps: [REMEMBER, SNAPSHOT, KEEP_REVIEW, END_REVIEW, INITIAL_REVIEW, REVIEW_OPENED, REVIEW_ANSWERED],
    permissions: [CLOSE_AFTER_OK],
    pluginStates: [EDITS],
    dialogs: [GIT_DIALOG, TRANSFER_DIALOG],
  }),
)
declare module "../../core/catalog" {
  interface SubjectTable {
    "@matomezu/workflow:attachment": typeof ATTACHMENT
    "@matomezu/workflow:delivery-review": typeof DELIVERY_REVIEW
    "@matomezu/workflow:assignment": typeof ASSIGNMENT
    "@matomezu/workflow:workflow": typeof WORKFLOW
    "@matomezu/workflow:models": typeof MODELS
  }
  interface EnumTable {
    "@matomezu/workflow:settings": typeof DISTRIBUTED
  }
  interface MailTable {
    "@matomezu/workflow:workflow-mail": typeof WORKFLOW_MAIL
    "@matomezu/workflow:failure": typeof FAILURE
  }
  interface ActionTable {
    "@matomezu/workflow:workflow-send": typeof SEND
    "@matomezu/workflow:workflow-receive": typeof RECEIVE
    "@matomezu/workflow:workflow-undelivered": typeof UNDELIVERED
    "@matomezu/workflow:workflow-import": typeof IMPORT
    "@matomezu/workflow:workflow-copy": typeof COPY
    "@matomezu/workflow:workflow-read": typeof READ
    "@matomezu/workflow:workflow-save": typeof SAVE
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
