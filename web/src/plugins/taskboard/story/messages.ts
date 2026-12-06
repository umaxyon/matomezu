// story の文言
import { defineMessages } from "../../../plugin-api"

export const STORY_MESSAGES = defineMessages({
  story: { en: "Story", ja: "ストーリー" },
  "add story": { en: "Add a story", ja: "ストーリーを足す" },
  "update story": { en: "Change a story", ja: "ストーリーを直す" },
  "close story": { en: "Close a story", ja: "ストーリーを閉じる" },
  "reopen story": { en: "Reopen a story", ja: "ストーリーを開け直す" },
  "remove story": { en: "Remove a story", ja: "ストーリーを消す" },
  "link story": { en: "Draw a story arrow", ja: "ストーリーの矢印を引く" },
  "unlink story": { en: "Remove a story arrow", ja: "ストーリーの矢印を消す" },
  "No story": { en: "No story", ja: "ストーリー無し" },
  // ストーリーの地図（ストーリーの地図の下の帯・題の帯の切り替えのバッジ。バッジでは利用者の言い方の「ストーリーマップ」）
  Story: { en: "Story", ja: "ストーリー" },
  "Story map": { en: "Story map", ja: "ストーリーの地図" },
  "New story": { en: "New story", ja: "新しいストーリー" },
  "Project board": { en: "Project board", ja: "プロジェクトボード" },
  "Story map (switch)": { en: "Story map", ja: "ストーリーマップ" },
  "Show the whole map": { en: "Show the whole map", ja: "全体を見せる" },
  "Zoom out": { en: "Zoom out", ja: "縮小" },
  "Zoom in": { en: "Zoom in", ja: "拡大" },
  "Draw an arrow": { en: "Draw an arrow", ja: "矢印を引く" },
  // ストーリーの地図の右の枠
  "Not started": { en: "Not started", ja: "開始前" },
  "In progress": { en: "In progress", ja: "進行中" },
  Finished: { en: "Finished", ja: "終了" },
  Finish: { en: "Finish", ja: "終了させる" },
  Reopen: { en: "Reopen", ja: "再開" },
  "Remove the story": { en: "Remove", ja: "消す" },
  "Show board": { en: "Show board", ja: "ボード表示" },
  Progress: { en: "Progress", ja: "進捗" },
  "Done {done} / {all}": { en: "Done {done} / {all}", ja: "完了 {done} / {all}" },
  "Tickets {all}": { en: "Tickets {all}", ja: "チケット {all}" },
  "A card is in the way of the arrow": {
    en: "A card is in the way of the arrow",
    ja: "間にカードがあるので引けません",
  },
  "The story could not be changed": {
    en: "The story could not be changed (it may have been changed elsewhere)",
    ja: "ストーリーを直せませんでした（ほかで直されたかもしれません）",
  },
  "Story name": { en: "Story name", ja: "ストーリー名" },
  "Due date": { en: "Due date", ja: "期限" },
  "Pick the due date": { en: "Pick the due date", ja: "期限を選ぶ" },
  "Story body": { en: "Body", ja: "本文" },
  "Edit the body": { en: "Edit the body", ja: "本文を編集" },
  "No body": { en: "(No body)", ja: "（本文なし）" },
})
