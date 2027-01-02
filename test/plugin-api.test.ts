import { USER } from "../web/src/core/actor"
// プラグイン API の入口と、テストで組む入口 matomezu/testing が出す名前（値）の一覧と、プラグインに見せるステージ（StageView）とコマンドの run が受け取る文脈と操作（CommandActions）のフィールドの一覧と、base の入口の名前がプラグイン API にもあること。
// 追加プラグインとの約束なので、足す・消すときはここも直して、わざと変えたと分かるようにする

import { expect, test } from "bun:test"
import type { CSSProperties, ReactElement, ReactNode, RefObject, SyntheticEvent } from "react"
import type { ZodType } from "zod"
import type { ActionId, SlotTable, SubjectId, WidgetTable } from "../web/src/core/catalog"
import type { CoreCatalog } from "../web/src/core/core-catalog"
import type { ActionContext, RecordOf } from "../web/src/core/def/action"
import { type AnyRecordRead, NO_CONTROL_CENTER } from "../web/src/core/def/action"
import type { ItemDef } from "../web/src/core/def/item"
import type { PageTypeDef } from "../web/src/core/def/page-type"
import type { PluginStateDef } from "../web/src/core/def/plugin-state"
import type { ThemeDef } from "../web/src/core/def/theme"
import type { ArgsOf } from "../web/src/core/perform"
import type { Refused } from "../web/src/core/perform-refusals"
import type { ItemPage, PlacedItem } from "../web/src/core/placed"
import type { BinderEntry, Book, LineupEntry, StageLineup } from "../web/src/core/schema/book"
import type { Opened, Placing, StageMode } from "../web/src/core/stage"
import { newStage } from "../web/src/core/stage"
import type { StageView } from "../web/src/core/workspace"
import { stageView } from "../web/src/core/workspace"
import * as api from "../web/src/plugin-entry/index"
import * as ui from "../web/src/plugin-entry/ui"
import type { AiColors, AiTruncated, Truncated } from "../web/src/plugins/base"
import * as plugin from "../web/src/plugins/base"
import type { MarkdownBlock } from "../web/src/plugins/base/markdown/parse"
import type { PaperPatch } from "../web/src/plugins/base/pages/PaperControls"
import type { PageProblem } from "../web/src/plugins/base/pages/page-problems"
import type { PrintMeasureProps, PrintSheetProps } from "../web/src/plugins/base/print-preview/sheet-props"
import type { Run } from "../web/src/plugins/base/text/rich"
import * as pluginUi from "../web/src/plugins/base/ui"
import { boundActions, windowActionsOf } from "../web/src/store/actions"
import { commandContext, commandDef } from "../web/src/store/commands"
import type { CalledScreen, CommandContext, ScreenCommandContext } from "../web/src/store/commands/def"
import type { OpenedContextMenu } from "../web/src/store/context-menus"
import type { OpenedDialog } from "../web/src/store/dialogs"
import * as testing from "../web/src/testing"
import type { ShapeScene } from "../web/src/ui/connector"
import type {
  DialogProps,
  ItemViewProps,
  NewPagePaneProps,
  PageSettingsPaneProps,
  PresentationViewProps,
  SettingControlProps,
  UserSettingControlProps,
} from "../web/src/ui/plugin"
import { CORE_CATALOG, newStore } from "./support"

const names = (m: object) => Object.keys(m).sort()

test("matomezu が出す名前", () => {
  expect(names(api)).toEqual([
    "AFTER_SWITCH",
    "AI_WRITTEN",
    "ANSWER_RECEIPT",
    "ANSWER_SHEET",
    "ANY_PAGE_TYPE",
    "ART_LOOK",
    "ART_TOKENS",
    "ASSET_ID",
    "ASSET_MIME_TYPES",
    "AlignSchema",
    "AnchorsArg",
    "BELOW_CALLER",
    "BINDER_BACKGROUND_LAID",
    "BIRD_KIND",
    "BIRD_KIND_TSUNAGIDORI",
    "BIRD_PALETTE",
    "BLOCK_RULE",
    "BODY_MAX",
    "BlockLinesSchema",
    "BlockSchema",
    "CANNOT_PLACE",
    "CANNOT_RESIZE",
    "CHILD_AREA",
    "CLOSE_REQUEST",
    "CalloutsSchema",
    "ColorSchema",
    "DIAGRAM_THEME_TYPE",
    "DOCUMENT_THEME_TYPE",
    "DRAG_START",
    "EDGE_MAX",
    "EDGE_ZONE",
    "EMPTY_LINE",
    "EVERY_TOOL_SET",
    "FACINGS",
    "FULL_WIDTH",
    "FigureSizeSchema",
    "HEX",
    "HOME_ID",
    "INBOX_QUESTION",
    "IN_BACKYARD",
    "KEY_WAITS",
    "LEN",
    "LISTED_WORKROOMS",
    "MAIL",
    "MAIL_SENDER_SUBJECTS",
    "MARKDOWN_DOCUMENT_TOKENS",
    "MARKDOWN_PANE_MODES",
    "MAX_CALLOUTS",
    "MAX_CALLOUT_TEXT_LENGTH",
    "MAX_CALLOUT_TITLE_LENGTH",
    "MAX_SNIPPETS",
    "MAX_SNIPPET_LENGTH",
    "MOTION_MS",
    "MY_WORKDESK",
    "NEST_PADDING",
    "NEWLINE_MARK",
    "NOTHING_OPENED",
    "NOT_CALLED",
    "NOT_CONSULT_ANNOTATION",
    "NOT_DRAWN",
    "NOT_EDITING",
    "NOT_IN_LIBRARY",
    "NOT_MADE",
    "NOT_RECORDED",
    "NOT_REQUESTED",
    "NOT_SET",
    "NOT_STALLED",
    "NOT_TITLED",
    "NOT_TRUNCATED",
    "NO_ADMIN_BOOK",
    "NO_AI_PLACED",
    "NO_AI_UI",
    "NO_ANCHORS",
    "NO_ANSWER",
    "NO_ANSWER_RECEIPT",
    "NO_ANSWER_SHEET",
    "NO_AREA",
    "NO_ASKED_PAGES",
    "NO_ASSET_URL",
    "NO_AVATAR",
    "NO_BACKYARD_ENTRY",
    "NO_BINDER",
    "NO_BOOK",
    "NO_BRANCH",
    "NO_CHARACTER_REFERENCE",
    "NO_CLIPBOARD",
    "NO_CLIP_DATA",
    "NO_CLIP_EVENT",
    "NO_CONSULT",
    "NO_CONTEXT_USE",
    "NO_CONTROL_CENTER",
    "NO_DENIED_BY",
    "NO_DIALOG",
    "NO_DIALOG_PREVIEW",
    "NO_DRAFT",
    "NO_EDITING_DRAFT",
    "NO_EFFORT",
    "NO_EXTENT",
    "NO_FIGURE",
    "NO_FRAME",
    "NO_GROW",
    "NO_HOLDER",
    "NO_ITEM",
    "NO_MODEL",
    "NO_NAME",
    "NO_OCCUPANT",
    "NO_ON",
    "NO_ORIGIN",
    "NO_OUTERMOST",
    "NO_OUTSIDE_BINDER",
    "NO_PAGE",
    "NO_PAGE_TYPE",
    "NO_PAPER",
    "NO_PART",
    "NO_PLACING",
    "NO_PROBLEM",
    "NO_PROPS",
    "NO_RECORD",
    "NO_REFUSAL_KIND",
    "NO_ROW_TITLE",
    "NO_SERVICE_ICON",
    "NO_SHAPE_DEF",
    "NO_SHIFT",
    "NO_SIZE",
    "NO_SPOT",
    "NO_STAGE",
    "NO_STATE",
    "NO_SYSTEM_FOLDER",
    "NO_TOOL",
    "NO_TRUNCATED_FIX",
    "NO_VIEW_AREA",
    "NO_WORKER_BOOK",
    "NO_WORKROOM",
    "ON_SLIDE_ITEMS",
    "OTHER_HOST",
    "OTHER_VERSION",
    "OUTBOX_LETTER_WRITE_DIALOG",
    "OUTLINE_FORMS",
    "OUTLINE_RULES",
    "PAGE_BOOK_SETTINGS_DIALOG",
    "PAGE_ITSELF",
    "PAGE_PAPER_COLOR",
    "PAGE_THEME",
    "PAIRED_HOST_LISTED",
    "PAIRED_HOST_RECEIVER_PAYLOADS",
    "PAIRED_HOST_REQUESTS",
    "PALETTE",
    "PAPER_IDS",
    "PARTICIPANT",
    "PAYLOAD_ASSETS_MAX",
    "PLACE_LINES",
    "PLACE_OFFSET",
    "PLAIN_HEAD",
    "READS_ADMIN",
    "READS_MAIL_SENDER_ROOMS",
    "READS_OKAYED_CLOSE_REQUESTS",
    "READS_WORKROOM_KEYS",
    "REFRESH_CLEAR",
    "REFRESH_COMPACT",
    "REMOVED",
    "RESET_SETTING",
    "SCRAP_AREA_AI",
    "SCRAP_SCALE_MAX",
    "SCRAP_SCALE_TOO_SMALL",
    "SCREEN_TOGGLE",
    "SENT_TO_HOST",
    "SERVICE_ICON",
    "SHOWN_KINDS",
    "SLIDE_SCALED_ITEMS",
    "SOFT_BREAK",
    "SPOTS_FIT",
    "STAND_GAP",
    "STAR_COUNT",
    "STAR_STEPS",
    "STRETCH_BOTH",
    "ScrapSchema",
    "SnippetsSchema",
    "TEXT_LOOK",
    "TITLE_TAKEN",
    "TOOLS_ON_CONTROL_CENTER",
    "TOOL_ABSENT",
    "TOOL_UNUSABLE",
    "TOOL_USABLE",
    "TOUR_SPOTS_AI_DESCRIPTION",
    "TRASH_ID",
    "TYPE_SETTINGS_DIALOG",
    "TourAISchema",
    "TourDataArgsSchema",
    "TourEndArgsSchema",
    "TourSpotsSchema",
    "UNDELIVERED_ARGS",
    "WHOLE_RANGE",
    "WORKER_BOOK_OWNER",
    "WORKROOM",
    "WRITTEN",
    "actionsOfPage",
    "adaptPage",
    "addBinder",
    "addPage",
    "addPageIn",
    "adminWorkroom",
    "adminWorkroomIn",
    "aiPlacedOf",
    "aiPlacedOfPage",
    "aiProgramOf",
    "aiUiText",
    "alignPadding",
    "allRectsOf",
    "allowedItems",
    "amongSelected",
    "anchorsOf",
    "answerSheetOpenReadsSubjects",
    "answerSheetOpened",
    "apart",
    "areaOf",
    "artLayout",
    "askedPages",
    "askedStateOf",
    "backyardBookIn",
    "backyardEntryIn",
    "backyardPageMetasIn",
    "batchesAfter",
    "binderBackgroundLaidOf",
    "binderBackgroundOf",
    "binderOf",
    "bindersOf",
    "birdCopyNow",
    "blockColumn",
    "blockSides",
    "blockWidthAfter",
    "blocksLabel",
    "blocksLayout",
    "blocksPlaceWidth",
    "blocksText",
    "bodyColumn",
    "bodyHeight",
    "bodyLines",
    "bodyMinWidth",
    "bodyText",
    "bodyWidthAfter",
    "breakShift",
    "brokenWordsOf",
    "calloutsInput",
    "captionBodyEmpty",
    "captionBodyHeight",
    "captionBodyLabel",
    "captionBodyLayout",
    "captionBodyText",
    "captionBodyTruncated",
    "captionFullWidth",
    "captionTextWidth",
    "captionTruncated",
    "childOrigin",
    "clamp",
    "clampLines",
    "clampRich",
    "colorPaint",
    "commitChildren",
    "connectorSchema",
    "connectorsOf",
    "consultCopyOf",
    "consultStage",
    "contentIdMaker",
    "contextGauge",
    "createBookIn",
    "dateTimeText",
    "dayText",
    "declined",
    "defineArt",
    "defineMessages",
    "definePlugin",
    "drawsMarkdownImage",
    "edgePanner",
    "edgePoint",
    "edgeScroll",
    "edgeSpeed",
    "edgesFit",
    "elapsedOf",
    "emojiFileName",
    "emojiGlyph",
    "endInPlace",
    "endOwners",
    "entryStandingOf",
    "enumRef",
    "enumValuesOf",
    "escapeRegExp",
    "evenGap",
    "extentOf",
    "figureLayout",
    "figureParts",
    "figureResizable",
    "figureResized",
    "figureSized",
    "figureStretchedBy",
    "findBinder",
    "findPage",
    "findShape",
    "findShapeOnPage",
    "foldersOver",
    "followConnectors",
    "frameAround",
    "frameOf",
    "freePageTitleIn",
    "freeSpotIn",
    "freeTitle",
    "gapOf",
    "graphemes",
    "growKindOf",
    "growOf",
    "grownArea",
    "hasEditedPage",
    "hasOpenedPage",
    "headWidth",
    "idInText",
    "idRef",
    "idsFilled",
    "inPaper",
    "inPlaceText",
    "inShownUnderBackyard",
    "innerOfPiece",
    "isAI",
    "isAdminActor",
    "isAdminActorIn",
    "isAnswerReceipt",
    "isChosenAdminWorkroomIn",
    "isIdAnchor",
    "isLight",
    "isPairedHost",
    "isPaletteName",
    "isReceiverPayload",
    "isUntangled",
    "isUser",
    "isWorkroomPage",
    "isZoomWheel",
    "itemAiBrokenWords",
    "itemAiColors",
    "itemAiOverlaps",
    "itemAiPlaced",
    "itemAiTruncated",
    "itemMinimapMarks",
    "itemNotAllowedText",
    "itemPropsArgsShape",
    "itemSize",
    "itemsSearch",
    "joinMessages",
    "joinedRich",
    "keepApart",
    "keepPoint",
    "lastAnchor",
    "lastMade",
    "latestReceipt",
    "latestSheet",
    "libraryShownOf",
    "lineBreaks",
    "lineupOf",
    "linkTarget",
    "mailAdded",
    "mailNumbered",
    "mayHaveEmoji",
    "mergedProps",
    "minSize",
    "minWrap",
    "modelText",
    "moveEntry",
    "moved",
    "nearestEdge",
    "newClash",
    "newPageShownOf",
    "nextItemId",
    "nextZoomStep",
    "numberText",
    "occursOnce",
    "okayedReaderIn",
    "okayedToClose",
    "onOffText",
    "onlySelected",
    "openedPage",
    "orderedBackyard",
    "outlineMinimapMark",
    "outlineTextInset",
    "ownedPiece",
    "ownerOfPiece",
    "pageAddedTo",
    "pageArea",
    "pageContext",
    "pageFieldsWay",
    "pageItemsOf",
    "pageShownToAi",
    "pageType",
    "pagesIn",
    "pagesOf",
    "paperOf",
    "paperSize",
    "parseHtml",
    "parseMarkdown",
    "parseRich",
    "parsedRecord",
    "passes",
    "pasteFromClipboard",
    "pathTangle",
    "pathTextSizes",
    "pickLeastTangled",
    "placeChild",
    "placeItem",
    "placedAt",
    "placedItemsShapes",
    "placedSize",
    "placement",
    "plainOf",
    "plainText",
    "pluginKit",
    "portAreasOf",
    "presentationAiColors",
    "printSheetsOf",
    "proposable",
    "proposedChange",
    "putBinder",
    "putPage",
    "readCharacterReference",
    "readsMailSender",
    "recordIn",
    "rectsOf",
    "reducedMotion",
    "refusalMessage",
    "refusalToast",
    "removeBinder",
    "removeItems",
    "removePage",
    "renamedRefs",
    "renewedIds",
    "replaceAnywhere",
    "replaceChild",
    "replacePushing",
    "replaceShape",
    "replaceShapeOnPage",
    "replaceShapePushing",
    "replacementBook",
    "resizedBy",
    "resolveTokens",
    "richText",
    "richWidth",
    "roomOf",
    "runsAlongAnyEdge",
    "runsAlongEdge",
    "scrapAreaRange",
    "scrapScaleFits",
    "scrapScaleForWidth",
    "scrapScaleMin",
    "scrapSize",
    "sectorPath",
    "segmentThroughRect",
    "segmentsCross",
    "serviceIconOf",
    "settingOr",
    "settingValue",
    "settleChildren",
    "settleEdges",
    "settledShape",
    "shapeContentOf",
    "shapeDefOf",
    "shapeDialogsOf",
    "shapeFigureOf",
    "shapePropsArgsShape",
    "shapeSchema",
    "shapeThemeFits",
    "shapesOf",
    "shapesText",
    "sheetAt",
    "sheetShapes",
    "sheetTakesAnswers",
    "sheetsOfShape",
    "shownBackyardsOf",
    "shownPageId",
    "shownRects",
    "shownType",
    "shrinkTo",
    "siblingsOf",
    "sideVertex",
    "singleBlockWidth",
    "sizedTo",
    "slideAiBrokenWords",
    "slideAiPlaced",
    "slideAiTruncated",
    "slideFigureOf",
    "slideFigureResized",
    "slideFigureStretchedBy",
    "slideIsBackground",
    "slideMinOf",
    "slideOf",
    "slideOffsetOf",
    "slidePlaceSize",
    "slideResized",
    "slideScaleOf",
    "slideSettled",
    "slideShapeSchema",
    "slideTooSmall",
    "snippetsInput",
    "softBreakOf",
    "sourceOffsetOf",
    "splitWords",
    "stagePageId",
    "starGap",
    "starRowWidth",
    "startPropsOf",
    "stretchOf",
    "stringifyRich",
    "survivesRenewedIds",
    "systemFolderIn",
    "tangleScore",
    "textAssistCommand",
    "textColorId",
    "textColorRef",
    "textColorVarName",
    "textNew",
    "textPatch",
    "textProps",
    "textUpTo",
    "textWidth",
    "themeFits",
    "themeVar",
    "themesFor",
    "tidyPage",
    "timeText",
    "toData",
    "toPaper",
    "toPaperDelta",
    "toggledSelection",
    "tooClose",
    "tourSpotsRefused",
    "tourViewsAIDescription",
    "translate",
    "typeSettingsCommand",
    "unpinPage",
    "vertexAt",
    "visiblePartOf",
    "visibleTextIn",
    "visibleTextOf",
    "walkShapes",
    "wheelScale",
    "whenAnswered",
    "whenPerformed",
    "wholeScrapOf",
    "wholeTextFields",
    "widenForCaption",
    "windowClipIn",
    "withBackyardBook",
    "withBackyardPages",
    "withSettings",
    "withWorkerBook",
    "withWorkroomBook",
    "within",
    "wordLinksOf",
    "workEnded",
    "workerBookReadsOf",
    "workroomIn",
    "workroomNameIn",
    "workroomOfActor",
    "wrap",
    "wrapRich",
    "writesSize",
    "z",
  ])
})

test("matomezu/ui の Stand は角（side の corner）に立てられない（角に出す物はコーナーステータスで出す）", () => {
  type Side = NonNullable<Parameters<typeof ui.Stand>[0]["side"]>
  // @ts-expect-error 角は Stand の side に書けない
  const corner: Side = "corner"
  const edge: Side = "edge"
  expect([String(corner), String(edge)]).toEqual(["corner", "edge"])
})

test("ビルトインプラグインを書く入口（defineBuiltin）は外に出さない（ビルトインだけが書ける部品を、追加プラグインが型で書けないように）", () => {
  expect("defineBuiltin" in api).toBe(false)
})

test("matomezu/ui が出す名前", () => {
  expect(names(ui)).toEqual([
    "ALIGN_ICONS",
    "ActionButton",
    "AddArtDialog",
    "AdminCrown",
    "AlignDialogFrame",
    "AreaModal",
    "AskedAnswers",
    "AskedOpener",
    "AtCorner",
    "AvatarView",
    "BOOKMARKS",
    "BOOK_SCREEN",
    "BY_KEY",
    "Band",
    "BarButton",
    "BirdFaceView",
    "BirdKindPicks",
    "BirdPalettePicks",
    "BirdStill",
    "BirdWalk",
    "BlocksView",
    "BodyField",
    "BookIcon",
    "BookOpenIcon",
    "Bubble",
    "CORNER_STATUSES",
    "CalloutsView",
    "CaptionBodyView",
    "CaptionField",
    "CaptionedFigure",
    "ChevronIcon",
    "ChoiceBubble",
    "ChoiceSetting",
    "ChoiceText",
    "Choices",
    "ColorPicker",
    "ColorRow",
    "ColorStand",
    "CommitTextField",
    "CompactMarkdown",
    "Confirm",
    "ConnectHandles",
    "ConnectLayer",
    "ConsultThread",
    "ControlCenterMaximizeScope",
    "CopyButton",
    "CornerCount",
    "CrownIcon",
    "DeveloperLogView",
    "Dialog",
    "DialogStep",
    "DividerField",
    "DragGhost",
    "EDGES_SHOWN",
    "EDGES_WHOLE",
    "Elapsed",
    "EmojiSvgText",
    "EmojiText",
    "FLOATING_WINDOW",
    "FacingPicks",
    "Field",
    "Fields",
    "FigureCaption",
    "FolderIcon",
    "FolderOpenIcon",
    "FooterMenuButton",
    "Form",
    "GearIcon",
    "GhostArea",
    "Grip",
    "HelpButton",
    "HelpIcon",
    "HiddenPaneScope",
    "IconButton",
    "ImageTextArea",
    "ImageThumbs",
    "InheritChoices",
    "KEEP_ALL",
    "KEEP_DRAWN",
    "KEEP_FOCUS",
    "KindSlot",
    "LEFT_SIDE_PANEL",
    "LETTER_ICON",
    "LIBRARY_CONTEXT_MENUS",
    "LeftSidePanelOpenButton",
    "LibraryView",
    "Line",
    "LineIcon",
    "LinePart",
    "LoadingArea",
    "LockToggle",
    "MAC_FIREWALL_NOT_BLOCKING",
    "MAIL_ACTIONS",
    "MAIL_MARK",
    "MARKDOWN_PANE_MODE_ICONS",
    "MENU_ICONS",
    "MailDetails",
    "MailMarkLabel",
    "MailNotice",
    "MailStateMark",
    "MailboxView",
    "MarkdownDocumentView",
    "MaxButton",
    "ModalForm",
    "MultiChoices",
    "NOT_AWAY",
    "NOT_A_NUMBER",
    "NOT_CHECKED",
    "NOT_COMPOSING",
    "NOT_DRAGGING",
    "NOT_FAILED",
    "NOT_IN_BOX",
    "NOT_LOADED",
    "NOT_MEASURED",
    "NOT_PRESSED",
    "NOT_TOLD",
    "NO_BACKYARD_BOOK",
    "NO_BACKYARD_ENTRY",
    "NO_CARET",
    "NO_CHOICE",
    "NO_COLOR",
    "NO_DRAG_EDGE",
    "NO_FIREWALL",
    "NO_FOLDER",
    "NO_HELP",
    "NO_HOST_PEERS",
    "NO_HOST_STATUS",
    "NO_HOVER",
    "NO_KIND",
    "NO_KIND_VIEW",
    "NO_LATEST",
    "NO_LEFT_SIDE_PANEL",
    "NO_LINEUP",
    "NO_MARQUEE",
    "NO_MENU_COMMAND",
    "NO_MOTION",
    "NO_PAIRING",
    "NO_PERMISSION",
    "NO_PICKED",
    "NO_PLUGIN_FILE",
    "NO_POINT",
    "NO_PORT",
    "NO_RECORD_PARENT",
    "NO_REFUSAL",
    "NO_RIGHT_SIDE_PANEL",
    "NO_SCENE",
    "NO_SCREEN",
    "NO_SCROLLER",
    "NO_SPAN",
    "NO_SUGGESTIONS",
    "NO_SWATCHES",
    "NO_TARGET",
    "NO_THEME",
    "NO_TOOL_PLACE",
    "NO_TOUR_DATA",
    "NO_UPDATE_RUN",
    "NO_UPDATE_STATUS",
    "NO_WRITING",
    "NO_WSL_PROXY",
    "Note",
    "Notice",
    "NumberInput",
    "NumberSettingControl",
    "ON_THIS_MACHINE",
    "OneLineText",
    "OutlineShape",
    "OwnBookContentsView",
    "PAN_NOT_WATCHED",
    "PEER_UNKNOWN",
    "PROBE_ARG",
    "PagePaneHost",
    "Panel",
    "PaperFrame",
    "PendingBalloon",
    "PermissionBalloon",
    "PickStore",
    "PluginImage",
    "PluginViewBoundary",
    "Problem",
    "QUESTION_OPENERS",
    "RECORD_OPENERS",
    "RECORD_WAITING",
    "RIGHT_SIDE_PANEL",
    "ReceiptAnswers",
    "RecordOpenButton",
    "RichBar",
    "RichBody",
    "RichInput",
    "RichLineInput",
    "RichString",
    "RichText",
    "RowChoices",
    "RunDialog",
    "SCREEN_FOOTER",
    "SEARCH_CURRENT_HIGHLIGHT",
    "SEARCH_HIGHLIGHT",
    "SEPARATOR",
    "STAGE_BASE_SLOTS",
    "ScaledContent",
    "ScrapForm",
    "ScrapView",
    "ScreenRegion",
    "ScreenView",
    "Section",
    "SelectButton",
    "ServiceIconPicker",
    "ServiceIconView",
    "SettingLine",
    "SettingLinePlace",
    "ShapeMarksProvider",
    "ShapeSceneProvider",
    "ShownRowsList",
    "SideTabs",
    "Slot",
    "SnippetsView",
    "SplitHandle",
    "Stand",
    "StandBar",
    "StandBarButton",
    "StandBarChoice",
    "StandBarDivider",
    "StarRow",
    "Switch",
    "SwitchPanel",
    "TextArea",
    "TextAround",
    "TextField",
    "TextSettingControl",
    "ThemeSelect",
    "Tip",
    "TitledArea",
    "TokenScope",
    "ToolSwitch",
    "TourPicture",
    "TrashIcon",
    "UsageTourRow",
    "UserSettings",
    "WIDE_SEARCH_LIMIT_MAX",
    "WIDE_SEARCH_MODES",
    "WIDE_SEARCH_OPENS",
    "WIDE_SEARCH_TAB",
    "WhileTool",
    "WorkRecordLink",
    "WorkRecordStubIcon",
    "WorkerBookPages",
    "WriteMailIcon",
    "YouOrVisitor",
    "addStageIframe",
    "additivePressed",
    "addresseeOf",
    "artIcon",
    "artUiOf",
    "artView",
    "belowOf",
    "blockMinimapMarks",
    "choiceLooks",
    "compactControlClass",
    "controlClass",
    "defineBookmarks",
    "defineCornerStatus",
    "defineLayout",
    "defineLeftSidePanelTab",
    "defineMailActions",
    "defineMailMark",
    "definePluginUi",
    "defineQuestionOpener",
    "defineRecordOpener",
    "defineSettingsCategory",
    "defineSystemFolderView",
    "defineTextAssist",
    "defineTextSuggester",
    "defineWideSearchMode",
    "defineWidget",
    "defineWorkspace",
    "dividerClass",
    "drawnScaleOf",
    "edgeScroller",
    "enumValueIconAt",
    "highlightCode",
    "iframeScale",
    "inStandLayer",
    "inTextAssist",
    "inlineClass",
    "isEditable",
    "joinRefs",
    "layerOf",
    "markdownDocumentOnSkin",
    "modPressed",
    "onPressAnywhere",
    "onStageIframes",
    "onToolView",
    "opensOf",
    "pageTypeIconOf",
    "pairClass",
    "pickedRowProps",
    "pressesControl",
    "putForLandmark",
    "renderedRanges",
    "renderedSpan",
    "rowClass",
    "safeFileName",
    "screenRect",
    "shapeElementProps",
    "shapeUnder",
    "showPickedRow",
    "tabEntry",
    "themeVars",
    "unfixable",
    "useActions",
    "useAddressees",
    "useAdminBook",
    "useAligns",
    "useAliveNow",
    "useAllowed",
    "useAllowedEach",
    "useAllowedOn",
    "useAllowedOnRecords",
    "useAnchorRef",
    "useAnchorShapeRef",
    "useAnchorTextRef",
    "useAnchorsScroll",
    "useArrangedScreens",
    "useArrivalMarquee",
    "useAskHosts",
    "useAskRefresh",
    "useAssetUrl",
    "useAtCornerBubble",
    "useAvatar",
    "useBackyardBook",
    "useBackyardEntry",
    "useBinderBackgroundPage",
    "useBodyGrips",
    "useBook",
    "useBookById",
    "useBookOpenChoice",
    "useBookWork",
    "useBookmarksAtEdge",
    "useBrowserBack",
    "useBrowsersInUse",
    "useBundledNewer",
    "useCameNear",
    "useCanImportArchive",
    "useCanSend",
    "useChangeUserSettings",
    "useClickOrDouble",
    "useClipPaste",
    "useClipPasteAt",
    "useCloseLeftSidePanel",
    "useCloseOnPressOutsideOrEscape",
    "useCloseRightSidePanel",
    "useCommand",
    "useCommandsShown",
    "useContentAreaShown",
    "useContentHidden",
    "useContextGauge",
    "useContextMenu",
    "useControlCenterCovered",
    "useControlCenterMaximize",
    "useControlCenterMaximized",
    "useCopied",
    "useCopyText",
    "useCoreCatalog",
    "useCreatePageAsking",
    "useDialogPreview",
    "useDownloadText",
    "useDrawnMinimap",
    "useEditLock",
    "useEditorElement",
    "useElapsed",
    "useEnabledPlugins",
    "useEndWhenBlocked",
    "useExportArchive",
    "useFileDrop",
    "useFilePaste",
    "useFilePasteAt",
    "useFolderEntries",
    "useFontsCss",
    "useGripDrag",
    "useHasKindView",
    "useHighlightRanges",
    "useHoldUnfinished",
    "useHostPeers",
    "useHostStatus",
    "useImportArchive",
    "useImportAsset",
    "useInPlaceFocus",
    "useInPlaceInput",
    "useItem",
    "useKindView",
    "useLandmarkPrepare",
    "useLandmarkRef",
    "useLandmarkRefs",
    "useLatestPan",
    "useLayoutWarnings",
    "useLeftSidePanel",
    "useLeftSidePanelShows",
    "useLoadedPluginFile",
    "useMailboxScreen",
    "useMailboxUnread",
    "useMarkdownDocument",
    "useMarkdownRead",
    "useMatomezuCommand",
    "useMenu",
    "useMenuCommand",
    "useMessages",
    "useNewPage",
    "useOnUnmount",
    "useOpenDialogInRecentStage",
    "useOpenInNewTab",
    "useOpenLeftSidePanel",
    "useOpenRightSidePanel",
    "useOpenSettings",
    "useOpenUntilPressOutside",
    "useOpenedInSight",
    "useOutboxLetterWritable",
    "useOutermostOf",
    "useOutsideBinder",
    "usePage",
    "usePageById",
    "usePageDark",
    "usePageFont",
    "usePageTheme",
    "usePageThemes",
    "usePairedHosts",
    "usePaperControls",
    "usePaperDrag",
    "usePerform",
    "usePick",
    "usePlacesOnRelease",
    "usePluginFileUrl",
    "usePluginState",
    "usePointerDrag",
    "usePreviewArchive",
    "usePrintHold",
    "useReadAnswerSheet",
    "useReadPluginFile",
    "useReadPluginImage",
    "useReadPluginState",
    "useReadStageView",
    "useRecord",
    "useRecordAnnotationsOf",
    "useRecordEditLock",
    "useRecordReader",
    "useRecordedCalls",
    "useRecords",
    "useRefusalText",
    "useRefusedLabel",
    "useReplaceHistory",
    "useResetPluginState",
    "useResize",
    "useRevealable",
    "useRightSidePanel",
    "useRowSlide",
    "useScreen",
    "useScreenArrangement",
    "useScreenHere",
    "useScreenRegionRef",
    "useScreenSplit",
    "useScreens",
    "useScrollSurface",
    "useSearchHits",
    "useSearchLit",
    "useSearchOpen",
    "useSearchPick",
    "useSetPluginState",
    "useSetPluginStateById",
    "useSetPluginStates",
    "useSettingControls",
    "useSettings",
    "useShapeMarks",
    "useShapeScene",
    "useSheetQuestions",
    "useShowBook",
    "useShowBookmarks",
    "useShowControlCenter",
    "useShownBook",
    "useShownPage",
    "useSlotWidgetIds",
    "useStableHandlers",
    "useStablePaperSize",
    "useStage",
    "useStageArea",
    "useStagePan",
    "useStagePick",
    "useStalledMinutes",
    "useStandAway",
    "useStartTheme",
    "useStartTour",
    "useStartTourValue",
    "useSubmitAnswers",
    "useSwatches",
    "useSystemFolderPicked",
    "useT",
    "useTakeBackup",
    "useTendRecords",
    "useTendedRecords",
    "useTextColorHex",
    "useThemeVars",
    "useToPaper",
    "useToastRefused",
    "useToggleLeftSidePanel",
    "useTokenScope",
    "useToolPlace",
    "useTourMade",
    "useUiCatalog",
    "useUnfinishedText",
    "useUpdatePluginState",
    "useUpdateStatus",
    "useUsedPage",
    "useUserName",
    "useUserNameGuard",
    "useUserSetting",
    "useWholeRecord",
    "useWideSearch",
    "useWideSearchPanel",
    "useWindowOnlyWrites",
    "useWindowTitle",
    "useWorkerBook",
    "useWorkerBookAsks",
    "useWorkingUnreached",
    "useWorkroomActions",
    "useWorkroomRows",
    "useWorkroomWorkerBook",
    "useZoomMotion",
  ])
})

test("matomezu/testing が出す名前", () => {
  expect(names(testing)).toEqual([
    "BUILTIN",
    "BUILTIN_CONTROL_CENTER",
    "BUILTIN_UI",
    "DEFAULT_LAYOUT",
    "DialogViewScope",
    "MatomezuProvider",
    "WINDOW_PLACE",
    "WindowRoot",
    "createMatomezu",
    "defineLayout",
    "openedIn",
    "placeAdded",
    "stagePlacesOf",
    "takeStoppedViews",
    "withStagePlaces",
  ])
})

// 型 T（ユニオンなら、そのどれか）の、任意のフィールド（?:）と、値の型に null か undefined を含むフィールドの名前（値が unknown のフィールドは、渡す値の形を決めないので除く。
// React が描く物 ReactNode のフィールドも、描かない null は無いことの値ではないので除く）
type NoneKeys<T> = T extends unknown
  ? {
      [K in keyof T]-?: string extends K
        ? never
        : Partial<Pick<T, K>> extends Pick<T, K>
          ? K
          : unknown extends T[K]
            ? never
            : ReactNode extends T[K]
              ? never
              : null extends T[K]
                ? K
                : undefined extends T[K]
                  ? K
                  : never
    }[keyof T]
  : never
// 型 T のどのフィールドも、無いことを null・undefined・任意のフィールドで表していなければ true（していれば、そのフィールドの名前の型になり、true を置けない）
type NoneFree<T> = [NoneKeys<T>] extends [never] ? true : NoneKeys<T>

// コマンドの文脈と、プラグインに見せるステージ（と、その中のステージの物）のフィールドは、無いことを名前の付いた定数で表す（型の確かめ。違えば typecheck が通らない）
const noneFree: readonly true[] = [
  true satisfies NoneFree<ScreenCommandContext>,
  true satisfies NoneFree<CommandContext>,
  true satisfies NoneFree<CalledScreen>,
  true satisfies NoneFree<OpenedDialog>,
  true satisfies NoneFree<OpenedContextMenu>,
  true satisfies NoneFree<StageView>,
  true satisfies NoneFree<Opened>,
  true satisfies NoneFree<StageMode>,
  true satisfies NoneFree<Placing>,
]

// 値 v の中（配列・オブジェクトをたどる。関数と、ブック・台帳など、たどらない物 skip は除く）に null か undefined があれば、その所の名前
function noneAt(v: unknown, at: string, skip: ReadonlySet<unknown>): string[] {
  if (v === null || v === undefined) return [at]
  if (typeof v !== "object" || skip.has(v)) return []
  return Object.entries(v).flatMap(([k, x]) => noneAt(x, `${at}.${k}`, skip))
}

test("コマンドの文脈とプラグインに見せるステージのフィールドは、null・undefined・任意のフィールドにしない（無いことは名前の付いた定数）", () => {
  expect(noneFree.length).toBe(9)
  for (const books of [undefined, []] as const) {
    const store = newStore(books === undefined ? {} : { books })
    const state = store.state.getState()
    const ctx = commandContext(store.catalog.core, NO_CONTROL_CENTER, USER, state, "s1", "@matomezu/base:stage-split")!
    // ブック・ページ・台帳・設定・フォルダの表は、プラグインのデータの形（任意のフィールドを持つ）なので、たどらない
    const skip = new Set<unknown>([ctx.catalog, ctx.book, ctx.page, ctx.outsideBinder, ctx.settings, ctx.folders])
    expect(noneAt(ctx, "ctx", skip)).toEqual([])
  }
})

// プラグイン API の関数とフックが返す値と、プラグインのコンポーネントに渡る値も、無いこと・できないことを名前の付いた定数で表す（型の確かめ。違えば typecheck が通らず、名前が出る）。
// 返す値は、Promise と並びはその中を、オブジェクトはフィールドと、関数のフィールド（メソッド）の返す値を 2 段目まで見る。除くのは次の物:
// - 定義を作る関数（define…・kit の plugin・pageFieldsWay・pluginKit の作る kit の define… と plugin）: 返すのはプラグインが書く定義で、任意のフィールドを持つ
// - プラグイン API が出すコンポーネント（名前が大文字で始まる）: 受け取る props は、プラグインが渡す値
// - 返す値のうち、プラグインのデータの形（ブック・ページ・アイテム・レコード・文字の並び）と定義（タイプ・テーマ・アイテムの定義）と、
//   CSS の値・zod の形・台帳・マークダウンを読んだ形・ページのタイプが知らせる問題・紙の変えた項目: どれも任意のフィールドを、データや定義の形として持つ
// - DOM の Range（返す値も引数も）: ブラウザの型で、null のフィールドはブラウザの決まり
// - アクションの断り（Refused）と引数: AI にも同じ形の JSON で渡す結果と引数の形
// - アクションの文脈（ActionContext。mailNumbered が返す）: core がアクションに渡す形で、そのアクションに無い口は省く
// - AI に見せる描いた結果（文字が全部は出ない物 AiTruncated・描いた色 AiColors）: read_page で AI に渡す JSON の形で、無い項目は省く
// - 形の定義の truncatedOf が返す Truncated: 定義オブジェクトのメソッドが返す値
// - 決まった形の入れ物（Map・Set）: get などが undefined を返すのは JavaScript の決まり
// - React の要素を返す関数（コンポーネント）: 描かない null は無いことの値ではない
type Fn = (...args: never[]) => unknown
type DataShape =
  | Book
  | LineupEntry
  | BinderEntry
  | ItemPage
  | PlacedItem
  | Run
  | RecordOf<SubjectId>
  | AnyRecordRead
  | ItemDef
  | PageTypeDef
  | ThemeDef
  | CSSProperties
  | ZodType
  | CoreCatalog
  | StageLineup
  | ArgsOf<ActionId>
  | MarkdownBlock
  | PageProblem
  | PaperPatch
  | Refused
  | ActionContext
  | AiTruncated
  | Truncated
  | AiColors
  | ReadonlyMap<unknown, unknown>
  | ReadonlySet<unknown>
type Unwrapped<R> = R extends Promise<infer X> ? Unwrapped<X> : R extends readonly (infer E)[] ? Unwrapped<E> : R
// 返す値そのものが null か undefined を含めば、その印（何も返さない void は除く）
// biome-ignore lint/suspicious/noConfusingVoidType: 何も返さない関数の返す型 void を見分ける
type NoneReturn<R> = [R] extends [void] ? never : [Extract<R, ReactElement>] extends [never] ? NoneValue<R> : never
type NoneValue<R> = unknown extends R ? never : null extends R ? "(null)" : undefined extends R ? "(undefined)" : never
type Plain = string | number | boolean | symbol | bigint | null | undefined | ReactElement
// 値 X（ユニオンなら、そのどれか）の、段の数 D まで（D は長さで数える）の、決まりに合わない所の名前: オブジェクトはその NoneKeys と、
// フィールドの中（オブジェクトのフィールドは 1 段下、関数のフィールドは返す値を 1 段下）。データの形・プリミティブ・React の ref（フィールドが current だけの物。要素が無い間の null は React の決まり）は見ない
type Deep<X, D extends readonly unknown[]> = D extends readonly [unknown, ...infer Rest extends unknown[]]
  ? X extends DataShape | Plain | Range
    ? never
    : [keyof X] extends ["current"]
      ? never
      : X extends readonly (infer E)[]
        ? Deep<E, D>
        : X extends Fn
          ? never
          : NoneKeys<X> | FieldsDeep<X, Rest>
  : never
type FieldsDeep<X, D extends readonly unknown[]> = D extends readonly []
  ? never
  : {
      [K in keyof X]-?: string extends K
        ? never
        : K extends `define${string}` | "plugin"
          ? never
          : unknown extends X[K]
            ? never
            : ReactNode extends X[K]
              ? never
              : Inside<`${K & string}`, Exclude<X[K], null | undefined>, D>
    }[keyof X]
// フィールド K の値 V の中の、決まりに合わない所の名前（関数は返す値を見て K() と書く）
type Inside<K extends string, V, D extends readonly unknown[]> = V extends Fn
  ? Named<`${K}()`, ReturnNone<V, D>>
  : Named<K, Deep<V, D>>
type Named<K extends string, N> = [N] extends [never] ? never : `${K}.${N & string}`
type ReturnNone<F, D extends readonly unknown[] = [1, 1]> = F extends (...args: never[]) => infer R
  ? NoneReturn<Unwrapped<R>> | Deep<Unwrapped<R>, D>
  : never
// 型 T の、2 段目までの決まりに合わない所が無ければ true（あれば、その名前の型になり、true を置けない）
type DeepFree<T> = [Deep<T, [1, 1]>] extends [never] ? true : Deep<T, [1, 1]>
type Component<K> = K extends `${infer C}${string}` ? (C extends Lowercase<C> ? false : true) : false
// 入口 M の、確かめる関数とフック（名前 → 当たったフィールドの名前）
type Checked<M> = {
  [K in keyof M as K extends `define${string}` | "pageFieldsWay" | "pluginKit"
    ? never
    : Component<K> extends true
      ? never
      : M[K] extends Fn
        ? K
        : never]: ReturnNone<M[K]>
}
// 入口 M の、決まりに合わない関数とフックの名前
type ReturnOffenders<M> = {
  [K in keyof Checked<M>]: [Checked<M>[K]] extends [never] ? never : K
}[keyof Checked<M>]
type Offenders<M> = [ReturnOffenders<M>] extends [never] ? true : `${ReturnOffenders<M> & string}`
// プラグインが API の関数とフックに渡す値（引数）も、無いことを null・undefined で表さない。省ける引数（x?: T）と省けるフィールドは、省けばよい。
// 見るのは、引数の型と、オブジェクトの引数の 1 段目のフィールドと、引数に渡す関数（replaceShape の f など）の返す値と、その関数を API が呼ぶときに渡す値（onChange の値・updater の now など）。
// 除くのは、返す値と同じく、定義を作る関数と、データの形・定義の形と、外のライブラリの型（CSS モジュール・zod）と、React が描く物 ReactNode
type ArgNone<V> = unknown extends V
  ? never
  : ReactNode extends V
    ? never
    : null extends V
      ? "(null)"
      : undefined extends V
        ? "(undefined)"
        : V extends Fn
          ? Named<"()", ReturnNoneOnly<V>> | CallbackParamsNone<V>
          : V extends DataShape | Plain | readonly unknown[] | Element | Range | RefObject<unknown> | Date
            ? never
            : ArgFields<V>
// 引数に渡す関数 F（onChange・updater の now・replaceShape の f など）を、API が呼ぶときに渡す値の、決まりに合わない所の名前（(0) は 1 番目の引数）。
// 渡す値そのものが null・undefined を含むか、オブジェクトなら 1 段目のフィールドが null・undefined・任意のフィールドか。データの形・定義の形（プラグイン状態の宣言も）・DOM の要素と Range・DOM と React のイベント・Date は見ない
type CallbackParamsNone<F> = F extends (...args: infer P) => unknown
  ? { [I in keyof P]-?: Named<`(${I & string})`, CallbackValueNone<P[I]>> }[number]
  : never
type CallbackValueNone<V> = unknown extends V
  ? never
  : null extends V
    ? "(null)"
    : undefined extends V
      ? "(undefined)"
      : V extends
            | DataShape
            | Plain
            | readonly unknown[]
            | Fn
            | Element
            | Range
            | Event
            | SyntheticEvent
            | Date
            | PluginStateDef<unknown>
        ? never
        : NoneKeys<V>
type ReturnNoneOnly<F> = F extends (...args: never[]) => infer R ? NoneReturn<Unwrapped<R>> : never
// オブジェクトの引数 V の、省けないのに null・undefined を含むフィールドと、関数のフィールドの返す値の名前
type ArgFields<V> = {
  [K in keyof V]-?: string extends K
    ? never
    : K extends `define${string}` | "plugin"
      ? never
      : unknown extends V[K]
        ? never
        : ReactNode extends V[K]
          ? never
          : Exclude<V[K], undefined> extends Fn
            ?
                | Named<`${K & string}()`, ReturnNoneOnly<Exclude<V[K], undefined>>>
                | Named<K & string, CallbackParamsNone<Exclude<V[K], undefined>>>
            : // biome-ignore lint/complexity/noBannedTypes: 省けるフィールドかを、空のオブジェクトの型 {} で見分ける
              {} extends Pick<V, K>
              ? never
              : null extends V[K]
                ? K
                : undefined extends V[K]
                  ? K
                  : never
}[keyof V]
// 関数 F の引数の、決まりに合わない所の名前（何番目の引数か）
type ParamsNone<F> = F extends (...args: infer P) => unknown
  ? {
      // biome-ignore lint/complexity/noBannedTypes: 省ける引数かを、空のオブジェクトの型 {} で見分ける
      [I in keyof P]-?: Named<I & string, ArgNone<{} extends Pick<P, I> ? Exclude<P[I], undefined> : P[I]>>
    }[number]
  : never
type ArgsChecked<M> = {
  [K in keyof M as K extends `define${string}` | "pageFieldsWay" | "pluginKit"
    ? never
    : M[K] extends Fn
      ? K
      : never]: ParamsNone<M[K]>
}
type ArgOffenders<M> = {
  [K in keyof ArgsChecked<M>]: [ArgsChecked<M>[K]] extends [never] ? never : K
}[keyof ArgsChecked<M>]
type ArgsFree<M> = [ArgOffenders<M>] extends [never] ? true : `${ArgOffenders<M> & string}`
const argsNoneFree: readonly true[] = [true satisfies ArgsFree<typeof api>, true satisfies ArgsFree<typeof ui>]

// 土台と base が、プラグインのコンポーネント（定義の view・control など）に渡す値
type SlotPropsOf = SlotTable[keyof SlotTable]
type WidgetPropsOf = {
  [W in keyof WidgetTable]: WidgetTable[W] extends { view: (props: infer P) => unknown } ? P : never
}[keyof WidgetTable]
const returnsNoneFree: readonly true[] = [
  true satisfies Offenders<typeof api>,
  true satisfies Offenders<typeof ui>,
  true satisfies DeepFree<UserSettingControlProps>,
  true satisfies DeepFree<SettingControlProps>,
  true satisfies DeepFree<DialogProps<unknown>>,
  true satisfies DeepFree<ItemViewProps<unknown, unknown>>,
  true satisfies DeepFree<PresentationViewProps>,
  true satisfies DeepFree<PageSettingsPaneProps>,
  true satisfies DeepFree<NewPagePaneProps>,
  true satisfies DeepFree<ShapeScene>,
  true satisfies DeepFree<PrintSheetProps>,
  true satisfies DeepFree<PrintMeasureProps>,
  true satisfies DeepFree<SlotPropsOf>,
  true satisfies DeepFree<WidgetPropsOf>,
]

// 土台と base が、プラグインのコンポーネントを受ける定義のフィールドの、渡す値の型（ComponentType<…> に書く型）。足したら、上の確かめにも足す
const COMPONENT_PROPS_FILES = [
  "web/src/ui/plugin.ts",
  "web/src/ui/connector.ts",
  "web/src/plugins/base/print-preview/sheet-props.tsx",
]
test("プラグイン API の関数とフックが返す値と、プラグインのコンポーネントに渡る値は、null・undefined・任意のフィールドにしない", async () => {
  expect(returnsNoneFree.length).toBe(14)
  expect(argsNoneFree.length).toBe(2)
  const given = new Set<string>()
  for (const file of COMPONENT_PROPS_FILES)
    for (const m of (await Bun.file(file).text()).matchAll(/ComponentType<([A-Za-z]+)/g)) given.add(m[1] as string)
  expect([...given].sort()).toEqual([
    "DialogProps",
    "ItemViewProps",
    "NewPagePaneProps",
    "PageSettingsPaneProps",
    "PresentationViewProps",
    "PrintMeasureProps",
    "PrintSheetProps",
    "SettingControlProps",
    "UserSettingControlProps",
  ])
})

test("プラグインに見せるステージ（StageView）のフィールド", () => {
  expect(names(stageView(CORE_CATALOG, newStage("s1"), null))).toEqual([
    "editing",
    "edits",
    "mode",
    "opened",
    "pans",
    "placing",
    "printRange",
    "selection",
    "tool",
    "zoom",
  ])
})

test("コマンドが受け取る文脈（CommandContext）のフィールド（ステージの並び・表示領域の大きさなどは渡さない）", () => {
  const store = newStore()
  expect(
    names(
      commandContext(
        store.catalog.core,
        NO_CONTROL_CENTER,
        USER,
        store.state.getState(),
        "s1",
        "@matomezu/base:stage-split",
      )!,
    ),
  ).toEqual([
    "annotations",
    "arrangement",
    "book",
    "bookAnnotations",
    "catalog",
    "contextMenuOpen",
    "controlCenter",
    "dialog",
    "editedPage",
    "folders",
    "history",
    "libraryHistory",
    "outsideBinder",
    "page",
    "pageMeta",
    "pageOf",
    "pageTitle",
    "pluginState",
    "read",
    "recordAnnotations",
    "screen",
    "settings",
    "stage",
    "toPaper",
    "tool",
    "toolSet",
    "toolUsable",
    "windowClip",
  ])
})

test("コマンドの run が受け取る操作（CommandActions）は、useActions の操作と、自分のプラグイン状態を変える updatePluginState・resetPluginState・時間のかかる計算を行う runHeavy（インスタンスだけが持つ receive・locate・setOffline・setLastWindow・setCanGoBack・setPluginState・setPluginStates は渡さない）", () => {
  const store = newStore()
  const def = commandDef(store, "@matomezu/base:note-open")
  const run = def.run
  let got: object = {}
  def.run = ((_ctx: unknown, actions: object) => {
    got = actions
  }) as typeof def.run
  try {
    store.actions.command("s1", "@matomezu/base:note-open" as never, { note: "x", page: "p1" } as never)
  } finally {
    def.run = run
  }
  expect(names(got)).toEqual([
    "clipboard",
    "closeContextMenu",
    "closeDialog",
    "closePicker",
    "closePrintPreview",
    "closeScreen",
    "closeStage",
    "command",
    "continueStep",
    "dismissToast",
    "dropHistory",
    "endBackground",
    "evenDivider",
    "focusStage",
    "holdContents",
    "holdDialog",
    "holdRecords",
    "moveDivider",
    "moveHistory",
    "openBinder",
    "openBook",
    "openContextMenu",
    "openDialog",
    "openPage",
    "openPageById",
    "openPicker",
    "openPrintPreview",
    "openReference",
    "openScreen",
    "panStageBy",
    "perform",
    "performById",
    "performConfirmed",
    "pressKey",
    "previewDialog",
    "previewEditing",
    "replaceHistory",
    "requestBack",
    "requestPrint",
    "resetPluginState",
    "resetStageView",
    "resizeStage",
    "runBulk",
    "runHeavy",
    "select",
    "setEditing",
    "setPreviewArea",
    "setPrintRange",
    "setReferenceArea",
    "setScreenArrangement",
    "setScreenProps",
    "setStageArea",
    "setStageStart",
    "setTool",
    "showBook",
    "showScreen",
    "showToast",
    "split",
    "startBackground",
    "stopPlacing",
    "submitDialog",
    "togglePlacing",
    "unsplit",
    "updatePluginState",
    "withContentsOf",
    "withRecordsOf",
    "zoomStage",
  ])
  // useActions の操作は、そこから updatePluginState・resetPluginState・clipboard・runHeavy を除いた物（store の素の操作のうち、ほかのスクリーン・ステージを名指す FrameActions と、
  // 行わずに確かめる ProbeActions は渡さない）
  const given = { ...windowActionsOf(store.actions), ...boundActions(store.actions, "s1") }
  expect(names(given)).toEqual(
    names(got).filter(n => !["updatePluginState", "resetPluginState", "clipboard", "runHeavy"].includes(n)),
  )
  expect(names(store.actions).filter(n => !names(given).includes(n))).toEqual([
    "closeTransientScreen",
    "keepTransientScreen",
    "makeScreenCurrent",
    "openOutsideBinder",
    "openOutsidePage",
    "openScreenId",
    "openToStage",
    "openTransientScreen",
    "openTransientStage",
    "receivePastedClip",
    "receivePastedFiles",
    "setNarrowForStages",
    "showBookStage",
    "showOutsideBinderStage",
    "showOutsidePageStage",
    "showStage",
    "splitStage",
    "tryPerform",
    "whenContentsHeld",
  ])
})

test("base の入口が出す名前は、どれもプラグイン API からも出る（ビルトインと追加プラグインが同じ名前を使えるように。base のプラグインそのものは除く）", () => {
  const shown = new Set([...names(api), ...names(ui)])
  // base のプラグインそのものと、ホストのエンジンだけが読む名前（プラグイン API には出さない）
  const own = [
    "BASE",
    "examplePage",
    "packedForMail",
    "examplesOf",
    "BASE_UI",
    "JOINED_MESSAGE",
    "workTitleIn",
    "leftTitleIn",
    "openChoiceIn",
    "PROPOSAL_ASK",
    "proposableSettings",
    "myWorkdeskIn",
    "instructionsIn",
    "showRefusalIn",
    "joinedBriefingIn",
    "handoffDueIn",
    "workroomActivitiesFrom",
    "workroomMergeNudgeFrom",
    "worktreeNudgeFrom",
    "workroomGoOnNudgeFrom",
    "workroomStallFrom",
    "workroomWaitNudgeFrom",
    "waitNudgesAnsweredFrom",
    "workroomWorkFrom",
    "pageTypeShapes",
    "fieldItemOf",
    "withFieldsOutlined",
    "aiColorsOfPage",
    "binderBackgroundShownToAi",
    "pageBackgroundShownToAi",
    "NO_PAGE_BACKGROUND",
    "pageBackgroundTextsOf",
    "aiColorsWithin",
    "aiTruncatedOfPage",
    "aiOverlapsOfPage",
    "aiBrokenWordsOfPage",
    "aiDrawnOfPage",
    "aiDrawnPropsOfPage",
    "NO_AI_BROKEN_WORDS",
    "NO_AI_COLORS",
    "NO_AI_DRAWN",
    "NO_AI_OVERLAPS",
    "NO_AI_TRUNCATED",
    "pageTextOf",
  ]
  expect([...names(plugin), ...names(pluginUi)].filter(n => !own.includes(n) && !shown.has(n))).toEqual([])
})
