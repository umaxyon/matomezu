// AI に見せる描いた結果: 描いた色（colors）と、文字が全部は出ない物（truncated）と、重なった物（overlaps）と、データと違って描いた項目（drawnProps）。エンジンの matomezuAiPageLook が read_page に渡す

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
