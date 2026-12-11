// 描いた文書の文言（段落の中の改行 1 つの設定の項目）
import { defineMessages } from "../../../core/i18n/messages"

export const MARKDOWN_DOCUMENT_MESSAGES = defineMessages({
  "Line breaks in a paragraph": { en: "Line breaks in a paragraph", ja: "段落の中の改行" },
  "Line break": { en: "Line break", ja: "改行にする" },
  "Space (GFM)": { en: "Space (GFM)", ja: "空白にする（GFM方式）" },
  "How a single line break inside a paragraph looks. In GFM it becomes a space that joins the lines": {
    en: "How a single line break inside a paragraph looks. In GFM it becomes a space that joins the lines",
    ja: "段落の中で 1 回改行した所の見え方。GFM 方式は空白にして前の行につなぐ",
  },
})
