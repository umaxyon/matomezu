// スタンドのうち、プラグインに公開する物: ここで書き出した物は、base/ui.tsx からプラグイン API の入口 matomezu/ui へ出る
export {
  NOT_AWAY,
  Stand,
  type StandAway,
  useAnchorRef,
  useAnchorShapeRef,
  useSpanHost,
  useStandAway,
} from "./anchors"
export { type Revealable, useRevealable } from "./revealable"
export { NO_SPAN, type SpanHost } from "./span-host"
export type { StandSide } from "./stand-place"
