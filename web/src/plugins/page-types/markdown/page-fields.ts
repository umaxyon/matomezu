// マークダウンのページのフィールドの受け方（base の page-add・page-update が使う）: 原文 text を丸ごと替えるか、原文の中にちょうど 1 か所ある find を replace に替える（base の wholeTextFields）
import { wholeTextFields } from "../../base"

export const pageFieldsInput = wholeTextFields(
  "text",
  "The page's whole document, in Markdown, replacing what is there",
)

// ページの原文（無ければ空）
export const pageText = (page: object | null | undefined): string =>
  page && "text" in page && typeof page.text === "string" ? page.text : ""
