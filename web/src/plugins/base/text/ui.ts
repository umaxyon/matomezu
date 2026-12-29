// 文字の見た目: 装飾した本文を描くコンポーネント・装飾のボックス・本文の入力Form。
// ページの字の字体の並びの既定と、測る字の字の機能の止め方（--page-font・--page-font-features）を窓の全体に置く（全体に効く指定）
import "./page-font.module.css"

export {
  defineTextAssist,
  defineTextSuggester,
  NO_SUGGESTIONS,
  type Suggestion,
  type Suggestions,
  type TextAssist,
  type TextAssistPanelProps,
  type TextSuggester,
} from "./assist"
export { BlocksView } from "./BlocksView"
export { BodyField, CaptionField, DividerField, type TextDraft } from "./CaptionBodyFields"
export { CaptionBodyView } from "./CaptionBodyView"
export { EmojiSvgText, EmojiText } from "./EmojiText"
export type { TextTarget } from "./focus"
export { OneLineText } from "./OneLineText"
export { RICH_BAR_BOLD, RICH_BAR_COLORS, RICH_BAR_MARKER, RichBar, type RichBarProps } from "./RichBar"
export { RichBody } from "./RichBody"
export { RichInput, type RichInputHandle } from "./RichInput"
export { RichLineInput } from "./RichLineInput"
export { RichString, RichText } from "./RichText"
export { TextArea, TextField } from "./TextField"
export { usePageFont } from "./use-page-font"
export { useTextColorHex } from "./use-text-colors"
export { useBodyGrips } from "./useBodyGrips"
export { useEditorElement } from "./useEditorElement"
export { useInPlaceFocus } from "./useInPlaceFocus"
export { NO_WRITING, NOT_COMPOSING, useEndWhenBlocked, useInPlaceInput } from "./useInPlaceInput"
