// クローズリクエストと、答えを待つ郵便の知らせ（参加者リストの行の封筒）の文言
import { defineMessages } from "../../../core/i18n/messages"

export const CLOSE_REQUEST_MESSAGES = defineMessages({
  "Ask to close the work of a tour": { en: "Ask to close the work of a tour", ja: "ツアーの作業を閉じてよいか尋ねる" },
  "Tour close request": { en: "The study session is ready", ja: "勉強会の準備ができました" },
  "Tour close request body": {
    en: "I put the plan together, to meet as you answered.",
    ja: "答えてもらった集まり方で、予定をまとめました。",
  },
  "Close request": { en: "Close request", ja: "クローズリクエスト" },
  "Mail close request": { en: "Close request mail", ja: "クローズリクエスト郵便" },
  "Ask to close the current work": { en: "Ask to close the current work", ja: "今の作業を閉じてよいか尋ねる" },
  "Withdraw a close request": { en: "Withdraw a close request", ja: "クローズリクエストを取り下げる" },
  "No changes to deliver": { en: "No changes to deliver", ja: "変更なし" },
  "Already delivered": { en: "Already delivered", ja: "取り込み済み" },
  "Close OK": { en: "Close OK", ja: "閉じてOK" },
  "Could not close": { en: "Could not close it", ja: "閉じられませんでした" },
  "Close request asking": { en: "Asking", ja: "確認待ち" },
  "Close request closed": { en: "Closed", ja: "閉じた" },
  "Close request withdrawn": { en: "Withdrawn", ja: "取り下げ" },
  "OK a close request": { en: "OK a close request", ja: "クローズリクエストに OK する" },
  "Ask for changes on a close request": {
    en: "Ask for changes on a close request",
    ja: "クローズリクエストに直しを頼む",
  },
  "OK ai-closes": { en: "Deliver, complete and OK", ja: "取り込んで完了にして OK" },
  "OK ask-again": { en: "Deliver, then ask again, OK", ja: "取り込んでからもう一度確認して OK" },
  "Ask for changes": { en: "Ask for changes", ja: "直しを頼む" },
  "Changes to ask": { en: "Changes to ask for", ja: "直してほしい事" },
  "Send revise": { en: "Send", ja: "送る" },
  "Cancel revise": { en: "Cancel", ja: "キャンセル" },
  "Revise note": {
    en: "When sent, this close request is withdrawn, and the AI asks again after making the changes",
    ja: "送ると、この確認は取り下げになり、AI が直してからもう一度確認を出す",
  },
  "Could not send": { en: "Could not send it", ja: "送れませんでした" },
  "Report checked": { en: "Checked", ja: "確かめた事" },
  "Report unchecked": { en: "Not checked", ja: "確かめていない事" },
  "Report none": { en: "None", ja: "なし" },
  "Close request okayed": { en: "OK", ja: "OK" },
  "Okayed ai-closes": {
    en: "The AI delivers it and completes it when done",
    ja: "AI が取り込み、終わったら完了にします",
  },
  "Okayed ask-again": {
    en: "The AI delivers it and asks again when done",
    ja: "AI が取り込み、終わったらもう一度確認を出します",
  },
  "Could not deliver: {reason}": { en: "Could not deliver: {reason}", ja: "取り込めませんでした: {reason}" },
  "Asked for changes: {text}": { en: "Asked for changes: {text}", ja: "直しを頼みました: {text}" },
})
