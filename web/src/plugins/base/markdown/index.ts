// 描いた文書の、画像を描くかの判定（link-target.ts。印刷の測りが使う）・段落の中の改行 1 つの見せ方・受けるテーマキーの並び

// 文字参照を字に読む（character-reference.ts）
export { NO_CHARACTER_REFERENCE, readCharacterReference } from "./character-reference"
export { drawsMarkdownImage } from "./link-target"
export { MARKDOWN_PANE_MODES, type MarkdownPaneMode } from "./pane-modes"
// Markdown の原文を読む（parse.ts）
export {
  type MarkdownAlign,
  type MarkdownBlock,
  type MarkdownCheck,
  type MarkdownDocument,
  type MarkdownFootnote,
  type MarkdownInline,
  type MarkdownListItem,
  type MarkdownRange,
  type MarkdownRun,
  type MarkdownTableCell,
  parseMarkdown,
} from "./parse"
export { SOFT_BREAK, type SoftBreak, softBreakOf } from "./soft-break"
// 見える字と原文の対応を引く（source-runs.ts）
export { NO_PART, sourceOffsetOf, visiblePartOf } from "./source-runs"
export { MARKDOWN_DOCUMENT_TOKENS } from "./tokens"
// 画面に見える字（visible-text.ts）
export { isSourceText, visibleTextIn } from "./visible-text"
// 文中の言葉をリンクにする（word-links.ts）
export { splitWords, type WordFinder, type WordLink, type WordMatch, type WordPiece, wordLinksOf } from "./word-links"
