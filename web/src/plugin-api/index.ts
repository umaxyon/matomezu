// プラグイン API（React なし）: 追加プラグインとビルトインプラグインが使ってよい名前を、土台（core・store）から出し直すだけのクレート。
// 外から読む入口は plugin-entry（matomezu）。名前の一覧は test/plugin-api.test.ts

export type { Actor } from "../core/actor"
export { isAI, isPairedHost, isUser, NO_WORKROOM, workroomOfActor } from "../core/actor"
export type { Anchor, Anchors, Annotation, PageAnnotations } from "../core/annotation"
export { anchorsOf, isIdAnchor, NO_ANCHORS, SHOWN_KINDS } from "../core/annotation"
export { NO_ASSET_URL } from "../core/assets"
export {
  binderBackgroundOf,
  bindersOf,
  findBinder,
  findPage,
  lineupOf,
  NO_BINDER,
  pagesIn,
  pagesOf,
  putPage,
  RESET_SETTING,
  withSettings,
} from "../core/book"
export type {
  ActionId,
  AnnotationId,
  BackyardId,
  CommandId,
  DialogId,
  ItemId,
  KeyScopeId,
  MessageKey,
  PageTypeId,
  PaperId,
  PluginStateId,
  PresentationId,
  ScreenId,
  SettingId,
  SkinId,
  SlotId,
  SubjectId,
  ThemeId,
  UserSettingId,
  WidgetId,
} from "../core/catalog"
export {
  type Clipboard,
  type ClipboardUse,
  NO_CLIP_DATA,
  NO_CLIP_EVENT,
  NO_CLIPBOARD,
  OTHER_HOST,
  OTHER_VERSION,
} from "../core/clipboard"
export { HEX, isLight, PALETTE } from "../core/color"
export type { CoreCatalog, ItemProps } from "../core/core-catalog"
export { pageType } from "../core/core-catalog"
export type { ActionContext, ActionDef, Declined, RecordOf, RecordRead } from "../core/def/action"
export { ANY_PAGE_TYPE, NO_CONTROL_CENTER, REFRESH_CLEAR, REFRESH_COMPACT, type RefreshMode } from "../core/def/action"
export type { AnnotationDef } from "../core/def/annotation"
export type { EnumDef, EnumValueDef } from "../core/def/enum"
export type {
  AwaitingEndedFollowStepDef,
  AwaitingEndedWatch,
  BackyardFollow,
  EntryChangeKind,
  EntryFollowStepDef,
  EntryPlace,
  EntryWatch,
  FollowContext,
  FollowedAwaitingEnded,
  FollowedChange,
  FollowedEntryChange,
  FollowedRecord,
  FollowedSentAnnotation,
  FollowOut,
  FollowStepDef,
  HostMessage,
  SentAnnotationsWatch,
  SentFollowStepDef,
  WatchesHaving,
} from "../core/def/follow-step"
export type {
  ConnectorData,
  ItemDef,
  ShapeAddArgs,
  ShapeData,
  ShapeEditArgs,
} from "../core/def/item"
export { WRITTEN } from "../core/def/item"
export type { LibraryAppearanceDef } from "../core/def/library-appearance"
export type { CapabilityPick, ItemPick, PageTypeDef } from "../core/def/page-type"
export { slideIsBackground } from "../core/def/page-type"
export type { PaperDef } from "../core/def/paper"
export type {
  Destination,
  NoRecipient,
  Payload,
  PayloadSender,
  Received,
  ReceiverDestination,
  ReceiverPayload,
  Receives,
  Undelivered,
  WorkroomDestination,
  WorkroomPayload,
} from "../core/def/payload"
export { isReceiverPayload, PAYLOAD_ASSETS_MAX, UNDELIVERED_ARGS } from "../core/def/payload"
export type { PermissionDef, PermissionInput } from "../core/def/permission"
export type { ScopedLineup } from "../core/def/permission-scope"
export {
  NO_STATE,
  type PluginStateDef,
  type PluginStateRead,
  type StateChange,
  type StateOf,
  type StateRead,
} from "../core/def/plugin-state"
export type { PresentationDef } from "../core/def/presentation"
// スクリーンの定義の toolsOn が、レコードで問わずにコントロールセンターで問うときの答え
export { TOOLS_ON_CONTROL_CENTER } from "../core/def/screen-def"
export { NOT_SET, type SettingDef } from "../core/def/setting"
export type { SkinDef } from "../core/def/skin"
export type { SubjectDef } from "../core/def/subject"
export {
  PAIRED_HOST_LISTED,
  PAIRED_HOST_RALLY_LIMIT,
  PAIRED_HOST_RECEIVER_PAYLOADS,
  PAIRED_HOST_REQUESTS,
} from "../core/def/subject"
export type { SystemFolderDef } from "../core/def/system-folder"
export type { TextColorDef } from "../core/def/text-color"
export type { ThemeDef } from "../core/def/theme"
// 道具の定義の joins（どの組にも入る）と、usable が受ける問う所と読む物
export {
  EVERY_TOOL_SET,
  TOOL_ABSENT,
  TOOL_UNUSABLE,
  TOOL_USABLE,
  type ToolPlace,
  type ToolUsability,
  type ToolUsableInput,
} from "../core/def/tool"
// ブックがバックヤードに直に無いときの、バックヤードのエントリの値（base の backyardEntryIn・useBackyardEntry の答え）
export { IN_BACKYARD, NO_BACKYARD_ENTRY } from "../core/entries"
export type { Naming } from "../core/entry-titles"
export { freeTitle, NO_NAME, TITLE_TAKEN } from "../core/entry-titles"
export { enumValuesOf } from "../core/enum"
export type {
  BackyardEntry,
  BinderFolder,
  BookFolder,
  EntryRef,
  Folder,
  Library,
  PageMeta,
  WorkKey,
} from "../core/folders"
// 書庫ホームとゴミ箱の id（どのマシンでも同じ）
export { HOME_ID, TRASH_ID } from "../core/folders"
// ステージエントリが無いときの値（useOutermostOf）・エントリを入れているフォルダの列
export { foldersOver, NO_OUTERMOST } from "../core/folders-tree"
export type { Point, Rect, Size } from "../core/geom"
export { translate } from "../core/i18n/i18n"
export { defineMessages } from "../core/i18n/messages"
export { idInText } from "../core/id-in-text"
export { idRef } from "../core/id-ref"
export type { Owned } from "../core/names"
export type { ItemPage, PlacedConnector, PlacedOf, PlacedShape, ShapeOnPage, ShapeParent } from "../core/placed"
export {
  connectorSchema,
  connectorsOf,
  findShape,
  NO_ITEM,
  PAGE_ITSELF,
  pageItemsOf,
  replaceShape,
  shapeSchema,
  shapesOf,
  slideOf,
  slideShapeSchema,
  walkShapes,
} from "../core/placed"
export type { RecordOn } from "../core/record-annotation"
export { parsedRecord, type RecordReader } from "../core/record-source"
// レコードが無いときの値（useRecord・アクションの文脈の record）と、アクションがレコードを消すときに返す値
export { NO_RECORD, REMOVED } from "../core/records"
export type { Book, StageLineup } from "../core/schema/book"
export { LISTED_WORKROOMS, type WakeReach } from "../core/settings"
export type { ShownDraft } from "../core/shown-draft"
export {
  areaOf,
  binderOf,
  type Editing,
  NO_AREA,
  NO_EDITING_DRAFT,
  NO_ORIGIN,
  NO_PAGE_TYPE,
  NO_PAPER,
  NO_PLACING,
  NO_PROPS,
  NO_SHIFT,
  NO_STAGE,
  NOT_EDITING,
  NOTHING_OPENED,
  openedPage,
  type PrintRange,
  paperOf,
  placement,
  shownPageId,
  shownType,
  toPaper,
  WHOLE_RANGE,
} from "../core/stage"
export { NO_TOOL } from "../core/tools"
export type { UnfinishedOn } from "../core/unfinished"
export type { UsedPages } from "../core/used-pages"
export type { WideSearchAnswer, WideSearchHit, WideSearchQuery } from "../core/wide-search"
export type { StageView } from "../core/workspace"
export type { BulkStep } from "../store/actions"
export { KEY_WAITS, NO_DENIED_BY, NO_ON, NO_REFUSAL_KIND, SENT_TO_HOST } from "../store/actions"
export type { CalledScreen, CommandActions, CommandContext, ScreenCommandContext } from "../store/commands/def"
export { NO_BOOK, NO_OUTSIDE_BINDER, NO_PAGE } from "../store/commands/def"
export type { DialogTaking, NewPageDialogArgs } from "../store/dialogs"
export { NO_DIALOG, NO_DIALOG_PREVIEW } from "../store/dialogs"
export type { OwnedMessages } from "../store/kit"
export { pluginKit } from "../store/kit"
export type { Plugin } from "../store/plugin"
export { definePlugin } from "../store/plugin"
export type { ContextUse, RecordedCall } from "../store/state"
export { NOT_RECORDED } from "../store/state"
