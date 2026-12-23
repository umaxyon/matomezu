// モデル試験の見た目: 試験を進めるウィジェット（何も描かない）・試験会場のダイアログ・試験会場の入り口（ようこそのダイアログと、使い方のツアーの一覧）
import { definePluginUi, defineWidget } from "../../plugin-api/ui"
import { MODEL_TRIAL_PLUGIN } from "."
import { kit } from "./kit"
import { TrialRunner } from "./TrialRunner"
import { TrialVenueDialog } from "./TrialVenue"
import { VenueTourRow, VenueWelcome } from "./VenueEntry"
import { TRIAL_VENUE_DIALOG } from "./venue-dialog"

const TRIAL_RUNNER = defineWidget({ id: kit.name("trial-runner"), slots: ["root"], view: TrialRunner })

const VENUE_WELCOME = defineWidget({
  id: kit.name("venue-welcome"),
  slots: ["@matomezu/base:participant-welcome-extras"],
  view: VenueWelcome,
})

const VENUE_TOUR_ROW = defineWidget({
  id: kit.name("venue-tour-row"),
  slots: ["@matomezu/base:usage-tour-rows"],
  view: VenueTourRow,
})

export const MODEL_TRIAL_UI = definePluginUi(MODEL_TRIAL_PLUGIN, {
  dialogViews: { [TRIAL_VENUE_DIALOG.id]: TrialVenueDialog },
  widgets: [TRIAL_RUNNER, VENUE_WELCOME, VENUE_TOUR_ROW],
})

declare module "../../core/catalog" {
  interface WidgetTable {
    "@matomezu/model-trial:trial-runner": typeof TRIAL_RUNNER
    "@matomezu/model-trial:venue-welcome": typeof VENUE_WELCOME
    "@matomezu/model-trial:venue-tour-row": typeof VENUE_TOUR_ROW
  }
}
