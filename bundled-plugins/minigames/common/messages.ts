// Texts common to the games (the hint flow, the undelivered letter, time, closing a board, cleared, playing again)
import { defineMessages } from "matomezu"

export const COMMON_MESSAGES = defineMessages({
  "ask for a hint": { en: "Ask for a hint", ja: "ヒントを頼む" },
  "receive a hint": { en: "Receive a hint", ja: "ヒントを受ける" },
  Hint: { en: "Hint", ja: "ヒント" },
  "Asking for a hint": { en: "Asking for a hint", ja: "ヒントを頼んでいます" },
  "The hint did not arrive: {reason}": {
    en: "The hint did not arrive: {reason}",
    ja: "ヒントが届きませんでした: {reason}",
  },
  "End this game": { en: "End this game", ja: "この盤を閉じる" },
  Time: { en: "Time", ja: "時間" },
  "Cleared!": { en: "Cleared!", ja: "クリア！" },
  Again: { en: "Again", ja: "もう一度" },
  "take an undelivered letter": { en: "Take an undelivered letter", ja: "届かなかった 1 通を受ける" },
})
