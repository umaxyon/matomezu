// 地雷さがしの文言
import { defineMessages } from "matomezu"

export const MINES_MESSAGES = defineMessages({
  mines: { en: "Mines", ja: "地雷さがし" },
  "mines game": { en: "Mines game", ja: "地雷さがしの盤" },
  "start a mines game": { en: "Start a mines game", ja: "地雷さがしを始める" },
  "open a square": { en: "Open a square", ja: "マスを開ける" },
  "flag a square": { en: "Flag a square", ja: "旗を立てる" },
  "ask for a hint": { en: "Ask for a hint", ja: "ヒントを頼む" },
  "receive a hint": { en: "Receive a hint", ja: "ヒントを受ける" },
  "end the mines game": { en: "End the mines game", ja: "地雷さがしをやめる" },
  beginner: { en: "Beginner", ja: "初級" },
  intermediate: { en: "Intermediate", ja: "中級" },
  expert: { en: "Expert", ja: "上級" },
  Hint: { en: "Hint", ja: "ヒント" },
  "Asking for a hint": { en: "Asking for a hint", ja: "ヒントを頼んでいます" },
  "The hint did not arrive: {reason}": {
    en: "The hint did not arrive: {reason}",
    ja: "ヒントが届きませんでした: {reason}",
  },
  "End this game": { en: "End this game", ja: "この盤を閉じる" },
  "Mines left": { en: "Mines left", ja: "残りの地雷" },
  Time: { en: "Time", ja: "時間" },
  "Cleared!": { en: "Cleared!", ja: "クリア！" },
  "Boom!": { en: "Boom!", ja: "ドカン！" },
  "Open {x},{y}": { en: "Open {x},{y}", ja: "{x},{y} を開ける" },
  "Flag {x},{y}": { en: "Flag {x},{y}", ja: "{x},{y} に旗" },
  "Right-click to flag": { en: "Click to open, right-click to flag", ja: "クリックで開ける・右クリックで旗" },
})
