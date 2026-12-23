// モデル試験の見た目: 試験の進行係（何も描かない）
import { definePluginUi, defineWidget } from "../../plugin-api/ui"
import { MODEL_TRIAL_PLUGIN } from "."
import { kit } from "./kit"
import { TrialRunner } from "./TrialRunner"

const TRIAL_RUNNER = defineWidget({ id: kit.name("trial-runner"), slots: ["root"], view: TrialRunner })

export const MODEL_TRIAL_UI = definePluginUi(MODEL_TRIAL_PLUGIN, { widgets: [TRIAL_RUNNER] })

declare module "../../core/catalog" {
  interface WidgetTable {
    "@matomezu/model-trial:trial-runner": typeof TRIAL_RUNNER
  }
}
