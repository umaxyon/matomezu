// スタンドのうち、プラグインに公開する物: ここで書き出した物は、base/ui からプラグイン API の入口 matomezu/ui へ出る

export {
  useAnchorRef,
  useAnchorShapeRef,
  useAnchorsScroll,
  useAnchorTextRef,
  useScreenRegionRef,
} from "./anchor-context"
export { NOT_IN_BOX } from "./anchor-table"
export { type AnchorText, NO_CARET, NO_SPAN } from "./anchor-text"
export { NOT_AWAY, Stand, type StandAway, useStandAway } from "./anchors"
export { type Revealable, useRevealable } from "./revealable"
export { ScreenRegion } from "./ScreenRegion"
export {
  choiceLooks,
  StandBar,
  StandBarButton,
  StandBarChoice,
  type StandBarChoiceLook,
  StandBarDivider,
} from "./StandBar"
export type { StandSide } from "./stand-place"
export { useOpenedInSight } from "./use-opened-in-sight"
