// モデル試験のプラグイン: 参加した AI が、自分のモデルで matomezu の作業の流れを行えるかを試し、点と、つまずいた所を残す。
// 進行中の試験のレコードが在る間、常駐がその参加者の呼び出しの記録を持つ（対象の定義の role）。レコードは AI に見せない
import { defineBuiltin } from "../../plugin-api/builtin"
import { TRIAL_END, TRIAL_REPLY, TRIAL_START, TRIAL_STEP, WORKFLOW_STEP } from "./actions"
import { kit } from "./kit"
import { RUNNING } from "./running"
import { RESULT, TRIAL, WORKFLOW_RESULT } from "./trial"
import { TRIAL_VENUE_DIALOG } from "./venue-dialog"
import { WORKFLOW_TRIAL_DIALOG } from "./workflow-dialog"

export const MODEL_TRIAL_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Model trial",
    description: "Try whether an AI's model can work with matomezu",
    subjects: [TRIAL, RESULT, WORKFLOW_RESULT],
    actions: [TRIAL_START, TRIAL_STEP, TRIAL_REPLY, WORKFLOW_STEP, TRIAL_END],
    dialogs: [TRIAL_VENUE_DIALOG, WORKFLOW_TRIAL_DIALOG],
    pluginStates: [RUNNING],
  }),
)

declare module "../../core/catalog" {
  interface SubjectTable {
    "@matomezu/model-trial:trial": typeof TRIAL
    "@matomezu/model-trial:result": typeof RESULT
    "@matomezu/model-trial:workflow-result": typeof WORKFLOW_RESULT
  }
  interface ActionTable {
    "@matomezu/model-trial:trial-start": typeof TRIAL_START
    "@matomezu/model-trial:trial-step": typeof TRIAL_STEP
    "@matomezu/model-trial:trial-reply": typeof TRIAL_REPLY
    "@matomezu/model-trial:workflow-step": typeof WORKFLOW_STEP
    "@matomezu/model-trial:trial-end": typeof TRIAL_END
  }
  interface DialogTable {
    "@matomezu/model-trial:trial-venue": typeof TRIAL_VENUE_DIALOG
    "@matomezu/model-trial:workflow-trial": typeof WORKFLOW_TRIAL_DIALOG
  }
  interface PluginStateTable {
    "@matomezu/model-trial:running": typeof RUNNING
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
