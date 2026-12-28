// ブックの見た目: テーマと紙の色。ページの設定の項目（look.ts）で、選んだタイプのページだけが持つ。まとめて変えるアクション pages-update は pages/pages-update.ts
export { PAGE_PAPER_COLOR, PAGE_THEME, pageTheme } from "./look"
export { DIAGRAM_THEME_TYPE, DOCUMENT_THEME_TYPE, THEME_TYPES_CHECK, themeFits, themesFor } from "./theme-types"
export { resolveTokens } from "./tokens"
