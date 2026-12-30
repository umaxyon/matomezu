// アイテムを置く処理: 置く・押しのける・枠・伸びの処理を集める

export { aiPlacedOf, aiPlacedOfPage, itemAiPlaced, NO_AI_PLACED, slideAiPlaced } from "./ai-placed"
export { pathTangle, pathTextSizes } from "./clashes"
export { shapeDialogsOf } from "./dialogs"
export { edgePoint, nearestEdge, settleEdges } from "./edge"
export { edgesFit } from "./edges-fit"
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
  pageArea,
  paperSize,
  roomOf,
  sheetAt,
  slideOffsetOf,
} from "./grow"
export { itemPropsArgsShape, placedItemsShapes, shapePropsArgsShape } from "./id-shapes"
export type { DrawnPath, GrowFrom, PartRect } from "./items"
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
export { findShapeOnPage, replaceShapeOnPage } from "./on-page"
export { ON_SLIDE_CHECK } from "./on-slide-check"
export { endOwners, passes, runsAlongAnyEdge, runsAlongEdge, segmentsCross, segmentThroughRect } from "./passes"
export type { PortArea, PortPart, Ports, Stretch } from "./placed"
export {
  allRectsOf,
  figureResizable,
  NEST_PADDING,
  NO_FIGURE,
  NO_SHAPE_DEF,
  NO_SIZE,
  PLACE_OFFSET,
  placedSize,
  portAreasOf,
  rectsOf,
  STRETCH_BOTH,
  shapeContentOf,
  shapeDefOf,
  shapeFigureOf,
  startPropsOf,
  stretchOf,
} from "./placed"
export type { Axis, Gap } from "./push"
export { apart, evenGap, inPaper, LEN, newClash, tooClose } from "./push"
export {
  CANNOT_RESIZE,
  type Edges,
  figureResized,
  figureStretchedBy,
  itemSize,
  minSize,
  resizedBy,
  settledShape,
  sizedTo,
  widenForCaption,
  writesSize,
} from "./size"
export {
  ON_SLIDE_ITEMS,
  SLIDE_SCALED_ITEMS,
  type SlideScale,
  slideFigureOf,
  slideFigureResized,
  slideFigureStretchedBy,
  slideMinOf,
  slidePlaceSize,
  slideResized,
  slideScaleOf,
  slideSettled,
  slideTooSmall,
} from "./slide-scale"
export { isUntangled, pickLeastTangled, type TangleScore, tangleScore } from "./tangle"
