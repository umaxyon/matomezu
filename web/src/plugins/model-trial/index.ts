// モデル試験のプラグイン: 参加した AI が、自分のモデルで matomezu の作業の流れを行えるかを試し、点と、つまずいた所を残す。
// 進行中の試験のレコードが在る間、常駐がその参加者の呼び出しの記録を持つ（対象の定義の role）。レコードは AI に見せない
import { defineBuiltin } from "../../plugin-api/builtin"
import { TRIAL_END, TRIAL_START, TRIAL_STEP } from "./actions"
import { kit } from "./kit"
import { RESULT, TRIAL } from "./trial"

export const MODEL_TRIAL_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Model trial",
    description: "Try whether an AI's model can work with matomezu",
    subjects: [TRIAL, RESULT],
    actions: [TRIAL_START, TRIAL_STEP, TRIAL_END],
  }),
)

declare module "../../core/catalog" {
  interface SubjectTable {
    "@matomezu/model-trial:trial": typeof TRIAL
    "@matomezu/model-trial:result": typeof RESULT
  }
  interface ActionTable {
    "@matomezu/model-trial:trial-start": typeof TRIAL_START
    "@matomezu/model-trial:trial-step": typeof TRIAL_STEP
    "@matomezu/model-trial:trial-end": typeof TRIAL_END
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
