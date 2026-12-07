// 待ち催促の見た目のウィジェット: 待ち催促の郵便の、郵便箱の選んだ郵便の下の行（スロット mail-actions）
import { kit } from "../kit"
import { defineMailActions } from "../mail/ui"
import { WAIT_NUDGE_MAIL } from "./mail"
import { WaitNudgeActions } from "./WaitNudgeActions"

export const WAIT_NUDGE_ACTIONS = defineMailActions({
  id: kit.name("wait-nudge-actions"),
  mail: WAIT_NUDGE_MAIL.id,
  view: WaitNudgeActions,
})
