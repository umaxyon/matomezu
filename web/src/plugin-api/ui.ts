// プラグイン API の見た目の側: 追加プラグインとビルトインプラグインが見た目を結ぶのに使ってよい名前を、土台（ui）から出し直すだけのクレート。
// 外から読む入口は plugin-entry（matomezu/ui）。状態を丸ごと読むフックは出さない

export { useCommand, useCommandsShown } from "../ui/commands"
export type { ConnectorUi, ShapeMarks, ShapeScene } from "../ui/connector"
export {
  KEEP_ALL,
  NO_HOVER,
  NO_POINT,
  NO_SCENE,
  NO_TARGET,
  ShapeMarksProvider,
  ShapeSceneProvider,
  shapeElementProps,
  shapeUnder,
  useShapeMarks,
  useShapeScene,
} from "../ui/connector"
export { useContextMenu } from "../ui/context-menu"
export { isEditable } from "../ui/editable"
export { useMessages, useT } from "../ui/i18n"
export type { ContextMenuEntry, LayoutDef, MenuItem, WidgetDef, WidgetPlace } from "../ui/layout"
export { defineLayout, defineWidget, SEPARATOR } from "../ui/layout"
export { NO_MENU_COMMAND, useMenu, useMenuCommand } from "../ui/menu"
export { PickStore, usePick } from "../ui/pick-store"
export type {
  ContextMenuRow,
  ContextMenuRows,
  DialogProps,
  EnumValueIcon,
  ItemUi,
  ItemViewProps,
  NewPageAdds,
  NewPagePaneProps,
  PageSettingsPaneProps,
  PresentationViewDef,
  PresentationViewProps,
  SettingControlProps,
  UserSettingControlProps,
} from "../ui/plugin"
export { definePluginUi, enumValueIconAt, NO_HELP, NO_REFUSAL } from "../ui/plugin"
export {
  usePluginState,
  useReadPluginState,
  useResetPluginState,
  useSetPluginState,
  useSetPluginStateById,
  useSetPluginStates,
  useUpdatePluginState,
} from "../ui/plugin-state-hooks"
export type { ViewOrigin } from "../ui/plugin-view-boundary"
export { PluginViewBoundary } from "../ui/plugin-view-boundary"
export {
  NO_BACKYARD_BOOK,
  NO_BACKYARD_ENTRY,
  RECORD_WAITING,
  useBackyardBook,
  useBackyardEntry,
  useRecord,
  useRecordReader,
  useRecords,
  useWholeRecord,
} from "../ui/record-hooks"
export { ScreenView } from "../ui/ScreenView"
export { KindSlot, NO_KIND, NO_KIND_VIEW, Slot, useHasKindView, useKindView, useSlotWidgetIds } from "../ui/Slot"
export { NO_SCREEN } from "../ui/screen-context"
export {
  useArrangedScreens,
  useBrowserBack,
  useReplaceHistory,
  useScreen,
  useScreenArrangement,
  useScreenHere,
  useScreens,
} from "../ui/screen-hooks"
export type { EnabledPlugin, HostRequest } from "../ui/store-context"
export { useLayoutWarnings } from "../ui/store-context"
export { useRecordedCalls, useTendedRecords, useTendRecords } from "../ui/tending-hooks"
export { TokenScope, themeVars, useTokenScope } from "../ui/theme-vars"
export { useHoldUnfinished, useUnfinishedText } from "../ui/unfinished-hooks"
export type { AnnotationActionId, PageActionId, PerformInStage } from "../ui/view-hooks"
export {
  type Allowed,
  NO_PERMISSION,
  PAN_NOT_WATCHED,
  PROBE_ARG,
  useActions,
  useAllowed,
  useAllowedEach,
  useAllowedOn,
  useAllowedOnRecords,
  useBinderBackgroundPage,
  useBook,
  useBookById,
  useClipPaste,
  useCoreCatalog,
  useFilePaste,
  useItem,
  useLatestPan,
  useOutsideBinder,
  usePage,
  usePageById,
  usePerform,
  useReadStageView,
  useSettings,
  useShownBook,
  useShownPage,
  useStage,
  useStageArea,
  useStagePan,
  useStagePick,
  useToPaper,
  useUiCatalog,
  useUsedPage,
  useUserSetting,
} from "../ui/view-hooks"
