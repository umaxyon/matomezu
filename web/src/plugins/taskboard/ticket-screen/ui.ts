// チケットスクリーンを描くウィジェット。チケットスクリーンの定義（index.ts の TICKET_SCREEN）の id と同じ名前のスロットに置く。
// チケットで問うた問い（サブミットしたもの）の開き方: チケットスクリーンでチケットを開き、右の枠にその問いを出す
import { defineWidget, useSetPluginState } from "../../../plugin-api/ui"
import { type AskedPlace, type AskedRef, defineQuestionOpener, type RecordOpened } from "../../base/ui"
import { kit } from "../kit"
import { TICKET } from "../ticket"
import { SHEET_TO_OPEN, TICKET_SCREEN } from "."
import { TicketScreen } from "./TicketScreen"
import { useOpenTicket } from "./useOpenTicket"

export const TICKET_SCREEN_VIEW = defineWidget({
  id: kit.name("ticket-screen-view"),
  slots: [TICKET_SCREEN.id],
  view: TicketScreen,
})

// チケットを開き、問いを右に出してほしいと書く。下に開いてほしいと言われたら、押した所のスクリーンの下に分けて開く（開き方を選ばせるときは、選んだときに書く。選ばずにやめたら書かない）
const useOpenAsked = () => {
  const opener = useOpenTicket()
  const askSheet = useSetPluginState(kit, SHEET_TO_OPEN)
  return (asked: AskedRef, place: AskedPlace): RecordOpened => {
    const ticket = asked.work.id
    const ask = () => askSheet({ ticket, sheet: asked.sheet })
    if (place === "below") {
      opener.below(ticket)
      ask()
      return "opened"
    }
    const opened = opener.hit(ticket)
    if (opened !== "opened")
      return opened.map(c => ({
        ...c,
        onPick: () => {
          ask()
          c.onPick()
        },
      }))
    ask()
    return opened
  }
}

export const TICKET_QUESTION_OPENER = defineQuestionOpener({
  id: kit.name("ticket-question-opener"),
  kind: TICKET.id,
  useOpen: useOpenAsked,
})
