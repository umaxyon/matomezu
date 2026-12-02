// 送信トレイの文言
import { defineMessages } from "../../../core/i18n/messages"

export const OUTBOX_MESSAGES = defineMessages({
  Outbox: { en: "Outbox", ja: "送信トレイ" },
  "No notes": { en: "No notes or marks", ja: "伝言もマークもありません" },
  Read: { en: "Read", ja: "既読" },
  // 一覧の行の「取消」（Withdraw.tsx）
  "Withdraw?": { en: "Withdraw?", ja: "取り消しますか？" },
  Keep: { en: "Keep", ja: "やめる" },
  Withdraw: { en: "Withdraw", ja: "取消" },
  "Withdraw {name}": { en: "Withdraw {name}", ja: "{name}を取り消す" },
})
