// モデル試験の見た目: 試験を進めるウィジェット（何も描かない）・試験会場のダイアログ・試験会場の入り口（ヘルプセンターの行）・ワークフローの試験のダイアログと、ワークフローの画面のそのボタン
import { definePluginUi, defineWidget } from "../../plugin-api/ui"
import { defineMailActions, defineMailMark } from "../base/ui"
import { MODEL_TRIAL_PLUGIN } from "."
import { kit } from "./kit"
import { REQUEST_MAIL } from "./request-mail"
import { TrialAllowDialog, TrialAllowsDialog } from "./TrialAllows"
import { TrialRequestActions, TrialRequestMark } from "./TrialRequestMail"
import { TrialRunner } from "./TrialRunner"
import { TrialVenueDialog } from "./TrialVenue"
import { VenueTourRow } from "./VenueEntry"
import { TRIAL_ALLOW_DIALOG, TRIAL_ALLOWS_DIALOG, TRIAL_VENUE_DIALOG } from "./venue-dialog"
import { WorkflowTrialButton, WorkflowTrialDialog } from "./WorkflowTrial"
import { WORKFLOW_TRIAL_DIALOG } from "./workflow-dialog"

const TRIAL_RUNNER = defineWidget({ id: kit.name("trial-runner"), slots: ["root"], view: TrialRunner })

const VENUE_TOUR_ROW = defineWidget({
  id: kit.name("venue-tour-row"),
  slots: ["@matomezu/base:usage-tour-rows"],
  view: VenueTourRow,
})

const WORKFLOW_BUTTON = defineWidget({
  id: kit.name("workflow-trial-button"),
  slots: ["@matomezu/workflow:workflow-tools"],
  view: WorkflowTrialButton,
})

const REQUEST_ACTIONS = defineMailActions({
  id: kit.name("trial-request-mail-actions"),
  mail: REQUEST_MAIL.id,
  view: TrialRequestActions,
})

const REQUEST_MARK = defineMailMark({
  id: kit.name("trial-request-mail-mark"),
  mail: REQUEST_MAIL.id,
  view: TrialRequestMark,
})

export const MODEL_TRIAL_UI = definePluginUi(MODEL_TRIAL_PLUGIN, {
  dialogViews: {
    [TRIAL_VENUE_DIALOG.id]: TrialVenueDialog,
    [TRIAL_ALLOWS_DIALOG.id]: TrialAllowsDialog,
    [TRIAL_ALLOW_DIALOG.id]: TrialAllowDialog,
    [WORKFLOW_TRIAL_DIALOG.id]: WorkflowTrialDialog,
  },
  widgets: [TRIAL_RUNNER, VENUE_TOUR_ROW, WORKFLOW_BUTTON, REQUEST_ACTIONS, REQUEST_MARK],
})

declare module "../../core/catalog" {
  interface WidgetTable {
    "@matomezu/model-trial:trial-runner": typeof TRIAL_RUNNER
    "@matomezu/model-trial:venue-tour-row": typeof VENUE_TOUR_ROW
    "@matomezu/model-trial:workflow-trial-button": typeof WORKFLOW_BUTTON
    "@matomezu/model-trial:trial-request-mail-actions": typeof REQUEST_ACTIONS
    "@matomezu/model-trial:trial-request-mail-mark": typeof REQUEST_MARK
  }
}
