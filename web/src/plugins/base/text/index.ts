// 文字: 文字の項目と寸法（fields.ts）・幅と折り返し（text.ts）と、文字の装飾（rich.ts。太字と文字の色）・base の文字の色（colors.ts）・ブックと利用者の文字の色の上書き（text-colors.ts）

export { TEXT_ASSIST_OPEN, textAssistCommand } from "./assist-command"
export { TEXT_ASSIST_STATE } from "./assist-state"
export {
  BLOCK_RULE,
  type Block,
  type BlockLines,
  BlockLinesSchema,
  type BlockLook,
  BlockSchema,
  type BlocksLayout,
  blockColumn,
  blockSides,
  blocksHeight,
  blocksLabel,
  blocksLayout,
  blocksPlaceWidth,
  blocksText,
  blockWidthAfter,
  type LaidBlock,
  singleBlockWidth,
} from "./blocks"
export {
  type BodyColumn,
  bodyColumn,
  bodyHeight,
  bodyLines,
  bodyMinWidth,
  bodyWidthAfter,
  type CaptionBodyLayout,
  type CaptionBodyProps,
  captionBodyEmpty,
  captionBodyHeight,
  captionBodyLabel,
  captionBodyLayout,
  captionBodyText,
  captionBodyTruncated,
  FULL_WIDTH,
} from "./caption-body"
export { TEXT_COLORS } from "./colors"
export type { Decoration } from "./edit"
export { EMOJI_SET, EMOJI_SET_NOTO, USER_EMOJI_SET } from "./emoji-set"
export { emojiFileName, emojiGlyph, graphemes, mayHaveEmoji } from "./graphemes"
export { markerColorOf, markerVars, THEME_MARKER_COLOR_CHECK } from "./marker"
export {
  clampRich,
  EMPTY_LINE,
  headWidth,
  joinedRich,
  type LineHead,
  NEWLINE_MARK,
  PLAIN_HEAD,
  parseRich,
  plainOf,
  plainText,
  type RichLine,
  type RichMarks,
  type Run,
  richWidth,
  stringifyRich,
  textColorId,
  textColorRef,
  wrapRich,
} from "./rich"
export { shapesText } from "./shape-text"
export type { Font, Weight } from "./text"
export { clampLines, textWidth, wrap } from "./text"
export {
  THEME_TEXT_COLORS_CHECK,
  textColorVarName,
  textColorVars,
  USER_TEXT_COLORS,
} from "./text-colors"
export {
  AlignSchema,
  BODY_MAX,
  bodyText,
  captionFullWidth,
  captionTextWidth,
  captionTruncated,
  PLACE_LINES,
  richText,
  TEXT_LOOK,
  textNew,
  textPatch,
  textProps,
} from "./text-fields"
