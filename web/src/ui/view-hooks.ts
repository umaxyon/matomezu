// プラグインの見た目が使うフック（matomezu/ui）を、役割ごとのファイルから出し直す。描いている場所（ui/scope.tsx）から、約束のものだけを引く。状態を丸ごとは見せない。
// 読む物（ブック・ページ・アイテム）は描くページから、操作（アクション・ステージごとのプラグイン状態・紙をずらす量など）は向け先から引く。
// ステージは読むだけの StageView（プラグインが持つ状態は ui/plugin-state-hooks.ts の usePluginState・useSetPluginState）、ほかに機能台帳と利用者の設定。

export { NO_PERMISSION } from "../core/inspect"
export { type Allowed, PROBE_ARG, useAllowed, useAllowedEach, useAllowedOn, useAllowedOnRecords } from "./allowed-hooks"
export { useHoldsContents } from "./at-hooks"
export { useCoreCatalog, useUiCatalog } from "./catalog-hooks"
export {
  useBinderBackgroundPage,
  useBook,
  useBookById,
  useItem,
  useOutsideBinder,
  usePage,
  usePageById,
  useShownBook,
  useShownPage,
  useUsedPage,
} from "./page-hooks"
export { useClipPaste, useFilePaste } from "./paste-hooks"
export {
  type AnnotationActionId,
  type PageActionId,
  type PerformInStage,
  useActions,
  usePerform,
  useTryPerform,
} from "./perform-hooks"
export { useSettings, useUserSetting } from "./settings-hooks"
export {
  PAN_NOT_WATCHED,
  useLatestPan,
  useReadStage,
  useReadStageView,
  useStage,
  useStageArea,
  useStagePan,
  useStagePick,
  useStageViewSize,
  useToPaper,
} from "./stage-hooks"
