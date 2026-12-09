// スタンドのうち、プラグインに公開する物: ここで書き出した物は、base/ui からプラグイン API の入口 matomezu/ui へ出る

export { type AnchorText, NO_CARET, NO_SPAN } from "./anchor-text"
export {
  NOT_AWAY,
  NOT_IN_BOX,
  Stand,
  type StandAway,
  useAnchorRef,
  useAnchorShapeRef,
  useAnchorsScroll,
  useAnchorTextRef,
  useScreenRegionRef,
  useStandAway,
} from "./anchors"
export { type Revealable, useRevealable } from "./revealable"
export { ScreenRegion } from "./ScreenRegion"
export { StandBar, StandBarButton, StandBarDivider } from "./StandBar"
export type { StandSide } from "./stand-place"
