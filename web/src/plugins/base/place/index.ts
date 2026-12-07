// アイテムを置く処理: 置く・押しのける・枠・伸びの処理を集める

export {
  type AiColors,
  aiColorsOfPage,
  type DrawnPaint,
  drawnAiColors,
  itemAiColors,
  NO_AI_COLORS,
  type UserSetting,
} from "./ai-colors"
export { type AiPlaced, aiPlacedOf, aiPlacedOfPage, itemAiPlaced, NO_AI_PLACED } from "./ai-placed"
export {
  type AiTruncated,
  aiTruncatedOfPage,
  itemAiTruncated,
  NO_AI_TRUNCATED,
  NO_CUT,
  type TextCut,
} from "./ai-truncated"
export type { Frame } from "./frame"
export {
  CHILD_AREA,
  childOrigin,
  commitChildren,
  frameAround,
  frameOf,
  freeSpotIn,
  NO_FRAME,
  NO_SPOT,
  placeChild,
  replaceAnywhere,
  replaceChild,
  replaceShapePushing,
  settleChildren,
  toData,
} from "./frame"
export {
  alignPadding,
  extentOf,
  type GrowRule,
  type GrowSides,
  growKindOf,
  grownArea,
  growOf,
  NO_EXTENT,
  NO_GROW,
  paperSize,
  roomOf,
  slideOffsetOf,
} from "./grow"
export { itemPropsArgsShape, placedItemsShapes, shapePropsArgsShape } from "./id-shapes"
export type { GrowFrom } from "./items"
export {
  adaptPage,
  CANNOT_PLACE,
  FAMILY_TITLE_CHECK,
  followConnectors,
  gapOf,
  keepApart,
  nextItemId,
  PROP_NAMES_CHECK,
  placedAt,
  placeItem,
  removeItems,
  replacePushing,
  shapeThemeFits,
  shownRects,
  tidyPage,
  unpinPage,
} from "./items"
export type { PortArea, Ports, Stretch } from "./placed"
export {
  allRectsOf,
  NEST_PADDING,
  NO_SHAPE_DEF,
  NO_SIZE,
  PLACE_OFFSET,
  placedSize,
  portAreasOf,
  rectsOf,
  STRETCH_BOTH,
  shapeDefOf,
  stretchOf,
} from "./placed"
export type { Axis, Gap } from "./push"
export { apart, evenGap, inPaper, LEN, newClash, tooClose } from "./push"
export { CANNOT_RESIZE, type Edges, itemSize, minSize, resizedBy, sizedTo, widenForCaption, writesSize } from "./size"
