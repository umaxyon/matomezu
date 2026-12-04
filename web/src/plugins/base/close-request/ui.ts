// クローズリクエストの見た目のウィジェット: クローズリクエスト郵便の、郵便箱の選んだ郵便の下の行（スロット mail-actions）と、受信トレイの行の印（スロット mail-mark）
import { kit } from "../kit"
import { defineMailActions, defineMailMark } from "../mail/ui"
import { CLOSE_REQUEST_MAIL } from "."
import { CloseRequestActions } from "./CloseRequestActions"
import { CloseRequestMark } from "./CloseRequestMark"

export const CLOSE_REQUEST_ACTIONS = defineMailActions({
  id: kit.name("close-request-actions"),
  mail: CLOSE_REQUEST_MAIL.id,
  view: CloseRequestActions,
})

export const CLOSE_REQUEST_MARK = defineMailMark({
  id: kit.name("close-request-mark"),
  mail: CLOSE_REQUEST_MAIL.id,
  view: CloseRequestMark,
})
