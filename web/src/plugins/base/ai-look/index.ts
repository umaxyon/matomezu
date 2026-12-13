// AI に見せる描いた結果: 描いた色（colors）と、文字が全部は出ない物（truncated）と、語の途中で折り返した所（brokenWords）と、重なった物（overlaps）と、データと違って描いた項目（drawnProps）。エンジンの matomezuAiPageLook が read_page に渡す。
// AI に見せるページの形（page-shown.ts。背景の形は名前だけ）は、read_page と、ページの写しを持つレコードの全文で使う

export {
  type AiBrokenWord,
  aiBrokenWordsOfPage,
  brokenWordsOf,
  itemAiBrokenWords,
  NO_AI_BROKEN_WORDS,
  type ShownLines,
  slideAiBrokenWords,
} from "./broken-words"
export {
  AI_COLORS_CHECK,
  type AiColors,
  aiColorsOfPage,
  aiColorsWithin,
  itemAiColors,
  NO_AI_COLORS,
  type PaintRoles,
  type PresentationPaint,
  presentationAiColors,
} from "./colors"
export { aiDrawnPropsOfPage } from "./drawn-props"
export { type AiOverlap, aiOverlapsOfPage, itemAiOverlaps, NO_AI_OVERLAPS } from "./overlaps"
export {
  binderBackgroundShownToAi,
  NO_PAGE_BACKGROUND,
  type PageBackground,
  pageBackgroundShownToAi,
  pageBackgroundTextsOf,
  pageShownToAi,
} from "./page-shown"
export {
  type AiFix,
  type AiTruncated,
  aiTruncatedOfPage,
  itemAiTruncated,
  NO_AI_TRUNCATED,
  NO_TRUNCATED_FIX,
  NOT_TRUNCATED,
  slideAiTruncated,
  TRUNCATED_FIX_CHECK,
  type Truncated,
} from "./truncated"
