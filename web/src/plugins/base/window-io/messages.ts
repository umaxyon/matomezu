// 画面がブラウザの窓に頼む物の文言（［コピー］の字と、内蔵ブラウザの窓では行えない操作の知らせ）
import { defineMessages } from "../../../core/i18n/messages"

export const WINDOW_IO_MESSAGES = defineMessages({
  Copy: { en: "Copy", ja: "コピー" },
  Copied: { en: "Copied", ja: "コピーしました" },
  "Could not copy": { en: "Could not copy", ja: "コピーできませんでした" },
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
