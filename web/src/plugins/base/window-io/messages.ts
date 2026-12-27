// 画面がブラウザの窓に頼む物の文言（［コピー］の字と、内蔵ブラウザの窓では行えない操作の知らせ）
import { defineMessages } from "../../../core/i18n/messages"

export const WINDOW_IO_MESSAGES = defineMessages({
  Copy: { en: "Copy", ja: "コピー" },
  Copied: { en: "Copied", ja: "コピーしました" },
  "Could not copy": { en: "Could not copy", ja: "コピーできませんでした" },
  "This tab can no longer send": { en: "This tab can no longer send", ja: "このタブからは送れなくなりました" },
  "Ask the AI to “{words}” to send again": {
    en: "Ask the AI to “{words}” to send again",
    ja: "AI に「{words}」と頼むと、また送れます",
  },
  "The text you have not sent will be lost. Copy it first": {
    en: "The text you have not sent will be lost. Copy it first",
    ja: "まだ送っていない文は消えます。先にコピーしてください",
  },
  "This is done in your usual browser": {
    en: "This is done in your usual browser",
    ja: "この操作は、ふだんのブラウザで行います",
  },
  "Open in your usual browser": { en: "Open in your usual browser", ja: "ふだんのブラウザで開く" },
  "Could not open it. Run “{command}” in a terminal": {
    en: "Could not open it. Run “{command}” in a terminal",
    ja: "開けませんでした。ターミナルで {command} を実行してください",
  },
})
