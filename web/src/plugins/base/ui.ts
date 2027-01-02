// base の見た目: 機能ごとのフォルダのダイアログ・ウィジェット・メニューのアイコンを集める。
// 末尾で、骨組みが描くスロット・ウィジェット・メニューを core/catalog.ts に書き足す
import "./motion/ui" // 画面の動きの長さを窓の全体に置く（全体に効く指定）
import "./scrollbar/ui" // 窓の中の全部のスクロールバーを細くする（全体に効く指定）
import type { Point } from "../../core/geom"
import { definePluginUi } from "../../ui/plugin"
import { BASE } from "."
import {
  ANSWER_SHEET_DIALOG_VIEWS,
  QUESTION_MAIL_ACTIONS,
  QUESTION_MAIL_MARK,
  SUBMITTED_LAYER,
} from "./answer-sheet/ui"
import type { QuestionOpener } from "./question-open/ui"

export { AskedAnswers, ReceiptAnswers, useReadAnswerSheet, useSubmitAnswers } from "./answer-sheet/ui"
export {
  AskedOpener,
  type AskedPlace,
  type AskedRef,
  defineQuestionOpener,
  QUESTION_OPENERS,
  type QuestionOpener,
} from "./question-open/ui"

import { ARRANGED_CONTEXT_MENUS, ARRANGED_MENUS, ARRANGED_PICKER_MENU, ARRANGED_SLOTS } from "./arranged/ui"
import { DATABASE_CATEGORY } from "./backup/ui"

export { useTakeBackup } from "./backup/ui"
export { DeveloperLogView } from "./developer-log/ui"

import { BOOK_LOOK_SETTING_VIEWS } from "./book-look/ui"
import { BOOK_NAME } from "./book-name/ui"
import { BOOK_NEW_DIALOG_VIEWS } from "./book-new/ui"
import { BOOKMARK_HOST, type BookmarksProps } from "./bookmarks/ui"
import { BUSY_HOST } from "./busy-host/ui"
import { CLOSE_REQUEST_ACTIONS, CLOSE_REQUEST_MARK } from "./close-request/ui"
import { MENU_HOST } from "./context-menu/ui"
import type { CornerStatusProps } from "./corner-status/ui"
import { DIALOG_HOST } from "./dialog-host/ui"
import { DRAW_PAGE } from "./draw-page/ui"
import { EDIT_LOCK } from "./edit-lock/ui"
import {
  CONTROL_CENTER_BUTTON,
  FOOTER_MENU_MINIMAP,
  HISTORY_BUTTONS,
  STAGE_MENU_BUTTONS,
  STAGE_SPLIT_BUTTON,
} from "./footer-menu/ui"
import { HISTORY_ICONS } from "./history/ui"
import { IMAGE_ATTACH_DIALOG_VIEWS } from "./image-attach/ui"
import {
  BOOK_PLACE,
  LIBRARY_COMMAND_ICON_LOOKS,
  LIBRARY_COMMAND_ICONS,
  LIBRARY_NEW_BOOK_DIALOG,
  LIBRARY_NEW_FOLDER_DIALOG,
  LIBRARY_REMOVE_DIALOG,
  LIBRARY_RENAME_DIALOG,
  LIBRARY_SCREEN_VIEW,
  LIBRARY_SYSTEM_FOLDER_ICONS,
  LibraryNewBookDialog,
  LibraryNewFolderDialog,
  LibraryRemoveDialog,
  LibraryRenameDialog,
  PAGE_PLACE,
  SYSTEM_FOLDER_VIEW_CHECK,
  type SystemFolderContent,
  UNREADABLE_NOTICE,
} from "./library/ui"
import type { MailActionsProps, MailMarkProps } from "./mail/ui"
import {
  MAIL_BOOKMARKS,
  MAIL_DIALOG_VIEWS,
  MAIL_LAYER,
  MAIL_WATCH,
  MAILBOX_SCREEN_VIEW,
  PROPOSAL_ACTIONS,
  PROPOSAL_MARK,
} from "./mail/ui"
import { MARK_LAYER } from "./mark/ui"
import {
  BIRD_TOOL_ICONS,
  BIRD_TOOL_LAYER,
  FOLDED_NOTE_STATUS,
  NOTE_LAYER,
  NOTE_READ_NOTICE,
  READ_NOTE_STATUS,
} from "./note/ui"
import { OFFLINE_MARK } from "./offline/ui"
import { OPEN_GUIDE, PANE_GUIDE, TOO_MANY_WINDOWS } from "./open-guide/ui"
import { PAGE_FONT } from "./page-font/ui"
import { PAGE_CONTEXT_MENU_ROWS, PAGE_LIST, PAGE_TABS } from "./page-tabs/ui"
import { PAGE_DIALOG_VIEWS, PAGE_SETTINGS_ICONS } from "./pages/ui"
import {
  JOIN_REQUEST_BOOKMARKS,
  JOIN_REQUEST_WATCH,
  PARTICIPANT_DIALOG_SLOTS,
  PARTICIPANT_DIALOG_VIEWS,
  PERMISSION_BOOKMARKS,
  TOOL_DENIED_BOOKMARKS,
  WORKER_BIRDS,
} from "./participant/ui"
import {
  PRINT_CHECK_PANEL,
  PRINT_PREVIEW_BUTTON,
  PRINT_PREVIEW_ICONS,
  PRINT_PREVIEW_PANEL,
  PRINT_PREVIEW_SCROLLBARS,
  PRINT_PREVIEW_SETTING_VIEWS,
  SHEET_CONTENT,
} from "./print-preview/ui"
import { RECORD_OPENER_CHECK, type RecordOpener, WORK_RECORD_STUB } from "./record-open/ui"
import { SEARCH_DIALOG } from "./search/ui"
import {
  ARRANGEMENT_CATEGORY,
  GENERAL_CATEGORY,
  KEYS_CATEGORY,
  PLUGINS_CATEGORY,
  SETTINGS_DIALOG_SLOTS,
  SETTINGS_DIALOG_VIEWS,
  SETTINGS_ICONS,
  USER_SETTING_VIEWS,
  WORKROOM_CATEGORY,
} from "./settings/ui"
import {
  BACKGROUND_BAND,
  BACKGROUND_BUTTON,
  BOOK_CONTENT,
  BOOK_VIEW,
  FOOTER_CLOSE_BUTTON,
  FOOTER_WIDEN_BUTTON,
  PAPER_LAYER,
  PRINT_AREA_LAYER,
  PRINT_AREA_TOGGLE,
  REFERENCE_LAYER,
  STAGE_ICONS,
  STAGE_SETTING_VIEWS,
  STAND_LAYER,
  VISITOR_CHIP,
} from "./stage/ui"
import { STARTUP_ERROR } from "./startup-error/ui"
import { STOPPED_MARK } from "./stopped-mark/ui"
import {
  RICH_BAR_BOLD,
  RICH_BAR_COLORS,
  RICH_BAR_MARKER,
  type RichBarProps,
  type TextAssist,
  type TextSuggester,
} from "./text/ui"
import { TOAST_HOST } from "./toast-host/ui"
import { TOOL_PICKER_ICONS, TOOL_PICKER_WIDGET } from "./tool-picker/ui"
import { TOOL_ICONS, TOOL_SWITCH } from "./tool-switch/ui"
import { TOOLBOX } from "./toolbox/ui"
import { TOUR_HOST } from "./tour-run/ui"
import { STALE_BUILD, UPDATE_CATEGORY } from "./update/ui"
import { USAGE_TOUR_DIALOG_SLOTS, USAGE_TOUR_DIALOG_VIEWS, USAGE_TOUR_ICONS } from "./usage-tour/ui"
import { WAIT_NUDGE_ACTIONS } from "./wait-nudge/ui"
import type { WideSearchModeProps } from "./wide-search/ui"
import { FULL_TEXT_MODE, WIDE_SEARCH_TAB } from "./wide-search/ui"
import { SCREENS_WIDGET, WINDOW, WINDOW_ICONS } from "./window/ui"
import { PANE_LOST_BAND } from "./window-io/ui"
import { WORKSPACE } from "./workspace/ui"
import { ZOOM_ICONS } from "./zoom/ui"

export {
  type ArchivePreview,
  type ArchivePreviewAnswer,
  type ArchiveProgress,
  type ArchiveWatch,
  type ImportArchiveAnswer,
  unfixable,
  useCanImportArchive,
  useExportArchive,
  useImportArchive,
  usePreviewArchive,
} from "./archive/ui"
export { AddArtDialog, artIcon, artUiOf, artView, CaptionedFigure, FacingPicks, FigureCaption } from "./art/ui"
export {
  NO_PLUGIN_FILE,
  NOT_LOADED,
  PluginImage,
  useAssetUrl,
  useImportAsset,
  useLoadedPluginFile,
  usePluginFileUrl,
  useReadPluginFile,
  useReadPluginImage,
} from "./assets/ui"
export { BirdStill, BirdWalk } from "./birds/ui"
export { usePageDark } from "./book-look/ui"
export {
  BOOKMARKS,
  type Bookmark,
  type BookmarkTone,
  defineBookmarks,
  LETTER_ICON,
  useBookmarksAtEdge,
  useShowBookmarks,
} from "./bookmarks/ui"
export { CalloutsView } from "./callouts/ui"
export { type CodeSpan, highlightCode } from "./code-highlight/ui"
export { ConnectHandles, ConnectLayer } from "./connect/ui"
export { ConsultThread, type ThreadConsult } from "./consult-thread/ui"
export {
  AtCorner,
  CORNER_STATUSES,
  type CornerStatusProps,
  defineCornerStatus,
  useAtCornerBubble,
} from "./corner-status/ui"
export {
  ActionButton,
  AlignDialogFrame,
  ChoiceSetting,
  Choices,
  ChoiceText,
  ColorPicker,
  CommitTextField,
  Confirm,
  compactControlClass,
  controlClass,
  Dialog,
  DialogStep,
  dividerClass,
  Field,
  Fields,
  Form,
  InheritChoices,
  inlineClass,
  Line,
  LinePart,
  ModalForm,
  MultiChoices,
  NO_CHOICE,
  NO_COLOR,
  NOT_A_NUMBER,
  Note,
  Notice,
  NumberInput,
  Problem,
  pairClass,
  type RowChoice,
  type RowChoiceGroup,
  RowChoices,
  RunDialog,
  rowClass,
  Section,
  SelectButton,
  SettingLine,
  type SettingLineMode,
  SettingLinePlace,
  type Swatch,
  Switch,
  SwitchPanel,
  useOnUnmount,
  useRefusalText,
  useRefusedLabel,
  useToastRefused,
} from "./dialog-host/ui"
export { ImageTextArea, ImageThumbs } from "./image-attach/ui"
export {
  ALIGN_ICONS,
  ColorRow,
  ColorStand,
  NO_SWATCHES,
  NO_THEME,
  type Swatches,
  ThemeSelect,
  useAligns,
  useDialogPreview,
  useOutermostOf,
  usePageTheme,
  usePageThemes,
  useStartTheme,
  useSwatches,
  useThemeVars,
} from "./item-parts/ui"
// ランドマーク: 自分の描く物の要素に、自分が足した列挙 landmark の値の名前を付ける ref と、そのランドマークの準備
export { putForLandmark, useLandmarkPrepare, useLandmarkRef, useLandmarkRefs } from "./landmark/ui"
export type { LeftSidePanelEntry, LeftSidePanelOpen } from "./left-side-panel/ui"
export {
  CornerCount,
  defineLeftSidePanelTab,
  LEFT_SIDE_PANEL,
  LeftSidePanelOpenButton,
  NO_LEFT_SIDE_PANEL,
  opensOf,
  tabEntry,
  useCloseLeftSidePanel,
  useLeftSidePanel,
  useLeftSidePanelShows,
  useOpenLeftSidePanel,
  useToggleLeftSidePanel,
} from "./left-side-panel/ui"
export {
  defineSystemFolderView,
  type FolderEntry,
  LIBRARY_CONTEXT_MENUS,
  LibraryView,
  NO_FOLDER,
  NO_PICKED,
  type ShownListRow,
  ShownRowsList,
  useCreatePageAsking,
  useFolderEntries,
  useSystemFolderPicked,
} from "./library/ui"
export { LockToggle } from "./lock/ui"
export {
  defineMailActions,
  defineMailMark,
  MAIL_ACTIONS,
  MAIL_MARK,
  type MailActionsProps,
  MailboxView,
  MailDetails,
  MailMarkLabel,
  type MailMarkProps,
  type MailMarkTone,
  MailNotice,
  MailStateMark,
  useMailboxScreen,
  useMailboxUnread,
  useOutboxLetterWritable,
  WriteMailIcon,
} from "./mail/ui"
export {
  type CompactAnchor,
  CompactMarkdown,
  MARKDOWN_PANE_MODE_ICONS,
  MarkdownDocumentView,
  type MarkdownRead,
  markdownDocumentOnSkin,
  renderedRanges,
  renderedSpan,
  useMarkdownDocument,
  useMarkdownRead,
} from "./markdown/ui"
export { blockMinimapMarks, KEEP_DRAWN, useDrawnMinimap } from "./minimap/ui"
export { OutlineShape } from "./outline/ui"
export {
  PagePaneHost,
  type PagePaneHostProps,
  type PaperValue,
  pageTypeIconOf,
  useNewPage,
  usePaperControls,
  useSettingControls,
} from "./pages/ui"
export {
  AdminCrown,
  BirdFaceView,
  BirdKindPicks,
  BirdPalettePicks,
  CrownIcon,
  OwnBookContentsView,
  PendingBalloon,
  PermissionBalloon,
  useAdminBook,
  useAliveNow,
  useAskRefresh,
  useContextGauge,
  useSheetQuestions,
  useStalledMinutes,
  useWorkerBook,
  useWorkerBookAsks,
  useWorkingUnreached,
  useWorkroomActions,
  useWorkroomRows,
  useWorkroomWorkerBook,
  WorkerBookPages,
  type WorkroomActions,
} from "./participant/ui"
export { ScaledContent, useClipPasteAt } from "./place/ui"
export {
  drawnScaleOf,
  NOT_MEASURED,
  type PrintMeasured,
  type PrintMeasureProps,
  type PrintSheetProps,
} from "./print-preview/ui"
export {
  defineRecordOpener,
  NO_RECORD_PARENT,
  RECORD_OPENERS,
  RecordOpenButton,
  type RecordOpened,
  type RecordRef,
  useBookWork,
  WorkRecordLink,
} from "./record-open/ui"
export {
  type FileDrop,
  ScrapForm,
  ScrapView,
  type ScrapViewProps,
  useFileDrop,
  useFilePasteAt,
} from "./scrap/ui"
export { type ScrollSurfaceRefs, useScrollSurface } from "./scroll-surface/ui"
export { ServiceIconPicker, ServiceIconView } from "./service-icon/ui"
export { SnippetsView } from "./snippets/ui"
export { useContentHidden } from "./stage/ui"
export {
  type AnchorText,
  choiceLooks,
  NO_CARET,
  NO_SPAN,
  NOT_AWAY,
  NOT_IN_BOX,
  type Revealable,
  ScreenRegion,
  Stand,
  type StandAway,
  StandBar,
  StandBarButton,
  StandBarChoice,
  type StandBarChoiceLook,
  StandBarDivider,
  type StandSide,
  useAnchorRef,
  useAnchorShapeRef,
  useAnchorsScroll,
  useAnchorTextRef,
  useOpenedInSight,
  useRevealable,
  useScreenRegionRef,
  useStandAway,
} from "./stand/ui"
export { usePlacesOnRelease } from "./toolbox/ui"
export { NO_TOUR_DATA, useStartTour, useTourMade, useWindowOnlyWrites } from "./tour-run/ui"
// 使い方のツアーの絵: 列挙 tour-picture の値に結ぶ、スキンの明暗で描き分ける絵
export { TourPicture, UsageTourRow, useStartTourValue } from "./usage-tour/ui"
export {
  defineWideSearchMode,
  useWideSearch,
  useWideSearchPanel,
  WIDE_SEARCH_LIMIT_MAX,
  WIDE_SEARCH_MODES,
  WIDE_SEARCH_OPENS,
  WIDE_SEARCH_TAB,
  type WideSearchModeProps,
} from "./wide-search/ui"
export {
  CopyButton,
  safeFileName,
  useCanSend,
  useCopied,
  useCopyText,
  useDownloadText,
  useFontsCss,
  useMatomezuCommand,
  useOpenInNewTab,
  useWindowTitle,
} from "./window-io/ui"

import type { PrintSheetProps } from "./print-preview/ui"

export {
  type BrowserCode,
  type BrowserInUse,
  type FoundHost,
  type HeldWhy,
  type HostEntrance,
  type HostPairing,
  type HostPeers,
  type LanEntrance,
  MAC_FIREWALL_NOT_BLOCKING,
  NO_FIREWALL,
  NO_HOST_PEERS,
  NO_HOST_STATUS,
  NO_PAIRING,
  NO_PORT,
  NO_WSL_PROXY,
  NOT_FAILED,
  NOT_TOLD,
  ON_THIS_MACHINE,
  type PairedHostChoice,
  PEER_UNKNOWN,
  type PeerLive,
  type PeerState,
  useAskHosts,
  useBrowsersInUse,
  useEnabledPlugins,
  useHostPeers,
  useHostStatus,
  usePairedHosts,
} from "./host/ui"
export type { RightSidePanelOpen } from "./right-side-panel/ui"
export {
  NO_RIGHT_SIDE_PANEL,
  RIGHT_SIDE_PANEL,
  useCloseRightSidePanel,
  useOpenRightSidePanel,
  useRightSidePanel,
} from "./right-side-panel/ui"
export type { PieceHit, SearchHit, SearchLit } from "./search/ui"
export {
  SEARCH_CURRENT_HIGHLIGHT,
  SEARCH_HIGHLIGHT,
  useSearchHits,
  useSearchLit,
  useSearchOpen,
  useSearchPick,
} from "./search/ui"
export {
  AvatarView,
  defineSettingsCategory,
  NumberSettingControl,
  TextSettingControl,
  UserSettings,
  useAvatar,
  useChangeUserSettings,
  useOpenSettings,
  useUserName,
  useUserNameGuard,
} from "./settings/ui"
export {
  BlocksView,
  BodyField,
  CaptionBodyView,
  CaptionField,
  DividerField,
  defineTextAssist,
  defineTextSuggester,
  EmojiSvgText,
  EmojiText,
  NO_SUGGESTIONS,
  NO_WRITING,
  NOT_COMPOSING,
  OneLineText,
  RichBar,
  RichBody,
  RichInput,
  type RichInputHandle,
  RichLineInput,
  RichString,
  RichText,
  type Suggestion,
  type Suggestions,
  TextArea,
  type TextAssistPanelProps,
  type TextDraft,
  TextField,
  type TextTarget,
  useBodyGrips,
  useEditorElement,
  useEndWhenBlocked,
  useInPlaceFocus,
  useInPlaceInput,
  usePageFont,
  useTextColorHex,
} from "./text/ui"
export {
  inStandLayer,
  NO_TOOL_PLACE,
  onToolView,
  pressesControl,
  ToolSwitch,
  useToolPlace,
  WhileTool,
} from "./tool-switch/ui"
export { NO_LATEST, NO_UPDATE_RUN, NO_UPDATE_STATUS, NOT_CHECKED, useBundledNewer, useUpdateStatus } from "./update/ui"
export * from "./utils/ui"
export { YouOrVisitor } from "./visitor/ui"
export {
  AreaModal,
  BOOK_SCREEN,
  type BookOpenChoiceOptions,
  type BookShower,
  ControlCenterMaximizeScope,
  HiddenPaneScope,
  SCREEN_FOOTER,
  type ScreenSplit,
  useBookOpenChoice,
  useContentAreaShown,
  useControlCenterCovered,
  useControlCenterMaximize,
  useControlCenterMaximized,
  useScreenSplit,
  useShowBook,
  useShowControlCenter,
} from "./window/ui"
export { defineWorkspace, STAGE_BASE_SLOTS } from "./workspace/ui"

import { ART_DIALOG_VIEWS } from "./art/ui"
import { EXAMPLES_FOLDER_VIEW } from "./examples/ui"
import {
  DRAWN_VIEW_CHECK,
  SCRAP_CARRY,
  SCRAP_DIALOG_VIEWS,
  SCRAP_ICONS,
  SCRAP_TRAY_BUTTON,
  SCRAP_TRAY_FOLDER_VIEW,
} from "./scrap/ui"
export const BASE_UI = definePluginUi(BASE, {
  systemFolderIcons: LIBRARY_SYSTEM_FOLDER_ICONS,
  dialogViews: {
    ...PAGE_DIALOG_VIEWS,
    ...BOOK_NEW_DIALOG_VIEWS,
    [LIBRARY_NEW_BOOK_DIALOG.id]: LibraryNewBookDialog,
    [LIBRARY_NEW_FOLDER_DIALOG.id]: LibraryNewFolderDialog,
    [LIBRARY_RENAME_DIALOG.id]: LibraryRenameDialog,
    [LIBRARY_REMOVE_DIALOG.id]: LibraryRemoveDialog,
    ...SETTINGS_DIALOG_VIEWS,
    ...USAGE_TOUR_DIALOG_VIEWS,
    ...PARTICIPANT_DIALOG_VIEWS,
    ...ANSWER_SHEET_DIALOG_VIEWS,
    ...SCRAP_DIALOG_VIEWS,
    ...ART_DIALOG_VIEWS,
    ...MAIL_DIALOG_VIEWS,
    ...IMAGE_ATTACH_DIALOG_VIEWS,
  },
  dialogSlots: { ...SETTINGS_DIALOG_SLOTS, ...PARTICIPANT_DIALOG_SLOTS, ...USAGE_TOUR_DIALOG_SLOTS },
  settingViews: { ...BOOK_LOOK_SETTING_VIEWS, ...PRINT_PREVIEW_SETTING_VIEWS, ...STAGE_SETTING_VIEWS },
  userSettingViews: USER_SETTING_VIEWS,
  slots: ARRANGED_SLOTS,
  menus: ARRANGED_MENUS,
  pickerMenu: ARRANGED_PICKER_MENU,
  contextMenus: ARRANGED_CONTEXT_MENUS,
  widgets: [
    WINDOW,
    SCREENS_WIDGET,
    LIBRARY_SCREEN_VIEW,
    MAILBOX_SCREEN_VIEW,
    WORKSPACE,
    DIALOG_HOST,
    MENU_HOST,
    BUSY_HOST,
    TOAST_HOST,
    TOUR_HOST,
    STALE_BUILD,
    OFFLINE_MARK,
    PANE_LOST_BAND,
    UPDATE_CATEGORY,
    DATABASE_CATEGORY,
    TOOL_PICKER_WIDGET,
    SEARCH_DIALOG,
    BOOK_VIEW,
    PAPER_LAYER,
    PRINT_AREA_LAYER,
    BOOK_CONTENT,
    REFERENCE_LAYER,
    SUBMITTED_LAYER,
    STAND_LAYER,
    BIRD_TOOL_LAYER,
    NOTE_LAYER,
    MARK_LAYER,
    PRINT_AREA_TOGGLE,
    BACKGROUND_BAND,
    BACKGROUND_BUTTON,
    PRINT_PREVIEW_BUTTON,
    PRINT_PREVIEW_PANEL,
    PRINT_CHECK_PANEL,
    PRINT_PREVIEW_SCROLLBARS,
    SHEET_CONTENT,
    SCRAP_TRAY_BUTTON,
    SCRAP_TRAY_FOLDER_VIEW,
    EXAMPLES_FOLDER_VIEW,
    SCRAP_CARRY,
    BOOKMARK_HOST,
    MAIL_BOOKMARKS,
    MAIL_WATCH,
    JOIN_REQUEST_BOOKMARKS,
    PERMISSION_BOOKMARKS,
    TOOL_DENIED_BOOKMARKS,
    JOIN_REQUEST_WATCH,
    EDIT_LOCK,
    PAGE_FONT,
    RICH_BAR_BOLD,
    RICH_BAR_MARKER,
    RICH_BAR_COLORS,
    OPEN_GUIDE,
    PANE_GUIDE,
    TOO_MANY_WINDOWS,
    STARTUP_ERROR,
    DRAW_PAGE,
    STOPPED_MARK,
    UNREADABLE_NOTICE,
    PAGE_PLACE,
    BOOK_PLACE,
    WORKER_BIRDS,
    WORK_RECORD_STUB,
    PROPOSAL_ACTIONS,
    PROPOSAL_MARK,
    QUESTION_MAIL_MARK,
    QUESTION_MAIL_ACTIONS,
    CLOSE_REQUEST_ACTIONS,
    CLOSE_REQUEST_MARK,
    WAIT_NUDGE_ACTIONS,
    FULL_TEXT_MODE,
    WIDE_SEARCH_TAB,
    MAIL_LAYER,
    NOTE_READ_NOTICE,
    FOLDED_NOTE_STATUS,
    READ_NOTE_STATUS,
    TOOL_SWITCH,
    TOOLBOX,
    BOOK_NAME,
    FOOTER_MENU_MINIMAP,
    HISTORY_BUTTONS,
    STAGE_MENU_BUTTONS,
    STAGE_SPLIT_BUTTON,
    CONTROL_CENTER_BUTTON,
    PAGE_TABS,
    PAGE_LIST,
    FOOTER_CLOSE_BUTTON,
    VISITOR_CHIP,
    FOOTER_WIDEN_BUTTON,
    GENERAL_CATEGORY,
    WORKROOM_CATEGORY,
    KEYS_CATEGORY,
    ARRANGEMENT_CATEGORY,
    PLUGINS_CATEGORY,
  ],
  contextMenuRows: PAGE_CONTEXT_MENU_ROWS,
  checks: [RECORD_OPENER_CHECK, SYSTEM_FOLDER_VIEW_CHECK, DRAWN_VIEW_CHECK],
  commandIcons: {
    ...STAGE_ICONS,
    ...ZOOM_ICONS,
    ...PAGE_SETTINGS_ICONS,
    ...PRINT_PREVIEW_ICONS,
    ...HISTORY_ICONS,
    ...LIBRARY_COMMAND_ICONS,
    ...SETTINGS_ICONS,
    ...WINDOW_ICONS,
    ...SCRAP_ICONS,
    ...TOOL_PICKER_ICONS,
    ...USAGE_TOUR_ICONS,
  },
  commandIconLooks: LIBRARY_COMMAND_ICON_LOOKS,
  toolIcons: { ...TOOL_ICONS, ...BIRD_TOOL_ICONS },
})

declare module "../../core/catalog" {
  interface ContextMenuTable {
    // 書庫の画面の行（右クリックしたエントリの id）と、中身の一覧の何も無い所（開いているフォルダの id）。pressed は、押した画面の位置
    "@matomezu/base:library-entry-context": { entry: string; pressed: Point }
    "@matomezu/base:library-folder-context": { folder: string; pressed: Point }
    "@matomezu/base:library-reference-context": { reference: string } // ブックの中身に並ぶ参照エントリの行（参照エントリの id）
    "@matomezu/base:library-add-page-menu": { folder: string } // ページを作る先のフォルダの id
  }
  interface SlotTable {
    "@matomezu/base:system-folder-view": Record<string, never> // 書庫の画面で、システムフォルダの中身の代わりに出すビュー（そのシステムフォルダを名乗る物だけ。library/folder-view.tsx）
    "@matomezu/base:screen-footer": Record<string, never> // ステージを並べないスクリーンがカレントの間だけの下の行（何も受け取らない）
    "@matomezu/base:mail-actions": MailActionsProps // 郵便箱の画面の選んだ郵便の下に並べる、その種類のボタンなど
    "@matomezu/base:mail-mark": MailMarkProps // 郵便箱の画面の受信トレイの行に添える、その種類の印
    "@matomezu/base:wide-search-modes": WideSearchModeProps // 横断検索のタブに並べるモード（入力の下のパネル）
    "@matomezu/base:record-openers": Record<string, never> // 種類ごとの、レコードの開き方（何も描かない。窓の根が開ける）
    "@matomezu/base:question-openers": Record<string, never> // 作業のレコードの種類ごとの、サブミットした問いの開き方（何も描かない。窓の根が開ける）
    "@matomezu/base:text-assists": Record<string, never> // 入力Form に出す補助（何も描かない。窓の根が開ける）
    "@matomezu/base:text-suggesters": Record<string, never> // 書いている所の前の字から入力サジェストを出す物（何も描かない。窓の根が開ける）
    "@matomezu/base:rich-bar": RichBarProps // 装飾の帯に並べるボタン（窓の根が開ける）
    "@matomezu/base:trash-tools": Record<string, never> // 書庫の画面のゴミ箱の上の帯の、［ゴミ箱を空にする］の右に並べるボタン（library/trash-tools.ts）
    // ようこそのダイアログの、参加者の下に足す物（participant/WelcomeDialog.tsx）。受け入れた参加者の id と、ダイアログの主ボタンを受け持つ間に呼ぶ takePrimary
    // （返す関数で手放す。受け持つ物がある間は［閉じる］を主ボタンにしない）と、題と［閉じる］を受け持つ間に題を渡して呼ぶ takeDialog
    // （返す関数で手放す。受け持つ物がある間は、渡した題を一番上に大きく出し、［閉じる］を出さない）
    "@matomezu/base:participant-welcome-extras": {
      participant: string
      takePrimary: () => () => void
      takeDialog: (title: string) => () => void
    }
    "@matomezu/base:usage-tour-rows": Record<string, never> // ヘルプセンターの一覧の先頭に足す行（UsageTourRow で描く。usage-tour/UsageToursDialog.tsx）
    "@matomezu/base:stage-top": Record<string, never>
    "@matomezu/base:stage-side": Record<string, never>
    "@matomezu/base:stage-body": Record<string, never>
    "@matomezu/base:book-layers": Record<string, never>
    "@matomezu/base:screen-layers": Record<string, never> // 道具を使うスクリーンの中身に重ねるレイヤー
    "@matomezu/base:dialog-layers": Record<string, never> // ダイアログの中身に重ねるレイヤー
    "@matomezu/base:sheet-layers": PrintSheetProps // 印刷区画 1 つの中のレイヤー
    "@matomezu/base:stage-bottom": Record<string, never>
    "@matomezu/base:stage-bottom-left": Record<string, never>
    "@matomezu/base:book-name-head": Record<string, never> // ブックの名前の枠の中、名前のボタンの前
    "@matomezu/base:book-name-tail": Record<string, never> // ブックの名前の枠の中、名前のボタンの後ろ
    "@matomezu/base:stage-corner": Record<string, never>
    "@matomezu/base:footer-menu-map": Record<string, never>
    "@matomezu/base:footer-menu-split": Record<string, never>
    "@matomezu/base:footer-menu-history": Record<string, never>
    "@matomezu/base:footer-menu-basics": Record<string, never>
    "@matomezu/base:footer-menu-book-tools": Record<string, never>
    "@matomezu/base:footer-menu-end": Record<string, never>
    "@matomezu/base:right-side-panel": Record<string, never>
    "@matomezu/base:settings-categories": Record<string, never>
    "@matomezu/base:corner-statuses": CornerStatusProps
    "@matomezu/base:bookmarks": BookmarksProps // しおりを出す種類ごとのウィジェット（何も描かず、しおりを置き場に渡す）
  }
  interface WidgetExtras {
    // 右サイドパネルのスロットに置く中身の幅（px。開いているときの右サイドパネルの幅になる）
    rightSidePanel?: { width: number }
    // 左サイドパネルのタブ（どのスロットにも置かない）の名前（文言の鍵）と、開くボタンとタブに出す数（未読など）を読むフック（無ければ出さない）
    // scope は、タブが見せる物の範囲: "stage" なら開いた所のステージの物を見せ（中身はそのステージの中として描かれる）、"window" なら窓に 1 つの物
    leftSidePanel?: { title: MessageKey; useCount?: () => number; scope: "stage" | "window" }
    // 設定カテゴリのスロットに置く物の、左の一覧に出す題名（文言の鍵）と、並べる利用者の設定の項目の id（無ければ中身はウィジェットのビューが描く）
    settingsCategory?: { title: MessageKey; settings?: readonly string[] }
    // 横断検索のモードのスロットに置く物の、切り替えに出す名前（文言の鍵）
    wideSearchMode?: { title: MessageKey }
    // レコードの開き方のスロットに置く物の、レコードを開く関数を返すフックと、その名前を画面の物から作る関数を返すフック（任意）。開く種類は、ウィジェットの forKind（種類の持ち主だけが書ける）で引く
    recordOpener?: RecordOpener
    // サブミットした問いの開き方のスロットに置く物の、問いを開く関数を返すフック（question-open/ui.ts）。開く作業の種類は、ウィジェットの forKind（種類の持ち主だけが書ける）で引く
    questionOpener?: QuestionOpener
    // システムフォルダの中身の代わりに出すビューの、今見せている鳥レンジ表示対象（library/folder-view.tsx。defineSystemFolderView の content）
    systemFolderContent?: SystemFolderContent
    // 入力補助パネルのスロットに置く物の、ボタンの名前と絵とパネル（assist.tsx）
    textAssist?: TextAssist
    // 入力サジェストのスロットに置く物の、入力サジェストを返す関数を返すフック（assist.tsx）
    textSuggester?: TextSuggester
  }
  interface WidgetTable {
    "@matomezu/base:window": typeof WINDOW
    "@matomezu/base:screens-view": typeof SCREENS_WIDGET
    "@matomezu/base:workspace": typeof WORKSPACE
    "@matomezu/base:library-screen-view": typeof LIBRARY_SCREEN_VIEW
    "@matomezu/base:mailbox-screen-view": typeof MAILBOX_SCREEN_VIEW
    "@matomezu/base:dialog-host": typeof DIALOG_HOST
    "@matomezu/base:menu-host": typeof MENU_HOST
    "@matomezu/base:busy-host": typeof BUSY_HOST
    "@matomezu/base:toast-host": typeof TOAST_HOST
    "@matomezu/base:tour-host": typeof TOUR_HOST
    "@matomezu/base:stale-build": typeof STALE_BUILD
    "@matomezu/base:offline-mark": typeof OFFLINE_MARK
    "@matomezu/base:pane-lost-band": typeof PANE_LOST_BAND
    "@matomezu/base:settings-update": typeof UPDATE_CATEGORY
    "@matomezu/base:settings-backup": typeof DATABASE_CATEGORY
    "@matomezu/base:tool-picker": typeof TOOL_PICKER_WIDGET
    "@matomezu/base:search-dialog": typeof SEARCH_DIALOG
    "@matomezu/base:book-view": typeof BOOK_VIEW
    "@matomezu/base:paper-layer": typeof PAPER_LAYER
    "@matomezu/base:print-area-layer": typeof PRINT_AREA_LAYER
    "@matomezu/base:book-content": typeof BOOK_CONTENT
    "@matomezu/base:reference-layer": typeof REFERENCE_LAYER
    "@matomezu/base:submitted-layer": typeof SUBMITTED_LAYER
    "@matomezu/base:stand-layer": typeof STAND_LAYER
    "@matomezu/base:bird-tool-layer": typeof BIRD_TOOL_LAYER
    "@matomezu/base:note-layer": typeof NOTE_LAYER
    "@matomezu/base:mark-layer": typeof MARK_LAYER
    "@matomezu/base:print-area-toggle": typeof PRINT_AREA_TOGGLE
    "@matomezu/base:background-band": typeof BACKGROUND_BAND
    "@matomezu/base:background-button": typeof BACKGROUND_BUTTON
    "@matomezu/base:print-preview-button": typeof PRINT_PREVIEW_BUTTON
    "@matomezu/base:scrap-tray-button": typeof SCRAP_TRAY_BUTTON
    "@matomezu/base:scrap-tray-view": typeof SCRAP_TRAY_FOLDER_VIEW
    "@matomezu/base:examples-view": typeof EXAMPLES_FOLDER_VIEW
    "@matomezu/base:scrap-carry": typeof SCRAP_CARRY
    "@matomezu/base:bookmark-host": typeof BOOKMARK_HOST
    "@matomezu/base:mail-bookmarks": typeof MAIL_BOOKMARKS
    "@matomezu/base:mail-watch": typeof MAIL_WATCH
    "@matomezu/base:join-request-bookmarks": typeof JOIN_REQUEST_BOOKMARKS
    "@matomezu/base:permission-bookmarks": typeof PERMISSION_BOOKMARKS
    "@matomezu/base:tool-denied-bookmarks": typeof TOOL_DENIED_BOOKMARKS
    "@matomezu/base:join-request-watch": typeof JOIN_REQUEST_WATCH
    "@matomezu/base:edit-lock": typeof EDIT_LOCK
    "@matomezu/base:page-font": typeof PAGE_FONT
    "@matomezu/base:rich-bar-bold": typeof RICH_BAR_BOLD
    "@matomezu/base:rich-bar-marker": typeof RICH_BAR_MARKER
    "@matomezu/base:rich-bar-colors": typeof RICH_BAR_COLORS
    "@matomezu/base:open-guide": typeof OPEN_GUIDE
    "@matomezu/base:pane-guide": typeof PANE_GUIDE
    "@matomezu/base:too-many-windows": typeof TOO_MANY_WINDOWS
    "@matomezu/base:startup-error": typeof STARTUP_ERROR
    "@matomezu/base:draw-page": typeof DRAW_PAGE
    "@matomezu/base:stopped-mark": typeof STOPPED_MARK
    "@matomezu/base:unreadable-notice": typeof UNREADABLE_NOTICE
    "@matomezu/base:page-place": typeof PAGE_PLACE
    "@matomezu/base:book-place": typeof BOOK_PLACE
    "@matomezu/base:worker-birds": typeof WORKER_BIRDS
    "@matomezu/base:work-record-stub": typeof WORK_RECORD_STUB
    "@matomezu/base:proposal-actions": typeof PROPOSAL_ACTIONS
    "@matomezu/base:proposal-mark": typeof PROPOSAL_MARK
    "@matomezu/base:question-mail-mark": typeof QUESTION_MAIL_MARK
    "@matomezu/base:close-request-actions": typeof CLOSE_REQUEST_ACTIONS
    "@matomezu/base:wait-nudge-actions": typeof WAIT_NUDGE_ACTIONS
    "@matomezu/base:question-mail-actions": typeof QUESTION_MAIL_ACTIONS
    "@matomezu/base:close-request-mark": typeof CLOSE_REQUEST_MARK
    "@matomezu/base:wide-search-full-text": typeof FULL_TEXT_MODE
    "@matomezu/base:wide-search": typeof WIDE_SEARCH_TAB
    "@matomezu/base:mail-layer": typeof MAIL_LAYER
    "@matomezu/base:note-read-notice": typeof NOTE_READ_NOTICE
    "@matomezu/base:folded-note-status": typeof FOLDED_NOTE_STATUS
    "@matomezu/base:read-note-status": typeof READ_NOTE_STATUS
    "@matomezu/base:print-preview-panel": typeof PRINT_PREVIEW_PANEL
    "@matomezu/base:print-check-panel": typeof PRINT_CHECK_PANEL
    "@matomezu/base:print-preview-scrollbars": typeof PRINT_PREVIEW_SCROLLBARS
    "@matomezu/base:sheet-content": typeof SHEET_CONTENT
    "@matomezu/base:tool-switch": typeof TOOL_SWITCH
    "@matomezu/base:toolbox": typeof TOOLBOX
    "@matomezu/base:book-name": typeof BOOK_NAME
    "@matomezu/base:footer-menu-minimap": typeof FOOTER_MENU_MINIMAP
    "@matomezu/base:history-buttons": typeof HISTORY_BUTTONS
    "@matomezu/base:stage-menu-buttons": typeof STAGE_MENU_BUTTONS
    "@matomezu/base:stage-split-button": typeof STAGE_SPLIT_BUTTON
    "@matomezu/base:control-center-button": typeof CONTROL_CENTER_BUTTON
    "@matomezu/base:page-tabs": typeof PAGE_TABS
    "@matomezu/base:page-list": typeof PAGE_LIST
    "@matomezu/base:footer-close-button": typeof FOOTER_CLOSE_BUTTON
    "@matomezu/base:footer-widen-button": typeof FOOTER_WIDEN_BUTTON
    "@matomezu/base:visitor-chip": typeof VISITOR_CHIP
    "@matomezu/base:settings-general": typeof GENERAL_CATEGORY
    "@matomezu/base:settings-workroom": typeof WORKROOM_CATEGORY
    "@matomezu/base:settings-keys": typeof KEYS_CATEGORY
    "@matomezu/base:settings-arrangement": typeof ARRANGEMENT_CATEGORY
    "@matomezu/base:settings-plugins": typeof PLUGINS_CATEGORY
  }
  interface MenuTable {
    "@matomezu/base:stage-menu": true
  }
}

export { type Addressee, addresseeOf, useAddressees } from "./mail/ui"
