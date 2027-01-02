// プラグインに公開する共通の処理（計算など見た目でない物）: ここで書き出した物は、プラグイン API の入口 matomezu からそのまま出る。
// ここに置かない base の物は出ない。見た目の物（フックなど）は ui.ts に書き出す（matomezu/ui から出る）

export { allowedItems, itemNotAllowedText } from "./allowed-items"
export { AnchorsArg, lastAnchor } from "./anchors"
export { clamp } from "./clamp"
export { ColorSchema, colorPaint, isPaletteName } from "./color"
export { DRAG_START, within } from "./drag"
export { edgePanner, edgeScroll, NO_VIEW_AREA } from "./edge-pan"
export { EDGE_MAX, EDGE_ZONE, edgeSpeed } from "./edge-speed"
export { type Elapsed, elapsedOf } from "./elapsed"
export { enumRef } from "./enum-ref"
export { escapeRegExp } from "./escape-reg-exp"
export { FACINGS, type Facing } from "./facing"
export { contentIdMaker, idsFilled, renewedIds, survivesRenewedIds } from "./ids"
export { endInPlace, type InPlaceDraft, type InPlaceDraftState, inPlaceText, NO_DRAFT } from "./in-place"
export { joinMessages } from "./join-messages"
export { lineBreaks } from "./line-breaks"
export {
  addBinder,
  addPage,
  moveEntry,
  type PageInto,
  putBinder,
  removeBinder,
  removePage,
  siblingsOf,
} from "./lineup"
export { type LinkTarget, linkTarget } from "./link-target"
export { mergedProps } from "./merged-props"
export { MOTION_MS } from "./motion-ms"
export { moved } from "./moved"
export { hasEditedPage, hasOpenedPage, stagePageId } from "./opened-page"
export { actionsOfPage } from "./page-actions"
export { toPaperDelta } from "./paper-delta"
export { whenAnswered, whenPerformed } from "./performed"
export { recordIn } from "./record-in"
export { reducedMotion } from "./reduced-motion"
export { declined, refusalMessage, refusalToast } from "./refusal"
export { sectorPath } from "./sector"
export { amongSelected, onlySelected, toggledSelection } from "./selection"
export { settingOr } from "./setting-or"
export { libraryShownOf, newPageShownOf, type ShownContext } from "./shown"
export { dateTimeText, dayText, numberText, timeText } from "./shown-time"
export { shrinkTo } from "./shrink"
export { STAR_COUNT, STAR_STEPS, type StarStep, starGap, starRowWidth } from "./star-row"
export { textUpTo } from "./text-up-to"
export { themeVar } from "./theme-var"
