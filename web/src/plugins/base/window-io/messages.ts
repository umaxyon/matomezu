// 画面がブラウザの窓に頼む物の文言（［コピー］の字と、内蔵ブラウザの窓に出さない物の代わりの知らせ）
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
  "You can see this in your browser": {
    en: "You can see this in your browser",
    ja: "ブラウザで見られます",
  },
  "Open in your usual browser": { en: "Open in your usual browser", ja: "ふだんのブラウザで開く" },
  "Could not open it. If matomezu has stopped, run “{command}” in a terminal": {
    en: "Could not open it. If matomezu has stopped, run “{command}” in a terminal",
    ja: "開けませんでした。matomezu が止まっていたら、ターミナルで {command} を実行してください",
  },
})
