// クローズリクエストと、答えを待つ郵便の知らせ（参加者リストの行の封筒）の文言
import { defineMessages } from "../../../core/i18n/messages"

export const CLOSE_REQUEST_MESSAGES = defineMessages({
  "Close request": { en: "Close request", ja: "クローズリクエスト" },
  "Mail close request": { en: "Close request mail", ja: "クローズリクエスト郵便" },
  "Ask to close the current work": { en: "Ask to close the current work", ja: "今の作業を閉じてよいか尋ねる" },
  "Withdraw a close request": { en: "Withdraw a close request", ja: "クローズリクエストを取り下げる" },
  "Close OK": { en: "Close OK", ja: "閉じてOK" },
  "Could not close": { en: "Could not close it", ja: "閉じられませんでした" },
  "Close request asking": { en: "Asking", ja: "確認待ち" },
  "Close request closed": { en: "Closed", ja: "閉じた" },
  "Close request withdrawn": { en: "Withdrawn", ja: "取り下げ" },
})
