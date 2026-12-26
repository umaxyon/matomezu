// モデル試験のプラグイン: 参加した AI が、自分のモデルで matomezu の作業の流れを行えるかを試し、点と、つまずいた所を残す。
// 進行中の試験のレコードが在る間、常駐がその参加者の呼び出しの記録を持つ（対象の定義の role）。進行中の試験は AI に見せず、結果は見せる
import { defineBuiltin } from "../../plugin-api/builtin"
import { TRIAL_END, TRIAL_REPLY, TRIAL_START, TRIAL_STEP, WORKFLOW_STEP } from "./actions"
import { kit } from "./kit"
import { ALLOW, ARRIVED, REQUEST } from "./request"
import {
  ALLOW_SET,
  ARRIVED_RECEIVE,
  ARRIVED_RETURN,
  ARRIVED_UNDELIVERED,
  TRIAL_REQUEST_ASK,
  TRIAL_REQUEST_DECLINE,
  TRIAL_REQUEST_GIVE_UP,
  TRIAL_REQUEST_RETURNED,
  TRIAL_REQUEST_SEND,
  TRIAL_REQUEST_UNDELIVERED,
} from "./request-actions"
import { FOLLOW_HOST_REFUSED, FOLLOW_MAIL_GONE, FOLLOW_REQUEST_TOLD } from "./request-follow"
import { REQUEST_MAIL } from "./request-mail"
import { RESULT, WORKFLOW_RESULT } from "./results"
import { RUNNING } from "./running"
import { TRIAL } from "./trial"
import { TRIAL_ALLOW_DIALOG, TRIAL_ALLOWS_DIALOG, TRIAL_VENUE_DIALOG } from "./venue-dialog"
import { WORKFLOW_TRIAL_DIALOG } from "./workflow-dialog"

export const MODEL_TRIAL_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Model trial",
    description: "Try whether an AI's model can work with matomezu",
    subjects: [TRIAL, RESULT, WORKFLOW_RESULT, REQUEST, ARRIVED, ALLOW],
    actions: [
      TRIAL_START,
      TRIAL_STEP,
      TRIAL_REPLY,
      WORKFLOW_STEP,
      TRIAL_END,
      TRIAL_REQUEST_ASK,
      TRIAL_REQUEST_DECLINE,
      TRIAL_REQUEST_GIVE_UP,
      TRIAL_REQUEST_SEND,
      TRIAL_REQUEST_UNDELIVERED,
      TRIAL_REQUEST_RETURNED,
      ARRIVED_RECEIVE,
      ARRIVED_RETURN,
      ARRIVED_UNDELIVERED,
      ALLOW_SET,
    ],
    mails: [REQUEST_MAIL],
    followSteps: [FOLLOW_REQUEST_TOLD, FOLLOW_MAIL_GONE, FOLLOW_HOST_REFUSED],
    dialogs: [TRIAL_VENUE_DIALOG, TRIAL_ALLOWS_DIALOG, TRIAL_ALLOW_DIALOG, WORKFLOW_TRIAL_DIALOG],
    pluginStates: [RUNNING],
  }),
)

declare module "../../core/catalog" {
  interface SubjectTable {
    "@matomezu/model-trial:trial": typeof TRIAL
    "@matomezu/model-trial:result": typeof RESULT
    "@matomezu/model-trial:workflow-result": typeof WORKFLOW_RESULT
    "@matomezu/model-trial:trial-request": typeof REQUEST
    "@matomezu/model-trial:arrived-trial": typeof ARRIVED
    "@matomezu/model-trial:trial-allow": typeof ALLOW
  }
  interface ActionTable {
    "@matomezu/model-trial:trial-start": typeof TRIAL_START
    "@matomezu/model-trial:trial-step": typeof TRIAL_STEP
    "@matomezu/model-trial:trial-reply": typeof TRIAL_REPLY
    "@matomezu/model-trial:workflow-step": typeof WORKFLOW_STEP
    "@matomezu/model-trial:trial-end": typeof TRIAL_END
    "@matomezu/model-trial:trial-request-ask": typeof TRIAL_REQUEST_ASK
    "@matomezu/model-trial:trial-request-decline": typeof TRIAL_REQUEST_DECLINE
    "@matomezu/model-trial:trial-request-give-up": typeof TRIAL_REQUEST_GIVE_UP
    "@matomezu/model-trial:trial-request-send": typeof TRIAL_REQUEST_SEND
    "@matomezu/model-trial:trial-request-undelivered": typeof TRIAL_REQUEST_UNDELIVERED
    "@matomezu/model-trial:trial-request-returned": typeof TRIAL_REQUEST_RETURNED
    "@matomezu/model-trial:arrived-trial-receive": typeof ARRIVED_RECEIVE
    "@matomezu/model-trial:arrived-trial-return": typeof ARRIVED_RETURN
    "@matomezu/model-trial:arrived-trial-undelivered": typeof ARRIVED_UNDELIVERED
    "@matomezu/model-trial:trial-allow-set": typeof ALLOW_SET
  }
  interface MailTable {
    "@matomezu/model-trial:trial-request-mail": typeof REQUEST_MAIL
  }
  interface DialogTable {
    "@matomezu/model-trial:trial-venue": typeof TRIAL_VENUE_DIALOG
    "@matomezu/model-trial:trial-allows": typeof TRIAL_ALLOWS_DIALOG
    "@matomezu/model-trial:allow-trials": typeof TRIAL_ALLOW_DIALOG
    "@matomezu/model-trial:workflow-trial": typeof WORKFLOW_TRIAL_DIALOG
  }
  interface PluginStateTable {
    "@matomezu/model-trial:running": typeof RUNNING
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
