// 経った時間（「〜前」）と、同じ名前で断られた原因と、領域の最大化のボタン（MaxButton.tsx）と、中身を待つ面（LoadingArea.tsx）の文言。
// utils の部品は、base の定義の関数の組（kit）を読まずに、文言だけの組 UTILS_TEXT で引く
import { defineMessages } from "../../../core/i18n/messages"
import { pluginMessages } from "../../../store/kit"
import { joinMessages } from "./join-messages"
import { BASE_ID } from "./plugin-id"

const ELAPSED_MESSAGES = defineMessages({
  "Just now": { en: "Just now", ja: "たった今" },
  "The name is taken": { en: "The name is taken", ja: "同じ名前があります" },
  "Enter a name": { en: "Enter a name", ja: "名前を入れてください" },
  "{n} min ago": { en: "{n} min ago", ja: "{n} 分前" },
  "{n} h ago": { en: "{n} h ago", ja: "{n} 時間前" },
  Yesterday: { en: "Yesterday", ja: "昨日" },
  "{n} days ago": { en: "{n} days ago", ja: "{n} 日前" },
  "{month}/{day}": { en: "{month}/{day}", ja: "{month}/{day}" },
  "{year}/{month}/{day}": { en: "{year}/{month}/{day}", ja: "{year}/{month}/{day}" },
})

// 領域の最大化のボタン（MaxButton.tsx）
const MAX_BUTTON_MESSAGES = defineMessages({
  "Maximize area": { en: "Maximize", ja: "最大化" },
  "Restore area": { en: "Restore size", ja: "元の大きさに戻す" },
})

// 後から届く中身を待つ面（LoadingArea.tsx）
const LOADING_MESSAGES = defineMessages({ Loading: { en: "Loading…", ja: "読み込み中…" } })

export const UTILS_MESSAGES = joinMessages(ELAPSED_MESSAGES, LOADING_MESSAGES, MAX_BUTTON_MESSAGES)
export const UTILS_TEXT = pluginMessages(BASE_ID, UTILS_MESSAGES)
