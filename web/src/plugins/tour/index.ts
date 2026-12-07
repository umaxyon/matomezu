// ツアーのプラグイン: AI が利用者にツアー（スポットの並び）を郵便で送る。見せるのは base のツアー（tour-run）で、ここはツアー郵便と、その送る・取り下げる・終えるアクション
import { defineBuiltin } from "../../plugin-api/builtin"
import { TOUR_OFFER, TOUR_REPORT, TOUR_WITHDRAW } from "./actions"
import { kit } from "./kit"
import { TOUR_MAIL } from "./mail"

export const TOUR_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Tour",
    description: "Tours an AI sends to the user by mail",
    actions: [TOUR_OFFER, TOUR_WITHDRAW, TOUR_REPORT],
    mails: [TOUR_MAIL],
  }),
)

declare module "../../core/catalog" {
  interface ActionTable {
    "@matomezu/tour:tour-offer": typeof TOUR_OFFER
    "@matomezu/tour:tour-withdraw": typeof TOUR_WITHDRAW
    "@matomezu/tour:tour-report": typeof TOUR_REPORT
  }
  interface MailTable {
    "@matomezu/tour:tour": typeof TOUR_MAIL
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
