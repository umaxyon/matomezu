// 待ち催促の文言
import { defineMessages } from "../../../core/i18n/messages"

export const WAIT_NUDGE_MESSAGES = defineMessages({
  "Wait nudge": { en: "Wait nudge", ja: "待ち催促" },
  "Send a wait nudge": { en: "Send a wait nudge", ja: "待ち催促を送る" },
  "Mark a wait nudge answered": { en: "Mark a wait nudge answered", ja: "待ち催促を回答済みにする" },
  "Message from {room} waiting for approval": {
    en: "Message from {room} waiting for approval",
    ja: "{room} からの承認待ちのメッセージ",
  },
  "Permission to use a tool": { en: "Permission to use a tool", ja: "ツールの使用の許可" },
  "Stopped: auto mode refused a tool": { en: "Stopped: auto mode refused a tool", ja: "自動モードに断られた" },
  "Answer it on the screen of the AI program": {
    en: "Answer it on the screen of the AI program (it cannot be opened here)",
    ja: "AI のプログラムの画面で答えてください（ここには開く口がありません）",
  },
  "{room} has waited {minutes} minutes": {
    en: "{room} has waited {minutes} minutes",
    ja: "{room} が {minutes} 分待っています",
  },
  "{room} has not moved for {minutes} minutes in {work}, waiting for your answer. It waits for:": {
    en: "{room} has not moved for {minutes} minutes in {work}, waiting for your answer. It waits for:",
    ja: "{room} は {work} で、あなたの答えを待ったまま {minutes} 分動いていません。待っている物:",
  },
})
