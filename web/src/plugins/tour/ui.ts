// ツアーのプラグインの見た目: ツアー郵便の、郵便箱の画面の［ツアーで見る］
import { definePluginUi } from "../../plugin-api/ui"
import { defineMailActions } from "../base/ui"
import { TOUR_PLUGIN } from "."
import { kit } from "./kit"
import { TOUR_MAIL } from "./mail"
import { TourMailActions } from "./TourMailActions"

const TOUR_MAIL_ACTIONS = defineMailActions({
  id: kit.name("tour-mail-actions"),
  mail: TOUR_MAIL.id,
  place: true,
  view: TourMailActions,
})

export const TOUR_UI = definePluginUi(TOUR_PLUGIN, { widgets: [TOUR_MAIL_ACTIONS] })

declare module "../../core/catalog" {
  interface WidgetTable {
    "@matomezu/tour:tour-mail-actions": typeof TOUR_MAIL_ACTIONS
  }
}
